// Mushroom v3 Content-Aware Domain Desks (Observatory Landing).
// Keeps related data types together:
//   Desk 1: Markets & Crypto (Regime + Macro/DeFi/Basis + Sparkline Ticker)
//   Desk 2: Geopolitics & Narratives (Cross-Source Clusters + 24h GDELT Global Pulse)
//   Desk 3: Earth & Physical Hazards (Active Quakes/Tsunami/Weather/Volcano with kind filters)

import { rankAlert, renderRankBadge } from "./ranking.js";
import { buildIntelligenceProfile, renderBadgeStrip } from "./intelligence-badges.js";
import { countMarketBackedSignals, selectLiveGeopoliticsItems, selectMarketBackedArticles } from "./observatory-live-select.js";
import { renderDeltaBar, renderGdeltPulseSvg, renderRegimeGaugeSvg, renderSparklineSvg } from "./sparklines.js";
import { fmtAge, fmtPct, fmtUsd } from "./util.js";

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

/**
 * Collapse legacy tsunami_watch rows (older seed digests) onto the earthquake alert
 * for the same event, so one quake never shows as two identical rows.
 */
function unifyHazardAlerts(alerts) {
  const keyOf = (a) => String(a?.url || a?.title || "").trim().toLowerCase();
  const isQuake = (a) => String(a?.kind || "").toLowerCase() === "earthquake";
  const isTsunami = (a) => String(a?.kind || "").toLowerCase() === "tsunami_watch";
  const quakes = new Map();
  for (const a of alerts) if (isQuake(a) && !quakes.has(keyOf(a))) quakes.set(keyOf(a), a);
  const out = [];
  const seenTsunami = new Set();
  for (const a of alerts) {
    if (isTsunami(a)) {
      const quake = quakes.get(keyOf(a));
      if (quake) {
        quake.tsunami = true;
        continue;
      }
      if (seenTsunami.has(keyOf(a))) continue;
      seenTsunami.add(keyOf(a));
    }
    out.push(a);
  }
  return out;
}

function isTsunamiAlert(alert) {
  return Boolean(alert?.tsunami) || String(alert?.kind || "").toLowerCase() === "tsunami_watch";
}

function alertSeverityBadge(alert) {
  const kind = String(alert.kind || "alert").toLowerCase();
  if (kind === "tsunami_watch") return { text: "TSUNAMI", tone: "is-danger" };
  if (kind === "earthquake") {
    const mag = Number(alert.severity);
    return {
      text: Number.isFinite(mag) ? `M${mag.toFixed(1)}` : "QUAKE",
      tone: mag >= 6.0 ? "is-danger" : "is-accent",
    };
  }
  if (kind === "volcano") return { text: "VOLCANO", tone: "is-danger" };
  if (kind === "weather") return { text: "WEATHER", tone: "is-accent" };
  return { text: kind.toUpperCase().slice(0, 9), tone: "is-info" };
}

function seriesForCoin(symbol, boardSeries) {
  const list = boardSeries?.series || [];
  const sym = String(symbol || "").toUpperCase();
  if (sym === "BTC") return list.find((s) => s.id === "bitcoin-usd") || null;
  if (sym === "ETH") return list.find((s) => s.id === "ethereum-usd") || null;
  return null;
}

function fmtProbPct(prob) {
  const p = Math.max(0, Math.min(1, Number(prob) || 0)) * 100;
  return `${p < 1 && p > 0 ? "<1" : Math.round(p)}%`;
}

function fmtMarketDelta(delta) {
  if (delta === null || delta === undefined || !Number.isFinite(Number(delta))) return null;
  const d = Number(delta);
  if (Math.abs(d) < 0.05) return { text: "0.0¢", cls: "pm-delta--flat" };
  return { text: `${d > 0 ? "+" : ""}${d.toFixed(1)}¢`, cls: d > 0 ? "pm-delta--up" : "pm-delta--down" };
}

