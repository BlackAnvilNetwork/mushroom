import { openMarkets } from "./fixtures/open-markets.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  normalizeMarket,
  buildMarketIndex,
  matchMarketsForSignal,
  refreshPolymarketLive,
} from "../assets/js/prediction-markets.js";
import {
  isNoisyMarket,
  computeUrgency,
  computeTensionProfile,
  findDarkMovers,
  enrichSignalsWithTension,
  fetchClobSparkline,
  clearSparklineCache,
} from "../assets/js/market-tension.js";

const NOW = Date.parse("2026-12-20T18:00:00Z");

test("prediction-markets.js: normalizeMarket preserves intraday & microstructure fields", () => {
  const m = normalizeMarket({
    venue: "polymarket",
    id: "pm-1",
    ticker: "fed-jan",
    question: "Will the Fed cut rates?",
    yesProb: 0.62,
    change24h: 4.5,
    change1h: 1.85,
    bestBid: 0.61,
    bestAsk: 0.63,
    clobTokenIds: '["111111","222222"]',
    volume24h: 500000,
    totalVolume: 2000000,
    liquidity: 150000,
  });
  assert.ok(m);
  assert.equal(m.change1h, 1.9);
  assert.equal(m.bestBid, 0.61);
  assert.equal(m.bestAsk, 0.63);
  assert.equal(m.spread, 0.02);
  assert.equal(m.clobTokenId, "111111");

  // Supports oneHourPriceChange decimal fallback and array clobTokenIds
  const m2 = normalizeMarket({
    venue: "polymarket",
    id: "pm-2",
    question: "Will CPI fall below 2.5%?",
    yesProb: 0.41,
    oneHourPriceChange: -0.065,
    bestBid: 0.4,
    bestAsk: 0.42,
    spread: 0.015,
    clobTokenIds: ["99999", "88888"],
  });
  assert.equal(m2.change1h, -6.5);
  assert.equal(m2.spread, 0.015);
  assert.equal(m2.clobTokenId, "99999");

  // Backwards-compatible null defaults when omitted
  const m3 = normalizeMarket({
    venue: "kalshi",
    id: "KX-1",
    question: "Will GDP exceed 3%?",
    yesProb: 0.5,
  });
  assert.equal(m3.change1h, null);
  assert.equal(m3.bestBid, null);
  assert.equal(m3.bestAsk, null);
  assert.equal(m3.spread, null);
  assert.equal(m3.clobTokenId, null);
});

test("prediction-markets.js: refreshPolymarketLive updates buildMarketIndex entries with Gamma intraday fields", async () => {
  const idx = buildMarketIndex([
    {
      venue: "polymarket",
      id: "3215011",
      ticker: "fed-jan-cut",
      question: "Will the Fed cut rates by 25 bps?",
      eventTitle: "Fed Decision",
      yesProb: 0.4,
      change24h: 1.0,
      volume24h: 100000,
      totalVolume: 900000,
      liquidity: 80000,
      category: "Economics",
    },
  ]);

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => [
      {
        id: "3215011",
        slug: "fed-jan-cut",
        outcomes: ["Yes", "No"],
        outcomePrices: '["0.545","0.455"]',
        oneDayPriceChange: 0.145,
        oneHourPriceChange: 0.062,
        bestBid: "0.54",
        bestAsk: "0.55",
        spread: "0.01",
        clobTokenIds: '["tok-yes-1","tok-no-1"]',
        volume24hr: "620000",
        liquidityNum: "210000",
      },
    ],
  });

  const res = await refreshPolymarketLive(idx, { fetch: mockFetch });
  assert.equal(res.updatedCount, 1);
  const updated = idx.markets[0].market;
  assert.equal(updated.yesProb, 0.545);
  assert.equal(updated.noProb, 0.455);
  assert.equal(updated.change24h, 14.5);
  assert.equal(updated.change1h, 6.2);
  assert.equal(updated.bestBid, 0.54);
  assert.equal(updated.bestAsk, 0.55);
  assert.equal(updated.spread, 0.01);
  assert.equal(updated.clobTokenId, "tok-yes-1");
  assert.equal(updated.volume24h, 620000);
  assert.equal(updated.liquidity, 210000);
});

