// Universal Slide-Over Signal / Alert / Cluster / Market Inspector Drawer.
// Accessible dialog with Escape, backdrop click, related-signal pivoting, sparklines & copy actions.

import { renderSparklineSvg } from "./sparklines.js";
import { rankSignal, renderRankBadge } from "./ranking.js";
import { emitEvent } from "./live-motion.js";
import { mountSignalMarketStrip } from "./prediction-markets-ui.js";
import { openShareStudio, studioActions } from "./share-studio.js";
import { buildIntelligenceProfile, renderInspectorBadgesSection } from "./intelligence-badges.js";
import { fmtAge, fmtUsd } from "./util.js";
import {
  bodyNeedsRecovery,
  buildEnvelopeDisplay,
  buildKeyFacts,
  recoverAdvisoryDetail,
  splitCodeSegments,
} from "./envelope-display.js";

let drawerEl = null;
let lastFocus = null;
let currentContext = null;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  return node;
}

function formatMetricVal(key, value) {
  if (value == null || value === "") return "—";
  if (typeof value === "number") {
    if (/usd|price|tvl|debt|market_cap|mcap|amount/i.test(key)) return fmtUsd(value);
    if (/pct|change|share/i.test(key)) return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
    if (/bps|bp/i.test(key)) return `${value > 0 ? "+" : ""}${value.toFixed(1)} bp`;
    return value.toLocaleString("en-US", { maximumFractionDigits: 3 });
  }
  return String(value);
}

async function copyString(text, statusEl, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = el("textarea", { class: "offscreen" }, text);
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  if (statusEl) {
    statusEl.textContent = okMsg;
    setTimeout(() => {
      if (statusEl.textContent === okMsg) statusEl.textContent = "";
    }, 2400);
  }
}

function ensureDrawer() {
  if (drawerEl) return drawerEl;
  const root = document.querySelector("#v2-inspector-root") || document.body.appendChild(el("div", { id: "v2-inspector-root" }));
  const backdrop = el("div", {
    class: "v2-drawer-backdrop",
    hidden: "true",
    onClick: (e) => {
      if (e.target === backdrop) closeInspector();
    },
  });
  const panel = el("aside", {
    class: "v2-drawer",
    role: "dialog",
    "aria-modal": "true",
    "aria-label": "Intelligence inspector",
    tabindex: "-1",
  });
  backdrop.append(panel);
  root.replaceChildren(backdrop);
  drawerEl = { backdrop, panel };

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isInspectorOpen()) {
      event.preventDefault();
      closeInspector();
    }
  });
  return drawerEl;
}

export function isInspectorOpen() {
  return Boolean(drawerEl && !drawerEl.backdrop.hidden);
}

export function closeInspector() {
  if (!drawerEl || drawerEl.backdrop.hidden) return;
  drawerEl.backdrop.classList.remove("is-open");
  drawerEl.backdrop.hidden = true;
  document.documentElement.classList.remove("v2-drawer-open");
  if (lastFocus && typeof lastFocus.focus === "function") {
    try { lastFocus.focus(); } catch { /* ignore */ }
  }
  lastFocus = null;
}

function findMatchingSeries(item, boardSeries) {
  const series = boardSeries?.series || [];
  if (!series.length) return null;
  const hay = `${item.title || ""} ${item.symbol || ""} ${item.id || ""}`.toLowerCase();
  if (/\b(btc|bitcoin)\b/.test(hay)) return series.find((s) => s.id === "bitcoin-usd") || null;
  if (/\b(eth|ether|ethereum)\b/.test(hay)) return series.find((s) => s.id === "ethereum-usd") || null;
  if (/\b(eur|usd\/eur|eur\/usd)\b/.test(hay)) return series.find((s) => s.id === "usd-eur") || null;
  return series.find((s) => s.title && hay.includes(s.title.toLowerCase())) || null;
}

const RELATED_STOP_WORDS = new Set(
  "with,from,that,this,into,over,near,about,after,their,they,have,will,would,could,should,before,under,between,across,again,still,being,other,first,second,third,year,years,today,week,month,months,days,hours,time,station,north,south,east,west,island,region,central,social,media,calls,call,fake,show,world,state,states,people,report,reports,study,studies,national,global,public,local,market,markets,update,latest,breaking,video,watch,live,high,major,back,down,make,makes,plan,plans,deal,talks,told,says,said,bill,bills,passes,pass,speech,claims,denies,warns,urges,faces,gets,takes,gives,shows,finds,looks,news,online,internet,company,companies,government,official,officials,leaders,minister,chief,group,issue,college,school,more,most,some,only,also,just,very,much,many,what,when,where,which,while,amid,here,there,than,been,were,your,real,full,open,free,part".split(","),
);

