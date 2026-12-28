/**
 * Purple Arcane Mage (arcaneSage) — art-direction gear builders.
 *
 * Standalone, pure vanilla Three.js r170 ES module (no build step). Self-contained:
 * ships its own painterly procedural CanvasTexture generators and graceful fallback
 * materials, with optional hooks so a shared `painterly-textures.js` (or the engine's
 * material library) can be injected through the `materials` argument.
 *
 * Coordinate conventions (match ribbon-skeleton.js):
 *   +Y = up, +Z = character forward (faces camera in Front view), +X = character LEFT,
 *   -X = character RIGHT. CHARACTER_HEIGHT = 1.38, feet at y = 0.
 *
 * Socket anchors (local space of each returned group == identity on its socket):
 *   buildMageWizardCap()  -> socket "head"  (head joint + (0, 0.22, 0))
 *   cloak                 -> socket "back"  (torso + (0, 0.18, -0.24))
 *   robes / mantle / cowl -> socket "chest" (torso + (0, 0.14, 0))
 *   belt + pouches        -> socket "waist" (pelvis + (0, 0.04, 0))
 *   sleeves + gauntlets   -> sockets "leftForearm" / "rightForearm"
 *   boots                 -> sockets "leftFoot" / "rightFoot"
 *   staff                 -> socket "gripR" (identity (0,0,0), handle y=0, shaft +Y)
 */

import * as THREE from "../../../vendor/three.module.min.js";

export const MAGE_PALETTE = Object.freeze({
  capPurpleLight: "#744bb5",
  capPurpleDark: "#583494",
  spotCream: "#f2e4c6",
  gillLight: "#e8d5b5",
  gillDark: "#c8ab82",
  leatherDark: "#3b2618",
  leatherBrown: "#5a3a24",
  brass: "#b8863a",
  antiqueGold: "#c9963b",
  goldLight: "#f0cf7a",
  amethyst: "#9b4dff",
  amethystGlow: "#b55cff",
  cloakDeep: "#3b2a6e",
  cloakRoyal: "#4e398c",
  robeCream: "#efe2c6",
  vestPurple: "#5a3f96",
  plum: "#4a2f52",
  bootBrown: "#4a2f1e",
  staffWood: "#3a2619",
  bannerIndigo: "#26205a",
  featherGold: "#e2b04a",
});

export const MAGE_SOCKETS = Object.freeze({
  cap: "head",
  cloak: "back",
  robes: "chest",
  mantle: "chest",
  belt: "waist",
  leftSleeve: "leftForearm",
  rightSleeve: "rightForearm",
  leftBoot: "leftFoot",
  rightBoot: "rightFoot",
  staff: "gripR",
});

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  if (typeof document !== "undefined" && document.createElement) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  return null;
}

function canvasTexture(canvas, { srgb = true, repeat = null } = {}) {
  if (!canvas) return null;
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeat) tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  if (amt >= 0) c.lerp(new THREE.Color("#ffffff"), amt);
  else c.lerp(new THREE.Color("#000000"), -amt);
  return `#${c.getHexString()}`;
}

function markShadows(root) {
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return root;
}

function addMesh(parent, geo, mat, name, pos, rot, scale) {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// ---------------------------------------------------------------------------
// Painterly procedural texture generators (self-contained fallbacks)
// ---------------------------------------------------------------------------
const textureCache = new Map();
function cached(key, fn) {
  if (!textureCache.has(key)) textureCache.set(key, fn());
  return textureCache.get(key);
}

function paintBrushStrokes(ctx, w, h, rnd, colors, count, len, wid, alpha) {
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const a = rnd() * TAU;
    const l = len * (0.5 + rnd());
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.globalAlpha = alpha * (0.5 + rnd() * 0.5);
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    ctx.beginPath();
    ctx.ellipse(0, 0, l, wid * (0.5 + rnd() * 0.8), 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/** Painterly purple mushroom cap with varied organic cream spots. v=0 brim edge, v=1 tip. */
export function createMageCapTextures(size = 1024) {
  return cached(`cap:${size}`, () => {
    const c = makeCanvas(size, size);
    if (!c) return { map: null, bumpMap: null, roughnessMap: null };
    const ctx = c.getContext("2d");
    const rnd = mulberry32(1337);
    const g = ctx.createLinearGradient(0, size, 0, 0);
    g.addColorStop(0, "#7b54b8");
    g.addColorStop(0.45, "#6844a2");
    g.addColorStop(1, "#5a3b8c");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    paintBrushStrokes(ctx, size, size, rnd, ["#8662c2", "#6d49a8", "#7a54b6", "#4f327e", "#8d6ac6"], 900, size * 0.035, size * 0.012, 0.22);

    const spots = [];
    const bands = [
      { v: 0.09, n: 6, r: 0.062 },
      { v: 0.17, n: 7, r: 0.024 },
      { v: 0.27, n: 5, r: 0.056 },
      { v: 0.36, n: 6, r: 0.022 },
      { v: 0.45, n: 5, r: 0.048 },
      { v: 0.54, n: 5, r: 0.020 },
      { v: 0.63, n: 4, r: 0.038 },
      { v: 0.72, n: 3, r: 0.018 },
      { v: 0.81, n: 2, r: 0.026 },
      { v: 0.89, n: 1, r: 0.014 },
    ];
    for (const b of bands) {
      const off = rnd();
      for (let i = 0; i < b.n; i++) {
        const u = (i + off + (rnd() - 0.5) * 0.5) / b.n;
        const v = b.v + (rnd() - 0.5) * 0.07;
        spots.push({ u: u - Math.floor(u), v, r: b.r * (0.7 + rnd() * 0.65), rot: rnd() * TAU, sq: 0.78 + rnd() * 0.3 });
      }
    }
    const bump = makeCanvas(size, size);
    const bctx = bump.getContext("2d");
    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, size, size);
    const rough = makeCanvas(size, size);
    const rctx = rough.getContext("2d");
    rctx.fillStyle = "#bdbdbd";
    rctx.fillRect(0, 0, size, size);

    for (const s of spots) {
      for (const du of [-1, 0, 1]) {
        const cx = (s.u + du) * size;
        const cy = (1 - s.v) * size;
        const rx = s.r * size;
        const ry = rx * s.sq;
        // soft shadow halo under the spot (painterly depth)
        ctx.save();
        ctx.translate(cx + rx * 0.08, cy + ry * 0.12);
        ctx.rotate(s.rot);
        ctx.fillStyle = "rgba(40, 20, 72, 0.28)";
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 1.12, ry * 1.12, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        const sg = ctx.createRadialGradient(cx - rx * 0.25, cy - ry * 0.25, rx * 0.1, cx, cy, rx * 1.08);
        sg.addColorStop(0, "rgba(251, 242, 220, 1)");
        sg.addColorStop(0.62, "rgba(242, 228, 198, 0.98)");
        sg.addColorStop(0.86, "rgba(232, 214, 180, 0.75)");
        sg.addColorStop(1, "rgba(226, 207, 170, 0)");
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(s.rot);
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        bctx.save();
        bctx.translate(cx, cy);
        bctx.rotate(s.rot);
        const bg = bctx.createRadialGradient(0, 0, rx * 0.2, 0, 0, rx * 1.05);
        bg.addColorStop(0, "#d8d8d8");
        bg.addColorStop(1, "#808080");
        bctx.fillStyle = bg;
        bctx.beginPath();
        bctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
        bctx.fill();
        bctx.restore();
      }
    }
    for (let i = 0; i < 26; i++) {
      const cx = rnd() * size, cy = size * (0.25 + rnd() * 0.7), rr = size * (0.005 + rnd() * 0.008);
      const sgr = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
      sgr.addColorStop(0, "rgba(242, 228, 198, 0.9)");
      sgr.addColorStop(1, "rgba(242, 228, 198, 0)");
      ctx.fillStyle = sgr;
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.fill();
    }
    paintBrushStrokes(bctx, size, size, rnd, ["#767676", "#8a8a8a", "#7c7c7c"], 700, size * 0.03, size * 0.008, 0.25);
    return {
      map: canvasTexture(c, { srgb: true }),
      bumpMap: canvasTexture(bump, { srgb: false }),
      roughnessMap: canvasTexture(rough, { srgb: false }),
      spots,
    };
  });
}

/** Warm cream-beige radial gill striping (u around, v radial). */
export function createMageGillTexture(size = 512) {
  return cached(`gill:${size}`, () => {
    const c = makeCanvas(size, size);
    if (!c) return null;
    const ctx = c.getContext("2d");
    const rnd = mulberry32(77);
    const g = ctx.createLinearGradient(0, size, 0, 0);
    g.addColorStop(0, MAGE_PALETTE.gillDark);
    g.addColorStop(1, MAGE_PALETTE.gillLight);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const lines = 72;
    for (let i = 0; i < lines; i++) {
      const x = ((i + 0.5) / lines) * size;
      ctx.fillStyle = i % 2 ? "rgba(120, 90, 58, 0.30)" : "rgba(255, 244, 222, 0.22)";
      ctx.fillRect(x - size * 0.003, 0, size * 0.006, size);
    }
    paintBrushStrokes(ctx, size, size, rnd, ["#dcc6a2", "#f0e0c2", "#c9ac84"], 260, size * 0.04, size * 0.006, 0.2);
    return canvasTexture(c, { srgb: true });
  });
}

/** Royal purple woven cloth with painterly brush variation. */
export function createMageClothTexture(base = MAGE_PALETTE.cloakRoyal, size = 512, seed = 5) {
  return cached(`cloth:${base}:${size}:${seed}`, () => {
    const c = makeCanvas(size, size);
    if (!c) return null;
    const ctx = c.getContext("2d");
    const rnd = mulberry32(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    paintBrushStrokes(ctx, size, size, rnd, [shade(base, 0.10), shade(base, -0.12), shade(base, 0.05), shade(base, -0.06)], 1100, size * 0.05, size * 0.014, 0.22);
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = "#ffffff";
    for (let x = 0; x < size; x += 4) ctx.fillRect(x, 0, 1, size);
    ctx.fillStyle = "#000000";
    for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1);
    ctx.globalAlpha = 1;
    return canvasTexture(c, { srgb: true, repeat: [2, 2] });
  });
}

function drawScroll(ctx, x, y, s, dir = 1) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x + dir * s * 0.9, y - s * 0.6, x + dir * s * 1.3, y + s * 0.5, x + dir * s * 0.6, y + s * 0.55);
  ctx.bezierCurveTo(x + dir * s * 0.25, y + s * 0.58, x + dir * s * 0.3, y + s * 0.2, x + dir * s * 0.55, y + s * 0.22);
  ctx.stroke();
}

/**
 * Cloak albedo: deep royal purple + antique gold filigree embroidery along the lower
 * back panel + wide antique gold hem trim. v=0 hem, v=1 collar. The back center is u=0.5.
 */
