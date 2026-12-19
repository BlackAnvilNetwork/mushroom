import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CONTENDER_STATE } from "../assets/js/state-machines.js";
import {
  ARENA_DESKS,
  buildContenders,
  isContenderActive,
  transitionContenderState,
  canInjectWave,
  classifyArenaDesk,
  createArenaSession,
  createArenaState,
  formatShortTitle,
  injectWave,
  isStoryContender,
  isTickerOrTelemetryScrap,
  levelMetaForPower,
  rankArenaStandings,
  stepArenaRound,
} from "../assets/js/arena-engine.js";

const NOW_MS = Date.parse("2026-12-18T15:00:00.000Z");

function sumActiveTerritory(contenders) {
  return contenders
    .filter((c) => c.alive)
    .reduce((acc, c) => acc + Number(c.territoryPct || 0), 0);
}

// ---------------------------------------------------------------------------
// 1. Story-First Curation & Ticker/Telemetry Scrap Filtering
// ---------------------------------------------------------------------------

test("rejects bare ticker, price, and machine telemetry scraps", () => {
  const scraps = [
    { id: "s1", title: "TRUMP -8.5%", sourceId: "binance_ticker24", kind: "metric", category: "Markets / Crypto" },
    { id: "s2", title: "BANK +10.2%", sourceId: "binance_ticker24", kind: "metric", category: "Markets / Crypto" },
    { id: "s3", title: "BTC $98,400", sourceId: "okx_spot_top", kind: "metric", category: "Markets / Crypto" },
    { id: "s4", title: "WLD-USDT $0.22", sourceId: "okx_spot_top", kind: "metric", category: "Markets / Crypto" },
    { id: "s5", title: "EGLD", sourceId: "binance_vision_ticker24", kind: "metric" },
    { id: "s6", title: "#musiquinta", sourceId: "mastodon_trending_tags", kind: "trend" },
    { id: "s7", title: "Monad trending", sourceId: "coingecko_trending", kind: "trend" },
    { id: "s8", title: "Optimism Bridge", sourceId: "defillama_protocols", kind: "metric" },
    { id: "s9", title: "ETH/USD 3420.50", sourceId: "kraken_ticker", kind: "metric" },
    { id: "s10", title: "SOL", sourceId: "coinlore_tickers", kind: "metric" },
  ];

  for (const sig of scraps) {
    const res = isTickerOrTelemetryScrap(sig);
    assert.equal(res.rejected, true, "Expected scrap to be rejected: " + sig.title);
    assert.equal(isStoryContender(sig), false);
  }

  const contenders = buildContenders(scraps, { nowMs: NOW_MS });
  assert.equal(contenders.length, 0, "No ticker scraps should enter contenders");
});

test("accepts real stories & cleans shortTitle without cutting mid-word", () => {
  const stories = [
    {
      id: "st1",
      title: "BREAKING: Federal Reserve signals potential January rate cut amid cooling inflation data",
      summary: "Officials weigh 25 bps cut as CPI slows.",
      source: "Reuters",
      sourceId: "reuters_world",
      category: "Markets / Crypto",
      kind: "article",
      url: "https://example.com/fed-rate-cut",
      timestamp: "2026-12-18T14:30:00.000Z",
    },
    {
      id: "st2",
      title: "[Update] CISA adds actively exploited zero-day vulnerability in enterprise VPN appliances to KEV",
      summary: "Federal agencies ordered to patch within 72 hours.",
      source: "CISA KEV",
      sourceId: "cisa_kev",
      category: "Tech / AI",
      kind: "alert",
      url: "https://example.com/cisa-kev",
      timestamp: "2026-12-18T14:15:00.000Z",
    },
    {
      id: "st3",
      title: "LIVE: Magnitude 6.4 earthquake strikes off northern coast of Japan triggering tsunami advisory",
      source: "USGS",
      sourceId: "usgs_comcat_m25",
      category: "World / Earth",
      kind: "event",
      metrics: { magnitude: 6.4 },
      url: "https://example.com/usgs-quake",
      timestamp: "2026-12-18T14:40:00.000Z",
    },
  ];

  const contenders = buildContenders(stories, { nowMs: NOW_MS });
  assert.equal(contenders.length, 3);

  for (const c of contenders) {
    assert.ok(!/^(?:BREAKING|LIVE|\[Update\])/i.test(c.shortTitle), "Prefix should be stripped: " + c.shortTitle);
    assert.ok(c.shortTitle.length <= 43, "shortTitle should be compact: " + c.shortTitle);
    assert.ok(c.desk && c.deskLabel, "Contender must carry desk & deskLabel");
    assert.ok(c.sourceLabel && c.url, "Contender must carry sourceLabel & url");
  }

  // Word-boundary truncation check
  const trimmed = formatShortTitle("BREAKING: International coalition announces emergency maritime security corridor", 42);
  assert.ok(!trimmed.startsWith("BREAKING"));
  assert.ok(trimmed.endsWith("…"));
  assert.ok(trimmed.length <= 42);
  assert.ok(!/\s…$/.test(trimmed));
});

