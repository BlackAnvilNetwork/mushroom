/**
 * Shared Mushroom Editorial HTML Shell for Static SEO/GEO Hub & Signal Pages
 * Zero-JS crawler-readable HTML with Mushroom's signature dark editorial design,
 * consistent hub-and-spoke navigation, Open Graph / Twitter cards, and JSON-LD.
 */

import { escapeHtml, getSiteConfig, serializeJsonLd, siteUrl } from "./site-config.mjs";

export const DESK_META = {
  markets: {
    id: "markets",
    slug: "markets",
    label: "Markets & Crypto",
    short: "Markets",
    h1: "Markets & Crypto Intelligence Desk — Live Signals & Prediction Market Odds",
    title: "Markets & Crypto Intelligence Desk — Polymarket, Kalshi & Macro Signals | Mushroom",
    description:
      "Real-time financial markets, crypto, treasury yields, and DeFi signals paired with live Polymarket and Kalshi Press-vs-Money prediction market odds.",
    keywords: "crypto market intelligence, Polymarket macro odds, Kalshi Federal Reserve odds, live financial OSINT",
    answerLead:
      "Mushroom's Markets & Crypto desk aggregates macro, central bank, DeFi, and top-100 crypto feeds every 15 minutes and cross-references breaking headlines against live Polymarket and Kalshi contracts to surface unpriced shocks and silent repricings.",
  },
  geopolitics: {
    id: "geopolitics",
    slug: "geopolitics",
    label: "Geopolitics & News",
    short: "Geopolitics",
    h1: "Geopolitics & Global News Desk — OSINT Events vs. Prediction Markets",
    title: "Geopolitics & OSINT Intelligence Desk — GDELT Events & Prediction Odds | Mushroom",
    description:
      "Global geopolitical OSINT, GDELT 15-minute conflict events, diplomatic wires, and breaking international news cross-referenced with Polymarket and Kalshi odds.",
    keywords: "OSINT geopolitical dashboard, GDELT 15 minute events, geopolitical prediction markets, Polymarket geopolitics",
    answerLead:
      "The Geopolitics & News desk combines GDELT 15-minute global event exports with international wire services and sovereign regulatory feeds, scoring each headline against prediction-market capital conviction.",
  },
  earth: {
    id: "earth",
    slug: "earth",
    label: "Earth & Hazards",
    short: "Earth",
    h1: "Earth & Hazards Desk — Seismic, Severe Weather & Space Weather Telemetry",
    title: "Earth & Hazards Intelligence Desk — USGS Earthquakes, NOAA & GDACS | Mushroom",
    description:
      "Live global seismic activity (USGS/EMSC), severe weather alerts (NWS/NOAA), NASA EONET natural events, GDACS disaster alerts, and SWPC space weather.",
    keywords: "live earthquake telemetry, USGS EMSC dashboard, global disaster OSINT, NOAA space weather tracker",
    answerLead:
      "The Earth & Hazards desk ingests primary geophysical and meteorological telemetry directly from USGS, EMSC, NOAA, NWS, NASA EONET, GDACS, and SWPC with zero editorial delay.",
  },
  cyber: {
    id: "cyber",
    slug: "cyber",
    label: "Cyber & Tech",
    short: "Cyber & Tech",
    h1: "Cyber & Tech Intelligence Desk — CISA KEV, CVEs, AI Research & Open Source",
    title: "Cyber & Tech Intelligence Desk — CISA KEV, NVD CVEs & AI Signals | Mushroom",
    description:
      "Live cybersecurity advisories (CISA KEV, NVD, OSV, EPSS), AI research preprints (arXiv), and developer ecosystem signals scored by Mushroom's deterministic WASM ranker.",
    keywords: "CISA KEV tracker, live CVE intelligence, AI research OSINT, tech prediction markets",
    answerLead:
      "The Cyber & Tech desk tracks actively exploited vulnerabilities from CISA KEV, NVD, and OSV alongside arXiv AI preprints, GitHub momentum, and technology prediction markets.",
  },
  culture: {
    id: "culture",
    slug: "culture",
    label: "Culture & Attention",
    short: "Culture",
    h1: "Culture & Attention Desk — Viral Velocity, Wikipedia Spikes & Public Discourse",
    title: "Culture & Attention Intelligence Desk — Real-Time Public Attention Signals | Mushroom",
    description:
      "Track breaking cultural attention spikes across Wikipedia pageviews, open social networks, and global trending discourse ranked in real time.",
    keywords: "real-time attention tracker, Wikipedia trending spikes, cultural velocity OSINT",
    answerLead:
      "The Culture & Attention desk measures rapid shifts in public attention across Wikipedia, open social graphs, and media ecosystems to detect narrative breakouts early.",
  },
  opportunities: {
    id: "opportunities",
    slug: "opportunities",
    label: "Jobs & Opportunities",
    short: "Opportunities",
    h1: "Jobs & Opportunities Desk — Live Engineering, AI & Remote Roles",
    title: "Jobs & Opportunities Desk — Live Tech & Remote Hiring Signals | Mushroom",
    description:
      "Live hiring velocity and open technical roles aggregated from public ATS boards (Ashby, Greenhouse, Lever, Remotive, Himalayas) with zero-auth JSON access.",
    keywords: "live tech hiring signals, remote engineering jobs feed, ATS hiring velocity",
    answerLead:
      "The Jobs & Opportunities desk tracks fresh role postings across open ATS feeds to surface hiring momentum across AI, security, and infrastructure teams.",
  },
};

