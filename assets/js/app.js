import { ADAPTERS } from "./adapters.js";
import { extractBulkContext, loadAllBulkDesks } from "./bulk-live.js";
import { isFresh, SignalCache } from "./cache.js";
import { renderCharts } from "./charts.js";
import { buildDigest, digestMarkdown, digestPrompt } from "./digest.js";
import { buildObservatory, loadObservatoryLive, project } from "./observatory.js";
import { analyze, primaryMetric } from "./stats.js";
import {
  applyClusterBoost,
  dedupeSignals,
  fmtAge,
  fmtClock,
  fmtPct,
  fmtUsd,
  mapPool,
  materialize,
  PILLARS,
} from "./util.js";

const SWEEP_MS = 15 * 60 * 1000;
const LS_SWEEP = "mushroom.lastSweep";
const LS_THEME = "mushroom.theme";

const state = {
  signals: [],
  bySource: new Map(),
  health: new Map(),
  catalog: null,
  bulkIndex: null,
  bulkLive: null,
  bulkLiveLoading: false,
  bulkLiveError: null,
  windowIndex: null,
  observatoryLive: null,
  observatoryLoading: false,
  selectedWindow: null,
  mapKind: "all",
  query: "",
  pillar: "all",
  source: "all",
  sort: "score",
  window: "all",
  view: location.hash.replace("#", "") || "digest",
  pageSize: 100,
  cacheMode: "memory",
  nextSweep: Date.now() + SWEEP_MS,
  sweeping: false,
  booted: false,
};

const cache = new SignalCache();
const main = () => document.querySelector("#main");
let renderQueued = false;

const VIEWS = [
  ["digest", "Observatory"],
  ["explore", "Explore"],
  ["charts", "Measured"],
  ["sources", "Feeds"],
  ["bulk", "Deep now"],
  ["agent", "Agents"],
];

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    const active = document.activeElement;
    if (active && (active.matches("input[type=range], input[type=search], select"))) return;
    render();
  });
}

function adapterById(id) {
  return ADAPTERS.find((adapter) => adapter.id === id);
}

function rebuild() {
  const merged = [];
  for (const list of state.bySource.values()) merged.push(...list);
  state.signals = applyClusterBoost(dedupeSignals(merged));
  state.digest = buildDigest(state.signals, [...state.health.values()], new Date().toISOString(), ADAPTERS.length);
  scheduleRender();
}

function setHealth(entry) {
  state.health.set(entry.sourceId, entry);
}

