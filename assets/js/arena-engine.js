/**
 * Mushroom Attention Battle Royale — Deterministic Evidence-Backed PvP Conquest Engine (v2)
 *
 * Pure ES module, zero external dependencies, 100% deterministic (no Math.random()),
 * compatible with both browser ES modules and Node.js.
 *
 * Core guarantees:
 * 1. Story-First Contender Curation: filters out bare ticker/price scraps (e.g. "TRUMP -8.5%",
 *    "BANK +10.2%", "BTC $98,400", single-word exchange stubs, raw telemetry) so real stories,
 *    narrative clusters, advisories, and market-backed articles battle cleanly.
 * 2. Evidence-Backed Leveling Beyond 100 PWR: base ranking (0-100) + verified evidence bonuses
 *    (cross-source corroboration, Polymarket/Kalshi single & dual-venue backing + divergence,
 *    outlier sigma / recency surge, cross-desk convergence) push elite contenders to 100-220+ PWR
 *    across Levels 1..6 (Signal -> Surge -> Flashpoint -> Dominant -> Apex -> Singularity).
 * 3. Deterministic Conquest & Territory % Absorption: each round resolves a close-power duel,
 *    absorbs the defeated rival's territory % (always normalized to 100.0% across active survivors),
 *    shrinks the Attention Zone radius (1.0 -> 0.28), and logs human-readable evidence reasons.
 * 4. 1-Minute Reinforcement Waves (injectWave): wired for Mushroom's "mushroom:signals-updated"
 *    pulse — curates incoming signals, deduplicates against active & eliminated contenders,
 *    reinforces matching active stories, and drops fresh stories into open arena slots.
 * 5. 100% Drop-In Backwards Compatibility: exports createArenaSession and levelMetaForPower
 *    alongside the upgraded buildContenders, createArenaState, stepArenaRound,
 *    rankArenaStandings, injectWave, and canInjectWave.
 */

export const ARENA_DESKS = Object.freeze([
  { id: "markets",       label: "Markets & Crypto",     short: "Markets" },
  { id: "geopolitics",   label: "Geopolitics & News",   short: "Geopolitics" },
  { id: "earth",         label: "Earth & Hazards",      short: "Earth" },
  { id: "cyber",         label: "Cyber & Tech",         short: "Cyber & Tech" },
  { id: "culture",       label: "Culture & Attention",  short: "Culture" },
  { id: "opportunities", label: "Jobs & Opportunities", short: "Opportunities" },
]);

const DESK_SHORT_LABEL = new Map(ARENA_DESKS.map((d) => [d.id, d.short]));

const STOP_WORDS = new Set([
  "about", "after", "again", "against", "among", "before", "being", "between", "could",
  "first", "found", "great", "hours", "index", "latest", "market", "markets", "might",
  "more", "most", "news", "other", "over", "price", "prices", "report", "reports",
  "says", "said", "since", "still", "their", "there", "these", "thing", "think", "those",
  "three", "through", "today", "under", "update", "using", "watch", "week", "where",
  "which", "while", "world", "would", "years", "crypto", "global", "signal", "alert",
  "breaking", "live", "with", "from", "that", "this", "have", "will", "into", "your",
  "what", "when", "than", "then", "them", "they", "been", "were", "also", "just",
  "united", "states", "york", "city", "media", "analysis", "study", "review", "system",
  "based", "during", "within", "across", "amid", "deal", "bill", "plan", "back", "make",
  "made", "take", "took", "high", "most", "many", "much", "very", "well", "good", "next",
]);

const NOISY_PREFIX_RE = /^(?:(?:\[(?:update|breaking|live|alert|exclusive|watch|developing|urgent)\]|\((?:update|breaking|live|video|watch|exclusive)\)|(?:breaking|live|watch|exclusive|just in|developing|alert|urgent)\s*[:|\-–—])\s*)+/i;

const TICKER_PCT_RE = /^\$?[A-Z0-9._/-]{1,14}\s*[+-]\d+(?:\.\d+)?%$/;
const TICKER_PRICE_RE = /^\$?[A-Z0-9._/-]{1,14}\s*[:@\-–]?\s*\$?\d[\d,]*(?:\.\d+)?(?:\s*(?:USD|USDT|USDC|EUR|GBP|BTC|ETH|SOL))?$/i;
const PAIR_ONLY_RE = /^[A-Z0-9]{2,10}(?:[-/][A-Z0-9]{2,10})?$/;
const HASHTAG_ONLY_RE = /^#\S+(?:\s+#\S+)*$/;
const TOKEN_TRENDING_RE = /^[A-Za-z0-9._$-]{2,20}\s+trending$/i;
const GDELT_MACHINE_ACTOR_RE = /(?:↔|^[A-Z]{3,}(?:\s+[A-Z]{2,})*\s+(?:fought|coerced|yielded|expressed|appealed|consulted|engaged|threatened|protested|demanded|assaulted|arrested|accused)\b)/;

const TELEMETRY_SOURCE_RE = /(?:binance.*ticker|okx_spot|coinlore_ticker|coingecko_markets|coingecko_trending|kraken_ticker|coinbase_ticker|bitstamp_ticker|deribit_ticker|mastodon_trending_tags|peeringdb_ix|reactome_human|string_tp53|gbif_species|inat_mushrooms|inat_observations|worldbank_indicators|cdc_socrata_catalog|stackoverflow)/i;

const HIGH_AUTHORITY_RE = /^(?:usgs|quake_emsc|cisa|nws|noaa|ecb|treasury|sec|fedreg|gdelt|arxiv|nature|bbc|reuters|ap_|nyt|ft_|bloomberg|wsj|economist|nvd|euvd|swpc|nasa|gdacs|eonet|hn_)/i;

// ---------------------------------------------------------------------------
// Deterministic Utilities (Zero Math.random)
// ---------------------------------------------------------------------------

export function stableHash(input) {
  const str = String(input || "");
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function clamp(val, lo, hi) {
  if (!Number.isFinite(val)) return lo;
  return Math.max(lo, Math.min(hi, val));
}

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function extractTokens(text) {
  const words = String(text || "").toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  const out = new Set();
  for (const w of words) {
    if (w.length < 3) continue;
    if (/^\d+$/.test(w)) continue;
    if (!STOP_WORDS.has(w)) out.add(w);
  }
  return out;
}

function tokenJaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared += 1;
  }
  const union = setA.size + setB.size - shared;
  return union > 0 ? shared / union : 0;
}

function sharedTokenCount(setA, setB) {
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared += 1;
  }
  return shared;
}

function normalizeTitleKey(title) {
  return String(title || "")
    .replace(NOISY_PREFIX_RE, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 80);
}

function publisherFamily(sig) {
  const srcId = String(sig?.sourceId || "").toLowerCase().trim();
  if (srcId) {
    if (/^hn_/.test(srcId)) return "hackernews";
    if (/^usgs_|^quake_/.test(srcId)) return "seismic";
    if (/^nws_|^noaa_|^swpc_/.test(srcId)) return "noaa";
    if (/^cisa_|^nvd_|^euvd_/.test(srcId)) return srcId.split("_")[0];
    return srcId.split("_")[0] || srcId;
  }
  const url = String(sig?.url || "");
  const m = url.match(/^https?:\/\/(?:www\.)?([^/]+)/i);
  if (m) return m[1].toLowerCase();
  return String(sig?.source || "live").toLowerCase().trim() || "live";
}

// ---------------------------------------------------------------------------
// Desk Classification & Story Formatting
// ---------------------------------------------------------------------------

export function classifyArenaDesk(sig) {
  if (!sig) return "geopolitics";
  const catId = String(sig.categoryId || "").toLowerCase();
  const cat = String(sig.category || sig.pillar || "").toLowerCase();
  const src = String(sig.sourceId || sig.source || "").toLowerCase();
  const kind = String(sig.kind || "").toLowerCase();
  const title = String(sig.title || "").toLowerCase();
  const combined = cat + " " + src;

  if (
    catId === "markets" ||
    /market|crypto|finance|defi|macro|treasury|coin|fx|ecb|binance|kraken|coinbase|bitstamp|deribit|polymarket|kalshi|business|bloomberg|wsj|ft_|\bfed\b|inflation|tariff/.test(combined)
  ) {
    return "markets";
  }
  if (
    /quake|seismic|tsunami|volcano|weather|nws|noaa|gdacs|eonet|disaster|hazard|swpc|nasa|storm|flood|wildfire|hurricane|asteroid/.test(kind + " " + src + " " + title)
  ) {
    return "earth";
  }
  if (
    catId === "jobs" ||
    kind === "job" ||
    /ashby|remotive|himalayas|greenhouse|lever|jobs/.test(combined)
  ) {
    return "opportunities";
  }
  if (
    catId === "tech" ||
    /kev|cve|vuln|cyber|euvd|nvd|epss|github|arxiv|biorxiv|hn_|hacker news|tech|\bai\b|openai|anthropic|mistral|nvidia|semiconductor/.test(cat + " " + src + " " + kind + " " + title)
  ) {
    return "cyber";
  }
  if (
    /bbc_world|reuters|ap_|guardian|nyt_front|aljazeera|foreign|diplom|geopolit|gdelt|senate|congress|white house|gaza|ukraine|nato|sanction|treaty|election/.test(combined + " " + title)
  ) {
    return "geopolitics";
  }
  if (
    catId === "trending" ||
    /wiki|trend|mastodon|lemmy|reddit|culture|attention|music|film|sport/.test(combined)
  ) {
    return "culture";
  }
  return "geopolitics";
}

