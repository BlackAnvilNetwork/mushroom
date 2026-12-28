/** Two-sided world board. Numbers come from readings and retained series, never from a preset payoff. */

import {
  acceleration,
  bootstrapMedian,
  bootstrapSkew,
  cointegratedSpread,
  logReturns,
  mannKendall,
  theilSen,
} from "./board-stats.js";
import { cleanGdeltTitle, isNoisyGdeltEvent, isNoisyGdeltUrl } from "./gdelt-live.js";
import { renderSparklineSvg } from "./sparklines.js";
import { matchesTierFilter, rankSignal, renderRankBadge, renderRankingBar } from "./ranking.js";
import { buildIntelligenceProfile, renderBadgeStrip } from "./intelligence-badges.js";

export const DOMAINS = [
  {
    id: "cyber",
    label: "Cyber & vulnerabilities",
    gate: "High-stakes",
    cost: "Unpatched fleets and the insurers behind them.",
    pay: "Patch automation and migration work, only where a reading names it.",
    measure: "Exploited-flaw lists, exploit probability (EPSS), and remediation due dates.",
    alarm: "A false alarm costs minutes of checking. A miss can be a breach.",
    blind: "Flaws nobody has published, and compromises that never get disclosed.",
    action: "Patch by the due date, or isolate the named product.",
    role: "security",
  },
  {
    id: "conflict",
    label: "Conflict & security",
    gate: "High-stakes",
    cost: "Energy importers and transit insurers, when the event names that exposure.",
    pay: "Defense and rerouted logistics, only when the reading names them.",
    measure: "Composite tension index (−10 to +10) blending event severity and news tone.",
    alarm: "A false alarm reprices a region that did not move.",
    blind: "Mobilization before contact, and intent.",
    action: "Reprice the named place. Do not treat a single headline as a payoff.",
    role: "policy",
  },
  {
    id: "politics",
    label: "Politics & diplomacy",
    gate: "Moderate",
    cost: "Whoever the old rule protected, when the document names them.",
    pay: "Whoever the new rule names.",
    measure: "Diplomatic & policy event tone index, plus named filings and statements.",
    alarm: "Political stories overstate. The cost of a false alarm is a wasted watch.",
    blind: "Committee work, implementation lag, and courts.",
    action: "Watch the named sector, not the headline.",
    role: "policy",
  },
  {
    id: "market",
    label: "Markets & crypto",
    gate: "High-stakes",
    cost: "Holders of the named coin or pair when the measured move is down.",
    pay: "Holders of the named coin or pair when the measured move is up.",
    measure: "24-hour price change, plus daily closes where a series was retained.",
    alarm: "You can trade on this, so a false alarm has a cash cost.",
    blind: "Why the price moved, and who is positioned.",
    action: "Size gradually and state the stop. A spread that is not mean-reverting is not a trade.",
    role: "markets",
  },
  {
    id: "climate",
    label: "Climate & hazards",
    gate: "High-stakes",
    cost: "The named place. Magnitude is a hazard size, not a signed payoff.",
    pay: "No beneficiary is named in the quake reading.",
    measure: "Deduplicated seismic magnitude, location, and time across USGS & EMSC.",
    alarm: "Events are cheap to verify. A miss leaves a footprint unchecked.",
    blind: "Slow-onset stress and uninstrumented regions.",
    action: "Check the named place.",
    role: "general",
  },
  {
    id: "tech",
    label: "Technology & software",
    gate: "Moderate",
    cost: "Incumbents, when a reading names the displaced product.",
    pay: "The named tool or release. Adoption is not measured here.",
    measure: "High-engagement developer discussions, repositories, and service status.",
    alarm: "Hype inflates. A false alarm costs a pilot, not a fleet.",
    blind: "Production reliability.",
    action: "Pilot small, measure, then size.",
    role: "general",
  },
  {
    id: "culture",
    label: "Culture & attention",
    gate: "Background",
    cost: "Nothing in the reading is a cash loss. A view drop is attention, not money.",
    pay: "The named article or chart item, as attention.",
    measure: "Wikipedia daily views and chart ranks (small-base spikes annotated).",
    alarm: "A false alarm costs a glance.",
    blind: "Durability and conversion into anything else.",
    action: "Note the window. Do not treat views as revenue.",
    role: "general",
  },
  {
    id: "health",
    label: "Health & biology",
    gate: "High-stakes",
    cost: "The geography named in the notice.",
    pay: "Diagnostics and capacity, only when the notice names them.",
    measure: "WHO outbreak notices, clinical trials, and biomedical papers.",
    alarm: "A miss can leave an exposed population unnamed.",
    blind: "Asymptomatic spread and reporting completeness.",
    action: "Track the named geography, not the raw count.",
    role: "general",
  },
  {
    id: "supply",
    label: "Supply chain & infra",
    gate: "High-stakes",
    cost: "Downstream operators, when a notice names the port, chip, cloud, or cable.",
    pay: "An alternate supplier, only when the notice names one.",
    measure: "Infrastructure status, grid/carbon, and supply-chain notices.",
    alarm: "A miss is a stockout. A false alarm is a needless second source.",
    blind: "Inventory buffers and informal substitution.",
    action: "Identify the second source when the notice names the break.",
    role: "markets",
  },
  {
    id: "science",
    label: "Science & research",
    gate: "Background",
    cost: "Incumbent methods, years out, and only if the paper says so.",
    pay: "Adjacent fields, years out.",
    measure: "Recent arXiv, OpenAlex, and Crossref papers.",
    alarm: "Background only. A false alarm costs a read.",
    blind: "Replication.",
    action: "Read the method, not the claim.",
    role: "general",
  },
];

const ROLE_ORDER = {
  security: ["cyber", "conflict", "supply", "market", "climate", "health", "politics", "tech", "culture", "science"],
  markets: ["market", "supply", "cyber", "politics", "conflict", "climate", "tech", "health", "culture", "science"],
  policy: ["politics", "conflict", "health", "climate", "supply", "cyber", "market", "science", "tech", "culture"],
  general: DOMAINS.map((domain) => domain.id),
};

const uiPrefs = {
  hideOverdueCves: false,
};

