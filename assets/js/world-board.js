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
    measure: "Goldstein score on the named event. Negative means more conflictual.",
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
    action: "Size gradually and state the stop. A spread without a stationarity pass is not a trade.",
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
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain,
      value,
      unit: Math.abs(value) >= 500 ? "% views vs prior day, from a small base" : "% views vs prior day",
      signed: true,
      source: signal.source,
      exposure: exposureFor(signal, domain, value),
    };
  }
  if (domain === "conflict" && num(metrics.goldstein) != null) {
    const value = num(metrics.goldstein);
    return {
      id: signal.id,
      title: signal.title,
      url,
      domain,
      value,
      unit: "Goldstein",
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
      rankLabel: "EPSS per day until the due date",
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
  return out;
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
    const signed = readings
      .filter((reading) => reading.domain === domain.id && reading.signed)
      .filter((reading) => reading.domain !== "culture" || Math.abs(reading.value) < 500)
      .map((reading) => reading.value);
    const boot = bootstrapMedian(signed, `cat:${domain.id}`);
    const hazards = readings.filter((reading) => reading.domain === domain.id && reading.hazard).length;
    return {
      ...domain,
      boot,
      hazards,
      unit: domain.id === "culture" ? "% views vs prior day" : domain.id === "market" ? "% vs prior day" : domain.id === "conflict" ? "Goldstein" : "",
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

function barRow(category, onPick) {
  const boot = category.boot;
  const unresolved = !boot || boot.unresolved;
  const word = !boot ? "no signed reading" : unresolved ? "unresolved sign" : boot.median > 0 ? "net gain" : boot.median < 0 ? "net loss" : "flat";
  const scale = boot ? Math.max(Math.abs(boot.lo), Math.abs(boot.hi), Math.abs(boot.median), 1e-6) : 1;
  const left = boot ? 50 + (boot.median / scale) * 46 : 50;
  const lo = boot ? 50 + (boot.lo / scale) * 46 : 50;
  const hi = boot ? 50 + (boot.hi / scale) * 46 : 50;
  return el("button", {
    type: "button",
    class: `wb-cat ${unresolved ? "is-unresolved" : boot?.median > 0 ? "is-gain" : "is-loss"}`,
    onClick: () => onPick(category.id),
  }, [
    el("span", { class: "wb-cat-name" }, category.label),
    el("span", { class: "wb-track" }, [
      el("i", { class: "wb-zero" }),
      boot ? el("i", { class: "wb-whisker", style: `left:${Math.min(lo, hi)}%;width:${Math.abs(hi - lo)}%` }) : null,
      boot ? el("i", { class: "wb-dot", style: `left:${left}%` }) : null,
    ]),
    el("strong", {}, boot ? `${fmt(boot.median)} ${category.unit}` : "—"),
    el("em", {}, boot ? `${word} · 90% CI ${fmt(boot.lo)} to ${fmt(boot.hi)} · n=${boot.n}` : category.hazards ? `${category.hazards} unsigned readings` : "no signed reading"),
  ]);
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
      el("p", { class: "wb-net" }, passed.length ? `${passed.length} spread passed the stationarity gate` : "No spread passed the stationarity gate"),
    ]),
  );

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
  for (const category of categories) cats.append(barRow(category, actions.setDomain));
  wrap.append(cats);

  const streamPanel = el("section", { class: "wb-panel" }, [
    el("h3", {}, state.boardSide === "gain" ? "Gain side" : state.boardSide === "loss" ? "Loss side" : "Both sides"),
    el("p", { class: "muted" }, state.boardSide === "gain"
      ? "Positive measured moves only. Unsigned hazards stay off this side."
      : state.boardSide === "loss"
        ? "Negative measured moves, plus unsigned hazards with a due date or a magnitude."
        : "Named readings. Culture moves of 500% or more stay in this list and out of the culture bar, because a tiny prior-day base inflates the percent."),
  ]);
  if (!stream.length) streamPanel.append(el("p", { class: "muted" }, "No readings on this side."));
  for (const domainId of roleOrder) {
    const group = stream.filter((reading) => reading.domain === domainId).slice(0, 6);
    if (!group.length) continue;
    const domain = DOMAINS.find((item) => item.id === domainId);
    streamPanel.append(el("h4", { class: "wb-group" }, domain?.label || domainId));
    for (const reading of group) {
      const word = sideWord(reading);
      const value = reading.signed
        ? `${fmt(reading.value)} ${reading.unit}`
        : reading.due
          ? `EPSS ${reading.value == null ? "—" : `${(reading.value * 100).toFixed(2)}%`} · due ${reading.due}${reading.daysLeft == null ? "" : reading.daysLeft < 0 ? ` · overdue by ${Math.abs(reading.daysLeft)} days` : ` · ${reading.daysLeft}d left`}`
          : `${reading.value ?? "—"} ${reading.unit}`;
      streamPanel.append(el("div", { class: `wb-row ${word === "gain" ? "is-gain" : word === "loss" || reading.hazard ? "is-loss" : "is-unresolved"}` }, [
        el("button", { type: "button", class: "wb-pick", onClick: () => actions.pick(reading.id) }, reading.title),
        el("a", { href: reading.url, target: "_blank", rel: "noreferrer" }, "Open"),
        el("span", {}, `${word} · ${value}`),
        el("em", {}, reading.rankLabel || reading.source),
      ]));
    }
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
        el("dd", {}, picked.signed ? `${fmt(picked.value)} ${picked.unit}` : `${picked.value ?? "unsigned"} ${picked.unit}`),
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
    el("p", { class: "muted" }, "Theil–Sen slope and Mann–Kendall with a Hamed–Rao correction. Dim rows have p above 0.05 or an effective sample below 8. Slope is in the series unit per day."),
  ]);
  const table = el("table", { class: "ledger" }, [
    el("thead", {}, el("tr", {}, [
      el("th", {}, "Signal"),
      el("th", { class: "num" }, "Slope"),
      el("th", { class: "num" }, "MK p"),
      el("th", {}, "Accel"),
      el("th", { class: "num" }, "n / n*"),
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
    el("p", { class: "muted" }, "Skew of daily changes, with a 90% bootstrap interval. A series under 100 changes is shown and not used to rank."),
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
    el("p", { class: "muted" }, "Half-life is printed only when the spread passes Dickey–Fuller and KPSS. Nasdaq is absent: no keyless browser series answered."),
  ]);
  for (const pair of board.pairs) {
    const fit = pair.fit;
    divPanel.append(el("article", { class: "wb-div" }, [
      el("h4", {}, pair.title),
      el("p", {}, fit.reason || "No fit."),
      el("p", {}, `Overlap ${fit.days?.length || 0} days. Spread z ${fit.z == null ? "—" : fit.z.toFixed(2)}σ. Dickey–Fuller t ${fit.adf?.t == null ? "—" : fit.adf.t.toFixed(2)} (needs below −2.86). KPSS ${fit.kpss?.stat == null ? "—" : fit.kpss.stat.toFixed(3)} (needs below 0.463).`),
      fit.ok
        ? el("p", {}, `Half-life ${fit.ou.halfLife.toFixed(1)} days. Target z=0. Stop if z moves beyond ${fit.stop.toFixed(2)}. First-half half-life ${fit.halfLifeFirst?.toFixed?.(1) ?? "—"}, second half ${fit.halfLifeSecond?.toFixed?.(1) ?? "—"}.`)
        : el("p", {}, "Half-life withheld. A large z on a spread that failed the gate is not a clock."),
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
    el("p", {}, "Unresolved sign: the size is real but the direction is not settled. Watch, do not act."),
    el("p", {}, "Theil–Sen slope: the median of pairwise slopes. One spike cannot drag it the way a straight-line fit can."),
    el("p", {}, "Mann–Kendall p: whether the series is monotone. The Hamed–Rao correction shrinks the effective sample when neighbors are correlated."),
    el("p", {}, "Half-life: how many days the spread takes to close half the gap, and only after the stationarity gate."),
    el("p", {}, "Unsigned: the reading has a size and no direction. Quake magnitude and an exploited flaw are unsigned until a holder is named."),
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
