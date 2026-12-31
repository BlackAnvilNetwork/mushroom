import { sanitizeSignal } from "./signal-hygiene.js";

// Snapshot generation time is not a freshness clock. Each source can have a
// different last success when a supplemental collection partially fails.
export function hydrateGlobalSnapshot(snapshot, bySource, health, allowedIds, now = Date.now()) {
  if (!Array.isArray(snapshot?.health) || !Array.isArray(snapshot?.signals)) return 0;
  let changed = 0;
  for (const row of snapshot.health) {
    if (!row || !allowedIds.has(row.sourceId)) continue;
    const id = row.sourceId;
    const previous = bySource.get(id) || [];
    const fetched = Date.parse(row.fetchedAt);
    if (row.status === "error" && !previous.length && !health.has(id)) {
      health.set(id, row);
      continue;
    }
    if (!["snapshot", "degraded"].includes(row.status) || !Number.isFinite(fetched) || fetched > now) continue;
    const prior = Math.max(Date.parse(health.get(id)?.fetchedAt) || 0,
      ...previous.map(s => Date.parse(s.fetchedAt) || 0));
    if (previous.length && fetched <= prior) continue;
    const signals = snapshot.signals.filter(s => s?.sourceId === id).map(s => sanitizeSignal(s, now));
    if (!signals.length || signals.length !== row.count || signals.some(s => !s.url || !s.id ||
        !s.title || s.fetchedAt !== row.fetchedAt || !Number.isFinite(Date.parse(s.timestamp)))) continue;
    bySource.set(id, signals);
    health.set(id, row);
    changed++;
  }
  return changed;
}
