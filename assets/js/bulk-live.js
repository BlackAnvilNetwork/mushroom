/** Live, context-aware slices from bulk corpora — not vanity record counts. */

import { clip, stripHtml } from "./util.js";

const MAILTO = "mushroom@blackanvil.network";
const STOP = new Set(
  "a an the and or of to for in on at by from with without into over under this that these those is are was were be been being it its as than then so if but not no yes about into across after before during while through against between among via per vs versus new latest update updates alert alerts watch now tell human window minute minutes source sources data feed feeds market markets world earth".split(
    " ",
  ),
);

function words(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9+.\- ]+/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}

function uniq(list, max = 8) {
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const key = String(item || "")
      .toLowerCase()
      .trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/** Parse USGS/EMSC-style titles into place tokens. */
function quakePlaces(title) {
  const text = String(title || "");
  const out = [];
  // "M 7.4 - 295 km ESE of Attu Station, Alaska"
  const ofMatch = text.match(/\b(?:km\s+)?(?:[NSEW]{1,3}\s+)?(?:of|near)\s+([^,]+?)(?:,\s*([A-Za-z .'-]+))?/i);
  if (ofMatch) {
    const local = ofMatch[1].replace(/\b\d+\s*km\b/gi, "").replace(/\b[NSEW]{1,3}\b/g, "").trim();
    if (local && local.length > 2 && !/^(of|near|ese|sse|nne)$/i.test(local)) out.push(local);
    if (ofMatch[2]) out.push(ofMatch[2].trim());
  }
  // "… Attu Station, Alaska" fallback
  const comma = text.match(/([A-Z][A-Za-z .'-]{2,40}),\s*([A-Z][A-Za-z .'-]{2,40})\s*$/);
  if (comma) {
    out.push(comma[1].trim(), comma[2].trim());
  }
  return out.filter((p) => !/^m\s*\d/i.test(p) && !/\bof\b/i.test(p) && p.length > 2);
}

const CRYPTO_NAME = /^(btc|eth|sol|xmr|bch|hbar|bitcoin|ethereum|solana|monero|bitcoin cash|hedera)$/i;

function preferQuery(places, topics, entities) {
  const place = places.find((p) => !/\d/.test(p) && !/\bof\b/i.test(p)) || places[0];
  const topic =
    topics.find((t) => ["earthquake", "winter storm", "vulnerability", "volcano"].includes(t)) || topics[0];
  // Keep crypto off the research query — it pollutes OpenAlex/Crossref.
  const entity = entities.find((e) => !CRYPTO_NAME.test(e));
  return (
    uniq([place, topic, entity].filter(Boolean), 3).join(" ") ||
    uniq([...topics, ...entities.filter((e) => !CRYPTO_NAME.test(e))], 4).join(" ") ||
    "geopolitics markets climate"
  );
}

/** Pull actionable query context from the current 15-minute digest + live signals. */
export function extractBulkContext(digest, signals = []) {
  const briefing = digest?.briefing || {};
  const alerts = digest?.alerts || [];
  const places = [];
  const topics = [];
  const entities = [];

  for (const alert of alerts) {
    const title = alert.title || "";
    if (/earthquake|quake/i.test(alert.kind || "") || /\bM\s*\d/i.test(title)) {
      topics.push("earthquake");
      places.push(...quakePlaces(title));
    }
    if (/weather|storm|winter/i.test(alert.kind || "") || /winter storm|blizzard|flood/i.test(title)) {
      topics.push("winter storm");
    }
    if (/cyber|kev/i.test(alert.kind || "") || /CVE-|CISA/i.test(title)) {
      topics.push("vulnerability");
      const cve = title.match(/CVE-\d{4}-\d+/i);
      if (cve) entities.push(cve[0].toUpperCase());
    }
    if (/volcano|disaster|space_weather|world_event/i.test(alert.kind || "")) {
      topics.push(String(alert.kind).replace(/_/g, " "));
    }
  }

  for (const line of [...(briefing.tell_a_human || []), ...(briefing.watch_now || [])]) {
    if (/\bM\s*\d/i.test(line) || /quake/i.test(line)) places.push(...quakePlaces(line));
    for (const w of words(line).slice(0, 6)) topics.push(w);
    const placeMatch = String(line).match(/\b(?:in|near|over)\s+([A-Z][A-Za-z .'-]{2,40})/);
    if (placeMatch) places.push(placeMatch[1].split(/[,.]/)[0].trim());
  }

  for (const coin of digest?.movers?.crypto || []) {
    if (coin.symbol) entities.push(coin.symbol);
    if (coin.name) entities.push(coin.name);
  }

  for (const signal of signals) {
    if (signal.sourceId === "gdelt_events_15m" && signal.geo?.country) places.push(signal.geo.country);
    if (signal.sourceId === "gdelt_events_15m" && signal.tags?.length) {
      for (const tag of signal.tags.slice(0, 2)) if (tag.length > 2) topics.push(tag);
    }
  }

  const placeList = uniq(places, 5);
  const topicList = uniq(topics, 8);
  const entityList = uniq(entities, 6);
  const query = preferQuery(placeList, topicList, entityList);

  return {
    query,
    places: placeList,
    topics: topicList,
    entities: entityList,
    window: briefing.gdelt_window || null,
    headline: digest?.headline || "",
    generated_at: digest?.generated_at || new Date().toISOString(),
  };
}

function hit({ title, url, why, meta = "", source = "" }) {
  return {
    title: clip(stripHtml(title), 160),
    url: url || "#",
    why: clip(stripHtml(why || meta), 180),
    meta: clip(stripHtml(meta), 120),
    source,
  };
}

function fromSignals(signals, sourceIds, limit = 6, { topic = "" } = {}) {
  const set = new Set(sourceIds);
  const topicRe = topic ? new RegExp(topic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;
  const rows = signals
    .filter((s) => set.has(s.sourceId))
    .sort((a, b) => {
      const aHit = topicRe && topicRe.test(`${a.title} ${a.summary || ""}`) ? 1 : 0;
      const bHit = topicRe && topicRe.test(`${b.title} ${b.summary || ""}`) ? 1 : 0;
      return bHit - aHit || Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0) || b.score - a.score;
    });
  const seen = new Set();
  const out = [];
  for (const s of rows) {
    const key = String(s.title || "")
      .toLowerCase()
      .slice(0, 80);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(
      hit({
        title: s.title,
        url: s.url,
        why: s.soundByte || s.summary,
        meta: `${s.source}${s.timestamp ? ` · ${s.timestamp.slice(0, 16).replace("T", " ")}Z` : ""}`,
        source: s.sourceId,
      }),
    );
    if (out.length >= limit) break;
  }
  return out;
}

async function getJson(url, { headers = {}, timeout = 14000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const response = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", ...headers },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getText(url, { timeout = 14000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const response = await fetch(url, { signal: ctrl.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Corpus desks that can answer "what matters from this archive right now?" */
export const BULK_DESKS = [
  {
    id: "gdelt",
    name: "GDELT 2.0 events",
    cadence: "every 15 min",
    archive: "~400M historical event rows",
    endpoint: "https://data.gdeltproject.org/gdeltv2/lastupdate.txt",
    sourceIds: ["gdelt_events_15m", "gdelt_lastupdate", "gdelt_masterfilelist"],
    act(ctx) {
      if (ctx.places[0]) return `Act on events involving ${ctx.places[0]} in this 15-minute window — tone, actors, and media volume.`;
      return "Act on the hottest conflict/cooperation events in the current GDELT export window.";
    },
    async live(ctx, signals) {
      const fromLive = fromSignals(signals, ["gdelt_events_15m"], 8);
      if (fromLive.length) return fromLive;
      try {
        const text = await getText("https://data.gdeltproject.org/gdeltv2/lastupdate.txt");
        return text
          .trim()
          .split("\n")
          .slice(0, 3)
          .map((line) => {
            const parts = line.trim().split(/\s+/);
            const url = parts[2] || parts[0];
            return hit({
              title: `New GDELT file ${String(url).split("/").pop()}`,
              url,
              why: ctx.window ? `Window ${ctx.window} — pull this zip for the current slice` : "Fresh 15-minute export ready to parse",
              meta: "lastupdate.txt",
              source: "gdelt_lastupdate",
            });
          });
      } catch (error) {
        return [hit({ title: "GDELT live list unavailable", why: error.message, url: "./data/windows/current.json" })];
      }
    },
  },
  {
    id: "openalex",
    name: "OpenAlex works",
    cadence: "daily index / live search",
    archive: "300M+ works",
    endpoint: "https://api.openalex.org/works",
    sourceIds: ["openalex_recent", "openalex_topics", "openalex_ai_concepts"],
    act(ctx) {
      return `Find peer-reviewed and preprint work on “${ctx.query}” — what evidence already exists for this window’s story.`;
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 4);
      try {
        const q = encodeURIComponent(ctx.query);
        const json = await getJson(
          `https://api.openalex.org/works?search=${q}&per-page=8&mailto=${MAILTO}`,
        );
        const rows = (json.results || []).map((work) =>
          hit({
            title: work.display_name || work.title || work.id,
            url: work.primary_location?.landing_page_url || work.doi || work.id,
            why: `OpenAlex hit for “${ctx.query}”${work.publication_year ? ` · ${work.publication_year}` : ""}`,
            meta: (work.authorships || [])
              .slice(0, 2)
              .map((a) => a.author?.display_name)
              .filter(Boolean)
              .join(", "),
            source: "openalex",
          }),
        );
        return rows.length ? rows : fallback;
      } catch {
        return fallback;
      }
    },
  },
  {
    id: "crossref",
    name: "Crossref works",
    cadence: "continuous",
    archive: "190M+ metadata records",
    endpoint: "https://api.crossref.org/works",
    sourceIds: ["crossref_recent", "crossref_journals"],
    act(ctx) {
      return `Cross-check DOIs and publisher metadata for “${ctx.query}” — what just registered.`;
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 4);
      try {
        const q = encodeURIComponent(ctx.query);
        const json = await getJson(
          `https://api.crossref.org/works?query=${q}&rows=8&sort=published&order=desc&mailto=${MAILTO}`,
        );
        const rows = (json.message?.items || []).map((work) =>
          hit({
            title: Array.isArray(work.title) ? work.title[0] : work.title || work.DOI,
            url: work.URL || (work.DOI ? `https://doi.org/${work.DOI}` : "#"),
            why: `Crossref match for “${ctx.query}” · ${work.type || "work"}`,
            meta: (work["container-title"] && work["container-title"][0]) || work.publisher || "",
            source: "crossref",
          }),
        );
        return rows.length ? rows : fallback;
      } catch {
        return fallback;
      }
    },
  },
  {
    id: "wikipedia",
    name: "English Wikipedia attention",
    cadence: "hourly pageviews",
    archive: "7.3M articles + hourly dumps",
    endpoint: "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/",
    sourceIds: ["wiki_top_pageviews", "wiki_featured", "wiki_current_events"],
    act() {
      return "See what the public is actually reading right now — attention spikes beat vanity article counts.";
    },
    async live(ctx, signals) {
      const fromLive = fromSignals(signals, this.sourceIds, 8);
      if (fromLive.length) return fromLive;
      try {
        const day = new Date(Date.now() - 36 * 3600 * 1000);
        const y = day.getUTCFullYear();
        const m = String(day.getUTCMonth() + 1).padStart(2, "0");
        const d = String(day.getUTCDate()).padStart(2, "0");
        const json = await getJson(
          `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${y}/${m}/${d}`,
        );
        return (json.items?.[0]?.articles || [])
          .filter((a) => a.article !== "Main_Page" && !a.article.startsWith("Special:"))
          .slice(0, 8)
          .map((a) =>
            hit({
              title: a.article.replace(/_/g, " "),
              url: `https://en.wikipedia.org/wiki/${encodeURIComponent(a.article)}`,
              why: `${Number(a.views).toLocaleString("en-US")} pageviews on ${y}-${m}-${d}`,
              meta: `rank ${a.rank}`,
              source: "wiki_top_pageviews",
            }),
          );
      } catch {
        return [];
      }
    },
  },
  {
    id: "github",
    name: "GitHub repositories",
    cadence: "continuous / hourly GH Archive",
    archive: "34M repos · GH Archive events",
    endpoint: "https://api.github.com/search/repositories",
    sourceIds: ["github_search_new", "github_events", "github_advisories", "github_trending_rss_oss"],
    act(ctx) {
      return `Fresh repos and advisories tied to “${ctx.topics[0] || ctx.query}”.`;
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 6, { topic: ctx.topics[0] || "" });
      try {
        const q = encodeURIComponent(`${ctx.topics[0] || ctx.query} stars:>5`);
        const json = await getJson(
          `https://api.github.com/search/repositories?q=${q}&sort=updated&order=desc&per_page=8`,
          { headers: { Accept: "application/vnd.github+json" } },
        );
        const rows = (json.items || []).map((repo) =>
          hit({
            title: repo.full_name,
            url: repo.html_url,
            why: `Updated ${String(repo.updated_at || "").slice(0, 10)} · ★ ${repo.stargazers_count}`,
            meta: clip(repo.description || "", 100),
            source: "github",
          }),
        );
        return rows.length ? rows : fallback;
      } catch {
        return fallback;
      }
    },
  },
  {
    id: "sec",
    name: "SEC EDGAR filings",
    cadence: "intraday filings · nightly facts",
    archive: "companyfacts + submissions bulk zips",
    endpoint: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent",
    sourceIds: [
      "sec_current_atom",
      "sec_current_8k_atom",
      "sec_current_form4_atom",
      "sec_current_10k_atom",
      "sec_current_s1_atom",
      "sec_submissions_apple",
    ],
    act() {
      return "Read today’s material filings (8-K, Form 4, S-1) — not the 1.4 GB companyfacts zip size.";
    },
    async live(_ctx, signals) {
      return fromSignals(signals, this.sourceIds, 8);
    },
  },
  {
    id: "gleif",
    name: "GLEIF legal entities",
    cadence: "daily golden copy",
    archive: "3.5M LEI records",
    endpoint: "https://api.gleif.org/api/v1/lei-records",
    sourceIds: ["gleif_lei"],
    act(_ctx) {
      return "Resolve issuer LEIs for companies filing in this window — identity before you trade or cite.";
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 4);
      const fromSec = signals
        .filter((s) => String(s.sourceId || "").startsWith("sec_"))
        .map((s) => String(s.title || "").match(/([A-Z][A-Za-z0-9 .,&'-]{3,40})\s*\(/)?.[1]?.trim())
        .filter(Boolean);
      const term =
        fromSec[0] ||
        ctx.entities.find((e) => e.length > 3 && !CRYPTO_NAME.test(e) && !/^[A-Z0-9]{2,5}$/.test(e)) ||
        "Holdings";
      try {
        const json = await getJson(
          `https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=${encodeURIComponent(term)}&page[size]=8`,
        );
        const rows = (json.data || []).map((row) => {
          const attrs = row.attributes || {};
          const entity = attrs.entity || {};
          return hit({
            title: entity.legalName?.name || attrs.lei || row.id,
            url: `https://search.gleif.org/#/record/${attrs.lei || row.id}`,
            why: `LEI ${attrs.lei || row.id} · ${entity.jurisdiction || entity.status || "entity"}`,
            meta: entity.legalAddress?.country || "",
            source: "gleif",
          });
        });
        return rows.length ? rows : fallback;
      } catch {
        return fallback;
      }
    },
  },
  {
    id: "arxiv",
    name: "arXiv preprints",
    cadence: "daily",
    archive: "millions across categories",
    endpoint: "https://export.arxiv.org/api/query",
    sourceIds: [
      "news_arxiv_cs_lg",
      "news_arxiv_cs_cl",
      "news_arxiv_cs_cv",
      "arxiv_cs_ai",
      "arxiv_cs_lg",
      "arxiv_rss_ai",
    ],
    act(ctx) {
      return `Newest preprints on “${ctx.topics[0] || ctx.query}” — browser uses RSS/seed (arXiv API is CORS-blocked).`;
    },
    async live(ctx, signals) {
      // export.arxiv.org has no CORS — prefer topic-ranked seed/RSS signals.
      return fromSignals(signals, this.sourceIds, 8, { topic: ctx.topics[0] || ctx.query });
    },
  },
  {
    id: "clinicaltrials",
    name: "ClinicalTrials.gov",
    cadence: "daily",
    archive: "0.6M studies",
    endpoint: "https://clinicaltrials.gov/api/v2/studies",
    sourceIds: ["clinicaltrials"],
    act(ctx) {
      return `Trials last updated around “${ctx.query}” — regulatory and biotech movers.`;
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 4, { topic: ctx.topics[0] || "" });
      try {
        const q = encodeURIComponent(ctx.topics[0] || ctx.query);
        const json = await getJson(
          `https://clinicaltrials.gov/api/v2/studies?query.term=${q}&sort=LastUpdatePostDate:desc&pageSize=8`,
        );
        const rows = (json.studies || []).map((s) => {
          const p = s.protocolSection || {};
          const id = p.identificationModule || {};
          const status = p.statusModule || {};
          return hit({
            title: id.briefTitle || id.nctId,
            url: `https://clinicaltrials.gov/study/${id.nctId}`,
            why: `${status.overallStatus || "status n/a"} · updated ${status.lastUpdatePostDateStruct?.date || "n/a"}`,
            meta: id.nctId,
            source: "clinicaltrials",
          });
        });
        return rows.length ? rows : fallback;
      } catch {
        return fallback;
      }
    },
  },
  {
    id: "celestrak",
    name: "CelesTrak / Starlink",
    cadence: "~2 h GP snapshots",
    archive: "orbital element catalogs",
    endpoint: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
    sourceIds: ["celestrak_starlink", "celestrak_stations", "celestrak_active"],
    act() {
      return "Fleet size and new objects — space infrastructure that can move comms/sensing stories.";
    },
    async live(_ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 6);
      try {
        const json = await getJson(
          "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
        );
        const rows = Array.isArray(json) ? json : [];
        const newest = [...rows]
          .sort((a, b) => String(b.EPOCH || "").localeCompare(String(a.EPOCH || "")))
          .slice(0, 6)
          .map((obj) =>
            hit({
              title: obj.OBJECT_NAME || obj.NORAD_CAT_ID,
              url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
              why: `Epoch ${obj.EPOCH || "n/a"} · NORAD ${obj.NORAD_CAT_ID}`,
              meta: `${rows.length.toLocaleString("en-US")} Starlink objects in this pull`,
              source: "celestrak_starlink",
            }),
          );
        if (newest.length) {
          newest.unshift(
            hit({
              title: `${rows.length.toLocaleString("en-US")} Starlink objects live`,
              url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
              why: "Current GP catalog size — use this, not a static million-row claim",
              meta: "celestrak starlink group",
              source: "celestrak_starlink",
            }),
          );
        }
        return newest.length ? newest.slice(0, 7) : fallback;
      } catch {
        return fallback;
      }
    },
  },
  {
    id: "macro",
    name: "Treasury / ECB / World Bank",
    cadence: "daily / periodic",
    archive: "authoritative macro series (small, high signal)",
    endpoint: "https://api.fiscaldata.treasury.gov/services/api/v1/",
    sourceIds: [
      "treasury_debt_to_penny",
      "treasury_avg_rates",
      "treasury_debt_outstanding",
      "ecb_data_api",
      "worldbank_gdp",
      "worldbank_gdp_usa",
    ],
    act() {
      return "Debt, yields, FX, GDP — the numbers that reprice the tape this window.";
    },
    async live(_ctx, signals) {
      return fromSignals(signals, this.sourceIds, 8);
    },
  },
];

export async function loadBulkDesk(desk, ctx, signals) {
  try {
    const hits = await desk.live(ctx, signals);
    return {
      id: desk.id,
      name: desk.name,
      cadence: desk.cadence,
      archive: desk.archive,
      endpoint: desk.endpoint,
      action: desk.act(ctx),
      query: ctx.query,
      hits: hits || [],
      error: null,
    };
  } catch (error) {
    return {
      id: desk.id,
      name: desk.name,
      cadence: desk.cadence,
      archive: desk.archive,
      endpoint: desk.endpoint,
      action: desk.act(ctx),
      query: ctx.query,
      hits: fromSignals(signals, desk.sourceIds || [], 6),
      error: error.message || String(error),
    };
  }
}

export async function loadAllBulkDesks(digest, signals) {
  const ctx = extractBulkContext(digest, signals);
  const desks = await Promise.all(BULK_DESKS.map((desk) => loadBulkDesk(desk, ctx, signals)));
  return { ctx, desks, fetchedAt: new Date().toISOString() };
}
