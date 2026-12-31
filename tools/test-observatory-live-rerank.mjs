import { openMarkets } from "./fixtures/open-markets.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyze } from "../assets/js/stats.js";
import { findRelatedSignals } from "../assets/js/inspector-drawer.js";
import { buildMarketIndex } from "../assets/js/prediction-markets.js";
import {
  countMarketBackedSignals,
  isReadableArticleSignal,
  selectLiveGeopoliticsItems,
  selectMarketBackedArticles,
} from "../assets/js/observatory-live-select.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

test("Freshness decay lowers older geopolitical post rank and rotates fresher higher-signal post to top", () => {
  const t0 = Date.parse("2026-12-18T12:00:00.000Z");

  // Older high-corroboration post (2h old at t0)
  const olderCluster = {
    token: "tariff",
    label: "Trade ministers announce emergency tariff pause across Pacific ports",
    count: 5,
    sources: ["BBC World", "NYT World", "DW World"],
    channel: "Trade / semis",
    books: "FX / Equities",
    url: "https://www.bbc.com/news/world-tariff-pause",
    timestamp: "2026-12-18T10:00:00.000Z",
    sourceId: "news_bbc_world",
    signalId: "sig-old-tariff",
    delivery: "browser_direct",
  };

  // Fresh breaking geopolitical article arriving 24h later (at t1 = t0 + 26h)
  const t1 = t0 + 26 * 3_600_000;
  const freshGeoSignal = {
    id: "sig-fresh-ceasefire",
    sourceId: "news_bbc_middle_east",
    source: "BBC Middle East",
    category: "World",
    categoryId: "world",
    kind: "article",
    delivery: "browser_direct",
    title: "Mediators confirm binding maritime ceasefire corridor signed in Cairo",
    summary: "Regional foreign ministers signed the agreement with immediate port reopenings.",
    url: "https://www.bbc.com/news/world-middle-east-ceasefire",
    timestamp: new Date(t1 - 15 * 60_000).toISOString(), // 15 minutes old at t1
    score: 0.72,
    metrics: { outlets: 3 },
  };

  // At t0, the tariff cluster is fresh and sits at #1
  const atT0 = selectLiveGeopoliticsItems({
    signals: [],
    clusters: [olderCluster],
    nowMs: t0,
    limit: 6,
  });
  assert.equal(atT0.length, 1);
  assert.equal(atT0[0].title, olderCluster.label);
  const rankAtT0 = atT0[0].rank.score;

  // At t1 (26 hours later), the older cluster's Signal Rank has decayed, and the fresher article overtakes it at #1
  const atT1 = selectLiveGeopoliticsItems({
    signals: [freshGeoSignal],
    clusters: [olderCluster],
    nowMs: t1,
    limit: 6,
  });
  assert.equal(atT1.length, 2);
  assert.equal(atT1[0].id, freshGeoSignal.id, "Fresher high-signal geopolitical article must overtake decayed older cluster");
  assert.equal(atT1[1].title, olderCluster.label);
  assert.ok(atT1[1].rank.score < rankAtT0, `Expected older post to decay (${atT1[1].rank.score} < ${rankAtT0})`);
  assert.ok(atT1[0].rank.score >= atT1[1].rank.score, "Results must be sorted strictly by live decayed Signal Rank");
});

test("selectLiveGeopoliticsItems deduplicates cluster against its lead signal and excludes non-article telemetry", () => {
  const nowMs = Date.parse("2026-12-18T12:00:00.000Z");
  const leadUrl = "https://www.bbc.com/news/world-europe-12345";
  const cluster = {
    token: "summit",
    label: "European defense leaders agree on joint Baltic air-defense shield",
    count: 4,
    sources: ["BBC Europe", "DW World"],
    channel: "Defense",
    books: "Defense",
    url: leadUrl,
    timestamp: "2026-12-18T11:30:00.000Z",
    sourceId: "news_bbc_europe",
    delivery: "browser_direct",
  };
  const duplicateSignal = {
    id: "dup-1",
    sourceId: "news_bbc_europe",
    source: "BBC Europe",
    category: "World",
    title: "European defense leaders agree on joint Baltic air-defense shield",
    url: leadUrl,
    timestamp: "2026-12-18T11:30:00.000Z",
    score: 0.5,
  };
  const streamflowTelemetry = {
    id: "usgs-water-1",
    sourceId: "usgs_water",
    source: "USGS streamflow",
    category: "Earth",
    title: "COLORADO RIVER AT LEES FERRY, AZ: 6440 cfs",
    url: "https://waterdata.usgs.gov/monitoring-location/09380000/",
    timestamp: "2026-12-18T11:55:00.000Z",
    score: 0.9,
  };

  const items = selectLiveGeopoliticsItems({
    signals: [duplicateSignal, streamflowTelemetry],
    clusters: [cluster],
    nowMs,
    limit: 6,
  });
  assert.equal(items.length, 1, "Duplicate lead signal and streamflow telemetry must not appear");
  assert.equal(items[0].isCluster, true);
});

