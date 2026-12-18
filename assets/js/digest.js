/** 15-minute giga-digest synthesized from normalized signals. */

import { analyze } from "./stats.js";
import { fmtPct, fmtUsd, PILLARS } from "./util.js";

function byScore(a, b) {
  return b.score - a.score || Date.parse(b.timestamp) - Date.parse(a.timestamp);
}

function titleKey(signal) {
  return signal.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 90);
}

export function pickTop(list, count, { perSource = 2, pin = [] } = {}) {
  const seen = new Set();
  const used = new Map();
  const out = [];
  const consider = (signal, forced) => {
    if (!signal) return;
    const key = titleKey(signal);
    const countForSource = used.get(signal.sourceId) || 0;
    if (!key || seen.has(key)) return;
    if (!forced && countForSource >= perSource) return;
    seen.add(key);
    used.set(signal.sourceId, countForSource + 1);
    out.push(signal);
  };
  for (const signal of pin) consider(signal, true);
  for (const signal of [...list].sort(byScore)) {
    if (out.length >= count) break;
    consider(signal, false);
  }
  return out.slice(0, count);
}

function byte(signal) {
  return {
    title: signal.title,
    why_it_matters: signal.soundByte,
    url: signal.url,
    score: signal.score,
    source: signal.source,
    source_id: signal.sourceId,
    timestamp: signal.timestamp,
  };
}

function findSource(signals, sourceId) {
  return signals.filter((signal) => signal.sourceId === sourceId).sort(byScore);
}

function btcSignal(signals) {
  const coinGecko = signals.find(
    (signal) => signal.sourceId === "coingecko_markets" && signal.metrics.symbol === "BTC",
  );
  if (coinGecko) return coinGecko;
  return (
    signals.find((signal) => signal.sourceId === "coinbase_spot") ||
    signals.find((signal) => signal.sourceId === "kraken_ticker" && signal.metrics.symbol === "BTC")
  );
}

const CATEGORY_TOP = 12;
const OPPORTUNITY_TOP = 10;

