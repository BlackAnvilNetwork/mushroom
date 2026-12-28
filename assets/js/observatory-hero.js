// Mushroom v3 Content-Aware Domain Desks (Observatory Landing).
// Keeps related data types together:
//   Desk 1: Markets & Crypto (Regime + Macro/DeFi/Basis + Sparkline Ticker)
//   Desk 2: Geopolitics & Narratives (Cross-Source Clusters + 24h GDELT Global Pulse)
//   Desk 3: Earth & Physical Hazards (Active Quakes/Tsunami/Weather/Volcano with kind filters)

import { rankAlert, renderRankBadge } from "./ranking.js";
import { triggerRecalc } from "./live-motion.js";
import { buildIntelligenceProfile, renderBadgeStrip } from "./intelligence-badges.js";
import { countMarketBackedSignals, selectLiveGeopoliticsItems, selectMarketBackedArticles } from "./observatory-live-select.js";
import { renderDeltaBar, renderGdeltPulseSvg, renderRegimeGaugeSvg, renderSparklineSvg } from "./sparklines.js";
import { mountSignalMarketStrip } from "./prediction-markets-ui.js";
import { createShareButton } from "./share-studio.js";
import { fmtAge, fmtPct, fmtUsd } from "./util.js";


// ---------------------------------------------------------------------------
// Lazy below-the-fold Observatory sections.
// Sections below the 3D Attention Arena are not built on initial "All Desks"
// landing; a placeholder shell is observed and hydrated when it nears the
// viewport. Mounted state survives live-data re-renders so refreshes update
// already-mounted sections in place and never build unmounted ones.
// ---------------------------------------------------------------------------
export const mountedObservatorySections = new Set();
const lazySectionBuilders = new Map();
let lazySectionObserver = null;

export function isObservatorySectionMounted(id) {
  return mountedObservatorySections.has(id);
}

export function markObservatorySectionMounted(id) {
  mountedObservatorySections.add(id);
}

export function disconnectObservatoryLazyObserver() {
  if (lazySectionObserver) {
    lazySectionObserver.disconnect();
    lazySectionObserver = null;
  }
}

export function createObservatoryLazyPlaceholder(id, label, extraClass = "") {
  return el(
    "section",
    {
      class: `msh-lazy-section${extraClass ? " " + extraClass : ""}`,
      "data-lazy-section": id,
      "aria-label": label,
      "aria-busy": "true",
    },
    [
      el("span", { class: "msh-lazy-title" }, label),
      el("span", { class: "msh-lazy-line", "aria-hidden": "true" }),
      el("span", { class: "msh-lazy-status" }, `Loading ${label}…`),
    ],
  );
}

function mountObservatoryLazySection(placeholder) {
  const id = placeholder?.dataset?.lazySection;
  if (!id) return;
  mountedObservatorySections.add(id);
  lazySectionObserver?.unobserve(placeholder);
  if (!placeholder.isConnected) return;
  const build = lazySectionBuilders.get(id);
  lazySectionBuilders.delete(id);
  let node = null;
  try {
    node = build ? build() : null;
  } catch (error) {
    console.error("Observatory lazy section failed to mount", id, error);
  }
  if (!placeholder.isConnected) return;
  if (!node) {
    placeholder.remove();
  } else if (Array.isArray(node)) {
    placeholder.replaceWith(...node);
  } else {
    placeholder.replaceWith(node);
  }
  if (id === "world") {
    document.dispatchEvent(new CustomEvent("mushroom:lazy-world-mounted"));
  }
}

export function registerObservatoryLazyBuilder(id, build) {
  lazySectionBuilders.set(id, build);
}

export function placeObservatoryLazySection(wrap, id, label, build, extraClass = "") {
  if (mountedObservatorySections.has(id) || typeof IntersectionObserver !== "function") {
    mountedObservatorySections.add(id);
    const node = build();
    if (Array.isArray(node)) wrap.append(...node.filter(Boolean));
    else if (node) wrap.append(node);
    return null;
  }
  lazySectionBuilders.set(id, build);
  const ph = createObservatoryLazyPlaceholder(id, label, extraClass);
  wrap.append(ph);
  return ph;
}

