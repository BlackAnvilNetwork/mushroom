// Mushroom v2 Bento Executive Briefing Hero + Sparkline Market Ticker Strip.
// Surfaces analyze() regime, analyst notes, digest alerts, yield curve, venue basis,
// DeFi concentration, narrative clusters, and 24h GDELT telemetry right at the top.

import { renderDeltaBar, renderRegimeGaugeSvg, renderSparklineSvg } from "./sparklines.js";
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

export function renderObservatoryHero({
  book,
  digest,
  boardSeries,
  windowIndex,
  dayRollup,
  onInspect,
  onInspectSignal,
  onJumpView,
}) {
  const wrap = el("section", { class: "v2-hero", "aria-label": "Executive intelligence briefing" });

  // --- CARD A: Market Regime & Executive Lead ---
  const regimeScore = book?.regime?.score ?? digest?.analysis?.regime?.score ?? 50;
  const regimeLabel = book?.regime?.label ?? digest?.analysis?.regime?.label ?? "Neutral";
  const regimeParts = book?.regime?.parts?.length ? book.regime.parts : (digest?.analysis?.regime?.parts || []);
  const leadText =
    digest?.briefing?.what_changed ||
    book?.lead ||
    digest?.headline ||
    "Live public-data intelligence across markets, geopolitics, earth hazards, and technology.";
  const actions = (book?.actions?.length ? book.actions : digest?.analysis?.actions) || [];
  const humanBullets = digest?.briefing?.tell_a_human || [];

  const cardRegime = el("article", { class: "v2-bento-card v2-card-regime" }, [
    el("header", { class: "v2-card-head" }, [
      el("span", { class: "v2-kicker" }, "Market Regime"),
      el(
        "span",
        {
          class: `v2-pill ${regimeScore <= 38 ? "is-danger" : regimeScore >= 62 ? "is-good" : "is-accent"}`,
        },
        regimeLabel,
      ),
    ]),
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
    actions.length || humanBullets.length
      ? el("details", { class: "v2-desk-notes" }, [
          el("summary", {}, `Analyst desk notes (${actions.length + humanBullets.length})`),
          el(
            "ul",
            {},
            [...humanBullets.slice(0, 4), ...actions.slice(0, 3)].map((line) => el("li", {}, line)),
          ),
        ])
      : null,
  ]);

  // --- CARD B: Live Alerts & Hazard Triage ---
  const alerts = (digest?.alerts || []).slice(0, 8);
  const cardAlerts = el("article", { class: "v2-bento-card v2-card-alerts" }, [
    el("header", { class: "v2-card-head" }, [
      el("span", { class: "v2-kicker" }, "Active Hazards & Alerts"),
      el("span", { class: "v2-pill is-danger" }, `${digest?.alerts?.length || 0} live`),
    ]),
    alerts.length
      ? el(
          "ul",
          { class: "v2-alert-list" },
          alerts.slice(0, 5).map((alert) => {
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
                      category: "Active Hazard",
                      kind: alert.kind,
                      badge: b.text,
                      tone: b.tone === "is-danger" ? "danger" : "accent",
                      url: alert.url,
                      summary: `Active ${String(alert.kind || "alert").replace(/_/g, " ")} reported in the current 15-minute Mushroom slice.`,
                      metrics: {
                        kind: alert.kind,
                        severity: alert.severity ?? "Active",
                      },
                      raw: alert,
                    }),
                },
                [
                  el("span", { class: `v2-alert-tag ${b.tone}` }, b.text),
                  el("span", { class: "v2-alert-title" }, alert.title),
                  el("span", { class: "v2-row-arrow", "aria-hidden": "true" }, "›"),
                ],
              ),
            ]);
          }),
        )
      : el("p", { class: "v2-muted" }, "No severe physical alerts in this 15-minute slice."),
    el("footer", { class: "v2-card-foot" }, [
      el(
        "button",
        {
          type: "button",
          class: "v2-link-btn",
          onClick: () => onJumpView?.("map"),
        },
        "Inspect on World Map →",
      ),
    ]),
  ]);

  // --- CARD C: Macro Telemetry & Narrative Clusters ---
  const curve = (book?.curve?.bill != null ? book.curve : digest?.analysis?.curve) || null;
  const venues = (book?.venues?.length ? book.venues : digest?.analysis?.venues) || [];
  const defi = book?.defi || digest?.analysis?.defi || null;
  const clusters = (book?.clusters?.length ? book.clusters : digest?.analysis?.clusters) || [];
  const totalGdelt = dayRollup?.total_events || windowIndex?.total_events || null;
  const avgTone = dayRollup?.tone_avg;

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
  if (macroTiles.length < 3 && (book?.dominance || digest?.analysis?.dominance)) {
    const dom = Number(book?.dominance ?? digest?.analysis?.dominance);
    const gCap = Number(book?.globalCap ?? digest?.analysis?.globalCap);
    macroTiles.push({
      label: "Crypto Cap & Dom",
      value: `BTC ${dom.toFixed(1)}%`,
      sub: Number.isFinite(gCap) && gCap > 0 ? `Cap ${fmtUsd(gCap)}` : "Global market",
      tone: "neutral",
    });
  }
  if (totalGdelt) {
    macroTiles.push({
      label: "24h GDELT Pulse",
      value: `${(totalGdelt / 1000).toFixed(1)}k events`,
      sub: Number.isFinite(avgTone) ? `Avg tone ${avgTone.toFixed(2)}` : `${windowIndex?.window_count || 93} windows`,
      tone: Number.isFinite(avgTone) && avgTone < -1.5 ? "down" : "neutral",
    });
  }

  const cardMacro = el("article", { class: "v2-bento-card v2-card-macro" }, [
    el("header", { class: "v2-card-head" }, [
      el("span", { class: "v2-kicker" }, "Macro & Narrative Pulse"),
      el("span", { class: "v2-pill is-info" }, `${clusters.length} clusters`),
    ]),
    macroTiles.length
      ? el(
          "div",
          { class: "v2-macro-grid" },
          macroTiles.slice(0, 4).map((t) =>
            el("div", { class: "v2-macro-tile" }, [
              el("span", { class: "v2-macro-label" }, t.label),
              el("strong", { class: "v2-macro-val" }, t.value),
              el("small", { class: t.tone === "down" ? "down" : t.tone === "up" ? "up" : "" }, t.sub),
            ]),
          ),
        )
      : null,
    clusters.length
      ? el("div", { class: "v2-clusters" }, [
          el("div", { class: "v2-sub-kicker" }, "Cross-source narratives"),
          ...clusters.slice(0, 2).map((c) =>
            el(
              "button",
              {
                type: "button",
                class: "v2-cluster-row",
                onClick: () =>
                  onInspect?.({
                    title: c.label,
                    category: "Narrative Cluster",
                    badge: `${c.count} sources`,
                    kind: c.channel || "Cross-source",
                    tone: "info",
                    summary: `Repeated across ${c.count} independent outlets (${(c.sources || []).join(", ")}). Transmission channel: ${c.channel || "General"}.`,
                    metrics: {
                      outlets: c.count,
                      channel: c.channel || "—",
                      books: c.books || "—",
                      sources: (c.sources || []).slice(0, 4).join(", "),
                    },
                    raw: c,
                  }),
              },
              [
                el("span", { class: "v2-cluster-title" }, c.label),
                el("span", { class: "v2-cluster-meta" }, [
                  el("b", {}, `${c.count}×`),
                  c.channel ? el("em", {}, c.channel) : null,
                ]),
              ],
            ),
          ),
        ])
      : null,
  ]);

  wrap.append(el("div", { class: "v2-bento-grid" }, [cardRegime, cardAlerts, cardMacro]));

  // --- TIER 2: Sparkline Market Ticker Strip ---
  const tapeItems = (book?.tape || []).filter((row) => row && row.metrics?.price_usd != null).slice(0, 8);
  if (tapeItems.length) {
    const strip = el("div", { class: "v2-ticker-strip", role: "region", "aria-label": "Live market ticker" });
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

      strip.append(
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
    wrap.append(strip);
  }

  return wrap;
}
