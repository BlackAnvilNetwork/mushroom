use std::cmp::Ordering;

use crate::classify::has_any_word;
use crate::timestamp::{classify_timestamp_str, is_valid_http_url};
use crate::types::{
    AlertInput, CryptoInput, DatasetInput, FeedInput, RankBreakdown, RankResult, SignalBreakdown,
    SignalInput, Tier, TimestampState,
};

pub fn tier_of(score: u32) -> Tier {
    if score >= 85 {
        Tier::S
    } else if score >= 70 {
        Tier::A
    } else if score >= 50 {
        Tier::B
    } else {
        Tier::C
    }
}

/// Fixed title magnitude fallback parser (replaces broken JS 0x08 backspace regex in ranking.js:67).
/// Requires a decimal point so "Apple M4" and "M365" are never misread as earthquake magnitudes.
pub fn parse_title_magnitude(title: &str) -> Option<f64> {
    let bytes = title.as_bytes();
    let len = bytes.len();
    let mut i = 0;

    while i < len {
        let is_m = bytes[i] == b'M' || bytes[i] == b'm';
        let left_boundary = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        if is_m && left_boundary {
            let mut j = i + 1;
            while j < len && bytes[j] == b' ' {
                j += 1;
            }
            let num_start = j;
            while j < len && bytes[j].is_ascii_digit() {
                j += 1;
            }
            if j > num_start && j < len && bytes[j] == b'.' {
                let dot_pos = j;
                j += 1;
                let frac_start = j;
                while j < len && bytes[j].is_ascii_digit() {
                    j += 1;
                }
                let right_boundary = j == len || !bytes[j].is_ascii_alphanumeric();
                if j > frac_start && right_boundary && dot_pos - num_start <= 2 {
                    if let Ok(val) = title[num_start..j].parse::<f64>() {
                        if (0.5..=10.0).contains(&val) {
                            return Some(val);
                        }
                    }
                }
            }
        }
        i += 1;
    }
    None
}

/// Exact integer freshness score in [0, 25].
pub fn freshness_score(ts: TimestampState) -> u32 {
    match ts {
        TimestampState::Missing => 0,
        TimestampState::CorruptedFuture { .. } => 0,
        TimestampState::Past { age_hours } => {
            let denom = 48u64.saturating_add(age_hours);
            let raw = (25u64 * 48u64) / denom;
            (raw as u32).clamp(4, 25)
        }
        TimestampState::Upcoming { lead_hours } => {
            if lead_hours <= 24 {
                22
            } else if lead_hours <= 72 {
                18
            } else if lead_hours <= 168 {
                14
            } else if lead_hours <= 720 {
                10
            } else {
                6
            }
        }
    }
}

/// Exact/prefix authority score in [0, 25].
/// Fixes the JS substring bug where /sec/ matched news_securityweek & news_register_security.
pub fn authority_score(source_id: &str, delivery: Option<&str>) -> u32 {
    let src = source_id.trim().to_ascii_lowercase();
    let high_authority_prefixes = [
        "usgs_", "quake_emsc", "cisa_", "nws_", "noaa_", "ecb_", "treasury_", "sec_", "fedreg_",
        "coingecko_", "coinlore_", "defillama_", "gdelt_", "arxiv_", "nature_", "bbc_", "reuters_",
        "nyt_", "nvd_", "swpc_", "nasa_",
    ];

    if src == "sec"
        || src == "usgs"
        || src == "cisa"
        || src == "nws"
        || src == "noaa"
        || src == "ecb"
        || src == "gdelt"
        || high_authority_prefixes.iter().any(|p| src.starts_with(p))
    {
        23
    } else if delivery.map_or(false, |d| d.eq_ignore_ascii_case("browser_direct")) {
        19
    } else {
        15
    }
}

fn clamp_u32(val: f64, lo: u32, hi: u32) -> u32 {
    if !val.is_finite() {
        return lo;
    }
    let rounded = val.round();
    if rounded <= lo as f64 {
        lo
    } else if rounded >= hi as f64 {
        hi
    } else {
        rounded as u32
    }
}

