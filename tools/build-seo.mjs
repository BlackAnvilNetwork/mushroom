#!/usr/bin/env node
/**
 * Master SEO, GEO/AEO, SSR & CWV Build Pipeline for Mushroom
 * Can be run standalone (`node tools/build-seo.mjs`) from committed data/*.json
 * and is invoked automatically at the end of `node tools/build-seed.mjs`.
 *
 * Generates:
 *   1. data/hero-seed.json (<120 KB fast initial boot payload)
 *   2. assets/css/bundle.min.css (consolidated minified stylesheet)
 *   3. s/<short-id>.html (noindex, follow + canonical -> /signal/<slug>/)
 *   4. signal/<slug>-<short-id>/index.html (200 canonical crawler-readable pages)
 *   5. Friendly root-level preview pages and data/share-index.json
 *   6. Static hubs: dark-movers/, spreads/, desks/, desks/<desk>/, digest/, digest/YYYY-MM-DD/, methodology/, datasets/
 *   7. robots.txt, llms.txt, llms-full.txt, sitemap.xml
 *   8. index.html pre-rendered SSR shell + root JSON-LD @graph + CWV head fixes
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyContentDesk, primeSignalRanks } from "../assets/js/ranking.js";
import { isLiveOutcome, buildMarketIndex, matchMarketsForSignal } from "../assets/js/prediction-markets.js";
import { computeTensionProfile, findDarkMovers } from "../assets/js/market-tension.js";
import { cleanText, computeRelevancy } from "../assets/js/share-utils.js";
import { getSiteConfig } from "./site-config.mjs";
import { buildCssBundle } from "./build-css-bundle.mjs";
import { buildSharePages } from "./build-share-pages.mjs";
import { buildSeoHubs } from "./build-seo-hubs.mjs";
import { buildSitemap } from "./build-sitemap.mjs";
import { buildSsrShell } from "./build-ssr-shell.mjs";
import { DESK_ORDER } from "./seo-templates.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

/**
 * Emit a compact (<120 KB) above-the-fold hero-seed.json so initial browser boot
 * paints immediately without waiting for the 4 MB full seed-snapshot.json.
 */
export async function buildHeroSeed({
  rootDir = ROOT_DIR,
  signals = [],
  health = [],
  generatedAt = new Date().toISOString(),
  maxBytes = 118 * 1024,
} = {}) {
  // Select desk-diversified top signals
  const byDesk = new Map(DESK_ORDER.map((d) => [d, []]));
  for (const s of signals) {
    if (!s || !s.id || !s.title) continue;
    const d = classifyContentDesk(s);
    if (!byDesk.has(d)) byDesk.set(d, []);
    byDesk.get(d).push(s);
  }
  for (const bucket of byDesk.values()) {
    bucket.sort((a, b) => computeRelevancy(b).score - computeRelevancy(a).score);
  }

  const picked = [];
  const seen = new Set();
  const perDeskLimit = 22;
  for (let round = 0; round < perDeskLimit; round++) {
    for (const d of DESK_ORDER) {
      const bucket = byDesk.get(d) || [];
      if (round < bucket.length) {
        const sig = bucket[round];
        if (!seen.has(sig.id)) {
          seen.add(sig.id);
          picked.push({
            id: sig.id,
            title: cleanText(sig.title, 150),
            summary: cleanText(sig.summary || "", 180),
            soundByte: cleanText(sig.soundByte || "", 140),
            category: sig.category,
            categoryId: sig.categoryId,
            source: sig.source,
            sourceId: sig.sourceId,
            kind: sig.kind,
            url: sig.url,
            timestamp: sig.timestamp,
            score: sig.score,
            metrics: sig.metrics || {},
            tags: Array.isArray(sig.tags) ? sig.tags.slice(0, 5) : [],
          });
        }
      }
    }
  }

  const compactHealth = (health || []).map((h) => ({
    sourceId: h.sourceId,
    name: h.name,
    categoryId: h.categoryId,
    status: h.status,
    count: h.count,
    fetchedAt: h.fetchedAt,
  }));

  let heroSignals = picked;
  let payload = JSON.stringify({
    generated_at: generatedAt,
    generator: "tools/build-seo.mjs",
    partial: true,
    total_signals_available: signals.length,
    signals: heroSignals,
    health: compactHealth,
  });

  // Guarantee strictly under maxBytes (< 120 KB)
  while (Buffer.byteLength(payload, "utf8") > maxBytes && heroSignals.length > 30) {
    heroSignals = heroSignals.slice(0, Math.floor(heroSignals.length * 0.85));
    payload = JSON.stringify({
      generated_at: generatedAt,
      generator: "tools/build-seo.mjs",
      partial: true,
      total_signals_available: signals.length,
      signals: heroSignals,
      health: compactHealth,
    });
  }

  const outPath = join(rootDir, "data", "hero-seed.json");
  await writeFile(outPath, payload, "utf8");
  return { outPath, bytes: Buffer.byteLength(payload, "utf8"), signalCount: heroSignals.length };
}

