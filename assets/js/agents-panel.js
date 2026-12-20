import { matchesTierFilter, rankDataset, renderRankBadge, renderRankingBar } from "./ranking.js";
/** Track 4: Agents tab enhancer — headline separators, static data links, collapsible live JSON preview, copy feedback & schema reference. */

export const UPGRADE_CSS_ID = "deep-agents-upgrades-css";
export const UPGRADE_CSS_HREF = "./assets/css/deep-agents-upgrades.css";

const EXTRA_STATIC_LINKS = [
  {
    href: "./data/sources-catalog.json",
    label: "Sources & bulk dataset catalog",
    desc: "Full registry of active feeds, bulk datasets, and skipped/keyed endpoints.",
  },
  {
    href: "./data/bulk-index.json",
    label: "Bulk archive index",
    desc: "Record estimates and live API endpoints for every bulk corpus desk.",
  },
  {
    href: "./data/manifest.json",
    label: "Build manifest & source health",
    desc: "Totals, window metadata, GDELT slice info, and per-source status.",
  },
];

let _liveDigestRef = null;
const _payloadCache = new Map();
let _toastTimer = 0;
let _previewOpen = false;
let _previewTab = "digest";

/** Idempotently inject Track 4 stylesheet without touching index.html. */
export function ensureUpgradeStylesheet() {
  if (typeof document === "undefined") return;
  if (document.getElementById(UPGRADE_CSS_ID)) return;
  const link = document.createElement("link");
  link.id = UPGRADE_CSS_ID;
  link.rel = "stylesheet";
  link.href = UPGRADE_CSS_HREF;
  document.head.appendChild(link);
}

/** Allow bulk-live.js to share the latest in-browser digest object with the Agents panel. */
export function setAgentLiveDigest(digest) {
  if (digest && typeof digest === "object") {
    _liveDigestRef = digest;
  }
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

/**
 * Split a digest headline into clean, well-separated segments.
 * Handles run-together sentences, missing spaces after punctuation, and preserves decimals ($40.86T, 2.59 pp, U.S.).
 */
export function splitHeadlineSegments(rawHeadline) {
  let text = String(rawHeadline || "")
    .replace(/\r?\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return [];

  // Insert missing space when a period is immediately followed by an uppercase letter (e.g. "risk-off.BTC" -> "risk-off. BTC")
  text = text.replace(/([a-z0-9)%])\.([A-Z])/g, "$1. $2");
  text = text.replace(/\s*σ\s*/g, " stdev ").replace(/\s*Σ\s*/g, " stdev ");
  text = text.replace(/[−–—]/g, "-");
  text = text.replace(/\s*[·|•]\s*/g, " | ");

  const protectedText = text
    .replace(/\bU\.S\./g, "U__S__")
    .replace(/\bU\.K\./g, "U__K__")
    .replace(/\bE\.U\./g, "E__U__")
    .replace(/\bDr\./g, "Dr__")
    .replace(/\bMr\./g, "Mr__")
    .replace(/\bMs\./g, "Ms__")
    .replace(/\bvs\./gi, "vs__");

  const parts = protectedText
    .split(/(?:\s+\|\s+|(?<=[.!?])\s+(?=[A-Z0-9$]))/)
    .map((s) =>
      s
        .replace(/U__S__/g, "U.S.")
        .replace(/U__K__/g, "U.K.")
        .replace(/E__U__/g, "E.U.")
        .replace(/Dr__/g, "Dr.")
        .replace(/Mr__/g, "Mr.")
        .replace(/Ms__/g, "Ms.")
        .replace(/vs__/gi, "vs.")
        .trim(),
    )
    .filter(Boolean);

  return parts.length ? parts : [text];
}

function showCopyToast(message) {
  let toast = document.getElementById("agent-copy-toast");
  if (!toast) {
    toast = el("div", {
      id: "agent-copy-toast",
      class: "agent-copy-toast",
      role: "status",
      "aria-live": "polite",
    });
    document.body.appendChild(toast);
  }
  toast.textContent = "✓ " + message;
  toast.classList.add("is-shown");

  const status = document.getElementById("copy-status");
  if (status) {
    status.textContent = "✓ " + message;
    status.classList.add("is-visible");
  }

  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => {
    toast.classList.remove("is-shown");
  }, 2400);
}

