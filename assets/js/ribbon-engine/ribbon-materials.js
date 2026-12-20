/**
 * Painterly-PBR Material & 512px Procedural Texture Library
 * calibrated directly to the Mushroom Knight / Ranger / Mage Concept Art Sheets.
 *
 * Key Lookdev Specs:
 *   - cap:      saturated painterly red-orange (#e2452f / #c9331a), clearcoat <= 0.12, sheen <= 0.25
 *   - gills:    warm creamy beige (#d9be97) ridges over warm dark-umber (#6e4e32) shadowed ceiling
 *   - eyes:     512px glossy dark espresso/chestnut iris with ONE crisp round white specular highlight
 *   - steel:    dark brushed gunmetal (#4c535e), metalness 0.72, roughness 0.38 (512px roughnessMap 0.34-0.48)
 *   - blade:    clean forged matte steel (#8a929e), metalness 0.76, roughness 0.32
 *   - gold:     warm antique gold/brass (#c9963b), metalness 0.85, roughness 0.30
 *   - cloth:    MeshPhysicalMaterial soft wool/velvet, roughness 0.84, sheen 0.42, anti-moire bumpScale <= 0.012
 *   - leather:  saddle-brown (#5c3a21), roughness 0.65, metalness 0
 *   - skin:     warm ivory-cream (#efe0c8), roughness 0.74, metalness 0 (mitts ~15% darker #cbb99e)
 */

import { createPainterlyTextures, createPainterlyMaterials } from "./archetypes/painterly-textures.js";


// Tunable Material Constants
const CAPE_BUMP_SCALE = 0.010;            // strictly <= 0.02 (anti-moire)
const CAP_CLEARCOAT = 0.10;               // strictly <= 0.15
const CAP_SHEEN = 0.22;                   // strictly <= 0.30
const EYE_TEX_SIZE = 512;
const DEFAULT_TEX_SIZE = 512;

let configuredMaxAnisotropy = 8;
const textureCache = new Map();

function makeCanvas(size = DEFAULT_TEX_SIZE) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  return c;
}