export async function buildAllSeo({
  rootDir = ROOT_DIR,
  signals = null,
  health = null,
  generatedAt = null,
  shareLimit = 200,
} = {}) {
  const config = getSiteConfig(rootDir);

  let sigs = signals;
  let hlth = health;
  let genAt = generatedAt;

  if (!Array.isArray(sigs)) {
    const snap = JSON.parse(await readFile(join(rootDir, "data", "seed-snapshot.json"), "utf8"));
    sigs = snap.signals || [];
    hlth = snap.health || [];
    genAt = genAt || snap.generated_at || new Date().toISOString();
  }
  if (!genAt) genAt = new Date().toISOString();

  // Prime deterministic relevancy ranks on signals
  primeSignalRanks(sigs);

  // Load prediction markets & compute live Two Forces tension + Dark Movers
  let markets = [];
  let marketSnapshotAt = null;
  let marketMatches = new Map();
  let tensionBySignalId = new Map();
  let darkMovers = [];
  let tensionRows = [];

  try {
    const pmSnap = JSON.parse(await readFile(join(rootDir, "data", "prediction-markets.json"), "utf8"));
    marketSnapshotAt = pmSnap.generated_at || null;
    markets = Array.isArray(pmSnap.markets) ? pmSnap.markets.filter(m => isLiveOutcome(m)) : [];
    if (markets.length) {
      const mIndex = buildMarketIndex(markets);
      const rankedForMatch = [...sigs]
        .sort((a, b) => computeRelevancy(b).score - computeRelevancy(a).score)
        .slice(0, 600);
      for (const sig of rankedForMatch) {
        const mm = matchMarketsForSignal(sig, mIndex);
        if (mm && Array.isArray(mm.matches) && mm.matches.length > 0) {
          marketMatches.set(sig.id, mm);
          const prof = computeTensionProfile(sig, mm);
          if (prof) {
            tensionBySignalId.set(sig.id, prof);
            const topMarket = mm.matches[0]?.market || null;
            if (topMarket) {
              tensionRows.push({ signal: sig, profile: prof, topMarket });
            }
          }
        }
      }
      const rawDarkMovers = findDarkMovers(markets, sigs, { limit: 30, minConviction: 35 });
      darkMovers = rawDarkMovers.map((dm) => ({
        market: dm.predictionMarkets?.matches?.[0]?.market || {
          question: dm.title,
          venue: dm.source,
          yesProb: dm.metrics?.yesProb,
          change1h: dm.metrics?.change1h,
          change24h: dm.metrics?.change24h,
          volume24h: dm.metrics?.volume24h,
          url: dm.url,
        },
        adjacentSignals: dm.adjacentSignals || [],
        tension: dm.tension || null,
      }));
    }
  } catch (err) {
    console.warn("Prediction markets enrichment skipped:", err?.message || err);
  }

  // 1. Hero seed (<120 KB)
  const heroRes = await buildHeroSeed({ rootDir, signals: sigs, health: hlth || [], generatedAt: genAt });

  // 2. CSS bundle
  const cssRes = await buildCssBundle({ rootDir });

  // 3. Regenerate legacy, friendly, and canonical share pages from the current
  // snapshot. buildSharePages owns cleanup of previously generated friendly pages.
  // Do not maintain a separate archive or extend upstream signal retention.
  const shareRes = await buildSharePages({
    rootDir,
    signals: sigs,
    limit: shareLimit,
    marketMatches,
    tensionBySignalId,
    generatedAt: genAt,
    config,
  });

  const friendlyShareCount = shareRes.canonicalSignals.filter(
    (signal) => /^(?:[A-Z][a-z]+){4}\/index\.html$/.test(signal.sharePath || "")
  ).length;

  // 4. Static SEO/GEO hubs + robots.txt + llms.txt + llms-full.txt
  const hubsRes = await buildSeoHubs({
    rootDir,
    signals: sigs,
    health: hlth || [],
    markets,
    marketSnapshotAt,
    darkMovers,
    tensionRows,
    canonicalSignals: shareRes.canonicalSignals,
    generatedAt: genAt,
    config,
  });

  // 5. XML Sitemap
  const sitemapRes = await buildSitemap({
    rootDir,
    hubUrls: hubsRes.hubUrls,
    canonicalSignals: shareRes.canonicalSignals,
    generatedAt: genAt,
    config,
  });

  // 6. Pre-rendered SSR shell & CWV head updates in index.html
  const ssrRes = await buildSsrShell({
    rootDir,
    signals: sigs,
    darkMovers,
    tensionRows,
    canonicalSignals: shareRes.canonicalSignals,
    generatedAt: genAt,
    config,
  });

  return {
    config,
    heroRes,
    cssRes,
    shareRes,
    friendlyShareCount,
    hubsRes,
    sitemapRes,
    ssrRes,
    darkMoversCount: darkMovers.length,
    tensionRowsCount: tensionRows.length,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await buildAllSeo();
  console.log(`[SEO/GEO/SSR/CWV] Base URL: ${res.config.baseUrl} (source: ${res.config.source})`);
  console.log(`[SEO/GEO/SSR/CWV] data/hero-seed.json: ${(res.heroRes.bytes / 1024).toFixed(1)} KB (${res.heroRes.signalCount} signals)`);
  console.log(`[SEO/GEO/SSR/CWV] assets/css/bundle.min.css: ${(res.cssRes.rawBytes / 1024).toFixed(1)} KB -> ${(res.cssRes.minBytes / 1024).toFixed(1)} KB (-${res.cssRes.savedPct}%)`);
  console.log(`[SEO/GEO/SSR/CWV] Share pages: ${res.shareRes.count} s/*.html + ${res.friendlyShareCount} friendly root previews + ${res.shareRes.canonicalSignals.length} canonical signal/*/index.html`);
  console.log(`[SEO/GEO/SSR/CWV] Hubs: ${res.hubsRes.hubCount} pages · Dark Movers: ${res.darkMoversCount} · Tension Pairs: ${res.tensionRowsCount}`);
  console.log(`[SEO/GEO/SSR/CWV] sitemap.xml: ${res.sitemapRes.count} URLs · index.html SSR: ${(res.ssrRes.bytes / 1024).toFixed(1)} KB`);
}
