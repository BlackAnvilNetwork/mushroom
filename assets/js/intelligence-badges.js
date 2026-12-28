// Mushroom v3 — Universal Data Significance & Intelligence Badge System (PR A Overhaul)
// 16 Badge Families · Strict 6-Color Semantic Standard · Source-ID-Based Classifiers
// Zero fabricated badges · Publisher-family deduped corroboration · Per-cohort median/MAD robust z-scores

import {
  classifyFreshness,
  parseDueDeadline,
  sanitizeNumericMetric,
} from "./signal-hygiene.js";
import {
  assignCohort,
  buildCohortBaselines,
  extractSocialVelocity,
  percentileRank,
  robustZScore,
} from "./cohort-stats.js";
import {
  extractVulnerabilityIds,
  resolvePublisherFamily,
} from "./entity-registry.js";

export const BADGE_FAMILIES = [
  "direction", "temporal", "severity", "magnitude",
  "significance", "velocity", "confidence", "provenance",
  "freshness", "comparison", "classification", "geographic",
  "relationship", "prediction", "lifecycle", "novelty",
];

export const SEMANTIC_COLORS = ["green", "red", "amber", "blue", "purple", "grey"];

const STOP_WORDS = new Set([
  "with", "from", "that", "this", "into", "over", "near", "about", "after", "their",
  "have", "will", "been", "were", "more", "than", "what", "when", "your", "they",
  "them", "then", "there", "these", "those", "where", "which", "while", "being",
  "other", "could", "would", "should", "under", "between", "through", "before",
  "during", "without", "within", "against", "among", "around", "because", "since",
  "station", "north", "south", "east", "west", "island", "region", "central",
  "today", "latest", "update", "updated", "news", "report", "reports", "world",
  "global", "market", "markets", "price", "prices", "stock", "stocks", "crypto",
  "alert", "alerts", "daily", "weekly", "monthly", "month", "year", "years",
  "2024", "2025", "2026", "2027", "first", "second", "third", "using", "based",
  "study", "model", "models", "system", "systems", "million", "billion", "percent",
  "people", "state", "states", "united", "national", "public", "company", "companies",
  "service", "services", "network", "platform", "release", "version", "issue",
  "issues", "check", "watch", "warning", "advisory", "breaking", "agency", "federal",
  "government", "security", "vulnerability", "earthquake", "magnitude", "weather",
  "storm", "forecast", "senior", "staff", "engineer", "engineering", "software",
  "remote", "developer", "manager", "director", "product", "design", "data",
  "research", "paper", "dataset", "open", "source", "code", "github", "project",
  "series", "index", "rate", "rates", "level", "levels", "high", "record", "major",
  "minor", "moderate", "severe", "critical", "active", "notice", "filing", "form",
  "annual", "quarterly", "current", "local", "international", "american", "european",
  "china", "trump", "says", "said", "amid", "back", "make", "makes", "take", "takes",
  "show", "shows", "still", "just", "most", "some", "many", "much", "only", "also",
  "very", "even", "well", "good", "best", "next", "last", "time", "week", "days",
  "part", "work", "jobs", "hiring", "role", "team", "full", "free", "live", "real",
  "page", "post", "blog", "wiki", "list", "info", "view", "size", "type", "name",
]);

function distinctiveTokens(title) {
  const words = String(title || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !STOP_WORDS.has(w));
  return [...new Set(words)];
}

/**
 * Generate strict corroboration cluster keys for a signal:
 * 1. Exact CVE / GHSA identifiers
 * 2. Sorted 3-token distinctive headline triples (from first 5 distinctive tokens)
 */
function corroborationKeys(item) {
  const keys = [];
  const title = String(item?.title || "");
  const { cves, ghsas } = extractVulnerabilityIds(`${title} ${item?.summary || ""}`);
  for (const id of cves) keys.push(`vuln:${id}`);
  for (const id of ghsas) keys.push(`vuln:${id}`);

  const toks = distinctiveTokens(title).slice(0, 5);
  if (toks.length >= 3) {
    for (let i = 0; i < toks.length - 2; i += 1) {
      for (let j = i + 1; j < toks.length - 1; j += 1) {
        for (let k = j + 1; k < toks.length; k += 1) {
          const triple = [toks[i], toks[j], toks[k]].sort().join("|");
          keys.push(`sig:${triple}`);
        }
      }
    }
  }
  return keys;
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
      calculatedAt: provenance.calculatedAt || new Date().toISOString(),
    },
    interaction: interaction || {
      action: "filter",
      target: "active-view",
      filterKey: family,
      filterValue: String(label).toUpperCase(),
    },
  };
}

