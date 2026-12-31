// Mushroom v3 — Agent Hub & Programmatic window.MushroomAgent API
// Pure ES module, zero dependencies. Works in browsers and Node.js (for automated tests).

import { getWasmStatus } from "./mushroom-wasm.js";
import { classifyContentDesk, CONTENT_DESKS, rankCrypto, rankSignal } from "./ranking.js";
import { buildIntelligenceProfile } from "./intelligence-badges.js";
import { sanitizeSignalUrl } from "./signal-hygiene.js";
import { isLiveOutcome, matchMarketsForSignal } from "./prediction-markets.js";

export const BASE_URL = "https://newsmash.org/";

export const AGENT_ENDPOINTS = Object.freeze([
  {
    id: "llms_txt",
    label: "llms.txt Discovery File",
    path: "llms.txt",
    href: "./llms.txt",
    url: BASE_URL + "llms.txt",
    format: "text/markdown",
    sizeLabel: "~5 KB",
    description: "Standard AI-agent discovery file listing endpoints, WASM ABI, and window.MushroomAgent.",
  },
  {
    id: "agent_manifest",
    label: "Agent Manifest",
    path: "data/agent-manifest.json",
    href: "./data/agent-manifest.json",
    url: BASE_URL + "data/agent-manifest.json",
    format: "application/json",
    sizeLabel: "~8 KB",
    description: "Versioned machine-readable catalog of endpoints, WASM exports, browser API, and capabilities.",
  },
  {
    id: "discovery_sources",
    label: "Opportunity, trend and forex feeds",
    path: "data/discovery/index.json",
    href: "./data/discovery/index.json",
    url: BASE_URL + "data/discovery/index.json",
    format: "application/json",
    sizeLabel: "~104 KB",
    description: "Upstream URLs, providers, collection times and status. Resolve paths relative to this index.",
  },
  {
    id: "seed_snapshot",
    label: "Full Seed Signals",
    path: "data/seed-snapshot.json",
    href: "./data/seed-snapshot.json",
    url: BASE_URL + "data/seed-snapshot.json",
    format: "application/json",
    sizeLabel: "~850 KB gz",
    description: "~5,000 multi-source signals across 6 domain desks plus per-source feed health.",
  },
  {
    id: "global_sources",
    label: "Regional News and Observations",
    path: "data/global-sources-snapshot.json",
    href: "./data/global-sources-snapshot.json",
    url: BASE_URL + "data/global-sources-snapshot.json",
    format: "application/json",
    sizeLabel: "~26 KB gz",
    description: "Public affairs, regional headlines, economic indicators, trade, historical prices and weather. Check each source’s observation date and last successful fetch.",
  },
  {
    id: "prediction_markets",
    label: "Prediction Markets (Poly + Kalshi)",
    path: "data/prediction-markets.json",
    href: "./data/prediction-markets.json",
    url: BASE_URL + "data/prediction-markets.json",
    format: "application/json",
    sizeLabel: "~94 KB gz",
    description: "Dated Polymarket and Kalshi snapshot. Check generated_at and individual quote timestamps before use.",
  },
  {
    id: "crypto_top100",
    label: "Measured Top 100 Crypto",
    path: "data/crypto-top100.json",
    href: "./data/crypto-top100.json",
    url: BASE_URL + "data/crypto-top100.json",
    format: "application/json",
    sizeLabel: "~7 KB gz",
    description: "Top 100 crypto assets with market cap, 24h/7d changes, volume, and 7d sparklines.",
  },
  {
    id: "publisher_families",
    label: "Publisher Families Registry",
    path: "data/publisher-families.json",
    href: "./data/publisher-families.json",
    url: BASE_URL + "data/publisher-families.json",
    format: "application/json",
    sizeLabel: "~1.2 KB gz",
    description: "Canonical publisher-family mapping for cross-source deduplication and authority scoring.",
  },
  {
    id: "radio_stations",
    label: "Global Radio Map Stations",
    path: "data/radio-stations.json",
    href: "./data/radio-stations.json",
    url: BASE_URL + "data/radio-stations.json",
    format: "application/json",
    sizeLabel: "~22 KB gz",
    description: "210 verified worldwide live radio streams across 19 genres with coordinates.",
  },
  {
    id: "wasm_core",
    label: "Rust -> WebAssembly Core",
    path: "assets/wasm/mushroom_core.wasm",
    href: "./assets/wasm/mushroom_core.wasm",
    url: BASE_URL + "assets/wasm/mushroom_core.wasm",
    format: "application/wasm",
    sizeLabel: "~87 KB gz",
    description: "Portable wasm32-unknown-unknown binary for deterministic classification, ranking, and dedup.",
  },
  {
    id: "digest",
    label: "Seed Digest JSON",
    path: "data/digest.json",
    href: "./data/digest.json",
    url: BASE_URL + "data/digest.json",
    format: "application/json",
    sizeLabel: "~43 KB gz",
    description: "Executive headline, agent briefing, movers, alerts, opportunities, and stats.",
  },
  {
    id: "current_window",
    label: "Current 15-Minute World Slice",
    path: "data/windows/current.json",
    href: "./data/windows/current.json",
    url: BASE_URL + "data/windows/current.json",
    format: "application/json",
    sizeLabel: "~6.4 KB gz",
    description: "Compact frozen 15-minute world slice with GDELT pulse and agent instruction.",
  },
]);

export function estimateTokens(text) {
  return Math.ceil(String(text || "").length / 4);
}

function clampLimit(val, fallback = 25, max = 500) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(1, Math.floor(n)));
}

function tierMatches(signalTier, filterTier) {
  const f = String(filterTier || "all").toUpperCase();
  if (!f || f === "ALL") return true;
  const t = String(signalTier || "C").toUpperCase();
  if (f === "S") return t === "S";
  if (f === "A+") return t === "S" || t === "A";
  if (f === "B+") return t === "S" || t === "A" || t === "B";
  return t === f;
}

function summarizeVenueMatch(entry) {
  if (!entry || !entry.market) return null;
  const m = entry.market;
  return {
    venue: entry.venue || m.venue,
    id: m.id,
    ticker: m.ticker || null,
    question: m.question,
    yesProb: m.yesProb,
    noProb: m.noProb,
    change24h: m.change24h ?? null,
    volume24h: m.volume24h ?? null,
    liquidity: m.liquidity ?? null,
    closeTime: m.closeTime || null,
    status: m.status, quoteType: m.quoteType, quoteAsOf: m.quoteAsOf,
    quoteSource: m.quoteSource, linkScope: m.linkScope,
    category: m.category || null,
    url: m.url || null,
    correlationScore: entry.correlationScore,
    strength: entry.strength || null,
    alignment: entry.alignment || null,
    direction: entry.direction || null,
    rationale: entry.rationale || null,
    matchedTerms: Array.isArray(entry.matchedTerms) ? entry.matchedTerms : [],
  };
}