export const DESK_ORDER = ["markets", "geopolitics", "earth", "cyber", "culture", "opportunities"];

/**
 * Grants is a funding desk with its own snapshot (data/grants/), not one of the six
 * signal desks, so it stays out of DESK_ORDER (signal grouping, digest, hero seed).
 * HUB_DESK_ORDER is the directory/navigation order and lists Grants after Opportunities.
 */
export const GRANTS_HUB_META = {
  id: "grants",
  slug: "grants",
  label: "Grants",
  short: "Grants",
  h1: "Grants Desk — Open Funding Calls, Award Amounts, Deadlines & Eligibility",
  title: "Grants Desk — Open Grants, Funding Amounts, Deadlines & Eligibility | Mushroom",
  description:
    "Open and upcoming grants from Grants.gov, EU Funding & Tenders, UK Find a grant, Canada, California, Spain and Singapore, with award amounts, funders, deadlines, eligibility and official links.",
  keywords: "open grants finder, grant funding opportunities, grants deadlines eligibility, government grants database",
  answerLead:
    "The Grants desk collects open and upcoming funding calls from public grant portals in the United States, the European Union, the United Kingdom, Canada, Spain and Singapore. Each grant lists the funder, award amount, deadline, who can apply and requirements where the source publishes them, and links to the official listing.",
};
DESK_META.grants = GRANTS_HUB_META;

export const HUB_DESK_ORDER = [...DESK_ORDER, "grants"];

