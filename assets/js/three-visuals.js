/**
 * Mushroom Visual Intelligence — Three.js WebGL Scenes
 * 100% vendored local ES module (assets/vendor/three.module.min.js), zero CDN dependency.
 * Includes graceful Canvas2D fallback, theme reactivity (Dark/Light), ResizeObserver,
 * prefers-reduced-motion support, and automatic disposal on DOM unmount.
 */

import * as THREE from "../vendor/three.module.min.js";

const activeDisposers = new Set();

export function registerThreeDisposer(fn) {
  if (typeof fn === "function") activeDisposers.add(fn);
}

export function unregisterThreeDisposer(fn) {
  activeDisposers.delete(fn);
}

export function disposeAllThreeScenes() {
  for (const fn of [...activeDisposers]) {
    try { fn(); } catch {}
  }
  activeDisposers.clear();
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
      good: 0x147245,
      danger: 0xb83227,
      accent: 0x94600c,
      info: 0x1d5fa7,
      wire: 0x3b4d42,
      globeFill: 0xe6dfd0,
      globeEmissive: 0xd8cfbc,
      land: 0x2f4337,
      graticule: 0x5c6d62,
      rim: 0x94600c,
      station: 0x94600c,
      stationActive: 0x147245,
      arc: 0x147245,
      arcIdle: 0x94600c,
      cssGood: "#147245",
      cssDanger: "#b83227",
      cssAccent: "#94600c",
      cssText: "#18221a",
      cssMuted: "#516154",
    };
  }
  return {
    good: 0x5ce09e,
    danger: 0xff7b61,
    accent: 0xe4b15a,
    info: 0x6ea8fe,
    wire: 0x6a8374,
    globeFill: 0x0d1512,
    globeEmissive: 0x070d0a,
    land: 0x4f7863,
    graticule: 0x26382f,
    rim: 0x63d99b,
    station: 0xe4b15a,
    stationActive: 0x5ce09e,
    arc: 0x5ce09e,
    arcIdle: 0xe4b15a,
    cssGood: "#5ce09e",
    cssDanger: "#ff7b61",
    cssAccent: "#e4b15a",
    cssText: "#e7f0e4",
    cssMuted: "#9cada0",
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    renderer.setClearColor(0x000000, 0);
    return renderer;
  } catch {
    return null;
  }
}