test("isNoisyMarket filters micro-markets, settled contracts, and sports/meme noise while keeping macro/tech/geopolitics", () => {
  // Valid macro/geopolitics/tech/crypto markets
  assert.equal(
    isNoisyMarket({
      venue: "polymarket",
      question: "Will the Fed cut rates by 25 bps in January?",
      category: "Economics",
      yesProb: 0.55,
      volume24h: 120000,
      liquidity: 80000,
      tags: ["Fed", "Economics"],
    }),
    false,
  );
  assert.equal(
    isNoisyMarket({
      venue: "kalshi",
      question: "Will Russia and Ukraine reach a ceasefire before July 2027?",
      category: "Geopolitics",
      yesProb: 0.34,
      volume24h: 6500,
      liquidity: 45000,
      tags: ["Geopolitics"],
    }),
    false,
  );

  // Micro-market below volume + liquidity floor
  assert.equal(
    isNoisyMarket({
      venue: "polymarket",
      question: "Will Anthropic release Claude 5 this quarter?",
      category: "Tech & AI",
      yesProb: 0.4,
      volume24h: 800,
      liquidity: 1500,
    }),
    true,
  );

  // Settled / near-certain markets
  assert.equal(
    isNoisyMarket({
      venue: "polymarket",
      question: "Will the Fed cut rates?",
      category: "Economics",
      yesProb: 0.99,
      volume24h: 500000,
      liquidity: 200000,
    }),
    true,
  );
  assert.equal(
    isNoisyMarket({
      venue: "polymarket",
      question: "Will the Fed cut rates?",
      category: "Economics",
      yesProb: 0.01,
      volume24h: 500000,
      liquidity: 200000,
    }),
    true,
  );

  // Sports, movies, tweets, and short-interval up/down gambling
  assert.equal(
    isNoisyMarket({
      venue: "polymarket",
      question: "Will the Lakers win the NBA Finals?",
      category: "Sports",
      yesProb: 0.3,
      volume24h: 400000,
      liquidity: 150000,
    }),
    true,
  );
  assert.equal(
    isNoisyMarket({
      venue: "polymarket",
      question: "Will Spider-Man die in Avengers: Doomsday?",
      category: "Movies",
      yesProb: 0.54,
      volume24h: 95000,
      liquidity: 30000,
    }),
    true,
  );
  assert.equal(
    isNoisyMarket({
      venue: "polymarket",
      question: "Will Elon Musk post 65-89 tweets from December 17 to December 19, 2026?",
      category: "Politics",
      yesProb: 0.18,
      volume24h: 50000,
      liquidity: 30000,
      tags: ["Tweet Markets"],
    }),
    true,
  );
  assert.equal(
    isNoisyMarket({
      venue: "polymarket",
      question: "Bitcoin Up or Down - December 18, 3:15PM-3:20PM ET",
      category: "Crypto",
      yesProb: 0.52,
      volume24h: 85000,
      liquidity: 44000,
      tags: ["Up or Down"],
    }),
    true,
  );
});

test("computeUrgency produces smooth urgency curve across time horizons", () => {
  const h12 = computeUrgency(new Date(NOW + 12 * 3600000).toISOString(), NOW);
  assert.equal(h12.isImminent, true);
  assert.ok(h12.urgency >= 85 && h12.urgency <= 100, "12h should be 85..100, got " + h12.urgency);

  const h48 = computeUrgency(new Date(NOW + 48 * 3600000).toISOString(), NOW);
  assert.equal(h48.isImminent, false);
  assert.ok(h48.urgency >= 65 && h48.urgency <= 84, "48h should be 65..84, got " + h48.urgency);

  const d5 = computeUrgency(new Date(NOW + 5 * 24 * 3600000).toISOString(), NOW);
  assert.ok(d5.urgency >= 45 && d5.urgency <= 64, "5d should be 45..64, got " + d5.urgency);

  const d20 = computeUrgency(new Date(NOW + 20 * 24 * 3600000).toISOString(), NOW);
  assert.ok(d20.urgency >= 25 && d20.urgency <= 44, "20d should be 25..44, got " + d20.urgency);

  const d90 = computeUrgency(new Date(NOW + 90 * 24 * 3600000).toISOString(), NOW);
  assert.ok(d90.urgency >= 5 && d90.urgency <= 24, "90d should be 5..24, got " + d90.urgency);

  const past = computeUrgency(new Date(NOW - 3600000).toISOString(), NOW);
  assert.equal(past.urgency, 0);
  assert.equal(past.isImminent, false);

  const missing = computeUrgency(null, NOW);
  assert.equal(missing.hoursToClose, null);
  assert.equal(missing.isImminent, false);
});

