/**
 * Mushroom PR A — Pure Deterministic Publisher-Family & Starter Entity Registry
 *
 * Design contract (Lean 4 compatible):
 * - 100% pure, deterministic, side-effect-free ES module.
 * - Canonical publisher-family resolution (mirrors data/publisher-families.json) with eTLD+1 fallback.
 * - Starter ISO country registry, major crypto/macro asset aliases, and canonical CVE/GHSA extractors.
 */

import { sanitizeSignalUrl } from "./signal-hygiene.js";

/** Common two-label public suffixes for deterministic eTLD+1 extraction. */
const TWO_PART_SUFFIXES = new Set([
  "co.uk", "org.uk", "gov.uk", "ac.uk", "me.uk",
  "com.au", "net.au", "org.au", "gov.au",
  "co.jp", "ne.jp", "or.jp", "go.jp",
  "co.nz", "org.nz", "govt.nz",
  "com.br", "org.br", "gov.br",
  "gc.ca", "co.za", "co.in", "com.mx", "com.cn", "com.tw", "com.hk", "com.sg",
  "europa.eu",
]);

/** Canonical publisher-family map (kept in 1:1 parity with data/publisher-families.json). */
export const DEFAULT_PUBLISHER_FAMILIES = Object.freeze({
  sourceIdPrefixes: Object.freeze({
  "usgs_": "usgs",
  "quake_emsc": "emsc",
  "emsc_": "emsc",
  "hn_": "hackernews",
  "news_hn_": "hackernews",
  "nws_": "noaa",
  "noaa_": "noaa",
  "swpc_": "noaa",
  "news_noaa": "noaa",
  "cisa_": "cisa",
  "nvd_": "nvd",
  "euvd_": "euvd",
  "cccs_": "cccs",
  "osv_": "osv",
  "msrc_": "microsoft",
  "sec_": "sec",
  "fedreg_": "fedreg",
  "openfda_": "fda",
  "cdc_": "cdc",
  "treasury_": "treasury",
  "bls_": "bls",
  "ecb_": "ecb",
  "who_": "who",
  "worldbank_": "worldbank",
  "nasa_": "nasa",
  "news_nasa_": "nasa",
  "gdacs_": "gdacs",
  "open_meteo": "openmeteo",
  "celestrak_": "celestrak",
  "spacedevs_": "spacedevs",
  "ll2_": "spacedevs",
  "binance_": "binance",
  "coinbase_": "coinbase",
  "kraken_": "kraken",
  "gemini_": "gemini",
  "bitstamp_": "bitstamp",
  "deribit_": "deribit",
  "okx_": "okx",
  "coingecko_": "coingecko",
  "coinlore_": "coinlore",
  "defillama_": "defillama",
  "news_euronews_": "euronews",
  "pbs_": "pbs",
  "ars_": "arstechnica",
  "mit_tech_": "mittechreview",
  "mit_tr_": "mittechreview",
  "news_techcrunch_": "techcrunch",
  "techcrunch_": "techcrunch",
  "lobsters": "lobsters",
  "news_register_": "theregister",
  "theregister_": "theregister",
  "news_verge_": "theverge",
  "theverge_": "theverge",
  "verge_": "theverge",
  "remotive": "remotive",
  "jobicy": "jobicy",
  "mastodon_": "mastodon",
  "wiki_trend_": "wikipedia",
  "wikipedia_": "wikipedia",
  "hf_": "huggingface",
  "github_": "github",
  "reuters": "reuters",
  "news_reuters": "reuters",
  "bbc_": "bbc",
  "news_bbc": "bbc",
  "guardian_": "guardian",
  "news_guardian": "guardian",
  "nyt_": "nytimes",
  "nytimes_": "nytimes",
  "bloomberg": "bloomberg",
  "ft_": "ft",
  "ap_": "ap",
  "aljazeera": "aljazeera",
  "coindesk": "coindesk",
  "cointelegraph": "cointelegraph",
  "reddit_": "reddit",
  "bluesky": "bluesky",
  "bsky_": "bluesky",
  "lemmy_": "lemmy",
  "news_wired_": "wired",
  "wired_": "wired",
  "news_un_": "un",
  "gdelt": "gdelt",
  "polymarket": "polymarket",
  "metaculus": "metaculus",
  "manifold": "manifold",
  "kalshi": "kalshi",
  "volcano_usgs": "usgs"
}),
  domainToFamily: Object.freeze({
  "reuters.com": "reuters",
  "bbc.co.uk": "bbc",
  "bbc.com": "bbc",
  "theguardian.com": "guardian",
  "nytimes.com": "nytimes",
  "bloomberg.com": "bloomberg",
  "ft.com": "ft",
  "apnews.com": "ap",
  "aljazeera.com": "aljazeera",
  "usgs.gov": "usgs",
  "emsc-csem.org": "emsc",
  "noaa.gov": "noaa",
  "weather.gov": "noaa",
  "cisa.gov": "cisa",
  "nist.gov": "nvd",
  "enisa.europa.eu": "euvd",
  "coindesk.com": "coindesk",
  "cointelegraph.com": "cointelegraph",
  "ycombinator.com": "hackernews",
  "reddit.com": "reddit",
  "mastodon.social": "mastodon",
  "bsky.app": "bluesky",
  "theverge.com": "theverge",
  "arstechnica.com": "arstechnica",
  "technologyreview.com": "mittechreview",
  "techcrunch.com": "techcrunch",
  "theregister.com": "theregister",
  "lobste.rs": "lobsters",
  "euronews.com": "euronews",
  "pbs.org": "pbs",
  "sec.gov": "sec",
  "federalregister.gov": "fedreg",
  "fda.gov": "fda",
  "cdc.gov": "cdc",
  "treasury.gov": "treasury",
  "bls.gov": "bls",
  "ecb.europa.eu": "ecb",
  "who.int": "who",
  "worldbank.org": "worldbank",
  "nasa.gov": "nasa",
  "gdacs.org": "gdacs",
  "wikipedia.org": "wikipedia",
  "wikimedia.org": "wikipedia",
  "huggingface.co": "huggingface",
  "github.com": "github",
  "binance.com": "binance",
  "binance.us": "binance",
  "remotive.com": "remotive",
  "jobicy.com": "jobicy",
  "wired.com": "wired",
  "un.org": "un",
  "polymarket.com": "polymarket",
  "metaculus.com": "metaculus",
  "manifold.markets": "manifold",
  "kalshi.com": "kalshi"
}),
});

