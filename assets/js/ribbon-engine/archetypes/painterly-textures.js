/**
 * Painterly 512px Procedural PBR Texture & Material Library (v2 High-Contrast Art Direction)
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
 * Draw expressive painterly brushstrokes & dabs wrapping seamlessly horizontally.
 */
function paintOrganicBrushstrokes(ctx, rng, count, colors, {
  minLen = 28,
  maxLen = 92,
  minWidth = 7,
  maxWidth = 24,
  alphaMin = 0.09,
  alphaMax = 0.24,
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
        x + (rng() - 0.5) * 16 + ox,
        y + (rng() - 0.5) * 16,
        x + dx + ox,
        y + dy
      );
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 1 & 2. Mushroom Cap Textures (High-Contrast Red-Orange & Purple Arcane)
// ---------------------------------------------------------------------------

function buildMushroomCapSet(THREE, maxAnisotropy, config) {
  const {
    seed,
    crownHex,
    midHex,
    rimHex,
    strokeColors,
    dabColors,
    spotHex,
    spotRimHex,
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

  // Rich storybook crown-to-rim gradient with deep shadowed rim contrast
  const grad = ac.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0.0, crownHex);
  grad.addColorStop(0.50, midHex);
  grad.addColorStop(0.84, rimHex);
  grad.addColorStop(1.0, rimHex);
  ac.fillStyle = grad;
  ac.fillRect(0, 0, S, S);

  // Painterly fBm roughness & bump base
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const n = tileableFbm(u, v, 8, 4, seed + 11);
      const fine = tileableFbm(u, v, 24, 2, seed + 29);
      const roughVal = Math.round(lerp(roughMin, roughMax, clamp01(n * 0.72 + fine * 0.28)) * 255);
      const bumpVal = Math.round(clamp01(0.45 + (n - 0.5) * 0.42 + (fine - 0.5) * 0.22) * 255);
      const idx = (y * S + x) * 4;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;
    }
  }
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // Broad painterly storybook brushwork
  paintOrganicBrushstrokes(ac, rng, 340, strokeColors.map(hexToRgb), {
    minLen: 26,
    maxLen: 96,
    minWidth: 9,
    maxWidth: 28,
    alphaMin: 0.10,
    alphaMax: 0.24,
    angleBias: 0,
    angleSpread: Math.PI * 0.85,
  });

  // Shorter expressive painterly dabs for unmistakable storybook texture
  paintOrganicBrushstrokes(ac, rng, 220, dabColors.map(hexToRgb), {
    minLen: 10,
    maxLen: 30,
    minWidth: 6,
    maxWidth: 16,
    alphaMin: 0.10,
    alphaMax: 0.22,
    angleBias: 0,
    angleSpread: Math.PI,
  });

  if (weatheredFibers) {
    paintOrganicBrushstrokes(ac, rng, 210, [hexToRgb("#9c72e0"), hexToRgb("#2a1352"), hexToRgb("#6c44b5")], {
      minLen: 20,
      maxLen: 68,
      minWidth: 2.5,
      maxWidth: 7,
      alphaMin: 0.08,
      alphaMax: 0.18,
      angleBias: Math.PI * 0.5,
      angleSpread: 0.35,
    });
  }

  // Non-overlapping organic cream spots (varied sizes, wrapped horizontally)
  const spots = [];
  let attempts = 0;
  while (spots.length < spotCount && attempts < spotCount * 30) {
    attempts++;
    const y = lerp(S * 0.10, S * 0.86, rng());
    const x = rng() * S;
    const baseR = lerp(12, 34, Math.pow(rng(), 1.3));
    let overlaps = false;
    for (const s of spots) {
      let dx = Math.abs(x - s.x);
      if (dx > S * 0.5) dx = S - dx;
      const dy = y - s.y;
      if (Math.hypot(dx, dy) < (baseR + s.r) * 1.26) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      spots.push({
        x,
        y,
        r: baseR,
        aspectX: lerp(0.85, 1.18, rng()),
        aspectY: lerp(0.82, 1.14, rng()),
        rot: rng() * Math.PI,
      });
    }
  }

  const spotRgb = hexToRgb(spotHex);
  const rimRgb = hexToRgb(spotRimHex);
  const haloRgb = hexToRgb(spotHaloHex);
  const hiRgb = hexToRgb(spotHighlightHex);
  const spotRoughByte = Math.round(spotRoughness * 255);

  for (const s of spots) {
    for (const ox of [-S, 0, S]) {
      const cx = s.x + ox;
      if (cx + s.r * 1.8 < 0 || cx - s.r * 1.8 > S) continue;

      ac.save();
      ac.translate(cx, s.y);
      ac.rotate(s.rot);
      ac.scale(s.aspectX, s.aspectY);

      // Rich warm-ochre painterly shadow halo around spot perimeter
      const haloGrad = ac.createRadialGradient(0, 0, s.r * 0.62, 0, 0, s.r * 1.42);
      haloGrad.addColorStop(0, rgbaStr(haloRgb, 0.58));
      haloGrad.addColorStop(1, rgbaStr(haloRgb, 0));
      ac.fillStyle = haloGrad;
      ac.beginPath();
      ac.arc(0, 0, s.r * 1.42, 0, Math.PI * 2);
      ac.fill();

      // Organic cream spot body with warm painterly rim shading + bright crown dab
      const spotGrad = ac.createRadialGradient(-s.r * 0.22, -s.r * 0.22, s.r * 0.10, 0, 0, s.r);
      spotGrad.addColorStop(0.0, rgbaStr(hiRgb, 1.0));
      spotGrad.addColorStop(0.62, rgbaStr(spotRgb, 0.98));
      spotGrad.addColorStop(0.86, rgbaStr(rimRgb, 0.85));
      spotGrad.addColorStop(1.0, rgbaStr(rimRgb, 0));
      ac.fillStyle = spotGrad;
      ac.beginPath();
      ac.arc(0, 0, s.r, 0, Math.PI * 2);
      ac.fill();
      ac.restore();

      // Smoother roughness on spots
      rc.save();
      rc.translate(cx, s.y);
      rc.rotate(s.rot);
      rc.scale(s.aspectX, s.aspectY);
      const rg = rc.createRadialGradient(0, 0, s.r * 0.2, 0, 0, s.r);
      rg.addColorStop(0, `rgba(${spotRoughByte},${spotRoughByte},${spotRoughByte},0.88)`);
      rg.addColorStop(1, `rgba(${spotRoughByte},${spotRoughByte},${spotRoughByte},0)`);
      rc.fillStyle = rg;
      rc.beginPath();
      rc.arc(0, 0, s.r, 0, Math.PI * 2);
      rc.fill();
      rc.restore();

      // Stronger raised spot pillow in bump map
      bc.save();
      bc.translate(cx, s.y);
      bc.rotate(s.rot);
      bc.scale(s.aspectX, s.aspectY);
      const bg = bc.createRadialGradient(0, 0, s.r * 0.12, 0, 0, s.r * 1.08);
      bg.addColorStop(0, "rgba(238,238,238,0.82)");
      bg.addColorStop(0.72, "rgba(195,195,195,0.58)");
      bg.addColorStop(1, "rgba(128,128,128,0)");
      bc.fillStyle = bg;
      bc.beginPath();
      bc.arc(0, 0, s.r * 1.08, 0, Math.PI * 2);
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
    crownHex: "#ee4d33",
    midHex: "#c92c17",
    rimHex: "#8c190c",
    strokeColors: ["#f56742", "#d9351e", "#9a1d0e", "#ff7c4f"],
    dabColors: ["#ff8957", "#b52110", "#e34227"],
    spotHex: "#f6e6c4",
    spotRimHex: "#d8a35c",
    spotHaloHex: "#8f3414",
    spotHighlightHex: "#fff7e2",
    roughMin: 0.55,
    roughMax: 0.70,
    spotRoughness: 0.50,
    spotCount: 28,
  });
  return { capRed: set.map, capRedRoughness: set.roughnessMap, capRedBump: set.bumpMap };
}