export function buildDigest(signals, health = [], generatedAt = new Date().toISOString(), adapterCount = null) {
  const groups = Object.fromEntries(PILLARS.map((pillar) => [pillar.id, []]));
  for (const signal of signals) {
    if (groups[signal.categoryId]) groups[signal.categoryId].push(signal);
  }

  const btc = btcSignal(signals);
  const fear = findSource(signals, "alternative_fng")[0];
  const global = findSource(signals, "coingecko_global")[0];
  const quakes = signals
    .filter(
      (signal) =>
        (signal.sourceId === "usgs_all_day" ||
          signal.sourceId === "usgs_all_week" ||
          signal.sourceId === "usgs_sig_month" ||
          signal.sourceId === "quake_emsc") &&
        typeof signal.metrics.magnitude === "number",
    )
    .sort((a, b) => b.metrics.magnitude - a.metrics.magnitude);
  const biggestQuake = quakes[0];
  const severeWx = signals.filter(
    (signal) => signal.sourceId === "nws_alerts" && (signal.metrics.severity === "Severe" || signal.metrics.severity === "Extreme"),
  );
  const debt = findSource(signals, "treasury_debt_to_penny")[0];
  const euro = findSource(signals, "eurostat_hicp")[0];
  const trend = findSource(signals, "bsky_trends")[0] || findSource(signals, "wiki_top_pageviews")[0];
  const gdelt = findSource(signals, "gdelt_events_15m");
  const topGdelt = gdelt[0];
  const kev = findSource(signals, "cisa_kev")[0];
  const pins = {
    markets: [btc, fear, euro].filter(Boolean),
    world: [biggestQuake, topGdelt].filter(Boolean),
    trending: [topGdelt].filter(Boolean),
  };
  const categories = {};
  for (const pillar of PILLARS) {
    categories[pillar.id] = pickTop(groups[pillar.id], CATEGORY_TOP, { pin: pins[pillar.id] || [] }).map(byte);
  }
  const byPillar = Object.fromEntries(PILLARS.map((pillar) => [pillar.id, groups[pillar.id].length]));
  const sourcesWithSignals = new Set(signals.map((signal) => signal.sourceId)).size;
  const adapterCountResolved =
    adapterCount ??
    new Set(
      [...signals.map((signal) => signal.sourceId), ...health.map((row) => row.id || row.sourceId)].filter(Boolean),
    ).size;
  const tech = categories.tech[0];
  const business = categories.business[0];
  const job = categories.jobs[0];

  const sentences = [];
  sentences.push(
    `Mushroom 15-minute world slice at ${generatedAt}: ${signals.length.toLocaleString("en-US")} live signals across ${
      health.filter((row) => row.status === "ok" || row.status === "snapshot").length
    } sources.`,
  );
  if (topGdelt) {
    sentences.push(`GDELT window: ${topGdelt.title}.`);
  }
  if (fear?.metrics?.value != null) {
    sentences.push(
      `Crypto sentiment is ${fear.metrics.label || "unclassified"} at ${fear.metrics.value} on the Fear & Greed index.`,
    );
  }
  if (btc?.metrics?.price_usd != null) {
    const move = fmtPct(btc.metrics.change_pct);
    sentences.push(
      `Bitcoin is ${fmtUsd(btc.metrics.price_usd, btc.metrics.price_usd >= 1000 ? 0 : 2)}${move ? ` (${move} 24h)` : ""}.`,
    );
  } else if (global?.metrics?.market_cap_usd) {
    sentences.push(`Total crypto market cap is ${fmtUsd(global.metrics.market_cap_usd)}.`);
  }
  if (business) sentences.push(`${business.source}: ${business.title}.`);
  if (tech) sentences.push(`${tech.source}: ${tech.title}.`);
  if (trend) sentences.push(`Trending: ${trend.title}.`);
  if (biggestQuake) {
    sentences.push(
      `Largest quake in the USGS/EMSC pulls is M${Number(biggestQuake.metrics.magnitude).toFixed(1)} — ${biggestQuake.title.replace(/^M\s*[\d.]+\s*-\s*/i, "")}.`,
    );
  } else if (severeWx.length) {
    sentences.push(`NWS has ${severeWx.length} severe or extreme alerts active in this pull.`);
  }
  if (euro?.metrics?.value != null) {
    sentences.push(`Euro area HICP is ${Number(euro.metrics.value).toFixed(1)}% (${euro.metrics.period || "latest"}).`);
  }
  if (debt?.metrics?.debt_usd) sentences.push(`US public debt outstanding is ${fmtUsd(debt.metrics.debt_usd)}.`);
  if (kev) sentences.push(`Cyber: ${kev.title}.`);
  if (job) sentences.push(`Opening: ${job.title}.`);

  const analysis = analyze(signals);
  const headline = analysis.lead || sentences.slice(0, 8).join(" ");

  const cryptoMovers = signals
    .filter((signal) => signal.sourceId === "coingecko_markets" && typeof signal.metrics.change_pct === "number")
    .sort((a, b) => Math.abs(b.metrics.change_pct) - Math.abs(a.metrics.change_pct));
  const seenCoin = new Set();
  const crypto = [];
  if (btc?.metrics?.symbol === "BTC") {
    seenCoin.add("BTC");
    crypto.push({
      name: "Bitcoin",
      symbol: "BTC",
      change_pct: btc.metrics.change_pct,
      price_usd: btc.metrics.price_usd ?? null,
      url: btc.url,
    });
  }
  for (const signal of cryptoMovers) {
    const key = signal.metrics.symbol || signal.title;
    if (seenCoin.has(key)) continue;
    seenCoin.add(key);
    crypto.push({
      name: signal.title,
      symbol: signal.metrics.symbol || "",
      change_pct: signal.metrics.change_pct,
      price_usd: signal.metrics.price_usd ?? null,
      url: signal.url,
    });
    if (crypto.length >= 8) break;
  }

  const fx = findSource(signals, "frankfurter")
    .slice(0, 8)
    .map((signal) => ({
      pair: signal.metrics.pair || signal.title,
      rate: signal.metrics.rate ?? null,
      url: signal.url,
    }));

  const chains = findSource(signals, "defillama_chains")
    .slice(0, 6)
    .map((signal) => ({
      name: signal.title,
      tvl_usd: signal.metrics.tvl_usd ?? null,
      url: signal.url,
    }));

  const alerts = [];
  // The same quake can arrive from several USGS/EMSC feeds, and a tsunami-flagged
  // quake is that same event, so quake alerts are keyed by event URL (fallback: title).
  const quakeAlertKey = (quake) => String(quake.url || quake.title || "").trim().toLowerCase();
  const quakeAlerts = new Map();
  for (const quake of quakes.filter((signal) => signal.metrics.magnitude >= 4.5).slice(0, 6)) {
    const key = quakeAlertKey(quake);
    if (quakeAlerts.has(key)) {
      if (quake.metrics.tsunami) quakeAlerts.get(key).tsunami = true;
      continue;
    }
    const alert = { kind: "earthquake", title: quake.title, url: quake.url, severity: quake.metrics.magnitude };
    if (quake.metrics.tsunami) alert.tsunami = true;
    quakeAlerts.set(key, alert);
    alerts.push(alert);
  }
  // Tsunami-flagged quakes are merged onto their earthquake alert (tsunami: true)
  // instead of being pushed as a second row with the same title and URL.
  for (const quake of quakes.filter((signal) => signal.metrics.tsunami && signal.metrics.magnitude >= 4).slice(0, 3)) {
    const key = quakeAlertKey(quake);
    const existing = quakeAlerts.get(key);
    if (existing) {
      existing.tsunami = true;
      continue;
    }
    // Flagged quake below the M4.5 earthquake cut: keep it once, as a tsunami watch.
    const alert = {
      kind: "tsunami_watch",
      title: quake.title,
      url: quake.url,
      severity: `M${Number(quake.metrics.magnitude).toFixed(1)}`,
      tsunami: true,
    };
    quakeAlerts.set(key, alert);
    alerts.push(alert);
  }
  for (const alert of severeWx.slice(0, 6)) {
    alerts.push({ kind: "weather", title: alert.title, url: alert.url, severity: alert.metrics.severity });
  }
  for (const alert of signals
    .filter((signal) => signal.sourceId === "nws_alerts" && signal.metrics.severity === "Moderate")
    .slice(0, 3)) {
    alerts.push({ kind: "weather", title: alert.title, url: alert.url, severity: alert.metrics.severity });
  }
  for (const volcano of signals.filter((signal) => signal.sourceId === "volcano_usgs" && signal.metrics.alert)) {
    alerts.push({ kind: "volcano", title: volcano.title, url: volcano.url, severity: volcano.metrics.level || "" });
  }
  for (const event of signals.filter((signal) => signal.sourceId === "gdacs_api" && signal.metrics.alert)) {
    alerts.push({ kind: "disaster", title: event.title, url: event.url, severity: event.metrics.level || "" });
  }
  for (const sw of findSource(signals, "swpc_alerts").slice(0, 4)) {
    if (sw.metrics.alert) alerts.push({ kind: "space_weather", title: sw.title, url: sw.url, severity: "watch" });
  }
  if (fear?.metrics?.value != null && Number(fear.metrics.value) <= 25) {
    alerts.push({
      kind: "market",
      title: `Crypto Fear & Greed is ${fear.metrics.label} (${fear.metrics.value})`,
      url: fear.url,
      severity: fear.metrics.label,
    });
  }
  if (fear?.metrics?.value != null && Number(fear.metrics.value) >= 75) {
    alerts.push({
      kind: "market",
      title: `Crypto Fear & Greed is ${fear.metrics.label} (${fear.metrics.value})`,
      url: fear.url,
      severity: fear.metrics.label,
    });
  }
  for (const signal of cryptoMovers.filter((row) => Math.abs(row.metrics.change_pct) >= 8).slice(0, 4)) {
    alerts.push({
      kind: "crypto_mover",
      title: `${signal.metrics.symbol || signal.title}: ${fmtPct(signal.metrics.change_pct)} 24h`,
      url: signal.url,
      severity: fmtPct(signal.metrics.change_pct),
    });
  }

  const opportunities = pickTop(groups.jobs, OPPORTUNITY_TOP).map((signal) => ({
    kind: signal.kind || "job",
    title: signal.title,
    why_it_matters: signal.soundByte,
    url: signal.url,
    source: signal.source,
    timestamp: signal.timestamp,
  }));

  const ok = health.filter((row) => row.status === "ok" || row.status === "snapshot").length;
  const degraded = health.filter((row) => row.status === "degraded" || row.status === "error").length;

  for (const event of gdelt.slice(0, 5)) {
    alerts.push({
      kind: "world_event",
      title: event.title,
      url: event.url,
      severity: event.metrics?.goldstein ?? "",
    });
  }
  for (const row of findSource(signals, "cisa_kev").slice(0, 4)) {
    alerts.push({ kind: "cyber", title: row.title, url: row.url, severity: "kev" });
  }

  const briefing = {
    instruction:
      "Read this as the current 15-minute public-data slice of the world. Cite source name + URL for every claim. Prefer alerts and GDELT events for geopolitical/physical risk, markets movers for price action, and opportunities for jobs/grants. Do not invent numbers outside this payload.",
    what_changed: headline,
    watch_now: alerts.slice(0, 8).map((alert) => `${alert.kind}: ${alert.title}`),
    tell_a_human: [
      biggestQuake
        ? `Largest recent quake: M${Number(biggestQuake.metrics.magnitude).toFixed(1)} — ${biggestQuake.title}`
        : null,
      topGdelt ? `Top GDELT event this window: ${topGdelt.title}` : null,
      btc?.metrics?.price_usd != null
        ? `Bitcoin ${fmtUsd(btc.metrics.price_usd, 0)}${fmtPct(btc.metrics.change_pct) ? ` (${fmtPct(btc.metrics.change_pct)} 24h)` : ""}`
        : null,
      severeWx.length ? `${severeWx.length} severe/extreme NWS alerts active` : null,
      kev ? `CISA KEV: ${kev.title}` : null,
    ].filter(Boolean),
    gdelt_window: topGdelt?.metrics?.window || null,
    next_refresh_minutes: 15,
  };

  return {
    generated_at: generatedAt,
    window_minutes: 15,
    headline: headline || "Signals are still loading from the seed snapshot and live sources.",
    briefing,
    analysis,
    categories,
    movers: { crypto, fx, markets: chains },
    alerts: alerts.slice(0, 24),
    opportunities,
    coverage: {
      byPillar,
      sourcesWithSignals,
      adapterCount: adapterCountResolved,
    },
    stats: {
      signals: signals.length,
      sources_reporting: ok,
      sources_degraded: degraded,
      gdelt_events: gdelt.length,
    },
  };
}

