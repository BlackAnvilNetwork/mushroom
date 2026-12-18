// Mushroom v3 Universal Data Ranking System (0-100, S/A/B/C tiers)
// + Content-Aware Domain Desk Classification (keeps crypto away from seismic!).
// Phase 1 WASM Integration: routes signal & crypto ranking through mushroom_core.wasm
// when initialized, with automatic seamless fallback to pure JS with identical math.

import { isWasmReady, processCryptoWasm, processSignalsWasm } from "./mushroom-wasm.js";
import { triggerRecalc } from "./live-motion.js";
import { isAllowedFutureCountdown, parseTimestampMs, sanitizeSignalUrl } from "./signal-hygiene.js";

export const CONTENT_DESKS = [
  { id: "markets",       label: "Markets & Crypto",        short: "Markets" },
  { id: "geopolitics",   label: "Geopolitics & News",      short: "Geopolitics" },
  { id: "earth",         label: "Earth & Hazards",         short: "Earth" },
  { id: "cyber",         label: "Cyber & Tech",            short: "Cyber & Tech" },
  { id: "culture",       label: "Culture & Attention",     short: "Culture" },
  { id: "opportunities", label: "Jobs & Opportunities",    short: "Opportunities" },
];

export function classifyContentDesk(item) {
  if (!item) return "geopolitics";
  const catId = String(item.categoryId || "").toLowerCase();
  const cat = String(item.category || "").toLowerCase();
  const src = String(item.sourceId || item.source || "").toLowerCase();
  const kind = String(item.kind || "").toLowerCase();
  const title = String(item.title || "").toLowerCase();

  if (catId === "markets" || /market|crypto|coin|defi|fx|treasury|ecb|binance|kraken|bitstamp|deribit|mempool|exchange_rate|debt|hicp|polymarket|kalshi|metaculus|manifold/.test(`${cat} ${src}`)) {
    return "markets";
  }
  if (/quake|seismic|tsunami|volcano|weather|nws|noaa|gdacs|eonet|disaster|hazard|swpc|space|nasa|storm|flood|wildfire/.test(`${kind} ${src} ${title}`)) {
    return "earth";
  }
  if (catId === "jobs" || kind === "job" || /ashby|remotive|himalayas|greenhouse|lever|jobs/.test(`${cat} ${src}`)) {
    return "opportunities";
  }
  if (catId === "tech" || /kev|cve|vuln|cyber|euvd|nvd|epss|github|arxiv|biorxiv|hn_|hacker news|tech|ai/.test(`${cat} ${src} ${kind}`)) {
    return "cyber";
  }
  if (catId === "trending" || /wiki|trend|mastodon|lemmy|reddit|culture|attention/.test(`${cat} ${src}`)) {
    return "culture";
  }
  return "geopolitics";
}

function clamp(v, lo = 0, hi = 100) {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

export function tierOf(score) {
  const s = Number(score) || 0;
  if (s >= 85) return { tier: "S", label: "Critical / Top", cls: "tier-s" };
  if (s >= 70) return { tier: "A", label: "High",           cls: "tier-a" };
  if (s >= 50) return { tier: "B", label: "Notable",        cls: "tier-b" };
  return { tier: "C", label: "Baseline", cls: "tier-c" };
}

const HIGH_AUTHORITY_EXACT = new Set(["sec", "usgs", "cisa", "nws", "noaa", "ecb", "gdelt"]);
const HIGH_AUTHORITY_PREFIXES = [
  "usgs_", "quake_emsc", "cisa_", "nws_", "noaa_", "ecb_", "treasury_", "sec_", "fedreg_",
  "coingecko_", "coinlore_", "defillama_", "gdelt_", "arxiv_", "nature_", "bbc_", "reuters_",
  "nyt_", "nvd_", "swpc_", "nasa_",
];

function tokenizeAsciiWords(text) {
  const str = String(text || "").toLowerCase();
  const matches = str.match(/[a-z0-9]+/g);
  return matches || [];
}

function hasAnyWord(text, needles) {
  const words = tokenizeAsciiWords(text);
  return words.some((w) => needles.includes(w));
}

function metricFinite(metrics, key) {
  if (!metrics || typeof metrics !== "object") return null;
  const v = metrics[key];
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Fixed title magnitude fallback parser (1:1 with rust/mushroom-core parse_title_magnitude).
 * Requires a decimal point so "Apple M4" and "M365" are never misread as earthquake magnitudes.
 */
export function parseTitleMagnitude(title) {
  const str = String(title || "");
  const re = /(?:^|[^A-Za-z0-9])[Mm]\s*(\d{1,2}\.\d+)(?=$|[^A-Za-z0-9])/g;
  let match;
  while ((match = re.exec(str)) !== null) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val >= 0.5 && val <= 10.0) {
      return val;
    }
  }
  return null;
}

