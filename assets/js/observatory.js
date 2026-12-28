/** Observatory intelligence: actual events, research, finance, knowledge, software, space. */

import { attachArticles, dedupeGdeltEvents, headlineFromUrl, isNoisyGdeltUrl, normalizeArchiveEvent, readableEvent } from "./gdelt-live.js";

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
    .filter((event) => event.url && !isNoisyGdeltUrl(event.url));
  const events = dedupeGdeltEvents(
    attachArticles(sourceEvents, mentions).map((event) => {
      const readable = readableEvent(event);
      return {
        ...event,
        readable,
        headline: readable.headline,
      };
    }),
  );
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
      const nowMs = Date.now();
      const safeTs = (s) => {
        const ms = Date.parse(s?.timestamp || "");
        return Number.isFinite(ms) && ms <= nowMs + 5 * 60_000 ? ms : 0;
      };
      const arxiv = Number(/arxiv/i.test(b.sourceId)) - Number(/arxiv/i.test(a.sourceId));
      if (arxiv) return arxiv;
      return safeTs(b) - safeTs(a) || (b.metrics?.cited_by || 0) - (a.metrics?.cited_by || 0);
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

export function spaceIntel(signals, starlinkRows) {
  const catalog = signals.find((signal) => signal.sourceId === "celestrak_starlink");
  const rows = Array.isArray(starlinkRows) ? starlinkRows : [];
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
      `https://api.openalex.org/works?filter=from_publication_date:${d90}&group-by=primary_topic.id&per-page=12&mailto=mushroom@newsmash.github.io`,
    ).catch(() => null),
    getJson(
      `https://api.openalex.org/works?filter=from_publication_date:${d180},to_publication_date:${d90}&group-by=primary_topic.id&per-page=12&mailto=mushroom@newsmash.github.io`,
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
  const quakeSeen = new Set();
  const keptQuakes = [];
  const quakes = signals
    .filter((signal) => /usgs_|quake_emsc/.test(signal.sourceId) && httpUrl(signal.url) && num(signal.metrics?.magnitude) >= 5)
    .sort((a, b) => {
      const usgs = Number(/usgs_/i.test(b.sourceId)) - Number(/usgs_/i.test(a.sourceId));
      return (b.metrics?.magnitude || 0) - (a.metrics?.magnitude || 0) || usgs;
    })
    .filter((signal) => {
      if (quakeSeen.has(signal.url)) return false;
      const lat = num(signal.geo?.lat);
      const lon = num(signal.geo?.lon);
      const mag = num(signal.metrics?.magnitude) || 0;
      const ts = Date.parse(signal.timestamp || "") || 0;
      const dup = keptQuakes.some((prev) => {
        if (lat != null && prev.lat != null && lon != null && prev.lon != null) {
          if (Math.abs(lat - prev.lat) <= 1.0 && Math.abs(lon - prev.lon) <= 1.0 && Math.abs(mag - prev.mag) <= 0.5) {
            if (!ts || !prev.ts || Math.abs(ts - prev.ts) <= 15 * 60 * 1000) return true;
          }
        }
        return false;
      });
      if (dup) return false;
      quakeSeen.add(signal.url);
      keptQuakes.push({ lat, lon, mag, ts });
      return true;
    });
  cachePinMetadata(signals, world.events);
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


/* === Observatory Track 2 DOM Enhancer (Cards grouping/dedupe/collapse + World Map unmount & upgrade) === */

const latestPinMeta = new Map();

function cachePinMetadata(signals, worldEvents) {
  latestPinMeta.clear();
  for (const event of worldEvents || []) {
    const id = `event:${event.id || event.url}`;
    latestPinMeta.set(id, {
      mentions: num(event.mentions) || num(event.articlesCount) || 1,
      goldstein: num(event.goldstein),
    });
  }
  for (const signal of signals || []) {
    if (!signal?.id) continue;
    const mag = num(signal.metrics?.magnitude);
    if (mag != null) {
      latestPinMeta.set(`sig:${signal.id}`, { mag });
    }
  }
}

const CARD_GROUPS = [
  { id: "all", label: "All" },
  { id: "world", label: "World & Security" },
  { id: "markets", label: "Markets & Finance" },
  { id: "tech", label: "Tech & Software" },
  { id: "science", label: "Science & Health" },
  { id: "earth", label: "Earth & Space" },
  { id: "culture", label: "Culture & Media" },
];

const cardsUiState = {
  activeGroup: "all",
  collapsed: new Set(),
};

function classifyPanelGroup(title) {
  const t = String(title || "").toLowerCase();
  if (/world|exploit|vuln|threat|security|cve|geopolit|politic|diplom|conflict|policy|news/.test(t)) return "world";
  if (/market|crypto|defi|finance|treasury|fx|macro|filing|sec|corp|econom|rate|bond|coin/.test(t)) return "markets";
  if (/software|tech|dev|ai|github|open source|cloud|infra|hacker|code|package|npm|pypi/.test(t)) return "tech";
  if (/science|research|paper|health|clinic|bio|med|who|trial|arxiv|pubmed/.test(t)) return "science";
  if (/quake|seism|earth|weather|space|orbit|sat|climate|volcano|solar|hazard|water/.test(t)) return "earth";
  return "culture";
}

function dedupeCardsAcrossColumns(boardEl) {
  const seenCve = new Set();
  const seenUrl = new Set();
  const seenTitle = new Set();
  const panels = [...boardEl.querySelectorAll(".dense-panel:not(.dense-world)")];
  let totalRows = 0;

  for (const panel of panels) {
    const rows = [...panel.querySelectorAll(".dense-row")];
    let kept = 0;
    for (const row of rows) {
      const titleText = (row.querySelector("strong")?.textContent || row.textContent || "").trim();
      const href = (row.getAttribute("href") || "").split("#")[0].split("?")[0].toLowerCase().trim();
      const cveMatch = titleText.match(/CVE-\d{4}-\d{4,}/i);
      const cveKey = cveMatch ? cveMatch[0].toUpperCase() : "";
      const normTitle = titleText.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

      if (cveKey && seenCve.has(cveKey)) {
        row.remove();
        continue;
      }
      if (href && href !== "#" && seenUrl.has(href)) {
        row.remove();
        continue;
      }
      if (normTitle.length >= 16 && seenTitle.has(normTitle)) {
        row.remove();
        continue;
      }
      if (cveKey) seenCve.add(cveKey);
      if (href && href !== "#") seenUrl.add(href);
      if (normTitle.length >= 16) seenTitle.add(normTitle);
      kept += 1;
      totalRows += 1;
    }
    panel.dataset.itemCount = String(kept);
    if (rows.length > 0 && kept === 0) {
      panel.remove();
    }
  }
  return totalRows;
}

function applyCardsVisibility(boardEl) {
  const panels = [...boardEl.querySelectorAll(".dense-panel")];
  for (const panel of panels) {
    const group = panel.dataset.cardGroup || "culture";
    const key = panel.dataset.panelKey || "";
    const hiddenByGroup = cardsUiState.activeGroup !== "all" && group !== cardsUiState.activeGroup;
    panel.classList.toggle("is-group-hidden", hiddenByGroup);
    const collapsed = cardsUiState.collapsed.has(key);
    panel.classList.toggle("is-collapsed", collapsed);
    const toggleBtn = panel.querySelector(".dense-col-toggle");
    if (toggleBtn) {
      toggleBtn.textContent = collapsed ? "▸" : "▾";
      toggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    }
  }
  boardEl.querySelectorAll(".cards-group-tab").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.groupId === cardsUiState.activeGroup);
  });
}

