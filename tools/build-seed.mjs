/**
 * Local snapshot job. Run with `node tools/build-seed.mjs`.
 * This is not a GitHub Action. Commit the JSON it writes, then push.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADAPTERS } from "../assets/js/adapters.js";
import { buildDigest } from "../assets/js/digest.js";
import { applyClusterBoost, dedupeSignals, mapPool, materialize } from "../assets/js/util.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "data");
const REQUIRED = ["id", "title", "summary", "category", "source", "url", "timestamp", "metrics", "tags", "soundByte"];

async function runOne(adapter) {
  const started = Date.now();
  try {
    const raw = await adapter.collect();
    const fetchedAt = new Date().toISOString();
    const signals = await materialize(adapter, raw, fetchedAt);
    if (!signals.length) throw new Error("No items parsed");
    const latencyMs = Date.now() - started;
    console.log(`ok   ${adapter.id.padEnd(28)} ${String(signals.length).padStart(3)}  ${latencyMs} ms`);
    return {
      signals,
      health: {
        sourceId: adapter.id,
        name: adapter.name,
        status: adapter.delivery === "snapshot_json" ? "snapshot" : "ok",
        fetchedAt,
        ttlMinutes: adapter.ttlMinutes,
        latencyMs,
        error: null,
        count: signals.length,
        delivery: adapter.delivery,
      },
    };
  } catch (error) {
    const latencyMs = Date.now() - started;
    console.log(`fail ${adapter.id.padEnd(28)} ${error.message}  ${latencyMs} ms`);
    return {
      signals: [],
      health: {
        sourceId: adapter.id,
        name: adapter.name,
        status: "error",
        fetchedAt: new Date().toISOString(),
        ttlMinutes: adapter.ttlMinutes,
        latencyMs,
        error: error.message,
        count: 0,
        delivery: adapter.delivery,
      },
    };
  }
}

const queue = [...ADAPTERS].sort((a, b) => a.priority - b.priority);
const results = await mapPool(queue, runOne, { concurrency: 4 });
const health = results.map((result) => result.health);
let signals = applyClusterBoost(dedupeSignals(results.flatMap((result) => result.signals)));
signals.sort((a, b) => b.score - a.score || Date.parse(b.timestamp) - Date.parse(a.timestamp));

for (const signal of signals) {
  for (const field of REQUIRED) {
    if (signal[field] == null) throw new Error(`Signal ${signal.sourceId} missing ${field}`);
  }
  if (!Array.isArray(signal.tags)) throw new Error(`Tags not array on ${signal.sourceId}`);
}

const generatedAt = new Date().toISOString();
const digest = buildDigest(signals, health, generatedAt);
const ok = health.filter((row) => row.status === "ok" || row.status === "snapshot").length;
const failed = health.length - ok;

const snapshot = {
  generated_at: generatedAt,
  generator: "tools/build-seed.mjs",
  window_minutes: 15,
  note: "Committed seed so the first paint is instant. CORS-open sources refresh in the browser on a 15-minute cache.",
  signals,
  health,
};

const manifest = {
  generated_at: generatedAt,
  window_minutes: 15,
  totals: {
    signals: signals.length,
    sources_ok: ok,
    sources_failed: failed,
    adapters: ADAPTERS.length,
  },
  sources: health,
};

const index = signals.map((signal) => ({
  id: signal.id,
  title: signal.title,
  category: signal.category,
  categoryId: signal.categoryId,
  source: signal.source,
  sourceId: signal.sourceId,
  url: signal.url,
  timestamp: signal.timestamp,
  score: signal.score,
  tags: signal.tags,
}));

await mkdir(join(dataDir, "snapshots"), { recursive: true });
await mkdir(join(dataDir, "category"), { recursive: true });
await writeFile(join(dataDir, "seed-snapshot.json"), JSON.stringify(snapshot));
await writeFile(join(dataDir, "digest.json"), JSON.stringify(digest, null, 2));
await writeFile(join(dataDir, "manifest.json"), JSON.stringify(manifest, null, 2));
await writeFile(join(dataDir, "search-index.json"), JSON.stringify({ generated_at: generatedAt, signals: index }));

const catalog = JSON.parse(await readFile(join(dataDir, "sources-catalog.json"), "utf8"));
await writeFile(join(dataDir, "sources.json"), JSON.stringify(catalog));

const byCategory = new Map();
for (const signal of signals) {
  if (!byCategory.has(signal.categoryId)) byCategory.set(signal.categoryId, []);
  byCategory.get(signal.categoryId).push(signal);
}
for (const [categoryId, rows] of byCategory) {
  await writeFile(
    join(dataDir, "category", `${categoryId}.json`),
    JSON.stringify({ generated_at: generatedAt, category: categoryId, signals: rows }, null, 0),
  );
}

const bySource = new Map();
for (const signal of signals) {
  if (!bySource.has(signal.sourceId)) bySource.set(signal.sourceId, []);
  bySource.get(signal.sourceId).push(signal);
}
for (const [sourceId, rows] of bySource) {
  await writeFile(
    join(dataDir, "snapshots", `${sourceId}.json`),
    JSON.stringify({ generated_at: generatedAt, source_id: sourceId, signals: rows }),
  );
}

console.log(`\n${signals.length} signals · ${ok} sources ok · ${failed} failed · adapters ${ADAPTERS.length}`);
if (ok < 25) {
  console.error("Too few sources succeeded to publish a useful seed.");
  process.exit(1);
}
