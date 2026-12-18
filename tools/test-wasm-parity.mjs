import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getWasmStatus,
  initMushroomWasm,
  isWasmReady,
  processCryptoWasm,
  processSignalsWasm,
} from "../assets/js/mushroom-wasm.js";
import {
  rankCrypto,
  rankCryptoBatch,
  rankCryptoJs,
  rankSignal,
  rankSignalJs,
} from "../assets/js/ranking.js";
import { sanitizeSignal, sanitizeSignalUrl } from "../assets/js/signal-hygiene.js";
import { resolvePublisherFamily } from "../assets/js/entity-registry.js";
import { detectSignalType } from "../assets/js/intelligence-badges.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const golden = JSON.parse(await readFile(join(root, "tools/fixtures/pr-a-golden.json"), "utf8"));
const seed = JSON.parse(await readFile(join(root, "data/seed-snapshot.json"), "utf8"));
const cryptoData = JSON.parse(await readFile(join(root, "data/crypto-top100.json"), "utf8"));

const REF_NOW_MS = Date.parse(golden.referenceNowIso);

test("WASM core loads cleanly in Node via universal ES loader", async () => {
  const ready = await initMushroomWasm();
  assert.equal(ready, true, "initMushroomWasm() should resolve true");
  assert.equal(isWasmReady(), true, "isWasmReady() should be true");
  const st = getWasmStatus();
  assert.equal(st.engine, "mushroom-wasm-v1");
  assert.equal(st.error, null);
  assert.ok(typeof st.loadMs === "number" && st.loadMs >= 0);
  console.log(`  [wasm] loaded in ${st.loadMs} ms (engine=${st.engine})`);
});

test("WASM matches PR A golden URL hygiene fixtures (9/9)", () => {
  const inputs = golden.urlHygiene.map((row, idx) => ({
    id: `url-${idx}`,
    sourceId: "custom_feed",
    title: "URL test",
    url: row.input,
    timestamp: golden.referenceNowIso,
  }));
  const batch = processSignalsWasm(inputs, REF_NOW_MS);
  assert.ok(batch, "WASM batch should succeed");
  const byId = new Map(batch.signals.map((s) => [s.id, s]));

  for (let i = 0; i < golden.urlHygiene.length; i++) {
    const row = golden.urlHygiene[i];
    const proc = byId.get(`url-${i}`);
    assert.equal(
      proc.valid_http_url,
      row.expected !== null,
      `URL hygiene mismatch for ${JSON.stringify(row.input)}`
    );
  }
});

test("WASM matches PR A golden future countdown allowlist & blocklist (12/12)", () => {
  const inputs = golden.futureCountdowns.map((row, idx) => ({
    id: `fut-${idx}`,
    sourceId: row.sourceId,
    title: "Future timestamp test",
    url: "https://example.com/item",
    timestamp: row.timestamp,
  }));
  const batch = processSignalsWasm(inputs, REF_NOW_MS);
  assert.ok(batch);
  const byId = new Map(batch.signals.map((s) => [s.id, s]));

  for (let i = 0; i < golden.futureCountdowns.length; i++) {
    const row = golden.futureCountdowns[i];
    const proc = byId.get(`fut-${i}`);
    const expectedState = row.expected ? "upcoming" : "corrupted_future";
    assert.equal(
      proc.timestamp_state.state,
      expectedState,
      `Future gate mismatch for ${row.sourceId} @ ${row.timestamp}`
    );
    if (!row.expected) {
      assert.equal(proc.breakdown.freshness, 0, `Blocked future date must get 0 freshness (${row.sourceId})`);
    }
  }
});

test("WASM matches PR A golden publisher-family fixtures (8/8)", () => {
  const inputs = golden.publisherFamilies.map((row, idx) => ({
    id: `pub-${idx}`,
    sourceId: row.signal.sourceId,
    title: "Publisher test",
    url: row.signal.url,
    timestamp: golden.referenceNowIso,
  }));
  const batch = processSignalsWasm(inputs, REF_NOW_MS);
  assert.ok(batch);
  const byId = new Map(batch.signals.map((s) => [s.id, s]));

  for (let i = 0; i < golden.publisherFamilies.length; i++) {
    const row = golden.publisherFamilies[i];
    const proc = byId.get(`pub-${i}`);
    assert.equal(
      proc.canonical_publisher,
      row.expected,
      `Publisher family mismatch for ${row.signal.sourceId} / ${row.signal.url}`
    );
  }
});

