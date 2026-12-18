/** Vector world map from Natural Earth 110m. No tile server required. */

const ATLAS_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";
const SVG_NS = "http://www.w3.org/2000/svg";
let atlasPromise = null;
let labelCache = [];
let quakeIndex = null;
let mapView = { x: 0, y: 0, k: 1 };
let lastLayer = "";

const REGION_LABELS = [
  { name: "North America", lat: 58, lon: -112 },
  { name: "South America", lat: -12, lon: -58 },
  { name: "Europe", lat: 54, lon: 16 },
  { name: "Africa", lat: 8, lon: 20 },
  { name: "Middle East", lat: 28, lon: 46 },
  { name: "Russia", lat: 64, lon: 96 },
  { name: "East Asia", lat: 42, lon: 108 },
  { name: "South Asia", lat: 22, lon: 78 },
  { name: "Southeast Asia", lat: 8, lon: 112 },
  { name: "Australia", lat: -26, lon: 134 },
];

const COLOR_LABELS = [
  { color: "#ffb020", label: "Earthquake" },
  { color: "#ff6d4a", label: "Conflict" },
  { color: "#e4b15a", label: "Protest" },
  { color: "#7eb6ff", label: "Other world event" },
  { color: "#7dcea0", label: "Earth hazard or cooperation" },
  { color: "#c4a1ff", label: "Field science" },
  { color: "#9ad0ff", label: "Other pin" },
];

const SHORT_NAMES = {
  "United States of America": "United States",
  "Russian Federation": "Russia",
  "Democratic Republic of the Congo": "DR Congo",
  "Central African Republic": "Central African Rep.",
  "Bosnia and Herzegovina": "Bosnia",
  "Dominican Republic": "Dominican Rep.",
  "Equatorial Guinea": "Eq. Guinea",
  "Solomon Islands": "Solomon Is.",
};

export function setQuakeIndex(index) {
  quakeIndex = index;
}

export function getQuakeIndex() {
  return quakeIndex;
}