function flashButtonCopied(button, confirmationText) {
  if (!button) return;
  const orig = button.dataset.origLabel || button.textContent || "Copy";
  button.dataset.origLabel = orig;
  button.classList.add("is-copied");
  button.textContent = "✓ Copied!";
  showCopyToast(confirmationText);
  clearTimeout(Number(button.dataset.copyTimer || 0));
  const timer = setTimeout(() => {
    button.classList.remove("is-copied");
    button.textContent = orig;
  }, 2200);
  button.dataset.copyTimer = String(timer);
}

async function copyStringWithFeedback(text, button, confirmationText) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = el("textarea", { class: "offscreen" }, text);
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
    } catch {
      // ignore fallback errors in restricted contexts
    }
    area.remove();
  }
  flashButtonCopied(button, confirmationText);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Lightweight, safe JSON syntax highlighter for bounded preview. */
function highlightJson(jsonText) {
  const escaped = escapeHtml(jsonText);
  return escaped.replace(
    /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
    (match) => {
      let cls = "json-num";
      if (/^"/.test(match)) {
        cls = /:$/.test(match) ? "json-key" : "json-str";
      } else if (/true|false/.test(match)) {
        cls = "json-bool";
      } else if (/null/.test(match)) {
        cls = "json-null";
      }
      return '<span class="' + cls + '">' + match + "</span>";
    },
  );
}

async function fetchJsonCached(path) {
  if (_payloadCache.has(path)) return _payloadCache.get(path);
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error("HTTP " + res.status + " loading " + path);
  const data = await res.json();
  _payloadCache.set(path, data);
  return data;
}

function buildCompactPreviewObject(kind, raw) {
  if (!raw || typeof raw !== "object") return raw;
  if (kind === "digest") {
    return {
      generated_at: raw.generated_at,
      window_minutes: raw.window_minutes ?? 15,
      headline: raw.headline,
      briefing: raw.briefing
        ? {
            instruction: raw.briefing.instruction,
            tell_a_human: (raw.briefing.tell_a_human || []).slice(0, 4),
            watch_now: (raw.briefing.watch_now || []).slice(0, 4),
            next_refresh_minutes: raw.briefing.next_refresh_minutes ?? 15,
          }
        : undefined,
      alerts_sample: (raw.alerts || []).slice(0, 3),
      movers_summary: raw.movers
        ? {
            crypto_count: raw.movers.crypto?.length || 0,
            top_crypto: (raw.movers.crypto || []).slice(0, 3),
          }
        : undefined,
      stats: raw.stats,
      categories_counts: raw.categories
        ? Object.fromEntries(Object.entries(raw.categories).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]))
        : undefined,
    };
  }
  if (kind === "manifest") {
    return {
      generated_at: raw.generated_at,
      window_minutes: raw.window_minutes,
      totals: raw.totals,
      gdelt: raw.gdelt,
      sources_sample: Array.isArray(raw.sources) ? raw.sources.slice(0, 5) : raw.sources,
    };
  }
  if (kind === "bulk-index") {
    return {
      generated_at: raw.generated_at,
      dataset_count: raw.dataset_count,
      total_estimated_records: raw.total_estimated_records,
      note: raw.note,
      datasets_sample: Array.isArray(raw.datasets) ? raw.datasets.slice(0, 5) : [],
    };
  }
  if (kind === "sources-catalog") {
    return {
      metadata: raw.metadata,
      sources_count: Array.isArray(raw.sources) ? raw.sources.length : 0,
      bulk_datasets_count: Array.isArray(raw.bulk_datasets) ? raw.bulk_datasets.length : 0,
      sources_sample: Array.isArray(raw.sources) ? raw.sources.slice(0, 4) : [],
    };
  }
  return raw;
}

