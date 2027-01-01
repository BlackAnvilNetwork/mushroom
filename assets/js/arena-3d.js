/**
 * Mushroom Global Intelligence — 2.5D Smash Bros Top-10 Relevancy Platform Fighter
 * ("Mycelium Battlefield")
 *
 * Each of the current Top 10 live updates/stories enters the multi-tier 2.5D Smash
 * Battlefield as its own individual Mushroom Warrior fighting for relevancy:
 *   - Base Relevancy  -> HP / Weight Armor
 *   - Cluster Outlets -> Attack Power & Slash Damage
 *   - Poly/Kalshi     -> Arcane Mana Bolts & Crit %
 *   - Outlier / Vel   -> Dash Speed & Knockback Launch
 *   - #1 Apex Leader  -> Golden Crown & High Summit Platform
 *
 * When a story falls from Top-10 relevancy (overtaken by a rising #11+ challenger
 * or defeated in a clash), it is either launched off the platform into a Smash
 * blast-zone KO or slain on stage in a spore burst — and the new challenger drops
 * in from above on a glowing respawn halo!
 */

import { createArenaSession, injectWave, isWithinArenaMaxAge } from "./arena-engine.js";
import { selectAttackVfxStyle, selectMagicImpactVfxStyle, selectMagicVfxStyle } from "./arena-vfx.js";
import { mountSignalMarketStrip } from "./prediction-markets-ui.js";
import { createShareButton } from "./share-studio.js";
import { emitEvent, triggerRecalc } from "./live-motion.js";
import { registerThreeDisposer, unregisterThreeDisposer } from "./three-visuals.js";
import { openCombatLab } from "./combat-lab.js";
import {
  getCharacterProfile,
  SIGNATURE_MOVES_BY_ID,
  generateMove,
  CombatVFXRenderer,
  CombatVFX3D,
  CLASS_KITS,
  UNIVERSAL_KO_MOVE_ID,
  resolveClassArchetype,
  getClassKit,
  getClassMoves,
  selectClassAbility,
  describeClassAbility,
  getMoveStatusEffect,
  STATUS_EFFECT_META,
  isFinisherMove,
  isUltimateFinisherMove,
  getFinisherVfxDurationSec,
  computeFinisherRingOutSchedule,
  FIGHT_STYLES,
  FIGHT_STYLE_IDS,
  CHOREO_EXCHANGES,
  CHOREO_EXCHANGE_IDS,
  resolveFightStyle,
  createChoreographyDirector,
} from "./combat/index.js";

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function prefersReducedMotion() {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function truncate(str, max) {
  const s = String(str || "").trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

const SEG_COLORS = {
  base:     { css: "#7b93b0", label: "Base HP" },
  cluster:  { css: "#38bdf8", label: "ATK Cluster" },
  market:   { css: "#f59e0b", label: "CRIT Poly/Kalshi" },
  surge:    { css: "#34d399", label: "SPD Surge" },
  conquest: { css: "#fde047", label: "KO Crown" },
};

const DESK_META = {
  geopolitics: { css: "#f87171", glow: "rgba(248,113,113,0.45)", short: "GEO",   sprite: "geopolitics", role: "Red-Cap Vanguard" },
  markets:     { css: "#f59e0b", glow: "rgba(245,158,11,0.48)",  short: "MKT",   sprite: "markets",     role: "Gold-Cap Knight" },
  macro:       { css: "#f59e0b", glow: "rgba(245,158,11,0.48)",  short: "MACRO", sprite: "markets",     role: "Gold-Cap Knight" },
  prediction:  { css: "#34d399", glow: "rgba(52,211,153,0.48)",  short: "POLY",  sprite: "prediction",  role: "Emerald-Cap Mystic" },
  tech:        { css: "#38bdf8", glow: "rgba(56,189,248,0.48)",  short: "TECH",  sprite: "cyber",       role: "Sapphire-Cap Ranger" },
  cyber:       { css: "#38bdf8", glow: "rgba(56,189,248,0.48)",  short: "CYBER", sprite: "cyber",       role: "Sapphire-Cap Ranger" },
  hazards:     { css: "#fb923c", glow: "rgba(251,146,60,0.48)",  short: "HAZ",   sprite: "hazards",     role: "Ember-Cap Warden" },
  earth:       { css: "#fb923c", glow: "rgba(251,146,60,0.48)",  short: "EARTH", sprite: "hazards",     role: "Ember-Cap Warden" },
};

// Distinct subtle aura rings per individual Top-10 rank so every update fighter stands apart
const RANK_TINTS = [
  "#fbbf24", "#38bdf8", "#fb7185", "#34d399", "#a78bfa",
  "#f97316", "#22d3ee", "#facc15", "#e879f9", "#60a5fa",
];

function deskInfo(desk) {
  return DESK_META[desk] || DESK_META.geopolitics;
}

function spriteKeyForContender(c, rankIdx = 0) {
  if (c?.marketBacked && (c.marketBonus || 0) >= 12) return "prediction";
  const base = deskInfo(c?.desk).sprite;
  // Subtle variety when many stories share a desk: let high-velocity cyber/tech or market-backed stories show their matching class
  if (base === "geopolitics" && c?.marketBacked) return "prediction";
  if (base === "cyber" && rankIdx % 4 === 3 && (c?.surgeBonus || 0) > 0) return "hazards";
  return base;
}

// ============================================================================
// ============================================================================
// 3D RIBBON CHARACTER FIGHTERS (paladinChampion / rangerHero / arcaneSage)
// The arena stage itself stays the existing 2.5D canvas; each fighter's body is
// rendered by the shared Three.js ribbon engine into a transparent offscreen
// WebGL canvas and composited into the fighter layer, so HUD, cards, badges,
// crowns, VFX and Related Markets UI are untouched. If WebGL or the ribbon
// engine is unavailable, the original WebP warrior sprites are drawn instead.
// ============================================================================
const RIBBON_ARCHETYPES = ["paladinChampion", "rangerHero", "arcaneSage"];
const RIBBON_ARCHETYPE_RULES = [
  ["arcaneSage", /\b(mage|sage|wizard|caster|arcane|oracle|mystic|sorcer|prediction|poly)\b/],
  ["rangerHero", /\b(ranger|scout|archer|rogue|hunter|cyber|tech|ninja)\b/],
  ["paladinChampion", /\b(knight|paladin|tank|warrior|melee|vanguard|warden|guardian|champion|markets|macro|geopolitics)\b/],
];

function ribbonHash(str) {
  let h = 2166136261;
  const s = String(str ?? "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Deterministic: explicit metadata > canonical class/role resolver > varied squad balance.
function pickRibbonArchetype(contender, fighter) {
  const explicit = [contender?.archetype, contender?.ribbonArchetype, contender?.warriorArchetype, contender?.classId]
    .find((v) => RIBBON_ARCHETYPES.includes(v));
  if (explicit) return explicit;
  const resolved = resolveClassArchetype(contender, contender?.id ?? fighter?.id ?? "fighter");
  // If no explicit class was supplied on a generic news story, ensure all 3 classes appear on stage!
  const hasExplicitRole = Boolean(contender?.class || contender?.className || contender?.role || contender?.warriorClass);
  const h = ribbonHash(contender?.id ?? fighter?.id ?? "fighter");
  if (!hasExplicitRole && h % 3 === 0) {
    const idx = RIBBON_ARCHETYPES.indexOf(resolved);
    return RIBBON_ARCHETYPES[(idx + 1 + ((h >>> 4) % 2)) % 3];
  }
  return resolved;
}

// Start fetching Three.js + the ribbon engine the moment this module evaluates (i.e. as soon as
// the observatory loads arena-3d.js), instead of waiting for the arena section to be built.
let ribbonModulesPromise = null;
function probeWebGL() {
  try {
    if (typeof document === "undefined") return false;
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl");
    if (!gl) return false;
    try { gl.getExtension("WEBGL_lose_context")?.loseContext(); } catch {}
    return true;
  } catch {
    return false;
  }
}
const arenaWebGLAvailable = probeWebGL();
function loadRibbonModules() {
  if (!ribbonModulesPromise) {
    ribbonModulesPromise = Promise.all([
      import("../vendor/three.module.min.js"),
      import("../vendor/RoomEnvironment.js").catch(() => null),
      import("./ribbon-engine/index.js"),
    ]);
    // Mark handled so an early failure never surfaces as an unhandled rejection; init() still sees it.
    ribbonModulesPromise.catch(() => {});
  }
  return ribbonModulesPromise;
}
if (arenaWebGLAvailable) loadRibbonModules();

// Alpha-preserving offline HDR Selective Bloom + ACES Filmic post-processing for Battle Arena 3D layer
class ArenaHDRBloomPipeline {
  constructor(THREE, renderer, width, height) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.enabled = true;
    const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
    const rtType = isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const rtOpts = {
      type: rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
    };
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    const hw = Math.max(2, Math.floor(w / 2));
    const hh = Math.max(2, Math.floor(h / 2));
    const qw = Math.max(2, Math.floor(w / 4));
    const qh = Math.max(2, Math.floor(h / 4));

    this.hdrRT = new THREE.WebGLRenderTarget(w, h, { ...rtOpts, depthBuffer: true, stencilBuffer: false });
    this.bloomHalfA = new THREE.WebGLRenderTarget(hw, hh, { ...rtOpts, depthBuffer: false });
    this.bloomHalfB = new THREE.WebGLRenderTarget(hw, hh, { ...rtOpts, depthBuffer: false });
    this.bloomQtrA = new THREE.WebGLRenderTarget(qw, qh, { ...rtOpts, depthBuffer: false });
    this.bloomQtrB = new THREE.WebGLRenderTarget(qw, qh, { ...rtOpts, depthBuffer: false });

    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    this.brightMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: 2.1 }, uKnee: { value: 0.30 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uThreshold;
        uniform float uKnee;
        varying vec2 vUv;
        void main() {
          vec3 col = texture2D(tDiffuse, vUv).rgb;
          float lum = max(col.r, max(col.g, col.b));
          float soft = clamp(lum - uThreshold + uKnee, 0.0, 2.0 * uKnee);
          soft = (soft * soft) / (4.0 * uKnee + 0.0001);
          float contrib = max(soft, lum - uThreshold) / max(lum, 0.0001);
          gl_FragColor = vec4(col * clamp(contrib, 0.0, 2.2), 1.0);
        }
      `,
    });

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / hw, 1 / hh) },
        uDirection: { value: new THREE.Vector2(1, 0) },
      },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexelSize;
        uniform vec2 uDirection;
        varying vec2 vUv;
        void main() {
          vec2 stepUv = uTexelSize * uDirection * 1.45;
          vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
          sum += (texture2D(tDiffuse, vUv + stepUv * 1.0).rgb + texture2D(tDiffuse, vUv - stepUv * 1.0).rgb) * 0.1945946;
          sum += (texture2D(tDiffuse, vUv + stepUv * 2.0).rgb + texture2D(tDiffuse, vUv - stepUv * 2.0).rgb) * 0.1216216;
          sum += (texture2D(tDiffuse, vUv + stepUv * 3.0).rgb + texture2D(tDiffuse, vUv - stepUv * 3.0).rgb) * 0.054054;
          sum += (texture2D(tDiffuse, vUv + stepUv * 4.0).rgb + texture2D(tDiffuse, vUv - stepUv * 4.0).rgb) * 0.016216;
          gl_FragColor = vec4(sum, 1.0);
        }
      `,
    });

    this.compositeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tBloomHalf: { value: null },
        tBloomQtr: { value: null },
        uBloomStrength: { value: 0.13 },
        uExposure: { value: 0.94 },
        uTimeSlow: { value: 0.0 },
      },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        uniform sampler2D tScene;
        uniform sampler2D tBloomHalf;
        uniform sampler2D tBloomQtr;
        uniform float uBloomStrength;
        uniform float uExposure;
        uniform float uTimeSlow;
        varying vec2 vUv;

        vec3 ACESFilm(vec3 x) {
          float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          vec4 base = texture2D(tScene, vUv);
          vec3 b1 = texture2D(tBloomHalf, vUv).rgb;
          vec3 b2 = texture2D(tBloomQtr, vUv).rgb;
          vec3 bloom = (b1 * 0.65 + b2 * 0.55) * uBloomStrength;
          vec3 hdr = base.rgb + bloom;
          if (uTimeSlow > 0.01) {
            float l = dot(hdr, vec3(0.299, 0.587, 0.114));
            hdr = mix(hdr, vec3(l) * vec3(1.10, 0.98, 0.76), uTimeSlow * 0.35);
          }
          vec3 mapped = ACESFilm(hdr * uExposure);
          vec3 srgb = pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2));
          float bloomLum = max(bloom.r, max(bloom.g, bloom.b));
          float outA = clamp(max(base.a, clamp(bloomLum * 0.72, 0.0, 0.92)), 0.0, 1.0);
          gl_FragColor = vec4(srgb, outA);
        }
      `,
    });

    this.quadMesh = new THREE.Mesh(quadGeo, this.compositeMat);
    this.quadScene.add(this.quadMesh);
  }

  render(scene, camera, opts = {}) {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.clear(true, true, true);
      r.render(scene, camera);
      return;
    }
    const prevToneMapping = r.toneMapping;
    r.toneMapping = this.THREE.NoToneMapping;

    r.setRenderTarget(this.hdrRT);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(scene, camera);

    if (opts.skipBloom) {
      // Skip all 5 bright-pass + half/quarter Gaussian blur passes when no HDR VFX exist;
      // keeps NoToneMapping constant so Three.js never recompiles scene shaders on VFX start.
      this.compositeMat.uniforms.tScene.value = this.hdrRT.texture;
      this.compositeMat.uniforms.tBloomHalf.value = this.bloomHalfA.texture;
      this.compositeMat.uniforms.tBloomQtr.value = this.bloomQtrA.texture;
      this.compositeMat.uniforms.uBloomStrength.value = 0.0;
      this.compositeMat.uniforms.uTimeSlow.value = 0.0;
      this.quadMesh.material = this.compositeMat;
      r.setRenderTarget(null);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, true);
      r.render(this.quadScene, this.quadCam);
      r.toneMapping = prevToneMapping;
      return;
    }

    this.brightMat.uniforms.tDiffuse.value = this.hdrRT.texture;
    this.quadMesh.material = this.brightMat;
    r.setRenderTarget(this.bloomHalfA);
    r.render(this.quadScene, this.quadCam);

    this.quadMesh.material = this.blurMat;
    this.blurMat.uniforms.uTexelSize.value.set(1 / this.bloomHalfA.width, 1 / this.bloomHalfA.height);
    this.blurMat.uniforms.tDiffuse.value = this.bloomHalfA.texture;
    this.blurMat.uniforms.uDirection.value.set(1, 0);
    r.setRenderTarget(this.bloomHalfB);
    r.render(this.quadScene, this.quadCam);

    this.blurMat.uniforms.tDiffuse.value = this.bloomHalfB.texture;
    this.blurMat.uniforms.uDirection.value.set(0, 1);
    r.setRenderTarget(this.bloomHalfA);
    r.render(this.quadScene, this.quadCam);

    this.blurMat.uniforms.uTexelSize.value.set(1 / this.bloomQtrA.width, 1 / this.bloomQtrA.height);
    this.blurMat.uniforms.tDiffuse.value = this.bloomHalfA.texture;
    this.blurMat.uniforms.uDirection.value.set(1, 0);
    r.setRenderTarget(this.bloomQtrB);
    r.render(this.quadScene, this.quadCam);

    this.blurMat.uniforms.tDiffuse.value = this.bloomQtrB.texture;
    this.blurMat.uniforms.uDirection.value.set(0, 1);
    r.setRenderTarget(this.bloomQtrA);
    r.render(this.quadScene, this.quadCam);

    this.compositeMat.uniforms.tScene.value = this.hdrRT.texture;
    this.compositeMat.uniforms.tBloomHalf.value = this.bloomHalfA.texture;
    this.compositeMat.uniforms.tBloomQtr.value = this.bloomQtrA.texture;
    this.compositeMat.uniforms.uBloomStrength.value = opts.bloomStrength ?? 0.13;
    this.compositeMat.uniforms.uTimeSlow.value = opts.timeSlow ?? 0;
    this.quadMesh.material = this.compositeMat;
    r.setRenderTarget(null);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(this.quadScene, this.quadCam);

    r.toneMapping = prevToneMapping;
  }

  dispose() {
    for (const rt of [this.hdrRT, this.bloomHalfA, this.bloomHalfB, this.bloomQtrA, this.bloomQtrB]) {
      try { rt?.dispose(); } catch {}
    }
    try { this.brightMat?.dispose(); } catch {}
    try { this.blurMat?.dispose(); } catch {}
    try { this.compositeMat?.dispose(); } catch {}
    try { this.quadMesh?.geometry?.dispose(); } catch {}
  }
}

function createArenaRibbonStage() {
  const VFX_SCALE = 44; // matches average 3D ribbon fighter scale (px / 1.4m)
  // Battle Arena plays ONLY the 3D VFX 4x faster than authored; fighters, movement,
  // attack cadence and damage popups keep their normal timing.
  const ARENA_VFX_TIME_SCALE = 4;
  const stage = {
    status: "loading", // loading | ready | failed | disposed
    THREE: null,
    renderer: null,
    scene: null,
    camera: null,
    materials: null,
    envRT: null,
    vfx3d: null,
    bloomPipeline: null,
    fighterDepthZ: new Map(), // fighterId -> world z
    records: new Map(), // fighterId -> record
    materialLibCreates: 0,
    geometryCacheCreates: 0,
    geometryCache: null,
    sharedMaterials: new Set(),
    geoRefs: new Map(),
    matRefs: new Map(),
    fighterSpawns: 0,
    fighterDisposes: 0,
    multiDraw: false,
    lastCalls: 0,
    lastTriangles: 0,
    cellW: 0,
    cellH: 0,
    lastRenderTs: 0,
    frames: 0,
  };

  const STAGE_SCALE = 1.5; // supersample the shared stage render for crisp blits
  const VIEW_HALF_W = 1.08;
  const VIEW_TOP = 1.78;
  const VIEW_BOTTOM = -0.11;

  async function init() {
    try {
      if (!arenaWebGLAvailable) throw new Error("WebGL unavailable");
      const [THREE, roomMod, ribbon] = await loadRibbonModules();
      if (stage.status === "disposed") return;
      const canvas = document.createElement("canvas");
      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
      // Offscreen layer is supersampled by STAGE_SCALE already; never let Retina/4K DPR multiply fill cost.
      renderer.debug.checkShaderErrors = false;
      renderer.setPixelRatio(Math.min(1, Math.min(window.devicePixelRatio || 1, 1.5)));
      renderer.setSize(STAGE_W * STAGE_SCALE, STAGE_H * STAGE_SCALE, false);
      renderer.setClearColor(0x000000, 0);
      renderer.shadowMap.enabled = false; // grounding uses the existing 2D contact ellipse + rank ring
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      const scene = new THREE.Scene();
      if (roomMod?.RoomEnvironment) {
        try {
          const pmrem = new THREE.PMREMGenerator(renderer);
          const room = new roomMod.RoomEnvironment();
          stage.envRT = pmrem.fromScene(room, 0.04);
          scene.environment = stage.envRT.texture;
          scene.environmentIntensity = 0.6;
          room.dispose?.();
          pmrem.dispose();
        } catch { /* environment optional */ }
      }

      const key = new THREE.DirectionalLight(0xfff4e4, 2.65);
      key.position.set(-2.5, 3.6, 2.7);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 0.5;
      key.shadow.camera.far = 14;
      key.shadow.camera.left = -1.6;
      key.shadow.camera.right = 1.6;
      key.shadow.camera.top = 2.4;
      key.shadow.camera.bottom = -1.2;
      key.shadow.normalBias = 0.018;
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xffdfb8, 0.95);
      fill.position.set(0.8, -1.5, 2.4);
      scene.add(fill);
      const rim = new THREE.DirectionalLight(0x9cb8e8, 2.15);
      rim.position.set(1.6, 2.8, -3.2);
      scene.add(rim);
      scene.add(new THREE.HemisphereLight(0xdbe8ff, 0x4a382a, 0.55));

      // Front orthographic camera in STAGE pixel units: world (x, -y) == stage (x, y); feet land on fighter (x, y).
      const camera = new THREE.OrthographicCamera(0, STAGE_W, 0, -STAGE_H, 1, 6000);
      camera.position.set(0, 0, 3000);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld(true);

      // Soft shadow receiver: only the cast shadow is visible (transparent elsewhere).
      const shadowGeo = new THREE.PlaneGeometry(4, 4);
      const shadowMat = new THREE.ShadowMaterial({ opacity: 0.34 });
      const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
      shadowPlane.name = "arenaRibbonShadowReceiver";
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = 0;
      shadowPlane.receiveShadow = true;
      shadowPlane.visible = false; // 2D contact ellipse + rank ring already ground each fighter
      scene.add(shadowPlane);
      stage.shadowPlane = shadowPlane;

      // ONE shared material library (includes the painterly texture/material sets) for every fighter.
      const createLib = ribbon.createRibbonMaterialLibrary || ribbon.createMaterialLibrary;
      let maxAniso = 4;
      try { maxAniso = renderer.capabilities.getMaxAnisotropy() || 4; } catch {}
      stage.materials = createLib(THREE, {}, { maxAnisotropy: maxAniso });
      stage.materialLibCreates += 1;
      for (const m of stage.materials.all?.() || []) stage.sharedMaterials.add(m);
      if (stage.materials.painterly) {
        for (const m of Object.values(stage.materials.painterly)) if (m && m.isMaterial) stage.sharedMaterials.add(m);
      }
      // Geometry cache is the ribbon engine's module-level deterministic cache (shared by all instances).
      if (typeof ribbon.createRibbonGeometryCache === "function") {
        stage.geometryCache = ribbon.createRibbonGeometryCache();
        stage.geometryCacheCreates += 1;
      } else {
        stage.geometryCache = { stats: ribbon.getGeometryCacheStats, shared: true };
        stage.geometryCacheCreates += 1;
      }

      
      Object.assign(stage, { THREE, renderer, scene, camera, ribbon });
      try { stage.multiDraw = Boolean(renderer.capabilities.isWebGL2 && renderer.extensions.has("WEBGL_multi_draw")); } catch { stage.multiDraw = false; }
      if (stage.multiDraw && typeof ribbon.createArenaDrawBatcher === "function") {
        try { stage.batcher = ribbon.createArenaDrawBatcher(THREE, scene); } catch { stage.batcher = null; }
      }
      stage.cellW = STAGE_W * STAGE_SCALE;
      stage.cellH = STAGE_H * STAGE_SCALE;
      // Mount studio-grade 3D GLSL VFX engine scaled to Battle Arena fighter proportions!
      const mapArenaCoord = (sx, sy, fighterId = null) => {
        const zWorld = fighterId != null && stage.fighterDepthZ.has(fighterId)
          ? stage.fighterDepthZ.get(fighterId) + 52
          : 780;
        return new THREE.Vector3(sx / VFX_SCALE, -sy / VFX_SCALE, zWorld / VFX_SCALE);
      };
      try {
        stage.vfx3d = new CombatVFX3D(THREE, scene, mapArenaCoord, {
          vfxEnabled: true,
          groundPlaneTilt: 0.38,
          arenaMode: true,
          arenaPlatforms: PLATFORMS,
          vfxTimeScale: ARENA_VFX_TIME_SCALE,
          maxTotalLightIntensity: 13.5,
          maxActiveLightColumns: 1,
        });
        stage.vfx3d.root.scale.setScalar(VFX_SCALE);
      } catch (err) {
        console.warn("[arena] CombatVFX3D init failed:", err);
        stage.vfx3d = null;
      }
      try {
        stage.bloomPipeline = new ArenaHDRBloomPipeline(THREE, renderer, stage.cellW, stage.cellH);
      } catch (err) {
        console.warn("[arena] HDRBloomPipeline unavailable, using direct ACES render:", err);
        stage.bloomPipeline = null;
      }
      stage.status = "ready";
    } catch (err) {
      stage.status = "failed";
      stage.error = String(err && err.message || err);
      console.warn("[arena] 3D ribbon fighters unavailable, using sprite fallback:", err);
    }
  }

  function collectResources(root, geos, mats) {
    root.traverse((obj) => {
      if (obj.geometry) geos.add(obj.geometry);
      const m = obj.material;
      if (Array.isArray(m)) { for (const mm of m) if (mm) mats.add(mm); }
      else if (m) mats.add(m);
    });
  }

  function spawn(fighter, archetype) {
    const { THREE, ribbon } = stage;
    const instance = ribbon.createRibbonCharacterInstance(THREE, {
      name: "ArenaFighter_" + archetype,
      materialLibrary: stage.materials,
      bodyConfig: "standard",
      initialAnimation: "idle",
    });
    try { instance.equipment.equipPreset(archetype); } catch (err) { console.warn("[arena] equipPreset failed", archetype, err); }
    // Arena optimization: merge static meshes per rigid bone/animated frame, then batch the
    // remaining per-bone meshes by material into one multi-draw BatchedMesh per material.
    try {
      if (typeof ribbon.optimizeRigForArena === "function") ribbon.optimizeRigForArena(instance);
    if (fighter?.fightStyle?.id && typeof instance.animator?.setFightStyle === "function") {
      try { instance.animator.setFightStyle(fighter.fightStyle.id); } catch {}
    }
    } catch (err) { console.warn("[arena] rig optimization failed", err); }
    const pivot = new THREE.Group(); // facing / KO tilt wrapper (animator owns joints, not root)
    pivot.name = "arenaRibbonPivot";
    pivot.add(instance.root);
    instance.root.traverse((obj) => {
      if (obj.isMesh && obj.name !== "arenaRibbonShadowReceiver") {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    const geos = new Set();
    const mats = new Set();
    collectResources(instance.root, geos, mats);
    for (const g of geos) stage.geoRefs.set(g, (stage.geoRefs.get(g) || 0) + 1);
    for (const m of mats) stage.matRefs.set(m, (stage.matRefs.get(m) || 0) + 1);
    stage.fighterSpawns += 1;
    return {
      id: fighter.id,
      fighter,
      archetype,
      instance,
      pivot,
      geos,
      mats,
      inScene: false,
      loco: null,
      expr: null,
      exprUntil: 0,
      prevAttack: 0,
      prevHit: 0,
      prevAir: false,
      prevVictory: false,
      prevKo: null,
      oneShot: null,
      oneShotUntil: 0,
      facingYaw: fighter.facing >= 0 ? 0.95 : -0.95,
    };
  }

  function release(rec) {
    try { stage.batcher?.removeFighter?.(rec); } catch {}
    if (rec.inScene) { stage.scene.remove(rec.pivot); rec.inScene = false; }
    try { rec.instance.animator?.clearWorldItem?.(); } catch {}
    try { rec.instance.dispose?.(); } catch {}
    for (const g of rec.geos) {
      const n = (stage.geoRefs.get(g) || 1) - 1;
      if (n <= 0) {
        stage.geoRefs.delete(g);
        // Ribbon geometries live in the engine's shared cache; everything else is per-fighter.
        if (!g.userData?.ribbonCached && !isRibbonGeometry(g, rec)) { try { g.dispose(); } catch {} }
      } else stage.geoRefs.set(g, n);
    }
    for (const m of rec.mats) {
      const n = (stage.matRefs.get(m) || 1) - 1;
      if (n <= 0) {
        stage.matRefs.delete(m);
        if (!stage.sharedMaterials.has(m)) { try { m.dispose(); } catch {} }
      } else stage.matRefs.set(m, n);
    }
    rec.fighter.ribbon = null;
    stage.fighterDisposes += 1;
  }

  function isRibbonGeometry(g, rec) {
    let shared = false;
    rec.instance.root.traverse((obj) => {
      if (obj.geometry === g && obj.userData && obj.userData.ribbonId) shared = true;
    });
    return shared;
  }

  // Keep one ribbon character per live fighter; release characters whose fighter left the stage.
  function sync(fighters) {
    if (stage.status !== "ready") return;
    for (const [id, rec] of stage.records) {
      if (fighters.get(id) !== rec.fighter) {
        release(rec);
        stage.records.delete(id);
      }
    }
    for (const f of fighters.values()) {
      if (!stage.records.has(f.id)) {
        const arch = pickRibbonArchetype(f.contender, f);
        const rec = spawn(f, arch);
        f.ribbon = rec;
        f.ribbonArchetype = arch;
        stage.records.set(f.id, rec);
        if (stage.batcher) { try { stage.batcher.addFighter(rec, rec.instance); } catch (err) { console.warn("[arena] batch add failed", err); } }
      }
    }
  }

  function callAnim(animator, preferred, fallbackLegacy) {
    if (typeof animator?.[preferred] === "function") return preferred;
    return typeof animator?.[fallbackLegacy] === "function" ? fallbackLegacy : null;
  }

  function setLoco(rec, name) {
    const a = rec.instance.animator;
    if (rec.loco === name) return;
    rec.loco = name;
    try {
      if (typeof a?.setState === "function") a.setState(name);
      else if (typeof a?.setAnimation === "function") {
        // Legacy abeb11b animator: idle | walk | attack | pickup
        if (name === "walk" || name === "run") a.setAnimation("walk");
        else if (name === "attack" || name === "cast") a.setAnimation("attack");
        else a.setAnimation("idle");
      }
    } catch {}
  }

  function oneShot(rec, name, dur, now) {
    const a = rec.instance.animator;
    rec.oneShot = name;
    rec.oneShotUntil = now + dur;
    try {
      if (typeof a?.triggerOneShot === "function") a.triggerOneShot(name, dur);
      else if (typeof a?.setState === "function") a.setState(name);
      else if (typeof a?.setAnimation === "function" && (name === "attack" || name === "cast")) a.setAnimation("attack");
    } catch {}
  }

  function setExpression(rec, name, now, hold = 0) {
    if (rec.expr === name && !hold) return;
    rec.expr = name;
    rec.exprUntil = hold ? now + hold : 0;
    try { rec.instance.rig?.setExpression?.(name); } catch {}
  }

  function combatOneShotPlaying(rec) {
    const a = rec.instance.animator;
    try {
      if (typeof a?.isOneShotActive === "function" && a.isOneShotActive()) {
        const cur = typeof a.getAnimation === "function" ? a.getAnimation() : rec.oneShot;
        return cur !== "jump" && cur !== "idle" && cur !== "walk" && cur !== "run";
      }
    } catch {}
    return false;
  }

  function driveAnimation(rec, f, dt, now, activeClash) {
    const defeated = Boolean(f.koState);
    const victorious = Boolean(activeClash && activeClash.koTriggered && activeClash.winnerId === f.id && !defeated);
    const attacking = f.attackAnim > 0;
    const hurt = f.hitFlash > 0 || f.hitstun > 0;
    const air = !f.onGround && !defeated;
    const speed = Math.abs(f.vx || 0);

    if (defeated) {
      if (rec.prevKo !== f.koState) {
        rec.prevKo = f.koState;
        oneShot(rec, "hit", 0.6, now);
      }
      setLoco(rec, "hit");
      setExpression(rec, "hurt", now);
    } else if (victorious) {
      if (!rec.prevVictory) {
        rec.prevVictory = true;
        oneShot(rec, "victory", 1.4, now);
      }
      setLoco(rec, "victory");
      setExpression(rec, "happy", now);
    } else {
      rec.prevVictory = false;
      rec.prevKo = null;
      if (f.fightStyle?.id && rec.appliedStyle !== f.fightStyle.id) {
        rec.appliedStyle = f.fightStyle.id;
        try { rec.instance.animator?.setFightStyle?.(f.fightStyle.id); } catch {}
      }
      if (f.choreoAnim && f.choreoAnim.seq !== rec.prevChoreoSeq) {
        rec.prevChoreoSeq = f.choreoAnim.seq;
        oneShot(rec, f.choreoAnim.name, f.choreoAnim.dur || 0.42, now);
        setExpression(rec, f.choreoAnim.expr || "angry", now, (f.choreoAnim.dur || 0.42) + 0.12);
      } else if (attacking && rec.prevAttack <= 0) {
        const cast = f.ribbonAttackKind === "cast" || (rec.archetype === "arcaneSage" && f.ribbonAttackKind !== "melee");
        const styleMoves = f.fightStyle?.basicMoves;
        const pickMove = !cast && styleMoves?.length
          ? styleMoves[(f.vfxSequence || 0) % styleMoves.length]
          : (cast ? "cast" : "attack");
        oneShot(rec, pickMove, 0.44, now);
        setExpression(rec, "angry", now, 0.5);
      } else if (hurt && rec.prevHit <= 0 && !combatOneShotPlaying(rec)) {
        oneShot(rec, f.hitstun > 0.28 ? "hit_heavy" : "hit", 0.38, now);
        setExpression(rec, "hurt", now, 0.45);
      } else if (air && !rec.prevAir && !combatOneShotPlaying(rec)) {
        // Don't let a take-off jump cut an in-progress attack/cast/hit/victory/choreo short.
        oneShot(rec, "jump", 0.5, now);
        setExpression(rec, speed > 200 ? "angry" : "surprised", now, 0.5);
      }
      const oneShotActive = rec.oneShot && now < rec.oneShotUntil && rec.oneShot !== "victory";
      if (oneShotActive && rec.oneShot !== "jump") {
        setLoco(rec, rec.oneShot);
      } else if (air) {
        // "jump" is itself a one-shot in the ribbon animator: never let the airborne locomotion
        // sync restart it or cut an active attack/cast/hit short; just retarget the return loop.
        if (combatOneShotPlaying(rec)) {
          try { rec.instance.animator?.setState?.("idle"); } catch {}
        } else if (!(rec.instance.animator?.isOneShotActive?.() && rec.instance.animator?.getAnimation?.() === "jump")) {
          setLoco(rec, "jump");
        }
      }
      else if (speed > 150) setLoco(rec, "run");
      else if (speed > 18) setLoco(rec, "walk");
      else setLoco(rec, "idle");

      if (rec.expr && rec.expr !== "neutral" && rec.exprUntil && now >= rec.exprUntil) setExpression(rec, "neutral", now);
      else if (!rec.expr) setExpression(rec, "neutral", now);
    }
    rec.prevAttack = attacking ? f.attackAnim : 0;
    rec.prevHit = hurt ? 1 : 0;
    rec.prevAir = air;

    // Smoothly turn toward facing (3/4 view so faces stay readable).
    const targetYaw = (f.facing >= 0 ? 1 : -1) * 0.95;
    rec.facingYaw += (targetYaw - rec.facingYaw) * Math.min(1, dt * 12);
    rec.pivot.rotation.y = rec.facingYaw;

    // Defeat: finisher impact shudder, dramatic 3D tumbling ring-out spin, or graceful collapse.
    let tiltZ = 0;
    let tiltX = 0;
    if (f.koState === "finisher_hold") {
      const holdP = Math.min(1, f.koTimer / Math.max(0.15, f.finisherHoldDuration || 1.1));
      const shudder = Math.sin(f.koTimer * 48) * (0.14 + holdP * 0.16);
      tiltZ = (f.facing >= 0 ? -1 : 1) * (0.34 + holdP * 0.22) + shudder;
      tiltX = -0.12 - holdP * 0.14;
    } else if (f.koState === "slain") {
      tiltZ = (f.facing >= 0 ? 1 : -1) * Math.min(1, f.koTimer / 0.5) * 1.3;
    } else if (f.koState === "launched") {
      const spinDir = f.launchSpinDir || (f.vx >= 0 ? 1 : -1);
      tiltZ = -spinDir * f.koTimer * 11.5;
      tiltX = f.koTimer * 5.2;
    } else if (isRingSmashState(f.koState)) {
      const sm = f.smash;
      if (sm) {
        if (f.koState === "smash_fly") {
          // Rapid chaotic tumble that accelerates toward the viewer.
          const t = f.koTimer;
          tiltZ = sm.spinDir * (t * 9 + t * t * 26);
          tiltX = t * t * 30 * sm.spinDir;
          rec.pivot.rotation.y = rec.facingYaw + sm.spinDir * t * 7;
        } else {
          // Pressed flat against the glass at a funny dramatic angle.
          const drag = f.koState === "smash_slide" ? Math.min(1, f.koTimer / RING_SMASH_SLIDE_SEC) : 0;
          tiltZ = sm.roll + Math.sin(sm.phaseT * 41) * (f.koState === "smash_splat" ? 0.025 : 0.012) + sm.rollSign * drag * 0.16;
          tiltX = 0.06 + drag * 0.10;
          rec.pivot.rotation.y = 0; // face the viewer head-on while splatted
        }
      }
    } else if (f.hitstun > 0.3) {
      tiltZ = (f.facing >= 0 ? 1 : -1) * (-0.16 * Math.min(1, f.hitstun));
    }
    rec.pivot.rotation.z = tiltZ;
    rec.pivot.rotation.x = tiltX;

    const animDt = (f.localHitstop || 0) > 0 ? dt * 0.06 : dt;
    try { rec.instance.animator?.update?.(animDt); } catch {}
  }

  function triggerChoreoVfx(ev, fA, fB) {
    if (stage.status !== "ready" || !stage.vfx3d || !ev) return;
    const runtimeFighters = new Map();
    if (fA) {
      runtimeFighters.set(fA.id, {
        id: fA.id, side: "A", characterId: fA.archetypeId || "paladinChampion",
        x: fA.x, y: fA.y, facing: fA.facing || 1, element: ev.element || fA.combatElement || "physical",
      });
    }
    if (fB) {
      runtimeFighters.set(fB.id, {
        id: fB.id, side: "B", characterId: fB.archetypeId || "paladinChampion",
        x: fB.x, y: fB.y, facing: fB.facing || -1, element: ev.element || fB.combatElement || "physical",
      });
    }
    try {
      stage.vfx3d.handleEvent(ev, { fighters: runtimeFighters });
    } catch {}
  }

  function triggerAbilityVfx(attacker, target, ability, allFighters, opts = {}) {
    if (stage.status !== "ready" || !stage.vfx3d || !attacker || !ability?.move) return;
    const runtimeFighters = new Map();
    const attackerSide = "A";
    runtimeFighters.set(attacker.id, {
      id: attacker.id,
      side: attackerSide,
      characterId: attacker.archetypeId || attacker.ribbonArchetype || "paladinChampion",
      x: attacker.x,
      y: attacker.y,
      facing: attacker.facing || 1,
      element: ability.element || "physical",
      activeMove: { move: ability.move },
    });
    if (target && target.id !== attacker.id) {
      runtimeFighters.set(target.id, {
        id: target.id,
        side: "B",
        characterId: target.archetypeId || target.ribbonArchetype || "paladinChampion",
        x: target.x,
        y: target.y,
        facing: target.facing || -1,
        element: target.combatElement || "physical",
      });
    }
    // Include nearby enemies for multi-target chain_lightning / gravity_well!
    if (allFighters && typeof allFighters.values === "function") {
      let extra = 0;
      for (const f of allFighters.values()) {
        if (!f || f.koState || f.id === attacker.id || f.id === target?.id) continue;
        if (Math.hypot(f.x - (target?.x ?? attacker.x), f.y - (target?.y ?? attacker.y)) <= 240 && extra < 3) {
          runtimeFighters.set(f.id, {
            id: f.id,
            side: "B",
            characterId: f.archetypeId || f.ribbonArchetype || "paladinChampion",
            x: f.x,
            y: f.y,
            facing: f.facing || -1,
            element: f.combatElement || "physical",
          });
          extra += 1;
        }
      }
    }
    const rt = { fighters: runtimeFighters };

    if (opts.isFinishingKo && !opts.deferDefeatVfx) {
      stage.vfx3d.handleEvent({
        type: "defeat",
        fighterId: target ? target.id : attacker.id,
        element: ability.element || "divine",
      }, rt);
    }

    if (ability.moveId === "blink_step" && opts.fromX != null) {
      stage.vfx3d.handleEvent({
        type: "teleport",
        fighterId: attacker.id,
        fromX: opts.fromX,
        fromY: opts.fromY ?? attacker.y,
        toX: attacker.x,
        toY: attacker.y,
      }, rt);
      return;
    }

    if (ability.moveId === "perfect_parry") {
      stage.vfx3d.handleEvent({
        type: "perfectParry",
        fighterId: attacker.id,
        x: attacker.x,
        y: attacker.y,
      }, rt);
      return;
    }

    if (ability.isHeal) {
      stage.vfx3d.handleEvent({
        type: "heal",
        fighterId: attacker.id,
        element: "mycelium",
      }, rt);
      return;
    }

    stage.vfx3d.handleEvent({
      type: "moveStart",
      fighterId: attacker.id,
      element: ability.element || "physical",
    }, rt);
    stage.vfx3d.handleEvent({
      type: "phaseChange",
      phase: "execution",
      fighterId: attacker.id,
      element: ability.element || "physical",
    }, rt);
    if (target && (!opts.isFinishingKo || opts.deferDefeatVfx)) {
      stage.vfx3d.handleEvent({
        type: "hit",
        fighterId: attacker.id,
        targetId: target.id,
        x: target.x,
        y: target.y,
        element: ability.element || "physical",
        damage: opts.damage || 22,
      }, rt);
    }
  }

  function clearVfx() {
    try { stage.vfx3d?.clear(); } catch {}
  }

  // ONE WebGL render for the whole stage per paint (fighters depth-sorted by stage y).
  function renderAll(sortedFighters, dt = 1 / 60) {
    const { renderer, scene, camera } = stage;
    let depth = 0;
    stage.fighterDepthZ.clear();
    for (const f of sortedFighters) {
      const rec = stage.records.get(f.id);
      if (!rec || rec.fighter !== f) continue;
      if (!rec.inScene) { scene.add(rec.pivot); rec.inScene = true; }
      const isChamp = f.rank === 1;
      const rankScale = isChamp ? 1.12 : (f.rank <= 3 ? 0.96 : 0.84);
      const size = Math.round(78 * rankScale);
      const px = size * 0.80; // character height in stage px
      const sc = px / 1.40;
      const bob = f.onGround && !f.koState ? Math.abs(Math.sin(f.walkPhase)) * 4.2 : 0;
      const lunge = f.attackAnim > 0 ? f.facing * Math.sin(clamp(f.attackAnim / 0.28, 0, 1) * Math.PI) * 12 : 0;
      const zPos = depth * 120;
      let holdJitterX = 0;
      let holdJitterY = 0;
      if (f.koState === "finisher_hold") {
        const holdP = Math.min(1, f.koTimer / Math.max(0.15, f.finisherHoldDuration || 1.1));
        const amp = 2.8 + holdP * 5.2;
        holdJitterX = Math.sin(f.koTimer * 68) * amp;
        holdJitterY = Math.cos(f.koTimer * 54) * (amp * 0.65);
      }
      if (f.smash && isRingSmashState(f.koState)) {
        const sm = f.smash;
        rec.pivot.scale.set(sc * sm.sx, sc * sm.sy, sc * sm.sz);
        // Pulled toward the camera (ortho: size comes from scale) but kept far inside the near plane.
        rec.pivot.position.set(f.x + sm.jx, -(f.y + sm.jy), sm.z);
        stage.fighterDepthZ.set(f.id, sm.z);
        depth += 1;
        rec.drawn = true;
        continue;
      }
      rec.pivot.scale.setScalar(sc);
      rec.pivot.position.set(f.x + lunge + holdJitterX, -(f.y - bob + holdJitterY), zPos);
      stage.fighterDepthZ.set(f.id, zPos);
      depth += 1;
      rec.drawn = true;
    }
    for (const rec of stage.records.values()) {
      if (rec.inScene && !rec.drawn) { scene.remove(rec.pivot); rec.inScene = false; }
      rec.drawn = false;
    }
    if (stage.vfx3d) stage.vfx3d.update(dt);
    if (stage.batcher) stage.batcher.update();
    renderer.setViewport(0, 0, stage.cellW, stage.cellH);
    if (stage.bloomPipeline) {
      const vfx = stage.vfx3d;
      const timeSlow = vfx?.mood?.timeSlowTint || 0;
      const hasBloom = Boolean(
        vfx && (
          vfx.effects.length > 0 ||
          vfx.particles.length > 0 ||
          vfx.weaponTrails.size > 0 ||
          timeSlow > 0.01
        )
      );
      stage.bloomPipeline.render(scene, camera, {
        bloomStrength: 0.13,
        timeSlow,
        skipBloom: !hasBloom,
      });
    } else {
      renderer.clear(true, true, true);
      renderer.render(scene, camera);
    }
    stage.lastCalls = renderer.info.render.calls;
    stage.lastTriangles = renderer.info.render.triangles;
  }

  function dispose() {
    if (stage.status === "disposed") return;
    for (const rec of stage.records.values()) release(rec);
    stage.records.clear();
    try { stage.vfx3d?.dispose?.(); } catch {}
    stage.vfx3d = null;
    try { stage.bloomPipeline?.dispose?.(); } catch {}
    stage.bloomPipeline = null;
    try { stage.batcher?.dispose?.(); } catch {}
    stage.batcher = null;
    stage.status = "disposed";
    try { stage.shadowPlane?.geometry?.dispose(); stage.shadowPlane?.material?.dispose(); } catch {}
    try { stage.envRT?.dispose?.(); } catch {}
    try { stage.materials?.dispose?.(); } catch {}
    try { stage.renderer?.dispose?.(); stage.renderer?.forceContextLoss?.(); } catch {}
  }

  // Read-only diagnostics handle for automated verification (renderer stats, fighter records).
  try { if (typeof window !== "undefined") window.__arenaRibbonStage = stage; } catch {}
  stage.init = init;
  // Boot perf: building the 3D ribbon stage (WebGL renderer, PMREM env, painterly
  // texture bake, shader compiles) takes seconds of main-thread time. Start it only
  // after the 2D oil-rig platforms have been painted, so the stage is visible
  // immediately instead of sitting behind the placeholder while 3D warms up.
  const startInit = () => {
    if (stage.status !== "loading" || stage.initStarted) return;
    stage.initStarted = true;
    init();
  };
  stage.startInit = startInit;
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(startInit, 0)));
  } else {
    setTimeout(startInit, 0);
  }
  // Safety net: never leave the 3D layer unstarted (e.g. a background tab with no rAF).
  setTimeout(startInit, 1500);
  stage.sync = sync;
  stage.driveAnimation = driveAnimation;
  stage.triggerAbilityVfx = triggerAbilityVfx;
  stage.triggerChoreoVfx = triggerChoreoVfx;
  stage.clearVfx = clearVfx;
  stage.renderAll = renderAll;
  stage.dispose = dispose;
  return stage;
}

// SHARED SPRITE CACHE (5 custom transparent WebP Mushroom Warrior class skins)
// ============================================================================
const SPRITE_FILES = {
  geopolitics: "assets/img/warriors/warrior-geopolitics.webp",
  markets:     "assets/img/warriors/warrior-markets.webp",
  prediction:  "assets/img/warriors/warrior-prediction.webp",
  cyber:       "assets/img/warriors/warrior-cyber.webp",
  hazards:     "assets/img/warriors/warrior-hazards.webp",
};

// Inline SVG roster glyphs (no network request) used for the Top 10 roster strip while the 3D
// fighters are active; the legacy WebP portraits are only swapped in on sprite fallback.
function rosterGlyph(body, accent) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 34 34">'
    + '<circle cx="17" cy="17" r="15" fill="' + accent + '" fill-opacity="0.16"/>' + body + '</svg>';
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
const ROSTER_GLYPHS = {
  geopolitics: rosterGlyph('<path d="M17 6l8 3v6c0 5.5-3.4 9.6-8 11-4.6-1.4-8-5.5-8-11V9z" fill="#cbd5e1" stroke="#64748b" stroke-width="1.4"/><path d="M17 9v14" stroke="#64748b" stroke-width="1.4"/>', "#94a3b8"),
  markets:     rosterGlyph('<rect x="9" y="17" width="4" height="8" rx="1" fill="#34d399"/><rect x="15" y="12" width="4" height="13" rx="1" fill="#6ee7b7"/><rect x="21" y="8" width="4" height="17" rx="1" fill="#a7f3d0"/>', "#34d399"),
  prediction:  rosterGlyph('<circle cx="17" cy="17" r="8.5" fill="none" stroke="#c4b5fd" stroke-width="2"/><circle cx="17" cy="17" r="3" fill="#a78bfa"/><path d="M17 5v4M17 25v4M5 17h4M25 17h4" stroke="#c4b5fd" stroke-width="2" stroke-linecap="round"/>', "#a78bfa"),
  cyber:       rosterGlyph('<path d="M8 22c0-6 4-10 9-10s9 4 9 10" fill="#22d3ee" fill-opacity="0.85"/><path d="M6 22h22" stroke="#67e8f9" stroke-width="2.2" stroke-linecap="round"/><path d="M17 12v10" stroke="#0e7490" stroke-width="1.4"/>', "#22d3ee"),
  hazards:     rosterGlyph('<path d="M17 6l11 19H6z" fill="#fb923c" fill-opacity="0.9"/><path d="M17 13v6" stroke="#431407" stroke-width="2.2" stroke-linecap="round"/><circle cx="17" cy="22" r="1.3" fill="#431407"/>', "#fb923c"),
};

const spriteCache = {};
let spritesRequested = false;
// Legacy WebP warrior sprites are a FALLBACK ONLY: they are requested lazily, and only when
// WebGL is unavailable or the Three.js / ribbon-engine load actually fails. On a normal WebGL
// load no warrior .webp is ever requested (the roster strip uses inline SVG glyphs instead).
function ensureSpritesLoaded() {
  spritesRequested = true;
  for (const [key, src] of Object.entries(SPRITE_FILES)) {
    if (spriteCache[key]) continue;
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    spriteCache[key] = img;
  }
  return spriteCache;
}

function computeSegments(c) {
  const base = Math.max(20, Number(c?.basePower || 50));
  let cluster = 0;
  let market = 0;
  let surge = 0;
  for (const ev of c?.unlockedEvidence || []) {
    const b = Number(ev.bonus || 0);
    if (ev.id === "cluster" || ev.id === "convergence") cluster += b;
    else if (ev.id === "market") market += b;
    else surge += b;
  }
  const conquest = Math.max(0, Number(c?.conquestBonus || 0));
  return { base, cluster, market, surge, conquest };
}

function computeFighterStats(c) {
  const segs = computeSegments(c);
  const pwr = Math.max(30, Number(c?.effectivePower || c?.power || segs.base));
  const maxHp = Math.round(90 + segs.base * 0.85 + segs.conquest * 0.6);
  const atk = Math.round(14 + segs.cluster * 0.85 + segs.base * 0.14 + segs.conquest * 0.35);
  const critPct = clamp(Math.round(8 + segs.market * 1.45 + (c?.marketBacked ? 10 : 0)), 8, 65);
  const spd = Math.round(160 + segs.surge * 3.2 + (c?.level || 1) * 10);
  const knockback = 1.0 + (pwr - 60) / 140;
  return { segs, pwr, maxHp, atk, critPct, spd, knockback };
}

function compactStatPill(c) {
  if (c?.marketSummary) return truncate(c.marketSummary, 16);
  const cnt = Number(c?.corroborationCount || 0);
  if (cnt > 1) return "×" + cnt + " sources";
  if (Array.isArray(c?.evidenceChips) && c.evidenceChips.length) {
    return truncate(c.evidenceChips[0], 16);
  }
  return (c?.effectivePower || 0) + " REL";
}

function extractLiveMetricText(c) {
  if (c?.marketSummary) {
    const cl = (c.evidenceChips || []).find((ch) => /outlet|source/i.test(ch));
    return cl ? cl + " · " + c.marketSummary : c.marketSummary;
  }
  if (Array.isArray(c?.evidenceChips) && c.evidenceChips.length) {
    return c.evidenceChips.slice(0, 2).join(" · ");
  }
  return c?.source || "Live Update";
}

function buildTieBreakFactor(winner, loser) {
  if (winner?.marketBacked && !loser?.marketBacked) return "TIE-BREAK · Poly/Kalshi backed";
  const wc = Number(winner?.corroborationCount || 0);
  const lc = Number(loser?.corroborationCount || 0);
  if (wc > lc) return "TIE-BREAK · " + wc + " outlets vs " + lc;
  const we = (winner?.unlockedEvidence || []).length;
  const le = (loser?.unlockedEvidence || []).length;
  if (we > le) return "TIE-BREAK · " + we + " evidence buffs vs " + le;
  return "TIE-BREAK · Higher signal relevancy";
}

function buildEdgeTag(entry) {
  const preDiff = Math.max(0, Number(entry?.winnerPowerBefore ?? entry?.winnerPower ?? 0) - Number(entry?.loserPower ?? 0));
  if (preDiff <= 0) return buildTieBreakFactor(entry?.winner, entry?.loser);
  const chips = (entry?.winner?.evidenceChips || []).slice(0, 2);
  return chips.length ? "+" + preDiff + " REL EDGE · " + chips.join(" + ") : "+" + preDiff + " REL EDGE";
}

function buildClashVerdict(entry) {
  if (!entry) return "";
  const preW = Number(entry.winnerPowerBefore ?? entry.winnerPower ?? 0);
  const lPwr = Number(entry.loserPower ?? 0);
  const preDiff = Math.max(0, preW - lPwr);
  if (preDiff <= 0) {
    return buildTieBreakFactor(entry.winner, entry.loser) + " (" + preW + " vs " + lPwr + " REL)";
  }
  if (entry.reason) return entry.reason + " · " + preW + " vs " + lPwr + " REL";
  return buildEdgeTag(entry) + " · " + preW + " vs " + lPwr + " REL";
}

// ============================================================================
// MODULE-LEVEL PERSISTED SESSION (survives background 1-min live feed sweeps!)
// ============================================================================
const persistedSessions = new Map();
let persistedDeskFilter = "all";
let persistedAutoBattle = true;
let persistedSelectedId = null;

// ============================================================================
// SMASH BROS "MYCELIUM BATTLEFIELD" STAGE GEOMETRY (Logical 960 x 520)
// Wide multi-tier layout so all 10 individual update warriors have room to fight!
// ============================================================================
const STAGE_W = 960;
const STAGE_H = 520;
const GRAVITY = 1320;

// ---------------------------------------------------------------------------
// RING SMASH KO (rare Smash-style Screen KO): the KO'd warrior is hurled straight
// at the viewer, splats against an imaginary glass wall in front of the camera,
// clings for a beat, then slides down off the bottom of the screen.
// ---------------------------------------------------------------------------
export const RING_SMASH_CHANCE = 0.20;
export const RING_SMASH_DRAMATIC_CHANCE = 0.28; // lethal finishers / crits
export const RING_SMASH_FLY_SEC = 0.38;
export const RING_SMASH_SPLAT_SEC = 0.62;
export const RING_SMASH_SLIDE_SEC = 1.12;
export const RING_SMASH_SLIDE_CREEP_SEC = 0.3;
export const RING_SMASH_TOTAL_SEC = RING_SMASH_FLY_SEC + RING_SMASH_SPLAT_SEC + RING_SMASH_SLIDE_SEC;
const RING_SMASH_STATES = new Set(["smash_fly", "smash_splat", "smash_slide"]);
export function isRingSmashState(state) {
  return RING_SMASH_STATES.has(state);
}
export function rollRingSmash(dramatic = false, rng = Math.random) {
  return rng() < (dramatic ? RING_SMASH_DRAMATIC_CHANCE : RING_SMASH_CHANCE);
}
// Slide progress 0..1: slow squeaky creep for the first ~0.3s, then gravity acceleration.
export function ringSmashSlideProgress(t, dur = RING_SMASH_SLIDE_SEC) {
  const creep = RING_SMASH_SLIDE_CREEP_SEC;
  const creepShare = 0.035;
  if (t <= 0) return 0;
  if (t < creep) {
    const u = t / creep;
    return creepShare * u * u;
  }
  // Continue from the creep's exit speed and accelerate under gravity to reach 1 at dur.
  const span = Math.max(0.05, dur - creep);
  const v0 = (2 * creepShare) / creep;
  const tau = Math.min(span, t - creep);
  const g = (2 * (1 - creepShare - v0 * span)) / (span * span);
  return Math.min(1, creepShare + v0 * tau + 0.5 * g * tau * tau);
}
const TOP_N = 10;

// 5 fightable oil-rig deck surfaces mapped cleanly onto 960 x 520 logical stage space:
// 1. Stepped top deck: flat left (28%-43%, y 31%) -> ramp (43%-48.5%) -> upper roof (48.5%-94%, y 24%)
// 2. Mid-right main deck: flat (51%-92.5%, y 51.5%)
// 3. Lower-right deck above waterline: flat (58%-88%, y 75.5%)
// 4. Small mid-left protruding ledge: flat (23%-32.5%, y 62.5%)
// 5. Far bottom-left low waterline deck: flat (4.5%-27%, y 77.5%)
export const PLATFORMS = [
  {
    id: "top_deck",
    x: 269, y: 125, w: 633, h: 18,
    solid: false, tier: "apex",
    segments: [
      { x0: 269, y0: 161, x1: 413, y1: 161 },
      { x0: 413, y0: 161, x1: 466, y1: 125 },
      { x0: 466, y0: 125, x1: 902, y1: 125 },
    ],
  },
  { id: "mid_right",   x: 490, y: 268, w: 398, h: 16, solid: false, tier: "mid" },
  { id: "lower_right", x: 557, y: 393, w: 288, h: 24, solid: true,  tier: "main" },
  { id: "mid_left",    x: 221, y: 325, w: 91,  h: 14, solid: false, tier: "mid" },
  { id: "lower_left",  x: 43,  y: 403, w: 216, h: 24, solid: true,  tier: "main" },
];

export function getPlatformSurfaceY(p, sx) {
  if (Array.isArray(p?.segments) && p.segments.length) {
    for (const seg of p.segments) {
      if (sx >= seg.x0 && sx <= seg.x1) {
        const span = seg.x1 - seg.x0;
        if (span <= 0.001) return seg.y0;
        return seg.y0 + (seg.y1 - seg.y0) * ((sx - seg.x0) / span);
      }
    }
    const first = p.segments[0];
    const last = p.segments[p.segments.length - 1];
    return sx < first.x0 ? first.y0 : last.y1;
  }
  return p.y;
}

function findPlatformAt(sx, sy, tol = 14) {
  for (const p of PLATFORMS) {
    if (sx >= p.x + 4 && sx <= p.x + p.w - 4) {
      const py = getPlatformSurfaceY(p, sx);
      if (Math.abs(sy - py) <= tol) return p;
    }
  }
  return null;
}

// 10 well-spaced starting positions across all 5 fightable decks
const SPAWN_SLOTS = [
  { x: 685, y: 125, plat: "top_deck" },     // #1 Apex Summit Roof
  { x: 815, y: 125, plat: "top_deck" },     // #2 Upper Roof Right
  { x: 342, y: 161, plat: "top_deck" },     // #3 Left Upper Deck
  { x: 565, y: 268, plat: "mid_right" },    // #4 Mid-Right Deck Left
  { x: 785, y: 268, plat: "mid_right" },    // #5 Mid-Right Deck Right
  { x: 266, y: 325, plat: "mid_left" },     // #6 Mid-Left Catwalk Ledge
  { x: 632, y: 393, plat: "lower_right" },  // #7 Lower-Right Deck Left
  { x: 772, y: 393, plat: "lower_right" },  // #8 Lower-Right Deck Right
  { x: 205, y: 403, plat: "lower_left" },   // #9 Lower-Left Waterline Inner
  { x: 105, y: 403, plat: "lower_left" },   // #10 Lower-Left Waterline Outer
];

// ---------------------------------------------------------------------------
// Arena roster snapshot cache (localStorage).
// The static seed snapshot can be days old, and the arena only admits signals
// <= 36h old, so a cold boot otherwise shows empty platforms until the live
// sweep lands (~90s). We persist the lightweight set of fresh signals that fed
// the arena so the next load / refresh spawns the fighters on the first frame,
// then seamlessly swaps in fresh network data when it arrives.
// ---------------------------------------------------------------------------
const ARENA_ROSTER_CACHE_KEY = "mushroom.arenaRoster.v1";
const ARENA_ROSTER_CACHE_MAX = 140;
const ARENA_ROSTER_SIGNAL_FIELDS = [
  "id", "title", "summary", "soundByte", "category", "categoryId", "source", "sourceId", "kind",
  "url", "timestamp", "publishedAt", "published", "date", "score", "metrics", "tags", "place",
  "country", "lat", "lon", "image", "authors", "entities",
];

function compactArenaSignal(sig) {
  const out = {};
  for (const k of ARENA_ROSTER_SIGNAL_FIELDS) {
    const v = sig?.[k];
    if (v === undefined || v === null) continue;
    if (typeof v === "string" && v.length > 320) out[k] = v.slice(0, 320);
    else out[k] = v;
  }
  return out;
}

function countFreshArenaSignals(list, nowMs = Date.now()) {
  if (!Array.isArray(list)) return 0;
  let n = 0;
  for (const sig of list) if (sig && isWithinArenaMaxAge(sig, nowMs)) n += 1;
  return n;
}

export function readArenaRosterCache(nowMs = Date.now()) {
  try {
    const raw = localStorage.getItem(ARENA_ROSTER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.signals) ? parsed.signals : null;
    if (!list || !list.length) return null;
    const fresh = list.filter((sig) => sig && isWithinArenaMaxAge(sig, nowMs));
    return fresh.length ? fresh : null;
  } catch {
    return null;
  }
}

export function writeArenaRosterCache(signals, contenders = [], nowMs = Date.now()) {
  try {
    if (!Array.isArray(signals) || !signals.length) return false;
    const fresh = signals.filter((sig) => sig && sig.id && isWithinArenaMaxAge(sig, nowMs));
    if (fresh.length < 2) return false;
    // Keep the signals behind the current contenders first, then the freshest others.
    const wanted = new Set();
    for (const c of contenders || []) {
      const sid = c?.signal?.id || c?.id;
      if (sid) wanted.add(String(sid));
    }
    const primary = [];
    const rest = [];
    for (const sig of fresh) (wanted.has(String(sig.id)) ? primary : rest).push(sig);
    rest.sort((a, b) => (Date.parse(b.timestamp || b.publishedAt || 0) || 0) - (Date.parse(a.timestamp || a.publishedAt || 0) || 0));
    const picked = primary.concat(rest).slice(0, ARENA_ROSTER_CACHE_MAX).map(compactArenaSignal);
    localStorage.setItem(ARENA_ROSTER_CACHE_KEY, JSON.stringify({ savedAt: nowMs, signals: picked }));
    return true;
  } catch {
    return false;
  }
}

function chooseArenaBootSignals(signals, nowMs) {
  const list = Array.isArray(signals) ? signals : [];
  if (countFreshArenaSignals(list, nowMs) >= 2) return list;
  const cached = readArenaRosterCache(nowMs);
  if (cached && cached.length) {
    // Merge: cached fresh roster first, then current signals (dedupe by id).
    const seen = new Set(cached.map((s) => String(s.id)));
    return cached.concat(list.filter((s) => s && !seen.has(String(s.id))));
  }
  return list;
}

export function renderAttentionArenaSection({
  signals: incomingSignals = [],
  clusters = [],
  marketIndex = null,
  getSignalMarketMatch = null,
  nowMs = Date.now(),
  onInspectSignal = null,
} = {}) {
  let signals = incomingSignals;
  const ribbonStage = createArenaRibbonStage();
  const sprites = arenaWebGLAvailable && ribbonStage.status !== "failed" ? spriteCache : ensureSpritesLoaded();
  const legacySpriteFallback = () => {
    if (ribbonStage.status !== "failed") return false;
    if (!spritesRequested) ensureSpritesLoaded();
    return true;
  };
  let ribbonLastTs = 0;
  let ribbonRevealStart = 0;

  let deskFilter = persistedDeskFilter;
  let autoBattle = persistedAutoBattle;

  // Deep contender pool: 10 on stage + up to 18 waiting challengers.
  const ARENA_POOL_MAX = 28;

  // Pull waiting challengers (#11+) straight from the current live signal pool when
  // the session's bench is thin (e.g. the arena mounted before signals arrived and
  // was only filled by pulse waves).
  function topUpArenaPool() {
    if (!Array.isArray(signals) || signals.length <= TOP_N) return;
    const present = session.state.contenders.filter((c) => !c.pulseDeparted).length;
    if (present >= ARENA_POOL_MAX) return;
    injectWave(session.state, signals, {
      clusters,
      marketIndex,
      getSignalMarketMatch,
      nowMs: Date.now(),
      deskFilter,
      maxActive: ARENA_POOL_MAX,
      maxPerWave: ARENA_POOL_MAX,
    });
  }

  function getOrCreateSession(filter, forceNew = false) {
    if (!forceNew && persistedSessions.has(filter)) {
      const existing = persistedSessions.get(filter);
      if (existing?.state?.contenders?.length) {
        if (signals.length) {
          injectWave(existing.state, signals, { clusters, marketIndex, getSignalMarketMatch, nowMs, desk: filter });
        }
        return existing;
      }
    }
    // Keep a deep pool of 20 live contenders so #11+ challengers can constantly drop in when someone falls from Top 10!
    const created = createArenaSession({
      signals,
      clusters,
      marketIndex,
      getSignalMarketMatch,
      nowMs,
      desk: filter,
      maxContenders: 20,
    });
    persistedSessions.set(filter, created);
    return created;
  }

  // Frame-0 fighters: if the current signals hold (almost) nothing fresh enough
  // for the arena, seed the session from the cached roster snapshot instead.
  const bootSignals = chooseArenaBootSignals(signals, nowMs);
  if (bootSignals !== signals) {
    signals = bootSignals;
  }

  let session = getOrCreateSession(deskFilter, false);

  const section = el("section", {
    class: "vi-arena-section vi-smash-arena",
    "aria-label": "Top 10 Relevancy 2.5D Mushroom Warrior Smash Arena",
    "data-arena-roster-source": bootSignals !== incomingSignals ? "cache" : "live",
  });

  // =========================================================================
  // HEADER & SINGLE-ROW CONTROLS
  // =========================================================================
  const statusPill = el("span", { class: "vi-arena-status" }, "TOP 10 LIVE");
  const btnAuto = el("button", {
    type: "button",
    class: "vi-arena-btn" + (autoBattle ? " is-on" : ""),
    "aria-pressed": autoBattle ? "true" : "false",
  }, autoBattle ? "Auto-Brawl: ON" : "Auto-Brawl: OFF");
  const btnClash = el("button", { type: "button", class: "vi-arena-btn is-primary", "data-arena-clash": "1" }, "Next Clash / Challenger ⚔");
  const btnReset = el("button", { type: "button", class: "vi-arena-btn" }, "Reset");
  const btnCombatLab = el("button", { type: "button", class: "vi-arena-btn is-lab", "data-open-combat-lab": "1" }, "Combat Lab ⚙");

  const filterDesks = [
    ["all", "All Signals"],
    ["markets", "Markets"],
    ["geopolitics", "Geopolitics"],
    ["market-backed", "Market-Backed"],
  ];
  const filterBtns = new Map();
  const filterRow = el("div", { class: "vi-arena-filters", role: "group", "aria-label": "Arena desk filter" });
  for (const [id, label] of filterDesks) {
    const b = el("button", {
      type: "button",
      class: "vi-arena-chip" + (id === deskFilter ? " is-active" : ""),
      "data-arena-filter": id,
    }, label);
    filterBtns.set(id, b);
    filterRow.append(b);
  }

  // Compact toolbar: desk filters on the left, round/controls on the right. The former title,
  // blurb and "current #1 update" spotlight above the arena were removed at the owner's request.
  const head = el("div", { class: "vi-arena-head vi-arena-toolbar" }, [
    filterRow,
    el("div", { class: "vi-arena-controls" }, [
      statusPill,
      btnClash,
      btnAuto,
      btnCombatLab,
      btnReset,
    ]),
  ]);
  section.append(head);

  // =========================================================================
  // 2.5D SMASH VIEWPORT (Top VS Bar + 10-Warrior Canvas + Following Cards + Top 10 Roster Strip)
  // =========================================================================
  const viewport = el("div", { class: "vi-arena-viewport vi-smash-viewport" });

  const vsBar = el("div", { class: "vi-smash-vs-bar" });
  const vsLeft = el("div", { class: "vi-smash-vs-side is-left" });
  const vsCenter = el("div", { class: "vi-smash-vs-center" });
  const vsRight = el("div", { class: "vi-smash-vs-side is-right" });
  vsBar.append(vsLeft, vsCenter, vsRight);

  const stageWrap = el("div", { class: "vi-smash-stage-wrap", "aria-label": "2.5D Top-10 Mushroom Warrior Smash Stage" });
  const castBanner = el("div", { class: "vi-arena-cast-banner", "aria-live": "polite" });
  const canvas = el("canvas", { class: "vi-smash-canvas" });
  const tetherSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  tetherSvg.setAttribute("class", "vi-smash-tethers");
  tetherSvg.setAttribute("aria-hidden", "true");
  const cardLayer = el("div", { class: "vi-smash-card-layer" });
  const stageLegend = el("div", { class: "vi-smash-stage-legend" }, [
    el("span", {}, [el("i", { style: "background:" + SEG_COLORS.cluster.css }), "ATK = Cluster ×N"]),
    el("span", {}, [el("i", { style: "background:" + SEG_COLORS.market.css }), "CRIT = Poly/Kalshi"]),
    el("span", {}, [el("i", { style: "background:" + SEG_COLORS.surge.css }), "SPD = Velocity"]),
    el("span", {}, [el("i", { style: "background:" + SEG_COLORS.conquest.css }), "👑 = #1 Summit Leader"]),
  ]);
  // Cast banner intentionally not mounted: the stage shows only numeric damage popups.
  // Foreground 2D overlay (contact shadows, rank rings, halos, hit flashes, rank badges, crowns,
  // ring-smash glass FX and damage popups). It sits ABOVE the WebGL fighter layer, which is mounted
  // directly between the background canvas and this overlay, so the WebGL pixels are composited by
  // the GPU instead of being read back into the 2D canvas every frame (ReadPixels stall).
  const overlayCanvas = el("canvas", { class: "vi-smash-overlay", "aria-hidden": "true" });
  overlayCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;";
  stageWrap.append(canvas, overlayCanvas, tetherSvg, cardLayer, stageLegend);

  // Bottom Top-10 Smash Fighter Roster Strip
  const smashHud = el("div", { class: "vi-smash-hud vi-smash-hud-top10", "aria-label": "Top 10 Active Smash Fighters Roster" });

  viewport.append(vsBar, stageWrap, smashHud);
  section.append(viewport);

  // =========================================================================
  // LOWER DECK: SELECTED UPDATE DOSSIER (with Polymarket/Kalshi box) + TOP-5 STANDINGS + KO LEDGER
  // =========================================================================
  const deck = el("div", { class: "vi-arena-deck" });
  const champCol = el("div", { class: "vi-arena-champ" });
  const contendersCol = el("div", { class: "vi-arena-contenders" });
  const logCol = el("div", { class: "vi-arena-log" });
  deck.append(champCol, contendersCol, logCol);
  section.append(deck);

  // =========================================================================
  // RUNTIME STATE (10 Individual Update Warriors, Projectiles, Slashes, KOs)
  // =========================================================================
  // No desynchronized: the canvas must composite in lockstep with the floating DOM warrior cards and tethers.
  const bgCtx = canvas.getContext("2d", { alpha: false }) || canvas.getContext("2d");
  const overlayCtx = overlayCanvas.getContext("2d");
  // "ctx" is the current 2D paint target: the background canvas before the 3D fighter layer,
  // the transparent overlay canvas after it. All existing draw code is unchanged.
  let ctx = bgCtx;
  const fighters = new Map(); // contenderId -> Fighter
  // Reuse hot-path buffers; the arena has a small bounded active roster.
  const fighterStepScratch = [];
  const fighterRenderScratch = [];
  const compareFightersByY = (a, b) => a.y - b.y;
  const cardEls = new Map();  // contenderId -> DOM Card entry
  const hudSlotEls = new Map(); // contenderId -> pooled HUD slot entry
  let lastHudOrderKey = "";
  const projectiles = [];
  const slashes = [];
  const magicEffects = [];
  const particles = [];
  const popups = [];
  const blastEffects = [];
  const lootOrbs = [];
  const combatVfx = new CombatVFXRenderer({ vfxEnabled: true, showHitboxes: false, showWeaponPath: false });
  const combatVfxStubRuntime = { zones: [], projectiles: [], fighters: new Map() };
  let latestTethers = []; // Computed in updateFollowingCards, drawn batched on 2D canvas

  // Cached stage dimensions & DPR (updated only on mount + ResizeObserver, never in hot loop)
  let stageCssW = STAGE_W;
  let stageCssH = STAGE_H;
  let canvasTargetW = STAGE_W;
  let canvasTargetH = STAGE_H;
  let canvasShakeTransform = "";

  // Pre-rendered static 4-tier Smash Battlefield offscreen cache (rebuilt ONLY on resize or theme switch)
  const stageCacheCanvas = document.createElement("canvas");
  const stageCacheCtx = stageCacheCanvas.getContext("2d", { alpha: false });
  let stageCacheW = 0;
  let stageCacheH = 0;
  let stageCacheLight = null;

  // Pre-baked radial glow sprites (eliminates per-frame createRadialGradient & shadowBlur)
  const glowSpriteCache = new Map();
  function getGlowSprite(innerColor, midColor = null) {
    const key = midColor ? innerColor + "|" + midColor : innerColor;
    let spr = glowSpriteCache.get(key);
    if (spr) return spr;
    spr = document.createElement("canvas");
    spr.width = 64;
    spr.height = 64;
    const gctx = spr.getContext("2d");
    if (gctx) {
      const g = gctx.createRadialGradient(32, 32, 2, 32, 32, 32);
      if (midColor) {
        g.addColorStop(0, innerColor);
        g.addColorStop(0.35, midColor);
        g.addColorStop(1, "rgba(0,0,0,0)");
      } else {
        g.addColorStop(0, innerColor);
        g.addColorStop(1, "rgba(0,0,0,0)");
      }
      gctx.fillStyle = g;
      gctx.fillRect(0, 0, 64, 64);
    }
    glowSpriteCache.set(key, spr);
    return spr;
  }

  // Pre-cached rank badge widths so measureText is never called per frame
  const badgeWidthCache = new Map();

  function syncCanvasSize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    stageCssW = stageWrap.clientWidth || STAGE_W;
    stageCssH = stageWrap.clientHeight || STAGE_H;
    canvasTargetW = Math.max(1, Math.round(stageCssW * dpr));
    canvasTargetH = Math.max(1, Math.round(stageCssH * dpr));
    if (canvas.width !== canvasTargetW || canvas.height !== canvasTargetH) {
      canvas.width = canvasTargetW;
      canvas.height = canvasTargetH;
    }
    if (overlayCanvas.width !== canvasTargetW || overlayCanvas.height !== canvasTargetH) {
      overlayCanvas.width = canvasTargetW;
      overlayCanvas.height = canvasTargetH;
    }
  }

  // Mount the shared WebGL stage canvas directly in the stage (between background + overlay).
  let glLayer = null;
  let glLayerTransform = "";
  let glLayerOpacity = "";
  let glLayerVisible = null;
  function mountGlLayer() {
    const gl = ribbonStage.renderer && ribbonStage.renderer.domElement;
    if (!gl || glLayer === gl) return;
    gl.classList.add("vi-smash-gl-layer");
    gl.setAttribute("aria-hidden", "true");
    gl.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;display:block;visibility:hidden;";
    stageWrap.insertBefore(gl, overlayCanvas);
    glLayer = gl;
    glLayerVisible = false;
  }
  function syncGlLayer(visible, opacity, transform) {
    if (!glLayer) mountGlLayer();
    if (!glLayer) return;
    if (glLayerVisible !== visible) {
      glLayer.style.visibility = visible ? "visible" : "hidden";
      glLayerVisible = visible;
    }
    if (!visible) return;
    const op = opacity >= 1 ? "1" : opacity.toFixed(3);
    if (glLayerOpacity !== op) { glLayer.style.opacity = op; glLayerOpacity = op; }
    if (glLayerTransform !== transform) { glLayer.style.transform = transform; glLayerTransform = transform; }
  }

  const spores = Array.from({ length: 28 }, (_, i) => ({
    x: (i * 97) % STAGE_W,
    y: (i * 61) % STAGE_H,
    r: 1.4 + (i % 4) * 0.7,
    vx: ((i % 2 === 0 ? 1 : -1) * (5 + (i % 5) * 2.1)),
    vy: -(4 + (i % 4) * 1.6),
    phase: i * 0.7,
    hue: i % 3 === 0 ? "gold" : i % 3 === 1 ? "cyan" : "emerald",
  }));

  let selectedId = persistedSelectedId;
  let hoveredId = null;
  let activeClash = null;
  let activeFinisherSpotlight = null;
  let finisherGlobalCooldownUntil = 0;
  let lastShownDuel = session.state.combatLog[0] || null;
  let shakeTime = 0;
  let shakeAmp = 0;
  let hitFreeze = 0;
  let pointerParallaxX = 0;
  let pointerParallaxY = 0;
  let rafId = 0;
  let lastTs = 0;
  let clock = 0;
  let nextAmbientAbilityAt = 1.6;
  let hudDirtyAt = 0;
  let isStageVisible = true;

  function isLightTheme() {
    return document.documentElement.dataset.theme === "light";
  }

  function isCompactViewport() {
    return (stageCssW || window.innerWidth) < 640;
  }

  // =========================================================================
  // TOP 10 FIGHTER SPAWNING & LIVE RELEVANCY SYNC
  // =========================================================================
  function createFighter(contender, rankIdx, fromRespawn = false) {
    const slot = SPAWN_SLOTS[rankIdx % SPAWN_SLOTS.length];
    const stats = computeFighterStats(contender);
    const sx = clamp(slot.x, 54, STAGE_W - 54);
    const sy = fromRespawn ? 82 : slot.y;
    const tint = RANK_TINTS[rankIdx % RANK_TINTS.length];
    const archetypeId = pickRibbonArchetype(contender, { rank: rankIdx + 1 });
    const combatProfile = getCharacterProfile(archetypeId);
    const classKit = getClassKit(archetypeId);
    const kitMoves = getClassMoves(archetypeId);
    const procMove = generateMove({ characterId: archetypeId, weaponId: combatProfile.defaultWeaponId, element: combatProfile.elementalAffinity.primary, seed: 1000 + (ribbonHash(contender.id) % 900) }).move;
    const moveDeck = kitMoves.length ? kitMoves : [...combatProfile.signatureMoveIds.map((id) => SIGNATURE_MOVES_BY_ID[id]).filter(Boolean), procMove];
    return {
      archetypeId,
      classKit,
      fightStyle: resolveFightStyle({ id: contender.id, archetypeId, contender, rank: rankIdx + 1 }),
      choreoId: null,
      choreoRole: null,
      choreoAnim: null,
      localHitstop: 0,
      combatProfile,
      combatWeaponId: classKit.defaultWeaponId,
      combatElement: combatProfile.elementalAffinity.primary,
      combatMoves: moveDeck,
      combatMoveIndex: 0,
      energy: 48 + (rankIdx % 3) * 16,
      maxEnergy: combatProfile.maxEnergy || 100,
      cooldowns: new Map(),
      lastMoveId: null,
      abilityIndex: 0,
      activeAbilityName: "",
      activeAbilityUntil: 0,
      activeAbilityElement: combatProfile.elementalAffinity.primary,
      statuses: new Map(),
      id: contender.id,
      rank: rankIdx + 1,
      tint,
      contender,
      stats,
      spriteKey: spriteKeyForContender(contender, rankIdx),
      desk: deskInfo(contender.desk),
      x: sx,
      y: sy,
      prevX: sx,
      prevY: sy,
      renderX: sx,
      renderY: sy,
      vx: 0,
      vy: 0,
      facing: sx < STAGE_W / 2 ? 1 : -1,
      onGround: !fromRespawn,
      jumpsLeft: 2,
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      dmgPct: 0,
      koState: null, // null | "launched" | "slain" | "gone"
      koTimer: 0,
      respawnHalo: fromRespawn ? 1.6 : 0,
      attackCd: 1.8 + (rankIdx * 0.52),
      attackAnim: 0,
      vfxSequence: 0,
      magicVfxSequence: 0,
      hitstun: 0,
      hitFlash: 0,
      walkPhase: rankIdx * 1.15,
      targetId: null,
      aiTimer: 0.25 + rankIdx * 0.12,
      dropThroughTimer: 0,
    };
  }

  function launchOrSlayDeparting(f, label = "FELL FROM TOP 10!") {
    const koAbility = describeClassAbility(f.archetypeId || "paladinChampion", SIGNATURE_MOVES_BY_ID[UNIVERSAL_KO_MOVE_ID]);
    if (koAbility) ribbonStage.triggerAbilityVfx(f, f, koAbility, fighters, { isFinishingKo: true });
    const nearEdge = f.x < 260 || f.x > STAGE_W - 260;
    const useRingOut = nearEdge || (f.rank % 2 === 0);
    if (useRingOut && maybeStartRingSmash(f, false)) {
      // rare Ring Smash instead of a normal ring-out
    } else if (useRingOut) {
      f.koState = "launched";
      f.koTimer = 0;
      f.onGround = false;
      const dir = f.x < STAGE_W / 2 ? -1 : 1;
      f.vx = dir * 690;
      f.vy = -440;
      spawnParticles(f.x, f.y - 32, "#fde047", 18, 300);
    } else {
      f.koState = "slain";
      f.koTimer = 0;
      f.hp = 0;
      f.vx = 0;
      f.vy = -120;
      spawnParticles(f.x, f.y - 34, "#f87171", 22, 260);
      spawnParticles(f.x, f.y - 34, "#fde047", 12, 200);
    }
  }

  // =========================================================================
  // RING SMASH KO — rocket at the viewer, splat on the imaginary glass, slide down
  // =========================================================================
  const ringSmashFx = []; // 2D overlay screen-impact cracks + slide streaks
  let ringSmashFxLastTs = 0;
  function ringSmashFxDt() {
    const t = performance.now();
    const d = ringSmashFxLastTs ? (t - ringSmashFxLastTs) / 1000 : 1 / 60;
    ringSmashFxLastTs = t;
    return reduced ? 0 : Math.min(0.05, Math.max(0, d));
  }
  const RING_SMASH_FRONT_Z = 2400; // camera sits at z=3000, near plane 1 -> always safe

  function smashBodyHeight(f) {
    const rankScale = f.rank === 1 ? 1.12 : (f.rank <= 3 ? 0.96 : 0.84);
    return Math.round(78 * rankScale) * 0.80;
  }

  function startRingSmash(f) {
    const h = smashBodyHeight(f);
    const mul = 2.4 + Math.random() * 0.8; // ~2.4x-3.2x apparent size at the glass
    const rollSign = Math.random() < 0.5 ? -1 : 1;
    const roll = rollSign * (12 + Math.random() * 16) * Math.PI / 180;
    // Target: slightly randomized spot near center-mid screen; feet placed so the enlarged
    // body centre lands around mid screen.
    const targetX = STAGE_W * 0.5 + (Math.random() - 0.5) * 150;
    const centerY = STAGE_H * 0.44 + (Math.random() - 0.5) * 50;
    const targetY = centerY + h * mul * 0.5;
    f.smash = {
      startX: f.x,
      startY: f.y,
      targetX,
      targetY,
      mul,
      roll,
      rollSign,
      spinDir: Math.random() < 0.5 ? -1 : 1,
      bodyH: h,
      sx: 1, sy: 1, sz: 1,
      jx: 0, jy: 0,
      z: 0,
      phaseT: 0,
      slideFromY: targetY,
      slideDist: 0,
      seed: Math.random() * 1000,
    };
    f.koState = "smash_fly";
    f.koTimer = 0;
    f.onGround = false;
    f.vx = 0;
    f.vy = 0;
    f.hitFlash = 0.2;
    if (activeClash && activeClash.loserId === f.id) {
      activeClash.minEndElapsed = Math.max(activeClash.minEndElapsed || 1.7, activeClash.elapsed + RING_SMASH_TOTAL_SEC + 0.3);
    }
    hudDirtyAt = 0;
  }

  // Ring-out launches rarely become a Ring Smash instead.
  function maybeStartRingSmash(f, dramatic) {
    if (!rollRingSmash(dramatic)) return false;
    startRingSmash(f);
    return true;
  }

  function smashImpact(f) {
    const sm = f.smash;
    const cx = sm.targetX;
    const cy = sm.targetY - sm.bodyH * sm.mul * 0.5;
    // Deterministic jagged crack geometry (generated once, drawn every frame).
    const rnd = (() => { let a = Math.floor(sm.seed * 7919) + 17; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
    const rays = [];
    const rayCount = 11;
    for (let i = 0; i < rayCount; i += 1) {
      const ang = (i / rayCount) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
      const len = 70 + rnd() * 120;
      const pts = [[0, 0]];
      let a = ang;
      const segs = 3 + Math.floor(rnd() * 3);
      for (let k = 1; k <= segs; k += 1) {
        a += (rnd() - 0.5) * 0.35;
        const r = (len * k) / segs;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      const branch = rnd() > 0.35 ? { at: 1 + Math.floor(rnd() * (segs - 1)), ang: a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.4), len: 18 + rnd() * 34 } : null;
      rays.push({ pts, branch });
    }
    const shards = [];
    for (let i = 0; i < 16; i += 1) {
      shards.push({ ang: rnd() * Math.PI * 2, dist: 14 + rnd() * 40, spd: 60 + rnd() * 160, size: 2 + rnd() * 4, rot: rnd() * Math.PI });
    }
    ringSmashFx.push({ x: cx, y: cy, t: 0, slideT: -1, slideFromY: cy, slideY: cy, streaks: [], seed: sm.seed, rays, shards, done: false });
    f.smashFx = ringSmashFx[ringSmashFx.length - 1];
    shakeTime = Math.max(shakeTime, 0.42);
    shakeAmp = Math.max(shakeAmp, 17);
    hitFreeze = Math.max(hitFreeze, 0.075); // brief dramatic impact hitstop
  }

  function finishKoFighter(f) {
    f.koState = "gone";
    f.smash = null;
    fighters.delete(f.id);
    const card = cardEls.get(f.id);
    if (card) { card.root.remove(); cardEls.delete(f.id); }
    syncFightersFromSession();
    renderSmashHud();
  }

  // Returns true while the fighter is in a ring-smash phase (caller should skip normal AI).
  function stepRingSmash(f, dt) {
    const sm = f.smash;
    if (!sm) { finishKoFighter(f); return true; }
    f.koTimer += dt;
    sm.phaseT += dt;
    if (f.koState === "smash_fly") {
      const t = Math.min(1, f.koTimer / RING_SMASH_FLY_SEC);
      const e = t * t * t; // ease-in cubic: missile-like final approach
      f.x = sm.startX + (sm.targetX - sm.startX) * e;
      f.y = sm.startY + (sm.targetY - sm.startY) * e;
      const grow = 1 + (sm.mul - 1) * (t * t * 0.65 + t * 0.35);
      sm.sx = grow * (1 - 0.06 * e);
      sm.sy = grow * (1 + 0.10 * e); // slight stretch along flight
      sm.sz = grow;
      sm.z = RING_SMASH_FRONT_Z * e;
      sm.jx = Math.sin(f.koTimer * 70) * 2.2 * t;
      sm.jy = Math.cos(f.koTimer * 63) * 1.8 * t;
      if (f.koTimer >= RING_SMASH_FLY_SEC) {
        f.x = sm.targetX;
        f.y = sm.targetY;
        f.koState = "smash_splat";
        f.koTimer = 0;
        sm.phaseT = 0;
        smashImpact(f);
      }
      return true;
    }
    if (f.koState === "smash_splat") {
      const p = f.koTimer;
      f.x = sm.targetX;
      // gravity sag: the squashed body droops a touch before losing grip
      const sag = 5 * Math.min(1, p / RING_SMASH_SPLAT_SEC);
      f.y = sm.targetY + sag;
      const elastic = Math.exp(-p * 6.5) * Math.cos(p * 24);
      const spread = 1.12 + 0.10 * elastic; // 1.22 -> 1.12 damped bounce
      // Squashed flat against the glass: wider and shorter, with a damped elastic rebound.
      sm.sx = sm.mul * (spread + 0.14);
      sm.sy = sm.mul * (0.84 + 0.10 * elastic * 0.8 - 0.03 * Math.min(1, p / RING_SMASH_SPLAT_SEC));
      sm.sz = sm.mul * (0.26 + 0.10 * (1 - Math.exp(-p * 9)));
      sm.z = RING_SMASH_FRONT_Z;
      const tremor = p < 0.18 ? (1 - p / 0.18) * 3.2 : 0.7;
      sm.jx = Math.sin(p * 83) * tremor;
      sm.jy = Math.cos(p * 71) * tremor * 0.6;
      if (p >= RING_SMASH_SPLAT_SEC) {
        f.koState = "smash_slide";
        f.koTimer = 0;
        sm.phaseT = 0;
        sm.slideFromY = f.y;
        // Enough travel to carry the enlarged body fully below the bottom edge.
        sm.slideDist = (STAGE_H + sm.bodyH * sm.mul * 1.15) - f.y;
        if (f.smashFx) { f.smashFx.slideT = 0; f.smashFx.slideFromY = f.y - sm.bodyH * sm.mul * 0.5; }
      }
      return true;
    }
    // smash_slide
    const prog = ringSmashSlideProgress(f.koTimer);
    f.x = sm.targetX + Math.sin(f.koTimer * 9) * 1.2;
    f.y = sm.slideFromY + sm.slideDist * prog;
    sm.sx = sm.mul * 1.22;
    sm.sy = sm.mul * (0.84 + 0.12 * prog); // stays squashed, smears slightly as it slips
    sm.sz = sm.mul * 0.34;
    sm.z = RING_SMASH_FRONT_Z;
    sm.jx = 0;
    sm.jy = 0;
    if (f.smashFx) {
      f.smashFx.slideT = f.koTimer;
      f.smashFx.slideY = f.y - sm.bodyH * sm.mul * 0.5;
    }
    const topOfBody = f.y - sm.bodyH * sm.mul * 1.1;
    if (topOfBody > STAGE_H + 8 || f.koTimer > RING_SMASH_SLIDE_SEC + 0.25) {
      if (f.smashFx) f.smashFx.done = true;
      finishKoFighter(f);
    }
    return true;
  }

  function updateRingSmashFx(dt) {
    for (let i = ringSmashFx.length - 1; i >= 0; i -= 1) {
      const fx = ringSmashFx[i];
      fx.t += dt;
      if (fx.slideT >= 0) fx.slideT += 0; // advanced by the fighter step
      if (fx.t > RING_SMASH_SPLAT_SEC + RING_SMASH_SLIDE_SEC + 0.6) ringSmashFx.splice(i, 1);
    }
  }

  function drawRingSmashFx(g) {
    for (const fx of ringSmashFx) {
      const fade = clamp(1 - (fx.t - 0.35) / (RING_SMASH_SPLAT_SEC + RING_SMASH_SLIDE_SEC * 0.55), 0, 1);
      if (fade <= 0) continue;
      const flash = Math.exp(-fx.t * 9);
      const grow = Math.min(1, fx.t / 0.07);
      g.save();
      g.translate(fx.x, fx.y);
      g.lineCap = "round";
      g.lineJoin = "round";
      // Concentric impact rings (crisp, thin).
      g.strokeStyle = "rgba(224, 242, 254, " + (0.75 * fade).toFixed(3) + ")";
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(0, 0, (16 + 26 * grow) , 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "rgba(186, 230, 253, " + (0.42 * fade).toFixed(3) + ")";
      g.lineWidth = 1.0;
      g.beginPath();
      g.arc(0, 0, (34 + 60 * grow), 0, Math.PI * 2);
      g.stroke();
      // Spiderweb radial fractures with small branches.
      for (const ray of fx.rays) {
        g.beginPath();
        ray.pts.forEach(([px, py], idx) => {
          const x = px * grow, y = py * grow;
          if (idx === 0) g.moveTo(x, y); else g.lineTo(x, y);
        });
        g.strokeStyle = "rgba(15, 23, 42, " + (0.22 * fade).toFixed(3) + ")";
        g.lineWidth = 2.4;
        g.stroke();
        g.strokeStyle = "rgba(240, 249, 255, " + (0.82 * fade).toFixed(3) + ")";
        g.lineWidth = 1.1;
        g.stroke();
        if (ray.branch) {
          const [bx, by] = ray.pts[Math.min(ray.branch.at, ray.pts.length - 1)];
          g.beginPath();
          g.moveTo(bx * grow, by * grow);
          g.lineTo((bx + Math.cos(ray.branch.ang) * ray.branch.len) * grow, (by + Math.sin(ray.branch.ang) * ray.branch.len) * grow);
          g.strokeStyle = "rgba(224, 242, 254, " + (0.6 * fade).toFixed(3) + ")";
          g.lineWidth = 0.9;
          g.stroke();
        }
      }
      // Tiny glass shards flicking outward on impact.
      if (fx.t < 0.55) {
        const sa = clamp(1 - fx.t / 0.55, 0, 1);
        g.fillStyle = "rgba(224, 242, 254, " + (0.7 * sa).toFixed(3) + ")";
        for (const sh of fx.shards) {
          const d = sh.dist + sh.spd * fx.t;
          g.save();
          g.translate(Math.cos(sh.ang) * d, Math.sin(sh.ang) * d);
          g.rotate(sh.rot + fx.t * 6);
          g.beginPath();
          g.moveTo(0, -sh.size);
          g.lineTo(sh.size * 0.6, sh.size * 0.7);
          g.lineTo(-sh.size * 0.6, sh.size * 0.5);
          g.closePath();
          g.fill();
          g.restore();
        }
      }
      // Brief controlled impact flash at the centre (small, never a whiteout).
      if (flash > 0.02) {
        g.fillStyle = "rgba(255, 255, 255, " + (0.45 * flash).toFixed(3) + ")";
        g.beginPath();
        g.arc(0, 0, 10 + 8 * flash, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      // Slide streaks: translucent downward smear lines trailing behind the sliding body.
      if (fx.slideT > 0.05) {
        const travel = fx.slideY - fx.slideFromY;
        if (travel > 4) {
          g.save();
          const streakFade = clamp(1 - Math.max(0, fx.slideT - RING_SMASH_SLIDE_SEC + 0.1) / 0.3, 0, 1);
          for (let i = 0; i < 7; i += 1) {
            const off = (i - 3) * 26 + Math.sin(fx.seed + i) * 6;
            const x = fx.x + off;
            const y1 = fx.slideFromY - 60 + (i % 3) * 14;
            const y2 = Math.min(fx.slideY + 40, y1 + travel);
            const grad = g.createLinearGradient(0, y1, 0, y2);
            grad.addColorStop(0, "rgba(224, 242, 254, 0)");
            grad.addColorStop(1, "rgba(224, 242, 254, " + (0.28 * streakFade).toFixed(3) + ")");
            g.strokeStyle = grad;
            g.lineWidth = i % 2 ? 1.2 : 2.0;
            g.beginPath();
            g.moveTo(x, y1);
            g.lineTo(x, y2);
            g.stroke();
          }
          g.restore();
        }
      }
    }
  }

  // =========================================================================
  // ARENA ROSTER & SLAIN-WARRIOR CHALLENGER PROMOTION
  // The stage holds an explicit roster of up to TOP_N warriors. When a roster
  // warrior is slain / KO'd (clash KO or dropped from the live pulse), the slot is
  // handed to a waiting challenger from the bench instead of letting the same
  // Top 10 fight forever:
  //   1. strongest eligible waiting champ with higher stats than the slain warrior
  //   2. otherwise the strongest fresh waiting update warrior (never fought yet)
  //   3. otherwise the strongest eligible waiting warrior
  //   4. only if the bench is empty: the slain warrior respawns itself
  // Slain warriors go to the back of the bench with a cooldown.
  // =========================================================================
  const SLAIN_COOLDOWN_ROUNDS = 4;
  let arenaRoster = [];
  let rosterSession = null;
  let promotionSerial = 0;
  const slainCooldownUntil = new Map(); // contender id -> promotion serial when eligible again
  const hasFought = new Set(); // contender ids that have held a stage slot
  const challengerSwapLog = [];

  function contenderScore(c) {
    return Number(c?.effectivePower ?? c?.power ?? 0);
  }

  function combatStatTotal(c) {
    const st = computeFighterStats(c);
    return st.maxHp + st.atk + st.critPct + st.spd / 10 + (Number(c?.level) || 0) * 10;
  }

  function compareChallengers(a, b) {
    return (
      contenderScore(b) - contenderScore(a) ||
      combatStatTotal(b) - combatStatTotal(a) ||
      String(a.id).localeCompare(String(b.id))
    );
  }

  function isStrongerThan(a, b) {
    const sa = contenderScore(a);
    const sb = contenderScore(b);
    if (sa !== sb) return sa > sb;
    return combatStatTotal(a) > combatStatTotal(b);
  }

  function contenderLabel(c) {
    return truncate(c?.shortTitle || c?.title || "Update", 30);
  }

  function resetRosterState() {
    arenaRoster = [];
    rosterSession = session;
    slainCooldownUntil.clear();
    hasFought.clear();
  }

  function reviveContender(c) {
    c.alive = true;
    c.eliminatedRound = null;
    c.conqueredBy = null;
    if (session.state._eliminatedIds) session.state._eliminatedIds.delete(c.id);
  }

  function logChallengerSwap(slain, challenger, reason) {
    promotionSerial += 1;
    const entry = {
      type: "challenger",
      round: session.state.round,
      serial: promotionSerial,
      slainId: slain.id,
      slainTitle: contenderLabel(slain),
      slainScore: contenderScore(slain),
      challengerId: challenger ? challenger.id : null,
      challengerTitle: challenger ? contenderLabel(challenger) : null,
      challengerScore: challenger ? contenderScore(challenger) : null,
      reason,
    };
    challengerSwapLog.unshift(entry);
    if (challengerSwapLog.length > 40) challengerSwapLog.length = 40;
    if (challenger && challenger.id !== slain.id) {
      session.state.combatLog.unshift({
        type: "challenger",
        round: session.state.round,
        winnerId: challenger.id,
        loserId: slain.id,
        winner: challenger,
        loser: slain,
        winnerPower: contenderScore(challenger),
        winnerPowerBefore: contenderScore(challenger),
        loserPower: contenderScore(slain),
        reason: "Slain: " + contenderLabel(slain) + " → Challenger enters: " + contenderLabel(challenger),
      });
      if (session.state.combatLog.length > 32) session.state.combatLog.length = 32;
      emitEvent?.("Slain: " + contenderLabel(slain) + " → Challenger enters: " + contenderLabel(challenger));
    }
    return entry;
  }

  function pickChallenger(slain, rosterSet) {
    const pool = session.state.contenders.filter(
      (c) => c && !rosterSet.has(c.id) && c.id !== slain?.id && !c.pulseDeparted,
    );
    if (!pool.length) return null;
    const eligible = pool.filter((c) => (slainCooldownUntil.get(c.id) || 0) <= promotionSerial);
    // If everyone on the bench is cooling down, relax the cooldown rather than respawn.
    const candidates = eligible.length ? eligible : pool;
    if (slain) {
      const stronger = candidates.filter((c) => isStrongerThan(c, slain)).sort(compareChallengers);
      if (stronger.length) return { contender: stronger[0], reason: "stronger-waiting-champ" };
    }
    const fresh = candidates.filter((c) => !hasFought.has(c.id)).sort(compareChallengers);
    if (fresh.length) return { contender: fresh[0], reason: "fresh-waiting-update" };
    const rest = [...candidates].sort(compareChallengers);
    return { contender: rest[0], reason: "waiting-update" };
  }

  function reconcileArenaRoster() {
    if (rosterSession !== session) resetRosterState();
    const byId = new Map(session.state.contenders.map((c) => [c.id, c]));

    // Drop roster ids that no longer exist in this session.
    arenaRoster = arenaRoster.filter((id) => byId.has(id));
    // De-duplicate defensively.
    arenaRoster = [...new Set(arenaRoster)];

    if (!arenaRoster.length) {
      const alive = session.getAlive().filter((c) => !c.pulseDeparted).sort((a, b) => b.effectivePower - a.effectivePower);
      arenaRoster = alive.slice(0, TOP_N).map((c) => c.id);
      for (const id of arenaRoster) hasFought.add(id);
    }

    // Replace slain / departed roster members whose KO animation has finished.
    for (let i = 0; i < arenaRoster.length; i += 1) {
      const id = arenaRoster[i];
      const c = byId.get(id);
      if (!c || c.alive) continue;
      const f = fighters.get(id);
      if (f) continue; // still on stage (fighting, or playing its KO animation)
      slainCooldownUntil.set(id, promotionSerial + 1 + SLAIN_COOLDOWN_ROUNDS);
      const rosterSet = new Set(arenaRoster);
      const pick = pickChallenger(c, rosterSet);
      if (pick) {
        const nc = pick.contender;
        if (!nc.alive) reviveContender(nc);
        arenaRoster[i] = nc.id;
        hasFought.add(nc.id);
        const entry = logChallengerSwap(c, nc, pick.reason);
        pendingChallengerPopups.set(nc.id, entry);
      } else {
        // Bench empty: the slain warrior respawns on its own.
        reviveContender(c);
        c.pulseDeparted = false;
        logChallengerSwap(c, c, "respawn-bench-empty");
      }
    }

    // Fill any open slots (e.g. roster shrank) from the bench.
    let guard = 0;
    while (arenaRoster.length < TOP_N && guard < TOP_N * 2) {
      guard += 1;
      const rosterSet = new Set(arenaRoster);
      const pick = pickChallenger(null, rosterSet);
      if (!pick || rosterSet.has(pick.contender.id)) break;
      if (!pick.contender.alive) reviveContender(pick.contender);
      arenaRoster.push(pick.contender.id);
      hasFought.add(pick.contender.id);
    }

    return arenaRoster.map((id) => byId.get(id)).filter(Boolean);
  }

  const pendingChallengerPopups = new Map();

  function getArenaRoster() {
    return reconcileArenaRoster();
  }

  function syncFightersFromSession() {
    const roster = reconcileArenaRoster();
    const top10 = [...roster].sort((a, b) => b.effectivePower - a.effectivePower);
    const top10Ids = new Set(arenaRoster);
    const isInitialSpawn = fighters.size === 0;

    // Any warrior no longer on the roster gets launched off the platform or slain!
    const contenderById = new Map(session.state.contenders.map((c) => [c.id, c]));
    for (const [id, f] of fighters.entries()) {
      if (f.koState) continue;
      if (!top10Ids.has(id)) {
        launchOrSlayDeparting(f, "FELL FROM TOP 10!");
        continue;
      }
      // Roster slot whose story was retired by a live pulse: play its KO, then the
      // slot is handed to a waiting challenger once it leaves the stage.
      const c = contenderById.get(id);
      const clashPending = activeClash && activeClash.loserId === id;
      if (c && !c.alive && !clashPending) {
        launchOrSlayDeparting(f, c.pulseDeparted ? "DROPPED FROM LIVE FEED!" : "FELL FROM TOP 10!");
      }
    }

    top10.forEach((c, idx) => {
      const existing = fighters.get(c.id);
      if (existing) {
        existing.rank = idx + 1;
        existing.tint = RANK_TINTS[idx % RANK_TINTS.length];
        existing.contender = c;
        const nextStats = computeFighterStats(c);
        const hpRatio = existing.maxHp > 0 ? existing.hp / existing.maxHp : 1;
        existing.stats = nextStats;
        existing.maxHp = nextStats.maxHp;
        existing.hp = Math.max(16, Math.min(nextStats.maxHp, Math.round(nextStats.maxHp * hpRatio)));
        existing.spriteKey = spriteKeyForContender(c, idx);
        existing.desk = deskInfo(c.desk);
      } else {
        const nf = createFighter(c, idx, !isInitialSpawn);
        fighters.set(c.id, nf);
        const swap = pendingChallengerPopups.get(c.id);
        if (swap) {
          pendingChallengerPopups.delete(c.id);
          nf.respawnHalo = 1.8;
        } else if (!isInitialSpawn) {
        }
      }
    });

    if (!selectedId || !top10Ids.has(selectedId)) {
      selectedId = top10[0]?.id || null;
      persistedSelectedId = selectedId;
    }
  }

  // =========================================================================
  // COMBAT VFX HELPERS
  // =========================================================================
  function spawnParticles(x, y, color, count = 12, speed = 220) {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = speed * (0.4 + Math.random() * 0.75);
      particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        r: 2.0 + Math.random() * 3.2,
        color,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
      });
    }
  }

  // On-screen combat feedback is purely numeric: crisp damage digits, green heal digits,
  // and crit digits framed by a classic spiky crimson starburst cloud. No word callouts.
  let damagePopupSeq = 0;
  function spawnDamagePopup(x, y, amount, kind = "hit") {
    const crit = kind === "crit";
    const life = crit ? 1.35 : 1.0;
    const jitter = ((damagePopupSeq++ * 37) % 5 - 2) * 7;
    popups.push({
      x: clamp(x + jitter, 70, STAGE_W - 70),
      y: clamp(y, 48, STAGE_H - 40),
      kind,
      text: (kind === "heal" ? "+" : "") + Math.max(0, Math.round(Number(amount) || 0)),
      age: 0,
      life,
      maxLife: life,
      seed: (damagePopupSeq * 0.6180339887) % 1,
      drift: jitter >= 0 ? 6 : -6,
    });
    if (popups.length > 28) popups.splice(0, popups.length - 28);
  }

  function spawnSlash(x, y, facing, color, crit = false, style = "crescent") {
    slashes.push({
      x: x + facing * 24,
      y: y - 36,
      facing,
      color,
      crit,
      style,
      life: crit ? 0.38 : 0.26,
      maxLife: crit ? 0.38 : 0.26,
    });
  }

  function spawnMagicImpact(x, y, color, style = "nova", critical = false) {
    magicEffects.push({
      x, y, color, style, critical,
      rotation: Math.random() * Math.PI * 2,
      life: critical ? 0.48 : 0.38,
      maxLife: critical ? 0.48 : 0.38,
    });
    if (magicEffects.length > 32) magicEffects.splice(0, magicEffects.length - 32);
    spawnParticles(x, y, color, critical ? 10 : 6, critical ? 155 : 110);
  }

  function spawnBlastPillar(x, y, color) {
    blastEffects.push({
      x: clamp(x, 12, STAGE_W - 12),
      y: clamp(y, 12, STAGE_H - 12),
      color,
      life: 0.75,
      maxLife: 0.75,
    });
    shakeTime = 0.28;
    shakeAmp = 8.5;
  }

  function spawnLootOrbs(fromX, fromY, toId, color, count = 6) {
    for (let i = 0; i < count; i += 1) {
      lootOrbs.push({
        x: fromX + (Math.random() - 0.5) * 30,
        y: fromY - 28 + (Math.random() - 0.5) * 24,
        vx: (Math.random() - 0.5) * 180,
        vy: -130 - Math.random() * 110,
        toId,
        color: i % 2 === 0 ? "#fde047" : color,
        life: 0.95 + i * 0.05,
      });
    }
  }

  let castBannerHideAt = 0;
  stageWrap.style.position = "relative";
  function showCastBanner(attacker, ability, statusMeta = null) {
    if (!attacker || !ability) return;
    const kit = attacker.classKit || getClassKit(attacker.archetypeId);
    const statusText = statusMeta ? " · " + statusMeta.label : "";
    castBanner.replaceChildren(
      el("span", { class: "vi-cast-class", style: "color:" + kit.accent }, kit.icon + " " + kit.name),
      el("span", { class: "vi-cast-sep" }, "·"),
      el("strong", { class: "vi-cast-move" }, ability.name),
      statusMeta ? el("span", { class: "vi-cast-status", style: "color:" + statusMeta.color + ";background:" + statusMeta.bg }, statusMeta.label) : null,
    );
    castBanner.classList.add("is-visible");
    castBannerHideAt = performance.now() + 2600;
  }

  function applyStatusEffect(target, statusMeta) {
    if (!target || !statusMeta || target.koState) return;
    if (!target.statuses) target.statuses = new Map();
    target.statuses.set(statusMeta.id, {
      meta: statusMeta,
      remaining: statusMeta.durationSec || 2.0,
    });
  }

  function executeClassAbility(attacker, target, abilityOverride = null, opts = {}) {
    if (!attacker || attacker.koState) return null;
    const dist = target ? Math.hypot(target.x - attacker.x, target.y - attacker.y) : 140;
    let nearbyEnemyCount = 0;
    for (const other of fighters.values()) {
      if (other.id !== attacker.id && !other.koState && Math.hypot(other.x - attacker.x, other.y - attacker.y) < 175) {
        nearbyEnemyCount += 1;
      }
    }
    const activeFinisherCount = (activeFinisherSpotlight && clock < activeFinisherSpotlight.endsAt) ? 1 : 0;
    const finisherCooldownRemaining = Math.max(0, finisherGlobalCooldownUntil - clock);
    const ability = abilityOverride || selectClassAbility(attacker, {
      distance: dist,
      targetHpRatio: target ? (target.hp / Math.max(1, target.maxHp)) : 0.7,
      targetDmgPct: target ? (target.dmgPct || 0) : 0,
      nearbyEnemyCount,
      incomingThreat: attacker.hitFlash > 0 || attacker.hitstun > 0 || nearbyEnemyCount >= 2,
      isFinishingKo: Boolean(opts.isFinishingKo),
      activeFinisherCount,
      maxConcurrentFinishers: 1,
      finisherCooldownRemaining,
      forceUltimate: Boolean(opts.forceUltimate),
    });
    if (!ability) return null;

    if (isUltimateFinisherMove(ability.moveId)) {
      const fxDur = getFinisherVfxDurationSec(ability.moveId);
      activeFinisherSpotlight = {
        moveId: ability.moveId,
        attackerId: attacker.id,
        targetId: target?.id || null,
        endsAt: clock + fxDur,
        isUltimate: true,
      };
      finisherGlobalCooldownUntil = clock + fxDur + 2.8;
    }

    const nowSec = performance.now() / 1000;
    attacker.energy = Math.max(0, (attacker.energy || 0) - (opts.free ? 0 : ability.energyCost));
    if (!attacker.cooldowns) attacker.cooldowns = new Map();
    attacker.cooldowns.set(ability.moveId, ability.cooldownSec);
    attacker.lastMoveId = ability.moveId;
    attacker.abilityIndex = (attacker.abilityIndex || 0) + 1;
    attacker.activeAbilityName = ability.name;
    attacker.activeAbilityUntil = nowSec + 2.6;
    attacker.activeAbilityElement = ability.element;
    attacker.ribbonAttackKind = ability.animationKind;
    attacker.attackAnim = ability.isUltimate ? 0.48 : 0.34;
    attacker.attackCd = Math.max(3.2, Math.min(5.4, ability.cooldownSec * 1.15));
    if (!opts.isFinishingKo && !opts.free) {
      nextAmbientAbilityAt = clock + (ability.isUltimate ? 3.4 : 2.4);
    }
    if (target) attacker.facing = target.x >= attacker.x ? 1 : -1;

    // 1. Heal Sustain (Forest Ranger: heal_spores)
    if (ability.isHeal) {
      const healAmt = Math.round(attacker.maxHp * 0.22);
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + healAmt);
      attacker.dmgPct = Math.max(0, Math.round(attacker.dmgPct - 18));
      attacker.statuses?.delete("burn");
      attacker.statuses?.delete("rooted");
      ribbonStage.triggerAbilityVfx(attacker, attacker, ability, fighters, {});
      spawnDamagePopup(attacker.x, attacker.y - 72, healAmt, "heal");
      showCastBanner(attacker, ability, null);
      hudDirtyAt = 0;
      return ability;
    }

    // 2. Reactive Defense (Paladin Champion: perfect_parry)
    if (ability.isDefense) {
      applyStatusEffect(attacker, STATUS_EFFECT_META.parry);
      ribbonStage.triggerAbilityVfx(attacker, target || attacker, ability, fighters, {});
      if (target && !target.koState && dist <= 130) {
        const riposteDmg = Math.max(10, Math.round(attacker.stats.atk * 0.48));
        applyHit(attacker, target, riposteDmg, true, false, ability);
      }
      showCastBanner(attacker, ability, STATUS_EFFECT_META.parry);
      hudDirtyAt = 0;
      return ability;
    }

    // 3. Mobility Reposition (Arcane Sage: blink_step, Forest Ranger: dash_trail)
    if (ability.isMobility) {
      const fromX = attacker.x;
      const fromY = attacker.y;
      const awayDir = target ? (attacker.x >= target.x ? 1 : -1) : attacker.facing;
      const jumpDist = ability.moveId === "blink_step" ? 135 : 95;
      attacker.x = clamp(attacker.x + awayDir * jumpDist, 118, STAGE_W - 118);
      attacker.vx = awayDir * 120;
      ribbonStage.triggerAbilityVfx(attacker, target || attacker, ability, fighters, { fromX, fromY });
      showCastBanner(attacker, ability, null);
      hudDirtyAt = 0;
      return ability;
    }

    // 4. Offensive / Zone / Control / Ultimate Cast
    if (target && !target.koState) {
      const isCrit = Boolean(opts.isFinishingKo) || ability.isUltimate || (Math.random() * 100 < attacker.stats.critPct);
      let dmg = Math.max(8, Math.round(attacker.stats.atk * 0.42 * ability.damageMultiplier * (isCrit ? 1.32 : 1)));
      if (target.statuses?.has("shocked")) dmg = Math.round(dmg * 1.18);
      if (target.statuses?.has("parry")) {
        dmg = Math.max(4, Math.round(dmg * 0.45));
      }
      applyHit(attacker, target, dmg, isCrit, Boolean(opts.isFinishingKo), ability);

      // Multi-target / AoE secondary splashes (Gravity Well pull, Chain Lightning jump, Flame Whirl, Overgrowth, Meteor Call)
      const isMulti = ability.moveId === "gravity_well" || ability.moveId === "chain_lightning" || ability.moveId === "flame_whirl" || ability.moveId === "overgrowth" || ability.moveId === "meteor_call" || ability.moveId === "spore_cloud_burst";
      if (isMulti) {
        let splashHits = 0;
        for (const other of fighters.values()) {
          if (other.id === attacker.id || other.id === target.id || other.koState || splashHits >= 2) continue;
          const od = Math.hypot(other.x - target.x, other.y - target.y);
          if (od <= 175) {
            const splashDmg = Math.max(5, Math.round(dmg * 0.55));
            other.hp = Math.max(12, other.hp - splashDmg);
            other.dmgPct = Math.min(999, Math.round(other.dmgPct + splashDmg * 0.7));
            other.hitFlash = 0.14;
            if (ability.moveId === "gravity_well") {
              other.vx = Math.sign(target.x - other.x) * 240;
              other.vy = -120;
            }
            spawnDamagePopup(other.x + (splashHits - 0.5) * 10, other.y - 62, splashDmg, "hit");
            if (ability.statusEffect) applyStatusEffect(other, ability.statusEffect);
            splashHits += 1;
          }
        }
      }
      if (ability.isUltimate) {
        hitFreeze = Math.max(hitFreeze, 0.055);
        shakeTime = Math.max(shakeTime, 0.24);
        shakeAmp = Math.max(shakeAmp, 6.8);
      }
      showCastBanner(attacker, ability, ability.statusEffect);
    }
    hudDirtyAt = 0;
    return ability;
  }

  function applyHit(attacker, defender, dmg, isCrit, isFinishingKo = false, ability = null) {
    const dir = defender.x >= attacker.x ? 1 : -1;
    defender.hitFlash = 0.18;
    defender.hitstun = isFinishingKo ? 1.2 : 0.2;
    defender.dmgPct = Math.min(999, Math.round(defender.dmgPct + dmg * (isCrit ? 1.35 : 0.92)));
    defender.hp = Math.max(isFinishingKo ? 0 : 12, defender.hp - dmg);

    const kbScale = (0.72 + defender.dmgPct / 170) * attacker.stats.knockback;
    const attackSequence = Number.isInteger(attacker.vfxSequence) ? attacker.vfxSequence++ : 0;
    const attackStyle = selectAttackVfxStyle(attacker.id, attackSequence, isCrit || isFinishingKo);
    const resolvedAbility = ability || describeClassAbility(attacker.archetypeId || "paladinChampion", attacker.combatMoves?.[attacker.combatMoveIndex++ % Math.max(1, attacker.combatMoves?.length || 1)] || SIGNATURE_MOVES_BY_ID.claymore_arc_slash);
    const chosenMove = resolvedAbility?.move || null;
    const isFinisher = Boolean(chosenMove && isFinisherMove(chosenMove.id));
    const useRingOut = isFinisher
      ? true
      : ((session.state.round % 2 === 1) || defender.x < 280 || defender.x > STAGE_W - 280);
    const deferToFinisherThrow = Boolean(isFinishingKo && isFinisher && useRingOut);

    if (chosenMove) {
      ribbonStage.triggerAbilityVfx(attacker, defender, resolvedAbility, fighters, {
        isFinishingKo,
        deferDefeatVfx: deferToFinisherThrow,
        damage: dmg,
      });
      combatVfx.handleEvent({
        type: (isFinishingKo && !deferToFinisherThrow) ? "defeat" : "hit",
        fighterId: attacker.id,
        character: attacker.archetypeId || attacker.combatProfile?.id || "paladinChampion",
        weaponId: resolvedAbility.weaponId || attacker.combatWeaponId,
        moveId: chosenMove.id,
        element: chosenMove.element || attacker.combatElement || "physical",
        damage: dmg,
        impactPoint: { x: defender.x, y: defender.y - 32 },
        vfxSpec: (isFinishingKo && !deferToFinisherThrow) ? SIGNATURE_MOVES_BY_ID.defeat_dissolve.vfxSpec : chosenMove.vfxSpec,
      }, combatVfxStubRuntime);
      if (!isFinishingKo && resolvedAbility.statusEffect) {
        applyStatusEffect(defender, resolvedAbility.statusEffect);
      }
    }

    if (isFinishingKo) {
      spawnDamagePopup(defender.x, defender.y - 70, dmg, "crit");
      hitFreeze = 0.085;
      shakeTime = 0.28;
      shakeAmp = 8.5;
      spawnSlash(attacker.x, attacker.y, dir, "#fde047", true, attackStyle);
      spawnLootOrbs(defender.x, defender.y - 28, attacker.id, attacker.desk.css, 7);

      if (deferToFinisherThrow) {
        // Phase A — Impact Hold inside peak of the finisher VFX;
        // Phase B launches the warrior out of the ring right before the effect dies (~78% lifetime).
        const schedule = computeFinisherRingOutSchedule(chosenMove.id);
        // Finisher VFX now plays ARENA_VFX_TIME_SCALE x faster, so shrink the impact hold
        // by the same factor: the warrior is still launched at ~78% of the (faster) VFX
        // lifetime instead of hanging frozen after the effect has already faded.
        const vfxSpeed = ribbonStage.vfx3d?.vfxTimeScale || ARENA_VFX_TIME_SCALE;
        const nearerEdgeDir = defender.x < STAGE_W * 0.5 ? -1 : 1;
        const throwDir = (defender.x < 260 || defender.x > STAGE_W - 260) ? nearerEdgeDir : dir;
        defender.koState = "finisher_hold";
        defender.koTimer = 0;
        defender.finisherHoldDuration = schedule.holdDurationSec / vfxSpeed;
        defender.finisherEffectDuration = schedule.effectDurationSec / vfxSpeed;
        defender.finisherMoveId = chosenMove.id;
        defender.finisherMoveName = chosenMove.name;
        defender.finisherElement = chosenMove.element || "divine";
        defender.finisherThrowDir = throwDir;
        defender.finisherAnchorX = defender.x;
        defender.finisherAnchorY = defender.y;
        defender.vx = 0;
        defender.vy = 0;
        defender.hitFlash = schedule.holdDurationSec;
        defender.hitstun = schedule.holdDurationSec + 0.45;
        if (activeClash && activeClash.loserId === defender.id) {
          activeClash.minEndElapsed = Math.max(activeClash.minEndElapsed || 1.7, activeClash.elapsed + schedule.holdDurationSec + 1.15);
        }
      } else if (useRingOut && maybeStartRingSmash(defender, Boolean(isFinishingKo || isFinisher || isCrit))) {
        // rare Ring Smash instead of a normal ring-out
      } else if (useRingOut) {
        defender.koState = "launched";
        defender.koTimer = 0;
        defender.onGround = false;
        defender.launchSpinDir = dir;
        defender.vx = dir * (690 + Math.random() * 110);
        defender.vy = -500 - Math.random() * 90;
        spawnParticles(defender.x, defender.y - 34, "#fde047", 22, 330);
      } else {
        defender.koState = "slain";
        defender.koTimer = 0;
        defender.vx = dir * 80;
        defender.vy = -130;
        spawnParticles(defender.x, defender.y - 34, "#f87171", 26, 290);
        spawnParticles(defender.x, defender.y - 34, "#fde047", 14, 220);
      }
    } else {
      defender.vx = dir * (155 + 125 * kbScale);
      defender.vy = -(135 + 88 * kbScale);
      defender.onGround = false;
      spawnSlash(attacker.x, attacker.y, dir, isCrit ? "#fde047" : attacker.desk.css, isCrit, attackStyle);
      spawnParticles(defender.x, defender.y - 32, isCrit ? "#fde047" : attacker.desk.css, isCrit ? 12 : 7, 195);
      if (isCrit) {
        shakeTime = Math.max(shakeTime, 0.1);
        shakeAmp = Math.max(shakeAmp, 4);
      }
      spawnDamagePopup(defender.x, defender.y - 66, dmg, isCrit ? "crit" : "hit");
    }
    hudDirtyAt = 0;
  }

  // =========================================================================
  // TOP VS BAR & BOTTOM TOP-10 SMASH ROSTER STRIP
  // =========================================================================
  function renderVsBar() {
    const entry = activeClash?.entry || lastShownDuel;
    vsLeft.replaceChildren();
    vsCenter.replaceChildren();
    vsRight.replaceChildren();

    if (!entry) {
      const top2 = session.getAlive().sort((a, b) => b.effectivePower - a.effectivePower).slice(0, 2);
      if (top2.length >= 2) {
        const [a, b] = top2;
        vsLeft.append(
          el("span", { class: "vi-vs-role is-challenger" }, "⚔ #2 CHALLENGER · " + b.effectivePower + " REL"),
          el("strong", { class: "vi-vs-headline" }, truncate(b.shortTitle || b.title, 46)),
        );
        vsCenter.append(
          el("span", { class: "vi-vs-badge" }, "TOP 10 LIVE BRAWL"),
          el("span", { class: "vi-vs-edge" }, "10 live updates fighting for relevancy"),
        );
        vsRight.append(
          el("span", { class: "vi-vs-role is-champ" }, "👑 #1 SUMMIT · " + a.effectivePower + " REL"),
          el("strong", { class: "vi-vs-headline" }, truncate(a.shortTitle || a.title, 46)),
        );
      }
      return;
    }

    const attackerIsWinner = entry.attackerId === entry.winnerId;
    const leftC = attackerIsWinner ? entry.winner : entry.loser;
    const rightC = attackerIsWinner ? entry.loser : entry.winner;
    const leftPwr = attackerIsWinner ? (entry.winnerPowerBefore ?? entry.winnerPower) : entry.loserPower;
    const rightPwr = attackerIsWinner ? entry.loserPower : (entry.winnerPowerBefore ?? entry.winnerPower);

    vsLeft.className = "vi-smash-vs-side is-left" + (attackerIsWinner ? " is-winner" : " is-defeated");
    vsRight.className = "vi-smash-vs-side is-right" + (!attackerIsWinner ? " is-winner" : " is-defeated");

    vsLeft.append(
      el("span", { class: "vi-vs-role" + (attackerIsWinner ? " is-win-tag" : "") },
        (attackerIsWinner ? "🏆 SURVIVED · " : "💀 KO'd · ") + "LV " + leftC.level + " · " + leftPwr + " REL"),
      el("strong", { class: "vi-vs-headline" }, truncate(leftC.shortTitle || leftC.title, 44)),
    );

    const phaseLabel = activeClash
      ? (activeClash.koTriggered ? "💥 FELL FROM TOP 10 · R" + entry.round : "⚔ CLASHING · R" + entry.round)
      : "★ R" + entry.round + " RELEVANCY KO";

    vsCenter.append(
      el("span", { class: "vi-vs-badge" + (activeClash ? " is-live" : "") }, phaseLabel),
      el("span", { class: "vi-vs-edge" }, buildEdgeTag(entry)),
    );

    vsRight.append(
      el("span", { class: "vi-vs-role" + (!attackerIsWinner ? " is-win-tag" : "") },
        (!attackerIsWinner ? "🏆 SURVIVED · " : "💀 KO'd · ") + "LV " + rightC.level + " · " + rightPwr + " REL"),
      el("strong", { class: "vi-vs-headline" }, truncate(rightC.shortTitle || rightC.title, 44)),
    );
  }

  function renderSmashHud() {
    const alive = getArenaRoster().sort((a, b) => b.effectivePower - a.effectivePower);
    const top10 = alive.slice(0, TOP_N);
    const currentLeader = top10[0] || null;
    const champId = currentLeader?.id;
    const orderKey = top10.map((c) => c.id).join(",");
    const orderChanged = orderKey !== lastHudOrderKey;

    if (orderChanged) {
      lastHudOrderKey = orderKey;
      const keepIds = new Set(top10.map((c) => c.id));
      for (const [id, entry] of hudSlotEls.entries()) {
        if (!keepIds.has(id)) {
          entry.slot.remove();
          hudSlotEls.delete(id);
        }
      }
    }

    const orderedNodes = orderChanged ? [] : null;
    top10.forEach((c, idx) => {
      const f = fighters.get(c.id);
      const dk = deskInfo(c.desk);
      const sprKey = spriteKeyForContender(c, idx);
      const isChamp = c.id === champId;
      const isSel = c.id === selectedId;
      const isDueling = Boolean(activeClash && (c.id === activeClash.winnerId || c.id === activeClash.loserId));
      const hpPct = f ? clamp(Math.round((f.hp / Math.max(1, f.maxHp)) * 100), 6, 100) : 100;
      const dmgPct = f ? Math.round(f.dmgPct) : 0;
      const tint = RANK_TINTS[idx % RANK_TINTS.length];
      const accent = isChamp ? "#fbbf24" : tint;

      let entry = hudSlotEls.get(c.id);
      if (!entry) {
        const crownEl = el("span", { class: "vi-smash-crown" }, "👑");
        const imgEl = el("img", {
          src: ROSTER_GLYPHS[sprKey] || ROSTER_GLYPHS.geopolitics,
          alt: dk.role,
          class: "vi-smash-avatar",
          width: "34",
          height: "34",
          loading: "eager",
        });
        const rankEl = el("span", { class: "vi-smash-rank" });
        const lvEl = el("span", { class: "vi-smash-lv" });
        const pillEl = el("span", { class: "vi-smash-mini-pill" });
        const titleEl = el("div", { class: "vi-smash-slot-title" });
        const classTagEl = el("span", { class: "vi-smash-class-tag" });
        const statusRowEl = el("div", { class: "vi-smash-status-row" });
        const dmgNumEl = el("span", { class: "vi-smash-dmg-num" });
        const dmgWrapEl = el("div", { class: "vi-smash-dmg is-mini" }, [dmgNumEl]);
        const hpFillEl = el("span", { class: "vi-smash-hp-fill" });

        const slot = el("button", {
          type: "button",
          class: "vi-smash-slot vi-smash-slot-mini",
          onClick: () => {
            selectedId = c.id;
            persistedSelectedId = c.id;
            renderDeck();
            renderSmashHud();
          },
          onDblclick: () => onInspectSignal?.(c.signal),
        }, [
          el("div", { class: "vi-smash-slot-top" }, [
            el("div", { class: "vi-smash-avatar-wrap is-mini" }, [imgEl, crownEl]),
            el("div", { class: "vi-smash-slot-id" }, [
              el("div", { class: "vi-smash-slot-meta" }, [rankEl, lvEl, classTagEl, pillEl]),
              titleEl,
              statusRowEl,
            ]),
            dmgWrapEl,
          ]),
          el("div", { class: "vi-smash-hp-track" }, [hpFillEl]),
        ]);

        entry = {
          slot, crownEl, imgEl, rankEl, lvEl, classTagEl, statusRowEl, pillEl, titleEl, dmgWrapEl, dmgNumEl, hpFillEl,
          lastClass: "", lastAccent: "", lastRank: "", lastLv: "", lastClassKey: "", lastStatusKey: "", lastPill: "", lastTitle: "",
          lastDmgClass: "", lastDmg: -1, lastHp: -1, lastChamp: null, lastSrc: ROSTER_GLYPHS[sprKey] || ROSTER_GLYPHS.geopolitics,
        };
        hudSlotEls.set(c.id, entry);
      }

      const nextClass = "vi-smash-slot vi-smash-slot-mini"
        + (isChamp ? " is-champ" : "")
        + (isSel ? " is-selected" : "")
        + (isDueling ? " is-dueling" : "");
      if (entry.lastClass !== nextClass) {
        entry.slot.className = nextClass;
        entry.lastClass = nextClass;
      }
      if (entry.lastAccent !== accent) {
        entry.slot.style.setProperty("--fighter-accent", accent);
        entry.rankEl.style.color = accent;
        entry.hpFillEl.style.background = accent;
        entry.lastAccent = accent;
      }
      if (entry.lastChamp !== isChamp) {
        entry.crownEl.style.display = isChamp ? "" : "none";
        entry.lastChamp = isChamp;
      }
      const nextSrc = legacySpriteFallback() ? SPRITE_FILES[sprKey] : (ROSTER_GLYPHS[sprKey] || ROSTER_GLYPHS.geopolitics);
      if (entry.lastSrc !== nextSrc) {
        entry.imgEl.src = nextSrc;
        entry.lastSrc = nextSrc;
      }
      const nextRank = "#" + (idx + 1);
      if (entry.lastRank !== nextRank) {
        entry.rankEl.textContent = nextRank;
        entry.lastRank = nextRank;
      }
      const nextLv = c.effectivePower + " REL";
      if (entry.lastLv !== nextLv) {
        entry.lvEl.textContent = nextLv;
        entry.lastLv = nextLv;
      }
      const nextPill = compactStatPill(c);
      if (entry.lastPill !== nextPill) {
        entry.pillEl.textContent = nextPill;
        entry.lastPill = nextPill;
      }
      const nextTitle = truncate(c.shortTitle || c.title, 34);
      if (entry.lastTitle !== nextTitle) {
        entry.titleEl.textContent = nextTitle;
        entry.lastTitle = nextTitle;
      }
      const kit = f?.classKit || getClassKit(pickRibbonArchetype(c, { rank: idx + 1 }));
      const classKey = kit.id;
      if (entry.lastClassKey !== classKey) {
        entry.classTagEl.textContent = kit.icon + " " + kit.shortName;
        entry.classTagEl.style.color = kit.accent;
        entry.lastClassKey = classKey;
      }
      const nowSecHud = performance.now() / 1000;
      const activeCast = f && f.activeAbilityName && nowSecHud < f.activeAbilityUntil ? f.activeAbilityName : "";
      const activeStatuses = f?.statuses ? [...f.statuses.values()].map((s) => s.meta) : [];
      const statusKey = activeCast + "|" + activeStatuses.map((m) => m.id).join(",");
      if (entry.lastStatusKey !== statusKey) {
        entry.statusRowEl.replaceChildren();
        if (activeCast) {
          entry.statusRowEl.append(el("span", { class: "vi-smash-cast-pill" }, activeCast));
        }
        for (const sm of activeStatuses.slice(0, 2)) {
          entry.statusRowEl.append(el("span", {
            class: "vi-smash-status-badge",
            style: "color:" + sm.color + ";background:" + sm.bg,
          }, sm.label));
        }
        entry.lastStatusKey = statusKey;
      }
      const nextDmgClass = "vi-smash-dmg is-mini" + (dmgPct >= 80 ? " is-danger" : dmgPct >= 40 ? " is-warn" : "");
      if (entry.lastDmgClass !== nextDmgClass) {
        entry.dmgWrapEl.className = nextDmgClass;
        entry.lastDmgClass = nextDmgClass;
      }
      if (entry.lastDmg !== dmgPct) {
        entry.dmgNumEl.textContent = dmgPct + "%";
        entry.lastDmg = dmgPct;
      }
      if (entry.lastHp !== hpPct) {
        entry.hpFillEl.style.transform = "scaleX(" + (hpPct / 100).toFixed(3) + ")";
        entry.lastHp = hpPct;
      }
      if (orderedNodes) orderedNodes.push(entry.slot);
    });

    if (orderedNodes) smashHud.replaceChildren(...orderedNodes);
  }

  // =========================================================================
  // FOLLOWING FLOATING UPDATE CARDS (All 10 on desktop, tiered for clarity!)
  // =========================================================================
  function ensureCardForFighter(f, featured) {
    let entry = cardEls.get(f.id);
    if (!entry) {
      const root = el("button", {
        type: "button",
        class: "vi-warrior-card",
        onClick: () => {
          selectedId = f.id;
          persistedSelectedId = f.id;
          renderDeck();
          renderSmashHud();
        },
        onDblclick: () => onInspectSignal?.(f.contender.signal),
        onPointerenter: () => { hoveredId = f.id; },
        onPointerleave: () => { if (hoveredId === f.id) hoveredId = null; },
      });
      const lvEl = el("span", { class: "vi-wc-lv" });
      const deskEl = el("span", { class: "vi-wc-desk" });
      const headRow = el("div", { class: "vi-wc-head" }, [lvEl, deskEl]);
      const titleEl = el("div", { class: "vi-wc-title" });
      const barWrap = el("div", { class: "vi-wc-bar" });
      const hpFill = el("span", { class: "vi-wc-bar-fill" });
      barWrap.append(hpFill);
      const footEl = el("div", { class: "vi-wc-foot" });
      root.append(headRow, titleEl, barWrap, footEl);
      cardLayer.append(root);
      entry = {
        root, headRow, lvEl, deskEl, titleEl, hpFill, footEl,
        x: 0, y: 0, initialized: false,
        lastClass: "", lastAccent: "", lastLv: "", lastDesk: "",
        lastTitle: "", lastHpPct: -1, lastFoot: "", lastVisible: true,
        lastW: 0, lastTx: -9999, lastTy: -9999,
      };
      cardEls.set(f.id, entry);
    }

    const c = f.contender;
    const isChamp = f.rank === 1;
    const isDueling = Boolean(activeClash && (c.id === activeClash.winnerId || c.id === activeClash.loserId));
    const accent = isChamp ? "#fbbf24" : f.tint;

    const nextClass = "vi-warrior-card"
      + (featured ? " is-featured" : " is-compact")
      + (isChamp ? " is-champ" : "")
      + (isDueling ? " is-dueling" : "")
      + (c.id === selectedId ? " is-selected" : "");
    if (entry.lastClass !== nextClass) {
      entry.root.className = nextClass;
      entry.lastClass = nextClass;
    }
    if (entry.lastAccent !== accent) {
      entry.root.style.setProperty("--wc-accent", accent);
      entry.deskEl.style.color = accent;
      entry.hpFill.style.background = accent;
      entry.lastAccent = accent;
    }

    const nextLv = (isChamp ? "👑 " : "") + "#" + f.rank + " · " + c.effectivePower + " REL";
    if (entry.lastLv !== nextLv) {
      entry.lvEl.textContent = nextLv;
      entry.lastLv = nextLv;
    }
    const nextDesk = compactStatPill(c);
    if (entry.lastDesk !== nextDesk) {
      entry.deskEl.textContent = nextDesk;
      entry.lastDesk = nextDesk;
    }
    const nextTitle = truncate(c.shortTitle || c.title, featured ? 36 : 24);
    if (entry.lastTitle !== nextTitle) {
      entry.titleEl.textContent = nextTitle;
      entry.lastTitle = nextTitle;
    }
    const hpPct = clamp(Math.round((f.hp / Math.max(1, f.maxHp)) * 100), 5, 100);
    if (entry.lastHpPct !== hpPct) {
      entry.hpFill.style.transform = "scaleX(" + (hpPct / 100).toFixed(3) + ")";
      entry.lastHpPct = hpPct;
    }
    const nextFoot = featured ? (Math.round(f.dmgPct) + "% DMG · " + truncate(extractLiveMetricText(c), 20)) : "";
    if (entry.lastFoot !== nextFoot) {
      entry.footEl.textContent = nextFoot;
      entry.lastFoot = nextFoot;
    }

    return entry;
  }

  function updateFollowingCards(dt) {
    const stageRectW = stageCssW || STAGE_W;
    const stageRectH = stageCssH || STAGE_H;
    const compactVp = stageRectW < 640;

    const activeFighters = [];
    for (const f of fighters.values()) {
      if (!f.koState) activeFighters.push(f);
    }

    let visibleList = activeFighters;
    if (compactVp) {
      const priority = (f) => {
        if (activeClash && (f.id === activeClash.winnerId || f.id === activeClash.loserId)) return 10000 - f.rank;
        if (f.id === selectedId) return 5000;
        return 1000 - f.rank;
      };
      visibleList = [...activeFighters].sort((a, b) => priority(b) - priority(a)).slice(0, 3);
    }

    const visibleSet = new Set(visibleList.map((f) => f.id));
    for (const [id, entry] of cardEls.entries()) {
      const shouldShow = visibleSet.has(id);
      if (entry.lastVisible !== shouldShow) {
        entry.root.style.display = shouldShow ? "" : "none";
        entry.lastVisible = shouldShow;
      }
    }

    const scaleX = stageRectW / STAGE_W;
    const scaleY = stageRectH / STAGE_H;
    const invScaleX = STAGE_W / stageRectW;
    const invScaleY = STAGE_H / stageRectH;
    const padX = 8;
    const padTop = 8;
    const padBottom = 30;

    const placed = [];
    for (const f of visibleList) {
      const isDueling = Boolean(activeClash && (f.id === activeClash.winnerId || f.id === activeClash.loserId));
      const featured = !compactVp && (f.rank <= 3 || isDueling || f.id === selectedId || f.id === hoveredId);
      const cardW = compactVp ? Math.min(134, Math.floor(stageRectW * 0.36)) : (featured ? 158 : 126);

      const entry = ensureCardForFighter(f, featured);
      if (!entry.lastVisible) {
        entry.root.style.display = "";
        entry.lastVisible = true;
      }
      if (entry.lastW !== cardW) {
        entry.root.style.width = cardW + "px";
        entry.lastW = cardW;
      }
      // Use the card's real rendered height (featured cards with wrapped titles run
      // ~78px, taller than any fixed estimate) so de-overlap uses true boxes.
      const measuredH = entry.root.offsetHeight;
      const cardH = measuredH > 0 ? measuredH : (compactVp ? 46 : (featured ? 78 : 42));

      const fx = Number.isFinite(f.renderX) ? f.renderX : f.x;
      const fy = Number.isFinite(f.renderY) ? f.renderY : f.y;
      const sx = fx * scaleX;
      const sy = fy * scaleY;
      const warriorTopY = sy - (compactVp ? 50 : (f.rank === 1 ? 76 : 64));

      let tx = clamp(sx - cardW / 2, padX, stageRectW - cardW - padX);
      let ty = warriorTopY - cardH - 12;
      if (ty < padTop + 2) {
        ty = clamp(sy - cardH * 0.7, padTop + 2, stageRectH - cardH - padBottom);
        tx = sx >= stageRectW * 0.5
          ? clamp(sx + 44, padX, stageRectW - cardW - padX)
          : clamp(sx - cardW - 44, padX, stageRectW - cardW - padX);
      } else {
        ty = clamp(ty, padTop, stageRectH - cardH - padBottom);
      }

      placed.push({ f, entry, sx, sy: warriorTopY, w: cardW, h: cardH, tx, ty });
    }

    // Screen-space de-overlap on the TARGET positions (not the lerped display
    // positions), so cards settle into a stable, non-overlapping layout instead of
    // the follow-lerp and a weak partial push fighting each other every frame.
    const gap = 6;
    const maxX = (p) => Math.max(padX, stageRectW - p.w - padX);
    const maxY = (p) => Math.max(padTop, stageRectH - p.h - padBottom);
    const clampP = (p) => {
      p.tx = clamp(p.tx, padX, maxX(p));
      p.ty = clamp(p.ty, padTop, maxY(p));
    };
    const overlapsCard = (p, x, y, q) =>
      x < q.tx + q.w + gap && x + p.w + gap > q.tx && y < q.ty + q.h + gap && y + p.h + gap > q.ty;
    // Lower rank number = higher priority; it keeps its spot, the other card moves.
    const order = [...placed].sort((a, b) => a.f.rank - b.f.rank);
    for (let iter = 0; iter < 6; iter += 1) {
      let movedAny = false;
      for (let i = 0; i < order.length; i += 1) {
        const a = order[i];
        for (let j = i + 1; j < order.length; j += 1) {
          const b = order[j];
          if (!overlapsCard(b, b.tx, b.ty, a)) continue;
          movedAny = true;
          const cands = [
            { x: b.tx, y: a.ty - b.h - gap },
            { x: a.tx + a.w + gap, y: b.ty },
            { x: a.tx - b.w - gap, y: b.ty },
            { x: b.tx, y: a.ty + a.h + gap },
          ];
          let best = null;
          for (const c of cands) {
            if (c.x < padX - 0.5 || c.x > maxX(b) + 0.5 || c.y < padTop - 0.5 || c.y > maxY(b) + 0.5) continue;
            let hits = 0;
            for (const o of placed) {
              if (o !== b && overlapsCard(b, c.x, c.y, o)) hits += 1;
            }
            const dist = Math.abs(c.x - b.tx) + Math.abs(c.y - b.ty);
            const score = hits * 10000 + dist;
            if (!best || score < best.score) best = { x: c.x, y: c.y, score };
          }
          if (best) {
            b.tx = best.x;
            b.ty = best.y;
          } else {
            const ox = Math.min(a.tx + a.w + gap, b.tx + b.w + gap) - Math.max(a.tx, b.tx);
            const oy = Math.min(a.ty + a.h + gap, b.ty + b.h + gap) - Math.max(a.ty, b.ty);
            if (ox < oy) b.tx += b.tx + b.w / 2 >= a.tx + a.w / 2 ? ox : -ox;
            else b.ty += b.ty + b.h / 2 >= a.ty + a.h / 2 ? oy : -oy;
            clampP(b);
          }
        }
      }
      if (!movedAny) break;
    }

    // Keep cards off the fighters' bodies (sprite + rank badge), moving the card only.
    for (let iter = 0; iter < 2; iter += 1) {
      for (const p of order) {
        for (const w of activeFighters) {
          const wx = (Number.isFinite(w.renderX) ? w.renderX : w.x) * scaleX;
          const wy = (Number.isFinite(w.renderY) ? w.renderY : w.y) * scaleY;
          const wbL = wx - 28;
          const wbR = wx + 28;
          const wbT = wy - 66;
          const wbB = wy;
          const ox = Math.min(p.tx + p.w + 4, wbR) - Math.max(p.tx - 4, wbL);
          const oy = Math.min(p.ty + p.h + 4, wbB) - Math.max(p.ty - 4, wbT);
          if (ox > 0 && oy > 0) {
            if (p.ty + p.h / 2 < wy - 34 && p.ty - oy >= padTop) p.ty -= oy;
            else if (p.tx + p.w / 2 >= wx) p.tx += ox;
            else p.tx -= ox;
            clampP(p);
          }
        }
      }
    }
    // Final card-vs-card pass in case body avoidance pushed cards together.
    for (let iter = 0; iter < 4; iter += 1) {
      let movedAny = false;
      for (let i = 0; i < order.length; i += 1) {
        const a = order[i];
        for (let j = i + 1; j < order.length; j += 1) {
          const b = order[j];
          if (!overlapsCard(b, b.tx, b.ty, a)) continue;
          const ox = Math.min(a.tx + a.w + gap, b.tx + b.w + gap) - Math.max(a.tx, b.tx);
          const oy = Math.min(a.ty + a.h + gap, b.ty + b.h + gap) - Math.max(a.ty, b.ty);
          const tryY = b.ty + (b.ty + b.h / 2 >= a.ty + a.h / 2 ? oy : -oy);
          const tryX = b.tx + (b.tx + b.w / 2 >= a.tx + a.w / 2 ? ox : -ox);
          if (oy <= ox && tryY >= padTop && tryY <= maxY(b)) b.ty = tryY;
          else if (tryX >= padX && tryX <= maxX(b)) b.tx = tryX;
          else if (tryY >= padTop && tryY <= maxY(b)) b.ty = tryY;
          movedAny = true;
        }
      }
      if (!movedAny) break;
    }

    // The resolved targets are already de-overlapped. Card updates can be sparse
    // (software GL / throttled paints), so a partial follow-lerp could stall
    // mid-way and leave cards overlapping. Ease toward the target, but never
    // trail it by more than a few px, and snap small deltas.
    const lerp = Math.min(1, dt * 10);
    const maxTrail = 1;
    for (const p of placed) {
      const entry = p.entry;
      if (entry.initialized) {
        entry.x += (p.tx - entry.x) * lerp;
        entry.y += (p.ty - entry.y) * lerp;
      }
      entry.initialized = true;
      if (!Number.isFinite(entry.x) || Math.abs(p.tx - entry.x) > maxTrail) entry.x = p.tx - Math.sign(p.tx - entry.x) * maxTrail;
      if (!Number.isFinite(entry.y) || Math.abs(p.ty - entry.y) > maxTrail) entry.y = p.ty - Math.sign(p.ty - entry.y) * maxTrail;
      if (Math.abs(p.tx - entry.x) < 0.5) entry.x = p.tx;
      if (Math.abs(p.ty - entry.y) < 0.5) entry.y = p.ty;
    }

    const tethers = [];
    for (const p of placed) {
      const nx = Math.round(p.entry.x * 2) / 2;
      const ny = Math.round(p.entry.y * 2) / 2;
      if (Math.abs(nx - p.entry.lastTx) >= 0.4 || Math.abs(ny - p.entry.lastTy) >= 0.4) {
        p.entry.root.style.transform = "translate3d(" + nx + "px," + ny + "px,0)";
        p.entry.lastTx = nx;
        p.entry.lastTy = ny;
      }
      tethers.push({
        x1: (nx + p.w * 0.5) * invScaleX,
        y1: (ny + p.h) * invScaleY,
        x2: p.sx * invScaleX,
        y2: (p.sy + 4) * invScaleY,
        color: p.f.rank === 1 ? "#fbbf24" : p.f.tint,
      });
    }
    latestTethers = tethers;
  }

  // =========================================================================
  // LOWER DECK: SELECTED UPDATE DOSSIER + TOP-5 STANDINGS + KO LEDGER
  // =========================================================================
  function renderDeck() {
    const alive = getArenaRoster().sort((a, b) => b.effectivePower - a.effectivePower);
    const top10 = alive.slice(0, TOP_N);
    const rosterSet = new Set(arenaRoster);
    const bench = session.state.contenders.filter((c) => !rosterSet.has(c.id) && !c.pulseDeparted && (c.alive || c.eliminatedRound != null)).length;
    const champ = top10[0] || session.getChampion();
    const focused = top10.find((c) => c.id === selectedId) || champ;

    statusPill.textContent = "R" + session.state.round + " · TOP " + top10.length + " (+" + bench + " WAITING)";

    champCol.replaceChildren();
    if (focused) {
      const segs = computeSegments(focused);
      const st = computeFighterStats(focused);
      const rankNum = Math.max(1, top10.findIndex((c) => c.id === focused.id) + 1);
      const isChamp = rankNum === 1;
      const dk = deskInfo(focused.desk);

      const champHead = el("div", { class: "vi-champ-head" }, [
        el("span", { class: "vi-champ-kicker" }, isChamp ? "👑 #1 SUMMIT LEADER · REIGNING UPDATE" : "🍄 #" + rankNum + " SELECTED UPDATE · " + dk.role.toUpperCase()),
        el("div", { class: "msh-card-foot-actions" }, [
          el("span", { class: "vi-lv-pill is-" + focused.levelTier }, "LV " + focused.level + " " + focused.levelTag + " · " + focused.effectivePower + " REL"),
          createShareButton(
            () => ({
              ...(focused.signal || {}),
              id: focused.signal?.id || focused.id,
              title: focused.signal?.title || focused.title,
              pmMatch: focused.pmMatch || focused.signal?.pmMatch || null,
              effectivePower: focused.effectivePower,
            }),
            { label: "Share", title: "Share this Battle Arena leader to X & social" },
          ),
        ]),
      ]);
      const champTitle = el("button", {
        type: "button",
        class: "vi-champ-title-btn",
        onClick: () => onInspectSignal?.(focused.signal),
      }, focused.title);

      const mathLine = el("div", { class: "vi-champ-math" }, [
        el("span", {}, "HP " + st.maxHp + " (Base " + segs.base + ")"),
        el("span", { class: "is-cluster" }, "ATK " + st.atk + (segs.cluster ? " (+" + segs.cluster + ")" : "")),
        el("span", { class: "is-market" }, "CRIT " + st.critPct + "%"),
        el("span", { class: "is-surge" }, "SPD " + Math.round(st.spd / 10)),
        el("span", { class: "is-terr" }, "· " + (focused.conquests || 0) + " KO"),
      ]);

      const totP = Math.max(1, focused.effectivePower);
      const segBar = el("div", { class: "vi-seg-mini-bar", title: "Live relevancy stat breakdown" }, [
        el("span", { style: "width:" + ((segs.base / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.base.css }),
        segs.cluster ? el("span", { style: "width:" + ((segs.cluster / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.cluster.css }) : null,
        segs.market ? el("span", { style: "width:" + ((segs.market / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.market.css }) : null,
        segs.surge ? el("span", { style: "width:" + ((segs.surge / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.surge.css }) : null,
        segs.conquest ? el("span", { style: "width:" + ((segs.conquest / totP) * 100).toFixed(1) + "%;background:" + SEG_COLORS.conquest.css }) : null,
      ]);

      const evTags = el("div", { class: "vi-ev-tags" },
        (focused.unlockedEvidence || []).map((e) =>
          el("span", { class: "vi-ev-tag is-" + (e.tone || "accent"), title: e.detail || "" }, "+" + e.bonus + " " + e.label),
        ),
      );

      const selFighter = fighters.get(focused.id);
      const selKit = selFighter?.classKit || getClassKit(pickRibbonArchetype(focused, { rank: rankNum }));
      const abilityBar = el("div", { class: "vi-arena-ability-bar", "aria-label": selKit.name + " class abilities" }, [
        el("span", { class: "vi-ability-role-pill", style: "color:" + selKit.accent }, selKit.icon + " " + selKit.name + " · " + selKit.role),
        el("div", { class: "vi-ability-btns" }, selKit.moveIds.map((moveId) => {
          const mv = SIGNATURE_MOVES_BY_ID[moveId];
          if (!mv) return null;
          const desc = describeClassAbility(selKit.id, mv);
          return el("button", {
            type: "button",
            class: "vi-ability-btn" + (desc?.isUltimate ? " is-ult" : ""),
            title: mv.name + " (" + (mv.element || "physical") + ") — Cast now on Battle Arena",
            onClick: () => {
              const caster = fighters.get(focused.id);
              if (!caster || caster.koState) return;
              let nearest = null;
              let bestD = Infinity;
              for (const other of fighters.values()) {
                if (other.id === caster.id || other.koState) continue;
                const d = Math.hypot(other.x - caster.x, other.y - caster.y);
                if (d < bestD) { bestD = d; nearest = other; }
              }
              executeClassAbility(caster, nearest || caster, desc, { free: true });
              renderSmashHud();
            },
          }, mv.name);
        })),
      ]);
      champCol.append(champHead, champTitle, abilityBar, mathLine, segBar, evTags);

      // Preserve canonical bordered Polymarket / Kalshi Related Markets box!
      if (focused.pmMatch?.matches?.length) {
        const pmHost = el("div", { class: "vi-champ-pm" });
        mountSignalMarketStrip(pmHost, focused.signal, focused.pmMatch);
        champCol.append(pmHost);
      }
    }

    // 2. Top-5 Standings Rail
    contendersCol.replaceChildren();
    contendersCol.append(
      el("div", { class: "vi-col-head" }, [
        el("span", {}, "TOP-5 RELEVANCY LEADERS"),
        el("span", { class: "vi-col-sub" }, "REL · LV · EVIDENCE"),
      ]),
    );
    const maxPwr = Math.max(120, top10[0]?.effectivePower || 120);
    const list = el("div", { class: "vi-contender-list" });
    const shownEntry = activeClash?.entry || lastShownDuel;
    top10.slice(0, 5).forEach((c, idx) => {
      const segs = computeSegments(c);
      const dk = deskInfo(c.desk);
      const isFighting = shownEntry && (c.id === shownEntry.attackerId || c.id === shownEntry.defenderId);
      const row = el("button", {
        type: "button",
        class: "vi-contender-row" + (idx === 0 ? " is-champ" : "") + (isFighting ? " is-fighting" : ""),
        onClick: () => {
          selectedId = c.id;
          persistedSelectedId = c.id;
          renderDeck();
          renderSmashHud();
        },
        onDblclick: () => onInspectSignal?.(c.signal),
        onPointerenter: () => { hoveredId = c.id; },
        onPointerleave: () => { if (hoveredId === c.id) hoveredId = null; },
      }, [
        el("div", { class: "vi-contender-top" }, [
          el("span", { class: "vi-rank-num" }, "#" + (idx + 1)),
          el("span", { class: "vi-desk-badge", style: "color:" + dk.css }, dk.short),
          el("span", { class: "vi-contender-title" }, truncate(c.shortTitle || c.title, 46)),
          el("span", { class: "vi-contender-pwr" }, c.effectivePower),
        ]),
        el("div", { class: "vi-contender-bot" }, [
          el("div", { class: "vi-seg-mini-bar is-thin" }, [
            el("span", { style: "width:" + ((segs.base / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.base.css }),
            segs.cluster ? el("span", { style: "width:" + ((segs.cluster / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.cluster.css }) : null,
            segs.market ? el("span", { style: "width:" + ((segs.market / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.market.css }) : null,
            segs.surge ? el("span", { style: "width:" + ((segs.surge / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.surge.css }) : null,
            segs.conquest ? el("span", { style: "width:" + ((segs.conquest / maxPwr) * 100).toFixed(1) + "%;background:" + SEG_COLORS.conquest.css }) : null,
          ]),
          el("span", { class: "vi-contender-meta" }, "LV" + c.level + " · " + truncate(extractLiveMetricText(c), 24)),
        ]),
      ]);
      list.append(row);
    });
    contendersCol.append(list);

    // 3. Fallen / Relevancy KO Ledger
    logCol.replaceChildren();
    logCol.append(
      el("div", { class: "vi-col-head" }, [
        el("span", {}, "RELEVANCY KO LEDGER"),
        el("span", { class: "vi-col-sub" }, session.state.conqueredLedger.length + " FELL"),
      ]),
    );
    const logList = el("div", { class: "vi-log-list" });
    if (!session.state.combatLog.length) {
      logList.append(el("p", { class: "vi-log-empty" }, "Top 10 live updates brawling on Mycelium Battlefield…"));
    } else {
      for (const entry of session.state.combatLog.slice(0, 5)) {
        logList.append(
          el("div", { class: "vi-log-item" }, [
            el("div", { class: "vi-log-head" }, [
              el("span", { class: "vi-log-round" }, "R" + entry.round),
              el("strong", { class: "vi-log-win" }, entry.type === "challenger" ? "⚔ CHALLENGER · " + truncate(entry.winner.shortTitle || entry.winner.title, 26) : truncate(entry.winner.shortTitle || entry.winner.title, 38)),
              el("span", { class: "vi-log-score" }, (entry.winnerPowerBefore ?? entry.winnerPower) + " vs " + entry.loserPower),
            ]),
            el("div", { class: "vi-log-verdict" }, entry.type === "challenger" ? entry.reason : buildClashVerdict(entry)),
          ]),
        );
      }
    }
    logCol.append(logList);
  }

  // =========================================================================
  // 2.5D PLATFORMER PHYSICS & 10-WARRIOR DATA-STAT COMBAT AI
  // =========================================================================
  const choreographyDirector = createChoreographyDirector({
    getFighter: (id) => fighters.get(id),
    getSurfaceBounds: (fA, fB) => {
      const p = findPlatformAt(fA.x, fA.y) || findPlatformAt(fB.x, fB.y);
      if (p) return { minX: p.x + 18, maxX: p.x + p.w - 18 };
      return { minX: 54, maxX: STAGE_W - 54 };
    },
    onVfx: (ev, fA, fB) => {
      ribbonStage.triggerChoreoVfx(ev, fA, fB);
    },
    onCameraShake: (dur, amp) => {
      shakeTime = Math.max(shakeTime, dur);
      shakeAmp = Math.max(shakeAmp, amp);
    },
    onBeatDamage: (atk, def, dmgSpec) => {
      if (!atk || !def || def.koState) return;
      const hits = dmgSpec.hits || 1;
      for (let h = 0; h < hits; h += 1) {
        const amt = Math.max(5, Math.round(atk.stats.atk * 0.24 * (dmgSpec.mult || 0.7) / hits));
        def.hp = Math.max(14, def.hp - amt);
        def.dmgPct = Math.min(999, Math.round(def.dmgPct + amt * (dmgSpec.crit ? 1.15 : 0.75)));
        def.hitFlash = 0.14;
        spawnDamagePopup(def.x + (h - (hits - 1) * 0.5) * 14, def.y - 66 - h * 12, amt, dmgSpec.crit ? "crit" : "hit");
      }
      hudDirtyAt = 0;
    },
  });

  function stepPhysicsAndAI(dt) {
    if (hitFreeze > 0) {
      hitFreeze = Math.max(0, hitFreeze - dt);
      return;
    }

    const list = fighterStepScratch;
    list.length = 0;
    for (const fighter of fighters.values()) list.push(fighter);

    // Step synchronized multi-beat choreographed exchanges!
    choreographyDirector.step(dt, fighters, activeClash);

    // Advance active deterministic Relevancy Clash / Challenger KO with a 3-beat choreographed climax!
    if (activeClash) {
      activeClash.elapsed += dt;
      const wF = fighters.get(activeClash.winnerId);
      const lF = fighters.get(activeClash.loserId);
      if (wF && lF && !activeClash.koTriggered && !activeClash.choreoStarted) {
        const dx = lF.x - wF.x;
        const dy = lF.y - wF.y;
        wF.facing = dx >= 0 ? 1 : -1;
        lF.facing = dx >= 0 ? -1 : 1;
        if (Math.abs(dx) > 66) {
          wF.vx = Math.sign(dx) * Math.max(320, wF.stats.spd * 1.55);
          lF.vx = -Math.sign(dx) * Math.max(220, lF.stats.spd * 1.1);
        }
        if (dy < -45 && wF.onGround) {
          wF.vy = -580;
          wF.onGround = false;
        }
        if ((Math.abs(dx) < 92 && Math.abs(dy) < 76) || activeClash.elapsed > 0.65) {
          if (Math.abs(dx) > 96 || Math.abs(dy) > 76) {
            wF.x = clamp(lF.x - Math.sign(dx || 1) * 58, 60, STAGE_W - 60);
            wF.y = lF.y;
          }
          activeClash.choreoStarted = true;
          activeClash.minEndElapsed = Math.max(activeClash.minEndElapsed || 2.4, activeClash.elapsed + 2.2);
          choreographyDirector.startExchange(wF, lF, "clash_finisher_climax", {
            force: true,
            onFinishKo: (winner, loser) => {
              if (!activeClash || activeClash.koTriggered) return;
              activeClash.koTriggered = true;
              executeClassAbility(winner, loser, null, { isFinishingKo: true, free: true });
              renderVsBar();
              renderDeck();
              renderSmashHud();
            },
          });
        }
      } else if (activeClash.koTriggered && activeClash.elapsed > (activeClash.minEndElapsed || 2.1)) {
        activeClash = null;
        syncFightersFromSession();
        renderVsBar();
        renderSmashHud();
      }
    }

    for (const f of list) {
      if (f.respawnHalo > 0) f.respawnHalo = Math.max(0, f.respawnHalo - dt);
      if (f.attackCd > 0) f.attackCd = Math.max(0, f.attackCd - dt);
      if (f.attackAnim > 0) f.attackAnim = Math.max(0, f.attackAnim - dt);
      if (f.hitFlash > 0) f.hitFlash = Math.max(0, f.hitFlash - dt);
      if (f.hitstun > 0) f.hitstun = Math.max(0, f.hitstun - dt);
      if (f.dropThroughTimer > 0) f.dropThroughTimer = Math.max(0, f.dropThroughTimer - dt);
      if (f.localHitstop > 0) {
        f.localHitstop = Math.max(0, f.localHitstop - dt);
        continue;
      }

      // Phase A — Impact Hold inside peak of the Finisher VFX;
      // Phase B — Ring-Out Throw RIGHT BEFORE the finisher effect fades out!
      if (f.koState === "finisher_hold") {
        f.koTimer += dt;
        f.x = f.finisherAnchorX ?? f.x;
        f.y = f.finisherAnchorY ?? f.y;
        f.vx = 0;
        f.vy = 0;
        const holdDur = f.finisherHoldDuration || 1.15;
        if (f.koTimer >= holdDur) {
          const throwDir = f.finisherThrowDir || (f.x < STAGE_W / 2 ? -1 : 1);
          if (maybeStartRingSmash(f, true)) {
            // Rare dramatic Ring Smash instead of the sideways ring-out throw.
            shakeTime = Math.max(shakeTime, 0.2);
            shakeAmp = Math.max(shakeAmp, 7);
            hudDirtyAt = 0;
            continue;
          }
          f.koState = "launched";
          f.koTimer = 0;
          f.onGround = false;
          f.launchSpinDir = throwDir;
          f.vx = throwDir * (660 + Math.random() * 95);
          f.vy = -560 - Math.random() * 75;
          shakeTime = Math.max(shakeTime, 0.26);
          shakeAmp = Math.max(shakeAmp, 9.2);
          spawnParticles(f.x, f.y - 34, "#fde047", 24, 340);
          const koAbility = describeClassAbility(f.archetypeId || "paladinChampion", SIGNATURE_MOVES_BY_ID[UNIVERSAL_KO_MOVE_ID]);
          if (koAbility) {
            ribbonStage.triggerAbilityVfx(f, f, koAbility, fighters, { isFinishingKo: true });
          }
          hudDirtyAt = 0;
        }
        continue;
      }

      // Ring-Out Launch KO trajectory into blast zone!
      if (f.koState === "launched") {
        f.koTimer += dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.vy += GRAVITY * 0.56 * dt;
        if (Math.random() < 0.78) {
          particles.push({
            x: f.x, y: f.y - 28,
            vx: (Math.random() - 0.5) * 40,
            vy: (Math.random() - 0.5) * 40,
            r: 4.2,
            color: "#fde047",
            life: 0.3,
            maxLife: 0.3,
          });
        }
        if (f.x < -36 || f.x > STAGE_W + 36 || f.y < -48 || f.y > STAGE_H + 30 || f.koTimer > 1.15) {
          spawnBlastPillar(clamp(f.x, 12, STAGE_W - 12), clamp(f.y, 12, STAGE_H - 12), f.tint);
          f.koState = "gone";
          fighters.delete(f.id);
          const card = cardEls.get(f.id);
          if (card) { card.root.remove(); cardEls.delete(f.id); }
          syncFightersFromSession();
          renderSmashHud();
        }
        continue;
      }

      // Ring Smash KO: fly at the viewer -> splat on the glass -> slide down.
      if (isRingSmashState(f.koState)) {
        stepRingSmash(f, dt);
        continue;
      }

      // Slain-on-stage spore dissolve!
      if (f.koState === "slain") {
        f.koTimer += dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.vy += GRAVITY * 0.55 * dt;
        if (f.koTimer > 0.65) {
          spawnParticles(f.x, f.y - 24, "#f87171", 16, 200);
          f.koState = "gone";
          fighters.delete(f.id);
          const card = cardEls.get(f.id);
          if (card) { card.root.remove(); cardEls.delete(f.id); }
          syncFightersFromSession();
          renderSmashHud();
        }
        continue;
      }

      // Living fighters recover between hits. Higher Observatory ranks regenerate faster.
      // Damage percentage also decays, preventing knockback and the HUD meter from
      // accumulating indefinitely. KO/removal state is handled above and is untouched.
      const rankProgress = clamp((TOP_N - f.rank) / (TOP_N - 1), 0, 1);
      const healthRegenPerSecond = f.maxHp * (0.025 + rankProgress * 0.025);
      const damageRecoveryRate = 0.08 + rankProgress * 0.12;
      const damageRecoveryPerSecond = Math.max(2, f.dmgPct * damageRecoveryRate);
      f.hp = Math.min(f.maxHp, f.hp + healthRegenPerSecond * dt);
      f.dmgPct = Math.max(0, f.dmgPct - damageRecoveryPerSecond * dt);
      f.energy = Math.min(f.maxEnergy || 100, (f.energy || 0) + 14 * dt);
      if (f.cooldowns) {
        for (const [mid, cd] of f.cooldowns.entries()) {
          if (cd - dt <= 0) f.cooldowns.delete(mid);
          else f.cooldowns.set(mid, cd - dt);
        }
      }
      let statusSpeedMult = 1.0;
      if (f.statuses && f.statuses.size) {
        for (const [sid, stObj] of f.statuses.entries()) {
          stObj.remaining -= dt;
          if (sid === "burn") {
            f.hp = Math.max(12, f.hp - f.maxHp * (stObj.meta.dpsRatio || 0.03) * dt);
          }
          if (stObj.meta.speedMult != null) statusSpeedMult = Math.min(statusSpeedMult, stObj.meta.speedMult);
          if (stObj.remaining <= 0) f.statuses.delete(sid);
        }
      }
      if (castBannerHideAt && performance.now() > castBannerHideAt) {
        castBanner.classList.remove("is-visible");
        castBannerHideAt = 0;
      }

      const isLocked = (activeClash && !activeClash.koTriggered && (f.id === activeClash.winnerId || f.id === activeClash.loserId)) || choreographyDirector.isInExchange(f.id);
      if (f.hitstun <= 0 && !isLocked) {
        f.aiTimer -= dt;
        // Refresh the nearest target only when its timer expires; compute spacing in the same pass.
        let target = fighters.get(f.targetId);
        const refreshTarget = f.aiTimer <= 0 || !target || Boolean(target.koState);
        if (refreshTarget) f.aiTimer = 0.5 + Math.random() * 0.65;

        let nearest = null;
        let nearestDistanceSq = Infinity;
        let rivalCount = 0;
        let sepVx = 0;
        for (const other of list) {
          if (other.id === f.id || other.koState) continue;
          rivalCount += 1;

          const odx = f.x - other.x;
          const ody = Math.abs(f.y - other.y);
          if (refreshTarget) {
            const distanceSq = odx * odx + ody * ody;
            if (distanceSq < nearestDistanceSq) {
              nearestDistanceSq = distanceSq;
              nearest = other;
            }
          }
          if (ody < 40 && Math.abs(odx) < 48 && Math.abs(odx) > 0.1) {
            sepVx += Math.sign(odx) * (48 - Math.abs(odx)) * 1.35;
          }
        }

        if (rivalCount) {
          if (refreshTarget) {
            target = nearest;
            if (target) f.targetId = target.id;
          }
          if (target) {
            const dx = target.x - f.x;
            const dy = target.y - f.y;
            const distSq = dx * dx + dy * dy;

            // Higher-relevancy stories patrol upper oil-rig decks (#1 Upper Roof, #2-#3 Mid-Right / Left Upper)
            let goalX = target.x;
            let goalY = target.y;
            if (f.rank === 1 && distSq > 34000) {
              goalX = 685 + Math.sin(clock * 0.9) * 95;
              goalY = 125;
            } else if ((f.rank === 2 || f.rank === 3) && distSq > 42000) {
              goalX = f.rank === 2 ? 680 : 340;
              goalY = f.rank === 2 ? 268 : 161;
            }

            const gdx = goalX - f.x;
            const gdy = goalY - f.y;
            f.facing = dx >= 0 ? 1 : -1;

            if (f.x < 56 && f.vx < 0) {
              f.vx += 950 * dt;
            } else if (f.x > STAGE_W - 56 && f.vx > 0) {
              f.vx -= 950 * dt;
            } else {
              const kitAI = f.classKit?.tacticalAI;
              const styleRange = f.fightStyle?.preferredRange || 80;
              const idealMin = kitAI?.kiteRange ? Math.min(kitAI.kiteRange, 115) : Math.max(66, styleRange - 12);
              const idealMax = idealMin + 56;
              const absDx = Math.abs(dx);
              let moveDir = 0;
              if (Math.abs(dy) < 42 && absDx >= idealMin && absDx <= idealMax) {
                // Realistic footsies band: hold stance and subtly shift weight/reach instead of jittering!
                moveDir = Math.sin(clock * 1.25 + f.rank * 1.7) * 0.14;
              } else if (idealMin > 0 && absDx < idealMin && Math.abs(dy) < 56) {
                moveDir = -Math.sign(dx || 1) * 0.52;
              } else if (Math.abs(gdx) > idealMax) {
                moveDir = Math.sign(gdx) * 0.62;
              }
              const desiredVx = (moveDir * f.stats.spd + sepVx) * statusSpeedMult;
              f.vx += (clamp(desiredVx, -190, 190) - f.vx) * Math.min(1, dt * 5.2);
            }

            if (gdy < -65 && f.onGround && Math.random() < 0.012) {
              f.vy = -560 - Math.random() * 40;
              f.onGround = false;
              f.jumpsLeft = 1;
              spawnParticles(f.x, f.y - 4, "#e2e8f0", 3, 70);
            } else if (gdy > 85 && f.onGround && f.y < 390 && Math.random() < 0.007) {
              f.dropThroughTimer = 0.28;
              f.onGround = false;
              f.y += 4;
            }

            // Pace ambient class abilities so they punctuate the fight cleanly instead of spamming VFX
            if (f.attackCd <= 0 && !target.koState && clock >= nextAmbientAbilityAt && !choreographyDirector.isInExchange(target.id)) {
              const kitRange = f.classKit?.tacticalAI?.engageRange || 110;
              const dist = Math.sqrt(distSq);
              const needsHeal = f.archetypeId === "rangerHero" && (f.hp / Math.max(1, f.maxHp)) <= 0.56;
              if (needsHeal || (dist <= kitRange && Math.abs(dy) < 110)) {
                executeClassAbility(f, target);
              }
            }
          }
        }
      }

      const prevY = f.y;
      const wasGrounded = f.onGround;
      f.vy += GRAVITY * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      if (f.onGround) {
        f.vx *= Math.pow(0.08, dt);
        if (Math.abs(f.vx) > 16) f.walkPhase += dt * (Math.abs(f.vx) * 0.065);
      }

      f.onGround = false;
      if (f.vy >= 0) {
        let bestPlat = null;
        let bestSurfY = Infinity;
        for (const p of PLATFORMS) {
          if (!p.solid && f.dropThroughTimer > 0) continue;
          if (f.x >= p.x + 6 && f.x <= p.x + p.w - 6) {
            const surfY = getPlatformSurfaceY(p, f.x);
            const snapTol = wasGrounded && p.segments ? 22 : 10;
            if (prevY <= surfY + snapTol && f.y >= surfY - (wasGrounded && p.segments ? 16 : 0)) {
              if (surfY < bestSurfY) {
                bestSurfY = surfY;
                bestPlat = p;
              }
            }
          }
        }
        if (bestPlat) {
          f.y = bestSurfY;
          f.vy = 0;
          f.onGround = true;
          f.jumpsLeft = 2;
        }
      }

      // Active Top-10 fighters double-jump recover toward the nearest lower oil-rig deck if knocked over the waterline!
      if (!f.onGround && f.y > 442 && !f.koState) {
        if (f.jumpsLeft > 0) {
          const targetDeckX = f.x < 420 ? 155 : 700;
          f.vy = -610;
          f.vx = Math.sign(targetDeckX - f.x || 1) * 265;
          f.jumpsLeft -= 1;
          spawnParticles(f.x, f.y, "#38bdf8", 6, 120);
        } else if (f.y > STAGE_H + 28) {
          f.x = 680 + (Math.random() - 0.5) * 240;
          f.y = 76;
          f.vx = 0;
          f.vy = 0;
          f.respawnHalo = 1.25;
        }
      }

      f.x = clamp(f.x, 46, STAGE_W - 46);
    }

    // Step Projectiles, Slashes, Particles, Popups, Blast Pillars, Loot Orbs
    for (let i = projectiles.length - 1; i >= 0; i -= 1) {
      const pr = projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.rotation = Math.atan2(pr.vy, pr.vx);
      pr.life -= dt;
      pr.trailTimer -= dt;
      if (pr.trailTimer <= 0) {
        spawnParticles(pr.x - Math.cos(pr.rotation) * 9, pr.y - Math.sin(pr.rotation) * 9, pr.color, 1, 42);
        pr.trailTimer = 0.065;
      }
      let hit = false;
      for (const f of fighters.values()) {
        if (f.id === pr.ownerId || f.koState) continue;
        if (Math.abs(f.x - pr.x) < 30 && Math.abs((f.y - 34) - pr.y) < 34) {
          const owner = fighters.get(pr.ownerId);
          if (owner) applyHit(owner, f, pr.dmg, true, false);
          spawnMagicImpact(pr.x, pr.y, pr.color, pr.impactStyle, true);
          hit = true;
          break;
        }
      }
      if (hit || pr.life <= 0 || pr.x < 0 || pr.x > STAGE_W) projectiles.splice(i, 1);
    }

    for (let i = slashes.length - 1; i >= 0; i -= 1) {
      slashes[i].life -= dt;
      if (slashes[i].life <= 0) slashes.splice(i, 1);
    }
    for (let i = magicEffects.length - 1; i >= 0; i -= 1) {
      const effect = magicEffects[i];
      effect.life -= dt;
      effect.rotation += dt * (effect.style === "sigil" ? 1.45 : 0.8);
      if (effect.life <= 0) magicEffects.splice(i, 1);
    }
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = popups.length - 1; i >= 0; i -= 1) {
      const p = popups[i];
      p.age = (p.age || 0) + dt;
      p.life -= dt;
      if (p.life <= 0) popups.splice(i, 1);
    }
    for (let i = blastEffects.length - 1; i >= 0; i -= 1) {
      blastEffects[i].life -= dt;
      if (blastEffects[i].life <= 0) blastEffects.splice(i, 1);
    }
    for (let i = lootOrbs.length - 1; i >= 0; i -= 1) {
      const o = lootOrbs[i];
      const target = fighters.get(o.toId);
      if (target) {
        o.vx += ((target.x - o.x) * 8 - o.vx) * Math.min(1, dt * 6);
        o.vy += (((target.y - 36) - o.y) * 8 - o.vy) * Math.min(1, dt * 6);
      }
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.life -= dt;
      if (o.life <= 0 || (target && Math.hypot(target.x - o.x, (target.y - 36) - o.y) < 18)) {
        if (target) spawnParticles(target.x, target.y - 36, "#fde047", 4, 85);
        lootOrbs.splice(i, 1);
      }
    }
    for (const s of spores) {
      s.x = (s.x + s.vx * dt + STAGE_W) % STAGE_W;
      s.y = (s.y + s.vy * dt + STAGE_H) % STAGE_H;
    }

    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
  }

  // =========================================================================
  // 2.5D STACKED PAPER-THEATER / SMASH BATTLEFIELD CANVAS RENDERER
  // =========================================================================
  function drawStaticPlatform(g, p, light) {
    const { id, x, y, w, h, tier, segments } = p;
    g.save();

    const steelDark = light ? "#4a463f" : "#111927";
    const steelMid = light ? "#6e685d" : "#243247";
    const trussStroke = light ? "rgba(74, 70, 63, 0.45)" : "rgba(148, 163, 184, 0.24)";
    const rivetCol = light ? "rgba(245, 240, 228, 0.55)" : "rgba(203, 213, 225, 0.35)";

    // Vertical pilings & industrial structural supports anchoring decks into the rig & waterline
    if (id === "lower_right" || id === "lower_left") {
      const pilingXs = id === "lower_right"
        ? [x + 28, x + w * 0.5, x + w - 28]
        : [x + 26, x + w - 28];
      for (const px of pilingXs) {
        const pg = g.createLinearGradient(px - 9, y, px + 9, y);
        pg.addColorStop(0, steelDark);
        pg.addColorStop(0.45, steelMid);
        pg.addColorStop(1, steelDark);
        g.fillStyle = pg;
        g.fillRect(px - 8, y + h - 2, 16, STAGE_H - (y + h) + 6);
        g.fillStyle = light ? "rgba(45, 110, 118, 0.35)" : "rgba(45, 212, 191, 0.20)";
        g.fillRect(px - 10, STAGE_H - 42, 20, 6);
      }
      if (pilingXs.length >= 2) {
        g.strokeStyle = trussStroke;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(pilingXs[0], y + h + 6);
        g.lineTo(pilingXs[pilingXs.length - 1], STAGE_H - 34);
        g.moveTo(pilingXs[pilingXs.length - 1], y + h + 6);
        g.lineTo(pilingXs[0], STAGE_H - 34);
        g.stroke();
      }
    } else if (id === "mid_left") {
      g.strokeStyle = steelMid;
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x + w - 10, y + h);
      g.lineTo(x + 12, y + h + 38);
      g.moveTo(x + 14, y + h);
      g.lineTo(x + 14, y + h + 44);
      g.stroke();
    } else if (id === "mid_right") {
      g.fillStyle = steelDark;
      g.fillRect(x + 92, y + h - 2, 12, 112);
      g.fillRect(x + w - 68, y + h - 2, 12, 112);
      g.strokeStyle = trussStroke;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(x + 98, y + h + 6);
      g.lineTo(x + w - 62, y + h + 104);
      g.moveTo(x + w - 62, y + h + 6);
      g.lineTo(x + 98, y + h + 104);
      g.stroke();
    } else if (id === "top_deck") {
      g.fillStyle = steelDark;
      g.fillRect(528, 138, 12, 132);
      g.fillRect(838, 138, 12, 132);
      g.fillRect(300, 174, 10, 152);
      g.strokeStyle = trussStroke;
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(534, 146); g.lineTo(844, 264);
      g.moveTo(844, 146); g.lineTo(534, 264);
      g.stroke();
    }

    // Build top-surface polyline (handles both flat decks and the stepped/sloped top deck!)
    const pts = Array.isArray(segments) && segments.length
      ? [{ x: segments[0].x0, y: segments[0].y0 }, ...segments.map((s) => ({ x: s.x1, y: s.y1 }))]
      : [{ x, y }, { x: x + w, y }];

    // Under-beam steel girder body
    const bevelGrad = g.createLinearGradient(x, y, x, y + h + 14);
    if (tier === "apex") {
      bevelGrad.addColorStop(0, light ? "#876c44" : "#3a2e1d");
      bevelGrad.addColorStop(1, light ? "#594529" : "#1b150c");
    } else {
      bevelGrad.addColorStop(0, steelMid);
      bevelGrad.addColorStop(1, steelDark);
    }
    g.fillStyle = bevelGrad;
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y + 4);
    for (let i = 1; i < pts.length; i += 1) g.lineTo(pts[i].x, pts[i].y + 4);
    for (let i = pts.length - 1; i >= 0; i -= 1) g.lineTo(pts[i].x, pts[i].y + h);
    g.closePath();
    g.fill();

    // Industrial steel girder cross-ribs & rivets along the deck beam
    g.strokeStyle = trussStroke;
    g.lineWidth = 1.4;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(2, Math.floor(segLen / 28));
      for (let s = 1; s < steps; s += 1) {
        const t = s / steps;
        const rx = a.x + (b.x - a.x) * t;
        const ry = a.y + (b.y - a.y) * t;
        g.beginPath();
        g.moveTo(rx, ry + 5);
        g.lineTo(rx, ry + h - 2);
        g.stroke();
        g.fillStyle = rivetCol;
        g.fillRect(rx - 1, ry + h * 0.55, 2, 2);
      }
    }

    // Crisp walkable steel catwalk top plate (exact surface where fighters' feet land!)
    g.lineCap = "round";
    g.lineJoin = "round";
    g.strokeStyle = tier === "apex"
      ? (light ? "#d97706" : "#f59e0b")
      : (tier === "main" ? (light ? "#4a7c59" : "#14b8a6") : (light ? "#5c7a7a" : "#2dd4bf"));
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(pts[0].x + 2, pts[0].y + 1);
    for (let i = 1; i < pts.length; i += 1) g.lineTo(pts[i].x - (i === pts.length - 1 ? 2 : 0), pts[i].y + 1);
    g.stroke();

    // Specular edge highlight right along the walkable deck lip
    g.strokeStyle = tier === "apex"
      ? "rgba(254, 240, 138, 0.88)"
      : (light ? "rgba(236, 253, 245, 0.78)" : "rgba(153, 246, 228, 0.72)");
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(pts[0].x + 4, pts[0].y - 1);
    for (let i = 1; i < pts.length; i += 1) g.lineTo(pts[i].x - (i === pts.length - 1 ? 4 : 0), pts[i].y - 1);
    g.stroke();

    if (tier === "apex") {
      g.font = "700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
      g.textAlign = "center";
      g.fillStyle = light ? "rgba(254, 243, 199, 0.92)" : "rgba(253, 224, 71, 0.88)";
      g.fillText("SUMMIT ROOF DECK · #1 RELEVANCY", 684, 140);
    }

    g.restore();
  }

  function ensureStageCache(light) {
    if (!stageCacheCtx) return;
    if (stageCacheW === canvasTargetW && stageCacheH === canvasTargetH && stageCacheLight === light) return;
    stageCacheW = canvasTargetW;
    stageCacheH = canvasTargetH;
    stageCacheLight = light;
    stageCacheCanvas.width = canvasTargetW;
    stageCacheCanvas.height = canvasTargetH;

    const g = stageCacheCtx;
    g.save();
    g.scale(canvasTargetW / STAGE_W, canvasTargetH / STAGE_H);

    // LAYER 0: Sky Backdrop (cached!)
    const sky = g.createLinearGradient(0, 0, 0, STAGE_H);
    if (light) {
      sky.addColorStop(0, "#ede6d6");
      sky.addColorStop(0.55, "#e2dac7");
      sky.addColorStop(1, "#cfc6b0");
    } else {
      sky.addColorStop(0, "#090f1d");
      sky.addColorStop(0.55, "#101b30");
      sky.addColorStop(1, "#0b1322");
    }
    g.fillStyle = sky;
    g.fillRect(0, 0, STAGE_W, STAGE_H);

    const orbGrad = g.createRadialGradient(480, 155, 12, 480, 155, 220);
    if (light) {
      orbGrad.addColorStop(0, "rgba(255, 250, 230, 0.85)");
      orbGrad.addColorStop(0.45, "rgba(245, 198, 120, 0.25)");
      orbGrad.addColorStop(1, "rgba(245, 198, 120, 0)");
    } else {
      orbGrad.addColorStop(0, "rgba(56, 189, 248, 0.22)");
      orbGrad.addColorStop(0.45, "rgba(99, 102, 241, 0.09)");
      orbGrad.addColorStop(1, "rgba(15, 23, 42, 0)");
    }
    g.fillStyle = orbGrad;
    g.fillRect(0, 0, STAGE_W, STAGE_H);

    // LAYER 1: Distant Hills & Giant Mushroom Silhouettes (cached!)
    g.fillStyle = light ? "rgba(148, 144, 124, 0.30)" : "rgba(20, 34, 58, 0.65)";
    g.beginPath();
    g.moveTo(0, STAGE_H);
    g.lineTo(0, 375);
    g.quadraticCurveTo(220, 285, 460, 355);
    g.quadraticCurveTo(710, 270, STAGE_W, 345);
    g.lineTo(STAGE_W, STAGE_H);
    g.closePath();
    g.fill();

    const drawBgMushroom = (mx, my, capW, stemH, alpha) => {
      g.save();
      g.globalAlpha = alpha;
      g.fillStyle = light ? "#9b927d" : "#17253f";
      g.fillRect(mx - capW * 0.14, my, capW * 0.28, stemH);
      g.beginPath();
      g.ellipse(mx, my, capW * 0.52, capW * 0.28, 0, Math.PI, Math.PI * 2);
      g.closePath();
      g.fill();
      g.restore();
    };
    drawBgMushroom(64, 325, 114, 195, 0.5);
    drawBgMushroom(900, 312, 126, 210, 0.5);
    drawBgMushroom(225, 370, 72, 150, 0.35);
    drawBgMushroom(748, 362, 78, 155, 0.35);

    // LAYER 1.5: Subtle Offshore Rig Waterline & Surface Reflections (cached!)
    const waterY = STAGE_H - 44;
    const waterGrad = g.createLinearGradient(0, waterY, 0, STAGE_H);
    if (light) {
      waterGrad.addColorStop(0, "rgba(74, 118, 128, 0.30)");
      waterGrad.addColorStop(1, "rgba(42, 72, 86, 0.50)");
    } else {
      waterGrad.addColorStop(0, "rgba(14, 42, 68, 0.55)");
      waterGrad.addColorStop(1, "rgba(6, 18, 34, 0.88)");
    }
    g.fillStyle = waterGrad;
    g.fillRect(0, waterY, STAGE_W, STAGE_H - waterY);
    g.strokeStyle = light ? "rgba(235, 248, 250, 0.42)" : "rgba(56, 189, 248, 0.28)";
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(0, waterY + 1);
    g.lineTo(STAGE_W, waterY + 1);
    g.stroke();

    // LAYER 2: Static 5-Deck Multi-Tier Rig Platforms (cached!)
    for (const p of PLATFORMS) drawStaticPlatform(g, p, light);
    g.restore();
  }

  const DAMAGE_FONT = '"Arial Black", "Arial Bold", Impact, Haettenschweiler, "Trebuchet MS", sans-serif';

  function damagePopupScale(p) {
    const a = p.age || 0;
    if (p.kind === "crit") {
      // Punchy pop-in overshoot 0.45 -> 1.22 -> 1.0
      if (a < 0.09) return 0.45 + (1.22 - 0.45) * (1 - Math.pow(1 - a / 0.09, 3));
      if (a < 0.24) { const u = (a - 0.09) / 0.15; return 1.22 - 0.22 * (u * u * (3 - 2 * u)); }
      return 1;
    }
    if (a < 0.08) return 0.55 + 0.65 * (1 - Math.pow(1 - a / 0.08, 3));
    if (a < 0.2) { const u = (a - 0.08) / 0.12; return 1.2 - 0.2 * (u * u * (3 - 2 * u)); }
    return 1;
  }

  function damagePopupRise(p) {
    const a = p.age || 0;
    if (p.kind === "crit") {
      // Brief hang so the crit reads, then crisp upward float.
      if (a < 0.5) return -a * 8;
      const u = a - 0.5;
      return -4 - u * 46;
    }
    return -a * 34 - 4 * Math.sin(Math.min(1, a / 0.2) * Math.PI);
  }

  // Deterministic asymmetric jagged comic starburst cloud: sharp uneven outer spikes,
  // tucked inner valleys, slightly wider than tall. Straight-edged shards (not a rigid star).
  const critCloudShapeCache = new Map();
  function critCloudShape(seed) {
    const key = Math.round((seed || 0) * 1000);
    let shape = critCloudShapeCache.get(key);
    if (shape) return shape;
    const spikes = 12;
    const rnd = (k) => { const v = Math.sin(k * 127.1 + key * 0.7317 + 3.17) * 43758.5453; return v - Math.floor(v); };
    shape = [];
    for (let i = 0; i < spikes; i += 1) {
      const step = (Math.PI * 2) / spikes;
      const baseAng = i * step - Math.PI / 2;
      const ang = baseAng + (rnd(i * 3 + 1) - 0.5) * step * 0.42;
      const horiz = Math.abs(Math.cos(baseAng));
      // Long / short spikes alternate irregularly, like hand-drawn comic bursts.
      const longSpike = rnd(i * 3 + 2) > 0.42;
      let r = longSpike ? 0.9 + rnd(i * 3 + 3) * 0.16 : 0.7 + rnd(i * 3 + 3) * 0.1;
      r += horiz * 0.1;
      shape.push({ a: ang, r, outer: true });
      const vAng = baseAng + step * (0.42 + rnd(i * 3 + 4) * 0.16);
      const vr = 0.5 + rnd(i * 3 + 5) * 0.1;
      shape.push({ a: vAng, r: vr, outer: false });
    }
    critCloudShapeCache.set(key, shape);
    return shape;
  }

  function traceSpikyCritCloud(ctx, rx, ry, seed) {
    const shape = critCloudShape(seed);
    ctx.beginPath();
    shape.forEach((q, i) => {
      const x = Math.cos(q.a) * rx * q.r;
      const y = Math.sin(q.a) * ry * q.r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }

  const dmgGlyphWidthCache = new Map();
  const dmgGradientCache = new WeakMap();
  const critCloudGradCache = new WeakMap();

  function getDmgCharWidth(ctx, fontPx, ch) {
    const key = fontPx + ":" + ch;
    let w = dmgGlyphWidthCache.get(key);
    if (w === undefined) {
      w = ctx.measureText(ch).width;
      dmgGlyphWidthCache.set(key, w);
    }
    return w;
  }

  function getDmgFillGradient(ctx, kind, fontPx) {
    let byCtx = dmgGradientCache.get(ctx);
    if (!byCtx) {
      byCtx = new Map();
      dmgGradientCache.set(ctx, byCtx);
    }
    const key = kind + ":" + fontPx;
    let fg = byCtx.get(key);
    if (!fg) {
      fg = ctx.createLinearGradient(0, -fontPx * 0.55, 0, fontPx * 0.55);
      if (kind === "crit") {
        fg.addColorStop(0, "#fff655");
        fg.addColorStop(0.5, "#ffd018");
        fg.addColorStop(1, "#e59b00");
      } else if (kind === "heal") {
        fg.addColorStop(0, "#d9ffe0");
        fg.addColorStop(0.5, "#5ee87a");
        fg.addColorStop(1, "#22b84a");
      } else {
        fg.addColorStop(0, "#fffdf2");
        fg.addColorStop(0.55, "#fff1c2");
        fg.addColorStop(1, "#f6cf62");
      }
      byCtx.set(key, fg);
    }
    return fg;
  }

  function getCritCloudGradient(ctx, rx) {
    let byCtx = critCloudGradCache.get(ctx);
    if (!byCtx) {
      byCtx = new Map();
      critCloudGradCache.set(ctx, byCtx);
    }
    const qrx = Math.round(rx / 4) * 4;
    let grad = byCtx.get(qrx);
    if (!grad) {
      grad = ctx.createRadialGradient(0, -2, 3, 0, 0, Math.max(4, qrx));
      grad.addColorStop(0, "#dc5c35");
      grad.addColorStop(0.38, "#d85832");
      grad.addColorStop(0.7, "#c03e22");
      grad.addColorStop(1, "#8c2414");
      byCtx.set(qrx, grad);
    }
    return grad;
  }

  function drawSpacedDigits(ctx, text, spacing, mode, fontPx) {
    const len = text.length;
    let total = spacing * Math.max(0, len - 1);
    for (let i = 0; i < len; i += 1) total += getDmgCharWidth(ctx, fontPx, text[i]);
    let x = -total / 2;
    const prevAlign = ctx.textAlign;
    ctx.textAlign = "left";
    for (let i = 0; i < len; i += 1) {
      const ch = text[i];
      if (mode === "stroke") ctx.strokeText(ch, x, 0);
      else ctx.fillText(ch, x, 0);
      x += getDmgCharWidth(ctx, fontPx, ch) + spacing;
    }
    ctx.textAlign = prevAlign;
    return total;
  }

  function measureSpacedDigits(ctx, text, spacing, fontPx) {
    let total = spacing * Math.max(0, text.length - 1);
    for (let i = 0; i < text.length; i += 1) total += getDmgCharWidth(ctx, fontPx, text[i]);
    return total;
  }

  function drawDamagePopup(ctx, p) {
    const t = clamp(p.life / p.maxLife, 0, 1);
    const crit = p.kind === "crit";
    const fade = crit ? Math.min(1, t / 0.28) : Math.min(1, t / 0.32);
    const scale = damagePopupScale(p);
    const y = p.y + damagePopupRise(p);
    const x = p.x + (p.drift || 0) * (p.age || 0) * 0.6;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.lineJoin = "round";

    if (crit) {
      const fontPx = 27;
      ctx.font = "900 " + fontPx + "px " + DAMAGE_FONT;
      const spacing = 3.2;
      const textW = measureSpacedDigits(ctx, p.text, spacing, fontPx);
      const rx = Math.max(40, textW * 0.5 + 22);
      const ry = 31;
      // Fast offset drop-shadow fill (eliminates expensive per-frame ctx.shadowBlur rasterization)
      ctx.save();
      ctx.translate(0, 3);
      traceSpikyCritCloud(ctx, rx * 1.03, ry * 1.03, p.seed || 0);
      ctx.fillStyle = "rgba(18, 4, 2, 0.52)";
      ctx.fill();
      ctx.restore();
      traceSpikyCritCloud(ctx, rx, ry, p.seed || 0);
      ctx.fillStyle = getCritCloudGradient(ctx, rx);
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = "#3a0c08";
      ctx.stroke();
      // Subtle inner highlight streaks radiating from behind the digits.
      ctx.save();
      traceSpikyCritCloud(ctx, rx * 0.96, ry * 0.96, p.seed || 0);
      ctx.clip();
      ctx.globalAlpha = fade * 0.22;
      ctx.strokeStyle = "#f08a5a";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      for (let i = 0; i < 9; i += 1) {
        const ang = (i / 9) * Math.PI * 2 + (p.seed || 0) * 2.1 + 0.2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 10, Math.sin(ang) * 7);
        ctx.lineTo(Math.cos(ang) * rx * 0.72, Math.sin(ang) * ry * 0.72);
        ctx.stroke();
      }
      ctx.restore();
      ctx.font = "900 " + fontPx + "px " + DAMAGE_FONT;
      ctx.lineWidth = 6.2;
      ctx.strokeStyle = "#110b08";
      drawSpacedDigits(ctx, p.text, spacing, "stroke", fontPx);
      ctx.fillStyle = getDmgFillGradient(ctx, "crit", fontPx);
      drawSpacedDigits(ctx, p.text, spacing, "fill", fontPx);
    } else {
      const fontPx = 19;
      const spacing = 1.2;
      ctx.font = "900 " + fontPx + "px " + DAMAGE_FONT;
      ctx.lineWidth = 4.6;
      ctx.strokeStyle = "#0b0806";
      drawSpacedDigits(ctx, p.text, spacing, "stroke", fontPx);
      ctx.fillStyle = getDmgFillGradient(ctx, p.kind === "heal" ? "heal" : "normal", fontPx);
      drawSpacedDigits(ctx, p.text, spacing, "fill", fontPx);
    }
    ctx.restore();
  }

  function drawScene() {
    if (!ctx) return;
    if (canvasTargetW <= 1 || canvasTargetH <= 1) syncCanvasSize();
    const light = isLightTheme();
    ensureStageCache(light);

    ctx = bgCtx;
    ctx.save();
    ctx.scale(canvasTargetW / STAGE_W, canvasTargetH / STAGE_H);

    // Screen shake is applied as a CSS transform on all three stacked layers (background,
    // WebGL fighters, foreground overlay) so they shake together exactly as before.
    let shakeTransform = "";
    if (shakeTime > 0) {
      const mag = shakeAmp * (shakeTime / 0.3);
      const shx = (Math.random() - 0.5) * mag * (stageCssW / STAGE_W);
      const shy = (Math.random() - 0.5) * mag * (stageCssH / STAGE_H);
      shakeTransform = "translate(" + shx.toFixed(2) + "px," + shy.toFixed(2) + "px)";
    }
    if (canvasShakeTransform !== shakeTransform) {
      canvas.style.transform = shakeTransform;
      overlayCanvas.style.transform = shakeTransform;
      canvasShakeTransform = shakeTransform;
    }

    // SINGLE BLIT for Sky + Hills + Silhouettes + 4-Tier Smash Platforms!
    ctx.drawImage(stageCacheCanvas, 0, 0, STAGE_W, STAGE_H);

    // Floating spores (zero per-frame string allocations)
    const sporeColors = light
      ? { gold: "#b45309", cyan: "#0e7490", emerald: "#059669" }
      : { gold: "#fde047", cyan: "#38bdf8", emerald: "#34d399" };
    for (const s of spores) {
      const tw = 0.32 + 0.55 * (0.5 + 0.5 * Math.sin(clock * 2.2 + s.phase));
      ctx.globalAlpha = light ? tw * 0.4 : tw;
      ctx.fillStyle = sporeColors[s.hue];
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // LAYER 2.5: Card Tether Lines (drawn directly on 2D canvas — ZERO SVG DOM mutation!)
    if (latestTethers.length) {
      ctx.save();
      ctx.lineWidth = 1.25;
      ctx.setLineDash([2.5, 2.5]);
      for (const t of latestTethers) {
        ctx.globalAlpha = 0.62;
        ctx.strokeStyle = t.color;
        ctx.beginPath();
        ctx.moveTo(t.x1, t.y1);
        ctx.lineTo(t.x2, t.y2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.88;
      for (const t of latestTethers) {
        ctx.fillStyle = t.color;
        ctx.beginPath();
        ctx.arc(t.x2, t.y2, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // LAYER 3: All 10 Depth-Sorted Individual Mushroom Warriors!
    if (ribbonStage.status === "ready") {
      const nowMs = performance.now();
      const ribbonDt = ribbonLastTs ? Math.min(0.05, Math.max(0, (nowMs - ribbonLastTs) / 1000)) : 0.016;
      ribbonLastTs = nowMs;
      ribbonStage.sync(fighters);
      const animNow = nowMs / 1000;
      for (const rec of ribbonStage.records.values()) {
        ribbonStage.driveAnimation(rec, rec.fighter, reduced ? 0 : ribbonDt, animNow, activeClash);
      }
      ribbonStage.frames += 1;
    }
    const sortedFighters = fighterRenderScratch;
    sortedFighters.length = 0;
    for (const fighter of fighters.values()) sortedFighters.push(fighter);
    sortedFighters.sort(compareFightersByY);
    const ribbonReady = ribbonStage.status === "ready" && ribbonStage.records.size > 0;
    // While the 3D stage is still loading, draw NO legacy sprites and NO blocky stand-ins: only the
    // clean stage, platforms and subtle ground glows. Legacy WebP sprites appear only on fallback.
    const spriteFallback = legacySpriteFallback();
    const ribbonPending = !ribbonReady && !spriteFallback;
    if (ribbonReady && !ribbonRevealStart) ribbonRevealStart = performance.now();
    // Smooth fade/pop-in of the real 3D fighters once the ribbon stage is ready.
    const revealT = ribbonReady ? (reduced ? 1 : clamp((performance.now() - ribbonRevealStart) / 380, 0, 1)) : 0;
    const reveal = 1 - Math.pow(1 - revealT, 3);
    if (ribbonReady) {
      const renderDt = reduced ? 0 : Math.min(0.05, Math.max(0.008, (performance.now() - (ribbonLastTs || performance.now())) / 1000 || 1 / 60));
      ribbonStage.renderAll(sortedFighters, renderDt);
    }
    // LAYER 3 (3D fighters + CombatVFX3D): the transparent WebGL canvas is displayed directly
    // between the background canvas and the foreground overlay, so no per-frame GPU readback.
    if (ribbonStage.renderer && ribbonStage.renderer.domElement) syncGlLayer(ribbonReady, reveal, shakeTransform);

    // Everything after the fighter layer paints onto the transparent foreground overlay.
    ctx.restore();
    ctx = overlayCtx || bgCtx;
    if (overlayCtx) overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    ctx.save();
    ctx.scale(canvasTargetW / STAGE_W, canvasTargetH / STAGE_H);
    ctx.font = "800 9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";

    for (const f of sortedFighters) {
      const isChamp = f.rank === 1;
      const isDueling = Boolean(activeClash && (f.id === activeClash.winnerId || f.id === activeClash.loserId));
      const isSel = f.id === selectedId;
      const rankScale = isChamp ? 1.12 : (f.rank <= 3 ? 0.96 : 0.84);
      const size = Math.round(78 * rankScale);
      const ringColor = isChamp ? "#fbbf24" : f.tint;

      if (f.onGround && !f.koState) {
        ctx.fillStyle = light ? "rgba(40, 35, 25, 0.24)" : "rgba(2, 6, 14, 0.58)";
        ctx.beginPath();
        ctx.ellipse(f.x, f.y + 1, size * 0.30, 6, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = ringColor;
        ctx.globalAlpha = isChamp || isDueling || isSel ? 0.92 : 0.55;
        ctx.lineWidth = isChamp || isSel ? 2.4 : 1.5;
        ctx.beginPath();
        ctx.ellipse(f.x, f.y + 1, size * 0.37, 8, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      if (f.respawnHalo > 0) {
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(f.x, f.y + 3, 28, 6.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.save();
      if (f.koState === "slain") {
        ctx.globalAlpha = f.koState === "finisher_hold" ? 1 : clamp(1 - f.koTimer / 0.65, 0.1, 1);
      }
      const bob = f.onGround ? Math.abs(Math.sin(f.walkPhase)) * 4.2 : 0;
      const lunge = f.attackAnim > 0 ? f.facing * Math.sin((f.attackAnim / 0.24) * Math.PI) * 12 : 0;
      const tilt = f.koState === "launched"
        ? f.koTimer * 15
        : f.koState === "smash_fly" && f.smash
          ? f.smash.spinDir * f.koTimer * 14
          : (f.koState === "smash_splat" || f.koState === "smash_slide") && f.smash
            ? f.smash.roll
        : f.koState === "slain"
          ? f.koTimer * 4
          : (f.onGround ? Math.sin(f.walkPhase) * 0.05 : clamp(f.vx * 0.00045, -0.16, 0.16));

      ctx.translate(f.x + lunge, f.y - bob);
      ctx.rotate(tilt);
      if (f.smash && isRingSmashState(f.koState)) {
        // 2D sprite fallback: mirror the ring-smash growth / splat squash.
        ctx.translate(f.smash.jx, f.smash.jy);
        ctx.scale(f.smash.sx, f.smash.sy);
      }

      if (ribbonPending) {
        // Sleek lightweight 3D-loading pulse: a soft desk-tinted ground glow where the fighter stands.
        const pulse = reduced ? 0.5 : 0.42 + 0.22 * Math.sin(clock * 3.2 + f.rank * 0.7);
        const loadGlow = getGlowSprite(f.desk.glow);
        const lr = size * 0.5;
        ctx.save();
        ctx.globalAlpha = pulse * 0.8;
        ctx.drawImage(loadGlow, -lr, -size * 0.5 - lr, lr * 2, lr * 2);
        ctx.restore();
        ctx.restore();
      } else {
      if (ribbonReady && reveal < 1) ctx.globalAlpha *= reveal;
      // Pre-baked glow sprite halo (ZERO per-frame createRadialGradient!)
      if (isChamp || isDueling || isSel) {
        const haloSpr = getGlowSprite(isChamp ? "rgba(251, 191, 36, 0.36)" : f.desk.glow);
        const hr = size * 0.62;
        ctx.drawImage(haloSpr, -hr, -size * 0.45 - hr, hr * 2, hr * 2);
      }

      const ribbonRec = ribbonReady ? ribbonStage.records.get(f.id) : null;
      if (!spriteFallback) {
        // 3D path: never draw legacy sprites or blocky stand-ins (a just-spawned fighter simply
        // appears on the next frame once its ribbon record is synced).
        if (ribbonRec && ribbonRec.fighter === f && f.hitFlash > 0) {
          const flash = getGlowSprite("rgba(255, 255, 255, 0.55)");
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 0.55;
          ctx.drawImage(flash, -size * 0.42, -size * 0.95, size * 0.84, size * 0.95);
          ctx.restore();
        }
        ctx.restore();
      } else if (ribbonRec && ribbonRec.fighter === f) {
        if (f.hitFlash > 0) {
          // Local additive hit flash (never touches the shared ribbon materials).
          const flash = getGlowSprite("rgba(255, 255, 255, 0.55)");
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 0.55;
          ctx.drawImage(flash, -size * 0.42, -size * 0.95, size * 0.84, size * 0.95);
          ctx.restore();
        }
        ctx.restore();
      } else {
      ctx.scale(f.facing, 1);

      const img = sprites[f.spriteKey];
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, -size / 2, -size + 3, size, size);
        // Hardware-accelerated additive hit flash (ZERO ctx.filter CPU stall!)
        if (f.hitFlash > 0) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 0.72;
          ctx.drawImage(img, -size / 2, -size + 3, size, size);
          ctx.restore();
        }
      } else {
        ctx.fillStyle = ringColor;
        ctx.beginPath();
        ctx.arc(0, -size * 0.56, size * 0.32, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#e7d7c1";
        ctx.fillRect(-size * 0.14, -size * 0.56, size * 0.28, size * 0.48);
      }
      ctx.restore();
      }
      }

      // Individual #1-#10 Rank Crest pill right at the warrior's feet (cached text width!)
      if (!f.koState) {
        const badgeText = "#" + f.rank;
        let tw = badgeWidthCache.get(badgeText);
        if (!tw) {
          tw = ctx.measureText(badgeText).width + 8;
          badgeWidthCache.set(badgeText, tw);
        }
        ctx.fillStyle = light ? "rgba(28, 25, 23, 0.88)" : "rgba(6, 10, 18, 0.88)";
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(f.x - tw / 2, f.y - 4, tw, 13, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = ringColor;
        ctx.fillText(badgeText, f.x, f.y + 5.5);
      }

      // Floating Golden Crown above #1 Summit Leader
      if (isChamp && !f.koState && !ribbonPending) {
        const cy = f.y - size - 5 + Math.sin(clock * 4) * 2.8;
        ctx.save();
        ctx.translate(f.x, cy);
        ctx.fillStyle = "#fde047";
        ctx.strokeStyle = "#92400e";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-10, 5);
        ctx.lineTo(-12, -4);
        ctx.lineTo(-4.5, 0);
        ctx.lineTo(0, -7);
        ctx.lineTo(4.5, 0);
        ctx.lineTo(12, -4);
        ctx.lineTo(10, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Ring Smash screen-impact cracks, shock rings and slide streaks (drawn over the 3D fighters = the imaginary glass).
    if (ringSmashFx.length) {
      updateRingSmashFx(ringSmashFxDt());
      drawRingSmashFx(ctx);
    }

    // LAYER 4: Legacy 2D combat VFX (projectile strokes, slash X-marks / swirl ovals / crescents,
    // magic impact rings / lightning zigzags / sigils, loot orbs, 2D CombatVFXRenderer fallback,
    // hit/KO spark particles and ring-out blast glows) removed: all combat VFX now come solely
    // from the 3D CombatVFX3D GLSL engine composited with the ribbon stage above. Only floating
    // combat text popups remain on the 2D overlay.

    if (popups.length) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      for (const p of popups) drawDamagePopup(ctx, p);
      ctx.globalAlpha = 1;
      ctx.textBaseline = "alphabetic";
    }

    ctx.restore();
  }

  // =========================================================================
  // TRIGGER RELEVANCY CLASH / CHALLENGER KO ROUND
  // =========================================================================
  function recycleSlainForNewCycle() {
    let revived = 0;
    for (const c of session.state.contenders) {
      if (!c.alive && !c.pulseDeparted) {
        reviveContender(c);
        revived += 1;
      }
    }
    if (revived) {
      session.state.finished = session.getAlive().length < 2;
      slainCooldownUntil.clear();
    }
    return revived;
  }

  function triggerClash() {
    if (session.state.finished || session.getAlive().length < 2) {
      if (!recycleSlainForNewCycle()) session = getOrCreateSession(deskFilter, true);
      // Drop any in-flight choreographed exchange: fighter ids are stable signal ids, so a
      // leftover exchange would otherwise re-attach to the respawned fighters with the same ids.
      choreographyDirector.clear();
      fighters.clear();
      for (const entry of cardEls.values()) entry.root.remove();
      hudSlotEls.clear();
      lastHudOrderKey = "";
      cardEls.clear();
      syncFightersFromSession();
    }
    const entry = session.stepClash({ eligibleIds: arenaRoster.slice() });
    if (!entry) return;
    lastShownDuel = entry;

    if (!fighters.has(entry.winnerId)) fighters.set(entry.winnerId, createFighter(entry.winner, 0, false));
    if (!fighters.has(entry.loserId)) fighters.set(entry.loserId, createFighter(entry.loser, 9, false));

    const wF = fighters.get(entry.winnerId);
    const lF = fighters.get(entry.loserId);
    wF.contender = entry.winner;
    wF.stats = computeFighterStats(entry.winner);
    lF.contender = entry.loser;
    lF.koState = null;

    activeClash = {
      entry,
      elapsed: 0,
      koTriggered: false,
      winnerId: entry.winnerId,
      loserId: entry.loserId,
    };

    renderVsBar();
    renderDeck();
    renderSmashHud();
    emitEvent?.("Relevancy KO R" + entry.round + " · " + truncate(entry.winnerShortTitle || entry.winnerTitle, 36));
  }

  // =========================================================================
  // CONTROLS, POINTER INTERACTION & LIVE 1-MIN SWEEP SYNC
  // =========================================================================
  btnClash.addEventListener("click", () => triggerClash());
  btnCombatLab.addEventListener("click", () => openCombatLab());

  try {
    if (typeof window !== "undefined") {
      window.__arenaController = {
        getFighters: () => [...fighters.values()].map((f) => ({
          id: f.id,
          rank: f.rank,
          archetypeId: f.archetypeId,
          className: f.classKit?.name,
          fightStyle: f.fightStyle?.id || null,
          fightStyleLabel: f.fightStyle?.label || null,
          inExchange: choreographyDirector.isInExchange(f.id),
          x: f.x,
          y: f.y,
          hp: f.hp,
          maxHp: f.maxHp,
          energy: f.energy,
          activeAbilityName: f.activeAbilityName,
          statuses: f.statuses ? [...f.statuses.keys()] : [],
        })),
        getChoreographyState: () => ({
          styles: FIGHT_STYLE_IDS,
          patterns: CHOREO_EXCHANGE_IDS,
          activeExchanges: choreographyDirector.getSnapshot(),
          platforms: PLATFORMS.map((p) => ({ id: p.id, x: p.x, y: p.y, w: p.w, hasSegments: Boolean(p.segments?.length) })),
        }),
        triggerExchange: (patternId = null) => {
          const alive = [...fighters.values()].filter((f) => !f.koState);
          if (alive.length < 2) return null;
          let pair = null;
          let bestD = Infinity;
          for (let i = 0; i < alive.length; i += 1) {
            for (let j = i + 1; j < alive.length; j += 1) {
              const d = Math.hypot(alive[i].x - alive[j].x, alive[i].y - alive[j].y);
              if (d < bestD) { bestD = d; pair = [alive[i], alive[j]]; }
            }
          }
          if (!pair) return null;
          const [a, b] = pair;
          if (Math.abs(a.y - b.y) > 40 || Math.abs(a.x - b.x) > 130) {
            const p = findPlatformAt(a.x, a.y) || PLATFORMS[1];
            a.x = clamp(p.x + p.w * 0.42, p.x + 28, p.x + p.w - 28);
            b.x = clamp(a.x + 68, p.x + 28, p.x + p.w - 28);
            a.y = getPlatformSurfaceY(p, a.x);
            b.y = getPlatformSurfaceY(p, b.x);
            a.onGround = true; b.onGround = true;
            a.vx = 0; a.vy = 0; b.vx = 0; b.vy = 0;
          }
          const ex = choreographyDirector.startExchange(a, b, patternId, { force: true });
          return ex ? { id: ex.id, patternId: ex.pattern.id, label: ex.pattern.label, aId: a.id, bId: b.id } : null;
        },
        castByArchetype: (archetypeId, moveId = null) => {
          const caster = [...fighters.values()].find((f) => !f.koState && f.archetypeId === archetypeId) || [...fighters.values()].find((f) => !f.koState);
          if (!caster) return null;
          selectedId = caster.id;
          persistedSelectedId = caster.id;
          let target = null;
          let bestD = Infinity;
          for (const other of fighters.values()) {
            if (other.id === caster.id || other.koState) continue;
            const d = Math.hypot(other.x - caster.x, other.y - caster.y);
            if (d < bestD) { bestD = d; target = other; }
          }
          const override = moveId && SIGNATURE_MOVES_BY_ID[moveId] ? describeClassAbility(caster.archetypeId, SIGNATURE_MOVES_BY_ID[moveId]) : null;
          const res = executeClassAbility(caster, target || caster, override, { free: true });
          renderDeck();
          renderSmashHud();
          return res ? { fighterId: caster.id, archetypeId: caster.archetypeId, moveId: res.moveId, moveName: res.name } : null;
        },
        clearVfx: () => ribbonStage.clearVfx(),
      };
    }
  } catch {}

  btnAuto.addEventListener("click", () => {
    autoBattle = !autoBattle;
    persistedAutoBattle = autoBattle;
    btnAuto.classList.toggle("is-on", autoBattle);
    btnAuto.setAttribute("aria-pressed", autoBattle ? "true" : "false");
    btnAuto.textContent = autoBattle ? "Auto-Brawl: ON" : "Auto-Brawl: OFF";
  });

  btnReset.addEventListener("click", () => {
    const t0 = performance.now();
    activeClash = null;
    lastShownDuel = null;
    choreographyDirector.clear();
    nextAmbientAbilityAt = clock + 1.6;
    session = getOrCreateSession(deskFilter, true);
    ribbonStage.clearVfx();
    fighters.clear();
    for (const entry of cardEls.values()) entry.root.remove();
    cardEls.clear();
    syncFightersFromSession();
    renderVsBar();
    renderDeck();
    renderSmashHud();
    triggerRecalc?.({ label: "Arena Reset", durationMs: performance.now() - t0 });
  });

  for (const [id, b] of filterBtns.entries()) {
    b.addEventListener("click", () => {
      if (deskFilter === id) return;
      deskFilter = id;
      persistedDeskFilter = id;
      for (const [fid, fb] of filterBtns.entries()) fb.classList.toggle("is-active", fid === id);
      activeClash = null;
      session = getOrCreateSession(deskFilter, false);
      lastShownDuel = session.state.combatLog[0] || null;
      ribbonStage.clearVfx();
      // Same as Reset: release exchanges from the previous desk so fighters that appear on
      // both desks aren't locked/animated by a stale exchange (or fire its stale KO callback).
      choreographyDirector.clear();
      fighters.clear();
      for (const entry of cardEls.values()) entry.root.remove();
      cardEls.clear();
      syncFightersFromSession();
      renderVsBar();
      renderDeck();
      renderSmashHud();
    });
  }

  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    pointerParallaxX = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointerParallaxY = ((e.clientY - r.top) / r.height) * 2 - 1;
  }, { passive: true });

  canvas.addEventListener("click", (e) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const sx = ((e.clientX - r.left) / r.width) * STAGE_W;
    const sy = ((e.clientY - r.top) / r.height) * STAGE_H;
    let best = null;
    let bestDist = 56;
    for (const f of fighters.values()) {
      const d = Math.hypot(f.x - sx, (f.y - 36) - sy);
      if (d < bestDist) { bestDist = d; best = f; }
    }
    if (best) {
      selectedId = best.id;
      persistedSelectedId = best.id;
      renderDeck();
      renderSmashHud();
    }
  });

  // Live 1-minute pulse: NEVER reload the game — keep surviving warriors on stage,
  // launch/slay departed warriors that fell out of Top 10, and drop in new challengers!
  function syncPulseSignals(newSignals) {
    if (disposed || !Array.isArray(newSignals) || !newSignals.length) return;
    const nowMs = Date.now();

    // 1. When receiving a full pulse snapshot (>= TOP_N signals), retire contenders
    //    that fell out of the new pulse FIRST so they get launched off / slain and open slots!
    if (newSignals.length >= TOP_N) {
      const freshById = new Map();
      for (const s of newSignals) {
        if (s && s.id) freshById.set(String(s.id), s);
      }
      if (freshById.size >= TOP_N) {
        for (const c of session.state.contenders) {
          if (!c.alive) continue;
          const sid = String(c.signal?.id || c.id);
          if (!freshById.has(sid) && !freshById.has(String(c.id))) {
            c.alive = false;
            c.pulseDeparted = true;
            c.eliminatedAt = nowMs;
          } else {
            const updatedSig = freshById.get(sid) || freshById.get(String(c.id));
            if (updatedSig) c.signal = updatedSig;
          }
        }
      }
    }

    // 2. Score & inject newly arrived pulse signals into the live session
    injectWave(session.state, newSignals, {
      clusters,
      marketIndex,
      getSignalMarketMatch,
      nowMs,
      deskFilter,
      // Keep a real waiting bench (#11+) behind the 10 stage slots so slain
      // warriors can be replaced by waiting challengers.
      maxActive: ARENA_POOL_MAX,
      maxPerWave: ARENA_POOL_MAX,
    });
    topUpArenaPool();

    // 3. Incrementally diff Top 10 fighters in-place (surviving stay put, departed get KO'd, new drop in!)
    syncFightersFromSession();
    renderVsBar();
    renderDeck();
    renderSmashHud();
    rememberArenaRoster(newSignals);
  }

  const onSignalsUpdated = (ev) => {
    const fresh = ev?.detail?.signals;
    if (Array.isArray(fresh) && fresh.length) {
      syncPulseSignals(fresh);
    }
  };
  window.addEventListener("mushroom:signals-updated", onSignalsUpdated);
  section.syncPulseSignals = syncPulseSignals;
  section.getChallengerSwapLog = () => challengerSwapLog.slice();
  section.getArenaRosterIds = () => arenaRoster.slice();
  section.getArenaDebug = () => ({ contenders: session.state.contenders.length, alive: session.getAlive().length, departed: session.state.contenders.filter((c) => c.pulseDeparted).length, roster: arenaRoster.slice(), desk: deskFilter, wave: session.state.waveNumber, inputSignals: signals.length });

  // =========================================================================
  // MAIN 60FPS ANIMATION LOOP
  // =========================================================================
  syncFightersFromSession();
  renderVsBar();
  renderDeck();
  renderSmashHud();
  const rememberArenaRoster = (sourceSignals = signals) => {
    if (!session.state.contenders.some((c) => c.alive)) return;
    const contenders = session.state.contenders.slice();
    // Prefer the signals that produced the contenders; fall back to the signals
    // attached to the contenders themselves (boot signals may be a stale seed).
    const pool = [];
    if (Array.isArray(sourceSignals)) pool.push(...sourceSignals);
    if (Array.isArray(signals) && signals !== sourceSignals) pool.push(...signals);
    for (const c of contenders) if (c?.signal) pool.push(c.signal);
    setTimeout(() => writeArenaRosterCache(pool, contenders), 0);
  };
  rememberArenaRoster();

  let disposed = false;
  const reduced = prefersReducedMotion();

  let wasConnected = section.isConnected;

  function scheduleNextFrame() {
    if (disposed || rafId || !isStageVisible || document.hidden) return;
    rafId = requestAnimationFrame(tick);
  }

  // Fixed 60 Hz physics with render interpolation: every animation frame paints
  // exactly once, with fighters drawn between their previous and current physics
  // positions by alpha = accumulator / step. This removes the old draw-skip gate
  // (renderAccumulatorMs >= 16.6667) that produced 0-2-0-2 stutter on 60 Hz displays
  // (and uneven cadence on 120/144 Hz), and keeps high-refresh displays smooth.
  const FIXED_STEP_SECONDS = 1 / 60;
  const MAX_FRAME_DELTA_SECONDS = 0.05;
  const MAX_CATCH_UP_STEPS = 3;
  // Above ~75 Hz, cap canvas paints near 120 Hz (still interpolated) to save GPU.
  const HIGH_REFRESH_MIN_PAINT_MS = 1000 / 125;
  let simulationAccumulator = 0;
  let lastPaintTs = 0;
  let paintPending = false;
  const refreshSamples = [];
  let isHighRefresh = false;

  function snapshotPrevPositions() {
    for (const f of fighters.values()) {
      f.prevX = f.x;
      f.prevY = f.y;
    }
  }

  function computeRenderPositions(alpha) {
    for (const f of fighters.values()) {
      const px = Number.isFinite(f.prevX) ? f.prevX : f.x;
      const py = Number.isFinite(f.prevY) ? f.prevY : f.y;
      // Teleports (respawn drops, clash snap-ins) are not interpolated.
      if (Math.abs(f.x - px) > 140 || Math.abs(f.y - py) > 140) {
        f.renderX = f.x;
        f.renderY = f.y;
      } else {
        f.renderX = px + (f.x - px) * alpha;
        f.renderY = py + (f.y - py) * alpha;
      }
    }
  }

  function swapToRenderPositions() {
    for (const f of fighters.values()) {
      f.simX = f.x;
      f.simY = f.y;
      f.x = f.renderX;
      f.y = f.renderY;
    }
  }

  function restoreSimPositions() {
    for (const f of fighters.values()) {
      if (Number.isFinite(f.simX)) {
        f.x = f.simX;
        f.y = f.simY;
      }
    }
  }

  function paintFrame(alpha) {
    computeRenderPositions(alpha);
    swapToRenderPositions();
    try {
      updateFollowingCards(FIXED_STEP_SECONDS);
      drawScene();
    } finally {
      restoreSimPositions();
    }
  }

  function noteRefreshInterval(deltaMs) {
    if (deltaMs <= 0 || deltaMs > 40) return;
    refreshSamples.push(deltaMs);
    if (refreshSamples.length > 45) refreshSamples.shift();
    if (refreshSamples.length >= 20) {
      const sorted = [...refreshSamples].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      isHighRefresh = median < 1000 / 75;
    }
  }

  function tick(ts) {
    rafId = 0;
    if (disposed) return;
    if (section.isConnected) {
      wasConnected = true;
    } else if (wasConnected) {
      unregisterThreeDisposer(disposer);
      disposer();
      return;
    }
    if (!isStageVisible || document.hidden) return;
    // The full-screen share dialog covers the battle. Leave GPU time for the
    // video presenter and resume without simulating the time spent recording.
    if (document.documentElement.classList.contains("msh-share-open")) {
      lastTs = 0;
      scheduleNextFrame();
      return;
    }

    if (!lastTs) lastTs = ts;
    const rawMs = Math.max(0, ts - lastTs);
    noteRefreshInterval(rawMs);
    const elapsedMs = Math.min(MAX_FRAME_DELTA_SECONDS * 1000, rawMs);
    lastTs = ts;
    simulationAccumulator = Math.min(
      simulationAccumulator + elapsedMs / 1000,
      FIXED_STEP_SECONDS * MAX_CATCH_UP_STEPS,
    );

    let steps = 0;
    while (simulationAccumulator >= FIXED_STEP_SECONDS && steps < MAX_CATCH_UP_STEPS) {
      snapshotPrevPositions();
      clock += FIXED_STEP_SECONDS;
      if (!reduced) stepPhysicsAndAI(FIXED_STEP_SECONDS);
      simulationAccumulator -= FIXED_STEP_SECONDS;
      steps += 1;
    }

    // Throttle paints only on genuinely high-refresh displays (>75 Hz), and only
    // down to ~120 paints/s; 60 Hz displays paint on every rAF.
    const sincePaint = ts - lastPaintTs;
    if (!isHighRefresh || paintPending || sincePaint >= HIGH_REFRESH_MIN_PAINT_MS - 0.5) {
      const alpha = reduced ? 1 : clamp(simulationAccumulator / FIXED_STEP_SECONDS, 0, 1);
      paintFrame(alpha);
      lastPaintTs = ts;
      paintPending = false;
    } else {
      paintPending = true;
    }

    if (ts - hudDirtyAt > 420) {
      hudDirtyAt = ts;
      renderSmashHud();
    }
    rafId = requestAnimationFrame(tick);
  }

  syncCanvasSize();
  updateFollowingCards(0.016);
  drawScene();

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
    if (disposed) return;
    syncCanvasSize();
    updateFollowingCards(0.016);
    drawScene();
  }) : null;
  ro?.observe(stageWrap);

  const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((entries) => {
    isStageVisible = entries.some((e) => e.isIntersecting);
    if (isStageVisible && !document.hidden) {
      lastTs = 0;
      simulationAccumulator = 0;
      paintPending = true;
      scheduleNextFrame();
    } else if (!isStageVisible && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }, { threshold: 0.01, rootMargin: "120px" }) : null;
  io?.observe(stageWrap);

  const onVisibilityChange = () => {
    if (!document.hidden && isStageVisible) {
      lastTs = 0;
      simulationAccumulator = 0;
      paintPending = true;
      scheduleNextFrame();
    } else if (document.hidden && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  const themeObs = typeof MutationObserver !== "undefined" ? new MutationObserver(() => {
    if (!disposed) {
      stageCacheLight = null;
      drawScene();
    }
  }) : null;
  themeObs?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  scheduleNextFrame();

  const openingTimer = setTimeout(() => {
    if (!disposed && session.state.round === 0 && autoBattle && isStageVisible && !document.hidden) triggerClash();
  }, 700);

  const autoTimer = setInterval(() => {
    if (!disposed && autoBattle && !activeClash && isStageVisible && !document.hidden) triggerClash();
  }, 6500);

  const disposer = () => {
    if (disposed) return;
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    clearTimeout(openingTimer);
    clearInterval(autoTimer);
    ro?.disconnect();
    io?.disconnect();
    themeObs?.disconnect();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("mushroom:signals-updated", onSignalsUpdated);
    ribbonStage.dispose();
  };
  registerThreeDisposer(disposer);

  stageWrap.__arenaDebug = {
    getFighters: () => Array.from(fighters.values()),
    getSpotlight: () => activeFinisherSpotlight,
    triggerLethalFinisher: (moveId) => {
      const alive = Array.from(fighters.values()).filter((f) => !f.koState);
      if (alive.length < 2) return null;
      let attacker = alive.find((f) => f.classKit?.moveIds?.includes(moveId)) || alive[0];
      let target = alive.find((f) => f.id !== attacker.id) || alive[1];
      if (!attacker || !target) return null;
      const move = SIGNATURE_MOVES_BY_ID[moveId];
      if (!move) return null;
      const ability = describeClassAbility(attacker.archetypeId || "paladinChampion", move);
      // Position cleanly in center-right arena so both the finisher and the ring-out throw arc read clearly
      attacker.x = 420;
      attacker.y = 398;
      attacker.facing = 1;
      target.x = 560;
      target.y = 398;
      target.facing = -1;
      activeFinisherSpotlight = null;
      finisherGlobalCooldownUntil = 0;
      executeClassAbility(attacker, target, ability, { isFinishingKo: true, free: true, forceUltimate: true });
      return { attackerId: attacker.id, targetId: target.id, moveId };
    },
  };

  return section;
}