function latLonToVec3(latDeg, lonDeg, radius) {
  const phi = (90 - Number(latDeg || 0)) * (Math.PI / 180);
  const theta = (Number(lonDeg || 0) + 180) * (Math.PI / 180);
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

/* ============================================================================
   1. OBSERVATORY — 3D LIVE MARKET REGIME & LIQUIDITY FIELD
   ============================================================================ */
export function mountMarketRegimeScene(container, data = {}) {
  if (!container) return { dispose() {} };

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

  // Crisp floating numeric HUD overlay (zero box border)
  const toneClass = score <= 38 ? "is-danger" : score >= 62 ? "is-good" : "is-accent";
  const hud = document.createElement("div");
  hud.className = "vi-regime-hud";
  hud.innerHTML =
    '<div class="vi-regime-hud-score">' +
      '<strong class="vi-regime-num ' + toneClass + '" data-lm-key="obs-regime-num">' + Math.round(score) + '</strong>' +
      '<span class="vi-regime-den">/100</span>' +
    '</div>' +
    '<div class="vi-regime-hud-meta">' +
      '<span class="vi-regime-lbl ' + toneClass + '">' + label.replace(/</g, "&lt;") + '</span>' +
      (coins.length
        ? '<span class="vi-regime-breadth"><em class="up">' + upCount + '▲</em><em class="down">' + downCount + '▼</em></span>'
        : '') +
    '</div>';

  // Graceful Canvas2D fallback if WebGL is unavailable
  if (!renderer) {
    const canvas = document.createElement("canvas");
    canvas.className = "vi-three-canvas";
    canvas.width = w * 2;
    canvas.height = h * 2;
    container.append(canvas, hud);
    return { dispose() {} };
  }

  renderer.domElement.className = "vi-three-canvas";
  renderer.domElement.setAttribute("aria-label", "3D Market Breadth Radial Bar Chart");
  container.append(renderer.domElement, hud);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, Math.max(1, w) / Math.max(1, h), 0.1, 40);
  camera.position.set(0, 2.75, 4.85);
  camera.lookAt(0, 0.45, 0);

  const root = new THREE.Group();
  root.position.y = -0.35;
  scene.add(root);

  scene.add(new THREE.AmbientLight(0xdbeafe, 0.85));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
  keyLight.position.set(3.5, 6.2, 4.8);
  scene.add(keyLight);
  const rimLight = new THREE.PointLight(0x38bdf8, 1.0, 18);
  rimLight.position.set(-4.0, 2.2, -3.0);
  scene.add(rimLight);

  let pal = palette();
  const coreColor = () => (score <= 38 ? pal.danger : score >= 62 ? pal.good : pal.accent);

  // Subtle floor radial scale ring + baseline disc
  const baseRingGeo = new THREE.RingGeometry(1.52, 1.62, 64);
  const baseRingMat = new THREE.MeshBasicMaterial({
    color: pal.wire,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.45,
  });
  const baseRing = new THREE.Mesh(baseRingGeo, baseRingMat);
  baseRing.rotation.x = -Math.PI / 2;
  root.add(baseRing);

  const innerRingGeo = new THREE.RingGeometry(0.58, 0.65, 48);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: coreColor(),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.72,
  });
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.01;
  root.add(innerRing);

  // Central Regime Score Pedestal Pillar (height encodes Regime 0-100)
  const coreH = Math.max(0.35, (score / 100) * 1.45);
  const coreGeo = new THREE.CylinderGeometry(0.42, 0.48, coreH, 24);
  const coreMat = new THREE.MeshStandardMaterial({
    color: coreColor(),
    emissive: coreColor(),
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.35,
    transparent: true,
    opacity: 0.88,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.y = coreH / 2;
  root.add(coreMesh);

  // Helper to build crisp CanvasTexture ticker + 24h % sprite label
  const labelTextures = [];
  function makeCoinLabelSprite(sym, chg) {
    const isUp = chg >= 0;
    const canvas = document.createElement("canvas");
    canvas.width = 220;
    canvas.height = 76;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = (document.documentElement.dataset.theme === "light") ? "rgba(250, 247, 239, 0.92)" : "rgba(12, 17, 25, 0.90)";
      ctx.strokeStyle = isUp ? ((document.documentElement.dataset.theme === "light") ? "#147245" : "#34d399") : ((document.documentElement.dataset.theme === "light") ? "#b83227" : "#ff7b61");
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(4, 4, 212, 68, 12);
      ctx.fill();
      ctx.stroke();

      ctx.font = "700 24px 'IBM Plex Mono', ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = (document.documentElement.dataset.theme === "light") ? "#1b2317" : "#f8fafc";
      ctx.fillText(String(sym).slice(0, 6), 110, 31);

      ctx.font = "700 22px 'IBM Plex Mono', ui-monospace, monospace";
      ctx.fillStyle = isUp ? ((document.documentElement.dataset.theme === "light") ? "#147245" : "#5ce09e") : ((document.documentElement.dataset.theme === "light") ? "#b83227" : "#ff7b61");
      ctx.fillText((isUp ? "+" : "") + chg.toFixed(1) + "%", 110, 60);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    labelTextures.push(tex);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const spr = new THREE.Sprite(mat);
    spr.scale.set(0.96, 0.33, 1);
    spr.renderOrder = 8;
    return { spr, mat };
  }

  // Radial 3D Performance Bars for Top Liquid Coins (BTC, ETH, SOL, XMR, BCH, etc.)
  const barGroup = new THREE.Group();
  root.add(barGroup);

  const list = (coins.length
    ? [...coins].sort((a, b) => Math.abs(Number(b.change || 0)) - Math.abs(Number(a.change || 0))).slice(0, 8)
    : [
        { symbol: "BTC", change: -1.0 },
        { symbol: "ETH", change: -1.6 },
        { symbol: "SOL", change: 1.4 },
        { symbol: "XMR", change: 4.5 },
        { symbol: "BCH", change: -3.6 },
        { symbol: "AVAX", change: 0.8 },
      ]);

  const maxAbs = Math.max(2.0, ...list.map((c) => Math.abs(Number(c.change || 0))));
  const barGeo = new THREE.BoxGeometry(0.30, 1, 0.30);
  const barEdgesGeo = new THREE.EdgesGeometry(barGeo);
  const barNodes = [];

  list.forEach((c, idx) => {
    const chg = Number(c.change || 0);
    const isUp = chg >= 0;
    const angle = (idx / Math.max(1, list.length)) * Math.PI * 2 + 0.25;
    const r = 1.56;
    const barH = Math.max(0.28, (Math.abs(chg) / maxAbs) * 1.65);

    const colHex = isUp ? pal.good : pal.danger;
    const mat = new THREE.MeshStandardMaterial({
      color: colHex,
      emissive: colHex,
      emissiveIntensity: 0.32,
      roughness: 0.3,
      metalness: 0.25,
      transparent: true,
      opacity: 0.94,
    });
    const mesh = new THREE.Mesh(barGeo, mat);
    mesh.scale.set(1, barH, 1);
    mesh.position.set(Math.cos(angle) * r, barH / 2, Math.sin(angle) * r);
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28 });
    mesh.add(new THREE.LineSegments(barEdgesGeo, edgeMat));
    barGroup.add(mesh);

    const { spr, mat: sprMat } = makeCoinLabelSprite(c.symbol || "COIN", chg);
    spr.position.set(Math.cos(angle) * r, barH + 0.28, Math.sin(angle) * r);
    barGroup.add(spr);

    barNodes.push({ mesh, mat, edgeMat, spr, sprMat, isUp, symbol: c.symbol || "COIN", chg });
  });

  // Pointer parallax
  let targetPx = 0;
  let targetPy = 0;
  let curPx = 0;
  let curPy = 0;
  const onPointerMove = (e) => {
    const rect = container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    targetPx = ((e.clientX - rect.left) / rect.width - 0.5) * 0.55;
    targetPy = ((e.clientY - rect.top) / rect.height - 0.5) * -0.35;
  };
  const onPointerLeave = () => {
    targetPx = 0;
    targetPy = 0;
  };
  container.addEventListener("pointermove", onPointerMove, { passive: true });
  container.addEventListener("pointerleave", onPointerLeave, { passive: true });

  // Theme reactivity
  const applyTheme = () => {
    pal = palette();
    const cc = coreColor();
    coreMat.color.setHex(cc);
    coreMat.emissive.setHex(cc);
    innerRingMat.color.setHex(cc);
    baseRingMat.color.setHex(pal.wire);
    for (const n of barNodes) {
      const hex = n.isUp ? pal.good : pal.danger;
      n.mat.color.setHex(hex);
      n.mat.emissive.setHex(hex);
    }
  };
  const themeObs = new MutationObserver(applyTheme);
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const ro = new ResizeObserver(() => {
    if (!container.isConnected) return;
    const nw = container.clientWidth || 260;
    const nh = container.clientHeight || 196;
    camera.aspect = Math.max(1, nw) / Math.max(1, nh);
    camera.updateProjectionMatrix();
    renderer.setSize(Math.max(1, nw), Math.max(1, nh), false);
    renderer.render(scene, camera);
  });
  ro.observe(container);

  let raf = 0;
  let disposed = false;
  const reduced = prefersReducedMotion();
  let t = 0;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    activeDisposers.delete(dispose);
    if (raf) cancelAnimationFrame(raf);
    ro.disconnect();
    themeObs.disconnect();
    container.removeEventListener("pointermove", onPointerMove);
    container.removeEventListener("pointerleave", onPointerLeave);
    baseRingGeo.dispose();
    baseRingMat.dispose();
    innerRingGeo.dispose();
    innerRingMat.dispose();
    coreGeo.dispose();
    coreMat.dispose();
    barGeo.dispose();
    barEdgesGeo.dispose();
    for (const tex of labelTextures) tex.dispose();
    for (const n of barNodes) {
      n.mat.dispose();
      n.edgeMat.dispose();
      n.sprMat.dispose();
    }
    renderer.dispose();
  };
  activeDisposers.add(dispose);

  let seenConnected = false;
  const tick = () => {
    if (disposed) return;
    if (container.isConnected) {
      seenConnected = true;
    } else if (seenConnected) {
      dispose();
      return;
    }
    t += reduced ? 0.002 : 0.0075;
    curPx += (targetPx - curPx) * 0.08;
    curPy += (targetPy - curPy) * 0.08;

    barGroup.rotation.y = t * 0.35 + curPx * 0.8;
    root.rotation.x = curPy * 0.25;

    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  renderer.render(scene, camera);
  raf = requestAnimationFrame(tick);

  return { dispose };
}