function applySignals(sourceId, signals) {
  state.bySource.set(sourceId, signals);
  rebuild();
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} HTTP ${response.status}`);
  return response.json();
}

async function boot() {
  bindShell();
  const [seed, catalog, bulkIndex, windowIndex] = await Promise.all([
    loadJson("./data/seed-snapshot.json").catch((error) => ({ signals: [], health: [], error: error.message })),
    loadJson("./data/sources-catalog.json").catch(() => null),
    loadJson("./data/bulk-index.json").catch(() => null),
    loadJson("./data/windows/index.json").catch(() => null),
  ]);
  state.catalog = catalog;
  state.bulkIndex = bulkIndex;
  state.windowIndex = windowIndex;
  state.selectedWindow = windowIndex?.newest
    ? (windowIndex.windows || []).find((row) => row.window_iso === windowIndex.newest)?.window || windowIndex.windows?.at(-1)?.window
    : windowIndex?.windows?.at(-1)?.window || null;
  for (const signal of seed.signals || []) {
    if (!state.bySource.has(signal.sourceId)) state.bySource.set(signal.sourceId, []);
    state.bySource.get(signal.sourceId).push(signal);
  }
  for (const row of seed.health || []) setHealth(row);
  state.seedGeneratedAt = seed.generated_at || null;
  rebuild();
  state.cacheMode = await cache.open();
  let cacheHits = 0;
  for (const entry of cache.entries()) {
    const seedRow = state.health.get(entry.sourceId);
    const cacheTime = Date.parse(entry.fetchedAt || 0);
    const seedTime = Date.parse(seedRow?.fetchedAt || 0);
    if (entry.signals?.length && cacheTime >= seedTime) {
      state.bySource.set(entry.sourceId, entry.signals);
      setHealth(entry);
      cacheHits += 1;
    }
  }
  if (cacheHits) rebuild();
  state.booted = true;
  refreshObservatoryLive();
  const stored = Number(localStorage.getItem(LS_SWEEP) || 0);
  state.nextSweep = stored ? stored + SWEEP_MS : Date.now() + SWEEP_MS;
  if (!stored || Date.now() >= state.nextSweep) {
    refreshStale();
  }
  setInterval(tick, 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() >= state.nextSweep) refreshStale();
  });
}

function tick() {
  const node = document.querySelector("#countdown");
  if (!node) return;
  const remain = state.nextSweep - Date.now();
  node.textContent = state.sweeping ? "Sweeping…" : `Next sweep ${fmtClock(remain)}`;
  if (!state.sweeping && remain <= 0 && document.visibilityState === "visible") refreshStale();
}

async function runAdapter(adapter, { force = false } = {}) {
  if (adapter.delivery !== "browser_direct") {
    const existing = state.health.get(adapter.id);
    setHealth({
      sourceId: adapter.id,
      name: adapter.name,
      status: "snapshot",
      fetchedAt: existing?.fetchedAt || state.seedGeneratedAt,
      ttlMinutes: adapter.ttlMinutes,
      count: (state.bySource.get(adapter.id) || []).length,
      latencyMs: null,
      error: null,
      delivery: "snapshot_json",
    });
    return;
  }
  const cached = cache.get(adapter.id);
  if (!force && cached && isFresh({ ...cached, ttlMinutes: adapter.ttlMinutes })) {
    applySignals(adapter.id, cached.signals);
    setHealth(cached);
    return;
  }
  const started = performance.now();
  try {
    const raw = await adapter.collect();
    if (String(adapter.url).includes("coingecko")) await new Promise((resolve) => setTimeout(resolve, 400));
    const fetchedAt = new Date().toISOString();
    const signals = await materialize(adapter, raw, fetchedAt);
    if (!signals.length) throw new Error("No items parsed");
    const entry = {
      sourceId: adapter.id,
      name: adapter.name,
      fetchedAt,
      ttlMinutes: adapter.ttlMinutes,
      signals,
      status: "ok",
      latencyMs: Math.round(performance.now() - started),
      error: null,
      count: signals.length,
      delivery: "browser_direct",
    };
    await cache.put(entry);
    setHealth(entry);
    applySignals(adapter.id, signals);
  } catch (error) {
    const previous = state.bySource.get(adapter.id) || [];
    setHealth({
      sourceId: adapter.id,
      name: adapter.name,
      fetchedAt: cache.get(adapter.id)?.fetchedAt || state.health.get(adapter.id)?.fetchedAt || null,
      ttlMinutes: adapter.ttlMinutes,
      status: previous.length ? "degraded" : "error",
      latencyMs: Math.round(performance.now() - started),
      error: error.message || "Fetch failed",
      count: previous.length,
      delivery: "browser_direct",
    });
    scheduleRender();
  }
}

function adapterNeedsSweepBoost(adapter) {
  const count = (state.bySource.get(adapter.id) || []).length;
  if (!count) return true;
  const status = state.health.get(adapter.id)?.status;
  return status === "error" || status === "degraded";
}

function sortSweepQueue(adapters) {
  return [...adapters].sort((a, b) => {
    const boostA = adapterNeedsSweepBoost(a) ? 0 : 1;
    const boostB = adapterNeedsSweepBoost(b) ? 0 : 1;
    if (boostA !== boostB) return boostA - boostB;
    return a.priority - b.priority;
  });
}

async function refreshStale() {
  if (state.sweeping) return;
  state.sweeping = true;
  scheduleRender();
  const queue = sortSweepQueue(ADAPTERS);
  await mapPool(queue, (adapter) => runAdapter(adapter, { force: false }), { concurrency: 4 });
  state.sweeping = false;
  state.nextSweep = Date.now() + SWEEP_MS;
  localStorage.setItem(LS_SWEEP, String(Date.now()));
  scheduleRender();
}

async function refreshAll() {
  if (state.sweeping) return;
  state.sweeping = true;
  scheduleRender();
  const queue = sortSweepQueue(ADAPTERS);
  await mapPool(queue, (adapter) => runAdapter(adapter, { force: adapter.delivery === "browser_direct" }), { concurrency: 4 });
  state.sweeping = false;
  state.nextSweep = Date.now() + SWEEP_MS;
  localStorage.setItem(LS_SWEEP, String(Date.now()));
  scheduleRender();
}

function haystack(signal) {
  if (!signal._hay) {
    signal._hay = [signal.title, signal.summary, signal.soundByte, signal.source, signal.category, ...(signal.tags || [])]
      .join(" ")
      .toLowerCase();
  }
  return signal._hay;
}

function visibleSignals() {
  const query = state.query.trim().toLowerCase();
  const terms = query ? query.split(/\s+/).filter(Boolean) : [];
  let rows = state.signals;
  if (state.pillar !== "all") rows = rows.filter((signal) => signal.categoryId === state.pillar);
  if (state.source !== "all") rows = rows.filter((signal) => signal.sourceId === state.source);
  if (state.window !== "all") {
    const span = state.window === "24h" ? 864e5 : state.window === "7d" ? 7 * 864e5 : 30 * 864e5;
    const cut = Date.now() - span;
    rows = rows.filter((signal) => Date.parse(signal.timestamp) >= cut);
  }
  if (terms.length) rows = rows.filter((signal) => terms.every((term) => haystack(signal).includes(term)));
  rows = rows.slice();
  if (state.sort === "time") rows.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  else if (state.sort === "relevance" && terms.length) {
    rows.sort((a, b) => relevance(b, terms) - relevance(a, terms) || b.score - a.score);
  } else rows.sort((a, b) => b.score - a.score || Date.parse(b.timestamp) - Date.parse(a.timestamp));
  return rows;
}

function relevance(signal, terms) {
  const hay = haystack(signal);
  return terms.reduce((sum, term) => sum + (hay.includes(term) ? 1 : 0), 0) + signal.score;
}

function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function render() {
  paintChrome();
  const root = main();
  root.replaceChildren();
  if (state.view === "explore") root.append(renderExplore());
  else if (state.view === "charts") root.append(renderChartView());
  else if (state.view === "sources") root.append(renderSources());
  else if (state.view === "bulk") {
    root.append(renderBulk());
    ensureBulkLive();
  } else if (state.view === "agent") root.append(renderAgent());
  else root.append(renderDigest());
}

function paintChrome() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.setAttribute("aria-current", button.dataset.view === state.view ? "page" : "false");
  });
  const ok = [...state.health.values()].filter((row) => row.status === "ok").length;
  const snap = [...state.health.values()].filter((row) => row.status === "snapshot").length;
  const bad = [...state.health.values()].filter((row) => row.status === "error" || row.status === "degraded").length;
  const live = document.querySelector("#live-stats");
  if (live) {
    live.textContent = `${state.signals.length.toLocaleString("en-US")} signals · ${ok} live · ${snap} snapshot · ${bad} degraded`;
  }
  const search = document.querySelector("#search");
  if (search && search.value !== state.query && document.activeElement !== search) search.value = state.query;
}

async function refreshObservatoryLive() {
  if (state.observatoryLoading) return;
  state.observatoryLoading = true;
  try {
    state.observatoryLive = await loadObservatoryLive();
  } catch {
    state.observatoryLive = state.observatoryLive || { liveTopics: [], starlink: [], github: [] };
  } finally {
    state.observatoryLoading = false;
    scheduleRender();
  }
}

function intelCard(title, rows) {
  const list = h("ul", { class: "measured-list" });
  if (!rows.length) list.append(h("li", { class: "muted" }, "No readings in this pull."));
  for (const row of rows) {
    list.append(
      h("li", {}, [
        row.url
          ? h("a", { href: row.url, target: "_blank", rel: "noreferrer" }, row.title)
          : h("strong", {}, row.title),
        row.value ? h("span", {}, row.value) : null,
        row.detail ? h("small", { class: "muted" }, row.detail) : null,
      ]),
    );
  }
  return h("section", { class: "panel tight" }, [h("h2", {}, title), list]);
}

function renderWorldMap(world) {
  const width = 960;
  const height = 420;
  const kinds = ["all", "conflict", "cooperation", "protest", "diplomacy"];
  const filtered = world.events.filter((event) => {
    if (event.lat == null || event.lon == null) return false;
    return state.mapKind === "all" || event.kind === state.mapKind;
  });
  const dots = filtered
    .map((event) => {
      const { x, y } = project(event.lat, event.lon, width, height);
      const r = Math.max(3, Math.min(10, 3 + Math.log2((event.articles || 1) + 1)));
      const fill = event.kind === "conflict" ? "#ff6d4a" : event.kind === "protest" ? "#e4b15a" : event.kind === "cooperation" ? "#7dcea0" : "#7eb6ff";
      return `<a href="${event.url || "#"}" target="_blank" rel="noreferrer"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}" opacity="0.85"><title>${event.title.replace(/</g, "")}</title></circle></a>`;
    })
    .join("");
  const windows = state.windowIndex?.windows || [];
  const idx = Math.max(0, windows.findIndex((row) => row.window === state.selectedWindow));
  const map = h("section", { class: "panel world-map" }, [
    h("h2", {}, "World events"),
    h(
      "p",
      { class: "muted" },
      "Map dots are geocoded events from the latest seed slice. The slider changes country counts, headlines, and volume from each archived 15-minute export.",
    ),
    h(
      "div",
      { class: "map-filters" },
      kinds.map((kind) =>
        h(
          "button",
          {
            type: "button",
            class: state.mapKind === kind ? "chip on" : "chip",
            onClick: () => {
              state.mapKind = kind;
              render();
            },
          },
          kind,
        ),
      ),
    ),
  ]);
  const svgWrap = h("div", { class: "map-svg" });
  svgWrap.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="World event map">
    <rect width="${width}" height="${height}" fill="#0c120d"></rect>
    ${[...Array(7)].map((_, i) => `<line x1="0" y1="${(i * height) / 6}" x2="${width}" y2="${(i * height) / 6}" stroke="#243024"/>`).join("")}
    ${[...Array(13)].map((_, i) => `<line x1="${(i * width) / 12}" y1="0" x2="${(i * width) / 12}" y2="${height}" stroke="#243024"/>`).join("")}
    ${dots}
  </svg>`;
  map.append(svgWrap);
  if (windows.length) {
    map.append(
      h("label", { class: "map-slider" }, [
        `Window ${windows[idx]?.window_iso || ""} · ${windows[idx]?.event_count || "—"} events · tone ${windows[idx]?.tone_avg ?? "—"}`,
        h("input", {
          type: "range",
          min: "0",
          max: String(windows.length - 1),
          value: String(idx),
          onChange: (event) => {
            const next = windows[Number(event.target.value)];
            if (!next) return;
            state.selectedWindow = next.window;
            render();
          },
        }),
      ]),
    );
  }
  return map;
}

function renderDigest() {
  const digest = digestNow();
  const book = analyze(state.signals);
  const obs = buildObservatory(state.signals, state.windowIndex, state.selectedWindow, state.observatoryLive);
  const wrap = h("div", { class: "view observatory" });
  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Global intelligence"),
      h("p", {}, "Actual events, research, filings, attention, software, and orbital readings from this 15-minute pull. Detections name what changed, when, and how sure we are."),
    ]),
  );
  wrap.append(h("p", { class: "brief" }, book.lead || digest.headline || "The seed is still loading."));
  const tape = h("div", { class: "tape" });
  for (const coin of book.tape) {
    const change = Number(coin.metrics.change_pct);
    tape.append(
      h("a", { href: coin.url, target: "_blank", rel: "noreferrer" }, [
        h("b", {}, coin.metrics.symbol || coin.title),
        h("strong", {}, fmtUsd(coin.metrics.price_usd)),
        h("em", { class: change >= 0 ? "up" : "down" }, fmtPct(change)),
      ]),
    );
  }
  if (tape.childNodes.length) wrap.append(tape);

  const feed = h("div", { class: "intel-feed" });
  if (!obs.detections.length) feed.append(h("p", { class: "muted" }, "No detections cleared the thresholds in this window."));
  for (const det of obs.detections) {
    feed.append(
      h("article", { class: "intel-card" }, [
        h("p", { class: "kicker" }, det.kind),
        h("h3", {}, det.what),
        h("p", {}, `When: ${det.when || "this pull"}`),
        h("p", { class: "muted" }, `Sources: ${det.sources.join(" · ")}`),
        h("p", { class: "muted" }, `How unusual: ${det.unusual}`),
        det.related ? h("p", {}, `Related: ${det.related}`) : null,
        h("p", { class: "muted" }, det.confidence),
      ]),
    );
  }
  wrap.append(h("section", { class: "panel" }, [h("h2", {}, "Intelligence feed"), feed]));
  wrap.append(renderWorldMap(obs.world));

  wrap.append(
    h("div", { class: "obs-grid" }, [
      intelCard(
        "Conflict / cooperation / protest",
        Object.entries(obs.world.byKind).map(([kind, count]) => ({
          title: kind,
          value: `${count} seed events`,
        })),
      ),
      intelCard(
        "Countries in the selected export",
        obs.world.countries.map((row) => ({ title: row.code, value: `${row.count} events` })),
      ),
      intelCard(
        "Cross-actor events",
        obs.world.pairs.map((row) => ({ title: `${row.a} ↔ ${row.b}`, url: row.url, detail: row.title })),
      ),
      intelCard(
        "Window headlines",
        (obs.world.headlines || []).slice(0, 8).map((row) => ({ title: row.title, url: row.url })),
      ),
    ]),
  );

  const topicRows = (obs.liveTopics.length ? obs.liveTopics : obs.research.topics).map((row) => ({
    title: row.label,
    value:
      row.growth != null
        ? `${row.count} works / 90d · ${row.growth >= 0 ? "+" : ""}${Math.round(row.growth * 100)}% vs prior 90d`
        : `${row.count} titles this pull`,
    url: row.key ? `https://openalex.org/${String(row.key).replace("https://openalex.org/", "")}` : null,
  }));
  wrap.append(
    h("div", { class: "obs-grid" }, [
      intelCard("Emerging research radar", topicRows),
      intelCard(
        "Latest papers",
        obs.research.papers.slice(0, 8).map((paper) => ({
          title: paper.title,
          url: paper.url,
          detail: paper.source,
          value: paper.metrics?.cited_by != null ? `${paper.metrics.cited_by} citations` : "",
        })),
      ),
    ]),
  );

  wrap.append(
    h("section", { class: "panel" }, [
      h("h2", {}, "Corporate profiles"),
      h("p", { class: "muted" }, "SEC filing identity joined to GLEIF when the legal name overlaps. Financials appear when the filing text carries them."),
      h(
        "div",
        { class: "profile-grid" },
        obs.finance.profiles.map((profile) =>
          h("article", { class: "profile" }, [
            h("p", { class: "kicker" }, profile.form),
            h("h3", {}, [h("a", { href: profile.url, target: "_blank", rel: "noreferrer" }, profile.company)]),
            h("p", {}, `CIK ${profile.cik || "—"}`),
            h("p", { class: "muted" }, profile.lei ? `LEI match: ${profile.lei}` : "No GLEIF name overlap in this pull"),
            h("p", { class: "muted" }, profile.when ? String(profile.when).slice(0, 16).replace("T", " ") + "Z" : ""),
          ]),
        ),
      ),
    ]),
  );
  wrap.append(
    h("div", { class: "obs-grid" }, [
      intelCard("US debt", obs.finance.debtUsd != null ? [{ title: obs.finance.debtTitle || "Debt outstanding", value: fmtUsd(obs.finance.debtUsd) }] : []),
      intelCard(
        "FX readings",
        obs.finance.fx.map((row) => ({ title: row.title, url: row.url, value: primaryMetric(row) || row.summary, detail: row.source })),
      ),
    ]),
  );

  wrap.append(
    h("div", { class: "obs-grid" }, [
      intelCard(
        "Public attention",
        obs.knowledge.views.map((row) => ({
          title: row.title,
          url: row.url,
          value: row.metrics?.views != null ? `${Number(row.metrics.views).toLocaleString("en-US")} views` : "",
          detail: row.metrics?.rank != null ? `rank ${row.metrics.rank}` : row.source,
        })),
      ),
      intelCard(
        "Software adoption",
        obs.tech.repos.map((row) => ({
          title: row.title,
          url: row.url,
          value: row.metrics?.stars != null ? `★ ${row.metrics.stars}` : "",
          detail: row.summary || row.source,
        })),
      ),
    ]),
  );

  wrap.append(
    h("div", { class: "obs-grid" }, [
      intelCard(
        "Clinical trials",
        obs.health.trials.map((row) => ({ title: row.title, url: row.url, detail: row.summary })),
      ),
      intelCard(
        "Labor demand",
        obs.health.jobs.map((row) => ({
          title: row.title,
          url: row.url,
          value:
            row.metrics?.min_salary || row.metrics?.max_salary
              ? `${row.metrics.min_salary || "?"}–${row.metrics.max_salary || "?"}`
              : "",
          detail: row.source,
        })),
      ),
    ]),
  );

  const orbit = h("section", { class: "panel" }, [
    h("h2", {}, "Starlink constellation"),
    h(
      "p",
      { class: "muted" },
      obs.space.count
        ? `${Number(obs.space.count).toLocaleString("en-US")} tracked objects${
            obs.space.inclination
              ? ` · inclination ${obs.space.inclination.min.toFixed(1)}–${obs.space.inclination.max.toFixed(1)}°`
              : ""
          }`
        : "Waiting on CelesTrak GP.",
    ),
  ]);
  if (obs.space.sample?.length) {
    const ow = 960;
    const oh = 280;
    const dots = obs.space.sample
      .filter((row) => row.inc != null && row.motion != null)
      .map((row) => {
        const x = ((row.inc - 0) / 110) * (ow - 40) + 20;
        const y = oh - 20 - ((row.motion - 12) / 6) * (oh - 40);
        return `<circle cx="${x.toFixed(1)}" cy="${Math.max(12, Math.min(oh - 12, y)).toFixed(1)}" r="3" fill="#7eb6ff"><title>${row.name}</title></circle>`;
      })
      .join("");
    const plot = h("div", { class: "map-svg" });
    plot.innerHTML = `<svg viewBox="0 0 ${ow} ${oh}" role="img" aria-label="Starlink inclination vs mean motion"><rect width="${ow}" height="${oh}" fill="#0c120d"></rect>${dots}</svg>`;
    orbit.append(plot);
    orbit.append(h("p", { class: "muted" }, "Each dot is a satellite: x = inclination, y = mean motion (orbits/day)."));
  }
  wrap.append(orbit);

  const briefing = digest.briefing || {};
  const tell = briefing.tell_a_human || [];
  const watch = briefing.watch_now || [];
  if (tell.length || watch.length) {
    wrap.append(
      h("section", { class: "briefing" }, [
        tell.length
          ? h("article", { class: "briefing-card briefing-tell" }, [
              h("p", { class: "kicker" }, "Tell a human"),
              h("ul", {}, tell.map((line) => h("li", {}, line))),
            ])
          : null,
        watch.length
          ? h("article", { class: "briefing-card briefing-watch" }, [
              h("p", { class: "kicker" }, "Watch now"),
              h("ul", {}, watch.map((line) => h("li", {}, line))),
            ])
          : null,
        h("footer", { class: "briefing-foot" }, [
          h("span", {}, `Window ${digest.window_minutes || 15} min${briefing.gdelt_window ? ` · GDELT ${briefing.gdelt_window}` : ""}`),
          h("button", { type: "button", class: "text-btn", onClick: () => copyText(digestPrompt(digest), "Briefing prompt copied") }, "Copy briefing prompt"),
          h("span", { id: "copy-status", class: "muted", "aria-live": "polite" }, ""),
        ]),
      ]),
    );
  }

  return wrap;
}

