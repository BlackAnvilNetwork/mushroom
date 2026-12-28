/** World country outlines + interactive 3D Mushroom World Globe & 2D SVG zoom/pan, scaled pins, clustering, region labels, and legend. */

let atlasViewMode = "globe";
let activeWorldGlobeCtrl = null;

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

/* Antimeridian handling: rings that cross ±180° (Russia/Chukotka, Fiji, Antarctica)
   used to be drawn with a straight segment spanning the whole map, which showed up
   as horizontal bands across the oceans. Unwrap longitudes, clip each ring to the
   [-180, 180] window (shifting copies by 360°), and close polar rings along the edge. */
function unwrapRing(ring) {
  const out = [];
  let prev = null;
  for (const [lon0, lat] of ring) {
    let lon = Number(lon0);
    if (prev != null) {
      while (lon - prev > 180) lon -= 360;
      while (lon - prev < -180) lon += 360;
    }
    out.push([lon, Number(lat)]);
    prev = lon;
  }
  return out;
}

function clipHalfPlane(poly, bound, keepGreater) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const aIn = keepGreater ? a[0] >= bound : a[0] <= bound;
    const bIn = keepGreater ? b[0] >= bound : b[0] <= bound;
    const cross = () => {
      const t = (bound - a[0]) / (b[0] - a[0]);
      return [bound, a[1] + t * (b[1] - a[1])];
    };
    if (aIn) {
      out.push(a);
      if (!bIn) out.push(cross());
    } else if (bIn) {
      out.push(cross());
    }
  }
  return out;
}

export function splitRingAtAntimeridian(ring) {
  let r = unwrapRing(ring || []);
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r = r.slice(0, -1);
  if (r.length < 3) return [];
  const lons = r.map((pt) => pt[0]);
  const min = Math.min(...lons);
  const max = Math.max(...lons);
  if (min >= -180 && max <= 180) return [r];
  const pieces = [];
  for (let k = Math.floor((min + 180) / 360); k <= Math.floor((max + 180) / 360); k += 1) {
    const shifted = r.map(([lon, lat]) => [lon - 360 * k, lat]);
    let clipped = clipHalfPlane(shifted, -180, true);
    if (clipped.length) clipped = clipHalfPlane(clipped, 180, false);
    if (clipped.length >= 3) pieces.push(clipped);
  }
  return pieces;
}

function ringPath(ring, width, height) {
  const pts = ring.map(([lon, lat]) => projectPoint(lat, lon, width, height));
  let d = pts.map(({ x, y }, index) => (index ? "L" : "M") + x.toFixed(1) + "," + y.toFixed(1)).join("");
  // A ring that starts on one map edge and ends on the other crossed the antimeridian
  // through a pole (Antarctica): close it along the bottom edge instead of straight across.
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (
    first && last &&
    Math.abs(Math.abs(first[0]) - 180) < 1e-6 && Math.abs(Math.abs(last[0]) - 180) < 1e-6 &&
    Math.sign(first[0]) !== Math.sign(last[0]) && first[1] < 0 && last[1] < 0
  ) {
    const xLast = projectPoint(0, last[0], width, height).x;
    const xFirst = projectPoint(0, first[0], width, height).x;
    d += "L" + xLast.toFixed(1) + "," + height.toFixed(1) + "L" + xFirst.toFixed(1) + "," + height.toFixed(1);
  }
  return d + "Z";
}