test("selectMarketBackedArticles returns only matched readable articles sorted by live decayed rank", () => {
  const seed = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/seed-snapshot.json"), "utf8"));
  const pm = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/prediction-markets.json"), "utf8"));
  const idx = buildMarketIndex(openMarkets(pm.markets));
  const nowMs = Date.now();

  const surfaced = selectMarketBackedArticles({
    signals: seed.signals,
    marketIndex: idx,
    nowMs,
    limit: 6,
    articlesOnly: true,
    maxPerMarket: 2,
  });

  assert.equal(surfaced.length, 6, "Should surface 6 readable market-backed articles on live seed data");

  // Verify strict descending Signal Rank order, valid matches, and zero duplicates
  const seenUrls = new Set();
  const marketCounts = new Map();
  for (let i = 0; i < surfaced.length; i++) {
    const item = surfaced[i];
    assert.ok(isReadableArticleSignal(item.signal), `Expected readable article: ${item.signal.title}`);
    assert.ok(item.match && item.match.matches.length > 0, "Each surfaced item must have real Polymarket/Kalshi matches");
    if (i > 0) {
      assert.ok(
        surfaced[i - 1].rank.score >= item.rank.score,
        `Expected descending live rank (${surfaced[i - 1].rank.score} >= ${item.rank.score})`,
      );
    }
    if (item.signal.url) {
      assert.ok(!seenUrls.has(item.signal.url), `Duplicate URL surfaced: ${item.signal.url}`);
      seenUrls.add(item.signal.url);
    }
    const mk = item.primaryMarketKey;
    marketCounts.set(mk, (marketCounts.get(mk) || 0) + 1);
    assert.ok(marketCounts.get(mk) <= 2, `Expected max 2 articles per primary market, got ${marketCounts.get(mk)}`);
  }

  const totalCount = countMarketBackedSignals(seed.signals, { marketIndex: idx });
  assert.ok(totalCount >= 50, `Expected substantial live market-backed signal count, got ${totalCount}`);
});

test("analyze() clusters preserve real timestamps for live decay ranking", () => {
  const seed = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "data/seed-snapshot.json"), "utf8"));
  const book = analyze(seed.signals);
  assert.ok(Array.isArray(book.clusters) && book.clusters.length > 0, "Expected non-empty clusters from seed snapshot");
  for (const c of book.clusters) {
    assert.ok(c.timestamp, `Cluster "${c.label}" must preserve newest member timestamp`);
    assert.ok(Number.isFinite(Date.parse(c.timestamp)), `Cluster timestamp must be parseable ISO: ${c.timestamp}`);
  }
});