function buildCollapsibleJsonPreview(initialHeadline) {
  const details = el("details", { class: "agent-json-details", id: "agent-live-json-preview" });
  const sizeBadge = el("span", { class: "bulk-badge bulk-badge-live" }, "Live payload");
  const modeBadge = el("span", { class: "bulk-badge" }, "Collapsed");

  const summary = el("summary", { class: "agent-json-summary" }, [
    el("span", { class: "agent-json-summary-left" }, [
      el("span", { class: "agent-json-caret", "aria-hidden": "true" }, "▸"),
      el("span", {}, "Live JSON preview"),
    ]),
    el("span", { class: "agent-json-summary-meta" }, [sizeBadge, modeBadge]),
  ]);

  let activeTab = "digest";
  let currentRawText = "";

  const pre = el("pre", { class: "agent-json-pre", "aria-label": "Live JSON preview" }, "Expand to load live JSON…");
  const copyBtn = el(
    "button",
    {
      type: "button",
      class: "agent-copy-btn",
      onClick: () => {
        if (!currentRawText) return;
        copyStringWithFeedback(currentRawText, copyBtn, activeTab + " JSON preview copied");
      },
    },
    "Copy preview JSON",
  );

  const tabs = [
    ["digest", "Digest JSON", "./data/digest.json"],
    ["manifest", "manifest.json", "./data/manifest.json"],
    ["bulk-index", "bulk-index.json", "./data/bulk-index.json"],
    ["sources-catalog", "sources-catalog.json", "./data/sources-catalog.json"],
  ];

  const tabButtons = new Map();

  async function loadTab(id, path) {
    activeTab = id;
    _previewTab = id;
    for (const [k, btn] of tabButtons.entries()) {
      btn.classList.toggle("is-active", k === id);
      btn.setAttribute("aria-pressed", k === id ? "true" : "false");
    }
    pre.textContent = "Loading " + path + "…";
    try {
      let data;
      if (id === "digest" && _liveDigestRef) {
        data = _liveDigestRef;
      } else {
        data = await fetchJsonCached(path);
        if (id === "digest" && initialHeadline && !data.headline) {
          data = { ...data, headline: initialHeadline };
        }
      }
      const previewObj = buildCompactPreviewObject(id, data);
      const formatted = JSON.stringify(previewObj, null, 2);
      currentRawText = formatted;
      const kb = (formatted.length / 1024).toFixed(1);
      sizeBadge.textContent = kb + " KB preview";
      pre.innerHTML = highlightJson(formatted);
    } catch (error) {
      currentRawText = "";
      pre.textContent = "Could not load " + path + ": " + (error.message || error);
    }
  }

  const tabWrap = el("div", { class: "agent-json-tabs", role: "tablist", "aria-label": "JSON payload tabs" });
  for (const [id, label, path] of tabs) {
    const btn = el(
      "button",
      {
        type: "button",
        class: "agent-json-tab" + (id === "digest" ? " is-active" : ""),
        "aria-pressed": id === "digest" ? "true" : "false",
        onClick: () => loadTab(id, path),
      },
      label,
    );
    tabButtons.set(id, btn);
    tabWrap.appendChild(btn);
  }

  const body = el("div", { class: "agent-json-body" }, [
    el("div", { class: "agent-json-toolbar" }, [tabWrap, copyBtn]),
    pre,
  ]);

  let loadedOnce = false;
  details.addEventListener("toggle", () => {
    _previewOpen = details.open;
    modeBadge.textContent = details.open ? "Expanded" : "Collapsed";
    if (details.open && !loadedOnce) {
      loadedOnce = true;
      const tab = tabs.find((row) => row[0] === _previewTab) || tabs[0];
      loadTab(tab[0], tab[2]);
    }
  });

  details.append(summary, body);
  if (_previewOpen) details.open = true;
  return details;
}

