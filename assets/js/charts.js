/** Statistical charts computed from the same book as the briefing. */

import { esc, fmtPct, fmtUsd } from "./util.js";
import { analyze } from "./stats.js";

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

export function renderCharts(signals) {
  const book = analyze(signals);
  return [
    returnHistogram(book),
    regimeChart(book),
    tvlChart(book),
    curveChart(book),
    basisChart(book),
    energyChart(book),
  ].join("");
}

function returnHistogram(book) {
  const changes = (book.cross.coins || []).map((coin) => coin.change_pct);
  if (changes.length < 4) return figure("24h return distribution", "Liquid coins above $2B.", empty("Need a larger CoinGecko book."));
  const edges = [-3, -1, 0, 1, 3];
  const labels = ["<−3", "−3–−1", "−1–0", "0–1", "1–3", ">3"];
  const counts = new Array(labels.length).fill(0);
  for (const change of changes) {
    let index = edges.findIndex((edge) => change < edge);
    if (index < 0) index = labels.length - 1;
    counts[index] += 1;
  }
  const max = Math.max(1, ...counts);
  const width = 720;
  const height = 200;
  const gap = 8;
  const barW = (width - 20) / labels.length - gap;
  const bars = counts
    .map((count, index) => {
      const h = (count / max) * 120;
      const x = 10 + index * (barW + gap);
      const y = 146 - h;
      const up = index >= 3;
      return `<rect x="${x}" y="${y}" width="${barW}" height="${Math.max(h, 1)}" rx="3" fill="${up ? "#7dcea0" : "#ff6d4a"}"></rect>
        <text x="${x + barW / 2}" y="${Math.max(14, y - 6)}" text-anchor="middle" class="chart-value">${count}</text>
        <text x="${x + barW / 2}" y="176" text-anchor="middle" class="chart-tick">${labels[index]}</text>`;
    })
    .join("");
  const note = `n=${book.cross.n}, median ${fmtPct(book.cross.median)}, σ ${book.cross.stdev?.toFixed(2)} pp. Bars are counts, not dollars.`;
  return figure("24h return distribution", note, `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${bars}</svg>`);
}

function regimeChart(book) {
  const parts = book.regime.parts || [];
  if (!parts.length) return figure("Regime score", "Weighted inputs.", empty("Tape not loaded."));
  const width = 720;
  const rowH = 48;
  const height = parts.length * rowH + 16;
  const rows = parts
    .map((part, index) => {
      const y = 12 + index * rowH;
      const bar = part.input * 420;
      return `<text x="0" y="${y + 18}" class="chart-label">${esc(part.name)} · w ${part.weight}</text>
        <rect x="210" y="${y + 4}" width="${Math.max(bar, 2)}" height="16" rx="3" fill="#e4b15a"></rect>
        <text x="${218 + bar}" y="${y + 17}" class="chart-value">${esc(part.detail)}</text>`;
    })
    .join("");
  const note = `Score ${book.regime.score}/100 ${book.regime.label}. Each bar is the 0–1 input, not the weighted contribution.`;
  return figure("Regime inputs", note, `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${rows}</svg>`);
}

function tvlChart(book) {
  const chains = book.defi?.chains || [];
  if (!chains.length) return figure("DeFi chain share", "DefiLlama.", empty("No chain TVL."));
  const total = chains.reduce((sum, row) => sum + row.tvl, 0);
  const max = chains[0].tvl;
  const width = 720;
  const rowH = 32;
  const height = chains.length * rowH + 8;
  const rows = chains
    .map((chain, index) => {
      const y = 6 + index * rowH;
      const bar = (chain.tvl / max) * 380;
      const share = Math.round((100 * chain.tvl) / total);
      return `<text x="0" y="${y + 16}" class="chart-label">${esc(chain.name)}</text>
        <rect x="160" y="${y + 4}" width="${bar}" height="14" rx="3" fill="#7eb6ff"></rect>
        <text x="${168 + bar}" y="${y + 16}" class="chart-value">${share}% · ${esc(fmtUsd(chain.tvl))}</text>`;
    })
    .join("");
  const note = `HHI ${book.defi.hhi.toFixed(2)} on this cut. 1.00 would be a single chain.`;
  return figure("Chain TVL share", note, `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${rows}</svg>`);
}

