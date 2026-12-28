/** Measured tab: "Crypto and market movers" market terminal.
 *  Featured 7D price chart + sortable price board + market-cap heatmap.
 *  Data: CoinGecko markets signals (price, 24h %, market cap, volume, 24h high/low, 7d sparkline).
 *  Zero dependencies; pure SVG/HTML strings plus delegated events from mountMeasured(). */

import { esc } from "./util.js";

const LIQUID_JUNK = /HELOC|WRAPPED|STABLE|USD[TC]|USDE|DAI|FDUSD|TUSD|PYUSD|USDS|EURC/;
const STABLE_EXTRA = new Set(["RLUSD", "USDG", "USYC", "BUIDL", "USDY", "EURSAFO", "USDS", "PYUSD", "FDUSD", "TUSD", "USDE", "USD1", "EURC"]);
const PAGE = 12;
const DAY = 24 * 60 * 60 * 1000;

const ui = {
  view: "board",
  sort: "cap",
  expanded: false,
  selected: null,
};

function num(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function isStable(symbol, name) {
  if (STABLE_EXTRA.has(symbol)) return true;
  return /\b(usd|dollar)\b/i.test(name);
}

/** Spot price with exchange-style precision. */
export function fmtPrice(value) {
  const n = num(value);
  if (n == null) return "—";
  const abs = Math.abs(n);
  let digits = 2;
  if (abs >= 10000) digits = 0;
  else if (abs >= 1000) digits = 2;
  else if (abs >= 1) digits = 2;
  else if (abs >= 0.1) digits = 4;
  else if (abs >= 0.01) digits = 5;
  else if (abs >= 0.0001) digits = 6;
  else digits = 8;
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtAxisPrice(value) {
  const n = num(value);
  if (n == null) return "";
  const abs = Math.abs(n);
  if (abs >= 1000) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (abs >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 0.01) return "$" + n.toFixed(4);
  return "$" + n.toPrecision(3);
}

export function fmtBig(value) {
  const n = num(value);
  if (n == null) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e12) return "$" + (n / 1e12).toFixed(2) + "T";
  if (abs >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
  return "$" + n.toFixed(0);
}

export function fmtMove(value, digits = 2) {
  const n = num(value);
  if (n == null) return "—";
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return sign + Math.abs(n).toFixed(digits) + "%";
}

function tone(value) {
  if (value > 0.005) return "up";
  if (value < -0.005) return "down";
  return "flat";
}

function arrow(value) {
  if (value > 0.005) return "▲";
  if (value < -0.005) return "▼";
  return "•";
}

function hashSeed(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let s = seed || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/** Fallback curve when no sparkline is stored (older seed / cached pulls):
 *  deterministic path from the 24h open through the 24h low/high to the spot price. */
export function synthesizeSeries(coin, points = 48) {
  const price = coin.price;
  if (!(price > 0)) return [];
  const change = num(coin.change) ?? 0;
  const open = price / (1 + change / 100) || price;
  const hi = coin.high24h > 0 ? Math.max(coin.high24h, price, open) : Math.max(price, open) * 1.006;
  const lo = coin.low24h > 0 ? Math.min(coin.low24h, price, open) : Math.min(price, open) * 0.994;
  const rand = rng(hashSeed(coin.symbol));
  const anchors = change >= 0 ? [open, lo, hi, price] : [open, hi, lo, price];
  const out = [];
  for (let i = 0; i < points; i += 1) {
    const t = (i / (points - 1)) * (anchors.length - 1);
    const seg = Math.min(anchors.length - 2, Math.floor(t));
    const f = t - seg;
    const eased = f * f * (3 - 2 * f);
    const base = anchors[seg] + (anchors[seg + 1] - anchors[seg]) * eased;
    const noise = i === 0 || i === points - 1 ? 0 : (rand() - 0.5) * (hi - lo) * 0.22;
    out.push(Math.min(hi, Math.max(lo, base + noise)));
  }
  out[0] = open;
  out[points - 1] = price;
  return out;
}

/** Collect the liquid CoinGecko universe used by the Measured movers panel (>$2B, ex-stables filter kept from stats.js). */
export function collectCryptoCoins(signals) {
  const seen = new Set();
  const rows = [];
  for (const signal of Array.isArray(signals) ? signals : []) {
    if (signal?.sourceId !== "coingecko_markets") continue;
    const m = signal.metrics || {};
    const symbol = String(m.symbol || "").toUpperCase();
    const change = num(m.change_pct);
    const cap = num(m.market_cap);
    if (!symbol || change == null || seen.has(symbol)) continue;
    if (LIQUID_JUNK.test(symbol) || LIQUID_JUNK.test(String(signal.title || "").toUpperCase())) continue;
    if ((cap || 0) < 2e9) continue;
    seen.add(symbol);
    const price = num(m.price_usd);
    const spark = Array.isArray(m.spark_7d) ? m.spark_7d.map(num).filter((v) => v > 0) : [];
    const coin = {
      symbol,
      name: signal.title || symbol,
      change,
      price,
      marketCap: cap,
      volume: num(m.volume_usd),
      high24h: num(m.high_24h),
      low24h: num(m.low_24h),
      change1h: num(m.change_1h),
      change7d: num(m.change_7d),
      rank: num(m.rank),
      href: /^https?:\/\//i.test(String(signal.url || "")) ? signal.url : "",
      endTime: Date.parse(signal.timestamp || signal.fetchedAt) || Date.now(),
      stable: isStable(symbol, signal.title || ""),
      real: spark.length >= 2,
    };
    if (spark.length >= 2) {
      // Align the stored curve's tail with the displayed spot price.
      const tail = spark[spark.length - 1];
      coin.series = price > 0 && tail > 0 ? spark.map((v) => (v * price) / tail) : spark;
      coin.seriesDays = 7;
    } else {
      coin.series = synthesizeSeries(coin);
      coin.seriesDays = 1;
      coin.real = false;
    }
    if (coin.series.length >= 2 && coin.change7d == null && coin.seriesDays === 7) {
      coin.change7d = (coin.series[coin.series.length - 1] / coin.series[0] - 1) * 100;
    }
    rows.push(coin);
  }
  rows.sort((a, b) => (b.marketCap || 0) - (a.marketCap || 0));
  rows.forEach((coin, index) => {
    coin.capRank = index + 1;
  });
  return rows;
}

function sortedCoins(coins, sort) {
  const list = [...coins];
  if (sort === "movers") list.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  else if (sort === "gainers") list.sort((a, b) => b.change - a.change);
  else if (sort === "losers") list.sort((a, b) => a.change - b.change);
  else list.sort((a, b) => (b.marketCap || 0) - (a.marketCap || 0));
  return list;
}

function defaultSelection(coins) {
  return coins.find((c) => c.symbol === "BTC") || coins[0] || null;
}

function selectedCoin(coins) {
  return coins.find((c) => c.symbol === ui.selected) || defaultSelection(coins);
}

/* ---------- sparklines ---------- */

function sparkSvg(coin, width = 96, height = 30) {
  const series = coin.series || [];
  if (series.length < 2) return "";
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || Math.abs(max) * 0.01 || 1;
  const pad = 3;
  const pts = series.map((v, i) => {
    const x = pad + (i / (series.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (v - min) / span) * (height - pad * 2);
    return [x, y];
  });
  const dir = series[series.length - 1] >= series[0] ? "up" : "down";
  const line = pts.map(([x, y]) => x.toFixed(1) + "," + y.toFixed(1)).join(" ");
  const area = pad + "," + height + " " + line + " " + (width - pad) + "," + height;
  return '<svg class="cmc-spark ' + dir + '" viewBox="0 0 ' + width + " " + height + '" width="' + width + '" height="' + height + '" aria-hidden="true" focusable="false">' +
    '<polygon class="cmc-spark-fill" points="' + area + '"></polygon>' +
    '<polyline class="cmc-spark-line" points="' + line + '"></polyline></svg>';
}

/* ---------- featured price chart ---------- */

function niceTicks(min, max, count = 4) {
  const span = max - min || Math.abs(max) * 0.01 || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : norm >= 1 ? 1 : 0.5) * mag * (norm < 1 ? 1 : 1);
  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 1e-6; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

function fmtStamp(ms, withTime = true) {
  const d = new Date(ms);
  const day = d.toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (!withTime) return day;
  return day + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0") + " UTC";
}

function featuredChart(coin, mobile = false) {
  const series = coin.series || [];
  const W = mobile ? 400 : 760;
  const H = mobile ? 250 : 300;
  const L = mobile ? 58 : 66;
  const R = mobile ? 10 : 18;
  const T = mobile ? 22 : 18;
  const B = 30;
  const iw = W - L - R;
  const ih = H - T - B;
  let min = Math.min(...series);
  let max = Math.max(...series);
  const open = series[0];
  min = Math.min(min, open);
  max = Math.max(max, open);
  const padY = (max - min || max * 0.01 || 1) * 0.08;
  min -= padY;
  max += padY;
  const x = (i) => L + (i / (series.length - 1)) * iw;
  const y = (v) => T + (1 - (v - min) / (max - min)) * ih;
  const pts = series.map((v, i) => [x(i), y(v)]);
  const dir = series[series.length - 1] >= open ? "up" : "down";
  const line = pts.map(([px, py]) => px.toFixed(1) + "," + py.toFixed(1)).join(" ");
  const area = L + "," + (T + ih) + " " + line + " " + (L + iw) + "," + (T + ih);
  const ticks = niceTicks(min, max, 4);
  const grid = ticks
    .map((t) => {
      const gy = y(t).toFixed(1);
      return '<line class="cmc-grid" x1="' + L + '" y1="' + gy + '" x2="' + (L + iw) + '" y2="' + gy + '"></line>' +
        '<text class="cmc-axis cmc-axis-y" x="' + (L - 8) + '" y="' + gy + '" text-anchor="end" dominant-baseline="middle">' + esc(fmtAxisPrice(t)) + "</text>";
    })
    .join("");
  const days = coin.seriesDays || 7;
  const end = coin.endTime;
  const start = end - days * DAY;
  const xTicks = [];
  const nX = mobile ? 4 : 5;
  for (let k = 0; k < nX; k += 1) {
    const f = k / (nX - 1);
    const tx = L + f * iw;
    const label = k === nX - 1 ? "Now" : fmtStamp(start + f * (end - start), days < 7);
    const anchor = k === 0 ? "start" : k === nX - 1 ? "end" : "middle";
    xTicks.push('<text class="cmc-axis" x="' + tx.toFixed(1) + '" y="' + (H - 9) + '" text-anchor="' + anchor + '">' + esc(label) + "</text>");
  }
  let hiIdx = 0;
  let loIdx = 0;
  series.forEach((v, i) => {
    if (v > series[hiIdx]) hiIdx = i;
    if (v < series[loIdx]) loIdx = i;
  });
  const marker = (idx, kind) => {
    const [mx, my] = pts[idx];
    const above = kind === "high";
    const anchor = mx < L + 50 ? "start" : mx > L + iw - 50 ? "end" : "middle";
    const ly = above ? Math.max(T + 9, my - 9) : Math.min(T + ih - 3, my + 16);
    return '<circle class="cmc-mark ' + kind + '" cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="3.2"></circle>' +
      '<text class="cmc-mark-label ' + kind + '" x="' + mx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + anchor + '">' +
      (above ? "H " : "L ") + esc(fmtPrice(series[idx])) + "</text>";
  };
  const openY = y(open).toFixed(1);
  const [lx, ly] = pts[pts.length - 1];
  const gid = "cmcGrad-" + coin.symbol.replace(/[^A-Z0-9]/g, "");
  const stamps = series.map((_, i) => start + (i / (series.length - 1)) * (end - start));
  const payload = esc(JSON.stringify({
    L, R, T, W, H, iw,
    pts: pts.map(([px, py]) => [Number(px.toFixed(1)), Number(py.toFixed(1))]),
    prices: series.map((v) => Number(v.toPrecision(8))),
    stamps,
    symbol: coin.symbol,
  }));
  const periodLabel = days === 7 ? "7D" : "24H";
  return '<div class="cmc-plot' + (mobile ? " is-mobile" : "") + '" data-cmc-plot="' + payload + '">' +
    '<svg class="cmc-svg ' + dir + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(coin.name + " " + periodLabel + " price chart") + '">' +
    "<defs><linearGradient id=\"" + gid + "\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\">" +
    '<stop class="cmc-grad-top" offset="0"></stop><stop class="cmc-grad-bottom" offset="1"></stop></linearGradient></defs>' +
    grid +
    '<line class="cmc-open" x1="' + L + '" y1="' + openY + '" x2="' + (L + iw) + '" y2="' + openY + '"></line>' +
    '<text class="cmc-open-label" x="' + (L + iw - 4) + '" y="' + (Number(openY) - 5).toFixed(1) + '" text-anchor="end">' + periodLabel + " open " + esc(fmtPrice(open)) + "</text>" +
    '<polygon class="cmc-area" points="' + area + '" style="fill:url(#' + gid + ')"></polygon>' +
    '<polyline class="cmc-line" points="' + line + '"></polyline>' +
    marker(hiIdx, "high") +
    marker(loIdx, "low") +
    '<circle class="cmc-last-halo" cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="7"></circle>' +
    '<circle class="cmc-last" cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="3.6"></circle>' +
    xTicks.join("") +
    '<g class="cmc-cross" hidden><line class="cmc-cross-x" y1="' + T + '" y2="' + (T + ih) + '"></line><line class="cmc-cross-y" x1="' + L + '" x2="' + (L + iw) + '"></line><circle class="cmc-cross-dot" r="4.5"></circle></g>' +
    '<rect class="cmc-hover" x="' + L + '" y="' + T + '" width="' + iw + '" height="' + ih + '"></rect>' +
    "</svg>" +
    '<div class="cmc-tip" hidden></div>' +
    "</div>";
}

function rangeBar(coin) {
  const lo = coin.low24h;
  const hi = coin.high24h;
  if (!(lo > 0) || !(hi > 0) || !(coin.price > 0) || hi <= lo) return "";
  const pos = Math.max(0, Math.min(1, (coin.price - lo) / (hi - lo)));
  return '<div class="cmc-range" aria-label="24h range">' +
    '<div class="cmc-range-labels"><span>' + esc(fmtPrice(lo)) + '</span><span class="cmc-range-title">24h range</span><span>' + esc(fmtPrice(hi)) + "</span></div>" +
    '<div class="cmc-range-track"><span class="cmc-range-dot" style="left:' + (pos * 100).toFixed(1) + '%"></span></div>' +
    "</div>";
}

function miniRange(coin) {
  const lo = coin.low24h;
  const hi = coin.high24h;
  if (!(lo > 0) || !(hi > 0) || !(coin.price > 0) || hi <= lo) return '<span class="cmc-muted">—</span>';
  const pos = Math.max(0, Math.min(1, (coin.price - lo) / (hi - lo)));
  return '<span class="cmc-mini-range" title="24h low ' + esc(fmtPrice(lo)) + " · high " + esc(fmtPrice(hi)) + '">' +
    '<span class="cmc-mini-track"><span class="cmc-range-dot" style="left:' + (pos * 100).toFixed(1) + '%"></span></span></span>';
}

function badge(coin, size = "") {
  return '<span class="cmc-badge ' + size + '" aria-hidden="true">' + esc(coin.symbol.slice(0, 5)) + "</span>";
}

function featured(coin, mobile = false) {
  const t = tone(coin.change);
  const days = coin.seriesDays || 7;
  const seriesChange = coin.series.length >= 2 ? (coin.series[coin.series.length - 1] / coin.series[0] - 1) * 100 : null;
  const period = days === 7 ? coin.change7d ?? seriesChange : seriesChange;
  const stats = [
    ["Market cap", fmtBig(coin.marketCap)],
    ["24h volume", fmtBig(coin.volume)],
    ["24h high", coin.high24h ? fmtPrice(coin.high24h) : "—"],
    ["24h low", coin.low24h ? fmtPrice(coin.low24h) : "—"],
  ];
  return '<div class="cmc-feature">' +
    '<div class="cmc-quote">' +
      '<div class="cmc-quote-id">' + badge(coin, "lg") +
        '<div><div class="cmc-quote-name">' + esc(coin.name) + '</div><div class="cmc-quote-sub">' + esc(coin.symbol) + " · USD" + (coin.capRank ? " · #" + coin.capRank + " by mcap" : "") + "</div></div>" +
      "</div>" +
      '<div class="cmc-quote-price">' + esc(fmtPrice(coin.price)) + "</div>" +
      '<div class="cmc-quote-moves">' +
        '<span class="cmc-pill ' + t + '">' + arrow(coin.change) + " " + esc(fmtMove(coin.change)) + ' <small>24h</small></span>' +
        (period != null ? '<span class="cmc-pill ghost ' + tone(period) + '">' + arrow(period) + " " + esc(fmtMove(period)) + " <small>" + (days === 7 ? "7d" : "24h") + "</small></span>" : "") +
      "</div>" +
      rangeBar(coin) +
      '<dl class="cmc-stats">' + stats.map(([k, v]) => "<div><dt>" + k + "</dt><dd>" + esc(v) + "</dd></div>").join("") + "</dl>" +
    "</div>" +
    '<div class="cmc-chart">' +
      '<div class="cmc-chart-head"><span class="cmc-chart-title">' + esc(coin.symbol) + "/USD · " + (days === 7 ? "7 day" : "24 hour") + " price</span>" +
      '<span class="cmc-chart-src">' + (coin.real ? "CoinGecko hourly" : "Estimated from 24h open/high/low") + "</span></div>" +
      featuredChart(coin, mobile) +
    "</div>" +
  "</div>";
}

/* ---------- board ---------- */

const SORTS = [
  ["cap", "Market Cap"],
  ["movers", "Top Movers"],
  ["gainers", "Gainers"],
  ["losers", "Losers"],
];

function board(coins, selected) {
  const list = sortedCoins(coins, ui.sort);
  const shown = ui.expanded ? list : list.slice(0, PAGE);
  const rows = shown
    .map((coin) => {
      const t = tone(coin.change);
      const sel = coin.symbol === selected.symbol;
      return '<tr class="cmc-row' + (sel ? " is-selected" : "") + '" data-cmc-select="' + esc(coin.symbol) + '" tabindex="0" aria-selected="' + sel + '">' +
        '<td class="cmc-c-rank">' + coin.capRank + "</td>" +
        '<td class="cmc-c-asset"><span class="cmc-asset">' + badge(coin) + '<span class="cmc-asset-text"><strong>' + esc(coin.symbol) + "</strong><small>" + esc(coin.name) + "</small></span></span></td>" +
        '<td class="cmc-c-price num">' + esc(fmtPrice(coin.price)) + "</td>" +
        '<td class="cmc-c-move num"><span class="cmc-pill sm ' + t + '">' + arrow(coin.change) + " " + esc(fmtMove(coin.change)) + "</span></td>" +
        '<td class="cmc-c-trend">' + sparkSvg(coin) + "</td>" +
        '<td class="cmc-c-range">' + miniRange(coin) + "</td>" +
        '<td class="cmc-c-cap num">' + esc(fmtBig(coin.marketCap)) + "</td>" +
        '<td class="cmc-c-vol num">' + esc(fmtBig(coin.volume)) + "</td>" +
        "</tr>";
    })
    .join("");
  const more = list.length > PAGE
    ? '<button type="button" class="cmc-more" data-cmc-expand>' + (ui.expanded ? "Show top " + PAGE : "Show all " + list.length) + "</button>"
    : "";
  return '<div class="cmc-board">' +
    '<div class="cmc-board-head"><span class="cmc-board-title">Price board</span>' +
      '<div class="cmc-sorts" role="group" aria-label="Sort price board">' +
        SORTS.map(([id, label]) => '<button type="button" class="cmc-sort' + (ui.sort === id ? " is-active" : "") + '" data-cmc-sort="' + id + '" aria-pressed="' + (ui.sort === id) + '">' + label + "</button>").join("") +
      "</div></div>" +
    '<div class="cmc-table-wrap"><table class="cmc-table">' +
      "<thead><tr>" +
        '<th class="cmc-c-rank">#</th><th class="cmc-c-asset">Asset</th><th class="cmc-c-price num">Price</th><th class="cmc-c-move num">24h %</th>' +
        '<th class="cmc-c-trend">7d trend</th><th class="cmc-c-range">24h range</th><th class="cmc-c-cap num">Market cap</th><th class="cmc-c-vol num">Volume 24h</th>' +
      "</tr></thead><tbody>" + rows + "</tbody></table></div>" +
    more +
  "</div>";
}

/* ---------- heatmap (squarified treemap) ---------- */

function squarify(items, x, y, w, h) {
  const out = [];
  const total = items.reduce((s, it) => s + it.value, 0);
  if (!(total > 0) || !(w > 0) || !(h > 0)) return out;
  const scale = (w * h) / total;
  const queue = items.map((it) => ({ ...it, area: it.value * scale }));
  let rx = x;
  let ry = y;
  let rw = w;
  let rh = h;
  const worst = (row, side) => {
    const sum = row.reduce((s, r) => s + r.area, 0);
    const mx = Math.max(...row.map((r) => r.area));
    const mn = Math.min(...row.map((r) => r.area));
    return Math.max((side * side * mx) / (sum * sum), (sum * sum) / (side * side * mn));
  };
  while (queue.length) {
    const side = Math.min(rw, rh);
    const row = [queue.shift()];
    while (queue.length && worst([...row, queue[0]], side) <= worst(row, side)) row.push(queue.shift());
    const sum = row.reduce((s, r) => s + r.area, 0);
    if (rw >= rh) {
      const colW = sum / rh;
      let cy = ry;
      for (const r of row) {
        const rh2 = r.area / colW;
        out.push({ ...r, x: rx, y: cy, w: colW, h: rh2 });
        cy += rh2;
      }
      rx += colW;
      rw -= colW;
    } else {
      const rowH = sum / rw;
      let cx = rx;
      for (const r of row) {
        const rw2 = r.area / rowH;
        out.push({ ...r, x: cx, y: ry, w: rw2, h: rowH });
        cx += rw2;
      }
      ry += rowH;
      rh -= rowH;
    }
  }
  return out;
}

function heatColor(change) {
  const c = Math.max(-6, Math.min(6, change || 0));
  if (Math.abs(c) < 0.15) return { bg: "var(--cmc-heat-flat)", fg: "var(--text)" };
  const strength = Math.min(1, Math.abs(c) / 6);
  const base = c > 0 ? "var(--cmc-heat-up)" : "var(--cmc-heat-down)";
  const mix = Math.round(38 + strength * 62);
  return { bg: "color-mix(in srgb, " + base + " " + mix + "%, var(--cmc-heat-flat))", fg: strength > 0.45 ? "#fff" : "var(--text)" };
}

function heatmap(coins, selected, aspect, mobile = false) {
  const W = 1000;
  const H = Math.round(W / aspect);
  const items = [...coins].filter((c) => c.marketCap > 0).sort((a, b) => b.marketCap - a.marketCap).map((c) => ({ coin: c, value: c.marketCap }));
  const tiles = squarify(items, 0, 0, W, H);
  const html = tiles
    .map((t) => {
      const c = t.coin;
      const { bg, fg } = heatColor(c.change);
      const wp = (t.w / W) * 100;
      const hp = (t.h / H) * 100;
      const lp = (t.x / W) * 100;
      const tp = (t.y / H) * 100;
      const fw = t.w / W;
      const fh = t.h / H;
      const k = mobile ? 1.9 : 1;
      let size = "xs";
      if (fw > 0.23 * k && fh > 0.3 * k) size = "xl";
      else if (fw > 0.12 * k && fh > 0.16 * k) size = "lg";
      else if (fw > 0.07 * k && fh > 0.09 * k) size = "md";
      else if (fw > 0.04 * k && fh > 0.05 * k) size = "sm";
      if (mobile && (fw < 0.075 || fh < 0.05)) size = "none";
      if (!mobile && (fw < 0.028 || fh < 0.03)) size = "none";
      const sel = c.symbol === selected.symbol ? " is-selected" : "";
      const body = size === "none" ? "" : size === "xs"
        ? '<span class="cmc-tile-sym">' + esc(c.symbol) + "</span>"
        : '<span class="cmc-tile-sym">' + esc(c.symbol) + "</span>" +
          (size === "xl" || size === "lg" ? '<span class="cmc-tile-price">' + esc(fmtPrice(c.price)) + "</span>" : "") +
          '<span class="cmc-tile-move">' + esc(fmtMove(c.change)) + "</span>";
      return '<button type="button" class="cmc-tile ' + size + sel + '" data-cmc-select="' + esc(c.symbol) + '" style="left:' + lp.toFixed(3) + "%;top:" + tp.toFixed(3) + "%;width:" + wp.toFixed(3) + "%;height:" + hp.toFixed(3) + "%;background:" + bg + ";color:" + fg + '" title="' + esc(c.name + " · " + fmtPrice(c.price) + " · " + fmtMove(c.change) + " 24h · mcap " + fmtBig(c.marketCap)) + '" aria-label="' + esc(c.name + " " + fmtPrice(c.price) + " " + fmtMove(c.change)) + '">' + body + "</button>";
    })
    .join("");
  const legend = [-6, -3, -1, 0, 1, 3, 6]
    .map((v) => '<span class="cmc-legend-swatch" style="background:' + heatColor(v === 0 ? 0 : v).bg + '"></span>')
    .join("");
  return '<div class="cmc-heat">' +
    '<div class="cmc-heat-head"><span class="cmc-board-title">Market heatmap · sized by market cap, colored by 24h %</span>' +
      '<span class="cmc-legend"><span>−6%</span>' + legend + "<span>+6%</span></span></div>" +
    '<div class="cmc-treemap" style="aspect-ratio:' + W + " / " + H + '">' + html + "</div>" +
    '<p class="cmc-heat-hint">Select any tile to load it in the price chart above.</p>' +
  "</div>";
}

/* ---------- panel ---------- */

let lastCoins = [];

export function renderCryptoMarketPanel(signals, options = {}) {
  const coins = collectCryptoCoins(signals);
  lastCoins = coins;
  if (!coins.length) return null;
  const selected = selectedCoin(coins);
  const aspect = options.mobile ? 0.82 : 2.05;
  const views = [
    ["board", "Price Chart & Board"],
    ["heatmap", "Market Heatmap"],
  ];
  return '<div class="cmc" data-cmc data-cmc-view="' + ui.view + '">' +
    '<div class="cmc-toolbar"><div class="cmc-views" role="tablist" aria-label="Crypto chart view">' +
      views.map(([id, label]) => '<button type="button" role="tab" class="cmc-view' + (ui.view === id ? " is-active" : "") + '" data-cmc-view-btn="' + id + '" aria-selected="' + (ui.view === id) + '">' + label + "</button>").join("") +
    "</div></div>" +
    featured(selected, Boolean(options.mobile)) +
    (ui.view === "heatmap" ? heatmap(coins, selected, aspect, Boolean(options.mobile)) : board(coins, selected)) +
  "</div>";
}

function rerender(panel, signals) {
  const host = panel.querySelector("[data-cmc]");
  if (!host) return;
  const mobile = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(max-width: 640px)").matches;
  const html = renderCryptoMarketPanel(signals, { mobile });
  if (!html) return;
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  host.replaceWith(tpl.content.firstElementChild);
}

function hoverMove(event) {
  const plot = event.target.closest?.(".cmc-plot");
  if (!plot) return;
  let data;
  try {
    data = JSON.parse(plot.dataset.cmcPlot);
  } catch {
    return;
  }
  const svg = plot.querySelector(".cmc-svg");
  const rect = svg.getBoundingClientRect();
  const vx = ((event.clientX - rect.left) / rect.width) * data.W;
  const f = Math.max(0, Math.min(1, (vx - data.L) / data.iw));
  const idx = Math.round(f * (data.pts.length - 1));
  const [px, py] = data.pts[idx];
  const cross = svg.querySelector(".cmc-cross");
  cross.hidden = false;
  const cx = cross.querySelector(".cmc-cross-x");
  cx.setAttribute("x1", px);
  cx.setAttribute("x2", px);
  const cy = cross.querySelector(".cmc-cross-y");
  cy.setAttribute("y1", py);
  cy.setAttribute("y2", py);
  const dot = cross.querySelector(".cmc-cross-dot");
  dot.setAttribute("cx", px);
  dot.setAttribute("cy", py);
  const tip = plot.querySelector(".cmc-tip");
  const price = data.prices[idx];
  const first = data.prices[0];
  const delta = first ? (price / first - 1) * 100 : null;
  tip.innerHTML = '<strong>' + esc(fmtPrice(price)) + "</strong><span>" + esc(fmtStamp(data.stamps[idx])) + "</span>" +
    (delta != null ? '<span class="' + tone(delta) + '">' + esc(fmtMove(delta)) + " since open</span>" : "");
  tip.hidden = false;
  const leftPct = (px / data.W) * 100;
  const topPct = (py / data.H) * 100;
  tip.style.left = leftPct + "%";
  tip.style.top = topPct + "%";
  tip.classList.toggle("flip", leftPct > 70);
}

function hoverLeave(event) {
  const plot = event.target.closest?.(".cmc-plot");
  if (!plot) return;
  const cross = plot.querySelector(".cmc-cross");
  if (cross) cross.hidden = true;
  const tip = plot.querySelector(".cmc-tip");
  if (tip) tip.hidden = true;
}

/** Delegated interactions. Call once per Measured grid root. */
export function mountCryptoMarketPanel(root, getSignals) {
  if (!root || root.dataset.cmcMounted === "1") return;
  root.dataset.cmcMounted = "1";
  const panelOf = (node) => node?.closest?.(".cmc-panel");
  root.addEventListener("click", (event) => {
    const target = event.target;
    const viewBtn = target.closest?.("[data-cmc-view-btn]");
    const sortBtn = target.closest?.("[data-cmc-sort]");
    const expand = target.closest?.("[data-cmc-expand]");
    const pick = target.closest?.("[data-cmc-select]");
    if (!viewBtn && !sortBtn && !expand && !pick) return;
    const panel = panelOf(target);
    if (!panel) return;
    if (viewBtn) ui.view = viewBtn.dataset.cmcViewBtn;
    if (sortBtn) ui.sort = sortBtn.dataset.cmcSort;
    if (expand) ui.expanded = !ui.expanded;
    if (pick) ui.selected = pick.dataset.cmcSelect;
    rerender(panel, typeof getSignals === "function" ? getSignals() : lastSignals);
    if (pick) {
      const again = panel.querySelector('[data-cmc-select="' + CSS.escape(pick.dataset.cmcSelect) + '"]');
      if (again && pick.classList.contains("cmc-tile")) again.focus({ preventScroll: true });
    }
  });
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const row = event.target.closest?.("tr[data-cmc-select]");
    if (!row) return;
    event.preventDefault();
    row.click();
  });
  root.addEventListener("pointermove", hoverMove);
  root.addEventListener("pointerleave", hoverLeave, true);
  root.addEventListener("pointerout", (event) => {
    const plot = event.target.closest?.(".cmc-plot");
    if (plot && !(event.relatedTarget && plot.contains(event.relatedTarget))) hoverLeave(event);
  });
}

let lastSignals = [];
export function rememberSignals(signals) {
  lastSignals = Array.isArray(signals) ? signals : [];
}