function regimeFormula(book) {
  if (!book.regime.parts.length) return "Score needs the fear index, a liquid coin book, and a BTC print.";
  const terms = book.regime.parts.map((part) => `${part.weight}×${part.input.toFixed(2)} (${part.name})`);
  return terms.join(" + ") + ` = ${book.regime.score}`;
}

function statCell(label, value, note) {
  return h("div", { class: "stat" }, [h("span", {}, label), h("b", {}, value), h("small", {}, note)]);
}

function digestNow() {
  return (
    state.digest ||
    buildDigest(state.signals, [...state.health.values()], new Date().toISOString(), ADAPTERS.length)
  );
}

function renderAlertsSection(alerts) {
  if (!alerts?.length) return null;
  const row = h("div", { class: "alert-row" });
  for (const alert of alerts) {
    row.append(
      h("a", { href: alert.url || "#", target: "_blank", rel: "noreferrer" }, [
        h("em", {}, alert.kind),
        h("b", {}, alert.title),
        h("small", {}, alert.severity != null ? String(alert.severity) : ""),
      ]),
    );
  }
  return h("section", { class: "panel tight" }, [h("h2", {}, `Alerts · ${alerts.length}`), row]);
}

function renderPillarGrid(categories) {
  const grid = h("div", { class: "pillar-grid" });
  let columns = 0;
  for (const pillar of PILLARS) {
    const bytes = categories?.[pillar.id] || [];
    if (!bytes.length) continue;
    columns += 1;
    const col = h("article", { class: `pillar pillar-${pillar.id}` }, [
      h("header", {}, [h("h2", {}, pillar.label), h("span", { class: "pill" }, String(bytes.length))]),
      ...bytes.map((item) =>
        h("a", { class: "byte", href: item.url, target: "_blank", rel: "noreferrer" }, [
          h("strong", {}, item.title),
          h("span", {}, item.why_it_matters),
          h("small", {}, `${item.source} · ${item.score != null ? Number(item.score).toFixed(2) : "—"}`),
        ]),
      ),
    ]);
    grid.append(col);
  }
  if (!columns) return null;
  return h("section", { class: "panel" }, [h("h2", {}, "Desks"), grid]);
}

