/**
 * Frankfurter FX (v2 API) helpers.
 *
 * api.frankfurter.app now 301-redirects to api.frankfurter.dev/v1 without an
 * Access-Control-Allow-Origin header, so browsers fail the request on CORS.
 * v1 on api.frankfurter.dev still works but sends a `deprecation` header that
 * points at v2. v2 answers 200 with `access-control-allow-origin: *`.
 *
 * v2 returns a flat array: [{ date, base, quote, rate }, ...].
 * v1 returned an object: { base, date, rates: { EUR: 0.93, ... } } for latest,
 * and { rates: { "2026-07-31": { EUR: 0.87 }, ... } } for a range.
 * The parsers below accept both so a cached or proxied v1 body still works.
 */

export const FRANKFURTER_HOME = "https://frankfurter.dev/";
export const FRANKFURTER_V2_RATES = "https://api.frankfurter.dev/v2/rates";

export const FRANKFURTER_MAJORS = ["EUR", "GBP", "JPY", "CHF", "CAD", "SEK", "AUD", "CNY", "INR", "MXN", "BRL"];

/** Latest rates for one base, optionally limited to a list of quote currencies. */
export function frankfurterLatestUrl(base = "USD", quotes = []) {
  const params = new URLSearchParams({ base });
  if (quotes.length) params.set("quotes", quotes.join(","));
  return `${FRANKFURTER_V2_RATES}?${params.toString()}`;
}

/** Daily range for one base/quote pair, inclusive ISO dates (YYYY-MM-DD). */
export function frankfurterRangeUrl(from, to, base = "USD", quote = "EUR") {
  const params = new URLSearchParams({ base, quotes: quote, from, to });
  return `${FRANKFURTER_V2_RATES}?${params.toString()}`;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function positiveNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Parse a v2 (or legacy v1) range response into sorted [{ t, v }] points for one quote.
 * Rows for other quotes are dropped. Duplicate dates keep the last row.
 */
export function parseFrankfurterSeries(json, quote = "EUR") {
  const byDay = new Map();
  if (Array.isArray(json)) {
    for (const row of json) {
      if (!row || typeof row !== "object") continue;
      if (row.quote != null && String(row.quote).toUpperCase() !== quote.toUpperCase()) continue;
      const t = String(row.date || "");
      const v = positiveNumber(row.rate);
      if (!ISO_DAY.test(t) || v == null) continue;
      byDay.set(t, v);
    }
  } else if (json && typeof json === "object" && json.rates && typeof json.rates === "object") {
    for (const [t, rates] of Object.entries(json.rates)) {
      const v = positiveNumber(rates && typeof rates === "object" ? rates[quote] : undefined);
      if (!ISO_DAY.test(t) || v == null) continue;
      byDay.set(t, v);
    }
  }
  return [...byDay.entries()]
    .map(([t, v]) => ({ t, v }))
    .sort((a, b) => a.t.localeCompare(b.t));
}

/**
 * Parse a v2 (or legacy v1) latest response into a Map of quote -> { rate, date }.
 * When a quote appears more than once, the most recent date wins.
 */
export function parseFrankfurterLatest(json) {
  const out = new Map();
  if (Array.isArray(json)) {
    for (const row of json) {
      if (!row || typeof row !== "object" || row.quote == null) continue;
      const code = String(row.quote).toUpperCase();
      const rate = positiveNumber(row.rate);
      if (rate == null) continue;
      const date = ISO_DAY.test(String(row.date || "")) ? String(row.date) : null;
      const prev = out.get(code);
      if (prev && prev.date && date && date < prev.date) continue;
      out.set(code, { rate, date: date || prev?.date || null });
    }
  } else if (json && typeof json === "object" && json.rates && typeof json.rates === "object") {
    const date = ISO_DAY.test(String(json.date || "")) ? String(json.date) : null;
    for (const [code, value] of Object.entries(json.rates)) {
      const rate = positiveNumber(value);
      if (rate == null) continue;
      out.set(String(code).toUpperCase(), { rate, date });
    }
  }
  return out;
}

/**
 * Build the Frankfurter adapter signals from a latest response.
 * Keeps the exact shape stats.js, observatory.js, digest.js and app.js read:
 * title "USD/<CODE>", metrics { pair: "USD/<CODE>", rate }, timestamp "<date>T16:00:00Z", key <CODE>.
 */
export function frankfurterSignals(json, majors = FRANKFURTER_MAJORS) {
  const latest = parseFrankfurterLatest(json);
  const fallbackDate =
    [...latest.values()].map((row) => row.date).filter(Boolean).sort().at(-1) ||
    new Date().toISOString().slice(0, 10);
  return majors
    .filter((code) => latest.has(code))
    .map((code) => {
      const { rate, date } = latest.get(code);
      const day = date || fallbackDate;
      return {
        title: `USD/${code}`,
        summary: `1 USD buys ${rate} ${code} (ECB fixing ${day}).`,
        soundByte: `USD/${code} ${rate} on the ${day} ECB fixing.`,
        url: FRANKFURTER_HOME,
        timestamp: `${day}T16:00:00Z`,
        tags: [code, "fx"],
        kind: "metric",
        metrics: { pair: `USD/${code}`, rate },
        key: code,
      };
    });
}
