/** World country outlines + interactive zoom/pan, scaled pins, clustering, region labels, and legend. */

const ATLAS_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";
let atlasPromise = null;

function decodeArcs(topology) {
  const { scale, translate } = topology.transform;
  return topology.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
}

function ringCoords(arcs, indexes) {
  const coords = [];
  for (const index of indexes) {
    const arc = index < 0 ? arcs[~index].slice().reverse() : arcs[index];
    if (!arc) continue;
    coords.push(...(coords.length ? arc.slice(1) : arc));
  }
  return coords;
}

function geometryRings(arcs, geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return geometry.arcs.map((ring) => ringCoords(arcs, ring));
  if (geometry.type === "MultiPolygon") return geometry.arcs.flatMap((polygon) => polygon.map((ring) => ringCoords(arcs, ring)));
  return [];
}

export function projectPoint(lat, lon, width, height) {
  return {
    x: ((Number(lon) + 180) / 360) * width,
    y: ((90 - Number(lat)) / 180) * height,
  };
}

function pathFromRings(rings, width, height) {
  return rings
    .map((ring) =>
      ring
        .map(([lon, lat], index) => {
          const { x, y } = projectPoint(lat, lon, width, height);
          return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(""),
    )
    .filter(Boolean)
    .map((d) => `${d}Z`)
    .join("");
}

export async function loadAtlas() {
  if (!atlasPromise) {
    atlasPromise = fetch(ATLAS_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`Atlas HTTP ${response.status}`);
        return response.json();
      })
      .then((topology) => {
        const arcs = decodeArcs(topology);
        const geometries = topology.objects?.countries?.geometries || [];
        return geometries.map((geometry) => geometryRings(arcs, geometry)).filter((rings) => rings.length);
      })
      .catch((error) => {
        atlasPromise = null;
        throw error;
      });
  }
  return atlasPromise;
}

export function landPaths(countries, width, height) {
  return countries.map((rings) => pathFromRings(rings, width, height)).filter(Boolean);
}

const REGION_LABELS = [
  { name: "North America", lat: 46, lon: -102 },
  { name: "South America", lat: -14, lon: -58 },
  { name: "Europe", lat: 51, lon: 14 },
  { name: "Africa", lat: 5, lon: 20 },
  { name: "Middle East", lat: 28, lon: 45 },
  { name: "Russia", lat: 62, lon: 96 },
  { name: "South Asia", lat: 22, lon: 79 },
  { name: "East Asia", lat: 36, lon: 112 },
  { name: "Oceania", lat: -25, lon: 135 },
];

const COUNTRY_LABELS = [
  { name: "USA", lat: 39, lon: -98 },
  { name: "Canada", lat: 57, lon: -106 },
  { name: "Mexico", lat: 23, lon: -102 },
  { name: "Brazil", lat: -10, lon: -52 },
  { name: "Argentina", lat: -35, lon: -64 },
  { name: "UK", lat: 54, lon: -2 },
  { name: "France", lat: 46.5, lon: 2.5 },
  { name: "Germany", lat: 51, lon: 10.5 },
  { name: "Ukraine", lat: 49, lon: 31.5 },
  { name: "Turkey", lat: 39, lon: 35 },
  { name: "Iran", lat: 32.5, lon: 53.5 },
  { name: "Israel", lat: 31.5, lon: 35 },
  { name: "Saudi Arabia", lat: 24, lon: 45 },
  { name: "Egypt", lat: 26.5, lon: 30 },
  { name: "Nigeria", lat: 9.5, lon: 8 },
  { name: "South Africa", lat: -29, lon: 24 },
  { name: "India", lat: 21, lon: 79 },
  { name: "China", lat: 35, lon: 104 },
  { name: "Japan", lat: 36.5, lon: 138.5 },
  { name: "Indonesia", lat: -2, lon: 118 },
  { name: "Australia", lat: -25.5, lon: 134 },
];

const LEGEND_ITEMS = [
  { label: "Conflict", color: "#ff6d4a" },
  { label: "Protest", color: "#e4b15a" },
  { label: "Cooperation", color: "#7dcea0" },
  { label: "Diplomacy / Events", color: "#7eb6ff" },
  { label: "Earthquakes (scaled by M)", color: "#ffb020" },
  { label: "Earth / Hazards", color: "#56d49b" },
  { label: "Science", color: "#c4a1ff" },
  { label: "Other", color: "#9ad0ff" },
];

function escHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseMagnitude(title) {
  const match = String(title || "").match(/\bM\s*(\d+(?:\.\d+)?)/i);
  return match ? Number(match[1]) : null;
}