function renderOpportunitiesSection(opportunities) {
  if (!opportunities?.length) return null;
  const list = h("div", { class: "feed" });
  for (const item of opportunities) {
    list.append(
      h("article", { class: "card pillar-jobs" }, [
        h("header", {}, [h("span", { class: "pill" }, item.kind || "opportunity"), h("small", {}, item.source || "")]),
        h("a", { href: item.url, target: "_blank", rel: "noreferrer" }, h("h3", {}, item.title)),
        h("p", {}, item.why_it_matters),
      ]),
    );
  }
  return h("section", { class: "panel" }, [h("h2", {}, `Opportunities · ${opportunities.length}`), list]);
}

function renderMoversStrip(movers) {
  const crypto = movers?.crypto || [];
  const fx = movers?.fx || [];
  if (!crypto.length && !fx.length) return null;
  const row = h("div", { class: "mover-row" });
  for (const coin of crypto) {
    const change = Number(coin.change_pct);
    row.append(
      h("a", { class: `mover ${change >= 0 ? "up" : "down"}`, href: coin.url || "#", target: "_blank", rel: "noreferrer" }, [
        h("b", {}, coin.symbol || coin.name),
        h("span", {}, fmtPct(change)),
        h("small", {}, coin.price_usd != null ? fmtUsd(coin.price_usd) : ""),
      ]),
    );
  }
  for (const pair of fx) {
    row.append(
      h("a", { class: "mover", href: pair.url || "#", target: "_blank", rel: "noreferrer" }, [
        h("b", {}, pair.pair),
        h("span", {}, pair.rate != null ? Number(pair.rate).toFixed(4) : "—"),
        h("small", {}, "FX"),
      ]),
    );
  }
  return h("section", { class: "panel tight" }, [h("h2", {}, "Movers"), row]);
}