/**
 * Precompute per-cohort robust statistical baselines & publisher-family deduplicated
 * corroboration clusters across the signal cohort.
 *
 * @param {Array<Record<string, any>>} [signals]
 * @param {{ referenceNowMs?: number }} [opts]
 */
export function buildCohortContext(signals = [], opts = {}) {
  const baselines = buildCohortBaselines(signals);
  const clusterFamilies = new Map(); // key -> Set<publisherFamily>
  const clusterSignalCount = new Map(); // key -> number

  for (const s of signals) {
    const fam = resolvePublisherFamily(s);
    const keys = corroborationKeys(s);
    for (const k of keys) {
      let set = clusterFamilies.get(k);
      if (!set) {
        set = new Set();
        clusterFamilies.set(k, set);
      }
      set.add(fam);
      clusterSignalCount.set(k, (clusterSignalCount.get(k) || 0) + 1);
    }
  }

  return {
    totalSignals: signals.length,
    referenceNowMs: Number.isFinite(opts.referenceNowMs) ? opts.referenceNowMs : null,
    baselines,
    clusterFamilies,
    clusterSignalCount,
  };
}

/**
 * Source-ID-based domain classifier (eliminates loose title keyword misfires).
 *
 * @param {Record<string, any> | null | undefined} item
 * @returns {"earthquakes" | "cybersecurity" | "weather" | "space_weather" | "astronomy" | "prediction" | "geopolitical" | "markets" | "jobs" | "social" | "business" | "news"}
 */
export function detectSignalType(item) {
  if (!item || typeof item !== "object") return "news";
  const srcId = String(item.sourceId || "").trim().toLowerCase();
  const kind = String(item.kind || "").trim().toLowerCase();
  const layer = String(item.layer || "").trim().toLowerCase();
  const sourceName = String(item.source || "").trim().toLowerCase();
  const m = item.metrics || {};

  // 1. Coin table / Top 100 crypto records
  if (item.market_cap != null || item.price_usd != null || item.volume_24h != null) {
    return "markets";
  }

  // 2. Earthquakes — strictly seismic sourceIds or explicit quake alert objects
  if (
    /^(usgs_(all|comcat|m\d|sig)|quake_emsc|emsc_)/.test(srcId) ||
    kind === "quake" ||
    kind === "earthquake" ||
    layer === "quakes"
  ) {
    return "earthquakes";
  }

  // 3. Space weather — strictly SWPC sources
  if (/^swpc_/.test(srcId)) {
    return "space_weather";
  }

  // 4. Astronomy & orbital — strictly NASA NEO / Launch Library / SpaceDevs / CelesTrak / Sunrise
  if (/^(nasa_neo|ll2_upcoming|spacedevs_|sunrise_|celestrak_)/.test(srcId)) {
    return "astronomy";
  }

  // 5. Weather / disaster alerts — strictly NWS / GDACS alert sources or explicit weather/tsunami alerts
  if (
    /^(nws_alerts|gdacs_)/.test(srcId) ||
    kind === "weather" ||
    kind === "tsunami" ||
    kind === "tsunami_watch" ||
    kind === "disaster" ||
    kind === "volcano" ||
    layer === "weather" ||
    (item.severity != null && /^(nws|noaa|gdacs|tsunami)/.test(sourceName) && !/usgs|quake|volcano/.test(sourceName))
  ) {
    return "weather";
  }

  // 6. Cybersecurity — strictly cyber / CVE / advisory sourceIds or explicit cyber alerts
  if (
    /^(cisa_kev|nvd_|euvd_|osv_|msrc_|github_advisories|cccs_|cve_|feodo_|urlhaus_|sans_isc_|news_securityweek|news_register_security|news_wired_security|news_techcrunch_security)/.test(
      srcId
    ) ||
    kind === "cyber" ||
    kind === "kev" ||
    kind === "cve" ||
    layer === "cyber"
  ) {
    return "cybersecurity";
  }

  // 7. Prediction markets & probability-bearing feeds
  if (
    /^(polymarket|metaculus|manifold|kalshi)(_|$)/.test(srcId) ||
    sanitizeNumericMetric(m.probability ?? m.odds_pct) !== null
  ) {
    return "prediction";
  }

  // 8. Geopolitical — GDELT / ACLED / ReliefWeb / UN / WHO DON / explicit Goldstein metrics
  if (
    /^(gdelt|acled|reliefweb|who_don|news_un_)/.test(srcId) ||
    layer === "conflict" ||
    sanitizeNumericMetric(m.goldstein ?? item.goldstein ?? item.event?.goldstein) !== null
  ) {
    return "geopolitical";
  }

  // 9. Markets & macroeconomics (via cohort assignment)
  const cohort = assignCohort(item);
  if (cohort === "crypto_top100" || cohort === "crypto_spot" || cohort === "equities_macro") {
    return "markets";
  }

  // 10. Jobs — strictly job board / ATS feeds
  if (/^(ashby_|remotive|himalayas_|jobicy|hn_jobs|greenhouse_|lever_|arbeitnow|muse_|usajobs)/.test(srcId)) {
    return "jobs";
  }

  // 11. Social & attention velocity feeds
  if (cohort === "social_velocity") {
    return "social";
  }

  // 12. Business & corporate disclosures
  if (/^(sec_|yc_companies|gleif_|news_.*business|guardian_business|fortune_|marketwatch_)/.test(srcId)) {
    return "business";
  }

  return "news";
}