function finalizeTex(THREE, canvas, { repeatX = 1, repeatY = 1, srgb = false, clamp = false, anisotropy = configuredMaxAnisotropy } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  if (THREE.LinearMipmapLinearFilter) tex.minFilter = THREE.LinearMipmapLinearFilter;
  if (THREE.LinearFilter) tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, anisotropy || 1);
  if (srgb && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function clampBaseColor(hex, allowDarkTrim = false) {
  const lo = allowDarkTrim ? 0x16 : 0x26;
  const hi = 0xf2;
  const r = Math.max(lo, Math.min(hi, (hex >> 16) & 0xff));
  const g = Math.max(lo, Math.min(hi, (hex >> 8) & 0xff));
  const b = Math.max(lo, Math.min(hi, hex & 0xff));
  return (r << 16) | (g << 8) | b;
}

function createProceduralTextureSet(THREE, kind) {
  if (typeof document === "undefined") return null;
  if (textureCache.has(kind)) return textureCache.get(kind);

  const size = (kind === "eyeGlossy" || kind === "eyeViolet" || kind === "headFaceSkin") ? EYE_TEX_SIZE : DEFAULT_TEX_SIZE;

  if (kind === "eyeGlossy" || kind === "eyeViolet") {
    const c = makeCanvas(size);
    if (!c) return null;
    const ctx = c.getContext("2d");
    const cx = size * 0.5;
    const cy = size * 0.5;
    const isViolet = kind === "eyeViolet";

    // Deep rich dark base across entire sphere
    ctx.fillStyle = isViolet ? "#140928" : "#180a04";
    ctx.fillRect(0, 0, size, size);

    // Front-hemisphere chibi iris (u in [0.25..0.75], v in [0.06..0.94])
    // Rich warm amber-chestnut (espresso) or luminous royal amethyst (violet) lower iris glow
    const irisGrad = ctx.createRadialGradient(
      cx, cy + size * 0.14, size * 0.02,
      cx, cy + size * 0.04, size * 0.30
    );
    if (isViolet) {
      irisGrad.addColorStop(0.0, "#cf8eff");
      irisGrad.addColorStop(0.28, "#8c44e0");
      irisGrad.addColorStop(0.62, "#3c1870");
      irisGrad.addColorStop(1.0, "#140928");
    } else {
      irisGrad.addColorStop(0.0, "#eb8e34");
      irisGrad.addColorStop(0.28, "#a84e18");
      irisGrad.addColorStop(0.62, "#3b1708");
      irisGrad.addColorStop(1.0, "#160904");
    }
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy + size * 0.03, size * 0.23, size * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle warm/amethyst lower crescent rim ring for jewel-like depth
    ctx.strokeStyle = isViolet ? "rgba(218, 170, 255, 0.55)" : "rgba(255, 190, 110, 0.55)";
    ctx.lineWidth = size * 0.016;
    ctx.beginPath();
    ctx.ellipse(cx, cy + size * 0.03, size * 0.195, size * 0.36, 0, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();

    // Crisp deep dark upper pupil
    ctx.fillStyle = isViolet ? "#0d061c" : "#110602";
    ctx.beginPath();
    ctx.ellipse(cx, cy - size * 0.05, size * 0.135, size * 0.235, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft upper eyelid shadow for glossy depth
    const topShade = ctx.createLinearGradient(0, 0, 0, size * 0.44);
    topShade.addColorStop(0, isViolet ? "rgba(10,4,22,0.86)" : "rgba(14,5,2,0.84)");
    topShade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = topShade;
    ctx.fillRect(0, 0, size, size * 0.44);

    // ONE bold crisp glossy upper-left white specular highlight
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(cx - size * 0.068, cy - size * 0.155, size * 0.058, size * 0.088, -0.22, 0, Math.PI * 2);
    ctx.fill();

    // Tiny soft lower-right bounce dot for lively chibi sparkle
    ctx.fillStyle = isViolet ? "rgba(240, 224, 255, 0.65)" : "rgba(255, 240, 215, 0.68)";
    ctx.beginPath();
    ctx.arc(cx + size * 0.072, cy + size * 0.175, size * 0.022, 0, Math.PI * 2);
    ctx.fill();

    const map = finalizeTex(THREE, c, { repeatX: 1, repeatY: 1, srgb: true, clamp: true });
    const set = { map, emissiveMap: map };
    textureCache.set(kind, set);
    return set;
  }

  if (kind === "headFaceSkin") {
    const c = makeCanvas(size);
    if (!c) return null;
    const ctx = c.getContext("2d");

    // Warm peach-cream sculpted base gradient (lathe v=0 chin at bottom y=size, v=0.5 top under gills at y=size*0.5)
    const baseGrad = ctx.createLinearGradient(0, 0, 0, size);
    baseGrad.addColorStop(0.0, "#e9d4b8");
    baseGrad.addColorStop(0.40, "#dfc1a0");
    baseGrad.addColorStop(0.52, "#c6a07e"); // soft warm gill shadow right under mushroom canopy
    baseGrad.addColorStop(0.64, "#eed7bc");
    baseGrad.addColorStop(0.84, "#f6e5ce"); // bright warm peach-cream cheeks & face center
    baseGrad.addColorStop(1.0, "#e8cfb2"); // gentle warm chin shadow
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle painterly skin grain dabs so face never looks like flat plastic
    for (let i = 0; i < 320; i++) {
      const x = hash2(i, 3.1) * size;
      const y = hash2(i, 9.7) * size;
      const r = 8 + hash2(i, 17.3) * 20;
      const warm = hash2(i, 29.1) > 0.5;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, warm ? "rgba(255,244,228,0.09)" : "rgba(182,138,104,0.08)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft rosy-peach chibi cheek blushes (front +Z is u=0.25; left cheek u=0.165, right cheek u=0.335, lower-mid face y~0.83)
    const blushPositions = [
      { x: size * 0.165, y: size * 0.825 },
      { x: size * 0.335, y: size * 0.825 },
    ];
    for (const bp of blushPositions) {
      const bg = ctx.createRadialGradient(bp.x, bp.y, size * 0.008, bp.x, bp.y, size * 0.068);
      bg.addColorStop(0.0, "rgba(232, 134, 118, 0.36)");
      bg.addColorStop(0.55, "rgba(232, 146, 128, 0.16)");
      bg.addColorStop(1.0, "rgba(232, 146, 128, 0.0)");
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.ellipse(bp.x, bp.y, size * 0.068, size * 0.048, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const map = finalizeTex(THREE, c, { repeatX: 1, repeatY: 1, srgb: true });
    const set = { map };
    textureCache.set(kind, set);
    return set;
  }

  if (kind === "capMottle") {
    const albedo = makeCanvas(size);
    const bump = makeCanvas(size);
    if (!albedo || !bump) return null;
    const ac = albedo.getContext("2d");
    const bc = bump.getContext("2d");

    // Rich painterly red-orange base gradient (deep crimson-rust near brim -> warm vermilion dome)
    const g = ac.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, "#d8381e");
    g.addColorStop(0.55, "#e2452b");
    g.addColorStop(1, "#b82c16");
    ac.fillStyle = g;
    ac.fillRect(0, 0, size, size);

    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);

    // Soft painterly organic brush dabs
    for (let i = 0; i < 480; i++) {
      const x = hash2(i, 1.3) * size;
      const y = hash2(i, 7.9) * size;
      const r = 10 + hash2(i, 13.7) * 28;
      const warm = hash2(i, 23.1) > 0.48;
      const ag = ac.createRadialGradient(x, y, 0, x, y, r);
      ag.addColorStop(0, warm ? "rgba(246,112,56,0.14)" : "rgba(138,26,12,0.14)");
      ag.addColorStop(1, "rgba(0,0,0,0)");
      ac.fillStyle = ag;
      ac.beginPath(); ac.arc(x, y, r, 0, Math.PI * 2); ac.fill();

      const bg = bc.createRadialGradient(x, y, 0, x, y, r);
      bg.addColorStop(0, warm ? "rgba(148,148,148,0.14)" : "rgba(112,112,112,0.14)");
      bg.addColorStop(1, "rgba(128,128,128,0)");
      bc.fillStyle = bg;
      bc.beginPath(); bc.arc(x, y, r, 0, Math.PI * 2); bc.fill();
    }

    const set = {
      map: finalizeTex(THREE, albedo, { repeatX: 1, repeatY: 1, srgb: true }),
      bumpMap: finalizeTex(THREE, bump, { repeatX: 2, repeatY: 2, srgb: false }),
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
    // Brushed gunmetal steel roughnessMap strictly varying 0.34 - 0.48 (87..122 out of 255)
    rc.fillStyle = "rgb(102,102,102)";
    rc.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      const n = hash2(y * 0.37, 4.1);
      const wave = Math.sin(y * 0.08) * 0.5 + 0.5;
      const rv = Math.round(87 + (n * 0.65 + wave * 0.35) * 35);
      rc.fillStyle = `rgb(${rv},${rv},${rv})`;
      rc.fillRect(0, y, size, 2);
      const bv = Math.round(122 + (n - 0.5) * 16);
      bc.fillStyle = `rgb(${bv},${bv},${bv})`;
      bc.fillRect(0, y, size, 2);
    }
    for (let i = 0; i < 360; i++) {
      const x = hash2(i, 2.1) * size;
      const y = hash2(i, 9.4) * size;
      const len = 36 + hash2(i, 5.7) * 110;
      const rv = Math.round(88 + hash2(i, 19.3) * 34);
      rc.fillStyle = `rgba(${rv},${rv},${rv},0.50)`;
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

    // Soft low-frequency woven wool/velvet cloth (zero diagonal moire!)
    const grad = ac.createLinearGradient(0, 0, 0, size);
    if (isCrimson) {
      grad.addColorStop(0, "#9e1e1c");
      grad.addColorStop(0.55, "#b82522");
      grad.addColorStop(1, "#7c1715");
    } else {
      grad.addColorStop(0, "#3b5632");
      grad.addColorStop(0.55, "#4c6d3e");
      grad.addColorStop(1, "#2f4627");
    }
    ac.fillStyle = grad;
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);

    for (let i = 0; i < 420; i++) {
      const x = hash2(i, 3.1) * size;
      const y = hash2(i, 11.7) * size;
      const r = 10 + hash2(i, 19.3) * 20;
      const light = hash2(i, 29.9) > 0.5;
      const g = ac.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, light ? "rgba(255,235,215,0.04)" : "rgba(0,0,0,0.05)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ac.fillStyle = g;
      ac.beginPath(); ac.arc(x, y, r, 0, Math.PI * 2); ac.fill();

      const bg = bc.createRadialGradient(x, y, 0, x, y, r);
      bg.addColorStop(0, light ? "rgba(144,144,144,0.12)" : "rgba(112,112,112,0.12)");
      bg.addColorStop(1, "rgba(128,128,128,0)");
      bc.fillStyle = bg;
      bc.beginPath(); bc.arc(x, y, r, 0, Math.PI * 2); bc.fill();
    }

    // Subtle weathered hem edge (deep shadow border on crimson knight cape, warm ochre trim on forest ranger)
    if (!isCrimson) {
      ac.fillStyle = "#c8a45c";
      ac.fillRect(0, Math.floor(size * 0.92), size, 16);
    } else {
      const hemGrad = ac.createLinearGradient(0, size * 0.85, 0, size);
      hemGrad.addColorStop(0, "rgba(40,6,6,0)");
      hemGrad.addColorStop(1, "rgba(40,6,6,0.38)");
      ac.fillStyle = hemGrad;
      ac.fillRect(0, size * 0.85, size, size * 0.15);
    }

    const set = {
      map: finalizeTex(THREE, albedo, { repeatX: 1, repeatY: 1, srgb: true }),
      bumpMap: finalizeTex(THREE, bump, { repeatX: 1, repeatY: 1, srgb: false }),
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
    for (let i = 0; i < 360; i++) {
      const x = hash2(i, 5.1) * size;
      const y = hash2(i, 13.7) * size;
      const r = 8 + hash2(i, 17.3) * 16;
      const bg = bc.createRadialGradient(x, y, 0, x, y, r);
      bg.addColorStop(0, hash2(i, 21.1) > 0.5 ? "rgba(144,144,144,0.12)" : "rgba(112,112,112,0.12)");
      bg.addColorStop(1, "rgba(128,128,128,0)");
      bc.fillStyle = bg;
      bc.beginPath(); bc.arc(x, y, r, 0, Math.PI * 2); bc.fill();
    }
    const set = {
      bumpMap: finalizeTex(THREE, bump, { repeatX: 2, repeatY: 2, srgb: false }),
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
    ac.fillStyle = "#5e3c23";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    for (let y = 8; y < size; y += 16) {
      for (let x = 8; x < size; x += 16) {
        const n = hash2(x, y);
        ac.fillStyle = n > 0.5 ? "rgba(128,84,48,0.22)" : "rgba(56,34,20,0.24)";
        ac.beginPath(); ac.arc(x, y, 5.5, 0, Math.PI * 2); ac.fill();
        bc.fillStyle = n > 0.5 ? "#929292" : "#707070";
        bc.beginPath(); bc.arc(x, y, 5.5, 0, Math.PI * 2); bc.fill();
      }
    }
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
    ac.fillStyle = "#7a5132";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 4) {
      const grain = Math.sin(x * 0.08) * 14 + Math.cos(x * 0.03) * 8;
      const r = Math.max(42, Math.min(240, Math.round(122 + grain)));
      const g = Math.max(42, Math.min(240, Math.round(81 + grain * 0.72)));
      const b = Math.max(42, Math.min(240, Math.round(50 + grain * 0.5)));
      ac.fillStyle = `rgb(${r},${g},${b})`;
      ac.fillRect(x, 0, 4, size);
      const bv = Math.round(128 + grain * 0.9);
      bc.fillStyle = `rgb(${bv},${bv},${bv})`;
      bc.fillRect(x, 0, 4, size);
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
    ac.fillStyle = "#3c434e";
    ac.fillRect(0, 0, size, size);
    bc.fillStyle = "#808080";
    bc.fillRect(0, 0, size, size);
    const cell = 16;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const alt = ((x / cell) + (y / cell)) % 2 === 0;
        ac.fillStyle = alt ? "#47505e" : "#343b46";
        ac.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        bc.fillStyle = alt ? "#929292" : "#707070";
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

export const MATERIAL_PRESETS = {
  // ---- Mushroom Cap (saturated painterly red-orange #e2452f, clearcoat <= 0.12, sheen <= 0.25) ----
  capPrimary: {
    physical: true,
    color: 0xe2452f,
    roughness: 0.48,
    metalness: 0.0,
    clearcoat: CAP_CLEARCOAT,
    clearcoatRoughness: 0.45,
    sheen: CAP_SHEEN,
    sheenColor: 0xf27052,
    sheenRoughness: 0.55,
    textureKind: "capMottle",
    bumpScale: 0.008,
  },
  capSecondary: {
    physical: true,
    color: 0xc9331a,
    roughness: 0.50,
    metalness: 0.0,
    clearcoat: CAP_CLEARCOAT,
    clearcoatRoughness: 0.45,
    sheen: CAP_SHEEN,
    sheenColor: 0xe86446,
    sheenRoughness: 0.55,
    textureKind: "capMottle",
    bumpScale: 0.008,
  },
  capSpot: {
    color: 0xf0dfbc,
    roughness: 0.72,
    metalness: 0.0,
  },
  // Warm creamy beige gills + warm dark umber recessed underside grooves
  capGill: {
    color: 0xd9be97,
    roughness: 0.78,
    metalness: 0.0,
  },
  gillCream: {
    color: 0xd9be97,
    roughness: 0.78,
    metalness: 0.0,
  },
  gillGroove: {
    color: 0x6e4e32,
    roughness: 0.86,
    metalness: 0.0,
  },

  // ---- Organic Warm Peach-Ivory Skin, Sculpted Face & Darker Mitts ----
  stemSkin: {
    color: 0xefe0c8,
    roughness: 0.74,
    metalness: 0.0,
  },
  headFaceSkin: {
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.0,
    textureKind: "headFaceSkin",
  },
  stemSoft: {
    color: 0xe3d1b6,
    roughness: 0.75,
    metalness: 0.0,
  },
  stemShade: {
    color: 0xd5c0a3,
    roughness: 0.76,
    metalness: 0.0,
  },
  mittSkin: {
    color: 0xcbb99e, // ~15% darker than stemSkin #efe0c8
    roughness: 0.74,
    metalness: 0.0,
  },

  // ---- Glossy 512px Chibi Eyes & Subtle Cute Face ----
  eyeGlossy: {
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.30,
    roughness: 0.09,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    physical: true,
    textureKind: "eyeGlossy",
    allowDarkTrim: true,
  },
  eyeViolet: {
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.32,
    roughness: 0.09,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    physical: true,
    textureKind: "eyeViolet",
    allowDarkTrim: true,
  },
  eyeDark: {
    color: 0x241208,
    emissive: 0x241208,
    emissiveIntensity: 0.25,
    roughness: 0.18,
    metalness: 0.05,
    allowDarkTrim: true,
  },
  eyeCatchlight: {
    color: 0xf0f0f0,
    emissive: 0xf0f0f0,
    emissiveIntensity: 0.25,
    roughness: 0.14,
    metalness: 0.0,
  },
  cheekBlush: {
    color: 0xe69888,
    emissive: 0xe69888,
    emissiveIntensity: 0.20,
    roughness: 0.74,
    metalness: 0.0,
  },
  browCocoa: {
    color: 0x5c3e2c,
    emissive: 0x5c3e2c,
    emissiveIntensity: 0.25,
    roughness: 0.68,
    metalness: 0.0,
  },

  // ---- Dark Gunmetal Brushed Steel (#4c535e) & Clean Forged Blade Steel (#8a929e) ----
  etchedSteel: {
    color: 0x4c535e,
    metalness: 0.72,
    roughness: 0.38,
    textureKind: "etchedSteel",
    bumpScale: 0.008,
  },
  armorSteel: {
    color: 0x4c535e,
    metalness: 0.72,
    roughness: 0.38,
    textureKind: "etchedSteel",
    bumpScale: 0.008,
  },
  darkSteel: {
    color: 0x3b414b,
    metalness: 0.72,
    roughness: 0.40,
    textureKind: "etchedSteel",
    bumpScale: 0.008,
  },
  bladeSteel: {
    color: 0x9098a4,
    metalness: 0.76,
    roughness: 0.32,
    textureKind: "etchedSteel",
    bumpScale: 0.005,
  },
  bladeSilver: {
    color: 0x9098a4,
    metalness: 0.76,
    roughness: 0.32,
    textureKind: "etchedSteel",
    bumpScale: 0.005,
  },

  // ---- Warm Antique Gold / Brass (#c9963b) ----
  filigreeGold: {
    color: 0xc9963b,
    metalness: 0.85,
    roughness: 0.30,
  },
  armorGold: {
    color: 0xc9963b,
    metalness: 0.85,
    roughness: 0.30,
  },
  brassWarm: {
    color: 0xc9963b,
    metalness: 0.85,
    roughness: 0.30,
  },
  haloGold: {
    color: 0xd9a441,
    metalness: 0.86,
    roughness: 0.28,
  },

  // ---- Rich Crimson & Forest Wool/Velvet Cloth (anti-moire, bumpScale <= 0.012) ----
  royalCrimson: {
    physical: true,
    color: 0xb52320,
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.42,
    sheenColor: 0xe2685e,
    sheenRoughness: 0.65,
    textureKind: "wovenFabricCrimson",
    bumpScale: CAPE_BUMP_SCALE,
    doubleSide: true,
  },
  wovenFabricCrimson: {
    physical: true,
    color: 0xb52320,
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.42,
    sheenColor: 0xe2685e,
    sheenRoughness: 0.65,
    textureKind: "wovenFabricCrimson",
    bumpScale: CAPE_BUMP_SCALE,
    doubleSide: true,
  },
  clothCrimson: {
    physical: true,
    color: 0xb52320,
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.42,
    sheenColor: 0xe2685e,
    sheenRoughness: 0.65,
    textureKind: "clothWeaveOnly",
    bumpScale: CAPE_BUMP_SCALE,
  },
  capeFabric: {
    physical: true,
    color: 0x456338,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.42,
    sheenColor: 0x82a46c,
    sheenRoughness: 0.65,
    textureKind: "wovenFabricEmerald",
    bumpScale: CAPE_BUMP_SCALE,
    doubleSide: true,
  },
  wovenFabricEmerald: {
    physical: true,
    color: 0x456338,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.42,
    sheenColor: 0x82a46c,
    sheenRoughness: 0.65,
    textureKind: "wovenFabricEmerald",
    bumpScale: CAPE_BUMP_SCALE,
    doubleSide: true,
  },
  clothForest: {
    physical: true,
    color: 0x456338,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.42,
    sheenColor: 0x82a46c,
    sheenRoughness: 0.65,
    textureKind: "clothWeaveOnly",
    bumpScale: CAPE_BUMP_SCALE,
  },
  tunicForest: {
    physical: true,
    color: 0x456338,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.42,
    sheenColor: 0x82a46c,
    sheenRoughness: 0.65,
    textureKind: "clothWeaveOnly",
    bumpScale: CAPE_BUMP_SCALE,
  },
  canvasRoll: {
    physical: true,
    color: 0xdacfb9,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.40,
    textureKind: "clothWeaveOnly",
    bumpScale: CAPE_BUMP_SCALE,
  },
  canvasSage: {
    physical: true,
    color: 0xd6ccb6,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.40,
    textureKind: "clothWeaveOnly",
    bumpScale: CAPE_BUMP_SCALE,
  },

  // ---- Saddle-Brown Leather (#5c3a21) & Wood ----
  stitchedLeather: {
    color: 0x5c3a21,
    roughness: 0.65,
    metalness: 0.0,
    textureKind: "stitchedLeather",
    bumpScale: 0.010,
  },
  leatherBrown: {
    color: 0x5c3a21,
    roughness: 0.65,
    metalness: 0.0,
    textureKind: "stitchedLeather",
    bumpScale: 0.010,
  },
  leatherWarm: {
    color: 0x6b4528,
    roughness: 0.65,
    metalness: 0.0,
    textureKind: "stitchedLeather",
    bumpScale: 0.010,
  },
  leatherDark: {
    color: 0x422a19,
    roughness: 0.68,
    metalness: 0.0,
  },
  carvedOak: {
    color: 0x7a5132,
    roughness: 0.66,
    metalness: 0.0,
    textureKind: "carvedOak",
    bumpScale: 0.010,
  },
  woodWarm: {
    color: 0x7a5132,
    roughness: 0.66,
    metalness: 0.0,
    textureKind: "carvedOak",
    bumpScale: 0.010,
  },
  woodOak: {
    color: 0x7a5132,
    roughness: 0.66,
    metalness: 0.0,
    textureKind: "carvedOak",
    bumpScale: 0.010,
  },
  cyberCarbon: {
    color: 0x424a56,
    metalness: 0.66,
    roughness: 0.38,
    textureKind: "cyberCarbon",
    bumpScale: 0.008,
  },
  obsidianRoyal: {
    color: 0x3b414c,
    metalness: 0.72,
    roughness: 0.38,
    textureKind: "etchedSteel",
    bumpScale: 0.008,
  },
  obsidianDark: {
    color: 0x383e48,
    metalness: 0.72,
    roughness: 0.38,
    textureKind: "etchedSteel",
    bumpScale: 0.008,
  },

  // ---- Lanterns, Magic Crystals & Optional Accents (no cyan flecks on knight!) ----
  bladeGlow: { color: 0x7a8594, metalness: 0.76, roughness: 0.30 },
  sapphireGem: { color: 0xc9963b, metalness: 0.85, roughness: 0.30 },
  emberGlow: { color: 0xeca644, emissive: 0xe6882e, emissiveIntensity: 0.65, roughness: 0.25, metalness: 0.15 },
  astralGlow: { color: 0x9c6cf0, emissive: 0x8454e8, emissiveIntensity: 0.65, roughness: 0.22, metalness: 0.1 },
  astralViolet: { color: 0x9c6cf0, emissive: 0x8454e8, emissiveIntensity: 0.65, roughness: 0.22, metalness: 0.1 },
  crystalGlow: { color: 0xe8b048, emissive: 0xd99228, emissiveIntensity: 0.60, roughness: 0.24, metalness: 0.1 },
  sporeGlow: { color: 0xe8b048, emissive: 0xd99228, emissiveIntensity: 0.60, roughness: 0.24, metalness: 0.1 },
  lanternWarm: { color: 0xf2c864, emissive: 0xe8a832, emissiveIntensity: 0.75, roughness: 0.22, metalness: 0.05 },
  lanternAmber: { color: 0xf2c864, emissive: 0xe8a832, emissiveIntensity: 0.75, roughness: 0.22, metalness: 0.05 },
  potionRuby: { color: 0xc93b4b, emissive: 0xb02838, emissiveIntensity: 0.45, roughness: 0.24, metalness: 0.05 },
  goggleGlass: { color: 0x9ec4d4, emissive: 0x5c8496, emissiveIntensity: 0.25, roughness: 0.18, metalness: 0.15 },
  haloGlow: { color: 0xd9a441, metalness: 0.86, roughness: 0.28 },
  cyberCyan: { color: 0x86c8e0, emissive: 0x5aa8c4, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.15 },

  // Backward-compatible aliases
  core: { color: 0xefe0c8, roughness: 0.74, metalness: 0.0 },
  shell: { color: 0xe2452f, roughness: 0.48, metalness: 0.0 },
  accent: { color: 0xc9963b, roughness: 0.30, metalness: 0.85 },
  cloth: { physical: true, color: 0xb52320, roughness: 0.84, metalness: 0.0, sheen: 0.42 },
  metal: { color: 0x4c535e, roughness: 0.38, metalness: 0.72 },
  weapon: { color: 0x9098a4, roughness: 0.32, metalness: 0.76 },
  shield: { color: 0x4c535e, roughness: 0.38, metalness: 0.72 },
  glow: { color: 0xf2c864, emissive: 0xe8a832, emissiveIntensity: 0.65, roughness: 0.24, metalness: 0.1 },
  leather: { color: 0x5c3a21, roughness: 0.65, metalness: 0.0 },
};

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
      opts.color = 0xf0f0f0;
    }
    if (texSet?.emissiveMap) {
      opts.emissiveMap = texSet.emissiveMap;
    }
    if (texSet?.bumpMap) {
      opts.bumpMap = texSet.bumpMap;
      opts.bumpScale = cfg.bumpScale ?? 0.008;
    }
    if (texSet?.roughnessMap) {
      opts.roughnessMap = texSet.roughnessMap;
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
    mat.userData = { materialKey: key, effectiveRoughnessRange: texSet?.roughnessMap ? [0.34, 0.48] : null };
    materials.set(key, mat);
  }

  // ---- Wire 512px Painterly Storybook PBR Textures & Materials (Knight, Ranger, Mage) ----
  const hasCanvas =
    (typeof document !== "undefined" && typeof document.createElement === "function") ||
    typeof OffscreenCanvas !== "undefined";

  let painterlyTextures = null;
  let painterlyMats = null;

  if (hasCanvas) {
    painterlyTextures = createPainterlyTextures(THREE, Math.max(1, options.maxAnisotropy ?? 4));
    painterlyMats = createPainterlyMaterials(THREE, painterlyTextures);

    // Upgrade core ribbon-engine materials to use the 512px painterly PBR maps
    const upgradeMap = (key, texMap, roughMap, bumpMap, bumpScale, extra = {}) => {
      const m = materials.get(key);
      if (!m) return;
      if (texMap) {
        m.map = texMap;
        m.color.setHex(extra.color ?? 0xffffff);
      }
      if (roughMap) {
        m.roughnessMap = roughMap;
        m.roughness = extra.roughness ?? 1.0;
      }
      if (bumpMap) {
        m.bumpMap = bumpMap;
        m.bumpScale = bumpScale ?? 0.010;
      }
      if (extra.emissiveMap) m.emissiveMap = extra.emissiveMap;
      if (extra.emissive !== undefined) m.emissive.setHex(extra.emissive);
      if (extra.emissiveIntensity !== undefined) m.emissiveIntensity = extra.emissiveIntensity;
      m.needsUpdate = true;
    };

    upgradeMap("capPrimary", null, painterlyTextures.capRedRoughness, painterlyTextures.capRedBump, 0.012);
    upgradeMap("capSecondary", null, painterlyTextures.capRedRoughness, painterlyTextures.capRedBump, 0.012);
    upgradeMap("etchedSteel", painterlyTextures.steel, painterlyTextures.steelRoughness, painterlyTextures.steelBump, 0.010);
    upgradeMap("armorSteel", painterlyTextures.steel, painterlyTextures.steelRoughness, painterlyTextures.steelBump, 0.010);
    upgradeMap("darkSteel", painterlyTextures.steel, painterlyTextures.steelRoughness, painterlyTextures.steelBump, 0.010, { color: 0xc8ced6 });
    upgradeMap("filigreeGold", painterlyTextures.gold, painterlyTextures.goldRoughness, painterlyTextures.goldBump, 0.008);
    upgradeMap("armorGold", painterlyTextures.gold, painterlyTextures.goldRoughness, painterlyTextures.goldBump, 0.008);
    upgradeMap("royalCrimson", painterlyTextures.clothCrimson, painterlyTextures.clothRoughness, painterlyTextures.clothBump, 0.010);
    upgradeMap("wovenFabricCrimson", painterlyTextures.clothCrimson, painterlyTextures.clothRoughness, painterlyTextures.clothBump, 0.010);
    upgradeMap("clothCrimson", painterlyTextures.clothCrimson, painterlyTextures.clothRoughness, painterlyTextures.clothBump, 0.010);
    upgradeMap("capeFabric", painterlyTextures.clothCrimson, painterlyTextures.clothRoughness, painterlyTextures.clothBump, 0.010);
    upgradeMap("clothForest", painterlyTextures.clothOlive, painterlyTextures.clothRoughness, painterlyTextures.clothBump, 0.010);
    upgradeMap("tunicForest", painterlyTextures.clothOlive, painterlyTextures.clothRoughness, painterlyTextures.clothBump, 0.010);
    upgradeMap("stitchedLeather", painterlyTextures.leather, painterlyTextures.leatherRoughness, painterlyTextures.leatherBump, 0.014);
    upgradeMap("leatherBrown", painterlyTextures.leather, painterlyTextures.leatherRoughness, painterlyTextures.leatherBump, 0.014);
    upgradeMap("leatherWarm", painterlyTextures.leather, painterlyTextures.leatherRoughness, painterlyTextures.leatherBump, 0.014, { color: 0xead8c8 });
    upgradeMap("leatherDark", painterlyTextures.leather, painterlyTextures.leatherRoughness, painterlyTextures.leatherBump, 0.014, { color: 0x8a6a4c });
    // Keep our 512px sphere-UV-mapped glossy eyeGlossy & eyeViolet procedural textures intact

    // Register all painterly material keys so ranger-gear & mage-gear share them directly
    for (const [k, pMat] of Object.entries(painterlyMats)) {
      if (k === "textures" || k === "dispose" || !pMat || !pMat.isMaterial) continue;
      if (k === "eyeViolet") continue; // keep opaque sphere-safe eyeViolet above
      pMat.name = pMat.name || `ribbon_painterly_${k}`;
      pMat.userData = { ...(pMat.userData || {}), materialKey: k };
      materials.set(k, pMat);
    }
  } else {
    // Headless Node.js fallback materials for all painterly keys so unit tests run cleanly
    const fallbacks = {
      capRed: 0xe2452f,
      capPurple: 0x6c42b8,
      gills: 0xd9be97,
      steel: 0x4c535e,
      gold: 0xc9963b,
      leather: 0x6e4a2e,
      leatherRedStrap: 0x8f3a29,
      clothOlive: 0x556b38,
      clothPurple: 0x5b3a94,
      clothCream: 0xe8dcc4,
      tabardRune: 0xe8dcc4,
      cloakLeafEmblem: 0x556b38,
      oakWood: 0x5a3922,
      darkIron: 0x363b42,
      amberCrystal: 0xffbe3b,
      amberHalo: 0xffd466,
      leafGreen: 0x55b338,
      eyeEspresso: 0x2a1408,
    };
    for (const [k, hex] of Object.entries(fallbacks)) {
      if (!materials.has(k)) {
        const fm = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.65, metalness: 0.1 });
        fm.name = `ribbon_fallback_${k}`;
        fm.userData = { materialKey: k };
        materials.set(k, fm);
      }
    }
  }

  return {
    textures: painterlyTextures,
    painterly: painterlyMats,
    get(key) {
      return materials.get(key) || materials.get("stemSkin");
    },
    all() {
      return [...materials.values()];
    },
    dispose() {
      const disposed = new Set();
      for (const m of materials.values()) {
        if (!disposed.has(m)) {
          disposed.add(m);
          m.dispose();
        }
      }
      materials.clear();
      if (painterlyMats && typeof painterlyMats.dispose === "function") {
        painterlyMats.dispose();
      }
      if (painterlyTextures && typeof painterlyTextures.dispose === "function") {
        painterlyTextures.dispose();
      }
    },
  };
}

// ===========================================================================
// Facial expression textures (512px, cached). Each expression is a small
// pre-generated canvas drawing (mouth / closed-eye strokes) used by the
// lightweight expression decals on the chibi face. In non-DOM environments
// (Node tests) the cache stores `null` and the decals fall back to flat color.
// ===========================================================================
export const EXPRESSION_TEXTURE_NAMES = Object.freeze(["neutral", "happy", "surprised", "angry", "hurt"]);
const expressionTextureCache = new Map();

function drawExpressionGlyph(ctx, size, expression) {
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const cocoa = "#4a2c1c";
  const inner = "#8e2f3a";
  const cx = size / 2;
  const cy = size / 2;
  if (expression === "neutral") {
    // tiny cute short-curve smile
    ctx.strokeStyle = cocoa;
    ctx.lineWidth = size * 0.07;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.22, cy - size * 0.05);
    ctx.quadraticCurveTo(cx, cy + size * 0.14, cx + size * 0.22, cy - size * 0.05);
    ctx.stroke();
  } else if (expression === "happy") {
    // cute open D smiling mouth
    ctx.fillStyle = cocoa;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.30, cy - size * 0.14);
    ctx.quadraticCurveTo(cx, cy - size * 0.06, cx + size * 0.30, cy - size * 0.14);
    ctx.quadraticCurveTo(cx + size * 0.24, cy + size * 0.36, cx, cy + size * 0.36);
    ctx.quadraticCurveTo(cx - size * 0.24, cy + size * 0.36, cx - size * 0.30, cy - size * 0.14);
    ctx.fill();
    ctx.fillStyle = inner;
    ctx.beginPath();
    ctx.ellipse(cx, cy + size * 0.22, size * 0.15, size * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expression === "surprised") {
    // cute open O mouth
    ctx.fillStyle = cocoa;
    ctx.beginPath();
    ctx.ellipse(cx, cy, size * 0.17, size * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = inner;
    ctx.beginPath();
    ctx.ellipse(cx, cy + size * 0.04, size * 0.10, size * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expression === "angry") {
    // tiny serious frown
    ctx.strokeStyle = cocoa;
    ctx.lineWidth = size * 0.075;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.22, cy + size * 0.10);
    ctx.quadraticCurveTo(cx, cy - size * 0.12, cx + size * 0.22, cy + size * 0.10);
    ctx.stroke();
  } else if (expression === "hurt") {
    // gritted grimace
    ctx.fillStyle = cocoa;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.28, cy - size * 0.08);
    ctx.lineTo(cx + size * 0.28, cy - size * 0.08);
    ctx.quadraticCurveTo(cx + size * 0.22, cy + size * 0.16, cx, cy + size * 0.16);
    ctx.quadraticCurveTo(cx - size * 0.22, cy + size * 0.16, cx - size * 0.28, cy - size * 0.08);
    ctx.fill();
    ctx.strokeStyle = "#f4e6cf";
    ctx.lineWidth = size * 0.035;
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.25, cy - size * 0.005);
    ctx.lineTo(cx + size * 0.25, cy - size * 0.005);
    ctx.stroke();
  }
}

/**
 * Returns a cached 512px CanvasTexture for a facial expression glyph
 * ("neutral" | "happy" | "surprised" | "angry" | "hurt"), or null without a DOM.
 */
export function getExpressionTexture(THREE, expression = "neutral") {
  const key = EXPRESSION_TEXTURE_NAMES.includes(expression) ? expression : "neutral";
  if (expressionTextureCache.has(key)) return expressionTextureCache.get(key);
  let tex = null;
  if (typeof document !== "undefined") {
    const c = makeCanvas(EYE_TEX_SIZE);
    if (c) {
      drawExpressionGlyph(c.getContext("2d"), EYE_TEX_SIZE, key);
      tex = finalizeTex(THREE, c, { repeatX: 1, repeatY: 1, srgb: true, clamp: true });
    }
  }
  expressionTextureCache.set(key, tex);
  return tex;
}

export function getExpressionTextureCacheSize() {
  return expressionTextureCache.size;
}