function decodeArcs(topology) {
  const { scale, translate } = topology.transform || { scale: [1, 1], translate: [0, 0] };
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

function ringStats(ring) {
  if (!ring?.length) return null;
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    const cross = x1 * y2 - x2 * y1;
    area += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  area *= 0.5;
  if (!area) {
    const lon = ring.reduce((sum, point) => sum + point[0], 0) / ring.length;
    const lat = ring.reduce((sum, point) => sum + point[1], 0) / ring.length;
    return { area: 0, lon, lat };
  }
  return { area: Math.abs(area), lon: cx / (6 * area), lat: cy / (6 * area) };
}

function countryLabel(name, rings) {
  let best = null;
  for (const ring of rings) {
    const stats = ringStats(ring);
    if (!stats) continue;
    if (!best || stats.area > best.area) best = stats;
  }
  if (!best || !name || name === "Antarctica") return null;
  return {
    name: SHORT_NAMES[name] || name,
    lat: best.lat,
    lon: best.lon,
    area: best.area,
  };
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
        const features = geometries
          .map((geometry) => ({
            rings: geometryRings(arcs, geometry),
            name: geometry.properties?.name || "",
          }))
          .filter((feature) => feature.rings.length);
        labelCache = features
          .map((feature) => countryLabel(feature.name, feature.rings))
          .filter(Boolean)
          .sort((a, b) => b.area - a.area);
        return features.map((feature) => feature.rings);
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

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function pinRadius(circle) {
  const title = circle.querySelector("title")?.textContent || "";
  const mag = title.match(/\bM\s?(\d+(?:\.\d+)?)/i);
  if (mag) return Math.max(3.6, Math.min(14, 2.1 + (Number(mag[1]) - 4) * 1.8));
  const fill = (circle.getAttribute("fill") || "").toLowerCase();
  if (fill === "#ff6d4a") return 5.6;
  if (fill === "#e4b15a") return 4.8;
  if (fill === "#c4a1ff") return 4.3;
  return Math.max(3.3, Number(circle.getAttribute("r")) || 3.4);
}

function titleScore(title, prefer) {
  if (prefer && title === prefer) return 100;
  let score = 0;
  if (/\d+\s*km\b/i.test(title || "")) score += 5;
  if (/[a-z]/.test(title || "")) score += 3;
  return score;
}

function dropDuplicateQuakePins(viewport) {
  const index = quakeIndex;
  if (!index?.titleToId) return;
  const groups = new Map();
  for (const circle of viewport.querySelectorAll(".atlas-pin")) {
    const title = circle.querySelector("title")?.textContent || "";
    const id = index.titleToId.get(title);
    if (id == null) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(circle);
  }
  for (const [id, group] of groups) {
    if (group.length < 2) continue;
    const prefer = index.keepTitle?.get(id) || "";
    group.sort((a, b) => {
      const aTitle = a.querySelector("title")?.textContent || "";
      const bTitle = b.querySelector("title")?.textContent || "";
      const aSel = a.hasAttribute("stroke") ? 40 : 0;
      const bSel = b.hasAttribute("stroke") ? 40 : 0;
      return bSel + titleScore(bTitle, prefer) - (aSel + titleScore(aTitle, prefer));
    });
    group.slice(1).forEach((node) => node.remove());
  }
}

function paintLabels(viewport, width, height) {
  viewport.querySelectorAll(".atlas-label").forEach((node) => node.remove());
  const zoomed = mapView.k >= 1.75;
  const labels = zoomed ? labelCache.slice(0, mapView.k >= 3.2 ? 48 : 22) : REGION_LABELS;
  const anchor = viewport.querySelector(".atlas-pin, .atlas-cluster");
  for (const label of labels) {
    if (!Number.isFinite(label.lat) || !Number.isFinite(label.lon)) continue;
    const { x, y } = projectPoint(label.lat, label.lon, width, height);
    const text = svgEl("text", {
      class: "atlas-label",
      x: x.toFixed(1),
      y: y.toFixed(1),
      "text-anchor": "middle",
      "font-size": (zoomed ? 12 : 13) / mapView.k,
    });
    text.textContent = label.name;
    if (anchor) viewport.insertBefore(text, anchor);
    else viewport.append(text);
  }
}

function clusterPins(viewport) {
  viewport.querySelectorAll(".atlas-cluster").forEach((node) => node.remove());
  const circles = [...viewport.querySelectorAll(".atlas-pin")].filter((circle) => !circle.hasAttribute("stroke"));
  circles.forEach((circle) => {
    circle.style.display = "";
  });
  const cell = 20 / mapView.k;
  const unused = circles.slice();
  while (unused.length) {
    const seed = unused.shift();
    const group = [seed];
    const sx = Number(seed.getAttribute("cx"));
    const sy = Number(seed.getAttribute("cy"));
    for (let i = unused.length - 1; i >= 0; i -= 1) {
      const x = Number(unused[i].getAttribute("cx"));
      const y = Number(unused[i].getAttribute("cy"));
      if ((x - sx) ** 2 + (y - sy) ** 2 <= cell ** 2) {
        group.push(unused[i]);
        unused.splice(i, 1);
      }
    }
    if (group.length < 2) continue;
    let cx = 0;
    let cy = 0;
    for (const circle of group) {
      cx += Number(circle.getAttribute("cx"));
      cy += Number(circle.getAttribute("cy"));
      circle.style.display = "none";
    }
    cx /= group.length;
    cy /= group.length;
    const radius = 7 + Math.min(9, Math.sqrt(group.length) * 2.4);
    const bubble = svgEl("g", { class: "atlas-cluster", transform: `translate(${cx.toFixed(1)} ${cy.toFixed(1)})` });
    bubble.append(svgEl("circle", { r: radius, fill: "#143044", stroke: "#f4efe4", "stroke-width": 1.2 / mapView.k }));
    const text = svgEl("text", {
      "text-anchor": "middle",
      dy: "0.35em",
      fill: "#f4efe4",
      "font-size": 11 / mapView.k,
      "font-family": "Outfit, sans-serif",
    });
    text.textContent = String(group.length);
    bubble.append(text);
    bubble.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      zoomToGroup(group);
    });
    viewport.append(bubble);
  }
  const count = document.querySelector(".observatory .map-filters .muted");
  if (count) {
    const pins = viewport.querySelectorAll(".atlas-pin").length;
    const groups = viewport.querySelectorAll(".atlas-cluster").length;
    count.textContent = groups ? `${pins} pins · ${groups} clusters` : `${pins} pins`;
  }
}

