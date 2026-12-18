/**
 * Mushroom PR A — Pure Deterministic Per-Cohort Robust Statistics (Median / MAD)
 *
 * Design contract (Lean 4 compatible):
 * - 100% pure, deterministic, side-effect-free ES module.
 * - Uses standard normal-consistency constant 0.6744897501960817 = Phi^{-1}(0.75)
 *   for robust z-score: z = 0.6744897501960817 * (x - median) / MAD.
 * - Explicit edge-case contracts for empty arrays, non-finite values, MAD === 0,
 *   and small cohorts (n < MIN_COHORT_SIZE = 5).
 */

/** Standard normal consistency factor Phi^{-1}(0.75) ≈ 0.6744897501960817. */
export const MAD_SCALE_CONSTANT = 0.6744897501960817;

/** Minimum cohort size required before emitting a robust z-score. */
export const MIN_COHORT_SIZE = 5;

/** Canonical homogeneous signal cohorts. */
export const COHORTS = Object.freeze([
  "crypto_spot",
  "crypto_top100",
  "equities_macro",
  "social_velocity",
  "earth_seismic",
  "cyber_vuln",
  "general_news",
]);

/**
 * Filter an iterable to finite numbers sorted in ascending numeric order.
 *
 * @param {Iterable<unknown>} values
 * @returns {number[]}
 */
export function sortedFinite(values) {
  if (!values) return [];
  const out = [];
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v)) out.push(v);
  }
  out.sort((a, b) => a - b);
  return out;
}

/**
 * Sample median of finite numeric values.
 *
 * Contract:
 * - Filters out non-finite values.
 * - Empty input -> `null`.
 * - Odd length n -> `sorted[(n - 1) / 2]`.
 * - Even length n -> `(sorted[n / 2 - 1] + sorted[n / 2]) / 2`.
 *
 * @param {Iterable<unknown>} values
 * @returns {number | null}
 */
