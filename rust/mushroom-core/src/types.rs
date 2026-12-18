use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Desk {
    Markets,
    Geopolitics,
    Earth,
    Cyber,
    Culture,
    Opportunities,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SignalType {
    Markets,
    Geopolitical,
    Weather,
    Cybersecurity,
    Earthquakes,
    Astronomy,
    SpaceWeather,
    Prediction,
    Social,
    News,
    Jobs,
    Business,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum Tier {
    C,
    B,
    A,
    S,
}

impl Tier {
    pub fn label(self) -> &'static str {
        match self {
            Tier::S => "Critical / Top",
            Tier::A => "High",
            Tier::B => "Notable",
            Tier::C => "Baseline",
        }
    }

    pub fn css_class(self) -> &'static str {
        match self {
            Tier::S => "tier-s",
            Tier::A => "tier-a",
            Tier::B => "tier-b",
            Tier::C => "tier-c",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum TimestampState {
    Missing,
    Past { age_hours: u64 },
    Upcoming { lead_hours: u64 },
    CorruptedFuture { lead_hours: u64 },
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SignalInput {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default, alias = "soundByte")]
    pub sound_byte: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default, alias = "categoryId")]
    pub category_id: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default, alias = "sourceId")]
    pub source_id: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub timestamp: Option<String>,
    #[serde(default)]
    pub metrics: Option<Map<String, Value>>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub layer: Option<String>,
    #[serde(default)]
    pub geo: Option<Value>,
    #[serde(default)]
    pub delivery: Option<String>,
    #[serde(default)]
    pub score: Option<f64>,
    #[serde(default, alias = "baseScore")]
    pub base_score: Option<f64>,
    #[serde(default)]
    pub market_cap: Option<f64>,
    #[serde(default)]
    pub price_usd: Option<f64>,
    #[serde(default)]
    pub volume_24h: Option<f64>,
    #[serde(default)]
    pub change_24h: Option<f64>,
    #[serde(default)]
    pub symbol: Option<String>,
    #[serde(default)]
    pub severity: Option<Value>,
    #[serde(default)]
    pub goldstein: Option<f64>,
}

impl SignalInput {
    pub fn effective_source_id(&self) -> &str {
        self.source_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| self.source.as_deref().filter(|s| !s.trim().is_empty()))
            .unwrap_or("")
    }

    pub fn metric_f64(&self, key: &str) -> Option<f64> {
        let m = self.metrics.as_ref()?;
        let v = m.get(key)?;
        match v {
            Value::Number(n) => n.as_f64().filter(|x| x.is_finite()),
            Value::String(s) => s.trim().parse::<f64>().ok().filter(|x| x.is_finite()),
            _ => None,
        }
    }

    pub fn has_metrics(&self) -> bool {
        self.metrics.as_ref().map_or(false, |m| !m.is_empty())
    }

    pub fn has_summary(&self) -> bool {
        self.summary.as_deref().map_or(false, |s| !s.trim().is_empty())
            || self.sound_byte.as_deref().map_or(false, |s| !s.trim().is_empty())
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct CryptoInput {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub symbol: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub rank: Option<u32>,
    #[serde(default)]
    pub price_usd: Option<f64>,
    #[serde(default)]
    pub market_cap: Option<f64>,
    #[serde(default)]
    pub volume_24h: Option<f64>,
    #[serde(default)]
    pub change_24h: Option<f64>,
    #[serde(default)]
    pub change_7d: Option<f64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct AlertInput {
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub severity: Option<f64>,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct FeedInput {
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default, alias = "latencyMs")]
    pub latency_ms: Option<f64>,
    #[serde(default, alias = "signalCount")]
    pub signal_count: u32,
    #[serde(default)]
    pub delivery: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct DatasetInput {
    #[serde(default)]
    pub estimated_records: Option<u64>,
    #[serde(default)]
    pub cadence: Option<String>,
    #[serde(default)]
    pub agent_query_hint: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignalBreakdown {
    pub severity: u32,
    pub freshness: u32,
    pub authority: u32,
    pub completeness: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankBreakdown {
    pub primary: u32,
    pub secondary: u32,
    pub tertiary: u32,
    pub quaternary: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RankResult {
    pub score: u32,
    pub tier: Tier,
    pub label: &'static str,
    pub cls: &'static str,
    pub breakdown: RankBreakdown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessedSignal {
    pub id: String,
    pub source_id: String,
    pub canonical_publisher: String,
    pub desk: Desk,
    pub signal_type: SignalType,
    pub timestamp_state: TimestampState,
    pub valid_http_url: bool,
    pub score: u32,
    pub tier: Tier,
    pub breakdown: SignalBreakdown,
    pub title_magnitude_milli: Option<u32>,
    pub dedup_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignalsBatchTotals {
    pub input_count: usize,
    pub deduped_count: usize,
    pub duplicates_removed: usize,
    pub corrupted_future_count: usize,
    pub upcoming_count: usize,
    pub missing_timestamp_count: usize,
    pub invalid_url_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct SignalsBatchOutput {
    pub engine: &'static str,
    pub now_ms: i64,
    pub totals: SignalsBatchTotals,
    pub signals: Vec<ProcessedSignal>,
    pub deduped_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProcessedCrypto {
    pub id: String,
    pub symbol: Option<String>,
    pub rank_result: Option<RankResult>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CryptoBatchOutput {
    pub engine: &'static str,
    pub count: usize,
    pub ranked_count: usize,
    pub unranked_count: usize,
    pub coins: Vec<ProcessedCrypto>,
}
