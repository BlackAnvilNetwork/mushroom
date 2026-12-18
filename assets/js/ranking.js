// Mushroom v3 Universal Data Ranking System (0-100, S/A/B/C tiers)
// + Content-Aware Domain Desk Classification (keeps crypto away from seismic!).

export const CONTENT_DESKS = [
  { id: "markets",       label: "Markets & Crypto",        short: "Markets" },
  { id: "geopolitics",   label: "Geopolitics & News",      short: "Geopolitics" },
  { id: "earth",         label: "Earth & Hazards",         short: "Earth" },
  { id: "cyber",         label: "Cyber & Tech",            short: "Cyber & Tech" },
  { id: "culture",       label: "Culture & Attention",     short: "Culture" },
  { id: "opportunities", label: "Jobs & Opportunities",    short: "Opportunities" },
];

export function classifyContentDesk(item) {
  if (!item) return "geopolitics";
  const catId = String(item.categoryId || "").toLowerCase();
  const cat = String(item.category || "").toLowerCase();
  const src = String(item.sourceId || item.source || "").toLowerCase();
  const kind = String(item.kind || "").toLowerCase();
  const title = String(item.title || "").toLowerCase();

  if (catId === "markets" || /market|crypto|coin|defi|fx|treasury|ecb|binance|kraken|bitstamp|deribit|mempool|exchange_rate|debt|hicp/.test(`${cat} ${src}`)) {
    return "markets";
  }
  if (/quake|seismic|tsunami|volcano|weather|nws|noaa|gdacs|eonet|disaster|hazard|swpc|space|nasa|storm|flood|wildfire/.test(`${kind} ${src} ${title}`)) {
    return "earth";
  }
  if (catId === "jobs" || kind === "job" || /ashby|remotive|himalayas|greenhouse|lever|jobs/.test(`${cat} ${src}`)) {
    return "opportunities";
  }
  if (catId === "tech" || /kev|cve|vuln|cyber|euvd|nvd|epss|github|arxiv|biorxiv|hn_|hacker news|tech|ai/.test(`${cat} ${src} ${kind}`)) {
    return "cyber";
  }
  if (catId === "trending" || /wiki|trend|mastodon|lemmy|reddit|culture|attention/.test(`${cat} ${src}`)) {
    return "culture";
  }
  return "geopolitics";
}

