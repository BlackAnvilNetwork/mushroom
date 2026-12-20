/**
 * Production Physical PBR Material & 512px Procedural Texture Library
 * for the 3D Volumetric SVG-Ribbon Mushroom Adventurer Engine.
 *
 * Strict Lookdev Spec:
 *   - steel:   #6f7c8f, metalness 0.70, roughness 0.40 (512px brushed roughnessMap 0.35-0.50)
 *   - gold:    #d9a441, metalness 0.85, roughness 0.30
 *   - cloth:   MeshPhysicalMaterial, roughness 0.85, metalness 0, sheen 0.5 (512px weave bumpMap)
 *   - leather: roughness 0.60, metalness 0
 *   - skin:    roughness 0.75, metalness 0 (mitts 14% darker than body)
 *   - cap:     MeshPhysicalMaterial, roughness 0.45, clearcoat 0.3, clearcoatRoughness 0.4,
 *              sheen 1.0, sheenColor #ffb59a, sheenRoughness 0.5 (512px mottled bumpMap)
 *   - Value bounds: no base color darker than #2a2a2a or lighter than #f0f0f0
 *   - Face decals: emissiveIntensity 0.25 so cap brim shadow never kills expression
 */

// Step 2 — Cape Cloth Texture Constants (anti-moire, mipmapped, max anisotropy)
const CAPE_BUMP_SCALE = 0.012; // strictly <= 0.02
let configuredMaxAnisotropy = 8;

const textureCache = new Map();

function makeCanvas(size = 512) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  return c;
}

