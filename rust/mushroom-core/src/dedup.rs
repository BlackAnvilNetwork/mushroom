use std::collections::BTreeMap;

use crate::ranking::compare_ranked;
use crate::timestamp::{extract_http_host, is_valid_http_url};
use crate::types::{ProcessedSignal, SignalInput};

/// Common two-label public suffixes for deterministic eTLD+1 extraction (1:1 with entity-registry.js).
const TWO_PART_SUFFIXES: &[&str] = &[
    "co.uk", "org.uk", "gov.uk", "ac.uk", "me.uk",
    "com.au", "net.au", "org.au", "gov.au",
    "co.jp", "ne.jp", "or.jp", "go.jp",
    "co.nz", "org.nz", "govt.nz",
    "com.br", "org.br", "gov.br",
    "gc.ca", "co.za", "co.in", "com.mx", "com.cn", "com.tw", "com.hk", "com.sg",
    "europa.eu",
];

/// Longest-first prefix table mirrored 1:1 from data/publisher-families.json.
const SOURCE_ID_PREFIXES: &[(&str, &str)] = &[
    ("news_techcrunch_", "techcrunch"),
    ("news_euronews_", "euronews"),
    ("news_register_", "theregister"),
    ("news_guardian", "guardian"),
    ("cointelegraph", "cointelegraph"),
    ("theregister_", "theregister"),
    ("news_reuters", "reuters"),
    ("volcano_usgs", "usgs"),
    ("techcrunch_", "techcrunch"),
    ("news_verge_", "theverge"),
    ("wiki_trend_", "wikipedia"),
    ("news_wired_", "wired"),
    ("quake_emsc", "emsc"),
    ("worldbank_", "worldbank"),
    ("news_nasa_", "nasa"),
    ("open_meteo", "openmeteo"),
    ("celestrak_", "celestrak"),
    ("spacedevs_", "spacedevs"),
    ("coingecko_", "coingecko"),
    ("defillama_", "defillama"),
    ("wikipedia_", "wikipedia"),
    ("polymarket", "polymarket"),
    ("news_noaa", "noaa"),
    ("treasury_", "treasury"),
    ("coinbase_", "coinbase"),
    ("bitstamp_", "bitstamp"),
    ("coinlore_", "coinlore"),
    ("mit_tech_", "mittechreview"),
    ("theverge_", "theverge"),
    ("mastodon_", "mastodon"),
    ("guardian_", "guardian"),
    ("bloomberg", "bloomberg"),
    ("aljazeera", "aljazeera"),
    ("metaculus", "metaculus"),
    ("news_hn_", "hackernews"),
    ("openfda_", "fda"),
    ("binance_", "binance"),
    ("deribit_", "deribit"),
    ("lobsters", "lobsters"),
    ("remotive", "remotive"),
    ("news_bbc", "bbc"),
    ("nytimes_", "nytimes"),
    ("coindesk", "coindesk"),
    ("news_un_", "un"),
    ("manifold", "manifold"),
    ("fedreg_", "fedreg"),
    ("kraken_", "kraken"),
    ("gemini_", "gemini"),
    ("mit_tr_", "mittechreview"),
    ("github_", "github"),
    ("reuters", "reuters"),
    ("reddit_", "reddit"),
    ("bluesky", "bluesky"),
    ("gdacs_", "gdacs"),
    ("verge_", "theverge"),
    ("jobicy", "jobicy"),
    ("lemmy_", "lemmy"),
    ("wired_", "wired"),
    ("kalshi", "kalshi"),
    ("usgs_", "usgs"),
    ("emsc_", "emsc"),
    ("noaa_", "noaa"),
    ("swpc_", "noaa"),
    ("cisa_", "cisa"),
    ("euvd_", "euvd"),
    ("cccs_", "cccs"),
    ("msrc_", "microsoft"),
    ("nasa_", "nasa"),
    ("bsky_", "bluesky"),
    ("gdelt", "gdelt"),
    ("nws_", "noaa"),
    ("nvd_", "nvd"),
    ("osv_", "osv"),
    ("sec_", "sec"),
    ("cdc_", "cdc"),
    ("bls_", "bls"),
    ("ecb_", "ecb"),
    ("who_", "who"),
    ("ll2_", "spacedevs"),
    ("okx_", "okx"),
    ("pbs_", "pbs"),
    ("ars_", "arstechnica"),
    ("bbc_", "bbc"),
    ("nyt_", "nytimes"),
    ("hn_", "hackernews"),
    ("hf_", "huggingface"),
    ("ft_", "ft"),
    ("ap_", "ap"),
];