// ---------------------------------------------------------------------------
// 2. Evidence-Backed Leveling Beyond 100 PWR
// ---------------------------------------------------------------------------

test("evidence bonuses push elite contenders legitimately beyond 100 PWR with rich chips", () => {
  const signals = [
    {
      id: "elite-fed",
      title: "Federal Reserve weighs surprise January rate cut as inflation cools faster than forecast",
      summary: "Bond traders and prediction markets reprice FOMC odds sharply.",
      source: "Reuters",
      sourceId: "reuters_macro",
      category: "Markets / Crypto",
      kind: "article",
      timestamp: "2026-12-18T14:35:00.000Z",
      metrics: { zScore: 3.2 },
    },
    {
      id: "elite-fed-corroborate",
      title: "Federal Reserve weighs surprise January rate cut as inflation cools",
      source: "Bloomberg",
      sourceId: "bloomberg_markets",
      category: "Markets / Crypto",
      kind: "article",
      timestamp: "2026-12-18T14:30:00.000Z",
    },
    {
      id: "cross-desk-fed",
      title: "White House briefs lawmakers on Federal Reserve inflation policy outlook",
      source: "AP News",
      sourceId: "ap_politics",
      category: "Geopolitics",
      kind: "article",
      timestamp: "2026-12-18T13:00:00.000Z",
    },
    {
      id: "baseline-story",
      title: "Regional port authority completes annual winter dredging schedule",
      source: "Local Wire",
      sourceId: "local_wire",
      category: "Geopolitics",
      kind: "article",
      timestamp: "2026-12-17T08:00:00.000Z",
    },
  ];

  const clusters = [
    { title: "Federal Reserve January rate cut inflation cools", count: 4 },
  ];

  const getSignalMarketMatch = (sig) => {
    if (sig.id.startsWith("elite-fed")) {
      return {
        signalId: sig.id,
        venuesMatched: ["polymarket", "kalshi"],
        topScore: 86,
        matches: [
          { venue: "polymarket", yesProb: 0.74, correlationScore: 86, change24h: 0.08, verdict: "Divergent" },
          { venue: "kalshi", yesProb: 0.67, correlationScore: 81, change24h: 0.04 },
        ],
        polymarket: { venue: "polymarket", yesProb: 0.74, correlationScore: 86 },
        kalshi: { venue: "kalshi", yesProb: 0.67, correlationScore: 81 },
        crossVenue: { comparable: true, spreadPts: 7 },
      };
    }
    return null;
  };

  const contenders = buildContenders(signals, {
    clusters,
    getSignalMarketMatch,
    nowMs: NOW_MS,
  });

  const elite = contenders.find((c) => c.id.startsWith("elite-fed"));
  const baseline = contenders.find((c) => c.id === "baseline-story");

  assert.ok(elite, "Elite contender should be present");
  assert.ok(baseline, "Baseline contender should be present");
  assert.ok(elite.power > 140, "Elite contender should exceed 140 PWR, got " + elite.power);
  assert.equal(elite.power, elite.effectivePower);
  assert.ok(elite.level >= 4, "Elite contender should reach Dominant/Apex/Singularity level, got LV " + elite.level);
  assert.equal(elite.marketBacked, true);
  assert.ok(elite.marketSummary && elite.marketSummary.includes("Poly 74% YES"));
  assert.ok(elite.evidenceChips.length >= 2 && elite.evidenceChips.length <= 4);
  assert.ok(elite.evidenceChips.some((ch) => /Poly\+Kalshi|Poly 74% YES/i.test(ch)));
  assert.ok(elite.evidenceChips.some((ch) => /4-source cluster|4 sources/i.test(ch)));
  assert.ok(elite.power > baseline.power + 50, "Evidence-backed contender should strongly outrank baseline");

  // Level tier progression sanity check
  assert.equal(levelMetaForPower(70).level, 1);
  assert.equal(levelMetaForPower(92).level, 2);
  assert.equal(levelMetaForPower(110).level, 3);
  assert.equal(levelMetaForPower(130).level, 4);
  assert.equal(levelMetaForPower(155).level, 5);
  assert.equal(levelMetaForPower(185).level, 6);
});

