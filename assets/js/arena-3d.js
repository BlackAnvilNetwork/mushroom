/**
 * Mushroom Attention Battle Royale — Data-First Three.js 3D Combat Arena & Live Tactical HUD
 *
 * ZERO abstract shapes: every contender is a 3D Stacked Evidence-Bar Column whose 5 vertical
 * segments literally encode real measured intelligence components (Base Rank, Cross-Source
 * Corroboration, Polymarket/Kalshi Backing, Outlier/Velocity Surge, Conquest Absorption),
 * paired with a high-DPI 3D CanvasTexture Telemetry Plaque and projected 3D->2D Live Cards.
 *
 * Uses vendored local Three.js (assets/vendor/three.module.min.js) with Canvas2D fallback.
 */

import * as THREE from "../vendor/three.module.min.js";
import { createArenaSession, injectWave } from "./arena-engine.js";
import { mountSignalMarketStrip } from "./prediction-markets-ui.js";
import { emitEvent, triggerRecalc } from "./live-motion.js";
import { registerThreeDisposer, unregisterThreeDisposer } from "./three-visuals.js";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function prefersReducedMotion() {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

// Segment color palette — consistent across 3D bars, legend strip, and projected cards.
// Designed for maximum legibility on the deep-ink drafting stage in BOTH Dark & Light themes.
const SEG_COLORS = {
  base:     { hex: 0x647b96, css: "#7b93b0", label: "Base Rank" },
  cluster:  { hex: 0x38bdf8, css: "#38bdf8", label: "Cluster Outlets" },
  market:   { hex: 0xf59e0b, css: "#f59e0b", label: "Poly/Kalshi Odds" },
  surge:    { hex: 0x34d399, css: "#34d399", label: "Surge/Outlier" },
  conquest: { hex: 0xfde047, css: "#fde047", label: "Conquered PWR" },
};

const DESK_COLORS = {
  markets:     { hex: 0xf59e0b, css: "#f59e0b", short: "MKT" },
  macro:       { hex: 0xf59e0b, css: "#f59e0b", short: "MACRO" },
  geopolitics: { hex: 0x38bdf8, css: "#38bdf8", short: "GEO" },
  hazards:     { hex: 0xff7b61, css: "#ff7b61", short: "HAZ" },
  earth:       { hex: 0xff7b61, css: "#ff7b61", short: "EARTH" },
  tech:        { hex: 0x34d399, css: "#34d399", short: "TECH" },
  cyber:       { hex: 0x34d399, css: "#34d399", short: "CYBER" },
};

function deskInfo(desk) {
  return DESK_COLORS[desk] || DESK_COLORS.tech;
}

function createRenderer(w, h) {
  try {
    const r = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setSize(Math.max(1, w), Math.max(1, h), false);
    r.setClearColor(0x0d121a, 1);
    return r;
  } catch {
    return null;
  }
}

function truncate(str, max) {
  const s = String(str || "").trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

/**
 * Compute the 5 real-data stacked bar components for a contender.
 */
function computeSegments(c) {
  const base = Math.max(20, Number(c.basePower || 50));
  let cluster = 0;
  let market = 0;
  let surge = 0;
  for (const ev of c.unlockedEvidence || []) {
    const b = Number(ev.bonus || 0);
    if (ev.id === "cluster" || ev.id === "convergence") cluster += b;
    else if (ev.id === "market") market += b;
    else surge += b;
  }
  const conquest = Math.max(0, Number(c.conquestBonus || 0));
  return { base, cluster, market, surge, conquest };
}

/**
 * Extract compact real-world live telemetry string for a contender
 * (e.g. "6 outlets · POLY 21% YES -0.4¢" or "+4.5% 24h · M6.1").
 */
function extractLiveMetricText(c) {
  if (c.marketSummary) {
    const cl = (c.evidenceChips || []).find((ch) => /outlet/i.test(ch));
    return cl ? cl + " · " + c.marketSummary : c.marketSummary;
  }
  if (Array.isArray(c.evidenceChips) && c.evidenceChips.length) {
    return c.evidenceChips.slice(0, 2).join(" · ");
  }
  const parts = [];
  const ev = c.unlockedEvidence || [];
  const cl = ev.find((e) => e.id === "cluster");
  if (cl) {
    const m = String(cl.label || "").match(/×(\d+)/);
    parts.push(m ? m[1] + " outlets" : cl.label);
  }
  const topPm = c.pmMatch?.matches?.[0];
  if (topPm && topPm.market) {
    const venue = topPm.venue === "kalshi" ? "KALSHI" : "POLY";
    const pct = Math.round(Number(topPm.market.yesProb ?? 0) * 100);
    const deltaVal = topPm.market.change24h ?? topPm.market.delta24h ?? topPm.market.delta;
    let deltaStr = "";
    if (deltaVal != null && Number.isFinite(Number(deltaVal)) && Math.abs(Number(deltaVal)) >= 0.05) {
      const d = Number(deltaVal);
      deltaStr = (d > 0 ? " +" : " ") + d.toFixed(1) + "¢";
    }
    parts.push(venue + " " + pct + "% YES" + deltaStr);
  }
  const metrics = c.signal?.metrics || {};
  const chg = Number(metrics.change_pct ?? metrics.change_24h);
  if (Number.isFinite(chg) && Math.abs(chg) >= 0.1 && parts.length < 2) {
    parts.push((chg >= 0 ? "+" : "") + chg.toFixed(1) + "% 24h");
  }
  const mag = Number(metrics.magnitude);
  if (Number.isFinite(mag) && mag >= 3 && parts.length < 2) {
    parts.push("M" + mag.toFixed(1));
  }
  if (!parts.length) {
    parts.push(c.source || "Live Desk");
  }
  return parts.slice(0, 2).join(" · ");
}

/**
 * Build a human-readable, data-grounded "Why It Won" verdict for a clash.
 */
function buildClashVerdict(entry) {
  if (entry?.reason) {
    return entry.reason + " · " + entry.winnerPower + " vs " + entry.loserPower + " PWR";
  }
  const w = entry.winner;
  const l = entry.loser;
  const wEv = w.unlockedEvidence || [];
  const reasons = [];
  for (const e of wEv.slice(0, 2)) {
    if (e.id === "market" && w.pmMatch?.matches?.[0]?.market) {
      const pm = w.pmMatch.matches[0];
      const v = pm.venue === "kalshi" ? "Kalshi" : "Poly";
      const pct = Math.round(Number(pm.market.yesProb || 0) * 100);
      reasons.push(v + " " + pct + "% YES (+" + e.bonus + ")");
    } else {
      reasons.push(e.label + " (+" + e.bonus + ")");
    }
  }
  if (w.conquestBonus > 0 && reasons.length < 2) {
    reasons.push("Conquest +" + w.conquestBonus);
  }
  const loserDesc = (l.unlockedEvidence?.length || 0) === 0
    ? "1-source base signal"
    : l.unlockedEvidence.length + "-signal rival";
  const lead = reasons.length
    ? reasons.join(" + ") + " overpowered " + loserDesc
    : "Higher base rank (" + w.basePower + " vs " + l.basePower + ") overpowered " + loserDesc;
  return lead + " · " + entry.winnerPower + " vs " + entry.loserPower + " PWR";
}

/**
 * Create a crisp high-DPI CanvasTexture for a 3D Telemetry Plaque mounted above each column.
 */
function createPlaqueCanvas(c, role = null) {
  const W = 420;
  const H = 136;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const dk = deskInfo(c.desk);
  const isChamp = role === "champion";
  const isAttacker = role === "attacker";
  const isDefender = role === "defender";

  const accent = isChamp ? "#fde047" : isAttacker ? "#38bdf8" : isDefender ? "#ff7b61" : dk.css;
  const bg = isChamp
    ? "rgba(22, 19, 10, 0.92)"
    : isAttacker
      ? "rgba(10, 22, 34, 0.92)"
      : isDefender
        ? "rgba(32, 14, 14, 0.92)"
        : "rgba(12, 17, 25, 0.88)";

  // Rounded backdrop
  const r = 14;
  ctx.beginPath();
  ctx.moveTo(r, 2);
  ctx.lineTo(W - r, 2);
  ctx.quadraticCurveTo(W - 2, 2, W - 2, r);
  ctx.lineTo(W - 2, H - r);
  ctx.quadraticCurveTo(W - 2, H - 2, W - r, H - 2);
  ctx.lineTo(r, H - 2);
  ctx.quadraticCurveTo(2, H - 2, 2, H - r);
  ctx.lineTo(2, r);
  ctx.quadraticCurveTo(2, 2, r, 2);
  ctx.closePath();
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = isChamp || isAttacker || isDefender ? 3 : 1.8;
  ctx.strokeStyle = accent;
  ctx.stroke();

  // Left color stripe
  ctx.fillStyle = accent;
  ctx.fillRect(6, 12, 6, H - 24);

  // Top telemetry row: DESK + LV + PWR
  ctx.font = "700 18px 'IBM Plex Mono', ui-monospace, monospace";
  ctx.fillStyle = accent;
  const roleTag = isChamp ? "★ #1 " : isAttacker ? "⚔ ATK " : isDefender ? "🛡 DEF " : "";
  ctx.fillText(roleTag + dk.short + " · LV " + c.level, 22, 30);

  ctx.textAlign = "right";
  ctx.font = "700 22px 'IBM Plex Mono', ui-monospace, monospace";
  ctx.fillStyle = isChamp ? "#fde047" : "#f1f5f9";
  ctx.fillText(c.effectivePower + " PWR", W - 18, 31);
  ctx.textAlign = "left";

  // Headline (2 lines max, word wrapped)
  ctx.font = "600 20px 'Outfit', system-ui, sans-serif";
  ctx.fillStyle = "#f8fafc";
  const words = String(c.title || "").split(/\s+/);
  let line1 = "";
  let line2 = "";
  for (const w of words) {
    if ((line1 + " " + w).trim().length <= 32) {
      line1 = (line1 + " " + w).trim();
    } else if ((line2 + " " + w).trim().length <= 32) {
      line2 = (line2 + " " + w).trim();
    } else {
      line2 = line2.slice(0, 30).trimEnd() + "…";
      break;
    }
  }
  ctx.fillText(line1, 22, 64);
  if (line2) ctx.fillText(line2, 22, 90);

  // Bottom metric line
  ctx.font = "500 16px 'IBM Plex Mono', ui-monospace, monospace";
  ctx.fillStyle = "#94a3b8";
  const metricLine = truncate(extractLiveMetricText(c), 40);
  ctx.fillText(metricLine, 22, 120);

  return canvas;
}

/**
 * Create a flat floor-ring label CanvasTexture ("APEX ZONE >130 PWR", etc.)
 */
function createFloorLabelTexture(text, colorCss) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 512, 64);
    ctx.font = "700 24px 'IBM Plex Mono', ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = colorCss;
    ctx.fillText(text, 256, 32);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const persistedSessions = new Map();
let persistedDeskFilter = "all";
let persistedAutoBattle = true;

export function renderAttentionArenaSection({
  signals = [],
  clusters = [],
  marketIndex = null,
  getSignalMarketMatch = null,
  nowMs = Date.now(),
  onInspectSignal = null,
} = {}) {
  const section = el("section", {
    class: "vi-arena-section",
    "aria-label": "Attention Battle Royale 3D Arena",
  });

  let deskFilter = persistedDeskFilter;
  let autoBattle = persistedAutoBattle;
  const getOrCreateSession = (filter, forceNew = false) => {
    if (!forceNew && persistedSessions.has(filter)) {
      const existing = persistedSessions.get(filter);
      if (existing?.state?.contenders?.length >= 2) return existing;
    }
    const created = createArenaSession({
      signals,
      clusters,
      marketIndex,
      getSignalMarketMatch,
      nowMs,
      deskFilter: filter,
      maxContenders: 14,
    });
    persistedSessions.set(filter, created);
    return created;
  };
  let session = getOrCreateSession(deskFilter, false);

  // Top Header + Open Editorial Controls
  const statusPill = el("span", { class: "vi-arena-status" }, "");
  const btnAuto = el("button", { type: "button", class: "vi-arena-btn" + (autoBattle ? " is-on" : "") }, autoBattle ? "Auto-Battle: ON" : "Auto-Battle: OFF");
  const btnClash = el("button", { type: "button", class: "vi-arena-btn is-primary", "data-arena-clash": "1" }, "Trigger Clash ⚔");
  const btnReset = el("button", { type: "button", class: "vi-arena-btn" }, "Reset Royale");

  const filterDesks = [
    ["all", "All Signals"],
    ["markets", "Markets"],
    ["geopolitics", "Geopolitics"],
    ["market-backed", "Market-Backed"],
  ];
  const filterBtns = new Map();
  const filterRow = el("div", { class: "vi-arena-filters", role: "group", "aria-label": "Arena desk filter" });
  for (const [id, label] of filterDesks) {
    const b = el("button", {
      type: "button",
      class: "vi-arena-chip" + (id === deskFilter ? " is-active" : ""),
      "data-arena-filter": id,
    }, label);
    filterBtns.set(id, b);
    filterRow.append(b);
  }

  const head = el("header", { class: "vi-arena-head" }, [
    el("div", { class: "vi-arena-title-group" }, [
      el("div", { class: "vi-arena-kicker" }, [
        el("span", { class: "vi-live-dot", "aria-hidden": "true" }),
        "LIVE DATA PVP · SELF-PLAYING ATTENTION ROYALE",
      ]),
      el("h2", { class: "vi-arena-title" }, "Attention Battle Royale"),
      el("p", { class: "vi-arena-sub" }, "Every 3D column is a live signal stacked by real evidence (Base Rank + Cluster Outlets + Polymarket/Kalshi Odds + Surge + Conquests). Signals duel automatically for your attention."),
    ]),
    el("div", { class: "vi-arena-controls" }, [
      statusPill,
      btnClash,
      btnAuto,
      btnReset,
    ]),
  ]);
  section.append(head, filterRow);

  // =========================================================================
  // 3D ARENA VIEWPORT (Deep-Ink Drafting Stage + Broadcast Strip + Projected HUD)
  // =========================================================================
  const viewport = el("div", { class: "vi-arena-viewport" });
  const stageHost = el("div", { class: "vi-arena-stage", "aria-label": "3D Stacked Evidence Attention Battle Royale Viewport" });

  // Top "HEAD-TO-HEAD DATA DUEL" Broadcast Strip
  const duelStrip = el("div", { class: "vi-duel-broadcast", "aria-live": "polite" });

  // Projected 3D->2D Live Intelligence Cards + Combat Popups Overlay
  const cardsLayer = el("div", { class: "vi-arena-cards-layer" });
  const popupLayer = el("div", { class: "vi-arena-popups-layer", "aria-hidden": "true" });

  // Bottom Data Legend Strip inside the arena corner/footer
  const legendStrip = el("div", { class: "vi-arena-legend", "aria-label": "3D stacked bar segment legend" }, [
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.base.css }), "Base Rank"]),
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.cluster.css }), "Cluster Outlets"]),
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.market.css }), "Poly/Kalshi Odds"]),
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.surge.css }), "Surge/Outlier"]),
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.conquest.css }), "Conquered PWR"]),
    el("span", { class: "vi-legend-hint" }, "Drag to orbit · Hover column for details · Click to inspect"),
  ]);

  viewport.append(stageHost, duelStrip, cardsLayer, popupLayer, legendStrip);
  section.append(viewport);

  // =========================================================================
  // OPEN EDITORIAL TACTICAL DECK BELOW THE 3D STAGE
  // =========================================================================
  const deck = el("div", { class: "vi-arena-deck" });
  const champCol = el("div", { class: "vi-arena-col vi-arena-champ-col" });
  const contendersCol = el("div", { class: "vi-arena-col vi-arena-contenders-col" });
  const logCol = el("div", { class: "vi-arena-col vi-arena-log-col" });
  deck.append(champCol, contendersCol, logCol);
  section.append(deck);

  // =========================================================================
  // DUEL BROADCAST & DECK RENDERERS
  // =========================================================================
  let activeClash = null; // { entry, phase, phaseElapsed, totalElapsed, attackerId, defenderId, winnerId, loserId }
  let hoveredId = null;

  function renderDuelBroadcast(entry, phaseLabel) {
    duelStrip.replaceChildren();
    if (!entry) {
      const champ = session.getChampion();
      const alive = session.getAlive();
      duelStrip.append(
        el("div", { class: "vi-duel-idle" }, [
          el("span", { class: "vi-duel-kicker" }, "⚡ ATTENTION ROYALE · LIVE"),
          el("span", { class: "vi-duel-idle-text" },
            champ
              ? "Reigning #1: [" + champ.levelTag + " · " + champ.effectivePower + " PWR] " + truncate(champ.title, 76) + " — " + alive.length + " contenders battling for attention"
              : "Initializing live intelligence contenders…"),
        ]),
      );
      return;
    }

    const a = session.state.contenders.find((x) => x.id === entry.attackerId) || entry.winner;
    const d = session.state.contenders.find((x) => x.id === entry.defenderId) || entry.loser;
    const leftWon = a.id === entry.winner.id;
    const aPwr = leftWon ? entry.winnerPower : entry.loserPower;
    const dPwr = leftWon ? entry.loserPower : entry.winnerPower;
    const total = Math.max(1, aPwr + dPwr);
    const aPct = Math.max(15, Math.min(85, Math.round((aPwr / total) * 100)));

    duelStrip.append(
      el("div", { class: "vi-duel-top" }, [
        el("div", { class: "vi-duel-fighter is-left" + (leftWon ? " is-victor" : " is-fallen") }, [
          el("span", { class: "vi-duel-badge" }, "LV " + a.level + " · " + aPwr + " PWR"),
          el("strong", { class: "vi-duel-headline" }, truncate(a.title, 54)),
        ]),
        el("div", { class: "vi-duel-vs-center" }, [
          el("span", { class: "vi-duel-phase" }, phaseLabel || "R" + entry.round + " CLASH"),
          el("span", { class: "vi-duel-vs" }, "⚡ VS ⚡"),
        ]),
        el("div", { class: "vi-duel-fighter is-right" + (!leftWon ? " is-victor" : " is-fallen") }, [
          el("strong", { class: "vi-duel-headline" }, truncate(d.title, 54)),
          el("span", { class: "vi-duel-badge" }, "LV " + d.level + " · " + dPwr + " PWR"),
        ]),
      ]),
      el("div", { class: "vi-duel-tug-track", "aria-label": "Duel power comparison" }, [
        el("span", { class: "vi-duel-tug-left" + (leftWon ? " is-win" : ""), style: "width:" + aPct + "%" }),
        el("span", { class: "vi-duel-tug-right" + (!leftWon ? " is-win" : ""), style: "width:" + (100 - aPct) + "%" }),
      ]),
      el("div", { class: "vi-duel-verdict" }, [
        el("span", { class: "vi-duel-verdict-tag" }, "WHY IT WON"),
        el("span", { class: "vi-duel-verdict-copy" }, buildClashVerdict(entry)),
      ]),
    );
  }

  function renderDeck() {
    const alive = session.getAlive().sort((a, b) => b.effectivePower - a.effectivePower);
    const total = session.state.contenders.length;
    const champ = session.getChampion();

    statusPill.textContent = "R" + session.state.round + " · " + alive.length + "/" + total + " ALIVE";

    // 1. Reigning Champion Column
    champCol.replaceChildren();
    if (champ) {
      const segs = computeSegments(champ);
      const champHead = el("div", { class: "vi-champ-head" }, [
        el("span", { class: "vi-champ-kicker" }, "★ REIGNING CHAMPION · #1 ATTENTION"),
        el("span", { class: "vi-lv-pill is-" + champ.levelTier }, "LV " + champ.level + " " + champ.levelTag + " · " + champ.effectivePower + " PWR"),
      ]);
      const champTitle = el("button", {
        type: "button",
        class: "vi-champ-title-btn",
        onClick: () => onInspectSignal?.(champ.signal),
      }, champ.title);

      const mathLine = el("div", { class: "vi-champ-math" }, [
        el("span", {}, "Base " + segs.base),
        segs.cluster ? el("span", { class: "is-cluster" }, "+" + segs.cluster + " Cluster") : null,
        segs.market ? el("span", { class: "is-market" }, "+" + segs.market + " Market") : null,
        segs.surge ? el("span", { class: "is-surge" }, "+" + segs.surge + " Surge") : null,
        segs.conquest ? el("span", { class: "is-conquest" }, "+" + segs.conquest + " Conquest") : null,
        el("span", { class: "is-terr" }, "· " + Math.round(champ.territory) + "% Territory · " + champ.conquests + " KO"),
      ]);

      // Stacked horizontal bar mirroring the 3D column segments
      const totP = Math.max(1, champ.effectivePower);
      const segBar = el("div", { class: "vi-seg-mini-bar", title: "Stacked evidence power breakdown" }, [
        el("span", { style: "width:" + ((segs.base / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.base.css }),
        segs.cluster ? el("span", { style: "width:" + ((segs.cluster / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.cluster.css }) : null,
        segs.market ? el("span", { style: "width:" + ((segs.market / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.market.css }) : null,
        segs.surge ? el("span", { style: "width:" + ((segs.surge / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.surge.css }) : null,
        segs.conquest ? el("span", { style: "width:" + ((segs.conquest / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.conquest.css }) : null,
      ]);

      const evTags = el("div", { class: "vi-ev-tags" },
        (champ.unlockedEvidence || []).map((e) =>
          el("span", { class: "vi-ev-tag is-" + (e.tone || "accent"), title: e.detail || "" }, "+" + e.bonus + " " + e.label),
        ),
      );

      champCol.append(champHead, champTitle, mathLine, segBar, evTags);

      // Preserve canonical bordered Polymarket/Kalshi strip if champion is market-backed
      if (champ.pmMatch?.matches?.length) {
        const pmHost = el("div", { class: "vi-champ-pm" });
        mountSignalMarketStrip(pmHost, champ.signal, champ.pmMatch);
        champCol.append(pmHost);
      }
    }

    // 2. Live Contenders Leaderboard (stacked mini-bar per row)
    contendersCol.replaceChildren();
    contendersCol.append(
      el("div", { class: "vi-col-head" }, [
        el("span", {}, "ACTIVE CONTENDERS (" + alive.length + ")"),
        el("span", { class: "vi-col-sub" }, "PWR · LV · EVIDENCE"),
      ]),
    );
    const maxPwr = Math.max(120, alive[0]?.effectivePower || 120);
    const list = el("div", { class: "vi-contender-list" });
    for (const c of alive.slice(0, 6)) {
      const segs = computeSegments(c);
      const dk = deskInfo(c.desk);
      const isActiveFighter = activeClash && (c.id === activeClash.attackerId || c.id === activeClash.defenderId);
      const row = el("button", {
        type: "button",
        class: "vi-contender-row" + (c.id === champ?.id ? " is-champ" : "") + (isActiveFighter ? " is-fighting" : ""),
        onClick: () => onInspectSignal?.(c.signal),
        onPointerenter: () => { hoveredId = c.id; },
        onPointerleave: () => { if (hoveredId === c.id) hoveredId = null; },
      }, [
        el("div", { class: "vi-contender-top" }, [
          el("span", { class: "vi-desk-badge", style: "color:" + dk.css }, dk.short),
          el("span", { class: "vi-contender-title" }, truncate(c.title, 56)),
          el("span", { class: "vi-contender-pwr" }, c.effectivePower),
        ]),
        el("div", { class: "vi-contender-bot" }, [
          el("div", { class: "vi-seg-mini-bar is-thin" }, [
            el("span", { style: "width:" + ((segs.base / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.base.css }),
            segs.cluster ? el("span", { style: "width:" + ((segs.cluster / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.cluster.css }) : null,
            segs.market ? el("span", { style: "width:" + ((segs.market / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.market.css }) : null,
            segs.surge ? el("span", { style: "width:" + ((segs.surge / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.surge.css }) : null,
            segs.conquest ? el("span", { style: "width:" + ((segs.conquest / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.conquest.css }) : null,
          ]),
          el("span", { class: "vi-contender-meta" }, "LV" + c.level + " · " + truncate(extractLiveMetricText(c), 26)),
        ]),
      ]);
      list.append(row);
    }
    contendersCol.append(list);

    // 3. Conquest Feed (Informative Evidence Verdicts)
    logCol.replaceChildren();
    logCol.append(
      el("div", { class: "vi-col-head" }, [
        el("span", {}, "DATA CONQUEST LOG"),
        el("span", { class: "vi-col-sub" }, session.state.conqueredLedger.length + " RESOLVED"),
      ]),
    );
    const logList = el("div", { class: "vi-log-list" });
    if (!session.state.combatLog.length) {
      logList.append(el("p", { class: "vi-log-empty" }, "First duel launching automatically…"));
    } else {
      for (const entry of session.state.combatLog.slice(0, 5)) {
        logList.append(
          el("div", { class: "vi-log-item" }, [
            el("div", { class: "vi-log-head" }, [
              el("span", { class: "vi-log-round" }, "R" + entry.round),
              el("strong", { class: "vi-log-win" }, truncate(entry.winner.title, 44)),
              el("span", { class: "vi-log-score" }, entry.winnerPower + " vs " + entry.loserPower),
            ]),
            el("div", { class: "vi-log-verdict" }, buildClashVerdict(entry)),
          ]),
        );
      }
    }
    logCol.append(logList);
  }

  // =========================================================================
  // THREE.JS DATA-FIRST 3D STACKED EVIDENCE-BAR ARENA
  // =========================================================================
  const initW = stageHost.clientWidth || 920;
  const initH = stageHost.clientHeight || 460;
  const renderer = createRenderer(initW, initH);

  let syncSceneFromSession = () => {};
  let playClashAnimation = () => {};
  let disposeScene = () => {};

  function spawnProjectedPopup(worldPos, text, tone = "accent") {
    if (!cameraRef) return;
    const v = worldPos.clone().project(cameraRef);
    if (v.z > 1) return;
    const w = stageHost.clientWidth || 920;
    const h = stageHost.clientHeight || 460;
    const px = (v.x * 0.5 + 0.5) * w;
    const py = (-v.y * 0.5 + 0.5) * h;
    const pop = el("div", {
      class: "vi-combat-popup is-" + tone,
      style: "left:" + Math.round(px) + "px;top:" + Math.round(py) + "px",
    }, text);
    popupLayer.append(pop);
    setTimeout(() => pop.remove(), 1850);
  }

  let cameraRef = null;

  if (renderer) {
    renderer.domElement.className = "vi-three-canvas";
    stageHost.append(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0d121a, 0.032);

    const camera = new THREE.PerspectiveCamera(42, Math.max(1, initW) / Math.max(1, initH), 0.1, 80);
    cameraRef = camera;

    let camYaw = 0.45;
    let camPitch = 0.46;
    let camDist = 15.8;
    const camTarget = new THREE.Vector3(0, 1.35, 0);
    const camTargetGoal = new THREE.Vector3(0, 1.35, 0);

    const updateCamera = () => {
      camera.position.set(
        camTarget.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
        camTarget.y + Math.sin(camPitch) * camDist,
        camTarget.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist,
      );
      camera.lookAt(camTarget);
    };
    updateCamera();

    // Lighting — crisp architectural illumination for stacked data columns
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.72));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
    dirLight.position.set(8, 16, 10);
    scene.add(dirLight);
    const rimLight = new THREE.PointLight(0x38bdf8, 1.2, 32);
    rimLight.position.set(-10, 6, -8);
    scene.add(rimLight);
    const apexLight = new THREE.PointLight(0xfde047, 1.6, 16);
    apexLight.position.set(0, 5.2, 0);
    scene.add(apexLight);

    // Arena Floor — Polar Telemetry Grid + Labeled Attention Zones
    const floorGroup = new THREE.Group();
    scene.add(floorGroup);

    const gridHelper = new THREE.PolarGridHelper(7.4, 12, 4, 72, 0x263547, 0x1b2736);
    gridHelper.position.y = 0.01;
    floorGroup.add(gridHelper);

    const zoneDefs = [
      { r: 1.65, color: 0xfde047, label: "APEX ZONE >130 PWR", css: "#fde047", angle: 0.0 },
      { r: 3.85, color: 0x38bdf8, label: "HIGH SIGNAL >95 PWR", css: "#38bdf8", angle: 0.35 },
      { r: 6.25, color: 0x64748b, label: "CONTESTED RING", css: "#94a3b8", angle: -0.25 },
    ];
    const disposableTextures = [];

    for (const z of zoneDefs) {
      const ringGeo = new THREE.RingGeometry(z.r - 0.03, z.r + 0.03, 96);
      const ringMat = new THREE.MeshBasicMaterial({
        color: z.color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: z.r < 2 ? 0.72 : 0.36,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.025;
      floorGroup.add(ringMesh);

      // Labeled floor placard tangent to each ring
      const tex = createFloorLabelTexture(z.label, z.css);
      disposableTextures.push(tex);
      const lblGeo = new THREE.PlaneGeometry(2.6, 0.34);
      const lblMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.85 });
      const lblMesh = new THREE.Mesh(lblGeo, lblMat);
      lblMesh.rotation.x = -Math.PI / 2;
      lblMesh.position.set(Math.sin(z.angle) * (z.r + 0.34), 0.035, Math.cos(z.angle) * (z.r + 0.34));
      floorGroup.add(lblMesh);
    }

    // Central Apex Throne Pedestal Disc
    const throneDiscGeo = new THREE.CylinderGeometry(1.55, 1.65, 0.08, 48);
    const throneDiscMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0xfde047,
      emissiveIntensity: 0.14,
      roughness: 0.4,
      metalness: 0.6,
    });
    const throneDisc = new THREE.Mesh(throneDiscGeo, throneDiscMat);
    throneDisc.position.y = 0.04;
    floorGroup.add(throneDisc);

    // =========================================================================
    // CONTENDER 3D STACKED EVIDENCE-BAR COLUMNS
    // =========================================================================
    const nodesGroup = new THREE.Group();
    scene.add(nodesGroup);
    const nodesById = new Map();
    const pickableMeshes = [];

    const unitBoxGeo = new THREE.BoxGeometry(0.68, 1, 0.68);
    const unitEdgesGeo = new THREE.EdgesGeometry(unitBoxGeo);
    const padGeo = new THREE.CylinderGeometry(0.56, 0.62, 0.07, 8);
    const bracketGeo = new THREE.RingGeometry(0.68, 0.78, 32);

    const PWR_TO_H = 0.028; // 100 PWR = 2.8 world units, 165 PWR = 4.62 units

    function createContenderNode(c) {
      const group = new THREE.Group();

      // Base telemetry pad
      const dk = deskInfo(c.desk);
      const padMat = new THREE.MeshStandardMaterial({
        color: 0x162030,
        emissive: dk.hex,
        emissiveIntensity: 0.25,
        roughness: 0.5,
        metalness: 0.4,
      });
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.y = 0.035;
      pad.userData.contenderId = c.id;
      group.add(pad);
      pickableMeshes.push(pad);

      // Floor targeting bracket (hidden unless champion or active fighter)
      const bracketMat = new THREE.MeshBasicMaterial({
        color: dk.hex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
      });
      const bracket = new THREE.Mesh(bracketGeo, bracketMat);
      bracket.rotation.x = -Math.PI / 2;
      bracket.position.y = 0.06;
      group.add(bracket);

      // 5 Stacked Evidence Segments (Base, Cluster, Market, Surge, Conquest)
      const segKeys = ["base", "cluster", "market", "surge", "conquest"];
      const segMeshes = {};
      for (const key of segKeys) {
        const col = SEG_COLORS[key].hex;
        const mat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: key === "base" ? 0.18 : 0.34,
          roughness: 0.32,
          metalness: 0.28,
          transparent: true,
          opacity: 0.94,
        });
        const mesh = new THREE.Mesh(unitBoxGeo, mat);
        mesh.userData.contenderId = c.id;
        const edgeMat = new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: key === "base" ? 0.18 : 0.32,
        });
        const edges = new THREE.LineSegments(unitEdgesGeo, edgeMat);
        mesh.add(edges);
        mesh.visible = false;
        group.add(mesh);
        pickableMeshes.push(mesh);
        segMeshes[key] = { mesh, mat, curH: 0.001, targetH: 0.001 };
      }

      // Crisp High-DPI 3D CanvasTexture Telemetry Plaque floating above column
      const plaqueCanvas = createPlaqueCanvas(c, null);
      const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
      plaqueTex.colorSpace = THREE.SRGBColorSpace;
      plaqueTex.needsUpdate = true;
      const plaqueMat = new THREE.SpriteMaterial({
        map: plaqueTex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const plaque = new THREE.Sprite(plaqueMat);
      plaque.scale.set(2.45, 0.79, 1);
      plaque.renderOrder = 10;
      plaque.userData.contenderId = c.id;
      group.add(plaque);
      pickableMeshes.push(plaque);

      nodesGroup.add(group);
      return {
        id: c.id,
        contender: c,
        group,
        pad,
        padMat,
        bracket,
        bracketMat,
        segMeshes,
        plaque,
        plaqueTex,
        plaqueRoleKey: "",
        targetPos: new THREE.Vector3(),
        totalH: 1.5,
        collapsing: false,
        collapseProgress: 0,
      };
    }

    function refreshPlaque(node, role) {
      const c = node.contender;
      const key = (role || "none") + ":" + c.level + ":" + c.effectivePower + ":" + (c.unlockedEvidence?.length || 0);
      if (node.plaqueRoleKey === key) return;
      node.plaqueRoleKey = key;
      const canvas = createPlaqueCanvas(c, role);
      node.plaqueTex.image = canvas;
      node.plaqueTex.needsUpdate = true;
    }

    function computeSlotPosition(c, rankIdx, totalAlive, isChamp) {
      if (isChamp) return new THREE.Vector3(0, 0, 0);
      // Distribute contenders evenly across inner High-Signal ring and outer Contested ring
      const nonChampCount = Math.max(1, totalAlive - 1);
      const innerCount = Math.min(5, Math.ceil(nonChampCount * 0.45));
      const isInner = rankIdx < innerCount;
      const zr = Math.max(0.76, Math.min(1.0, Number(session?.state?.zoneRadius ?? 1.0)));
      const ringR = (isInner ? 3.35 : 5.55) * zr;
      const idxInRing = isInner ? rankIdx : rankIdx - innerCount;
      const ringTotal = isInner ? innerCount : Math.max(1, nonChampCount - innerCount);
      const angleOffset = isInner ? 0.4 : 0.4 + Math.PI / Math.max(1, ringTotal);
      const angle = (idxInRing / Math.max(1, ringTotal)) * Math.PI * 2 + angleOffset;
      return new THREE.Vector3(Math.cos(angle) * ringR, 0, Math.sin(angle) * ringR);
    }

    function rebuildNodes() {
      // Dispose old nodes cleanly
      for (const n of nodesById.values()) {
        n.plaqueTex.dispose();
        nodesGroup.remove(n.group);
      }
      nodesById.clear();
      pickableMeshes.length = 0;

      const alive = session.getAlive().sort((a, b) => b.effectivePower - a.effectivePower);
      const champId = session.state.championId;

      for (const c of session.state.contenders) {
        const node = createContenderNode(c);
        nodesById.set(c.id, node);
        if (!c.alive) {
          node.group.visible = false;
        }
      }
      syncPositionsAndHeights(true);
    }

    function syncPositionsAndHeights(immediate = false) {
      const alive = session.getAlive().sort((a, b) => b.effectivePower - a.effectivePower);
      const champId = session.state.championId;

      let nonChampIdx = 0;
      for (const c of alive) {
        const node = nodesById.get(c.id);
        if (!node) continue;
        node.contender = c;
        node.group.visible = true;
        node.collapsing = false;
        node.collapseProgress = 0;

        const isChamp = c.id === champId;
        const pos = computeSlotPosition(c, nonChampIdx, alive.length, isChamp);
        if (!isChamp) nonChampIdx += 1;
        node.targetPos.copy(pos);
        if (immediate) node.group.position.copy(pos);

        const segs = computeSegments(c);
        for (const [k, val] of Object.entries(segs)) {
          node.segMeshes[k].targetH = val > 0 ? Math.max(0.14, val * PWR_TO_H) : 0;
          if (immediate) node.segMeshes[k].curH = node.segMeshes[k].targetH;
        }

        const role = activeClash && c.id === activeClash.attackerId
          ? "attacker"
          : activeClash && c.id === activeClash.defenderId
            ? "defender"
            : isChamp ? "champion" : null;
        refreshPlaque(node, role);
      }

      // Hide already-conquered contenders that are not mid-collapse
      for (const c of session.state.contenders) {
        if (c.alive) continue;
        const node = nodesById.get(c.id);
        if (node && !node.collapsing) {
          node.group.visible = false;
        }
      }
    }

    syncSceneFromSession = () => {
      if (nodesById.size !== session.state.contenders.length) {
        rebuildNodes();
      } else {
        syncPositionsAndHeights(false);
      }
    };

    // =========================================================================
    // 3D COMBAT VFX (Data-Transfer Arc Beam, Ascension Pillar, Absorbed Data Motes)
    // =========================================================================
    const vfxGroup = new THREE.Group();
    scene.add(vfxGroup);
    const activeEffects = [];

    function spawnClashBeam(fromPos, toPos, colorHex, duration = 1.15) {
      const start = fromPos.clone().add(new THREE.Vector3(0, 1.8, 0));
      const end = toPos.clone().add(new THREE.Vector3(0, 1.8, 0));
      const mid = start.clone().lerp(end, 0.5);
      mid.y += 1.65;
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const geo = new THREE.TubeGeometry(curve, 32, 0.085, 10, false);
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(geo, mat);
      vfxGroup.add(mesh);

      // Outer plasma sheath
      const sheathGeo = new THREE.TubeGeometry(curve, 32, 0.18, 10, false);
      const sheathMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.35,
      });
      const sheath = new THREE.Mesh(sheathGeo, sheathMat);
      vfxGroup.add(sheath);

      activeEffects.push({ kind: "beam", mesh, mat, sheath, sheathMat, age: 0, duration });
    }

    function spawnAscensionPillar(pos, duration = 1.3) {
      const geo = new THREE.CylinderGeometry(0.72, 0.88, 6.2, 24, 1, true);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos.x, 3.1, pos.z);
      vfxGroup.add(mesh);
      activeEffects.push({ kind: "ascend", mesh, mat, age: 0, duration });
    }

    function spawnShockwave(pos, colorHex, maxScale = 4.5, duration = 0.9) {
      const geo = new THREE.RingGeometry(0.35, 0.52, 48);
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(pos.x, 0.09, pos.z);
      vfxGroup.add(mesh);
      activeEffects.push({ kind: "shockwave", mesh, mat, maxScale, age: 0, duration });
    }

    function spawnDataMotes(fromPos, toPos, count = 20, duration = 1.05) {
      const motes = [];
      const geo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
      const palette = [SEG_COLORS.cluster.hex, SEG_COLORS.market.hex, SEG_COLORS.surge.hex, SEG_COLORS.conquest.hex];
      for (let i = 0; i < count; i += 1) {
        const mat = new THREE.MeshBasicMaterial({
          color: palette[i % palette.length],
          transparent: true,
          opacity: 0.95,
        });
        const mesh = new THREE.Mesh(geo, mat);
        const start = fromPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.6 + Math.random() * 2.2, (Math.random() - 0.5) * 0.8));
        const end = toPos.clone().add(new THREE.Vector3(0, 2.8 + Math.random() * 0.8, 0));
        const ctrl = start.clone().lerp(end, 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 2.0, 1.8 + Math.random() * 1.4, (Math.random() - 0.5) * 2.0));
        mesh.position.copy(start);
        vfxGroup.add(mesh);
        motes.push({ mesh, mat, start, ctrl, end, delay: Math.random() * 0.25 });
      }
      activeEffects.push({ kind: "motes", motes, geo, age: 0, duration });
    }

    playClashAnimation = (entry) => {
      const wNode = nodesById.get(entry.winner.id);
      const lNode = nodesById.get(entry.loser.id);
      if (!wNode || !lNode) return;

      activeClash = {
        entry,
        attackerId: entry.attackerId,
        defenderId: entry.defenderId,
        winnerId: entry.winner.id,
        loserId: entry.loser.id,
        elapsed: 0,
        phase2Fired: false,
        phase3Fired: false,
      };

      // Keep loser visible during collapse
      lNode.group.visible = true;
      lNode.collapsing = false;
      lNode.collapseProgress = 0;

      // Refresh plaques immediately to show ATK / DEF roles
      const atkNode = nodesById.get(entry.attackerId);
      const defNode = nodesById.get(entry.defenderId);
      if (atkNode) refreshPlaque(atkNode, "attacker");
      if (defNode) refreshPlaque(defNode, "defender");

      // Gently nudge camera focus toward midpoint of duel
      const mid = wNode.group.position.clone().lerp(lNode.group.position, 0.5);
      camTargetGoal.set(mid.x * 0.35, 1.45, mid.z * 0.35);

      renderDuelBroadcast(entry, "R" + entry.round + " · LOCK-ON");
      spawnShockwave(wNode.group.position, 0x38bdf8, 3.2, 0.7);
      spawnShockwave(lNode.group.position, 0xff7b61, 3.2, 0.7);
    };

    // =========================================================================
    // PROJECTED 3D->2D HIGH-DENSITY LIVE INTELLIGENCE CARDS (SMART OVERLAP AVOIDANCE)
    // =========================================================================
    let lastCardSyncTs = 0;

    function updateProjectedCards(nowTs) {
      if (nowTs - lastCardSyncTs < 110) return;
      lastCardSyncTs = nowTs;

      const w = stageHost.clientWidth || 920;
      const h = stageHost.clientHeight || 460;
      const isCompact = w < 640;

      const alive = session.getAlive().sort((a, b) => b.effectivePower - a.effectivePower);
      const champId = session.state.championId;

      const ordered = [];
      const seen = new Set();
      const pushById = (id, role) => {
        if (!id || seen.has(id)) return;
        const c = session.state.contenders.find((x) => x.id === id);
        const node = nodesById.get(id);
        if (!c || !node || !node.group.visible) return;
        seen.add(id);
        ordered.push({ c, node, role });
      };

      if (hoveredId) pushById(hoveredId, "hovered");
      if (activeClash) {
        pushById(activeClash.attackerId, "attacker");
        pushById(activeClash.defenderId, "defender");
      }
      pushById(champId, "champion");
      for (const c of alive.slice(0, isCompact ? 2 : 5)) {
        pushById(c.id, "contender");
      }

      const cardW = isCompact ? 184 : 232;
      const cardH = isCompact ? 76 : 88;
      const padTop = 94;
      const padBot = 46;
      const placed = [];

      const frag = document.createDocumentFragment();

      for (const item of ordered) {
        const { c, node, role } = item;
        const anchor = node.group.position.clone().add(new THREE.Vector3(0, node.totalH + 0.55, 0));
        anchor.project(camera);
        if (anchor.z > 1 || anchor.z < -1) continue;

        const rawX = (anchor.x * 0.5 + 0.5) * w;
        const rawY = (-anchor.y * 0.5 + 0.5) * h;
        const pushSide = rawX < w * 0.5 ? -cardW - 34 : 34;
        let x = role === "champion" ? 16 : rawX + pushSide;
        let y = role === "champion" ? padTop + 6 : rawY - cardH * 0.55;

        x = Math.max(10, Math.min(w - cardW - 10, x));
        y = Math.max(padTop, Math.min(h - cardH - padBot, y));

        const rect = { x, y, w: cardW, h: cardH };
        const collides = (r) =>
          placed.some(
            (p) =>
              r.x < p.x + p.w + 10 &&
              r.x + r.w + 10 > p.x &&
              r.y < p.y + p.h + 8 &&
              r.y + r.h + 8 > p.y,
          );

        if (collides(rect)) {
          const offsets = [
            [cardW * 0.55, 0],
            [-cardW * 0.55, 0],
            [0, -(cardH + 10)],
            [0, cardH + 10],
          ];
          let resolved = false;
          for (const [dx, dy] of offsets) {
            const cand = {
              x: Math.max(10, Math.min(w - cardW - 10, x + dx)),
              y: Math.max(padTop, Math.min(h - cardH - padBot, y + dy)),
              w: cardW,
              h: cardH,
            };
            if (!collides(cand)) {
              rect.x = cand.x;
              rect.y = cand.y;
              resolved = true;
              break;
            }
          }
          if (!resolved && role === "contender") continue;
        }

        placed.push(rect);
        const segs = computeSegments(c);
        const roleLabel = role === "champion"
          ? "★ #1 CHAMPION"
          : role === "attacker"
            ? "⚔ ATTACKER"
            : role === "defender"
              ? "🛡 DEFENDER"
              : role === "hovered"
                ? "INSPECT"
                : deskInfo(c.desk).short + " CONTENDER";

        const card = el("button", {
          type: "button",
          class: "vi-proj-card is-" + role,
          style: "transform:translate3d(" + Math.round(rect.x) + "px," + Math.round(rect.y) + "px,0);width:" + cardW + "px",
          onClick: () => onInspectSignal?.(c.signal),
        }, [
          el("div", { class: "vi-proj-top" }, [
            el("span", { class: "vi-proj-role" }, roleLabel),
            el("span", { class: "vi-proj-pwr" }, "LV" + c.level + " · " + c.effectivePower + " PWR"),
          ]),
          el("div", { class: "vi-proj-title" }, truncate(c.shortTitle || c.title, isCompact ? 46 : 62)),
          el("div", { class: "vi-proj-metrics" }, [
            el("span", {}, truncate(extractLiveMetricText(c), isCompact ? 26 : 34)),
            el("em", {}, segs.base + "+" + (c.effectivePower - segs.base)),
          ]),
        ]);
        frag.append(card);

        if (placed.length >= (isCompact ? 2 : 4)) break;
      }

      cardsLayer.replaceChildren(frag);
    }

    // =========================================================================
    // POINTER ORBIT, HOVER & CLICK RAYCASTING
    // =========================================================================
    let dragging = false;
    let pointerDownPos = { x: 0, y: 0 };
    let lastX = 0;
    let lastY = 0;
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const pickContenderAt = (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickableMeshes, false);
      for (const hit of hits) {
        const cid = hit.object?.userData?.contenderId;
        if (cid) return cid;
      }
      return null;
    };

    const onPointerDown = (e) => {
      dragging = true;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e) => {
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        camYaw -= dx * 0.0065;
        camPitch = Math.max(0.22, Math.min(1.05, camPitch + dy * 0.0045));
        updateCamera();
        return;
      }
      const cid = pickContenderAt(e);
      hoveredId = cid;
      renderer.domElement.style.cursor = cid ? "pointer" : "grab";
    };
    const onPointerUp = (e) => {
      if (!dragging) return;
      dragging = false;
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved < 6) {
        const cid = pickContenderAt(e);
        if (cid) {
          const c = session.state.contenders.find((x) => x.id === cid);
          if (c) onInspectSignal?.(c.signal);
        }
      }
    };
    const onPointerLeave = () => {
      dragging = false;
      hoveredId = null;
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    renderer.domElement.addEventListener("pointerleave", onPointerLeave, { passive: true });

    const ro = new ResizeObserver(() => {
      if (!stageHost.isConnected) return;
      const nw = stageHost.clientWidth || 920;
      const nh = stageHost.clientHeight || 460;
      camera.aspect = Math.max(1, nw) / Math.max(1, nh);
      camera.updateProjectionMatrix();
      renderer.setSize(Math.max(1, nw), Math.max(1, nh), false);
      renderer.render(scene, camera);
    });
    ro.observe(stageHost);

    // =========================================================================
    // MAIN ANIMATION LOOP (3-Phase Combat + Smooth Bar Growth + Camera Orbit)
    // =========================================================================
    const reduced = prefersReducedMotion();
    let rafId = 0;
    let prevTs = performance.now();
    let seenConnected = false;

    const animate = (now) => {
      if (stageHost.isConnected) {
        seenConnected = true;
      } else if (seenConnected) {
        disposeScene();
        return;
      }
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevTs) / 1000);
      prevTs = now;
      const t = now * 0.001;

      if (!dragging && !reduced) {
        camYaw += dt * 0.085;
      }
      camTarget.lerp(camTargetGoal, Math.min(1, dt * 3.2));
      updateCamera();

      if (activeClash) {
        activeClash.elapsed += dt;
        const wNode = nodesById.get(activeClash.winnerId);
        const lNode = nodesById.get(activeClash.loserId);

        if (activeClash.elapsed >= 0.65 && !activeClash.phase2Fired) {
          activeClash.phase2Fired = true;
          renderDuelBroadcast(activeClash.entry, "R" + activeClash.entry.round + " · EVIDENCE CLASH");
          if (wNode && lNode) {
            spawnClashBeam(wNode.group.position, lNode.group.position, 0x38bdf8, 1.15);
          }
          for (const lu of activeClash.entry.levelUps || []) {
            const luNode = nodesById.get(lu.contenderId);
            if (luNode) {
              spawnAscensionPillar(luNode.group.position, 1.35);
              const evTag = lu.evidence?.[0] ? "+" + lu.evidence[0].bonus + " " + lu.evidence[0].label : "LEVEL UP";
              spawnProjectedPopup(
                luNode.group.position.clone().add(new THREE.Vector3(0, luNode.totalH + 0.8, 0)),
                evTag + (lu.toLevel > lu.fromLevel ? " → LV " + lu.toLevel + "!" : ""),
                "gold",
              );
            }
          }
        }

        if (activeClash.elapsed >= 1.55 && !activeClash.phase3Fired) {
          activeClash.phase3Fired = true;
          renderDuelBroadcast(activeClash.entry, "R" + activeClash.entry.round + " · TERRITORY ABSORBED");
          if (wNode && lNode) {
            lNode.collapsing = true;
            lNode.collapseProgress = 0;
            spawnDataMotes(lNode.group.position, wNode.group.position, 22, 1.05);
            spawnShockwave(wNode.group.position, 0xfde047, 5.2, 0.95);
            spawnProjectedPopup(
              wNode.group.position.clone().add(new THREE.Vector3(0, wNode.totalH + 1.0, 0)),
              "CONQUERED · " + activeClash.entry.winnerPower + " PWR",
              "good",
            );
            spawnProjectedPopup(
              lNode.group.position.clone().add(new THREE.Vector3(0, 1.8, 0)),
              "ABSORBED",
              "danger",
            );
          }
          syncPositionsAndHeights(false);
        }

        if (activeClash.elapsed >= 2.75) {
          activeClash = null;
          camTargetGoal.set(0, 1.35, 0);
          syncPositionsAndHeights(false);
          renderDeck();
        }
      }

      const champId = session.state.championId;
      const segOrder = ["base", "cluster", "market", "surge", "conquest"];

      for (const node of nodesById.values()) {
        if (!node.group.visible) continue;

        if (node.collapsing) {
          node.collapseProgress = Math.min(1, node.collapseProgress + dt * 1.15);
          const shrink = Math.max(0.01, 1 - node.collapseProgress);
          node.group.scale.set(1, shrink, 1);
          if (node.collapseProgress >= 1) {
            node.group.visible = false;
            node.group.scale.set(1, 1, 1);
            node.collapsing = false;
            continue;
          }
        } else {
          node.group.scale.set(1, 1, 1);
        }

        node.group.position.lerp(node.targetPos, Math.min(1, dt * 3.5));

        let yCursor = 0.08;
        const isChamp = node.id === champId;
        const isFighting = activeClash && (node.id === activeClash.attackerId || node.id === activeClash.defenderId);
        const isHovered = hoveredId === node.id;

        for (const key of segOrder) {
          const seg = node.segMeshes[key];
          seg.curH += (seg.targetH - seg.curH) * Math.min(1, dt * 6.5);
          if (seg.curH > 0.02) {
            seg.mesh.visible = true;
            seg.mesh.scale.set(isChamp ? 1.18 : 1, seg.curH, isChamp ? 1.18 : 1);
            seg.mesh.position.y = yCursor + seg.curH / 2;
            yCursor += seg.curH + 0.02;
          } else {
            seg.mesh.visible = false;
          }
        }
        node.totalH = yCursor;

        node.plaque.position.set(0, yCursor + 0.62 + Math.sin(t * 2.0 + node.contender.slotIndex) * 0.05, 0);
        const pScale = isChamp || isFighting || isHovered ? 1.14 : 0.92;
        node.plaque.scale.set(2.45 * pScale, 0.79 * pScale, 1);

        if (isFighting) {
          node.bracketMat.color.setHex(node.id === activeClash.attackerId ? 0x38bdf8 : 0xff7b61);
          node.bracketMat.opacity = 0.65 + Math.sin(t * 9) * 0.28;
          node.bracket.scale.setScalar(1.15 + Math.sin(t * 9) * 0.08);
        } else if (isChamp) {
          node.bracketMat.color.setHex(0xfde047);
          node.bracketMat.opacity = 0.6 + Math.sin(t * 3.5) * 0.2;
          node.bracket.scale.setScalar(1.22);
        } else if (isHovered) {
          node.bracketMat.color.setHex(0xffffff);
          node.bracketMat.opacity = 0.75;
          node.bracket.scale.setScalar(1.1);
        } else {
          node.bracketMat.opacity = 0;
        }
      }

      for (let i = activeEffects.length - 1; i >= 0; i -= 1) {
        const fx = activeEffects[i];
        fx.age += dt;
        const u = Math.min(1, fx.age / fx.duration);
        if (fx.kind === "beam") {
          fx.mat.opacity = Math.sin(u * Math.PI) * 0.95;
          fx.sheathMat.opacity = Math.sin(u * Math.PI) * 0.42;
        } else if (fx.kind === "ascend") {
          fx.mesh.scale.set(1 + u * 0.55, 1, 1 + u * 0.55);
          fx.mat.opacity = Math.sin(u * Math.PI) * 0.58;
        } else if (fx.kind === "shockwave") {
          fx.mesh.scale.setScalar(1 + u * fx.maxScale);
          fx.mat.opacity = (1 - u) * 0.88;
        } else if (fx.kind === "motes") {
          for (const m of fx.motes) {
            const mu = Math.max(0, Math.min(1, (fx.age - m.delay) / (fx.duration - m.delay)));
            const inv = 1 - mu;
            m.mesh.position.set(
              inv * inv * m.start.x + 2 * inv * mu * m.ctrl.x + mu * mu * m.end.x,
              inv * inv * m.start.y + 2 * inv * mu * m.ctrl.y + mu * mu * m.end.y,
              inv * inv * m.start.z + 2 * inv * mu * m.ctrl.z + mu * mu * m.end.z,
            );
            m.mesh.rotation.x += dt * 4;
            m.mesh.rotation.y += dt * 5;
            m.mat.opacity = mu < 0.85 ? 0.95 : (1 - mu) * 6;
          }
        }
        if (fx.age >= fx.duration) {
          if (fx.kind === "beam") {
            vfxGroup.remove(fx.mesh, fx.sheath);
            fx.mesh.geometry.dispose();
            fx.mat.dispose();
            fx.sheath.geometry.dispose();
            fx.sheathMat.dispose();
          } else if (fx.kind === "motes") {
            for (const m of fx.motes) {
              vfxGroup.remove(m.mesh);
              m.mat.dispose();
            }
            fx.geo.dispose();
          } else {
            vfxGroup.remove(fx.mesh);
            fx.mesh.geometry.dispose();
            fx.mat.dispose();
          }
          activeEffects.splice(i, 1);
        }
      }

      renderer.render(scene, camera);
      updateProjectedCards(now);
    };

    rebuildNodes();
    // Synchronous frame-0 layout & paint so re-renders never flash a blank canvas
    for (const node of nodesById.values()) {
      if (!node.group.visible) continue;
      let yCursor = 0.08;
      const isChamp = node.id === session.state.championId;
      for (const key of ["base", "cluster", "market", "surge", "conquest"]) {
        const seg = node.segMeshes[key];
        seg.curH = seg.targetH;
        if (seg.curH > 0.02) {
          seg.mesh.visible = true;
          seg.mesh.scale.set(isChamp ? 1.18 : 1, seg.curH, isChamp ? 1.18 : 1);
          seg.mesh.position.y = yCursor + seg.curH / 2;
          yCursor += seg.curH + 0.02;
        }
      }
      node.totalH = yCursor;
      node.plaque.position.set(0, yCursor + 0.62, 0);
    }
    renderer.render(scene, camera);
    updateProjectedCards(performance.now());
    rafId = requestAnimationFrame(animate);

    disposeScene = () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      for (const tex of disposableTextures) tex.dispose();
      for (const n of nodesById.values()) n.plaqueTex.dispose();
      unitBoxGeo.dispose();
      unitEdgesGeo.dispose();
      padGeo.dispose();
      bracketGeo.dispose();
      throneDiscGeo.dispose();
      throneDiscMat.dispose();
      renderer.dispose();
    };
  } else {
    stageHost.append(
      el("div", { class: "vi-arena-fallback" }, "3D WebGL unavailable — live data duels running in tactical deck below."),
    );
  }

  // =========================================================================
  // SELF-PLAYING AUTO-BATTLE SCHEDULER + LIVE SIGNAL REINFORCEMENT WAVES
  // =========================================================================
  let autoTimer = 0;

  function triggerClash() {
    if (session.getAlive().length < 2) {
      session = getOrCreateSession(deskFilter, true);
      syncSceneFromSession();
      renderDeck();
      renderDuelBroadcast(null);
      return null;
    }
    const entry = session.stepClash();
    if (!entry) return null;
    playClashAnimation(entry);
    renderDeck();
    triggerRecalc();
    emitEvent("Arena R" + entry.round + ": " + truncate(entry.winner.shortTitle || entry.winner.title, 34) + " (" + entry.winnerPower + " PWR)");
    return entry;
  }

  const startAutoLoop = () => {
    clearInterval(autoTimer);
    if (!autoBattle) return;
    autoTimer = window.setInterval(() => {
      if (!section.isConnected) {
        clearInterval(autoTimer);
        return;
      }
      if (document.hidden) return;
      triggerClash();
    }, 3200);
  };

  btnClash.addEventListener("click", () => {
    triggerClash();
  });

  btnAuto.addEventListener("click", () => {
    autoBattle = !autoBattle;
    persistedAutoBattle = autoBattle;
    btnAuto.textContent = autoBattle ? "Auto-Battle: ON" : "Auto-Battle: OFF";
    btnAuto.classList.toggle("is-on", autoBattle);
    startAutoLoop();
  });

  btnReset.addEventListener("click", () => {
    activeClash = null;
    session = getOrCreateSession(deskFilter, true);
    syncSceneFromSession();
    renderDeck();
    renderDuelBroadcast(null);
  });

  for (const [id, btn] of filterBtns.entries()) {
    btn.addEventListener("click", () => {
      deskFilter = id;
      persistedDeskFilter = id;
      for (const [fid, fb] of filterBtns.entries()) {
        fb.classList.toggle("is-active", fid === id);
      }
      activeClash = null;
      session = getOrCreateSession(deskFilter, false);
      syncSceneFromSession();
      renderDeck();
      renderDuelBroadcast(session.state.combatLog[0] || null);
    });
  }

  const onSignalsUpdated = (ev) => {
    if (!section.isConnected) return;
    const freshSignals = ev?.detail?.signals;
    if (Array.isArray(freshSignals) && freshSignals.length >= 4) {
      signals = freshSignals;
      try {
        const res = injectWave(session.state, freshSignals, {
          clusters,
          marketIndex,
          getSignalMarketMatch,
          nowMs: Date.now(),
        });
        if (res && (res.added?.length || res.reinforced?.length)) {
          syncSceneFromSession();
          renderDeck();
          emitEvent("Arena Wave: +" + (res.added?.length || 0) + " contenders, " + (res.reinforced?.length || 0) + " reinforced");
        }
      } catch {
        if (session.getAlive().length <= 2) {
          session = getOrCreateSession(deskFilter, true);
          syncSceneFromSession();
          renderDeck();
        }
      }
    }
  };
  window.addEventListener("mushroom:signals-updated", onSignalsUpdated);

  const fullDispose = () => {
    clearInterval(autoTimer);
    window.removeEventListener("mushroom:signals-updated", onSignalsUpdated);
    disposeScene();
    unregisterThreeDisposer(fullDispose);
  };
  registerThreeDisposer(fullDispose);

  renderDeck();
  renderDuelBroadcast(session.state.combatLog[0] || null);
  startAutoLoop();
  if (autoBattle && session.state.round === 0 && session.getAlive().length >= 2) {
    window.setTimeout(() => {
      if (section.isConnected && autoBattle && session.state.round === 0) {
        triggerClash();
      }
    }, 650);
  }

  return section;
}
