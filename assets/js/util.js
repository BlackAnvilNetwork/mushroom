import {
  isAllowedFutureCountdown,
  MAX_FUTURE_CLOCK_SKEW_MS,
  parseTimestampMs,
  sanitizeSignalTimestamp,
} from "./signal-hygiene.js";

/** Shared helpers for the static Mushroom explorer. No build step. */

export const UA =
  "MushroomAggregator/0.1 (newsmash; admin@newsmash.github.io)";

const NODE = typeof window === "undefined";

/**
 * Endpoints that cannot succeed from an HTTPS static page.
 * Mixed-content HTTP and CORS-blocked third parties stay on the committed snapshot.
 * Seed tooling runs in Node and is not blocked.
 */
const BROWSER_BLOCKED_PREFIXES = [
  "http://api.open-notify.org/",
  "https://www.federalregister.gov/documents/current.rss",
  // Legacy GET-only EU funding adapter; the Grants desk POSTs elsewhere on this host.
  "https://api.tech.ec.europa.eu/search-api/prod/rest/search?apiKey=SEDIA&text=***&pageSize=50",
  "https://api.crossref.org/funders",
  "https://api.crossref.org/members",
  "https://api.crossref.org/journals",
  "https://gtr.ukri.org/",
  "https://data.sec.gov/submissions/",
  "https://api.spacexdata.com/",
  "https://api.coingecko.com/api/v3/exchanges",
  "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=25&page=2",
  "https://api.coingecko.com/api/v3/nfts/",
  "https://api.coingecko.com/api/v3/coins/bitcoin/market_chart",
  "https://api.coingecko.com/api/v3/coins/ethereum/market_chart",
  "https://www.theregister.com/headlines.atom",
  "https://www.nasa.gov/rss/",
  "https://api.worldbank.org/",
  "https://www.openml.org/",
  "https://api.figshare.com/",
  "https://api.tidesandcurrents.noaa.gov/",
  "https://data.humdata.org/",
  "https://data.gdeltproject.org/gdeltv2/masterfilelist.txt",
  "https://api.artic.edu/",
  "https://crt.sh/",
  "https://musicbrainz.org/ws/",
  "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink",
];

export function isBrowserBlocked(url) {
  if (NODE) return false;
  const value = String(url || "");
  if (!value) return false;
  if (typeof location !== "undefined" && location.protocol === "https:" && value.startsWith("http://")) return true;
  return BROWSER_BLOCKED_PREFIXES.some((prefix) => value.startsWith(prefix));
}

if (!NODE && typeof window !== "undefined" && !window.__mushroomFetchGuard) {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url || "";
    if (isBrowserBlocked(target)) {
      return Promise.reject(new TypeError("snapshot-only"));
    }
    return nativeFetch(input, init);
  };
  window.__mushroomFetchGuard = true;
}

export const PILLARS = [
  { id: "business", label: "Business", catalog: "business" },
  { id: "tech", label: "Tech / AI", catalog: "technology_ai_startups_oss" },
  { id: "markets", label: "Markets / Crypto", catalog: "finance_macro_crypto" },
  { id: "trending", label: "Trending", catalog: "trending_news_social" },
  { id: "world", label: "World / Earth", catalog: "world_weather_earth_space_infra" },
  { id: "jobs", label: "Jobs", catalog: "jobs_grants_opportunity" },
];

export const PILLAR_BY_ID = Object.fromEntries(PILLARS.map((p) => [p.id, p]));

const REQUIRED = [
  "id",
  "title",
  "summary",
  "category",
  "source",
  "url",
  "timestamp",
  "metrics",
  "tags",
  "soundByte",
];