pub fn severity_score(item: &SignalInput) -> (u32, Option<u32>) {
    let title = item.title.as_deref().unwrap_or("");
    let src = item.effective_source_id().trim().to_ascii_lowercase();
    let kind = item.kind.as_deref().unwrap_or("");
    let is_water = src == "usgs_water" || src.starts_with("usgs_water_");

    let title_mag = if is_water { None } else { parse_title_magnitude(title) };
    let title_mag_milli = title_mag.map(|m| (m * 1000.0).round() as u32);

    let metric_mag = item.metric_f64("magnitude").or_else(|| item.metric_f64("mag"));
    let mag = if is_water { metric_mag } else { metric_mag.or(title_mag) };

    if let Some(m) = mag {
        let sev = clamp_u32(12.0 + (m - 3.5) * 6.5, 10, 35);
        return (sev, title_mag_milli);
    }

    if let Some(cvss) = item.metric_f64("cvss") {
        let sev = clamp_u32(10.0 + cvss * 2.5, 10, 35);
        return (sev, title_mag_milli);
    }

    let is_vuln = src.starts_with("cisa_")
        || src.starts_with("nvd_")
        || src.starts_with("cve_")
        || src.starts_with("euvd_")
        || has_any_word(title, &["cve", "kev", "overdue"])
        || has_any_word(kind, &["cve", "kev", "vuln"]);
    if is_vuln {
        let sev = if has_any_word(title, &["overdue"]) { 34 } else { 28 };
        return (sev, title_mag_milli);
    }

    if let Some(chg) = item
        .metric_f64("change_pct")
        .or_else(|| item.metric_f64("change_24h"))
        .map(f64::abs)
    {
        let sev = clamp_u32(12.0 + (chg * 2.2).min(23.0), 10, 35);
        return (sev, title_mag_milli);
    }

    if let Some(goldstein) = item.metric_f64("goldstein").map(f64::abs) {
        let sev = clamp_u32(12.0 + (goldstein * 2.3).min(23.0), 10, 35);
        return (sev, title_mag_milli);
    }

    if let Some(sc) = item.score.filter(|v| v.is_finite()) {
        let sev = clamp_u32(12.0 + (sc * 22.0).min(23.0), 10, 35);
        return (sev, title_mag_milli);
    }

    (14, title_mag_milli)
}

pub fn completeness_score(item: &SignalInput) -> u32 {
    let mut pts = 5u32;
    if is_valid_http_url(item.url.as_deref()) {
        pts += 4;
    }
    if item.has_metrics() {
        pts += 4;
    }
    if item.has_summary() {
        pts += 2;
    }
    pts.min(15)
}

pub fn rank_signal(
    item: &SignalInput,
    now_ms: i64,
) -> (u32, Tier, SignalBreakdown, TimestampState, Option<u32>) {
    let src = item.effective_source_id();
    let ts_state = classify_timestamp_str(item.timestamp.as_deref(), now_ms, src);
    let (severity, title_mag_milli) = severity_score(item);
    let freshness = freshness_score(ts_state);
    let authority = authority_score(src, item.delivery.as_deref());
    let completeness = completeness_score(item);
    let score = (severity + freshness + authority + completeness).min(100);
    let tier = tier_of(score);
    let breakdown = SignalBreakdown {
        severity,
        freshness,
        authority,
        completeness,
    };
    (score, tier, breakdown, ts_state, title_mag_milli)
}

pub fn rank_alert(alert: &AlertInput) -> RankResult {
    let kind = alert.kind.as_deref().unwrap_or("").trim().to_ascii_lowercase();
    let severity = match kind.as_str() {
        "tsunami_watch" => 35,
        "earthquake" => match alert.severity.filter(|v| v.is_finite()) {
            Some(s) => clamp_u32(14.0 + (s - 4.0) * 6.5, 16, 35),
            None => 22,
        },
        "volcano" => 31,
        "weather" => 26,
        "disaster" => 28,
        _ => 22,
    };
    let freshness = 24;
    let authority = 24;
    let completeness = if is_valid_http_url(alert.url.as_deref()) { 13 } else { 9 };
    let score = (severity + freshness + authority + completeness).min(100);
    let tier = tier_of(score);
    RankResult {
        score,
        tier,
        label: tier.label(),
        cls: tier.css_class(),
        breakdown: RankBreakdown {
            primary: severity,
            secondary: freshness,
            tertiary: authority,
            quaternary: completeness,
        },
    }
}