export function createMageCloakTexture(w = 1024, h = 1024) {
  return cached(`cloak:${w}x${h}`, () => {
    const c = makeCanvas(w, h);
    if (!c) return null;
    const ctx = c.getContext("2d");
    const rnd = mulberry32(2026);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, MAGE_PALETTE.cloakRoyal);
    g.addColorStop(1, MAGE_PALETTE.cloakDeep);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    paintBrushStrokes(ctx, w, h, rnd, ["#5a44a0", "#44317c", "#563f98", "#342460"], 1600, w * 0.05, w * 0.012, 0.2);

    // Wide antique gold hem trim (bottom ~9% of height) with a thin highlight line
    const hemTop = h * 0.905;
    const gg = ctx.createLinearGradient(0, hemTop, 0, h);
    gg.addColorStop(0, shade(MAGE_PALETTE.antiqueGold, 0.25));
    gg.addColorStop(0.45, MAGE_PALETTE.antiqueGold);
    gg.addColorStop(1, shade(MAGE_PALETTE.antiqueGold, -0.28));
    ctx.fillStyle = gg;
    ctx.fillRect(0, hemTop, w, h - hemTop);
    ctx.fillStyle = "rgba(255, 236, 176, 0.55)";
    ctx.fillRect(0, hemTop + h * 0.012, w, h * 0.006);
    ctx.fillStyle = "rgba(70, 44, 12, 0.45)";
    ctx.fillRect(0, hemTop - h * 0.004, w, h * 0.005);
    // tiny repeating diamond studs in the trim
    ctx.fillStyle = "rgba(90, 56, 14, 0.35)";
    for (let x = 0; x < w; x += w / 48) {
      const cy = (hemTop + h) / 2 + h * 0.004;
      ctx.beginPath();
      ctx.moveTo(x, cy - 5);
      ctx.lineTo(x + 5, cy);
      ctx.lineTo(x, cy + 5);
      ctx.lineTo(x - 5, cy);
      ctx.fill();
    }

    // Gold filigree embroidery on the lower back panel (centered on back, u ~ 0.2..0.8)
    ctx.save();
    ctx.strokeStyle = MAGE_PALETTE.goldLight;
    ctx.fillStyle = MAGE_PALETTE.antiqueGold;
    ctx.lineWidth = w * 0.006;
    ctx.lineCap = "round";
    ctx.shadowColor = "rgba(40, 22, 4, 0.45)";
    ctx.shadowBlur = w * 0.006;
    ctx.shadowOffsetY = w * 0.003;
    const cx = w * 0.5;
    const baseY = hemTop - h * 0.03;
    // central stem + diamond
    ctx.beginPath();
    ctx.moveTo(cx, baseY);
    ctx.lineTo(cx, baseY - h * 0.30);
    ctx.stroke();
    const dy = baseY - h * 0.33;
    ctx.beginPath();
    ctx.moveTo(cx, dy - h * 0.035);
    ctx.lineTo(cx + w * 0.022, dy);
    ctx.lineTo(cx, dy + h * 0.035);
    ctx.lineTo(cx - w * 0.022, dy);
    ctx.closePath();
    ctx.fill();
    for (const dir of [-1, 1]) {
      // sweeping vine
      ctx.beginPath();
      ctx.moveTo(cx, baseY - h * 0.02);
      ctx.bezierCurveTo(cx + dir * w * 0.10, baseY - h * 0.06, cx + dir * w * 0.16, baseY - h * 0.16, cx + dir * w * 0.25, baseY - h * 0.20);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, baseY - h * 0.14);
      ctx.bezierCurveTo(cx + dir * w * 0.06, baseY - h * 0.17, cx + dir * w * 0.10, baseY - h * 0.25, cx + dir * w * 0.17, baseY - h * 0.27);
      ctx.stroke();
      drawScroll(ctx, cx + dir * w * 0.25, baseY - h * 0.20, w * 0.035, dir);
      drawScroll(ctx, cx + dir * w * 0.17, baseY - h * 0.27, w * 0.03, dir);
      drawScroll(ctx, cx + dir * w * 0.07, baseY - h * 0.05, w * 0.03, dir);
      // leaves
      for (const [lx, ly, la] of [[0.12, 0.10, 0.6], [0.20, 0.17, 0.3], [0.08, 0.20, 0.9]]) {
        ctx.save();
        ctx.translate(cx + dir * w * lx, baseY - h * ly);
        ctx.rotate(dir * la);
        ctx.beginPath();
        ctx.ellipse(0, 0, w * 0.016, w * 0.007, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      // small arcane star
      const sx = cx + dir * w * 0.29;
      const sy = baseY - h * 0.30;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        const rr = k % 2 ? w * 0.005 : w * 0.013;
        ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return canvasTexture(c, { srgb: true });
  });
}

const RUNES = [
  [[0.5, 0.05], [0.5, 0.95]], [[0.5, 0.2], [0.85, 0.05]], [[0.5, 0.45], [0.15, 0.3]],
  [[0.2, 0.1], [0.8, 0.9]], [[0.8, 0.1], [0.2, 0.9]], [[0.5, 0.75], [0.85, 0.95]],
  [[0.15, 0.5], [0.85, 0.5]], [[0.5, 0.3], [0.2, 0.05]], [[0.5, 0.6], [0.85, 0.45]],
];

function drawRune(ctx, x, y, w, h, seed) {
  const rnd = mulberry32(seed);
  ctx.beginPath();
  const strokes = 3 + Math.floor(rnd() * 3);
  const used = new Set();
  for (let i = 0; i < strokes; i++) {
    let k = Math.floor(rnd() * RUNES.length);
    if (used.has(k)) k = (k + 1) % RUNES.length;
    used.add(k);
    const s = RUNES[k];
    ctx.moveTo(x + (s[0][0] - 0.5) * w, y + s[0][1] * h);
    ctx.lineTo(x + (s[1][0] - 0.5) * w, y + s[1][1] * h);
  }
  ctx.stroke();
}

/** Deep-indigo pennant banner with gold arcane rune glyphs and gold border trim. v=1 top. */
export function createMageBannerTexture(w = 512, h = 1024) {
  return cached(`banner:${w}x${h}`, () => {
    const c = makeCanvas(w, h);
    if (!c) return null;
    const ctx = c.getContext("2d");
    const rnd = mulberry32(909);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#2e2768");
    g.addColorStop(1, MAGE_PALETTE.bannerIndigo);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    paintBrushStrokes(ctx, w, h, rnd, ["#352c78", "#1f1a4c", "#3a3180"], 700, w * 0.08, w * 0.02, 0.22);
    ctx.strokeStyle = MAGE_PALETTE.antiqueGold;
    ctx.lineWidth = w * 0.035;
    ctx.strokeRect(w * 0.08, h * 0.03, w * 0.84, h * 0.94);
    ctx.strokeStyle = "rgba(240, 207, 122, 0.7)";
    ctx.lineWidth = w * 0.008;
    ctx.strokeRect(w * 0.13, h * 0.055, w * 0.74, h * 0.89);
    ctx.strokeStyle = MAGE_PALETTE.goldLight;
    ctx.lineWidth = w * 0.035;
    ctx.lineCap = "round";
    ctx.shadowColor = "rgba(181, 92, 255, 0.55)";
    ctx.shadowBlur = w * 0.05;
    for (let i = 0; i < 5; i++) {
      drawRune(ctx, w * 0.5, h * (0.12 + i * 0.16), w * 0.34, h * 0.11, 40 + i * 7);
    }
    // small diamond separators
    ctx.shadowBlur = 0;
    ctx.fillStyle = MAGE_PALETTE.antiqueGold;
    for (let i = 0; i < 4; i++) {
      const y = h * (0.255 + i * 0.16);
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y - w * 0.025);
      ctx.lineTo(w * 0.525, y);
      ctx.lineTo(w * 0.5, y + w * 0.025);
      ctx.lineTo(w * 0.475, y);
      ctx.fill();
    }
    return canvasTexture(c, { srgb: true });
  });
}

/** Dark twisted bark for the staff shaft. */
export function createMageBarkTexture(size = 512) {
  return cached(`bark:${size}`, () => {
    const c = makeCanvas(size, size);
    if (!c) return null;
    const ctx = c.getContext("2d");
    const rnd = mulberry32(313);
    ctx.fillStyle = MAGE_PALETTE.staffWood;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 60; i++) {
      const x = rnd() * size;
      ctx.strokeStyle = rnd() > 0.5 ? "rgba(92, 62, 38, 0.55)" : "rgba(18, 10, 6, 0.55)";
      ctx.lineWidth = 1 + rnd() * 4;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      for (let y = 0; y <= size; y += 32) ctx.lineTo(x + Math.sin(y * 0.02 + i) * 10 + (rnd() - 0.5) * 4, y);
      ctx.stroke();
    }
    return { map: canvasTexture(c, { srgb: true }), bump: canvasTexture(c, { srgb: false }) };
  });
}

