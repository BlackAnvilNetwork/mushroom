/** Live, context-aware slices from bulk corpora — clean queries, deduplicated hits, formatted macro/arXiv, and interactive pills. */

import { clip, stripHtml } from "./util.js";
import { ensureUpgradeStylesheet, initAgentsPanelEnhancer, setAgentLiveDigest } from "./agents-panel.js";

const MAILTO = "mushroom@blackanvil.network";

const STOP_AND_VERBS = new Set(
  (
    "a an the and or of to for in on at by from with without into over under this that these those is are was were be been being it its as than then so if but not no yes about across after before during while through against between among via per vs versus " +
    "new latest update updates alert alerts watch now tell human window minute minutes source sources data feed feeds market markets world earth " +
    "overrides override becomes become became says said report reports reported move moves moved show shows shown rise rises rose fall falls fell " +
    "fought fight fights fighting criticize criticized criticizes warn warns warned call calls called claim claims claimed plan plans planned " +
    "get gets got make makes made take takes took give gives gave keep keeps kept find finds found use uses used win wins won lose loses lost " +
    "hit hits cut cuts add adds added set sets face faces facing push pushes pull pulls bring brings lead leads leave leaves hold holds turn turns " +
    "start starts stop stops open opens close closes drop drops jump jumps surge surges slide slides slip slips gain gains rally rallies fear fears " +
    "seek seeks urge urges back backs block blocks ban bans sue sues probe probes file files sign signs vote votes pass passes fail fails spark sparks " +
    "trigger triggers raise raises lower lowers expand expands shrink shrinks top largest biggest recent breaking today yesterday tomorrow week month year " +
    "total liquid breadth regime risk off on story repeated maps map event events media university people public city state country region " +
    "mushroom here there what when where why how who which whose more most less least very just also still only even some many much every each other another"
  ).split(/\s+/),
);

const CRYPTO_NAME =
  /^(btc|eth|sol|xmr|bch|hbar|sky|xrp|ada|doge|avax|dot|link|ltc|uni|matic|pol|sui|apt|arb|op|near|ton|trx|shib|pepe|usdt|usdc|dai|bnb|bitcoin|ethereum|solana|monero|bitcoin cash|hedera|tether|ripple|cardano|dogecoin|polkadot|chainlink|litecoin|uniswap|polygon|arbitrum|optimism|toncoin|tron)$/i;

const KNOWN_ACRONYMS = new Set(["NATO", "OPEC", "CISA", "ECB", "IMF", "SEC", "FDA", "NASA", "NOAA", "USGS", "WHO"]);

const CURATED_TOPICS = [
  [/earthquake|quake|seismic/i, "earthquake"],
  [/tsunami/i, "tsunami"],
  [/winter storm|blizzard|ice storm/i, "winter storm"],
  [/hurricane|typhoon|cyclone|flood/i, "flooding"],
  [/volcano|eruption/i, "volcano"],
  [/cve-\d{4}-\d+|cisa|kev|vulnerability|ransomware|zero-day/i, "vulnerability"],
  [/semiconductor|semis|chipmaker|foundry|tsmc|nvidia/i, "semiconductors"],
  [/tariff|trade war|trade\s*\/\s*semis|export control/i, "trade"],
  [/inflation|cpi|hicp|rate cut|central bank/i, "inflation"],
  [/treasury|yield|bond|public debt|fiscal/i, "Treasury"],
  [/sanction|ceasefire|treaty|diplomacy/i, "geopolitics"],
  [/space weather|geomagnetic|solar flare|starlink|orbital/i, "space"],
  [/clinical trial|biotech|fda|pharma/i, "biotech"],
  [/wildfire|drought|climate|emissions/i, "climate"],
];

const GDELT_NOISE_URL =
  /(\/(?:tv|entertainment|celebrity|showbiz|lifestyle|recipe|recipes|food|horoscope|astrology|sports?|nfl|nba|mlb|nhl|premier-league|soccer|football|gaming|esports|fashion|beauty|shopping|coupons?)\/|masterchef|strictly-come-dancing|bake-off|love-island|bachelor|kardashian|radiotimes\.com|tmz\.com|people\.com|eonline\.com|usmagazine\.com|pagesix\.com|ign\.com|kotaku\.com|espn\.com)/i;

const WIKI_BLOCKED_TITLE =
  /^(main[_ ]page|special:|wikipedia:|portal:|file:|help:|category:|template:|talk:|user:|draft:|module:|mediawiki:|\.?xxx$|-+$)/i;

let _lastBulkState = {
  digest: null,
  signals: [],
  ctx: null,
  desks: [],
  fetchedAt: null,
  activePill: null,
};

function uniq(list, max = 8) {
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const cleaned = String(item || "")
      .replace(/\s+/g, " ")
      .trim();
    const key = cleaned.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
}

function isCleanToken(token) {
  const s = String(token || "").trim();
  if (!s || s.length < 3 || s.length > 42) return false;
  if (/^\d+(\.\d+)?%?$/.test(s)) return false;
  if (CRYPTO_NAME.test(s)) return false;
  // Drop random 2-5 char ALL-CAPS ticker noise (e.g. SKY, USD, EUR, GDP) unless known org acronym
  if (/^[A-Z0-9]{2,5}$/.test(s) && !KNOWN_ACRONYMS.has(s)) return false;
  const wordsArr = s.toLowerCase().split(/\s+/);
  if (wordsArr.every((w) => STOP_AND_VERBS.has(w))) return false;
  // Reject phrases that start or end with a stopword/verb (prevents "Overrides Trump Epstein Becomes")
  if (STOP_AND_VERBS.has(wordsArr[0]) || STOP_AND_VERBS.has(wordsArr[wordsArr.length - 1])) return false;
  return true;
}