function adapterHealthStatus(adapter) {
  const row = state.health.get(adapter.id);
  if (!row || row.status === "pending") return "missing";
  if (row.status === "ok" || row.status === "snapshot") return row.status;
  if (row.status === "degraded" || row.status === "error") return "error";
  return "missing";
}

function adapterIsSilent(adapter) {
  return !(state.bySource.get(adapter.id) || []).length;
}

function agentDigestExport(digest) {
  const payload = {
    generated_at: digest.generated_at,
    window_minutes: digest.window_minutes,
    headline: digest.headline,
    briefing: digest.briefing,
    categories: digest.categories,
    alerts: digest.alerts,
    opportunities: digest.opportunities,
    movers: digest.movers,
    stats: digest.stats,
  };
  if (digest.coverage) payload.coverage = digest.coverage;
  if (digest.analysis) payload.analysis = digest.analysis;
  if (digest.gdelt) payload.gdelt = digest.gdelt;
  return payload;
}

function buildSignalIndexExport() {
  const digest =
    state.digest ||
    buildDigest(state.signals, [...state.health.values()], new Date().toISOString(), ADAPTERS.length);
  const bySource = {};
  for (const adapter of ADAPTERS) bySource[adapter.id] = (state.bySource.get(adapter.id) || []).length;
  for (const [id, list] of state.bySource) {
    if (bySource[id] == null) bySource[id] = list.length;
  }
  return {
    generated_at: digest.generated_at || state.seedGeneratedAt || new Date().toISOString(),
    count: state.signals.length,
    bySource,
    sample: state.signals.slice(0, 200).map((signal) => ({
      id: signal.id,
      title: signal.title,
      url: signal.url,
    })),
  };
}

function renderDeskRundown() {
  const section = h("section", { class: "desk-rundown panel tight" }, [
    h("h2", {}, "Desk rundown"),
    h("p", { class: "muted" }, "Top scored titles per desk — switch Desk to drill in."),
  ]);
  const grid = h("div", { class: "desk-rundown-grid" });
  for (const pillar of PILLARS) {
    const top = state.signals
      .filter((signal) => signal.categoryId === pillar.id)
      .sort((a, b) => b.score - a.score || Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, 3);
    grid.append(
      h("article", { class: `desk-rundown-col pillar-${pillar.id}` }, [
        h("h3", {}, pillar.label),
        h(
          "ol",
          {},
          top.length
            ? top.map((signal) =>
                h("li", {}, [
                  signal.url
                    ? h(
                        "a",
                        {
                          href: signal.url,
                          target: "_blank",
                          rel: "noreferrer",
                          onClick: (event) => event.stopPropagation(),
                        },
                        signal.title,
                      )
                    : signal.title,
                ]),
              )
            : [h("li", { class: "muted" }, "No signals yet")],
        ),
      ]),
    );
  }
  section.append(grid);
  return section;
}

