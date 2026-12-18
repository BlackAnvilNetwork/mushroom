/** Observatory intelligence: actual events, research, finance, knowledge, software, space. */

import { enhanceWorldMap, getQuakeIndex, setQuakeIndex } from "./atlas-map.js";
import { attachArticles, headlineFromUrl, isNoisyGdeltEvent, normalizeArchiveEvent, readableEvent } from "./gdelt-live.js";

const CAMEO = {
  "01": "diplomacy",
  "02": "diplomacy",
  "03": "cooperation",
  "04": "cooperation",
  "05": "cooperation",
  "06": "cooperation",
  "07": "cooperation",
  "08": "cooperation",
  "09": "diplomacy",
  "10": "conflict",
  "11": "conflict",
  "12": "conflict",
  "13": "conflict",
  "14": "protest",
  "15": "conflict",
  "16": "conflict",
  "17": "conflict",
  "18": "conflict",
  "19": "conflict",
  "20": "conflict",
};

const TECH_TOPICS = [
  ["AI / ML", /artificial intelligence|machine learning|deep learning|neural|llm|language model|transformer/i],
  ["Quantum", /quantum/i],
  ["Crypto / security", /cryptograph|encryption|cyber|zero.?trust|malware/i],
  ["Distributed systems", /distributed|blockchain|consensus|p2p|federated/i],
];

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const radius = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(a)));
}

function normQuakeTitle(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function quakeScore(item) {
  const title = item.title || "";
  let score = 0;
  if (/\d+\s*km\b/i.test(title)) score += 5;
  if (/[a-z]/.test(title)) score += 3;
  if (/usgs/i.test(item.sourceId || "")) score += 2;
  if (/emsc/i.test(item.sourceId || "")) score -= 2;
  return score;
}

function sameQuake(a, b) {
  if (a?.mag == null || b?.mag == null) return false;
  if (Math.abs(a.mag - b.mag) > 0.2) return false;
  if (normQuakeTitle(a.title) && normQuakeTitle(a.title) === normQuakeTitle(b.title)) return true;
  if (a.lat == null || b.lat == null || a.lon == null || b.lon == null) return false;
  if (a.time && b.time) {
    const hours = Math.abs(Date.parse(a.time) - Date.parse(b.time)) / 36e5;
    if (Number.isFinite(hours) && hours > 18) return false;
  }
  const limit = Math.max(a.mag, b.mag) >= 7 ? 400 : Math.max(a.mag, b.mag) >= 6 ? 220 : 90;
  return haversineKm(a.lat, a.lon, b.lat, b.lon) <= limit;
}

export function indexQuakes(items) {
  const count = items.length;
  const parent = Array.from({ length: count }, (_, index) => index);
  const find = (index) => {
    let cursor = index;
    while (parent[cursor] !== cursor) {
      parent[cursor] = parent[parent[cursor]];
      cursor = parent[cursor];
    }
    return cursor;
  };
  const union = (left, right) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) parent[b] = a;
  };
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      if (sameQuake(items[i], items[j])) union(i, j);
    }
  }
  const best = new Map();
  for (let i = 0; i < count; i += 1) {
    const root = find(i);
    const current = best.get(root);
    if (current == null || quakeScore(items[i]) > quakeScore(items[current])) best.set(root, i);
  }
  const keep = new Set(best.values());
  const titleToId = new Map();
  const keepTitle = new Map();
  for (let i = 0; i < count; i += 1) {
    const root = find(i);
    const title = items[i].title || "";
    if (title) {
      titleToId.set(title, root);
      titleToId.set(title.replace(/\s+/g, " ").trim(), root);
    }
    keepTitle.set(root, items[best.get(root)].title || "");
  }
  return { keep, titleToId, keepTitle };
}

function cameoKind(code) {
  const root = String(code || "").slice(0, 2);
  return CAMEO[root] || "other";
}

function tokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4);
}

function overlap(a, b) {
  const set = new Set(tokens(a));
  return tokens(b).filter((w) => set.has(w));
}

function strongOverlap(a, b) {
  const shared = [...new Set(overlap(a, b))];
  return shared.some((word) => word.length >= 7) || shared.length >= 2;
}

export function httpUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url) ? url : "";
}

function wikiJunk(title) {
  return /^(Main Page|Special:|Wikipedia:|Portal:|File:|Category:)/i.test(String(title || "").trim());
}

