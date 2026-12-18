/** Cross-sectional stats. Every number is computed from the signals in memory. */

import { fmtCompact, fmtPct, fmtUsd } from "./util.js";
import { parseTimestampMs } from "./signal-hygiene.js";

const STOP = new Set(
  "with,from,that,this,have,after,about,their,they,will,into,over,than,been,were,said,says,what,when,your,just,more,most,some,only,also,amid,here,there,which,while,where,would,could,should,across,under,between,before,again,still,being,other,first,second,third,year,years,today,week,month,months,days,hours,time,news,bill,bills,house,senate,congress,trump,president,white,york,times,stock,biggest,since,grill,veto,override,social,media,calls,call,fake,show,world,state,states,people,report,reports,study,studies,national,global,public,local,market,markets,update,latest,breaking,video,watch,live,high,major,back,down,make,makes,plan,plans,deal,talks,told,passes,speech,claims,denies,warns,urges,faces,gets,takes,gives,shows,finds,looks,company,companies,government,official,officials,leaders,minister,chief,group,issue".split(","),
);

const NEWS = new Set([
  "nyt_home_rss",
  "nyt_business_rss",
  "wired_rss",
  "dw_rss",
  "fastcompany_rss",
  "cnbc_business_rss",
  "marketwatch_top_rss",
  "inc_rss",
  "bsky_trends",
]);

const CHANNELS = [
  { id: "trade", re: /nvidia|chip|semiconductor|export|tariff|sanction|lutnick|china|ban|vehicle/, channel: "Trade / semis", books: "Risk, USD, crypto beta" },
  { id: "rates", re: /inflation|treasury|yield|federal reserve|\bfed\b|hicp|ecb|cpi|rate cut|rate hike/, channel: "Rates", books: "Front-end yields, EURUSD" },
  { id: "crypto", re: /bitcoin|ethereum|crypto|stablecoin|\betf\b|sec /, channel: "Crypto", books: "BTC, breadth, stablecoin float" },
  { id: "energy", re: /oil|opec|lng|hurricane|cyclone|gas price/, channel: "Energy", books: "Inflation beta, risk" },
  { id: "geo", re: /war|missile|strike|ukraine|gaza|taiwan|ceasefire/, channel: "Geopolitics", books: "USD, BTC as a risk proxy" },
];

export function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function sampleStdev(values) {
  if (values.length < 2) return null;
  const center = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - center) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function quantile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[index];
}

