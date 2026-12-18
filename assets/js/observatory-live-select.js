// Pure deterministic selectors for Observatory live-decayed Geopolitics surfacing
// and Market-Backed Articles (Polymarket + Kalshi).
// Zero DOM dependencies; accepts explicit nowMs for deterministic decay testing.

import { classifyContentDesk, rankSignal } from "./ranking.js";
import { matchMarketsForSignal } from "./prediction-markets.js";
import { parseTimestampMs } from "./signal-hygiene.js";

const GDELT_GENERIC_ACTOR_RE =
  /^(actor|media|university|chamber|government|police|citizen|official|employee|student|civilian|lawyer|business|company|men|women|people|group|minister|spokesman|organization|organisation)$/i;

const NON_ARTICLE_SOURCE_RE =
  /^(gdelt_events_15m|apple_|itunes_|music_|top_songs|coingecko_|coinlore_|coinpaprika_|binance_|kraken_|bitstamp_|coinbase_|okx_|deribit_|defillama_|mempool_|frankfurter|ecb_|treasury_|usgs_|quake_|nws_|noaa_|gdacs_|eonet_|swpc_|nvd_|cve_|euvd_|cisa_kev|epss_|npm_|pypi_|peeringdb|gleif_|wikimedia_|wiki_|restcountries|countries_|worldbank_|sunrise_|openmeteo_|gemini_|bitfinex_|bybit_|celestrak|usaspending|opensky|adsb|n2yo)/i;

const ARTICLE_SOURCE_RE =
  /(news_|rss|bbc|nyt|guardian|npr|dw_|wapo|skynews|politico|un_news|un_press|cnbc|marketwatch|wired|techcrunch|fastcompany|reuters|aljazeera|france24|hn_|hackernews|mastodon|reddit|lemmy|arxiv|nature|phys_org|ieee|krebs|bleeping|securityweek|therecord|darkreading|schneier|fedreg|congress|whitehouse|federalreserve|sec_current|who_)/i;

function normalizeTitleKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 90);
}

function normalizeUrlKey(url) {
  const raw = String(url || "").trim();
  if (!/^https?:\/\//i.test(raw)) return "";
  try {
    const u = new URL(raw);
    u.hash = "";
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    const path = u.pathname.replace(/\/+$/, "");
    return `${host}${path}`;
  } catch {
    return raw.toLowerCase();
  }
}

export function isNoisyGdeltHeadline(signal) {
  if (!signal || signal.sourceId !== "gdelt_events_15m") return false;
  const title = String(signal.title || "");
  if (/^actor\s*[↔⇄]/i.test(title)) return true;
  const parts = title.split(/\s*[↔⇄]\s*/);
  if (parts.length < 2) return false;
  const left = parts[0].trim();
  const right = parts[1].trim().split(/\s+/)[0] || "";
  return GDELT_GENERIC_ACTOR_RE.test(left) && GDELT_GENERIC_ACTOR_RE.test(right);
}

/**
 * Returns true if a signal represents a readable article / story rather than
 * a bare ticker, exchange pair, music chart entry, CVE record, or raw GDELT pair.
 */
export function isReadableArticleSignal(signal) {
  if (!signal || typeof signal !== "object") return false;
  const title = String(signal.title || "").trim();
  if (title.length < 24) return false;
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length < 4) return false;
  const srcId = String(signal.sourceId || "").trim();
  if (NON_ARTICLE_SOURCE_RE.test(srcId)) return false;
  if (/[↔⇄]/.test(title)) return false;
  if (/^CVE-\d{4}-\d+/i.test(title)) return false;
  if (ARTICLE_SOURCE_RE.test(srcId)) return true;
  const kind = String(signal.kind || "").toLowerCase();
  if (/article|story|news|post|report|link|paper|preprint|brief|headline/.test(kind)) return true;
  // Allow readable general web/editorial signals with valid http URLs
  return /^https?:\/\//i.test(String(signal.url || "")) && words.length >= 5;
}

/**
 * Selects live Geopolitics, News & Narratives items for Observatory,
 * merging multi-outlet clusters with live geopolitical/world-news signals,
 * ranking EVERY candidate by live decayed Signal Rank against `nowMs`.
 *
 * As older clusters/articles age, their freshness decays naturally and fresher
 * higher-signal geopolitical items automatically rotate to the top.
 */
