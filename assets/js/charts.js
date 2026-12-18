/** Inline SVG charts. No chart library and no build step. */

import { esc, fmtPct, fmtUsd, PILLARS } from "./util.js";

const PILLAR_COLOR = {
  business: "#e4b15a",
  tech: "#b6e36a",
  markets: "#7eb6ff",
  trending: "#e39adf",
  world: "#f08a5d",
  jobs: "#7dcea0",
};

function figure(title, note, body) {
  return `<figure class="chart">
    <figcaption>
      <strong>${esc(title)}</strong>
      <span>${esc(note)}</span>
    </figcaption>
    ${body}
  </figure>`;
}

function empty(message) {
  return `<p class="chart-empty">${esc(message)}</p>`;
}

export function renderCharts(signals, health) {
  return [
    categoryChart(signals),
    moverChart(signals),
    tagChart(signals),
    latencyChart(health),
    quakeChart(signals),
  ].join("");
}

function categoryChart(signals) {
  const counts = PILLARS.map((pillar) => ({
    ...pillar,
    count: signals.filter((signal) => signal.categoryId === pillar.id).length,
  }));
  const max = Math.max(1, ...counts.map((row) => row.count));
  const width = 720;
  const rowH = 42;
  const height = counts.length * rowH + 12;
  const labelW = 150;
  const bars = counts
    .map((row, index) => {
      const y = 8 + index * rowH;
      const barW = ((width - labelW - 64) * row.count) / max;
      return `<text x="0" y="${y + 20}" class="chart-label">${esc(row.id === "markets" ? "Markets" : row.id === "world" ? "World" : row.label)}</text>
        <rect x="${labelW}" y="${y + 6}" width="${Math.max(barW, 2)}" height="16" rx="4" fill="${PILLAR_COLOR[row.id]}"></rect>
        <text x="${labelW + barW + 8}" y="${y + 18}" class="chart-value">${row.count}</text>`;
    })
    .join("");
  const note = `${signals.length.toLocaleString("en-US")} normalized signals in the current window.`;
  return figure(
    "Signals by desk",
    note,
    `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${bars}</svg>`,
  );
}

function moverChart(signals) {
  const coins = signals
    .filter((signal) => signal.sourceId === "coingecko_markets" && typeof signal.metrics.change_pct === "number")
    .sort((a, b) => Math.abs(b.metrics.change_pct) - Math.abs(a.metrics.change_pct))
    .slice(0, 10);
  if (!coins.length) return figure("Crypto movers", "Waiting for CoinGecko.", empty("No 24h change samples yet."));
  const max = Math.max(1, ...coins.map((coin) => Math.abs(coin.metrics.change_pct)));
  const width = 640;
  const rowH = 32;
  const mid = 210;
  const height = coins.length * rowH + 8;
  const bars = coins
    .map((coin, index) => {
      const change = coin.metrics.change_pct;
      const y = 6 + index * rowH;
      const span = (Math.abs(change) / max) * 150;
      const x = change >= 0 ? mid : mid - span;
      const color = change >= 0 ? "#7dcea0" : "#ff6d4a";
      return `<text x="0" y="${y + 16}" class="chart-label">${esc(String(coin.metrics.symbol || coin.title).slice(0, 8))}</text>
        <line x1="${mid}" y1="4" x2="${mid}" y2="${height - 4}" class="chart-axis"></line>
        <rect x="${x}" y="${y + 4}" width="${Math.max(span, 2)}" height="14" rx="3" fill="${color}"></rect>
        <text x="${change >= 0 ? x + span + 6 : x - 6}" y="${y + 16}" class="chart-value" text-anchor="${change >= 0 ? "start" : "end"}">${esc(fmtPct(change))}</text>`;
    })
    .join("");
  const lead = coins[0];
  const note = `${lead.metrics.symbol || lead.title} is the sharpest move in the CoinGecko sample at ${fmtPct(lead.metrics.change_pct)}.`;
  return figure("Live crypto movers", note, `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${bars}</svg>`);
}