test("contender eligibility uses status as the source of truth with read-only alive compatibility", () => {
  const signals = [
    { id: "status-a", title: "Federal Reserve announces emergency liquidity facility expansion for regional banks", source: "Reuters", sourceId: "reuters_macro", category: "Markets / Crypto", kind: "article", timestamp: "2026-12-18T14:50:00.000Z" },
    { id: "status-b", title: "CISA warns of actively exploited security flaw in enterprise networking appliances", source: "CISA", sourceId: "cisa_kev", category: "Tech / AI", kind: "alert", timestamp: "2026-12-18T14:40:00.000Z" },
  ];
  const state = createArenaState(signals, { nowMs: NOW_MS });
  const contender = state.contenders[0];

  assert.equal(contender.status, CONTENDER_STATE.ACTIVE);
  assert.equal(isContenderActive(contender), true);
  assert.equal(contender.alive, true, "Legacy read access remains derived from status");
  assert.equal(typeof Object.getOwnPropertyDescriptor(contender, "alive").get, "function");
  assert.equal(Object.getOwnPropertyDescriptor(contender, "alive").set, undefined);

  assert.equal(transitionContenderState(contender, "ELIMINATE"), true);
  assert.equal(contender.status, CONTENDER_STATE.ELIMINATED);
  assert.equal(isContenderActive(contender), false);
  assert.equal(contender.alive, false);
  assert.equal(transitionContenderState(contender, "ELIMINATE"), false, "Repeated elimination is rejected");

  const legacyInput = { ...state.contenders[1], status: undefined, alive: false };
  const legacyState = createArenaState([legacyInput], { nowMs: NOW_MS });
  assert.equal(legacyState.contenders[0].status, CONTENDER_STATE.ELIMINATED);
  assert.equal(legacyState.contenders[0].alive, false);
});

// ---------------------------------------------------------------------------
// 3. Deterministic Progression, Territory Normalization & Shrinking Zone
// ---------------------------------------------------------------------------