function buildSchemaReferencePanel() {
  const cards = [
    {
      title: "Digest JSON export",
      desc: "Returned by “Copy digest export” and ./data/digest.json.",
      fields: [
        ["generated_at", "ISO-8601 UTC timestamp of the 15-minute slice"],
        ["window_minutes", "Numeric cadence (default 15)"],
        ["headline", "Concise multi-sentence executive summary string"],
        ["briefing", "{ instruction, what_changed, tell_a_human[], watch_now[], next_refresh_minutes }"],
        ["categories", "Top signals keyed by pillar: business, tech, markets, world, earth, jobs, trending"],
        ["alerts[] / movers", "High-severity physical/cyber alerts and 24h market movers"],
        ["stats / coverage", "Signal totals, healthy source count, and GDELT window metadata"],
      ],
    },
    {
      title: "Signal record shape",
      desc: "Each row in “Copy full signal index” and ./data/seed-snapshot.json.",
      fields: [
        ["id / sourceId", "Stable signal hash and canonical adapter identifier"],
        ["title / summary", "Headline and short descriptive body (HTML stripped)"],
        ["soundByte", "One-line human-readable takeaway for briefings"],
        ["category / kind", "Pillar name plus signal type (metric, alert, news, repo, paper)"],
        ["url / timestamp", "Outbound primary source URL and ISO-8601 UTC event time"],
        ["metrics / geo", "Structured numeric fields (price_usd, debt_usd, mag, rate) and country/coords"],
        ["score / tags[]", "Normalized ranking score (0–1) and lowercase topic tags"],
      ],
    },
    {
      title: "Markdown & Prompt exports",
      desc: "Plain-text formats ready for LLM context windows and chat handoffs.",
      fields: [
        ["Copy Markdown", "Structured headings: # Mushroom, Briefing, Watch now, Alerts, Movers, Pillars"],
        ["Copy briefing prompt", "System-style grounding instruction + citation rules + inline digest payload"],
        ["Citation rule", "Every claim pairs source name + primary URL; never invent external figures"],
      ],
    },
    {
      title: "Static data endpoints",
      desc: "Relative ./data/ JSON files served directly from GitHub Pages (HTTP 200).",
      fields: [
        ["./data/windows/current.json", "Frozen 15-minute world slice for deterministic agent reads"],
        ["./data/sources-catalog.json", "metadata, sources[], bulk_datasets[], failed_or_key_required[]"],
        ["./data/bulk-index.json", "dataset_count, total_estimated_records, datasets[] for Deep now"],
        ["./data/manifest.json", "generated_at, totals, gdelt window info, per-source health array"],
      ],
    },
  ];

  const grid = el(
    "div",
    { class: "agent-schema-grid" },
    cards.map((card) =>
      el("article", { class: "agent-schema-card" }, [
        el("h3", {}, card.title),
        el("p", {}, card.desc),
        el(
          "ul",
          { class: "agent-schema-fields" },
          card.fields.map(([key, desc]) => el("li", {}, [el("code", {}, key), el("span", {}, desc)])),
        ),
      ]),
    ),
  );

  return el("section", { class: "panel agent-schema-panel", id: "agent-schema-reference" }, [
    el("h2", {}, "Export schema reference"),
    el(
      "p",
      { class: "muted" },
      "Exact top-level keys for in-browser JSON/Markdown exports and static ./data/ endpoints.",
    ),
    grid,
  ]);
}