function pinBaseRadius(pin) {
  if (pin.mag != null && Number.isFinite(pin.mag)) {
    if (pin.mag >= 6.5) return 9.2;
    if (pin.mag >= 5.5) return 7.0;
    if (pin.mag >= 4.5) return 5.2;
    return 3.8;
  }
  if (pin.mentions != null && pin.mentions >= 15) return 6.2;
  if (pin.mentions != null && pin.mentions >= 6) return 5.0;
  if (pin.fill === "#ff6d4a") return 5.0;
  return 3.8;
}

function clusterPins(pins, zoom) {
  if (zoom >= 3.6 || pins.length <= 1) {
    return pins.map((pin) => ({ type: "pin", x: pin.x, y: pin.y, pin }));
  }
  const threshold = 22 / zoom;
  const thresholdSq = threshold * threshold;
  const used = new Uint8Array(pins.length);
  const items = [];

  for (let i = 0; i < pins.length; i += 1) {
    if (used[i]) continue;
    const seed = pins[i];
    const group = [seed];
    used[i] = 1;
    let sumX = seed.x;
    let sumY = seed.y;
    for (let j = i + 1; j < pins.length; j += 1) {
      if (used[j]) continue;
      const dx = pins[j].x - seed.x;
      const dy = pins[j].y - seed.y;
      if (dx * dx + dy * dy <= thresholdSq) {
        used[j] = 1;
        group.push(pins[j]);
        sumX += pins[j].x;
        sumY += pins[j].y;
      }
    }
    if (group.length === 1) {
      items.push({ type: "pin", x: seed.x, y: seed.y, pin: seed });
    } else {
      // Dominant color by count
      const colorCounts = new Map();
      let maxMag = null;
      for (const p of group) {
        colorCounts.set(p.fill, (colorCounts.get(p.fill) || 0) + 1);
        if (p.mag != null && (maxMag == null || p.mag > maxMag)) maxMag = p.mag;
      }
      let dominantColor = group[0].fill;
      let bestCount = 0;
      for (const [color, count] of colorCounts) {
        if (count > bestCount) {
          bestCount = count;
          dominantColor = color;
        }
      }
      items.push({
        type: "cluster",
        x: sumX / group.length,
        y: sumY / group.length,
        count: group.length,
        fill: dominantColor,
        maxMag,
        pins: group,
      });
    }
  }
  return items;
}

const mapViewState = {
  zoom: 1,
  cx: 480,
  cy: 240,
};

export function resetAtlasViewState() {
  mapViewState.zoom = 1;
  mapViewState.cx = 480;
  mapViewState.cy = 240;
}

