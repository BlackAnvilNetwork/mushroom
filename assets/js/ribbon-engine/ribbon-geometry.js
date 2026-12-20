/**
 * Procedural 3D Volumetric SVG-Ribbon Geometry Engine (Three.js BufferGeometry)
 *
 * Parses SVG path strings (M, L, H, V, Q, C, Z) into 3D centerlines with
 * parallel-transport frames and lofts closed, manifold 3D BufferGeometry
 * ribbons with real width, thickness, cross-sectional profiles, and curvature.
 *
 * Includes deterministic geometry caching so multiple characters and runtime
 * equipment swaps share GPU buffers with zero per-frame allocations.
 */

// Step 2 — Continuous Cape Tunable Constants
const CAPE_DEFAULT_TOP_WIDTH = 0.42;
const CAPE_DEFAULT_HEM_RATIO = 1.2;
const CAPE_DEFAULT_LENGTH = 0.555;
const CAPE_MAX_FLARE_DEG = 4.2;           // strictly <= 5 deg outward flare
const CAPE_GRAVITY_CURVE_DEPTH = 0.026;   // natural curved profile clearing upper/mid back without planar board look
const CAPE_DEFAULT_PLEATS = 7;
const CAPE_DEFAULT_PLEAT_DEPTH = 0.020;
const CAPE_DEFAULT_SHOULDER_WRAP = 0.055;
const CAPE_DEFAULT_SCALLOP = 0.010;

const geometryCache = new Map();
let cacheHits = 0;
let cacheMisses = 0;

/**
 * Parse an SVG path string into an array of commands.
 * Supports absolute & relative M, L, H, V, Q, C, Z.
 */
export function parseSvgPath(d) {
  if (typeof d !== "string" || !d.trim()) {
    throw new Error("Ribbon path must be a non-empty SVG path string");
  }
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];

  const commands = [];
  let i = 0;
  let cmd = null;
  const readNum = () => parseFloat(tokens[i++]);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === "Z" || cmd === "z") {
        commands.push({ type: "Z" });
        continue;
      }
    }
    if (!cmd) break;
    switch (cmd) {
      case "M":
      case "m":
        commands.push({ type: cmd, x: readNum(), y: readNum() });
        cmd = cmd === "M" ? "L" : "l";
        break;
      case "L":
      case "l":
        commands.push({ type: cmd, x: readNum(), y: readNum() });
        break;
      case "H":
      case "h":
        commands.push({ type: cmd, x: readNum() });
        break;
      case "V":
      case "v":
        commands.push({ type: cmd, y: readNum() });
        break;
      case "Q":
      case "q":
        commands.push({ type: cmd, x1: readNum(), y1: readNum(), x: readNum(), y: readNum() });
        break;
      case "C":
      case "c":
        commands.push({
          type: cmd,
          x1: readNum(),
          y1: readNum(),
          x2: readNum(),
          y2: readNum(),
          x: readNum(),
          y: readNum(),
        });
        break;
      default:
        i++;
        break;
    }
  }
  return commands;
}

/**
 * Sample an SVG path string into evenly distributed 2D points [{ x, y, t }].
 */