export const HUB_CSS = `:root{color-scheme:dark;--bg:#090c0a;--surface:#111712;--surface-2:#172019;--border:rgba(228,177,90,.22);--border-soft:rgba(231,240,228,.12);--text:#eef4ec;--muted:#9fb0a3;--accent:#e4b15a;--accent-ink:#141008;--green:#7fe0a2;--red:#ff8474;--blue:#8cc0ff;--mono:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace;--serif:'Fraunces',Georgia,serif;--sans:'Outfit',system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--bg);color:var(--text);font:15px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1120px;margin:0 auto;padding:0 20px}
.site-header{position:sticky;top:0;z-index:20;background:rgba(9,12,10,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--border-soft)}
.header-inner{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:60px;flex-wrap:wrap;padding:10px 0}
.brand{display:inline-flex;align-items:center;gap:10px;color:var(--text);font-weight:600;letter-spacing:-.01em}
.brand svg{width:26px;height:26px;fill:var(--accent);flex-shrink:0}
.brand em{font-style:normal;color:var(--muted);font-weight:400;font-size:12px;display:block;line-height:1.1}
.hub-nav{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.hub-nav a{padding:6px 11px;border-radius:8px;font-size:13px;font-weight:500;color:var(--muted);border:1px solid transparent}
.hub-nav a:hover{color:var(--text);background:var(--surface);text-decoration:none}
.hub-nav a[aria-current="page"]{color:var(--accent);background:rgba(228,177,90,.1);border-color:var(--border)}
.breadcrumbs{font:12px/1.4 var(--mono);color:var(--muted);margin:20px 0 12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.breadcrumbs a{color:var(--muted)}
.breadcrumbs a:hover{color:var(--accent)}
.hero{padding:26px 28px;border-radius:16px;background:linear-gradient(145deg,var(--surface),#0d120e);border:1px solid var(--border);border-top:3px solid var(--accent);margin:0 0 24px}
.kicker{font:600 11px/1.2 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--accent);margin:0 0 10px}
h1{font:600 clamp(26px,3.6vw,38px)/1.18 var(--serif);margin:0 0 12px;color:#f7faf5;letter-spacing:-.015em}
h2{font:600 22px/1.25 var(--serif);margin:28px 0 12px;color:#f5f9f2}
h3{font:600 16px/1.35 var(--sans);margin:0 0 8px;color:#f2f7f0}
.lead{font-size:16px;line-height:1.6;color:#c7d5ca;margin:0 0 16px;max-width:78ch}
.cta-row{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
.btn{display:inline-flex;align-items:center;gap:6px;padding:9px 15px;border-radius:9px;font-weight:600;font-size:14px;border:1px solid var(--border-soft);color:var(--text);background:var(--surface-2)}
.btn:hover{text-decoration:none;border-color:var(--accent)}
.btn-primary{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.btn-primary:hover{filter:brightness(1.06)}
.kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:18px 0 24px}
.kpi{padding:14px 16px;border-radius:12px;background:var(--surface);border:1px solid var(--border-soft)}
.kpi .label{font:500 11px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
.kpi .val{font:600 24px/1.2 var(--mono);color:#f6faf4;margin-top:6px}
.kpi .sub{font-size:12px;color:var(--muted);margin-top:4px}
.table-wrap{overflow-x:auto;border:1px solid var(--border-soft);border-radius:12px;background:var(--surface);margin:14px 0 24px}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:11px 13px;text-align:left;border-bottom:1px solid var(--border-soft);vertical-align:top}
th{font:600 11px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--muted);background:rgba(255,255,255,.02)}
tr:last-child td{border-bottom:0}
.mono{font-family:var(--mono);font-size:13px}
.pos{color:var(--green)}
.neg{color:var(--red)}
.pill{display:inline-block;padding:2px 8px;border-radius:999px;font:600 11px/1.4 var(--mono);text-transform:uppercase;letter-spacing:.05em;border:1px solid var(--border-soft);background:rgba(255,255,255,.03);color:var(--muted)}
.pill-dark_mover{color:#ffd27d;border-color:rgba(228,177,90,.45);background:rgba(228,177,90,.12)}
.pill-venue_fracture{color:#9fd0ff;border-color:rgba(140,192,255,.45);background:rgba(140,192,255,.12)}
.pill-unpriced_shock{color:#ff9e91;border-color:rgba(255,132,116,.45);background:rgba(255,132,116,.12)}
.pill-consensus{color:#9ce8b7;border-color:rgba(127,224,162,.4);background:rgba(127,224,162,.1)}
.card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px;margin:16px 0 26px}
.card{padding:16px 18px;border-radius:12px;background:var(--surface);border:1px solid var(--border-soft);display:flex;flex-direction:column;gap:8px}
.card:hover{border-color:var(--border)}
.card p{margin:0;color:#b8c7bb;font-size:14px}
.card .meta{font:12px/1.4 var(--mono);color:var(--muted);margin-top:auto;padding-top:6px;display:flex;gap:10px;flex-wrap:wrap}
.answer-box{padding:16px 20px;border-radius:12px;background:rgba(228,177,90,.06);border:1px solid var(--border);margin:16px 0 22px}
.answer-box strong{color:#f8edd2}
.faq-list{display:grid;gap:12px;margin:16px 0 28px}
.faq-item{padding:16px 18px;border-radius:12px;background:var(--surface);border:1px solid var(--border-soft)}
.faq-item h3{color:#f6faf4;margin-bottom:6px}
.faq-item p{margin:0;color:#bdccc0}
.site-footer{margin-top:48px;padding:28px 0 40px;border-top:1px solid var(--border-soft);color:var(--muted);font-size:13px}
.footer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:20px;margin-bottom:20px}
.footer-grid h4{margin:0 0 8px;font:600 11px/1.2 var(--mono);text-transform:uppercase;letter-spacing:.1em;color:var(--text)}
.footer-grid ul{list-style:none;margin:0;padding:0;display:grid;gap:5px}
.footer-grid a{color:var(--muted)}
.footer-grid a:hover{color:var(--accent)}
code{font-family:var(--mono);font-size:.9em;background:rgba(255,255,255,.06);padding:1px 5px;border-radius:4px;color:#e7f0e4}
pre{overflow-x:auto;padding:14px 16px;border-radius:10px;background:#0c110d;border:1px solid var(--border-soft);font:13px/1.5 var(--mono);color:#d7e5da}
@media(max-width:640px){.hero{padding:20px 18px}th,td{padding:9px 10px}}
`;

