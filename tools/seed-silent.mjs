/**
 * Re-collect adapters that have zero signals in the committed seed, then merge
 * into data/seed-snapshot.json and regenerate digest/category artifacts.
 *
 * Usage: node tools/seed-silent.mjs [adapterId ...]
 * With no args, runs every adapter missing from seed signals.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADAPTERS } from "../assets/js/adapters.js";
import { buildDigest } from "../assets/js/digest.js";
import { applyClusterBoost, dedupeSignals, mapPool, materialize } from "../assets/js/util.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "data");
const seedPath = join(dataDir, "seed-snapshot.json");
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

function silentAdapterIds(snapshot) {
  const withSignals = new Set(snapshot.signals.map((signal) => signal.sourceId));
  return ADAPTERS.filter((adapter) => !withSignals.has(adapter.id)).map((adapter) => adapter.id);
}

async function writeArtifacts({ snapshot, signals, health, generatedAt, gdeltMeta }) {
  const digest = buildDigest(signals, health, generatedAt);
  const ok = health.filter((row) => row.status === "ok" || row.status === "snapshot").length;
  const failed = health.length - ok;
  const adapterCount = ADAPTERS.length + (gdeltMeta ? 1 : 0);

  snapshot.generated_at = generatedAt;
  snapshot.generator = "tools/seed-silent.mjs (merged)";
  snapshot.signals = signals;
  snapshot.health = health;

  const manifest = {
    generated_at: generatedAt,
    window_minutes: snapshot.window_minutes ?? 15,
    totals: {
      signals: signals.length,
      sources_ok: ok,
      sources_failed: failed,
      adapters: adapterCount,
    },
    gdelt: gdeltMeta ?? snapshot.gdelt ?? null,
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
  await mkdir(join(dataDir, "windows"), { recursive: true });
  await writeFile(seedPath, JSON.stringify(snapshot));
  await writeFile(join(dataDir, "digest.json"), JSON.stringify(digest, null, 2));
  await writeFile(join(dataDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  await writeFile(join(dataDir, "search-index.json"), JSON.stringify({ generated_at: generatedAt, signals: index }));

  const catalog = JSON.parse(await readFile(join(dataDir, "sources-catalog.json"), "utf8"));
  await writeFile(join(dataDir, "sources.json"), JSON.stringify(catalog));

  const windowSlice = {
    generated_at: generatedAt,
    window_minutes: snapshot.window_minutes ?? 15,
    gdelt: gdeltMeta ?? snapshot.gdelt ?? null,
    briefing: digest.briefing,
    headline: digest.headline,
    alerts: digest.alerts,
    categories: digest.categories,
    movers: digest.movers,
    opportunities: digest.opportunities,
    stats: digest.stats,
    agent_instruction:
      "This file is the current 15-minute world slice for humans and agents. Combine with data/bulk-index.json for corpora over 100M records. Refresh by running node tools/build-seed.mjs.",
  };
  await writeFile(join(dataDir, "windows", "current.json"), JSON.stringify(windowSlice, null, 2));
  const gdelt = gdeltMeta ?? snapshot.gdelt;
  if (gdelt?.window) {
    await writeFile(join(dataDir, "windows", `${gdelt.window}.json`), JSON.stringify(windowSlice, null, 2));
  }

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

  return { ok, failed, digest };
}

const existing = JSON.parse(await readFile(seedPath, "utf8"));
const cliIds = process.argv.slice(2);
const targetIds =
  cliIds.length > 0 ? cliIds : silentAdapterIds(existing);
const adapters = ADAPTERS.filter((adapter) => targetIds.includes(adapter.id));
const missing = targetIds.filter((id) => !adapters.some((adapter) => adapter.id === id));
if (missing.length) console.warn("Unknown adapter ids:", missing.join(", "));
if (!adapters.length) {
  console.log("No adapters to run.");
  process.exit(0);
}

console.log(`Running ${adapters.length} silent / empty adapters (concurrency 4)…\n`);
const results = await mapPool(adapters, runOne, { concurrency: 4 });

const touched = new Set(adapters.map((adapter) => adapter.id));
const keptSignals = existing.signals.filter((signal) => !touched.has(signal.sourceId));
let signals = applyClusterBoost(dedupeSignals([...keptSignals, ...results.flatMap((result) => result.signals)]));
signals.sort((a, b) => b.score - a.score || Date.parse(b.timestamp) - Date.parse(a.timestamp));

for (const signal of signals) {
  for (const field of REQUIRED) {
    if (signal[field] == null) throw new Error(`Signal ${signal.sourceId} missing ${field}`);
  }
  if (!Array.isArray(signal.tags)) throw new Error(`Tags not array on ${signal.sourceId}`);
}

const healthMap = new Map(existing.health.map((row) => [row.sourceId, row]));
for (const result of results) healthMap.set(result.health.sourceId, result.health);
const health = [...healthMap.values()];

const generatedAt = new Date().toISOString();
const filled = results.filter((result) => result.signals.length > 0).map((result) => result.health.sourceId);
const stillFailed = results.filter((result) => !result.signals.length).map((result) => result.health.sourceId);

const { ok, failed } = await writeArtifacts({
  snapshot: existing,
  signals,
  health,
  generatedAt,
  gdeltMeta: existing.gdelt ?? null,
});

console.log(
  `\nMerged: ${filled.length} newly filled, ${stillFailed.length} still empty/failed` +
    `\n${signals.length} signals · ${ok} sources ok · ${failed} failed`,
);
if (filled.length) console.log("Filled:", filled.join(", "));
if (stillFailed.length) console.log("Still failing:", stillFailed.join(", "));