export function selectLiveGeopoliticsItems({
  signals = [],
  clusters = [],
  nowMs = Date.now(),
  limit = 6,
} = {}) {
  const candidates = [];

  const signalById = new Map();
  const signalByUrl = new Map();
  for (const s of Array.isArray(signals) ? signals : []) {
    if (s?.id) signalById.set(s.id, s);
    const uk = normalizeUrlKey(s?.url);
    if (uk && !signalByUrl.has(uk)) signalByUrl.set(uk, s);
  }

  // Always resolve the newest (max) valid non-future timestamp among a cluster's genuine member signals
  const resolveClusterTimestamp = (c) => {
    let bestMs = -1;
    const consider = (ts) => {
      const ms = parseTimestampMs(ts);
      if (ms !== null && ms <= nowMs + 60_000 && ms > bestMs) bestMs = ms;
    };
    consider(c.timestamp);
    consider(c.ts);
    if (c.signalId && signalById.has(c.signalId)) consider(signalById.get(c.signalId).timestamp);
    const uk = normalizeUrlKey(c.url);
    if (uk && signalByUrl.has(uk)) consider(signalByUrl.get(uk).timestamp);
    if (Array.isArray(c.memberIds)) {
      for (const id of c.memberIds) {
        if (signalById.has(id)) consider(signalById.get(id).timestamp);
      }
    }
    if (Array.isArray(c.members)) {
      for (const m of c.members) consider(m?.timestamp || m?.ts);
    }
    return bestMs > 0 ? { tsMs: bestMs, iso: new Date(bestMs).toISOString() } : { tsMs: 0, iso: c.timestamp || c.ts || null };
  };

  // 1. Multi-outlet narrative clusters (with real newest member timestamp)
  for (const c of Array.isArray(clusters) ? clusters : []) {
    if (!c || !c.label) continue;
    const { tsMs, iso: resolvedIso } = resolveClusterTimestamp(c);
    const pseudoSignal = {
      id: c.signalId || `cluster:${c.token || c.label}`,
      title: c.label,
      sourceId: c.sourceId || "news_cluster",
      source: (c.sources && c.sources[0]) || "Cross-source cluster",
      delivery: c.delivery || "browser_direct",
      kind: "cluster",
      url: c.url || "",
      summary: c.summary || `Repeated across ${c.count || 2} independent outlets (${(c.sources || []).join(", ")}).`,
      timestamp: resolvedIso,
      score: Math.min(1, 0.35 + Math.min(10, Number(c.count) || 2) * 0.065),
      metrics: { outlets: Number(c.count) || 2 },
    };
    const rank = rankSignal(pseudoSignal, nowMs);
    candidates.push({
      id: pseudoSignal.id,
      title: c.label,
      url: c.url || "",
      source: (c.sources && c.sources[0]) || "Cross-source",
      sourceId: pseudoSignal.sourceId,
      timestamp: resolvedIso,
      tsMs,
      isCluster: true,
      count: Number(c.count) || 2,
      sources: Array.isArray(c.sources) ? c.sources : [],
      channel: c.channel || "Narratives",
      books: c.books || "—",
      summary: pseudoSignal.summary,
      rank,
      cluster: c,
      signal: null,
    });
  }

  // 2. Live geopolitical / world-news articles from state.signals
  for (const sig of Array.isArray(signals) ? signals : []) {
    if (!sig || !sig.title) continue;
    if (isNoisyGdeltHeadline(sig)) continue;
    const desk = classifyContentDesk(sig);
    const isGeoArticle =
      desk === "geopolitics" ||
      (desk === "culture" &&
        ARTICLE_SOURCE_RE.test(String(sig.sourceId || "")) &&
        /world|politic|congress|un_|bbc|nyt|guardian|npr|dw_|wapo|skynews/i.test(String(sig.sourceId || "")));
    if (!isGeoArticle) continue;
    // Keep Geopolitics, News & Narratives focused on readable articles/stories (never earth/streamflow/sunrise telemetry)
    if (!isReadableArticleSignal(sig)) continue;

    const tsMs = parseTimestampMs(sig.timestamp);
    const rank = rankSignal(sig, nowMs);
    candidates.push({
      id: sig.id || `sig:${sig.url || sig.title}`,
      title: sig.title,
      url: sig.url || "",
      source: sig.source || sig.sourceId || "Live feed",
      sourceId: sig.sourceId || "",
      timestamp: sig.timestamp || null,
      tsMs: tsMs ?? 0,
      isCluster: false,
      count: 1,
      sources: sig.source ? [sig.source] : [],
      channel: sig.category || "Geopolitics",
      books: "—",
      summary: sig.summary || sig.soundByte || "",
      rank,
      cluster: null,
      signal: sig,
    });
  }

  // Sort strictly by live decayed Signal Rank desc, then newest timestamp desc, then corroboration count desc
  candidates.sort(
    (a, b) =>
      b.rank.score - a.rank.score ||
      b.tsMs - a.tsMs ||
      (b.isCluster ? 1 : 0) - (a.isCluster ? 1 : 0) ||
      b.count - a.count ||
      String(a.title).localeCompare(String(b.title)),
  );

  // Deduplicate by URL and normalized title so a cluster + its lead article never show twice
  const out = [];
  const seenUrl = new Set();
  const seenTitle = new Set();
  for (const item of candidates) {
    const uKey = normalizeUrlKey(item.url);
    const tKey = normalizeTitleKey(item.title);
    if (uKey && seenUrl.has(uKey)) continue;
    if (tKey && seenTitle.has(tKey)) continue;
    if (uKey) seenUrl.add(uKey);
    if (tKey) seenTitle.add(tKey);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Selects articles/signals that have genuine Polymarket and/or Kalshi market matches,
 * sorted strictly by live decayed Signal Rank against `nowMs`.
 */
export function selectMarketBackedArticles({
  signals = [],
  marketIndex = null,
  getMatch = null,
  nowMs = Date.now(),
  limit = 6,
  articlesOnly = true,
  maxPerMarket = 2,
} = {}) {
  if (!Array.isArray(signals) || !signals.length) return [];
  if (!marketIndex && typeof getMatch !== "function") return [];

  const lookup = (sig) => {
    if (typeof getMatch === "function") return getMatch(sig);
    return matchMarketsForSignal(sig, marketIndex);
  };

  const candidates = [];
  for (const sig of signals) {
    if (!sig || !sig.title) continue;
    if (articlesOnly && !isReadableArticleSignal(sig)) continue;
    const match = lookup(sig);
    if (!match || !Array.isArray(match.matches) || match.matches.length === 0) continue;
    const rank = rankSignal(sig, nowMs);
    const tsMs = parseTimestampMs(sig.timestamp) ?? 0;
    const topMatch = match.matches[0];
    const dualVenue = Array.isArray(match.venuesMatched) && match.venuesMatched.length >= 2 ? 1 : 0;
    candidates.push({
      signal: sig,
      match,
      rank,
      tsMs,
      dualVenue,
      topCorrelation: Number(topMatch?.correlationScore) || 0,
      primaryMarketKey: String(topMatch?.market?.id || topMatch?.market?.question || "").toLowerCase(),
      desk: classifyContentDesk(sig),
    });
  }

  candidates.sort(
    (a, b) =>
      b.rank.score - a.rank.score ||
      b.dualVenue - a.dualVenue ||
      b.topCorrelation - a.topCorrelation ||
      b.tsMs - a.tsMs ||
      String(a.signal.title).localeCompare(String(b.signal.title)),
  );

  const out = [];
  const seenUrl = new Set();
  const seenTitle = new Set();
  const marketCounts = new Map();

  for (const item of candidates) {
    const uKey = normalizeUrlKey(item.signal.url);
    const tKey = normalizeTitleKey(item.signal.title);
    if (uKey && seenUrl.has(uKey)) continue;
    if (tKey && seenTitle.has(tKey)) continue;
    if (maxPerMarket > 0 && item.primaryMarketKey) {
      const c = marketCounts.get(item.primaryMarketKey) || 0;
      if (c >= maxPerMarket) continue;
      marketCounts.set(item.primaryMarketKey, c + 1);
    }
    if (uKey) seenUrl.add(uKey);
    if (tKey) seenTitle.add(tKey);
    out.push(item);
    if (out.length >= limit) break;
  }

  return out;
}

/**
 * Counts how many signals in the given list have at least one matched prediction market.
 */
export function countMarketBackedSignals(signals = [], { marketIndex = null, getMatch = null } = {}) {
  if (!Array.isArray(signals) || !signals.length) return 0;
  if (!marketIndex && typeof getMatch !== "function") return 0;
  const lookup = (sig) => (typeof getMatch === "function" ? getMatch(sig) : matchMarketsForSignal(sig, marketIndex));
  let count = 0;
  for (const sig of signals) {
    const m = lookup(sig);
    if (m && Array.isArray(m.matches) && m.matches.length > 0) count += 1;
  }
  return count;
}
