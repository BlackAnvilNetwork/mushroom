#!/usr/bin/env node
/**
 * Mushroom Static Share Page & OG Index Generator
 * Generates lightweight static HTML share pages under s/<short-id>.html
 * and data/share-index.json so X, Discord, Slack, LinkedIn, and iMessage
 * render rich per-article Open Graph & X Summary Large Image previews
 * on pure static GitHub Pages.
 */

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  OG_IMAGE_URL,
  SITE_ORIGIN,
  cleanText,
  computeRelevancy,
  extractLeadMetric,
  resolveDeskInfo,
  shortSignalId,
} from "../assets/js/share-utils.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Render one lightweight, crawler-ready static HTML share page.
 * Crawlers (Twitterbot, Discordbot, Slackbot, LinkedInBot) read the exact
 * per-article OG/Twitter tags; human browsers redirect instantly into the
 * live Mushroom Deep-Link Article Spotlight.
 */
export function renderStaticShareHtml(signal, { shortId, baseOrigin = SITE_ORIGIN, ogImage = OG_IMAGE_URL } = {}) {
  const sid = shortId || shortSignalId(signal);
  const origin = String(baseOrigin || SITE_ORIGIN).replace(/\/+$/, "");
  const canonicalUrl = `${origin}/s/${sid}.html`;
  const desk = resolveDeskInfo(signal);
  const rel = computeRelevancy(signal);
  const metric = extractLeadMetric(signal);

  const rawTitle = cleanText(signal?.title || "Mushroom Global Intelligence Brief", 130);
  const pageTitle = `${rawTitle} — Mushroom Intelligence`;
  const summaryParts = [];
  const baseSummary = cleanText(signal?.soundByte || signal?.summary || signal?.why_it_matters || "", 200);
  if (baseSummary && baseSummary.toLowerCase() !== rawTitle.toLowerCase()) {
    summaryParts.push(baseSummary);
  }
  const metaTail = [
    desk.label,
    signal?.source ? `Source: ${cleanText(signal.source, 36)}` : null,
    `Relevancy ${rel.score}/100 (Tier ${rel.tier})`,
    metric,
  ]
    .filter(Boolean)
    .join(" · ");
  summaryParts.push(metaTail);
  const description = cleanText(summaryParts.join(" — "), 240);

  const qs = new URLSearchParams();
  qs.set("signal", String(signal?.id || sid));
  if (rawTitle) qs.set("t", rawTitle.slice(0, 110));
  if (desk.label) qs.set("d", desk.label);
  if (signal?.source) qs.set("src", cleanText(signal.source, 48));
  const redirectTarget = `../?${qs.toString()}`;

  const escTitle = escapeHtml(pageTitle);
  const escOgTitle = escapeHtml(rawTitle);
  const escDesc = escapeHtml(description);
  const escCanonical = escapeHtml(canonicalUrl);
  const escOgImg = escapeHtml(ogImage);
  const escDesk = escapeHtml(desk.label);
  const escSource = escapeHtml(cleanText(signal?.source || "Mushroom Observatory", 64));
  const escRedirect = escapeHtml(redirectTarget);
  const escSourceUrl = signal?.url && /^https?:\/\//i.test(signal.url) ? escapeHtml(signal.url) : "";
  const jsRedirect = JSON.stringify(redirectTarget);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escTitle}</title>
  <meta name="description" content="${escDesc}">
  <meta name="theme-color" content="#090c0a">
  <link rel="canonical" href="${escCanonical}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Mushroom Global Intelligence">
  <meta property="og:title" content="${escOgTitle}">
  <meta property="og:description" content="${escDesc}">
  <meta property="og:url" content="${escCanonical}">
  <meta property="og:image" content="${escOgImg}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Mushroom Global Intelligence Brief — ${escOgTitle}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escOgTitle}">
  <meta name="twitter:description" content="${escDesc}">
  <meta name="twitter:image" content="${escOgImg}">
  <meta http-equiv="refresh" content="0;url=${escRedirect}">
  <script>location.replace(${jsRedirect});</script>
  <style>
    :root{color-scheme:dark}
    body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#090c0a;color:#e7f0e4;font:15px/1.55 system-ui,-apple-system,sans-serif}
    main{max-width:680px;width:100%;padding:28px;border-radius:16px;border:1px solid rgba(228,177,90,.38);background:#121811;border-top:4px solid #e4b15a}
    .kicker{font:600 11px/1.2 ui-monospace,monospace;letter-spacing:.12em;color:#e4b15a;text-transform:uppercase;margin:0 0 12px}
    h1{margin:0 0 12px;font:600 26px/1.2 Georgia,serif;color:#f5f9f2}
    p{margin:0 0 18px;color:#b9c9bc}
    .meta{font:12px/1.4 ui-monospace,monospace;color:#9cada0;margin-bottom:20px}
    .actions{display:flex;gap:10px;flex-wrap:wrap}
    a{display:inline-block;padding:10px 16px;border-radius:9px;text-decoration:none;font-weight:600;font-size:14px}
    .primary{background:#e4b15a;color:#141008}
    .secondary{border:1px solid rgba(231,240,228,.22);color:#e7f0e4}
  </style>
</head>
<body>
  <main>
    <p class="kicker">MUSHROOM GLOBAL INTELLIGENCE · ${escDesk}</p>
    <h1>${escOgTitle}</h1>
    <p>${escDesc}</p>
    <div class="meta">Source: ${escSource} · Relevancy ${rel.score}/100 (Tier ${rel.tier})</div>
    <div class="actions">
      <a class="primary" href="${escRedirect}">Open Live Brief in Mushroom →</a>
      ${escSourceUrl ? `<a class="secondary" href="${escSourceUrl}" rel="noopener noreferrer">Original Source ↗</a>` : ""}
    </div>
  </main>
</body>
</html>
`;
}

/**
 * Select top N highest-relevancy, desk-diversified signals for static OG pages.
 */
export function selectSignalsForSharePages(signals, limit = 200) {
  const valid = (Array.isArray(signals) ? signals : []).filter(
    (s) => s && s.id && s.title && String(s.title).trim().length >= 8,
  );
  const sorted = [...valid].sort((a, b) => {
    const sa = Number(b.score || 0) - Number(a.score || 0);
    if (sa !== 0) return sa;
    return (Date.parse(b.timestamp || 0) || 0) - (Date.parse(a.timestamp || 0) || 0);
  });

  // Ensure every desk gets represented first (round-robin up to 20 per desk), then fill by overall score
  const byDesk = new Map();
  for (const sig of sorted) {
    const desk = resolveDeskInfo(sig).key;
    if (!byDesk.has(desk)) byDesk.set(desk, []);
    byDesk.get(desk).push(sig);
  }

  const picked = [];
  const seen = new Set();
  for (let round = 0; round < 20 && picked.length < limit; round++) {
    for (const list of byDesk.values()) {
      if (picked.length >= limit) break;
      const item = list[round];
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        picked.push(item);
      }
    }
  }
  for (const sig of sorted) {
    if (picked.length >= limit) break;
    if (!seen.has(sig.id)) {
      seen.add(sig.id);
      picked.push(sig);
    }
  }
  return picked;
}

/**
 * Build s/*.html static share pages and data/share-index.json from seed-snapshot.json.
 */
export async function buildSharePages({ rootDir = ROOT_DIR, limit = 200, signals: explicitSignals = null } = {}) {
  const dataDir = join(rootDir, "data");
  const shareDir = join(rootDir, "s");

  let signals = explicitSignals;
  let generatedAt = new Date().toISOString();
  if (!signals) {
    const snap = JSON.parse(await readFile(join(dataDir, "seed-snapshot.json"), "utf8"));
    signals = snap.signals || [];
    generatedAt = snap.generated_at || generatedAt;
  }

  const selected = selectSignalsForSharePages(signals, limit);
  await mkdir(shareDir, { recursive: true });

  // Clean stale HTML files in s/
  try {
    const existing = await readdir(shareDir);
    await Promise.all(
      existing
        .filter((f) => f.endsWith(".html"))
        .map((f) => rm(join(shareDir, f), { force: true })),
    );
  } catch {
    /* ignore */
  }

  const byId = {};
  const usedShortIds = new Set();

  for (const sig of selected) {
    let sid = shortSignalId(sig.id);
    let suffix = 1;
    while (usedShortIds.has(sid)) {
      sid = shortSignalId(`${sig.id}-${suffix++}`);
    }
    usedShortIds.add(sid);
    const relPath = `s/${sid}.html`;
    byId[sig.id] = relPath;

    const html = renderStaticShareHtml(sig, { shortId: sid });
    await writeFile(join(rootDir, relPath), html, "utf8");
  }

  const indexPayload = {
    generated_at: generatedAt,
    count: Object.keys(byId).length,
    origin: SITE_ORIGIN,
    byId,
  };
  await writeFile(join(dataDir, "share-index.json"), JSON.stringify(indexPayload, null, 2), "utf8");
  return indexPayload;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const res = await buildSharePages();
  console.log(`Generated ${res.count} static share pages in s/ and updated data/share-index.json`);
}