function finalizeTex(THREE, canvas, { repeatX = 1, repeatY = 1, srgb = false, anisotropy = configuredMaxAnisotropy } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  if (THREE.LinearMipmapLinearFilter) tex.minFilter = THREE.LinearMipmapLinearFilter;
  if (THREE.LinearFilter) tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, anisotropy || 1);
  if (srgb && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Deterministic fast hash for repeatable 512px procedural noise (zero Math.random flicker)
function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Clamp RGB channels strictly inside [#2a2a2a .. #f0f0f0] unless explicitly marked as tiny dark trim.
 */
export function clampBaseColor(hex, allowDarkTrim = false) {
  const lo = allowDarkTrim ? 0x1e : 0x2a;
  const hi = 0xf0;
  const r = Math.max(lo, Math.min(hi, (hex >> 16) & 0xff));
  const g = Math.max(lo, Math.min(hi, (hex >> 8) & 0xff));
  const b = Math.max(lo, Math.min(hi, hex & 0xff));
  return (r << 16) | (g << 8) | b;
}

function createProceduralTextureSet(THREE, kind) {
  if (typeof document === "undefined") return null;
  if (textureCache.has(kind)) return textureCache.get(kind);

  const size = 512;

  if (kind === "capMottle") {
    const bump = makeCanvas(size);
    if (!bump) return null;
    const bc = bump.getContext("2d");
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    // Faint organic mottled velvet bump across 512x512
    for (let i = 0; i < 650; i++) {
      const x = hash2(i, 1.3) * size;
      const y = hash2(i, 7.9) * size;
      const r = 6 + hash2(i, 13.7) * 26;
      const bright = hash2(i, 23.1) > 0.5;
      const g = bc.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, bright ? "rgba(156,156,156,0.16)" : "rgba(104,104,104,0.16)");
      g.addColorStop(1, "rgba(128,128,128,0)");
      bc.fillStyle = g;
      bc.beginPath();
      bc.arc(x, y, r, 0, Math.PI * 2);
      bc.fill();
    }
    const set = {
      bumpMap: finalizeTex(THREE, bump, { repeatX: 1, repeatY: 1, srgb: false }),
    };
    textureCache.set(kind, set);
    return set;
  }

  if (kind === "etchedSteel") {
    const rough = makeCanvas(size);
    const bump = makeCanvas(size);
    if (!rough || !bump) return null;
    const rc = rough.getContext("2d");
    const bc = bump.getContext("2d");
    // Brushed steel roughnessMap strictly varying 0.35 - 0.50 (grayscale 89..128 out of 255)
    rc.fillStyle = "rgb(106,106,106)";
    rc.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      const n = hash2(y * 0.37, 4.1);
      const wave = Math.sin(y * 0.08) * 0.5 + 0.5;
      // 0.35..0.50 -> 89..128
      const rv = Math.round(89 + (n * 0.65 + wave * 0.35) * 39);
      rc.fillStyle = `rgb(${rv},${rv},${rv})`;
      rc.fillRect(0, y, size, 2);
      const bv = Math.round(120 + (n - 0.5) * 18);
      bc.fillStyle = `rgb(${bv},${bv},${bv})`;
      bc.fillRect(0, y, size, 2);
    }
    // Fine horizontal brush micro-streaks still strictly inside [89..128]
    for (let i = 0; i < 420; i++) {
      const x = hash2(i, 2.1) * size;
      const y = hash2(i, 9.4) * size;
      const len = 36 + hash2(i, 5.7) * 120;
      const rv = Math.round(90 + hash2(i, 19.3) * 37);
      rc.fillStyle = `rgba(${rv},${rv},${rv},0.55)`;
      rc.fillRect(x, y, len, 1.5);
    }
    const set = {
      roughnessMap: finalizeTex(THREE, rough, { repeatX: 2, repeatY: 2, srgb: false }),
      bumpMap: finalizeTex(THREE, bump, { repeatX: 2, repeatY: 2, srgb: false }),
    };
    textureCache.set(kind, set);
    return set;
  }

  if (kind === "wovenFabricEmerald" || kind === "wovenFabricCrimson") {
    const isCrimson = kind === "wovenFabricCrimson";
    const albedo = makeCanvas(size);
    const bump = makeCanvas(size);
    if (!albedo || !bump) return null;
    const ac = albedo.getContext("2d");
    const bc = bump.getContext("2d");

    ac.fillStyle = isCrimson ? "#8f2c33" : "#2f6b4b";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);

    // Soft low-frequency woven wool/velvet cloth (zero high-frequency diagonal grid -> zero moire!)
    const grad = ac.createLinearGradient(0, 0, 0, size);
    if (isCrimson) {
      grad.addColorStop(0, "#7c262d");
      grad.addColorStop(0.55, "#8f2e36");
      grad.addColorStop(1, "#6e2027");
    } else {
      grad.addColorStop(0, "#295e41");
      grad.addColorStop(0.55, "#326f4e");
      grad.addColorStop(1, "#245239");
    }
    ac.fillStyle = grad;
    ac.fillRect(0, 0, size, size);

    // Subtle organic fiber variation (broad soft dabs — never aliases into stripes)
    for (let i = 0; i < 420; i++) {
      const x = hash2(i, 3.1) * size;
      const y = hash2(i, 11.7) * size;
      const r = 8 + hash2(i, 19.3) * 18;
      const light = hash2(i, 29.9) > 0.5;
      const g = ac.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, light ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.04)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ac.fillStyle = g;
      ac.beginPath(); ac.arc(x, y, r, 0, Math.PI * 2); ac.fill();

      const bg = bc.createRadialGradient(x, y, 0, x, y, r);
      bg.addColorStop(0, light ? "rgba(146,146,146,0.14)" : "rgba(110,110,110,0.14)");
      bg.addColorStop(1, "rgba(128,128,128,0)");
      bc.fillStyle = bg;
      bc.beginPath(); bc.arc(x, y, r, 0, Math.PI * 2); bc.fill();
    }

    // Embroidered golden geometric hem border along bottom edge (y = 0.85*h..0.97*h -> v = 0.03..0.15)
    const hemY = Math.floor(size * 0.86);
    ac.fillStyle = "#d9a441";
    ac.fillRect(0, hemY + 38, size, 10);
    ac.fillRect(0, hemY, size, 5);
    for (let x = 0; x < size; x += 32) {
      ac.beginPath();
      ac.moveTo(x, hemY + 34);
      ac.lineTo(x + 16, hemY + 10);
      ac.lineTo(x + 32, hemY + 34);
      ac.strokeStyle = "#e8be63";
      ac.lineWidth = 4;
      ac.stroke();
      bc.fillStyle = "#c8c8c8";
      bc.fillRect(x + 12, hemY + 10, 8, 24);
    }

    const set = {
      map: finalizeTex(THREE, albedo, { repeatX: 1, repeatY: 1, srgb: true }),
      bumpMap: finalizeTex(THREE, bump, { repeatX: 2, repeatY: 2, srgb: false }),
    };
    textureCache.set(kind, set);
    return set;
  }

  if (kind === "clothWeaveOnly") {
    const bump = makeCanvas(size);
    if (!bump) return null;
    const bc = bump.getContext("2d");
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    const step = 4;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        bc.fillStyle = ((x + y) / step) % 4 < 2 ? "#9a9a9a" : "#666666";
        bc.fillRect(x, y, step, step);
      }
    }
    const set = {
      bumpMap: finalizeTex(THREE, bump, { repeatX: 3, repeatY: 3, srgb: false }),
    };
    textureCache.set(kind, set);
    return set;
  }

  if (kind === "stitchedLeather") {
    const albedo = makeCanvas(size);
    const bump = makeCanvas(size);
    if (!albedo || !bump) return null;
    const ac = albedo.getContext("2d");
    const bc = bump.getContext("2d");
    ac.fillStyle = "#7a4d2f";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    for (let y = 6; y < size; y += 12) {
      for (let x = 6; x < size; x += 12) {
        const jx = x + ((y / 12) % 2) * 5;
        const n = hash2(x, y);
        ac.fillStyle = n > 0.5 ? "rgba(154,104,66,0.22)" : "rgba(70,44,28,0.24)";
        ac.beginPath(); ac.arc(jx % size, y, 4.5, 0, Math.PI * 2); ac.fill();
        bc.fillStyle = n > 0.5 ? "#969696" : "#6c6c6c";
        bc.beginPath(); bc.arc(jx % size, y, 4.5, 0, Math.PI * 2); bc.fill();
      }
    }
    // Stitched seam lines
    ac.strokeStyle = "#d9b482";
    ac.lineWidth = 3;
    ac.setLineDash([12, 8]);
    ac.beginPath(); ac.moveTo(0, 26); ac.lineTo(size, 26); ac.stroke();
    ac.beginPath(); ac.moveTo(0, size - 26); ac.lineTo(size, size - 26); ac.stroke();
    ac.setLineDash([]);
    const set = {
      map: finalizeTex(THREE, albedo, { repeatX: 2, repeatY: 2, srgb: true }),
      bumpMap: finalizeTex(THREE, bump, { repeatX: 2, repeatY: 2, srgb: false }),
    };
    textureCache.set(kind, set);
    return set;
  }

  if (kind === "carvedOak") {
    const albedo = makeCanvas(size);
    const bump = makeCanvas(size);
    if (!albedo || !bump) return null;
    const ac = albedo.getContext("2d");
    const bc = bump.getContext("2d");
    ac.fillStyle = "#8a5a36";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 3) {
      const grain = Math.sin(x * 0.09) * 16 + Math.cos(x * 0.03) * 10;
      const r = Math.max(42, Math.min(240, Math.round(138 + grain)));
      const g = Math.max(42, Math.min(240, Math.round(90 + grain * 0.72)));
      const b = Math.max(42, Math.min(240, Math.round(56 + grain * 0.5)));
      ac.fillStyle = `rgb(${r},${g},${b})`;
      ac.fillRect(x, 0, 3, size);
      const bv = Math.round(128 + grain * 1.1);
      bc.fillStyle = `rgb(${bv},${bv},${bv})`;
      bc.fillRect(x, 0, 3, size);
    }
    // Plank seams
    ac.fillStyle = "rgba(44,30,22,0.55)";
    bc.fillStyle = "#484848";
    for (let x = 128; x < size; x += 128) {
      ac.fillRect(x - 2, 0, 4, size);
      bc.fillRect(x - 2, 0, 4, size);
    }
    const set = {
      map: finalizeTex(THREE, albedo, { repeatX: 1, repeatY: 1, srgb: true }),
      bumpMap: finalizeTex(THREE, bump, { repeatX: 1, repeatY: 1, srgb: false }),
    };
    textureCache.set(kind, set);
    return set;
  }

  if (kind === "cyberCarbon") {
    const albedo = makeCanvas(size);
    const bump = makeCanvas(size);
    if (!albedo || !bump) return null;
    const ac = albedo.getContext("2d");
    const bc = bump.getContext("2d");
    ac.fillStyle = "#3c4654";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    const cell = 16;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const alt = ((x / cell) + (y / cell)) % 2 === 0;
        ac.fillStyle = alt ? "#4a5666" : "#343e4a";
        ac.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        bc.fillStyle = alt ? "#969696" : "#6c6c6c";
        bc.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      }
    }
    const set = {
      map: finalizeTex(THREE, albedo, { repeatX: 3, repeatY: 3, srgb: true }),
      bumpMap: finalizeTex(THREE, bump, { repeatX: 3, repeatY: 3, srgb: false }),
    };
    textureCache.set(kind, set);
    return set;
  }

  return null;
}

