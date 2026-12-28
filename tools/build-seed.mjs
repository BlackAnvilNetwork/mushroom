/**
 * Local snapshot job. Run with `node tools/build-seed.mjs`.
 * This is not a GitHub Action. Commit the JSON it writes, then push.
 */
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADAPTERS } from "../assets/js/adapters.js";
import { buildDigest } from "../assets/js/digest.js";
import { buildAllSeo } from "./build-seo.mjs";
import { getWasmStatus, initMushroomWasm, processSignalsWasm } from "../assets/js/mushroom-wasm.js";
import { primeSignalRanks } from "../assets/js/ranking.js";
import { sanitizeSignal } from "../assets/js/signal-hygiene.js";
import { applyClusterBoost, dedupeSignals, mapPool, materialize } from "../assets/js/util.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "data");
const REQUIRED = ["id", "title", "summary", "category", "source", "timestamp", "metrics", "tags", "soundByte"];

const GDELT_ADAPTER = {
  id: "gdelt_events_15m",
  name: "GDELT 15-minute events",
  categoryId: "world",
  categoryLabel: "World / Earth",
  kind: "event",
  delivery: "snapshot_json",
  ttlMinutes: 15,
  priority: 1,
  url: "https://data.gdeltproject.org/gdeltv2/lastupdate.txt",
};

function loadGdeltWindow() {
  const started = Date.now();
  const script = join(root, "tools", "gdelt-window.py");
  const result = spawnSync("python3", [script], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: 120000,
  });
  if (result.status !== 0) {
    console.log(`fail ${GDELT_ADAPTER.id.padEnd(28)} python exit ${result.status}  ${Date.now() - started} ms`);
    return {
      signals: [],
      health: {
        sourceId: GDELT_ADAPTER.id,
        name: GDELT_ADAPTER.name,
        status: "error",
        fetchedAt: new Date().toISOString(),
        ttlMinutes: 15,
        latencyMs: Date.now() - started,
        error: result.stderr?.slice(0, 200) || "gdelt-window failed",
        count: 0,
        delivery: "snapshot_json",
      },
      meta: null,
    };
  }
  let payload;
  try {
    payload = JSON.parse(result.stdout);
  } catch (error) {
    console.log(`fail ${GDELT_ADAPTER.id.padEnd(28)} bad json  ${Date.now() - started} ms`);
    return {
      signals: [],
      health: {
        sourceId: GDELT_ADAPTER.id,
        name: GDELT_ADAPTER.name,
        status: "error",
        fetchedAt: new Date().toISOString(),
        ttlMinutes: 15,
        latencyMs: Date.now() - started,
        error: error.message,
        count: 0,
        delivery: "snapshot_json",
      },
      meta: null,
    };
  }
  return { payload, started };
}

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

let gdeltMeta = null;
const gdeltPack = loadGdeltWindow();
if (gdeltPack.payload?.ok) {
  const fetchedAt = new Date().toISOString();
  const signals = await materialize(GDELT_ADAPTER, gdeltPack.payload.items, fetchedAt);
  const latencyMs = Date.now() - gdeltPack.started;
  console.log(`ok   ${GDELT_ADAPTER.id.padEnd(28)} ${String(signals.length).padStart(3)}  ${latencyMs} ms  window ${gdeltPack.payload.window}`);
  results.push({
    signals,
    health: {
      sourceId: GDELT_ADAPTER.id,
      name: GDELT_ADAPTER.name,
      status: "snapshot",
      fetchedAt,
      ttlMinutes: 15,
      latencyMs,
      error: null,
      count: signals.length,
      delivery: "snapshot_json",
    },
  });
  gdeltMeta = {
    window: gdeltPack.payload.window,
    window_iso: gdeltPack.payload.window_iso,
    source_url: gdeltPack.payload.source_url,
    row_count: gdeltPack.payload.row_count,
    item_count: gdeltPack.payload.item_count,
  };
} else if (gdeltPack.health) {
  results.push({ signals: [], health: gdeltPack.health });
} else if (gdeltPack.payload) {
  const latencyMs = Date.now() - gdeltPack.started;
  console.log(`fail ${GDELT_ADAPTER.id.padEnd(28)} ${gdeltPack.payload.error || "empty"}  ${latencyMs} ms`);
  results.push({
    signals: [],
    health: {
      sourceId: GDELT_ADAPTER.id,
      name: GDELT_ADAPTER.name,
      status: "error",
      fetchedAt: new Date().toISOString(),
      ttlMinutes: 15,
      latencyMs,
      error: gdeltPack.payload.error || "empty",
      count: 0,
      delivery: "snapshot_json",
    },
  });
}