function gleifHref(signal) {
  if (/search\.gleif\.org\/#\/record\//i.test(signal.url || "")) return signal.url;
  const lei =
    String(signal.summary || "").match(/\bLEI\s+([A-Z0-9]{20})\b/i)?.[1] ||
    (/^[A-Z0-9]{20}$/i.test(signal.key || "") ? signal.key : "");
  if (lei) return `https://search.gleif.org/#/record/${lei}`;
  const name = String(signal.title || "").replace(/^New LEI:\s*/i, "").trim();
  return name ? `https://search.gleif.org/#/search/?query=${encodeURIComponent(name)}` : httpUrl(signal.url);
}

function fxHref(signal) {
  const pair = String(signal.metrics?.pair || signal.title || "");
  const match = pair.match(/([A-Z]{3})\s*\/\s*([A-Z]{3})/);
  if (match) return `https://www.google.com/finance/quote/${match[1]}-${match[2]}`;
  return httpUrl(signal.url);
}

function satHref(row) {
  const id = row?.NORAD_CAT_ID || row?.norad;
  return id ? `https://celestrak.org/satcat/tle.php?CATNR=${encodeURIComponent(id)}` : "";
}

function filingRank(title) {
  if (/^8-K\b/i.test(title)) return 0;
  if (/^10-K\b/i.test(title)) return 1;
  if (/^10-Q\b/i.test(title)) return 2;
  if (/^S-1\b/i.test(title)) return 3;
  if (/^13[DF]\b/i.test(title)) return 4;
  if (/^424B/i.test(title)) return 8;
  return 6;
}

export function gdeltEvents(signals) {
  return signals.filter((signal) => signal.sourceId === "gdelt_events_15m");
}

function seedEvent(signal) {
  const normalized = normalizeArchiveEvent({
    id: signal.metrics?.event_id || signal.key || "",
    title: signal.title,
    url: signal.url,
    ts: signal.timestamp,
    goldstein: signal.metrics?.goldstein,
    mentions: signal.metrics?.mentions,
    articles: signal.metrics?.articles,
    tone: signal.metrics?.tone,
    code: signal.metrics?.event_code,
    country: signal.geo?.country,
    lat: signal.geo?.lat,
    lon: signal.geo?.lon,
  });
  return {
    ...signal,
    ...normalized,
    url: httpUrl(normalized.url || signal.url),
    kind: cameoKind(signal.metrics?.event_code || normalized.eventCode),
    articles: num(signal.metrics?.articles) || 0,
  };
}

export function worldIntel(signals, windowIndex, selectedWindow, loadedEvents, mentions) {
  const windows = windowIndex?.windows || [];
  const selected =
    windows.find((row) => row.window === selectedWindow) || windows[0] || null;
  const sourceEvents = (loadedEvents?.length ? loadedEvents : gdeltEvents(signals).map(seedEvent))
    .map((event) => ({
      ...event,
      url: httpUrl(event.url),
      kind: event.kind || cameoKind(event.eventCode || event.metrics?.event_code),
      goldstein: num(event.goldstein ?? event.metrics?.goldstein),
      tone: num(event.tone ?? event.metrics?.tone),
      articlesCount: num(event.articlesCount ?? event.metrics?.articles) || 0,
      country: event.country || event.geo?.country || "",
      lat: num(event.lat ?? event.geo?.lat),
      lon: num(event.lon ?? event.geo?.lon),
    }))
    .filter((event) => event.url && !isNoisyGdeltEvent(event));
  const events = attachArticles(sourceEvents, mentions).map((event) => ({
    ...event,
    readable: readableEvent(event),
    headline: readableEvent(event).headline,
  }));
  const byKind = {};
  for (const event of events) byKind[event.kind] = (byKind[event.kind] || 0) + 1;
  const countries = selected?.top_countries
    ? Object.entries(selected.top_countries)
        .map(([code, count]) => ({ code, count }))
        .sort((a, b) => b.count - a.count)
    : [];
  const pairs = events
    .map((event) => {
      const match = String(event.title).match(/^(.+?)\s*[↔⇄]\s*(.+?)\s+(?:in|fought|assaulted|said)/i);
      return match ? { a: match[1].trim(), b: match[2].trim(), title: event.title, url: event.url } : null;
    })
    .filter(Boolean)
    .slice(0, 12);
  const volume = windows.map((row) => ({
    window: row.window,
    iso: row.window_iso,
    events: row.event_count || row.row_count || 0,
    tone: row.tone_avg,
  }));
  const avgVol = volume.length ? volume.reduce((sum, row) => sum + row.events, 0) / volume.length : 0;
  const latestVol = volume.at(-1)?.events || 0;
  return {
    selected,
    events,
    byKind,
    countries: countries.slice(0, 12),
    pairs,
    volume,
    latestVol,
    avgVol,
    volumeDelta: avgVol ? (latestVol - avgVol) / avgVol : 0,
    tone: selected?.tone_avg ?? null,
    headlines: events.slice(0, 8).map((event) => ({
      title: event.headline || headlineFromUrl(event.url) || event.title,
      url: event.url,
      detail: event.readable?.sentence || "",
    })),
  };
}

export function researchIntel(signals) {
  const papers = signals
    .filter(
      (signal) =>
        /openalex|crossref|arxiv|pubmed|biorxiv|nature_rss|science_rss/i.test(signal.sourceId) &&
        httpUrl(signal.url) &&
        !/^PubMed \d+$/i.test(signal.title),
    )
    .slice()
    .sort((a, b) => {
      const arxiv = Number(/arxiv/i.test(b.sourceId)) - Number(/arxiv/i.test(a.sourceId));
      if (arxiv) return arxiv;
      return (b.metrics?.cited_by || 0) - (a.metrics?.cited_by || 0);
    });
  const topics = {};
  for (const paper of papers) {
    const hay = `${paper.title} ${paper.summary || ""} ${(paper.tags || []).join(" ")}`;
    for (const [label, re] of TECH_TOPICS) {
      if (re.test(hay)) topics[label] = (topics[label] || 0) + 1;
    }
  }
  const cited = papers
    .filter((paper) => num(paper.metrics?.cited_by) != null)
    .sort((a, b) => b.metrics.cited_by - a.metrics.cited_by)
    .slice(0, 8);
  return {
    papers: papers.slice(0, 16),
    topics: Object.entries(topics)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    cited,
  };
}

export function financeIntel(signals) {
  const filings = signals.filter((signal) => String(signal.sourceId).startsWith("sec_"));
  const companyFilings = filings
    .filter(
      (signal) =>
        !/^4\b|^3\b|form\s*4/i.test(signal.title) &&
        signal.sourceId !== "sec_current_form4_atom" &&
        signal.sourceId !== "sec_submissions_apple" &&
        httpUrl(signal.url),
    )
    .slice()
    .sort((a, b) => filingRank(a.title) - filingRank(b.title) || Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));
  const leis = signals
    .filter((signal) => signal.sourceId === "gleif_lei")
    .map((signal) => ({ ...signal, url: gleifHref(signal) }));
  const debt = signals.find((signal) => signal.sourceId === "treasury_debt_to_penny");
  const fx = signals
    .filter((signal) => (signal.sourceId === "frankfurter" || signal.sourceId === "ecb_data_api") && num(signal.metrics?.rate) != null)
    .map((signal) => ({ ...signal, url: fxHref(signal) }));
  const seenCik = new Set();
  const uniqueFilings = [];
  for (const filing of companyFilings.length ? companyFilings : filings) {
    const cik = String(filing.title).match(/\((\d+)\)/)?.[1] || filing.id;
    if (seenCik.has(cik)) continue;
    seenCik.add(cik);
    uniqueFilings.push(filing);
    if (uniqueFilings.length >= 8) break;
  }
  const profiles = uniqueFilings.map((filing) => {
    const match = String(filing.title).match(/^(.+?)\s+-\s+(.+?)\s+\((\d+)\)/);
    const form = match?.[1] || filing.title.split(" - ")[0];
    const company = match?.[2] || filing.title;
    const cik = match?.[3] || "";
    const lei = leis.find((row) => overlap(company, row.title).length >= 2);
    return {
      form,
      company,
      cik,
      lei: lei ? lei.title.replace(/^New LEI:\s*/i, "") : "",
      leiUrl: lei?.url || "",
      url: filing.url,
      when: filing.timestamp,
      summary: filing.summary,
    };
  });
  return {
    profiles,
    filings: filings.slice(0, 12),
    leis: leis.slice(0, 8),
    debtUsd: num(debt?.metrics?.debt_usd),
    debtTitle: debt?.title || "",
    fx: fx.slice(0, 8),
  };
}

