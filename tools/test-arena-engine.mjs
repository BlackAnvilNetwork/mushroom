import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ARENA_DESKS,
  buildContenders,
  canInjectWave,
  classifyArenaDesk,
  createArenaSession,
  createArenaState,
  formatShortTitle,
  injectWave,
  isStoryContender,
  isTickerOrTelemetryScrap,
  levelMetaForPower,
  ARENA_MAX_AGE_HOURS,
  ARENA_MAX_AGE_MS,
  isWithinArenaMaxAge,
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
    { id: eliminatedId, title: eliminatedTitle, source: "Mirror", sourceId: "mirror_1", kind: "article", timestamp: "2026-12-18T14:45:00.000Z" },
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

// ---------------------------------------------------------------------------
// 8. Strict 36-Hour Maximum Age Cap
// ---------------------------------------------------------------------------

const HOUR_MS = 60 * 60 * 1000;
const AGE_TOPICS = [
  "Federal Reserve signals surprise rate cut after inflation cools",
  "Magnitude earthquake strikes coastal region triggering tsunami advisory",
  "CISA adds exploited zero-day vulnerability in VPN appliances to catalog",
  "European regulators approve landmark cross-border digital payments rules",
  "Major shipping alliance reroutes container vessels around strait closure",
  "Open-source foundation releases next-generation runtime security audit",
  "Central bank intervenes in currency markets after sharp currency slide",
  "Solar geomagnetic storm triggers high-latitude satellite drag alert",
  "Volcanic ash plume prompts aviation rerouting across northern corridor",
  "Nordic grid operators report record winter hydroelectric reserve drawdown",
  "National health agency expands vaccine rollout after outbreak warning",
  "Semiconductor makers announce new fabrication plant investment plan",
];

function agedStory(id, ageHours, nowMs, extra = {}) {
  const idx = Math.abs(stableHashForTest(id)) % AGE_TOPICS.length;
  return {
    id,
    title: AGE_TOPICS[idx] + " (report " + id + ")",
    source: "Reuters",
    sourceId: "reuters_world",
    category: ["Markets / Crypto", "World / Earth", "Tech / AI", "Geopolitics"][idx % 4],
    kind: "article",
    url: "https://example.com/" + id,
    timestamp: new Date(nowMs - ageHours * HOUR_MS).toISOString(),
    ...extra,
  };
}
function stableHashForTest(str) {
  let h = 0;
  for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h;
}
function ageHoursOf(c, nowMs) {
  return (nowMs - Date.parse(c.signal?.timestamp || c.timestamp)) / HOUR_MS;
}

test("36h cap: constants are exported and posts up to exactly 36.0h old are eligible", () => {
  assert.equal(ARENA_MAX_AGE_HOURS, 36);
  assert.equal(ARENA_MAX_AGE_MS, 36 * HOUR_MS);
  const signals = [1, 24, 35.9, 36.0].map((h, i) => agedStory("ok" + i, h, NOW_MS));
  for (const s of signals) assert.equal(isWithinArenaMaxAge(s, NOW_MS), true, s.id);
  const contenders = buildContenders(signals, { nowMs: NOW_MS, maxContenders: 14 });
  assert.deepEqual(contenders.map((c) => c.id).sort(), ["ok0", "ok1", "ok2", "ok3"]);
  const state = createArenaState(signals, { nowMs: NOW_MS });
  assert.equal(state.contenders.length, 4);
  const session = createArenaSession({ signals, nowMs: NOW_MS });
  assert.equal(session.state.contenders.length, 4);
});

test("36h cap: posts older than 36h are strictly excluded even with huge scores", () => {
  const fresh = [agedStory("fresh-a", 2, NOW_MS), agedStory("fresh-b", 30, NOW_MS)];
  const stale = [36.1, 48, 72, 24 * 7].map((h, i) =>
    agedStory("stale" + i, h, NOW_MS, {
      rank: { score: 98, tier: "S" },
      score: 99,
      metrics: { zScore: 6, sources: 8, mentions: 500 },
      pmMatch: { matches: [{ venue: "polymarket", yesProb: 0.8, correlationScore: 95 }], venuesMatched: ["polymarket", "kalshi"] },
    }),
  );
  for (const s of stale) assert.equal(isWithinArenaMaxAge(s, NOW_MS), false, s.id);
  const clusters = stale.map((s) => ({ title: s.title, count: 8 }));
  const contenders = buildContenders([...stale, ...fresh], { nowMs: NOW_MS, clusters, maxContenders: 14 });
  assert.deepEqual(contenders.map((c) => c.id).sort(), ["fresh-a", "fresh-b"]);
  const state = createArenaState([...stale, ...fresh], { nowMs: NOW_MS, clusters });
  assert.ok(state.contenders.every((c) => ageHoursOf(c, NOW_MS) <= 36));
  assert.equal(state.contenders.length, 2);
});

test("36h cap: no fallback backfill of stale posts when the fresh pool is small or empty", () => {
  const stale = Array.from({ length: 20 }, (_, i) => agedStory("old" + i, 40 + i * 3, NOW_MS, { rank: { score: 97 } }));
  const one = buildContenders([...stale, agedStory("lone", 5, NOW_MS)], { nowMs: NOW_MS, maxContenders: 14 });
  assert.deepEqual(one.map((c) => c.id), ["lone"]);
  const none = buildContenders(stale, { nowMs: NOW_MS, maxContenders: 14 });
  assert.equal(none.length, 0);
  const emptyState = createArenaState(stale, { nowMs: NOW_MS });
  assert.equal(emptyState.contenders.length, 0);
  assert.equal(emptyState.finished, true);
  assert.equal(stepArenaRound(emptyState), null);

  // Stale posts ahead in the input must not consume the sampleLimit window either.
  const manyStale = Array.from({ length: 600 }, (_, i) => agedStory("bulk" + i, 50, NOW_MS));
  const tail = buildContenders([...manyStale, agedStory("tail", 3, NOW_MS)], { nowMs: NOW_MS });
  assert.deepEqual(tail.map((c) => c.id), ["tail"]);
});

