import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  sanitizeSignalUrl,
  sanitizeNumericMetric,
  isAllowedFutureCountdown,
  parseDueDeadline,
  classifyFreshness,
  sanitizeSignal,
} from "../assets/js/signal-hygiene.js";
import {
  MAD_SCALE_CONSTANT,
  MIN_COHORT_SIZE,
  median,
  mad,
  robustZScore,
  assignCohort,
} from "../assets/js/cohort-stats.js";
import {
  DEFAULT_PUBLISHER_FAMILIES,
  resolvePublisherFamily,
  resolveCountry,
  resolveAsset,
  extractVulnerabilityIds,
} from "../assets/js/entity-registry.js";
import {
  detectSignalType,
  buildCohortContext,
  buildIntelligenceProfile,
} from "../assets/js/intelligence-badges.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");
const golden = JSON.parse(readFileSync(join(__dirname, "fixtures/pr-a-golden.json"), "utf8"));
const refNowMs = Date.parse(golden.referenceNowIso);

test("PR A constants match Lean 4 golden specification", () => {
  assert.equal(MAD_SCALE_CONSTANT, golden.constants.MAD_SCALE_CONSTANT);
  assert.equal(MIN_COHORT_SIZE, golden.constants.MIN_COHORT_SIZE);
});

test("URL hygiene gate matches golden fixtures", () => {
  for (const tc of golden.urlHygiene) {
    assert.equal(sanitizeSignalUrl(tc.input), tc.expected, `URL: ${String(tc.input)}`);
  }
});

test("Numeric metric sentinel gate matches golden fixtures", () => {
  for (const tc of golden.numericMetrics) {
    assert.equal(sanitizeNumericMetric(tc.val, tc.opts), tc.expected, `Metric: ${String(tc.val)}`);
  }
  assert.equal(sanitizeNumericMetric(NaN), null);
  assert.equal(sanitizeNumericMetric(Infinity), null);
  assert.equal(sanitizeNumericMetric(-Infinity), null);
});

test("Allowlisted future countdown gate blocks synthetic 2027-2034 dates", () => {
  for (const tc of golden.futureCountdowns) {
    assert.equal(
      isAllowedFutureCountdown({ sourceId: tc.sourceId, timestamp: tc.timestamp }, refNowMs),
      tc.expected,
      `Future countdown: ${tc.sourceId} @ ${tc.timestamp}`
    );
  }
});

test("CISA KEV due deadline parser matches golden fixtures (UTC end-of-day guard)", () => {
  for (const tc of golden.dueDeadlines) {
    const res = parseDueDeadline({ metrics: { due: tc.due } }, refNowMs);
    assert.ok(res, `Expected deadline for ${tc.due}`);
    assert.equal(res.status, tc.expectedStatus);
    assert.equal(res.daysDelta, tc.expectedDaysDelta);
    assert.equal(res.label, tc.expectedLabel);
  }
});

test("Freshness classifier matches golden fixtures", () => {
  for (const tc of golden.freshness) {
    const res = classifyFreshness(tc.ts, refNowMs, tc.sourceId);
    assert.ok(res);
    assert.equal(res.status, tc.expectedStatus);
    assert.equal(res.stale, tc.expectedStale);
    assert.equal(res.label, tc.expectedLabel);
  }
});

test("Cohort median / MAD / robust z-score match golden fixtures", () => {
  for (const tc of golden.cohortStats.medianCases) {
    assert.equal(median(tc.values), tc.expected);
  }
  for (const tc of golden.cohortStats.madCases) {
    const med = median(tc.values);
    assert.equal(med, tc.expectedMedian);
    assert.equal(mad(tc.values, med), tc.expectedMad);
  }
  for (const tc of golden.cohortStats.robustZCases) {
    const z = robustZScore(tc.value, tc.med, tc.madVal, tc.cohortSize);
    if (tc.expected === null) {
      assert.equal(z, null);
    } else {
      assert.ok(Math.abs(z - tc.expected) < 1e-12, `Expected ${tc.expected}, got ${z}`);
    }
  }
  for (const tc of golden.cohortStats.assignCohortCases) {
    assert.equal(assignCohort(tc.signal), tc.expected);
  }
});

test("Publisher-family registry has 1:1 parity with data/publisher-families.json", () => {
  const jsonMap = JSON.parse(readFileSync(join(rootDir, "data/publisher-families.json"), "utf8"));
  assert.deepEqual(DEFAULT_PUBLISHER_FAMILIES.sourceIdPrefixes, jsonMap.sourceIdPrefixes);
  assert.deepEqual(DEFAULT_PUBLISHER_FAMILIES.domainToFamily, jsonMap.domainToFamily);

  for (const tc of golden.publisherFamilies) {
    assert.equal(resolvePublisherFamily(tc.signal, jsonMap), tc.expected);
  }
});

test("Starter entity registry resolves countries, assets, CVEs, and GHSAs", () => {
  for (const tc of golden.entityRegistry.countries) {
    assert.equal(resolveCountry(tc.input), tc.expected);
  }
  for (const tc of golden.entityRegistry.assets) {
    assert.equal(resolveAsset(tc.input), tc.expected);
  }
  for (const tc of golden.entityRegistry.vulnerabilities) {
    const { cves, ghsas } = extractVulnerabilityIds(tc.text);
    assert.deepEqual(cves, tc.expectedCves);
    assert.deepEqual(ghsas, tc.expectedGhsas);
  }
});

