/**
 * Mushroom PR A — Pure Deterministic Signal Hygiene, Normalization & Freshness Gate
 *
 * Shared by both Node (tools/build-seed.mjs) and browser runtime (assets/js/app.js,
 * assets/js/intelligence-badges.js).
 *
 * Design contract (Lean 4 compatible):
 * - 100% pure, deterministic, side-effect-free ES module.
 * - No implicit wall-clock reads inside core predicates (caller supplies nowMs).
 * - Explicit edge-case contracts for null, undefined, NaN, ±Infinity, sentinel zeros,
 *   non-HTTP URLs, and synthetic far-future timestamps.
 */

export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

/** Max clock skew (in ms) before an unallowlisted future timestamp is clamped. */
export const MAX_FUTURE_CLOCK_SKEW_MS = 5 * MS_PER_MINUTE;

/** Max horizon (in days) for an allowlisted future event countdown. */
export const MAX_FUTURE_COUNTDOWN_DAYS = 366;

/** Explicit sourceId allowlist for future timestamp countdown badges. */
export const FUTURE_COUNTDOWN_ALLOWLIST = new Set([
  "cisa_kev",
  "nasa_neo",
  "ll2_upcoming",
  "spacedevs_events",
  "nager_holidays_us",
  "sunrise_phoenix",
  "open_meteo_aq",
  "polymarket",
  "metaculus",
  "manifold",
  "kalshi",
]);

/** Known sources whose upstream feeds emit synthetic far-future timestamps (2027-2034). */
export const SYNTHETIC_FUTURE_BLOCKLIST = new Set([
  "ripe_atlas",
  "openalex_recent",
  "pubmed_ai",
  "pubmed_clinical_trials",
  "europe_pmc_ai",
  "openfda_drugs",
  "apple_podcasts_us",
  "cve_circl",
]);

/**
 * URL hygiene gate.
 *
 * Contract:
 * - Accepts only strings representing valid `http:` or `https:` URLs.
 * - Rejects null, non-strings, empty strings, relative paths, bare UUIDs (e.g. ashby_ramp),
 *   package names (e.g. nuget_search), and non-HTTP schemes (javascript:, data:, file:, ftp:).
 * - Returns normalized `URL.href` string or `null`.
 *
 * @param {unknown} url
 * @returns {string | null}
 */