export function formatShortTitle(title, maxLen = 42) {
  const clean = String(title || "")
    .replace(NOISY_PREFIX_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "Untitled Signal";
  if (clean.length <= maxLen) return clean;

  const limit = Math.max(16, maxLen - 1);
  const slice = clean.slice(0, limit);
  const lastSpace = slice.lastIndexOf(" ");
  let cut = lastSpace >= Math.floor(limit * 0.55) ? slice.slice(0, lastSpace) : slice;
  cut = cut.replace(/[,;:\-–—|(\[\s]+$/, "").trim();
  return cut ? cut + "…" : slice.trim() + "…";
}

// ---------------------------------------------------------------------------
// Story-First Contender Curation (Filter Out Ticker & Telemetry Scraps)
// ---------------------------------------------------------------------------

export function isTickerOrTelemetryScrap(sig) {
  if (!sig || typeof sig !== "object") {
    return { rejected: true, reason: "invalid_signal" };
  }
  const rawTitle = String(sig.title || "").replace(/\s+/g, " ").trim();
  if (!rawTitle || rawTitle.length < 8) {
    return { rejected: true, reason: "title_too_short" };
  }

  const cleaned = rawTitle.replace(NOISY_PREFIX_RE, "").trim();
  if (!cleaned || cleaned.length < 8) {
    return { rejected: true, reason: "title_too_short" };
  }

  if (TICKER_PCT_RE.test(cleaned)) {
    return { rejected: true, reason: "ticker_pct_scrap" };
  }
  if (TICKER_PRICE_RE.test(cleaned)) {
    return { rejected: true, reason: "ticker_price_scrap" };
  }
  if (HASHTAG_ONLY_RE.test(cleaned)) {
    return { rejected: true, reason: "hashtag_stub" };
  }
  if (TOKEN_TRENDING_RE.test(cleaned)) {
    return { rejected: true, reason: "token_trending_stub" };
  }
  if (PAIR_ONLY_RE.test(cleaned)) {
    return { rejected: true, reason: "bare_ticker_symbol" };
  }
  if (GDELT_MACHINE_ACTOR_RE.test(cleaned) || String(sig.sourceId || "").toLowerCase() === "gdelt_events_15m") {
    return { rejected: true, reason: "gdelt_machine_telemetry" };
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 2) {
    return { rejected: true, reason: "single_word_stub" };
  }

  const alphaWords = words.filter((w) => /[a-zA-Z]{2,}/.test(w));
  if (alphaWords.length < 2) {
    return { rejected: true, reason: "insufficient_words" };
  }

  const srcId = String(sig.sourceId || sig.source || "").toLowerCase();
  const kind = String(sig.kind || "").toLowerCase();

  // Reject pure ticker/telemetry feeds unless they carry a real multi-word story headline
  if (TELEMETRY_SOURCE_RE.test(srcId)) {
    if (words.length < 5 || kind === "metric" || kind === "trend") {
      return { rejected: true, reason: "telemetry_source" };
    }
  }

  // Reject short metric/protocol/price labels (e.g. "Optimism Bridge", "Stellar DeFi Hub")
  if (kind === "metric" && words.length <= 3) {
    const hasStoryMarker = /\b(?:surge|crash|record|hack|breach|exploit|outage|halts?|cuts?|hikes?|warns?|launches?|approves?|sanctions?)\b/i.test(cleaned);
    if (!hasStoryMarker) {
      return { rejected: true, reason: "short_metric_label" };
    }
  }

  // Reject titles that are mostly numeric / currency telemetry (e.g. "BTC 98400 +2.1% 24h")
  const nonNumericWords = words.filter(
    (w) => !/^[$€£¥]?[+-]?\d[\d.,%kKmMbB]*$/.test(w) && !/^(?:24h|7d|1h|usd|usdt|usdc|vol|mcap)$/i.test(w),
  );
  if (nonNumericWords.length < 2) {
    return { rejected: true, reason: "numeric_telemetry" };
  }

  return { rejected: false, reason: null };
}

export function isStoryContender(sig) {
  return !isTickerOrTelemetryScrap(sig).rejected;
}

// ---------------------------------------------------------------------------
// Strict 36-Hour Freshness Cap (no post older than 36h ever enters the arena)
// ---------------------------------------------------------------------------

export const ARENA_MAX_AGE_HOURS = 36;
export const ARENA_MAX_AGE_MS = ARENA_MAX_AGE_HOURS * 60 * 60 * 1000;

/**
 * Parse a post timestamp (ISO string, YYYY-MM-DD, or finite epoch ms) to epoch ms.
 * Mirrors signal-hygiene.js parseTimestampMs. Returns null when unparseable.
 */
function parseArenaTimestampMs(ts) {
  if (ts === null || ts === undefined) return null;
  if (typeof ts === "number") return Number.isFinite(ts) && ts > 0 ? ts : null;
  if (typeof ts !== "string") return null;
  const trimmed = ts.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed + "T00:00:00Z" : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/**
 * The post's own publication timestamp. Canonical field across the repo is
 * `timestamp` (adapters normalize publishedAt / published_at into it); the
 * aliases are only consulted when `timestamp` is absent.
 */
export function arenaPostTimestampMs(sig) {
  if (!sig || typeof sig !== "object") return null;
  for (const key of ["timestamp", "publishedAt", "published_at", "ts", "date"]) {
    const v = sig[key];
    if (v === null || v === undefined || v === "") continue;
    return parseArenaTimestampMs(v);
  }
  return null;
}

/**
 * True only when the post has a valid timestamp and is at most 36h old relative
 * to nowMs (exactly 36.0h is allowed; > 36h is not). Posts with a missing or
 * unparseable timestamp cannot prove freshness and are excluded (fail closed).
 */
export function isWithinArenaMaxAge(sig, nowMs = Date.now()) {
  const tsMs = arenaPostTimestampMs(sig);
  if (tsMs === null) return false;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const ageMs = now - tsMs;
  // Reject future-dated cover/synthetic timestamps (> 5m ahead) as well as posts older than 36h
  if (ageMs < -5 * 60 * 1000) return false;
  return ageMs <= ARENA_MAX_AGE_MS;
}

function contenderWithinArenaMaxAge(c, nowMs) {
  if (!c || typeof c !== "object") return false;
  const src = c.signal && typeof c.signal === "object" ? c.signal : c;
  if (arenaPostTimestampMs(src) !== null) return isWithinArenaMaxAge(src, nowMs);
  return isWithinArenaMaxAge(c, nowMs);
}

/**
 * Retire contenders already in a live session whose posts have since aged past
 * 36h (or whose pulse-refreshed signal is stale). They are removed from the
 * session entirely so they cannot be re-promoted from the bench or respawned.
 */
export function pruneArenaStaleContenders(state, nowMs = Date.now()) {
  if (!state || !Array.isArray(state.contenders)) return [];
  const kept = [];
  const removed = [];
  for (const c of state.contenders) {
    if (contenderWithinArenaMaxAge(c, nowMs)) {
      kept.push(c);
    } else {
      removed.push(c);
      if (c && typeof c === "object") {
        c.alive = false;
        c.pulseDeparted = true;
        c.staleRetired = true;
      }
    }
  }
  if (!removed.length) return removed;
  state.contenders = kept;
  if (state._eliminatedIds) for (const c of removed) state._eliminatedIds.delete(c.id);
  normalizeTerritories(state.contenders);
  if (state.contenders.filter((c) => c.alive).length < 2) state.finished = true;
  syncChampion(state);
  return removed;
}

// ---------------------------------------------------------------------------
// Level Tiers (1..6, supporting > 100 PWR up to 220+ PWR)
// ---------------------------------------------------------------------------

export function levelMetaForPower(power) {
  const p = Math.round(Number(power) || 0);
  if (p >= 175) return { level: 6, tag: "SINGULARITY", name: "Singularity", tier: "apex" };
  if (p >= 148) return { level: 5, tag: "APEX",        name: "Apex",        tier: "apex" };
  if (p >= 124) return { level: 4, tag: "DOMINANT",    name: "Dominant",    tier: "overdrive" };
  if (p >= 104) return { level: 3, tag: "FLASHPOINT",  name: "Flashpoint",  tier: "ascended" };
  if (p >= 88)  return { level: 2, tag: "SURGE",       name: "Surge",       tier: "surging" };
  return { level: 1, tag: "SIGNAL", name: "Signal", tier: "base" };
}

// ---------------------------------------------------------------------------
// Built-In Deterministic Signal Ranking Fallback (0..100)
// ---------------------------------------------------------------------------

function computeBaseRank(sig, nowMs, rankSignalFn) {
  if (typeof rankSignalFn === "function") {
    const r = rankSignalFn(sig, nowMs);
    if (r && Number.isFinite(Number(r.score))) {
      const s = clamp(Math.round(Number(r.score)), 38, 98);
      return {
        score: s,
        tier: r.tier || (s >= 85 ? "S" : s >= 70 ? "A" : s >= 50 ? "B" : "C"),
      };
    }
  }

  if (sig?.rank && Number.isFinite(Number(sig.rank.score)) && Number(sig.rank.score) > 1) {
    const s = clamp(Math.round(Number(sig.rank.score)), 38, 98);
    return { score: s, tier: sig.rank.tier || (s >= 85 ? "S" : s >= 70 ? "A" : s >= 50 ? "B" : "C") };
  }

  let score = 52;
  const rawScore = Number(sig?.score);
  const rawBase = Number(sig?.baseScore);
  if (Number.isFinite(rawScore) && rawScore > 1 && rawScore <= 100) {
    score = rawScore;
  } else if (Number.isFinite(rawBase) && rawBase > 0 && rawBase <= 1) {
    score = 46 + rawBase * 30;
  } else if (Number.isFinite(rawScore) && rawScore > 0 && rawScore <= 1) {
    score = 46 + rawScore * 28;
  }

  const srcId = String(sig?.sourceId || sig?.source || "").toLowerCase();
  if (HIGH_AUTHORITY_RE.test(srcId)) score += 10;

  const kind = String(sig?.kind || "").toLowerCase();
  if (kind === "alert") score += 10;
  else if (kind === "event") score += 7;
  else if (kind === "article" || kind === "filing") score += 6;
  else if (kind === "release") score += 4;

  const ts = Date.parse(sig?.timestamp || 0);
  if (Number.isFinite(ts) && ts > 0) {
    const ageMin = Math.max(0, (nowMs - ts) / 60000);
    if (ageMin <= 60) score += 10;
    else if (ageMin <= 180) score += 6;
    else if (ageMin <= 720) score += 3;
  }

  const m = sig?.metrics || {};
  const mag = Number(m.magnitude ?? m.severity ?? 0);
  const goldstein = Number(m.goldstein ?? 0);
  const mentions = Number(m.mentions ?? m.articles ?? m.points ?? m.comments ?? 0);
  if (mag >= 5.5) score += 12;
  else if (mag >= 4.5) score += 6;
  if (goldstein <= -7) score += 7;
  if (mentions >= 50) score += 8;
  else if (mentions >= 10) score += 4;

  const finalScore = clamp(Math.round(score), 40, 96);
  const tier = finalScore >= 85 ? "S" : finalScore >= 70 ? "A" : finalScore >= 50 ? "B" : "C";
  return { score: finalScore, tier };
}

// ---------------------------------------------------------------------------
// Built-In Lightweight Market Index Matcher (used when markets[] passed without callback)
// ---------------------------------------------------------------------------

function buildLightweightMarketIndex(rawMarkets) {
  if (!Array.isArray(rawMarkets) || !rawMarkets.length) return null;
  const entries = [];
  const tokenToIndices = new Map();

  for (let i = 0; i < rawMarkets.length; i++) {
    const m = rawMarkets[i];
    if (!m) continue;
    const text = [m.question, m.eventTitle, m.title, ...(Array.isArray(m.tags) ? m.tags : [])]
      .filter(Boolean)
      .join(" ");
    const tokens = extractTokens(text);
    if (!tokens.size) continue;
    const venue = String(m.venue || (String(m.url || "").includes("kalshi") ? "kalshi" : "polymarket")).toLowerCase();
    const entry = {
      venue,
      id: m.id || m.ticker || String(i),
      question: m.question || m.title || m.eventTitle || "",
      eventTitle: m.eventTitle || "",
      yesProb: Number.isFinite(Number(m.yesProb)) ? Number(m.yesProb) : null,
      change24h: Number.isFinite(Number(m.change24h)) ? Number(m.change24h) : null,
      volume24h: Number(m.volume24h || 0),
      url: m.url || "",
      tokens,
    };
    const idx = entries.length;
    entries.push(entry);
    for (const tk of tokens) {
      let arr = tokenToIndices.get(tk);
      if (!arr) {
        arr = [];
        tokenToIndices.set(tk, arr);
      }
      arr.push(idx);
    }
  }
  return { entries, tokenToIndices };
}

function matchSignalWithLightIndex(sig, lightIndex) {
  if (!lightIndex || !lightIndex.entries.length) return null;
  const sigTokens = extractTokens((sig.title || "") + " " + (sig.summary || ""));
  if (sigTokens.size < 2) return null;

  const counts = new Map();
  for (const tk of sigTokens) {
    const list = lightIndex.tokenToIndices.get(tk);
    if (!list || list.length > 160) continue;
    for (const idx of list) {
      counts.set(idx, (counts.get(idx) || 0) + 1);
    }
  }

  const hits = [];
  const titleTokens = extractTokens(sig.title || "");
  for (const [idx, overlap] of counts.entries()) {
    if (overlap < 2) continue;
    const m = lightIndex.entries[idx];
    const titleOverlap = sharedTokenCount(titleTokens, m.tokens);
    if (titleOverlap < 2) continue;
    const jac = tokenJaccard(titleTokens, m.tokens);
    if (titleOverlap === 2 && jac < 0.16) continue;
    const corr = clamp(Math.round(46 + titleOverlap * 12 + jac * 35), 52, 96);
    hits.push({
      venue: m.venue,
      id: m.id,
      question: m.question,
      eventTitle: m.eventTitle,
      yesProb: m.yesProb,
      change24h: m.change24h,
      volume24h: m.volume24h,
      url: m.url,
      correlationScore: corr,
    });
  }

  if (!hits.length) return null;
  hits.sort(
    (a, b) =>
      b.correlationScore - a.correlationScore ||
      b.volume24h - a.volume24h ||
      String(a.id).localeCompare(String(b.id)),
  );

  const topPoly = hits.find((h) => h.venue === "polymarket") || null;
  const topKalshi = hits.find((h) => h.venue === "kalshi") || null;
  const matches = [topPoly, topKalshi].filter(Boolean);
  if (!matches.length) return null;

  const venuesMatched = matches.map((m) => m.venue);
  let crossVenue = null;
  if (topPoly && topKalshi && topPoly.yesProb != null && topKalshi.yesProb != null) {
    const spreadPts = Math.round(Math.abs(topPoly.yesProb - topKalshi.yesProb) * 100);
    crossVenue = { comparable: true, spreadPts };
  }

  return {
    signalId: sig.id || null,
    venuesMatched,
    topScore: matches[0].correlationScore,
    matches,
    polymarket: topPoly,
    kalshi: topKalshi,
    crossVenue,
  };
}

// ---------------------------------------------------------------------------
// Evidence Computation (Cross-Source, Prediction Markets, Outliers, Cross-Desk)
// ---------------------------------------------------------------------------

function formatMarketChipAndSummary(pmMatch) {
  if (!pmMatch || !Array.isArray(pmMatch.matches) || !pmMatch.matches.length) {
    return { chips: [], summary: null };
  }
  const venues = pmMatch.venuesMatched || [...new Set(pmMatch.matches.map((m) => m.venue).filter(Boolean))];
  const topPoly = pmMatch.polymarket || pmMatch.matches.find((m) => m.venue === "polymarket") || null;
  const topKalshi = pmMatch.kalshi || pmMatch.matches.find((m) => m.venue === "kalshi") || null;
  const primary = pmMatch.matches[0];
  const chips = [];
  const parts = [];

  if (venues.length >= 2) {
    chips.push("Poly+Kalshi");
  }
  if (topPoly && Number.isFinite(Number(topPoly.yesProb))) {
    const pct = Math.round(Number(topPoly.yesProb) * 100);
    const s = "Poly " + pct + "% YES";
    chips.push(s);
    parts.push(s);
  } else if (topKalshi && Number.isFinite(Number(topKalshi.yesProb))) {
    const pct = Math.round(Number(topKalshi.yesProb) * 100);
    const s = "Kalshi " + pct + "% YES";
    chips.push(s);
    parts.push(s);
  } else if (venues.length === 1) {
    const tag = venues[0] === "kalshi" ? "Kalshi" : "Polymarket";
    chips.push(tag);
    parts.push(tag);
  }

  if (topKalshi && topPoly && Number.isFinite(Number(topKalshi.yesProb))) {
    parts.push("Kalshi " + Math.round(Number(topKalshi.yesProb) * 100) + "% YES");
  }

  const topCorr = Math.max(...pmMatch.matches.map((m) => Number(m.correlationScore || 0)));
  if (topCorr > 0 && parts.length === 0) {
    parts.push("Corr " + Math.round(topCorr));
  }

  const verdict = String(primary?.verdict || primary?.analysis?.verdict || "").trim();
  const spreadPts = Number(pmMatch.crossVenue?.spreadPts || 0);
  if (/divergent/i.test(verdict) || (pmMatch.crossVenue?.comparable && spreadPts >= 4)) {
    chips.push("Divergent");
  } else if (/catalyst/i.test(verdict)) {
    chips.push("Catalyst");
  } else if (topCorr >= 65 && chips.length < 2) {
    chips.push("Corr " + Math.round(topCorr));
  }

  return {
    chips,
    summary: parts.length ? parts.join(" · ") : (topCorr ? "Corr " + Math.round(topCorr) : "Market-backed"),
  };
}

function computeSupportingEvidence(sig, ctx) {
  const {
    clusters = [],
    getSignalMarketMatch = null,
    lightMarketIndex = null,
    tokenDeskMap = new Map(),
    corroborationCount = 1,
    nowMs = Date.now(),
  } = ctx;

  const items = [];
  const chips = [];
  const titleTokens = extractTokens(sig.title);

  // 1. Cross-Source Corroboration (narrative cluster + deduplicated publishers + metric sources)
  let bestClusterCount = Math.max(1, Number(corroborationCount) || 1);
  for (const cl of clusters) {
    const clCount = Number(cl?.count || cl?.sources?.length || cl?.size || 0);
    if (clCount < 2) continue;
    const clTokens = extractTokens(cl.title || cl.label || cl.headline || "");
    if (sharedTokenCount(titleTokens, clTokens) >= 2 && clCount > bestClusterCount) {
      bestClusterCount = clCount;
    }
  }
  const metricSources = Number(sig?.metrics?.sources || 0);
  if (metricSources >= 2 && metricSources > bestClusterCount) {
    bestClusterCount = Math.min(8, metricSources);
  }

  if (bestClusterCount >= 2) {
    const bonus = Math.min(36, bestClusterCount * 8);
    const chip = bestClusterCount >= 3 ? bestClusterCount + "-source cluster" : bestClusterCount + " sources";
    items.push({
      id: "cluster",
      label: chip,
      detail: bestClusterCount + " independent corroborating sources",
      bonus,
      tone: "info",
    });
    chips.push(chip);
  }

  // 2. Prediction Market Backing (Polymarket / Kalshi)
  let pmMatch = sig?.pmMatch || sig?.marketMatch || null;
  if (!pmMatch && typeof getSignalMarketMatch === "function") {
    pmMatch = getSignalMarketMatch(sig);
  }
  if (!pmMatch && lightMarketIndex) {
    pmMatch = matchSignalWithLightIndex(sig, lightMarketIndex);
  }

  let marketBacked = false;
  let marketSummary = null;

  if (pmMatch && Array.isArray(pmMatch.matches) && pmMatch.matches.length > 0) {
    marketBacked = true;
    const venues = pmMatch.venuesMatched || [...new Set(pmMatch.matches.map((m) => m.venue).filter(Boolean))];
    const topCorr = Math.max(...pmMatch.matches.map((m) => Number(m.correlationScore || 0)));
    const primary = pmMatch.matches[0];
    const verdict = String(primary?.verdict || primary?.analysis?.verdict || "");
    const maxOddsDelta = Math.max(
      0,
      ...pmMatch.matches.map((m) => {
        const d = Math.abs(Number(m.change24h || 0));
        return d <= 1 ? d * 100 : d;
      }),
    );
    const spreadPts = Number(pmMatch.crossVenue?.spreadPts || 0);

    let bonus = venues.length >= 2 ? 24 : 14;
    if (topCorr >= 75) bonus += 4;
    const hasDivergenceOrCatalyst =
      /divergent|catalyst/i.test(verdict) ||
      (pmMatch.crossVenue?.comparable && spreadPts >= 4) ||
      maxOddsDelta >= 5;
    if (hasDivergenceOrCatalyst) bonus += 10;

    const formatted = formatMarketChipAndSummary(pmMatch);
    marketSummary = formatted.summary;
    const primaryLabel = formatted.chips[0] || (venues.length >= 2 ? "Poly+Kalshi" : "Polymarket");

    items.push({
      id: "market",
      label: primaryLabel,
      detail:
        pmMatch.matches.length +
        " live market" +
        (pmMatch.matches.length > 1 ? "s" : "") +
        (topCorr ? " (" + Math.round(topCorr) + " corr)" : ""),
      bonus,
      tone: "accent",
    });

    for (const ch of formatted.chips.slice(0, 2)) {
      if (!chips.includes(ch)) chips.push(ch);
    }
  }

  // 3. Outlier Sigma / Hazard Magnitude / Recency Surge
  const m = sig?.metrics || {};
  const sigma = Math.abs(Number(m.zScore ?? m.zscore ?? m.sigma ?? m.robustZ ?? 0));
  const chg = Math.abs(Number(m.change_pct ?? m.change_24h ?? 0));
  const mag = Number(m.magnitude ?? m.severity ?? 0);
  const ts = Date.parse(sig?.timestamp || 0);
  const ageMin = Number.isFinite(ts) && ts > 0 ? Math.max(0, (nowMs - ts) / 60000) : 9999;

  if (sigma >= 2.0) {
    const bonus = Math.min(24, Math.round(10 + sigma * 3.5));
    const chip = "+" + sigma.toFixed(1) + "σ outlier";
    items.push({
      id: "outlier",
      label: chip,
      detail: "Statistical robust z-score outlier",
      bonus,
      tone: "good",
    });
    chips.push(chip);
  } else if (mag >= 5.2) {
    const bonus = Math.min(22, Math.round(10 + (mag - 4) * 5));
    const chip = "M" + mag.toFixed(1) + " hazard";
    items.push({
      id: "outlier",
      label: chip,
      detail: "Major physical hazard reading",
      bonus,
      tone: "good",
    });
    chips.push(chip);
  } else if (chg >= 4.0) {
    const bonus = Math.min(20, Math.round(9 + chg * 1.1));
    const chip = chg.toFixed(1) + "% move";
    items.push({
      id: "outlier",
      label: chip,
      detail: "High-velocity market move",
      bonus,
      tone: "good",
    });
    chips.push(chip);
  }

  if (ageMin <= 120) {
    const isBreaking = ageMin <= 60;
    const bonus = isBreaking ? 14 : 9;
    const chip = isBreaking ? "Breaking <1h" : "Fresh <2h";
    items.push({
      id: "surge",
      label: chip,
      detail: "Ultra-fresh breaking signal",
      bonus,
      tone: "good",
    });
    chips.push(chip);
  }

  // 4. Cross-Desk Convergence & High-Severity Badges
  let crossDesks = 0;
  for (const tk of titleTokens) {
    const desks = tokenDeskMap.get(tk);
    if (desks && desks.size >= 2) {
      crossDesks = Math.max(crossDesks, desks.size);
    }
  }
  if (crossDesks >= 2) {
    const bonus = 10 + Math.min(8, (crossDesks - 2) * 4);
    const chip = crossDesks >= 3 ? "Cross-desk " + crossDesks + "D" : "Cross-desk";
    items.push({
      id: "convergence",
      label: chip,
      detail: "Story spans " + crossDesks + " intelligence desks",
      bonus,
      tone: "accent",
    });
    chips.push(chip);
  } else if (Array.isArray(sig?.badges) && sig.badges.length > 0) {
    const severeBadge = sig.badges.find((b) => {
      const lbl = String(b?.label || b?.id || b || "");
      return /exploited|critical|kev|emergency|catalyst|divergent|corroborated/i.test(lbl);
    });
    if (severeBadge) {
      const badgeLabel = String(severeBadge?.label || severeBadge?.id || severeBadge).trim().slice(0, 22);
      items.push({
        id: "badge",
        label: badgeLabel,
        detail: "Verified intelligence badge",
        bonus: 8,
        tone: "accent",
      });
      chips.push(badgeLabel);
    }
  }

  return {
    evidence: items,
    evidenceChips: chips.slice(0, 4),
    pmMatch,
    marketBacked,
    marketSummary,
    corroborationCount: bestClusterCount,
  };
}

// ---------------------------------------------------------------------------
// Territory Normalization (Active Contenders Always Sum to 100.0%)
// ---------------------------------------------------------------------------

function normalizeTerritories(contenders) {
  const alive = contenders.filter((c) => c.alive);
  for (const c of contenders) {
    if (!c.alive) {
      c.territoryPct = 0;
      c.territory = 0;
    }
  }
  if (!alive.length) return;

  const totalRaw = alive.reduce((sum, c) => sum + Math.max(0.1, Number(c.territoryPct || c.territory || 0)), 0);
  let assigned = 0;
  for (const c of alive) {
    const raw = Math.max(0.1, Number(c.territoryPct || c.territory || 0));
    const pct = round1((raw / totalRaw) * 100);
    c.territoryPct = pct;
    c.territory = pct;
    assigned = round1(assigned + pct);
  }

  // Exact 100.0% reconciliation on the highest-power survivor
  const diff = round1(100 - assigned);
  if (diff !== 0) {
    const leader = [...alive].sort((a, b) => b.power - a.power || a.slotIndex - b.slotIndex)[0];
    leader.territoryPct = round1(Math.max(0.1, leader.territoryPct + diff));
    leader.territory = leader.territoryPct;
  }
}

function recomputeContender(c) {
  c.evidenceBonus = c.unlockedEvidence.reduce((s, e) => s + Number(e.bonus || 0), 0);
  c.power = Math.round(c.basePower + c.evidenceBonus + c.conquestBonus);
  c.effectivePower = c.power;
  const meta = levelMetaForPower(c.power);
  c.level = meta.level;
  c.levelName = meta.name;
  c.levelTag = meta.tag;
  c.levelTier = meta.tier;
  c.conquests = c.kills;
  c.territory = c.territoryPct;
}

function matchesDeskFilter(desk, deskFilter, marketBacked) {
  if (!deskFilter || deskFilter === "all") return true;
  if (deskFilter === "market-backed") return Boolean(marketBacked);
  if (deskFilter === "hazards") return desk === "earth";
  if (deskFilter === "tech") return desk === "cyber";
  return desk === deskFilter;
}

// ---------------------------------------------------------------------------
// 1. buildContenders(signals, opts)
// ---------------------------------------------------------------------------

export function buildContenders(signals = [], opts = {}) {
  const {
    clusters = [],
    marketIndex = null,
    markets = null,
    getSignalMarketMatch = null,
    rankSignal = null,
    nowMs = Date.now(),
    deskFilter = "all",
    maxContenders = 14,
    sampleLimit = 500,
  } = opts;

  // Strict 36h max-age cap, applied BEFORE sampleLimit so stale posts can never
  // occupy sample slots, and with no fallback/backfill if the fresh pool is small.
  const pool = Array.isArray(signals)
    ? signals.filter((sig) => isWithinArenaMaxAge(sig, nowMs)).slice(0, sampleLimit)
    : [];
  const lightMarketIndex =
    !getSignalMarketMatch && (Array.isArray(markets) || Array.isArray(marketIndex?.markets))
      ? buildLightweightMarketIndex(Array.isArray(markets) ? markets : marketIndex.markets)
      : (!getSignalMarketMatch && marketIndex?.entries ? marketIndex : null);

  // Build cross-desk token map over curated stories only
  const curatedPool = [];
  const tokenDeskMap = new Map();
  const tokenDocFreq = new Map();

  for (const sig of pool) {
    if (!isStoryContender(sig)) continue;
    const desk = classifyArenaDesk(sig);
    const tokens = extractTokens(sig.title);
    curatedPool.push({ sig, desk, tokens });
    for (const tk of tokens) {
      tokenDocFreq.set(tk, (tokenDocFreq.get(tk) || 0) + 1);
      let set = tokenDeskMap.get(tk);
      if (!set) {
        set = new Set();
        tokenDeskMap.set(tk, set);
      }
      set.add(desk);
    }
  }
  for (const [tk, freq] of tokenDocFreq.entries()) {
    if (freq > 18) tokenDeskMap.delete(tk);
  }

  // Group near-duplicate stories to credit cross-source corroboration cleanly
  const storyGroups = [];
  for (const item of curatedPool) {
    const normKey = normalizeTitleKey(item.sig.title);
    const family = publisherFamily(item.sig);
    let matchedGroup = null;

    for (const grp of storyGroups) {
      if (grp.normKey === normKey || tokenJaccard(item.tokens, grp.tokens) >= 0.72) {
        matchedGroup = grp;
        break;
      }
    }

    if (matchedGroup) {
      matchedGroup.families.add(family);
      matchedGroup.items.push(item);
      const currScore = computeBaseRank(matchedGroup.rep.sig, nowMs, rankSignal).score;
      const nextScore = computeBaseRank(item.sig, nowMs, rankSignal).score;
      if (nextScore > currScore) {
        matchedGroup.rep = item;
      }
    } else {
      storyGroups.push({
        normKey,
        tokens: item.tokens,
        families: new Set([family]),
        items: [item],
        rep: item,
      });
    }
  }

  const candidates = [];
  for (let i = 0; i < storyGroups.length; i++) {
    const grp = storyGroups[i];
    const { sig, desk } = grp.rep;
    const ev = computeSupportingEvidence(sig, {
      clusters,
      getSignalMarketMatch,
      lightMarketIndex,
      tokenDeskMap,
      corroborationCount: grp.families.size,
      nowMs,
    });

    if (!matchesDeskFilter(desk, deskFilter, ev.marketBacked)) continue;

    const rank = computeBaseRank(sig, nowMs, rankSignal);
    const basePower = clamp(Math.round(Number(rank.score || 55)), 38, 98);
    const evidenceBonus = ev.evidence.reduce((s, e) => s + e.bonus, 0);
    const power = Math.round(basePower + evidenceBonus);
    const meta = levelMetaForPower(power);
    const cleanTitle = String(sig.title).replace(/\s+/g, " ").trim();

    candidates.push({
      id: String(sig.id || "arena-" + stableHash(cleanTitle + "|" + i).toString(16)),
      signal: sig,
      title: cleanTitle,
      shortTitle: formatShortTitle(cleanTitle, 42),
      summary: String(sig.summary || sig.soundByte || "").trim(),
      url: String(sig.url || ""),
      timestamp: sig.timestamp || null,
      source: String(sig.source || sig.sourceId || "Live"),
      sourceLabel: String(sig.source || sig.sourceId || "Live"),
      sourceId: String(sig.sourceId || ""),
      desk,
      deskLabel: DESK_SHORT_LABEL.get(desk) || "Geopolitics",
      rank,
      pmMatch: ev.pmMatch,
      marketBacked: ev.marketBacked,
      marketSummary: ev.marketSummary,
      corroborationCount: ev.corroborationCount,
      basePower,
      potentialBonus: evidenceBonus,
      evidenceBonus,
      conquestBonus: 0,
      power,
      effectivePower: power,
      level: meta.level,
      levelName: meta.name,
      levelTag: meta.tag,
      levelTier: meta.tier,
      allEvidence: ev.evidence,
      unlockedEvidence: ev.evidence.slice(),
      pendingEvidence: [],
      evidenceChips: ev.evidenceChips.length ? ev.evidenceChips : [DESK_SHORT_LABEL.get(desk) || "Live"],
      tokens: grp.tokens,
      normTitle: grp.normKey,
      waveNumber: 0,
    });
  }

  // Deterministic sort: highest power, then market-backed, then corroboration, then hash
  candidates.sort(
    (a, b) =>
      b.power - a.power ||
      Number(b.marketBacked) - Number(a.marketBacked) ||
      b.corroborationCount - a.corroborationCount ||
      b.basePower - a.basePower ||
      stableHash(a.id) - stableHash(b.id),
  );

  // Enforce desk diversity when deskFilter === "all" so battles span multiple desks
  let selected = [];
  if (deskFilter === "all" && candidates.length > maxContenders) {
    const deskCap = Math.max(3, Math.ceil(maxContenders * 0.4));
    const deskCounts = new Map();
    const overflow = [];

    for (const c of candidates) {
      const cnt = deskCounts.get(c.desk) || 0;
      if (selected.length < maxContenders && cnt < deskCap) {
        selected.push(c);
        deskCounts.set(c.desk, cnt + 1);
      } else {
        overflow.push(c);
      }
    }
    for (const c of overflow) {
      if (selected.length >= maxContenders) break;
      selected.push(c);
    }
  } else {
    selected = candidates.slice(0, maxContenders);
  }

  const contenders = selected.map((c, idx) => {
    const { tokens: _tokens, normTitle: _normTitle, ...rest } = c;
    return {
      ...rest,
      slotIndex: idx,
      alive: true,
      eliminatedRound: null,
      conqueredBy: null,
      kills: 0,
      absorptions: 0,
      conquests: 0,
      streak: 0,
      conquestHistory: [],
      territoryPct: Math.max(10, c.power),
      territory: 0,
    };
  });

  normalizeTerritories(contenders);
  return contenders;
}

// ---------------------------------------------------------------------------
// 2. createArenaState(signalsOrContenders, opts)
// ---------------------------------------------------------------------------

function isPrebuiltContender(item) {
  return Boolean(item && typeof item === "object" && typeof item.basePower === "number" && typeof item.alive === "boolean");
}

export function createArenaState(signalsOrContenders = [], opts = {}) {
  let inputList = signalsOrContenders;
  let options = opts;
  if (signalsOrContenders && !Array.isArray(signalsOrContenders) && typeof signalsOrContenders === "object") {
    options = signalsOrContenders;
    inputList = signalsOrContenders.contenders || signalsOrContenders.signals || [];
  }

  const {
    clusters = [],
    marketIndex = null,
    markets = null,
    getSignalMarketMatch = null,
    rankSignal = null,
    nowMs = Date.now(),
    deskFilter = "all",
    maxContenders = 14,
  } = options;

  const lightMarketIndex =
    !getSignalMarketMatch && (Array.isArray(markets) || Array.isArray(marketIndex?.markets))
      ? buildLightweightMarketIndex(Array.isArray(markets) ? markets : marketIndex.markets)
      : (!getSignalMarketMatch && marketIndex?.entries ? marketIndex : null);

  const contenders =
    Array.isArray(inputList) && inputList.length > 0 && isPrebuiltContender(inputList[0])
      ? inputList.filter((c) => contenderWithinArenaMaxAge(c, nowMs)).map((c, idx) => ({
          ...c,
          slotIndex: idx,
          unlockedEvidence: Array.isArray(c.unlockedEvidence) ? c.unlockedEvidence.slice() : [],
          pendingEvidence: Array.isArray(c.pendingEvidence) ? c.pendingEvidence.slice() : [],
          evidenceChips: Array.isArray(c.evidenceChips) ? c.evidenceChips.slice() : [],
          conquestHistory: Array.isArray(c.conquestHistory) ? c.conquestHistory.slice() : [],
        }))
      : buildContenders(inputList, {
          clusters,
          marketIndex: lightMarketIndex || marketIndex,
          markets,
          getSignalMarketMatch,
          rankSignal,
          nowMs,
          deskFilter,
          maxContenders,
        });

  normalizeTerritories(contenders);

  const seenIds = new Set();
  const seenTitles = new Set();
  for (const c of contenders) {
    seenIds.add(c.id);
    seenTitles.add(normalizeTitleKey(c.title));
  }

  const state = {
    deskFilter,
    round: 0,
    waveNumber: 0,
    initialCount: contenders.length,
    maxActive: maxContenders,
    zoneRadius: 1.0,
    contenders,
    conqueredLedger: [],
    combatLog: [],
    waveLog: [],
    lastEvent: null,
    championId: null,
    finished: contenders.filter((c) => c.alive).length < 2,
    _seenIds: seenIds,
    _seenTitles: seenTitles,
    _eliminatedIds: new Set(),
    _ctx: {
      clusters,
      marketIndex: lightMarketIndex || marketIndex,
      lightMarketIndex,
      getSignalMarketMatch,
      rankSignal,
      nowMs,
    },
  };

  syncChampion(state);
  return state;
}

function syncChampion(state) {
  const alive = state.contenders.filter((c) => c.alive);
  if (!alive.length) {
    state.championId = null;
    return null;
  }
  alive.sort(
    (a, b) =>
      b.power - a.power ||
      b.kills - a.kills ||
      b.territoryPct - a.territoryPct ||
      b.basePower - a.basePower ||
      a.slotIndex - b.slotIndex,
  );
  state.championId = alive[0].id;
  return alive[0];
}

// ---------------------------------------------------------------------------
// 3. stepArenaRound(state) — Deterministic Conquest & Shrinking Attention Zone
// ---------------------------------------------------------------------------

function buildClashReason(winner, loser, margin) {
  const winChips = (winner.evidenceChips || []).filter(Boolean).slice(0, 2);
  const loseChips = (loser.evidenceChips || []).filter(Boolean);
  const winCite = winChips.length ? winChips.join(" + ") : "LV" + winner.level + " " + winner.levelName;
  const rivalDesc =
    loser.corroborationCount <= 1 && !loser.marketBacked
      ? "single-source rival"
      : loseChips.length
        ? loseChips[0] + " rival"
        : "rival";

  const verb =
    margin >= 30 ? "overwhelmed" : margin >= 14 ? "outpowered" : margin >= 5 ? "edged out" : "outlasted";
  return winCite + " " + verb + " " + rivalDesc + " (+" + margin + " PWR)";
}

function computeZoneRadius(remaining, initialCount) {
  const denom = Math.max(1, (Number(initialCount) || 2) - 1);
  const ratio = clamp((Math.max(1, remaining) - 1) / denom, 0, 1);
  return Math.round((0.28 + 0.72 * ratio) * 1000) / 1000;
}

export function stepArenaRound(state, opts = {}) {
  if (!state || !Array.isArray(state.contenders)) return null;
  pruneArenaStaleContenders(state, opts?.nowMs ?? state._ctx?.nowMs ?? Date.now());
  let alive = state.contenders.filter((c) => c.alive);
  // Optional: restrict the duel to the warriors currently on the arena stage so a
  // clash KO always slays a visible Top-10 fighter (bench warriors stay waiting
  // until they are promoted into an opened slot).
  const eligibleIds = opts && opts.eligibleIds ? new Set([...opts.eligibleIds].map(String)) : null;
  if (eligibleIds && eligibleIds.size >= 2) {
    const staged = alive.filter((c) => eligibleIds.has(String(c.id)));
    if (staged.length >= 2) alive = staged;
  }
  if (alive.length < 2) {
    state.finished = true;
    return null;
  }

  state.round += 1;

  // Deterministic attacker selection
  const ordered = [...alive].sort((a, b) => a.slotIndex - b.slotIndex);
  const seed = stableHash("r" + state.round + "|" + ordered.map((c) => c.id).join(","));
  const attacker = ordered[(seed + state.round * 3) % ordered.length];

  // Pick closest-power rival for competitive duels
  const rivals = ordered
    .filter((c) => c.id !== attacker.id)
    .sort(
      (a, b) =>
        Math.abs(a.power - attacker.power) - Math.abs(b.power - attacker.power) ||
        Math.abs(a.kills - attacker.kills) - Math.abs(b.kills - attacker.kills) ||
        stableHash(a.id + state.round) - stableHash(b.id + state.round),
    );
  const defender = rivals[0];

  const levelUps = [];

  for (const fighter of [attacker, defender]) {
    if (Array.isArray(fighter.pendingEvidence) && fighter.pendingEvidence.length > 0) {
      const prevLv = fighter.level;
      const prevPwr = fighter.power;
      const newlyUnlocked = fighter.pendingEvidence.splice(0, 2);
      fighter.unlockedEvidence.push(...newlyUnlocked);
      for (const ev of newlyUnlocked) {
        if (ev.label && !fighter.evidenceChips.includes(ev.label) && fighter.evidenceChips.length < 4) {
          fighter.evidenceChips.push(ev.label);
        }
      }
      recomputeContender(fighter);
      if (fighter.level > prevLv) {
        levelUps.push({
          contenderId: fighter.id,
          title: fighter.title,
          fromLevel: prevLv,
          toLevel: fighter.level,
          levelTag: fighter.levelTag,
          fromPower: prevPwr,
          toPower: fighter.power,
          evidence: newlyUnlocked,
        });
      }
    }
  }

  const attackerWins =
    attacker.power > defender.power ||
    (attacker.power === defender.power &&
      (Number(attacker.marketBacked) !== Number(defender.marketBacked)
        ? attacker.marketBacked
        : attacker.corroborationCount !== defender.corroborationCount
          ? attacker.corroborationCount > defender.corroborationCount
          : attacker.unlockedEvidence.length !== defender.unlockedEvidence.length
            ? attacker.unlockedEvidence.length > defender.unlockedEvidence.length
            : stableHash(attacker.id) >= stableHash(defender.id)));

  const winner = attackerWins ? attacker : defender;
  const loser = attackerWins ? defender : attacker;

  const winnerPowerBefore = winner.power;
  const winnerLevelBefore = winner.level;
  const margin = Math.max(0, winner.power - loser.power);
  const territoryAbsorbedPct = round1(loser.territoryPct);

  loser.alive = false;
  loser.eliminatedRound = state.round;
  loser.conqueredBy = winner.id;
  loser.territoryPct = 0;
  loser.territory = 0;
  if (state._eliminatedIds) state._eliminatedIds.add(loser.id);

  winner.kills += 1;
  winner.absorptions += 1;
  winner.conquests = winner.kills;
  winner.streak += 1;
  winner.territoryPct = round1(winner.territoryPct + territoryAbsorbedPct);

  const absorbBonus = clamp(Math.round(loser.power * 0.09), 5, 18);
  winner.conquestBonus += absorbBonus;
  recomputeContender(winner);

  normalizeTerritories(state.contenders);

  const leveledUp = winner.level > winnerLevelBefore;
  if (leveledUp && !levelUps.some((lu) => lu.contenderId === winner.id)) {
    levelUps.push({
      contenderId: winner.id,
      title: winner.title,
      fromLevel: winnerLevelBefore,
      toLevel: winner.level,
      levelTag: winner.levelTag,
      fromPower: winnerPowerBefore,
      toPower: winner.power,
      evidence: [{ id: "conquest", label: "CONQUEST ABSORB", bonus: absorbBonus, tone: "accent" }],
    });
  }

  winner.conquestHistory.push({
    round: state.round,
    victimId: loser.id,
    victimShortTitle: loser.shortTitle,
    territoryGained: territoryAbsorbedPct,
    powerGained: absorbBonus,
    keyChip: loser.evidenceChips?.[0] || loser.deskLabel,
  });

  const remaining = state.contenders.filter((c) => c.alive).length;
  state.zoneRadius = computeZoneRadius(remaining, state.initialCount);
  state.finished = remaining < 2;

  const reason = buildClashReason(winner, loser, margin);

  state.conqueredLedger.unshift({
    round: state.round,
    loser,
    winner,
    territoryAbsorbedPct,
    reason,
  });

  const clash = {
    type: "clash",
    round: state.round,
    attackerId: attacker.id,
    defenderId: defender.id,
    winnerId: winner.id,
    loserId: loser.id,
    winner,
    loser,
    winnerTitle: winner.title,
    winnerShortTitle: winner.shortTitle,
    loserTitle: loser.title,
    loserShortTitle: loser.shortTitle,
    winnerPowerBefore,
    winnerPowerAfter: winner.power,
    winnerPower: winner.power,
    loserPower: loser.power,
    leveledUp,
    previousLevel: winnerLevelBefore,
    newLevel: winner.level,
    levelTag: winner.levelTag,
    levelName: winner.levelName,
    levelUps,
    territoryAbsorbedPct,
    margin,
    reason,
    evidenceTags: winner.unlockedEvidence.map((e) => "+" + e.bonus + " " + e.label),
    zoneRadius: state.zoneRadius,
    remaining,
    finished: state.finished,
  };

  state.combatLog.unshift(clash);
  if (state.combatLog.length > 32) state.combatLog.length = 32;
  state.lastEvent = clash;

  syncChampion(state);
  return clash;
}

// ---------------------------------------------------------------------------
// 4. rankArenaStandings(stateOrContenders)
// ---------------------------------------------------------------------------

export function rankArenaStandings(stateOrContenders) {
  const list = Array.isArray(stateOrContenders)
    ? stateOrContenders
    : Array.isArray(stateOrContenders?.contenders)
      ? stateOrContenders.contenders
      : [];

  const sorted = [...list].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    if (a.alive) {
      return (
        b.power - a.power ||
        b.kills - a.kills ||
        b.territoryPct - a.territoryPct ||
        b.basePower - a.basePower ||
        a.slotIndex - b.slotIndex
      );
    }
    return (
      (b.eliminatedRound || 0) - (a.eliminatedRound || 0) ||
      b.power - a.power ||
      a.slotIndex - b.slotIndex
    );
  });

  return sorted.map((c, idx) => ({
    ...c,
    standingRank: idx + 1,
    isChampion: idx === 0 && Boolean(c.alive),
  }));
}

// ---------------------------------------------------------------------------
// 5. 1-Minute Live Reinforcement Waves (injectWave & canInjectWave)
// ---------------------------------------------------------------------------

function findCorroboratedActiveContender(sig, sigTokens, activeContenders) {
  const sigFamily = publisherFamily(sig);
  let best = null;
  let bestOverlap = 0;

  for (const c of activeContenders) {
    const cTokens = extractTokens(c.title);
    const shared = sharedTokenCount(sigTokens, cTokens);
    const jac = tokenJaccard(sigTokens, cTokens);
    const sameCluster = sig.clusterId && c.signal?.clusterId && sig.clusterId === c.signal.clusterId;

    if (sameCluster || jac >= 0.48 || shared >= 3) {
      const cFamily = publisherFamily(c.signal || c);
      if (cFamily !== sigFamily && shared > bestOverlap) {
        best = c;
        bestOverlap = shared;
      }
    }
  }
  return best;
}

export function canInjectWave(state, newSignals = [], opts = {}) {
  if (!state || !Array.isArray(state.contenders) || !Array.isArray(newSignals) || !newSignals.length) {
    return { canInject: false, candidateCount: 0, reinforceCount: 0, freshCount: 0 };
  }
  const active = state.contenders.filter((c) => c.alive);
  const maxActive = opts.maxActive ?? state.maxActive ?? 14;
  const openSlots = Math.max(0, maxActive - active.length);
  const seenIds = state._seenIds || new Set(state.contenders.map((c) => c.id));
  const seenTitles = state._seenTitles || new Set(state.contenders.map((c) => normalizeTitleKey(c.title)));

  let reinforceCount = 0;
  let freshCount = 0;

  const nowMs = opts.nowMs ?? state._ctx?.nowMs ?? Date.now();
  for (const sig of newSignals) {
    if (!isStoryContender(sig)) continue;
    if (!isWithinArenaMaxAge(sig, nowMs)) continue;
    const normTitle = normalizeTitleKey(sig.title);
    const id = String(sig.id || "");
    if ((id && seenIds.has(id)) || seenTitles.has(normTitle)) continue;

    const sigTokens = extractTokens(sig.title);
    const target = findCorroboratedActiveContender(sig, sigTokens, active);
    if (target) {
      reinforceCount += 1;
    } else if (openSlots > 0) {
      freshCount += 1;
    }
  }

  const candidateCount = reinforceCount + Math.min(openSlots, freshCount);
  return {
    canInject: candidateCount > 0,
    candidateCount,
    reinforceCount,
    freshCount: Math.min(openSlots, freshCount),
  };
}

export function injectWave(state, newSignals = [], opts = {}) {
  if (!state || !Array.isArray(state.contenders)) {
    return { state, added: [], reinforced: [], waveNumber: 0, skipped: [], zoneRadius: 1.0 };
  }

  const nowMs = opts.nowMs ?? state._ctx?.nowMs ?? Date.now();
  const maxActive = opts.maxActive ?? state.maxActive ?? 14;
  const maxPerWave = opts.maxPerWave ?? 4;
  const deskFilter = opts.deskFilter ?? state.deskFilter ?? "all";
  const clusters = opts.clusters ?? state._ctx?.clusters ?? [];
  const getSignalMarketMatch = opts.getSignalMarketMatch ?? state._ctx?.getSignalMarketMatch ?? null;
  const lightMarketIndex = opts.marketIndex?.entries
    ? opts.marketIndex
    : Array.isArray(opts.markets)
      ? buildLightweightMarketIndex(opts.markets)
      : state._ctx?.lightMarketIndex ?? null;
  const rankSignal = opts.rankSignal ?? state._ctx?.rankSignal ?? null;

  // Track the latest clock so later steps/waves age contenders correctly.
  if (state._ctx && Number.isFinite(nowMs)) {
    state._ctx.nowMs = Math.max(Number(state._ctx.nowMs) || 0, nowMs);
  }
  // Retire any contender already in the arena whose post is now > 36h old.
  pruneArenaStaleContenders(state, nowMs);

  if (!state._seenIds) state._seenIds = new Set(state.contenders.map((c) => c.id));
  if (!state._seenTitles) state._seenTitles = new Set(state.contenders.map((c) => normalizeTitleKey(c.title)));

  const active = state.contenders.filter((c) => c.alive);
  const tokenDeskMap = new Map();
  for (const c of active) {
    for (const tk of extractTokens(c.title)) {
      let set = tokenDeskMap.get(tk);
      if (!set) {
        set = new Set();
        tokenDeskMap.set(tk, set);
      }
      set.add(c.desk);
    }
  }

  const skipped = [];
  const reinforced = [];
  const freshCandidates = [];
  const batchSeenTitles = new Set();

  for (const sig of Array.isArray(newSignals) ? newSignals : []) {
    const scrap = isTickerOrTelemetryScrap(sig);
    if (scrap.rejected) {
      skipped.push({ id: sig?.id || null, title: sig?.title || "", reason: scrap.reason });
      continue;
    }

    if (!isWithinArenaMaxAge(sig, nowMs)) {
      skipped.push({ id: sig?.id || null, title: sig?.title || "", reason: "stale_over_36h" });
      continue;
    }

    const normTitle = normalizeTitleKey(sig.title);
    const sigId = String(sig.id || "wave-" + stableHash(normTitle + "|" + state.waveNumber).toString(16));

    if (state._seenIds.has(sigId) || state._seenTitles.has(normTitle) || batchSeenTitles.has(normTitle)) {
      skipped.push({ id: sigId, title: sig.title, reason: "duplicate" });
      continue;
    }

    const sigTokens = extractTokens(sig.title);
    const desk = classifyArenaDesk(sig);

    // 1. Reinforce matching active contender if independent corroborating source
    const matchTarget = findCorroboratedActiveContender(sig, sigTokens, active);
    if (matchTarget) {
      const prevPower = matchTarget.power;
      const prevLevel = matchTarget.level;
      matchTarget.corroborationCount = (matchTarget.corroborationCount || 1) + 1;
      const boost = 8;
      const newChip = matchTarget.corroborationCount + " sources";

      const existingCluster = matchTarget.unlockedEvidence.find((e) => e.id === "cluster");
      if (existingCluster) {
        existingCluster.bonus = Math.min(44, existingCluster.bonus + boost);
        existingCluster.label = newChip;
        existingCluster.detail = matchTarget.corroborationCount + " independent corroborating sources";
      } else {
        matchTarget.unlockedEvidence.push({
          id: "cluster",
          label: newChip,
          detail: matchTarget.corroborationCount + " independent corroborating sources",
          bonus: boost,
          tone: "info",
        });
      }

      const chipIdx = matchTarget.evidenceChips.findIndex((ch) => /source/i.test(ch));
      if (chipIdx >= 0) {
        matchTarget.evidenceChips[chipIdx] = newChip;
      } else if (matchTarget.evidenceChips.length < 4) {
        matchTarget.evidenceChips.push(newChip);
      } else {
        matchTarget.evidenceChips[matchTarget.evidenceChips.length - 1] = newChip;
      }

      recomputeContender(matchTarget);
      state._seenIds.add(sigId);
      state._seenTitles.add(normTitle);
      batchSeenTitles.add(normTitle);

      reinforced.push({
        contenderId: matchTarget.id,
        contenderTitle: matchTarget.shortTitle,
        sourceSignalId: sigId,
        sourceLabel: String(sig.source || sig.sourceId || "Live"),
        powerBefore: prevPower,
        powerAfter: matchTarget.power,
        leveledUp: matchTarget.level > prevLevel,
        newLevel: matchTarget.level,
        corroborationCount: matchTarget.corroborationCount,
        chip: newChip,
      });
      continue;
    }

    // 2. Otherwise evaluate as a fresh wave entrant
    const ev = computeSupportingEvidence(sig, {
      clusters,
      getSignalMarketMatch,
      lightMarketIndex,
      tokenDeskMap,
      corroborationCount: 1,
      nowMs,
    });

    if (!matchesDeskFilter(desk, deskFilter, ev.marketBacked)) {
      skipped.push({ id: sigId, title: sig.title, reason: "desk_filter" });
      continue;
    }

    const rank = computeBaseRank(sig, nowMs, rankSignal);
    const basePower = clamp(Math.round(Number(rank.score || 55)), 38, 98);
    const evidenceBonus = ev.evidence.reduce((s, e) => s + e.bonus, 0);
    const power = Math.round(basePower + evidenceBonus);
    const meta = levelMetaForPower(power);
    const cleanTitle = String(sig.title).replace(/\s+/g, " ").trim();

    batchSeenTitles.add(normTitle);
    freshCandidates.push({
      id: sigId,
      signal: sig,
      title: cleanTitle,
      shortTitle: formatShortTitle(cleanTitle, 42),
      summary: String(sig.summary || sig.soundByte || "").trim(),
      url: String(sig.url || ""),
      timestamp: sig.timestamp || null,
      source: String(sig.source || sig.sourceId || "Live"),
      sourceLabel: String(sig.source || sig.sourceId || "Live"),
      sourceId: String(sig.sourceId || ""),
      desk,
      deskLabel: DESK_SHORT_LABEL.get(desk) || "Geopolitics",
      rank,
      pmMatch: ev.pmMatch,
      marketBacked: ev.marketBacked,
      marketSummary: ev.marketSummary,
      corroborationCount: ev.corroborationCount,
      basePower,
      potentialBonus: evidenceBonus,
      evidenceBonus,
      conquestBonus: 0,
      power,
      effectivePower: power,
      level: meta.level,
      levelName: meta.name,
      levelTag: meta.tag,
      levelTier: meta.tier,
      allEvidence: ev.evidence,
      unlockedEvidence: ev.evidence.slice(),
      pendingEvidence: [],
      evidenceChips: ev.evidenceChips.length ? ev.evidenceChips : [DESK_SHORT_LABEL.get(desk) || "Live"],
      normTitle,
    });
  }

  freshCandidates.sort(
    (a, b) =>
      b.power - a.power ||
      Number(b.marketBacked) - Number(a.marketBacked) ||
      stableHash(a.id) - stableHash(b.id),
  );

  const openSlots = Math.max(0, maxActive - active.length);
  const toAdd = freshCandidates.slice(0, Math.min(openSlots, maxPerWave));
  const nextWaveNumber = toAdd.length > 0 || reinforced.length > 0
    ? state.waveNumber + 1
    : state.waveNumber;

  const added = [];
  if (toAdd.length > 0) {
    const entrantShare = round1(Math.min(14, 100 / Math.max(2, active.length + toAdd.length)));
    for (const c of toAdd) {
      const { normTitle, ...rest } = c;
      const contender = {
        ...rest,
        slotIndex: state.contenders.length,
        alive: true,
        eliminatedRound: null,
        conqueredBy: null,
        kills: 0,
        absorptions: 0,
        conquests: 0,
        streak: 0,
        conquestHistory: [],
        territoryPct: entrantShare,
        territory: entrantShare,
        waveNumber: nextWaveNumber,
      };
      state.contenders.push(contender);
      state._seenIds.add(contender.id);
      state._seenTitles.add(normTitle);
      added.push(contender);
    }

    normalizeTerritories(state.contenders);
    state.zoneRadius = Math.round(clamp(state.zoneRadius + added.length * 0.04, 0.28, 1.0) * 1000) / 1000;
    if (state.contenders.filter((c) => c.alive).length >= 2) {
      state.finished = false;
    }
  }

  if (added.length > 0 || reinforced.length > 0) {
    state.waveNumber = nextWaveNumber;
    const waveEvent = {
      type: "wave",
      waveNumber: nextWaveNumber,
      addedCount: added.length,
      reinforcedCount: reinforced.length,
      addedIds: added.map((c) => c.id),
      reinforced,
      zoneRadius: state.zoneRadius,
    };
    state.waveLog.unshift(waveEvent);
    if (state.waveLog.length > 24) state.waveLog.length = 24;
    state.lastEvent = waveEvent;
  }

  syncChampion(state);

  return {
    state,
    added,
    reinforced,
    waveNumber: state.waveNumber,
    skipped,
    zoneRadius: state.zoneRadius,
  };
}

// ---------------------------------------------------------------------------
// 6. Drop-In Backwards-Compatible Session Wrapper: createArenaSession(...)
// ---------------------------------------------------------------------------

export function createArenaSession(opts = {}) {
  const state = createArenaState(opts.signals || [], opts);

  function getAlive() {
    return state.contenders.filter((c) => c.alive);
  }

  function getChampion() {
    return state.contenders.find((c) => c.id === state.championId) || syncChampion(state);
  }

  function stepClash(opts) {
    return stepArenaRound(state, opts);
  }

  function getStandings() {
    return rankArenaStandings(state);
  }

  function inject(newSignals, waveOpts = {}) {
    return injectWave(state, newSignals, waveOpts);
  }

  return {
    state,
    getAlive,
    getChampion,
    stepClash,
    stepArenaRound: stepClash,
    getStandings,
    injectWave: inject,
  };
}