function freshnessScoreJs(ts, nowMs, sourceId) {
  const tsMs = parseTimestampMs(ts);
  if (tsMs === null) return 0;
  if (tsMs > nowMs + 60_000) {
    const deltaMs = tsMs - nowMs;
    const leadHours = Math.floor(deltaMs / 3_600_000);
    if (isAllowedFutureCountdown({ sourceId, timestamp: ts }, nowMs)) {
      if (leadHours <= 24) return 22;
      if (leadHours <= 72) return 18;
      if (leadHours <= 168) return 14;
      if (leadHours <= 720) return 10;
      return 6;
    }
    return 0;
  }
  const ageHours = Math.floor(Math.max(0, nowMs - tsMs) / 3_600_000);
  const raw = Math.floor((25 * 48) / (48 + ageHours));
  return Math.max(4, Math.min(25, raw));
}

function authorityScoreJs(sourceId, delivery) {
  const src = String(sourceId || "").trim().toLowerCase();
  if (HIGH_AUTHORITY_EXACT.has(src) || HIGH_AUTHORITY_PREFIXES.some((p) => src.startsWith(p))) {
    return 23;
  }
  if (String(delivery || "").toLowerCase() === "browser_direct") {
    return 19;
  }
  return 15;
}

function formatWasmSignalRank(proc) {
  const score = proc.score;
  const bd = proc.breakdown || {};
  return {
    score,
    ...tierOf(score),
    breakdown: {
      severity: `${bd.severity ?? 0}/35`,
      freshness: `${bd.freshness ?? 0}/25`,
      authority: `${bd.authority ?? 0}/25`,
      completeness: `${bd.completeness ?? 0}/15`,
    },
    engine: "wasm",
  };
}

function formatWasmCryptoRank(rr) {
  if (!rr) return null;
  const bd = rr.breakdown || {};
  return {
    score: rr.score,
    ...tierOf(rr.score),
    breakdown: {
      authority: `${bd.primary ?? 0}/35`,
      momentum: `${bd.secondary ?? 0}/25`,
      liquidity: `${bd.tertiary ?? 0}/25`,
      freshness: `${bd.quaternary ?? 0}/15`,
    },
    engine: "wasm",
  };
}

/**
 * Pure JS signal ranking fallback (1:1 parity with rust/mushroom-core rank_signal).
 */
