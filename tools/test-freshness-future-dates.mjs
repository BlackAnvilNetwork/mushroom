import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  isAllowedFutureCountdown,
  parseTimestampMs,
  sanitizeSignal,
  sanitizeSignalTimestamp,
} from "../assets/js/signal-hygiene.js";
import { pickPubMedTimestamp, pickEuropePmcTimestamp } from "../assets/js/adapters-wave2.js";
import { applyClusterBoost, fmtAge, scoreItem } from "../assets/js/util.js";
import { isWithinArenaMaxAge } from "../assets/js/arena-engine.js";
import { selectLiveGeopoliticsItems, selectMarketBackedArticles } from "../assets/js/observatory-live-select.js";
import { sanitizeCachedEntry } from "../assets/js/cache.js";
import { rankSignal } from "../assets/js/ranking.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");

const NOW_MS = Date.parse("2026-12-28T18:00:00Z");

test("PubMed & Europe PMC timestamp pickers reject ahead-of-print 2027 cover dates", () => {
  const pubmedRecord = {
    uid: "43191783",
    pubdate: "2027 Dec 31",
    epubdate: "2026 Dec 15",
    sortpubdate: "2027/12/31 00:00",
    history: [
      { pubstatus: "medline", date: "2026/12/18 11:32" },
      { pubstatus: "pubmed", date: "2026/12/15 17:35" },
      { pubstatus: "entrez", date: "2026/12/15 13:44" },
    ],
  };
  const pmTs = pickPubMedTimestamp(pubmedRecord, NOW_MS);
  assert.equal(pmTs, "2026-12-15T13:44:00.000Z");
  assert.ok(Date.parse(pmTs) <= NOW_MS);

  // Fallback to epubdate if history is absent
  const pmEpubOnly = pickPubMedTimestamp({ pubdate: "2027 Dec 31", epubdate: "2026 Dec 21", sortpubdate: "2027/12/31 00:00" }, NOW_MS);
  assert.ok(Date.parse(pmEpubOnly) <= NOW_MS);
  assert.ok(pmEpubOnly.startsWith("2026-12-21"));

  // Fallback to nowMs if every date is in the future
  const pmAllFuture = pickPubMedTimestamp({ pubdate: "2027 Dec 31", sortpubdate: "2027/12/31 00:00" }, NOW_MS);
  assert.equal(pmAllFuture, new Date(NOW_MS).toISOString());

  // Europe PMC skips 2027-08-18 firstPublicationDate and uses firstIndexDate 2026-12-12
  const epmcTs = pickEuropePmcTimestamp(
    { firstPublicationDate: "2027-08-18", firstIndexDate: "2026-12-12", pubYear: "2027" },
    NOW_MS,
  );
  assert.equal(epmcTs, "2026-12-12T00:00:00.000Z");
  assert.ok(Date.parse(epmcTs) <= NOW_MS);
});

test("sanitizeSignalTimestamp & sanitizeSignal clamp synthetic future dates while preserving allowlisted countdowns", () => {
  const pubmedFuture = {
    id: "pm-1",
    sourceId: "pubmed_ai",
    title: "Infertility-related psychological counseling and willingness to use artificial intelligence",
    url: "https://pubmed.ncbi.nlm.nih.gov/43191783/",
    timestamp: "2027-12-31T07:00:00Z",
    fetchedAt: "2026-12-28T17:30:00Z",
    metrics: {},
  };
  const cleanPm = sanitizeSignal(pubmedFuture, NOW_MS);
  assert.equal(cleanPm.timestamp, "2026-12-28T17:30:00.000Z");
  assert.equal(cleanPm.timestampClamped, true);
  assert.equal(cleanPm.rawTimestamp, "2027-12-31T07:00:00Z");

  // Ranking the sanitized signal gives real freshness (not 0/25 + "just now" contradiction)
  const r = rankSignal(cleanPm, NOW_MS);
  assert.ok(!r.breakdown.freshness.startsWith("0/"), `Expected non-zero freshness, got ${r.breakdown.freshness}`);

  // Allowlisted future countdown (SpaceDevs / CISA KEV) is preserved untouched
  const spacedevs = {
    id: "sd-1",
    sourceId: "spacedevs_events",
    title: "Upcoming launch event",
    url: "https://thespacedevs.com/event/1",
    timestamp: "2027-01-15T12:00:00Z",
    fetchedAt: "2026-12-28T17:00:00Z",
  };
  const cleanSd = sanitizeSignal(spacedevs, NOW_MS);
  assert.equal(cleanSd.timestamp, "2027-01-15T12:00:00Z");
  assert.equal(cleanSd.timestampClamped, undefined);

  // Safe when called via Array.prototype.map(sanitizeSignal) (numeric index ignored)
  const mapped = [pubmedFuture].map(sanitizeSignal);
  assert.ok(Date.parse(mapped[0].timestamp) <= Date.now() + 5 * 60_000);

  // Direct sanitizeSignalTimestamp helper without fetchedAt falls back to nowMs
  const direct = sanitizeSignalTimestamp("2027-12-31T00:00:00Z", NOW_MS, { sourceId: "europe_pmc_ai" });
  assert.equal(direct.wasFuture, true);
  assert.equal(direct.timestamp, new Date(NOW_MS).toISOString());
});

