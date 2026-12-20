/**
 * Painterly 512px Procedural PBR Texture & Material Library
 * for 3D Mushroom Adventurer Archetypes (Knight, Forest Ranger, Purple Arcane Mage).
 *
 * Pure vanilla Three.js r170 ES module (no build step, deterministic PRNG, zero Math.random()).
 * Every texture is 512x512 CanvasTexture with mipmaps, LinearMipmapLinearFilter,
 * configurable anisotropy, SRGBColorSpace for albedo maps, and linear space for
 * roughness / bump / AO maps.
 */

import * as DefaultTHREE from "../../../vendor/three.module.min.js";

const TEX_SIZE = 512;

// ---------------------------------------------------------------------------
// Deterministic PRNG & Smooth 2D Value / fBm Noise (zero Math.random())
// ---------------------------------------------------------------------------

function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2i(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileableValueNoise(u, v, freq, seed) {
  const x = u * freq;
  const y = v * freq;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const ix0 = ((x0 % freq) + freq) % freq;
  const iy0 = ((y0 % freq) + freq) % freq;
  const ix1 = (ix0 + 1) % freq;
  const iy1 = (iy0 + 1) % freq;

  const n00 = hash2i(ix0, iy0, seed);
  const n10 = hash2i(ix1, iy0, seed);
  const n01 = hash2i(ix0, iy1, seed);
  const n11 = hash2i(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileableFbm(u, v, baseFreq, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += tileableValueNoise(u, v, freq, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgb(hex) {
  const clean = typeof hex === "string" ? parseInt(hex.replace("#", ""), 16) : hex;
  return [(clean >> 16) & 255, (clean >> 8) & 255, clean & 255];
}

function rgbaStr(rgb, a = 1) {
  return `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${a.toFixed(3)})`;
}

// ---------------------------------------------------------------------------
// Canvas & Three.js Texture Helpers
// ---------------------------------------------------------------------------

function makeCanvas(size = TEX_SIZE) {
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    return c;
  }
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(size, size);
  }
  throw new Error("painterly-textures: Canvas 2D context unavailable in this environment.");
}

function resolveThreeAndAnisotropy(arg1, arg2) {
  if (arg1 && typeof arg1 === "object" && typeof arg1.CanvasTexture === "function") {
    return { THREE: arg1, maxAnisotropy: typeof arg2 === "number" ? arg2 : 4 };
  }
  return { THREE: DefaultTHREE, maxAnisotropy: typeof arg1 === "number" ? arg1 : 4 };
}

function finalizeCanvasTexture(THREE, canvas, {
  srgb = true,
  maxAnisotropy = 4,
  wrapS = THREE.RepeatWrapping,
  wrapT = THREE.RepeatWrapping,
  repeatX = 1,
  repeatY = 1,
} = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, maxAnisotropy || 4);
  if (srgb && THREE.SRGBColorSpace) {
    tex.colorSpace = THREE.SRGBColorSpace;
  } else if (!srgb && THREE.NoColorSpace) {
    tex.colorSpace = THREE.NoColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draw soft organic painterly brushstrokes wrapping seamlessly horizontally.
 */
function paintOrganicBrushstrokes(ctx, rng, count, colors, {
  minLen = 28,
  maxLen = 88,
  minWidth = 6,
  maxWidth = 22,
  alphaMin = 0.06,
  alphaMax = 0.18,
  angleBias = 0,
  angleSpread = Math.PI,
  wrapX = true,
} = {}) {
  const S = TEX_SIZE;
  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = lerp(minLen, maxLen, rng());
    const w = lerp(minWidth, maxWidth, rng());
    const ang = angleBias + (rng() - 0.5) * 2 * angleSpread;
    const dx = Math.cos(ang) * len * 0.5;
    const dy = Math.sin(ang) * len * 0.5;
    const c = colors[Math.floor(rng() * colors.length)];
    const alpha = lerp(alphaMin, alphaMax, rng());

    ctx.strokeStyle = rgbaStr(c, alpha);
    ctx.lineWidth = w;

    const offsets = wrapX ? [-S, 0, S] : [0];
    for (const ox of offsets) {
      ctx.beginPath();
      ctx.moveTo(x - dx + ox, y - dy);
      ctx.quadraticCurveTo(
        x + (rng() - 0.5) * 14 + ox,
        y + (rng() - 0.5) * 14,
        x + dx + ox,
        y + dy
      );
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 1 & 2. Mushroom Cap Textures (Red-Orange & Purple Arcane)
// ---------------------------------------------------------------------------

function buildMushroomCapSet(THREE, maxAnisotropy, config) {
  const {
    seed,
    crownHex,
    midHex,
    rimHex,
    strokeColors,
    spotHex,
    spotHaloHex,
    spotHighlightHex,
    roughMin,
    roughMax,
    spotRoughness,
    spotCount,
    weatheredFibers = false,
  } = config;

  const rng = createRng(seed);
  const S = TEX_SIZE;

  const albedoCanvas = makeCanvas(S);
  const roughCanvas = makeCanvas(S);
  const bumpCanvas = makeCanvas(S);

  const ac = albedoCanvas.getContext("2d");
  const rc = roughCanvas.getContext("2d");
  const bc = bumpCanvas.getContext("2d");

  // Storybook gradient from crown (top/v=0) -> mid -> rim (bottom/v=1)
  const grad = ac.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0.0, crownHex);
  grad.addColorStop(0.55, midHex);
  grad.addColorStop(1.0, rimHex);
  ac.fillStyle = grad;
  ac.fillRect(0, 0, S, S);

  // Subtle fBm painterly undertone + roughness/bump base
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const n = tileableFbm(u, v, 8, 4, seed + 11);
      const fine = tileableFbm(u, v, 24, 2, seed + 29);
      const roughVal = Math.round(lerp(roughMin, roughMax, clamp01(n * 0.72 + fine * 0.28)) * 255);
      const bumpVal = Math.round(clamp01(0.45 + (n - 0.5) * 0.35 + (fine - 0.5) * 0.18) * 255);
      const idx = (y * S + x) * 4;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;
    }
  }
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // Soft painterly storybook brushstrokes
  paintOrganicBrushstrokes(ac, rng, 280, strokeColors.map(hexToRgb), {
    minLen: 26,
    maxLen: 92,
    minWidth: 8,
    maxWidth: 26,
    alphaMin: 0.06,
    alphaMax: 0.17,
    angleBias: 0,
    angleSpread: Math.PI * 0.85,
  });

  if (weatheredFibers) {
    // Subtle weathered cloth/fungi brushwork for Purple Arcane Wizard Cap
    paintOrganicBrushstrokes(ac, rng, 190, [hexToRgb("#8a64cc"), hexToRgb("#3a1f66"), hexToRgb("#633e9f")], {
      minLen: 20,
      maxLen: 64,
      minWidth: 2.5,
      maxWidth: 6.5,
      alphaMin: 0.06,
      alphaMax: 0.14,
      angleBias: Math.PI * 0.5,
      angleSpread: 0.35,
    });
  }

  // Generate non-overlapping organic cream spots (varied sizes, wrapped horizontally)
  const spots = [];
  let attempts = 0;
  while (spots.length < spotCount && attempts < spotCount * 30) {
    attempts++;
    const y = lerp(S * 0.10, S * 0.86, rng());
    const x = rng() * S;
    const baseR = lerp(11, 32, Math.pow(rng(), 1.35));
    let overlaps = false;
    for (const s of spots) {
      let dx = Math.abs(x - s.x);
      if (dx > S * 0.5) dx = S - dx;
      const dy = y - s.y;
      if (Math.hypot(dx, dy) < (baseR + s.r) * 1.28) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      spots.push({
        x,
        y,
        r: baseR,
        aspectX: lerp(0.86, 1.18, rng()),
        aspectY: lerp(0.82, 1.12, rng()),
        rot: rng() * Math.PI,
      });
    }
  }

  const spotRgb = hexToRgb(spotHex);
  const haloRgb = hexToRgb(spotHaloHex);
  const hiRgb = hexToRgb(spotHighlightHex);
  const spotRoughByte = Math.round(spotRoughness * 255);

  for (const s of spots) {
    for (const ox of [-S, 0, S]) {
      const cx = s.x + ox;
      if (cx + s.r * 1.8 < 0 || cx - s.r * 1.8 > S) continue;

      // Soft warm outer halo shading on cap
      ac.save();
      ac.translate(cx, s.y);
      ac.rotate(s.rot);
      ac.scale(s.aspectX, s.aspectY);

      const haloGrad = ac.createRadialGradient(0, 0, s.r * 0.65, 0, 0, s.r * 1.35);
      haloGrad.addColorStop(0, rgbaStr(haloRgb, 0.42));
      haloGrad.addColorStop(1, rgbaStr(haloRgb, 0));
      ac.fillStyle = haloGrad;
      ac.beginPath();
      ac.arc(0, 0, s.r * 1.35, 0, Math.PI * 2);
      ac.fill();

      // Organic cream spot body with soft feathered edge
      const spotGrad = ac.createRadialGradient(-s.r * 0.18, -s.r * 0.18, s.r * 0.12, 0, 0, s.r);
      spotGrad.addColorStop(0.0, rgbaStr(hiRgb, 0.98));
      spotGrad.addColorStop(0.68, rgbaStr(spotRgb, 0.96));
      spotGrad.addColorStop(0.90, rgbaStr(haloRgb, 0.72));
      spotGrad.addColorStop(1.0, rgbaStr(haloRgb, 0));
      ac.fillStyle = spotGrad;
      ac.beginPath();
      ac.arc(0, 0, s.r, 0, Math.PI * 2);
      ac.fill();
      ac.restore();

      // Slightly smoother roughness on spots
      rc.save();
      rc.translate(cx, s.y);
      rc.rotate(s.rot);
      rc.scale(s.aspectX, s.aspectY);
      const rg = rc.createRadialGradient(0, 0, s.r * 0.2, 0, 0, s.r);
      rg.addColorStop(0, `rgba(${spotRoughByte},${spotRoughByte},${spotRoughByte},0.85)`);
      rg.addColorStop(1, `rgba(${spotRoughByte},${spotRoughByte},${spotRoughByte},0)`);
      rc.fillStyle = rg;
      rc.beginPath();
      rc.arc(0, 0, s.r, 0, Math.PI * 2);
      rc.fill();
      rc.restore();

      // Gently raised spot pillow in bump map
      bc.save();
      bc.translate(cx, s.y);
      bc.rotate(s.rot);
      bc.scale(s.aspectX, s.aspectY);
      const bg = bc.createRadialGradient(0, 0, s.r * 0.15, 0, 0, s.r * 1.05);
      bg.addColorStop(0, "rgba(218,218,218,0.68)");
      bg.addColorStop(0.75, "rgba(182,182,182,0.45)");
      bg.addColorStop(1, "rgba(128,128,128,0)");
      bc.fillStyle = bg;
      bc.beginPath();
      bc.arc(0, 0, s.r * 1.05, 0, Math.PI * 2);
      bc.fill();
      bc.restore();
    }
  }

  return {
    map: finalizeCanvasTexture(THREE, albedoCanvas, { srgb: true, maxAnisotropy }),
    roughnessMap: finalizeCanvasTexture(THREE, roughCanvas, { srgb: false, maxAnisotropy }),
    bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, { srgb: false, maxAnisotropy }),
  };
}

export function createRedCapTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const set = buildMushroomCapSet(THREE, maxAnisotropy, {
    seed: 1011,
    crownHex: "#e2452f",
    midHex: "#c9311c",
    rimHex: "#b82614",
    strokeColors: ["#eb5b42", "#d63b25", "#a92011", "#f06e4f"],
    spotHex: "#f4e2be",
    spotHaloHex: "#d8b98a",
    spotHighlightHex: "#fbf2dc",
    roughMin: 0.55,
    roughMax: 0.70,
    spotRoughness: 0.52,
    spotCount: 28,
  });
  return { capRed: set.map, capRedRoughness: set.roughnessMap, capRedBump: set.bumpMap };
}

export function createPurpleCapTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const set = buildMushroomCapSet(THREE, maxAnisotropy, {
    seed: 2027,
    crownHex: "#744bb5",
    midHex: "#5c3898",
    rimHex: "#4a2c7a",
    strokeColors: ["#875ec8", "#6540a4", "#3d2268", "#9571d1"],
    spotHex: "#f2e4c6",
    spotHaloHex: "#b99ad4",
    spotHighlightHex: "#faf2df",
    roughMin: 0.58,
    roughMax: 0.74,
    spotRoughness: 0.55,
    spotCount: 22,
    weatheredFibers: true,
  });
  return { capPurple: set.map, capPurpleRoughness: set.roughnessMap, capPurpleBump: set.bumpMap };
}

