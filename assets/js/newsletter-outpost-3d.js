// Mushroom Post Outpost — 3D pocket dimension.
// A floating sunlit forest island rendered with Mushroom's vendored Three.js r170.
// Loaded lazily by newsletter-outpost.js the first time the outpost opens; the
// painted 2D noticeboard remains the fallback when WebGL is unavailable.

import * as THREE from "../vendor/three.module.min.js";
import { RoomEnvironment } from "../vendor/RoomEnvironment.js";
import { buildRibbonMesh, buildLatheRibbonStrip, sampleSvgPath2D } from "./ribbon-engine/ribbon-geometry.js";
import { getAnatomicalRibbonDefs } from "./ribbon-engine/ribbon-skeleton.js";
import { MATERIAL_PRESETS } from "./ribbon-engine/ribbon-materials.js";
import { createGillsTextures, createGoldTextures, createLeatherTextures } from "./ribbon-engine/archetypes/painterly-textures.js";
import { readBoardLetters, pinBoardLetter, boardLetterSlot, BOARD_LETTER_CAP } from "./newsletter-outpost-letters.js";

const TAU = Math.PI * 2;

/** Screen rectangles (fractions of the panel) where the HTML newsletter form lives. */
export const FORM_RECTS = Object.freeze({
  desktop: { x: 0.25, y: 0.235, w: 0.5, h: 0.285, aspect: 1079 / 817 },
  mobile: { x: 0.14, y: 0.19, w: 0.72, h: 0.34, aspect: 658 / 1216 },
});

export const POCKET_LAYOUTS = Object.freeze({
  desktop: {
    formW: 7.2, boardBottom: 1.55, island: [5.9, 3.8], track: [4.35, 2.35], trackW: 1.6,
    mound: [3.05, 1.1, 1.25], car: 1.32, camY: 6.9, fov: 24, trackZ: -0.6, boardZ: -0.3,
  },
  mobile: {
    formW: 4.5, boardBottom: 2.2, island: [2.65, 3.3], track: [1.72, 2.2], trackW: 1.2,
    mound: [1.08, 1.3, 1.45], car: 0.92, camY: 8.2, fov: 28, trackZ: -0.6, boardZ: -0.2,
  },
});

export const PARALLAX_MAX_YAW = (3 * Math.PI) / 180;
export const PARALLAX_MAX_PITCH = (2 * Math.PI) / 180;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, y, period = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const w = (v) => (period ? ((v % period) + period) % period : v);
  const a = hash(w(ix), w(iy)), b = hash(w(ix + 1), w(iy)), c = hash(w(ix), w(iy + 1)), d = hash(w(ix + 1), w(iy + 1));
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}
function fbm(x, y, oct = 4) {
  let v = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { v += a * noise(x * f, y * f); n += a; a *= 0.5; f *= 2.03; }
  return v / n;
}
function noise3(x, y, z) {
  return (noise(x + z * 1.7, y - z * 0.9) + noise(y + 3.1, z + x * 0.8) + noise(z - 5.3, x + y * 1.3)) / 3;
}

// ---------------------------------------------------------------- textures

/** Tileable painterly detail textures built as DataTextures (works in Node and browsers). */
function detailTexture(kind, size = 128) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      let n;
      if (kind === "wood") {
        const warp = noise(u * 4, v * 4, 4) * 0.8;
        const g = Math.sin((v * 9 + warp + noise(u * 8, v * 8, 8) * 0.25) * TAU);
        n = 0.78 + 0.1 * (0.5 + 0.5 * g) + 0.12 * noise(u * 16, v * 16, 16);
      } else if (kind === "bark") {
        const g = Math.sin((u * 6 + noise(u * 4, v * 4, 4) * 1.2) * TAU);
        n = 0.72 + 0.16 * (0.5 + 0.5 * g) + 0.12 * noise(u * 16, v * 16, 16);
      } else if (kind === "moss") {
        n = 0.62 + 0.24 * noise(u * 8, v * 8, 8) + 0.14 * noise(u * 32, v * 32, 32);
      } else if (kind === "dirt") {
        n = 0.7 + 0.18 * noise(u * 6, v * 6, 6) + 0.12 * noise(u * 24, v * 24, 24);
      } else {
        n = 0.86 + 0.1 * noise(u * 8, v * 8, 8) + 0.04 * noise(u * 32, v * 32, 32);
      }
      const c = Math.round(clamp01(n) * 255);
      const i = (y * size + x) * 4;
      data[i] = c; data[i + 1] = c; data[i + 2] = Math.round(c * 0.98); data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function softDotTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
    const a = Math.pow(clamp01(1 - d), 1.8);
    const i = (y * size + x) * 4;
    data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = Math.round(a * 255);
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function glyphTexture(glyph) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const g = c.getContext("2d");
  if (!g) return null;
  g.font = "700 72px Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 10;
  g.strokeStyle = "rgba(70,44,16,0.85)";
  g.strokeText(glyph, 48, 52);
  g.fillStyle = "#ffe39a";
  g.fillText(glyph, 48, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const hasCanvas2D = () => typeof document !== "undefined" && typeof document.createElement === "function";

/** Material kit: reuses Mushroom's ribbon-engine presets and painterly maps. */
export function createPocketMaterials() {
  const tex = {
    wood: detailTexture("wood"), bark: detailTexture("bark"), moss: detailTexture("moss"),
    dirt: detailTexture("dirt"), fine: detailTexture("fine"), dot: softDotTexture(),
  };
  let gills = null, gold = null, leather = null;
  if (hasCanvas2D()) {
    try { gills = createGillsTextures(THREE, 4); } catch { gills = null; }
    try { gold = createGoldTextures(THREE, 4); } catch { gold = null; }
    try { leather = createLeatherTextures(THREE, 4); } catch { leather = null; }
  }
  const preset = (key, extra = {}) => {
    const p = MATERIAL_PRESETS[key] || {};
    const o = { color: p.color ?? 0xffffff, roughness: p.roughness ?? 0.7, metalness: p.metalness ?? 0, ...extra };
    if (p.emissive !== undefined && extra.emissive === undefined) { o.emissive = p.emissive; o.emissiveIntensity = p.emissiveIntensity ?? 0.25; }
    const m = new THREE.MeshStandardMaterial(o);
    m.name = "pocket_" + key;
    return m;
  };
  const std = (name, o) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o }); m.name = name; return m; };
  const soft = (name, o) => {
    const m = new THREE.MeshPhysicalMaterial({ roughness: 0.6, metalness: 0, sheen: 0.3, sheenRoughness: 0.6, ...o });
    m.name = name;
    return m;
  };
  const M = {
    tex,
    wood: std("pocket_wood", { vertexColors: true, map: tex.wood, bumpMap: tex.wood, bumpScale: 0.6, roughness: 0.72 }),
    bark: std("pocket_bark", { vertexColors: true, map: tex.bark, bumpMap: tex.bark, bumpScale: 2, roughness: 0.95 }),
    moss: std("pocket_moss", { vertexColors: true, map: tex.moss, bumpMap: tex.moss, bumpScale: 2, roughness: 1 }),
    dirt: std("pocket_dirt", { vertexColors: true, map: tex.dirt, bumpMap: tex.dirt, bumpScale: 1, roughness: 0.96 }),
    stone: std("pocket_stone", { vertexColors: true, map: tex.fine, bumpMap: tex.moss, bumpScale: 0.8, roughness: 0.92 }),
    matte: std("pocket_matte", { vertexColors: true, roughness: 0.8 }),
    foliage: std("pocket_foliage", { color: 0xffffff, roughness: 0.95, map: leafTexture() }),
    blade: std("pocket_blade", { vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }),
    skin: soft("pocket_skin", { vertexColors: true, map: tex.fine, sheenColor: new THREE.Color(0xffe2b0) }),
    eye: preset("eyeDark"),
    catchlight: preset("eyeCatchlight", { emissiveIntensity: 1.2 }),
    blush: preset("cheekBlush", { transparent: true, opacity: 0.7, depthWrite: false }),
    smile: preset("browCocoa"),
    spot: preset("capSpot", { color: 0xf6e8c8 }),
    gill: preset("capGill", gills ? { map: gills.gills, bumpMap: gills.gillsBump, bumpScale: 0.6, color: 0xffffff, side: THREE.DoubleSide } : { side: THREE.DoubleSide }),
    brass: preset("brassWarm", gold ? { map: gold.gold, color: 0xffffff, metalness: 0.75, roughness: 0.34 } : { metalness: 0.75 }),
    leather: preset("stitchedLeather", leather ? { map: leather.leather, color: 0xd8c0a8, bumpMap: leather.leatherBump, bumpScale: 0.5 } : {}),
    navy: std("pocket_navy", { color: 0x25376a, roughness: 0.7 }),
    black: std("pocket_black", { color: 0x1d1a1e, roughness: 0.35 }),
    paper: std("pocket_paper", { color: 0xf7ecd2, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x3a2a12, emissiveIntensity: 0.35 }),
    kraft: std("pocket_kraft", { color: 0xb48a5a, roughness: 0.95, map: tex.dirt }),
    twine: std("pocket_twine", { color: 0xe8d6ac, roughness: 0.9 }),
    wax: std("pocket_wax", { color: 0xa3271c, roughness: 0.35 }),
    goldWax: std("pocket_gold_wax", { color: 0xd8a54a, roughness: 0.35, metalness: 0.4 }),
    dark: std("pocket_dark", { color: 0x2e1f14, roughness: 0.6 }),
    redCap: preset("capPrimary", { color: 0xc4552f }),
    ribbonGill: preset("gillCream"),
    ribbonGroove: preset("gillGroove"),
    stem: preset("stemSkin"),
  };
  M.ribbonLibrary = {
    get(key) {
      return { capPrimary: M.redCap, capSecondary: M.redCap, capSpot: M.spot, gillGroove: M.ribbonGroove, capGill: M.ribbonGill }[key] || M.stem;
    },
  };
  return M;
}

// ---------------------------------------------------------------- geometry helpers

const _c = new THREE.Color();
const _c2 = new THREE.Color();

function paint(geo, color) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const arr = new Float32Array(pos.count * 3);
  const fixed = typeof color === "function" ? null : new THREE.Color(color);
  for (let i = 0; i < pos.count; i++) {
    const c = fixed || color(pos.getX(i), pos.getY(i), pos.getZ(i), nor ? nor.getY(i) : 0, i);
    const col = c instanceof THREE.Color ? c : _c.set(c);
    arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return geo;
}
function mix(a, b, t) { return _c.set(a).lerp(_c2.set(b), clamp01(t)).clone(); }

function mergeGeos(list) {
  let vc = 0, ic = 0;
  for (const g of list) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(vc * 3), N = new Float32Array(vc * 3), C = new Float32Array(vc * 3), U = new Float32Array(vc * 2);
  const I = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    if (!g.attributes.normal) g.computeVertexNormals();
    P.set(g.attributes.position.array, vo * 3);
    N.set(g.attributes.normal.array, vo * 3);
    if (g.attributes.color) C.set(g.attributes.color.array, vo * 3); else C.fill(1, vo * 3, (vo + n) * 3);
    if (g.attributes.uv) U.set(g.attributes.uv.array, vo * 2);
    if (g.index) for (let i = 0; i < g.index.count; i++) I[io + i] = g.index.getX(i) + vo;
    else for (let i = 0; i < n; i++) I[io + i] = i + vo;
    io += g.index ? g.index.count : n;
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(P, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  out.setAttribute("color", new THREE.BufferAttribute(C, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(U, 2));
  out.setIndex(new THREE.BufferAttribute(I, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** Collects static vertex-coloured parts per material and bakes them into a few meshes. */
class Batch {
  constructor() { this.parts = new Map(); }
  add(mat, geo, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], q = null, color = 0xffffff, m = null } = {}) {
    const g = geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (color !== null || !g.attributes.color) paint(g, color ?? 0xffffff);
    const mat4 = m || new THREE.Matrix4().compose(
      new THREE.Vector3(...p),
      q || new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)),
      new THREE.Vector3(...(typeof s === "number" ? [s, s, s] : s)),
    );
    g.applyMatrix4(mat4);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
    return g;
  }
  box(mat, w, h, d, p, color, r, bevel) { return this.add(mat, roundedBox(w, h, d, bevel), { p, r, color }); }
  build(parent, { cast = true, receive = true } = {}) {
    for (const [mat, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeos(list), mat);
      mesh.name = "batch_" + mat.name;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      parent.add(mesh);
      for (const g of list) g.dispose();
    }
    this.parts.clear();
    return parent;
  }
}

function roundedBox(w, h, d, r) {
  const rad = Math.min(r ?? Math.min(w, h, d) * 0.22, Math.min(w, h, d) / 2 - 1e-4);
  const seg = 4;
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  const hw = w / 2 - rad, hh = h / 2 - rad, hd = d / 2 - rad;
  for (let i = 0; i < pos.count; i++) {
    // remap the even grid so the outer cells form the rounded rim
    const remap = (val, half, inner) => {
      const t = val / half;
      const a = Math.abs(t);
      return Math.sign(t) * (a <= 0.5 + 1e-6 ? (a / 0.5) * inner : inner + ((a - 0.5) / 0.5) * rad) ;
    };
    const x = remap(pos.getX(i), w / 2, hw), y = remap(pos.getY(i), h / 2, hh), z = remap(pos.getZ(i), d / 2, hd);
    const cx = Math.max(-hw, Math.min(hw, x)), cy = Math.max(-hh, Math.min(hh, y)), cz = Math.max(-hd, Math.min(hd, z));
    v.set(x - cx, y - cy, z - cz);
    if (v.lengthSq() > 0) v.normalize().multiplyScalar(rad);
    pos.setXYZ(i, cx + v.x, cy + v.y, cz + v.z);
  }
  g.computeVertexNormals();
  // smooth normals across the bevel
  const nor = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    v.set(x - Math.max(-hw, Math.min(hw, x)), y - Math.max(-hh, Math.min(hh, y)), z - Math.max(-hd, Math.min(hd, z)));
    if (v.lengthSq() > 1e-10) { v.normalize(); nor.setXYZ(i, v.x, v.y, v.z); }
  }
  // grain runs along the longest axis
  const uv = g.attributes.uv;
  const long = w >= h && w >= d ? 0 : h >= d ? 1 : 2;
  for (let i = 0; i < pos.count; i++) {
    const c = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const o = (long + 1) % 3, q = (long + 2) % 3;
    uv.setXY(i, c[long] * 0.6, (c[o] + c[q]) * 1.6);
  }
  return g;
}