export function summarizeMarketMatch(match) {
  if (!match) return null;
  const polymarket = summarizeVenueMatch(match.polymarket);
  const kalshi = summarizeVenueMatch(match.kalshi);
  if (!polymarket && !kalshi) return null;
  const cv = match.crossVenue || null;
  return {
    venuesMatched: Array.isArray(match.venuesMatched)
      ? match.venuesMatched
      : [polymarket ? "polymarket" : null, kalshi ? "kalshi" : null].filter(Boolean),
    topScore: match.topScore ?? Math.max(polymarket?.correlationScore || 0, kalshi?.correlationScore || 0),
    polymarket,
    kalshi,
    crossVenue: cv
      ? {
          comparable: Boolean(cv.comparable),
          spread: cv.spread ?? null,
          spreadPct: cv.spreadPct ?? null,
          higherVenue: cv.higherVenue || null,
          summary: cv.summary || null,
        }
      : null,
  };
}

function isDivergentMatch(pmSummary) {
  if (!pmSummary) return false;
  const pAlign = String(pmSummary.polymarket?.alignment || "").toLowerCase();
  const kAlign = String(pmSummary.kalshi?.alignment || "").toLowerCase();
  if (pAlign === "divergent" || kAlign === "divergent") return true;
  if (pmSummary.crossVenue?.comparable && Math.abs(Number(pmSummary.crossVenue.spread || 0)) >= 0.05) {
    return true;
  }
  return false;
}

function resolveSignalMarketMatch(signal, runtimeState) {
  if (!signal || !runtimeState?.marketIndex) return null;
  if (typeof runtimeState.getSignalMarketMatch === "function") {
    return runtimeState.getSignalMarketMatch(signal);
  }
  const cache = runtimeState.marketMatches;
  const key = signal.id || signal.url || signal.title;
  if (cache && key && cache.has(key)) {
    const cached = cache.get(key);
    if (!cached || cached.matches.every(({ market }) => isLiveOutcome(market))) return cached;
  }
  const m = matchMarketsForSignal(signal, runtimeState.marketIndex);
  if (cache && key) cache.set(key, m);
  return m;
}

export function enrichSignalForAgent(signal, runtimeState = {}) {
  const rank = rankSignal(signal);
  const desk = classifyContentDesk(signal);
  const sanitizedUrl = sanitizeSignalUrl(signal.url);
  let badges = [];
  try {
    const prof = buildIntelligenceProfile(signal, runtimeState.cohortCtx || null);
    if (prof && Array.isArray(prof.badges)) {
      badges = prof.badges.map((b) => ({
        family: b.family || b.id || "signal",
        label: b.label || b.text || "",
        color: b.color || b.tone || "grey",
        detail: b.tooltip || b.detail || null,
      }));
    }
  } catch {
    badges = [];
  }
  const rawMatch = resolveSignalMarketMatch(signal, runtimeState);
  const predictionMarkets = summarizeMarketMatch(rawMatch);

  return {
    id: signal.id || null,
    title: signal.title || "",
    summary: signal.summary || "",
    sourceId: signal.sourceId || null,
    source: signal.source || signal.sourceId || null,
    category: signal.category || signal.categoryId || null,
    desk,
    timestamp: signal.timestamp || signal.publishedAt || null,
    sanitizedUrl,
    score: rank.score,
    tier: rank.tier,
    breakdown: rank.breakdown || null,
    badges,
    predictionMarkets,
  };
}

export function querySignalsFromState(runtimeState = {}, opts = {}) {
  const signals = Array.isArray(runtimeState.signals) ? runtimeState.signals : [];
  const deskFilter = String(opts.desk || "all").toLowerCase();
  const tierFilter = String(opts.tier || "all");
  const minScore = Number.isFinite(Number(opts.minScore)) ? Number(opts.minScore) : 0;
  const marketBackedOnly = Boolean(opts.marketBackedOnly);
  const dualVenueOnly = Boolean(opts.dualVenueOnly);
  const divergentOnly = Boolean(opts.divergentOnly);
  const queryStr = String(opts.query || "").trim().toLowerCase();
  const limit = clampLimit(opts.limit, 25, 500);

  const candidates = [];
  for (const sig of signals) {
    if (!sig) continue;
    const desk = classifyContentDesk(sig);
    if (deskFilter !== "all" && desk !== deskFilter) continue;

    const r = rankSignal(sig);
    if (r.score < minScore) continue;
    if (!tierMatches(r.tier, tierFilter)) continue;

    let rawMatch = null;
    if (marketBackedOnly || dualVenueOnly || divergentOnly || queryStr) {
      rawMatch = resolveSignalMarketMatch(sig, runtimeState);
    }

    if (marketBackedOnly || dualVenueOnly || divergentOnly) {
      const pm = summarizeMarketMatch(rawMatch);
      if (!pm) continue;
      if (dualVenueOnly && !(pm.polymarket && pm.kalshi)) continue;
      if (divergentOnly && !isDivergentMatch(pm)) continue;
    }

    if (queryStr) {
      const pmQ = [
        rawMatch?.polymarket?.market?.question || "",
        rawMatch?.kalshi?.market?.question || "",
        ...(rawMatch?.polymarket?.matchedTerms || []),
        ...(rawMatch?.kalshi?.matchedTerms || []),
      ].join(" ");
      const hay = [
        sig.title || "",
        sig.summary || "",
        sig.source || "",
        sig.sourceId || "",
        sig.category || "",
        pmQ,
      ].join(" ").toLowerCase();
      if (!hay.includes(queryStr)) continue;
    }

    candidates.push({ sig, score: r.score, id: String(sig.id || "") });
  }

  // Deterministic (score desc, id asc) ordering
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return candidates.slice(0, limit).map(({ sig }) => enrichSignalForAgent(sig, runtimeState));
}

