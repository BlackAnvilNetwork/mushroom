/**
 * Mushroom "Press vs. Money" & Dark Movers Tension Engine
 * Pure ES module, zero external dependencies, deterministic & browser/Node compatible.
 *
 * Shared Stage 1 data contract for:
 *  - Stage 2 (Battle Arena physics & VFX states)
 *  - Stage 3 (Observatory Press-vs-Money surface & Tension Dossier drawer)
 */

import { isLiveOutcome, normalizeMarket, extractConcepts, extractKeyPhrases } from "./prediction-markets.js";

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function finiteOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function formatUsdCompact(n) {
  const v = Number(n) || 0;
  if (v >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
  if (v >= 1e3) return "$" + (v / 1e3).toFixed(v >= 1e5 ? 0 : 1) + "K";
  return "$" + Math.round(v);
}

function formatSignedCents(pts) {
  if (pts === null || pts === undefined || !Number.isFinite(pts)) return "0¢";
  const sign = pts > 0 ? "+" : "";
  const abs = Math.abs(pts);
  const str = abs >= 10 || Math.abs(pts - Math.round(pts)) < 0.05 ? Math.round(pts).toString() : pts.toFixed(1);
  return sign + str + "¢";
}

// ---------------------------------------------------------------------------
// 1. Noise / Micro-Market Gating
// ---------------------------------------------------------------------------

const NOISY_CATEGORIES = new Set([
  "sports",
  "movies",
  "entertainment",
  "music",
  "awards",
  "pop culture",
  "culture",
  "celebrity",
  "celebrities",
  "gaming",
  "esports",
  "the odyssey",
  "rewards 20, 4.5, 50",
  "parent for derivative",
]);

const NOISY_TAGS = new Set([
  "sports",
  "movies",
  "entertainment",
  "music",
  "awards",
  "pop culture",
  "celebrities",
  "tweet markets",
  "up or down",
  "hide from new",
  "box office",
  "oscars",
  "grammys",
  "avengers: doomsday",
  "nba",
  "nfl",
  "mlb",
  "nhl",
  "ufc",
  "fifa",
  "tennis",
  "golf",
  "esports",
]);

const NOISY_TEXT_RE = /\b(nba|nfl|mlb|nhl|ufc|fifa|premier league|champions league|europa league|la liga|serie a|bundesliga|mls|ncaa|cfb|super bowl|world series|stanley cup|wimbledon|french open|us open|masters tournament|pga|lpga|formula 1|nascar|boxing|tennis|golf|cricket|rugby|olympics|playoffs|heisman|ballon d'or|esports|valorant|league of legends|dota\s*2|cs2|counter-strike|oscars?|academy awards?|grammys?|emmys?|tony awards?|golden globes?|eurovision|box office|rotten tomatoes|imdb|avengers|spider-man|captain marvel|marvel|star wars|james bond|bond girl|gta\s*(?:vi|6)|taylor swift|beyonce|kardashian|mrbeast|pewdiepie|joe rogan|logan paul|jake paul|kanye|drake|kendrick|coachella|met gala|bachelor|survivor|tweet count|how many tweets|tweets? from|post \d+[-–]\d+ tweets|up or down)\b|(?:say|mention)\s+["'“]|\b\d{1,2}:\d{2}\s*(?:am|pm)\s*[-–]\s*\d{1,2}:\d{2}\s*(?:am|pm)\b/i;

/**
 * Returns true if a prediction market should be excluded from Dark Mover / Tension scanning
 * (micro-markets, settled contracts, sports/entertainment/meme/short-interval noise).
 */
export function isNoisyMarket(market, options = {}) {
  if (!market || typeof market !== "object") return true;
  const yesProb = finiteOrNull(market.yesProb);
  const minProb = options.minProb !== undefined ? options.minProb : 0.02;
  const maxProb = options.maxProb !== undefined ? options.maxProb : 0.98;
  if (yesProb === null || yesProb <= minProb || yesProb >= maxProb) return true;

  const minVolume24h = options.minVolume24h !== undefined ? options.minVolume24h : 15000;
  const minLiquidity = options.minLiquidity !== undefined ? options.minLiquidity : 25000;
  const minVolumeWithLiquidity = options.minVolumeWithLiquidity !== undefined ? options.minVolumeWithLiquidity : 5000;

  const vol = Math.max(0, Number(market.volume24h) || 0);
  const liq = Math.max(0, Number(market.liquidity) || 0);
  const hasDepth = vol >= minVolume24h || (liq >= minLiquidity && vol >= minVolumeWithLiquidity);
  if (!hasDepth) return true;

  const catLow = String(market.category || "").trim().toLowerCase();
  if (NOISY_CATEGORIES.has(catLow)) return true;

  if (Array.isArray(market.tags)) {
    for (const t of market.tags) {
      if (NOISY_TAGS.has(String(t || "").trim().toLowerCase())) return true;
    }
  }

  const text = String(market.question || "") + " " + String(market.eventTitle || "");
  if (NOISY_TEXT_RE.test(text)) return true;

  return false;
}

// ---------------------------------------------------------------------------
// 2. Time-to-Resolution Urgency
// ---------------------------------------------------------------------------

/**
 * Computes resolution urgency from a market's closeTime ISO string.
 *  <= 24h -> 85..100 (isImminent = true)
 *  <= 72h -> 65..84
 *  <= 7d  -> 45..64
 *  <= 30d -> 25..44
 *  > 30d  -> 5..24
 */
export function computeUrgency(closeTime, nowMs = Date.now()) {
  if (!closeTime) {
    return { hoursToClose: null, urgency: 15, isImminent: false };
  }
  const closeMs = typeof closeTime === "number" ? closeTime : Date.parse(String(closeTime));
  if (!Number.isFinite(closeMs)) {
    return { hoursToClose: null, urgency: 15, isImminent: false };
  }
  const hoursRaw = (closeMs - nowMs) / 3600000;
  const hoursToClose = Math.round(hoursRaw * 10) / 10;
  if (hoursRaw <= 0) {
    return { hoursToClose, urgency: 0, isImminent: false };
  }

  let urgency;
  if (hoursRaw <= 24) {
    urgency = Math.round(100 - (hoursRaw / 24) * 15);
  } else if (hoursRaw <= 72) {
    urgency = Math.round(84 - ((hoursRaw - 24) / 48) * 19);
  } else if (hoursRaw <= 168) {
    urgency = Math.round(64 - ((hoursRaw - 72) / 96) * 19);
  } else if (hoursRaw <= 720) {
    urgency = Math.round(44 - ((hoursRaw - 168) / 552) * 19);
  } else {
    const frac = Math.min(1, (hoursRaw - 720) / 8040);
    urgency = Math.round(24 - frac * 19);
  }

  return {
    hoursToClose,
    urgency: clamp(urgency, 5, 100),
    isImminent: hoursRaw > 0 && hoursRaw <= 24,
  };
}

// ---------------------------------------------------------------------------
// 3. Two Forces & Tension Profile Classification
// ---------------------------------------------------------------------------

const PRIMARY_SOURCE_RE = /(sec|fed|fomc|cisa|nvd|cve|euvd|usgs|noaa|nasa|nih|fda|cdc|who|gov|arxiv|reuters|associated press|ap news|bloomberg|financial times|wsj|github|msrc|official|treasury|white house|pentagon|nato|ecb|imf)/i;

function extractPrimaryMarket(marketMatch) {
  if (!marketMatch || typeof marketMatch !== "object") return null;
  const raw =
    (Array.isArray(marketMatch.matches) && marketMatch.matches[0] && (marketMatch.matches[0].market || marketMatch.matches[0])) ||
    (marketMatch.polymarket && (marketMatch.polymarket.market || marketMatch.polymarket)) ||
    (marketMatch.kalshi && (marketMatch.kalshi.market || marketMatch.kalshi)) ||
    (marketMatch.venue && marketMatch.question ? marketMatch : null);
  if (!raw || typeof raw !== "object") return null;
  return {
    venue: raw.venue || null,
    id: raw.id || raw.ticker || null,
    question: raw.question || raw.eventTitle || "",
    eventTitle: raw.eventTitle || raw.question || "",
    yesProb: finiteOrNull(raw.yesProb),
    change1h: finiteOrNull(raw.change1h),
    change24h: finiteOrNull(raw.change24h),
    volume24h: Math.max(0, Number(raw.volume24h) || 0),
    totalVolume: Math.max(0, Number(raw.totalVolume) || 0),
    liquidity: Math.max(0, Number(raw.liquidity) || 0),
    closeTime: raw.closeTime || null,
    url: raw.url || "",
    clobTokenId: raw.clobTokenId || null,
  };
}

function computeSignalPressure(signal, nowMs) {
  if (!signal || typeof signal !== "object" || signal.isDarkMover === true) return 0;

  // 1. Base signal score (0..45)
  let rawScore = null;
  if (Number.isFinite(Number(signal.signalScore))) {
    rawScore = Number(signal.signalScore);
  } else if (signal._rank && Number.isFinite(Number(signal._rank.score))) {
    rawScore = Number(signal._rank.score);
  } else if (Number.isFinite(Number(signal.score))) {
    const s = Number(signal.score);
    rawScore = s <= 1 ? s * 100 : s;
  } else {
    rawScore = 45;
  }
  const scorePart = clamp(rawScore, 0, 100) * 0.45;

  // 2. Freshness (0..25)
  let freshnessPart = 10;
  const ts = signal.timestamp ? Date.parse(String(signal.timestamp)) : NaN;
  if (Number.isFinite(ts)) {
    const ageHours = Math.max(0, (nowMs - ts) / 3600000);
    if (ageHours <= 1) freshnessPart = 25;
    else if (ageHours <= 3) freshnessPart = 21;
    else if (ageHours <= 6) freshnessPart = 17;
    else if (ageHours <= 12) freshnessPart = 12;
    else if (ageHours <= 24) freshnessPart = 7;
    else if (ageHours <= 36) freshnessPart = 3;
    else freshnessPart = 0;
  }

  // 3. Multi-family / multi-source corroboration (0..20)
  const metrics = signal.metrics && typeof signal.metrics === "object" ? signal.metrics : {};
  const cor = Math.max(
    Number(signal.familyCount) || 0,
    Number(signal.sourceCount) || 0,
    Number(signal.corroboration) || 0,
    Number(signal.clusterSize) || 0,
    Number(metrics.corroboration) || 0,
    Number(metrics.clusterSize) || 0,
    1,
  );
  let corPart = 4;
  if (cor >= 4) corPart = 20;
  else if (cor === 3) corPart = 16;
  else if (cor === 2) corPart = 11;

  // 4. Primary-source weight (0..10)
  const srcText = String(signal.source || "") + " " + String(signal.sourceId || "");
  const isPrimary = Boolean(signal.isPrimary) || PRIMARY_SOURCE_RE.test(srcText);
  const primaryPart = isPrimary ? 10 : 4;

  return clamp(Math.round(scorePart + freshnessPart + corPart + primaryPart), 0, 100);
}

function computeCapitalConviction(pm, spreadPts) {
  if (!pm) return 0;
  const abs1h = pm.change1h !== null ? Math.abs(pm.change1h) : null;
  const abs24h = pm.change24h !== null ? Math.abs(pm.change24h) : null;

  // 1. Price velocity (0..50) — 1h move weighted heavily when live
  let movePart = 0;
  if (abs1h !== null && abs24h !== null) {
    movePart = Math.min(50, Math.max(abs24h * 2.0, abs1h * 4.5 + abs24h * 0.8));
  } else if (abs1h !== null) {
    movePart = Math.min(50, abs1h * 5.0);
  } else if (abs24h !== null) {
    movePart = Math.min(48, abs24h * 2.2);
  }

  // 2. Volume velocity: 24h share of lifetime volume (0..18)
  const volRatio = pm.totalVolume > 0 ? Math.min(1, pm.volume24h / pm.totalVolume) : 0;
  const velPart = Math.min(18, volRatio * 36);

  // 3. Absolute depth: 24h volume (0..18) + liquidity (0..10)
  const volPart = pm.volume24h > 0 ? Math.min(18, Math.max(0, (Math.log10(pm.volume24h) - 3.5) * 6)) : 0;
  const liqPart = pm.liquidity > 0 ? Math.min(10, Math.max(0, (Math.log10(pm.liquidity) - 3.5) * 4)) : 0;

  // 4. Cross-venue spread tension (0..14)
  const spreadPart = spreadPts !== null && spreadPts > 0 ? Math.min(14, spreadPts * 1.1) : 0;

  return clamp(Math.round(movePart + velPart + volPart + liqPart + spreadPart), 0, 100);
}

function buildThesis(regime, pm, signalPressure, spreadObj, spreadPts) {
  if (regime === "venue_fracture" && spreadObj) {
    const pPct = Number.isFinite(Number(spreadObj.polyProb)) ? Math.round(Number(spreadObj.polyProb) * 100) : null;
    const kPct = Number.isFinite(Number(spreadObj.kalshiProb)) ? Math.round(Number(spreadObj.kalshiProb) * 100) : null;
    const spStr = spreadPts !== null ? (spreadPts % 1 === 0 ? spreadPts.toFixed(0) : spreadPts.toFixed(1)) : "6+";
    if (pPct !== null && kPct !== null) {
      return "Poly " + pPct + "% vs Kalshi " + kPct + "% · " + spStr + "¢ venue split";
    }
    return "Polymarket vs Kalshi disagree by " + spStr + "¢ on the same event";
  }

  if (regime === "dark_mover" && pm) {
    const moveVal = pm.change1h !== null && Math.abs(pm.change1h) >= 2 ? pm.change1h : pm.change24h;
    const moveLabel = pm.change1h !== null && Math.abs(pm.change1h) >= 2 ? "1h" : "24h";
    const moveStr = moveVal !== null ? formatSignedCents(moveVal) + " (" + moveLabel + ")" : "active repricing";
    const volStr = pm.volume24h > 0 ? " on " + formatUsdCompact(pm.volume24h) + " 24h vol" : "";
    return "Silent repricing: " + moveStr + volStr + " with no matching headlines";
  }

  if (regime === "unpriced_shock" && pm) {
    const pct = pm.yesProb !== null ? Math.round(pm.yesProb * 100) + "%" : "contested";
    const chg = pm.change1h !== null ? pm.change1h : pm.change24h;
    const chgStr = chg !== null ? " (" + formatSignedCents(chg) + ")" : "";
    return "Breaking press (" + signalPressure + ") ahead of flat " + pct + " odds" + chgStr;
  }

  if (pm) {
    const pct = pm.yesProb !== null ? Math.round(pm.yesProb * 100) + "% YES" : "tracked";
    const chgStr = pm.change24h !== null && Math.abs(pm.change24h) >= 0.5 ? " (" + formatSignedCents(pm.change24h) + " 24h)" : "";
    return "Press & capital aligned near " + pct + chgStr;
  }

  return "No linked prediction market — press-only signal";
}

/**
 * Computes Two Forces (signalPressure vs capitalConviction), classifies regime
 * (venue_fracture | dark_mover | unpriced_shock | consensus), and builds a 1-line thesis.
 */
export function computeTensionProfile(signal, marketMatch, options = {}) {
  const nowMs = options.nowMs !== undefined ? options.nowMs : Date.now();
  const resolvedMatch = marketMatch || (signal && signal.predictionMarkets) || null;
  const pmFull = extractPrimaryMarket(resolvedMatch);

  const spreadObj = (resolvedMatch && (resolvedMatch.spread || resolvedMatch.crossVenue)) || null;
  const spreadPts =
    spreadObj && spreadObj.spreadPts !== null && spreadObj.spreadPts !== undefined && Number.isFinite(Number(spreadObj.spreadPts))
      ? Math.round(Number(spreadObj.spreadPts) * 10) / 10
      : null;

  const signalPressure = computeSignalPressure(signal, nowMs);
  const capitalConviction = computeCapitalConviction(pmFull, spreadPts);

  const { hoursToClose, urgency, isImminent } = computeUrgency(pmFull ? pmFull.closeTime : null, nowMs);
  const change1h = pmFull ? pmFull.change1h : null;
  const change24h = pmFull ? pmFull.change24h : null;
  const volume24h = pmFull ? pmFull.volume24h : 0;
  const liquidity = pmFull ? pmFull.liquidity : 0;
  const yesProb = pmFull ? pmFull.yesProb : null;

  // Classify into the 3 live fault lines vs quiet consensus baseline
  let regime = "consensus";
  if (spreadPts !== null && spreadPts >= 6) {
    regime = "venue_fracture";
  } else if ((signal && signal.isDarkMover === true) || (capitalConviction >= 55 && signalPressure <= 25)) {
    regime = "dark_mover";
  } else if (
    pmFull !== null &&
    signalPressure >= 60 &&
    ((Math.abs(change24h !== null ? change24h : 0) <= 2.5 && Math.abs(change1h !== null ? change1h : 0) <= 1.5) ||
      (capitalConviction <= 38 && yesProb !== null && yesProb >= 0.12 && yesProb <= 0.88))
  ) {
    regime = "unpriced_shock";
  }

  let baseTension;
  if (regime === "venue_fracture") {
    baseTension = Math.min(92, 48 + (spreadPts || 6) * 2.4 + Math.max(signalPressure, capitalConviction) * 0.25);
  } else if (regime === "dark_mover") {
    baseTension = Math.min(94, capitalConviction * 0.88 + (100 - signalPressure) * 0.12);
  } else if (regime === "unpriced_shock") {
    baseTension = Math.min(94, signalPressure * 0.72 + Math.max(0, signalPressure - capitalConviction) * 0.35);
  } else {
    baseTension = Math.min(45, (signalPressure + capitalConviction) * 0.22);
  }

  let urgencyBoost = 0;
  if (hoursToClose !== null && hoursToClose > 0 && hoursToClose <= 72) {
    urgencyBoost = isImminent ? 10 : 5;
  }
  const tensionScore = clamp(
    Math.round(baseTension + (regime !== "consensus" ? urgencyBoost : Math.round(urgencyBoost * 0.3))),
    0,
    100,
  );

  const thesis = buildThesis(regime, pmFull, signalPressure, spreadObj, spreadPts);

  const primaryMarket = pmFull
    ? {
        venue: pmFull.venue,
        id: pmFull.id,
        question: pmFull.question,
        eventTitle: pmFull.eventTitle,
        yesProb: pmFull.yesProb,
        change1h: pmFull.change1h,
        change24h: pmFull.change24h,
        volume24h: pmFull.volume24h,
        liquidity: pmFull.liquidity,
        closeTime: pmFull.closeTime,
        url: pmFull.url,
        clobTokenId: pmFull.clobTokenId,
      }
    : null;

  return {
    regime,
    isFaultLine: regime !== "consensus",
    signalPressure,
    capitalConviction,
    tensionScore,
    urgency,
    hoursToClose,
    isImminent,
    spreadPts,
    change1h,
    change24h,
    volume24h,
    liquidity,
    yesProb,
    thesis,
    primaryMarket,
  };
}

// ---------------------------------------------------------------------------
// 4. Inverted Discovery Pipeline: Dark Movers
// ---------------------------------------------------------------------------

function mapMarketCategoryToDesk(marketCategory) {
  const c = String(marketCategory || "").toLowerCase();
  if (c.includes("crypto")) return "Markets / Crypto";
  if (c.includes("tech") || c.includes("ai") || c.includes("science")) return "Tech / AI";
  if (c.includes("econom") || c.includes("business") || c.includes("market") || c.includes("finance")) return "Business";
  return "World / Earth";
}

function buildSignalCoverageIndex(signals) {
  const byConcept = new Map();
  const byToken = new Map();
  const linkedMarketKeys = new Map();
  const entries = [];

  for (let i = 0; i < (signals || []).length; i++) {
    const sig = signals[i];
    if (!sig || sig.isDarkMover) continue;
    const text = String(sig.title || "") + " " + String(sig.summary || sig.soundByte || "");
    const concepts = extractConcepts(text);
    const kp = extractKeyPhrases(text);
    const entry = {
      idx: i,
      signal: sig,
      conceptSet: new Set(concepts),
      tokenSet: new Set(kp.tokens),
      phraseSet: new Set(kp.phrases),
    };
    entries.push(entry);

    for (const cid of concepts) {
      if (!byConcept.has(cid)) byConcept.set(cid, []);
      byConcept.get(cid).push(entry);
    }
    for (const tok of kp.tokens) {
      if (!byToken.has(tok)) byToken.set(tok, []);
      byToken.get(tok).push(entry);
    }

    const pm = sig.predictionMarkets;
    if (pm && Array.isArray(pm.matches)) {
      for (const m of pm.matches) {
        const mk = m && (m.market || m);
        if (!mk) continue;
        const key = String(mk.venue || "") + "::" + String(mk.id || mk.ticker || "");
        linkedMarketKeys.set(key, (linkedMarketKeys.get(key) || 0) + 1);
      }
    }
  }

  return { entries, byConcept, byToken, linkedMarketKeys };
}

function measureMarketPressCoverage(market, sigIndex) {
  const text = String(market.question || "") + " " + String(market.eventTitle || "") + " " + (Array.isArray(market.entities) ? market.entities.join(" ") : "");
  const concepts = extractConcepts(text);
  const kp = extractKeyPhrases(text);

  const candidates = new Set();
  for (const cid of concepts) {
    const list = sigIndex.byConcept.get(cid);
    if (list) for (const e of list) candidates.add(e);
  }
  for (const tok of kp.tokens) {
    const list = sigIndex.byToken.get(tok);
    if (list && list.length <= 250) {
      for (const e of list) candidates.add(e);
    }
  }

  const mKey = String(market.venue || "") + "::" + String(market.id || market.ticker || "");
  const explicitLinks = sigIndex.linkedMarketKeys.get(mKey) || 0;

  let strongMatches = explicitLinks;
  const scoredAdjacent = [];

  for (const e of candidates) {
    let conceptOverlap = 0;
    for (const cid of concepts) if (e.conceptSet.has(cid)) conceptOverlap++;
    let phraseOverlap = 0;
    for (const ph of kp.phrases) if (e.phraseSet.has(ph)) phraseOverlap++;
    let tokenOverlap = 0;
    for (const tok of kp.tokens) if (e.tokenSet.has(tok)) tokenOverlap++;

    // Ignore purely generic 1-token coincidences
    if (conceptOverlap === 0 && phraseOverlap === 0 && tokenOverlap < 2) continue;

    const overlapScore = clamp(
      Math.round(conceptOverlap * 30 + phraseOverlap * 28 + Math.min(3, tokenOverlap) * 14),
      0,
      100,
    );

    if (overlapScore >= 58) {
      strongMatches++;
    } else if (overlapScore >= 24) {
      scoredAdjacent.push({
        id: e.signal.id || null,
        title: e.signal.title || "",
        source: e.signal.source || e.signal.sourceId || "",
        url: e.signal.url || "",
        timestamp: e.signal.timestamp || null,
        overlapScore,
      });
    }
  }

  scoredAdjacent.sort((a, b) => b.overlapScore - a.overlapScore);
  const adjacentSignals = scoredAdjacent.slice(0, 3);

  const pressCoverage = clamp(
    Math.round(strongMatches * 34 + Math.min(20, adjacentSignals.length * 6)),
    0,
    100,
  );

  return { pressCoverage, strongMatches, adjacentSignals };
}

function eventDedupKey(market) {
  const raw = String(market.eventTitle || market.question || market.ticker || market.id || "");
  const low = raw.toLowerCase();
  const assetMatch = low.match(/\b(bitcoin|btc|ethereum|eth|solana|sol|xrp|dogecoin|doge)\b/);
  if (assetMatch && /\b(price|above|below|between|hit|dip|reach)\b/.test(low)) {
    const asset = assetMatch[1].replace(/^btc$/, "bitcoin").replace(/^eth$/, "ethereum").replace(/^sol$/, "solana").replace(/^doge$/, "dogecoin");
    return "recurring-price::" + asset;
  }
  const base = low.replace(/[^a-z0-9]+/g, " ").trim();
  return base || String(market.id || "");
}

/**
 * Inverted discovery pipeline: scans all markets (Polymarket + Kalshi) to surface
 * high-conviction capital moves with low/zero press coverage as first-class Dark Mover signals.
 */
export function findDarkMovers(markets, signals, options = {}) {
  const nowMs = options.nowMs !== undefined ? options.nowMs : Date.now();
  const limit = options.limit !== undefined ? options.limit : 8;
  const minConviction = options.minConviction !== undefined ? options.minConviction : 48;
  const maxPressCoverage = options.maxPressCoverage !== undefined ? options.maxPressCoverage : 35;
  const minAbs24h = options.minAbs24h !== undefined ? options.minAbs24h : 6;
  const minAbs1h = options.minAbs1h !== undefined ? options.minAbs1h : 3;

  const sigIndex = buildSignalCoverageIndex(signals || []);
  const candidates = [];

  for (const rawEntry of markets || []) {
    const raw = rawEntry && rawEntry.market ? rawEntry.market : rawEntry;
    const m = raw && raw.yesProb !== undefined ? normalizeMarket(raw) : null;
    if (!m || !m.question || !isLiveOutcome(m, nowMs)) continue;
    if (isNoisyMarket(m, options.marketOptions)) continue;

    // Require an actual directional repricing move (not just high static volume)
    const abs1h = m.change1h !== null ? Math.abs(m.change1h) : 0;
    const abs24h = m.change24h !== null ? Math.abs(m.change24h) : 0;
    if (abs1h < minAbs1h && abs24h < minAbs24h) continue;

    // Skip already-closed markets
    const urg = computeUrgency(m.closeTime, nowMs);
    if (urg.hoursToClose !== null && urg.hoursToClose <= 0) continue;

    const conviction = computeCapitalConviction(m, null);
    if (conviction < minConviction) continue;

    const { pressCoverage, adjacentSignals } = measureMarketPressCoverage(m, sigIndex);
    if (pressCoverage > maxPressCoverage) continue;

    const id = "dark-mover:" + m.venue + ":" + m.id;
    const direction = (m.change1h !== null ? m.change1h : m.change24h || 0) >= 0 ? "yes-leaning" : "no-leaning";
    const syntheticMatch = {
      signalId: id,
      venuesMatched: [m.venue],
      topScore: 99,
      matches: [
        {
          venue: m.venue,
          market: m,
          correlationScore: 99,
          strength: "High",
          matchedTerms: (m.entities || []).slice(0, 3),
          alignment: "Divergent",
          direction,
          rationale: "",
        },
      ],
      polymarket: null,
      kalshi: null,
      crossVenue: null,
      spread: null,
    };
    if (m.venue === "polymarket") syntheticMatch.polymarket = syntheticMatch.matches[0];
    else if (m.venue === "kalshi") syntheticMatch.kalshi = syntheticMatch.matches[0];

    const draftSignal = {
      id,
      isDarkMover: true,
      title: m.question || m.eventTitle,
      category: mapMarketCategoryToDesk(m.category),
      source: m.venue === "polymarket" ? "Polymarket (Dark Mover)" : "Kalshi (Dark Mover)",
      sourceId: m.venue === "polymarket" ? "polymarket_dark_mover" : "kalshi_dark_mover",
      url: m.url,
      timestamp: new Date(nowMs).toISOString(),
      predictionMarkets: syntheticMatch,
      adjacentSignals,
    };

    const tension = computeTensionProfile(draftSignal, syntheticMatch, { nowMs });
    syntheticMatch.matches[0].rationale = tension.thesis;

    const venueLabel = m.venue === "polymarket" ? "Polymarket" : "Kalshi";
    const pct = Math.round(m.yesProb * 100);
    const moveVal = m.change1h !== null && Math.abs(m.change1h) >= 2 ? m.change1h : m.change24h;
    const moveWindow = m.change1h !== null && Math.abs(m.change1h) >= 2 ? "1h" : "24h";

    const wrapped = {
      ...draftSignal,
      summary:
        venueLabel +
        " odds moved " +
        formatSignedCents(moveVal) +
        " (" +
        moveWindow +
        ") to " +
        pct +
        "% YES on " +
        formatUsdCompact(m.volume24h) +
        " 24h volume with no matching headlines.",
      soundByte: tension.thesis,
      signalScore: tension.tensionScore,
      score: Math.round((tension.tensionScore / 100) * 1000) / 1000,
      metrics: {
        yesProb: m.yesProb,
        change1h: m.change1h,
        change24h: m.change24h,
        volume24h: m.volume24h,
        liquidity: m.liquidity,
        pressCoverage,
      },
      tags: Array.from(new Set([...(m.tags || []), "dark-mover", m.venue])),
      tension,
    };

    candidates.push({
      key: eventDedupKey(m),
      wrapped,
      tensionScore: tension.tensionScore,
      conviction,
      volume24h: m.volume24h,
    });
  }

  candidates.sort(
    (a, b) =>
      b.tensionScore - a.tensionScore ||
      b.conviction - a.conviction ||
      b.volume24h - a.volume24h ||
      a.wrapped.id.localeCompare(b.wrapped.id),
  );

  // Deduplicate by eventTitle / normalized event key
  const deduped = [];
  const seenEvents = new Set();
  for (const c of candidates) {
    if (seenEvents.has(c.key)) continue;
    seenEvents.add(c.key);
    deduped.push(c.wrapped);
    if (deduped.length >= limit) break;
  }

  return deduped;
}

// ---------------------------------------------------------------------------
// 5. Batch Enrichment
// ---------------------------------------------------------------------------

/**
 * Attaches item.tension to every signal (non-destructively), discovers Dark Movers,
 * and returns sorted topTensions + regime counts.
 */
export function enrichSignalsWithTension(signals, markets, options = {}) {
  const nowMs = options.nowMs !== undefined ? options.nowMs : Date.now();
  const getMarketMatch = typeof options.getMarketMatch === "function" ? options.getMarketMatch : null;
  const list = Array.isArray(signals) ? signals : [];

  let unpricedShocks = 0;
  let venueFractures = 0;
  const faultLines = [];

  for (const sig of list) {
    if (!sig || typeof sig !== "object") continue;
    const match = getMarketMatch ? getMarketMatch(sig) : sig.predictionMarkets || null;
    if (getMarketMatch) sig.predictionMarkets = match;
    const tension = computeTensionProfile(sig, match, { nowMs });
    sig.tension = tension;
    if (tension.isFaultLine) {
      faultLines.push(sig);
      if (tension.regime === "unpriced_shock") unpricedShocks++;
      else if (tension.regime === "venue_fracture") venueFractures++;
    }
  }

  const darkMovers = findDarkMovers(markets, list, { ...options, nowMs });
  for (const dm of darkMovers) {
    faultLines.push(dm);
  }

  faultLines.sort(
    (a, b) =>
      (b.tension ? b.tension.tensionScore : 0) - (a.tension ? a.tension.tensionScore : 0) ||
      (b.tension ? b.tension.capitalConviction : 0) - (a.tension ? a.tension.capitalConviction : 0) ||
      String(a.id || "").localeCompare(String(b.id || "")),
  );

  const darkMoverCount = darkMovers.length;
  const totalFaultLines = darkMoverCount + unpricedShocks + venueFractures;

  return {
    signals: list,
    darkMovers,
    topTensions: faultLines,
    counts: {
      darkMovers: darkMoverCount,
      unpricedShocks,
      venueFractures,
      totalFaultLines,
    },
  };
}

// ---------------------------------------------------------------------------
// 6. Lazy CLOB Intraday Sparklines (5-min TTL in-memory cache)
// ---------------------------------------------------------------------------

const SPARKLINE_CACHE_TTL_MS = 5 * 60 * 1000;
const sparklineCache = new Map();

export function clearSparklineCache() {
  sparklineCache.clear();
}

/**
 * Lazily fetches intraday price history for a Polymarket YES CLOB token.
 * Cached in-memory for 5 minutes; gracefully returns null on timeout/CORS/network error.
 */
export async function fetchClobSparkline(clobTokenId, options = {}) {
  const tokenId = typeof clobTokenId === "string" ? clobTokenId.trim() : "";
  if (!tokenId) return null;

  const nowMs = options.nowMs !== undefined ? options.nowMs : Date.now();
  const interval = options.interval || "1d";
  const fidelity = options.fidelity !== undefined ? options.fidelity : 60;
  const cacheKey = tokenId + "::" + interval + "::" + fidelity;

  if (!options.bypassCache) {
    const cached = sparklineCache.get(cacheKey);
    if (cached && nowMs - cached.fetchedAt < SPARKLINE_CACHE_TTL_MS) {
      return cached.value;
    }
  }

  const fetchImpl = options.fetch || (typeof fetch === "function" ? fetch : null);
  if (!fetchImpl) return null;

  const timeoutMs = options.timeoutMs !== undefined ? options.timeoutMs : 4000;
  const url =
    "https://clob.polymarket.com/prices-history?market=" +
    encodeURIComponent(tokenId) +
    "&interval=" +
    encodeURIComponent(String(interval)) +
    "&fidelity=" +
    encodeURIComponent(String(fidelity));

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: controller ? controller.signal : undefined,
    });
    if (!res || !res.ok) return null;
    const data = await res.json();
    const rawHistory = data && Array.isArray(data.history) ? data.history : null;
    if (!rawHistory || rawHistory.length === 0) return null;

    const points = [];
    for (const row of rawHistory) {
      if (!row || typeof row !== "object") continue;
      const t = Number(row.t);
      const p = Number(row.p);
      if (!Number.isFinite(t) || !Number.isFinite(p)) continue;
      points.push({ t, p: clamp(p, 0, 1) });
    }
    if (points.length === 0) return null;

    points.sort((a, b) => a.t - b.t);
    let minP = points[0].p;
    let maxP = points[0].p;
    for (const pt of points) {
      if (pt.p < minP) minP = pt.p;
      if (pt.p > maxP) maxP = pt.p;
    }
    const deltaPts = Math.round((points[points.length - 1].p - points[0].p) * 1000) / 10;

    const value = {
      tokenId,
      points,
      minP: Math.round(minP * 10000) / 10000,
      maxP: Math.round(maxP * 10000) / 10000,
      deltaPts,
    };

    sparklineCache.set(cacheKey, { fetchedAt: nowMs, value });
    return value;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