export function clip(value, max) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trim()}…`;
}

export function stripHtml(value) {
  return String(value ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    for (const key of [...parsed.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref_src$|igshid$)/i.test(key)) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return raw;
  }
}

export function toIso(value) {
  if (value == null || value === "") return new Date().toISOString();
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  }
  const text = String(value).trim();
  if (/^\d{10,13}$/.test(text)) return toIso(Number(text));
  const date = new Date(text);
  if (!Number.isNaN(date.getTime())) return date.toISOString();
  const mdy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    const date2 = new Date(Date.UTC(Number(mdy[3]), Number(mdy[1]) - 1, Number(mdy[2])));
    if (!Number.isNaN(date2.getTime())) return date2.toISOString();
  }
  return new Date().toISOString();
}

export async function makeId(sourceId, key) {
  const data = new TextEncoder().encode(`${sourceId}|${key}`);
  const digest = await crypto.subtle.digest("SHA-1", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function fetchText(url, { timeout = 22000, headers = {} } = {}) {
  if (isBrowserBlocked(url)) {
    const error = new Error("snapshot-only");
    error.snapshotOnly = true;
    throw error;
  }
  const requestHeaders = {
    Accept: "application/json, application/xml, text/xml, text/csv, text/plain, */*",
    ...headers,
  };
  if (NODE) requestHeaders["User-Agent"] = headers["User-Agent"] || UA;
  const response = await fetch(url, {
    headers: requestHeaders,
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`);
    error.status = response.status;
    error.retryAfter = response.headers?.get?.("retry-after") || null;
    throw error;
  }
  const text = await response.text();
  return text.replace(/^\uFEFF/, "");
}

export async function fetchJson(url, options) {
  const text = await fetchText(url, options);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Response was not JSON");
  }
}

export function parseFeed(xml) {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  return blocks
    .map((block) => {
      const title = stripHtml(tagText(block, "title"));
      const link = feedLink(block);
      const date =
        tagText(block, "pubDate") ||
        tagText(block, "updated") ||
        tagText(block, "published") ||
        tagText(block, "dc:date") ||
        tagText(block, "date");
      const summary = clip(
        stripHtml(
          tagText(block, "description") ||
            tagText(block, "summary") ||
            tagText(block, "content") ||
            "",
        ),
        280,
      );
      return { title, link, date, summary };
    })
    .filter((item) => item.title);
}

function tagText(block, name) {
  const pattern = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i");
  const match = block.match(pattern);
  if (!match) return "";
  return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

function feedLink(block) {
  const explicit = tagText(block, "link");
  if (explicit && /^https?:/i.test(stripHtml(explicit))) return stripHtml(explicit);
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)];
  let fallback = "";
  for (const match of links) {
    const attrs = match[1];
    const href = attrs.match(/href=["']([^"']+)["']/i);
    if (!href) continue;
    const rel = attrs.match(/rel=["']([^"']+)["']/i);
    if (rel && /alternate/i.test(rel[1])) return decodeXml(href[1]);
    if (!fallback && !(rel && /self/i.test(rel[1]))) fallback = href[1];
  }
  if (fallback) return decodeXml(fallback);
  const guid = tagText(block, "guid") || tagText(block, "id");
  return /^https?:/i.test(guid) ? guid : "";
}

function decodeXml(value) {
  return stripHtml(value);
}

