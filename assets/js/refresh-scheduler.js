/**
 * Tiered 5-minute live source refresh scheduler with per-source 429 / Retry-After backoff.
 *
 * Pure module (zero DOM dependencies) so both the browser runtime and Node tests
 * share the exact same tier classification, due-selection, and exponential backoff logic.
 */

import { isFresh } from "./cache.js";
import { isBrowserBlocked } from "./util.js";

/** Global automatic data refresh sweep: once every 5 minutes. */
export const SWEEP_MS = 5 * 60 * 1000;

/** Live Polymarket Gamma CORS odds refresh cadence (minutes). */
export const POLYMARKET_LIVE_TTL_MINUTES = 5;

/** Consecutive 429 / rate-limit cooldown ladder (minutes), capped at 60m. */
export const BACKOFF_STEPS_MINUTES = Object.freeze([5, 15, 30, 60]);

/** Maximum Retry-After horizon we will honor from a remote header (24 hours). */
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Explicit per-source tier overrides
// ---------------------------------------------------------------------------

/**
 * 1-minute Fast Tier: ultra-safe public CDN / gov / Firebase / exchange spot tickers
 * with no strict unauthenticated rate limits.
 */
const FAST_1M_IDS = new Set([
  // Hacker News Firebase CDN (no rate limit)
  "hn",
  "hn_top",
  "hn_new",
  "hn_best",
  "hn_show",
  "hn_ask",
  // USGS Earthquakes CDN JSON
  "usgs",
  "usgs_all_day",
  "usgs_comcat_m25",
  // NOAA Space Weather / SWPC CDN JSON
  "noaa",
  "swpc_alerts",
  "swpc_scales",
  "swpc_xray",
  // NWS national weather alerts
  "nws_alerts",
  // High-limit public crypto spot tickers & Bitcoin mempool (NOT CoinGecko!)
  "binance_prices",
  "binance_vision_ticker24",
  "coinbase_spot",
  "kraken_ticker",
  "coinpaprika_tickers",
  "coinlore_tickers",
  "mempool_fees",
  "mempool_blocks",
]);

/**
 * 2–3 minute Fast Tier: breaking statuspages, secondary exchange tickers, and
 * fast direct-CORS hazard/wire feeds.
 */
const FAST_2M_IDS = new Set([
  "hn_algolia_front",
  "github_status",
  "cloudflare_status",
  "openai_status",
  "gemini_btcusd",
  "gemini_ethusd",
  "okx_spot_top",
  "deribit_btc",
  "deribit_eth",
  "dydx_markets",
]);

const FAST_3M_IDS = new Set([
  "quake_emsc",
  "gdacs_api",
  "volcano_usgs",
  "iss_wheretheiss",
]);

/**
 * 5-minute Medium Tier: CoinGecko free tier (NEVER faster than 5m), DeFiLlama,
 * Bluesky, secondary HN/USGS/NOAA/NWS feeds, and Wikipedia live feeds.
 */
const MEDIUM_5M_IDS = new Set([
  // Polymarket Gamma live odds are refreshed with the global 5-minute sweep.
  "polymarket",
  "polymarket_live",
  "coingecko_markets",
  "coingecko_global",
  "coingecko_trending",
  "coingecko_categories",
  "defillama_protocols",
  "defillama_chains",
  "defillama_stables",
  "defillama_dexs",
  "defillama_yields",
  "binance_ticker24",
  "coinbase_rates",
  "mempool_prices",
  "mempool_difficulty",
  "alternative_fng",
  "hn_algolia_show",
  "hn_jobs",
  "hn_updates",
  "hn_maxitem",
  "usgs_all_week",
  "swpc_kp_forecast",
  "swpc_aurora",
  "nws_alerts_az",
  "nws_alerts_ca",
  "nws_forecast_phx",
  "nws_point",
  "bsky_trends",
  "bsky_whats_hot",
  "bsky_whats_hot_feed",
  "wikimedia_recentchanges",
  "wiki_current_events",
]);

/**
 * 8-minute Medium Tier: direct CORS news/RSS feeds.
 */
const MEDIUM_8M_IDS = new Set([
  "cnbc_business_rss",
  "marketwatch_top_rss",
  "nyt_business_rss",
  "nyt_home_rss",
  "wired_rss",
  "dw_rss",
  "theregister_rss",
  "fastcompany_rss",
  "inc_rss",
  "sfn_articles",
  "nasa_news_rss",
  "cdc_newsroom_rss",
  "who_news_rss",
]);

