import { openMarkets } from "./fixtures/open-markets.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  AGENT_ENDPOINTS,
  buildContextPackFromState,
  createMushroomAgent,
  estimateTokens,
  getCryptoFromData,
  getMarketsFromIndex,
  getRadioFromData,
  matchMarketsInput,
  querySignalsFromState,
} from "../assets/js/agent-hub.js";
import { buildMarketIndex } from "../assets/js/prediction-markets.js";
import { buildCohortContext } from "../assets/js/intelligence-badges.js";
import { initMushroomWasm, getWasmStatus } from "../assets/js/mushroom-wasm.js";

const REPO_ROOT = path.resolve(new URL("..", import.meta.url).pathname);

const seed = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/seed-snapshot.json"), "utf8"));
const pm = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/prediction-markets.json"), "utf8"));
const crypto = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/crypto-top100.json"), "utf8"));
const radio = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/radio-stations.json"), "utf8"));

const marketIndex = buildMarketIndex(openMarkets(pm.markets));
const cohortCtx = buildCohortContext(seed.signals);

const runtimeState = {
  signals: seed.signals,
  cohortCtx,
  marketIndex,
  marketMatches: new Map(),
  cryptoTop100: crypto,
  radioStations: radio.stations,
  seedGeneratedAt: seed.generated_at,
};

test("llms.txt exists and references all core endpoints, WASM, and window.MushroomAgent", () => {
  const llmsPath = path.join(REPO_ROOT, "llms.txt");
  assert.equal(fs.existsSync(llmsPath), true, "llms.txt must exist at repo root");
  const text = fs.readFileSync(llmsPath, "utf8");
  for (const needle of [
    "https://newsmash.org/",
    "data/agent-manifest.json",
    "data/seed-snapshot.json",
    "data/prediction-markets.json",
    "data/crypto-top100.json",
    "data/publisher-families.json",
    "data/radio-stations.json",
    "assets/wasm/mushroom_core.wasm",
    "assets/js/mushroom-wasm.js",
    "window.MushroomAgent",
  ]) {
    assert.ok(text.includes(needle), "llms.txt should reference " + needle);
  }
});

test("data/agent-manifest.json is valid JSON and every referenced local file path exists", () => {
  const manifestPath = path.join(REPO_ROOT, "data/agent-manifest.json");
  assert.equal(fs.existsSync(manifestPath), true, "data/agent-manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.base_url, "https://newsmash.org/");
  assert.ok(Array.isArray(manifest.endpoints) && manifest.endpoints.length >= 8);
  assert.ok(manifest.wasm && manifest.wasm.path && manifest.wasm.loader_path);
  assert.ok(manifest.browser_api && manifest.browser_api.global === "window.MushroomAgent");
  assert.ok(Array.isArray(manifest.browser_api.methods) && manifest.browser_api.methods.length >= 8);
  assert.ok(manifest.capabilities && manifest.capabilities.wasm_core && manifest.capabilities.prediction_markets);

  for (const ep of manifest.endpoints) {
    const full = path.join(REPO_ROOT, ep.path);
    assert.equal(fs.existsSync(full), true, "Manifest endpoint path must exist: " + ep.path);
    assert.ok(ep.url.startsWith(manifest.base_url), "Endpoint URL must start with base_url: " + ep.url);
  }
  assert.equal(fs.existsSync(path.join(REPO_ROOT, manifest.wasm.path)), true, "WASM binary path must exist");
  assert.equal(fs.existsSync(path.join(REPO_ROOT, manifest.wasm.loader_path)), true, "WASM loader path must exist");

  for (const ep of AGENT_ENDPOINTS) {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, ep.path)), true, "AGENT_ENDPOINTS path must exist: " + ep.path);
  }
});

