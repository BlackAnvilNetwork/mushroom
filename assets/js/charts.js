/** Measured tab: prices, rates, magnitudes, and volume drawn from this pull. */

import { esc, fmtPct, fmtUsd } from "./util.js";
import { analyze, primaryMetric } from "./stats.js";
import { mountCryptoMarketPanel, rememberSignals, renderCryptoMarketPanel } from "./crypto-market-chart.js";

const QUAKE_SOURCE_IDS = new Set([
  "usgs_all_day",
  "usgs_all_week",
  "usgs_sig_month",
  "usgs_m45_month",
  "usgs_comcat_m25",
  "quake_emsc",
]);

const SOURCE_RANK = {
  usgs_all_day: 0,
  usgs_sig_month: 1,
  usgs_m45_month: 2,
  usgs_all_week: 3,
  usgs_comcat_m25: 4,
  quake_emsc: 5,
};

const PLACE_STOP = new Set(
  "south,north,east,west,region,near,from,with,islands,island,earthquake,magnitude,sse,ssw,nnw,nne,ese,ene,se,sw,nw,ne".split(","),
);

const TREASURY_ORDER = [
  "Treasury Bills",
  "Treasury Notes",
  "Treasury Bonds",
  "Treasury Inflation-Protected Securities (TIPS)",
  "Treasury Floating Rate Notes (FRN)",
];

const chartSpecs = new Map();
const resizeObservers = new Set();
let themeWatch = null;
let specSeq = 0;

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function section(title, note, body) {
  return `<section class="panel tight measured-block">
    <h2>${esc(title)}</h2>
    ${note ? `<p class="muted">${esc(note)}</p>` : ""}
    ${body}
  </section>`;
}

function emptyPanel(reason) {
  return `<p class="m-empty">${esc(reason)}</p>`;
}

function httpUrl(value) {
  return /^https?:\/\//i.test(String(value || "")) ? String(value) : "";
}

function readingItem({ label, value, detail = "", href = "" }) {
  const inner = `<strong class="m-reading-label">${esc(label)}</strong> <span class="m-reading-value">${esc(value)}</span>${
    detail ? ` <small class="m-reading-detail">${esc(detail)}</small>` : ""
  }`;
  const url = httpUrl(href);
  if (url) {
    return `<li class="m-reading"><a class="m-reading-link" href="${esc(url)}" target="_blank" rel="noreferrer">${inner}</a></li>`;
  }
  return `<li class="m-reading"><div class="m-reading-static">${inner}</div></li>`;
}

function readingList(items) {
  if (!items.length) return "";
  return `<ul class="measured-list">${items.map(readingItem).join("")}</ul>`;
}

function sourceHealth(health, sourceId) {
  if (!health) return null;
  if (typeof health.get === "function") return health.get(sourceId) || null;
  if (Array.isArray(health)) return health.find((row) => (row.sourceId || row.id) === sourceId) || null;
  return null;
}

function healthHint(health, sourceId, label) {
  const row = sourceHealth(health, sourceId);
  if (!row) return `${label} did not return rows in this pull.`;
  if (row.error) return `${row.name || label} failed in this pull (${row.error}).`;
  if (!row.count) return `${row.name || label} loaded with no rows in this pull.`;
  return `${row.name || label} is marked ${row.status || "loaded"} but none of its rows could be measured.`;
}

function signedClass(value) {
  if (value > 0) return "up";
  if (value < 0) return "down";
  return "";
}

function barBox(value, maxAbs, mode) {
  const span = 46;
  const magnitude = maxAbs > 0 ? (Math.abs(value) / maxAbs) * span : 0;
  const width = value === 0 ? 0.7 : Math.max(0.7, Math.min(span, magnitude));
  if (mode === "diverge") {
    return value >= 0 ? { x: 50, width } : { x: 50 - width, width };
  }
  return { x: 4, width: maxAbs > 0 ? Math.max(0.7, Math.min(92, (Math.abs(value) / maxAbs) * 92)) : 0.7 };
}

function scaleMarks(maxAbs, mode, format) {
  if (!(maxAbs > 0)) return mode === "diverge" ? ["0", "0", "0"] : ["0", "0"];
  if (mode === "diverge") return [format(-maxAbs), "0", format(maxAbs)];
  return [format(0), format(maxAbs)];
}

function barChart({ caption, readout, rows, mode, wideValue = false, wideLabel = false }) {
  if (!rows.length) return "";
  const maxAbs = Math.max(...rows.map((row) => Math.abs(row.value)), 0);
  const format = rows.find((row) => row.format)?.format || ((value) => String(value));
  const axis = scaleMarks(maxAbs, mode, format);
  const scaleClass = mode === "diverge" ? "m-scale-track m-scale-diverge" : "m-scale-track";
  const classes = ["m-chart", wideValue ? "m-wide-value" : "", wideLabel ? "m-wide-label" : ""].filter(Boolean).join(" ");
  const bars = rows
    .map((row) => {
      const box = barBox(row.value, maxAbs, mode);
      const tone = row.tone || (mode === "diverge" ? (row.value > 0 ? "up" : row.value < 0 ? "down" : "neutral") : "neutral");
      const zero = mode === "diverge" ? `<line class="m-zero" x1="50" y1="0" x2="50" y2="16"></line>` : "";
      const svg = `<svg class="m-track" viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true">
        ${zero}
        <rect class="m-bar m-bar-${tone}" x="${box.x.toFixed(2)}" y="3" width="${box.width.toFixed(2)}" height="10">
          <title>${esc(row.tip)}</title>
        </rect>
      </svg>`;
      const valueClass = mode === "diverge" ? `m-yval ${signedClass(row.value)}` : "m-yval";
      const inner = `<span class="m-ylab" title="${esc(row.labelFull || row.label)}">${esc(row.label)}</span>${svg}<span class="${valueClass}">${esc(row.text)}</span>`;
      const url = httpUrl(row.href);
      if (url) {
        return `<a class="m-row" href="${esc(url)}" target="_blank" rel="noreferrer" data-tip="${esc(row.tip)}">${inner}</a>`;
      }
      return `<div class="m-row" tabindex="0" data-tip="${esc(row.tip)}">${inner}</div>`;
    })
    .join("");
  return `<figure class="${classes}" aria-label="${esc(caption)}">
    <div class="m-chart-head">
      <figcaption>${esc(caption)}</figcaption>
      <p class="m-readout" data-default="${esc(readout)}">${esc(readout)}</p>
    </div>
    <div class="m-scale" aria-hidden="true">
      <span></span>
      <span class="${scaleClass}">${axis.map((mark) => `<span>${esc(mark)}</span>`).join("")}</span>
      <span></span>
    </div>
    <div class="m-rows">${bars}</div>
  </figure>`;
}

