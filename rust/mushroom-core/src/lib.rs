pub mod classify;
pub mod dedup;
pub mod ranking;
pub mod timestamp;
pub mod types;

use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};

use crate::classify::{classify_desk, detect_signal_type};
use crate::dedup::{canonical_publisher, compute_dedup_key, dedup_signals};
use crate::ranking::{compare_ranked, rank_crypto, rank_signal};
use crate::timestamp::is_valid_http_url;
use crate::types::{
    CryptoBatchOutput, CryptoInput, ProcessedCrypto, ProcessedSignal, SignalInput,
    SignalsBatchOutput, SignalsBatchTotals, TimestampState,
};

static LAST_RESULT_LEN: AtomicUsize = AtomicUsize::new(0);

pub fn process_signals(signals: &[SignalInput], now_ms: i64) -> SignalsBatchOutput {
    let mut processed = Vec::with_capacity(signals.len());
    let mut corrupted_future_count = 0usize;
    let mut upcoming_count = 0usize;
    let mut missing_timestamp_count = 0usize;
    let mut invalid_url_count = 0usize;

    for s in signals {
        let src = s.effective_source_id().to_string();
        let pub_canon = canonical_publisher(&src, s.url.as_deref());
        let desk = classify_desk(s);
        let signal_type = detect_signal_type(s);
        let valid_url = is_valid_http_url(s.url.as_deref());
        if !valid_url {
            invalid_url_count += 1;
        }
        let (score, tier, breakdown, ts_state, title_mag_milli) = rank_signal(s, now_ms);
        match ts_state {
            TimestampState::CorruptedFuture { .. } => corrupted_future_count += 1,
            TimestampState::Upcoming { .. } => upcoming_count += 1,
            TimestampState::Missing => missing_timestamp_count += 1,
            TimestampState::Past { .. } => {}
        }
        let dedup_key = compute_dedup_key(s, &pub_canon);
        processed.push(ProcessedSignal {
            id: s.id.clone(),
            source_id: src,
            canonical_publisher: pub_canon,
            desk,
            signal_type,
            timestamp_state: ts_state,
            valid_http_url: valid_url,
            score,
            tier,
            breakdown,
            title_magnitude_milli: title_mag_milli,
            dedup_key,
        });
    }

    processed.sort_by(|a, b| compare_ranked(a.score, &a.id, b.score, &b.id));
    let deduped = dedup_signals(processed.clone());
    let deduped_ids: Vec<String> = deduped.iter().map(|s| s.id.clone()).collect();
    let input_count = signals.len();
    let deduped_count = deduped.len();

    SignalsBatchOutput {
        engine: "mushroom-wasm-v1",
        now_ms,
        totals: SignalsBatchTotals {
            input_count,
            deduped_count,
            duplicates_removed: input_count.saturating_sub(deduped_count),
            corrupted_future_count,
            upcoming_count,
            missing_timestamp_count,
            invalid_url_count,
        },
        signals: processed,
        deduped_ids,
    }
}

pub fn process_crypto(coins: &[CryptoInput]) -> CryptoBatchOutput {
    let mut out = Vec::with_capacity(coins.len());
    let mut ranked_count = 0usize;
    let mut unranked_count = 0usize;

    for c in coins {
        let rr = rank_crypto(c);
        if rr.is_some() {
            ranked_count += 1;
        } else {
            unranked_count += 1;
        }
        out.push(ProcessedCrypto {
            id: c.id.clone(),
            symbol: c.symbol.clone(),
            rank_result: rr,
        });
    }

    out.sort_by(|a, b| {
        let sa = a.rank_result.as_ref().map_or(0, |r| r.score);
        let sb = b.rank_result.as_ref().map_or(0, |r| r.score);
        compare_ranked(sa, &a.id, sb, &b.id)
    });

    CryptoBatchOutput {
        engine: "mushroom-wasm-v1",
        count: coins.len(),
        ranked_count,
        unranked_count,
        coins: out,
    }
}

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len.max(1));
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        let _ = Vec::from_raw_parts(ptr, 0, len.max(1));
    }
}

#[no_mangle]
pub extern "C" fn last_result_len() -> usize {
    LAST_RESULT_LEN.load(AtomicOrdering::SeqCst)
}

