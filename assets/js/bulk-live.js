/** Live, context-aware slices from bulk corpora — keyed to one clean topic. */

import { clip, fmtUsd, stripHtml } from "./util.js";

const MAILTO = "mushroom@blackanvil.network";
const STOP = new Set(
  "a an the and or of to for in on at by from with without into over under this that these those is are was were be been being it its as than then so if but not no yes about across after before during while through against between among via per vs versus new latest update updates alert alerts watch now tell human window minute minutes source sources data feed feeds market markets world earth said says after their there would could should just more most some only also amid here which where your have has had will they them his her she he you our not are was were from that this with have".split(
    " ",
  ),
);
const GENERIC = new Set(
  "commerce congress files bill law stock gain return ceo house senate white president chief criticism scandal denies books biggest since news today week year years company companies government court police media actor united states state says said after their there about would could criticism over into from with that this have been were was becomes become became overrides override overridden veto vetoed passes passed sends sent banning banned returns returned signed signs books booking ask asks asked asking others other call calls called want wants wanted tell tells told testify testified testifying board boards".split(
    " ",
  ),
);

const ARXIV_SNAPSHOTS = [
  "arxiv_cs_ai",
  "arxiv_cs_lg",
  "arxiv_qfin",
  "arxiv_rss_ai",
  "arxiv_rss_physics",
  "arxiv_api_cs_cl",
];

const CATALOG_MATCH = {
  gdelt: /gdelt 2\.0/i,
  openalex: /^openalex works$/i,
  crossref: /^crossref works$/i,
  wikipedia: /^english wikipedia$/i,
  github: /^github repositories$/i,
  sec: /^sec edgar bulk$/i,
  gleif: /^gleif/i,
  arxiv: /^arxiv$/i,
  clinicaltrials: /^clinicaltrials/i,
  celestrak: /celestrak starlink/i,
  macro: /debt to the penny/i,
};

const FISCAL = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service";
const DEBT_PENNY = `${FISCAL}/v2/accounting/od/debt_to_penny?sort=-record_date&page%5Bsize%5D=1`;
const DEBT_OUT = `${FISCAL}/v2/accounting/od/debt_outstanding?sort=-record_date&page%5Bsize%5D=8`;
const AVG_RATES = `${FISCAL}/v2/accounting/od/avg_interest_rates?sort=-record_date&page%5Bsize%5D=40`;
const DEBT_PENNY_PAGE = "https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/debt-to-the-penny";
const DEBT_OUT_PAGE = "https://fiscaldata.treasury.gov/datasets/historical-debt-outstanding/historical-debt-outstanding";
const RATES_PAGE =
  "https://fiscaldata.treasury.gov/datasets/average-interest-rates-treasury-securities/average-interest-rates-on-u-s-treasury-securities";

let bulkQueryOverride = "";
let bulkIndexPromise = null;
let arxivCache = null;

export function setBulkQuery(value) {
  bulkQueryOverride = String(value ?? "")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function getBulkQuery() {
  return bulkQueryOverride;
}

function words(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9+.\- ]+/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}