function fmtHour(time) {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return "";
  const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${month} ${date.getUTCDate()}, ${String(date.getUTCHours()).padStart(2, "0")}:00 UTC`;
}

function fmtTick(time) {
  const date = new Date(time);
  const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${month} ${date.getUTCDate()} ${String(date.getUTCHours()).padStart(2, "0")}h`;
}

function sparkline(buckets, caption, readout) {
  if (buckets.length < 2) return "";
  const width = 240;
  const height = 56;
  const max = Math.max(...buckets.map((bucket) => bucket.n), 1);
  const coords = buckets.map((bucket, index) => {
    const x = buckets.length === 1 ? width / 2 : (index / (buckets.length - 1)) * width;
    const y = height - 4 - (bucket.n / max) * (height - 14);
    return { x, y, bucket };
  });
  const line = coords.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(" ");
  const area = `${coords[0].x.toFixed(2)},${height} ${line} ${coords[coords.length - 1].x.toFixed(2)},${height}`;
  const slot = width / buckets.length;
  const hits = coords
    .map((point) => {
      const tip = `${fmtHour(point.bucket.t)} · ${point.bucket.n.toLocaleString("en-US")} signals`;
      const x = Math.max(0, point.x - slot / 2);
      return `<rect class="m-spark-hit" data-tip="${esc(tip)}" x="${x.toFixed(2)}" y="0" width="${Math.max(slot, 1).toFixed(2)}" height="${height}"><title>${esc(tip)}</title></rect>`;
    })
    .join("");
  return `<figure class="m-chart" aria-label="${esc(caption)}">
    <div class="m-chart-head">
      <figcaption>${esc(caption)}</figcaption>
      <p class="m-readout" data-default="${esc(readout)}">${esc(readout)}</p>
    </div>
    <svg class="m-spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${esc(caption)}">
      <polygon class="m-spark-fill" points="${area}"></polygon>
      <polyline class="m-spark-line" points="${line}"></polyline>
      ${hits}
    </svg>
    <div class="m-spark-axis" aria-hidden="true">
      <span>${esc(fmtHour(buckets[0].t))}</span>
      <span>${esc(fmtHour(buckets[buckets.length - 1].t))}</span>
    </div>
  </figure>`;
}

function quakeCanvas(points, caption, readout) {
  if (points.length < 1) return "";
  const id = `q${++specSeq}`;
  chartSpecs.set(id, { kind: "quakes", points, hover: -1 });
  const aria = `${caption}. ${readout}`;
  return `<figure class="m-chart" aria-label="${esc(caption)}">
    <div class="m-chart-head">
      <figcaption>${esc(caption)}</figcaption>
      <p class="m-readout" data-default="${esc(readout)}">${esc(readout)}</p>
    </div>
    <canvas class="m-canvas" data-m-id="${id}" data-m-chart="quakes" role="img" aria-label="${esc(aria)}"></canvas>
    <p class="m-note">Horizontal axis is time (UTC). Vertical axis is magnitude. Larger dots are stronger events.</p>
  </figure>`;
}