// ---------------------------------------------------------------------------
// 3. Warm-Beige Radial Mushroom Gills (gills + gillsBump + gillsAo)
// ---------------------------------------------------------------------------

export function createGillsTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const S = TEX_SIZE;
  const cx = S * 0.5;
  const cy = S * 0.5;

  const albedoCanvas = makeCanvas(S);
  const bumpCanvas = makeCanvas(S);
  const aoCanvas = makeCanvas(S);

  const ac = albedoCanvas.getContext("2d");
  const bc = bumpCanvas.getContext("2d");
  const oc = aoCanvas.getContext("2d");

  const aImg = ac.createImageData(S, S);
  const bImg = bc.createImageData(S, S);
  const oImg = oc.createImageData(S, S);

  const ridgeLight = hexToRgb("#e5cfa9");
  const ridgeBase = hexToRgb("#d9be97");
  const grooveMid = hexToRgb("#6b4a2e");
  const grooveDeep = hexToRgb("#4c311b");

  const primaryGillCount = 44;

  for (let y = 0; y < S; y++) {
    const dy = (y - cy) / (S * 0.5);
    for (let x = 0; x < S; x++) {
      const dx = (x - cx) / (S * 0.5);
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);

      // Gentle organic waviness along each radial gill blade
      const wobble =
        Math.sin(r * 9.5 + ang * 3.0) * 0.022 +
        Math.sin(r * 17.0 - ang * 5.0) * 0.011;
      const theta = ang + wobble;

      // Primary full-length radial gills
      const primaryWave = Math.cos(theta * primaryGillCount);
      const primaryRidge = Math.pow(clamp01(primaryWave * 0.5 + 0.5), 0.72);

      // Secondary shorter half-gills appearing smoothly toward outer rim (r > 0.44)
      const secMask = clamp01((r - 0.40) / 0.20);
      const secWave = Math.cos((theta + Math.PI / primaryGillCount) * primaryGillCount);
      const secRidge = Math.pow(clamp01(secWave * 0.5 + 0.5), 0.85) * secMask * 0.82;

      let height = Math.max(primaryRidge, secRidge);

      // Stalk center cavity & outer rolled brim fade
      const stalkHole = clamp01((r - 0.14) / 0.08);
      const outerFade = 1.0 - clamp01((r - 0.90) / 0.12) * 0.35;
      height = clamp01(height * stalkHole * outerFade + (1 - stalkHole) * 0.18);

      // Subtle painterly grain
      const grain = (tileableFbm(x / S, y / S, 16, 2, 3037) - 0.5) * 0.08;
      const h = clamp01(height + grain);

      // Color ramp from deep warm umber groove -> beige ridge -> light crest
      let rCol, gCol, bCol;
      if (h < 0.42) {
        const t = h / 0.42;
        rCol = lerp(grooveDeep[0], grooveMid[0], t);
        gCol = lerp(grooveDeep[1], grooveMid[1], t);
        bCol = lerp(grooveDeep[2], grooveMid[2], t);
      } else if (h < 0.80) {
        const t = (h - 0.42) / 0.38;
        rCol = lerp(grooveMid[0], ridgeBase[0], t);
        gCol = lerp(grooveMid[1], ridgeBase[1], t);
        bCol = lerp(grooveMid[2], ridgeBase[2], t);
      } else {
        const t = (h - 0.80) / 0.20;
        rCol = lerp(ridgeBase[0], ridgeLight[0], t);
        gCol = lerp(ridgeBase[1], ridgeLight[1], t);
        bCol = lerp(ridgeBase[2], ridgeLight[2], t);
      }

      // Slightly darker near stalk attachment for depth
      const stalkShade = lerp(0.76, 1.0, clamp01((r - 0.12) / 0.28));
      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(clamp01((rCol * stalkShade) / 255) * 255);
      aImg.data[idx + 1] = Math.round(clamp01((gCol * stalkShade) / 255) * 255);
      aImg.data[idx + 2] = Math.round(clamp01((bCol * stalkShade) / 255) * 255);
      aImg.data[idx + 3] = 255;

      const bumpByte = Math.round(h * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;

      // Deep ambient occlusion inside grooves and near stalk center
      const aoVal = clamp01(lerp(0.24, 1.0, Math.pow(h, 0.8)) * lerp(0.68, 1.0, stalkHole));
      const aoByte = Math.round(aoVal * 255);
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = aoByte;
      oImg.data[idx + 3] = 255;
    }
  }

  ac.putImageData(aImg, 0, 0);
  bc.putImageData(bImg, 0, 0);
  oc.putImageData(oImg, 0, 0);

  return {
    gills: finalizeCanvasTexture(THREE, albedoCanvas, {
      srgb: true,
      maxAnisotropy,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
    gillsBump: finalizeCanvasTexture(THREE, bumpCanvas, {
      srgb: false,
      maxAnisotropy,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
    gillsAo: finalizeCanvasTexture(THREE, aoCanvas, {
      srgb: false,
      maxAnisotropy,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
  };
}

// ---------------------------------------------------------------------------
// 4. Dark Brushed Gunmetal Plate Steel (steel + steelRoughness + steelBump)
// ---------------------------------------------------------------------------

export function createSteelTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const S = TEX_SIZE;
  const rng = createRng(4049);

  const albedoCanvas = makeCanvas(S);
  const roughCanvas = makeCanvas(S);
  const bumpCanvas = makeCanvas(S);

  const ac = albedoCanvas.getContext("2d");
  const rc = roughCanvas.getContext("2d");
  const bc = bumpCanvas.getContext("2d");

  const baseRgb = hexToRgb("#4c535e");
  const aImg = ac.createImageData(S, S);
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const forged = tileableFbm(u, v, 6, 4, 4101);
      const streak = tileableFbm(u * 0.25, v * 3.0, 12, 3, 4127);
      const patina = Math.max(0, Math.abs(u - 0.5) * 2 - 0.78) * 1.4 +
                     Math.max(0, Math.abs(v - 0.5) * 2 - 0.78) * 1.4;
      const tone = 0.88 + forged * 0.22 + (streak - 0.5) * 0.08 - patina * 0.09;

      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(clamp01((baseRgb[0] * tone) / 255) * 255);
      aImg.data[idx + 1] = Math.round(clamp01((baseRgb[1] * tone) / 255) * 255);
      aImg.data[idx + 2] = Math.round(clamp01((baseRgb[2] * tone * 1.03) / 255) * 255);
      aImg.data[idx + 3] = 255;

      // Roughness strictly in 0.35..0.48
      const rough = lerp(0.35, 0.48, clamp01(forged * 0.65 + streak * 0.35 + patina * 0.15));
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const bumpByte = Math.round(clamp01(0.5 + (forged - 0.5) * 0.3 + (streak - 0.5) * 0.28) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;
    }
  }

  ac.putImageData(aImg, 0, 0);
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // Fine directional brushed micro-scratches
  ac.lineCap = "round";
  bc.lineCap = "round";
  for (let i = 0; i < 420; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = lerp(18, 96, rng());
    const ang = (rng() - 0.5) * 0.18;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    const bright = rng() > 0.42;

    ac.strokeStyle = bright ? "rgba(155,168,186,0.11)" : "rgba(38,43,52,0.13)";
    ac.lineWidth = lerp(0.6, 1.5, rng());
    bc.strokeStyle = bright ? "rgba(162,162,162,0.18)" : "rgba(96,96,96,0.18)";
    bc.lineWidth = ac.lineWidth;

    for (const ox of [-S, 0, S]) {
      ac.beginPath();
      ac.moveTo(x + ox, y);
      ac.lineTo(x + dx + ox, y + dy);
      ac.stroke();

      bc.beginPath();
      bc.moveTo(x + ox, y);
      bc.lineTo(x + dx + ox, y + dy);
      bc.stroke();
    }
  }

  return {
    steel: finalizeCanvasTexture(THREE, albedoCanvas, { srgb: true, maxAnisotropy }),
    steelRoughness: finalizeCanvasTexture(THREE, roughCanvas, { srgb: false, maxAnisotropy }),
    steelBump: finalizeCanvasTexture(THREE, bumpCanvas, { srgb: false, maxAnisotropy }),
  };
}

// ---------------------------------------------------------------------------
// 5. Warm Antique Gold / Brass (gold + goldRoughness + goldBump)
// ---------------------------------------------------------------------------

export function createGoldTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const S = TEX_SIZE;
  const rng = createRng(5051);

  const albedoCanvas = makeCanvas(S);
  const roughCanvas = makeCanvas(S);
  const bumpCanvas = makeCanvas(S);

  const ac = albedoCanvas.getContext("2d");
  const rc = roughCanvas.getContext("2d");
  const bc = bumpCanvas.getContext("2d");

  const baseRgb = hexToRgb("#c9963b");
  const aImg = ac.createImageData(S, S);
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const burnish = tileableFbm(u, v, 6, 4, 5107);
      const hammer = tileableFbm(u, v, 18, 2, 5153);
      const tone = 0.89 + burnish * 0.22 + (hammer - 0.5) * 0.08;

      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(clamp01((baseRgb[0] * tone) / 255) * 255);
      aImg.data[idx + 1] = Math.round(clamp01((baseRgb[1] * tone * 0.99) / 255) * 255);
      aImg.data[idx + 2] = Math.round(clamp01((baseRgb[2] * tone * 0.95) / 255) * 255);
      aImg.data[idx + 3] = 255;

      // Roughness strictly in 0.28..0.36
      const rough = lerp(0.28, 0.36, clamp01(burnish * 0.65 + hammer * 0.35));
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const bumpByte = Math.round(clamp01(0.5 + (hammer - 0.5) * 0.35 + (burnish - 0.5) * 0.16) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;
    }
  }

  ac.putImageData(aImg, 0, 0);
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // Subtle hand-hammered antique dimples
  for (let i = 0; i < 140; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const rad = lerp(6, 18, rng());
    const g = bc.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, "rgba(108,108,108,0.22)");
    g.addColorStop(0.7, "rgba(146,146,146,0.14)");
    g.addColorStop(1, "rgba(128,128,128,0)");
    bc.fillStyle = g;
    bc.beginPath();
    bc.arc(x, y, rad, 0, Math.PI * 2);
    bc.fill();
  }

  return {
    gold: finalizeCanvasTexture(THREE, albedoCanvas, { srgb: true, maxAnisotropy }),
    goldRoughness: finalizeCanvasTexture(THREE, roughCanvas, { srgb: false, maxAnisotropy }),
    goldBump: finalizeCanvasTexture(THREE, bumpCanvas, { srgb: false, maxAnisotropy }),
  };
}