pub fn rank_crypto(coin: &CryptoInput) -> Option<RankResult> {
    let mcap_rank = coin.rank.filter(|&r| r > 0)?;
    let has_market_data = coin.market_cap.map_or(false, |v| v.is_finite() && v > 0.0)
        || coin.price_usd.map_or(false, |v| v.is_finite() && v > 0.0);
    if !has_market_data {
        return None;
    }

    let chg24 = coin.change_24h.filter(|v| v.is_finite()).map(f64::abs).unwrap_or(0.0);
    let chg7d = coin.change_7d.filter(|v| v.is_finite()).map(f64::abs).unwrap_or(0.0);
    let vol = coin.volume_24h.filter(|v| v.is_finite() && *v >= 0.0).unwrap_or(0.0);
    let mcap = coin.market_cap.filter(|v| v.is_finite() && *v > 0.0).unwrap_or(1.0);
    let turnover = vol / mcap;

    let authority = clamp_u32(36.0 - ((mcap_rank as f64) + 1.0).log2() * 3.6, 12, 35);
    let momentum = clamp_u32(8.0 + (chg24 * 1.6 + chg7d * 0.4).min(17.0), 8, 25);
    let liquidity = clamp_u32(
        10.0 + (turnover * 80.0 + vol.max(1.0).log10() * 1.1 - 6.0).min(15.0),
        8,
        25,
    );
    let freshness = 14u32;

    let score = (authority + momentum + liquidity + freshness).min(100);
    let tier = tier_of(score);
    Some(RankResult {
        score,
        tier,
        label: tier.label(),
        cls: tier.css_class(),
        breakdown: RankBreakdown {
            primary: authority,
            secondary: momentum,
            tertiary: liquidity,
            quaternary: freshness,
        },
    })
}

pub fn rank_feed(feed: &FeedInput) -> RankResult {
    let status = feed
        .status
        .as_deref()
        .unwrap_or(if feed.signal_count > 0 { "snapshot" } else { "error" });
    let status_pts = match status {
        "ok" => 38,
        "snapshot" => 26,
        _ => 6,
    };
    let lat_pts = match feed.latency_ms.filter(|v| v.is_finite() && *v > 0.0) {
        Some(lat) => clamp_u32(24.0 - lat / 120.0, 6, 24),
        None => 14,
    };
    let yield_pts = clamp_u32(((feed.signal_count as f64) + 1.0).log2() * 5.2, 0, 23);
    let delivery_pts = if feed.delivery.as_deref() == Some("browser_direct") {
        14
    } else {
        9
    };
    let score = (status_pts + lat_pts + yield_pts + delivery_pts).min(100);
    let tier = tier_of(score);
    RankResult {
        score,
        tier,
        label: tier.label(),
        cls: tier.css_class(),
        breakdown: RankBreakdown {
            primary: status_pts,
            secondary: lat_pts,
            tertiary: yield_pts,
            quaternary: delivery_pts,
        },
    }
}

pub fn rank_dataset(ds: &DatasetInput) -> RankResult {
    let scale_pts = match ds.estimated_records.filter(|&r| r > 0) {
        Some(recs) => clamp_u32((recs as f64).log10() * 4.2, 10, 38),
        None => 16,
    };
    let cadence = ds.cadence.as_deref().unwrap_or("").to_ascii_lowercase();
    let cadence_pts = if ["15", "min", "hour", "live", "real"].iter().any(|k| cadence.contains(k)) {
        28
    } else if cadence.contains("day") || cadence.contains("daily") {
        22
    } else {
        15
    };
    let hint_pts = if ds.agent_query_hint.as_deref().map_or(false, |s| !s.trim().is_empty()) {
        20
    } else {
        8
    };
    let url_pts = if is_valid_http_url(ds.url.as_deref()) { 12 } else { 4 };
    let score = (scale_pts + cadence_pts + hint_pts + url_pts).min(100);
    let tier = tier_of(score);
    RankResult {
        score,
        tier,
        label: tier.label(),
        cls: tier.css_class(),
        breakdown: RankBreakdown {
            primary: scale_pts,
            secondary: cadence_pts,
            tertiary: hint_pts,
            quaternary: url_pts,
        },
    }
}

pub fn compare_ranked(a_score: u32, a_id: &str, b_score: u32, b_id: &str) -> Ordering {
    b_score.cmp(&a_score).then_with(|| a_id.cmp(b_id))
}