function createGlowSpriteTexture(size = 128) {
  return cached(`glow:${size}`, () => {
    const c = makeCanvas(size, size);
    if (!c) return null;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(220, 180, 255, 0.95)");
    g.addColorStop(0.3, "rgba(181, 92, 255, 0.55)");
    g.addColorStop(1, "rgba(120, 50, 220, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return canvasTexture(c, { srgb: true });
  });
}

// ---------------------------------------------------------------------------
// Materials (graceful fallbacks + optional hooks)
// ---------------------------------------------------------------------------
/**
 * Resolve the `materials` argument. Accepts:
 *  - undefined / {}
 *  - a plain object of THREE.Material keyed by name
 *  - the engine material library ({ get(key) })
 *  - { library, textures, materials } combinations
 *  - a textures module namespace (painterly-textures.js) exposing create* functions
 */
function isThreeNamespace(x) {
  return Boolean(x && typeof x === "object" && typeof x.Group === "function" && typeof x.Mesh === "function");
}
/** Accept (materials) or the ranger-gear style (THREE, materials). */
function pickMaterialsArg(arg1, arg2) {
  if (isThreeNamespace(arg1)) return arg2 && typeof arg2 === "object" ? arg2 : {};
  return arg1 && typeof arg1 === "object" ? arg1 : {};
}

function resolveMaterials(materials) {
  const src = materials && typeof materials === "object" && !isThreeNamespace(materials) ? materials : {};
  const lookup = (key) => {
    if (!key) return null;
    const bag = src.materials && typeof src.materials === "object" ? src.materials : src;
    if (bag[key] && bag[key].isMaterial) return bag[key];
    if (src[key] && src[key].isMaterial) return src[key];
    const lib = src.library || (typeof src.get === "function" ? src : null);
    if (lib && typeof lib.get === "function") {
      try {
        const m = lib.get(key);
        // The engine library falls back to "stemSkin" for unknown keys; only accept exact hits.
        if (m && m.isMaterial && (m.userData?.materialKey === key || m.name === `ribbon_mat_${key}`)) return m;
      } catch {
        /* ignore */
      }
    }
    return null;
  };
  const textures = src.textures || (src.painterly && typeof src.painterly === "object" ? src.painterly : null) || src;
  return { lookup, textures };
}

function normalizeTexSet(out) {
  if (!out) return null;
  if (out.isTexture) return { map: out };
  if (out.map || out.texture) return { map: out.map || out.texture, bumpMap: out.bumpMap || null, roughnessMap: out.roughnessMap || null };
  const mapKey = Object.keys(out).find((k) => out[k] && out[k].isTexture && !/rough|bump|ao|normal/i.test(k));
  if (!mapKey) return null;
  const bumpKey = Object.keys(out).find((k) => /bump/i.test(k) && out[k] && out[k].isTexture);
  const roughKey = Object.keys(out).find((k) => /rough/i.test(k) && out[k] && out[k].isTexture);
  return { map: out[mapKey], bumpMap: bumpKey ? out[bumpKey] : null, roughnessMap: roughKey ? out[roughKey] : null };
}

function hookTexture(textures, names) {
  if (!textures) return null;
  for (const n of names) {
    try {
      const v = textures[n];
      if (typeof v === "function") {
        const out = normalizeTexSet(v(THREE));
        if (out) return out;
      } else if (v && (v.isTexture || typeof v === "object")) {
        const out = normalizeTexSet(v);
        if (out) return out;
      }
    } catch {
      /* fall back to local generator */
    }
  }
  return null;
}

function std(params) {
  return new THREE.MeshStandardMaterial(params);
}

const MAGE_MATERIAL_SET_CACHE = new WeakMap();
let DEFAULT_MAGE_MATERIAL_SET = null;

function buildMageMaterialSet(materials) {
  const cacheKey = materials && typeof materials === "object" && !isThreeNamespace(materials) ? materials : null;
  if (cacheKey) {
    const cached = MAGE_MATERIAL_SET_CACHE.get(cacheKey);
    if (cached) return cached;
  } else if (DEFAULT_MAGE_MATERIAL_SET) {
    return DEFAULT_MAGE_MATERIAL_SET;
  }
  const { lookup, textures } = resolveMaterials(materials);
  const own = [];
  const pick = (keys, factory) => {
    for (const k of [].concat(keys)) {
      const m = lookup(k);
      if (m) return m;
    }
    const m = factory();
    own.push(m);
    return m;
  };

  const capTex = hookTexture(textures, ["createMageCapTextures", "mageCapTextures", "createPurpleCapTextures", "purpleCap"]) || createMageCapTextures();
  const cap = pick(["mageCap"], () =>
    std({
      color: capTex.map ? 0xffffff : new THREE.Color(MAGE_PALETTE.capPurpleLight),
      map: capTex.map || null,
      bumpMap: capTex.bumpMap || null,
      bumpScale: 0.012,
      roughness: 0.62,
      metalness: 0.0,
    }),
  );
  const gillTex = hookTexture(textures, ["createMageGillTexture", "mageGillTexture", "createGillsTextures"]);
  const gill = pick(["mageGill"], () => {
    const gillMap = (gillTex && gillTex.map) || createMageGillTexture();
    return std({
      color: gillMap ? 0xffffff : new THREE.Color(MAGE_PALETTE.gillLight),
      map: gillMap,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
  });
  const leather = pick(["mageLeather", "leatherDark"], () => std({ color: new THREE.Color(MAGE_PALETTE.leatherDark), roughness: 0.58 }));
  const leatherBrown = pick(["mageLeatherBrown", "leatherBrown"], () => std({ color: new THREE.Color(MAGE_PALETTE.leatherBrown), roughness: 0.6 }));
  const gold = pick(["mageGold", "filigreeGold"], () => std({ color: new THREE.Color(MAGE_PALETTE.antiqueGold), metalness: 0.88, roughness: 0.3 }));
  const brass = pick(["mageBrass", "brassWarm"], () => std({ color: new THREE.Color(MAGE_PALETTE.brass), metalness: 0.85, roughness: 0.34 }));
  const amethyst = pick(["mageAmethyst"], () =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(MAGE_PALETTE.amethyst),
      emissive: new THREE.Color("#6a2ad0"),
      emissiveIntensity: 0.45,
      roughness: 0.12,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      flatShading: true,
    }),
  );
  const cloakTex = hookTexture(textures, ["createMageCloakTexture", "mageCloakTexture"]);
  const cloak = pick(["mageCloak"], () => {
    const cloakMap = (cloakTex && cloakTex.map) || createMageCloakTexture();
    return new THREE.MeshPhysicalMaterial({
      color: cloakMap ? 0xffffff : new THREE.Color(MAGE_PALETTE.cloakRoyal),
      map: cloakMap,
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.45,
      sheenColor: new THREE.Color("#8d74d6"),
      sheenRoughness: 0.7,
      side: THREE.DoubleSide,
    });
  });
  const mantle = pick(["mageMantle"], () =>
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: createMageClothTexture(MAGE_PALETTE.cloakDeep, 512, 11),
      roughness: 0.84,
      sheen: 0.4,
      sheenColor: new THREE.Color("#8068cc"),
      side: THREE.DoubleSide,
    }),
  );
  const vest = pick(["mageVest"], () => std({ color: 0xffffff, map: createMageClothTexture(MAGE_PALETTE.vestPurple, 512, 23), roughness: 0.8 }));
  const cream = pick(["mageCream"], () => std({ color: 0xffffff, map: createMageClothTexture(MAGE_PALETTE.robeCream, 512, 31), roughness: 0.86 }));
  const plum = pick(["magePlum"], () => std({ color: new THREE.Color(MAGE_PALETTE.plum), roughness: 0.55 }));
  const boot = pick(["mageBoot"], () => std({ color: new THREE.Color(MAGE_PALETTE.bootBrown), roughness: 0.55 }));
  const bark = createMageBarkTexture();
  const wood = pick(["mageStaffWood"], () =>
    std({ color: bark && bark.map ? 0xffffff : new THREE.Color(MAGE_PALETTE.staffWood), map: bark ? bark.map : null, bumpMap: bark ? bark.bump : null, bumpScale: 0.006, roughness: 0.78 }),
  );
  const orb = pick(["mageOrb"], () =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#a55cff"),
      emissive: new THREE.Color(MAGE_PALETTE.amethystGlow),
      emissiveIntensity: 1.25,
      roughness: 0.1,
      metalness: 0.0,
      clearcoat: 1.0,
      flatShading: true,
      transparent: true,
      opacity: 0.92,
    }),
  );
  const core = pick(["mageOrbCore"], () => new THREE.MeshBasicMaterial({ color: new THREE.Color("#f0dcff") }));
  const bannerTex = hookTexture(textures, ["createMageBannerTexture", "mageBannerTexture"]);
  const banner = pick(["mageBanner"], () =>
    std({ color: 0xffffff, map: (bannerTex && bannerTex.map) || createMageBannerTexture(), roughness: 0.8, side: THREE.DoubleSide }),
  );
  const feather = pick(["mageFeather"], () => std({ color: new THREE.Color(MAGE_PALETTE.featherGold), roughness: 0.6, side: THREE.DoubleSide }));
  const result = { cap, gill, leather, leatherBrown, gold, brass, amethyst, cloak, mantle, vest, cream, plum, boot, wood, orb, core, banner, feather, own };
  if (cacheKey) MAGE_MATERIAL_SET_CACHE.set(cacheKey, result);
  else DEFAULT_MAGE_MATERIAL_SET = result;
  return result;
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/**
 * Revolve a closed radial profile [[r, y], ...] around Y.
 * Angle theta: 0 = +Z (front), increasing toward +X (character left).
 * deform(r, y, theta, u, v) -> [r', y', radialOffset?] optional.
 */
function revolveProfile(profile, { radialSegments = 72, deform = null, scaleX = 1, scaleZ = 1, vRange = null } = {}) {
  const n = profile.length;
  // cumulative profile length for v
  const cum = [0];
  for (let i = 1; i < n; i++) {
    cum.push(cum[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  }
  const total = cum[n - 1] || 1;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i < n; i++) {
    const [r0, y0] = profile[i];
    const v = vRange ? lerp(vRange[0], vRange[1], cum[i] / total) : cum[i] / total;
    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const th = u * TAU;
      let r = r0;
      let y = y0;
      let dx = 0;
      let dz = 0;
      if (deform) {
        const d = deform(r0, y0, th, u, v, i / (n - 1));
        if (d) {
          r = d.r ?? r;
          y = d.y ?? y;
          dx = d.dx ?? 0;
          dz = d.dz ?? 0;
        }
      }
      positions.push(Math.sin(th) * r * scaleX + dx, y, Math.cos(th) * r * scaleZ + dz);
      uvs.push(u, v);
    }
  }
  const stride = radialSegments + 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function catmullProfile(ctrl, samplesPerSeg = 6) {
  const pts = ctrl.map(([r, y]) => new THREE.Vector2(r, y));
  const curve = new THREE.SplineCurve(pts);
  return curve.getPoints((ctrl.length - 1) * samplesPerSeg).map((p) => [Math.max(0, p.x), p.y]);
}

function tubeBetween(points, radius, { tubularSegments = 32, radialSegments = 10, radiusFn = null, twist = 0, closed = false } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, "centripetal");
  const frames = curve.computeFrenetFrames(tubularSegments, closed);
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const rr = radiusFn ? radiusFn(t) : radius;
    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const a = v * TAU + twist * t;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const nx = cs * N.x + sn * B.x;
      const ny = cs * N.y + sn * B.y;
      const nz = cs * N.z + sn * B.z;
      positions.push(p.x + rr * nx, p.y + rr * ny, p.z + rr * nz);
      uvs.push(v, t * 4);
    }
  }
  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + j + 1;
      const d = i * stride + j + 1;
      indices.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return { geo, curve };
}

/** Draped open cloth shell: theta measured from back (-Z); theta=0 back center. */
function drapedShell({ thetaStart, thetaEnd, rows, cols, point, uv }) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let iv = 0; iv <= rows; iv++) {
    const v = iv / rows;
    for (let iu = 0; iu <= cols; iu++) {
      const u = iu / cols;
      const th = lerp(thetaStart, thetaEnd, u);
      const p = point(th, v, u);
      positions.push(p[0], p[1], p[2]);
      const t = uv ? uv(u, v) : [u, 1 - v];
      uvs.push(t[0], t[1]);
    }
  }
  const stride = cols + 1;
  for (let iv = 0; iv < rows; iv++) {
    for (let iu = 0; iu < cols; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Wizard-hat mushroom cap
// ---------------------------------------------------------------------------

// Outer profile: arched umbrella brim (edge rolled down) -> plush wide mushroom-dome crown
// -> softly tapering crown that bends into a drooping pointed wizard tip.
const HAT_OUTER_CTRL = [
  [0.20, 0.03],
  [0.34, 0.0],
  [0.47, -0.045],
  [0.575, -0.085],
  [0.64, -0.075],
  [0.665, -0.02],
  [0.64, 0.04],
  [0.56, 0.085],
  [0.46, 0.115],
  [0.40, 0.15],
  [0.385, 0.22],
  [0.365, 0.31],
  [0.335, 0.40],
  [0.29, 0.485],
  [0.235, 0.56],
  [0.175, 0.625],
  [0.115, 0.68],
  [0.06, 0.72],
  [0.02, 0.745],
  [0.0, 0.755],
];
const HAT_TIP_Y = 0.755;

// Warm cream-beige underside dome: concave arch, highest in the middle, curving down to the brim edge.
const HAT_UNDER_CTRL = [
  [0.0, 0.10],
  [0.10, 0.092],
  [0.20, 0.022],
  [0.34, -0.008],
  [0.47, -0.053],
  [0.575, -0.094],
  [0.64, -0.086],
  [0.668, -0.05],
  [0.67, -0.024],
];

function underY(r) {
  const c = HAT_UNDER_CTRL;
  if (r <= c[0][0]) return c[0][1];
  for (let i = 0; i < c.length - 1; i++) {
    if (r >= c[i][0] && r <= c[i + 1][0]) {
      const t = (r - c[i][0]) / (c[i + 1][0] - c[i][0] || 1);
      const ts = t * t * (3 - 2 * t);
      return lerp(c[i][1], c[i + 1][1], ts);
    }
  }
  return c[c.length - 1][1];
}

function brimWaveY(r, th) {
  const w = smooth(0.40, 0.54, r);
  return 0.02 * w * Math.sin(5 * th + 1.9) + 0.009 * w * Math.sin(3 * th);
}
function brimWaveR(r, th) {
  const w = smooth(0.40, 0.54, r);
  return 1 + 0.03 * w * Math.sin(6 * th + 0.7);
}

function hatCurl(x, y, z) {
  // organic bend of the plush dome toward back (-Z) and slightly right (-X), drooping tip
  const yn = y / HAT_TIP_Y;
  const t = smooth(0.2, 1.0, yn);
  const tipT = smooth(0.6, 1.0, yn);
  const ang = 0.34 * t * t + 0.95 * tipT * tipT;
  const pivotY = 0.15;
  const ly = y - pivotY;
  const dirX = -0.36;
  const dirZ = -0.93;
  const lean = x * dirX + z * dirZ;
  const px = x - lean * dirX;
  const pz = z - lean * dirZ;
  const nl = lean * Math.cos(ang) + ly * Math.sin(ang);
  const ny = -lean * Math.sin(ang) + ly * Math.cos(ang);
  return [px + nl * dirX, ny + pivotY, pz + nl * dirZ];
}

function applyCurlToGeometry(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = hatCurl(pos.getX(i), pos.getY(i), pos.getZ(i));
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function curlPoint(p) {
  const [x, y, z] = hatCurl(p[0], p[1], p[2]);
  return [x, y, z];
}

/** Map a point on the hat outer surface given angle theta and crown height param. */
function hatSurfaceAt(theta, y, rOffset = 0) {
  const prof = HAT_OUTER_CTRL;
  let r = prof[prof.length - 1][0];
  for (let i = 0; i < prof.length - 1; i++) {
    const a = prof[i];
    const b = prof[i + 1];
    if (i < 6) continue; // skip brim underside portion
    if (y >= Math.min(a[1], b[1]) && y <= Math.max(a[1], b[1]) && a[1] !== b[1]) {
      r = lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1]));
      break;
    }
  }
  r += rOffset;
  return curlPoint([Math.sin(theta) * r, y, Math.cos(theta) * r]);
}