export function upgradeAtlasMap(host, pinMetaMap = new Map()) {
  if (!host || host.dataset.atlasUpgraded === "1") return;
  const origSvg = host.querySelector("svg");
  if (!origSvg) return;

  const width = 960;
  const height = 480;

  // Preserve original land paths
  const landMarkup = [...origSvg.querySelectorAll("path")]
    .map((p) => p.outerHTML)
    .join("");

  // Extract pins + preserve click handlers by keeping hidden trigger buttons or dispatching click
  const origCircles = [...origSvg.querySelectorAll("circle.atlas-pin")];
  const pins = origCircles.map((circle) => {
    const id = circle.getAttribute("data-pin") || "";
    const cx = Number(circle.getAttribute("cx"));
    const cy = Number(circle.getAttribute("cy"));
    const fill = circle.getAttribute("fill") || "#9ad0ff";
    const selected = circle.hasAttribute("stroke");
    const title = circle.querySelector("title")?.textContent || "";
    const meta = pinMetaMap.get(id) || {};
    const mag = meta.mag ?? parseMagnitude(title);
    const mentions = meta.mentions ?? null;
    return {
      id,
      x: cx,
      y: cy,
      fill,
      selected,
      title,
      mag,
      mentions,
      origNode: circle,
    };
  });

  // Keep a hidden container with the original circle nodes so clicking an upgraded pin can delegate to app.js's exact listener!
  const delegateTray = document.createElement("div");
  delegateTray.style.display = "none";
  delegateTray.setAttribute("aria-hidden", "true");
  for (const p of pins) { p.origNode.classList.remove("atlas-pin"); delegateTray.append(p.origNode); }

  host.dataset.atlasUpgraded = "1";
  host.innerHTML = "";
  host.append(delegateTray);

  // Controls bar
  const controls = document.createElement("div");
  controls.className = "atlas-controls";
  controls.setAttribute("role", "toolbar");
  controls.setAttribute("aria-label", "Map zoom and pan controls");

  const zoomOutBtn = document.createElement("button");
  zoomOutBtn.type = "button";
  zoomOutBtn.className = "atlas-ctrl-btn";
  zoomOutBtn.textContent = "−";
  zoomOutBtn.title = "Zoom out";
  zoomOutBtn.setAttribute("aria-label", "Zoom out");

  const zoomReadout = document.createElement("span");
  zoomReadout.className = "atlas-zoom-readout";

  const zoomInBtn = document.createElement("button");
  zoomInBtn.type = "button";
  zoomInBtn.className = "atlas-ctrl-btn";
  zoomInBtn.textContent = "+";
  zoomInBtn.title = "Zoom in";
  zoomInBtn.setAttribute("aria-label", "Zoom in");

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "atlas-ctrl-btn";
  resetBtn.textContent = "Reset";
  resetBtn.title = "Reset map view";
  resetBtn.setAttribute("aria-label", "Reset map view");

  controls.append(zoomOutBtn, zoomReadout, zoomInBtn, resetBtn);
  host.append(controls);

  // SVG element
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Interactive world map of this pull");
  host.append(svg);

  // Graticule lines
  let graticule = "";
  for (let lon = -150; lon <= 150; lon += 30) {
    const x = ((lon + 180) / 360) * width;
    graticule += `<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${height}" stroke="rgba(126,182,255,0.08)" stroke-width="0.6"/>`;
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = ((90 - lat) / 180) * height;
    graticule += `<line x1="0" y1="${y.toFixed(1)}" x2="${width}" y2="${y.toFixed(1)}" stroke="rgba(126,182,255,0.08)" stroke-width="0.6"/>`;
  }

  function clampView() {
    mapViewState.zoom = Math.max(1, Math.min(8, mapViewState.zoom));
    const vw = width / mapViewState.zoom;
    const vh = height / mapViewState.zoom;
    mapViewState.cx = Math.max(vw / 2, Math.min(width - vw / 2, mapViewState.cx));
    mapViewState.cy = Math.max(vh / 2, Math.min(height - vh / 2, mapViewState.cy));
  }

  function renderSvg() {
    clampView();
    const z = mapViewState.zoom;
    const vw = width / z;
    const vh = height / z;
    const vx = mapViewState.cx - vw / 2;
    const vy = mapViewState.cy - vh / 2;
    svg.setAttribute("viewBox", `${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
    zoomReadout.textContent = `${z.toFixed(1)}×`;

    const regionFontSize = Math.max(5.5, 10.5 / Math.sqrt(z));
    const countryFontSize = Math.max(4.5, 8.5 / Math.sqrt(z));

    const regionLabelsSvg = REGION_LABELS.map((r) => {
      const p = projectPoint(r.lat, r.lon, width, height);
      return `<text class="atlas-region-label" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" font-size="${regionFontSize.toFixed(1)}" text-anchor="middle">${escHtml(r.name)}</text>`;
    }).join("");

    const countryLabelsSvg =
      z >= 1.5
        ? COUNTRY_LABELS.map((c) => {
            const p = projectPoint(c.lat, c.lon, width, height);
            return `<text class="atlas-country-label" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" font-size="${countryFontSize.toFixed(1)}" text-anchor="middle">${escHtml(c.name)}</text>`;
          }).join("")
        : "";

    const items = clusterPins(pins, z);
    const invScale = 1 / Math.pow(z, 0.58);

    const markersSvg = items
      .map((item, idx) => {
        if (item.type === "cluster") {
          const r = Math.min(16, (8.5 + Math.log2(item.count) * 2.3)) * invScale;
          const fontSize = Math.max(6, 9.5 * invScale);
          const tip = `${item.count} items${item.maxMag != null ? ` (max M${item.maxMag.toFixed(1)})` : ""} — click to zoom in`;
          return `<g class="atlas-cluster" data-cluster="${idx}" data-cx="${item.x.toFixed(1)}" data-cy="${item.y.toFixed(1)}">
            <circle cx="${item.x.toFixed(1)}" cy="${item.y.toFixed(1)}" r="${(r * 1.28).toFixed(2)}" fill="${item.fill}" fill-opacity="0.24"></circle>
            <circle cx="${item.x.toFixed(1)}" cy="${item.y.toFixed(1)}" r="${r.toFixed(2)}" fill="${item.fill}" stroke="#08121a" stroke-width="${(1.2 * invScale).toFixed(2)}"><title>${escHtml(tip)}</title></circle>
            <text class="atlas-cluster-text" x="${item.x.toFixed(1)}" y="${item.y.toFixed(1)}" font-size="${fontSize.toFixed(1)}">${item.count}</text>
          </g>`;
        }
        const p = item.pin;
        const baseR = pinBaseRadius(p);
        const r = baseR * invScale;
        const strokeAttr = p.selected
          ? `stroke="#f4efe4" stroke-width="${(1.8 * invScale).toFixed(2)}"`
          : `stroke="#08121a" stroke-width="${(0.75 * invScale).toFixed(2)}"`;
        const halo =
          p.mag != null && p.mag >= 5.5
            ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(r * 1.65).toFixed(2)}" fill="none" stroke="${p.fill}" stroke-opacity="0.45" stroke-width="${(1 * invScale).toFixed(2)}" pointer-events="none"></circle>`
            : "";
        return `${halo}<circle class="atlas-pin" data-pin="${escHtml(p.id)}" data-mag="${p.mag != null ? p.mag : ""}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(2)}" fill="${p.fill}" fill-opacity="0.92" ${strokeAttr}><title>${escHtml(p.title)}</title></circle>`;
      })
      .join("");

    svg.innerHTML = `
      <rect width="${width}" height="${height}" fill="#08121a"></rect>
      <g class="atlas-graticule">${graticule}</g>
      <g class="atlas-land">${landMarkup}</g>
      <g class="atlas-labels">${regionLabelsSvg}${countryLabelsSvg}</g>
      <g class="atlas-markers">${markersSvg}</g>
    `;

    svg.querySelectorAll(".atlas-cluster").forEach((node) => {
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        mapViewState.cx = Number(node.getAttribute("data-cx"));
        mapViewState.cy = Number(node.getAttribute("data-cy"));
        mapViewState.zoom = Math.min(8, mapViewState.zoom * 2.2);
        renderSvg();
      });
    });

    svg.querySelectorAll(".atlas-pin").forEach((node) => {
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        const id = node.getAttribute("data-pin");
        const target = pins.find((p) => p.id === id);
        if (target?.origNode) {
          target.origNode.dispatchEvent(new MouseEvent("click", { bubbles: false }));
        }
      });
    });
  }

  zoomInBtn.addEventListener("click", () => {
    mapViewState.zoom = Math.min(8, mapViewState.zoom * 1.5);
    renderSvg();
  });
  zoomOutBtn.addEventListener("click", () => {
    mapViewState.zoom = Math.max(1, mapViewState.zoom / 1.5);
    renderSvg();
  });
  resetBtn.addEventListener("click", () => {
    resetAtlasViewState();
    renderSvg();
  });

  // Wheel zoom
  svg.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.25 : 0.8;
      mapViewState.zoom = Math.max(1, Math.min(8, mapViewState.zoom * factor));
      renderSvg();
    },
    { passive: false },
  );

  // Drag pan
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startCx = 0;
  let startCy = 0;

  svg.addEventListener("pointerdown", (event) => {
    if (event.target.closest?.(".atlas-pin, .atlas-cluster")) return;
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    startCx = mapViewState.cx;
    startCy = mapViewState.cy;
    svg.classList.add("is-dragging");
    svg.setPointerCapture?.(event.pointerId);
  });

  svg.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const vw = width / mapViewState.zoom;
    const vh = height / mapViewState.zoom;
    const dx = ((event.clientX - startX) / rect.width) * vw;
    const dy = ((event.clientY - startY) / rect.height) * vh;
    mapViewState.cx = startCx - dx;
    mapViewState.cy = startCy - dy;
    renderSvg();
  });

  const endDrag = () => {
    dragging = false;
    svg.classList.remove("is-dragging");
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);

  renderSvg();

  // Render color legend right after #world-atlas (idempotent)
  const parent = host.parentElement;
  if (parent && !parent.querySelector(".atlas-legend")) {
    const legend = document.createElement("div");
    legend.className = "atlas-legend";
    legend.setAttribute("aria-label", "Map color and size legend");
    const titleSpan = document.createElement("span");
    titleSpan.className = "atlas-legend-title";
    titleSpan.textContent = "Legend";
    legend.append(titleSpan);
    for (const item of LEGEND_ITEMS) {
      const entry = document.createElement("span");
      entry.className = "atlas-legend-item";
      const dot = document.createElement("i");
      dot.className = "atlas-legend-dot";
      dot.style.background = item.color;
      entry.append(dot, document.createTextNode(item.label));
      legend.append(entry);
    }
    const scaleNote = document.createElement("span");
    scaleNote.className = "atlas-legend-scale";
    scaleNote.textContent = "Numbered circles = clustered pins (click to zoom)";
    legend.append(scaleNote);
    host.insertAdjacentElement("afterend", legend);
  }
}