test("36h cap: missing or unparseable timestamps fail closed; aliases are honored", () => {
  assert.equal(isWithinArenaMaxAge({ id: "x", title: "No timestamp story here" }, NOW_MS), false);
  assert.equal(isWithinArenaMaxAge({ timestamp: "not-a-date" }, NOW_MS), false);
  assert.equal(isWithinArenaMaxAge({ timestamp: null, publishedAt: new Date(NOW_MS - HOUR_MS).toISOString() }, NOW_MS), true);
  assert.equal(isWithinArenaMaxAge({ published_at: new Date(NOW_MS - 50 * HOUR_MS).toISOString() }, NOW_MS), false);
  assert.equal(isWithinArenaMaxAge({ timestamp: NOW_MS - 2 * HOUR_MS }, NOW_MS), true);
  const noTs = { id: "nots", title: "Untimed story about a major policy announcement today", source: "AP", kind: "article" };
  assert.equal(buildContenders([noTs, agedStory("timed", 1, NOW_MS)], { nowMs: NOW_MS }).map((c) => c.id).join(), "timed");
});

test("36h cap: wave injection never adds, reinforces from, or previews stale posts", () => {
  const state = createArenaState(
    [agedStory("base-a", 1, NOW_MS), agedStory("base-b", 2, NOW_MS), agedStory("base-c", 3, NOW_MS)],
    { nowMs: NOW_MS, maxContenders: 3 },
  );
  stepArenaRound(state, { nowMs: NOW_MS });
  const wave = [
    agedStory("wave-stale", 49, NOW_MS, { rank: { score: 98 } }),
    agedStory("wave-fresh", 1, NOW_MS),
    { id: "wave-nots", title: "Untimed challenger story entering the live pulse feed", source: "BBC", kind: "article" },
  ];
  const preview = canInjectWave(state, wave, { nowMs: NOW_MS });
  assert.equal(preview.freshCount, 1);
  const res = injectWave(state, wave, { nowMs: NOW_MS, maxActive: 10, maxPerWave: 10 });
  assert.deepEqual(res.added.map((c) => c.id), ["wave-fresh"]);
  assert.ok(res.skipped.some((s) => s.id === "wave-stale" && s.reason === "stale_over_36h"));
  assert.ok(res.skipped.some((s) => s.id === "wave-nots" && s.reason === "stale_over_36h"));
  assert.ok(!state.contenders.some((c) => c.id === "wave-stale" || c.id === "wave-nots"));
});

test("36h cap: live refresh / re-ranking retires contenders as they age past 36h", () => {
  const signals = [agedStory("aging", 30, NOW_MS), agedStory("young-a", 1, NOW_MS), agedStory("young-b", 2, NOW_MS)];
  const session = createArenaSession({ signals, nowMs: NOW_MS, maxContenders: 10 });
  assert.ok(session.state.contenders.some((c) => c.id === "aging"));

  // 5h later the 30h-old post is 35h old: still allowed.
  injectWave(session.state, signals, { nowMs: NOW_MS + 5 * HOUR_MS, maxActive: 10, maxPerWave: 10 });
  assert.ok(session.state.contenders.some((c) => c.id === "aging"));

  // 7h later it is 37h old: retired from the session entirely (bench included).
  const later = NOW_MS + 7 * HOUR_MS;
  injectWave(session.state, signals, { nowMs: later, maxActive: 10, maxPerWave: 10 });
  assert.ok(!session.state.contenders.some((c) => c.id === "aging"), "37h-old post must leave the arena");
  assert.ok(session.state.contenders.every((c) => ageHoursOf(c, later) <= 36));
  assert.deepEqual(session.getAlive().map((c) => c.id).sort(), ["young-a", "young-b"]);

  // Clash stepping also enforces the cap as time advances.
  const st = createArenaState(signals, { nowMs: NOW_MS });
  stepArenaRound(st, { nowMs: NOW_MS + 8 * HOUR_MS });
  assert.ok(!st.contenders.some((c) => c.id === "aging"));

  // Prebuilt contender input is capped too.
  const pre = buildContenders(signals, { nowMs: NOW_MS });
  const rebuilt = createArenaState(pre, { nowMs: NOW_MS + 8 * HOUR_MS });
  assert.ok(!rebuilt.contenders.some((c) => c.id === "aging"));
});

test("36h cap: real seed snapshot yields zero arena contenders older than 36h", () => {
  const seed = JSON.parse(fs.readFileSync(new URL("../data/seed-snapshot.json", import.meta.url), "utf8"));
  const snapNow = Date.parse(seed.generated_at || "") || NOW_MS;
  const contenders = buildContenders(seed.signals || [], { nowMs: snapNow, maxContenders: 28, sampleLimit: (seed.signals || []).length });
  assert.ok(contenders.length > 0);
  for (const c of contenders) assert.ok(ageHoursOf(c, snapNow) <= 36, "stale contender: " + c.title);
  const state = createArenaState(seed.signals || [], { nowMs: snapNow, maxContenders: 28 });
  injectWave(state, seed.signals || [], { nowMs: snapNow + 12 * HOUR_MS, maxActive: 28, maxPerWave: 28 });
  for (const c of state.contenders) assert.ok(ageHoursOf(c, snapNow + 12 * HOUR_MS) <= 36, "stale after refresh: " + c.title);
});
