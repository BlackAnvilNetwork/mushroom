use crate::types::TimestampState;

pub const ONE_MINUTE_MS: i64 = 60_000;
pub const ONE_HOUR_MS: i64 = 3_600_000;
pub const ONE_DAY_MS: i64 = 86_400_000;
/// Matches signal-hygiene.js MAX_FUTURE_COUNTDOWN_DAYS = 366.
pub const MAX_FUTURE_COUNTDOWN_MS: i64 = 366 * ONE_DAY_MS;

/// Sources that legitimately publish scheduled future timestamps (1:1 with signal-hygiene.js).
pub const ALLOWLISTED_UPCOMING_SOURCES: &[&str] = &[
    "cisa_kev",
    "nasa_neo",
    "ll2_upcoming",
    "spacedevs_events",
    "nager_holidays_us",
    "sunrise_phoenix",
    "open_meteo_aq",
    "polymarket",
    "metaculus",
    "manifold",
    "kalshi",
];

/// Known sources whose upstream feeds emit synthetic far-future timestamps (2027-2034).
pub const SYNTHETIC_FUTURE_BLOCKLIST: &[&str] = &[
    "ripe_atlas",
    "openalex_recent",
    "pubmed_ai",
    "openfda_drugs",
    "apple_podcasts_us",
    "cve_circl",
];

pub fn is_allowlisted_upcoming_source(source_id: &str) -> bool {
    let norm = source_id.trim().to_ascii_lowercase();
    if norm.is_empty() || SYNTHETIC_FUTURE_BLOCKLIST.iter().any(|&s| s == norm) {
        return false;
    }
    if ALLOWLISTED_UPCOMING_SOURCES.iter().any(|&s| s == norm) {
        return true;
    }
    norm.starts_with("polymarket_")
        || norm.starts_with("metaculus_")
        || norm.starts_with("manifold_")
        || norm.starts_with("kalshi_")
}

/// Strict HTTP/HTTPS URL check (1:1 with signal-hygiene.js sanitizeSignalUrl).
/// Rejects null, empty, relative paths, bare UUIDs (ashby_ramp), package names (nuget_search),
/// non-HTTP schemes (javascript:, data:, file:, ftp:), and hosts without a dot.
pub fn is_valid_http_url(url: Option<&str>) -> bool {
    let raw = match url {
        Some(u) => u.trim(),
        None => return false,
    };
    let rest = if let Some(r) = raw.strip_prefix("https://") {
        r
    } else if let Some(r) = raw.strip_prefix("http://") {
        r
    } else if raw.len() >= 8 && raw[..8].eq_ignore_ascii_case("https://") {
        &raw[8..]
    } else if raw.len() >= 7 && raw[..7].eq_ignore_ascii_case("http://") {
        &raw[7..]
    } else {
        return false;
    };

    if rest.is_empty() || rest.bytes().any(|b| b.is_ascii_whitespace() || b.is_ascii_control()) {
        return false;
    }

    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host_port = authority.rsplit('@').next().unwrap_or("");
    let host = host_port.split(':').next().unwrap_or("");
    !host.is_empty() && host.contains('.') && !host.starts_with('.') && !host.ends_with('.')
}

/// Extract lowercase hostname from a valid HTTP/HTTPS URL.
pub fn extract_http_host(url: Option<&str>) -> Option<String> {
    if !is_valid_http_url(url) {
        return None;
    }
    let raw = url?.trim();
    let rest = if raw.len() >= 8 && raw[..8].eq_ignore_ascii_case("https://") {
        &raw[8..]
    } else if raw.len() >= 7 && raw[..7].eq_ignore_ascii_case("http://") {
        &raw[7..]
    } else {
        return None;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host_port = authority.rsplit('@').next().unwrap_or("");
    let host = host_port.split(':').next().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() { None } else { Some(host) }
}

/// Howard Hinnant's exact civil-date to days-since-1970-01-01 algorithm.
fn days_from_civil(year: i64, month: u32, day: u32) -> Option<i64> {
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            let leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
            if leap { 29 } else { 28 }
        }
        _ => return None,
    };
    if day > max_day {
        return None;
    }
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = month as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + (day as u64) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + (doe as i64) - 719_468)
}

