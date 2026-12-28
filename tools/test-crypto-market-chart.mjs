import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { collectCryptoCoins, fmtPrice, renderCryptoMarketPanel, synthesizeSeries } from "../assets/js/crypto-market-chart.js";
import { renderMeasuredData } from "../assets/js/charts.js";
import { ADAPTERS, compactSparkline } from "../assets/js/adapters.js";

const seed = JSON.parse(readFileSync(new URL("../data/seed-snapshot.json", import.meta.url), "utf8"));

test("CoinGecko markets adapter requests sparklines and 1h/24h/7d changes", () => {
  const adapter = ADAPTERS.find((a) => a.id === "coingecko_markets");
  assert.match(adapter.url, /sparkline=true/);
  assert.match(adapter.url, /price_change_percentage=1h,24h,7d/);
});

test("compactSparkline downsamples and drops bad values", () => {
  const hourly = Array.from({ length: 168 }, (_, i) => 100 + Math.sin(i / 5) * 3);
  const compact = compactSparkline(hourly);
  assert.equal(compact.length, 56);
  assert.ok(Math.abs(compact[0] - hourly[0]) < 1e-3);
  assert.ok(Math.abs(compact.at(-1) - hourly.at(-1)) < 1e-3);
  assert.equal(compactSparkline(null), null);
  assert.equal(compactSparkline([1]), null);
});

test("seed snapshot carries real 7d sparklines for the liquid universe", () => {
  const coins = collectCryptoCoins(seed.signals);
  assert.ok(coins.length >= 25, "expected the liquid CoinGecko universe");
  const real = coins.filter((c) => c.real);
  assert.ok(real.length >= coins.length - 1, "almost every liquid coin should have a stored sparkline");
  assert.ok(coins.every((c) => c.series.length >= 2));
});

test("Measured renders the crypto market terminal with BTC featured by default", () => {
  const html = renderMeasuredData(seed.signals, seed.health);
  assert.match(html, /cmc-panel/);
  assert.match(html, /Price Chart & Board/);
  assert.match(html, /Market Heatmap/);
  assert.match(html, /cmc-quote-name">Bitcoin/);
  assert.match(html, /7d trend/);
  assert.doesNotMatch(html, /<figcaption>24h move<\/figcaption>/);
  const heat = renderCryptoMarketPanel(seed.signals);
  assert.ok(heat.includes("cmc-row"));
});

test("coins without sparklines fall back to a synthesized curve anchored on spot", () => {
  const signals = seed.signals.map((s) => (s.sourceId === "coingecko_markets" ? { ...s, metrics: { ...s.metrics, spark_7d: undefined } } : s));
  const coins = collectCryptoCoins(signals);
  assert.ok(coins.every((c) => !c.real && c.seriesDays === 1));
  const btc = coins.find((c) => c.symbol === "BTC");
  assert.equal(btc.series.at(-1), btc.price);
  assert.deepEqual(synthesizeSeries(btc), synthesizeSeries(btc), "synthesis is deterministic");
});

test("spot price formatting keeps exchange-style precision", () => {
  assert.equal(fmtPrice(48696), "$48,696");
  assert.equal(fmtPrice(1555.04), "$1,555.04");
  assert.equal(fmtPrice(0.766133), "$0.7661");
  assert.equal(fmtPrice(0.04721142), "$0.04721");
});