function buildFacetedGem(radius, mat, name) {
  const g = new THREE.Group();
  g.name = name;
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(radius, 1), mat);
  gem.name = `${name}_crystal`;
  gem.scale.set(1, 1, 0.62);
  gem.rotation.z = Math.PI / 8;
  gem.castShadow = true;
  g.add(gem);
  return g;
}

function buildFeather(mat, gold) {
  const f = new THREE.Group();
  f.name = "mage_hat_feather";
  // rachis curve rising up and slightly back
  const rachisPts = [];
  const N = 14;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    rachisPts.push(new THREE.Vector3(-0.03 * t * t, 0.30 * t, -0.05 * t * t - 0.03 * Math.pow(t, 4)));
  }
  const rachis = new THREE.CatmullRomCurve3(rachisPts);
  addMesh(f, new THREE.TubeGeometry(rachis, 18, 0.0055, 6, false), gold, "mage_feather_rachis");
  // vane: ribbon along rachis, width profile feather-shaped, slight curve
  const rows = 22;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const p = rachis.getPoint(t);
    const w = 0.052 * Math.sin(Math.PI * Math.pow(t, 0.75)) * (0.55 + 0.45 * t) + 0.004;
    const barb = 0.012 * Math.sin(t * Math.PI * 9);
    for (let s = 0; s <= 4; s++) {
      const k = s / 4 - 0.5; // -0.5..0.5 across vane
      const side = k * 2 * w;
      positions.push(p.x + side * 0.92, p.y + Math.abs(k) * -0.012 + barb * Math.abs(k), p.z + side * 0.38 - Math.abs(k) * 0.012);
      uvs.push(s / 4, t);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let s = 0; s < 4; s++) {
      const a = i * 5 + s;
      indices.push(a, a + 5, a + 1, a + 1, a + 5, a + 6);
    }
  }
  const vg = new THREE.BufferGeometry();
  vg.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  vg.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  vg.setIndex(indices);
  vg.computeVertexNormals();
  addMesh(f, vg, mat, "mage_feather_vane");
  return f;
}

/**
 * Curled purple spotted wizard-hat mushroom cap. Mount on socket "head" at identity.
 */
export function buildMageWizardCap(arg1 = {}, arg2 = undefined) {
  const materials = pickMaterialsArg(arg1, arg2);
  const M = buildMageMaterialSet(materials);
  const cap = new THREE.Group();
  cap.name = "mage_wizard_cap";
  cap.userData = { archetype: "arcaneSage", socket: "head", role: "mageWizardCap" };
  // Inner sculpt group: lifted on the head and tilted back so the face is open.
  // The wired head part already adds +0.085 y and -0.08 rad; together this yields ~ -0.21 rad (12 deg back).
  const sculpt = new THREE.Group();
  sculpt.name = "mage_wizard_cap_sculpt";
  cap.add(sculpt);

  const wave = (r, y, th) => ({ r: r * brimWaveR(r, th), y: y + brimWaveY(r, th) });

  // Outer shell: arched umbrella brim + plush mushroom dome crown
  const outer = catmullProfile(HAT_OUTER_CTRL, 5);
  const shellGeo = revolveProfile(outer, { radialSegments: 96, deform: wave });
  applyCurlToGeometry(shellGeo);
  addMesh(sculpt, shellGeo, M.cap, "mage_cap_shell");

  // Warm cream-beige arched underside dome backing the gills (no purple showing through)
  const underProfile = catmullProfile(HAT_UNDER_CTRL, 5);
  const underGeo = revolveProfile(underProfile, { radialSegments: 96, deform: wave });
  applyCurlToGeometry(underGeo);
  addMesh(sculpt, underGeo, M.gill, "mage_cap_underside");

  // 3D sculpted cream-beige radial gill blades following the arched underside dome
  const gillCount = 64;
  const rnd = mulberry32(4242);
  for (let i = 0; i < gillCount; i++) {
    const th = (i / gillCount) * TAU;
    const long = i % 2 === 0;
    const rIn = long ? 0.15 : 0.30 + rnd() * 0.03;
    const rOut = 0.635 * brimWaveR(0.635, th);
    const segs = 14;
    const positions = [];
    const uvs = [];
    const indices = [];
    const depth = long ? 0.04 : 0.03;
    const halfW = long ? 0.0105 : 0.0085;
    const tx = Math.cos(th), tz = -Math.sin(th);
    for (let sIdx = 0; sIdx <= segs; sIdx++) {
      const t = sIdx / segs;
      const rr = lerp(rIn, rOut, t);
      const top = underY(rr) + brimWaveY(rr, th) + 0.006; // rooted into the underside dome
      const arch = Math.sin(Math.PI * clamp(t * 0.92 + 0.06, 0, 1));
      const h = depth * arch + 0.003;
      const cx = Math.sin(th) * rr;
      const cz = Math.cos(th) * rr;
      const hw = halfW * (0.6 + 0.4 * arch + 0.2 * t);
      positions.push(cx + tx * hw, top, cz + tz * hw, cx + tx * hw, top - h, cz + tz * hw);
      positions.push(cx - tx * hw, top - h, cz - tz * hw, cx - tx * hw, top, cz - tz * hw);
      uvs.push(t, 1, t, 0, t, 0, t, 1);
    }
    for (let sIdx = 0; sIdx < segs; sIdx++) {
      const a = sIdx * 4;
      const b = a + 4;
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        indices.push(a + k, b + k, a + k2, a + k2, b + k, b + k2);
      }
    }
    const e0 = 0, e1 = segs * 4;
    indices.push(e0, e0 + 1, e0 + 2, e0, e0 + 2, e0 + 3);
    indices.push(e1, e1 + 2, e1 + 1, e1, e1 + 3, e1 + 2);
    const gg = new THREE.BufferGeometry();
    gg.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    gg.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    gg.setIndex(indices);
    gg.computeVertexNormals();
    applyCurlToGeometry(gg);
    addMesh(sculpt, gg, M.gill, `mage_cap_gill_${i}`);
  }

  // Thicker dark brown leather hatband wrapping the base of the crown
  const bandProfile = [
    [0.372, 0.105],
    [0.398, 0.118],
    [0.404, 0.17],
    [0.398, 0.225],
    [0.372, 0.238],
    [0.356, 0.225],
  ];
  const bandGeo = revolveProfile(catmullProfile(bandProfile, 3), { radialSegments: 72 });
  applyCurlToGeometry(bandGeo);
  addMesh(sculpt, bandGeo, M.leather, "mage_hatband");
  for (const yy of [0.128, 0.216]) {
    const tg = new THREE.TorusGeometry(0.405, 0.004, 6, 72);
    tg.rotateX(Math.PI / 2);
    applyCurlToGeometry(tg);
    const m = addMesh(sculpt, tg, M.leatherBrown, `mage_hatband_stitch_${yy}`);
    m.position.y = yy;
  }

  // Square brass buckle centered on the front of the band
  const buckleTheta = 0.0;
  const buckle = new THREE.Group();
  buckle.name = "mage_hatband_buckle";
  const frameShape = new THREE.Shape();
  const fw = 0.034, fh = 0.03, fr = 0.006;
  frameShape.moveTo(-fw + fr, -fh);
  frameShape.lineTo(fw - fr, -fh);
  frameShape.quadraticCurveTo(fw, -fh, fw, -fh + fr);
  frameShape.lineTo(fw, fh - fr);
  frameShape.quadraticCurveTo(fw, fh, fw - fr, fh);
  frameShape.lineTo(-fw + fr, fh);
  frameShape.quadraticCurveTo(-fw, fh, -fw, fh - fr);
  frameShape.lineTo(-fw, -fh + fr);
  frameShape.quadraticCurveTo(-fw, -fh, -fw + fr, -fh);
  const hole = new THREE.Path();
  const iw = fw - 0.011, ih = fh - 0.011;
  hole.moveTo(-iw, -ih);
  hole.lineTo(-iw, ih);
  hole.lineTo(iw, ih);
  hole.lineTo(iw, -ih);
  hole.closePath();
  frameShape.holes.push(hole);
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(frameShape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2 }), M.brass);
  frame.position.z = -0.005;
  buckle.add(frame);
  const prong = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.05, 0.006), M.brass);
  prong.position.z = 0.004;
  buckle.add(prong);
  const strapEnd = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.006), M.leatherBrown);
  strapEnd.position.set(0.0, 0, -0.004);
  buckle.add(strapEnd);
  {
    const bp = hatSurfaceAt(buckleTheta, 0.172, 0.026);
    buckle.position.set(bp[0], bp[1], bp[2]);
    buckle.rotation.y = buckleTheta;
  }
  markShadows(buckle);
  sculpt.add(buckle);

  // Larger ornate gold-framed faceted amethyst emblem on the front-right of the band
  const emblemTheta = -0.62;
  const emblem = new THREE.Group();
  emblem.name = "mage_hat_amethyst_emblem";
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.017, 12, 44), M.gold);
  bezel.name = "mage_emblem_bezel";
  emblem.add(bezel);
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.005, 8, 44), M.gold);
  outerRing.position.z = -0.004;
  emblem.add(outerRing);
  const backing = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.012, 32), M.gold);
  backing.rotation.x = Math.PI / 2;
  backing.position.z = -0.004;
  emblem.add(backing);
  const gem = buildFacetedGem(0.07, M.amethyst, "mage_emblem_gem");
  gem.position.z = 0.012;
  emblem.add(gem);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    const pr = new THREE.Mesh(new THREE.SphereGeometry(k % 2 ? 0.006 : 0.009, 10, 8), M.gold);
    pr.position.set(Math.cos(a) * 0.092, Math.sin(a) * 0.092, 0.004);
    emblem.add(pr);
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4;
    const pr = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), M.gold);
    pr.position.set(Math.cos(a) * 0.068, Math.sin(a) * 0.068, 0.024);
    emblem.add(pr);
  }
  {
    const ep = hatSurfaceAt(emblemTheta, 0.175, 0.035);
    emblem.position.set(ep[0], ep[1], ep[2]);
    emblem.rotation.y = emblemTheta;
    emblem.rotation.x = -0.1;
  }
  markShadows(emblem);
  sculpt.add(emblem);

  // Fuller layered golden feather curving up and right beside the emblem
  const featherTheta = -1.18;
  const fp = hatSurfaceAt(featherTheta, 0.2, -0.005);
  for (let layer = 0; layer < 2; layer++) {
    const feather = buildFeather(M.feather, M.gold);
    feather.name = `mage_hat_feather_${layer}`;
    feather.position.set(fp[0] - layer * 0.012, fp[1] - 0.02 - layer * 0.015, fp[2] - layer * 0.02);
    feather.rotation.y = featherTheta + 0.5;
    feather.rotation.z = 0.42 + layer * 0.16; // curve up and to the right (-X)
    feather.rotation.x = -0.12;
    feather.scale.setScalar(layer ? 0.95 : 1.32);
    sculpt.add(feather);
  }

  sculpt.position.y = 0.035;
  sculpt.rotation.x = -0.13;
  return markShadows(cap);
}