function blob(r = 1, detail = 2, amp = 0.18, seed = 0) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = noise3(v.x * 1.6 + seed * 3.7, v.y * 1.6 + seed, v.z * 1.6 - seed * 1.3);
    v.multiplyScalar(r * (1 + (n - 0.5) * amp * 2.4));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // IcosahedronGeometry is non-indexed; rebuild welded normals
  return weld(g, r);
}
function weld(g, scale = 1) {
  const p = g.attributes.position;
  const map = new Map();
  const pos = [], idx = [], uv = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = (x * 1e4).toFixed(0) + "," + (y * 1e4).toFixed(0) + "," + (z * 1e4).toFixed(0);
    let id = map.get(k);
    if (id === undefined) { id = pos.length / 3; map.set(k, id); pos.push(x, y, z); uv.push((x + z * 0.5) / scale * 1.2, (y + z * 0.5) / scale * 1.2); }
    idx.push(id);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  out.computeVertexNormals();
  g.dispose();
  return out;
}
const sphere = (r, ws = 16, hs = 12) => new THREE.SphereGeometry(r, ws, hs);

function lathe(points, segs = 40, samples = 32) {
  const curve = new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const pts = curve.getPoints(samples).map((p) => new THREE.Vector2(Math.max(0.0001, p.x), p.y));
  const g = new THREE.LatheGeometry(pts, segs);
  return g;
}

/** Tapered tube along a 3D path. */
function taperTube(points, r0, r1, { seg = 16, rad = 10, wobble = 0, seed = 0, twist = 0, uvScale = 1 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : new THREE.Vector3(...p))));
  const frames = curve.computeFrenetFrames(seg, false);
  const pos = [], uv = [], idx = [];
  const len = curve.getLength();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const c = curve.getPointAt(t);
    const r = typeof r0 === "function" ? r0(t) : lerp(r0, r1, t);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * TAU + twist * t;
      const w = 1 + wobble * (Math.sin(a * 3 + seed + t * 4) * 0.5 + Math.sin(a * 5 - seed) * 0.3);
      const n = frames.normals[i].clone().multiplyScalar(Math.cos(a) * r * w).addScaledVector(frames.binormals[i], Math.sin(a) * r * w);
      pos.push(c.x + n.x, c.y + n.y, c.z + n.z);
      uv.push((j / rad) * 2 * uvScale, t * len * 0.5 * uvScale);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
    const a = i * (rad + 1) + j, b = a + rad + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // ensure outward facing
  const nn = g.attributes.normal, pp = g.attributes.position;
  const c0 = curve.getPointAt(0.5);
  const m = Math.floor(seg / 2) * (rad + 1);
  const out = new THREE.Vector3().fromBufferAttribute(pp, m).sub(c0);
  if (out.dot(new THREE.Vector3().fromBufferAttribute(nn, m)) < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

function mesh(geo, mat, p = [0, 0, 0], s = 1, r = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...p);
  if (typeof s === "number") m.scale.setScalar(s); else m.scale.set(...s);
  m.rotation.set(...r);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function extrude(shape, depth, bevel = 0.03, curveSegments = 12) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments });
  g.translate(0, 0, -depth / 2);
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.6, (p.getY(i) + p.getZ(i)) * 1.5);
  return g;
}

// ---------------------------------------------------------------- track & island

/** Closed delivery track looping in front of and behind the central mound. */
export function createTrackCurve(layoutName = "desktop") {
  const L = POCKET_LAYOUTS[layoutName] || POCKET_LAYOUTS.desktop;
  const [rx, rz] = L.track;
  const pts = [];
  const N = 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU;
    // superellipse-ish with a gentle meander
    const c = Math.cos(a), s = Math.sin(a);
    const k = 0.86;
    const x = Math.sign(c) * Math.pow(Math.abs(c), k) * rx;
    const z = Math.sign(s) * Math.pow(Math.abs(s), k) * rz;
    const w = 1 + 0.035 * Math.sin(a * 3 + 0.6) + 0.02 * Math.cos(a * 2);
    pts.push(new THREE.Vector3(x * w, 0, z * w + L.trackZ));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, "centripetal");
  curve.arcLengthDivisions = 600;
  return curve;
}

/** Map the outpost's shared loop phase (radians; FRONT = PI/2) onto the track. */
export function trackParam(t) {
  const u = (t / TAU) % 1;
  return u < 0 ? u + 1 : u;
}

export function sampleTrack(curve, t) {
  const u = trackParam(t);
  const p = curve.getPointAt(u);
  const tan = curve.getTangentAt(u);
  return { position: p, heading: Math.atan2(-tan.z, tan.x), tangent: tan, u };
}

function makeTrackField(curve) {
  const pts = curve.getSpacedPoints(240);
  return (x, z) => {
    let best = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i].x - x, dz = pts[i].z - z;
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };
}

function islandShape(L) {
  const [ix, iz] = L.island;
  const edge = (a) => 1 + 0.035 * Math.sin(a * 3 + 1.1) + 0.03 * Math.sin(a * 5 + 0.3) + 0.018 * Math.sin(a * 9);
  const inside = (x, z) => {
    const nx = x / ix, nz = (z - L.trackZ) / iz;
    const a = Math.atan2(nz, nx);
    return Math.hypot(nx, nz) / edge(a);
  };
  return { edge, inside };
}

