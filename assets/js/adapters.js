import { OBSERVATION_ADAPTERS } from "./adapters-observations.js";
import { GLOBAL_ADAPTERS } from "./adapters-global.js";
/** Browser-direct adapters for verified CORS-open sources, plus Lobsters as a snapshot source. */

import {
  clip,
  daysAgoIso,
  fetchJson,
  fetchText,
  fmtPct,
  fmtUsd,
  parseFeed,
  stripHtml,
  utcParts,
} from "./util.js";
import {
  FRANKFURTER_MAJORS,
  frankfurterLatestUrl,
  frankfurterSignals,
} from "./frankfurter.js";
import { WAVE2_ADAPTERS } from "./adapters-wave2.js";
import { NEWS_ADAPTERS } from "./adapters-news.js";
import { WAVE3_ADAPTERS } from "./adapters-wave3.js";
import { SCIENCE_ADAPTERS } from "./adapters-science.js";
import { VULN_ADAPTERS } from "./adapters-vuln.js";
import { TREND_ADAPTERS } from "./adapters-trends.js";

const P = {
  business: ["business", "Business"],
  tech: ["tech", "Tech / AI"],
  markets: ["markets", "Markets / Crypto"],
  trending: ["trending", "Trending"],
  world: ["world", "World / Earth"],
  jobs: ["jobs", "Jobs"],
};

/** Downsample a CoinGecko hourly 7d sparkline to at most `maxPoints` prices (6 significant digits). */
export function compactSparkline(prices, maxPoints = 56) {
  if (!Array.isArray(prices)) return null;
  const clean = prices.map(Number).filter((value) => Number.isFinite(value) && value > 0);
  if (clean.length < 2) return null;
  const out = [];
  if (clean.length <= maxPoints) {
    out.push(...clean);
  } else {
    for (let i = 0; i < maxPoints; i += 1) {
      const index = Math.round((i * (clean.length - 1)) / (maxPoints - 1));
      out.push(clean[index]);
    }
  }
  return out.map((value) => Number(value.toPrecision(6)));
}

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

function latestJsonStat(dataset) {
  const ids = dataset.id || [];
  const size = dataset.size || [];
  const timePos = ids.indexOf("time");
  if (timePos < 0) return null;
  const strides = new Array(size.length);
  let stride = 1;
  for (let i = size.length - 1; i >= 0; i -= 1) {
    strides[i] = stride;
    stride *= size[i];
  }
  const index = dataset.dimension?.time?.category?.index || {};
  const labels = Object.entries(index).sort((a, b) => a[1] - b[1]);
  const last = labels.at(-1);
  if (!last) return null;
  let value = null;
  for (const [key, cell] of Object.entries(dataset.value || {})) {
    const idx = Number(key);
    const timeIndex = Math.floor(idx / strides[timePos]) % size[timePos];
    if (timeIndex === last[1]) {
      value = cell;
      break;
    }
  }
  return { period: last[0], value };
}

