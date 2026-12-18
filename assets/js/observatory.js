/** Observatory intelligence: actual events, research, finance, knowledge, software, space. */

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

export function gdeltEvents(signals) {
  return signals.filter((signal) => signal.sourceId === "gdelt_events_15m");
}

export function worldIntel(signals, windowIndex, selectedWindow) {
  const windows = windowIndex?.windows || [];
  const selected =
    windows.find((row) => row.window === selectedWindow) || windows[windows.length - 1] || null;
  const events = gdeltEvents(signals).map((signal) => {
    const code = signal.metrics?.event_code;
    return {
      ...signal,
      kind: cameoKind(code),
      goldstein: num(signal.metrics?.goldstein),
      tone: num(signal.metrics?.tone),
      articles: num(signal.metrics?.articles) || 0,
      country: signal.geo?.country || (signal.tags || []).find((tag) => /^[a-z]{2}$/i.test(tag)) || "",
      lat: num(signal.geo?.lat),
      lon: num(signal.geo?.lon),
    };
  });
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
    headlines: selected?.top_headlines || events.slice(0, 8).map((event) => ({ title: event.title, url: event.url })),
  };
}

export function researchIntel(signals) {
  const papers = signals.filter((signal) =>
    /openalex|crossref|arxiv|pubmed|biorxiv|nature_rss|science_rss/i.test(signal.sourceId),
  );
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
  const companyFilings = filings.filter((signal) => !/^4\b|^3\b|form\s*4/i.test(signal.title) && signal.sourceId !== "sec_current_form4_atom");
  const leis = signals.filter((signal) => signal.sourceId === "gleif_lei");
  const debt = signals.find((signal) => signal.sourceId === "treasury_debt_to_penny");
  const fx = signals.filter((signal) => signal.sourceId === "frankfurter" || signal.sourceId === "treasury_exchange_rates" || signal.sourceId === "ecb_data_api");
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
    const match = String(filing.title).match(/^(.*?)\s*-\s*(.+?)\s*\((\d+)\)/);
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
    .filter((signal) => /wiki_top_pageviews|wikipedia_pageviews/i.test(signal.sourceId))
    .sort((a, b) => (b.metrics?.views || 0) - (a.metrics?.views || 0));
  return {
    views: views.slice(0, 12),
    featured: signals.filter((signal) => signal.sourceId === "wiki_featured").slice(0, 6),
  };
}

export function techIntel(signals) {
  const repos = signals.filter((signal) => /github_search_new|github_trending|github_events|hf_models|hf_spaces/i.test(signal.sourceId));
  return {
    repos: repos
      .slice()
      .sort((a, b) => (b.metrics?.stars || 0) - (a.metrics?.stars || 0))
      .slice(0, 12),
    advisories: signals.filter((signal) => signal.sourceId === "github_advisories").slice(0, 6),
  };
}

export function healthJobsIntel(signals) {
  const trials = signals.filter((signal) => signal.sourceId === "clinicaltrials" || /pubmed_clinical/i.test(signal.sourceId));
  const jobs = signals.filter((signal) => signal.categoryId === "jobs");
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
    .filter((row) => row.EPOCH)
    .sort((a, b) => String(b.EPOCH).localeCompare(String(a.EPOCH)))
    .slice(0, 8);
  return {
    count: rows.length || num(catalog?.metrics?.count),
    catalogTitle: catalog?.title || "",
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
      inc: num(row.INCLINATION),
      motion: num(row.MEAN_MOTION),
      epoch: row.EPOCH,
    })),
  };
}