test("fmtAge never prints 'just now' for future timestamps and scoreItem penalizes unallowlisted future dates", () => {
  assert.notEqual(fmtAge("2027-12-31T07:00:00Z", NOW_MS), "just now");
  assert.equal(fmtAge("2027-12-31T07:00:00Z", NOW_MS), "scheduled");
  assert.equal(fmtAge("2027-01-05T18:00:00Z", NOW_MS), "in 8d");
  assert.equal(fmtAge("2026-12-28T17:59:45Z", NOW_MS), "just now");

  const futureScore = scoreItem({ sourceId: "pubmed_ai", timestamp: "2027-12-31T07:00:00Z", metrics: {} }, NOW_MS);
  const freshScore = scoreItem({ sourceId: "pubmed_ai", timestamp: "2026-12-28T17:55:00Z", metrics: {} }, NOW_MS);
  assert.ok(futureScore < 0.35, `Expected penalized future score < 0.35, got ${futureScore}`);
  assert.ok(freshScore > futureScore + 0.35, `Fresh score (${freshScore}) should strongly beat future score (${futureScore})`);
});

test("applyClusterBoost does not boost stale (>72h) or future-dated signals via related fresh news", () => {
  const stale = {
    id: "stale-1",
    sourceId: "pubmed_ai",
    title: "Artificial intelligence clinical counseling pregnancy outcomes study",
    timestamp: "2026-12-10T10:00:00Z",
    baseScore: 0.4,
    score: 0.4,
  };
  const future = {
    id: "future-1",
    sourceId: "europe_pmc_ai",
    title: "Artificial intelligence clinical counseling pregnancy prediction model",
    timestamp: "2027-12-31T00:00:00Z",
    baseScore: 0.3,
    score: 0.3,
  };
  const freshA = {
    id: "fresh-1",
    sourceId: "bbc_world_rss",
    title: "Artificial intelligence clinical counseling pregnancy guidelines released today",
    timestamp: "2026-12-28T17:30:00Z",
    baseScore: 0.65,
    score: 0.65,
  };
  const freshB = {
    id: "fresh-2",
    sourceId: "guardian_world_rss",
    title: "Artificial intelligence clinical counseling pregnancy review sparks debate",
    timestamp: "2026-12-28T17:45:00Z",
    baseScore: 0.66,
    score: 0.66,
  };

  applyClusterBoost([stale, future, freshA, freshB], NOW_MS);
  assert.equal(stale.score, 0.4, "Stale >72h signal must not receive cluster boost");
  assert.equal(future.score, 0.3, "Unallowlisted future signal must not receive cluster boost");
  assert.ok(freshA.score > 0.65, "Fresh signal A should receive cluster boost");
  assert.ok(freshB.score > 0.66, "Fresh signal B should receive cluster boost");
});

test("isWithinArenaMaxAge rejects future-dated cover timestamps (>5m ahead)", () => {
  assert.equal(isWithinArenaMaxAge({ id: "fut", timestamp: "2027-12-31T07:00:00Z" }, NOW_MS), false);
  assert.equal(isWithinArenaMaxAge({ id: "fut2", timestamp: new Date(NOW_MS + 10 * 60_000).toISOString() }, NOW_MS), false);
  assert.equal(isWithinArenaMaxAge({ id: "ok", timestamp: new Date(NOW_MS - 30 * 60_000).toISOString() }, NOW_MS), true);
});