test("computeTensionProfile classifies all 4 regimes accurately with 1-line thesis", () => {
  const imminentClose = new Date(NOW + 10 * 3600000).toISOString();

  // 1. Venue Fracture (spreadPts >= 6)
  const vf = computeTensionProfile(
    {
      id: "sig-vf",
      title: "Fed officials weigh surprise January rate cut",
      timestamp: new Date(NOW - 30 * 60000).toISOString(),
      signalScore: 80,
      source: "Reuters",
      corroboration: 3,
    },
    {
      matches: [
        {
          venue: "polymarket",
          market: {
            venue: "polymarket",
            id: "pm-fed",
            question: "Will the Fed cut rates?",
            eventTitle: "Fed Decision",
            yesProb: 0.64,
            change24h: 5.5,
            change1h: 2.1,
            volume24h: 950000,
            totalVolume: 4000000,
            liquidity: 300000,
            closeTime: imminentClose,
            url: "https://polymarket.com/event/fed",
          },
        },
      ],
      spread: { polyProb: 0.64, kalshiProb: 0.51, spreadPts: 13 },
    },
    { nowMs: NOW },
  );
  assert.equal(vf.regime, "venue_fracture");
  assert.equal(vf.isFaultLine, true);
  assert.equal(vf.spreadPts, 13);
  assert.equal(vf.isImminent, true);
  assert.ok(vf.thesis.includes("Poly 64% vs Kalshi 51%") && vf.thesis.includes("13¢"));

  // 2. Dark Mover (high capitalConviction, zero signalPressure)
  const dm = computeTensionProfile(
    { id: "dark-mover:polymarket:pm-dm", isDarkMover: true, title: "Cloudflare EC weakness?" },
    {
      matches: [
        {
          venue: "polymarket",
          market: {
            venue: "polymarket",
            id: "pm-dm",
            question: "Cloudflare EC weakness?",
            eventTitle: "Cloudflare Warning",
            yesProb: 0.66,
            change24h: 19.5,
            change1h: 8.2,
            volume24h: 1200000,
            totalVolume: 2000000,
            liquidity: 220000,
            closeTime: new Date(NOW + 48 * 3600000).toISOString(),
            url: "https://polymarket.com/event/cf",
          },
        },
      ],
    },
    { nowMs: NOW },
  );
  assert.equal(dm.regime, "dark_mover");
  assert.equal(dm.isFaultLine, true);
  assert.equal(dm.signalPressure, 0);
  assert.ok(dm.capitalConviction >= 65);
  assert.ok(dm.thesis.includes("Silent repricing"));

  // 3. Unpriced Shock (high signalPressure, flat/asleep odds)
  const us = computeTensionProfile(
    {
      id: "sig-us",
      title: "Breaking: Major central bank emergency liquidity intervention announced",
      timestamp: new Date(NOW - 20 * 60000).toISOString(),
      signalScore: 88,
      source: "Reuters",
      corroboration: 4,
    },
    {
      matches: [
        {
          venue: "polymarket",
          market: {
            venue: "polymarket",
            id: "pm-us",
            question: "Emergency rate cut before January?",
            eventTitle: "Emergency Cut",
            yesProb: 0.46,
            change24h: 0.8,
            change1h: 0.2,
            volume24h: 180000,
            totalVolume: 3000000,
            liquidity: 120000,
            closeTime: new Date(NOW + 120 * 3600000).toISOString(),
            url: "https://polymarket.com/event/emg",
          },
        },
      ],
    },
    { nowMs: NOW },
  );
  assert.equal(us.regime, "unpriced_shock");
  assert.equal(us.isFaultLine, true);
  assert.ok(us.signalPressure >= 60);
  assert.ok(us.thesis.includes("Breaking press") && us.thesis.includes("46%"));

  // 4. Consensus baseline
  const cs = computeTensionProfile(
    {
      id: "sig-cs",
      title: "Routine commentary on quarterly earnings outlook",
      timestamp: new Date(NOW - 18 * 3600000).toISOString(),
      signalScore: 42,
      source: "Blog",
    },
    {
      matches: [
        {
          venue: "kalshi",
          market: {
            venue: "kalshi",
            id: "KX-CS",
            question: "Will S&P 500 close higher this week?",
            eventTitle: "SPX Weekly",
            yesProb: 0.54,
            change24h: 1.1,
            volume24h: 45000,
            totalVolume: 900000,
            liquidity: 50000,
            closeTime: new Date(NOW + 200 * 3600000).toISOString(),
            url: "https://kalshi.com/markets/spx",
          },
        },
      ],
    },
    { nowMs: NOW },
  );
  assert.equal(cs.regime, "consensus");
  assert.equal(cs.isFaultLine, false);
});