function buildIsland(M, L, curve) {
  const group = new THREE.Group();
  group.name = "floating-island";
  const field = makeTrackField(curve);
  const shape = islandShape(L);
  const [ix, iz] = L.island;
  const half = L.trackW / 2;
  const heightAt = (x, z) => {
    const d = field(x, z);
    const e = shape.inside(x, z);
    let h = 0.22 * (fbm(x * 0.45 + 7, z * 0.45 + 3) - 0.35) + 0.12;
    h *= smooth(half * 0.85, half * 1.9, d);
    h -= smooth(0.86, 1.0, e) * 0.35;
    return h;
  };
  // top surface as a polar grid
  const R = 46, S = 128;
  const pos = [], col = [], uv = [], idx = [];
  for (let i = 0; i <= R; i++) {
    for (let j = 0; j <= S; j++) {
      const a = (j / S) * TAU;
      const f = Math.pow(i / R, 0.92);
      const e = shape.edge(a) * f;
      const x = Math.cos(a) * ix * e, z = Math.sin(a) * iz * e + L.trackZ;
      const y = heightAt(x, z);
      pos.push(x, y, z);
      uv.push(x * 0.7, z * 0.7);
      const n = fbm(x * 0.9, z * 0.9);
      const d = field(x, z);
      let c = mix(0x4f6a22, 0x9aaa3c, n * 1.4 - 0.15);
      if (noise(x * 3.1, z * 3.1) > 0.72) c.lerp(_c2.set(0xb8b850), 0.45);
      c.lerp(_c2.set(0xa88a42), (1 - smooth(half, half * 1.7, d)) * 0.35);
      c.lerp(_c2.set(0x3f541d), smooth(0.9, 1, f) * 0.5);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) {
    const a = i * (S + 1) + j, b = a + S + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  top.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  top.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  top.setIndex(idx);
  top.computeVertexNormals();
  if (top.attributes.normal.getY(200) < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; top.setIndex(idx); top.computeVertexNormals(); }
  const topMesh = mesh(top, M.moss);
  topMesh.castShadow = false;
  topMesh.name = "island-top";
  group.add(topMesh);

  // tapered earth & stone underside
  const depth = Math.min(ix, iz) * 0.34;
  const U = 16;
  const up = [], uc = [], uu = [], ui = [];
  for (let i = 0; i <= U; i++) {
    const t = i / U;
    for (let j = 0; j <= S; j++) {
      const a = (j / S) * TAU;
      const e0 = shape.edge(a);
      const rimY = heightAt(Math.cos(a) * ix * e0, Math.sin(a) * iz * e0 + L.trackZ);
      const taper = t === 0 ? 1 : Math.max(0.001, (1 - Math.pow(t, 2.2)) * (1 - 0.12 * t));
      const bulge = i > 0 && i < U ? 1 + 0.08 * (noise(Math.cos(a) * 4 + t * 3, Math.sin(a) * 4 + t * 5) - 0.5) * 2 : 1;
      const f = t === 0 ? 1 : (i === 1 ? 1.015 : taper) * bulge;
      const x = Math.cos(a) * ix * e0 * f, z = Math.sin(a) * iz * e0 * f + L.trackZ;
      const y = i === 0 ? rimY : lerp(rimY, -depth, Math.pow(t, 0.9));
      up.push(x, y, z);
      uu.push(j / S * 12, t * 2);
      const n = noise(Math.cos(a) * 6 + 2, Math.sin(a) * 6 + t * 6);
      let c = mix(0x8e6640, 0x4a3220, t * 1.05 + (n - 0.5) * 0.5);
      if (n > 0.62) c.lerp(_c2.set(0x8a7a66), 0.6);
      const drip = 0.1 + 0.14 * noise(Math.cos(a) * 8, Math.sin(a) * 8);
      c = mix(0x56701f, c.getHex(), smooth(drip * 0.4, drip + 0.06, t));
      uc.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < U; i++) for (let j = 0; j < S; j++) {
    const a = i * (S + 1) + j, b = a + S + 1;
    ui.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const under = new THREE.BufferGeometry();
  under.setAttribute("position", new THREE.Float32BufferAttribute(up, 3));
  under.setAttribute("color", new THREE.Float32BufferAttribute(uc, 3));
  under.setAttribute("uv", new THREE.Float32BufferAttribute(uu, 2));
  under.setIndex(ui);
  under.computeVertexNormals();
  const k = (S + 1) * 4;
  if (under.attributes.normal.getX(k) < 0) { for (let i = 0; i < ui.length; i += 3) [ui[i + 1], ui[i + 2]] = [ui[i + 2], ui[i + 1]]; under.setIndex(ui); under.computeVertexNormals(); }
  const underMat = M.stone.clone();
  underMat.emissive = new THREE.Color(0x2a1a0c);
  underMat.emissiveIntensity = 0.6;
  const underMesh = mesh(under, underMat);
  underMesh.name = "island-underside";
  group.add(underMesh);

  // golden dirt track ribbon with wheel ruts
  const TS = 320, TW = 14;
  const tp = [], tc = [], tu = [], ti = [];
  for (let i = 0; i <= TS; i++) {
    const u = (i % TS) / TS;
    const c = curve.getPointAt(u);
    const tg = curve.getTangentAt(u);
    const nx = -tg.z, nz = tg.x;
    for (let j = 0; j <= TW; j++) {
      const s = (j / TW) * 2 - 1;
      const wob = 1 + 0.06 * Math.sin(u * TAU * 7 + s) + 0.04 * Math.sin(u * TAU * 13);
      const off = s * half * wob;
      const x = c.x + nx * off, z = c.z + nz * off;
      const rut = Math.exp(-Math.pow((Math.abs(s) - 0.36) / 0.09, 2));
      const crown = (1 - s * s) * 0.035;
      const y = 0.03 + crown - rut * 0.018 - smooth(0.8, 1, Math.abs(s)) * 0.03;
      tp.push(x, y, z);
      tu.push(u * 0 + (i / TS) * curve.getLength() * 0.5, s * 0.6);
      const n = noise(x * 2.2, z * 2.2);
      let cc = mix(0xe2b56a, 0xc9944a, n);
      cc.lerp(_c2.set(0xa87a3a), rut * 0.55);
      cc.lerp(_c2.set(0xf0cc84), (1 - Math.abs(s)) * 0.25);
      cc.lerp(_c2.set(0x8d7a34), smooth(0.7, 1, Math.abs(s)) * 0.8);
      tc.push(cc.r, cc.g, cc.b);
    }
  }
  for (let i = 0; i < TS; i++) for (let j = 0; j < TW; j++) {
    const a = i * (TW + 1) + j, b = a + TW + 1;
    ti.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const tr = new THREE.BufferGeometry();
  tr.setAttribute("position", new THREE.Float32BufferAttribute(tp, 3));
  tr.setAttribute("color", new THREE.Float32BufferAttribute(tc, 3));
  tr.setAttribute("uv", new THREE.Float32BufferAttribute(tu, 2));
  tr.setIndex(ti);
  tr.computeVertexNormals();
  if (tr.attributes.normal.getY(7) < 0) { for (let i = 0; i < ti.length; i += 3) [ti[i + 1], ti[i + 2]] = [ti[i + 2], ti[i + 1]]; tr.setIndex(ti); tr.computeVertexNormals(); }
  const trackMesh = mesh(tr, M.dirt);
  trackMesh.name = "delivery-track";
  trackMesh.castShadow = false;
  group.add(trackMesh);

  return { group, heightAt, field, inside: shape.inside, trackMesh };
}

// ---------------------------------------------------------------- foliage helpers

function grassGeometry() {
  const pos = [], col = [], idx = [];
  const r = rng(11);
  for (let b = 0; b < 5; b++) {
    const a = r() * TAU, off = r() * 0.08, h = 0.18 + r() * 0.16;
    const ox = Math.cos(a) * off, oz = Math.sin(a) * off;
    const px = -Math.sin(a) * 0.025, pz = Math.cos(a) * 0.025;
    const base = pos.length / 3;
    pos.push(ox - px, 0, oz - pz, ox + px, 0, oz + pz, ox + Math.cos(a) * 0.07, h, oz + Math.sin(a) * 0.07);
    const c0 = new THREE.Color(0x58721f), c1 = new THREE.Color(0xc2c862);
    col.push(c0.r, c0.g, c0.b, c0.r, c0.g, c0.b, c1.r, c1.g, c1.b);
    idx.push(base, base + 1, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // upward-ish normals so blades light softly
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.3, 1, n.getZ(i) * 0.3);
  return g;
}

function fernGeometry() {
  const b = new Batch();
  const key = { name: "fern" };
  for (let f = 0; f < 7; f++) {
    const a = (f / 7) * TAU + (f % 2) * 0.2;
    const len = 0.55 + (f % 3) * 0.12;
    const pos = [], idx = [];
    for (let k = 1; k <= 7; k++) {
      const t = k / 8;
      const cx = Math.cos(a) * t * len, cz = Math.sin(a) * t * len;
      const cy = Math.sin(t * Math.PI * 0.85) * len * 0.55 + 0.04;
      const w = (1 - t * 0.8) * 0.17;
      for (const sd of [-1, 1]) {
        const base = pos.length / 3;
        const sx = -Math.sin(a) * sd, sz = Math.cos(a) * sd;
        pos.push(cx, cy, cz, cx + Math.cos(a) * 0.06, cy, cz + Math.sin(a) * 0.06, cx + sx * w + Math.cos(a) * 0.09, cy - 0.03, cz + sz * w + Math.sin(a) * 0.09);
        idx.push(base, base + 1, base + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    b.add(key, g, { color: (x, y, z) => mix(0x3d5e1c, 0xa3b84a, Math.hypot(x, z) / len) });
  }
  const out = mergeGeos(b.parts.get(key));
  const n = out.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return out;
}

function instanced(geo, mat, items, { cast = false, color = null } = {}) {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const c = new THREE.Color();
  items.forEach((it, i) => {
    q.setFromEuler(e.set(it.rx || 0, it.ry || 0, it.rz || 0));
    const sc = it.s ?? 1;
    if (Array.isArray(sc)) s.set(...sc); else s.setScalar(sc);
    m4.compose(v.set(it.x, it.y, it.z), q, s);
    im.setMatrixAt(i, m4);
    if (color || it.c !== undefined) im.setColorAt(i, c.set(it.c ?? color));
  });
  im.count = items.length;
  im.castShadow = cast;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/** Decorative toadstools built from Mushroom's own ribbon-engine mushroom cap. */
let capDefs = null;
let toadGeo = null;
export function buildRibbonToadstool(M, scale = 0.5) {
  if (toadGeo) {
    const g = new THREE.Group();
    g.name = "ribbon-toadstool";
    const m = new THREE.Mesh(toadGeo, M.matte);
    m.castShadow = true; m.receiveShadow = true;
    m.userData.ribbonId = "toadstool";
    g.add(m);
    g.scale.setScalar(scale);
    return g;
  }
  if (!capDefs) capDefs = getAnatomicalRibbonDefs().filter((d) => d.parentSegment === "capAnchor" && d.kind === "lathe").map((d) => ({ ...d, radialSegments: 16, segments: 6 }));
  const g = new THREE.Group();
  g.name = "ribbon-toadstool";
  const batch = new Batch();
  for (const d of capDefs) {
    const src = buildRibbonMesh(THREE, d, M.ribbonLibrary);
    src.updateMatrix();
    const mm = new THREE.Matrix4().makeTranslation(0, 0.55, 0).multiply(src.matrix);
    batch.add(M.matte, src.geometry, { m: mm, color: src.material.color.clone() });
  }
  batch.add(M.matte, lathe([[0.001, 0], [0.16, 0.02], [0.13, 0.2], [0.11, 0.5], [0.12, 0.8], [0.001, 0.82]], 16, 12), { color: MATERIAL_PRESETS.stemSkin.color });
  batch.build(g, { cast: true, receive: true });
  toadGeo = g.children[0].geometry;
  g.children[0].userData.ribbonId = "toadstool";
  g.scale.setScalar(scale);
  return g;
}

/** A loose cluster of leaves used for instanced canopy and shrub clumps. */
function leafTexture() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    // cellular leaf dabs
    const cells = 8;
    const cx = u * cells, cy = v * cells;
    let best = 1;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const ix = Math.floor(cx) + ox, iy = Math.floor(cy) + oy;
      const wx = (ix + cells) % cells, wy = (iy + cells) % cells;
      const px = ix + hash(wx, wy), py = iy + hash(wy + 9, wx + 3);
      const ang = hash(wx + 1, wy + 7) * TAU;
      const dx = cx - px, dy = cy - py;
      const lx = dx * Math.cos(ang) + dy * Math.sin(ang), ly = -dx * Math.sin(ang) + dy * Math.cos(ang);
      best = Math.min(best, Math.hypot(lx * 0.8, ly * 1.6));
    }
    const val = clamp01(1.05 - best * 0.9) * 0.55 + 0.45 + (noise(u * 4, v * 4, 4) - 0.5) * 0.15;
    const c = Math.round(clamp01(val) * 255);
    const i = (y * size + x) * 4;
    data[i] = c; data[i + 1] = c; data[i + 2] = c; data[i + 3] = 255;
  }
  const tx = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.magFilter = THREE.LinearFilter; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.generateMipmaps = true;
  tx.colorSpace = THREE.SRGBColorSpace; tx.needsUpdate = true;
  return tx;
}
function leafClusterGeometry() {
  const b = new Batch();
  const key = { name: "leaf" };
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = noise3(v.x * 3 + 1, v.y * 3, v.z * 3 + 2);
    const lobe = Math.abs(Math.sin(v.x * 7 + v.y * 5) * Math.cos(v.z * 7 - v.y * 3));
    v.multiplyScalar(0.78 + (n - 0.5) * 0.7 + lobe * 0.18);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  b.add(key, weld(g, 1), { color: (x, y) => mix(0x9a9a8a, 0xffffff, y + 0.6) });
  return mergeGeos(b.parts.get(key));
}
// ---------------------------------------------------------------- trees

function buildTree(M, batch, canopy, x, y, z, h, lean, seed, scale = h) {
  const r = rng(seed);
  const trunkR = 0.45 * scale / 6.2;
  const pts = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    pts.push([x + lean * t * t * h * 0.25 + Math.sin(t * 5 + seed) * 0.12, y - 0.2 + t * h, z + Math.cos(t * 4 + seed) * 0.15]);
  }
  const barkCol = (px, py, pz) => {
    const n = noise(px * 3 + pz * 2, py * 2.5 + seed);
    const mossy = smooth(0.45, 0.75, n) * (1 - smooth(h * 0.1, h * 0.7, py - y));
    return mix(mix(0x6e4a2c, 0x9a7148, n).getHex(), 0x6f8a2a, clamp01(mossy * 1.4 + (py - y < 0.5 ? 0.4 : 0)));
  };
  batch.add(M.bark, taperTube(pts, (t) => trunkR * (1.15 - t * 0.7) * (1 + 0.9 * Math.exp(-t * 12)), 0, { seg: 20, rad: 12, wobble: 0.12, seed, twist: 1.4 }), { color: barkCol });
  // roots
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + r() * 0.5;
    const len = trunkR * (2.4 + r());
    batch.add(M.bark, taperTube([[x, y + trunkR * 1.2, z], [x + Math.cos(a) * trunkR * 1.4, y + 0.15, z + Math.sin(a) * trunkR * 1.4], [x + Math.cos(a) * len, y - 0.12, z + Math.sin(a) * len]], trunkR * 0.45, 0.03, { seg: 8, rad: 7 }), { color: barkCol });
  }
  // branches & canopy clumps
  const top = pts[5];
  const K = scale / 6;
  const clumps = [[top[0], top[1] + 0.1, top[2], 1.05 * K]];
  for (let i = 0; i < 4; i++) {
    const t = 0.55 + i * 0.1;
    const base = pts[Math.min(4, Math.floor(t * 5))];
    const a = r() * TAU;
    const dirx = i === 0 ? lean : i === 1 ? -lean * 0.5 : Math.cos(a) * 0.5 + lean * 0.5;
    const dirz = i === 0 ? 0.3 : Math.sin(a);
    const len = (1.0 + r() * 0.5) * K;
    const end = [base[0] + dirx * len * 0.7, Math.min(top[1], base[1] + len * 0.8), base[2] + dirz * len * 0.5];
    batch.add(M.bark, taperTube([base, [lerp(base[0], end[0], 0.5), lerp(base[1], end[1], 0.35), lerp(base[2], end[2], 0.5)], end], trunkR * 0.42, trunkR * 0.12, { seg: 8, rad: 7, wobble: 0.08, seed: i }), { color: barkCol });
    clumps.push([end[0], end[1] + 0.1, end[2], (0.75 + r() * 0.25) * K]);
  }
  for (const [cx, cy, cz, cr] of clumps) {
    const count = 30;
    for (let i = 0; i < count; i++) {
      const a = r() * TAU, rr = Math.cbrt(r()) * cr;
      const dy = (r() - 0.45) * cr * 0.9;
      const lit = clamp01(0.4 + (dy / cr) * 0.9 + (r() - 0.5) * 0.5 - (Math.cos(a) * rr) / cr * 0.15);
      const s = cr * (0.25 + r() * 0.14);
      canopy.push({ x: cx + Math.cos(a) * rr, y: cy + dy, z: cz + Math.sin(a) * rr * 0.8, s: [s, s * 0.8, s], ry: r() * TAU, rx: r(), c: mix(0x3a5c1c, 0xb2bc50, lit) });
    }
  }
  return clumps;
}

// ---------------------------------------------------------------- mound

function buildMound(M, batch, L, moss) {
  const [mx, mz, mh] = L.mound;
  const r = rng(77);
  const dome = new THREE.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI / 2);
  const p = dome.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + (noise3(x * 2, y * 2, z * 2) - 0.5) * 0.18;
    p.setXYZ(i, x * mx * n, y * mh * n - 0.1, z * mz * n);
  }
  dome.computeVertexNormals();
  const uv = dome.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * 2);
  batch.add(M.moss, dome, { p: [0, 0, L.trackZ], color: (x, y, z) => mix(0x3e5a1a, 0x7f942e, fbm(x * 1.5 + 3, z * 1.5 + y)) });
  const rocks = [0, 1, 2, 3, 4].map((i) => blob(1, 2, 0.28, i + 3));
  const surf = (a, v) => {
    const rad = Math.cos(v * Math.PI / 2);
    return [Math.cos(a) * rad * mx, Math.sin(v * Math.PI / 2) * mh - 0.1, Math.sin(a) * rad * mz + L.trackZ];
  };
  const levels = [[0.04, 20], [0.16, 18], [0.28, 15], [0.4, 12], [0.52, 9], [0.64, 6], [0.76, 3]];
  const scaleK = (mx + mz) / 4.4;
  for (const [v, n0] of levels) {
    const n = Math.max(3, Math.round(n0 * Math.max(0.55, scaleK)));
    for (let i = 0; i < n; i++) {
      const a = ((i + r() * 0.6) / n) * TAU + v * 3;
      const [x, y, z] = surf(a, v + (r() - 0.5) * 0.06);
      const s = (0.36 + r() * 0.16) * Math.max(0.7, scaleK) * (1 - v * 0.35);
      const tone = r();
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 0.4, r() * TAU, r() * 0.3));
      batch.add(M.stone, rocks[i % 5], {
        p: [x, y + s * 0.1, z], q, s: [s * 1.15, s * 0.75, s],
        color: (px, py, pz, ny) => {
          const st = mix(0x5e5546, 0x9a8a70, tone * 0.55 + noise(px * 3 + i, pz * 3) * 0.45 + py * 0.15);
          const mm = smooth(0.3, 0.8, ny + (noise(px * 4 + i, pz * 4) - 0.5) * 0.9);
          return st.lerp(mix(0x4e6c1c, 0x8aa034, noise(px * 2, pz * 2 + i)), mm * 0.95);
        },
      });
    }
  }
  for (let i = 0; i < 90; i++) {
    const a = r() * TAU, v = r() * 0.9;
    const [x, y, z] = surf(a, v);
    moss.push({ x, y: y + 0.12, z, s: [0.14 + r() * 0.1, 0.08, 0.14 + r() * 0.1], c: mix(0x4f6e1e, 0x93a43c, r()), ry: r() * 3 });
  }
}

// ---------------------------------------------------------------- noticeboard

export function boardMetrics(layoutName = "desktop") {
  const L = POCKET_LAYOUTS[layoutName] || POCKET_LAYOUTS.desktop;
  const F = FORM_RECTS[layoutName] || FORM_RECTS.desktop;
  const formW = L.formW;
  const formH = formW * (F.h / (F.w * F.aspect));
  const pad = layoutName === "mobile" ? 0.12 : 0.38;
  const faceW = formW + pad * 2;
  const faceH = formH + pad * 1.6;
  const faceY = L.boardBottom + faceH / 2 + 0.3;
  return { formW, formH, faceW, faceH, faceY, faceX: 0, faceZ: 0, postX: faceW / 2 + (layoutName === "mobile" ? 0.16 : 0.3) };
}