/**
 * 10-minute Medium Tier: community, dev, and AI hub feeds.
 */
const MEDIUM_10M_IDS = new Set([
  "devto",
  "devto_fresh",
  "lobsters",
  "mastodon_trending",
  "mastodon_trending_tags",
  "mastodon_trending_links",
  "fosstodon_trends",
  "lemmy_world",
  "lemmy_technology",
  "stackoverflow_active",
  "stackexchange_hot",
  "hf_models_trending",
  "hf_daily_papers",
  "hf_models_new",
  "hf_datasets_trending",
  "hf_spaces_trending",
  "pypi_updates_rss",
  "npm_search",
  "crates_new",
  "commons_recentchanges",
]);

// ---------------------------------------------------------------------------
// Strict-tier safety guards (evaluated BEFORE fast/medium rules)
// ---------------------------------------------------------------------------

function extractHostname(url) {
  if (!url) return "";
  try {
    return new URL(String(url)).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Sources that MUST NEVER be accelerated below 15 minutes due to strict unauthenticated
 * rate limits or upstream publish cadence (GDELT 15m slices, GitHub 60 req/hr, Reddit,
 * vulnerability databases, academic/macro/regulatory APIs).
 */
export function isStrictSlowSource(adapter) {
  if (!adapter) return true;
  const id = String(adapter.id || "").toLowerCase();
  const host = extractHostname(adapter.url);

  // GitHub unauthenticated REST API (60 req/hr limit). Exclude githubstatus.com statuspage.
  if (host === "api.github.com" || (id.startsWith("github_") && id !== "github_status")) {
    return true;
  }
  // Reddit JSON (strict unauthenticated rate limits)
  if (host.endsWith("reddit.com") || id.startsWith("reddit")) {
    return true;
  }
  // GDELT (only publishes a new slice every 15 minutes)
  if (host.includes("gdeltproject.org") || id.startsWith("gdelt")) {
    return true;
  }
  // Security / vulnerability databases
  if (
    id === "cisa_kev" ||
    id.startsWith("nvd_") ||
    id.startsWith("osv_") ||
    id.startsWith("cve_") ||
    id === "cccs_alerts" ||
    host === "services.nvd.nist.gov" ||
    host === "api.osv.dev"
  ) {
    return true;
  }
  // Academic, regulatory, macro feeds
  if (
    id.startsWith("arxiv") ||
    id.startsWith("pubmed") ||
    id.startsWith("sec_") ||
    id.startsWith("fred_") ||
    host === "export.arxiv.org" ||
    host === "eutils.ncbi.nlm.nih.gov" ||
    host === "data.sec.gov" ||
    host === "api.stlouisfed.org"
  ) {
    return true;
  }
  return false;
}

/**
 * CoinGecko free tier must NEVER be faster than 5 minutes.
 */
function isCoinGeckoSource(adapter) {
  const id = String(adapter?.id || "").toLowerCase();
  const host = extractHostname(adapter?.url);
  return host === "api.coingecko.com" || id.startsWith("coingecko");
}

/**
 * Compute the safe effective refresh TTL (in minutes, >= 1) for any adapter.
 */
export function getEffectiveTtlMinutes(adapter) {
  if (!adapter) return 15;
  const rawBase = Number(adapter.ttlMinutes);
  const baseTtl = Number.isFinite(rawBase) && rawBase > 0 ? rawBase : 15;
  const id = String(adapter.id || "").toLowerCase();
  const host = extractHostname(adapter.url);

  // 1. Strict sources NEVER speed up below 15 minutes (and preserve higher TTLs)
  if (isStrictSlowSource(adapter)) {
    return Math.max(15, baseTtl);
  }

  // 2. CoinGecko free tier NEVER speeds up below 5 minutes (and preserves 30/60/120m slow endpoints)
  if (isCoinGeckoSource(adapter)) {
    if (baseTtl > 15) return baseTtl;
    return Math.max(5, Math.min(baseTtl, 5));
  }

  // 3. Preserve slow sources whose adapter already specifies > 15m TTL
  if (baseTtl > 15) {
    return baseTtl;
  }

  // 4. Explicit Fast & Medium tier overrides
  if (FAST_1M_IDS.has(id)) return 1;
  if (FAST_2M_IDS.has(id)) return 2;
  if (FAST_3M_IDS.has(id)) return 3;
  if (MEDIUM_5M_IDS.has(id)) return 5;
  if (MEDIUM_8M_IDS.has(id)) return 8;
  if (MEDIUM_10M_IDS.has(id)) return 10;

  // 5. Safe host-based fallback for synthetic/new fast-tier endpoints
  if (host === "gamma-api.polymarket.com") return 5;
  if (host === "hacker-news.firebaseio.com") return 1;
  if (host === "earthquake.usgs.gov") return 1;
  if (host === "services.swpc.noaa.gov") return 1;
  if (host === "api.weather.gov") return 5;
  if (host === "data-api.binance.vision" || host === "api.coinbase.com") return 1;
  if (host === "public.api.bsky.app") return 5;

  // 6. Default: keep adapter's configured TTL (floored at 1 minute)
  return Math.max(1, baseTtl);
}

/**
 * Classify an adapter into its refresh tier:
 * - "fast":     1–3 minutes
 * - "medium":   4–10 minutes
 * - "standard": 11–30 minutes (e.g. 15m, 20m, 30m)
 * - "slow":     > 30 minutes (e.g. 60m–1440m)
 */
export function getRefreshTier(adapter) {
  const ttl = getEffectiveTtlMinutes(adapter);
  if (ttl <= 3) return "fast";
  if (ttl <= 10) return "medium";
  if (ttl <= 30) return "standard";
  return "slow";
}

// ---------------------------------------------------------------------------
// 429 / Retry-After exponential backoff helpers
// ---------------------------------------------------------------------------

/**
 * Parse an HTTP Retry-After header (delta-seconds or HTTP-date) into milliseconds.
 * Returns null if missing or unparseable.
 */
export function parseRetryAfterMs(retryAfterHeader, nowMs = Date.now()) {
  if (retryAfterHeader == null) return null;
  const raw = String(retryAfterHeader).trim();
  if (!raw) return null;

  // Delta-seconds (e.g. "120")
  if (/^\d+(\.\d+)?$/.test(raw)) {
    const secs = Number(raw);
    if (!Number.isFinite(secs) || secs < 0) return null;
    return Math.min(Math.round(secs * 1000), MAX_RETRY_AFTER_MS);
  }

  // HTTP-date (e.g. "Fri, 18 Dec 2026 22:00:00 GMT")
  const parsedMs = Date.parse(raw);
  if (!Number.isFinite(parsedMs)) return null;
  const delta = Math.max(0, parsedMs - nowMs);
  return Math.min(delta, MAX_RETRY_AFTER_MS);
}

/**
 * Determine whether an HTTP error response should trigger rate-limit backoff.
 * Triggers on HTTP 429 (always) and HTTP 503 when a Retry-After header is present.
 */
export function isRateLimitStatus(status, retryAfterHeader = null) {
  const code = Number(status);
  if (code === 429) return true;
  if (code === 503 && retryAfterHeader != null && String(retryAfterHeader).trim() !== "") {
    return true;
  }
  return false;
}

/**
 * Compute the next per-source backoff state after a 429 / 503+Retry-After response.
 * Ladder:
 *   1st consecutive 429: max(Retry-After, 5 min)
 *   2nd consecutive 429: max(Retry-After, 15 min)
 *   3rd consecutive 429: max(Retry-After, 30 min)
 *   4th+ consecutive 429: max(Retry-After, 60 min) (60 min default cap)
 */
export function computeBackoffState(prevEntry, { status = 429, retryAfter = null, nowMs = Date.now() } = {}) {
  const prevCount = Number(prevEntry?.backoffCount) || 0;
  const backoffCount = prevCount + 1;
  const stepMinutes = BACKOFF_STEPS_MINUTES[Math.min(backoffCount - 1, BACKOFF_STEPS_MINUTES.length - 1)];
  const stepMs = stepMinutes * 60 * 1000;
  const retryAfterMs = parseRetryAfterMs(retryAfter, nowMs);
  const cooldownMs = retryAfterMs != null ? Math.max(stepMs, retryAfterMs) : stepMs;

  return {
    backoffCount,
    backoffUntil: nowMs + cooldownMs,
    cooldownMs,
    lastStatus: Number(status) || 429,
  };
}

/**
 * Clean backoff fields to write back to cache on a successful 200 response.
 */
export function clearBackoffState() {
  return {
    backoffCount: 0,
    backoffUntil: 0,
    lastStatus: 200,
  };
}

/**
 * Return true if a cache entry is currently inside an active backoff cooldown window.
 */
export function isInBackoff(cacheEntry, nowMs = Date.now()) {
  const until = Number(cacheEntry?.backoffUntil || 0);
  return Number.isFinite(until) && until > nowMs;
}

// ---------------------------------------------------------------------------
// Due-source selection & telemetry
// ---------------------------------------------------------------------------

export function isAdapterLiveBrowserDirect(adapter) {
  if (!adapter) return false;
  return adapter.delivery === "browser_direct" && !isBrowserBlocked(adapter.url);
}

/**
 * Determine whether a single source is due for a live fetch at `nowMs`.
 * Always skips sources currently in 429 backoff (`nowMs < backoffUntil`).
 */
export function isSourceDue(adapter, cacheEntry, nowMs = Date.now(), { force = false, ignoreBackoff = false } = {}) {
  if (!adapter) return false;
  if (!ignoreBackoff && isInBackoff(cacheEntry, nowMs)) {
    return false;
  }
  if (force) return true;
  if (!cacheEntry?.fetchedAt) return true;
  const ttlMinutes = getEffectiveTtlMinutes(adapter);
  return !isFresh({ fetchedAt: cacheEntry.fetchedAt, ttlMinutes }, nowMs);
}

/**
 * Filter an adapter list down to ONLY the live browser-direct sources that are due now.
 */
export function selectDueAdapters(
  adapters,
  getCacheEntry,
  nowMs = Date.now(),
  { force = false, ignoreBackoff = false, includeSnapshotOnly = false } = {},
) {
  const list = Array.isArray(adapters) ? adapters : [];
  const readEntry = typeof getCacheEntry === "function" ? getCacheEntry : () => null;
  const due = [];
  for (const adapter of list) {
    if (!includeSnapshotOnly && !isAdapterLiveBrowserDirect(adapter)) continue;
    const entry = readEntry(adapter.id);
    if (isSourceDue(adapter, entry, nowMs, { force, ignoreBackoff })) {
      due.push(adapter);
    }
  }
  return due;
}

/**
 * Summarize refresh tier counts and active backoff count across all adapters.
 */
export function summarizeRefreshTiers(adapters, getCacheEntry, nowMs = Date.now()) {
  const list = Array.isArray(adapters) ? adapters : [];
  const readEntry = typeof getCacheEntry === "function" ? getCacheEntry : () => null;
  const tierCounts = { fast: 0, medium: 0, standard: 0, slow: 0 };
  const liveTierCounts = { fast: 0, medium: 0, standard: 0, slow: 0 };
  const backedOffIds = [];
  let live = 0;
  let snapshotOnly = 0;

  for (const adapter of list) {
    const tier = getRefreshTier(adapter);
    tierCounts[tier] += 1;
    if (isAdapterLiveBrowserDirect(adapter)) {
      live += 1;
      liveTierCounts[tier] += 1;
    } else {
      snapshotOnly += 1;
    }
    const entry = readEntry(adapter.id);
    if (isInBackoff(entry, nowMs)) {
      backedOffIds.push(adapter.id);
    }
  }

  return {
    total: list.length,
    live,
    snapshotOnly,
    tierCounts: liveTierCounts,
    allTierCounts: tierCounts,
    backedOffCount: backedOffIds.length,
    backedOffIds,
  };
}

/**
 * Return a bounded random stagger delay in milliseconds (default 50–350 ms).
 */
export function randomJitterMs(minMs = 50, maxMs = 350, rng = Math.random) {
  const lo = Math.max(0, Number(minMs) || 0);
  const hi = Math.max(lo, Number(maxMs) || lo);
  return Math.round(lo + rng() * (hi - lo));
}

/**
 * Yield control back to the browser main thread so user interactions (clicks,
 * typing, tab switches) stay responsive (INP < 200ms). Uses scheduler.yield()
 * when available, falling back to setTimeout(0).
 */
export function yieldToMain() {
  if (typeof globalThis !== "undefined" && globalThis.scheduler && typeof globalThis.scheduler.yield === "function") {
    return globalThis.scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Process an array in small chunks, yielding to the main thread between chunks
 * whenever the elapsed slice exceeds budgetMs (default 16ms).
 */
export async function runChunked(items, fn, { chunkSize = 40, budgetMs = 16 } = {}) {
  const list = Array.isArray(items) ? items : [];
  let sliceStart = typeof performance !== "undefined" ? performance.now() : Date.now();
  for (let i = 0; i < list.length; i++) {
    fn(list[i], i);
    if ((i + 1) % chunkSize === 0 && i + 1 < list.length) {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - sliceStart >= budgetMs) {
        await yieldToMain();
        sliceStart = typeof performance !== "undefined" ? performance.now() : Date.now();
      }
    }
  }
}