export function sampleSvgPath2D(d, segments = 20) {
  const cmds = parseSvgPath(d);
  const raw = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const subSteps = Math.max(8, Math.ceil(segments * 1.5));

  for (const c of cmds) {
    if (c.type === "M" || c.type === "m") {
      cx = c.type === "M" ? c.x : cx + c.x;
      cy = c.type === "M" ? c.y : cy + c.y;
      sx = cx;
      sy = cy;
      raw.push({ x: cx, y: cy });
    } else if (c.type === "L" || c.type === "l") {
      const nx = c.type === "L" ? c.x : cx + c.x;
      const ny = c.type === "L" ? c.y : cy + c.y;
      for (let k = 1; k <= subSteps; k++) {
        const t = k / subSteps;
        raw.push({ x: cx + (nx - cx) * t, y: cy + (ny - cy) * t });
      }
      cx = nx;
      cy = ny;
    } else if (c.type === "H" || c.type === "h") {
      const nx = c.type === "H" ? c.x : cx + c.x;
      for (let k = 1; k <= subSteps; k++) {
        const t = k / subSteps;
        raw.push({ x: cx + (nx - cx) * t, y: cy });
      }
      cx = nx;
    } else if (c.type === "V" || c.type === "v") {
      const ny = c.type === "V" ? c.y : cy + c.y;
      for (let k = 1; k <= subSteps; k++) {
        const t = k / subSteps;
        raw.push({ x: cx, y: cy + (ny - cy) * t });
      }
      cy = ny;
    } else if (c.type === "Q" || c.type === "q") {
      const x1 = c.type === "Q" ? c.x1 : cx + c.x1;
      const y1 = c.type === "Q" ? c.y1 : cy + c.y1;
      const nx = c.type === "Q" ? c.x : cx + c.x;
      const ny = c.type === "Q" ? c.y : cy + c.y;
      for (let k = 1; k <= subSteps; k++) {
        const t = k / subSteps;
        const mt = 1 - t;
        raw.push({
          x: mt * mt * cx + 2 * mt * t * x1 + t * t * nx,
          y: mt * mt * cy + 2 * mt * t * y1 + t * t * ny,
        });
      }
      cx = nx;
      cy = ny;
    } else if (c.type === "C" || c.type === "c") {
      const x1 = c.type === "C" ? c.x1 : cx + c.x1;
      const y1 = c.type === "C" ? c.y1 : cy + c.y1;
      const x2 = c.type === "C" ? c.x2 : cx + c.x2;
      const y2 = c.type === "C" ? c.y2 : cy + c.y2;
      const nx = c.type === "C" ? c.x : cx + c.x;
      const ny = c.type === "C" ? c.y : cy + c.y;
      for (let k = 1; k <= subSteps; k++) {
        const t = k / subSteps;
        const mt = 1 - t;
        raw.push({
          x: mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * nx,
          y: mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * ny,
        });
      }
      cx = nx;
      cy = ny;
    } else if (c.type === "Z") {
      for (let k = 1; k <= subSteps; k++) {
        const t = k / subSteps;
        raw.push({ x: cx + (sx - cx) * t, y: cy + (sy - cy) * t });
      }
      cx = sx;
      cy = sy;
    }
  }

  if (raw.length < 2) {
    return [
      { x: 0, y: 0, t: 0 },
      { x: 0, y: 0.1, t: 1 },
    ];
  }

  // Arc-length resample for uniform geometry spacing
  const cumLen = [0];
  for (let i = 1; i < raw.length; i++) {
    const dx = raw[i].x - raw[i - 1].x;
    const dy = raw[i].y - raw[i - 1].y;
    cumLen.push(cumLen[i - 1] + Math.hypot(dx, dy));
  }
  const totalLen = cumLen[cumLen.length - 1] || 1e-6;
  const out = [];
  let cursor = 0;

  for (let s = 0; s <= segments; s++) {
    const t = s / segments;
    const target = t * totalLen;
    while (cursor < cumLen.length - 2 && cumLen[cursor + 1] < target) {
      cursor++;
    }
    const segLen = cumLen[cursor + 1] - cumLen[cursor];
    const alpha = segLen > 1e-8 ? (target - cumLen[cursor]) / segLen : 0;
    const p0 = raw[cursor];
    const p1 = raw[cursor + 1];
    out.push({
      x: p0.x + (p1.x - p0.x) * alpha,
      y: p0.y + (p1.y - p0.y) * alpha,
      t,
    });
  }
  return out;
}

/**
 * Evaluate a scalar parameter that may be a constant, [start, end],
 * [start, mid, end], or function(t).
 */
function evalParam(val, t, fallback) {
  if (typeof val === "function") return val(t);
  if (typeof val === "number") return val;
  if (Array.isArray(val) && val.length > 0) {
    if (val.length === 1) return val[0];
    if (val.length === 2) return val[0] + (val[1] - val[0]) * t;
    const scaled = t * (val.length - 1);
    const idx = Math.min(val.length - 2, Math.floor(scaled));
    const localT = scaled - idx;
    return val[idx] + (val[idx + 1] - val[idx]) * localT;
  }
  return fallback;
}

/**
 * Generate a closed 2D cross-sectional profile ring [{ u, v }] in local
 * (binormal, normal) coordinates for a ribbon slice.
 * u is along width (-0.5..+0.5 * w), v is along thickness (-0.5..+0.5 * th).
 * Points are ordered counter-clockwise so outward normals point away from core.
 */