function themeColor(name, fallback) {
  if (typeof getComputedStyle !== "function") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function paintQuakeCanvas(canvas) {
  const spec = chartSpecs.get(canvas.dataset.mId);
  if (!spec || spec.kind !== "quakes" || !spec.points.length) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const bitmapW = Math.round(width * dpr);
  const bitmapH = Math.round(height * dpr);
  if (canvas.width !== bitmapW || canvas.height !== bitmapH) {
    canvas.width = bitmapW;
    canvas.height = bitmapH;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const muted = themeColor("--muted", "#93a394");
  const line = themeColor("--line", "#334035");
  const accent = themeColor("--accent", "#e4b15a");
  const danger = themeColor("--danger", "#ff6d4a");
  const info = themeColor("--info", "#7eb6ff");
  const good = themeColor("--good", "#7dcea0");
  const pad = { l: width < 460 ? 42 : 48, r: 16, t: 14, b: 34 };
  const plotW = Math.max(1, width - pad.l - pad.r);
  const plotH = Math.max(1, height - pad.t - pad.b);
  const points = spec.points;
  const mags = points.map((point) => point.mag);
  const times = points.map((point) => point.time);
  let yMin = Math.floor(Math.min(...mags) - 0.4);
  let yMax = Math.ceil(Math.max(...mags) + 0.4);
  if (yMax <= yMin) yMax = yMin + 1;
  const xMin = Math.min(...times);
  const xMax = Math.max(...times);
  const xOf = (time) => (xMax === xMin ? pad.l + plotW / 2 : pad.l + ((time - xMin) / (xMax - xMin)) * plotW);
  const yOf = (mag) => pad.t + ((yMax - mag) / (yMax - yMin)) * plotH;

  ctx.lineWidth = 1;
  ctx.font = "11px 'IBM Plex Mono', ui-monospace, monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  const yTicks = [];
  for (let mag = Math.ceil(yMin); mag <= Math.floor(yMax); mag += 1) yTicks.push(mag);
  if (!yTicks.length) yTicks.push(Math.round((yMin + yMax) / 2));
  for (const mag of yTicks) {
    const y = yOf(mag);
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(width - pad.r, y);
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.fillText(`M${mag}`, pad.l - 6, y);
  }

  ctx.textBaseline = "top";
  const tickCount = width < 520 ? 2 : 3;
  for (let index = 0; index < tickCount; index += 1) {
    const ratio = tickCount === 1 ? 0.5 : index / (tickCount - 1);
    const time = xMin + (xMax - xMin) * ratio;
    const x = xOf(time);
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(x, pad.t);
    ctx.lineTo(x, pad.t + plotH);
    ctx.stroke();
    ctx.fillStyle = muted;
    const label = fmtTick(time);
    const y = pad.t + plotH + 8;
    if (index === 0) {
      ctx.textAlign = "left";
      ctx.fillText(label, pad.l, y);
    } else if (index === tickCount - 1) {
      ctx.textAlign = "right";
      ctx.fillText(label, pad.l + plotW, y);
    } else {
      ctx.textAlign = "center";
      ctx.fillText(label, x, y);
    }
  }

  ctx.strokeStyle = muted;
  ctx.beginPath();
  ctx.moveTo(pad.l, pad.t);
  ctx.lineTo(pad.l, pad.t + plotH);
  ctx.lineTo(pad.l + plotW, pad.t + plotH);
  ctx.stroke();

  points.forEach((point, index) => {
    const x = xOf(point.time);
    const y = yOf(point.mag);
    const radius = point.mag >= 6 ? 6 : point.mag >= 5 ? 4.5 : 3.2;
    ctx.beginPath();
    ctx.arc(x, y, index === spec.hover ? radius + 2.2 : radius, 0, Math.PI * 2);
    ctx.fillStyle = point.mag >= 6 ? danger : point.mag >= 5 ? accent : point.mag >= 4 ? good : info;
    ctx.fill();
  });
  spec.layout = { xOf, yOf };
}

function nearestQuake(spec, x, y) {
  if (!spec?.layout) return -1;
  let best = -1;
  let bestDist = 16;
  spec.points.forEach((point, index) => {
    const dist = Math.hypot(spec.layout.xOf(point.time) - x, spec.layout.yOf(point.mag) - y);
    if (dist < bestDist) {
      best = index;
      bestDist = dist;
    }
  });
  return best;
}

function paintWhenLaidOut(canvas, attempt = 0) {
  if (!canvas.isConnected) return;
  if (canvas.clientWidth < 2 || canvas.clientHeight < 2) {
    if (attempt < 40) requestAnimationFrame(() => paintWhenLaidOut(canvas, attempt + 1));
    return;
  }
  paintQuakeCanvas(canvas);
}

function ensureMeasuredStyles() {
  if (typeof document === "undefined") return;
  if (document.querySelector('link[href*="measured-upgrades.css"]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "./assets/css/measured-upgrades.css";
  document.head.append(link);
}

function watchTheme() {
  if (themeWatch || typeof MutationObserver === "undefined" || typeof document === "undefined") return;
  themeWatch = new MutationObserver(() => {
    document.querySelectorAll("canvas[data-m-chart='quakes']").forEach((canvas) => {
      if (canvas.clientWidth > 1) paintQuakeCanvas(canvas);
    });
  });
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}

let measuredSignals = [];

export function mountMeasured(root) {
  mountCryptoMarketPanel(root, () => measuredSignals);
  if (!root || typeof document === "undefined") return;
  ensureMeasuredStyles();
  watchTheme();
  for (const observer of resizeObservers) observer.disconnect();
  resizeObservers.clear();

  const setReadout = (node, text) => {
    const chart = node?.closest?.(".m-chart");
    const readout = chart?.querySelector(".m-readout");
    if (!readout) return;
    readout.textContent = text || readout.dataset.default || "";
  };

  root.addEventListener("pointerover", (event) => {
    const hit = event.target.closest?.("[data-tip]");
    if (!hit || !root.contains(hit)) return;
    setReadout(hit, hit.dataset.tip || "");
  });
  root.addEventListener("pointerout", (event) => {
    const hit = event.target.closest?.("[data-tip]");
    if (!hit || !root.contains(hit)) return;
    const next = event.relatedTarget;
    if (next && hit.contains(next)) return;
    setReadout(hit, "");
  });
  root.addEventListener("focusin", (event) => {
    const hit = event.target.closest?.("[data-tip]");
    if (!hit || !root.contains(hit)) return;
    setReadout(hit, hit.dataset.tip || "");
  });
  root.addEventListener("focusout", (event) => {
    const hit = event.target.closest?.("[data-tip]");
    if (!hit || !root.contains(hit)) return;
    const next = event.relatedTarget;
    if (next && hit.contains(next)) return;
    setReadout(hit, "");
  });

  root.querySelectorAll("canvas[data-m-chart='quakes']").forEach((canvas) => {
    paintWhenLaidOut(canvas);
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => {
        if (canvas.clientWidth > 1) paintQuakeCanvas(canvas);
      });
      observer.observe(canvas);
      resizeObservers.add(observer);
    }
    canvas.addEventListener("pointermove", (event) => {
      const spec = chartSpecs.get(canvas.dataset.mId);
      if (!spec) return;
      const rect = canvas.getBoundingClientRect();
      const index = nearestQuake(spec, event.clientX - rect.left, event.clientY - rect.top);
      if (index === spec.hover) return;
      spec.hover = index;
      paintQuakeCanvas(canvas);
      const readout = canvas.closest(".m-chart")?.querySelector(".m-readout");
      if (!readout) return;
      readout.textContent = index >= 0 ? spec.points[index].tip : readout.dataset.default || "";
    });
    canvas.addEventListener("pointerleave", () => {
      const spec = chartSpecs.get(canvas.dataset.mId);
      if (!spec || spec.hover < 0) return;
      spec.hover = -1;
      paintQuakeCanvas(canvas);
      const readout = canvas.closest(".m-chart")?.querySelector(".m-readout");
      if (readout) readout.textContent = readout.dataset.default || "";
    });
  });
}

function eventId(signal) {
  const url = String(signal.url || "");
  const usgs = url.match(/\/eventpage\/([A-Za-z0-9]+)/);
  if (usgs) return `usgs:${usgs[1].toLowerCase()}`;
  if (signal.sourceId === "quake_emsc") {
    const emsc = url.match(/[?&]id=([^&]+)/i);
    if (emsc) return `emsc:${emsc[1]}`;
  }
  return "";
}

function placeOf(signal) {
  return String(signal.title || "")
    .replace(/^M\s*[\d.]+\s*[-–—:]+\s*/i, "")
    .replace(/^M\s*[\d.]+\s+/i, "")
    .trim();
}

function placeTokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3 && !PLACE_STOP.has(word));
}