function parchmentTexture() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const e = Math.min(u, 1 - u, v, 1 - v);
    const vig = smooth(0, 0.16, e);
    const n = fbm(u * 8, v * 8) - 0.5;
    const r = lerp(222, 252, vig) + n * 14, g = lerp(190, 234, vig) + n * 14, b = lerp(136, 198, vig) + n * 12;
    const i = (y * size + x) * 4;
    const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
    data[i] = byte(r); data[i + 1] = byte(g); data[i + 2] = byte(b); data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function buildNoticeboard(M, layoutName = "desktop") {
  const L = POCKET_LAYOUTS[layoutName];
  const B = boardMetrics(layoutName);
  const g = new THREE.Group();
  g.name = "noticeboard";
  const b = new Batch();
  const r = rng(5);
  const k = layoutName === "mobile" ? 0.72 : 1;
  const wood = (x, y, z) => mix(0x7a5030, 0xa47a4c, noise(x * 1.3 + z, y * 1.7));
  const woodDark = (x, y, z) => mix(0x5a3b22, 0x7c5836, noise(x * 2, y * 2 + z));
  const top = B.faceY + B.faceH / 2, bot = B.faceY - B.faceH / 2;
  const beam = 0.3 * k;
  const sideT = (layoutName === "mobile" ? 0.24 : 0.46);
  // backing planks
  for (let i = 0; i < 6; i++) {
    const ph = (B.faceH + beam * 2) / 6;
    b.box(M.wood, B.faceW + sideT * 2, ph - 0.01, 0.18, [0, bot - beam + ph * (i + 0.5), -0.2], woodDark);
  }
  b.box(M.wood, B.faceW + sideT * 2 + (layoutName === "mobile" ? 0.1 : 0.35), beam, 0.42 * k + 0.08, [0, bot - beam / 2 + 0.04, 0.02], wood);
  b.box(M.wood, B.faceW + sideT * 2 + 0.2 * k, beam, 0.4 * k + 0.08, [0, top + beam / 2 - 0.04, 0.02], wood);
  for (const sd of [-1, 1]) b.box(M.wood, sideT, B.faceH + beam * 2, 0.4 * k + 0.06, [sd * (B.faceW / 2 + sideT / 2 - 0.03), B.faceY, 0.02], wood);
  // two stout posts
  const postX = Math.min(B.faceW * 0.3, L.mound[0] * (layoutName === "mobile" ? 0.55 : 0.8));
  for (const sd of [-1, 1]) {
    b.add(M.wood, taperTube([[sd * postX, -0.2, -0.05], [sd * postX + 0.02, bot * 0.5, -0.05], [sd * postX, bot, -0.05]], 0.3 * k, 0.27 * k, { seg: 6, rad: 12, wobble: 0.05, seed: sd }), { color: wood });
  }
  // gable & pitched roof
  const halfW = B.faceW / 2 + sideT + (layoutName === "mobile" ? 0.08 : 0.55);
  const eaveY = top + 0.05 * k;
  const rise = halfW * (layoutName === "mobile" ? 0.36 : 0.3);
  const peakY = eaveY + rise;
  const gw = B.faceW / 2 + sideT * 0.6;
  const gable = new THREE.Shape();
  gable.moveTo(-gw, top + 0.1);
  gable.lineTo(-gw, eaveY + rise * (1 - gw / halfW));
  gable.lineTo(0, peakY - 0.1);
  gable.lineTo(gw, eaveY + rise * (1 - gw / halfW));
  gable.lineTo(gw, top + 0.1);
  gable.closePath();
  b.add(M.wood, extrude(gable, 0.16, 0.01), { p: [0, 0, -0.22], color: woodDark });
  b.box(M.wood, 0.22 * k, peakY - top - 0.2, 0.2, [0, (peakY + top) / 2 - 0.05, -0.02], wood);
  for (const sd of [-1, 1]) {
    b.box(M.wood, rise * 0.9, 0.16 * k, 0.16, [sd * rise * 0.45, top + rise * 0.35, -0.04], woodDark, [0, 0, sd * 0.7]);
  }
  const slope = Math.atan2(rise, halfW);
  const slen = Math.hypot(rise, halfW);
  const roofD = 1.1 * k;
  const roofMoss = [];
  for (const sd of [-1, 1]) {
    const cx = (sd * halfW) / 2, cy = (eaveY + peakY) / 2;
    const rot = -sd * slope;
    b.box(M.wood, slen + 0.2, 0.2 * k + 0.04, roofD, [cx, cy, -0.15], wood, [0, 0, rot]);
    // front fascia
    b.box(M.wood, slen + 0.25, 0.24 * k, 0.12, [cx, cy - 0.02, roofD / 2 - 0.12], woodDark, [0, 0, rot]);
    // shingles
    const rows = 4, cols = Math.round(slen / (0.5 * k));
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const t = (j + 0.5 + (i % 2) * 0.4) / cols;
      const sx = sd * t * halfW, sy = peakY - t * rise + 0.14;
      b.box(M.wood, (slen / cols) * 0.92, 0.07, roofD / rows, [sx, sy, -0.15 - roofD / 2 + (i + 0.5) * (roofD / rows)], mix(0x7a4e2c, 0xa87544, r()), [0, 0, rot]);
    }
    // lush moss blanket
    const n = Math.round(slen * 14);
    for (let i = 0; i < n; i++) {
      const t = r();
      for (let q2 = 0; q2 < 3; q2++) {
        const zz = -0.15 + (r() - 0.5) * roofD * 1.05;
        const nx = sd * Math.sin(slope), ny = Math.cos(slope);
        const s = (0.07 + r() * 0.09) * k;
        roofMoss.push({ x: sd * t * halfW + nx * 0.22, y: peakY - t * rise + ny * 0.25 + r() * 0.05, z: zz, s: [s * 1.4, s * 0.75, s], ry: r() * 3, rz: rot, c: mix(0x4a6a1c, 0xa4b444, r() * 0.85 + (sd < 0 ? 0.15 : 0)) });
      }
    }
    b.add(M.moss, roundedBox(slen, 0.18 * k, roofD * 0.95, 0.08), { p: [cx + sd * Math.sin(slope) * 0.17, cy + Math.cos(slope) * 0.17, -0.15], r: [0, 0, rot], color: (x, y, z) => mix(0x4f6c1e, 0x9eae3e, noise(x * 3, z * 3)) });
  }
  b.build(g);
  const mossI = instanced(blob(1, 0, 0.3, 9), M.foliage, roofMoss, { cast: false });
  mossI.name = "roof-moss";
  g.add(mossI);

  // parchment face (kept readable under the HTML form)
  const ptex = parchmentTexture();
  const shape = new THREE.Shape();
  const hw = B.faceW / 2, hh = B.faceH / 2;
  const edgeN = 18;
  const outline = [];
  for (let i = 0; i <= edgeN; i++) outline.push([-hw + (i / edgeN) * B.faceW, hh + Math.sin(i * 2.1) * 0.015]);
  for (let i = 0; i <= edgeN; i++) outline.push([hw + Math.sin(i * 1.7) * 0.012, hh - (i / edgeN) * B.faceH]);
  for (let i = 0; i <= edgeN; i++) outline.push([hw - (i / edgeN) * B.faceW, -hh + Math.sin(i * 1.3) * 0.015]);
  for (let i = 0; i <= edgeN; i++) outline.push([-hw + Math.sin(i * 2.3) * 0.012, -hh + (i / edgeN) * B.faceH]);
  shape.moveTo(...outline[0]);
  for (const o of outline.slice(1)) shape.lineTo(...o);
  const pg = new THREE.ShapeGeometry(shape);
  const pp = pg.attributes.position, puv = pg.attributes.uv;
  for (let i = 0; i < pp.count; i++) puv.setXY(i, (pp.getX(i) + hw) / B.faceW, (pp.getY(i) + hh) / B.faceH);
  const pmat = new THREE.MeshStandardMaterial({ map: ptex, emissive: 0xffffff, emissiveMap: ptex, emissiveIntensity: 0.6, roughness: 1, color: 0xb8a07a });
  const face = new THREE.Mesh(pg, pmat);
  face.name = "parchment-face";
  face.position.set(B.faceX, B.faceY, B.faceZ);
  g.add(face);

  // fluttering notices on the side beams
  const notices = [];
  const noteMat = new THREE.MeshStandardMaterial({ color: 0xe8d2a4, roughness: 1, side: THREE.DoubleSide, emissive: 0x3a2810, emissiveIntensity: 0.5 });
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x9c8058 });
  const per = layoutName === "mobile" ? 3 : 4;
  const spots = [];
  for (const sd of [-1, 1]) {
    for (let i = 0; i < per; i++) spots.push([sd * (B.faceW / 2 + sideT * 0.5), top - 0.15 * k - (i / per) * (B.faceH - 0.4), 0.3 * k + 0.06]);
    spots.push([sd * (B.faceW * 0.32), top + beam * 0.95, 0.32 * k + 0.06]);
  }
  spots.forEach(([x, y, z], i) => {
    const piv = new THREE.Group();
    piv.position.set(x, y, z);
    const w = (0.32 + r() * 0.06) * k, h = (0.42 + r() * 0.1) * k;
    const geo = new THREE.PlaneGeometry(w, h, 2, 4);
    geo.translate(0, -h / 2, 0);
    const n = new THREE.Mesh(geo, noteMat);
    n.castShadow = true;
    for (let l = 0; l < 3; l++) {
      const ln = new THREE.Mesh(new THREE.PlaneGeometry(w * (l === 2 ? 0.4 : 0.65), 0.018 * k), lineMat);
      ln.position.set(0, -h * (0.35 + l * 0.17), 0.004);
      n.add(ln);
    }
    const pin = new THREE.Mesh(sphere(0.035 * k, 8, 6), M.wax);
    pin.position.set(0, -0.04 * k, 0.03);
    piv.add(n, pin);
    piv.rotation.z = (r() - 0.5) * 0.35;
    g.add(piv);
    notices.push({ piv, phase: i * 1.3, base: piv.rotation.z });
  });
  g.userData = { metrics: B, notices, face, roofTop: peakY };
  return g;
}

// ---------------------------------------------------------------- mail

export function buildLetter(M, size = 0.3, gold = false) {
  const g = new THREE.Group();
  g.name = "wax-letter";
  const body = mesh(new THREE.BoxGeometry(size, size * 0.68, size * 0.07), M.paper);
  body.castShadow = false;
  g.add(body);
  const flap = new THREE.Shape();
  flap.moveTo(-size / 2, size * 0.34); flap.lineTo(size / 2, size * 0.34); flap.lineTo(0, -size * 0.04); flap.closePath();
  const fg = new THREE.ShapeGeometry(flap);
  for (const sd of [1, -1]) {
    const f = new THREE.Mesh(fg, M.flapMat || (M.flapMat = new THREE.MeshStandardMaterial({ color: 0xe4d2ac, roughness: 1, side: THREE.DoubleSide, emissive: 0x2a1c0a })));
    f.position.z = sd * size * 0.04;
    g.add(f);
    const w = new THREE.Mesh(sphere(size * 0.11, 10, 8), gold ? M.goldWax : M.wax);
    w.scale.z = 0.5;
    w.position.set(0, -size * 0.02, sd * size * 0.05);
    g.add(w);
  }
  return g;
}

function buildParcel(M, s = 0.28) {
  const g = new THREE.Group();
  g.name = "parcel";
  g.add(mesh(roundedBox(s, s * 0.8, s * 0.9, s * 0.1), M.kraft));
  g.add(mesh(new THREE.BoxGeometry(s * 1.04, s * 0.84, s * 0.08), M.twine));
  g.add(mesh(new THREE.BoxGeometry(s * 0.08, s * 0.84, s * 0.94), M.twine));
  g.add(mesh(new THREE.TorusGeometry(s * 0.12, s * 0.03, 6, 12), M.twine, [s * 0.1, s * 0.45, 0], 1, [0, 0, 0.5]));
  g.add(mesh(new THREE.TorusGeometry(s * 0.12, s * 0.03, 6, 12), M.twine, [-s * 0.1, s * 0.45, 0], 1, [0, 0, -0.5]));
  return g;
}

// ---------------------------------------------------------------- characters

function buildFace(M, parent, { y, z, spread = 0.11, eye = 0.055 }) {
  const face = new THREE.Group();
  face.name = "face";
  face.position.set(0, y, z);
  const eyes = [];
  for (const sd of [-1, 1]) {
    const e = new THREE.Group();
    e.position.set(sd * spread, 0, 0);
    e.rotation.y = sd * 0.35;
    const ball = mesh(sphere(eye, 16, 12), M.eye, [0, 0, 0], [1, 1.22, 0.55]);
    ball.castShadow = false;
    const hl = new THREE.Mesh(sphere(eye * 0.32, 8, 6), M.catchlight);
    hl.position.set(-eye * 0.3, eye * 0.42, eye * 0.5);
    const hl2 = new THREE.Mesh(sphere(eye * 0.14, 6, 4), M.catchlight);
    hl2.position.set(eye * 0.3, -eye * 0.35, eye * 0.5);
    e.add(ball, hl, hl2);
    face.add(e);
    eyes.push(e);
    const blush = new THREE.Mesh(sphere(eye * 0.95, 12, 8), M.blush);
    blush.scale.set(1.2, 0.7, 0.3);
    blush.position.set(sd * (spread + eye * 0.95), -eye * 1.35, -eye * 0.35);
    blush.rotation.y = sd * 0.6;
    face.add(blush);
  }
  const smile = buildRibbonMesh(THREE, { id: "pocket-smile", kind: "sweep", path: "M -0.05 0 Q 0 -0.045 0.05 0", width: [0.014, 0.024, 0.014], thickness: 0.02, crossSection: "tubular", segments: 10, material: M.smile });
  smile.position.set(0, -eye * 1.2, eye * 0.2);
  smile.castShadow = false;
  face.add(smile);
  const laugh = new THREE.Mesh(sphere(0.04, 12, 8, 0, TAU), M.laughMat || (M.laughMat = new THREE.MeshStandardMaterial({ color: 0x6e2416, roughness: 0.6 })));
  laugh.scale.set(1.1, 0.8, 0.4);
  laugh.position.set(0, -eye * 1.5, eye * 0.15);
  laugh.visible = false;
  face.add(laugh);
  parent.add(face);
  return { face, eyes, smile, laugh };
}

function buildArm(M, parent, side, x, y, color) {
  const piv = new THREE.Group();
  piv.position.set(side * x, y, 0.02);
  const geo = new THREE.CapsuleGeometry(0.05, 0.12, 6, 10);
  geo.translate(0, -0.08, 0);
  paint(geo, color);
  const a = mesh(geo, M.skin);
  piv.add(a);
  piv.rotation.z = side * 0.45;
  parent.add(piv);
  return piv;
}

function finishCharacter(root, name, extra) {
  root.name = name;
  root.userData = { ...extra, name };
  return root;
}