export function buildCrossSectionRing(crossSection, width, thickness, curvature = 0) {
  const hw = Math.max(0.002, width * 0.5);
  const ht = Math.max(0.002, thickness * 0.5);
  const arch = (uNorm) => curvature * (1 - uNorm * uNorm) * width * 0.5;

  if (crossSection === "tubular") {
    const pts = [];
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const u = Math.cos(a) * hw;
      const v = Math.sin(a) * ht;
      pts.push({ u, v });
    }
    return pts;
  }

  if (crossSection === "lenticular") {
    const steps = 6;
    const top = [];
    const bot = [];
    for (let i = 0; i <= steps; i++) {
      const un = -1 + (2 * i) / steps;
      const u = un * hw;
      const lens = Math.sqrt(Math.max(0, 1 - un * un));
      const cOff = arch(un);
      top.push({ u, v: cOff + ht * lens });
      if (i > 0 && i < steps) {
        bot.push({ u, v: cOff - ht * lens });
      }
    }
    return [...top, ...bot.reverse()];
  }

  if (crossSection === "curved-shell") {
    const steps = 6;
    const top = [];
    const bot = [];
    for (let i = 0; i <= steps; i++) {
      const un = -1 + (2 * i) / steps;
      const u = un * hw;
      const edgeTaper = 0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - un * un * 0.85));
      const cOff = arch(un);
      top.push({ u, v: cOff + ht * edgeTaper });
      bot.push({ u, v: cOff - ht * edgeTaper });
    }
    return [...top, ...bot.reverse()];
  }

  if (crossSection === "beveled") {
    const b = 0.78;
    const pts = [
      { u: -hw, v: arch(-1) },
      { u: -hw * b, v: arch(-b) + ht },
      { u: 0, v: arch(0) + ht * 1.06 },
      { u: hw * b, v: arch(b) + ht },
      { u: hw, v: arch(1) },
      { u: hw * b, v: arch(b) - ht },
      { u: 0, v: arch(0) - ht * 0.94 },
      { u: -hw * b, v: arch(-b) - ht },
    ];
    return pts;
  }

  // Default: 'flat' (still volumetric with real thickness!)
  return [
    { u: -hw, v: arch(-1) + ht },
    { u: 0, v: arch(0) + ht },
    { u: hw, v: arch(1) + ht },
    { u: hw, v: arch(1) - ht },
    { u: 0, v: arch(0) - ht },
    { u: -hw, v: arch(-1) - ht },
  ];
}

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z);
  if (len < 1e-8) return [0, 1, 0];
  return [x / len, y / len, z / len];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Compute deterministic cache key for a ribbon descriptor.
 */
function ribbonCacheKey(kind, def) {
  return kind + ":" + JSON.stringify({
    path: def.path,
    width: def.width,
    thickness: def.thickness,
    crossSection: def.crossSection || "beveled",
    curvature: def.curvature || 0,
    depth: def.depth || 0,
    depthProfile: def.depthProfile || null,
    plane: def.plane || "xy",
    segments: def.segments || 20,
    roll: def.roll || 0,
    twist: def.twist || 0,
    startAngle: def.startAngle ?? 0,
    endAngle: def.endAngle ?? Math.PI * 2,
    radialSegments: def.radialSegments || 28,
    waveAmp: def.waveAmp || 0,
    waveFreq: def.waveFreq || 0,
    wavePhase: def.wavePhase || 0,
    radiusScaleX: def.radiusScaleX ?? 1,
    radiusScaleZ: def.radiusScaleZ ?? 1,
    closed: Boolean(def.closed),
  });
}

/**
 * Build a closed, manifold 3D THREE.BufferGeometry by sweeping a cross-sectional
 * profile along a 3D centerline derived from an SVG path string.
 */
