/**
 * AAA Procedural PBR Material & Texture Library
 * for the 3D Volumetric SVG-Ribbon Mushroom Adventurer Engine.
 *
 * Generates zero-dependency cached 256x256 procedural CanvasTextures (albedo,
 * bumpMap, roughnessMap) tailored to each gear material type:
 *   - etchedSteel (brushed Damascus steel grain)
 *   - filigreeGold (hammered engraved royal gold)
 *   - stitchedLeather (pebbled oiled saddle leather with stitch lines)
 *   - wovenFabricEmerald / wovenFabricCrimson (twill weave + gold embroidered hem)
 *   - carvedOak (warm oak woodgrain planks + studs)
 *   - cyberCarbon (sleek hexagonal carbon-weave armor)
 *
 * Cleanly falls back to untextured MeshStandardMaterial in headless Node tests.
 */

const textureCache = new Map();

function makeCanvas(size = 256) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  return c;
}

function finalizeTex(THREE, canvas, { repeatX = 1, repeatY = 1, srgb = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createProceduralTextureSet(THREE, kind) {
  if (typeof document === "undefined") return null;
  if (textureCache.has(kind)) return textureCache.get(kind);

  const size = 256;
  const albedo = makeCanvas(size);
  const bump = makeCanvas(size);
  if (!albedo || !bump) return null;
  const ac = albedo.getContext("2d");
  const bc = bump.getContext("2d");

  let repeatX = 1;
  let repeatY = 1;

  if (kind === "etchedSteel") {
    repeatX = 2;
    repeatY = 2;
    ac.fillStyle = "#c8d5e3";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    // Brushed Damascus steel grain + subtle forged streaks
    for (let y = 0; y < size; y += 2) {
      const wave = Math.sin(y * 0.14) * 14 + Math.cos(y * 0.05) * 9;
      const v = Math.round(196 + wave);
      ac.fillStyle = `rgb(${v - 6},${v + 2},${v + 12})`;
      ac.fillRect(0, y, size, 2);
      const bv = Math.round(128 + wave * 1.8);
      bc.fillStyle = `rgb(${bv},${bv},${bv})`;
      bc.fillRect(0, y, size, 1);
    }
    // Diagonal subtle engraving lines
    ac.strokeStyle = "rgba(255,255,255,0.22)";
    bc.strokeStyle = "rgba(210,210,210,0.45)";
    ac.lineWidth = 1.5;
    bc.lineWidth = 2;
    for (let i = -size; i < size * 2; i += 32) {
      ac.beginPath(); ac.moveTo(i, 0); ac.lineTo(i + size, size); ac.stroke();
      bc.beginPath(); bc.moveTo(i, 0); bc.lineTo(i + size, size); bc.stroke();
    }
  } else if (kind === "filigreeGold") {
    repeatX = 2;
    repeatY = 2;
    ac.fillStyle = "#ecc04c";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    // Hammered gold dimples + royal embossed filigree diamond lattice
    for (let y = 8; y < size; y += 16) {
      for (let x = 8; x < size; x += 16) {
        const g = ac.createRadialGradient(x, y, 1, x, y, 8);
        g.addColorStop(0, "rgba(255,244,196,0.45)");
        g.addColorStop(1, "rgba(165,112,24,0.22)");
        ac.fillStyle = g;
        ac.fillRect(x - 8, y - 8, 16, 16);
        bc.fillStyle = ((x + y) / 16) % 2 === 0 ? "#a8a8a8" : "#666666";
        bc.beginPath(); bc.arc(x, y, 5, 0, Math.PI * 2); bc.fill();
      }
    }
    ac.strokeStyle = "rgba(255,245,200,0.55)";
    bc.strokeStyle = "#e0e0e0";
    ac.lineWidth = 2;
    bc.lineWidth = 2.5;
    for (let i = -size; i < size * 2; i += 32) {
      ac.beginPath(); ac.moveTo(i, 0); ac.lineTo(i + size, size); ac.stroke();
      ac.beginPath(); ac.moveTo(i + size, 0); ac.lineTo(i, size); ac.stroke();
      bc.beginPath(); bc.moveTo(i, 0); bc.lineTo(i + size, size); bc.stroke();
    }
  } else if (kind === "stitchedLeather") {
    repeatX = 2;
    repeatY = 2;
    ac.fillStyle = "#8a522d";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#7c7c7c";
    bc.fillRect(0, 0, size, size);
    // Pebbled oiled leather grain
    for (let y = 0; y < size; y += 6) {
      for (let x = 0; x < size; x += 6) {
        const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const f = n - Math.floor(n);
        const shade = Math.round((f - 0.5) * 32);
        ac.fillStyle = `rgb(${138 + shade},${82 + Math.round(shade * 0.6)},${45 + Math.round(shade * 0.4)})`;
        ac.fillRect(x, y, 5, 5);
        const bv = Math.round(128 + (f - 0.5) * 90);
        bc.fillStyle = `rgb(${bv},${bv},${bv})`;
        bc.fillRect(x, y, 5, 5);
      }
    }
    // Stitched seam lines
    ac.strokeStyle = "#e6c695";
    bc.strokeStyle = "#efefef";
    ac.lineWidth = 2;
    bc.lineWidth = 2.5;
    ac.setLineDash([8, 6]);
    bc.setLineDash([8, 6]);
    ac.strokeRect(10, 10, size - 20, size - 20);
    bc.strokeRect(10, 10, size - 20, size - 20);
  } else if (kind === "wovenFabricEmerald" || kind === "wovenFabricCrimson") {
    const isCrimson = kind === "wovenFabricCrimson";
    ac.fillStyle = isCrimson ? "#8c1d2c" : "#1f6a4b";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    // Fine diagonal twill fabric weave
    for (let y = 0; y < size; y += 4) {
      for (let x = 0; x < size; x += 4) {
        const diag = ((x + y) / 4) % 2 === 0;
        ac.fillStyle = diag
          ? (isCrimson ? "rgba(180,45,62,0.45)" : "rgba(56,148,108,0.42)")
          : (isCrimson ? "rgba(88,12,24,0.45)" : "rgba(16,66,46,0.45)");
        ac.fillRect(x, y, 4, 4);
        bc.fillStyle = diag ? "#9a9a9a" : "#666666";
        bc.fillRect(x, y, 4, 4);
      }
    }
    // Rich embroidered golden geometric trim along the bottom hem (v near 0.86..0.96)
    ac.fillStyle = "#e8b948";
    bc.fillStyle = "#ececec";
    ac.fillRect(0, Math.round(size * 0.85), size, 6);
    ac.fillRect(0, Math.round(size * 0.94), size, 5);
    bc.fillRect(0, Math.round(size * 0.85), size, 6);
    bc.fillRect(0, Math.round(size * 0.94), size, 5);
    // Embroidered golden chevrons between trim bands
    ac.strokeStyle = "#f7d674";
    bc.strokeStyle = "#ffffff";
    ac.lineWidth = 3;
    bc.lineWidth = 3;
    ac.beginPath();
    bc.beginPath();
    for (let x = 0; x <= size; x += 16) {
      const yTop = Math.round(size * 0.88);
      const yBot = Math.round(size * 0.93);
      ac.moveTo(x, yBot); ac.lineTo(x + 8, yTop); ac.lineTo(x + 16, yBot);
      bc.moveTo(x, yBot); bc.lineTo(x + 8, yTop); bc.lineTo(x + 16, yBot);
    }
    ac.stroke();
    bc.stroke();
  } else if (kind === "carvedOak") {
    repeatX = 1;
    repeatY = 2;
    ac.fillStyle = "#7a4c2a";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    // Woodgrain fibers + plank seams
    for (let x = 0; x < size; x += 2) {
      const grain = Math.sin(x * 0.22) * 14 + Math.cos(x * 0.08) * 10;
      const r = Math.max(40, Math.min(220, Math.round(122 + grain)));
      const g = Math.max(25, Math.min(180, Math.round(76 + grain * 0.7)));
      const b = Math.max(15, Math.min(140, Math.round(42 + grain * 0.45)));
      ac.fillStyle = `rgb(${r},${g},${b})`;
      ac.fillRect(x, 0, 2, size);
      const bv = Math.round(128 + grain * 2.2);
      bc.fillStyle = `rgb(${bv},${bv},${bv})`;
      bc.fillRect(x, 0, 2, size);
    }
    ac.fillStyle = "rgba(38,20,10,0.65)";
    bc.fillStyle = "#303030";
    for (let px = 64; px < size; px += 64) {
      ac.fillRect(px - 1, 0, 3, size);
      bc.fillRect(px - 1, 0, 3, size);
    }
  } else if (kind === "cyberCarbon") {
    repeatX = 3;
    repeatY = 3;
    ac.fillStyle = "#1d2731";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#707070";
    bc.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 16) {
      for (let x = 0; x < size; x += 16) {
        const shift = ((y / 16) % 2) * 8;
        ac.fillStyle = "#2b3948";
        ac.fillRect((x + shift) % size, y, 7, 14);
        ac.fillStyle = "#151d26";
        ac.fillRect((x + shift + 8) % size, y + 1, 7, 14);
        bc.fillStyle = "#b0b0b0";
        bc.fillRect((x + shift) % size, y, 7, 14);
      }
    }
  }

  const out = {
    map: finalizeTex(THREE, albedo, { repeatX, repeatY, srgb: true }),
    bumpMap: finalizeTex(THREE, bump, { repeatX, repeatY, srgb: false }),
  };
  textureCache.set(kind, out);
  return out;
}

export const MATERIAL_PRESETS = {
  // Organic mushroom creature anatomy (100% opaque, plush)
  capPrimary: { color: 0xe0483e, roughness: 0.54, metalness: 0.02, emissive: 0x3a0e0a, emissiveIntensity: 0.14 },
  capSecondary: { color: 0xcf3b34, roughness: 0.58, metalness: 0.02, emissive: 0x2e0907, emissiveIntensity: 0.12 },
  capSpot: { color: 0xfaf0de, roughness: 0.66, metalness: 0.0, emissive: 0x3a2f22, emissiveIntensity: 0.12 },
  capGill: { color: 0xf0d6ad, roughness: 0.68, metalness: 0.0, emissive: 0x5c3c18, emissiveIntensity: 0.24 },
  stemSkin: { color: 0xf8eedc, roughness: 0.68, metalness: 0.0, emissive: 0x33271b, emissiveIntensity: 0.12 },
  stemSoft: { color: 0xf3e4cd, roughness: 0.72, metalness: 0.0, emissive: 0x2c2116, emissiveIntensity: 0.10 },
  stemShade: { color: 0xe2c7a4, roughness: 0.78, metalness: 0.0, emissive: 0x1e140c, emissiveIntensity: 0.06 },
  cheekBlush: { color: 0xf39484, roughness: 0.64, metalness: 0.0, emissive: 0x6b2218, emissiveIntensity: 0.18 },
  eyeDark: { color: 0x1a1315, roughness: 0.08, metalness: 0.08, emissive: 0x050304, emissiveIntensity: 0.04 },
  eyeCatchlight: { color: 0xffffff, roughness: 0.05, metalness: 0.0, emissive: 0xffffff, emissiveIntensity: 0.72 },
  browCocoa: { color: 0x4b3328, roughness: 0.62, metalness: 0.02, emissive: 0x140b07, emissiveIntensity: 0.05 },

  // AAA Textured Heroic Fantasy & Cyber Equipment Materials
  etchedSteel: { color: 0xdce7f3, roughness: 0.24, metalness: 0.86, emissive: 0x1c2836, emissiveIntensity: 0.14, texture: "etchedSteel", bumpScale: 0.014 },
  darkSteel: { color: 0x58687a, roughness: 0.30, metalness: 0.82, emissive: 0x101822, emissiveIntensity: 0.12, texture: "etchedSteel", bumpScale: 0.014 },
  filigreeGold: { color: 0xf4c855, roughness: 0.22, metalness: 0.90, emissive: 0x4d3408, emissiveIntensity: 0.20, texture: "filigreeGold", bumpScale: 0.016 },
  brassGold: { color: 0xe8b84c, roughness: 0.26, metalness: 0.84, emissive: 0x422d08, emissiveIntensity: 0.18, texture: "filigreeGold", bumpScale: 0.012 },
  leatherWarm: { color: 0x9b5e36, roughness: 0.62, metalness: 0.05, emissive: 0x221208, emissiveIntensity: 0.08, texture: "stitchedLeather", bumpScale: 0.018 },
  leatherDark: { color: 0x62391f, roughness: 0.66, metalness: 0.05, emissive: 0x160c05, emissiveIntensity: 0.06, texture: "stitchedLeather", bumpScale: 0.018 },
  tunicForest: { color: 0x2c825c, roughness: 0.76, metalness: 0.05, emissive: 0x0c281c, emissiveIntensity: 0.14, texture: "wovenFabricEmerald", bumpScale: 0.014 },
  capeFabric: { color: 0x2b7e59, roughness: 0.76, metalness: 0.05, emissive: 0x0c281c, emissiveIntensity: 0.16, texture: "wovenFabricEmerald", bumpScale: 0.016, doubleSide: true },
  royalCrimson: { color: 0xa82436, roughness: 0.72, metalness: 0.08, emissive: 0x350810, emissiveIntensity: 0.18, texture: "wovenFabricCrimson", bumpScale: 0.016, doubleSide: true },
  canvasSage: { color: 0xd0c6a6, roughness: 0.82, metalness: 0.0, emissive: 0x262218, emissiveIntensity: 0.08 },
  woodOak: { color: 0x875632, roughness: 0.68, metalness: 0.04, emissive: 0x1e1108, emissiveIntensity: 0.08, texture: "carvedOak", bumpScale: 0.020 },
  obsidianRoyal: { color: 0x241e33, roughness: 0.24, metalness: 0.72, emissive: 0x120a24, emissiveIntensity: 0.22, texture: "cyberCarbon", bumpScale: 0.014 },
  cyberCarbon: { color: 0x2a3745, roughness: 0.30, metalness: 0.65, emissive: 0x0c1824, emissiveIntensity: 0.16, texture: "cyberCarbon", bumpScale: 0.016 },

  // Glowing gems, runes, lenses & arcane cores
  bladeSilver: { color: 0xebf3fb, roughness: 0.16, metalness: 0.92, emissive: 0x283848, emissiveIntensity: 0.18, texture: "etchedSteel", bumpScale: 0.010 },
  goggleGlass: { color: 0x62ebff, roughness: 0.10, metalness: 0.22, emissive: 0x28c4de, emissiveIntensity: 0.82 },
  sapphireGem: { color: 0x38bdf8, roughness: 0.10, metalness: 0.25, emissive: 0x1d9bf0, emissiveIntensity: 1.05 },
  sporeGlow: { color: 0x67f2b8, roughness: 0.14, metalness: 0.12, emissive: 0x3ce69c, emissiveIntensity: 1.1 },
  emberGlow: { color: 0xffa834, roughness: 0.14, metalness: 0.18, emissive: 0xff6b1a, emissiveIntensity: 1.2 },
  astralViolet: { color: 0xc084fc, roughness: 0.12, metalness: 0.2, emissive: 0xa855f7, emissiveIntensity: 1.18 },
  lanternAmber: { color: 0xffd56b, roughness: 0.16, metalness: 0.1, emissive: 0xffaa2b, emissiveIntensity: 1.18 },
  potionRuby: { color: 0xf43f5e, roughness: 0.14, metalness: 0.1, emissive: 0xe11d48, emissiveIntensity: 0.85 },
  haloGold: { color: 0xfce078, roughness: 0.16, metalness: 0.72, emissive: 0xf2b738, emissiveIntensity: 1.12 },

  // Backwards-compatible aliases
  darkCore: { color: 0xf3e4cd, roughness: 0.72, metalness: 0.0 },
  eyeGlow: { color: 0x67f2b8, roughness: 0.14, metalness: 0.12, emissive: 0x3ce69c, emissiveIntensity: 0.95 },
  browDark: { color: 0x4b3328, roughness: 0.62, metalness: 0.02 },
  steelPlate: { color: 0xdce7f3, roughness: 0.24, metalness: 0.86, texture: "etchedSteel", bumpScale: 0.014 },
  goldTrim: { color: 0xf4c855, roughness: 0.22, metalness: 0.90, texture: "filigreeGold", bumpScale: 0.014 },
  energyCyan: { color: 0x38bdf8, roughness: 0.14, metalness: 0.2, emissive: 0x22a8e8, emissiveIntensity: 1.05 },
  leather: { color: 0x9b5e36, roughness: 0.62, metalness: 0.05, texture: "stitchedLeather", bumpScale: 0.018 },
  woodStaff: { color: 0x875632, roughness: 0.68, metalness: 0.04, texture: "carvedOak", bumpScale: 0.020 },
  bladeEdge: { color: 0xebf3fb, roughness: 0.16, metalness: 0.92, texture: "etchedSteel", bumpScale: 0.010 },
  packAccent: { color: 0xffd56b, roughness: 0.18, metalness: 0.1, emissive: 0xffaa2b, emissiveIntensity: 0.9 },
};

export function createMaterialLibrary(THREE, paletteOverrides = {}) {
  const cache = new Map();

  function get(key) {
    if (cache.has(key)) return cache.get(key);
    const base = MATERIAL_PRESETS[key] || MATERIAL_PRESETS.stemSkin;
    const override = paletteOverrides[key] || {};
    const cfg = { ...base, ...override };
    const texSet = cfg.texture ? createProceduralTextureSet(THREE, cfg.texture) : null;

    const mat = new THREE.MeshStandardMaterial({
      color: cfg.color,
      roughness: cfg.roughness ?? 0.65,
      metalness: cfg.metalness ?? 0.02,
      emissive: cfg.emissive ?? 0x000000,
      emissiveIntensity: cfg.emissiveIntensity ?? 0,
      side: cfg.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      transparent: false,
      opacity: 1.0,
      depthWrite: true,
      ...(texSet ? { map: texSet.map, bumpMap: texSet.bumpMap, bumpScale: cfg.bumpScale ?? 0.014 } : {}),
    });
    cache.set(key, mat);
    return mat;
  }

  function setPalette(nextOverrides = {}) {
    for (const [key, override] of Object.entries(nextOverrides)) {
      const mat = cache.get(key);
      if (!mat) continue;
      if (override.color != null) mat.color.setHex(override.color);
      if (override.emissive != null) mat.emissive.setHex(override.emissive);
      if (override.emissiveIntensity != null) mat.emissiveIntensity = override.emissiveIntensity;
      if (override.roughness != null) mat.roughness = override.roughness;
      if (override.metalness != null) mat.metalness = override.metalness;
    }
  }

  function dispose() {
    for (const mat of cache.values()) {
      try { mat.dispose(); } catch {}
    }
    cache.clear();
  }

  return { get, setPalette, dispose, size: () => cache.size };
}