function applyTransform(viewport, svg) {
  viewport.setAttribute("transform", `translate(${mapView.x.toFixed(2)} ${mapView.y.toFixed(2)}) scale(${mapView.k.toFixed(4)})`);
  if (svg) svg.style.touchAction = mapView.k > 1.01 ? "none" : "pan-y";
}

function clampView() {
  mapView.k = Math.min(8, Math.max(1, mapView.k));
  if (mapView.k <= 1.01) {
    mapView.k = 1;
    mapView.x = 0;
    mapView.y = 0;
  }
}

function zoomAt(viewport, svg, anchorX, anchorY, nextK, animate) {
  const ratio = nextK / mapView.k;
  const target = {
    k: nextK,
    x: anchorX - ratio * (anchorX - mapView.x),
    y: anchorY - ratio * (anchorY - mapView.y),
  };
  if (!animate) {
    mapView = target;
    clampView();
    applyTransform(viewport, svg);
    paintLabels(viewport, 960, 480);
    clusterPins(viewport);
    return;
  }
  const start = { ...mapView };
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 180);
    const eased = 1 - (1 - t) ** 2;
    mapView = {
      k: start.k + (target.k - start.k) * eased,
      x: start.x + (target.x - start.x) * eased,
      y: start.y + (target.y - start.y) * eased,
    };
    clampView();
    applyTransform(viewport, svg);
    if (t < 1) requestAnimationFrame(step);
    else {
      paintLabels(viewport, 960, 480);
      clusterPins(viewport);
    }
  };
  requestAnimationFrame(step);
}

function animateView(viewport, svg, target) {
  const start = { ...mapView };
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 200);
    const eased = 1 - (1 - t) ** 2;
    mapView = {
      k: start.k + (target.k - start.k) * eased,
      x: start.x + (target.x - start.x) * eased,
      y: start.y + (target.y - start.y) * eased,
    };
    clampView();
    applyTransform(viewport, svg);
    if (t < 1) requestAnimationFrame(step);
    else {
      paintLabels(viewport, 960, 480);
      clusterPins(viewport);
    }
  };
  requestAnimationFrame(step);
}

function zoomToGroup(group) {
  const svg = group[0]?.ownerSVGElement;
  const viewport = svg?.querySelector(".atlas-viewport");
  if (!svg || !viewport) return;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const circle of group) {
    const x = Number(circle.getAttribute("cx"));
    const y = Number(circle.getAttribute("cy"));
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const k = Math.min(8, Math.max(mapView.k * 1.8, 2.6));
  animateView(viewport, svg, { k, x: 480 - k * cx, y: 240 - k * cy });
}

function clientToViewBox(svg, clientX, clientY) {
  const rect = svg.getBoundingClientRect();
  const box = svg.viewBox.baseVal;
  const width = box?.width || 960;
  const height = box?.height || 480;
  return {
    x: ((clientX - rect.left) / Math.max(rect.width, 1)) * width,
    y: ((clientY - rect.top) / Math.max(rect.height, 1)) * height,
  };
}

function syncLayer(view) {
  const layer = view.querySelector(".map-filters .chip.on")?.textContent?.trim() || "all";
  if (layer !== lastLayer) {
    lastLayer = layer;
    mapView = { x: 0, y: 0, k: 1 };
  }
}

