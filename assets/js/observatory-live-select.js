// Pure deterministic selectors for Observatory live-decayed Geopolitics surfacing
// and Market-Backed Articles (Polymarket + Kalshi).
// Zero DOM dependencies; accepts explicit nowMs for deterministic decay testing.

import { classifyContentDesk, rankSignal } from "./ranking.js";
import { matchMarketsForSignal } from "./prediction-markets.js";
import {
  isAllowedFutureCountdown,
  MAX_FUTURE_CLOCK_SKEW_MS,
  parseTimestampMs,
} from "./signal-hygiene.js";

function extractFreshnessPoints(rank) {
  const raw = String(rank?.breakdown?.freshness ?? "");
  const m = /^(\d+)/.exec(raw);
  return m ? Number(m[1]) : 0;
}

function effectiveSortTs(ts, nowMs, sourceId = "") {
  const ms = parseTimestampMs(ts);
  if (ms === null) return 0;
  if (ms > nowMs + MAX_FUTURE_CLOCK_SKEW_MS && !isAllowedFutureCountdown({ sourceId, timestamp: ts }, nowMs)) {
    return 0;
  }
  return ms;
}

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

  // Resolve the freshest high-signal non-future member of a cluster so stale/0-freshness
  // leads never stay pinned when fresher related articles exist in the same cluster.
  const resolveClusterLead = (c) => {
    const memberSignals = [];
    const seenMemberIds = new Set();
    const pushMember = (sig) => {
      if (!sig || typeof sig !== "object") return;
      const key = sig.id || sig.url || sig.title;
      if (key && seenMemberIds.has(key)) return;
      if (key) seenMemberIds.add(key);
      memberSignals.push(sig);
    };
    if (c.signalId && signalById.has(c.signalId)) pushMember(signalById.get(c.signalId));
    const uk = normalizeUrlKey(c.url);
    if (uk && signalByUrl.has(uk)) pushMember(signalByUrl.get(uk));
    if (Array.isArray(c.memberIds)) {
      for (const id of c.memberIds) {
        if (signalById.has(id)) pushMember(signalById.get(id));
      }
    }
    if (Array.isArray(c.members)) {
      for (const m of c.members) pushMember(m);
    }

    let bestLead = null;
    let bestLeadFreshness = -1;
    let bestLeadTs = -1;
    let bestLeadScore = -1;

    for (const m of memberSignals) {
      const mTs = effectiveSortTs(m.timestamp || m.ts, nowMs, m.sourceId || "");
      const mRank = rankSignal(m, nowMs);
      const mFresh = extractFreshnessPoints(mRank);
      const better =
        (mFresh > 0 && bestLeadFreshness <= 0) ||
        (mFresh > 0 === (bestLeadFreshness > 0) &&
          (mTs > bestLeadTs || (mTs === bestLeadTs && mRank.score > bestLeadScore)));
      if (better) {
        bestLead = m;
        bestLeadFreshness = mFresh;
        bestLeadTs = mTs;
        bestLeadScore = mRank.score;
      }
    }

    let bestMs = bestLeadTs;
    for (const rawTs of [c.timestamp, c.ts]) {
      const ms = effectiveSortTs(rawTs, nowMs, c.sourceId || "");
      if (ms > bestMs) bestMs = ms;
    }

    const iso = bestMs > 0 ? new Date(bestMs).toISOString() : null;
    return { tsMs: Math.max(0, bestMs), iso, lead: bestLead };
  };

  // 1. Multi-outlet narrative clusters (surfacing the freshest related member as lead)
  for (const c of Array.isArray(clusters) ? clusters : []) {
    if (!c || !c.label) continue;
    const { tsMs, iso: resolvedIso, lead } = resolveClusterLead(c);
    const leadTitle = lead?.title || c.label;
    const leadUrl = lead?.url || c.url || "";
    const leadSourceId = lead?.sourceId || c.sourceId || "news_cluster";
    const leadSource = lead?.source || (c.sources && c.sources[0]) || "Cross-source cluster";
    const leadSummary =
      lead?.summary || c.summary || `Repeated across ${c.count || 2} independent outlets (${(c.sources || []).join(", ")}).`;
    const pseudoSignal = {
      id: lead?.id || c.signalId || `cluster:${c.token || leadTitle}`,
      title: leadTitle,
      sourceId: leadSourceId,
      source: leadSource,
      delivery: lead?.delivery || c.delivery || "browser_direct",
      kind: "cluster",
      url: leadUrl,
      summary: leadSummary,
      timestamp: resolvedIso,
      score: Math.min(1, 0.35 + Math.min(10, Number(c.count) || 2) * 0.065),
      metrics: { outlets: Number(c.count) || 2 },
    };
    const rank = rankSignal(pseudoSignal, nowMs);
    candidates.push({
      id: pseudoSignal.id,
      title: leadTitle,
      url: leadUrl,
      source: leadSource,
      sourceId: leadSourceId,
      timestamp: resolvedIso,
      tsMs,
      freshness: extractFreshnessPoints(rank),
      isCluster: true,
      count: Number(c.count) || 2,
      sources: Array.isArray(c.sources) ? c.sources : [],
      channel: c.channel || "Narratives",
      books: c.books || "—",
      summary: leadSummary,
      rank,
      cluster: c,
      signal: lead || null,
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

    const tsMs = effectiveSortTs(sig.timestamp, nowMs, sig.sourceId || "");
    const rank = rankSignal(sig, nowMs);
    candidates.push({
      id: sig.id || `sig:${sig.url || sig.title}`,
      title: sig.title,
      url: sig.url || "",
      source: sig.source || sig.sourceId || "Live feed",
      sourceId: sig.sourceId || "",
      timestamp: sig.timestamp || null,
      tsMs,
      freshness: extractFreshnessPoints(rank),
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
      (b.freshness > 0 ? 1 : 0) - (a.freshness > 0 ? 1 : 0) ||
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
    const tsMs = effectiveSortTs(sig.timestamp, nowMs, sig.sourceId || "");
    const freshness = extractFreshnessPoints(rank);
    const topMatch = match.matches[0];
    const dualVenue = Array.isArray(match.venuesMatched) && match.venuesMatched.length >= 2 ? 1 : 0;
    candidates.push({
      signal: sig,
      match,
      rank,
      tsMs,
      freshness,
      dualVenue,
      topCorrelation: Number(topMatch?.correlationScore) || 0,
      primaryMarketKey: String(topMatch?.market?.id || topMatch?.market?.question || "").toLowerCase(),
      desk: classifyContentDesk(sig),
    });
  }

  candidates.sort(
    (a, b) =>
      (b.freshness > 0 ? 1 : 0) - (a.freshness > 0 ? 1 : 0) ||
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