function num(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function bySource(signals, sourceId) {
  return signals.filter((signal) => signal.sourceId === sourceId);
}

function coin(signals, symbol, sourceId = "coingecko_markets") {
  return signals.find((signal) => signal.sourceId === sourceId && signal.metrics?.symbol === symbol);
}

function liquidUniverse(signals) {
  const junk = /HELOC|WRAPPED|STABLE|USD[TC]|USDE|DAI|FDUSD|TUSD|PYUSD|USDS|EURC/;
  const out = [];
  const seen = new Set();
  for (const signal of bySource(signals, "coingecko_markets")) {
    const symbol = signal.metrics?.symbol;
    const change = num(signal.metrics?.change_pct);
    const cap = num(signal.metrics?.market_cap);
    if (!symbol || change == null || seen.has(symbol)) continue;
    if (junk.test(symbol) || junk.test(signal.title.toUpperCase())) continue;
    if ((cap || 0) < 2e9) continue;
    seen.add(symbol);
    out.push(signal);
  }
  return out;
}

function fxMap(signals) {
  const map = new Map();
  for (const signal of bySource(signals, "frankfurter")) {
    const pair = signal.metrics?.pair;
    const rate = num(signal.metrics?.rate);
    if (pair && rate) map.set(pair, rate);
  }
  return map;
}

function dxyFrom(rates) {
  const usdEur = rates.get("USD/EUR");
  const usdJpy = rates.get("USD/JPY");
  const usdGbp = rates.get("USD/GBP");
  const usdCad = rates.get("USD/CAD");
  const usdSek = rates.get("USD/SEK");
  const usdChf = rates.get("USD/CHF");
  if (![usdEur, usdJpy, usdGbp, usdCad, usdSek, usdChf].every((value) => value > 0)) return null;
  const eurusd = 1 / usdEur;
  const gbpusd = 1 / usdGbp;
  const value =
    50.14348112 *
    eurusd ** -0.576 *
    usdJpy ** 0.136 *
    gbpusd ** -0.119 *
    usdCad ** 0.091 *
    usdSek ** 0.042 *
    usdChf ** 0.036;
  return {
    value,
    eurusd,
    usdjpy: usdJpy,
    gbpusd,
    usdcad: usdCad,
    usdsek: usdSek,
    usdchf: usdChf,
    formula: "50.14348112 × EURUSD^−0.576 × USDJPY^0.136 × GBPUSD^−0.119 × USDCAD^0.091 × USDSEK^0.042 × USDCHF^0.036",
  };
}

function quakeStats(signals) {
  const quakes = bySource(signals, "usgs_all_day").filter((signal) => num(signal.metrics?.magnitude) != null);
  if (!quakes.length) return null;
  const mags = quakes.map((signal) => signal.metrics.magnitude);
  const energies = mags.map((mag) => 10 ** (1.5 * mag));
  const total = energies.reduce((sum, value) => sum + value, 0);
  const max = Math.max(...mags);
  const top = quakes.find((signal) => signal.metrics.magnitude === max);
  const equivalent = Math.log10(total) / 1.5;
  const share = Math.max(...energies) / total;
  return {
    n: quakes.length,
    max,
    place: (top?.title || "").replace(/^M\s*[\d.]+\s*[–-]\s*/i, ""),
    equivalent,
    share,
    url: top?.url || "",
    transmission:
      max < 6.5
        ? `No market transmission. This book treats M6.5 in a populated region as the first quake that can touch insurance and local risk assets. The day-feed peak is M${max.toFixed(1)}.`
        : `M${max.toFixed(1)} clears the M6.5 transmission threshold. Check whether the epicenter is insured coastline or energy infrastructure before treating it as a macro input.`,
  };
}

function clusterNews(signals) {
  const docs = signals.filter((signal) => NEWS.has(signal.sourceId) && signal.title);
  const buckets = new Map();
  for (const doc of docs) {
    const tokens = new Set(
      doc.title
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length > 3 && !STOP.has(word)),
    );
    for (const token of tokens) {
      if (!buckets.has(token)) buckets.set(token, []);
      buckets.get(token).push(doc);
    }
  }
  const ranked = [...buckets.entries()]
    .filter(([, list]) => list.length >= 2)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const used = new Set();
  const clusters = [];
  for (const [token, list] of ranked) {
    const fresh = list.filter((doc) => !used.has(doc.id));
    if (fresh.length < 2) continue;
    fresh.forEach((doc) => used.add(doc.id));
    const text = fresh.map((doc) => doc.title).join(" ").toLowerCase();
    const channel = CHANNELS.find((item) => item.re.test(text)) || {
      channel: "Attention",
      books: "No direct price series in this window",
    };
    const nowMs = Date.now();
    const validTs = (doc) => {
      const ms = parseTimestampMs(doc?.timestamp);
      return ms !== null && ms <= nowMs + 60_000 ? ms : -1;
    };
    const newestFirst = [...fresh].sort((a, b) => validTs(b) - validTs(a));
    const lead = newestFirst[0] || fresh[0];
    const newestMs = validTs(lead);
    const newestIso = newestMs > 0 ? new Date(newestMs).toISOString() : (lead.timestamp || null);
    clusters.push({
      token,
      label: lead.title,
      count: fresh.length,
      sources: [...new Set(fresh.map((doc) => doc.source))].slice(0, 4),
      channel: channel.channel,
      books: channel.books,
      url: lead.url,
      timestamp: newestIso,
      ts: newestIso,
      sourceId: lead.sourceId || null,
      signalId: lead.id || null,
      memberIds: fresh.map((doc) => doc.id).filter(Boolean),
      delivery: lead.delivery || null,
      summary: lead.summary || null,
    });
    if (clusters.length >= 10) break;
  }
  return clusters;
}

function treasurySpread(signals) {
  const rows = bySource(signals, "treasury_avg_rates");
  const find = (name) => num(rows.find((row) => row.title === name)?.metrics?.rate);
  const bill = find("Treasury Bills");
  const note = find("Treasury Notes");
  const bond = find("Treasury Bonds");
  return {
    bill,
    note,
    bond,
    billNoteBp: bill != null && note != null ? Math.round((bill - note) * 100) : null,
  };
}

