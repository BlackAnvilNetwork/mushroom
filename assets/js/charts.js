/** Actual measured values from live signals — never inventory of sources/types. */

import { esc, fmtPct, fmtUsd } from "./util.js";
import { analyze, primaryMetric } from "./stats.js";

const QUAKE_SOURCE_IDS = new Set([
  "usgs_all_day",
  "usgs_all_week",
  "usgs_sig_month",
  "usgs_m45_month",
  "usgs_comcat_m25",
  "quake_emsc",
]);

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function section(title, note, rowsHtml) {
  if (!rowsHtml) {
    return `<section class="panel tight measured-block">
      <h2>${esc(title)}</h2>
      <p class="muted">${esc(note)}</p>
      <p class="muted">No readings in this pull.</p>
    </section>`;
  }
  return `<section class="panel tight measured-block">
    <h2>${esc(title)}</h2>
    <p class="muted">${esc(note)}</p>
    <ul class="measured-list">${rowsHtml}</ul>
  </section>`;
}

function row(label, value, href, detail = "") {
  if (!/^https?:\/\//i.test(String(href || ""))) return "";
  return `<li><a href="${esc(href)}" target="_blank" rel="noreferrer"><strong>${esc(label)}</strong> <span>${esc(value)}</span>${
    detail ? `<small class="muted">${esc(detail)}</small>` : ""
  }</a></li>`;
}

/** @deprecated name kept for call sites — returns measured data lists, not charts. */
export function renderCharts(signals, _health) {
  return renderMeasuredData(signals);
}

export function renderMeasuredData(signals) {
  const book = analyze(signals);
  return [
    liquidTape(book),
    defiRows(book),
    curveRows(book),
    basisRows(book),
    energyRows(book),
    quakeRows(signals),
    metricSample(signals),
  ].join("");
}

function liquidTape(book) {
  const coins = book.tape || book.cross?.coins || [];
  if (!coins.length) return section("Liquid crypto tape", "CoinGecko liquid names.", "");
  const html = coins
    .map((coin) => {
      const change = num(coin.metrics?.change_pct ?? coin.change_pct);
      const price = num(coin.metrics?.price_usd ?? coin.price_usd);
      const sym = coin.metrics?.symbol || coin.symbol || coin.title;
      return row(
        sym,
        `${price != null ? fmtUsd(price) : "—"} · ${change != null ? fmtPct(change) : "—"}`,
        coin.url,
        coin.title && coin.title !== sym ? coin.title : "",
      );
    })
    .join("");
  const note =
    book.cross?.median != null
      ? `Median 24h ${fmtPct(book.cross.median)} · breadth ${
          book.cross.breadth != null ? `${Math.round(book.cross.breadth * 100)}%` : "—"
        }`
      : "Prices and 24h moves from this pull.";
  return section("Liquid crypto tape", note, html);
}

function defiRows(book) {
  const chains = book.defi?.chains || [];
  if (!chains.length) return section("Chain TVL", "DefiLlama chain TVL.", "");
  const html = chains
    .map((chain) => row(chain.name, fmtUsd(chain.tvl), chain.url))
    .join("");
  return section("Chain TVL", `HHI ${book.defi.hhi?.toFixed(2) ?? "—"} on this cut.`, html);
}

function curveRows(book) {
  const points = [
    ["Bills", book.curve?.bill],
    ["Notes", book.curve?.note],
    ["Bonds", book.curve?.bond],
  ].filter(([, value]) => value != null);
  if (points.length < 2) return section("Treasury average coupons", "Fiscal Data.", "");
  const html = points.map(([label, value]) => row(label, `${Number(value).toFixed(2)}%`)).join("");
  const gap =
    book.curve?.billNoteBp != null ? `Bill − note ${book.curve.billNoteBp} bp.` : "Average coupon rates.";
  return section("Treasury average coupons", gap, html);
}

function basisRows(book) {
  const venues = book.venues || [];
  if (!venues.length) return section("BTC venue basis", "Vs CoinGecko reference.", "");
  const html = venues
    .map((venue) =>
      row(venue.name, `${fmtUsd(venue.price)} · ${venue.bps >= 0 ? "+" : ""}${venue.bps.toFixed(1)} bp`),
    )
    .join("");
  return section("BTC venue basis", "Basis vs CoinGecko BTC.", html);
}

function energyRows(book) {
  const quakes = book.quakes;
  if (!quakes?.max) return section("Seismic energy", "USGS day book.", "");
  const html = [
    row("Peak magnitude", `M${quakes.max.toFixed(1)}`),
    row("Day-equivalent event", `M${quakes.equivalent.toFixed(2)}`),
    row("Peak share of daily energy", `${Math.round(quakes.share * 100)}%`),
    row("Events ≥ M2.5", String(quakes.n)),
  ].join("");
  return section("Seismic energy", "From magnitudes in this pull — not a source catalog.", html);
}

function quakeRows(signals) {
  const seen = new Set();
  const quakes = [];
  for (const signal of signals) {
    if (!QUAKE_SOURCE_IDS.has(signal.sourceId)) continue;
    const magnitude = num(signal.metrics?.magnitude);
    if (magnitude == null) continue;
    const key = signal.id || `${signal.title}:${magnitude}`;
    if (seen.has(key)) continue;
    seen.add(key);
    quakes.push(signal);
  }
  quakes.sort((a, b) => (b.metrics.magnitude || 0) - (a.metrics.magnitude || 0));
  if (!quakes.length) return section("Earthquakes", "USGS / EMSC magnitudes.", "");
  const html = quakes
    .slice(0, 20)
    .map((signal) =>
      row(
        `M${Number(signal.metrics.magnitude).toFixed(1)}`,
        signal.title.replace(/^M\s*[\d.]+\s*-?\s*/i, "") || signal.title,
        signal.url,
        signal.source,
      ),
    )
    .join("");
  return section("Earthquakes", `${quakes.length} events with magnitude in this pull.`, html);
}

function metricSample(signals) {
  const scored = signals
    .filter((signal) => primaryMetric(signal))
    .sort((a, b) => b.score - a.score || Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, 40);
  if (!scored.length) return section("Other readings", "Signals with numeric metrics.", "");
  const html = scored
    .map((signal) => row(signal.title, primaryMetric(signal), signal.url, signal.source))
    .join("");
  return section("Other readings", "Highest-scored signals that carry a metric.", html);
}