function pathFromRings(rings, width, height) {
  return rings
    .flatMap((ring) => splitRingAtAntimeridian(ring))
    .filter((ring) => ring.length >= 3)
    .map((ring) => ringPath(ring, width, height))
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
  // View padding (SVG units) so pins/clusters centred on the ±180° edges or near the
  // poles render fully instead of being cut in half. padX = 2*padY keeps the 2:1 aspect.
  const PAD_Y = 12;
  const PAD_X = 24;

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

  const modeBtn = document.createElement("button");
  modeBtn.type = "button";
  modeBtn.className = "atlas-ctrl-btn atlas-mode-btn";
  modeBtn.title = "Switch between 3D Mushroom World Globe and 2D Flat Map";

  controls.append(modeBtn, zoomOutBtn, zoomReadout, zoomInBtn, resetBtn);
  host.append(controls);

  // 3D Mushroom World Globe host (default view)
  const globeHost = document.createElement("div");
  globeHost.className = "atlas-globe-host";
  host.append(globeHost);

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

  // Tooltip (hover on desktop, tap-and-hold/selection feedback elsewhere)
  const tooltip = document.createElement("div");
  tooltip.className = "atlas-tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  host.append(tooltip);

  let coarse = false;
  try {
    coarse = window.matchMedia?.("(pointer: coarse)")?.matches || false;
  } catch {
    coarse = false;
  }

  function markerBox(item) {
    const invScale = 1 / Math.pow(mapViewState.zoom, 0.58);
    if (item.type === "cluster") {
      const r = Math.min(16, 8.5 + Math.log2(item.count) * 2.3) * invScale;
      return r * 1.28;
    }
    return pinBaseRadius(item.pin) * invScale;
  }

  function renderLabels(view, items) {
    const { z, vx, vy, vw, vh } = view;
    // Keep on-screen label size roughly constant and readable: size in CSS px -> SVG units.
    const rect = svg.getBoundingClientRect();
    const pxPerUnit = rect.width && vw ? rect.width / (vw + 2 * PAD_X) : 1;
    const unit = 1 / Math.max(pxPerUnit, 0.01);
    const small = rect.width > 0 && rect.width < 560;
    const regionPx = small ? 8.5 : 11;
    const countryPx = small ? 8 : 10;
    const regionFont = regionPx * unit;
    const countryFont = countryPx * unit;

    const obstacles = items.map((item) => ({ x: item.x, y: item.y, r: markerBox(item) + 1.5 * unit }));
    // Zoom controls overlay (top-right of the map) in SVG units
    const cr = controls.getBoundingClientRect();
    if (rect.width && cr.width) {
      obstacles.push({
        box: {
          l: vx - PAD_X + ((cr.left - rect.left) / rect.width) * (vw + 2 * PAD_X) - 3 * unit,
          r: vx - PAD_X + ((cr.right - rect.left) / rect.width) * (vw + 2 * PAD_X) + 3 * unit,
          t: vy - PAD_Y + ((cr.top - rect.top) / rect.height) * (vh + 2 * PAD_Y) - 3 * unit,
          b: vy - PAD_Y + ((cr.bottom - rect.top) / rect.height) * (vh + 2 * PAD_Y) + 3 * unit,
        },
      });
    }
    const placed = [];
    const out = [];
    const candidates = [];
    if (z >= 1.5) for (const c of COUNTRY_LABELS) candidates.push({ ...c, cls: "atlas-country-label", font: countryFont });
    // Region labels only at low zoom; once country labels show they replace them (avoids
    // "NORTH AMERICA" + "USA"/"Canada" stacks and label soup on small screens).
    if (z < 2.2 && !(small && z >= 1.5)) for (const r of REGION_LABELS) candidates.push({ ...r, cls: "atlas-region-label", font: regionFont });

    const hits = (b) => {
      for (const o of obstacles) {
        if (o.box) {
          if (b.l < o.box.r && b.r > o.box.l && b.t < o.box.b && b.b > o.box.t) return true;
        } else {
          const nx = Math.max(b.l, Math.min(o.x, b.r));
          const ny = Math.max(b.t, Math.min(o.y, b.b));
          if ((nx - o.x) ** 2 + (ny - o.y) ** 2 < o.r * o.r) return true;
        }
      }
      for (const q of placed) if (b.l < q.r && b.r > q.l && b.t < q.b && b.b > q.t) return true;
      return false;
    };

    for (const c of candidates) {
      const p = projectPoint(c.lat, c.lon, width, height);
      const text = c.cls === "atlas-region-label" ? c.name.toUpperCase() : c.name;
      const w = text.length * c.font * (c.cls === "atlas-region-label" ? 0.78 : 0.58) + 2 * unit;
      const h = c.font * 1.15;
      // candidate anchors: centered, then above / below the point
      // Search outward from the anchor for a free spot (rings of candidate offsets).
      const step = h * 0.9 + 3 * unit;
      const offsets = [[0, 0]];
      for (let ring = 1; ring <= 4; ring += 1) {
        const d = step * ring;
        const dx = d * 1.3;
        offsets.push([0, -d], [0, d], [-dx, 0], [dx, 0], [-dx * 0.75, -d * 0.75], [dx * 0.75, -d * 0.75], [-dx * 0.75, d * 0.75], [dx * 0.75, d * 0.75]);
      }
      for (const [ox, dy] of offsets) {
        const cy = p.y + dy;
        const cx = p.x + ox;
        const b = { l: cx - w / 2, r: cx + w / 2, t: cy - h * 0.75, b: cy + h * 0.3 };
        if (b.l < vx - PAD_X + 2 * unit || b.r > vx + vw + PAD_X - 2 * unit || b.t < vy - PAD_Y + 2 * unit || b.b > vy + vh + PAD_Y - 2 * unit) continue;
        if (hits(b)) continue;
        placed.push(b);
        out.push(
          '<text class="' + c.cls + '" x="' + cx.toFixed(1) + '" y="' + cy.toFixed(1) + '" font-size="' + c.font.toFixed(2) + '" text-anchor="middle">' + escHtml(c.name) + "</text>",
        );
        break;
      }
    }
    return out.join("");
  }

  let lastRenderedItems = [];
  let selectedClusterKey = null;
  let selectedSinglePinId = null;

  function renderSvg() {
    clampView();
    const z = mapViewState.zoom;
    const vw = width / z;
    const vh = height / z;
    const vx = mapViewState.cx - vw / 2;
    const vy = mapViewState.cy - vh / 2;
    svg.setAttribute(
      "viewBox",
      (vx - PAD_X).toFixed(2) + " " + (vy - PAD_Y).toFixed(2) + " " + (vw + 2 * PAD_X).toFixed(2) + " " + (vh + 2 * PAD_Y).toFixed(2),
    );
    zoomReadout.textContent = z.toFixed(1) + "×";

    const items = clusterPins(pins, z);
    lastRenderedItems = items;
    const invScale = 1 / Math.pow(z, 0.58);
    // Minimum touch/click target (~22px on coarse pointers, ~14px otherwise), in SVG units.
    const rect = svg.getBoundingClientRect();
    const unit = rect.width ? (vw + 2 * PAD_X) / rect.width : 1;
    const minHit = (coarse ? 22 : 14) * unit;

    const labelsSvg = renderLabels({ z, vx, vy, vw, vh }, items);

    const markersSvg = items
      .map((item, idx) => {
        if (item.type === "cluster") {
          const r = Math.min(16, (8.5 + Math.log2(item.count) * 2.3)) * invScale;
          const fontSize = Math.max(6, 9.5 * invScale);
          const tip = item.count + " items" + (item.maxMag != null ? " (max M" + item.maxMag.toFixed(1) + ")" : "") + " — click to inspect items";
          const hit = Math.max(r * 1.28, minHit / 2);
          const cKey = idx + ":" + item.count + ":" + item.x.toFixed(1);
          const isSelectedCluster = selectedClusterKey === cKey;
          const activeRing = isSelectedCluster ? '<circle cx="' + item.x.toFixed(1) + '" cy="' + item.y.toFixed(1) + '" r="' + (r * 1.62).toFixed(2) + '" fill="none" stroke="#f4efe4" stroke-width="' + (2 * invScale).toFixed(2) + '" pointer-events="none"></circle>' : "";
          return '<g class="atlas-cluster' + (isSelectedCluster ? ' is-selected' : '') + '" data-cluster="' + idx + '" data-cluster-key="' + escHtml(cKey) + '" data-cx="' + item.x.toFixed(1) + '" data-cy="' + item.y.toFixed(1) + '" data-tip="' + escHtml(tip) + '" tabindex="0" role="button" aria-label="' + escHtml(tip) + '">' + activeRing +
            '<circle class="atlas-hit" cx="' + item.x.toFixed(1) + '" cy="' + item.y.toFixed(1) + '" r="' + hit.toFixed(2) + '" fill="transparent"></circle>' +
            '<circle cx="' + item.x.toFixed(1) + '" cy="' + item.y.toFixed(1) + '" r="' + (r * 1.28).toFixed(2) + '" fill="' + item.fill + '" fill-opacity="0.24" pointer-events="none"></circle>' +
            '<circle cx="' + item.x.toFixed(1) + '" cy="' + item.y.toFixed(1) + '" r="' + r.toFixed(2) + '" fill="' + item.fill + '" stroke="#08121a" stroke-width="' + (1.2 * invScale).toFixed(2) + '" pointer-events="none"></circle>' +
            '<text class="atlas-cluster-text" x="' + item.x.toFixed(1) + '" y="' + item.y.toFixed(1) + '" font-size="' + fontSize.toFixed(1) + '">' + item.count + "</text>" +
          "</g>";
        }
        const p = item.pin;
        const baseR = pinBaseRadius(p);
        const r = baseR * invScale;
        const strokeAttr = p.selected
          ? 'stroke="#f4efe4" stroke-width="' + (1.8 * invScale).toFixed(2) + '"'
          : 'stroke="#08121a" stroke-width="' + (0.75 * invScale).toFixed(2) + '"';
        const halo =
          p.mag != null && p.mag >= 5.5
            ? '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (r * 1.65).toFixed(2) + '" fill="none" stroke="' + p.fill + '" stroke-opacity="0.45" stroke-width="' + (1 * invScale).toFixed(2) + '" pointer-events="none"></circle>'
            : "";
        const hitR = Math.max(r, minHit / 2);
        const hitCircle =
          hitR > r
            ? '<circle class="atlas-hit" data-pin="' + escHtml(p.id) + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + hitR.toFixed(2) + '" fill="transparent"></circle>'
            : "";
        return halo + hitCircle + '<circle class="atlas-pin" data-pin="' + escHtml(p.id) + '" data-mag="' + (p.mag != null ? p.mag : "") + '" tabindex="0" role="button" aria-label="' + escHtml(p.title) + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + r.toFixed(2) + '" fill="' + p.fill + '" fill-opacity="0.92" ' + strokeAttr + "></circle>";
      })
      .join("");

    svg.innerHTML =
      '<rect x="' + (-PAD_X) + '" y="' + (-PAD_Y) + '" width="' + (width + 2 * PAD_X) + '" height="' + (height + 2 * PAD_Y) + '" fill="#08121a"></rect>' +
      '<g class="atlas-graticule">' + graticule + "</g>" +
      '<g class="atlas-land">' + landMarkup + "</g>" +
      '<g class="atlas-labels">' + labelsSvg + "</g>" +
      '<g class="atlas-markers">' + markersSvg + "</g>";
  }

  function activateCluster(node) {
    // Non-zooming selection: preserve zoom/pan transform and show contained items in the right-hand panel.
    const idx = Number(node.getAttribute("data-cluster"));
    const cKey = node.getAttribute("data-cluster-key") || "";
    const clusterItem = lastRenderedItems[idx];
    selectedClusterKey = cKey;
    selectedSinglePinId = null;
    hideTooltip();
    renderSvg();
    if (clusterItem && clusterItem.type === "cluster") {
      const pinIds = (clusterItem.pins || []).map((p) => p.id);
      host.dispatchEvent(
        new CustomEvent("mushroom:map-select", {
          bubbles: true,
          detail: {
            kind: "cluster",
            id: cKey,
            count: clusterItem.count,
            maxMag: clusterItem.maxMag,
            label: `Selected Cluster · ${clusterItem.count} items`,
            pinIds,
          },
        }),
      );
    }
  }

  function activatePin(node) {
    // Non-zooming pin selection: highlight pin and display it in the right-hand panel.
    const id = node.getAttribute("data-pin");
    const target = pins.find((p) => p.id === id);
    selectedClusterKey = null;
    selectedSinglePinId = id;
    for (const p of pins) p.selected = p.id === id;
    hideTooltip();
    renderSvg();
    if (target) {
      host.dispatchEvent(
        new CustomEvent("mushroom:map-select", {
          bubbles: true,
          detail: {
            kind: "pin",
            id,
            count: 1,
            label: target.title || "Selected item",
            pinIds: [id],
          },
        }),
      );
    }
  }

  // Delegated click handling (survives re-renders; drag gestures are filtered out)
  svg.addEventListener("click", (event) => {
    if (suppressClick) {
      suppressClick = false;
      event.stopPropagation();
      return;
    }
    const cluster = event.target.closest?.(".atlas-cluster");
    if (cluster) {
      event.stopPropagation();
      activateCluster(cluster);
      return;
    }
    const pin = event.target.closest?.(".atlas-pin, .atlas-hit[data-pin]");
    if (pin) {
      event.stopPropagation();
      activatePin(pin);
      return;
    }
    hideTooltip();
  });

  svg.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const cluster = event.target.closest?.(".atlas-cluster");
    const pin = event.target.closest?.(".atlas-pin, .atlas-hit[data-pin]");
    if (cluster) {
      event.preventDefault();
      activateCluster(cluster);
    } else if (pin) {
      event.preventDefault();
      activatePin(pin);
    }
  });

  // Tooltip placement, clamped inside the map host
  function hideTooltip() {
    tooltip.hidden = true;
  }
  function showTooltip(target, clientX, clientY) {
    const cluster = target?.closest?.(".atlas-cluster");
    const pin = target?.closest?.(".atlas-pin, .atlas-hit[data-pin]");
    let text = "";
    if (cluster) text = cluster.getAttribute("data-tip") || "";
    else if (pin) {
      const found = pins.find((p) => p.id === pin.getAttribute("data-pin"));
      text = found?.title || "";
    }
    if (!text) {
      hideTooltip();
      return;
    }
    tooltip.textContent = text;
    tooltip.hidden = false;
    const hr = host.getBoundingClientRect();
    const tw = tooltip.offsetWidth;
    const th = tooltip.offsetHeight;
    let left = clientX - hr.left + 12;
    let top = clientY - hr.top + 14;
    if (left + tw > hr.width - 6) left = clientX - hr.left - tw - 12;
    if (top + th > hr.height - 6) top = clientY - hr.top - th - 12;
    left = Math.max(6, Math.min(left, hr.width - tw - 6));
    top = Math.max(6, Math.min(top, hr.height - th - 6));
    tooltip.style.left = left + "px";
    tooltip.style.top = top + "px";
  }

  svg.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch" || pointerActive) return;
    showTooltip(event.target, event.clientX, event.clientY);
  });
  svg.addEventListener("pointerout", (event) => {
    if (event.pointerType === "touch") return;
    const to = event.relatedTarget;
    if (to && svg.contains(to) && to.closest?.(".atlas-pin, .atlas-hit, .atlas-cluster")) return;
    hideTooltip();
  });
  svg.addEventListener("pointerleave", hideTooltip);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && host.isConnected) hideTooltip();
  });

  let globeZoom = 1;
  zoomInBtn.addEventListener("click", () => {
    if (atlasViewMode === "globe" && activeWorldGlobeCtrl) {
      globeZoom = Math.min(4, Math.round((globeZoom + 0.5) * 10) / 10);
      activeWorldGlobeCtrl.setZoom(globeZoom);
      zoomReadout.textContent = `${globeZoom.toFixed(1)}×`;
      return;
    }
    mapViewState.zoom = Math.min(8, mapViewState.zoom * 1.5);
    renderSvg();
  });
  zoomOutBtn.addEventListener("click", () => {
    if (atlasViewMode === "globe" && activeWorldGlobeCtrl) {
      globeZoom = Math.max(1, Math.round((globeZoom - 0.5) * 10) / 10);
      activeWorldGlobeCtrl.setZoom(globeZoom);
      zoomReadout.textContent = `${globeZoom.toFixed(1)}×`;
      return;
    }
    mapViewState.zoom = Math.max(1, mapViewState.zoom / 1.5);
    renderSvg();
  });
  resetBtn.addEventListener("click", () => {
    if (atlasViewMode === "globe" && activeWorldGlobeCtrl) {
      globeZoom = 1;
      activeWorldGlobeCtrl.resetView();
      zoomReadout.textContent = "1.0×";
      return;
    }
    resetAtlasViewState();
    renderSvg();
  });

  // Wheel zoom centered on the cursor
  svg.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      hideTooltip();
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const z0 = mapViewState.zoom;
      const z1 = Math.max(1, Math.min(8, z0 * (event.deltaY < 0 ? 1.25 : 0.8)));
      if (z1 === z0) return;
      const fx = (event.clientX - rect.left) / rect.width;
      const fy = (event.clientY - rect.top) / rect.height;
      const wx = mapViewState.cx - width / z0 / 2 - PAD_X + fx * (width / z0 + 2 * PAD_X);
      const wy = mapViewState.cy - height / z0 / 2 - PAD_Y + fy * (height / z0 + 2 * PAD_Y);
      mapViewState.zoom = z1;
      mapViewState.cx = wx + PAD_X - fx * (width / z1 + 2 * PAD_X) + width / z1 / 2;
      mapViewState.cy = wy + PAD_Y - fy * (height / z1 + 2 * PAD_Y) + height / z1 / 2;
      renderSvg();
    },
    { passive: false },
  );

  // Drag pan: may start anywhere (including on pins/clusters); a small threshold
  // separates drags from clicks so markers stay clickable.
  let pointerActive = false;
  let dragging = false;
  let suppressClick = false;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let startCx = 0;
  let startCy = 0;

  svg.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    pointerActive = true;
    dragging = false;
    suppressClick = false;
    pointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    startCx = mapViewState.cx;
    startCy = mapViewState.cy;
  });

  svg.addEventListener("pointermove", (event) => {
    if (!pointerActive) {
      if (event.pointerType !== "touch") showTooltip(event.target, event.clientX, event.clientY);
      return;
    }
    const dist = Math.hypot(event.clientX - startX, event.clientY - startY);
    if (!dragging && dist > 5) {
      dragging = true;
      hideTooltip();
      svg.classList.add("is-dragging");
      try {
        svg.setPointerCapture?.(pointerId);
      } catch {
        /* ignore */
      }
    }
    if (!dragging) return;
    event.preventDefault();
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const vw = width / mapViewState.zoom;
    const vh = height / mapViewState.zoom;
    const dx = ((event.clientX - startX) / rect.width) * (vw + 2 * PAD_X);
    const dy = ((event.clientY - startY) / rect.height) * (vh + 2 * PAD_Y);
    mapViewState.cx = startCx - dx;
    mapViewState.cy = startCy - dy;
    renderSvg();
  });

  const endDrag = () => {
    if (dragging) suppressClick = true;
    pointerActive = false;
    dragging = false;
    svg.classList.remove("is-dragging");
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("lostpointercapture", () => {
    if (dragging) endDrag();
  });

  const globePins = pins.map((p) => ({
    ...p,
    lat: 90 - (p.y / height) * 180,
    lon: (p.x / width) * 360 - 180,
  }));

  const syncAtlasMode = () => {
    const isGlobe = atlasViewMode === "globe";
    modeBtn.textContent = isGlobe ? "2D Map" : "3D Globe";
    modeBtn.setAttribute("aria-pressed", isGlobe ? "true" : "false");
    globeHost.hidden = !isGlobe;
    svg.style.display = isGlobe ? "none" : "block";

    if (!isGlobe) {
      if (activeWorldGlobeCtrl) {
        activeWorldGlobeCtrl.dispose();
        activeWorldGlobeCtrl = null;
      }
      renderSvg();
      return;
    }

    zoomReadout.textContent = `${globeZoom.toFixed(1)}×`;
    if (activeWorldGlobeCtrl && globeHost.firstElementChild) {
      activeWorldGlobeCtrl.update({ pins: globePins });
      return;
    }
    if (activeWorldGlobeCtrl) {
      activeWorldGlobeCtrl.dispose();
      activeWorldGlobeCtrl = null;
    }
    import("./three-visuals.js").then(({ mountWorldGlobeScene }) => {
      if (!globeHost.isConnected) return;
      activeWorldGlobeCtrl = mountWorldGlobeScene(globeHost, {
      pins: globePins,
      countries: [],
      onSelectPin: (pin) => {
        if (!pin) return;
        const nearbyIds = globePins
          .filter((gp) => Math.abs(gp.lat - pin.lat) <= 12 && Math.abs(gp.lon - pin.lon) <= 16)
          .map((gp) => gp.id)
          .filter(Boolean);
        const ids = nearbyIds.length ? nearbyIds : [pin.id];
        host.dispatchEvent(new CustomEvent("mushroom:map-select", {
          bubbles: true,
          detail: {
            label: ids.length > 1 ? `Pinned Area · ${ids.length} signals` : (pin.title || "Pinned Hotspot"),
            pinIds: ids,
            isCluster: ids.length > 1,
          },
        }));
      },
      onHoverPin: (pin, cx, cy) => {
        if (!pin) {
          hideTooltip();
          return;
        }
        const rect = host.getBoundingClientRect();
        tooltip.textContent = pin.title || "Pinned Hotspot";
        tooltip.classList.add("is-visible");
        tooltip.style.left = `${Math.min(rect.width - 210, Math.max(10, cx - rect.left + 12))}px`;
        tooltip.style.top = `${Math.max(10, cy - rect.top - 12)}px`;
      },
      });
    }).catch(() => {});

    loadAtlas().then((countries) => {
      if (activeWorldGlobeCtrl && globeHost.isConnected && Array.isArray(countries) && countries.length) {
        activeWorldGlobeCtrl.update({ countries });
      }
    }).catch(() => {});
  };

  modeBtn.addEventListener("click", () => {
    atlasViewMode = atlasViewMode === "globe" ? "2d" : "globe";
    syncAtlasMode();
  });

  syncAtlasMode();
  // Re-place labels once layout settles / on resize (screen-constant font sizing)
  requestAnimationFrame(() => {
    if (svg.isConnected) renderSvg();
  });
  if (typeof ResizeObserver !== "undefined") {
    let lastW = 0;
    const ro = new ResizeObserver(() => {
      const w = Math.round(svg.getBoundingClientRect().width);
      if (!svg.isConnected) {
        ro.disconnect();
        return;
      }
      if (w && w !== lastW) {
        lastW = w;
        renderSvg();
      }
    });
    ro.observe(svg);
  }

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