const health = results.map((result) => result.health);
let signals = applyClusterBoost(dedupeSignals(results.flatMap((result) => result.signals))).map(sanitizeSignal);
signals.sort((a, b) => b.score - a.score || Date.parse(b.timestamp) - Date.parse(a.timestamp));

const wasmReady = await initMushroomWasm();
const wasmStatus = getWasmStatus();
const wasmBatch = wasmReady ? processSignalsWasm(signals, Date.now()) : null;
if (!wasmBatch) {
  primeSignalRanks(signals);
}

for (const signal of signals) {
  for (const field of REQUIRED) {
    if (signal[field] == null) throw new Error(`Signal ${signal.sourceId} missing ${field}`);
  }
  if (!Array.isArray(signal.tags)) throw new Error(`Tags not array on ${signal.sourceId}`);
}

const generatedAt = new Date().toISOString();
const digest = buildDigest(signals, health, generatedAt, ADAPTERS.length);
const ok = health.filter((row) => row.status === "ok" || row.status === "snapshot").length;
const failed = health.length - ok;
const adapterCount = ADAPTERS.length + 1;

const snapshot = {
  generated_at: generatedAt,
  generator: "tools/build-seed.mjs",
  window_minutes: 15,
  note: "Committed seed so the first paint is instant. CORS-open sources refresh in the browser on a 15-minute cache. GDELT 15-minute export events are snapshot-ingested each seed run.",
  gdelt: gdeltMeta,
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
    adapters: adapterCount,
  },
  gdelt: gdeltMeta,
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
await writeFile(join(dataDir, "seed-snapshot.json"), JSON.stringify(snapshot));
await writeFile(join(dataDir, "digest.json"), JSON.stringify(digest, null, 2));
await writeFile(join(dataDir, "manifest.json"), JSON.stringify(manifest, null, 2));
await writeFile(join(dataDir, "search-index.json"), JSON.stringify({ generated_at: generatedAt, signals: index }));

const catalog = JSON.parse(await readFile(join(dataDir, "sources-catalog.json"), "utf8"));
await writeFile(join(dataDir, "sources.json"), JSON.stringify(catalog));

const windowSlice = {
  generated_at: generatedAt,
  window_minutes: 15,
  gdelt: gdeltMeta,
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
if (gdeltMeta?.window) {
  await writeFile(join(dataDir, "windows", `${gdeltMeta.window}.json`), JSON.stringify(windowSlice, null, 2));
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

const seoRes = await buildAllSeo({ rootDir: root, signals, health, generatedAt, shareLimit: 200 });
console.log(`Generated ${seoRes.shareRes.count} share pages in s/, ${seoRes.shareRes.canonicalSignals.length} canonical signal/*/ pages, ${seoRes.hubsRes.hubCount} hub pages, ${seoRes.sitemapRes.count} sitemap URLs, hero-seed (${(seoRes.heroRes.bytes / 1024).toFixed(1)} KB), and SSR index.html`);

console.log(
  `\n${signals.length} signals · ${ok} sources ok · ${failed} failed · adapters ${adapterCount} · engine ${wasmStatus.engine}` +
    (wasmBatch ? ` (deduped=${wasmBatch.totals.deduped_count}, corrupted_future=${wasmBatch.totals.corrupted_future_count})` : "") +
    (gdeltMeta ? ` · gdelt window ${gdeltMeta.window} (${gdeltMeta.row_count} rows → ${gdeltMeta.item_count} signals)` : ""),
);
if (ok < 25) {
  console.error("Too few sources succeeded to publish a useful seed.");
  process.exit(1);
}
