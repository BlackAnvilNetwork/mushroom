import { openMarkets } from "./fixtures/open-markets.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildMarketIndex, matchMarketsForSignal, extractConcepts } from "../assets/js/prediction-markets.js";

function mk(venue, id, question, yesProb = 0.4, volume24h = 400000, tags = [], eventTitle = question) {
  return {
    venue, id, ticker: id, question, eventTitle,
    yesProb, noProb: 1 - yesProb, volume24h, liquidity: Math.round(volume24h / 4), totalVolume: volume24h * 5,
    category: "General", tags, url: "https://example.com/" + id,
  };
}

const snapshot = JSON.parse(fs.readFileSync(new URL("../data/prediction-markets.json", import.meta.url), "utf8"));

// Synthetic markets for topics the committed snapshot does not cover.
const SYNTHETIC = [
  mk("polymarket", "syn-arg", "Will Javier Milei win the 2027 Argentina presidential election?", 0.4, 500000),
  mk("kalshi", "syn-arg-k", "Will Argentina's inflation fall below 20% in 2027?", 0.3, 200000),
  mk("polymarket", "syn-china-tariff", "Will Trump impose new tariffs on China before July 2027?", 0.5, 800000),
  mk("kalshi", "syn-china-tariff-k", "Will the US raise tariffs on Chinese goods before 2027?", 0.45, 300000),
  mk("polymarket", "syn-cyber", "Will a major US cyberattack be attributed to a nation-state before 2028?", 0.3, 100000),
  mk("kalshi", "syn-iran-strike", "Will the U.S. strike Iran by December 2026?", 0.2, 900000),
  mk("polymarket", "syn-ukraine", "Russia x Ukraine ceasefire by March 31, 2027?", 0.4, 900000),
];

const idx = buildMarketIndex(openMarkets(snapshot.markets.concat(SYNTHETIC)));
const realIdx = buildMarketIndex(openMarkets(snapshot.markets));

function questions(res) {
  return res && Array.isArray(res.matches) ? res.matches.map((m) => m.market.question) : [];
}
function match(sig, index = idx, opts = { maxPerVenue: 5, maxTotal: 10 }) {
  return matchMarketsForSignal(typeof sig === "string" ? { id: sig, title: sig, summary: "" } : sig, index, opts);
}
function assertNoneMatch(res, re, msg) {
  for (const q of questions(res)) assert.ok(!re.test(q), (msg || "unexpected market") + ": " + q);
}
function assertSomeMatch(res, re, msg) {
  assert.ok(questions(res).some((q) => re.test(q)), (msg || "expected market") + " " + re + " in " + JSON.stringify(questions(res)));
}

test("concepts: Cuba, Venezuela and Argentina are separate subjects (no cuba_latam bucket)", () => {
  assert.deepEqual(extractConcepts("Cuba"), ["cuba"]);
  assert.deepEqual(extractConcepts("Cuban regime"), ["cuba"]);
  assert.deepEqual(extractConcepts("Havana"), ["cuba"]);
  assert.deepEqual(extractConcepts("Miguel Díaz-Canel"), ["cuba"]);
  assert.deepEqual(extractConcepts("Venezuela"), ["venezuela"]);
  assert.deepEqual(extractConcepts("Maduro"), ["venezuela"]);
  assert.deepEqual(extractConcepts("Machado"), ["venezuela"]);
  assert.deepEqual(extractConcepts("Delcy Rodríguez"), ["venezuela"]);
  assert.deepEqual(extractConcepts("Caracas"), ["venezuela"]);
  assert.deepEqual(extractConcepts("Argentina"), ["argentina"]);
  assert.deepEqual(extractConcepts("Milei"), ["argentina"]);
  assert.deepEqual(extractConcepts("Buenos Aires"), ["argentina"]);
  assert.ok(!extractConcepts("Cuba Venezuela Argentina").includes("cuba_latam"));
});

const CUBA_TITLE = "Outgunned and Alone, Cuba Has Little Ability to Retaliate After U.S. Strikes";
const CUBA_SUMMARY = "After U.S. attacks on Havana, Cuba’s aging military leaves it with few ways to strike back, while former U.S. officials question whether the drones cited by President Trump pose a meaningful threat.";

test("reported bug: Cuba strikes story does not pull the Venezuela (Delcy Rodríguez) market", () => {
  const sig = { id: "cuba-1", title: CUBA_TITLE, summary: CUBA_SUMMARY, category: "World" };
  const res = match(sig);
  assert.ok(res, "Cuba story should still match a Cuba market");
  assertNoneMatch(res, /venezuela|delcy|maduro|rodr/i, "Cuba story matched a Venezuela market");
  assertNoneMatch(res, /\biran/i, "Cuba story matched an Iran market");
  assertNoneMatch(res, /ukraine|russia/i, "Cuba story matched a Ukraine/Russia market");
  assertNoneMatch(res, /argentina|milei/i, "Cuba story matched an Argentina market");
  assertSomeMatch(res, /cuba|díaz-canel|diaz-canel/i, "Cuba story should match a Cuba market");
  assert.match(res.matches[0].market.question, /cuba|díaz-canel|diaz-canel/i, "top market must be about Cuba");

  // Same check against the unmodified committed snapshot.
  const real = match(sig, realIdx);
  assertNoneMatch(real, /venezuela|delcy|maduro/i);
  assertSomeMatch(real, /cuba/i);
});

