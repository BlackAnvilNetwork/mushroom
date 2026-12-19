/**
 * Mushroom Visual Intelligence — Three.js WebGL Scenes (60 FPS Optimized)
 * 100% vendored local ES module (assets/vendor/three.module.min.js), zero CDN dependency.
 *
 * Scenes:
 *   1. mountMarketRegimeScene — 3D Mushroom Breadth & Regime Sanctuary (Observatory)
 *   2. mountWorldGlobeScene   — 3D Mushroom World Globe with walking & interacting citizens in pinned area
 *   3. mountRadioGlobeScene   — 3D Mushroom Radio Broadcast Globe with Mushroom DJ, EQ turntables & dancing listeners
 *
 * Performance & Craft:
 *   - Pixel ratio capped at 1.5 for locked 60 FPS
 *   - Auto-pauses RAF when offscreen (IntersectionObserver) or document.hidden
 *   - Zero per-frame geometry/material/texture/Vector3 allocations
 *   - Shared cached sprite & micro-bubble textures, Theme-reactive (Twilight Dark & Archival Storybook Light)
 */

import * as THREE from "../vendor/three.module.min.js";
import { SCENE_LOOP_STATE, SCENE_LOOP_TRANSITIONS, transitionState } from "./state-machines.js";

const activeDisposers = new Set();
const activeScenesByRole = new Map(); // role -> { role, container, dispose }
const activeSceneRecords = new Set(); // { role, container, dispose }

export function registerThreeDisposer(fn) {
  if (typeof fn === "function") activeDisposers.add(fn);
}

export function unregisterThreeDisposer(fn) {
  activeDisposers.delete(fn);
}

export function disposeAllThreeScenes() {
  for (const rec of [...activeSceneRecords]) {
    try { rec.dispose(); } catch {}
  }
  activeScenesByRole.clear();
  activeSceneRecords.clear();
  for (const fn of [...activeDisposers]) {
    try { fn(); } catch {}
  }
  activeDisposers.clear();
}

function cleanupBeforeMount(role, container) {
  // 1. Dispose any previous scene occupying the same role/slot
  const existingRole = activeScenesByRole.get(role);
  if (existingRole) {
    try { existingRole.dispose(); } catch {}
  }
  // 2. Dispose any scene on the same host element OR already detached from DOM
  for (const rec of [...activeSceneRecords]) {
    if (rec.container === container || (rec.container && !rec.container.isConnected)) {
      try { rec.dispose(); } catch {}
    }
  }
}

function registerManagedScene(role, container, rawDispose) {
  let done = false;
  const dispose = () => {
    if (done) return;
    done = true;
    activeSceneRecords.delete(rec);
    if (activeScenesByRole.get(role) === rec) activeScenesByRole.delete(role);
    activeDisposers.delete(dispose);
    try { rawDispose(); } catch {}
  };
  const rec = { role, container, dispose };
  activeScenesByRole.set(role, rec);
  activeSceneRecords.add(rec);
  activeDisposers.add(dispose);
  return dispose;
}

function releaseWebGLRenderer(renderer, scene) {
  if (scene) {
    try {
      scene.traverse((obj) => {
        if (obj.geometry && typeof obj.geometry.dispose === "function") {
          obj.geometry.dispose();
        }
        const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
        for (const m of mats) {
          if (m && typeof m.dispose === "function") m.dispose();
        }
      });
    } catch {}
  }
  if (renderer) {
    try { renderer.dispose(); } catch {}
    try { renderer.forceContextLoss(); } catch {}
    try { renderer.domElement?.remove(); } catch {}
  }
}

function isLightTheme() {
  return document.documentElement.dataset.theme === "light";
}

function prefersReducedMotion() {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

function palette() {
  if (isLightTheme()) {
    return {
      isLight: true,
      good: 0x147245,
      danger: 0xb83227,
      accent: 0x94600c,
      info: 0x1d5fa7,
      cyan: 0x0e7490,
      wire: 0x455b4e,
      globeFill: 0xe6decb,
      globeEmissive: 0xd9cfb8,
      land: 0x2b503d,
      graticule: 0x8e836c,
      rim: 0x1b6e49,
      rimOuter: 0x94600c,
      station: 0x94600c,
      stationActive: 0x147245,
      arc: 0x147245,
      arcIdle: 0x94600c,
      platformTop: 0xd8ceb8,
      platformSide: 0x8a7d65,
      cssGood: "#147245",
      cssDanger: "#b83227",
      cssAccent: "#94600c",
      cssCyan: "#0e7490",
      cssText: "#18221a",
      cssMuted: "#516154",
      bubbleBg: "rgba(250, 245, 234, 0.96)",
      bubbleBorder: "#8c6d3f",
      bubbleText: "#1a251c",
    };
  }
  return {
    isLight: false,
    good: 0x5ce09e,
    danger: 0xff7b61,
    accent: 0xf0be62,
    info: 0x6ea8fe,
    cyan: 0x38bdf8,
    wire: 0x5a7868,
    globeFill: 0x0b1613,
    globeEmissive: 0x06100d,
    land: 0x4c8a6c,
    graticule: 0x1f362c,
    rim: 0x5ce09e,
    rimOuter: 0x38bdf8,
    station: 0xf0be62,
    stationActive: 0x5ce09e,
    arc: 0x5ce09e,
    arcIdle: 0xf0be62,
    platformTop: 0x172b24,
    platformSide: 0x0e1c17,
    cssGood: "#5ce09e",
    cssDanger: "#ff7b61",
    cssAccent: "#f0be62",
    cssCyan: "#38bdf8",
    cssText: "#e7f0e4",
    cssMuted: "#9cada0",
    bubbleBg: "rgba(13, 24, 20, 0.92)",
    bubbleBorder: "#5ce09e",
    bubbleText: "#eef7f0",
  };
}

function createWebGLRenderer(width, height) {
  try {
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    // Strict 60 FPS cap: never exceed 1.5 DPR
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    renderer.setClearColor(0x000000, 0);
    return renderer;
  } catch {
    return null;
  }
}

/* ---------- Visibility-aware 60 FPS RAF loop ---------- */
function createVisibilityLoop(container, onFrame, onDetached) {
  let rafId = 0;
  let lifecycleState = document.hidden ? SCENE_LOOP_STATE.BACKGROUND : SCENE_LOOP_STATE.RUNNING;
  let stageIntersecting = true;
  let hasBeenConnected = Boolean(container?.isConnected);
  let prevMs = performance.now();

  const isRunning = () => lifecycleState === SCENE_LOOP_STATE.RUNNING;
  const isDisposed = () => lifecycleState === SCENE_LOOP_STATE.DISPOSED;

  const transitionLifecycle = (event) => {
    const transition = transitionState(lifecycleState, event, SCENE_LOOP_TRANSITIONS);
    if (!transition.accepted) return false;
    lifecycleState = transition.state;

    if (!isRunning()) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    } else {
      kick();
    }
    return true;
  };

  const tick = (now) => {
    rafId = 0;
    if (isDisposed()) return;
    if (container) {
      if (container.isConnected) {
        hasBeenConnected = true;
      } else if (hasBeenConnected) {
        if (typeof onDetached === "function") onDetached();
        else transitionLifecycle("DISPOSE");
        return;
      }
    }
    if (!isRunning()) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - prevMs) / 1000));
    prevMs = now;
    onFrame(dt, now * 0.001);
    if (isRunning()) rafId = requestAnimationFrame(tick);
  };

  const kick = () => {
    if (!rafId && isRunning()) {
      prevMs = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };

  const onVis = () => {
    if (document.hidden) transitionLifecycle("HIDE");
    else transitionLifecycle(stageIntersecting ? "SHOW" : "OFFSCREEN");
  };
  document.addEventListener("visibilitychange", onVis);

  let io = null;
  if (typeof IntersectionObserver !== "undefined" && container) {
    io = new IntersectionObserver(
      (entries) => {
        stageIntersecting = entries.some((e) => e.isIntersecting);
        if (document.hidden) transitionLifecycle("HIDE");
        else transitionLifecycle(stageIntersecting ? "SHOW" : "OFFSCREEN");
      },
      { threshold: 0.01 }
    );
    io.observe(container);
  }

  kick();

  return {
    setOnDetached(fn) { onDetached = fn; },
    kick,
    renderOnce() {
      if (!isDisposed()) onFrame(0.016, performance.now() * 0.001);
    },
    dispose() {
      if (isDisposed()) return;
      transitionLifecycle("DISPOSE");
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
    },
  };
}

/* ---------- Shared Cached Sprite & Procedural Textures ---------- */
const SPRITE_URLS = {
  traveler:   "./assets/img/citizens/citizen-traveler.webp",
  scout:      "./assets/img/citizens/citizen-scout.webp",
  merchant:   "./assets/img/citizens/citizen-merchant.webp",
  dj:         "./assets/img/citizens/radio-dj.webp",
  listener:   "./assets/img/citizens/radio-listener.webp",
  dancer:     "./assets/img/citizens/radio-dancer.webp",
  wGeo:       "./assets/img/warriors/warrior-geopolitics.webp",
  wMarkets:   "./assets/img/warriors/warrior-markets.webp",
  wCyber:     "./assets/img/warriors/warrior-cyber.webp",
  wHazards:   "./assets/img/warriors/warrior-hazards.webp",
  wPred:      "./assets/img/warriors/warrior-prediction.webp",
};

const textureLoader = new THREE.TextureLoader();
const spriteTextureCache = new Map();

function getSpriteTexture(key, flipped = false) {
  const cacheKey = flipped ? key + ":flip" : key;
  if (spriteTextureCache.has(cacheKey)) return spriteTextureCache.get(cacheKey);
  const url = SPRITE_URLS[key] || SPRITE_URLS.traveler;
  const tex = textureLoader.load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (flipped) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.x = -1;
    tex.offset.x = 1;
  }
  spriteTextureCache.set(cacheKey, tex);
  return tex;
}

let cachedShadowTex = null;
function getContactShadowTexture() {
  if (cachedShadowTex) return cachedShadowTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, "rgba(0, 0, 0, 0.56)");
  g.addColorStop(0.55, "rgba(0, 0, 0, 0.24)");
  g.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  cachedShadowTex = new THREE.CanvasTexture(c);
  cachedShadowTex.minFilter = THREE.LinearFilter;
  return cachedShadowTex;
}