function gdeltStamp(url) {
  const match = String(url).match(/(\d{14})/);
  if (!match) return new Date().toISOString();
  const stamp = match[1];
  return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}Z`;
}

async function wikiDated(buildUrl) {
  for (const days of [1, 2, 3, 0]) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - days);
    const parts = utcParts(date);
    const url = buildUrl(parts);
    try {
      return { json: await fetchJson(url), parts, url };
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  throw new Error("Wikipedia date window unavailable");
}

const CORE_ADAPTERS = [
  adapter({
    id: "fedreg_docs",
    name: "Federal Register",
    pillar: "business",
    priority: 1,
    kind: "filing",
    url: "https://www.federalregister.gov/api/v1/documents.json?per_page=20&order=newest",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.results || []).slice(0, 16).map((doc) => {
        const agency = doc.agencies?.[0]?.name || "Federal agency";
        return {
          title: doc.title,
          summary: clip(stripHtml(doc.abstract || `${doc.type || "Document"} from ${agency}.`), 280),
          soundByte: `${doc.type || "Document"} · ${agency}. ${clip(doc.title, 140)}`,
          url: doc.html_url,
          timestamp: doc.publication_date,
          tags: [doc.type, agency].filter(Boolean),
          kind: "filing",
          metrics: { page_count: doc.page_length || null },
          key: doc.document_number || doc.html_url,
        };
      });
    },
  }),
  adapter({
    id: "fedreg_public_inspection",
    name: "Federal Register inspection",
    pillar: "business",
    priority: 1,
    kind: "filing",
    url: "https://www.federalregister.gov/api/v1/public-inspection-documents/current.json",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.results || []).slice(0, 12).map((doc) => ({
        title: doc.title || doc.document_number,
        summary: `${(doc.agency_names || []).join(", ") || "Agency filing"} · ${doc.filing_type || "public inspection"}`,
        soundByte: `Pre-publication filing ${doc.document_number || ""} from ${(doc.agency_names || [])[0] || "a federal agency"}.`.replace(/\s+/g, " "),
        url: doc.html_url,
        timestamp: doc.filed_at || doc.publication_date,
        tags: doc.agency_names || [],
        kind: "filing",
        key: doc.document_number,
      }));
    },
  }),
  adapter({
    id: "sec_submissions_apple",
    name: "SEC EDGAR · Apple",
    pillar: "business",
    priority: 2,
    kind: "filing",
    url: "https://data.sec.gov/submissions/CIK0000320193.json",
    async collect() {
      const json = await fetchJson(this.url, { headers: { Accept: "application/json" } });
      const recent = json.filings?.recent || {};
      const forms = recent.form || [];
      const items = [];
      const cik = String(json.cik || "320193").replace(/^0+/, "");
      for (let i = 0; i < Math.min(forms.length, 18); i += 1) {
        const form = forms[i];
        const accession = recent.accessionNumber?.[i] || "";
        const doc = recent.primaryDocument?.[i] || "";
        const filed = recent.filingDate?.[i];
        const desc = recent.primaryDocDescription?.[i] || form;
        const url = accession
          ? `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}/${doc}`
          : "https://www.sec.gov/edgar/browse/?CIK=320193";
        items.push({
          title: `Apple ${form}: ${desc}`,
          summary: `SEC filing ${form} accepted ${recent.acceptanceDateTime?.[i] || filed}.`,
          soundByte: `Apple filed a ${form} with the SEC on ${filed}.`,
          url,
          timestamp: recent.acceptanceDateTime?.[i] || filed,
          tags: ["SEC", form, "AAPL"],
          kind: "filing",
          metrics: { form },
          key: accession || `${form}-${filed}-${i}`,
        });
      }
      return items;
    },
  }),
  adapter({
    id: "yc_companies",
    name: "Y Combinator directory",
    pillar: "business",
    priority: 4,
    ttlMinutes: 1440,
    kind: "release",
    url: "https://yc-oss.github.io/api/companies/all.json",
    async collect() {
      const json = await fetchJson(this.url, { timeout: 30000 });
      return [...json]
        .filter((company) => company.launched_at && company.name)
        .sort((a, b) => b.launched_at - a.launched_at)
        .slice(0, 14)
        .map((company) => ({
          title: company.name,
          summary: clip(company.one_liner || company.long_description || company.industry || "YC company", 280),
          soundByte: `${company.name} (${company.batch || "YC"}) — ${clip(company.one_liner || company.industry || "new listing", 140)}`,
          url: company.website || company.url || `https://www.ycombinator.com/companies/${company.slug}`,
          timestamp: company.launched_at,
          tags: [company.batch, company.industry, company.status].filter(Boolean),
          kind: "release",
          metrics: { team_size: company.team_size || null },
          key: company.slug || company.id,
        }));
    },
  }),
  rss({
    id: "cnbc_business_rss",
    name: "CNBC Business",
    pillar: "business",
    priority: 1,
    url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147",
    tags: ["markets"],
  }),
  rss({
    id: "marketwatch_top_rss",
    name: "MarketWatch",
    pillar: "business",
    priority: 1,
    url: "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    tags: ["markets"],
  }),
  rss({
    id: "fastcompany_rss",
    name: "Fast Company",
    pillar: "business",
    priority: 2,
    url: "https://www.fastcompany.com/latest/rss",
  }),
  rss({
    id: "inc_rss",
    name: "Inc.",
    pillar: "business",
    priority: 2,
    url: "https://www.inc.com/rss/",
  }),
  rss({
    id: "nyt_business_rss",
    name: "NYT Business",
    pillar: "business",
    priority: 1,
    url: "https://rss.nytimes.com/services/xml/rss/nyt/Business.xml",
  }),
  adapter({
    id: "openfda_enforcement",
    name: "openFDA enforcement",
    pillar: "business",
    priority: 2,
    kind: "event",
    url: "https://api.fda.gov/drug/enforcement.json?limit=15",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.results || []).map((row) => {
        const where = [row.city, row.state].filter(Boolean).join(", ");
        return {
          title: `${row.classification || "Recall"}: ${row.recalling_firm || row.product_description || "Drug enforcement"}`,
          summary: clip(stripHtml(row.reason_for_recall || row.product_description || ""), 280),
          soundByte: `${row.classification || "Enforcement"} by ${row.recalling_firm || "a firm"}${where ? ` in ${where}` : ""}.`,
          url: row.recall_number
            ? `https://api.fda.gov/drug/enforcement.json?search=recall_number:${encodeURIComponent(row.recall_number)}&limit=1`
            : "https://open.fda.gov/apis/drug/enforcement/",
          timestamp: row.report_date,
          tags: [row.classification, "FDA", "recall"].filter(Boolean),
          kind: "event",
          metrics: { classification: row.classification || null },
          key: row.recall_number || row.event_id,
        };
      });
    },
  }),

  adapter({
    id: "coingecko_global",
    name: "CoinGecko global",
    pillar: "markets",
    priority: 1,
    kind: "metric",
    url: "https://api.coingecko.com/api/v3/global",
    async collect() {
      const json = await fetchJson(this.url);
      const data = json.data || {};
      const cap = data.total_market_cap?.usd;
      const change = data.market_cap_change_percentage_24h_usd;
      const btc = data.market_cap_percentage?.btc;
      return [
        {
          title: "Crypto market cap",
          summary: `Total crypto market cap ${fmtUsd(cap)} (${fmtPct(change)} 24h). Bitcoin dominance ${btc != null ? `${btc.toFixed(1)}%` : "—"}. ${data.active_cryptocurrencies?.toLocaleString?.() || data.active_cryptocurrencies} active assets.`,
          soundByte: `Crypto market cap ${fmtUsd(cap)} (${fmtPct(change)} 24h), BTC dominance ${btc != null ? `${btc.toFixed(1)}%` : "—"}.`,
          url: "https://www.coingecko.com/en/charts",
          timestamp: new Date().toISOString(),
          tags: ["crypto", "market-cap"],
          kind: "metric",
          metrics: { market_cap_usd: cap ?? null, change_pct: change ?? null, btc_dominance: btc ?? null },
          key: "global",
        },
      ];
    },
  }),
  adapter({
    id: "coingecko_markets",
    name: "CoinGecko markets",
    pillar: "markets",
    priority: 1,
    kind: "metric",
    url: "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&price_change_percentage=1h,24h,7d&sparkline=true",
    async collect() {
      const rows = await fetchJson(this.url);
      return rows.slice(0, 100).map((coin) => ({
        title: coin.name,
        summary: `${coin.symbol?.toUpperCase()} ${fmtUsd(coin.current_price)} · ${fmtPct(coin.price_change_percentage_24h)} 24h · mcap ${fmtUsd(coin.market_cap)}`,
        soundByte: `${coin.name} ${fmtUsd(coin.current_price)} (${fmtPct(coin.price_change_percentage_24h)} 24h), rank ${coin.market_cap_rank}.`,
        url: `https://www.coingecko.com/en/coins/${coin.id}`,
        timestamp: coin.last_updated,
        tags: [coin.symbol?.toUpperCase(), "crypto"].filter(Boolean),
        kind: "metric",
        metrics: {
          symbol: coin.symbol?.toUpperCase(),
          price_usd: coin.current_price,
          change_pct: coin.price_change_percentage_24h,
          market_cap: coin.market_cap,
          volume_usd: coin.total_volume,
          high_24h: num(coin.high_24h),
          low_24h: num(coin.low_24h),
          change_1h: num(coin.price_change_percentage_1h_in_currency),
          change_7d: num(coin.price_change_percentage_7d_in_currency),
          rank: num(coin.market_cap_rank),
          // Hourly 7d closes, downsampled to ~56 points so the Measured price chart
          // and row sparklines draw a real curve without bloating the cache.
          spark_7d: compactSparkline(coin.sparkline_in_7d?.price),
        },
        key: coin.id,
      }));
    },
  }),
  adapter({
    id: "coingecko_trending",
    name: "CoinGecko trending",
    pillar: "markets",
    priority: 1,
    kind: "trend",
    url: "https://api.coingecko.com/api/v3/search/trending",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.coins || []).slice(0, 8).map((row, index) => {
        const item = row.item || {};
        const pct = item.data?.price_change_percentage_24h?.usd ?? item.data?.price_change_percentage_24h;
        const price = num(item.data?.price);
        return {
          title: `${item.name} trending`,
          summary: `${item.symbol} is #${index + 1} on CoinGecko trending search.${price != null ? ` Price ${fmtUsd(price)}.` : ""}`,
          soundByte: `${item.name} (${item.symbol}) is trending on CoinGecko${fmtPct(pct) ? `, ${fmtPct(pct)} 24h` : ""}.`,
          url: `https://www.coingecko.com/en/coins/${item.id}`,
          timestamp: new Date().toISOString(),
          tags: [item.symbol, "trending", "crypto"].filter(Boolean),
          kind: "trend",
          metrics: { price_usd: price, change_pct: num(pct), rank: item.market_cap_rank ?? null },
          key: item.id,
        };
      });
    },
  }),
  adapter({
    id: "coingecko_categories",
    name: "CoinGecko categories",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://api.coingecko.com/api/v3/coins/categories",
    async collect() {
      const rows = await fetchJson(this.url);
      return [...rows]
        .filter((row) => row.market_cap)
        .sort((a, b) => b.market_cap - a.market_cap)
        .slice(0, 8)
        .map((row) => ({
          title: row.name,
          summary: `Sector market cap ${fmtUsd(row.market_cap)} (${fmtPct(row.market_cap_change_24h)} 24h).`,
          soundByte: `${row.name} sector is ${fmtUsd(row.market_cap)} (${fmtPct(row.market_cap_change_24h)} 24h).`,
          url: `https://www.coingecko.com/en/categories/${row.id}`,
          timestamp: row.updated_at,
          tags: ["sector", "crypto"],
          kind: "metric",
          metrics: { market_cap: row.market_cap, change_pct: row.market_cap_change_24h },
          key: row.id,
        }));
    },
  }),
  adapter({
    id: "coinpaprika_tickers",
    name: "CoinPaprika",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://api.coinpaprika.com/v1/tickers?limit=80",
    async collect() {
      const rows = await fetchJson(this.url);
      const liquid = rows.filter((row) => row.rank && row.rank <= 60);
      const interesting = [
        ...liquid.slice(0, 5),
        ...[...liquid].sort(
          (a, b) => Math.abs(b.quotes?.USD?.percent_change_24h || 0) - Math.abs(a.quotes?.USD?.percent_change_24h || 0),
        ),
      ];
      const seen = new Set();
      const picked = [];
      for (const row of interesting) {
        if (seen.has(row.id) || picked.length >= 10) continue;
        seen.add(row.id);
        picked.push(row);
      }
      return picked.map((row) => {
        const quote = row.quotes?.USD || {};
        return {
          title: row.name,
          summary: `${row.symbol} ${fmtUsd(quote.price)} · ${fmtPct(quote.percent_change_24h)} 24h on CoinPaprika.`,
          soundByte: `${row.name} ${fmtUsd(quote.price)} (${fmtPct(quote.percent_change_24h)} 24h) via CoinPaprika.`,
          url: `https://coinpaprika.com/coin/${row.id}/`,
          timestamp: row.last_updated,
          tags: [row.symbol, "crypto"],
          kind: "metric",
          metrics: { symbol: row.symbol, price_usd: quote.price, change_pct: quote.percent_change_24h, market_cap: quote.market_cap },
          key: row.id,
        };
      });
    },
  }),
  adapter({
    id: "binance_vision_ticker24",
    name: "Binance 24h",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://data-api.binance.vision/api/v3/ticker/24hr",
    async collect() {
      const rows = await fetchJson(this.url, { timeout: 25000 });
      const list = Array.isArray(rows) ? rows : [rows];
      const junk = /(UP|DOWN|BULL|BEAR)USDT$/;
      const liquid = list.filter((row) => row.symbol?.endsWith("USDT") && !junk.test(row.symbol) && num(row.quoteVolume) > 8_000_000);
      const majors = ["BTCUSDT", "ETHUSDT", "SOLUSDT"];
      const sorted = [...liquid].sort((a, b) => Math.abs(num(b.priceChangePercent) || 0) - Math.abs(num(a.priceChangePercent) || 0));
      const picked = [];
      const seen = new Set();
      for (const symbol of majors) {
        const row = liquid.find((item) => item.symbol === symbol);
        if (row) {
          picked.push(row);
          seen.add(symbol);
        }
      }
      for (const row of sorted) {
        if (seen.has(row.symbol) || picked.length >= 12) continue;
        seen.add(row.symbol);
        picked.push(row);
      }
      return picked.map((row) => {
        const change = num(row.priceChangePercent);
        const price = num(row.lastPrice);
        return {
          title: row.symbol.replace("USDT", ""),
          summary: `${row.symbol} last ${fmtUsd(price)} (${fmtPct(change)} 24h), quote volume ${fmtUsd(row.quoteVolume)}.`,
          soundByte: `${row.symbol} ${fmtUsd(price)} (${fmtPct(change)} 24h) on Binance.`,
          url: `https://www.binance.com/en/trade/${row.symbol}`,
          timestamp: num(row.closeTime) || new Date().toISOString(),
          tags: [row.symbol.replace("USDT", ""), "binance"],
          kind: "metric",
          metrics: { symbol: row.symbol, price_usd: price, change_pct: change, volume_usd: num(row.quoteVolume) },
          key: row.symbol,
        };
      });
    },
  }),
  adapter({
    id: "defillama_protocols",
    name: "DefiLlama protocols",
    pillar: "markets",
    priority: 3,
    kind: "metric",
    url: "https://api.llama.fi/protocols",
    async collect() {
      const rows = await fetchJson(this.url, { timeout: 30000 });
      const alive = rows.filter((row) => num(row.tvl) > 50_000_000);
      const largest = [...alive].sort((a, b) => b.tvl - a.tvl).slice(0, 6);
      const movers = [...alive]
        .filter((row) => typeof row.change_1d === "number")
        .sort((a, b) => Math.abs(b.change_1d) - Math.abs(a.change_1d))
        .slice(0, 6);
      const seen = new Set();
      const picked = [];
      for (const row of [...largest, ...movers]) {
        if (seen.has(row.slug || row.name)) continue;
        seen.add(row.slug || row.name);
        picked.push(row);
      }
      return picked.map((row) => ({
        title: row.name,
        summary: `TVL ${fmtUsd(row.tvl)} (${fmtPct(row.change_1d)} 1d)${row.category ? ` · ${row.category}` : ""}.`,
        soundByte: `${row.name} TVL ${fmtUsd(row.tvl)} (${fmtPct(row.change_1d)} 1d).`,
        url: row.url || `https://defillama.com/protocol/${row.slug || ""}`,
        timestamp: new Date().toISOString(),
        tags: [row.category, row.symbol, "defi"].filter(Boolean),
        kind: "metric",
        metrics: { tvl_usd: row.tvl, change_pct: row.change_1d, change_7d: row.change_7d ?? null },
        key: row.slug || row.name,
      }));
    },
  }),
  adapter({
    id: "defillama_chains",
    name: "DefiLlama chains",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://api.llama.fi/v2/chains",
    async collect() {
      const rows = await fetchJson(this.url);
      return [...rows]
        .filter((row) => num(row.tvl) > 0)
        .sort((a, b) => b.tvl - a.tvl)
        .slice(0, 10)
        .map((row) => ({
          title: row.name,
          summary: `${row.name} DeFi TVL ${fmtUsd(row.tvl)}${row.tokenSymbol ? ` · gas ${row.tokenSymbol}` : ""}.`,
          soundByte: `${row.name} chain TVL is ${fmtUsd(row.tvl)}.`,
          url: `https://defillama.com/chain/${encodeURIComponent(row.name)}`,
          timestamp: new Date().toISOString(),
          tags: [row.tokenSymbol, "defi", "chain"].filter(Boolean),
          kind: "metric",
          metrics: { tvl_usd: row.tvl },
          key: row.name,
        }));
    },
  }),
  adapter({
    id: "defillama_stables",
    name: "DefiLlama stablecoins",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://stablecoins.llama.fi/stablecoins?includePrices=true",
    async collect() {
      const json = await fetchJson(this.url);
      const rows = json.peggedAssets || [];
      return [...rows]
        .map((row) => ({
          row,
          circ: num(row.circulating?.peggedUSD) || 0,
          prev: num(row.circulatingPrevDay?.peggedUSD) || 0,
        }))
        .filter((item) => item.circ > 100_000_000)
        .sort((a, b) => b.circ - a.circ)
        .slice(0, 6)
        .map(({ row, circ, prev }) => {
          const change = prev ? ((circ - prev) / prev) * 100 : null;
          return {
            title: row.name,
            summary: `${row.symbol} circulating ${fmtUsd(circ)}${change != null ? ` (${fmtPct(change)} 1d)` : ""}.`,
            soundByte: `${row.symbol} supply is ${fmtUsd(circ)}${change != null ? ` (${fmtPct(change)} day)` : ""}.`,
            url: `https://defillama.com/stablecoin/${row.id}`,
            timestamp: new Date().toISOString(),
            tags: [row.symbol, "stablecoin"],
            kind: "metric",
            metrics: { circulating_usd: circ, change_pct: change, symbol: row.symbol },
            key: row.id,
          };
        });
    },
  }),
  adapter({
    id: "frankfurter",
    name: "Frankfurter FX",
    pillar: "markets",
    priority: 1,
    kind: "metric",
    url: frankfurterLatestUrl("USD", FRANKFURTER_MAJORS),
    async collect() {
      const json = await fetchJson(this.url);
      return frankfurterSignals(json);
    },
  }),
  adapter({
    id: "kraken_ticker",
    name: "Kraken",
    pillar: "markets",
    priority: 1,
    kind: "metric",
    url: "https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD,SOLUSD",
    async collect() {
      const json = await fetchJson(this.url);
      const names = { XXBTZUSD: ["Bitcoin", "BTC"], XETHZUSD: ["Ethereum", "ETH"], SOLUSD: ["Solana", "SOL"] };
      return Object.entries(json.result || {}).map(([pair, row]) => {
        const [name, symbol] = names[pair] || [pair, pair];
        const last = num(row.c?.[0]);
        const open = num(row.o);
        const change = last != null && open ? ((last - open) / open) * 100 : null;
        return {
          title: name,
          summary: `${symbol} ${fmtUsd(last)} on Kraken (${fmtPct(change)} from the daily open).`,
          soundByte: `${name} is ${fmtUsd(last)} on Kraken (${fmtPct(change)} vs open).`,
          url: `https://trade.kraken.com/charts/KRAKEN:${symbol}-USD`,
          timestamp: new Date().toISOString(),
          tags: [symbol, "crypto"],
          kind: "metric",
          metrics: { symbol, price_usd: last, change_pct: change },
          key: pair,
        };
      });
    },
  }),
  adapter({
    id: "coinbase_spot",
    name: "Coinbase spot",
    pillar: "markets",
    priority: 1,
    kind: "metric",
    url: "https://api.coinbase.com/v2/prices/BTC-USD/spot",
    async collect() {
      const json = await fetchJson(this.url);
      const price = num(json.data?.amount);
      return [
        {
          title: "Bitcoin",
          summary: `Coinbase spot BTC-USD is ${fmtUsd(price)}.`,
          soundByte: `Coinbase prints Bitcoin at ${fmtUsd(price)}.`,
          url: "https://www.coinbase.com/price/bitcoin",
          timestamp: new Date().toISOString(),
          tags: ["BTC", "crypto"],
          kind: "metric",
          metrics: { symbol: "BTC", price_usd: price },
          key: "BTC-USD",
        },
      ];
    },
  }),
  adapter({
    id: "alternative_fng",
    name: "Fear & Greed",
    pillar: "markets",
    priority: 1,
    kind: "metric",
    url: "https://api.alternative.me/fng/?limit=2",
    async collect() {
      const json = await fetchJson(this.url);
      const row = json.data?.[0];
      if (!row) return [];
      const previous = json.data?.[1];
      return [
        {
          title: `Crypto ${row.value_classification}`,
          summary: `Fear & Greed index is ${row.value} (${row.value_classification})${previous ? `, previous close ${previous.value}` : ""}.`,
          soundByte: `Crypto Fear & Greed is ${row.value} — ${row.value_classification}.`,
          url: "https://alternative.me/crypto/fear-and-greed-index/",
          timestamp: row.timestamp,
          tags: ["sentiment", "crypto"],
          kind: "metric",
          metrics: { value: num(row.value), label: row.value_classification, alert: num(row.value) <= 25 },
          key: "alternative-fng-latest",
        },
      ];
    },
  }),
  adapter({
    id: "mempool_fees",
    name: "mempool.space fees",
    pillar: "markets",
    priority: 1,
    kind: "metric",
    url: "https://mempool.space/api/v1/fees/recommended",
    async collect() {
      const json = await fetchJson(this.url);
      return [
        {
          title: "Bitcoin fees",
          summary: `Recommended on-chain fees: fastest ${json.fastestFee} sat/vB, half-hour ${json.halfHourFee}, hour ${json.hourFee}.`,
          soundByte: `BTC fastest fee is ${json.fastestFee} sat/vB (hour ${json.hourFee}).`,
          url: "https://mempool.space/",
          timestamp: new Date().toISOString(),
          tags: ["bitcoin", "fees"],
          kind: "metric",
          metrics: { fastest_sat_vb: json.fastestFee, hour_sat_vb: json.hourFee },
          key: "fees",
        },
      ];
    },
  }),
  adapter({
    id: "mempool_blocks",
    name: "mempool.space blocks",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://mempool.space/api/v1/blocks",
    async collect() {
      const rows = await fetchJson(this.url);
      const block = rows?.[0];
      if (!block) return [];
      return [
        {
          title: `Bitcoin block ${block.height.toLocaleString("en-US")}`,
          summary: `${block.tx_count.toLocaleString("en-US")} transactions, median fee ${Number(block.extras?.medianFee || 0).toFixed(1)} sat/vB.`,
          soundByte: `Latest Bitcoin block is ${block.height.toLocaleString("en-US")} with ${block.tx_count.toLocaleString("en-US")} txs.`,
          url: `https://mempool.space/block/${block.id}`,
          timestamp: block.timestamp,
          tags: ["bitcoin"],
          kind: "metric",
          metrics: { height: block.height, tx_count: block.tx_count },
          key: block.id,
        },
      ];
    },
  }),
  adapter({
    id: "treasury_debt_to_penny",
    name: "US Treasury debt",
    pillar: "markets",
    priority: 1,
    kind: "metric",
    url: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page[size]=1",
    async collect() {
      const json = await fetchJson(this.url);
      const row = json.data?.[0];
      if (!row) return [];
      const debt = num(row.tot_pub_debt_out_amt);
      return [
        {
          title: "US public debt outstanding",
          summary: `Debt to the penny on ${row.record_date}: ${fmtUsd(debt)}. Held by the public ${fmtUsd(row.debt_held_public_amt)}.`,
          soundByte: `US debt outstanding is ${fmtUsd(debt)} as of ${row.record_date}.`,
          url: "https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/debt-to-the-penny",
          timestamp: row.record_date,
          tags: ["treasury", "macro"],
          kind: "metric",
          metrics: { debt_usd: debt },
          key: row.record_date,
        },
      ];
    },
  }),
  adapter({
    id: "treasury_avg_rates",
    name: "US Treasury rates",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page[size]=8",
    async collect() {
      const json = await fetchJson(this.url);
      const rows = json.data || [];
      const latest = rows[0]?.record_date;
      return rows
        .filter((row) => row.record_date === latest)
        .slice(0, 5)
        .map((row) => ({
          title: row.security_desc,
          summary: `Average interest rate ${row.avg_interest_rate_amt}% on ${row.record_date} (${row.security_type_desc}).`,
          soundByte: `${row.security_desc} average rate is ${row.avg_interest_rate_amt}% (${row.record_date}).`,
          url: "https://fiscaldata.treasury.gov/datasets/average-interest-rates-treasury-securities/average-interest-rates-on-u-s-treasury-securities",
          timestamp: row.record_date,
          tags: ["treasury", "rates"],
          kind: "metric",
          metrics: { rate: num(row.avg_interest_rate_amt) },
          key: `${row.record_date}-${row.security_desc}`,
        }));
    },
  }),
  adapter({
    id: "eurostat_hicp",
    name: "Eurostat HICP",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_manr?geo=EU&coicop=CP00&lastTimePeriod=4&format=JSON",
    async collect() {
      const json = await fetchJson(this.url);
      const latest = latestJsonStat(json);
      if (!latest || latest.value == null) return [];
      return [
        {
          title: "Euro area inflation",
          summary: `HICP all-items annual rate for the EU is ${Number(latest.value).toFixed(1)}% in ${latest.period}.`,
          soundByte: `EU HICP inflation is ${Number(latest.value).toFixed(1)}% (${latest.period}).`,
          url: "https://ec.europa.eu/eurostat/databrowser/view/prc_hicp_manr/default/table",
          timestamp: json.updated || `${latest.period}-01`,
          tags: ["inflation", "eurostat", "EU"],
          kind: "metric",
          metrics: { value: latest.value, period: latest.period, change_pct: latest.value },
          key: latest.period,
        },
      ];
    },
  }),
  adapter({
    id: "ecb_data_api",
    name: "ECB EUR/USD",
    pillar: "markets",
    priority: 2,
    kind: "metric",
    url: "https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?lastNObservations=5&format=csvdata",
    async collect() {
      const text = await fetchText(this.url);
      const lines = text.trim().split(/\r?\n/).filter(Boolean);
      const header = lines[0].split(",");
      const timeIdx = header.indexOf("TIME_PERIOD");
      const valueIdx = header.indexOf("OBS_VALUE");
      const last = lines.at(-1).split(",");
      const period = last[timeIdx];
      const value = num(last[valueIdx]);
      return [
        {
          title: "ECB EUR/USD",
          summary: `ECB reference rate on ${period}: 1 EUR = ${value} USD.`,
          soundByte: `ECB set EUR/USD at ${value} on ${period}.`,
          url: "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/eurofxref-graph-usd.en.html",
          timestamp: period,
          tags: ["fx", "EUR", "USD"],
          kind: "metric",
          metrics: { pair: "EUR/USD", rate: value },
          key: period,
        },
      ];
    },
  }),

  adapter({
    id: "hn_algolia_front",
    name: "Hacker News",
    pillar: "tech",
    priority: 1,
    kind: "article",
    url: "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=20",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.hits || []).map((hit) => ({
        title: hit.title,
        summary: clip(stripHtml(hit.story_text || `${hit.points || 0} points · ${hit.num_comments || 0} comments · ${hit.author}`), 280),
        soundByte: `${hit.title} · ${hit.points || 0} points on Hacker News.`,
        url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        timestamp: hit.created_at,
        tags: ["hacker-news"],
        metrics: { points: hit.points || 0, comments: hit.num_comments || 0 },
        key: hit.objectID,
      }));
    },
  }),
  adapter({
    id: "hn_algolia_show",
    name: "Show HN",
    pillar: "tech",
    priority: 2,
    kind: "article",
    url: "https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&hitsPerPage=12",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.hits || []).map((hit) => ({
        title: hit.title,
        summary: `${hit.points || 0} points · ${hit.num_comments || 0} comments · ${hit.author}`,
        soundByte: `Show HN: ${hit.title} (${hit.points || 0} points).`,
        url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        timestamp: hit.created_at,
        tags: ["show-hn"],
        metrics: { points: hit.points || 0, comments: hit.num_comments || 0 },
        key: hit.objectID,
      }));
    },
  }),
  adapter({
    id: "github_search_new",
    name: "GitHub new repos",
    pillar: "tech",
    priority: 1,
    kind: "release",
    url: "https://api.github.com/search/repositories",
    async collect() {
      const since = daysAgoIso(30);
      const url = `https://api.github.com/search/repositories?q=created:%3E${since}&sort=stars&order=desc&per_page=15`;
      const json = await fetchJson(url, {
        headers: { Accept: "application/vnd.github+json" },
      });
      return (json.items || []).map((repo) => ({
        title: repo.full_name,
        summary: clip(repo.description || `${repo.stargazers_count} stars · ${repo.language || "code"}`, 280),
        soundByte: `${repo.full_name} picked up ${repo.stargazers_count} stars since ${since}.`,
        url: repo.html_url,
        timestamp: repo.created_at,
        tags: [repo.language, "github"].filter(Boolean),
        kind: "release",
        metrics: { stars: repo.stargazers_count, forks: repo.forks_count },
        key: repo.full_name,
      }));
    },
  }),
  adapter({
    id: "github_events",
    name: "GitHub public events",
    pillar: "tech",
    priority: 2,
    kind: "event",
    url: "https://api.github.com/events?per_page=30",
    async collect() {
      const rows = await fetchJson(this.url, { headers: { Accept: "application/vnd.github+json" } });
      return rows
        .filter((event) => event.repo?.name && event.type)
        .slice(0, 12)
        .map((event) => {
          const label = event.type.replace("Event", "");
          return {
            title: `${event.actor?.login || "someone"} · ${label} · ${event.repo.name}`,
            summary: `Public GitHub ${label.toLowerCase()} on ${event.repo.name}.`,
            soundByte: `${event.actor?.login || "A developer"} ${label.toLowerCase()} activity on ${event.repo.name}.`,
            url: `https://github.com/${event.repo.name}`,
            timestamp: event.created_at,
            tags: [label.toLowerCase(), "github"],
            kind: "event",
            key: event.id,
          };
        });
    },
  }),
  adapter({
    id: "hf_models_trending",
    name: "Hugging Face models",
    pillar: "tech",
    priority: 1,
    kind: "trend",
    url: "https://huggingface.co/api/models?sort=trendingScore&limit=20",
    async collect() {
      const rows = await fetchJson(this.url);
      return rows.slice(0, 12).map((model) => ({
        title: model.id || model.modelId,
        summary: `${model.pipeline_tag || "model"} · ${model.likes || 0} likes · trending score ${Math.round(model.trendingScore || 0)}.`,
        soundByte: `${model.id} is trending on Hugging Face (${model.likes || 0} likes).`,
        url: `https://huggingface.co/${model.id || model.modelId}`,
        timestamp: model.createdAt,
        tags: [model.pipeline_tag, "huggingface"].filter(Boolean),
        kind: "trend",
        metrics: { likes: model.likes || 0, downloads: model.downloads || 0, trending: model.trendingScore || 0 },
        key: model.id,
      }));
    },
  }),
  adapter({
    id: "hf_daily_papers",
    name: "Hugging Face papers",
    pillar: "tech",
    priority: 1,
    kind: "article",
    url: "https://huggingface.co/api/daily_papers",
    async collect() {
      const rows = await fetchJson(this.url);
      return rows.slice(0, 10).map((row) => ({
        title: row.title || row.paper?.title,
        summary: clip(row.summary || row.paper?.summary || "", 280),
        soundByte: clip(row.summary || row.title || row.paper?.title, 180),
        url: `https://huggingface.co/papers/${row.paper?.id}`,
        timestamp: row.publishedAt || row.paper?.publishedAt,
        tags: ["paper", "ai"],
        metrics: { upvotes: row.paper?.upvotes || 0 },
        key: row.paper?.id,
      }));
    },
  }),
  adapter({
    id: "devto",
    name: "DEV",
    pillar: "tech",
    priority: 1,
    kind: "article",
    url: "https://dev.to/api/articles?per_page=20",
    async collect() {
      const rows = await fetchJson(this.url);
      return rows.slice(0, 12).map((article) => ({
        title: article.title,
        summary: clip(article.description || "", 280),
        soundByte: clip(article.description || article.title, 180),
        url: article.url,
        timestamp: article.published_timestamp,
        tags: article.tag_list || [],
        metrics: { reactions: article.public_reactions_count || 0, comments: article.comments_count || 0 },
        key: article.id,
      }));
    },
  }),
  adapter({
    id: "lobsters",
    name: "Lobsters",
    pillar: "tech",
    priority: 1,
    delivery: "snapshot_json",
    kind: "article",
    url: "https://lobste.rs/hottest.json",
    async collect() {
      const rows = await fetchJson(this.url);
      return rows.slice(0, 15).map((story) => ({
        title: story.title,
        summary: clip(story.description_plain || `${story.score} points · ${story.comment_count} comments`, 280),
        soundByte: `${story.title} · ${story.score} points on Lobsters.`,
        url: story.url || story.short_id_url,
        timestamp: story.created_at,
        tags: story.tags || [],
        metrics: { points: story.score || 0, comments: story.comment_count || 0 },
        key: story.short_id,
      }));
    },
  }),
  rss({
    id: "pypi_updates_rss",
    name: "PyPI updates",
    pillar: "tech",
    priority: 2,
    url: "https://pypi.org/rss/updates.xml",
    tags: ["python", "pypi"],
    kind: "release",
    limit: 10,
  }),
  adapter({
    id: "npm_search",
    name: "npm · AI packages",
    pillar: "tech",
    priority: 2,
    kind: "release",
    url: "https://registry.npmjs.org/-/v1/search?text=ai&size=15",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.objects || []).slice(0, 10).map((object) => {
        const pkg = object.package || {};
        return {
          title: pkg.name,
          summary: clip(pkg.description || "", 280),
          soundByte: `${pkg.name} · ${((object.downloads?.weekly || 0) / 1e6).toFixed(1)}M weekly downloads.`,
          url: pkg.links?.npm || `https://www.npmjs.com/package/${pkg.name}`,
          timestamp: object.updated,
          tags: ["npm", "ai"],
          kind: "release",
          metrics: { weekly_downloads: object.downloads?.weekly || 0 },
          key: pkg.name,
        };
      });
    },
  }),
  adapter({
    id: "crates_new",
    name: "crates.io",
    pillar: "tech",
    priority: 2,
    kind: "release",
    url: "https://crates.io/api/v1/crates?sort=new&per_page=15",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.crates || []).slice(0, 10).map((crate) => ({
        title: crate.name,
        summary: clip(crate.description || `v${crate.newest_version}`, 280),
        soundByte: `New crate ${crate.name} ${crate.newest_version}: ${clip(crate.description || "Rust package", 120)}`,
        url: `https://crates.io/crates/${crate.id}`,
        timestamp: crate.created_at,
        tags: ["rust", "crates"],
        kind: "release",
        metrics: { downloads: crate.downloads || 0 },
        key: crate.id,
      }));
    },
  }),
  adapter({
    id: "stackoverflow_active",
    name: "Stack Overflow",
    pillar: "tech",
    priority: 2,
    kind: "article",
    url: "https://api.stackexchange.com/2.3/questions?order=desc&sort=activity&site=stackoverflow&pagesize=15",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.items || []).map((item) => ({
        title: stripHtml(item.title),
        summary: `${item.score} score · ${item.answer_count} answers · ${(item.tags || []).slice(0, 3).join(", ")}`,
        soundByte: `${stripHtml(item.title)} is active on Stack Overflow.`,
        url: item.link,
        timestamp: item.last_activity_date,
        tags: item.tags || [],
        metrics: { score: item.score || 0, answers: item.answer_count || 0 },
        key: item.question_id,
      }));
    },
  }),
  adapter({
    id: "openalex_recent",
    name: "OpenAlex",
    pillar: "tech",
    priority: 2,
    kind: "article",
    url: "https://api.openalex.org/works?sort=publication_date:desc&per-page=12&mailto=mushroom@newsmash.github.io",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.results || []).map((work) => ({
        title: work.display_name,
        summary: `${work.type || "work"} · ${work.publication_date || ""} · cited ${work.cited_by_count || 0}.`,
        soundByte: clip(work.display_name, 180),
        url: work.doi || work.id,
        timestamp:
          work.publication_date && Date.parse(work.publication_date) <= Date.now() + 5 * 60_000
            ? work.publication_date
            : work.created_date || work.updated_date || new Date().toISOString(),
        tags: [work.primary_topic?.display_name, "openalex"].filter(Boolean),
        kind: "article",
        metrics: { cited_by: work.cited_by_count || 0 },
        key: work.id,
      }));
    },
  }),
  adapter({
    id: "crossref_recent",
    name: "Crossref",
    pillar: "tech",
    priority: 2,
    kind: "article",
    url: "https://api.crossref.org/works?rows=12&sort=created&order=desc&mailto=mushroom@newsmash.github.io",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.message?.items || []).map((work) => ({
        title: stripHtml((work.title || [])[0] || "Untitled work"),
        summary: clip(stripHtml(work.abstract || `${work.publisher || "Publisher"} · ${(work["container-title"] || [])[0] || ""}`), 280),
        soundByte: clip(stripHtml((work.title || [])[0] || work.publisher || "New Crossref work"), 180),
        url: work.URL,
        timestamp: work.created?.["date-time"] || work.issued?.["date-time"],
        tags: ["crossref", work.type].filter(Boolean),
        kind: "article",
        key: work.DOI || work.URL,
      }));
    },
  }),
  adapter({
    id: "doaj_articles",
    name: "DOAJ",
    pillar: "tech",
    priority: 3,
    kind: "article",
    url: "https://doaj.org/api/search/articles/ai?pageSize=10",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.results || []).map((row) => {
        const bib = row.bibjson || {};
        const doi = (bib.identifier || []).find((item) => item.type === "doi");
        const link = (bib.link || [])[0];
        return {
          title: bib.title,
          summary: clip(stripHtml(bib.abstract || `${bib.journal?.title || "DOAJ"} · ${bib.year || ""}`), 280),
          soundByte: clip(bib.title, 180),
          url: link?.url || (doi ? `https://doi.org/${doi.id}` : "https://doaj.org"),
          timestamp: row.last_updated,
          tags: ["open-access", "ai"],
          kind: "article",
          key: doi?.id || bib.title,
        };
      });
    },
  }),

  rss({
    id: "nyt_home_rss",
    name: "NYT front",
    pillar: "trending",
    priority: 1,
    url: "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml",
    tags: ["news"],
  }),
  rss({
    id: "wired_rss",
    name: "WIRED",
    pillar: "trending",
    priority: 1,
    url: "https://www.wired.com/feed/rss",
    tags: ["news"],
  }),
  rss({
    id: "dw_rss",
    name: "Deutsche Welle",
    pillar: "trending",
    priority: 2,
    url: "https://rss.dw.com/rdf/rss-en-all",
    tags: ["world-news"],
  }),
  adapter({
    id: "wiki_top_pageviews",
    name: "Wikipedia top",
    pillar: "trending",
    priority: 1,
    kind: "trend",
    url: "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/",
    async collect() {
      const { json, parts } = await wikiDated(
        (part) =>
          `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${part.y}/${part.m}/${part.d}`,
      );
      const articles = json.items?.[0]?.articles || [];
      const skip = /^(Main_Page|Special:|Spezial:|Wikipedia:|Portal:|File:|Category:|Help:|-)$/;
      return articles
        .filter((article) => article.article && !skip.test(article.article))
        .slice(0, 12)
        .map((article) => ({
          title: article.article.replace(/_/g, " "),
          summary: `${article.views.toLocaleString("en-US")} pageviews on ${parts.y}-${parts.m}-${parts.d}.`,
          soundByte: `${article.article.replace(/_/g, " ")} drew ${article.views.toLocaleString("en-US")} Wikipedia views.`,
          url: `https://en.wikipedia.org/wiki/${article.article}`,
          timestamp: `${parts.y}-${parts.m}-${parts.d}T00:00:00Z`,
          tags: ["wikipedia"],
          kind: "trend",
          metrics: { views: article.views, rank: article.rank },
          key: `${parts.y}${parts.m}${parts.d}-${article.article}`,
        }));
    },
  }),
  adapter({
    id: "wiki_featured",
    name: "Wikipedia featured",
    pillar: "trending",
    priority: 2,
    kind: "article",
    url: "https://en.wikipedia.org/api/rest_v1/feed/featured/",
    async collect() {
      const { json, parts } = await wikiDated(
        (part) => `https://en.wikipedia.org/api/rest_v1/feed/featured/${part.y}/${part.m}/${part.d}`,
      );
      const items = [];
      if (json.tfa?.titles?.normalized) {
        items.push({
          title: json.tfa.titles.normalized,
          summary: clip(stripHtml(json.tfa.extract || ""), 280),
          soundByte: `Wikipedia featured: ${json.tfa.titles.normalized}.`,
          url: json.tfa.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(json.tfa.titles.normalized.replace(/ /g, "_"))}`,
          timestamp: `${parts.y}-${parts.m}-${parts.d}T00:00:00Z`,
          tags: ["wikipedia", "featured"],
          key: `tfa-${json.tfa.titles.normalized}`,
        });
      }
      for (const article of (json.mostread?.articles || []).slice(0, 6)) {
        if (/^(Main Page|Special:)/.test(article.title || "")) continue;
        items.push({
          title: article.title,
          summary: clip(stripHtml(article.extract || `${article.views?.toLocaleString?.("en-US") || ""} views`), 280),
          soundByte: `${article.title} is on Wikipedia's most-read list.`,
          url: article.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent((article.title || "").replace(/ /g, "_"))}`,
          timestamp: `${parts.y}-${parts.m}-${parts.d}T00:00:00Z`,
          tags: ["wikipedia"],
          metrics: { views: article.views || null },
          key: `most-${article.title}`,
        });
      }
      return items;
    },
  }),
  adapter({
    id: "bsky_trends",
    name: "Bluesky trends",
    pillar: "trending",
    priority: 1,
    kind: "trend",
    url: "https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrends?limit=20",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.trends || []).slice(0, 20).map((trend) => {
        const link = trend.link || "";
        const url = link.startsWith("http") ? link : `https://bsky.app${link.startsWith("/") ? link : `/search?q=${encodeURIComponent(trend.displayName)}`}`;
        const actors = (trend.actors || []).slice(0, 3).map((actor) => actor.displayName || actor.handle).filter(Boolean);
        return {
          title: trend.displayName,
          summary: clip(
            `${trend.description || ""} ${(trend.postCount || 0).toLocaleString("en-US")} posts · ${trend.status || "active"}${trend.category ? ` · ${trend.category}` : ""}${actors.length ? ` · ${actors.join(", ")}` : ""}`,
            280,
          ),
          soundByte: `Bluesky trend “${trend.displayName}” · ${(trend.postCount || 0).toLocaleString("en-US")} posts.`,
          url,
          timestamp: trend.startedAt,
          tags: [trend.category, trend.status, "bluesky"].filter(Boolean),
          kind: "trend",
          metrics: { posts: trend.postCount || 0, status: trend.status || "" },
          key: trend.topic || trend.displayName,
        };
      });
    },
  }),
  adapter({
    id: "bsky_whats_hot",
    name: "Bluesky What's Hot",
    pillar: "trending",
    priority: 1,
    kind: "article",
    url: "https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?feed=at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.generator/whats-hot&limit=15",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.feed || []).slice(0, 10).map((item) => {
        const post = item.post || {};
        const text = post.record?.text || "";
        const handle = post.author?.handle || "user";
        const rkey = (post.uri || "").split("/").pop();
        return {
          title: clip(text || `@${handle}`, 140),
          summary: `@${handle}: ${clip(text, 240)}`,
          soundByte: clip(`@${handle}: ${text}`, 180),
          url: `https://bsky.app/profile/${handle}/post/${rkey}`,
          timestamp: post.record?.createdAt || post.indexedAt,
          tags: ["bluesky"],
          metrics: { likes: post.likeCount || 0, reposts: post.repostCount || 0 },
          key: post.uri || rkey,
        };
      });
    },
  }),
  adapter({
    id: "gdelt_lastupdate",
    name: "GDELT last update",
    pillar: "trending",
    priority: 1,
    kind: "event",
    url: "https://data.gdeltproject.org/gdeltv2/lastupdate.txt",
    async collect() {
      const text = await fetchText(this.url);
      const urls = text.match(/https?:\/\/\S+/g) || [];
      const labels = ["events", "mentions", "gkg"];
      return urls.slice(0, 3).map((url, index) => ({
        title: `GDELT 15-minute ${labels[index] || "file"}`,
        summary: `Newest GDELT file: ${url.split("/").pop()}.`,
        soundByte: `GDELT published a new ${labels[index] || "export"} window at ${gdeltStamp(url).replace("T", " ").replace("Z", " UTC")}.`,
        url,
        timestamp: gdeltStamp(url),
        tags: ["gdelt", labels[index]].filter(Boolean),
        kind: "event",
        key: url,
      }));
    },
  }),
  adapter({
    id: "mastodon_trending_tags",
    name: "Mastodon tags",
    pillar: "trending",
    priority: 2,
    kind: "trend",
    url: "https://mastodon.social/api/v1/trends/tags",
    async collect() {
      const rows = await fetchJson(this.url);
      return rows.slice(0, 12).map((tag) => {
        const history = tag.history || [];
        const uses = num(history[0]?.uses) || 0;
        const previous = num(history[1]?.uses);
        const change = previous ? ((uses - previous) / previous) * 100 : null;
        return {
          title: `#${tag.name}`,
          summary: `${uses.toLocaleString("en-US")} uses in the latest Mastodon day${change == null ? "" : `, ${change >= 0 ? "+" : ""}${Math.round(change)}% versus the day before`}.`,
          soundByte: `#${tag.name} is trending on Mastodon (${uses.toLocaleString("en-US")} uses).`,
          url: tag.url,
          timestamp: new Date().toISOString(),
          tags: [tag.name, "mastodon"],
          kind: "trend",
          metrics: { uses, change_pct: change },
          key: tag.name,
        };
      });
    },
  }),
  adapter({
    id: "lemmy_world",
    name: "Lemmy World",
    pillar: "trending",
    priority: 2,
    kind: "article",
    url: "https://lemmy.world/api/v3/post/list?sort=TopDay&limit=12&type_=All",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.posts || []).slice(0, 10).map((row) => {
        const post = row.post || {};
        return {
          title: post.name,
          summary: clip(stripHtml(post.body || post.url || ""), 240) || post.name,
          soundByte: clip(post.name, 180),
          url: post.ap_id || post.url,
          timestamp: post.published,
          tags: ["lemmy"],
          key: post.ap_id || post.id,
        };
      });
    },
  }),
  adapter({
    id: "openlibrary_trending",
    name: "Open Library",
    pillar: "trending",
    priority: 3,
    kind: "trend",
    url: "https://openlibrary.org/trending/daily.json?limit=10",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.works || []).slice(0, 8).map((work) => ({
        title: work.title,
        summary: `${(work.author_name || []).slice(0, 2).join(", ") || "Open Library"} · trending today.`,
        soundByte: `${work.title} is trending on Open Library.`,
        url: `https://openlibrary.org${work.key}`,
        timestamp: new Date().toISOString(),
        tags: ["books"],
        kind: "trend",
        key: work.key,
      }));
    },
  }),

  adapter({
    id: "usgs_all_day",
    name: "USGS earthquakes",
    pillar: "world",
    priority: 1,
    kind: "event",
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson",
    async collect() {
      const json = await fetchJson(this.url);
      const features = json.features || [];
      const strong = features.filter((feature) => (feature.properties?.mag || 0) >= 2.5);
      const picked = [...strong].sort((a, b) => (b.properties.mag || 0) - (a.properties.mag || 0)).slice(0, 30);
      return picked.map((feature) => {
        const props = feature.properties || {};
        const [lon, lat, depth] = feature.geometry?.coordinates || [];
        return {
          title: props.title,
          summary: `${props.place || "Earthquake"} · depth ${depth != null ? `${Number(depth).toFixed(1)} km` : "—"}${props.tsunami ? " · tsunami flag" : ""}.`,
          soundByte: props.title,
          url: props.url,
          timestamp: props.time,
          tags: ["earthquake", props.mag >= 5 ? "significant" : "seismic"].filter(Boolean),
          kind: "event",
          geo: lat != null ? { lat, lon, country: null } : null,
          metrics: {
            magnitude: props.mag,
            depth_km: depth ?? null,
            felt: props.felt ?? null,
            alert: props.mag >= 4.5,
          },
          key: feature.id || props.code,
        };
      });
    },
  }),
  adapter({
    id: "nws_alerts",
    name: "NWS alerts",
    pillar: "world",
    priority: 1,
    kind: "event",
    url: "https://api.weather.gov/alerts/active?status=actual",
    async collect() {
      const json = await fetchJson(this.url, {
        headers: { Accept: "application/geo+json" },
        timeout: 25000,
      });
      const rank = { Extreme: 1, Severe: 0.9, Moderate: 0.55, Minor: 0.3, Unknown: 0.15 };
      return (json.features || [])
        .filter((feature) => {
          const props = feature.properties || {};
          return props.event !== "Test Message" && (props.severity === "Severe" || props.severity === "Extreme");
        })
        .sort((a, b) => Date.parse(b.properties.sent) - Date.parse(a.properties.sent))
        .slice(0, 16)
        .map((feature) => {
          const props = feature.properties || {};
          return {
            title: `${props.event} · ${clip(props.areaDesc || "", 80)}`,
            summary: clip(props.headline || props.description || props.event, 280),
            soundByte: clip(props.headline || `${props.severity} ${props.event} for ${props.areaDesc}`, 180),
            url: props.web || props.uri || props["@id"] || "https://www.weather.gov/",
            timestamp: props.sent,
            tags: [props.event, props.severity].filter(Boolean),
            kind: "event",
            metrics: { severity: props.severity, severity_rank: rank[props.severity] || 0.4, alert: true },
            key: props.id,
          };
        });
    },
  }),
  adapter({
    id: "open_meteo",
    name: "Open-Meteo Phoenix",
    pillar: "world",
    priority: 2,
    kind: "metric",
    url: "https://api.open-meteo.com/v1/forecast?latitude=33.45&longitude=-112.07&hourly=temperature_2m,precipitation,wind_speed_10m&forecast_days=3",
    async collect() {
      const json = await fetchJson(this.url);
      const times = json.hourly?.time || [];
      const temps = json.hourly?.temperature_2m || [];
      const wind = json.hourly?.wind_speed_10m || [];
      const rain = json.hourly?.precipitation || [];
      const now = Date.now();
      let best = 0;
      let bestDelta = Infinity;
      times.forEach((stamp, index) => {
        const delta = Math.abs(Date.parse(stamp) - now);
        if (delta < bestDelta) {
          bestDelta = delta;
          best = index;
        }
      });
      const temp = temps[best];
      return [
        {
          title: `Phoenix ${temp}°C`,
          summary: `Open-Meteo Phoenix: ${temp}°C, wind ${wind[best]} km/h, precip ${rain[best]} mm this hour. Next days peak ${Math.max(...(temps.slice(-48)))}°C.`,
          soundByte: `Phoenix is ${temp}°C with wind ${wind[best]} km/h (Open-Meteo).`,
          url: "https://open-meteo.com/",
          timestamp: times[best],
          tags: ["weather", "Phoenix"],
          kind: "metric",
          geo: { lat: json.latitude, lon: json.longitude, country: "US" },
          metrics: { temperature_c: temp, wind_kmh: wind[best], precipitation_mm: rain[best] },
          key: "open-meteo-phoenix",
        },
      ];
    },
  }),
  adapter({
    id: "open_meteo_aq",
    name: "Open-Meteo air quality",
    pillar: "world",
    priority: 2,
    kind: "metric",
    url: "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=33.45&longitude=-112.07&hourly=pm2_5,us_aqi",
    async collect() {
      const json = await fetchJson(this.url);
      const times = json.hourly?.time || [];
      const aqi = json.hourly?.us_aqi || [];
      const pm = json.hourly?.pm2_5 || [];
      let index = aqi.length - 1;
      while (index > 0 && (aqi[index] == null)) index -= 1;
      return [
        {
          title: `Phoenix air US AQI ${aqi[index]}`,
          summary: `US AQI ${aqi[index]} with PM2.5 ${pm[index]} µg/m³.`,
          soundByte: `Phoenix air quality is US AQI ${aqi[index]} (PM2.5 ${pm[index]}).`,
          url: "https://open-meteo.com/en/docs/air-quality-api",
          timestamp: times[index],
          tags: ["air-quality", "Phoenix"],
          kind: "metric",
          metrics: { us_aqi: aqi[index], pm2_5: pm[index] },
          key: "open-meteo-aq-phoenix",
        },
      ];
    },
  }),
  adapter({
    id: "nasa_eonet",
    name: "NASA EONET",
    pillar: "world",
    priority: 2,
    kind: "event",
    url: "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=20",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.events || []).slice(0, 12).map((event) => {
        const latest = event.geometry?.at?.(-1) || event.geometry?.[0] || {};
        const category = event.categories?.[0]?.title || "event";
        return {
          title: event.title,
          summary: `${category}${latest.magnitudeValue != null ? ` · ${latest.magnitudeValue} ${latest.magnitudeUnit || ""}` : ""}.`,
          soundByte: `${event.title} (${category}) is an open NASA EONET event.`,
          url: event.sources?.[0]?.url || event.link,
          timestamp: latest.date,
          tags: [category, "nasa"],
          kind: "event",
          geo: latest.coordinates ? { lon: latest.coordinates[0], lat: latest.coordinates[1], country: null } : null,
          metrics: { magnitude: latest.magnitudeValue ?? null },
          key: event.id,
        };
      });
    },
  }),
  adapter({
    id: "nasa_neo",
    name: "NASA NEO",
    pillar: "world",
    priority: 3,
    kind: "event",
    url: "https://api.nasa.gov/neo/rest/v1/feed?api_key=DEMO_KEY",
    async collect() {
      const json = await fetchJson(this.url);
      const neos = Object.values(json.near_earth_objects || {}).flat();
      return neos
        .map((neo) => {
          const approach = neo.close_approach_data?.[0] || {};
          const km = num(approach.miss_distance?.kilometers);
          return { neo, approach, km };
        })
        .filter((item) => item.km != null)
        .sort((a, b) => a.km - b.km)
        .slice(0, 5)
        .map(({ neo, approach, km }) => ({
          title: `Asteroid ${String(neo.name || "object").replace(/[()]/g, "").trim()}`,
          summary: `Close approach ${approach.close_approach_date} · miss ${Math.round(km).toLocaleString("en-US")} km${neo.is_potentially_hazardous_asteroid ? " · potentially hazardous" : ""}.`,
          soundByte: `${neo.name.trim()} passes within ${Math.round(km).toLocaleString("en-US")} km on ${approach.close_approach_date}.`,
          url: neo.nasa_jpl_url || "https://api.nasa.gov/",
          timestamp: approach.close_approach_date,
          tags: ["asteroid", neo.is_potentially_hazardous_asteroid ? "hazardous" : "neo"],
          kind: "event",
          metrics: { miss_km: km, hazardous: neo.is_potentially_hazardous_asteroid, alert: neo.is_potentially_hazardous_asteroid },
          key: neo.id,
        }));
    },
  }),
  adapter({
    id: "iss_wheretheiss",
    name: "ISS position",
    pillar: "world",
    priority: 1,
    kind: "metric",
    url: "https://api.wheretheiss.at/v1/satellites/25544",
    async collect() {
      const json = await fetchJson(this.url);
      const lat = Number(json.latitude);
      const lon = Number(json.longitude);
      return [
        {
          title: `ISS ${lat.toFixed(1)}°, ${lon.toFixed(1)}°`,
          summary: `Altitude ${Math.round(json.altitude)} km · ${Math.round(json.velocity)} km/h · ${json.visibility}.`,
          soundByte: `The ISS is at ${lat.toFixed(2)}°, ${lon.toFixed(2)}°, ${Math.round(json.altitude)} km up.`,
          url: "https://wheretheiss.at/",
          timestamp: json.timestamp,
          tags: ["iss", "space"],
          kind: "metric",
          geo: { lat, lon, country: null },
          metrics: { altitude_km: json.altitude, velocity_kmh: json.velocity },
          key: String(json.timestamp),
        },
      ];
    },
  }),
  adapter({
    id: "sfn_articles",
    name: "Spaceflight News",
    pillar: "world",
    priority: 2,
    kind: "article",
    url: "https://api.spaceflightnewsapi.net/v4/articles/?limit=12",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.results || []).map((article) => ({
        title: article.title,
        summary: clip(article.summary || "", 280),
        soundByte: clip(article.summary || article.title, 180),
        url: article.url,
        timestamp: article.published_at,
        tags: [article.news_site, "space"].filter(Boolean),
        key: article.id,
      }));
    },
  }),
  adapter({
    id: "ll2_upcoming",
    name: "Upcoming launches",
    pillar: "world",
    priority: 2,
    kind: "event",
    url: "https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=8",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.results || []).map((launch) => ({
        title: launch.name,
        summary: `${launch.launch_service_provider?.name || "Provider"} · ${launch.status?.name || "scheduled"} · NET ${launch.net}.`,
        soundByte: `${launch.name} · ${launch.status?.name || "scheduled"} · NET ${String(launch.net).replace("T", " ").replace("Z", " UTC")}.`,
        url: launch.url,
        timestamp: launch.net,
        tags: [launch.launch_service_provider?.name, "launch"].filter(Boolean),
        kind: "event",
        key: launch.id,
      }));
    },
  }),
  adapter({
    id: "swpc_alerts",
    name: "SWPC alerts",
    pillar: "world",
    priority: 2,
    kind: "event",
    url: "https://services.swpc.noaa.gov/products/alerts.json",
    async collect() {
      const rows = await fetchJson(this.url);
      return rows.slice(0, 4).map((row) => {
        const message = String(row.message || "").replace(/\r/g, "");
        const watch = message.split("\n").map((line) => line.trim()).find((line) => /WATCH:|WARNING:|ALERT:|SUMMARY:/i.test(line));
        return {
          title: clip(watch || `Space weather ${row.product_id}`, 160),
          summary: clip(message.replace(/\n+/g, " "), 280),
          soundByte: clip(watch || message.replace(/\n+/g, " "), 180),
          url: "https://www.swpc.noaa.gov/products/alerts-watches-and-warnings",
          timestamp: row.issue_datetime ? `${String(row.issue_datetime).replace(" ", "T")}Z` : new Date().toISOString(),
          tags: ["space-weather"],
          kind: "event",
          metrics: { alert: /WATCH:|WARNING:/i.test(message) },
          key: `${row.product_id}-${row.issue_datetime}`,
        };
      });
    },
  }),
  adapter({
    id: "swpc_scales",
    name: "NOAA space scales",
    pillar: "world",
    priority: 2,
    kind: "metric",
    url: "https://services.swpc.noaa.gov/products/noaa-scales.json",
    async collect() {
      const json = await fetchJson(this.url);
      const now = json["0"] || {};
      const radio = now.R?.Scale ?? "0";
      const solar = now.S?.Scale ?? "0";
      const geo = now.G?.Scale ?? "0";
      return [
        {
          title: `Space weather R${radio} S${solar} G${geo}`,
          summary: `NOAA scales now: radio ${now.R?.Text || radio}, solar radiation ${now.S?.Text || solar}, geomagnetic ${now.G?.Text || geo}.`,
          soundByte: `NOAA space-weather scales are R${radio}, S${solar}, G${geo}.`,
          url: "https://www.swpc.noaa.gov/noaa-scales-explanation",
          timestamp: `${now.DateStamp || daysAgoIso(0)}T${now.TimeStamp || "00:00:00"}Z`,
          tags: ["space-weather"],
          kind: "metric",
          metrics: { radio: num(radio), solar: num(solar), geomagnetic: num(geo), alert: num(geo) >= 1 || num(radio) >= 1 },
          key: "swpc-scales-current",
        },
      ];
    },
  }),
  adapter({
    id: "celestrak_stations",
    name: "CelesTrak stations",
    pillar: "world",
    priority: 2,
    kind: "metric",
    url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json",
    async collect() {
      const rows = await fetchJson(this.url);
      const names = rows.map((row) => row.OBJECT_NAME).filter(Boolean);
      const iss = rows.find((row) => row.NORAD_CAT_ID === 25544) || rows[0];
      return [
        {
          title: `${rows.length} tracked space stations`,
          summary: names.slice(0, 8).join(", "),
          soundByte: `CelesTrak is tracking ${rows.length} station objects, including ${iss?.OBJECT_NAME || "ISS"}.`,
          url: this.url,
          timestamp: iss?.EPOCH,
          tags: ["celestrak", "space"],
          kind: "metric",
          metrics: { count: rows.length },
          key: iss?.EPOCH || "stations",
        },
      ];
    },
  }),
  adapter({
    id: "celestrak_starlink",
    name: "CelesTrak Starlink",
    pillar: "world",
    priority: 4,
    ttlMinutes: 120,
    kind: "metric",
    url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
    async collect() {
      const rows = await fetchJson(this.url, { timeout: 40000 });
      const epochs = rows.map((row) => row.EPOCH).filter(Boolean).sort();
      return [
        {
          title: `Starlink catalog · ${rows.length.toLocaleString("en-US")} objects`,
          summary: `CelesTrak GP group size ${rows.length.toLocaleString("en-US")}. Latest epoch ${epochs.at(-1) || "—"}.`,
          soundByte: `CelesTrak lists ${rows.length.toLocaleString("en-US")} Starlink objects.`,
          url: "https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=json",
          timestamp: epochs.at(-1),
          tags: ["starlink", "celestrak"],
          kind: "metric",
          metrics: { count: rows.length },
          key: epochs.at(-1) || "starlink",
        },
      ];
    },
  }),
  adapter({
    id: "volcano_usgs",
    name: "USGS volcanoes",
    pillar: "world",
    priority: 2,
    kind: "event",
    url: "https://volcanoes.usgs.gov/hans-public/api/volcano/getElevatedVolcanoes",
    async collect() {
      const rows = await fetchJson(this.url);
      return (Array.isArray(rows) ? rows : []).map((row) => ({
        title: `${row.volcano_name} · ${row.alert_level}`,
        summary: `${row.obs_fullname || "USGS"} color code ${row.color_code}, alert ${row.alert_level}.`,
        soundByte: `${row.volcano_name} is ${row.alert_level} (${row.color_code}).`,
        url: row.notice_url,
        timestamp: row.sent_unixtime || row.sent_utc,
        tags: [row.alert_level, "volcano"],
        kind: "event",
        metrics: {
          level: row.alert_level,
          alert: row.alert_level === "WATCH" || row.alert_level === "WARNING",
        },
        key: row.notice_identifier || row.vnum,
      }));
    },
  }),
  adapter({
    id: "gdacs_api",
    name: "GDACS",
    pillar: "world",
    priority: 2,
    kind: "event",
    url: "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH",
    async collect() {
      const json = await fetchJson(this.url, { timeout: 35000 });
      return (json.features || [])
        .map((feature) => {
          const props = feature.properties || {};
          const icon = props.icon || props.iconoverall || "";
          const level = props.alertlevel || icon.match(/\/(Red|Orange|Green)\//i)?.[1] || "";
          return { feature, props, level };
        })
        .filter((item) => /red|orange/i.test(item.level))
        .slice(0, 8)
        .map(({ feature, props, level }) => ({
          title: props.name || props.eventname || props.eventtype,
          summary: clip(stripHtml(props.description || props.htmldescription || ""), 280),
          soundByte: `${level} GDACS alert: ${props.name || props.eventname}.`,
          url: `https://www.gdacs.org/report.aspx?eventtype=${props.eventtype}&eventid=${props.eventid}`,
          timestamp: props.fromdate || props.datemodified || props.todate,
          tags: [props.eventtype, level].filter(Boolean),
          kind: "event",
          geo: feature.geometry?.coordinates
            ? { lon: feature.geometry.coordinates[0], lat: feature.geometry.coordinates[1], country: null }
            : null,
          metrics: { level, alert: true },
          key: `${props.eventtype}-${props.eventid}`,
        }));
    },
  }),
  adapter({
    id: "uk_carbon",
    name: "UK carbon intensity",
    pillar: "world",
    priority: 1,
    kind: "metric",
    url: "https://api.carbonintensity.org.uk/intensity",
    async collect() {
      const json = await fetchJson(this.url);
      const row = json.data?.[0];
      if (!row) return [];
      return [
        {
          title: `UK grid ${row.intensity?.actual ?? row.intensity?.forecast} gCO₂/kWh`,
          summary: `Carbon intensity is ${row.intensity?.index}. Actual ${row.intensity?.actual}, forecast ${row.intensity?.forecast} for ${row.from}.`,
          soundByte: `UK grid carbon is ${row.intensity?.actual ?? row.intensity?.forecast} gCO₂/kWh (${row.intensity?.index}).`,
          url: "https://carbonintensity.org.uk/",
          timestamp: row.from,
          tags: ["energy", "carbon"],
          kind: "metric",
          metrics: { actual: row.intensity?.actual, forecast: row.intensity?.forecast, index: row.intensity?.index },
          key: row.from,
        },
      ];
    },
  }),
  adapter({
    id: "metno",
    name: "MET Norway Oslo",
    pillar: "world",
    priority: 3,
    kind: "metric",
    url: "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=59.9&lon=10.7",
    async collect() {
      const json = await fetchJson(this.url);
      const sample = json.properties?.timeseries?.[0];
      const details = sample?.data?.instant?.details || {};
      return [
        {
          title: `Oslo ${details.air_temperature}°C`,
          summary: `MET Norway: ${details.air_temperature}°C, wind ${details.wind_speed} m/s, humidity ${details.relative_humidity}%.`,
          soundByte: `Oslo is ${details.air_temperature}°C with wind ${details.wind_speed} m/s.`,
          url: "https://api.met.no/weatherapi/locationforecast/2.0/documentation",
          timestamp: sample?.time,
          tags: ["weather", "Oslo"],
          kind: "metric",
          geo: { lat: 59.9, lon: 10.7, country: "NO" },
          metrics: { temperature_c: details.air_temperature, wind_ms: details.wind_speed },
          key: sample?.time,
        },
      ];
    },
  }),

  adapter({
    id: "arbeitnow",
    name: "Arbeitnow",
    pillar: "jobs",
    priority: 3,
    kind: "job",
    url: "https://www.arbeitnow.com/api/job-board-api",
    async collect() {
      const json = await fetchJson(this.url, { timeout: 30000 });
      return (json.data || []).slice(0, 12).map((job) => ({
        title: `${job.title} · ${job.company_name || "Company"}`,
        summary: [job.location, job.remote ? "remote" : null].filter(Boolean).join(" · ") || job.title,
        soundByte: `${job.company_name || "A company"} is hiring ${job.title}${job.location ? ` in ${job.location}` : ""}.`,
        url: job.url || `https://www.arbeitnow.com/view/${job.slug}`,
        timestamp: job.created_at || new Date().toISOString(),
        tags: [...(job.tags || []).slice(0, 3), "job"],
        kind: "job",
        key: job.slug,
      }));
    },
  }),
  adapter({
    id: "greenhouse_stripe",
    name: "Greenhouse · Stripe",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    url: "https://boards-api.greenhouse.io/v1/boards/stripe/jobs",
    async collect() {
      const json = await fetchJson(this.url);
      return [...(json.jobs || [])]
        .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
        .slice(0, 12)
        .map((job) => {
        const place = job.location?.name && job.location.name !== "N/A" ? job.location.name : "";
        return {
          title: `${job.title} · Stripe`,
          summary: place || "Stripe",
          soundByte: `Stripe is hiring ${job.title}${place ? ` · ${place}` : ""}.`,
          url: job.absolute_url,
          timestamp: job.updated_at,
          tags: ["stripe", "greenhouse"],
          kind: "job",
          key: job.id,
        };
      });
    },
  }),
  adapter({
    id: "ashby_openai",
    name: "Ashby · OpenAI",
    pillar: "jobs",
    priority: 4,
    kind: "job",
    url: "https://api.ashbyhq.com/posting-api/job-board/openai",
    async collect() {
      const json = await fetchJson(this.url, { timeout: 30000 });
      return [...(json.jobs || [])]
        .filter((job) => job.isListed !== false && job.title)
        .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
        .slice(0, 10)
        .map((job) => ({
          title: `${job.title} · OpenAI`,
          summary: [job.department, job.location, job.isRemote ? "remote-friendly" : null].filter(Boolean).join(" · "),
          soundByte: `OpenAI is hiring ${job.title}${job.location ? ` in ${job.location}` : ""}.`,
          url: job.jobUrl,
          timestamp: job.publishedAt,
          tags: [job.department, "openai"].filter(Boolean),
          kind: "job",
          key: job.id,
        }));
    },
  }),
  adapter({
    id: "lever_palantir",
    name: "Lever · Palantir",
    pillar: "jobs",
    priority: 4,
    kind: "job",
    url: "https://api.lever.co/v0/postings/palantir?mode=json",
    async collect() {
      const rows = await fetchJson(this.url, { timeout: 30000 });
      return [...rows]
        .filter((job) => job.text)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 10)
        .map((job) => ({
          title: `${job.text} · Palantir`,
          summary: [job.categories?.team, job.categories?.location, job.categories?.commitment].filter(Boolean).join(" · "),
          soundByte: `Palantir is hiring ${job.text}${job.categories?.location ? ` · ${job.categories.location}` : ""}.`,
          url: job.hostedUrl,
          timestamp: job.createdAt,
          tags: [job.categories?.team, "palantir"].filter(Boolean),
          kind: "job",
          key: job.id,
        }));
    },
  }),
  adapter({
    id: "jobicy",
    name: "Jobicy",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    url: "https://jobicy.com/api/v2/remote-jobs?count=20",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.jobs || []).slice(0, 12).map((job) => ({
        title: `${job.jobTitle || job.title} · ${job.companyName || job.company || "Company"}`,
        summary: [job.jobGeo || job.jobIndustry, job.jobType].filter(Boolean).join(" · ") || "Remote role",
        soundByte: `${job.companyName || "A company"} listed ${job.jobTitle || job.title} on Jobicy.`,
        url: job.url,
        timestamp: job.pubDate || job.publishedDate || json.lastUpdate,
        tags: ["remote", "jobicy"],
        kind: "job",
        key: job.id || job.url,
      }));
    },
  }),
  adapter({
    id: "remotive",
    name: "Remotive",
    pillar: "jobs",
    priority: 3,
    ttlMinutes: 360,
    kind: "job",
    url: "https://remotive.com/api/remote-jobs",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.jobs || []).slice(0, 12).map((job) => ({
        title: `${job.title} · ${job.company_name}`,
        summary: [job.category, job.candidate_required_location, job.job_type].filter(Boolean).join(" · "),
        soundByte: `${job.company_name} is hiring a remote ${job.title}.`,
        url: job.url,
        timestamp: job.publication_date,
        tags: [job.category, "remote"].filter(Boolean),
        kind: "job",
        key: job.id,
      }));
    },
  }),
  adapter({
    id: "remoteok",
    name: "Remote OK",
    pillar: "jobs",
    priority: 3,
    kind: "job",
    url: "https://remoteok.com/api",
    async collect() {
      const rows = await fetchJson(this.url, { timeout: 25000 });
      return (Array.isArray(rows) ? rows : [])
        .filter((job) => job.position && job.company)
        .slice(0, 12)
        .map((job) => ({
          title: `${job.position} · ${job.company}`,
          summary: (job.tags || []).slice(0, 4).join(", ") || "Remote OK listing",
          soundByte: `${job.company} listed ${job.position} on Remote OK.`,
          url: job.url || `https://remoteok.com/l/${job.id}`,
          timestamp: job.date || job.epoch,
          tags: [...(job.tags || []).slice(0, 3), "remote"],
          kind: "job",
          key: job.id || job.slug,
        }));
    },
  }),
  adapter({
    id: "nsf_awards",
    name: "NSF awards",
    pillar: "jobs",
    priority: 2,
    kind: "grant",
    url: "https://api.nsf.gov/services/v1/awards.json?keyword=artificial%20intelligence&rpp=8",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.response?.award || []).map((award) => ({
        title: award.title,
        summary: clip(stripHtml(award.abstractText || ""), 280),
        soundByte: `${award.awardeeName} · NSF ${fmtUsd(award.estimatedTotalAmt)} · ${award.title}`,
        url: `https://www.nsf.gov/awardsearch/showAward?AWD_ID=${award.id}`,
        timestamp: award.date || award.startDate,
        tags: ["nsf", "grant", "ai"],
        kind: "grant",
        metrics: { amount_usd: num(award.estimatedTotalAmt) },
        key: award.id,
      }));
    },
  }),
  adapter({
    id: "hn_jobs_algolia",
    name: "HN jobs",
    pillar: "jobs",
    priority: 2,
    kind: "job",
    url: "https://hn.algolia.com/api/v1/search_by_date?tags=job&hitsPerPage=12",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.hits || []).map((hit) => ({
        title: hit.title || "HN job",
        summary: clip(stripHtml(hit.story_text || hit.title || ""), 280),
        soundByte: clip(hit.title || stripHtml(hit.story_text || "Who is hiring"), 180),
        url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        timestamp: hit.created_at,
        tags: ["hacker-news", "hiring"],
        kind: "job",
        key: hit.objectID,
      }));
    },
  }),
  rss({
    id: "wwr_prog_rss",
    name: "We Work Remotely",
    pillar: "jobs",
    priority: 2,
    url: "https://weworkremotely.com/categories/remote-programming-jobs.rss",
    tags: ["remote", "programming"],
    kind: "job",
    limit: 12,
  }),
  adapter({
    id: "landing_jobs",
    name: "Landing.jobs",
    pillar: "jobs",
    priority: 3,
    kind: "job",
    url: "https://landing.jobs/api/v1/jobs",
    async collect() {
      const rows = await fetchJson(this.url);
      return [...(Array.isArray(rows) ? rows : [])]
        .filter((job) => job.title && job.url)
        .sort((a, b) => Date.parse(b.published_at || b.created_at) - Date.parse(a.published_at || a.created_at))
        .slice(0, 8)
        .map((job) => {
          const company = (job.url.match(/landing\.jobs\/at\/([^/]+)/) || [])[1] || "company";
          const place = (job.locations || []).map((location) => location.name || location.city).filter(Boolean).slice(0, 2).join(", ");
          return {
            title: `${job.title} · ${company.replace(/-/g, " ")}`,
            summary: [place, job.remote ? "remote" : null, job.type].filter(Boolean).join(" · "),
            soundByte: `${company.replace(/-/g, " ")} is hiring ${job.title}${place ? ` in ${place}` : ""}.`,
            url: job.url,
            timestamp: job.published_at || job.created_at,
            tags: ["landing.jobs", ...(job.tags || []).slice(0, 2)],
            kind: "job",
            key: job.id,
          };
        });
    },
  }),
];

function uniqueAdapters(list) {
  const seen = new Set();
  return list.filter((adapter) => {
    if (!adapter?.id || seen.has(adapter.id)) return false;
    seen.add(adapter.id);
    return true;
  });
}

export const ADAPTERS = uniqueAdapters([
  ...CORE_ADAPTERS,
  ...OBSERVATION_ADAPTERS,
  ...GLOBAL_ADAPTERS,
  ...WAVE2_ADAPTERS,
  ...WAVE3_ADAPTERS,
  ...SCIENCE_ADAPTERS,
  ...NEWS_ADAPTERS,
  ...VULN_ADAPTERS,
  ...TREND_ADAPTERS,
]);
