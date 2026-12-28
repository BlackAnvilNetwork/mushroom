/**
 * Mushroom Editorial Share Card Renderer v3 — Hand-Drawn Fantasy RPG Frame (1200x630 PNG)
 * Composites atmospheric slate-blue backdrop + clipped luminous gem bar fills behind
 * assets/img/share-card-frame.png, then renders razor-sharp foreground typography
 * inside verified pixel-measured bezel slots.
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
export const FRAME_ASSET_URL = "./assets/img/share-card-frame.webp";
export const FRAME_ASSET_FALLBACK_URL = "./assets/img/share-card-frame.png";

// Exact pixel-measured interior slots for assets/img/share-card-frame.png (1200x630)
const SLOTS = {
  topBanner: { x: 272, y: 99, maxW: 340 },
  leftBay: { x: 152, y: 158, w: 572, maxY: 458 },
  pillLeft: { cx: 906.5, cy: 79, maxW: 90 },
  pillRight: { cx: 1050.5, cy: 79, maxW: 92 },
  heroPortal: { cx: 962, cy: 222, w: 266, topY: 140, botY: 304 },
  emeraldBar: { x: 834, y: 332, w: 278, h: 23, textLeft: 850, textRight: 1092, cy: 343.5 },
  goldBar: { x: 834, y: 384, w: 266, h: 20, textLeft: 850, textRight: 1082, cy: 394 },
  bottomBar: { x: 802, y: 442, w: 326, h: 33, cx: 965, cy: 458.5, maxW: 296 },
};

let frameImgCache = null;
let frameImgPromise = null;

function loadFrameImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Load the hand-drawn frame (crisp RGBA WebP, ~219 KB) once and cache the decoded HTMLImageElement.
 * The original PNG is fetched ONLY if the WebP fails to load/decode.
 * Nothing is requested until Share Studio opens or a card render asks for the frame.
 * Gracefully resolves to null in headless/Node environments without Image support.
 */
export function preloadShareCardFrame(src = FRAME_ASSET_URL) {
  if (frameImgCache) return Promise.resolve(frameImgCache);
  if (typeof Image === "undefined") return Promise.resolve(null);
  if (!frameImgPromise) {
    frameImgPromise = loadFrameImage(src).then((img) => {
      if (img || src !== FRAME_ASSET_URL) return img;
      return loadFrameImage(FRAME_ASSET_FALLBACK_URL);
    }).then((img) => {
      if (img) frameImgCache = img;
      else frameImgPromise = null; // allow a retry on the next open
      return img;
    });
  }
  return frameImgPromise;
}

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

function ellipsizeToWidth(ctx, text, maxWidth) {
  const ell = "…";
  let s = String(text || "").trimEnd();
  if (ctx.measureText(s + ell).width <= maxWidth) return s + ell;
  const chars = Array.from(s);
  while (chars.length && ctx.measureText(chars.join("").trimEnd() + ell).width > maxWidth) chars.pop();
  const kept = chars.join("").trimEnd();
  if (kept) return kept + ell;
  // Degenerate slot: even the ellipsis alone is too wide, so keep only what fits.
  let bare = Array.from(s);
  while (bare.length && ctx.measureText(bare.join("")).width > maxWidth) bare.pop();
  return bare.join("");
}

// Split a single token that is wider than maxWidth into character chunks that each fit.
function breakLongWord(ctx, word, maxWidth) {
  const chunks = [];
  let cur = "";
  for (const ch of Array.from(word)) {
    if (cur && ctx.measureText(cur + ch).width > maxWidth) {
      chunks.push(cur);
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length || !(maxLines > 0)) return [];
  // Pre-break unbroken tokens (URLs, long compound words) so no line can exceed maxWidth.
  const pieces = [];
  for (const word of words) {
    if (ctx.measureText(word).width <= maxWidth) pieces.push({ text: word, join: " " });
    else breakLongWord(ctx, word, maxWidth).forEach((chunk, i) => pieces.push({ text: chunk, join: i === 0 ? " " : "" }));
  }

  const lines = [];
  let line = "";
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const test = line ? line + piece.join + piece.text : piece.text;
    if (!line || ctx.measureText(test).width <= maxWidth) {
      line = test;
      continue;
    }
    if (lines.length === maxLines - 1) {
      // This is the last allowed line: fold the rest in and ellipsize to fit.
      const rest = line + pieces.slice(i).map((p) => p.join + p.text).join("");
      lines.push(ellipsizeToWidth(ctx, rest, maxWidth));
      return lines;
    }
    lines.push(line);
    line = piece.text;
  }
  lines.push(line);
  return lines;
}