function extractWordTokens(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !RELATED_STOP_WORDS.has(w));
}

function extractCanonicalIds(text) {
  const matches = String(text || "").toUpperCase().match(/\b(?:CVE-\d{4}-\d{4,7}|GHSA-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})\b/g);
  return new Set(matches || []);
}

function extractRareProperNouns(title) {
  const out = new Set();
  const parts = String(title || "").match(/\b[A-Z][a-zA-Z]{5,}\b/g) || [];
  for (const p of parts) {
    const low = p.toLowerCase();
    if (!RELATED_STOP_WORDS.has(low)) out.add(low);
  }
  return out;
}

export function findRelatedSignals(item, allSignals, nowMs = Date.now()) {
  if (!item || !Array.isArray(allSignals) || !allSignals.length) return [];
  const itemTitle = String(item.title || "");
  const words = new Set(extractWordTokens(itemTitle));
  const canonicalIds = extractCanonicalIds(itemTitle);
  const rareEntities = extractRareProperNouns(itemTitle);
  if (!words.size && !canonicalIds.size) return [];

  const cat = String(item.categoryId || item.category || "").toLowerCase();
  const scored = [];
  for (const s of allSignals) {
    if (!s || s.id === item.id || s.title === item.title) continue;
    const sTitle = String(s.title || "");
    const sCanonical = extractCanonicalIds(sTitle);
    let canonicalHit = false;
    for (const id of canonicalIds) {
      if (sCanonical.has(id)) {
        canonicalHit = true;
        break;
      }
    }

    const sWords = new Set(extractWordTokens(sTitle));
    let sharedCount = 0;
    let rareEntityHit = false;
    for (const w of words) {
      if (sWords.has(w)) {
        sharedCount += 1;
        if (rareEntities.has(w)) rareEntityHit = true;
      }
    }

    // Require canonical CVE/GHSA match, >=2 distinct meaningful shared words, or a rare proper-noun entity match
    if (!canonicalHit && sharedCount < 2 && !rareEntityHit) continue;

    let score = (canonicalHit ? 10 : 0) + sharedCount * 3 + (rareEntityHit ? 2 : 0);
    if (cat && (String(s.categoryId || "").toLowerCase() === cat || String(s.category || "").toLowerCase() === cat)) {
      score += 1;
    }
    const tsRaw = Date.parse(s.timestamp || "");
    const safeTs = Number.isFinite(tsRaw) && tsRaw <= nowMs + 5 * 60_000 ? tsRaw : 0;
    const isFreshRel = safeTs > 0 && nowMs - safeTs <= 36 * 3_600_000;
    scored.push({ s, score: score + (isFreshRel ? 1.5 : 0), safeTs });
  }
  scored.sort((a, b) => b.score - a.score || b.safeTs - a.safeTs);
  return scored.slice(0, 5).map((x) => x.s);
}


let drawerGeneration = 0;

function richTextNodes(text) {
  return splitCodeSegments(text).map((seg) => (seg.code ? el("code", { class: "v2-drawer-code" }, seg.text) : seg.text));
}

const BODY_COLLAPSE_CHARS = 1500;

function renderEnvelopeBody(body, truncatedAtSource) {
  if (!body) return null;
  const para = el("p", { class: "v2-drawer-summary v2-drawer-copy" }, richTextNodes(body));
  const section = el("section", { class: "v2-drawer-brief" }, [para]);
  if (body.length > BODY_COLLAPSE_CHARS) {
    para.classList.add("is-clamped");
    const toggle = el(
      "button",
      {
        type: "button",
        class: "v2-drawer-expand",
        "aria-expanded": "false",
        onClick: () => {
          const clamped = para.classList.toggle("is-clamped");
          toggle.setAttribute("aria-expanded", String(!clamped));
          toggle.textContent = clamped ? "Read full brief ↓" : "Show less ↑";
        },
      },
      "Read full brief ↓",
    );
    section.append(toggle);
  }
  if (truncatedAtSource) {
    section.append(el("p", { class: "v2-drawer-excerpt-note" }, "Excerpt from the feed — open the source for the complete text."));
  }
  return section;
}


const ENVELOPE_ART = "assets/img/envelope";

