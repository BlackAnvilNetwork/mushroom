/**
 * Static Grants desk hub (desks/grants/index.html).
 * Reads the committed snapshot under data/grants/ and renders a crawler-readable
 * page in the same editorial hub shell as the other desk pages.
 * Run standalone with: node tools/build-grants-hub.mjs
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  DEFAULT_GRANT_FILTERS,
  deadlineLabel,
  filterGrants,
  GRANT_SOURCES,
  grantAmountLabel,
  mergeGrantSources,
  plain,
  safeHttpUrl,
} from "../assets/js/grants-data.js";
import { buildBreadcrumbJsonLd, escapeHtml, getSiteConfig, siteUrl } from "./site-config.mjs";
import { DESK_META, DESK_ORDER, GRANTS_HUB_META, renderHubPage } from "./seo-templates.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

export const GRANTS_HUB_SAMPLE = 36;

const clip = (text, max) => {
  const t = plain(text);
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
};

/** Load every committed grant snapshot, merged and de-duplicated like the live desk. */
export async function loadGrantsSnapshot(rootDir = ROOT_DIR) {
  const dir = join(rootDir, "data", "grants");
  const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8"));
  const bySource = new Map();
  for (const source of GRANT_SOURCES) {
    try {
      const snap = JSON.parse(await readFile(join(dir, source.id + ".json"), "utf8"));
      bySource.set(source.id, (snap.grants || []).map((g) => ({ ...g, sourceId: source.id, source: source.name })));
    } catch {
      bySource.set(source.id, []);
    }
  }
  const nowMs = Date.parse(index.generated_at) || Date.now();
  const grants = mergeGrantSources(bySource, nowMs);
  return { index, grants, nowMs };
}

function amountText(g) {
  // Ignore placeholder amounts under 100 (e.g. "Up to £2" on market-engagement notices).
  const sane = { ...g };
  for (const k of ["awardMin", "awardMax", "totalFunding"]) if (!(Number(sane[k]) >= 100)) sane[k] = null;
  return grantAmountLabel(sane) || plain(g.amountText) || "Not listed";
}

/** Static pages shouldn't show a "days left" count that goes stale; show the date instead. */
function deadlineText(g, nowMs) {
  const label = deadlineLabel(g, nowMs);
  const m = label.match(/^\d+ days? left · (.+)$/);
  if (!m) return label;
  return "Closes " + m[1].replace(/^est\. /, "around ");
}

function whoCanApply(g) {
  const list = (g.eligibility || []).map((e) => plain(e)).filter(Boolean);
  if (!list.length) return "";
  const shown = list.slice(0, 4).join(", ");
  return list.length > 4 ? shown + " +" + (list.length - 4) + " more" : shown;
}