function curveChart(book) {
  const points = [
    ["Bills", book.curve?.bill],
    ["Notes", book.curve?.note],
    ["Bonds", book.curve?.bond],
  ].filter(([, value]) => value != null);
  if (points.length < 2) return figure("Treasury average coupon", "Fiscal Data.", empty("Rates not loaded."));
  const max = Math.max(...points.map(([, value]) => value));
  const width = 720;
  const height = 180;
  const gap = 28;
  const barW = 72;
  const bars = points
    .map(([label, value], index) => {
      const h = (value / max) * 110;
      const x = 80 + index * (barW + gap);
      const y = 130 - h;
      return `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="#e4b15a"></rect>
        <text x="${x + barW / 2}" y="${y - 8}" text-anchor="middle" class="chart-value">${value.toFixed(2)}%</text>
        <text x="${x + barW / 2}" y="156" text-anchor="middle" class="chart-label">${label}</text>`;
    })
    .join("");
  const note = book.curve.billNoteBp != null ? `Bill minus note is ${book.curve.billNoteBp} bp. These are average rates on outstanding debt, not the secondary yield curve.` : "Average rates on outstanding debt.";
  return figure("Treasury average rates", note, `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${bars}</svg>`);
}

function basisChart(book) {
  const venues = book.venues || [];
  if (!venues.length) return figure("BTC venue basis", "Versus CoinGecko.", empty("Need two BTC prints."));
  const max = Math.max(8, ...venues.map((venue) => Math.abs(venue.bps)));
  const width = 720;
  const rowH = 40;
  const height = venues.length * rowH + 12;
  const mid = 360;
  const rows = venues
    .map((venue, index) => {
      const y = 10 + index * rowH;
      const span = (Math.abs(venue.bps) / max) * 160;
      const x = venue.bps >= 0 ? mid : mid - span;
      return `<text x="0" y="${y + 16}" class="chart-label">${esc(venue.name)}</text>
        <line x1="${mid}" y1="4" x2="${mid}" y2="${height - 6}" class="chart-axis"></line>
        <rect x="${x}" y="${y}" width="${Math.max(span, 2)}" height="14" rx="3" fill="${venue.bps >= 0 ? "#7dcea0" : "#ff6d4a"}"></rect>
        <text x="${venue.bps >= 0 ? x + span + 8 : x - 8}" y="${y + 12}" text-anchor="${venue.bps >= 0 ? "start" : "end"}" class="chart-value">${venue.bps >= 0 ? "+" : ""}${venue.bps.toFixed(1)} bp</text>`;
    })
    .join("");
  const note = "Basis versus the CoinGecko BTC print. A few basis points is the venue spread, not an edge.";
  return figure("BTC venue basis", note, `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">${rows}</svg>`);
}

function energyChart(book) {
  const quakes = book.quakes;
  if (!quakes) return figure("Quake energy", "USGS day feed.", empty("No magnitudes."));
  const note = `Peak M${quakes.max.toFixed(1)} holds ${Math.round(quakes.share * 100)}% of Σ 10^(1.5M). The whole day equals one M${quakes.equivalent.toFixed(2)} event.`;
  const width = 720;
  const height = 88;
  const share = Math.max(0, Math.min(1, quakes.share));
  return figure(
    "Quake energy concentration",
    note,
    `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(note)}">
      <rect x="0" y="28" width="700" height="18" rx="4" fill="#2a332c"></rect>
      <rect x="0" y="28" width="${700 * share}" height="18" rx="4" fill="#f08a5d"></rect>
      <text x="0" y="68" class="chart-label">Largest event ${Math.round(share * 100)}% of daily energy · equivalent magnitude M${quakes.equivalent.toFixed(2)}</text>
    </svg>`,
  );
}