test("Source-ID classifiers & badge emitters enforce strict domain accuracy", () => {
  for (const tc of golden.classifierInvariants) {
    assert.equal(detectSignalType(tc.signal), tc.expectedType, `Classifier: ${tc.signal.sourceId}`);
  }

  // Overdue KEV emits OVERDUE + KEV + ADVISORY
  const kevCtx = buildCohortContext([], { referenceNowMs: refNowMs });
  const kevProfile = buildIntelligenceProfile(
    { sourceId: "cisa_kev", title: "CVE-2026-0001", timestamp: "2026-12-10T00:00:00Z", metrics: { due: "2026-12-14", epss: 0.85 } },
    kevCtx
  );
  const kevLabels = kevProfile.badges.map((b) => b.label);
  assert.ok(kevLabels.includes("OVERDUE"));
  assert.ok(kevLabels.includes("KEV"));
  assert.ok(kevLabels.includes("ADVISORY"));
  assert.ok(kevProfile.badges.some((b) => b.family === "prediction" && b.label === "EPSS 85%"));

  // Prediction market emits prediction family
  const predProfile = buildIntelligenceProfile(
    { sourceId: "polymarket_macro", title: "Fed cut?", timestamp: "2026-12-18T08:00:00Z", metrics: { probability: 0.68 } },
    kevCtx
  );
  assert.ok(predProfile.badges.some((b) => b.family === "prediction" && b.label === "68% ODDS"));

  // Social TRENDING requires velocity threshold
  const socialCohort = [10, 12, 15, 18, 20, 22, 25, 28, 30, 500].map((pts, i) => ({
    id: `hn-${i}`,
    sourceId: "hn_top",
    title: `HN Story ${i}`,
    timestamp: "2026-12-18T08:00:00Z",
    metrics: { points: pts },
  }));
  const socCtx = buildCohortContext(socialCohort, { referenceNowMs: refNowMs });
  const lowProfile = buildIntelligenceProfile(socialCohort[0], socCtx);
  const highProfile = buildIntelligenceProfile(socialCohort[9], socCtx);
  assert.equal(lowProfile.badges.some((b) => b.label === "TRENDING"), false);
  assert.equal(highProfile.badges.some((b) => b.label === "TRENDING"), true);
});

test("Adapters have no clock-bucketed Date.now() keys", () => {
  const adapterFiles = [
    "assets/js/adapters.js",
    "assets/js/adapters-science.js",
    "assets/js/adapters-wave2.js",
    "assets/js/adapters-wave3.js",
  ];
  for (const rel of adapterFiles) {
    const src = readFileSync(join(rootDir, rel), "utf8");
    assert.equal(/key:.*Date\.now\(\)/.test(src), false, `Found Date.now() in key: in ${rel}`);
  }
});

test("Live data/seed-snapshot.json satisfies all PR A accuracy invariants", () => {
  const seed = JSON.parse(readFileSync(join(rootDir, "data/seed-snapshot.json"), "utf8"));
  const sigs = (seed.signals || []).map(sanitizeSignal);
  const seedNowMs = Date.parse(seed.generated_at);
  const ctx = buildCohortContext(sigs, { referenceNowMs: seedNowMs });

  let badUrls = 0;
  let overdue = 0;
  let dueToday = 0;
  let provenance = 0;
  let nSources = 0;
  let maxNSources = 0;
  let trending = 0;
  let badQuake = 0;
  let badWeather = 0;
  let badFuture = 0;

  const syntheticSources = new Set(["ripe_atlas", "openalex_recent", "pubmed_ai", "openfda_drugs", "apple_podcasts_us", "cve_circl"]);

  for (const s of sigs) {
    if (s.url !== null && !/^https?:\/\//i.test(s.url)) badUrls++;
    const p = buildIntelligenceProfile(s, ctx);
    if (p.signalType === "earthquakes" && (s.sourceId === "usgs_water" || s.sourceId === "volcano_usgs")) badQuake++;
    if (p.signalType === "weather" && !/^(nws_alerts|gdacs_)/.test(s.sourceId)) badWeather++;
    for (const b of p.badges) {
      if (b.label === "OVERDUE") overdue++;
      if (b.label === "DUE TODAY") dueToday++;
      if (b.family === "provenance") provenance++;
      if (b.family === "confidence" && /SOURCES$/.test(b.label)) {
        nSources++;
        if (b.value > maxNSources) maxNSources = b.value;
      }
      if (b.label === "TRENDING") trending++;
      if (b.family === "temporal" && syntheticSources.has(s.sourceId)) badFuture++;
    }
  }

  assert.equal(badUrls, 0, "0 non-HTTP URLs after sanitizeSignal");
  assert.equal(overdue, 34, "34 past-due CISA KEVs in the 2026-12-28 seed emit OVERDUE");
  assert.equal(dueToday, 0, "0 due-today CISA KEVs in the 2026-12-28 seed emit DUE TODAY");
  assert.ok(provenance > 500, `Expected >500 provenance badges, got ${provenance}`);
  assert.ok(nSources < 500 && maxNSources <= 15, `N SOURCES dramatically reduced: ${nSources}, max=${maxNSources}`);
  assert.ok(trending < 250 && trending > 20, `TRENDING velocity-thresholded: ${trending}`);
  assert.equal(badQuake, 0, "0 earthquake misfires on usgs_water/volcano_usgs");
  assert.equal(badWeather, 0, "0 weather misfires on non-weather sources");
  assert.equal(badFuture, 0, "0 synthetic 2027-2034 future countdowns");
});