test("generic overlap does not cross-match: 'U.S. military strikes in Cuba' vs Iran strike market", () => {
  const res = match("U.S. military strikes in Cuba");
  assertNoneMatch(res, /iran/i);
  assertNoneMatch(res, /venezuela/i);
  assertSomeMatch(res, /strike on Cuba/i);
});

test("Venezuela headline matches Venezuela markets, not Cuba or Argentina", () => {
  const res = match({ id: "vz", title: "Venezuela opposition leader Machado returns to Caracas", summary: "Maduro government responds to the Venezuelan opposition.", category: "World" });
  assertSomeMatch(res, /venezuela/i);
  assertNoneMatch(res, /cuba|díaz-canel|diaz-canel|castro/i);
  assertNoneMatch(res, /argentina|milei/i);
});

test("Argentina / Milei headline matches Argentina markets, not Cuba or Venezuela", () => {
  const res = match("Argentina's Milei unveils sweeping economic reforms in Buenos Aires");
  assertSomeMatch(res, /argentina|milei/i);
  assertNoneMatch(res, /cuba/i);
  assertNoneMatch(res, /venezuela|maduro|delcy/i);
});

test("Canada story does not pull France or UK markets, and Canada markets still match", () => {
  const res = match("Canada's Carney faces pressure over Alberta");
  assertSomeMatch(res, /canada/i);
  assertNoneMatch(res, /france|french|macron|lisnard/i);
  assertNoneMatch(res, /u\.k\.|united kingdom|britain|starmer|labour/i);

  const france = match("Macron calls snap election in France");
  assertSomeMatch(france, /france|french/i);
  assertNoneMatch(france, /canada|alberta/i);
});

test("Cuba story that mentions Trump does not pull generic Trump markets", () => {
  const res = match({ id: "cuba-2", title: "Trump warns of more strikes in Cuba", summary: "President Trump said the US is not finished.", category: "World" });
  assertSomeMatch(res, /cuba/i);
  assertNoneMatch(res, /manufacturing|truth social|presidential actions|impeach|el-sayed|leave office/i, "Cuba story pulled a generic Trump market");
  assertNoneMatch(res, /venezuela|delcy/i);
});

test("Trump story still pulls Trump markets", () => {
  const res = match("Trump signs executive order on immigration");
  assert.ok(res && res.matches.length >= 1);
  for (const q of questions(res)) assert.match(q, /trump/i, "non-Trump market for Trump story: " + q);
});

test("Trump announces new tariffs on China matches China/Trump tariff markets, not unrelated China or Trump markets", () => {
  const res = match("Trump announces new tariffs on China");
  assertSomeMatch(res, /tariffs on China|tariffs on Chinese/i);
  assertNoneMatch(res, /invade Taiwan|blockade|iranian blockade|impeach|manufacturing/i);
  for (const q of questions(res)) assert.match(q, /tariff/i, "non-tariff market for tariff story: " + q);
});

test("Space: SpaceX story matches SpaceX markets; unrelated tech does not pull space markets", () => {
  const res = match("SpaceX Completes First ‘Double Catch’ of Starship and Super Heavy Booster");
  assertSomeMatch(res, /spacex|starship/i);
  assertNoneMatch(res, /openai|anthropic|bitcoin|nvidia/i);

  const tech = match("Anthropic releases new Claude model");
  assertSomeMatch(tech, /anthropic/i);
  assertNoneMatch(tech, /spacex|starship|mars|moon/i);
  assertNoneMatch(tech, /openai|google/i);
});

test("Cyber: cyberattack story matches a cyber market and not crypto/politics markets", () => {
  const res = match("Springer Nature websites offline for days after cyberattack");
  assertSomeMatch(res, /cyberattack/i);
  assertNoneMatch(res, /bitcoin|ethereum|trump|president/i);

  const canadaCyber = match("Demand for cash jumps in Canada after cyber-attack warning");
  assertSomeMatch(canadaCyber, /cyberattack/i);
  assertNoneMatch(canadaCyber, /alberta|secede/i, "Canada cyber story pulled a Canada politics market");

  const real = match("Springer Nature websites offline for days after cyberattack", realIdx);
  assertNoneMatch(real, /bitcoin|ethereum|trump|openai/i);
});