export function buildPip(M) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  // continuous chanterelle: plump stem flaring into a fluted funnel
  const prof = [[0.001, 0.0], [0.14, 0.02], [0.2, 0.12], [0.21, 0.28], [0.2, 0.4], [0.22, 0.5], [0.25, 0.6], [0.32, 0.7], [0.42, 0.78], [0.47, 0.84], [0.44, 0.89], [0.3, 0.88], [0.15, 0.84], [0.001, 0.83]];
  const geo = lathe(prof, 72, 44);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  const ridges = 18;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(x, z), rad = Math.hypot(x, z);
    const flute = smooth(0.52, 0.84, y);
    const wave = Math.sin(a * 5 + 0.6) * 0.5 + Math.sin(a * 3 + 1.7) * 0.35;
    const under = uv.getY(i) < 0.72 ? smooth(0.5, 0.7, y) : 0;
    const ridge = Math.pow(Math.abs(Math.sin(a * ridges)), 2) * 0.018 * under;
    const nr = rad * (1 + wave * 0.1 * flute) + ridge;
    const ny = y + wave * 0.045 * flute - Math.sin(a * ridges) * 0.006 * under;
    p.setXYZ(i, Math.sin(a) * nr, ny, Math.cos(a) * nr);
  }
  geo.computeVertexNormals();
  paint(geo, (x, y, z, ny, i) => {
    const a = Math.atan2(x, z);
    const t = uv.getY(i);
    let c = mix(0xe8ad3e, 0xf4c65a, smooth(0.05, 0.5, y));
    c.lerp(_c2.set(0xf0a12c), smooth(0.55, 0.85, y));
    if (t < 0.72 && y > 0.5) c.lerp(_c2.set(0xc98220), (0.5 - 0.5 * Math.sin(a * ridges * 2)) * 0.35 * smooth(0.5, 0.65, y));
    if (t > 0.72) c.lerp(_c2.set(0xe39a26), 0.4);
    return c;
  });
  // widen the top slightly sideways like the illustration
  const cap = mesh(geo, M.skin, [0, 0, 0], [1.08, 1, 0.95]);
  cap.name = "chanterelle-body";
  body.add(cap);
  for (const sd of [-1, 1]) {
    const f = sphere(0.07, 12, 8); paint(f, 0xe0a23a);
    body.add(mesh(f, M.skin, [sd * 0.09, 0.03, 0.08], [1, 0.7, 1.2]));
  }
  const face = buildFace(M, body, { y: 0.45, z: 0.205, spread: 0.09, eye: 0.048 });
  const armL = buildArm(M, body, -1, 0.2, 0.32, 0xefb747);
  const armR = buildArm(M, body, 1, 0.2, 0.32, 0xefb747);
  // Pip's signature navy postie cap (part of his base character art)
  const hat = new THREE.Group();
  hat.name = "pip-postal-cap";
  hat.position.set(-0.02, 0.86, 0);
  hat.rotation.z = 0.08;
  hat.add(mesh(new THREE.CylinderGeometry(0.21, 0.2, 0.1, 32), M.navy, [0, 0.05, 0]));
  hat.add(mesh(new THREE.CylinderGeometry(0.27, 0.21, 0.09, 32), M.navy, [0, 0.14, 0], [1.05, 1, 1]));
  hat.add(mesh(new THREE.SphereGeometry(0.27, 32, 10, 0, TAU, 0, Math.PI / 2), M.navy, [0, 0.18, 0], [1.05, 0.25, 1]));
  hat.add(mesh(new THREE.CylinderGeometry(0.216, 0.208, 0.05, 32), M.black, [0, 0.04, 0]));
  hat.add(mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.025, 24, 1, false, -Math.PI / 2, Math.PI), M.black, [0, 0.01, 0.1], [1, 1, 1.1], [0.18, 0, 0]));
  hat.add(mesh(roundedBox(0.08, 0.07, 0.03, 0.01), M.brass, [0, 0.07, 0.215]));
  body.add(hat);
  return finishCharacter(root, "Pip", { body, armL, armR, ...face, height: 1.1 });
}

export function buildBramble(M) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const geo = lathe([[0.001, 0], [0.17, 0.02], [0.24, 0.14], [0.25, 0.3], [0.235, 0.45], [0.22, 0.56], [0.18, 0.66], [0.001, 0.7]], 48, 32);
  paint(geo, (x, y, z) => mix(MATERIAL_PRESETS.stemShade.color, MATERIAL_PRESETS.stemSkin.color, smooth(0, 0.35, y)).lerp(_c2.set(0xe8cfa8), 0.35));
  body.add(mesh(geo, M.skin));
  for (const sd of [-1, 1]) {
    const f = sphere(0.075, 12, 8); paint(f, MATERIAL_PRESETS.mittSkin.color);
    body.add(mesh(f, M.skin, [sd * 0.1, 0.03, 0.1], [1, 0.7, 1.2]));
  }
  // Chestnut dome cap built with the ribbon-engine cap builder, recoloured and broadened.
  const defs = getAnatomicalRibbonDefs();
  const dome = defs.find((d) => d.id === "cap-dome-main");
  const capGroup = new THREE.Group();
  capGroup.name = "bramble-cap";
  capGroup.position.set(0, 0.5, -0.02);
  capGroup.rotation.x = -0.18;
  const capDef = { ...dome, path: "M 0.46 0.06 C 0.53 0.1 0.5 0.24 0.39 0.33 C 0.27 0.42 0.12 0.45 0.012 0.46", radiusScaleX: 1.04, radiusScaleZ: 1, waveAmp: 0.012, thickness: 0.035 };
  const capGeo = buildLatheRibbonStrip(THREE, { ...capDef, radialSegments: 40, segments: 16 }).clone();
  paint(capGeo, (x, y, z) => mix(0xa5522a, 0x8a3f1e, smooth(0.1, 0.5, y) + (noise(x * 9 + 3, z * 9) - 0.5) * 0.6).lerp(_c2.set(0xc06a34), smooth(0.2, 0.08, y) * 0.5));
  capGroup.add(mesh(capGeo, M.skin));
  // ivory spots placed on the dome profile
  const prof = sampleSvgPath2D(capDef.path, 40);
  const r = rng(21);
  const sb = new Batch();
  for (let i = 0; i < 18; i++) {
    const t = 0.15 + ((i * 0.618) % 1) * 0.75;
    const idx = Math.floor(t * (prof.length - 2));
    const q0 = prof[idx], q1 = prof[idx + 1];
    const dr = q1.x - q0.x, dy = q1.y - q0.y;
    const a = i * 2.39996;
    const rad = q0.x + 0.02;
    const nrm = new THREE.Vector3(Math.sin(a) * dy * 1.04, -dr, Math.cos(a) * dy).normalize();
    if (nrm.y < -0.2) nrm.negate();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm);
    const s = 0.035 + r() * 0.03;
    sb.add(M.spot, sphere(1, 12, 8), { p: [Math.sin(a) * rad * 1.04, q0.y + nrm.y * 0.01, Math.cos(a) * rad], q, s: [s, s * 0.35, s * 0.85], color: 0xffffff });
  }
  sb.build(capGroup, { cast: false });
  // gills underside using Mushroom's painterly gill map
  const gg = new THREE.CircleGeometry(0.46, 48);
  gg.rotateX(Math.PI / 2);
  const gill = mesh(gg, M.gill, [0, 0.1, 0], [1.04, 1, 1]);
  capGroup.add(gill);
  const gib = new Batch();
  const ribKey = M.ribbonGill;
  const rib = buildRibbonMesh(THREE, { id: "bramble-gill", kind: "sweep", path: "M 0.16 0.14 Q 0.32 0.13 0.46 0.08", width: 0.014, thickness: 0.022, crossSection: "tubular", segments: 5, material: ribKey });
  for (let i = 0; i < 16; i++) gib.add(ribKey, rib.geometry, { r: [0, (i / 16) * TAU, 0] });
  gib.build(capGroup, { cast: false });
  body.add(capGroup);
  const face = buildFace(M, body, { y: 0.44, z: 0.225, spread: 0.095, eye: 0.05 });
  const armL = buildArm(M, body, -1, 0.23, 0.34, MATERIAL_PRESETS.stemSoft.color);
  const armR = buildArm(M, body, 1, 0.23, 0.34, MATERIAL_PRESETS.stemSoft.color);
  // Bramble's signature leather satchel (part of his base character art)
  const strap = mesh(new THREE.TorusGeometry(0.245, 0.022, 8, 40), M.leather, [0, 0.24, 0], [1, 1.05, 1], [Math.PI / 2 - 0.0, 0.55, 0]);
  strap.rotation.set(Math.PI / 2, 0, 0);
  strap.rotateOnWorldAxis(new THREE.Vector3(0, 0, 1), -0.6);
  const satchel = mesh(roundedBox(0.17, 0.14, 0.08, 0.03), M.leather, [-0.14, 0.15, 0.21], 1, [0, -0.5, 0.1]);
  const buckle = mesh(roundedBox(0.035, 0.03, 0.02, 0.005), M.brass, [-0.16, 0.14, 0.255], 1, [0, -0.5, 0]);
  body.add(strap, satchel, buckle);
  const held = buildLetter(M, 0.2);
  held.position.set(0, -0.2, 0.05);
  held.visible = false;
  armR.add(held);
  return finishCharacter(root, "Bramble", { body, armL, armR, ...face, held, height: 1.05 });
}

// ---------------------------------------------------------------- mail car

export const WHEEL_RADIUS = 0.27;
export function wheelSpin(distance, radius = WHEEL_RADIUS) {
  return -distance / radius;
}

function buildWheel(M) {
  const w = new THREE.Group();
  w.name = "wheel";
  const b = new Batch();
  const R = WHEEL_RADIUS;
  const dark = (x, y) => mix(0x5e3b22, 0x7d5433, noise(x * 8, y * 8));
  b.add(M.wood, new THREE.TorusGeometry(R - 0.045, 0.05, 10, 32), { s: [1, 1, 1.2], color: dark });
  b.add(M.matte, new THREE.TorusGeometry(R - 0.01, 0.022, 8, 32), { s: [1, 1, 1.8], color: 0x3a2a20 });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    b.add(M.wood, new THREE.CylinderGeometry(0.02, 0.025, R - 0.06, 6), { p: [Math.cos(a) * (R - 0.06) / 2, Math.sin(a) * (R - 0.06) / 2, 0], r: [0, 0, a - Math.PI / 2], color: 0xa87648 });
  }
  b.build(w);
  const hub = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 14), M.brass, [0, 0, 0], 1, [Math.PI / 2, 0, 0]);
  w.add(hub);
  return w;
}

function headlightConeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uI: { value: 0.5 }, uC: { value: new THREE.Color(0xffd48a) } },
    vertexShader: "varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }",
    fragmentShader: "uniform float uI; uniform vec3 uC; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float f=pow(vUv.y,1.6); float e=pow(abs(dot(normalize(vN),normalize(vV))),1.5); float a=f*e*uI*0.22; gl_FragColor=vec4(uC*a, a); }",
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide,
  });
}