// ---------------------------------------------------------------------------
// Cloak, mantle & cowl  (cloak -> "back", mantle/cowl -> "chest")
// ---------------------------------------------------------------------------

/**
 * Flowing floor-skimming royal purple cloak. Local space = socket "back".
 * back socket world: (0, 0.50, -0.24). Hem ends ~0.045 above ground.
 */
export function buildMageCloak(arg1 = {}, arg2 = undefined, M = null) {
  const materials = pickMaterialsArg(arg1, arg2);
  if (M && !M.cap) M = null;
  M = M || buildMageMaterialSet(materials);
  const g = new THREE.Group();
  g.name = "mage_cloak";
  g.userData = { socket: "back", archetype: "arcaneSage" };
  // Smooth organic drape: begins tucked under the neck cowl / shoulder capelet (narrow, high),
  // falls down the back and flares gracefully at the sides and hem. No flat rear shelf.
  const thetaMax = 2.32; // opens toward the front
  const topY = 0.235;
  const hemY = -0.465;
  const radiusAt = (th, v) => {
    const rt = 0.175;
    const rb = 0.43;
    const ease = Math.pow(v, 0.82);
    let r = lerp(rt, rb, ease);
    const folds = Math.sin(th * 6.0 + 0.4) * 0.02 * Math.pow(v, 1.1) + Math.sin(th * 11.0 + 1.3) * 0.007 * v;
    r += folds;
    // sides flare open
    const side = Math.abs(Math.sin(th));
    r += side * 0.035 * Math.pow(v, 1.3);
    const edge = smooth(1.85, thetaMax, Math.abs(th));
    r += edge * 0.03 * v;
    return r;
  };
  const cloakPoint = (th, v, extra = 0) => {
    const y = lerp(topY, hemY, v) - 0.014 * Math.pow(v, 2.2) * Math.cos(th * 2.0) + 0.012 * Math.sin(th * 5.0) * Math.pow(v, 2.5);
    const r = radiusAt(th, v) + extra;
    const back = 0.5 - 0.5 * Math.cos(th + Math.PI) ; // 1 at back? compute below
    const isBack = Math.max(0, Math.cos(th));
    const sx = Math.sin(th) * r * 1.03;
    // gentle backward flow, strongest mid-length, never a horizontal ledge
    const sz = -Math.cos(th) * r * 0.95 - 0.01 - isBack * 0.035 * Math.sin(Math.PI * Math.min(1, v * 1.05));
    return [sx, y, sz];
  };
  const geo = drapedShell({
    thetaStart: -thetaMax,
    thetaEnd: thetaMax,
    rows: 30,
    cols: 80,
    point: (th, v) => cloakPoint(th, v),
    uv: (u, v) => [u, 1 - v],
  });
  addMesh(g, geo, M.cloak, "mage_cloak_cloth");
  // cloak inner lining: slightly inset copy so the open sides read as thick cloth, not a hollow box
  const lining = drapedShell({
    thetaStart: -thetaMax,
    thetaEnd: thetaMax,
    rows: 12,
    cols: 60,
    point: (th, v) => cloakPoint(th, v, -0.012),
    uv: (u, v) => [u, 1 - v],
  });
  addMesh(g, lining, M.mantle, "mage_cloak_lining");

  // Wide antique-gold hem trim (#c9963b)
  const trimGeo = drapedShell({
    thetaStart: -thetaMax,
    thetaEnd: thetaMax,
    rows: 2,
    cols: 80,
    point: (th, v) => {
      const p = cloakPoint(th, lerp(0.9, 1.0, v), 0.005);
      const hem = cloakPoint(th, 1.0, 0.005);
      p[1] = lerp(hem[1] + 0.058, hem[1] - 0.004, v);
      return p;
    },
  });
  addMesh(g, trimGeo, M.gold, "mage_cloak_hem_trim");
  // thin gold line above the wide hem
  const lineGeo = drapedShell({
    thetaStart: -thetaMax,
    thetaEnd: thetaMax,
    rows: 1,
    cols: 80,
    point: (th, v) => {
      const p = cloakPoint(th, 0.86, 0.005);
      p[1] += v * 0.007;
      return p;
    },
  });
  addMesh(g, lineGeo, M.gold, "mage_cloak_hem_line");

  // Pointed gold-filigree back banner / tabard centred on the rear (theta 0 = back)
  const tabHalf = 0.34;
  const tabTop = 0.17;
  const tabLen = 0.56;
  const tabPoint = (u, v, extra = 0) => {
    const th = lerp(-tabHalf, tabHalf, u) * (1 - 0.55 * smooth(0.6, 1.0, v)); // taper toward the point
    const tipDrop = 0.12 * (1 - Math.abs(u - 0.5) * 2); // centre hangs lowest -> pointed
    const y = tabTop - v * tabLen - tipDrop * smooth(0.7, 1.0, v);
    const vv = clamp((tabTop - y - topY * 0) / (topY - hemY) + topY / (topY - hemY) - topY / (topY - hemY), 0, 1);
    const base = cloakPoint(th, clamp((topY - y) / (topY - hemY), 0, 1), 0.012 + extra);
    base[1] = y;
    // slight outward sway at the tip
    base[2] -= 0.015 * v * v;
    return base;
  };
  const tabard = drapedShell({
    thetaStart: 0,
    thetaEnd: 1,
    rows: 20,
    cols: 14,
    point: (u, v) => tabPoint(u, v),
    uv: (u, v) => [u, 1 - v],
  });
  addMesh(g, tabard, M.cloak, "mage_cloak_back_tabard");
  // gold filigree border: two side edges + pointed bottom
  for (const s of [0, 1]) {
    const pts = [];
    for (let i = 0; i <= 12; i++) pts.push(tabPoint(s, i / 12, 0.004));
    addMesh(g, tubeBetween(pts, 0.007, { tubularSegments: 16, radialSegments: 6 }).geo, M.gold, "mage_tabard_side_" + s);
  }
  {
    const pts = [];
    for (let i = 0; i <= 14; i++) pts.push(tabPoint(i / 14, 1.0, 0.004));
    addMesh(g, tubeBetween(pts, 0.008, { tubularSegments: 18, radialSegments: 6 }).geo, M.gold, "mage_tabard_bottom");
  }
  // centre filigree spine + curls + diamond finial
  {
    const pts = [];
    for (let i = 0; i <= 10; i++) pts.push(tabPoint(0.5, 0.08 + (i / 10) * 0.72, 0.006));
    addMesh(g, tubeBetween(pts, 0.0045, { tubularSegments: 12, radialSegments: 5 }).geo, M.gold, "mage_tabard_spine");
    for (const s of [-1, 1]) {
      const pts2 = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        pts2.push(tabPoint(0.5 + s * (0.05 + 0.22 * Math.sin(t * Math.PI * 0.8)), 0.55 + t * 0.22, 0.006));
      }
      addMesh(g, tubeBetween(pts2, 0.0038, { tubularSegments: 12, radialSegments: 5 }).geo, M.gold, "mage_tabard_curl_" + s);
    }
    const dia = addMesh(g, new THREE.OctahedronGeometry(0.02, 0), M.gold, "mage_tabard_diamond");
    const dp = tabPoint(0.5, 0.06, 0.008);
    dia.position.set(dp[0], dp[1], dp[2]);
    dia.scale.set(0.8, 1.2, 0.35);
  }
  return markShadows(g);
}
/**
 * Wrapped purple neck cowl + round gold sunburst collar clasp + short shoulder capelet.
 * Local space = socket "chest" (torso + (0, 0.14, 0); torso world y = 0.32).
 */
export function buildMageMantle(arg1 = {}, arg2 = undefined, M = null) {
  const materials = pickMaterialsArg(arg1, arg2);
  if (M && !M.cap) M = null;
  M = M || buildMageMaterialSet(materials);
  const g = new THREE.Group();
  g.name = "mage_mantle_cowl";
  g.userData = { socket: "chest", archetype: "arcaneSage" };

  // Neck cowl: thick rolled ring wrapping the neck, slightly higher at the back (hood drape)
  const cowlProfile = catmullProfile([
    [0.17, 0.16],
    [0.205, 0.19],
    [0.215, 0.25],
    [0.19, 0.30],
    [0.15, 0.305],
    [0.13, 0.26],
    [0.14, 0.19],
    [0.17, 0.16],
  ], 4);
  const cowlGeo = revolveProfile(cowlProfile, {
    radialSegments: 56,
    scaleX: 1.08,
    deform: (r, y, th) => ({ y: y + 0.035 * smooth(0.0, 1.0, -Math.cos(th)) * 0.9, r: r * (1 + 0.03 * Math.sin(3 * th)) }),
  });
  addMesh(g, cowlGeo, M.mantle, "mage_neck_cowl");
  // folded hood resting on the upper back
  const hoodGeo = revolveProfile(
    catmullProfile([[0.10, 0.30], [0.17, 0.27], [0.22, 0.20], [0.21, 0.16]], 4),
    { radialSegments: 40, deform: (r, y, th) => ({ r: r * (1 - 0.55 * smooth(0.2, 1.0, Math.cos(th))) }) },
  );
  addMesh(g, hoodGeo, M.mantle, "mage_hood_fold");

  // Shoulder capelet: short layered drape over the shoulders
  const capelet = drapedShell({
    thetaStart: -2.55,
    thetaEnd: 2.55,
    rows: 10,
    cols: 64,
    point: (th, v) => {
      const y = lerp(0.215, 0.035, v) - 0.018 * Math.cos(th * 2) * v;
      let r = lerp(0.19, 0.315, Math.pow(v, 0.8));
      r += Math.sin(th * 8) * 0.008 * v;
      // widen sideways over the shoulders
      const side = Math.abs(Math.sin(th));
      r += side * 0.03 * v;
      return [Math.sin(th) * r * 1.08, y + 0.012 * Math.sin(th * 6) * v, -Math.cos(th) * r * 0.92];
    },
  });
  addMesh(g, capelet, M.mantle, "mage_shoulder_capelet");
  const capeletTrim = drapedShell({
    thetaStart: -2.55,
    thetaEnd: 2.55,
    rows: 1,
    cols: 64,
    point: (th, v) => {
      const vv = lerp(0.9, 1.02, v);
      let r = lerp(0.19, 0.315, Math.pow(vv, 0.8)) + Math.abs(Math.sin(th)) * 0.03 * vv + 0.003;
      const y = lerp(0.215, 0.035, vv) - 0.018 * Math.cos(th * 2) * vv;
      return [Math.sin(th) * r * 1.08, y + 0.012 * Math.sin(th * 6) * vv, -Math.cos(th) * r * 0.92];
    },
  });
  addMesh(g, capeletTrim, M.gold, "mage_capelet_gold_trim");

  // Round gold sunburst collar clasp at the front of the cowl
  const clasp = new THREE.Group();
  clasp.name = "mage_sunburst_clasp";
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.012, 28), M.gold);
  disc.rotation.x = Math.PI / 2;
  clasp.add(disc);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU;
    const ray = new THREE.Mesh(new THREE.ConeGeometry(0.007, k % 2 ? 0.016 : 0.026, 5), M.gold);
    const rr = 0.036 + (k % 2 ? 0.008 : 0.013);
    ray.position.set(Math.cos(a) * rr, Math.sin(a) * rr, 0);
    ray.rotation.z = a - Math.PI / 2;
    clasp.add(ray);
  }
  const center = new THREE.Mesh(new THREE.OctahedronGeometry(0.015, 0), M.amethyst);
  center.scale.z = 0.6;
  center.position.z = 0.009;
  clasp.add(center);
  clasp.visible = false; // replaced by the robes' collar clasp (mantle is shifted/scaled by the wiring)
  clasp.rotation.x = -0.15;
  markShadows(clasp);
  g.add(clasp);
  return markShadows(g);
}