function fitSingleLine(ctx, text, maxWidth) {
  const raw = String(text || "").trim();
  if (!raw || ctx.measureText(raw).width <= maxWidth) return raw;
  return ellipsizeToWidth(ctx, raw, maxWidth);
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

function formatShortDate(ts) {
  const d = ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return "LIVE";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return `${months[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, "0")}`;
}

function shortDeskPill(desk) {
  const map = {
    markets: "MARKETS",
    business: "BUSINESS",
    geopolitics: "WORLD",
    world: "WORLD",
    earth: "EARTH",
    tech: "TECH",
    research: "RESEARCH",
    jobs: "JOBS",
    trending: "TRENDING",
    space: "SPACE",
  };
  return map[desk?.key] || cleanText(desk?.label || "GLOBAL", 9).toUpperCase();
}

function drawTextShadowed(ctx, text, x, y, { color = "#F8FAFC", shadow = "rgba(5, 10, 18, 0.85)", blur = 6, offsetY = 2, align = "left", baseline = "top" } = {}) {
  ctx.save();
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.shadowColor = shadow;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = offsetY;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function extractPortalKpi(signal, rel) {
  const m = signal?.metrics && typeof signal.metrics === "object" ? signal.metrics : {};

  if (typeof m.change_pct === "number" && Number.isFinite(m.change_pct)) {
    const tvl = fmtUsdCompact(m.tvl_usd);
    const price = fmtUsdCompact(m.price_usd);
    const chg7d = fmtSignedPct(m.change_7d);
    const subParts = [];
    if (tvl) subParts.push(`TVL ${tvl}`);
    else if (price) subParts.push(`PRICE ${price}`);
    if (chg7d) subParts.push(`7D ${chg7d}`);
    return {
      value: fmtSignedPct(m.change_pct),
      label: tvl ? "24H TVL FLOW" : "24H MARKET MOVE",
      sub: subParts.join(" · ") || "LIVE TELEMETRY",
      color: m.change_pct >= 0 ? "#6ee7b7" : "#fca5a5",
      bar2Label: "24H FLOW",
      bar2Val: fmtSignedPct(m.change_pct),
      bar2Pct: Math.max(14, Math.min(100, Math.round(Math.abs(m.change_pct)))),
    };
  }

  if (typeof m.magnitude === "number" && Number.isFinite(m.magnitude)) {
    return {
      value: `M ${m.magnitude.toFixed(1)}`,
      label: "SEISMIC MAGNITUDE",
      sub: m.depth_km ? `DEPTH ${Number(m.depth_km).toFixed(0)} KM` : "EARTH TELEMETRY",
      color: m.magnitude >= 5.5 ? "#fca5a5" : "#fde68a",
      bar2Label: "MAGNITUDE",
      bar2Val: `M ${m.magnitude.toFixed(1)}`,
      bar2Pct: Math.max(15, Math.min(100, Math.round((m.magnitude / 9) * 100))),
    };
  }

  if (typeof m.goldstein === "number" && Number.isFinite(m.goldstein)) {
    const g = m.goldstein;
    const articles = Number(m.articles || m.mentions || 0);
    return {
      value: `${g > 0 ? "+" : ""}${g.toFixed(1)}`,
      label: g < 0 ? "GOLDSTEIN ESCALATION" : "GOLDSTEIN INDEX",
      sub: articles ? `${articles} REPORTS · GDELT` : "GDELT 15-MIN SCALE",
      color: g <= -4 ? "#fca5a5" : g >= 4 ? "#6ee7b7" : "#fde68a",
      bar2Label: "INTENSITY",
      bar2Val: `${g > 0 ? "+" : ""}${g.toFixed(1)}/10`,
      bar2Pct: Math.max(14, Math.min(100, Math.round(Math.abs(g) * 10))),
    };
  }

  if (typeof m.tvl_usd === "number" && Number.isFinite(m.tvl_usd)) {
    return {
      value: fmtUsdCompact(m.tvl_usd),
      label: "TOTAL VALUE LOCKED",
      sub: "PROTOCOL LIQUIDITY",
      color: "#fde68a",
      bar2Label: "AUTHORITY",
      bar2Val: `${rel.score}/100`,
      bar2Pct: rel.score,
    };
  }

  const baseRaw = Number(signal?.baseScore ?? signal?.score);
  const authPct = Number.isFinite(baseRaw)
    ? Math.round(Math.max(12, Math.min(100, baseRaw <= 1.5 ? baseRaw * 100 : baseRaw)))
    : rel.score;

  return {
    value: `${rel.score}/100`,
    label: `TIER ${rel.tier} SIGNAL`,
    sub: "MULTI-SOURCE RANK",
    color: "#fde68a",
    bar2Label: "AUTHORITY",
    bar2Val: `${authPct}/100`,
    bar2Pct: authPct,
  };
}

/**
 * Draw the complete 1200x630 hand-drawn framed share card synchronously using the cached frame image.
 */
function paintCard(ctx, signal, { marketMatch = null, rankObj = null, frameImg = null } = {}) {
  const desk = resolveDeskInfo(signal);
  const rel = computeRelevancy(signal, rankObj);
  const market = extractMarketTensionSummary(signal, marketMatch);
  const kpi = market ? null : extractPortalKpi(signal, rel);
  const leadMetric = extractLeadMetric(signal);

  const title = cleanText(signal?.title || "Mushroom Global Intelligence Brief");
  const rawSummary = cleanText(signal?.soundByte || signal?.summary || signal?.why_it_matters || "");
  const source = cleanText(signal?.source || signal?.sourceId || "Mushroom", 28);
  const dateStr = formatShortDate(signal?.timestamp || signal?.fetchedAt);

  // =========================================================================
  // LAYER 1: ATMOSPHERIC DARK SLATE-BLUE BACKDROP (matches 78a779eb preview)
  // =========================================================================
  const bg = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  bg.addColorStop(0, "#121e2d");
  bg.addColorStop(0.5, "#1b2e43");
  bg.addColorStop(1, "#111c2b");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle warm atmospheric radial glow behind the left editorial bay
  const bayGlow = ctx.createRadialGradient(430, 290, 20, 430, 290, 380);
  bayGlow.addColorStop(0, "rgba(56, 98, 140, 0.28)");
  bayGlow.addColorStop(1, "rgba(17, 28, 43, 0)");
  ctx.fillStyle = bayGlow;
  ctx.fillRect(60, 90, 740, 460);

  // Cool crystalline portal glow behind the right ornate hero window
  const portalGlow = ctx.createRadialGradient(SLOTS.heroPortal.cx, SLOTS.heroPortal.cy, 15, SLOTS.heroPortal.cx, SLOTS.heroPortal.cy, 185);
  portalGlow.addColorStop(0, "rgba(96, 175, 235, 0.26)");
  portalGlow.addColorStop(0.65, "rgba(28, 54, 84, 0.22)");
  portalGlow.addColorStop(1, "rgba(12, 20, 32, 0.55)");
  ctx.fillStyle = portalGlow;
  ctx.fillRect(790, 118, 345, 212);

  // Recessed dark fills behind top-right twin pills
  ctx.fillStyle = "rgba(9, 16, 26, 0.78)";
  roundRectPath(ctx, 853, 63, 108, 32, 12);
  ctx.fill();
  roundRectPath(ctx, 996, 63, 110, 32, 12);
  ctx.fill();

  // =========================================================================
  // LAYER 2: CLIPPED LUMINOUS BAR FILLS (BEHIND THE HAND-DRAWN GOLD BEZELS!)
  // =========================================================================
  const bar1Pct = market ? market.yesPct : rel.score;
  const bar2Pct = market ? market.noPct : kpi.bar2Pct;

  // Bar 1 — Emerald Gem Bar
  {
    const b = SLOTS.emeraldBar;
    ctx.save();
    roundRectPath(ctx, b.x, b.y, b.w, b.h, 8);
    ctx.clip();
    ctx.fillStyle = "rgba(6, 22, 18, 0.88)";
    ctx.fillRect(b.x, b.y, b.w, b.h);

    const fillW = Math.max(12, Math.round((b.w * Math.max(0, Math.min(100, bar1Pct))) / 100));
    const g1 = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y);
    g1.addColorStop(0, "#059669");
    g1.addColorStop(0.55, "#10b981");
    g1.addColorStop(1, "#34d399");
    ctx.fillStyle = g1;
    ctx.fillRect(b.x, b.y, fillW, b.h);

    // Subtle top specular sheen
    ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
    ctx.fillRect(b.x, b.y, fillW, Math.round(b.h * 0.42));
    ctx.restore();
  }

  // Bar 2 — Gold/Amber Gem Bar
  {
    const b = SLOTS.goldBar;
    ctx.save();
    roundRectPath(ctx, b.x, b.y, b.w, b.h, 7);
    ctx.clip();
    ctx.fillStyle = "rgba(26, 17, 7, 0.88)";
    ctx.fillRect(b.x, b.y, b.w, b.h);

    const fillW = Math.max(12, Math.round((b.w * Math.max(0, Math.min(100, bar2Pct))) / 100));
    const g2 = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y);
    g2.addColorStop(0, "#b45309");
    g2.addColorStop(0.55, "#f59e0b");
    g2.addColorStop(1, "#fbbf24");
    ctx.fillStyle = g2;
    ctx.fillRect(b.x, b.y, fillW, b.h);

    ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
    ctx.fillRect(b.x, b.y, fillW, Math.round(b.h * 0.42));
    ctx.restore();
  }

  // Bar 3 — Bottom Ornate Pill Bar backdrop
  {
    const b = SLOTS.bottomBar;
    ctx.save();
    roundRectPath(ctx, b.x, b.y, b.w, b.h, 12);
    ctx.clip();
    const g3 = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    g3.addColorStop(0, "rgba(14, 24, 38, 0.92)");
    g3.addColorStop(1, "rgba(8, 15, 24, 0.96)");
    ctx.fillStyle = g3;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.restore();
  }

  // =========================================================================
  // LAYER 3: HAND-DRAWN FANTASY RPG FRAME OVERLAY (1200x630 RGBA PNG)
  // =========================================================================
  if (frameImg) {
    ctx.drawImage(frameImg, 0, 0, CARD_WIDTH, CARD_HEIGHT);
  } else {
    // Graceful procedural fallback if frame image hasn't decoded yet / offline unit test
    ctx.strokeStyle = "rgba(228, 177, 90, 0.45)";
    ctx.lineWidth = 2;
    roundRectPath(ctx, 20, 20, CARD_WIDTH - 40, CARD_HEIGHT - 40, 16);
    ctx.stroke();
  }

  // =========================================================================
  // LAYER 4: RAZOR-SHARP FOREGROUND TYPOGRAPHY INSIDE MEASURED SAFE SLOTS
  // =========================================================================

  // 4A. Top Mossy Stone Banner (right of golden mushroom medallion)
  {
    const bannerLabel = market ? "MUSHROOM · PRESS vs. MONEY" : "MUSHROOM · LIVE INTELLIGENCE";
    ctx.font = "700 13px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, fitSingleLine(ctx, bannerLabel, SLOTS.topBanner.maxW), SLOTS.topBanner.x, SLOTS.topBanner.y, {
      color: "#f6dc96",
      shadow: "rgba(0, 0, 0, 0.95)",
      blur: 5,
      offsetY: 1,
      align: "left",
      baseline: "middle",
    });
  }

  // 4B. Top-Right Twin Gold Pills
  {
    ctx.font = "700 12.5px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, fitSingleLine(ctx, `REL ${rel.score}`, SLOTS.pillLeft.maxW), SLOTS.pillLeft.cx, SLOTS.pillLeft.cy, {
      color: "#fde68a",
      shadow: "rgba(0, 0, 0, 0.92)",
      blur: 4,
      offsetY: 1,
      align: "center",
      baseline: "middle",
    });

    ctx.font = "700 11.5px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, fitSingleLine(ctx, shortDeskPill(desk), SLOTS.pillRight.maxW), SLOTS.pillRight.cx, SLOTS.pillRight.cy, {
      color: "#e0f2fe",
      shadow: "rgba(0, 0, 0, 0.92)",
      blur: 4,
      offsetY: 1,
      align: "center",
      baseline: "middle",
    });
  }

  // 4C. Main Left Editorial Bay (clipped strictly above clouds & clear of mushrooms)
  {
    const bay = SLOTS.leftBay;
    ctx.save();
    ctx.beginPath();
    ctx.rect(bay.x - 4, bay.y - 4, bay.w + 8, bay.maxY - bay.y + 8);
    ctx.clip();

    // Eyebrow: DOMAIN · SOURCE · DATE
    const eyebrow = [shortDeskPill(desk), source.toUpperCase(), dateStr].filter(Boolean).join("  ·  ");
    ctx.font = "600 13px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, fitSingleLine(ctx, eyebrow, bay.w), bay.x, bay.y, {
      color: "#f3c76e",
      shadow: "rgba(4, 10, 18, 0.9)",
      blur: 5,
      offsetY: 1,
    });

    // Bold Hero Headline
    const titleSize = title.length <= 24 ? 48 : title.length <= 54 ? 39 : title.length <= 92 ? 33 : 28;
    const titleLineH = Math.round(titleSize * 1.16);
    ctx.font = `600 ${titleSize}px 'Fraunces', Georgia, serif`;
    const titleLines = wrapLines(ctx, title, bay.w, 4);
    let yCur = bay.y + 30;
    for (const line of titleLines) {
      drawTextShadowed(ctx, line, bay.x, yCur, {
        color: "#F8FAFC",
        shadow: "rgba(5, 10, 20, 0.78)",
        blur: 10,
        offsetY: 2,
      });
      yCur += titleLineH;
    }

    // Subtle divider rule beneath headline
    const ruleY = yCur + 10;
    if (ruleY < bay.maxY - 56) {
      const ruleGrad = ctx.createLinearGradient(bay.x, ruleY, bay.x + 220, ruleY);
      ruleGrad.addColorStop(0, "rgba(243, 199, 110, 0.75)");
      ruleGrad.addColorStop(1, "rgba(243, 199, 110, 0)");
      ctx.fillStyle = ruleGrad;
      ctx.fillRect(bay.x, ruleY, 220, 2);
      yCur = ruleY + 14;
    } else {
      yCur += 10;
    }

    // Concise Summary / Deck (strictly above bottom floating islands!)
    let deck = rawSummary;
    if (!deck || deck.toLowerCase() === title.toLowerCase()) {
      deck = leadMetric
        ? `${leadMetric} — tracked live on Mushroom’s ${desk.label} desk.`
        : `Tracked live on Mushroom’s ${desk.label} desk via ${source}.`;
    }
    const remainingH = bay.maxY - yCur;
    const maxDeckLines = Math.min(3, Math.max(1, Math.floor(remainingH / 26)));
    if (remainingH >= 26) {
      ctx.font = "400 18.5px 'Outfit', system-ui, -apple-system, sans-serif";
      const deckLines = wrapLines(ctx, deck, bay.w, maxDeckLines);
      for (const line of deckLines) {
        drawTextShadowed(ctx, line, bay.x, yCur, {
          color: "#CBD5E1",
          shadow: "rgba(4, 10, 18, 0.85)",
          blur: 6,
          offsetY: 1,
        });
        yCur += 26;
      }
    }

    // Compact slate-glass stat chips if generous vertical room remains (e.g. short headlines)
    if (yCur + 82 <= bay.maxY) {
      const m = signal?.metrics && typeof signal.metrics === "object" ? signal.metrics : {};
      const chips = [];
      if (typeof m.tvl_usd === "number" && Number.isFinite(m.tvl_usd)) chips.push(["TVL", fmtUsdCompact(m.tvl_usd), "#fde68a"]);
      if (typeof m.change_7d === "number" && Number.isFinite(m.change_7d)) chips.push(["7D TREND", fmtSignedPct(m.change_7d), m.change_7d >= 0 ? "#6ee7b7" : "#fca5a5"]);
      if (typeof m.price_usd === "number" && Number.isFinite(m.price_usd) && chips.length < 2) chips.push(["PRICE", fmtUsdCompact(m.price_usd), "#fde68a"]);
      if (chips.length < 3) chips.push(["SOURCE", cleanText(source, 20), "#e2e8f0"]);
      if (chips.length < 3) chips.push(["TIER", `TIER ${rel.tier} · ${rel.score}/100`, "#6ee7b7"]);

      const chipY = yCur + 16;
      const chipGap = 10;
      const count = Math.min(3, chips.length);
      const chipW = Math.floor((bay.w - chipGap * (count - 1)) / count);
      const chipH = 54;
      for (let i = 0; i < count; i++) {
        const [lbl, val, col] = chips[i];
        const cx = bay.x + i * (chipW + chipGap);
        roundRectPath(ctx, cx, chipY, chipW, chipH, 9);
        ctx.fillStyle = "rgba(10, 18, 29, 0.62)";
        ctx.fill();
        ctx.strokeStyle = "rgba(243, 199, 110, 0.25)";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.font = "600 10px 'IBM Plex Mono', monospace";
        drawTextShadowed(ctx, lbl, cx + 12, chipY + 9, { color: "#94a3b8", blur: 2, offsetY: 1 });
        ctx.font = "600 15px 'Outfit', system-ui, sans-serif";
        drawTextShadowed(ctx, fitSingleLine(ctx, val, chipW - 24), cx + 12, chipY + 26, { color: col, blur: 4, offsetY: 1 });
      }
      yCur = chipY + chipH;
    }

    // Compact metadata footer line inside left bay if room remains
    if (yCur + 28 <= bay.maxY) {
      const tags = Array.isArray(signal?.tags) ? signal.tags.slice(0, 3).map((t) => "#" + cleanText(t, 16).toUpperCase()) : [];
      const metaBits = [...tags, `#${shortSignalId(signal).toUpperCase().slice(0, 8)}`].filter(Boolean);
      ctx.font = "500 12px 'IBM Plex Mono', monospace";
      drawTextShadowed(ctx, fitSingleLine(ctx, metaBits.join("  ·  "), bay.w), bay.x, Math.min(bay.maxY - 18, yCur + 14), {
        color: "#94a3b8",
        shadow: "rgba(4, 10, 18, 0.9)",
        blur: 4,
        offsetY: 1,
      });
    }

    ctx.restore();
  }

  // 4D. Right Ornate Hero Window (Misty Luminous Portal)
  {
    const p = SLOTS.heroPortal;
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.cx - p.w / 2, p.topY, p.w, p.botY - p.topY);
    ctx.clip();

    if (market) {
      const oddsStr = `${market.yesPct}% YES`;
      const oddsColor = market.yesPct >= 65 ? "#6ee7b7" : market.yesPct <= 25 ? "#fca5a5" : "#fde68a";
      ctx.font = "700 50px 'Outfit', system-ui, sans-serif";
      drawTextShadowed(ctx, fitSingleLine(ctx, oddsStr, p.w), p.cx, p.topY + 18, {
        color: oddsColor,
        shadow: "rgba(4, 10, 20, 0.9)",
        blur: 14,
        offsetY: 3,
        align: "center",
        baseline: "top",
      });

      // Concise market question centered below odds
      ctx.font = "500 15.5px 'Outfit', system-ui, sans-serif";
      const qLines = wrapLines(ctx, market.question, p.w - 14, 3);
      let qy = p.topY + 84;
      for (const line of qLines) {
        drawTextShadowed(ctx, line, p.cx, qy, {
          color: "#f1f5f9",
          shadow: "rgba(4, 10, 20, 0.95)",
          blur: 8,
          offsetY: 1,
          align: "center",
          baseline: "top",
        });
        qy += 22;
      }
    } else {
      const kpiSize = kpi.value.length > 7 ? 42 : 52;
      ctx.font = `700 ${kpiSize}px 'Outfit', system-ui, sans-serif`;
      drawTextShadowed(ctx, fitSingleLine(ctx, kpi.value, p.w), p.cx, p.topY + 24, {
        color: kpi.color,
        shadow: "rgba(4, 10, 20, 0.9)",
        blur: 14,
        offsetY: 3,
        align: "center",
        baseline: "top",
      });

      ctx.font = "700 12.5px 'IBM Plex Mono', monospace";
      drawTextShadowed(ctx, fitSingleLine(ctx, kpi.label, p.w - 10), p.cx, p.topY + 92, {
        color: "#fde68a",
        shadow: "rgba(4, 10, 20, 0.95)",
        blur: 6,
        offsetY: 1,
        align: "center",
        baseline: "top",
      });

      ctx.font = "500 15px 'Outfit', system-ui, sans-serif";
      drawTextShadowed(ctx, fitSingleLine(ctx, kpi.sub, p.w - 12), p.cx, p.topY + 118, {
        color: "#cbd5e1",
        shadow: "rgba(4, 10, 20, 0.95)",
        blur: 6,
        offsetY: 1,
        align: "center",
        baseline: "top",
      });
    }

    ctx.restore();
  }

  // 4E. Emerald Gem Bar Text (Bar 1)
  {
    const b = SLOTS.emeraldBar;
    const leftLbl = market ? "YES ODDS" : "RELEVANCY";
    const rightVal = market ? `${market.yesPct}%` : `${rel.score}/100`;

    ctx.font = "700 11.5px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, leftLbl, b.textLeft, b.cy, {
      color: "#f8fafc",
      shadow: "rgba(0, 0, 0, 0.95)",
      blur: 4,
      offsetY: 1,
      align: "left",
      baseline: "middle",
    });

    ctx.font = "700 12px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, rightVal, b.textRight, b.cy, {
      color: "#ffffff",
      shadow: "rgba(0, 0, 0, 0.95)",
      blur: 4,
      offsetY: 1,
      align: "right",
      baseline: "middle",
    });
  }

  // 4F. Gold/Amber Gem Bar Text (Bar 2 — clear of right-side diamond)
  {
    const b = SLOTS.goldBar;
    const leftLbl = market ? "NO ODDS" : kpi.bar2Label;
    const rightVal = market ? `${market.noPct}%` : kpi.bar2Val;

    ctx.font = "700 11px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, leftLbl, b.textLeft, b.cy, {
      color: "#f8fafc",
      shadow: "rgba(0, 0, 0, 0.95)",
      blur: 4,
      offsetY: 1,
      align: "left",
      baseline: "middle",
    });

    ctx.font = "700 11.5px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, rightVal, b.textRight, b.cy, {
      color: "#ffffff",
      shadow: "rgba(0, 0, 0, 0.95)",
      blur: 4,
      offsetY: 1,
      align: "right",
      baseline: "middle",
    });
  }

  // 4G. Bottom Ornate Pill Bar Text (Bar 3)
  {
    const b = SLOTS.bottomBar;
    const footerLabel = market
      ? market.venueLabel.toUpperCase()
      : `${source.toUpperCase()} · MUSHROOM`;

    ctx.font = "700 12.5px 'IBM Plex Mono', monospace";
    drawTextShadowed(ctx, fitSingleLine(ctx, footerLabel, b.maxW), b.cx, b.cy, {
      color: "#fde68a",
      shadow: "rgba(0, 0, 0, 0.95)",
      blur: 5,
      offsetY: 1,
      align: "center",
      baseline: "middle",
    });
  }
}

