import { openMarkets } from "./fixtures/open-markets.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildMarketIndex, matchMarketsForSignal, analyzeCorrelation, computeCrossVenueSpread, normalizeMarket } from "../assets/js/prediction-markets.js";
import { renderSignalMarketStrip, renderMarketCorrelationPanel } from "../assets/js/prediction-markets-ui.js";

const FIXTURE_MARKETS = [
  {
    venue: "polymarket", id: "poly-fed-cut", ticker: "fed-rate-cut-jan-2027",
    question: "Will the Federal Reserve cut interest rates by 25 bps at the January 2027 FOMC meeting?",
    eventTitle: "Fed Interest Rate Decision January 2027",
    yesProb: 0.64, noProb: 0.36, change24h: 4.2, volume24h: 2400000, totalVolume: 18500000, liquidity: 410000,
    closeTime: "2027-01-29T19:00:00Z", url: "https://polymarket.com/event/fed-rate-cut",
    category: "Economics", tags: ["Fed", "Economics"], entities: ["Federal Reserve", "FOMC"]
  },
  {
    venue: "kalshi", id: "KXFEDDECISION-27JAN-C25", ticker: "KXFEDDECISION-27JAN-C25",
    question: "Will the Federal Reserve cut interest rates by 25 bps at the January 2027 FOMC meeting?",
    eventTitle: "Federal Reserve Interest Rate Decision January 2027",
    yesProb: 0.59, noProb: 0.41, change24h: 2.1, volume24h: 980000, totalVolume: 7200000, liquidity: 260000,
    closeTime: "2027-01-29T19:00:00Z", url: "https://kalshi.com/markets/kxfeddecision/kxfeddecision-27jan",
    category: "Economics", tags: ["Economics", "KXFEDDECISION"], entities: ["Federal Reserve", "FOMC"]
  },
  {
    venue: "polymarket", id: "poly-openai-ipo", ticker: "openai-ipo-2027",
    question: "Will OpenAI complete an IPO before July 1, 2027?",
    eventTitle: "OpenAI IPO Timing",
    yesProb: 0.34, noProb: 0.66, change24h: -1.5, volume24h: 620000, totalVolume: 4100000, liquidity: 180000,
    closeTime: "2027-07-01T00:00:00Z", url: "https://polymarket.com/event/openai-ipo",
    category: "Tech & AI", tags: ["OpenAI", "IPO"], entities: ["OpenAI"]
  },
  {
    venue: "kalshi", id: "KXJAPANQUAKE-30", ticker: "KXJAPANQUAKE-30",
    question: "Will there be an at least 8.0 magnitude earthquake in Japan before 2030?",
    eventTitle: "Major Earthquake in Japan",
    yesProb: 0.33, noProb: 0.67, change24h: 0.5, volume24h: 12000, totalVolume: 185000, liquidity: 42000,
    closeTime: "2030-01-01T00:00:00Z", url: "https://kalshi.com/markets/kxjapanquake/kxjapanquake-30",
    category: "Climate & Earth", tags: ["Climate", "Japan"], entities: ["Japan"]
  },
  {
    venue: "polymarket", id: "poly-btc-150k", ticker: "btc-150k-2027",
    question: "Will Bitcoin reach $150,000 before June 2027?",
    eventTitle: "Bitcoin Price Milestones",
    yesProb: 0.91, noProb: 0.09, change24h: 1.2, volume24h: 1800000, totalVolume: 9000000, liquidity: 320000,
    closeTime: "2027-06-01T00:00:00Z", url: "https://polymarket.com/event/btc-150k",
    category: "Crypto", tags: ["Bitcoin", "Crypto"], entities: ["Bitcoin"]
  },
];

const idx = buildMarketIndex(openMarkets(FIXTURE_MARKETS));

