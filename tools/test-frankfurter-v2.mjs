/** Frankfurter v2 migration: URL builders, v2 array parsing, legacy v1 fallback, adapter signal shape. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  FRANKFURTER_HOME,
  FRANKFURTER_MAJORS,
  frankfurterLatestUrl,
  frankfurterRangeUrl,
  frankfurterSignals,
  parseFrankfurterLatest,
  parseFrankfurterSeries,
} from "../assets/js/frankfurter.js";

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log("ok", name);
}

check("range URL targets v2 with base/quotes/from/to", () => {
  assert.equal(
    frankfurterRangeUrl("2026-07-31", "2026-12-28", "USD", "EUR"),
    "https://api.frankfurter.dev/v2/rates?base=USD&quotes=EUR&from=2026-07-31&to=2026-12-28",
  );
});

check("latest URL targets v2 and limits quotes to majors", () => {
  assert.equal(frankfurterLatestUrl("USD"), "https://api.frankfurter.dev/v2/rates?base=USD");
  const url = new URL(frankfurterLatestUrl("USD", FRANKFURTER_MAJORS));
  assert.equal(url.origin + url.pathname, "https://api.frankfurter.dev/v2/rates");
  assert.equal(url.searchParams.get("base"), "USD");
  assert.deepEqual(url.searchParams.get("quotes").split(","), FRANKFURTER_MAJORS);
});

check("v2 range array parses to sorted { t, v } points", () => {
  const v2 = [
    { date: "2026-08-02", base: "USD", quote: "EUR", rate: 0.86949 },
    { date: "2026-07-31", base: "USD", quote: "EUR", rate: 0.8701 },
    { date: "2026-08-01", base: "USD", quote: "EUR", rate: 0.86979 },
  ];
  assert.deepEqual(parseFrankfurterSeries(v2, "EUR"), [
    { t: "2026-07-31", v: 0.8701 },
    { t: "2026-08-01", v: 0.86979 },
    { t: "2026-08-02", v: 0.86949 },
  ]);
});

check("v2 range drops other quotes, bad rows, and non-positive rates", () => {
  const v2 = [
    { date: "2026-08-01", base: "USD", quote: "EUR", rate: 0.87 },
    { date: "2026-08-01", base: "USD", quote: "GBP", rate: 0.75 },
    { date: "2026-08-02", base: "USD", quote: "EUR", rate: null },
    { date: "2026-08-03", base: "USD", quote: "EUR", rate: 0 },
    { date: "not-a-date", base: "USD", quote: "EUR", rate: 0.9 },
    null,
  ];
  assert.deepEqual(parseFrankfurterSeries(v2, "EUR"), [{ t: "2026-08-01", v: 0.87 }]);
});

check("legacy v1 range object still parses (graceful fallback)", () => {
  const v1 = {
    amount: 1,
    base: "USD",
    start_date: "2026-07-31",
    end_date: "2026-08-02",
    rates: { "2026-08-02": { EUR: 0.86949 }, "2026-07-31": { EUR: 0.8701 }, "2026-08-01": { EUR: 0.86979 } },
  };
  assert.deepEqual(parseFrankfurterSeries(v1, "EUR").map((p) => p.t), ["2026-07-31", "2026-08-01", "2026-08-02"]);
  assert.deepEqual(parseFrankfurterSeries(null), []);
  assert.deepEqual(parseFrankfurterSeries({}), []);
});

const v2Latest = [
  { date: "2026-12-27", base: "USD", quote: "AAVE", rate: 0.01063 },
  { date: "2026-12-28", base: "USD", quote: "AUD", rate: 1.5366 },
  { date: "2026-12-28", base: "USD", quote: "BRL", rate: 5.6578 },
  { date: "2026-12-28", base: "USD", quote: "CAD", rate: 1.4354 },
  { date: "2026-12-28", base: "USD", quote: "CHF", rate: 0.86454 },
  { date: "2026-12-28", base: "USD", quote: "CNY", rate: 6.6832 },
  { date: "2026-12-28", base: "USD", quote: "EUR", rate: 0.93534 },
  { date: "2026-12-28", base: "USD", quote: "GBP", rate: 0.78235 },
  { date: "2026-12-28", base: "USD", quote: "INR", rate: 93 },
  { date: "2026-12-28", base: "USD", quote: "JPY", rate: 162.23 },
  { date: "2026-12-28", base: "USD", quote: "MXN", rate: 19.9117 },
  { date: "2026-12-28", base: "USD", quote: "SEK", rate: 10.5113 },
];

check("v2 latest array parses into quote -> { rate, date }", () => {
  const latest = parseFrankfurterLatest(v2Latest);
  assert.deepEqual(latest.get("EUR"), { rate: 0.93534, date: "2026-12-28" });
  assert.equal(latest.get("JPY").rate, 162.23);
  assert.equal(latest.size, 12);
});

check("adapter signals from v2 keep the shape consumers read", () => {
  const signals = frankfurterSignals(v2Latest);
  assert.equal(signals.length, FRANKFURTER_MAJORS.length);
  assert.deepEqual(signals.map((s) => s.key), FRANKFURTER_MAJORS);
  const eur = signals.find((s) => s.key === "EUR");
  assert.deepEqual(eur, {
    title: "USD/EUR",
    summary: "1 USD buys 0.93534 EUR (ECB fixing 2026-12-28).",
    soundByte: "USD/EUR 0.93534 on the 2026-12-28 ECB fixing.",
    url: FRANKFURTER_HOME,
    timestamp: "2026-12-28T16:00:00Z",
    tags: ["EUR", "fx"],
    kind: "metric",
    metrics: { pair: "USD/EUR", rate: 0.93534 },
    key: "EUR",
  });
  for (const s of signals) {
    assert.match(s.metrics.pair, /^USD\/[A-Z]{3}$/);
    assert.equal(typeof s.metrics.rate, "number");
    assert.ok(s.metrics.rate > 0);
    assert.ok(!Number.isNaN(Date.parse(s.timestamp)));
  }
});

check("adapter signals use each row's own date and skip missing majors", () => {
  const mixed = [
    { date: "2026-12-28", base: "USD", quote: "EUR", rate: 0.93 },
    { date: "2026-12-26", base: "USD", quote: "JPY", rate: 162 },
  ];
  const signals = frankfurterSignals(mixed);
  assert.deepEqual(signals.map((s) => [s.key, s.timestamp]), [
    ["EUR", "2026-12-28T16:00:00Z"],
    ["JPY", "2026-12-26T16:00:00Z"],
  ]);
});

check("legacy v1 latest object still produces the same signals", () => {
  const v1 = { amount: 1, base: "USD", date: "2026-12-28", rates: { EUR: 0.93659, GBP: 0.78241, JPY: 162.57 } };
  const signals = frankfurterSignals(v1);
  assert.deepEqual(signals.map((s) => s.metrics), [
    { pair: "USD/EUR", rate: 0.93659 },
    { pair: "USD/GBP", rate: 0.78241 },
    { pair: "USD/JPY", rate: 162.57 },
  ]);
  assert.equal(signals[0].timestamp, "2026-12-28T16:00:00Z");
  assert.deepEqual(frankfurterSignals(null), []);
});

const callers = ["assets/js/world-board.js", "assets/js/adapters.js", "tools/collect-board-series.mjs"];
for (const file of callers) {
  const src = await readFile(new URL("../" + file, import.meta.url), "utf8");
  check(file + " has no legacy Frankfurter host", () => {
    assert.ok(!/api\.frankfurter\.app/.test(src), file + " still calls api.frankfurter.app");
    assert.ok(!/frankfurter\.dev\/v1/.test(src), file + " still calls deprecated v1");
    assert.ok(!/www\.frankfurter\.app/.test(src), file + " still links www.frankfurter.app");
    assert.ok(/frankfurter\.js/.test(src), file + " should use the shared v2 helpers");
  });
}

const repoSources = ["assets/js/frankfurter.js"];
for (const file of repoSources) {
  const src = await readFile(new URL("../" + file, import.meta.url), "utf8");
  check(file + " builds v2 URLs only", () => {
    assert.ok(src.includes("https://api.frankfurter.dev/v2/rates"));
  });
}

// Optional live check: confirms the real v2 payloads still match the parsers.
if (process.env.FRANKFURTER_LIVE === "1") {
  const headers = { Origin: "https://blackanvilnetwork.github.io" };
  const rangeRes = await fetch(frankfurterRangeUrl("2026-07-31", "2026-12-28"), { headers });
  const rangeJson = await rangeRes.json();
  check("live v2 range: 200, CORS *, array parsed into points", () => {
    assert.equal(rangeRes.status, 200);
    assert.equal(rangeRes.headers.get("access-control-allow-origin"), "*");
    assert.ok(Array.isArray(rangeJson));
    const points = parseFrankfurterSeries(rangeJson, "EUR");
    assert.equal(points.length, rangeJson.length);
    assert.ok(points.length > 50, "expected a multi-month daily series, got " + points.length);
    assert.equal(points[0].t, "2026-07-31");
  });
  const latestRes = await fetch(frankfurterLatestUrl("USD", FRANKFURTER_MAJORS), { headers });
  const latestJson = await latestRes.json();
  check("live v2 latest: 200, CORS *, all majors become signals", () => {
    assert.equal(latestRes.status, 200);
    assert.equal(latestRes.headers.get("access-control-allow-origin"), "*");
    assert.ok(Array.isArray(latestJson));
    const signals = frankfurterSignals(latestJson);
    assert.equal(signals.length, FRANKFURTER_MAJORS.length);
  });
}

console.log("frankfurter v2: " + passed + " checks passed");