export function rankSignalJs(signal, nowMs = Date.now()) {
  if (!signal) return { score: 50, ...tierOf(50), breakdown: {}, engine: "js" };
  const m = signal.metrics && typeof signal.metrics === "object" ? signal.metrics : {};
  const title = String(signal.title || "");
  const src = String(signal.sourceId || signal.source || "").trim().toLowerCase();
  const kind = String(signal.kind || "");
  const isWater = src === "usgs_water" || src.startsWith("usgs_water_");

  // 1. Severity / Magnitude (0-35)
  let severity = 14;
  const titleMag = isWater ? null : parseTitleMagnitude(title);
  const metricMag = metricFinite(m, "magnitude") ?? metricFinite(m, "mag");
  const mag = isWater ? metricMag : (metricMag ?? titleMag);
  const cvss = metricFinite(m, "cvss");
  const chgRaw = metricFinite(m, "change_pct") ?? metricFinite(m, "change_24h");
  const goldsteinRaw = metricFinite(m, "goldstein");
  const isVuln =
    src.startsWith("cisa_") ||
    src.startsWith("nvd_") ||
    src.startsWith("cve_") ||
    src.startsWith("euvd_") ||
    hasAnyWord(title, ["cve", "kev", "overdue"]) ||
    hasAnyWord(kind, ["cve", "kev", "vuln"]);

  if (mag !== null) {
    severity = clamp(12 + (mag - 3.5) * 6.5, 10, 35);
  } else if (cvss !== null) {
    severity = clamp(10 + cvss * 2.5, 10, 35);
  } else if (isVuln) {
    severity = hasAnyWord(title, ["overdue"]) ? 34 : 28;
  } else if (chgRaw !== null) {
    severity = clamp(12 + Math.min(23, Math.abs(chgRaw) * 2.2), 10, 35);
  } else if (goldsteinRaw !== null) {
    severity = clamp(12 + Math.min(23, Math.abs(goldsteinRaw) * 2.3), 10, 35);
  } else if (typeof signal.score === "number" && Number.isFinite(signal.score)) {
    severity = clamp(12 + Math.min(23, signal.score * 22), 10, 35);
  }

  // 2. Freshness (0-25)
  const freshness = freshnessScoreJs(signal.timestamp, nowMs, src);

  // 3. Authority / Corroboration (0-25)
  const authority = authorityScoreJs(src, signal.delivery);

  // 4. Completeness / Actionability (0-15)
  let completeness = 5;
  if (sanitizeSignalUrl(signal.url) !== null) completeness += 4;
  if (Object.keys(m).length > 0) completeness += 4;
  if (
    (typeof signal.summary === "string" && signal.summary.trim() !== "") ||
    (typeof signal.soundByte === "string" && signal.soundByte.trim() !== "")
  ) {
    completeness += 2;
  }
  completeness = Math.min(15, completeness);

  const score = Math.min(100, severity + freshness + authority + completeness);
  return {
    score,
    ...tierOf(score),
    breakdown: {
      severity: `${severity}/35`,
      freshness: `${freshness}/25`,
      authority: `${authority}/25`,
      completeness: `${completeness}/15`,
    },
    engine: "js",
  };
}

/** Per-signal WeakMap cache populated by primeSignalRanks() for O(1) render-time lookup. */
const signalRankCache = new WeakMap();

/**
 * Batch-rank signals in a single WASM call (or JS fallback) and populate the WeakMap cache
 * so subsequent rankSignal(sig) calls during UI rendering are instant O(1).
 */
export function primeSignalRanks(signals, nowMs = Date.now()) {
  if (!Array.isArray(signals) || !signals.length) return null;
  if (isWasmReady()) {
    const batch = processSignalsWasm(signals, nowMs);
    if (batch && Array.isArray(batch.signals)) {
      const byId = new Map();
      for (const proc of batch.signals) {
        if (!byId.has(proc.id)) byId.set(proc.id, formatWasmSignalRank(proc));
      }
      for (const sig of signals) {
        if (sig && typeof sig === "object") {
          const hit = byId.get(sig.id);
          if (hit) signalRankCache.set(sig, hit);
        }
      }
      return batch;
    }
  }
  for (const sig of signals) {
    if (sig && typeof sig === "object") {
      signalRankCache.set(sig, rankSignalJs(sig, nowMs));
    }
  }
  return null;
}

export function rankSignal(signal, nowMs) {
  if (!signal) return { score: 50, ...tierOf(50), breakdown: {}, engine: "js" };
  if (nowMs === undefined && typeof signal === "object") {
    const cached = signalRankCache.get(signal);
    if (cached) return cached;
  }
  const explicitNow = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
  if (isWasmReady()) {
    const batch = processSignalsWasm([signal], explicitNow);
    if (batch && Array.isArray(batch.signals) && batch.signals.length > 0) {
      return formatWasmSignalRank(batch.signals[0]);
    }
  }
  return rankSignalJs(signal, explicitNow);
}

export function rankAlert(alert) {
  const kind = String(alert?.kind || "").toLowerCase();
  const sevNum = Number(alert?.severity);
  let severity = 22;
  if (kind === "tsunami_watch") severity = 35;
  else if (kind === "earthquake" && Number.isFinite(sevNum)) severity = clamp(14 + (sevNum - 4) * 6.5, 16, 35);
  else if (kind === "volcano") severity = 31;
  else if (kind === "weather") severity = 26;
  else if (kind === "disaster") severity = 28;

  const freshness = 24;
  const authority = 24;
  const completeness = sanitizeSignalUrl(alert?.url) !== null ? 13 : 9;
  const score = Math.min(100, severity + freshness + authority + completeness);
  return {
    score,
    ...tierOf(score),
    breakdown: {
      severity: `${severity}/35`,
      freshness: `${freshness}/25`,
      authority: `${authority}/25`,
      completeness: `${completeness}/15`,
    },
  };
}