/** Vintage wooden mail car. Faces +X; origin sits on the ground between the axles. */
export function buildMailCar(M) {
  const root = new THREE.Group();
  root.name = "mail-car";
  const chassis = new THREE.Group();
  chassis.name = "chassis";
  root.add(chassis);
  const b = new Batch();
  const W = 1.12; // body width
  const rear = -0.95;
  const wood = (x, y, z) => mix(0x6e4024, 0x945c34, noise(x * 3 + z * 2, y * 4));
  const light = (x, y, z) => mix(0x8c5a32, 0xb08048, noise(x * 4 + z, y * 5));
  const dark = (x, y, z) => mix(0x4e2f1a, 0x6e4426, noise(x * 3, y * 3 + z));
  const floorY = 0.32;
  // chassis rails and floor
  for (const sd of [-1, 1]) b.box(M.wood, 2.75, 0.1, 0.1, [-0.22, floorY - 0.06, sd * 0.36], dark);
  b.box(M.wood, 2.05, 0.07, W, [-0.6, floorY, 0], wood);
  const AX = [0.8, -1.15];
  // axles
  for (const x of AX) b.add(M.matte, new THREE.CylinderGeometry(0.03, 0.03, W + 0.24, 8), { p: [x, WHEEL_RADIUS, 0], r: [Math.PI / 2, 0, 0], color: 0x3b2a20 });
  // running boards
  for (const sd of [-1, 1]) b.box(M.wood, 1.3, 0.05, 0.16, [-0.18, 0.27, sd * (W / 2 + 0.1)], light);
  // fenders
  for (const x of AX) for (const sd of [-1, 1]) {
    const f = new THREE.TorusGeometry(WHEEL_RADIUS + 0.06, 0.035, 8, 20, Math.PI * 1.05);
    b.add(M.wood, f, { p: [x, WHEEL_RADIUS, sd * (W / 2 + 0.08)], s: [1, 1, 2.4], r: [0, 0, -0.08], color: wood });
  }
  // hood
  const hood = new THREE.Shape();
  hood.moveTo(0.42, floorY);
  hood.lineTo(1.12, floorY);
  hood.lineTo(1.12, 0.62);
  hood.quadraticCurveTo(1.1, 0.7, 0.95, 0.71);
  hood.lineTo(0.5, 0.74);
  hood.quadraticCurveTo(0.42, 0.72, 0.42, 0.62);
  hood.closePath();
  b.add(M.wood, extrude(hood, 0.62, 0.06), { color: wood });
  b.box(M.wood, 0.62, 0.03, 0.05, [0.75, 0.79, 0], light, [0, 0, -0.04]);
  // cabin side walls — low so the crew read clearly, swept up at the rear
  for (const sd of [-1, 1]) {
    const s = new THREE.Shape();
    s.moveTo(0.5, floorY - 0.02);
    s.lineTo(rear, floorY - 0.02);
    s.lineTo(rear, 0.66);
    s.quadraticCurveTo(rear + 0.15, 0.64, rear + 0.3, 0.55);
    s.quadraticCurveTo(-0.2, 0.5, 0.3, 0.55);
    s.quadraticCurveTo(0.45, 0.52, 0.5, 0.7);
    s.closePath();
    b.add(M.wood, extrude(s, 0.07, 0.025), { p: [0, 0, sd * (W / 2)], color: wood });
  }
  // dashboard & seat back
  b.box(M.wood, 0.12, 0.3, W, [0.46, 0.55, 0], light);
  b.box(M.wood, 0.1, 0.5, W, [rear - 0.02, 0.62, 0], wood, [0, 0, 0.1]);
  b.box(M.wood, 1.2, 0.1, W - 0.06, [-0.3, 0.38, 0], dark);
  // slatted cargo bed
  for (const sd of [-1, 1]) {
    for (let i = 0; i < 3; i++) b.box(M.wood, 0.62, 0.07, 0.05, [-1.33, 0.46 + i * 0.13, sd * (W / 2)], light);
    for (const x of [-1.05, -1.61]) b.box(M.wood, 0.07, 0.5, 0.07, [x, 0.58, sd * (W / 2)], dark);
  }
  for (let i = 0; i < 3; i++) b.box(M.wood, 0.05, 0.07, W, [-1.61, 0.46 + i * 0.13, 0], light);
  // bumper
  b.box(M.wood, 0.08, 0.08, 0.9, [1.24, 0.3, 0], dark);
  b.build(chassis);

  // brass radiator
  const grilleFrame = mesh(roundedBox(0.1, 0.46, 0.56, 0.05), M.brass, [1.17, 0.55, 0]);
  chassis.add(grilleFrame);
  chassis.add(mesh(new THREE.BoxGeometry(0.02, 0.36, 0.44), M.dark, [1.22, 0.54, 0]));
  for (let i = 0; i < 7; i++) chassis.add(mesh(new THREE.BoxGeometry(0.02, 0.34, 0.018), M.brass, [1.232, 0.54, -0.18 + i * 0.06]));
  chassis.add(mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.08, 12), M.brass, [1.16, 0.82, 0]));
  chassis.add(mesh(sphere(0.04, 12, 8), M.brass, [1.16, 0.87, 0]));
  // leather seat cushion
  chassis.add(mesh(roundedBox(1.15, 0.07, W - 0.1, 0.03), M.leather, [-0.3, 0.44, 0]));
  // headlights
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc35a, emissiveIntensity: 1.6, roughness: 0.2 });
  const coneMat = headlightConeMaterial();
  const glowMat = new THREE.SpriteMaterial({ map: M.tex.dot, color: 0xffc56a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 });
  for (const sd of [-1, 1]) {
    chassis.add(mesh(new THREE.CylinderGeometry(0.1, 0.07, 0.12, 18), M.brass, [1.12, 0.62, sd * 0.42], 1, [0, 0, -Math.PI / 2]));
    const lens = new THREE.Mesh(sphere(0.085, 16, 10), lampMat);
    lens.scale.set(0.5, 1, 1);
    lens.position.set(1.18, 0.62, sd * 0.42);
    chassis.add(lens);
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(0.32);
    glow.position.set(1.24, 0.62, sd * 0.42);
    chassis.add(glow);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.42, 1.5, 20, 1, true), coneMat);
    cone.rotation.z = Math.PI / 2;
    cone.position.set(1.95, 0.56, sd * 0.44);
    chassis.add(cone);
  }
  // brass horn on the flank
  const hornPts = [[0.0, 0], [0.03, 0.0], [0.035, 0.12], [0.06, 0.18], [0.12, 0.22], [0.115, 0.23]];
  const horn = mesh(new THREE.LatheGeometry(hornPts.map(([x, y]) => new THREE.Vector2(x, y)), 20), M.brass, [0.62, 0.84, -0.28], 1, [0, 0, -Math.PI / 2 + 0.2]);
  horn.material = M.brass.clone();
  horn.material.side = THREE.DoubleSide;
  chassis.add(horn);
  // steering wheel
  const column = mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.36, 8), M.dark, [0.4, 0.86, 0], 1, [0, 0, 0.5]);
  const steer = new THREE.Group();
  steer.position.set(0.32, 1.0, 0);
  steer.rotation.z = 0.6;
  steer.add(mesh(new THREE.TorusGeometry(0.12, 0.018, 8, 24), M.brass, [0, 0, 0], 1, [Math.PI / 2, 0, 0]));
  steer.add(mesh(new THREE.BoxGeometry(0.22, 0.015, 0.02), M.brass));
  chassis.add(column, steer);
  // tailpipe
  chassis.add(mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.25, 10), M.dark, [-1.7, 0.24, -0.3], 1, [0, 0, Math.PI / 2]));

  // cargo
  const cargo = new THREE.Group();
  cargo.name = "cargo";
  cargo.position.set(-1.33, floorY + 0.04, 0);
  const place = (o, x, y, z, ry = 0, rz = 0) => { o.position.set(x, y, z); o.rotation.set(0, ry, rz); cargo.add(o); return o; };
  place(buildParcel(M, 0.34), 0.08, 0.14, 0.22, 0.2);
  place(buildParcel(M, 0.3), -0.05, 0.13, -0.2, -0.3);
  place(buildParcel(M, 0.28), -0.02, 0.4, 0.15, 0.5, 0.1);
  place(buildLetter(M, 0.32), 0.12, 0.5, -0.18, Math.PI / 2 + 0.3, 0.15);
  place(buildLetter(M, 0.3, true), -0.12, 0.56, -0.05, Math.PI / 2 - 0.4, -0.2);
  place(buildLetter(M, 0.28), -0.18, 0.46, 0.28, 0.2, 0.25);
  chassis.add(cargo);

  const wheels = [];
  for (const x of AX) for (const sd of [-1, 1]) {
    const w = buildWheel(M);
    w.position.set(x, WHEEL_RADIUS, sd * (W / 2 + 0.08));
    root.add(w);
    wheels.push(w);
  }

  // crew seats inside the open cabin
  const cabin = new THREE.Group();
  cabin.name = "cabin";
  cabin.position.set(-0.25, 0.44, 0);
  chassis.add(cabin);
  const pip = buildPip(M);
  const bramble = buildBramble(M);
  pip.scale.setScalar(1.0);
  bramble.scale.setScalar(0.96);
  // Car bounds for seating: cabin spans x -0.5..0.45 and z -0.5..0.5 of the chassis.
  pip.position.set(0.26, 0, 0.12);
  bramble.position.set(-0.34, 0, -0.16);
  pip.rotation.y = Math.PI / 2;
  bramble.rotation.y = Math.PI / 2;
  cabin.add(pip, bramble);

  root.userData = { chassis, wheels, cabin, pip, bramble, lampMat, coneMat, glowMat, steer, column, cargo, horn, tail: new THREE.Vector3(-1.85, 0.24, -0.3), length: 3.1, width: W + 0.3 };
  // recentre the body over the track origin
  const pivot = new THREE.Group();
  pivot.name = "car-body";
  root.remove(chassis, ...wheels);
  pivot.position.x = 0.2;
  pivot.add(chassis, ...wheels);
  root.add(pivot);
  return root;
}

// ---------------------------------------------------------------- atmosphere

function sunbeamMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uC: { value: new THREE.Color(color) }, uA: { value: 0.16 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "uniform float uTime; uniform vec3 uC; uniform float uA; varying vec2 vUv; void main(){ float x=1.-abs(vUv.x*2.-1.); float edge=smoothstep(0.,1.,x); float len=smoothstep(0.,.35,vUv.y)*(1.-smoothstep(.7,1.,vUv.y)); float fl=.8+.2*sin(uTime*.7+vUv.x*6.); gl_FragColor=vec4(uC, edge*len*fl*uA); }",
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
  });
}

/** Builds the whole pocket dimension without needing a renderer. */
export function buildPocketScene(layoutName = "desktop", M = createPocketMaterials()) {
  const L = POCKET_LAYOUTS[layoutName] || POCKET_LAYOUTS.desktop;
  const mobile = layoutName === "mobile";
  const scene = new THREE.Scene();
  scene.background = null;
  scene.fog = null;
  const world = new THREE.Group();
  world.name = "pocket-dimension";
  scene.add(world);

  const hemi = new THREE.HemisphereLight(0xfff0c4, 0x4a3820, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffdca0, 2.6);
  sun.position.set(-7, 14, 9);
  sun.target.position.set(0, 1, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  const ext = mobile ? 9 : 10;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 40;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(0xffe6a8, 1.1);
  rim.position.set(6, 8, -8);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xfff3dc, 0.4);
  fill.position.set(3, 4, 12);
  scene.add(fill);

  const curve = createTrackCurve(layoutName);
  const island = buildIsland(M, L, curve);
  world.add(island.group);

  const r = rng(101);
  const b = new Batch();
  const moss = [];
  buildMound(M, b, L, moss);

  const canopy = [];
  const hAt = island.heightAt;
  const offTrack = (x, z, m = 0.15) => island.field(x, z) > L.trackW / 2 + m && island.inside(x, z) < 0.93;
  const moundFree = (x, z) => Math.hypot(x / L.mound[0], (z - L.trackZ) / L.mound[1]) > 1.15;
  const outer = (x, z) => Math.hypot(x / L.track[0], (z - L.trackZ) / L.track[1]) > 1;
  const roofY = boardMetrics(layoutName);
  const treeH = roofY.faceY + roofY.faceH / 2 + (mobile ? 0.6 : 0.4);
  // Framing trees stand on the island rim outside the delivery track.
  const treeSpots = mobile ? [[-2.55, 1.08, 1, 3], [-0.59, 1.04, -1, 8], [-1.57, 1.12, 0.2, 5]] : [[-2.85, 1.0, 0.8, 3], [-0.29, 0.95, -0.8, 8], [-2.15, 0.86, 0.5, 5], [-0.99, 0.84, -0.5, 12]];
  const treeClumps = [];
  for (const [a, hk, lean, seed] of treeSpots) {
    // walk outward from the centre until just outside the track
    let x = 0, zz = 0;
    for (let f = 0.5; f < 0.92; f += 0.005) {
      x = Math.cos(a) * L.island[0] * f; zz = Math.sin(a) * L.island[1] * f + L.trackZ;
      if (f > 0.6 && island.field(x, zz) > L.trackW / 2 + 0.4) break;
    }
    treeClumps.push(buildTree(M, b, canopy, x, hAt(x, zz), zz, treeH * hk, lean * 0.5, seed, mobile ? 3.4 : 6.0));
  }

  // scattered rim stones
  const rockG = blob(1, 2, 0.22, 17);
  for (let i = 0, tries = 0; i < (mobile ? 14 : 22) && tries < 400; tries++) {
    const x = (r() * 2 - 1) * L.island[0], z = (r() * 2 - 1) * L.island[1] + L.trackZ;
    if (!offTrack(x, z, 0.3) || !outer(x, z) || z > L.trackZ + L.track[1] * 0.6 && Math.abs(x) < L.island[0] * 0.55) continue;
    i++;
    const s = 0.16 + r() * 0.3;
    b.add(M.stone, rockG, { p: [x, hAt(x, z) + s * 0.25, z], r: [0, r() * 3, 0], s: [s * 1.2, s * 0.75, s], color: (px, py, pz, ny) => mix(0x9a8a70, 0x7e982c, smooth(0.2, 0.8, ny)) });
  }
  // mossy lip spilling over the island rim
  for (let i = 0; i < (mobile ? 90 : 150); i++) {
    const a = (i / (mobile ? 90 : 150)) * TAU + r() * 0.04;
    let f = 0.8;
    while (f < 1.1 && island.inside(Math.cos(a) * L.island[0] * f, Math.sin(a) * L.island[1] * f + L.trackZ) < 0.97) f += 0.01;
    const x = Math.cos(a) * L.island[0] * f, zz = Math.sin(a) * L.island[1] * f + L.trackZ;
    const s = 0.08 + r() * 0.12;
    moss.push({ x, y: hAt(x, zz) - r() * 0.16, z: zz, s: [s * 1.5, s * 1.1, s], ry: -a, c: mix(0x45631c, 0x8ea23a, r()) });
  }
  // dangling roots under the island
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU + r() * 0.2;
    const f = 0.55 + r() * 0.3;
    const x = Math.cos(a) * L.island[0] * f, z = Math.sin(a) * L.island[1] * f + L.trackZ;
    const d = Math.min(L.island[0], L.island[1]) * 0.36;
    const y0 = -d * (1 - f) * 1.1;
    const len = 0.2 + r() * 0.35;
    b.add(M.bark, taperTube([[x, y0 + 0.3, z], [x + 0.06, y0 - len * 0.4, z], [x - 0.03, y0 - len, z + 0.04]], 0.06, 0.01, { seg: 6, rad: 5 }), { color: 0x6a4a2c });
  }
  b.build(world);

  const leaves = leafClusterGeometry();
  const canopyMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: leafTexture(), roughness: 0.88, emissive: 0x141a06, emissiveIntensity: 0.5 });
  const canopyMesh = instanced(leaves, canopyMat, canopy, { cast: false });
  canopyMesh.name = "canopy";
  world.add(canopyMesh);

  // grass, ferns, shrubs, moss tufts along the track
  const grass = [], ferns = [], shrubs = [], flowers = [];
  const len = curve.getLength();
  const nAlong = Math.round(len * (mobile ? 4 : 6));
  for (let i = 0; i < nAlong; i++) {
    const u = i / nAlong;
    const c = curve.getPointAt(u), t = curve.getTangentAt(u);
    for (const sd of [-1, 1]) {
      const off = sd * (L.trackW / 2 + 0.02 + r() * 0.35);
      const x = c.x - t.z * off, z = c.z + t.x * off;
      if (island.inside(x, z) > 0.97) continue;
      grass.push({ x, y: hAt(x, z) - 0.02, z, s: 0.7 + r() * 0.7, ry: r() * TAU });
    }
  }
  for (let i = 0, tries = 0; i < (mobile ? 260 : 520) && tries < 5000; tries++) {
    const x = (r() * 2 - 1) * L.island[0], z = (r() * 2 - 1) * L.island[1] + L.trackZ;
    if (!offTrack(x, z, 0.05) || !moundFree(x, z)) continue;
    i++;
    const y = hAt(x, z);
    grass.push({ x, y: y - 0.02, z, s: 0.6 + r() * 0.8, ry: r() * TAU });
    if (i % 6 === 0) moss.push({ x, y, z, s: [0.14 + r() * 0.14, 0.07 + r() * 0.06, 0.14 + r() * 0.12], c: mix(0x567420, 0xa9b648, r()), ry: r() * 3 });
    if (i % 22 === 0 && island.inside(x, z) < 0.86) ferns.push({ x, y, z, s: (mobile ? 0.6 : 0.75) + r() * 0.4, ry: r() * TAU });
    if (i % 7 === 0) {
      const fc = [0xfff4d8, 0xffd35c, 0xf0a6a0, 0xc9b4ef][Math.floor(r() * 4)];
      flowers.push({ x, y: y + 0.16, z, s: 0.04 + r() * 0.02, c: fc });
    }
  }
  for (let i = 0, tries = 0; i < (mobile ? 10 : 18) && tries < 800; tries++) {
    const a = r() * TAU;
    const f = 0.78 + r() * 0.14;
    const x = Math.cos(a) * L.island[0] * f, z = Math.sin(a) * L.island[1] * f + L.trackZ;
    if (!offTrack(x, z, 0.4) || !outer(x, z) || (z > L.trackZ && Math.abs(x) < L.island[0] * 0.6)) continue;
    i++;
    const front = z > L.trackZ;
    const base = (front ? 0.28 : 0.45) + r() * 0.25;
    for (let k = 0; k < 9; k++) {
      const s = base * (0.5 + r() * 0.4);
      const dy = r() * base * 0.8;
      shrubs.push({ x: x + (r() - 0.5) * base * 1.6, y: hAt(x, z) + dy, z: z + (r() - 0.5) * base * 1.2, s, ry: r() * 3, c: mix(0x3c5a1a, 0xa8b848, dy / base + r() * 0.3) });
    }
  }
  world.add(instanced(grassGeometry(), M.blade, grass));
  const fernMat = M.blade.clone();
  world.add(instanced(fernGeometry(), fernMat, ferns, { cast: true }));
  world.add(instanced(blob(1, 0, 0.3, 6), M.foliage, moss.map((m) => ({ ...m, s: (Array.isArray(m.s) ? m.s : [m.s, m.s * 0.6, m.s]).map((q) => q * 0.8) })), { cast: false }));
  world.add(instanced(leaves, canopyMat, shrubs, { cast: true }));
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, emissive: 0x221a10 });
  world.add(instanced(new THREE.IcosahedronGeometry(1, 0), flowerMat, flowers));

  // ribbon-engine toadstools from the arena characters
  const shrooms = [];
  for (let i = 0, tries = 0; i < (mobile ? 3 : 5) && tries < 2000; tries++) {
    const a = r() * TAU;
    const f = 0.6 + r() * 0.32;
    const x = Math.cos(a) * L.island[0] * f, z = Math.sin(a) * L.island[1] * f + L.trackZ;
    if (!offTrack(x, z, 0.35) || !outer(x, z) || Math.abs(x) < L.island[0] * 0.55) continue;
    i++;
    const t = buildRibbonToadstool(M, (mobile ? 0.22 : 0.3) + r() * 0.12);
    t.position.set(x, hAt(x, z) - 0.03, z);
    t.rotation.set((r() - 0.5) * 0.3, r() * TAU, (r() - 0.5) * 0.3);
    world.add(t);
    shrooms.push(t);
  }

  const board = buildNoticeboard(M, layoutName);
  board.position.z = L.boardZ;
  world.add(board);

  const car = buildMailCar(M);
  car.scale.setScalar(L.car);
  world.add(car);
  // contact shadow under the car
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.0), new THREE.MeshBasicMaterial({ map: M.tex.dot, color: 0x2a1a08, transparent: true, opacity: 0.45, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.07;
  car.add(shadow);

  // sunbeams
  const beams = [];
  const beamCount = 2;
  for (let i = 0; i < beamCount; i++) {
    const mat = sunbeamMaterial(0xffe9a8);
    const bw = 0.8 + (i % 2) * 0.4, bh = treeH + 0.5;
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), mat);
    const sx = (i ? 1 : -1) * L.island[0] * 0.72;
    beam.position.set(sx, bh * 0.5, L.trackZ - 0.6);
    beam.rotation.z = -0.42;
    beam.renderOrder = 5;
    beam.scale.x = mobile ? 0.6 : 1;
    world.add(beam);
    beams.push(beam);
    mat.uniforms.uA.value = 0.13;
  }

  // pollen motes
  const MN = mobile ? 60 : 110;
  const mp = new Float32Array(MN * 3);
  const seeds = [];
  for (let i = 0; i < MN; i++) seeds.push([(r() * 2 - 1) * L.island[0] * 0.9, 0.4 + r() * treeH, (r() * 2 - 1) * L.island[1] * 0.8 + L.trackZ, r() * 10]);
  const mg = new THREE.BufferGeometry();
  mg.setAttribute("position", new THREE.BufferAttribute(mp, 3));
  const motes = new THREE.Points(mg, new THREE.PointsMaterial({ map: M.tex.dot, color: 0xffe39a, size: 0.14, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true }));
  motes.frustumCulled = false;
  world.add(motes);

  const fx = new THREE.Group();
  fx.name = "fx";
  world.add(fx);

  const camera = new THREE.PerspectiveCamera(L.fov, FORM_RECTS[layoutName].aspect, 0.5, 120);
  const metrics = board.userData.metrics;
  const faceCenter = new THREE.Vector3(metrics.faceX, metrics.faceY, L.boardZ + metrics.faceZ);

  return { scene, world, camera, curve, car, board, island, sun, beams, motes, seeds, fx, L, layoutName, metrics, faceCenter, M, treeClumps, shrooms };
}