export function observeObservatoryLazySections(root = document) {
  if (typeof IntersectionObserver !== "function" || typeof document === "undefined") return;
  const placeholders = [...(root.querySelectorAll?.(".msh-lazy-section[data-lazy-section]") || [])];
  if (!placeholders.length) return;
  if (!lazySectionObserver) {
    lazySectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) mountObservatoryLazySection(entry.target);
        }
      },
      { rootMargin: "450px 0px" },
    );
  }
  for (const ph of placeholders) lazySectionObserver.observe(ph);
}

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
  disconnectObservatoryLazyObserver();
  lazySectionBuilders.clear();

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
          onClick: () => {
            const t0 = performance.now();
            onDeskChange?.(id);
            requestAnimationFrame(() => triggerRecalc({ label: `Desk · ${label}`, durationMs: performance.now() - t0, settleSelector: "section.v3-desk, article.v3-mb-card" }));
          },
        },
        label,
      ),
    ),
  );
  wrap.append(deskNav);

  // =========================================================================
  // CENTERPIECE: ATTENTION BATTLE ROYALE (3D THREE.JS DATA PVP ARENA)
  // =========================================================================
  if (activeDesk === "all") {
    const arenaClusters = (book?.clusters?.length ? book.clusters : digest?.analysis?.clusters) || [];
    // Instant stage: the placeholder paints the arena's twilight oil-rig backdrop
    // from frame 0 (no loading text) and crossfades into the live arena.
    const arenaPlaceholder = el("section", {
      class: "vi-arena-lazy-host",
      "aria-label": "3D Attention Battle Arena",
    });
    const rigPlaceholder = el("div", { class: "vi-rig-lazy-host", style: "min-height:1px" });
    wrap.append(arenaPlaceholder);
    wrap.append(rigPlaceholder);

    // Kick off the arena module downloads immediately, even before the wrap is attached.
    const arenaModules = Promise.all([import("./arena-3d.js"), import("./ribbon-rig-stage.js")]);
    arenaModules.catch(() => {});
    const hydrateArena3d = (attempt = 0) => {
      if (!arenaPlaceholder.isConnected) {
        // Detached after a re-render: give up. Not yet attached: retry shortly.
        if (attempt < 20 && !arenaPlaceholder.closest("body") && arenaPlaceholder.parentNode) {
          setTimeout(() => hydrateArena3d(attempt + 1), 16);
        }
        return;
      }
      arenaModules
        .then(([{ renderAttentionArenaSection }, { renderRibbonRigStageSection }]) => {
          if (!arenaPlaceholder.isConnected || arenaPlaceholder.dataset.mounted === "1") return;
          arenaPlaceholder.dataset.mounted = "1";
          const arenaSection = renderAttentionArenaSection({
            signals,
            clusters: arenaClusters,
            marketIndex,
            getSignalMarketMatch,
            nowMs,
            onInspectSignal,
          });
          let sheenRaf = 0;
          arenaSection.addEventListener("pointermove", (e) => {
            if (sheenRaf) return;
            sheenRaf = requestAnimationFrame(() => {
              sheenRaf = 0;
              const rect = arenaSection.getBoundingClientRect();
              if (rect.width && rect.height) {
                arenaSection.style.setProperty("--mx", (((e.clientX - rect.left) / rect.width) * 100).toFixed(1) + "%");
                arenaSection.style.setProperty("--my", (((e.clientY - rect.top) / rect.height) * 100).toFixed(1) + "%");
              }
            });
          }, { passive: true });
          // Crossfade: mount the live arena transparent beneath the instant-stage
          // backdrop, then fade it in (~180ms) once its first frame has painted.
          arenaSection.classList.add("vi-arena-crossfade");
          arenaPlaceholder.before(arenaSection);
          const cover = arenaPlaceholder;
          cover.classList.add("is-crossfade-cover");
          cover.style.top = arenaSection.offsetTop + "px";
          cover.style.left = arenaSection.offsetLeft + "px";
          cover.style.width = arenaSection.offsetWidth + "px";
          cover.style.height = arenaSection.offsetHeight + "px";
          if (rigPlaceholder.isConnected) {
            rigPlaceholder.replaceWith(renderRibbonRigStageSection());
          }
          let revealed = false;
          const reveal = () => {
            if (revealed) return;
            revealed = true;
            arenaSection.classList.add("is-live");
            cover.classList.add("is-fading-out");
            setTimeout(() => {
              cover.remove();
              arenaSection.classList.remove("vi-arena-crossfade", "is-live");
            }, 240);
          };
          requestAnimationFrame(() => requestAnimationFrame(reveal));
          setTimeout(reveal, 400);
        })
        .catch(() => {
          arenaPlaceholder.classList.add("is-unavailable");
        });
    };

    // The arena is the above-the-fold hero: start loading it immediately (no
    // IntersectionObserver delay). The wrap is attached synchronously by render(),
    // so wait a microtask for connection before swapping in the live section.
    queueMicrotask(() => hydrateArena3d());
  }

  // =========================================================================
  // DESK 1: MARKETS & CRYPTO (Regime + Macro/DeFi/Basis + Sparkline Ticker)
  // =========================================================================
  const buildMarketsDesk = () => {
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
        viz: { kind: "bidir", pct: Math.min(50, Math.abs(spread) / 2.5), dir: spread > 0 ? "left" : "right" },
      });
    }
    if (venues.length >= 2) {
      const sortedV = [...venues].sort((a, b) => (a.bps || 0) - (b.bps || 0));
      const low = sortedV[0];
      const high = sortedV[sortedV.length - 1];
      const basisBp = (high.bps || 0) - (low.bps || 0);
      macroTiles.push({
        label: "BTC Venue Basis",
        value: `${basisBp.toFixed(1)} bp`,
        sub: `${low.name} vs ${high.name}`,
        tone: "neutral",
        viz: { kind: "bidir", pct: Math.min(48, Math.max(8, Math.abs(basisBp) * 3.2)), dir: basisBp >= 0 ? "right" : "left" },
      });
    }
    if (defi?.top) {
      const defiPct = Math.round((defi.topShare || 0) * 100);
      macroTiles.push({
        label: "DeFi Concentration",
        value: `${defi.top.name} ${defiPct}%`,
        sub: defi.stableNow ? `Stables ${fmtUsd(defi.stableNow)}` : `HHI ${(defi.hhi || 0).toFixed(2)}`,
        tone: "neutral",
        viz: { kind: "bar", pct: Math.max(5, Math.min(100, defiPct)), tone: "is-info" },
      });
    }
    if (Number.isFinite(dom) && dom > 0) {
      macroTiles.push({
        label: "Crypto Cap & Dominance",
        value: `BTC ${dom.toFixed(1)}%`,
        sub: Number.isFinite(gCap) && gCap > 0 ? `${fmtUsd(gCap)} (${Number.isFinite(gChg) ? fmtPct(gChg) : "—"})` : "Global cap",
        tone: Number.isFinite(gChg) && gChg < 0 ? "down" : "up",
        viz: { kind: "bar", pct: Math.max(10, Math.min(95, dom)), tone: Number.isFinite(gChg) && gChg < 0 ? "is-danger" : "is-good" },
      });
    }
    if (macroTiles.length < 4 && (book?.fear != null || digest?.analysis?.fear != null)) {
      const fear = book?.fear ?? digest?.analysis?.fear;
      macroTiles.push({
        label: "Crypto Fear & Greed",
        value: `${fear} / 100`,
        sub: book?.fearLabel || digest?.analysis?.fearLabel || "Sentiment",
        tone: fear <= 25 ? "down" : fear >= 70 ? "up" : "neutral",
        viz: { kind: "spectrum", pct: Math.max(2, Math.min(98, Number(fear) || 50)) },
      });
    }

    const tapeItems = (book?.tape || []).filter((row) => row && row.metrics?.price_usd != null).slice(0, 8);
    const validChgs = tapeItems.map((c) => ({ sym: c.metrics.symbol || c.title, chg: Number(c.metrics.change_pct) })).filter((x) => Number.isFinite(x.chg));
    const maxAbsChg = Math.max(1, ...validChgs.map((x) => Math.abs(x.chg)));
    const sortedChgs = [...validChgs].sort((a, b) => b.chg - a.chg);
    const topWinner = sortedChgs[0] || null;
    const topLoser = sortedChgs.length > 1 ? sortedChgs[sortedChgs.length - 1] : null;
    const upCoins = validChgs.filter((x) => x.chg >= 0).length;
    const downCoins = validChgs.length - upCoins;
    const upPct = validChgs.length ? Math.round((upCoins / validChgs.length) * 100) : 50;

    // Winners vs Losers Tug-of-War Strip
    const tugStrip = validChgs.length
      ? el("div", { class: "vi-tug-strip", "aria-label": "Market winners vs losers breadth tug of war" }, [
          topWinner
            ? el("span", { class: "vi-tug-callout is-win" }, [
                el("em", {}, "Leader"),
                el("strong", {}, topWinner.sym),
                el("b", {}, fmtPct(topWinner.chg) + " ▲"),
              ])
            : el("span", {}),
          el("div", { class: "vi-tug-bar-wrap" }, [
            el("div", { class: "vi-tug-labels" }, [
              el("span", { class: "up" }, upCoins + " Advancing (" + upPct + "%)"),
              el("span", {}, "Market Breadth"),
              el("span", { class: "down" }, downCoins + " Declining (" + (100 - upPct) + "%)"),
            ]),
            el("div", { class: "vi-tug-track" }, [
              el("span", { class: "vi-tug-seg-up", style: "width:" + upPct + "%" }),
              el("span", { class: "vi-tug-seg-down", style: "width:" + (100 - upPct) + "%" }),
            ]),
          ]),
          topLoser
            ? el("span", { class: "vi-tug-callout is-lose" }, [
                el("em", {}, "Laggard"),
                el("strong", {}, topLoser.sym),
                el("b", {}, fmtPct(topLoser.chg) + " ▼"),
              ])
            : el("span", {}),
        ])
      : null;

    const tickerStrip = el("div", { class: "v2-ticker-strip", role: "region", "aria-label": "Live crypto market ticker" });
    for (const coin of tapeItems) {
      const sym = coin.metrics.symbol || coin.title;
      const change = Number(coin.metrics.change_pct);
      const isUp = Number.isFinite(change) ? change >= 0 : true;
      const isLeader = topWinner && sym === topWinner.sym && topWinner.chg > 0;
      const isLaggard = topLoser && sym === topLoser.sym && topLoser.chg < 0;
      const barPct = Number.isFinite(change) ? Math.max(8, Math.min(100, Math.round((Math.abs(change) / maxAbsChg) * 100))) : 0;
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
              el("span", { class: "v2-ticker-sym" }, [
                sym,
                isLeader ? el("span", { class: "vi-ticker-tag is-leader" }, "LEADER") : null,
                isLaggard ? el("span", { class: "vi-ticker-tag is-laggard" }, "LAGGARD") : null,
              ]),
              el("span", { class: `v2-ticker-chg ${isUp ? "up" : "down"}`, "data-lm-key": `ticker-chg-${sym}` }, Number.isFinite(change) ? fmtPct(change) : "—"),
            ]),
            el("div", { class: "v2-ticker-bot" }, [
              el("strong", { class: "v2-ticker-price", "data-lm-key": `ticker-price-${sym}` }, fmtUsd(coin.metrics.price_usd)),
              spark,
            ]),
            barPct ? el("span", { class: `vi-ticker-bar ${isUp ? "up" : "down"}`, style: `width:${barPct}%` }) : null,
          ],
        ),
      );
    }

    // 3D Three.js Live Market Regime & Liquidity Field container
    const regime3dHost = el("div", { class: "vi-regime-stage", "aria-label": "3D Market Regime and Liquidity Field" });
    const regimeOpts = {
      score: regimeScore,
      label: regimeLabel,
      coins: tapeItems.map((c) => ({
        symbol: c.metrics.symbol || c.title,
        change: Number(c.metrics.change_pct || 0),
        price: Number(c.metrics.price_usd || 0),
      })),
      dominance: dom,
    };
    const hydrateRegime3d = () => {
      if (!regime3dHost.isConnected) return;
      import("./three-visuals.js")
        .then(({ mountMarketRegimeScene }) => {
          if (regime3dHost.isConnected) mountMarketRegimeScene(regime3dHost, regimeOpts);
        })
        .catch(() => {});
    };
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(hydrateRegime3d, { timeout: 500 });
    } else {
      setTimeout(hydrateRegime3d, 100);
    }

    const renderMacroViz = (viz) => {
      if (!viz) return null;
      if (viz.kind === "spectrum") {
        return el("div", { class: "vi-micro-spectrum" }, [
          el("span", { class: "vi-micro-needle", style: "left:" + viz.pct + "%" }),
        ]);
      }
      if (viz.kind === "bidir") {
        const leftStyle = viz.dir === "left" ? "right:50%;width:" + viz.pct + "%;background:var(--vi-danger)" : "left:50%;width:" + viz.pct + "%;background:var(--vi-good)";
        return el("div", { class: "vi-micro-bidir" }, [
          el("span", { class: "vi-micro-bidir-fill", style: leftStyle }),
        ]);
      }
      return el("div", { class: "vi-micro-bar" }, [
        el("div", { class: "vi-micro-fill " + (viz.tone || ""), style: "width:" + viz.pct + "%" }),
      ]);
    };

    const marketsDesk = el("section", { class: "v3-desk v3-desk-markets", "data-desk": "markets" }, [
      el("header", { class: "v3-desk-head" }, [
        el("div", { class: "v3-desk-title-row" }, [
          el("span", { class: "v3-desk-dot is-accent" }),
          el("h2", {}, "Markets & Crypto Desk"),
          el("span", { class: `v2-pill ${regimeScore <= 38 ? "is-danger" : regimeScore >= 62 ? "is-good" : "is-accent"}`, "data-lm-key": "obs-regime-score" }, `Regime ${Math.round(regimeScore)}/100 · ${regimeLabel}`),
        ]),
        el("button", { type: "button", class: "v2-link-btn", onClick: () => onOpenTop100?.() }, "Open Top 100 Cryptos →"),
      ]),
      el("div", { class: "v3-markets-grid" }, [
        el("article", { class: "v2-bento-card v2-card-regime" }, [
          el("div", { class: "v2-regime-main" }, [
            regime3dHost,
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
                el("strong", { class: "v2-macro-val", "data-lm-key": `macro-${t.label}` }, t.value),
                el("small", { class: t.tone === "down" ? "down" : t.tone === "up" ? "up" : "" }, t.sub),
                renderMacroViz(t.viz),
              ]),
            ),
          ),
        ]),
      ]),
      tugStrip,
      tapeItems.length ? tickerStrip : null,
    ]);
    return marketsDesk;
  }

  // =========================================================================
  // DESK 1B: ARTICLES WITH RELATED MARKETS (Polymarket & Kalshi)
  // =========================================================================
  const buildRelatedMarketsDesk = () => {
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
            const marketStrip = mountSignalMarketStrip(signal, match);

            return el(
              "article",
              {
                class: "v2-bento-card v3-mb-card",
                role: "button",
                tabIndex: "0",
                onClick: (event) => {
                  if (event.target?.closest?.(".pm-strip a, .pm-strip button, .msh-share-btn")) return;
                  onInspectSignal?.(signal);
                },
                onKeydown: (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    if (event.target?.closest?.(".pm-strip a, .pm-strip button")) return;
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
                  el("div", { class: "msh-card-foot-actions" }, [
                    el("span", { class: "v3-mb-card-meta" }, `${signal.source || signal.sourceId || "Live"} · ${fmtAge(signal.timestamp, nowMs)}`),
                    createShareButton(signal, { compact: true, title: `Share "${signal.title}"` }),
                  ]),
                ]),
                el("h3", { class: "v3-mb-title" }, signal.title),
                marketStrip,
              ],
            );
          }),
        ),
      ]);
      return mbDesk;
    }
    return null;
  }

  // =========================================================================
  // DESK 2: GEOPOLITICS, NEWS & NARRATIVES (Live Decayed Signal Rank + GDELT)
  // =========================================================================
  const buildGeoDesk = () => {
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
                  const shareTarget = item.signal || {
                    id: item.id || `geo-${String(item.title || "").slice(0, 32)}`,
                    title: item.title,
                    summary: item.summary,
                    category: "Geopolitics & Narratives",
                    categoryId: "geopolitics",
                    source: item.source || (item.isCluster ? `${item.count} sources` : "Mushroom"),
                    url: item.url,
                    timestamp: item.timestamp || null,
                    _rank: item.rank,
                  };
                  return el("div", { class: "msh-row-with-share" }, [
                    el(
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
                        item.isCluster
                          ? el("span", { class: "vi-cluster-meter" }, [
                              el("span", { class: "vi-cluster-bar" }, [
                                el("i", { style: "width:" + Math.min(100, Math.max(18, Math.round((Number(item.count) || 2) * 12))) + "%" }),
                              ]),
                              el("b", {}, `${item.count}×`),
                            ])
                          : el("em", {}, item.source),
                        ageStr ? el("span", { class: "v2-cluster-age" }, ageStr) : null,
                      ]),
                    ],
                  ),
                    createShareButton(shareTarget, { compact: true, title: `Share "${item.title}"` }),
                  ]);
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
    return geoDesk;
  }

  // =========================================================================
  // DESK 3: EARTH, SEISMIC & PHYSICAL HAZARDS (Completely separate from Markets!)
  // =========================================================================
  const buildEarthDesk = () => {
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
                return el("li", { class: "msh-row-with-share" }, [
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
                  createShareButton(
                    {
                      ...alert,
                      category: "Earth & Physical Hazards",
                      categoryId: "earth",
                      source: alert.source || "Hazard Monitor",
                    },
                    { compact: true, title: `Share "${alert.title}"` },
                  ),
                ]);
              }),
            )
          : el("p", { class: "muted" }, "No active alerts match this hazard filter."),
      ]),
    ]);
    return earthDesk;
  }


  // Desk sections: mounted only when their desk tab is selected.
  const lazyDesks = [
    ["markets", "Markets & Crypto Desk", buildMarketsDesk],
    ["related-markets", "Articles with Related Markets", buildRelatedMarketsDesk],
    ["geopolitics", "Geopolitics, News & Narratives", buildGeoDesk],
    ["earth", "Earth, Seismic & Physical Hazards", buildEarthDesk],
  ];
  for (const [id, label, build] of lazyDesks) {
    // "All Desks" is the 3D Attention Arena view: the desk sections live in their
    // desk tabs and are not stacked below the arena (they used to render on the
    // main page and then get hidden once the arena mounted).
    if (activeDesk === "all") continue;
    if (activeDesk !== id) continue;
    if (activeDesk !== "all") {
      // Desk filter selected: mount its section synchronously.
      mountedObservatorySections.add(id);
      const node = build();
      if (node) wrap.append(node);
      continue;
    }
    placeObservatoryLazySection(wrap, id, label, build);
  }
  observeObservatoryLazySections(wrap);
  return wrap;
}
