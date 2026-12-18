/** Wave 3 adapters: broader public-API coverage. Browser-direct unless noted; snapshot_json sources are fetched by the seed tooling. */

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
          key: `${spec.id}-${c.time}`,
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

export const WAVE3_ADAPTERS = [
rss({
    id: "sec_current_8k_atom",
    name: "SEC EDGAR latest 8-K filings (Atom)",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&company=&dateb=&owner=include&start=0&count=100&output=atom",
    tags: ["sec"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "sec_current_10k_atom",
    name: "SEC EDGAR latest 10-K filings (Atom)",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=10-K&company=&dateb=&owner=include&start=0&count=100&output=atom",
    tags: ["sec"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "sec_current_s1_atom",
    name: "SEC EDGAR latest S-1 IPO filings (Atom)",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=S-1&company=&dateb=&owner=include&start=0&count=100&output=atom",
    tags: ["sec"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "sec_current_form4_atom",
    name: "SEC EDGAR latest Form 4 insider trades (Atom)",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=4&company=&dateb=&owner=include&start=0&count=100&output=atom",
    tags: ["sec"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "ftc_press_rss",
    name: "FTC press releases RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.ftc.gov/feeds/press-release.xml",
    tags: ["ftc"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "cfpb_newsroom_rss",
    name: "CFPB newsroom RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.consumerfinance.gov/about-us/newsroom/feed/",
    tags: ["cfpb"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "doj_press_rss",
    name: "DOJ press releases RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.justice.gov/news/rss?type=press_release",
    tags: ["doj"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "fortune_rss",
    name: "Fortune RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://fortune.com/feed/",
    tags: ["fortune"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "entrepreneur_rss",
    name: "Entrepreneur RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.entrepreneur.com/latest.rss",
    tags: ["entrepreneur"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "bbc_business_rss",
    name: "BBC Business RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.bbci.co.uk/news/business/rss.xml",
    tags: ["bbc"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "guardian_business_rss",
    name: "Guardian Business RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.theguardian.com/business/rss",
    tags: ["guardian"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "npr_business_rss",
    name: "NPR Business RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.npr.org/1006/rss.xml",
    tags: ["npr"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "wsj_markets_rss",
    name: "WSJ Markets RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.a.dj.com/rss/RSSMarketsMain.xml",
    tags: ["wsj"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "axios_rss",
    name: "Axios RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://api.axios.com/feed/",
    tags: ["axios"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "federalreserve_press_rss",
    name: "Federal Reserve press releases RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
    tags: ["federalreserve"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "treasury_yield_xml",
    name: "US Treasury daily yield curve (XML)",
    pillar: "markets",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=2026",
    tags: ["treasury"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "hn_rss_front",
    name: "HN front page RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.ycombinator.com/rss",
    tags: ["hn"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "github_trending_rss_oss",
    name: "GitHub blog RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://github.blog/feed/",
    tags: ["github"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "arxiv_cs_ai",
    name: "arXiv API: cs.AI latest",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://export.arxiv.org/api/query?search_query=cat:cs.AI&sortBy=submittedDate&sortOrder=descending&max_results=100",
    tags: ["arxiv"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "arxiv_cs_lg",
    name: "arXiv API: cs.LG latest",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://export.arxiv.org/api/query?search_query=cat:cs.LG&sortBy=submittedDate&sortOrder=descending&max_results=100",
    tags: ["arxiv"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "arxiv_rss_ai",
    name: "arXiv RSS cs.AI",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://rss.arxiv.org/rss/cs.AI",
    tags: ["arxiv"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "lobsters_rss",
    name: "Lobsters RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://lobste.rs/rss",
    tags: ["lobsters"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "techcrunch_rss",
    name: "TechCrunch RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://techcrunch.com/feed/",
    tags: ["techcrunch"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "verge_rss",
    name: "The Verge RSS (Atom)",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.theverge.com/rss/index.xml",
    tags: ["verge"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "ars_rss",
    name: "Ars Technica RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.arstechnica.com/arstechnica/index",
    tags: ["ars"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "mit_tr_rss",
    name: "MIT Technology Review RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.technologyreview.com/feed/",
    tags: ["mit"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "engadget_rss",
    name: "Engadget RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.engadget.com/rss.xml",
    tags: ["engadget"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "zdnet_rss",
    name: "ZDNET RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.zdnet.com/news/rss.xml",
    tags: ["zdnet"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "producthunt_rss",
    name: "Product Hunt RSS (Atom)",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.producthunt.com/feed",
    tags: ["producthunt"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "phoronix_rss",
    name: "Phoronix RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.phoronix.com/rss.php",
    tags: ["phoronix"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "techmeme_rss",
    name: "Techmeme RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.techmeme.com/feed.xml",
    tags: ["techmeme"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "gnews_top",
    name: "Google News top stories RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en",
    tags: ["gnews"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "gnews_business",
    name: "Google News Business RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en",
    tags: ["gnews"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "gnews_tech",
    name: "Google News Technology RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en",
    tags: ["gnews"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "gnews_world",
    name: "Google News World RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en",
    tags: ["gnews"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "gnews_science",
    name: "Google News Science RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.google.com/rss/headlines/section/topic/SCIENCE?hl=en-US&gl=US&ceid=US:en",
    tags: ["gnews"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "gnews_search_ai",
    name: "Google News search RSS (AI)",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.google.com/rss/search?q=artificial+intelligence&hl=en-US&gl=US&ceid=US:en",
    tags: ["gnews"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "bbc_top_rss",
    name: "BBC News top stories RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.bbci.co.uk/news/rss.xml",
    tags: ["bbc"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "pbs_rss",
    name: "PBS NewsHour RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.pbs.org/newshour/feeds/rss/headlines",
    tags: ["pbs"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "france24_rss",
    name: "France 24 RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.france24.com/en/rss",
    tags: ["france24"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "abc_au_rss",
    name: "ABC News Australia RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.abc.net.au/news/feed/51120/rss.xml",
    tags: ["abc"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "politico_rss",
    name: "Politico RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://rss.politico.com/politics-news.xml",
    tags: ["politico"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "thehill_rss",
    name: "The Hill RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://thehill.com/feed/",
    tags: ["thehill"],
    kind: "article",
    limit: 12,
  }),
adapter({
    id: "wiki_current_events",
    name: "Wikipedia current events portal",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://en.wikipedia.org/api/rest_v1/page/html/Portal:Current_events",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Wikipedia current events portal ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Wikipedia current events portal: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["wiki"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "google_trends_daily",
    name: "Google Trends daily trending searches RSS (US)",
    pillar: "trending",
    priority: 2,
    kind: "trend",
    ttlMinutes: 30,
    delivery: "snapshot_json",
    url: "https://trends.google.com/trending/rss?geo=US",
    async collect() {
      const xml = await fetchText(this.url, { timeout: 25000 });
      const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
      return blocks.slice(0, 12).map((block) => {
        const title = stripHtml((block.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i) || [])[1] || "");
        const traffic = stripHtml((block.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/i) || [])[1] || "");
        const newsTitle = stripHtml((block.match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/i) || [])[1] || "");
        const newsUrl = stripHtml((block.match(/<ht:news_item_url>([\s\S]*?)<\/ht:news_item_url>/i) || [])[1] || "");
        const newsSource = stripHtml((block.match(/<ht:news_item_source>([\s\S]*?)<\/ht:news_item_source>/i) || [])[1] || "");
        return {
          title,
          summary: clip([traffic ? `${traffic} searches` : "", newsTitle ? `${newsTitle}${newsSource ? ` · ${newsSource}` : ""}` : ""].filter(Boolean).join(". "), 280) || title,
          soundByte: clip(`${title} is trending on Google.`, 180),
          url: newsUrl || `https://trends.google.com/trends/explore?geo=US&q=${encodeURIComponent(title)}`,
          timestamp: stripHtml((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || "") || new Date().toISOString(),
          tags: ["google", "trends"],
          kind: "trend",
          metrics: { traffic: traffic || null },
          key: title,
        };
      }).filter((item) => item.title && item.url);
    },
  }),
rss({
    id: "yahoo_news_rss",
    name: "Yahoo News RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.yahoo.com/rss/",
    tags: ["yahoo"],
    kind: "article",
    limit: 12,
  }),
adapter({
    id: "nws_point",
    name: "NWS forecast (point -> Phoenix)",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.weather.gov/points/33.4484,-112.074",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `NWS forecast (point -> Phoenix) ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NWS forecast (point -> Phoenix): ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["nws"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
rss({
    id: "gdacs_rss",
    name: "GDACS disaster alerts RSS",
    pillar: "world",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.gdacs.org/xml/rss.xml",
    tags: ["gdacs"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "reliefweb_rss",
    name: "ReliefWeb updates RSS",
    pillar: "world",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://reliefweb.int/updates/rss.xml",
    tags: ["reliefweb"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "nhc_rss",
    name: "NHC Atlantic tropical cyclones RSS",
    pillar: "world",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.nhc.noaa.gov/index-at.xml",
    tags: ["nhc"],
    kind: "article",
    limit: 12,
  }),
adapter({
    id: "ioda",
    name: "IODA internet outages",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?from=1765900000&until=1766000000&limit=100",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `IODA internet outages ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`IODA internet outages: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["ioda"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "eu_funding",
    name: "EU Funding & Tenders portal",
    pillar: "jobs",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.tech.ec.europa.eu/search-api/prod/rest/search?apiKey=SEDIA&text=***&pageSize=50",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `EU Funding & Tenders portal ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`EU Funding & Tenders portal: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["eu"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
rss({
    id: "arxiv_qfin",
    name: "arXiv API: q-fin latest",
    pillar: "markets",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://export.arxiv.org/api/query?search_query=cat:q-fin.*&sortBy=submittedDate&sortOrder=descending&max_results=100",
    tags: ["arxiv"],
    kind: "article",
    limit: 12,
  }),
adapter({
    id: "oecd_dataflows",
    name: "OECD SDMX dataflow catalog",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://sdmx.oecd.org/public/rest/dataflow/OECD.SDD.NAD",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `OECD SDMX dataflow catalog ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`OECD SDMX dataflow catalog: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["oecd"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "unhcr_population",
    name: "UNHCR refugee population API",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.unhcr.org/population/v1/population/?limit=20",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `UNHCR refugee population API ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`UNHCR refugee population API: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["unhcr"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "crossref_journals",
    name: "Crossref journals list",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.crossref.org/journals?rows=100",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Crossref journals list ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Crossref journals list: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["crossref"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "pubmed_clinical_trials",
    name: "PubMed recent clinical-trial papers",
    pillar: "tech",
    priority: 2,
    kind: "article",
    delivery: "browser_direct",
    url: "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=clinical+trial%5Bpt%5D&retmax=20&sort=pub+date&retmode=json",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.esearchresult?.idlist || []).map((id) => ({
        title: `PubMed ${id}`,
        summary: "PubMed recent clinical-trial papers",
        soundByte: `PubMed hit ${id} from PubMed recent clinical-trial papers.`,
        url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
        timestamp: new Date().toISOString(),
        tags: ["pubmed"],
        kind: "article",
        key: id,
      }));
    },
  }),
adapter({
    id: "greenhouse_figma",
    name: "Greenhouse job board: Figma",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://boards-api.greenhouse.io/v1/boards/figma/jobs",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.jobs || []).slice(0, 12).map((job) => ({
        title: `${job.title} · Greenhouse`,
        summary: job.location?.name || "",
        soundByte: `Greenhouse is hiring ${job.title}.`,
        url: job.absolute_url,
        timestamp: job.updated_at || job.created_at,
        tags: ["greenhouse", "jobs"],
        kind: "job",
        key: String(job.id),
      }));
    },
  }),
adapter({
    id: "greenhouse_databricks",
    name: "Greenhouse job board: Databricks",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://boards-api.greenhouse.io/v1/boards/databricks/jobs",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.jobs || []).slice(0, 12).map((job) => ({
        title: `${job.title} · Greenhouse`,
        summary: job.location?.name || "",
        soundByte: `Greenhouse is hiring ${job.title}.`,
        url: job.absolute_url,
        timestamp: job.updated_at || job.created_at,
        tags: ["greenhouse", "jobs"],
        kind: "job",
        key: String(job.id),
      }));
    },
  }),
adapter({
    id: "greenhouse_anthropic",
    name: "Greenhouse job board: Anthropic",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://boards-api.greenhouse.io/v1/boards/anthropic/jobs",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.jobs || []).slice(0, 12).map((job) => ({
        title: `${job.title} · Greenhouse`,
        summary: job.location?.name || "",
        soundByte: `Greenhouse is hiring ${job.title}.`,
        url: job.absolute_url,
        timestamp: job.updated_at || job.created_at,
        tags: ["greenhouse", "jobs"],
        kind: "job",
        key: String(job.id),
      }));
    },
  }),
rss({
    id: "sec_current_424b_atom",
    name: "SEC current filings 424B atom",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=424B&count=40&output=atom",
    tags: ["sec"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "sec_current_13f_atom",
    name: "SEC current filings 13F atom",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=13F&count=40&output=atom",
    tags: ["sec"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "sec_current_sc13d_atom",
    name: "SEC current filings SC 13D atom",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=SC+13D&count=40&output=atom",
    tags: ["sec"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "ars_science_rss",
    name: "Ars Technica science RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.arstechnica.com/arstechnica/science",
    tags: ["ars"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "guardian_us_rss",
    name: "Guardian US news RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.theguardian.com/us-news/rss",
    tags: ["guardian"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "guardian_tech_rss",
    name: "Guardian technology RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.theguardian.com/technology/rss",
    tags: ["guardian"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "guardian_science_rss",
    name: "Guardian science RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.theguardian.com/science/rss",
    tags: ["guardian"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "bbc_tech_rss",
    name: "BBC technology RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.bbci.co.uk/news/technology/rss.xml",
    tags: ["bbc"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "bbc_science_rss",
    name: "BBC science & environment RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml",
    tags: ["bbc"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "npr_tech_rss",
    name: "NPR technology RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.npr.org/1019/rss.xml",
    tags: ["npr"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "npr_science_rss",
    name: "NPR science RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://feeds.npr.org/1007/rss.xml",
    tags: ["npr"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "reuters_agency_rss",
    name: "Google News RSS: Reuters world",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://news.google.com/rss/search?q=when:1h+source:reuters&hl=en-US&gl=US&ceid=US:en",
    tags: ["reuters"],
    kind: "article",
    limit: 12,
  }),
adapter({
    id: "open_meteo_london",
    name: "Open-Meteo forecast: London",
    pillar: "world",
    priority: 2,
    kind: "metric",
    delivery: "browser_direct",
    url: "https://api.open-meteo.com/v1/forecast?latitude=51.5072&longitude=-0.1276&current=temperature_2m,wind_speed_10m,relative_humidity_2m&hourly=temperature_2m&forecast_days=2",
    async collect() {
      const json = await fetchJson(this.url);
      const c = json.current || {};
      return [{
        title: `Open-Meteo forecast: London ${c.temperature_2m}°C`,
        summary: `Wind ${c.wind_speed_10m} · code ${c.weather_code}`,
        soundByte: `Open-Meteo forecast: London: ${c.temperature_2m}°C now.`,
        url: "https://open-meteo.com/",
        timestamp: c.time || new Date().toISOString(),
        tags: ["weather"],
        kind: "metric",
        metrics: { temp_c: num(c.temperature_2m) },
        key: c.time || "open_meteo_london",
      }];
    },
  }),
adapter({
    id: "open_meteo_tokyo",
    name: "Open-Meteo forecast: Tokyo",
    pillar: "world",
    priority: 2,
    kind: "metric",
    delivery: "browser_direct",
    url: "https://api.open-meteo.com/v1/forecast?latitude=35.6762&longitude=139.6503&current=temperature_2m,wind_speed_10m,relative_humidity_2m&hourly=temperature_2m&forecast_days=2",
    async collect() {
      const json = await fetchJson(this.url);
      const c = json.current || {};
      return [{
        title: `Open-Meteo forecast: Tokyo ${c.temperature_2m}°C`,
        summary: `Wind ${c.wind_speed_10m} · code ${c.weather_code}`,
        soundByte: `Open-Meteo forecast: Tokyo: ${c.temperature_2m}°C now.`,
        url: "https://open-meteo.com/",
        timestamp: c.time || new Date().toISOString(),
        tags: ["weather"],
        kind: "metric",
        metrics: { temp_c: num(c.temperature_2m) },
        key: c.time || "open_meteo_tokyo",
      }];
    },
  }),
adapter({
    id: "usgs_water_az",
    name: "USGS water services: Arizona sites",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://waterservices.usgs.gov/nwis/iv/?format=json&stateCd=az&parameterCd=00060&siteStatus=active",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `USGS water services: Arizona sites ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`USGS water services: Arizona sites: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["usgs"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "usgs_comcat_m25",
    name: "USGS ComCat FDSN M2.5+ past week",
    pillar: "world",
    priority: 1,
    kind: "event",
    delivery: "browser_direct",
    url: "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=2.5&limit=100&orderby=time",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.features || []).slice(0, 25).map((feature) => {
        const props = feature.properties || {};
        const coords = feature.geometry?.coordinates || [];
        return {
          title: props.title || `M ${props.mag}`,
          summary: props.place || "",
          soundByte: `USGS: M${Number(props.mag).toFixed(1)} — ${props.place || "unknown"}.`,
          url: props.url,
          timestamp: props.time,
          tags: ["earthquake", "usgs"],
          kind: "event",
          metrics: { magnitude: num(props.mag) },
          geo: coords.length >= 2 ? { lat: coords[1], lon: coords[0] } : null,
          key: feature.id || props.code,
        };
      });
    },
  }),
adapter({
    id: "nws_stations_az",
    name: "NWS observation stations (Arizona)",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://api.weather.gov/stations?state=AZ&limit=50",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `NWS observation stations (Arizona) ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NWS observation stations (Arizona): ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["nws"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "nws_forecast_phx",
    name: "NWS forecast: Phoenix grid",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.weather.gov/gridpoints/PSR/159,57/forecast",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `NWS forecast: Phoenix grid ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NWS forecast: Phoenix grid: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["nws"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "commons_featured_pictures",
    name: "Wikimedia Commons featured pictures",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://commons.wikimedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Category:Featured_pictures_on_Wikimedia_Commons&cmlimit=50&format=json&origin=*",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Wikimedia Commons featured pictures ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Wikimedia Commons featured pictures: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["commons"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "wikipedia_pageviews_top_de",
    name: "Wikimedia top pageviews (de.wikipedia)",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/de.wikipedia/all-access/2026/12/16",
    async collect() {
      const day = new Date();
      day.setUTCDate(day.getUTCDate() - 1);
      const y = day.getUTCFullYear();
      const m = String(day.getUTCMonth() + 1).padStart(2, "0");
      const d = String(day.getUTCDate()).padStart(2, "0");
      const json = await fetchJson(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/de.wikipedia/all-access/${y}/${m}/${d}`);
      return (json.items?.[0]?.articles || [])
        .filter((article) => article.article && !/^(Main_Page|Hauptseite|Special:|Spezial:|Wikipedia:|Portal:|File:|Datei:|Category:|Kategorie:)/.test(article.article))
        .slice(0, 8)
        .map((article) => ({
          title: article.article.replace(/_/g, " "),
          summary: `${Number(article.views).toLocaleString("en-US")} pageviews on ${y}-${m}-${d}. Rank ${article.rank}.`,
          soundByte: `${article.article.replace(/_/g, " ")} drew ${Number(article.views).toLocaleString("en-US")} German Wikipedia views.`,
          url: `https://de.wikipedia.org/wiki/${article.article}`,
          timestamp: `${y}-${m}-${d}T00:00:00Z`,
          tags: ["wikipedia", "de"],
          kind: "trend",
          metrics: { views: article.views, rank: article.rank },
          key: `${y}${m}${d}-${article.article}`,
        }));
    },
  }),
adapter({
    id: "wikipedia_pageviews_top_es",
    name: "Wikimedia top pageviews (es.wikipedia)",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/es.wikipedia/all-access/2026/12/16",
    async collect() {
      const day = new Date();
      day.setUTCDate(day.getUTCDate() - 1);
      const y = day.getUTCFullYear();
      const m = String(day.getUTCMonth() + 1).padStart(2, "0");
      const d = String(day.getUTCDate()).padStart(2, "0");
      const json = await fetchJson(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/es.wikipedia/all-access/${y}/${m}/${d}`);
      return (json.items?.[0]?.articles || [])
        .filter((article) => article.article && !/^(Main_Page|Portada|Special:|Especial:|Wikipedia:|Portal:|File:|Category:)/.test(article.article))
        .slice(0, 8)
        .map((article) => ({
          title: article.article.replace(/_/g, " "),
          summary: `${Number(article.views).toLocaleString("en-US")} pageviews on ${y}-${m}-${d}. Rank ${article.rank}.`,
          soundByte: `${article.article.replace(/_/g, " ")} drew ${Number(article.views).toLocaleString("en-US")} Spanish Wikipedia views.`,
          url: `https://es.wikipedia.org/wiki/${article.article}`,
          timestamp: `${y}-${m}-${d}T00:00:00Z`,
          tags: ["wikipedia", "es"],
          kind: "trend",
          metrics: { views: article.views, rank: article.rank },
          key: `${y}${m}${d}-${article.article}`,
        }));
    },
  }),
adapter({
    id: "openlibrary_recent",
    name: "Open Library recent changes",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://openlibrary.org/recentchanges.json?limit=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Open Library recent changes ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Open Library recent changes: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["openlibrary"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "crossref_funders",
    name: "Crossref funders",
    pillar: "business",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://api.crossref.org/funders?rows=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Crossref funders ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Crossref funders: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["crossref"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "crossref_members",
    name: "Crossref members",
    pillar: "business",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://api.crossref.org/members?rows=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Crossref members ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Crossref members: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["crossref"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
rss({
    id: "arxiv_api_cs_cl",
    name: "arXiv API: cs.CL newest",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://export.arxiv.org/api/query?search_query=cat:cs.CL&sortBy=submittedDate&sortOrder=descending&max_results=25",
    tags: ["arxiv"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "arxiv_rss_physics",
    name: "arXiv astro-ph RSS",
    pillar: "tech",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://rss.arxiv.org/rss/astro-ph",
    tags: ["arxiv"],
    kind: "article",
    limit: 12,
  }),
adapter({
    id: "hf_models_new",
    name: "Hugging Face newest models",
    pillar: "tech",
    priority: 2,
    kind: "release",
    delivery: "browser_direct",
    url: "https://huggingface.co/api/models?sort=createdAt&direction=-1&limit=25",
    async collect() {
      const rows = await fetchJson(this.url);
      return (Array.isArray(rows) ? rows : []).slice(0, 12).map((row) => ({
        title: row.id || row.modelId || row.name,
        summary: clip([row.pipeline_tag, row.likes != null ? `${row.likes} likes` : null].filter(Boolean).join(" · "), 200),
        soundByte: `Hugging Face: ${row.id || row.modelId}`,
        url: `https://huggingface.co/${row.id || row.modelId}`,
        timestamp: row.createdAt || row.lastModified || new Date().toISOString(),
        tags: ["huggingface"],
        kind: "release",
        key: row.id || row.modelId,
      }));
    },
  }),
adapter({
    id: "npm_downloads_react",
    name: "npm downloads last week: react",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://api.npmjs.org/downloads/point/last-week/react",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `npm downloads last week: react ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`npm downloads last week: react: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["npm"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "github_releases_node",
    name: "GitHub releases: nodejs/node",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.github.com/repos/nodejs/node/releases?per_page=10",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `GitHub releases: nodejs/node ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`GitHub releases: nodejs/node: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["github"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "github_status",
    name: "GitHub status summary",
    pillar: "tech",
    priority: 1,
    kind: "event",
    delivery: "browser_direct",
    url: "https://www.githubstatus.com/api/v2/summary.json",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.incidents || []).slice(0, 10).map((inc) => ({
        title: inc.name,
        summary: clip(inc.incident_updates?.[0]?.body || inc.status || "", 240),
        soundByte: `GitHub status summary: ${inc.name} (${inc.status}).`,
        url: inc.shortlink || this.url,
        timestamp: inc.updated_at || inc.created_at,
        tags: ["status"],
        kind: "event",
        metrics: { alert: inc.status !== "resolved" },
        key: inc.id,
      }));
    },
  }),
adapter({
    id: "cloudflare_status",
    name: "Cloudflare status summary",
    pillar: "tech",
    priority: 1,
    kind: "event",
    delivery: "browser_direct",
    url: "https://www.cloudflarestatus.com/api/v2/summary.json",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.incidents || []).slice(0, 10).map((inc) => ({
        title: inc.name,
        summary: clip(inc.incident_updates?.[0]?.body || inc.status || "", 240),
        soundByte: `Cloudflare status summary: ${inc.name} (${inc.status}).`,
        url: inc.shortlink || this.url,
        timestamp: inc.updated_at || inc.created_at,
        tags: ["status"],
        kind: "event",
        metrics: { alert: inc.status !== "resolved" },
        key: inc.id,
      }));
    },
  }),
adapter({
    id: "openai_status",
    name: "OpenAI status summary",
    pillar: "tech",
    priority: 1,
    kind: "event",
    delivery: "browser_direct",
    url: "https://status.openai.com/api/v2/summary.json",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.incidents || []).slice(0, 10).map((inc) => ({
        title: inc.name,
        summary: clip(inc.incident_updates?.[0]?.body || inc.status || "", 240),
        soundByte: `OpenAI status summary: ${inc.name} (${inc.status}).`,
        url: inc.shortlink || this.url,
        timestamp: inc.updated_at || inc.created_at,
        tags: ["status"],
        kind: "event",
        metrics: { alert: inc.status !== "resolved" },
        key: inc.id,
      }));
    },
  }),
rss({
    id: "ecb_policy_rss",
    name: "ECB press RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.ecb.europa.eu/rss/press.html",
    tags: ["ecb"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "boe_rss",
    name: "Bank of England news RSS",
    pillar: "business",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.bankofengland.co.uk/rss/news",
    tags: ["boe"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "who_news_rss",
    name: "WHO news RSS",
    pillar: "trending",
    priority: 2,
    delivery: "browser_direct",
    url: "https://www.who.int/rss-feeds/news-english.xml",
    tags: ["who"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "cdc_newsroom_rss",
    name: "CDC newsroom RSS",
    pillar: "trending",
    priority: 2,
    delivery: "browser_direct",
    url: "https://tools.cdc.gov/api/v2/resources/media/132608.rss",
    tags: ["cdc"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "nasa_news_rss",
    name: "NASA breaking news RSS",
    pillar: "trending",
    priority: 2,
    delivery: "browser_direct",
    url: "https://www.nasa.gov/rss/dyn/breaking_news.rss",
    tags: ["nasa"],
    kind: "article",
    limit: 12,
  }),
rss({
    id: "esa_rss",
    name: "ESA top news RSS",
    pillar: "trending",
    priority: 2,
    delivery: "snapshot_json",
    url: "https://www.esa.int/rssfeed/Our_Activities/Space_Science",
    tags: ["esa"],
    kind: "article",
    limit: 12,
  }),
adapter({
    id: "nasa_images_recent",
    name: "NASA Image and Video Library search",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://images-api.nasa.gov/search?q=earth&media_type=image&page_size=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `NASA Image and Video Library search ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NASA Image and Video Library search: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["nasa"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "open_er_api_eur",
    name: "open.er-api EUR base rates",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://open.er-api.com/v6/latest/EUR",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `open.er-api EUR base rates ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`open.er-api EUR base rates: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["open"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "dydx_markets",
    name: "dYdX indexer perpetual markets",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://indexer.dydx.trade/v4/perpetualMarkets",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `dYdX indexer perpetual markets ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`dYdX indexer perpetual markets: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["dydx"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "defillama_dexs",
    name: "DefiLlama DEX volumes overview",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.llama.fi/overview/dexs",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `DefiLlama DEX volumes overview ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`DefiLlama DEX volumes overview: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["defillama"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "defillama_yields",
    name: "DefiLlama yield pools",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://yields.llama.fi/pools",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `DefiLlama yield pools ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`DefiLlama yield pools: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["defillama"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "mempool_difficulty",
    name: "mempool.space difficulty adjustment",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://mempool.space/api/v1/difficulty-adjustment",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `mempool.space difficulty adjustment ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`mempool.space difficulty adjustment: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["mempool"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "mempool_prices",
    name: "mempool.space BTC fiat prices",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://mempool.space/api/v1/prices",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `mempool.space BTC fiat prices ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`mempool.space BTC fiat prices: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["mempool"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "mempool_lightning",
    name: "mempool.space Lightning statistics",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://mempool.space/api/v1/lightning/statistics/latest",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `mempool.space Lightning statistics ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`mempool.space Lightning statistics: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["mempool"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "treasury_exchange_rates",
    name: "Treasury Fiscal Data: rates of exchange",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 1440,
    delivery: "browser_direct",
    url: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/rates_of_exchange?page[size]=100&sort=-record_date",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Treasury Fiscal Data: rates of exchange ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Treasury Fiscal Data: rates of exchange: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["treasury"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "treasury_debt_outstanding",
    name: "Treasury Fiscal Data: debt outstanding",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    ttlMinutes: 1440,
    delivery: "browser_direct",
    url: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_outstanding?sort=-record_date&page[size]=50",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Treasury Fiscal Data: debt outstanding ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Treasury Fiscal Data: debt outstanding: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["treasury"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "data_europa_search",
    name: "data.europa.eu dataset search",
    pillar: "business",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://data.europa.eu/api/hub/search/search?limit=25&sort=modification_date+desc",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `data.europa.eu dataset search ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`data.europa.eu dataset search: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["data"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "zenodo_communities",
    name: "Zenodo communities",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://zenodo.org/api/communities?size=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Zenodo communities ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Zenodo communities: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["zenodo"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "orcid_expanded",
    name: "ORCID public search (json)",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://pub.orcid.org/v3.0/expanded-search/?q=machine+learning&rows=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `ORCID public search (json) ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`ORCID public search (json): ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["orcid"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "ukri_gtr_projects",
    name: "UKRI Gateway to Research projects",
    pillar: "jobs",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://gtr.ukri.org/gtr/api/projects?s=10",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `UKRI Gateway to Research projects ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`UKRI Gateway to Research projects: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["ukri"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "arbeitnow_page2",
    name: "Arbeitnow jobs page 2",
    pillar: "jobs",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://www.arbeitnow.com/api/job-board-api?page=2",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Arbeitnow jobs page 2 ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Arbeitnow jobs page 2: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["arbeitnow"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "remotive_softwaredev",
    name: "Remotive software-dev jobs (50)",
    pillar: "jobs",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://remotive.com/api/remote-jobs?category=software-dev&limit=50",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Remotive software-dev jobs (50) ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Remotive software-dev jobs (50): ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["remotive"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "ashby_ramp",
    name: "Ashby job board: Ramp",
    pillar: "jobs",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.ashbyhq.com/posting-api/job-board/ramp",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Ashby job board: Ramp ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Ashby job board: Ramp: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["ashby"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "lever_spotify",
    name: "Lever postings: Spotify",
    pillar: "jobs",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.lever.co/v0/postings/spotify?mode=json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Lever postings: Spotify ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Lever postings: Spotify: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["lever"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "smartrecruiters_visa",
    name: "SmartRecruiters postings: Visa",
    pillar: "jobs",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.smartrecruiters.com/v1/companies/visa/postings?limit=50",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `SmartRecruiters postings: Visa ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`SmartRecruiters postings: Visa: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["smartrecruiters"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "greenhouse_cloudflare",
    name: "Greenhouse job board: Cloudflare",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.jobs || []).slice(0, 12).map((job) => ({
        title: `${job.title} · Greenhouse`,
        summary: job.location?.name || "",
        soundByte: `Greenhouse is hiring ${job.title}.`,
        url: job.absolute_url,
        timestamp: job.updated_at || job.created_at,
        tags: ["greenhouse", "jobs"],
        kind: "job",
        key: String(job.id),
      }));
    },
  }),
adapter({
    id: "greenhouse_coinbase",
    name: "Greenhouse job board: Coinbase",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://boards-api.greenhouse.io/v1/boards/coinbase/jobs",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.jobs || []).slice(0, 12).map((job) => ({
        title: `${job.title} · Greenhouse`,
        summary: job.location?.name || "",
        soundByte: `Greenhouse is hiring ${job.title}.`,
        url: job.absolute_url,
        timestamp: job.updated_at || job.created_at,
        tags: ["greenhouse", "jobs"],
        kind: "job",
        key: String(job.id),
      }));
    },
  }),
adapter({
    id: "greenhouse_discord",
    name: "Greenhouse job board: Discord",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://boards-api.greenhouse.io/v1/boards/discord/jobs",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.jobs || []).slice(0, 12).map((job) => ({
        title: `${job.title} · Greenhouse`,
        summary: job.location?.name || "",
        soundByte: `Greenhouse is hiring ${job.title}.`,
        url: job.absolute_url,
        timestamp: job.updated_at || job.created_at,
        tags: ["greenhouse", "jobs"],
        kind: "job",
        key: String(job.id),
      }));
    },
  }),
adapter({
    id: "open_notify_iss",
    name: "Open Notify ISS position",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "http://api.open-notify.org/iss-now.json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Open Notify ISS position ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Open Notify ISS position: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["open"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "tfl_status",
    name: "TfL line status (London Underground)",
    pillar: "world",
    priority: 1,
    kind: "event",
    delivery: "browser_direct",
    url: "https://api.tfl.gov.uk/Line/Mode/tube/Status",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.incidents || []).slice(0, 10).map((inc) => ({
        title: inc.name,
        summary: clip(inc.incident_updates?.[0]?.body || inc.status || "", 240),
        soundByte: `TfL line status (London Underground): ${inc.name} (${inc.status}).`,
        url: inc.shortlink || this.url,
        timestamp: inc.updated_at || inc.created_at,
        tags: ["status"],
        kind: "event",
        metrics: { alert: inc.status !== "resolved" },
        key: inc.id,
      }));
    },
  }),
adapter({
    id: "citybikes_networks",
    name: "CityBikes networks",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.citybik.es/v2/networks",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `CityBikes networks ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`CityBikes networks: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["citybikes"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "nager_holidays_us",
    name: "Nager.Date US public holidays 2027",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 1440,
    delivery: "browser_direct",
    url: "https://date.nager.at/api/v3/PublicHolidays/2027/US",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Nager.Date US public holidays 2027 ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Nager.Date US public holidays 2027: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["nager"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "ipapi_json",
    name: "ipapi.co caller geolocation",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://ipapi.co/json/",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `ipapi.co caller geolocation ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`ipapi.co caller geolocation: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["ipapi"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "spacedevs_events",
    name: "Launch Library 2 events upcoming",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://ll.thespacedevs.com/2.2.0/event/upcoming/?limit=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Launch Library 2 events upcoming ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Launch Library 2 events upcoming: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["spacedevs"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "spacedevs_agencies",
    name: "Launch Library 2 agencies",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://ll.thespacedevs.com/2.2.0/agencies/?limit=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Launch Library 2 agencies ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Launch Library 2 agencies: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["spacedevs"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "swpc_kp_forecast",
    name: "NOAA SWPC 3-day forecast text",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://services.swpc.noaa.gov/text/3-day-forecast.txt",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `NOAA SWPC 3-day forecast text ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NOAA SWPC 3-day forecast text: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["swpc"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "swpc_aurora",
    name: "NOAA SWPC OVATION aurora",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://services.swpc.noaa.gov/json/ovation_aurora_latest.json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `NOAA SWPC OVATION aurora ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NOAA SWPC OVATION aurora: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["swpc"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "nws_alerts_az",
    name: "NWS active alerts: Arizona",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.weather.gov/alerts/active?area=AZ",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const props = row.properties || {};
        const area = String(props.areaDesc || "").split(";")[0].trim();
        const headline = String(props.headline || props.event || "").replace(/\s+/g, " ").trim();
        const title = headline || [props.event, area].filter(Boolean).join(" · ") || `NWS alert · Arizona ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NWS active alerts: Arizona: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["nws"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "nws_alerts_ca",
    name: "NWS active alerts: California",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.weather.gov/alerts/active?area=CA",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const props = row.properties || {};
        const area = String(props.areaDesc || "").split(";")[0].trim();
        const headline = String(props.headline || props.event || "").replace(/\s+/g, " ").trim();
        const title = headline || [props.event, area].filter(Boolean).join(" · ") || `NWS alert · California ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NWS active alerts: California: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["nws"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "eonet_open",
    name: "NASA EONET open events (v3)",
    pillar: "world",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=50",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `NASA EONET open events (v3) ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NASA EONET open events (v3): ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["eonet"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "artic_artworks",
    name: "Art Institute of Chicago artworks",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://api.artic.edu/api/v1/artworks?limit=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Art Institute of Chicago artworks ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Art Institute of Chicago artworks: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["artic"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "wayback_availability",
    name: "Wayback Machine availability API",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://archive.org/wayback/available?url=github.com",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Wayback Machine availability API ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Wayback Machine availability API: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["wayback"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "musicbrainz_rel",
    name: "MusicBrainz recent releases",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://musicbrainz.org/ws/2/release?query=date:2026*&fmt=json&limit=25",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `MusicBrainz recent releases ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`MusicBrainz recent releases: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["musicbrainz"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "lemmy_technology",
    name: "Lemmy c/technology hot posts",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://lemmy.world/api/v3/post/list?sort=Hot&limit=25&community_name=technology",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Lemmy c/technology hot posts ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Lemmy c/technology hot posts: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["lemmy"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
rss({
    id: "bsky_whats_hot_feed",
    name: "Bluesky What's Hot feed (public API)",
    pillar: "trending",
    priority: 2,
    delivery: "browser_direct",
    url: "https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?feed=at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.generator/whats-hot&limit=25",
    tags: ["bsky"],
    kind: "article",
    limit: 12,
  }),
adapter({
    id: "fosstodon_trends",
    name: "Fosstodon trending statuses",
    pillar: "trending",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://fosstodon.org/api/v1/trends/statuses?limit=20",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Fosstodon trending statuses ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Fosstodon trending statuses: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["fosstodon"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "devto_fresh",
    name: "DEV fresh articles",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://dev.to/api/articles?per_page=30&state=fresh",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `DEV fresh articles ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`DEV fresh articles: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["devto"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "hn_updates",
    name: "Hacker News updates",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://hacker-news.firebaseio.com/v0/updates.json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Hacker News updates ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Hacker News updates: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["hn"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "hn_maxitem",
    name: "Hacker News max item",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://hacker-news.firebaseio.com/v0/maxitem.json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Hacker News max item ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Hacker News max item: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["hn"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "stackexchange_hot",
    name: "Stack Exchange hot questions: Stack Overflow",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.stackexchange.com/2.3/questions?order=desc&sort=hot&site=stackoverflow&pagesize=30",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Stack Exchange hot questions: Stack Overflow ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Stack Exchange hot questions: Stack Overflow: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["stackexchange"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "stackexchange_sites",
    name: "Stack Exchange sites list",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://api.stackexchange.com/2.3/sites?pagesize=100",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Stack Exchange sites list ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Stack Exchange sites list: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["stackexchange"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "crates_summary",
    name: "crates.io summary",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://crates.io/api/v1/summary",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `crates.io summary ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`crates.io summary: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["crates"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "pypi_json_requests",
    name: "PyPI JSON: requests",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://pypi.org/pypi/requests/json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `PyPI JSON: requests ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`PyPI JSON: requests: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["pypi"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "npm_registry_react",
    name: "npm registry: react",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://registry.npmjs.org/react/latest",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `npm registry: react ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`npm registry: react: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["npm"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "nuget_search",
    name: "NuGet search",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://azuresearch-usnc.nuget.org/query?take=25&prerelease=false",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `NuGet search ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`NuGet search: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["nuget"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "homebrew_analytics",
    name: "Homebrew analytics 30d install",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://formulae.brew.sh/api/analytics/install/30d.json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Homebrew analytics 30d install ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Homebrew analytics 30d install: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["homebrew"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "endoflife_all",
    name: "endoflife.date products",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://endoflife.date/api/all.json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `endoflife.date products ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`endoflife.date products: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["endoflife"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "osv_vulns",
    name: "OSV package vulnerabilities",
    pillar: "tech",
    priority: 2,
    kind: "alert",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://api.osv.dev/v1/query",
    async collect() {
      const packages = [
        ["PyPI", "requests"],
        ["PyPI", "django"],
        ["npm", "lodash"],
        ["npm", "express"],
        ["Go", "golang.org/x/net"],
        ["Maven", "org.apache.logging.log4j:log4j-core"],
      ];
      const found = [];
      for (const [ecosystem, name] of packages) {
        const response = await fetch(this.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ package: { ecosystem, name } }),
        });
        if (!response.ok) continue;
        const json = await response.json();
        for (const vuln of json.vulns || []) found.push({ ...vuln, ecosystem, packageName: name });
      }
      const seen = new Set();
      return found
        .sort((a, b) => Date.parse(b.modified || b.published || 0) - Date.parse(a.modified || a.published || 0))
        .filter((vuln) => {
          if (!vuln.id || seen.has(vuln.id)) return false;
          seen.add(vuln.id);
          return true;
        })
        .slice(0, 20)
        .map((vuln) => {
          const alias = (vuln.aliases || []).find((id) => /^CVE-/.test(id));
          const summary = vuln.summary || vuln.details || vuln.id;
          return {
            title: `${alias || vuln.id}: ${clip(summary, 140)}`,
            summary: clip(vuln.details || summary, 280),
            soundByte: clip(`${vuln.packageName}: ${summary}`, 180),
            url: alias ? `https://nvd.nist.gov/vuln/detail/${alias}` : `https://osv.dev/vulnerability/${vuln.id}`,
            timestamp: vuln.modified || vuln.published,
            tags: ["osv", vuln.ecosystem, vuln.packageName],
            kind: "alert",
            key: vuln.id,
          };
        });
    },
  }),
  adapter({
    id: "github_advisories",
    name: "GitHub security advisories",
    pillar: "tech",
    priority: 1,
    kind: "alert",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://api.github.com/advisories?per_page=20&sort=published&direction=desc",
    async collect() {
      const json = await fetchJson(this.url);
      const rows = Array.isArray(json) ? json : [];
      return rows.slice(0, 20).map((row) => ({
        title: `${row.cve_id || row.ghsa_id}: ${row.summary || row.ghsa_id}`,
        summary: clip(row.description || row.summary || "", 280),
        soundByte: clip(row.summary || row.ghsa_id, 180),
        url: row.html_url || `https://github.com/advisories/${row.ghsa_id}`,
        timestamp: row.published_at || row.updated_at,
        tags: ["github", "advisory", row.severity].filter(Boolean),
        kind: "alert",
        metrics: { severity: row.severity || "", cvss: row.cvss?.score ?? null },
        key: row.ghsa_id,
      }));
    },
  }),
  adapter({
    id: "cve_circl",
    name: "CIRCL recent vulnerabilities",
    pillar: "tech",
    priority: 2,
    kind: "alert",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://cve.circl.lu/api/last",
    async collect() {
      const json = await fetchJson(this.url);
      const rows = Array.isArray(json) ? json : [];
      return rows
        .filter((row) => (row.id || (row.aliases || []).some((id) => /^CVE-/.test(id))) && (row.details || row.summary))
        .slice(0, 20)
        .map((row) => {
          const alias = (row.aliases || []).find((id) => /^CVE-/.test(id)) || row.id;
          const detail = row.details || row.summary || alias;
          return {
            title: `${alias}: ${clip(detail, 140)}`,
            summary: clip(detail, 280),
            soundByte: clip(detail, 180),
            url: /^CVE-/.test(alias) ? `https://nvd.nist.gov/vuln/detail/${alias}` : `https://vulnerability.circl.lu/vuln/${encodeURIComponent(row.id)}`,
            timestamp: row.modified || row.published,
            tags: ["cve", "circl"],
            kind: "alert",
            key: row.id || alias,
          };
        });
    },
  }),
adapter({
    id: "tor_onionoo",
    name: "Tor Onionoo relay summary",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 15,
    delivery: "browser_direct",
    url: "https://onionoo.torproject.org/summary?limit=50",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `Tor Onionoo relay summary ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`Tor Onionoo relay summary: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["tor"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "iana_rdap_dns",
    name: "IANA RDAP DNS bootstrap",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://data.iana.org/rdap/dns.json",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `IANA RDAP DNS bootstrap ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`IANA RDAP DNS bootstrap: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["iana"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
adapter({
    id: "rdap_example",
    name: "RDAP lookup: github.com",
    pillar: "tech",
    priority: 3,
    kind: "metric",
    ttlMinutes: 60,
    delivery: "browser_direct",
    url: "https://rdap.verisign.com/com/v1/domain/github.com",
    async collect() {
      const json = await fetchJson(this.url);
      let rows = Array.isArray(json) ? json : json.results || json.data || json.items || json.jobs || json.features || json.value || json.molecules || json.targets || json.species || [];
      if (!Array.isArray(rows) && json.PropertyTable?.Properties) rows = json.PropertyTable.Properties;
      if (!Array.isArray(rows)) rows = [json];
      return rows.slice(0, 12).map((row, index) => {
        const title = row.title || row.name || row.display_name || row.displayName || row.pref_name || row.scientificName || row.common_name || row.product_description || row.incident_name || row.id || row.CID || `RDAP lookup: github.com ${index + 1}`;
        const summary = clip(row.summary || row.description || row.comment || row.status || row.place || "", 240);
        return {
          title: String(title).slice(0, 220),
          summary: summary || String(title),
          soundByte: clip(`RDAP lookup: github.com: ${title}`, 180),
          url: row.url || row.html_url || row.uri || row.id || this.url,
          timestamp: row.timestamp || row.updated_at || row.created_at || row.date || row.time || row.published || new Date().toISOString(),
          tags: ["rdap"],
          kind: "metric",
          key: String(row.id || row.key || row.CID || title || index),
        };
      }).filter((item) => item.title);
    },
  }),
];