/**
 * Authoritative primary / government / advisory provenance classification.
 */
function classifyProvenanceBadge(item, provenance) {
  const srcId = String(item?.sourceId || "").trim().toLowerCase();
  if (!srcId) return null;

  if (/^(cisa_kev|nvd_cves_recent|euvd_|cccs_alerts|openfda_enforcement|openfda_food_enforcement|msrc_update_guide)/.test(srcId)) {
    return makeBadge({
      family: "provenance",
      label: "ADVISORY",
      color: "amber",
      priority: 70,
      tier: "secondary",
      basis: { period: "Authoritative feed", baseline: "Official security/safety advisory", methodology: "Primary government or vendor security/safety advisory" },
      provenance,
    });
  }

  if (/^(sec_|fedreg_public_inspection)/.test(srcId)) {
    return makeBadge({
      family: "provenance",
      label: "FILING",
      color: "blue",
      priority: 70,
      tier: "secondary",
      basis: { period: "Regulatory record", baseline: "SEC / Federal Register", methodology: "Primary statutory or regulatory filing" },
      provenance,
    });
  }

  if (
    /^(usgs_|volcano_usgs|nws_|noaa_|swpc_|nasa_|bls_|treasury_|ecb_|cdc_|who_|worldbank_|fedreg_docs|news_un_|news_noaa|news_nasa_)/.test(
      srcId
    )
  ) {
    return makeBadge({
      family: "provenance",
      label: "OFFICIAL",
      color: "blue",
      priority: 68,
      tier: "secondary",
      basis: { period: "Authoritative agency", baseline: "Primary government/intergovernmental source", methodology: "Direct telemetry or release from official public agency" },
      provenance,
    });
  }

  if (/^(openfda_drugs|openfda_devices|openfda_drug_labels|github_advisories|osv_vulns|cve_circl|gdacs_)/.test(srcId)) {
    return makeBadge({
      family: "provenance",
      label: "PRIMARY",
      color: "grey",
      priority: 58,
      tier: "secondary",
      basis: { period: "Primary registry", baseline: "Canonical upstream database", methodology: "Direct record from authoritative technical registry" },
      provenance,
    });
  }

  return null;
}