/**
 * Extract eTLD+1 registrable domain from a URL or hostname string.
 *
 * @param {string | null | undefined} urlOrHost
 * @returns {string | null}
 */
export function extractEtldPlusOne(urlOrHost) {
  if (typeof urlOrHost !== "string") return null;
  let host = urlOrHost.trim().toLowerCase();
  if (!host) return null;
  if (/^https?:\/\//i.test(host)) {
    const clean = sanitizeSignalUrl(host);
    if (!clean) return null;
    host = new URL(clean).hostname.toLowerCase();
  }
  host = host.replace(/^www\./, "").replace(/\.$/, "");
  if (!host || !host.includes(".")) return null;
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return null;
  const last2 = parts.slice(-2).join(".");
  if (TWO_PART_SUFFIXES.has(last2) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return last2;
}

/**
 * Resolve canonical publisher family for a signal to prevent single-publisher mirror
 * inflation (e.g., 4 USGS feeds, 5 HN feeds, 3 Verge feeds, 2 Binance feeds).
 *
 * Resolution order:
 * 1. Longest matching `sourceIdPrefixes` entry on `signal.sourceId`
 * 2. `domainToFamily` match on URL eTLD+1 (or hostname)
 * 3. Fallback to URL eTLD+1 (if valid HTTP URL)
 * 4. Fallback to normalized `sourceId` or `source`
 *
 * @param {{ sourceId?: string, source?: string, url?: string | null } | null | undefined} signal
 * @param {{ sourceIdPrefixes?: Record<string, string>, domainToFamily?: Record<string, string> }} [familyMap]
 * @returns {string}
 */
export function resolvePublisherFamily(signal, familyMap = DEFAULT_PUBLISHER_FAMILIES) {
  if (!signal || typeof signal !== "object") return "unknown";
  const srcId = String(signal.sourceId || "").trim().toLowerCase();
  const prefixes = familyMap?.sourceIdPrefixes || DEFAULT_PUBLISHER_FAMILIES.sourceIdPrefixes;
  const domains = familyMap?.domainToFamily || DEFAULT_PUBLISHER_FAMILIES.domainToFamily;

  if (srcId) {
    // Exact match first, then longest prefix match
    if (prefixes[srcId]) return prefixes[srcId];
    let bestPrefix = "";
    let bestFam = null;
    for (const [prefix, fam] of Object.entries(prefixes)) {
      if (srcId.startsWith(prefix) && prefix.length > bestPrefix.length) {
        bestPrefix = prefix;
        bestFam = fam;
      }
    }
    if (bestFam) return bestFam;
  }

  const etld = extractEtldPlusOne(signal.url);
  if (etld) {
    if (domains[etld]) return domains[etld];
    // Also check two-part suffix match like europa.eu -> enisa.europa.eu
    const cleanUrl = sanitizeSignalUrl(signal.url);
    if (cleanUrl) {
      const host = new URL(cleanUrl).hostname.toLowerCase().replace(/^www\./, "");
      if (domains[host]) return domains[host];
    }
    return etld;
  }

  if (srcId) return srcId;
  const srcName = String(signal.source || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return srcName || "unknown";
}

/** Starter ISO-3166-1 alpha-2 country alias lookup. */
export const COUNTRY_ALIASES = Object.freeze({
  "us": "US", "usa": "US", "u.s.": "US", "u.s.a.": "US", "united states": "US", "america": "US",
  "uk": "GB", "u.k.": "GB", "gb": "GB", "britain": "GB", "great britain": "GB", "united kingdom": "GB",
  "ca": "CA", "canada": "CA",
  "cn": "CN", "china": "CN", "prc": "CN",
  "ru": "RU", "russia": "RU", "russian federation": "RU",
  "ua": "UA", "ukraine": "UA",
  "jp": "JP", "japan": "JP",
  "de": "DE", "germany": "DE",
  "fr": "FR", "france": "FR",
  "in": "IN", "india": "IN",
  "au": "AU", "australia": "AU",
  "br": "BR", "brazil": "BR",
  "il": "IL", "israel": "IL",
  "ir": "IR", "iran": "IR",
  "kr": "KR", "south korea": "KR",
  "kp": "KP", "north korea": "KP",
  "tw": "TW", "taiwan": "TW",
  "mx": "MX", "mexico": "MX",
  "sa": "SA", "saudi arabia": "SA",
  "tr": "TR", "turkey": "TR", "turkiye": "TR",
  "it": "IT", "italy": "IT",
  "es": "ES", "spain": "ES",
  "nl": "NL", "netherlands": "NL",
  "ch": "CH", "switzerland": "CH",
  "se": "SE", "sweden": "SE",
  "no": "NO", "norway": "NO",
  "pl": "PL", "poland": "PL",
  "id": "ID", "indonesia": "ID",
  "ph": "PH", "philippines": "PH",
  "cl": "CL", "chile": "CL",
  "nz": "NZ", "new zealand": "NZ",
  "za": "ZA", "south africa": "ZA",
  "eg": "EG", "egypt": "EG",
  "ng": "NG", "nigeria": "NG",
  "ar": "AR", "argentina": "AR",
  "sg": "SG", "singapore": "SG",
  "hk": "HK", "hong kong": "HK",
  "ae": "AE", "uae": "AE", "united arab emirates": "AE",
});

/** Starter crypto & macro asset alias lookup. */
export const ASSET_ALIASES = Object.freeze({
  "btc": "BTC", "bitcoin": "BTC", "xbt": "BTC",
  "eth": "ETH", "ethereum": "ETH", "ether": "ETH",
  "sol": "SOL", "solana": "SOL",
  "xrp": "XRP", "ripple": "XRP",
  "ada": "ADA", "cardano": "ADA",
  "doge": "DOGE", "dogecoin": "DOGE",
  "avax": "AVAX", "avalanche": "AVAX",
  "link": "LINK", "chainlink": "LINK",
  "dot": "DOT", "polkadot": "DOT",
  "bnb": "BNB", "binance coin": "BNB",
  "usdt": "USDT", "tether": "USDT",
  "usdc": "USDC",
  "spx": "SPX", "s&p 500": "SPX", "s&p500": "SPX",
  "ndx": "NDX", "nasdaq": "NDX", "nasdaq 100": "NDX",
  "dji": "DJI", "dow jones": "DJI",
  "dxy": "DXY", "us dollar index": "DXY",
  "xau": "XAU", "gold": "XAU",
  "wti": "WTI", "crude oil": "WTI",
  "us10y": "US10Y", "10-year treasury": "US10Y",
  "vix": "VIX",
});

/**
 * Resolve a single country alias or ISO code to its canonical ISO-3166-1 alpha-2 code.
 *
 * @param {string | null | undefined} nameOrCode
 * @returns {string | null}
 */
export function resolveCountry(nameOrCode) {
  if (typeof nameOrCode !== "string") return null;
  const key = nameOrCode.trim().toLowerCase();
  return COUNTRY_ALIASES[key] || null;
}

/**
 * Resolve a crypto or macro asset name/ticker to its canonical ticker symbol.
 *
 * @param {string | null | undefined} nameOrTicker
 * @returns {string | null}
 */
export function resolveAsset(nameOrTicker) {
  if (typeof nameOrTicker !== "string") return null;
  const key = nameOrTicker.trim().toLowerCase();
  return ASSET_ALIASES[key] || null;
}

/**
 * Extract canonical CVE (`CVE-YYYY-NNNN+`) and GHSA (`GHSA-xxxx-xxxx-xxxx`) identifiers.
 * Returns sorted, deduplicated arrays.
 *
 * @param {string | null | undefined} text
 * @returns {{ cves: string[], ghsas: string[] }}
 */
export function extractVulnerabilityIds(text) {
  if (typeof text !== "string" || !text) return { cves: [], ghsas: [] };
  const cveMatches = text.match(/\bCVE-\d{4}-\d{4,}\b/gi) || [];
  const ghsaMatches = text.match(/\bGHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}\b/gi) || [];
  const cves = [...new Set(cveMatches.map((m) => m.toUpperCase()))].sort();
  const ghsas = [...new Set(ghsaMatches.map((m) => "GHSA-" + m.slice(5).toLowerCase()))].sort();
  return { cves, ghsas };
}

/**
 * Extract canonical entities (CVEs, GHSAs, countries, assets) from a signal.
 *
 * @param {{ title?: string, summary?: string, symbol?: string, geo?: { country?: string } } | null | undefined} signal
 * @returns {{ cves: string[], ghsas: string[], countries: string[], assets: string[] }}
 */
export function extractCanonicalEntities(signal) {
  if (!signal || typeof signal !== "object") {
    return { cves: [], ghsas: [], countries: [], assets: [] };
  }
  const text = `${signal.title || ""} ${signal.summary || ""}`;
  const { cves, ghsas } = extractVulnerabilityIds(text);

  const countriesSet = new Set();
  if (signal.geo?.country) {
    const c = resolveCountry(signal.geo.country);
    if (c) countriesSet.add(c);
  }
  const lower = text.toLowerCase();
  for (const [alias, iso] of Object.entries(COUNTRY_ALIASES)) {
    if (alias.length <= 2) continue; // Avoid 2-letter ambiguity in free text (e.g. "in", "no", "it", "us")
    const re = new RegExp(`\\b${alias.replace(/[.]/g, "\\.")}\\b`, "i");
    if (re.test(lower)) countriesSet.add(iso);
  }

  const assetsSet = new Set();
  if (signal.symbol) {
    const a = resolveAsset(signal.symbol);
    if (a) assetsSet.add(a);
  }
  for (const [alias, sym] of Object.entries(ASSET_ALIASES)) {
    if (alias === "link" || alias === "dot" || alias === "sol") {
      // Require uppercase ticker match for common English words
      const reUpper = new RegExp(`\\b${alias.toUpperCase()}\\b`);
      if (reUpper.test(text)) assetsSet.add(sym);
      continue;
    }
    const re = new RegExp(`\\b${alias.replace(/[&]/g, "\\&")}\\b`, "i");
    if (re.test(text)) assetsSet.add(sym);
  }

  return {
    cves,
    ghsas,
    countries: [...countriesSet].sort(),
    assets: [...assetsSet].sort(),
  };
}