function num(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function httpUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url) ? url : "";
}

function fmtCompact(n) {
  if (n == null || !Number.isFinite(n)) return "";
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}k`;
  return String(Math.round(n));
}

export function domainOf(signal) {
  const id = String(signal.sourceId || "");
  const tags = (signal.tags || []).join(" ");
  if (/cisa|kev|nvd|cve|vuln|ghsa|osv|msrc|exploit|advisory|feodo|threat/.test(id) || /\bcve\b/i.test(signal.title || "")) return "cyber";
  if (id === "gdelt_events_15m") {
    const root = String(signal.metrics?.event_code || "").slice(0, 2);
    if (["10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20"].includes(root)) return "conflict";
    return "politics";
  }
  if (/who_|pubmed|clinicaltrial|outbreak|health/.test(id)) return "health";
  if (/usgs_all|usgs_comcat|usgs_m45|usgs_sig|quake_|eonet|gdacs|nws_|volcano|open_meteo|swpc/.test(id)) return "climate";
  if (/coingecko|binance|coinlore|coinpaprika|kraken|bitstamp|coinbase|okx|deribit|frankfurter|treasury_|defillama/.test(id)) return "market";
  if (/wiki_trend|apple_|mastodon|bsky_|listenbrainz|google_trends/.test(id)) return "culture";
  if (/arxiv|openalex|crossref|pubmed_ai/.test(id)) return "science";
  if (/cloudflare_status|openai_status|uk_carbon|port|supply|pipeline|cable|entsoe|grid/.test(id) || /supply|port|cable|outage/.test(tags)) return "supply";
  if (/github|hn_|gitlab|npm_|pypi/.test(id)) return "tech";
  if (/whitehouse|fedreg|congress|politico|un_news|un_press|federalreserve|sec_current/.test(id)) return "politics";
  if (signal.categoryId === "markets") return "market";
  if (signal.categoryId === "world") return "climate";
  if (signal.categoryId === "trending") return "culture";
  if (signal.categoryId === "tech") return "tech";
  return "politics";
}

function cleanSymbol(value) {
  const cleaned = String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/(USDT|USDC|USD)$/g, "");
  return cleaned.length >= 2 && cleaned.length <= 12 ? cleaned : "";
}

function marketSymbol(signal) {
  const fromMetric = cleanSymbol(signal.metrics?.symbol || signal.metrics?.pair || "");
  if (fromMetric) return fromMetric;
  const paren = String(signal.title || "").toUpperCase().match(/\(([A-Z0-9]{2,12})\)/);
  if (paren) return cleanSymbol(paren[1]);
  const token = String(signal.title || "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .map(cleanSymbol)
    .find(Boolean);
  return token || "";
}

function daysUntil(iso, now) {
  if (!iso) return null;
  const due = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(due)) return null;
  return Math.round((due - Date.parse(now.slice(0, 10) + "T00:00:00Z")) / 86400000);
}

function exposureFor(signal, domain, signed) {
  const tags = signal.tags || [];
  if (domain === "cyber") {
    const vendor = tags.find((tag) => !/^(cisa|kev|security|nvd|cve)$/i.test(tag));
    const product = tags.filter((tag) => !/^(cisa|kev|security|nvd|cve)$/i.test(tag))[1];
    const named = [vendor, product].filter(Boolean).join(" · ");
    return {
      subject: named || signal.title,
      beneficiary: "not named in this reading",
      victim: named ? `operators of ${named}` : "not named in this reading",
      second: "not measured",
    };
  }
  if (domain === "climate") {
    return {
      subject: signal.title,
      beneficiary: "not named in this reading",
      victim: signal.title,
      second: "not measured",
    };
  }
  if (domain === "market" && signal.metrics?.symbol) {
    const symbol = signal.metrics.symbol;
    return {
      subject: symbol,
      beneficiary: signed > 0 ? `holders of ${symbol}` : "not named in this reading",
      victim: signed < 0 ? `holders of ${symbol}` : "not named in this reading",
      second: "not measured",
    };
  }
  if (domain === "culture") {
    return {
      subject: signal.title,
      beneficiary: "not named in this reading",
      victim: "not named in this reading",
      second: "not measured",
      note: "The signed number measures attention, not a cash payoff.",
    };
  }
  if (domain === "conflict" || domain === "politics") {
    return {
      subject: signal.title,
      beneficiary: "not named in this reading",
      victim: "not named in this reading",
      second: "not measured",
      note: "Composite tension/tone index (−10 to +10) from event severity and article tone.",
    };
  }
  return {
    subject: signal.title,
    beneficiary: "not named in this reading",
    victim: "not named in this reading",
    second: "not measured",
  };
}

function gdeltCompositeScore(metrics) {
  const goldstein = num(metrics?.goldstein);
  if (goldstein == null) return null;
  const tone = num(metrics?.tone);
  const clampedTone = tone == null ? 0 : clamp(tone, -10, 10);
  // Blend event severity (55%) with article tone (45%) so readings carry real variance instead of flooring at -10.00
  const composite = 0.55 * goldstein + 0.45 * clampedTone;
  return Number(clamp(composite, -9.8, 9.8).toFixed(2));
}

function signedReading(signal, now) {
  const domain = domainOf(signal);
  const url = httpUrl(signal.url);
  if (!url) return null;
  const metrics = signal.metrics || {};

  // Markets
  if (domain === "market" && num(metrics.change_pct) != null && (metrics.symbol || metrics.pair || signal.title)) {
    const value = num(metrics.change_pct);
    const symbol = marketSymbol(signal);
    if (!symbol) return null;
    const smallBase = Math.abs(value) >= 200;
    return {
      id: signal.id,
      title: symbol,
      url,
      domain,
      value,
      unit: "% (24h)",
      signed: true,
      smallBase,
      symbol,
      source: signal.source,
      exposure: exposureFor({ ...signal, metrics: { ...metrics, symbol } }, domain, value),
    };
  }

  // Culture (Wikipedia trends)
  if (domain === "culture" && String(signal.sourceId).startsWith("wiki_trend") && num(metrics.change_pct) != null) {
    const value = num(metrics.change_pct);
    const views = num(metrics.views);
    const priorViews = views != null && value > -100 ? views / (1 + value / 100) : null;
    const absDelta = views != null && priorViews != null ? views - priorViews : null;
    const smallBase = Math.abs(value) >= 250 || (priorViews != null && priorViews < 5000 && Math.abs(value) >= 100);
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain,
      value,
      views,
      absDelta,
      smallBase,
      unit: "% views (24h)",
      signed: true,
      source: signal.source,
      exposure: exposureFor(signal, domain, value),
    };
  }

  // Conflict & Politics from GDELT (cleaned & filtered)
  if ((domain === "conflict" || domain === "politics") && signal.sourceId === "gdelt_events_15m" && num(metrics.goldstein) != null) {
    if (isNoisyGdeltUrl(url) || isNoisyGdeltEvent(signal)) return null;
    const score = gdeltCompositeScore(metrics);
    if (score == null) return null;
    const cleanTitle = cleanGdeltTitle(signal.title, url, signal.geo?.country);
    if (!cleanTitle || cleanTitle.length < 10) return null;
    return {
      id: signal.id,
      title: cleanTitle,
      url,
      domain,
      value: score,
      goldstein: num(metrics.goldstein),
      tone: num(metrics.tone),
      unit: "tension index",
      signed: true,
      source: "GDELT",
      exposure: exposureFor({ ...signal, title: cleanTitle }, domain, score),
    };
  }

  // Cyber (CISA KEV due dates)
  if (domain === "cyber" && metrics.due) {
    const left = daysUntil(metrics.due, now);
    const epss = num(metrics.epss);
    const overdue = left != null && left < 0;
    const cveId = String(signal.title || "").match(/CVE-\d{4}-\d{4,}/i)?.[0]?.toUpperCase() || "";
    return {
      id: signal.id,
      cveId,
      title: signal.title,
      url,
      domain,
      value: epss,
      unit: epss == null ? "due date" : "EPSS",
      signed: false,
      hazard: true,
      overdue,
      daysLeft: left,
      due: metrics.due,
      rankKey: overdue ? (epss ?? 0) * 0.25 : epss != null && left != null ? epss / Math.max(left, 1) : epss ?? 0,
      rankLabel: overdue ? "Overdue KEV remediation" : "Exploit urgency (EPSS / days)",
      source: signal.source,
      exposure: exposureFor(signal, domain, null),
    };
  }

  // Climate / Seismic (M5+)
  if (/usgs_all|usgs_comcat|usgs_m45|usgs_sig|quake_/.test(signal.sourceId) && num(metrics.magnitude) != null && num(metrics.magnitude) >= 5) {
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain: "climate",
      value: num(metrics.magnitude),
      unit: "magnitude",
      signed: false,
      hazard: true,
      isQuake: true,
      isUsgs: /usgs_/i.test(signal.sourceId),
      lat: num(signal.geo?.lat),
      lon: num(signal.geo?.lon),
      tsMs: Date.parse(signal.timestamp || "") || 0,
      source: signal.source,
      exposure: exposureFor(signal, "climate", null),
    };
  }

  // Tech (HN / GitHub high-engagement activity)
  if (domain === "tech" && (num(metrics.points) >= 80 || num(metrics.stars) >= 100)) {
    const pts = num(metrics.points);
    const stars = num(metrics.stars);
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain: "tech",
      value: pts ?? stars,
      unit: pts != null ? "HN pts" : "GitHub ★",
      signed: false,
      tracked: true,
      rankKey: pts ?? stars,
      source: signal.source,
      exposure: exposureFor(signal, "tech", null),
    };
  }

  // Health (WHO Outbreak News & ClinicalTrials)
  if (domain === "health" && /who_don|who_news|clinicaltrials/.test(signal.sourceId)) {
    const isOutbreak = /who_don/.test(signal.sourceId);
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain: "health",
      value: null,
      unit: isOutbreak ? "WHO outbreak notice" : "clinical trial",
      signed: false,
      hazard: isOutbreak,
      tracked: !isOutbreak,
      rankKey: isOutbreak ? 2 : 1,
      source: signal.source,
      exposure: exposureFor(signal, "health", null),
    };
  }

  // Supply & Infrastructure notices
  if (domain === "supply" && /cloudflare_status|openai_status|uk_carbon/.test(signal.sourceId)) {
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain: "supply",
      value: num(metrics.intensity ?? metrics.value),
      unit: /uk_carbon/.test(signal.sourceId) ? "gCO2/kWh" : "status notice",
      signed: false,
      tracked: true,
      rankKey: 1,
      source: signal.source,
      exposure: exposureFor(signal, "supply", null),
    };
  }

  // Science (OpenAlex cited papers / recent arXiv)
  if (domain === "science" && /openalex|arxiv|crossref/.test(signal.sourceId)) {
    const cited = num(metrics.cited_by);
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain: "science",
      value: cited,
      unit: cited != null ? "citations" : "preprint",
      signed: false,
      tracked: true,
      rankKey: cited ?? 1,
      source: signal.source,
      exposure: exposureFor(signal, "science", null),
    };
  }

  return null;
}

function titleTokenSet(title) {
  return new Set(
    String(title || "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4),
  );
}

function tokenOverlapRatio(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared += 1;
  return shared / (a.size + b.size - shared);
}

function dedupeReadings(readings) {
  const seen = new Set();
  const seenUrls = new Set();
  const keptQuakes = [];
  const keptGdeltTokens = [];
  const out = [];

  for (const reading of readings) {
    // 1. Market symbol dedupe
    if (reading.symbol) {
      const k = `market|${reading.symbol}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(reading);
      continue;
    }

    // 2. CVE ID dedupe
    if (reading.cveId) {
      const k = `cve|${reading.cveId}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(reading);
      continue;
    }

    // 3. Spatial-temporal Earthquake dedupe (merges USGS + EMSC + overlapping feeds)
    if (reading.isQuake) {
      const dupIdx = keptQuakes.findIndex((prev) => {
        if (reading.lat != null && prev.lat != null && reading.lon != null && prev.lon != null) {
          const dLat = Math.abs(reading.lat - prev.lat);
          const dLon = Math.abs(reading.lon - prev.lon);
          const dMag = Math.abs((reading.value || 0) - (prev.value || 0));
          const dTime = Math.abs((reading.tsMs || 0) - (prev.tsMs || 0));
          if (dLat <= 1.0 && dLon <= 1.0 && dMag <= 0.5 && (dTime <= 15 * 60 * 1000 || !reading.tsMs || !prev.tsMs)) {
            return true;
          }
        }
        return prev.title.toLowerCase() === reading.title.toLowerCase();
      });
      if (dupIdx !== -1) {
        // Prefer USGS descriptive title over EMSC all-caps title
        if (reading.isUsgs && !keptQuakes[dupIdx].isUsgs) {
          const outIdx = out.indexOf(keptQuakes[dupIdx]);
          keptQuakes[dupIdx] = reading;
          if (outIdx !== -1) out[outIdx] = reading;
        }
        continue;
      }
      keptQuakes.push(reading);
      out.push(reading);
      continue;
    }

    // 4. GDELT URL + near-identical headline dedupe
    if (reading.source === "GDELT") {
      const urlKey = String(reading.url || "").split("#")[0].split("?")[0].toLowerCase();
      if (urlKey && seenUrls.has(urlKey)) continue;
      const toks = titleTokenSet(reading.title);
      if (toks.size >= 3 && keptGdeltTokens.some((prev) => tokenOverlapRatio(prev, toks) >= 0.65)) continue;
      if (urlKey) seenUrls.add(urlKey);
      if (toks.size >= 3) keptGdeltTokens.push(toks);
      out.push(reading);
      continue;
    }

    // 5. General normalized title + domain dedupe
    const normTitle = String(reading.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const key = `${reading.domain}|${normTitle}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(reading);
  }
  return out;
}

