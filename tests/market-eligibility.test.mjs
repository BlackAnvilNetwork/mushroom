import assert from "node:assert/strict";
import test from "node:test";
import { buildMarketIndex, matchMarketsForSignal, isLiveOutcome, MARKET_MAX_AGE_MS, refreshPolymarketLive, normalizeMarket } from "../assets/js/prediction-markets.js";
import { findDarkMovers } from "../assets/js/market-tension.js";
import { createMushroomAgent } from "../assets/js/agent-hub.js";

const now = Date.now();
const iso = delta => new Date(now + delta).toISOString();
const question = "Will Bitcoin be above $95,000 on December 21?";
const signal = { title: question };
const open = { venue: "polymarket", id: "3215011", ticker: "btc-market", question, eventTitle: "Bitcoin price", yesProb: 0.40,
  volume24h: 420000, totalVolume: 900000, liquidity: 180000, change24h: -18.5,
  status: "open", quoteAsOf: iso(-5000), closeTime: iso(3600000), url: "https://polymarket.com/event/btc" };

test("resolved bracket within an open event is never matched or counted", () => {
  const resolved = { ...open, id: "resolved", status: "resolved", volume24h: 1e9 };
  const marketIndex = buildMarketIndex([resolved, open]);
  const agent = createMushroomAgent(() => ({ marketIndex }));
  assert.deepEqual(agent.getMarkets().map(m => m.id), [open.id]);
  assert.equal(agent.status().markets.total, 1);
  assert.equal(agent.matchMarkets(question).polymarket.id, open.id);
  assert.equal(agent.matchMarkets(question).polymarket.linkScope, "event");
  assert.equal(findDarkMovers([resolved], [], { nowMs: now }).length, 0);
});

test("stale, settled, elapsed, missing, invalid and future metadata fail closed", () => {
  for (const override of [{ status: undefined }, { status: "determined" }, { closed: true },
    { quoteAsOf: iso(-MARKET_MAX_AGE_MS) }, { quoteAsOf: iso(1) }, { quoteAsOf: null },
    { closeTime: iso(0) }, { closeTime: null }, { settlementTime: iso(-500) },
    { yesProb: null }, { yesProb: 4 }, { active: false }, { acceptingOrders: false }]) {
    const row = { ...open, venue: "kalshi", ...override };
    assert.equal(isLiveOutcome(normalizeMarket(row), now), false);
    assert.equal(matchMarketsForSignal(signal, buildMarketIndex([row]), { nowMs: now }), null);
  }
  const idx = buildMarketIndex([open]);
  assert.ok(matchMarketsForSignal(signal, idx, { nowMs: now }));
  assert.equal(matchMarketsForSignal(signal, idx, { nowMs: now + MARKET_MAX_AGE_MS }), null);
});

test("Gamma refresh verifies contract ID, YES side and status, and clears stale quote metadata on errors", async () => {
  const idx = buildMarketIndex([open]);
  const m = idx.markets[0].market;
  const row = { id: open.id, slug: open.ticker, active: true, closed: false, acceptingOrders: true,
    updatedAt: iso(-2000), endDate: iso(86400000), outcomes: ["No", "Yes"], outcomePrices: ["0.91", "0.09"],
    clobTokenIds: ["no", "yes"] };
  const refresh = r => refreshPolymarketLive(idx, { fetch: async () => ({ ok: true, json: async () => [r] }) });
  await refresh({ ...row, id: "wrong-contract" });
  assert.equal(isLiveOutcome(m, now), false);
  await refresh({ ...row, acceptingOrders: false });
  assert.equal(isLiveOutcome(m, now), false);
  await refresh(row);
  assert.equal(isLiveOutcome(m, now), true);
  assert.equal(m.yesProb, 0.09);
  assert.equal(m.clobTokenId, "yes");
  assert.equal(m.change24h, null);
  await refreshPolymarketLive(idx, { fetch: async () => ({ ok: false, status: 403 }) });
  assert.equal(isLiveOutcome(m, now), false);
});