// ---------------------------------------------------------------------------
// 6. Stitched Dark Brown Leather (leather + leatherRoughness + leatherBump)
// ---------------------------------------------------------------------------

export function createLeatherTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const S = TEX_SIZE;
  const rng = createRng(6067);

  const albedoCanvas = makeCanvas(S);
  const roughCanvas = makeCanvas(S);
  const bumpCanvas = makeCanvas(S);

  const ac = albedoCanvas.getContext("2d");
  const rc = roughCanvas.getContext("2d");
  const bc = bumpCanvas.getContext("2d");

  const baseRgb = hexToRgb("#5c3a21");
  const aImg = ac.createImageData(S, S);
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro = tileableFbm(u, v, 5, 3, 6101);
      const pebble = tileableFbm(u, v, 28, 3, 6133);
      const tone = 0.84 + macro * 0.28 + (pebble - 0.5) * 0.14;

      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(clamp01((baseRgb[0] * tone) / 255) * 255);
      aImg.data[idx + 1] = Math.round(clamp01((baseRgb[1] * tone) / 255) * 255);
      aImg.data[idx + 2] = Math.round(clamp01((baseRgb[2] * tone) / 255) * 255);
      aImg.data[idx + 3] = 255;

      const rough = lerp(0.54, 0.68, clamp01(0.55 * (1 - pebble) + 0.45 * macro));
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const bumpByte = Math.round(clamp01(0.46 + (pebble - 0.5) * 0.58 + (macro - 0.5) * 0.18) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;
    }
  }

  ac.putImageData(aImg, 0, 0);
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // Subtle worn leather creases
  for (let i = 0; i < 65; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = lerp(35, 115, rng());
    const ang = rng() * Math.PI * 2;
    ac.strokeStyle = "rgba(38,22,11,0.16)";
    ac.lineWidth = lerp(1.0, 2.2, rng());
    ac.beginPath();
    ac.moveTo(x, y);
    ac.quadraticCurveTo(x + Math.cos(ang) * len * 0.5 + (rng() - 0.5) * 16, y + Math.sin(ang) * len * 0.5 + (rng() - 0.5) * 16, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ac.stroke();
  }

  // Clean border saddle-stitching accents (top & bottom margins)
  const margin = 26;
  const stitchPitch = 18;
  ac.lineCap = "round";
  bc.lineCap = "round";
  for (const sy of [margin, S - margin]) {
    // Recessed groove line
    ac.strokeStyle = "rgba(32,18,8,0.55)";
    ac.lineWidth = 3;
    ac.beginPath();
    ac.moveTo(0, sy);
    ac.lineTo(S, sy);
    ac.stroke();

    bc.strokeStyle = "rgba(72,72,72,0.7)";
    bc.lineWidth = 3;
    bc.beginPath();
    bc.moveTo(0, sy);
    bc.lineTo(S, sy);
    bc.stroke();

    // Warm waxed-linen thread dashes
    for (let sx = 6; sx < S; sx += stitchPitch) {
      ac.strokeStyle = "#c9ab7a";
      ac.lineWidth = 2.4;
      ac.beginPath();
      ac.moveTo(sx, sy);
      ac.lineTo(sx + 9, sy);
      ac.stroke();

      bc.strokeStyle = "rgba(215,215,215,0.8)";
      bc.lineWidth = 2.4;
      bc.beginPath();
      bc.moveTo(sx, sy);
      bc.lineTo(sx + 9, sy);
      bc.stroke();
    }
  }

  return {
    leather: finalizeCanvasTexture(THREE, albedoCanvas, { srgb: true, maxAnisotropy }),
    leatherRoughness: finalizeCanvasTexture(THREE, roughCanvas, { srgb: false, maxAnisotropy }),
    leatherBump: finalizeCanvasTexture(THREE, bumpCanvas, { srgb: false, maxAnisotropy }),
  };
}

