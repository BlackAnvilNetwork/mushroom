// Mushroom v3 Measured -> Top 100 Cryptocurrencies Workbench.
// Loads real 100-coin dataset from ./data/crypto-top100.json with full Data Ranking System,
// KPI breadth bar, sector/tier filters, instant search, sorting, sparklines & Drawer inspection.

import { matchesTierFilter, rankCrypto, rankCryptoBatch, renderRankBadge, renderRankingBar } from "./ranking.js";
import { triggerRecalc } from "./live-motion.js";
import { buildIntelligenceProfile, renderBadgeStrip } from "./intelligence-badges.js";
import { renderDeltaBar, renderSparklineSvg } from "./sparklines.js";
import { fmtPct, fmtUsd } from "./util.js";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  return node;
}

function fmtPrice(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  if (n >= 1000) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 0.01) return "$" + n.toFixed(4);
  return "$" + n.toPrecision(3);
}

const STABLES = new Set(["USDT", "USDC", "USDS", "DAI", "FDUSD", "TUSD", "USDE", "PYUSD", "USD1", "RLUSD", "BSC-USD"]);

export function renderTop100CryptoPanel({ data, boardSeries, cohortCtx, uiState, onChange, onInspect }) {
  const wrap = el("section", { class: "v3-top100", "aria-label": "Top 100 Cryptocurrencies" });
  const coins = Array.isArray(data?.coins) ? data.coins : [];

  if (!coins.length) {
    wrap.append(el("p", { class: "muted" }, "Loading Top 100 cryptocurrencies…"));
    return wrap;
  }

  // Enrich every coin with deterministic Mushroom Rank (0-100)
  const batchRanks = rankCryptoBatch(coins);
  const rankedCoins = coins.map((c) => ({ ...c, _rank: batchRanks.has(c.id) ? batchRanks.get(c.id) : rankCrypto(c) }));

  // KPI aggregates across all 100 coins
  const totalMcap = rankedCoins.reduce((s, c) => s + (Number(c.market_cap) || 0), 0);
  const totalVol = rankedCoins.reduce((s, c) => s + (Number(c.volume_24h) || 0), 0);
  const gainers = rankedCoins.filter((c) => Number(c.change_24h) > 0).length;
  const losers = rankedCoins.filter((c) => Number(c.change_24h) < 0).length;
  const btc = rankedCoins.find((c) => c.symbol === "BTC");
  const eth = rankedCoins.find((c) => c.symbol === "ETH");
  const btcDom = totalMcap && btc ? (btc.market_cap / totalMcap) * 100 : 0;
  const ethDom = totalMcap && eth ? (eth.market_cap / totalMcap) * 100 : 0;

  wrap.append(
    el("div", { class: "v2-kpi-strip v3-top100-kpis" }, [
      el("div", { class: "v2-kpi-card" }, [
        el("span", {}, "Top 100 Market Cap"),
        el("strong", {}, fmtUsd(totalMcap)),
        el("small", {}, `${coins.length} ranked assets · ${data.source || "Live"}`),
      ]),
      el("div", { class: "v2-kpi-card" }, [
        el("span", {}, "24h Spot Volume"),
        el("strong", {}, fmtUsd(totalVol)),
        el("small", {}, `Turnover ${totalMcap ? ((totalVol / totalMcap) * 100).toFixed(2) : "0"}%`),
      ]),
      el("div", { class: "v2-kpi-card" }, [
        el("span", {}, "24h Breadth"),
        el("strong", {}, `${gainers} up · ${losers} down`),
        el("div", { class: "v3-breadth-bar", "aria-hidden": "true" }, [
          el("span", { class: "is-up", style: `width:${gainers}%` }),
          el("span", { class: "is-down", style: `width:${losers}%` }),
        ]),
      ]),
      el("div", { class: "v2-kpi-card" }, [
        el("span", {}, "Dominance (Top 100)"),
        el("strong", {}, `BTC ${btcDom.toFixed(1)}%`),
        el("small", {}, `ETH ${ethDom.toFixed(1)}%`),
      ]),
    ]),
  );

  // Filter & Search bar
  const q = String(uiState.query || "").trim().toLowerCase();
  const sector = uiState.sector || "all";
  const tier = uiState.tier || "all";
  const sort = uiState.sort || "mcap";

  const filtered = rankedCoins.filter((c) => {
    if (q && !`${c.symbol} ${c.name} ${c.id}`.toLowerCase().includes(q)) return false;
    if (!matchesTierFilter(c._rank.score, tier)) return false;
    if (sector === "top10") return c.rank <= 10;
    if (sector === "top25") return c.rank <= 25;
    if (sector === "gainers") return Number(c.change_24h) > 0;
    if (sector === "losers") return Number(c.change_24h) < 0;
    if (sector === "highvol") return Number(c.volume_24h) >= 500_000_000;
    if (sector === "exstables") return !STABLES.has(c.symbol);
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === "rank") return b._rank.score - a._rank.score || a.rank - b.rank;
    if (sort === "chg24_desc") return (Number(b.change_24h) || -999) - (Number(a.change_24h) || -999);
    if (sort === "chg24_asc") return (Number(a.change_24h) || 999) - (Number(b.change_24h) || 999);
    if (sort === "chg7d_desc") return (Number(b.change_7d) || -999) - (Number(a.change_7d) || -999);
    if (sort === "vol") return (Number(b.volume_24h) || 0) - (Number(a.volume_24h) || 0);
    if (sort === "price") return (Number(b.price_usd) || 0) - (Number(a.price_usd) || 0);
    return a.rank - b.rank;
  });

  const searchInput = el("input", {
    type: "search",
    class: "v3-top100-search",
    placeholder: "Filter Top 100 by symbol or name (e.g. BTC, SOL, SUI)…",
    value: uiState.query || "",
    "aria-label": "Filter Top 100 cryptocurrencies",
    onInput: (e) => onChange({ query: e.target.value, keepFocus: true }),
  });

  const sectorBar = el(
    "div",
    { class: "v3-sector-pills", role: "group", "aria-label": "Crypto cohort filters" },
    [
      ["all", "All 100"],
      ["top10", "Top 10"],
      ["top25", "Top 25"],
      ["gainers", `Gainers (${gainers})`],
      ["losers", `Losers (${losers})`],
      ["highvol", "High Vol ($500M+)"],
      ["exstables", "Ex-Stables"],
    ].map(([id, label]) =>
      el(
        "button",
        {
          type: "button",
          class: sector === id ? "chip on" : "chip",
          onClick: () => {
            const t0 = performance.now();
            onChange({ sector: id });
            requestAnimationFrame(() => triggerRecalc({ label: `Sector · ${label}`, durationMs: performance.now() - t0, settleSelector: "tr.v3-coin-row" }));
          },
        },
        label,
      ),
    ),
  );

  wrap.append(
    el("div", { class: "v3-top100-toolbar" }, [searchInput, sectorBar]),
    renderRankingBar({
      count: filtered.length,
      total: rankedCoins.length,
      tier,
      onTier: (t) => onChange({ tier: t }),
      sort,
      sortOptions: [
        ["mcap", "Sort: Market Cap (#1–100)"],
        ["rank", "Sort: Signal Rank (0–100)"],
        ["chg24_desc", "Sort: 24h Gainers"],
        ["chg24_asc", "Sort: 24h Losers"],
        ["chg7d_desc", "Sort: 7d Momentum"],
        ["vol", "Sort: 24h Volume"],
        ["price", "Sort: Price (USD)"],
      ],
      onSort: (s) => onChange({ sort: s }),
    }),
  );

  // Lookup sparklines from boardSeries
  const seriesList = boardSeries?.series || [];
  const btcSeries = seriesList.find((s) => s.id === "bitcoin-usd");
  const ethSeries = seriesList.find((s) => s.id === "ethereum-usd");

  const tableWrap = el("div", { class: "v2-table-scroll v3-top100-table-wrap" });
  const tbody = el("tbody");

  for (const c of filtered) {
    const chg24 = Number(c.change_24h);
    const chg7d = Number(c.change_7d);
    const sparkPoints = c.sparkline_7d?.length >= 2
      ? c.sparkline_7d
      : c.symbol === "BTC" && btcSeries?.points?.length
        ? btcSeries.points.slice(-30)
        : c.symbol === "ETH" && ethSeries?.points?.length
          ? ethSeries.points.slice(-30)
          : null;

    const trendVisual = sparkPoints
      ? renderSparklineSvg(sparkPoints, {
          width: 82,
          height: 22,
          tone: Number.isFinite(chg7d) ? (chg7d >= 0 ? "good" : "danger") : chg24 >= 0 ? "good" : "danger",
          label: `${c.symbol} trend`,
          showDot: false,
        })
      : renderDeltaBar(chg24);

    const row = el(
      "tr",
      {
        class: "v3-coin-row",
        tabindex: "0",
        role: "button",
        "aria-label": `Inspect ${c.name} (${c.symbol})`,
        onClick: () =>
          onInspect?.({
            id: `top100:${c.id}`,
            title: `${c.name} (${c.symbol})`,
            symbol: c.symbol,
            category: "Markets & Crypto",
            kind: `Rank #${c.rank} Crypto`,
            source: data.source || "CoinLore Top 100",
            timestamp: data.fetched_at,
            url: c.url,
            tone: chg24 >= 0 ? "good" : "danger",
            subtitle: `#${c.rank} by market cap · ${fmtPrice(c.price_usd)} (${Number.isFinite(chg24) ? fmtPct(chg24) : "—"} 24h)`,
            summary: `Market cap ${fmtUsd(c.market_cap)} with ${fmtUsd(c.volume_24h)} in 24h volume.`,
            rank: c._rank,
            metrics: {
              mcap_rank: `#${c.rank}`,
              price_usd: c.price_usd,
              change_24h_pct: c.change_24h,
              change_7d_pct: c.change_7d,
              market_cap_usd: c.market_cap,
              volume_24h_usd: c.volume_24h,
              turnover_pct: c.market_cap ? +((c.volume_24h / c.market_cap) * 100).toFixed(2) : null,
            },
            sparklinePoints: sparkPoints || undefined,
            raw: c,
          }),
        onKeydown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            row.click();
          }
        },
      },
      [
        el("td", { class: "num v3-col-num" }, String(c.rank)),
        el("td", { class: "v3-col-rank" }, renderRankBadge(c._rank)),
        el("td", { class: "v3-col-asset" }, [
          el("strong", {}, c.symbol),
          el("span", {}, c.name),
          renderBadgeStrip(buildIntelligenceProfile(c, cohortCtx), { maxPrimary: 0, maxSecondary: 2 }),
        ]),
        el("td", { class: "num" }, fmtPrice(c.price_usd)),
        el("td", { class: `num ${Number.isFinite(chg24) ? (chg24 >= 0 ? "up" : "down") : ""}` }, [
          el("div", { class: "vi-tbl-mag-wrap" }, [
            el("span", {}, Number.isFinite(chg24) ? fmtPct(chg24) : "—"),
            Number.isFinite(chg24)
              ? el("span", { class: "vi-tbl-mag-bar" }, [
                  el("i", { class: chg24 >= 0 ? "up" : "down", style: "width:" + Math.max(8, Math.min(100, Math.round(Math.abs(chg24) * 9))) + "%" }),
                ])
              : null,
          ]),
        ]),
        el("td", { class: `num ${Number.isFinite(chg7d) ? (chg7d >= 0 ? "up" : "down") : ""}` }, Number.isFinite(chg7d) ? fmtPct(chg7d) : "—"),
        el("td", { class: "v3-col-trend" }, trendVisual),
        el("td", { class: "num" }, fmtUsd(c.market_cap)),
        el("td", { class: "num" }, fmtUsd(c.volume_24h)),
      ],
    );
    tbody.append(row);
  }

  if (!filtered.length) {
    tbody.append(el("tr", {}, [el("td", { colspan: "9", class: "muted" }, "No coins match this filter.")]));
  }

  tableWrap.append(
    el("table", { class: "ledger v3-top100-table" }, [
      el("thead", {}, [
        el("tr", {}, [
          el("th", { class: "num" }, "#"),
          el("th", {}, "Rank"),
          el("th", {}, "Asset"),
          el("th", { class: "num" }, "Price"),
          el("th", { class: "num" }, "24h"),
          el("th", { class: "num" }, "7d"),
          el("th", {}, "Trend"),
          el("th", { class: "num" }, "Market Cap"),
          el("th", { class: "num" }, "24h Volume"),
        ]),
      ]),
      tbody,
    ]),
  );

  wrap.append(tableWrap);
  return wrap;
}