function clamp(v, lo = 0, hi = 100) {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

export function tierOf(score) {
  const s = Number(score) || 0;
  if (s >= 85) return { tier: "S", label: "Critical / Top", cls: "tier-s" };
  if (s >= 70) return { tier: "A", label: "High",           cls: "tier-a" };
  if (s >= 50) return { tier: "B", label: "Notable",        cls: "tier-b" };
  return { tier: "C", label: "Baseline", cls: "tier-c" };
}

function freshnessScore(ts) {
  if (!ts) return 14;
  const ageHrs = Math.max(0, (Date.now() - Date.parse(ts)) / 3600000);
  if (!Number.isFinite(ageHrs)) return 14;
  // 25 pts max: <1h -> 25, 6h -> 21, 24h -> 15, 72h -> 8, >7d -> 4
  return clamp(25 * Math.exp(-ageHrs / 48), 4, 25);
}

export function rankSignal(signal) {
  if (!signal) return { score: 50, ...tierOf(50), breakdown: {} };
  const m = signal.metrics || {};
  const title = String(signal.title || "");
  const src = String(signal.sourceId || signal.source || "").toLowerCase();

  // 1. Severity / Magnitude (0-35)
  let severity = 14;
  const magMatch = title.match(/Ms*(d+(?:.d+)?)/);
  const mag = Number(m.magnitude ?? m.mag ?? (magMatch ? magMatch[1] : NaN));
  const chg = Math.abs(Number(m.change_pct ?? m.change_24h ?? NaN));
  if (Number.isFinite(mag)) {
    severity = clamp(12 + (mag - 3.5) * 6.5, 10, 35);
  } else if (/kev|cve|overdue/i.test(`${signal.kind} ${title} ${src}`)) {
    severity = /overdue/i.test(title) ? 34 : 28;
  } else if (Number.isFinite(chg)) {
    severity = clamp(12 + Math.min(23, chg * 2.2), 10, 35);
  } else if (typeof signal.score === "number" && Number.isFinite(signal.score)) {
    severity = clamp(12 + Math.min(23, signal.score * 22), 10, 35);
  }

  // 2. Freshness (0-25)
  const freshness = freshnessScore(signal.timestamp);

  // 3. Authority / Corroboration (0-25)
  let authority = 15;
  if (/usgs|cisa|nws|noaa|ecb|treasury|sec|fedreg|coingecko|coinlore|defillama|gdelt|arxiv|nature|bbc|reuters|nyt/.test(src)) {
    authority = 23;
  } else if (signal.delivery === "browser_direct") {
    authority = 19;
  }

  // 4. Completeness / Actionability (0-15)
  let completeness = 5;
  if (signal.url) completeness += 4;
  if (Object.keys(m).length > 0) completeness += 4;
  if (signal.summary || signal.soundByte) completeness += 2;

  const score = clamp(severity + freshness + authority + completeness, 10, 99);
  return {
    score,
    ...tierOf(score),
    breakdown: {
      severity: `${severity}/35`,
      freshness: `${freshness}/25`,
      authority: `${authority}/25`,
      completeness: `${completeness}/15`,
    },
  };
}

export function rankAlert(alert) {
  const kind = String(alert?.kind || "").toLowerCase();
  const sevNum = Number(alert?.severity);
  let severity = 22;
  if (kind === "tsunami_watch") severity = 35;
  else if (kind === "earthquake" && Number.isFinite(sevNum)) severity = clamp(14 + (sevNum - 4) * 6.5, 16, 35);
  else if (kind === "volcano") severity = 31;
  else if (kind === "weather") severity = 26;
  else if (kind === "disaster") severity = 28;

  const freshness = 24;
  const authority = 24;
  const completeness = alert?.url ? 13 : 9;
  const score = clamp(severity + freshness + authority + completeness, 45, 99);
  return {
    score,
    ...tierOf(score),
    breakdown: {
      severity: `${severity}/35`,
      freshness: `${freshness}/25`,
      authority: `${authority}/25`,
      completeness: `${completeness}/15`,
    },
  };
}

export function rankCrypto(coin) {
  const mcapRank = Number(coin?.rank) || 100;
  const chg24 = Math.abs(Number(coin?.change_24h) || 0);
  const chg7d = Math.abs(Number(coin?.change_7d) || 0);
  const vol = Number(coin?.volume_24h) || 0;
  const mcap = Number(coin?.market_cap) || 1;
  const turnover = vol / mcap;

  // Market Cap Authority (0-35): #1 -> 35, #10 -> 30, #50 -> 20, #100 -> 12
  const authority = clamp(36 - Math.log2(mcapRank + 1) * 3.6, 12, 35);
  // Momentum / Volatility Signal (0-25)
  const momentum = clamp(8 + Math.min(17, chg24 * 1.6 + chg7d * 0.4), 8, 25);
  // Liquidity / Turnover (0-25)
  const liquidity = clamp(10 + Math.min(15, turnover * 80 + Math.log10(Math.max(1, vol)) * 1.1 - 6), 8, 25);
  // Data Freshness (0-15)
  const freshness = 14;

  const score = clamp(authority + momentum + liquidity + freshness, 25, 99);
  return {
    score,
    ...tierOf(score),
    breakdown: {
      authority: `${authority}/35`,
      momentum: `${momentum}/25`,
      liquidity: `${liquidity}/25`,
      freshness: `${freshness}/15`,
    },
  };
}

export function rankFeed(adapter, healthRow, signalCount) {
  const status = healthRow?.status || (signalCount > 0 ? "snapshot" : "error");
  const statusPts = status === "ok" ? 38 : status === "snapshot" ? 26 : 6;
  const lat = Number(healthRow?.latencyMs);
  const latPts = Number.isFinite(lat) && lat > 0 ? clamp(24 - lat / 120, 6, 24) : 14;
  const yieldPts = clamp(Math.log2((signalCount || 0) + 1) * 5.2, 0, 23);
  const deliveryPts = adapter?.delivery === "browser_direct" ? 14 : 9;
  const score = clamp(statusPts + latPts + yieldPts + deliveryPts, 8, 99);
  return {
    score,
    ...tierOf(score),
    breakdown: {
      status: `${statusPts}/38`,
      latency: `${latPts}/24`,
      yield: `${yieldPts}/23`,
      delivery: `${deliveryPts}/14`,
    },
  };
}

export function rankDataset(ds) {
  const recs = Number(ds?.estimated_records) || 0;
  const scalePts = recs > 0 ? clamp(Math.log10(recs) * 4.2, 10, 38) : 16;
  const cadencePts = /15|min|hour|live|real/i.test(ds?.cadence || "") ? 28 : /day|daily/i.test(ds?.cadence || "") ? 22 : 15;
  const hintPts = ds?.agent_query_hint ? 20 : 8;
  const urlPts = ds?.url ? 12 : 4;
  const score = clamp(scalePts + cadencePts + hintPts + urlPts, 30, 99);
  return { score, ...tierOf(score) };
}

export function matchesTierFilter(score, tierFilter) {
  if (!tierFilter || tierFilter === "all") return true;
  if (tierFilter === "S") return score >= 85;
  if (tierFilter === "A+") return score >= 70;
  if (tierFilter === "B+") return score >= 50;
  return true;
}

export function renderRankBadge(rankObj) {
  const span = document.createElement("span");
  const r = rankObj || { score: 50, tier: "B", cls: "tier-b", label: "Notable" };
  span.className = `v3-rank-badge ${r.cls}`;
  span.title = `Signal Rank ${r.score}/100 (${r.tier}-Tier · ${r.label})`;
  span.textContent = `${r.tier} ${r.score}`;
  return span;
}

export function renderRankingBar({
  count = 0,
  total = 0,
  tier = "all",
  onTier,
  sort = "rank",
  sortOptions = [
    ["rank", "Rank (Highest)"],
    ["newest", "Newest"],
  ],
  onSort,
  extra = [],
}) {
  const bar = document.createElement("div");
  bar.className = "v3-rank-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Data ranking and filters");

  const left = document.createElement("div");
  left.className = "v3-rank-tiers";
  const label = document.createElement("span");
  label.className = "v3-rank-label";
  label.textContent = "Rank";
  left.append(label);

  for (const [id, text] of [
    ["all", "All tiers"],
    ["S", "S-Tier (85+)"],
    ["A+", "A+ (70+)"],
    ["B+", "B+ (50+)"],
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = tier === id ? "chip on" : "chip";
    btn.textContent = text;
    btn.addEventListener("click", () => onTier?.(id));
    left.append(btn);
  }

  const right = document.createElement("div");
  right.className = "v3-rank-right";

  if (total > 0) {
    const stat = document.createElement("span");
    stat.className = "v3-rank-count";
    stat.textContent = count === total
      ? `${total.toLocaleString("en-US")} ranked`
      : `${count.toLocaleString("en-US")} / ${total.toLocaleString("en-US")}`;
    right.append(stat);
  }

  if (sortOptions?.length && onSort) {
    const sel = document.createElement("select");
    sel.className = "v3-rank-select";
    sel.setAttribute("aria-label", "Sort by");
    for (const [val, txt] of sortOptions) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = txt;
      if (val === sort) opt.selected = true;
      sel.append(opt);
    }
    sel.addEventListener("change", () => onSort(sel.value));
    right.append(sel);
  }

  for (const node of extra) {
    if (node) right.append(node);
  }

  bar.append(left, right);
  return bar;
}