test("Freshness-first surfacing promotes fresh related cluster member over 0/25 freshness lead", () => {
  const staleLead = {
    id: "sig-stale",
    sourceId: "pubmed_ai",
    source: "PubMed AI",
    categoryId: "world",
    category: "World / Earth",
    kind: "article",
    delivery: "browser_direct",
    title: "Future-dated artificial intelligence treaty briefing from ahead of print cover",
    url: "https://pubmed.ncbi.nlm.nih.gov/999999/",
    timestamp: "2027-12-31T07:00:00Z",
    score: 0.85,
  };
  const freshRelated = {
    id: "sig-fresh",
    sourceId: "bbc_world_rss",
    source: "BBC World",
    categoryId: "world",
    category: "World / Earth",
    kind: "article",
    delivery: "browser_direct",
    title: "Breaking artificial intelligence treaty talks resume in Geneva today",
    url: "https://www.bbc.com/news/world-ai-treaty-fresh",
    timestamp: "2026-12-28T17:40:00Z",
    score: 0.72,
  };
  const cluster = {
    token: "treaty",
    label: staleLead.title,
    url: staleLead.url,
    sourceId: staleLead.sourceId,
    signalId: staleLead.id,
    count: 2,
    sources: ["PubMed AI", "BBC World"],
    timestamp: staleLead.timestamp,
    memberIds: [staleLead.id, freshRelated.id],
  };

  const geo = selectLiveGeopoliticsItems({
    signals: [staleLead, freshRelated],
    clusters: [cluster],
    nowMs: NOW_MS,
    limit: 5,
  });
  assert.ok(geo.length >= 1);
  assert.equal(geo[0].title, freshRelated.title, "Fresh related article must be surfaced as cluster lead instead of 0/25 future lead");
  assert.equal(geo[0].url, freshRelated.url);
  assert.ok(geo[0].freshness > 0);

  // Market-backed selector also demotes 0/25 freshness items below fresh items
  const fakeMatch = { matches: [{ venue: "polymarket", correlationScore: 80, market: { id: "m1", question: "AI treaty?" } }], venuesMatched: ["polymarket"] };
  const mb = selectMarketBackedArticles({
    signals: [staleLead, freshRelated],
    getMatch: () => fakeMatch,
    nowMs: NOW_MS,
    limit: 5,
    maxPerMarket: 2,
  });
  assert.equal(mb[0].signal.id, freshRelated.id, "Fresh article must outrank 0/25 future article in market-backed surfacing");
});

test("sanitizeCachedEntry auto-heals future-dated signals stored in IndexedDB/localStorage cache", () => {
  const cachedEntry = {
    sourceId: "pubmed_ai",
    fetchedAt: "2026-12-28T17:00:00Z",
    ttlMinutes: 60,
    signals: [
      {
        id: "pm-cached",
        sourceId: "pubmed_ai",
        title: "Cached ahead-of-print paper",
        url: "https://pubmed.ncbi.nlm.nih.gov/43191783/",
        timestamp: "2027-12-31T00:00:00.000Z",
        fetchedAt: "2026-12-28T17:00:00Z",
      },
    ],
  };
  const { healed, changed } = sanitizeCachedEntry(cachedEntry, NOW_MS);
  assert.equal(changed, true);
  assert.equal(healed.signals[0].timestamp, "2026-12-28T17:00:00.000Z");
  assert.equal(healed.signals[0].timestampClamped, true);

  // Second pass is a no-op
  const second = sanitizeCachedEntry(healed, NOW_MS);
  assert.equal(second.changed, false);
});

test("Sanitizing data/seed-snapshot.json eliminates 100% of unallowlisted future timestamps", () => {
  const seed = JSON.parse(readFileSync(join(rootDir, "data/seed-snapshot.json"), "utf8"));
  const seedNowMs = Date.parse(seed.generated_at) || NOW_MS;
  const cleaned = (seed.signals || []).map((s) => sanitizeSignal(s, seedNowMs));
  const remainingUnallowlistedFuture = cleaned.filter((s) => {
    const ms = parseTimestampMs(s.timestamp);
    if (ms === null || ms <= seedNowMs + 5 * 60_000) return false;
    return !isAllowedFutureCountdown(s, seedNowMs);
  });
  assert.equal(remainingUnallowlistedFuture.length, 0, "Zero unallowlisted future timestamps after sanitizeSignal");
});
