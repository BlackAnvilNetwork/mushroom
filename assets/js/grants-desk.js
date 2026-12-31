/** Grants desk UI and browser loader. Loaded lazily from Explore. */
import { fmtAge, mapPool } from "./util.js";
import {
  AMOUNT_BANDS, APPLICANT_GROUPS, DEADLINE_BANDS, DEFAULT_GRANT_FILTERS, GRANT_SORTS, GRANT_SOURCE_BY_ID,
  GRANT_SOURCES, GRANTS_INDEX_URL, collectSource, daysUntil, deadlineLabel, fetchGrantsGovDetail, filterGrants,
  fmtGrantDay, fmtGrantMoney, grantAmountLabel, isExpired, mergeGrantSources,
} from "./grants-data.js";

const PAGE = 48;
const cacheName = "mushroom-grants";

function h(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false || child === "") continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

/* ------------------------------------------------------------------- cache */

let dbPromise;
function db() {
  dbPromise ||= new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no idb"));
    const req = indexedDB.open(cacheName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("sources", { keyPath: "sourceId" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
async function cacheGetAll() {
  try {
    const d = await db();
    return await new Promise((resolve, reject) => {
      const r = d.transaction("sources").objectStore("sources").getAll();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => reject(r.error);
    });
  } catch { return []; }
}
async function cachePut(entry) {
  try { (await db()).transaction("sources", "readwrite").objectStore("sources").put(entry); } catch { /* memory only */ }
}

/* ------------------------------------------------------------------ loader */

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

export function createGrantsStore({ onChange = () => {} } = {}) {
  const store = {
    state: "idle",
    refreshing: false,
    grants: [],
    bySource: new Map(),
    health: new Map(),
    index: null,
    rates: {},
    hidden: new Map(),
    error: null,
    filters: { ...DEFAULT_GRANT_FILTERS },
    limit: PAGE,
    expanded: new Set(),
    sourcesOpen: false,
  };

  const rebuild = () => { store.grants = mergeGrantSources(store.bySource); };

  store.load = async () => {
    if (store.state !== "idle") return;
    store.state = "loading";
    try {
      const index = await getJson(GRANTS_INDEX_URL).catch(() => null);
      store.index = index;
      store.rates = index?.fx?.rates || {};
      const cached = new Map((await cacheGetAll()).map((e) => [e.sourceId, e]));
      await mapPool(GRANT_SOURCES, async (source) => {
        const meta = index?.sources?.find((s) => s.id === source.id);
        let grants = [];
        let fetchedAt = meta?.fetchedAt || null;
        let mode = "snapshot";
        let error = meta?.error || null;
        const hit = cached.get(source.id);
        if (hit?.grants?.length && Date.parse(hit.fetchedAt) >= (Date.parse(fetchedAt || 0) || 0)) {
          grants = hit.grants;
          if (hit.hidden) store.hidden.set(source.id, new Set(hit.hidden));
          fetchedAt = hit.fetchedAt;
          mode = "live";
          error = null;
        } else if (meta?.count) {
          try {
            const snap = await getJson("./data/grants/" + source.id + ".json");
            grants = (snap.grants || []).map((g) => ({ ...g, sourceId: source.id, source: source.name }));
            fetchedAt = snap.generated_at;
            if (snap.hidden) store.hidden.set(source.id, new Set(snap.hidden));
          } catch (e) { error = e.message; }
        }
        store.bySource.set(source.id, grants);
        store.health.set(source.id, { fetchedAt, mode, error });
      }, { concurrency: 3 });
      rebuild();
      store.state = "ready";
      onChange("loaded");
      await store.refresh(false);
    } catch (e) {
      store.state = "error";
      store.error = e.message;
      onChange("error");
    }
  };

  store.refresh = async (force = false) => {
    if (store.refreshing) return;
    const now = Date.now();
    const due = GRANT_SOURCES.filter((s) => {
      if (s.delivery !== "browser_direct") return false;
      const at = Date.parse(store.health.get(s.id)?.fetchedAt || 0) || 0;
      return force || now - at > (s.ttlMinutes || 360) * 60_000;
    });
    if (!due.length) return;
    store.refreshing = true;
    onChange("refreshing");
    await Promise.all(due.map(async (source) => {
      const prev = store.bySource.get(source.id) || [];
      const prevHealth = store.health.get(source.id) || {};
      try {
        const known = new Map(prev.map((g) => [g.id, g]));
        const hidden = store.hidden.get(source.id) || new Set();
        const grants = await collectSource(source, { known, hidden, onHidden: (k) => hidden.add(k) });
        if (hidden.size) store.hidden.set(source.id, hidden);
        const fetchedAt = new Date().toISOString();
        store.bySource.set(source.id, grants);
        store.health.set(source.id, { fetchedAt, mode: "live", error: null });
        cachePut({ sourceId: source.id, fetchedAt, grants, hidden: [...hidden] });
        rebuild();
      } catch (e) {
        store.health.set(source.id, { ...prevHealth, mode: prev.length ? "degraded" : "error", error: e.message });
      }
      onChange("source");
    }));
    store.refreshing = false;
    onChange("refreshed");
  };

  store.hydrate = async (g) => {
    if (!g.detailPending || g.sourceId !== "grants_gov") return g;
    const full = await fetchGrantsGovDetail(g);
    const gone = !full || isExpired(full);
    if (gone) {
      const hidden = store.hidden.get(g.sourceId) || new Set();
      hidden.add(g.id + "@" + g.status);
      store.hidden.set(g.sourceId, hidden);
    }
    const list = (store.bySource.get(g.sourceId) || []).flatMap((x) => (x.id !== g.id ? [x] : gone ? [] : [full]));
    store.bySource.set(g.sourceId, list);
    rebuild();
    return gone ? null : full;
  };

  return store;
}

/* ---------------------------------------------------------------------- UI */

function select(name, label, options, current, onPick) {
  return h("select", {
    name, class: "v3-rank-select gr-select", "aria-label": label, title: label,
    onChange: (e) => onPick(e.target.value),
  }, options.map(([v, t]) => h("option", { value: v, selected: v === current ? "selected" : null }, t)));
}

function countBy(list, fn) {
  const m = new Map();
  for (const g of list) {
    for (const k of [].concat(fn(g))) if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1]);
}

function fact(label, value, cls = "") {
  if (value == null || value === "") return null;
  return h("div", { class: "gr-fact " + cls }, [h("dt", {}, label), h("dd", {}, value)]);
}

function eligibilityLine(g) {
  const list = g.eligibility || [];
  if (list.length) {
    const head = list.slice(0, 3).join(", ");
    return list.length > 3 ? head + " +" + (list.length - 3) + " more" : head;
  }
  return g.requirements || null;
}

function originLine(g) {
  return g.location && g.location !== g.region ? g.region + " · " + g.location : g.region;
}

export function renderGrantCard(g, { store = null, nowMs = Date.now(), onChangeCard = null } = {}) {
  const left = daysUntil(g.closeDate, nowMs);
  const statusCls = g.status === "upcoming" ? "is-upcoming" : left != null && left <= 14 ? "is-soon" : "is-open";
  const statusText = g.status === "upcoming" ? "Upcoming" : statusCls === "is-soon" ? "Closing soon" : "Open";
  const amount = grantAmountLabel(g);
  const fundingBits = [];
  if (g.totalFunding && (g.awardMax || g.awardMin)) fundingBits.push(fmtGrantMoney(g.totalFunding, g.currency) + " total");
  if (g.awards) fundingBits.push(g.awards + (g.awards === "1" ? " award" : " awards"));
  const elig = eligibilityLine(g);
  const open = store?.expanded.has(g.id);

  const card = h("article", { class: "card v3-exp-card gr-card desk-grants", "data-grant": g.id }, [
    h("header", { class: "v3-exp-card-head" }, [
      h("div", { class: "v3-exp-badges gr-badges" }, [
        h("span", { class: "gr-status " + statusCls }, statusText),
        h("span", { class: "gr-region" }, g.region),
      ]),
      h("span", { class: "meta" }, g.source),
    ]),
    h("h3", {}, h("a", { href: g.url, target: "_blank", rel: "noreferrer" }, g.title)),
    h("p", { class: "gr-funder" }, [g.funder, g.parentFunder ? h("span", {}, " · " + g.parentFunder) : null]),
    h("p", { class: "metric-line gr-amount" + (amount ? "" : " is-empty") }, [
      amount || (g.detailPending ? "Amount: expand for details" : g.amountText ? null : "Amount not listed"),
      !amount && g.amountText ? h("span", { class: "gr-amount-text" }, g.amountText) : null,
      fundingBits.length ? h("span", { class: "gr-amount-sub" }, fundingBits.join(" · ")) : null,
    ]),
    g.summary ? h("p", { class: "v3-exp-copy" }, g.summary) : null,
    h("dl", { class: "gr-facts" }, [
      fact("Deadline", deadlineLabel(g, nowMs), statusCls === "is-soon" ? "is-soon" : ""),
      g.openDate ? fact(g.status === "upcoming" ? "Opens" : "Opened", (g.estimated ? "est. " : "") + fmtGrantDay(g.openDate)) : null,
      fact("Origin", originLine(g)),
      elig ? fact("Who can apply", elig, "gr-elig") : null,
    ]),
    g.categories?.length ? h("div", { class: "gr-tags" }, g.categories.slice(0, 3).map((c) => h("span", { class: "gr-tag" }, c))) : null,
  ]);

  if (store) {
    const body = h("div", { class: "gr-more" });
    const fill = (x) => {
      body.replaceChildren(...[
        x.amountText && grantAmountLabel(x) ? h("p", {}, [h("strong", {}, "Funding. "), x.amountText]) : null,
        x.eligibility?.length ? h("div", {}, [h("strong", {}, "Eligible applicants"), h("ul", {}, x.eligibility.map((e) => h("li", {}, e)))]) : null,
        x.requirements ? h("p", {}, [h("strong", {}, "Requirements. "), x.requirements]) : null,
        x.costShare ? h("p", {}, [h("strong", {}, "Cost share. "), x.costShare]) : null,
        x.deadlineText ? h("p", {}, [h("strong", {}, "Timing. "), x.deadlineText]) : null,
        x.howToApply ? h("p", {}, [h("strong", {}, "How to apply. "), x.howToApply]) : null,
        x.categories?.length > 3 ? h("p", {}, [h("strong", {}, "Topics. "), x.categories.join(", ")]) : null,
        x.ref || x.instrument ? h("p", { class: "gr-ref" }, [x.instrument, x.ref].filter(Boolean).join(" · ")) : null,
        h("p", { class: "gr-more-links" }, [
          x.applyUrl ? h("a", { href: x.applyUrl, target: "_blank", rel: "noreferrer" }, "Program page ↗") : null,
          x.viaUrl ? h("a", { href: x.viaUrl, target: "_blank", rel: "noreferrer" }, "Via " + x.source + " ↗") : null,
        ]),
      ].filter(Boolean));
    };
    const details = h("details", { class: "gr-details", open: open ? "" : null }, [h("summary", {}, "Full requirements"), body]);
    const load = () => {
      fill(g);
      if (g.detailPending) {
        body.prepend(h("p", { class: "muted" }, "Loading details from " + g.source + "…"));
        store.hydrate(g).then((full) => {
          if (!full) card.remove();
          else if (card.isConnected) card.replaceWith(renderGrantCard(full, { store, nowMs, onChangeCard }));
        }).catch(() => {
          fill(g);
          body.prepend(h("p", { class: "muted" }, "Couldn't load details. See the official listing."));
        });
      }
    };
    if (open) fill(g);
    details.addEventListener("toggle", () => {
      if (details.open) { store.expanded.add(g.id); load(); } else store.expanded.delete(g.id);
    });
    card.append(details);
  }

  card.append(h("footer", {}, [
    h("span", { class: "v3-exp-cat" }, g.instrument || "Grant"),
    h("a", { href: g.url, target: "_blank", rel: "noreferrer" }, "Official listing ↗"),
  ]));
  return card;
}

function renderSources(store, rerender) {
  const failing = GRANT_SOURCES.filter((s) => store.health.get(s.id)?.error);
  const live = GRANT_SOURCES.filter((s) => s.delivery === "browser_direct").length;
  const box = h("details", { class: "gr-sources", open: store.sourcesOpen ? "" : null }, [
    h("summary", {}, [
      GRANT_SOURCES.length + " sources · " + live + " refresh live in your browser",
      failing.length ? h("span", { class: "gr-warn" }, " · " + failing.length + " unavailable or stale") : null,
    ]),
    h("ul", {}, GRANT_SOURCES.map((s) => {
      const hl = store.health.get(s.id) || {};
      const n = (store.bySource.get(s.id) || []).length;
      const mode = hl.mode === "live" ? "live" : hl.mode === "degraded" ? "stale copy" : hl.mode === "error" ? "unavailable" : "snapshot";
      return h("li", {}, [
        h("a", { href: s.home, target: "_blank", rel: "noreferrer" }, s.name),
        h("span", { class: "gr-src-meta" + (hl.error ? " gr-warn" : "") }, n.toLocaleString("en-US") + " · " + s.region + " · " + mode + (hl.fetchedAt ? " · " + fmtAge(hl.fetchedAt) : "")),
        h("span", { class: "gr-src-lic" }, s.licenseUrl ? h("a", { href: s.licenseUrl, target: "_blank", rel: "noreferrer" }, s.license) : s.license),
      ]);
    })),
    h("p", { class: "gr-note" }, "Confirm amounts, dates and eligibility on the official listing before applying. Amount filters and sorting use an approximate US-dollar conversion across currencies."),
  ]);
  box.addEventListener("toggle", () => { store.sourcesOpen = box.open; });
  return h("div", { class: "gr-sources-row" }, [
    box,
    h("button", {
      type: "button", class: "chip gr-refresh", disabled: store.refreshing ? "" : null,
      onClick: () => store.refresh(true),
    }, store.refreshing ? "Refreshing…" : "Refresh grants"),
  ]);
}

export function renderGrantsFilterBar(store, { shown, rerender, onReset }) {
  const f = store.filters;
  const set = (k) => (v) => {
    f[k] = v;
    if (k === "region" && f.source !== "all" && v !== "all" && GRANT_SOURCE_BY_ID[f.source]?.region !== v) f.source = "all";
    store.limit = PAGE;
    rerender();
  };
  const n = (x) => x.toLocaleString("en-US");
  const regions = countBy(store.grants, (g) => g.region);
  const scoped = f.region === "all" ? store.grants : store.grants.filter((g) => g.region === f.region);
  const sources = countBy(scoped, (g) => g.sourceId);
  const cats = countBy(scoped, (g) => g.categories || []).slice(0, 40);
  if (f.category !== "all" && !cats.some(([c]) => c === f.category)) cats.unshift([f.category, 0]);
  const dirty = Object.keys(DEFAULT_GRANT_FILTERS).some((k) => f[k] !== DEFAULT_GRANT_FILTERS[k]);
  return h("div", { class: "v3-rank-bar gr-bar", role: "region", "aria-label": "Grant filters" }, [
    h("div", { class: "v3-rank-tiers" }, [
      h("span", { class: "v3-rank-label" }, "Region"),
      h("button", { type: "button", class: f.region === "all" ? "chip on" : "chip", onClick: () => set("region")("all") }, "All"),
      ...regions.map(([r, c]) => h("button", { type: "button", class: f.region === r ? "chip on" : "chip", onClick: () => set("region")(f.region === r ? "all" : r) }, r + " (" + n(c) + ")")),
    ]),
    h("div", { class: "gr-bar-right" }, [
      h("span", { class: "v3-rank-count" }, shown === store.grants.length ? n(shown) + " grants" : n(shown) + " / " + n(store.grants.length)),
      select("gr-sort", "Sort grants", GRANT_SORTS, f.sort, set("sort")),
      select("gr-source", "Source", [["all", "All sources"], ...sources.map(([id, c]) => [id, (GRANT_SOURCE_BY_ID[id]?.name || id) + " (" + n(c) + ")"])], f.source, set("source")),
      select("gr-deadline", "Deadline", DEADLINE_BANDS, f.deadline, set("deadline")),
      select("gr-amount", "Amount", AMOUNT_BANDS.map(([v, t]) => [v, t]), f.amount, set("amount")),
      select("gr-applicant", "Who can apply", [["all", "Any applicant"], ...APPLICANT_GROUPS], f.applicant, set("applicant")),
      select("gr-category", "Topic", [["all", "All topics"], ...cats.map(([c, k]) => [c, c + " (" + n(k) + ")"])], f.category, set("category")),
      select("gr-status", "Status", [["all", "Open & upcoming"], ["open", "Open now"], ["upcoming", "Upcoming"]], f.status, set("status")),
      dirty ? h("button", { type: "button", class: "v3-clear-btn", onClick: () => { store.filters = { ...DEFAULT_GRANT_FILTERS }; store.limit = PAGE; onReset ? onReset() : rerender(); } }, "Reset filters") : null,
    ]),
  ]);
}

export function filteredGrants(store, query) {
  return filterGrants(store.grants, store.filters, { query, rates: store.rates });
}

export function renderGrantsBody(store, { rows, query, rerender }) {
  const frag = document.createDocumentFragment();
  if (store.state === "idle" || store.state === "loading") {
    frag.append(h("p", { class: "empty" }, "Loading grants…"));
    return frag;
  }
  if (store.state === "error" || (!store.grants.length && !store.refreshing)) {
    frag.append(h("p", { class: "empty" }, "Grant listings are unavailable right now. " + (store.error || "")));
    frag.append(renderSources(store, rerender));
    return frag;
  }
  frag.append(renderSources(store, rerender));
  if (!rows.length) {
    frag.append(h("p", { class: "empty" }, query ? "No grants match “" + query + "” with these filters." : "No grants match these filters."));
    return frag;
  }
  const nowMs = Date.now();
  frag.append(h("div", { class: "grid v3-exp-grid gr-grid" }, rows.slice(0, store.limit).map((g) => renderGrantCard(g, { store, nowMs }))));
  if (rows.length > store.limit) {
    frag.append(h("button", { type: "button", class: "load-more", onClick: () => { store.limit += PAGE; rerender(); } }, "Show more · " + (rows.length - store.limit).toLocaleString("en-US") + " left"));
  }
  return frag;
}

export function renderGrantsBand(featured, total, onOpen) {
  const nowMs = Date.now();
  const live = (featured || []).filter((g) => !isExpired(g, nowMs)).slice(0, 3);
  if (!live.length) return null;
  return h("section", { class: "v3-exp-band desk-grants gr-band" }, [
    h("header", { class: "v3-exp-band-head" }, [
      h("div", { class: "v3-desk-title-row" }, [h("h2", {}, "Grants"), h("span", { class: "v2-pill is-neutral" }, total.toLocaleString("en-US") + " grants")]),
      h("button", { type: "button", class: "v2-link-btn", onClick: onOpen }, "View all " + total.toLocaleString("en-US") + " in Grants →"),
    ]),
    h("div", { class: "grid v3-exp-grid gr-grid" }, live.map((g) => renderGrantCard(g, { nowMs }))),
  ]);
}