/**
 * Pure JS crypto ranking fallback (1:1 parity with rust/mushroom-core rank_crypto).
 * Returns null if coin lacks positive rank or valid market_cap/price_usd (zero fabrication).
 */
export function rankCryptoJs(coin) {
  if (!coin || typeof coin !== "object") return null;
  const mcapRank = Number(coin.rank);
  if (!Number.isFinite(mcapRank) || mcapRank <= 0) return null;
  const rawMcap = Number(coin.market_cap);
  const rawPrice = Number(coin.price_usd);
  const hasMarketData = (Number.isFinite(rawMcap) && rawMcap > 0) || (Number.isFinite(rawPrice) && rawPrice > 0);
  if (!hasMarketData) return null;

  const chg24 = Number.isFinite(Number(coin.change_24h)) ? Math.abs(Number(coin.change_24h)) : 0;
  const chg7d = Number.isFinite(Number(coin.change_7d)) ? Math.abs(Number(coin.change_7d)) : 0;
  const vol = Number.isFinite(Number(coin.volume_24h)) && Number(coin.volume_24h) >= 0 ? Number(coin.volume_24h) : 0;
  const mcap = Number.isFinite(rawMcap) && rawMcap > 0 ? rawMcap : 1;
  const turnover = vol / mcap;

  const authority = clamp(36 - Math.log2(mcapRank + 1) * 3.6, 12, 35);
  const momentum = clamp(8 + Math.min(17, chg24 * 1.6 + chg7d * 0.4), 8, 25);
  const liquidity = clamp(10 + Math.min(15, turnover * 80 + Math.log10(Math.max(1, vol)) * 1.1 - 6), 8, 25);
  const freshness = 14;

  const score = Math.min(100, authority + momentum + liquidity + freshness);
  return {
    score,
    ...tierOf(score),
    breakdown: {
      authority: `${authority}/35`,
      momentum: `${momentum}/25`,
      liquidity: `${liquidity}/25`,
      freshness: `${freshness}/15`,
    },
    engine: "js",
  };
}

export function rankCrypto(coin) {
  if (!coin || typeof coin !== "object") return null;
  if (isWasmReady()) {
    const batch = processCryptoWasm([coin]);
    if (batch && Array.isArray(batch.coins) && batch.coins.length > 0) {
      return formatWasmCryptoRank(batch.coins[0].rank_result);
    }
  }
  return rankCryptoJs(coin);
}

/**
 * Batch-rank a crypto array using a single WASM call (or JS fallback).
 * Returns Map<coinId, RankResult | null>.
 */
export function rankCryptoBatch(coins) {
  const out = new Map();
  if (!Array.isArray(coins) || !coins.length) return out;
  if (isWasmReady()) {
    const batch = processCryptoWasm(coins);
    if (batch && Array.isArray(batch.coins)) {
      for (const item of batch.coins) {
        out.set(item.id, formatWasmCryptoRank(item.rank_result));
      }
      return out;
    }
  }
  for (const c of coins) {
    out.set(c?.id, rankCryptoJs(c));
  }
  return out;
}

export function rankFeed(adapter, healthRow, signalCount) {
  const status = healthRow?.status || (signalCount > 0 ? "snapshot" : "error");
  const statusPts = status === "ok" ? 38 : status === "snapshot" ? 26 : 6;
  const lat = Number(healthRow?.latencyMs);
  const latPts = Number.isFinite(lat) && lat > 0 ? clamp(24 - lat / 120, 6, 24) : 14;
  const yieldPts = clamp(Math.log2((signalCount || 0) + 1) * 5.2, 0, 23);
  const deliveryPts = adapter?.delivery === "browser_direct" ? 14 : 9;
  const score = clamp(statusPts + latPts + yieldPts + deliveryPts, 8, 99);
  return {
    score,
    ...tierOf(score),
    breakdown: {
      status: `${statusPts}/38`,
      latency: `${latPts}/24`,
      yield: `${yieldPts}/23`,
      delivery: `${deliveryPts}/14`,
    },
  };
}

