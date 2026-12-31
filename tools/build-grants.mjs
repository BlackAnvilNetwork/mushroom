/**
 * Local Grants desk snapshot. Run with `node tools/build-grants.mjs`.
 * This is not a GitHub Action. Commit the JSON it writes under data/grants/.
 * A source that fails keeps its previous snapshot.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { collectSource, DEFAULT_GRANT_FILTERS, filterGrants, GRANT_SOURCES, mergeGrantSources } from "../assets/js/grants-data.js";
import { mapPool } from "../assets/js/util.js";
import { FRANKFURTER_V2_RATES, parseFrankfurterLatest } from "../assets/js/frankfurter.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "data", "grants");

async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

export function compactGrant(g) {
  const { source, sourceId, ...rest } = g;
  return rest;
}

export async function buildGrants({ only = null } = {}) {
  await mkdir(dir, { recursive: true });
  const prevIndex = await readJson(join(dir, "index.json"));
  const nowMs = Date.now();
  const bySource = new Map();
  const health = [];
  await mapPool(GRANT_SOURCES, async (source, i) => {
    const file = join(dir, source.id + ".json");
    const prev = await readJson(file);
    if (only && !only.includes(source.id) && prev) {
      bySource.set(source.id, prev.grants.map((g) => ({ ...g, sourceId: source.id, source: source.name })));
      health[i] = prevIndex?.sources?.find((s) => s.id === source.id);
      return;
    }
    const started = Date.now();
    const base = { id: source.id, name: source.name, region: source.region, delivery: source.delivery, home: source.home, license: source.license };
    try {
      const hidden = [];
      const grants = await collectSource(source, { full: true, nowMs, onHidden: (k) => hidden.push(k), onProgress: (m) => console.log("     " + m) });
      const fetchedAt = new Date().toISOString();
      await writeFile(file, JSON.stringify({ generated_at: fetchedAt, source_id: source.id, ...(hidden.length ? { hidden } : {}), grants: grants.map(compactGrant) }) + "\n");
      bySource.set(source.id, grants);
      health[i] = { ...base, status: "ok", fetchedAt, count: grants.length, error: null };
      console.log(`ok   ${source.id.padEnd(24)} ${String(grants.length).padStart(5)}  ${Date.now() - started} ms`);
    } catch (error) {
      const grants = (prev?.grants || []).map((g) => ({ ...g, sourceId: source.id, source: source.name }));
      bySource.set(source.id, grants);
      health[i] = { ...base, status: prev ? "stale" : "error", fetchedAt: prev?.generated_at || null, count: grants.length, error: error.message };
      console.log(`fail ${source.id.padEnd(24)} ${error.message}`);
    }
  }, { concurrency: 3 });

  const all = mergeGrantSources(bySource, nowMs);
  const currencies = [...new Set(all.map((g) => g.currency).filter((c) => c && c !== "USD"))];
  let rates = prevIndex?.fx?.rates || {};
  let fxDate = prevIndex?.fx?.date || null;
  try {
    const res = await fetch(`${FRANKFURTER_V2_RATES}?base=USD&quotes=${currencies.join(",")}`, { signal: AbortSignal.timeout(20000) });
    const parsed = parseFrankfurterLatest(await res.json());
    if (parsed.size) {
      rates = Object.fromEntries([...parsed].map(([c, v]) => [c, v.rate]));
      fxDate = [...parsed.values()][0].date;
    }
  } catch (error) {
    console.log("fx   kept previous rates: " + error.message);
  }
  const regions = {};
  for (const g of all) regions[g.region] = (regions[g.region] || 0) + 1;
  const featured = filterGrants(all, DEFAULT_GRANT_FILTERS, { nowMs, rates }).slice(0, 6);
  const index = {
    generated_at: new Date(nowMs).toISOString(),
    total: all.length,
    regions,
    fx: { base: "USD", date: fxDate, rates },
    sources: health.filter(Boolean),
    featured,
  };
  await writeFile(join(dir, "index.json"), JSON.stringify(index, null, 1) + "\n");
  console.log(`total ${all.length} grants`, regions);
  return index;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv[2] ? process.argv[2].split(",") : null;
  await buildGrants({ only });
}
