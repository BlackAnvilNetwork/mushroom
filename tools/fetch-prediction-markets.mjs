#!/usr/bin/env node
/**
 * Fetches live active prediction markets from Polymarket (Gamma API) and
 * Kalshi (Public Trade API v2), normalizes them into Mushroom unified schema,
 * and writes data/prediction-markets.json.
 * Zero external dependencies — Node 20+ native fetch.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, "../data/prediction-markets.json");
const POLY_BASE = "https://gamma-api.polymarket.com";
const KALSHI_BASE = "https://api.elections.kalshi.com/trade-api/v2";
const KALSHI_HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36" };

function num(v, fallback = 0) {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function clampProb(p) {
  if (!Number.isFinite(p)) return null;
  return Math.round(Math.max(0, Math.min(1, p)) * 10000) / 10000;
}
function parseJsonArray(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") { try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; } }
  return [];
}
function isSportsOrEsports(text) {
  return /\b(vs\.?|o\/u\s+\d|spread:|counter-strike|dota 2|league of legends|valorant|esl |nfl|nba|mlb|nhl|cfb|ufc|epl|ucl|soccer|tennis|super bowl|world series|bundesliga|serie a|la liga|premier league|fc |cf |bo3|bo5|map \d winner|game \d winner|champions league)\b/i.test(text);
}
function normalizeCategory(rawCat, tags = []) {
  const hay = [rawCat || "", ...tags].join(" ").toLowerCase();
  if (isSportsOrEsports(hay) || /\b(sports|esports|football|basketball|baseball|hockey|golf|f1)\b/.test(hay)) return "Sports";
  if (/\b(fed|fomc|inflation|cpi|gdp|recession|economy|economics|interest rate|tariff|treasury|jobs|unemployment|macro)\b/.test(hay)) return "Economics";
  if (/\b(crypto|bitcoin|btc|ethereum|eth|solana|sol|defi|blockchain|stablecoin|xrp|doge|coinbase|hyperliquid)\b/.test(hay)) return "Crypto";
  if (/\b(ai|artificial intelligence|openai|anthropic|nvidia|tech|technology|science|space|spacex|apple|google|meta|microsoft|tesla|semiconductor|cyber|fda)\b/.test(hay)) return "Tech & AI";
  if (/\b(geopolitics|world|war|ukraine|russia|china|taiwan|iran|israel|gaza|nato|middle east|foreign|eu|europe|syria|cuba|venezuela)\b/.test(hay)) return "Geopolitics";
  if (/\b(politics|election|president|congress|senate|trump|biden|white house|government|policy|supreme court|legislation|shutdown)\b/.test(hay)) return "Politics";
  if (/\b(business|companies|financials|finance|stocks|markets|earnings|ipo|s&p|nasdaq|oil|gold|commodities|energy)\b/.test(hay)) return "Business & Markets";
  if (/\b(climate|weather|hurricane|earthquake|temperature|environment)\b/.test(hay)) return "Climate & Earth";
  return rawCat || "General";
}
function extractEntities(text) {
  const entities = new Set();
  const matches = String(text || "").match(/\b[A-Z][A-Za-z0-9&'.-]{1,}(?:\s+[A-Z][A-Za-z0-9&'.-]{1,}){0,3}\b/g) || [];
  const skip = new Set(["Will","The","This","That","Before","After","Between","During","What","Who","When","Where","Which","How","Does","Has","Have","Are","Was","Were","Yes","No","More","Less","Above","Below","Over","Under","January","February","March","April","May","June","July","August","September","October","November","December"]);
  for (const m of matches) {
    const cleaned = m.trim().replace(/[?.!,;:]+$/, "").replace(/^(?:Will|Does|Has|Have|Can|Is|Are|By|In|On|At|For|From|The)\s+/, "");
    if (cleaned.length >= 2 && !skip.has(cleaned)) entities.add(cleaned);
  }
  return Array.from(entities).slice(0, 14);
}

async function fetchPolymarket() {
  const allEvents = new Map();
  const urls = [
    POLY_BASE + "/events?active=true&closed=false&limit=100&offset=0&order=volume24hr&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=100&offset=100&order=volume24hr&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=100&offset=0&order=volume&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=80&tag_slug=politics&order=volume24hr&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=80&tag_slug=crypto&order=volume24hr&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=80&tag_slug=economics&order=volume24hr&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=80&tag_slug=tech&order=volume24hr&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=80&tag_slug=geopolitics&order=volume24hr&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=80&tag_slug=finance&order=volume24hr&ascending=false",
    POLY_BASE + "/events?active=true&closed=false&limit=80&tag_slug=business&order=volume24hr&ascending=false",
  ];
  const responses = await Promise.all(urls.map((u) => fetch(u, { headers: { Accept: "application/json" } }).then((r) => (r.ok ? r.json() : [])).catch(() => [])));
  for (const list of responses) {
    if (!Array.isArray(list)) continue;
    for (const ev of list) if (ev && ev.id && !allEvents.has(String(ev.id))) allEvents.set(String(ev.id), ev);
  }
  const markets = [];
  const seen = new Set();
  for (const ev of allEvents.values()) {
    const tags = (ev.tags || []).map((t) => String(t.label || t.slug || "").trim()).filter(Boolean);
    const eventTitle = String(ev.title || "").trim();
    const eventSlug = String(ev.slug || "").trim();
    const activeSub = (Array.isArray(ev.markets) ? ev.markets : [])
      .filter((m) => m && m.active !== false && m.closed !== true && !m.archived)
      .sort((a, b) => num(b.volume24hr, 0) - num(a.volume24hr, 0) || num(b.volumeNum, 0) - num(a.volumeNum, 0))
      .slice(0, 4);
    for (const m of activeSub) {
      const id = String(m.id || m.conditionId || "");
      if (!id || seen.has(id)) continue;
      const question = String(m.question || eventTitle).trim();
      const cat = normalizeCategory(ev.category || tags[0] || "", [...tags, question, eventTitle]);
      if (cat === "Sports" || isSportsOrEsports(question + " " + eventTitle)) continue;
      const outcomes = parseJsonArray(m.outcomes);
      const prices = parseJsonArray(m.outcomePrices).map((x) => num(x, NaN));
      let yesProb = null;
      if (outcomes.length >= 2 && prices.length >= 2 && Number.isFinite(prices[0])) {
        const yesIdx = outcomes.findIndex((o) => String(o).toLowerCase() === "yes");
        yesProb = clampProb(yesIdx >= 0 ? prices[yesIdx] : prices[0]);
      } else if (Number.isFinite(num(m.lastTradePrice, NaN))) {
        yesProb = clampProb(num(m.lastTradePrice));
      }
      if (yesProb === null) continue;
      const vol24 = num(m.volume24hr, 0);
      const totalVol = num(m.volumeNum !== undefined ? m.volumeNum : m.volume, 0);
      const liq = num(m.liquidityNum !== undefined ? m.liquidityNum : m.liquidity, 0);
      if (liq < 100 && vol24 < 100 && totalVol < 1000) continue;
      const rawChg = m.oneDayPriceChange !== undefined && m.oneDayPriceChange !== null ? num(m.oneDayPriceChange, null) : null;
      seen.add(id);
      markets.push({
        venue: "polymarket", id, ticker: String(m.slug || eventSlug || id), question, eventTitle,
        yesProb, noProb: clampProb(1 - yesProb),
        change24h: rawChg !== null && Number.isFinite(rawChg) ? Math.round(rawChg * 1000) / 10 : null,
        volume24h: Math.round(vol24), totalVolume: Math.round(totalVol), liquidity: Math.round(liq),
        closeTime: m.endDate || ev.endDate || null,
        url: eventSlug ? "https://polymarket.com/event/" + eventSlug : "https://polymarket.com/",
        category: cat, tags: tags.slice(0, 6), entities: extractEntities(question + " " + eventTitle),
      });
    }
  }
  return { eventsFetched: allEvents.size, markets };
}

async function fetchKalshi() {
  // 1. Discover flagship high-signal series from /series (Fed, Macro, Crypto, AI/Tech, Geopolitics, Politics)
  const seriesRes = await fetch(KALSHI_BASE + "/series?limit=100", { headers: KALSHI_HEADERS }).then((r) => (r.ok ? r.json() : { series: [] })).catch(() => ({ series: [] }));
  const flagshipRe = /^(KXFED|KXCPI|KXGDP|KXRECSS|KXBTC|KXETH|KXSOL|KXINX|KXNASDAQ|KXTARIFF|KXOPENAI|KXANTHROPIC|KXAISCORE|KXCEONVDA|KXNVDA|KXSPACEX|KXTESLA|KXTRUMP|KXUKRAINE|KXRUSSIA|KXCHINA|KXTAIWAN|KXIRAN|KXISRAEL|KXSHUTDOWN|KXIPO|WTI|KXWTI|KXGOLD|KXFOMC|KXRATE|KXUNEMP|KXJOBS|KXSEC|KXSCOTUS|KXCRYPTO)/i;
  const targetSeries = (seriesRes.series || []).filter((s) => s && flagshipRe.test(String(s.ticker || ""))).map((s) => s.ticker).slice(0, 70);

  const allEvents = new Map();
  // Fetch flagship series in batches of 8
  for (let i = 0; i < targetSeries.length; i += 8) {
    const chunk = targetSeries.slice(i, i + 8);
    const batchRes = await Promise.all(chunk.map((st) =>
      fetch(KALSHI_BASE + "/events?status=open&with_nested_markets=true&limit=20&series_ticker=" + encodeURIComponent(st), { headers: KALSHI_HEADERS })
        .then((r) => (r.ok ? r.json() : { events: [] })).catch(() => ({ events: [] }))
    ));
    for (const d of batchRes) for (const ev of d.events || []) if (ev && ev.event_ticker) allEvents.set(ev.event_ticker, ev);
  }

  // 2. Also paginate general open events (6 pages = up to 1200 events)
  let cursor = "";
  for (let page = 0; page < 6; page++) {
    const u = new URL(KALSHI_BASE + "/events");
    u.searchParams.set("status", "open");
    u.searchParams.set("with_nested_markets", "true");
    u.searchParams.set("limit", "200");
    if (cursor) u.searchParams.set("cursor", cursor);
    const d = await fetch(u.toString(), { headers: KALSHI_HEADERS }).then((r) => (r.ok ? r.json() : { events: [] })).catch(() => ({ events: [] }));
    for (const ev of d.events || []) if (ev && ev.event_ticker) allEvents.set(ev.event_ticker, ev);
    cursor = d.cursor || "";
    if (!cursor) break;
  }

  const markets = [];
  const seen = new Set();
  for (const ev of allEvents.values()) {
    const evTicker = String(ev.event_ticker || "");
    if (evTicker.startsWith("KXMVE")) continue;
    const eventTitle = String(ev.title || "").trim();
    const rawCat = String(ev.category || "").trim();
    const activeSub = (Array.isArray(ev.markets) ? ev.markets : [])
      .filter((m) => m && (m.status === "active" || m.status === "open"))
      .sort((a, b) => num(b.volume_24h_fp, 0) - num(a.volume_24h_fp, 0) || num(b.volume_fp, 0) - num(a.volume_fp, 0))
      .slice(0, 4);
    for (const m of activeSub) {
      const ticker = String(m.ticker || "");
      if (!ticker || seen.has(ticker)) continue;
      const subTitle = String(m.yes_sub_title || m.subtitle || "").trim();
      let question = String(m.title || eventTitle).trim();
      if (subTitle && !question.toLowerCase().includes(subTitle.toLowerCase()) && subTitle.length < 40 && subTitle.toLowerCase() !== "yes") {
        question = question + " (" + subTitle + ")";
      }
      const cat = normalizeCategory(rawCat, [rawCat, question, eventTitle]);
      if (cat === "Sports" || isSportsOrEsports(question + " " + eventTitle)) continue;
      const bid = num(m.yes_bid_dollars, NaN);
      const ask = num(m.yes_ask_dollars, NaN);
      const last = num(m.last_price_dollars, NaN);
      const prev = num(m.previous_price_dollars, NaN);
      let yesProb = null;
      if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0 && ask - bid <= 0.25) yesProb = clampProb((bid + ask) / 2);
      else if (Number.isFinite(last) && last > 0 && last < 1) yesProb = clampProb(last);
      else if (Number.isFinite(bid) && Number.isFinite(ask) && (bid > 0 || ask < 1)) yesProb = clampProb((bid + ask) / 2);
      if (yesProb === null) continue;
      const vol24 = num(m.volume_24h_fp, 0);
      const totalVol = num(m.volume_fp, 0);
      const openInt = num(m.open_interest_fp, 0);
      const liq = Math.round(openInt > 0 ? openInt : num(m.yes_bid_size_fp, 0) + num(m.yes_ask_size_fp, 0));
      const seriesSlug = String(ev.series_ticker || evTicker.split("-")[0] || "").toLowerCase();
      seen.add(ticker);
      markets.push({
        venue: "kalshi", id: ticker, ticker, question, eventTitle,
        yesProb, noProb: clampProb(1 - yesProb),
        change24h: Number.isFinite(last) && Number.isFinite(prev) && prev > 0 ? Math.round((last - prev) * 1000) / 10 : null,
        volume24h: Math.round(vol24), totalVolume: Math.round(totalVol), liquidity: liq,
        closeTime: m.close_time || m.expected_expiration_time || null,
        url: seriesSlug ? "https://kalshi.com/markets/" + encodeURIComponent(seriesSlug) + "/" + encodeURIComponent(evTicker.toLowerCase()) : "https://kalshi.com/markets",
        category: cat, tags: [rawCat, ev.series_ticker].filter(Boolean), entities: extractEntities(question + " " + eventTitle),
      });
    }
  }
  return { eventsFetched: allEvents.size, flagshipSeriesScanned: targetSeries.length, markets };
}

async function main() {
  const [poly, kalshi] = await Promise.all([fetchPolymarket(), fetchKalshi()]);
  const scoreOrder = (a, b) => (b.volume24h - a.volume24h) || (b.totalVolume - a.totalVolume) || (b.liquidity - a.liquidity);
  const polySorted = poly.markets.sort(scoreOrder);
  const kalshiSorted = kalshi.markets.sort(scoreOrder);
  const polyKept = polySorted.slice(0, 500);
  const kalshiKept = kalshiSorted.filter((m) => m.volume24h > 0 || m.totalVolume >= 500 || m.liquidity >= 200).slice(0, 500);
  const allMarkets = [...polyKept, ...kalshiKept];
  const payload = {
    generated_at: new Date().toISOString(),
    venues: {
      polymarket: { api: POLY_BASE + "/events", cors: "Access-Control-Allow-Origin: * (live browser refresh supported)", eventsFetched: poly.eventsFetched, marketsTotalFetched: polySorted.length, marketsCount: polyKept.length },
      kalshi: { api: KALSHI_BASE + "/events", cors: "CloudFront 403 on cross-origin Origin header (Node seed refresh required; static JSON on GitHub Pages)", eventsFetched: kalshi.eventsFetched, flagshipSeriesScanned: kalshi.flagshipSeriesScanned, marketsTotalFetched: kalshiSorted.length, marketsCount: kalshiKept.length },
    },
    markets: allMarkets,
  };
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2));
  console.log("Wrote " + allMarkets.length + " markets (Poly " + polyKept.length + "/" + polySorted.length + " from " + poly.eventsFetched + " events; Kalshi " + kalshiKept.length + "/" + kalshiSorted.length + " from " + kalshi.eventsFetched + " events + " + kalshi.flagshipSeriesScanned + " flagship series)");
  console.log("Top 8 Kalshi by 24h vol:");
  for (const m of kalshiKept.slice(0, 8)) console.log("  $" + m.volume24h + " | " + Math.round(m.yesProb*100) + "% | [" + m.category + "] " + m.question);
}
main().catch((e) => { console.error(e); process.exit(1); });