export function createPurpleCapTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const set = buildMushroomCapSet(THREE, maxAnisotropy, {
    seed: 2027,
    crownHex: "#885cd0",
    midHex: "#5a3399",
    rimHex: "#33195c",
    strokeColors: ["#9d71e2", "#683fb0", "#3a1d6b", "#b28bf0"],
    dabColors: ["#a980ea", "#43227a", "#784ec4"],
    spotHex: "#f6e8cc",
    spotRimHex: "#c5a6de",
    spotHaloHex: "#381e63",
    spotHighlightHex: "#fff7e6",
    roughMin: 0.58,
    roughMax: 0.74,
    spotRoughness: 0.53,
    spotCount: 22,
    weatheredFibers: true,
  });
  return { capPurple: set.map, capPurpleRoughness: set.roughnessMap, capPurpleBump: set.bumpMap };
}

// ---------------------------------------------------------------------------
// 3. High-Contrast Warm-Beige Radial Mushroom Gills (gills + gillsBump + gillsAo)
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

  // Much deeper warm-umber valley vs warm sunlit beige gill ridge contrast
  const ridgeSun = hexToRgb("#f2e0be");
  const ridgeBase = hexToRgb("#e8d2ac");
  const grooveMid = hexToRgb("#6e4727");
  const grooveDeep = hexToRgb("#3e2310");

  const primaryGillCount = 44;

  for (let y = 0; y < S; y++) {
    const dy = (y - cy) / (S * 0.5);
    for (let x = 0; x < S; x++) {
      const dx = (x - cx) / (S * 0.5);
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);

      const wobble =
        Math.sin(r * 9.5 + ang * 3.0) * 0.022 +
        Math.sin(r * 17.0 - ang * 5.0) * 0.011;
      const theta = ang + wobble;

      // Sharper ridge profile so deep umber grooves pop unmistakably from below & 3/4 views
      const primaryWave = Math.cos(theta * primaryGillCount);
      const primaryRidge = Math.pow(clamp01(primaryWave * 0.5 + 0.5), 0.95);

      const secMask = clamp01((r - 0.38) / 0.20);
      const secWave = Math.cos((theta + Math.PI / primaryGillCount) * primaryGillCount);
      const secRidge = Math.pow(clamp01(secWave * 0.5 + 0.5), 1.05) * secMask * 0.85;

      let height = Math.max(primaryRidge, secRidge);

      const stalkHole = clamp01((r - 0.13) / 0.08);
      const outerFade = 1.0 - clamp01((r - 0.90) / 0.12) * 0.32;
      height = clamp01(height * stalkHole * outerFade + (1 - stalkHole) * 0.14);

      const grain = (tileableFbm(x / S, y / S, 16, 2, 3037) - 0.5) * 0.08;
      const h = clamp01(height + grain);

      let rCol, gCol, bCol;
      if (h < 0.44) {
        const t = h / 0.44;
        rCol = lerp(grooveDeep[0], grooveMid[0], t);
        gCol = lerp(grooveDeep[1], grooveMid[1], t);
        bCol = lerp(grooveDeep[2], grooveMid[2], t);
      } else if (h < 0.78) {
        const t = (h - 0.44) / 0.34;
        rCol = lerp(grooveMid[0], ridgeBase[0], t);
        gCol = lerp(grooveMid[1], ridgeBase[1], t);
        bCol = lerp(grooveMid[2], ridgeBase[2], t);
      } else {
        const t = (h - 0.78) / 0.22;
        rCol = lerp(ridgeBase[0], ridgeSun[0], t);
        gCol = lerp(ridgeBase[1], ridgeSun[1], t);
        bCol = lerp(ridgeBase[2], ridgeSun[2], t);
      }

      const stalkShade = lerp(0.68, 1.0, clamp01((r - 0.12) / 0.30));
      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(clamp01((rCol * stalkShade) / 255) * 255);
      aImg.data[idx + 1] = Math.round(clamp01((gCol * stalkShade) / 255) * 255);
      aImg.data[idx + 2] = Math.round(clamp01((bCol * stalkShade) / 255) * 255);
      aImg.data[idx + 3] = 255;

      const bumpByte = Math.round(h * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;

      const aoVal = clamp01(lerp(0.16, 1.0, Math.pow(h, 0.9)) * lerp(0.60, 1.0, stalkHole));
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
// 4. Dark Brushed Gunmetal Plate Steel (High-Contrast Forged Darks -> Highlights)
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

  const darkRgb = hexToRgb("#363c46");
  const hiRgb = hexToRgb("#646e7d");
  const aImg = ac.createImageData(S, S);
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const forged = tileableFbm(u, v, 6, 4, 4101);
      const streak = tileableFbm(u * 0.25, v * 3.0, 12, 3, 4127);
      const patina = Math.max(0, Math.abs(u - 0.5) * 2 - 0.74) * 1.6 +
                     Math.max(0, Math.abs(v - 0.5) * 2 - 0.74) * 1.6;
      const mix = clamp01(forged * 0.72 + streak * 0.28 - patina * 0.35);

      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(lerp(darkRgb[0], hiRgb[0], mix));
      aImg.data[idx + 1] = Math.round(lerp(darkRgb[1], hiRgb[1], mix));
      aImg.data[idx + 2] = Math.round(lerp(darkRgb[2], hiRgb[2], mix));
      aImg.data[idx + 3] = 255;

      const rough = lerp(0.35, 0.48, clamp01(forged * 0.60 + streak * 0.40 + patina * 0.20));
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const bumpByte = Math.round(clamp01(0.5 + (forged - 0.5) * 0.38 + (streak - 0.5) * 0.34) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;
    }
  }

  ac.putImageData(aImg, 0, 0);
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // Crisper directional brushed micro-scratches
  ac.lineCap = "round";
  bc.lineCap = "round";
  for (let i = 0; i < 480; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = lerp(20, 108, rng());
    const ang = (rng() - 0.5) * 0.16;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    const bright = rng() > 0.44;

    ac.strokeStyle = bright ? "rgba(182,196,216,0.18)" : "rgba(26,30,38,0.22)";
    ac.lineWidth = lerp(0.7, 1.7, rng());
    bc.strokeStyle = bright ? "rgba(180,180,180,0.24)" : "rgba(82,82,82,0.24)";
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
// 5. Warm Antique Gold / Brass (Burnished Bronze Shadows -> Sunlit Gold Highlights)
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

  const shadowRgb = hexToRgb("#8a5d1c");
  const hiRgb = hexToRgb("#e3b24e");
  const aImg = ac.createImageData(S, S);
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const burnish = tileableFbm(u, v, 6, 4, 5107);
      const hammer = tileableFbm(u, v, 18, 2, 5153);
      const mix = clamp01(burnish * 0.72 + hammer * 0.28);

      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(lerp(shadowRgb[0], hiRgb[0], mix));
      aImg.data[idx + 1] = Math.round(lerp(shadowRgb[1], hiRgb[1], mix));
      aImg.data[idx + 2] = Math.round(lerp(shadowRgb[2], hiRgb[2], mix));
      aImg.data[idx + 3] = 255;

      const rough = lerp(0.28, 0.36, clamp01(burnish * 0.65 + hammer * 0.35));
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const bumpByte = Math.round(clamp01(0.5 + (hammer - 0.5) * 0.44 + (burnish - 0.5) * 0.22) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;
    }
  }

  ac.putImageData(aImg, 0, 0);
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  for (let i = 0; i < 160; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const rad = lerp(6, 20, rng());
    const g = bc.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, "rgba(96,96,96,0.28)");
    g.addColorStop(0.7, "rgba(156,156,156,0.18)");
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
// 6. Stitched Worn Dark Brown Leather (Rich Patina + Crisp Saddle Stitching)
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

  const darkRgb = hexToRgb("#422512");
  const midRgb = hexToRgb("#6b4426");
  const wornRgb = hexToRgb("#8a5a34");
  const aImg = ac.createImageData(S, S);
  const rImg = rc.createImageData(S, S);
  const bImg = bc.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro = tileableFbm(u, v, 5, 3, 6101);
      const pebble = tileableFbm(u, v, 28, 3, 6133);
      const edgeWear = Math.max(0, Math.abs(v - 0.5) * 2 - 0.72) * 1.3;
      const mix = clamp01(macro * 0.65 + pebble * 0.35 + edgeWear * 0.25);

      let rCol, gCol, bCol;
      if (mix < 0.55) {
        const t = mix / 0.55;
        rCol = lerp(darkRgb[0], midRgb[0], t);
        gCol = lerp(darkRgb[1], midRgb[1], t);
        bCol = lerp(darkRgb[2], midRgb[2], t);
      } else {
        const t = (mix - 0.55) / 0.45;
        rCol = lerp(midRgb[0], wornRgb[0], t);
        gCol = lerp(midRgb[1], wornRgb[1], t);
        bCol = lerp(midRgb[2], wornRgb[2], t);
      }

      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(rCol);
      aImg.data[idx + 1] = Math.round(gCol);
      aImg.data[idx + 2] = Math.round(bCol);
      aImg.data[idx + 3] = 255;

      const rough = lerp(0.52, 0.68, clamp01(0.55 * (1 - pebble) + 0.45 * macro - edgeWear * 0.15));
      const rByte = Math.round(rough * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const bumpByte = Math.round(clamp01(0.46 + (pebble - 0.5) * 0.68 + (macro - 0.5) * 0.24) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;
    }
  }

  ac.putImageData(aImg, 0, 0);
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // Expressive worn leather creases
  for (let i = 0; i < 85; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = lerp(35, 125, rng());
    const ang = rng() * Math.PI * 2;
    ac.strokeStyle = "rgba(30,15,6,0.24)";
    ac.lineWidth = lerp(1.2, 2.6, rng());
    ac.beginPath();
    ac.moveTo(x, y);
    ac.quadraticCurveTo(
      x + Math.cos(ang) * len * 0.5 + (rng() - 0.5) * 18,
      y + Math.sin(ang) * len * 0.5 + (rng() - 0.5) * 18,
      x + Math.cos(ang) * len,
      y + Math.sin(ang) * len
    );
    ac.stroke();
  }

  // Crisp border saddle-stitching accents
  const margin = 26;
  const stitchPitch = 18;
  ac.lineCap = "round";
  bc.lineCap = "round";
  for (const sy of [margin, S - margin]) {
    ac.strokeStyle = "rgba(24,12,4,0.72)";
    ac.lineWidth = 3.5;
    ac.beginPath();
    ac.moveTo(0, sy);
    ac.lineTo(S, sy);
    ac.stroke();

    bc.strokeStyle = "rgba(56,56,56,0.8)";
    bc.lineWidth = 3.5;
    bc.beginPath();
    bc.moveTo(0, sy);
    bc.lineTo(S, sy);
    bc.stroke();

    for (let sx = 6; sx < S; sx += stitchPitch) {
      ac.strokeStyle = "#dec08b";
      ac.lineWidth = 2.8;
      ac.beginPath();
      ac.moveTo(sx, sy);
      ac.lineTo(sx + 9, sy);
      ac.stroke();

      bc.strokeStyle = "rgba(232,232,232,0.88)";
      bc.lineWidth = 2.8;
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
// 7. Matte Wool / Velvet Cloth (Deeper Painterly Fold Shading, Zero Moiré)
//    + High-Contrast Tabard Rune + Golden 3-Leaf Cloak Emblem
// ---------------------------------------------------------------------------

function paintClothCanvas(hexColor, seed) {
  const S = TEX_SIZE;
  const canvas = makeCanvas(S);
  const ctx = canvas.getContext("2d");
  const baseRgb = hexToRgb(hexColor);
  const img = ctx.createImageData(S, S);

  // Rich painterly low-frequency wool/velvet tonal depth (zero high-frequency moiré)
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const cloud = tileableFbm(u, v, 5, 4, seed);
      const nap = tileableFbm(u, v, 14, 2, seed + 41);
      const tone = 0.80 + cloud * 0.36 + (nap - 0.5) * 0.12;
      const idx = (y * S + x) * 4;
      img.data[idx] = Math.round(clamp01((baseRgb[0] * tone) / 255) * 255);
      img.data[idx + 1] = Math.round(clamp01((baseRgb[1] * tone) / 255) * 255);
      img.data[idx + 2] = Math.round(clamp01((baseRgb[2] * tone) / 255) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const rng = createRng(seed + 79);
  const lighter = baseRgb.map(c => Math.min(255, c * 1.24 + 12));
  const darker = baseRgb.map(c => c * 0.70);
  paintOrganicBrushstrokes(ctx, rng, 240, [lighter, darker], {
    minLen: 24,
    maxLen: 82,
    minWidth: 8,
    maxWidth: 22,
    alphaMin: 0.06,
    alphaMax: 0.16,
  });

  return canvas;
}

export function createClothTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);
  const S = TEX_SIZE;

  const crimsonCanvas = paintClothCanvas("#b52220", 7001);
  const oliveCanvas = paintClothCanvas("#4c5c34", 7103);
  const purpleCanvas = paintClothCanvas("#3e2c72", 7207);
  const creamCanvas = paintClothCanvas("#ede4d3", 7309);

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
      const bByte = Math.round(clamp01(0.5 + (fiber - 0.5) * 0.42 + (cloud - 0.5) * 0.22) * 255);
      const idx = (y * S + x) * 4;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;
    }
  }
  rc.putImageData(rImg, 0, 0);
  bc.putImageData(bImg, 0, 0);

  // High-Contrast Tabard Rune: Cream #efe5d4 with BOLD red geometric spiral/rune border & center spiral motif
  const tabardCanvas = paintClothCanvas("#efe5d4", 7507);
  const tc = tabardCanvas.getContext("2d");
  tc.save();
  const tGrad = tc.createLinearGradient(0, 0, 0, S);
  tGrad.addColorStop(0, "rgba(105,72,42,0.16)");
  tGrad.addColorStop(0.22, "rgba(105,72,42,0.0)");
  tGrad.addColorStop(0.84, "rgba(105,72,42,0.06)");
  tGrad.addColorStop(1, "rgba(82,52,28,0.22)");
  tc.fillStyle = tGrad;
  tc.fillRect(0, 0, S, S);

  const redInk = "#b52220";
  const redDeep = "#7d1312";
  tc.strokeStyle = redInk;
  tc.fillStyle = redInk;
  tc.lineJoin = "miter";
  tc.lineCap = "square";

  // Bold outer & inner geometric frame lines
  const m = 28;
  tc.lineWidth = 14;
  tc.strokeRect(m, m, S - m * 2, S - m * 2);
  tc.lineWidth = 6;
  tc.strokeRect(m + 52, m + 52, S - (m + 52) * 2, S - (m + 52) * 2);

  function drawSpiralRuneCell(cx, cy, size) {
    const h = size * 0.5;
    tc.beginPath();
    tc.moveTo(cx - h, cy + h * 0.68);
    tc.lineTo(cx - h, cy - h * 0.68);
    tc.lineTo(cx + h * 0.74, cy - h * 0.68);
    tc.lineTo(cx + h * 0.74, cy + h * 0.44);
    tc.lineTo(cx - h * 0.36, cy + h * 0.44);
    tc.lineTo(cx - h * 0.36, cy - h * 0.16);
    tc.lineTo(cx + h * 0.22, cy - h * 0.16);
    tc.stroke();
  }

  tc.lineWidth = 7.5;
  tc.strokeStyle = redInk;
  const cell = 44;
  for (let x = m + 42; x <= S - m - 42; x += cell) {
    drawSpiralRuneCell(x, S - m - 26, 28);
    drawSpiralRuneCell(x, m + 26, 28);
  }
  for (let y = m + 68; y <= S - m - 68; y += cell) {
    tc.save();
    tc.translate(m + 26, y);
    tc.rotate(Math.PI * 0.5);
    drawSpiralRuneCell(0, 0, 28);
    tc.restore();

    tc.save();
    tc.translate(S - m - 26, y);
    tc.rotate(-Math.PI * 0.5);
    drawSpiralRuneCell(0, 0, 28);
    tc.restore();
  }

  // Bold center geometric spiral-rune emblem (unmistakably readable in Front view)
  tc.strokeStyle = redDeep;
  tc.lineWidth = 10;
  tc.beginPath();
  tc.moveTo(S * 0.5, S * 0.28);
  tc.lineTo(S * 0.68, S * 0.50);
  tc.lineTo(S * 0.5, S * 0.72);
  tc.lineTo(S * 0.32, S * 0.50);
  tc.closePath();
  tc.stroke();

  tc.strokeStyle = redInk;
  tc.lineWidth = 9;
  drawSpiralRuneCell(S * 0.5, S * 0.5, 76);
  tc.restore();

  // Cloak Leaf Emblem: Rich olive #4c5c34 with deeper drapery fold shading, bold gold-trim hem & golden 3-leaf emblem
  const cloakCanvas = paintClothCanvas("#4c5c34", 7603);
  const cc = cloakCanvas.getContext("2d");
  cc.save();
  // Deeper vertical painterly fold shading
  const foldGrad = cc.createLinearGradient(0, 0, S, 0);
  foldGrad.addColorStop(0.0, "rgba(18,24,10,0.38)");
  foldGrad.addColorStop(0.18, "rgba(255,250,210,0.09)");
  foldGrad.addColorStop(0.36, "rgba(18,24,10,0.24)");
  foldGrad.addColorStop(0.50, "rgba(255,250,210,0.10)");
  foldGrad.addColorStop(0.64, "rgba(18,24,10,0.24)");
  foldGrad.addColorStop(0.82, "rgba(255,250,210,0.09)");
  foldGrad.addColorStop(1.0, "rgba(18,24,10,0.38)");
  cc.fillStyle = foldGrad;
  cc.fillRect(0, 0, S, S);

  // Bold warm gold-trim hem along bottom & side edges
  const hemY = S - 46;
  const goldMain = "#c9963b";
  const goldHi = "#f0cb72";
  const goldDark = "#755015";
  cc.fillStyle = goldMain;
  cc.fillRect(0, hemY, S, 30);
  cc.fillStyle = goldHi;
  cc.fillRect(0, hemY + 4, S, 6);
  cc.fillStyle = goldDark;
  cc.fillRect(0, hemY - 4, S, 4);
  cc.fillRect(0, hemY + 30, S, 4);

  cc.fillStyle = goldMain;
  cc.fillRect(8, 0, 16, S);
  cc.fillRect(S - 24, 0, 16, S);
  cc.fillStyle = goldHi;
  cc.fillRect(11, 0, 4, S);
  cc.fillRect(S - 15, 0, 4, S);

  // High-contrast stylized golden 3-leaf Ranger emblem on the lower back
  const ex = S * 0.5;
  const ey = S * 0.71;
  function drawGoldenLeaf(x, y, angle, len, width) {
    cc.save();
    cc.translate(x, y);
    cc.rotate(angle);
    cc.fillStyle = "rgba(16,22,8,0.52)";
    cc.beginPath();
    cc.moveTo(0, 5);
    cc.bezierCurveTo(-width, -len * 0.35, -width * 0.72, -len * 0.85, 0, -len + 5);
    cc.bezierCurveTo(width * 0.72, -len * 0.85, width, -len * 0.35, 0, 5);
    cc.fill();

    const lg = cc.createLinearGradient(-width, -len, width, 0);
    lg.addColorStop(0, goldHi);
    lg.addColorStop(0.55, goldMain);
    lg.addColorStop(1, goldDark);
    cc.fillStyle = lg;
    cc.strokeStyle = goldDark;
    cc.lineWidth = 3.5;
    cc.beginPath();
    cc.moveTo(0, 0);
    cc.bezierCurveTo(-width, -len * 0.35, -width * 0.72, -len * 0.85, 0, -len);
    cc.bezierCurveTo(width * 0.72, -len * 0.85, width, -len * 0.35, 0, 0);
    cc.fill();
    cc.stroke();

    cc.strokeStyle = "#fadfa0";
    cc.lineWidth = 2.8;
    cc.beginPath();
    cc.moveTo(0, -4);
    cc.lineTo(0, -len * 0.84);
    cc.stroke();
    cc.restore();
  }

  cc.strokeStyle = goldMain;
  cc.lineWidth = 7;
  cc.lineCap = "round";
  cc.beginPath();
  cc.moveTo(ex, ey + 30);
  cc.lineTo(ex, ey - 8);
  cc.stroke();

  drawGoldenLeaf(ex, ey - 6, 0, 118, 38);
  drawGoldenLeaf(ex - 7, ey + 2, -0.68, 94, 31);
  drawGoldenLeaf(ex + 7, ey + 2, 0.68, 94, 31);

  cc.fillStyle = goldHi;
  cc.beginPath();
  cc.arc(ex, ey + 2, 9, 0, Math.PI * 2);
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
// 8. 512x512 Glossy Chibi Eyes (High-Contrast for 2x Larger Eyes, ONE Highlight)
// ---------------------------------------------------------------------------

function buildChibiEyeCanvas({ upperIris, midIris, lowerGlow, rimBounce, outline }) {
  const S = TEX_SIZE;
  const canvas = makeCanvas(S);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, S, S);

  const cx = S * 0.5;
  const cy = S * 0.5;
  const rx = S * 0.37;
  const ry = S * 0.43;

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.closePath();
  ctx.save();
  ctx.clip();

  const irisGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
  irisGrad.addColorStop(0.0, upperIris);
  irisGrad.addColorStop(0.44, midIris);
  irisGrad.addColorStop(0.78, lowerGlow);
  irisGrad.addColorStop(1.0, rimBounce);
  ctx.fillStyle = irisGrad;
  ctx.fillRect(0, 0, S, S);

  const glowGrad = ctx.createRadialGradient(cx, cy + ry * 0.44, rx * 0.08, cx, cy + ry * 0.44, rx * 0.88);
  glowGrad.addColorStop(0.0, rimBounce);
  glowGrad.addColorStop(0.55, rgbaStr(hexToRgb(lowerGlow), 0.65));
  glowGrad.addColorStop(1.0, rgbaStr(hexToRgb(lowerGlow), 0));
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, S, S);

  const pupilGrad = ctx.createRadialGradient(cx, cy - ry * 0.05, rx * 0.20, cx, cy - ry * 0.05, rx * 0.55);
  pupilGrad.addColorStop(0.0, "rgba(6,3,1,0.98)");
  pupilGrad.addColorStop(0.75, "rgba(10,5,3,0.90)");
  pupilGrad.addColorStop(1.0, "rgba(10,5,3,0)");
  ctx.fillStyle = pupilGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy - ry * 0.05, rx * 0.52, ry * 0.50, 0, 0, Math.PI * 2);
  ctx.fill();

  const lidGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy - ry * 0.14);
  lidGrad.addColorStop(0.0, "rgba(8,3,1,0.75)");
  lidGrad.addColorStop(1.0, "rgba(8,3,1,0)");
  ctx.fillStyle = lidGrad;
  ctx.fillRect(0, 0, S, S);

  // Luminous bottom crescent rim-bounce
  ctx.strokeStyle = rgbaStr(hexToRgb(rimBounce), 0.72);
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.ellipse(cx, cy + ry * 0.04, rx * 0.78, ry * 0.80, 0, Math.PI * 0.18, Math.PI * 0.82);
  ctx.stroke();

  // ONE ultra-crisp round white upper-left specular highlight
  const hx = cx - rx * 0.30;
  const hy = cy - ry * 0.30;
  const hr = rx * 0.26;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  ctx.strokeStyle = outline;
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx - 4, ry - 4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  return canvas;
}