/**
 * Fit the camera so the noticeboard parchment projects onto the form rectangle.
 * The camera stays upright and uses a lens shift, which keeps the parchment face
 * axis-aligned under the HTML form while still looking down onto the track.
 */
export function framePocketCamera(pk, aspect = FORM_RECTS[pk.layoutName].aspect, yaw = 0, pitch = 0) {
  const { camera, faceCenter, metrics, L } = pk;
  const F = FORM_RECTS[pk.layoutName];
  camera.aspect = aspect;
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  // world height visible at the face plane
  const visH = metrics.formH / F.h;
  const dist = visH / 2 / tanH;
  const rel = new THREE.Vector3(0, L.camY - faceCenter.y, dist);
  rel.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const right = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  rel.applyAxisAngle(right, pitch);
  camera.position.copy(faceCenter).add(rel);
  camera.rotation.set(0, 0, 0);
  // look horizontally toward the board axis, rotated with the orbit
  const dir = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).applyAxisAngle(right, pitch);
  camera.lookAt(camera.position.clone().add(dir));
  camera.updateMatrixWorld(true);
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const p = faceCenter.clone().project(camera);
  const tx = (F.x + F.w / 2) * 2 - 1;
  const ty = 1 - (F.y + F.h / 2) * 2;
  const e = camera.projectionMatrix.elements;
  // shift by moving the principal point: clip.x += s * -z
  e[8] -= tx - p.x;
  e[9] -= ty - p.y;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return camera;
}

export function projectFormRect(pk) {
  const { metrics: m, faceCenter, camera } = pk;
  const a = new THREE.Vector3(faceCenter.x - m.formW / 2, faceCenter.y + m.formH / 2, faceCenter.z).project(camera);
  const b = new THREE.Vector3(faceCenter.x + m.formW / 2, faceCenter.y - m.formH / 2, faceCenter.z).project(camera);
  return { x: (a.x + 1) / 2, y: (1 - a.y) / 2, w: (b.x - a.x) / 2, h: (a.y - b.y) / 2 };
}

// ---------------------------------------------------------------- animation

function wrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

export function createPocketAnimator(pk) {
  const { car, curve, camera, board, L, M, fx, metrics, faceCenter } = pk;
  const C = car.userData;
  const trackLen = curve.getLength();
  let lastT = null, travelled = 0, clock = 0;
  const letters = [], puffs = [], sparks = [], glyphs = [], hornRings = [];
  const glyphTex = { note: glyphTexture("♪"), note2: glyphTexture("♫"), question: glyphTexture("?") };
  let puffClock = 0, sparkClock = 0, side = -1, bank = 0, kindCount = 0;
  const tmp = new THREE.Vector3();
  const carWorld = (x, y, z) => car.localToWorld(new THREE.Vector3(x, y, z));

  function toss(count = 1) {
    car.updateMatrixWorld(true);
    const start = carWorld(-1.1, 1.1, 0);
    for (let i = 0; i < count; i++) {
      kindCount++;
      const near = start.x < 0 ? -1 : 1;
      const sd = Math.abs(start.x) > metrics.faceW * 0.2 ? (i % 3 === 2 ? -near : near) : (kindCount % 2 ? 1 : -1);
      const outward = metrics.faceW / 2 + (pk.layoutName === "mobile" ? 0.12 : 0.25);
      const target = new THREE.Vector3(sd * outward, metrics.faceY + metrics.faceH * (0.3 - (kindCount % 3) * 0.28), faceCenter.z + 0.5);
      const l = buildLetter(M, 0.42 * (pk.layoutName === "mobile" ? 0.8 : 1), kindCount % 2 === 0);
      l.visible = false;
      fx.add(l);
      const control = new THREE.Vector3(sd * (outward + (pk.layoutName === "mobile" ? 0.5 : 1.6)), metrics.faceY - metrics.faceH / 2 - 1.0, Math.max(start.z, target.z) + 0.6);
      letters.push({ obj: l, start: start.clone(), control, target, life: -i * 0.16, dur: 1.4, gold: kindCount % 2 === 0 });
    }
    // Only letters still in flight are capped; pinned board letters are never dropped here.
    while (letters.length > 16) fx.remove(letters.shift().obj);
  }

  // ---- letters pinned to the noticeboard (persist across close/reopen/reload) ----
  const pinnedGroup = new THREE.Group();
  pinnedGroup.name = "pinned-letters";
  board.add(pinnedGroup);
  let pinnedCount = 0;
  function placePinned(entry, index) {
    const slot = boardLetterSlot(index, metrics, pk.layoutName);
    const l = buildLetter(M, 0.42 * (pk.layoutName === "mobile" ? 0.8 : 1), Boolean(entry && entry.g));
    l.position.set(slot.x, slot.y, slot.z);
    l.rotation.set(0, 0, slot.rot);
    l.scale.setScalar(slot.scale);
    pinnedGroup.add(l);
    return l;
  }
  function restorePinned() {
    const stored = readBoardLetters().slice(-BOARD_LETTER_CAP);
    stored.forEach((entry, i) => placePinned(entry, i));
    pinnedCount = stored.length;
  }
  function pinArrived(l) {
    fx.remove(l.obj);
    const stored = pinBoardLetter(Boolean(l.gold));
    // Rebuild from storage so the on-screen board always matches what is persisted (and the cap).
    while (pinnedGroup.children.length) pinnedGroup.remove(pinnedGroup.children[0]);
    stored.forEach((entry, i) => placePinned(entry, i));
    pinnedCount = stored.length;
    // Land with a tiny settle so the pin reads as placed rather than popped.
    const last = pinnedGroup.children[pinnedGroup.children.length - 1];
    if (last) last.userData.settle = 0;
  }
  restorePinned();
  function sprite(color, size, pos, vel, ttl, grow = 0, list = sparks, map = M.tex.dot, opacity = 0.95) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, opacity }));
    sealTranslucency(s);
    s.position.copy(pos);
    s.scale.setScalar(size);
    fx.add(s);
    list.push({ s, vel, life: 0, ttl, size, grow, opacity });
    if (list.length > 120) { const o = list.shift(); fx.remove(o.s); o.s.material.dispose(); }
  }
  function burst(kind, n) {
    car.updateMatrixWorld(true);
    const base = carWorld(0, 1.35, 0);
    const rnd = () => Math.random() - 0.5;
    for (let i = 0; i < n; i++) {
      if (kind === "spore") sprite(0xffc947, 0.22 + Math.random() * 0.16, base, new THREE.Vector3(rnd() * 3, 0.6 + Math.random() * 1.2, rnd() * 1.6), 0.9 + Math.random() * 0.6);
      else if (kind === "note" && glyphTex.note) sprite(0xffffff, 0.5, base.clone().add(new THREE.Vector3((i % 2 ? 1 : -1) * (0.8 + Math.random() * 0.5), -0.1 + Math.random() * 0.3, 0.3)), new THREE.Vector3(rnd() * 0.5, 0.7, 0), 1.6, 0, glyphs, i % 2 ? glyphTex.note : glyphTex.note2);
      else if (kind === "question" && glyphTex.question) sprite(0xffffff, 0.75, base.clone().add(new THREE.Vector3(0, 0.5, 0)), new THREE.Vector3(0, 0.25, 0), 2.2, 0, glyphs, glyphTex.question);
      else if (kind === "toot") {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 6, 32), new THREE.MeshBasicMaterial({ color: 0xffe09a, transparent: true, depthWrite: false }));
        sealTranslucency(ring);
        ring.position.copy(C.horn.getWorldPosition(new THREE.Vector3()));
        ring.visible = false;
        fx.add(ring);
        hornRings.push({ ring, life: -i * 0.2, ttl: 1.1 });
      }
    }
  }

  function animateCrew(who, dt, st) {
    const u = who.userData;
    const mood = st.mood;
    const isPip = who === C.pip;
    const ph = isPip ? 0 : 1.3;
    const laugh = mood === "laugh" || mood === "celebrate";
    const hopV = st[isPip ? "pip" : "bramble"].hop || 0;
    let hop = hopV * Math.abs(Math.sin(clock * 9 + ph)) * 0.16;
    if (laugh) hop += Math.abs(Math.sin(clock * 11 + ph)) * 0.07;
    const sq = laugh ? 1 + Math.sin(clock * 11 + ph) * 0.05 : 1 + Math.sin(clock * 3 + ph) * 0.012;
    u.body.position.y = hop;
    u.body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    const camLocal = C.cabin.worldToLocal(tmp.copy(camera.position));
    const toCam = Math.atan2(camLocal.x - who.position.x, camLocal.z - who.position.z);
    const target = toCam + wrapAngle(Math.PI / 2 - toCam) * (mood === "curious" ? 0.08 : 0.25) + (st.lookX || 0) * 0.25;
    who.rotation.y += wrapAngle(target - who.rotation.y) * Math.min(1, dt * 5 + (dt === 0 ? 1 : 0));
    who.rotation.y = wrapAngle(who.rotation.y);
    const tilt = mood === "puzzled" ? (ph ? 0.18 : -0.12) : mood === "curious" ? 0.1 : Math.sin(clock * 2 + ph) * 0.03;
    const ease = dt === 0 ? 1 : Math.min(1, dt * 6);
    u.body.rotation.z += (tilt - u.body.rotation.z) * ease;
    u.body.rotation.x += ((mood === "curious" ? 0.14 : 0) - u.body.rotation.x) * ease;
    const wave = mood === "wave" || laugh;
    const w = Math.sin(clock * 12 + ph);
    if (isPip) {
      u.armL.rotation.set(-1.1, 0, -0.25 + Math.sin(clock * 3) * 0.05);
      u.armR.rotation.set(wave ? 0 : -1.1, 0, wave ? 2.4 + w * 0.4 : 0.25);
    } else {
      u.armL.rotation.set(0, 0, wave ? -2.4 - w * 0.4 : -0.45);
      u.armR.rotation.set(0, 0, wave || st.bramble.holdLetter ? 2.3 + w * 0.35 : 0.45);
      u.held.visible = st.bramble.holdLetter > 0.5;
      if (u.held.visible) u.held.rotation.z = -u.armR.rotation.z;
    }
    u.smile.visible = !laugh;
    u.laugh.visible = laugh;
    const blink = clock > 0 && (clock + ph) % 5.1 > 4.98 ? 0.1 : laugh ? 0.55 : mood === "puzzled" || mood === "curious" ? 1.12 : 1;
    for (const e of u.eyes) e.scale.y = blink;
  }

  return {
    toss, burst,
    step(dt, st) {
      clock += dt;
      if (lastT === null) lastT = st.t;
      const dT = wrapAngle(st.t - lastT);
      lastT = st.t;
      if (Math.abs(dT) < 0.5) travelled += (dT / TAU) * trackLen;
      const s = sampleTrack(curve, st.t);
      const ahead = sampleTrack(curve, st.t + 0.12);
      const turn = wrapAngle(ahead.heading - s.heading);
      car.position.set(s.position.x, 0.04, s.position.z);
      car.rotation.y = s.heading;
      const spin = wheelSpin(travelled / L.car);
      for (const w of C.wheels) w.rotation.z = spin;
      const spd = clamp01(st.speed / 1.2);
      bank += (turn * 1.6 * (0.4 + spd) - bank) * Math.min(1, dt * 4);
      const rev = st.bramble.holdLetter > 0.5;
      const bob = Math.sin(clock * 14) * 0.012 * (0.3 + spd) + (rev ? Math.sin(clock * 40) * 0.012 : 0);
      C.chassis.position.y = bob + (st.bounce || 0) * Math.abs(Math.sin(clock * 8)) * 0.08;
      C.chassis.rotation.x = THREE.MathUtils.clamp(bank, -0.12, 0.12);
      C.chassis.rotation.z = Math.sin(clock * 7) * 0.01 * spd + (st.mode === "zip" || st.mode === "victory" ? 0.04 : 0);
      C.steer.children[1].rotation.y = turn * 8;
      car.updateMatrixWorld(true);

      // Stagger the two seats so both crewmates stay visible from the camera.
      const camLocal = car.worldToLocal(tmp.copy(camera.position));
      const wantSide = camLocal.z >= 0 ? 1 : -1;
      side = dt === 0 ? wantSide : side + (wantSide - side) * Math.min(1, dt * 2.5);
      C.pip.position.set(0.3, 0.0, -0.04 * side);
      C.bramble.position.set(-0.38, 0, 0.06 * side);
      const steerZ = -0.04 * side;
      C.steer.position.z = steerZ;
      C.column.position.z = steerZ;
      animateCrew(C.pip, dt, st);
      animateCrew(C.bramble, dt, st);

      const hl = Math.min(1.2, (st.headlight ?? 0.55) + (st.mood === "curious" ? 0.4 : 0));
      C.lampMat.emissiveIntensity = 1.1 + hl * 1.8;
      C.coneMat.uniforms.uI.value = hl;
      C.glowMat.opacity = 0.35 + hl * 0.5;

      puffClock += dt;
      if (dt > 0 && puffClock > (st.speed > 0.5 ? 0.16 : rev ? 0.2 : 0.5)) {
        puffClock = 0;
        const tp = C.chassis.localToWorld(C.tail.clone());
        const back = new THREE.Vector3(-0.4, 0.35, 0).applyQuaternion(car.quaternion);
        sprite(0xf2ead8, 0.18, tp, back, 1.3, 0.5, puffs, M.tex.dot, 0.55);
        if (rev) sprite(0xffd466, 0.16, carWorld(1.0, 0.9, 0), new THREE.Vector3(Math.random() - 0.5, 1, Math.random() - 0.5), 0.9);
      }
      if (st.mode === "victory" && dt > 0) {
        sparkClock += dt;
        if (sparkClock > 0.06) { sparkClock = 0; burst("spore", 2); }
      }
      for (const list of [puffs, sparks, glyphs]) {
        for (let i = list.length - 1; i >= 0; i--) {
          const o = list[i];
          o.life += dt;
          const k = o.life / o.ttl;
          if (k >= 1) { fx.remove(o.s); o.s.material.dispose(); list.splice(i, 1); continue; }
          o.s.position.addScaledVector(o.vel, dt);
          if (list === sparks) o.vel.y -= 2.2 * dt;
          o.s.scale.setScalar(o.size + o.grow * k);
          o.s.material.opacity = o.opacity * (1 - k * k);
        }
      }
      for (let i = hornRings.length - 1; i >= 0; i--) {
        const o = hornRings[i];
        o.life += dt;
        if (o.life < 0) continue;
        o.ring.visible = true;
        const k = o.life / o.ttl;
        if (k >= 1) { fx.remove(o.ring); o.ring.geometry.dispose(); o.ring.material.dispose(); hornRings.splice(i, 1); continue; }
        o.ring.scale.setScalar(1 + k * 5);
        o.ring.quaternion.copy(camera.quaternion);
        o.ring.material.opacity = 1 - k;
      }
      for (let i = letters.length - 1; i >= 0; i--) {
        const l = letters[i];
        l.life += dt;
        if (l.life < 0) continue;
        l.obj.visible = true;
        const k = Math.min(1, l.life / l.dur);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const w0 = (1 - e) * (1 - e), w1 = 2 * (1 - e) * e, w2 = e * e;
        l.obj.position.set(0, 0, 0).addScaledVector(l.start, w0).addScaledVector(l.control, w1).addScaledVector(l.target, w2);
        l.obj.position.y += Math.sin(k * Math.PI) * 0.5;
        l.obj.rotation.set(Math.sin(l.life * 8) * 0.5 * (1 - k), Math.sin(l.life * 5) * 0.8 * (1 - k), Math.sin(l.life * 7) * 0.4 * (1 - k));
        // Once a letter reaches the board it is pinned there and stays (no fade-out, no timer removal).
        l.obj.scale.setScalar(Math.max(0.001, Math.min(1, l.life * 6)));
        if (k >= 1) { pinArrived(l); letters.splice(i, 1); }
      }
      for (const n of board.userData.notices) {
        n.piv.rotation.z = n.base + Math.sin(clock * 2.2 + n.phase) * 0.06;
        n.piv.rotation.x = -0.08 - Math.abs(Math.sin(clock * 1.7 + n.phase)) * 0.16;
      }
      for (const bm of pk.beams) bm.material.uniforms.uTime.value = clock + bm.position.x;
      const arr = pk.motes.geometry.attributes.position;
      pk.seeds.forEach(([x, y, z, ph], i) => {
        arr.setXYZ(i, x + Math.sin(clock * 0.3 + ph) * 0.4, y + Math.sin(clock * 0.45 + ph * 2) * 0.3, z + Math.cos(clock * 0.25 + ph) * 0.3);
      });
      arr.needsUpdate = true;
    },
    get travelled() { return travelled; },
    counts: () => ({ letters: letters.length, pinned: pinnedCount, puffs: puffs.length, sparks: sparks.length }),
  };
}