// ---------------------------------------------------------------------------
// 7. Matte Wool / Velvet Cloth (Zero Moiré) + Tabard Rune + Cloak Leaf Emblem
// ---------------------------------------------------------------------------

function paintClothCanvas(hexColor, seed) {
  const S = TEX_SIZE;
  const canvas = makeCanvas(S);
  const ctx = canvas.getContext("2d");
  const baseRgb = hexToRgb(hexColor);
  const img = ctx.createImageData(S, S);

  // Soft organic low-frequency wool/velvet fiber clouding (strictly zero high-frequency moiré grid!)
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const cloud = tileableFbm(u, v, 6, 4, seed);
      const nap = tileableFbm(u, v, 14, 2, seed + 41);
      const tone = 0.89 + cloud * 0.20 + (nap - 0.5) * 0.08;
      const idx = (y * S + x) * 4;
      img.data[idx] = Math.round(clamp01((baseRgb[0] * tone) / 255) * 255);
      img.data[idx + 1] = Math.round(clamp01((baseRgb[1] * tone) / 255) * 255);
      img.data[idx + 2] = Math.round(clamp01((baseRgb[2] * tone) / 255) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const rng = createRng(seed + 79);
  const lighter = baseRgb.map(c => Math.min(255, c * 1.14 + 8));
  const darker = baseRgb.map(c => c * 0.82);
  paintOrganicBrushstrokes(ctx, rng, 180, [lighter, darker], {
    minLen: 22,
    maxLen: 72,
    minWidth: 7,
    maxWidth: 18,
    alphaMin: 0.04,
    alphaMax: 0.11,
  });

  return canvas;
}

export function createClothTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const S = TEX_SIZE;

  const crimsonCanvas = paintClothCanvas("#b52220", 7001);
  const oliveCanvas = paintClothCanvas("#4c5c34", 7103);
  const purpleCanvas = paintClothCanvas("#3e2c72", 7207);
  const creamCanvas = paintClothCanvas("#e8dfd0", 7309);

  // Shared cloth roughness (0.78..0.92) and soft organic fiber bump
  const roughCanvas = makeCanvas(S);
  const bumpCanvas = makeCanvas(S);
  const rc = roughCanvas.getContext("2d");
  const bc = bumpCanvas.getContext("2d");
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const cloud = tileableFbm(u, v, 8, 3, 7411);
      const fiber = tileableFbm(u, v, 20, 2, 7457);
      const rough = lerp(0.78, 0.92, clamp01(cloud * 0.65 + fiber * 0.35));
      const rByte = Math.round(rough * 255);
      const bByte = Math.round(clamp01(0.5 + (fiber - 0.5) * 0.34 + (cloud - 0.5) * 0.16) * 255);
      const idx = (y * S + x) * 4;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;
    }
  }
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // Tabard Rune: Cream #e8dfd0 front waist tabard with crisp red geometric spiral/rune border (#b52220)
  const tabardCanvas = paintClothCanvas("#e8dfd0", 7507);
  const tc = tabardCanvas.getContext("2d");
  tc.save();
  // Subtle warm aging vignette at edges
  const tGrad = tc.createLinearGradient(0, 0, 0, S);
  tGrad.addColorStop(0, "rgba(120,90,58,0.12)");
  tGrad.addColorStop(0.25, "rgba(120,90,58,0.0)");
  tGrad.addColorStop(0.85, "rgba(120,90,58,0.05)");
  tGrad.addColorStop(1, "rgba(92,64,38,0.18)");
  tc.fillStyle = tGrad;
  tc.fillRect(0, 0, S, S);

  const redInk = "#b52220";
  const redDark = "#8a1816";
  tc.strokeStyle = redInk;
  tc.fillStyle = redInk;
  tc.lineJoin = "miter";
  tc.lineCap = "square";

  // Outer & inner geometric frame lines
  const m = 34;
  tc.lineWidth = 10;
  tc.strokeRect(m, m, S - m * 2, S - m * 2);
  tc.lineWidth = 4;
  tc.strokeRect(m + 42, m + 42, S - (m + 42) * 2, S - (m + 42) * 2);

  // Geometric Greek-key / spiral-rune meander border along bottom and sides
  function drawSpiralRuneCell(cx, cy, size) {
    const h = size * 0.5;
    tc.beginPath();
    tc.moveTo(cx - h, cy + h * 0.65);
    tc.lineTo(cx - h, cy - h * 0.65);
    tc.lineTo(cx + h * 0.72, cy - h * 0.65);
    tc.lineTo(cx + h * 0.72, cy + h * 0.42);
    tc.lineTo(cx - h * 0.35, cy + h * 0.42);
    tc.lineTo(cx - h * 0.35, cy - h * 0.15);
    tc.lineTo(cx + h * 0.2, cy - h * 0.15);
    tc.stroke();
  }

  tc.lineWidth = 5.5;
  tc.strokeStyle = redInk;
  const cell = 38;
  // Bottom horizontal spiral-rune band
  for (let x = m + 36; x <= S - m - 36; x += cell) {
    drawSpiralRuneCell(x, S - m - 21, 24);
    drawSpiralRuneCell(x, m + 21, 24);
  }
  // Left & right vertical spiral-rune bands
  for (let y = m + 58; y <= S - m - 58; y += cell) {
    tc.save();
    tc.translate(m + 21, y);
    tc.rotate(Math.PI * 0.5);
    drawSpiralRuneCell(0, 0, 24);
    tc.restore();

    tc.save();
    tc.translate(S - m - 21, y);
    tc.rotate(-Math.PI * 0.5);
    drawSpiralRuneCell(0, 0, 24);
    tc.restore();
  }

  // Subtle central diamond-leaf stitched motif
  tc.strokeStyle = redDark;
  tc.lineWidth = 5;
  tc.beginPath();
  tc.moveTo(S * 0.5, S * 0.32);
  tc.lineTo(S * 0.60, S * 0.50);
  tc.lineTo(S * 0.5, S * 0.68);
  tc.lineTo(S * 0.40, S * 0.50);
  tc.closePath();
  tc.stroke();
  tc.restore();

  // Cloak Leaf Emblem: Olive #4c5c34 with warm gold-trim hem (#c9963b) & stylized golden 3-leaf emblem
  const cloakCanvas = paintClothCanvas("#4c5c34", 7603);
  const cc = cloakCanvas.getContext("2d");
  cc.save();
  // Subtle drapery fold shading
  const foldGrad = cc.createLinearGradient(0, 0, S, 0);
  foldGrad.addColorStop(0.0, "rgba(24,30,14,0.22)");
  foldGrad.addColorStop(0.22, "rgba(255,255,235,0.05)");
  foldGrad.addColorStop(0.50, "rgba(24,30,14,0.10)");
  foldGrad.addColorStop(0.78, "rgba(255,255,235,0.05)");
  foldGrad.addColorStop(1.0, "rgba(24,30,14,0.22)");
  cc.fillStyle = foldGrad;
  cc.fillRect(0, 0, S, S);

  // Warm gold-trim hem along bottom & side edges
  const hemY = S - 42;
  const goldMain = "#c9963b";
  const goldHi = "#e8c06c";
  const goldDark = "#8a611e";
  cc.fillStyle = goldMain;
  cc.fillRect(0, hemY, S, 24);
  cc.fillStyle = goldHi;
  cc.fillRect(0, hemY + 3, S, 4);
  cc.fillStyle = goldDark;
  cc.fillRect(0, hemY - 3, S, 3);
  cc.fillRect(0, hemY + 24, S, 3);

  // Subtle side gold trim
  cc.fillStyle = goldMain;
  cc.fillRect(10, 0, 12, S);
  cc.fillRect(S - 22, 0, 12, S);

  // Stylized golden 3-leaf Ranger emblem on the lower back of the cloak
  const ex = S * 0.5;
  const ey = S * 0.72;
  function drawGoldenLeaf(x, y, angle, len, width) {
    cc.save();
    cc.translate(x, y);
    cc.rotate(angle);
    // Drop shadow
    cc.fillStyle = "rgba(24,30,14,0.38)";
    cc.beginPath();
    cc.moveTo(0, 4);
    cc.bezierCurveTo(-width, -len * 0.35, -width * 0.72, -len * 0.85, 0, -len + 4);
    cc.bezierCurveTo(width * 0.72, -len * 0.85, width, -len * 0.35, 0, 4);
    cc.fill();

    // Leaf body gradient
    const lg = cc.createLinearGradient(-width, -len, width, 0);
    lg.addColorStop(0, goldHi);
    lg.addColorStop(0.55, goldMain);
    lg.addColorStop(1, goldDark);
    cc.fillStyle = lg;
    cc.strokeStyle = goldDark;
    cc.lineWidth = 3;
    cc.beginPath();
    cc.moveTo(0, 0);
    cc.bezierCurveTo(-width, -len * 0.35, -width * 0.72, -len * 0.85, 0, -len);
    cc.bezierCurveTo(width * 0.72, -len * 0.85, width, -len * 0.35, 0, 0);
    cc.fill();
    cc.stroke();

    // Central leaf vein
    cc.strokeStyle = "#f4d794";
    cc.lineWidth = 2.4;
    cc.beginPath();
    cc.moveTo(0, -4);
    cc.lineTo(0, -len * 0.84);
    cc.stroke();
    cc.restore();
  }

  // Stem & binding ring
  cc.strokeStyle = goldMain;
  cc.lineWidth = 6;
  cc.lineCap = "round";
  cc.beginPath();
  cc.moveTo(ex, ey + 28);
  cc.lineTo(ex, ey - 8);
  cc.stroke();

  // Three golden leaves fanning upward
  drawGoldenLeaf(ex, ey - 6, 0, 108, 34);
  drawGoldenLeaf(ex - 6, ey + 2, -0.68, 86, 28);
  drawGoldenLeaf(ex + 6, ey + 2, 0.68, 86, 28);

  // Small gold clasp dot at leaf base
  cc.fillStyle = goldHi;
  cc.beginPath();
  cc.arc(ex, ey + 2, 8, 0, Math.PI * 2);
  cc.fill();
  cc.restore();

  return {
    clothCrimson: finalizeCanvasTexture(THREE, crimsonCanvas, { srgb: true, maxAnisotropy }),
    clothOlive: finalizeCanvasTexture(THREE, oliveCanvas, { srgb: true, maxAnisotropy }),
    clothPurple: finalizeCanvasTexture(THREE, purpleCanvas, { srgb: true, maxAnisotropy }),
    clothCream: finalizeCanvasTexture(THREE, creamCanvas, { srgb: true, maxAnisotropy }),
    clothRoughness: finalizeCanvasTexture(THREE, roughCanvas, { srgb: false, maxAnisotropy }),
    clothBump: finalizeCanvasTexture(THREE, bumpCanvas, { srgb: false, maxAnisotropy }),
    tabardRune: finalizeCanvasTexture(THREE, tabardCanvas, {
      srgb: true,
      maxAnisotropy,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
    cloakLeafEmblem: finalizeCanvasTexture(THREE, cloakCanvas, {
      srgb: true,
      maxAnisotropy,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
  };
}

// ---------------------------------------------------------------------------
// 8. 512x512 Glossy Chibi Eyes (Transparent Background, ONE Crisp Highlight)
// ---------------------------------------------------------------------------

function buildChibiEyeCanvas({ upperIris, midIris, lowerGlow, rimBounce, outline }) {
  const S = TEX_SIZE;
  const canvas = makeCanvas(S);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, S, S);

  const cx = S * 0.5;
  const cy = S * 0.5;
  const rx = S * 0.36;
  const ry = S * 0.42;

  ctx.save();
  // Clip to clean chibi oval eye shape
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.closePath();
  ctx.save();
  ctx.clip();

  // Base vertical iris gradient: deep rich upper iris -> luminous warm/violet lower iris glow
  const irisGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
  irisGrad.addColorStop(0.0, upperIris);
  irisGrad.addColorStop(0.46, midIris);
  irisGrad.addColorStop(0.82, lowerGlow);
  irisGrad.addColorStop(1.0, rimBounce);
  ctx.fillStyle = irisGrad;
  ctx.fillRect(0, 0, S, S);

  // Soft lower-iris luminous crescent glow
  const glowGrad = ctx.createRadialGradient(cx, cy + ry * 0.42, rx * 0.08, cx, cy + ry * 0.42, rx * 0.85);
  glowGrad.addColorStop(0.0, rimBounce);
  glowGrad.addColorStop(0.55, rgbaStr(hexToRgb(lowerGlow), 0.55));
  glowGrad.addColorStop(1.0, rgbaStr(hexToRgb(lowerGlow), 0));
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, S, S);

  // Deep dark central pupil (slightly soft edge)
  const pupilGrad = ctx.createRadialGradient(cx, cy - ry * 0.04, rx * 0.18, cx, cy - ry * 0.04, rx * 0.56);
  pupilGrad.addColorStop(0.0, "rgba(8,4,2,0.96)");
  pupilGrad.addColorStop(0.75, "rgba(12,6,4,0.88)");
  pupilGrad.addColorStop(1.0, "rgba(12,6,4,0)");
  ctx.fillStyle = pupilGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy - ry * 0.04, rx * 0.52, ry * 0.50, 0, 0, Math.PI * 2);
  ctx.fill();

  // Upper eyelid shadow depth for glossy dome feel
  const lidGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy - ry * 0.15);
  lidGrad.addColorStop(0.0, "rgba(10,4,2,0.68)");
  lidGrad.addColorStop(1.0, "rgba(10,4,2,0)");
  ctx.fillStyle = lidGrad;
  ctx.fillRect(0, 0, S, S);

  // Subtle soft bottom crescent rim-bounce
  ctx.strokeStyle = rgbaStr(hexToRgb(rimBounce), 0.55);
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(cx, cy + ry * 0.04, rx * 0.78, ry * 0.80, 0, Math.PI * 0.18, Math.PI * 0.82);
  ctx.stroke();

  // ONE crisp round white upper-left specular highlight (no cluttered extra sparkles)
  const hx = cx - rx * 0.30;
  const hy = cy - ry * 0.30;
  const hr = rx * 0.25;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore(); // end clip

  // Crisp dark rim outline around the glossy chibi eye
  ctx.strokeStyle = outline;
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx - 4, ry - 4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  return canvas;
}