test("querySignalsFromState supports desk, tier, marketBackedOnly, dualVenueOnly, divergentOnly, and deterministic ordering", () => {
  const top10 = querySignalsFromState(runtimeState, { limit: 10 });
  assert.equal(top10.length, 10);
  for (let i = 1; i < top10.length; i++) {
    const prev = top10[i - 1];
    const curr = top10[i];
    assert.ok(
      prev.score > curr.score || (prev.score === curr.score && String(prev.id) <= String(curr.id)),
      "Signals must be sorted deterministically by (score desc, id asc)",
    );
  }

  const marketsOnly = querySignalsFromState(runtimeState, { desk: "markets", tier: "A+", limit: 15 });
  assert.ok(marketsOnly.length > 0, "Should find A+ markets signals");
  for (const s of marketsOnly) {
    assert.equal(s.desk, "markets");
    assert.ok(s.tier === "S" || s.tier === "A");
  }

  const marketBacked = querySignalsFromState(runtimeState, { marketBackedOnly: true, limit: 20 });
  assert.ok(marketBacked.length > 0, "Should find market-backed signals in live seed");
  for (const s of marketBacked) {
    assert.ok(s.predictionMarkets && s.predictionMarkets.venuesMatched.length >= 1);
  }

  const dualVenue = querySignalsFromState(runtimeState, { dualVenueOnly: true, limit: 15 });
  assert.ok(dualVenue.length > 0, "Should find dual-venue Polymarket + Kalshi signals");
  for (const s of dualVenue) {
    assert.ok(s.predictionMarkets.polymarket && s.predictionMarkets.kalshi);
  }

  const divergent = querySignalsFromState(runtimeState, { divergentOnly: true, limit: 15 });
  assert.ok(divergent.length > 0, "Should find divergent-odds signals");
  for (const s of divergent) {
    const pm = s.predictionMarkets;
    const isDiv =
      String(pm.polymarket?.alignment || "").toLowerCase() === "divergent" ||
      String(pm.kalshi?.alignment || "").toLowerCase() === "divergent" ||
      (pm.crossVenue?.comparable && Math.abs(Number(pm.crossVenue.spread || 0)) >= 0.05);
    assert.equal(isDiv, true, "Every divergentOnly result must be divergent or have >=5pp comparable spread");
  }
});

test("buildContextPackFromState produces valid JSON, Markdown Brief, and JSONL with accurate token estimates", () => {
  const jsonPack = buildContextPackFromState(runtimeState, { format: "json", marketBackedOnly: true, limit: 5 });
  assert.equal(jsonPack.format, "json");
  assert.equal(jsonPack.count, 5);
  assert.equal(jsonPack.estimatedTokens, estimateTokens(jsonPack.text));
  const parsed = JSON.parse(jsonPack.text);
  assert.equal(parsed.signals.length, 5);
  assert.ok(parsed.meta.manifestUrl.endsWith("data/agent-manifest.json"));

  const mdPack = buildContextPackFromState(runtimeState, { format: "markdown", marketBackedOnly: true, limit: 5 });
  assert.equal(mdPack.format, "markdown");
  assert.equal(mdPack.count, 5);
  assert.equal(mdPack.estimatedTokens, Math.ceil(mdPack.text.length / 4));
  assert.ok(mdPack.text.includes("# Mushroom Intelligence Context Pack"));
  assert.ok(mdPack.text.includes("Polymarket") || mdPack.text.includes("Kalshi"));

  const jsonlPack = buildContextPackFromState(runtimeState, { format: "jsonl", limit: 5 });
  assert.equal(jsonlPack.format, "jsonl");
  const lines = jsonlPack.text.trim().split("\n");
  assert.equal(lines.length, 5);
  for (const line of lines) {
    const row = JSON.parse(line);
    assert.ok(row.id && typeof row.score === "number");
  }
});

test("matchMarketsInput, getMarketsFromIndex, getCryptoFromData, getRadioFromData, and createMushroomAgent work end-to-end", async () => {
  await initMushroomWasm();
  const ws = getWasmStatus();
  const agent = createMushroomAgent(() => ({ ...runtimeState, wasmStatus: ws }));

  const st = agent.status();
  assert.equal(st.wasm.ready, true, "WASM core should be ready in Node");
  assert.equal(st.signals.total, seed.signals.length);
  assert.equal(st.markets.total, 1000);
  assert.equal(st.markets.polymarket, 500);
  assert.equal(st.markets.kalshi, 500);
  assert.equal(st.crypto.count, 100);
  assert.equal(st.radio.count, 210);

  const m = matchMarketsInput("Fed signals rate cut as inflation cools", marketIndex);
  assert.ok(m && m.venuesMatched.length >= 1, "Headline should match at least one venue");

  const polyTop = getMarketsFromIndex(marketIndex, { venue: "polymarket", limit: 5 });
  assert.equal(polyTop.length, 5);
  assert.ok(polyTop.every((x) => x.venue === "polymarket"));

  const btc = getCryptoFromData(crypto, { query: "bitcoin", limit: 5 });
  assert.ok(btc.length >= 1 && btc[0].symbol.toLowerCase() === "btc");

  const jazz = getRadioFromData(radio, { genre: "Jazz & Nu-Jazz", limit: 10 });
  assert.ok(jazz.length >= 1 && jazz.every((s) => s.genre === "Jazz & Nu-Jazz"));

  assert.ok(agent.endpoints().length >= 8);
});
