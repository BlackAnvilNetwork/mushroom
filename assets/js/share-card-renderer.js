/**
 * Mushroom Editorial Share Card Renderer (1200x630 HiDPI PNG on Canvas)
 * Zero dependencies — renders a Bloomberg/Economist-grade intelligence graphic
 * tailored for X, Discord, Slack, LinkedIn, and iMessage.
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
        // Consume remaining words into final line and clamp with ellipsis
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

function formatCardTimestamp(ts) {
  const d = ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return "LIVE BRIEF";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const mon = months[d.getUTCMonth()];
  const day = String(d.getUTCDate()).padStart(2, "0");
  const yr = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mon} ${day}, ${yr} · ${hh}:${mm} UTC`;
}

/**
 * Draw the Mushroom SVG emblem natively on 2D canvas.
 */
function drawMushroomEmblem(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 32;
  ctx.scale(scale, scale);

  // Subtle glow halo
  const glow = ctx.createRadialGradient(16, 16, 2, 16, 16, 18);
  glow.addColorStop(0, "rgba(228, 177, 90, 0.34)");
  glow.addColorStop(1, "rgba(228, 177, 90, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(16, 16, 18, 0, Math.PI * 2);
  ctx.fill();

  // Badge circle
  ctx.fillStyle = "#161e16";
  ctx.strokeStyle = "rgba(228, 177, 90, 0.65)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(16, 16, 14.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Exact Mushroom path from index.html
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

function drawPill(ctx, x, y, text, { bg, border, color, font = "600 13px 'IBM Plex Mono', monospace", padX = 12, height = 28 } = {}) {
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const w = Math.ceil(tw + padX * 2);
  roundRectPath(ctx, x, y, w, height, 6);
  ctx.fillStyle = bg || "rgba(228, 177, 90, 0.14)";
  ctx.fill();
  ctx.strokeStyle = border || "rgba(228, 177, 90, 0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = color || "#e4b15a";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + height / 2 + 0.5);
  ctx.restore();
  return w;
}

/**
 * Render a 1200x630 editorial intelligence share card onto a Canvas element.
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
  const leadMetric = extractLeadMetric(signal);
  const title = cleanText(signal?.title || "Mushroom Global Intelligence Brief");
  const summary = cleanText(signal?.soundByte || signal?.summary || signal?.why_it_matters || "");
  const source = cleanText(signal?.source || signal?.sourceId || "Mushroom Observatory", 38);
  const shortId = shortSignalId(signal).toUpperCase();
  const tsLabel = formatCardTimestamp(signal?.timestamp || signal?.fetchedAt);

  // 1. Deep Obsidian Editorial Background
  const bgGrad = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  bgGrad.addColorStop(0, "#090d0a");
  bgGrad.addColorStop(0.55, "#111711");
  bgGrad.addColorStop(1, "#0b110d");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle ambient glow in top-right keyed to desk color
  const deskGlow = ctx.createRadialGradient(CARD_WIDTH - 140, 80, 20, CARD_WIDTH - 140, 80, 480);
  deskGlow.addColorStop(0, "rgba(228, 177, 90, 0.11)");
  deskGlow.addColorStop(0.5, "rgba(182, 227, 106, 0.04)");
  deskGlow.addColorStop(1, "rgba(9, 13, 10, 0)");
  ctx.fillStyle = deskGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Faint intelligence coordinate grid
  ctx.save();
  ctx.strokeStyle = "rgba(231, 240, 228, 0.032)";
  ctx.lineWidth = 1;
  for (let gx = 60; gx < CARD_WIDTH; gx += 60) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, CARD_HEIGHT);
    ctx.stroke();
  }
  for (let gy = 60; gy < CARD_HEIGHT; gy += 60) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(CARD_WIDTH, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Outer editorial frame + top gold bar
  ctx.fillStyle = "#e4b15a";
  ctx.fillRect(0, 0, CARD_WIDTH, 5);

  ctx.strokeStyle = "rgba(228, 177, 90, 0.22)";
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, 24, 24, CARD_WIDTH - 48, CARD_HEIGHT - 48, 14);
  ctx.stroke();

  const padX = 64;
  const contentW = CARD_WIDTH - padX * 2;

  // 2. Masthead Row
  drawMushroomEmblem(ctx, padX, 52, 44);

  ctx.fillStyle = "#f2f6ef";
  ctx.font = "600 22px 'Fraunces', Georgia, serif";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("MUSHROOM", padX + 58, 72);

  ctx.fillStyle = "#9cada0";
  ctx.font = "500 12px 'IBM Plex Mono', monospace";
  ctx.fillText("GLOBAL INTELLIGENCE OBSERVATORY", padX + 58, 91);

  // Desk Pill + Timestamp on right
  ctx.font = "500 13px 'IBM Plex Mono', monospace";
  const tsW = ctx.measureText(tsLabel).width;
  ctx.fillStyle = "#9cada0";
  ctx.textBaseline = "middle";
  ctx.fillText(tsLabel, CARD_WIDTH - padX - tsW, 74);

  const deskLabel = desk.label.toUpperCase();
  ctx.font = "600 13px 'IBM Plex Mono', monospace";
  const deskPillW = Math.ceil(ctx.measureText(deskLabel).width + 26);
  drawPill(ctx, CARD_WIDTH - padX - tsW - deskPillW - 18, 60, deskLabel, {
    bg: "rgba(228, 177, 90, 0.14)",
    border: desk.color,
    color: desk.color,
  });

  // Masthead divider
  ctx.strokeStyle = "rgba(231, 240, 228, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, 118);
  ctx.lineTo(CARD_WIDTH - padX, 118);
  ctx.stroke();

  // 3. Headline (auto-scaled Fraunces serif, up to 3 lines)
  const titleSize = title.length > 105 ? 34 : title.length > 68 ? 40 : 46;
  const lineH = Math.round(titleSize * 1.18);
  ctx.font = `600 ${titleSize}px 'Fraunces', Georgia, serif`;
  ctx.fillStyle = "#f4f8f1";
  ctx.textBaseline = "top";
  const titleLines = wrapLines(ctx, title, contentW, 3);
  let cursorY = 144;
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += lineH;
  }

  // 4. Concise Sound-Byte / Summary
  if (summary && summary.toLowerCase() !== title.toLowerCase()) {
    cursorY += 14;
    ctx.font = "400 20px 'Outfit', system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#b9c9bc";
    const maxSumLines = market ? 2 : 3;
    const sumLines = wrapLines(ctx, summary, contentW, maxSumLines);
    for (const line of sumLines) {
      ctx.fillText(line, padX, cursorY);
      cursorY += 29;
    }
  }

  // 5. Authority Pills Row (Relevancy + Source + Lead Metric)
  const pillsY = market ? 396 : 444;
  let px = padX;

  const tierColor = rel.tier === "S" ? "#e4b15a" : rel.tier === "A" ? "#b6e36a" : "#8cc0ff";
  px += drawPill(ctx, px, pillsY, `RELEVANCY ${rel.score}/100 · TIER ${rel.tier}`, {
    bg: "rgba(228, 177, 90, 0.16)",
    border: tierColor,
    color: tierColor,
    height: 30,
  }) + 12;

  px += drawPill(ctx, px, pillsY, `SOURCE · ${source.toUpperCase()}`, {
    bg: "rgba(231, 240, 228, 0.06)",
    border: "rgba(231, 240, 228, 0.22)",
    color: "#d6e2d4",
    height: 30,
  }) + 12;

  if (leadMetric) {
    drawPill(ctx, px, pillsY, leadMetric.toUpperCase(), {
      bg: "rgba(182, 227, 106, 0.12)",
      border: "rgba(182, 227, 106, 0.4)",
      color: "#b6e36a",
      height: 30,
    });
  }

  // 6. Press vs. Money / Market Odds Panel (when matched) OR Signal Telemetry Bar
  if (market) {
    const boxY = 442;
    const boxH = 96;
    roundRectPath(ctx, padX, boxY, contentW, boxH, 10);
    ctx.fillStyle = "rgba(8, 11, 7, 0.85)";
    ctx.fill();
    ctx.strokeStyle = "rgba(228, 177, 90, 0.35)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Header row inside Market box
    ctx.font = "600 12px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#e4b15a";
    ctx.textBaseline = "top";
    ctx.fillText(`PRESS vs. MONEY · ${market.venueLabel.toUpperCase()}`, padX + 20, boxY + 14);

    // Verdict pill on right
    const vText = market.verdict + (market.spreadPts ? ` · ${market.spreadPts}¢ SPREAD` : "");
    ctx.font = "600 12px 'IBM Plex Mono', monospace";
    const vw = ctx.measureText(vText).width + 20;
    drawPill(ctx, padX + contentW - vw - 18, boxY + 10, vText, {
      bg: market.verdict === "DIVERGENT" ? "rgba(255, 130, 102, 0.18)" : "rgba(182, 227, 106, 0.14)",
      border: market.verdict === "DIVERGENT" ? "#ff8266" : "#b6e36a",
      color: market.verdict === "DIVERGENT" ? "#ff8266" : "#b6e36a",
      height: 24,
      padX: 10,
      font: "600 11px 'IBM Plex Mono', monospace",
    });

    // Question text
    ctx.font = "500 16px 'Outfit', system-ui, sans-serif";
    ctx.fillStyle = "#e7f0e4";
    const qFit = wrapLines(ctx, market.question, contentW - 220, 1)[0] || market.question;
    ctx.fillText(qFit, padX + 20, boxY + 38);

    // Odds numeral on right
    ctx.font = "600 22px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#b6e36a";
    const oddsStr = `${market.yesPct}% YES`;
    const oddsW = ctx.measureText(oddsStr).width;
    ctx.fillText(oddsStr, padX + contentW - oddsW - 20, boxY + 36);

    // Split YES/NO progress bar
    const barX = padX + 20;
    const barY = boxY + 70;
    const barW = contentW - 40;
    const barH = 10;
    roundRectPath(ctx, barX, barY, barW, barH, 5);
    ctx.fillStyle = "rgba(255, 130, 102, 0.35)";
    ctx.fill();

    const yesW = Math.max(8, Math.round((barW * market.yesPct) / 100));
    roundRectPath(ctx, barX, barY, yesW, barH, 5);
    const barGrad = ctx.createLinearGradient(barX, 0, barX + yesW, 0);
    barGrad.addColorStop(0, "#7dcea0");
    barGrad.addColorStop(1, "#b6e36a");
    ctx.fillStyle = barGrad;
    ctx.fill();
  } else {
    // Sleek Relevancy Meter bar when no prediction market is attached
    const barY = 496;
    const barW = contentW;
    roundRectPath(ctx, padX, barY, barW, 8, 4);
    ctx.fillStyle = "rgba(231, 240, 228, 0.08)";
    ctx.fill();

    const fillW = Math.max(36, Math.round((barW * rel.score) / 100));
    roundRectPath(ctx, padX, barY, fillW, 8, 4);
    const fillGrad = ctx.createLinearGradient(padX, 0, padX + fillW, 0);
    fillGrad.addColorStop(0, "#e4b15a");
    fillGrad.addColorStop(1, "#b6e36a");
    ctx.fillStyle = fillGrad;
    ctx.fill();

    ctx.font = "500 12px 'IBM Plex Mono', monospace";
    ctx.fillStyle = "#83948a";
    ctx.textBaseline = "top";
    ctx.fillText("LIVE 15-MINUTE MULTI-SOURCE SIGNAL INDEX · PRESS, MARKETS & EARTH TELEMETRY", padX, barY + 16);
  }

  // 7. Footer Strip
  ctx.strokeStyle = "rgba(231, 240, 228, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, CARD_HEIGHT - 68);
  ctx.lineTo(CARD_WIDTH - padX, CARD_HEIGHT - 68);
  ctx.stroke();

  ctx.font = "500 15px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#e4b15a";
  ctx.textBaseline = "middle";
  ctx.fillText("blackanvilnetwork.github.io/mushroom", padX, CARD_HEIGHT - 44);

  const fp = `SIGNAL #${shortId} · VERIFIED SNAPSHOT`;
  ctx.font = "500 13px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#83948a";
  const fpW = ctx.measureText(fp).width;
  ctx.fillText(fp, CARD_WIDTH - padX - fpW, CARD_HEIGHT - 44);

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