const bubbleTextureCache = new Map();
function getBubbleTexture(text, accentCss, light) {
  const key = `${text}|${accentCss}|${light ? 1 : 0}`;
  if (bubbleTextureCache.has(key)) return bubbleTextureCache.get(key);
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 88;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 256, 88);

  // Pill body with little pointer tail
  const x = 14, y = 12, w = 228, h = 54, r = 24;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(140, y + h);
  ctx.lineTo(128, y + h + 14);
  ctx.lineTo(116, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();

  ctx.fillStyle = light ? "rgba(252, 247, 236, 0.96)" : "rgba(12, 24, 20, 0.93)";
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = accentCss || (light ? "#94600c" : "#5ce09e");
  ctx.stroke();

  ctx.font = "700 24px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = light ? "#18221a" : "#eef8f1";
  ctx.fillText(String(text).slice(0, 18), 128, y + h / 2 + 1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  bubbleTextureCache.set(key, tex);
  return tex;
}

const noteTextureCache = new Map();
function getMusicNoteTexture(glyph, colorCss) {
  const key = `${glyph}|${colorCss}`;
  if (noteTextureCache.has(key)) return noteTextureCache.get(key);
  const c = document.createElement("canvas");
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 96, 96);
  ctx.shadowColor = colorCss;
  ctx.shadowBlur = 14;
  ctx.font = "700 54px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = colorCss;
  ctx.fillText(glyph, 48, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  noteTextureCache.set(key, tex);
  return tex;
}

/* ---------- Spherical Math Helpers ---------- */
function latLonToVec3(latDeg, lonDeg, radius, target = new THREE.Vector3()) {
  const phi = (90 - Number(latDeg || 0)) * (Math.PI / 180);
  const theta = (Number(lonDeg || 0) + 180) * (Math.PI / 180);
  const sinPhi = Math.sin(phi);
  target.set(
    -radius * sinPhi * Math.cos(theta),
    radius * Math.cos(phi),
    radius * sinPhi * Math.sin(theta)
  );
  return target;
}

function buildTangentBasis(normal, outEast, outNorth) {
  const worldUp = Math.abs(normal.y) > 0.94 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  outEast.crossVectors(worldUp, normal).normalize();
  outNorth.crossVectors(normal, outEast).normalize();
}

function buildGlobeLandLines(countries, R, colorHex, opacity) {
  const positions = [];
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  for (const rings of countries || []) {
    for (const ring of rings || []) {
      if (!ring || ring.length < 2) continue;
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i];
        const b = ring[i + 1];
        if (!a || !b) continue;
        if (Math.abs(a[0] - b[0]) > 180) continue;
        latLonToVec3(a[1], a[0], R * 1.005, pA);
        latLonToVec3(b[1], b[0], R * 1.005, pB);
        positions.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity });
  return { geo, mat, lines: new THREE.LineSegments(geo, mat) };
}

function buildGlobeGraticule(R, colorHex, opacity) {
  const positions = [];
  const p = new THREE.Vector3();
  for (let lat = -60; lat <= 60; lat += 30) {
    for (let lon = -180; lon < 180; lon += 6) {
      latLonToVec3(lat, lon, R * 1.002, p);
      positions.push(p.x, p.y, p.z);
      latLonToVec3(lat, lon + 6, R * 1.002, p);
      positions.push(p.x, p.y, p.z);
    }
  }
  for (let lon = -180; lon < 180; lon += 30) {
    for (let lat = -78; lat < 78; lat += 6) {
      latLonToVec3(lat, lon, R * 1.002, p);
      positions.push(p.x, p.y, p.z);
      latLonToVec3(lat + 6, lon, R * 1.002, p);
      positions.push(p.x, p.y, p.z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity });
  return { geo, mat, lines: new THREE.LineSegments(geo, mat) };
}

function createAtmosphereMesh(R, pal) {
  const geo = new THREE.SphereGeometry(R * 1.09, 44, 32);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(pal.rim) },
      uSecondary: { value: new THREE.Color(pal.rimOuter) },
      uIntensity: { value: pal.isLight ? 0.34 : 0.68 },
    },
    vertexShader: [
      "varying vec3 vNormal;",
      "varying vec3 vViewPos;",
      "void main() {",
      "  vNormal = normalize(normalMatrix * normal);",
      "  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);",
      "  vViewPos = -mvPos.xyz;",
      "  gl_Position = projectionMatrix * mvPos;",
      "}",
    ].join("\n"),
    fragmentShader: [
      "uniform vec3 uColor;",
      "uniform vec3 uSecondary;",
      "uniform float uIntensity;",
      "varying vec3 vNormal;",
      "varying vec3 vViewPos;",
      "void main() {",
      "  float fresnel = pow(1.0 - max(0.0, dot(normalize(vNormal), normalize(vViewPos))), 2.6);",
      "  vec3 col = mix(uColor, uSecondary, smoothstep(0.25, 0.9, fresnel));",
      "  gl_FragColor = vec4(col, fresnel * uIntensity);",
      "}",
    ].join("\n"),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
  return { geo, mat, mesh: new THREE.Mesh(geo, mat) };
}

function createSporeStarfield(count, innerR, outerR, colorHex, opacity) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = innerR + Math.random() * (outerR - innerR);
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.cos(phi);
    pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: colorHex, size: 0.045, transparent: true, opacity });
  return { geo, mat, points: new THREE.Points(geo, mat) };
}

/* ============================================================================
   1. OBSERVATORY — 3D MUSHROOM MARKET REGIME & BREADTH SANCTUARY
   ============================================================================ */