function renderExplore() {
  const rows = visibleSignals();
  const shown = rows.slice(0, state.pageSize);
  const total = state.signals.length;
  const hiddenByFilters = total - rows.length;
  const wrap = h("div", { class: "view" });
  const sources = [...new Set(state.signals.map((signal) => signal.sourceId))].sort();
  const controls = h("div", { class: "filters" }, [
    h("label", {}, [
      "Desk",
      select(
        "pillar",
        [["all", "All desks"], ...PILLARS.map((pillar) => [pillar.id, pillar.label])],
        state.pillar,
        (value) => {
          state.pillar = value;
          state.pageSize = 100;
        },
      ),
    ]),
    h("label", {}, [
      "Source",
      select(
        "source",
        [["all", "All sources"], ...sources.map((id) => [id, adapterById(id)?.name || id])],
        state.source,
        (value) => {
          state.source = value;
          state.pageSize = 100;
        },
      ),
    ]),
    h("label", {}, [
      "Sort",
      select(
        "sort",
        [
          ["score", "Signal score"],
          ["time", "Recency"],
          ["relevance", "Relevance"],
        ],
        state.sort,
        (value) => {
          state.sort = value;
        },
      ),
    ]),
    h("label", {}, [
      "Window",
      select(
        "window",
        [
          ["all", "Any time"],
          ["24h", "Past 24 hours"],
          ["7d", "Past 7 days"],
          ["30d", "Past 30 days"],
        ],
        state.window,
        (value) => {
          state.window = value;
          state.pageSize = 100;
        },
      ),
    ]),
  ]);
  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Signal explorer"),
      h(
        "p",
        {},
        hiddenByFilters > 0
          ? `${rows.length.toLocaleString("en-US")} showing · ${hiddenByFilters.toLocaleString("en-US")} hidden by filters`
          : `${rows.length.toLocaleString("en-US")} signals`,
      ),
    ]),
  );
  wrap.append(controls);
  if (state.pillar === "all" && !state.query.trim()) {
    wrap.append(renderDeskRundown());
  }
  const list = h("div", { class: "feed" });
  if (!shown.length) {
    const empty =
      hiddenByFilters > 0
        ? `Nothing in this slice. ${hiddenByFilters.toLocaleString("en-US")} signal${hiddenByFilters === 1 ? "" : "s"} hidden by current filters — clear Desk, Source, Window, or search.`
        : "Nothing in this slice. Clear a filter or wait for the next sweep.";
    list.append(h("p", { class: "empty" }, empty));
  }
  for (const signal of shown) list.append(signalCard(signal));
  wrap.append(list);
  if (rows.length > shown.length) {
    wrap.append(
      h(
        "button",
        {
          type: "button",
          class: "load-more",
          onClick: () => {
            state.pageSize += 100;
            render();
          },
        },
        `Show more · ${rows.length - shown.length} left`,
      ),
    );
  }
  return wrap;
}

function signalCard(signal) {
  return h(
    "article",
    {
      class: `card pillar-${signal.categoryId}`,
      tabIndex: "0",
      onClick: () => openDetail(signal.id),
      onKeydown: (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openDetail(signal.id);
        }
      },
    },
    [
      h("header", {}, [
        h("span", { class: "pill" }, signal.category),
        h("span", { class: "meta" }, `${signal.source} · ${fmtAge(signal.timestamp)}`),
      ]),
      h("h3", {}, signal.title),
      h("p", { class: "metric-line" }, primaryMetric(signal) || signal.kind),
      h("p", {}, signal.soundByte),
      h("footer", {}, [
        h("span", {}, signal.source),
        signal.url
          ? h("a", { href: signal.url, target: "_blank", rel: "noreferrer", onClick: (event) => event.stopPropagation() }, "Open")
          : null,
      ]),
    ],
  );
}

function select(name, options, current, onChange) {
  const node = h(
    "select",
    {
      name,
      onChange: (event) => {
        onChange(event.target.value);
        render();
      },
    },
    options.map(([value, label]) => h("option", { value, selected: value === current ? "selected" : null }, label)),
  );
  return node;
}

function renderChartView() {
  const wrap = h("div", { class: "view" });
  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Measured readings"),
      h("p", {}, "Actual prices, rates, magnitudes, and metrics from this pull — not a catalog of which source types exist."),
    ]),
  );
  const grid = h("div", { class: "measured-grid" });
  grid.innerHTML = renderCharts(state.signals, state.health);
  wrap.append(grid);
  return wrap;
}

function renderSources() {
  const wrap = h("div", { class: "view" });
  const query = (state.sourceQuery || "").trim().toLowerCase();
  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Feeds"),
      h("p", {}, "Newest reading from each live feed in this browser session. Search filters the list."),
    ]),
  );
  wrap.append(
    h("div", { class: "filters" }, [
      h("label", {}, [
        "Search",
        h("input", {
          type: "search",
          value: state.sourceQuery || "",
          placeholder: "Feed name or id",
          id: "source-search",
          onInput: (event) => {
            state.sourceQuery = event.target.value;
            state.focusSourceSearch = true;
            render();
          },
        }),
      ]),
    ]),
  );

  const wired = h("div", { class: "health-list" });
  const ordered = [...ADAPTERS]
    .filter((adapter) => {
      if (!query) return true;
      return `${adapter.name} ${adapter.id} ${adapter.categoryLabel}`.toLowerCase().includes(query);
    })
    .sort((a, b) => {
      const aN = (state.bySource.get(a.id) || []).length ? 0 : 1;
      const bN = (state.bySource.get(b.id) || []).length ? 0 : 1;
      return aN - bN || a.name.localeCompare(b.name);
    });
  for (const adapter of ordered) {
    const row = state.health.get(adapter.id);
    const status = adapterHealthStatus(adapter);
    const silent = adapterIsSilent(adapter);
    const signals = state.bySource.get(adapter.id) || [];
    const latest = [...signals].sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0))[0];
    const remain = row?.fetchedAt ? adapter.ttlMinutes * 60000 - (Date.now() - Date.parse(row.fetchedAt)) : null;
    wired.append(
      h("article", { class: `health health-${status}${silent ? " health-silent" : ""}` }, [
        h("header", {}, [
          h("strong", {}, adapter.name),
          h("span", { class: `status status-${status}` }, status),
          silent ? h("span", { class: "status status-silent" }, "silent") : null,
        ]),
        latest
          ? h("p", {}, [
              h("a", { href: latest.url || "#", target: "_blank", rel: "noreferrer" }, latest.title),
            ])
          : h("p", { class: "muted" }, row?.error ? `No data — ${row.error}` : "No data in this pull yet."),
        latest?.soundByte || latest?.summary
          ? h("p", { class: "muted" }, latest.soundByte || latest.summary)
          : null,
        h("p", { class: "muted" }, [
          latest?.timestamp ? `${latest.timestamp.slice(0, 16).replace("T", " ")}Z` : "",
          remain != null ? `${latest?.timestamp ? " · " : ""}${remain > 0 ? `${fmtClock(remain)} left` : "due"}` : "",
        ]),
        adapter.delivery === "browser_direct"
          ? h(
              "button",
              {
                type: "button",
                class: "text-btn",
                onClick: () => runAdapter(adapter, { force: true }),
              },
              "Refresh source",
            )
          : h("span", { class: "muted" }, "Served from the committed snapshot."),
      ]),
    );
  }
  wrap.append(h("section", {}, [h("h2", {}, `Readings · ${ordered.length}`), wired]));
  if (state.focusSourceSearch) {
    queueMicrotask(() => {
      const field = document.querySelector("#source-search");
      if (!field) return;
      const pos = field.value.length;
      field.focus();
      field.setSelectionRange(pos, pos);
      state.focusSourceSearch = false;
    });
  }
  return wrap;
}