// ---------------------------------------------------------------------------
// Layered robes, belt, pouches, sleeves, boots
// ---------------------------------------------------------------------------

/** Cream undershirt + center robe panel + purple vest + diagonal strap. Socket "chest". */
export function buildMageRobes(arg1 = {}, arg2 = undefined, M = null) {
  const materials = pickMaterialsArg(arg1, arg2);
  if (M && !M.cap) M = null;
  M = M || buildMageMaterialSet(materials);
  const g = new THREE.Group();
  g.name = "mage_robes";
  g.userData = { socket: "chest", archetype: "arcaneSage" };
  M.vest.side = THREE.DoubleSide;
  M.cream.side = THREE.DoubleSide;

  // Cream undershirt body (base layer under the purple coat)
  const tunicProfile = catmullProfile([
    [0.20, -0.20],
    [0.262, -0.17],
    [0.272, -0.06],
    [0.268, 0.06],
    [0.24, 0.15],
    [0.17, 0.19],
  ], 4);
  addMesh(g, revolveProfile(tunicProfile, { radialSegments: 48, scaleX: 1.02, scaleZ: 0.97 }), M.cream, "mage_cream_undertunic");

  // Narrow cream V-neck undershirt panel on the chest
  const vNeck = new THREE.Shape();
  vNeck.moveTo(-0.075, 0.175);
  vNeck.lineTo(0.075, 0.175);
  vNeck.lineTo(0.05, 0.05);
  vNeck.lineTo(0.0, -0.035);
  vNeck.lineTo(-0.05, 0.05);
  vNeck.closePath();
  const vGeo = new THREE.ShapeGeometry(vNeck, 6);
  {
    const pos = vGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, Math.sqrt(Math.max(0.0, 0.29 * 0.29 - x * x)) * 0.98 + 0.004);
    }
    vGeo.computeVertexNormals();
  }
  addMesh(g, vGeo, M.cream, "mage_cream_vneck");

  // Layered royal-purple open vest / coat: front opening is a V that frames the cream undershirt
  const vestProf = catmullProfile([
    [0.212, -0.17],
    [0.28, -0.155],
    [0.29, -0.05],
    [0.286, 0.06],
    [0.252, 0.15],
    [0.19, 0.188],
  ], 4);
  const openHalf = (y) => {
    // wide at the collar, narrowing to a V at the lower chest
    const t = clamp((0.18 - y) / 0.22, 0, 1);
    return lerp(0.62, 0.10, Math.pow(t, 0.85));
  };
  const coatR = (y) => {
    let r = 0.29;
    for (let i = 0; i < vestProf.length - 1; i++) {
      const a = vestProf[i], b = vestProf[i + 1];
      if (y >= Math.min(a[1], b[1]) && y <= Math.max(a[1], b[1])) { r = lerp(a[0], b[0], (y - a[1]) / ((b[1] - a[1]) || 1)); break; }
    }
    return r + 0.006;
  };
  const coatPoint = (tt, y, extra = 0) => {
    const a0 = openHalf(y);
    const a = lerp(a0, TAU - a0, tt);
    const r = coatR(y) + extra;
    return [Math.sin(a) * r * 1.02, y, Math.cos(a) * r * 0.97];
  };
  const coat = drapedShell({
    thetaStart: 0, thetaEnd: 1, rows: 18, cols: 72,
    point: (tt, vv) => coatPoint(tt, lerp(0.185, -0.165, vv)),
    uv: (u, v) => [u * 2, v],
  });
  addMesh(g, coat, M.vest, "mage_purple_open_coat");
  // second lapel layer: folded-back coat lapels along the V opening
  for (const s of [-1, 1]) {
    const lapel = drapedShell({
      thetaStart: 0, thetaEnd: 1, rows: 12, cols: 4,
      point: (u, vv) => {
        const y = lerp(0.18, -0.03, vv);
        const a0 = openHalf(y);
        const w = lerp(0.34, 0.16, vv);
        const a = s * lerp(a0 - 0.02, a0 + w, u);
        const r = coatR(y) + 0.012 + 0.006 * Math.sin(u * Math.PI);
        return [Math.sin(a) * r * 1.02, y, Math.cos(a) * r * 0.97];
      },
    });
    addMesh(g, lapel, M.mantle, "mage_coat_lapel_" + (s > 0 ? "l" : "r"));
  }
  // gold trim along the V opening edges
  for (const s of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const y = lerp(0.18, -0.165, i / 10);
      const a = s * openHalf(y);
      const r = coatR(y) + 0.004;
      pts.push([Math.sin(a) * r * 1.02, y, Math.cos(a) * r * 0.97]);
    }
    addMesh(g, tubeBetween(pts, 0.006, { tubularSegments: 14, radialSegments: 6 }).geo, M.gold, "mage_coat_trim_" + (s > 0 ? "l" : "r"));
  }
  // coat hem gold line
  {
    const pts = [];
    for (let i = 0; i <= 40; i++) pts.push(coatPoint(i / 40, -0.16, 0.003));
    addMesh(g, tubeBetween(pts, 0.005, { tubularSegments: 48, radialSegments: 5 }).geo, M.gold, "mage_coat_hem_trim");
  }

  // Lower robe skirt below the coat: purple, slightly flared, down to the knees
  const skirtProf = [[0.285, -0.15], [0.30, -0.24], [0.325, -0.34], [0.345, -0.40]];
  const skirt = revolveProfile(catmullProfile(skirtProf, 4), { radialSegments: 56, scaleX: 1.03, scaleZ: 0.98,
    deform: (r, y, th) => ({ r: r * (1 + 0.025 * Math.sin(th * 8.0) * clamp((-0.15 - y) / 0.25, 0, 1)) }) });
  addMesh(g, skirt, M.vest, "mage_robe_skirt");

  // Split cream front robe panels with purple trim and gold/purple arcane embroidery near the hem
  for (const s of [-1, 1]) {
    const a0 = s * 0.07, a1 = s * 0.62;
    const panelPoint = (u, v, extra = 0) => {
      const a = lerp(a0, a1, u);
      const y = lerp(-0.15, -0.40, v) + 0.006 * Math.sin(u * Math.PI * 2) * v;
      const r = lerp(0.292, 0.352, v) + extra;
      return [Math.sin(a) * r * 1.03, y, Math.cos(a) * r * 0.98];
    };
    const panel = drapedShell({ thetaStart: 0, thetaEnd: 1, rows: 8, cols: 8, point: (u, v) => panelPoint(u, v) });
    addMesh(g, panel, M.cream, "mage_front_robe_panel_" + (s > 0 ? "l" : "r"));
    // purple trim border around the panel
    const border = [];
    for (let i = 0; i <= 6; i++) border.push(panelPoint(0, i / 6, 0.004));
    for (let i = 1; i <= 6; i++) border.push(panelPoint(i / 6, 1, 0.004));
    for (let i = 5; i >= 0; i--) border.push(panelPoint(1, i / 6, 0.004));
    addMesh(g, tubeBetween(border, 0.007, { tubularSegments: 28, radialSegments: 5 }).geo, M.vest, "mage_front_panel_trim_" + (s > 0 ? "l" : "r"));
    // arcane embroidery: small gold diamond + purple/gold swirls near the hem
    const e = panelPoint(0.5, 0.72, 0.008);
    const dia = addMesh(g, new THREE.OctahedronGeometry(0.016, 0), M.gold, "mage_panel_embroidery_diamond_" + s);
    dia.position.set(e[0], e[1], e[2]);
    dia.scale.set(0.8, 1.25, 0.3);
    dia.lookAt(e[0] * 3, e[1], e[2] * 3);
    for (const q of [-1, 1]) {
      const sw = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        sw.push(panelPoint(0.5 + q * (0.08 + 0.25 * t), 0.66 + 0.1 * Math.sin(t * Math.PI), 0.007));
      }
      addMesh(g, tubeBetween(sw, 0.0035, { tubularSegments: 10, radialSegments: 4 }).geo, q > 0 ? M.gold : M.vest, "mage_panel_embroidery_swirl_" + s + "_" + q);
    }
  }

  // Gold sunburst collar clasp at the top of the cream V-neck
  {
    const clasp = new THREE.Group();
    clasp.name = "mage_sunburst_collar_clasp";
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 28), M.gold);
    disc.rotation.x = Math.PI / 2;
    clasp.add(disc);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU;
      const ray = new THREE.Mesh(new THREE.ConeGeometry(0.006, k % 2 ? 0.014 : 0.024, 5), M.gold);
      const rr = 0.03 + (k % 2 ? 0.007 : 0.012);
      ray.position.set(Math.cos(a) * rr, Math.sin(a) * rr, 0);
      ray.rotation.z = a - Math.PI / 2;
      clasp.add(ray);
    }
    const center = new THREE.Mesh(new THREE.OctahedronGeometry(0.014, 0), M.amethyst);
    center.scale.z = 0.6;
    center.position.z = 0.009;
    clasp.add(center);
    clasp.position.set(0, 0.105, 0.275);
    clasp.scale.setScalar(1.2);
    clasp.rotation.x = -0.2;
    markShadows(clasp);
    g.add(clasp);
  }

  // Diagonal brown leather chest strap (character left shoulder -> right hip) with brass ring
  const strapPts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const a = lerp(0.95, -0.55, t);
    const y = lerp(0.17, -0.15, t);
    const r = coatR(y) + 0.02;
    strapPts.push([Math.sin(a) * r * 1.02, y, Math.cos(a) * r * 0.97]);
  }
  addMesh(g, ribbonAlong(strapPts, 0.036, 0.009), M.leatherBrown, "mage_diagonal_strap");
  const bk = addMesh(g, new THREE.TorusGeometry(0.019, 0.0045, 6, 18), M.brass, "mage_strap_brass_ring");
  bk.position.set(...strapPts[6]);
  bk.position.z += 0.008;
  return markShadows(g);
}
function ribbonAlong(pts, width, thick) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = new THREE.Vector3(...pts[i]);
    const prev = new THREE.Vector3(...pts[Math.max(0, i - 1)]);
    const next = new THREE.Vector3(...pts[Math.min(n - 1, i + 1)]);
    const tan = next.clone().sub(prev).normalize();
    const radial = new THREE.Vector3(p.x, 0, p.z).normalize();
    const side = new THREE.Vector3().crossVectors(tan, radial).normalize();
    for (const [sw, sn] of [[-0.5, 1], [0.5, 1], [0.5, -1], [-0.5, -1]]) {
      const q = p.clone().addScaledVector(side, sw * width).addScaledVector(radial, sn * thick * 0.5);
      positions.push(q.x, q.y, q.z);
      uvs.push(sw + 0.5, i / (n - 1));
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let f = 0; f < 4; f++) {
      const a = i * 4 + f;
      const b = i * 4 + ((f + 1) % 4);
      const c = a + 4;
      const d = b + 4;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function cutFrontOpening(geo, halfAngle, belowY) {
  const idx = geo.getIndex();
  const pos = geo.attributes.position;
  const keep = [];
  for (let i = 0; i < idx.count; i += 3) {
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) {
      const vi = idx.getX(i + k);
      cx += pos.getX(vi) / 3;
      cy += pos.getY(vi) / 3;
      cz += pos.getZ(vi) / 3;
    }
    const a = Math.atan2(cx, cz); // 0 at front
    if (cz > 0 && Math.abs(a) < halfAngle && cy > belowY) continue;
    keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
  }
  geo.setIndex(keep);
}