export function median(values) {
  const s = sortedFinite(values);
  const n = s.length;
  if (n === 0) return null;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Median Absolute Deviation (MAD) around `med`.
 *
 * Contract:
 * - Filters out non-finite values.
 * - If no finite values or `med` is null/non-finite -> `null`.
 * - Returns `median(|x_i - med|)` (always `>= 0`).
 *
 * @param {Iterable<unknown>} values
 * @param {number | null} [med]
 * @returns {number | null}
 */
export function mad(values, med = undefined) {
  const s = sortedFinite(values);
  if (s.length === 0) return null;
  const m = med !== undefined ? med : median(s);
  if (m === null || !Number.isFinite(m)) return null;
  const devs = s.map((x) => Math.abs(x - m));
  return median(devs);
}

/**
 * Robust modified z-score using median and MAD.
 *
 * Contract:
 * - Formula: `z = 0.6744897501960817 * (value - med) / madVal`.
 * - Returns `null` if `value`, `med`, or `madVal` is non-finite, or `madVal < 0`,
 *   or `cohortSize < MIN_COHORT_SIZE` (5).
 * - Zero-MAD fallback: if `madVal === 0`, returns `0` when `value === med`, else `null`
 *   (never divides by zero or produces Infinity/NaN).
 *
 * @param {number} value
 * @param {number | null} med
 * @param {number | null} madVal
 * @param {number} [cohortSize]
 * @returns {number | null}
 */
export function robustZScore(value, med, madVal, cohortSize = MIN_COHORT_SIZE) {
  if (
    !Number.isFinite(value) ||
    med === null || !Number.isFinite(med) ||
    madVal === null || !Number.isFinite(madVal) ||
    madVal < 0 ||
    !Number.isFinite(cohortSize) ||
    cohortSize < MIN_COHORT_SIZE
  ) {
    return null;
  }
  if (madVal === 0) {
    return value === med ? 0 : null;
  }
  return (MAD_SCALE_CONSTANT * (value - med)) / madVal;
}

/**
 * Midpoint percentile rank of `value` within an ascending sorted finite array.
 *
 * Contract:
 * - Empty array or non-finite `value` -> `null`.
 * - Formula: `100 * (countLess + 0.5 * countEqual) / n`, in `[0, 100]`.
 *
 * @param {number} value
 * @param {number[]} sortedValues
 * @returns {number | null}
 */
export function percentileRank(value, sortedValues) {
  if (!Number.isFinite(value) || !Array.isArray(sortedValues) || sortedValues.length === 0) {
    return null;
  }
  let less = 0;
  let equal = 0;
  for (let i = 0; i < sortedValues.length; i += 1) {
    const v = sortedValues[i];
    if (v < value) less += 1;
    else if (v === value) equal += 1;
    else break;
  }
  return ((less + 0.5 * equal) / sortedValues.length) * 100;
}

/**
 * Compute full robust baseline statistics for a numeric series.
 *
 * @param {Iterable<unknown>} values
 * @returns {{ n: number, median: number | null, mad: number | null, p90: number | null, sorted: number[] }}
 */
export function computeCohortStats(values) {
  const sorted = sortedFinite(values);
  const n = sorted.length;
  if (n === 0) return { n: 0, median: null, mad: null, p90: null, sorted };
  const med = median(sorted);
  const madVal = mad(sorted, med);
  const p90Idx = Math.min(n - 1, Math.floor(0.9 * (n - 1)));
  return { n, median: med, mad: madVal, p90: sorted[p90Idx], sorted };
}

/**
 * Deterministic cohort assignment partitioning signals into homogeneous pools.
 *
 * Ensures crypto Top 100 is scored against crypto, seismic against seismic, cyber
 * against cyber, and social velocity is NEVER mixed into financial return pools.
 *
 * @param {Record<string, any> | null | undefined} signal
 * @returns {"crypto_spot" | "crypto_top100" | "equities_macro" | "social_velocity" | "earth_seismic" | "cyber_vuln" | "general_news"}
 */
export function assignCohort(signal) {
  if (!signal || typeof signal !== "object") return "general_news";
  const src = String(signal.sourceId || "").trim().toLowerCase();

  // 1. Crypto Top 100 (market-cap ranked coin table or top-100 feeds)
  if (
    src === "crypto_top100" ||
    src === "coingecko_top100" ||
    src === "coinlore_tickers" ||
    (signal.market_cap != null && signal.change_24h != null && signal.symbol != null)
  ) {
    return "crypto_top100";
  }

  // 2. Seismic (strictly earthquake sources)
  if (/^(usgs_(all|comcat|m\d|sig)|quake_emsc|emsc_)/.test(src)) {
    return "earth_seismic";
  }

  // 3. Cyber vulnerabilities & advisories
  if (
    /^(cisa_kev|nvd_|euvd_|osv_|msrc_|github_advisories|cccs_|cve_|feodo_|urlhaus_|sans_isc_)/.test(src)
  ) {
    return "cyber_vuln";
  }

  // 4. Crypto spot / DeFi / on-chain feeds
  if (
    /^(binance_|coinbase_|kraken_|gemini_|bitstamp_|deribit_|okx_|defillama_|coingecko_|coinpaprika_|alternative_fng|mempool_|blockchain_|etherscan_|dexscreener_|cryptopanic_|coindesk|cointelegraph)/.test(
      src
    )
  ) {
    return "crypto_spot";
  }

  // 5. Equities, FX, rates & macroeconomics
  if (
    /^(bls_|treasury_|ecb_|fred_|worldbank_|imf_|sec_|frankfurter_|stooq_|yahoo_|marketwatch_|ecb_data|fx_|oecd_)/.test(
      src
    )
  ) {
    return "equities_macro";
  }

  // 6. Social & attention velocity feeds
  if (
    /^(hn_|news_hn_|mastodon_|reddit_|lemmy_|lobsters|bluesky|bsky_|wiki_trend_|wikipedia_pageviews_|hf_|github_trending|producthunt|devto_|slashdot)/.test(
      src
    )
  ) {
    return "social_velocity";
  }

  return "general_news";
}

/**
 * Extract the primary velocity scalar for a social/attention signal.
 * Returns `null` if no finite positive attention metric exists.
 *
 * @param {Record<string, any> | null | undefined} signal
 * @returns {number | null}
 */
export function extractSocialVelocity(signal) {
  const m = signal?.metrics || {};
  const candidates = [
    m.velocity,
    m.uses,
    m.accounts,
    m.trending,
    m.points,
    m.score,
    m.upvotes,
    m.comments,
    m.views,
    m.downloads,
    m.likes,
    m.stars,
    m.shares_7d,
  ];
  for (const c of candidates) {
    if (typeof c === "number" && Number.isFinite(c) && c > 0) return c;
  }
  return null;
}

/**
 * Build per-cohort robust baselines across an entire signal array.
 *
 * @param {Array<Record<string, any>>} signals
 * @returns {Record<string, { count: number, returnStats: ReturnType<typeof computeCohortStats>, velocityStats: ReturnType<typeof computeCohortStats>, magnitudeStats: ReturnType<typeof computeCohortStats>, scoreStats: ReturnType<typeof computeCohortStats> }>}
 */
export function buildCohortBaselines(signals = []) {
  const buckets = {};
  for (const c of COHORTS) {
    buckets[c] = { count: 0, returns: [], velocities: [], magnitudes: [], scores: [] };
  }

  for (const s of signals) {
    const cohort = assignCohort(s);
    const b = buckets[cohort];
    b.count += 1;

    const m = s?.metrics || {};
    if (cohort === "crypto_top100" || cohort === "crypto_spot" || cohort === "equities_macro") {
      const chg = s?.change_24h ?? m.change_pct ?? m.change_24h_pct ?? m.change_24h;
      if (typeof chg === "number" && Number.isFinite(chg) && Math.abs(chg) < 500) {
        b.returns.push(chg);
      }
    }
    if (cohort === "social_velocity") {
      const vel = extractSocialVelocity(s);
      if (vel !== null) b.velocities.push(vel);
    }
    if (cohort === "earth_seismic") {
      const mag = m.magnitude ?? m.mag;
      if (typeof mag === "number" && Number.isFinite(mag)) b.magnitudes.push(mag);
    }
    const sc = s?.score;
    if (typeof sc === "number" && Number.isFinite(sc)) b.scores.push(sc);
  }

  const baselines = {};
  for (const c of COHORTS) {
    const b = buckets[c];
    baselines[c] = {
      count: b.count,
      returnStats: computeCohortStats(b.returns),
      velocityStats: computeCohortStats(b.velocities),
      magnitudeStats: computeCohortStats(b.magnitudes),
      scoreStats: computeCohortStats(b.scores),
    };
  }
  return baselines;
}