test("Zero false positives on unrelated signals & substring traps", () => {
  const unrelated = [
    { id: "u1", title: "Local creek water gauge rises 4 inches in rural Vermont", summary: "USGS stream gauge measurement.", category: "World / Earth" },
    { id: "u2", title: "CVE-2026-91821 buffer overflow in legacy printer driver", summary: "Patch released for CUPS daemon.", category: "Tech / AI" },
    { id: "u3", title: "Neon Brass band releases conviction album on indie label", summary: "Acoustic tour dates announced.", category: "Trending" },
    { id: "u4", title: "Senior Rust Systems Engineer (Remote)", summary: "Hiring for distributed database team.", category: "Jobs" },
  ];
  for (const sig of unrelated) {
    assert.equal(matchMarketsForSignal(sig, idx), null, "Expected null for: " + sig.title);
  }
});

test("Dual-venue Polymarket + Kalshi match with accurate cross-venue spread", () => {
  const sig = {
    id: "s-fed",
    title: "Federal Reserve officials signal 25 bps rate cut ahead of January FOMC meeting",
    summary: "Jerome Powell notes inflation cooling opens room for January interest rate cut.",
    category: "Business",
  };
  const res = matchMarketsForSignal(sig, idx);
  assert.ok(res);
  assert.deepEqual(res.venuesMatched, ["polymarket", "kalshi"]);
  assert.ok(res.polymarket && res.kalshi);
  assert.ok(res.crossVenue);
  assert.equal(res.crossVenue.comparable, true);
  assert.equal(res.crossVenue.spreadPts, 5);
  assert.equal(res.crossVenue.consensusProb, 0.615);
  assert.equal(res.crossVenue.widerVenue, "polymarket");
  assert.equal(res.polymarket.alignment, "Confirming");
});

test("Single-venue Polymarket-only match + Divergent alignment verdict", () => {
  const sig = {
    id: "s-openai",
    title: "OpenAI launches confidential IPO filing ahead of 2027 listing",
    summary: "OpenAI confirms banks selected for upcoming IPO breakthrough.",
    category: "Tech / AI",
  };
  const res = matchMarketsForSignal(sig, idx);
  assert.ok(res);
  assert.deepEqual(res.venuesMatched, ["polymarket"]);
  assert.equal(res.kalshi, null);
  assert.equal(res.crossVenue, null);
  assert.equal(res.polymarket.alignment, "Divergent");
});

test("Single-venue Kalshi-only match + Catalyst alignment verdict", () => {
  const sig = {
    id: "s-quake",
    title: "M 5.7 earthquake strikes Bonin Islands, Japan region",
    summary: "Seismic activity recorded offshore Japan.",
    category: "World / Earth",
  };
  const res = matchMarketsForSignal(sig, idx);
  assert.ok(res);
  assert.deepEqual(res.venuesMatched, ["kalshi"]);
  assert.equal(res.polymarket, null);
  assert.equal(res.kalshi.alignment, "Catalyst");
});

test("Priced In verdict on high-conviction >= 85% market", () => {
  const sig = {
    id: "s-btc",
    title: "Bitcoin rallies to new highs on strong institutional demand",
    summary: "BTC climbs above key milestone.",
    category: "Markets / Crypto",
  };
  const res = matchMarketsForSignal(sig, idx);
  assert.ok(res && res.polymarket);
  assert.equal(res.polymarket.alignment, "Priced In");
});

test("Deterministic output & UI rendering with XSS escaping", () => {
  const sig = {
    id: "s-xss",
    title: "Federal Reserve <script>alert(1)</script> rate cut FOMC decision",
    summary: "Interest rate outlook.",
    source: "Reuters",
  };
  const a = matchMarketsForSignal(sig, idx);
  const b = matchMarketsForSignal(sig, idx);
  assert.deepEqual(a, b);
  const stripHtml = renderSignalMarketStrip(a);
  assert.ok(stripHtml.includes("POLY") && stripHtml.includes("KALSHI") && stripHtml.includes("5¢ spread"));
  const panelHtml = renderMarketCorrelationPanel(sig, a);
  assert.ok(!panelHtml.includes("<script>"), "Must escape raw HTML in signal titles");
  assert.equal(renderSignalMarketStrip(null), "");
});

