// Daily reference series. Keep each provider's dates, units and last good snapshot together.
import { readFile, writeFile, rename } from "node:fs/promises";
import { fetchText, fetchJson } from "../assets/js/util.js";
import { FRANKFURTER_V2_RATES } from "../assets/js/frankfurter.js";

const output = new URL("../data/discovery/forex.json", import.meta.url);
const previous = await readFile(output, "utf8").then(JSON.parse).catch(error => {
  if (error.code !== "ENOENT") throw error;
  return { providers: [] };
});
const day = ms => new Date(ms).toISOString().slice(0, 10);
const today = day(Date.now());
const start = day(Date.now() - 14 * 86400000);
const currencies = new Set(Intl.supportedValuesOf("currency"));
const providers = [
  {
    id: "nbp", name: "National Bank of Poland · table A", base: "PLN",
    url: "https://api.nbp.pl/api/exchangerates/tables/a/last/7/?format=json",
    async collect(add) {
      for (const table of await fetchJson(this.url)) {
        for (const row of table.rates) add(table.effectiveDate, row.code, 1 / row.mid);
      }
    },
  },
  {
    id: "cnb", name: "Czech National Bank", base: "CZK",
    url: "https://api.cnb.cz/cnbapi/exrates/daily?lang=EN",
    async collect(add) {
      const { rates } = await fetchJson(this.url);
      for (const row of rates) add(row.validFor, row.currencyCode, row.amount / row.rate);
    },
  },
  {
    id: "nbg", name: "National Bank of Georgia", base: "GEL",
    url: "https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/?date=" + today,
    async collect(add) {
      for (const table of await fetchJson(this.url)) {
        for (const row of table.currencies) add(table.date.slice(0, 10), row.code, row.quantity / row.rate);
      }
    },
  },
  {
    id: "nbu", name: "National Bank of Ukraine", base: "UAH",
    url: "https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?date=" + today.replaceAll("-", "") + "&json",
    async collect(add) {
      for (const row of await fetchJson(this.url)) {
        add(row.exchangedate.split(".").reverse().join("-"), row.cc, 1 / row.rate);
      }
    },
  },
  {
    id: "norges", name: "Norges Bank · spot", base: "NOK",
    url: "https://data.norges-bank.no/api/data/EXR/B..NOK.SP?format=csv&lastNObservations=7",
    async collect(add) {
      const [header, ...rows] = (await fetchText(this.url)).trim().split(/\r?\n/);
      const fields = header.split(";");
      for (const line of rows) {
        const values = line.split(";");
        const get = field => values[fields.indexOf(field)];
        if (get("QUOTE_CUR") !== this.base || get("TENOR") !== "SP") continue;
        add(get("TIME_PERIOD"), get("BASE_CUR"), 10 ** Number(get("UNIT_MULT")) / Number(get("OBS_VALUE")));
      }
    },
  },
  {
    id: "cbr", name: "Bank of Russia", base: "RUB",
    url: "https://www.cbr.ru/scripts/XML_daily.asp",
    async collect(add) {
      const xml = await fetchText(this.url);
      const date = xml.match(/<ValCurs Date="([\d.]+)"/)?.[1]?.split(".").reverse().join("-");
      for (const [, row] of xml.matchAll(/<Valute [^>]*>([\s\S]+?)<\/Valute>/g)) {
        const code = row.match(/<CharCode>([A-Z]{3})</)?.[1];
        const rate = row.match(/<VunitRate>([\d,]+)</)?.[1];
        if (rate) add(date, code, 1 / Number(rate.replace(",", ".")));
      }
    },
  },
  {
    id: "frankfurter", name: "Frankfurter · blended reference", base: "USD",
    url: FRANKFURTER_V2_RATES + "?base=USD&from=" + start + "&to=" + today,
    async collect(add) {
      for (const row of await fetchJson(this.url)) {
        if (row.base === this.base) add(row.date, row.quote, row.rate);
      }
    },
  },
  {
    id: "ecb", name: "European Central Bank", base: "EUR",
    url: "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml",
    async collect(add) {
      const xml = await fetchText(this.url);
      let date;
      for (const [, attrs] of xml.matchAll(/<Cube\b([^>]*)>/g)) {
        const time = /time=['"]([\d-]+)['"]/.exec(attrs);
        if (time) date = time[1];
        const pair = /currency=['"]([A-Z]{3})['"]/.exec(attrs);
        const rate = /rate=['"]([.\d]+)['"]/.exec(attrs);
        if (pair && rate) add(date, pair[1], rate[1]);
      }
    },
  },
  {
    id: "boc", name: "Bank of Canada · daily average", base: "CAD",
    url: "https://www.bankofcanada.ca/valet/observations/group/FX_RATES_DAILY/json?recent=7",
    async collect(add) {
      const data = await fetchJson(this.url);
      for (const row of data.observations) {
        for (const [key, value] of Object.entries(row)) {
          const quote = /^FX([A-Z]{3})CAD$/.exec(key);
          // Valet publishes CAD for one unit of foreign currency.
          if (quote && Number(value.v) > 0) add(row.d, quote[1], 1 / Number(value.v));
        }
      }
    },
  },
];

async function collect(provider) {
  const { id, name, base, url } = provider;
  const days = {};
  try {
    await provider.collect((date, quote, rate) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < start || date > today) return;
      if (!currencies.has(quote) || quote === base || !Number.isFinite(Number(rate)) || Number(rate) <= 0) return;
      days[date] ??= { [base]: 1 };
      days[date][quote] = Number(rate);
    });
    const dates = Object.keys(days).sort().reverse();
    if (!dates.length || Object.keys(days[dates[0]]).length < 2) throw new Error("No dated FX rates");
    return { id, name, base, url, days, dates, status: "snapshot", fetchedAt: new Date().toISOString() };
  } catch (error) {
    const prior = previous.providers.find(p => p.id === id && p.dates?.length);
    return { ...(prior || { id, name, base, url, days: {}, dates: [] }),
      status: prior ? "degraded" : "error", error: error.message, attemptedAt: new Date().toISOString() };
  }
}

const results = await Promise.all(providers.map(collect));
for (const p of results) console.log(p.id, p.status, p.dates[0], new Set(Object.values(p.days).flatMap(Object.keys)).size, p.error || "");
if (!results.some(p => p.status === "snapshot")) throw new Error("No FX provider refreshed");
const tmp = new URL(output.href + "." + process.pid + ".tmp");
await writeFile(tmp, JSON.stringify({ generated_at: new Date().toISOString(), providers: results }) + "\n");
await rename(tmp, output);
if (results.some(p => p.status !== "snapshot")) process.exitCode = 1;