function artImg(name, className, alt = "") {
  return el("img", {
    class: className,
    src: `${ENVELOPE_ART}/${name}.webp`,
    alt,
    loading: "lazy",
    decoding: "async",
    draggable: "false",
    "aria-hidden": alt ? null : "true",
  });
}

function artDivider(kind = "crystal") {
  return artImg(kind === "gold" ? "divider-gold" : "divider-crystal", `v2-drawer-divider is-${kind}`);
}

function drawerCorners() {
  return ["tl", "tr", "bl", "br"].map((c) =>
    artImg(`corner-${c}`, `v2-drawer-corner is-${c}`),
  );
}

function actionLabel(_icon, text) {
  return [el("span", {}, text)];
}

function parseFactor(value) {
  const m = String(value ?? "").match(/(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (!m) return { text: String(value ?? ""), filled: 0 };
  const val = Number(m[1]);
  const max = Number(m[2]);
  const ratio = max > 0 ? Math.max(0, Math.min(1, val / max)) : 0;
  return { text: String(value), filled: Math.round(ratio * 10) };
}

function renderPipMeter(filled) {
  const meter = el("span", { class: "v2-rank-pips", "aria-hidden": "true" });
  for (let i = 0; i < 10; i++) {
    meter.append(el("i", { class: i < filled ? "is-on" : "" }));
  }
  return meter;
}

function renderKeyFacts(facts) {
  if (!facts?.length) return null;
  return el(
    "dl",
    { class: "v2-drawer-facts", "aria-label": "Key facts" },
    facts.map((f) =>
      el("div", { class: `v2-drawer-fact${f.tone ? ` is-${f.tone}` : ""}` }, [
        el("dt", {}, f.label),
        el("dd", {}, f.value),
      ]),
    ),
  );
}

export function openInspector(item, ctx = {}) {
  if (!item) return;
  currentContext = ctx;
  const { backdrop, panel } = ensureDrawer();
  if (!isInspectorOpen()) lastFocus = document.activeElement;
  emitEvent(`Inspect · ${String(item.title || "Signal").slice(0, 34)}`, { tone: "live", meta: item.category || item.source || "", durationMs: 3500 });

  const toneClass =
    item.tone === "danger" || item.severity === "critical" || item.severity === "high" ? "is-danger" :
    item.tone === "good" ? "is-good" :
    item.tone === "info" ? "is-info" :
    "is-accent";

  const statusEl = el("span", { class: "v2-drawer-status", "aria-live": "polite" });
  const rankTarget = item.raw && typeof item.raw === "object"
    ? { ...item.raw, timestamp: item.raw.timestamp || item.raw.ts || item.timestamp || item.ts || null }
    : { ...item, timestamp: item.timestamp || item.ts || null };
  const rankObj = item.rank || rankSignal(rankTarget);
  const intelProfile = item.intelProfile || buildIntelligenceProfile(item.raw || item, ctx.cohortCtx || null);

  // Build metrics array
  const metricsEntries = [];
  if (item.metrics && typeof item.metrics === "object") {
    for (const [k, v] of Object.entries(item.metrics)) {
      if (v != null && v !== "" && typeof v !== "object") metricsEntries.push([k, v]);
    }
  }
  if (item.source && !metricsEntries.some(([k]) => k.toLowerCase() === "source")) {
    metricsEntries.unshift(["Source", item.source]);
  }
  if (item.timestamp) {
    metricsEntries.push(["Observed", `${fmtAge(item.timestamp)} (${String(item.timestamp).slice(0, 16).replace("T", " ")}Z)`]);
  }
  if (typeof item.score === "number" && Number.isFinite(item.score)) {
    metricsEntries.push(["Signal score", item.score.toFixed(3)]);
  }

  // Sparkline lookup
  const matchedSeries = item.sparklinePoints
    ? { title: item.title, unit: item.sparklineUnit || "", points: item.sparklinePoints }
    : findMatchingSeries(item, ctx.boardSeries);

  let sparkSection = null;
  if (matchedSeries?.points?.length >= 2) {
    const pts = matchedSeries.points;
    const first = Number(pts[0]?.v ?? pts[0]);
    const last = Number(pts[pts.length - 1]?.v ?? pts[pts.length - 1]);
    const deltaPct = first ? ((last - first) / Math.abs(first)) * 100 : 0;
    const svg = renderSparklineSvg(pts, {
      width: 390,
      height: 58,
      tone: deltaPct >= 0 ? "good" : "danger",
      label: `${matchedSeries.title} history`,
    });
    if (svg) {
      sparkSection = el("section", { class: "v2-drawer-section v2-drawer-spark" }, [
        el("div", { class: "v2-drawer-spark-head" }, [
          el("span", {}, `${matchedSeries.title} (${pts.length}d)`),
          el("strong", { class: deltaPct >= 0 ? "up" : "down" }, `${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(1)}% window`),
        ]),
        svg,
      ]);
    }
  }

  // Related prediction markets (Polymarket / Kalshi)
  const marketTarget = item.raw || item;
  const marketMatch = item.marketMatch || (typeof ctx?.getMarketMatch === "function" ? ctx.getMarketMatch(marketTarget) : null);
  const marketStrip = marketMatch && marketMatch.matches?.length ? mountSignalMarketStrip(marketTarget, marketMatch) : null;

  // Related signals
  const related = item.related?.length ? item.related : findRelatedSignals(item, ctx.signals);

  const generation = ++drawerGeneration;
  const display = buildEnvelopeDisplay(item);
  const factsStrip = renderKeyFacts(buildKeyFacts(item, display));
  const bodySection = renderEnvelopeBody(display.body, display.bodyTruncated && !display.advisoryId);

  const mdCitation = `- **${item.title}** (${item.source || item.category || "Mushroom"})${item.url ? ` — ${item.url}` : ""}${item.summary ? `\n  > ${item.summary}` : ""}`;
  const rawPayload = item.raw || item;

  const tierSeal = el("span", {
    class: "v2-drawer-tier-seal",
    title: `Signal Rank ${rankObj?.score ?? ""}/100`,
  }, [
    artImg("wax-seal", "v2-drawer-tier-seal-art"),
    renderRankBadge(rankObj),
  ]);

  panel.replaceChildren(
    ...drawerCorners(),
    el("header", { class: "v2-drawer-head" }, [
      artImg("envelope-flap", "v2-drawer-flap"),
      el("div", { class: "v2-drawer-badges" }, [
        tierSeal,
        el("span", { class: `v2-badge ${toneClass}` }, item.badge || item.category || "Signal"),
        item.kind ? el("span", { class: "v2-badge is-neutral" }, String(item.kind)) : null,
      ]),
      el("button", {
        type: "button",
        class: "v2-drawer-close",
        "aria-label": "Close inspector",
        onClick: () => closeInspector(),
      }, [artImg("icon-close", "v2-drawer-close-art")]),
    ]),
    el("div", { class: "v2-drawer-body" }, [
      el("h2", { class: "v2-drawer-title" }, display.headline || item.title || "Untitled signal"),
      factsStrip,
      display.lead ? el("p", { class: "v2-drawer-lead" }, richTextNodes(display.lead)) : null,
      bodySection,
      artDivider("crystal"),

      sparkSection,
      marketStrip
        ? el("section", { class: "v2-drawer-section v3-drawer-markets" }, [
            el("h3", { class: "v2-drawer-kicker" }, "Related Prediction Markets"),
            marketStrip,
          ])
        : null,
      renderInspectorBadgesSection(intelProfile, (badge) => {
        if (ctx.onBadgeFilter) {
          closeInspector();
          ctx.onBadgeFilter(badge);
        }
      }),
      rankObj?.breakdown && Object.keys(rankObj.breakdown).length ? artDivider("gold") : null,
      rankObj?.breakdown && Object.keys(rankObj.breakdown).length
        ? el("section", { class: "v2-drawer-section v3-rank-breakdown" }, [
            el("h3", { class: "v2-drawer-kicker" }, `Signal Rank Breakdown · ${rankObj.score}/100 (${rankObj.tier}-Tier)`),
            el(
              "div",
              { class: "v3-rank-factors" },
              Object.entries(rankObj.breakdown).map(([k, v]) => {
                const parsed = parseFactor(v);
                return el("div", { class: "v3-rank-factor" }, [
                  el("span", {}, k),
                  el("strong", {}, parsed.text),
                  renderPipMeter(parsed.filled),
                ]);
              }),
            ),
          ])
        : null,

      metricsEntries.length ? artDivider("crystal") : null,
      metricsEntries.length
        ? el("section", { class: "v2-drawer-section" }, [
            el("h3", { class: "v2-drawer-kicker" }, "Telemetry & Metadata"),
            el(
              "dl",
              { class: "v2-drawer-kpi-grid" },
              metricsEntries.slice(0, 10).map(([k, v]) =>
                el("div", { class: "v2-drawer-kpi" }, [
                  el("dt", {}, k.replace(/_/g, " ")),
                  el("dd", {}, formatMetricVal(k, v)),
                ]),
              ),
            ),
          ])
        : null,

      item.tags?.length
        ? el("div", { class: "v2-drawer-tags" }, item.tags.slice(0, 10).map((t) => el("span", {}, String(t))))
        : null,

      related.length ? artDivider("gold") : null,
      related.length
        ? el("section", { class: "v2-drawer-section" }, [
            el("h3", { class: "v2-drawer-kicker" }, "Related in this pull"),
            el(
              "ul",
              { class: "v2-drawer-related" },
              related.map((rel) =>
                el("li", {}, [
                  el(
                    "button",
                    {
                      type: "button",
                      class: "v2-drawer-rel-btn",
                      onClick: () => openSignalInInspector(rel, currentContext),
                    },
                    [
                      el("span", { class: "v2-rel-title" }, rel.title),
                      el("small", {}, `${rel.source || rel.category || ""} · ${rel.timestamp ? fmtAge(rel.timestamp) : ""}`),
                    ],
                  ),
                ]),
              ),
            ),
          ])
        : null,

      el("details", { class: "v2-drawer-raw" }, [
        el("summary", {}, "Raw JSON payload"),
        el("pre", {}, JSON.stringify(rawPayload, null, 2)),
      ]),
    ]),
    el("footer", { class: "v2-drawer-foot" }, [
      artImg("footer-vine", "v2-drawer-footer-vine"),
      el("div", { class: "v2-drawer-actions" }, [
        el(
          "button",
          {
            type: "button",
            class: "v2-btn v2-btn-primary v2-drawer-share",
            onClick: () => openShareStudio(item.raw || item, { ...currentContext, marketMatch, rankObj }),
          },
          actionLabel("icon-share", "Share Brief"),
        ),
        studioActions(item.raw || item, false, { ...currentContext, marketMatch, rankObj }),
        item.url
          ? el("a", { class: "v2-btn", href: item.url, target: "_blank", rel: "noreferrer" }, actionLabel("icon-open", "Open source"))
          : null,
        el(
          "button",
          {
            type: "button",
            class: "v2-btn",
            onClick: () => copyString(JSON.stringify(rawPayload, null, 2), statusEl, "Copied JSON"),
          },
          actionLabel("icon-copy-json", "Copy JSON"),
        ),
        el(
          "button",
          {
            type: "button",
            class: "v2-btn",
            onClick: () => copyString(mdCitation, statusEl, "Copied Markdown"),
          },
          actionLabel("icon-copy-md", "Copy MD"),
        ),
      ]),
      statusEl,
    ]),
  );

  backdrop.hidden = false;
  document.documentElement.classList.add("v2-drawer-open");
  requestAnimationFrame(() => backdrop.classList.add("is-open"));
  panel.focus();

  // Stored CVE summaries are clipped at ingest (280 chars), often before the actual impact.
  // Recover the full advisory text from NVD (CORS-enabled) and upgrade the open envelope in place.
  if (bodySection && bodyNeedsRecovery(item, display)) {
    const note = el("p", { class: "v2-drawer-excerpt-note" }, "Loading full advisory text…");
    bodySection.append(note);
    recoverAdvisoryDetail(display.advisoryId).then((full) => {
      if (generation !== drawerGeneration || !note.isConnected) return;
      if (full && full.length > display.body.replace(/…$/, "").length) {
        const upgraded = renderEnvelopeBody(full, false);
        bodySection.replaceWith(upgraded);
      } else {
        note.textContent = "Excerpt from the feed — open the source for the complete advisory.";
      }
    });
  }
}

export function openSignalInInspector(signal, ctx = {}) {
  if (!signal) return;
  const change = Number(signal.metrics?.change_pct);
  const tone = Number.isFinite(change)
    ? change >= 0 ? "good" : "danger"
    : /alert|quake|kev|vuln|disaster/i.test(`${signal.kind} ${signal.category}`) ? "danger" : "accent";
  openInspector(
    {
      id: signal.id,
      title: signal.title,
      category: signal.category,
      categoryId: signal.categoryId,
      kind: signal.kind,
      source: signal.source,
      timestamp: signal.timestamp,
      score: signal.score,
      subtitle: signal.soundByte,
      summary: signal.summary,
      detail: signal.detail || "",
      url: signal.url,
      metrics: signal.metrics,
      tags: signal.tags,
      tone,
      raw: signal,
    },
    ctx,
  );
}