function isQuake(signal) {
  return QUAKE_SOURCE_IDS.has(signal.sourceId) && num(signal.metrics?.magnitude) != null;
}

function preferred(items) {
  return [...items].sort(
    (a, b) => (SOURCE_RANK[a.sourceId] ?? 9) - (SOURCE_RANK[b.sourceId] ?? 9) || (b.score || 0) - (a.score || 0),
  )[0];
}

function closeQuake(group, other) {
  const a = preferred(group.items);
  const b = preferred(other.items);
  const magA = num(a.metrics?.magnitude);
  const magB = num(b.metrics?.magnitude);
  if (magA == null || magB == null || Math.abs(magA - magB) > 0.2) return false;
  const timeA = Date.parse(a.timestamp);
  const timeB = Date.parse(b.timestamp);
  const bothTimes = Number.isFinite(timeA) && Number.isFinite(timeB);
  if (bothTimes && Math.abs(timeA - timeB) > 5 * 60 * 1000) return false;
  if (!bothTimes && Math.abs(magA - magB) > 0.1) return false;
  const tokens = new Set(placeTokens(placeOf(a)));
  const otherTokens = placeTokens(placeOf(b));
  if (!tokens.size || !otherTokens.length) return false;
  return otherTokens.some((token) => tokens.has(token));
}

function groupQuakes(signals) {
  const groups = [];
  const byId = new Map();
  for (const signal of signals) {
    if (!isQuake(signal)) continue;
    const id = eventId(signal);
    if (id && byId.has(id)) {
      byId.get(id).items.push(signal);
      continue;
    }
    const group = { id, items: [signal] };
    groups.push(group);
    if (id) byId.set(id, group);
  }
  const anchored = groups.filter((group) => group.id.startsWith("usgs:"));
  const rest = groups.filter((group) => !group.id.startsWith("usgs:"));
  for (const group of rest) {
    const host = anchored.find((other) => closeQuake(group, other));
    if (host) host.items.push(...group.items);
    else anchored.push(group);
  }
  return anchored.map((group) => {
    const primary = preferred(group.items);
    const time = Date.parse(primary.timestamp);
    const sources = [...new Set(group.items.map((item) => item.source).filter(Boolean))];
    return {
      mag: num(primary.metrics?.magnitude),
      time: Number.isFinite(time) ? time : null,
      place: placeOf(primary) || primary.title,
      url: primary.url,
      source: sources[0] || primary.source || "",
      sources,
      usgs: group.items.some((item) => String(item.sourceId).startsWith("usgs_")),
      id: group.id || `${primary.sourceId}:${primary.title}`,
      copies: group.items.length,
    };
  });
}

function seismicEnergy(groups) {
  const usgs = groups.filter((group) => group.usgs && group.mag != null && group.mag > -2 && group.mag < 12);
  const energies = usgs.map((group) => 10 ** (1.5 * group.mag)).filter((value) => Number.isFinite(value) && value > 0);
  if (!energies.length) return null;
  const total = energies.reduce((sum, value) => sum + value, 0);
  const peak = usgs.reduce((best, group) => (group.mag > best.mag ? group : best), usgs[0]);
  return {
    n: usgs.length,
    max: peak.mag,
    place: peak.place,
    url: peak.url,
    equivalent: Math.log10(total) / 1.5,
    share: Math.max(...energies) / total,
  };
}

function shortTreasury(title) {
  if (/floating|\bfrn\b/i.test(title)) return "FRN";
  if (/tips|inflation-protected/i.test(title)) return "TIPS";
  if (/bill/i.test(title)) return "Bills";
  if (/note/i.test(title)) return "Notes";
  if (/bond/i.test(title)) return "Bonds";
  return title;
}

function treasuryRows(signals, book) {
  const rows = signals.filter((signal) => signal.sourceId === "treasury_avg_rates" && num(signal.metrics?.rate) != null);
  if (rows.length) {
    const stamps = rows.map((row) => Date.parse(row.timestamp)).filter((value) => Number.isFinite(value));
    const latest = stamps.length ? Math.max(...stamps) : null;
    const day = latest != null ? new Date(latest).toISOString().slice(0, 10) : "";
    const picked = [];
    const seen = new Set();
    for (const row of rows) {
      if (day && !String(row.timestamp || "").startsWith(day)) continue;
      if (seen.has(row.title)) continue;
      seen.add(row.title);
      picked.push(row);
    }
    const pool = picked.length ? picked : rows;
    pool.sort((a, b) => {
      const ai = TREASURY_ORDER.indexOf(a.title);
      const bi = TREASURY_ORDER.indexOf(b.title);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.title.localeCompare(b.title);
    });
    return {
      asOf: day,
      href: httpUrl(pool[0]?.url),
      points: pool.map((row) => ({
        label: shortTreasury(row.title),
        labelFull: row.title,
        rate: num(row.metrics.rate),
        href: row.url,
      })),
    };
  }
  const curve = book?.curve || {};
  const points = [
    ["Bills", curve.bill],
    ["Notes", curve.note],
    ["Bonds", curve.bond],
  ]
    .filter(([, rate]) => rate != null)
    .map(([label, rate]) => ({ label, labelFull: `Treasury ${label}`, rate, href: "" }));
  return { asOf: "", href: "", points };
}

