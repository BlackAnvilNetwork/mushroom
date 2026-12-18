import { ADAPTERS } from "./adapters.js";
import { WAVE2_ADAPTERS } from "./adapters-wave2.js";
import { extractBulkContext, loadAllBulkDesks } from "./bulk-live.js";
import { isFresh, SignalCache } from "./cache.js";
import { renderCharts } from "./charts.js";
import { buildDigest, digestMarkdown, digestPrompt } from "./digest.js";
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
  ["digest", "Digest"],
  ["explore", "Explore"],
  ["charts", "Charts"],
  ["sources", "Sources"],
  ["bulk", "Deep now"],
  ["agent", "Agents"],
];

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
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
  const [seed, catalog, bulkIndex] = await Promise.all([
    loadJson("./data/seed-snapshot.json").catch((error) => ({ signals: [], health: [], error: error.message })),
    loadJson("./data/sources-catalog.json").catch(() => null),
    loadJson("./data/bulk-index.json").catch(() => null),
  ]);
  state.catalog = catalog;
  state.bulkIndex = bulkIndex;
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

function renderDigest() {
  const digest = digestNow();
  const book = analyze(state.signals);
  const wrap = h("div", { class: "view" });
  const regime = h("div", { class: "regime" }, [
    h("div", {}, [
      h("p", { class: "kicker" }, "15-minute book"),
      h("h1", {}, book.regime.score == null ? "Waiting on the tape" : `${book.regime.score} · ${book.regime.label}`),
    ]),
    h("p", { class: "formula" }, regimeFormula(book)),
  ]);
  wrap.append(regime);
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

  wrap.append(
    h("div", { class: "statbar" }, [
      statCell("Median 24h", book.cross.median == null ? "—" : fmtPct(book.cross.median), `n=${book.cross.n} liquid`),
      statCell("Sigma", book.cross.stdev == null ? "—" : `${book.cross.stdev.toFixed(2)} pp`, "sample σ"),
      statCell("Breadth", book.cross.breadth == null ? "—" : `${Math.round(book.cross.breadth * 100)}%`, `${book.cross.up} up / ${book.cross.down} down`),
      statCell("USD basket", book.dxy ? book.dxy.value.toFixed(2) : "—", book.dxy ? "ICE weights" : "needs SEK leg"),
      statCell("Bill − note", book.curve.billNoteBp == null ? "—" : `${book.curve.billNoteBp} bp`, book.curve.bill != null ? `${book.curve.bill.toFixed(2)}% vs ${book.curve.note.toFixed(2)}%` : ""),
      statCell("Quake peak", book.quakes ? `M${book.quakes.max.toFixed(1)}` : "—", book.quakes ? `day = M${book.quakes.equivalent.toFixed(2)}` : ""),
    ]),
  );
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

  const coverageSection = renderCoverageStrip(digest.coverage);
  if (coverageSection) wrap.append(coverageSection);
  const alertsSection = renderAlertsSection(digest.alerts);
  if (alertsSection) wrap.append(alertsSection);
  const pillarSection = renderPillarGrid(digest.categories);
  if (pillarSection) wrap.append(pillarSection);
  const opportunitiesSection = renderOpportunitiesSection(digest.opportunities);
  if (opportunitiesSection) wrap.append(opportunitiesSection);
  const moversSection = renderMoversStrip(digest.movers);
  if (moversSection) wrap.append(moversSection);

  const impact = h("div", { class: "impact" });
  if (!book.clusters.length) impact.append(h("p", { class: "muted" }, "No story is repeated across two feeds yet."));
  for (const cluster of book.clusters) {
    impact.append(
      h("article", {}, [
        h("div", {}, [h("span", { class: "pill" }, cluster.channel), h("small", {}, `${cluster.count} feeds`)]),
        h("a", { href: cluster.url || "#", target: "_blank", rel: "noreferrer" }, cluster.label),
        h("p", {}, `${cluster.sources.join(" · ")}. Books that can actually move here: ${cluster.books}.`),
      ]),
    );
  }
  wrap.append(h("section", { class: "panel tight" }, [h("h2", {}, "Story → channel"), impact]));

  const actions = h("ol", { class: "actions" }, book.actions.map((line) => h("li", {}, line)));
  wrap.append(h("section", { class: "panel tight" }, [h("h2", {}, "Readings"), actions]));

  const charts = h("div", { class: "chart-grid" });
  charts.innerHTML = renderCharts(state.signals);
  wrap.append(charts);

  const table = h("table", { class: "ledger" }, [
    h("thead", {}, [
      h("tr", {}, [h("th", {}, "Feed"), h("th", {}, "Desk"), h("th", { class: "num" }, "n"), h("th", {}, "Statistic")]),
    ]),
    h(
      "tbody",
      {},
      book.ledger.map((row) =>
        h("tr", {}, [
          h("td", {}, row.source),
          h("td", {}, row.category),
          h("td", { class: "num" }, String(row.n)),
          h("td", {}, row.stat),
        ]),
      ),
    ),
  ]);
  wrap.append(h("section", { class: "panel tight" }, [h("h2", {}, `Every feed · ${book.ledger.length}`), table]));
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

function renderCoverageStrip(coverage) {
  if (!coverage) return null;
  const cells = PILLARS.filter((pillar) => (coverage.byPillar?.[pillar.id] || 0) > 0).map((pillar) =>
    statCell(pillar.label, String(coverage.byPillar[pillar.id]), "signals this pull"),
  );
  cells.push(
    statCell(
      "Feeds reporting",
      `${coverage.sourcesWithSignals ?? "—"} / ${coverage.adapterCount ?? "—"}`,
      "sources with ≥1 signal",
    ),
  );
  return h("section", { class: "panel tight" }, [
    h("h2", {}, "Coverage"),
    h("div", { class: "statbar coverage-strip" }, cells),
  ]);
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

function countByPillar(signals) {
  const counts = Object.fromEntries(PILLARS.map((pillar) => [pillar.id, 0]));
  for (const signal of signals) {
    if (counts[signal.categoryId] != null) counts[signal.categoryId] += 1;
  }
  return counts;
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

function renderExploreCoverage(visibleCount, totalCount) {
  const pillars = countByPillar(state.signals);
  const strip = h("section", { class: "coverage-strip panel tight" }, [
    h("div", { class: "coverage-head" }, [
      h("span", {}, "Coverage"),
      h(
        "strong",
        {},
        `${visibleCount.toLocaleString("en-US")} visible · ${totalCount.toLocaleString("en-US")} total`,
      ),
    ]),
    h(
      "div",
      { class: "coverage-pillars" },
      PILLARS.map((pillar) =>
        h("span", { class: `pill pillar-${pillar.id}` }, `${pillar.label} ${pillars[pillar.id].toLocaleString("en-US")}`),
      ),
    ),
  ]);
  return strip;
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
  wrap.append(h("div", { class: "view-head" }, [h("h1", {}, "Signal explorer"), h("p", {}, `${rows.length.toLocaleString("en-US")} match${rows.length === 1 ? "" : "es"}`)]));
  wrap.append(renderExploreCoverage(rows.length, total));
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
  wrap.append(h("div", { class: "view-head" }, [h("h1", {}, "Graphs"), h("p", {}, "Drawn from the signals currently in memory.")]));
  const grid = h("div", { class: "chart-grid" });
  grid.innerHTML = renderCharts(state.signals, state.health);
  wrap.append(grid);
  return wrap;
}

const WAVE2_IDS = new Set(WAVE2_ADAPTERS.map((adapter) => adapter.id));

function adapterWave(adapter) {
  return adapter.wave || (WAVE2_IDS.has(adapter.id) ? "wave2" : "core");
}

function adapterWaveCounts() {
  const counts = { core: 0, wave2: 0, wave3: 0 };
  for (const adapter of ADAPTERS) {
    const wave = adapterWave(adapter);
    counts[wave] = (counts[wave] || 0) + 1;
  }
  return counts;
}

function renderSources() {
  const wrap = h("div", { class: "view" });
  const catalog = state.catalog?.sources || [];
  const query = (state.sourceQuery || "").trim().toLowerCase();
  const category = state.sourceCategory || "all";
  const cors = state.sourceCors || "all";
  const filtered = catalog.filter((source) => {
    if (category !== "all" && source.category !== category) return false;
    if (cors === "open" && !source.cors_open) return false;
    if (cors === "snapshot" && source.cors_open) return false;
    if (!query) return true;
    return `${source.name} ${source.id} ${source.category_label} ${source.auth}`.toLowerCase().includes(query);
  });
  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Source directory"),
      h("p", {}, `${filtered.length} of ${catalog.length} verified sources · adapter health reflects in-memory pulls, not the catalog probe alone.`),
    ]),
  );
  const waves = adapterWaveCounts();
  const browserCount = ADAPTERS.filter((adapter) => adapter.delivery === "browser_direct").length;
  let adaptersWithSignals = 0;
  let adaptersSilent = 0;
  let adaptersDegraded = 0;
  for (const adapter of ADAPTERS) {
    if ((state.bySource.get(adapter.id) || []).length) adaptersWithSignals += 1;
    else adaptersSilent += 1;
    const row = state.health.get(adapter.id);
    if (row?.status === "degraded" || row?.status === "error") adaptersDegraded += 1;
  }
  wrap.append(
    h("section", { class: "panel tight health-overview" }, [
      h("h2", {}, "Adapter health"),
      h("p", { class: "muted" }, "Every wired adapter — status from this browser session (ok · snapshot · error · missing). Silent = zero signals in memory."),
      h("section", { class: "stat-strip" }, [
        statTile(adaptersWithSignals.toLocaleString("en-US"), "With signals"),
        statTile(adaptersSilent.toLocaleString("en-US"), "Silent"),
        statTile(adaptersDegraded.toLocaleString("en-US"), "Degraded"),
        statTile(ADAPTERS.length.toLocaleString("en-US"), "Wired total"),
      ]),
    ]),
  );
  wrap.append(
    h("section", { class: "stat-strip" }, [
      statTile(waves.core.toLocaleString("en-US"), "Core"),
      statTile(waves.wave2.toLocaleString("en-US"), "Wave 2"),
      statTile(waves.wave3.toLocaleString("en-US"), "Wave 3"),
      statTile(browserCount.toLocaleString("en-US"), "Browser-direct"),
      statTile(catalog.length.toLocaleString("en-US"), "Catalog sources"),
    ]),
  );
  const categories = [...new Set(catalog.map((source) => source.category_label))].sort();
  wrap.append(
    h("div", { class: "filters" }, [
      h("label", {}, [
        "Search",
        h("input", {
          type: "search",
          value: state.sourceQuery || "",
          placeholder: "Name, id, auth",
          id: "source-search",
          onInput: (event) => {
            state.sourceQuery = event.target.value;
            state.focusSourceSearch = true;
            render();
          },
        }),
      ]),
      h("label", {}, [
        "Category",
        select(
          "source-category",
          [["all", "All categories"], ...categories.map((label) => [catalog.find((source) => source.category_label === label).category, label])],
          category,
          (value) => {
            state.sourceCategory = value;
          },
        ),
      ]),
      h("label", {}, [
        "Delivery",
        select(
          "cors",
          [
            ["all", "All"],
            ["open", "CORS-open"],
            ["snapshot", "Snapshot only"],
          ],
          cors,
          (value) => {
            state.sourceCors = value;
          },
        ),
      ]),
    ]),
  );

  const wired = h("div", { class: "health-list" });
  const ordered = [...ADAPTERS].sort((a, b) => a.name.localeCompare(b.name));
  for (const adapter of ordered) {
    const row = state.health.get(adapter.id);
    const status = adapterHealthStatus(adapter);
    const silent = adapterIsSilent(adapter);
    const signalCount = (state.bySource.get(adapter.id) || []).length;
    const remain = row?.fetchedAt ? adapter.ttlMinutes * 60000 - (Date.now() - Date.parse(row.fetchedAt)) : null;
    wired.append(
      h("article", { class: `health health-${status}${silent ? " health-silent" : ""}` }, [
        h("header", {}, [
          h("strong", {}, adapter.name),
          h("span", { class: `status status-${status}` }, status),
          silent ? h("span", { class: "status status-silent" }, "silent") : null,
        ]),
        h("p", {}, [
          `${adapter.categoryLabel} · ${adapterWave(adapter)} · cache ${adapter.ttlMinutes}m · ${adapter.delivery === "browser_direct" ? "browser" : "snapshot"}`,
        ]),
        h("p", { class: "muted" }, [
          signalCount ? `${signalCount} signals in memory` : "silent — 0 signals in memory",
          row?.latencyMs != null ? ` · ${row.latencyMs} ms` : "",
          remain != null ? ` · ${remain > 0 ? `${fmtClock(remain)} left` : "due"}` : "",
          row?.error ? ` · ${row.error}` : "",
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
  wrap.append(
    h("section", {}, [
      h("h2", {}, `All wired adapters · ${ADAPTERS.length} (core ${waves.core} · wave2 ${waves.wave2} · wave3 ${waves.wave3})`),
      wired,
    ]),
  );

  const table = h("div", { class: "directory" });
  for (const source of filtered) {
    table.append(
      h("article", { class: "dir-card" }, [
        h("header", {}, [
          h("strong", {}, source.name),
          h("span", { class: source.cors_open ? "status status-ok" : "status status-snapshot" }, source.cors_open ? "CORS open" : "snapshot"),
        ]),
        h("p", {}, `${source.category_label} · ${source.format} · ${source.method} · auth ${source.auth}`),
        h("p", { class: "muted" }, [
          `Cache ${source.suggested_cache_minutes}m · probe ${source.latency_ms} ms · ${source.sample_item_count_per_pull} ${source.count_unit || "items"}`,
        ]),
        h("p", { class: "muted" }, source.rate_limit_notes || ""),
        h("a", { href: source.url, target: "_blank", rel: "noreferrer" }, "Endpoint"),
      ]),
    );
  }
  wrap.append(h("section", {}, [h("h2", {}, "Full verified catalog"), table]));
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

function statTile(value, label) {
  return h("div", { class: "stat-tile" }, [h("b", {}, value), h("span", {}, label)]);
}

function fmtCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (n >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${Math.round(n / 1e6).toLocaleString("en-US")}M`;
  return n.toLocaleString("en-US");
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
          h("p", { class: "muted" }, desk.archive),
        ]),
        list,
        h("footer", { class: "bulk-now-foot" }, [
          h("a", { href: desk.endpoint, target: "_blank", rel: "noreferrer" }, "API / dump"),
          desk.error ? h("span", { class: "danger" }, desk.error) : null,
        ]),
      ]),
    );
  }
  wrap.append(grid);

  const index = state.bulkIndex;
  if (index?.datasets?.length) {
    const details = h("details", { class: "bulk-index-drawer" }, [
      h("summary", {}, `Static corpus index (${index.dataset_count || index.datasets.length} linked datasets — sizes only)`),
      h("p", { class: "muted" }, "Kept for agents that need dump URLs. Prefer the live desks above for this window."),
      h(
        "ul",
        { class: "bulk-index-list" },
        index.datasets.slice(0, 40).map((dataset) =>
          h("li", {}, [
            h("a", { href: dataset.url, target: "_blank", rel: "noreferrer" }, dataset.name),
            h(
              "span",
              { class: "muted" },
              dataset.estimated_records
                ? ` · ~${fmtCount(dataset.estimated_records)} · ${dataset.cadence || ""}`
                : ` · ${dataset.cadence || ""}`,
            ),
          ]),
        ),
      ),
      h("p", {}, [h("a", { href: "./data/bulk-index.json", target: "_blank", rel: "noreferrer" }, "bulk-index.json")]),
    ]);
    wrap.append(details);
  }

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
    ["./data/manifest.json", "Fetch manifest"],
    ["./data/seed-snapshot.json", "Seed signals"],
    ["./data/search-index.json", "Compact search index"],
    ["./data/bulk-index.json", "Static bulk dump index (sizes/URLs only)"],
    ["./data/sources-catalog.json", "Full source catalog"],
    ["./data/sources.json", "Catalog copy for agents"],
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