export function mountMarketRegimeScene(container, data = {}) {
  if (!container) return { dispose() {} };
  cleanupBeforeMount("market-regime", container);

  const score = Math.max(0, Math.min(100, Number(data.score ?? 50)));
  const label = String(data.label || "Neutral");
  const coins = Array.isArray(data.coins) ? data.coins : [];
  const dom = Number(data.dominance || 0);
  const upCount = coins.filter((c) => Number(c.change) >= 0).length;
  const downCount = coins.filter((c) => Number(c.change) < 0).length;

  container.classList.add("vi-regime-stage");
  container.replaceChildren();

  const w = container.clientWidth || 260;
  const h = container.clientHeight || 196;
  const renderer = createWebGLRenderer(w, h);

  const toneClass = score <= 38 ? "is-danger" : score >= 62 ? "is-good" : "is-accent";
  const hud = document.createElement("div");
  hud.className = "vi-regime-hud";
  hud.innerHTML =
    `<div class="vi-regime-hud-score"><span class="vi-regime-num ${toneClass}">${Math.round(score)}</span><span class="vi-regime-den">/100</span></div>` +
    `<div class="vi-regime-hud-meta"><span class="vi-regime-lbl ${toneClass}">${label}</span>` +
    (coins.length ? `<span class="vi-regime-breadth"><b class="is-good">${upCount}▲</b> <b class="is-danger">${downCount}▼</b></span>` : "") +
    (dom > 0 ? `<span class="vi-regime-dom">BTC ${dom.toFixed(0)}%</span>` : "") +
    `</div>`;
  container.append(hud);

  if (!renderer) {
    const canvas = document.createElement("canvas");
    canvas.width = w * 1.5;
    canvas.height = h * 1.5;
    canvas.className = "vi-regime-canvas";
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const p = palette();
      ctx.scale(1.5, 1.5);
      ctx.strokeStyle = score <= 38 ? p.cssDanger : score >= 62 ? p.cssGood : p.cssAccent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2 - 12, Math.min(w, h) * 0.28, 0, Math.PI * 2);
      ctx.stroke();
    }
    container.prepend(canvas);
    return { dispose() {} };
  }

  renderer.domElement.className = "vi-regime-canvas";
  renderer.domElement.setAttribute("aria-label", `3D Mushroom Market Regime Sanctuary: ${Math.round(score)} out of 100 (${label})`);
  container.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, Math.max(1, w) / Math.max(1, h), 0.1, 40);
  camera.position.set(0, 2.45, 5.95);
  camera.lookAt(0, 0.28, 0);

  const root = new THREE.Group();
  root.position.y = 0.06;
  scene.add(root);

  let pal = palette();
  const activeTierIdx = score >= 62 ? 2 : score <= 38 ? 0 : 1; // 0=Risk-Off, 1=Neutral, 2=Bullish

  // Warm storybook lighting
  scene.add(new THREE.AmbientLight(0xffffff, pal.isLight ? 1.15 : 0.92));
  const keyLight = new THREE.DirectionalLight(0xfff4d6, 1.15);
  keyLight.position.set(3.5, 5.5, 4.5);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(pal.good, 0.55);
  rimLight.position.set(-4, 2, -3);
  scene.add(rimLight);

  // Three layered Mycelium Regime Platforms (stepped crescent tiers)
  const tierDefs = [
    { key: "riskoff", y: -0.45, x: -1.18, z: 0.35, r: 0.88, colorKey: "danger" },
    { key: "neutral", y: 0.02,  x: 0.0,   z: -0.05, r: 1.06, colorKey: "accent" },
    { key: "bullish", y: 0.48,  x: 1.18,  z: 0.25, r: 0.88, colorKey: "good" },
  ];

  const tierMeshes = [];
  const tierRings = [];
  for (let i = 0; i < tierDefs.length; i++) {
    const td = tierDefs[i];
    const isActive = i === activeTierIdx;
    const toneColor = pal[td.colorKey];

    const cylGeo = new THREE.CylinderGeometry(td.r, td.r * 0.84, 0.22, 28);
    const cylMat = new THREE.MeshStandardMaterial({
      color: pal.platformTop,
      emissive: toneColor,
      emissiveIntensity: isActive ? (pal.isLight ? 0.22 : 0.38) : (pal.isLight ? 0.05 : 0.1),
      roughness: 0.68,
      metalness: 0.12,
    });
    const plat = new THREE.Mesh(cylGeo, cylMat);
    plat.position.set(td.x, td.y - 0.11, td.z);
    root.add(plat);
    tierMeshes.push({ mesh: plat, mat: cylMat, td, isActive });

    // Glowing moss/mycelium rim ring
    const ringGeo = new THREE.TorusGeometry(td.r * 1.02, isActive ? 0.038 : 0.02, 12, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: toneColor,
      transparent: true,
      opacity: isActive ? 0.92 : 0.34,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(td.x, td.y + 0.01, td.z);
    root.add(ring);
    tierRings.push({ ring, mat: ringMat, td, isActive });
  }

  // Glowing mycelium bridge arcs connecting tiers
  const bridgeMats = [];
  const addBridge = (a, b, colorHex) => {
    const p0 = new THREE.Vector3(a.x, a.y + 0.02, a.z);
    const p2 = new THREE.Vector3(b.x, b.y + 0.02, b.z);
    const mid = p0.clone().add(p2).multiplyScalar(0.5);
    mid.y += 0.26;
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(20));
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.55 });
    root.add(new THREE.Line(geo, mat));
    bridgeMats.push(mat);
  };
  addBridge(tierDefs[0], tierDefs[1], pal.accent);
  addBridge(tierDefs[1], tierDefs[2], pal.good);

  // Floating Breadth Crystal Spire above the active tier
  const activeTd = tierDefs[activeTierIdx];
  const activeTone = pal[activeTd.colorKey];
  const spireGeo = new THREE.OctahedronGeometry(0.24, 0);
  const spireMat = new THREE.MeshStandardMaterial({
    color: activeTone,
    emissive: activeTone,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.2,
  });
  const spire = new THREE.Mesh(spireGeo, spireMat);
  spire.position.set(activeTd.x, activeTd.y + 1.18, activeTd.z - 0.15);
  root.add(spire);

  // Live Breadth Pillars around the active tier (representing top coins up vs down)
  const sampleCoins = coins.slice(0, 10);
  const pillarCount = Math.max(6, sampleCoins.length);
  const pillars = [];
  for (let i = 0; i < pillarCount; i++) {
    const c = sampleCoins[i];
    const chg = c ? Number(c.change || 0) : (i % 2 === 0 ? 1.8 : -1.2);
    const isUp = chg >= 0;
    const mag = Math.min(0.52, Math.max(0.12, Math.abs(chg) * 0.045 + 0.14));
    const angle = (i / pillarCount) * Math.PI * 2 + 0.35;
    const dist = activeTd.r * 0.78;
    const pGeo = new THREE.CylinderGeometry(0.036, 0.048, mag, 8);
    const pMat = new THREE.MeshStandardMaterial({
      color: isUp ? pal.good : pal.danger,
      emissive: isUp ? pal.good : pal.danger,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const pMesh = new THREE.Mesh(pGeo, pMat);
    pMesh.position.set(
      activeTd.x + Math.cos(angle) * dist,
      activeTd.y + mag / 2,
      activeTd.z + Math.sin(angle) * dist
    );
    root.add(pMesh);
    pillars.push({ mesh: pMesh, mat: pMat, isUp, baseH: mag, phase: i * 0.7 });
  }

  // Patrolling Mushroom Citizens (Merchants & Scouts) on the active regime tier!
  const shadowGeo = new THREE.PlaneGeometry(0.42, 0.42);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });

  const citizenSpecs = [
    { key: "merchant", tier: activeTierIdx, radius: 0.42, speed: 0.55, phase: 0.4, scale: 0.74 },
    { key: "scout",    tier: activeTierIdx, radius: 0.56, speed: -0.44, phase: 2.6, scale: 0.68 },
    { key: "traveler", tier: (activeTierIdx + 1) % 3, radius: 0.34, speed: 0.48, phase: 4.5, scale: 0.62 },
  ];

  const citizens = citizenSpecs.map((spec) => {
    const td = tierDefs[spec.tier];
    const texR = getSpriteTexture(spec.key, false);
    const texL = getSpriteTexture(spec.key, true);
    const spMat = new THREE.SpriteMaterial({ map: texR, transparent: true, alphaTest: 0.08 });
    const sp = new THREE.Sprite(spMat);
    sp.center.set(0.5, 0.04);
    sp.scale.set(spec.scale, spec.scale, 1);
    root.add(sp);

    const sh = new THREE.Mesh(shadowGeo, shadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = td.y + 0.015;
    root.add(sh);

    return { ...spec, td, sp, spMat, texR, texL, sh, angle: spec.phase };
  });

  // Rising glowing spore motes
  const sporeCount = 26;
  const sporePos = new Float32Array(sporeCount * 3);
  for (let i = 0; i < sporeCount; i++) {
    sporePos[i * 3] = (Math.random() - 0.5) * 3.8;
    sporePos[i * 3 + 1] = -0.3 + Math.random() * 2.1;
    sporePos[i * 3 + 2] = (Math.random() - 0.5) * 2.2;
  }
  const sporeGeo = new THREE.BufferGeometry();
  sporeGeo.setAttribute("position", new THREE.BufferAttribute(sporePos, 3));
  const sporeMat = new THREE.PointsMaterial({ color: activeTone, size: 0.055, transparent: true, opacity: 0.68 });
  const spores = new THREE.Points(sporeGeo, sporeMat);
  root.add(spores);

  // Subtle interactive tilt on hover
  let hoverX = 0;
  let hoverY = 0;
  const onMove = (e) => {
    const r = container.getBoundingClientRect();
    if (!r.width || !r.height) return;
    hoverX = ((e.clientX - r.left) / r.width - 0.5) * 0.28;
    hoverY = ((e.clientY - r.top) / r.height - 0.5) * 0.12;
  };
  const onLeave = () => { hoverX = 0; hoverY = 0; };
  container.addEventListener("pointermove", onMove);
  container.addEventListener("pointerleave", onLeave);

  const reduced = prefersReducedMotion();
  const loop = createVisibilityLoop(container, (dt, t) => {
    const step = reduced ? 0 : dt;
    root.rotation.y += ((hoverX + Math.sin(t * 0.25) * 0.12) - root.rotation.y) * Math.min(1, dt * 3.5);
    root.rotation.x += ((hoverY * 0.5) - root.rotation.x) * Math.min(1, dt * 3.5);

    spire.rotation.y += step * 1.1;
    spire.position.y = activeTd.y + 1.14 + Math.sin(t * 2.1) * 0.07;

    for (const r of tierRings) {
      if (r.isActive) {
        const s = 1 + Math.sin(t * 2.6) * 0.03;
        r.ring.scale.set(s, s, 1);
      }
    }

    for (const p of pillars) {
      const s = 1 + Math.sin(t * 2.2 + p.phase) * 0.1;
      p.mesh.scale.y = s;
      p.mesh.position.y = activeTd.y + (p.baseH * s) / 2;
    }

    // Patrolling Mushroom Citizens
    for (const c of citizens) {
      c.angle += step * c.speed;
      const cx = c.td.x + Math.cos(c.angle) * c.radius;
      const cz = c.td.z + Math.sin(c.angle) * c.radius * 0.72;
      const vx = -Math.sin(c.angle) * c.speed;
      const hop = Math.abs(Math.sin(t * 5.2 + c.phase)) * 0.07;
      c.sp.position.set(cx, c.td.y + 0.02 + hop, cz);
      c.spMat.map = vx < 0 ? c.texL : c.texR;
      c.spMat.rotation = Math.sin(t * 5.2 + c.phase) * 0.07;
      c.sh.position.set(cx, c.td.y + 0.015, cz);
      const shScale = 1 - hop * 2.2;
      c.sh.scale.set(shScale, shScale, 1);
    }

    if (!reduced) {
      const arr = sporeGeo.attributes.position.array;
      for (let i = 0; i < sporeCount; i++) {
        arr[i * 3 + 1] += step * 0.18;
        if (arr[i * 3 + 1] > 1.9) arr[i * 3 + 1] = -0.35;
      }
      sporeGeo.attributes.position.needsUpdate = true;
    }

    renderer.render(scene, camera);
  });

  // Theme watcher
  const themeObs = new MutationObserver(() => {
    pal = palette();
    const newActiveTone = pal[activeTd.colorKey];
    for (const tm of tierMeshes) {
      tm.mat.color.setHex(pal.platformTop);
      tm.mat.emissive.setHex(pal[tm.td.colorKey]);
      tm.mat.emissiveIntensity = tm.isActive ? (pal.isLight ? 0.22 : 0.38) : (pal.isLight ? 0.05 : 0.1);
    }
    for (const tr of tierRings) tr.mat.color.setHex(pal[tr.td.colorKey]);
    spireMat.color.setHex(newActiveTone);
    spireMat.emissive.setHex(newActiveTone);
    sporeMat.color.setHex(newActiveTone);
    for (const p of pillars) {
      const hex = p.isUp ? pal.good : pal.danger;
      p.mat.color.setHex(hex);
      p.mat.emissive.setHex(hex);
    }
    loop.renderOnce();
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const ro = typeof ResizeObserver !== "undefined"
    ? new ResizeObserver(() => {
        const nw = container.clientWidth || 260;
        const nh = container.clientHeight || 196;
        camera.aspect = Math.max(1, nw) / Math.max(1, nh);
        camera.updateProjectionMatrix();
        renderer.setSize(Math.max(1, nw), Math.max(1, nh), false);
        loop.renderOnce();
      })
    : null;
  ro?.observe(container);

  const dispose = registerManagedScene("market-regime", container, () => {
    loop.dispose();
    themeObs.disconnect();
    ro?.disconnect();
    container.removeEventListener("pointermove", onMove);
    container.removeEventListener("pointerleave", onLeave);
    releaseWebGLRenderer(renderer, scene);
  });
  loop.setOnDetached(dispose);
  return { dispose };
}

/* ============================================================================
   2. OBSERVATORY — 3D MUSHROOM WORLD GLOBE (Walking & Interacting Citizens)
   ============================================================================ */
export function mountWorldGlobeScene(container, options = {}) {
  if (!container) return { update() {}, focusPin() {}, setZoom() {}, resetView() {}, dispose() {} };
  cleanupBeforeMount("world-globe", container);

  let pins = Array.isArray(options.pins) ? options.pins : [];
  let countries = Array.isArray(options.countries) ? options.countries : [];
  let pinnedPin = options.pinnedPin || null;
  const onSelectPin = options.onSelectPin;
  const onHoverPin = options.onHoverPin;

  container.replaceChildren();
  container.classList.add("vi-world-globe-host");

  const w = container.clientWidth || 720;
  const h = container.clientHeight || 420;
  const renderer = createWebGLRenderer(w, h);
  if (!renderer) {
    return { update() {}, focusPin() {}, setZoom() {}, resetView() {}, dispose() {} };
  }

  renderer.domElement.className = "vi-globe-canvas";
  renderer.domElement.setAttribute("aria-label", "Interactive 3D Mushroom World Globe");
  container.append(renderer.domElement);

  // Clean floating Pinned Area HUD (updated only when text changes — zero per-frame DOM churn)
  const hud = document.createElement("div");
  hud.className = "vi-world-hud";
  const hudTitle = document.createElement("strong");
  hudTitle.className = "vi-world-hud-title";
  const hudMeta = document.createElement("span");
  hudMeta.className = "vi-world-hud-meta";
  const hudTicker = document.createElement("span");
  hudTicker.className = "vi-world-hud-ticker";
  hud.append(hudTitle, hudMeta, hudTicker);
  container.append(hud);

  let lastHudTitle = "";
  let lastHudMeta = "";
  let lastHudTicker = "";
  const setHud = (title, meta, ticker) => {
    if (title !== lastHudTitle) { hudTitle.textContent = title; lastHudTitle = title; }
    if (meta !== lastHudMeta) { hudMeta.textContent = meta; lastHudMeta = meta; }
    if (ticker !== lastHudTicker) { hudTicker.textContent = ticker; lastHudTicker = ticker; }
  };

  const R = 2.0;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, Math.max(1, w) / Math.max(1, h), 0.1, 60);
  let targetCamZ = 5.35;
  camera.position.set(0, 0.22, targetCamZ);
  camera.lookAt(0, 0, 0);

  const globeRoot = new THREE.Group();
  scene.add(globeRoot);

  let pal = palette();

  scene.add(new THREE.AmbientLight(0xffffff, pal.isLight ? 1.18 : 0.96));
  const sun = new THREE.DirectionalLight(0xfff7e2, 1.05);
  sun.position.set(5, 3.5, 5.5);
  scene.add(sun);
  const rimLight = new THREE.DirectionalLight(pal.rim, 0.42);
  rimLight.position.set(-4.5, -2, -3.5);
  scene.add(rimLight);

  // Base Globe Sphere
  const sphereGeo = new THREE.SphereGeometry(R, 56, 40);
  const sphereMat = new THREE.MeshStandardMaterial({
    color: pal.globeFill,
    emissive: pal.globeEmissive,
    emissiveIntensity: pal.isLight ? 0.22 : 0.48,
    roughness: 0.86,
    metalness: 0.06,
  });
  const globeSphere = new THREE.Mesh(sphereGeo, sphereMat);
  globeRoot.add(globeSphere);

  // Layered Atmosphere Glow
  const atmo = createAtmosphereMesh(R, pal);
  globeRoot.add(atmo.mesh);

  // Ambient spore starfield (outside globeRoot so it drifts subtly)
  const stars = createSporeStarfield(140, 3.2, 8.5, pal.accent, pal.isLight ? 0.22 : 0.55);
  scene.add(stars.points);

  // Graticule
  const graticule = buildGlobeGraticule(R, pal.graticule, pal.isLight ? 0.24 : 0.34);
  globeRoot.add(graticule.lines);

  // Landmasses
  let landObj = null;
  const rebuildLand = () => {
    if (landObj) {
      globeRoot.remove(landObj.lines);
      landObj.geo.dispose();
      landObj.mat.dispose();
      landObj = null;
    }
    if (!countries.length) return;
    landObj = buildGlobeLandLines(countries, R, pal.land, pal.isLight ? 0.86 : 0.78);
    globeRoot.add(landObj.lines);
  };
  rebuildLand();

  // Hotspot Beacons (InstancedMesh) + Mycelium Arcs
  const beaconGroup = new THREE.Group();
  globeRoot.add(beaconGroup);
  const arcsGroup = new THREE.Group();
  globeRoot.add(arcsGroup);

  let beaconMesh = null;
  let renderedPins = [];
  const tmpDummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  const tmpVecA = new THREE.Vector3();
  const tmpVecB = new THREE.Vector3();
  const tmpUp = new THREE.Vector3(0, 1, 0);

  // Pinned Area Sanctuary Ring + Beacon Column
  const sanctuaryGroup = new THREE.Group();
  globeRoot.add(sanctuaryGroup);

  const outerRingGeo = new THREE.RingGeometry(0.32, 0.355, 48);
  const outerRingMat = new THREE.MeshBasicMaterial({ color: pal.good, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false });
  const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  sanctuaryGroup.add(outerRing);

  const innerRingGeo = new THREE.RingGeometry(0.11, 0.145, 36);
  const innerRingMat = new THREE.MeshBasicMaterial({ color: pal.accent, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  sanctuaryGroup.add(innerRing);

  const pulseRingGeo = new THREE.RingGeometry(0.15, 0.185, 36);
  const pulseRingMat = new THREE.MeshBasicMaterial({ color: pal.good, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false });
  const pulseRing = new THREE.Mesh(pulseRingGeo, pulseRingMat);
  sanctuaryGroup.add(pulseRing);

  const beaconPillarGeo = new THREE.CylinderGeometry(0.008, 0.028, 0.36, 12);
  const beaconPillarMat = new THREE.MeshBasicMaterial({ color: pal.accent, transparent: true, opacity: 0.78 });
  const beaconPillar = new THREE.Mesh(beaconPillarGeo, beaconPillarMat);
  sanctuaryGroup.add(beaconPillar);

  // --- Walking & Interacting Mushroom People in the Pinned Area ---
  const citizenGroup = new THREE.Group();
  globeRoot.add(citizenGroup);

  const CITIZEN_COUNT = 8;
  const citizenShadowGeo = new THREE.PlaneGeometry(0.16, 0.16);
  const citizenShadowMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });

  const citizenRoster = [
    { key: "traveler", role: "Traveler", scale: 0.25 },
    { key: "scout",    role: "Scout",    scale: 0.24 },
    { key: "merchant", role: "Merchant", scale: 0.245 },
    { key: "traveler", role: "Wayfarer", scale: 0.23 },
    { key: "scout",    role: "Scholar",  scale: 0.235 },
    { key: "merchant", role: "Courier",  scale: 0.23 },
    { key: "wGeo",     role: "Vanguard", scale: 0.25 },
    { key: "wCyber",   role: "Ranger",   scale: 0.24 },
  ];

  const citizens = [];
  for (let i = 0; i < CITIZEN_COUNT; i++) {
    const spec = citizenRoster[i % citizenRoster.length];
    const texR = getSpriteTexture(spec.key, false);
    const texL = getSpriteTexture(spec.key, true);
    const mat = new THREE.SpriteMaterial({ map: texR, transparent: true, alphaTest: 0.08 });
    const sp = new THREE.Sprite(mat);
    sp.center.set(0.5, 0.04);
    sp.scale.set(spec.scale, spec.scale, 1);
    sp.renderOrder = 6;
    citizenGroup.add(sp);

    const sh = new THREE.Mesh(citizenShadowGeo, citizenShadowMat);
    citizenGroup.add(sh);

    const angle = (i / CITIZEN_COUNT) * Math.PI * 2;
    const rad = 0.09 + (i % 3) * 0.075;
    citizens.push({
      id: i,
      role: spec.role,
      sp,
      mat,
      texR,
      texL,
      sh,
      scale: spec.scale,
      // Local tangent-plane coords (u = east, v = north) in radians around pinned normal
      u: Math.cos(angle) * rad,
      v: Math.sin(angle) * rad,
      tu: Math.cos(angle + 1.4) * (0.06 + Math.random() * 0.16),
      tv: Math.sin(angle + 1.4) * (0.06 + Math.random() * 0.16),
      speed: 0.045 + Math.random() * 0.032,
      walkPhase: Math.random() * Math.PI * 2,
      facingLeft: false,
      interactTimer: 0,
      cooldown: 1.5 + Math.random() * 2.5,
      partnerId: -1,
    });
  }

  // Pooled floating interaction micro-bubbles (4 reusable sprites — zero per-frame allocations)
  const BUBBLE_POOL = 4;
  const bubbles = [];
  for (let i = 0; i < BUBBLE_POOL; i++) {
    const bMat = new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthTest: false });
    const bSp = new THREE.Sprite(bMat);
    bSp.scale.set(0.42, 0.145, 1);
    bSp.renderOrder = 10;
    bSp.visible = false;
    citizenGroup.add(bSp);
    bubbles.push({
      sp: bSp,
      mat: bMat,
      active: false,
      age: 0,
      life: 2.3,
      baseNormal: new THREE.Vector3(0, 1, 0),
    });
  }

  const INTERACTION_PHRASES = [
    "📜 Shared Intel",
    "👋 Hello!",
    "🧭 Charted Route",
    "↗ Signal Ping",
    "🏮 Lantern Swap",
    "✨ Spore Relay",
  ];

  // Pinned basis vectors (recomputed only when pinned area changes)
  const pinNormal = new THREE.Vector3(0, 0, 1);
  const pinEast = new THREE.Vector3(1, 0, 0);
  const pinNorth = new THREE.Vector3(0, 1, 0);
  let areaPhrases = [...INTERACTION_PHRASES];

  const pickDefaultPin = () => {
    if (pinnedPin && Number.isFinite(pinnedPin.lat) && Number.isFinite(pinnedPin.lon)) return pinnedPin;
    const valid = pins.filter((p) => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)));
    if (!valid.length) return { id: "default", lat: 40.7, lon: -74.0, title: "Global Intelligence Sanctuary", mentions: 12 };
    const sel = valid.find((p) => p.selected);
    if (sel) return sel;
    // Pick highest-weight hotspot
    return [...valid].sort((a, b) => (Number(b.mentions || 0) + Number(b.mag || 0) * 10) - (Number(a.mentions || 0) + Number(a.mag || 0) * 10))[0];
  };

  let flyTargetQuat = null;
  const flyToLatLon = (lat, lon) => {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return;
    latLonToVec3(lat, lon, 1, tmpVecA).normalize();
    const front = new THREE.Vector3(0, 0, 1);
    flyTargetQuat = new THREE.Quaternion().setFromUnitVectors(tmpVecA, front);
  };

  const countNearbyPins = (target) => {
    if (!target) return 0;
    let n = 0;
    for (const p of pins) {
      if (Math.abs(Number(p.lat) - Number(target.lat)) <= 14 && Math.abs(Number(p.lon) - Number(target.lon)) <= 18) n++;
    }
    return Math.max(1, n);
  };

  const focusPinnedArea = (pin, animateFly = true) => {
    pinnedPin = pin || pickDefaultPin();
    latLonToVec3(pinnedPin.lat, pinnedPin.lon, 1, pinNormal).normalize();
    buildTangentBasis(pinNormal, pinEast, pinNorth);

    // Position Sanctuary Rings & Beacon directly on the globe surface
    const surfacePos = pinNormal.clone().multiplyScalar(R * 1.008);
    outerRing.position.copy(surfacePos);
    outerRing.lookAt(surfacePos.clone().add(pinNormal));

    innerRing.position.copy(pinNormal.clone().multiplyScalar(R * 1.01));
    innerRing.lookAt(innerRing.position.clone().add(pinNormal));

    pulseRing.position.copy(pinNormal.clone().multiplyScalar(R * 1.011));
    pulseRing.lookAt(pulseRing.position.clone().add(pinNormal));

    beaconPillar.position.copy(pinNormal.clone().multiplyScalar(R + 0.18));
    beaconPillar.quaternion.setFromUnitVectors(tmpUp, pinNormal);

    // Tailor interaction bubbles to this pinned area's real signals
    areaPhrases = [...INTERACTION_PHRASES];
    if (pinnedPin.mag && Number(pinnedPin.mag) > 0 && Number(pinnedPin.mag) <= 10) areaPhrases.unshift(`⚡ M${Number(pinnedPin.mag).toFixed(1)} Watch`);
    if (pinnedPin.mentions) areaPhrases.unshift(`↗ ${pinnedPin.mentions} Reports`);

    // Gather citizens around the newly pinned area with fresh waypoints
    for (let i = 0; i < citizens.length; i++) {
      const c = citizens[i];
      const ang = (i / citizens.length) * Math.PI * 2 + Math.random() * 0.4;
      const rad = 0.065 + (i % 3) * 0.055;
      c.u = Math.cos(ang) * rad;
      c.v = Math.sin(ang) * rad;
      c.tu = Math.cos(ang + 1.8) * (0.05 + Math.random() * 0.14);
      c.tv = Math.sin(ang + 1.8) * (0.05 + Math.random() * 0.14);
      c.interactTimer = 0;
      c.cooldown = 0.6 + Math.random() * 1.4;
    }

    const nearby = countNearbyPins(pinnedPin);
    const shortTitle = String(pinnedPin.title || "Pinned Hotspot").replace(/\s+/g, " ").trim().slice(0, 56);
    setHud(
      `📌 ${shortTitle}`,
      `${nearby} local signal${nearby === 1 ? "" : "s"} · ${CITIZEN_COUNT} Mushroom Citizens patrolling`,
      "Citizens exploring pinned area…"
    );

    if (animateFly) flyToLatLon(pinnedPin.lat, pinnedPin.lon);
    rebuildArcs();
  };

  const rebuildArcs = () => {
    while (arcsGroup.children.length) {
      const ch = arcsGroup.children.pop();
      ch.geometry?.dispose?.();
      ch.material?.dispose?.();
    }
    if (!pinnedPin || !renderedPins.length) return;
    const src = latLonToVec3(pinnedPin.lat, pinnedPin.lon, R * 1.01, new THREE.Vector3());
    const others = renderedPins.filter((p) => p.id !== pinnedPin.id).slice(0, 8);
    for (let i = 0; i < others.length; i++) {
      const dst = latLonToVec3(others[i].lat, others[i].lon, R * 1.01, new THREE.Vector3());
      const dist = src.distanceTo(dst);
      if (dist < 0.25) continue;
      const mid = src.clone().add(dst).multiplyScalar(0.5).normalize().multiplyScalar(R + Math.min(0.68, dist * 0.22));
      const curve = new THREE.QuadraticBezierCurve3(src, mid, dst);
      const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(26));
      const mat = new THREE.LineBasicMaterial({
        color: i % 2 === 0 ? pal.arc : pal.arcIdle,
        transparent: true,
        opacity: pal.isLight ? 0.5 : 0.42,
      });
      arcsGroup.add(new THREE.Line(geo, mat));
    }
  };

  const rebuildPins = () => {
    if (beaconMesh) {
      beaconGroup.remove(beaconMesh);
      beaconMesh.geometry.dispose();
      beaconMesh.material.dispose();
      beaconMesh = null;
    }
    renderedPins = pins.filter((p) => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)));
    if (!renderedPins.length) return;

    const geo = new THREE.SphereGeometry(0.024, 10, 10);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    beaconMesh = new THREE.InstancedMesh(geo, mat, renderedPins.length);
    for (let i = 0; i < renderedPins.length; i++) {
      const p = renderedPins[i];
      latLonToVec3(p.lat, p.lon, R * 1.014, tmpVecA);
      tmpDummy.position.copy(tmpVecA);
      const isPinned = pinnedPin && p.id === pinnedPin.id;
      const magBoost = p.mag ? Math.min(1.55, 0.85 + p.mag * 0.1) : 1.0;
      const s = isPinned ? 1.55 : magBoost;
      tmpDummy.scale.set(s, s, s);
      tmpDummy.updateMatrix();
      beaconMesh.setMatrixAt(i, tmpDummy.matrix);
      tmpCol.set(isPinned ? pal.stationActive : (p.fill || pal.station));
      beaconMesh.setColorAt(i, tmpCol);
    }
    beaconMesh.instanceMatrix.needsUpdate = true;
    if (beaconMesh.instanceColor) beaconMesh.instanceColor.needsUpdate = true;
    beaconGroup.add(beaconMesh);
  };

  rebuildPins();
  focusPinnedArea(pickDefaultPin(), false);
  // Immediately orient to pinned area on first frame
  flyToLatLon(pinnedPin.lat, pinnedPin.lon);
  if (flyTargetQuat) {
    globeRoot.quaternion.copy(flyTargetQuat);
    flyTargetQuat = null;
  }

  // Trigger an early friendly interaction right away so the scene looks alive immediately on load!
  const spawnBubble = (normalPos, text) => {
    const slot = bubbles.find((b) => !b.active) || bubbles[0];
    slot.active = true;
    slot.age = 0;
    slot.life = 2.4;
    slot.baseNormal.copy(normalPos).normalize();
    slot.mat.map = getBubbleTexture(text, pal.isLight ? pal.cssAccent : pal.cssGood, pal.isLight);
    slot.mat.needsUpdate = true;
    slot.mat.opacity = 0;
    slot.sp.visible = true;
    setHud(lastHudTitle, lastHudMeta, `🍄 ${text}`);
  };

  // Scratch vectors for zero-allocation animation loop
  const citizenPos = new THREE.Vector3();
  const citizenNorm = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const bubblePos = new THREE.Vector3();

  // Seed one visible interaction at t=0.15s so screenshots & first glance show Mushroom People chatting
  let seededGreeting = false;

  // Pointer drag / click / hover / wheel
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let dragging = false;
  let dragMoved = false;
  let lastX = 0;
  let lastY = 0;
  let velX = 0;
  let velY = 0;
  let userInteractedAt = 0;

  const pickPin = (clientX, clientY) => {
    if (!beaconMesh || !renderedPins.length) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObject(beaconMesh, false);
    if (hits.length && hits[0].instanceId != null) {
      return renderedPins[hits[0].instanceId] || null;
    }
    return null;
  };

  const onPointerDown = (e) => {
    dragging = true;
    dragMoved = false;
    flyTargetQuat = null;
    lastX = e.clientX;
    lastY = e.clientY;
    userInteractedAt = performance.now();
    renderer.domElement.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (dragging) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      const qY = new THREE.Quaternion().setFromAxisAngle(tmpUp, dx * 0.0055);
      const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * 0.0055);
      globeRoot.quaternion.premultiply(qY).premultiply(qX);
      velX = dx * 0.002;
      velY = dy * 0.002;
      userInteractedAt = performance.now();
      return;
    }
    const hit = pickPin(e.clientX, e.clientY);
    renderer.domElement.style.cursor = hit ? "pointer" : "grab";
    onHoverPin?.(hit, e.clientX, e.clientY);
  };

  const onPointerUp = (e) => {
    if (!dragging) return;
    dragging = false;
    if (!dragMoved) {
      const hit = pickPin(e.clientX, e.clientY);
      if (hit) {
        focusPinnedArea(hit, true);
        rebuildPins();
        onSelectPin?.(hit);
      }
    }
  };

  const onPointerLeave = () => {
    dragging = false;
    onHoverPin?.(null, 0, 0);
  };

  const onWheel = (e) => {
    e.preventDefault();
    targetCamZ = Math.max(3.15, Math.min(7.0, targetCamZ + e.deltaY * 0.003));
  };

  renderer.domElement.style.cursor = "grab";
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  renderer.domElement.addEventListener("pointerleave", onPointerLeave);
  renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

  const reduced = prefersReducedMotion();
  const qAxisY = new THREE.Quaternion();
  const qAxisX = new THREE.Quaternion();
  const xAxis = new THREE.Vector3(1, 0, 0);

  const loop = createVisibilityLoop(container, (dt, t) => {
    const step = reduced ? 0 : dt;

    // Smooth camera zoom
    camera.position.z += (targetCamZ - camera.position.z) * Math.min(1, dt * 6);

    // Smooth fly-to or inertia or subtle ambient sway
    if (flyTargetQuat) {
      globeRoot.quaternion.slerp(flyTargetQuat, Math.min(1, dt * 4.5));
      if (globeRoot.quaternion.angleTo(flyTargetQuat) < 0.006) {
        globeRoot.quaternion.copy(flyTargetQuat);
        flyTargetQuat = null;
      }
    } else if (!dragging) {
      if (Math.abs(velX) > 0.0001 || Math.abs(velY) > 0.0001) {
        qAxisY.setFromAxisAngle(tmpUp, velX);
        qAxisX.setFromAxisAngle(xAxis, velY);
        globeRoot.quaternion.premultiply(qAxisY).premultiply(qAxisX);
        velX *= 0.92;
        velY *= 0.92;
      } else if (!reduced && performance.now() - userInteractedAt > 4500) {
        qAxisY.setFromAxisAngle(tmpUp, dt * 0.022);
        globeRoot.quaternion.premultiply(qAxisY);
      }
    }

    // Sanctuary ring pulse
    const pulse = (t * 0.85) % 1;
    const pScale = 1 + pulse * 1.35;
    pulseRing.scale.set(pScale, pScale, 1);
    pulseRingMat.opacity = (1 - pulse) * 0.65;
    outerRing.rotation.z = t * 0.25;

    // Subtle starfield drift
    stars.points.rotation.y = t * 0.015;

    // Seed one cheerful interaction immediately so citizens are actively conversing on load
    if (!seededGreeting && citizens.length >= 2) {
      seededGreeting = true;
      citizens[0].u = -0.05; citizens[0].v = 0.03;
      citizens[1].u = 0.03;  citizens[1].v = 0.04;
      citizens[0].interactTimer = 2.4;
      citizens[1].interactTimer = 2.4;
      citizens[0].facingLeft = false;
      citizens[1].facingLeft = true;
      citizenNorm.copy(pinNormal)
        .addScaledVector(pinEast, -0.01)
        .addScaledVector(pinNorth, 0.035)
        .normalize();
      spawnBubble(citizenNorm, areaPhrases[0] || "📜 Shared Intel");
    }

    // Update walking Mushroom People on geodesic surface around pinned area
    for (let i = 0; i < citizens.length; i++) {
      const c = citizens[i];
      if (c.cooldown > 0) c.cooldown -= step;

      if (c.interactTimer > 0) {
        c.interactTimer -= step;
        c.walkPhase += step * 11;
      } else {
        const du = c.tu - c.u;
        const dv = c.tv - c.v;
        const dist = Math.hypot(du, dv);
        if (dist < 0.015) {
          const ang = Math.random() * Math.PI * 2;
          const rad = 0.035 + Math.random() * 0.145;
          c.tu = Math.cos(ang) * rad;
          c.tv = Math.sin(ang) * rad;
        } else {
          const move = Math.min(dist, c.speed * step);
          c.u += (du / dist) * move;
          c.v += (dv / dist) * move;
          c.facingLeft = du < 0;
          c.walkPhase += step * 9.5;
        }
      }

      // Project tangent (u, v) back onto sphere surface
      citizenNorm.copy(pinNormal)
        .addScaledVector(pinEast, c.u)
        .addScaledVector(pinNorth, c.v)
        .normalize();

      const hopAmp = c.interactTimer > 0 ? 0.042 : 0.022;
      const hop = Math.abs(Math.sin(c.walkPhase)) * hopAmp;

      citizenPos.copy(citizenNorm).multiplyScalar(R * 1.016 + hop);
      c.sp.position.copy(citizenPos);
      c.mat.map = c.facingLeft ? c.texL : c.texR;
      c.mat.rotation = Math.sin(c.walkPhase) * (c.interactTimer > 0 ? 0.12 : 0.06);

      // Ground contact shadow aligned to sphere surface
      c.sh.position.copy(citizenNorm).multiplyScalar(R * 1.005);
      lookTarget.copy(c.sh.position).add(citizenNorm);
      c.sh.lookAt(lookTarget);
      const shS = Math.max(0.65, 1 - hop * 5.5);
      c.sh.scale.set(shS, shS, 1);
    }

    // Check pairwise interactions between walking Mushroom People
    if (!reduced) {
      for (let i = 0; i < citizens.length; i++) {
        const a = citizens[i];
        if (a.interactTimer > 0 || a.cooldown > 0) continue;
        for (let j = i + 1; j < citizens.length; j++) {
          const b = citizens[j];
          if (b.interactTimer > 0 || b.cooldown > 0) continue;
          const d = Math.hypot(a.u - b.u, a.v - b.v);
          if (d < 0.075) {
            a.interactTimer = 2.1;
            b.interactTimer = 2.1;
            a.cooldown = 5.5 + Math.random() * 3.0;
            b.cooldown = 5.5 + Math.random() * 3.0;
            a.facingLeft = a.u > b.u;
            b.facingLeft = b.u > a.u;
            citizenNorm.copy(pinNormal)
              .addScaledVector(pinEast, (a.u + b.u) * 0.5)
              .addScaledVector(pinNorth, (a.v + b.v) * 0.5)
              .normalize();
            const phrase = areaPhrases[Math.floor(Math.random() * areaPhrases.length)];
            spawnBubble(citizenNorm, phrase);
            break;
          }
        }
      }
    }

    // Update floating interaction bubbles
    for (const b of bubbles) {
      if (!b.active) continue;
      b.age += step;
      if (b.age >= b.life) {
        b.active = false;
        b.sp.visible = false;
        continue;
      }
      const prog = b.age / b.life;
      const fade = prog < 0.14 ? prog / 0.14 : prog > 0.78 ? (1 - prog) / 0.22 : 1;
      b.mat.opacity = fade;
      const lift = 0.36 + prog * 0.14;
      bubblePos.copy(b.baseNormal).multiplyScalar(R + lift);
      b.sp.position.copy(bubblePos);
    }

    renderer.render(scene, camera);
  });

  // Theme reactivity
  const themeObs = new MutationObserver(() => {
    pal = palette();
    sphereMat.color.setHex(pal.globeFill);
    sphereMat.emissive.setHex(pal.globeEmissive);
    sphereMat.emissiveIntensity = pal.isLight ? 0.22 : 0.48;
    atmo.mat.uniforms.uColor.value.setHex(pal.rim);
    atmo.mat.uniforms.uSecondary.value.setHex(pal.rimOuter);
    atmo.mat.uniforms.uIntensity.value = pal.isLight ? 0.34 : 0.68;
    graticule.mat.color.setHex(pal.graticule);
    graticule.mat.opacity = pal.isLight ? 0.24 : 0.34;
    stars.mat.color.setHex(pal.accent);
    stars.mat.opacity = pal.isLight ? 0.22 : 0.55;
    outerRingMat.color.setHex(pal.good);
    innerRingMat.color.setHex(pal.accent);
    pulseRingMat.color.setHex(pal.good);
    beaconPillarMat.color.setHex(pal.accent);
    if (landObj) {
      landObj.mat.color.setHex(pal.land);
      landObj.mat.opacity = pal.isLight ? 0.86 : 0.78;
    }
    rebuildPins();
    rebuildArcs();
    loop.renderOnce();
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const ro = typeof ResizeObserver !== "undefined"
    ? new ResizeObserver(() => {
        const nw = container.clientWidth || 720;
        const nh = container.clientHeight || 420;
        camera.aspect = Math.max(1, nw) / Math.max(1, nh);
        camera.updateProjectionMatrix();
        renderer.setSize(Math.max(1, nw), Math.max(1, nh), false);
        loop.renderOnce();
      })
    : null;
  ro?.observe(container);

  const dispose = registerManagedScene("world-globe", container, () => {
    loop.dispose();
    themeObs.disconnect();
    ro?.disconnect();
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("pointermove", onPointerMove);
    renderer.domElement.removeEventListener("pointerup", onPointerUp);
    renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
    renderer.domElement.removeEventListener("wheel", onWheel);
    releaseWebGLRenderer(renderer, scene);
  });
  loop.setOnDetached(dispose);

  return {
    update(next = {}) {
      if (Array.isArray(next.pins)) pins = next.pins;
      if (Array.isArray(next.countries) && next.countries.length && !countries.length) {
        countries = next.countries;
        rebuildLand();
      }
      if (next.pinnedPin) focusPinnedArea(next.pinnedPin, true);
      rebuildPins();
      rebuildArcs();
      loop.renderOnce();
    },
    focusPin(pin) {
      if (pin) {
        focusPinnedArea(pin, true);
        rebuildPins();
      }
    },
    setZoom(z) {
      const clamped = Math.max(1, Math.min(4, Number(z) || 1));
      targetCamZ = 5.35 - (clamped - 1) * 0.6;
    },
    resetView() {
      targetCamZ = 5.35;
      if (pinnedPin) flyToLatLon(pinnedPin.lat, pinnedPin.lon);
    },
    dispose,
  };
}

/* ============================================================================
   3. RADIO — 3D MUSHROOM DJ & LISTENING CROWD BROADCAST GLOBE
   ============================================================================ */
export function mountRadioGlobeScene(container, options = {}) {
  if (!container) return { update() {}, flyTo() {}, setZoom() {}, resetView() {}, dispose() {} };
  cleanupBeforeMount("radio-globe", container);

  let stations = Array.isArray(options.stations) ? options.stations : [];
  let activeStation = options.activeStation || stations[0] || null;
  let countries = Array.isArray(options.countries) ? options.countries : [];
  let playState = options.playState || "idle";
  const getAudioEnergy = typeof options.getAudioEnergy === "function" ? options.getAudioEnergy : null;
  const onSelectStation = options.onSelectStation;
  const onHoverStation = options.onHoverStation;

  container.replaceChildren();

  const w = container.clientWidth || 720;
  const h = container.clientHeight || 380;
  const renderer = createWebGLRenderer(w, h);

  if (!renderer) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.className = "vi-globe-canvas";
    container.append(canvas);
    return { update() {}, flyTo() {}, setZoom() {}, resetView() {}, dispose() {} };
  }

  renderer.domElement.className = "vi-globe-canvas";
  renderer.domElement.setAttribute("aria-label", "Interactive 3D Mushroom Radio DJ Broadcast Globe");
  container.append(renderer.domElement);

  // Compact Radio Stage HUD (zero per-frame DOM writes)
  const hud = document.createElement("div");
  hud.className = "vi-world-hud vi-radio-hud";
  const hudTitle = document.createElement("strong");
  hudTitle.className = "vi-world-hud-title";
  const hudMeta = document.createElement("span");
  hudMeta.className = "vi-world-hud-meta";
  hud.append(hudTitle, hudMeta);
  container.append(hud);

  let lastRadioTitle = "";
  let lastRadioMeta = "";
  const syncRadioHud = () => {
    const st = activeStation;
    const title = st ? `🎧 DJ Spinning · ${st.name}` : "🎧 Mushroom Radio Stage";
    const loc = st ? [st.city, st.country].filter(Boolean).join(", ") : "Global Broadcast";
    const modeLbl = playState === "playing" ? "LIVE BEAT" : playState === "connecting" ? "TUNING…" : "GROOVE READY";
    const meta = `${loc}${st?.genre ? " · " + st.genre : ""} · 8 Listeners · ${modeLbl}`;
    if (title !== lastRadioTitle) { hudTitle.textContent = title; lastRadioTitle = title; }
    if (meta !== lastRadioMeta) { hudMeta.textContent = meta; lastRadioMeta = meta; }
  };

  const R = 2.0;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, Math.max(1, w) / Math.max(1, h), 0.1, 60);
  let targetCamZ = 5.35;
  camera.position.set(0, 0.22, targetCamZ);
  camera.lookAt(0, 0, 0);

  const globeRoot = new THREE.Group();
  scene.add(globeRoot);

  let pal = palette();

  scene.add(new THREE.AmbientLight(0xffffff, pal.isLight ? 1.18 : 0.96));
  const sun = new THREE.DirectionalLight(0xfff6e5, 1.05);
  sun.position.set(5, 3, 5);
  scene.add(sun);
  const backFill = new THREE.DirectionalLight(pal.cyan, 0.45);
  backFill.position.set(-4, -2, -3);
  scene.add(backFill);

  // Base Globe Sphere
  const sphereGeo = new THREE.SphereGeometry(R, 56, 40);
  const sphereMat = new THREE.MeshStandardMaterial({
    color: pal.globeFill,
    emissive: pal.globeEmissive,
    emissiveIntensity: pal.isLight ? 0.22 : 0.48,
    roughness: 0.86,
    metalness: 0.08,
  });
  globeRoot.add(new THREE.Mesh(sphereGeo, sphereMat));

  // Layered Atmosphere Glow
  const atmo = createAtmosphereMesh(R, pal);
  globeRoot.add(atmo.mesh);

  // Ambient spore starfield
  const stars = createSporeStarfield(130, 3.2, 8.2, pal.cyan, pal.isLight ? 0.2 : 0.52);
  scene.add(stars.points);

  // Graticule + Landmasses
  const graticule = buildGlobeGraticule(R, pal.graticule, pal.isLight ? 0.24 : 0.34);
  globeRoot.add(graticule.lines);

  let landObj = null;
  const rebuildLand = () => {
    if (landObj) {
      globeRoot.remove(landObj.lines);
      landObj.geo.dispose();
      landObj.mat.dispose();
      landObj = null;
    }
    if (!countries.length) return;
    landObj = buildGlobeLandLines(countries, R, pal.land, pal.isLight ? 0.85 : 0.78);
    globeRoot.add(landObj.lines);
  };
  rebuildLand();

  // Station Beacons + Broadcast Arcs
  const beaconsGroup = new THREE.Group();
  globeRoot.add(beaconsGroup);
  const arcsGroup = new THREE.Group();
  globeRoot.add(arcsGroup);

  // --- Mushroom DJ Stage + Listening & Dancing Crowd at the Active Station ---
  const stageGroup = new THREE.Group();
  globeRoot.add(stageGroup);

  // Glowing Mycelium Turntable Stage Disc + Pulsing Soundwave Rings
  const deckGeo = new THREE.RingGeometry(0.11, 0.175, 40);
  const deckMat = new THREE.MeshBasicMaterial({ color: pal.cyan, transparent: true, opacity: 0.86, side: THREE.DoubleSide, depthWrite: false });
  const deckRing = new THREE.Mesh(deckGeo, deckMat);
  stageGroup.add(deckRing);

  const crowdRingGeo = new THREE.RingGeometry(0.34, 0.37, 48);
  const crowdRingMat = new THREE.MeshBasicMaterial({ color: pal.accent, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
  const crowdRing = new THREE.Mesh(crowdRingGeo, crowdRingMat);
  stageGroup.add(crowdRing);

  const waveRings = [];
  for (let i = 0; i < 2; i++) {
    const wGeo = new THREE.RingGeometry(0.16, 0.19, 36);
    const wMat = new THREE.MeshBasicMaterial({ color: i === 0 ? pal.good : pal.cyan, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
    const wMesh = new THREE.Mesh(wGeo, wMat);
    stageGroup.add(wMesh);
    waveRings.push({ mesh: wMesh, mat: wMat, offset: i * 0.5 });
  }

  // 14-bar 3D EQ Spectrum Ring around the DJ Turntable
  const EQ_BARS = 14;
  const eqBars = [];
  const eqGeo = new THREE.BoxGeometry(0.022, 0.12, 0.022);
  for (let i = 0; i < EQ_BARS; i++) {
    const eMat = new THREE.MeshBasicMaterial({
      color: i % 3 === 0 ? pal.cyan : i % 3 === 1 ? pal.good : pal.accent,
      transparent: true,
      opacity: 0.9,
    });
    const bar = new THREE.Mesh(eqGeo, eMat);
    stageGroup.add(bar);
    eqBars.push({ mesh: bar, mat: eMat, angle: (i / EQ_BARS) * Math.PI * 2, phase: i * 0.55 });
  }

  // Ground contact shadows for DJ & crowd
  const djShadowGeo = new THREE.PlaneGeometry(0.24, 0.24);
  const crowdShadowGeo = new THREE.PlaneGeometry(0.16, 0.16);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
  });

  // Mushroom DJ Sprite (prominent hero at station center)
  const djMat = new THREE.SpriteMaterial({ map: getSpriteTexture("dj", false), transparent: true, alphaTest: 0.08 });
  const djSprite = new THREE.Sprite(djMat);
  djSprite.center.set(0.5, 0.04);
  djSprite.scale.set(0.40, 0.40, 1);
  djSprite.renderOrder = 7;
  stageGroup.add(djSprite);

  const djShadow = new THREE.Mesh(djShadowGeo, shadowMat);
  stageGroup.add(djShadow);

  // 7 Mushroom Listeners & Dancers surrounding the DJ in a lively semicircular crowd
  const crowdSpecs = [
    { key: "dancer",   u: -0.17, v: -0.05, scale: 0.265, dance: true,  phase: 0.2, flip: false },
    { key: "listener", u:  0.17, v: -0.06, scale: 0.255, dance: false, phase: 1.4, flip: true  },
    { key: "dancer",   u: -0.11, v: -0.15, scale: 0.255, dance: true,  phase: 2.3, flip: false },
    { key: "listener", u:  0.11, v: -0.15, scale: 0.250, dance: false, phase: 3.1, flip: true  },
    { key: "dancer",   u:  0.00, v: -0.19, scale: 0.260, dance: true,  phase: 4.0, flip: false },
    { key: "listener", u: -0.20, v:  0.08, scale: 0.235, dance: false, phase: 5.1, flip: false },
    { key: "dancer",   u:  0.20, v:  0.07, scale: 0.240, dance: true,  phase: 0.9, flip: true  },
  ];

  const crowd = crowdSpecs.map((spec) => {
    const mat = new THREE.SpriteMaterial({ map: getSpriteTexture(spec.key, spec.flip), transparent: true, alphaTest: 0.08 });
    const sp = new THREE.Sprite(mat);
    sp.center.set(0.5, 0.04);
    sp.scale.set(spec.scale, spec.scale, 1);
    sp.renderOrder = 6;
    stageGroup.add(sp);
    const sh = new THREE.Mesh(crowdShadowGeo, shadowMat);
    stageGroup.add(sh);
    return { ...spec, sp, mat, sh };
  });

  // Pooled Floating Musical Notes (♪, ♫, ♬, ✦) rising from DJ & dancers
  const NOTE_GLYPHS = ["♪", "♫", "♬", "✦"];
  const NOTE_COUNT = 8;
  const notes = [];
  for (let i = 0; i < NOTE_COUNT; i++) {
    const glyph = NOTE_GLYPHS[i % NOTE_GLYPHS.length];
    const colorCss = i % 3 === 0 ? pal.cssCyan : i % 3 === 1 ? pal.cssGood : pal.cssAccent;
    const nMat = new THREE.SpriteMaterial({ map: getMusicNoteTexture(glyph, colorCss), transparent: true, opacity: 0.85, depthTest: false });
    const nSp = new THREE.Sprite(nMat);
    nSp.scale.set(0.125, 0.125, 1);
    nSp.renderOrder = 9;
    stageGroup.add(nSp);
    notes.push({
      sp: nSp,
      mat: nMat,
      glyph,
      colorIdx: i % 3,
      age: (i / NOTE_COUNT) * 2.4,
      life: 2.4,
      u: (Math.random() - 0.5) * 0.28,
      v: (Math.random() - 0.5) * 0.22,
      sway: Math.random() * Math.PI * 2,
    });
  }

  let beaconMesh = null;
  let renderedStations = [];
  const stNormal = new THREE.Vector3(0, 0, 1);
  const stEast = new THREE.Vector3(1, 0, 0);
  const stNorth = new THREE.Vector3(0, 1, 0);
  const tmpDummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  const tmpVec = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();
  const tmpUp = new THREE.Vector3(0, 1, 0);

  const buildArcs = () => {
    while (arcsGroup.children.length) {
      const ch = arcsGroup.children.pop();
      ch.geometry?.dispose?.();
      ch.material?.dispose?.();
    }
    if (!activeStation || !stations.length) return;
    const src = latLonToVec3(activeStation.lat, activeStation.lon, R * 1.012, new THREE.Vector3());
    const others = stations.filter((s) => s.id !== activeStation.id && Number.isFinite(Number(s.lat)));
    const step = Math.max(1, Math.floor(others.length / 8));
    for (let i = 0; i < others.length && arcsGroup.children.length < 8; i += step) {
      const dst = latLonToVec3(others[i].lat, others[i].lon, R * 1.012, new THREE.Vector3());
      const dist = src.distanceTo(dst);
      if (dist < 0.22) continue;
      const mid = src.clone().add(dst).multiplyScalar(0.5).normalize().multiplyScalar(R + Math.min(0.75, dist * 0.24));
      const curve = new THREE.QuadraticBezierCurve3(src, mid, dst);
      const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(26));
      const mat = new THREE.LineBasicMaterial({
        color: playState === "playing" ? pal.arc : pal.cyan,
        transparent: true,
        opacity: playState === "playing" ? 0.68 : 0.42,
      });
      arcsGroup.add(new THREE.Line(geo, mat));
    }
  };

  const positionStageOnStation = () => {
    if (!activeStation || !Number.isFinite(Number(activeStation.lat)) || !Number.isFinite(Number(activeStation.lon))) {
      stageGroup.visible = false;
      syncRadioHud();
      return;
    }
    stageGroup.visible = true;
    latLonToVec3(activeStation.lat, activeStation.lon, 1, stNormal).normalize();
    buildTangentBasis(stNormal, stEast, stNorth);

    const placeFlat = (mesh, rMult) => {
      mesh.position.copy(stNormal).multiplyScalar(R * rMult);
      tmpLook.copy(mesh.position).add(stNormal);
      mesh.lookAt(tmpLook);
    };
    placeFlat(deckRing, 1.008);
    placeFlat(crowdRing, 1.007);
    for (const wr of waveRings) placeFlat(wr.mesh, 1.009);

    djShadow.position.copy(stNormal).multiplyScalar(R * 1.006);
    tmpLook.copy(djShadow.position).add(stNormal);
    djShadow.lookAt(tmpLook);

    syncRadioHud();
  };

  const rebuildStations = () => {
    if (beaconMesh) {
      beaconsGroup.remove(beaconMesh);
      beaconMesh.geometry.dispose();
      beaconMesh.material.dispose();
      beaconMesh = null;
    }
    renderedStations = stations.filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon)));
    if (!renderedStations.length) return;

    const geo = new THREE.SphereGeometry(0.022, 10, 10);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    beaconMesh = new THREE.InstancedMesh(geo, mat, renderedStations.length);
    for (let i = 0; i < renderedStations.length; i++) {
      const s = renderedStations[i];
      latLonToVec3(s.lat, s.lon, R * 1.012, tmpVec);
      tmpDummy.position.copy(tmpVec);
      const isAct = activeStation && s.id === activeStation.id;
      const sc = isAct ? 1.4 : 1.0;
      tmpDummy.scale.set(sc, sc, sc);
      tmpDummy.updateMatrix();
      beaconMesh.setMatrixAt(i, tmpDummy.matrix);
      tmpCol.setHex(isAct ? pal.stationActive : pal.station);
      beaconMesh.setColorAt(i, tmpCol);
    }
    beaconMesh.instanceMatrix.needsUpdate = true;
    if (beaconMesh.instanceColor) beaconMesh.instanceColor.needsUpdate = true;
    beaconsGroup.add(beaconMesh);

    positionStageOnStation();
    buildArcs();
  };

  let flyTargetQuat = null;
  const flyTo = (lat, lon) => {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return;
    latLonToVec3(lat, lon, 1, tmpVec).normalize();
    const front = new THREE.Vector3(0, 0, 1);
    flyTargetQuat = new THREE.Quaternion().setFromUnitVectors(tmpVec, front);
  };

  if (activeStation) {
    flyTo(activeStation.lat, activeStation.lon);
    if (flyTargetQuat) {
      globeRoot.quaternion.copy(flyTargetQuat);
      flyTargetQuat = null;
    }
  } else {
    globeRoot.rotation.y = -0.35;
    globeRoot.rotation.x = 0.25;
  }

  rebuildStations();

  // Drag / Click / Hover / Wheel
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let dragging = false;
  let dragMoved = false;
  let lastX = 0;
  let lastY = 0;
  let velX = 0;
  let velY = 0;
  let userInteractedAt = 0;

  const pickStation = (clientX, clientY) => {
    if (!beaconMesh || !renderedStations.length) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObject(beaconMesh, false);
    if (hits.length && hits[0].instanceId != null) return renderedStations[hits[0].instanceId] || null;
    return null;
  };

  const onPointerDown = (e) => {
    dragging = true;
    dragMoved = false;
    flyTargetQuat = null;
    lastX = e.clientX;
    lastY = e.clientY;
    userInteractedAt = performance.now();
    renderer.domElement.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (dragging) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      const qY = new THREE.Quaternion().setFromAxisAngle(tmpUp, dx * 0.0055);
      const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * 0.0055);
      globeRoot.quaternion.premultiply(qY).premultiply(qX);
      velX = dx * 0.002;
      velY = dy * 0.002;
      userInteractedAt = performance.now();
      return;
    }
    const hit = pickStation(e.clientX, e.clientY);
    renderer.domElement.style.cursor = hit ? "pointer" : "grab";
    onHoverStation?.(hit, e.clientX, e.clientY);
  };

  const onPointerUp = (e) => {
    if (!dragging) return;
    dragging = false;
    if (!dragMoved) {
      const hit = pickStation(e.clientX, e.clientY);
      if (hit) onSelectStation?.(hit);
    }
  };

  const onPointerLeave = () => {
    dragging = false;
    onHoverStation?.(null, 0, 0);
  };

  const onWheel = (e) => {
    e.preventDefault();
    targetCamZ = Math.max(3.15, Math.min(7.2, targetCamZ + e.deltaY * 0.003));
  };

  renderer.domElement.style.cursor = "grab";
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  renderer.domElement.addEventListener("pointerleave", onPointerLeave);
  renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

  // Scratch objects for 60 FPS zero-allocation animation
  const reduced = prefersReducedMotion();
  const cNorm = new THREE.Vector3();
  const eqNorm = new THREE.Vector3();
  const qAxisY = new THREE.Quaternion();
  const qAxisX = new THREE.Quaternion();
  const xAxis = new THREE.Vector3(1, 0, 0);

  const loop = createVisibilityLoop(container, (dt, t) => {
    const step = reduced ? 0 : dt;
    camera.position.z += (targetCamZ - camera.position.z) * Math.min(1, dt * 6);

    if (flyTargetQuat) {
      globeRoot.quaternion.slerp(flyTargetQuat, Math.min(1, dt * 4.5));
      if (globeRoot.quaternion.angleTo(flyTargetQuat) < 0.006) {
        globeRoot.quaternion.copy(flyTargetQuat);
        flyTargetQuat = null;
      }
    } else if (!dragging) {
      if (Math.abs(velX) > 0.0001 || Math.abs(velY) > 0.0001) {
        qAxisY.setFromAxisAngle(tmpUp, velX);
        qAxisX.setFromAxisAngle(xAxis, velY);
        globeRoot.quaternion.premultiply(qAxisY).premultiply(qAxisX);
        velX *= 0.92;
        velY *= 0.92;
      } else if (!reduced && performance.now() - userInteractedAt > 4500) {
        qAxisY.setFromAxisAngle(tmpUp, dt * 0.018);
        globeRoot.quaternion.premultiply(qAxisY);
      }
    }

    stars.points.rotation.y = t * 0.014;

    if (stageGroup.visible) {
      // Beat energy: real Web Audio analyser when playing, or lively musical groove pulse when idle/muted
      let energy = 0;
      if (playState === "playing" && getAudioEnergy) {
        energy = Number(getAudioEnergy()) || 0;
      }
      const bpm = playState === "playing" ? 2.15 : 1.55;
      const groove = 0.5 + 0.5 * Math.sin(t * Math.PI * bpm);
      const beat = energy > 0.04 ? Math.min(1, energy * 1.4) : (playState === "playing" ? 0.35 + groove * 0.65 : 0.22 + groove * 0.45);

      // Pulsing soundwave rings expanding outward
      for (const wr of waveRings) {
        const p = (t * (playState === "playing" ? 0.95 : 0.55) + wr.offset) % 1;
        const sc = 1 + p * 2.25;
        wr.mesh.scale.set(sc, sc, 1);
        wr.mat.opacity = (1 - p) * (playState === "playing" ? 0.72 : 0.45);
      }
      deckRing.rotation.z = t * 0.65;
      crowdRing.rotation.z = -t * 0.22;

      // 14-bar 3D EQ Spectrum Ring pulsing around the DJ turntable
      for (let i = 0; i < eqBars.length; i++) {
        const eb = eqBars[i];
        const barH = 0.4 + Math.abs(Math.sin(t * 5.2 + eb.phase)) * (0.85 + beat * 1.45);
        const rad = 0.088;
        eqNorm.copy(stNormal)
          .addScaledVector(stEast, Math.cos(eb.angle) * rad)
          .addScaledVector(stNorth, Math.sin(eb.angle) * rad)
          .normalize();
        eb.mesh.scale.set(1, barH, 1);
        eb.mesh.position.copy(eqNorm).multiplyScalar(R + 0.045 * barH);
        eb.mesh.quaternion.setFromUnitVectors(tmpUp, eqNorm);
      }

      // Mushroom DJ grooving behind the glowing mycelium turntable
      const djBounce = Math.abs(Math.sin(t * Math.PI * bpm)) * (0.025 + beat * 0.022);
      djSprite.position.copy(stNormal).multiplyScalar(R * 1.018 + djBounce);
      djMat.rotation = Math.sin(t * Math.PI * bpm * 0.5) * 0.075;
      const djScale = 0.38 * (1 + beat * 0.04);
      djSprite.scale.set(djScale, djScale, 1);

      // Mushroom Listeners & Dancers grooving around the broadcast stage
      for (let i = 0; i < crowd.length; i++) {
        const c = crowd[i];
        const swayU = Math.sin(t * (c.dance ? 2.4 : 1.3) + c.phase) * (c.dance ? 0.016 : 0.008);
        const swayV = Math.cos(t * (c.dance ? 2.0 : 1.1) + c.phase) * 0.008;
        cNorm.copy(stNormal)
          .addScaledVector(stEast, c.u + swayU)
          .addScaledVector(stNorth, c.v + swayV)
          .normalize();

        const hop = c.dance
          ? Math.abs(Math.sin(t * Math.PI * bpm + c.phase)) * (0.032 + beat * 0.028)
          : Math.abs(Math.sin(t * Math.PI * bpm * 0.5 + c.phase)) * 0.012;

        c.sp.position.copy(cNorm).multiplyScalar(R * 1.016 + hop);
        c.mat.rotation = Math.sin(t * Math.PI * bpm * 0.5 + c.phase) * (c.dance ? 0.14 : 0.065);

        c.sh.position.copy(cNorm).multiplyScalar(R * 1.005);
        tmpLook.copy(c.sh.position).add(cNorm);
        c.sh.lookAt(tmpLook);
        const shS = Math.max(0.65, 1 - hop * 5);
        c.sh.scale.set(shS, shS, 1);
      }

      // Floating musical notes rising from DJ & dancers
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        n.age += step * (playState === "playing" ? 1.15 : 0.78);
        if (n.age >= n.life) {
          n.age -= n.life;
          n.u = (Math.random() - 0.5) * 0.30;
          n.v = (Math.random() - 0.5) * 0.24;
        }
        const prog = n.age / n.life;
        const fade = prog < 0.15 ? prog / 0.15 : prog > 0.75 ? (1 - prog) / 0.25 : 1;
        n.mat.opacity = fade * 0.92;
        const driftU = n.u + Math.sin(t * 2.5 + n.sway) * 0.025;
        cNorm.copy(stNormal)
          .addScaledVector(stEast, driftU)
          .addScaledVector(stNorth, n.v)
          .normalize();
        n.sp.position.copy(cNorm).multiplyScalar(R + 0.18 + prog * 0.38);
      }
    }

    renderer.render(scene, camera);
  });

  // Theme reactivity
  const themeObs = new MutationObserver(() => {
    pal = palette();
    sphereMat.color.setHex(pal.globeFill);
    sphereMat.emissive.setHex(pal.globeEmissive);
    sphereMat.emissiveIntensity = pal.isLight ? 0.22 : 0.48;
    atmo.mat.uniforms.uColor.value.setHex(pal.rim);
    atmo.mat.uniforms.uSecondary.value.setHex(pal.rimOuter);
    atmo.mat.uniforms.uIntensity.value = pal.isLight ? 0.34 : 0.68;
    graticule.mat.color.setHex(pal.graticule);
    graticule.mat.opacity = pal.isLight ? 0.24 : 0.34;
    stars.mat.color.setHex(pal.cyan);
    stars.mat.opacity = pal.isLight ? 0.2 : 0.52;
    deckMat.color.setHex(pal.cyan);
    crowdRingMat.color.setHex(pal.accent);
    if (landObj) {
      landObj.mat.color.setHex(pal.land);
      landObj.mat.opacity = pal.isLight ? 0.85 : 0.78;
    }
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const colorCss = n.colorIdx === 0 ? pal.cssCyan : n.colorIdx === 1 ? pal.cssGood : pal.cssAccent;
      n.mat.map = getMusicNoteTexture(n.glyph, colorCss);
      n.mat.needsUpdate = true;
    }
    rebuildStations();
    loop.renderOnce();
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const ro = typeof ResizeObserver !== "undefined"
    ? new ResizeObserver(() => {
        const nw = container.clientWidth || 720;
        const nh = container.clientHeight || 380;
        camera.aspect = Math.max(1, nw) / Math.max(1, nh);
        camera.updateProjectionMatrix();
        renderer.setSize(Math.max(1, nw), Math.max(1, nh), false);
        loop.renderOnce();
      })
    : null;
  ro?.observe(container);

  const dispose = registerManagedScene("radio-globe", container, () => {
    loop.dispose();
    themeObs.disconnect();
    ro?.disconnect();
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("pointermove", onPointerMove);
    renderer.domElement.removeEventListener("pointerup", onPointerUp);
    renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
    renderer.domElement.removeEventListener("wheel", onWheel);
    releaseWebGLRenderer(renderer, scene);
  });
  loop.setOnDetached(dispose);

  return {
    update(next = {}) {
      const prevId = activeStation?.id;
      if (Array.isArray(next.stations)) stations = next.stations;
      if ("activeStation" in next) activeStation = next.activeStation;
      if (typeof next.playState === "string") playState = next.playState;
      if (Array.isArray(next.countries) && next.countries.length && !countries.length) {
        countries = next.countries;
        rebuildLand();
      }
      rebuildStations();
      if (activeStation && activeStation.id !== prevId) {
        flyTo(activeStation.lat, activeStation.lon);
      }
      loop.renderOnce();
    },
    flyTo,
    setZoom(z) {
      const clamped = Math.max(1, Math.min(4, Number(z) || 1));
      targetCamZ = 5.35 - (clamped - 1) * 0.58;
    },
    resetView() {
      targetCamZ = 5.35;
      if (activeStation) flyTo(activeStation.lat, activeStation.lon);
    },
    dispose,
  };
}