function btcReference(signals) {
  const coinGecko = signals.find((signal) => signal.sourceId === "coingecko_markets" && signal.metrics?.symbol === "BTC");
  const price = num(coinGecko?.metrics?.price_usd);
  if (price) return { name: "CoinGecko", price, url: coinGecko.url };
  const paprika = signals.find((signal) => signal.sourceId === "coinpaprika_tickers" && signal.metrics?.symbol === "BTC");
  const paprikaPrice = num(paprika?.metrics?.price_usd);
  if (paprikaPrice) return { name: "CoinPaprika", price: paprikaPrice, url: paprika.url };
  return null;
}

function isBtcPrint(signal, sourceId) {
  if (signal.sourceId !== sourceId) return false;
  const symbol = String(signal.metrics?.symbol || "");
  const title = String(signal.title || "");
  if (sourceId === "coinbase_spot" || sourceId === "bitstamp_btcusd") return num(signal.metrics?.price_usd) != null;
  if (sourceId === "coinbase_rates") return /^BTC(?:\/|\b)/i.test(title);
  if (sourceId === "kraken_ticker") return symbol === "BTC";
  if (sourceId === "binance_prices" || sourceId === "binance_vision_ticker24" || sourceId === "binance_ticker24") {
    return symbol === "BTCUSDT" || symbol === "BTC";
  }
  return false;
}

function btcVenues(signals) {
  const specs = [
    ["coinbase_spot", "Coinbase spot"],
    ["coinbase_rates", "Coinbase rates"],
    ["kraken_ticker", "Kraken"],
    ["bitstamp_btcusd", "Bitstamp"],
    ["binance_prices", "Binance spot"],
    ["binance_vision_ticker24", "Binance 24h"],
    ["binance_ticker24", "Binance movers"],
  ];
  const found = [];
  for (const [sourceId, name] of specs) {
    const signal = signals.find((row) => isBtcPrint(row, sourceId));
    const price = num(signal?.metrics?.price_usd);
    if (!signal || !price) continue;
    found.push({ name, price, href: signal.url, sourceId });
  }
  const kept = [];
  for (const venue of found) {
    const twin = kept.find((item) => item.name.split(" ")[0] === venue.name.split(" ")[0] && Math.abs(item.price - venue.price) / venue.price < 0.0001);
    if (twin) continue;
    kept.push(venue);
  }
  return kept;
}

function liquidCoins(book) {
  const coins = book?.cross?.coins?.length ? book.cross.coins : [];
  const seen = new Set();
  const rows = [];
  for (const coin of coins) {
    const symbol = String(coin.symbol || coin.metrics?.symbol || "").toUpperCase();
    const change = num(coin.change_pct ?? coin.metrics?.change_pct);
    if (!symbol || change == null || seen.has(symbol)) continue;
    seen.add(symbol);
    rows.push({
      symbol,
      name: coin.name || coin.title || symbol,
      change,
      price: num(coin.price_usd ?? coin.metrics?.price_usd),
      href: coin.url,
    });
  }
  rows.sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.symbol.localeCompare(b.symbol));
  return rows;
}

function chainRows(signals, book) {
  const fromSignals = signals
    .filter((signal) => signal.sourceId === "defillama_chains" && num(signal.metrics?.tvl_usd) > 0)
    .map((signal) => ({ name: signal.title, tvl: num(signal.metrics.tvl_usd), href: signal.url }));
  const source = fromSignals.length ? fromSignals : (book?.defi?.chains || []).map((chain) => ({ name: chain.name, tvl: chain.tvl, href: chain.url }));
  const seen = new Set();
  const rows = [];
  for (const chain of [...source].sort((a, b) => b.tvl - a.tvl)) {
    const key = String(chain.name || "").toLowerCase();
    if (!key || seen.has(key) || !(chain.tvl > 0)) continue;
    seen.add(key);
    rows.push(chain);
  }
  return rows;
}

function titleKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 90);
}

function anchorTime(signals) {
  const stamps = signals.map((signal) => Date.parse(signal.fetchedAt)).filter((value) => Number.isFinite(value));
  if (stamps.length) return Math.max(...stamps);
  const own = signals.map((signal) => Date.parse(signal.timestamp)).filter((value) => Number.isFinite(value));
  return own.length ? Math.max(...own) : Date.now();
}

function volumeBuckets(signals) {
  const anchor = anchorTime(signals);
  const start = anchor - 48 * 60 * 60 * 1000;
  const counts = new Map();
  for (const signal of signals) {
    const time = Date.parse(signal.timestamp);
    if (!Number.isFinite(time) || time > anchor + 60 * 60 * 1000 || time < start) continue;
    const hour = Math.floor(time / 3600000) * 3600000;
    counts.set(hour, (counts.get(hour) || 0) + 1);
  }
  if (!counts.size) return [];
  const first = Math.min(...counts.keys());
  const last = Math.max(...counts.keys());
  const buckets = [];
  for (let hour = first; hour <= last; hour += 3600000) {
    buckets.push({ t: hour, n: counts.get(hour) || 0 });
  }
  return buckets;
}

function shortDesk(label) {
  if (/^world/i.test(label)) return "World";
  if (/^market/i.test(label)) return "Markets";
  if (/^tech/i.test(label)) return "Tech";
  if (/^business/i.test(label)) return "Business";
  if (/^trend/i.test(label)) return "Trending";
  if (/^job/i.test(label)) return "Jobs";
  return label;
}