export function sanitizeSignalUrl(url) {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      // Allow localhost only if explicitly needed? No — public intelligence links require a dotted host.
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Numeric metric sentinel / null value gate.
 *
 * Contract:
 * - Rejects null, undefined, empty/whitespace strings, booleans, objects, NaN, and ±Infinity.
 * - Converts valid numeric values via `Number(val)`.
 * - Rejects `0` when `opts.disallowZero === true`.
 * - Rejects values outside `[opts.min, opts.max]` (inclusive).
 * - Returns finite `number` or `null`.
 *
 * @param {unknown} val
 * @param {{ disallowZero?: boolean, min?: number, max?: number }} [opts]
 * @returns {number | null}
 */
export function sanitizeNumericMetric(val, opts = {}) {
  if (val === null || val === undefined || typeof val === "boolean" || typeof val === "object") {
    return null;
  }
  if (typeof val === "string" && val.trim() === "") return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  if (opts.disallowZero && n === 0) return null;
  const min = opts.min !== undefined ? opts.min : -Infinity;
  const max = opts.max !== undefined ? opts.max : Infinity;
  if (n < min || n > max) return null;
  return n;
}

/**
 * Parse a timestamp (ISO string or finite epoch ms) into epoch milliseconds.
 * Returns `null` if unparseable or non-finite.
 *
 * @param {unknown} ts
 * @returns {number | null}
 */
export function parseTimestampMs(ts) {
  if (ts === null || ts === undefined) return null;
  if (typeof ts === "number") return Number.isFinite(ts) ? ts : null;
  if (typeof ts !== "string") return null;
  const trimmed = ts.trim();
  if (!trimmed) return null;
  // Date-only YYYY-MM-DD -> interpret as UTC midnight
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00Z` : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Allowlisted future temporal countdown gate.
 *
 * Contract:
 * - Returns `true` ONLY if:
 *   1. `sourceId` is NOT in `SYNTHETIC_FUTURE_BLOCKLIST`, AND
 *   2. `sourceId` IS in `FUTURE_COUNTDOWN_ALLOWLIST` (or matches prediction market prefixes), AND
 *   3. If `nowMs` and a future `timestamp` are provided, the lead time is `> 0` and
 *      `<= MAX_FUTURE_COUNTDOWN_DAYS * MS_PER_DAY`.
 * - Explicitly blocks synthetic 2027-2034 timestamps on ripe_atlas, openfda_drugs,
 *   pubmed_ai, openalex_recent, apple_podcasts_us, cve_circl, etc.
 *
 * @param {{ sourceId?: string, source?: string, timestamp?: string | number, metrics?: Record<string, unknown> } | null | undefined} signal
 * @param {number} [nowMs]
 * @returns {boolean}
 */
export function isAllowedFutureCountdown(signal, nowMs) {
  if (!signal || typeof signal !== "object") return false;
  const sourceId = String(signal.sourceId || "").trim().toLowerCase();
  if (!sourceId || SYNTHETIC_FUTURE_BLOCKLIST.has(sourceId)) return false;

  const isAllowlisted =
    FUTURE_COUNTDOWN_ALLOWLIST.has(sourceId) ||
    /^(polymarket|metaculus|manifold|kalshi)(_|$)/.test(sourceId);
  if (!isAllowlisted) return false;

  if (nowMs !== undefined && Number.isFinite(nowMs)) {
    const tsMs = parseTimestampMs(signal.timestamp);
    if (tsMs === null) return false;
    const deltaMs = tsMs - nowMs;
    if (deltaMs <= 0) return false;
    if (deltaMs > MAX_FUTURE_COUNTDOWN_DAYS * MS_PER_DAY) return false;
  }
  return true;
}

/**
 * Parse a CISA KEV / remediation deadline (`metrics.due`, `dueDate`, `due_date`).
 *
 * Contract:
 * - Date-only strings `YYYY-MM-DD` are evaluated at end-of-day UTC (`T23:59:59Z`) so a
 *   deadline occurring on the current UTC calendar day is classified as `"due_today"`,
 *   never falsely `"overdue"`.
 * - Calendar day comparison uses UTC day floor `Math.floor(ms / MS_PER_DAY)`:
 *   - `dueDay < nowDay`  -> `status: "overdue"`, `label: "OVERDUE"`, `daysDelta < 0`
 *   - `dueDay === nowDay` -> `status: "due_today"`, `label: "DUE TODAY"`, `daysDelta === 0`
 *   - `dueDay > nowDay`  -> `status: "upcoming"`, `label: "DUE IN ${daysDelta}d"`, `daysDelta > 0`
 *
 * @param {{ metrics?: Record<string, unknown>, dueDate?: string, due_date?: string } | null | undefined} signal
 * @param {number} nowMs
 * @returns {{ status: "overdue" | "due_today" | "upcoming", dueIso: string, daysDelta: number, label: string } | null}
 */
export function parseDueDeadline(signal, nowMs) {
  if (!signal || typeof signal !== "object" || !Number.isFinite(nowMs)) return null;
  const m = signal.metrics || {};
  const raw = m.due ?? m.dueDate ?? m.due_date ?? signal.dueDate ?? signal.due_date;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  const dueIso = isDateOnly ? `${trimmed}T23:59:59Z` : trimmed;
  const dueMs = Date.parse(dueIso);
  if (!Number.isFinite(dueMs)) return null;

  const dueDay = Math.floor(dueMs / MS_PER_DAY);
  const nowDay = Math.floor(nowMs / MS_PER_DAY);
  const daysDelta = dueDay - nowDay;

  if (daysDelta < 0) {
    return { status: "overdue", dueIso, daysDelta, label: "OVERDUE" };
  }
  if (daysDelta === 0) {
    return { status: "due_today", dueIso, daysDelta: 0, label: "DUE TODAY" };
  }
  return { status: "upcoming", dueIso, daysDelta, label: `DUE IN ${daysDelta}d` };
}

/**
 * Deterministic freshness & timestamp age classification.
 *
 * Contract:
 * - Returns `null` if `ts` is unparseable or `nowMs` is non-finite.
 * - `ageMs = nowMs - tsMs`, `ageHours = ageMs / MS_PER_HOUR`.
 * - Future timestamps (`ageMs < -60_000`):
 *   - If `isAllowedFutureCountdown({ sourceId, timestamp: ts }, nowMs)` is true:
 *     returns `{ status: "future", future: true, allowedCountdown: true, stale: false, ageHours, label }`
 *     where `label` is `IN ${Math.round(hrs)}h` (< 48h) or `IN ${Math.round(hrs / 24)}d` (>= 48h).
 *   - Otherwise (blocked synthetic/unallowlisted future date):
 *     returns `{ status: "future_blocked", future: true, allowedCountdown: false, stale: false, ageHours, label: null }`.
 * - Past / current timestamps (skew within `[-60_000, 0]` clamped to `0`):
 *   - `ageHours < 6`   -> `status: "fresh"`,   `stale: false`
 *   - `ageHours < 36`  -> `status: "recent"`,  `stale: false`
 *   - `ageHours < 168` -> `status: "stale"`,   `stale: true`
 *   - `ageHours >= 168`-> `status: "archived"`,`stale: true`
 *   - `label`: `JUST NOW` (< 1m), `${Math.round(mins)}m` (< 60m), `${Math.round(hrs)}h` (< 48h), `${Math.round(hrs / 24)}d` (>= 48h).
 *
 * @param {string | number | null | undefined} ts
 * @param {number} nowMs
 * @param {string} [sourceId]
 * @returns {{ status: "fresh" | "recent" | "stale" | "archived" | "future" | "future_blocked", future: boolean, allowedCountdown: boolean, stale: boolean, ageHours: number, label: string | null } | null}
 */
export function classifyFreshness(ts, nowMs, sourceId = "") {
  if (!Number.isFinite(nowMs)) return null;
  const tsMs = parseTimestampMs(ts);
  if (tsMs === null) return null;

  const rawAgeMs = nowMs - tsMs;
  if (rawAgeMs < -MS_PER_MINUTE) {
    const aheadHours = Math.abs(rawAgeMs) / MS_PER_HOUR;
    const allowed = isAllowedFutureCountdown({ sourceId, timestamp: ts }, nowMs);
    if (!allowed) {
      return {
        status: "future_blocked",
        future: true,
        allowedCountdown: false,
        stale: false,
        ageHours: -aheadHours,
        label: null,
      };
    }
    const label = aheadHours < 48 ? `IN ${Math.max(1, Math.round(aheadHours))}h` : `IN ${Math.round(aheadHours / 24)}d`;
    return {
      status: "future",
      future: true,
      allowedCountdown: true,
      stale: false,
      ageHours: -aheadHours,
      label,
    };
  }

  const ageMs = Math.max(0, rawAgeMs);
  const ageMins = ageMs / MS_PER_MINUTE;
  const ageHours = ageMs / MS_PER_HOUR;

  let status = "fresh";
  if (ageHours >= 168) status = "archived";
  else if (ageHours >= 36) status = "stale";
  else if (ageHours >= 6) status = "recent";

  let label = "JUST NOW";
  if (ageMins >= 1 && ageMins < 60) label = `${Math.round(ageMins)}m`;
  else if (ageHours >= 1 && ageHours < 48) label = `${Math.round(ageHours)}h`;
  else if (ageHours >= 48) label = `${Math.round(ageHours / 24)}d`;

  return {
    status,
    future: false,
    allowedCountdown: false,
    stale: ageHours >= 36,
    ageHours,
    label,
  };
}

/**
 * Pure signal sanitizer for both seed ingestion (tools/build-seed.mjs) and runtime.
 * Returns a new shallow-copied signal object with sanitized URL and cleaned sentinel metrics.
 *
 * @template {Record<string, any>} T
 * @param {T} signal
 * @returns {T}
 */
/**
 * Sanitize a signal timestamp against synthetic / ahead-of-print future dates.
 *
 * Contract:
 * - Unparseable timestamps return `{ timestamp: null, wasFuture: false, rawTimestamp: ts ?? null }`.
 * - Past or current timestamps (within `MAX_FUTURE_CLOCK_SKEW_MS`) pass through unchanged.
 * - Allowlisted future countdowns (e.g. CISA KEV, SpaceDevs, prediction markets) pass through unchanged.
 * - Unallowlisted or blocklisted future timestamps (e.g. PubMed 2027 cover dates, Europe PMC,
 *   OpenAlex, RIPE Atlas 2034) are clamped to `fetchedAt` (when valid & non-future) or `nowMs`.
 *
 * @param {unknown} ts
 * @param {number} [nowMs]
 * @param {{ sourceId?: string, fetchedAt?: string | number | null, fallbackToNow?: boolean }} [opts]
 * @returns {{ timestamp: string | null, wasFuture: boolean, rawTimestamp: string | null }}
 */
export function sanitizeSignalTimestamp(ts, nowMs = Date.now(), opts = {}) {
  const effectiveNowMs =
    typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 1_000_000_000_000
      ? nowMs
      : Date.now();
  const tsMs = parseTimestampMs(ts);
  if (tsMs === null) {
    return { timestamp: null, wasFuture: false, rawTimestamp: ts == null ? null : String(ts) };
  }
  if (tsMs <= effectiveNowMs + MAX_FUTURE_CLOCK_SKEW_MS) {
    return {
      timestamp: typeof ts === "string" ? ts : new Date(tsMs).toISOString(),
      wasFuture: false,
      rawTimestamp: null,
    };
  }
  const sourceId = String(opts.sourceId || "").trim().toLowerCase();
  if (isAllowedFutureCountdown({ sourceId, timestamp: ts }, effectiveNowMs)) {
    return {
      timestamp: typeof ts === "string" ? ts : new Date(tsMs).toISOString(),
      wasFuture: false,
      rawTimestamp: null,
    };
  }
  const fetchedMs = parseTimestampMs(opts.fetchedAt);
  if (fetchedMs !== null && fetchedMs <= effectiveNowMs + MAX_FUTURE_CLOCK_SKEW_MS) {
    return {
      timestamp: new Date(fetchedMs).toISOString(),
      wasFuture: true,
      rawTimestamp: String(ts),
    };
  }
  const fallbackIso = opts.fallbackToNow === false ? null : new Date(effectiveNowMs).toISOString();
  return {
    timestamp: fallbackIso,
    wasFuture: true,
    rawTimestamp: String(ts),
  };
}

export function sanitizeSignal(signal, nowMs) {
  if (!signal || typeof signal !== "object") return signal;
  // Guard against Array.prototype.map passing the numeric index (0, 1, 2...) as the 2nd arg.
  const effectiveNowMs =
    typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 1_000_000_000_000
      ? nowMs
      : Date.now();
  const cleanUrl = sanitizeSignalUrl(signal.url);
  const src = String(signal.sourceId || "").toLowerCase();
  let metrics = signal.metrics;

  if (metrics && typeof metrics === "object") {
    let changed = false;
    const next = { ...metrics };
    if (src === "himalayas_jobs") {
      if (next.min_salary === 0 || (typeof next.min_salary === "number" && next.min_salary < 1000)) {
        next.min_salary = null;
        changed = true;
      }
      if (next.max_salary === 0 || (typeof next.max_salary === "number" && next.max_salary < 1000)) {
        next.max_salary = null;
        changed = true;
      }
    }
    if (changed) metrics = next;
  }

  const tsCheck = sanitizeSignalTimestamp(signal.timestamp, effectiveNowMs, {
    sourceId: src,
    fetchedAt: signal.fetchedAt || signal.fetched_at || null,
  });

  if (cleanUrl === signal.url && metrics === signal.metrics && !tsCheck.wasFuture) return signal;
  const out = { ...signal, url: cleanUrl, metrics };
  if (tsCheck.wasFuture && tsCheck.timestamp) {
    out.timestamp = tsCheck.timestamp;
    if (!out.rawTimestamp && tsCheck.rawTimestamp) out.rawTimestamp = tsCheck.rawTimestamp;
    out.timestampClamped = true;
  }
  return out;
}
