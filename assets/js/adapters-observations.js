import { fetchJson, fetchText, parseFeed } from "./util.js";

const portLayer = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0";
const canadaAlerts = "https://api.weather.gc.ca/collections/weather-alerts/items";
const foodPrices = "https://fdw.fews.net/api/marketpricefacts/";
const gemSeries = country => "https://api.worldbank.org/v2/country/" + country +
  "/indicator/IPTOTSAKD?source=15&format=json";
const world = { categoryId: "world", categoryLabel: "World / Earth", priority: 2 };
export const OBSERVATION_ADAPTERS = [
  {
    ...world, id: "worldbank_gem_industry", name: "World Bank Global Economic Monitor",
    categoryId: "business", categoryLabel: "Business", delivery: "snapshot_json", ttlMinutes: 1440, kind: "metric",
    url: gemSeries("BR;ID;IN;MX;ZA") + "&mrnev=1&frequency=M&per_page=100",
    async collect() {
      const [, observations] = await fetchJson(this.url);
      return observations.filter(r => r.indicator?.id === "IPTOTSAKD" && r.country?.id &&
        /^\d{4}M(0[1-9]|1[0-2])$/.test(r.date) && Number.isFinite(r.value)).map(r => {
        const month = r.date.replace("M", "-");
        return {
          key: r.country.id + "/IPTOTSAKD/" + r.date,
          title: r.country.value + " · Industrial production · " + month,
          summary: r.value.toLocaleString("en-US") + " constant US dollars, seasonally adjusted. Observation month " + month,
          timestamp: month + "-01", url: gemSeries(r.country.id) + "&date=" + r.date,
          geo: { country: r.country.id }, tags: ["industrial production", "GEM"],
          metrics: { value: r.value, unit: "constant USD", period: r.date, series: r.indicator.id }
        };
      });
    }
  },
  {
    ...world, id: "portwatch_chokepoints", name: "IMF PortWatch chokepoints",
    categoryId: "business", categoryLabel: "Business", delivery: "browser_direct", ttlMinutes: 720, kind: "metric",
    url: portLayer + "/query?where=1%3D1&outFields=*&orderByFields=date%20DESC&resultRecordCount=15&f=json",
    async collect() {
      const data = await fetchJson(this.url);
      return data.features.map(f => f.attributes)
        .filter(r => r.portid && r.date && Number.isFinite(r.n_total) && Number.isInteger(r.ObjectId))
        .map(r => ({
          key: r.portid + "/" + r.date, title: r.portname + " · " + r.n_total + " vessel transits",
          summary: "Daily vessel transit estimate for " + r.date, timestamp: r.date,
          url: portLayer + "/" + r.ObjectId + "?f=pjson",
          metrics: { vessel_transits: r.n_total, period: r.date }, tags: ["maritime trade", "PortWatch"]
        }));
    }
  },
  {
    ...world, id: "eccc_weather_bulletins", name: "Environment Canada weather bulletins",
    delivery: "browser_direct", ttlMinutes: 15, kind: "event",
    url: canadaAlerts + "?limit=5&f=json",
    async collect() {
      const data = await fetchJson(this.url);
      return data.features.filter(f => f.id && f.properties?.publication_datetime).map(f => {
        const p = f.properties;
        return { key: f.id, title: [p.status_en, p.alert_name_en, p.feature_name_en].filter(Boolean).join(" · "),
          summary: p.alert_text_en, timestamp: p.publication_datetime,
          url: canadaAlerts + "/" + encodeURIComponent(f.id) + "?f=json",
          tags: ["Canada", "weather bulletin"], geo: { country: "CA" },
          metrics: { status: p.status_en, province: p.province, expires: p.expiration_datetime } };
      });
    }
  },
  {
    ...world, id: "fews_market_prices", name: "FEWS NET market prices (historical sample)",
    delivery: "snapshot_json", ttlMinutes: 1440, kind: "metric",
    url: foodPrices + "?format=json&page_size=3",
    async collect() {
      const data = await fetchJson(this.url);
      return data.results.filter(r => r.data_usage_policy === "Public" && r.collection_status === "Published" &&
        r.dataseries && r.market && r.period_date && r.product && r.unit && r.currency && Number.isFinite(r.value))
        .map(r => ({
          key: r.dataseries + "/" + r.period_date,
          title: [r.market, r.product, r.value + " " + r.currency + "/" + r.unit].join(" · "),
          summary: [r.country, r.price_type, r.period_date, r.source_organization, "Sample page · series " + r.dataseries].join(" · "),
          timestamp: r.period_date, url: this.url, tags: ["historical prices"], geo: { country: r.country_code },
          metrics: { price: r.value, unit: r.unit, currency: r.currency, upstream: r.source_organization, series: r.dataseries }
        }));
    }
  },
  ...[["en","allafrica.com"],["fr","fr.allafrica.com"]].map(([lang,host]) => ({
    ...world, id: "allafrica_" + lang, name: "AllAfrica (" + lang + ")", kind: "article",
    delivery: "snapshot_json", ttlMinutes: 60, providerFamily: "AllAfrica", language: lang,
    url: "https://" + host + "/tools/headlines/rdf/latest/headlines.rdf",
    async collect() {
      return parseFeed(await fetchText(this.url)).filter(r => r.link && r.date).slice(0,10).map(r => ({
        key: r.link, title: r.title, summary: r.title, timestamp: r.date, url: r.link,
        tags: ["AllAfrica", lang], language: lang
      }));
    }
  }))
];