function grantCard(g, nowMs) {
  const href = safeHttpUrl(g.url) || safeHttpUrl(g.applyUrl);
  const title = clip(g.title, 140);
  const titleHtml = href
    ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(title)}</a>`
    : escapeHtml(title);
  const funder = [plain(g.funder), plain(g.parentFunder)].filter(Boolean);
  const funderText = funder.length === 2 && funder[0] !== funder[1] ? funder.join(" · ") : funder[0] || "Not listed";
  const summary = clip(g.summary || "", 190);
  const who = whoCanApply(g);
  const status = g.status === "upcoming" ? "Upcoming" : "Open";
  const rows = [
    ["Funder", funderText],
    ["Award", amountText(g)],
    ["Deadline", deadlineText(g, nowMs)],
    ["Region", [plain(g.region), plain(g.location) !== plain(g.region) ? plain(g.location) : ""].filter(Boolean).join(" · ")],
    ["Who can apply", who],
    ["Requirements", g.requirements ? clip(g.requirements, 170) : plain(g.costShare || "")],
  ].filter(([, v]) => v);
  return `<article class="card grant-card">
        <p class="kicker">${escapeHtml(status)} · ${escapeHtml(plain(g.source || ""))}</p>
        <h3>${titleHtml}</h3>
        ${summary ? `<p>${escapeHtml(summary)}</p>` : ""}
        <dl class="grant-facts">${rows
          .map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`)
          .join("")}</dl>
        <div class="meta">
          <span>${escapeHtml((g.categories || []).slice(0, 2).map((c) => plain(c)).join(" · ") || plain(g.instrument || ""))}</span>
          ${href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">Official listing →</a>` : ""}
        </div>
      </article>`;
}

const GRANTS_HUB_CSS = `<style id="grants-hub-css">
.grant-facts{display:grid;gap:4px;margin:8px 0 10px;font-size:13px}
.grant-facts div{display:grid;grid-template-columns:96px 1fr;gap:8px}
.grant-facts dt{font:500 11px/1.5 var(--mono);text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.grant-facts dd{margin:0}
.grant-card .kicker{margin:0 0 6px}
</style>`;

export function buildGrantsHubPage({ index, grants, nowMs, config }) {
  const m = GRANTS_HUB_META;
  const generatedAt = index.generated_at || new Date(nowMs).toISOString();
  const ranked = filterGrants(grants, DEFAULT_GRANT_FILTERS, { nowMs, rates: index.fx?.rates || {} });
  const sample = ranked.slice(0, GRANTS_HUB_SAMPLE);
  const sources = (index.sources || []).filter((s) => s && s.name);
  const regions = index.regions || {};
  const regionNames = Object.keys(regions);
  const openCount = grants.filter((g) => g.status === "open").length;
  const withAmount = grants.filter((g) => grantAmountLabel(g) || g.amountText).length;
  const liveSources = sources.filter((s) => s.delivery === "browser_direct").length;

  const cardsHtml = sample.map((g) => grantCard(g, nowMs)).join("");

  const sourcesRows = sources
    .map((s) => {
      const home = safeHttpUrl(s.home);
      const name = home
        ? `<a href="${escapeHtml(home)}" rel="noopener noreferrer">${escapeHtml(s.name)}</a>`
        : escapeHtml(s.name);
      return `<tr><td>${name}</td><td>${escapeHtml(s.region || "")}</td><td>${Number(s.count || 0).toLocaleString("en-US")}</td><td>${
        s.delivery === "browser_direct" ? "Live in browser (6 h cache)" : "Committed snapshot"
      }</td><td>${escapeHtml(s.license || "")}</td></tr>`;
    })
    .join("\n");

  const regionRows = regionNames
    .sort((a, b) => regions[b] - regions[a])
    .map((r) => `<li><strong>${escapeHtml(r)}</strong> · ${Number(regions[r]).toLocaleString("en-US")} grants</li>`)
    .join("");

  const otherDesksHtml = DESK_ORDER.map(
    (id) => `<a class="btn" href="../${escapeHtml(DESK_META[id].slug)}/">${escapeHtml(DESK_META[id].label)}</a>`
  ).join("");

  const total = grants.length;
  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: m.h1,
    description: m.description,
    url: siteUrl("desks/grants/", config),
    dateModified: generatedAt,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: sample.length,
      itemListElement: sample.slice(0, 20).map((g, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: clip(g.title, 110),
        url: safeHttpUrl(g.url) || siteUrl("desks/grants/", config),
      })),
    },
  };
  const datasetLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Mushroom Grants snapshot",
    description: "Open and upcoming grants with award amounts, funders, deadlines, eligibility and official links.",
    url: siteUrl("desks/grants/", config),
    distribution: [
      { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: siteUrl("data/grants/index.json", config) },
    ],
  };

  const bodyHtml = `${GRANTS_HUB_CSS}
    <section class="hero">
      <p class="kicker">Intelligence Desk · Grants</p>
      <h1>${escapeHtml(m.h1)}</h1>
      <p class="lead">${escapeHtml(m.description)}</p>
      <div class="cta-row">
        <a class="btn btn-primary" href="../../#explore&amp;desk=grants">Open the Grants Desk in the Live App →</a>
        <a class="btn" href="../opportunities/">Jobs &amp; Opportunities</a>
        <a class="btn" href="../../datasets/">Open JSON Datasets</a>
      </div>
    </section>

    <div class="kpi-grid">
      <div class="kpi"><div class="label">Open &amp; Upcoming Grants</div><div class="val">${total.toLocaleString("en-US")}</div><div class="sub">${openCount.toLocaleString("en-US")} open now</div></div>
      <div class="kpi"><div class="label">Grant Sources</div><div class="val">${sources.length}</div><div class="sub">${liveSources} refresh live in the browser</div></div>
      <div class="kpi"><div class="label">Regions</div><div class="val">${regionNames.length}</div><div class="sub">${escapeHtml(regionNames.join(", "))}</div></div>
      <div class="kpi"><div class="label">With Award Amount</div><div class="val">${withAmount.toLocaleString("en-US")}</div><div class="sub">Others list amounts on the official page</div></div>
    </div>

    <div class="answer-box">
      <strong>Desk Overview:</strong> ${escapeHtml(m.answerLead)}
    </div>

    <h2>Current Grants</h2>
    <p>A sample of ${sample.length} grants from the current snapshot, mixed across regions. Each card shows the funder, award amount, deadline, region and who can apply where the source publishes it, and links to the official listing. Open the live desk to filter all ${total.toLocaleString("en-US")} grants by region, source, deadline, amount, applicant type and status.</p>
    <div class="card-grid">${cardsHtml}</div>

    <h2>Grant Sources</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Source</th><th>Region</th><th>Grants</th><th>Refresh</th><th>Licence</th></tr></thead>
      <tbody>
${sourcesRows}
      </tbody>
    </table></div>

    <h2>Grants by Region</h2>
    <ul>${regionRows}</ul>

    <section aria-label="Other Intelligence Desks">
      <h2>Explore Other Intelligence Desks</h2>
      <div class="cta-row">${otherDesksHtml}</div>
    </section>`;

  return renderHubPage({
    relPath: "desks/grants/",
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
      datasetLd,
      buildBreadcrumbJsonLd(
        [
          { name: "Observatory", url: "" },
          { name: "Desks", url: "desks/" },
          { name: m.label, url: "desks/grants/" },
        ],
        config
      ),
    ],
    bodyHtml,
    generatedAt,
    config,
  });
}

export async function buildGrantsHub({ rootDir = ROOT_DIR, config = getSiteConfig(rootDir) } = {}) {
  const snap = await loadGrantsSnapshot(rootDir);
  const html = buildGrantsHubPage({ ...snap, config });
  const outDir = join(rootDir, "desks", "grants");
  await mkdir(outDir, { recursive: true });
  const outPath = join(outDir, "index.html");
  await writeFile(outPath, html, "utf8");
  return { outPath, total: snap.grants.length, bytes: Buffer.byteLength(html, "utf8") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const res = await buildGrantsHub();
  console.log(`Wrote desks/grants/index.html (${res.total} grants, ${(res.bytes / 1024).toFixed(1)} KB)`);
}