export function createEyeTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);

  const espressoCanvas = buildChibiEyeCanvas({
    upperIris: "#1e0d05",
    midIris: "#3b1b0a",
    lowerGlow: "#8a471a",
    rimBounce: "#b66424",
    outline: "#160904",
  });

  const violetCanvas = buildChibiEyeCanvas({
    upperIris: "#28144d",
    midIris: "#4d2b8a",
    lowerGlow: "#7d54cc",
    rimBounce: "#9c72e8",
    outline: "#190c33",
  });

  return {
    eyeEspresso: finalizeCanvasTexture(THREE, espressoCanvas, {
      srgb: true,
      maxAnisotropy,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
    eyeViolet: finalizeCanvasTexture(THREE, violetCanvas, {
      srgb: true,
      maxAnisotropy,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
  };
}

// ---------------------------------------------------------------------------
// Main Bundle Factory: createPainterlyTextures(maxAnisotropy = 4)
// Also accepts createPainterlyTextures(THREE, maxAnisotropy = 4)
// ---------------------------------------------------------------------------

export function createPainterlyTextures(arg1 = 4, arg2 = 4) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);

  const redCap = createRedCapTextures(THREE, maxAnisotropy);
  const purpleCap = createPurpleCapTextures(THREE, maxAnisotropy);
  const gillsSet = createGillsTextures(THREE, maxAnisotropy);
  const steelSet = createSteelTextures(THREE, maxAnisotropy);
  const goldSet = createGoldTextures(THREE, maxAnisotropy);
  const leatherSet = createLeatherTextures(THREE, maxAnisotropy);
  const clothSet = createClothTextures(THREE, maxAnisotropy);
  const eyeSet = createEyeTextures(THREE, maxAnisotropy);

  const bundle = {
    ...redCap,
    ...purpleCap,
    ...gillsSet,
    ...steelSet,
    ...goldSet,
    ...leatherSet,
    ...clothSet,
    ...eyeSet,
  };

  bundle.dispose = function disposePainterlyTextures() {
    for (const val of Object.values(bundle)) {
      if (val && typeof val.dispose === "function" && val !== bundle.dispose) {
        val.dispose();
      }
    }
  };

  return bundle;
}

// ---------------------------------------------------------------------------
// Convenience Material Factory: createPainterlyMaterials(THREE, textures)
// Also accepts createPainterlyMaterials(textures) or createPainterlyMaterials()
// ---------------------------------------------------------------------------

export function createPainterlyMaterials(arg1, arg2) {
  let THREE = DefaultTHREE;
  let textures = null;
  let ownsTextures = false;

  if (arg1 && typeof arg1 === "object" && typeof arg1.MeshStandardMaterial === "function") {
    THREE = arg1;
    textures = arg2 || null;
  } else if (arg1 && typeof arg1 === "object") {
    textures = arg1;
  }

  if (!textures) {
    textures = createPainterlyTextures(THREE, 4);
    ownsTextures = true;
  }

  const DoubleSide = THREE.DoubleSide;
  const Color = THREE.Color;

  const mats = {
    capRed: new THREE.MeshPhysicalMaterial({
      map: textures.capRed,
      roughnessMap: textures.capRedRoughness,
      bumpMap: textures.capRedBump,
      bumpScale: 0.014,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.22,
      clearcoatRoughness: 0.45,
      sheen: 0.75,
      sheenColor: new Color("#ffb89c"),
      sheenRoughness: 0.55,
    }),
    capPurple: new THREE.MeshPhysicalMaterial({
      map: textures.capPurple,
      roughnessMap: textures.capPurpleRoughness,
      bumpMap: textures.capPurpleBump,
      bumpScale: 0.016,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.65,
      sheenColor: new Color("#b895f5"),
      sheenRoughness: 0.62,
    }),
    gills: new THREE.MeshStandardMaterial({
      map: textures.gills,
      bumpMap: textures.gillsBump,
      bumpScale: 0.022,
      aoMap: textures.gillsAo,
      aoMapIntensity: 0.85,
      roughness: 0.82,
      metalness: 0.0,
      side: DoubleSide,
    }),
    steel: new THREE.MeshStandardMaterial({
      map: textures.steel,
      roughnessMap: textures.steelRoughness,
      bumpMap: textures.steelBump,
      bumpScale: 0.010,
      roughness: 1.0,
      metalness: 0.78,
    }),
    gold: new THREE.MeshStandardMaterial({
      map: textures.gold,
      roughnessMap: textures.goldRoughness,
      bumpMap: textures.goldBump,
      bumpScale: 0.008,
      roughness: 1.0,
      metalness: 0.86,
    }),
    leather: new THREE.MeshStandardMaterial({
      map: textures.leather,
      roughnessMap: textures.leatherRoughness,
      bumpMap: textures.leatherBump,
      bumpScale: 0.014,
      roughness: 1.0,
      metalness: 0.04,
    }),
    leatherDark: new THREE.MeshStandardMaterial({
      color: new Color("#6e4c30"),
      map: textures.leather,
      roughnessMap: textures.leatherRoughness,
      bumpMap: textures.leatherBump,
      bumpScale: 0.014,
      roughness: 1.0,
      metalness: 0.04,
    }),
    leatherRedStrap: new THREE.MeshStandardMaterial({
      color: new Color("#8f3a29"),
      roughnessMap: textures.leatherRoughness,
      bumpMap: textures.leatherBump,
      bumpScale: 0.012,
      roughness: 1.0,
      metalness: 0.04,
    }),
    clothCrimson: new THREE.MeshPhysicalMaterial({
      map: textures.clothCrimson,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.010,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.55,
      sheenColor: new Color("#e26b66"),
      sheenRoughness: 0.7,
      side: DoubleSide,
    }),
    clothOlive: new THREE.MeshPhysicalMaterial({
      map: textures.clothOlive,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.010,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.5,
      sheenColor: new Color("#8fa368"),
      sheenRoughness: 0.72,
      side: DoubleSide,
    }),
    clothPurple: new THREE.MeshPhysicalMaterial({
      map: textures.clothPurple,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.010,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.55,
      sheenColor: new Color("#8973c9"),
      sheenRoughness: 0.68,
      side: DoubleSide,
    }),
    clothCream: new THREE.MeshPhysicalMaterial({
      map: textures.clothCream,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.009,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.35,
      sheenColor: new Color("#fff8eb"),
      sheenRoughness: 0.78,
      side: DoubleSide,
    }),
    tabardRune: new THREE.MeshPhysicalMaterial({
      map: textures.tabardRune,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.009,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.35,
      sheenColor: new Color("#fff5e6"),
      sheenRoughness: 0.75,
      side: DoubleSide,
    }),
    cloakLeafEmblem: new THREE.MeshPhysicalMaterial({
      map: textures.cloakLeafEmblem,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.011,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.52,
      sheenColor: new Color("#8fa368"),
      sheenRoughness: 0.72,
      side: DoubleSide,
    }),
    oakWood: new THREE.MeshStandardMaterial({
      color: new Color("#5a3922"),
      roughnessMap: textures.leatherRoughness,
      bumpMap: textures.leatherBump,
      bumpScale: 0.020,
      roughness: 0.88,
      metalness: 0.02,
    }),
    darkIron: new THREE.MeshStandardMaterial({
      color: new Color("#363b42"),
      roughnessMap: textures.steelRoughness,
      bumpMap: textures.steelBump,
      bumpScale: 0.010,
      roughness: 0.85,
      metalness: 0.72,
    }),
    amberCrystal: new THREE.MeshPhysicalMaterial({
      color: new Color("#ffbe3b"),
      emissive: new Color("#ffb833"),
      emissiveIntensity: 1.45,
      roughness: 0.14,
      metalness: 0.05,
      transmission: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    }),
    amberHalo: new THREE.MeshBasicMaterial({
      color: new Color("#ffd466"),
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
    leafGreen: new THREE.MeshStandardMaterial({
      color: new Color("#55b338"),
      emissive: new Color("#1d4510"),
      emissiveIntensity: 0.18,
      roughness: 0.48,
      metalness: 0.02,
      side: DoubleSide,
    }),
    eyeEspresso: new THREE.MeshPhysicalMaterial({
      map: textures.eyeEspresso,
      transparent: true,
      alphaTest: 0.05,
      roughness: 0.12,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      emissive: new Color("#3a1b0a"),
      emissiveMap: textures.eyeEspresso,
      emissiveIntensity: 0.25,
    }),
    eyeViolet: new THREE.MeshPhysicalMaterial({
      map: textures.eyeViolet,
      transparent: true,
      alphaTest: 0.05,
      roughness: 0.12,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      emissive: new Color("#3f2078"),
      emissiveMap: textures.eyeViolet,
      emissiveIntensity: 0.28,
    }),
  };

  mats.textures = textures;
  mats.dispose = function disposePainterlyMaterials() {
    for (const [k, val] of Object.entries(mats)) {
      if (k === "textures" || k === "dispose") continue;
      if (val && typeof val.dispose === "function") val.dispose();
    }
    if (ownsTextures && textures && typeof textures.dispose === "function") {
      textures.dispose();
    }
  };

  return mats;
}