/// Pure, zero-dependency ISO-8601 timestamp parser returning UTC epoch milliseconds.
pub fn parse_iso8601_ms(input: &str) -> Option<i64> {
    let s = input.trim();
    if s.len() < 10 {
        return None;
    }
    let bytes = s.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let year: i64 = s[0..4].parse().ok()?;
    let month: u32 = s[5..7].parse().ok()?;
    let day: u32 = s[8..10].parse().ok()?;
    let days = days_from_civil(year, month, day)?;

    if s.len() == 10 {
        return days.checked_mul(ONE_DAY_MS);
    }

    if bytes[10] != b'T' && bytes[10] != b't' && bytes[10] != b' ' {
        return None;
    }
    if s.len() < 16 {
        return None;
    }
    let hour: i64 = s[11..13].parse().ok()?;
    if bytes[13] != b':' {
        return None;
    }
    let minute: i64 = s[14..16].parse().ok()?;
    if !(0..=23).contains(&hour) || !(0..=59).contains(&minute) {
        return None;
    }

    let mut idx = 16usize;
    let mut second: i64 = 0;
    let mut millis: i64 = 0;

    if idx < s.len() && bytes[idx] == b':' {
        if idx + 3 > s.len() {
            return None;
        }
        second = s[idx + 1..idx + 3].parse().ok()?;
        if !(0..=60).contains(&second) {
            return None;
        }
        idx += 3;
    }

    if idx < s.len() && bytes[idx] == b'.' {
        idx += 1;
        let start = idx;
        while idx < s.len() && bytes[idx].is_ascii_digit() {
            idx += 1;
        }
        let frac = &s[start..idx];
        if frac.is_empty() {
            return None;
        }
        let mut scale = 100i64;
        for b in frac.bytes().take(3) {
            millis += ((b - b'0') as i64) * scale;
            scale /= 10;
        }
    }

    let mut offset_ms: i64 = 0;
    if idx < s.len() {
        match bytes[idx] {
            b'Z' | b'z' => {
                if idx + 1 != s.len() {
                    return None;
                }
            }
            b'+' | b'-' => {
                let sign: i64 = if bytes[idx] == b'+' { 1 } else { -1 };
                let tz = &s[idx + 1..];
                let (tzh, tzm) = if tz.len() == 5 && tz.as_bytes()[2] == b':' {
                    (tz[0..2].parse::<i64>().ok()?, tz[3..5].parse::<i64>().ok()?)
                } else if tz.len() == 4 {
                    (tz[0..2].parse::<i64>().ok()?, tz[2..4].parse::<i64>().ok()?)
                } else if tz.len() == 2 {
                    (tz[0..2].parse::<i64>().ok()?, 0)
                } else {
                    return None;
                };
                if !(0..=23).contains(&tzh) || !(0..=59).contains(&tzm) {
                    return None;
                }
                offset_ms = sign * (tzh * ONE_HOUR_MS + tzm * ONE_MINUTE_MS);
            }
            _ => return None,
        }
    }

    let total_ms = days
        .checked_mul(ONE_DAY_MS)?
        .checked_add(hour * ONE_HOUR_MS)?
        .checked_add(minute * ONE_MINUTE_MS)?
        .checked_add(second * 1_000)?
        .checked_add(millis)?
        .checked_sub(offset_ms)?;
    Some(total_ms)
}

/// Deterministic timestamp classification against explicit now_ms (1:1 with signal-hygiene.js).
/// Flags non-allowlisted or >366d future timestamps (>1m ahead) as CorruptedFuture.
pub fn classify_timestamp(ts_ms: Option<i64>, now_ms: i64, source_id: &str) -> TimestampState {
    let ts = match ts_ms {
        Some(v) => v,
        None => return TimestampState::Missing,
    };

    if ts > now_ms.saturating_add(ONE_MINUTE_MS) {
        let delta_ms = ts.saturating_sub(now_ms);
        let lead_hours = (delta_ms / ONE_HOUR_MS) as u64;
        if is_allowlisted_upcoming_source(source_id) && delta_ms <= MAX_FUTURE_COUNTDOWN_MS {
            TimestampState::Upcoming { lead_hours }
        } else {
            TimestampState::CorruptedFuture { lead_hours }
        }
    } else {
        let age_ms = now_ms.saturating_sub(ts).max(0);
        let age_hours = (age_ms / ONE_HOUR_MS) as u64;
        TimestampState::Past { age_hours }
    }
}

pub fn classify_timestamp_str(
    ts_str: Option<&str>,
    now_ms: i64,
    source_id: &str,
) -> TimestampState {
    let parsed = ts_str.and_then(parse_iso8601_ms);
    classify_timestamp(parsed, now_ms, source_id)
}