function enhanceCardsBoard(boardEl) {
  if (!boardEl || boardEl.dataset.cardsEnhanced === "1") return;
  boardEl.dataset.cardsEnhanced = "1";

  const totalRows = dedupeCardsAcrossColumns(boardEl);
  const panels = [...boardEl.querySelectorAll(".dense-panel")];
  const groupCounts = { all: panels.length };

  for (const panel of panels) {
    const h2 = panel.querySelector("h2");
    const title = (h2?.textContent || "Panel").trim();
    const group = panel.classList.contains("dense-world") ? "world" : classifyPanelGroup(title);
    panel.dataset.cardGroup = group;
    panel.dataset.panelKey = title.toLowerCase();
    groupCounts[group] = (groupCounts[group] || 0) + 1;

    const itemCount = panel.classList.contains("dense-world")
      ? panel.querySelectorAll(".story-tile").length
      : Number(panel.dataset.itemCount ?? panel.querySelectorAll(".dense-row").length);

    if (h2 && !h2.parentElement?.classList.contains("dense-panel-head")) {
      const head = document.createElement("div");
      head.className = "dense-panel-head";
      const meta = document.createElement("span");
      meta.className = "dense-col-meta";

      const countBadge = document.createElement("span");
      countBadge.className = "dense-col-count";
      countBadge.textContent = String(itemCount);

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "dense-col-toggle";
      toggleBtn.textContent = "▾";
      toggleBtn.setAttribute("aria-label", `Toggle ${title} column`);
      toggleBtn.setAttribute("aria-expanded", "true");

      meta.append(countBadge, toggleBtn);
      h2.replaceWith(head);
      head.append(h2, meta);

      const toggle = () => {
        const key = panel.dataset.panelKey;
        if (cardsUiState.collapsed.has(key)) cardsUiState.collapsed.delete(key);
        else cardsUiState.collapsed.add(key);
        applyCardsVisibility(boardEl);
      };
      head.addEventListener("click", (event) => {
        if (event.target.closest("a")) return;
        toggle();
      });
    }
  }

  // Group filter + collapse/expand toolbar
  const bar = document.createElement("div");
  bar.className = "cards-group-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Column groups and collapse controls");

  const tabs = document.createElement("div");
  tabs.className = "cards-group-tabs";
  for (const grp of CARD_GROUPS) {
    const count = groupCounts[grp.id] || 0;
    if (grp.id !== "all" && count === 0) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chip cards-group-tab${cardsUiState.activeGroup === grp.id ? " on" : ""}`;
    btn.dataset.groupId = grp.id;
    btn.textContent = `${grp.label} (${count})`;
    btn.addEventListener("click", () => {
      cardsUiState.activeGroup = grp.id;
      applyCardsVisibility(boardEl);
    });
    tabs.append(btn);
  }

  const actions = document.createElement("div");
  actions.className = "cards-group-actions";

  const metaSpan = document.createElement("span");
  metaSpan.className = "cards-group-meta";
  metaSpan.textContent = `${panels.length} cols · ${totalRows} items`;

  const collapseAllBtn = document.createElement("button");
  collapseAllBtn.type = "button";
  collapseAllBtn.className = "chip";
  collapseAllBtn.textContent = "Collapse all";
  collapseAllBtn.addEventListener("click", () => {
    for (const p of panels) cardsUiState.collapsed.add(p.dataset.panelKey);
    applyCardsVisibility(boardEl);
  });

  const expandAllBtn = document.createElement("button");
  expandAllBtn.type = "button";
  expandAllBtn.className = "chip";
  expandAllBtn.textContent = "Expand all";
  expandAllBtn.addEventListener("click", () => {
    cardsUiState.collapsed.clear();
    applyCardsVisibility(boardEl);
  });

  actions.append(metaSpan, collapseAllBtn, expandAllBtn);
  bar.append(tabs, actions);
  boardEl.prepend(bar);

  applyCardsVisibility(boardEl);
}

let enhancing = false;

function runObservatoryEnhancements() {
  if (enhancing || typeof document === "undefined") return;
  const view = document.querySelector(".view.observatory");
  if (!view) return;
  enhancing = true;
  try {
    const mapWorkspace = view.querySelector(".map-workspace");
    if (mapWorkspace) {
      // World Map active: unmount Cards DOM completely so 0 card nodes bloat DOM or page height
      view.querySelectorAll(".dense-board").forEach((node) => node.remove());
      const atlasHost = mapWorkspace.querySelector("#world-atlas");
      if (atlasHost && atlasHost.querySelector("svg") && atlasHost.dataset.atlasUpgraded !== "1" && atlasHost.dataset.atlasUpgraded !== "pending") {
        atlasHost.dataset.atlasUpgraded = "pending";
        import("./atlas-map.js")
          .then(({ upgradeAtlasMap }) => {
            if (atlasHost.isConnected && atlasHost.querySelector("svg")) upgradeAtlasMap(atlasHost, latestPinMeta);
            else delete atlasHost.dataset.atlasUpgraded;
          })
          .catch(() => {
            delete atlasHost.dataset.atlasUpgraded;
          });
      }
    } else {
      // Cards view active
      const denseBoard = view.querySelector(".dense-board");
      if (denseBoard && denseBoard.dataset.cardsEnhanced !== "1") {
        enhanceCardsBoard(denseBoard);
      }
    }
  } finally {
    enhancing = false;
  }
}

function ensureObservatoryUpgradesCss() {
  if (typeof document === "undefined") return;
  if (document.getElementById("mushroom-bundle-css") || document.getElementById("observatory-upgrades-css")) return;
  const link = document.createElement("link");
  link.id = "observatory-upgrades-css";
  link.rel = "stylesheet";
  link.href = "./assets/css/observatory-upgrades.css";
  document.head.append(link);
}

function initObservatoryDomEnhancer() {
  if (typeof document === "undefined") return;
  ensureObservatoryUpgradesCss();
  if (window.__observatoryUpgradesObserver) return;
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      runObservatoryEnhancements();
    });
  };
  const observer = new MutationObserver(schedule);
  const start = () => {
    if (!document.body) return;
    observer.observe(document.body, { childList: true, subtree: true });
    runObservatoryEnhancements();
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
  window.__observatoryUpgradesObserver = observer;
}

initObservatoryDomEnhancer();