function trendRow(series) {
  const values = (series.points || []).map((point) => Number(point.v)).filter(Number.isFinite);
  const slope = theilSen(values);
  const mk = mannKendall(values);
  const accel = acceleration(values);
  const moves = series.kind === "views" ? values.slice(1).map((value, index) => value - values[index]) : logReturns(values);
  const skew = bootstrapSkew(moves, series.id);
  const established = mk.p != null && mk.p <= 0.05 && (mk.nStar == null || mk.nStar >= 8);
  return {
    id: series.id,
    title: series.title,
    url: series.url,
    domain: series.domain,
    unit: series.unit,
    n: values.length,
    end: series.points?.at(-1)?.t || "",
    slope,
    mk,
    accel,
    skew,
    established,
    last: values.at(-1),
  };
}

export function buildBoard(signals, seriesPack, now = new Date().toISOString()) {
  const readings = dedupeReadings(
    signals
      .map((signal) => signedReading(signal, now))
      .filter(Boolean)
      .sort((a, b) => {
        const rank = (reading) => (/coingecko/i.test(reading.source || "") ? 2 : reading.isUsgs ? 1 : 0);
        return rank(b) - rank(a) || Math.abs(b.value || 0) - Math.abs(a.value || 0);
      }),
  );

  // Count raw domain activity so domains without signed numbers still show live coverage
  const rawCounts = {};
  for (const s of signals) {
    const d = domainOf(s);
    rawCounts[d] = (rawCounts[d] || 0) + 1;
  }

  const categories = DOMAINS.map((domain) => {
    const domainReadings = readings.filter((reading) => reading.domain === domain.id);
    const signed = domainReadings
      .filter((reading) => reading.signed && !reading.smallBase)
      .map((reading) => reading.value);
    const boot = bootstrapMedian(signed, `cat:${domain.id}`);
    const hazards = domainReadings.filter((reading) => reading.hazard).length;
    const overdueCount = domainReadings.filter((reading) => reading.overdue).length;
    const trackedCount = domainReadings.filter((reading) => reading.tracked).length;
    return {
      ...domain,
      boot,
      hazards,
      overdueCount,
      trackedCount,
      totalReadings: domainReadings.length,
      rawCount: rawCounts[domain.id] || 0,
      unit:
        domain.id === "culture"
          ? "% views (24h)"
          : domain.id === "market"
            ? "% (24h)"
            : domain.id === "conflict" || domain.id === "politics"
              ? "tension index"
              : "",
    };
  });

  const series = seriesPack?.series || [];
  const trends = series.map(trendRow).filter((row) => row.n >= 4);
  const byId = Object.fromEntries(series.map((row) => [row.id, row]));
  const pairs = [];
  if (byId["bitcoin-usd"] && byId["ethereum-usd"]) {
    pairs.push({
      id: "btc-eth",
      title: "Bitcoin vs Ether",
      left: byId["bitcoin-usd"],
      right: byId["ethereum-usd"],
      fit: cointegratedSpread(byId["bitcoin-usd"].points, byId["ethereum-usd"].points),
    });
  }
  if (byId["bitcoin-usd"] && byId["usd-eur"]) {
    pairs.push({
      id: "btc-eur",
      title: "Bitcoin vs EUR/USD",
      left: byId["bitcoin-usd"],
      right: byId["usd-eur"],
      fit: cointegratedSpread(byId["bitcoin-usd"].points, byId["usd-eur"].points),
    });
  }
  return {
    now,
    readings,
    categories,
    trends,
    pairs,
    seriesNote: seriesPack?.generated_at || "",
    seriesError: seriesPack?.error || "",
  };
}