/**
 * Render a 1200x630 hand-drawn framed editorial share card onto a Canvas element.
 * If the frame asset is still decoding, paints immediately and automatically upgrades
 * the canvas once the PNG finishes loading.
 */
export function renderShareCardCanvas(signal, { marketMatch = null, rankObj = null, canvas = null } = {}) {
  const c = canvas || document.createElement("canvas");
  c.width = CARD_WIDTH;
  c.height = CARD_HEIGHT;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  paintCard(ctx, signal, { marketMatch, rankObj, frameImg: frameImgCache });

  if (!frameImgCache && typeof Image !== "undefined") {
    preloadShareCardFrame().then((img) => {
      if (img && c.getContext) {
        const nextCtx = c.getContext("2d");
        if (nextCtx) paintCard(nextCtx, signal, { marketMatch, rankObj, frameImg: img });
      }
    });
  }

  return c;
}

/**
 * Async helper that ensures the hand-drawn frame PNG and web fonts are loaded before rendering.
 */
export async function renderShareCardCanvasReady(signal, opts = {}) {
  const [img] = await Promise.all([
    preloadShareCardFrame(),
    typeof document !== "undefined" && document.fonts?.ready ? document.fonts.ready.catch(() => {}) : Promise.resolve(),
  ]);
  const c = opts.canvas || document.createElement("canvas");
  c.width = CARD_WIDTH;
  c.height = CARD_HEIGHT;
  const ctx = c.getContext("2d");
  if (ctx) paintCard(ctx, signal, { ...opts, frameImg: img });
  return c;
}

/**
 * Render card to a PNG Blob (always awaits hand-drawn frame decode first).
 */
export async function renderShareCardBlob(signal, opts = {}) {
  const canvas = await renderShareCardCanvasReady(signal, opts);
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
