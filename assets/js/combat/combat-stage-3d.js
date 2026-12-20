/**
 * Shared Real Three.js r170 3D Combat Stage with Offline HDR Selective Bloom,
 * ACES Filmic Tone Mapping, Sculpted Runic Stone Arena, Real 3D Ribbon Character Rigs,
 * 3D Hitbox & Weapon-Path Inspector, and Custom GLSL CombatVFX3D.
 */

import { sampleMovePhase } from "./move-format.js";
import { CombatVFX3D, ELEMENT_HDR_PALETTES } from "./combat-vfx-3d.js";

const WORLD_SCALE = 0.0155;
const CENTER_X = 330;

function createArenaStoneTextures(THREE) {
  const size = 1024;
  const diffCanvas = document.createElement("canvas");
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext("2d");

  // Rich weathered slate stone radial base
  const grad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "#242a38");
  grad.addColorStop(0.55, "#191e2a");
  grad.addColorStop(0.88, "#121620");
  grad.addColorStop(1, "#0b0e16");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle stone masonry noise & radial flagstones
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 5;
    const v = 22 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 12}, 0.14)`;
    ctx.fillRect(x, y, r, r);
  }

  // Concentric carved stone rings & radial stone seams
  const cx = size / 2;
  const cy = size / 2;
  ctx.strokeStyle = "rgba(8, 10, 16, 0.72)";
  ctx.lineWidth = 5;
  for (const rad of [130, 255, 380, 470]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 3;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 130, cy + Math.sin(a) * 130);
    ctx.lineTo(cx + Math.cos(a) * 470, cy + Math.sin(a) * 470);
    ctx.stroke();
  }

  // Engraved metallic bronze-gold inlaid rings
  ctx.strokeStyle = "rgba(195, 160, 96, 0.42)";
  ctx.lineWidth = 3;
  for (const rad of [138, 263, 388, 462]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Emissive rune canvas (responds to elemental energy!)
  const emCanvas = document.createElement("canvas");
  emCanvas.width = size;
  emCanvas.height = size;
  const ectx = emCanvas.getContext("2d");
  ectx.fillStyle = "#000000";
  ectx.fillRect(0, 0, size, size);
  ectx.strokeStyle = "#ffffff";
  ectx.lineWidth = 3.5;
  ectx.beginPath();
  ectx.arc(cx, cy, 263, 0, Math.PI * 2);
  ectx.stroke();
  ectx.lineWidth = 2.5;
  ectx.beginPath();
  ectx.arc(cx, cy, 388, 0, Math.PI * 2);
  ectx.stroke();

  // Carved glyph dashes along the outer rune ring
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ectx.save();
    ectx.translate(cx + Math.cos(a) * 325, cy + Math.sin(a) * 325);
    ectx.rotate(a + Math.PI / 2);
    ectx.fillStyle = i % 3 === 0 ? "#ffffff" : "rgba(255,255,255,0.45)";
    ectx.fillRect(-5, -14, 10, 28);
    if (i % 2 === 0) ectx.fillRect(-10, -3, 20, 6);
    ectx.restore();
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.anisotropy = 4;

  return { map, emissiveMap };
}

function createSkyDome(THREE) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDarken: { value: 0 },
      uTint: { value: new THREE.Color(0x283a62) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDarken;
      uniform vec3 uTint;
      varying vec3 vWorldDir;
      void main() {
        float h = clamp(vWorldDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 zenith  = vec3(0.025, 0.035, 0.075);
        vec3 horizon = mix(vec3(0.07, 0.10, 0.17), uTint * 0.35, 0.45);
        vec3 ground  = vec3(0.02, 0.025, 0.045);
        vec3 col = h > 0.48
          ? mix(horizon, zenith, pow((h - 0.48) / 0.52, 0.7))
          : mix(ground, horizon, smoothstep(0.2, 0.48, h));
        float aurora = sin(vWorldDir.x * 5.0 + uTime * 0.25) * cos(vWorldDir.z * 4.0 - uTime * 0.18);
        col += uTint * max(0.0, aurora) * 0.055 * smoothstep(0.45, 0.85, h);
        col *= mix(1.0, 0.22, uDarken);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(34, 24, 16), mat);
}

// ============================================================================
// OFFLINE HDR SELECTIVE BLOOM + ACES FILMIC POST-PROCESSING PIPELINE
// ============================================================================
class HDRBloomPipeline {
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

    this.hdrRT = new THREE.WebGLRenderTarget(width, height, { ...rtOpts, depthBuffer: true, stencilBuffer: false });
    const hw = Math.max(2, Math.floor(width / 2));
    const hh = Math.max(2, Math.floor(height / 2));
    const qw = Math.max(2, Math.floor(width / 4));
    const qh = Math.max(2, Math.floor(height / 4));

    this.bloomHalfA = new THREE.WebGLRenderTarget(hw, hh, { ...rtOpts, depthBuffer: false });
    this.bloomHalfB = new THREE.WebGLRenderTarget(hw, hh, { ...rtOpts, depthBuffer: false });
    this.bloomQtrA  = new THREE.WebGLRenderTarget(qw, qh, { ...rtOpts, depthBuffer: false });
    this.bloomQtrB  = new THREE.WebGLRenderTarget(qw, qh, { ...rtOpts, depthBuffer: false });

    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    // 1. Bright-pass extraction (only HDR emissive VFX > 0.88 bloom!)
    this.brightMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: 0.88 },
        uKnee: { value: 0.35 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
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
          gl_FragColor = vec4(col * clamp(contrib, 0.0, 4.0), 1.0);
        }
      `,
    });

    // 2. Separable 9-tap Gaussian blur
    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / hw, 1 / hh) },
        uDirection: { value: new THREE.Vector2(1, 0) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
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

    // 3. Final ACES Filmic Tone Mapping + Multi-Mip Bloom Composite + Vignette
    this.compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        tBloomHalf: { value: null },
        tBloomQtr: { value: null },
        uBloomStrength: { value: 0.72 },
        uExposure: { value: 1.08 },
        uTimeSlow: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform sampler2D tBloomHalf;
        uniform sampler2D tBloomQtr;
        uniform float uBloomStrength;
        uniform float uExposure;
        uniform float uTimeSlow;
        varying vec2 vUv;

        vec3 ACESFilm(vec3 x) {
          float a = 2.51;
          float b = 0.03;
          float c = 2.43;
          float d = 0.59;
          float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          vec3 base = texture2D(tScene, vUv).rgb;
          vec3 b1   = texture2D(tBloomHalf, vUv).rgb;
          vec3 b2   = texture2D(tBloomQtr, vUv).rgb;
          vec3 hdr  = base + (b1 * 0.62 + b2 * 0.52) * uBloomStrength;

          // Subtle cinematic vignette
          vec2 vigP = vUv * 2.0 - 1.0;
          float vig = 1.0 - dot(vigP, vigP) * 0.16;
          hdr *= clamp(vig, 0.65, 1.0);

          // Perfect Parry subtle golden time-slow tint
          if (uTimeSlow > 0.01) {
            float l = dot(hdr, vec3(0.299, 0.587, 0.114));
            hdr = mix(hdr, vec3(l) * vec3(1.08, 0.96, 0.78), uTimeSlow * 0.35);
          }

          vec3 mapped = ACESFilm(hdr * uExposure);
          // Linear -> sRGB encoding
          vec3 srgb = pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2));
          gl_FragColor = vec4(srgb, 1.0);
        }
      `,
    });

    this.quadMesh = new THREE.Mesh(quadGeo, this.compositeMat);
    this.quadScene.add(this.quadMesh);
  }

  resize(width, height) {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    this.hdrRT.setSize(w, h);
    this.bloomHalfA.setSize(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2)));
    this.bloomHalfB.setSize(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2)));
    this.bloomQtrA.setSize(Math.max(2, Math.floor(w / 4)), Math.max(2, Math.floor(h / 4)));
    this.bloomQtrB.setSize(Math.max(2, Math.floor(w / 4)), Math.max(2, Math.floor(h / 4)));
  }

  render(scene, camera, opts = {}) {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }

    // Pass 1: Render 3D scene into HDR target
    r.setRenderTarget(this.hdrRT);
    r.clear();
    r.render(scene, camera);

    // Pass 2: Bright-pass into half-res target
    this.brightMat.uniforms.tDiffuse.value = this.hdrRT.texture;
    this.quadMesh.material = this.brightMat;
    r.setRenderTarget(this.bloomHalfA);
    r.render(this.quadScene, this.quadCam);

    // Pass 3: Horizontal + Vertical blur at half-res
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

    // Pass 4: Wide quarter-res Gaussian bloom halo
    this.blurMat.uniforms.uTexelSize.value.set(1 / this.bloomQtrA.width, 1 / this.bloomQtrA.height);
    this.blurMat.uniforms.tDiffuse.value = this.bloomHalfA.texture;
    this.blurMat.uniforms.uDirection.value.set(1, 0);
    r.setRenderTarget(this.bloomQtrB);
    r.render(this.quadScene, this.quadCam);

    this.blurMat.uniforms.tDiffuse.value = this.bloomQtrB.texture;
    this.blurMat.uniforms.uDirection.value.set(0, 1);
    r.setRenderTarget(this.bloomQtrA);
    r.render(this.quadScene, this.quadCam);

    // Pass 5: Composite + ACES Filmic to screen
    this.compositeMat.uniforms.tScene.value = this.hdrRT.texture;
    this.compositeMat.uniforms.tBloomHalf.value = this.bloomHalfA.texture;
    this.compositeMat.uniforms.tBloomQtr.value = this.bloomQtrA.texture;
    this.compositeMat.uniforms.uBloomStrength.value = opts.bloomStrength ?? 0.72;
    this.compositeMat.uniforms.uTimeSlow.value = opts.timeSlow ?? 0;
    this.quadMesh.material = this.compositeMat;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
  }

  dispose() {
    this.hdrRT.dispose();
    this.bloomHalfA.dispose();
    this.bloomHalfB.dispose();
    this.bloomQtrA.dispose();
    this.bloomQtrB.dispose();
    this.quadMesh.geometry.dispose();
    this.brightMat.dispose();
    this.blurMat.dispose();
    this.compositeMat.dispose();
  }
}

// ============================================================================
// MAIN 3D COMBAT STAGE
// ============================================================================
export class CombatStage3D {
  constructor(containerEl, options = {}) {
    this.container = containerEl;
    this.options = options;
    this.ready = false;
    this.disposed = false;
    this.showHitboxes = options.showHitboxes !== false;
    this.vfxEnabled = options.vfxEnabled !== false;

    this.THREE = null;
    this.ribbon = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.bloom = null;
    this.vfx3d = null;
    this.materialLibrary = null;

    this.fighters = new Map(); // fighterId -> { archetype, instance, pivot, lastState, lastPhase }
    this.hitboxGroup = null;
    this.ambientMotes = null;
    this.skyDome = null;
    this.arenaFloorMat = null;
    this.keyLight = null;
    this.hemiLight = null;
    this.rimLight = null;

    // Interactive orbit camera state
    this.camOrbit = {
      azimuth: 0.14,
      polar: 0.34,
      distance: 5.55,
      target: { x: 0.15, y: 0.85, z: 0 },
      targetAzimuth: 0.14,
      targetPolar: 0.34,
      targetDistance: 5.55,
      dragging: false,
      lastX: 0,
      lastY: 0,
    };

    this._time = 0;
    this._onResize = null;
  }

  async init(runtime) {
    const [THREE, envMod, ribbon] = await Promise.all([
      import("../../vendor/three.module.min.js"),
      import("../../vendor/RoomEnvironment.js").catch(() => null),
      import("../ribbon-engine/index.js"),
    ]);
    if (this.disposed) return;

    this.THREE = THREE;
    this.ribbon = ribbon;
    this.runtime = runtime;

    const w = Math.max(320, this.container.clientWidth || 860);
    const h = Math.max(300, this.container.clientHeight || 480);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping; // Handled in HDRBloomPipeline ACES pass!
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.domElement.className = "clab-3d-canvas";
    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x070a14, 0.036);
    this.scene = scene;

    // RoomEnvironment PMREM for crisp metallic / armor / crystal reflections
    if (envMod?.RoomEnvironment) {
      try {
        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(new envMod.RoomEnvironment(), 0.04).texture;
        scene.environmentIntensity = 0.72;
        pmrem.dispose();
      } catch { /* optional */ }
    }

    const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 80);
    this.camera = camera;

    // Atmospheric sky dome
    this.skyDome = createSkyDome(THREE);
    scene.add(this.skyDome);

    // Three-point hero lighting with real PCFSoftShadowMap shadows
    this.keyLight = new THREE.DirectionalLight(0xfff1dc, 2.55);
    this.keyLight.position.set(-3.2, 6.2, 4.4);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 22;
    this.keyLight.shadow.camera.left = -5.5;
    this.keyLight.shadow.camera.right = 5.5;
    this.keyLight.shadow.camera.top = 5.5;
    this.keyLight.shadow.camera.bottom = -4.5;
    this.keyLight.shadow.normalBias = 0.025;
    scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x88b8ff, 1.9);
    this.rimLight.position.set(3.4, 3.8, -4.5);
    scene.add(this.rimLight);

    this.hemiLight = new THREE.HemisphereLight(0xc8dcff, 0x262030, 0.65);
    scene.add(this.hemiLight);

    // Sculpted circular runic stone arena pedestal
    this._buildArenaFloor();
    this._buildAmbientMotes();

    // Shared painterly material library for all 3D ribbon fighters
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);
    const createLib = ribbon.createRibbonMaterialLibrary || ribbon.createMaterialLibrary;
    this.materialLibrary = createLib(THREE, {}, { maxAnisotropy: maxAniso });

    // 3D Hitbox & Weapon-Path Inspector layer
    this.hitboxGroup = new THREE.Group();
    this.hitboxGroup.name = "CombatHitboxInspector3D";
    scene.add(this.hitboxGroup);

    // Custom GLSL 3D VFX engine
    this.vfx3d = new CombatVFX3D(THREE, scene, (x, y, id) => this.mapCoord(x, y, id), {
      vfxEnabled: this.vfxEnabled,
    });
    if (runtime) this.vfx3d.attach(runtime);

    // Offline HDR Selective Bloom + ACES Filmic post-processing pipeline
    this.bloom = new HDRBloomPipeline(THREE, renderer, w * renderer.getPixelRatio(), h * renderer.getPixelRatio());

    // Orbit & zoom controls
    this._bindCameraControls(renderer.domElement);
    this._onResize = () => this.resize();
    window.addEventListener("resize", this._onResize);

    this.ready = true;
    this.syncFighters(runtime);
  }

  _buildArenaFloor() {
    const THREE = this.THREE;
    const { map, emissiveMap } = createArenaStoneTextures(THREE);
    this.arenaFloorMat = new THREE.MeshStandardMaterial({
      map,
      emissiveMap,
      emissive: new THREE.Color(0x5288ff),
      emissiveIntensity: 0.45,
      roughness: 0.72,
      metalness: 0.18,
    });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.6, 0.5, 64), this.arenaFloorMat);
    floor.position.y = -0.25;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Outer beveled stone ring & glowing recessed trim
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x3b3545,
      roughness: 0.55,
      metalness: 0.45,
    });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(6.22, 0.14, 12, 64), trimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.02;
    rim.receiveShadow = true;
    this.scene.add(rim);
  }

  _buildAmbientMotes() {
    const THREE = this.THREE;
    const count = 140;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.0 + Math.random() * 6.5;
      pos[i * 3 + 0] = Math.cos(a) * r;
      pos[i * 3 + 1] = 0.25 + Math.random() * 4.2;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xb8d4ff,
      size: 0.055,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ambientMotes = new THREE.Points(geo, mat);
    this.scene.add(this.ambientMotes);
  }

  _bindCameraControls(dom) {
    const o = this.camOrbit;
    dom.addEventListener("pointerdown", (e) => {
      o.dragging = true;
      o.lastX = e.clientX;
      o.lastY = e.clientY;
      dom.setPointerCapture?.(e.pointerId);
    });
    dom.addEventListener("pointermove", (e) => {
      if (!o.dragging) return;
      const dx = e.clientX - o.lastX;
      const dy = e.clientY - o.lastY;
      o.lastX = e.clientX;
      o.lastY = e.clientY;
      o.targetAzimuth -= dx * 0.007;
      o.targetPolar = Math.max(0.12, Math.min(1.25, o.targetPolar + dy * 0.006));
    });
    const endDrag = () => { o.dragging = false; };
    dom.addEventListener("pointerup", endDrag);
    dom.addEventListener("pointercancel", endDrag);
    dom.addEventListener("wheel", (e) => {
      e.preventDefault();
      o.targetDistance = Math.max(3.1, Math.min(10.5, o.targetDistance + e.deltaY * 0.004));
    }, { passive: false });
  }

  setCameraPreset(preset) {
    const o = this.camOrbit;
    if (preset === "closeup") {
      o.targetAzimuth = 0.22;
      o.targetPolar = 0.24;
      o.targetDistance = 4.15;
    } else if (preset === "topdown") {
      o.targetAzimuth = 0.0;
      o.targetPolar = 1.08;
      o.targetDistance = 7.2;
    } else {
      // Heroic 3/4 action framing
      o.targetAzimuth = 0.14;
      o.targetPolar = 0.34;
      o.targetDistance = 5.55;
    }
  }

  mapCoord(x, y, fighterId = null) {
    const THREE = this.THREE;
    const groundY = this.runtime?.bounds?.groundY ?? 270;
    const wx = (x - CENTER_X) * WORLD_SCALE;
    const wy = Math.max(0, (groundY - y) * WORLD_SCALE);
    let wz = 0;
    if (fighterId === "dummy_2") wz = -0.68;
    else if (fighterId === "dummy_3") wz = 0.68;
    return new THREE.Vector3(wx, wy, wz);
  }

  setVfxEnabled(enabled) {
    this.vfxEnabled = Boolean(enabled);
    this.vfx3d?.setVfxEnabled(this.vfxEnabled);
  }

  setShowHitboxes(show) {
    this.showHitboxes = Boolean(show);
    if (this.hitboxGroup) this.hitboxGroup.visible = this.showHitboxes;
  }

  clearVfx() {
    this.vfx3d?.clear();
  }

  syncFighters(runtime) {
    if (!this.ready || !runtime) return;
    const THREE = this.THREE;
    const activeIds = new Set(runtime.fighters.keys());

    // Remove stale fighters
    for (const [id, rec] of this.fighters.entries()) {
      if (!activeIds.has(id) || rec.archetype !== runtime.fighters.get(id)?.characterId) {
        this.scene.remove(rec.pivot);
        try { rec.instance.dispose?.(); } catch {}
        this.fighters.delete(id);
      }
    }

    // Spawn missing fighters with our real 3D ribbon rigs!
    for (const f of runtime.fighters.values()) {
      if (this.fighters.has(f.id)) continue;
      const archetype = f.characterId || "paladinChampion";
      const instance = this.ribbon.createRibbonCharacterInstance(THREE, {
        name: "CombatLab_" + f.id + "_" + archetype,
        materialLibrary: this.materialLibrary,
        bodyConfig: "standard",
        initialAnimation: "idle",
      });
      try { instance.equipment.equipPreset(archetype); } catch (err) { console.warn("[combat-stage-3d] equipPreset", archetype, err); }
      const pivot = new THREE.Group();
      pivot.add(instance.root);
      instance.root.traverse((obj) => {
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      this.scene.add(pivot);
      this.fighters.set(f.id, {
        archetype,
        instance,
        pivot,
        lastState: "idle",
        lastPhase: null,
        spinAngle: 0,
      });
    }
  }

  _updateHitboxInspector(runtime) {
    const THREE = this.THREE;
    // Clear previous frame's 3D debug geometry cleanly
    while (this.hitboxGroup.children.length > 0) {
      const ch = this.hitboxGroup.children[0];
      this.hitboxGroup.remove(ch);
      ch.geometry?.dispose();
      ch.material?.dispose();
    }
    if (!this.showHitboxes || !runtime) return;

    const hero = runtime.fighters.get("hero");
    if (!hero) return;

    // 1. Preferred range ground arc for hero
    const pr = hero.profile.preferredRange;
    const hPos = this.mapCoord(hero.x, hero.y, hero.id);
    const innerR = Math.max(0.15, pr.min * WORLD_SCALE);
    const outerR = Math.max(innerR + 0.15, pr.max * WORLD_SCALE);
    const rangeMesh = new THREE.Mesh(
      new THREE.RingGeometry(innerR, outerR, 40),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    rangeMesh.rotation.x = -Math.PI / 2;
    rangeMesh.position.set(hPos.x, 0.025, hPos.z);
    this.hitboxGroup.add(rangeMesh);

    if (!hero.activeMove) return;
    const move = hero.activeMove.move;
    const phaseInfo = sampleMovePhase(move, hero.activeMove.elapsedMs);
    const active = phaseInfo.inCollision;
    const colHex = active ? 0xff3b5c : 0x38bdf8;

    // 2. 3D Weapon Path TubeGeometry spline + directional arrowheads
    const wp = move.phases?.execution?.weaponPath || move.weaponPath;
    if (Array.isArray(wp) && wp.length >= 2) {
      const pts = [];
      for (const pt of wp) {
        if (!Number.isFinite(pt?.x) || !Number.isFinite(pt?.y)) continue;
        const p3 = this.mapCoord(hero.x + pt.x * hero.facing, hero.y + pt.y, hero.id);
        p3.z += Math.sin((pt.angle || 0) * 1.4) * 0.65;
        p3.y = Math.max(0.2, p3.y + 0.15);
        if (pts.length === 0 || pts[pts.length - 1].distanceToSquared(p3) > 1e-4) pts.push(p3);
      }
      if (pts.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: active ? 0xfbbf24 : 0x38bdf8,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      this.hitboxGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.04, 8, false), tubeMat));
      // Directional arrowhead cone at end of weapon path
      const endP = pts[pts.length - 1];
      const prevP = pts[pts.length - 2];
      const dir = new THREE.Vector3().subVectors(endP, prevP).normalize();
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 12), tubeMat.clone());
      arrow.position.copy(endP);
      arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.hitboxGroup.add(arrow);
      }

      // Glowing current weapon sample orb
      if (hero.lastWeaponSample && Number.isFinite(hero.lastWeaponSample.x) && Number.isFinite(hero.lastWeaponSample.y)) {
      const sampleP = this.mapCoord(hero.lastWeaponSample.x, hero.lastWeaponSample.y, hero.id);
      sampleP.z += Math.sin((hero.lastWeaponSample.angle || 0) * 1.4) * 0.65;
      sampleP.y = Math.max(0.2, sampleP.y + 0.15);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.095, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xfff066 })
      );
      orb.position.copy(sampleP);
      this.hitboxGroup.add(orb);
      }
    }

    // 3. Translucent 3D collision volumes
    for (const shape of (move.phases?.collisionWindow?.shapes || move.collisionShapes || [])) {
      const sPos = this.mapCoord(hero.x + (shape.offsetX || 0) * hero.facing, hero.y + (shape.offsetY || 0), hero.id);
      const mat = new THREE.MeshBasicMaterial({
        color: colHex,
        transparent: true,
        opacity: active ? 0.34 : 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const wireMat = new THREE.MeshBasicMaterial({
        color: colHex,
        wireframe: true,
        transparent: true,
        opacity: active ? 0.85 : 0.45,
      });

      let geo = null;
      if (shape.type === "circle" || shape.type === "zone") {
        const r = Math.max(0.25, (shape.radius || 65) * WORLD_SCALE);
        geo = new THREE.CylinderGeometry(r, r, 1.35, 28, 1, false);
        sPos.y = 0.68;
      } else if (shape.type === "box") {
        const bw = Math.max(0.3, (shape.width || 70) * WORLD_SCALE);
        const bh = Math.max(0.4, (shape.height || 60) * WORLD_SCALE);
        geo = new THREE.BoxGeometry(bw, bh, 1.1);
        sPos.y = Math.max(0.5, sPos.y + 0.4);
      } else if (shape.type === "ray") {
        const len = Math.max(0.6, (shape.width || 240) * WORLD_SCALE);
        const bh = Math.max(0.35, (shape.height || 44) * WORLD_SCALE);
        geo = new THREE.BoxGeometry(len, bh, 0.75);
        sPos.x += (len * 0.5) * hero.facing;
        sPos.y = 0.85;
      } else if (shape.type === "arc") {
        const r = Math.max(0.35, (shape.radius || 85) * WORLD_SCALE);
        const span = Math.min(Math.PI * 2, shape.arcSpan || 1.8);
        geo = new THREE.CylinderGeometry(r, r, 1.25, 24, 1, false, -span * 0.5, span);
        sPos.y = 0.72;
      }

      if (geo) {
        const m1 = new THREE.Mesh(geo, mat);
        m1.position.copy(sPos);
        if (shape.type === "arc") m1.rotation.y = hero.facing >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        const m2 = new THREE.Mesh(geo.clone(), wireMat);
        m2.position.copy(sPos);
        m2.rotation.copy(m1.rotation);
        this.hitboxGroup.add(m1, m2);
      }
    }
  }

  stepSimulation(dt, runtime) {
    if (!this.ready || this.disposed) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this._time += clampedDt;
    this.runtime = runtime;

    this.syncFighters(runtime);

    // Update 3D character rigs, animations, expressions, and root-motion choreography
    for (const f of runtime.fighters.values()) {
      const rec = this.fighters.get(f.id);
      if (!rec) continue;
      const p3 = this.mapCoord(f.x, f.y, f.id);

      // Class-specific idle choreography even with VFX OFF!
      let hoverY = 0;
      let leanZ = 0;
      if (f.characterId === "arcaneSage" && f.state !== "defeated") {
        hoverY = 0.14 + Math.sin(this._time * 3.1 + (f.id === "hero" ? 0 : 1.5)) * 0.07;
      }
      if (f.state === "attacking" && f.activeMove) {
        const ph = sampleMovePhase(f.activeMove.move, f.activeMove.elapsedMs);
        if (ph.phase === "anticipation") leanZ = -0.18 * f.facing;
        else if (ph.phase === "execution") leanZ = 0.24 * f.facing;
        if (f.activeMove.move.primitives?.movement?.includes("spin") && ph.phase === "execution") {
          rec.spinAngle += clampedDt * 18.0;
        } else {
          rec.spinAngle *= 0.82;
        }
      } else {
        rec.spinAngle *= 0.82;
      }

      if (f.state === "knockback" || f.state === "staggered") leanZ = -0.32 * f.facing;
      if (f.state === "defeated") {
        rec.pivot.rotation.z = -1.15 * f.facing;
      } else {
        rec.pivot.rotation.z += (leanZ - rec.pivot.rotation.z) * Math.min(1, clampedDt * 14);
      }

      rec.pivot.position.set(p3.x, p3.y + hoverY, p3.z);
      // 3/4 heroic facing toward opponent while showing chest/face to camera
      const targetYaw = (f.facing >= 0 ? 1.05 : -1.05) + rec.spinAngle;
      rec.pivot.rotation.y += (targetYaw - rec.pivot.rotation.y) * Math.min(1, clampedDt * 14);

      // Drive real ribbon-engine animator states & expressions
      const anim = rec.instance.animator;
      const rig = rec.instance.rig;
      if (f.state !== rec.lastState) {
        if (f.state === "attacking") {
          const isCast = f.characterId === "arcaneSage" || f.activeMove?.move?.primitives?.attack?.[0] === "projectile";
          anim.triggerOneShot?.(isCast ? "cast" : "attack", 0.55);
          rig.setExpression?.("angry");
        } else if (f.state === "staggered" || f.state === "knockback") {
          anim.triggerOneShot?.("hit", 0.38);
          rig.setExpression?.("hurt");
        } else if (f.state === "dodging") {
          anim.triggerOneShot?.("jump", 0.35);
          rig.setExpression?.("surprised");
        } else if (f.state === "moving") {
          anim.setState?.("run");
          rig.setExpression?.("neutral");
        } else if (f.state === "victory") {
          anim.setState?.("victory");
          rig.setExpression?.("happy");
        } else {
          anim.setState?.("idle");
          rig.setExpression?.("neutral");
        }
        rec.lastState = f.state;
      }
      anim.update(f.state === "frozen" ? 0 : clampedDt);
    }

    // Update 3D VFX & Hitbox Inspector
    this.vfx3d.update(clampedDt);
    this._updateHitboxInspector(runtime);

    // Mood-responsive lighting & arena rune emissive glow
    const mood = this.vfx3d.mood;
    if (this.skyDome) {
      this.skyDome.material.uniforms.uTime.value = this._time;
      this.skyDome.material.uniforms.uDarken.value = mood.skyDarken;
      const pal = ELEMENT_HDR_PALETTES[mood.activeElement] || ELEMENT_HDR_PALETTES.physical;
      this.skyDome.material.uniforms.uTint.value.setRGB(...pal.primary);
    }
    if (this.arenaFloorMat) {
      const pal = ELEMENT_HDR_PALETTES[mood.activeElement] || ELEMENT_HDR_PALETTES.physical;
      this.arenaFloorMat.emissive.setRGB(...pal.primary);
      this.arenaFloorMat.emissiveIntensity = 0.35 + mood.runePulse * 1.45;
    }
    if (this.keyLight) this.keyLight.intensity = 2.55 * (1 - mood.skyDarken * 0.62);
    if (this.hemiLight) this.hemiLight.intensity = 0.65 * (1 - mood.skyDarken * 0.65);

    // Subtle floating ambient dust motes
    if (this.ambientMotes) {
      this.ambientMotes.rotation.y = this._time * 0.04;
    }

    // Smooth orbit camera + combat framing + directional hit shake
    const o = this.camOrbit;
    o.azimuth += (o.targetAzimuth - o.azimuth) * Math.min(1, clampedDt * 8);
    o.polar += (o.targetPolar - o.polar) * Math.min(1, clampedDt * 8);
    o.distance += (o.targetDistance - mood.cameraZoomBias - o.distance) * Math.min(1, clampedDt * 8);

    // Center camera gently between hero and first target
    const hero = runtime.fighters.get("hero");
    const dummy = runtime.fighters.get("dummy_1");
    if (hero && dummy) {
      const midX = ((hero.x + dummy.x) * 0.5 - CENTER_X) * WORLD_SCALE;
      o.target.x += (midX - o.target.x) * Math.min(1, clampedDt * 5);
    }

    const shake = mood.cameraShake * 0.18;
    const sx = shake > 0.001 ? (Math.random() - 0.5) * shake : 0;
    const sy = shake > 0.001 ? (Math.random() - 0.5) * shake : 0;

    const rHoriz = Math.cos(o.polar) * o.distance;
    this.camera.position.set(
      o.target.x + Math.sin(o.azimuth) * rHoriz + sx,
      o.target.y + Math.sin(o.polar) * o.distance + sy,
      o.target.z + Math.cos(o.azimuth) * rHoriz
    );
    this.camera.lookAt(o.target.x, o.target.y, o.target.z);

  }

  renderFrame() {
    if (!this.ready || this.disposed) return;
    const mood = this.vfx3d.mood;
    this.bloom.render(this.scene, this.camera, {
      bloomStrength: this.vfxEnabled ? 0.54 : 0.16,
      timeSlow: mood.timeSlowTint,
    });
  }

  updateAndRender(dt, runtime) {
    this.stepSimulation(dt, runtime);
    this.renderFrame();
  }

  resize() {
    if (!this.ready || this.disposed) return;
    const w = Math.max(320, this.container.clientWidth || 860);
    const h = Math.max(300, this.container.clientHeight || 480);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    const dpr = this.renderer.getPixelRatio();
    this.bloom?.resize(w * dpr, h * dpr);
  }

  dispose() {
    this.disposed = true;
    if (this._onResize) window.removeEventListener("resize", this._onResize);
    for (const rec of this.fighters.values()) {
      try { rec.instance.dispose?.(); } catch {}
    }
    this.fighters.clear();
    this.vfx3d?.dispose();
    this.bloom?.dispose();
    this.materialLibrary?.dispose?.();
    if (this.renderer?.domElement?.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
    this.renderer?.dispose();
  }
}