/**
 * Render a complete, crawler-readable Mushroom static page.
 * @param {object} opts
 * @param {string} opts.relPath Relative path from site root, e.g. "dark-movers/" or "signal/foo-123/"
 * @param {string} opts.rootPrefix Relative link prefix to site root, e.g. "../" or "../../"
 * @param {string} opts.title Document <title>
 * @param {string} opts.description Meta description (plain text, HTML-stripped)
 * @param {string} [opts.ogType="website"]
 * @param {string} [opts.activeNav=""]
 * @param {Array<{name:string, href?:string}>} [opts.breadcrumbs=[]]
 * @param {Array<object>} [opts.jsonLd=[]]
 * @param {string} opts.bodyHtml Main HTML inside <main>
 * @param {string} [opts.generatedAt=""]
 * @param {object} [opts.config]
 */
export function renderHubPage({
  relPath,
  rootPrefix = "../",
  title,
  description,
  ogType = "website",
  activeNav = "",
  breadcrumbs = [],
  jsonLd = [],
  bodyHtml = "",
  generatedAt = "",
  config = getSiteConfig(),
}) {
  const canonicalUrl = siteUrl(relPath, config);
  const escTitle = escapeHtml(title);
  const escDesc = escapeHtml(description);
  const escCanonical = escapeHtml(canonicalUrl);
  const escOgImg = escapeHtml(config.ogImageUrl);

  const navLinks = [
    { key: "home", label: "Observatory", href: `${rootPrefix}` },
    { key: "dark-movers", label: "Dark Movers", href: `${rootPrefix}dark-movers/` },
    { key: "spreads", label: "Spreads", href: `${rootPrefix}spreads/` },
    { key: "desks", label: "Desks", href: `${rootPrefix}desks/` },
    { key: "digest", label: "Digest", href: `${rootPrefix}digest/` },
    { key: "datasets", label: "Datasets", href: `${rootPrefix}datasets/` },
    { key: "methodology", label: "Methodology", href: `${rootPrefix}methodology/` },
  ];

  const navHtml = navLinks
    .map(
      (n) =>
        `<a href="${escapeHtml(n.href)}"${activeNav === n.key ? ' aria-current="page"' : ""}>${escapeHtml(n.label)}</a>`
    )
    .join("");

  const crumbHtml = breadcrumbs.length
    ? `<nav class="breadcrumbs" aria-label="Breadcrumb">${breadcrumbs
        .map((c, idx) => {
          const isLast = idx === breadcrumbs.length - 1;
          if (isLast || !c.href) return `<span aria-current="page">${escapeHtml(c.name)}</span>`;
          return `<a href="${escapeHtml(c.href)}">${escapeHtml(c.name)}</a><span aria-hidden="true">/</span>`;
        })
        .join("")}</nav>`
    : "";

  const ldScripts = jsonLd
    .filter(Boolean)
    .map((obj) => `  <script type="application/ld+json">\n${serializeJsonLd(obj)}\n  </script>`)
    .join("\n");

  const updatedNote = generatedAt
    ? `Snapshot updated <time datetime="${escapeHtml(generatedAt)}">${escapeHtml(generatedAt.replace("T", " ").slice(0, 16))} UTC</time>.`
    : "";

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escTitle}</title>
  <meta name="description" content="${escDesc}">
  <meta name="theme-color" content="#090c0a">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="${escCanonical}">
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:site_name" content="${escapeHtml(config.siteName)}">
  <meta property="og:title" content="${escTitle}">
  <meta property="og:description" content="${escDesc}">
  <meta property="og:url" content="${escCanonical}">
  <meta property="og:image" content="${escOgImg}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escTitle}">
  <meta name="twitter:description" content="${escDesc}">
  <meta name="twitter:image" content="${escOgImg}">
  <link rel="icon" href="${escapeHtml(rootPrefix)}favicon.ico" sizes="48x48">
  <link rel="icon" href="${escapeHtml(rootPrefix)}assets/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,650&family=IBM+Plex+Mono:wght@400;500&family=Outfit:wght@400;500;600&display=swap" rel="stylesheet">
  <style>${HUB_CSS}</style>
  <link rel="stylesheet" href="${escapeHtml(rootPrefix)}assets/css/hub-theme.css">