function ensureBulkLive(force = false) {
  if (state.bulkLiveLoading) return;
  if (!force && state.bulkLive?.desks?.length) return;
  refreshBulkLive();
}

async function refreshBulkLive() {
  if (state.bulkLiveLoading) return;
  state.bulkLiveLoading = true;
  state.bulkLiveError = null;
  scheduleRender();
  try {
    const digest = digestNow();
    state.bulkLive = await loadAllBulkDesks(digest, state.signals);
  } catch (error) {
    state.bulkLiveError = error.message || String(error);
  } finally {
    state.bulkLiveLoading = false;
    scheduleRender();
  }
}

function renderBulk() {
  const wrap = h("div", { class: "view" });
  const digest = digestNow();
  const ctx = state.bulkLive?.ctx || extractBulkContext(digest, state.signals);
  const desks = state.bulkLive?.desks || [];

  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Deep archives · now"),
      h("p", {}, "Not a warehouse inventory. Each desk queries the live edge of a bulk corpus against this 15-minute window — what to read, file, or check next."),
    ]),
  );

  wrap.append(
    h("section", { class: "bulk-hero bulk-now-hero" }, [
      h("p", { class: "kicker" }, "Query context from Digest"),
      h("p", { class: "bulk-query" }, ctx.query || "—"),
      h("p", { class: "muted" }, [
        ctx.places.length ? `Places: ${ctx.places.join(", ")} · ` : "",
        ctx.topics.length ? `Topics: ${ctx.topics.slice(0, 6).join(", ")} · ` : "",
        ctx.window ? `GDELT ${ctx.window}` : "Waiting on GDELT window",
      ]),
      h("div", { class: "bulk-toolbar" }, [
        h(
          "button",
          {
            type: "button",
            disabled: state.bulkLiveLoading ? "disabled" : null,
            onClick: () => refreshBulkLive(),
          },
          state.bulkLiveLoading ? "Querying corpora…" : "Refresh live slices",
        ),
        state.bulkLive?.fetchedAt
          ? h("span", { class: "muted" }, `Fetched ${state.bulkLive.fetchedAt.slice(0, 19).replace("T", " ")}Z`)
          : h("span", { class: "muted" }, "Open this tab to pull live hits"),
      ]),
      state.bulkLiveError ? h("p", { class: "danger" }, state.bulkLiveError) : null,
    ]),
  );

  if (!desks.length && state.bulkLiveLoading) {
    wrap.append(h("p", { class: "muted" }, "Pulling OpenAlex, Crossref, Wikipedia attention, SEC filings, GDELT, and the rest against this window…"));
  }

  const grid = h("div", { class: "bulk-now-grid" });
  for (const desk of desks) {
    const list = h("ul", { class: "bulk-hits" });
    if (!desk.hits?.length) {
      list.append(h("li", { class: "muted" }, desk.error ? `No live hits (${desk.error})` : "No live hits yet — refresh or wait for seed signals."));
    } else {
      for (const row of desk.hits.slice(0, 7)) {
        list.append(
          h("li", {}, [
            h("a", { href: row.url || "#", target: "_blank", rel: "noreferrer" }, row.title),
            row.why ? h("span", {}, row.why) : null,
            row.meta ? h("small", { class: "muted" }, row.meta) : null,
          ]),
        );
      }
    }
    grid.append(
      h("article", { class: "bulk-now" }, [
        h("header", {}, [
          h("p", { class: "kicker" }, desk.cadence),
          h("h2", {}, desk.name),
          h("p", { class: "bulk-action" }, desk.action),
        ]),
        list,
        h("footer", { class: "bulk-now-foot" }, [
          h("a", { href: desk.endpoint, target: "_blank", rel: "noreferrer" }, "Open live endpoint"),
          desk.error ? h("span", { class: "danger" }, desk.error) : null,
        ]),
      ]),
    );
  }
  wrap.append(grid);
  return wrap;
}