export function renderObservatoryHero({
  book,
  digest,
  signals = [],
  marketIndex = null,
  getSignalMarketMatch = null,
  boardSeries,
  windowIndex,
  dayRollup,
  activeDesk = "all",
  onDeskChange,
  alertFilter = "all",
  onAlertFilter,
  onInspect,
  onInspectSignal,
  onJumpView,
  onOpenTop100,
  onOpenMarketBacked = null,
  cohortCtx = null,
  onBadgeFilter = null,
  nowMs = Date.now(),
}) {
  const wrap = el("section", { class: "v2-hero v3-desks-wrap", "aria-label": "Content-aware intelligence desks" });

  // Desk Jump / Filter Bar
  const deskNav = el(
    "div",
    { class: "v3-desk-nav", role: "tablist", "aria-label": "Content-aware intelligence desks" },
    [
      ["all", "All Desks"],
      ["related-markets", "Related Markets"],
      ["markets", "Markets & Crypto"],
      ["geopolitics", "Geopolitics & Narratives"],
      ["earth", "Earth & Physical Hazards"],
    ].map(([id, label]) =>
      el(
        "button",
        {
          type: "button",
          class: activeDesk === id ? "chip on" : "chip",
          role: "tab",
          "aria-selected": activeDesk === id ? "true" : "false",
          onClick: () => onDeskChange?.(id),
        },
        label,
      ),
    ),
  );
  wrap.append(deskNav);

  // =========================================================================
  // DESK 1: MARKETS & CRYPTO (Regime + Macro/DeFi/Basis + Sparkline Ticker)
  // =========================================================================
  if (activeDesk === "all" || activeDesk === "markets") {
    const regimeScore = book?.regime?.score ?? digest?.analysis?.regime?.score ?? 50;
    const regimeLabel = book?.regime?.label ?? digest?.analysis?.regime?.label ?? "Neutral";
    const regimeParts = book?.regime?.parts?.length ? book.regime.parts : (digest?.analysis?.regime?.parts || []);
    const leadText =
      digest?.briefing?.what_changed ||
      book?.lead ||
      digest?.headline ||
      "Live quantitative market regime, breadth, venue basis, and DeFi liquidity.";
    const actions = (book?.actions?.length ? book.actions : digest?.analysis?.actions) || [];

    const curve = (book?.curve?.bill != null ? book.curve : digest?.analysis?.curve) || null;
    const venues = (book?.venues?.length ? book.venues : digest?.analysis?.venues) || [];
    const defi = book?.defi || digest?.analysis?.defi || null;
    const dom = Number(book?.dominance ?? digest?.analysis?.dominance);
    const gCap = Number(book?.globalCap ?? digest?.analysis?.globalCap);
    const gChg = Number(book?.globalChange ?? digest?.analysis?.globalChange);

    const macroTiles = [];
    if (curve && curve.bill != null && curve.note != null) {
      const spread = Number(curve.billNoteBp ?? Math.round((curve.bill - curve.note) * 100));
      macroTiles.push({
        label: "US Curve 3M / 10Y",
        value: `${curve.bill.toFixed(2)}% / ${curve.note.toFixed(2)}%`,
        sub: spread > 0 ? `Inverted −${Math.abs(spread)}bp` : `+${Math.abs(spread)}bp`,
        tone: spread > 0 ? "down" : "up",
      });
    }
    if (venues.length >= 2) {
      const sortedV = [...venues].sort((a, b) => (a.bps || 0) - (b.bps || 0));
      const low = sortedV[0];
      const high = sortedV[sortedV.length - 1];
      macroTiles.push({
        label: "BTC Venue Basis",
        value: `${((high.bps || 0) - (low.bps || 0)).toFixed(1)} bp`,
        sub: `${low.name} vs ${high.name}`,
        tone: "neutral",
      });
    }
    if (defi?.top) {
      macroTiles.push({
        label: "DeFi Concentration",
        value: `${defi.top.name} ${Math.round((defi.topShare || 0) * 100)}%`,
        sub: defi.stableNow ? `Stables ${fmtUsd(defi.stableNow)}` : `HHI ${(defi.hhi || 0).toFixed(2)}`,
        tone: "neutral",
      });
    }
    if (Number.isFinite(dom) && dom > 0) {
      macroTiles.push({
        label: "Crypto Cap & Dominance",
        value: `BTC ${dom.toFixed(1)}%`,
        sub: Number.isFinite(gCap) && gCap > 0 ? `${fmtUsd(gCap)} (${Number.isFinite(gChg) ? fmtPct(gChg) : "—"})` : "Global cap",
        tone: Number.isFinite(gChg) && gChg < 0 ? "down" : "up",
      });
    }
    if (macroTiles.length < 4 && (book?.fear != null || digest?.analysis?.fear != null)) {
      const fear = book?.fear ?? digest?.analysis?.fear;
      macroTiles.push({
        label: "Crypto Fear & Greed",
        value: `${fear} / 100`,
        sub: book?.fearLabel || digest?.analysis?.fearLabel || "Sentiment",
        tone: fear <= 25 ? "down" : fear >= 70 ? "up" : "neutral",
      });
    }

    const tapeItems = (book?.tape || []).filter((row) => row && row.metrics?.price_usd != null).slice(0, 8);
    const tickerStrip = el("div", { class: "v2-ticker-strip", role: "region", "aria-label": "Live crypto market ticker" });
    for (const coin of tapeItems) {
      const sym = coin.metrics.symbol || coin.title;
      const change = Number(coin.metrics.change_pct);
      const isUp = Number.isFinite(change) ? change >= 0 : true;
      const series = seriesForCoin(sym, boardSeries);
      const spark = series?.points?.length >= 2
        ? renderSparklineSvg(series.points.slice(-45), {
            width: 84,
            height: 24,
            tone: isUp ? "good" : "danger",
            label: `${sym} 45-day trend`,
            showDot: true,
          })
        : renderDeltaBar(change);

      tickerStrip.append(
        el(
          "button",
          {
            type: "button",
            class: "v2-ticker-card",
            onClick: () => onInspectSignal?.(coin),
          },
          [
            el("div", { class: "v2-ticker-top" }, [
              el("span", { class: "v2-ticker-sym" }, sym),
              el("span", { class: `v2-ticker-chg ${isUp ? "up" : "down"}` }, Number.isFinite(change) ? fmtPct(change) : "—"),
            ]),
            el("div", { class: "v2-ticker-bot" }, [
              el("strong", { class: "v2-ticker-price" }, fmtUsd(coin.metrics.price_usd)),
              spark,
            ]),
          ],
        ),
      );
    }

    const marketsDesk = el("section", { class: "v3-desk v3-desk-markets", "data-desk": "markets" }, [
      el("header", { class: "v3-desk-head" }, [
        el("div", { class: "v3-desk-title-row" }, [
          el("span", { class: "v3-desk-dot is-accent" }),
          el("h2", {}, "Markets & Crypto Desk"),
          el("span", { class: `v2-pill ${regimeScore <= 38 ? "is-danger" : regimeScore >= 62 ? "is-good" : "is-accent"}` }, `Regime ${Math.round(regimeScore)}/100 · ${regimeLabel}`),
        ]),
        el("button", { type: "button", class: "v2-link-btn", onClick: () => onOpenTop100?.() }, "Open Top 100 Cryptos →"),
      ]),
      el("div", { class: "v3-markets-grid" }, [
        el("article", { class: "v2-bento-card v2-card-regime" }, [
          el("div", { class: "v2-regime-main" }, [
            renderRegimeGaugeSvg(regimeScore, regimeLabel),
            el("div", { class: "v2-regime-copy" }, [
              el("p", { class: "v2-editorial-lead" }, leadText),
              regimeParts.length
                ? el(
                    "div",
                    { class: "v2-factor-row" },
                    regimeParts.slice(0, 3).map((p) =>
                      el("span", { class: "v2-factor-pill" }, [
                        el("em", {}, p.name),
                        el("strong", {}, p.detail || ""),
                      ]),
                    ),
                  )
                : null,
            ]),
          ]),
          actions.length
            ? el("details", { class: "v2-desk-notes" }, [
                el("summary", {}, `Market desk notes (${actions.length})`),
                el("ul", {}, actions.slice(0, 4).map((line) => el("li", {}, line))),
              ])
            : null,
        ]),
        el("article", { class: "v2-bento-card v3-card-fin-telemetry" }, [
          el("header", { class: "v2-card-head" }, [
            el("span", { class: "v2-kicker" }, "Liquidity, Basis & Macro"),
            el("span", { class: "v2-pill is-accent" }, "Live telemetry"),
          ]),
          el(
            "div",
            { class: "v2-macro-grid" },
            macroTiles.slice(0, 4).map((t) =>
              el("div", { class: "v2-macro-tile" }, [
                el("span", { class: "v2-macro-label" }, t.label),
                el("strong", { class: "v2-macro-val" }, t.value),
                el("small", { class: t.tone === "down" ? "down" : t.tone === "up" ? "up" : "" }, t.sub),
              ]),
            ),
          ),
        ]),
      ]),
      tapeItems.length ? tickerStrip : null,
    ]);
    wrap.append(marketsDesk);
  }

  // =========================================================================
  // DESK 1B: ARTICLES WITH RELATED MARKETS (Polymarket & Kalshi)
  // =========================================================================
  if (activeDesk === "all" || activeDesk === "related-markets") {
    const marketBackedItems = selectMarketBackedArticles({
      signals,
      marketIndex,
      getMatch: getSignalMarketMatch,
      nowMs,
      limit: 6,
      articlesOnly: true,
      maxPerMarket: 2,
    });
    const totalMarketBacked = countMarketBackedSignals(signals, {
      marketIndex,
      getMatch: getSignalMarketMatch,
    });

    if (marketBackedItems.length) {
      const mbDesk = el("section", { class: "v3-desk v3-desk-market-backed", "data-desk": "related-markets" }, [
        el("header", { class: "v3-desk-head" }, [
          el("div", { class: "v3-desk-title-row" }, [
            el("span", { class: "v3-desk-dot is-accent" }),
            el("h2", {}, "Articles with Related Markets"),
            el("span", { class: "v2-pill is-accent" }, `${totalMarketBacked.toLocaleString("en-US")} live · Polymarket & Kalshi`),
          ]),
          onOpenMarketBacked
            ? el("button", { type: "button", class: "v2-link-btn", onClick: () => onOpenMarketBacked() }, "View all market-backed →")
            : null,
        ]),
        el(
          "div",
          { class: "v3-mb-grid" },
          marketBackedItems.map(({ signal, match, rank }) => {
            const cv = match.crossVenue;
            const spreadPill =
              cv && cv.comparable
                ? el(
                    "span",
                    { class: "pm-spread-chip", title: "Cross-venue YES probability spread (Polymarket vs Kalshi)" },
                    `${cv.spreadPts.toFixed(cv.spreadPts % 1 === 0 ? 0 : 1)}¢ spread`,
                  )
                : null;
            const marketPills = match.matches.slice(0, 2).map((item) => {
              const m = item.market;
              const isPoly = item.venue === "polymarket";
              const delta = fmtMarketDelta(m.change24h);
              return el("div", { class: "v3-mb-pill", title: m.question }, [
                el("span", { class: `pm-venue ${isPoly ? "pm-venue--poly" : "pm-venue--kalshi"}` }, isPoly ? "POLY" : "KALSHI"),
                el("span", { class: "v3-mb-pill-q" }, m.question),
                el("span", { class: "v3-mb-pill-odds" }, [
                  el("strong", {}, `${fmtProbPct(m.yesProb)} YES`),
                  delta ? el("span", { class: `pm-delta ${delta.cls}` }, delta.text) : null,
                ]),
              ]);
            });

            return el(
              "article",
              {
                class: "v2-bento-card v3-mb-card",
                role: "button",
                tabIndex: "0",
                onClick: () => onInspectSignal?.(signal),
                onKeydown: (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onInspectSignal?.(signal);
                  }
                },
              },
              [
                el("div", { class: "v3-mb-card-head" }, [
                  el("div", { class: "v3-mb-card-left" }, [
                    renderRankBadge(rank),
                    spreadPill,
                  ]),
                  el("span", { class: "v3-mb-card-meta" }, `${signal.source || signal.sourceId || "Live"} · ${fmtAge(signal.timestamp, nowMs)}`),
                ]),
                el("h3", { class: "v3-mb-title" }, signal.title),
                el("div", { class: "v3-mb-pills" }, marketPills),
              ],
            );
          }),
        ),
      ]);
      wrap.append(mbDesk);
    }
  }

  // =========================================================================
  // DESK 2: GEOPOLITICS, NEWS & NARRATIVES (Live Decayed Signal Rank + GDELT)
  // =========================================================================
  if (activeDesk === "all" || activeDesk === "geopolitics") {
    const clusters = (book?.clusters?.length ? book.clusters : digest?.analysis?.clusters) || [];
    const liveGeoItems = selectLiveGeopoliticsItems({ signals, clusters, nowMs, limit: 6 });
    const totalGdelt = dayRollup?.total_events || windowIndex?.total_events || null;
    const avgTone = dayRollup?.tone_avg;
    const windows = windowIndex?.windows || [];
    const miniPulse = windows.length ? renderGdeltPulseSvg(windows.slice(-48), null, () => onJumpView?.("map")) : null;

    const geoDesk = el("section", { class: "v3-desk v3-desk-geo", "data-desk": "geopolitics" }, [
      el("header", { class: "v3-desk-head" }, [
        el("div", { class: "v3-desk-title-row" }, [
          el("span", { class: "v3-desk-dot is-info" }),
          el("h2", {}, "Geopolitics, News & Narratives"),
          el("span", { class: "v2-pill is-info" }, `${liveGeoItems.length} live · ${clusters.length} clusters`),
        ]),
        el("button", { type: "button", class: "v2-link-btn", onClick: () => onJumpView?.("map") }, "Open World Map Cockpit →"),
      ]),
      el("div", { class: "v3-geo-grid" }, [
        el("article", { class: "v2-bento-card" }, [
          el("header", { class: "v2-card-head" }, [
            el("span", { class: "v2-kicker" }, "Live Geopolitics & Narrative Stream"),
            el("span", { class: "v2-pill is-info" }, "Live Signal Rank · decays with age"),
          ]),
          liveGeoItems.length
            ? el(
                "div",
                { class: "v2-clusters" },
                liveGeoItems.map((item) => {
                  const ageStr = item.timestamp ? fmtAge(item.timestamp, nowMs) : "";
                  return el(
                    "button",
                    {
                      type: "button",
                      class: "v2-cluster-row",
                      onClick: () => {
                        if (item.signal && onInspectSignal) {
                          onInspectSignal(item.signal);
                          return;
                        }
                        onInspect?.({
                          title: item.title,
                          category: "Geopolitics & Narratives",
                          badge: item.isCluster ? `${item.count} sources` : item.source,
                          kind: item.channel || "Cross-source",
                          tone: "info",
                          url: item.url,
                          timestamp: item.timestamp || null,
                          rank: item.rank,
                          summary: item.summary,
                          metrics: {
                            outlets: item.count,
                            channel: item.channel || "—",
                            books: item.books || "—",
                            sources: (item.sources || []).slice(0, 5).join(", "),
                          },
                          raw: item.cluster || item,
                        });
                      },
                    },
                    [
                      renderRankBadge(item.rank),
                      el("span", { class: "v2-cluster-title" }, item.title),
                      el("span", { class: "v2-cluster-meta" }, [
                        item.isCluster ? el("b", {}, `${item.count}×`) : el("em", {}, item.source),
                        ageStr ? el("span", { class: "v2-cluster-age" }, ageStr) : null,
                      ]),
                    ],
                  );
                }),
              )
            : el("p", { class: "muted" }, "No live geopolitical stories detected in this window."),
        ]),
        el("article", { class: "v2-bento-card" }, [
          el("header", { class: "v2-card-head" }, [
            el("span", { class: "v2-kicker" }, "24h GDELT Global Event Pulse"),
            el("span", { class: "v2-pill is-info" }, `${windowIndex?.window_count || 93} windows`),
          ]),
          el("div", { class: "v2-macro-grid" }, [
            el("div", { class: "v2-macro-tile" }, [
              el("span", { class: "v2-macro-label" }, "24h Global Events"),
              el("strong", { class: "v2-macro-val" }, totalGdelt ? `${(totalGdelt / 1000).toFixed(1)}k` : "—"),
              el("small", {}, `${Object.keys(dayRollup?.country_heatmap || {}).length} countries tracked`),
            ]),
            el("div", { class: "v2-macro-tile" }, [
              el("span", { class: "v2-macro-label" }, "Global Media Tone"),
              el("strong", { class: "v2-macro-val" }, Number.isFinite(avgTone) ? avgTone.toFixed(2) : "—"),
              el("small", { class: Number.isFinite(avgTone) && avgTone < -1.5 ? "down" : "" }, Number.isFinite(avgTone) && avgTone < -1.5 ? "Elevated tension" : "Baseline"),
            ]),
          ]),
          miniPulse ? el("div", { class: "v3-mini-pulse" }, [el("span", { class: "v2-sub-kicker" }, "Last 12h activity (click to open map)"), miniPulse]) : null,
        ]),
      ]),
    ]);
    wrap.append(geoDesk);
  }

  // =========================================================================
  // DESK 3: EARTH, SEISMIC & PHYSICAL HAZARDS (Completely separate from Markets!)
  // =========================================================================
  if (activeDesk === "all" || activeDesk === "earth") {
    const allAlerts = unifyHazardAlerts((digest?.alerts || []).map((a) => ({ ...a }))).map((a) => ({ ...a, _rank: rankAlert(a) }));
    allAlerts.sort((a, b) => b._rank.score - a._rank.score);

    const kindCounts = { all: allAlerts.length };
    for (const a of allAlerts) {
      const k = String(a.kind || "other").toLowerCase();
      kindCounts[k] = (kindCounts[k] || 0) + 1;
      // A tsunami flag folded onto its quake still counts toward the Tsunami filter.
      if (k !== "tsunami_watch" && isTsunamiAlert(a)) kindCounts.tsunami_watch = (kindCounts.tsunami_watch || 0) + 1;
    }

    const visibleAlerts = alertFilter === "all"
      ? allAlerts
      : alertFilter === "tsunami_watch"
        ? allAlerts.filter((a) => isTsunamiAlert(a))
        : allAlerts.filter((a) => String(a.kind || "").toLowerCase() === alertFilter);

    const filterPills = el(
      "div",
      { class: "v3-hazard-filters", role: "group", "aria-label": "Physical hazard filter" },
      [
        ["all", `All (${kindCounts.all || 0})`],
        ["earthquake", `Quakes (${kindCounts.earthquake || 0})`],
        ["tsunami_watch", `Tsunami (${kindCounts.tsunami_watch || 0})`],
        ["weather", `Weather (${kindCounts.weather || 0})`],
        ["volcano", `Volcano (${kindCounts.volcano || 0})`],
        ["disaster", `Disasters (${kindCounts.disaster || 0})`],
      ]
        .filter(([id]) => id === "all" || (kindCounts[id] || 0) > 0)
        .map(([id, label]) =>
          el(
            "button",
            {
              type: "button",
              class: alertFilter === id ? "chip on" : "chip",
              onClick: () => onAlertFilter?.(id),
            },
            label,
          ),
        ),
    );

    const earthDesk = el("section", { class: "v3-desk v3-desk-earth", "data-desk": "earth" }, [
      el("header", { class: "v3-desk-head" }, [
        el("div", { class: "v3-desk-title-row" }, [
          el("span", { class: "v3-desk-dot is-danger" }),
          el("h2", {}, "Earth, Seismic & Physical Hazards"),
          el("span", { class: "v2-pill is-danger" }, `${allAlerts.length} active alerts`),
        ]),
        el("button", { type: "button", class: "v2-link-btn", onClick: () => onJumpView?.("map") }, "Inspect Hazards on World Map →"),
      ]),
      el("article", { class: "v2-bento-card" }, [
        filterPills,
        visibleAlerts.length
          ? el(
              "ul",
              { class: "v2-alert-list v3-alert-grid" },
              visibleAlerts.slice(0, 8).map((alert) => {
                const b = alertSeverityBadge(alert);
                return el("li", {}, [
                  el(
                    "button",
                    {
                      type: "button",
                      class: "v2-alert-row",
                      onClick: () =>
                        onInspect?.({
                          title: alert.title,
                          category: "Earth & Physical Hazards",
                          kind: alert.kind,
                          badge: b.text,
                          tone: b.tone === "is-danger" ? "danger" : "accent",
                          url: alert.url,
                          rank: alert._rank,
                          summary: `Active ${String(alert.kind || "alert").replace(/_/g, " ")} reported in the current 15-minute Mushroom slice.`,
                          metrics: {
                            kind: alert.kind,
                            severity: alert.severity ?? "Active",
                          },
                          raw: alert,
                        }),
                    },
                    [
                      renderRankBadge(alert._rank),
                      renderBadgeStrip(buildIntelligenceProfile(alert, cohortCtx), { maxPrimary: 1, maxSecondary: 1, onBadgeClick: onBadgeFilter }),
                      isTsunamiAlert(alert) && String(alert.kind || "").toLowerCase() !== "tsunami_watch"
                        ? el("span", { class: "v3-alert-tsunami", title: "USGS tsunami flag set for this earthquake" }, "Tsunami flag")
                        : null,
                      el("span", { class: "v2-alert-title" }, alert.title),
                      el("span", { class: "v2-row-arrow", "aria-hidden": "true" }, "›"),
                    ],
                  ),
                ]);
              }),
            )
          : el("p", { class: "muted" }, "No active alerts match this hazard filter."),
      ]),
    ]);
    wrap.append(earthDesk);
  }

  return wrap;
}