/** Parse USGS/EMSC-style titles into clean place names. */
function quakePlaces(title) {
  const text = String(title || "");
  const out = [];
  const ofMatch = text.match(/\b(?:km\s+)?(?:[NSEW]{1,3}\s+)?(?:of|near)\s+([^,]+?)(?:,\s*([A-Za-z .'-]+))?/i);
  if (ofMatch) {
    if (ofMatch[2]) out.push(ofMatch[2].trim());
    const local = ofMatch[1]
      .replace(/\b\d+\s*km\b/gi, "")
      .replace(/\b[NSEW]{1,3}\b/g, "")
      .trim();
    if (local && local.length > 2 && !/^(of|near|ese|sse|nne|wnw|nnw|ssw)$/i.test(local)) out.push(local);
  }
  const comma = text.match(/([A-Z][A-Za-z .'-]{2,36}),\s*([A-Z][A-Za-z .'-]{2,36})\s*$/);
  if (comma) {
    out.push(comma[2].trim(), comma[1].trim());
  }
  return out
    .map((p) => p.replace(/[.;:!?]+$/, "").trim())
    .filter((p) => !/^m\s*\d/i.test(p) && !/\bof\b/i.test(p) && isCleanToken(p));
}

function storyQueriesFromDigest(digest, signals) {
  const clusters = digest?.analysis?.clusters || [];
  const queries = [];
  for (const cluster of clusters) {
    const label = String(cluster?.label || "");
    if (!label || /[?]/.test(label) || /\b(best|bundles|how to|here's)\b/i.test(label)) continue;
    const skip = new Set(["commerce", "congress", "files", "bill", "house", "senate", "chief", "stock", "states"]);
    const names = extractCleanEntities(label).filter((name) => !name.split(/\s+/).every((word) => skip.has(word.toLowerCase())));
    const phrase = uniq(names, 3).join(" ");
    if (phrase && isCleanToken(phrase.split(" ")[0])) queries.push(phrase);
  }
  if (!queries.length) {
    const titles = (signals || [])
      .filter((signal) => /rss|news/i.test(signal.sourceId || "") && signal.title)
      .slice(0, 40)
      .map((signal) => uniq(extractCleanEntities(signal.title), 3).join(" "))
      .filter(Boolean);
    queries.push(...titles.slice(0, 2));
  }
  return uniq(queries, 4);
}

function titleMatchesQuery(title, query) {
  const terms = String(query || "")
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length >= 4 && !STOP_AND_VERBS.has(term));
  if (!terms.length) return true;
  const hay = String(title || "").toLowerCase();
  const hits = terms.filter((term) => hay.includes(term)).length;
  if (terms.length === 1) return hits === 1;
  return hits >= 2;
}

function extractCleanEntities(text) {
  const out = [];
  const raw = String(text || "");
  const matches = raw.match(/\b[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?\b/g) || [];
  for (const m of matches) {
    if (isCleanToken(m)) out.push(m);
  }
  return out;
}

function preferQuery(places, topics, entities) {
  const place = places.find((p) => !/\d/.test(p) && !/\bof\b/i.test(p) && isCleanToken(p));
  const topic =
    topics.find((t) => ["earthquake", "tsunami", "winter storm", "vulnerability", "volcano", "semiconductors"].includes(t)) ||
    topics.find(isCleanToken);
  const entity = entities.find((e) => isCleanToken(e) && !CRYPTO_NAME.test(e));

  if (place && topic && ["earthquake", "tsunami", "volcano", "winter storm", "flooding"].includes(topic)) {
    return place + " " + topic;
  }
  return (
    uniq([place, topic, entity].filter(Boolean), 2).join(" ") ||
    uniq([...topics, ...entities].filter(isCleanToken), 2).join(" ") ||
    "geopolitics macro climate"
  );
}

/** Pull clean, actionable query context & clickable query pills from the 15-minute digest + live signals. */
export function extractBulkContext(digest, signals = []) {
  setAgentLiveDigest(digest);
  const briefing = digest?.briefing || {};
  const alerts = digest?.alerts || [];
  const places = [];
  const topics = [];
  const entities = [];

  for (const alert of alerts) {
    const title = alert.title || "";
    const combined = (alert.kind || "") + " " + title;
    if (/earthquake|quake/i.test(combined) || /\bM\s*\d/i.test(title)) {
      topics.push("earthquake");
      places.push(...quakePlaces(title));
    }
    for (const [re, label] of CURATED_TOPICS) {
      if (re.test(combined)) topics.push(label);
    }
    const cve = title.match(/CVE-\d{4}-\d+/i);
    if (cve) entities.push(cve[0].toUpperCase());
  }

  const briefingLines = [
    digest?.headline || "",
    ...(briefing.tell_a_human || []),
    ...(briefing.watch_now || []),
  ];
  for (const line of briefingLines) {
    if (/\bM\s*\d/i.test(line) || /quake/i.test(line)) places.push(...quakePlaces(line));
    for (const [re, label] of CURATED_TOPICS) {
      if (re.test(line)) topics.push(label);
    }
    for (const ent of extractCleanEntities(line)) {
      if (!places.some((p) => p.toLowerCase() === ent.toLowerCase())) {
        entities.push(ent);
      }
    }
  }

  for (const signal of signals) {
    if (signal.sourceId === "gdelt_events_15m") {
      if (GDELT_NOISE_URL.test(signal.url || "")) continue;
      if (signal.geo?.country && isCleanToken(signal.geo.country)) places.push(signal.geo.country);
      const actors = String(signal.title || "").match(/\b([A-Z]{4,})\b/g) || [];
      for (const actor of actors) {
        const titled = actor.charAt(0) + actor.slice(1).toLowerCase();
        if (isCleanToken(titled) && !/^(university|media|government|police|citizen|business|official)$/i.test(titled)) {
          entities.push(titled);
        }
      }
    }
  }

  const placeList = uniq(places.filter(isCleanToken), 5);
  const topicList = uniq(topics.filter(isCleanToken), 6);
  const entityList = uniq(
    entities.filter((e) => isCleanToken(e) && !placeList.some((p) => p.toLowerCase() === e.toLowerCase())),
    6,
  );

  const storyQueries = storyQueriesFromDigest(digest, signals);
  const query = storyQueries[0] || preferQuery(placeList, topicList, entityList);

  const pills = uniq(
    [
      ...storyQueries,
      query,
      ...placeList.slice(0, 2).map((place) => place + " earthquake"),
      ...entityList.slice(0, 2),
    ].filter(Boolean),
    8,
  );

  return {
    query,
    defaultQuery: query,
    pills,
    places: placeList,
    topics: topicList,
    entities: entityList,
    window: briefing.gdelt_window || null,
    headline: digest?.headline || "",
    generated_at: digest?.generated_at || new Date().toISOString(),
  };
}

function hit({ title, url, why, meta = "", source = "", badge = "" }) {
  return {
    title: clip(stripHtml(title), 160),
    url: url || "#",
    why: clip(stripHtml(why || meta), 200),
    meta: clip(stripHtml(meta), 140),
    source,
    badge: badge ? clip(stripHtml(badge), 36) : "",
  };
}

function normalizeTitleKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 72);
}

function canonicalUrlKey(url) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "").toLowerCase() + u.pathname.replace(/\/+$/, "").toLowerCase();
  } catch {
    return String(url || "").toLowerCase().trim();
  }
}

function urlHostAndSlug(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const parts = u.pathname
      .split("/")
      .map((p) => p.replace(/\.(html?|php|aspx?)$/i, "").trim())
      .filter((p) => p.length > 4 && !/^\d+$/.test(p) && !/^article_[0-9a-f-]+$/i.test(p) && !/^[0-9a-f-]{16,}$/i.test(p));
    const rawSlug = parts[parts.length - 1] || "";
    const slug = decodeURIComponent(rawSlug)
      .replace(/\.(html?|php|aspx?)$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const fullSlug = slug.length >= 10 ? slug : "";
    return { host, slug: fullSlug ? clip(fullSlug, 110) : "", fullSlug };
  } catch {
    return { host: "", slug: "", fullSlug: "" };
  }
}

function humanizeArticleSlug(slug) {
  const text = String(slug || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

function fmtUsdCompact(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const abs = Math.abs(num);
  const sign = num < 0 ? "-" : "";
  if (abs >= 1e12) return sign + "$" + (abs / 1e12).toFixed(2) + "T";
  if (abs >= 1e9) return sign + "$" + (abs / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return sign + "$" + (abs / 1e6).toFixed(2) + "M";
  return sign + "$" + abs.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function fmtViewsCompact(views) {
  const n = Number(views);
  if (!Number.isFinite(n)) return "";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M views (" + n.toLocaleString("en-US") + ")";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K views (" + n.toLocaleString("en-US") + ")";
  return n.toLocaleString("en-US") + " views";
}

function fmtUtcTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function fromSignals(signals, sourceIds, limit = 6, { topic = "", filterFn = null } = {}) {
  const set = new Set(sourceIds);
  const topicTokens = String(topic || "")
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  const scoreTopic = (s) => {
    if (!topicTokens.length) return 0;
    const hay = ((s.title || "") + " " + (s.summary || "") + " " + (s.soundByte || "") + " " + (s.tags || []).join(" ")).toLowerCase();
    let score = 0;
    for (const t of topicTokens) if (hay.includes(t)) score += 1;
    return score;
  };
  const rows = signals
    .filter((s) => set.has(s.sourceId) && (!filterFn || filterFn(s)) && (!topicTokens.length || scoreTopic(s) > 0))
    .sort((a, b) => {
      return scoreTopic(b) - scoreTopic(a) || Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0) || (b.score || 0) - (a.score || 0);
    });
  const seen = new Set();
  const out = [];
  for (const s of rows) {
    const key = normalizeTitleKey(s.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(
      hit({
        title: s.title,
        url: s.url,
        why: s.soundByte || s.summary,
        meta: s.source + (s.timestamp ? " · " + fmtUtcTime(s.timestamp) : ""),
        source: s.sourceId,
      }),
    );
    if (out.length >= limit) break;
  }
  return out;
}

async function getJson(url, { headers = {}, timeout = 12000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const response = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", ...headers },
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getText(url, { timeout = 12000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const response = await fetch(url, { signal: ctrl.signal });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

const ARXIV_SNAPSHOTS = [
  "news_arxiv_cs_lg",
  "news_arxiv_cs_cl",
  "news_arxiv_cs_cv",
  "arxiv_cs_ai",
  "arxiv_cs_lg",
  "arxiv_rss_ai",
  "arxiv_rss_physics",
  "arxiv_api_cs_cl",
];

let arxivCache = null;

async function loadArxivSnapshotSignals() {
  if (arxivCache) return arxivCache;
  const packs = await Promise.all(ARXIV_SNAPSHOTS.map((id) => getJson("./data/snapshots/" + id + ".json").catch(() => null)));
  const rows = [];
  let updated = "";
  for (const pack of packs) {
    if (!pack) continue;
    if (pack.generated_at && pack.generated_at > updated) updated = pack.generated_at;
    for (const signal of pack.signals || []) rows.push(signal);
  }
  arxivCache = { rows, updated };
  return arxivCache;
}

/** Clean & format arXiv RSS/seed hits with clear arXiv ID badge and stripped RSS boilerplate. */
function formatArxivHits(signals, sourceIds, topic, limit = 7) {
  const set = new Set(sourceIds);
  const ranked = signals
    .filter((s) => !sourceIds.length || set.has(s.sourceId) || String(s.sourceId || "").includes("arxiv"))
    .map((s) => {
      const hay = (s.title || "") + " " + (s.summary || "") + " " + (s.soundByte || "");
      const rel = titleMatchesQuery(hay, topic) ? 1 : 0;
      return { s, rel };
    })
    .sort((a, b) => b.rel - a.rel || Date.parse(b.s.timestamp || 0) - Date.parse(a.s.timestamp || 0));

  const matched = ranked.filter((row) => row.rel > 0);
  const chosen = matched.length ? matched : ranked;
  const badge = matched.length ? "Snapshot match" : "Latest snapshot";

  const seen = new Set();
  const out = [];
  for (const { s } of chosen) {
    const rawBody = stripHtml(s.summary || s.soundByte || "");
    const idMatch = rawBody.match(/arXiv:(\d{4}\.\d{4,5}(?:v\d+)?)/i) || String(s.url || "").match(/\/abs\/(\d{4}\.\d{4,5}(?:v\d+)?)/i);
    const arxivId = idMatch ? "arXiv:" + idMatch[1] : "";
    const dedupKey = arxivId || normalizeTitleKey(s.title);
    if (!dedupKey || seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const cleanAbstract = rawBody
      .replace(/^arXiv:\S+\s*/i, "")
      .replace(/^Announce Type:\s*\S+\s*/i, "")
      .replace(/^Abstract:\s*/i, "")
      .trim();

    const catMatch = String(s.sourceId || "").match(/(cs_[a-z]+|physics|ai|lg|cl|cv)$/i);
    const catLabel = catMatch ? catMatch[1].replace("_", ".") : "preprint";
    const dateStr = s.timestamp ? String(s.timestamp).slice(0, 10) : "snapshot";
    const url =
      s.url && /^https?:\/\//.test(s.url)
        ? s.url
        : arxivId
          ? "https://arxiv.org/abs/" + arxivId.replace(/^arXiv:/i, "")
          : "https://arxiv.org/";

    out.push(
      hit({
        title: s.title,
        url,
        why: cleanAbstract || "Recent arXiv preprint in RSS snapshot.",
        meta: (arxivId ? arxivId + " · " : "") + catLabel + " · " + dateStr + " · RSS snapshot",
        source: s.sourceId,
        badge: matched.length ? badge : arxivId || badge,
      }),
    );
    if (out.length >= limit) break;
  }
  return { hits: out, matched: matched.length > 0 };
}

/** Deduplicate GDELT rows and keep only events whose title or source article matches the topic. */
function formatGdeltHits(signals, ctx, limit = 7) {
  const candidates = signals.filter((s) => s.sourceId === "gdelt_events_15m" && !GDELT_NOISE_URL.test(s.url || ""));
  const byUrl = new Map();

  for (const s of candidates) {
    const urlKey = canonicalUrlKey(s.url || s.title);
    if (!urlKey) continue;
    const articles = Number(s.metrics?.articles || s.metrics?.mentions || 1);
    const existing = byUrl.get(urlKey);
    if (existing) {
      existing.articles += articles;
      continue;
    }

    const { host, slug, fullSlug } = urlHostAndSlug(s.url || "");
    const titleHay = (s.title || "") + " " + (s.geo?.country || "");
    const articleHay = (fullSlug || slug || "").replace(/\s+/g, " ");
    const titleMatch = titleMatchesQuery(titleHay, ctx.query);
    const articleMatch = titleMatchesQuery(articleHay, ctx.query);
    if (!titleMatch && !articleMatch) continue;

    byUrl.set(urlKey, {
      s,
      articles,
      host,
      slug: fullSlug || slug,
      titleMatch,
      articleMatch,
    });
  }

  const sorted = [...byUrl.values()].sort(
    (a, b) =>
      Number(b.titleMatch) - Number(a.titleMatch) ||
      b.articles - a.articles ||
      Math.abs(Number(b.s.metrics?.goldstein || 0)) - Math.abs(Number(a.s.metrics?.goldstein || 0)),
  );

  return sorted.slice(0, limit).map(({ s, articles, host, slug, titleMatch }) => {
    const goldstein = s.metrics?.goldstein != null ? "Goldstein " + Number(s.metrics.goldstein).toFixed(1) : "";
    const vol = articles + (articles === 1 ? " article" : " articles");
    const articleTitle = humanizeArticleSlug(slug);
    const title = titleMatch || !articleTitle ? s.title : articleTitle;
    const matchNote = titleMatch
      ? "Event text matches “" + ctx.query + "”"
      : "Article matches “" + ctx.query + "” · GDELT event: " + s.title;
    const whyParts = [matchNote, host, goldstein, vol].filter(Boolean);
    return hit({
      title,
      url: s.url,
      why: whyParts.join(" · "),
      meta: "GDELT 15m" + (s.timestamp ? " · " + fmtUtcTime(s.timestamp) : ""),
      source: "gdelt_events_15m",
      badge: titleMatch ? "Topic match" : "Article match",
    });
  });
}

/** Build clean, real currency-formatted Treasury / ECB / World Bank rows (no broken placeholder rows). */
async function loadMacroHits(signals) {
  const out = [];
  const seen = new Set();

  try {
    const debtJson = await getJson(
      "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page[size]=2",
      { timeout: 9000 },
    );
    const latest = debtJson?.data?.[0];
    if (latest?.tot_pub_debt_out_amt) {
      const totalAmt = Number(latest.tot_pub_debt_out_amt);
      const publicAmt = Number(latest.debt_held_public_amt);
      const compactTotal = fmtUsdCompact(totalAmt);
      const compactPublic = fmtUsdCompact(publicAmt);
      seen.add("us-public-debt-penny");
      out.push(
        hit({
          title: "US Public Debt: " + compactTotal + " (" + latest.record_date + ")",
          url: "https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/debt-to-the-penny",
          why:
            "Total $" +
            Math.round(totalAmt).toLocaleString("en-US") +
            (compactPublic ? " · Held by public: " + compactPublic : ""),
          meta: "US Treasury Fiscal Data · as of " + latest.record_date,
          source: "treasury_debt_to_penny",
          badge: compactTotal || "USD",
        }),
      );
    }
  } catch {
    // Fallback to valid seed signal below
  }

  const validDebtSeed = signals.find(
    (s) => s.sourceId === "treasury_debt_to_penny" && (Number(s.metrics?.debt_usd) > 1e9 || /\$\d/.test(s.summary || s.soundByte || "")),
  );
  if (!seen.has("us-public-debt-penny") && validDebtSeed) {
    const amt = Number(validDebtSeed.metrics?.debt_usd);
    const compact = fmtUsdCompact(amt);
    const dateStr = validDebtSeed.timestamp ? String(validDebtSeed.timestamp).slice(0, 10) : "";
    seen.add("us-public-debt-penny");
    out.push(
      hit({
        title: compact ? "US Public Debt: " + compact + (dateStr ? " (" + dateStr + ")" : "") : validDebtSeed.title,
        url: validDebtSeed.url,
        why: validDebtSeed.summary || validDebtSeed.soundByte,
        meta: "US Treasury Debt to the Penny" + (dateStr ? " · as of " + dateStr : ""),
        source: "treasury_debt_to_penny",
        badge: compact || "USD",
      }),
    );
  }

  const rates = signals
    .filter((s) => s.sourceId === "treasury_avg_rates" && (s.metrics?.rate != null || /%/.test(s.summary || "")))
    .slice(0, 3);
  for (const s of rates) {
    const key = normalizeTitleKey(s.title);
    if (seen.has(key)) continue;
    seen.add(key);
    const rateNum = Number(s.metrics?.rate);
    const rateLabel = Number.isFinite(rateNum) ? rateNum.toFixed(3) + "%" : "";
    const dateStr = s.timestamp ? String(s.timestamp).slice(0, 10) : "";
    out.push(
      hit({
        title: rateLabel ? s.title + ": " + rateLabel : s.title,
        url: s.url,
        why: s.summary || s.soundByte,
        meta: "US Treasury avg rate" + (dateStr ? " · " + dateStr : ""),
        source: s.sourceId,
        badge: rateLabel || "Rate",
      }),
    );
  }

  const ecb = signals.filter((s) => s.sourceId === "ecb_data_api").slice(0, 2);
  for (const s of ecb) {
    const key = normalizeTitleKey(s.title);
    if (seen.has(key)) continue;
    seen.add(key);
    const rateStr = s.metrics?.rate != null ? (s.metrics.pair || "FX") + " " + s.metrics.rate : "";
    out.push(
      hit({
        title: rateStr ? "ECB " + rateStr : s.title,
        url: s.url,
        why: s.summary || s.soundByte,
        meta: "ECB reference rate" + (s.timestamp ? " · " + String(s.timestamp).slice(0, 10) : ""),
        source: s.sourceId,
        badge: s.metrics?.pair || "FX",
      }),
    );
  }

  const gdpRows = signals
    .filter((s) => (s.sourceId === "worldbank_gdp" || s.sourceId === "worldbank_gdp_usa") && (s.metrics?.gdp_usd || s.metrics?.value))
    .sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));
  const seenCountries = new Set();
  for (const s of gdpRows) {
    const countryName = String(s.title || "").split(/\s+GDP/i)[0].trim();
    const countryKey = countryName.toLowerCase();
    if (!countryKey || seenCountries.has(countryKey)) continue;
    seenCountries.add(countryKey);
    const val = Number(s.metrics?.gdp_usd || s.metrics?.value);
    const compact = fmtUsdCompact(val);
    const yr = s.timestamp ? String(s.timestamp).slice(0, 4) : "";
    out.push(
      hit({
        title: compact ? countryName + " GDP: " + compact + (yr ? " (" + yr + ")" : "") : s.title,
        url: s.url,
        why: s.summary || s.soundByte,
        meta: "World Bank nominal GDP" + (yr ? " · " + yr : ""),
        source: s.sourceId,
        badge: compact || "GDP",
      }),
    );
    if (out.length >= 7) break;
  }

  return out.slice(0, 7);
}

/** Corpus desks that can answer "what matters from this archive right now?" */
export const BULK_DESKS = [
  {
    id: "gdelt",
    name: "GDELT 2.0 events",
    cadence: "every 15 min",
    archive: "~400M historical events",
    mode: "Live + Seed",
    endpoint: "https://data.gdeltproject.org/gdeltv2/lastupdate.txt",
    sourceIds: ["gdelt_events_15m", "gdelt_lastupdate", "gdelt_masterfilelist"],
    act(ctx) {
      return "GDELT events in this 15-minute window that match “" + ctx.query + "”. Unrelated events stay hidden.";
    },
    async live(ctx, signals) {
      return formatGdeltHits(signals, ctx, 7);
    },
  },
  {
    id: "openalex",
    name: "OpenAlex works",
    cadence: "daily index / live search",
    archive: "300M+ scholarly works",
    mode: "Live API",
    endpoint: "https://api.openalex.org/works",
    sourceIds: ["openalex_recent", "openalex_topics", "openalex_ai_concepts"],
    act(ctx) {
      return "Relevance-ranked peer-reviewed work on “" + ctx.query + "” — deduplicated by DOI and title.";
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 5, { topic: ctx.query });
      try {
        const q = encodeURIComponent(ctx.query);
        const json = await getJson(
          "https://api.openalex.org/works?search=" + q + "&sort=relevance_score:desc&per-page=12&mailto=" + MAILTO,
        );
        const seen = new Set();
        const rows = [];
        for (const work of json.results || []) {
          const title = work.display_name || work.title || "";
          if (!title || title.length < 6) continue;
          const key = (work.doi || "").toLowerCase() || normalizeTitleKey(title);
          if (seen.has(key)) continue;
          seen.add(key);

          const authors = (work.authorships || []).map((a) => a.author?.display_name).filter(Boolean);
          const authorStr = authors.length > 2 ? authors.slice(0, 2).join(", ") + " et al." : authors.join(", ");
          const venue = work.primary_location?.source?.display_name || "";
          const cites = work.cited_by_count != null ? Number(work.cited_by_count).toLocaleString("en-US") + " citations" : "";
          const whyParts = [work.publication_year ? String(work.publication_year) : "", cites, venue].filter(Boolean);

          rows.push(
            hit({
              title,
              url: work.primary_location?.landing_page_url || work.doi || work.id,
              why: whyParts.join(" · ") || "OpenAlex relevance match for “" + ctx.query + "”",
              meta: authorStr || "OpenAlex",
              source: "openalex",
              badge: work.publication_year ? String(work.publication_year) : "Work",
            }),
          );
          if (rows.length >= 12) break;
        }
        const matched = rows.filter((row) => titleMatchesQuery(row.title, ctx.query)).slice(0, 7);
        return matched.length ? matched : fallback.filter((row) => titleMatchesQuery(row.title, ctx.query));
      } catch {
        return fallback.filter((row) => titleMatchesQuery(row.title, ctx.query));
      }
    },
  },
  {
    id: "crossref",
    name: "Crossref works",
    cadence: "continuous DOI registry",
    archive: "190M+ DOI records",
    mode: "Live API",
    endpoint: "https://api.crossref.org/works",
    sourceIds: ["crossref_recent", "crossref_journals"],
    act(ctx) {
      return "Relevance-ranked DOIs and publisher metadata for “" + ctx.query + "” — deduplicated across publishers.";
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 5, { topic: ctx.query });
      try {
        const q = encodeURIComponent(ctx.query);
        const json = await getJson(
          "https://api.crossref.org/works?query=" + q + "&rows=12&sort=relevance&order=desc&mailto=" + MAILTO,
        );
        const seen = new Set();
        const rows = [];
        for (const work of json.message?.items || []) {
          const title = Array.isArray(work.title) ? work.title[0] : work.title || "";
          if (!title || title.length < 6) continue;
          if (/^(component|peer-review|grant)$/i.test(work.type || "")) continue;
          const key = (work.DOI || "").toLowerCase() || normalizeTitleKey(title);
          if (seen.has(key)) continue;
          seen.add(key);

          const yr =
            work.published?.["date-parts"]?.[0]?.[0] ||
            work["published-print"]?.["date-parts"]?.[0]?.[0] ||
            work["published-online"]?.["date-parts"]?.[0]?.[0] ||
            "";
          const venue = (work["container-title"] && work["container-title"][0]) || work.publisher || "";
          const whyParts = [yr ? String(yr) : "", work.type ? work.type.replace(/-/g, " ") : "", venue].filter(Boolean);

          rows.push(
            hit({
              title,
              url: work.URL || (work.DOI ? "https://doi.org/" + work.DOI : "#"),
              why: whyParts.join(" · ") || "Crossref match for “" + ctx.query + "”",
              meta: work.DOI ? "DOI " + work.DOI : venue,
              source: "crossref",
              badge: yr ? String(yr) : "DOI",
            }),
          );
          if (rows.length >= 12) break;
        }
        const matched = rows.filter((row) => titleMatchesQuery(row.title, ctx.query)).slice(0, 7);
        return matched.length ? matched : fallback.filter((row) => titleMatchesQuery(row.title, ctx.query));
      } catch {
        return fallback.filter((row) => titleMatchesQuery(row.title, ctx.query));
      }
    },
  },
  {
    id: "wikipedia",
    name: "English Wikipedia attention",
    cadence: "hourly pageviews",
    archive: "7.3M articles",
    mode: "Live + Seed",
    endpoint: "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/",
    sourceIds: ["wiki_top_pageviews", "wiki_featured", "wiki_current_events"],
    act(ctx) {
      return "Topic search for “" + ctx.query + "”, shown separately from the global top-read baseline.";
    },
    async live(ctx, signals) {
      const topicHits = [];
      const attempts = [ctx.query, String(ctx.query || "").split(/\s+/).slice(0, 2).join(" ")].filter(Boolean);
      for (const attempt of [...new Set(attempts)]) {
        try {
          const json = await getJson(
            "https://en.wikipedia.org/w/api.php?action=opensearch&search=" + encodeURIComponent(attempt) + "&limit=5&namespace=0&format=json&origin=*",
          );
          const titles = json?.[1] || [];
          const urls = json?.[3] || [];
          titles.forEach((title, index) => {
            if (!titleMatchesQuery(title, ctx.query) && !titleMatchesQuery(title, attempt)) return;
            topicHits.push(
              hit({
                title,
                url: urls[index] || "https://en.wikipedia.org/wiki/" + encodeURIComponent(String(title).replace(/ /g, "_")),
                why: "Topic search · " + attempt,
                meta: "Topic search",
                source: "wiki_search",
                badge: "Topic search",
              }),
            );
          });
          if (topicHits.length) break;
        } catch {
          /* try the shorter phrase, then the baseline */
        }
      }
      const fromLive = signals
        .filter((s) => this.sourceIds.includes(s.sourceId) && !WIKI_BLOCKED_TITLE.test(String(s.title || "").trim()))
        .sort((a, b) => Number(b.metrics?.views || 0) - Number(a.metrics?.views || 0));

      const seen = new Set();
      const cleaned = [];
      for (const s of fromLive) {
        const title = String(s.title || "").replace(/_/g, " ").trim();
        const key = normalizeTitleKey(title);
        if (!key || seen.has(key) || WIKI_BLOCKED_TITLE.test(title)) continue;
        seen.add(key);
        const viewsText = s.metrics?.views ? fmtViewsCompact(s.metrics.views) : s.soundByte || s.summary;
        const dateStr = s.timestamp ? String(s.timestamp).slice(0, 10) : "";
        cleaned.push(
          hit({
            title,
            url: s.url,
            why: viewsText + (dateStr ? " · " + dateStr : ""),
            meta: s.metrics?.rank ? "rank #" + s.metrics.rank + " · global top-read baseline" : "Global top-read · " + s.source,
            source: s.sourceId,
            badge: "Global top-read",
          }),
        );
        if (cleaned.length >= 7) break;
      }
      const merged = [];
      const seenMerged = new Set();
      for (const row of [...topicHits, ...cleaned]) {
        const key = normalizeTitleKey(row.title);
        if (!key || seenMerged.has(key)) continue;
        seenMerged.add(key);
        merged.push(row);
        if (merged.length >= 7) break;
      }
      if (merged.length) return merged;

      try {
        const day = new Date(Date.now() - 36 * 3600 * 1000);
        const y = day.getUTCFullYear();
        const m = String(day.getUTCMonth() + 1).padStart(2, "0");
        const d = String(day.getUTCDate()).padStart(2, "0");
        const json = await getJson(
          "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/" + y + "/" + m + "/" + d,
        );
        return (json.items?.[0]?.articles || [])
          .filter((a) => !WIKI_BLOCKED_TITLE.test(a.article || ""))
          .slice(0, 7)
          .map((a) =>
            hit({
              title: a.article.replace(/_/g, " "),
              url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(a.article),
              why: fmtViewsCompact(a.views) + " on " + y + "-" + m + "-" + d,
              meta: "rank #" + a.rank + " · global top-read baseline",
              source: "wiki_top_pageviews",
              badge: "Global top-read",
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
    cadence: "continuous / GH Archive",
    archive: "34M+ public repos",
    mode: "Live API",
    endpoint: "https://api.github.com/search/repositories",
    sourceIds: ["github_search_new", "github_events", "github_advisories", "github_trending_rss_oss"],
    act(ctx) {
      return "Recently updated repositories and advisories matching “" + ctx.query + "”.";
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 6, { topic: ctx.query });
      try {
        const q = encodeURIComponent(ctx.query + " stars:>5");
        const json = await getJson(
          "https://api.github.com/search/repositories?q=" + q + "&sort=updated&order=desc&per_page=7",
          { headers: { Accept: "application/vnd.github+json" } },
        );
        const rows = (json.items || []).map((repo) =>
          hit({
            title: repo.full_name,
            url: repo.html_url,
            why: "Updated " + String(repo.updated_at || "").slice(0, 10) + " · ★ " + Number(repo.stargazers_count || 0).toLocaleString("en-US"),
            meta: clip(repo.description || "", 100),
            source: "github",
            badge: "★ " + repo.stargazers_count,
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
    cadence: "intraday filings",
    archive: "EDGAR submissions + companyfacts",
    mode: "Seed + Live",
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
      return "Today’s material filings (8-K, Form 4, S-1, 10-K) from EDGAR current feeds.";
    },
    async live(_ctx, signals) {
      return fromSignals(signals, this.sourceIds, 7);
    },
  },
  {
    id: "gleif",
    name: "GLEIF legal entities",
    cadence: "daily golden copy",
    archive: "3.5M LEI records",
    mode: "Live API",
    endpoint: "https://api.gleif.org/api/v1/lei-records",
    sourceIds: ["gleif_lei"],
    act() {
      return "Resolve issuer LEIs for companies filing in this window — verified legal identity.";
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
          "https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=" + encodeURIComponent(term) + "&page[size]=7",
        );
        const rows = (json.data || []).map((row) => {
          const attrs = row.attributes || {};
          const entity = attrs.entity || {};
          return hit({
            title: entity.legalName?.name || attrs.lei || row.id,
            url: "https://search.gleif.org/#/record/" + (attrs.lei || row.id),
            why: "LEI " + (attrs.lei || row.id) + " · " + (entity.jurisdiction || entity.status || "entity"),
            meta: entity.legalAddress?.country || "",
            source: "gleif",
            badge: entity.legalAddress?.country || "LEI",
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
    cadence: "daily RSS snapshot",
    archive: "2.5M+ preprints",
    mode: "RSS snapshot",
    endpoint: "https://arxiv.org/list/cs/recent",
    sourceIds: [
      "news_arxiv_cs_lg",
      "news_arxiv_cs_cl",
      "news_arxiv_cs_cv",
      "arxiv_cs_ai",
      "arxiv_cs_lg",
      "arxiv_rss_ai",
      "arxiv_rss_physics",
    ],
    act(ctx) {
      return "Snapshot-backed arXiv rows for “" + ctx.query + "”. The browser does not call export.arxiv.org.";
    },
    async live(ctx, signals) {
      const snap = await loadArxivSnapshotSignals();
      const pool = [...(signals || []), ...(snap.rows || [])];
      const formatted = formatArxivHits(pool, this.sourceIds, ctx.query, 7);
      formatted.hits.arxivMatched = formatted.matched;
      return formatted.hits;
    },
  },
  {
    id: "clinicaltrials",
    name: "ClinicalTrials.gov",
    cadence: "daily registry",
    archive: "600K+ studies",
    mode: "Live API",
    endpoint: "https://clinicaltrials.gov/api/v2/studies",
    sourceIds: ["clinicaltrials"],
    act(ctx) {
      return "Clinical studies recently updated around “" + ctx.query + "” — regulatory and biotech catalysts.";
    },
    async live(ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 5, { topic: ctx.query });
      try {
        const q = encodeURIComponent(ctx.query);
        const json = await getJson(
          "https://clinicaltrials.gov/api/v2/studies?query.term=" + q + "&sort=LastUpdatePostDate:desc&pageSize=7",
        );
        const rows = (json.studies || []).map((s) => {
          const p = s.protocolSection || {};
          const id = p.identificationModule || {};
          const status = p.statusModule || {};
          return hit({
            title: id.briefTitle || id.nctId,
            url: "https://clinicaltrials.gov/study/" + id.nctId,
            why: (status.overallStatus || "status n/a") + " · updated " + (status.lastUpdatePostDateStruct?.date || "n/a"),
            meta: id.nctId,
            source: "clinicaltrials",
            badge: id.nctId || "Trial",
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
    cadence: "~2h GP snapshots",
    archive: "10K+ tracked orbital objects",
    mode: "Live API",
    endpoint: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
    sourceIds: ["celestrak_starlink", "celestrak_stations", "celestrak_active"],
    act() {
      return "Live fleet size and newest orbital element epochs — space infrastructure telemetry.";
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
              why: "Epoch " + (obj.EPOCH || "n/a") + " · NORAD " + obj.NORAD_CAT_ID,
              meta: rows.length.toLocaleString("en-US") + " Starlink objects in pull",
              source: "celestrak_starlink",
              badge: "NORAD " + obj.NORAD_CAT_ID,
            }),
          );
        if (newest.length) {
          newest.unshift(
            hit({
              title: rows.length.toLocaleString("en-US") + " Starlink objects live",
              url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
              why: "Current GP catalog size — live pull from CelesTrak",
              meta: "celestrak starlink group",
              source: "celestrak_starlink",
              badge: "Fleet total",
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
    archive: "Authoritative macro series",
    mode: "Live + Seed",
    endpoint: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny",
    sourceIds: [
      "treasury_debt_to_penny",
      "treasury_avg_rates",
      "ecb_data_api",
      "worldbank_gdp",
      "worldbank_gdp_usa",
    ],
    act() {
      return "US public debt ($T), Treasury coupon rates (%), ECB FX, and World Bank GDP with dates & units.";
    },
    async live(_ctx, signals) {
      return loadMacroHits(signals);
    },
  },
];

export async function loadBulkDesk(desk, ctx, signals) {
  const fetchedAt = new Date().toISOString();
  try {
    const hits = await desk.live(ctx, signals);
    const list = hits || [];
    let action = desk.act(ctx);
    if (desk.id === "arxiv") {
      action = list.arxivMatched
        ? "Snapshot-backed. export.arxiv.org blocks browser requests, so these rows are committed snapshot preprints whose text matches “" + ctx.query + "”."
        : "Snapshot-backed. No committed preprint matches “" + ctx.query + "”. The rows below are the newest snapshot, not a live topic search. Use the arXiv search link for the live query.";
    }
    return {
      id: desk.id,
      name: desk.name,
      cadence: desk.cadence,
      archive: desk.archive,
      mode: desk.mode || "Live API",
      endpoint:
        desk.id === "arxiv"
          ? "https://arxiv.org/search/?query=" + encodeURIComponent(ctx.query) + "&searchtype=all&source=header"
          : desk.endpoint,
      action,
      query: ctx.query,
      hits: list,
      hitCount: list.length,
      fetchedAt,
      error: null,
    };
  } catch (error) {
    const fallback = fromSignals(signals, desk.sourceIds || [], 6);
    return {
      id: desk.id,
      name: desk.name,
      cadence: desk.cadence,
      archive: desk.archive,
      mode: "Seed fallback",
      endpoint: desk.endpoint,
      action: desk.act(ctx),
      query: ctx.query,
      hits: fallback,
      hitCount: fallback.length,
      fetchedAt,
      error: error.message || String(error),
    };
  }
}

let _seedFallbackPromise = null;
async function ensureSeedFallback(digest, signals) {
  if (Array.isArray(signals) && signals.length > 0) {
    return { digest, signals };
  }
  if (!_seedFallbackPromise) {
    _seedFallbackPromise = Promise.all([
      fetch("./data/digest.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("./data/seed-snapshot.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([d, snap]) => ({
      digest: d || digest,
      signals: Array.isArray(snap?.signals) ? snap.signals : [],
    }));
  }
  const loaded = await _seedFallbackPromise;
  return {
    digest: (digest?.alerts?.length ? digest : loaded.digest) || digest,
    signals: loaded.signals.length ? loaded.signals : signals || [],
  };
}

export async function loadAllBulkDesks(digest, signals, { queryOverride = null } = {}) {
  const hydrated = await ensureSeedFallback(digest, signals);
  const useDigest = hydrated.digest;
  const useSignals = hydrated.signals;
  const baseCtx = extractBulkContext(useDigest, useSignals);
  const effectiveQuery = queryOverride || _lastBulkState.activePill || baseCtx.query;
  const ctx = {
    ...baseCtx,
    query: effectiveQuery,
  };
  const desks = await Promise.all(BULK_DESKS.map((desk) => loadBulkDesk(desk, ctx, useSignals)));
  const fetchedAt = new Date().toISOString();
  _lastBulkState = {
    digest: useDigest,
    signals: useSignals,
    ctx,
    desks,
    fetchedAt,
    activePill: queryOverride ?? _lastBulkState.activePill,
  };
  return { ctx, desks, fetchedAt };
}

/* --- Deep Now DOM Enhancer (adds interactive query pills, corpus counts, mode badges & timestamps without editing app.js) --- */

function domEl(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function renderDeskHitsIntoCard(card, desk) {
  const list = card.querySelector(".bulk-hits");
  if (!list) return;
  list.replaceChildren();
  if (!desk.hits?.length) {
    list.appendChild(
      domEl("li", { class: "muted" }, desk.error ? "No live hits (" + desk.error + ")" : "No rows match this topic."),
    );
  } else {
    for (const row of desk.hits.slice(0, 7)) {
      list.appendChild(
        domEl("li", {}, [
          domEl("div", {}, [
            row.badge ? domEl("span", { class: "bulk-hit-tag" }, row.badge) : null,
            domEl("a", { href: row.url || "#", target: "_blank", rel: "noreferrer" }, row.title),
          ]),
          row.why ? domEl("span", {}, row.why) : null,
          row.meta ? domEl("small", { class: "muted" }, row.meta) : null,
        ]),
      );
    }
  }
  const actionEl = card.querySelector(".bulk-action");
  if (actionEl && desk.action) actionEl.textContent = desk.action;
}

function decorateDeskCard(card, desk) {
  if (!card || !desk) return;
  const header = card.querySelector("header");
  if (header) {
    const oldStrip = header.querySelector(".bulk-meta-strip");
    if (oldStrip) oldStrip.remove();
    const isSnap = /snapshot|seed|fallback/i.test(desk.mode || "");
    const strip = domEl("div", { class: "bulk-meta-strip" }, [
      domEl("span", { class: "bulk-badge bulk-badge-corpus" }, desk.archive + " · " + (desk.hitCount ?? desk.hits?.length ?? 0) + " hits"),
      domEl("span", { class: "bulk-badge " + (isSnap ? "bulk-badge-snapshot" : "bulk-badge-live") }, desk.mode || "Live API"),
      domEl("span", { class: "bulk-badge bulk-badge-time" }, "Updated " + fmtUtcTime(desk.fetchedAt)),
    ]);
    const h2 = header.querySelector("h2");
    if (h2) h2.insertAdjacentElement("afterend", strip);
    else header.appendChild(strip);
  }

  const foot = card.querySelector(".bulk-now-foot");
  if (foot) {
    const oldMeta = foot.querySelector(".bulk-foot-meta");
    if (oldMeta) oldMeta.remove();
    foot.appendChild(
      domEl("span", { class: "bulk-foot-meta" }, "Query: “" + desk.query + "” · " + fmtUtcTime(desk.fetchedAt)),
    );
  }

  renderDeskHitsIntoCard(card, desk);
}

async function applyQueryPill(pillText, heroEl, gridEl) {
  if (!_lastBulkState.digest) return;
  _lastBulkState.activePill = pillText;

  const queryEl = heroEl.querySelector(".bulk-query");
  if (queryEl) queryEl.textContent = pillText + " (querying corpora…)";

  heroEl.querySelectorAll(".bulk-pill[data-pill]").forEach((btn) => {
    const isMatch = btn.dataset.pill === pillText;
    btn.classList.toggle("is-active", isMatch);
    btn.setAttribute("aria-pressed", isMatch ? "true" : "false");
  });

  const result = await loadAllBulkDesks(_lastBulkState.digest, _lastBulkState.signals, { queryOverride: pillText });
  if (queryEl) queryEl.textContent = result.ctx.query;

  const cards = [...(gridEl ? gridEl.querySelectorAll(".bulk-now") : [])];
  for (let i = 0; i < cards.length && i < result.desks.length; i++) {
    decorateDeskCard(cards[i], result.desks[i]);
  }
}

function enhanceBulkView(root) {
  if (!root) return;
  const hero = root.querySelector(".bulk-now-hero");
  if (!hero) return;
  const grid = root.querySelector(".bulk-now-grid");

  ensureUpgradeStylesheet();

  const ctx = _lastBulkState.ctx;
  const desks = _lastBulkState.desks || [];

  if (ctx?.query) {
    const qEl = hero.querySelector(".bulk-query");
    if (qEl && qEl.textContent !== ctx.query) qEl.textContent = ctx.query;
  }
  if (ctx?.pills?.length && hero.dataset.pillsBound !== ctx.query) {
    hero.dataset.pillsBound = ctx.query;
    const oldBar = hero.querySelector(".bulk-pill-bar");
    if (oldBar) oldBar.remove();

    const bar = domEl("div", { class: "bulk-pill-bar", role: "group", "aria-label": "Query topic pills" }, [
      domEl("span", { class: "bulk-pill-label" }, "Topics:"),
    ]);

    for (const pill of ctx.pills) {
      const isActive = pill.toLowerCase() === (ctx.query || "").toLowerCase();
      const btn = domEl(
        "button",
        {
          type: "button",
          class: "bulk-pill" + (isActive ? " is-active" : ""),
          "data-pill": pill,
          "aria-pressed": isActive ? "true" : "false",
          onClick: () => applyQueryPill(pill, hero, grid),
        },
        pill,
      );
      bar.appendChild(btn);
    }

    const toolbar = hero.querySelector(".bulk-toolbar");
    if (toolbar) toolbar.insertAdjacentElement("beforebegin", bar);
    else hero.appendChild(bar);
  }

  if (grid && desks.length) {
    const cards = [...grid.querySelectorAll(".bulk-now")];
    if (cards.length && grid.dataset.desksDecorated !== _lastBulkState.fetchedAt) {
      grid.dataset.desksDecorated = _lastBulkState.fetchedAt || "1";
      for (let i = 0; i < cards.length && i < desks.length; i++) {
        decorateDeskCard(cards[i], desks[i]);
      }
    }
  }

  if (!hero.querySelector(".bulk-query-form")) {
    const form = domEl("form", { class: "bulk-query-form" }, [
      domEl("input", {
        type: "search",
        class: "bulk-query-input",
        placeholder: "Type a topic and re-query",
        "aria-label": "Custom deep archive query",
      }),
      domEl("button", { type: "submit" }, "Re-query"),
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = form.querySelector("input");
      const value = String(input?.value || "").trim();
      input?.blur();
      if (value) applyQueryPill(value, hero, grid);
    });
    const bar = hero.querySelector(".bulk-pill-bar");
    if (bar) bar.insertAdjacentElement("afterend", form);
    else hero.appendChild(form);
  }

  const view = hero.closest(".view") || root;
  if (!view.querySelector("#bulk-catalog")) renderBulkCatalog(view);
}

let bulkIndexPromise = null;

function loadBulkIndex() {
  if (!bulkIndexPromise) {
    bulkIndexPromise = fetch("./data/bulk-index.json")
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
  }
  return bulkIndexPromise;
}

function fmtRecordCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  if (number >= 1e9) return (number / 1e9).toFixed(1) + "B";
  if (number >= 1e6) return (number / 1e6).toFixed(1) + "M";
  if (number >= 1e3) return (number / 1e3).toFixed(1) + "k";
  return number.toLocaleString("en-US");
}

function renderBulkCatalog(view) {
  const section = domEl("section", { class: "panel bulk-catalog", id: "bulk-catalog" }, [
    domEl("h2", {}, "Bulk dataset catalog"),
    domEl("p", { class: "muted" }, "Loading the committed bulk catalog…"),
  ]);
  view.appendChild(section);
  loadBulkIndex().then((index) => {
    if (!section.isConnected) return;
    const datasets = index?.datasets || [];
    section.replaceChildren(
      domEl("h2", {}, "Bulk dataset catalog"),
      domEl(
        "p",
        { class: "muted" },
        datasets.length
          ? datasets.length + " corpora" + (index.generated_at ? " · catalog " + fmtUtcTime(index.generated_at) : "") + ". Search by name, unit, or query hint."
          : "Bulk catalog could not be loaded.",
      ),
    );
    if (!datasets.length) return;
    const input = domEl("input", {
      type: "search",
      class: "bulk-catalog-search",
      placeholder: "Search corpora, units, or query hints",
      "aria-label": "Search the bulk dataset catalog",
    });
    const meta = domEl("p", { class: "muted bulk-catalog-count" }, datasets.length + " shown");
    const list = domEl("div", { class: "bulk-catalog-list" });
    for (const dataset of datasets) {
      const count = fmtRecordCount(dataset.estimated_records);
      const blob = [dataset.name, dataset.unit, dataset.cadence, dataset.agent_query_hint, dataset.estimate, dataset.measured]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      list.appendChild(
        domEl("article", { class: "bulk-catalog-row", "data-blob": blob }, [
          domEl("header", {}, [
            domEl("a", { href: dataset.url, target: "_blank", rel: "noreferrer" }, dataset.name || dataset.url),
            domEl("b", {}, count ? count + " " + (dataset.unit || "records") : "linked"),
          ]),
          domEl("p", {}, [dataset.cadence, dataset.access].filter(Boolean).join(" · ")),
          dataset.agent_query_hint ? domEl("small", {}, dataset.agent_query_hint) : null,
        ]),
      );
    }
    input.addEventListener("input", () => {
      const query = input.value.trim().toLowerCase();
      let shown = 0;
      for (const row of list.children) {
        const ok = !query || (row.dataset.blob || "").includes(query);
        row.hidden = !ok;
        if (ok) shown += 1;
      }
      meta.textContent = shown + " of " + datasets.length + " shown";
    });
    section.append(input, meta, list);
    const matchers = {
      "GDELT 2.0 events": /gdelt 2\.0/i,
      "OpenAlex works": /^openalex works$/i,
      "Crossref works": /^crossref works$/i,
      "English Wikipedia attention": /^english wikipedia$/i,
      "GitHub repositories": /^github repositories$/i,
      "SEC EDGAR filings": /^sec edgar bulk$/i,
      "GLEIF legal entities": /^gleif/i,
      "arXiv preprints": /^arxiv$/i,
      "ClinicalTrials.gov": /^clinicaltrials/i,
      "CelesTrak / Starlink": /celestrak starlink/i,
      "Treasury / ECB / World Bank": /debt to the penny/i,
    };
    for (const card of document.querySelectorAll(".bulk-now")) {
      const title = card.querySelector("h2")?.textContent || "";
      const re = matchers[title];
      const dataset = re ? datasets.find((row) => re.test(row.name || "")) : null;
      const count = fmtRecordCount(dataset?.estimated_records);
      const badge = card.querySelector(".bulk-badge-corpus");
      if (badge && count) badge.textContent = count + " " + (dataset.unit || "records") + " · " + badge.textContent;
    }
  });
}

let _bulkObserverStarted = false;

function initBulkPanelEnhancer() {
  if (typeof document === "undefined" || _bulkObserverStarted) return;
  _bulkObserverStarted = true;
  ensureUpgradeStylesheet();

  const attach = () => {
    const main = document.getElementById("main");
    if (!main) return;
    if (main.querySelector(".bulk-now-hero")) enhanceBulkView(main);
    const obs = new MutationObserver(() => {
      if (main.querySelector(".bulk-now-hero")) {
        enhanceBulkView(main);
      }
    });
    obs.observe(main, { childList: true, subtree: true });
  };

  if (document.getElementById("main")) {
    attach();
  } else {
    document.addEventListener("DOMContentLoaded", attach, { once: true });
  }
}

// Auto-initialize both Track 4 enhancers when imported by app.js
if (typeof document !== "undefined") {
  ensureUpgradeStylesheet();
  initBulkPanelEnhancer();
  initAgentsPanelEnhancer();
}