test("WASM matches PR A golden classifier invariants (9/9)", () => {
  const inputs = golden.classifierInvariants.map((row, idx) => ({
    id: `cls-${idx}`,
    ...row.signal,
    url: "https://example.com/item",
    timestamp: golden.referenceNowIso,
  }));
  const batch = processSignalsWasm(inputs, REF_NOW_MS);
  assert.ok(batch);
  const byId = new Map(batch.signals.map((s) => [s.id, s]));

  for (let i = 0; i < golden.classifierInvariants.length; i++) {
    const row = golden.classifierInvariants[i];
    const proc = byId.get(`cls-${i}`);
    assert.equal(
      proc.signal_type,
      row.expectedType,
      `Classifier mismatch for ${row.signal.sourceId}: got ${proc.signal_type}, expected ${row.expectedType}`
    );
  }
});

test("WASM & JS fallback enforce dedup idempotence, deterministic order, score bounds, and empty crypto null", () => {
  // Dedup & deterministic ordering
  const dupInputs = [
    { id: "sig-b", sourceId: "usgs_all_day", title: "M 5.4 - Alaska", url: "https://earthquake.usgs.gov/earthquakes/eventpage/ak123", timestamp: golden.referenceNowIso },
    { id: "sig-a", sourceId: "usgs_all_week", title: "M 5.4 - Alaska", url: "https://earthquake.usgs.gov/earthquakes/eventpage/ak123/", timestamp: golden.referenceNowIso },
    { id: "sig-c", sourceId: "news_securityweek", title: "Apple M4 Security Update", url: "https://securityweek.com/m4", timestamp: golden.referenceNowIso },
  ];
  const batch = processSignalsWasm(dupInputs, REF_NOW_MS);
  assert.equal(batch.totals.input_count, 3);
  assert.equal(batch.totals.deduped_count, 2);
  assert.equal(batch.totals.duplicates_removed, 1);

  for (let i = 0; i < batch.signals.length; i++) {
    const s = batch.signals[i];
    assert.ok(s.score >= 0 && s.score <= 100, `score out of [0,100]: ${s.score}`);
    if (i > 0) {
      const prev = batch.signals[i - 1];
      assert.ok(
        prev.score > s.score || (prev.score === s.score && prev.id <= s.id),
        "deterministic (score desc, id asc) order violated"
      );
    }
  }

  // Authority & title magnitude fixes
  const swProc = batch.signals.find((s) => s.id === "sig-c");
  assert.equal(swProc.breakdown.authority, 15, "news_securityweek should not get SEC authority 23");
  assert.equal(swProc.title_magnitude_milli, null, "Apple M4 must not parse as quake magnitude");

  // Empty crypto -> null (zero fabrication) in both WASM and JS
  assert.equal(rankCrypto({}), null, "rankCrypto({}) via WASM must be null");
  assert.equal(rankCryptoJs({}), null, "rankCryptoJs({}) must be null");
  assert.equal(rankCrypto({ id: "btc", rank: 1 }), null, "partial crypto without market data must be null");
  assert.equal(rankCryptoJs({ id: "btc", rank: 1 }), null);

  // Single-item rankSignal routes through WASM
  const single = rankSignal(dupInputs[0], REF_NOW_MS);
  assert.equal(single.engine, "wasm");
  assert.equal(single.score, rankSignalJs(dupInputs[0], REF_NOW_MS).score);
});

