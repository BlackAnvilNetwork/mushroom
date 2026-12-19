import test from "node:test";
import assert from "node:assert/strict";

import { ADAPTERS } from "../assets/js/adapters.js";
import { isFresh } from "../assets/js/cache.js";
import {
  BACKOFF_STEPS_MINUTES,
  clearBackoffState,
  computeBackoffState,
  getEffectiveTtlMinutes,
  getRefreshTier,
  isInBackoff,
  isRateLimitStatus,
  isSourceDue,
  isStrictSlowSource,
  parseRetryAfterMs,
  POLYMARKET_LIVE_TTL_MINUTES,
  randomJitterMs,
  selectDueAdapters,
  summarizeRefreshTiers,
  SWEEP_MS,
} from "../assets/js/refresh-scheduler.js";

const MINUTE = 60 * 1000;

test("SWEEP_MS is 300,000 ms (5 minutes)", () => {
  assert.equal(SWEEP_MS, 5 * MINUTE);
});

test("isFresh() in cache.js respects 1-minute TTLs without clamping to 15 minutes", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  const entry45s = { fetchedAt: new Date(now - 45_000).toISOString(), ttlMinutes: 1 };
  const entry61s = { fetchedAt: new Date(now - 61_000).toISOString(), ttlMinutes: 1 };
  const entry10m = { fetchedAt: new Date(now - 10 * MINUTE).toISOString(), ttlMinutes: 15 };

  assert.equal(isFresh(entry45s, now), true, "45s old entry with 1m TTL should be fresh");
  assert.equal(isFresh(entry61s, now), false, "61s old entry with 1m TTL should be stale (no 15m clamp)");
  assert.equal(isFresh(entry10m, now), true, "10m old entry with 15m TTL should still be fresh");
  assert.equal(isFresh(null, now), false);
  assert.equal(isFresh({ fetchedAt: "not-a-date", ttlMinutes: 1 }, now), false);
});

test("Fast-tier sources (HN, USGS, NOAA/SWPC, NWS, Polymarket, public crypto spot) are due after 1 minute", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  const fastSamples = [
    { id: "hn", ttlMinutes: 15, url: "https://hacker-news.firebaseio.com/v0/topstories.json", delivery: "browser_direct" },
    { id: "hn_top", ttlMinutes: 15, url: "https://hacker-news.firebaseio.com/v0/topstories.json", delivery: "browser_direct" },
    { id: "usgs_all_day", ttlMinutes: 15, url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson", delivery: "browser_direct" },
    { id: "swpc_alerts", ttlMinutes: 15, url: "https://services.swpc.noaa.gov/products/alerts.json", delivery: "browser_direct" },
    { id: "nws_alerts", ttlMinutes: 15, url: "https://api.weather.gov/alerts/active", delivery: "browser_direct" },
    { id: "binance_prices", ttlMinutes: 5, url: "https://data-api.binance.vision/api/v3/ticker/price", delivery: "browser_direct" },
    { id: "coinbase_spot", ttlMinutes: 15, url: "https://api.coinbase.com/v2/prices/BTC-USD/spot", delivery: "browser_direct" },
  ];

  for (const adapter of fastSamples) {
    assert.equal(getEffectiveTtlMinutes(adapter), 1, adapter.id + " should have 1m effective TTL");
    assert.equal(getRefreshTier(adapter), "fast", adapter.id + " should be in fast tier");
    assert.equal(
      isSourceDue(adapter, { fetchedAt: new Date(now - 59_000).toISOString() }, now),
      false,
      adapter.id + " should NOT be due at 59s",
    );
    assert.equal(
      isSourceDue(adapter, { fetchedAt: new Date(now - 60_000).toISOString() }, now),
      true,
      adapter.id + " MUST be due at 60s",
    );
  }
});

test("Polymarket refresh uses the same five-minute interval as the global sweep", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  const adapter = {
    id: "polymarket_live",
    ttlMinutes: POLYMARKET_LIVE_TTL_MINUTES,
    url: "https://gamma-api.polymarket.com/markets",
    delivery: "browser_direct",
  };

  assert.equal(POLYMARKET_LIVE_TTL_MINUTES, 5);
  assert.equal(getEffectiveTtlMinutes(adapter), 5);
  assert.equal(isSourceDue(adapter, { fetchedAt: new Date(now - 4 * MINUTE - 59_000).toISOString() }, now), false);
  assert.equal(isSourceDue(adapter, { fetchedAt: new Date(now - 5 * MINUTE).toISOString() }, now), true);
});