/** Brown leather belt, round gold-framed amethyst buckle, two 3D hip pouches. Socket "waist". */
export function buildMageBelt(arg1 = {}, arg2 = undefined, M = null) {
  const materials = pickMaterialsArg(arg1, arg2);
  if (M && !M.cap) M = null;
  M = M || buildMageMaterialSet(materials);
  const g = new THREE.Group();
  g.name = "mage_belt";
  g.userData = { socket: "waist", archetype: "arcaneSage" };

  // Dark plum / charcoal trousers covering the legs (waist socket world y ~0.32; boot cuffs ~0.12)
  const trouserMat = M.plum;
  const hips = revolveProfile(
    catmullProfile([[0.20, 0.06], [0.262, 0.03], [0.272, -0.05], [0.26, -0.12], [0.22, -0.15]], 3),
    { radialSegments: 40, scaleX: 1.02, scaleZ: 0.97 },
  );
  addMesh(g, hips, trouserMat, "mage_trousers_hips");
  for (const s of [1, -1]) {
    const leg = revolveProfile(
      catmullProfile([[0.07, -0.02], [0.112, -0.06], [0.116, -0.14], [0.108, -0.22], [0.10, -0.27], [0.07, -0.275]], 3),
      { radialSegments: 28 },
    );
    addMesh(g, leg, trouserMat, "mage_trouser_leg_" + (s > 0 ? "l" : "r"), [s * 0.105, 0, 0.005]);
  }

  // Chunky dark-brown leather belt
  const beltGeo = revolveProfile(
    catmullProfile([[0.25, -0.052], [0.282, -0.046], [0.29, -0.02], [0.29, 0.02], [0.282, 0.046], [0.25, 0.052]], 3),
    { radialSegments: 56, scaleX: 1.02, scaleZ: 0.97 },
  );
  addMesh(g, beltGeo, M.leather, "mage_belt_band");
  for (const yy of [-0.036, 0.036]) {
    const tg = new THREE.TorusGeometry(0.291, 0.004, 6, 56);
    tg.rotateX(Math.PI / 2);
    const m = addMesh(g, tg, M.leatherBrown, "mage_belt_edge_" + yy);
    m.position.y = yy;
    m.scale.set(1.02, 1, 0.97);
  }

  // Large gold-framed amethyst centre buckle
  const buckle = new THREE.Group();
  buckle.name = "mage_belt_amethyst_buckle";
  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.014, 12, 36), M.gold);
  buckle.add(frame);
  const outer = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.004, 8, 36), M.gold);
  outer.position.z = -0.004;
  buckle.add(outer);
  const back = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.01, 28), M.brass);
  back.rotation.x = Math.PI / 2;
  back.position.z = -0.003;
  buckle.add(back);
  const gem = buildFacetedGem(0.05, M.amethyst, "mage_belt_gem");
  gem.position.z = 0.008;
  buckle.add(gem);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    const pr = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), M.gold);
    pr.position.set(Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.004);
    buckle.add(pr);
  }
  buckle.position.set(0, 0.0, 0.285);
  markShadows(buckle);
  g.add(buckle);

  // Two prominent 3D boxy brown leather hip satchels with folded flaps, stitching and brass clasps
  for (const s of [1, -1]) {
    const pouch = new THREE.Group();
    pouch.name = "mage_hip_satchel_" + (s > 0 ? "left" : "right");
    const W = 0.15, H = 0.145, D = 0.09;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D, 2, 2, 2), M.leatherBrown);
    body.name = "mage_satchel_body";
    // round the box corners slightly
    {
      const pos = body.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const k = 0.94;
        const ex = Math.abs(x) > W * 0.45 ? k : 1, ey = Math.abs(y) > H * 0.45 ? k : 1;
        pos.setXYZ(i, x * (ey), y * (ex), z);
      }
      body.geometry.computeVertexNormals();
    }
    pouch.add(body);
    // folded top flap draping over the front
    const flap = new THREE.Mesh(new THREE.BoxGeometry(W + 0.008, 0.07, 0.012), M.leather);
    flap.position.set(0, H / 2 - 0.032, D / 2 + 0.006);
    flap.rotation.x = 0.06;
    pouch.add(flap);
    const flapTop = new THREE.Mesh(new THREE.BoxGeometry(W + 0.008, 0.014, D + 0.012), M.leather);
    flapTop.position.set(0, H / 2 + 0.004, 0);
    pouch.add(flapTop);
    // flap rounded bottom lip
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, W + 0.008, 8), M.leather);
    lip.rotation.z = Math.PI / 2;
    lip.position.set(0, H / 2 - 0.066, D / 2 + 0.008);
    pouch.add(lip);
    // brass clasp strap + buckle on the flap
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.075, 0.006), M.leather);
    strap.position.set(0, H / 2 - 0.04, D / 2 + 0.014);
    pouch.add(strap);
    const clasp = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0032, 6, 4), M.brass);
    clasp.rotation.z = Math.PI / 4;
    clasp.position.set(0, H / 2 - 0.07, D / 2 + 0.016);
    pouch.add(clasp);
    // stitching lines along body edges
    for (const sx of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.003, H - 0.02, 0.003), M.leather);
      st.position.set(sx * (W / 2 - 0.011), -0.006, D / 2 + 0.001);
      pouch.add(st);
    }
    const stB = new THREE.Mesh(new THREE.BoxGeometry(W - 0.022, 0.003, 0.003), M.leather);
    stB.position.set(0, -H / 2 + 0.011, D / 2 + 0.001);
    pouch.add(stB);
    // belt loop
    const loop = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.012), M.leather);
    loop.position.set(0, H / 2 + 0.02, -D / 2 + 0.004);
    pouch.add(loop);
    pouch.position.set(s * 0.265, -0.085, 0.135);
    pouch.rotation.y = s * 1.05;
    pouch.rotation.z = s * -0.04;
    markShadows(pouch);
    g.add(pouch);
  }
  return markShadows(g);
}

/** Cream sleeve + dark plum/leather gauntlet for one forearm socket. */
export function buildMageSleeve(side = "left", arg1 = {}, arg2 = undefined, M = null) {
  const materials = pickMaterialsArg(arg1, arg2);
  if (M && !M.cap) M = null;
  M = M || buildMageMaterialSet(materials);
  const g = new THREE.Group();
  g.name = `mage_sleeve_${side}`;
  const socket = side === "left" ? "leftForearm" : "rightForearm";
  g.userData = { socket, archetype: "arcaneSage" };
  // forearm socket at elbow + (0,-0.072,0); elbow is 0.155 below shoulder. Wrist is 0.063 below socket.
  const sleeveProfile = catmullProfile([
    [0.056, 0.115],
    [0.098, 0.085],
    [0.108, 0.03],
    [0.104, -0.02],
    [0.086, -0.06],
    [0.072, -0.075],
  ], 4);
  addMesh(g, revolveProfile(sleeveProfile, { radialSegments: 28 }), M.cream, `mage_cream_sleeve_${side}`);
  const gauntletProfile = catmullProfile([
    [0.066, -0.06],
    [0.078, -0.075],
    [0.074, -0.12],
    [0.064, -0.15],
    [0.056, -0.155],
  ], 4);
  addMesh(g, revolveProfile(gauntletProfile, { radialSegments: 28 }), M.plum, `mage_gauntlet_${side}`);
  const cuff = new THREE.TorusGeometry(0.077, 0.007, 8, 28);
  cuff.rotateX(Math.PI / 2);
  addMesh(g, cuff, M.leatherBrown, `mage_gauntlet_cuff_${side}`, [0, -0.07, 0]);
  return markShadows(g);
}

/** Cuffed dark brown boot for one foot socket (ankle joint; sole rests on y = 0). */
export function buildMageBoot(side = "left", arg1 = {}, arg2 = undefined, M = null) {
  const materials = pickMaterialsArg(arg1, arg2);
  if (M && !M.cap) M = null;
  M = M || buildMageMaterialSet(materials);
  const g = new THREE.Group();
  g.name = `mage_boot_${side}`;
  g.userData = { socket: side === "left" ? "leftFoot" : "rightFoot", archetype: "arcaneSage" };
  // Foot sole is ~0.065 below the ankle socket.
  const shaft = catmullProfile([
    [0.03, -0.066],
    [0.078, -0.064],
    [0.082, -0.03],
    [0.078, 0.02],
    [0.082, 0.06],
    [0.094, 0.085],
    [0.072, 0.09],
  ], 4);
  addMesh(g, revolveProfile(shaft, { radialSegments: 28 }), M.boot, `mage_boot_shaft_${side}`);
  const foot = addMesh(g, new THREE.SphereGeometry(0.07, 22, 16), M.boot, `mage_boot_foot_${side}`, [0, -0.03, 0.035], null, [1.12, 0.52, 1.45]);
  foot.rotation.x = 0.02;
  const toe = addMesh(g, new THREE.SphereGeometry(0.06, 20, 14), M.boot, `mage_boot_toe_${side}`, [0, -0.034, 0.095], null, [1.15, 0.5, 1.1]);
  const cuff = new THREE.TorusGeometry(0.09, 0.013, 8, 28);
  cuff.rotateX(Math.PI / 2);
  addMesh(g, cuff, M.leatherBrown, `mage_boot_cuff_${side}`, [0, 0.078, 0]);
  const strap = new THREE.TorusGeometry(0.08, 0.007, 6, 28);
  strap.rotateX(Math.PI / 2);
  addMesh(g, strap, M.leather, `mage_boot_strap_${side}`, [0, 0.0, 0]);
  const buckle = addMesh(g, new THREE.TorusGeometry(0.012, 0.003, 6, 4), M.brass, `mage_boot_buckle_${side}`, [0, 0.0, 0.082]);
  buckle.rotation.z = Math.PI / 4;
  addMesh(g, new THREE.CylinderGeometry(0.076, 0.08, 0.012, 24), M.leather, `mage_boot_sole_${side}`, [0, -0.06, 0.03], null, [1.05, 1, 1.45]);
  return markShadows(g);
}

// ---------------------------------------------------------------------------
// Twisted gnarled amethyst crystal staff. Socket "gripR": identity (0,0,0),
// handle at y = 0, shaft along +Y.
// ---------------------------------------------------------------------------

