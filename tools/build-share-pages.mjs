#!/usr/bin/env node
/**
 * Mushroom Static Share Page & Canonical Signal Page Generator
 * - Generates fast social-preview redirect pages under s/<short-id>.html
 *   with meta robots="noindex, follow" and rel="canonical" -> /signal/<slug>-<short-id>/
 * - Generates full, non-redirecting, crawler-readable canonical pages under
 *   signal/<slug>-<short-id>/index.html with AnalysisNewsArticle + BreadcrumbList JSON-LD,
 *   Press-vs-Money prediction market context, and hub-and-spoke internal links.
 * - Writes data/share-index.json preserving PR #54 social-sharing compatibility.
 */

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  canonicalSignalPath,
  canonicalSignalSlug,
  cleanText,
  computeRelevancy,
  extractLeadMetric,
  resolveDeskInfo,
  shortSignalId,
} from "../assets/js/share-utils.js";
import { encodePointer, decodePointer } from "../assets/js/pointer-codec.js";
import { classifyContentDesk } from "../assets/js/ranking.js";
import {
  buildBreadcrumbJsonLd,
  escapeHtml,
  getSiteConfig,
  siteUrl,
} from "./site-config.mjs";
import { DESK_META, renderHubPage } from "./seo-templates.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

export { escapeHtml };

export function fmtPct(prob) {
  if (prob === null || prob === undefined || (typeof prob === "string" && prob.trim() === "")) return null;
  const n = Number(prob);
  if (!Number.isFinite(n)) return null;
  return `${Math.round(n * 100)}%`;
}

export function fmtSignedCents(val) {
  if (val === null || val === undefined || (typeof val === "string" && val.trim() === "")) return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.abs(n) >= 10 ? n.toFixed(0) : n.toFixed(1);
  return `${n > 0 ? "+" : ""}${rounded}¢`;
}