function renderAgent() {
  const digest = digestNow();
  const wrap = h("div", { class: "view" });
  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Agent toolkit"),
      h("p", {}, "Copy the in-browser digest export, the full signal index sample, or fetch static JSON — including windows/current.json for the committed slice and Deep now live bulk queries."),
    ]),
  );
  const briefing = digest.briefing || {};
  if (briefing.instruction) {
    wrap.append(
      h("section", { class: "panel briefing-panel" }, [
        h("h2", {}, "Briefing for your agent"),
        briefing.instruction ? h("p", {}, briefing.instruction) : null,
        h("p", { class: "muted" }, `${briefing.tell_a_human?.length || 0} tell-a-human lines and ${briefing.watch_now?.length || 0} watch-now items are on the Digest desk and included in every copy button below. Refreshes every ${briefing.next_refresh_minutes || 15} minutes.`),
      ]),
    );
  }
  const actions = h("div", { class: "agent-actions" }, [
    h(
      "button",
      { type: "button", onClick: () => copyText(JSON.stringify(agentDigestExport(digest), null, 2), "Digest export copied") },
      "Copy digest export",
    ),
    h(
      "button",
      { type: "button", onClick: () => copyText(JSON.stringify(buildSignalIndexExport(), null, 2), "Signal index copied") },
      "Copy full signal index",
    ),
    h("button", { type: "button", onClick: () => copyText(digestMarkdown(digest), "Markdown copied") }, "Copy Markdown"),
    h("button", { type: "button", onClick: () => copyText(digestPrompt(digest), "Prompt copied") }, "Copy briefing prompt"),
  ]);
  wrap.append(actions);
  wrap.append(h("p", { id: "copy-status", class: "muted", "aria-live": "polite" }, ""));
  const links = h("ul", { class: "agent-links" });
  for (const [href, label] of [
    ["./data/windows/current.json", "Current 15-minute world slice"],
    ["./data/windows/index.json", "Index of recent 15-minute windows"],
    ["./data/digest.json", "Seed digest JSON"],
    ["./data/seed-snapshot.json", "Full seed signals"],
    ["./data/search-index.json", "Compact search index"],
  ]) {
    links.append(h("li", {}, [h("a", { href, target: "_blank", rel: "noreferrer" }, label), h("code", {}, href.replace("./", ""))]));
  }
  wrap.append(
    h("section", { class: "panel" }, [
      h("h2", {}, "Static JSON"),
      h(
        "p",
        { class: "muted" },
        "Use windows/current.json for the frozen 15-minute payload; open Deep now for live archive slices against this window.",
      ),
      links,
    ]),
  );
  const pre = h("pre", { class: "digest-preview" }, digest.headline);
  wrap.append(h("section", { class: "panel" }, [h("h2", {}, "Headline in this browser"), pre]));
  return wrap;
}

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = h("textarea", { class: "offscreen" }, text);
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  const status = document.querySelector("#copy-status");
  if (status) status.textContent = message;
}

function openDetail(id) {
  const signal = state.signals.find((item) => item.id === id);
  if (!signal) return;
  const dialog = document.querySelector("#detail");
  const metrics = Object.entries(signal.metrics || {}).filter(([, value]) => value != null && value !== "");
  dialog.replaceChildren(
    h("article", { class: "detail" }, [
      h("header", {}, [
        h("span", { class: "pill" }, signal.category),
        h("button", { type: "button", class: "text-btn", onClick: () => dialog.close() }, "Close"),
      ]),
      h("h2", {}, signal.title),
      h("p", { class: "lead" }, signal.soundByte),
      h("p", {}, signal.summary),
      h("dl", {}, [
        h("div", {}, [h("dt", {}, "Source"), h("dd", {}, signal.source)]),
        h("div", {}, [h("dt", {}, "When"), h("dd", {}, `${signal.timestamp} · ${fmtAge(signal.timestamp)}`)]),
        h("div", {}, [h("dt", {}, "Score"), h("dd", {}, signal.score.toFixed(3))]),
        h("div", {}, [h("dt", {}, "Delivery"), h("dd", {}, signal.delivery || "")]),
        h("div", {}, [h("dt", {}, "Kind"), h("dd", {}, signal.kind)]),
      ]),
      metrics.length
        ? h(
            "ul",
            { class: "metric-list" },
            metrics.map(([key, value]) => h("li", {}, [h("span", {}, key), h("b", {}, formatMetric(key, value))])),
          )
        : null,
      signal.tags?.length ? h("p", { class: "tags" }, signal.tags.map((tag) => h("span", {}, tag))) : null,
      h("div", { class: "detail-actions" }, [
        signal.url ? h("a", { class: "button", href: signal.url, target: "_blank", rel: "noreferrer" }, "Open original") : null,
        h(
          "button",
          {
            type: "button",
            onClick: () => copyText(JSON.stringify(signal, null, 2), "Signal JSON copied"),
          },
          "Copy signal JSON",
        ),
      ]),
    ]),
  );
  if (!dialog.open) dialog.showModal();
}

function formatMetric(key, value) {
  if (typeof value === "number" && /usd|price|tvl|debt|market_cap|amount/i.test(key)) return fmtUsd(value);
  if (typeof value === "number" && /pct|change/i.test(key)) return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
  if (typeof value === "number") return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return String(value);
}

function bindShell() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      if (state.view !== "explore") {
        state.query = "";
        input.value = "";
      }
      location.hash = state.view;
      render();
    });
  });
  const form = document.querySelector("#search-form");
  const input = document.querySelector("#search");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    state.query = input.value;
    state.view = "explore";
    location.hash = "explore";
    state.pageSize = 100;
    render();
  });
  const onSearchInput = () => {
    state.query = input.value;
    if (state.view === "explore") {
      state.pageSize = 100;
      scheduleRender();
    }
  };
  input.addEventListener("input", onSearchInput);
  input.addEventListener("search", onSearchInput);
  document.querySelector("#refresh").addEventListener("click", () => refreshAll());
  const themeButton = document.querySelector("#theme");
  themeButton.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    localStorage.setItem(LS_THEME, next);
    themeButton.textContent = next === "light" ? "Dark" : "Light";
    themeButton.setAttribute("aria-pressed", next === "light" ? "true" : "false");
  });
  themeButton.textContent = document.documentElement.dataset.theme === "light" ? "Dark" : "Light";
  window.addEventListener("hashchange", () => {
    const next = location.hash.replace("#", "");
    if (VIEWS.some(([id]) => id === next) && next !== state.view) {
      state.view = next;
      render();
    }
  });
  document.addEventListener("keydown", (event) => {
    const tag = document.activeElement?.tagName;
    if (event.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
      event.preventDefault();
      input.focus();
      input.select();
    }
    if (event.key === "Escape") {
      document.querySelector("#detail")?.close();
    }
  });
  document.querySelector("#detail").addEventListener("click", (event) => {
    if (event.target.id === "detail") event.currentTarget.close();
  });
}

boot().catch((error) => {
  main().replaceChildren(h("p", { class: "empty" }, `Mushroom failed to start: ${error.message}`));
});
