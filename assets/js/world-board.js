/** Two-sided world board. Numbers come from readings and retained series, never from a preset payoff. */

import {
  acceleration,
  bootstrapMedian,
  bootstrapSkew,
  cointegratedSpread,
  logReturns,
  mannKendall,
  median,
  theilSen,
} from "./board-stats.js";
import { isNoisyGdeltEvent } from "./gdelt-live.js";
import { indexQuakes } from "./observatory.js";

export const DOMAINS = [
  {
    id: "cyber",
    label: "Cyber and vulnerability",
    gate: "tight gate",
    cost: "Unpatched fleets and the insurers behind them.",
    pay: "Patch automation and migration work, only where a reading names it.",
    measure: "Exploited-flaw lists, severity, and the remediation due date.",
    alarm: "A false alarm costs minutes of checking. A miss can be a breach.",
    blind: "Flaws nobody has published, and compromises that never get disclosed.",
    action: "Patch by the due date, or isolate the named product.",
    role: "security",
  },
  {
    id: "conflict",
    label: "Conflict and security",
    gate: "tight gate",
    cost: "Energy importers and transit insurers, when the event names that exposure.",
    pay: "Defense and rerouted logistics, only when the reading names them.",
    measure: "Conflict score on the named event, from −10 (most hostile) to +10 (most cooperative).",
    alarm: "A false alarm reprices a region that did not move.",
    blind: "Mobilization before contact, and intent.",
    action: "Reprice the named place. Do not treat the headline as a payoff.",
    role: "policy",
  },
  {
    id: "politics",
    label: "Politics and policy",
    gate: "loose gate",
    cost: "Whoever the old rule protected, when the document names them.",
    pay: "Whoever the new rule names.",
    measure: "Named votes, rules, and statements. Most items have no signed number.",
    alarm: "Political stories overstate. The cost of a false alarm is a wasted watch.",
    blind: "Committee work, implementation lag, and courts.",
    action: "Watch the named sector, not the headline.",
    role: "policy",
  },
  {
    id: "market",
    label: "Markets and crypto",
    gate: "tight gate",
    cost: "Holders of the named coin or pair when the measured move is down.",
    pay: "Holders of the named coin or pair when the measured move is up.",
    measure: "24-hour change on the coin, and daily closes where a series was kept.",
    alarm: "You can trade on this, so a false alarm has a cash cost.",
    blind: "Why the price moved, and who is positioned.",
    action: "Size gradually and state the stop. A spread that fails the stability check is not a trade.",
    role: "markets",
  },
  {
    id: "climate",
    label: "Climate and hazards",
    gate: "tight gate",
    cost: "The named place. Magnitude is not a signed payoff.",
    pay: "No beneficiary is named in the quake reading.",
    measure: "Magnitude, place, and time from the seismic catalog.",
    alarm: "Events are cheap to verify. A miss leaves a footprint unchecked.",
    blind: "Slow-onset stress and uninstrumented regions.",
    action: "Check the named place.",
    role: "general",
  },
  {
    id: "tech",
    label: "Technology and capability",
    gate: "loose gate",
    cost: "Incumbents, when a reading names the displaced product.",
    pay: "The named tool or release. Adoption is not measured here.",
    measure: "Named releases, repositories, and posts. No capability index is stored.",
    alarm: "Hype inflates. A false alarm costs a pilot, not a fleet.",
    blind: "Production reliability.",
    action: "Pilot small, measure, then size.",
    role: "general",
  },
  {
    id: "culture",
    label: "Culture and attention",
    gate: "very loose gate",
    cost: "Nothing in the reading is a cash loss. A view drop is attention, not money.",
    pay: "The named article or chart item, as attention.",
    measure: "Wikipedia views and chart rank. Daily view series where Wikimedia returned them.",
    alarm: "A false alarm costs a glance.",
    blind: "Durability and conversion into anything else.",
    action: "Note the window. Do not treat views as revenue.",
    role: "general",
  },
  {
    id: "health",
    label: "Health and biology",
    gate: "tight gate",
    cost: "The geography named in the notice.",
    pay: "Diagnostics and capacity, only when the notice names them.",
    measure: "Outbreak notices, trials, and papers. Counts are not a signed payoff.",
    alarm: "A miss can leave an exposed population unnamed.",
    blind: "Asymptomatic spread and reporting completeness.",
    action: "Track the named geography, not the raw count.",
    role: "general",
  },
  {
    id: "supply",
    label: "Supply chain and infrastructure",
    gate: "tight gate",
    cost: "Downstream operators, when a notice names the port, chip, or cable.",
    pay: "An alternate supplier, only when the notice names one.",
    measure: "Named infrastructure notices. This pull has no second-source registry.",
    alarm: "A miss is a stockout. A false alarm is a needless second source.",
    blind: "Inventory buffers and informal substitution.",
    action: "Identify the second source when the notice names the break.",
    role: "markets",
  },
  {
    id: "science",
    label: "Science and discovery",
    gate: "very loose gate",
    cost: "Incumbent methods, years out, and only if the paper says so.",
    pay: "Adjacent fields, years out.",
    measure: "Named papers and preprints. No replication result is stored.",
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

function num(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function httpUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url) ? url : "";
}

export function domainOf(signal) {
  const id = String(signal.sourceId || "");
  const tags = (signal.tags || []).join(" ");
  if (/cisa|kev|nvd|cve|vuln|ghsa|osv|msrc|exploit|advisory|feodo|threat/.test(id) || /\bcve\b/i.test(signal.title || "")) return "cyber";
  if (id === "gdelt_events_15m") {
    const root = String(signal.metrics?.event_code || "").slice(0, 2);
    if (["10", "11", "12", "13", "14", "15", "16", "17", "18", "19"].includes(root)) return "conflict";
    return "politics";
  }
  if (/who_|pubmed|clinicaltrial|outbreak|health/.test(id)) return "health";
  if (/usgs_all|usgs_comcat|usgs_m45|usgs_sig|quake_|eonet|gdacs|nws_|volcano|open_meteo|swpc/.test(id)) return "climate";
  if (/coingecko|binance|coinlore|coinpaprika|kraken|bitstamp|coinbase|okx|deribit|frankfurter|treasury_|defillama/.test(id)) return "market";
  if (/wiki_trend|apple_|mastodon|bsky_|listenbrainz|google_trends/.test(id)) return "culture";
  if (/arxiv|openalex|crossref|pubmed_ai/.test(id)) return "science";
  if (/github|hn_|gitlab|npm_|pypi/.test(id)) return "tech";
  if (/whitehouse|fedreg|congress|politico|un_news|un_press|federalreserve/.test(id)) return "politics";
  if (/port|supply|pipeline|cable|entsoe|grid/.test(id) || /supply|port|cable/.test(tags)) return "supply";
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
      note: "The signed number is attention, not a cash payoff.",
    };
  }
  if (domain === "conflict") {
    return {
      subject: signal.title,
      beneficiary: "not named in this reading",
      victim: "not named in this reading",
      second: "not measured",
      note: "Actors in the title are parties to the event. The payoff side is not in the reading.",
    };
  }
  return {
    subject: signal.title,
    beneficiary: "not named in this reading",
    victim: "not named in this reading",
    second: "not measured",
  };
}