function addSharedIntelligence(item, ctx, badges, provenance, nowMs) {
  // 1. Provenance badge for authoritative primary/government/advisory feeds
  const provBadge = classifyProvenanceBadge(item, provenance);
  if (provBadge) badges.push(provBadge);

  // 2. Freshness / Temporal (strictly gated by allowlisted future countdowns)
  const fresh = classifyFreshness(item?.timestamp || item?.fetched_at, nowMs, item?.sourceId || "");
  if (fresh) {
    if (fresh.future) {
      if (fresh.allowedCountdown && fresh.label) {
        badges.push(makeBadge({
          family: "temporal",
          label: fresh.label,
          color: "blue",
          priority: 72,
          tier: "secondary",
          value: Math.round(Math.abs(fresh.ageHours)),
          unit: "hours",
          basis: { period: "Upcoming", baseline: "Allowlisted event schedule", methodology: "Countdown from allowlisted scheduled event timestamp" },
          provenance,
        }));
      }
      // Synthetic / unallowlisted future timestamps are suppressed cleanly (no badge emitted).
    } else if (fresh.stale) {
      badges.push(makeBadge({
        family: "freshness",
        label: "STALE",
        color: "amber",
        priority: 62,
        tier: "secondary",
        value: Math.round(fresh.ageHours),
        unit: "hours",
        basis: { period: "Age threshold >= 36h", baseline: "15m observatory cadence", methodology: "Observation age exceeds 36-hour freshness threshold" },
        provenance,
      }));
    } else if (fresh.label) {
      badges.push(makeBadge({
        family: "freshness",
        label: `UPDATED ${fresh.label}`,
        color: "grey",
        priority: 25,
        tier: "tertiary",
        value: Math.round(fresh.ageHours * 60),
        unit: "minutes",
        basis: { period: "Observation age", baseline: "Current UTC clock", methodology: "Elapsed time since feed timestamp" },
        provenance,
      }));
    }
  }

  // 3. Publisher-Family Deduplicated Cross-Source Corroboration
  let indepCount = 0;
  let relatedCount = 0;

  if (Array.isArray(item?.sources) && item.sources.length > 0) {
    const fams = new Set(item.sources.map((s) => resolvePublisherFamily({ sourceId: String(s), source: String(s) })));
    indepCount = fams.size;
  } else if (ctx?.clusterFamilies) {
    const keys = corroborationKeys(item);
    let bestFams = 0;
    let bestRel = 0;
    for (const k of keys) {
      const fCount = ctx.clusterFamilies.get(k)?.size || 0;
      const rCount = (ctx.clusterSignalCount.get(k) || 0) - 1;
      if (fCount > bestFams) bestFams = fCount;
      if (rCount > bestRel) bestRel = rCount;
    }
    indepCount = bestFams;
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
      basis: { period: "Current pull", baseline: "Publisher-family deduplicated cluster", methodology: "Count of independent publisher families confirming this entity/event" },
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
      basis: { period: "Current pull", baseline: "Entity & headline triple cluster", methodology: "Other live signals sharing canonical vulnerability IDs or headline entity triples" },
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
      basis: { period: "Current pull", baseline: "Single-publisher occurrence", methodology: "No corroborating reports detected across other publisher families" },
      provenance,
    }));
  }

  return { indepCount, relatedCount };
}