test("Live snapshot schema validity (Polymarket + Kalshi)", () => {
  const snap = JSON.parse(fs.readFileSync(new URL("../data/prediction-markets.json", import.meta.url), "utf8"));
  assert.ok(Array.isArray(snap.markets) && snap.markets.length >= 200);
  const poly = snap.markets.filter((m) => m.venue === "polymarket");
  const kalshi = snap.markets.filter((m) => m.venue === "kalshi");
  assert.ok(poly.length >= 100 && kalshi.length >= 100);
  for (const m of snap.markets.slice(0, 50)) {
    const nm = normalizeMarket(m);
    assert.ok(nm && nm.yesProb >= 0 && nm.yesProb <= 1 && nm.noProb >= 0 && nm.noProb <= 1);
  }
});

test("Strict Cross-Venue Spread Guard: blocks different pardon targets (50+ people vs Jensen Huang) and allows exact same event", () => {
  const pardonMarkets = [
    {
      venue: "polymarket", id: "poly-pardon-50", ticker: "trump-pardon-50-people",
      question: "Will Trump pardon 50 or more people before July 2027?",
      eventTitle: "Trump Pardons 2027",
      yesProb: 0.72, noProb: 0.28, change24h: 1.5, volume24h: 500000, totalVolume: 2000000, liquidity: 150000,
      closeTime: "2027-07-01T00:00:00Z", url: "https://polymarket.com/event/trump-pardon-50",
      category: "Politics", tags: ["Politics", "Trump"], entities: ["Trump"]
    },
    {
      venue: "kalshi", id: "KXPARDON-JENSEN", ticker: "KXPARDON-JENSEN",
      question: "Will Trump pardon Jensen Huang before July 2027?",
      eventTitle: "Trump Pardons 2027",
      yesProb: 0.04, noProb: 0.96, change24h: 0.0, volume24h: 85000, totalVolume: 300000, liquidity: 40000,
      closeTime: "2027-07-01T00:00:00Z", url: "https://kalshi.com/markets/kxpardon/kxpardon-jensen",
      category: "Politics", tags: ["Politics", "Trump"], entities: ["Trump", "Jensen Huang"]
    },
  ];
  const pIdx = buildMarketIndex(openMarkets(pardonMarkets));
  const direct = computeCrossVenueSpread(
    { market: normalizeMarket(pardonMarkets[0]) },
    { market: normalizeMarket(pardonMarkets[1]) }
  );
  assert.equal(direct, null, "Different pardon targets (50+ people vs Jensen Huang) must return null spread");

  const sig = {
    id: "s-pardon",
    title: "Trump weighs new wave of presidential pardons including tech executives",
    summary: "White House reviews clemency list amid pardon speculation.",
    category: "Politics",
  };
  const matched = matchMarketsForSignal(sig, pIdx);
  if (matched) {
    assert.equal(matched.crossVenue, null, "Matched signal with mismatched pardon contracts must have crossVenue: null");
  }

  // Same-event pair (Ukraine ceasefire) must return a valid spread
  const ceasefirePoly = normalizeMarket({
    venue: "polymarket", id: "poly-ceasefire", ticker: "ukraine-ceasefire-2027",
    question: "Will Russia and Ukraine reach a ceasefire before July 2027?",
    eventTitle: "Russia-Ukraine Ceasefire",
    yesProb: 0.44, noProb: 0.56, volume24h: 1200000, totalVolume: 8000000, liquidity: 300000,
    url: "https://polymarket.com/event/ukraine-ceasefire", category: "Geopolitics",
  });
  const ceasefireKalshi = normalizeMarket({
    venue: "kalshi", id: "KXCEASEFIRE-27", ticker: "KXCEASEFIRE-27",
    question: "Will Russia and Ukraine reach a ceasefire before July 2027?",
    eventTitle: "Russia Ukraine Ceasefire",
    yesProb: 0.39, noProb: 0.61, volume24h: 650000, totalVolume: 4100000, liquidity: 180000,
    url: "https://kalshi.com/markets/kxceasefire/kxceasefire-27", category: "Geopolitics",
  });
  const validSpread = computeCrossVenueSpread({ market: ceasefirePoly }, { market: ceasefireKalshi });
  assert.ok(validSpread, "Identical Ukraine ceasefire pair must return a valid spread");
  assert.equal(validSpread.comparable, true);
  assert.equal(validSpread.spreadPts, 5);
  assert.equal(validSpread.widerVenue, "polymarket");
});