test("1:1 WASM vs JS parity on live data/seed-snapshot.json (all signals)", () => {
  const seedNowMs = Date.parse(seed.generated_at);
  const t0 = performance.now();
  const batch = processSignalsWasm(seed.signals, seedNowMs);
  const wasmMs = performance.now() - t0;

  assert.ok(batch, "WASM batch should succeed on live seed-snapshot.json");
  assert.equal(batch.totals.input_count, seed.signals.length);

  const byId = new Map(batch.signals.map((s) => [s.id, s]));

  const t1 = performance.now();
  let scoreMismatches = 0;
  let breakdownMismatches = 0;
  let urlMismatches = 0;
  let pubMismatches = 0;
  let typeMismatches = 0;
  const sampleDiffs = [];

  for (const sig of seed.signals) {
    const proc = byId.get(sig.id);
    assert.ok(proc, `Missing WASM output for signal ${sig.id}`);
    assert.ok(proc.score >= 0 && proc.score <= 100);

    const jsRank = rankSignalJs(sig, seedNowMs);
    if (proc.score !== jsRank.score || proc.tier !== jsRank.tier) {
      scoreMismatches++;
      if (sampleDiffs.length < 5) {
        sampleDiffs.push({ kind: "score", id: sig.id, src: sig.sourceId, wasm: proc.score, js: jsRank.score, wBd: proc.breakdown, jBd: jsRank.breakdown });
      }
    }
    const wBdStr = `${proc.breakdown.severity}/35|${proc.breakdown.freshness}/25|${proc.breakdown.authority}/25|${proc.breakdown.completeness}/15`;
    const jBdStr = `${jsRank.breakdown.severity}|${jsRank.breakdown.freshness}|${jsRank.breakdown.authority}|${jsRank.breakdown.completeness}`;
    if (wBdStr !== jBdStr) {
      breakdownMismatches++;
      if (sampleDiffs.length < 5) {
        sampleDiffs.push({ kind: "breakdown", id: sig.id, src: sig.sourceId, wasm: wBdStr, js: jBdStr });
      }
    }

    const jsUrlValid = sanitizeSignalUrl(sig.url) !== null;
    if (proc.valid_http_url !== jsUrlValid) {
      urlMismatches++;
      if (sampleDiffs.length < 5) {
        sampleDiffs.push({ kind: "url", id: sig.id, url: sig.url, wasm: proc.valid_http_url, js: jsUrlValid });
      }
    }

    const jsPub = resolvePublisherFamily(sanitizeSignal(sig));
    if (proc.canonical_publisher !== jsPub) {
      pubMismatches++;
      if (sampleDiffs.length < 5) {
        sampleDiffs.push({ kind: "pub", id: sig.id, src: sig.sourceId, url: sig.url, wasm: proc.canonical_publisher, js: jsPub });
      }
    }

    const jsType = detectSignalType(sig);
    if (proc.signal_type !== jsType) {
      typeMismatches++;
      if (sampleDiffs.length < 5) {
        sampleDiffs.push({ kind: "type", id: sig.id, src: sig.sourceId, wasm: proc.signal_type, js: jsType });
      }
    }
  }
  const jsMs = performance.now() - t1;

  console.log(
    `  [live signals] n=${seed.signals.length} · wasm=${wasmMs.toFixed(2)}ms · js-check=${jsMs.toFixed(2)}ms · ` +
      `deduped=${batch.totals.deduped_count} (-${batch.totals.duplicates_removed}) · ` +
      `corrupted_future=${batch.totals.corrupted_future_count} · upcoming=${batch.totals.upcoming_count} · ` +
      `invalid_url=${batch.totals.invalid_url_count}`
  );
  if (sampleDiffs.length) console.log("  [sample diffs]", JSON.stringify(sampleDiffs, null, 2));

  assert.equal(scoreMismatches, 0, `Expected 0 score mismatches, got ${scoreMismatches}`);
  assert.equal(breakdownMismatches, 0, `Expected 0 breakdown mismatches, got ${breakdownMismatches}`);
  assert.equal(urlMismatches, 0, `Expected 0 URL hygiene mismatches, got ${urlMismatches}`);
  assert.equal(pubMismatches, 0, `Expected 0 publisher-family mismatches, got ${pubMismatches}`);
  assert.equal(typeMismatches, 0, `Expected 0 signal-type mismatches, got ${typeMismatches}`);
});

test("1:1 WASM vs JS parity on live data/crypto-top100.json (all 100 coins)", () => {
  const coins = cryptoData.coins;
  const t0 = performance.now();
  const batch = processCryptoWasm(coins);
  const wasmMs = performance.now() - t0;

  assert.ok(batch);
  assert.equal(batch.count, coins.length);
  assert.equal(batch.ranked_count, coins.length);
  assert.equal(batch.unranked_count, 0);

  const batchMap = rankCryptoBatch(coins);
  let mismatches = 0;
  for (const c of coins) {
    const wasmRank = batchMap.get(c.id);
    const jsRank = rankCryptoJs(c);
    assert.ok(wasmRank && jsRank, `Coin ${c.id} should rank in both WASM and JS`);
    assert.equal(wasmRank.engine, "wasm");
    if (
      wasmRank.score !== jsRank.score ||
      wasmRank.tier !== jsRank.tier ||
      wasmRank.breakdown.authority !== jsRank.breakdown.authority ||
      wasmRank.breakdown.momentum !== jsRank.breakdown.momentum ||
      wasmRank.breakdown.liquidity !== jsRank.breakdown.liquidity
    ) {
      mismatches++;
    }
  }
  console.log(`  [live crypto] n=${coins.length} · wasm=${wasmMs.toFixed(2)}ms · mismatches=${mismatches}`);
  assert.equal(mismatches, 0, `Expected 0 crypto parity mismatches, got ${mismatches}`);
});
