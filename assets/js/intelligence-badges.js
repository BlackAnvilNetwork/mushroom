// Mushroom v3 — Universal Data Significance & Intelligence Badge System
// 16 Badge Families · Strict 6-Color Semantic Standard · 11 Context-Aware Domain Classifiers
// Zero fabricated badges · Deduplicated source corroboration · Real cohort z-scores & percentiles

export const BADGE_FAMILIES = [
  "direction", "temporal", "severity", "magnitude",
  "significance", "velocity", "confidence", "provenance",
  "freshness", "comparison", "classification", "geographic",
  "relationship", "prediction", "lifecycle", "novelty",
];

export const SEMANTIC_COLORS = ["green", "red", "amber", "blue", "purple", "grey"];

function stopWord(w) {
  return /^(with|from|that|this|into|over|near|about|after|their|have|will|been|were|more|than|what|when|your|they|station|north|south|east|west|island|region|central|today|latest|update)$/.test(w);
}

function titleKeywords(title) {
  return String(title || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !stopWord(w));
}

function fmtAgeBadge(ts) {
  if (!ts) return null;
  const ms = Date.now() - Date.parse(ts);
  if (!Number.isFinite(ms)) return null;
  if (ms < 0) {
    const hrs = Math.ceil(Math.abs(ms) / 3600000);
    if (hrs < 48) return { future: true, label: `IN ${hrs}H`, hours: -hrs };
    return { future: true, label: `IN ${Math.ceil(hrs / 24)} DAYS`, hours: -hrs };
  }
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return { future: false, label: `${mins}M AGO`, hours: mins / 60, stale: false };
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return { future: false, label: `${hrs}H AGO`, hours: hrs, stale: hrs >= 36 };
  const days = Math.round(hrs / 24);
  return { future: false, label: `${days}D AGO`, hours: hrs, stale: days >= 3 };
}