test("createArenaState & stepArenaRound are 100% deterministic with exact territory & shrinking zone", () => {
  const sampleSignals = [
    { id: "c1", title: "Federal Reserve emergency liquidity facility draws record bank demand", source: "Reuters", sourceId: "reuters_1", category: "Markets / Crypto", kind: "article", timestamp: "2026-12-18T14:50:00.000Z", metrics: { zScore: 3.1 } },
    { id: "c2", title: "Magnitude 6.2 earthquake jolts Chilean coastal mining corridor", source: "USGS", sourceId: "usgs_1", category: "World / Earth", kind: "event", timestamp: "2026-12-18T14:40:00.000Z", metrics: { magnitude: 6.2 } },
    { id: "c3", title: "CISA warns of actively exploited kernel flaw across cloud Linux fleets", source: "CISA", sourceId: "cisa_kev", category: "Tech / AI", kind: "alert", timestamp: "2026-12-18T14:20:00.000Z" },
    { id: "c4", title: "European central banks coordinate cross-border instant settlement pilot", source: "ECB", sourceId: "ecb_press", category: "Markets / Crypto", kind: "article", timestamp: "2026-12-18T12:00:00.000Z" },
    { id: "c5", title: "Global shipping alliances reroute container vessels around Red Sea chokepoint", source: "BBC", sourceId: "bbc_world", category: "Geopolitics", kind: "article", timestamp: "2026-12-18T11:30:00.000Z" },
    { id: "c6", title: "Open-source foundation releases next-generation WebAssembly runtime benchmark", source: "Hacker News", sourceId: "hn_top", category: "Tech / AI", kind: "article", timestamp: "2026-12-18T10:00:00.000Z" },
  ];

  const runA = createArenaState(sampleSignals, { nowMs: NOW_MS });
  const runB = createArenaState(sampleSignals, { nowMs: NOW_MS });

  assert.equal(runA.zoneRadius, 1.0);
  assert.ok(Math.abs(sumActiveTerritory(runA.contenders) - 100) <= 0.2);

  let prevZone = runA.zoneRadius;
  const logA = [];
  const logB = [];

  while (!runA.finished) {
    const clashA = stepArenaRound(runA);
    const clashB = stepArenaRound(runB);
    assert.ok(clashA && clashB);
    logA.push({ r: clashA.round, w: clashA.winnerId, l: clashA.loserId, p: clashA.winnerPowerAfter, z: clashA.zoneRadius });
    logB.push({ r: clashB.round, w: clashB.winnerId, l: clashB.loserId, p: clashB.winnerPowerAfter, z: clashB.zoneRadius });

    assert.ok(clashA.zoneRadius <= prevZone, "zoneRadius must shrink or hold as contenders fall");
    prevZone = clashA.zoneRadius;

    const sumPct = sumActiveTerritory(runA.contenders);
    assert.ok(Math.abs(sumPct - 100) <= 0.2, "Active territory must sum to 100%, got " + sumPct);
    assert.ok(clashA.winnerPowerAfter > clashA.winnerPowerBefore, "Winner must gain conquest PWR");
    assert.ok(clashA.territoryAbsorbedPct > 0, "Winner must absorb positive territory %");
    assert.ok(typeof clashA.reason === "string" && clashA.reason.length > 10, "Clash reason must be human-readable");
    assert.equal(typeof clashA.leveledUp, "boolean");
  }

  assert.deepEqual(logA, logB, "Identical inputs must produce identical round-by-round outcomes");
  assert.equal(runA.zoneRadius, 0.28, "Final survivor zoneRadius should converge to 0.28");

  const standings = rankArenaStandings(runA);
  assert.equal(standings.length, 6);
  assert.equal(standings[0].isChampion, true);
  assert.equal(standings[0].alive, true);
  assert.equal(standings[0].territoryPct, 100);
  assert.equal(standings.filter((s) => s.alive).length, 1);

  // Extra step after finish returns null cleanly
  assert.equal(stepArenaRound(runA), null);
});

// ---------------------------------------------------------------------------
// 4. 1-Minute Reinforcement Wave Support (injectWave & canInjectWave)
// ---------------------------------------------------------------------------