test("Strict sources (GitHub unauth, Reddit, GDELT, CISA KEV, NVD, OSV, CoinGecko) are NEVER accelerated below safe TTLs", () => {
  const strict15m = [
    { id: "github_events", ttlMinutes: 15, url: "https://api.github.com/events" },
    { id: "github_search_new", ttlMinutes: 1, url: "https://api.github.com/search/repositories" },
    { id: "reddit_worldnews", ttlMinutes: 1, url: "https://www.reddit.com/r/worldnews/hot.json" },
    { id: "gdelt_lastupdate", ttlMinutes: 1, url: "http://data.gdeltproject.org/gdeltv2/lastupdate.txt" },
    { id: "nvd_cves_recent", ttlMinutes: 1, url: "https://services.nvd.nist.gov/rest/json/cves/2.0" },
    { id: "sec_submissions_apple", ttlMinutes: 1, url: "https://data.sec.gov/submissions/CIK0000320193.json" },
    { id: "arxiv_ai", ttlMinutes: 1, url: "https://export.arxiv.org/api/query" },
  ];

  for (const adapter of strict15m) {
    assert.equal(isStrictSlowSource(adapter), true, adapter.id + " must be marked strict");
    assert.ok(
      getEffectiveTtlMinutes(adapter) >= 15,
      adapter.id + " effective TTL must be >= 15m (got " + getEffectiveTtlMinutes(adapter) + ")",
    );
  }

  // Real adapters in ADAPTERS: verify every GitHub unauth, GDELT, CISA KEV, NVD, OSV, and CoinGecko adapter
  for (const adapter of ADAPTERS) {
    const id = adapter.id;
    const ttl = getEffectiveTtlMinutes(adapter);
    if (id.startsWith("coingecko")) {
      assert.ok(ttl >= 5, id + " (CoinGecko) must stay >= 5m (got " + ttl + ")");
    }
    if ((id.startsWith("github_") && id !== "github_status") || id.startsWith("gdelt") || id.startsWith("reddit") || id.startsWith("nvd_")) {
      assert.ok(ttl >= 15, id + " must stay >= 15m (got " + ttl + ")");
    }
    if (id === "cisa_kev" || id === "osv_vulns") {
      assert.ok(ttl >= 60, id + " must stay >= 60m (got " + ttl + ")");
    }
  }
});

test("parseRetryAfterMs handles delta-seconds and HTTP-date headers", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  assert.equal(parseRetryAfterMs("120", now), 120_000);
  assert.equal(parseRetryAfterMs("0", now), 0);
  assert.equal(parseRetryAfterMs("Fri, 18 Dec 2026 12:10:00 GMT", now), 10 * MINUTE);
  assert.equal(parseRetryAfterMs("Fri, 18 Dec 2026 11:55:00 GMT", now), 0);
  assert.equal(parseRetryAfterMs("invalid-header", now), null);
  assert.equal(parseRetryAfterMs(null, now), null);
});