export function detectIntelligence({ world, research, finance, knowledge, tech, health, space, liveTopics }) {
  const detections = [];
  if (world.volume.length >= 4 && Math.abs(world.volumeDelta) >= 0.15) {
    detections.push({
      kind: world.volumeDelta > 0 ? "Emerging" : "Anomaly",
      what: `GDELT event volume is ${Math.round(world.volumeDelta * 100)}% vs the ${world.volume.length}-window mean (${Math.round(world.avgVol)} events). Latest window: ${world.latestVol}.`,
      when: world.selected?.window_iso || "",
      sources: ["GDELT 15-minute export"],
      unusual: `${Math.round(Math.abs(world.volumeDelta) * 100)}% from recent mean volume`,
      related: world.countries.slice(0, 4).map((row) => row.code).join(", "),
      confidence: "Medium — volume is measured event rows, not media mentions. Cadence is 15 minutes.",
    });
  }
  if (world.tone != null && world.tone <= -2) {
    detections.push({
      kind: "Anomaly",
      what: `Average GDELT tone in the selected window is ${world.tone.toFixed(2)} (negative coverage).`,
      when: world.selected?.window_iso || "",
      sources: ["GDELT GKG/export tone"],
      unusual: "Tone below −2 on the GDELT scale",
      related: (world.headlines[0] && world.headlines[0].title) || "",
      confidence: "Medium — tone is a media observation, not a verified ground event.",
    });
  }
  const hotCountries = world.countries.filter((row) => row.count >= 40);
  if (hotCountries.length) {
    detections.push({
      kind: "Emerging",
      what: `Geographic concentration: ${hotCountries.map((row) => `${row.code} ${row.count}`).join(", ")} events in the selected 15-minute file.`,
      when: world.selected?.window_iso || "",
      sources: ["GDELT ActionGeo_CountryCode"],
      unusual: "Country counts from the full export, not the 80-row seed slice",
      related: hotCountries.map((row) => row.code).join(" · "),
      confidence: "High for location coding; country codes follow GDELT ActionGeo.",
    });
  }
  if (finance.profiles[0]) {
    const filing = finance.profiles[0];
    const hits = world.events.filter((event) => overlap(filing.company, event.title).length);
    if (hits.length) {
      detections.push({
        kind: "Correlation",
        what: `${filing.company} filed ${filing.form} and appears in ${hits.length} GDELT event title(s) this window.`,
        when: filing.when || world.selected?.window_iso || "",
        sources: ["SEC EDGAR", "GDELT"],
        unusual: "Same entity in a filing and a world-event title",
        related: hits[0].title,
        confidence: "Low–medium — name overlap, not a confirmed LEI join.",
      });
    }
  }
  const wiki = knowledge.views[0];
  if (wiki) {
    const hits = world.events.filter((event) => overlap(wiki.title, `${event.title} ${event.country}`).length);
    detections.push({
      kind: hits.length ? "Correlation" : "Divergence",
      what: hits.length
        ? `Wikipedia attention (“${wiki.title}”, ${Number(wiki.metrics?.views || 0).toLocaleString("en-US")} views) overlaps GDELT: ${hits[0].title}`
        : `Wikipedia’s top article is “${wiki.title}” (${Number(wiki.metrics?.views || 0).toLocaleString("en-US")} views) with no matching GDELT title in this seed slice.`,
      when: wiki.timestamp || "",
      sources: ["Wikipedia pageviews", "GDELT"],
      unusual: hits.length ? "Attention and event titles co-occur" : "Public attention diverges from the GDELT seed slice",
      related: wiki.title,
      confidence: "Low — pageviews are yesterday’s totals; GDELT is a 15-minute event file.",
    });
  }
  const topic = (liveTopics && liveTopics[0]) || research.topics[0];
  if (topic) {
    const repo = tech.repos.find((row) => overlap(topic.label || topic.key_display_name || "", row.title).length);
    detections.push({
      kind: "Emerging",
      what: repo
        ? `Research topic “${topic.label || topic.key_display_name}” co-occurs with repo ${repo.title}.`
        : `Hottest research label in this pull: ${topic.label || topic.key_display_name}${topic.count != null ? ` (${topic.count})` : ""}.`,
      when: new Date().toISOString(),
      sources: liveTopics ? ["OpenAlex group-by"] : ["arXiv / OpenAlex / Crossref titles"],
      unusual: liveTopics ? "Live 90-day publication counts" : "Title frequency in the current seed, not a 90-day baseline",
      related: repo?.title || "",
      confidence: liveTopics ? "Medium — OpenAlex topic IDs, last 90 days." : "Low — window titles only.",
    });
  }
  if (health.trials[0] && research.papers[0]) {
    const shared = overlap(health.trials[0].title, research.papers[0].title);
    if (shared.length) {
      detections.push({
        kind: "Correlation",
        what: `Trial “${health.trials[0].title}” shares terms (${shared.slice(0, 3).join(", ")}) with paper “${research.papers[0].title}”.`,
        when: health.trials[0].timestamp || "",
        sources: ["ClinicalTrials.gov", "OpenAlex/arXiv"],
        unusual: "Shared terminology across trial and paper titles",
        related: shared.join(", "),
        confidence: "Low — lexical overlap only.",
      });
    }
  }
  if (space.count) {
    detections.push({
      kind: "Emerging",
      what: `Starlink GP catalog currently lists ${Number(space.count).toLocaleString("en-US")} objects${
        space.inclination ? `; inclination ${space.inclination.min.toFixed(1)}–${space.inclination.max.toFixed(1)}°` : ""
      }.`,
      when: space.newest[0]?.epoch || "",
      sources: ["CelesTrak GP"],
      unusual: "Catalog size is a stock, not a 15-minute flow",
      related: space.newest[0]?.OBJECT_NAME || space.newest[0]?.name || "",
      confidence: space.sample?.length ? "High — live GP JSON." : "Medium — seed snapshot count only.",
    });
  }
  return detections.slice(0, 10);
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
    liveTopics: liveTopics.slice(0, 10),
    starlink: Array.isArray(starlink) ? starlink : [],
    github: github?.items || [],
    fetchedAt: new Date().toISOString(),
  };
}

export function buildObservatory(signals, windowIndex, selectedWindow, live) {
  const world = worldIntel(signals, windowIndex, selectedWindow);
  const research = researchIntel(signals);
  const finance = financeIntel(signals);
  const knowledge = knowledgeIntel(signals);
  const tech = techIntel(signals);
  if (live?.github?.length) {
    tech.repos = live.github.map((repo) => ({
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
  const detections = detectIntelligence({
    world,
    research,
    finance,
    knowledge,
    tech,
    health,
    space,
    liveTopics: live?.liveTopics,
  });
  return { world, research, finance, knowledge, tech, health, space, detections, liveTopics: live?.liveTopics || [] };
}