export function rankDataset(ds) {
  const recs = Number(ds?.estimated_records) || 0;
  const scalePts = recs > 0 ? clamp(Math.log10(recs) * 4.2, 10, 38) : 16;
  const cadencePts = /15|min|hour|live|real/i.test(ds?.cadence || "") ? 28 : /day|daily/i.test(ds?.cadence || "") ? 22 : 15;
  const hintPts = ds?.agent_query_hint ? 20 : 8;
  const urlPts = ds?.url ? 12 : 4;
  const score = clamp(scalePts + cadencePts + hintPts + urlPts, 30, 99);
  return { score, ...tierOf(score) };
}

export function matchesTierFilter(score, tierFilter) {
  if (!tierFilter || tierFilter === "all") return true;
  if (tierFilter === "S") return score >= 85;
  if (tierFilter === "A+") return score >= 70;
  if (tierFilter === "B+") return score >= 50;
  return true;
}

export function renderRankBadge(rankObj) {
  const span = document.createElement("span");
  const r = rankObj || { score: 50, tier: "B", cls: "tier-b", label: "Notable" };
  span.className = `v3-rank-badge ${r.cls}`;
  span.title = `Signal Rank ${r.score}/100 (${r.tier}-Tier · ${r.label})`;
  span.textContent = `${r.tier} ${r.score}`;
  return span;
}

export function renderRankingBar({
  count = 0,
  total = 0,
  tier = "all",
  onTier,
  sort = "rank",
  sortOptions = [
    ["rank", "Rank (Highest)"],
    ["newest", "Newest"],
  ],
  onSort,
  extra = [],
}) {
  const bar = document.createElement("div");
  bar.className = "v3-rank-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Data ranking and filters");

  const left = document.createElement("div");
  left.className = "v3-rank-tiers";
  const label = document.createElement("span");
  label.className = "v3-rank-label";
  label.textContent = "Rank";
  left.append(label);

  for (const [id, text] of [
    ["all", "All tiers"],
    ["S", "S-Tier (85+)"],
    ["A+", "A+ (70+)"],
    ["B+", "B+ (50+)"],
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = tier === id ? "chip on" : "chip";
    btn.textContent = text;
    btn.addEventListener("click", () => {
      const t0 = performance.now();
      onTier?.(id);
      requestAnimationFrame(() => triggerRecalc({ label: `Tier · ${text}`, durationMs: performance.now() - t0, settleSelector: "article.card, article.health, .v3-coin-row, .v2-bulk-row" }));
    });
    left.append(btn);
  }

  const right = document.createElement("div");
  right.className = "v3-rank-right";

  const recalcSlot = document.createElement("span");
  recalcSlot.className = "lm-recalc-readout";
  recalcSlot.setAttribute("aria-live", "polite");
  right.append(recalcSlot);

  if (total > 0) {
    const stat = document.createElement("span");
    stat.className = "v3-rank-count";
    stat.setAttribute("data-lm-key", "rank-bar-count");
    stat.textContent = count === total
      ? `${total.toLocaleString("en-US")} ranked`
      : `${count.toLocaleString("en-US")} / ${total.toLocaleString("en-US")}`;
    right.append(stat);
  }

  if (sortOptions?.length && onSort) {
    const sel = document.createElement("select");
    sel.className = "v3-rank-select";
    sel.setAttribute("aria-label", "Sort by");
    for (const [val, txt] of sortOptions) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = txt;
      if (val === sort) opt.selected = true;
      sel.append(opt);
    }
    sel.addEventListener("change", () => {
      const t0 = performance.now();
      const chosen = sel.options[sel.selectedIndex]?.textContent || sel.value;
      onSort(sel.value);
      requestAnimationFrame(() => triggerRecalc({ label: `Sorted · ${chosen.replace(/^Sort:\s*/i, "")}`, durationMs: performance.now() - t0, settleSelector: "article.card, article.health, .v3-coin-row, .v2-bulk-row" }));
    });
    right.append(sel);
  }

  for (const node of extra) {
    if (node) right.append(node);
  }

  bar.append(left, right);
  return bar;
}