test("429 & 503+Retry-After trigger exponential backoff (5m -> 15m -> 30m -> 60m cap) and reset on 200 OK", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  assert.deepEqual([...BACKOFF_STEPS_MINUTES], [5, 15, 30, 60]);
  assert.equal(isRateLimitStatus(429, null), true);
  assert.equal(isRateLimitStatus(503, "120"), true);
  assert.equal(isRateLimitStatus(503, null), false);
  assert.equal(isRateLimitStatus(500, "120"), false);

  const hnAdapter = {
    id: "hn_top",
    ttlMinutes: 15,
    url: "https://hacker-news.firebaseio.com/v0/topstories.json",
    delivery: "browser_direct",
  };

  // 1st 429 with short Retry-After (60s) -> max(60s, 5m) = 5m
  const b1 = computeBackoffState(null, { status: 429, retryAfter: "60", nowMs: now });
  assert.equal(b1.backoffCount, 1);
  assert.equal(b1.cooldownMs, 5 * MINUTE);
  assert.equal(b1.backoffUntil, now + 5 * MINUTE);

  // While backed off, source MUST be skipped even though 1m TTL expired
  const backedEntry = { fetchedAt: new Date(now - 2 * MINUTE).toISOString(), ...b1 };
  assert.equal(isInBackoff(backedEntry, now + 4 * MINUTE), true);
  assert.equal(isSourceDue(hnAdapter, backedEntry, now + 4 * MINUTE), false, "Must skip source during backoff");
  assert.equal(isSourceDue(hnAdapter, backedEntry, now + 5 * MINUTE), true, "Must become due once backoff expires");

  // 1st 429 with longer Retry-After (HTTP-date 12m out) -> honors 12m
  const b1Date = computeBackoffState(null, {
    status: 429,
    retryAfter: "Fri, 18 Dec 2026 12:12:00 GMT",
    nowMs: now,
  });
  assert.equal(b1Date.cooldownMs, 12 * MINUTE);

  // 2nd consecutive 429 -> 15m
  const b2 = computeBackoffState(b1, { status: 429, retryAfter: null, nowMs: now });
  assert.equal(b2.backoffCount, 2);
  assert.equal(b2.cooldownMs, 15 * MINUTE);

  // 3rd consecutive 429 -> 30m
  const b3 = computeBackoffState(b2, { status: 429, retryAfter: null, nowMs: now });
  assert.equal(b3.backoffCount, 3);
  assert.equal(b3.cooldownMs, 30 * MINUTE);

  // 4th & 5th consecutive 429 -> 60m cap
  const b4 = computeBackoffState(b3, { status: 429, retryAfter: null, nowMs: now });
  assert.equal(b4.backoffCount, 4);
  assert.equal(b4.cooldownMs, 60 * MINUTE);

  const b5 = computeBackoffState(b4, { status: 429, retryAfter: null, nowMs: now });
  assert.equal(b5.backoffCount, 5);
  assert.equal(b5.cooldownMs, 60 * MINUTE);

  // Reset on 200 OK
  const reset = clearBackoffState();
  assert.equal(reset.backoffCount, 0);
  assert.equal(reset.backoffUntil, 0);
  assert.equal(reset.lastStatus, 200);
  assert.equal(isInBackoff(reset, now), false);
});

test("Five-minute sweep selects due fast and 5-minute sources without forcing slower feeds", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  const fetched5m1sAgo = new Date(now - (5 * MINUTE + 1000)).toISOString();

  // Model a normal scheduled sweep: every source was last fetched just over 5m ago,
  // while hn_top is protected by an active rate-limit cooldown.
  const due = selectDueAdapters(
    ADAPTERS,
    (id) =>
      id === "hn_top"
        ? { sourceId: id, fetchedAt: fetched5m1sAgo, backoffCount: 1, backoffUntil: now + 5 * MINUTE }
        : { sourceId: id, fetchedAt: fetched5m1sAgo },
    now,
  );

  assert.ok(due.length > 10 && due.length < 100, "Expected only due fast/5m sources, got " + due.length);
  for (const adapter of due) {
    assert.ok(
      getEffectiveTtlMinutes(adapter) <= 5,
      adapter.id + " must not bypass its source TTL during the 5m sweep",
    );
    assert.notEqual(adapter.id, "hn_top", "Backed-off hn_top must be skipped");
  }
  assert.ok(due.some((adapter) => adapter.id === "coingecko_markets"), "5m CoinGecko feeds should be due");
  assert.ok(!due.some((adapter) => adapter.id === "github_events"), "github_events must retain its >=15m safety TTL");
  assert.ok(!due.some((adapter) => adapter.id === "gdelt_lastupdate"), "GDELT must retain its >=15m publish cadence");
});

test("summarizeRefreshTiers & randomJitterMs return valid telemetry and bounded jitter", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  const summary = summarizeRefreshTiers(
    ADAPTERS,
    (id) => (id === "coingecko_markets" ? { backoffUntil: now + 5 * MINUTE } : null),
    now,
  );
  assert.equal(summary.total, ADAPTERS.length);
  assert.equal(summary.live + summary.snapshotOnly, ADAPTERS.length);
  assert.ok(summary.tierCounts.fast > 0);
  assert.ok(summary.tierCounts.medium > 0);
  assert.ok(summary.tierCounts.standard > 0);
  assert.ok(summary.tierCounts.slow > 0);
  assert.equal(summary.backedOffCount, 1);
  assert.deepEqual(summary.backedOffIds, ["coingecko_markets"]);

  for (let i = 0; i < 20; i++) {
    const j = randomJitterMs(50, 350);
    assert.ok(j >= 50 && j <= 350, "Jitter must stay within 50-350ms, got " + j);
  }
});