function buildDeveloperWorkbench() {
  const base = typeof location !== "undefined" ? new URL("./", location.href).href : "https://blackanvilnetwork.github.io/mushroom/";
  const endpoints = [
    { path: "data/windows/current.json", label: "Current 15-min Slice", cadence: "15m", note: "Headline, briefing, alerts, movers, opportunities" },
    { path: "data/digest.json", label: "Full Digest & Analysis", cadence: "15m", note: "Regime gauge, yield curve, venues, clusters, 24 alerts" },
    { path: "data/windows/day-rollup.json", label: "24h GDELT Rollup", cadence: "15m", note: "113k events, 40 top geo events, 120-country heatmap" },
    { path: "data/board-series.json", label: "Multi-Day Time Series", cadence: "Daily", note: "120d BTC/ETH, 86d USD/EUR, 30d Wiki breakouts" },
    { path: "data/search-index.json", label: "Search Index (4,997)", cadence: "15m", note: "Compact searchable index across all 6 pillars" },
    { path: "data/bulk-index.json", label: "Bulk Open Data Catalog", cadence: "Static", note: "150 large public datasets with agent query hints" },
  ];
  const grid = el("div", { class: "v2-api-grid" }, endpoints.map((ep) => {
    const fullUrl = base + ep.path;
    const curlCmd = `curl -sL "${fullUrl}" | jq .`;
    const copyUrlBtn = el("button", {
      type: "button",
      class: "v2-api-btn",
      onClick: () => {
        copyStringWithFeedback(fullUrl, copyUrlBtn, `Copied ${ep.path} URL`);
      },
    }, "Copy URL");
    const copyCurlBtn = el("button", {
      type: "button",
      class: "v2-api-btn v2-api-btn-accent",
      onClick: () => {
        copyStringWithFeedback(curlCmd, copyCurlBtn, `Copied curl for ${ep.path}`);
      },
    }, "Copy curl");
    return el("article", { class: "v2-api-card" }, [
      el("div", { class: "v2-api-top" }, [
        el("strong", {}, ep.label),
        el("span", { class: "v2-api-cadence" }, ep.cadence),
      ]),
      el("code", { class: "v2-api-path" }, "./" + ep.path),
      el("p", { class: "v2-api-note" }, ep.note),
      el("div", { class: "v2-api-actions" }, [
        el("a", { href: "./" + ep.path, target: "_blank", rel: "noreferrer", class: "v2-api-btn" }, "Open ↗"),
        copyUrlBtn,
        copyCurlBtn,
      ]),
    ]);
  }));

  // Searchable Bulk Open Data Catalog (lazy loaded from ./data/bulk-index.json)
  const bulkList = el("div", { class: "v2-bulk-list" }, [el("p", { class: "muted" }, "Loading 150 bulk open datasets…")]);
  const bulkSearch = el("input", {
    type: "search",
    class: "v2-bulk-search",
    placeholder: "Filter 150 bulk datasets (e.g. GDELT, SEC, weather, NASA, crypto)…",
    "aria-label": "Filter bulk open data catalog",
  });
  let bulkDatasets = [];
  let bulkTier = "all";
  let bulkSort = "rank";
  const rankBarHolder = el("div", { class: "v3-agent-rank-holder" });
  const renderBulkItems = () => {
    const q = bulkSearch.value.trim().toLowerCase();
    const ranked = bulkDatasets.map((d) => ({ ...d, _rank: rankDataset(d) }));
    const filtered = ranked.filter((d) => {
      if (q && !`${d.name || ""} ${d.cadence || ""} ${d.agent_query_hint || ""}`.toLowerCase().includes(q)) return false;
      return matchesTierFilter(d._rank.score, bulkTier);
    });
    filtered.sort((a, b) => {
      if (bulkSort === "records") return (Number(b.estimated_records) || 0) - (Number(a.estimated_records) || 0);
      if (bulkSort === "name") return String(a.name || "").localeCompare(String(b.name || ""));
      return b._rank.score - a._rank.score;
    });
    rankBarHolder.replaceChildren(
      renderRankingBar({
        count: filtered.length,
        total: ranked.length,
        tier: bulkTier,
        onTier: (t) => { bulkTier = t; renderBulkItems(); },
        sort: bulkSort,
        sortOptions: [
          ["rank", "Sort: Dataset Rank"],
          ["records", "Sort: Est. Records"],
          ["name", "Sort: Name A–Z"],
        ],
        onSort: (s) => { bulkSort = s; renderBulkItems(); },
      }),
    );
    bulkList.replaceChildren(
      ...filtered.slice(0, 24).map((d) =>
        el("div", { class: "v2-bulk-row" }, [
          el("div", { class: "v2-bulk-row-head" }, [
            renderRankBadge(d._rank),
            el("a", { href: d.url || "#", target: "_blank", rel: "noreferrer" }, d.name || "Dataset"),
            d.cadence ? el("span", { class: "v2-api-cadence" }, d.cadence) : null,
          ]),
          d.agent_query_hint ? el("p", { class: "v2-bulk-hint" }, d.agent_query_hint) : null,
        ]),
      ),
    );
    if (!filtered.length) bulkList.append(el("p", { class: "muted" }, "No datasets match that query."));
  };
  bulkSearch.addEventListener("input", renderBulkItems);
  renderBulkItems();
  fetchJsonCached("./data/bulk-index.json")
    .then((data) => {
      bulkDatasets = Array.isArray(data?.datasets) ? data.datasets : [];
      renderBulkItems();
    })
    .catch(() => {
      bulkList.replaceChildren(el("p", { class: "muted" }, "Open ./data/bulk-index.json directly for the full 150-dataset catalog."));
    });

  return el("section", { class: "panel v2-workbench" }, [
    el("div", { class: "v2-workbench-head" }, [
      el("h2", {}, "Developer & Agent API Workbench"),
      el("span", { class: "v2-api-cadence" }, "Zero auth · Static JSON"),
    ]),
    grid,
    el("details", { class: "v2-bulk-details", open: "true" }, [
      el("summary", {}, "Bulk Open Data Catalog (150 ranked public datasets with agent query hints)"),
      bulkSearch,
      rankBarHolder,
      bulkList,
    ]),
  ]);
}