function fmt(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const digitsUsed = abs >= 100 ? 1 : abs >= 10 ? 2 : digits;
  return `${value > 0 ? "+" : ""}${value.toFixed(digitsUsed)}`;
}

function formatReadingValue(reading) {
  if (reading.signed) {
    if (reading.smallBase) {
      const capped = reading.value > 0 ? ">250% spike" : "<-250% drop";
      const deltaStr = reading.absDelta != null ? ` (${reading.absDelta >= 0 ? "+" : ""}${fmtCompact(reading.absDelta)} views)` : reading.views != null ? ` (${fmtCompact(reading.views)} views)` : "";
      return `${capped}${deltaStr}`;
    }
    const extra = reading.views != null ? ` · ${fmtCompact(reading.views)} views` : "";
    return `${fmt(reading.value)} ${reading.unit}${extra}`;
  }
  if (reading.due) {
    const epssStr = reading.value == null ? "EPSS —" : `EPSS ${(reading.value * 100).toFixed(1)}%`;
    const dueStr =
      reading.daysLeft == null
        ? `due ${reading.due}`
        : reading.daysLeft < 0
          ? `due ${reading.due} (overdue ${Math.abs(reading.daysLeft)}d)`
          : reading.daysLeft === 0
            ? `due today`
            : `due in ${reading.daysLeft}d (${reading.due})`;
    return `${epssStr} · ${dueStr}`;
  }
  if (reading.value != null) return `${reading.value} ${reading.unit}`;
  return reading.unit || "tracked";
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function sideWord(reading) {
  if (!reading.signed) return reading.hazard ? "alert" : "tracked";
  if (reading.value > 0) return "up";
  if (reading.value < 0) return "down";
  return "flat";
}

function buildWindowSummary(board) {
  const parts = [];
  const marketCat = board.categories.find((c) => c.id === "market");
  const topMarket = board.readings
    .filter((r) => r.domain === "market" && r.signed && !r.smallBase)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
  if (marketCat?.boot) {
    parts.push(`Markets median ${fmt(marketCat.boot.median)}%${topMarket ? ` (${topMarket.title} ${fmt(topMarket.value)}%)` : ""}`);
  }
  const conflictCat = board.categories.find((c) => c.id === "conflict");
  if (conflictCat?.boot) {
    parts.push(`Conflict index ${fmt(conflictCat.boot.median)}`);
  }
  const cyberReadings = board.readings.filter((r) => r.domain === "cyber" && r.hazard);
  if (cyberReadings.length) {
    const upcoming = cyberReadings.filter((r) => !r.overdue).length;
    const overdue = cyberReadings.filter((r) => r.overdue).length;
    parts.push(`${upcoming} active CVE${upcoming === 1 ? "" : "s"}${overdue ? ` (${overdue} overdue)` : ""}`);
  }
  const topQuake = board.readings
    .filter((r) => r.domain === "climate" && r.isQuake)
    .sort((a, b) => (b.value || 0) - (a.value || 0))[0];
  if (topQuake) {
    parts.push(`Top quake M${topQuake.value.toFixed(1)}`);
  }
  const topCulture = board.readings
    .filter((r) => r.domain === "culture" && r.signed && !r.smallBase)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
  if (topCulture) {
    parts.push(`Attention: ${topCulture.title} ${fmt(topCulture.value)}%`);
  }
  return parts.length ? parts.join(" · ") : "Live readings synced across active Observatory domains.";
}

function visibleReadings(board, state) {
  const role = ROLE_ORDER[state.boardRole] || ROLE_ORDER.general;
  return board.readings
    .filter((reading) => {
      if (state.boardDomain !== "all" && reading.domain !== state.boardDomain) return false;
      if (reading.domain === "cyber" && reading.overdue && uiPrefs.hideOverdueCves) return false;
      if (state.boardSide === "gain") return reading.signed && reading.value > 0;
      if (state.boardSide === "loss") return (reading.signed && reading.value < 0) || reading.hazard;
      return true;
    })
    .sort((a, b) => {
      if (state.boardSide === "both" && a.hazard !== b.hazard) return a.hazard ? 1 : -1;
      if (a.domain === "cyber" && b.domain === "cyber" && a.overdue !== b.overdue) return a.overdue ? 1 : -1;
      if (a.hazard && b.hazard) return (b.rankKey || b.value || 0) - (a.rankKey || a.value || 0);
      if (a.smallBase !== b.smallBase) return a.smallBase ? 1 : -1;
      const magnitude = Math.abs(b.value || 0) - Math.abs(a.value || 0);
      if (magnitude) return magnitude;
      return role.indexOf(a.domain) - role.indexOf(b.domain);
    });
}

function barRow(category, onPick) {
  const boot = category.boot;
  if (!boot) {
    const statusText = category.hazards
      ? `${category.hazards} active alert${category.hazards === 1 ? "" : "s"}${category.overdueCount ? ` (${category.overdueCount} overdue)` : ""}`
      : category.trackedCount
        ? `${category.trackedCount} tracked items`
        : category.rawCount
          ? `${category.rawCount} feed signals (no numeric index)`
          : "Quiet — no active alerts";
    return el("button", {
      type: "button",
      class: "wb-cat wb-cat-quiet",
      onClick: () => onPick(category.id),
    }, [
      el("span", { class: "wb-cat-name" }, category.label),
      el("span", { class: "wb-quiet-pill" }, statusText),
    ]);
  }
  const unresolved = boot.unresolved;
  const word = unresolved ? "mixed direction" : boot.median > 0 ? "net positive" : boot.median < 0 ? "net negative" : "flat";
  const scale = Math.max(Math.abs(boot.lo), Math.abs(boot.hi), Math.abs(boot.median), 1e-6);
  const left = 50 + (boot.median / scale) * 46;
  const lo = 50 + (boot.lo / scale) * 46;
  const hi = 50 + (boot.hi / scale) * 46;
  return el("button", {
    type: "button",
    class: `wb-cat ${unresolved ? "is-unresolved" : boot.median > 0 ? "is-gain" : "is-loss"}`,
    onClick: () => onPick(category.id),
  }, [
    el("span", { class: "wb-cat-name" }, category.label),
    el("span", { class: "wb-track" }, [
      el("i", { class: "wb-zero" }),
      el("i", { class: "wb-whisker", style: `left:${Math.min(lo, hi)}%;width:${Math.abs(hi - lo)}%` }),
      el("i", { class: "wb-dot", style: `left:${left}%` }),
    ]),
    el("strong", {}, `${fmt(boot.median)} ${category.unit}`),
    el("em", {}, `${word} · 90% range ${fmt(boot.lo)} to ${fmt(boot.hi)} · n=${boot.n}`),
  ]);
}

export function renderWorldBoard(board, state, actions) {
  const wrap = el("div", { class: "world-board v2-world-board" });
  const roleOrder = ROLE_ORDER[state.boardRole] || ROLE_ORDER.general;
  const categories = [...board.categories].sort((a, b) => roleOrder.indexOf(a.id) - roleOrder.indexOf(b.id));
  const nowMs = Date.now();
  const rawStream = visibleReadings(board, state).map((r) => ({
    ...r,
    _rank: rankSignal(
      {
        title: r.title,
        source: r.source,
        sourceId: r.sourceId || "",
        timestamp: r.tsMs ? new Date(r.tsMs).toISOString() : (r.timestamp || null),
        kind: r.hazard ? "alert" : "reading",
        score: Math.min(1, Math.abs(r.signed || 0) / 10 + (r.overdue ? 0.8 : r.hazard ? 0.55 : 0.25)),
        url: r.url,
        metrics: { signed: r.signed },
      },
      nowMs,
    ),
  }));
  const rankTier = state.boardRankTier || "all";
  const rankSort = state.boardRankSort || "rank";
  const stream = rawStream.filter((r) => matchesTierFilter(r._rank.score, rankTier));
  if (rankSort === "rank") stream.sort((a, b) => b._rank.score - a._rank.score);
  else if (rankSort === "magnitude") stream.sort((a, b) => Math.abs(b.signed || 0) - Math.abs(a.signed || 0));
  const passed = board.pairs.filter((pair) => pair.fit.ok);
  const overdueTotal = board.readings.filter((r) => r.domain === "cyber" && r.overdue).length;
  const seriesList = state.boardSeries?.series || [];

  // Compact "What changed this window" summary bar
  wrap.append(
    el("div", { class: "wb-summary-banner", role: "status", "aria-label": "What changed this window" }, [
      el("span", { class: "wb-summary-label" }, "What changed this window"),
      el("span", { class: "wb-summary-text" }, buildWindowSummary(board)),
    ]),
  );

  // Grouped filter toolbar (Direction | Role | Reset domain)
  const dirGroup = el("div", { class: "wb-ctrl-group", role: "group", "aria-label": "Direction filter" });
  for (const [id, label] of [["both", "All signals"], ["gain", "Positive"], ["loss", "Alerts & down"]]) {
    dirGroup.append(el("button", {
      type: "button",
      class: state.boardSide === id ? "chip on" : "chip",
      onClick: () => actions.setSide(id),
    }, label));
  }
  const roleGroup = el("div", { class: "wb-ctrl-group", role: "group", "aria-label": "Desk lens" });
  for (const [id, label] of [["general", "General"], ["security", "Security"], ["markets", "Markets"], ["policy", "Policy"]]) {
    roleGroup.append(el("button", {
      type: "button",
      class: state.boardRole === id ? "chip on" : "chip",
      onClick: () => actions.setRole(id),
    }, label));
  }
  const controls = el("div", { class: "wb-controls wb-controls-bar" }, [
    dirGroup,
    roleGroup,
    state.boardDomain !== "all"
      ? el("button", {
          type: "button",
          class: "chip on",
          onClick: () => actions.setDomain("all"),
        }, `Domain: ${state.boardDomain} ✕`)
      : el("button", {
          type: "button",
          class: "chip on",
          onClick: () => actions.setDomain("all"),
        }, "All domains"),
  ]);
  wrap.append(
    controls,
    renderRankingBar({
      count: stream.length,
      total: rawStream.length,
      tier: rankTier,
      onTier: (t) => actions.setRankTier?.(t),
      sort: rankSort,
      sortOptions: [
        ["rank", "Sort: Signal Rank (0–100)"],
        ["magnitude", "Sort: Largest Move"],
        ["domain", "Sort: Default Order"],
      ],
      onSort: (s) => actions.setRankSort?.(s),
    }),
  );

  // 2-column Domain Pulse matrix
  const pulseGrid = el("div", { class: "wb-pulse-grid" });
  for (const category of categories) pulseGrid.append(barRow(category, actions.setDomain));
  wrap.append(
    el("section", { class: "wb-panel wb-pulse-panel" }, [
      el("div", { class: "wb-panel-head" }, [
        el("h3", {}, "Domain pulse"),
        el("span", { class: "wb-panel-meta" }, "Click any domain to filter readings below"),
      ]),
      pulseGrid,
    ]),
  );

  // Deduplicated readings stream (click any row to open Slide-Over Inspector Drawer)
  const streamPanel = el("section", { class: "wb-panel wb-stream-panel" }, [
    el("div", { class: "wb-panel-head" }, [
      el("h3", {}, state.boardSide === "gain" ? "Positive movers" : state.boardSide === "loss" ? "Negative movers & hazards" : "Live readings by domain"),
      el("span", { class: "wb-panel-meta" }, `${stream.length} readings · click any row to inspect`),
    ]),
  ]);
  if (!stream.length) streamPanel.append(el("p", { class: "muted" }, "No readings match this filter."));

  for (const domainId of roleOrder) {
    const group = stream.filter((reading) => reading.domain === domainId).slice(0, state.boardDomain === domainId ? 24 : 6);
    if (!group.length) continue;
    const domain = DOMAINS.find((item) => item.id === domainId);
    const groupHead = el("div", { class: "wb-group-bar" }, [
      el("h4", { class: "wb-group" }, domain?.label || domainId),
      domainId === "cyber" && overdueTotal > 0
        ? el("button", {
            type: "button",
            class: `wb-inline-toggle ${uiPrefs.hideOverdueCves ? "on" : ""}`,
            onClick: () => {
              uiPrefs.hideOverdueCves = !uiPrefs.hideOverdueCves;
              actions.setSide(state.boardSide);
            },
          }, uiPrefs.hideOverdueCves ? `Show ${overdueTotal} overdue` : `Hide ${overdueTotal} overdue`)
        : null,
    ]);
    streamPanel.append(groupHead);

    for (const reading of group) {
      const word = sideWord(reading);
      const value = formatReadingValue(reading);
      const badges = [];
      if (reading.overdue) {
        badges.push(el("span", { class: "wb-badge wb-badge-overdue" }, `Overdue ${Math.abs(reading.daysLeft)}d`));
      } else if (reading.due && reading.daysLeft != null && reading.daysLeft <= 7) {
        badges.push(el("span", { class: "wb-badge wb-badge-due" }, reading.daysLeft === 0 ? "Due today" : `Due ${reading.daysLeft}d`));
      }
      if (reading.smallBase) {
        badges.push(el("span", { class: "wb-badge wb-badge-smallbase" }, "Small base"));
      }
      const rowClass = `wb-row ${word === "up" ? "is-gain" : word === "down" || reading.hazard ? "is-loss" : "is-unresolved"}${reading.overdue ? " is-overdue" : ""}`;
      streamPanel.append(el("div", { class: rowClass }, [
        el(
          "button",
          {
            type: "button",
            class: "wb-pick",
            onClick: () => (actions.inspect ? actions.inspect(reading, domain?.label || domainId) : actions.pick(reading.id)),
          },
          [renderRankBadge(reading._rank), renderBadgeStrip(buildIntelligenceProfile(reading, state.cohortCtx), { maxPrimary: 1, maxSecondary: 1, onBadgeClick: actions.onBadgeFilter }), ...badges, reading.title],
        ),
        el("a", { href: reading.url, target: "_blank", rel: "noreferrer", "aria-label": `Open ${reading.title} source` }, "↗"),
        el("span", { class: "wb-row-val" }, `${word} · ${value}`),
        el("em", {}, reading.rankLabel || reading.source),
      ]));
    }
  }
  wrap.append(streamPanel);

  // Multi-day trend check WITH inline SVG sparklines
  const trendPanel = el("section", { class: "wb-panel wb-trends-panel" }, [
    el("div", { class: "wb-panel-head" }, [
      el("h3", {}, "Multi-day trends"),
      el("span", { class: "wb-panel-meta", title: "Daily slope uses Theil–Sen. Trend significance uses Mann–Kendall." }, "Typical daily change · whether the direction holds · 30–120d history"),
    ]),
  ]);
  const tableWrap = el("div", { class: "v2-table-scroll" });
  const table = el("table", { class: "ledger" }, [
    el("thead", {}, el("tr", {}, [
      el("th", {}, "Series"),
      el("th", {}, "Trend"),
      el("th", { class: "num" }, "Daily slope"),
      el("th", { class: "num" }, "p-val"),
      el("th", {}, "Momentum"),
      el("th", { class: "num" }, "Days"),
    ])),
  ]);
  const body = el("tbody");
  for (const row of board.trends) {
    const matched = seriesList.find((s) => s.id === row.id || s.title === row.title);
    const spark = matched?.points?.length >= 2
      ? renderSparklineSvg(matched.points.slice(-45), {
          width: 96,
          height: 24,
          tone: row.slope > 0 ? "good" : row.slope < 0 ? "danger" : "accent",
          label: `${row.title} multi-day trend`,
          showDot: true,
        })
      : el("span", { class: "muted" }, "—");

    body.append(el("tr", { class: row.established ? "" : "is-dim" }, [
      el("td", {}, [el("a", { href: row.url, target: "_blank", rel: "noreferrer" }, row.title), el("small", {}, ` through ${row.end}`)]),
      el("td", { class: "v2-spark-cell" }, spark),
      el("td", { class: "num" }, row.slope == null ? "—" : `${fmt(row.slope, 3)} ${row.unit}/d`),
      el("td", { class: "num" }, row.mk.p == null ? "n/a" : row.mk.p.toFixed(3)),
      el("td", {}, row.accel.label),
      el("td", { class: "num" }, `${row.n} (${row.mk.nStar == null ? "—" : row.mk.nStar.toFixed(1)})`),
    ]));
  }
  table.append(body);
  tableWrap.append(table);
  trendPanel.append(tableWrap);
  wrap.append(trendPanel);

  // Progressive disclosure: Quantitative Diagnostics & Domain Guide (collapsed by default)
  const diagBody = el("div", { class: "wb-diag-body" });

  const skewPanel = el("section", { class: "wb-subpanel" }, [
    el("h4", {}, "Tail asymmetry"),
    el("p", { class: "muted" }, "Upside vs. downside skew of daily changes (90% bootstrap CI)."),
  ]);
  for (const row of board.trends) {
    const skew = row.skew;
    if (!skew) continue;
    const glyph = !skew.ranked ? "short history" : skew.lo > 0 ? "▲ upside tail" : skew.hi < 0 ? "▼ downside tail" : "balanced / mixed";
    skewPanel.append(el("p", { class: skew.ranked ? "wb-skew" : "wb-skew is-dim" }, [
      el("a", { href: row.url, target: "_blank", rel: "noreferrer" }, row.title),
      ` · ${glyph} · skew ${fmt(skew.skew)} · 90% CI ${fmt(skew.lo)} to ${fmt(skew.hi)} · n=${skew.n}`,
    ]));
  }
  diagBody.append(skewPanel);

  const divPanel = el("section", { class: "wb-subpanel" }, [
    el("h4", {}, `Pair spread check (${passed.length} mean-reverting)`),
    el("p", { class: "muted", title: "Half-life is shown only when the spread passes a drift check (ADF) and a steadiness check (KPSS)." }, "A bounce-back time is shown only when the pair’s gap has been steady enough to trust."),
  ]);
  for (const pair of board.pairs) {
    const fit = pair.fit;
    divPanel.append(el("article", { class: "wb-div" }, [
      el("h5", {}, pair.title),
      el("p", {}, fit.reason || "No fit."),
      el("p", { title: "Drift check is the ADF t statistic (needs < −2.86). Steadiness check is the KPSS statistic (needs < 0.463)." }, `Overlap ${fit.days?.length || 0}d · gap z ${fit.z == null ? "—" : fit.z.toFixed(2)}σ · drift check ${fit.adf?.t == null ? "—" : fit.adf.t.toFixed(2)} · steadiness check ${fit.kpss?.stat == null ? "—" : fit.kpss.stat.toFixed(3)}`),
      fit.ok
        ? el("p", {}, `Half-life ${fit.ou.halfLife.toFixed(1)}d · target z=0 · stop ${fit.stop.toFixed(2)}.`)
        : el("p", { class: "muted" }, "Half-life withheld (not statistically mean-reverting)."),
    ]));
  }
  diagBody.append(divPanel);

  const domainGrid = el("div", { class: "wb-domain-grid" });
  for (const category of categories) {
    domainGrid.append(el("article", { class: "wb-domain" }, [
      el("h5", {}, [category.label, el("span", {}, category.gate)]),
      el("p", {}, [el("b", {}, "Cost: "), category.cost]),
      el("p", {}, [el("b", {}, "Measure: "), category.measure]),
      el("p", {}, [el("b", {}, "Action: "), category.action]),
    ]));
  }
  diagBody.append(el("section", { class: "wb-subpanel" }, [el("h4", {}, "Domain methodology & glossary"), domainGrid]));

  diagBody.append(el("section", { class: "wb-subpanel wb-glossary" }, [
    el("h4", {}, "Glossary"),
    el("p", {}, "Mixed direction: the 90% confidence range crosses zero, so the overall direction is not settled."),
    el("p", { title: "Technical name: Theil–Sen." }, "Daily slope: typical day-to-day change, resistant to a single wild day."),
    el("p", { title: "Technical name: Mann–Kendall." }, "Trend p-val: how surprising a consistent direction would be if the series were just noise, adjusted for day-to-day overlap."),
    el("p", { title: "Shown only after a drift check and a steadiness check." }, "Half-life: expected days for a pair gap to close halfway."),
    el("p", {}, "Small base: percentage change computed from a very small prior-day baseline; shown with absolute delta and excluded from domain medians."),
  ]));

  wrap.append(
    el("details", { class: "wb-panel wb-diagnostics" }, [
      el("summary", {}, [
        el("span", {}, "Quantitative diagnostics, tail asymmetry, pair spreads & domain guide"),
        el("small", {}, `${passed.length} mean-reverting · ${categories.length} domains`),
      ]),
      diagBody,
    ]),
  );

  if (board.seriesError) wrap.append(el("p", { class: "muted" }, board.seriesError));
  if (state.boardSeriesLoading) wrap.append(el("p", { class: "muted" }, "Refreshing daily series…"));
  return wrap;
}
function dropOpenDay(series) {
  if (series.kind !== "price") return series;
  const today = new Date().toISOString().slice(0, 10);
  return { ...series, points: (series.points || []).filter((point) => point.t < today) };
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
  return response.json();
}

async function liveCoin(id, title) {
  const json = await fetchJson(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=120&interval=daily`);
  const points = [];
  for (const [ms, price] of json.prices || []) {
    const t = new Date(ms).toISOString().slice(0, 10);
    const v = Number(price);
    if (!(v > 0)) continue;
    if (points.length && points[points.length - 1].t === t) points[points.length - 1] = { t, v };
    else points.push({ t, v });
  }
  return dropOpenDay({
    id: `${id}-usd`,
    title,
    url: `https://www.coingecko.com/en/coins/${id}`,
    domain: "market",
    unit: "USD",
    kind: "price",
    points,
  });
}