export function getMarketsFromIndex(marketIndex, opts = {}) {
  if (!marketIndex || !Array.isArray(marketIndex.markets)) return [];
  const venueFilter = String(opts.venue || "all").toLowerCase();
  const categoryFilter = String(opts.category || "all").toLowerCase();
  const queryStr = String(opts.query || "").trim().toLowerCase();
  const limit = clampLimit(opts.limit, 25, 500);

  const out = [];
  for (const entry of marketIndex.markets) {
    const m = entry?.market || entry;
    if (!isLiveOutcome(m)) continue;
    if (venueFilter !== "all" && String(m.venue || "").toLowerCase() !== venueFilter) continue;
    if (categoryFilter !== "all" && String(m.category || "").toLowerCase() !== categoryFilter) continue;
    if (queryStr) {
      const hay = [
        m.question || "",
        m.eventTitle || "",
        m.category || "",
        (m.tags || []).join(" "),
        (m.entities || []).join(" "),
      ].join(" ").toLowerCase();
      if (!hay.includes(queryStr)) continue;
    }
    out.push({
      venue: m.venue,
      id: m.id,
      ticker: m.ticker || null,
      question: m.question,
      eventTitle: m.eventTitle || null,
      yesProb: m.yesProb,
      noProb: m.noProb,
      change24h: m.change24h ?? null,
      volume24h: m.volume24h ?? null,
      liquidity: m.liquidity ?? null,
      closeTime: m.closeTime || null,
      status: m.status, quoteType: m.quoteType, quoteAsOf: m.quoteAsOf,
      quoteSource: m.quoteSource, linkScope: m.linkScope,
      category: m.category || null,
      url: m.url || null,
    });
  }

  out.sort((a, b) => (Number(b.volume24h || 0) - Number(a.volume24h || 0)) || String(a.id).localeCompare(String(b.id)));
  return out.slice(0, limit);
}

export function matchMarketsInput(signalOrHeadline, marketIndex, opts = {}) {
  if (!marketIndex || !signalOrHeadline) return null;
  const sig =
    typeof signalOrHeadline === "string"
      ? { id: "ad-hoc-query", title: signalOrHeadline.trim(), summary: "" }
      : signalOrHeadline;
  if (!sig.title && !sig.summary) return null;
  const raw = matchMarketsForSignal(sig, marketIndex, opts);
  return summarizeMarketMatch(raw);
}

export function getCryptoFromData(cryptoTop100, opts = {}) {
  const coins = Array.isArray(cryptoTop100?.coins)
    ? cryptoTop100.coins
    : Array.isArray(cryptoTop100)
      ? cryptoTop100
      : [];
  const tierFilter = String(opts.tier || "all");
  const queryStr = String(opts.query || "").trim().toLowerCase();
  const sortBy = String(opts.sort || "mcap").toLowerCase();
  const limit = clampLimit(opts.limit, 25, 100);

  let rows = coins.map((c) => {
    const r = rankCrypto(c);
    return {
      rank: c.rank ?? null,
      id: c.id,
      symbol: c.symbol,
      name: c.name,
      price_usd: c.price_usd ?? null,
      market_cap: c.market_cap ?? null,
      volume_24h: c.volume_24h ?? null,
      change_24h: c.change_24h ?? null,
      change_7d: c.change_7d ?? null,
      url: c.url || null,
      score: r?.score ?? null,
      tier: r?.tier ?? null,
    };
  });

  if (tierFilter.toLowerCase() !== "all") {
    rows = rows.filter((c) => tierMatches(c.tier, tierFilter));
  }
  if (queryStr) {
    rows = rows.filter((c) => [c.symbol || "", c.name || "", c.id || ""].join(" ").toLowerCase().includes(queryStr));
  }

  if (sortBy === "change_24h") {
    rows.sort((a, b) => Number(b.change_24h ?? -Infinity) - Number(a.change_24h ?? -Infinity));
  } else if (sortBy === "volume_24h") {
    rows.sort((a, b) => Number(b.volume_24h ?? 0) - Number(a.volume_24h ?? 0));
  } else if (sortBy === "rank" || sortBy === "score") {
    rows.sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0));
  } else {
    rows.sort((a, b) => Number(b.market_cap ?? 0) - Number(a.market_cap ?? 0));
  }

  return rows.slice(0, limit);
}