function norm(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function prettyTitle(title) {
  let text = String(title || "");
  try {
    text = decodeURIComponent(text.replace(/\+/g, " "));
  } catch {
    /* keep the raw title */
  }
  return text.replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

function canonKey(value) {
  return prettyTitle(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleCaseToken(token) {
  const text = String(token || "").trim();
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Parse USGS/EMSC-style titles into place tokens. */
function quakePlaces(title) {
  const text = String(title || "");
  const out = [];
  const ofMatch = text.match(/\b(?:km\s+)?(?:[NSEW]{1,3}\s+)?(?:of|near)\s+([^,]+?)(?:,\s*([A-Za-z .'-]+))?/i);
  if (ofMatch) {
    const local = ofMatch[1].replace(/\b\d+\s*km\b/gi, "").replace(/\b[NSEW]{1,3}\b/g, "").trim();
    if (local && local.length > 2 && !/^(of|near|ese|sse|nne)$/i.test(local)) out.push(local);
    if (ofMatch[2]) out.push(ofMatch[2].trim());
  }
  const comma = text.match(/([A-Z][A-Za-z .'-]{2,40}),\s*([A-Z][A-Za-z .'-]{2,40})\s*$/);
  if (comma) out.push(comma[1].trim(), comma[2].trim());
  return out.filter((p) => !/^m\s*\d/i.test(p) && !/\bof\b/i.test(p) && p.length > 2 && !/\d/.test(p));
}

function magnitudeOf(title) {
  const match = String(title || "").match(/\bM\s*([0-9]+(?:\.[0-9]+)?)/i);
  return match ? Number(match[1]) : 0;
}

function properPhrases(label) {
  const text = String(label || "").replace(/[’‘]/g, "'");
  const runs = text.match(/\b[A-Z][A-Za-z0-9.'’-]*(?:\s+[A-Z][A-Za-z0-9.'’-]*)*\b/g) || [];
  const out = [];
  for (const run of runs) {
    const parts = run
      .split(/\s+/)
      .map((part) => part.replace(/'s$/i, "").trim())
      .filter((part) => part.length > 2 && !GENERIC.has(part.toLowerCase()) && !STOP.has(part.toLowerCase()));
    if (!parts.length) continue;
    if (!parts.some((part) => part.length >= 4)) continue;
    out.push(parts.slice(0, 3).join(" "));
  }
  return out;
}

function tokenContext(label, token) {
  if (!token || token.length < 4) return "";
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(label || "").match(new RegExp(`\\b${escaped}\\s+([A-Za-z][a-z]{3,})`, "i"));
  if (!match) return "";
  const next = match[1].toLowerCase();
  if (GENERIC.has(next) || STOP.has(next)) return "";
  return `${titleCaseToken(token)} ${match[1]}`;
}

const WEAK_TOPIC = new Set(
  "best wants home christmas quietly proof another employees promotions least bundles phone keep late mother sister promised jewelry retire immediately question here's here year years what means".split(
    " ",
  ),
);

const TOPIC_STOP = new Set(
  "trump president congress year years news bill bills house senate york times stock biggest since grill veto override says said".split(" "),
);

const TOPIC_NEWS = new Set([
  "nyt_home_rss",
  "nyt_business_rss",
  "wired_rss",
  "dw_rss",
  "fastcompany_rss",
  "cnbc_business_rss",
  "marketwatch_top_rss",
]);

function isTitleCase(label) {
  const parts = String(label || "")
    .split(/\s+/)
    .filter((word) => /[A-Za-z]{4,}/.test(word));
  if (parts.length < 4) return false;
  return parts.filter((word) => /^[A-Z]/.test(word)).length / parts.length >= 0.65;
}

function distinctiveWords(label) {
  return String(label || "")
    .replace(/[’‘]/g, "'")
    .split(/[^A-Za-z0-9']+/)
    .map((word) => word.replace(/'s$/i, ""))
    .filter((word) => {
      const low = word.toLowerCase();
      return word.length >= 4 && !STOP.has(low) && !GENERIC.has(low) && !WEAK_TOPIC.has(low) && !/^\d+$/.test(word);
    });
}

function windowQuery(cluster) {
  const found = distinctiveWords(cluster.label);
  const token = String(cluster.token || "").toLowerCase();
  const idx = found.findIndex((word) => word.toLowerCase() === token);
  let picked = idx >= 0 ? found.slice(Math.max(0, idx - 1), idx + 3) : found.slice(0, 4);
  if (idx >= 0 && token.length >= 4) {
    const next = String(cluster.label || "").match(new RegExp(`\\b${token}\\s+([A-Za-z]{3,})\\b`, "i"));
    const short = next?.[1] || "";
    if (short.length === 3 && !STOP.has(short.toLowerCase()) && !picked.some((word) => word.toLowerCase() === short.toLowerCase())) {
      picked = [...picked.slice(0, 2), short, ...picked.slice(2)];
    }
  }
  const uniq = [];
  for (const word of picked) {
    if (!uniq.some((seen) => seen.toLowerCase() === word.toLowerCase())) uniq.push(word);
  }
  return uniq
    .slice(0, 4)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function strongQuery(query) {
  const terms = String(query || "")
    .split(/\s+/)
    .filter(Boolean);
  if (!terms.length) return false;
  if (terms.length === 1 && (terms[0].length < 5 || WEAK_TOPIC.has(terms[0].toLowerCase()) || GENERIC.has(terms[0].toLowerCase()))) return false;
  return terms.some((term) => !WEAK_TOPIC.has(term.toLowerCase()) && !GENERIC.has(term.toLowerCase()) && term.length >= 4);
}

/** Short search phrase for one clustered story. Never appends tickers. */
export function storyQuery(cluster) {
  if (!cluster) return "";
  const token = String(cluster.token || "").toLowerCase();
  if (token && GENERIC.has(token)) return "";
  if (token && WEAK_TOPIC.has(token) && (lifestyleLabel(cluster.label) || !labelHasName(cluster.label))) return "";
  if (isTitleCase(cluster.label)) {
    const titled = windowQuery(cluster);
    return strongQuery(titled) ? titled : "";
  }
  const phrases = properPhrases(cluster.label).filter((phrase) => !phrase.split(/\s+/).every((word) => GENERIC.has(word.toLowerCase())));
  const multi = phrases.filter((phrase) => phrase.includes(" "));
  const single = phrases.filter((phrase) => !phrase.includes(" ") && phrase.length >= 4 && !GENERIC.has(phrase.toLowerCase()));
  const parts = [];
  const push = (phrase) => {
    const clean = String(phrase || "").replace(/\s+/g, " ").trim();
    if (!clean) return;
    const low = parts.join(" ").toLowerCase();
    if (!low) {
      parts.push(clean);
      return;
    }
    if (low.includes(clean.toLowerCase())) return;
    if (clean.split(/\s+/).every((word) => low.includes(word.toLowerCase()))) return;
    const next = `${parts.join(" ")} ${clean}`.trim();
    if (next.split(/\s+/).length > 4) return;
    parts.push(clean);
  };
  const around = tokenContext(cluster.label, cluster.token);
  if (around) push(around);
  for (const phrase of multi) push(phrase);
  if (cluster.token && !GENERIC.has(cluster.token) && !WEAK_TOPIC.has(String(cluster.token).toLowerCase())) {
    push(titleCaseToken(cluster.token));
  }
  if (!around || around.split(/\s+/).length < 2) {
    for (const phrase of single) push(phrase);
  }
  const query = parts.join(" ");
  if (strongQuery(query)) return query;
  const fallback = windowQuery(cluster);
  return strongQuery(fallback) ? fallback : "";
}

function lifestyleLabel(label) {
  return /\b(best|bundles|how to|here's|retire|rmd|promotions|jewelry|cell phone|shopping)\b/i.test(String(label || ""));
}

function labelHasName(label) {
  const text = String(label || "");
  if (/\b[A-Z]{2,}\b/.test(text)) return true;
  return text
    .replace(/[’‘]/g, "'")
    .split(/\s+/)
    .slice(1)
    .some((word) => /^[A-Z][a-z]{2,}/.test(word));
}

function adviceLabel(label) {
  const text = String(label || "").trim();
  return lifestyleLabel(text) || /[?]/.test(text) || /^['"‘“]/.test(text);
}

function clusterIsUsable(cluster) {
  const token = String(cluster?.token || "").toLowerCase();
  if (!token || /^\d+$/.test(token) || GENERIC.has(token)) return false;
  if (adviceLabel(cluster.label) || !labelHasName(cluster.label)) return false;
  if (WEAK_TOPIC.has(token) && !labelHasName(cluster.label)) return false;
  return strongQuery(storyQuery(cluster));
}

/** News clusters for Deep Now. Advice and shopping feeds are left out so a repeated lifestyle token cannot replace the window story. */
function topicClusters(signals) {
  const docs = (signals || []).filter((signal) => TOPIC_NEWS.has(signal.sourceId) && signal.title);
  const buckets = new Map();
  for (const doc of docs) {
    const tokens = new Set(
      doc.title
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length > 3 && !/^\d+$/.test(word) && !STOP.has(word) && !GENERIC.has(word) && !WEAK_TOPIC.has(word) && !TOPIC_STOP.has(word)),
    );
    for (const token of tokens) {
      if (!buckets.has(token)) buckets.set(token, []);
      buckets.get(token).push(doc);
    }
  }
  const ranked = [...buckets.entries()]
    .filter(([, list]) => list.length >= 2)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const used = new Set();
  const clusters = [];
  for (const [token, list] of ranked) {
    const fresh = list.filter((doc) => !used.has(doc.id));
    if (fresh.length < 2) continue;
    if (adviceLabel(fresh[0].title) || !labelHasName(fresh[0].title)) continue;
    fresh.forEach((doc) => used.add(doc.id));
    clusters.push({
      token,
      label: fresh[0].title,
      count: fresh.length,
      channel: "",
    });
    if (clusters.length >= 6) break;
  }
  return clusters;
}

function quakeSuggestion(digest, signals) {
  const titles = [];
  for (const alert of digest?.alerts || []) {
    if (alert?.kind === "earthquake" || /\bM\s*\d/i.test(alert?.title || "")) titles.push(alert.title);
  }
  for (const line of digest?.briefing?.tell_a_human || []) {
    if (/\bM\s*\d/i.test(line)) titles.push(line);
  }
  for (const signal of signals || []) {
    if (/usgs|quake_emsc|emsc/i.test(signal.sourceId || "") && /\bM\s*\d/i.test(signal.title || "")) titles.push(signal.title);
  }
  let best = null;
  for (const title of titles) {
    const mag = magnitudeOf(title);
    if (!best || mag > best.mag) best = { mag, title };
  }
  if (!best || best.mag < 6) return null;
  const places = quakePlaces(best.title);
  const place = places.length ? places[places.length - 1] : "";
  if (!place) return null;
  const query = `${place} earthquake`;
  return {
    id: "quake",
    label: query,
    query,
    kind: "hazard",
    detail: `Largest quake in this pull is M${best.mag.toFixed(1)}.`,
  };
}

function cveSuggestion(digest) {
  const blob = [
    ...(digest?.alerts || []).map((alert) => alert.title),
    ...(digest?.briefing?.tell_a_human || []),
  ].join(" \n ");
  const match = blob.match(/CVE-\d{4}-\d+/i);
  if (!match) return null;
  const id = match[0].toUpperCase();
  return { id: "cve", label: id, query: id, kind: "cyber", detail: "Named vulnerability in this window’s alerts." };
}

function clusterSuggestions(digest, signals) {
  const digestClusters = digest?.analysis?.clusters || [];
  const digestUsable = digestClusters.filter(clusterIsUsable);
  const local = topicClusters(signals).filter(clusterIsUsable);
  const digestTopWeak = digestClusters.length > 0 && !clusterIsUsable(digestClusters[0]);
  let clusters = digestUsable.length && !digestTopWeak ? digestUsable : [];
  if (!clusters.length) {
    const merged = [];
    const seenQuery = new Set();
    for (const cluster of [...digestUsable, ...local].sort((a, b) => (b.count || 0) - (a.count || 0))) {
      const query = storyQuery(cluster).toLowerCase();
      if (!query || seenQuery.has(query)) continue;
      seenQuery.add(query);
      merged.push(cluster);
    }
    clusters = merged.length ? merged : local;
  }
  return clusters.slice(0, 4).map((cluster, index) => {
    const query = storyQuery(cluster);
    return {
      id: `cluster-${index}`,
      label: query,
      query,
      kind: "cluster",
      detail: [cluster.channel, cluster.count ? `${cluster.count} feeds` : "", cluster.label].filter(Boolean).join(" · "),
      channel: cluster.channel || "",
      count: cluster.count || 0,
      title: cluster.label || "",
    };
  }).filter((row) => row.query);
}

/** Pull one clean topic from the window’s top clustered story, plus alternate pills. */
export function extractBulkContext(digest, signals = []) {
  const briefing = digest?.briefing || {};
  const suggestions = [];
  const seen = new Set();
  const push = (row) => {
    if (!row?.query) return;
    const key = norm(row.query);
    if (!key || seen.has(key)) return;
    seen.add(key);
    suggestions.push(row);
  };
  for (const row of clusterSuggestions(digest, signals)) push(row);
  push(quakeSuggestion(digest, signals));
  push(cveSuggestion(digest));
  if (!suggestions.length) {
    push({
      id: "fallback",
      label: "World news",
      query: "geopolitics",
      kind: "fallback",
      detail: "No clustered story was available in this window.",
    });
  }
  const primary = suggestions[0];
  return {
    query: primary.query,
    matchQuery: researchPhrase(primary.query),
    story: primary,
    suggestions,
    places: suggestions.filter((row) => row.kind === "hazard").map((row) => row.query.replace(/ earthquake$/i, "")),
    topics: suggestions.map((row) => row.query),
    entities: [],
    window: briefing.gdelt_window || null,
    headline: digest?.headline || "",
    generated_at: digest?.generated_at || new Date().toISOString(),
    custom: false,
  };
}

/** Scholarly desks search the lead name when the topic also carries a company or place. */
export function researchPhrase(query) {
  const parts = String(query || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 3 && /^[A-Z][a-z]/.test(parts[0]) && /^[A-Z][a-z]/.test(parts[1])) {
    return `${parts[0]} ${parts[1]}`;
  }
  return String(query || "").trim();
}

function searchQuery(ctx) {
  return ctx?.matchQuery || ctx?.query || "";
}

function topicTerms(query) {
  return words(query).filter((word) => word.length >= 4 && !GENERIC.has(word));
}

export function topicMatch(text, query) {
  const terms = [
    ...new Set(
      topicTerms(query)
        .map((term) => canonKey(term))
        .filter((term) => term.length >= 4),
    ),
  ];
  if (!terms.length) return true;
  const hay = canonKey(text);
  const hits = terms.filter((term) => hay.includes(term)).length;
  if (terms.length === 1) return hits === 1;
  return hits >= 2;
}

function hit({ title, url, why, meta = "", source = "", badge = "", group = "" }) {
  return {
    title: clip(prettyTitle(stripHtml(title)), 180),
    url: url || "#",
    why: clip(stripHtml(why || meta), 220),
    meta: clip(stripHtml(meta), 140),
    source,
    badge,
    group,
  };
}

function articleUrlKey(url) {
  try {
    const parsed = new URL(url, "https://mushroom.local");
    if (parsed.hostname === "mushroom.local") return "";
    if (parsed.hostname.endsWith("fiscaldata.treasury.gov") || parsed.hostname.endsWith("celestrak.org")) return "";
    const path = parsed.pathname || "";
    if (!path || path === "/" || /\.(php|json|txt)$/i.test(path) || /\/api\//i.test(path) || /\/datasets\//i.test(path)) return "";
    return canonKey(`${parsed.hostname}${decodeURIComponent(path)}`);
  } catch {
    return "";
  }
}

export function dedupeHits(rows, limit = 7) {
  const seen = new Set();
  const out = [];
  for (const row of rows || []) {
    if (!row?.title) continue;
    const titleKey = canonKey(row.title);
    const urlKey = articleUrlKey(row.url);
    if (!titleKey || seen.has(`t:${titleKey}`)) continue;
    if (urlKey && seen.has(`u:${urlKey}`)) continue;
    seen.add(`t:${titleKey}`);
    if (urlKey) seen.add(`u:${urlKey}`);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

function fromSignals(signals, sourceIds, limit = 6, { topic = "", requireMatch = false } = {}) {
  const set = new Set(sourceIds);
  const rows = (signals || [])
    .filter((signal) => set.has(signal.sourceId))
    .filter((signal) => !isPlaceholder(signal.title))
    .sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0) || (b.score || 0) - (a.score || 0));
  const mapped = [];
  for (const signal of rows) {
    const row = hit({
      title: signal.title,
      url: signal.url,
      why: signal.soundByte || signal.summary,
      meta: `${signal.source || ""}${signal.timestamp ? ` · ${String(signal.timestamp).slice(0, 16).replace("T", " ")}Z` : ""}`,
      source: signal.sourceId,
    });
    if (requireMatch && topic && !topicMatch(`${row.title} ${row.why} ${row.url}`, topic)) continue;
    mapped.push(row);
    if (mapped.length >= limit * 3) break;
  }
  return dedupeHits(mapped, limit);
}

function isPlaceholder(title) {
  return /(?:debt outstanding|rates of exchange|fiscal data:)\s*\d+\s*$/i.test(String(title || ""));
}

function asPayload(result) {
  if (Array.isArray(result)) return { hits: result };
  return result || { hits: [] };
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

function newestStamp(signals, sourceIds) {
  const set = new Set(sourceIds || []);
  let best = "";
  for (const signal of signals || []) {
    if (set.size && !set.has(signal.sourceId)) continue;
    const stamp = signal.fetchedAt || signal.timestamp || "";
    if (stamp > best) best = stamp;
  }
  return best || null;
}

function fmtCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  if (number >= 1e12) return `${(number / 1e12).toFixed(2)}T`;
  if (number >= 1e9) return `${(number / 1e9).toFixed(2)}B`;
  if (number >= 1e6) return `${(number / 1e6).toFixed(1)}M`;
  if (number >= 1e3) return `${(number / 1e3).toFixed(1)}k`;
  return number.toLocaleString("en-US");
}

function catalogEntry(index, id) {
  const re = CATALOG_MATCH[id];
  if (!re || !index?.datasets) return null;
  return index.datasets.find((row) => re.test(row.name)) || null;
}

function formatRecords(entry) {
  if (!entry) return "";
  const count = fmtCount(entry.estimated_records);
  if (count) return `${count} ${entry.unit || "records"}`;
  return clip(entry.measured || entry.estimate || "", 90);
}

export function loadBulkIndex() {
  if (!bulkIndexPromise) {
    bulkIndexPromise = getJson("./data/bulk-index.json").then(
      (data) => data,
      () => {
        bulkIndexPromise = null;
        return null;
      },
    );
  }
  return bulkIndexPromise;
}

function fullDollars(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return `$${number.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function topicOrLatest(signals, sourceIds, query, { limit = 6, matchedNotice, latestNotice }) {
  const all = fromSignals(signals, sourceIds, 40);
  const matched = dedupeHits(
    all.filter((row) => topicMatch(`${row.title} ${row.why} ${row.url}`, query)),
    limit,
  );
  if (matched.length) {
    return { hits: matched, notice: matchedNotice, provenance: "seed", updatedAt: newestStamp(signals, sourceIds) };
  }
  return {
    hits: dedupeHits(all, limit),
    notice: latestNotice,
    provenance: "seed",
    updatedAt: newestStamp(signals, sourceIds),
  };
}

async function loadArxivSnapshotSignals() {
  if (arxivCache) return arxivCache;
  const packs = await Promise.all(ARXIV_SNAPSHOTS.map((id) => getJson(`./data/snapshots/${id}.json`).catch(() => null)));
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

/** Corpus desks that answer "what matters from this archive for the active topic?" */
export const BULK_DESKS = [
  {
    id: "gdelt",
    name: "GDELT 2.0 events",
    cadence: "every 15 min",
    archive: "~400M historical event rows",
    endpoint: "https://data.gdeltproject.org/gdeltv2/lastupdate.txt",
    sourceIds: ["gdelt_events_15m", "gdelt_lastupdate", "gdelt_masterfilelist"],
    act(ctx) {
      return `GDELT events in this 15-minute window whose text matches “${ctx.query}”. Unrelated events stay hidden.`;
    },
    async live(ctx, signals) {
      const matched = fromSignals(signals, ["gdelt_events_15m"], 12, { topic: ctx.query, requireMatch: true }).map((row) => {
        if (topicMatch(`${row.title} ${row.why}`, ctx.query)) return { ...row, badge: "Topic match" };
        const slug = String(row.url || "")
          .split("/")
          .pop()
          .split("?")[0]
          .replace(/\.[a-z0-9]{2,4}$/i, "")
          .replace(/[-_]+/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        return {
          ...row,
          badge: "Article match",
          why: slug ? `Matched the article “${clip(slug, 140)}”` : row.why,
        };
      });
      if (matched.length) {
        return {
          hits: matched,
          notice: `Matched “${ctx.query}” inside the current GDELT window. Events that do not mention the topic are omitted.`,
          provenance: "seed",
          updatedAt: newestStamp(signals, ["gdelt_events_15m"]),
        };
      }
      if ((signals || []).some((signal) => signal.sourceId === "gdelt_events_15m")) {
        return {
          hits: [],
          notice: `No GDELT event in this window matches “${ctx.query}”. Unrelated UK, Kremlin, and other events are hidden.`,
          provenance: "seed",
          updatedAt: newestStamp(signals, ["gdelt_events_15m"]),
        };
      }
      return {
        hits: [],
        notice: "GDELT events for this window are not loaded yet.",
        provenance: "seed",
      };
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
      return `Works whose titles contain “${ctx.query}”. Weak semantic hits are dropped.`;
    },
    async live(ctx, signals) {
      const phrase = searchQuery(ctx);
      const q = encodeURIComponent(phrase);
      try {
        const json = await getJson(`https://api.openalex.org/works?search=${q}&per-page=12&mailto=${MAILTO}`);
        const rows = (json.results || [])
          .map((work) =>
            hit({
              title: work.display_name || work.title || work.id,
              url: work.primary_location?.landing_page_url || work.doi || work.id,
              why: work.publication_year ? `${work.publication_year} · OpenAlex title match` : "OpenAlex title match",
              meta: (work.authorships || [])
                .slice(0, 2)
                .map((author) => author.author?.display_name)
                .filter(Boolean)
                .join(", "),
              source: "openalex",
              badge: "Topic match",
            }),
          )
          .filter((row) => topicMatch(row.title, phrase));
        const hits = dedupeHits(rows, 6);
        if (hits.length) {
          return {
            hits,
            notice: `OpenAlex titles matching “${phrase}”. Papers that only loosely resemble the query are hidden.`,
            provenance: "live",
            live: true,
            updatedAt: new Date().toISOString(),
            matchCount: json.meta?.count ?? null,
          };
        }
        return {
          hits: [],
          notice: `OpenAlex returned no title match for “${phrase}”. Unrelated works are hidden.`,
          provenance: "live",
          live: true,
          updatedAt: new Date().toISOString(),
          matchCount: 0,
        };
      } catch (error) {
        const fallback = fromSignals(signals, this.sourceIds, 6, { topic: phrase, requireMatch: true });
        return {
          hits: fallback,
          notice: fallback.length
            ? `OpenAlex live search failed (${error.message}). Showing title-matched seed works only.`
            : `OpenAlex live search failed (${error.message}). No seed work titles match “${phrase}”.`,
          provenance: "seed",
          updatedAt: newestStamp(signals, this.sourceIds),
        };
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
      return `DOIs whose titles match “${ctx.query}”.`;
    },
    async live(ctx, signals) {
      const phrase = searchQuery(ctx);
      const q = encodeURIComponent(phrase);
      try {
        const json = await getJson(
          `https://api.crossref.org/works?query.bibliographic=${q}&rows=12&sort=published&order=desc&mailto=${MAILTO}`,
        );
        const rows = (json.message?.items || [])
          .map((work) => {
            const title = Array.isArray(work.title) ? work.title[0] : work.title || work.DOI;
            const issued = work.issued?.["date-parts"]?.[0]?.[0];
            return hit({
              title,
              url: work.URL || (work.DOI ? `https://doi.org/${work.DOI}` : "#"),
              why: `Crossref title match${issued ? ` · ${issued}` : ""} · ${work.type || "work"}`,
              meta: (work["container-title"] && work["container-title"][0]) || work.publisher || "",
              source: "crossref",
              badge: "Topic match",
            });
          })
          .filter((row) => topicMatch(row.title, phrase));
        const hits = dedupeHits(rows, 6);
        if (hits.length) {
          return {
            hits,
            notice: `Crossref titles matching “${phrase}”.`,
            provenance: "live",
            live: true,
            updatedAt: new Date().toISOString(),
            matchCount: json.message?.["total-results"] ?? null,
          };
        }
        return {
          hits: [],
          notice: `Crossref returned no title match for “${phrase}”. Weakly related DOIs are hidden.`,
          provenance: "live",
          live: true,
          updatedAt: new Date().toISOString(),
          matchCount: 0,
        };
      } catch (error) {
        const fallback = fromSignals(signals, this.sourceIds, 6, { topic: phrase, requireMatch: true });
        return {
          hits: fallback,
          notice: fallback.length
            ? `Crossref live search failed (${error.message}). Showing title-matched seed works only.`
            : `Crossref live search failed (${error.message}). No seed titles match “${phrase}”.`,
          provenance: "seed",
          updatedAt: newestStamp(signals, this.sourceIds),
        };
      }
    },
  },
  {
    id: "wikipedia",
    name: "English Wikipedia attention",
    cadence: "hourly pageviews",
    archive: "7.3M articles + hourly dumps",
    endpoint: "https://en.wikipedia.org/w/api.php",
    sourceIds: ["wiki_top_pageviews", "wiki_featured", "wiki_current_events"],
    act(ctx) {
      return `Article search for “${ctx.query}”, kept separate from the global top-read baseline.`;
    },
    async live(ctx, signals) {
      const baseline = dedupeHits(
        fromSignals(signals, this.sourceIds, 20).filter((row) => !/^(special:|wikipedia:|main page)/i.test(row.title)),
        8,
      ).map((row) => ({ ...row, badge: "Global top-read", group: "baseline" }));
      const phrase = searchQuery(ctx);
      const attempts = [phrase, ctx.query];
      const parts = String(phrase || "").split(/\s+/).filter(Boolean);
      if (parts.length > 2) attempts.push(parts.slice(0, 2).join(" "));
      const longest = [...parts].sort((a, b) => b.length - a.length)[0];
      if (longest && longest.length >= 6) attempts.push(longest);
      let topicHits = [];
      let searched = ctx.query;
      for (const attempt of [...new Set(attempts)]) {
        try {
          const json = await getJson(
            `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(attempt)}&limit=6&namespace=0&format=json&origin=*`,
          );
          const titles = json?.[1] || [];
          const descriptions = json?.[2] || [];
          const urls = json?.[3] || [];
          if (!titles.length) continue;
          searched = attempt;
          topicHits = titles.map((title, index) =>
            hit({
              title,
              url: urls[index] || `https://en.wikipedia.org/wiki/${encodeURIComponent(String(title).replace(/ /g, "_"))}`,
              why: descriptions[index] || `Wikipedia article for “${attempt}”`,
              meta: `Topic search · ${attempt}`,
              source: "wiki_search",
              badge: "Topic search",
              group: "topic",
            }),
          ).filter((row) => {
            if (topicMatch(row.title, ctx.query) || topicMatch(row.title, phrase)) return true;
            const distinctive = Math.max(topicTerms(phrase).length, topicTerms(ctx.query).length);
            if (distinctive >= 2) return false;
            return topicMatch(row.title, attempt);
          });
          if (!topicHits.length) continue;
          break;
        } catch {
          topicHits = [];
        }
      }
      const hits = dedupeHits([...topicHits, ...baseline], 8);
      const hasTopic = hits.some((row) => row.group === "topic");
      return {
        hits,
        notice: hasTopic
          ? `“Topic search” rows match “${searched}”. “Global top-read” rows are the unfiltered English Wikipedia attention baseline for this window.`
          : `No Wikipedia article title matched “${ctx.query}”. The rows below are the global top-read baseline, not a topic search.`,
        provenance: topicHits.length ? "live" : "seed",
        live: topicHits.length > 0,
        updatedAt: newestStamp(signals, this.sourceIds) || new Date().toISOString(),
        externalSearch: `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(ctx.query)}`,
      };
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
      return `Repositories whose name or description matches “${ctx.query}”.`;
    },
    async live(ctx, signals) {
      try {
        const json = await getJson(
          `https://api.github.com/search/repositories?q=${encodeURIComponent(ctx.query)}&sort=updated&order=desc&per_page=8`,
          { headers: { Accept: "application/vnd.github+json" } },
        );
        const rows = (json.items || [])
          .map((repo) =>
            hit({
              title: repo.full_name,
              url: repo.html_url,
              why: `Updated ${String(repo.updated_at || "").slice(0, 10)} · ★ ${repo.stargazers_count}`,
              meta: clip(repo.description || "", 100),
              source: "github",
              badge: "Topic match",
            }),
          )
          .filter((row) => topicMatch(`${row.title} ${row.meta} ${row.why}`, ctx.query));
        const hits = dedupeHits(rows, 6);
        return {
          hits,
          notice: hits.length
            ? `GitHub repositories matching “${ctx.query}”.`
            : `No GitHub repository name or description matched “${ctx.query}”.`,
          provenance: "live",
          live: true,
          updatedAt: new Date().toISOString(),
          matchCount: hits.length ? json.total_count ?? null : 0,
        };
      } catch (error) {
        const fallback = fromSignals(signals, this.sourceIds, 6, { topic: ctx.query, requireMatch: true });
        return {
          hits: fallback,
          notice: `GitHub search failed (${error.message}). ${fallback.length ? "Showing topic-matched seed repos." : "No unrelated repos are shown."}`,
          provenance: "seed",
          updatedAt: newestStamp(signals, this.sourceIds),
        };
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
    act(ctx) {
      return `Filings that name “${ctx.query}” when the seed has them; otherwise the latest intraday slice, labeled as unfiltered.`;
    },
    async live(ctx, signals) {
      return topicOrLatest(signals, this.sourceIds, ctx.query, {
        limit: 6,
        matchedNotice: `EDGAR filings in this pull that mention “${ctx.query}”.`,
        latestNotice: `No filing in this pull mentions “${ctx.query}”. Latest intraday filings are shown and are not topic-filtered.`,
      });
    },
  },
  {
    id: "gleif",
    name: "GLEIF legal entities",
    cadence: "daily golden copy",
    archive: "3.5M LEI records",
    endpoint: "https://api.gleif.org/api/v1/lei-records",
    sourceIds: ["gleif_lei"],
    act(ctx) {
      return `Legal names matching “${ctx.query}”.`;
    },
    async live(ctx, signals) {
      try {
        const json = await getJson(
          `https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=${encodeURIComponent(ctx.query)}&page[size]=8`,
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
            badge: "Topic match",
          });
        });
        const hits = dedupeHits(rows, 6);
        return {
          hits,
          notice: hits.length
            ? `GLEIF legal names matching “${ctx.query}”.`
            : `No LEI legal name matched “${ctx.query}”.`,
          provenance: "live",
          live: true,
          updatedAt: new Date().toISOString(),
        };
      } catch (error) {
        const fallback = fromSignals(signals, this.sourceIds, 4, { topic: ctx.query, requireMatch: true });
        return {
          hits: fallback,
          notice: `GLEIF search failed (${error.message}).`,
          provenance: "seed",
          updatedAt: newestStamp(signals, this.sourceIds),
        };
      }
    },
  },
  {
    id: "arxiv",
    name: "arXiv preprints",
    cadence: "daily",
    archive: "millions across categories",
    endpoint: "https://arxiv.org/search/",
    sourceIds: [
      "news_arxiv_cs_lg",
      "news_arxiv_cs_cl",
      "news_arxiv_cs_cv",
      "arxiv_cs_ai",
      "arxiv_cs_lg",
      "arxiv_rss_ai",
      "arxiv_qfin",
      "arxiv_rss_physics",
      "arxiv_api_cs_cl",
    ],
    act(ctx) {
      return `Snapshot preprints for “${ctx.query}”. The browser does not call export.arxiv.org.`;
    },
    async live(ctx, signals) {
      const snap = await loadArxivSnapshotSignals();
      const pool = [...(signals || []).filter((signal) => this.sourceIds.includes(signal.sourceId)), ...snap.rows];
      const seen = new Set();
      const unique = [];
      for (const signal of pool) {
        const key = canonKey(signal.title) || signal.id;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        unique.push(signal);
      }
      const mapped = unique.map((signal) =>
        hit({
          title: signal.title,
          url: signal.url,
          why: signal.soundByte || signal.summary,
          meta: `${signal.source || "arXiv snapshot"}${signal.timestamp ? ` · ${String(signal.timestamp).slice(0, 10)}` : ""}`,
          source: signal.sourceId || "arxiv_snapshot",
        }),
      );
      const matched = dedupeHits(
        mapped.filter((row) => topicMatch(`${row.title} ${row.why}`, searchQuery(ctx))).map((row) => ({ ...row, badge: "Snapshot match" })),
        6,
      );
      const externalSearch = `https://arxiv.org/search/?query=${encodeURIComponent(ctx.query)}&searchtype=all&source=header`;
      if (matched.length) {
        return {
          hits: matched,
          notice: "Snapshot-backed. export.arxiv.org blocks browser CORS, so these rows are committed data/snapshots/arxiv_*.json records whose titles match the topic.",
          provenance: "snapshot",
          updatedAt: snap.updated || newestStamp(signals, this.sourceIds),
          externalSearch,
        };
      }
      const latest = dedupeHits(
        [...mapped]
          .sort((a, b) => String(b.meta).localeCompare(String(a.meta)))
          .slice(0, 6)
          .map((row) => ({ ...row, badge: "Latest snapshot" })),
        6,
      );
      return {
        hits: latest,
        notice: `Snapshot-backed. No committed preprint title matches “${ctx.query}”. The rows below are the newest snapshot, not a live topic search. export.arxiv.org is not called from the browser.`,
        provenance: "snapshot",
        updatedAt: snap.updated || newestStamp(signals, this.sourceIds),
        externalSearch,
      };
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
      return `Studies whose titles match “${ctx.query}”.`;
    },
    async live(ctx, signals) {
      try {
        const json = await getJson(
          `https://clinicaltrials.gov/api/v2/studies?query.term=${encodeURIComponent(ctx.query)}&sort=LastUpdatePostDate:desc&pageSize=8`,
        );
        const rows = (json.studies || [])
          .map((study) => {
            const protocol = study.protocolSection || {};
            const id = protocol.identificationModule || {};
            const status = protocol.statusModule || {};
            return hit({
              title: id.briefTitle || id.nctId,
              url: id.nctId ? `https://clinicaltrials.gov/study/${id.nctId}` : "https://clinicaltrials.gov",
              why: `${status.overallStatus || "status n/a"} · updated ${status.lastUpdatePostDateStruct?.date || "n/a"}`,
              meta: id.nctId || "",
              source: "clinicaltrials",
              badge: "Topic match",
            });
          })
          .filter((row) => topicMatch(`${row.title} ${row.why}`, ctx.query));
        const hits = dedupeHits(rows, 6);
        return {
          hits,
          notice: hits.length
            ? `ClinicalTrials.gov studies matching “${ctx.query}”.`
            : `No study title matched “${ctx.query}”.`,
          provenance: "live",
          live: true,
          updatedAt: new Date().toISOString(),
        };
      } catch (error) {
        const fallback = fromSignals(signals, this.sourceIds, 4, { topic: ctx.query, requireMatch: true });
        return {
          hits: fallback,
          notice: `ClinicalTrials.gov search failed (${error.message}).`,
          provenance: "seed",
          updatedAt: newestStamp(signals, this.sourceIds),
        };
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
      return "Current Starlink catalog size. This desk is an orbital snapshot, not a topic search.";
    },
    async live(_ctx, signals) {
      const fallback = fromSignals(signals, this.sourceIds, 6);
      try {
        const json = await getJson("https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json");
        const rows = Array.isArray(json) ? json : [];
        const newest = [...rows]
          .sort((a, b) => String(b.EPOCH || "").localeCompare(String(a.EPOCH || "")))
          .slice(0, 5)
          .map((obj) =>
            hit({
              title: obj.OBJECT_NAME || obj.NORAD_CAT_ID,
              url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
              why: `Epoch ${obj.EPOCH || "n/a"} · NORAD ${obj.NORAD_CAT_ID}`,
              meta: `${rows.length.toLocaleString("en-US")} Starlink objects in this pull`,
              source: "celestrak_starlink",
              badge: "Fleet snapshot",
            }),
          );
        if (rows.length) {
          newest.unshift(
            hit({
              title: `${rows.length.toLocaleString("en-US")} Starlink objects`,
              url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
              why: "Current GP catalog size",
              meta: "objects · live CelesTrak pull",
              source: "celestrak_starlink",
              badge: "Fleet snapshot",
            }),
          );
        }
        return {
          hits: newest.length ? newest.slice(0, 6) : fallback,
          notice: "Orbital catalog snapshot. Not filtered to the active topic.",
          provenance: "live",
          live: true,
          updatedAt: new Date().toISOString(),
          matchCount: rows.length,
        };
      } catch (error) {
        return {
          hits: fallback.map((row) => ({ ...row, badge: "Seed snapshot" })),
          notice: `CelesTrak live pull failed (${error.message}). Showing the committed seed.`,
          provenance: "seed",
          updatedAt: newestStamp(signals, this.sourceIds),
        };
      }
    },
  },
  {
    id: "macro",
    name: "Treasury / ECB / World Bank",
    cadence: "daily / periodic",
    archive: "authoritative macro series",
    endpoint: DEBT_PENNY_PAGE,
    sourceIds: ["treasury_debt_to_penny", "treasury_avg_rates", "ecb_data_api", "worldbank_gdp", "worldbank_gdp_usa"],
    act() {
      return "Latest debt, coupons, FX, and GDP — dollar figures, dates, and units from Fiscal Data.";
    },
    async live(_ctx, signals) {
      const hits = [];
      let liveOk = false;
      try {
        const penny = await getJson(DEBT_PENNY);
        const row = penny.data?.[0];
        if (row?.tot_pub_debt_out_amt) {
          liveOk = true;
          hits.push(
            hit({
              title: `US public debt ${fmtUsd(row.tot_pub_debt_out_amt)}`,
              url: DEBT_PENNY_PAGE,
              why: `${fullDollars(row.tot_pub_debt_out_amt)} total public debt outstanding on ${row.record_date}. Held by the public ${fmtUsd(row.debt_held_public_amt)} (${fullDollars(row.debt_held_public_amt)}). Intragovernmental ${fmtUsd(row.intragov_hold_amt)}.`,
              meta: `USD · as of ${row.record_date}`,
              source: "treasury_debt_to_penny",
              badge: "Debt to the penny",
            }),
          );
        }
      } catch {
        /* seed fallback below */
      }
      try {
        const outstanding = await getJson(DEBT_OUT);
        const rows = (outstanding.data || []).filter((row) => String(row.src_line_nbr) === "1" && row.debt_outstanding_amt).slice(0, 3);
        for (const row of rows) {
          liveOk = true;
          hits.push(
            hit({
              title: `FY${row.record_fiscal_year} debt outstanding ${fmtUsd(row.debt_outstanding_amt)}`,
              url: DEBT_OUT_PAGE,
              why: `Fiscal year-end public debt outstanding on ${row.record_date}: ${fullDollars(row.debt_outstanding_amt)}.`,
              meta: `USD · record date ${row.record_date} · FY${row.record_fiscal_year}`,
              source: "treasury_debt_outstanding",
              badge: "Debt outstanding",
            }),
          );
        }
      } catch {
        /* seed fallback below */
      }
      try {
        const rates = await getJson(AVG_RATES);
        const latest = rates.data?.[0]?.record_date;
        const wanted = ["Treasury Bills", "Treasury Notes", "Treasury Bonds", "Treasury Inflation-Protected Securities (TIPS)", "Treasury Floating Rate Notes (FRN)"];
        const latestRows = (rates.data || []).filter((row) => row.record_date === latest && row.avg_interest_rate_amt != null);
        const picked = wanted.map((name) => latestRows.find((row) => row.security_desc === name)).filter(Boolean);
        for (const row of (picked.length ? picked : latestRows).slice(0, 5)) {
          liveOk = true;
          const rate = Number(row.avg_interest_rate_amt);
          hits.push(
            hit({
              title: `${row.security_desc} ${rate.toFixed(3)}%`,
              url: RATES_PAGE,
              why: `Average interest rate ${rate.toFixed(3)}% on ${row.security_type_desc || "Treasury securities"} as of ${row.record_date}.`,
              meta: `percent · as of ${row.record_date}`,
              source: "treasury_avg_rates",
              badge: "Average coupon",
            }),
          );
        }
      } catch {
        /* seed fallback below */
      }
      const context = fromSignals(signals, ["ecb_data_api", "worldbank_gdp", "worldbank_gdp_usa", "treasury_debt_to_penny", "treasury_avg_rates"], 6)
        .filter((row) => !isPlaceholder(row.title));
      if (!hits.length) {
        return {
          hits: context,
          notice: context.length
            ? "Fiscal Data live pull failed. Showing seed figures that already carry units. Placeholder “debt outstanding 1…n” rows are omitted."
            : "Treasury figures are unavailable in this pull.",
          provenance: "seed",
          updatedAt: newestStamp(signals, this.sourceIds),
        };
      }
      return {
        hits: dedupeHits([...hits, ...context], 8),
        notice: "Live Fiscal Data prints with USD or percent and a record date. ECB and World Bank rows are from this pull. Not filtered to the story topic.",
        provenance: liveOk ? "live" : "seed",
        live: liveOk,
        updatedAt: new Date().toISOString(),
      };
    },
  },
];

export async function loadBulkDesk(desk, ctx, signals, index = null) {
  const entry = catalogEntry(index, desk.id);
  const base = {
    id: desk.id,
    name: desk.name,
    cadence: entry?.cadence || desk.cadence,
    archive: desk.archive,
    recordsLabel: formatRecords(entry) || desk.archive,
    records: Number(entry?.estimated_records) || null,
    inPull: (signals || []).filter((signal) => (desk.sourceIds || []).includes(signal.sourceId)).length,
    query: ctx.query,
    action: desk.act(ctx),
  };
  try {
    const payload = asPayload(await desk.live(ctx, signals));
    return {
      ...base,
      endpoint: payload.externalSearch || desk.endpoint,
      externalSearch: payload.externalSearch || null,
      hits: dedupeHits(payload.hits || [], 8),
      error: null,
      notice: payload.notice || null,
      provenance: payload.provenance || (payload.live ? "live" : "seed"),
      updatedAt: payload.updatedAt || newestStamp(signals, desk.sourceIds) || null,
      matchCount: payload.matchCount ?? null,
    };
  } catch (error) {
    return {
      ...base,
      endpoint: desk.endpoint,
      externalSearch: null,
      hits: dedupeHits(fromSignals(signals, desk.sourceIds || [], 6, { topic: ctx.query, requireMatch: true }), 6),
      error: null,
      notice: `This desk could not be read (${error.message || error}). Topic-matched seed rows are shown when they exist.`,
      provenance: "seed",
      updatedAt: newestStamp(signals, desk.sourceIds),
      matchCount: null,
    };
  }
}

export async function loadAllBulkDesks(digest, signals, options = {}) {
  const auto = extractBulkContext(digest, signals);
  const override = String(options.query ?? bulkQueryOverride ?? "").trim();
  const known = auto.suggestions.some((row) => norm(row.query) === norm(override));
  const ctx = override
    ? {
        ...auto,
        query: clip(override, 80),
        matchQuery: known ? researchPhrase(override) : clip(override, 80),
        custom: !known,
      }
    : auto;
  const index = await loadBulkIndex();
  const desks = await Promise.all(BULK_DESKS.map((desk) => loadBulkDesk(desk, ctx, signals, index)));
  return { ctx, desks, fetchedAt: new Date().toISOString(), catalogGeneratedAt: index?.generated_at || null };
}
