/**
 * Mushroom Attention Battle Royale — Spotlight 2-Column Data-First 3D Duel Arena
 *
 * Crystal-clear, zero-clutter visual storytelling:
 * - Only the 2 actively clashing contenders step forward onto the Left (-2.8, +1.4) and
 *   Right (+2.8, +1.4) spotlight pads as full-brightness 5-segment 3D Stacked Evidence-Bar Columns.
 * - Bystander contenders stand softly dimmed (opacity 0.30) in a semicircular gallery behind them
 *   with ZERO overlapping background plaques (hover any bystander for an instant tooltip).
 * - Between the two spotlighted columns, a bright 3D Energy Clash Beam + Power Tug-of-War
 *   Impact Orb visually pushes toward the weaker contender, topped by a clear Phase Pill.
 * - Exactly 2 non-overlapping Duel Cards (pinned LEFT and RIGHT) match the exact 2 clashing
 *   stories in the top VS bar, with glowing SVG connector lines to their 3D columns and exact
 *   color-coded evidence math.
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

function truncate(str, max) {
  const s = String(str || "").trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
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
    r.setClearColor(0x0b1018, 1);
    return r;
  } catch {
    return null;
  }
}

function computeSegments(c) {
  const base = Math.max(20, Number(c.basePower || 50));
  let cluster = 0;
  let market = 0;
  let surge = 0;
  let clusterDetail = "";
  let marketDetail = "";
  for (const ev of c.unlockedEvidence || []) {
    const b = Number(ev.bonus || 0);
    if (ev.id === "cluster" || ev.id === "convergence") {
      cluster += b;
      if (ev.id === "cluster" && !clusterDetail) clusterDetail = ev.label || "";
    } else if (ev.id === "market") {
      market += b;
      if (!marketDetail) marketDetail = ev.label || "";
    } else {
      surge += b;
    }
  }
  const conquest = Math.max(0, Number(c.conquestBonus || 0));
  return { base, cluster, market, surge, conquest, clusterDetail, marketDetail };
}

function extractLiveMetricText(c) {
  if (c.marketSummary) {
    const cl = (c.evidenceChips || []).find((ch) => /outlet|source/i.test(ch));
    return cl ? cl + " · " + c.marketSummary : c.marketSummary;
  }
  if (Array.isArray(c.evidenceChips) && c.evidenceChips.length) {
    return c.evidenceChips.slice(0, 2).join(" · ");
  }
  return c.source || "Live Desk";
}

function buildClashVerdict(entry) {
  if (entry?.reason) {
    return entry.reason + " · " + entry.winnerPower + " vs " + entry.loserPower + " PWR";
  }
  const w = entry.winner;
  const l = entry.loser;
  const tags = (w.unlockedEvidence || []).slice(0, 2).map((e) => e.label + " (+" + e.bonus + ")");
  const lead = tags.length
    ? tags.join(" + ") + " overpowered rival"
    : "Base rank (" + w.basePower + " vs " + l.basePower + ") prevailed";
  return lead + " · " + entry.winnerPower + " vs " + entry.loserPower + " PWR";
}

function buildEdgeTag(entry) {
  const diff = Math.max(1, Number(entry.winnerPower || 0) - Number(entry.loserPower || 0));
  const chips = (entry.winner?.evidenceChips || []).slice(0, 2);
  if (chips.length) {
    return "+" + diff + " PWR EDGE (" + chips.join(" + ").toUpperCase() + ")";
  }
  const evs = (entry.winner?.unlockedEvidence || []).slice(0, 2).map((e) => e.label);
  if (evs.length) {
    return "+" + diff + " PWR EDGE (" + evs.join(" + ").toUpperCase() + ")";
  }
  return "+" + diff + " PWR EDGE";
}

function buildDuelCardElement(c, roleLabel, roleClass, pwrOverride, isWinner, onInspect) {
  const segs = computeSegments(c);
  const pwr = pwrOverride ?? c.effectivePower;
  const dk = deskInfo(c.desk);

  const items = [
    { css: SEG_COLORS.base.css, text: "Base " + segs.base },
  ];
  if (segs.cluster > 0) {
    const clTag = segs.clusterDetail ? " (" + segs.clusterDetail + ")" : "";
    items.push({ css: SEG_COLORS.cluster.css, text: "Cluster +" + segs.cluster + clTag });
  }
  if (segs.market > 0) {
    const mkTag = c.marketSummary ? " (" + truncate(c.marketSummary, 18) + ")" : "";
    items.push({ css: SEG_COLORS.market.css, text: "Poly/Kalshi +" + segs.market + mkTag });
  }
  if (segs.surge > 0) {
    items.push({ css: SEG_COLORS.surge.css, text: "Surge +" + segs.surge });
  }
  if (segs.conquest > 0) {
    items.push({ css: SEG_COLORS.conquest.css, text: "Conquests +" + segs.conquest });
  }

  return el("button", {
    type: "button",
    class: "vi-duel-card " + roleClass + (isWinner === true ? " is-winning" : isWinner === false ? " is-losing" : ""),
    onClick: () => onInspect?.(c.signal),
  }, [
    el("div", { class: "vi-duel-card-top" }, [
      el("span", { class: "vi-duel-card-role" }, roleLabel),
      el("span", { class: "vi-duel-card-pwr" }, "LV " + c.level + " · " + pwr + " PWR"),
    ]),
    el("div", { class: "vi-duel-card-title" }, truncate(c.title, 78)),
    el("div", { class: "vi-duel-card-meta" }, [
      el("span", { class: "vi-desk-pill", style: "color:" + dk.css }, dk.short),
      el("span", {}, truncate(c.source || "Live Desk", 24)),
      c.conquests > 0 ? el("span", { class: "vi-ko-pill" }, c.conquests + " KO") : null,
    ]),
    el("div", { class: "vi-duel-card-breakdown" },
      items.map((it) =>
        el("span", { class: "vi-bd-item" }, [
          el("i", { style: "background:" + it.css }),
          it.text,
        ]),
      ),
    ),
  ]);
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

  // Header & Controls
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
      el("p", { class: "vi-arena-sub" }, "Two live stories step forward to duel for your attention. Each 3D bar is stacked by real evidence — stronger corroboration, Polymarket/Kalshi odds, and velocity overpower weaker rivals."),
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
  // SPOTLIGHT 3D DUEL VIEWPORT
  // =========================================================================
  const viewport = el("div", { class: "vi-arena-viewport" });
  const stageHost = el("div", { class: "vi-arena-stage", "aria-label": "3D Spotlight Data Duel Stage" });

  // Top "HEAD-TO-HEAD DATA DUEL" Broadcast Strip
  const duelStrip = el("div", { class: "vi-duel-broadcast", "aria-live": "polite" });

  // SVG Connector Lines from Left/Right Duel Cards to the 2 Spotlighted 3D Columns
  const svgNS = "http://www.w3.org/2000/svg";
  const connectorSvg = document.createElementNS(svgNS, "svg");
  connectorSvg.setAttribute("class", "vi-duel-connectors");
  connectorSvg.setAttribute("aria-hidden", "true");

  // Exactly 2 Pinned Desktop Duel Cards (LEFT = Challenger, RIGHT = Defender/Champion)
  const leftCardSlot = el("div", { class: "vi-duel-slot is-left" });
  const rightCardSlot = el("div", { class: "vi-duel-slot is-right" });

  // Crystal-Clear Center Phase Pill right above the 3D Clash Beam
  const phasePill = el("div", { class: "vi-phase-pill", "aria-live": "polite" });

  // Hover tooltip for dimmed bystander columns (zero plaques until hovered!)
  const hoverTip = el("div", { class: "vi-hover-tip", hidden: true });

  // Floating Combat Popups
  const popupLayer = el("div", { class: "vi-arena-popups-layer", "aria-hidden": "true" });

  // Bottom 5-Segment Legend Strip
  const legendStrip = el("div", { class: "vi-arena-legend", "aria-label": "3D stacked bar segment legend" }, [
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.base.css }), "Base Rank"]),
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.cluster.css }), "Cluster Outlets"]),
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.market.css }), "Poly/Kalshi Odds"]),
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.surge.css }), "Surge/Outlier"]),
    el("span", { class: "vi-legend-item" }, [el("i", { style: "background:" + SEG_COLORS.conquest.css }), "Conquered PWR"]),
    el("span", { class: "vi-legend-hint" }, "Hover bystander columns to inspect · Click any card or column for full brief"),
  ]);

  viewport.append(stageHost, duelStrip, connectorSvg, leftCardSlot, rightCardSlot, phasePill, hoverTip, popupLayer, legendStrip);
  section.append(viewport);

  // Mobile-only stacked Duel Cards strip (below 3D canvas on < 640px so zero overlap!)
  const mobileDuelStrip = el("div", { class: "vi-mobile-duel-cards" });
  section.append(mobileDuelStrip);

  // =========================================================================
  // OPEN EDITORIAL TACTICAL DECK BELOW THE STAGE (CHAMPION + TOP-5 STANDINGS + LOG)
  // =========================================================================
  const deck = el("div", { class: "vi-arena-deck" });
  const champCol = el("div", { class: "vi-arena-col vi-arena-champ-col" });
  const contendersCol = el("div", { class: "vi-arena-col vi-arena-contenders-col" });
  const logCol = el("div", { class: "vi-arena-col vi-arena-log-col" });
  deck.append(champCol, contendersCol, logCol);
  section.append(deck);

  // =========================================================================
  // DUEL STATE & HUD RENDERERS (GUARANTEED 1:1 MATCH BETWEEN VS BAR, CARDS, AND 3D)
  // =========================================================================
  let activeClash = null;
  let lastShownDuel = null; // Keeps the spotlighted pair visible cleanly even between rounds
  let hoveredId = null;

  function renderDuelHud(entry, phaseIndex = 2) {
    duelStrip.replaceChildren();
    leftCardSlot.replaceChildren();
    rightCardSlot.replaceChildren();
    mobileDuelStrip.replaceChildren();

    const champId = session.state.championId;

    if (!entry) {
      // Pre-round fallback: show top 2 contenders in spotlight
      const top2 = session.getAlive().sort((a, b) => b.effectivePower - a.effectivePower).slice(0, 2);
      if (top2.length >= 2) {
        const leftC = top2[1];
        const rightC = top2[0];
        duelStrip.append(
          el("div", { class: "vi-duel-top" }, [
            el("div", { class: "vi-duel-fighter is-left" }, [
              el("span", { class: "vi-duel-badge" }, "LV " + leftC.level + " · " + leftC.effectivePower + " PWR"),
              el("strong", { class: "vi-duel-headline" }, truncate(leftC.title, 52)),
            ]),
            el("div", { class: "vi-duel-vs-center" }, [
              el("span", { class: "vi-duel-phase" }, "NEXT DUEL"),
              el("span", { class: "vi-duel-vs" }, "⚡ VS ⚡"),
            ]),
            el("div", { class: "vi-duel-fighter is-right is-victor" }, [
              el("strong", { class: "vi-duel-headline" }, truncate(rightC.title, 52)),
              el("span", { class: "vi-duel-badge" }, "LV " + rightC.level + " · " + rightC.effectivePower + " PWR"),
            ]),
          ]),
        );
        const lCard = buildDuelCardElement(leftC, "⚔ CHALLENGER", "is-left", leftC.effectivePower, null, onInspectSignal);
        const rCard = buildDuelCardElement(rightC, "👑 #1 CHAMPION", "is-right", rightC.effectivePower, null, onInspectSignal);
        leftCardSlot.append(lCard);
        rightCardSlot.append(rCard);
        mobileDuelStrip.append(
          buildDuelCardElement(leftC, "⚔ CHALLENGER", "is-left", leftC.effectivePower, null, onInspectSignal),
          buildDuelCardElement(rightC, "👑 #1 CHAMPION", "is-right", rightC.effectivePower, null, onInspectSignal),
        );
        phasePill.className = "vi-phase-pill is-p1";
        phasePill.textContent = "⚡ LOCKING ON · PREPARING EVIDENCE DUEL";
      }
      return;
    }

    // Left = Attacker (Challenger), Right = Defender (or Champion) — EXACT SAME PAIR everywhere!
    const leftC = session.state.contenders.find((x) => x.id === entry.attackerId) || entry.loser;
    const rightC = session.state.contenders.find((x) => x.id === entry.defenderId) || entry.winner;
    const leftWon = leftC.id === entry.winner.id;
    const leftPwr = leftWon ? entry.winnerPower : entry.loserPower;
    const rightPwr = leftWon ? entry.loserPower : entry.winnerPower;
    const total = Math.max(1, leftPwr + rightPwr);
    const leftPct = Math.max(18, Math.min(82, Math.round((leftPwr / total) * 100)));

    const phaseShort = phaseIndex === 1
      ? "R" + entry.round + " · CLASHING"
      : phaseIndex === 2
        ? "R" + entry.round + " · OVERPOWERING"
        : "R" + entry.round + " · CONQUERED";

    duelStrip.append(
      el("div", { class: "vi-duel-top" }, [
        el("div", { class: "vi-duel-fighter is-left" + (leftWon ? " is-victor" : " is-fallen") }, [
          el("span", { class: "vi-duel-badge" }, "LV " + leftC.level + " · " + leftPwr + " PWR"),
          el("strong", { class: "vi-duel-headline" }, truncate(leftC.title, 52)),
        ]),
        el("div", { class: "vi-duel-vs-center" }, [
          el("span", { class: "vi-duel-phase" }, phaseShort),
          el("span", { class: "vi-duel-vs" }, "⚡ VS ⚡"),
        ]),
        el("div", { class: "vi-duel-fighter is-right" + (!leftWon ? " is-victor" : " is-fallen") }, [
          el("strong", { class: "vi-duel-headline" }, truncate(rightC.title, 52)),
          el("span", { class: "vi-duel-badge" }, "LV " + rightC.level + " · " + rightPwr + " PWR"),
        ]),
      ]),
      el("div", { class: "vi-duel-tug-track", "aria-label": "Duel power comparison" }, [
        el("span", { class: "vi-duel-tug-left" + (leftWon ? " is-win" : ""), style: "width:" + leftPct + "%" }),
        el("span", { class: "vi-duel-tug-right" + (!leftWon ? " is-win" : ""), style: "width:" + (100 - leftPct) + "%" }),
      ]),
      el("div", { class: "vi-duel-verdict" }, [
        el("span", { class: "vi-duel-verdict-tag" }, "WHY IT WON"),
        el("span", { class: "vi-duel-verdict-copy" }, buildClashVerdict(entry)),
      ]),
    );

    const leftRole = leftC.id === champId ? "👑 CHAMPION · CHALLENGER" : "⚔ CHALLENGER";
    const rightRole = rightC.id === champId ? "👑 #1 CHAMPION" : "🛡 DEFENDER";

    leftCardSlot.append(buildDuelCardElement(leftC, leftRole, "is-left", leftPwr, leftWon, onInspectSignal));
    rightCardSlot.append(buildDuelCardElement(rightC, rightRole, "is-right", rightPwr, !leftWon, onInspectSignal));

    mobileDuelStrip.append(
      buildDuelCardElement(leftC, leftRole, "is-left", leftPwr, leftWon, onInspectSignal),
      buildDuelCardElement(rightC, rightRole, "is-right", rightPwr, !leftWon, onInspectSignal),
    );

    if (phaseIndex === 1) {
      phasePill.className = "vi-phase-pill is-p1";
      phasePill.textContent = "⚡ CLASHING · COMPARING EVIDENCE";
    } else if (phaseIndex === 2) {
      phasePill.className = "vi-phase-pill is-p2";
      phasePill.textContent = "🔥 OVERPOWERING · " + buildEdgeTag(entry);
    } else {
      const gain = Math.max(4, Number(entry.winnerPower || 0) - Number(entry.loserPower || 0));
      phasePill.className = "vi-phase-pill is-p3";
      phasePill.textContent = "👑 CONQUERED · ABSORBING +" + gain + " PWR → #1 THRONE";
    }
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
        el("span", { class: "is-terr" }, "· " + Math.round(champ.territoryPct ?? champ.territory ?? 0) + "% Territory · " + champ.conquests + " KO"),
      ]);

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

      if (champ.pmMatch?.matches?.length) {
        const pmHost = el("div", { class: "vi-champ-pm" });
        mountSignalMarketStrip(pmHost, champ.signal, champ.pmMatch);
        champCol.append(pmHost);
      }
    }

    // 2. Live Top-5 Standings Rail (Zero Clutter)
    contendersCol.replaceChildren();
    contendersCol.append(
      el("div", { class: "vi-col-head" }, [
        el("span", {}, "LIVE TOP-5 STANDINGS (" + alive.length + " ALIVE)"),
        el("span", { class: "vi-col-sub" }, "PWR · LV · EVIDENCE"),
      ]),
    );
    const maxPwr = Math.max(120, alive[0]?.effectivePower || 120);
    const list = el("div", { class: "vi-contender-list" });
    const shownEntry = activeClash?.entry || lastShownDuel;
    alive.slice(0, 5).forEach((c, idx) => {
      const segs = computeSegments(c);
      const dk = deskInfo(c.desk);
      const isFighting = shownEntry && (c.id === shownEntry.attackerId || c.id === shownEntry.defenderId);
      const row = el("button", {
        type: "button",
        class: "vi-contender-row" + (c.id === champ?.id ? " is-champ" : "") + (isFighting ? " is-fighting" : ""),
        onClick: () => onInspectSignal?.(c.signal),
        onPointerenter: () => { hoveredId = c.id; },
        onPointerleave: () => { if (hoveredId === c.id) hoveredId = null; },
      }, [
        el("div", { class: "vi-contender-top" }, [
          el("span", { class: "vi-rank-num" }, "#" + (idx + 1)),
          el("span", { class: "vi-desk-badge", style: "color:" + dk.css }, dk.short),
          el("span", { class: "vi-contender-title" }, truncate(c.shortTitle || c.title, 52)),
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
          el("span", { class: "vi-contender-meta" }, "LV" + c.level + " · " + truncate(extractLiveMetricText(c), 24)),
        ]),
      ]);
      list.append(row);
    });
    contendersCol.append(list);

    // 3. Conquest Ledger
    logCol.replaceChildren();
    logCol.append(
      el("div", { class: "vi-col-head" }, [
        el("span", {}, "DATA CONQUEST LEDGER"),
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
              el("strong", { class: "vi-log-win" }, truncate(entry.winner.shortTitle || entry.winner.title, 42)),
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
  // THREE.JS SPOTLIGHT 2-COLUMN DUEL STAGE
  // =========================================================================
  const initW = stageHost.clientWidth || 920;
  const initH = stageHost.clientHeight || 480;
  const renderer = createRenderer(initW, initH);

  let syncSceneFromSession = () => {};
  let playClashAnimation = () => {};
  let disposeScene = () => {};
  let cameraRef = null;

  function spawnProjectedPopup(worldPos, text, tone = "gold") {
    if (!cameraRef) return;
    const v = worldPos.clone().project(cameraRef);
    if (v.z > 1) return;
    const w = stageHost.clientWidth || 920;
    const h = stageHost.clientHeight || 480;
    const px = (v.x * 0.5 + 0.5) * w;
    const py = (-v.y * 0.5 + 0.5) * h;
    const pop = el("div", {
      class: "vi-combat-popup is-" + tone,
      style: "left:" + Math.round(px) + "px;top:" + Math.round(py) + "px",
    }, text);
    popupLayer.append(pop);
    setTimeout(() => pop.remove(), 1850);
  }

  if (renderer) {
    renderer.domElement.className = "vi-three-canvas";
    stageHost.append(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0b1018, 0.036);

    const camera = new THREE.PerspectiveCamera(40, Math.max(1, initW) / Math.max(1, initH), 0.1, 80);
    cameraRef = camera;

    // Front-facing broadcast angle: Left spotlight is ALWAYS on Left, Right spotlight is ALWAYS on Right!
    let camYaw = 0;
    let camPitch = 0.34;
    let camDist = 11.4;
    const camTarget = new THREE.Vector3(0, 1.7, 0.4);

    const updateCamera = () => {
      camera.position.set(
        camTarget.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
        camTarget.y + Math.sin(camPitch) * camDist,
        camTarget.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist,
      );
      camera.lookAt(camTarget);
    };
    updateCamera();

    // Lighting — dramatic dual spotlight rig over Left (-2.8, +1.4) and Right (+2.8, +1.4) pads
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.65));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(0, 14, 10);
    scene.add(keyLight);

    const leftSpotLight = new THREE.PointLight(0x38bdf8, 2.2, 12);
    leftSpotLight.position.set(-2.8, 5.2, 2.2);
    scene.add(leftSpotLight);

    const rightSpotLight = new THREE.PointLight(0xfde047, 2.2, 12);
    rightSpotLight.position.set(2.8, 5.2, 2.2);
    scene.add(rightSpotLight);

    // Arena Floor — Polar Telemetry Grid + Left/Right Glowing Duel Spotlight Pads
    const floorGroup = new THREE.Group();
    scene.add(floorGroup);

    const gridHelper = new THREE.PolarGridHelper(7.5, 12, 4, 64, 0x223044, 0x16202e);
    gridHelper.position.y = 0.01;
    floorGroup.add(gridHelper);

    const LEFT_POS = new THREE.Vector3(-2.8, 0, 1.4);
    const RIGHT_POS = new THREE.Vector3(2.8, 0, 1.4);

    function makeSpotlightPad(pos, hex) {
      const g = new THREE.Group();
      g.position.set(pos.x, 0.02, pos.z);
      const outer = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.12, 48),
        new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, transparent: true, opacity: 0.78 }),
      );
      outer.rotation.x = -Math.PI / 2;
      g.add(outer);

      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(0.95, 48),
        new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, transparent: true, opacity: 0.14 }),
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = -0.005;
      g.add(disc);
      floorGroup.add(g);
      return { g, outer, disc };
    }

    const leftPadFx = makeSpotlightPad(LEFT_POS, 0x38bdf8);
    const rightPadFx = makeSpotlightPad(RIGHT_POS, 0xfde047);

    // Persistent 3D Clash Beam + Impact Orb Rig (runs between Left & Right spotlight columns!)
    const beamRig = new THREE.Group();
    scene.add(beamRig);

    const leftBeamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const leftBeamGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rightBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rightBeamGlowMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const beamUnitGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 14, 1, true);
    beamUnitGeo.rotateZ(Math.PI / 2);
    const beamGlowUnitGeo = new THREE.CylinderGeometry(0.26, 0.26, 1, 14, 1, true);
    beamGlowUnitGeo.rotateZ(Math.PI / 2);

    const leftBeamCore = new THREE.Mesh(beamUnitGeo, leftBeamMat);
    const leftBeamGlow = new THREE.Mesh(beamGlowUnitGeo, leftBeamGlowMat);
    const rightBeamCore = new THREE.Mesh(beamUnitGeo, rightBeamMat);
    const rightBeamGlow = new THREE.Mesh(beamGlowUnitGeo, rightBeamGlowMat);

    // Central Power Tug-of-War Impact Orb (shifts toward the weaker contender!)
    const orbGeo = new THREE.SphereGeometry(0.36, 20, 20);
    const orbMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const impactOrb = new THREE.Mesh(orbGeo, orbMat);

    const orbHaloGeo = new THREE.SphereGeometry(0.68, 20, 20);
    const orbHaloMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const impactHalo = new THREE.Mesh(orbHaloGeo, orbHaloMat);

    // Streaming energy sparks along the clash beam
    const SPARK_COUNT = 28;
    const sparkPositions = new Float32Array(SPARK_COUNT * 3);
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPositions, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xfef08a,
      size: 0.16,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beamSparks = new THREE.Points(sparkGeo, sparkMat);

    beamRig.add(leftBeamCore, leftBeamGlow, rightBeamCore, rightBeamGlow, impactOrb, impactHalo, beamSparks);
    beamRig.visible = false;

    // =========================================================================
    // CONTENDER 3D STACKED EVIDENCE-BAR COLUMNS (ZERO BACKGROUND PLAQUES!)
    // =========================================================================
    const nodesGroup = new THREE.Group();
    scene.add(nodesGroup);
    const nodesById = new Map();
    const pickableMeshes = [];

    const unitBoxGeo = new THREE.BoxGeometry(0.86, 1, 0.86);
    const unitEdgesGeo = new THREE.EdgesGeometry(unitBoxGeo);
    const padGeo = new THREE.CylinderGeometry(0.62, 0.68, 0.08, 8);
    const PWR_TO_H = 0.025; // 160 PWR = 4.0 units tall

    function createContenderNode(c) {
      const group = new THREE.Group();
      const dk = deskInfo(c.desk);

      const padMat = new THREE.MeshStandardMaterial({
        color: 0x162030,
        emissive: dk.hex,
        emissiveIntensity: 0.22,
        roughness: 0.5,
        metalness: 0.4,
        transparent: true,
        opacity: 0.95,
      });
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.y = 0.04;
      pad.userData.contenderId = c.id;
      group.add(pad);
      pickableMeshes.push(pad);

      const segKeys = ["base", "cluster", "market", "surge", "conquest"];
      const segMeshes = {};
      for (const key of segKeys) {
        const col = SEG_COLORS[key].hex;
        const mat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: key === "base" ? 0.16 : 0.36,
          roughness: 0.28,
          metalness: 0.25,
          transparent: true,
          opacity: 0.95,
        });
        const mesh = new THREE.Mesh(unitBoxGeo, mat);
        mesh.userData.contenderId = c.id;
        const edgeMat = new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.26,
        });
        mesh.add(new THREE.LineSegments(unitEdgesGeo, edgeMat));
        mesh.visible = false;
        group.add(mesh);
        pickableMeshes.push(mesh);
        segMeshes[key] = { mesh, mat, edgeMat, curH: 0.001, targetH: 0.001 };
      }

      nodesGroup.add(group);
      return {
        id: c.id,
        contender: c,
        group,
        pad,
        padMat,
        segMeshes,
        targetPos: new THREE.Vector3(),
        targetOpacity: 0.3,
        curOpacity: 0.3,
        isSpotlight: false,
        totalH: 1.5,
        collapsing: false,
        collapseProgress: 0,
      };
    }

    function getSpotlightIds() {
      const entry = activeClash?.entry || lastShownDuel;
      if (entry) {
        return { leftId: entry.attackerId, rightId: entry.defenderId };
      }
      const top2 = session.getAlive().sort((a, b) => b.effectivePower - a.effectivePower);
      if (top2.length >= 2) {
        return { leftId: top2[1].id, rightId: top2[0].id };
      }
      return { leftId: null, rightId: top2[0]?.id || null };
    }

    function syncPositionsAndHeights(immediate = false) {
      const alive = session.getAlive().sort((a, b) => b.effectivePower - a.effectivePower);
      const { leftId, rightId } = getSpotlightIds();

      // Bystanders sit neatly in a semicircular gallery behind the duel (z < -1.4)
      const bystanders = alive.filter((c) => c.id !== leftId && c.id !== rightId);
      const bCount = bystanders.length;

      for (const c of session.state.contenders) {
        const node = nodesById.get(c.id);
        if (!node) continue;
        node.contender = c;

        const isLeft = c.id === leftId;
        const isRight = c.id === rightId;

        if (!c.alive && !node.collapsing && !isLeft && !isRight) {
          node.group.visible = false;
          continue;
        }
        node.group.visible = true;

        if (isLeft) {
          node.targetPos.copy(LEFT_POS);
          node.isSpotlight = true;
          node.targetOpacity = 0.96;
        } else if (isRight) {
          node.targetPos.copy(RIGHT_POS);
          node.isSpotlight = true;
          node.targetOpacity = 0.96;
        } else {
          const bIdx = bystanders.findIndex((b) => b.id === c.id);
          const u = bCount > 1 ? bIdx / (bCount - 1) : 0.5;
          const angle = Math.PI * 0.14 + u * Math.PI * 0.72; // Semicircle behind stage
          const radius = bIdx % 2 === 0 ? 4.8 : 6.1;
          node.targetPos.set(Math.cos(angle) * radius, 0, -Math.sin(angle) * radius + 0.35);
          node.isSpotlight = false;
          node.targetOpacity = 0.30;
        }

        if (immediate) {
          node.group.position.copy(node.targetPos);
          node.curOpacity = node.targetOpacity;
        }

        const segs = computeSegments(c);
        for (const key of ["base", "cluster", "market", "surge", "conquest"]) {
          const val = segs[key];
          node.segMeshes[key].targetH = val > 0 ? Math.max(0.14, val * PWR_TO_H) : 0;
          if (immediate) node.segMeshes[key].curH = node.segMeshes[key].targetH;
        }
      }
    }

    function rebuildNodes() {
      for (const n of nodesById.values()) {
        nodesGroup.remove(n.group);
      }
      nodesById.clear();
      pickableMeshes.length = 0;

      for (const c of session.state.contenders) {
        const node = createContenderNode(c);
        nodesById.set(c.id, node);
      }
      syncPositionsAndHeights(true);
    }

    syncSceneFromSession = () => {
      if (nodesById.size !== session.state.contenders.length) {
        rebuildNodes();
      } else {
        syncPositionsAndHeights(false);
      }
    };

    // =========================================================================
    // 3D COMBAT VFX (Absorbed Data Motes + Ascension Pillar + Shockwaves)
    // =========================================================================
    const vfxGroup = new THREE.Group();
    scene.add(vfxGroup);
    const activeEffects = [];

    function spawnAscensionPillar(pos, duration = 1.4) {
      const geo = new THREE.CylinderGeometry(0.85, 1.0, 6.4, 24, 1, true);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos.x, 3.2, pos.z);
      vfxGroup.add(mesh);
      activeEffects.push({ kind: "ascend", mesh, mat, age: 0, duration });
    }

    function spawnDataMotes(fromPos, toPos, count = 24, duration = 1.0) {
      const motes = [];
      const geo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
      const palette = [SEG_COLORS.cluster.hex, SEG_COLORS.market.hex, SEG_COLORS.surge.hex, SEG_COLORS.conquest.hex];
      for (let i = 0; i < count; i += 1) {
        const mat = new THREE.MeshBasicMaterial({
          color: palette[i % palette.length],
          transparent: true,
          opacity: 0.96,
        });
        const mesh = new THREE.Mesh(geo, mat);
        const start = fromPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.8 + Math.random() * 2.2, (Math.random() - 0.5) * 0.7));
        const end = toPos.clone().add(new THREE.Vector3(0, 3.0 + Math.random() * 0.8, 0));
        const ctrl = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 1.9 + Math.random() * 1.2, 0.6));
        mesh.position.copy(start);
        vfxGroup.add(mesh);
        motes.push({ mesh, mat, start, ctrl, end, delay: Math.random() * 0.22 });
      }
      activeEffects.push({ kind: "motes", motes, geo, age: 0, duration });
    }

    playClashAnimation = (entry) => {
      lastShownDuel = entry;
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

      lNode.group.visible = true;
      lNode.collapsing = false;
      lNode.collapseProgress = 0;

      syncPositionsAndHeights(false);
      renderDuelHud(entry, 1);
    };

    // Update crisp SVG connector lines from Left/Right Duel Cards to the 2 spotlighted 3D columns
    let lastConnectorTs = 0;
    function updateConnectors(nowTs) {
      if (nowTs - lastConnectorTs < 80) return;
      lastConnectorTs = nowTs;

      const w = stageHost.clientWidth || 920;
      const h = stageHost.clientHeight || 480;
      if (w < 640) {
        connectorSvg.innerHTML = "";
        return;
      }
      connectorSvg.setAttribute("viewBox", "0 0 " + w + " " + h);

      const { leftId, rightId } = getSpotlightIds();
      const lNode = leftId ? nodesById.get(leftId) : null;
      const rNode = rightId ? nodesById.get(rightId) : null;
      const lines = [];

      const lCardRect = leftCardSlot.firstElementChild?.getBoundingClientRect();
      const stageRect = stageHost.getBoundingClientRect();
      if (lNode && lCardRect && stageRect.width) {
        const anchor = lNode.group.position.clone().add(new THREE.Vector3(-0.45, Math.min(2.6, lNode.totalH * 0.68), 0));
        anchor.project(camera);
        const tx = (anchor.x * 0.5 + 0.5) * w;
        const ty = (-anchor.y * 0.5 + 0.5) * h;
        const sx = lCardRect.right - stageRect.left;
        const sy = (lCardRect.top + lCardRect.height * 0.45) - stageRect.top;
        lines.push(
          '<path d="M ' + sx.toFixed(1) + ' ' + sy.toFixed(1) + ' L ' + tx.toFixed(1) + ' ' + ty.toFixed(1) + '" stroke="#38bdf8" stroke-width="1.6" stroke-dasharray="4 3" fill="none" opacity="0.72"/>' +
          '<circle cx="' + tx.toFixed(1) + '" cy="' + ty.toFixed(1) + '" r="4" fill="#38bdf8"/>',
        );
      }

      const rCardRect = rightCardSlot.firstElementChild?.getBoundingClientRect();
      if (rNode && rCardRect && stageRect.width) {
        const anchor = rNode.group.position.clone().add(new THREE.Vector3(0.45, Math.min(2.6, rNode.totalH * 0.68), 0));
        anchor.project(camera);
        const tx = (anchor.x * 0.5 + 0.5) * w;
        const ty = (-anchor.y * 0.5 + 0.5) * h;
        const sx = rCardRect.left - stageRect.left;
        const sy = (rCardRect.top + rCardRect.height * 0.45) - stageRect.top;
        lines.push(
          '<path d="M ' + sx.toFixed(1) + ' ' + sy.toFixed(1) + ' L ' + tx.toFixed(1) + ' ' + ty.toFixed(1) + '" stroke="#fde047" stroke-width="1.6" stroke-dasharray="4 3" fill="none" opacity="0.78"/>' +
          '<circle cx="' + tx.toFixed(1) + '" cy="' + ty.toFixed(1) + '" r="4" fill="#fde047"/>',
        );
      }

      connectorSvg.innerHTML = lines.join("");
    }

    // =========================================================================
    // POINTER HOVER (BYSTANDER TOOLTIP) & CLICK INSPECT
    // =========================================================================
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

    const onPointerMove = (e) => {
      const cid = pickContenderAt(e);
      hoveredId = cid;
      renderer.domElement.style.cursor = cid ? "pointer" : "default";
      const { leftId, rightId } = getSpotlightIds();
      if (cid && cid !== leftId && cid !== rightId) {
        const c = session.state.contenders.find((x) => x.id === cid);
        if (c) {
          const rect = stageHost.getBoundingClientRect();
          const lx = Math.max(12, Math.min(rect.width - 240, e.clientX - rect.left + 14));
          const ly = Math.max(80, Math.min(rect.height - 90, e.clientY - rect.top - 12));
          hoverTip.hidden = false;
          hoverTip.style.left = Math.round(lx) + "px";
          hoverTip.style.top = Math.round(ly) + "px";
          hoverTip.textContent = "LV" + c.level + " · " + c.effectivePower + " PWR — " + truncate(c.title, 56);
          return;
        }
      }
      hoverTip.hidden = true;
    };
    const onPointerClick = (e) => {
      const cid = pickContenderAt(e);
      if (cid) {
        const c = session.state.contenders.find((x) => x.id === cid);
        if (c) onInspectSignal?.(c.signal);
      }
    };
    const onPointerLeave = () => {
      hoveredId = null;
      hoverTip.hidden = true;
    };

    renderer.domElement.addEventListener("pointermove", onPointerMove, { passive: true });
    renderer.domElement.addEventListener("click", onPointerClick);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave, { passive: true });

    const ro = new ResizeObserver(() => {
      if (!stageHost.isConnected) return;
      const nw = stageHost.clientWidth || 920;
      const nh = stageHost.clientHeight || 480;
      camera.aspect = Math.max(1, nw) / Math.max(1, nh);
      camera.updateProjectionMatrix();
      renderer.setSize(Math.max(1, nw), Math.max(1, nh), false);
      renderer.render(scene, camera);
      updateConnectors(performance.now());
    });
    ro.observe(stageHost);

    // =========================================================================
    // MAIN ANIMATION LOOP (3-Phase Spotlight Duel + Clash Beam + Bar Growth)
    // =========================================================================
    const reduced = prefersReducedMotion();
    let rafId = 0;
    let prevTs = performance.now();
    let seenConnected = false;

    const updateClashBeam = (t, entry, phaseProgress) => {
      const { leftId, rightId } = getSpotlightIds();
      const lNode = leftId ? nodesById.get(leftId) : null;
      const rNode = rightId ? nodesById.get(rightId) : null;
      if (!lNode || !rNode || !lNode.group.visible || !rNode.group.visible) {
        beamRig.visible = false;
        return;
      }
      beamRig.visible = true;

      const leftWon = entry ? entry.attackerId === entry.winner.id : (lNode.contender.effectivePower >= rNode.contender.effectivePower);
      const lPwr = entry ? (leftWon ? entry.winnerPower : entry.loserPower) : lNode.contender.effectivePower;
      const rPwr = entry ? (leftWon ? entry.loserPower : entry.winnerPower) : rNode.contender.effectivePower;
      const ratio = lPwr / Math.max(1, lPwr + rPwr); // >0.5 means left pushes impact orb right!

      const lx = lNode.group.position.x + 0.48;
      const rx = rNode.group.position.x - 0.48;
      const beamY = 2.05;
      const beamZ = 1.4;

      // Impact orb shifts visibly toward the weaker contender!
      const push = entry ? (0.3 + 0.7 * phaseProgress) : 0.6;
      const targetBias = (ratio - 0.5) * 2.6 * push;
      const wobble = Math.sin(t * 14) * 0.08;
      const orbX = Math.max(lx + 0.55, Math.min(rx - 0.55, targetBias + wobble));

      const leftLen = Math.max(0.2, orbX - lx);
      const rightLen = Math.max(0.2, rx - orbX);
      const pulse = 1 + Math.sin(t * 16) * 0.14;

      leftBeamCore.scale.set(leftLen, pulse, pulse);
      leftBeamCore.position.set(lx + leftLen / 2, beamY, beamZ);
      leftBeamGlow.scale.set(leftLen, pulse * 1.25, pulse * 1.25);
      leftBeamGlow.position.set(lx + leftLen / 2, beamY, beamZ);

      rightBeamCore.scale.set(rightLen, pulse, pulse);
      rightBeamCore.position.set(orbX + rightLen / 2, beamY, beamZ);
      rightBeamGlow.scale.set(rightLen, pulse * 1.25, pulse * 1.25);
      rightBeamGlow.position.set(orbX + rightLen / 2, beamY, beamZ);

      // Color stronger beam bright gold, weaker beam cyan/coral
      const winHex = 0xfde047;
      const loseHex = 0x38bdf8;
      leftBeamMat.color.setHex(leftWon ? winHex : loseHex);
      leftBeamGlowMat.color.setHex(leftWon ? 0xf59e0b : 0x38bdf8);
      rightBeamMat.color.setHex(leftWon ? loseHex : winHex);
      rightBeamGlowMat.color.setHex(leftWon ? 0x38bdf8 : 0xf59e0b);

      impactOrb.position.set(orbX, beamY, beamZ);
      impactOrb.scale.setScalar(0.95 + Math.sin(t * 18) * 0.15);
      impactHalo.position.set(orbX, beamY, beamZ);
      impactHalo.scale.setScalar(1.0 + Math.sin(t * 12) * 0.22);

      // Stream glowing energy sparks along the clash beam
      const attr = sparkGeo.getAttribute("position");
      for (let i = 0; i < SPARK_COUNT; i += 1) {
        const u = ((t * 1.3 + i / SPARK_COUNT) % 1);
        const sx = leftWon ? lx + u * (rx - lx) : rx - u * (rx - lx);
        const sy = beamY + Math.sin(t * 9 + i * 1.7) * 0.28;
        const sz = beamZ + Math.cos(t * 8 + i * 1.3) * 0.24;
        attr.setXYZ(i, sx, sy, sz);
      }
      attr.needsUpdate = true;
    };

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

      // Subtle cinematic breathing camera sway (keeps Left on Left, Right on Right!)
      if (!reduced) {
        camYaw = Math.sin(t * 0.35) * 0.14;
      }
      updateCamera();

      // Advance active 3-phase spotlight clash
      if (activeClash) {
        activeClash.elapsed += dt;
        const wNode = nodesById.get(activeClash.winnerId);
        const lNode = nodesById.get(activeClash.loserId);

        // Phase 2 (0.55s): Overpowering beam surge + Ascension pillar + Evidence popups
        if (activeClash.elapsed >= 0.55 && !activeClash.phase2Fired) {
          activeClash.phase2Fired = true;
          renderDuelHud(activeClash.entry, 2);
          if (wNode) {
            spawnAscensionPillar(wNode.group.position, 1.6);
            const evTag = activeClash.entry.winner?.evidenceChips?.[0]
              ? activeClash.entry.winner.evidenceChips[0].toUpperCase()
              : "+" + (activeClash.entry.winnerPower - activeClash.entry.loserPower) + " PWR EDGE";
            spawnProjectedPopup(
              wNode.group.position.clone().add(new THREE.Vector3(0, wNode.totalH + 0.65, 0)),
              "🔥 " + evTag,
              "gold",
            );
          }
        }

        // Phase 3 (2.35s): Losing column sinks & drains while glowing data blocks stream into victor
        if (activeClash.elapsed >= 2.35 && !activeClash.phase3Fired) {
          activeClash.phase3Fired = true;
          renderDuelHud(activeClash.entry, 3);
          if (wNode && lNode) {
            lNode.collapsing = true;
            lNode.collapseProgress = 0;
            spawnDataMotes(lNode.group.position, wNode.group.position, 24, 1.0);
            spawnProjectedPopup(
              wNode.group.position.clone().add(new THREE.Vector3(0, wNode.totalH + 0.75, 0)),
              "👑 CONQUERED · " + activeClash.entry.winnerPower + " PWR",
              "good",
            );
            spawnProjectedPopup(
              lNode.group.position.clone().add(new THREE.Vector3(0, 1.6, 0)),
              "ABSORBED",
              "danger",
            );
          }
          syncPositionsAndHeights(false);
        }

        // Settle (3.45s)
        if (activeClash.elapsed >= 3.45) {
          activeClash = null;
          syncPositionsAndHeights(false);
          renderDeck();
        }
      }

      // Pulse spotlight floor rings
      leftPadFx.outer.scale.setScalar(1 + Math.sin(t * 4) * 0.04);
      rightPadFx.outer.scale.setScalar(1 + Math.cos(t * 4) * 0.04);

      // Update 3D Clash Beam (visible throughout Phases 1 & 2, and idle preview!)
      if (!activeClash || !activeClash.phase3Fired) {
        const pProg = activeClash ? Math.min(1, activeClash.elapsed / 2.2) : 0.7;
        updateClashBeam(t, activeClash?.entry || lastShownDuel, pProg);
      } else {
        beamRig.visible = false;
      }

      // Animate all 3D Stacked Evidence-Bar Columns
      const segOrder = ["base", "cluster", "market", "surge", "conquest"];
      for (const node of nodesById.values()) {
        if (!node.group.visible) continue;

        if (node.collapsing) {
          node.collapseProgress = Math.min(1, node.collapseProgress + dt * 1.1);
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

        node.group.position.lerp(node.targetPos, Math.min(1, dt * 4.5));
        const hoverBoost = hoveredId === node.id ? 0.85 : node.targetOpacity;
        node.curOpacity += (hoverBoost - node.curOpacity) * Math.min(1, dt * 6);
        node.padMat.opacity = node.curOpacity;

        let yCursor = 0.09;
        const barScale = node.isSpotlight ? 1.16 : 0.82;

        for (const key of segOrder) {
          const seg = node.segMeshes[key];
          seg.curH += (seg.targetH - seg.curH) * Math.min(1, dt * 6.5);
          seg.mat.opacity = node.curOpacity;
          seg.edgeMat.opacity = node.isSpotlight ? 0.34 : 0.10;
          seg.mat.emissiveIntensity = node.isSpotlight ? (key === "base" ? 0.18 : 0.42) : 0.08;
          if (seg.curH > 0.02) {
            seg.mesh.visible = true;
            seg.mesh.scale.set(barScale, seg.curH, barScale);
            seg.mesh.position.y = yCursor + seg.curH / 2;
            yCursor += seg.curH + 0.02;
          } else {
            seg.mesh.visible = false;
          }
        }
        node.totalH = yCursor;
      }

      // Animate 3D Combat VFX
      for (let i = activeEffects.length - 1; i >= 0; i -= 1) {
        const fx = activeEffects[i];
        fx.age += dt;
        const u = Math.min(1, fx.age / fx.duration);
        if (fx.kind === "ascend") {
          fx.mesh.scale.set(1 + u * 0.45, 1, 1 + u * 0.45);
          fx.mat.opacity = Math.sin(u * Math.PI) * 0.48;
        } else if (fx.kind === "motes") {
          for (const m of fx.motes) {
            const mu = Math.max(0, Math.min(1, (fx.age - m.delay) / (fx.duration - m.delay)));
            const inv = 1 - mu;
            m.mesh.position.set(
              inv * inv * m.start.x + 2 * inv * mu * m.ctrl.x + mu * mu * m.end.x,
              inv * inv * m.start.y + 2 * inv * mu * m.ctrl.y + mu * mu * m.end.y,
              inv * inv * m.start.z + 2 * inv * mu * m.ctrl.z + mu * mu * m.end.z,
            );
            m.mesh.rotation.x += dt * 5;
            m.mesh.rotation.y += dt * 6;
            m.mat.opacity = mu < 0.85 ? 0.96 : (1 - mu) * 6;
          }
        }
        if (fx.age >= fx.duration) {
          if (fx.kind === "motes") {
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
      updateConnectors(now);
    };

    rebuildNodes();
    // Synchronous frame-0 layout & paint so re-renders NEVER flash a blank canvas
    for (const node of nodesById.values()) {
      if (!node.group.visible) continue;
      let yCursor = 0.09;
      const barScale = node.isSpotlight ? 1.16 : 0.82;
      for (const key of ["base", "cluster", "market", "surge", "conquest"]) {
        const seg = node.segMeshes[key];
        seg.curH = seg.targetH;
        seg.mat.opacity = node.curOpacity;
        if (seg.curH > 0.02) {
          seg.mesh.visible = true;
          seg.mesh.scale.set(barScale, seg.curH, barScale);
          seg.mesh.position.y = yCursor + seg.curH / 2;
          yCursor += seg.curH + 0.02;
        }
      }
      node.totalH = yCursor;
    }
    updateClashBeam(0, lastShownDuel, 0.7);
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);

    disposeScene = () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("click", onPointerClick);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      unitBoxGeo.dispose();
      unitEdgesGeo.dispose();
      padGeo.dispose();
      beamUnitGeo.dispose();
      beamGlowUnitGeo.dispose();
      orbGeo.dispose();
      orbHaloGeo.dispose();
      sparkGeo.dispose();
      renderer.dispose();
    };
  } else {
    stageHost.append(
      el("div", { class: "vi-arena-fallback" }, "3D WebGL unavailable — live data duels running in tactical deck below."),
    );
  }

  // =========================================================================
  // SELF-PLAYING AUTO-BATTLE SCHEDULER + 1-MINUTE REINFORCEMENT WAVES
  // =========================================================================
  let autoTimer = 0;

  function triggerClash() {
    if (session.getAlive().length < 2) {
      session = getOrCreateSession(deskFilter, true);
      lastShownDuel = null;
      syncSceneFromSession();
      renderDeck();
      renderDuelHud(null, 1);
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
    }, 3900);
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
    lastShownDuel = null;
    session = getOrCreateSession(deskFilter, true);
    syncSceneFromSession();
    renderDeck();
    renderDuelHud(null, 1);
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
      lastShownDuel = session.state.combatLog[0] || null;
      syncSceneFromSession();
      renderDeck();
      renderDuelHud(lastShownDuel, 2);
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

  lastShownDuel = session.state.combatLog[0] || null;
  renderDeck();
  renderDuelHud(lastShownDuel, 2);
  startAutoLoop();

  if (autoBattle && session.state.round === 0 && session.getAlive().length >= 2) {
    window.setTimeout(() => {
      if (section.isConnected && autoBattle && session.state.round === 0) {
        triggerClash();
      }
    }, 300);
  }

  return section;
}
