/** Wave 2 adapters: broader public-API coverage. Browser-direct unless noted; snapshot_json sources are fetched by the seed tooling. */

import { clip, fetchJson, fetchText, fmtPct, fmtUsd, parseFeed, stripHtml } from "./util.js";

const P = {
  business: ["business", "Business"],
  tech: ["tech", "Tech / AI"],
  markets: ["markets", "Markets / Crypto"],
  trending: ["trending", "Trending"],
  world: ["world", "World / Earth"],
  jobs: ["jobs", "Jobs"],
};

function adapter(spec) {
  const [categoryId, categoryLabel] = P[spec.pillar];
  return {
    ttlMinutes: 15,
    kind: "article",
    delivery: "browser_direct",
    priority: 2,
    license: "",
    ...spec,
    categoryId,
    categoryLabel,
  };
}

function rss(spec) {
  return adapter({
    kind: "article",
    priority: 2,
    async collect() {
      const xml = await fetchText(this.url);
      return parseFeed(xml)
        .slice(0, spec.limit || 12)
        .map((item) => ({
          title: item.title,
          summary: item.summary || item.title,
          soundByte: clip(item.summary || item.title, 180),
          url: item.link,
          timestamp: item.date,
          tags: spec.tags || [],
          kind: spec.kind || "article",
          key: item.link || item.title,
        }));
    },
    ...spec,
  });
}

function num(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

const HN = "https://hacker-news.firebaseio.com/v0";

function hnList(spec) {
  return adapter({
    kind: "article",
    priority: 2,
    url: `${HN}/${spec.list}.json`,
    async collect() {
      const ids = await fetchJson(this.url);
      const items = await Promise.all(
        (ids || []).slice(0, spec.limit || 15).map((id) => fetchJson(`${HN}/item/${id}.json`).catch(() => null)),
      );
      return items
        .filter((item) => item && item.title && !item.dead && !item.deleted)
        .map((item) => {
          const text = stripHtml(item.text || "");
          const meta = item.type === "job" ? "Job posting" : `${item.score || 0} points · ${item.descendants || 0} comments · ${item.by}`;
          return {
            title: item.title,
            summary: clip(text || meta, 280),
            soundByte: item.type === "job" ? `${item.title} (HN job).` : `${item.title} · ${item.score || 0} points on Hacker News.`,
            url: item.url || `https://news.ycombinator.com/item?id=${item.id}`,
            timestamp: item.time,
            tags: spec.tags || ["hacker-news"],
            kind: spec.kind || "article",
            metrics: { points: item.score || 0, comments: item.descendants || 0 },
            key: String(item.id),
          };
        });
    },
    ...spec,
  });
}

function mk(o) {
  const title = clip(o.title ?? "", 200);
  const summary = clip(o.summary || title, 280);
  const out = {
    title,
    summary,
    soundByte: clip(o.sound || o.soundByte || summary, 180),
    url: o.url || "",
    timestamp: o.timestamp ?? new Date().toISOString(),
    tags: (o.tags || []).filter(Boolean),
    kind: o.kind || "article",
    key: String(o.key ?? o.url ?? title),
  };
  if (o.metrics) out.metrics = o.metrics;
  if (o.geo) out.geo = o.geo;
  return out;
}

function api(spec) {
  const { map, fetchOptions, as, ...rest } = spec;
  return adapter({
    async collect() {
      const data = as === "text" ? await fetchText(this.url, fetchOptions) : await fetchJson(this.url, fetchOptions);
      const rows = (await map.call(this, data)) || [];
      return rows.map((row) => mk({ kind: this.kind, ...row }));
    },
    ...rest,
  });
}

function feed(spec) {
  return rss({ delivery: "snapshot_json", limit: 12, ...spec });
}

function nvdStamp(date) {
  return date.toISOString().replace("Z", "");
}

async function loadEpss(cves) {
  const scores = new Map();
  const ids = [...new Set(cves.filter(Boolean))];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    try {
      const json = await fetchJson(`https://api.first.org/data/v1/epss?cve=${chunk.join(",")}`);
      for (const row of json.data || []) {
        scores.set(row.cve, { epss: num(row.epss), percentile: num(row.percentile) });
      }
    } catch {
      /* EPSS is optional enrichment */
    }
  }
  return scores;
}

function pickEnergy(row) {
  return String(row.energy || "").includes("0.1-0.8");
}

function xrayClass(flux) {
  const f = num(flux);
  if (f == null || f <= 0) return "—";
  const classes = [
    [1e-4, "X"],
    [1e-5, "M"],
    [1e-6, "C"],
    [1e-7, "B"],
    [0, "A"],
  ];
  const [base, letter] = classes.find(([min]) => f >= min);
  const scale = base === 0 ? 1e-8 : base;
  return `${letter}${(f / scale).toFixed(1)}`;
}

function quakeItem(feature, label) {
  const p = feature.properties || {};
  const [lon, lat, depth] = feature.geometry?.coordinates || [];
  return {
    title: p.title || `M${p.mag} ${p.place}`,
    summary: `${label} M${p.mag} earthquake ${p.place || ""}, depth ${depth != null ? `${Math.round(depth)} km` : "n/a"}.`,
    sound: `Magnitude ${p.mag} earthquake ${p.place || ""}.`,
    url: p.url,
    timestamp: p.time,
    tags: ["earthquake", "usgs", p.type].filter(Boolean),
    kind: "event",
    metrics: { magnitude: num(p.mag), depth_km: num(depth), sig: num(p.sig), tsunami: p.tsunami || 0 },
    geo: lat != null ? { lat, lon, country: null } : null,
    key: feature.id,
  };
}

function usgsFeed(spec) {
  return api({
    pillar: "world",
    kind: "event",
    priority: 2,
    async map(json) {
      return (json.features || [])
        .filter((f) => num(f.properties?.mag) >= (spec.minMag || 0))
        .sort((a, b) => (spec.bySig ? num(b.properties.sig) - num(a.properties.sig) : num(b.properties.mag) - num(a.properties.mag)))
        .slice(0, spec.top || 20)
        .map((f) => quakeItem(f, spec.label));
    },
    ...spec,
  });
}

function celestrakGroup(spec) {
  return api({
    pillar: "world",
    kind: "metric",
    priority: 3,
    url: `https://celestrak.org/NORAD/elements/gp.php?GROUP=${spec.group}&FORMAT=json`,
    fetchOptions: { timeout: 30000 },
    map(rows) {
      const list = Array.isArray(rows) ? rows : [];
      const launchRank = (row) => {
        const m = String(row.OBJECT_ID || "").match(/^(\d{4})-(\d{3})/);
        return m ? Number(m[1]) * 1000 + Number(m[2]) : 0;
      };
      const newest = [...list].sort((a, b) => launchRank(b) - launchRank(a)).slice(0, 8);
      const head = {
        title: `${spec.label}: ${list.length.toLocaleString("en-US")} tracked objects`,
        summary: `CelesTrak ${spec.group} catalog currently lists ${list.length} objects.`,
        sound: `CelesTrak tracks ${list.length} ${spec.label.toLowerCase()} objects.`,
        url: `https://celestrak.org/NORAD/elements/index.php?GROUP=${spec.group}&FORMAT=tle`,
        tags: ["celestrak", "satellites", spec.group],
        kind: "metric",
        metrics: { objects: list.length },
        key: `${spec.group}-count`,
      };
      const rest = newest.map((row) => ({
        title: `${row.OBJECT_NAME} (${row.OBJECT_ID})`,
        summary: `${spec.label} satellite NORAD ${row.NORAD_CAT_ID}, inclination ${num(row.INCLINATION)?.toFixed(1)}°, period ${num(1440 / num(row.MEAN_MOTION))?.toFixed(1)} min.`,
        url: `https://celestrak.org/satcat/tle.php?CATNR=${row.NORAD_CAT_ID}`,
        timestamp: row.EPOCH,
        tags: ["celestrak", spec.group],
        kind: "metric",
        metrics: { norad: num(row.NORAD_CAT_ID), inclination: num(row.INCLINATION), mean_motion: num(row.MEAN_MOTION) },
        key: String(row.NORAD_CAT_ID),
      }));
      return [head, ...rest];
    },
    ...spec,
  });
}

const WMO = {
  0: "clear",
  1: "mostly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "rime fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  80: "rain showers",
  81: "rain showers",
  82: "violent showers",
  95: "thunderstorm",
  96: "thunderstorm with hail",
  99: "severe thunderstorm",
};

function meteoCity(spec) {
  return api({
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 30,
    url: `https://api.open-meteo.com/v1/forecast?latitude=${spec.lat}&longitude=${spec.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=GMT`,
    map(json) {
      const c = json.current || {};
      const sky = WMO[c.weather_code] || "mixed conditions";
      return [
        {
          title: `${spec.city}: ${Math.round(c.temperature_2m)}°F, ${sky}`,
          summary: `${spec.city} feels like ${Math.round(c.apparent_temperature)}°F, humidity ${c.relative_humidity_2m}%, wind ${c.wind_speed_10m} mph, precip ${c.precipitation} in.`,
          sound: `${spec.city} is ${Math.round(c.temperature_2m)}°F and ${sky}.`,
          url: `https://open-meteo.com/en/docs#latitude=${spec.lat}&longitude=${spec.lon}`,
          timestamp: c.time ? `${c.time}:00Z` : undefined,
          tags: ["weather", spec.city.toLowerCase(), "open-meteo"],
          kind: "metric",
          metrics: { temp_f: num(c.temperature_2m), humidity: num(c.relative_humidity_2m), wind_mph: num(c.wind_speed_10m), weather_code: num(c.weather_code) },
          geo: { lat: spec.lat, lon: spec.lon, country: "US" },
          key: spec.id,
        },
      ];
    },
    ...spec,
  });
}

function openalexList(spec) {
  return api({
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 60,
    map(json) {
      return (json.results || []).map((row) => spec.row(row)).filter(Boolean);
    },
    ...spec,
  });
}

function peerRows(rows) {
  return Array.isArray(rows) ? rows : [];
}