function defiStats(signals) {
  const chains = bySource(signals, "defillama_chains")
    .map((signal) => ({ name: signal.title, tvl: num(signal.metrics?.tvl_usd) || 0, url: signal.url }))
    .filter((row) => row.tvl > 0)
    .sort((a, b) => b.tvl - a.tvl);
  const total = chains.reduce((sum, row) => sum + row.tvl, 0);
  const shares = chains.map((row) => row.tvl / total);
  const hhi = shares.reduce((sum, share) => sum + share ** 2, 0);
  const protocols = bySource(signals, "defillama_protocols").filter((signal) => num(signal.metrics?.change_pct) != null);
  const changes = protocols.map((signal) => signal.metrics.change_pct);
  const stables = bySource(signals, "defillama_stables");
  const stableNow = stables.reduce((sum, signal) => sum + (num(signal.metrics?.circulating_usd) || 0), 0);
  const stableChg = stables
    .map((signal) => signal.metrics?.change_pct)
    .filter((value) => num(value) != null);
  return {
    top: chains[0] || null,
    topShare: chains[0] && total ? chains[0].tvl / total : null,
    hhi,
    nChains: chains.length,
    medianProtocol: median(changes),
    stableNow,
    medianStable: median(stableChg.map(Number)),
    chains: chains.slice(0, 8),
  };
}

function venueBasis(signals) {
  const reference = num(coin(signals, "BTC")?.metrics?.price_usd);
  if (!reference) return [];
  const venues = [
    ["Coinbase", num(bySource(signals, "coinbase_spot")[0]?.metrics?.price_usd)],
    ["Kraken", num(coin(signals, "BTC", "kraken_ticker")?.metrics?.price_usd)],
    ["Binance", num(bySource(signals, "binance_vision_ticker24").find((signal) => signal.metrics?.symbol === "BTCUSDT")?.metrics?.price_usd)],
  ];
  return venues
    .filter(([, price]) => price)
    .map(([name, price]) => ({
      name,
      price,
      bps: ((price - reference) / reference) * 10000,
    }));
}

function genericLedgerLine(rows) {
  const n = rows.length;
  if (!n) return "";
  const title = (rows[0]?.title || "").trim();
  const word = n === 1 ? "signal" : "signals";
  return title ? `${n} ${word} · ${title}` : `${n} ${word}`;
}