export function knowledgeIntel(signals) {
  const views = signals
    .filter(
      (signal) =>
        signal.sourceId === "wiki_top_pageviews" &&
        /wikipedia\.org\/wiki\//i.test(signal.url || "") &&
        !wikiJunk(signal.title),
    )
    .sort((a, b) => (b.metrics?.views || 0) - (a.metrics?.views || 0));
  return {
    views: views.slice(0, 12),
    featured: signals
      .filter((signal) => signal.sourceId === "wiki_featured" && httpUrl(signal.url) && !wikiJunk(signal.title))
      .slice(0, 6),
  };
}

export function techIntel(signals) {
  const repos = signals.filter(
    (signal) =>
      /github_search_new|github_events|hf_models|hf_spaces/i.test(signal.sourceId) &&
      /github\.com\/[^/]+\/[^/?#]+/i.test(signal.url || ""),
  );
  const advisories = signals
    .filter((signal) => signal.sourceId === "github_advisories")
    .map((signal) => {
      const ghsa = String(signal.url || signal.key || "").match(/GHSA-[a-z0-9-]+/i)?.[0];
      const title = signal.summary && !/^GitHub security advisories/i.test(signal.summary) ? signal.summary : signal.title;
      return {
        ...signal,
        title,
        url: ghsa ? `https://github.com/advisories/${ghsa}` : httpUrl(signal.url),
      };
    })
    .filter((signal) => signal.url && !/^GitHub security advisories \d+$/i.test(signal.title));
  return {
    repos: repos
      .slice()
      .sort((a, b) => (b.metrics?.stars || 0) - (a.metrics?.stars || 0))
      .slice(0, 12),
    advisories: advisories.slice(0, 6),
  };
}

export function healthJobsIntel(signals) {
  const trials = signals.filter((signal) => signal.sourceId === "clinicaltrials" && httpUrl(signal.url));
  const jobs = signals
    .filter((signal) => signal.categoryId === "jobs" && httpUrl(signal.url))
    .slice()
    .sort((a, b) => (b.metrics?.max_salary || b.metrics?.min_salary || 0) - (a.metrics?.max_salary || a.metrics?.min_salary || 0));
  const salaries = jobs
    .map((job) => ({
      title: job.title,
      url: job.url,
      min: num(job.metrics?.min_salary),
      max: num(job.metrics?.max_salary),
    }))
    .filter((row) => row.min || row.max)
    .slice(0, 8);
  return { trials: trials.slice(0, 10), jobs: jobs.slice(0, 10), salaries };
}

function uniqueSatellites(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = String(row?.NORAD_CAT_ID || row?.norad || row?.OBJECT_NAME || row?.name || "")
      .toUpperCase()
      .replace(/\s+/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

export function spaceIntel(signals, starlinkRows) {
  const catalog = signals.find((signal) => signal.sourceId === "celestrak_starlink");
  const rows = uniqueSatellites(Array.isArray(starlinkRows) ? starlinkRows : []);
  const incl = rows.map((row) => num(row.INCLINATION)).filter((v) => v != null);
  const motion = rows.map((row) => num(row.MEAN_MOTION)).filter((v) => v != null);
  const newest = [...rows]
    .filter((row) => row.EPOCH && row.OBJECT_NAME)
    .sort((a, b) => String(b.EPOCH).localeCompare(String(a.EPOCH)))
    .slice(0, 8)
    .map((row) => ({
      name: row.OBJECT_NAME,
      norad: row.NORAD_CAT_ID,
      inc: num(row.INCLINATION),
      motion: num(row.MEAN_MOTION),
      epoch: row.EPOCH,
      url: satHref(row),
    }));
  return {
    count: rows.length || num(catalog?.metrics?.count),
    catalogTitle: catalog?.title || "",
    catalogUrl: httpUrl(catalog?.url) || "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
    inclination: incl.length
      ? {
          min: Math.min(...incl),
          max: Math.max(...incl),
          median: incl.sort((a, b) => a - b)[Math.floor(incl.length / 2)],
        }
      : null,
    meanMotion: motion.length
      ? {
          min: Math.min(...motion),
          max: Math.max(...motion),
        }
      : null,
    newest,
    sample: rows.slice(0, 40).map((row) => ({
      name: row.OBJECT_NAME,
      norad: row.NORAD_CAT_ID,
      inc: num(row.INCLINATION),
      motion: num(row.MEAN_MOTION),
      epoch: row.EPOCH,
      url: satHref(row),
    })),
  };
}

function detection({ kind, what, detail, when, url, source }) {
  const href = httpUrl(url);
  if (!href || !what) return null;
  return { kind, what, detail: detail || "", when: when || "", url: href, source: source || "" };
}

export function detectIntelligence({ world, research, finance, knowledge, tech, health, space, liveTopics, quakes }) {
  const detections = [];
  const seen = new Set();
  const push = (row) => {
    if (!row || seen.has(row.url)) return;
    seen.add(row.url);
    detections.push(row);
  };

  const rankedEvents = [...world.events].sort((a, b) => (b.articles || 0) - (a.articles || 0) || (a.goldstein || 0) - (b.goldstein || 0));
  for (const event of rankedEvents.filter((row) => row.kind === "conflict").slice(0, 2)) {
    push(
      detection({
        kind: "Conflict",
        what: event.headline || event.title,
        detail: [event.readable?.sentence, event.readable?.place, event.articles?.length > 1 ? `${event.articles.length} articles` : ""]
          .filter(Boolean)
          .join(" · "),
        when: event.timestamp,
        url: event.url,
        source: "GDELT event",
      }),
    );
  }
  for (const headline of world.headlines.slice(0, 2)) {
    push(
      detection({
        kind: "World event",
        what: headline.title,
        detail: world.selected?.window_iso ? `Window ${world.selected.window_iso}` : "",
        when: world.selected?.window_iso || "",
        url: headline.url,
        source: "GDELT headline",
      }),
    );
  }
  for (const quake of (quakes || []).slice(0, 2)) {
    push(
      detection({
        kind: "Earthquake",
        what: quake.title,
        detail: quake.metrics?.magnitude != null ? `M${Number(quake.metrics.magnitude).toFixed(1)}` : "",
        when: quake.timestamp,
        url: quake.url,
        source: quake.source || "USGS",
      }),
    );
  }
  for (const filing of finance.profiles.slice(0, 1)) {
    const hits = world.events.filter((event) => strongOverlap(filing.company, event.title));
    push(
      detection({
        kind: hits.length ? "Filing + event" : "Company filing",
        what: `${filing.company} · ${filing.form}`,
        detail: hits.length ? `Also named in: ${hits[0].title}` : filing.cik ? `CIK ${filing.cik}` : "",
        when: filing.when,
        url: filing.url,
        source: "SEC EDGAR",
      }),
    );
  }
  const wiki = knowledge.views[0];
  if (wiki) {
    const hits = world.events.filter((event) => strongOverlap(wiki.title, `${event.title} ${event.country}`));
    push(
      detection({
        kind: hits.length ? "Attention + event" : "Public attention",
        what: wiki.title,
        detail: [
          wiki.metrics?.views != null ? `${Number(wiki.metrics.views).toLocaleString("en-US")} Wikipedia views` : "",
          hits.length ? `GDELT: ${hits[0].headline || hits[0].title}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        when: wiki.timestamp,
        url: wiki.url,
        source: "Wikipedia",
      }),
    );
  }
  const paper = research.papers.find((row) => /arxiv/i.test(row.sourceId)) || research.cited[0] || research.papers[0];
  if (paper) {
    const topic = liveTopics?.[0];
    const repo = tech.repos.find((row) => strongOverlap(paper.title, `${row.title} ${row.summary || ""}`));
    push(
      detection({
        kind: repo || topic ? "Research" : "Paper",
        what: paper.title,
        detail: [
          paper.metrics?.cited_by != null ? `${paper.metrics.cited_by} citations` : "",
          topic?.label ? topic.label : "",
          repo ? `Repo ${repo.title}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        when: paper.timestamp,
        url: paper.url,
        source: paper.source || "Research",
      }),
    );
  }
  if (tech.repos[0]) {
    push(
      detection({
        kind: "Software",
        what: tech.repos[0].title,
        detail: [
          tech.repos[0].metrics?.stars != null ? `★ ${tech.repos[0].metrics.stars}` : "",
          tech.repos[0].summary || "",
        ]
          .filter(Boolean)
          .join(" · "),
        when: tech.repos[0].timestamp,
        url: tech.repos[0].url,
        source: "GitHub",
      }),
    );
  }
  if (health.trials[0]) {
    push(
      detection({
        kind: "Clinical trial",
        what: health.trials[0].title,
        detail: health.trials[0].summary || "",
        when: health.trials[0].timestamp,
        url: health.trials[0].url,
        source: "ClinicalTrials.gov",
      }),
    );
  }
  if (health.jobs[0]) {
    const job = health.jobs.find((row) => row.metrics?.min_salary || row.metrics?.max_salary) || health.jobs[0];
    push(
      detection({
        kind: "Hiring",
        what: job.title,
        detail:
          job.metrics?.min_salary || job.metrics?.max_salary
            ? `${Number(job.metrics.min_salary || 0).toLocaleString("en-US")}–${Number(job.metrics.max_salary || 0).toLocaleString("en-US")}`
            : job.summary || "",
        when: job.timestamp,
        url: job.url,
        source: job.source || "Jobs",
      }),
    );
  }
  if (space.newest[0]?.url) {
    push(
      detection({
        kind: "Orbit",
        what: space.newest[0].name,
        detail: [
          space.newest[0].norad ? `NORAD ${space.newest[0].norad}` : "",
          space.newest[0].inc != null ? `inclination ${space.newest[0].inc.toFixed(1)}°` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        when: space.newest[0].epoch,
        url: space.newest[0].url,
        source: "CelesTrak",
      }),
    );
  }
  return detections.slice(0, 12);
}

export function project(lat, lon, width, height) {
  return {
    x: ((lon + 180) / 360) * width,
    y: ((90 - lat) / 180) * height,
  };
}

async function getJson(url, timeout = 16000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const response = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function loadObservatoryLive() {
  const now = new Date();
  const d90 = new Date(now.getTime() - 90 * 86400000).toISOString().slice(0, 10);
  const d180 = new Date(now.getTime() - 180 * 86400000).toISOString().slice(0, 10);
  const [topicsNow, topicsPrev, starlink, github] = await Promise.all([
    getJson(
      `https://api.openalex.org/works?filter=from_publication_date:${d90}&group-by=primary_topic.id&per-page=12&mailto=mushroom@blackanvil.network`,
    ).catch(() => null),
    getJson(
      `https://api.openalex.org/works?filter=from_publication_date:${d180},to_publication_date:${d90}&group-by=primary_topic.id&per-page=12&mailto=mushroom@blackanvil.network`,
    ).catch(() => null),
    getJson("https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json", 30000).catch(() => null),
    getJson("https://api.github.com/search/repositories?q=created:%3E" + d90 + "&sort=stars&order=desc&per_page=8", 12000).catch(
      () => null,
    ),
  ]);
  const prevMap = new Map((topicsPrev?.group_by || []).map((row) => [row.key, row.count]));
  const liveTopics = (topicsNow?.group_by || []).map((row) => {
    const prev = prevMap.get(row.key) || 0;
    const growth = prev ? (row.count - prev) / prev : row.count ? 1 : 0;
    return {
      key: row.key,
      label: row.key_display_name || row.key,
      count: row.count,
      prev,
      growth,
    };
  });
  liveTopics.sort((a, b) => b.growth - a.growth || b.count - a.count);
  return {
      liveTopics: liveTopics.slice(0, 10).map((row) => {
        const id = String(row.key || "").replace("https://openalex.org/", "");
        return {
          ...row,
          url: id ? `https://openalex.org/${id}` : "",
        };
      }),
    starlink: Array.isArray(starlink) ? starlink : [],
    github: github?.items || [],
    fetchedAt: new Date().toISOString(),
  };
}

export function buildObservatory(signals, windowIndex, selectedWindow, live, windowPack) {
  const world = worldIntel(signals, windowIndex, selectedWindow, windowPack?.events, windowPack?.mentions);
  const research = researchIntel(signals);
  const finance = financeIntel(signals);
  const knowledge = knowledgeIntel(signals);
  const tech = techIntel(signals);
  if (live?.github?.length) {
    tech.repos = live.github
      .filter((repo) => httpUrl(repo.html_url))
      .map((repo) => ({
        title: repo.full_name,
        url: repo.html_url,
        summary: repo.description || "",
        metrics: { stars: repo.stargazers_count, forks: repo.forks_count },
        timestamp: repo.created_at,
        source: "GitHub",
      }));
  }
  const health = healthJobsIntel(signals);
  const space = spaceIntel(signals, live?.starlink);
  const quakeItems = signals
    .filter((signal) => /usgs_|quake_emsc/.test(signal.sourceId) && httpUrl(signal.url) && num(signal.metrics?.magnitude) >= 4.5)
    .map((signal) => ({
      title: signal.title,
      mag: num(signal.metrics?.magnitude),
      lat: num(signal.geo?.lat),
      lon: num(signal.geo?.lon),
      time: signal.timestamp || "",
      sourceId: signal.sourceId || "",
      signal,
    }));
  const quakeClusters = indexQuakes(quakeItems);
  setQuakeIndex(quakeClusters);
  const quakes = quakeItems
    .filter((_, index) => quakeClusters.keep.has(index))
    .map((item) => item.signal)
    .sort((a, b) => (b.metrics?.magnitude || 0) - (a.metrics?.magnitude || 0));
  const detections = detectIntelligence({
    world,
    research,
    finance,
    knowledge,
    tech,
    health,
    space,
    liveTopics: live?.liveTopics,
    quakes,
  });
  return { world, research, finance, knowledge, tech, health, space, quakes, detections, liveTopics: live?.liveTopics || [] };
}

const CARD_GROUPS = [
  { id: "world", label: "World", titles: ["World stories", "Earthquakes", "Earth", "News", "World"] },
  { id: "security", label: "Security", titles: ["Exploited", "Vulnerabilities", "Threat intel", "Security news"] },
  { id: "attention", label: "Attention", titles: ["Across platforms", "Trend analysis", "Creators", "Content charts", "Attention", "Trending"] },
  { id: "markets", label: "Markets", titles: ["Markets", "Filings", "Business", "Jobs"] },
  { id: "science", label: "Science", titles: ["Research", "Field science", "Trials"] },
  { id: "technology", label: "Technology", titles: ["Software", "Tech", "Orbit"] },
];

function groupState() {
  try {
    const raw = JSON.parse(sessionStorage.getItem("mushroom.obsGroups") || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function saveGroupState(state) {
  try {
    sessionStorage.setItem("mushroom.obsGroups", JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

function rowTitle(row) {
  return row.querySelector("strong")?.textContent?.replace(/\s+/g, " ").trim() || "";
}

function preferTitle(title, prefer) {
  if (prefer && title === prefer) return 100;
  let score = 0;
  if (/\d+\s*km\b/i.test(title)) score += 5;
  if (/[a-z]/.test(title)) score += 3;
  return score;
}

function dedupeCardRows(view) {
  const index = getQuakeIndex();
  const rows = [...view.querySelectorAll(".dense-board .dense-row")];
  const cveSeen = new Set();
  const satSeen = new Set();
  const quakeGroups = new Map();
  for (const row of rows) {
    const title = rowTitle(row);
    const meta = row.querySelector("span")?.textContent?.replace(/\s+/g, " ").trim() || "";
    const column = row.closest(".dense-panel")?.querySelector("h2")?.textContent?.trim() || "";
    if (title) row.querySelector("strong")?.setAttribute("title", title);
    if (meta) row.querySelector("span")?.setAttribute("title", meta);
    const cve = title.match(/CVE-\d{4}-\d+/i)?.[0]?.toUpperCase();
    if (cve) {
      if (cveSeen.has(cve)) {
        row.remove();
        continue;
      }
      cveSeen.add(cve);
    }
    const quakeId = index?.titleToId?.get(title);
    const looksQuake = /^M\s?\d/i.test(title);
    if (quakeId != null || looksQuake) {
      const id = quakeId != null ? `q:${quakeId}` : `t:${title.toLowerCase()}`;
      if (!quakeGroups.has(id)) quakeGroups.set(id, []);
      quakeGroups.get(id).push(row);
      continue;
    }
    if (column === "Orbit" || /starlink/i.test(title)) {
      const norad = meta.match(/NORAD\s+(\d+)/i)?.[1];
      const key = norad ? `n:${norad}` : `s:${title.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
      if (!key || key === "s:") continue;
      if (satSeen.has(key)) {
        row.remove();
        continue;
      }
      satSeen.add(key);
    }
  }
  for (const [id, group] of quakeGroups) {
    if (group.length < 2) continue;
    const root = String(id).startsWith("q:") ? Number(String(id).slice(2)) : null;
    const prefer = root == null ? "" : index?.keepTitle?.get(root) || "";
    group.sort((a, b) => preferTitle(rowTitle(b), prefer) - preferTitle(rowTitle(a), prefer));
    group.slice(1).forEach((row) => row.remove());
  }
  for (const panel of [...view.querySelectorAll(".dense-panel")]) {
    if (panel.querySelector(".dense-row, .story-tile, .story-card")) continue;
    panel.remove();
  }
}

function groupCards(view, board) {
  if (board.dataset.obsGrouped === "1") return;
  board.dataset.obsGrouped = "1";
  board.classList.add("obs-grouped");
  const panels = [...board.children];
  const byTitle = new Map();
  for (const panel of panels) {
    const title = panel.querySelector("h2")?.textContent?.trim() || "";
    if (title) byTitle.set(title, panel);
  }
  const used = new Set();
  const collapsed = groupState();
  const groups = [];
  for (const spec of CARD_GROUPS) {
    const members = spec.titles.map((title) => byTitle.get(title)).filter(Boolean);
    if (!members.length) continue;
    members.forEach((panel) => used.add(panel));
    groups.push({ ...spec, members });
  }
  const rest = panels.filter((panel) => panel.classList?.contains("dense-panel") && !used.has(panel));
  if (rest.length) groups.push({ id: "more", label: "More", members: rest });
  if (!groups.length) return;

  const tools = document.createElement("div");
  tools.className = "obs-card-tools";
  const setAll = (closed) => {
    const next = {};
    for (const group of groups) next[group.id] = closed;
    saveGroupState(next);
    view.querySelectorAll(".obs-group").forEach((node) => {
      node.classList.toggle("is-collapsed", closed);
      const button = node.querySelector(".obs-group-head");
      if (button) button.setAttribute("aria-expanded", closed ? "false" : "true");
    });
    tools.querySelectorAll("[data-group]").forEach((button) => button.classList.toggle("on", !closed));
  };
  const all = document.createElement("button");
  all.type = "button";
  all.className = "chip";
  all.textContent = "Expand all";
  all.addEventListener("click", () => setAll(false));
  const none = document.createElement("button");
  none.type = "button";
  none.className = "chip";
  none.textContent = "Collapse all";
  none.addEventListener("click", () => setAll(true));
  tools.append(all, none);

  board.textContent = "";
  for (const group of groups) {
    const closed = Boolean(collapsed[group.id]);
    const section = document.createElement("section");
    section.className = closed ? "obs-group is-collapsed" : "obs-group";
    section.dataset.group = group.id;
    const head = document.createElement("button");
    head.type = "button";
    head.className = "obs-group-head";
    head.setAttribute("aria-expanded", closed ? "false" : "true");
    const label = document.createElement("strong");
    label.textContent = group.label;
    const meta = document.createElement("span");
    meta.textContent = `${group.members.length} column${group.members.length === 1 ? "" : "s"}`;
    head.append(label, meta);
    head.addEventListener("click", () => {
      const now = section.classList.toggle("is-collapsed");
      head.setAttribute("aria-expanded", now ? "false" : "true");
      const state = groupState();
      state[group.id] = now;
      saveGroupState(state);
      const chip = tools.querySelector(`[data-group="${group.id}"]`);
      if (chip) chip.classList.toggle("on", !now);
    });
    const grid = document.createElement("div");
    grid.className = "obs-group-grid";
    grid.append(...group.members);
    section.append(head, grid);
    board.append(section);

    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = closed ? "chip" : "chip on";
    chip.dataset.group = group.id;
    chip.textContent = group.label;
    chip.addEventListener("click", () => {
      section.classList.remove("is-collapsed");
      head.setAttribute("aria-expanded", "true");
      const state = groupState();
      state[group.id] = false;
      saveGroupState(state);
      chip.classList.add("on");
      section.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    tools.append(chip);
  }
  board.before(tools);
}

function upgradeObservatory() {
  const view = document.querySelector("#main .observatory");
  if (!view) return;
  if (view.querySelector("#world-atlas")) {
    view.querySelectorAll(".dense-board").forEach((node) => node.remove());
    view.querySelectorAll(".obs-card-tools").forEach((node) => node.remove());
    enhanceWorldMap(view);
    return;
  }
  const board = view.querySelector(".dense-board");
  if (!board || view.querySelector(".world-board")) return;
  dedupeCardRows(view);
  groupCards(view, board);
}

let upgradeQueued = false;
function scheduleObservatoryUpgrade() {
  if (upgradeQueued) return;
  upgradeQueued = true;
  queueMicrotask(() => {
    upgradeQueued = false;
    try {
      upgradeObservatory();
    } catch (error) {
      console.error(error);
    }
  });
}

function ensureObservatoryCss() {
  if (document.querySelector("link[data-obs-upgrades]")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "./assets/css/observatory-upgrades.css";
  link.dataset.obsUpgrades = "1";
  document.head.append(link);
}

function installObservatoryUpgrades() {
  if (typeof document === "undefined") return;
  ensureObservatoryCss();
  const start = () => {
    const main = document.getElementById("main");
    if (!main || main.dataset.obsWatch === "1") return;
    main.dataset.obsWatch = "1";
    const observer = new MutationObserver(() => scheduleObservatoryUpgrade());
    observer.observe(main, { childList: true, subtree: true });
    scheduleObservatoryUpgrade();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}

installObservatoryUpgrades();