test("findDarkMovers discovers silent repricings, deduplicates events, and attaches adjacent signals", () => {
  const markets = [
    // Two recurring BTC daily strike buckets -> should collapse to 1
    {
      venue: "polymarket",
      id: "btc-1",
      question: "Will Bitcoin be above $95,000 on December 21?",
      eventTitle: "Bitcoin above ___ on December 21?",
      yesProb: 0.48,
      change24h: -18.5,
      volume24h: 420000,
      totalVolume: 900000,
      liquidity: 180000,
      closeTime: new Date(NOW + 24 * 3600000).toISOString(),
      url: "https://polymarket.com/event/btc-1",
      category: "Crypto",
      tags: ["Bitcoin"],
      entities: ["Bitcoin"],
    },
    {
      venue: "polymarket",
      id: "btc-2",
      question: "Will Bitcoin be between $92,000 and $95,000 on December 22?",
      eventTitle: "Bitcoin price on December 22?",
      yesProb: 0.55,
      change24h: 14.0,
      volume24h: 210000,
      totalVolume: 600000,
      liquidity: 110000,
      closeTime: new Date(NOW + 48 * 3600000).toISOString(),
      url: "https://polymarket.com/event/btc-2",
      category: "Crypto",
      tags: ["Bitcoin"],
      entities: ["Bitcoin"],
    },
    // Distinct geopolitical Dark Mover with weak adjacent signal
    {
      venue: "polymarket",
      id: "serbia-pm",
      question: "Will Dejan Soskic become Prime Minister of Serbia?",
      eventTitle: "Next Prime Minister of Serbia",
      yesProb: 0.72,
      change24h: 21.0,
      volume24h: 85000,
      totalVolume: 150000,
      liquidity: 60000,
      closeTime: new Date(NOW + 96 * 3600000).toISOString(),
      url: "https://polymarket.com/event/serbia-pm",
      category: "Geopolitics",
      tags: ["Serbia", "Elections"],
      entities: ["Serbia", "Dejan Soskic"],
    },
    // Sports noise -> must be excluded
    {
      venue: "polymarket",
      id: "nba-1",
      question: "Will the Celtics win the NBA title?",
      eventTitle: "NBA Championship",
      yesProb: 0.41,
      change24h: 25.0,
      volume24h: 900000,
      totalVolume: 2000000,
      liquidity: 300000,
      closeTime: new Date(NOW + 96 * 3600000).toISOString(),
      url: "https://polymarket.com/event/nba",
      category: "Sports",
      tags: ["NBA"],
      entities: ["Celtics"],
    },
  ];

  const signals = [
    {
      id: "adj-1",
      title: "Balkan diplomatic summit opens in Belgrade amid Serbia coalition talks",
      summary: "Regional ministers meet in Serbia to discuss cabinet formation.",
      source: "Reuters",
      url: "https://reuters.com/serbia",
      timestamp: new Date(NOW - 2 * 3600000).toISOString(),
    },
  ];

  const dms = findDarkMovers(openMarkets(markets, NOW), signals, { nowMs: NOW });
  assert.equal(dms.length, 2, "Should return 1 deduplicated BTC strike + 1 Serbia Dark Mover, excluding NBA");
  assert.ok(dms.every((d) => d.isDarkMover === true));
  assert.ok(dms.every((d) => d.id.startsWith("dark-mover:")));
  assert.ok(dms.every((d) => d.tension && d.tension.regime === "dark_mover"));
  assert.ok(dms.every((d) => d.predictionMarkets && d.predictionMarkets.matches.length === 1));

  const serbia = dms.find((d) => d.id === "dark-mover:polymarket:serbia-pm");
  assert.ok(serbia);
  assert.equal(serbia.category, "World / Earth");
  assert.ok(Array.isArray(serbia.adjacentSignals));
});