/**
 * Exact PBR material presets adhering to Macks's lookdev specification.
 * All base colors strictly within #2a2a2a..#f0f0f0 (dark only on tiny trim).
 */
export const MATERIAL_PRESETS = {
  // ---- Mushroom Cap (MeshPhysicalMaterial soft-tissue clearcoat + sheen + 512px mottle bump) ----
  capPrimary: {
    physical: true,
    color: 0xd44b3c,
    roughness: 0.45,
    metalness: 0.0,
    clearcoat: 0.3,
    clearcoatRoughness: 0.4,
    sheen: 1.0,
    sheenColor: 0xffb59a,
    sheenRoughness: 0.5,
    textureKind: "capMottle",
    bumpScale: 0.008,
  },
  capSecondary: {
    physical: true,
    color: 0xc23f32,
    roughness: 0.45,
    metalness: 0.0,
    clearcoat: 0.3,
    clearcoatRoughness: 0.4,
    sheen: 1.0,
    sheenColor: 0xffb59a,
    sheenRoughness: 0.5,
    textureKind: "capMottle",
    bumpScale: 0.008,
  },
  capSpot: {
    color: 0xede6d8,
    roughness: 0.72,
    metalness: 0.0,
  },
  gillCream: {
    color: 0xe6d3b3,
    roughness: 0.75,
    metalness: 0.0,
  },

  // ---- Organic Skin & Mitts (roughness 0.75, metalness 0; mitts 14% darker than body) ----
  stemSkin: {
    color: 0xe6dfd3,
    roughness: 0.75,
    metalness: 0.0,
  },
  stemSoft: {
    color: 0xdcd3c4,
    roughness: 0.75,
    metalness: 0.0,
  },
  stemShade: {
    color: 0xd0c5b4,
    roughness: 0.75,
    metalness: 0.0,
  },
  mittSkin: {
    color: 0xc2b5a0, // ~15% darker than stemSkin #e6dfd3 so hands read cleanly against skin & armor
    roughness: 0.75,
    metalness: 0.0,
  },

  // ---- Face Decals (emissiveIntensity 0.25 so cap brim shadow never kills expression) ----
  eyeDark: {
    color: 0x2e2826,
    emissive: 0x2e2826,
    emissiveIntensity: 0.25,
    roughness: 0.22,
    metalness: 0.05,
    allowDarkTrim: true,
  },
  eyeCatchlight: {
    color: 0xeeeeee,
    emissive: 0xeeeeee,
    emissiveIntensity: 0.25,
    roughness: 0.15,
    metalness: 0.0,
  },
  cheekBlush: {
    color: 0xe68c86,
    emissive: 0xe68c86,
    emissiveIntensity: 0.25,
    roughness: 0.70,
    metalness: 0.0,
  },
  browCocoa: {
    color: 0x4d382e,
    emissive: 0x4d382e,
    emissiveIntensity: 0.25,
    roughness: 0.65,
    metalness: 0.0,
  },

  // ---- Steel (#6f7c8f, metalness 0.70, roughness 0.40 + 512px brushed roughnessMap 0.35-0.50) ----
  etchedSteel: {
    color: 0x6f7c8f,
    metalness: 0.70,
    roughness: 0.40,
    textureKind: "etchedSteel",
    bumpScale: 0.008,
  },
  armorSteel: {
    color: 0x6f7c8f,
    metalness: 0.70,
    roughness: 0.40,
    textureKind: "etchedSteel",
    bumpScale: 0.008,
  },
  bladeSteel: {
    color: 0x7a889c,
    metalness: 0.70,
    roughness: 0.40,
    textureKind: "etchedSteel",
    bumpScale: 0.006,
  },

  // ---- Gold (#d9a441, metalness 0.85, roughness 0.30) ----
  filigreeGold: {
    color: 0xd9a441,
    metalness: 0.85,
    roughness: 0.30,
  },
  armorGold: {
    color: 0xd9a441,
    metalness: 0.85,
    roughness: 0.30,
  },
  brassWarm: {
    color: 0xd9a441,
    metalness: 0.85,
    roughness: 0.30,
  },

  // ---- Cloth (MeshPhysicalMaterial, roughness 0.85, metalness 0, sheen 0.5 + 512px weave bump) ----
  wovenFabricEmerald: {
    physical: true,
    color: 0x3a7a56,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    sheenColor: 0x78c498,
    sheenRoughness: 0.65,
    textureKind: "wovenFabricEmerald",
    bumpScale: CAPE_BUMP_SCALE,
    doubleSide: true,
  },
  wovenFabricCrimson: {
    physical: true,
    color: 0x9c343c,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    sheenColor: 0xe08088,
    sheenRoughness: 0.65,
    textureKind: "wovenFabricCrimson",
    bumpScale: CAPE_BUMP_SCALE,
    doubleSide: true,
  },
  clothForest: {
    physical: true,
    color: 0x366e4e,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    sheenColor: 0x72ba92,
    sheenRoughness: 0.65,
    textureKind: "clothWeaveOnly",
    bumpScale: CAPE_BUMP_SCALE,
  },
  clothCrimson: {
    physical: true,
    color: 0x96323a,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    sheenColor: 0xd87c84,
    sheenRoughness: 0.65,
    textureKind: "clothWeaveOnly",
    bumpScale: CAPE_BUMP_SCALE,
  },
  canvasRoll: {
    physical: true,
    color: 0xdacfb9,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    textureKind: "clothWeaveOnly",
    bumpScale: 0.01,
  },

  // ---- Leather (roughness 0.60, metalness 0) ----
  stitchedLeather: {
    color: 0x825436,
    roughness: 0.60,
    metalness: 0.0,
    textureKind: "stitchedLeather",
    bumpScale: CAPE_BUMP_SCALE,
  },
  leatherBrown: {
    color: 0x7c4f32,
    roughness: 0.60,
    metalness: 0.0,
    textureKind: "stitchedLeather",
    bumpScale: 0.01,
  },
  leatherDark: {
    color: 0x52392b,
    roughness: 0.60,
    metalness: 0.0,
  },

  // ---- Wood & Carbon ----
  carvedOak: {
    color: 0x8f5e3b,
    roughness: 0.65,
    metalness: 0.0,
    textureKind: "carvedOak",
    bumpScale: CAPE_BUMP_SCALE,
  },
  woodWarm: {
    color: 0x8a5b39,
    roughness: 0.65,
    metalness: 0.0,
    textureKind: "carvedOak",
    bumpScale: 0.01,
  },
  cyberCarbon: {
    color: 0x455162,
    metalness: 0.65,
    roughness: 0.38,
    textureKind: "cyberCarbon",
    bumpScale: 0.01,
  },

  // ---- Deliberate Symmetric Rune Lines & Lanterns (zero stray flecks) ----
  bladeGlow: {
    color: 0x6cd8ee,
    emissive: 0x46c4e2,
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.1,
  },
  emberGlow: {
    color: 0xeca644,
    emissive: 0xe6882e,
    emissiveIntensity: 0.70,
    roughness: 0.25,
    metalness: 0.15,
  },
  astralGlow: {
    color: 0x9c7ef0,
    emissive: 0x8464e8,
    emissiveIntensity: 0.70,
    roughness: 0.22,
    metalness: 0.1,
  },
  crystalGlow: {
    color: 0x6ed4b8,
    emissive: 0x4ec4a4,
    emissiveIntensity: 0.65,
    roughness: 0.22,
    metalness: 0.1,
  },
  lanternWarm: {
    color: 0xeece7a,
    emissive: 0xe6b448,
    emissiveIntensity: 0.75,
    roughness: 0.22,
    metalness: 0.05,
  },
  potionRuby: {
    color: 0xd84c68,
    emissive: 0xc23854,
    emissiveIntensity: 0.50,
    roughness: 0.22,
    metalness: 0.05,
  },
  goggleGlass: {
    color: 0x84d2e4,
    emissive: 0x4a9ab0,
    emissiveIntensity: 0.30,
    roughness: 0.18,
    metalness: 0.15,
  },
  haloGlow: {
    color: 0xeed076,
    emissive: 0xd9a441,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.6,
  },

  // Exact material aliases used by equipment catalog
  bladeSilver: { color: 0x7a889c, metalness: 0.70, roughness: 0.40, textureKind: "etchedSteel", bumpScale: 0.006 },
  darkSteel: { color: 0x5c687a, metalness: 0.70, roughness: 0.40, textureKind: "etchedSteel", bumpScale: 0.008 },
  sapphireGem: { color: 0x6cd8ee, emissive: 0x46c4e2, emissiveIntensity: 0.65, roughness: 0.25, metalness: 0.1 },
  woodOak: { color: 0x8f5e3b, roughness: 0.65, metalness: 0.0, textureKind: "carvedOak", bumpScale: 0.012 },
  sporeGlow: { color: 0x6ed4b8, emissive: 0x4ec4a4, emissiveIntensity: 0.65, roughness: 0.22, metalness: 0.1 },
  cyberCyan: { color: 0x6cd8ee, emissive: 0x46c4e2, emissiveIntensity: 0.65, roughness: 0.25, metalness: 0.1 },
  obsidianDark: { color: 0x3b4452, metalness: 0.70, roughness: 0.40, textureKind: "etchedSteel", bumpScale: 0.008 },

  // Complete equipment catalog material aliases (all strictly adhering to PBR & #2a2a2a..#f0f0f0 bounds)
  capeFabric: {
    physical: true,
    color: 0x3a7a56,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    sheenColor: 0x78c498,
    sheenRoughness: 0.65,
    textureKind: "wovenFabricEmerald",
    bumpScale: CAPE_BUMP_SCALE,
    doubleSide: true,
  },
  royalCrimson: {
    physical: true,
    color: 0x9c343c,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    sheenColor: 0xe08088,
    sheenRoughness: 0.65,
    textureKind: "wovenFabricCrimson",
    bumpScale: CAPE_BUMP_SCALE,
    doubleSide: true,
  },
  tunicForest: {
    physical: true,
    color: 0x366e4e,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    sheenColor: 0x72ba92,
    sheenRoughness: 0.65,
    textureKind: "clothWeaveOnly",
    bumpScale: CAPE_BUMP_SCALE,
  },
  leatherWarm: {
    color: 0x825436,
    roughness: 0.60,
    metalness: 0.0,
    textureKind: "stitchedLeather",
    bumpScale: CAPE_BUMP_SCALE,
  },
  canvasSage: {
    physical: true,
    color: 0xd6ccb6,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.5,
    sheenColor: 0xede6d8,
    sheenRoughness: 0.65,
    textureKind: "clothWeaveOnly",
    bumpScale: 0.01,
  },
  haloGold: {
    color: 0xd9a441,
    emissive: 0xd9a441,
    emissiveIntensity: 0.45,
    metalness: 0.85,
    roughness: 0.30,
  },
  lanternAmber: {
    color: 0xeece7a,
    emissive: 0xe6b448,
    emissiveIntensity: 0.75,
    roughness: 0.22,
    metalness: 0.05,
  },
  astralViolet: {
    color: 0x9c7ef0,
    emissive: 0x8464e8,
    emissiveIntensity: 0.65,
    roughness: 0.22,
    metalness: 0.10,
  },
  obsidianRoyal: {
    color: 0x3e4858,
    metalness: 0.70,
    roughness: 0.40,
    textureKind: "etchedSteel",
    bumpScale: 0.008,
  },

  // Backward-compatible aliases
  core: { color: 0xe6dfd3, roughness: 0.75, metalness: 0.0 },
  shell: { color: 0xd44b3c, roughness: 0.45, metalness: 0.0 },
  accent: { color: 0xd9a441, roughness: 0.30, metalness: 0.85 },
  cloth: { physical: true, color: 0x3a7a56, roughness: 0.85, metalness: 0.0, sheen: 0.5 },
  metal: { color: 0x6f7c8f, roughness: 0.40, metalness: 0.70 },
  weapon: { color: 0x7a889c, roughness: 0.40, metalness: 0.70 },
  shield: { color: 0x8f5e3b, roughness: 0.65, metalness: 0.0 },
  glow: { color: 0x6cd8ee, emissive: 0x46c4e2, emissiveIntensity: 0.65, roughness: 0.25, metalness: 0.1 },
  leather: { color: 0x825436, roughness: 0.60, metalness: 0.0 },
};