export function createEyeTextures(arg1, arg2) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);

  const espressoCanvas = buildChibiEyeCanvas({
    upperIris: "#1a0a03",
    midIris: "#3b1a09",
    lowerGlow: "#9e511c",
    rimBounce: "#d47c2c",
    outline: "#120702",
  });

  const violetCanvas = buildChibiEyeCanvas({
    upperIris: "#210f42",
    midIris: "#4d2b8a",
    lowerGlow: "#885ce0",
    rimBounce: "#b489ff",
    outline: "#14082b",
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

// Shared per-page cache: the procedural 512px painterly set is expensive to bake (seconds of
// main-thread time), and both the ribbon rig stage and the 3D arena build a material library on
// startup. Memoize by (THREE instance, anisotropy) so the canvases are painted only once.
const painterlyTextureCache = new Map(); // THREE -> Map(maxAnisotropy -> { bundle, refs })

function buildPainterlyTextureBundle(THREE, maxAnisotropy) {
  const redCap = createRedCapTextures(THREE, maxAnisotropy);
  const purpleCap = createPurpleCapTextures(THREE, maxAnisotropy);
  const gillsSet = createGillsTextures(THREE, maxAnisotropy);
  const steelSet = createSteelTextures(THREE, maxAnisotropy);
  const goldSet = createGoldTextures(THREE, maxAnisotropy);
  const leatherSet = createLeatherTextures(THREE, maxAnisotropy);
  const clothSet = createClothTextures(THREE, maxAnisotropy);
  const eyeSet = createEyeTextures(THREE, maxAnisotropy);

  return {
    ...redCap,
    ...purpleCap,
    ...gillsSet,
    ...steelSet,
    ...goldSet,
    ...leatherSet,
    ...clothSet,
    ...eyeSet,
  };
}

export function createPainterlyTextures(arg1 = 4, arg2 = 4) {
  const { THREE, maxAnisotropy } = resolveThreeAndAnisotropy(arg1, arg2);

  let byAniso = painterlyTextureCache.get(THREE);
  if (!byAniso) {
    byAniso = new Map();
    painterlyTextureCache.set(THREE, byAniso);
  }
  let entry = byAniso.get(maxAnisotropy);
  if (!entry) {
    entry = { bundle: buildPainterlyTextureBundle(THREE, maxAnisotropy), refs: 0 };
    byAniso.set(maxAnisotropy, entry);
  }
  entry.refs += 1;
  // Hand each caller its own shallow view so a double dispose() by one owner can only
  // release that owner's reference once.
  const bundle = { ...entry.bundle };

  // Reference-counted dispose: a shared cached set is only released on the GPU once every
  // material library that acquired it has disposed it, so one stage tearing down never
  // destroys textures another stage is still rendering with.
  let released = false;
  bundle.dispose = function disposePainterlyTextures() {
    if (released) return;
    released = true;
    if (entry.refs <= 0) return;
    entry.refs -= 1;
    if (entry.refs > 0) return;
    if (byAniso.get(maxAnisotropy) === entry) byAniso.delete(maxAnisotropy);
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
      bumpScale: 0.018,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.24,
      clearcoatRoughness: 0.44,
      sheen: 0.78,
      sheenColor: new Color("#ffb89c"),
      sheenRoughness: 0.52,
    }),
    capPurple: new THREE.MeshPhysicalMaterial({
      map: textures.capPurple,
      roughnessMap: textures.capPurpleRoughness,
      bumpMap: textures.capPurpleBump,
      bumpScale: 0.018,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.68,
      sheenColor: new Color("#b895f5"),
      sheenRoughness: 0.60,
    }),
    gills: new THREE.MeshStandardMaterial({
      map: textures.gills,
      bumpMap: textures.gillsBump,
      bumpScale: 0.028,
      aoMap: textures.gillsAo,
      aoMapIntensity: 0.92,
      roughness: 0.82,
      metalness: 0.0,
      side: DoubleSide,
    }),
    steel: new THREE.MeshStandardMaterial({
      map: textures.steel,
      roughnessMap: textures.steelRoughness,
      bumpMap: textures.steelBump,
      bumpScale: 0.012,
      roughness: 1.0,
      metalness: 0.80,
    }),
    gold: new THREE.MeshStandardMaterial({
      map: textures.gold,
      roughnessMap: textures.goldRoughness,
      bumpMap: textures.goldBump,
      bumpScale: 0.010,
      roughness: 1.0,
      metalness: 0.88,
    }),
    leather: new THREE.MeshStandardMaterial({
      map: textures.leather,
      roughnessMap: textures.leatherRoughness,
      bumpMap: textures.leatherBump,
      bumpScale: 0.018,
      roughness: 1.0,
      metalness: 0.04,
    }),
    leatherDark: new THREE.MeshStandardMaterial({
      color: new Color("#593a22"),
      map: textures.leather,
      roughnessMap: textures.leatherRoughness,
      bumpMap: textures.leatherBump,
      bumpScale: 0.018,
      roughness: 1.0,
      metalness: 0.04,
    }),
    trouserBrown: new THREE.MeshPhysicalMaterial({
      color: new Color("#4a321f"),
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.012,
      roughness: 1.0,
      metalness: 0.02,
      sheen: 0.32,
      sheenColor: new Color("#7c593c"),
      sheenRoughness: 0.78,
    }),
    leatherRedStrap: new THREE.MeshStandardMaterial({
      color: new Color("#9e2b20"),
      roughnessMap: textures.leatherRoughness,
      bumpMap: textures.leatherBump,
      bumpScale: 0.014,
      roughness: 1.0,
      metalness: 0.04,
    }),
    clothCrimson: new THREE.MeshPhysicalMaterial({
      map: textures.clothCrimson,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.012,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.58,
      sheenColor: new Color("#e26b66"),
      sheenRoughness: 0.68,
      side: DoubleSide,
    }),
    clothOlive: new THREE.MeshPhysicalMaterial({
      map: textures.clothOlive,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.012,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.52,
      sheenColor: new Color("#8fa368"),
      sheenRoughness: 0.70,
      side: DoubleSide,
    }),
    clothPurple: new THREE.MeshPhysicalMaterial({
      map: textures.clothPurple,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.012,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.58,
      sheenColor: new Color("#8973c9"),
      sheenRoughness: 0.66,
      side: DoubleSide,
    }),
    clothCream: new THREE.MeshPhysicalMaterial({
      map: textures.clothCream,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.010,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.35,
      sheenColor: new Color("#fff8eb"),
      sheenRoughness: 0.76,
      side: DoubleSide,
    }),
    tabardRune: new THREE.MeshPhysicalMaterial({
      map: textures.tabardRune,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.010,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.35,
      sheenColor: new Color("#fff5e6"),
      sheenRoughness: 0.74,
      side: DoubleSide,
    }),
    cloakLeafEmblem: new THREE.MeshPhysicalMaterial({
      map: textures.cloakLeafEmblem,
      roughnessMap: textures.clothRoughness,
      bumpMap: textures.clothBump,
      bumpScale: 0.013,
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.54,
      sheenColor: new Color("#8fa368"),
      sheenRoughness: 0.70,
      side: DoubleSide,
    }),
    oakWood: new THREE.MeshStandardMaterial({
      color: new Color("#56351d"),
      roughnessMap: textures.leatherRoughness,
      bumpMap: textures.leatherBump,
      bumpScale: 0.024,
      roughness: 0.88,
      metalness: 0.02,
    }),
    darkIron: new THREE.MeshStandardMaterial({
      color: new Color("#2f343b"),
      roughnessMap: textures.steelRoughness,
      bumpMap: textures.steelBump,
      bumpScale: 0.012,
      roughness: 0.82,
      metalness: 0.76,
    }),
    amberCrystal: new THREE.MeshPhysicalMaterial({
      color: new Color("#ffc845"),
      emissive: new Color("#ffb833"),
      emissiveIntensity: 1.85,
      roughness: 0.12,
      metalness: 0.05,
      transmission: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    }),
    amberHalo: new THREE.MeshBasicMaterial({
      color: new Color("#ffda70"),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
    leafGreen: new THREE.MeshStandardMaterial({
      color: new Color("#5dc43d"),
      emissive: new Color("#215211"),
      emissiveIntensity: 0.24,
      roughness: 0.44,
      metalness: 0.02,
      side: DoubleSide,
    }),
    eyeEspresso: new THREE.MeshPhysicalMaterial({
      map: textures.eyeEspresso,
      transparent: true,
      alphaTest: 0.05,
      roughness: 0.10,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      emissive: new Color("#3a1b0a"),
      emissiveMap: textures.eyeEspresso,
      emissiveIntensity: 0.28,
    }),
    eyeViolet: new THREE.MeshPhysicalMaterial({
      map: textures.eyeViolet,
      transparent: true,
      alphaTest: 0.05,
      roughness: 0.10,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      emissive: new Color("#3f2078"),
      emissiveMap: textures.eyeViolet,
      emissiveIntensity: 0.30,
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