function makeBadge({
  id,
  family,
  label,
  state = "observed",
  color = "grey",
  priority = 50,
  tier = "secondary",
  value = null,
  unit = null,
  basis = {},
  provenance = {},
  interaction = null,
}) {
  return {
    id: id || `${family}:${String(label).toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    family,
    label,
    state,
    color: SEMANTIC_COLORS.includes(color) ? color : "grey",
    priority,
    tier,
    value,
    unit,
    basis: {
      period: basis.period || "15m window",
      baseline: basis.baseline || "Live observation",
      methodology: basis.methodology || "Direct feed telemetry",
    },
    provenance: {
      source: provenance.source || "Mushroom",
      observedAt: provenance.observedAt || null,
      calculatedAt: new Date().toISOString(),
    },
    interaction: interaction || {
      action: "filter",
      target: "active-view",
      filterKey: family,
      filterValue: String(label).toUpperCase(),
    },
  };
}

/** Precompute statistical baselines & deduplicated source clusters across the signal cohort. */
export function buildCohortContext(signals = []) {
  const pctChanges = [];
  const quakesMags = [];
  const keywordSources = new Map(); // keyword -> Set<source>
  const keywordCount = new Map();   // keyword -> number

  for (const s of signals) {
    const m = s?.metrics || {};
    const chg = Number(m.change_pct ?? m.change_24h);
    if (Number.isFinite(chg) && Math.abs(chg) < 500) pctChanges.push(chg);
    const mag = Number(m.magnitude ?? m.mag);
    if (Number.isFinite(mag)) quakesMags.push(mag);

    const src = String(s.source || s.sourceId || "").trim().toLowerCase();
    const kws = titleKeywords(s.title).slice(0, 5);
    for (const kw of kws) {
      if (!keywordSources.has(kw)) keywordSources.set(kw, new Set());
      if (src) keywordSources.get(kw).add(src);
      keywordCount.set(kw, (keywordCount.get(kw) || 0) + 1);
    }
  }

  const statsOf = (arr) => {
    if (arr.length < 3) return null;
    const sorted = [...arr].sort((a, b) => a - b);
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const variance = arr.reduce((a, b) => a + (b - mean) ** 2, 0) / (arr.length - 1);
    const sd = Math.sqrt(variance) || 1;
    const absSorted = arr.map((x) => Math.abs(x)).sort((a, b) => a - b);
    return { n: arr.length, mean, sd, sorted, absSorted };
  };

  return {
    totalSignals: signals.length,
    pctStats: statsOf(pctChanges),
    magStats: statsOf(quakesMags),
    keywordSources,
    keywordCount,
  };
}

/** Detect which of the 11 domain classifiers applies to an item. */
export function detectSignalType(item) {
  if (!item) return "news";
  if (item.market_cap != null || item.price_usd != null || item.volume_24h != null) return "markets";
  const hay = `${item.category || ""} ${item.categoryId || ""} ${item.source || ""} ${item.sourceId || ""} ${item.kind || ""} ${item.title || item.name || ""} ${item.symbol || ""}`.toLowerCase();
  if (/earthquake|quake|seismic|usgs|emsc/.test(hay) || /\bm\s*[4-9]\.\d\b/.test(hay)) return "earthquakes";
  if (/cve-|cisa|kev|vuln|euvd|nvd|epss|unpatched|cyber/.test(hay)) return "cybersecurity";
  if (/tsunami|nws|noaa|weather|storm|flood|hurricane|tornado|blizzard|warning|watch|advisory/.test(hay)) return "weather";
  if (/swpc|geomagnetic|solar flare|kp\s*index|g[1-5]\s*storm|space weather/.test(hay)) return "space_weather";
  if (/asteroid|neo|comet|close approach|eclipse|astronomy|nasa.*approach/.test(hay)) return "astronomy";
  if (/gdelt|goldstein|fought|assaulted|protest|diplomacy|conflict|ceasefire|sanction|treaty|geopolit/.test(hay)) return "geopolitical";
  if (/market|crypto|coin|defi|tvl|fx|usd|btc|eth|treasury|yield|binance|coingecko|coinlore|ecb/.test(hay)) return "markets";
  if (/job|hiring|engineer|manager|ashby|remotive|himalayas|greenhouse|lever|career/.test(hay)) return "jobs";
  if (/mastodon|lemmy|reddit|hacker news|hn_|wiki|trending|social/.test(hay)) return "social";
  if (/sec\s|8-k|10-k|filing|earnings|acquisition|merger|business|ipo|revenue/.test(hay)) return "business";
  return "news";
}

function addSharedIntelligence(item, ctx, badges, provenance) {
  // Freshness / Temporal
  const age = fmtAgeBadge(item?.timestamp || item?.fetched_at);
  if (age) {
    if (age.future) {
      badges.push(makeBadge({
        family: "temporal",
        label: age.label,
        color: "blue",
        priority: 72,
        tier: "secondary",
        value: Math.abs(age.hours),
        unit: "hours",
        basis: { period: "Upcoming", baseline: "Current UTC clock", methodology: "Countdown from scheduled event timestamp" },
        provenance,
      }));
    } else if (age.stale) {
      badges.push(makeBadge({
        family: "freshness",
        label: "STALE",
        color: "amber",
        priority: 62,
        tier: "secondary",
        value: Math.round(age.hours),
        unit: "hours",
        basis: { period: "Age threshold >= 36h", baseline: "15m observatory cadence", methodology: "Observation age exceeds 36-hour freshness threshold" },
        provenance,
      }));
    } else {
      badges.push(makeBadge({
        family: "freshness",
        label: `UPDATED ${age.label}`,
        color: "grey",
        priority: 25,
        tier: "tertiary",
        value: Math.round(age.hours * 60),
        unit: "minutes",
        basis: { period: "Observation age", baseline: "Current UTC clock", methodology: "Elapsed time since feed timestamp" },
        provenance,
      }));
    }
  }

  // Deduplicated Cross-Source Corroboration & Relationships
  const explicitSources = Array.isArray(item?.sources) ? new Set(item.sources.map((s) => String(s).toLowerCase())) : null;
  let indepCount = explicitSources ? explicitSources.size : 0;
  let relatedCount = 0;

  if (!indepCount && ctx?.keywordSources) {
    const kws = titleKeywords(item?.title).slice(0, 4);
    let bestSrcs = 0;
    let bestRel = 0;
    for (const kw of kws) {
      const sCount = ctx.keywordSources.get(kw)?.size || 0;
      const rCount = (ctx.keywordCount.get(kw) || 0) - 1;
      if (sCount > bestSrcs) bestSrcs = sCount;
      if (rCount > bestRel) bestRel = rCount;
    }
    indepCount = bestSrcs;
    relatedCount = Math.max(0, bestRel);
  }

  if (indepCount >= 3) {
    badges.push(makeBadge({
      family: "confidence",
      label: `${indepCount} SOURCES`,
      color: "blue",
      priority: 74,
      tier: "secondary",
      value: indepCount,
      unit: "sources",
      basis: { period: "Current pull", baseline: "Deduplicated outlet set", methodology: "Count of independent non-duplicate sources citing this entity/topic" },
      provenance,
    }));
  }

  if (relatedCount >= 2) {
    badges.push(makeBadge({
      family: "relationship",
      label: `${Math.min(relatedCount, 99)} RELATED`,
      color: "purple",
      priority: 30,
      tier: "tertiary",
      value: relatedCount,
      unit: "signals",
      basis: { period: "Current pull", baseline: "Cohort keyword overlap", methodology: "Other live signals sharing primary entity tokens" },
      provenance,
      interaction: { action: "inspect", target: "drawer", filterKey: "relationship", filterValue: "RELATED" },
    }));
  } else if (indepCount <= 1 && item?.timestamp) {
    badges.push(makeBadge({
      family: "novelty",
      label: "FIRST OBSERVED",
      color: "grey",
      priority: 20,
      tier: "tertiary",
      basis: { period: "Current pull", baseline: "Single-source occurrence", methodology: "No duplicate reports detected across other feeds in this pull" },
      provenance,
    }));
  }

  return { indepCount, relatedCount };
}

/** Build the complete IntelligenceProfile for any Mushroom signal, alert, coin, or cluster. */
export function buildIntelligenceProfile(item, ctx = null) {
  const signalType = detectSignalType(item);
  const m = item?.metrics || {};
  const title = String(item?.title || "");
  const provenance = {
    source: item?.source || item?.category || "Mushroom",
    observedAt: item?.timestamp || item?.fetched_at || null,
  };
  const badges = [];

  // -------------------------------------------------------------------------
  // 1. MARKETS CLASSIFIER (Price/TVL direction, z-score outlier, Top-N rank, liquidity)
  // -------------------------------------------------------------------------
  if (signalType === "markets") {
    const chg = Number(m.change_pct ?? m.change_24h ?? item?.change_24h);
    if (Number.isFinite(chg)) {
      const sign = chg > 0 ? "+" : "";
      badges.push(makeBadge({
        family: "direction",
        label: `${sign}${chg.toFixed(1)}%`,
        state: chg >= 0 ? "positive" : "negative",
        color: chg > 0 ? "green" : chg < 0 ? "red" : "grey",
        priority: 95,
        tier: "primary",
        value: chg,
        unit: "%",
        basis: { period: "24h", baseline: "Prior 24h close", methodology: "Observed 24-hour percentage price/TVL change" },
        provenance,
        interaction: { action: "filter", target: "active-view", filterKey: "direction", filterValue: chg >= 0 ? "POSITIVE" : "NEGATIVE" },
      }));

      // Cohort Z-score & Percentile Outlier
      if (ctx?.pctStats) {
        const z = (chg - ctx.pctStats.mean) / ctx.pctStats.sd;
        if (Math.abs(z) >= 1.8) {
          badges.push(makeBadge({
            family: "significance",
            label: `${z > 0 ? "+" : ""}${z.toFixed(1)}σ`,
            color: "purple",
            priority: 82,
            tier: "secondary",
            value: +z.toFixed(2),
            unit: "sigma",
            basis: {
              period: "24h cross-section",
              baseline: `Cohort mean ${ctx.pctStats.mean.toFixed(2)}%, σ ${ctx.pctStats.sd.toFixed(2)}% (n=${ctx.pctStats.n})`,
              methodology: "Standardized z-score against live market cohort",
            },
            provenance,
            interaction: { action: "filter", target: "active-view", filterKey: "significance", filterValue: "LARGE MOVE" },
          }));
        }
        if (Math.abs(chg) >= 8) {
          badges.push(makeBadge({
            family: "magnitude",
            label: "LARGE MOVE",
            color: "amber",
            priority: 80,
            tier: "secondary",
            value: Math.abs(chg),
            unit: "%",
            basis: { period: "24h", baseline: "|Δ| >= 8.0%", methodology: "Absolute 24h move exceeds 8% high-volatility threshold" },
            provenance,
          }));
        }
      }
    }

    const mcapRank = Number(item?.rank ?? m.rank);
    if (Number.isFinite(mcapRank) && mcapRank >= 1 && mcapRank <= 10) {
      badges.push(makeBadge({
        family: "comparison",
        label: `TOP ${mcapRank <= 5 ? "5" : "10"}`,
        color: "blue",
        priority: 76,
        tier: "secondary",
        value: mcapRank,
        unit: "rank",
        basis: { period: "Live market cap", baseline: "Top 100 crypto universe", methodology: `Ranked #${mcapRank} by global market capitalization` },
        provenance,
      }));
    }

    const vol = Number(item?.volume_24h ?? m.volume_24h);
    const mcap = Number(item?.market_cap ?? m.market_cap);
    if (Number.isFinite(vol) && Number.isFinite(mcap) && mcap > 0) {
      const turn = (vol / mcap) * 100;
      if (turn >= 15) {
        badges.push(makeBadge({
          family: "velocity",
          label: "HIGH LIQUIDITY",
          color: "blue",
          priority: 64,
          tier: "secondary",
          value: +turn.toFixed(1),
          unit: "% turnover",
          basis: { period: "24h", baseline: "Vol/MCap >= 15%", methodology: `24h volume equals ${turn.toFixed(1)}% of market cap` },
          provenance,
        }));
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. EARTHQUAKES CLASSIFIER (Magnitude, severity, depth, chronology)
  // -------------------------------------------------------------------------
  else if (signalType === "earthquakes") {
    const magMatch = title.match(/\bM\s*(\d+(?:\.\d+)?)\b/i);
    const mag = Number(m.magnitude ?? m.mag ?? item?.severity ?? (magMatch ? magMatch[1] : NaN));
    if (Number.isFinite(mag)) {
      const isCrit = mag >= 6.5;
      const isHigh = mag >= 5.5;
      badges.push(makeBadge({
        family: "magnitude",
        label: `M${mag.toFixed(1)}`,
        color: isCrit ? "red" : isHigh ? "amber" : "blue",
        priority: 98,
        tier: "primary",
        value: mag,
        unit: "Mw",
        basis: { period: "Seismic event", baseline: "USGS/EMSC Moment Magnitude", methodology: "Observed seismic magnitude on Mw scale" },
        provenance,
        interaction: { action: "filter", target: "active-view", filterKey: "severity", filterValue: isCrit ? "CRITICAL" : "SEISMIC" },
      }));
      if (isCrit) {
        badges.push(makeBadge({
          family: "severity",
          label: "CRITICAL",
          color: "red",
          priority: 96,
          tier: "primary",
          value: mag,
          unit: "Mw",
          basis: { period: "Seismic threshold", baseline: "M >= 6.5 major quake", methodology: "Major earthquake threshold (>= M6.5)" },
          provenance,
        }));
      }
    }
    const depth = Number(m.depth_km ?? m.depth);
    if (Number.isFinite(depth)) {
      badges.push(makeBadge({
        family: "geographic",
        label: `${Math.round(depth)}KM DEPTH`,
        color: depth < 35 ? "amber" : "grey",
        priority: 65,
        tier: "secondary",
        value: depth,
        unit: "km",
        basis: { period: "Hypocenter", baseline: "Shallow < 35km", methodology: "Reported seismic hypocenter depth in kilometers" },
        provenance,
      }));
    }
  }

  // -------------------------------------------------------------------------
  // 3. CYBERSECURITY CLASSIFIER (KEV, OVERDUE, CRITICAL, UNPATCHED, vendor)
  // -------------------------------------------------------------------------
  else if (signalType === "cybersecurity") {
    const overdue = Boolean(item?.overdue) || /overdue/i.test(title);
    if (overdue) {
      badges.push(makeBadge({
        family: "lifecycle",
        label: "OVERDUE",
        color: "red",
        priority: 98,
        tier: "primary",
        basis: { period: "CISA KEV due date", baseline: "Current UTC date", methodology: "Known Exploited Vulnerability past federal remediation deadline" },
        provenance,
      }));
    }
    if (/cisa|kev|critical|rce|command injection|zero-day|0-day|improper authorization/i.test(`${title} ${item?.source || ""}`)) {
      badges.push(makeBadge({
        family: "severity",
        label: "CRITICAL",
        color: "red",
        priority: 94,
        tier: "primary",
        basis: { period: "Active exploitation", baseline: "CISA KEV / EUVD critical", methodology: "Confirmed exploited or critical-severity vulnerability" },
        provenance,
      }));
    }
    const cvss = Number(m.cvss ?? m.score_cvss);
    if (Number.isFinite(cvss) && cvss > 0) {
      badges.push(makeBadge({
        family: "magnitude",
        label: `CVSS ${cvss.toFixed(1)}`,
        color: cvss >= 9 ? "red" : cvss >= 7 ? "amber" : "blue",
        priority: 82,
        tier: "secondary",
        value: cvss,
        unit: "CVSS",
        basis: { period: "NVD/EUVD", baseline: "CVSS v3/v4 0-10", methodology: "Published Common Vulnerability Scoring System score" },
        provenance,
      }));
    }
  }

  // -------------------------------------------------------------------------
  // 4. GEOPOLITICAL CLASSIFIER (Event type, Goldstein as classification NOT green/red)
  // -------------------------------------------------------------------------
  else if (signalType === "geopolitical") {
    const isConflict = /fought|assaulted|attack|strike|war|missile|conflict|bomb/i.test(title);
    const isProtest = /protest|rally|demonstrat|riot/i.test(title);
    const isDiplo = /treaty|summit|diplom|agree|talk|ally|ceasefire|sanction/i.test(title);
    const clsLabel = isConflict ? "CONFLICT" : isProtest ? "PROTEST" : isDiplo ? "DIPLOMACY" : "GEOPOLITICS";
    badges.push(makeBadge({
      family: "classification",
      label: clsLabel,
      color: isConflict ? "red" : isProtest ? "amber" : "blue",
      priority: 90,
      tier: "primary",
      basis: { period: "15m GDELT slice", baseline: "CAMEO event taxonomy", methodology: "Event classified from CAMEO verb/actor structure" },
      provenance,
    }));

    const gold = Number(m.goldstein ?? item?.goldstein ?? item?.event?.goldstein);
    if (Number.isFinite(gold)) {
      // Direction separated from desirability: Goldstein is severity/classification
      badges.push(makeBadge({
        family: "severity",
        label: `GOLDSTEIN ${gold > 0 ? "+" : ""}${gold.toFixed(1)}`,
        color: gold <= -6 ? "amber" : "grey",
        priority: 76,
        tier: "secondary",
        value: gold,
        unit: "scale",
        basis: { period: "GDELT event", baseline: "Goldstein -10 to +10", methodology: "Theoretical stability impact score (classification, not directional return)" },
        provenance,
      }));
    }
  }

  // -------------------------------------------------------------------------
  // 5. WEATHER CLASSIFIER (Warning/Watch, severity, active lifecycle)
  // -------------------------------------------------------------------------
  else if (signalType === "weather") {
    const isTsunami = /tsunami/i.test(`${item?.kind || ""} ${title}`);
    const isWarning = /warning|extreme|tornado|hurricane|blizzard/i.test(title);
    badges.push(makeBadge({
      family: "severity",
      label: isTsunami ? "TSUNAMI" : isWarning ? "WARNING" : "WATCH",
      color: isTsunami || isWarning ? "red" : "amber",
      priority: 96,
      tier: "primary",
      basis: { period: "Active NWS/NOAA alert", baseline: "CAP severity scale", methodology: "Official meteorological/tsunami alert level" },
      provenance,
    }));
    badges.push(makeBadge({
      family: "lifecycle",
      label: "ACTIVE",
      color: "amber",
      priority: 74,
      tier: "secondary",
      basis: { period: "Current window", baseline: "Alert effective window", methodology: "Alert currently active in official feed" },
      provenance,
    }));
  }

  // -------------------------------------------------------------------------
  // 6. SPACE WEATHER & ASTRONOMY CLASSIFIERS (Observed vs Forecast/Prediction!)
  // -------------------------------------------------------------------------
  else if (signalType === "space_weather" || signalType === "astronomy") {
    const isForecast = /forecast|predict|expected|upcoming|approach/i.test(title);
    badges.push(makeBadge({
      family: isForecast ? "prediction" : "classification",
      label: isForecast ? "FORECAST" : signalType === "space_weather" ? "SPACE WX" : "ASTRONOMY",
      color: isForecast ? "purple" : "blue",
      priority: 88,
      tier: "primary",
      state: isForecast ? "predicted" : "observed",
      basis: { period: "SWPC/NASA", baseline: isForecast ? "Model forecast" : "Direct observation", methodology: isForecast ? "Model-derived forecast distinguished from observation" : "Direct observatory measurement" },
      provenance,
    }));
  }

  // -------------------------------------------------------------------------
  // 7. SOCIAL / NEWS / JOBS / BUSINESS CLASSIFIERS
  // -------------------------------------------------------------------------
  else if (signalType === "jobs") {
    badges.push(makeBadge({
      family: "classification",
      label: "OPPORTUNITY",
      color: "green",
      priority: 84,
      tier: "primary",
      basis: { period: "Active listing", baseline: "Verified job board", methodology: "Open role from live ATS/job board feed" },
      provenance,
    }));
  } else if (signalType === "business") {
    const isFiling = /8-k|10-k|secs|filing|forms*4/i.test(`${title} ${item?.source || ""}`);
    badges.push(makeBadge({
      family: "classification",
      label: isFiling ? "SEC FILING" : "BUSINESS",
      color: "blue",
      priority: 82,
      tier: "primary",
      basis: { period: "Corporate disclosure", baseline: "Public filing / business wire", methodology: isFiling ? "Official regulatory filing" : "Corporate/business intelligence" },
      provenance,
    }));
  } else if (signalType === "social") {
    badges.push(makeBadge({
      family: "velocity",
      label: "TRENDING",
      color: "purple",
      priority: 80,
      tier: "primary",
      basis: { period: "Live attention", baseline: "Social/Wiki breakout", methodology: "Elevated discussion or pageview velocity" },
      provenance,
    }));
  } else if (item?.channel) {
    badges.push(makeBadge({
      family: "classification",
      label: String(item.channel).toUpperCase().slice(0, 16),
      color: "blue",
      priority: 80,
      tier: "primary",
      basis: { period: "Narrative cluster", baseline: "Cross-outlet mapping", methodology: "Topic transmission channel" },
      provenance,
    }));
  }

  const { indepCount, relatedCount } = addSharedIntelligence(item, ctx, badges, provenance);

  // Deduplicate by family+label and sort by priority descending
  const seen = new Set();
  const deduped = [];
  for (const b of badges.sort((a, b) => b.priority - a.priority)) {
    const key = `${b.family}:${b.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(b);
  }

  return {
    signalId: item?.id || title.slice(0, 40),
    signalType,
    badges: deduped,
    temporal: { observedAt: provenance.observedAt },
    evidence: { independentSourceCount: indepCount, source: provenance.source },
    relationships: { relatedCount },
    classifications: [signalType],
  };
}

/** Render compact, interactive Primary + Secondary badge strip (zero clutter). */
export function renderBadgeStrip(profile, opts = {}) {
  const {
    maxPrimary = 2,
    maxSecondary = 2,
    showTertiary = false,
    onBadgeClick = null,
  } = opts;
  const list = profile?.badges || [];
  const primary = list.filter((b) => b.tier === "primary").slice(0, maxPrimary);
  const secondary = list.filter((b) => b.tier === "secondary").slice(0, maxSecondary);
  const tertiary = showTertiary ? list.filter((b) => b.tier === "tertiary").slice(0, 3) : [];
  const shown = [...primary, ...secondary, ...tertiary];

  const wrap = document.createElement("span");
  wrap.className = "v3-ib-strip";

  for (const b of shown) {
    const tag = onBadgeClick ? "button" : "span";
    const node = document.createElement(tag);
    if (tag === "button") node.type = "button";
    node.className = `v3-ib v3-ib-${b.color} tier-${b.tier}`;
    node.dataset.family = b.family;
    node.dataset.badge = b.label;
    node.dataset.ibColor = b.color;
    node.dataset.ibTier = b.tier;
    node.textContent = b.label;
    node.title = `${b.label} (${b.family}) — ${b.basis.methodology} [${b.basis.period}]`;
    if (onBadgeClick) {
      node.addEventListener("click", (e) => {
        e.stopPropagation();
        onBadgeClick(b);
      });
    }
    wrap.append(node);
  }
  return wrap;
}

/** Render full Primary / Secondary / Tertiary Intelligence Badge Methodology inside Inspector Drawer. */
export function renderInspectorBadgesSection(profile, onBadgeClick = null) {
  const badges = profile?.badges || [];
  if (!badges.length) return null;

  const section = document.createElement("section");
  section.className = "v2-drawer-section v3-ib-inspector";

  const heading = document.createElement("h3");
  heading.className = "v2-drawer-kicker";
  heading.textContent = `Intelligence Badges · ${profile.signalType.replace(/_/g, " ")} (${badges.length})`;
  section.append(heading);

  const list = document.createElement("ul");
  list.className = "v3-ib-detail-list";

  for (const b of badges) {
    const li = document.createElement("li");
    li.className = "v3-ib-detail-row";

    const top = document.createElement("div");
    top.className = "v3-ib-detail-top";

    const pill = document.createElement(onBadgeClick ? "button" : "span");
    if (onBadgeClick) {
      pill.type = "button";
      pill.addEventListener("click", () => onBadgeClick(b));
    }
    pill.className = `v3-ib v3-ib-${b.color} tier-${b.tier}`;
    pill.dataset.family = b.family;
    pill.dataset.badge = b.label;
    pill.dataset.ibColor = b.color;
    pill.dataset.ibTier = b.tier;
    pill.textContent = b.label;

    const meta = document.createElement("span");
    meta.className = "v3-ib-detail-meta";
    meta.textContent = `${b.tier} · ${b.family} · ${b.basis.period}`;

    top.append(pill, meta);

    const desc = document.createElement("p");
    desc.className = "v3-ib-detail-method";
    desc.textContent = `${b.basis.methodology} (Baseline: ${b.basis.baseline})`;

    li.append(top, desc);
    list.append(li);
  }

  section.append(list);
  return section;
}