/** Enhance the Agents tab rendered by app.js without modifying app.js. */
export function enhanceAgentsView(root) {
  if (!root) return;
  const actions = root.querySelector(".agent-actions");
  if (!actions) return;
  const view = actions.closest(".view") || root;
  if (view.dataset.agentsEnhanced === "1") return;
  view.dataset.agentsEnhanced = "1";

  ensureUpgradeStylesheet();

  // 1. Add clear copy-to-clipboard confirmation feedback on all copy buttons
  actions.querySelectorAll("button").forEach((btn) => {
    if (btn.dataset.copyFeedbackBound === "1") return;
    btn.dataset.copyFeedbackBound = "1";
    const label = (btn.textContent || "Payload").replace(/^Copy\s+/i, "").trim();
    btn.addEventListener("click", () => {
      flashButtonCopied(btn, label + " copied to clipboard");
    });
  });

  // 2. Ensure ./data/sources-catalog.json, ./data/bulk-index.json, and ./data/manifest.json are linked cleanly
  const linksList = view.querySelector(".agent-links");
  if (linksList) {
    const existingHrefs = new Set(
      [...linksList.querySelectorAll("a")].map((a) => a.getAttribute("href") || ""),
    );
    for (const item of EXTRA_STATIC_LINKS) {
      if (existingHrefs.has(item.href)) continue;
      linksList.appendChild(
        el("li", {}, [
          el("a", { href: item.href, target: "_blank", rel: "noreferrer" }, item.label),
          el("code", {}, item.href),
          el("span", { class: "agent-link-desc" }, item.desc),
        ]),
      );
    }
    linksList.querySelectorAll("li").forEach((li) => {
      const a = li.querySelector("a");
      const code = li.querySelector("code");
      if (a && code) {
        const href = a.getAttribute("href") || "";
        if (href.startsWith("./data/")) code.textContent = href;
      }
    });
  }

  // 3. Fix missing/run-together headline separators in the "Headline in this browser" panel
  const previewPre = view.querySelector(".digest-preview");
  let rawHeadline = "";
  if (previewPre) {
    rawHeadline = previewPre.textContent || "";
    const segments = splitHeadlineSegments(rawHeadline);
    if (segments.length) {
      const list = el(
        "ul",
        { class: "agent-headline-list", "aria-label": "Headline summary points" },
        segments.map((seg) =>
          el("li", { class: "agent-headline-item" }, [
            el("span", { class: "agent-headline-sep", "aria-hidden": "true" }, "·"),
            el("span", {}, seg),
          ]),
        ),
      );
      const inlineJoined = el("p", { class: "agent-headline-inline" }, segments.join("  ·  "));
      const holder = el("div", { class: "agent-headline-wrap" }, [list, inlineJoined]);
      previewPre.replaceWith(holder);
    }
  }

  // 3b. Add Developer API Workbench + Bulk Catalog
  view.appendChild(buildDeveloperWorkbench());

  // 4. Add collapsible Live JSON preview (collapsed by default)
  const jsonDetails = buildCollapsibleJsonPreview(rawHeadline);
  view.appendChild(jsonDetails);

  // 5. Add clean, scannable Schema Reference section
  view.appendChild(buildSchemaReferencePanel());
}

let _observerStarted = false;

export function initAgentsPanelEnhancer() {
  if (typeof document === "undefined" || _observerStarted) return;
  _observerStarted = true;
  ensureUpgradeStylesheet();

  const run = () => {
    const main = document.getElementById("main");
    if (main) enhanceAgentsView(main);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run, { once: true });
  } else {
    queueMicrotask(run);
  }

  const attachObserver = () => {
    const main = document.getElementById("main");
    if (!main) return;
    const obs = new MutationObserver(() => {
      if (main.querySelector(".agent-actions")) {
        enhanceAgentsView(main);
      }
    });
    obs.observe(main, { childList: true, subtree: true });
  };

  if (document.getElementById("main")) {
    attachObserver();
  } else {
    document.addEventListener("DOMContentLoaded", attachObserver, { once: true });
  }
}