function tagChart(signals) {
  const counts = new Map();
  for (const signal of signals) {
    for (const tag of signal.tags || []) {
      const key = String(tag).trim();
      if (!key || key.length < 2) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const rows = [...counts.entries()]
    .filter(([, count]) => count >= 2 && count < signals.length * 0.25)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);
  if (!rows.length) return figure("Topics in this window", "Tags appear once signals load.", empty("No repeated tags yet."));
  const max = rows[0][1];
  const width = 640;
  const rowH = 30;
  const height = rows.length * rowH + 8;
  const bars = rows
    .map(([tag, count], index) => {
      const y = 6 + index * rowH;
      const barW = (count / max) * 360;
      return `<text x="0" y="${y + 15}" class="chart-label">${esc(tag)}</text>
        <rect x="168" y="${y + 4}" width="${barW}" height="14" rx="3" fill="#e4b15a"></rect>
        <text x="${176 + barW}" y="${y + 15}" class="chart-value">${count}</text>`;
    })
    .join("");
  const note = `${rows[0][0]} leads repeated tags with ${rows[0][1]} signals.`;
  return figure("Repeated tags", note, `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${bars}</svg>`);
}

function latencyChart(health) {
  const rows = [...health.values()].filter((row) => row.status === "ok" && typeof row.latencyMs === "number");
  if (!rows.length) return figure("Source latency", "Measured on this browser.", empty("Latency appears after the first live fetch."));
  const bins = [0, 200, 500, 1000, 2000, 5000, 10000];
  const labels = ["<0.2s", "0.2–0.5s", "0.5–1s", "1–2s", "2–5s", "5–10s", "10s+"];
  const counts = new Array(labels.length).fill(0);
  for (const row of rows) {
    let index = bins.findIndex((edge, i) => row.latencyMs >= edge && (bins[i + 1] == null || row.latencyMs < bins[i + 1]));
    if (index < 0) index = labels.length - 1;
    if (row.latencyMs >= 10000) index = labels.length - 1;
    counts[index] += 1;
  }
  const max = Math.max(1, ...counts);
  const width = 640;
  const height = 180;
  const gap = 12;
  const barW = (width - 24) / labels.length - gap;
  const bars = counts
    .map((count, index) => {
      const h = (count / max) * 120;
      const x = 12 + index * (barW + gap);
      const y = 140 - h;
      return `<rect x="${x}" y="${y}" width="${barW}" height="${Math.max(h, 2)}" rx="4" fill="#7eb6ff"></rect>
        <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" class="chart-value">${count}</text>
        <text x="${x + barW / 2}" y="166" text-anchor="middle" class="chart-tick">${esc(labels[index])}</text>`;
    })
    .join("");
  const sorted = rows.map((row) => row.latencyMs).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const note = `Median live fetch ${Math.round(median)} ms across ${rows.length} sources.`;
  return figure("Source health · latency", note, `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${bars}</svg>`);
}

function quakeChart(signals) {
  const quakes = signals
    .filter((signal) => signal.sourceId === "usgs_all_day" && typeof signal.metrics.magnitude === "number" && Date.parse(signal.timestamp))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  if (quakes.length < 2) return figure("Earthquake magnitudes", "USGS past day.", empty("Not enough quake samples for a timeline."));
  const width = 640;
  const height = 220;
  const pad = { l: 36, r: 12, t: 16, b: 28 };
  const times = quakes.map((quake) => Date.parse(quake.timestamp));
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const span = Math.max(1, maxT - minT);
  const minM = 0;
  const maxM = Math.max(6, ...quakes.map((quake) => quake.metrics.magnitude));
  const xOf = (time) => pad.l + ((time - minT) / span) * (width - pad.l - pad.r);
  const yOf = (mag) => pad.t + (1 - (mag - minM) / (maxM - minM)) * (height - pad.t - pad.b);
  const circles = quakes
    .map((quake) => {
      const mag = quake.metrics.magnitude;
      const color = mag >= 5 ? "#ff6d4a" : mag >= 4 ? "#e4b15a" : "#7eb6ff";
      return `<circle cx="${xOf(Date.parse(quake.timestamp)).toFixed(1)}" cy="${yOf(mag).toFixed(1)}" r="${(3 + mag * 0.6).toFixed(1)}" fill="${color}" opacity="0.9"><title>${esc(quake.title)}</title></circle>`;
    })
    .join("");
  const axis = [2, 4, 6]
    .filter((mark) => mark <= maxM)
    .map((mark) => `<text x="0" y="${yOf(mark) + 4}" class="chart-tick">${mark}</text><line x1="${pad.l}" y1="${yOf(mark)}" x2="${width - pad.r}" y2="${yOf(mark)}" class="chart-grid"></line>`)
    .join("");
  const biggest = [...quakes].sort((a, b) => b.metrics.magnitude - a.metrics.magnitude)[0];
  const note = `${quakes.length} events of M2.5+ · peak ${biggest.title}.`;
  return figure(
    "Earthquake magnitude timeline",
    note,
    `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${axis}${circles}</svg>`,
  );
}

export function moverStrip(digest) {
  const coins = digest?.movers?.crypto || [];
  if (!coins.length) return "";
  return coins
    .slice(0, 6)
    .map((coin) => {
      const up = Number(coin.change_pct) >= 0;
      return `<a class="mover ${up ? "up" : "down"}" href="${esc(coin.url)}" target="_blank" rel="noreferrer">
        <b>${esc(coin.symbol || coin.name)}</b>
        <span>${esc(fmtPct(coin.change_pct))}</span>
        <small>${esc(coin.price_usd != null ? fmtUsd(coin.price_usd) : "")}</small>
      </a>`;
    })
    .join("");
}
