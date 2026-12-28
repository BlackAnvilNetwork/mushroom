#!/usr/bin/env node
/**
 * Automated SEO, GEO/AEO, SSR & CWV Verification Suite for Mushroom
 * Run with: node tools/test-seo.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getSiteConfig } from "./site-config.mjs";
import { cleanText, stripHtml } from "../assets/js/share-utils.js";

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
    assert.equal(def.baseUrl, "https://blackanvilnetwork.github.io/mushroom/");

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