function signedReading(signal, now) {
  const domain = domainOf(signal);
  const url = httpUrl(signal.url);
  if (!url) return null;
  const metrics = signal.metrics || {};
  if (domain === "market" && num(metrics.change_pct) != null && (metrics.symbol || metrics.pair || signal.title)) {
    const value = num(metrics.change_pct);
    const symbol = marketSymbol(signal);
    if (!symbol) return null;
    return {
      id: signal.id,
      title: symbol,
      url,
      domain,
      value,
      unit: "% vs prior day",
      signed: true,
      symbol,
      source: signal.source,
      exposure: exposureFor({ ...signal, metrics: { ...metrics, symbol } }, domain, value),
    };
  }
  if (domain === "culture" && String(signal.sourceId).startsWith("wiki_trend") && num(metrics.change_pct) != null) {
    const value = num(metrics.change_pct);
    const views = num(metrics.views);
    const priorViews = views != null && 1 + value / 100 > 0 ? views / (1 + value / 100) : null;
    const smallBase = Math.abs(value) >= 500 || (priorViews != null && priorViews < 2500 && Math.abs(value) >= 250);
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain,
      value,
      views,
      priorViews,
      smallBase,
      unit: "% views vs prior day",
      signed: true,
      source: signal.source,
      exposure: exposureFor(signal, domain, value),
    };
  }
  if (domain === "conflict" && num(metrics.goldstein) != null) {
    if (isNoisyGdeltEvent({ title: signal.title })) return null;
    const value = num(metrics.goldstein);
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain,
      value,
      unit: "conflict score",
      signed: true,
      source: signal.source,
      exposure: exposureFor(signal, domain, value),
    };
  }
  if (domain === "cyber" && metrics.due) {
    const left = daysUntil(metrics.due, now);
    const epss = num(metrics.epss);
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain,
      value: epss,
      unit: epss == null ? "due date" : "EPSS",
      signed: false,
      hazard: true,
      daysLeft: left,
      due: metrics.due,
      rankKey: epss != null && left != null ? epss / Math.max(left, 1) : epss,
      rankLabel: "exploit chance weighed by days left",
      rankTip: "EPSS per day until the due date",
      source: signal.source,
      exposure: exposureFor(signal, domain, null),
    };
  }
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
      source: signal.source,
      lat: num(signal.geo?.lat),
      lon: num(signal.geo?.lon),
      time: signal.timestamp || "",
      sourceId: signal.sourceId || "",
      exposure: exposureFor(signal, "climate", null),
    };
  }
  return null;
}