export function digestMarkdown(digest) {
  const lines = [
    `# Mushroom 15-minute giga-digest`,
    ``,
    `Generated: ${digest.generated_at}`,
    `Window: ${digest.window_minutes} minutes`,
    ``,
    digest.headline,
    ``,
    digest.analysis ? `Regime ${digest.analysis.regime.score ?? "—"}/100 ${digest.analysis.regime.label}.` : "",
    ``,
  ];
  if (digest.analysis?.actions?.length) {
    lines.push("## Readings");
    for (const action of digest.analysis.actions) lines.push(`- ${action}`);
    lines.push("");
  }
  if (digest.briefing?.tell_a_human?.length) {
    lines.push(`## Tell a human`);
    for (const line of digest.briefing.tell_a_human) lines.push(`- ${line}`);
    lines.push("");
  }
  if (digest.briefing?.watch_now?.length) {
    lines.push(`## Watch now`);
    for (const line of digest.briefing.watch_now) lines.push(`- ${line}`);
    lines.push("");
  }
  const labels = {
    business: "Business",
    tech: "Tech / AI",
    markets: "Markets / Crypto",
    trending: "Trending",
    world: "World / Earth",
    jobs: "Jobs",
  };
  for (const [id, label] of Object.entries(labels)) {
    lines.push(`## ${label}`);
    for (const item of digest.categories[id] || []) {
      lines.push(`- **${item.title}** — ${item.why_it_matters} (${item.source}) ${item.url}`);
    }
    lines.push("");
  }
  if (digest.movers.crypto.length) {
    lines.push("## Crypto movers");
    for (const coin of digest.movers.crypto) {
      lines.push(`- ${coin.name}: ${fmtPct(coin.change_pct)} ${coin.price_usd != null ? fmtUsd(coin.price_usd) : ""}`);
    }
    lines.push("");
  }
  if (digest.alerts.length) {
    lines.push("## Alerts");
    for (const alert of digest.alerts) lines.push(`- [${alert.kind}] ${alert.title} ${alert.url || ""}`);
    lines.push("");
  }
  if (digest.opportunities.length) {
    lines.push("## Opportunities");
    for (const job of digest.opportunities) lines.push(`- ${job.title} — ${job.why_it_matters} ${job.url}`);
    lines.push("");
  }
  return lines.join("\n").trim() + "\n";
}

export function digestPrompt(digest) {
  const briefing = digest.briefing || {};
  const lines = [
    "You are an analyst reading Mushroom, a 15-minute public-data digest of the live world.",
    briefing.instruction ||
      "Use only the facts below. Cite the source name and URL when you mention a claim. Do not invent numbers.",
    "",
    "Task: write a short briefing for a human. Start with 'Tell a human', then 'Watch now', then the single most important change since the last window. Keep it under 200 words and cite source name + URL for every claim. Say so when a desk is empty instead of guessing.",
    "",
    "Tell a human in plain language:",
    ...(briefing.tell_a_human || []).map((line) => `- ${line}`),
    "",
    "Watch now:",
    ...(briefing.watch_now || []).map((line) => `- ${line}`),
    "",
    `Refresh: every ${briefing.next_refresh_minutes || 15} minutes. Deeper context: data/windows/current.json plus the Deep now desk (live OpenAlex/Crossref/GDELT/SEC/Wikipedia slices for this window). bulk-index.json is dump URLs only — do not treat record counts as the briefing.`,
    "",
    digestMarkdown(digest),
  ];
  return lines.join("\n");
}