async function liveFx() {
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 150 * 86400000).toISOString().slice(0, 10);
  const json = await fetchJson(`https://api.frankfurter.app/${start}..${end}?from=USD&to=EUR`);
  const points = Object.entries(json.rates || {})
    .map(([t, rates]) => ({ t, v: Number(rates.EUR) }))
    .filter((point) => point.v > 0)
    .sort((a, b) => a.t.localeCompare(b.t));
  return {
    id: "usd-eur",
    title: "EUR per USD",
    url: "https://www.frankfurter.app/",
    domain: "market",
    unit: "EUR",
    kind: "fx",
    points,
  };
}

async function liveWiki(signal) {
  const match = String(signal.url || "").match(/^https:\/\/([a-z-]+)\.wikipedia\.org\/wiki\/(.+)$/i);
  if (!match) return null;
  const project = `${match[1]}.wikipedia`;
  const article = match[2];
  const end = new Date(Date.now() - 86400000).toISOString().slice(0, 10).replace(/-/g, "");
  const start = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10).replace(/-/g, "");
  const json = await fetchJson(
    `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${project}/all-access/user/${article}/daily/${start}/${end}`,
  );
  return {
    id: `wiki:${project}:${article}`,
    title: signal.title,
    url: signal.url,
    domain: "culture",
    unit: "views",
    kind: "views",
    points: (json.items || []).map((item) => ({
      t: `${item.timestamp.slice(0, 4)}-${item.timestamp.slice(4, 6)}-${item.timestamp.slice(6, 8)}`,
      v: Number(item.views),
    })),
  };
}