/* ============================================================================
   2. GLOBAL RADIO MAP — INTERACTIVE 3D THREE.JS BROADCAST GLOBE
   ============================================================================ */
export function mountRadioGlobeScene(container, options = {}) {
  if (!container) return { update() {}, flyTo() {}, setZoom() {}, resetView() {}, dispose() {} };

  let stations = Array.isArray(options.stations) ? options.stations : [];
  let activeStation = options.activeStation || null;
  let countries = Array.isArray(options.countries) ? options.countries : [];
  let playState = options.playState || "idle";
  const onSelectStation = options.onSelectStation;
  const onHoverStation = options.onHoverStation;

  container.replaceChildren();
  const w = container.clientWidth || 640;
  const h = container.clientHeight || 420;
  const renderer = createWebGLRenderer(w, h);

  if (!renderer) {
    // Graceful Canvas2D fallback
    const canvas = document.createElement("canvas");
    canvas.className = "vi-globe-canvas";
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext("2d");
    const pal = palette();
    if (ctx) {
      ctx.scale(2, 2);
      ctx.strokeStyle = pal.cssAccent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.36, 0, Math.PI * 2);
      ctx.stroke();
    }
    container.append(canvas);
    return { update() {}, flyTo() {}, setZoom() {}, resetView() {}, dispose() {} };
  }

  renderer.domElement.className = "vi-globe-canvas";
  renderer.domElement.setAttribute("aria-label", "Interactive 3D Global Radio Broadcast Globe");
  container.append(renderer.domElement);

  const R = 2.0;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, Math.max(1, w) / Math.max(1, h), 0.1, 60);
  let targetCamZ = 5.6;
  camera.position.set(0, 0.25, targetCamZ);
  camera.lookAt(0, 0, 0);

  const globeRoot = new THREE.Group();
  scene.add(globeRoot);

  // Lighting
  const ambient = new THREE.AmbientLight(0xffffff, 0.92);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xffffff, 0.95);
  sun.position.set(5, 3, 5);
  scene.add(sun);
  const backFill = new THREE.DirectionalLight(0x5ce09e, 0.35);
  backFill.position.set(-4, -2, -3);
  scene.add(backFill);

  let pal = palette();

  // Base Globe Sphere
  const sphereGeo = new THREE.SphereGeometry(R, 56, 40);
  const sphereMat = new THREE.MeshStandardMaterial({
    color: pal.globeFill,
    emissive: pal.globeEmissive,
    emissiveIntensity: 0.45,
    roughness: 0.88,
    metalness: 0.08,
  });
  const globeSphere = new THREE.Mesh(sphereGeo, sphereMat);
  globeRoot.add(globeSphere);

  // Atmospheric Fresnel Rim Glow
  const atmoGeo = new THREE.SphereGeometry(R * 1.075, 48, 32);
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(pal.rim) },
      uIntensity: { value: isLightTheme() ? 0.32 : 0.58 },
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
      "uniform float uIntensity;",
      "varying vec3 vNormal;",
      "varying vec3 vViewPos;",
      "void main() {",
      "  float fresnel = pow(1.0 - max(0.0, dot(normalize(vNormal), normalize(vViewPos))), 2.6);",
      "  gl_FragColor = vec4(uColor, fresnel * uIntensity);",
      "}",
    ].join("\n"),
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  globeRoot.add(atmoMesh);

  // Subtle Lat/Lon Graticule
  const gratVerts = [];
  for (let lat = -60; lat <= 60; lat += 30) {
    for (let lon = -180; lon < 180; lon += 6) {
      const a = latLonToVec3(lat, lon, R * 1.003);
      const b = latLonToVec3(lat, lon + 6, R * 1.003);
      gratVerts.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  for (let lon = -180; lon < 180; lon += 30) {
    for (let lat = -84; lat < 84; lat += 6) {
      const a = latLonToVec3(lat, lon, R * 1.003);
      const b = latLonToVec3(lat + 6, lon, R * 1.003);
      gratVerts.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  const gratGeo = new THREE.BufferGeometry();
  gratGeo.setAttribute("position", new THREE.Float32BufferAttribute(gratVerts, 3));
  const gratMat = new THREE.LineBasicMaterial({
    color: pal.graticule,
    transparent: true,
    opacity: 0.38,
  });
  const graticule = new THREE.LineSegments(gratGeo, gratMat);
  globeRoot.add(graticule);

  // Real World Landmasses from atlas-map.js countries
  let landLines = null;
  let landMat = new THREE.LineBasicMaterial({
    color: pal.land,
    transparent: true,
    opacity: isLightTheme() ? 0.65 : 0.82,
  });

  const buildLandmasses = (countryRingsList) => {
    if (landLines) {
      globeRoot.remove(landLines);
      landLines.geometry.dispose();
      landLines = null;
    }
    if (!Array.isArray(countryRingsList) || !countryRingsList.length) return;
    const verts = [];
    for (const rings of countryRingsList) {
      for (const ring of rings) {
        if (!Array.isArray(ring) || ring.length < 2) continue;
        for (let i = 0; i < ring.length - 1; i += 1) {
          const [lon1, lat1] = ring[i];
          const [lon2, lat2] = ring[i + 1];
          if (Math.abs(lon2 - lon1) > 120) continue; // skip antimeridian wrap jump
          const a = latLonToVec3(lat1, lon1, R * 1.006);
          const b = latLonToVec3(lat2, lon2, R * 1.006);
          verts.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
    }
    if (!verts.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    landLines = new THREE.LineSegments(geo, landMat);
    globeRoot.add(landLines);
  };
  buildLandmasses(countries);

  // Station Beacons (InstancedMesh for crisp 60fps rendering & raycasting)
  const beaconGeo = new THREE.SphereGeometry(0.032, 10, 10);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  let beaconMesh = null;
  let renderedStations = [];

  // Active Station Pulse Ring + Vertical Light Pillar
  const activeGroup = new THREE.Group();
  globeRoot.add(activeGroup);

  const pulseRingGeo = new THREE.RingGeometry(0.055, 0.085, 28);
  const pulseRingMat = new THREE.MeshBasicMaterial({
    color: pal.stationActive,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
  });
  const pulseRing = new THREE.Mesh(pulseRingGeo, pulseRingMat);
  activeGroup.add(pulseRing);

  const pillarGeo = new THREE.CylinderGeometry(0.008, 0.018, 0.34, 10);
  const pillarMat = new THREE.MeshBasicMaterial({
    color: pal.stationActive,
    transparent: true,
    opacity: 0.85,
  });
  const pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
  activeGroup.add(pillarMesh);
  activeGroup.visible = false;

  // Animated 3D Great-Circle Signal Arcs
  const arcGroup = new THREE.Group();
  globeRoot.add(arcGroup);
  let arcEntries = [];

  const clearArcs = () => {
    for (const a of arcEntries) {
      arcGroup.remove(a.line);
      arcGroup.remove(a.packet);
      a.line.geometry.dispose();
      a.line.material.dispose();
      a.packet.geometry.dispose();
      a.packet.material.dispose();
    }
    arcEntries = [];
  };

  const buildArcs = () => {
    clearArcs();
    if (!renderedStations.length) return;
    const origin = activeStation || renderedStations[0];
    if (!origin) return;
    const originVec = latLonToVec3(origin.lat, origin.lon, R * 1.015);
    const targets = renderedStations
      .filter((s) => s.id !== origin.id)
      .sort((a, b) => {
        const da = Math.hypot((a.lat - origin.lat), (a.lon - origin.lon));
        const db = Math.hypot((b.lat - origin.lat), (b.lon - origin.lon));
        return Math.abs(da - 65) - Math.abs(db - 65);
      })
      .slice(0, 5);

    const arcHex = activeStation ? pal.arc : pal.arcIdle;
    const pktGeo = new THREE.SphereGeometry(0.024, 8, 8);

    targets.forEach((dst, idx) => {
      const dstVec = latLonToVec3(dst.lat, dst.lon, R * 1.015);
      const mid = originVec.clone().add(dstVec).multiplyScalar(0.5);
      const dist = originVec.distanceTo(dstVec);
      mid.normalize().multiplyScalar(R * (1.16 + Math.min(0.45, dist * 0.14)));
      const curve = new THREE.QuadraticBezierCurve3(originVec, mid, dstVec);
      const pts = curve.getPoints(44);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({
        color: arcHex,
        transparent: true,
        opacity: activeStation ? 0.58 : 0.30,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      const pktMat = new THREE.MeshBasicMaterial({ color: arcHex });
      const packet = new THREE.Mesh(pktGeo.clone(), pktMat);
      arcGroup.add(line, packet);
      arcEntries.push({ line, packet, curve, phase: idx * 0.21 });
    });
    pktGeo.dispose();
  };

  const rebuildStations = () => {
    if (beaconMesh) {
      globeRoot.remove(beaconMesh);
      beaconMesh.dispose();
      beaconMesh = null;
    }
    renderedStations = stations.filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon)));
    if (!renderedStations.length) {
      activeGroup.visible = false;
      clearArcs();
      return;
    }

    beaconMesh = new THREE.InstancedMesh(beaconGeo, beaconMat, renderedStations.length);
    const dummy = new THREE.Object3D();
    const cNormal = new THREE.Color(pal.station);
    const cActive = new THREE.Color(pal.stationActive);

    renderedStations.forEach((st, i) => {
      const isAct = activeStation && st.id === activeStation.id;
      const pos = latLonToVec3(st.lat, st.lon, R * 1.018);
      dummy.position.copy(pos);
      dummy.scale.setScalar(isAct ? 1.65 : 1.0);
      dummy.updateMatrix();
      beaconMesh.setMatrixAt(i, dummy.matrix);
      beaconMesh.setColorAt(i, isAct ? cActive : cNormal);
    });
    beaconMesh.instanceMatrix.needsUpdate = true;
    if (beaconMesh.instanceColor) beaconMesh.instanceColor.needsUpdate = true;
    globeRoot.add(beaconMesh);

    if (activeStation && Number.isFinite(Number(activeStation.lat)) && Number.isFinite(Number(activeStation.lon))) {
      const pos = latLonToVec3(activeStation.lat, activeStation.lon, R * 1.022);
      const normal = pos.clone().normalize();
      pulseRing.position.copy(pos);
      pulseRing.lookAt(pos.clone().add(normal));

      pillarMesh.position.copy(normal.clone().multiplyScalar(R + 0.17));
      pillarMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      activeGroup.visible = true;
    } else {
      activeGroup.visible = false;
    }

    buildArcs();
  };

  // Smooth quaternion fly-to
  let flyTargetQuat = null;
  const flyTo = (lat, lon) => {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return;
    const targetVec = latLonToVec3(lat, lon, 1).normalize();
    const front = new THREE.Vector3(0, 0, 1);
    flyTargetQuat = new THREE.Quaternion().setFromUnitVectors(targetVec, front);
  };

  // Initial orientation toward Europe / Atlantic or active station
  if (activeStation) {
    flyTo(activeStation.lat, activeStation.lon);
    if (flyTargetQuat) globeRoot.quaternion.copy(flyTargetQuat);
    flyTargetQuat = null;
  } else {
    globeRoot.rotation.y = -0.35;
    globeRoot.rotation.x = 0.28;
  }

  rebuildStations();

  // Drag-to-rotate + Click-to-tune + Hover raycasting + Wheel zoom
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
    if (hits.length && hits[0].instanceId != null) {
      return renderedStations[hits[0].instanceId] || null;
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
      const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * 0.0055);
      const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * 0.0055);
      globeRoot.quaternion.premultiply(qY).premultiply(qX);
      velX = dx * 0.0022;
      velY = dy * 0.0022;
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
    targetCamZ = Math.max(3.3, Math.min(7.4, targetCamZ + e.deltaY * 0.0032));
  };

  renderer.domElement.style.cursor = "grab";
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  renderer.domElement.addEventListener("pointerleave", onPointerLeave);
  renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

  // Theme reactivity
  const applyTheme = () => {
    pal = palette();
    sphereMat.color.setHex(pal.globeFill);
    sphereMat.emissive.setHex(pal.globeEmissive);
    atmoMat.uniforms.uColor.value.setHex(pal.rim);
    atmoMat.uniforms.uIntensity.value = isLightTheme() ? 0.32 : 0.58;
    gratMat.color.setHex(pal.graticule);
    landMat.color.setHex(pal.land);
    landMat.opacity = isLightTheme() ? 0.65 : 0.82;
    pulseRingMat.color.setHex(pal.stationActive);
    pillarMat.color.setHex(pal.stationActive);
    rebuildStations();
  };
  const themeObs = new MutationObserver(applyTheme);
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const ro = new ResizeObserver(() => {
    if (!container.isConnected) return;
    const nw = container.clientWidth || 640;
    const nh = container.clientHeight || 420;
    camera.aspect = Math.max(1, nw) / Math.max(1, nh);
    camera.updateProjectionMatrix();
    renderer.setSize(Math.max(1, nw), Math.max(1, nh), false);
    renderer.render(scene, camera);
  });
  ro.observe(container);

  let raf = 0;
  let disposed = false;
  const reduced = prefersReducedMotion();
  let t = 0;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    activeDisposers.delete(dispose);
    if (raf) cancelAnimationFrame(raf);
    ro.disconnect();
    themeObs.disconnect();
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("pointermove", onPointerMove);
    renderer.domElement.removeEventListener("pointerup", onPointerUp);
    renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
    renderer.domElement.removeEventListener("wheel", onWheel);
    clearArcs();
    if (landLines) landLines.geometry.dispose();
    if (beaconMesh) beaconMesh.dispose();
    sphereGeo.dispose();
    sphereMat.dispose();
    atmoGeo.dispose();
    atmoMat.dispose();
    gratGeo.dispose();
    gratMat.dispose();
    landMat.dispose();
    beaconGeo.dispose();
    beaconMat.dispose();
    pulseRingGeo.dispose();
    pulseRingMat.dispose();
    pillarGeo.dispose();
    pillarMat.dispose();
    renderer.dispose();
  };
  activeDisposers.add(dispose);

  let seenConnected = false;
  const tick = () => {
    if (disposed) return;
    if (container.isConnected) {
      seenConnected = true;
    } else if (seenConnected) {
      dispose();
      return;
    }
    t += reduced ? 0.004 : 0.016;

    // Smooth camera zoom
    camera.position.z += (targetCamZ - camera.position.z) * 0.12;

    if (flyTargetQuat) {
      globeRoot.quaternion.slerp(flyTargetQuat, 0.09);
      if (globeRoot.quaternion.angleTo(flyTargetQuat) < 0.008) {
        flyTargetQuat = null;
      }
    } else if (!dragging) {
      if (Math.abs(velX) > 0.0001 || Math.abs(velY) > 0.0001) {
        const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), velX);
        const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), velY);
        globeRoot.quaternion.premultiply(qY).premultiply(qX);
        velX *= 0.92;
        velY *= 0.92;
      } else if (!reduced && performance.now() - userInteractedAt > 2600) {
        const autoSpin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.0014);
        globeRoot.quaternion.premultiply(autoSpin);
      }
    }

    // Active station radar pulse ring
    if (activeGroup.visible) {
      const p = (t * (playState === "playing" ? 0.9 : 0.45)) % 1;
      const s = 1 + p * 2.4;
      pulseRing.scale.setScalar(s);
      pulseRingMat.opacity = (1 - p) * 0.88;
    }

    // Signal arc traveling packets
    for (const a of arcEntries) {
      const u = (t * 0.24 + a.phase) % 1;
      a.curve.getPoint(u, a.packet.position);
    }

    renderer.render(scene, camera);
    if (!reduced) raf = requestAnimationFrame(tick);
  };

  tick();

  return {
    update(next = {}) {
      if (disposed) return;
      const prevActiveId = activeStation?.id;
      if (Array.isArray(next.countries) && next.countries.length && (!countries.length || next.countries !== countries)) {
        countries = next.countries;
        buildLandmasses(countries);
      }
      if (Array.isArray(next.stations)) stations = next.stations;
      if ("activeStation" in next) activeStation = next.activeStation;
      if (next.playState) playState = next.playState;
      rebuildStations();
      if (activeStation && activeStation.id !== prevActiveId) {
        flyTo(activeStation.lat, activeStation.lon);
      }
      if (reduced) renderer.render(scene, camera);
    },
    flyTo,
    setZoom(zoomFactor) {
      const z = Math.max(0.7, Math.min(2.6, Number(zoomFactor) || 1));
      targetCamZ = Math.max(3.3, Math.min(7.4, 5.6 / z));
    },
    resetView() {
      targetCamZ = 5.6;
      if (activeStation) flyTo(activeStation.lat, activeStation.lon);
      else {
        flyTargetQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.28, -0.35, 0));
      }
    },
    dispose,
  };
}