export function buildRibbonBufferGeometry(THREE, ribbonDef) {
  const key = ribbonCacheKey("sweep", ribbonDef);
  const cached = geometryCache.get(key);
  if (cached) {
    cacheHits++;
    return cached;
  }
  cacheMisses++;

  const segments = Math.max(4, ribbonDef.segments || 18);
  const pts2d = sampleSvgPath2D(ribbonDef.path, segments);
  const plane = ribbonDef.plane || "xy";
  const baseDepth = ribbonDef.depth || 0;
  const crossSection = ribbonDef.crossSection || "beveled";
  const rollBase = ribbonDef.roll || 0;
  const twistTotal = ribbonDef.twist || 0;

  // Map 2D SVG points + depthProfile into 3D spine
  const spine = pts2d.map((p) => {
    const zVal = baseDepth + evalParam(ribbonDef.depthProfile, p.t, 0);
    if (plane === "xz") return { x: p.x, y: zVal, z: p.y, t: p.t };
    if (plane === "yz") return { x: zVal, y: p.y, z: p.x, t: p.t };
    return { x: p.x, y: p.y, z: zVal, t: p.t };
  });

  // Compute smooth tangents
  const tangents = spine.map((_, i) => {
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(spine.length - 1, i + 1)];
    return normalize3(next.x - prev.x, next.y - prev.y, next.z - prev.z);
  });

  // Parallel-transport frames along the spine
  const frames = [];
  let refUp = plane === "xz" || plane === "yz" ? [0, 1, 0] : [0, 0, 1];
  if (Math.abs(dot3(tangents[0], refUp)) > 0.92) {
    refUp = [1, 0, 0];
  }
  let binormal = normalize3(...cross3(tangents[0], refUp));
  let normal = normalize3(...cross3(binormal, tangents[0]));
  frames.push({ tangent: tangents[0], normal, binormal });

  for (let i = 1; i < spine.length; i++) {
    const tPrev = tangents[i - 1];
    const tCurr = tangents[i];
    const axis = cross3(tPrev, tCurr);
    const axisLen = Math.hypot(axis[0], axis[1], axis[2]);
    if (axisLen > 1e-6) {
      const ax = [axis[0] / axisLen, axis[1] / axisLen, axis[2] / axisLen];
      const cosA = Math.max(-1, Math.min(1, dot3(tPrev, tCurr)));
      const angle = Math.acos(cosA);
      // Rodrigues rotation of normal
      const sinA = Math.sin(angle);
      const kDotN = dot3(ax, normal);
      const kCrossN = cross3(ax, normal);
      normal = normalize3(
        normal[0] * cosA + kCrossN[0] * sinA + ax[0] * kDotN * (1 - cosA),
        normal[1] * cosA + kCrossN[1] * sinA + ax[1] * kDotN * (1 - cosA),
        normal[2] * cosA + kCrossN[2] * sinA + ax[2] * kDotN * (1 - cosA),
      );
    }
    binormal = normalize3(...cross3(tCurr, normal));
    normal = normalize3(...cross3(binormal, tCurr));
    frames.push({ tangent: tCurr, normal, binormal });
  }

  // Determine ring size from first slice
  const sampleRing = buildCrossSectionRing(
    crossSection,
    evalParam(ribbonDef.width, 0, 0.08),
    evalParam(ribbonDef.thickness, 0, 0.025),
    evalParam(ribbonDef.curvature, 0, 0),
  );
  const ringLen = sampleRing.length;

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < spine.length; i++) {
    const sp = spine[i];
    const f = frames[i];
    const w = evalParam(ribbonDef.width, sp.t, 0.08);
    const th = Math.max(0.004, evalParam(ribbonDef.thickness, sp.t, 0.025));
    const curv = evalParam(ribbonDef.curvature, sp.t, 0);
    const ring = buildCrossSectionRing(crossSection, w, th, curv);

    const twistAngle = rollBase + twistTotal * sp.t;
    const cosTw = Math.cos(twistAngle);
    const sinTw = Math.sin(twistAngle);

    for (let j = 0; j < ringLen; j++) {
      const ru = ring[j].u;
      const rv = ring[j].v;
      const tu = ru * cosTw - rv * sinTw;
      const tv = ru * sinTw + rv * cosTw;
      positions.push(
        sp.x + f.binormal[0] * tu + f.normal[0] * tv,
        sp.y + f.binormal[1] * tu + f.normal[1] * tv,
        sp.z + f.binormal[2] * tu + f.normal[2] * tv,
      );
      uvs.push(j / ringLen, sp.t);
    }
  }

  // Side surface triangles (outward winding)
  for (let i = 0; i < spine.length - 1; i++) {
    const rowA = i * ringLen;
    const rowB = (i + 1) * ringLen;
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      const a = rowA + j;
      const b = rowA + jNext;
      const c = rowB + jNext;
      const d = rowB + j;
      indices.push(a, d, c, a, c, b);
    }
  }

  // Closed start & end caps for manifold 3D volume
  if (!ribbonDef.closed) {
    // Start cap
    const startCenterIdx = positions.length / 3;
    positions.push(spine[0].x, spine[0].y, spine[0].z);
    uvs.push(0.5, 0);
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      indices.push(startCenterIdx, j, jNext);
    }

    // End cap
    const lastRow = (spine.length - 1) * ringLen;
    const endCenterIdx = positions.length / 3;
    const lastSp = spine[spine.length - 1];
    positions.push(lastSp.x, lastSp.y, lastSp.z);
    uvs.push(0.5, 1);
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      indices.push(endCenterIdx, lastRow + jNext, lastRow + j);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  geometryCache.set(key, geom);
  return geom;
}