export async function loadBoardSeries(signals) {
  let snapshot = { series: [], generated_at: "" };
  try {
    const response = await fetch("./data/board-series.json");
    if (response.ok) snapshot = await response.json();
  } catch {
    snapshot = { series: [], generated_at: "", error: "Series snapshot missing." };
  }
  const series = (snapshot.series || []).map(dropOpenDay);
  const byId = new Map(series.map((row) => [row.id, row]));
  const errors = [];
  try {
    byId.set("bitcoin-usd", await liveCoin("bitcoin", "Bitcoin"));
  } catch (error) {
    errors.push(`Bitcoin series stayed on the snapshot: ${error.message}`);
  }
  try {
    byId.set("ethereum-usd", await liveCoin("ethereum", "Ether"));
  } catch (error) {
    errors.push(`Ether series stayed on the snapshot: ${error.message}`);
  }
  try {
    byId.set("usd-eur", await liveFx());
  } catch (error) {
    errors.push(`Euro series stayed on the snapshot: ${error.message}`);
  }
  const wiki = signals
    .filter((signal) => signal.sourceId === "wiki_trend_en" && httpUrl(signal.url))
    .sort((a, b) => Number(b.metrics?.views || 0) - Number(a.metrics?.views || 0))
    .slice(0, 8);
  for (const signal of wiki) {
    try {
      const row = await liveWiki(signal);
      if (row?.points?.length) byId.set(row.id, row);
    } catch {
      errors.push(`Wikipedia series for ${signal.title} stayed on the snapshot.`);
    }
  }
  return {
    generated_at: new Date().toISOString(),
    series: [...byId.values()],
    error: errors.join(" "),
  };
}