function deskRows(signals) {
  const counts = new Map();
  for (const signal of signals) {
    const full = signal.category || signal.categoryId || "Other";
    const label = shortDesk(full);
    const row = counts.get(label) || { label, full, count: 0 };
    row.count += 1;
    counts.set(label, row);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function sourceRows(signals) {
  const counts = new Map();
  for (const signal of signals) {
    const label = signal.source || signal.sourceId || "Unknown";
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 10);
}

function countText(value) {
  return Number(value).toLocaleString("en-US");
}

function pctFormat(value) {
  if (Object.is(value, 0) || value === 0) return "0%";
  return fmtPct(value);
}

function bpText(value) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)} bp`;
}

function liquidSection(book, signals = []) {
  const terminal = renderCryptoMarketPanel(signals, {
    mobile: typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(max-width: 640px)").matches : false,
  });
  if (terminal) {
    const coins = liquidCoins(book).length;
    const median = book.cross?.median;
    const breadth = book.cross?.breadth;
    const note = [
      median != null ? `Median 24h ${fmtPct(median)}` : "",
      breadth != null ? `breadth ${Math.round(breadth * 100)}%` : "",
      `n=${coins} above $2B, ex-stables`,
    ]
      .filter(Boolean)
      .join(" · ");
    return `<section class="panel tight measured-block cmc-panel">
    <h2>Crypto and market movers</h2>
    ${note ? `<p class="muted">${esc(note)}</p>` : ""}
    ${terminal}
  </section>`;
  }
  const coins = liquidCoins(book);
  if (!coins.length) {
    return section(
      "Crypto and market movers",
      "24h percent moves for liquid names.",
      emptyPanel("CoinGecko did not include liquid names above $2B (stablecoins excluded) in this pull, so there is no mover chart."),
    );
  }
  const median = book.cross?.median;
  const breadth = book.cross?.breadth;
  const note = [
    median != null ? `Median 24h ${fmtPct(median)}` : "",
    breadth != null ? `breadth ${Math.round(breadth * 100)}%` : "",
    `n=${coins.length} above $2B, ex-stables`,
  ]
    .filter(Boolean)
    .join(" · ");
  const widest = coins[0];
  const readout = `${widest.symbol} ${fmtPct(widest.change)} is the widest liquid move${median != null ? ` · median ${fmtPct(median)}` : ""}.`;
  const chart = barChart({
    caption: "24h move",
    readout,
    mode: "diverge",
    rows: coins.map((coin) => ({
      label: coin.symbol,
      labelFull: coin.name,
      value: coin.change,
      text: fmtPct(coin.change),
      href: coin.href,
      format: pctFormat,
      tip: `${coin.symbol} ${fmtPct(coin.change)}${coin.price != null ? ` · ${fmtUsd(coin.price)}` : ""} · ${coin.name}`,
    })),
  });
  return section("Crypto and market movers", note, chart);
}

function defiSection(signals, book) {
  const chains = chainRows(signals, book);
  if (!chains.length) {
    return section(
      "DeFi TVL leaders",
      "Chain TVL from DefiLlama.",
      emptyPanel("DefiLlama chain TVL did not return any positive TVL rows in this pull."),
    );
  }
  const total = chains.reduce((sum, chain) => sum + chain.tvl, 0);
  const hhi = total ? chains.reduce((sum, chain) => sum + (chain.tvl / total) ** 2, 0) : null;
  const leader = chains[0];
  const note = `${leader.name} leads this cut${hhi != null ? ` · HHI ${hhi.toFixed(2)} across ${chains.length} chains` : ""}.`;
  const chart = barChart({
    caption: "Chain TVL",
    readout: `${leader.name} ${fmtUsd(leader.tvl)}${total ? ` · ${Math.round((leader.tvl / total) * 100)}% of this cut` : ""}.`,
    mode: "magnitude",
    wideValue: true,
    rows: chains.map((chain, index) => ({
      label: chain.name,
      value: chain.tvl,
      text: fmtUsd(chain.tvl),
      href: chain.href,
      tone: index === 0 ? "accent" : "neutral",
      format: (value) => (value ? fmtUsd(value) : "$0"),
      tip: `${chain.name} TVL ${fmtUsd(chain.tvl)}${total ? ` · ${((chain.tvl / total) * 100).toFixed(1)}% of charted chains` : ""}`,
    })),
  });
  return section("DeFi TVL leaders", note, chart);
}

function treasurySection(signals, book, health) {
  const { asOf, points } = treasuryRows(signals, book);
  if (points.length < 1) {
    return section(
      "Treasury average coupons",
      "Average interest rate on outstanding Treasury securities.",
      emptyPanel(
        `${healthHint(health, "treasury_avg_rates", "US Treasury average interest rates")} Debt-to-the-penny and Treasury news items do not carry coupon rates, so this panel stays empty instead of inventing a yield.`,
      ),
    );
  }
  const find = (label) => points.find((point) => point.label === label)?.rate;
  const bill = find("Bills");
  const note = find("Notes");
  const bond = find("Bonds");
  const gap = bill != null && note != null ? Math.round((bill - note) * 100) : book?.curve?.billNoteBp ?? null;
  const asOfText = asOf ? `Fiscal Data print ${asOf}` : "Average coupon rates from this pull";
  const gapText = gap != null ? `Bill − note ${gap} bp` : "Average coupon rates";
  const readoutParts = points.slice(0, 3).map((point) => `${point.label} ${point.rate.toFixed(3)}%`);
  if (gap != null) readoutParts.push(`bill−note ${gap} bp`);
  const chart = barChart({
    caption: "Average coupon",
    readout: readoutParts.join(" · "),
    mode: "magnitude",
    rows: points.map((point) => ({
      label: point.label,
      labelFull: point.labelFull,
      value: point.rate,
      text: `${point.rate.toFixed(3)}%`,
      href: point.href,
      tone: "accent",
      format: (value) => `${Number(value).toFixed(2)}%`,
      tip: `${point.labelFull} average coupon ${point.rate.toFixed(3)}%${asOf ? ` as of ${asOf}` : ""}`,
    })),
  });
  const debt = num(book?.debt);
  const debtLine = debt ? ` Public debt outstanding is ${fmtUsd(debt)}, a stock rather than a coupon.` : "";
  return section("Treasury average coupons", `${asOfText}. ${gapText}.${debtLine}`, chart);
}

function basisSection(signals, health) {
  const reference = btcReference(signals);
  const venues = btcVenues(signals);
  if (!venues.length) {
    const refText = reference ? `${reference.name} BTC is ${fmtUsd(reference.price)}, but ` : "";
    return section(
      "BTC venue basis",
      "Exchange prints versus a reference BTC price.",
      emptyPanel(
        `${refText}no Coinbase, Kraken, Binance, or Bitstamp BTC print is in this pull. ${healthHint(health, "coinbase_spot", "Coinbase spot")}`,
      ),
    );
  }
  let ref = reference;
  let refNote = reference ? `${reference.name} reference ${fmtUsd(reference.price)}` : "";
  if (!ref) {
    const mid = [...venues.map((venue) => venue.price)].sort((a, b) => a - b)[Math.floor(venues.length / 2)];
    ref = { name: "median loaded venue", price: mid, url: "" };
    refNote = `No CoinGecko BTC print. Basis uses the median loaded venue, ${fmtUsd(mid)}`;
  }
  const rows = venues.map((venue) => {
    const bps = ((venue.price - ref.price) / ref.price) * 10000;
    return { ...venue, bps };
  });
  rows.sort((a, b) => Math.abs(b.bps) - Math.abs(a.bps));
  const richest = rows[0];
  const tightest = [...rows].sort((a, b) => Math.abs(a.bps) - Math.abs(b.bps))[0];
  const spread = Math.max(...rows.map((row) => row.price)) - Math.min(...rows.map((row) => row.price));
  const spreadBp = (spread / ref.price) * 10000;
  const chart = barChart({
    caption: "Basis vs reference",
    readout: `${richest.name} ${bpText(richest.bps)} · ${fmtUsd(richest.price)} · cross-venue range ${spreadBp.toFixed(1)} bp`,
    mode: "diverge",
    wideValue: true,
    rows: rows.map((row) => ({
      label: row.name,
      value: row.bps,
      text: bpText(row.bps),
      href: row.href,
      format: (value) => (value === 0 ? "0" : bpText(value)),
      tip: `${row.name} ${fmtUsd(row.price)} · ${bpText(row.bps)} versus ${ref.name} ${fmtUsd(ref.price)}`,
    })),
  });
  return section(
    "BTC venue basis",
    `${refNote}. Tightest is ${tightest.name} at ${bpText(tightest.bps)}. Green is above the reference, red is below.`,
    chart,
  );
}

function energySection(signals) {
  const raw = signals.filter(isQuake);
  const groups = groupQuakes(signals);
  if (!groups.length) {
    return section(
      "Seismic energy",
      "Cumulative energy from loaded earthquake magnitudes.",
      emptyPanel("No USGS or EMSC magnitude rows are in this pull, so seismic energy cannot be summed."),
    );
  }
  const energy = seismicEnergy(groups);
  const copies = raw.length - groups.length;
  const emscOnly = groups.filter((group) => !group.usgs).length;
  if (!energy) {
    return section(
      "Seismic energy",
      `${groups.length} earthquake rows after duplicate feeds are merged.`,
      emptyPanel("Earthquake rows are present, but none are USGS magnitudes, so the USGS energy sum is not available."),
    );
  }
  const note = `Unique USGS events ${energy.n}. Equivalent magnitude is log10(sum(10^(1.5·M)))/1.5 after duplicate feeds are counted once${
    copies > 0 ? ` (${copies} extra copies removed from ${raw.length} rows)` : ""
  }${emscOnly ? `. ${emscOnly} EMSC-only events stay on the timeline and out of the energy sum` : ""}.`;
  const stats = readingList([
    { label: "Peak magnitude", value: `M${energy.max.toFixed(1)}`, detail: energy.place, href: energy.url },
    { label: "Energy-equivalent event", value: `M${energy.equivalent.toFixed(2)}`, detail: "Single event with the same cumulative energy" },
    { label: "Peak share of energy", value: `${(energy.share * 100).toFixed(1)}%`, detail: "Largest event divided by the USGS sum" },
    { label: "USGS events in the sum", value: String(energy.n), detail: "One row per event, not per feed" },
  ]);
  const timed = groups.filter((group) => group.time != null && group.mag != null);
  const readout = `Peak M${energy.max.toFixed(1)} ${energy.place} · equivalent M${energy.equivalent.toFixed(2)} · peak holds ${(energy.share * 100).toFixed(1)}% of energy`;
  const timeline = quakeCanvas(
    timed
      .map((group) => ({
        mag: group.mag,
        time: group.time,
        tip: `M${group.mag.toFixed(1)} · ${group.place} · ${fmtHour(group.time)} · ${group.source}`,
      }))
      .sort((a, b) => a.time - b.time),
    "Magnitude timeline",
    timed.length ? readout : "No timestamps on the loaded earthquakes, so the timeline is omitted.",
  );
  const bins = new Map();
  for (const group of groups) {
    if (group.mag == null) continue;
    const bin = Math.floor(group.mag);
    bins.set(bin, (bins.get(bin) || 0) + 1);
  }
  const binRows = [...bins.entries()].sort((a, b) => a[0] - b[0]);
  const distribution = barChart({
    caption: "Magnitude distribution",
    readout: binRows.length
      ? binRows.map(([bin, count]) => `M${bin}–${bin + 1} ${count}`).join(" · ")
      : "No magnitudes to bin.",
    mode: "magnitude",
    rows: binRows.map(([bin, count]) => ({
      label: `M${bin}–${bin + 1}`,
      value: count,
      text: countText(count),
      tone: bin >= 6 ? "down" : bin >= 5 ? "accent" : "neutral",
      format: (value) => countText(value),
      tip: `${countText(count)} events with magnitude from ${bin}.0 up to ${bin + 1}.0`,
    })),
  });
  const timelineBlock = timed.length
    ? timeline
    : emptyPanel("These earthquakes have magnitudes but no parseable timestamps, so the timeline is omitted. The distribution still uses the magnitudes.");
  return section("Seismic energy", note, `${stats}${timelineBlock}${distribution}`);
}

function quakeSection(signals) {
  const raw = signals.filter(isQuake);
  const groups = groupQuakes(signals).sort((a, b) => b.mag - a.mag || (b.time || 0) - (a.time || 0));
  if (!groups.length) {
    return section(
      "Earthquakes",
      "USGS and EMSC events.",
      emptyPanel("No earthquake magnitudes are in this pull."),
    );
  }
  const shown = groups.slice(0, 18);
  const list = readingList(
    shown.map((group) => ({
      label: `M${group.mag.toFixed(1)}`,
      value: group.place,
      detail: group.sources.length > 1 ? `${group.source} · ${group.sources.length} feeds merged` : group.source,
      href: group.url,
    })),
  );
  const hidden = groups.length - shown.length;
  const more = hidden > 0 ? `<p class="m-note">${hidden} more unique events are in the timeline and energy sum.</p>` : "";
  return section(
    "Earthquakes",
    `${groups.length} unique events from ${raw.length} feed rows. Repeated USGS ids and matching EMSC copies are shown once.`,
    `${list}${more}`,
  );
}

function telemetrySection(signals) {
  if (!signals.length) {
    return section(
      "Desk and source telemetry",
      "How this pull is distributed.",
      emptyPanel("This pull has no signals, so there is no desk or source volume to chart."),
    );
  }
  const desks = deskRows(signals);
  const sources = sourceRows(signals);
  const buckets = volumeBuckets(signals);
  const peak = buckets.reduce((best, bucket) => (bucket.n > (best?.n || 0) ? bucket : best), null);
  const deskChart = barChart({
    caption: "Signals by desk",
    readout: desks.map((desk) => `${desk.label} ${countText(desk.count)}`).join(" · "),
    mode: "magnitude",
    wideValue: true,
    rows: desks.map((desk, index) => ({
      label: desk.label,
      labelFull: desk.full || desk.label,
      value: desk.count,
      text: countText(desk.count),
      tone: index === 0 ? "accent" : "neutral",
      format: countText,
      tip: `${desk.full || desk.label}: ${countText(desk.count)} signals in this pull`,
    })),
  });
  const spark = buckets.length >= 2
    ? sparkline(
        buckets,
        "Signal timestamps, prior 48h",
        peak ? `Peak ${countText(peak.n)} signals in the hour of ${fmtHour(peak.t)}` : "Timestamp volume",
      )
    : emptyPanel("Signal timestamps in this pull do not cover two distinct hours inside the 48 hours before the pull, so the volume sparkline is omitted.");
  const sourceChart = barChart({
    caption: "Busiest sources",
    readout: sources[0] ? `${sources[0].label} leads with ${countText(sources[0].count)} signals` : "No sources",
    mode: "magnitude",
    wideLabel: true,
    wideValue: true,
    rows: sources.map((source, index) => ({
      label: source.label,
      value: source.count,
      text: countText(source.count),
      tone: index === 0 ? "accent" : "neutral",
      format: countText,
      tip: `${source.label}: ${countText(source.count)} signals in this pull`,
    })),
  });
  const uniqueSources = new Set(signals.map((signal) => signal.sourceId || signal.source)).size;
  return section(
    "Desk and source telemetry",
    `${countText(signals.length)} signals across ${countText(uniqueSources)} sources. The sparkline counts timestamps in the 48 hours before this pull, not a live request rate.`,
    `${deskChart}${spark}${sourceChart}`,
  );
}

function otherSection(signals, book) {
  const symbols = new Set(liquidCoins(book).map((coin) => coin.symbol));
  const seenTitles = new Set();
  const seenSymbols = new Set();
  const rows = [];
  const ranked = signals
    .filter((signal) => primaryMetric(signal))
    .sort((a, b) => (b.score || 0) - (a.score || 0) || Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));
  for (const signal of ranked) {
    if (isQuake(signal)) continue;
    const symbol = String(signal.metrics?.symbol || "")
      .replace(/USDT$/i, "")
      .toUpperCase();
    if (symbol && (symbols.has(symbol) || seenSymbols.has(symbol))) continue;
    if (signal.sourceId === "defillama_chains" || signal.sourceId === "treasury_avg_rates") continue;
    if (["coinbase_spot", "coinbase_rates", "kraken_ticker", "bitstamp_btcusd", "binance_prices", "binance_vision_ticker24", "binance_ticker24"].includes(signal.sourceId) && /btc/i.test(`${signal.title} ${signal.metrics?.symbol || ""}`)) {
      continue;
    }
    const key = titleKey(signal.title);
    if (!key || seenTitles.has(key)) continue;
    seenTitles.add(key);
    if (symbol) seenSymbols.add(symbol);
    rows.push(signal);
    if (rows.length >= 24) break;
  }
  if (!rows.length) {
    return section(
      "Other readings",
      "Signals with a numeric metric that are not already charted above.",
      emptyPanel("Every numeric reading in this pull is already on a chart above."),
    );
  }
  return section(
    "Other readings",
    "Highest-scored metrics that are not already drawn as movers, TVL, coupons, basis, or earthquakes.",
    readingList(
      rows.map((signal) => ({
        label: signal.title,
        value: primaryMetric(signal),
        detail: signal.source,
        href: signal.url,
      })),
    ),
  );
}

/** @deprecated name kept for call sites — renders the measured view, including its charts. */
export function renderCharts(signals, health) {
  return renderMeasuredData(signals, health);
}

export function renderMeasuredData(signals, health) {
  chartSpecs.clear();
  const list = Array.isArray(signals) ? signals : [];
  measuredSignals = list;
  rememberSignals(list);
  const book = analyze(list);
  return [
    liquidSection(book, list),
    defiSection(list, book),
    treasurySection(list, book, health),
    basisSection(list, health),
    energySection(list),
    quakeSection(list),
    telemetrySection(list),
    otherSection(list, book),
  ].join("");
}