function dedupeReadings(readings) {
  const seen = new Set();
  const out = [];
  for (const reading of readings) {
    const key = reading.symbol ? `market|${reading.symbol}` : `${reading.domain}|${reading.title}|${reading.unit}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(reading);
  }
  const quakes = [];
  const rest = [];
  for (const reading of out) {
    if (reading.domain === "climate" && reading.unit === "magnitude") quakes.push(reading);
    else rest.push(reading);
  }
  if (quakes.length < 2) return [...rest, ...quakes];
  const index = indexQuakes(
    quakes.map((reading) => ({
      title: reading.title,
      mag: reading.value,
      lat: reading.lat,
      lon: reading.lon,
      time: reading.time,
      sourceId: reading.sourceId || reading.source || "",
    })),
  );
  return [...rest, ...quakes.filter((_, position) => index.keep.has(position))];
}

function seriesValues(series) {
  return (series.points || []).map((point) => Number(point.v)).filter((value) => Number.isFinite(value));
}

function trendRow(series) {
  const values = seriesValues(series);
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
      const rank = (reading) => (/coingecko/i.test(reading.source || "") ? 1 : 0);
      return rank(b) - rank(a) || Math.abs(b.value || 0) - Math.abs(a.value || 0);
    }),
  );
  const categories = DOMAINS.map((domain) => {
    const signedReadings = readings
      .filter((reading) => reading.domain === domain.id && reading.signed)
      .filter((reading) => reading.domain !== "culture" || (Math.abs(reading.value) < 500 && !reading.smallBase));
    const signed = signedReadings.map((reading) => reading.value);
    const boot = bootstrapMedian(signed, `cat:${domain.id}`);
    const hazardRows = readings.filter((reading) => reading.domain === domain.id && reading.hazard);
    const spread = domain.id === "conflict" && signed.length ? scoreSpread(signed) : null;
    return {
      ...domain,
      boot,
      hazards: hazardRows.length,
      values: signed,
      spread,
      maxMag: domain.id === "climate" ? hazardRows.reduce((max, row) => Math.max(max, row.value || 0), 0) : null,
      maxEpss: domain.id === "cyber" ? hazardRows.reduce((max, row) => (row.value == null ? max : Math.max(max, row.value)), null) : null,
      overdue: domain.id === "cyber" ? hazardRows.filter((row) => row.daysLeft != null && row.daysLeft < 0).length : 0,
      unit: domain.id === "culture" ? "% views vs prior day" : domain.id === "market" ? "% vs prior day" : domain.id === "conflict" ? "conflict score" : "",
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
      title: "Bitcoin vs euro per dollar",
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

function scoreSpread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const floor = sorted.filter((value) => value <= -9.95).length;
  return { min: sorted[0], max: sorted[sorted.length - 1], floor, n: sorted.length, higher: sorted.length - floor };
}

function fmtScore(value) {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${rounded > 0 ? "+" : ""}${text}`;
}

function histogram(values, bins = 21) {
  const counts = Array(bins).fill(0);
  for (const value of values) {
    const clamped = Math.max(-10, Math.min(10, value));
    const index = Math.min(bins - 1, Math.max(0, Math.round(((clamped + 10) / 20) * (bins - 1))));
    counts[index] += 1;
  }
  const peak = Math.max(...counts, 1);
  return counts.map((count) => count / peak);
}

function fmt(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const digitsUsed = abs >= 100 ? 1 : abs >= 10 ? 2 : digits;
  return `${value > 0 ? "+" : ""}${value.toFixed(digitsUsed)}`;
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
  if (!reading.signed) return "unsigned";
  if (reading.value > 0) return "gain";
  if (reading.value < 0) return "loss";
  return "flat";
}

function visibleReadings(board, state) {
  const role = ROLE_ORDER[state.boardRole] || ROLE_ORDER.general;
  return board.readings
    .filter((reading) => {
      if (state.boardDomain !== "all" && reading.domain !== state.boardDomain) return false;
      if (state.boardSide === "gain") return reading.signed && reading.value > 0;
      if (state.boardSide === "loss") return (reading.signed && reading.value < 0) || reading.hazard;
      return true;
    })
    .sort((a, b) => {
      if (state.boardSide === "both" && a.hazard !== b.hazard) return a.hazard ? 1 : -1;
      if (a.hazard && b.hazard) return (b.rankKey || b.value || 0) - (a.rankKey || a.value || 0);
      const magnitude = Math.abs(b.value || 0) - Math.abs(a.value || 0);
      if (magnitude) return magnitude;
      return role.indexOf(a.domain) - role.indexOf(b.domain);
    });
}

function conflictMeter(category) {
  const bins = histogram(category.values || []);
  const spread = category.spread;
  const track = el("span", {
    class: "wb-track wb-hist",
    title: "Each bar is one slice of the conflict score, from −10 most hostile to +10 most cooperative. The technical name for the score is the Goldstein scale.",
  }, bins.map((share) => el("i", {
    class: "wb-bin",
    style: `height:${share ? Math.max(12, share * 100) : 0}%`,
  })));
  const higher = spread?.higher || 0;
  const strong = higher
    ? `${fmtScore(spread.min)} to ${fmtScore(spread.max)} ${category.unit}`
    : `${fmtScore(spread?.min)} ${category.unit}`;
  const em = higher
    ? `${spread.floor} of ${spread.n} at the most hostile score · ${higher} sit higher, up to ${fmtScore(spread.max)}`
    : `all ${spread?.n || 0} readings are at the most hostile score`;
  return { track: el("span", { class: "wb-meter" }, [
    track,
    el("span", { class: "wb-scale" }, [el("span", {}, "most hostile"), el("span", {}, "most cooperative")]),
  ]), strong, em, klass: "is-loss" };
}

function hazardMeter(category) {
  if (category.id === "climate" && category.maxMag) {
    const left = Math.max(6, Math.min(94, (category.maxMag / 10) * 100));
    return {
      track: el("span", { class: "wb-track" }, [el("i", { class: "wb-dot", style: `left:${left}%` })]),
      strong: `M${category.maxMag.toFixed(1)} largest`,
      em: `${category.hazards} quake${category.hazards === 1 ? "" : "s"} · magnitude has no up or down`,
      klass: "is-unresolved",
      title: "Magnitude is a size, not a gain or a loss.",
    };
  }
  if (category.id === "cyber" && category.hazards) {
    const pct = category.maxEpss == null ? null : category.maxEpss * 100;
    const left = pct == null ? 8 : Math.max(6, Math.min(94, pct));
    return {
      track: el("span", { class: "wb-track" }, [el("i", { class: "wb-dot", style: `left:${left}%` })]),
      strong: pct == null ? `${category.hazards} open flaws` : `${pct.toFixed(0)}% highest exploit chance`,
      em: `${category.hazards} open flaws · ${category.overdue || 0} already overdue · no up or down`,
      klass: "is-unresolved",
      title: "Exploit chance is a size, not a gain or a loss. The technical name is EPSS.",
    };
  }
  return null;
}

function signedMeter(category) {
  const boot = category.boot;
  const unresolved = !boot || boot.unresolved;
  const word = !boot ? "no signed reading" : unresolved ? "direction unsettled" : boot.median > 0 ? "net gain" : boot.median < 0 ? "net loss" : "flat";
  const scale = boot ? Math.max(Math.abs(boot.lo), Math.abs(boot.hi), Math.abs(boot.median), 1e-6) : 1;
  const left = boot ? 50 + (boot.median / scale) * 46 : 50;
  const lo = boot ? 50 + (boot.lo / scale) * 46 : 50;
  const hi = boot ? 50 + (boot.hi / scale) * 46 : 50;
  return {
    track: el("span", { class: "wb-track" }, [
      el("i", { class: "wb-zero" }),
      boot ? el("i", { class: "wb-whisker", style: `left:${Math.min(lo, hi)}%;width:${Math.max(Math.abs(hi - lo), 1.5)}%` }) : null,
      boot ? el("i", { class: "wb-dot", style: `left:${left}%` }) : null,
    ]),
    strong: boot ? `${fmt(boot.median)} ${category.unit}` : "—",
    em: boot ? `${word} · band ${fmt(boot.lo)} to ${fmt(boot.hi)} · n=${boot.n}` : "no signed reading",
    klass: unresolved ? "is-unresolved" : boot?.median > 0 ? "is-gain" : "is-loss",
    title: unresolved ? "The size can be real while the direction is not settled." : "",
  };
}

function barRow(category, onPick) {
  const meter = category.id === "conflict" && category.values?.length
    ? conflictMeter(category)
    : !category.boot && category.hazards
      ? hazardMeter(category) || signedMeter(category)
      : signedMeter(category);
  return el("button", {
    type: "button",
    class: `wb-cat ${meter.klass}`,
    title: meter.title || "",
    onClick: () => onPick(category.id),
  }, [
    el("span", { class: "wb-cat-name" }, category.label),
    meter.track,
    el("strong", {}, meter.strong),
    el("em", {}, meter.em),
  ]);
}

function smallBaseText(reading) {
  const views = reading.views != null ? `${Math.round(reading.views).toLocaleString("en-US")} views` : "Attention jump";
  const prior = reading.priorViews != null ? ` from about ${Math.max(1, Math.round(reading.priorViews)).toLocaleString("en-US")} yesterday` : "";
  return `${views}${prior}`;
}

function readingValueText(reading) {
  if (reading.smallBase) return smallBaseText(reading);
  if (reading.signed) return `${reading.domain === "conflict" ? fmtScore(reading.value) : fmt(reading.value)} ${reading.unit}`;
  if (reading.due) {
    const chance = reading.value == null ? "—" : `${(reading.value * 100).toFixed(0)}%`;
    const when = reading.daysLeft == null ? "" : reading.daysLeft < 0 ? "" : reading.daysLeft === 0 ? " · due today" : ` · ${reading.daysLeft}d left`;
    return `exploit chance ${chance} · due ${reading.due}${when}`;
  }
  return `${reading.value ?? "—"} ${reading.unit}`;
}

function readingLine(reading, actions) {
  const word = sideWord(reading);
  const overdue = reading.daysLeft != null && reading.daysLeft < 0;
  const dueToday = reading.daysLeft === 0;
  const tone = word === "gain" ? "is-gain" : word === "loss" || reading.hazard ? "is-loss" : "is-unresolved";
  return el("div", { class: `wb-row ${tone}` }, [
    el("button", { type: "button", class: "wb-pick", onClick: () => actions.pick(reading.id) }, reading.title),
    el("a", { href: reading.url, target: "_blank", rel: "noreferrer" }, "Open"),
    el("span", {}, [
      `${word} · ${readingValueText(reading)}`,
      overdue ? el("span", { class: "wb-badge", title: "The remediation date has already passed." }, `Overdue ${Math.abs(reading.daysLeft)}d`) : null,
      dueToday ? el("span", { class: "wb-badge wb-badge-soon" }, "Due today") : null,
    ]),
    el("em", { title: reading.rankTip || (reading.domain === "conflict" ? "Goldstein scale: −10 most hostile, +10 most cooperative." : "") }, reading.rankLabel || reading.source),
  ]);
}

function windowChangedLine(board) {
  const bits = [];
  const market = board.categories.find((category) => category.id === "market");
  const culture = board.categories.find((category) => category.id === "culture");
  const conflict = board.categories.find((category) => category.id === "conflict");
  const climate = board.categories.find((category) => category.id === "climate");
  const cyber = board.categories.find((category) => category.id === "cyber");
  if (market?.boot) bits.push(`markets ${fmt(market.boot.median)}% on the day${market.boot.unresolved ? ", direction unsettled" : ""}`);
  if (culture?.boot) bits.push(`attention ${fmt(culture.boot.median)}%${culture.boot.unresolved ? ", direction unsettled" : ""}`);
  if (conflict?.spread) {
    const spread = conflict.spread;
    bits.push(spread.higher
      ? `conflict scores ${fmtScore(spread.min)} to ${fmtScore(spread.max)}, ${spread.floor} of ${spread.n} at the hostile end`
      : `conflict scores sit at ${fmtScore(spread.min)}`);
  }
  if (climate?.maxMag) bits.push(`largest quake M${climate.maxMag.toFixed(1)}`);
  if (cyber) {
    const open = board.readings.filter((reading) => reading.domain === "cyber" && !(reading.daysLeft < 0)).length;
    const late = board.readings.filter((reading) => reading.domain === "cyber" && reading.daysLeft < 0).length;
    if (open || late) bits.push(`${open} flaws still before their due date, ${late} already overdue`);
  }
  return bits.length ? `${bits.join("; ")}.` : "no signed move in this pull yet.";
}

export function renderWorldBoard(board, state, actions) {
  const wrap = el("div", { class: "world-board" });
  const roleOrder = ROLE_ORDER[state.boardRole] || ROLE_ORDER.general;
  const categories = [...board.categories].sort((a, b) => roleOrder.indexOf(a.id) - roleOrder.indexOf(b.id));
  const stream = visibleReadings(board, state);
  const picked = board.readings.find((reading) => reading.id === state.boardPick) || stream[0] || null;
  const passed = board.pairs.filter((pair) => pair.fit.ok);

  wrap.append(
    el("div", { class: "wb-head" }, [
      el("div", {}, [
        el("h2", {}, "Two-sided board"),
        el("p", {}, "Signed readings by domain. Expected value is withheld: this pull has no cost to act and no recorded forward payoff."),
      ]),
      el("p", {
        class: "wb-net",
        title: "Stability check: a Dickey–Fuller drift test and a KPSS steadiness test. Both have to pass before a half-life is shown.",
      }, passed.length ? `${passed.length} spread passed the stability check` : "No spread passed the stability check"),
    ]),
  );

  wrap.append(el("p", { class: "wb-changed" }, [
    el("b", {}, "What changed this window: "),
    windowChangedLine(board),
  ]));

  const controls = el("div", { class: "wb-controls" });
  for (const [id, label] of [["both", "Both sides"], ["gain", "Gain only"], ["loss", "Loss only"]]) {
    controls.append(el("button", {
      type: "button",
      class: state.boardSide === id ? "chip on" : "chip",
      onClick: () => actions.setSide(id),
    }, label));
  }
  for (const [id, label] of [["general", "General"], ["security", "Security"], ["markets", "Markets"], ["policy", "Policy"]]) {
    controls.append(el("button", {
      type: "button",
      class: state.boardRole === id ? "chip on" : "chip",
      onClick: () => actions.setRole(id),
    }, label));
  }
  controls.append(el("button", {
    type: "button",
    class: state.boardDomain === "all" ? "chip on" : "chip",
    onClick: () => actions.setDomain("all"),
  }, "All domains"));
  wrap.append(controls);

  wrap.append(el("p", { class: "wb-rule" }, "Grey means the sign is unresolved: the size can be real while the direction is not settled. Watch, do not act. Each bar is scaled to its own unit. Bars are not added into one world total."));

  const cats = el("section", { class: "wb-panel" }, [el("h3", {}, "Signed reading by domain")]);
  const activeCategories = categories.filter((category) => category.boot || category.hazards);
  const quietCategories = categories.filter((category) => !category.boot && !category.hazards);
  for (const category of activeCategories) cats.append(barRow(category, actions.setDomain));
  if (quietCategories.length) {
    const fold = el("details", { class: "wb-fold" }, [
      el("summary", {}, `${quietCategories.length} domains with no signed reading`),
    ]);
    for (const category of quietCategories) {
      fold.append(el("button", {
        type: "button",
        class: "wb-quiet",
        onClick: () => actions.setDomain(category.id),
      }, [
        el("span", {}, category.label),
        el("em", {}, "No signed reading in this pull"),
      ]));
    }
    cats.append(fold);
  }
  wrap.append(cats);

  const streamPanel = el("section", { class: "wb-panel" }, [
    el("h3", {}, state.boardSide === "gain" ? "Gain side" : state.boardSide === "loss" ? "Loss side" : "Both sides"),
    el("p", { class: "muted" }, state.boardSide === "gain"
      ? "Positive measured moves only. Unsigned hazards stay off this side."
      : state.boardSide === "loss"
        ? "Negative measured moves, plus unsigned hazards with a due date or a magnitude. Already-overdue flaws are folded below."
        : "Named readings. Attention jumps off a tiny prior-day base are folded below so a huge percent cannot crowd out the rest."),
  ]);
  const overdue = [];
  const spikes = [];
  const main = [];
  for (const reading of stream) {
    if (reading.domain === "cyber" && reading.daysLeft != null && reading.daysLeft < 0) overdue.push(reading);
    else if (reading.smallBase) spikes.push(reading);
    else main.push(reading);
  }
  if (!main.length && !overdue.length && !spikes.length) streamPanel.append(el("p", { class: "muted" }, "No readings on this side."));
  for (const domainId of roleOrder) {
    const group = main.filter((reading) => reading.domain === domainId).slice(0, 6);
    if (!group.length) continue;
    const domain = DOMAINS.find((item) => item.id === domainId);
    streamPanel.append(el("h4", { class: "wb-group" }, domain?.label || domainId));
    for (const reading of group) streamPanel.append(readingLine(reading, actions));
  }
  if (overdue.length) {
    const fold = el("details", { class: "wb-fold" }, [
      el("summary", {}, [`Already overdue`, el("span", { class: "wb-badge" }, String(overdue.length))]),
    ]);
    for (const reading of overdue.slice(0, 20)) fold.append(readingLine(reading, actions));
    streamPanel.append(fold);
  }
  if (spikes.length) {
    const fold = el("details", { class: "wb-fold" }, [
      el("summary", {}, `Attention jumps from a small base · ${spikes.length}`),
    ]);
    for (const reading of spikes.slice(0, 12)) fold.append(readingLine(reading, actions));
    streamPanel.append(fold);
  }
  wrap.append(streamPanel);

  if (picked) {
    wrap.append(el("section", { class: "wb-panel wb-detail" }, [
      el("h3", {}, picked.title),
      el("p", {}, [
        el("a", { href: picked.url, target: "_blank", rel: "noreferrer" }, "Open the reading"),
      ]),
      el("dl", {}, [
        el("dt", {}, "Measured"),
        el("dd", { title: picked.domain === "conflict" ? "Goldstein scale: −10 most hostile, +10 most cooperative." : picked.rankTip || "" }, readingValueText(picked)),
        el("dt", {}, "Who gains"),
        el("dd", {}, picked.exposure.beneficiary),
        el("dt", {}, "Who pays"),
        el("dd", {}, picked.exposure.victim),
        el("dt", {}, "Second order"),
        el("dd", {}, picked.exposure.second),
      ]),
      picked.exposure.note ? el("p", { class: "muted" }, picked.exposure.note) : null,
    ]));
  }

  const trendPanel = el("section", { class: "wb-panel" }, [
    el("h3", {}, "Trend channel"),
    el("p", { class: "muted" }, "Whether a daily series is steadily rising or falling, and how fast. Dim rows are too noisy or too short to trust."),
  ]);
  const table = el("table", { class: "ledger" }, [
    el("thead", {}, el("tr", {}, [
      el("th", {}, "Signal"),
      el("th", { class: "num", title: "Theil–Sen slope, in the series unit per day. One spike cannot drag it the way a straight-line fit can." }, "Daily drift"),
      el("th", { class: "num", title: "Mann–Kendall p-value with a Hamed–Rao correction. Under 0.05 means the rise or fall is steady." }, "Steady?"),
      el("th", { title: "Whether the latest change is speeding up or slowing down." }, "Pace"),
      el("th", { class: "num", title: "Sample size, and the effective size after neighbors are correlated." }, "Points"),
    ])),
  ]);
  const body = el("tbody");
  for (const row of board.trends) {
    body.append(el("tr", { class: row.established ? "" : "is-dim" }, [
      el("td", {}, [el("a", { href: row.url, target: "_blank", rel: "noreferrer" }, row.title), el("small", {}, ` through ${row.end}`)]),
      el("td", { class: "num" }, row.slope == null ? "—" : `${fmt(row.slope, 3)} ${row.unit}/day`),
      el("td", { class: "num" }, row.mk.p == null ? "withheld" : row.mk.p.toFixed(3)),
      el("td", {}, row.accel.label),
      el("td", { class: "num" }, `${row.n} / ${row.mk.nStar == null ? "—" : row.mk.nStar.toFixed(1)}`),
    ]));
  }
  table.append(body);
  trendPanel.append(table);
  wrap.append(trendPanel);

  const skewPanel = el("section", { class: "wb-panel" }, [
    el("h3", {}, "Convexity"),
    el("p", { class: "muted" }, "Whether daily changes have a long tail up or down. A series under 100 changes is shown and not used to rank."),
  ]);
  for (const row of board.trends) {
    const skew = row.skew;
    if (!skew) continue;
    const glyph = !skew.ranked ? "short series" : skew.lo > 0 ? "▲ convex" : skew.hi < 0 ? "▼ fragile" : "skew unresolved";
    skewPanel.append(el("p", { class: skew.ranked ? "wb-skew" : "wb-skew is-dim" }, [
      el("a", { href: row.url, target: "_blank", rel: "noreferrer" }, row.title),
      ` · ${glyph} · skew ${fmt(skew.skew)} · CI ${fmt(skew.lo)} to ${fmt(skew.hi)} · n=${skew.n}`,
    ]));
  }
  wrap.append(skewPanel);

  const divPanel = el("section", { class: "wb-panel" }, [
    el("h3", {}, "Divergence"),
    el("p", { class: "muted" }, "A half-life is shown only when the spread passes the stability check. Nasdaq is absent: no keyless browser series answered."),
  ]);
  for (const pair of board.pairs) {
    const fit = pair.fit;
    divPanel.append(el("article", { class: "wb-div" }, [
      el("h4", {}, pair.title),
      el("p", {}, fit.reason || "No fit."),
      el("p", {}, [
        `Overlap ${fit.days?.length || 0} days. Distance from the usual gap: ${fit.z == null ? "—" : `${fit.z.toFixed(2)}σ`}. `,
        el("span", { title: "Dickey–Fuller unit-root test. The 5% line is −2.86." }, `Drift check ${fit.adf?.t == null ? "—" : fit.adf.t.toFixed(2)} (needs to be below −2.86). `),
        el("span", { title: "KPSS steadiness test. The 5% line is 0.463." }, `Steadiness check ${fit.kpss?.stat == null ? "—" : fit.kpss.stat.toFixed(3)} (needs to be below 0.463).`),
      ]),
      fit.ok
        ? el("p", {}, `Half-life ${fit.ou.halfLife.toFixed(1)} days, the time to close half the gap. Target is a gap of zero. Stop if the gap moves past ${fit.stop.toFixed(2)}. First half ${fit.halfLifeFirst?.toFixed?.(1) ?? "—"} days, second half ${fit.halfLifeSecond?.toFixed?.(1) ?? "—"}.`)
        : el("p", {}, "Half-life withheld. A wide gap that failed the stability check is not a countdown."),
    ]));
  }
  wrap.append(divPanel);

  wrap.append(el("section", { class: "wb-panel" }, [
    el("h3", {}, "Forward outcomes"),
    el("p", {}, "No forward outcomes have been recorded. Up, flat, and down rates by severity stay empty until a later sweep stores what happened after the reading."),
  ]));

  const domainPanel = el("section", { class: "wb-panel wb-domains" }, [
    el("h3", {}, "Domain cards"),
    el("p", { class: "muted" }, "Same fields on every card. The role chips reorder them."),
  ]);
  for (const category of categories) {
    domainPanel.append(el("article", { class: "wb-domain" }, [
      el("h4", {}, [category.label, el("span", {}, category.gate)]),
      el("p", {}, [el("b", {}, "What it costs. "), category.cost]),
      el("p", {}, [el("b", {}, "What it pays. "), category.pay]),
      el("p", {}, [el("b", {}, "How measured. "), category.measure]),
      el("p", {}, [el("b", {}, "False alarm. "), category.alarm]),
      el("p", {}, [el("b", {}, "Blind spot. "), category.blind]),
      el("p", {}, [el("b", {}, "Action. "), category.action]),
    ]));
  }
  wrap.append(domainPanel);

  wrap.append(el("details", { class: "wb-glossary" }, [
    el("summary", {}, "Glossary"),
    el("p", {}, "Direction unsettled: the size is real but the up-or-down call is not settled. Watch, do not act."),
    el("p", {}, "Daily drift: the typical day-to-day slope. One spike cannot drag it the way a straight-line fit can."),
    el("p", {}, "Steady?: whether the rise or fall keeps pointing the same way. Under 0.05 is steady enough to trust."),
    el("p", {}, "Half-life: how many days the gap takes to close halfway, and only after the stability check."),
    el("p", {}, "Unsigned: the reading has a size and no direction. Quake magnitude and an open flaw are unsigned until a holder is named."),
    el("p", {}, "Technical names, if you want them: conflict score is the Goldstein scale; the stability check is a Dickey–Fuller test plus a KPSS test."),
  ]));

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
  const end = new Date();
  const start = new Date(end.getTime() - 120 * 86400000);
  const iso = (date) => date.toISOString().slice(0, 10);
  const json = await fetchJson(`https://api.frankfurter.dev/v1/${iso(start)}..${iso(end)}?from=USD&to=EUR`);
  const points = Object.entries(json.rates || {})
    .map(([day, rates]) => ({ t: day, v: Number(rates.EUR) }))
    .filter((point) => point.v > 0)
    .sort((a, b) => a.t.localeCompare(b.t));
  return {
    id: "usd-eur",
    title: "Euro per US dollar",
    url: "https://www.frankfurter.app/",
    domain: "market",
    unit: "EUR per USD",
    kind: "fx",
    points,
  };
}

async function liveWiki(signal) {
  const match = String(signal.url || "").match(/https:\/\/([a-z]+)\.wikipedia\.org\/wiki\/(.+)$/);
  if (!match) return null;
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end.getTime() - 29 * 86400000);
  const stamp = (date) => date.toISOString().slice(0, 10).replace(/-/g, "");
  const project = `${match[1]}.wikipedia`;
  const article = decodeURIComponent(match[2]);
  const json = await fetchJson(
    `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${project}/all-access/user/${encodeURIComponent(article)}/daily/${stamp(start)}/${stamp(end)}`,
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
    } catch (error) {
      errors.push(`Wikipedia series for ${signal.title} stayed on the snapshot.`);
    }
  }
  return {
    generated_at: new Date().toISOString(),
    series: [...byId.values()],
    error: errors.join(" "),
  };
}
