#!/usr/bin/env node
/**
 * Mushroom XML Sitemap Generator
 * Generates sitemap.xml covering the homepage, all static SEO/GEO hubs,
 * all 6 intelligence desks, daily digest archive pages, and all canonical
 * /signal/<slug>-<shortId>/ pages with valid ISO-8601 <lastmod> timestamps.
 */

import { readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { escapeHtml, getSiteConfig, siteUrl } from "./site-config.mjs";
import { HUB_DESK_ORDER } from "./seo-templates.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

function validIso(raw, fallback) {
  const ms = Date.parse(raw || "");
  if (Number.isFinite(ms)) return new Date(ms).toISOString();
  return fallback || new Date().toISOString();
}

export async function buildSitemap({
  rootDir = ROOT_DIR,
  hubUrls = null,
  canonicalSignals = null,
  generatedAt = new Date().toISOString(),
  config = getSiteConfig(rootDir),
} = {}) {
  const nowIso = validIso(generatedAt, new Date().toISOString());
  const entries = [];
  const seen = new Set();

  const add = (relPath, { lastmod = nowIso, changefreq = "hourly", priority = "0.7" } = {}) => {
    const loc = siteUrl(relPath, config);
    if (seen.has(loc)) return;
    seen.add(loc);
    entries.push({ loc, lastmod: validIso(lastmod, nowIso), changefreq, priority });
  };

  // Homepage
  add("", { lastmod: nowIso, changefreq: "hourly", priority: "1.0" });

  // Static hubs
  const defaultHubs = [
    "dark-movers/",
    "spreads/",
    "desks/",
    ...HUB_DESK_ORDER.map((d) => `desks/${d}/`),
    "digest/",
    "methodology/",
    "datasets/",
  ];
  const hubs = Array.isArray(hubUrls) && hubUrls.length ? hubUrls : defaultHubs;
  for (const h of hubs) {
    const isCore = h === "dark-movers/" || h === "spreads/" || h === "desks/";
    const isDesk = h.startsWith("desks/");
    add(h, {
      lastmod: nowIso,
      changefreq: isCore || isDesk ? "hourly" : "daily",
      priority: isCore ? "0.9" : isDesk ? "0.85" : "0.8",
    });
  }

  // Discover canonical signal directories if not passed explicitly
  if (Array.isArray(canonicalSignals) && canonicalSignals.length) {
    for (const cs of canonicalSignals) {
      add(cs.relPath, {
        lastmod: validIso(cs.timestamp, nowIso),
        changefreq: "daily",
        priority: "0.7",
      });
    }
  } else {
    const sigDirs = await readdir(join(rootDir, "signal"), { withFileTypes: true }).catch(() => []);
    for (const d of sigDirs) {
      if (d.isDirectory()) {
        add(`signal/${d.name}/`, { lastmod: nowIso, changefreq: "daily", priority: "0.7" });
      }
    }
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (e) =>
        `  <url>\n    <loc>${escapeHtml(e.loc)}</loc>\n    <lastmod>${escapeHtml(e.lastmod)}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`
    ),
    "</urlset>",
    "",
  ].join("\n");

  const outPath = join(rootDir, "sitemap.xml");
  await writeFile(outPath, xml, "utf8");
  return { outPath, count: entries.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await buildSitemap();
  console.log(`Generated sitemap.xml with ${res.count} URLs`);
}