test("injectWave deduplicates active & eliminated, reinforces matches, rejects scraps, and drops fresh stories", () => {
  const initialSignals = [
    { id: "w1", title: "Federal Reserve weighs emergency rate cut after bond selloff", source: "Reuters", sourceId: "reuters_1", category: "Markets / Crypto", kind: "article", timestamp: "2026-12-18T14:40:00.000Z" },
    { id: "w2", title: "Major subsea fiber cable cut disrupts Atlantic internet routing", source: "BBC", sourceId: "bbc_tech", category: "Tech / AI", kind: "article", timestamp: "2026-12-18T14:30:00.000Z" },
    { id: "w3", title: "Nordic grid operators report record winter hydro reserve drawdown", source: "AP", sourceId: "ap_energy", category: "Geopolitics", kind: "article", timestamp: "2026-12-18T12:00:00.000Z" },
    { id: "w4", title: "Volcanic ash plume prompts aviation rerouting across North Pacific", source: "NOAA", sourceId: "noaa_vaac", category: "World / Earth", kind: "alert", timestamp: "2026-12-18T14:25:00.000Z" },
  ];

  const state = createArenaState(initialSignals, { nowMs: NOW_MS, maxContenders: 4 });
  const clash1 = stepArenaRound(state);
  assert.ok(clash1);
  const eliminatedId = clash1.loserId;
  const eliminatedTitle = clash1.loserTitle;
  const survivor = state.contenders.find((c) => c.alive && c.id === "w1") || state.contenders.find((c) => c.alive);
  const survivorPowerBefore = survivor.power;

  const incomingWave = [
    // Scrap -> must be rejected
    { id: "scrap-1", title: "PEPE +24.8%", sourceId: "binance_ticker24", kind: "metric" },
    // Duplicate of eliminated contender -> must NOT respawn
    { id: eliminatedId, title: eliminatedTitle, source: "Mirror", sourceId: "mirror_1", kind: "article" },
    // Corroborating story for an active survivor from a different publisher -> must REINFORCE
    {
      id: "corrob-1",
      title: survivor.title + " confirmed by central bank desk",
      source: "Financial Times",
      sourceId: "ft_live",
      category: survivor.signal.category,
      kind: "article",
      timestamp: "2026-12-18T14:58:00.000Z",
    },
    // Brand new story -> should drop into the open slot!
    {
      id: "fresh-1",
      title: "G7 finance ministers announce joint sovereign AI compute reserve treaty",
      source: "Bloomberg",
      sourceId: "bloomberg_policy",
      category: "Geopolitics",
      kind: "article",
      timestamp: "2026-12-18T14:59:00.000Z",
    },
  ];

  const preview = canInjectWave(state, incomingWave);
  assert.equal(preview.canInject, true);
  assert.ok(preview.reinforceCount >= 1);
  assert.ok(preview.freshCount >= 1);

  const zoneBefore = state.zoneRadius;
  const res = injectWave(state, incomingWave, { nowMs: NOW_MS });

  assert.equal(res.waveNumber, 1);
  assert.equal(res.added.length, 1, "Exactly 1 fresh story should fill the 1 open slot");
  assert.equal(res.added[0].id, "fresh-1");
  assert.equal(res.added[0].waveNumber, 1);
  assert.equal(res.reinforced.length, 1, "Active survivor should be reinforced");
  assert.equal(res.reinforced[0].contenderId, survivor.id);
  assert.ok(survivor.power > survivorPowerBefore, "Reinforced contender should gain PWR");
  assert.ok(res.skipped.some((s) => s.reason === "ticker_pct_scrap"));
  assert.ok(res.skipped.some((s) => s.reason === "duplicate"));
  assert.equal(state.contenders.filter((c) => c.id === eliminatedId && c.alive).length, 0, "Eliminated contender must never respawn");
  assert.ok(res.zoneRadius >= zoneBefore, "Zone radius should expand slightly when new entrants drop in");
  assert.ok(Math.abs(sumActiveTerritory(state.contenders) - 100) <= 0.2, "Active territory must stay normalized to 100%");
});

// ---------------------------------------------------------------------------
// 5. Backwards Compatibility: createArenaSession(...)
// ---------------------------------------------------------------------------

test("createArenaSession remains 100% drop-in compatible with legacy arena-3d.js calls", () => {
  const signals = [
    { id: "a1", title: "Central bank intervenes in currency markets after sharp yen slide", source: "Reuters", sourceId: "reuters_fx", category: "Markets / Crypto", kind: "article", timestamp: "2026-12-18T14:40:00.000Z" },
    { id: "a2", title: "Solar geomagnetic storm triggers high-latitude satellite drag alert", source: "NOAA SWPC", sourceId: "swpc_alerts", category: "World / Earth", kind: "alert", timestamp: "2026-12-18T14:35:00.000Z" },
    { id: "a3", title: "Critical remote code execution vulnerability patched in open-source proxy", source: "NVD", sourceId: "nvd_cves_recent", category: "Tech / AI", kind: "alert", timestamp: "2026-12-18T14:10:00.000Z" },
  ];

  const session = createArenaSession({ signals, nowMs: NOW_MS, maxContenders: 10 });
  assert.equal(session.getAlive().length, 3);
  assert.ok(session.getChampion());
  assert.equal(typeof session.getChampion().effectivePower, "number");
  assert.equal(typeof session.getChampion().territory, "number");

  const entry = session.stepClash();
  assert.ok(entry);
  assert.equal(entry.round, 1);
  assert.ok(entry.winner && entry.loser);
  assert.equal(typeof entry.winnerPower, "number");
  assert.ok(Array.isArray(entry.levelUps));
  assert.ok(Array.isArray(entry.evidenceTags));
  assert.equal(session.state.conqueredLedger.length, 1);
  assert.equal(session.state.combatLog.length, 1);
});

