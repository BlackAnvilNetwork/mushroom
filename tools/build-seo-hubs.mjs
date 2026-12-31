#!/usr/bin/env node
/**
 * Mushroom Static SEO/GEO Proprietary Data & Topic-Cluster Hub Generator
 * Generates:
 *   - dark-movers/index.html         (Live Dark Movers + Dataset JSON-LD)
 *   - spreads/index.html             (Polymarket vs. Kalshi Venue Fractures + Dataset JSON-LD)
 *   - desks/index.html               (6 Intelligence Desks Directory)
 *   - desks/<desk>/index.html        (6 Topic-Cluster Desk Hubs + CollectionPage/ItemList JSON-LD)
 *   - digest/index.html              (Daily Intelligence Digest Archive Index)
 *   - digest/YYYY-MM-DD/index.html   (Permanent Daily Intelligence Digest Page)
 *   - methodology/index.html         (E-E-A-T Two Forces & Source Provenance + FAQPage JSON-LD)
 *   - datasets/index.html            (Zero-Auth Open JSON Datasets + Dataset JSON-LD)
 *   - robots.txt                     (Explicitly allowing Search + AI crawlers)
 *   - llms.txt & llms-full.txt       (Live GEO/AEO AI-citable indices & snapshot tables)
 */

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyContentDesk } from "../assets/js/ranking.js";
import {
  canonicalSignalPath,
  cleanText,
  computeRelevancy,
  shortSignalId,
} from "../assets/js/share-utils.js";
import {
  buildBreadcrumbJsonLd,
  escapeHtml,
  getSiteConfig,
  siteUrl,
} from "./site-config.mjs";
import { DESK_META, DESK_ORDER, HUB_DESK_ORDER, renderHubPage } from "./seo-templates.mjs";
import { buildGrantsHub, loadGrantsSnapshot } from "./build-grants-hub.mjs";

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

