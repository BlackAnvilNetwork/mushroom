use crate::types::{Desk, SignalInput, SignalType};

pub fn tokenize_ascii_words(text: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut current = String::new();
    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() {
            current.push(ch.to_ascii_lowercase());
        } else if !current.is_empty() {
            words.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        words.push(current);
    }
    words
}

pub fn has_any_word(text: &str, needles: &[&str]) -> bool {
    let words = tokenize_ascii_words(text);
    words.iter().any(|w| needles.iter().any(|n| w == n))
}

pub fn has_phrase(text: &str, phrase: &[&str]) -> bool {
    if phrase.is_empty() {
        return false;
    }
    let words = tokenize_ascii_words(text);
    words.windows(phrase.len()).any(|win| {
        win.iter().zip(phrase.iter()).all(|(a, b)| a == b)
    })
}

fn starts_with_any(s: &str, prefixes: &[&str]) -> bool {
    prefixes.iter().any(|p| s.starts_with(p))
}

pub fn is_seismic_source(src_lower: &str) -> bool {
    if src_lower.starts_with("quake_emsc") || src_lower.starts_with("emsc_") {
        return true;
    }
    if let Some(rest) = src_lower.strip_prefix("usgs_") {
        return rest.starts_with("all")
            || rest.starts_with("comcat")
            || rest.starts_with("sig")
            || (rest.starts_with('m') && rest.as_bytes().get(1).map_or(false, |b| b.is_ascii_digit()));
    }
    false
}

pub fn is_usgs_water_source(src_lower: &str) -> bool {
    src_lower == "usgs_water" || src_lower.starts_with("usgs_water_")
}

fn is_prediction_source(src_lower: &str) -> bool {
    matches!(src_lower, "polymarket" | "metaculus" | "manifold" | "kalshi")
        || starts_with_any(src_lower, &["polymarket_", "metaculus_", "manifold_", "kalshi_"])
}

fn is_crypto_or_macro_cohort(item: &SignalInput, src: &str) -> bool {
    if matches!(src, "crypto_top100" | "coingecko_top100" | "coinlore_tickers")
        || (item.market_cap.is_some() && item.change_24h.is_some() && item.symbol.is_some())
    {
        return true;
    }
    if starts_with_any(
        src,
        &[
            "binance_", "coinbase_", "kraken_", "gemini_", "bitstamp_", "deribit_", "okx_",
            "defillama_", "coingecko_", "coinpaprika_", "alternative_fng", "mempool_",
            "blockchain_", "etherscan_", "dexscreener_", "cryptopanic_", "coindesk",
            "cointelegraph",
        ],
    ) {
        return true;
    }
    starts_with_any(
        src,
        &[
            "bls_", "treasury_", "ecb_", "fred_", "worldbank_", "imf_", "sec_", "frankfurter_",
            "stooq_", "yahoo_", "marketwatch_", "ecb_data", "fx_", "oecd_",
        ],
    )
}

fn is_social_velocity_cohort(src: &str) -> bool {
    starts_with_any(
        src,
        &[
            "hn_", "news_hn_", "mastodon_", "reddit_", "lemmy_", "lobsters", "bluesky", "bsky_",
            "wiki_trend_", "wikipedia_pageviews_", "hf_", "github_trending", "producthunt",
            "devto_", "slashdot",
        ],
    )
}

/// Content-aware domain desk classifier (6 desks).
pub fn classify_desk(item: &SignalInput) -> Desk {
    let cat_id = item.category_id.as_deref().unwrap_or("").trim().to_ascii_lowercase();
    let cat = item.category.as_deref().unwrap_or("");
    let src = item.effective_source_id().trim().to_ascii_lowercase();
    let kind = item.kind.as_deref().unwrap_or("").trim().to_ascii_lowercase();
    let title = item.title.as_deref().unwrap_or("");

    if cat_id == "markets"
        || is_crypto_or_macro_cohort(item, &src)
        || is_prediction_source(&src)
        || has_any_word(
            cat,
            &["market", "markets", "crypto", "coin", "defi", "fx", "treasury", "ecb", "debt", "hicp"],
        )
    {
        return Desk::Markets;
    }

    if is_seismic_source(&src)
        || is_usgs_water_source(&src)
        || starts_with_any(
            &src,
            &[
                "nws_", "noaa_", "gdacs_", "eonet_", "swpc_", "nasa_", "volcano_", "ll2_",
                "spacedevs_", "open_meteo", "sunrise_", "celestrak_",
            ],
        )
        || matches!(
            kind.as_str(),
            "quake" | "earthquake" | "tsunami" | "tsunami_watch" | "volcano" | "weather" | "disaster" | "hazard"
        )
    {
        return Desk::Earth;
    }

    if cat_id == "jobs"
        || kind == "job"
        || starts_with_any(
            &src,
            &["ashby_", "remotive", "himalayas_", "jobicy", "hn_jobs", "greenhouse_", "lever_", "arbeitnow", "muse_", "usajobs"],
        )
    {
        return Desk::Opportunities;
    }

    if cat_id == "tech"
        || starts_with_any(
            &src,
            &[
                "cisa_", "nvd_", "cve_", "euvd_", "epss_", "osv_", "msrc_", "github_", "cccs_",
                "feodo_", "urlhaus_", "sans_isc_", "arxiv_", "biorxiv_", "hn_", "news_hn_",
                "news_securityweek", "news_register_security", "news_wired_security", "news_techcrunch_security",
            ],
        )
        || matches!(kind.as_str(), "cve" | "kev" | "vuln" | "cyber")
        || has_any_word(title, &["cve", "cisa", "kev", "euvd", "nvd", "epss"])
    {
        return Desk::Cyber;
    }

    if cat_id == "trending"
        || is_social_velocity_cohort(&src)
        || has_any_word(cat, &["trending", "culture", "attention"])
    {
        return Desk::Culture;
    }

    Desk::Geopolitics
}