test("Historical questions with synthetic open status smoke test on data/prediction-markets.json + data/seed-snapshot.json", () => {
  const pm = JSON.parse(fs.readFileSync(new URL("../data/prediction-markets.json", import.meta.url), "utf8"));
  const seed = JSON.parse(fs.readFileSync(new URL("../data/seed-snapshot.json", import.meta.url), "utf8"));
  const nowMs = Date.parse(seed.generated_at) || NOW;
  const fixtures = openMarkets(pm.markets, nowMs);
  const idx = buildMarketIndex(fixtures);

  const res = enrichSignalsWithTension(seed.signals, fixtures, {
    nowMs,
    getMarketMatch: (sig) => matchMarketsForSignal(sig, idx, { nowMs }),
  });

  assert.ok(res.darkMovers.length >= 3 && res.darkMovers.length <= 8, "Expected 3..8 real Dark Movers, got " + res.darkMovers.length);
  assert.ok(res.counts.unpricedShocks >= 1, "Expected real Unpriced Shocks on seed snapshot");
  assert.equal(res.counts.darkMovers, res.darkMovers.length);
  assert.equal(
    res.counts.totalFaultLines,
    res.counts.darkMovers + res.counts.unpricedShocks + res.counts.venueFractures,
  );

  // Verify zero sports/entertainment/tweet spam in discovered Dark Movers
  for (const dm of res.darkMovers) {
    assert.equal(dm.isDarkMover, true);
    assert.equal(dm.tension.regime, "dark_mover");
    assert.ok(!/(nba|nfl|avengers|spider-man|oscar|grammy|tweets? from|up or down)/i.test(dm.title), "Noise leaked into Dark Movers: " + dm.title);
  }

  // Verify topTensions is sorted descending by tensionScore
  for (let i = 1; i < res.topTensions.length; i++) {
    assert.ok(res.topTensions[i - 1].tension.tensionScore >= res.topTensions[i].tension.tensionScore);
  }
});

test("fetchClobSparkline parses history, caches for 5 min, and gracefully returns null on error", async () => {
  clearSparklineCache();
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    return {
      ok: true,
      json: async () => ({
        history: [
          { t: 1700003600, p: 0.55 },
          { t: 1700000000, p: 0.42 },
          { t: 1700007200, p: 0.61 },
        ],
      }),
    };
  };

  const first = await fetchClobSparkline("tok-abc", { fetch: mockFetch, nowMs: NOW });
  assert.ok(first);
  assert.equal(first.tokenId, "tok-abc");
  assert.equal(first.points.length, 3);
  assert.equal(first.points[0].t, 1700000000);
  assert.equal(first.minP, 0.42);
  assert.equal(first.maxP, 0.61);
  assert.equal(first.deltaPts, 19);
  assert.equal(calls, 1);

  // Cached hit within 5 min should not re-fetch
  const second = await fetchClobSparkline("tok-abc", { fetch: mockFetch, nowMs: NOW + 60000 });
  assert.deepEqual(second, first);
  assert.equal(calls, 1);

  // Expired after 5 min should re-fetch
  const third = await fetchClobSparkline("tok-abc", { fetch: mockFetch, nowMs: NOW + 6 * 60000 });
  assert.ok(third);
  assert.equal(calls, 2);

  // Graceful null fallback on network failure or HTTP 500
  const errRes = await fetchClobSparkline("tok-fail", {
    fetch: async () => { throw new Error("CORS blocked"); },
    nowMs: NOW,
  });
  assert.equal(errRes, null);

  const badStatus = await fetchClobSparkline("tok-500", {
    fetch: async () => ({ ok: false, status: 500 }),
    nowMs: NOW,
  });
  assert.equal(badStatus, null);

  assert.equal(await fetchClobSparkline("", { fetch: mockFetch }), null);
});
