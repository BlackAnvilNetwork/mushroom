#!/usr/bin/env node
// Independent local refresh. Only writes the supplemental snapshot.
import { readFile, rename, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { GLOBAL_ADAPTERS } from "../assets/js/adapters-global.js";
import { OBSERVATION_ADAPTERS } from "../assets/js/adapters-observations.js";
import { materialize, mapPool } from "../assets/js/util.js";
import { sanitizeSignal, sanitizeSignalUrl } from "../assets/js/signal-hygiene.js";

const output = new URL("../data/global-sources-snapshot.json", import.meta.url);

export async function collectGlobalSources(adapters, previous = {}) {
  if (new Set(adapters.map(a => a.id)).size !== adapters.length) throw new Error("Duplicate source ID");
  const rows = await mapPool(adapters, async adapter => {
    const started = Date.now();
    const base = { sourceId: adapter.id, name: adapter.name, categoryId: adapter.categoryId,
      ttlMinutes: adapter.ttlMinutes, delivery: "snapshot_json", url: adapter.url };
    try {
      const raw = await adapter.collect();
      const fetchedAt = new Date().toISOString();
      // Do not let the general normalizer fill missing publication dates with fetch time.
      const valid = raw.filter(s => s?.title?.trim() && sanitizeSignalUrl(s.url) &&
        Number.isFinite(Date.parse(s.timestamp)) && Date.parse(s.timestamp) <= Date.parse(fetchedAt));
      if (!valid.length) throw new Error("No dated observations with valid links");
      const normalized = await materialize({ ...adapter, delivery: "snapshot_json" }, valid, fetchedAt);
      const metadata = new Map(valid.map(s => [s.url, s]));
      const signals = normalized.map(row => {
        const record = metadata.get(row.url);
        return sanitizeSignal({ ...row, language: record?.language || adapter.language || null,
          providerFamily: record?.providerFamily || adapter.providerFamily || new URL(adapter.url).hostname });
      });
      if (!signals.length || signals.some(s => !s.url || s.sourceId !== adapter.id || !Number.isFinite(s.score))) {
        throw new Error("Invalid normalized observations");
      }
      return { signals, health: { ...base, fetchedAt, attemptedAt: fetchedAt, status: "snapshot",
        count: signals.length, skipped: raw.length - signals.length, latencyMs: Date.now() - started, error: null } };
    } catch (error) {
      const prior = previous.health?.find(h => h.sourceId === adapter.id && h.url === adapter.url);
      const signals = prior?.fetchedAt ? previous.signals.filter(s => s.sourceId === adapter.id && s.fetchedAt === prior.fetchedAt) : [];
      return { signals, health: { ...base, fetchedAt: signals.length ? prior.fetchedAt : null,
        attemptedAt: new Date().toISOString(), status: signals.length ? "degraded" : "error", count: signals.length,
        latencyMs: Date.now() - started, error: String(error.message || error).slice(0, 150) } };
    }
  }, { concurrency: 4 });
  return { generated_at: new Date().toISOString(), generator: "tools/build-global-sources.mjs",
    health: rows.map(r => r.health), signals: rows.flatMap(r => r.signals) };
}

async function main() {
  const previous = await readFile(output, "utf8").then(JSON.parse).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return {};
  });
  const snapshot = await collectGlobalSources([...GLOBAL_ADAPTERS, ...OBSERVATION_ADAPTERS], previous);
  for (const row of snapshot.health) console.log(row.status, row.sourceId, row.count, row.error || "");
  if (!snapshot.health.some(r => r.status === "snapshot")) throw new Error("All refreshes failed. Existing snapshot unchanged.");
  const tmp = new URL(output.href + "." + process.pid + ".tmp");
  await writeFile(tmp, JSON.stringify(snapshot, null, 2) + "\n");
  await rename(tmp, output);
  if (snapshot.health.some(r => r.status !== "snapshot")) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