test("Cluster with 2h-old member signal gets high freshness (never 0/25) and is never dragged down by 14h-old related items", () => {
  const nowMs = Date.parse("2026-12-18T14:00:00.000Z");
  const twoHoursAgo = new Date(nowMs - 2 * 3_600_000).toISOString();
  const fourteenHoursAgo = new Date(nowMs - 14 * 3_600_000).toISOString();

  const signals = [
    {
      id: "hegseth-1",
      sourceId: "nyt_home_rss",
      source: "NYT front",
      category: "World",
      title: "Hegseth calls social studies fake in education remarks",
      url: "https://www.nytimes.com/2026/12/18/us/hegseth-social-studies.html",
      timestamp: twoHoursAgo,
      delivery: "browser_direct",
      score: 0.55,
    },
    {
      id: "hegseth-2",
      sourceId: "dw_rss",
      source: "Deutsche Welle",
      category: "World",
      title: "Hegseth calls college a scam during speech",
      url: "https://www.dw.com/en/hegseth-college-speech",
      timestamp: twoHoursAgo,
      delivery: "browser_direct",
      score: 0.52,
    },
    {
      id: "hegseth-3",
      sourceId: "wired_rss",
      source: "WIRED",
      category: "World",
      title: "Hegseth's 'four Bs' speech draws Pentagon reaction",
      url: "https://www.wired.com/story/hegseth-four-bs-speech",
      timestamp: twoHoursAgo,
      delivery: "browser_direct",
      score: 0.5,
    },
    {
      id: "unrelated-italy",
      sourceId: "nyt_home_rss",
      source: "NYT front",
      category: "World",
      title: "Italy passes social media bill for minors",
      url: "https://www.nytimes.com/2026/12/18/world/italy-social-media-bill.html",
      timestamp: twoHoursAgo,
      delivery: "browser_direct",
      score: 0.4,
    },
    {
      id: "unrelated-hn",
      sourceId: "hn_top",
      source: "HN top",
      category: "Tech",
      title: "Show HN: Neon Brass synthesizer in WebAudio",
      url: "https://news.ycombinator.com/item?id=999999",
      timestamp: fourteenHoursAgo,
      delivery: "browser_direct",
      score: 0.4,
    },
    {
      id: "unrelated-mod",
      sourceId: "wired_rss",
      source: "WIRED",
      category: "Tech",
      title: "Tragedy of a social media moderator",
      url: "https://www.wired.com/story/tragedy-social-media-moderator",
      timestamp: fourteenHoursAgo,
      delivery: "browser_direct",
      score: 0.4,
    },
  ];

  // Even if a cluster arrives with missing timestamp (e.g. legacy digest), member resolution recovers the 2h-old timestamp
  const legacyClusterWithoutTs = {
    token: "hegseth",
    label: "Hegseth calls social studies fake in education remarks",
    count: 3,
    sources: ["NYT front", "Deutsche Welle", "WIRED"],
    channel: "Attention",
    books: "—",
    url: "https://www.nytimes.com/2026/12/18/us/hegseth-social-studies.html",
    memberIds: ["hegseth-1", "hegseth-2", "hegseth-3"],
  };

  const items = selectLiveGeopoliticsItems({
    signals,
    clusters: [legacyClusterWithoutTs],
    nowMs,
    limit: 6,
  });

  const clusterRow = items.find((i) => i.isCluster);
  assert.ok(clusterRow, "Cluster row should be surfaced");
  assert.equal(clusterRow.timestamp, twoHoursAgo, "Cluster must resolve newest genuine member timestamp (2h ago)");
  const freshnessNum = Number(String(clusterRow.rank.breakdown?.freshness || "0/25").split("/")[0]);
  assert.ok(freshnessNum >= 20, `Expected 2h-old cluster freshness >= 20/25, got ${clusterRow.rank.breakdown?.freshness}`);

  // Also verify analyze() builds the Hegseth cluster with 2h-old timestamp and excludes unrelated social media stories
  const book = analyze(signals);
  const hegsethCluster = book.clusters.find((c) => /hegseth/i.test(c.label));
  assert.ok(hegsethCluster, "analyze() should cluster the 3 Hegseth articles");
  assert.equal(hegsethCluster.timestamp, twoHoursAgo);

  // Verify findRelatedSignals matches genuine Hegseth stories and rejects loose 'social' / Show HN pollution
  const related = findRelatedSignals(
    { id: "hegseth-1", title: "Hegseth calls social studies fake in education remarks", category: "World" },
    signals,
  );
  const relatedIds = related.map((s) => s.id);
  assert.ok(relatedIds.includes("hegseth-2"), "Should include genuine Hegseth story 2");
  assert.ok(relatedIds.includes("hegseth-3"), "Should include genuine Hegseth story 3");
  assert.ok(!relatedIds.includes("unrelated-italy"), "Must NOT match unrelated 'Italy passes social media bill' on generic 'social'");
  assert.ok(!relatedIds.includes("unrelated-hn"), "Must NOT match unrelated 'Show HN: Neon Brass'");
  assert.ok(!relatedIds.includes("unrelated-mod"), "Must NOT match unrelated 'Tragedy of a social media moderator'");
});