function oneLine(sourceId, rows) {
  const first = rows[0];
  const m = first?.metrics || {};
  switch (sourceId) {
    case "coingecko_markets":
      return null;
    case "coingecko_global":
      return `Cap ${fmtUsd(m.market_cap_usd)} (${fmtPct(m.change_pct)}), BTC dominance ${num(m.btc_dominance)?.toFixed(1)}%.`;
    case "alternative_fng":
      return `Index ${m.value} (${m.label}). 0 is max fear, 100 is max greed.`;
    case "frankfurter":
      return `${rows.length} USD crosses. Used as the DXY-style basket, not as a headline list.`;
    case "ecb_data_api":
      return `EURUSD reference ${num(m.rate)?.toFixed(4)}. Cross-check against 1 ÷ Frankfurter USD/EUR.`;
    case "eurostat_hicp":
      return `HICP all-items ${num(m.value)?.toFixed(1)}% in ${m.period}. Lagged print, background not a catalyst.`;
    case "treasury_debt_to_penny":
      return `Debt outstanding ${fmtUsd(m.debt_usd)}. Stock, not a flow.`;
    case "treasury_avg_rates":
      return null;
    case "defillama_chains":
    case "defillama_protocols":
    case "defillama_stables":
      return null;
    case "binance_vision_ticker24":
      return `${rows.length} USDT pairs with quote volume above $8M. Percent-leaders are not the briefing tape.`;
    case "kraken_ticker":
      return rows.map((row) => `${row.metrics.symbol} ${fmtUsd(row.metrics.price_usd)} ${fmtPct(row.metrics.change_pct)}`).join(" · ");
    case "coinbase_spot":
      return `BTC spot ${fmtUsd(m.price_usd)}. Venue basis is measured against CoinGecko.`;
    case "mempool_fees":
      return `Fastest ${m.fastest_sat_vb} sat/vB, hour ${m.hour_sat_vb}. On-chain cost, not a price signal.`;
    case "mempool_blocks":
      return `Height ${Number(m.height).toLocaleString("en-US")}, ${Number(m.tx_count).toLocaleString("en-US")} txs.`;
    case "usgs_all_day":
      return null;
    case "nws_alerts": {
      const severe = rows.filter((row) => row.metrics?.severity === "Severe" || row.metrics?.severity === "Extreme").length;
      const kinds = new Set(rows.map((row) => (row.title || "").split("·")[0].trim()));
      return `${severe} severe/extreme of ${rows.length}. ${kinds.size} distinct event types. Zones are not separate catalysts.`;
    }
    case "gdacs_api":
      return rows.map((row) => `${row.metrics?.level || ""} ${row.title}`.trim()).slice(0, 3).join("; ");
    case "volcano_usgs":
      return rows.map((row) => row.title).join("; ");
    case "swpc_scales":
      return `R${m.radio} S${m.solar} G${m.geomagnetic}. G1+ is the first scale with a power-grid footnote.`;
    case "swpc_alerts":
      return first.title;
    case "nasa_neo": {
      const closest = [...rows].sort((a, b) => (a.metrics.miss_km || Infinity) - (b.metrics.miss_km || Infinity))[0];
      const hazardous = rows.filter((row) => row.metrics?.hazardous).length;
      return `Closest miss ${fmtCompact(closest?.metrics?.miss_km)} km. Hazardous flags: ${hazardous}.`;
    }
    case "nasa_eonet":
      return `${rows.length} open events. Weather and fire context, not a price series.`;
    case "uk_carbon":
      return `${m.actual ?? m.forecast} gCO₂/kWh (${m.index}). Power-market color, not in the regime score.`;
    case "open_meteo":
    case "open_meteo_aq":
    case "metno":
      return first.soundByte;
    case "iss_wheretheiss":
      return `Alt ${Math.round(m.altitude_km)} km, ${Math.round(m.velocity_kmh)} km/h. Not a market input.`;
    case "celestrak_starlink":
    case "celestrak_stations":
      return `${Number(m.count).toLocaleString("en-US")} objects. Catalog size, slow-moving.`;
    case "sec_submissions_apple": {
      const forms = {};
      for (const row of rows) forms[row.metrics?.form || "?"] = (forms[row.metrics?.form || "?"] || 0) + 1;
      return Object.entries(forms).map(([form, count]) => `Form ${form} × ${count}`).join(", ");
    }
    case "fedreg_docs":
    case "fedreg_public_inspection":
      return `${rows.length} documents. Read titles in Explore; they are not priced here.`;
    case "yc_companies":
      return `${rows.length} most recently launched. Directory, 24h cache.`;
    case "github_events":
      return "Public firehose, mostly bot pushes. Excluded from the briefing.";
    case "github_search_new": {
      const stars = rows.map((row) => num(row.metrics?.stars) || 0);
      return `Top new repo ${first.title} with ${Math.max(...stars)} stars.`;
    }
    case "hn_algolia_front":
    case "hn_algolia_show":
    case "lobsters": {
      const points = rows.map((row) => num(row.metrics?.points) || 0);
      return `Top ${Math.max(...points)} pts · median ${Math.round(median(points) || 0)} · n=${rows.length}.`;
    }
    case "hf_models_trending":
      return `${first.title} · ${fmtCompact(m.likes)} likes.`;
    case "hf_daily_papers":
      return `${rows.length} papers. Top upvotes ${Math.max(...rows.map((row) => num(row.metrics?.upvotes) || 0))}.`;
    case "npm_search":
      return `${first.title} · ${fmtCompact(m.weekly_downloads)} weekly downloads.`;
    case "nsf_awards": {
      const total = rows.reduce((sum, row) => sum + (num(row.metrics?.amount_usd) || 0), 0);
      return `${rows.length} AI-keyword awards, ${fmtUsd(total)} estimated.`;
    }
    case "wiki_top_pageviews":
    case "wiki_featured": {
      const views = rows.map((row) => num(row.metrics?.views) || 0).filter((value) => value > 0);
      return views.length ? `Peak ${fmtCompact(Math.max(...views))} views. Attention, not flow.` : `${rows.length} pages.`;
    }
    case "bsky_trends":
      return rows.slice(0, 3).map((row) => `${row.title} (${fmtCompact(row.metrics?.posts)})`).join(" · ");
    case "bsky_whats_hot":
      return `Median likes ${Math.round(median(rows.map((row) => num(row.metrics?.likes) || 0)) || 0)}.`;
    case "mastodon_trending_tags":
      return rows.slice(0, 3).map((row) => `${row.title} ${fmtCompact(row.metrics?.uses)}`).join(" · ");
    case "gdelt_lastupdate":
      return "Three new 15-minute files (events, mentions, GKG). The files are the product; rows are not parsed in the browser.";
    case "greenhouse_stripe":
    case "ashby_openai":
    case "lever_palantir":
    case "arbeitnow":
    case "jobicy":
    case "remotive":
    case "remoteok":
    case "landing_jobs":
    case "wwr_prog_rss":
    case "hn_jobs_algolia": {
      const ai = rows.filter((row) => /ai|ml|machine learning|gpu|llm/i.test(row.title)).length;
      return `${rows.length} listings, ${ai} with an AI/ML/GPU token (${rows.length ? Math.round((100 * ai) / rows.length) : 0}%).`;
    }
    default:
      return first?.soundByte || genericLedgerLine(rows);
  }
}