${ldScripts}
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="${escapeHtml(rootPrefix)}">
        <img class="brand-crest" src="${escapeHtml(rootPrefix)}assets/img/ui/brand-crest.webp" width="30" height="48" alt="" aria-hidden="true" decoding="async">
        <span>Mushroom<em>Global Intelligence</em></span>
      </a>
      <nav class="hub-nav" aria-label="Primary navigation">${navHtml}</nav>
    </div>
  </header>
  <div class="wrap">
    ${crumbHtml}
    <main id="main">
      ${bodyHtml}
    </main>
    <footer class="site-footer">
      <div class="footer-grid">
        <div>
          <h4>Intelligence Hubs</h4>
          <ul>
            <li><a href="${escapeHtml(rootPrefix)}">Live Observatory</a></li>
            <li><a href="${escapeHtml(rootPrefix)}dark-movers/">Dark Movers Tracker</a></li>
            <li><a href="${escapeHtml(rootPrefix)}spreads/">Polymarket vs. Kalshi Spreads</a></li>
            <li><a href="${escapeHtml(rootPrefix)}digest/">Daily Intelligence Digest</a></li>
          </ul>
        </div>
        <div>
          <h4>Intelligence Desks</h4>
          <ul>
            <li><a href="${escapeHtml(rootPrefix)}desks/markets/">Markets &amp; Crypto</a></li>
            <li><a href="${escapeHtml(rootPrefix)}desks/geopolitics/">Geopolitics &amp; News</a></li>
            <li><a href="${escapeHtml(rootPrefix)}desks/earth/">Earth &amp; Hazards</a></li>
            <li><a href="${escapeHtml(rootPrefix)}desks/cyber/">Cyber &amp; Tech</a></li>
            <li><a href="${escapeHtml(rootPrefix)}desks/culture/">Culture &amp; Attention</a></li>
            <li><a href="${escapeHtml(rootPrefix)}desks/opportunities/">Jobs &amp; Opportunities</a></li>
            <li><a href="${escapeHtml(rootPrefix)}desks/grants/">Grants</a></li>
          </ul>
        </div>
        <div>
          <h4>Open Data &amp; AI</h4>
          <ul>
            <li><a href="${escapeHtml(rootPrefix)}datasets/">Zero-Auth JSON Datasets</a></li>
            <li><a href="${escapeHtml(rootPrefix)}methodology/">Two Forces Methodology</a></li>
            <li><a href="${escapeHtml(rootPrefix)}llms.txt">llms.txt (AI Index)</a></li>
            <li><a href="${escapeHtml(rootPrefix)}llms-full.txt">llms-full.txt (Full Snapshot)</a></li>
            <li><a href="${escapeHtml(rootPrefix)}sitemap.xml">sitemap.xml</a></li>
          </ul>
        </div>
        <div>
          <h4>Publisher</h4>
          <ul>
            <li><strong>${escapeHtml(config.publisherName)}</strong></li>
            <li><a href="${escapeHtml(config.repoUrl)}" rel="noopener noreferrer">GitHub Repository</a></li>
            <li><a href="https://x.com/kekfun_xyz" rel="noopener noreferrer">@kekfun_xyz on X</a></li>
          </ul>
        </div>
      </div>
      <p>Mushroom Global Intelligence by ${escapeHtml(config.publisherName)}. Headlines, summaries, prediction market odds, and outbound links only. ${updatedNote}</p>
    </footer>
  </div>
</body>
</html>
`;
}
