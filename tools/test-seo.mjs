#!/usr/bin/env node
/**
 * Automated SEO, GEO/AEO, SSR & CWV Verification Suite for Mushroom
 * Run with: node tools/test-seo.mjs
 */

import test from "node:test";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { readdir, readFile, stat, mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { encodePointer } from "../assets/js/pointer-codec.js";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getSiteConfig } from "./site-config.mjs";
import { cleanText, stripHtml } from "../assets/js/share-utils.js";
import { fmtPct as hubFmtPct, fmtSignedCents as hubFmtSignedCents } from "./build-seo-hubs.mjs";
import { fmtPct as shareFmtPct, fmtSignedCents as shareFmtSignedCents, renderCanonicalSignalHtml, buildSharePages } from "./build-share-pages.mjs";
import { fmtPct as ssrFmtPct, fmtSignedCents as ssrFmtSignedCents } from "./build-ssr-shell.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

function extractJsonLdBlocks(html) {
  const blocks = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    blocks.push(m[1].trim());
  }
  return blocks;
}

function extractMetaContents(html) {
  const out = [];
  const re = /<meta[^>]+(?:name|property)=["'](?:description|og:description|twitter:description|og:title|twitter:title)["'][^>]*content=["']([^"']*)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    out.push(m[1]);
  }
  return out;
}

function assertNoLeakedHtmlTags(text, label) {
  assert.doesNotMatch(
    text,
    /&lt;\/?(?:p|div|br|span|a|ul|li|strong|em|img|h[1-6])\b/i,
    `Escaped HTML tag leaked in ${label}: ${text.slice(0, 140)}`
  );
  assert.doesNotMatch(
    text,
    /<\/?(?:p|div|br|span|a|ul|li|strong|em|img|h[1-6])\b/i,
    `Raw HTML tag leaked in ${label}: ${text.slice(0, 140)}`
  );
}

function assertValidJsonLdInHtml(html, label) {
  const blocks = extractJsonLdBlocks(html);
  assert.ok(blocks.length >= 1, `Expected at least one JSON-LD script in ${label}`);
  const parsed = [];
  for (let i = 0; i < blocks.length; i++) {
    let obj;
    assert.doesNotThrow(() => {
      obj = JSON.parse(blocks[i]);
    }, `Invalid JSON-LD #${i + 1} in ${label}`);
    assert.ok(obj["@context"], `Missing @context in JSON-LD #${i + 1} of ${label}`);
    assert.ok(obj["@type"] || Array.isArray(obj["@graph"]), `Missing @type/@graph in JSON-LD #${i + 1} of ${label}`);
    parsed.push(obj);
  }
  return parsed;
}

test("cleanText & stripHtml eliminate raw and double-encoded RSS HTML tags", () => {
  assert.equal(cleanText("<p>Hello <strong>world</strong> &amp; &lt;p&gt;friends&lt;/p&gt;!</p>"), "Hello world & friends !");
  assert.equal(stripHtml("Line 1<br/>Line 2 &mdash; &#8217;ok&#8217;"), "Line 1 Line 2 — ’ok’");
});

test("site-config resolves default and respects MUSHROOM_SITE_URL override", () => {
  const prev = process.env.MUSHROOM_SITE_URL;
  try {
    delete process.env.MUSHROOM_SITE_URL;
    const def = getSiteConfig(ROOT);
    assert.equal(def.baseUrl, "https://newsmash.org/");

    process.env.MUSHROOM_SITE_URL = "https://mushroom.example.com";
    const custom = getSiteConfig(ROOT);
    assert.equal(custom.baseUrl, "https://mushroom.example.com/");
    assert.equal(custom.source, "env");
  } finally {
    if (prev === undefined) delete process.env.MUSHROOM_SITE_URL;
    else process.env.MUSHROOM_SITE_URL = prev;
  }
});

test("index.html has SSR shell, canonical, root JSON-LD @graph, single CSS bundle, display=swap, and zero eager Three.js preloads", async () => {
  const html = await readFile(join(ROOT, "index.html"), "utf8");

  assert.match(html, /<link rel="canonical" href="https:\/\/[^"]+">/);
  assert.doesNotMatch(html, /<link rel="modulepreload"/i, "Eager Three.js/ribbon modulepreload tags must be removed");
  assert.match(html, /fonts\.googleapis\.com\/css2[^"]*display=swap/, "Google Fonts must include display=swap");
  assert.match(html, /assets\/css\/bundle\.min\.css/, "index.html should load consolidated bundle.min.css");

  const mainMatch = html.match(/<main id="main">([\s\S]*?)<\/main>/);
  assert.ok(mainMatch, "index.html must contain <main id='main'>");
  assert.match(mainMatch[1], /data-ssr-shell="1"/, "index.html <main> must contain pre-rendered SSR shell");
  assert.doesNotMatch(mainMatch[1], /class="skeleton-shell"/, "Empty skeleton-shell must be replaced by SSR content");
  assert.ok(mainMatch[1].length > 2000, "Pre-rendered SSR <main> HTML should contain substantial crawlable content");

  const ld = assertValidJsonLdInHtml(html, "index.html");
  const graph = ld[0]["@graph"];
  assert.ok(Array.isArray(graph), "Root JSON-LD must use @graph");
  const types = new Set(graph.map((n) => n["@type"]));
  assert.ok(types.has("Organization"), "Root JSON-LD @graph must include Organization");
  assert.ok(types.has("WebSite"), "Root JSON-LD @graph must include WebSite");
  assert.ok(types.has("WebApplication"), "Root JSON-LD @graph must include WebApplication");

  for (const metaVal of extractMetaContents(html)) {
    assertNoLeakedHtmlTags(metaVal, "index.html meta");
  }
});

test("data/hero-seed.json exists and is strictly under 120 KB", async () => {
  const info = await stat(join(ROOT, "data", "hero-seed.json"));
  assert.ok(info.size > 1024, "hero-seed.json must be non-empty");
  assert.ok(info.size < 120 * 1024, `hero-seed.json (${info.size} bytes) must be < 120 KB`);
  const parsed = JSON.parse(await readFile(join(ROOT, "data", "hero-seed.json"), "utf8"));
  assert.ok(Array.isArray(parsed.signals) && parsed.signals.length >= 30, "hero-seed.json must contain signals");
});

test("robots.txt, sitemap.xml, llms.txt, and llms-full.txt exist and are valid", async () => {
  const [robots, sitemap, llms, llmsFull] = await Promise.all([
    readFile(join(ROOT, "robots.txt"), "utf8"),
    readFile(join(ROOT, "sitemap.xml"), "utf8"),
    readFile(join(ROOT, "llms.txt"), "utf8"),
    readFile(join(ROOT, "llms-full.txt"), "utf8"),
  ]);

  assert.match(robots, /User-agent: Googlebot/);
  assert.match(robots, /User-agent: GPTBot/);
  assert.match(robots, /User-agent: PerplexityBot/);
  assert.match(robots, /User-agent: ClaudeBot/);
  assert.match(robots, /Sitemap: https:\/\//);

  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length >= 200, `Expected >= 200 URLs in sitemap.xml, found ${locs.length}`);
  assert.ok(locs.some((u) => u.endsWith("/dark-movers/")), "sitemap.xml must include /dark-movers/");
  assert.ok(locs.some((u) => u.endsWith("/spreads/")), "sitemap.xml must include /spreads/");
  assert.ok(locs.some((u) => u.endsWith("/methodology/")), "sitemap.xml must include /methodology/");
  assert.ok(locs.some((u) => u.endsWith("/datasets/")), "sitemap.xml must include /datasets/");
  assert.ok(locs.some((u) => u.includes("/signal/")), "sitemap.xml must include canonical /signal/ URLs");

  assert.ok(llms.length > 500, "llms.txt must be non-empty");
  assert.ok(llmsFull.length > 2000, "llms-full.txt must contain live snapshot tables");
  assert.match(llmsFull, /Two Forces Methodology Summary/);
});

test("all static SEO/GEO hub pages exist, have valid JSON-LD, and zero leaked HTML tags", async () => {
  const hubPaths = [
    "dark-movers/index.html",
    "spreads/index.html",
    "desks/index.html",
    "desks/markets/index.html",
    "desks/geopolitics/index.html",
    "desks/earth/index.html",
    "desks/cyber/index.html",
    "desks/culture/index.html",
    "desks/opportunities/index.html",
    "digest/index.html",
    "methodology/index.html",
    "datasets/index.html",
  ];

  for (const rel of hubPaths) {
    const html = await readFile(join(ROOT, rel), "utf8");
    assert.match(html, /<link rel="canonical" href="https:\/\/[^"]+">/, `Missing canonical in ${rel}`);
    assert.doesNotMatch(html, /http-equiv="refresh"/i, `Hub page ${rel} must not redirect`);
    assertValidJsonLdInHtml(html, rel);
    for (const metaVal of extractMetaContents(html)) {
      assertNoLeakedHtmlTags(metaVal, rel);
    }
  }

  // Methodology specifically has FAQPage JSON-LD
  const methHtml = await readFile(join(ROOT, "methodology", "index.html"), "utf8");
  const methLd = assertValidJsonLdInHtml(methHtml, "methodology/index.html");
  assert.ok(methLd.some((o) => o["@type"] === "FAQPage"), "methodology/index.html must include FAQPage JSON-LD");
});

test("s/*.html carry noindex,follow + canonical to /signal/<slug>/ and /signal/*/index.html are non-redirecting with AnalysisNewsArticle", async () => {
  const shareFiles = (await readdir(join(ROOT, "s"))).filter((f) => f.endsWith(".html"));
  assert.ok(shareFiles.length >= 100, `Expected >= 100 share pages in s/, found ${shareFiles.length}`);

  for (const f of shareFiles.slice(0, 20)) {
    const html = await readFile(join(ROOT, "s", f), "utf8");
    assert.match(html, /<meta name="robots" content="noindex, follow">/, `s/${f} must be noindex, follow`);
    assert.match(html, /<link rel="canonical" href="https:\/\/[^"]+\/signal\/[^"]+\/">/, `s/${f} canonical must point to /signal/<slug>/`);
    for (const metaVal of extractMetaContents(html)) {
      assertNoLeakedHtmlTags(metaVal, `s/${f}`);
    }
  }

  const sigDirs = (await readdir(join(ROOT, "signal"), { withFileTypes: true })).filter((d) => d.isDirectory());
  assert.ok(sigDirs.length >= 100, `Expected >= 100 canonical signal pages in signal/, found ${sigDirs.length}`);

  for (const d of sigDirs.slice(0, 25)) {
    const rel = `signal/${d.name}/index.html`;
    const html = await readFile(join(ROOT, rel), "utf8");
    assert.doesNotMatch(html, /http-equiv="refresh"/i, `${rel} must NOT meta-refresh redirect`);
    assert.doesNotMatch(html, /location\.replace\(/i, `${rel} must NOT JS-redirect`);
    assert.match(html, /Open Live Interactive Spotlight in Mushroom/, `${rel} must include spotlight CTA`);
    const ld = assertValidJsonLdInHtml(html, rel);
    assert.ok(ld.some((o) => o["@type"] === "AnalysisNewsArticle"), `${rel} must include AnalysisNewsArticle JSON-LD`);
    assert.ok(ld.some((o) => o["@type"] === "BreadcrumbList"), `${rel} must include BreadcrumbList JSON-LD`);
    for (const metaVal of extractMetaContents(html)) {
      assertNoLeakedHtmlTags(metaVal, rel);
    }
  }
});

test("SEO/SSR/share formatters never coerce null or blank strings to 0% or 0.0c", () => {
  for (const bad of [null, undefined, "", "   ", NaN]) {
    assert.equal(hubFmtPct(bad), "—");
    assert.equal(hubFmtSignedCents(bad), "—");
    assert.equal(ssrFmtPct(bad), "—");
    assert.equal(ssrFmtSignedCents(bad), "—");
    assert.equal(shareFmtPct(bad), null);
    assert.equal(shareFmtSignedCents(bad), null);
  }
  assert.equal(hubFmtPct(0), "0%");
  assert.equal(hubFmtSignedCents(0), "0.0¢");
  assert.equal(shareFmtSignedCents(4.2), "+4.2¢");
  assert.equal(shareFmtSignedCents(-12.4), "-12¢");
});

test("robots.txt allows crawling /s/ so crawlers observe noindex + canonical, and llms.txt exposes Agent/WASM endpoints", async () => {
  const [robots, llms] = await Promise.all([
    readFile(join(ROOT, "robots.txt"), "utf8"),
    readFile(join(ROOT, "llms.txt"), "utf8"),
  ]);
  assert.doesNotMatch(robots, /^Disallow:\s*\/s\//m, "robots.txt must not Disallow /s/ (blocks noindex + canonical discovery)");
  for (const needle of [
    "data/publisher-families.json",
    "data/radio-stations.json",
    "assets/wasm/mushroom_core.wasm",
    "assets/js/mushroom-wasm.js",
    "window.MushroomAgent",
  ]) {
    assert.ok(llms.includes(needle), `llms.txt must reference ${needle}`);
  }
});

test("renderCanonicalSignalHtml omits bogus (0.0c 24h) and renders em-dash KPI when change24h is null", () => {
  const sig = {
    id: "test-null-change-001",
    title: "Central bank raises benchmark rate to 31-year high",
    summary: "Policy rate adjusted amid persistent inflation.",
    source: "Reuters",
    timestamp: "2026-12-28T00:00:00Z",
    score: 84,
  };
  const htmlNull = renderCanonicalSignalHtml(sig, {
    marketMatch: { matches: [{ market: { question: "Rate hike by Q1?", venue: "polymarket", yesProb: 0.83, change24h: null, volume24h: 420000 } }] },
    generatedAt: "2026-12-28T00:00:00Z",
  });
  assert.doesNotMatch(htmlNull, /\(0\.0¢ 24h\)/, "null change24h must not emit (0.0¢ 24h) in meta/JSON-LD");
  assert.match(htmlNull, /<div class="label">24h Move<\/div><div class="val ">—<\/div>/, "null change24h must render em-dash in 24h Move KPI");

  const htmlZero = renderCanonicalSignalHtml(sig, {
    marketMatch: { matches: [{ market: { question: "Rate hike by Q1?", venue: "polymarket", yesProb: 0.83, change24h: 0, volume24h: 420000 } }] },
    generatedAt: "2026-12-28T00:00:00Z",
  });
  assert.match(htmlZero, /\(0\.0¢ 24h\)/, "explicit numeric 0 change24h should still render (0.0¢ 24h)");
});

test("app.js handles empty hash Back navigation, ?q= SearchAction cleanup, and atomic Stage-2 hydration", async () => {
  const appSrc = await readFile(join(ROOT, "assets", "js", "app.js"), "utf8");
  assert.match(appSrc, /const next = rawNext \|\| "digest";/, "hashchange must default empty hash to digest");
  assert.match(appSrc, /function clearSearchQueryParam\(/, "app.js must strip stale ?q= when clearing search or leaving Explore");
  assert.match(appSrc, /const nextBySource = new Map\(\);[\s\S]*?state\.bySource = nextBySource;/, "Stage-2 hydration must build nextBySource off-state and swap atomically");
  assert.doesNotMatch(appSrc, /state\.bySource\.clear\(\);[\s\S]{0,400}yieldToMain\(\)/, "Stage-2 hydration must not clear state.bySource before awaiting yieldToMain()");
});

test("friendly preview generation preserves canonical SEO and removes stale generated pages", async () => {
  const rootDir = await mkdtemp(join(tmpdir(), "mushroom-friendly-seo-"));
  try {
    await mkdir(join(rootDir, "data"));
    const config = getSiteConfig(ROOT);
    const id = "2e28d0607f1d";
    const slug = encodePointer(id);
    const sig = { id, title: "Central bank raises benchmark rate", summary: "Policy update.", source: "Reuters", timestamp: "2026-12-28T00:00:00Z", score: 84 };
    const generatedAt = sig.timestamp;
    const result = await buildSharePages({ rootDir, signals: [sig], generatedAt, config });
    const path = slug + "/index.html";
    assert.equal(result.shareIndex[id], path);
    const index = JSON.parse(await readFile(join(rootDir, "data", "share-index.json"), "utf8"));
    assert.equal(index.byId[id], path);
    const html = await readFile(join(rootDir, path), "utf8");
    assert.ok(html.startsWith("<!-- mushroom-friendly-share-v1 -->"));
    assert.ok(html.includes('property="og:url" content="' + config.originNoSlash + "/" + slug + '"'));
    assert.ok(html.includes('rel="canonical" href="' + config.originNoSlash + "/" + index.canonicalById[id] + '"'));
    assert.match(html, /name="robots" content="noindex, follow"/);
    assert.match(html, /property="og:title" content="Central bank raises benchmark rate"/);
    assert.match(html, /property="og:description" content="[^"]+"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.match(html, /property="og:image" content="https:\/\//);
    assert.ok(html.includes("../?s=" + id));
    const legacy = await readFile(join(rootDir, "s", id + ".html"), "utf8");
    assert.ok(legacy.includes("/s/" + id + ".html"));
    for (const [page, preview] of [[path, html], ["s/" + id + ".html", legacy]]) {
      const location = new URL("https://newsmash.github.io/mushroom/" + page +
        "?s=wrong&signal=wrong&ref=test#explore&desk=feeds");
      let destination;
      location.replace = href => { destination = href; };
      runInNewContext(preview.match(/<script>([\s\S]*?)<\/script>/)[1], { location, URL, URLSearchParams });
      assert.equal(destination, "https://newsmash.github.io/mushroom/?s=" + id + "&ref=test#explore&desk=feeds");
    }
    const canonical = await readFile(join(rootDir, index.canonicalById[id], "index.html"), "utf8");
    assert.doesNotMatch(canonical, /http-equiv="refresh"/i);
    assertValidJsonLdInHtml(canonical, "friendly canonical");
    await writeFile(join(rootDir, slug, "keep.txt"), "unrelated");
    const unrelated = encodePointer("000000000001");
    await mkdir(join(rootDir, unrelated));
    await writeFile(join(rootDir, unrelated, "index.html"), "unrelated page");
    await buildSharePages({ rootDir, signals: [], generatedAt, config });
    await assert.rejects(stat(join(rootDir, path)), { code: "ENOENT" });
    assert.equal(await readFile(join(rootDir, slug, "keep.txt"), "utf8"), "unrelated");
    assert.equal(await readFile(join(rootDir, unrelated, "index.html"), "utf8"), "unrelated page");
    const empty = JSON.parse(await readFile(join(rootDir, "data", "share-index.json"), "utf8"));
    assert.deepEqual(empty.byId, {});
    const reserved = { ...sig, id: "000000000001" };
    const next = await buildSharePages({ rootDir, signals: [reserved], generatedAt, config });
    assert.equal(next.shareIndex[reserved.id], "s/" + reserved.id + ".html");
    assert.equal(await readFile(join(rootDir, unrelated, "index.html"), "utf8"), "unrelated page");
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});