function ledgerRows(signals, extras) {
  const groups = new Map();
  for (const signal of signals) {
    if (!groups.has(signal.sourceId)) groups.set(signal.sourceId, []);
    groups.get(signal.sourceId).push(signal);
  }
  return [...groups.entries()]
    .map(([sourceId, rows]) => ({
      sourceId,
      source: rows[0].source,
      category: rows[0].category,
      n: rows.length,
      stat: oneLine(sourceId, rows) || extras[sourceId] || rows[0].soundByte || genericLedgerLine(rows),
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.source.localeCompare(b.source));
}

export function primaryMetric(signal) {
  const metrics = signal.metrics || {};
  if (metrics.price_usd != null && metrics.change_pct != null) return `${fmtUsd(metrics.price_usd)} ${fmtPct(metrics.change_pct)}`;
  if (metrics.magnitude != null) return `M${Number(metrics.magnitude).toFixed(1)}`;
  if (metrics.tvl_usd != null) return `${fmtUsd(metrics.tvl_usd)}${metrics.change_pct != null ? ` ${fmtPct(metrics.change_pct)}` : ""}`;
  if (metrics.points != null) return `${metrics.points} pts`;
  if (metrics.views != null) return `${fmtCompact(metrics.views)} views`;
  if (metrics.pair && metrics.rate != null) return `${metrics.rate}`;
  if (metrics.debt_usd) return fmtUsd(metrics.debt_usd);
  if (metrics.amount_usd) return fmtUsd(metrics.amount_usd);
  if (metrics.circulating_usd) return fmtUsd(metrics.circulating_usd);
  if (metrics.stars != null) return `${metrics.stars}★`;
  if (metrics.value != null && metrics.label) return `${metrics.value}`;
  if (metrics.posts != null) return `${fmtCompact(metrics.posts)} posts`;
  return "";
}

export function analyze(signals) {
  const universe = liquidUniverse(signals);
  const changes = universe.map((signal) => signal.metrics.change_pct);
  const cross = {
    n: universe.length,
    mean: mean(changes),
    median: median(changes),
    stdev: sampleStdev(changes),
    up: changes.filter((value) => value > 0).length,
    down: changes.filter((value) => value < 0).length,
    breadth: changes.length ? changes.filter((value) => value > 0).length / changes.length : null,
    p10: quantile(changes, 0.1),
    p90: quantile(changes, 0.9),
    coins: [...universe]
    .sort((a, b) => (b.metrics.market_cap || 0) - (a.metrics.market_cap || 0))
    .map((signal) => ({
      symbol: signal.metrics.symbol,
      name: signal.title,
      change_pct: signal.metrics.change_pct,
      price_usd: signal.metrics.price_usd,
      market_cap: signal.metrics.market_cap,
      url: signal.url,
    })),
  };
  const btc = coin(signals, "BTC");
  const eth = coin(signals, "ETH");
  const sol = coin(signals, "SOL");
  const fearRow = bySource(signals, "alternative_fng")[0];
  const fear = num(fearRow?.metrics?.value);
  const btcChange = num(btc?.metrics?.change_pct);
  const btcPart = btcChange == null ? null : (Math.tanh(btcChange / 4) + 1) / 2;
  const fearPart = fear == null ? null : fear / 100;
  const breadthPart = cross.breadth;
  const parts = [
    fearPart != null ? { name: "Fear & Greed", weight: 0.45, input: fearPart, detail: `${fear} / 100` } : null,
    breadthPart != null ? { name: "Breadth", weight: 0.35, input: breadthPart, detail: `${cross.up}/${cross.n} up` } : null,
    btcPart != null ? { name: "BTC move", weight: 0.2, input: btcPart, detail: `tanh(${fmtPct(btcChange)} / 4)` } : null,
  ].filter(Boolean);
  const weightSum = parts.reduce((sum, part) => sum + part.weight, 0) || 1;
  const regimeScore = parts.length
    ? Math.round((100 * parts.reduce((sum, part) => sum + part.weight * part.input, 0)) / weightSum)
    : null;
  const regimeLabel = regimeScore == null ? "No tape" : regimeScore < 35 ? "Risk-off" : regimeScore < 55 ? "Mixed" : "Risk-on";

  const rates = fxMap(signals);
  const dxy = dxyFrom(rates);
  const ecb = num(bySource(signals, "ecb_data_api")[0]?.metrics?.rate);
  const eurusdGapBp = dxy && ecb ? ((dxy.eurusd - ecb) / ecb) * 10000 : null;
  const hicp = bySource(signals, "eurostat_hicp")[0];
  const debt = num(bySource(signals, "treasury_debt_to_penny")[0]?.metrics?.debt_usd);
  const curve = treasurySpread(signals);
  const quakes = quakeStats(signals);
  const defi = defiStats(signals);
  const venues = venueBasis(signals);
  const clusters = clusterNews(signals);
  const global = bySource(signals, "coingecko_global")[0];

  const tape = [];
  for (const symbol of ["BTC", "ETH", "SOL"]) {
    const row = coin(signals, symbol);
    if (row) tape.push(row);
  }
  const moverPool = [...universe].sort((a, b) => Math.abs(b.metrics.change_pct) - Math.abs(a.metrics.change_pct));
  for (const row of moverPool) {
    if (tape.some((item) => item.metrics.symbol === row.metrics.symbol)) continue;
    tape.push(row);
    if (tape.length >= 6) break;
  }

  const actions = [];
  if (fear != null && btcChange != null && fear <= 25 && Math.abs(btcChange) < 1.5) {
    actions.push(
      `Fear & Greed is ${fear} (${fearRow.metrics.label}) and BTC is only ${fmtPct(btcChange)}. Sentiment is louder than spot. Do not size off the index until breadth, now ${Math.round((cross.breadth || 0) * 100)}%, moves with it.`,
    );
  } else if (fear != null && fear <= 25) {
    actions.push(`Fear & Greed ${fear} lines up with BTC ${fmtPct(btcChange)}. The risk-off read is in both the survey and the tape.`);
  }
  if (cross.stdev != null && cross.median != null) {
    actions.push(
      `Liquid cross-section n=${cross.n}: median ${fmtPct(cross.median)}, mean ${fmtPct(cross.mean)}, σ ${cross.stdev.toFixed(2)} pp. A name inside ±1σ is noise; outside ±${(cross.stdev).toFixed(1)} pp is the only move worth opening.`,
    );
  }
  if (curve.billNoteBp != null) {
    actions.push(
      `Treasury bills yield ${curve.bill.toFixed(2)}% versus notes at ${curve.note.toFixed(2)}% (bill−note ${curve.billNoteBp} bp, latest fiscal print). Cash still pays more than a flat 24h crypto median of ${fmtPct(cross.median)}.`,
    );
  }
  if (dxy) {
    actions.push(
      `USD basket prints ${dxy.value.toFixed(2)} on the ICE weight formula. EURUSD ${dxy.eurusd.toFixed(4)}${ecb ? ` versus ECB ${ecb.toFixed(4)} (${eurusdGapBp >= 0 ? "+" : ""}${eurusdGapBp.toFixed(1)} bp)` : ""}. Frankfurter has levels, not a 24h change, so this is a level check.`,
    );
  }
  if (quakes) actions.push(quakes.transmission);
  if (hicp?.metrics?.value != null) {
    actions.push(
      `Euro area HICP is ${Number(hicp.metrics.value).toFixed(1)}% for ${hicp.metrics.period}. That series is monthly and already in the level of EURUSD. It is context, not today's impulse.`,
    );
  }
  if (defi.medianProtocol != null && defi.top) {
    actions.push(
      `DeFi chain book: ${defi.top.name} is ${Math.round(defi.topShare * 100)}% of tracked TVL (HHI ${defi.hhi.toFixed(2)}). Median listed protocol change is ${fmtPct(defi.medianProtocol)}. A bridge printing +60% on a small base is not the market.`,
    );
  }
  if (clusters[0]) {
    actions.push(
      `Largest repeated story is “${clusters[0].label}” on ${clusters[0].count} feeds (${clusters[0].sources.join(", ")}). Channel: ${clusters[0].channel}. The price series attached to that channel in this window: ${clusters[0].books}.`,
    );
  }

  const leadParts = [];
  if (regimeScore != null) {
    leadParts.push(`Regime ${regimeScore}/100, ${regimeLabel.toLowerCase()}.`);
  }
  if (btc) leadParts.push(`BTC ${fmtUsd(btc.metrics.price_usd)} (${fmtPct(btcChange)}).`);
  if (cross.n) leadParts.push(`Of ${cross.n} liquid coins, ${cross.up} are up (breadth ${Math.round(cross.breadth * 100)}%, σ ${cross.stdev?.toFixed(2)} pp).`);
  if (dxy) leadParts.push(`USD basket ${dxy.value.toFixed(2)}.`);
  if (num(global?.metrics?.change_pct) != null && btcChange != null) {
    const gap = global.metrics.change_pct - btcChange;
    leadParts.push(`Total crypto cap ${fmtPct(global.metrics.change_pct)}, ${Math.abs(gap).toFixed(1)} pp ${gap < 0 ? "weaker" : "stronger"} than BTC.`);
  }
  if (clusters[0]) leadParts.push(`Largest repeated story maps to ${clusters[0].channel.toLowerCase()}.`);

  const extras = {};
  if (cross.n) extras.coingecko_markets = `n=${cross.n} above $2B, ex-stables. Median ${fmtPct(cross.median)}, σ ${cross.stdev?.toFixed(2)} pp, breadth ${Math.round((cross.breadth || 0) * 100)}%.`;
  if (curve.bill != null) extras.treasury_avg_rates = `Bills ${curve.bill.toFixed(3)}%, notes ${curve.note?.toFixed(3)}%, bonds ${curve.bond?.toFixed(3)}%. Bill−note ${curve.billNoteBp} bp.`;
  if (quakes) extras.usgs_all_day = `n=${quakes.n} at M2.5+. Peak M${quakes.max.toFixed(1)}. Energy-equivalent single event M${quakes.equivalent.toFixed(2)}. Largest quake holds ${Math.round(quakes.share * 100)}% of the day's energy.`;
  if (defi.top) extras.defillama_chains = `${defi.top.name} ${fmtUsd(defi.top.tvl)} is ${Math.round(defi.topShare * 100)}% of the chain book. HHI ${defi.hhi.toFixed(2)} (1.00 = one chain).`;
  if (defi.medianProtocol != null) extras.defillama_protocols = `Median 1d change ${fmtPct(defi.medianProtocol)} across the listed set. Ignore single-protocol spikes below the cross-section σ.`;
  if (defi.stableNow) extras.defillama_stables = `Listed float ${fmtUsd(defi.stableNow)}. Median 1d supply change ${fmtPct(defi.medianStable)}.`;

  return {
    lead: leadParts.join(" "),
    regime: { score: regimeScore, label: regimeLabel, parts },
    tape,
    cross,
    dxy,
    eurusdGapBp,
    ecb,
    fear,
    fearLabel: fearRow?.metrics?.label || "",
    btc,
    eth,
    sol,
    btcChange,
    globalCap: num(global?.metrics?.market_cap_usd),
    globalChange: num(global?.metrics?.change_pct),
    dominance: num(global?.metrics?.btc_dominance),
    debt,
    hicp: hicp ? { value: num(hicp.metrics.value), period: hicp.metrics.period } : null,
    curve,
    quakes,
    defi,
    venues,
    clusters,
    actions,
    ledger: ledgerRows(signals, extras),
  };
}