function utcDateStamp(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

/**
 * 1. robots.txt — explicitly allows search and AI retrieval crawlers.
 */
export async function buildRobotsTxt({ rootDir = ROOT_DIR, config = getSiteConfig(rootDir) } = {}) {
  const robots = `# Mushroom Global Intelligence — Open Search & AI Crawler Policy
# Canonical Site: ${config.baseUrl}
# Note: s/*.html share redirect pages carry <meta name="robots" content="noindex, follow">
# and <link rel="canonical"> pointing to /signal/<slug>/. Keeping /s/ crawlable allows
# search engines to observe noindex and consolidate link equity into canonical URLs.

User-agent: *
Allow: /

# Major Search Engines
User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

# AI Search & Citation Crawlers (GEO / AEO)
User-agent: GPTBot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Claude-SearchBot
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: Grok
Allow: /

User-agent: xAI-Grok
Allow: /

Sitemap: ${siteUrl("sitemap.xml", config)}
`;
  await writeFile(join(rootDir, "robots.txt"), robots, "utf8");
  return { path: join(rootDir, "robots.txt") };
}

/**
 * 2. dark-movers/index.html
 */
function buildDarkMoversPage({ darkMovers, marketSnapshotAt, generatedAt, config, canonicalById }) {
  const rows = (darkMovers || []).slice(0, 30);
  const topVol = rows.reduce((acc, d) => acc + (Number(d.market?.volume24h) || 0), 0);
  const maxMove = rows.reduce((acc, d) => {
    const m = Math.max(Math.abs(Number(d.market?.change1h) || 0), Math.abs(Number(d.market?.change24h) || 0));
    return Math.max(acc, m);
  }, 0);

  const tableRows = rows.length
    ? rows
        .map((dm, idx) => {
          const m = dm.market || {};
          const q = cleanText(m.question || m.title || "Contract", 130);
          const has24h = m.change24h !== null && m.change24h !== undefined && m.change24h !== "" && Number.isFinite(Number(m.change24h));
          const has1h = m.change1h !== null && m.change1h !== undefined && m.change1h !== "" && Number.isFinite(Number(m.change1h));
          const chg = has24h ? Number(m.change24h) : has1h ? Number(m.change1h) : null;
          const chgCls = chg !== null ? (chg > 0 ? "pos" : chg < 0 ? "neg" : "") : "";
          const adjSig = dm.adjacentSignals?.[0] || null;
          const adjLink = adjSig && canonicalById.has(adjSig.id)
            ? `<a href="../${escapeHtml(canonicalById.get(adjSig.id).relPath)}">${escapeHtml(cleanText(adjSig.title, 70))}</a>`
            : adjSig
            ? escapeHtml(cleanText(adjSig.title, 70))
            : "<em>No matching press headline yet</em>";
          const mUrl = m.url && /^https?:\/\//i.test(m.url) ? m.url : "";
          return `<tr>
            <td class="mono">${idx + 1}</td>
            <td>${mUrl ? `<a href="${escapeHtml(mUrl)}" rel="noopener noreferrer">${escapeHtml(q)}</a>` : escapeHtml(q)}</td>
            <td class="mono">${escapeHtml(cleanText(m.venue || "Market", 20))}</td>
            <td class="mono">${escapeHtml(fmtPct(m.yesProb))}</td>
            <td class="mono ${chgCls}">${escapeHtml(fmtSignedCents(chg))}</td>
            <td class="mono">${escapeHtml(fmtUsd(m.volume24h))}</td>
            <td>${adjLink}</td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="7">No eligible outcomes in the available market snapshot.</td></tr>`;

  const datasetLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Mushroom Dark Movers — Silent Prediction Market Repricings",
    description:
      "Snapshot of Polymarket and Kalshi prediction market contracts repricing rapidly ahead of mainstream press coverage, computed by Mushroom's Two Forces engine.",
    url: siteUrl("dark-movers/", config),
    isAccessibleForFree: true,
    license: "https://creativecommons.org/licenses/by/4.0/",
    dateModified: generatedAt,
    creator: { "@type": "Organization", name: config.publisherName, url: config.baseUrl },
    distribution: [
      {
        "@type": "DataDownload",
        encodingFormat: "application/json",
        contentUrl: siteUrl("data/prediction-markets.json", config),
      },
    ],
  };

  const bodyHtml = `<section class="hero">
      <p class="kicker">Proprietary Two Forces Telemetry · Dark Movers</p>
      <h1>Dark Movers — Prediction Markets Moving Ahead of the News</h1>
      <p class="lead">Dark Movers are active Polymarket and Kalshi contracts experiencing sharp probability repricings with deep 24-hour trading volume while mainstream press coverage remains silent or lagging.</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="../">Open Live Observatory →</a>
        <a class="btn" href="../spreads/">View Venue Fractures &amp; Spreads</a>
        <a class="btn" href="../methodology/">Two Forces Methodology</a>
      </div>
    </section>

    <div class="kpi-grid">
      <div class="kpi"><div class="label">Snapshot Dark Movers</div><div class="val">${rows.length}</div><div class="sub">Market snapshot: ${escapeHtml(marketSnapshotAt || "unknown")}</div></div>
      <div class="kpi"><div class="label">Largest Repricing</div><div class="val">${maxMove > 0 ? `${maxMove.toFixed(1)}¢` : "—"}</div><div class="sub">Peak probability shift</div></div>
      <div class="kpi"><div class="label">Combined 24h Volume</div><div class="val">${escapeHtml(fmtUsd(topVol))}</div><div class="sub">Across listed Dark Movers</div></div>
      <div class="kpi"><div class="label">Raw JSON Feed</div><div class="val"><a href="../data/prediction-markets.json">JSON ↗</a></div><div class="sub">Zero-auth CORS open</div></div>
    </div>

    <div class="answer-box">
      <strong>What is a Dark Mover?</strong> In Mushroom's Two Forces model, a <strong>Dark Mover</strong> occurs when Capital Conviction spikes (large intraday or 24h probability move backed by real liquidity) while Signal Pressure across 100+ global OSINT and news feeds remains low. Traders often reprice outcomes hours before wire services publish.
    </div>

    <h2>Dark Movers snapshot</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>#</th><th>Contract</th><th>Venue</th><th>YES Odds</th><th>24h Move</th><th>24h Vol</th><th>Adjacent Press</th></tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>`;

  return renderHubPage({
    relPath: "dark-movers/",
    rootPrefix: "../",
    title: "Dark Movers — Polymarket & Kalshi Prediction Markets Moving Ahead of News | Mushroom",
    description:
      "Track Dark Movers where Polymarket and Kalshi prediction market odds surge ahead of mainstream headlines. See the dated market snapshot.",
    activeNav: "dark-movers",
    breadcrumbs: [
      { name: "Observatory", href: "../" },
      { name: "Dark Movers" },
    ],
    jsonLd: [
      datasetLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Dark Movers", url: "dark-movers/" },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

/**
 * 3. spreads/index.html — Venue Fractures & Press vs. Money Tension Index
 */
function buildSpreadsPage({ tensionRows, generatedAt, config, canonicalById }) {
  const fractures = tensionRows.filter((r) => r.profile?.regime === "venue_fracture");
  const shocks = tensionRows.filter((r) => r.profile?.regime === "unpriced_shock");
  const consensus = tensionRows.filter((r) => r.profile?.regime === "consensus");
  const topTension = [...tensionRows]
    .sort((a, b) => (b.profile?.tensionScore || 0) - (a.profile?.tensionScore || 0))
    .slice(0, 35);

  const tableRows = topTension.length
    ? topTension
        .map((row, idx) => {
          const sig = row.signal;
          const prof = row.profile || {};
          const m = row.topMarket || {};
          const sigHref = canonicalById.has(sig.id)
            ? `../${escapeHtml(canonicalById.get(sig.id).relPath)}`
            : `../?signal=${encodeURIComponent(sig.id)}`;
          const reg = prof.regime || "consensus";
          return `<tr>
            <td class="mono">${idx + 1}</td>
            <td><a href="${sigHref}">${escapeHtml(cleanText(sig.title, 105))}</a></td>
            <td><span class="pill pill-${escapeHtml(reg)}">${escapeHtml(reg.replace("_", " "))}</span></td>
            <td class="mono">${escapeHtml(fmtPct(m.yesProb))}</td>
            <td class="mono">${Number.isFinite(prof.signalPressure) ? prof.signalPressure : "—"} / ${Number.isFinite(prof.capitalConviction) ? prof.capitalConviction : "—"}</td>
            <td>${escapeHtml(cleanText(prof.thesis || m.question || "", 120))}</td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="6">No active market-linked tension pairs in this snapshot.</td></tr>`;

  const datasetLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Mushroom Press vs. Money Tension Index & Polymarket-Kalshi Spreads",
    description:
      "Cross-venue spread tracker comparing Polymarket and Kalshi implied probabilities alongside breaking global OSINT headlines and unpriced news shocks.",
    url: siteUrl("spreads/", config),
    isAccessibleForFree: true,
    license: "https://creativecommons.org/licenses/by/4.0/",
    dateModified: generatedAt,
    creator: { "@type": "Organization", name: config.publisherName, url: config.baseUrl },
    distribution: [
      {
        "@type": "DataDownload",
        encodingFormat: "application/json",
        contentUrl: siteUrl("data/prediction-markets.json", config),
      },
    ],
  };

  const bodyHtml = `<section class="hero">
      <p class="kicker">Polymarket vs. Kalshi · Press vs. Money Tension</p>
      <h1>Venue Fractures &amp; Press-vs-Money Tension Index</h1>
      <p class="lead">Every market-linked signal in Mushroom is scored on two independent axes — Press Signal Pressure (0–100) and Capital Conviction (0–100) — exposing cross-venue Polymarket vs. Kalshi spreads and unpriced news shocks.</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="../">Launch Live Observatory →</a>
        <a class="btn" href="../dark-movers/">Inspect Dark Movers</a>
        <a class="btn" href="../methodology/">Read Scoring Formulas</a>
      </div>
    </section>

    <div class="kpi-grid">
      <div class="kpi"><div class="label">Market-Linked Signals</div><div class="val">${tensionRows.length}</div><div class="sub">Matched to Polymarket / Kalshi</div></div>
      <div class="kpi"><div class="label">Venue Fractures</div><div class="val">${fractures.length}</div><div class="sub">Polymarket vs. Kalshi disagreement</div></div>
      <div class="kpi"><div class="label">Unpriced Shocks</div><div class="val">${shocks.length}</div><div class="sub">Press ahead of flat odds</div></div>
      <div class="kpi"><div class="label">Consensus Aligned</div><div class="val">${consensus.length}</div><div class="sub">Press &amp; capital agree</div></div>
    </div>

    <div class="answer-box">
      <strong>How does Mushroom detect Polymarket vs. Kalshi spreads?</strong> Mushroom normalizes top contracts from both Polymarket (Gamma/CLOB) and Kalshi, applies a strict entity-and-event guard so unrelated contracts are never paired, and flags any verified cross-venue divergence of 6¢ or more as a <strong>Venue Fracture</strong>.
    </div>

    <h2>Top Press vs. Money Tension Signals</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>#</th><th>Signal Brief</th><th>Regime</th><th>Odds</th><th>Press / Capital</th><th>Two Forces Thesis</th></tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>`;

  return renderHubPage({
    relPath: "spreads/",
    rootPrefix: "../",
    title: "Polymarket vs. Kalshi Spreads & Press-vs-Money Tension Index | Mushroom",
    description:
      "Compare dated Polymarket vs. Kalshi venue fractures, unpriced news shocks, and Press-vs-Money tension scores across global intelligence signals.",
    activeNav: "spreads",
    breadcrumbs: [
      { name: "Observatory", href: "../" },
      { name: "Spreads & Tension Index" },
    ],
    jsonLd: [
      datasetLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Spreads & Tension Index", url: "spreads/" },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

/**
 * 4. desks/index.html + desks/<desk>/index.html
 */
function buildDesksIndexPage({ deskCounts, generatedAt, config }) {
  const cards = HUB_DESK_ORDER.map((id) => {
    const m = DESK_META[id];
    const countLabel =
      id === "grants"
        ? `${(deskCounts.get(id) || 0).toLocaleString("en-US")} open &amp; upcoming grants`
        : `${deskCounts.get(id) || 0} snapshot signals`;
    return `<article class="card">
      <p class="kicker">${escapeHtml(m.short)} Desk</p>
      <h3><a href="./${escapeHtml(m.slug)}/">${escapeHtml(m.label)}</a></h3>
      <p>${escapeHtml(m.description)}</p>
      <div class="meta"><span>${countLabel}</span><a href="./${escapeHtml(m.slug)}/">Open Desk →</a></div>
    </article>`;
  }).join("");

  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Mushroom Global Intelligence Desks",
    description: "Six real-time OSINT and prediction-market intelligence desks covering Markets, Geopolitics, Earth Hazards, Cyber/Tech, Culture, and Jobs.",
    url: siteUrl("desks/", config),
    mainEntity: {
      "@type": "ItemList",
      itemListElement: HUB_DESK_ORDER.map((id, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: DESK_META[id].label,
        url: siteUrl(`desks/${DESK_META[id].slug}/`, config),
      })),
    },
  };

  const bodyHtml = `<section class="hero">
      <p class="kicker">Topic Cluster Directory · 6 Domain Desks</p>
      <h1>Global Intelligence Desks</h1>
      <p class="lead">Every signal ingested by Mushroom is deterministically classified into one of six specialized intelligence desks and scored from 0 to 100 by our portable Rust/WebAssembly ranker.</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="../">Open Live Observatory →</a>
        <a class="btn" href="../dark-movers/">Dark Movers</a>
        <a class="btn" href="../spreads/">Venue Spreads</a>
      </div>
    </section>
    <div class="card-grid">${cards}</div>`;

  return renderHubPage({
    relPath: "desks/",
    rootPrefix: "../",
    title: "Global Intelligence Desks — Markets, Geopolitics, Earth, Cyber, Culture & Jobs | Mushroom",
    description:
      "Browse Mushroom's six live intelligence desks: Markets & Crypto, Geopolitics & News, Earth & Hazards, Cyber & Tech, Culture & Attention, Jobs & Opportunities, and Grants.",
    activeNav: "desks",
    breadcrumbs: [
      { name: "Observatory", href: "../" },
      { name: "Desks" },
    ],
    jsonLd: [
      collectionLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Desks", url: "desks/" },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

function buildSingleDeskPage({ deskId, signals, canonicalById, generatedAt, config }) {
  const m = DESK_META[deskId];
  const sorted = [...signals].sort((a, b) => computeRelevancy(b).score - computeRelevancy(a).score);
  const topSignals = sorted.slice(0, 36);
  const uniqueSources = new Set(signals.map((s) => s.source).filter(Boolean)).size;

  const cardsHtml = topSignals
    .map((sig) => {
      const rel = computeRelevancy(sig);
      const title = cleanText(sig.title, 120);
      const summary = cleanText(sig.soundByte || sig.summary || "", 155);
      const cEntry = canonicalById.get(sig.id);
      const href = cEntry ? `../../${cEntry.relPath}` : `../../?signal=${encodeURIComponent(sig.id)}`;
      return `<article class="card">
        <h3><a href="${escapeHtml(href)}">${escapeHtml(title)}</a></h3>
        ${summary && summary.toLowerCase() !== title.toLowerCase() ? `<p>${escapeHtml(summary)}</p>` : ""}
        <div class="meta">
          <span>${escapeHtml(cleanText(sig.source || "Source", 38))}</span>
          <span>Tier ${escapeHtml(rel.tier)} (${rel.score}/100)</span>
        </div>
      </article>`;
    })
    .join("");

  const otherDesksHtml = HUB_DESK_ORDER.filter((id) => id !== deskId)
    .map((id) => `<a class="btn" href="../${escapeHtml(DESK_META[id].slug)}/">${escapeHtml(DESK_META[id].label)}</a>`)
    .join("");

  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: m.h1,
    description: m.description,
    url: siteUrl(`desks/${m.slug}/`, config),
    dateModified: generatedAt,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: topSignals.length,
      itemListElement: topSignals.slice(0, 20).map((sig, idx) => {
        const cEntry = canonicalById.get(sig.id);
        return {
          "@type": "ListItem",
          position: idx + 1,
          name: cleanText(sig.title, 110),
          url: cEntry
            ? siteUrl(cEntry.relPath, config)
            : siteUrl(`?signal=${encodeURIComponent(sig.id)}`, config),
        };
      }),
    },
  };

  const bodyHtml = `<section class="hero">
      <p class="kicker">Intelligence Desk · ${escapeHtml(m.label)}</p>
      <h1>${escapeHtml(m.h1)}</h1>
      <p class="lead">${escapeHtml(m.description)}</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="../../#explore">Filter ${escapeHtml(m.short)} in Live App →</a>
        <a class="btn" href="../../dark-movers/">Dark Movers</a>
        <a class="btn" href="../../spreads/">Venue Spreads</a>
      </div>
    </section>

    <div class="kpi-grid">
      <div class="kpi"><div class="label">Snapshot Signals</div><div class="val">${signals.length}</div><div class="sub">Active in current snapshot</div></div>
      <div class="kpi"><div class="label">Distinct Sources</div><div class="val">${uniqueSources}</div><div class="sub">Public OSINT &amp; market feeds</div></div>
      <div class="kpi"><div class="label">Publication</div><div class="val">On build</div><div class="sub">Browser feeds refresh separately</div></div>
    </div>

    <div class="answer-box">
      <strong>Desk Overview:</strong> ${escapeHtml(m.answerLead)}
    </div>

    <h2>Top Ranked ${escapeHtml(m.label)} Signals</h2>
    <div class="card-grid">${cardsHtml}</div>

    <section aria-label="Other Intelligence Desks">
      <h2>Explore Other Intelligence Desks</h2>
      <div class="cta-row">${otherDesksHtml}</div>
    </section>`;

  return renderHubPage({
    relPath: `desks/${m.slug}/`,
    rootPrefix: "../../",
    title: m.title,
    description: m.description,
    activeNav: "desks",
    breadcrumbs: [
      { name: "Observatory", href: "../../" },
      { name: "Desks", href: "../" },
      { name: m.label },
    ],
    jsonLd: [
      collectionLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Desks", url: "desks/" },
          { name: m.label, url: `desks/${m.slug}/` },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

/**
 * 5. digest/YYYY-MM-DD/index.html + digest/index.html
 */
function buildDailyDigestPage({ dateStamp, signals, darkMovers, generatedAt, config, canonicalById }) {
  const byDesk = new Map(DESK_ORDER.map((d) => [d, []]));
  for (const s of signals) {
    const d = classifyContentDesk(s);
    if (byDesk.has(d)) byDesk.get(d).push(s);
  }
  for (const list of byDesk.values()) {
    list.sort((a, b) => computeRelevancy(b).score - computeRelevancy(a).score);
  }

  const sectionsHtml = DESK_ORDER.map((deskId) => {
    const m = DESK_META[deskId];
    const items = (byDesk.get(deskId) || []).slice(0, 5);
    if (!items.length) return "";
    const liHtml = items
      .map((sig) => {
        const cEntry = canonicalById.get(sig.id);
        const href = cEntry ? `../../${cEntry.relPath}` : `../../?signal=${encodeURIComponent(sig.id)}`;
        const rel = computeRelevancy(sig);
        return `<li><a href="${escapeHtml(href)}"><strong>${escapeHtml(cleanText(sig.title, 125))}</strong></a> — <span class="mono" style="color:var(--muted)">${escapeHtml(cleanText(sig.source || "", 36))} · Tier ${escapeHtml(rel.tier)} (${rel.score})</span></li>`;
      })
      .join("");
    return `<section>
      <h2><a href="../../desks/${escapeHtml(m.slug)}/">${escapeHtml(m.label)}</a></h2>
      <ul>${liHtml}</ul>
    </section>`;
  }).join("");

  const dmSummary = (darkMovers || []).slice(0, 5);
  const dmHtml = dmSummary.length
    ? `<section class="answer-box">
        <p class="kicker">Prediction Market Pulse · ${escapeHtml(dateStamp)}</p>
        <h2>Top Dark Movers on ${escapeHtml(dateStamp)}</h2>
        <ul>${dmSummary
          .map((dm) => {
            const m = dm.market || {};
            return `<li><strong>${escapeHtml(cleanText(m.question || m.title, 110))}</strong> — ${escapeHtml(fmtPct(m.yesProb))} YES (${escapeHtml(fmtSignedCents(m.change24h ?? m.change1h))} · ${escapeHtml(fmtUsd(m.volume24h))} 24h vol)</li>`;
          })
          .join("")}</ul>
        <p><a href="../../dark-movers/">See full Dark Movers table →</a></p>
      </section>`
    : "";

  const articleLd = {
    "@context": "https://schema.org",
    "@type": "AnalysisNewsArticle",
    headline: `Global Intelligence & Prediction Market Digest — ${dateStamp}`,
    description: `Daily snapshot of top OSINT headlines, Polymarket/Kalshi Dark Movers, and cross-desk signals for ${dateStamp}.`,
    url: siteUrl(`digest/${dateStamp}/`, config),
    datePublished: generatedAt,
    dateModified: generatedAt,
    author: { "@type": "Organization", name: config.siteName, url: config.baseUrl },
    publisher: { "@type": "Organization", name: config.publisherName, url: config.baseUrl },
    image: [config.ogImageUrl],
  };

  const bodyHtml = `<article>
      <header class="hero">
        <p class="kicker">Permanent Daily Archive · ${escapeHtml(dateStamp)}</p>
        <h1>Global Intelligence Digest — ${escapeHtml(dateStamp)}</h1>
        <p class="lead">Top-ranked signals across Mushroom desks, with Polymarket and Kalshi movements when eligible outcomes are available.</p>
        <div class="cta-row">
          <a class="btn btn-primary" href="../../">Open Live Observatory →</a>
          <a class="btn" href="../">All Daily Digests</a>
        </div>
      </header>
${dmHtml}
      ${sectionsHtml}
    </article>`;

  return renderHubPage({
    relPath: `digest/${dateStamp}/`,
    rootPrefix: "../../",
    title: `Daily Global Intelligence Digest (${dateStamp}) — OSINT & Prediction Markets | Mushroom`,
    description: `Daily OSINT & prediction market intelligence briefing for ${dateStamp}: top signals across Markets, Geopolitics, Earth Hazards, Cyber/Tech, and Polymarket/Kalshi Dark Movers.`,
    ogType: "article",
    activeNav: "digest",
    breadcrumbs: [
      { name: "Observatory", href: "../../" },
      { name: "Digest Archive", href: "../" },
      { name: dateStamp },
    ],
    jsonLd: [
      articleLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Digest Archive", url: "digest/" },
          { name: dateStamp, url: `digest/${dateStamp}/` },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

function buildDigestIndexPage({ dates, generatedAt, config }) {
  const sortedDates = [...dates].sort().reverse();
  const listHtml = sortedDates
    .map(
      (d) =>
        `<article class="card">
          <p class="kicker">Daily Edition</p>
          <h3><a href="./${escapeHtml(d)}/">Global Intelligence Digest — ${escapeHtml(d)}</a></h3>
          <p>Top ranked signals across all six intelligence desks plus Polymarket and Kalshi Dark Movers for ${escapeHtml(d)}.</p>
          <div class="meta"><span>${escapeHtml(d)}</span><a href="./${escapeHtml(d)}/">Read Edition →</a></div>
        </article>`
    )
    .join("");

  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Mushroom Daily Global Intelligence Digest Archive",
    url: siteUrl("digest/", config),
    mainEntity: {
      "@type": "ItemList",
      itemListElement: sortedDates.slice(0, 30).map((d, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: `Global Intelligence Digest — ${d}`,
        url: siteUrl(`digest/${d}/`, config),
      })),
    },
  };

  const bodyHtml = `<section class="hero">
      <p class="kicker">Permanent Archive · Daily Briefings</p>
      <h1>Daily Global Intelligence Digest Archive</h1>
      <p class="lead">Permanent, crawler-readable daily editions capturing Mushroom's highest-relevancy OSINT signals and Polymarket/Kalshi prediction market shifts.</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="../">Open Live Observatory →</a>
        <a class="btn" href="../dark-movers/">Dark Movers</a>
        <a class="btn" href="../datasets/">JSON Datasets</a>
      </div>
    </section>
    <div class="card-grid">${listHtml}</div>`;

  return renderHubPage({
    relPath: "digest/",
    rootPrefix: "../",
    title: "Daily Global Intelligence Digest Archive — OSINT & Prediction Markets | Mushroom",
    description:
      "Browse permanent daily global intelligence digests combining OSINT headlines, geophysical hazards, cybersecurity advisories, and Polymarket/Kalshi prediction market odds.",
    activeNav: "digest",
    breadcrumbs: [
      { name: "Observatory", href: "../" },
      { name: "Digest Archive" },
    ],
    jsonLd: [
      collectionLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Digest Archive", url: "digest/" },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

/**
 * 6. methodology/index.html — E-E-A-T Transparency & FAQPage JSON-LD
 */
function buildMethodologyPage({ signalCount, sourceCount, marketCount, generatedAt, config }) {
  const faqs = [
    {
      q: "What is Mushroom's Two Forces (Press vs. Money) model?",
      a: "Mushroom scores every market-linked event on two independent 0–100 axes: Signal Pressure (derived from headline relevancy, freshness, cross-source corroboration, and primary-source authority) and Capital Conviction (derived from 1h/24h probability velocity, volume ratio, liquidity depth, and cross-venue spread). Comparing the two axes classifies events into four regimes: Dark Mover, Venue Fracture, Unpriced Shock, or Consensus.",
    },
    {
      q: "How are Dark Movers detected on Polymarket and Kalshi?",
      a: "A Dark Mover is an active, non-noisy prediction market contract exhibiting significant intraday or 24-hour probability movement backed by real trading volume while matching press coverage across Mushroom's 100+ public feeds is absent or lagging.",
    },
    {
      q: "How does Mushroom prevent false-positive Polymarket vs. Kalshi spreads?",
      a: "Mushroom enforces a strict cross-venue spread guard requiring high-confidence entity and event-predicate alignment before computing a spread. Contracts about different targets or resolution scopes are rejected so Venue Fracture alerts reflect genuine cross-venue pricing disagreements.",
    },
    {
      q: "How often is Mushroom's data updated and how can AI agents cite it?",
      a: "Static seed snapshots and pre-rendered hubs update when a new build is published, while the browser checks eligible sources every five minutes, respecting individual cache lifetimes and automatic 429 backoff. AI engines and researchers can cite any canonical /signal/ URL or fetch zero-auth JSON files listed in /datasets/ and /llms.txt.",
    },
    {
      q: "Who publishes Mushroom Global Intelligence?",
      a: "Mushroom Global Intelligence is engineered and published by Newsmash as an open-source, zero-auth static intelligence observatory hosted on GitHub Pages.",
    },
  ];

  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.a,
      },
    })),
  };

  const bodyHtml = `<section class="hero">
      <p class="kicker">E-E-A-T · Source Provenance &amp; Scoring Transparency</p>
      <h1>Methodology — Two Forces Scoring, WASM Ranking &amp; Provenance</h1>
      <p class="lead">Mushroom is an open-source, zero-auth intelligence observatory built by <strong>${escapeHtml(config.publisherName)}</strong>. Every ranking score, cross-venue spread, and Dark Mover classification is deterministic, auditable, and reproducible from public source data.</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="../">Open Live Observatory →</a>
        <a class="btn" href="../datasets/">Inspect Open JSON Datasets</a>
        <a class="btn" href="${escapeHtml(config.repoUrl)}" rel="noopener noreferrer">Audit Source Code on GitHub ↗</a>
      </div>
    </section>

    <div class="kpi-grid">
      <div class="kpi"><div class="label">Tracked Signals</div><div class="val">${signalCount.toLocaleString("en-US")}</div><div class="sub">Current snapshot</div></div>
      <div class="kpi"><div class="label">Public Sources</div><div class="val">${sourceCount}</div><div class="sub">Primary OSINT &amp; market feeds</div></div>
      <div class="kpi"><div class="label">Prediction Contracts</div><div class="val">${marketCount.toLocaleString("en-US")}</div><div class="sub">Polymarket + Kalshi normalized</div></div>
      <div class="kpi"><div class="label">Ranking Core</div><div class="val">Rust WASM</div><div class="sub">Deterministic 0–100 S/A/B/C</div></div>
    </div>

    <section>
      <h2>1. Deterministic Rust/WASM Signal Ranking</h2>
      <p>Signals ingested from primary authorities (USGS, EMSC, CISA KEV, NVD, NOAA/NWS, GDACS, ECB, U.S. Treasury, SEC, GDELT 15-minute exports, arXiv, CoinGecko, DeFiLlama, and international wire feeds) are deduplicated by canonical publisher family and scored 0–100 (Tiers S, A, B, C) using a portable Rust → WebAssembly core (<code>mushroom_core.wasm</code>) with identical JS fallback.</p>
    </section>

    <section>
      <h2>2. Two Forces: Signal Pressure vs. Capital Conviction</h2>
      <ul>
        <li><strong>Dark Mover:</strong> High capital conviction and sharp probability repricing with minimal or zero matching headlines.</li>
        <li><strong>Venue Fracture:</strong> Verified cross-venue disagreement (&ge;6¢ spread) between Polymarket and Kalshi on the same underlying event.</li>
        <li><strong>Unpriced Shock:</strong> Breaking high-pressure press signal ahead of flat or slow-moving prediction market odds.</li>
        <li><strong>Consensus:</strong> Press coverage and prediction market pricing aligned on direction and magnitude.</li>
      </ul>
    </section>

    <section>
      <h2>3. Publisher Identity &amp; Attribution</h2>
      <p>Published by <strong>${escapeHtml(config.publisherName)}</strong>. Source repository: <a href="${escapeHtml(config.repoUrl)}" rel="noopener noreferrer">${escapeHtml(config.repoUrl)}</a>. Official X profile: <a href="https://x.com/kekfun_xyz" rel="noopener noreferrer">@kekfun_xyz</a>. Prediction market data is attributed to Polymarket and Kalshi; geophysical, cyber, and macro feeds retain direct outbound links to their originating authorities.</p>
    </section>

    <section>
      <h2>Frequently Asked Questions</h2>
      <div class="faq-list">
        ${faqs
          .map(
            (f) => `<article class="faq-item"><h3>${escapeHtml(f.q)}</h3><p>${escapeHtml(f.a)}</p></article>`
          )
          .join("")}
      </div>
    </section>`;

  return renderHubPage({
    relPath: "methodology/",
    rootPrefix: "../",
    title: "Methodology — Two Forces Press-vs-Money Scoring & OSINT Provenance | Mushroom",
    description:
      "Transparent documentation of Mushroom's Two Forces (Press vs. Money) scoring formulas, Dark Movers detection, Polymarket/Kalshi attribution, and Rust/WASM ranking.",
    activeNav: "methodology",
    breadcrumbs: [
      { name: "Observatory", href: "../" },
      { name: "Methodology" },
    ],
    jsonLd: [
      faqLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Methodology", url: "methodology/" },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

/**
 * 7. datasets/index.html — Zero-Auth Open JSON Datasets Directory
 */
function buildDatasetsPage({ generatedAt, config }) {
  const endpoints = [
    {
      name: "Hero Seed Snapshot (Fast Boot)",
      path: "data/hero-seed.json",
      desc: "Compact (<120 KB) above-the-fold snapshot of top-ranked signals across all 6 desks, digest highlights, and source health summary.",
    },
    {
      name: "Full Seed Snapshot",
      path: "data/seed-snapshot.json",
      desc: "Complete multi-source signal snapshot (~5,000 signals) plus per-source health metadata.",
    },
    {
      name: "Regional News and Observations",
      path: "data/global-sources-snapshot.json",
      desc: "Public affairs, regional headlines, economic indicators, vessel transits, historical prices and weather bulletins with per-source fetch status.",
    },
    {
      name: "Polymarket + Kalshi Prediction Markets",
      path: "data/prediction-markets.json",
      desc: "Normalized high-signal prediction contracts from Polymarket and Kalshi with YES/NO probabilities, 1h/24h deltas, volume, and liquidity.",
    },
    {
      name: "Current 15-Minute World Window",
      path: "data/windows/current.json",
      desc: "Compact 15-minute global intelligence slice with briefing, alerts, movers, and GDELT event summary.",
    },
    {
      name: "Opportunity, trend and forex feeds",
      path: "data/discovery/index.json",
      desc: "Upstream URLs, fetch times, status and relative snapshot paths.",
    },
    {
      name: "Agent Manifest",
      path: "data/agent-manifest.json",
      desc: "Machine-readable directory of all endpoints, WASM ABI exports, and capabilities.",
    },
    {
      name: "Measured Top 100 Crypto",
      path: "data/crypto-top100.json",
      desc: "Top 100 crypto assets with market cap, 24h/7d changes, volume, sector classification, and sparklines.",
    },
    {
      name: "Search Index",
      path: "data/search-index.json",
      desc: "Lightweight flat index of all active signals with scores, desks, timestamps, and tags.",
    },
    {
      name: "AI Engine Indexes (llms.txt & llms-full.txt)",
      path: "llms-full.txt",
      desc: "Plain-text Markdown indexes designed for AI search engines, RAG pipelines, and research citation.",
    },
  ];

  const rowsHtml = endpoints
    .map(
      (ep) => `<tr>
        <td><strong>${escapeHtml(ep.name)}</strong></td>
        <td class="mono"><a href="../${escapeHtml(ep.path)}">${escapeHtml(ep.path)}</a></td>
        <td>${escapeHtml(ep.desc)}</td>
      </tr>`
    )
    .join("");

  const datasetLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Mushroom Global Intelligence Open OSINT & Prediction Market Datasets",
    description:
      "Zero-auth, CORS-open static JSON datasets covering 100+ public OSINT feeds, GDELT 15-minute events, and normalized Polymarket + Kalshi prediction market odds.",
    url: siteUrl("datasets/", config),
    isAccessibleForFree: true,
    license: "https://creativecommons.org/licenses/by/4.0/",
    dateModified: generatedAt,
    creator: { "@type": "Organization", name: config.publisherName, url: config.baseUrl },
    distribution: endpoints
      .filter((e) => e.path.endsWith(".json"))
      .map((e) => ({
        "@type": "DataDownload",
        name: e.name,
        encodingFormat: "application/json",
        contentUrl: siteUrl(e.path, config),
      })),
  };

  const bodyHtml = `<section class="hero">
      <p class="kicker">Open Data · Zero-Auth Static JSON</p>
      <h1>Open OSINT &amp; Prediction Market JSON Datasets</h1>
      <p class="lead">Every dataset powering Mushroom is served as a plain static JSON file over HTTPS with open CORS — no API keys, no rate-limit tokens, and no authentication wall.</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="../data/hero-seed.json">Fetch hero-seed.json ↗</a>
        <a class="btn" href="../data/prediction-markets.json">Fetch prediction-markets.json ↗</a>
        <a class="btn" href="../llms-full.txt">Read llms-full.txt</a>
      </div>
    </section>

    <h2>Available Endpoints</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Dataset</th><th>Endpoint</th><th>Description</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    <section>
      <h2>Quick Start (curl / JavaScript)</h2>
      <pre><code>curl -s ${escapeHtml(siteUrl("data/prediction-markets.json", config))} | jq '.markets[:5]'</code></pre>
      <p><strong>Citation guidance:</strong> Cite <em>Mushroom Global Intelligence (Newsmash)</em> with the canonical URL of the dataset or signal brief (e.g. <code>${escapeHtml(siteUrl("dark-movers/", config))}</code>). See <a href="../methodology/">Methodology</a> for scoring formulas and source provenance.</p>
    </section>`;

  return renderHubPage({
    relPath: "datasets/",
    rootPrefix: "../",
    title: "Open OSINT & Prediction Market JSON Datasets (Zero-Auth) | Mushroom",
    description:
      "Download free, zero-auth JSON datasets for global OSINT signals, Polymarket and Kalshi prediction markets, crypto top 100, and 15-minute world intelligence windows.",
    activeNav: "datasets",
    breadcrumbs: [
      { name: "Observatory", href: "../" },
      { name: "Datasets" },
    ],
    jsonLd: [
      datasetLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Datasets", url: "datasets/" },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

/**
 * 8. Upgrade llms.txt & generate llms-full.txt with live snapshot tables.
 */
async function buildLlmsFiles({
  rootDir,
  signals,
  darkMovers,
  tensionRows,
  canonicalSignals,
  generatedAt,
  config,
}) {
  const llmsTxt = `# Mushroom Global Intelligence

> Zero-auth static global OSINT & prediction market intelligence observatory by ${config.publisherName}.
> Canonical URL: ${config.baseUrl}
> Dated Snapshot for AI Retrieval: ${siteUrl("llms-full.txt", config)}
> Snapshot Updated: ${generatedAt}

Mushroom aggregates ${signals.length.toLocaleString("en-US")}+ live public signals across 6 intelligence desks (Markets & Crypto, Geopolitics & News, Earth & Hazards, Cyber & Tech, Culture & Attention, and Jobs & Opportunities), ranks them deterministically via Rust/WebAssembly (\`mushroom_core.wasm\`), and cross-references headlines against normalized Polymarket and Kalshi prediction market contracts using the Two Forces (Press vs. Money) tension model.

## Primary Intelligence Hubs (Crawler-Readable HTML)

- [Live Observatory](${config.baseUrl}): Pre-rendered global intelligence dashboard with live headlines, Dark Movers, and Press-vs-Money odds.
- [Dark Movers Tracker](${siteUrl("dark-movers/", config)}): Polymarket and Kalshi contracts repricing rapidly ahead of mainstream press coverage.
- [Polymarket vs. Kalshi Spreads](${siteUrl("spreads/", config)}): Verified cross-venue fractures and Press-vs-Money Tension Index.
- [Intelligence Desks Directory](${siteUrl("desks/", config)}): Topic-cluster hubs for Markets, Geopolitics, Earth Hazards, Cyber/Tech, Culture, Opportunities, and Grants.
- [Daily Intelligence Digest Archive](${siteUrl("digest/", config)}): Permanent daily briefings with top cross-desk signals and Dark Movers.
- [Methodology & E-E-A-T](${siteUrl("methodology/", config)}): Two Forces scoring formulas, source provenance, and FAQ.
- [Open JSON Datasets](${siteUrl("datasets/", config)}): Zero-auth CORS-open JSON endpoints and citation guidelines.

## Intelligence Desks

${HUB_DESK_ORDER.map((id) => `- [${DESK_META[id].label}](${siteUrl(`desks/${DESK_META[id].slug}/`, config)}): ${DESK_META[id].description}`).join("\n")}

## Zero-Auth Static JSON Endpoints

- [Hero Seed Snapshot (<120 KB)](${siteUrl("data/hero-seed.json", config)}): Fast above-the-fold top-ranked signals + health summary.
- [Regional News and Observations](${siteUrl("data/global-sources-snapshot.json", config)}): Dated samples and per-source health.
- [Full Seed Snapshot](${siteUrl("data/seed-snapshot.json", config)}): Complete multi-source signals + per-source health metadata.
- [Polymarket + Kalshi Prediction Markets](${siteUrl("data/prediction-markets.json", config)}): Normalized prediction contracts with YES/NO odds, 1h/24h deltas, volume, and liquidity.
- [Current 15-Minute World Window](${siteUrl("data/windows/current.json", config)}): Current 15-minute briefing, alerts, movers, and GDELT events.
- [Measured Top 100 Crypto](${siteUrl("data/crypto-top100.json", config)}): Top 100 crypto assets with market cap, 24h/7d changes, and sectors.
- [Publisher Families](${siteUrl("data/publisher-families.json", config)}): Canonical source authority and publisher family ownership graph.
- [Global Radio Stations](${siteUrl("data/radio-stations.json", config)}): Curated live international news & OSINT broadcast streams.
- [Grants Snapshot](${siteUrl("data/grants/index.json", config)}): Grants desk index with totals by region, source health, and featured grants; per-source grant files live alongside it under data/grants/.
- [Opportunity, trend and forex feeds](${siteUrl("data/discovery/index.json", config)}) — Upstream URLs, fetch times, status and relative snapshot paths.
- [Agent Manifest](${siteUrl("data/agent-manifest.json", config)}): Machine-readable index of endpoints, WASM ABI exports, and capabilities.
- [XML Sitemap](${siteUrl("sitemap.xml", config)}): Complete index of canonical hub and signal URLs.

## Deterministic Rust/WASM Engine & Browser Agent API

- [WASM Binary](${siteUrl("assets/wasm/mushroom_core.wasm", config)}): Deterministic Rust/WebAssembly signal ranking and telemetry kernel.
- [WASM Loader](${siteUrl("assets/js/mushroom-wasm.js", config)}): Zero-dependency ES module loader for \`mushroom_core.wasm\`.
- Browser Agent Runtime: \`window.MushroomAgent\` exposes \`querySignals()\`, \`buildContextPack()\`, \`matchMarkets()\`, \`getMarkets()\`, \`getCrypto()\`, and \`getRadio()\` for programmatic inspection.
`;

  const topDmLines = (darkMovers || []).slice(0, 15).map((dm, idx) => {
    const m = dm.market || {};
    return `| ${idx + 1} | ${cleanText(m.question || m.title, 90).replace(/\|/g, "/")} | ${cleanText(m.venue || "", 16)} | ${fmtPct(m.yesProb)} | ${fmtSignedCents(m.change24h ?? m.change1h)} | ${fmtUsd(m.volume24h)} |`;
  });

  const topTensionLines = [...(tensionRows || [])]
    .sort((a, b) => (b.profile?.tensionScore || 0) - (a.profile?.tensionScore || 0))
    .slice(0, 15)
    .map((r, idx) => {
      const m = r.topMarket || {};
      return `| ${idx + 1} | ${cleanText(r.signal?.title, 85).replace(/\|/g, "/")} | ${r.profile?.regime || "consensus"} | ${fmtPct(m.yesProb)} | ${cleanText(r.profile?.thesis || "", 80).replace(/\|/g, "/")} |`;
    });

  const topCanonicalLines = (canonicalSignals || []).slice(0, 30).map((cs) => {
    return `- [${cs.title}](${siteUrl(cs.relPath, config)}) — ${DESK_META[cs.desk]?.label || cs.desk} · ${cs.source} (Relevancy ${cs.relevancy}/100)`;
  });

  const llmsFullTxt = `${llmsTxt}

---

## Two Forces Methodology Summary

Mushroom evaluates every market-linked event on two 0–100 axes:
1. **Signal Pressure (Press):** Weighted combination of deterministic WASM signal relevancy, recency, cross-source corroboration, and primary-source authority.
2. **Capital Conviction (Money):** Weighted combination of 1h/24h probability velocity, 24h volume share of lifetime volume, liquidity depth, and cross-venue Polymarket-vs-Kalshi spread.

Regimes:
- \`dark_mover\`: Capital repricing sharply ahead of press coverage.
- \`venue_fracture\`: Verified Polymarket vs. Kalshi spread >= 6¢ on the same event.
- \`unpriced_shock\`: High-pressure breaking news ahead of flat prediction market odds.
- \`consensus\`: Press and capital conviction aligned.

## Dark Movers snapshot (${generatedAt})

| # | Contract | Venue | YES Odds | Move | 24h Vol |
|---|----------|-------|----------|------|---------|
${topDmLines.length ? topDmLines.join("\n") : "| — | No active Dark Movers in current snapshot | — | — | — | — |"}

## Top Press vs. Money Tension Pairs (${generatedAt})

| # | Signal | Regime | Odds | Two Forces Thesis |
|---|--------|--------|------|-------------------|
${topTensionLines.length ? topTensionLines.join("\n") : "| — | No active tension pairs in current snapshot | — | — | — |"}

## Featured Canonical Signal Briefs

${topCanonicalLines.join("\n")}
`;

  await writeFile(join(rootDir, "llms.txt"), llmsTxt, "utf8");
  await writeFile(join(rootDir, "llms-full.txt"), llmsFullTxt, "utf8");
  return { llmsBytes: Buffer.byteLength(llmsTxt, "utf8"), llmsFullBytes: Buffer.byteLength(llmsFullTxt, "utf8") };
}

/**
 * Main entrypoint: generate all static SEO/GEO hub pages, robots.txt, and llms*.txt.
 */
export async function buildSeoHubs({
  rootDir = ROOT_DIR,
  signals = [],
  health = [],
  markets = [],
  marketSnapshotAt = null,
  darkMovers = [],
  tensionRows = [],
  canonicalSignals = [],
  generatedAt = new Date().toISOString(),
  config = getSiteConfig(rootDir),
} = {}) {
  const canonicalById = new Map((canonicalSignals || []).map((c) => [c.id, c]));
  const dateStamp = utcDateStamp(generatedAt);

  // Group signals by desk
  const byDesk = new Map(DESK_ORDER.map((d) => [d, []]));
  for (const sig of signals) {
    const d = classifyContentDesk(sig);
    if (byDesk.has(d)) byDesk.get(d).push(sig);
  }
  const deskCounts = new Map(DESK_ORDER.map((d) => [d, (byDesk.get(d) || []).length]));
  try {
    const grantsSnap = await loadGrantsSnapshot(rootDir);
    deskCounts.set("grants", grantsSnap.grants.length);
  } catch {
    deskCounts.set("grants", 0);
  }

  const hubDirs = [
    join(rootDir, "dark-movers"),
    join(rootDir, "spreads"),
    join(rootDir, "desks"),
    ...HUB_DESK_ORDER.map((d) => join(rootDir, "desks", d)),
    join(rootDir, "digest"),
    join(rootDir, "digest", dateStamp),
    join(rootDir, "methodology"),
    join(rootDir, "datasets"),
  ];
  await Promise.all(hubDirs.map((dir) => mkdir(dir, { recursive: true })));

  // Preserve any existing past daily digest dates
  const existingDigestEntries = await readdir(join(rootDir, "digest"), { withFileTypes: true }).catch(() => []);
  const digestDates = new Set(
    existingDigestEntries
      .filter((e) => e.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(e.name))
      .map((e) => e.name)
  );
  digestDates.add(dateStamp);

  const sourceCount =
    health.length > 0
      ? health.filter((h) => h.status === "ok" || h.status === "snapshot").length
      : new Set(signals.map((s) => s.sourceId || s.source).filter(Boolean)).size;

  const writes = [
    writeFile(
      join(rootDir, "dark-movers", "index.html"),
      buildDarkMoversPage({ darkMovers, marketSnapshotAt, generatedAt, config, canonicalById }),
      "utf8"
    ),
    writeFile(
      join(rootDir, "spreads", "index.html"),
      buildSpreadsPage({ tensionRows, generatedAt, config, canonicalById }),
      "utf8"
    ),
    writeFile(
      join(rootDir, "desks", "index.html"),
      buildDesksIndexPage({ deskCounts, generatedAt, config }),
      "utf8"
    ),
    ...DESK_ORDER.map((deskId) =>
      writeFile(
        join(rootDir, "desks", deskId, "index.html"),
        buildSingleDeskPage({
          deskId,
          signals: byDesk.get(deskId) || [],
          canonicalById,
          generatedAt,
          config,
        }),
        "utf8"
      )
    ),
    writeFile(
      join(rootDir, "digest", dateStamp, "index.html"),
      buildDailyDigestPage({ dateStamp, signals, darkMovers, generatedAt, config, canonicalById }),
      "utf8"
    ),
    writeFile(
      join(rootDir, "digest", "index.html"),
      buildDigestIndexPage({ dates: [...digestDates], generatedAt, config }),
      "utf8"
    ),
    writeFile(
      join(rootDir, "methodology", "index.html"),
      buildMethodologyPage({
        signalCount: signals.length,
        sourceCount,
        marketCount: markets.length,
        generatedAt,
        config,
      }),
      "utf8"
    ),
    writeFile(
      join(rootDir, "datasets", "index.html"),
      buildDatasetsPage({ generatedAt, config }),
      "utf8"
    ),
  ];

  await Promise.all(writes);
  await buildGrantsHub({ rootDir, config });
  await buildRobotsTxt({ rootDir, config });
  const llmsStats = await buildLlmsFiles({
    rootDir,
    signals,
    darkMovers,
    tensionRows,
    canonicalSignals,
    generatedAt,
    config,
  });

  const hubUrls = [
    "dark-movers/",
    "spreads/",
    "desks/",
    ...HUB_DESK_ORDER.map((d) => `desks/${d}/`),
    "digest/",
    ...[...digestDates].sort().reverse().map((d) => `digest/${d}/`),
    "methodology/",
    "datasets/",
  ];

  return { hubCount: hubUrls.length, hubUrls, digestDates: [...digestDates], llmsStats };
}
