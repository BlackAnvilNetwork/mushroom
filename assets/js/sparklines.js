// Pure static SVG sparklines, Regime gauge, and 24h GDELT pulse histogram.
// Zero external dependencies; respects Dark & Light CSS custom properties.

const SVG_NS = "http://www.w3.org/2000/svg";
let gradSeq = 0;

function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null && v !== false) node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

export function renderSparklineSvg(points, opts = {}) {
  const {
    width = 112,
    height = 30,
    tone = "accent",
    label = "Trend sparkline",
    showDot = true,
  } = opts;
  const nums = (points || [])
    .map((p) => (typeof p === "number" ? p : Number(p?.v ?? p?.value)))
    .filter((n) => Number.isFinite(n));
  if (nums.length < 2) return null;

  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const padX = 3;
  const padY = 4;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = nums.map((v, i) => {
    const x = padX + (i / (nums.length - 1)) * innerW;
    const y = padY + innerH - ((v - min) / span) * innerH;
    return [x, y];
  });

  const linePoints = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const areaPoints = `${padX},${height - 1} ${linePoints} ${(padX + innerW).toFixed(1)},${height - 1}`;

  const strokeColor =
    tone === "good" ? "var(--good)" :
    tone === "danger" ? "var(--danger)" :
    tone === "info" ? "var(--info)" :
    "var(--accent)";

  const gid = `v2-sp-${++gradSeq}`;
  const [lastX, lastY] = coords[coords.length - 1];

  return svgEl(
    "svg",
    {
      class: `v2-sparkline v2-spark-${tone}`,
      viewBox: `0 0 ${width} ${height}`,
      width,
      height,
      role: "img",
      "aria-label": label,
      preserveAspectRatio: "none",
    },
    [
      svgEl("defs", {}, [
        svgEl("linearGradient", { id: gid, x1: "0", y1: "0", x2: "0", y2: "1" }, [
          svgEl("stop", { offset: "0%", "stop-color": strokeColor, "stop-opacity": "0.28" }),
          svgEl("stop", { offset: "100%", "stop-color": strokeColor, "stop-opacity": "0.01" }),
        ]),
      ]),
      svgEl("polygon", { points: areaPoints, fill: `url(#${gid})` }),
      svgEl("polyline", {
        points: linePoints,
        fill: "none",
        stroke: strokeColor,
        "stroke-width": "1.6",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
      showDot
        ? svgEl("circle", {
            cx: lastX.toFixed(1),
            cy: lastY.toFixed(1),
            r: "2.3",
            fill: strokeColor,
          })
        : null,
    ],
  );
}

export function renderRegimeGaugeSvg(score, label = "Neutral") {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(Number(score)) ? Number(score) : 50));
  const r = 46;
  const cx = 60;
  const cy = 56;
  const halfCirc = Math.PI * r;
  const dashOffset = halfCirc * (1 - clamped / 100);
  const toneColor =
    clamped <= 38 ? "var(--danger)" :
    clamped >= 62 ? "var(--good)" :
    "var(--accent)";

  const angleRad = Math.PI * (1 - clamped / 100);
  const dotX = cx + r * Math.cos(angleRad);
  const dotY = cy - r * Math.sin(angleRad);

  return svgEl(
    "svg",
    {
      class: "v2-regime-gauge",
      viewBox: "0 0 120 68",
      width: 120,
      height: 68,
      role: "img",
      "aria-label": `Market regime score ${Math.round(clamped)} out of 100, ${label}`,
    },
    [
      svgEl("path", {
        d: `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`,
        fill: "none",
        stroke: "var(--border-hairline, var(--line))",
        "stroke-width": "7",
        "stroke-linecap": "round",
      }),
      svgEl("path", {
        d: `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`,
        fill: "none",
        stroke: toneColor,
        "stroke-width": "7",
        "stroke-linecap": "round",
        "stroke-dasharray": halfCirc.toFixed(2),
        "stroke-dashoffset": dashOffset.toFixed(2),
      }),
      svgEl("circle", {
        cx: dotX.toFixed(1),
        cy: dotY.toFixed(1),
        r: "4.5",
        fill: "var(--surface-1, var(--panel))",
        stroke: toneColor,
        "stroke-width": "2.4",
      }),
      svgEl(
        "text",
        {
          x: cx,
          y: cy - 8,
          "text-anchor": "middle",
          class: "v2-gauge-num",
          fill: "var(--text)",
        },
        String(Math.round(clamped)),
      ),
      svgEl(
        "text",
        {
          x: cx,
          y: cy + 8,
          "text-anchor": "middle",
          class: "v2-gauge-sub",
          fill: "var(--muted)",
        },
        "/ 100",
      ),
    ],
  );
}

export function renderGdeltPulseSvg(windows, selectedWindow, onSelectWindow) {
  if (!Array.isArray(windows) || !windows.length) return null;
  const maxEvents = Math.max(1, ...windows.map((w) => Number(w.event_count || w.row_count || 0)));
  const wrap = document.createElement("div");
  wrap.className = "v2-gdelt-pulse";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", "24-hour GDELT 15-minute activity pulse");

  const bars = document.createElement("div");
  bars.className = "v2-gdelt-bars";

  for (const w of windows) {
    const count = Number(w.event_count || w.row_count || 0);
    const tone = Number(w.tone_avg ?? 0);
    const pct = Math.max(10, Math.round((count / maxEvents) * 100));
    const isSel = w.window === selectedWindow;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `v2-gdelt-bar${isSel ? " is-selected" : ""}${tone <= -2.5 ? " is-tense" : ""}`;
    btn.style.height = `${pct}%`;
    const stamp = String(w.window_iso || w.window || "").replace("T", " ").replace("Z", " UTC");
    btn.title = `${stamp} · ${count.toLocaleString()} events · tone ${tone.toFixed(2)}`;
    btn.setAttribute("aria-label", btn.title);
    btn.addEventListener("click", () => onSelectWindow?.(w.window));
    bars.append(btn);
  }

  wrap.append(bars);
  return wrap;
}

export function renderDeltaBar(changePct) {
  const n = Number(changePct);
  if (!Number.isFinite(n)) return null;
  const wrap = document.createElement("div");
  wrap.className = "v2-delta-bar";
  wrap.setAttribute("aria-hidden", "true");
  const fill = document.createElement("span");
  const mag = Math.min(100, Math.max(8, Math.abs(n) * 14));
  fill.className = n >= 0 ? "is-up" : "is-down";
  fill.style.width = `${mag}%`;
  wrap.append(fill);
  return wrap;
}