test("Earthquake in one place does not pull earthquake markets for another place", () => {
  const china = match("Earthquake in China");
  assertNoneMatch(china, /japan|california/i);
  assertNoneMatch(china, /invade|taiwan|gdp|lithography/i);
  const japan = match({ id: "jp", title: "M 5.7 earthquake strikes Bonin Islands, Japan region", summary: "Seismic activity recorded offshore Japan.", category: "World / Earth" });
  assertSomeMatch(japan, /earthquake in Japan/i);
});

test("phrase-only fallback: generic 'United States' phrase does not pull US presidential markets", () => {
  for (const t of [
    "ALABAMA ↔ CIVILIAN fought in Alabama, United States",
    "Influenza A(H5N1) - United States of America",
    "Trade Policy Review: United States of America",
  ]) {
    const res = match(t);
    assertNoneMatch(res, /president of the united states/i, t);
  }
  // Distinctive phrase overlap still works for the same named subject.
  const dune = match("Dune: Part Three");
  assertSomeMatch(dune, /Dune: Part Three/i);
});

test("legitimate same-topic matches still work: Fed, Anthropic, Bitcoin, Ukraine ceasefire, OpenAI IPO", () => {
  const fed = match({ id: "fed", title: "Federal Reserve officials signal 25 bps rate cut ahead of January FOMC meeting", summary: "Jerome Powell notes inflation cooling opens room for January interest rate cut.", category: "Business" });
  assertSomeMatch(fed, /fed .*interest rates|federal reserve/i);
  assert.match(fed.matches[0].market.question, /interest rates/i, "rate-decision market should be the top Fed match");

  const fed2 = match("Fed cuts rates by 25 bps as inflation cools");
  assertSomeMatch(fed2, /fed/i);

  assertSomeMatch(match("Anthropic releases new Claude model"), /anthropic/i);
  assertSomeMatch(match({ id: "btc", title: "Bitcoin rallies to new highs on strong institutional demand", summary: "BTC climbs above key milestone.", category: "Markets / Crypto" }), /bitcoin|btc/i);
  const ukr = match("Ukraine and Russia hold ceasefire talks");
  assertSomeMatch(ukr, /ukraine ceasefire|ceasefire.*ukraine|russia x ukraine ceasefire/i);
  assert.match(ukr.matches[0].market.question, /ceasefire/i);
  assertSomeMatch(match({ id: "oai", title: "OpenAI launches confidential IPO filing ahead of 2027 listing", summary: "OpenAI confirms banks selected for upcoming IPO breakthrough.", category: "Tech / AI" }), /openai.*ipo/i);
});

test("ranking: the most relevant market is matches[0], volume/liquidity only breaks ties", () => {
  const markets = [
    // Loosely related: shares only the Ukraine/Russia subject, huge volume.
    mk("polymarket", "loose-high-vol", "Will Ukraine hold a presidential election before 2028?", 0.5, 50000000),
    // Directly relevant: Ukraine/Russia ceasefire, modest volume.
    mk("kalshi", "direct-low-vol", "Will Russia and Ukraine reach a ceasefire before July 2027?", 0.45, 20000),
    // Another loose, high-volume market on Kalshi.
    mk("kalshi", "loose-high-vol-k", "Will Ukraine join NATO before 2030?", 0.2, 40000000),
  ];
  const rIdx = buildMarketIndex(openMarkets(markets));
  const sig = { id: "ua", title: "Ukraine and Russia negotiators resume ceasefire talks in Geneva", summary: "", category: "World" };
  const res = matchMarketsForSignal(sig, rIdx, { maxPerVenue: 3, maxTotal: 6 });
  assert.ok(res && res.matches.length >= 2, "expected 2+ matches, got " + JSON.stringify(questions(res)));
  assert.match(res.matches[0].market.question, /ceasefire/i, "most relevant market must be ranked #1: " + JSON.stringify(questions(res)));
  assert.equal(res.kalshi.market.question, res.matches.find((m) => m.venue === "kalshi").market.question);
  for (let i = 1; i < res.matches.length; i++) {
    assert.ok(res.matches[0].correlationScore >= res.matches[i].correlationScore - 0, "top match should not have a lower relevance score than later matches");
  }

  // Real snapshot: Cuba story with several Cuba markets -> top is a Cuba market.
  const cuba = matchMarketsForSignal({ id: "c", title: CUBA_TITLE, summary: CUBA_SUMMARY }, realIdx);
  assert.ok(cuba && cuba.matches.length >= 1);
  assert.match(cuba.matches[0].market.question, /cuba/i);
});

test("no stale cuba_latam references remain in the repo sources", () => {
  const src = fs.readFileSync(new URL("../assets/js/prediction-markets.js", import.meta.url), "utf8");
  assert.ok(!src.includes("cuba_latam"));
});
