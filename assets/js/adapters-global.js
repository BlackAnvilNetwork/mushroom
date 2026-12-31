import { fetchJson, fetchText, parseFeed } from "./util.js";
import { PUBLIC_AFFAIRS_ADAPTERS } from "./adapters-public-affairs.js";

const usdCad = "https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json";
const selic = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados";
const daily = {
  categoryId: "business", categoryLabel: "Business", kind: "metric",
  delivery: "snapshot_json", priority: 2, ttlMinutes: 1440,
};

function headlines(id, name, language, url) {
  return {
    id, name, language, url, categoryId: "world", categoryLabel: "World / Earth",
    delivery: "snapshot_json", kind: "article", priority: 2, ttlMinutes: 60,
    async collect() {
      const rows = parseFeed(await fetchText(this.url));
      return rows.filter(row => row.link && row.date).slice(0, 10).map(row => ({
        key: row.link, title: row.title, timestamp: row.date, url: row.link,
        tags: [name, language],
      }));
    },
  };
}

export const GLOBAL_ADAPTERS = [
  {
    ...daily, id: "boc_usd_cad", name: "Bank of Canada · USD/CAD",
    url: usdCad + "?recent=1",
    async collect() {
      const { observations } = await fetchJson(this.url);
      return observations.filter(row => row.d && Number(row.FXUSDCAD?.v) > 0).map(row => ({
        key: row.d, title: `USD/CAD · ${row.FXUSDCAD.v} CAD per US dollar`,
        summary: `Bank of Canada daily average for ${row.d}`, timestamp: row.d,
        url: `${usdCad}?start_date=${row.d}&end_date=${row.d}`,
        geo: { country: "CA" }, metrics: { cad_per_usd: Number(row.FXUSDCAD.v) },
        tags: ["exchange rates", "FXUSDCAD"],
      }));
    },
  },
  {
    ...daily, id: "bcb_selic_target", name: "Banco Central do Brasil · Selic target",
    url: selic,
    async collect() {
      // SGS 432 includes future effective days. Request today's Brazilian date explicitly.
      const date = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo" }).format(new Date());
      const url = `${selic}?formato=json&dataInicial=${date}&dataFinal=${date}`;
      const rows = await fetchJson(url);
      const timestamp = date.split("/").reverse().join("-");
      return rows.filter(row => row.data === date && row.valor?.trim() && Number.isFinite(Number(row.valor)))
        .map(row => ({
          key: timestamp, title: `Brazil · Selic target ${row.valor}% per year`,
          summary: `Central bank policy rate in effect on ${timestamp}`, timestamp, url,
          geo: { country: "BR" }, metrics: { selic_target_pct_pa: Number(row.valor) },
          tags: ["monetary policy", "SGS 432"],
        }));
    },
  },
  headlines("agencia_brasil_pt", "Agência Brasil", "pt", "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml"),
  headlines("antara_id", "ANTARA", "id", "https://www.antaranews.com/rss/terkini.xml"),
  ...PUBLIC_AFFAIRS_ADAPTERS,
];
