/** Collect keyless daily series the world board can test. Writes data/board-series.json. */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const UA = "MushroomAggregator/0.1 (BlackAnvilNetwork; admin@blackanvil.network)";

async function getJson(url) {
  const response = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
  return response.json();
}

function dayFromMs(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

async function coinSeries(id, title) {
  const json = await getJson(
    `https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=120&interval=daily`,
  );
  const points = (json.prices || [])
    .map(([ms, price]) => ({ t: dayFromMs(ms), v: Number(price) }))
    .filter((point) => point.v > 0);
  const dedup = [];
  for (const point of points) {
    if (dedup.length && dedup[dedup.length - 1].t === point.t) dedup[dedup.length - 1] = point;
    else dedup.push(point);
  }
  return {
    id: `${id}-usd`,
    title,
    url: `https://www.coingecko.com/en/coins/${id}`,
    domain: "market",
    unit: "USD",
    kind: "price",
    points: dedup,
  };
}

async function fxSeries() {
  const end = new Date();
  const start = new Date(end.getTime() - 120 * 86400000);
  const iso = (date) => date.toISOString().slice(0, 10);
  const json = await getJson(
    `https://api.frankfurter.dev/v1/${iso(start)}..${iso(end)}?from=USD&to=EUR`,
  );
  const points = Object.entries(json.rates || {})
    .map(([day, rates]) => ({ t: day, v: Number(rates.EUR) }))
    .filter((point) => point.v > 0)
    .sort((a, b) => a.t.localeCompare(b.t));
  return {
    id: "usd-eur",
    title: "US dollar per euro, quoted as EUR per USD",
    url: "https://www.frankfurter.app/",
    domain: "market",
    unit: "EUR per USD",
    kind: "fx",
    points,
  };
}

function wikiTarget(signal) {
  const match = String(signal.url || "").match(/https:\/\/([a-z]+)\.wikipedia\.org\/wiki\/(.+)$/);
  if (!match) return null;
  return { project: `${match[1]}.wikipedia`, article: decodeURIComponent(match[2]), title: signal.title, url: signal.url };
}

async function wikiSeries(target) {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end.getTime() - 29 * 86400000);
  const stamp = (date) => date.toISOString().slice(0, 10).replace(/-/g, "");
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${target.project}/all-access/user/${encodeURIComponent(target.article)}/daily/${stamp(start)}/${stamp(end)}`;
  const json = await getJson(url);
  const points = (json.items || []).map((item) => ({
    t: `${item.timestamp.slice(0, 4)}-${item.timestamp.slice(4, 6)}-${item.timestamp.slice(6, 8)}`,
    v: Number(item.views),
  }));
  return {
    id: `wiki:${target.project}:${target.article}`,
    title: target.title,
    url: target.url,
    domain: "culture",
    unit: "views",
    kind: "views",
    points,
  };
}

const seed = JSON.parse(await readFile(join(root, "data/seed-snapshot.json"), "utf8"));
const wikiSignals = (seed.signals || [])
  .filter((signal) => signal.sourceId === "wiki_trend_en")
  .sort((a, b) => Number(b.metrics?.views || 0) - Number(a.metrics?.views || 0))
  .slice(0, 8);

const series = [];
series.push(await coinSeries("bitcoin", "Bitcoin"));
await new Promise((resolve) => setTimeout(resolve, 1200));
series.push(await coinSeries("ethereum", "Ether"));
series.push(await fxSeries());
for (const signal of wikiSignals) {
  const target = wikiTarget(signal);
  if (!target) continue;
  try {
    series.push(await wikiSeries(target));
  } catch (error) {
    console.error("wiki skip", signal.title, error.message);
  }
}

const payload = {
  generated_at: new Date().toISOString(),
  note: "Daily series for the two-sided board. Prices from CoinGecko, FX from Frankfurter, views from Wikimedia. No keys.",
  series,
};
await writeFile(join(root, "data/board-series.json"), `${JSON.stringify(payload)}\n`);
for (const row of series) console.log(row.id, row.points.length, row.points.at(-1));