// ---------------------------------------------------------------- mount

export function supportsWebGL(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || typeof doc.createElement !== "function") return false;
  try {
    const c = doc.createElement("canvas");
    const gl = c.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension?.("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** Keep destination alpha intact under translucent layers so the page never shows through the diorama. */
function sealTranslucency(root) {
  root.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (!m.transparent) continue;
      if (m.blending === THREE.NormalBlending) {
        m.blending = THREE.CustomBlending;
        m.blendSrc = THREE.SrcAlphaFactor;
        m.blendDst = THREE.OneMinusSrcAlphaFactor;
        m.blendSrcAlpha = THREE.OneFactor;
        m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
      } else if (m.blending === THREE.AdditiveBlending) {
        m.blending = THREE.CustomBlending;
        m.blendSrc = THREE.SrcAlphaFactor;
        m.blendDst = THREE.OneFactor;
        m.blendSrcAlpha = THREE.ZeroFactor;
        m.blendDstAlpha = THREE.OneFactor;
      }
    }
  });
}

function disposeTree(root, keepMats) {
  root.traverse((o) => {
    if (o.geometry && !o.userData?.ribbonId) o.geometry.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) if (!keepMats.has(m)) m.dispose();
  });
}

/** Create the live pocket dimension inside host. Returns null when WebGL cannot start. */
export function mountPocketDimension({ host, panel, copy, layout = "desktop", onFallback = () => {} }) {
  if (typeof document === "undefined" || !host || !panel) return null;
  const canvas = document.createElement("canvas");
  canvas.className = "msh-outpost-3d";
  canvas.setAttribute("aria-hidden", "true");
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // Shader error checks call getProgramInfoLog/getShaderInfoLog, which force a
  // synchronous driver round-trip per program and stalled the first open for seconds.
  renderer.debug.checkShaderErrors = false;
  let shadowTick = 0;

  let envRT = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    envRT = pmrem.fromScene(room, 0.04);
    room.dispose?.();
    pmrem.dispose();
  } catch { envRT = null; }

  const M = createPocketMaterials();
  const keep = new Set(Object.values(M).filter((v) => v && v.isMaterial));
  let pk = null, anim = null, current = "", width = 1, height = 1, lastNow = 0, dead = false;
  const pointer = { x: 0, y: 0, cx: 0, cy: 0 };
  let quality = 1.5, avgFrame = 0, frames = 0;

  function setup(name) {
    if (name === current) return;
    if (pk) disposeTree(pk.scene, keep);
    current = name;
    pk = buildPocketScene(name, M);
    sealTranslucency(pk.scene);
    for (const v of Object.values(M)) if (v && v.isMaterial) keep.add(v);
    if (envRT) { pk.scene.environment = envRT.texture; pk.scene.environmentIntensity = 0.35; }
    anim = createPocketAnimator(pk);
  }
  function resize() {
    if (dead) return;
    width = Math.max(1, panel.clientWidth);
    height = Math.max(1, panel.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality));
    renderer.setSize(width, height, false);
    if (pk && pk.camera.aspect !== width / height) {
      pk.camera.aspect = width / height;
      pk.camera.updateProjectionMatrix();
    }
  }
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    if (!dead && (panel.clientWidth !== width || panel.clientHeight !== height)) resize();
  }) : null;
  function onMove(e) {
    const r = panel.getBoundingClientRect();
    pointer.x = THREE.MathUtils.clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
    pointer.y = THREE.MathUtils.clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
  }
  function onLeave() { pointer.x = 0; pointer.y = 0; }
  function onLost(e) { e.preventDefault(); teardown(); onFallback(); }
  panel.addEventListener("pointermove", onMove);
  panel.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("webglcontextlost", onLost);

  function teardown() {
    if (dead) return;
    dead = true;
    observer?.disconnect();
    panel.removeEventListener("pointermove", onMove);
    panel.removeEventListener("pointerleave", onLeave);
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.remove();
    if (copy) for (const k of ["left", "top", "width", "height"]) copy.style.removeProperty(k);
    try { if (pk) disposeTree(pk.scene, new Set()); envRT?.dispose(); renderer.dispose(); } catch { /* ignore */ }
  }
  try {
    setup(layout);
    host.append(canvas);
    resize();
    observer?.observe(panel);
    // Compile programs in parallel where the driver supports KHR_parallel_shader_compile,
    // so the first visible frame does not block on shader linking.
    try {
      framePocketCamera(pk, width / height, 0, 0);
      const compiled = renderer.compileAsync ? renderer.compileAsync(pk.scene, pk.camera) : null;
      if (compiled && compiled.catch) compiled.catch(() => {});
    } catch { /* first render compiles synchronously */ }
  } catch (err) {
    console.warn("Mushroom Post Outpost 3D unavailable:", err);
    teardown();
    return null;
  }
  return {
    canvas,
    render(now, st, layoutName = current, still = false) {
      if (dead) return false;
      try {
        setup(layoutName);
        if (panel.clientWidth !== width || panel.clientHeight !== height) resize();
        const raw = lastNow ? (now - lastNow) / 1000 : 0.016;
        const dt = still ? 0 : Math.min(0.25, Math.max(0.001, raw));
        if (!still && raw < 0.5) {
          avgFrame = avgFrame ? avgFrame * 0.95 + raw * 0.05 : raw;
          if (++frames > 90 && avgFrame > 0.034 && renderer.getPixelRatio() > 1) {
            quality = Math.max(1, renderer.getPixelRatio() - 0.5);
            frames = 0; avgFrame = 0;
            resize();
          }
        }
        lastNow = now;
        const k = still ? 1 : Math.min(1, dt * 4);
        pointer.cx += ((still ? 0 : pointer.x) - pointer.cx) * k;
        pointer.cy += ((still ? 0 : pointer.y) - pointer.cy) * k;
        framePocketCamera(pk, width / height, pointer.cx * PARALLAX_MAX_YAW, -pointer.cy * PARALLAX_MAX_PITCH);
        anim.step(dt, st);
        if (copy) {
          const f = projectFormRect(pk);
          copy.style.left = (f.x * 100).toFixed(3) + "%";
          copy.style.top = (f.y * 100).toFixed(3) + "%";
          copy.style.width = (f.w * 100).toFixed(3) + "%";
          copy.style.height = (f.h * 100).toFixed(3) + "%";
        }
        if (still || (shadowTick++ & 1) === 0) renderer.shadowMap.needsUpdate = true;
        renderer.render(pk.scene, pk.camera);
        return true;
      } catch (err) {
        console.warn("Mushroom Post Outpost 3D disabled:", err);
        teardown();
        onFallback();
        return false;
      }
    },
    toss(n) { if (!dead && anim) anim.toss(n); },
    burst(kind, n) { if (!dead && anim) anim.burst(kind, n); },
    resize,
    pause() { lastNow = 0; },
    info() {
      if (dead || !pk) return null;
      return { layout: current, width, height, aspect: pk.camera.aspect, wheel: pk.car.userData.wheels[0].rotation.z, car: pk.car.position.toArray(), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, ...anim.counts() };
    },
    dispose: teardown,
  };
}