/** Build the complete IntelligenceProfile for any Mushroom signal, alert, coin, or cluster. */
export function buildIntelligenceProfile(item, ctx = null) {
  const signalType = detectSignalType(item);
  const cohort = assignCohort(item);
  const m = item?.metrics || {};
  const title = String(item?.title || "");
  const nowMs = Number.isFinite(ctx?.referenceNowMs) ? ctx.referenceNowMs : Date.now();
  const provenance = {
    source: item?.source || item?.category || "Mushroom",
    observedAt: item?.timestamp || item?.fetched_at || null,
    calculatedAt: new Date(nowMs).toISOString(),
  };
  const badges = [];

  // -------------------------------------------------------------------------
  // 1. MARKETS CLASSIFIER (Direction, per-cohort robust Z-score, liquidity, polarity)
  // -------------------------------------------------------------------------
  if (signalType === "markets") {
    const srcId = String(item?.sourceId || "").toLowerCase();

    // Macro stress / inflation polarity inversion (BLS CPI yoy_pct, Fear & Greed)
    if (srcId === "bls_cpi") {
      const yoy = sanitizeNumericMetric(m.yoy_pct);
      if (yoy !== null) {
        const elevated = yoy >= 3.0;
        badges.push(makeBadge({
          family: "magnitude",
          label: `CPI ${yoy > 0 ? "+" : ""}${yoy.toFixed(1)}%`,
          color: elevated ? "amber" : "blue",
          priority: 90,
          tier: "primary",
          value: yoy,
          unit: "% YoY",
          basis: { period: "YoY CPI", baseline: "2.0% inflation target", methodology: "Consumer Price Index year-over-year change (higher inflation = macro stress)" },
          provenance,
        }));
      }
    } else if (srcId === "alternative_fng") {
      const fng = sanitizeNumericMetric(m.value, { min: 0, max: 100 });
      if (fng !== null) {
        const extreme = fng <= 25 || fng >= 75;
        badges.push(makeBadge({
          family: "severity",
          label: fng <= 25 ? `FEAR ${Math.round(fng)}` : fng >= 75 ? `GREED ${Math.round(fng)}` : `F&G ${Math.round(fng)}`,
          color: extreme ? "amber" : "grey",
          priority: 88,
          tier: "primary",
          value: fng,
          unit: "index",
          basis: { period: "Daily sentiment", baseline: "0-100 regime bands (<25 / >75 extreme)", methodology: "Extreme sentiment readings indicate regime stress rather than directional return" },
          provenance,
        }));
      }
    } else {
      const chg = sanitizeNumericMetric(item?.change_24h ?? m.change_pct ?? m.change_24h_pct ?? m.change_24h, { min: -500, max: 500 });
      if (chg !== null) {
        const absChg = Math.abs(chg);
        const dirColor = chg > 0.25 ? "green" : chg < -0.25 ? "red" : "grey";
        const arrow = chg > 0.25 ? "▲" : chg < -0.25 ? "▼" : "•";
        badges.push(makeBadge({
          family: "direction",
          label: `${arrow} ${chg > 0 ? "+" : ""}${chg.toFixed(1)}%`,
          color: dirColor,
          priority: 95,
          tier: "primary",
          value: chg,
          unit: "%",
          basis: { period: "24h", baseline: "Previous 24h close", methodology: "24-hour percentage price/TVL change" },
          provenance,
          interaction: { action: "filter", target: "active-view", filterKey: "direction", filterValue: chg >= 0 ? "UP" : "DOWN" },
        }));

        // Per-cohort median/MAD robust z-score (never mixing social velocity into financial pools)
        const rStats = ctx?.baselines?.[cohort]?.returnStats;
        if (rStats && rStats.n >= 5) {
          const z = robustZScore(chg, rStats.median, rStats.mad, rStats.n);
          if (z !== null && Math.abs(z) >= 2.5) {
            badges.push(makeBadge({
              family: "significance",
              label: `OUTLIER ${z > 0 ? "+" : ""}${z.toFixed(1)}σ`,
              color: Math.abs(z) >= 4.0 ? "amber" : "purple",
              priority: 86,
              tier: "secondary",
              value: +z.toFixed(2),
              unit: "σ (MAD)",
              basis: { period: "24h cohort", baseline: `${cohort} median ${rStats.median.toFixed(2)}%, MAD ${rStats.mad.toFixed(2)}%`, methodology: `Per-cohort robust z-score (n=${rStats.n})` },
              provenance,
            }));
          }
        }

        if (absChg >= 8) {
          badges.push(makeBadge({
            family: "magnitude",
            label: "HIGH VOL",
            color: "amber",
            priority: 80,
            tier: "secondary",
            value: absChg,
            unit: "%",
            basis: { period: "24h", baseline: "|Δ| >= 8.0%", methodology: "Absolute 24h move exceeds 8% high-volatility threshold" },
            provenance,
          }));
        }
      }
    }

    const mcapRank = sanitizeNumericMetric(item?.rank ?? m.rank, { min: 1, max: 10 });
    if (mcapRank !== null) {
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

    const vol = sanitizeNumericMetric(item?.volume_24h ?? m.volume_24h, { disallowZero: true, min: 0 });
    const mcap = sanitizeNumericMetric(item?.market_cap ?? m.market_cap, { disallowZero: true, min: 0 });
    if (vol !== null && mcap !== null && mcap > 0) {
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
  // 2. EARTHQUAKES CLASSIFIER (Strictly seismic sources: Magnitude, severity, depth)
  // -------------------------------------------------------------------------
  else if (signalType === "earthquakes") {
    const magMatch = title.match(/\bM\s*(\d+(?:\.\d+)?)\b/i);
    const mag = sanitizeNumericMetric(m.magnitude ?? m.mag ?? item?.severity ?? (magMatch ? magMatch[1] : null), { min: 0, max: 10.5 });
    if (mag !== null) {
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
    const depth = sanitizeNumericMetric(m.depth_km ?? m.depth, { min: 0, max: 800 });
    if (depth !== null) {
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
  // 3. CYBERSECURITY CLASSIFIER (KEV, OVERDUE / DUE TODAY / DUE IN Nd, CVSS, EPSS)
  // -------------------------------------------------------------------------
  else if (signalType === "cybersecurity") {
    const srcId = String(item?.sourceId || "").toLowerCase();
    const due = parseDueDeadline(item, nowMs);
    if (due) {
      if (due.status === "overdue") {
        badges.push(makeBadge({
          family: "lifecycle",
          label: "OVERDUE",
          color: "red",
          priority: 98,
          tier: "primary",
          value: Math.abs(due.daysDelta),
          unit: "days overdue",
          basis: { period: `Due ${due.dueIso.slice(0, 10)}`, baseline: "Current UTC date", methodology: "Known Exploited Vulnerability past federal remediation deadline" },
          provenance,
        }));
      } else if (due.status === "due_today") {
        badges.push(makeBadge({
          family: "temporal",
          label: "DUE TODAY",
          color: "red",
          priority: 97,
          tier: "primary",
          value: 0,
          unit: "days",
          basis: { period: `Due ${due.dueIso.slice(0, 10)}`, baseline: "Current UTC date", methodology: "Federal remediation deadline expires today (UTC)" },
          provenance,
        }));
      } else {
        badges.push(makeBadge({
          family: "temporal",
          label: due.label,
          color: due.daysDelta <= 3 ? "amber" : "blue",
          priority: 86,
          tier: "secondary",
          value: due.daysDelta,
          unit: "days",
          basis: { period: `Due ${due.dueIso.slice(0, 10)}`, baseline: "Current UTC date", methodology: "Days remaining until CISA KEV remediation deadline" },
          provenance,
        }));
      }
    }

    if (srcId === "cisa_kev") {
      badges.push(makeBadge({
        family: "severity",
        label: "KEV",
        color: "red",
        priority: 95,
        tier: "primary",
        basis: { period: "Active exploitation", baseline: "CISA KEV Catalog", methodology: "Confirmed actively exploited vulnerability in CISA KEV catalog" },
        provenance,
      }));
    }

    const cvss = sanitizeNumericMetric(m.cvss ?? m.score_cvss, { disallowZero: true, min: 0.1, max: 10 });
    const sevLabel = String(m.severity || "").toUpperCase();
    if (cvss !== null) {
      if (cvss >= 9.0) {
        badges.push(makeBadge({
          family: "severity",
          label: "CRITICAL",
          color: "red",
          priority: 94,
          tier: "primary",
          value: cvss,
          unit: "CVSS",
          basis: { period: "NVD/EUVD", baseline: "CVSS >= 9.0 Critical", methodology: "Critical-severity vulnerability score" },
          provenance,
        }));
      }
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
    } else if (sevLabel === "CRITICAL" || srcId === "euvd_critical" || srcId === "euvd_exploited") {
      badges.push(makeBadge({
        family: "severity",
        label: "CRITICAL",
        color: "red",
        priority: 94,
        tier: "primary",
        basis: { period: "Advisory feed", baseline: "Official critical/exploited advisory", methodology: "Vendor or CERT critical/exploited vulnerability classification" },
        provenance,
      }));
    }

    const epss = sanitizeNumericMetric(m.epss, { disallowZero: true, min: 0, max: 1 });
    if (epss !== null && epss >= 0.5) {
      badges.push(makeBadge({
        family: "prediction",
        label: `EPSS ${Math.round(epss * 100)}%`,
        color: "purple",
        state: "predicted",
        priority: 84,
        tier: "secondary",
        value: +(epss * 100).toFixed(1),
        unit: "%",
        basis: { period: "30-day exploit forecast", baseline: "EPSS >= 50% exploitation probability", methodology: "FIRST EPSS predicted 30-day exploitation probability" },
        provenance,
      }));
    }
  }

  // -------------------------------------------------------------------------
  // 4. PREDICTION MARKETS & PROBABILITY-BEARING SIGNALS
  // -------------------------------------------------------------------------
  else if (signalType === "prediction") {
    const rawProb = sanitizeNumericMetric(m.probability ?? m.odds_pct, { min: 0, max: 100 });
    const pct = rawProb !== null ? (rawProb <= 1 && m.probability != null ? rawProb * 100 : rawProb) : null;
    badges.push(makeBadge({
      family: "prediction",
      label: pct !== null ? `${Math.round(pct)}% ODDS` : "PREDICTION",
      color: "purple",
      state: "predicted",
      priority: 92,
      tier: "primary",
      value: pct !== null ? +pct.toFixed(1) : null,
      unit: pct !== null ? "%" : null,
      basis: { period: "Live market odds", baseline: "Implied probability 0-100%", methodology: "Prediction-market implied probability or forecast odds" },
      provenance,
    }));
  }

  // -------------------------------------------------------------------------
  // 5. GEOPOLITICAL CLASSIFIER (Event type, Goldstein as classification NOT green/red)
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

    const gold = sanitizeNumericMetric(m.goldstein ?? item?.goldstein ?? item?.event?.goldstein, { min: -10, max: 10 });
    if (gold !== null) {
      badges.push(makeBadge({
        family: "severity",
        label: `GOLDSTEIN ${gold > 0 ? "+" : ""}${gold.toFixed(1)}`,
        color: gold <= -6 ? "red" : gold < 0 ? "amber" : "blue",
        priority: 76,
        tier: "secondary",
        value: gold,
        unit: "scale",
        basis: { period: "GDELT event", baseline: "Goldstein -10 to +10", methodology: "Theoretical stability impact score (negative = conflict/escalation)" },
        provenance,
      }));
    }
  }

  // -------------------------------------------------------------------------
  // 6. WEATHER / DISASTER ALERT CLASSIFIER (Strictly NWS / GDACS alerts)
  // -------------------------------------------------------------------------
  else if (signalType === "weather") {
    const sevStr = String(m.severity || item?.severity || "").toLowerCase();
    const isTsunami = /tsunami/i.test(`${item?.kind || ""} ${title}`);
    const isSevere = isTsunami || /extreme|severe|red/i.test(sevStr) || /warning|tornado|hurricane|blizzard/i.test(title);
    badges.push(makeBadge({
      family: "severity",
      label: isTsunami ? "TSUNAMI" : isSevere ? "WARNING" : "WATCH",
      color: isTsunami || isSevere ? "red" : "amber",
      priority: 96,
      tier: "primary",
      basis: { period: "Active NWS/GDACS alert", baseline: "CAP / GDACS severity scale", methodology: "Official meteorological, tsunami, or disaster alert level" },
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
  // 7. SPACE WEATHER & ASTRONOMY CLASSIFIERS (Observed vs Forecast/Prediction)
  // -------------------------------------------------------------------------
  else if (signalType === "space_weather" || signalType === "astronomy") {
    const srcId = String(item?.sourceId || "").toLowerCase();
    const isForecast =
      srcId === "swpc_kp_forecast" ||
      srcId === "nasa_neo" ||
      srcId === "ll2_upcoming" ||
      /forecast|predict|expected|upcoming|approach/i.test(title);
    badges.push(makeBadge({
      family: isForecast ? "prediction" : "classification",
      label: isForecast ? "FORECAST" : signalType === "space_weather" ? "SPACE WX" : "ASTRONOMY",
      color: isForecast ? "purple" : "blue",
      priority: 88,
      tier: "primary",
      state: isForecast ? "predicted" : "observed",
      basis: { period: "SWPC/NASA", baseline: isForecast ? "Model/orbital forecast" : "Direct observation", methodology: isForecast ? "Model-derived or orbital forecast distinguished from observation" : "Direct observatory measurement" },
      provenance,
    }));

    const kp = sanitizeNumericMetric(m.kp, { min: 0, max: 9 });
    if (kp !== null) {
      badges.push(makeBadge({
        family: "magnitude",
        label: `KP ${kp.toFixed(0)}`,
        color: kp >= 7 ? "red" : kp >= 5 ? "amber" : "blue",
        priority: 80,
        tier: "secondary",
        value: kp,
        unit: "Kp",
        basis: { period: "3h geomagnetic index", baseline: "Kp >= 5 geomagnetic storm", methodology: "NOAA SWPC planetary K-index" },
        provenance,
      }));
    }
  }

  // -------------------------------------------------------------------------
  // 8. SOCIAL / NEWS / JOBS / BUSINESS CLASSIFIERS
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
    const srcId = String(item?.sourceId || "").toLowerCase();
    const isFiling = srcId.startsWith("sec_") || /8-k|10-k|form\s*4/i.test(title);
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
    // Velocity-thresholded TRENDING: only emit when item exceeds cohort robust z >= 1.5 or top decile
    const vel = extractSocialVelocity(item);
    const vStats = ctx?.baselines?.social_velocity?.velocityStats;
    let isTrending = false;
    let trendDetail = "Cohort top-decile social velocity";
    if (vel !== null && vStats && vStats.n >= 5) {
      const z = robustZScore(vel, vStats.median, vStats.mad, vStats.n);
      const pct = percentileRank(vel, vStats.sorted);
      if (z !== null && z >= 1.5) {
        isTrending = true;
        trendDetail = `Robust velocity z=${z.toFixed(1)}σ (>= 1.5σ cohort threshold, n=${vStats.n})`;
      } else if (z === null && pct !== null && pct >= 90) {
        isTrending = true;
        trendDetail = `Top decile social velocity (p${Math.round(pct)}, n=${vStats.n})`;
      }
    } else if (vel !== null && vel >= 250) {
      isTrending = true;
      trendDetail = `Direct engagement velocity ${vel} (>= 250 threshold)`;
    }

    if (isTrending) {
      badges.push(makeBadge({
        family: "velocity",
        label: "TRENDING",
        color: "purple",
        priority: 80,
        tier: "primary",
        value: vel,
        unit: "velocity",
        basis: { period: "Live attention", baseline: "social_velocity cohort z >= 1.5σ", methodology: trendDetail },
        provenance,
      }));
    }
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

  const { indepCount, relatedCount } = addSharedIntelligence(item, ctx, badges, provenance, nowMs);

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
    cohort,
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
  section.className = "v2-drawer-section v3-ib-inspector is-compact";

  const heading = document.createElement("h3");
  heading.className = "v2-drawer-kicker";
  heading.textContent = `Intelligence Badges · ${profile.signalType.replace(/_/g, " ")} (${badges.length})`;
  section.append(heading);

  // Compact chip row: one pill per badge, full baseline definition on hover/focus tooltip.
  const chips = document.createElement("div");
  chips.className = "v3-ib-chip-row";
  chips.setAttribute("role", "list");

  const list = document.createElement("ul");
  list.className = "v3-ib-detail-list";

  for (const b of badges) {
    const tip = `${b.basis.methodology} (Baseline: ${b.basis.baseline}) · ${b.tier} · ${b.family} · ${b.basis.period}`;
    const chip = document.createElement(onBadgeClick ? "button" : "span");
    if (onBadgeClick) {
      chip.type = "button";
      chip.addEventListener("click", () => onBadgeClick(b));
    }
    chip.className = `v3-ib v3-ib-${b.color} tier-${b.tier}`;
    chip.dataset.family = b.family;
    chip.dataset.badge = b.label;
    chip.dataset.ibColor = b.color;
    chip.dataset.ibTier = b.tier;
    chip.title = tip;
    chip.setAttribute("aria-label", `${b.label}: ${tip}`);
    chip.setAttribute("role", "listitem");
    chip.textContent = b.label;
    chips.append(chip);

    const li = document.createElement("li");
    li.className = "v3-ib-detail-row";
    const top = document.createElement("div");
    top.className = "v3-ib-detail-top";
    const label = document.createElement("span");
    label.className = `v3-ib v3-ib-${b.color} tier-${b.tier}`;
    label.textContent = b.label;
    const meta = document.createElement("span");
    meta.className = "v3-ib-detail-meta";
    meta.textContent = `${b.tier} · ${b.family} · ${b.basis.period}`;
    top.append(label, meta);
    const desc = document.createElement("p");
    desc.className = "v3-ib-detail-method";
    desc.textContent = `${b.basis.methodology} (Baseline: ${b.basis.baseline})`;
    li.append(top, desc);
    list.append(li);
  }

  const explain = document.createElement("details");
  explain.className = "v3-ib-explain";
  const summary = document.createElement("summary");
  summary.textContent = "Explain badges";
  explain.append(summary, list);

  section.append(chips, explain);
  return section;
}