function gnarl(geo, amp = 0.0025, freq = 9, ridges = 5) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const d = amp * (Math.sin(a * ridges + y * freq) + 0.6 * Math.sin(a * (ridges + 3) - y * freq * 1.7));
    pos.setXYZ(i, x + nor.getX(i) * d, y + nor.getY(i) * d, z + nor.getZ(i) * d);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export function buildMageStaff(arg1 = {}, arg2 = undefined, M = null) {
  const materials = pickMaterialsArg(arg1, arg2);
  if (M && !M.cap) M = null;
  M = M || buildMageMaterialSet(materials);
  const g = new THREE.Group();
  g.name = "mage_amethyst_staff";
  g.userData = { socket: "gripR", archetype: "arcaneSage" };

  // Twisted shaft: gentle S-curve, slight twist ridges
  const shaftPts = [
    [0.008, -0.27, -0.01],
    [-0.004, -0.14, 0.004],
    [0.0, 0.0, 0.0],
    [-0.05, 0.22, 0.05],
    [-0.13, 0.44, 0.17],
    [-0.22, 0.64, 0.35],
    [-0.31, 0.80, 0.53],
  ];
  const shaft = tubeBetween(shaftPts, 0.02, {
    tubularSegments: 64,
    radialSegments: 14,
    radiusFn: (t) => 0.017 + 0.006 * Math.sin(t * Math.PI) + 0.003 * t,
  });
  addMesh(g, gnarl(shaft.geo, 0.0028, 22, 4), M.wood, "mage_staff_shaft");
  // leather grip wrap at the handle
  const grip = tubeBetween([[0.0, -0.07, 0.0], [0.0, 0.0, 0.0], [0.004, 0.08, -0.002]], 0.0245, { tubularSegments: 12, radialSegments: 14 });
  addMesh(g, grip.geo, M.leather, "mage_staff_grip");
  for (const yy of [-0.075, 0.085]) {
    const band = addMesh(g, new THREE.TorusGeometry(0.025, 0.005, 6, 20), M.gold, `mage_staff_grip_band_${yy}`);
    band.rotation.x = Math.PI / 2;
    band.position.y = yy;
  }
  // small knots along the shaft
  const rnd = mulberry32(12);
  for (let i = 0; i < 5; i++) {
    const t = 0.25 + i * 0.12;
    const p = shaft.curve.getPointAt(t);
    const knot = addMesh(g, new THREE.SphereGeometry(0.011 + rnd() * 0.005, 8, 6), M.wood, `mage_staff_knot_${i}`);
    const a = rnd() * TAU;
    knot.position.set(p.x + Math.cos(a) * 0.02, p.y, p.z + Math.sin(a) * 0.02);
    knot.scale.set(1, 1.4, 1);
  }

  // Ornate crooked branches cradling the orb.
  // The relaxed idle arm tilts the grip ~20 deg backward, and the wide brim hides anything
  // directly above the hand, so the gnarled shaft curves forward (+Z) and the crown of the
  // staff crown is carried in `head` offset to the shaft tip (-0.18, 0, +0.50) to stand clear in front.
  const head = new THREE.Group();
  head.name = "mage_staff_crown";
  head.position.set(-0.31, 0, 0.53);
  g.add(head);
  const orbY = 1.02;
  const branchDefs = [
    // left crook
    [[0.0, 0.78, 0.0], [-0.05, 0.86, 0.01], [-0.11, 0.95, 0.0], [-0.105, 1.06, -0.01], [-0.06, 1.13, 0.0]],
    // right crook
    [[0.0, 0.78, 0.0], [0.045, 0.85, -0.01], [0.105, 0.94, 0.0], [0.11, 1.05, 0.01], [0.055, 1.14, 0.0]],
    // back crook
    [[0.0, 0.79, 0.0], [0.0, 0.88, -0.06], [-0.01, 0.98, -0.105], [0.0, 1.08, -0.09]],
    // front crook
    [[0.0, 0.79, 0.0], [0.01, 0.87, 0.06], [0.0, 0.96, 0.10], [0.0, 1.03, 0.085]],
    // little stray twig on the right
    [[0.07, 0.90, 0.0], [0.13, 0.93, 0.02], [0.16, 1.0, 0.03]],
    // little stray twig on the left
    [[-0.075, 0.90, 0.0], [-0.13, 0.91, -0.02], [-0.15, 0.97, -0.04]],
  ];
  branchDefs.forEach((pts, i) => {
    const base = i < 4 ? 0.016 : 0.008;
    const b = tubeBetween(pts, base, {
      tubularSegments: 24,
      radialSegments: 9,
      radiusFn: (t) => base * (1 - 0.7 * t) + 0.001,
    });
    addMesh(head, gnarl(b.geo, 0.002, 30, 3), M.wood, `mage_staff_branch_${i}`);
  });

  // Glowing faceted violet-amethyst crystal orb
  const orb = new THREE.Group();
  orb.name = "mage_staff_orb";
  const crystal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.078, 1), M.orb);
  crystal.name = "mage_orb_crystal";
  crystal.rotation.set(0.3, 0.5, 0.1);
  orb.add(crystal);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.04, 0), M.core);
  core.name = "mage_orb_core";
  orb.add(core);
  const glowTex = createGlowSpriteTexture();
  if (glowTex) {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(MAGE_PALETTE.amethystGlow),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.75,
    }));
    halo.name = "mage_orb_halo";
    halo.scale.setScalar(0.34);
    orb.add(halo);
  }
  const light = new THREE.PointLight(new THREE.Color(MAGE_PALETTE.amethystGlow), 0.6, 1.2, 2);
  light.name = "mage_orb_light";
  orb.add(light);
  orb.position.set(0, orbY, 0);
  markShadows(orb);
  head.add(orb);

  // Dangling small gold diamond charm on the left crook
  const charm = new THREE.Group();
  charm.name = "mage_staff_diamond_charm";
  const link = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0022, 6, 14), M.gold);
  charm.add(link);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.04, 5), M.gold);
  chain.position.y = -0.026;
  charm.add(chain);
  const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.02, 0), M.gold);
  diamond.scale.set(0.8, 1.35, 0.35);
  diamond.position.y = -0.066;
  charm.add(diamond);
  charm.position.set(-0.112, 0.935, 0.0);
  charm.rotation.z = 0.05;
  markShadows(charm);
  head.add(charm);

  // Flowing deep-indigo pennant banner with gold runes, hanging from under the orb
  const bannerGeo = drapedShell({
    thetaStart: 0,
    thetaEnd: 1,
    rows: 24,
    cols: 10,
    point: (th, v) => {
      const u = th; // 0..1 across width
      const topW = 0.15;
      const w = lerp(topW, topW * 0.92, v);
      const x = (u - 0.5) * w;
      const top = 0.93;
      let y = top - v * 0.46;
      // pointed / swallowtail hem: central notch upward
      const hemShape = Math.abs(u - 0.5) * 2; // 0 center, 1 edges
      y += 0.07 * (1 - hemShape) * smooth(0.8, 1.0, v) - 0.03 * hemShape * smooth(0.85, 1.0, v);
      const z = -0.03 - 0.05 * v + Math.sin(v * Math.PI * 2.2 + u * 1.5) * 0.018 * v + Math.sin(u * Math.PI) * 0.01;
      return [x, y, z];
    },
    uv: (u, v) => [u, 1 - v],
  });
  addMesh(head, bannerGeo, M.banner, "mage_staff_pennant");
  // crossbar the pennant hangs from
  const bar = addMesh(head, new THREE.CylinderGeometry(0.005, 0.005, 0.18, 8), M.gold, "mage_pennant_bar", [0, 0.935, -0.03]);
  bar.rotation.z = Math.PI / 2;
  for (const s of [-1, 1]) {
    addMesh(head, new THREE.SphereGeometry(0.009, 8, 6), M.gold, `mage_pennant_finial_${s}`, [s * 0.092, 0.935, -0.03]);
  }
  return markShadows(g);
}

// ---------------------------------------------------------------------------
// Full gear assembly
// ---------------------------------------------------------------------------

/**
 * Full Purple Arcane Mage gear set.
 * Returns { archetype, parts: [{ id, socket, group }], sockets: { [socket]: Group[] }, groups, materials, attachToRig, detach }.
 * Each part's group is authored in the local space of its socket (identity transform).
 */
export function buildMageGear(arg1 = {}, arg2 = undefined) {
  const materials = pickMaterialsArg(arg1, arg2);
  const M = buildMageMaterialSet(materials);
  const cap = buildMageWizardCap(materials);
  const cloak = buildMageCloak(materials, undefined, M);
  const mantle = buildMageMantle(materials, undefined, M);
  const robes = buildMageRobes(materials, undefined, M);
  const belt = buildMageBelt(materials, undefined, M);
  const leftSleeve = buildMageSleeve("left", materials, undefined, M);
  const rightSleeve = buildMageSleeve("right", materials, undefined, M);
  const leftBoot = buildMageBoot("left", materials, undefined, M);
  const rightBoot = buildMageBoot("right", materials, undefined, M);
  const staff = buildMageStaff(materials, undefined, M);

  const parts = [
    { id: "mageWizardCap", socket: "head", group: cap },
    { id: "mageCloak", socket: "back", group: cloak },
    { id: "mageMantle", socket: "chest", group: mantle },
    { id: "mageRobes", socket: "chest", group: robes },
    { id: "mageBelt", socket: "waist", group: belt },
    { id: "mageSleeveLeft", socket: "leftForearm", group: leftSleeve },
    { id: "mageSleeveRight", socket: "rightForearm", group: rightSleeve },
    { id: "mageBootLeft", socket: "leftFoot", group: leftBoot },
    { id: "mageBootRight", socket: "rightFoot", group: rightBoot },
    { id: "mageStaff", socket: "gripR", group: staff },
  ];
  for (const p of parts) {
    p.group.position.set(0, 0, 0);
    p.group.rotation.set(0, 0, 0);
    p.group.scale.set(1, 1, 1);
    p.group.userData = { ...(p.group.userData || {}), mageGear: true, partId: p.id, socket: p.socket };
  }
  const sockets = {};
  for (const p of parts) (sockets[p.socket] ||= []).push(p.group);

  const gear = {
    archetype: "arcaneSage",
    parts,
    sockets,
    groups: { cap, cloak, mantle, robes, belt, leftSleeve, rightSleeve, leftBoot, rightBoot, staff },
    // convenience aliases
    cap,
    cloak,
    staff,
    materials: M,
    /**
     * Mount every part onto rig.sockets[socket]. Optionally hides the base mushroom cap
     * meshes (names starting with "cap-") and unequips conflicting catalog items.
     */
    attachToRig(rig, { hideBaseCap = true, equipment = null } = {}) {
      if (equipment && typeof equipment.unequipAll === "function") equipment.unequipAll();
      const missing = [];
      for (const p of parts) {
        const sock = rig?.sockets?.[p.socket];
        if (!sock) {
          missing.push(p.socket);
          continue;
        }
        if (p.group.parent) p.group.parent.remove(p.group);
        sock.add(p.group);
      }
      if (hideBaseCap) setBaseCapVisible(rig, false);
      return { attached: parts.length - missing.length, missing };
    },
    detach(rig) {
      for (const p of parts) if (p.group.parent) p.group.parent.remove(p.group);
      if (rig) setBaseCapVisible(rig, true);
    },
  };
  return gear;
}

/** Show/hide the base mushroom cap (dome, rim, spots, gills) on a ribbon rig. */
export function setBaseCapVisible(rig, visible) {
  const meshes = rig?.anatomicalMeshes || [];
  let n = 0;
  for (const m of meshes) {
    if (typeof m.name === "string" && m.name.startsWith("cap-")) {
      m.visible = visible;
      n++;
    }
  }
  if (!n && rig?.joints?.head) {
    rig.joints.head.traverse((o) => {
      if (o.isMesh && typeof o.name === "string" && o.name.startsWith("cap-")) o.visible = visible;
    });
  }
}

export default buildMageGear;