function ensureLegend(view) {
  if (view.querySelector(".obs-legend")) return;
  const legend = document.createElement("div");
  legend.className = "obs-legend";
  legend.setAttribute("aria-label", "Map pin colors");
  for (const item of COLOR_LABELS) {
    const swatch = document.createElement("span");
    const dot = document.createElement("i");
    dot.style.background = item.color;
    swatch.append(dot, document.createTextNode(item.label));
    legend.append(swatch);
  }
  const note = document.createElement("span");
  note.className = "obs-legend-note";
  note.textContent = "Larger circles are stronger quakes or more severe events. Scroll or use the buttons to zoom, and drag to pan. Green is both earth hazards and cooperation.";
  legend.append(note);
  const workspace = view.querySelector(".map-workspace");
  if (workspace) workspace.before(legend);
  else view.querySelector("#world-atlas")?.before(legend);
}

function ensureControls(host, viewport, svg) {
  if (host.querySelector(".atlas-controls")) return;
  const bar = document.createElement("div");
  bar.className = "atlas-controls";
  const mk = (label, title, run) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "atlas-zoom";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      run();
    });
    return button;
  };
  bar.append(
    mk("+", "Zoom in", () => zoomAt(viewport, svg, 480, 240, mapView.k * 1.35, true)),
    mk("−", "Zoom out", () => zoomAt(viewport, svg, 480, 240, mapView.k / 1.35, true)),
    mk("⌖", "Reset zoom", () => {
      mapView = { x: 0, y: 0, k: 1 };
      applyTransform(viewport, svg);
      paintLabels(viewport, 960, 480);
      clusterPins(viewport);
    }),
  );
  host.append(bar);
}

function bindPointer(svg, viewport) {
  svg.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const anchor = clientToViewBox(svg, event.clientX, event.clientY);
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(viewport, svg, anchor.x, anchor.y, mapView.k * factor, false);
    },
    { passive: false },
  );
  let drag = null;
  svg.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    if (event.target.closest?.(".atlas-pin, .atlas-cluster")) return;
    if (mapView.k <= 1.01) return;
    const start = clientToViewBox(svg, event.clientX, event.clientY);
    drag = { x: start.x, y: start.y, vx: mapView.x, vy: mapView.y, pointer: event.pointerId };
    svg.classList.add("is-panning");
    svg.setPointerCapture?.(event.pointerId);
  });
  svg.addEventListener("pointermove", (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const point = clientToViewBox(svg, event.clientX, event.clientY);
    mapView.x = drag.vx + (point.x - drag.x);
    mapView.y = drag.vy + (point.y - drag.y);
    applyTransform(viewport, svg);
  });
  const end = (event) => {
    if (!drag || (event && drag.pointer !== event.pointerId)) return;
    drag = null;
    svg.classList.remove("is-panning");
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  svg.addEventListener("dblclick", (event) => {
    event.preventDefault();
    const anchor = clientToViewBox(svg, event.clientX, event.clientY);
    zoomAt(viewport, svg, anchor.x, anchor.y, Math.min(8, mapView.k * 1.6), true);
  });
}

export function enhanceWorldMap(view) {
  if (!view) return;
  ensureLegend(view);
  const host = view.querySelector("#world-atlas");
  const svg = host?.querySelector("svg");
  if (!svg || svg.dataset.atlasReady === "1") return;
  svg.dataset.atlasReady = "1";
  syncLayer(view);
  const viewport = svgEl("g", { class: "atlas-viewport" });
  while (svg.firstChild) viewport.append(svg.firstChild);
  svg.append(viewport);
  for (const circle of viewport.querySelectorAll(".atlas-pin")) {
    circle.setAttribute("r", pinRadius(circle).toFixed(2));
  }
  dropDuplicateQuakePins(viewport);
  applyTransform(viewport, svg);
  paintLabels(viewport, 960, 480);
  clusterPins(viewport);
  bindPointer(svg, viewport);
  ensureControls(host, viewport, svg);
  if (!labelCache.length) {
    loadAtlas()
      .then(() => {
        if (!svg.isConnected) return;
        paintLabels(viewport, 960, 480);
      })
      .catch(() => {});
  }
}