export function getRadioFromData(radioData, opts = {}) {
  const stations = Array.isArray(radioData?.stations)
    ? radioData.stations
    : Array.isArray(radioData)
      ? radioData
      : [];
  const genreFilter = String(opts.genre || "all").toLowerCase();
  const countryFilter = String(opts.country || "all").toLowerCase();
  const queryStr = String(opts.query || "").trim().toLowerCase();
  const limit = clampLimit(opts.limit, 25, 250);

  const out = [];
  for (const st of stations) {
    if (!st) continue;
    if (genreFilter !== "all" && String(st.genre || "").toLowerCase() !== genreFilter) continue;
    if (
      countryFilter !== "all" &&
      String(st.country || "").toLowerCase() !== countryFilter &&
      String(st.cc || "").toLowerCase() !== countryFilter
    ) continue;
    if (queryStr) {
      const hay = [st.name || "", st.country || "", st.city || "", st.genre || "", (st.tags || []).join(" ")].join(" ").toLowerCase();
      if (!hay.includes(queryStr)) continue;
    }
    out.push({
      id: st.id,
      name: st.name,
      country: st.country,
      cc: st.cc || null,
      city: st.city || null,
      genre: st.genre || null,
      bitrate: st.bitrate ?? null,
      codec: st.codec || null,
      lat: st.lat ?? null,
      lon: st.lon ?? null,
      url: st.url || null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

function fmtPctProb(p) {
  if (typeof p !== "number" || !Number.isFinite(p)) return "—";
  return Math.round(p * 100) + "%";
}

function fmtDeltaPp(d) {
  if (typeof d !== "number" || !Number.isFinite(d)) return "";
  const pp = d * 100;
  return " (" + (pp >= 0 ? "+" : "") + pp.toFixed(1) + "pp 24h)";
}

function renderMarkdownBrief(signals, meta) {
  const lines = [
    "# Mushroom Intelligence Context Pack",
    "- **Generated**: " + meta.generatedAt,
    "- **Engine**: " + (meta.wasm.ready ? "Rust WASM (mushroom_core.wasm)" : "Pure JS Fallback"),
    "- **Signals Included**: " + signals.length + " (from " + meta.totalSignals + " live signals)",
    "- **Filters**: desk=" + meta.filters.desk + ", tier=" + meta.filters.tier + ", marketBacked=" + meta.filters.marketBackedOnly + ", dualVenue=" + meta.filters.dualVenueOnly + ", divergent=" + meta.filters.divergentOnly + (meta.filters.query ? ', query="' + meta.filters.query + '"' : ""),
    "",
  ];

  if (!signals.length) {
    lines.push("_No signals matched the active filters._");
    return lines.join("\n");
  }

  signals.forEach((s, idx) => {
    lines.push("## " + (idx + 1) + ". [" + s.tier + " · " + s.score + "] " + s.title);
    lines.push("- **Desk**: " + s.desk + " | **Source**: " + (s.source || s.sourceId || "unknown") + " | **Time**: " + (s.timestamp || "—"));
    if (s.sanitizedUrl) lines.push("- **URL**: " + s.sanitizedUrl);
    if (s.summary) lines.push("- **Summary**: " + s.summary.slice(0, 260));
    if (s.badges && s.badges.length) {
      const bText = s.badges.slice(0, 4).map((b) => b.label).filter(Boolean).join(" · ");
      if (bText) lines.push("- **Badges**: " + bText);
    }
    if (s.predictionMarkets) {
      const pm = s.predictionMarkets;
      if (pm.polymarket) {
        const p = pm.polymarket;
        lines.push('- **Polymarket**: "' + p.question + '" — **' + fmtPctProb(p.yesProb) + " YES**" + fmtDeltaPp(p.change24h) + " | Corr " + p.correlationScore + "/100 (" + (p.alignment || "Matched") + ")");
      }
      if (pm.kalshi) {
        const k = pm.kalshi;
        lines.push('- **Kalshi**: "' + k.question + '" — **' + fmtPctProb(k.yesProb) + " YES**" + fmtDeltaPp(k.change24h) + " | Corr " + k.correlationScore + "/100 (" + (k.alignment || "Matched") + ")");
      }
      if (pm.crossVenue?.comparable && pm.crossVenue.summary) {
        lines.push("- **Cross-Venue Spread**: " + pm.crossVenue.summary);
      }
    }
    lines.push("");
  });

  return lines.join("\n");
}

export function buildContextPackFromState(runtimeState = {}, opts = {}) {
  const formatRaw = String(opts.format || "json").toLowerCase();
  const format = formatRaw === "markdown" || formatRaw === "md" ? "markdown" : formatRaw === "jsonl" ? "jsonl" : "json";
  const filters = {
    desk: String(opts.desk || "all"),
    tier: String(opts.tier || "all"),
    minScore: Number.isFinite(Number(opts.minScore)) ? Number(opts.minScore) : 0,
    marketBackedOnly: Boolean(opts.marketBackedOnly),
    dualVenueOnly: Boolean(opts.dualVenueOnly),
    divergentOnly: Boolean(opts.divergentOnly),
    query: String(opts.query || "").trim(),
    limit: clampLimit(opts.limit, 25, 500),
  };

  const signals = querySignalsFromState(runtimeState, filters);
  const wasm = runtimeState.wasmStatus || getWasmStatus();
  const generatedAt = new Date().toISOString();
  const meta = {
    source: "Mushroom Global Intelligence Terminal",
    baseUrl: BASE_URL,
    manifestUrl: BASE_URL + "data/agent-manifest.json",
    generatedAt,
    wasm: { ready: Boolean(wasm?.ready), engine: wasm?.engine || "js-fallback", loadMs: wasm?.loadMs ?? null },
    totalSignals: Array.isArray(runtimeState.signals) ? runtimeState.signals.length : 0,
    returnedSignals: signals.length,
    filters,
  };

  let text = "";
  let filename = "mushroom-context-pack.json";
  let mimeType = "application/json";
  const payload = { meta, signals };

  if (format === "markdown") {
    text = renderMarkdownBrief(signals, meta);
    filename = "mushroom-brief.md";
    mimeType = "text/markdown";
  } else if (format === "jsonl") {
    text = signals.map((s) => JSON.stringify(s)).join("\n");
    filename = "mushroom-signals.jsonl";
    mimeType = "application/x-ndjson";
  } else {
    text = JSON.stringify(payload, null, 2);
  }

  return {
    format,
    count: signals.length,
    estimatedTokens: estimateTokens(text),
    generatedAt,
    filename,
    mimeType,
    text,
    payload,
  };
}

function computeMarketTelemetry(runtimeState) {
  const idx = runtimeState?.marketIndex;
  let polyCount = 0;
  let kalshiCount = 0;
  if (idx && Array.isArray(idx.markets)) {
    for (const entry of idx.markets) {
      if (!isLiveOutcome(entry?.market || entry)) continue;
      const v = (entry?.market || entry)?.venue;
      if (v === "polymarket") polyCount++;
      else if (v === "kalshi") kalshiCount++;
    }
  }
  let matchedSignals = 0;
  let dualVenueSignals = 0;
  if (idx && Array.isArray(runtimeState?.signals) && runtimeState.signals.length) {
    if (typeof runtimeState.getMarketTelemetry === "function") {
      const cached = runtimeState.getMarketTelemetry();
      if (cached) {
        matchedSignals = cached.matchedSignals;
        dualVenueSignals = cached.dualVenueSignals;
      }
    } else if (runtimeState.marketMatches && runtimeState.marketMatches.size > 0) {
      for (const m of runtimeState.marketMatches.values()) {
        if (!m) continue;
        matchedSignals++;
        if (m.polymarket && m.kalshi) dualVenueSignals++;
      }
    }
  }
  return {
    total: polyCount + kalshiCount,
    polymarket: polyCount,
    kalshi: kalshiCount,
    matchedSignals,
    dualVenueSignals,
    snapshotAt: idx?.snapshotAt || null,
    livePolymarketCors: Boolean(idx?.markets?.some(({market}) => market?.quoteSource === "Gamma" && isLiveOutcome(market))),
  };
}

export function createMushroomAgent(getRuntimeState) {
  const readState = () => (typeof getRuntimeState === "function" ? getRuntimeState() || {} : {});

  const api = {
    version: "3.0.0",
    status() {
      const st = readState();
      const ws = st.wasmStatus || getWasmStatus();
      const totalSignals = Array.isArray(st.signals) ? st.signals.length : 0;
      const cryptoCount = Array.isArray(st.cryptoTop100?.coins) ? st.cryptoTop100.coins.length : 0;
      const radioCount = Array.isArray(st.radioStations) ? st.radioStations.length : Number(st.radioCount || 210);
      const markets = computeMarketTelemetry(st);
      return {
        wasm: {
          ready: Boolean(ws?.ready),
          engine: ws?.engine || "js-fallback",
          loadMs: ws?.loadMs ?? null,
          binaryUrl: BASE_URL + "assets/wasm/mushroom_core.wasm",
        },
        signals: {
          total: totalSignals,
          deduped: totalSignals,
          seedGeneratedAt: st.seedGeneratedAt || null,
        },
        markets,
        crypto: { count: cryptoCount },
        radio: { count: radioCount },
        refresh: {
          sweepIntervalMs: Number(st.refresh?.sweepIntervalMs) || 60000,
          tierCounts: st.refresh?.tierCounts || { fast: 0, medium: 0, standard: 0, slow: 0 },
          liveSources: Number(st.refresh?.liveSources) || 0,
          snapshotSources: Number(st.refresh?.snapshotSources) || 0,
          backedOffCount: Number(st.refresh?.backedOffCount) || 0,
          lastSweepAt: st.refresh?.lastSweepAt || null,
          nextSweepAt: st.refresh?.nextSweepAt || null,
        },
        manifestUrl: BASE_URL + "data/agent-manifest.json",
        llmsTxtUrl: BASE_URL + "llms.txt",
        generatedAt: new Date().toISOString(),
      };
    },
    querySignals(opts = {}) {
      return querySignalsFromState(readState(), opts);
    },
    getMarkets(opts = {}) {
      return getMarketsFromIndex(readState().marketIndex, opts);
    },
    matchMarkets(signalOrHeadline, opts = {}) {
      return matchMarketsInput(signalOrHeadline, readState().marketIndex, opts);
    },
    getCrypto(opts = {}) {
      return getCryptoFromData(readState().cryptoTop100, opts);
    },
    getRadio(opts = {}) {
      const st = readState();
      return getRadioFromData(st.radioStations || st.radioData, opts);
    },
    buildContextPack(opts = {}) {
      return buildContextPackFromState(readState(), opts);
    },
    endpoints() {
      return AGENT_ENDPOINTS.map((ep) => ({ ...ep }));
    },
  };

  return Object.freeze(api);
}

export function installMushroomAgent(getRuntimeState) {
  const api = createMushroomAgent(getRuntimeState);
  if (typeof globalThis !== "undefined") {
    globalThis.MushroomAgent = api;
  }
  return api;
}

// ---------------------------------------------------------------------------
// Sleek Upgraded #agent Tab UI
// ---------------------------------------------------------------------------

const uiState = {
  desk: "all",
  tier: "all",
  marketLens: "all",
  query: "",
  limit: 25,
  format: "json",
  headlineInput: "Fed signals rate cut as inflation cools",
  snippetTab: "curl",
};

const SAMPLE_HEADLINES = [
  "Fed signals rate cut",
  "Russia Ukraine ceasefire talks",
  "Nvidia faces US probe",
  "Bitcoin surges past record high",
];

const SNIPPETS = {
  curl: [
    "# 1. Read the machine-readable Agent Manifest",
    "curl -s https://newsmash.org/data/agent-manifest.json | jq .",
    "",
    "# 2. Fetch historical Polymarket + Kalshi snapshot",
    "curl -s https://newsmash.org/data/prediction-markets.json | jq '.markets[:5]'",
    "",
    "# 3. Fetch full seed signals",
    "curl -s https://newsmash.org/data/seed-snapshot.json | jq '.signals[:5]'",
  ].join("\n"),

  js: [
    "// Node.js / Browser ES Module: run Mushroom's Rust WASM core + Market Correlation",
    'import { initMushroomWasm, processSignalsWasm } from "./assets/js/mushroom-wasm.js";',
    'import { buildMarketIndex, matchMarketsForSignal } from "./assets/js/prediction-markets.js";',
    "",
    'const BASE = "https://newsmash.org/";',
    "const [seed, pm] = await Promise.all([",
    '  fetch(BASE + "data/seed-snapshot.json").then((r) => r.json()),',
    '  fetch(BASE + "data/prediction-markets.json").then((r) => r.json()),',
    "]);",
    "",
    "await initMushroomWasm();",
    "const ranked = processSignalsWasm(seed.signals, Date.now());",
    "const marketIndex = buildMarketIndex(pm.markets);",
    "",
    "const topWithOdds = ranked.signals.slice(0, 20).map((s) => ({",
    "  id: s.id, score: s.score, tier: s.tier,",
    "  markets: matchMarketsForSignal(seed.signals.find((x) => x.id === s.id), marketIndex),",
    "})).filter((x) => x.markets);",
    "console.log(topWithOdds.slice(0, 5));",
  ].join("\n"),

  python: [
    "import requests",
    "",
    'BASE = "https://newsmash.org/"',
    'manifest = requests.get(BASE + "data/agent-manifest.json", timeout=15).json()',
    'signals = requests.get(BASE + "data/seed-snapshot.json", timeout=20).json()["signals"]',
    'markets = requests.get(BASE + "data/prediction-markets.json", timeout=15).json()["markets"]',
    "",
    'print(f"Loaded {len(signals)} signals and {len(markets)} Polymarket/Kalshi contracts")',
    'poly = [m for m in markets if m["venue"] == "polymarket"]',
    'kalshi = [m for m in markets if m["venue"] == "kalshi"]',
    'print("Top Polymarket:", poly[0]["question"], f"{poly[0][\'yesProb\']*100:.0f}% YES")',
    'print("Top Kalshi:", kalshi[0]["question"], f"{kalshi[0][\'yesProb\']*100:.0f}% YES")',
  ].join("\n"),

  browser: [
    "// Playwright / Puppeteer / Browser Agent (works on ANY Mushroom tab)",
    'await page.goto("https://newsmash.org/#agent", { waitUntil: "networkidle" });',
    "",
    "const status = await page.evaluate(() => window.MushroomAgent.status());",
    "const signals = await page.evaluate(() =>",
    '  window.MushroomAgent.querySignals({ marketBackedOnly: true, tier: "A+", limit: 10 })',
    ");",
    "const brief = await page.evaluate(() =>",
    '  window.MushroomAgent.buildContextPack({ format: "markdown", marketBackedOnly: true, limit: 10 })',
    ");",
    "console.log(status.wasm, signals.length, brief.estimatedTokens);",
  ].join("\n"),

  wasm: [
    "// Load mushroom_core.wasm directly in any WebAssembly runtime",
    'const resp = await fetch("https://newsmash.org/assets/wasm/mushroom_core.wasm");',
    "const { instance } = await WebAssembly.instantiateStreaming(resp, {});",
    "const { memory, alloc, dealloc, last_result_len, process_signals_json } = instance.exports;",
    "",
    "const bytes = new TextEncoder().encode(JSON.stringify(signals));",
    "const inPtr = alloc(bytes.length);",
    "new Uint8Array(memory.buffer, inPtr, bytes.length).set(bytes);",
    "",
    "const outPtr = process_signals_json(inPtr, bytes.length, Date.now());",
    "const outLen = last_result_len();",
    "const result = JSON.parse(new TextDecoder().decode(new Uint8Array(memory.buffer, outPtr, outLen)));",
    "dealloc(inPtr, bytes.length);",
    "dealloc(outPtr, outLen);",
  ].join("\n"),
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "value" && (tag === "input" || tag === "select" || tag === "textarea")) node.value = String(v);
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

async function copyWithFeedback(text, btn, copiedLabel = "Copied!") {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = el("textarea", { class: "offscreen" }, text);
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  if (!btn) return;
  const orig = btn.dataset.origLabel || btn.textContent;
  btn.dataset.origLabel = orig;
  btn.textContent = copiedLabel;
  btn.classList.add("is-copied");
  clearTimeout(btn._copyTimer);
  btn._copyTimer = setTimeout(() => {
    btn.textContent = orig;
    btn.classList.remove("is-copied");
  }, 1600);
}

function downloadText(text, filename, mimeType) {
  const blob = new Blob([text], { type: mimeType || "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatCompactUsd(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return "$" + (n / 1e3).toFixed(0) + "K";
  return "$" + Math.round(n);
}

function alignmentToneClass(alignment) {
  const a = String(alignment || "").toLowerCase();
  if (a === "confirming") return "ah-align-confirming";
  if (a === "divergent") return "ah-align-divergent";
  if (a === "catalyst") return "ah-align-catalyst";
  return "ah-align-priced";
}

export function renderAgentHub(getRuntimeState) {
  const agent = createMushroomAgent(getRuntimeState);
  const st = agent.status();
  const wrap = el("div", { class: "view ah-view" });
  // Mark enhanced so legacy agents-panel.js MutationObserver does not double-inject
  wrap.dataset.agentsEnhanced = "1";

  const wasmPillText = st.wasm.ready
    ? "Active" + (st.wasm.loadMs != null ? " · " + st.wasm.loadMs.toFixed(1) + "ms" : "") + " · 87 KB gz"
    : "JS Fallback";

  const marketPillText = st.markets.total > 0
    ? st.markets.polymarket + " Poly + " + st.markets.kalshi + " Kalshi" + (st.markets.matchedSignals ? " · " + st.markets.matchedSignals + " matched" : "")
    : "Unavailable" + (st.markets.snapshotAt ? " · Snapshot " + st.markets.snapshotAt : "");

  wrap.append(
    el("header", { class: "ah-hero" }, [
      el("div", { class: "ah-hero-top" }, [
        el("div", { class: "ah-hero-title" }, [
          el("div", { class: "ah-eyebrow" }, "ZERO-AUTH MACHINE INTERFACE · V3"),
          el("h1", {}, "Agent Hub"),
          el("p", { class: "ah-subtitle" }, "Query live WASM-ranked signals, Polymarket + Kalshi odds correlation, intelligence badges, crypto, and radio via static JSON or window.MushroomAgent."),
        ]),
        el("div", { class: "ah-hero-links" }, [
          el("a", { class: "ah-chip-link", href: "./llms.txt", target: "_blank", rel: "noreferrer" }, "llms.txt ↗"),
          el("a", { class: "ah-chip-link ah-chip-link-accent", href: "./data/agent-manifest.json", target: "_blank", rel: "noreferrer" }, "agent-manifest.json ↗"),
        ]),
      ]),
      el("div", { class: "ah-telemetry-strip", role: "region", "aria-label": "Live Engine Telemetry" }, [
        el("div", { class: "ah-pill " + (st.wasm.ready ? "is-good" : "is-warn") }, [
          el("span", { class: "ah-pill-k" }, "WASM CORE"),
          el("span", { class: "ah-pill-v" }, wasmPillText),
        ]),
        el("div", { class: "ah-pill" }, [
          el("span", { class: "ah-pill-k" }, "SIGNALS"),
          el("span", { class: "ah-pill-v" }, st.signals.total.toLocaleString("en-US") + " live"),
        ]),
        el("div", { class: "ah-pill is-accent" }, [
          el("span", { class: "ah-pill-k" }, "MARKETS"),
          el("span", { class: "ah-pill-v" }, marketPillText),
        ]),
        el("div", { class: "ah-pill" }, [
          el("span", { class: "ah-pill-k" }, "CRYPTO"),
          el("span", { class: "ah-pill-v" }, (st.crypto.count || 100) + " top coins"),
        ]),
        el("div", { class: "ah-pill" }, [
          el("span", { class: "ah-pill-k" }, "RADIO"),
          el("span", { class: "ah-pill-v" }, st.radio.count + " stations"),
        ]),
        el("div", { class: "ah-pill is-good" }, [
          el("span", { class: "ah-pill-k" }, "PULSE"),
          el("span", { class: "ah-pill-v" },
            Math.round((st.refresh.sweepIntervalMs || 60000) / 1000) + "s tiered" +
            (st.refresh.tierCounts?.fast ? " · " + st.refresh.tierCounts.fast + " fast" : "") +
            (st.refresh.backedOffCount ? " · " + st.refresh.backedOffCount + " backoff" : ""),
          ),
        ]),
      ]),
    ]),
  );

  // 2. Interactive Agent Query & Context-Pack Builder
  const builderSection = el("section", { class: "panel ah-section ah-builder" });
  const previewPre = el("pre", { class: "ah-preview-pre", "aria-live": "polite" }, "");
  const countBadge = el("span", { class: "ah-stat-chip" }, "0 signals");
  const tokenBadge = el("span", { class: "ah-stat-chip ah-stat-tokens" }, "~0 tokens");
  let lastPack = null;

  const copyPackBtn = el("button", {
    type: "button",
    class: "ah-btn ah-btn-primary",
    onClick: () => {
      if (lastPack) copyWithFeedback(lastPack.text, copyPackBtn, "Copied!");
    },
  }, "Copy Payload");

  const downloadPackBtn = el("button", {
    type: "button",
    class: "ah-btn",
    onClick: () => {
      if (lastPack) downloadText(lastPack.text, lastPack.filename, lastPack.mimeType);
    },
  }, "Download");

  function refreshBuilderPreview() {
    const opts = {
      format: uiState.format,
      desk: uiState.desk,
      tier: uiState.tier,
      marketBackedOnly: uiState.marketLens === "marketBacked",
      dualVenueOnly: uiState.marketLens === "dualVenue",
      divergentOnly: uiState.marketLens === "divergent",
      query: uiState.query,
      limit: uiState.limit,
    };
    lastPack = agent.buildContextPack(opts);
    countBadge.textContent = lastPack.count + " signal" + (lastPack.count === 1 ? "" : "s");
    tokenBadge.textContent = "~" + lastPack.estimatedTokens.toLocaleString("en-US") + " tokens";
    const previewLimit = 18000;
    previewPre.textContent = lastPack.text.length > previewLimit
      ? lastPack.text.slice(0, previewLimit) + "\n\n… [preview truncated at 18 KB — Copy or Download for full " + lastPack.text.length.toLocaleString("en-US") + " char payload]"
      : lastPack.text;
  }

  const deskSelect = el("select", {
    class: "ah-select",
    "aria-label": "Filter by domain desk",
    onChange: (e) => { uiState.desk = e.target.value; refreshBuilderPreview(); },
  }, [
    el("option", { value: "all" }, "All Desks"),
    ...CONTENT_DESKS.map((d) => el("option", { value: d.id }, d.short)),
  ]);
  deskSelect.value = uiState.desk;

  const tierSelect = el("select", {
    class: "ah-select",
    "aria-label": "Filter by rank tier",
    onChange: (e) => { uiState.tier = e.target.value; refreshBuilderPreview(); },
  }, [
    el("option", { value: "all" }, "All Tiers"),
    el("option", { value: "S" }, "Tier S (80+)"),
    el("option", { value: "A+" }, "Tier A+ (65+)"),
    el("option", { value: "B+" }, "Tier B+ (45+)"),
  ]);
  tierSelect.value = uiState.tier;

  const limitSelect = el("select", {
    class: "ah-select",
    "aria-label": "Result limit",
    onChange: (e) => { uiState.limit = Number(e.target.value) || 25; refreshBuilderPreview(); },
  }, [10, 25, 50, 100].map((n) => el("option", { value: String(n) }, n + " items")));
  limitSelect.value = String(uiState.limit);

  const queryInput = el("input", {
    type: "search",
    class: "ah-input",
    placeholder: "Keyword filter (e.g. Fed, Ukraine, Nvidia, BTC)…",
    value: uiState.query,
    "aria-label": "Keyword filter",
    onInput: (e) => { uiState.query = e.target.value; refreshBuilderPreview(); },
  });

  const lensSelect = el("select", {
    class: "ah-select",
    "aria-label": "Prediction market lens",
    onChange: (e) => { uiState.marketLens = e.target.value; refreshBuilderPreview(); },
  }, [
    ["all", "All Signals"],
    ["marketBacked", "Market-Backed Only"],
    ["dualVenue", "Poly + Kalshi Dual-Venue"],
    ["divergent", "Divergent Odds Only"],
  ].map(([id, label]) => el("option", { value: id }, label)));
  lensSelect.value = uiState.marketLens;

  const formatSelect = el("select", {
    class: "ah-select",
    "aria-label": "Output format",
    onChange: (e) => { uiState.format = e.target.value; refreshBuilderPreview(); },
  }, [
    ["json", "JSON"],
    ["markdown", "Markdown Brief"],
    ["jsonl", "JSONL"],
  ].map(([id, label]) => el("option", { value: id }, label)));
  formatSelect.value = uiState.format;

  builderSection.append(
    el("div", { class: "ah-section-head" }, [
      el("div", {}, [
        el("h2", {}, "Interactive Agent Query & Context-Pack Builder"),
        el("p", { class: "ah-muted" }, "Slice live signals by desk, tier, and Polymarket/Kalshi correlation, then copy or download a token-counted payload."),
      ]),
      el("div", { class: "ah-builder-stats" }, [countBadge, tokenBadge]),
    ]),
    el("div", { class: "ah-controls-grid" }, [
      el("label", { class: "ah-field" }, [el("span", {}, "Desk"), deskSelect]),
      el("label", { class: "ah-field" }, [el("span", {}, "Tier"), tierSelect]),
      el("label", { class: "ah-field ah-field-grow" }, [el("span", {}, "Keyword"), queryInput]),
      el("label", { class: "ah-field" }, [el("span", {}, "Limit"), limitSelect]),
    ]),
    el("div", { class: "ah-controls-grid ah-controls-grid-extra" }, [
      el("label", { class: "ah-field" }, [el("span", {}, "Market Lens"), lensSelect]),
      el("label", { class: "ah-field" }, [el("span", {}, "Output Format"), formatSelect]),
    ]),
    el("div", { class: "ah-output-bar ah-output-bar-actions" }, [
      el("div", { class: "ah-output-actions" }, [copyPackBtn, downloadPackBtn]),
    ]),
    previewPre,
  );
  refreshBuilderPreview();
  wrap.append(builderSection);

  // 3. Live Headline -> Polymarket/Kalshi Correlation Tester
  const testerSection = el("section", { class: "panel ah-section ah-tester" });
  const testerResults = el("div", { class: "ah-tester-results", "aria-live": "polite" });

  const headlineInput = el("input", {
    type: "text",
    class: "ah-input ah-tester-input",
    placeholder: "Paste a headline to find verified open contracts…",
    value: uiState.headlineInput,
    "aria-label": "Headline correlation test input",
  });

  function renderTesterOutput() {
    const q = headlineInput.value.trim();
    uiState.headlineInput = q;
    testerResults.replaceChildren();
    if (!q) {
      testerResults.append(el("p", { class: "ah-muted" }, "Enter a headline or click a sample chip above to run matchMarketsForSignal()."));
      return;
    }
    const match = agent.matchMarkets(q);
    if (!match) {
      testerResults.append(el("p", { class: "ah-muted" }, "No high-confidence Polymarket or Kalshi contract matched this headline."));
      return;
    }

    const cards = el("div", { class: "ah-venue-grid" });
    for (const [venueKey, venueLabel] of [["polymarket", "Polymarket"], ["kalshi", "Kalshi"]]) {
      const m = match[venueKey];
      if (!m) continue;
      cards.append(
        el("div", { class: "ah-venue-card ah-venue-" + venueKey }, [
          el("div", { class: "ah-venue-top" }, [
            el("span", { class: "ah-venue-tag ah-tag-" + venueKey }, venueLabel),
            el("span", { class: "ah-align-pill " + alignmentToneClass(m.alignment) }, m.alignment || "Matched"),
            el("span", { class: "ah-corr-score" }, "Corr " + m.correlationScore + "/100"),
          ]),
          el("a", { class: "ah-venue-q", href: m.url || "#", target: "_blank", rel: "noreferrer" }, m.question + " · Event link · " + m.id + " · " + m.quoteType + " as of " + m.quoteAsOf),
          el("div", { class: "ah-venue-metrics" }, [
            el("span", { class: "ah-prob" }, fmtPctProb(m.yesProb) + " YES"),
            m.change24h != null ? el("span", { class: "ah-delta " + (m.change24h >= 0 ? "is-up" : "is-down") }, fmtDeltaPp(m.change24h).trim()) : null,
            el("span", { class: "ah-meta-item" }, "24h Vol " + formatCompactUsd(m.volume24h)),
            el("span", { class: "ah-meta-item" }, "Liq " + formatCompactUsd(m.liquidity)),
          ]),
          m.rationale ? el("p", { class: "ah-rationale" }, m.rationale) : null,
          m.matchedTerms?.length
            ? el("div", { class: "ah-terms" }, m.matchedTerms.slice(0, 5).map((t) => el("span", { class: "ah-term-chip" }, t)))
            : null,
        ]),
      );
    }
    testerResults.append(cards);

    if (match.crossVenue?.comparable && match.crossVenue.summary) {
      testerResults.append(
        el("div", { class: "ah-spread-banner" }, [
          el("strong", {}, "Cross-Venue Spread: "),
          el("span", {}, match.crossVenue.summary),
        ]),
      );
    }

    const jsonCopyBtn = el("button", {
      type: "button",
      class: "ah-btn ah-btn-sm",
      onClick: (e) => {
        e.preventDefault();
        copyWithFeedback(JSON.stringify(match, null, 2), jsonCopyBtn, "Copied!");
      },
    }, "Copy Match JSON");

    testerResults.append(
      el("details", { class: "ah-match-json" }, [
        el("summary", {}, [el("span", {}, "Inspect window.MushroomAgent.matchMarkets() JSON output"), jsonCopyBtn]),
        el("pre", { class: "ah-code-pre" }, JSON.stringify(match, null, 2)),
      ]),
    );
  }

  headlineInput.addEventListener("input", renderTesterOutput);
  const runTestBtn = el("button", { type: "button", class: "ah-btn ah-btn-primary", onClick: renderTesterOutput }, "Match Markets");

  testerSection.append(
    el("div", { class: "ah-section-head" }, [
      el("div", {}, [
        el("h2", {}, "Headline → Polymarket / Kalshi Correlation Tester"),
        el("p", { class: "ah-muted" }, "Only open contracts with recent quotes are eligible. Links may open an event with several outcomes."),
      ]),
    ]),
    el("div", { class: "ah-tester-row" }, [headlineInput, runTestBtn]),
    el("div", { class: "ah-sample-chips" }, SAMPLE_HEADLINES.map((sample) =>
      el("button", {
        type: "button",
        class: "ah-sample-chip",
        onClick: () => {
          headlineInput.value = sample;
          renderTesterOutput();
        },
      }, sample),
    )),
    testerResults,
  );
  renderTesterOutput();
  wrap.append(testerSection);

  // 4. Zero-Auth Static Endpoints Catalog
  const endpointsGrid = el("div", { class: "ah-endpoints-grid" });
  for (const ep of AGENT_ENDPOINTS) {
    let liveMeta = ep.sizeLabel;
    if (ep.id === "seed_snapshot" && st.signals.total) liveMeta = st.signals.total.toLocaleString("en-US") + " signals · " + ep.sizeLabel;
    else if (ep.id === "prediction_markets") liveMeta = "Snapshot " + (st.markets.snapshotAt || "date unavailable") + " · " + ep.sizeLabel;
    else if (ep.id === "crypto_top100" && st.crypto.count) liveMeta = st.crypto.count + " coins · " + ep.sizeLabel;
    else if (ep.id === "radio_stations" && st.radio.count) liveMeta = st.radio.count + " stations · " + ep.sizeLabel;

    const copyUrlBtn = el("button", {
      type: "button",
      class: "ah-btn ah-btn-sm",
      onClick: () => copyWithFeedback(ep.url, copyUrlBtn, "Copied!"),
    }, "Copy URL");

    const copyCurlBtn = el("button", {
      type: "button",
      class: "ah-btn ah-btn-sm",
      onClick: () => copyWithFeedback('curl -sL "' + ep.url + '"', copyCurlBtn, "Copied!"),
    }, "Copy curl");

    endpointsGrid.append(
      el("div", { class: "ah-ep-card" }, [
        el("div", { class: "ah-ep-top" }, [
          el("strong", { class: "ah-ep-title" }, ep.label),
          el("span", { class: "ah-ep-meta" }, liveMeta),
        ]),
        el("code", { class: "ah-ep-path" }, ep.path),
        el("p", { class: "ah-ep-desc" }, ep.description),
        el("div", { class: "ah-ep-actions" }, [
          copyUrlBtn,
          copyCurlBtn,
          el("a", { class: "ah-btn ah-btn-sm ah-btn-link", href: ep.href, target: "_blank", rel: "noreferrer" }, "Open raw ↗"),
        ]),
      ]),
    );
  }

  wrap.append(
    el("section", { class: "panel ah-section" }, [
      el("div", { class: "ah-section-head" }, [
        el("div", {}, [
          el("h2", {}, "Zero-Auth Static Endpoints Catalog"),
          el("p", { class: "ah-muted" }, "Plain HTTPS static files served with CORS on GitHub Pages — no API keys, no rate-limit tokens."),
        ]),
      ]),
      endpointsGrid,
    ]),
  );

  // 5. Ready-to-Run Agent Integration Snippets
  const snippetPre = el("pre", { class: "ah-code-pre ah-snippet-pre" }, SNIPPETS[uiState.snippetTab]);
  const copySnippetBtn = el("button", {
    type: "button",
    class: "ah-btn ah-btn-sm ah-btn-primary",
    onClick: () => copyWithFeedback(SNIPPETS[uiState.snippetTab], copySnippetBtn, "Copied!"),
  }, "Copy Snippet");

  const snippetBtns = [];
  const snippetTabs = el("div", { class: "ah-format-tabs", role: "tablist", "aria-label": "Integration language" }, [
    ["curl", "curl"],
    ["js", "JavaScript / Node"],
    ["python", "Python"],
    ["browser", "Browser Agent"],
    ["wasm", "Direct WASM"],
  ].map(([id, label]) => {
    const btn = el("button", {
      type: "button",
      role: "tab",
      class: "ah-tab-btn" + (uiState.snippetTab === id ? " is-active" : ""),
      "data-snip": id,
      "aria-selected": uiState.snippetTab === id ? "true" : "false",
      onClick: () => {
        uiState.snippetTab = id;
        snippetPre.textContent = SNIPPETS[id];
        snippetBtns.forEach((b) => {
          const active = b.dataset.snip === id;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", active ? "true" : "false");
        });
      },
    }, label);
    snippetBtns.push(btn);
    return btn;
  }));

  wrap.append(
    el("section", { class: "panel ah-section" }, [
      el("div", { class: "ah-section-head" }, [
        el("div", {}, [
          el("h2", {}, "Ready-to-Run Agent Integration Snippets"),
          el("p", { class: "ah-muted" }, "Drop straight into any LLM tool, Python script, Node pipeline, Playwright agent, or WASM runtime."),
        ]),
      ]),
      el("div", { class: "ah-output-bar" }, [snippetTabs, copySnippetBtn]),
      snippetPre,
    ]),
  );

  return wrap;
}
