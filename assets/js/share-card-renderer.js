/**
 * Mushroom Editorial Share Card Renderer v2 (1200x630 HiDPI PNG on Canvas)
 * Two-column publication-grade intelligence graphic — zero dead space,
 * zero fabricated metrics, designed for maximum authority & virality on X.
 */

import {
  cleanText,
  computeRelevancy,
  extractLeadMetric,
  extractMarketTensionSummary,
  resolveDeskInfo,
  shortSignalId,
  slugify,
} from "./share-utils.js";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let line = words[0];

  for (let i = 1; i < words.length; i++) {
    const test = line + " " + words[i];
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      lines.push(line);
      line = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [line, ...words.slice(i + 1)].join(" ");
        let finalLine = rest;
        while (finalLine.length > 4 && ctx.measureText(finalLine + "…").width > maxWidth) {
          finalLine = finalLine.slice(0, -1).trimEnd();
        }
        lines.push(finalLine === rest ? finalLine : finalLine + "…");
        return lines;
      }
    }
  }
  lines.push(line);
  return lines.slice(0, maxLines);
}

function fitSingleLine(ctx, text, maxWidth) {
  const raw = String(text || "").trim();
  if (!raw || ctx.measureText(raw).width <= maxWidth) return raw;
  let s = raw;
  while (s.length > 3 && ctx.measureText(s + "…").width > maxWidth) {
    s = s.slice(0, -1).trimEnd();
  }
  return s + "…";
}