/// Source-ID-first signal type detector (1:1 parity with PR A intelligence-badges.js detectSignalType).
/// Enforces strict domain accuracy on all PR A golden classifierInvariants.
pub fn detect_signal_type(item: &SignalInput) -> SignalType {
    let src = item.effective_source_id().trim().to_ascii_lowercase();
    let kind = item.kind.as_deref().unwrap_or("").trim().to_ascii_lowercase();
    let layer = item.layer.as_deref().unwrap_or("").trim().to_ascii_lowercase();
    let source_name = item.source.as_deref().unwrap_or("").trim().to_ascii_lowercase();

    // 1. Coin table / Top 100 crypto records
    if item.market_cap.is_some() || item.price_usd.is_some() || item.volume_24h.is_some() {
        return SignalType::Markets;
    }

    // 2. Earthquakes — strictly seismic sourceIds or explicit quake alert objects
    // (usgs_water and volcano_usgs are NOT seismic sources!)
    if is_seismic_source(&src)
        || kind == "quake"
        || kind == "earthquake"
        || layer == "quakes"
    {
        return SignalType::Earthquakes;
    }

    // 3. Space weather — strictly SWPC sources
    if src.starts_with("swpc_") {
        return SignalType::SpaceWeather;
    }

    // 4. Astronomy & orbital — strictly NASA NEO / Launch Library / SpaceDevs / CelesTrak / Sunrise
    if starts_with_any(&src, &["nasa_neo", "ll2_upcoming", "spacedevs_", "sunrise_", "celestrak_"]) {
        return SignalType::Astronomy;
    }

    // 5. Weather / disaster alerts — strictly NWS / GDACS alert sources or explicit weather/tsunami alerts
    let weather_alert_source = item.severity.is_some()
        && starts_with_any(&source_name, &["nws", "noaa", "gdacs", "tsunami"])
        && !source_name.contains("usgs")
        && !source_name.contains("quake")
        && !source_name.contains("volcano");
    if starts_with_any(&src, &["nws_alerts", "gdacs_"])
        || matches!(kind.as_str(), "weather" | "tsunami" | "tsunami_watch" | "disaster" | "volcano")
        || layer == "weather"
        || weather_alert_source
    {
        return SignalType::Weather;
    }

    // 6. Cybersecurity — strictly cyber / CVE / advisory sourceIds or explicit cyber alerts
    if starts_with_any(
        &src,
        &[
            "cisa_kev", "nvd_", "euvd_", "osv_", "msrc_", "github_advisories", "cccs_", "cve_",
            "feodo_", "urlhaus_", "sans_isc_", "news_securityweek", "news_register_security",
            "news_wired_security", "news_techcrunch_security",
        ],
    ) || matches!(kind.as_str(), "cyber" | "kev" | "cve")
        || layer == "cyber"
    {
        return SignalType::Cybersecurity;
    }

    // 7. Prediction markets & probability-bearing feeds
    if is_prediction_source(&src)
        || item.metric_f64("probability").is_some()
        || item.metric_f64("odds_pct").is_some()
    {
        return SignalType::Prediction;
    }

    // 8. Geopolitical — GDELT / ACLED / ReliefWeb / UN / WHO DON / explicit Goldstein metrics
    if starts_with_any(&src, &["gdelt", "acled", "reliefweb", "who_don", "news_un_"])
        || layer == "conflict"
        || item.metric_f64("goldstein").is_some()
        || item.goldstein.filter(|v| v.is_finite()).is_some()
    {
        return SignalType::Geopolitical;
    }

    // 9. Markets & macroeconomics (via cohort assignment)
    if is_crypto_or_macro_cohort(item, &src) {
        return SignalType::Markets;
    }

    // 10. Jobs — strictly job board / ATS feeds
    if starts_with_any(
        &src,
        &["ashby_", "remotive", "himalayas_", "jobicy", "hn_jobs", "greenhouse_", "lever_", "arbeitnow", "muse_", "usajobs"],
    ) {
        return SignalType::Jobs;
    }

    // 11. Social & attention velocity feeds
    if is_social_velocity_cohort(&src) {
        return SignalType::Social;
    }

    // 12. Business & corporate disclosures
    if starts_with_any(&src, &["sec_", "yc_companies", "gleif_", "guardian_business", "fortune_", "marketwatch_"])
        || (src.starts_with("news_") && src.contains("business"))
    {
        return SignalType::Business;
    }

    SignalType::News
}