export function fmtUsd(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  const abs = Math.abs(number);
  const sign = number < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1000) return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })}`;
}

export function fmtCompact(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  const abs = Math.abs(number);
  if (abs >= 1e9) return `${(number / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(number / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(number / 1e3).toFixed(1)}k`;
  return number.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

export function fmtPct(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  const sign = number > 0 ? "+" : "";
  return `${sign}${number.toFixed(digits)}%`;
}

export function fmtAge(iso, now = Date.now()) {
  const ts = parseTimestampMs(iso);
  if (ts === null) return "";
  const rawDelta = now - ts;
  if (rawDelta < -60_000) {
    const aheadMs = Math.abs(rawDelta);
    const aheadHr = Math.round(aheadMs / 3_600_000);
    if (aheadHr < 48) return `in ${Math.max(1, aheadHr)}h`;
    const aheadDay = Math.round(aheadHr / 24);
    if (aheadDay <= 366) return `in ${aheadDay}d`;
    return "scheduled";
  }
  const delta = Math.max(0, rawDelta);
  const min = Math.round(delta / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 36) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  return `${day}d ago`;
}

export function fmtClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function daysAgoIso(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function utcParts(date) {
  return {
    y: date.getUTCFullYear(),
    m: String(date.getUTCMonth() + 1).padStart(2, "0"),
    d: String(date.getUTCDate()).padStart(2, "0"),
  };
}

const SOURCE_PRIOR = {
  usgs_all_day: 0.92,
  usgs_sig_month: 0.9,
  usgs_m45_month: 0.88,
  quake_emsc: 0.86,
  nws_alerts: 0.84,
  gdacs_api: 0.8,
  gdelt_events_15m: 0.91,
  volcano_usgs: 0.78,
  swpc_alerts: 0.74,
  cisa_kev: 0.88,
  nvd_cves_recent: 0.8,
  coingecko_global: 0.8,
  coingecko_markets: 0.76,
  alternative_fng: 0.82,
  defillama_protocols: 0.7,
  binance_vision_ticker24: 0.68,
  binance_ticker24: 0.68,
  hn_algolia_front: 0.78,
  hn_top: 0.76,
  bsky_trends: 0.74,
  wiki_top_pageviews: 0.7,
  fedreg_docs: 0.72,
  sec_submissions_apple: 0.7,
  sec_current_atom: 0.74,
  treasury_debt_to_penny: 0.77,
  eurostat_hicp: 0.75,
  yc_companies: 0.62,
  hf_models_trending: 0.68,
  hf_daily_papers: 0.66,
  github_search_new: 0.64,
  bbc_world_rss: 0.8,
  guardian_world_rss: 0.78,
  openalex_ai_concepts: 0.7,
};

export function scoreItem(item, now = Date.now()) {
  const ts = parseTimestampMs(item.timestamp);
  let recency;
  if (ts === null) {
    recency = Math.exp(-72 / 36);
  } else if (ts > now + MAX_FUTURE_CLOCK_SKEW_MS && !isAllowedFutureCountdown(item, now)) {
    // Never award peak recency to synthetic/ahead-of-print future timestamps
    recency = 0.05;
  } else {
    const ageH = Math.max(0, (now - ts) / 36e5);
    recency = Math.exp(-ageH / 36);
  }
  const metrics = item.metrics || {};
  let magnitude = 0.38;
  if (typeof metrics.magnitude === "number") magnitude = Math.min(1, metrics.magnitude / 7.5);
  else if (typeof metrics.goldstein === "number") {
    magnitude = Math.min(1, (Math.abs(metrics.goldstein) / 10) * 0.7 + Math.min(1, (metrics.articles || 0) / 40) * 0.3);
  } else if (typeof metrics.change_pct === "number") magnitude = Math.min(1, Math.abs(metrics.change_pct) / 12);
  else if (typeof metrics.points === "number") magnitude = Math.min(1, metrics.points / 400);
  else if (typeof metrics.severity_rank === "number") magnitude = metrics.severity_rank;
  else if (metrics.alert) magnitude = 0.86;
  else if (typeof metrics.views === "number") magnitude = Math.min(1, metrics.views / 400000);
  else if (typeof metrics.tvl_usd === "number") magnitude = Math.min(1, Math.log10(metrics.tvl_usd + 1) / 12);
  const prior = SOURCE_PRIOR[item.sourceId] ?? 0.55;
  const score = 0.48 * recency + 0.22 * prior + 0.3 * magnitude;
  return Math.round(Math.min(1, Math.max(0, score)) * 1000) / 1000;
}

export async function materialize(adapter, rawItems, fetchedAt = new Date().toISOString()) {
  const now = Date.now();
  const seen = new Set();
  const out = [];
  for (const raw of rawItems || []) {
    if (!raw || !raw.title) continue;
    const url = canonicalUrl(raw.url || "");
    const key = raw.key || url || raw.title;
    const id = await makeId(adapter.id, key);
    if (seen.has(id)) continue;
    seen.add(id);
    const summary = clip(raw.summary || raw.title, 280);
    // Keep the full description for the Inspector Drawer when the card summary had to be clipped.
    const fullDetail = stripHtml(String(raw.detail || raw.summary || "")).replace(/\s+/g, " ").trim();
    const detail = fullDetail.length > summary.length && fullDetail !== summary ? clip(fullDetail, 2400) : "";
    const item = {
      id,
      title: clip(raw.title, 220),
      summary,
      ...(detail ? { detail } : {}),
      soundByte: clip(raw.soundByte || summary, 220),
      category: adapter.categoryLabel,
      categoryId: adapter.categoryId,
      source: adapter.name,
      sourceId: adapter.id,
      ...(adapter.language ? { language: adapter.language } : {}),
      ...(adapter.providerFamily ? { providerFamily: adapter.providerFamily } : {}),
      url,
      timestamp: sanitizeSignalTimestamp(toIso(raw.timestamp), now, {
        sourceId: adapter.id,
        fetchedAt,
      }).timestamp || fetchedAt,
      metrics: raw.metrics || {},
      tags: [...new Set((raw.tags || []).map((tag) => clip(tag, 32)).filter(Boolean))].slice(0, 8),
      kind: raw.kind || adapter.kind || "article",
      geo: raw.geo || null,
      fetchedAt,
      delivery: adapter.delivery || "browser_direct",
      ttlMinutes: adapter.ttlMinutes,
    };
    item.baseScore = scoreItem(item, now);
    item.score = item.baseScore;
    for (const field of REQUIRED) {
      if (item[field] == null || (field === "tags" && !Array.isArray(item.tags))) {
        throw new Error(`Signal missing ${field}`);
      }
    }
    out.push(item);
  }
  return out;
}

const STOP = new Set(
  "a,an,the,and,or,of,to,in,on,for,with,from,by,at,as,is,are,was,were,be,this,that,it,its,new,after,over,into,about,how,what,why,who".split(","),
);

export function applyClusterBoost(signals, nowMs = Date.now()) {
  const tokens = signals.map((signal) => {
    const words = signal.title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3 && !STOP.has(word));
    return new Set(words);
  });
  const index = new Map();
  for (let i = 0; i < tokens.length; i += 1) {
    for (const word of tokens[i]) {
      const bucket = index.get(word);
      if (bucket) bucket.push(i);
      else index.set(word, [i]);
    }
  }
  const boosts = new Array(signals.length).fill(0);
  const effectiveNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  for (let i = 0; i < signals.length; i += 1) {
    if (tokens[i].size < 2) continue;
    const tsMs = parseTimestampMs(signals[i]?.timestamp);
    if (tsMs === null) continue;
    if (tsMs > effectiveNow + MAX_FUTURE_CLOCK_SKEW_MS && !isAllowedFutureCountdown(signals[i], effectiveNow)) continue;
    if (effectiveNow - tsMs > 72 * 3_600_000) continue;
    const seen = new Set();
    const candidates = [];
    for (const word of tokens[i]) {
      for (const j of index.get(word) || []) {
        if (j === i || seen.has(j)) continue;
        seen.add(j);
        candidates.push(j);
      }
    }
    candidates.sort((a, b) => a - b);
    let matches = 0;
    for (const j of candidates) {
      if (signals[i].sourceId === signals[j].sourceId || tokens[j].size < 2) continue;
      let shared = 0;
      for (const word of tokens[i]) {
        if (tokens[j].has(word)) shared += 1;
      }
      if (shared >= 3) matches += 1;
      if (matches >= 3) break;
    }
    boosts[i] = Math.min(0.12, matches * 0.04);
  }
  for (let i = 0; i < signals.length; i += 1) {
    const base = signals[i].baseScore ?? signals[i].score ?? 0;
    signals[i].baseScore = base;
    signals[i].score = Math.round(Math.min(1, base + boosts[i]) * 1000) / 1000;
  }
  return signals;
}

function urlDedupeKey(url) {
  const canon = canonicalUrl(url);
  if (!canon) return "";
  try {
    const parsed = new URL(canon);
    if ((parsed.pathname === "/" || parsed.pathname === "") && !parsed.search) return "";
    return `${parsed.host}${parsed.pathname}${parsed.search}`.replace(/\/$/, "").toLowerCase();
  } catch {
    return "";
  }
}

function quakeClusterKey(signal) {
  if (!/usgs_|quake_|emsc/.test(signal.sourceId || "")) return "";
  const mag = Number(signal.metrics?.magnitude);
  if (!Number.isFinite(mag)) return "";
  const lat = Number(signal.geo?.lat);
  const lon = Number(signal.geo?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "";
  const day = String(signal.timestamp || "").slice(0, 10);
  const places = mag >= 6 ? 0 : 1;
  return `q|${mag.toFixed(1)}|${lat.toFixed(places)}|${lon.toFixed(places)}|${day}`;
}

function alertClusterKey(signal) {
  if (!/nws_|gdacs/.test(signal.sourceId || "")) return "";
  const title = String(signal.title || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (title.length < 12) return "";
  return `a|${title.slice(0, 140)}`;
}

export function dedupeSignals(signals) {
  const byId = new Map();
  for (const signal of signals) {
    const prev = byId.get(signal.id);
    if (!prev || signal.score > prev.score) byId.set(signal.id, signal);
  }
  const ranked = [...byId.values()].sort((a, b) => (b.score || 0) - (a.score || 0) || String(a.sourceId).localeCompare(String(b.sourceId)));
  const seenUrl = new Set();
  const seenQuake = new Set();
  const seenAlert = new Set();
  const out = [];
  for (const signal of ranked) {
    const urlKey = urlDedupeKey(signal.url);
    if (urlKey) {
      if (seenUrl.has(urlKey)) continue;
      seenUrl.add(urlKey);
    }
    const quakeKey = quakeClusterKey(signal);
    if (quakeKey) {
      if (seenQuake.has(quakeKey)) continue;
      seenQuake.add(quakeKey);
    }
    const alertKey = alertClusterKey(signal);
    if (alertKey) {
      if (seenAlert.has(alertKey)) continue;
      seenAlert.add(alertKey);
    }
    out.push(signal);
  }
  return out;
}

export function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return "unknown";
  }
}

export function hostLimit(host) {
  if (host.includes("coingecko") || host.includes("sec.gov") || host.includes("ashbyhq") || host.includes("lever.co")) {
    return 1;
  }
  return 2;
}

export async function mapPool(items, worker, { concurrency = 4 } = {}) {
  const hostActive = new Map();
  const waiting = [];
  let cursor = 0;
  const results = new Array(items.length);

  function acquire(host) {
    const limit = hostLimit(host);
    if ((hostActive.get(host) || 0) < limit) {
      hostActive.set(host, (hostActive.get(host) || 0) + 1);
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push({ host, resolve }));
  }

  function release(host) {
    hostActive.set(host, (hostActive.get(host) || 0) - 1);
    const index = waiting.findIndex((entry) => entry.host === host);
    if (index >= 0 && (hostActive.get(host) || 0) < hostLimit(host)) {
      const [entry] = waiting.splice(index, 1);
      hostActive.set(host, (hostActive.get(host) || 0) + 1);
      entry.resolve();
    }
  }

  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      const host = hostOf(item.url || "");
      await acquire(host);
      try {
        results[index] = await worker(item, index);
      } finally {
        release(host);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => run()));
  return results;
}

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