// ---------------------------------------------------------------------------
// 6. End-to-End Live Data Check (seed-snapshot.json + prediction-markets.json)
// ---------------------------------------------------------------------------

test("end-to-end against live seed-snapshot.json & prediction-markets.json: 0 ticker scraps & >100 PWR market-backed contenders", () => {
  const seedPath = "/workspace/mushroom-agents-tab/data/seed-snapshot.json";
  const pmPath = "/workspace/mushroom-agents-tab/data/prediction-markets.json";

  if (!fs.existsSync(seedPath) || !fs.existsSync(pmPath)) {
    return; // skip cleanly if run in an environment without live snapshot files
  }

  const seed = JSON.parse(fs.readFileSync(seedPath, "utf8"));
  const pm = JSON.parse(fs.readFileSync(pmPath, "utf8"));
  const signals = Array.isArray(seed.signals) ? seed.signals : [];
  const markets = Array.isArray(pm.markets) ? pm.markets : [];
  const snapNow = Date.parse(seed.generated_at || "") || NOW_MS;

  assert.ok(signals.length > 500, "Expected live seed-snapshot signals");
  assert.ok(markets.length > 100, "Expected live prediction markets");

  const contenders = buildContenders(signals, {
    markets,
    nowMs: snapNow,
    maxContenders: 14,
    sampleLimit: signals.length,
  });

  assert.equal(contenders.length, 14, "Should select 14 top story contenders");

  // 1. Verify ZERO ticker/price scraps
  for (const c of contenders) {
    assert.equal(
      isTickerOrTelemetryScrap(c.signal).rejected,
      false,
      "Contender should never be a ticker scrap: " + c.title,
    );
    assert.ok(
      !/^[A-Z0-9$.\-/]{1,14}\s*[+-]\d+(\.\d+)?%$/.test(c.title),
      "No ticker % titles allowed: " + c.title,
    );
    assert.ok(c.shortTitle.length >= 8 && c.shortTitle.length <= 43);
  }

  // 2. Verify multi-desk diversity
  const desks = new Set(contenders.map((c) => c.desk));
  assert.ok(desks.size >= 3, "Expected at least 3 distinct desks, got " + [...desks].join(", "));

  // 3. Verify market-backed contenders exceed 100 PWR
  const marketBackedOver100 = contenders.filter((c) => c.marketBacked && c.power > 100);
  assert.ok(
    marketBackedOver100.length >= 1,
    "Expected at least 1 live market-backed contender exceeding 100 PWR",
  );

  // 4. Play full Battle Royale to a single Reigning Champion
  const state = createArenaState(contenders, { nowMs: snapNow });
  let rounds = 0;
  while (!state.finished && rounds < 30) {
    const clash = stepArenaRound(state);
    assert.ok(clash);
    const sumPct = sumActiveTerritory(state.contenders);
    assert.ok(Math.abs(sumPct - 100) <= 0.2, "Round " + clash.round + " territory sum=" + sumPct);
    rounds += 1;
  }

  assert.equal(state.finished, true);
  assert.equal(rounds, 13);
  assert.equal(state.zoneRadius, 0.28);

  const standings = rankArenaStandings(state);
  const champ = standings[0];
  assert.equal(champ.isChampion, true);
  assert.equal(champ.territoryPct, 100);
  assert.ok(champ.power > 120, "Live champion should surpass 120 PWR, got " + champ.power);
});