/// Domain-to-family table mirrored 1:1 from data/publisher-families.json.
const DOMAIN_TO_FAMILY: &[(&str, &str)] = &[
    ("reuters.com", "reuters"),
    ("bbc.co.uk", "bbc"),
    ("bbc.com", "bbc"),
    ("theguardian.com", "guardian"),
    ("nytimes.com", "nytimes"),
    ("bloomberg.com", "bloomberg"),
    ("ft.com", "ft"),
    ("apnews.com", "ap"),
    ("aljazeera.com", "aljazeera"),
    ("usgs.gov", "usgs"),
    ("emsc-csem.org", "emsc"),
    ("noaa.gov", "noaa"),
    ("weather.gov", "noaa"),
    ("cisa.gov", "cisa"),
    ("nist.gov", "nvd"),
    ("enisa.europa.eu", "euvd"),
    ("coindesk.com", "coindesk"),
    ("cointelegraph.com", "cointelegraph"),
    ("ycombinator.com", "hackernews"),
    ("reddit.com", "reddit"),
    ("mastodon.social", "mastodon"),
    ("bsky.app", "bluesky"),
    ("theverge.com", "theverge"),
    ("arstechnica.com", "arstechnica"),
    ("technologyreview.com", "mittechreview"),
    ("techcrunch.com", "techcrunch"),
    ("theregister.com", "theregister"),
    ("lobste.rs", "lobsters"),
    ("euronews.com", "euronews"),
    ("pbs.org", "pbs"),
    ("sec.gov", "sec"),
    ("federalregister.gov", "fedreg"),
    ("fda.gov", "fda"),
    ("cdc.gov", "cdc"),
    ("treasury.gov", "treasury"),
    ("bls.gov", "bls"),
    ("ecb.europa.eu", "ecb"),
    ("who.int", "who"),
    ("worldbank.org", "worldbank"),
    ("nasa.gov", "nasa"),
    ("gdacs.org", "gdacs"),
    ("wikipedia.org", "wikipedia"),
    ("wikimedia.org", "wikipedia"),
    ("huggingface.co", "huggingface"),
    ("github.com", "github"),
    ("binance.com", "binance"),
    ("binance.us", "binance"),
    ("remotive.com", "remotive"),
    ("jobicy.com", "jobicy"),
    ("wired.com", "wired"),
    ("un.org", "un"),
    ("polymarket.com", "polymarket"),
    ("metaculus.com", "metaculus"),
    ("manifold.markets", "manifold"),
    ("kalshi.com", "kalshi"),
];

pub fn extract_etld_plus_one(url: Option<&str>) -> Option<String> {
    let host = extract_http_host(url)?;
    let stripped = host.strip_prefix("www.").unwrap_or(&host).trim_end_matches('.');
    if stripped.is_empty() || !stripped.contains('.') {
        return None;
    }
    let parts: Vec<&str> = stripped.split('.').filter(|p| !p.is_empty()).collect();
    if parts.len() < 2 {
        return None;
    }
    let last2 = format!("{}.{}", parts[parts.len() - 2], parts[parts.len() - 1]);
    if parts.len() >= 3 && TWO_PART_SUFFIXES.iter().any(|&s| s == last2) {
        return Some(format!("{}.{}", parts[parts.len() - 3], last2));
    }
    Some(last2)
}

/// Resolve canonical publisher family (1:1 with entity-registry.js resolvePublisherFamily).
/// 1. Longest matching sourceIdPrefixes entry on lowercase source_id
/// 2. domainToFamily match on URL eTLD+1
/// 3. Fallback to URL eTLD+1 (if valid HTTP URL)
/// 4. Fallback to normalized source_id (or "unknown")
pub fn canonical_publisher(source_id: &str, url: Option<&str>) -> String {
    let s = source_id.trim().to_ascii_lowercase();
    if !s.is_empty() {
        for &(prefix, family) in SOURCE_ID_PREFIXES {
            if s.starts_with(prefix) {
                return family.to_string();
            }
        }
    }
    if let Some(etld) = extract_etld_plus_one(url) {
        for &(domain, family) in DOMAIN_TO_FAMILY {
            if etld == domain {
                return family.to_string();
            }
        }
        return etld;
    }
    if !s.is_empty() { s } else { "unknown".to_string() }
}

pub fn normalize_title_key(title: &str) -> String {
    let mut out = String::with_capacity(title.len());
    let mut prev_space = true;
    for ch in title.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim_end().to_string()
}

fn normalize_url_key(url: &str) -> String {
    let trimmed = url.trim().to_ascii_lowercase();
    let without_frag = trimmed.split('#').next().unwrap_or(&trimmed);
    without_frag.trim_end_matches('/').to_string()
}

pub fn compute_dedup_key(item: &SignalInput, canonical_pub: &str) -> String {
    let title_key = normalize_title_key(item.title.as_deref().unwrap_or(""));
    if is_valid_http_url(item.url.as_deref()) {
        let url_key = normalize_url_key(item.url.as_deref().unwrap_or(""));
        if !url_key.is_empty() {
            return format!("{canonical_pub}|url|{url_key}");
        }
    }
    if !title_key.is_empty() {
        format!("{canonical_pub}|title|{title_key}")
    } else {
        format!("{canonical_pub}|id|{}", item.id)
    }
}

pub fn dedup_signals(items: Vec<ProcessedSignal>) -> Vec<ProcessedSignal> {
    let mut best: BTreeMap<String, ProcessedSignal> = BTreeMap::new();
    for item in items {
        let key = item.dedup_key.clone();
        match best.get(&key) {
            None => {
                best.insert(key, item);
            }
            Some(existing) => {
                if compare_ranked(item.score, &item.id, existing.score, &existing.id).is_lt() {
                    best.insert(key, item);
                }
            }
        }
    }
    let mut out: Vec<ProcessedSignal> = best.into_values().collect();
    out.sort_by(|a, b| compare_ranked(a.score, &a.id, b.score, &b.id));
    out
}