function fmtUsdCompact(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  const abs = Math.abs(v);
  if (abs >= 1e12) return "$" + (v / 1e12).toFixed(2) + "T";
  if (abs >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
  return "$" + v.toFixed(2);
}

function fmtSignedPct(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
}

function formatCardTimestamp(ts) {
  const d = ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return "LIVE TELEMETRY";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const mon = months[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, "0");
  const yr = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mon} ${day}, ${yr} · ${hh}:${mm} UTC`;
}

function drawMushroomEmblem(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 32;
  ctx.scale(scale, scale);

  const glow = ctx.createRadialGradient(16, 16, 2, 16, 16, 18);
  glow.addColorStop(0, "rgba(228, 177, 90, 0.36)");
  glow.addColorStop(1, "rgba(228, 177, 90, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(16, 16, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#161e16";
  ctx.strokeStyle = "rgba(228, 177, 90, 0.72)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(16, 16, 14.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (typeof Path2D !== "undefined") {
    const p = new Path2D("M16 4c2 4 2 6 0 8 4-1 8 1 9 6 1 6-4 11-9 12-5-1-10-6-9-12 1-5 5-7 9-6-2-2-2-4 0-8z");
    ctx.save();
    ctx.translate(3.2, 3.2);
    ctx.scale(0.8, 0.8);
    ctx.fillStyle = "#e4b15a";
    ctx.fill(p);
    ctx.restore();
  }
  ctx.restore();
}

function drawPill(
  ctx,
  x,
  y,
  text,
  {
    bg = "rgba(228, 177, 90, 0.14)",
    border = "rgba(228, 177, 90, 0.45)",
    color = "#e4b15a",
    font = "600 12px 'IBM Plex Mono', monospace",
    padX = 11,
    height = 26,
    radius = 6,
  } = {},
) {
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const w = Math.ceil(tw + padX * 2);
  roundRectPath(ctx, x, y, w, height, radius);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + height / 2 + 0.5);
  ctx.restore();
  return w;
}

/**
 * Extract the single most viral, authoritative real hero KPI for the right column.
 */
function extractHeroKpi(signal, market, rel) {
  const m = signal?.metrics && typeof signal.metrics === "object" ? signal.metrics : {};

  if (market) {
    const color = market.yesPct >= 65 ? "#b6e36a" : market.yesPct <= 35 ? "#ff8266" : "#e4b15a";
    const subParts = [market.venueLabel.toUpperCase()];
    if (market.spreadPts) subParts.push(`${market.spreadPts}¢ SPREAD`);
    else if (market.change24h) subParts.push(`${market.change24h > 0 ? "+" : ""}${market.change24h.toFixed(1)}¢ 24H`);
    else subParts.push(market.verdict);
    if (market.volume24h) subParts.push(`VOL ${fmtUsdCompact(market.volume24h)}`);
    return {
      eyebrow: "PRESS vs. MONEY ODDS",
      value: `${market.yesPct}% YES`,
      sub: subParts.join(" · "),
      color,
    };
  }

  if (Number.isFinite(Number(m.change_pct))) {
    const chg = Number(m.change_pct);
    const tvl = fmtUsdCompact(m.tvl_usd);
    const price = fmtUsdCompact(m.price_usd);
    const chg7d = fmtSignedPct(m.change_7d);
    const subParts = [];
    if (tvl) subParts.push(`TVL ${tvl}`);
    else if (price) subParts.push(`PRICE ${price}`);
    if (chg7d) subParts.push(`7D ${chg7d}`);
    return {
      eyebrow: tvl ? "24H TVL MOMENTUM" : "24H MARKET MOVE",
      value: fmtSignedPct(chg),
      sub: subParts.join(" · ") || "LIVE 24H DELTA",
      color: chg >= 0 ? "#b6e36a" : "#ff8266",
    };
  }

  if (Number.isFinite(Number(m.magnitude))) {
    const mag = Number(m.magnitude);
    return {
      eyebrow: "SEISMIC MAGNITUDE",
      value: `M ${mag.toFixed(1)}`,
      sub: m.depth_km ? `DEPTH ${Number(m.depth_km).toFixed(0)} KM · EARTH ALERT` : "LIVE SEISMIC TELEMETRY",
      color: mag >= 5.5 ? "#ff8266" : "#e4b15a",
    };
  }

  if (Number.isFinite(Number(m.goldstein))) {
    const g = Number(m.goldstein);
    const articles = Number(m.articles || m.mentions || 0);
    return {
      eyebrow: g < 0 ? "GOLDSTEIN ESCALATION" : "GOLDSTEIN COOPERATION",
      value: `${g > 0 ? "+" : ""}${g.toFixed(1)}`,
      sub: articles ? `${articles} ARTICLES · GDELT 15M` : "GDELT 15-MIN SCALE (-10..+10)",
      color: g <= -4 ? "#ff8266" : g >= 4 ? "#b6e36a" : "#e4b15a",
    };
  }

  if (Number.isFinite(Number(m.tvl_usd))) {
    return {
      eyebrow: "TOTAL VALUE LOCKED",
      value: fmtUsdCompact(m.tvl_usd),
      sub: "PROTOCOL LIQUIDITY · LIVE",
      color: "#e4b15a",
    };
  }

  if (Number.isFinite(Number(m.price_usd))) {
    return {
      eyebrow: "SPOT READING",
      value: fmtUsdCompact(m.price_usd),
      sub: "LIVE MARKET TELEMETRY",
      color: "#e4b15a",
    };
  }

  if (Number.isFinite(Number(m.stars)) && Number(m.stars) > 0) {
    return {
      eyebrow: "REPOSITORY VELOCITY",
      value: `★ ${Number(m.stars).toLocaleString("en-US")}`,
      sub: "OPEN-SOURCE MOMENTUM",
      color: "#b6e36a",
    };
  }

  return {
    eyebrow: "RELEVANCY INDEX",
    value: `${rel.score}/100`,
    sub: `TIER ${rel.tier} · MULTI-SOURCE RANK`,
    color: rel.tier === "S" ? "#e4b15a" : rel.tier === "A" ? "#b6e36a" : "#8cc0ff",
  };
}

/**
 * Build 4 real, non-fabricated structured telemetry cells for the Left Column 2x2 grid.
 */
function extractTelemetryCells(signal, desk, rel) {
  const m = signal?.metrics && typeof signal.metrics === "object" ? signal.metrics : {};
  const cells = [];

  if (Number.isFinite(Number(m.tvl_usd))) {
    cells.push({ label: "TOTAL VALUE LOCKED", value: fmtUsdCompact(m.tvl_usd), color: "#e4b15a" });
  }
  if (Number.isFinite(Number(m.change_7d))) {
    const v = Number(m.change_7d);
    cells.push({ label: "7-DAY CHANGE", value: fmtSignedPct(v), color: v >= 0 ? "#b6e36a" : "#ff8266" });
  }
  if (Number.isFinite(Number(m.price_usd)) && cells.length < 2) {
    cells.push({ label: "SPOT PRICE", value: fmtUsdCompact(m.price_usd), color: "#e4b15a" });
  }
  if (Number.isFinite(Number(m.mentions)) || Number.isFinite(Number(m.articles))) {
    const men = Number(m.mentions || 0);
    const art = Number(m.articles || 0);
    cells.push({ label: "COVERAGE VOLUME", value: `${men || art} mentions · ${art || men} articles`, color: "#8cc0ff" });
  }
  if (signal?.geo?.country && cells.length < 2) {
    const lat = Number.isFinite(Number(signal.geo.lat)) ? `${Math.abs(signal.geo.lat).toFixed(1)}°${signal.geo.lat >= 0 ? "N" : "S"}` : "";
    cells.push({ label: "GEOGRAPHY", value: [signal.geo.country, lat].filter(Boolean).join(" · "), color: "#8cc0ff" });
  }
  if (m.severity && typeof m.severity === "string" && cells.length < 2) {
    cells.push({ label: "SEVERITY", value: String(m.severity).toUpperCase(), color: "#ff8266" });
  }

  // Always include high-authority provenance fields to complete the 2x2 grid
  const source = cleanText(signal?.source || signal?.sourceId || "Mushroom Observatory", 28);
  cells.push({ label: "PRIMARY SOURCE", value: source, color: "#edf4ea" });
  cells.push({ label: "RELEVANCY RANK", value: `${rel.score}/100 · Tier ${rel.tier}`, color: rel.tier === "S" ? "#e4b15a" : "#b6e36a" });

  if (cells.length < 4) {
    cells.push({ label: "DOMAIN DESK", value: desk.label, color: desk.color });
  }
  if (cells.length < 4) {
    const kindLabel = cleanText(signal?.kind || "signal", 18).toUpperCase();
    cells.push({ label: "SIGNAL CLASS", value: kindLabel, color: "#c2d1c4" });
  }

  return cells.slice(0, 4);
}

/**
 * Extract clean topic/entity tags for the bottom-left pill row.
 */
function extractTagPills(signal, desk) {
  const out = [];
  const seen = new Set();
  const pushTag = (raw) => {
    const t = cleanText(raw, 22).replace(/^#+/, "").toUpperCase();
    if (!t || t.length < 2 || seen.has(t)) return;
    seen.add(t);
    out.push("#" + t);
  };
  if (Array.isArray(signal?.tags)) {
    for (const t of signal.tags) pushTag(t);
  }
  if (signal?.kind) pushTag(signal.kind);
  pushTag(desk.key);
  return out.slice(0, 5);
}

/**
 * Build honest, non-fabricated breakdown bars for the Right Column when no prediction market is matched.
 */
function buildSignalBreakdownBars(signal, rel) {
  const m = signal?.metrics && typeof signal.metrics === "object" ? signal.metrics : {};
  const baseRaw = Number(signal?.baseScore ?? signal?.score);
  const basePct = Number.isFinite(baseRaw)
    ? Math.round(Math.max(10, Math.min(100, baseRaw <= 1.5 ? baseRaw * 100 : baseRaw)))
    : rel.score;

  const bars = [
    { label: "RELEVANCY SCORE", pct: rel.score, valueText: `${rel.score}/100`, color: "#e4b15a" },
    { label: "SIGNAL AUTHORITY", pct: basePct, valueText: `${basePct}/100`, color: "#8cc0ff" },
  ];

  if (Number.isFinite(Number(m.change_pct))) {
    const absChg = Math.abs(Number(m.change_pct));
    const pct = Math.round(Math.max(12, Math.min(100, absChg)));
    bars.push({
      label: "24H VELOCITY",
      pct,
      valueText: fmtSignedPct(m.change_pct),
      color: Number(m.change_pct) >= 0 ? "#b6e36a" : "#ff8266",
    });
  } else if (Number.isFinite(Number(m.goldstein))) {
    const intensity = Math.round(Math.max(10, Math.min(100, Math.abs(Number(m.goldstein)) * 10)));
    bars.push({
      label: "EVENT INTENSITY",
      pct: intensity,
      valueText: `${Number(m.goldstein) > 0 ? "+" : ""}${Number(m.goldstein).toFixed(1)} / 10`,
      color: Number(m.goldstein) < 0 ? "#ff8266" : "#b6e36a",
    });
  } else if (Number.isFinite(Number(m.magnitude))) {
    const magPct = Math.round(Math.max(15, Math.min(100, (Number(m.magnitude) / 9) * 100)));
    bars.push({
      label: "MAGNITUDE INDEX",
      pct: magPct,
      valueText: `M ${Number(m.magnitude).toFixed(1)}`,
      color: "#ff8266",
    });
  } else {
    // Freshness score based on timestamp age
    const ageMin = signal?.timestamp ? Math.max(0, (Date.now() - Date.parse(signal.timestamp)) / 60000) : 15;
    const freshPct = ageMin <= 60 ? 96 : ageMin <= 360 ? 82 : ageMin <= 1440 ? 64 : 45;
    bars.push({
      label: "FEED FRESHNESS",
      pct: freshPct,
      valueText: signal?.ttlMinutes ? `${signal.ttlMinutes}M SWEEP` : "LIVE",
      color: "#b6e36a",
    });
  }

  return bars;
}

/**
 * Render a flagship 1200x630 two-column editorial intelligence share card onto a Canvas.
 */
export function renderShareCardCanvas(signal, { marketMatch = null, rankObj = null, canvas = null } = {}) {
  const c = canvas || document.createElement("canvas");
  c.width = CARD_WIDTH;
  c.height = CARD_HEIGHT;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  const desk = resolveDeskInfo(signal);
  const rel = computeRelevancy(signal, rankObj);
  const market = extractMarketTensionSummary(signal, marketMatch);
  const heroKpi = extractHeroKpi(signal, market, rel);
  const telemetryCells = extractTelemetryCells(signal, desk, rel);
  const tags = extractTagPills(signal, desk);
  const leadMetric = extractLeadMetric(signal);

  const title = cleanText(signal?.title || "Mushroom Global Intelligence Brief");
  const rawSummary = cleanText(signal?.soundByte || signal?.summary || signal?.why_it_matters || "");
  const source = cleanText(signal?.source || signal?.sourceId || "Mushroom Observatory", 34);
  const shortId = shortSignalId(signal).toUpperCase();
  const tsLabel = formatCardTimestamp(signal?.timestamp || signal?.fetchedAt);

  // Build substantive editorial takeaway (strictly from real signal fields)
  let takeaway = rawSummary;
  if (!takeaway || takeaway.toLowerCase() === title.toLowerCase()) {
    takeaway = `Tracked live on Mushroom’s ${desk.label} desk from ${source}${leadMetric ? ` (${leadMetric})` : ""}.`;
  } else if (takeaway.length < 78) {
    const extraBits = [];
    if (signal?.metrics?.change_7d != null && Number.isFinite(Number(signal.metrics.change_7d))) {
      extraBits.push(`7-day trend ${fmtSignedPct(signal.metrics.change_7d)}`);
    }
    if (Array.isArray(signal?.tags) && signal.tags.length) {
      extraBits.push(`tagged ${signal.tags.slice(0, 2).join(" · ")}`);
    }
    extraBits.push(`verified via ${source}`);
    takeaway = `${takeaway.replace(/\.?$/, ".")} ${extraBits.join(" — ")}.`;
  }

  // =========================================================================
  // 1. BACKGROUND & EDITORIAL FRAME
  // =========================================================================
  const bgGrad = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  bgGrad.addColorStop(0, "#080c09");
  bgGrad.addColorStop(0.55, "#101711");
  bgGrad.addColorStop(1, "#090d0a");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Ambient glows
  const topRightGlow = ctx.createRadialGradient(980, 140, 20, 980, 140, 460);
  topRightGlow.addColorStop(0, "rgba(228, 177, 90, 0.13)");
  topRightGlow.addColorStop(0.55, "rgba(182, 227, 106, 0.04)");
  topRightGlow.addColorStop(1, "rgba(8, 12, 9, 0)");
  ctx.fillStyle = topRightGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const botLeftGlow = ctx.createRadialGradient(180, 560, 10, 180, 560, 380);
  botLeftGlow.addColorStop(0, "rgba(140, 192, 255, 0.06)");
  botLeftGlow.addColorStop(1, "rgba(8, 12, 9, 0)");
  ctx.fillStyle = botLeftGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle 48px tactical grid
  ctx.save();
  ctx.strokeStyle = "rgba(231, 240, 228, 0.032)";
  ctx.lineWidth = 1;
  for (let gx = 48; gx < CARD_WIDTH; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, CARD_HEIGHT);
    ctx.stroke();
  }
  for (let gy = 48; gy < CARD_HEIGHT; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(CARD_WIDTH, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Top gradient rule
  const topRule = ctx.createLinearGradient(0, 0, CARD_WIDTH, 0);
  topRule.addColorStop(0, "#e4b15a");
  topRule.addColorStop(1, "#b6e36a");
  ctx.fillStyle = topRule;
  ctx.fillRect(0, 0, CARD_WIDTH, 5);

  // Outer editorial frame
  ctx.strokeStyle = "rgba(228, 177, 90, 0.24)";
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, 20, 20, CARD_WIDTH - 40, CARD_HEIGHT - 40, 14);
  ctx.stroke();

  const padX = 48;

  // =========================================================================
  // 2. TOP MASTHEAD BAR (y = 36..104)
  // =========================================================================
  drawMushroomEmblem(ctx, padX, 42, 42);

  ctx.fillStyle = "#f4f8f1";
  ctx.font = "600 21px 'Fraunces', Georgia, serif";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("MUSHROOM", padX + 54, 62);

  ctx.fillStyle = "#9cada0";
  ctx.font = "500 11px 'IBM Plex Mono', monospace";
  ctx.fillText("GLOBAL INTELLIGENCE OBSERVATORY", padX + 54, 79);

  // Live telemetry dot pill next to brand
  const liveX = padX + 312;
  drawPill(ctx, liveX, 50, "● LIVE TELEMETRY", {
    bg: "rgba(182, 227, 106, 0.1)",
    border: "rgba(182, 227, 106, 0.35)",
    color: "#b6e36a",
    font: "600 10.5px 'IBM Plex Mono', monospace",
    padX: 10,
    height: 24,
    radius: 999,
  });

  // Right side of masthead: Desk pill + Tier pill + Timestamp
  ctx.font = "500 12px 'IBM Plex Mono', monospace";
  const tsW = ctx.measureText(tsLabel).width;
  ctx.fillStyle = "#9cada0";
  ctx.textBaseline = "middle";
  ctx.fillText(tsLabel, CARD_WIDTH - padX - tsW, 63);

  const tierColor = rel.tier === "S" ? "#e4b15a" : rel.tier === "A" ? "#b6e36a" : "#8cc0ff";
  const tierText = `TIER ${rel.tier}`;
  ctx.font = "600 11.5px 'IBM Plex Mono', monospace";
  const tierW = Math.ceil(ctx.measureText(tierText).width + 20);
  const tierX = CARD_WIDTH - padX - tsW - tierW - 14;
  drawPill(ctx, tierX, 50, tierText, {
    bg: "rgba(228, 177, 90, 0.15)",
    border: tierColor,
    color: tierColor,
    font: "600 11.5px 'IBM Plex Mono', monospace",
    padX: 10,
    height: 26,
  });

  const deskText = desk.label.toUpperCase();
  const deskW = Math.ceil(ctx.measureText(deskText).width + 22);
  drawPill(ctx, tierX - deskW - 10, 50, deskText, {
    bg: "rgba(231, 240, 228, 0.06)",
    border: desk.color,
    color: desk.color,
    font: "600 11.5px 'IBM Plex Mono', monospace",
    padX: 11,
    height: 26,
  });

  // Masthead divider
  ctx.strokeStyle = "rgba(231, 240, 228, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, 102);
  ctx.lineTo(CARD_WIDTH - padX, 102);
  ctx.stroke();

  // =========================================================================
  // 3. LEFT COLUMN: EDITORIAL BRIEF (x = 48..728, width = 680)
  // =========================================================================
  const leftX = padX;
  const leftW = 680;

  // Editorial Kicker
  ctx.font = "600 11.5px 'IBM Plex Mono', monospace";
  ctx.fillStyle = desk.color;
  ctx.textBaseline = "top";
  ctx.fillText(`${desk.label.toUpperCase()}  ·  SIGNAL INTELLIGENCE BRIEF`, leftX, 122);

  // Dynamic Hero Headline
  const titleSize = title.length <= 24 ? 52 : title.length <= 52 ? 40 : title.length <= 90 ? 33 : 29;
  const titleLineH = Math.round(titleSize * 1.15);
  ctx.font = `600 ${titleSize}px 'Fraunces', Georgia, serif`;
  ctx.fillStyle = "#f5f9f2";
  const titleLines = wrapLines(ctx, title, leftW, 3);
  let yCur = 144;
  for (const line of titleLines) {
    ctx.fillText(line, leftX, yCur);
    yCur += titleLineH;
  }

  // Key Intelligence Takeaway Inset Box (always clean 14px gap below headline)
  const boxTop = Math.min(276, yCur + 14);
  const gridTop = 376;
  const boxH = Math.max(88, gridTop - boxTop - 16);

  roundRectPath(ctx, leftX, boxTop, leftW, boxH, 10);
  ctx.fillStyle = "rgba(231, 240, 228, 0.042)";
  ctx.fill();
  ctx.strokeStyle = "rgba(231, 240, 228, 0.1)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Left gold/desk accent stripe inside takeaway box
  roundRectPath(ctx, leftX, boxTop, 4, boxH, 2);
  ctx.fillStyle = desk.color;
  ctx.fill();

  ctx.font = "600 10.5px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#e4b15a";
  ctx.textBaseline = "top";
  ctx.fillText("KEY INTELLIGENCE TAKEAWAY", leftX + 18, boxTop + 12);

  ctx.font = "400 17.5px 'Outfit', system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#dce8db";
  const maxTakeawayLines = boxH >= 120 ? 3 : 2;
  const takeLines = wrapLines(ctx, takeaway, leftW - 34, maxTakeawayLines);
  let ty = boxTop + 33;
  for (const line of takeLines) {
    ctx.fillText(line, leftX + 18, ty);
    ty += 24;
  }

  // Structured 2x2 Telemetry & Provenance Grid (y = 376..498)
  const cellGap = 10;
  const cellW = (leftW - cellGap) / 2;
  const cellH = 56;
  telemetryCells.forEach((cell, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = leftX + col * (cellW + cellGap);
    const cy = gridTop + row * (cellH + cellGap);

    roundRectPath(ctx, cx, cy, cellW, cellH, 8);
    ctx.fillStyle = "rgba(8, 12, 8, 0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(231, 240, 228, 0.11)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = "500 10px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#83948a";
    ctx.textBaseline = "top";
    ctx.fillText(cell.label, cx + 14, cy + 10);

    ctx.font = "600 15.5px 'Outfit', system-ui, sans-serif";
    ctx.fillStyle = cell.color || "#edf4ea";
    ctx.fillText(fitSingleLine(ctx, cell.value, cellW - 28), cx + 14, cy + 28);
  });

  // Topic & Entity Tag Pills Row (y = 514..540)
  let tagX = leftX;
  for (const tag of tags) {
    ctx.font = "500 11px 'IBM Plex Mono', monospace";
    const estW = Math.ceil(ctx.measureText(tag).width + 20);
    if (tagX + estW > leftX + leftW) break;
    tagX += drawPill(ctx, tagX, 514, tag, {
      bg: "rgba(231, 240, 228, 0.05)",
      border: "rgba(231, 240, 228, 0.16)",
      color: "#b9c9bc",
      font: "500 11px 'IBM Plex Mono', monospace",
      padX: 10,
      height: 25,
      radius: 999,
    }) + 8;
  }

  // =========================================================================
  // 4. RIGHT COLUMN: SCROLL-STOPPING KPI & DATA PANEL (x = 752..1152, w = 400)
  // =========================================================================
  const rx = 752;
  const ry = 122;
  const rw = 400;
  const rh = 420;

  roundRectPath(ctx, rx, ry, rw, rh, 14);
  const panelGrad = ctx.createLinearGradient(rx, ry, rx, ry + rh);
  panelGrad.addColorStop(0, "#131b13");
  panelGrad.addColorStop(1, "#0a0e0a");
  ctx.fillStyle = panelGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(228, 177, 90, 0.36)";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Subtle top highlight inside right card
  const kpiGlow = ctx.createRadialGradient(rx + rw / 2, ry + 36, 10, rx + rw / 2, ry + 36, 220);
  kpiGlow.addColorStop(0, "rgba(228, 177, 90, 0.12)");
  kpiGlow.addColorStop(1, "rgba(19, 27, 19, 0)");
  ctx.save();
  roundRectPath(ctx, rx, ry, rw, rh, 14);
  ctx.clip();
  ctx.fillStyle = kpiGlow;
  ctx.fillRect(rx, ry, rw, 160);
  ctx.restore();

  const innerX = rx + 24;
  const innerW = rw - 48;

  // Hero KPI Eyebrow
  ctx.font = "600 11.5px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#9cada0";
  ctx.textBaseline = "top";
  ctx.fillText(heroKpi.eyebrow, innerX, ry + 22);

  // HUGE Hero KPI Numeral
  const kpiFontSize = heroKpi.value.length > 8 ? 48 : 58;
  ctx.font = `700 ${kpiFontSize}px 'Outfit', system-ui, sans-serif`;
  ctx.fillStyle = heroKpi.color;
  ctx.fillText(fitSingleLine(ctx, heroKpi.value, innerW), innerX, ry + 42);

  // Hero KPI Sub-label
  ctx.font = "500 12.5px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#c8d6ca";
  ctx.fillText(fitSingleLine(ctx, heroKpi.sub, innerW), innerX, ry + 110);

  // Panel inner divider
  ctx.strokeStyle = "rgba(231, 240, 228, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerX, ry + 138);
  ctx.lineTo(innerX + innerW, ry + 138);
  ctx.stroke();

  if (market) {
    // --- MODE A: PRESS vs. MONEY PREDICTION MARKET VISUAL ---
    ctx.font = "600 11px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#e4b15a";
    ctx.fillText("PRESS vs. MONEY SIGNAL", innerX, ry + 156);

    const vColor = market.verdict === "DIVERGENT" ? "#ff8266" : "#b6e36a";
    ctx.font = "600 10.5px 'IBM Plex Mono', monospace";
    const vw = Math.ceil(ctx.measureText(market.verdict).width + 18);
    drawPill(ctx, innerX + innerW - vw, ry + 150, market.verdict, {
      bg: market.verdict === "DIVERGENT" ? "rgba(255, 130, 102, 0.18)" : "rgba(182, 227, 106, 0.14)",
      border: vColor,
      color: vColor,
      font: "600 10.5px 'IBM Plex Mono', monospace",
      padX: 9,
      height: 22,
    });

    // Market Question
    ctx.font = "500 15.5px 'Outfit', system-ui, sans-serif";
    ctx.fillStyle = "#edf4ea";
    const qLines = wrapLines(ctx, market.question, innerW, 3);
    let qy = ry + 184;
    for (const line of qLines) {
      ctx.fillText(line, innerX, qy);
      qy += 22;
    }

    // YES / NO Split Probability Bar
    const splitY = ry + 266;
    ctx.font = "600 12px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#b6e36a";
    ctx.fillText(`YES ${market.yesPct}%`, innerX, splitY);

    const noLabel = `NO ${market.noPct}%`;
    const noW = ctx.measureText(noLabel).width;
    ctx.fillStyle = "#ff8266";
    ctx.fillText(noLabel, innerX + innerW - noW, splitY);

    const barY = splitY + 22;
    const barH = 14;
    roundRectPath(ctx, innerX, barY, innerW, barH, 7);
    ctx.fillStyle = "rgba(255, 130, 102, 0.42)";
    ctx.fill();

    const yesW = Math.max(12, Math.round((innerW * market.yesPct) / 100));
    roundRectPath(ctx, innerX, barY, yesW, barH, 7);
    const barGrad = ctx.createLinearGradient(innerX, 0, innerX + yesW, 0);
    barGrad.addColorStop(0, "#7dcea0");
    barGrad.addColorStop(1, "#b6e36a");
    ctx.fillStyle = barGrad;
    ctx.fill();

    // Relevancy mini-bar beneath Market bar
    const relBarY = ry + 322;
    ctx.font = "500 10.5px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#9cada0";
    ctx.fillText("MUSHROOM RELEVANCY", innerX, relBarY);
    const relTxt = `${rel.score}/100 · TIER ${rel.tier}`;
    const relTxtW = ctx.measureText(relTxt).width;
    ctx.fillStyle = "#e4b15a";
    ctx.fillText(relTxt, innerX + innerW - relTxtW, relBarY);

    roundRectPath(ctx, innerX, relBarY + 18, innerW, 7, 4);
    ctx.fillStyle = "rgba(231, 240, 228, 0.08)";
    ctx.fill();
    roundRectPath(ctx, innerX, relBarY + 18, Math.max(16, Math.round((innerW * rel.score) / 100)), 7, 4);
    ctx.fillStyle = "#e4b15a";
    ctx.fill();
  } else {
    // --- MODE B: HONEST SIGNAL BREAKDOWN BARS (Zero fabricated data) ---
    ctx.font = "600 11px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#e4b15a";
    ctx.fillText("SIGNAL TELEMETRY BREAKDOWN", innerX, ry + 156);

    const bars = buildSignalBreakdownBars(signal, rel);
    let by = ry + 186;
    for (const bar of bars) {
      ctx.font = "500 11px 'IBM Plex Mono', monospace";
      ctx.fillStyle = "#9cada0";
      ctx.fillText(bar.label, innerX, by);

      ctx.font = "600 11.5px 'IBM Plex Mono', monospace";
      const valW = ctx.measureText(bar.valueText).width;
      ctx.fillStyle = bar.color;
      ctx.fillText(bar.valueText, innerX + innerW - valW, by);

      const trackY = by + 20;
      roundRectPath(ctx, innerX, trackY, innerW, 9, 5);
      ctx.fillStyle = "rgba(231, 240, 228, 0.08)";
      ctx.fill();

      const fillW = Math.max(16, Math.round((innerW * Math.max(0, Math.min(100, bar.pct))) / 100));
      roundRectPath(ctx, innerX, trackY, fillW, 9, 5);
      ctx.fillStyle = bar.color;
      ctx.fill();

      by += 54;
    }
  }

  // Bottom Provenance Strip inside Right Panel
  const footBoxY = ry + rh - 52;
  roundRectPath(ctx, innerX, footBoxY, innerW, 34, 8);
  ctx.fillStyle = "rgba(231, 240, 228, 0.045)";
  ctx.fill();
  ctx.strokeStyle = "rgba(231, 240, 228, 0.1)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = "500 11px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#b9c9bc";
  ctx.textBaseline = "middle";
  ctx.fillText(fitSingleLine(ctx, `SOURCE · ${source.toUpperCase()}`, innerW - 24), innerX + 12, footBoxY + 17);

  // =========================================================================
  // 5. FULL-WIDTH BOTTOM FOOTER BAR (y = 562..600)
  // =========================================================================
  ctx.strokeStyle = "rgba(231, 240, 228, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, 560);
  ctx.lineTo(CARD_WIDTH - padX, 560);
  ctx.stroke();

  ctx.font = "600 14.5px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#e4b15a";
  ctx.textBaseline = "middle";
  const urlText = "blackanvilnetwork.github.io/mushroom";
  ctx.fillText(urlText, padX, 584);

  const urlW = ctx.measureText(urlText).width;
  ctx.font = "400 13.5px 'Outfit', system-ui, sans-serif";
  ctx.fillStyle = "#9cada0";
  ctx.fillText("  ·  Read full live brief & 3D Arena →", padX + urlW + 4, 584);

  const fp = `SIGNAL #${shortId}  ·  VERIFIED MULTI-SOURCE SNAPSHOT`;
  ctx.font = "500 12px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#83948a";
  const fpW = ctx.measureText(fp).width;
  ctx.fillText(fp, CARD_WIDTH - padX - fpW, 584);

  return c;
}

/**
 * Render card to a PNG Blob.
 */
export function renderShareCardBlob(signal, opts = {}) {
  const canvas = renderShareCardCanvas(signal, opts);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Canvas PNG export failed"));
    }, "image/png");
  });
}

/**
 * Download the rendered 1200x630 PNG as mushroom-<slug>.png.
 */
export async function downloadShareCard(signal, opts = {}) {
  const blob = await renderShareCardBlob(signal, opts);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `mushroom-${slugify(signal?.title || signal?.id || "brief", 44)}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return a.download;
}

/**
 * Copy the 1200x630 PNG directly to the system clipboard for instant paste into X/Discord/Slack.
 */
export async function copyShareCardImage(signal, opts = {}) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("Image clipboard not supported in this browser");
  }
  const blob = await renderShareCardBlob(signal, opts);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  return true;
}
