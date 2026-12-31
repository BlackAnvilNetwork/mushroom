#!/usr/bin/env node
/**
 * Mushroom Build-Time SSR Shell & Head Injector for index.html
 * - Injects real, semantic, crawler-readable Observatory headlines,
 *   Top Dark Movers / Press-vs-Money table, and hub-and-spoke navigation
 *   inside <main id="main"> (replacing the empty .skeleton-shell).
 * - Updates <head> with canonical URL, keyword-targeted title/meta,
 *   root JSON-LD @graph (Organization + WebSite + WebApplication),
 *   consolidated bundle.min.css, &display=swap on Google Fonts,
 *   and removes all 12 eager Three.js modulepreload tags.
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyContentDesk } from "../assets/js/ranking.js";
import { cleanText, computeRelevancy } from "../assets/js/share-utils.js";
import {
  buildRootJsonLd,
  escapeHtml,
  getSiteConfig,
  serializeJsonLd,
  siteUrl,
} from "./site-config.mjs";
import { DESK_META, HUB_DESK_ORDER } from "./seo-templates.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

export function fmtPct(prob) {
  if (prob === null || prob === undefined || (typeof prob === "string" && prob.trim() === "")) return "—";
  const n = Number(prob);
  return Number.isFinite(n) ? `${Math.round(n * 100)}%` : "—";
}

export function fmtSignedCents(val) {
  if (val === null || val === undefined || (typeof val === "string" && val.trim() === "")) return "—";
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  const r = Math.abs(n) >= 10 ? n.toFixed(0) : n.toFixed(1);
  return `${n > 0 ? "+" : ""}${r}¢`;
}

function fmtUsd(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

export function buildSsrMainHtml({
  signals = [],
  darkMovers = [],
  tensionRows = [],
  canonicalSignals = [],
  generatedAt = new Date().toISOString(),
} = {}) {
  const canonicalById = new Map((canonicalSignals || []).map((c) => [c.id, c]));
  const topSignals = [...signals]
    .filter((s) => s && s.id && s.title)
    .sort((a, b) => computeRelevancy(b).score - computeRelevancy(a).score)
    .slice(0, 12);

  const dmRows = (darkMovers || []).slice(0, 6);
  const topTension = [...(tensionRows || [])]
    .sort((a, b) => (b.profile?.tensionScore || 0) - (a.profile?.tensionScore || 0))
    .slice(0, 6);

  const headlineItems = topSignals
    .map((sig) => {
      const deskKey = classifyContentDesk(sig);
      const deskLabel = DESK_META[deskKey]?.short || "Global";
      const rel = computeRelevancy(sig);
      const cEntry = canonicalById.get(sig.id);
      const href = cEntry ? `./${cEntry.relPath}` : `./?signal=${encodeURIComponent(sig.id)}`;
      const title = cleanText(sig.title, 120);
      const summary = cleanText(sig.soundByte || sig.summary || "", 140);
      return `        <article class="ssr-card">
          <p class="ssr-kicker">${escapeHtml(deskLabel)} · Tier ${escapeHtml(rel.tier)} (${rel.score})</p>
          <h3><a href="${escapeHtml(href)}">${escapeHtml(title)}</a></h3>
          ${summary && summary.toLowerCase() !== title.toLowerCase() ? `<p class="ssr-summary">${escapeHtml(summary)}</p>` : ""}
          <p class="ssr-meta">${escapeHtml(cleanText(sig.source || "Source", 40))}</p>
        </article>`;
    })
    .join("\n");

  const dmTableRows = dmRows.length
    ? dmRows
        .map((dm) => {
          const m = dm.market || {};
          return `          <tr>
            <td>${escapeHtml(cleanText(m.question || m.title, 95))}</td>
            <td>${escapeHtml(cleanText(m.venue || "", 18))}</td>
            <td>${escapeHtml(fmtPct(m.yesProb))}</td>
            <td>${escapeHtml(fmtSignedCents(m.change24h ?? m.change1h))}</td>
            <td>${escapeHtml(fmtUsd(m.volume24h))}</td>
          </tr>`;
        })
        .join("\n")
    : `          <tr><td colspan="5">No eligible outcomes in this snapshot.</td></tr>`;

  const tensionItems = topTension.length
    ? topTension
        .map((r) => {
          const cEntry = canonicalById.get(r.signal.id);
          const href = cEntry ? `./${cEntry.relPath}` : `./?signal=${encodeURIComponent(r.signal.id)}`;
          return `        <li><a href="${escapeHtml(href)}">${escapeHtml(cleanText(r.signal.title, 100))}</a> — <strong>${escapeHtml((r.profile?.regime || "consensus").replace("_", " "))}</strong> (${escapeHtml(fmtPct(r.topMarket?.yesProb))} YES · ${escapeHtml(cleanText(r.profile?.thesis || "", 95))})</li>`;
        })
        .join("\n")
    : "";

  const deskLinks = HUB_DESK_ORDER.map(
    (id) => `        <a href="./desks/${escapeHtml(DESK_META[id].slug)}/">${escapeHtml(DESK_META[id].label)}</a>`
  ).join("\n");

  return `    <div class="ssr-observatory" data-ssr-shell="1">
      <section class="ssr-hero">
        <p class="ssr-eyebrow">GLOBAL OSINT &amp; PREDICTION MARKET SNAPSHOT</p>
        <h1>Mushroom — Global OSINT &amp; Prediction Market Intelligence (Polymarket + Kalshi)</h1>
        <p class="ssr-lead">Tracking ${signals.length.toLocaleString("en-US")}+ signals across Markets, Geopolitics, Earth Hazards, Cyber &amp; Tech, Culture, and Jobs, cross-referenced against Polymarket and Kalshi Press-vs-Money odds. Snapshot updated <time datetime="${escapeHtml(generatedAt)}">${escapeHtml(generatedAt.replace("T", " ").slice(0, 16))} UTC</time>.</p>
        <nav class="ssr-hub-links" aria-label="Intelligence hubs">
          <a href="./dark-movers/">Dark Movers</a>
          <a href="./spreads/">Polymarket vs. Kalshi Spreads</a>
          <a href="./desks/">All 6 Desks</a>
          <a href="./digest/">Daily Digest</a>
          <a href="./datasets/">Open JSON Datasets</a>
          <a href="./methodology/">Methodology</a>
        </nav>
      </section>

      <section class="ssr-section" aria-label="Top Observatory Headlines">
        <h2>Top Ranked Global Intelligence Signals</h2>
        <div class="ssr-grid">
${headlineItems}
        </div>
      </section>

      <section class="ssr-section" aria-label="Dark Movers snapshot">
        <h2>Dark Movers snapshot — Capital Moving Ahead of Press</h2>
        <div class="ssr-table-wrap">
          <table>
            <thead><tr><th>Contract</th><th>Venue</th><th>YES Odds</th><th>Move</th><th>24h Vol</th></tr></thead>
            <tbody>
${dmTableRows}
            </tbody>
          </table>
        </div>
${tensionItems ? `        <h3>Top Press vs. Money Tension Pairs</h3><ul class="ssr-tension-list">\n${tensionItems}\n      </ul>` : ""}
      </section>

      <section class="ssr-section" aria-label="Intelligence Desks">
        <h2>Explore by Intelligence Desk</h2>
        <nav class="ssr-desk-links">
${deskLinks}
        </nav>
      </section>
    </div>`;
}

export async function buildSsrShell({
  rootDir = ROOT_DIR,
  signals = [],
  darkMovers = [],
  tensionRows = [],
  canonicalSignals = [],
  generatedAt = new Date().toISOString(),
  config = getSiteConfig(rootDir),
} = {}) {
  const indexPath = join(rootDir, "index.html");
  let html = await readFile(indexPath, "utf8");

  const canonicalUrl = config.baseUrl;
  const ogImg = config.ogImageUrl;
  const rootTitle = "Mushroom — Global OSINT & Prediction Market Intelligence (Polymarket + Kalshi)";
  const rootDesc =
    "Global OSINT and prediction market intelligence observatory tracking Markets, Geopolitics, Earth Hazards, Cyber/Tech, Dark Movers, and Polymarket vs. Kalshi spreads.";

  // 1. Update title, description, canonical, OG/Twitter tags
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(rootTitle)}</title>`);
  html = html.replace(
    /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${escapeHtml(rootDesc)}">`
  );
  html = html.replace(
    /<link rel="canonical" href="[^"]*">/,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}">`
  );
  html = html.replace(
    /<meta property="og:title" content="[^"]*">/,
    `<meta property="og:title" content="${escapeHtml(rootTitle)}">`
  );
  html = html.replace(
    /<meta property="og:description" content="[^"]*">/,
    `<meta property="og:description" content="${escapeHtml(rootDesc)}">`
  );
  html = html.replace(
    /<meta property="og:url" content="[^"]*">/,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}">`
  );
  html = html.replace(
    /<meta property="og:image" content="[^"]*">/,
    `<meta property="og:image" content="${escapeHtml(ogImg)}">`
  );
  html = html.replace(
    /<meta name="twitter:title" content="[^"]*">/,
    `<meta name="twitter:title" content="${escapeHtml(rootTitle)}">`
  );
  html = html.replace(
    /<meta name="twitter:description" content="[^"]*">/,
    `<meta name="twitter:description" content="${escapeHtml(rootDesc)}">`
  );
  html = html.replace(
    /<meta name="twitter:image" content="[^"]*">/,
    `<meta name="twitter:image" content="${escapeHtml(ogImg)}">`
  );

  // 2. Remove all eager Three.js / ribbon-engine modulepreload tags + comment
  html = html.replace(/\s*<!-- Warm the 3D Battle Arena modules[^>]*-->\s*/g, "\n");
  html = html.replace(/\s*<link rel="modulepreload"[^>]*>/g, "");

  // 3. Ensure Google Fonts link has &display=swap
  html = html.replace(
    /(https:\/\/fonts\.googleapis\.com\/css2\?[^"&]+(?:"|&[^"]*"))/,
    (m) => (m.includes("display=swap") ? m : m.replace(/"$/, '&display=swap"'))
  );

  // 4. Consolidate the 13 render-blocking CSS <link> tags into single bundle.min.css + minimal SSR shell styling
  const bundleTag =
    `  <link rel="stylesheet" href="./assets/css/bundle.min.css" id="mushroom-bundle-css">\n` +
    `  <link rel="stylesheet" href="./assets/css/kit-newsletter.css">\n` +
    `  <style id="ssr-shell-css">.ssr-observatory{max-width:1280px;margin:0 auto;padding:20px 18px 40px;color:#eef4ec}.ssr-hero{padding:22px 24px;border-radius:14px;background:#111712;border:1px solid rgba(228,177,90,.24);border-top:3px solid #e4b15a;margin-bottom:22px}.ssr-eyebrow,.ssr-kicker{font:600 11px/1.2 'IBM Plex Mono','Plex Mono Fallback',monospace;letter-spacing:.1em;text-transform:uppercase;color:#e4b15a;margin:0 0 8px}.ssr-hero h1{margin:0 0 10px;font:600 clamp(22px,3vw,32px)/1.2 'Fraunces','Fraunces Fallback',Georgia,serif;color:#f7faf5}.ssr-lead{margin:0 0 14px;color:#b8c7bb;max-width:787px}.ssr-hub-links,.ssr-desk-links{display:flex;gap:8px;flex-wrap:wrap}.ssr-hub-links a,.ssr-desk-links a{padding:6px 11px;border-radius:8px;border:1px solid rgba(228,177,90,.28);background:#172019;color:#e4b15a;font-size:13px;font-weight:500;text-decoration:none}.ssr-section{margin-bottom:24px}.ssr-section h2{font:600 20px/1.25 'Fraunces','Fraunces Fallback',Georgia,serif;margin:0 0 12px;color:#f5f9f2}.ssr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}.ssr-card{padding:14px 16px;border-radius:12px;background:#111712;border:1px solid rgba(231,240,228,.12)}.ssr-card h3{margin:0 0 6px;font:600 15px/1.35 'Outfit','Outfit Fallback',sans-serif}.ssr-card h3 a{color:#f5f9f2;text-decoration:none}.ssr-summary{margin:0 0 8px;color:#b6c6b9;font-size:13px}.ssr-meta{margin:0;color:#8fa194;font:12px/1.3 'IBM Plex Mono','Plex Mono Fallback',monospace}.ssr-table-wrap{overflow-x:auto;border:1px solid rgba(231,240,228,.12);border-radius:12px;background:#111712}.ssr-table-wrap table{width:100%;border-collapse:collapse;font-size:13px}.ssr-table-wrap th,.ssr-table-wrap td{padding:9px 11px;text-align:left;border-bottom:1px solid rgba(231,240,228,.08)}.ssr-tension-list{margin:10px 0 0;padding-left:18px;display:grid;gap:6px;color:#c5d3c7}.ssr-tension-list a{color:#e4b15a}</style>`;

  // Remove any previously injected bundle/ssr-shell style or individual css links
  html = html.replace(/\s*<link rel="stylesheet" href="\.\/assets\/css\/[^"]+"[^>]*>/g, "");
  html = html.replace(/\s*<style id="ssr-shell-css">[\s\S]*?<\/style>/g, "");
  html = html.replace(/(<link href="https:\/\/fonts\.googleapis\.com\/css2[^"]*" rel="stylesheet">)/, `$1\n${bundleTag}`);

  // 5. Inject/update root JSON-LD @graph right before </head>
  const rootLdScript = `  <script type="application/ld+json" id="mushroom-root-jsonld">\n${serializeJsonLd(buildRootJsonLd(config))}\n  </script>`;
  html = html.replace(/\s*<script type="application\/ld\+json" id="mushroom-root-jsonld">[\s\S]*?<\/script>/g, "");
  html = html.replace(/<\/head>/, `${rootLdScript}\n</head>`);

  // 6. Replace <main id="main">...</main> contents with pre-rendered SSR HTML
  const ssrMain = buildSsrMainHtml({
    signals,
    darkMovers,
    tensionRows,
    canonicalSignals,
    generatedAt,
  });
  html = html.replace(/<main id="main">[\s\S]*?<\/main>/, `<main id="main">\n${ssrMain}\n  </main>`);

  // 7. Add crawlable hub links in colophon footer too
  html = html.replace(
    /<footer class="colophon">[\s\S]*?<\/footer>/,
    `<footer class="colophon">
    <p>Headlines, summaries, prediction market odds, and outbound links only. Cached in this browser for 15 minutes, or longer when a source asks for it. Published by Newsmash.</p>
    <p><a href="./dark-movers/">Dark Movers</a> · <a href="./spreads/">Polymarket vs. Kalshi Spreads</a> · <a href="./desks/">Intelligence Desks</a> · <a href="./digest/">Daily Digest</a> · <a href="./datasets/">Open JSON Datasets</a> · <a href="./methodology/">Methodology</a> · <a href="./llms.txt">llms.txt</a> · <a href="./sitemap.xml">sitemap.xml</a></p>
  </footer>`
  );

  await writeFile(indexPath, html, "utf8");
  return { indexPath, bytes: Buffer.byteLength(html, "utf8") };
}
