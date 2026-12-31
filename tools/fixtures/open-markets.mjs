// Reuse historical questions for isolated matching tests with explicit synthetic timing.
// Production code must never extend snapshot eligibility this way.
export function openMarkets(rows, now = Date.now()) {
  return rows.map(m => ({ ...m, status: "open", quoteAsOf: new Date(now).toISOString(),
    closeTime: new Date(now + 86400000).toISOString(), quoteSource: "test" }));
}