export const WAVE2_ADAPTERS = [
  /* ---------- Business / government ---------- */
  rss({
    id: "fedreg_rss",
    name: "Federal Register RSS",
    pillar: "business",
    url: "https://www.federalregister.gov/documents/current.rss",
    tags: ["federal-register", "regulation"],
    kind: "filing",
    limit: 15,
  }),
  api({
    id: "usaspending_agencies",
    name: "USAspending agencies",
    pillar: "business",
    kind: "metric",
    priority: 3,
    ttlMinutes: 360,
    url: "https://api.usaspending.gov/api/v2/references/toptier_agencies/",
    map(json) {
      return (json.results || [])
        .sort((a, b) => (num(b.obligated_amount) || 0) - (num(a.obligated_amount) || 0))
        .slice(0, 12)
        .map((a) => ({
          title: `${a.agency_name}${a.abbreviation ? ` (${a.abbreviation})` : ""}`,
          summary: `Obligated ${fmtUsd(a.obligated_amount)} · outlays ${fmtUsd(a.outlay_amount)} · budget authority ${fmtUsd(a.budget_authority_amount)}.`,
          sound: `${a.agency_name} has obligated ${fmtUsd(a.obligated_amount)} this fiscal year.`,
          url: `https://www.usaspending.gov/agency/${a.agency_slug || ""}`,
          tags: ["usaspending", "federal-budget", a.abbreviation],
          kind: "metric",
          metrics: { obligated_usd: num(a.obligated_amount), outlay_usd: num(a.outlay_amount), budget_authority_usd: num(a.budget_authority_amount) },
          key: a.toptier_code || a.agency_id || a.agency_name,
        }));
    },
  }),
  api({
    id: "gleif_lei",
    name: "GLEIF new LEIs",
    pillar: "business",
    kind: "filing",
    priority: 3,
    url: "https://api.gleif.org/api/v1/lei-records?page%5Bsize%5D=15&sort=-registration.initialRegistrationDate",
    fetchOptions: { headers: { Accept: "application/vnd.api+json" } },
    map(json) {
      return (json.data || []).map((rec) => {
        const a = rec.attributes || {};
        const name = a.entity?.legalName?.name || a.lei;
        const country = a.entity?.legalAddress?.country;
        return {
          title: `New LEI: ${name}`,
          summary: `${name} (${country || "n/a"}) registered LEI ${a.lei}, status ${a.registration?.status || "n/a"}.`,
          sound: `${name} registered a new legal entity identifier.`,
          url: `https://search.gleif.org/#/record/${a.lei}`,
          timestamp: a.registration?.initialRegistrationDate,
          tags: ["gleif", "lei", country],
          kind: "filing",
          key: a.lei,
        };
      });
    },
  }),
  api({
    id: "treasury_mts",
    name: "Treasury MTS",
    pillar: "business",
    kind: "metric",
    priority: 2,
    ttlMinutes: 720,
    url: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_1?sort=-record_date&page%5Bsize%5D=12",
    map(json) {
      return (json.data || []).map((row, i) => {
        const label = row.classification_desc || row.line_code_nm || "Monthly Treasury Statement";
        const receipts = num(row.current_month_gross_rcpt_amt);
        const outlays = num(row.current_month_gross_outly_amt);
        const balance = num(row.current_month_dfct_sur_amt);
        return {
          title: `MTS ${row.record_date}: ${label}`,
          summary: `Receipts ${fmtUsd(receipts)} · outlays ${fmtUsd(outlays)} · surplus/deficit ${fmtUsd(balance)}.`,
          sound: `Treasury ${label}: receipts ${fmtUsd(receipts)}, outlays ${fmtUsd(outlays)}.`,
          url: "https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/",
          timestamp: row.record_date,
          tags: ["treasury", "mts", "deficit"],
          kind: "metric",
          metrics: { receipts_usd: receipts, outlays_usd: outlays, balance_usd: balance },
          key: `${row.record_date}-${row.classification_id || i}`,
        };
      });
    },
  }),
  api({
    id: "worldbank_gdp",
    name: "World Bank GDP",
    pillar: "business",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    url: "https://api.worldbank.org/v2/country/WLD;USA;CHN;IND;JPN;DEU;GBR/indicator/NY.GDP.MKTP.CD?format=json&mrnev=1&per_page=20",
    map(json) {
      return (Array.isArray(json) ? json[1] || [] : [])
        .filter((row) => row.value != null)
        .sort((a, b) => b.value - a.value)
        .map((row) => ({
          title: `${row.country?.value} GDP ${fmtUsd(row.value)} (${row.date})`,
          summary: `World Bank nominal GDP for ${row.country?.value}, ${row.date}: ${fmtUsd(row.value)}.`,
          sound: `${row.country?.value} GDP was ${fmtUsd(row.value)} in ${row.date}.`,
          url: `https://data.worldbank.org/indicator/NY.GDP.MKTP.CD?locations=${row.country?.id}`,
          timestamp: `${row.date}-12-31`,
          tags: ["worldbank", "gdp", row.country?.id],
          kind: "metric",
          metrics: { gdp_usd: row.value },
          key: `${row.countryiso3code || row.country?.id}-${row.date}`,
        }));
    },
  }),
  api({
    id: "bls_cpi",
    name: "BLS CPI-U",
    pillar: "business",
    kind: "metric",
    priority: 2,
    ttlMinutes: 720,
    url: "https://api.bls.gov/publicAPI/v1/timeseries/data/CUUR0000SA0",
    map(json) {
      const data = json.Results?.series?.[0]?.data || [];
      return data.slice(0, 6).map((row, i) => {
        const prior = data.find((d) => d.period === row.period && Number(d.year) === Number(row.year) - 1);
        const yoy = prior ? ((num(row.value) / num(prior.value)) - 1) * 100 : null;
        return {
          title: `CPI-U ${row.periodName} ${row.year}: ${row.value}`,
          summary: `US CPI-U all items index ${row.value}${yoy != null ? ` (${fmtPct(yoy)} y/y)` : ""}.`,
          sound: `US consumer prices index ${row.value} for ${row.periodName} ${row.year}${yoy != null ? `, ${fmtPct(yoy)} year over year` : ""}.`,
          url: "https://www.bls.gov/cpi/",
          timestamp: `${row.year}-${row.period.replace("M", "")}-01`,
          tags: ["bls", "cpi", "inflation"],
          kind: "metric",
          metrics: { index: num(row.value), yoy_pct: yoy },
          key: `cpi-${row.year}-${row.period}-${i}`,
        };
      });
    },
  }),
  api({
    id: "fec_candidates",
    name: "FEC candidates",
    pillar: "business",
    kind: "filing",
    priority: 3,
    url: "https://api.open.fec.gov/v1/candidates/?api_key=DEMO_KEY&sort=-load_date&per_page=12",
    map(json) {
      return (json.results || []).map((c) => ({
        title: `${c.name} · ${c.office_full || c.office}`,
        summary: `${c.party_full || c.party || "Party n/a"} candidate for ${c.office_full || c.office}${c.state ? ` in ${c.state}` : ""}; election years ${(c.election_years || []).join(", ")}.`,
        sound: `FEC lists ${c.name} as a ${c.party_full || ""} candidate for ${c.office_full || c.office}.`,
        url: `https://www.fec.gov/data/candidate/${c.candidate_id}/`,
        timestamp: c.load_date,
        tags: ["fec", "campaign-finance", c.state],
        kind: "filing",
        key: c.candidate_id,
      }));
    },
  }),
  adapter({
    id: "cisa_kev",
    name: "CISA KEV",
    pillar: "tech",
    kind: "alert",
    priority: 1,
    ttlMinutes: 60,
    url: "https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json",
    async collect() {
      let json;
      try {
        json = await fetchJson(this.url, { timeout: 30000 });
      } catch {
        json = await fetchJson("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", { timeout: 30000 });
      }
      const newest = (json.vulnerabilities || [])
        .slice()
        .sort((a, b) => Date.parse(b.dateAdded) - Date.parse(a.dateAdded))
        .slice(0, 40);
      const epss = await loadEpss(newest.map((row) => row.cveID));
      return newest.map((v) => {
        const score = epss.get(v.cveID);
        return mk({
          title: `${v.cveID}: ${v.vulnerabilityName}`,
          summary: clip(`${v.vendorProject} ${v.product}. ${v.shortDescription}`, 280),
          sound: `CISA added ${v.cveID} (${v.vendorProject} ${v.product}) to its exploited-vulnerabilities list.`,
          url: `https://nvd.nist.gov/vuln/detail/${v.cveID}`,
          timestamp: v.dateAdded,
          tags: ["cisa", "kev", "security", v.vendorProject, v.product],
          kind: "alert",
          metrics: {
            ransomware: v.knownRansomwareCampaignUse === "Known",
            due: v.dueDate,
            epss: score?.epss ?? null,
            percentile: score?.percentile ?? null,
          },
          key: v.cveID,
        });
      });
    },
  }),
  adapter({
    id: "nvd_cves_recent",
    name: "NVD recent CVEs",
    pillar: "tech",
    kind: "alert",
    priority: 2,
    url: "https://services.nvd.nist.gov/rest/json/cves/2.0",
    async collect() {
      const end = new Date();
      const start = new Date(end.getTime() - 2 * 86400000);
      const url = `${this.url}?lastModStartDate=${nvdStamp(start)}&lastModEndDate=${nvdStamp(end)}&resultsPerPage=200`;
      const json = await fetchJson(url, { timeout: 30000 });
      const scored = (json.vulnerabilities || [])
        .map((v) => v.cve)
        .filter(Boolean)
        .map((cve) => {
          const desc = cve.descriptions?.find((d) => d.lang === "en")?.value || cve.id;
          const metric = cve.metrics?.cvssMetricV31?.[0]?.cvssData || cve.metrics?.cvssMetricV40?.[0]?.cvssData || cve.metrics?.cvssMetricV2?.[0]?.cvssData;
          return { cve, desc, metric, score: num(metric?.baseScore) || 0 };
        })
        .sort((a, b) => b.score - a.score || Date.parse(b.cve.lastModified || b.cve.published) - Date.parse(a.cve.lastModified || a.cve.published));
      const picked = scored.filter((row) => row.score >= 7).slice(0, 20);
      const rows = (picked.length ? picked : scored.slice(0, 20));
      const epss = await loadEpss(rows.map((row) => row.cve.id));
      return rows.map(({ cve, desc, metric, score }) =>
        mk({
          title: `${cve.id}: ${clip(desc, 140)}`,
          summary: desc,
          sound: `${cve.id}${metric ? ` CVSS ${metric.baseScore}` : ""}: ${clip(desc, 110)}`,
          url: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
          timestamp: cve.lastModified || cve.published,
          tags: ["nvd", "cve", "security"],
          kind: "alert",
          metrics: { cvss: score || null, severity: metric?.baseSeverity || "", epss: epss.get(cve.id)?.epss ?? null },
          key: cve.id,
        }),
      );
    },
  }),

  /* ---------- Markets / crypto / FX ---------- */
  api({
    id: "coinlore_tickers",
    name: "CoinLore top coins",
    pillar: "markets",
    kind: "metric",
    url: "https://api.coinlore.net/api/tickers/?start=0&limit=20",
    map(json) {
      return (json.data || []).map((c) => ({
        title: `${c.name} (${c.symbol})`,
        summary: `${c.symbol} ${fmtUsd(c.price_usd)} (${fmtPct(num(c.percent_change_24h))} 24h), market cap ${fmtUsd(c.market_cap_usd)}, rank ${c.rank}.`,
        sound: `${c.symbol} trades at ${fmtUsd(c.price_usd)}, ${fmtPct(num(c.percent_change_24h))} in 24 hours.`,
        url: `https://www.coinlore.com/coin/${c.nameid}`,
        tags: [c.symbol, "coinlore", "crypto"],
        kind: "metric",
        metrics: { price_usd: num(c.price_usd), change_pct: num(c.percent_change_24h), market_cap_usd: num(c.market_cap_usd), rank: num(c.rank) },
        key: c.id,
      }));
    },
  }),
  api({
    id: "coinbase_rates",
    name: "Coinbase exchange rates",
    pillar: "markets",
    kind: "metric",
    url: "https://api.coinbase.com/v2/exchange-rates?currency=USD",
    map(json) {
      const rates = json.data?.rates || {};
      const crypto = ["BTC", "ETH", "SOL", "XRP", "DOGE", "ADA", "AVAX", "LINK"];
      const fiat = ["EUR", "GBP", "JPY", "CAD", "CHF", "CNY"];
      const now = new Date().toISOString();
      const coins = crypto
        .filter((sym) => num(rates[sym]) > 0)
        .map((sym) => {
          const price = 1 / num(rates[sym]);
          return {
            title: `${sym}/USD ${fmtUsd(price)}`,
            summary: `Coinbase implied ${sym} price ${fmtUsd(price)}.`,
            sound: `${sym} is ${fmtUsd(price)} on Coinbase rates.`,
            url: `https://www.coinbase.com/price/${sym.toLowerCase()}`,
            timestamp: now,
            tags: [sym, "coinbase"],
            kind: "metric",
            metrics: { price_usd: price },
            key: `cb-${sym}`,
          };
        });
      const fx = fiat
        .filter((sym) => num(rates[sym]))
        .map((sym) => ({
          title: `USD/${sym} ${num(rates[sym]).toFixed(4)}`,
          summary: `1 USD buys ${num(rates[sym]).toFixed(4)} ${sym} (Coinbase rates).`,
          sound: `One dollar is ${num(rates[sym]).toFixed(3)} ${sym}.`,
          url: "https://www.coinbase.com/",
          timestamp: now,
          tags: ["fx", sym, "coinbase"],
          kind: "metric",
          metrics: { rate: num(rates[sym]) },
          key: `cb-fx-${sym}`,
        }));
      return [...coins, ...fx];
    },
  }),
  api({
    id: "binance_ticker24",
    name: "Binance 24h movers",
    pillar: "markets",
    kind: "metric",
    url: "https://data-api.binance.vision/api/v3/ticker/24hr",
    fetchOptions: { timeout: 25000 },
    map(rows) {
      const junk = /(UP|DOWN|BULL|BEAR)USDT$/;
      return (Array.isArray(rows) ? rows : [])
        .filter((row) => row.symbol?.endsWith("USDT") && !junk.test(row.symbol) && num(row.quoteVolume) > 1_000_000)
        .sort((a, b) => Math.abs(num(b.priceChangePercent) || 0) - Math.abs(num(a.priceChangePercent) || 0))
        .slice(0, 20)
        .map((row) => {
          const change = num(row.priceChangePercent);
          const price = num(row.lastPrice);
          const base = row.symbol.replace("USDT", "");
          return {
            title: `${base} ${fmtPct(change)}`,
            summary: `${row.symbol} ${fmtUsd(price)} (${fmtPct(change)} 24h), quote volume ${fmtUsd(row.quoteVolume)}.`,
            sound: `${base} moved ${fmtPct(change)} in 24 hours to ${fmtUsd(price)} on Binance.`,
            url: `https://www.binance.com/en/trade/${row.symbol}`,
            timestamp: num(row.closeTime) || undefined,
            tags: [base, "binance", "movers"],
            kind: "metric",
            metrics: { symbol: row.symbol, price_usd: price, change_pct: change, volume_usd: num(row.quoteVolume) },
            key: `t24-${row.symbol}`,
          };
        });
    },
  }),
  api({
    id: "binance_prices",
    name: "Binance majors",
    pillar: "markets",
    kind: "metric",
    ttlMinutes: 5,
    url: `https://data-api.binance.vision/api/v3/ticker/price?symbols=${encodeURIComponent(
      JSON.stringify(["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "ADAUSDT", "DOGEUSDT", "AVAXUSDT"]),
    )}`,
    map(rows) {
      const now = new Date().toISOString();
      return (Array.isArray(rows) ? rows : []).map((row) => {
        const base = row.symbol.replace("USDT", "");
        return {
          title: `${base}/USDT ${fmtUsd(row.price)}`,
          summary: `Binance spot ${row.symbol} last price ${fmtUsd(row.price)}.`,
          sound: `${base} is ${fmtUsd(row.price)} on Binance.`,
          url: `https://www.binance.com/en/trade/${row.symbol}`,
          timestamp: now,
          tags: [base, "binance", "spot"],
          kind: "metric",
          metrics: { symbol: row.symbol, price_usd: num(row.price) },
          key: `bp-${row.symbol}`,
        };
      });
    },
  }),
  api({
    id: "open_er_api",
    name: "Open ER-API rates",
    pillar: "markets",
    kind: "metric",
    ttlMinutes: 120,
    url: "https://open.er-api.com/v6/latest/USD",
    map(json) {
      const rates = json.rates || {};
      const ts = json.time_last_update_unix;
      return ["EUR", "GBP", "JPY", "CNY", "INR", "CAD", "AUD", "CHF", "MXN", "BRL", "KRW", "TRY"]
        .filter((code) => num(rates[code]))
        .map((code) => ({
          title: `USD/${code} ${num(rates[code]).toFixed(4)}`,
          summary: `1 USD = ${num(rates[code]).toFixed(4)} ${code} (open.er-api.com).`,
          sound: `One US dollar buys ${num(rates[code]).toFixed(2)} ${code}.`,
          url: "https://www.exchangerate-api.com/docs/free",
          timestamp: ts,
          tags: ["fx", code, "usd"],
          kind: "metric",
          metrics: { rate: num(rates[code]) },
          key: `er-${code}`,
        }));
    },
  }),
  api({
    id: "fawaz_currency",
    name: "Fawaz currency API",
    pillar: "markets",
    kind: "metric",
    ttlMinutes: 240,
    url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
    map(json) {
      const rates = json.usd || {};
      return ["eur", "gbp", "jpy", "btc", "eth", "xau", "xag", "cny", "inr", "chf"]
        .filter((code) => num(rates[code]))
        .map((code) => ({
          title: `USD/${code.toUpperCase()} ${num(rates[code]) < 0.01 ? num(rates[code]).toExponential(3) : num(rates[code]).toFixed(4)}`,
          summary: `1 USD = ${num(rates[code])} ${code.toUpperCase()} on ${json.date}.`,
          sound: `One dollar equals ${clip(num(rates[code]), 10)} ${code.toUpperCase()}.`,
          url: "https://github.com/fawazahmed0/exchange-api",
          timestamp: json.date,
          tags: ["fx", code, "usd"],
          kind: "metric",
          metrics: { rate: num(rates[code]) },
          key: `fawaz-${code}-${json.date}`,
        }));
    },
  }),
  api({
    id: "coingecko_exchanges",
    name: "CoinGecko exchanges",
    pillar: "markets",
    kind: "metric",
    ttlMinutes: 60,
    url: "https://api.coingecko.com/api/v3/exchanges?per_page=15&page=1",
    map(rows) {
      return peerRows(rows).map((ex) => ({
        title: `${ex.name} · trust ${ex.trust_score ?? "n/a"}`,
        summary: `24h volume ${num(ex.trade_volume_24h_btc)?.toLocaleString("en-US", { maximumFractionDigits: 0 })} BTC · ${ex.country || "n/a"} · est. ${ex.year_established || "n/a"}.`,
        sound: `${ex.name} did ${num(ex.trade_volume_24h_btc)?.toFixed(0)} BTC of volume in 24 hours.`,
        url: ex.url,
        tags: ["coingecko", "exchange", ex.name],
        kind: "metric",
        metrics: { trust_score: num(ex.trust_score), volume_btc: num(ex.trade_volume_24h_btc), rank: num(ex.trust_score_rank) },
        key: ex.id,
      }));
    },
  }),
  api({
    id: "coingecko_markets_p2",
    name: "CoinGecko markets p2",
    pillar: "markets",
    kind: "metric",
    ttlMinutes: 30,
    url: "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=25&page=2&price_change_percentage=24h",
    map(rows) {
      return peerRows(rows).map((c) => ({
        title: `${c.name} (${String(c.symbol).toUpperCase()})`,
        summary: `${fmtUsd(c.current_price)} (${fmtPct(c.price_change_percentage_24h)} 24h), market cap ${fmtUsd(c.market_cap)}, rank ${c.market_cap_rank}.`,
        sound: `${c.name} is ${fmtUsd(c.current_price)}, ${fmtPct(c.price_change_percentage_24h)} today.`,
        url: `https://www.coingecko.com/en/coins/${c.id}`,
        timestamp: c.last_updated,
        tags: [String(c.symbol).toUpperCase(), "coingecko"],
        kind: "metric",
        metrics: { price_usd: num(c.current_price), change_pct: num(c.price_change_percentage_24h), market_cap_usd: num(c.market_cap), rank: num(c.market_cap_rank) },
        key: c.id,
      }));
    },
  }),
  api({
    id: "coingecko_nft",
    name: "CoinGecko NFTs",
    pillar: "markets",
    kind: "metric",
    priority: 3,
    ttlMinutes: 120,
    url: "https://api.coingecko.com/api/v3/nfts/list?order=market_cap_usd_desc&per_page=15&page=1",
    map(rows) {
      return peerRows(rows).map((n) => ({
        title: `${n.name}${n.symbol ? ` (${n.symbol})` : ""}`,
        summary: `NFT collection on ${n.asset_platform_id || "unknown chain"}, contract ${clip(n.contract_address || "n/a", 20)}.`,
        sound: `${n.name} is a top NFT collection on ${n.asset_platform_id || "chain"}.`,
        url: `https://www.coingecko.com/en/nft/${n.id}`,
        tags: ["nft", n.asset_platform_id, "coingecko"],
        kind: "metric",
        key: n.id,
      }));
    },
  }),
  api({
    id: "mempool_pools",
    name: "Mempool mining pools",
    pillar: "markets",
    kind: "metric",
    ttlMinutes: 60,
    url: "https://mempool.space/api/v1/mining/pools/1w",
    map(json) {
      const total = num(json.blockCount) || 0;
      return (json.pools || []).slice(0, 10).map((pool) => {
        const share = total ? (pool.blockCount / total) * 100 : null;
        return {
          title: `${pool.name}: ${pool.blockCount} blocks (1w)`,
          summary: `${pool.name} mined ${pool.blockCount} of ${total} Bitcoin blocks this week${share != null ? ` (${share.toFixed(1)}%)` : ""}.`,
          sound: `${pool.name} mined ${share != null ? `${share.toFixed(0)}%` : "a share"} of Bitcoin blocks this week.`,
          url: `https://mempool.space/mining/pool/${pool.slug || pool.poolId}`,
          tags: ["bitcoin", "mining", pool.name],
          kind: "metric",
          metrics: { blocks: pool.blockCount, share_pct: share, rank: pool.rank },
          key: `pool-${pool.poolId}`,
        };
      });
    },
  }),
  api({
    id: "gemini_btcusd",
    name: "Gemini BTC/USD",
    pillar: "markets",
    kind: "metric",
    ttlMinutes: 5,
    url: "https://api.gemini.com/v1/pubticker/btcusd",
    map(t) {
      return [
        {
          title: `Gemini BTC/USD ${fmtUsd(t.last)}`,
          summary: `Bid ${fmtUsd(t.bid)} · ask ${fmtUsd(t.ask)} · 24h volume ${num(t.volume?.BTC)?.toFixed(1)} BTC.`,
          sound: `Bitcoin last traded at ${fmtUsd(t.last)} on Gemini.`,
          url: "https://www.gemini.com/prices/bitcoin",
          timestamp: t.volume?.timestamp,
          tags: ["BTC", "gemini"],
          kind: "metric",
          metrics: { price_usd: num(t.last), bid: num(t.bid), ask: num(t.ask), volume_btc: num(t.volume?.BTC) },
          key: "gemini-btcusd",
        },
      ];
    },
  }),
  api({
    id: "okx_spot_top",
    name: "OKX spot top",
    pillar: "markets",
    kind: "metric",
    url: "https://www.okx.com/api/v5/market/tickers?instType=SPOT",
    fetchOptions: { timeout: 25000 },
    map(json) {
      return (json.data || [])
        .filter((t) => t.instId?.endsWith("-USDT"))
        .sort((a, b) => num(b.volCcy24h) - num(a.volCcy24h))
        .slice(0, 15)
        .map((t) => {
          const last = num(t.last);
          const open = num(t.open24h);
          const change = open ? ((last / open) - 1) * 100 : null;
          return {
            title: `${t.instId} ${fmtUsd(last)}`,
            summary: `OKX ${t.instId} ${fmtUsd(last)} (${fmtPct(change)} 24h), volume ${fmtUsd(t.volCcy24h)}.`,
            sound: `${t.instId.replace("-USDT", "")} is ${fmtUsd(last)}, ${fmtPct(change)} on OKX.`,
            url: `https://www.okx.com/trade-spot/${t.instId.toLowerCase()}`,
            timestamp: num(t.ts) || undefined,
            tags: [t.instId.replace("-USDT", ""), "okx"],
            kind: "metric",
            metrics: { price_usd: last, change_pct: change, volume_usd: num(t.volCcy24h) },
            key: `okx-${t.instId}`,
          };
        });
    },
  }),
  api({
    id: "deribit_btc",
    name: "Deribit BTC futures",
    pillar: "markets",
    kind: "metric",
    ttlMinutes: 15,
    url: "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=future",
    map(json) {
      return (json.result || [])
        .sort((a, b) => (num(b.open_interest) || 0) - (num(a.open_interest) || 0))
        .slice(0, 8)
        .map((r) => ({
          title: `${r.instrument_name} ${fmtUsd(r.mark_price)}`,
          summary: `Mark ${fmtUsd(r.mark_price)} · open interest ${fmtUsd(r.open_interest)} · 24h volume ${num(r.volume_usd) != null ? fmtUsd(r.volume_usd) : "n/a"}.`,
          sound: `Deribit ${r.instrument_name} marks at ${fmtUsd(r.mark_price)}.`,
          url: `https://www.deribit.com/futures/${r.base_currency || "BTC"}`,
          timestamp: r.creation_timestamp,
          tags: ["BTC", "deribit", "futures"],
          kind: "metric",
          metrics: { mark_usd: num(r.mark_price), open_interest: num(r.open_interest), volume_usd: num(r.volume_usd), change_pct: num(r.price_change) },
          key: `deribit-${r.instrument_name}`,
        }));
    },
  }),
  api({
    id: "bitstamp_btcusd",
    name: "Bitstamp BTC/USD",
    pillar: "markets",
    kind: "metric",
    delivery: "snapshot_json",
    url: "https://www.bitstamp.net/api/v2/ticker/btcusd/",
    map(t) {
      return [
        {
          title: `Bitstamp BTC/USD ${fmtUsd(t.last)}`,
          summary: `High ${fmtUsd(t.high)} · low ${fmtUsd(t.low)} · VWAP ${fmtUsd(t.vwap)} · 24h change ${fmtPct(num(t.percent_change_24))}.`,
          sound: `Bitcoin is ${fmtUsd(t.last)} on Bitstamp.`,
          url: "https://www.bitstamp.net/markets/btc/usd/",
          timestamp: num(t.timestamp),
          tags: ["BTC", "bitstamp"],
          kind: "metric",
          metrics: { price_usd: num(t.last), high: num(t.high), low: num(t.low), change_pct: num(t.percent_change_24) },
          key: "bitstamp-btcusd",
        },
      ];
    },
  }),

  /* ---------- Hacker News ---------- */
  hnList({ id: "hn_top", name: "HN top", pillar: "tech", priority: 1, list: "topstories", limit: 20, tags: ["hacker-news", "top"] }),
  hnList({ id: "hn_new", name: "HN new", pillar: "tech", list: "newstories", limit: 15, tags: ["hacker-news", "new"] }),
  hnList({ id: "hn_best", name: "HN best", pillar: "tech", priority: 1, list: "beststories", limit: 15, tags: ["hacker-news", "best"] }),
  hnList({ id: "hn_show", name: "HN Show", pillar: "tech", list: "showstories", limit: 15, tags: ["hacker-news", "show-hn"] }),
  hnList({ id: "hn_ask", name: "HN Ask", pillar: "tech", list: "askstories", limit: 15, tags: ["hacker-news", "ask-hn"] }),
  hnList({ id: "hn_jobs", name: "HN jobs", pillar: "jobs", priority: 3, list: "jobstories", limit: 15, kind: "job", tags: ["hacker-news", "job"] }),
  api({
    id: "hn_algolia_hiring",
    name: "HN who is hiring",
    pillar: "jobs",
    kind: "job",
    priority: 2,
    ttlMinutes: 120,
    url: "https://hn.algolia.com/api/v1/search_by_date?query=%22who%20is%20hiring%22&tags=story,author_whoishiring&hitsPerPage=8",
    map(json) {
      return (json.hits || []).map((hit) => ({
        title: hit.title,
        summary: `${hit.num_comments || 0} comments · ${hit.points || 0} points · posted by ${hit.author}.`,
        sound: `${hit.title}: ${hit.num_comments || 0} comments so far.`,
        url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
        timestamp: hit.created_at,
        tags: ["hacker-news", "hiring"],
        kind: "job",
        metrics: { points: hit.points || 0, comments: hit.num_comments || 0 },
        key: hit.objectID,
      }));
    },
  }),

  /* ---------- Tech / OSS / packages ---------- */
  api({
    id: "hf_datasets_trending",
    name: "HF datasets trending",
    pillar: "tech",
    kind: "metric",
    url: "https://huggingface.co/api/datasets?sort=trendingScore&limit=20",
    map(rows) {
      return peerRows(rows).map((d) => ({
        title: d.id,
        summary: `${d.likes || 0} likes · ${d.downloads || 0} downloads · ${(d.tags || []).slice(0, 4).join(", ")}.`,
        sound: `Hugging Face dataset ${d.id} is trending with ${d.likes || 0} likes.`,
        url: `https://huggingface.co/datasets/${d.id}`,
        timestamp: d.lastModified || d.createdAt,
        tags: ["huggingface", "dataset", ...(d.tags || []).slice(0, 2)],
        kind: "metric",
        metrics: { likes: d.likes || 0, downloads: d.downloads || 0, trending: num(d.trendingScore) },
        key: d.id,
      }));
    },
  }),
  api({
    id: "hf_spaces_trending",
    name: "HF spaces trending",
    pillar: "tech",
    kind: "metric",
    url: "https://huggingface.co/api/spaces?sort=trendingScore&limit=20",
    map(rows) {
      return peerRows(rows).map((s) => ({
        title: s.id,
        summary: `${s.likes || 0} likes · SDK ${s.sdk || "n/a"} · ${(s.tags || []).slice(0, 4).join(", ")}.`,
        sound: `Hugging Face Space ${s.id} is trending with ${s.likes || 0} likes.`,
        url: `https://huggingface.co/spaces/${s.id}`,
        timestamp: s.lastModified || s.createdAt,
        tags: ["huggingface", "space", s.sdk],
        kind: "metric",
        metrics: { likes: s.likes || 0, trending: num(s.trendingScore) },
        key: s.id,
      }));
    },
  }),
  rss({
    id: "pypi_packages_rss",
    name: "PyPI new packages",
    pillar: "tech",
    url: "https://pypi.org/rss/packages.xml",
    tags: ["python", "pypi", "new-package"],
    kind: "release",
    limit: 12,
  }),
  rss({
    id: "theregister_rss",
    name: "The Register",
    pillar: "tech",
    url: "https://www.theregister.com/headlines.atom",
    tags: ["theregister", "it-news"],
    limit: 12,
  }),
  api({
    id: "gitlab_projects",
    name: "GitLab projects",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    url: "https://gitlab.com/api/v4/projects?order_by=last_activity_at&sort=desc&visibility=public&per_page=15&simple=false&statistics=false",
    map(rows) {
      return peerRows(rows).map((p) => ({
        title: p.name_with_namespace || p.path_with_namespace,
        summary: clip(p.description || `${p.star_count || 0} stars · ${p.forks_count || 0} forks`, 280),
        sound: `GitLab project ${p.path_with_namespace} was just active.`,
        url: p.web_url,
        timestamp: p.last_activity_at,
        tags: ["gitlab", ...(p.topics || []).slice(0, 3)],
        kind: "metric",
        metrics: { stars: p.star_count || 0, forks: p.forks_count || 0 },
        key: String(p.id),
      }));
    },
  }),
  api({
    id: "apache_projects",
    name: "Apache projects",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    url: "https://projects.apache.org/json/foundation/projects.json",
    map(json) {
      return Object.entries(json || {})
        .map(([id, p]) => ({ id, ...p }))
        .sort((a, b) => String(b.created || "").localeCompare(String(a.created || "")))
        .slice(0, 12)
        .map((p) => ({
          title: p.name || p.id,
          summary: clip(p.shortdesc || p.description || "Apache Software Foundation project.", 280),
          sound: `Apache ${p.name || p.id}: ${clip(p.shortdesc || "", 120)}`,
          url: p.homepage || `https://projects.apache.org/project.html?${p.id}`,
          timestamp: p.created,
          tags: ["apache", "oss", ...(Array.isArray(p["programming-language"]) ? p["programming-language"].slice(0, 2) : [p["programming-language"]])],
          kind: "metric",
          key: `apache-${p.id}`,
        }));
    },
  }),
  api({
    id: "openml_datasets",
    name: "OpenML datasets",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 360,
    url: "https://www.openml.org/api/v1/json/data/list/limit/15/status/active",
    map(json) {
      return (json.data?.dataset || []).map((d) => ({
        title: `${d.name} (v${d.version})`,
        summary: `${d.NumberOfInstances ?? "?"} instances · ${d.NumberOfFeatures ?? "?"} features · ${d.NumberOfClasses ?? 0} classes · ${d.format || "ARFF"}.`,
        sound: `OpenML dataset ${d.name} has ${d.NumberOfInstances ?? "unknown"} rows.`,
        url: `https://www.openml.org/d/${d.did}`,
        tags: ["openml", "dataset", "machine-learning"],
        kind: "metric",
        metrics: { instances: num(d.NumberOfInstances), features: num(d.NumberOfFeatures) },
        key: `openml-${d.did}`,
      }));
    },
  }),
  api({
    id: "crtsh_github",
    name: "crt.sh github.com",
    pillar: "tech",
    kind: "alert",
    priority: 3,
    ttlMinutes: 60,
    url: "https://crt.sh/?q=github.com&output=json&exclude=expired",
    fetchOptions: { timeout: 40000 },
    map(rows) {
      return peerRows(rows)
        .sort((a, b) => (num(b.id) || 0) - (num(a.id) || 0))
        .slice(0, 15)
        .map((c) => ({
          title: `Certificate: ${String(c.common_name || c.name_value).split("\n")[0]}`,
          summary: clip(`Issuer ${c.issuer_name}. Valid ${String(c.not_before).slice(0, 10)} to ${String(c.not_after).slice(0, 10)}. Names: ${String(c.name_value).replace(/\n/g, ", ")}`, 280),
          sound: `A new TLS certificate was logged for ${String(c.common_name || "github.com").split("\n")[0]}.`,
          url: `https://crt.sh/?id=${c.id}`,
          timestamp: c.entry_timestamp || c.not_before,
          tags: ["certificate-transparency", "github", "tls"],
          kind: "alert",
          key: `crt-${c.id}`,
        }));
    },
  }),

  /* ---------- Research / open data ---------- */
  api({
    id: "openalex_ai_concepts",
    name: "OpenAlex AI concepts",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 360,
    url: "https://api.openalex.org/concepts?search=artificial%20intelligence&per_page=12",
    map(json) {
      return (json.results || []).map((c) => ({
        title: `${c.display_name} (level ${c.level})`,
        summary: clip(c.description || `${c.works_count} works · ${c.cited_by_count} citations`, 280),
        sound: `${c.display_name} has ${num(c.works_count)?.toLocaleString("en-US")} indexed works in OpenAlex.`,
        url: c.id,
        timestamp: c.updated_date,
        tags: ["openalex", "concept", "ai"],
        kind: "metric",
        metrics: { works: c.works_count, citations: c.cited_by_count },
        key: c.id,
      }));
    },
  }),
  openalexList({
    id: "openalex_authors",
    name: "OpenAlex top authors",
    url: "https://api.openalex.org/authors?sort=cited_by_count:desc&per_page=12",
    row: (a) => ({
      title: a.display_name,
      summary: `${num(a.works_count)?.toLocaleString("en-US")} works · ${num(a.cited_by_count)?.toLocaleString("en-US")} citations${a.last_known_institutions?.[0] ? ` · ${a.last_known_institutions[0].display_name}` : ""}.`,
      sound: `${a.display_name} has ${num(a.cited_by_count)?.toLocaleString("en-US")} citations.`,
      url: a.id,
      timestamp: a.updated_date,
      tags: ["openalex", "author"],
      kind: "metric",
      metrics: { works: a.works_count, citations: a.cited_by_count },
      key: a.id,
    }),
  }),
  openalexList({
    id: "openalex_institutions",
    name: "OpenAlex institutions",
    url: "https://api.openalex.org/institutions?sort=works_count:desc&per_page=12",
    row: (i) => ({
      title: i.display_name,
      summary: `${i.type || "institution"} in ${i.country_code || "n/a"} · ${num(i.works_count)?.toLocaleString("en-US")} works · ${num(i.cited_by_count)?.toLocaleString("en-US")} citations.`,
      sound: `${i.display_name} has produced ${num(i.works_count)?.toLocaleString("en-US")} indexed works.`,
      url: i.id,
      timestamp: i.updated_date,
      tags: ["openalex", "institution", i.country_code],
      kind: "metric",
      metrics: { works: i.works_count, citations: i.cited_by_count },
      geo: i.geo?.latitude != null ? { lat: i.geo.latitude, lon: i.geo.longitude, country: i.country_code } : null,
      key: i.id,
    }),
  }),
  openalexList({
    id: "openalex_concepts",
    name: "OpenAlex top concepts",
    url: "https://api.openalex.org/concepts?sort=works_count:desc&per_page=12",
    row: (c) => ({
      title: c.display_name,
      summary: clip(c.description || `${c.works_count} works`, 280),
      sound: `${c.display_name} spans ${num(c.works_count)?.toLocaleString("en-US")} works in OpenAlex.`,
      url: c.id,
      timestamp: c.updated_date,
      tags: ["openalex", "concept"],
      kind: "metric",
      metrics: { works: c.works_count, citations: c.cited_by_count },
      key: c.id,
    }),
  }),
  adapter({
    id: "pubmed_ai",
    name: "PubMed AI",
    pillar: "tech",
    priority: 2,
    kind: "article",
    ttlMinutes: 60,
    url: "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=artificial+intelligence&retmode=json&retmax=12&sort=date",
    async collect() {
      const search = await fetchJson(this.url);
      const ids = search.esearchresult?.idlist || [];
      if (!ids.length) return [];
      const sum = await fetchJson(
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}`,
      );
      const nowMs = Date.now();
      return ids
        .map((id) => sum.result?.[id])
        .filter(Boolean)
        .map((r) =>
          mk({
            title: stripHtml(r.title),
            summary: `${r.source || "PubMed"} · ${(r.authors || []).slice(0, 3).map((a) => a.name).join(", ")} · ${r.epubdate || r.pubdate}.`,
            sound: `New PubMed AI paper: ${clip(stripHtml(r.title), 130)}`,
            url: `https://pubmed.ncbi.nlm.nih.gov/${r.uid}/`,
            timestamp: pickPubMedTimestamp(r, nowMs),
            tags: ["pubmed", "ai", "research"],
            kind: "article",
            key: r.uid,
          }),
        );
    },
  }),
  api({
    id: "europe_pmc_ai",
    name: "Europe PMC AI",
    pillar: "tech",
    kind: "article",
    ttlMinutes: 60,
    url: "https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=artificial%20intelligence%20sort_date:y&format=json&pageSize=12&resultType=lite",
    map(json) {
      const nowMs = Date.now();
      return (json.resultList?.result || []).map((r) => ({
        title: stripHtml(r.title),
        summary: `${r.journalTitle || r.source} · ${r.authorString || "authors n/a"} · ${r.firstIndexDate || r.firstPublicationDate || r.pubYear}.`,
        sound: `Europe PMC AI paper: ${clip(stripHtml(r.title), 140)}`,
        url: `https://europepmc.org/article/${r.source}/${r.id}`,
        timestamp: pickEuropePmcTimestamp(r, nowMs),
        tags: ["europe-pmc", "ai", "research"],
        kind: "article",
        key: `${r.source}-${r.id}`,
      }));
    },
  }),
  api({
    id: "zenodo_recent",
    name: "Zenodo recent",
    pillar: "tech",
    kind: "article",
    priority: 3,
    url: "https://zenodo.org/api/records?sort=mostrecent&size=12",
    map(json) {
      return (json.hits?.hits || []).map((r) => ({
        title: stripHtml(r.metadata?.title || r.title),
        summary: clip(stripHtml(r.metadata?.description || r.metadata?.resource_type?.title || ""), 280),
        sound: `Zenodo ${r.metadata?.resource_type?.title || "record"}: ${clip(stripHtml(r.metadata?.title || ""), 130)}`,
        url: r.links?.self_html || `https://zenodo.org/records/${r.id}`,
        timestamp: r.created || r.metadata?.publication_date,
        tags: ["zenodo", "open-science", r.metadata?.resource_type?.type],
        kind: "article",
        key: `zenodo-${r.id}`,
      }));
    },
  }),
  api({
    id: "figshare_recent",
    name: "Figshare recent",
    pillar: "tech",
    kind: "article",
    priority: 3,
    url: "https://api.figshare.com/v2/articles?page_size=12&order=published_date&order_direction=desc",
    map(rows) {
      return peerRows(rows).map((a) => ({
        title: stripHtml(a.title),
        summary: `${a.defined_type_name || "item"} · DOI ${a.doi || "n/a"}.`,
        sound: `Figshare ${a.defined_type_name || "item"}: ${clip(stripHtml(a.title), 140)}`,
        url: a.url_public_html,
        timestamp: a.published_date,
        tags: ["figshare", "open-science", a.defined_type_name],
        kind: "article",
        key: `figshare-${a.id}`,
      }));
    },
  }),
  api({
    id: "datacite_recent",
    name: "DataCite recent",
    pillar: "tech",
    kind: "article",
    priority: 3,
    url: "https://api.datacite.org/dois?sort=-created&page%5Bsize%5D=12",
    map(json) {
      return (json.data || []).map((d) => {
        const a = d.attributes || {};
        const title = a.titles?.[0]?.title || d.id;
        return {
          title: stripHtml(title),
          summary: clip(`${a.types?.resourceTypeGeneral || "Resource"} · ${a.publisher?.name || a.publisher || "publisher n/a"} · DOI ${d.id}`, 280),
          sound: `New DOI registered via DataCite: ${clip(stripHtml(title), 130)}`,
          url: a.url || `https://doi.org/${d.id}`,
          timestamp: a.created,
          tags: ["datacite", "doi", a.types?.resourceTypeGeneral],
          kind: "article",
          key: `datacite-${d.id}`,
        };
      });
    },
  }),
  api({
    id: "ia_search_ai",
    name: "Internet Archive AI",
    pillar: "tech",
    kind: "article",
    priority: 3,
    url: "https://archive.org/advancedsearch.php?q=artificial+intelligence&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=description&fl%5B%5D=publicdate&fl%5B%5D=downloads&sort%5B%5D=publicdate+desc&rows=12&output=json",
    map(json) {
      return (json.response?.docs || []).map((d) => ({
        title: stripHtml(d.title || d.identifier),
        summary: clip(stripHtml(Array.isArray(d.description) ? d.description[0] : d.description || `${d.downloads || 0} downloads`), 280),
        sound: `Internet Archive added: ${clip(stripHtml(d.title || d.identifier), 130)}`,
        url: `https://archive.org/details/${d.identifier}`,
        timestamp: d.publicdate,
        tags: ["internet-archive", "ai"],
        kind: "article",
        metrics: { downloads: num(d.downloads) },
        key: `ia-${d.identifier}`,
      }));
    },
  }),
  api({
    id: "ror_orgs",
    name: "ROR organizations",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 720,
    url: "https://api.ror.org/v2/organizations?query=university&page=1",
    map(json) {
      return (json.items || []).slice(0, 15).map((o) => {
        const name = o.names?.find((n) => n.types?.includes("ror_display"))?.value || o.names?.[0]?.value || o.name || o.id;
        const loc = o.locations?.[0]?.geonames_details;
        return {
          title: name,
          summary: `${(o.types || []).join(", ") || "organization"}${loc ? ` · ${loc.name}, ${loc.country_code}` : ""}${o.established ? ` · est. ${o.established}` : ""}.`,
          sound: `ROR lists ${name}${loc ? ` in ${loc.name}` : ""}.`,
          url: o.id,
          tags: ["ror", "organization", loc?.country_code],
          kind: "metric",
          geo: loc?.lat != null ? { lat: loc.lat, lon: loc.lng, country: loc.country_code } : null,
          key: o.id,
        };
      });
    },
  }),
  api({
    id: "wikimedia_recentchanges",
    name: "Wikipedia recent changes",
    pillar: "trending",
    kind: "event",
    ttlMinutes: 5,
    url: "https://en.wikipedia.org/w/api.php?action=query&list=recentchanges&rcprop=title%7Cids%7Ctimestamp%7Cuser%7Ccomment%7Csizes&rclimit=20&rctype=edit%7Cnew&rcnamespace=0&format=json&origin=*",
    map(json) {
      return (json.query?.recentchanges || []).map((c) => {
        const delta = (c.newlen || 0) - (c.oldlen || 0);
        return {
          title: `${c.title} (${delta >= 0 ? "+" : ""}${delta})`,
          summary: clip(`${c.type === "new" ? "New page" : "Edit"} by ${c.user}: ${stripHtml(c.comment || "no summary")}`, 280),
          sound: `${c.title} was ${c.type === "new" ? "created" : "edited"} on Wikipedia.`,
          url: `https://en.wikipedia.org/w/index.php?diff=${c.revid}`,
          timestamp: c.timestamp,
          tags: ["wikipedia", "recent-changes"],
          kind: "event",
          metrics: { delta_bytes: delta },
          key: `wp-${c.revid}`,
        };
      });
    },
  }),
  api({
    id: "commons_recentchanges",
    name: "Commons new files",
    pillar: "trending",
    kind: "event",
    priority: 3,
    ttlMinutes: 10,
    url: "https://commons.wikimedia.org/w/api.php?action=query&list=recentchanges&rcprop=title%7Cids%7Ctimestamp%7Cuser%7Ccomment&rclimit=20&rctype=new&rcnamespace=6&format=json&origin=*",
    map(json) {
      return (json.query?.recentchanges || []).map((c) => ({
        title: c.title.replace(/^File:/, ""),
        summary: clip(`Uploaded by ${c.user}${c.comment ? `: ${stripHtml(c.comment)}` : ""}`, 280),
        sound: `New Wikimedia Commons file: ${clip(c.title.replace(/^File:/, ""), 120)}`,
        url: `https://commons.wikimedia.org/wiki/${encodeURIComponent(c.title.replace(/ /g, "_"))}`,
        timestamp: c.timestamp,
        tags: ["wikimedia-commons", "upload"],
        kind: "event",
        key: `commons-${c.revid}`,
      }));
    },
  }),
  api({
    id: "mastodon_trending",
    name: "Mastodon trending posts",
    pillar: "trending",
    kind: "article",
    url: "https://mastodon.social/api/v1/trends/statuses?limit=15",
    map(rows) {
      return peerRows(rows).map((s) => {
        const text = stripHtml(s.content || "");
        return {
          title: clip(text || `Post by @${s.account?.acct}`, 140),
          summary: clip(`@${s.account?.acct}: ${text}`, 280),
          sound: `Trending on Mastodon: ${clip(text, 140)}`,
          url: s.url,
          timestamp: s.created_at,
          tags: ["mastodon", "social", ...(s.tags || []).slice(0, 2).map((t) => t.name)],
          kind: "article",
          metrics: { favourites: s.favourites_count || 0, reblogs: s.reblogs_count || 0, replies: s.replies_count || 0 },
          key: s.id,
        };
      });
    },
  }),
  api({
    id: "mastodon_trending_links",
    name: "Mastodon trending links",
    pillar: "trending",
    kind: "article",
    url: "https://mastodon.social/api/v1/trends/links?limit=15",
    map(rows) {
      return peerRows(rows).map((l) => {
        const uses = (l.history || []).reduce((sum, h) => sum + (num(h.uses) || 0), 0);
        return {
          title: l.title || l.url,
          summary: clip(l.description || `${l.provider_name || "Link"} · ${uses} shares in the last week`, 280),
          sound: `${l.title || l.url} is trending on Mastodon with ${uses} shares.`,
          url: l.url,
          timestamp: l.published_at,
          tags: ["mastodon", "links", l.provider_name],
          kind: "article",
          metrics: { shares_7d: uses },
          key: l.url,
        };
      });
    },
  }),

  /* ---------- World / earth / space ---------- */
  usgsFeed({
    id: "usgs_all_week",
    name: "USGS M4.5+ week",
    label: "Past week",
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson",
    minMag: 4.5,
    top: 25,
  }),
  usgsFeed({
    id: "usgs_m45_month",
    name: "USGS M4.5+ month",
    label: "Past month",
    priority: 3,
    ttlMinutes: 60,
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson",
    minMag: 4.5,
    top: 20,
  }),
  usgsFeed({
    id: "usgs_sig_month",
    name: "USGS significant month",
    label: "Significant",
    priority: 2,
    ttlMinutes: 60,
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_month.geojson",
    bySig: true,
    top: 15,
  }),
  api({
    id: "quake_emsc",
    name: "EMSC quakes",
    pillar: "world",
    kind: "event",
    url: "https://www.seismicportal.eu/fdsnws/event/1/query?limit=15&format=json&minmag=3",
    map(json) {
      return (json.features || []).map((f) => {
        const p = f.properties || {};
        const [lon, lat] = f.geometry?.coordinates || [];
        return {
          title: `M${p.mag} ${p.flynn_region}`,
          summary: `EMSC M${p.mag} ${p.magtype || ""} near ${p.flynn_region}, depth ${p.depth} km.`,
          sound: `Magnitude ${p.mag} earthquake in ${p.flynn_region}.`,
          url: `https://www.emsc-csem.org/Earthquake_information/earthquake.php?id=${p.unid}`,
          timestamp: p.time,
          tags: ["earthquake", "emsc", p.flynn_region],
          kind: "event",
          metrics: { magnitude: num(p.mag), depth_km: num(p.depth) },
          geo: lat != null ? { lat, lon, country: null } : null,
          key: `emsc-${p.unid || f.id}`,
        };
      });
    },
  }),
  api({
    id: "usgs_water",
    name: "USGS streamflow",
    pillar: "world",
    kind: "metric",
    ttlMinutes: 30,
    url: "https://waterservices.usgs.gov/nwis/iv/?format=json&sites=09380000,01646500,07010000,11447650,08074000&parameterCd=00060&siteStatus=active",
    map(json) {
      return (json.value?.timeSeries || []).map((ts) => {
        const site = ts.sourceInfo || {};
        const point = ts.values?.[0]?.value?.at(-1) || {};
        const geo = site.geoLocation?.geogLocation;
        return {
          title: `${site.siteName}: ${point.value} cfs`,
          summary: `Discharge ${point.value} ft³/s at USGS ${site.siteCode?.[0]?.value} (${point.dateTime}).`,
          sound: `${site.siteName} is flowing at ${point.value} cubic feet per second.`,
          url: `https://waterdata.usgs.gov/monitoring-location/${site.siteCode?.[0]?.value}/`,
          timestamp: point.dateTime,
          tags: ["usgs", "streamflow", "water"],
          kind: "metric",
          metrics: { discharge_cfs: num(point.value) },
          geo: geo ? { lat: geo.latitude, lon: geo.longitude, country: "US" } : null,
          key: `water-${site.siteCode?.[0]?.value || "site"}`,
        };
      });
    },
  }),
  api({
    id: "epic_earth",
    name: "NASA EPIC Earth",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 120,
    url: "https://epic.gsfc.nasa.gov/api/natural",
    map(rows) {
      return peerRows(rows).slice(0, 6).map((img) => {
        const [date] = String(img.date).split(" ");
        const path = date.replace(/-/g, "/");
        return {
          title: `EPIC Earth view ${img.date}`,
          summary: clip(img.caption || "DSCOVR EPIC natural-color image of Earth.", 280),
          sound: `DSCOVR captured Earth at ${img.date} UTC.`,
          url: `https://epic.gsfc.nasa.gov/archive/natural/${path}/png/${img.image}.png`,
          timestamp: `${String(img.date).replace(" ", "T")}Z`,
          tags: ["nasa", "epic", "earth"],
          kind: "metric",
          geo: img.centroid_coordinates ? { lat: img.centroid_coordinates.lat, lon: img.centroid_coordinates.lon, country: null } : null,
          key: `epic-${img.identifier}`,
        };
      });
    },
  }),
  api({
    id: "donki_cme",
    name: "NASA DONKI CMEs",
    pillar: "world",
    kind: "event",
    ttlMinutes: 60,
    url: "https://api.nasa.gov/DONKI/CME?api_key=DEMO_KEY",
    async collect() {
      const start = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
      const rows = await fetchJson(`${this.url}&startDate=${start}`);
      return peerRows(rows)
        .reverse()
        .slice(0, 12)
        .map((cme) => {
          const analysis = cme.cmeAnalyses?.find((a) => a.isMostAccurate) || cme.cmeAnalyses?.[0] || {};
          return mk({
            title: `CME ${cme.activityID}${analysis.speed ? ` · ${Math.round(analysis.speed)} km/s` : ""}`,
            summary: clip(cme.note || `Coronal mass ejection from ${cme.sourceLocation || "unknown region"}.`, 280),
            sound: `A coronal mass ejection${analysis.speed ? ` at ${Math.round(analysis.speed)} km/s` : ""} was logged by NASA DONKI.`,
            url: cme.link,
            timestamp: cme.startTime,
            tags: ["nasa", "donki", "cme", "space-weather"],
            kind: "event",
            metrics: { speed_km_s: num(analysis.speed), half_angle: num(analysis.halfAngle) },
            key: cme.activityID,
          });
        });
    },
  }),
  celestrakGroup({ id: "celestrak_active", name: "CelesTrak active", label: "Active satellites", group: "active", ttlMinutes: 120 }),
  celestrakGroup({ id: "celestrak_weather", name: "CelesTrak weather", label: "Weather satellites", group: "weather", ttlMinutes: 120 }),
  celestrakGroup({ id: "celestrak_gps", name: "CelesTrak GPS", label: "GPS satellites", group: "gps-ops", ttlMinutes: 120 }),
  api({
    id: "people_in_space",
    name: "People in space",
    pillar: "world",
    kind: "metric",
    priority: 2,
    ttlMinutes: 360,
    url: "https://corquaid.github.io/international-space-station-APIs/JSON/people-in-space.json",
    map(json) {
      const people = json.people || [];
      const head = {
        title: `${json.number ?? people.length} people in space right now`,
        summary: `Crews aboard ${[...new Set(people.map((p) => p.spacecraft || p.craft))].join(", ")}.`,
        sound: `There are ${json.number ?? people.length} humans in orbit right now.`,
        url: "https://www.nasa.gov/international-space-station/",
        tags: ["space", "iss", "crew"],
        kind: "metric",
        metrics: { people: json.number ?? people.length },
        key: `people-in-space-${json.number ?? people.length}`,
      };
      const rest = people.map((p) => ({
        title: `${p.name} · ${p.spacecraft || p.craft}`,
        summary: `${p.position || "Crew"} from ${p.country || "n/a"} aboard ${p.spacecraft || p.craft}${p.launched ? `, launched ${p.launched}` : ""}.`,
        url: p.url || p.wiki || "https://www.nasa.gov/international-space-station/",
        tags: ["space", "crew", p.country],
        kind: "metric",
        key: `astro-${p.name}`,
      }));
      return [head, ...rest];
    },
  }),
  api({
    id: "spacex_upcoming",
    name: "SpaceX upcoming",
    pillar: "world",
    kind: "event",
    ttlMinutes: 60,
    url: "https://api.spacexdata.com/v5/launches/upcoming",
    map(rows) {
      return peerRows(rows)
        .sort((a, b) => Date.parse(a.date_utc) - Date.parse(b.date_utc))
        .slice(0, 8)
        .map((l) => ({
          title: `SpaceX ${l.name}`,
          summary: clip(l.details || `Flight ${l.flight_number} scheduled ${l.date_utc}.`, 280),
          sound: `SpaceX ${l.name} is scheduled for ${String(l.date_utc).slice(0, 10)}.`,
          url: l.links?.webcast || l.links?.wikipedia || "https://www.spacex.com/launches/",
          timestamp: l.date_utc,
          tags: ["spacex", "launch"],
          kind: "event",
          metrics: { flight_number: l.flight_number },
          key: `spacex-${l.id}`,
        }));
    },
  }),
  meteoCity({ id: "open_meteo_phoenix", name: "Phoenix weather", city: "Phoenix", lat: 33.4484, lon: -112.074 }),
  meteoCity({ id: "open_meteo_nyc", name: "New York weather", city: "New York", lat: 40.7128, lon: -74.006 }),
  api({
    id: "open_meteo_marine",
    name: "Open-Meteo marine",
    pillar: "world",
    kind: "metric",
    ttlMinutes: 60,
    url: "https://marine-api.open-meteo.com/v1/marine?latitude=36.6,21.3,50.1,-33.9&longitude=-122.0,-157.9,-5.7,18.4&current=wave_height,wave_direction,wave_period,swell_wave_height&timezone=GMT",
    map(json) {
      const names = ["Monterey Bay", "Honolulu", "Cornwall", "Cape Town"];
      const list = Array.isArray(json) ? json : [json];
      return list.map((loc, i) => {
        const c = loc.current || {};
        return {
          title: `${names[i]} waves ${c.wave_height} m`,
          summary: `Wave height ${c.wave_height} m, period ${c.wave_period} s, direction ${c.wave_direction}°, swell ${c.swell_wave_height} m.`,
          sound: `${names[i]} has ${c.wave_height}-metre waves at ${c.wave_period} seconds.`,
          url: "https://open-meteo.com/en/docs/marine-weather-api",
          timestamp: c.time ? `${c.time}:00Z` : undefined,
          tags: ["marine", "waves", names[i].toLowerCase()],
          kind: "metric",
          metrics: { wave_height_m: num(c.wave_height), wave_period_s: num(c.wave_period), swell_m: num(c.swell_wave_height) },
          geo: { lat: loc.latitude, lon: loc.longitude, country: null },
          key: `marine-${names[i]}`,
        };
      });
    },
  }),
  api({
    id: "swpc_kp",
    name: "NOAA Kp index",
    pillar: "world",
    kind: "metric",
    priority: 2,
    ttlMinutes: 30,
    url: "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json",
    map(rows) {
      const list = peerRows(rows);
      const objects = list.filter((r) => !Array.isArray(r));
      const records = objects.length
        ? objects.map((r) => ({ time: r.time_tag, kp: num(r.Kp ?? r.kp_index) }))
        : list.slice(1).map((r) => ({ time: r[0], kp: num(r[1]) }));
      return records.slice(-8).reverse().map((r, idx) => ({
        title: `Planetary Kp ${r.kp}`,
        summary: `NOAA planetary K-index ${r.kp} at ${r.time} UTC${r.kp >= 5 ? " (geomagnetic storm level)" : ""}.`,
        sound: `Planetary Kp index is ${r.kp}${r.kp >= 5 ? ", storm level" : ""}.`,
        url: "https://www.swpc.noaa.gov/products/planetary-k-index",
        timestamp: r.time ? `${String(r.time).replace(" ", "T").replace(/Z?$/, "Z")}` : undefined,
        tags: ["space-weather", "kp", "noaa"],
        kind: "metric",
        metrics: { kp: r.kp, alert: r.kp >= 5 },
        key: `kp-slot-${idx}`,
      }));
    },
  }),
  api({
    id: "swpc_xray",
    name: "NOAA GOES X-ray",
    pillar: "world",
    kind: "metric",
    ttlMinutes: 10,
    url: "https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json",
    map(rows) {
      const long = peerRows(rows).filter(pickEnergy);
      const latest = long.at(-1);
      if (!latest) return [];
      const peak = long.reduce((a, b) => (num(b.flux) > num(a.flux) ? b : a), long[0]);
      return [
        {
          title: `Solar X-ray flux ${xrayClass(latest.flux)}`,
          summary: `Latest GOES 0.1–0.8 nm flux ${num(latest.flux)?.toExponential(2)} W/m² (class ${xrayClass(latest.flux)}); 6-hour peak ${xrayClass(peak.flux)} at ${peak.time_tag}.`,
          sound: `Solar X-ray flux is class ${xrayClass(latest.flux)}; six-hour peak ${xrayClass(peak.flux)}.`,
          url: "https://www.swpc.noaa.gov/products/goes-x-ray-flux",
          timestamp: latest.time_tag,
          tags: ["space-weather", "xray", "goes"],
          kind: "metric",
          metrics: { flux: num(latest.flux), peak_flux: num(peak.flux) },
          key: "xray-primary-latest",
        },
      ];
    },
  }),
  api({
    id: "who_don",
    name: "WHO outbreak news",
    pillar: "world",
    kind: "alert",
    priority: 1,
    ttlMinutes: 120,
    url: "https://www.who.int/api/news/diseaseoutbreaknews?sf_culture=en&%24orderby=PublicationDateAndTime%20desc&%24top=10",
    map(json) {
      return (json.value || []).map((d) => ({
        title: stripHtml(d.Title),
        summary: clip(stripHtml(d.Summary || d.OverrideTitle || d.Title), 280),
        sound: `WHO outbreak news: ${clip(stripHtml(d.Title), 140)}`,
        url: `https://www.who.int/emergencies/disease-outbreak-news${d.ItemDefaultUrl || ""}`,
        timestamp: d.PublicationDateAndTime || d.PublicationDate,
        tags: ["who", "outbreak", "health"],
        kind: "alert",
        key: d.Id || d.UrlName || d.Title,
      }));
    },
  }),
  api({
    id: "ripe_atlas",
    name: "RIPE Atlas measurements",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    url: "https://atlas.ripe.net/api/v2/measurements/?is_public=true&sort=-start_time&page_size=12",
    map(json) {
      return (json.results || []).map((m) => ({
        title: `${String(m.type).toUpperCase()} → ${m.target || m.target_ip || "n/a"}`,
        summary: clip(`${m.description || "Public measurement"} · IPv${m.af} · status ${m.status?.name || "n/a"}.`, 280),
        sound: `RIPE Atlas started a ${m.type} measurement to ${m.target || "a target"}.`,
        url: `https://atlas.ripe.net/measurements/${m.id}/`,
        timestamp: m.start_time,
        tags: ["ripe-atlas", "internet", m.type],
        kind: "metric",
        metrics: { participants: num(m.participant_count), probes: num(m.probes_requested) },
        key: `atlas-${m.id}`,
      }));
    },
  }),
  api({
    id: "ripe_country_us",
    name: "RIPE US resources",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 720,
    url: "https://stat.ripe.net/data/country-resource-list/data.json?resource=US",
    fetchOptions: { timeout: 40000 },
    map(json) {
      const r = json.data?.resources || {};
      const asn = (r.asn || []).length;
      const v4 = (r.ipv4 || []).length;
      const v6 = (r.ipv6 || []).length;
      return [
        {
          title: `US internet resources: ${asn.toLocaleString("en-US")} ASNs`,
          summary: `RIPEstat lists ${asn} ASNs, ${v4} IPv4 ranges and ${v6} IPv6 ranges registered to US.`,
          sound: `The US holds ${asn.toLocaleString("en-US")} ASNs in RIPEstat.`,
          url: "https://stat.ripe.net/app/launchpad/US",
          timestamp: json.data?.query_endtime || json.time,
          tags: ["ripe", "internet", "us"],
          kind: "metric",
          metrics: { asns: asn, ipv4_ranges: v4, ipv6_ranges: v6 },
          geo: { lat: 39.8, lon: -98.6, country: "US" },
          key: `ripe-us-${String(json.data?.query_endtime || json.time || "").slice(0, 10)}`,
        },
      ];
    },
  }),
  api({
    id: "peeringdb_google",
    name: "PeeringDB Google",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 720,
    url: "https://www.peeringdb.com/api/net?asn=15169",
    map(json) {
      return (json.data || []).map((n) => ({
        title: `${n.name} AS${n.asn}`,
        summary: `${n.info_type || "network"} · traffic ${n.info_traffic || "n/a"} · ${n.info_prefixes4 ?? "?"} IPv4 / ${n.info_prefixes6 ?? "?"} IPv6 prefixes · policy ${n.policy_general || "n/a"}.`,
        sound: `${n.name} announces ${n.info_prefixes4 ?? "many"} IPv4 prefixes.`,
        url: `https://www.peeringdb.com/net/${n.id}`,
        timestamp: n.updated,
        tags: ["peeringdb", "asn", "google"],
        kind: "metric",
        metrics: { prefixes4: num(n.info_prefixes4), prefixes6: num(n.info_prefixes6) },
        key: `pdb-${n.asn}-${n.updated}`,
      }));
    },
  }),
  api({
    id: "iana_tlds",
    name: "IANA TLDs",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    as: "text",
    url: "https://data.iana.org/TLD/tlds-alpha-by-domain.txt",
    map(text) {
      const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
      const header = lines.find((l) => l.startsWith("#")) || "";
      const tlds = lines.filter((l) => !l.startsWith("#"));
      const version = (header.match(/Version\s+(\d+)/) || [])[1] || "";
      const updated = (header.match(/Last Updated\s+(.+)$/) || [])[1];
      return [
        {
          title: `IANA root zone: ${tlds.length} TLDs`,
          summary: `Root zone lists ${tlds.length} top-level domains (version ${version}); sample ${tlds.slice(-6).join(", ")}.`,
          sound: `There are ${tlds.length} top-level domains in the IANA root zone.`,
          url: "https://www.iana.org/domains/root/db",
          timestamp: updated,
          tags: ["iana", "dns", "tld"],
          kind: "metric",
          metrics: { tld_count: tlds.length },
          key: `iana-tlds-${version}`,
        },
      ];
    },
  }),
  api({
    id: "waqi_phoenix",
    name: "WAQI Phoenix",
    pillar: "world",
    kind: "metric",
    ttlMinutes: 60,
    url: "https://api.waqi.info/feed/phoenix/?token=demo",
    map(json) {
      const d = json.data;
      if (!d || json.status !== "ok") return [];
      return [
        {
          title: `Phoenix AQI ${d.aqi}`,
          summary: `Dominant pollutant ${d.dominentpol || "n/a"}; PM2.5 ${d.iaqi?.pm25?.v ?? "n/a"}, O3 ${d.iaqi?.o3?.v ?? "n/a"}, temp ${d.iaqi?.t?.v ?? "n/a"}°C.`,
          sound: `Air quality index in Phoenix is ${d.aqi}.`,
          url: d.city?.url || "https://aqicn.org/city/phoenix/",
          timestamp: d.time?.iso || d.time?.s,
          tags: ["air-quality", "phoenix", "waqi"],
          kind: "metric",
          metrics: { aqi: num(d.aqi), pm25: num(d.iaqi?.pm25?.v), o3: num(d.iaqi?.o3?.v) },
          geo: d.city?.geo ? { lat: d.city.geo[0], lon: d.city.geo[1], country: "US" } : null,
          key: `waqi-phoenix-${d.time?.iso || d.time?.s}`,
        },
      ];
    },
  }),
  api({
    id: "eia_ciso",
    name: "EIA CAISO demand",
    pillar: "world",
    kind: "metric",
    ttlMinutes: 60,
    url: "https://api.eia.gov/v2/electricity/rto/region-data/data/?api_key=DEMO_KEY&frequency=hourly&data%5B0%5D=value&facets%5Brespondent%5D%5B%5D=CISO&facets%5Btype%5D%5B%5D=D&sort%5B0%5D%5Bcolumn%5D=period&sort%5B0%5D%5Bdirection%5D=desc&length=12",
    map(json) {
      return (json.response?.data || []).map((row) => ({
        title: `CAISO demand ${num(row.value)?.toLocaleString("en-US")} ${row["value-units"] || "MWh"}`,
        summary: `${row["respondent-name"] || "California ISO"} ${String(row["type-name"] || "demand").toLowerCase()} for ${row.period}.`,
        sound: `California grid demand is ${num(row.value)?.toLocaleString("en-US")} megawatt-hours.`,
        url: "https://www.eia.gov/electricity/gridmonitor/dashboard/electric_overview/regional/REG-CAL",
        timestamp: `${row.period}:00:00Z`,
        tags: ["eia", "grid", "california", "electricity"],
        kind: "metric",
        metrics: { demand_mwh: num(row.value) },
        geo: { lat: 36.8, lon: -119.4, country: "US" },
        key: `eia-ciso-${row.period}`,
      }));
    },
  }),
  adapter({
    id: "noaa_tides",
    name: "NOAA tides",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 30,
    url: "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=water_level&application=mushroom&date=latest&datum=MLLW&time_zone=gmt&units=english&format=json",
    async collect() {
      const stations = ["9414290", "8518750", "9447130", "8723214"];
      const results = await Promise.allSettled(stations.map((s) => fetchJson(`${this.url}&station=${s}`)));
      return results
        .filter((r) => r.status === "fulfilled" && r.value?.data?.length)
        .map((r) => {
          const { metadata: m, data } = r.value;
          const point = data.at(-1);
          return mk({
            title: `${m.name}: ${point.v} ft water level`,
            summary: `Water level ${point.v} ft above MLLW at ${m.name} (station ${m.id}) at ${point.t} GMT.`,
            sound: `${m.name} water level is ${point.v} feet.`,
            url: `https://tidesandcurrents.noaa.gov/stationhome.html?id=${m.id}`,
            timestamp: `${point.t.replace(" ", "T")}:00Z`,
            tags: ["noaa", "tides", m.name],
            kind: "metric",
            metrics: { water_level_ft: num(point.v) },
            geo: { lat: num(m.lat), lon: num(m.lon), country: "US" },
            key: `tide-${m.id}-${point.t}`,
          });
        });
    },
  }),
  api({
    id: "hdx_packages",
    name: "HDX datasets",
    pillar: "world",
    kind: "article",
    priority: 3,
    url: "https://data.humdata.org/api/3/action/package_search?rows=15&sort=metadata_modified%20desc",
    map(json) {
      return (json.result?.results || []).map((p) => ({
        title: p.title,
        summary: clip(stripHtml(p.notes || p.organization?.title || "Humanitarian dataset"), 280),
        sound: `HDX updated: ${clip(p.title, 140)}`,
        url: `https://data.humdata.org/dataset/${p.name}`,
        timestamp: p.metadata_modified,
        tags: ["hdx", "humanitarian", p.organization?.title],
        kind: "article",
        key: `hdx-${p.id || p.name}`,
      }));
    },
  }),
  api({
    id: "restcountries_world",
    name: "Countries by area",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 360,
    url: "https://cdn.jsdelivr.net/gh/mledoze/countries@master/dist/countries.json",
    map(rows) {
      return peerRows(rows)
        .sort((a, b) => (b.area || 0) - (a.area || 0))
        .slice(0, 15)
        .map((c) => ({
          title: `${c.name?.common} · ${num(c.area)?.toLocaleString("en-US")} km²`,
          summary: `${c.region}${c.subregion ? ` / ${c.subregion}` : ""} · capital ${(c.capital || [])[0] || "n/a"} · area ${num(c.area)?.toLocaleString("en-US")} km².`,
          sound: `${c.name?.common} covers ${num(c.area)?.toLocaleString("en-US")} square kilometres.`,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(c.name?.common).replace(/ /g, "_"))}`,
          tags: ["countries", c.region, c.cca2],
          kind: "metric",
          metrics: { area_km2: num(c.area) },
          geo: c.latlng ? { lat: c.latlng[0], lon: c.latlng[1], country: c.cca2 } : null,
          key: `country-${c.cca2}`,
        }));
    },
  }),
  api({
    id: "sunrise_phoenix",
    name: "Phoenix sunrise",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 360,
    url: "https://api.sunrise-sunset.org/json?lat=33.4484&lng=-112.074&formatted=0",
    map(json) {
      const r = json.results || {};
      const hours = num(r.day_length) != null ? (num(r.day_length) / 3600).toFixed(2) : "n/a";
      return [
        {
          title: `Phoenix daylight ${hours} h`,
          summary: `Sunrise ${r.sunrise} · solar noon ${r.solar_noon} · sunset ${r.sunset}.`,
          sound: `Phoenix gets ${hours} hours of daylight today.`,
          url: "https://sunrise-sunset.org/api",
          timestamp: r.sunrise,
          tags: ["sun", "phoenix", "daylight"],
          kind: "metric",
          metrics: { day_length_h: num(hours) },
          geo: { lat: 33.4484, lon: -112.074, country: "US" },
          key: `sun-phoenix-${String(r.sunrise).slice(0, 10)}`,
        },
      ];
    },
  }),
  api({
    id: "nextstrain_available",
    name: "Nextstrain datasets",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 720,
    url: "https://nextstrain.org/charon/getAvailable?prefix=/",
    map(json) {
      return (json.datasets || []).slice(0, 15).map((d) => {
        const path = String(d.request || d.filename || "").replace(/^\/+/, "");
        return {
          title: `Nextstrain: ${path}`,
          summary: `Pathogen dataset ${path} available on Nextstrain${d.updated ? ` (updated ${d.updated})` : ""}.`,
          sound: `Nextstrain has a ${path} pathogen dataset.`,
          url: `https://nextstrain.org/${path}`,
          timestamp: d.updated,
          tags: ["nextstrain", "genomics", "pathogen"],
          kind: "metric",
          key: `nextstrain-${path}`,
        };
      });
    },
  }),
  api({
    id: "cdc_open_data",
    name: "CDC open data",
    pillar: "world",
    kind: "article",
    priority: 3,
    url: "https://api.us.socrata.com/api/catalog/v1?domains=data.cdc.gov&order=updatedAt&limit=12",
    map(json) {
      return (json.results || []).map((r) => ({
        title: r.resource?.name,
        summary: clip(stripHtml(r.resource?.description || r.classification?.domain_category || "CDC dataset"), 280),
        sound: `CDC updated dataset: ${clip(r.resource?.name, 130)}`,
        url: r.link || r.permalink,
        timestamp: r.resource?.updatedAt || r.resource?.data_updated_at,
        tags: ["cdc", "health", r.classification?.domain_category],
        kind: "article",
        key: `cdc-${r.resource?.id}`,
      }));
    },
  }),
  api({
    id: "openfda_drugs",
    name: "openFDA drug labels",
    pillar: "business",
    kind: "filing",
    priority: 3,
    url: "https://api.fda.gov/drug/label.json?limit=12&sort=effective_time:desc",
    map(json) {
      return (json.results || []).map((r) => {
        const name = r.openfda?.brand_name?.[0] || r.openfda?.generic_name?.[0] || "Drug label";
        const maker = r.openfda?.manufacturer_name?.[0] || "manufacturer n/a";
        const eff = String(r.effective_time || "");
        return {
          title: `${name} · ${maker}`,
          summary: clip(stripHtml((r.indications_and_usage || r.purpose || [name])[0]), 280),
          sound: `FDA label updated for ${name} from ${maker}.`,
          url: `https://api.fda.gov/drug/label.json?search=id:${r.id}`,
          timestamp: eff.length === 8 ? `${eff.slice(0, 4)}-${eff.slice(4, 6)}-${eff.slice(6)}` : undefined,
          tags: ["fda", "drug", "label"],
          kind: "filing",
          key: `fda-drug-${r.id}`,
        };
      });
    },
  }),
  api({
    id: "openfda_devices",
    name: "openFDA 510(k)",
    pillar: "business",
    kind: "filing",
    priority: 3,
    url: "https://api.fda.gov/device/510k.json?limit=12&sort=decision_date:desc",
    map(json) {
      return (json.results || []).map((r) => ({
        title: `${r.device_name} · ${r.applicant}`,
        summary: `${r.decision_description || "Decision"} (${r.k_number}) · ${r.advisory_committee_description || "device"} · product code ${r.product_code}.`,
        sound: `FDA cleared ${r.device_name} from ${r.applicant}.`,
        url: `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID=${r.k_number}`,
        timestamp: r.decision_date,
        tags: ["fda", "device", "510k"],
        kind: "filing",
        key: `fda-510k-${r.k_number}`,
      }));
    },
  }),
  api({
    id: "clinicaltrials",
    name: "ClinicalTrials.gov",
    pillar: "business",
    kind: "filing",
    priority: 3,
    url: "https://clinicaltrials.gov/api/v2/studies?sort=LastUpdatePostDate:desc&pageSize=12",
    map(json) {
      return (json.studies || []).map((s) => {
        const p = s.protocolSection || {};
        const id = p.identificationModule || {};
        const status = p.statusModule || {};
        return {
          title: id.briefTitle || id.officialTitle || id.nctId,
          summary: clip(`${id.organization?.fullName || "Sponsor n/a"} · ${status.overallStatus || "status n/a"} · ${p.descriptionModule?.briefSummary || ""}`, 280),
          sound: `Clinical trial ${id.nctId} updated: ${clip(id.briefTitle || "", 120)}`,
          url: `https://clinicaltrials.gov/study/${id.nctId}`,
          timestamp: status.lastUpdatePostDateStruct?.date,
          tags: ["clinicaltrials", "health", status.overallStatus],
          kind: "filing",
          key: id.nctId,
        };
      });
    },
  }),
  api({
    id: "gdelt_masterfilelist",
    name: "GDELT master file list",
    pillar: "trending",
    kind: "event",
    priority: 3,
    ttlMinutes: 15,
    as: "text",
    url: "https://data.gdeltproject.org/gdeltv2/masterfilelist.txt",
    fetchOptions: { timeout: 30000, headers: { Range: "bytes=-24000" } },
    map(text) {
      const exports = text
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .filter((parts) => parts.length >= 3 && /\.export\.CSV\.zip$/i.test(parts[2]));
      return exports.slice(-15).reverse().map(([size, , url]) => {
        const m = url.match(/(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
        const ts = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : undefined;
        return {
          title: `GDELT export ${m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : url.split("/").pop()}`,
          summary: `GDELT 2.0 event export ${url.split("/").pop()} (${num(size) ? Math.round(num(size) / 1024) : "?"} KB).`,
          sound: `GDELT published an event export${ts ? ` for ${ts.replace("T", " ").replace("Z", " UTC")}` : ""}.`,
          url,
          timestamp: ts,
          tags: ["gdelt", "events", "export"],
          kind: "event",
          metrics: { bytes: num(size) },
          key: url,
        };
      });
    },
  }),
  adapter({
    id: "gdelt_events_15m",
    name: "GDELT events 15m",
    pillar: "trending",
    priority: 2,
    kind: "event",
    delivery: "snapshot_json",
    ttlMinutes: 15,
    url: "https://data.gdeltproject.org/gdeltv2/lastupdate.txt",
    async collect() {
      throw new Error("ingested by tools/gdelt-window.py during seed");
    },
  }),

  /* ---------- Jobs ---------- */
  rss({
    id: "wwr_rss",
    name: "We Work Remotely",
    pillar: "jobs",
    url: "https://weworkremotely.com/remote-jobs.rss",
    tags: ["remote", "jobs"],
    kind: "job",
    limit: 15,
  }),
  rss({
    id: "jobicy_rss",
    name: "Jobicy RSS",
    pillar: "jobs",
    url: "https://jobicy.com/feed/job_feed",
    tags: ["remote", "jobs", "jobicy"],
    kind: "job",
    limit: 15,
  }),
  api({
    id: "greenhouse_airbnb",
    name: "Airbnb jobs",
    pillar: "jobs",
    kind: "job",
    priority: 3,
    ttlMinutes: 60,
    url: "https://boards-api.greenhouse.io/v1/boards/airbnb/jobs",
    map(json) {
      return (json.jobs || [])
        .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
        .slice(0, 12)
        .map((j) => ({
          title: `${j.title} · Airbnb`,
          summary: `${j.location?.name || "Location n/a"} · updated ${String(j.updated_at).slice(0, 10)}.`,
          sound: `Airbnb is hiring ${j.title}${j.location?.name ? ` in ${j.location.name}` : ""}.`,
          url: j.absolute_url,
          timestamp: j.first_published || j.updated_at,
          tags: ["airbnb", "greenhouse", "job"],
          kind: "job",
          key: `airbnb-${j.id}`,
        }));
    },
  }),
  api({
    id: "himalayas_jobs",
    name: "Himalayas jobs",
    pillar: "jobs",
    kind: "job",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://himalayas.app/jobs/api?limit=20",
    map(json) {
      return (json.jobs || []).map((j) => {
        const salary = j.minSalary || j.maxSalary ? ` · ${j.currency || "USD"} ${j.minSalary || "?"}–${j.maxSalary || "?"}` : "";
        return {
          title: `${j.title} · ${j.companyName}`,
          summary: clip(`${(j.locationRestrictions || []).join(", ") || "Worldwide"}${salary}. ${stripHtml(j.excerpt || "")}`, 280),
          sound: `${j.companyName} is hiring ${j.title} (remote).`,
          url: j.applicationLink || j.guid,
          timestamp: j.pubDate,
          tags: ["himalayas", "remote", ...(j.categories || []).slice(0, 2)],
          kind: "job",
          metrics: { min_salary: num(j.minSalary), max_salary: num(j.maxSalary) },
          key: j.guid || j.applicationLink || j.title,
        };
      });
    },
  }),

  /* ---------- snapshot_json RSS / Atom ---------- */
  feed({ id: "nhk_rss", name: "NHK World", pillar: "trending", url: "https://www3.nhk.or.jp/rss/news/cat0.xml", tags: ["nhk", "japan", "world-news"] }),
  feed({ id: "bbc_world_rss", name: "BBC World", pillar: "trending", priority: 1, url: "https://feeds.bbci.co.uk/news/world/rss.xml", tags: ["bbc", "world-news"] }),
  feed({ id: "guardian_world_rss", name: "Guardian World", pillar: "trending", priority: 1, url: "https://www.theguardian.com/world/rss", tags: ["guardian", "world-news"] }),
  feed({ id: "aljazeera_rss", name: "Al Jazeera", pillar: "trending", url: "https://www.aljazeera.com/xml/rss/all.xml", tags: ["aljazeera", "world-news"] }),
  feed({ id: "npr_news_rss", name: "NPR News", pillar: "trending", url: "https://feeds.npr.org/1001/rss.xml", tags: ["npr", "news"] }),
  feed({ id: "pbs_newshour_rss", name: "PBS NewsHour", pillar: "trending", url: "https://www.pbs.org/newshour/feeds/rss/headlines", tags: ["pbs", "news"] }),
  feed({ id: "propublica_rss", name: "ProPublica", pillar: "trending", url: "https://feeds.propublica.org/propublica/main", tags: ["propublica", "investigative"] }),
  feed({ id: "ars_technica_rss", name: "Ars Technica", pillar: "tech", url: "https://feeds.arstechnica.com/arstechnica/index", tags: ["ars-technica", "tech"] }),
  feed({ id: "theverge_rss", name: "The Verge", pillar: "tech", url: "https://www.theverge.com/rss/index.xml", tags: ["verge", "tech"] }),
  feed({ id: "mit_tech_rss", name: "MIT Technology Review", pillar: "tech", url: "https://www.technologyreview.com/feed/", tags: ["mit-tech-review", "tech"] }),
  feed({ id: "nature_rss", name: "Nature", pillar: "tech", url: "https://www.nature.com/nature.rss", tags: ["nature", "science"] }),
  feed({ id: "science_rss", name: "Science News", pillar: "tech", url: "https://www.science.org/rss/news_current.xml", tags: ["science", "research"] }),
  feed({ id: "biorxiv_rss", name: "bioRxiv", pillar: "tech", priority: 3, url: "https://connect.biorxiv.org/biorxiv_xml.php?subject=all", tags: ["biorxiv", "preprint"] }),
  feed({ id: "medrxiv_rss", name: "medRxiv", pillar: "tech", priority: 3, url: "https://connect.medrxiv.org/medrxiv_xml.php?subject=all", tags: ["medrxiv", "preprint"] }),
  feed({ id: "whitehouse_rss", name: "White House", pillar: "business", url: "https://www.whitehouse.gov/news/feed/", tags: ["whitehouse", "policy"] }),
  feed({
    id: "sec_current_atom",
    name: "SEC current filings",
    pillar: "business",
    kind: "filing",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=&company=&dateb=&owner=include&start=0&count=40&output=atom",
    tags: ["sec", "edgar", "filing"],
    limit: 20,
  }),
];

function parseAcademicDateMs(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Normalize NCBI format "2026/12/15 13:44" -> "2026-12-15T13:44:00Z"
  const ncbi = /^(\d{4})\/(\d{2})\/(\d{2})(?:\s+(\d{2}):(\d{2}))?/.exec(trimmed);
  if (ncbi) {
    const iso = `${ncbi[1]}-${ncbi[2]}-${ncbi[3]}T${ncbi[4] || "00"}:${ncbi[5] || "00"}:00Z`;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00Z` : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Pick the true publication/indexing timestamp for a PubMed esummary record.
 * Avoids ahead-of-print future journal cover dates (e.g. "2027 Dec 31") by preferring
 * Entrez/PubMed indexing history or epubdate when <= nowMs + 5m.
 */
export function pickPubMedTimestamp(r, nowMs = Date.now()) {
  const maxMs = nowMs + 5 * 60_000;
  const candidates = [];
  if (Array.isArray(r?.history)) {
    for (const status of ["entrez", "pubmed", "medline"]) {
      const hit = r.history.find((h) => String(h?.pubstatus || "").toLowerCase() === status);
      if (hit?.date) candidates.push(hit.date);
    }
  }
  if (r?.epubdate) candidates.push(r.epubdate);
  if (r?.sortpubdate) candidates.push(r.sortpubdate);
  if (r?.pubdate) candidates.push(r.pubdate);
  for (const raw of candidates) {
    const ms = parseAcademicDateMs(raw);
    if (ms !== null && ms <= maxMs) return new Date(ms).toISOString();
  }
  return new Date(nowMs).toISOString();
}

/**
 * Pick the true publication/indexing timestamp for a Europe PMC record.
 * Avoids ahead-of-print future cover dates by falling back to electronicPublicationDate
 * or firstIndexDate whenever firstPublicationDate is in the future.
 */
export function pickEuropePmcTimestamp(r, nowMs = Date.now()) {
  const maxMs = nowMs + 5 * 60_000;
  const candidates = [r?.firstPublicationDate, r?.electronicPublicationDate, r?.firstIndexDate];
  for (const raw of candidates) {
    const ms = parseAcademicDateMs(raw);
    if (ms !== null && ms <= maxMs) return new Date(ms).toISOString();
  }
  return new Date(nowMs).toISOString();
}