function fmtUsdCompact(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

function safeIsoDate(raw, fallback) {
  const ms = Date.parse(raw || "");
  if (Number.isFinite(ms)) return new Date(ms).toISOString();
  return fallback || new Date().toISOString();
}

function regimeLabel(regime) {
  if (regime === "dark_mover") return "Dark Mover";
  if (regime === "venue_fracture") return "Venue Fracture";
  if (regime === "unpriced_shock") return "Unpriced Shock";
  if (regime === "consensus") return "Consensus";
  return "Press-Only";
}

/**
 * Render one lightweight static social-share redirect page (s/<short-id>.html).
 * Social bots (Twitterbot, Discordbot, Slackbot, LinkedInBot) read the exact
 * per-article OG/Twitter tags; search crawlers follow rel="canonical" to
 * /signal/<slug>-<short-id>/; human browsers redirect immediately to the
 * live Mushroom Deep-Link Article Spotlight.
 */
export function renderStaticShareHtml(
  signal,
  { shortId, baseOrigin, ogImage, friendlySlug = null, config = getSiteConfig() } = {}
) {
  const sid = shortId || shortSignalId(signal);
  const origin = String(baseOrigin || config.originNoSlash).replace(/\/+$/, "");
  const shareUrl = friendlySlug ? `${origin}/${friendlySlug}` : `${origin}/s/${sid}.html`;
  const canonicalUrl = `${origin}/${canonicalSignalPath(signal, sid)}`;
  const effectiveOgImage = ogImage || `${origin}/assets/img/og-mushroom.png`;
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

  const redirectTarget = `../?s=${encodeURIComponent(sid)}`;

  const escTitle = escapeHtml(pageTitle);
  const escOgTitle = escapeHtml(rawTitle);
  const escDesc = escapeHtml(description);
  const escCanonical = escapeHtml(canonicalUrl);
  const escShareUrl = escapeHtml(shareUrl);
  const escOgImg = escapeHtml(effectiveOgImage);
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
  <meta name="robots" content="noindex, follow">
  <meta name="theme-color" content="#090c0a">
  <link rel="canonical" href="${escCanonical}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Mushroom Global Intelligence">
  <meta property="og:title" content="${escOgTitle}">
  <meta property="og:description" content="${escDesc}">
  <meta property="og:url" content="${escShareUrl}">
  <meta property="og:image" content="${escOgImg}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Mushroom Global Intelligence Brief — ${escOgTitle}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escOgTitle}">
  <meta name="twitter:description" content="${escDesc}">
  <meta name="twitter:image" content="${escOgImg}">
  <noscript><meta http-equiv="refresh" content="0;url=${escRedirect}"></noscript>
  <script>
    const target = new URL(${jsRedirect}, location.href);
    for (const [key, value] of new URLSearchParams(location.search)) {
      if (key !== "s" && key !== "signal") target.searchParams.append(key, value);
    }
    target.hash = location.hash;
    location.replace(target.href);
  </script>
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
      <a class="secondary" href="../${escapeHtml(canonicalSignalPath(signal, sid))}">Read Canonical Brief</a>
      ${escSourceUrl ? `<a class="secondary" href="${escSourceUrl}" rel="noopener noreferrer">Original Source ↗</a>` : ""}
    </div>
  </main>
</body>
</html>
`;
}

/**
 * Render one full, non-redirecting, crawler-readable canonical signal page
 * under signal/<slug>-<shortId>/index.html.
 */
export function renderCanonicalSignalHtml(
  signal,
  {
    shortId,
    marketMatch = null,
    tensionProfile = null,
    relatedSignals = [],
    generatedAt = "",
    config = getSiteConfig(),
  } = {}
) {
  const sid = shortId || shortSignalId(signal);
  const relPath = canonicalSignalPath(signal, sid);
  const canonicalUrl = siteUrl(relPath, config);
  const deskKey = classifyContentDesk(signal);
  const deskMeta = DESK_META[deskKey] || DESK_META.geopolitics;
  const rel = computeRelevancy(signal);
  const metric = extractLeadMetric(signal);

  const cleanTitle = cleanText(signal?.title || "Mushroom Global Intelligence Brief", 160);
  const cleanSummary = cleanText(signal?.summary || signal?.soundByte || signal?.why_it_matters || "", 900);
  const cleanSoundByte = cleanText(signal?.soundByte || "", 320);
  const sourceName = cleanText(signal?.source || "Mushroom Observatory", 80);
  const publishedIso = safeIsoDate(signal?.timestamp, generatedAt);
  const modifiedIso = safeIsoDate(generatedAt || signal?.timestamp, publishedIso);
  const sourceUrl = signal?.url && /^https?:\/\//i.test(signal.url) ? signal.url : "";

  const topMatch = marketMatch?.matches?.[0]?.market || marketMatch?.topMarket || null;
  const yesPct = topMatch ? fmtPct(topMatch.yesProb) : null;
  const chg24 = topMatch ? fmtSignedCents(topMatch.change24h) : null;
  const vol24 = topMatch ? fmtUsdCompact(topMatch.volume24h) : null;
  const regime = tensionProfile?.regime || null;
  const thesis = tensionProfile?.thesis ? cleanText(tensionProfile.thesis, 220) : "";

  const pageTitle = `${cleanTitle.slice(0, 86)} — ${deskMeta.short} Brief | Mushroom`;
  const descParts = [
    cleanSummary && cleanSummary.toLowerCase() !== cleanTitle.toLowerCase() ? cleanSummary.slice(0, 140) : null,
    yesPct ? `Linked prediction market: ${yesPct} YES${chg24 ? ` (${chg24} 24h)` : ""}` : null,
    `${deskMeta.label} · Source: ${sourceName} · Relevancy ${rel.score}/100 (Tier ${rel.tier})`,
  ].filter(Boolean);
  const description = cleanText(descParts.join(" — "), 240);

  const qs = new URLSearchParams();
  qs.set("signal", String(signal?.id || sid));
  const spotlightHref = `../../?${qs.toString()}`;

  const tags = Array.isArray(signal?.tags)
    ? signal.tags.map((t) => cleanText(t, 40)).filter(Boolean).slice(0, 10)
    : [];

  const articleLd = {
    "@context": "https://schema.org",
    "@type": "AnalysisNewsArticle",
    headline: cleanTitle.slice(0, 110),
    description,
    url: canonicalUrl,
    mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
    datePublished: publishedIso,
    dateModified: modifiedIso,
    articleSection: deskMeta.label,
    keywords: tags.length ? tags.join(", ") : deskMeta.keywords,
    inLanguage: "en",
    isAccessibleForFree: true,
    image: [config.ogImageUrl],
    author: {
      "@type": "Organization",
      name: config.siteName,
      url: config.baseUrl,
    },
    publisher: {
      "@type": "Organization",
      name: config.publisherName,
      url: config.baseUrl,
      logo: {
        "@type": "ImageObject",
        url: config.ogImageUrl,
        width: 1200,
        height: 630,
      },
    },
    ...(sourceUrl ? { citation: sourceUrl } : {}),
  };

  const breadcrumbLd = buildBreadcrumbJsonLd(
    [
      { name: "Observatory", url: "" },
      { name: "Desks", url: "desks/" },
      { name: deskMeta.label, url: `desks/${deskMeta.slug}/` },
      { name: cleanTitle.slice(0, 64), url: relPath },
    ],
    config
  );

  const marketSection = topMatch
    ? `<section class="answer-box" aria-label="Press vs. Money Prediction Market Context">
        <p class="kicker">Press vs. Money · Prediction Market Cross-Reference</p>
        <h2>${escapeHtml(cleanText(topMatch.question || topMatch.title || "Linked Prediction Contract", 160))}</h2>
        <div class="kpi-grid">
          <div class="kpi"><div class="label">Implied Probability</div><div class="val">${escapeHtml(yesPct || "—")}</div><div class="sub">${escapeHtml(cleanText(topMatch.venue || "Prediction Market", 32))}</div></div>
          <div class="kpi"><div class="label">24h Move</div><div class="val ${chg24 && Number(topMatch.change24h) > 0 ? "pos" : chg24 && Number(topMatch.change24h) < 0 ? "neg" : ""}">${escapeHtml(chg24 || "—")}</div><div class="sub">Contract repricing</div></div>
          <div class="kpi"><div class="label">24h Volume</div><div class="val">${escapeHtml(vol24 || "—")}</div><div class="sub">Capital conviction</div></div>
          <div class="kpi"><div class="label">Two Forces Regime</div><div class="val"><span class="pill pill-${escapeHtml(regime || "consensus")}">${escapeHtml(regimeLabel(regime))}</span></div><div class="sub">${escapeHtml(thesis || "Press vs. capital alignment")}</div></div>
        </div>
        <p>Explore all active repricings on the <a href="../../dark-movers/">Dark Movers Tracker</a> or cross-venue splits on <a href="../../spreads/">Polymarket vs. Kalshi Spreads</a>. Read how Two Forces scores are calculated in <a href="../../methodology/">Methodology</a>.</p>
      </section>`
    : `<section class="answer-box" aria-label="Signal Assessment">
        <p class="kicker">Mushroom Two Forces Assessment</p>
        <p><strong>Press-Led Signal (${escapeHtml(deskMeta.label)}):</strong> Ranked <strong>${rel.score}/100 (Tier ${escapeHtml(rel.tier)})</strong> by Mushroom's deterministic WASM ranker from <strong>${escapeHtml(sourceName)}</strong>. Compare active capital flows on <a href="../../dark-movers/">Dark Movers</a> and <a href="../../spreads/">Polymarket vs. Kalshi Spreads</a>.</p>
      </section>`;

  const relatedHtml = relatedSignals.length
    ? `<section aria-label="Related signals in this desk">
        <h2>More from ${escapeHtml(deskMeta.label)}</h2>
        <div class="card-grid">
          ${relatedSignals
            .map((rs) => {
              const rPath = `../../${canonicalSignalPath(rs, shortSignalId(rs))}`;
              const rTitle = cleanText(rs.title || "Signal", 110);
              const rSum = cleanText(rs.soundByte || rs.summary || "", 130);
              const rRel = computeRelevancy(rs);
              return `<article class="card">
                <h3><a href="${escapeHtml(rPath)}">${escapeHtml(rTitle)}</a></h3>
                ${rSum && rSum.toLowerCase() !== rTitle.toLowerCase() ? `<p>${escapeHtml(rSum)}</p>` : ""}
                <div class="meta"><span>${escapeHtml(cleanText(rs.source || "Source", 36))}</span><span>Tier ${escapeHtml(rRel.tier)} (${rRel.score})</span></div>
              </article>`;
            })
            .join("")}
        </div>
      </section>`
    : "";

  const bodyHtml = `<article>
      <header class="hero">
        <p class="kicker">${escapeHtml(deskMeta.label)} · Relevancy ${rel.score}/100 (Tier ${escapeHtml(rel.tier)})${metric ? ` · ${escapeHtml(metric)}` : ""}</p>
        <h1>${escapeHtml(cleanTitle)}</h1>
        ${cleanSoundByte && cleanSoundByte.toLowerCase() !== cleanTitle.toLowerCase() ? `<p class="lead">${escapeHtml(cleanSoundByte)}</p>` : ""}
        <div class="meta mono" style="color:var(--muted);margin-bottom:10px">
          Source: <strong>${escapeHtml(sourceName)}</strong> · Published <time datetime="${escapeHtml(publishedIso)}">${escapeHtml(publishedIso.replace("T", " ").slice(0, 16))} UTC</time>
        </div>
        <div class="cta-row">
          <a class="btn btn-primary" href="${escapeHtml(spotlightHref)}">Open Live Interactive Spotlight in Mushroom →</a>
          ${sourceUrl ? `<a class="btn" href="${escapeHtml(sourceUrl)}" rel="noopener noreferrer">Read Original Source ↗</a>` : ""}
          <a class="btn" href="../../desks/${escapeHtml(deskMeta.slug)}/">Explore ${escapeHtml(deskMeta.label)} Desk</a>
        </div>
      </header>

      <section>
        <h2>Intelligence Brief Summary</h2>
        <p>${escapeHtml(cleanSummary || cleanTitle)}</p>
        ${tags.length ? `<p class="mono" style="color:var(--muted)">Topics: ${tags.map((t) => `<code>${escapeHtml(t)}</code>`).join(" ")}</p>` : ""}
      </section>

      ${marketSection}
      ${relatedHtml}
    </article>`;

  return renderHubPage({
    relPath,
    rootPrefix: "../../",
    title: pageTitle,
    description,
    ogType: "article",
    activeNav: "desks",
    breadcrumbs: [
      { name: "Observatory", href: "../../" },
      { name: "Desks", href: "../../desks/" },
      { name: deskMeta.label, href: `../../desks/${deskMeta.slug}/` },
      { name: cleanTitle.slice(0, 56) },
    ],
    jsonLd: [articleLd, breadcrumbLd],
    bodyHtml,
    generatedAt,
    config,
  });
}

/**
 * Select top N highest-relevancy, desk-diversified signals for static OG & canonical pages.
 */
export function selectSignalsForSharePages(signals, limit = 200) {
  const valid = (Array.isArray(signals) ? signals : []).filter(
    (s) => s && s.id && s.title && String(s.title).trim().length >= 8
  );

  const ranked = [...valid].sort((a, b) => {
    const ra = computeRelevancy(a).score;
    const rb = computeRelevancy(b).score;
    if (rb !== ra) return rb - ra;
    return (Date.parse(b.timestamp || 0) || 0) - (Date.parse(a.timestamp || 0) || 0);
  });

  const byDesk = new Map();
  for (const s of ranked) {
    const d = classifyContentDesk(s);
    if (!byDesk.has(d)) byDesk.set(d, []);
    byDesk.get(d).push(s);
  }

  const picked = [];
  const seenIds = new Set();
  const desks = [...byDesk.keys()];
  let round = 0;

  while (picked.length < limit && desks.length > 0) {
    let addedInRound = false;
    for (const d of desks) {
      const bucket = byDesk.get(d);
      if (round < bucket.length && picked.length < limit) {
        const sig = bucket[round];
        if (!seenIds.has(sig.id)) {
          seenIds.add(sig.id);
          picked.push(sig);
          addedInRound = true;
        }
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  return picked;
}

/**
 * Generate s/<short-id>.html, signal/<slug>-<short-id>/index.html, and data/share-index.json.
 */
export async function buildSharePages({
  rootDir = ROOT_DIR,
  signals = null,
  limit = 200,
  marketMatches = null,
  tensionBySignalId = null,
  generatedAt = "",
  config = getSiteConfig(rootDir),
} = {}) {
  let list = signals;
  let genAt = generatedAt;
  if (!Array.isArray(list)) {
    const raw = JSON.parse(await readFile(join(rootDir, "data", "seed-snapshot.json"), "utf8"));
    list = raw.signals || [];
    if (!genAt) genAt = raw.generated_at || new Date().toISOString();
  }
  if (!genAt) genAt = new Date().toISOString();

  const selected = selectSignalsForSharePages(list, limit);
  const shareDir = join(rootDir, "s");
  const signalDir = join(rootDir, "signal");
  await mkdir(shareDir, { recursive: true });
  await mkdir(signalDir, { recursive: true });

  // Clean stale HTML files in s/ and stale slug dirs in signal/
  const existingShare = await readdir(shareDir).catch(() => []);
  await Promise.all(
    existingShare
      .filter((f) => f.endsWith(".html"))
      .map((f) => rm(join(shareDir, f), { force: true }))
  );
  const existingSignalDirs = await readdir(signalDir).catch(() => []);
  await Promise.all(
    existingSignalDirs.map((d) => rm(join(signalDir, d), { recursive: true, force: true }))
  );

  // Group selected signals by desk for related-signal internal links
  const byDesk = new Map();
  for (const sig of selected) {
    const d = classifyContentDesk(sig);
    if (!byDesk.has(d)) byDesk.set(d, []);
    byDesk.get(d).push(sig);
  }

  // Remove only previously generated friendly pages, never arbitrary root directories.
  const marker = "<!-- mushroom-friendly-share-v1 -->";
  for (const entry of await readdir(rootDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !decodePointer(entry.name)) continue;
    const file = join(rootDir, entry.name, "index.html");
    const html = await readFile(file, "utf8").catch(() => "");
    if (html.startsWith(marker)) await rm(file);
    // Leave the directory and any unrelated files intact.
  }
  const pointerCounts = new Map();
  for (const sig of list) {
    if (!sig?.id) continue;
    const key = shortSignalId(sig);
    if (!pointerCounts.has(key)) pointerCounts.set(key, new Set());
    pointerCounts.get(key).add(sig.id);
  }
  const shareIndex = {};
  const canonicalSignals = [];
  const usedShortIds = new Set();

  for (const sig of selected) {
    let sid = shortSignalId(sig);
    if (usedShortIds.has(sid)) {
      sid = shortSignalId(`${sig.id}::${usedShortIds.size}`);
    }
    usedShortIds.add(sid);

    const slug = canonicalSignalSlug(sig, sid);
    const relPath = `signal/${slug}/`;
    const deskKey = classifyContentDesk(sig);
    const related = (byDesk.get(deskKey) || []).filter((s) => s.id !== sig.id).slice(0, 6);
    const mMatch = marketMatches instanceof Map ? marketMatches.get(sig.id) : marketMatches?.[sig.id] || null;
    const tProfile = tensionBySignalId instanceof Map ? tensionBySignalId.get(sig.id) : tensionBySignalId?.[sig.id] || null;

    // 1. Write s/<short-id>.html (social redirect w/ noindex, follow + canonical -> /signal/<slug>/)
    const shareHtml = renderStaticShareHtml(sig, { shortId: sid, config });
    await writeFile(join(shareDir, `${sid}.html`), shareHtml, "utf8");

    // 2. Write signal/<slug>-<short-id>/index.html (full canonical crawlable page)
    const sigOutDir = join(signalDir, slug);
    await mkdir(sigOutDir, { recursive: true });
    const canonicalHtml = renderCanonicalSignalHtml(sig, {
      shortId: sid,
      marketMatch: mMatch,
      tensionProfile: tProfile,
      relatedSignals: related,
      generatedAt: genAt,
      config,
    });
    await writeFile(join(sigOutDir, "index.html"), canonicalHtml, "utf8");

    let sharePath = `s/${sid}.html`;
    if (/^[0-9a-f]{12}$/.test(sid) && sid === shortSignalId(sig) && pointerCounts.get(sid)?.size === 1) {
      const friendlySlug = encodePointer(sid);
      const outDir = join(rootDir, friendlySlug);
      await mkdir(outDir, { recursive: true });
      // Exclusive creation prevents overwriting any unrelated root page.
      try {
        await writeFile(join(outDir, "index.html"), marker + "\n" +
          renderStaticShareHtml(sig, { shortId: sid, friendlySlug, config }), { encoding: "utf8", flag: "wx" });
        sharePath = friendlySlug + "/index.html";
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
    }
    shareIndex[sig.id] = sharePath;
    canonicalSignals.push({
      id: sig.id,
      shortId: sid,
      slug,
      relPath,
      sharePath,
      desk: deskKey,
      title: cleanText(sig.title, 140),
      source: cleanText(sig.source || "", 64),
      timestamp: safeIsoDate(sig.timestamp, genAt),
      relevancy: computeRelevancy(sig).score,
    });
  }

  const canonicalById = {};
  for (const cs of canonicalSignals) {
    canonicalById[cs.id] = cs.relPath;
  }
  const shareIndexDoc = {
    generated_at: genAt,
    count: selected.length,
    origin: config.originNoSlash,
    byId: shareIndex,
    canonicalById,
  };
  await writeFile(
    join(rootDir, "data", "share-index.json"),
    JSON.stringify(shareIndexDoc, null, 2) + "\n",
    "utf8"
  );

  return { count: selected.length, shareIndex, canonicalSignals };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await buildSharePages();
  console.log(
    `Generated ${res.count} share pages in s/, ${res.canonicalSignals.length} canonical pages in signal/, and data/share-index.json`
  );
}