fn write_result_bytes(bytes: Vec<u8>) -> *mut u8 {
    let mut boxed = bytes.into_boxed_slice();
    let len = boxed.len();
    let ptr = boxed.as_mut_ptr();
    std::mem::forget(boxed);
    LAST_RESULT_LEN.store(len, AtomicOrdering::SeqCst);
    ptr
}

#[no_mangle]
pub unsafe extern "C" fn process_signals_json(
    ptr: *const u8,
    len: usize,
    now_ms: f64,
) -> *mut u8 {
    let input_slice = std::slice::from_raw_parts(ptr, len);
    let signals: Vec<SignalInput> = match serde_json::from_slice(input_slice) {
        Ok(v) => v,
        Err(e) => {
            let err_json = serde_json::json!({ "error": format!("parse signals failed: {e}") });
            return write_result_bytes(err_json.to_string().into_bytes());
        }
    };
    let output = process_signals(&signals, now_ms as i64);
    let bytes = serde_json::to_vec(&output)
        .unwrap_or_else(|e| format!(r#"{{"error":"serialize failed: {e}"}}"#).into_bytes());
    write_result_bytes(bytes)
}

#[no_mangle]
pub unsafe extern "C" fn process_crypto_json(ptr: *const u8, len: usize) -> *mut u8 {
    let input_slice = std::slice::from_raw_parts(ptr, len);
    let coins: Vec<CryptoInput> = match serde_json::from_slice(input_slice) {
        Ok(v) => v,
        Err(e) => {
            let err_json = serde_json::json!({ "error": format!("parse crypto failed: {e}") });
            return write_result_bytes(err_json.to_string().into_bytes());
        }
    };
    let output = process_crypto(&coins);
    let bytes = serde_json::to_vec(&output)
        .unwrap_or_else(|e| format!(r#"{{"error":"serialize failed: {e}"}}"#).into_bytes());
    write_result_bytes(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ranking::{
        authority_score, freshness_score, parse_title_magnitude, rank_alert, rank_dataset,
        rank_feed, tier_of,
    };
    use crate::timestamp::{classify_timestamp_str, parse_iso8601_ms};
    use crate::types::{AlertInput, DatasetInput, FeedInput, SignalType, Tier};

    fn base_signal(id: &str, source_id: &str, title: &str) -> SignalInput {
        SignalInput {
            id: id.to_string(),
            source_id: Some(source_id.to_string()),
            title: Some(title.to_string()),
            url: Some("https://example.com/item".to_string()),
            timestamp: Some("2026-12-18T09:00:00.000Z".to_string()),
            ..Default::default()
        }
    }

    const NOW_MS: i64 = 1_797_586_777_456; // 2026-12-18T09:39:37.456Z

    #[test]
    fn invariant_rank_signal_bounds() {
        let cases = [
            SignalInput::default(),
            base_signal("a", "usgs_all_day", "M 9.5 Megaquake"),
            base_signal("b", "cisa_kev", "CVE-2026-0001 Overdue KEV"),
            base_signal("c", "ripe_atlas", "Future probe 2034"),
        ];
        for s in &cases {
            let (score, _tier, bd, _ts, _mag) = rank_signal(s, NOW_MS);
            assert!(score <= 100, "score {score} exceeded 100");
            assert!(bd.severity <= 35);
            assert!(bd.freshness <= 25);
            assert!(bd.authority <= 25);
            assert!(bd.completeness <= 15);
        }
    }

    #[test]
    fn invariant_tier_partition_and_monotone() {
        for s in 0..=100u32 {
            let t = tier_of(s);
            match t {
                Tier::S => assert!(s >= 85),
                Tier::A => assert!((70..85).contains(&s)),
                Tier::B => assert!((50..70).contains(&s)),
                Tier::C => assert!(s < 50),
            }
            if s > 0 {
                assert!(tier_of(s - 1) <= t);
            }
        }
    }

    #[test]
    fn invariant_freshness_zero_fabrication_and_monotone() {
        assert_eq!(freshness_score(TimestampState::Missing), 0);
        assert_eq!(
            freshness_score(TimestampState::CorruptedFuture { lead_hours: 100 }),
            0
        );
        for h in 0..500u64 {
            let f1 = freshness_score(TimestampState::Past { age_hours: h });
            let f2 = freshness_score(TimestampState::Past { age_hours: h + 1 });
            assert!(f1 >= f2, "freshness not monotone at {h}h: {f1} < {f2}");
            assert!(f1 <= 25);
        }
        for h in 0..1000u64 {
            let u1 = freshness_score(TimestampState::Upcoming { lead_hours: h });
            let u2 = freshness_score(TimestampState::Upcoming { lead_hours: h + 1 });
            assert!(u1 >= u2, "upcoming freshness not monotone at {h}h");
            assert!(u1 <= 25);
        }
    }

    #[test]
    fn invariant_rank_crypto_empty_returns_none() {
        assert_eq!(rank_crypto(&CryptoInput::default()), None);
        let partial = CryptoInput {
            id: "btc".into(),
            rank: Some(1),
            ..Default::default()
        };
        assert_eq!(rank_crypto(&partial), None);
        let valid = CryptoInput {
            id: "bitcoin".into(),
            symbol: Some("BTC".into()),
            rank: Some(1),
            price_usd: Some(45868.43),
            market_cap: Some(916_031_658_535.0),
            volume_24h: Some(20_159_936_799.0),
            change_24h: Some(-0.98),
            change_7d: Some(-1.52),
            ..Default::default()
        };
        let rr = rank_crypto(&valid).expect("valid coin should rank");
        assert!(rr.score <= 100);
        assert!(rr.score >= 70);
    }

    #[test]
    fn invariant_deterministic_total_order_comparator() {
        assert!(compare_ranked(80, "z", 70, "a").is_lt());
        assert!(compare_ranked(80, "a", 80, "b").is_lt());
        assert!(compare_ranked(80, "b", 80, "a").is_gt());
        assert!(compare_ranked(80, "a", 80, "a").is_eq());
    }

    #[test]
    fn invariant_dedup_idempotent() {
        let mut s1 = base_signal("id-2", "usgs_all_day", "M 5.4 - Alaska");
        s1.url = Some("https://earthquake.usgs.gov/earthquakes/eventpage/ak123".into());
        let mut s2 = base_signal("id-1", "usgs_all_week", "M 5.4 - Alaska");
        s2.url = Some("https://earthquake.usgs.gov/earthquakes/eventpage/ak123/".into());
        let batch = process_signals(&[s1, s2], NOW_MS);
        let once = dedup_signals(batch.signals.clone());
        let twice = dedup_signals(once.clone());
        assert_eq!(once.len(), 1);
        assert_eq!(twice.len(), 1);
        assert_eq!(once[0].id, twice[0].id);
    }

    #[test]
    fn pr_a_golden_url_hygiene() {
        assert!(is_valid_http_url(Some("https://www.cisa.gov/known-exploited-vulnerabilities-catalog")));
        assert!(is_valid_http_url(Some("  http://earthquake.usgs.gov/earthquakes/eventpage/us7000  ")));
        assert!(!is_valid_http_url(Some("60ed4fac-3833-4495-9b0f-75e6dfe4b36c")));
        assert!(!is_valid_http_url(Some("Newtonsoft.Json")));
        assert!(!is_valid_http_url(Some("javascript:alert(1)")));
        assert!(!is_valid_http_url(Some("data:text/html,<h1>x</h1>")));
        assert!(!is_valid_http_url(Some("/relative/path")));
        assert!(!is_valid_http_url(Some("")));
        assert!(!is_valid_http_url(None));
    }

    #[test]
    fn pr_a_golden_future_countdown_allowlist_and_blocklist() {
        assert!(matches!(
            classify_timestamp_str(Some("2026-12-20T12:00:00Z"), NOW_MS, "nasa_neo"),
            TimestampState::Upcoming { .. }
        ));
        assert!(matches!(
            classify_timestamp_str(Some("2027-01-15T00:00:00Z"), NOW_MS, "polymarket_us"),
            TimestampState::Upcoming { .. }
        ));
        assert!(matches!(
            classify_timestamp_str(Some("2034-01-01T00:00:00Z"), NOW_MS, "ripe_atlas"),
            TimestampState::CorruptedFuture { .. }
        ));
        assert!(matches!(
            classify_timestamp_str(Some("2027-12-31T00:00:00Z"), NOW_MS, "pubmed_ai"),
            TimestampState::CorruptedFuture { .. }
        ));
        assert!(matches!(
            classify_timestamp_str(Some("2026-12-25T00:00:00Z"), NOW_MS, "bbc_world_rss"),
            TimestampState::CorruptedFuture { .. }
        ));
        // Even allowlisted source beyond 366d cap is blocked
        assert!(matches!(
            classify_timestamp_str(Some("2028-06-01T00:00:00Z"), NOW_MS, "nasa_neo"),
            TimestampState::CorruptedFuture { .. }
        ));
    }

    #[test]
    fn pr_a_golden_publisher_families() {
        assert_eq!(canonical_publisher("hn_algolia_front", Some("https://news.ycombinator.com/item?id=1")), "hackernews");
        assert_eq!(canonical_publisher("news_hn_frontpage", Some("https://example.org/post")), "hackernews");
        assert_eq!(canonical_publisher("usgs_m45_month", Some("https://earthquake.usgs.gov/fdsnws")), "usgs");
        assert_eq!(canonical_publisher("volcano_usgs", Some("https://volcanoes.usgs.gov/")), "usgs");
        assert_eq!(canonical_publisher("news_verge_tech", Some("https://www.theverge.com/123")), "theverge");
        assert_eq!(canonical_publisher("binance_vision_ticker24", Some("https://data-api.binance.vision")), "binance");
        assert_eq!(canonical_publisher("custom_feed", Some("https://www.bbc.co.uk/news/world-123")), "bbc");
        assert_eq!(canonical_publisher("custom_feed", Some("https://sub.example.co.uk/article")), "example.co.uk");
    }

    #[test]
    fn pr_a_golden_classifier_invariants() {
        assert_eq!(detect_signal_type(&base_signal("1", "usgs_water", "USGS Water Gauge 09512500")), SignalType::News);
        assert_eq!(detect_signal_type(&base_signal("2", "volcano_usgs", "USGS Volcano Observatory Notice")), SignalType::News);
        assert_eq!(detect_signal_type(&base_signal("3", "usgs_m45_month", "M 5.9 - Ende, Indonesia")), SignalType::Earthquakes);
        assert_eq!(detect_signal_type(&base_signal("4", "news_hrw", "Human Rights Watch: Flood Warning in Region")), SignalType::News);
        assert_eq!(detect_signal_type(&base_signal("5", "marketwatch_top_rss", "MarketWatch: Storm Warning for Tech Stocks")), SignalType::Markets);
        assert_eq!(detect_signal_type(&base_signal("6", "nws_alerts", "Severe Thunderstorm Warning")), SignalType::Weather);
        assert_eq!(detect_signal_type(&base_signal("7", "hf_datasets_trending", "Cybersecurity Benchmark Dataset")), SignalType::Social);
        assert_eq!(detect_signal_type(&base_signal("8", "cisa_kev", "CVE-2026-0001 Actively Exploited")), SignalType::Cybersecurity);
        assert_eq!(detect_signal_type(&base_signal("9", "polymarket_macro", "Fed rate cut in Q1?")), SignalType::Prediction);
    }

    #[test]
    fn regression_title_magnitude_and_authority_fixes() {
        assert_eq!(parse_title_magnitude("M 5.4 - 12 km W of Anchorage"), Some(5.4));
        assert_eq!(parse_title_magnitude("Apple M4 Max chip"), None);
        assert_eq!(parse_title_magnitude("Microsoft M365 outage"), None);
        assert_eq!(authority_score("sec_edgar", None), 23);
        assert_eq!(authority_score("news_securityweek", None), 15);
        assert_eq!(authority_score("news_register_security", None), 15);
        assert!(parse_iso8601_ms("2026-12-18T09:39:37.456Z").is_some());
        let alert = rank_alert(&AlertInput { kind: Some("tsunami_watch".into()), severity: None, url: Some("https://noaa.gov/a".into()) });
        assert!(alert.score >= 85 && alert.score <= 100);
        let feed = rank_feed(&FeedInput { status: Some("ok".into()), latency_ms: Some(120.0), signal_count: 50, delivery: Some("browser_direct".into()) });
        assert!(feed.score <= 100);
        let ds = rank_dataset(&DatasetInput { estimated_records: Some(1_000_000), cadence: Some("15m".into()), agent_query_hint: Some("q".into()), url: Some("https://example.com".into()) });
        assert!(ds.score <= 100);
    }
}