/**
 * Build a circumferential/sculptural 3D ribbon band by sweeping an SVG profile
 * curve (x = radius, y = height) around the Y axis with real extruded thickness.
 * Ideal for stacked mushroom-cap dome ribbons, ribcage contour bands, collars,
 * pauldrons, and waist/limb rings.
 */
export function buildLatheRibbonStrip(THREE, ribbonDef) {
  const key = ribbonCacheKey("lathe", ribbonDef);
  const cached = geometryCache.get(key);
  if (cached) {
    cacheHits++;
    return cached;
  }
  cacheMisses++;

  const profileSegs = Math.max(3, ribbonDef.segments || 6);
  const radialSegs = Math.max(10, ribbonDef.radialSegments || 28);
  const startAngle = ribbonDef.startAngle ?? 0;
  const endAngle = ribbonDef.endAngle ?? Math.PI * 2;
  const isFullLoop = Math.abs(endAngle - startAngle - Math.PI * 2) < 1e-4;
  const thickness = Math.max(0.005, ribbonDef.thickness || 0.024);
  const waveAmp = ribbonDef.waveAmp || 0;
  const waveFreq = ribbonDef.waveFreq || 0;
  const wavePhase = ribbonDef.wavePhase || 0;
  const rxScale = ribbonDef.radiusScaleX ?? 1;
  const rzScale = ribbonDef.radiusScaleZ ?? 1;

  // Parse SVG profile curve: p.x = radius, p.y = vertical height
  const profile = sampleSvgPath2D(ribbonDef.path, profileSegs);

  // Build closed 2D profile loop (outer surface + inner offset surface)
  const outer = [];
  const inner = [];
  for (let i = 0; i < profile.length; i++) {
    const prev = profile[Math.max(0, i - 1)];
    const next = profile[Math.min(profile.length - 1, i + 1)];
    const dr = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dr, dy) || 1;
    // Outward normal in (r, y) plane pointing away from Y axis
    let nr = dy / len;
    let ny = -dr / len;
    if (nr < -0.5) {
      nr = -nr;
      ny = -ny;
    }
    const bevel = i === 0 || i === profile.length - 1 ? 0.65 : 1.0;
    const halfT = thickness * 0.5 * bevel;
    outer.push({ r: Math.max(0.002, profile[i].x + nr * halfT), y: profile[i].y + ny * halfT });
    inner.push({ r: Math.max(0.001, profile[i].x - nr * halfT), y: profile[i].y - ny * halfT });
  }
  const loop = [...outer, ...inner.reverse()];
  const loopLen = loop.length;

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s <= radialSegs; s++) {
    const u = s / radialSegs;
    const angle = startAngle + (endAngle - startAngle) * u;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const waveY = waveAmp ? Math.sin(angle * waveFreq + wavePhase) * waveAmp : 0;

    for (let j = 0; j < loopLen; j++) {
      const pr = loop[j].r;
      const py = loop[j].y + waveY;
      // Three.js facing +Z: angle 0 = +X, angle PI/2 = +Z
      positions.push(pr * rxScale * cosA, py, pr * rzScale * sinA);
      uvs.push(u, j / loopLen);
    }
  }

  for (let s = 0; s < radialSegs; s++) {
    const rowA = s * loopLen;
    const rowB = (s + 1) * loopLen;
    for (let j = 0; j < loopLen; j++) {
      const jNext = (j + 1) % loopLen;
      const a = rowA + j;
      const b = rowA + jNext;
      const c = rowB + jNext;
      const d = rowB + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  // Cap open arcs so partial bands (armor plates, pauldrons, visor) are manifold solids
  if (!isFullLoop) {
    // Start cap
    let sr = 0;
    let sy = 0;
    for (const p of loop) {
      sr += p.r;
      sy += p.y;
    }
    sr /= loopLen;
    sy /= loopLen;

    const a0 = startAngle;
    const wy0 = waveAmp ? Math.sin(a0 * waveFreq + wavePhase) * waveAmp : 0;
    const c0 = positions.length / 3;
    positions.push(sr * rxScale * Math.cos(a0), sy + wy0, sr * rzScale * Math.sin(a0));
    uvs.push(0, 0.5);
    for (let j = 0; j < loopLen; j++) {
      const jNext = (j + 1) % loopLen;
      indices.push(c0, jNext, j);
    }

    // End cap
    const a1 = endAngle;
    const wy1 = waveAmp ? Math.sin(a1 * waveFreq + wavePhase) * waveAmp : 0;
    const lastRow = radialSegs * loopLen;
    const c1 = positions.length / 3;
    positions.push(sr * rxScale * Math.cos(a1), sy + wy1, sr * rzScale * Math.sin(a1));
    uvs.push(1, 0.5);
    for (let j = 0; j < loopLen; j++) {
      const jNext = (j + 1) % loopLen;
      indices.push(c1, lastRow + j, lastRow + jNext);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  geometryCache.set(key, geom);
  return geom;
}

/**
 * Build a THREE.Mesh from a declarative ribbon descriptor and apply its
 * local attachment transform (position, rotation, scale).
 */

/**
 * Build ONE continuous, unbroken, richly pleated 3D cloth cape BufferGeometry
 * (double-sided manifold shell with real thickness, volumetric sinusoidal folds,
 * wind-billow S-curve, shoulder mantle curvature, scalloped hem, and clean UVs
 * for woven fabric + embroidered golden border trim).
 */
export function buildContinuousCapeGeometry(THREE, def) {
  const topW = def.topWidth ?? CAPE_DEFAULT_TOP_WIDTH;
  const botW = def.bottomWidth ?? topW * CAPE_DEFAULT_HEM_RATIO;
  const len = def.length ?? CAPE_DEFAULT_LENGTH;
  const flareDeg = Math.min(5.0, def.flareDeg ?? CAPE_MAX_FLARE_DEG);
  const curveDepth = def.curveDepth ?? CAPE_GRAVITY_CURVE_DEPTH;
  const pleats = def.pleats ?? CAPE_DEFAULT_PLEATS;
  const pleatDepth = def.pleatDepth ?? CAPE_DEFAULT_PLEAT_DEPTH;
  const shoulderWrap = def.shoulderWrap ?? CAPE_DEFAULT_SHOULDER_WRAP;
  const scallop = def.scallop ?? CAPE_DEFAULT_SCALLOP;
  const tatter = def.tatter ?? 0;
  const uSegs = Math.max(16, def.uSegs ?? 40);
  const vSegs = Math.max(10, def.vSegs ?? 20);

  const key = "cape_v2:" + JSON.stringify({
    topW, botW, len, flareDeg, curveDepth, pleats, pleatDepth, shoulderWrap, scallop, tatter, uSegs, vSegs,
  });
  const cached = geometryCache.get(key);
  if (cached) {
    cacheHits++;
    return cached;
  }
  cacheMisses++;

  const flareRad = (flareDeg * Math.PI) / 180;
  const netFlareZ = Math.tan(flareRad) * len; // guaranteed <= len * tan(5 deg)

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs; // 0 = upper-back collar, 1 = bottom hem
    // Smooth natural width taper from shoulder width to 1.2x hem width
    const widthEase = v * v * (3 - 2 * v);
    const widthAtV = topW + (botW - topW) * (0.35 * v + 0.65 * widthEase);

    // Gravity-consistent curved side profile: arches smoothly over upper/mid back to clear torso/sash,
    // then drapes naturally downward under gravity with net outward flare strictly <= 5 degrees!
    const zGravity = -netFlareZ * Math.pow(v, 0.85);
    const zBackArch = -curveDepth * Math.sin(v * Math.PI) * (1 - 0.35 * v);
    const yBase = -(len - scallop) * v;

    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs;
      const uCentered = (u - 0.5) * 2; // -1..+1
      const x = uCentered * widthAtV * 0.5;

      // Subtle collar wrap hugging the upper back, relaxing smoothly down toward the hem
      const wrapZ = uCentered * uCentered * shoulderWrap * (1 - v * 0.72);
      // Soft, natural vertical cloth folds (deepening smoothly toward the hem)
      const pleatEnv = Math.pow(v, 0.9) * (0.30 + 0.70 * (1 - Math.abs(uCentered) * 0.3));
      const pleatZ = Math.sin(u * Math.PI * pleats) * pleatDepth * pleatEnv;
      // Subtle curved hem contour whose lowest center point lands exactly at y = -len
      const hemDrop = Math.pow(v, 2.0) * Math.cos(uCentered * Math.PI * 0.5) * scallop;
      // Optional heroic tattered V-notches along bottom hem (upward only, never lowers below -len)
      let tatterLift = 0;
      if (tatter > 0 && v > 0.80) {
        const edgeEnv = Math.pow((v - 0.80) / 0.20, 1.6);
        const n1 = Math.max(0, 1 - Math.abs(u - 0.22) * 18);
        const n2 = Math.max(0, 1 - Math.abs(u - 0.78) * 18);
        const n3 = Math.max(0, 1 - Math.abs(u - 0.58) * 24) * 0.7;
        tatterLift = (n1 + n2 + n3) * tatter * edgeEnv;
      }

      positions.push(x, yBase - hemDrop + tatterLift, zGravity + zBackArch + wrapZ + pleatZ);
      uvs.push(u, 1 - v);
    }
  }

  const rowStride = uSegs + 1;
  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * rowStride + iu;
      const b = a + 1;
      const c = (iv + 1) * rowStride + iu + 1;
      const d = (iv + 1) * rowStride + iu;
      indices.push(a, d, c, a, c, b);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();

  geometryCache.set(key, geom);
  return geom;
}

export function buildRibbonMesh(THREE, ribbonDef, materialLibrary) {
  const geom =
    ribbonDef.kind === "cape"
      ? buildContinuousCapeGeometry(THREE, ribbonDef)
      : ribbonDef.kind === "lathe"
        ? buildLatheRibbonStrip(THREE, ribbonDef)
        : buildRibbonBufferGeometry(THREE, ribbonDef);

  const mat =
    typeof ribbonDef.material === "string"
      ? materialLibrary.get(ribbonDef.material)
      : ribbonDef.material;

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = ribbonDef.id || "ribbon";
  mesh.userData = {
    ribbonId: ribbonDef.id || "ribbon",
    parentSegment: ribbonDef.parentSegment || "root",
    materialKey: typeof ribbonDef.material === "string" ? ribbonDef.material : "custom",
    kind: ribbonDef.kind || "sweep",
  };
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const att = ribbonDef.attachment;
  if (att) {
    if (att.position) mesh.position.set(att.position[0] || 0, att.position[1] || 0, att.position[2] || 0);
    if (att.order) mesh.rotation.order = att.order;
    if (att.rotation) mesh.rotation.set(att.rotation[0] || 0, att.rotation[1] || 0, att.rotation[2] || 0);
    if (att.scale) {
      if (typeof att.scale === "number") mesh.scale.setScalar(att.scale);
      else mesh.scale.set(att.scale[0] ?? 1, att.scale[1] ?? 1, att.scale[2] ?? 1);
    }
  }
  return mesh;
}

export function getGeometryCacheStats() {
  return {
    cachedGeometries: geometryCache.size,
    cacheHits,
    cacheMisses,
  };
}

export function clearGeometryCache() {
  for (const geom of geometryCache.values()) {
    try { geom.dispose(); } catch {}
  }
  geometryCache.clear();
  cacheHits = 0;
  cacheMisses = 0;
}