/**
 * Creates a reusable PBR material library with 512px procedural CanvasTextures
 * and strict value-bound enforcement.
 */
export function createMaterialLibrary(THREE, overrides = {}, options = {}) {
  if (options.maxAnisotropy && options.maxAnisotropy > 0) {
    configuredMaxAnisotropy = options.maxAnisotropy;
  }
  const materials = new Map();

  for (const [key, base] of Object.entries(MATERIAL_PRESETS)) {
    const cfg = { ...base, ...(overrides[key] || {}) };
    const safeColor = clampBaseColor(cfg.color, Boolean(cfg.allowDarkTrim));
    const texSet = cfg.textureKind ? createProceduralTextureSet(THREE, cfg.textureKind) : null;

    const opts = {
      color: safeColor,
      metalness: cfg.metalness ?? 0.0,
      roughness: cfg.roughness ?? 0.6,
      side: cfg.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      transparent: false,
      opacity: 1.0,
      depthWrite: true,
    };

    if (cfg.emissive !== undefined) {
      opts.emissive = cfg.emissive;
      opts.emissiveIntensity = cfg.emissiveIntensity ?? 0.25;
    }

    if (texSet?.map) {
      opts.map = texSet.map;
      // Preserve neutral white multiplier when albedo map carries color, while staying <= #f0f0f0
      opts.color = 0xf0f0f0;
    }
    if (texSet?.bumpMap) {
      opts.bumpMap = texSet.bumpMap;
      opts.bumpScale = cfg.bumpScale ?? 0.01;
    }
    if (texSet?.roughnessMap) {
      opts.roughnessMap = texSet.roughnessMap;
      // roughnessMap already encodes 0.35..0.50 (89..128/255), so scalar roughness = 1.0 keeps effective roughness in 0.35..0.50!
      opts.roughness = 1.0;
    }

    let mat;
    if (cfg.physical && typeof THREE.MeshPhysicalMaterial === "function") {
      if (cfg.clearcoat !== undefined) opts.clearcoat = cfg.clearcoat;
      if (cfg.clearcoatRoughness !== undefined) opts.clearcoatRoughness = cfg.clearcoatRoughness;
      if (cfg.sheen !== undefined) opts.sheen = cfg.sheen;
      if (cfg.sheenColor !== undefined) opts.sheenColor = new THREE.Color(cfg.sheenColor);
      if (cfg.sheenRoughness !== undefined) opts.sheenRoughness = cfg.sheenRoughness;
      mat = new THREE.MeshPhysicalMaterial(opts);
    } else {
      mat = new THREE.MeshStandardMaterial(opts);
    }

    mat.name = `ribbon_mat_${key}`;
    mat.userData = { materialKey: key, effectiveRoughnessRange: texSet?.roughnessMap ? [0.35, 0.5] : null };
    materials.set(key, mat);
  }

  return {
    get(key) {
      return materials.get(key) || materials.get("stemSkin");
    },
    all() {
      return [...materials.values()];
    },
    dispose() {
      for (const m of materials.values()) m.dispose();
      materials.clear();
    },
  };
}
