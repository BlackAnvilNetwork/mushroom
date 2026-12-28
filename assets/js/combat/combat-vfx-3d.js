/**
 * Studio-Grade Custom GLSL 3D VFX Engine for Mushroom Procedural Combat System.
 * Purely data-driven by CombatRuntime events (move, trajectory, velocity, phase,
 * impactPoint, element, character) — zero gameplay logic inside VFX.
 *
 * Uses custom GLSL ShaderMaterials (FBM noise erosion, Fresnel rims, volumetric god-rays,
 * event-horizon black hole, boiling plasma fireball, ice crystal caustics, self-drawing
 * arcane magic circles, ground-crack decals), 3D tapered ribbon trails, procedural 3D
 * branching roots / giant glowing mushrooms / jagged lightning tubes, GPU-friendly
 * InstancedMesh particles, and dynamic pooled PointLights.
 */

export const ELEMENT_HDR_PALETTES = Object.freeze({
  physical:  { primary: [1.0, 0.92, 0.78], secondary: [0.85, 0.88, 0.96], glow: 0xffe4b5, boost: 2.2 },
  divine:    { primary: [1.0, 0.88, 0.38], secondary: [1.0, 0.98, 0.84],  glow: 0xffd54f, boost: 3.4 },
  arcane:    { primary: [0.76, 0.38, 1.0], secondary: [0.35, 0.86, 1.0],  glow: 0xc084fc, boost: 3.2 },
  gravity:   { primary: [0.48, 0.22, 0.98], secondary: [0.92, 0.32, 1.0], glow: 0x7c3aed, boost: 3.5 },
  mycelium:  { primary: [0.28, 0.96, 0.68], secondary: [0.78, 1.0, 0.45], glow: 0x34d399, boost: 2.8 },
  fire:      { primary: [1.0, 0.42, 0.08], secondary: [1.0, 0.88, 0.25],  glow: 0xff6b1a, boost: 3.6 },
  ice:       { primary: [0.38, 0.88, 1.0], secondary: [0.88, 0.98, 1.0],  glow: 0x38bdf8, boost: 3.0 },
  lightning: { primary: [0.42, 0.82, 1.0], secondary: [0.96, 0.98, 1.0],  glow: 0x60a5fa, boost: 3.8 },
});


// ============================================================================
// BATTLE ARENA CHROMA GUARD (arenaMode only)
// ============================================================================
// The arena composites the HDR scene through ACES Filmic. ACES desaturates any
// bright colour toward white once its channels climb past ~1.0, and additive
// stacking (DoubleSide shells, nested tubes, particle clouds) pushes even
// saturated palettes there. This guard runs on the final fragment colour of
// every CombatVFX3D material in arena mode only:
//   1. normalises by the max channel (keeps hue),
//   2. raises saturation (pushes the weaker channels down) so near-white
//      palette entries (physical cream, divine/lightning/ice "hot" whites)
//      pick up a tint,
//   3. soft-caps the peak so stacked layers roll off below the ACES white point,
//   4. optionally re-tints near-neutral results toward the effect's element hue.
const ARENA_CHROMA_GLSL = /* glsl */ `
uniform vec3 uArenaTint;
uniform float uArenaTintAmt;
uniform float uArenaCap;
vec3 arenaChromaGuard(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  if (mx <= 1e-4) return c;
  vec3 h = clamp(c / mx, 0.0, 1.0);
  h = pow(h, vec3(2.2));
  float mn = min(h.r, min(h.g, h.b));
  float sat = 1.0 - mn;
  vec3 tint = uArenaTint / max(max(uArenaTint.r, uArenaTint.g), max(uArenaTint.b, 1e-4));
  tint = pow(clamp(tint, 0.0, 1.0), vec3(1.4));
  float neutral = 1.0 - smoothstep(0.10, 0.85, sat);
  h = mix(h, tint, neutral * uArenaTintAmt);
  float peak = uArenaCap * (1.0 - exp(-mx / max(uArenaCap, 1e-3)));
  return h * peak;
}
`;

// Element hue used to re-tint near-neutral (white / grey) fragments in the arena.
export const ARENA_ELEMENT_TINTS = Object.freeze({
  physical: [1.0, 0.50, 0.06],
  divine: [1.0, 0.66, 0.10],
  arcane: [0.66, 0.26, 1.0],
  gravity: [0.52, 0.22, 1.0],
  mycelium: [0.16, 1.0, 0.46],
  fire: [1.0, 0.36, 0.05],
  ice: [0.22, 0.66, 1.0],
  lightning: [0.26, 0.58, 1.0],
});

// Battle Arena cast palette override (set only while an arena-mode CombatVFX3D
// handles an event; JS is single-threaded so Combat Lab is never affected).
let ACTIVE_ARENA_PALETTE = null;
let ACTIVE_ARENA_ELEMENT = null;
function getPalette(element) {
  if (ACTIVE_ARENA_PALETTE) {
    if (element === "gravity" || element === "divine") return ARENA_SIGNATURE_PALETTES[element];
    return ACTIVE_ARENA_PALETTE;
  }
  return ELEMENT_HDR_PALETTES[element] || ELEMENT_HDR_PALETTES.physical;
}

// ============================================================================
// SHARED GLSL NOISE & SHADER LIBRARY
// ============================================================================
const GLSL_NOISE = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}
`;

function createRibbonMaterial(THREE, pal, opts = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: opts.opacity ?? 1.0 },
      uColorA: { value: new THREE.Color(...pal.primary) },
      uColorB: { value: new THREE.Color(...pal.secondary) },
      uBoost: { value: opts.boost ?? pal.boost },
      uStyle: { value: opts.style ?? 0.0 }, // 0=metallic, 1=mycelium, 2=arcane/fire
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uBoost;
      uniform float uStyle;
      varying vec2 vUv;
      ${GLSL_NOISE}
      void main() {
        // vUv.x = along ribbon (0=tail, 1=head), vUv.y = across width (0..1)
        float across = abs(vUv.y - 0.5) * 2.0;
        float n = fbm(vec2(vUv.x * 6.0 - uTime * 5.0, vUv.y * 3.5 + uStyle * 1.7));
        float edgeMask = smoothstep(1.0, 0.12, across + (n - 0.45) * 0.65);
        float headFade = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        float core = exp(-across * across * 6.0) * smoothstep(0.15, 0.85, vUv.x);
        vec3 col = mix(uColorA, uColorB, clamp(core * 1.25 + n * 0.35, 0.0, 1.0));
        float alpha = edgeMask * headFade * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * (uBoost * (0.65 + core * 1.15)), alpha);
      }
    `,
  });
}

function createVolumetricBeamMaterial(THREE, pal, boost = 3.2) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uColorA: { value: new THREE.Color(...pal.primary) },
      uColorB: { value: new THREE.Color(...pal.secondary) },
      uBoost: { value: boost },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uBoost;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      ${GLSL_NOISE}
      void main() {
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float cylFade = pow(ndv, 1.35);
        float rays = fbm(vec2(vUv.x * 14.0, vUv.y * 3.0 - uTime * 3.8));
        float fine = vnoise(vec2(vUv.x * 28.0 + 1.3, vUv.y * 6.0 - uTime * 6.5));
        float vFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float intensity = cylFade * vFade * (0.55 + rays * 0.75 + fine * 0.35);
        vec3 col = mix(uColorA, uColorB, clamp(ndv * 0.8 + fine * 0.4, 0.0, 1.0));
        float alpha = clamp(intensity * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(col * uBoost * (0.7 + ndv * 0.8), alpha);
      }
    `,
  });
}

function createShockwaveRingMaterial(THREE, pal, boost = 3.2) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: 1.0 },
      uColorA: { value: new THREE.Color(...pal.primary) },
      uColorB: { value: new THREE.Color(...pal.secondary) },
      uBoost: { value: boost },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uBoost;
      varying vec2 vUv;
      ${GLSL_NOISE}
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float n = fbm(vec2(ang * 4.0 + uTime * 2.0, r * 6.0 - uTime * 3.0));
        float ringR = mix(0.12, 0.94, uProgress);
        float thickness = mix(0.18, 0.07, uProgress);
        float dist = abs(r - ringR + (n - 0.5) * 0.07);
        float band = smoothstep(thickness, 0.0, dist);
        float innerGlow = smoothstep(ringR, ringR - 0.25, r) * smoothstep(ringR - 0.35, ringR, r) * 0.4;
        float alpha = (band + innerGlow) * uOpacity * smoothstep(1.0, 0.85, r);
        if (alpha < 0.01) discard;
        vec3 col = mix(uColorA, uColorB, clamp(band * 1.2, 0.0, 1.0));
        gl_FragColor = vec4(col * uBoost, alpha);
      }
    `,
  });
}

function createMagicCircleMaterial(THREE, pal, boost = 3.0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uDrawProgress: { value: 1.0 },
      uOpacity: { value: 1.0 },
      uColorA: { value: new THREE.Color(...pal.primary) },
      uColorB: { value: new THREE.Color(...pal.secondary) },
      uBoost: { value: boost },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDrawProgress;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uBoost;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float normAng = fract((ang + 3.14159265) / 6.2831853);
        float drawMask = smoothstep(uDrawProgress + 0.02, uDrawProgress - 0.06, normAng) * step(r, uDrawProgress * 1.15);

        // Concentric rune rings
        float outerRing = smoothstep(0.032, 0.008, abs(r - 0.90));
        float midRing   = smoothstep(0.022, 0.006, abs(r - 0.68));
        float innerRing = smoothstep(0.024, 0.006, abs(r - 0.36));

        // Rotating hexagram / geometric rune star
        float a1 = ang + uTime * 0.85;
        float a2 = -ang + uTime * 0.55;
        float hex1 = cos(floor(0.5 + a1 / 1.047197) * 1.047197 - a1) * r;
        float hex2 = cos(floor(0.5 + a2 / 1.047197) * 1.047197 - a2) * r;
        float star = smoothstep(0.026, 0.005, abs(hex1 - 0.58)) + smoothstep(0.026, 0.005, abs(hex2 - 0.58));

        // Glyph ticks between outer and mid rings
        float glyphBand = step(0.71, r) * step(r, 0.87);
        float ticks = smoothstep(0.35, 0.85, sin(ang * 24.0 + uTime * 1.6)) * glyphBand * 0.85;
        float spokes = smoothstep(0.96, 0.995, abs(cos(ang * 6.0 - uTime * 0.7))) * step(0.36, r) * step(r, 0.90) * 0.55;

        float centerGlow = exp(-r * r * 7.0) * 0.5;
        float pattern = clamp(outerRing + midRing + innerRing + star * 0.85 + ticks + spokes + centerGlow, 0.0, 1.5);
        float alpha = pattern * drawMask * uOpacity;
        if (alpha < 0.015) discard;
        vec3 col = mix(uColorA, uColorB, clamp(outerRing + star * 0.5 + centerGlow, 0.0, 1.0));
        gl_FragColor = vec4(col * uBoost, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

function createBlackHoleMaterial(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        vPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vPos;
      ${GLSL_NOISE}
      void main() {
        float ndv = clamp(dot(normalize(vNormalV), normalize(vViewDir)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 3.2);
        float n = fbm(vPos.xy * 5.0 + vec2(uTime * 1.4, -uTime * 1.1));
        vec3 rimCol = mix(vec3(0.45, 0.12, 1.0), vec3(1.0, 0.38, 0.98), fresnel) * (3.6 + n * 1.6);
        // Pitch black singularity core with blazing ultraviolet event horizon
        vec3 col = mix(vec3(0.01, 0.005, 0.02), rimCol, smoothstep(0.18, 0.85, fresnel + n * 0.15));
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

function createVortexTornadoMaterial(THREE, pal, boost = 3.4) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uColorA: { value: new THREE.Color(...pal.primary) },
      uColorB: { value: new THREE.Color(...pal.secondary) },
      uBoost: { value: boost },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float twist = vUv.y * 4.5 - uTime * 7.5;
        float c = cos(twist);
        float s = sin(twist);
        float wobble = 1.0 + 0.14 * sin(vUv.y * 10.0 - uTime * 9.0);
        p.x = (position.x * c - position.z * s) * wobble;
        p.z = (position.x * s + position.z * c) * wobble;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uBoost;
      varying vec2 vUv;
      ${GLSL_NOISE}
      void main() {
        vec2 suv = vec2(vUv.x * 5.0 + vUv.y * 2.5 - uTime * 2.8, vUv.y * 4.0 - uTime * 3.6);
        float n = fbm(suv);
        float streaks = smoothstep(0.26, 0.78, n);
        float vMask = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float alpha = streaks * vMask * uOpacity;
        if (alpha < 0.02) discard;
        vec3 col = mix(uColorA, uColorB, clamp(streaks * 1.15, 0.0, 1.0));
        gl_FragColor = vec4(col * uBoost, alpha);
      }
    `,
  });
}

function createMoltenFireballMaterial(THREE, boost = 3.6) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uBoost: { value: boost },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying float vDisp;
      ${GLSL_NOISE}
      void main() {
        vUv = uv;
        float n = fbm(uv * 6.0 + vec2(uTime * 1.8, -uTime * 1.4));
        vDisp = n;
        vec3 displaced = position + normal * (n - 0.45) * 0.24;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uBoost;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying float vDisp;
      ${GLSL_NOISE}
      void main() {
        float n = fbm(vUv * 8.0 + vec2(-uTime * 2.1, uTime * 1.5));
        float heat = clamp(vDisp * 0.65 + n * 0.65, 0.0, 1.0);
        float ndv = clamp(dot(normalize(vNormalV), normalize(vViewDir)), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.0);
        vec3 crust = vec3(0.22, 0.04, 0.01);
        vec3 lava  = vec3(1.0, 0.34, 0.04) * uBoost;
        vec3 core  = vec3(1.0, 0.94, 0.65) * (uBoost * 1.35);
        vec3 col = mix(crust, lava, smoothstep(0.25, 0.62, heat + rim * 0.35));
        col = mix(col, core, smoothstep(0.65, 0.92, heat + rim * 0.25));
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

function createIceCrystalMaterial(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.9 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec2 vUv;
      ${GLSL_NOISE}
      void main() {
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float fresnel = pow(1.0 - ndv, 2.2);
        float caustic = vnoise(vUv * 12.0 + vec2(uTime * 0.6, -uTime * 0.4));
        vec3 col = mix(vec3(0.25, 0.78, 1.0), vec3(0.95, 0.99, 1.0), clamp(fresnel * 1.2 + caustic * 0.45, 0.0, 1.0));
        float alpha = clamp((0.35 + fresnel * 0.75) * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(col * (2.2 + fresnel * 1.8), alpha);
      }
    `,
  });
}

function createGroundCrackMaterial(THREE, pal, boost = 3.0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uColorA: { value: new THREE.Color(...pal.primary) },
      uColorB: { value: new THREE.Color(...pal.secondary) },
      uBoost: { value: boost },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uBoost;
      varying vec2 vUv;
      ${GLSL_NOISE}
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float warp = (fbm(p * 6.5) - 0.5) * 0.48;
        float spokes = abs(sin((ang + warp) * 7.0));
        float cracks = smoothstep(0.16, 0.02, spokes) * smoothstep(1.0, 0.15, r);
        float center = exp(-r * r * 9.0) * 0.85;
        float pulse = 0.85 + 0.15 * sin(uTime * 8.0);
        float intensity = (cracks + center) * pulse;
        float alpha = clamp(intensity * uOpacity, 0.0, 1.0);
        if (alpha < 0.02) discard;
        vec3 col = mix(uColorA, uColorB, clamp(center + cracks * 0.6, 0.0, 1.0));
        gl_FragColor = vec4(col * uBoost, alpha);
      }
    `,
  });
}

function createStarFlareMaterial(THREE, pal, boost = 4.2) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: 1.0 },
      uColorA: { value: new THREE.Color(...pal.primary) },
      uColorB: { value: new THREE.Color(...pal.secondary) },
      uBoost: { value: boost },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uBoost;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float core = exp(-r * r * 14.0);
        float hRay = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 2.8);
        float vRay = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 2.8);
        float dRay = exp(-abs(p.x - p.y) * 20.0) * exp(-r * 3.5) * 0.6 + exp(-abs(p.x + p.y) * 20.0) * exp(-r * 3.5) * 0.6;
        float lum = (core * 1.4 + hRay + vRay + dRay) * smoothstep(1.0, 0.7, r);
        float alpha = clamp(lum * uOpacity, 0.0, 1.0);
        if (alpha < 0.01) discard;
        vec3 col = mix(uColorA, uColorB, clamp(core + (hRay + vRay) * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(col * uBoost, alpha);
      }
    `,
  });
}


// ============================================================================
// BATTLE ARENA CRISP VFX REBUILD (arenaMode only)
// ============================================================================
// Curated, high-contrast arcade/anime colour themes. Each has a saturated
// primary, a contrasting secondary, a bright (tinted, never flat white) core,
// a rim highlight and a dark edge. Combat Lab keeps ELEMENT_HDR_PALETTES.
const hexToRgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const arenaTheme = (name, primary, secondary, core, rim, darkEdge) => Object.freeze({
  name,
  primary: hexToRgb(primary),
  secondary: hexToRgb(secondary),
  core: hexToRgb(core),
  rim: hexToRgb(rim),
  darkEdge: hexToRgb(darkEdge),
  glow: primary,
  boost: 1.7,
});
export const ARENA_VFX_PALETTES = Object.freeze([
  arenaTheme("solar_crimson_gold", 0xff2e4c, 0xffaa1d, 0xffe07a, 0xff7a59, 0x5a0a1c),
  arenaTheme("electric_cyan_cobalt", 0x00e5ff, 0x2962ff, 0x99f6ff, 0x4fc3ff, 0x071a5c),
  arenaTheme("arcane_magenta_violet", 0xff2bd6, 0x7c3aed, 0xffb8f2, 0xc05cff, 0x2a0a4a),
  arenaTheme("blaze_orange_ember", 0xff5a00, 0xffd000, 0xffd98a, 0xff9e2c, 0x5c1a00),
  arenaTheme("royal_indigo_rose", 0x6366f1, 0xf43f5e, 0xc4b5fd, 0xa78bfa, 0x1e1b4b),
  arenaTheme("plasma_teal_mint", 0x06b6d4, 0x14b8a6, 0x9ff3fb, 0x67e8f9, 0x053b45),
  arenaTheme("storm_blue_gold", 0x38bdf8, 0xfacc15, 0xbae6fd, 0x7dd3fc, 0x0c2d5a),
  arenaTheme("crimson_violet_ruby", 0xe11d48, 0xa855f7, 0xfda4af, 0xf472b6, 0x3b0764),
  arenaTheme("lime_gold_sunburst", 0xa3e635, 0xf59e0b, 0xfef08a, 0xd9f99d, 0x365314),
]);
// Iconic signatures keep their authored identity (rich, cohesive), never re-rolled.
const ARENA_SIGNATURE_PALETTES = Object.freeze({
  gravity: arenaTheme("gravity_violet", 0x8b3dff, 0xd946ef, 0xe9d5ff, 0xa855f7, 0x1e0a3c),
  divine: arenaTheme("divine_gold", 0xffb000, 0xffe066, 0xfff1b0, 0xffd54f, 0x6b3d00),
});

// Semi-random palette picker: shuffled bag so every theme appears before any
// repeats, and the first draw of a new bag never equals the previous cast.
export function createArenaPalettePicker(rng = Math.random) {
  let bag = [];
  let last = -1;
  return function next() {
    if (!bag.length) {
      bag = ARENA_VFX_PALETTES.map((_, i) => i);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      if (bag.length > 1 && bag[bag.length - 1] === last) {
        [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      }
    }
    last = bag.pop();
    return ARENA_VFX_PALETTES[last];
  };
}

function crispMaterial(THREE, uniforms, fragmentBody, extra = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: extra.blending ?? THREE.AdditiveBlending,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      ${fragmentBody}
    `,
  });
}

const col3 = (THREE, c) => new THREE.Color(c[0], c[1], c[2]);

// Razor shockwave ring: thin primary outer edge + bright tinted inner rim.
function createCrispRingMaterial(THREE, pal) {
  return crispMaterial(THREE, {
    uProgress: { value: 0 },
    uOpacity: { value: 1 },
    uPrimary: { value: col3(THREE, pal.primary) },
    uSecondary: { value: col3(THREE, pal.secondary) },
    uCore: { value: col3(THREE, pal.core) },
  }, /* glsl */ `
    uniform float uProgress;
    uniform float uOpacity;
    uniform vec3 uPrimary;
    uniform vec3 uSecondary;
    uniform vec3 uCore;
    void main() {
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      float ang = atan(p.y, p.x);
      float R = mix(0.08, 0.92, 1.0 - pow(1.0 - uProgress, 2.2));
      float spikes = 1.0 + 0.035 * cos(ang * 12.0);
      float outer = smoothstep(0.035, 0.0, abs(r - R * spikes));
      float inner = smoothstep(0.018, 0.0, abs(r - (R * spikes - 0.07)));
      float trail = smoothstep(R - 0.22, R, r) * step(r, R) * 0.22;
      float a = (outer + inner * 0.9 + trail) * uOpacity * smoothstep(1.0, 0.94, r);
      if (a < 0.01) discard;
      vec3 col = uPrimary * outer * 1.5 + uCore * inner * 1.35 + uSecondary * trail * 2.0;
      gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
    }
  `);
}

// Concentric thin rune rings with tick glyphs (ground sigils / columns).
function createCrispRuneMaterial(THREE, pal) {
  return crispMaterial(THREE, {
    uTime: { value: 0 },
    uOpacity: { value: 1 },
    uPrimary: { value: col3(THREE, pal.primary) },
    uSecondary: { value: col3(THREE, pal.secondary) },
    uCore: { value: col3(THREE, pal.core) },
  }, /* glsl */ `
    uniform float uTime;
    uniform float uOpacity;
    uniform vec3 uPrimary;
    uniform vec3 uSecondary;
    uniform vec3 uCore;
    void main() {
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float ang = atan(p.y, p.x);
      float o = smoothstep(0.022, 0.004, abs(r - 0.92));
      float m = smoothstep(0.016, 0.003, abs(r - 0.70));
      float i = smoothstep(0.014, 0.003, abs(r - 0.40));
      float band = step(0.73, r) * step(r, 0.89);
      float seg = step(0.55, fract(ang / 6.2831853 * 16.0 + uTime * 0.25));
      float ticks = band * seg;
      float spokes = smoothstep(0.985, 0.998, abs(cos(ang * 4.0 - uTime * 0.6))) * step(0.40, r) * step(r, 0.92) * 0.7;
      float a = (o + m + i + ticks * 0.9 + spokes) * uOpacity;
      if (a < 0.012) discard;
      vec3 col = uPrimary * o * 1.6 + uSecondary * (m + ticks) * 1.4 + uCore * (i + spokes) * 1.2;
      gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
    }
  `);
}

// Sharp tapered N-point impact star flash (camera facing).
function createCrispStarMaterial(THREE, pal, points = 4) {
  return crispMaterial(THREE, {
    uOpacity: { value: 1 },
    uSharp: { value: points >= 8 ? 0.10 : 0.16 },
    uPoints: { value: points },
    uPrimary: { value: col3(THREE, pal.primary) },
    uSecondary: { value: col3(THREE, pal.secondary) },
    uCore: { value: col3(THREE, pal.core) },
  }, /* glsl */ `
    uniform float uOpacity;
    uniform float uSharp;
    uniform float uPoints;
    uniform vec3 uPrimary;
    uniform vec3 uSecondary;
    uniform vec3 uCore;
    void main() {
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      float ang = atan(p.y, p.x);
      // Tapered diamond spikes: |sin| shaped angular profile raised to a power.
      float spikes = pow(abs(cos(ang * uPoints * 0.5)), 10.0);
      float diag = pow(abs(cos(ang * 2.0 + 0.7853981)), 14.0) * 0.55;
      float reach = max(spikes, uPoints >= 8.0 ? diag : 0.0);
      float body = smoothstep(reach, reach - 0.12, r) * step(0.001, reach);
      float rimLine = smoothstep(0.05, 0.0, abs(r - reach * 0.92)) * step(0.05, reach);
      float core = exp(-r * r * 40.0);
      float a = (body + rimLine * 0.6 + core) * uOpacity * smoothstep(1.0, 0.9, r);
      if (a < 0.01) discard;
      vec3 col = mix(uPrimary * 1.45, uSecondary * 1.35, smoothstep(0.15, 0.85, r));
      col = mix(col, uCore * 1.5, core);
      gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
    }
  `);
}

// Crescent wind-blade: thin tapered arc, saturated body, bright leading edge.
function createCrispBladeMaterial(THREE, pal) {
  return crispMaterial(THREE, {
    uOpacity: { value: 1 },
    uPrimary: { value: col3(THREE, pal.primary) },
    uSecondary: { value: col3(THREE, pal.secondary) },
    uCore: { value: col3(THREE, pal.core) },
  }, /* glsl */ `
    uniform float uOpacity;
    uniform vec3 uPrimary;
    uniform vec3 uSecondary;
    uniform vec3 uCore;
    void main() {
      float u = vUv.x;
      float v = vUv.y;
      float taper = pow(sin(u * 3.14159265), 0.7);
      float across = abs(v - 0.5) * 2.0;
      float inside = smoothstep(taper, taper - 0.18, across);
      float lead = smoothstep(0.22, 0.0, abs(across - taper * 0.82)) * taper;
      float tailFade = smoothstep(0.0, 0.25, u);
      float a = (inside * 0.85 + lead) * tailFade * uOpacity;
      if (a < 0.012) discard;
      vec3 col = mix(uPrimary * 1.35, uSecondary * 1.3, u);
      col = mix(col, uCore * 1.45, lead);
      gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
    }
  `);
}

function buildCrescentGeometry(THREE, radius, arc, width, segments = 28) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const a = (u - 0.5) * arc;
    const taper = Math.pow(Math.sin(u * Math.PI), 0.7);
    const w = width * taper;
    const cx = Math.cos(a) * radius;
    const cz = Math.sin(a) * radius;
    positions.push(cx - Math.cos(a) * w, 0, cz - Math.sin(a) * w);
    positions.push(cx + Math.cos(a) * w, 0, cz + Math.sin(a) * w);
    uvs.push(u, 0, u, 1);
    if (i < segments) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// Energy beam strip: saturated edges, tinted bright core, scrolling energy flow.
function createCrispBeamMaterial(THREE, pal) {
  return crispMaterial(THREE, {
    uTime: { value: 0 },
    uOpacity: { value: 1 },
    uPrimary: { value: col3(THREE, pal.primary) },
    uSecondary: { value: col3(THREE, pal.secondary) },
    uCore: { value: col3(THREE, pal.core) },
  }, /* glsl */ `
    uniform float uTime;
    uniform float uOpacity;
    uniform vec3 uPrimary;
    uniform vec3 uSecondary;
    uniform vec3 uCore;
    void main() {
      float across = abs(vUv.y - 0.5) * 2.0;
      float body = smoothstep(1.0, 0.55, across);
      float core = smoothstep(0.42, 0.05, across);
      float flow = 0.8 + 0.2 * sin(vUv.x * 40.0 - uTime * 30.0);
      float ends = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
      float a = (body * 0.9 + core * 0.4) * ends * uOpacity;
      if (a < 0.012) discard;
      vec3 col = mix(uPrimary * 1.5, uSecondary * 1.35, smoothstep(0.2, 1.0, across));
      col = mix(col, uCore * 1.45, core * 0.8);
      gl_FragColor = vec4(col * flow, clamp(a, 0.0, 1.0));
    }
  `);
}

// Jagged plasma filament helix wrapped around a beam axis (built along +X).
function buildHelixFilamentGeometry(THREE, length, radius, turns, phase, thickness = 0.025, segments = 90) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = t * Math.PI * 2 * turns + phase;
    const jag = 1.0 + 0.18 * Math.sin(t * 57.0 + phase * 3.0);
    pts.push(new THREE.Vector3(t * length, Math.cos(a) * radius * jag, Math.sin(a) * radius * jag));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, segments, thickness, 5, false);
}

// Vertical lance: tapered spear along +Y (tip at top), uv.y along length.
function buildLanceGeometry(THREE, height, radius, segments = 18) {
  const geo = new THREE.CylinderGeometry(radius * 0.15, radius, height, segments, 1, true);
  return geo;
}

// Flat diamond (rhombus) for rising sparks / arrow heads.
function buildDiamondGeometry(THREE, w, h) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([0, h / 2, 0, w / 2, 0, 0, 0, -h / 2, 0, -w / 2, 0, 0], 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute([0.5, 1, 1, 0.5, 0.5, 0, 0, 0.5], 2));
  geo.setIndex([0, 3, 1, 3, 2, 1]);
  return geo;
}

// Battle Arena platform tops, in stage px (mirrors PLATFORMS in arena-3d.js).
// mapArenaCoord maps stage (sx, sy) -> local (sx / 44, -sy / 44), so a platform
// top at stage y sits at local y = -sy / 44.
export const ARENA_VFX_COORD_SCALE = 44;
export const ARENA_PLATFORMS = Object.freeze([
  Object.freeze({ id: "main", x: 74, y: 424, w: 812 }),
  Object.freeze({ id: "left", x: 108, y: 310, w: 214 }),
  Object.freeze({ id: "right", x: 638, y: 310, w: 214 }),
  Object.freeze({ id: "apex", x: 364, y: 204, w: 232 }),
]);
export const ARENA_GROUND_EPSILON = 0.03; // local units above the platform top

// ============================================================================
// 3D TAPERED RIBBON TRAIL BUILDER
// ============================================================================
function buildRibbonGeometry(THREE, points, width = 0.24) {
  const n = points.length;
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    const u = n > 1 ? i / (n - 1) : 1;
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    tangent.subVectors(next, prev);
    if (tangent.lengthSq() < 1e-6) tangent.set(1, 0, 0);
    tangent.normalize();
    side.crossVectors(tangent, up);
    if (side.lengthSq() < 1e-4) side.set(0, 0, 1);
    side.normalize();

    const taper = Math.sin(u * Math.PI * 0.85) * width * 0.5;
    const idx = i * 6;
    positions[idx + 0] = p.x + side.x * taper;
    positions[idx + 1] = p.y + side.y * taper + taper * 0.35;
    positions[idx + 2] = p.z + side.z * taper;
    positions[idx + 3] = p.x - side.x * taper;
    positions[idx + 4] = p.y - side.y * taper - taper * 0.35;
    positions[idx + 5] = p.z - side.z * taper;

    const uvIdx = i * 4;
    uvs[uvIdx + 0] = u;
    uvs[uvIdx + 1] = 0;
    uvs[uvIdx + 2] = u;
    uvs[uvIdx + 3] = 1;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// ============================================================================
// MAIN 3D VFX ENGINE
// ============================================================================
export class CombatVFX3D {
  constructor(THREE, scene, coordMapper, options = {}) {
    this.THREE = THREE;
    this.scene = scene;
    this.mapCoord = coordMapper; // (x, y, fighterId?) => THREE.Vector3
    this.vfxEnabled = options.vfxEnabled !== false;
    this.groundPlaneTilt = Number(options.groundPlaneTilt) || 0;
    this.arenaMode = Boolean(options.arenaMode);
    this.arenaPlatforms = Array.isArray(options.arenaPlatforms) && options.arenaPlatforms.length ? options.arenaPlatforms : null;
    this._arenaLocalArrows = [];
    // Playback speed multiplier for ONLY the 3D VFX simulation (effects, shaders,
    // particles, lights, trails, mood). 1 = authored speed (Combat Lab default).
    const ts = Number(options.vfxTimeScale);
    this.vfxTimeScale = Number.isFinite(ts) && ts > 0 ? ts : 1;
    this.maxTotalLightIntensity = Number(options.maxTotalLightIntensity) > 0
      ? Number(options.maxTotalLightIntensity)
      : (this.arenaMode ? 13.5 : Infinity);
    this.maxActiveLightColumns = Number(options.maxActiveLightColumns) > 0
      ? Number(options.maxActiveLightColumns)
      : (this.arenaMode ? 1 : Infinity);
    this.root = new THREE.Group();
    this.root.name = "CombatVFX3DRoot";
    scene.add(this.root);

    this.time = 0;
    this.effects = [];
    this.weaponTrails = new Map(); // fighterId -> { points, mesh, mat, pal, lastUpdate }
    this.particles = [];
    this.maxParticles = 1100;

    // Mood & camera feedback (read by CombatStage3D each frame)
    this.mood = {
      skyDarken: 0,
      skyDarkenTarget: 0,
      timeSlowTint: 0,
      cameraShake: 0,
      cameraZoomBias: 0,
      activeElement: "physical",
      runePulse: 0,
    };

    // Pooled dynamic PointLights for real-time 3D illumination of characters & arena floor
    this.lightPool = [];
    for (let i = 0; i < 6; i++) {
      const pt = new THREE.PointLight(0xffffff, 0, 11, 1.6);
      pt.position.set(0, -100, 0);
      this.root.add(pt);
      this.lightPool.push({ light: pt, life: 0, maxLife: 0.01, baseIntensity: 0, flicker: 0 });
    }

    // InstancedMesh particle batches (sparks/streaks, glowing orbs/embers/spores, tumbling shards/debris)
    this._initParticleBatches();
    this._unsub = null;
    this._runtime = null;
  }

  _initParticleBatches() {
    const THREE = this.THREE;
    const dummy = new THREE.Object3D();
    this._dummy = dummy;
    this._tmpColor = new THREE.Color();
    this._dirVec = new THREE.Vector3();
    this._zAxis = new THREE.Vector3(0, 0, 1);

    // 1. Stretched additive sparks / speed streaks / glowing embers
    const sparkGeo = new THREE.BoxGeometry(0.032, 0.032, 0.24);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, 550);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.count = 0;
    this.root.add(this.sparkMesh);

    // 2. Soft glowing orbs (spores, motes, embers, arcane dust)
    const orbGeo = new THREE.IcosahedronGeometry(0.055, 1);
    const orbMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.orbMesh = new THREE.InstancedMesh(orbGeo, orbMat, 450);
    this.orbMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.orbMesh.frustumCulled = false;
    this.orbMesh.count = 0;
    this.root.add(this.orbMesh);

    // 3. Tumbling 3D shards / leaves / molten rocks
    const shardGeo = new THREE.OctahedronGeometry(0.075, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.3,
    });
    this.shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, 220);
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shardMesh.frustumCulled = false;
    this.shardMesh.count = 0;
    this.root.add(this.shardMesh);

    if (this.arenaMode) {
      // Particle batches are shared across elements, so no single element tint:
      // per-particle colours are pre-saturated in emitParticles instead.
      // Orbs are soft round puffs that pile up into milky clouds, so they get a
      // lower cap and opacity; sparks/shards stay brighter streaks.
      this._installArenaChromaGuard(sparkMat, { tintAmt: 0.0, cap: 0.55 });
      this._installArenaChromaGuard(orbMat, { tintAmt: 0.0, cap: 0.42 });
      this._installArenaChromaGuard(shardMat, { tintAmt: 0.0, cap: 0.6 });
      orbMat.opacity = 0.62;
      sparkMat.opacity = 0.85;
    }
  }

  setVfxEnabled(enabled) {
    this.vfxEnabled = Boolean(enabled);
    this.root.visible = this.vfxEnabled;
    if (!this.vfxEnabled) this.clear();
  }

  attach(runtime) {
    if (this._unsub) this._unsub();
    this._runtime = runtime;
    this._unsub = runtime.onEvent((ev) => this.handleEvent(ev, runtime));
    return this._unsub;
  }

  clear() {
    for (const fx of this.effects) {
      this._disposeEffect(fx);
    }
    this.effects.length = 0;
    for (const tr of this.weaponTrails.values()) {
      if (tr.mesh) {
        this.root.remove(tr.mesh);
        tr.mesh.geometry?.dispose();
        tr.mat?.dispose();
      }
    }
    this.weaponTrails.clear();
    this.particles.length = 0;
    for (const a of this._arenaLocalArrows || []) {
      this.root.remove(a.mesh);
      if (a.ribbon) { this.root.remove(a.ribbon); a.ribbon.geometry.dispose(); a.ribbonMat?.dispose(); }
    }
    if (this._arenaLocalArrows) this._arenaLocalArrows.length = 0;
    this.sparkMesh.count = 0;
    this.orbMesh.count = 0;
    this.shardMesh.count = 0;
    for (const slot of this.lightPool) {
      slot.life = 0;
      slot.light.intensity = 0;
    }
    this.mood.skyDarken = 0;
    this.mood.skyDarkenTarget = 0;
    this.mood.timeSlowTint = 0;
    this.mood.cameraShake = 0;
    this.mood.cameraZoomBias = 0;
    this.mood.runePulse = 0;
  }

  _disposeEffect(fx) {
    if (fx.obj) {
      this.root.remove(fx.obj);
      fx.obj.traverse((child) => {
        if (child.geometry && !child.userData?.sharedGeo) child.geometry.dispose();
        if (child.material && !child.userData?.sharedMat) {
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
    }
  }

  _enforceLightColumnCap() {
    if (!Number.isFinite(this.maxActiveLightColumns)) return;
    const activeCols = this.effects.filter((fx) => fx && fx.isLightColumn && fx.age < fx.duration * 0.85);
    while (activeCols.length >= this.maxActiveLightColumns) {
      const oldest = activeCols.shift();
      if (oldest) oldest.age = Math.max(oldest.age, oldest.duration * 0.86);
    }
  }

  spawnLight(pos, colorHex, intensity, duration, flicker = 0) {
    let slot = this.lightPool.find((s) => s.life <= 0);
    if (!slot) slot = this.lightPool.reduce((a, b) => (a.life < b.life ? a : b));
    const tunedIntensity = this.arenaMode ? Math.min(9.5, intensity * 0.62) : intensity;
    slot.light.color.setHex(colorHex);
    slot.light.position.copy(pos);
    slot.light.intensity = tunedIntensity;
    slot.baseIntensity = tunedIntensity;
    slot.life = duration;
    slot.maxLife = Math.max(0.05, duration);
    slot.flicker = flicker;
  }

  emitParticles(kind, origin, count, opts = {}) {
    if (!this.vfxEnabled) return;
    const pal = getPalette(opts.element || "physical");
    // Arena: round glowing orbs pile up into soft cloudy blobs, so they become
    // crisp stretched spark streaks instead.
    if (this.arenaMode && kind === "orb") kind = "spark";
    const cA = opts.color || pal.primary;
    const cB = opts.colorB || pal.secondary;
    const boost = (opts.boost ?? pal.boost) * (this.arenaMode ? 0.7 : 1.0);
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.3) * Math.PI;
      const spd = (opts.speedMin ?? 1.2) + Math.random() * ((opts.speedMax ?? 4.8) - (opts.speedMin ?? 1.2));
      const mixT = Math.random();
      this.particles.push({
        kind, // "spark" | "orb" | "shard"
        x: origin.x + (Math.random() - 0.5) * (opts.spread ?? 0.3),
        y: origin.y + (Math.random() - 0.5) * (opts.spreadY ?? opts.spread ?? 0.3),
        z: origin.z + (Math.random() - 0.5) * (opts.spread ?? 0.3),
        floorY: opts.floorY ?? (this.arenaMode ? this._arenaGround(origin, 0.03).y : (origin.y < 0 ? origin.y - 0.9 : 0.03)),
        minZ: origin.z - 3.2,
        maxZ: origin.z + 3.2,
        vx: (opts.dirX ?? Math.cos(theta) * Math.cos(phi)) * spd + (Math.random() - 0.5) * (opts.jitter ?? 1.2),
        vy: (opts.dirY ?? Math.abs(Math.sin(phi)) * 0.9 + 0.35) * spd + (opts.upBias ?? 0),
        vz: (opts.dirZ ?? Math.sin(theta) * Math.cos(phi)) * spd + (Math.random() - 0.5) * (opts.jitter ?? 1.2),
        gravity: opts.gravity ?? (kind === "orb" ? -0.45 : 7.5),
        drag: opts.drag ?? 0.96,
        scale: (opts.scaleMin ?? 0.65) + Math.random() * ((opts.scaleMax ?? 1.55) - (opts.scaleMin ?? 0.65)),
        life: (opts.lifeMin ?? 0.35) + Math.random() * ((opts.lifeMax ?? 0.95) - (opts.lifeMin ?? 0.35)),
        maxLife: 1.0,
        r: (cA[0] * (1 - mixT) + cB[0] * mixT) * boost,
        g: (cA[1] * (1 - mixT) + cB[1] * mixT) * boost,
        b: (cA[2] * (1 - mixT) + cB[2] * mixT) * boost,
        orbitCenter: opts.orbitCenter ? opts.orbitCenter.clone() : null,
        orbitSwirl: opts.orbitSwirl ?? 0,
        rot: Math.random() * Math.PI * 2,
        rotSpd: (Math.random() - 0.5) * 10,
      });
      this.particles[this.particles.length - 1].maxLife = this.particles[this.particles.length - 1].life;
      if (this.arenaMode) this._saturateArenaParticle(this.particles[this.particles.length - 1], opts.element || "physical");
    }
  }

  // Battle Arena only: pull HDR emissive gain down so stacked additive layers keep their
  // saturated palette colors (gold, crimson, emerald, violet, cyan) instead of clipping to white.
  _tuneArenaHdrGain(obj) {
    if (!this.arenaMode || !obj) return;
    const gain = 0.7;
    obj.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) {
        if (!m || m.userData.__arenaHdrTuned) continue;
        m.userData.__arenaHdrTuned = true;
        if (m.uniforms?.uBoost) m.uniforms.uBoost.value *= gain;
        if (m.isMeshBasicMaterial && m.color && Math.max(m.color.r, m.color.g, m.color.b) > 1.0) {
          m.color.multiplyScalar(gain);
        }
      }
    });
  }

  // Battle Arena only: push near-white particle colours (physical cream, pale
  // arrow/lightning/ice highlights) toward a saturated elemental hue so impact
  // bursts and clouds read as colour instead of white sparks.
  _saturateArenaParticle(p, element) {
    const mx = Math.max(p.r, p.g, p.b, 1e-5);
    let h = [p.r / mx, p.g / mx, p.b / mx].map((v) => Math.pow(Math.max(0, v), 2.2));
    const sat = 1 - Math.min(...h);
    const t = ARENA_ELEMENT_TINTS[element] || ARENA_ELEMENT_TINTS.physical;
    const tm = Math.max(...t, 1e-5);
    const tn = t.map((v) => Math.pow(Math.max(0, v / tm), 1.4));
    const x = Math.max(0, Math.min(1, (sat - 0.1) / 0.75));
    const neutral = 1 - x * x * (3 - 2 * x);
    const w = neutral * 0.85;
    h = h.map((v, i) => v + (tn[i] - v) * w);
    p.r = h[0] * mx;
    p.g = h[1] * mx;
    p.b = h[2] * mx;
  }

  // Battle Arena only: install the chroma guard on a material (see ARENA_CHROMA_GLSL).
  _installArenaChromaGuard(m, opts = {}) {
    if (!this.arenaMode || !m || m.userData.__arenaChromaGuard) return;
    m.userData.__arenaChromaGuard = true;
    const THREE = this.THREE;
    const tint = opts.tint || m.userData.arenaTint || this._inferArenaTint(m);
    const uniforms = {
      uArenaTint: { value: new THREE.Vector3(tint[0], tint[1], tint[2]) },
      uArenaTintAmt: { value: opts.tintAmt ?? 0.85 },
      uArenaCap: { value: opts.cap ?? 0.5 },
    };
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
      if (typeof prev === "function") prev.call(m, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      if (shader.fragmentShader.includes("arenaChromaGuard")) return;
      let fs = shader.fragmentShader;
      // Custom ShaderMaterials write gl_FragColor directly.
      {
        // Rewrite every gl_FragColor = vec4(rgb, alpha); so rgb passes through the
        // chroma guard. Split on the top-level comma (alpha may contain commas,
        // e.g. clamp(alpha, 0.0, 1.0)).
        const re = /gl_FragColor\s*=\s*vec4\s*\(/g;
        let out = "";
        let last = 0;
        let mm;
        while ((mm = re.exec(fs))) {
          const open = mm.index + mm[0].length;
          let depth = 0;
          let comma = -1;
          let close = -1;
          for (let i = open; i < fs.length; i++) {
            const ch = fs[i];
            if (ch === "(") depth++;
            else if (ch === ")") {
              if (depth === 0) { close = i; break; }
              depth--;
            } else if (ch === "," && depth === 0 && comma < 0) comma = i;
          }
          if (comma < 0 || close < 0) continue;
          const rgb = fs.slice(open, comma).trim();
          const alpha = fs.slice(comma + 1, close).trim();
          out += fs.slice(last, mm.index) + `gl_FragColor = vec4(arenaChromaGuard(${rgb}), ${alpha})`;
          last = close + 1;
          re.lastIndex = close + 1;
        }
        fs = out + fs.slice(last);
      }
      // Built-in materials (MeshBasic / MeshStandard) finish in dithering_fragment.
      fs = fs.replace(
        "#include <dithering_fragment>",
        "#include <dithering_fragment>\n\tgl_FragColor.rgb = arenaChromaGuard(gl_FragColor.rgb);",
      );
      shader.fragmentShader = `${ARENA_CHROMA_GLSL}
${fs}`;
    };
    const prevKey = m.customProgramCacheKey;
    m.customProgramCacheKey = function () {
      return `${prevKey ? prevKey.call(this) : ""}|arenaChromaGuard`;
    };
    m.needsUpdate = true;
  }

  _inferArenaTint(m) {
    const satOf = (c) => {
      const mx = Math.max(c.r, c.g, c.b, 1e-5);
      return (mx - Math.min(c.r, c.g, c.b)) / mx;
    };
    // Prefer the most chromatic of the material's authored colours (e.g. pale
    // mushroom stems carry their hue in the green emissive, not the cream base).
    const candidates = [m.uniforms?.uColorA?.value, m.color, m.emissive].filter(Boolean);
    if (!candidates.length) return ARENA_ELEMENT_TINTS.physical;
    const c = candidates.reduce((best, cur) => (satOf(cur) > satOf(best) + 0.05 ? cur : best));
    const r = c.r;
    const g = c.g;
    const b = c.b;
    const sat = satOf(c);
    if (sat > 0.35) return [r, g, b];
    if (b >= r && b >= g - 0.02) return ARENA_ELEMENT_TINTS.lightning;
    if (g > r && g >= b) return ARENA_ELEMENT_TINTS.mycelium;
    return ARENA_ELEMENT_TINTS.physical;
  }

  _addEffect(obj, duration, onUpdate, meta = null) {
    this._tuneArenaHdrGain(obj);
    if (this.arenaMode && obj) {
      obj.traverse((o) => {
        const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        for (const m of mats) this._installArenaChromaGuard(m);
      });
    }
    this.root.add(obj);
    const fx = { obj, age: 0, duration: Math.max(0.05, duration), onUpdate, ...(meta || {}) };
    this.effects.push(fx);
    return fx;
  }

  _getTargetPos(runtime, attackerId) {
    const attacker = runtime?.fighters?.get(attackerId);
    let best = null;
    let bestDist = Infinity;
    if (runtime?.fighters) {
      for (const f of runtime.fighters.values()) {
        if (f.id === attackerId || f.team === attacker?.team || f.hp <= 0) continue;
        const d = Math.abs(f.x - (attacker?.x ?? 0));
        if (d < bestDist) { bestDist = d; best = f; }
      }
    }
    if (best) return this.mapCoord(best.x, best.y, best.id);
    const ax = attacker?.x ?? 240;
    const ay = attacker?.y ?? 270;
    const facing = attacker?.facing ?? 1;
    return this.mapCoord(ax + facing * 130, ay);
  }

  _getAllEnemyPositions(runtime, attackerId) {
    const attacker = runtime?.fighters?.get(attackerId);
    const list = [];
    if (runtime?.fighters) {
      for (const f of runtime.fighters.values()) {
        if (f.id === attackerId || f.team === attacker?.team || f.hp <= 0) continue;
        list.push(this.mapCoord(f.x, f.y, f.id));
      }
    }
    return list;
  }

  // ============================================================================
  // BESPOKE 3D SHADER & GEOMETRY VFX FOR ALL 20 MOVES
  // ============================================================================

  // ==========================================================================
  // BATTLE ARENA CRISP REBUILD HELPERS (arenaMode only)
  // ==========================================================================
  _arenaPaletteFor(element) {
    if (element === "gravity" || element === "divine") return ARENA_SIGNATURE_PALETTES[element];
    return this._arenaCastPalette || ARENA_VFX_PALETTES[0];
  }

  _rollArenaCastPalette() {
    if (!this._arenaPalettePicker) this._arenaPalettePicker = createArenaPalettePicker();
    this._arenaCastPalette = this._arenaPalettePicker();
    return this._arenaCastPalette;
  }

  _withArenaPalette(fn) {
    if (!this.arenaMode) return fn();
    const prevP = ACTIVE_ARENA_PALETTE;
    const prevE = ACTIVE_ARENA_ELEMENT;
    if (!this._arenaCastPalette) this._rollArenaCastPalette();
    ACTIVE_ARENA_PALETTE = this._arenaCastPalette;
    try {
      return fn();
    } finally {
      ACTIVE_ARENA_PALETTE = prevP;
      ACTIVE_ARENA_ELEMENT = prevE;
    }
  }

  // ------------------------------------------------------------------------
  // Battle Arena ground anchoring. Ground effects (floor rings, runes, cracks,
  // snare lines, spikes, cyclone / pillar bases, stuck arrows) belong on the
  // platform surface under the effect, NOT at the fighter's current y (which is
  // mid-air while jumping / juggled) and NOT at body height.
  // ------------------------------------------------------------------------
  _arenaPlatformSurfaceY(p, sx) {
    if (Array.isArray(p?.segments) && p.segments.length) {
      for (const seg of p.segments) {
        if (sx >= seg.x0 && sx <= seg.x1) {
          const span = seg.x1 - seg.x0;
          if (span <= 0.001) return seg.y0;
          const t = (sx - seg.x0) / span;
          return seg.y0 + (seg.y1 - seg.y0) * t;
        }
      }
      const first = p.segments[0];
      const last = p.segments[p.segments.length - 1];
      return sx < first.x0 ? first.y0 : last.y1;
    }
    return p.y;
  }

  _arenaPlatformUnder(sx, sy) {
    const plats = this.arenaPlatforms || ARENA_PLATFORMS;
    const within = (p, pad) => sx >= p.x - pad && sx <= p.x + p.w + pad;
    // Highest platform top at or below the point (stage y grows downward).
    let best = null;
    let bestY = Infinity;
    for (const p of plats) {
      if (!within(p, 6)) continue;
      const py = this._arenaPlatformSurfaceY(p, sx);
      if (py >= sy - 4 && py < bestY) {
        best = p;
        bestY = py;
      }
    }
    if (best) return { plat: best, y: bestY };
    // Below every platform under this x (e.g. falling past the main floor):
    // use the lowest platform spanning x, else the main floor.
    let low = null;
    let lowY = -Infinity;
    for (const p of plats) {
      if (!within(p, 6)) continue;
      const py = this._arenaPlatformSurfaceY(p, sx);
      if (py > lowY) { low = p; lowY = py; }
    }
    const chosen = low || plats[0];
    return { plat: chosen, y: low ? lowY : this._arenaPlatformSurfaceY(chosen, sx) };
  }

  // Returns a copy of a local-space position dropped onto the platform surface.
  _arenaGround(pos, eps = ARENA_GROUND_EPSILON) {
    if (!this.arenaMode || !pos) return pos;
    const S = ARENA_VFX_COORD_SCALE;
    const hit = this._arenaPlatformUnder(pos.x * S, -pos.y * S);
    return new this.THREE.Vector3(pos.x, -hit.y / S + eps, pos.z);
  }

  // Stage-space platform top (stage px) under a stage point, for arrows.
  _arenaPlatformTopStage(sx, sy) {
    return this._arenaPlatformUnder(sx, sy).y;
  }

  // Crisp dual-tone expanding shockwave ring (ground plane).
  _arenaRing(pos, pal, maxRadius = 2.8, duration = 0.45, yOffset = 0.04, vertical = false) {
    const THREE = this.THREE;
    const mat = createCrispRingMaterial(THREE, pal);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(maxRadius * 2, maxRadius * 2), mat);
    if (!vertical) mesh.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
    if (!vertical && this.arenaMode) {
      const g = this._arenaGround(pos, Math.max(0.02, yOffset));
      mesh.position.set(g.x, g.y, g.z);
    } else {
      mesh.position.set(pos.x, pos.y + (vertical ? 0 : yOffset), pos.z);
    }
    this._addEffect(mesh, duration, (age, dur) => {
      const p = age / dur;
      mat.uniforms.uProgress.value = p;
      mat.uniforms.uOpacity.value = Math.pow(1 - p, 1.1);
    });
    return mesh;
  }

  _arenaRune(pos, pal, size = 3.2, duration = 1.2) {
    const THREE = this.THREE;
    const mat = createCrispRuneMaterial(THREE, pal);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    mesh.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
    const gp = this._arenaGround(pos, 0.035);
    mesh.position.set(gp.x, gp.y, gp.z);
    this._addEffect(mesh, duration, (age, dur) => {
      const p = age / dur;
      mat.uniforms.uTime.value = this.time;
      const grow = Math.min(1, p / 0.15);
      mesh.scale.setScalar(0.4 + 0.6 * grow);
      mesh.rotation.z = age * 0.8;
      mat.uniforms.uOpacity.value = p < 0.12 ? p / 0.12 : Math.pow(1 - (p - 0.12) / 0.88, 1.3);
    });
    return mesh;
  }

  // Sharp 4/8-point impact star-flash that pops and snaps out quickly.
  _arenaStar(pos, pal, size = 1.8, duration = 0.22, points = 4, spin = 0) {
    const THREE = this.THREE;
    const mat = createCrispStarMaterial(THREE, pal, points);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    mesh.position.copy(pos);
    mesh.rotation.z = spin;
    this._addEffect(mesh, duration, (age, dur) => {
      const p = age / dur;
      mesh.rotation.z = spin;
      const s = p < 0.3 ? 0.35 + (p / 0.3) * 0.85 : 1.2 - (p - 0.3) * 0.45;
      mesh.scale.setScalar(s);
      mat.uniforms.uOpacity.value = p < 0.3 ? 1 : Math.pow(1 - (p - 0.3) / 0.7, 1.2);
    });
    return mesh;
  }

  // Directional needle shards bursting radially outward (stretched diamonds).
  _arenaNeedles(pos, pal, count = 12, opts = {}) {
    const speed = opts.speed ?? 7;
    this.emitParticles("spark", pos, count, {
      element: opts.element || "arcane",
      color: pal.primary,
      colorB: pal.core,
      boost: 1.25,
      spread: 0.15,
      speedMin: speed * 0.6,
      speedMax: speed,
      gravity: opts.gravity ?? 3.0,
      drag: 0.93,
      lifeMin: 0.18,
      lifeMax: 0.38,
      scaleMin: 0.9,
      scaleMax: 1.7,
      dirX: opts.dirX,
      dirY: opts.dirY,
      dirZ: opts.dirZ,
      jitter: opts.jitter,
      upBias: opts.upBias,
    });
    this.emitParticles("shard", pos, Math.round(count * 0.6), {
      element: opts.element || "arcane",
      color: pal.secondary,
      colorB: pal.primary,
      boost: 1.0,
      spread: 0.2,
      speedMin: speed * 0.4,
      speedMax: speed * 0.75,
      gravity: 8,
      lifeMin: 0.3,
      lifeMax: 0.55,
      scaleMin: 0.6,
      scaleMax: 1.1,
    });
  }

  // Standard crisp impact: star flash + 8-point accent + dual ring + needles.
  _arenaImpact(pos, pal, scale = 1.0) {
    this._arenaStar(pos, pal, 2.2 * scale, 0.22, 4, Math.random() * 0.6);
    this._arenaStar(pos, pal, 1.5 * scale, 0.18, 8, 0.39);
    this._arenaRing(pos, pal, 2.4 * scale, 0.4, 0.05);
    this._arenaNeedles(pos, pal, Math.round(16 * scale));
  }

  _spawnShockwave(pos, element, maxRadius = 2.8, duration = 0.55, yOffset = 0.04) {
    if (this.arenaMode) {
      this._arenaRing(pos, this._arenaPaletteFor(element), maxRadius, Math.min(duration, 0.5), yOffset);
      return;
    }
    const THREE = this.THREE;
    const pal = getPalette(element);
    const mat = createShockwaveRingMaterial(THREE, pal, pal.boost * 1.1);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(maxRadius * 2, maxRadius * 2), mat);
    mesh.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
    mesh.position.set(pos.x, pos.y + yOffset, pos.z);
    this._addEffect(mesh, duration, (age, dur) => {
      const p = age / dur;
      mat.uniforms.uTime.value = this.time;
      mat.uniforms.uProgress.value = p;
      mat.uniforms.uOpacity.value = Math.pow(1 - p, 1.3);
    });
  }

  _spawnGroundCrack(pos, element, radius = 2.2, duration = 1.6) {
    const THREE = this.THREE;
    const pal = getPalette(element);
    const mat = createGroundCrackMaterial(THREE, pal, pal.boost);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
    mesh.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
    const gc = this._arenaGround(pos, 0.025);
    mesh.position.set(gc.x, gc.y, gc.z);
    this._addEffect(mesh, duration, (age, dur) => {
      const p = age / dur;
      mat.uniforms.uTime.value = this.time;
      mat.uniforms.uOpacity.value = p < 0.15 ? p / 0.15 : Math.pow(1 - (p - 0.15) / 0.85, 1.4);
    });
  }

  _spawnStarFlare(pos, element, size = 1.5, duration = 0.36) {
    if (this.arenaMode) {
      const pal = this._arenaPaletteFor(element);
      this._arenaStar(pos, pal, size * 1.25, Math.min(0.26, duration), 4, Math.random() * Math.PI);
      this._arenaStar(pos, pal, size * 0.85, Math.min(0.2, duration), 8, 0.39);
      return;
    }
    const THREE = this.THREE;
    const pal = getPalette(element);
    const mat = createStarFlareMaterial(THREE, pal, pal.boost * 1.35);
    const group = new THREE.Group();
    group.position.copy(pos);
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    const p2 = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    p2.rotation.y = Math.PI / 2;
    group.add(p1, p2);
    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const s = p < 0.25 ? 0.4 + (p / 0.25) * 0.95 : 1.35 * (1 - (p - 0.25) * 0.5);
      group.scale.setScalar(s);
      group.rotation.z = p * 1.4;
      mat.uniforms.uOpacity.value = Math.pow(1 - p, 1.5);
    });
  }

  // 4. DIVINE SMITE (Paladin Ultimate)
  _fxDivineSmite(casterPos, targetPos, duration = 1.45) {
    if (this.arenaMode) this._enforceLightColumnCap();
    const THREE = this.THREE;
    const pal = getPalette("divine");
    const arenaScale = this.arenaMode ? 0.68 : 1.0;
    const group = new THREE.Group();
    group.position.set(targetPos.x, targetPos.y, targetPos.z);

    // Towering nested volumetric gold light column (arenaMode keeps rich gold contrast without whiteout)
    const outerMat = createVolumetricBeamMaterial(THREE, { primary: [1.0, 0.65, 0.10], secondary: [1.0, 0.86, 0.34] }, 1.25 * arenaScale);
    const innerMat = createVolumetricBeamMaterial(THREE, { primary: [1.0, 0.74, 0.18], secondary: [1.0, 0.92, 0.56] }, 1.45 * arenaScale);
    const outerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 9.5, 32, 1, true), outerMat);
    outerCol.position.y = 4.75;
    const innerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 9.5, 24, 1, true), innerMat);
    innerCol.position.y = 4.75;
    group.add(outerCol, innerCol);

    // Twin helical glowing gold ribbons spiraling around the column
    const helixMats = [];
    for (let h = 0; h < 2; h++) {
      const pts = [];
      for (let i = 0; i <= 36; i++) {
        const t = i / 36;
        const a = t * Math.PI * 5.0 + h * Math.PI;
        const rad = 0.65 + (1 - t) * 0.45;
        pts.push(new THREE.Vector3(Math.cos(a) * rad, t * 5.2, Math.sin(a) * rad));
      }
      const hMat = createRibbonMaterial(THREE, pal, { boost: 2.4 });
      helixMats.push(hMat);
      const hMesh = new THREE.Mesh(buildRibbonGeometry(THREE, pts, 0.22), hMat);
      group.add(hMesh);
    }

    // Ring of 6 erupting light pillars
    const pillarMats = [];
    const pillars = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pMat = createVolumetricBeamMaterial(THREE, pal, 1.65 * arenaScale);
      pillarMats.push(pMat);
      const pMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 4.6, 16, 1, true), pMat);
      pMesh.position.set(Math.cos(a) * 1.95, 2.3, Math.sin(a) * 1.95);
      pMesh.scale.set(0.01, 0.01, 0.01);
      group.add(pMesh);
      pillars.push(pMesh);
    }

    // Ground divine rune circle + cracks
    const circleMat = createMagicCircleMaterial(THREE, pal, 2.05 * (this.arenaMode ? 0.74 : 1.0));
    const circle = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), circleMat);
    circle.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
    circle.position.y = 0.03;
    group.add(circle);

    this._spawnShockwave(targetPos, "divine", 4.2, 0.85, 0.05);
    this._spawnGroundCrack(targetPos, "divine", 2.8, 1.8);
    this._spawnStarFlare(new THREE.Vector3(targetPos.x, targetPos.y + 1.0, targetPos.z), "divine", 2.1, 0.48);
    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 2.4, targetPos.z), 0xffcc33, 12.0, duration, 0.15);
    this.emitParticles("orb", new THREE.Vector3(targetPos.x, targetPos.y + 0.5, targetPos.z), 85, {
      element: "divine", spread: 2.2, spreadY: 2.5, speedMin: 0.6, speedMax: 2.4, gravity: -1.8, lifeMin: 0.7, lifeMax: 1.5, scaleMin: 0.7, scaleMax: 1.8,
    });
    this.emitParticles("spark", new THREE.Vector3(targetPos.x, targetPos.y + 0.8, targetPos.z), 65, {
      element: "divine", spread: 0.5, speedMin: 3.5, speedMax: 8.5, gravity: 5.5, lifeMin: 0.35, lifeMax: 0.75,
    });

    this.mood.skyDarkenTarget = 0.82;
    this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.42);
    this.mood.cameraZoomBias = 0.35;
    this.mood.activeElement = "divine";
    this.mood.runePulse = 1.0;

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const env = p < 0.15 ? p / 0.15 : Math.pow(1 - (p - 0.15) / 0.85, 1.25);
      outerMat.uniforms.uTime.value = this.time;
      outerMat.uniforms.uOpacity.value = env * (this.arenaMode ? 0.44 : 0.58);
      innerMat.uniforms.uTime.value = this.time;
      innerMat.uniforms.uOpacity.value = env * (this.arenaMode ? 0.48 : 0.62);
      circleMat.uniforms.uTime.value = this.time;
      circleMat.uniforms.uOpacity.value = env;
      for (const hm of helixMats) {
        hm.uniforms.uTime.value = this.time;
        hm.uniforms.uOpacity.value = env;
      }
      group.rotation.y = age * 1.1;
      const pGrow = Math.min(1, Math.max(0, (p - 0.12) / 0.22));
      for (let i = 0; i < pillars.length; i++) {
        pillars[i].scale.set(pGrow, pGrow * (0.85 + 0.2 * Math.sin(age * 10 + i)), pGrow);
        pillarMats[i].uniforms.uTime.value = this.time;
        pillarMats[i].uniforms.uOpacity.value = env * 0.9;
      }
      if (p > 0.7) this.mood.skyDarkenTarget = 0;
    }, { isLightColumn: true });
  }

  // 7. GRAVITY WELL (Black Hole Singularity + Accretion Disk + Orbiting Debris + Implosion)
  _fxGravityWell(targetPos, duration = 1.75) {
    const THREE = this.THREE;
    const pal = getPalette("gravity");
    const group = new THREE.Group();
    const center = new THREE.Vector3(targetPos.x, targetPos.y + 1.15, targetPos.z);
    group.position.copy(center);

    const bhMat = createBlackHoleMaterial(THREE);
    bhMat.userData.arenaTint = ARENA_ELEMENT_TINTS.gravity;
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.48, 32, 32), bhMat);
    group.add(core);

    // Swirling accretion disk + vertical lensing halo
    const diskMat = createMagicCircleMaterial(THREE, pal, 3.6);
    const disk = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), diskMat);
    disk.rotation.x = -Math.PI / 2 + 0.28 + this.groundPlaneTilt * 0.65;
    group.add(disk);

    const haloMat = createShockwaveRingMaterial(THREE, pal, 3.4);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), haloMat);
    group.add(halo);

    // Orbiting 3D stone debris chunks spiraling inward
    const debris = [];
    const rockGeo = new THREE.DodecahedronGeometry(0.09, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x3b2a5a,
      emissive: 0x9333ea,
      emissiveIntensity: 1.6,
      roughness: 0.4,
    });
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(rockGeo, rockMat);
      m.userData = {
        angle: (i / 18) * Math.PI * 2,
        rad: 1.1 + (i % 4) * 0.42,
        yOff: (Math.random() - 0.5) * 1.1,
        spd: 3.2 + (i % 3) * 1.3,
      };
      group.add(m);
      debris.push(m);
    }

    this.spawnLight(center, 0x8b5cf6, 14.0, duration, 0.2);
    this.emitParticles("orb", center, 90, {
      element: "gravity", spread: 2.6, spreadY: 1.6, speedMin: 0.5, speedMax: 1.8,
      gravity: 0, orbitCenter: center, orbitSwirl: 6.5, lifeMin: 0.8, lifeMax: 1.6,
    });

    this.mood.skyDarkenTarget = 0.72;
    this.mood.activeElement = "gravity";
    this.mood.runePulse = 0.9;

    let collapsed = false;
    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      bhMat.uniforms.uTime.value = this.time;
      diskMat.uniforms.uTime.value = this.time * 2.2;
      haloMat.uniforms.uTime.value = this.time;
      haloMat.uniforms.uProgress.value = (p * 1.8) % 1.0;

      const scale = p < 0.18 ? p / 0.18 : p < 0.82 ? 1.0 + Math.sin(age * 12) * 0.06 : Math.max(0.01, (1 - p) / 0.18);
      core.scale.setScalar(scale);
      disk.rotation.z = age * 3.8;
      halo.rotation.y = age * 1.2;

      for (const m of debris) {
        const d = m.userData;
        const pull = Math.max(0.15, 1 - p * 0.92);
        const a = d.angle + age * d.spd;
        m.position.set(Math.cos(a) * d.rad * pull, d.yOff * pull, Math.sin(a) * d.rad * pull);
        m.rotation.x += 0.08;
        m.rotation.y += 0.11;
      }

      if (!collapsed && p >= 0.8) {
        collapsed = true;
        this._spawnShockwave(new THREE.Vector3(targetPos.x, targetPos.y, targetPos.z), "gravity", 3.6, 0.55, 0.08);
        this._spawnStarFlare(center, "gravity", 2.6, 0.4);
        this.emitParticles("spark", center, 60, { element: "gravity", speedMin: 3.5, speedMax: 8.5, gravity: 2.5 });
        this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.35);
        this.mood.skyDarkenTarget = 0;
      }
    });
  }

  // 5. ARCANE BOLT BARRAGE (3 Floating 3D Rune Sigils + Curved Homing Bolts w/ Ribbons)
  _fxArcaneBoltBarrage(casterPos, targetPos, duration = 1.1) {
    const THREE = this.THREE;
    const pal = getPalette("arcane");
    const group = new THREE.Group();

    const sigilMats = [];
    for (let i = 0; i < 3; i++) {
      const sMat = createMagicCircleMaterial(THREE, pal, 3.6);
      sigilMats.push(sMat);
      const sigil = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), sMat);
      const yOff = 0.85 + i * 0.48;
      const zOff = (i - 1) * 0.62;
      sigil.position.set(casterPos.x - 0.15, casterPos.y + yOff, casterPos.z + zOff);
      sigil.rotation.y = Math.PI / 2;
      group.add(sigil);

      // Curved Bezier ribbon trail from sigil to target
      const start = sigil.position.clone();
      const ctrl = new THREE.Vector3(
        (start.x + targetPos.x) * 0.5,
        (casterPos.y + targetPos.y) * 0.5 + yOff + 0.9 + (i === 1 ? 0.5 : -0.2),
        casterPos.z + (i - 1) * 1.15
      );
      const end = new THREE.Vector3(targetPos.x, targetPos.y + 0.85, targetPos.z);
      const curve = new THREE.QuadraticBezierCurve3(start, ctrl, end);
      const pts = curve.getPoints(28);
      const rMat = createRibbonMaterial(THREE, pal, { boost: 3.8, style: 2.0 });
      sigilMats.push(rMat);
      const rMesh = new THREE.Mesh(buildRibbonGeometry(THREE, pts, 0.16), rMat);
      group.add(rMesh);

      // Glowing bolt head
      const bolt = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 1),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(...pal.secondary).multiplyScalar(3.5) })
      );
      bolt.userData = { curve, delay: i * 0.12 };
      group.add(bolt);
    }

    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 1.0, targetPos.z), 0xc084fc, 11.0, duration);
    this.emitParticles("orb", new THREE.Vector3(targetPos.x, targetPos.y + 0.9, targetPos.z), 45, {
      element: "arcane", spread: 0.7, speedMin: 1.0, speedMax: 3.4, gravity: -0.6,
    });
    this.mood.activeElement = "arcane";

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const env = p < 0.15 ? p / 0.15 : Math.pow(1 - (p - 0.15) / 0.85, 1.3);
      for (const m of sigilMats) {
        if (m.uniforms.uTime) m.uniforms.uTime.value = this.time;
        if (m.uniforms.uOpacity) m.uniforms.uOpacity.value = env;
      }
      group.children.forEach((ch) => {
        if (ch.userData?.curve) {
          const bt = Math.min(1, Math.max(0, (age - ch.userData.delay) / (dur * 0.52)));
          ch.position.copy(ch.userData.curve.getPoint(bt));
          ch.rotation.y += 0.25;
          ch.visible = bt > 0 && bt < 0.98;
        }
      });
    });
  }

  // 6. RUNE CIRCLE SUMMON (Self-Drawing Floor Circle + 3 Floating Rotating Glyph Rings)
  _fxRuneCircleSummon(targetPos, duration = 2.2) {
    targetPos = this._arenaGround(targetPos, 0);
    const THREE = this.THREE;
    const pal = getPalette("arcane");
    const group = new THREE.Group();
    group.position.set(targetPos.x, targetPos.y, targetPos.z);

    const floorMat = createMagicCircleMaterial(THREE, pal, 3.3);
    const floorCircle = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8), floorMat);
    floorCircle.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
    floorCircle.position.y = 0.035;
    group.add(floorCircle);

    const rings = [];
    for (let i = 0; i < 3; i++) {
      const rMat = createMagicCircleMaterial(THREE, pal, 2.8);
      const rMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.5 - i * 0.45, 2.5 - i * 0.45), rMat);
      rMesh.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
      rMesh.position.y = 0.05;
      rMesh.userData = { targetY: 0.45 + i * 0.55, dir: i % 2 === 0 ? 1 : -1, mat: rMat };
      group.add(rMesh);
      rings.push(rMesh);
    }

    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 1.1, targetPos.z), 0xa855f7, 10.0, duration);
    this.emitParticles("orb", new THREE.Vector3(targetPos.x, targetPos.y + 0.3, targetPos.z), 45, {
      element: "arcane", spread: 1.8, speedMin: 0.4, speedMax: 1.5, gravity: -1.4,
    });
    this.mood.activeElement = "arcane";
    this.mood.runePulse = 1.0;

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const drawP = Math.min(1, p / 0.25);
      const fade = p > 0.8 ? (1 - p) / 0.2 : 1.0;
      floorMat.uniforms.uTime.value = this.time;
      floorMat.uniforms.uDrawProgress.value = drawP;
      floorMat.uniforms.uOpacity.value = fade;
      for (const r of rings) {
        const lift = Math.min(1, Math.max(0, (p - 0.12) / 0.28));
        r.position.y = 0.05 + r.userData.targetY * (1 - Math.pow(1 - lift, 3));
        r.rotation.z = age * 1.4 * r.userData.dir;
        r.userData.mat.uniforms.uTime.value = this.time;
        r.userData.mat.uniforms.uDrawProgress.value = drawP;
        r.userData.mat.uniforms.uOpacity.value = fade * 0.85;
      }
    });
  }

  // 8. BLINK STEP (Swirling Arcane Ribbons Vanish + Re-form + Sparkle Fall)
  _fxBlinkStep(fromPos, toPos, duration = 0.7) {
    const THREE = this.THREE;
    const pal = getPalette("arcane");
    const group = new THREE.Group();
    const mats = [];
    for (let i = 0; i < 4; i++) {
      const pts = [];
      for (let k = 0; k <= 20; k++) {
        const t = k / 20;
        const x = fromPos.x + (toPos.x - fromPos.x) * t;
        const a = t * Math.PI * 3.5 + i * 1.57;
        const rad = Math.sin(t * Math.PI) * 0.45 + 0.12;
        pts.push(new THREE.Vector3(x, fromPos.y + (toPos.y - fromPos.y) * t + 0.75 + Math.sin(a) * rad, fromPos.z + Math.cos(a) * rad));
      }
      const m = createRibbonMaterial(THREE, pal, { boost: 3.6, style: 2.0 });
      mats.push(m);
      group.add(new THREE.Mesh(buildRibbonGeometry(THREE, pts, 0.16), m));
    }
    this._spawnStarFlare(new THREE.Vector3(fromPos.x, fromPos.y + 0.85, fromPos.z), "arcane", 1.5, 0.35);
    this._spawnStarFlare(new THREE.Vector3(toPos.x, toPos.y + 0.85, toPos.z), "arcane", 2.0, 0.42);
    this.spawnLight(new THREE.Vector3(toPos.x, toPos.y + 1.0, toPos.z), 0xc084fc, 11.0, 0.45);
    this.emitParticles("orb", new THREE.Vector3(toPos.x, toPos.y + 1.1, toPos.z), 45, {
      element: "arcane", spread: 0.6, speedMin: 0.6, speedMax: 2.2, gravity: 2.2,
    });
    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      for (const m of mats) {
        m.uniforms.uTime.value = this.time;
        m.uniforms.uOpacity.value = Math.pow(1 - p, 1.4);
      }
    });
  }

  // 9. METEOR CALL (Sky Rifts + Burning Molten Meteor + Crater + Debris)
  _fxMeteorCall(targetPos, duration = 1.65) {
    const THREE = this.THREE;
    const pal = getPalette("fire");
    const group = new THREE.Group();

    const startPos = new THREE.Vector3(targetPos.x - 3.2, targetPos.y + 6.2, targetPos.z - 1.4);
    const endPos = new THREE.Vector3(targetPos.x, targetPos.y + 0.25, targetPos.z);

    // Molten meteor sphere
    const meteorMat = createMoltenFireballMaterial(THREE, 4.0);
    meteorMat.userData.arenaTint = ARENA_ELEMENT_TINTS.fire;
    const meteor = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 3), meteorMat);
    meteor.position.copy(startPos);
    group.add(meteor);

    // Volumetric fiery tail cone attached to meteor
    const tailMat = createVortexTornadoMaterial(THREE, pal, 3.8);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.72, 3.4, 24, 8, true), tailMat);
    tail.position.set(0, 1.65, 0);
    meteor.add(tail);
    const dir = new THREE.Vector3().subVectors(startPos, endPos).normalize();
    meteor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);

    // Sky rift crack overhead
    const riftMat = createStarFlareMaterial(THREE, pal, 4.2);
    const rift = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 1.2), riftMat);
    rift.position.copy(startPos);
    group.add(rift);

    this.mood.skyDarkenTarget = 0.78;
    this.mood.activeElement = "fire";
    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 3.0, targetPos.z), 0xff5500, 15.0, duration, 0.25);

    let impacted = false;
    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      meteorMat.uniforms.uTime.value = this.time;
      tailMat.uniforms.uTime.value = this.time;
      const fallT = Math.min(1, p / 0.36);
      const ease = fallT * fallT;
      meteor.position.lerpVectors(startPos, endPos, ease);
      meteor.visible = p < 0.42;
      riftMat.uniforms.uOpacity.value = Math.max(0, 1 - p * 2.2);

      if (!impacted && p >= 0.36) {
        impacted = true;
        this._spawnGroundCrack(targetPos, "fire", 3.4, 2.2);
        this._spawnShockwave(targetPos, "fire", 4.6, 0.75, 0.06);
        this._spawnStarFlare(new THREE.Vector3(targetPos.x, targetPos.y + 0.85, targetPos.z), "fire", 3.2, 0.5);
        this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 1.4, targetPos.z), 0xff7b00, 22.0, 0.9, 0.3);
        this.emitParticles("shard", new THREE.Vector3(targetPos.x, targetPos.y + 0.3, targetPos.z), 48, {
          element: "fire", spread: 0.6, speedMin: 3.0, speedMax: 8.5, upBias: 3.2, gravity: 11.0, scaleMin: 0.9, scaleMax: 2.2,
        });
        this.emitParticles("spark", new THREE.Vector3(targetPos.x, targetPos.y + 0.5, targetPos.z), 90, {
          element: "fire", spread: 0.8, speedMin: 3.0, speedMax: 10.0, upBias: 2.5, gravity: 4.5,
        });
        this.emitParticles("orb", new THREE.Vector3(targetPos.x, targetPos.y + 0.3, targetPos.z), 70, {
          element: "fire", spread: 2.2, speedMin: 0.6, speedMax: 2.5, gravity: -1.6, lifeMin: 0.8, lifeMax: 1.6,
        });
        this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.55);
      }
      if (p > 0.72) this.mood.skyDarkenTarget = 0;
    });
  }

  // 10. MYCELIUM ROOT SNARE (Branching 3D Bioluminescent Roots Race & Coil Around Target)
  _fxMyceliumRootSnare(casterPos, targetPos, duration = 1.85) {
    const THREE = this.THREE;
    const pal = getPalette("mycelium");
    const group = new THREE.Group();

    const rootMat = new THREE.MeshStandardMaterial({
      color: 0xe6fff5,
      emissive: 0x34d399,
      emissiveIntensity: 2.6,
      roughness: 0.3,
    });

    const tubes = [];
    // 6 racing ground root tendrils that curve from caster to target and coil upward
    for (let i = 0; i < 6; i++) {
      const zSpread = (i - 2.5) * 0.28;
      const pts = [];
      for (let k = 0; k <= 14; k++) {
        const t = k / 14;
        const x = casterPos.x + (targetPos.x - casterPos.x) * t;
        const z = casterPos.z + (targetPos.z - casterPos.z) * t + Math.sin(t * Math.PI * 2 + i) * 0.35 + zSpread * (1 - t);
        const y = casterPos.y + (targetPos.y - casterPos.y) * t + 0.04 + Math.abs(Math.sin(t * Math.PI * 3 + i)) * 0.09;
        pts.push(new THREE.Vector3(x, y, z));
      }
      // Coil helically around target
      for (let c = 1; c <= 14; c++) {
        const ct = c / 14;
        const a = ct * Math.PI * 3.2 + (i / 6) * Math.PI * 2;
        const rad = 0.48 - ct * 0.12;
        pts.push(new THREE.Vector3(targetPos.x + Math.cos(a) * rad, targetPos.y + 0.06 + ct * 1.18, targetPos.z + Math.sin(a) * rad));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const geo = new THREE.TubeGeometry(curve, 52, 0.036 + (i % 2) * 0.014, 7, false);
      const totalIdx = geo.index ? geo.index.count : 0;
      geo.setDrawRange(0, 0);
      const mesh = new THREE.Mesh(geo, rootMat);
      mesh.userData = { totalIdx, delay: i * 0.03 };
      group.add(mesh);
      tubes.push(mesh);
    }

    // Pulsing spore ring around target
    const ringMat = createShockwaveRingMaterial(THREE, pal, 3.0);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), ringMat);
    ring.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
    ring.position.set(targetPos.x, targetPos.y + 0.05, targetPos.z);
    group.add(ring);

    this._spawnGroundCrack(targetPos, "mycelium", 2.0, duration);
    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 0.9, targetPos.z), 0x34d399, 12.0, duration);
    this.emitParticles("orb", new THREE.Vector3(targetPos.x, targetPos.y + 0.6, targetPos.z), 75, {
      element: "mycelium", spread: 1.4, spreadY: 1.2, speedMin: 0.4, speedMax: 1.8, gravity: -1.1, lifeMin: 0.8, lifeMax: 1.6,
    });
    this.mood.activeElement = "mycelium";
    this.mood.runePulse = 0.85;

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const fade = p > 0.78 ? (1 - p) / 0.22 : 1.0;
      rootMat.emissiveIntensity = (2.2 + Math.sin(age * 10) * 0.6) * fade;
      for (const m of tubes) {
        const gT = Math.min(1, Math.max(0, (p - m.userData.delay) / 0.35));
        m.geometry.setDrawRange(0, Math.floor(m.userData.totalIdx * gT));
      }
      ringMat.uniforms.uTime.value = this.time;
      ringMat.uniforms.uProgress.value = (p * 1.5) % 1.0;
      ringMat.uniforms.uOpacity.value = fade;
    });
  }

  // 11. SPORE CLOUD BURST (Layered Volumetric Glowing Spore Cloud)
  _fxSporeCloudBurst(casterPos, targetPos, duration = 1.8) {
    const THREE = this.THREE;
    const pal = getPalette("mycelium");
    const group = new THREE.Group();
    const mid = new THREE.Vector3().lerpVectors(casterPos, targetPos, 0.55);
    group.position.set(mid.x, mid.y + 0.85, mid.z);

    const puffs = [];
    for (let i = 0; i < 12; i++) {
      const mat = createVolumetricBeamMaterial(THREE, pal, 2.2);
      if (this.arenaMode) mat.blending = THREE.NormalBlending;
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45 + (i % 3) * 0.18, 2), mat);
      const a = (i / 12) * Math.PI * 2;
      const r = 0.35 + (i % 3) * 0.45;
      puff.userData = { targetPos: new THREE.Vector3(Math.cos(a) * r, (Math.random() - 0.3) * 0.8, Math.sin(a) * r), mat };
      group.add(puff);
      puffs.push(puff);
    }

    this.spawnLight(group.position, 0x4ade80, 10.0, duration);
    this.emitParticles("orb", group.position, 110, {
      element: "mycelium", spread: 2.2, spreadY: 1.3, speedMin: 0.3, speedMax: 1.6, gravity: -0.5, lifeMin: 0.9, lifeMax: 1.8, scaleMin: 0.8, scaleMax: 2.0,
    });
    this.mood.activeElement = "mycelium";

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const swell = Math.min(1, p / 0.25);
      const fade = p > 0.65 ? (1 - p) / 0.35 : 1.0;
      for (const pf of puffs) {
        pf.position.copy(pf.userData.targetPos).multiplyScalar(0.3 + swell * 0.95);
        pf.scale.setScalar(0.5 + swell * 0.85);
        pf.rotation.y += 0.015;
        pf.userData.mat.uniforms.uTime.value = this.time;
        pf.userData.mat.uniforms.uOpacity.value = fade * 0.55;
      }
    });
  }

  // 12. PIERCING ARROW VOLLEY (5 3D Glowing Arrows w/ Wind Ribbon Trails + Emerald Leaf Burst)
  _fxPiercingArrowVolley(casterPos, targetPos, duration = 0.95) {
    const THREE = this.THREE;
    const pal = { primary: [0.45, 1.0, 0.72], secondary: [0.95, 1.0, 0.85], boost: 3.0 };
    const group = new THREE.Group();
    const arrows = [];
    const mats = [];

    for (let i = 0; i < 5; i++) {
      const spreadY = (i - 2) * 0.16;
      const spreadZ = (i - 2) * 0.22;
      const start = new THREE.Vector3(casterPos.x + 0.3, casterPos.y + 0.95 + spreadY, casterPos.z + spreadZ);
      const end = new THREE.Vector3(targetPos.x + 0.2, targetPos.y + 0.8 + spreadY * 0.6, targetPos.z + spreadZ * 0.45);
      const dir = new THREE.Vector3().subVectors(end, start).normalize();

      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.75, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 1.0, 0.75).multiplyScalar(3.2) })
      );
      shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      shaft.position.copy(start);
      shaft.userData = { start, end, delay: i * 0.04 };
      group.add(shaft);
      arrows.push(shaft);

      // Wind ribbon trail
      const pts = [];
      for (let k = 0; k <= 12; k++) pts.push(new THREE.Vector3().lerpVectors(start, end, k / 12));
      const rMat = createRibbonMaterial(THREE, pal, { boost: 3.0, style: 1.0 });
      mats.push(rMat);
      group.add(new THREE.Mesh(buildRibbonGeometry(THREE, pts, 0.11), rMat));
    }

    this.spawnLight(new THREE.Vector3(targetPos.x, 0.9, targetPos.z), 0x86efac, 9.0, 0.5);
    this.emitParticles("shard", new THREE.Vector3(targetPos.x, 0.9, targetPos.z), 40, {
      element: "mycelium", spread: 0.4, speedMin: 2.0, speedMax: 5.5, gravity: 3.2, scaleMin: 0.8, scaleMax: 1.6,
    });

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      for (const a of arrows) {
        const t = Math.min(1, Math.max(0, (age - a.userData.delay) / (dur * 0.45)));
        a.position.lerpVectors(a.userData.start, a.userData.end, t);
        a.visible = t > 0 && t < 0.98;
      }
      for (const m of mats) {
        m.uniforms.uTime.value = this.time;
        m.uniforms.uOpacity.value = Math.pow(1 - p, 1.3);
      }
    });
  }

  // 13. OVERGROWTH (Ranger Ultimate: Surging 3D Giant Glowing Mushrooms + Erupting Roots + Pollen)
  _fxOvergrowth(targetPos, duration = 2.1) {
    targetPos = this._arenaGround(targetPos, 0);
    const THREE = this.THREE;
    const pal = getPalette("mycelium");
    const group = new THREE.Group();
    group.position.set(targetPos.x, targetPos.y, targetPos.z);

    const stemMat = new THREE.MeshStandardMaterial({ color: 0xf4ecd8, emissive: 0x34d399, emissiveIntensity: 0.85, roughness: 0.45 });
    const capColors = [0x10b981, 0x34d399, 0x22d3ee, 0xa3e635];
    const mushrooms = [];

    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + (i % 2) * 0.25;
      const rad = i < 4 ? 0.95 : 1.75 + (i % 3) * 0.35;
      const h = 0.85 + (i % 4) * 0.42;
      const capR = 0.32 + (i % 3) * 0.16;

      const mush = new THREE.Group();
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(capR * 0.26, capR * 0.38, h, 10), stemMat);
      stem.position.y = h * 0.5;
      const capMat = new THREE.MeshStandardMaterial({
        color: capColors[i % capColors.length],
        emissive: capColors[i % capColors.length],
        emissiveIntensity: 2.3,
        roughness: 0.3,
      });
      const cap = new THREE.Mesh(new THREE.SphereGeometry(capR, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), capMat);
      cap.position.y = h * 0.92;
      cap.scale.set(1.15, 0.72, 1.15);
      mush.add(stem, cap);
      mush.position.set(Math.cos(a) * rad, 0, Math.sin(a) * rad);
      mush.rotation.z = (Math.random() - 0.5) * 0.22;
      mush.scale.set(0.01, 0.01, 0.01);
      mush.userData = { delay: (i % 5) * 0.04 };
      group.add(mush);
      mushrooms.push(mush);
    }

    this._spawnGroundCrack(targetPos, "mycelium", 3.0, duration);
    this._spawnShockwave(targetPos, "mycelium", 3.8, 0.75, 0.05);
    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 1.8, targetPos.z), 0x34d399, 16.0, duration);
    this.emitParticles("orb", new THREE.Vector3(targetPos.x, targetPos.y + 0.8, targetPos.z), 120, {
      element: "mycelium", spread: 2.6, spreadY: 1.8, speedMin: 0.5, speedMax: 2.4, gravity: -1.4, lifeMin: 1.0, lifeMax: 2.0, scaleMin: 0.8, scaleMax: 2.0,
    });
    this.mood.activeElement = "mycelium";
    this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.32);
    this.mood.runePulse = 1.0;

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      for (const m of mushrooms) {
        const g = Math.min(1, Math.max(0, (p - m.userData.delay) / 0.22));
        // Spring overshoot on surge up, then dissolve shrink at end
        const surge = g < 1 ? Math.sin(g * Math.PI * 0.65) * 1.18 : 1.0;
        const shrink = p > 0.78 ? Math.max(0.01, (1 - p) / 0.22) : 1.0;
        m.scale.set(surge * shrink, surge * shrink, surge * shrink);
      }
    });
  }

  // 14. FLAME WHIRL (Towering Swirling 3D GLSL Flame Tornado + Burning Ground Patch)
  _fxFlameWhirl(pos, duration = 1.55) {
    const THREE = this.THREE;
    const pal = getPalette("fire");
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);

    const outerMat = createVortexTornadoMaterial(THREE, pal, 3.6);
    const innerMat = createVortexTornadoMaterial(THREE, { primary: [1, 0.78, 0.2], secondary: [1, 0.98, 0.8] }, 4.2);
    const outerCone = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 0.32, 3.2, 28, 16, true), outerMat);
    outerCone.position.y = 1.6;
    const innerCone = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.16, 2.9, 20, 12, true), innerMat);
    innerCone.position.y = 1.45;
    group.add(outerCone, innerCone);

    this._spawnGroundCrack(pos, "fire", 2.4, duration + 0.8);
    this._spawnShockwave(pos, "fire", 3.0, 0.6, 0.05);
    this.spawnLight(new THREE.Vector3(pos.x, pos.y + 1.5, pos.z), 0xff5a00, 16.0, duration, 0.35);
    this.emitParticles("orb", new THREE.Vector3(pos.x, pos.y + 0.6, pos.z), 85, {
      element: "fire", spread: 1.5, spreadY: 1.6, speedMin: 1.0, speedMax: 3.5,
      gravity: -2.0, orbitCenter: new THREE.Vector3(pos.x, pos.y + 1.5, pos.z), orbitSwirl: 8.0, lifeMin: 0.6, lifeMax: 1.4,
    });
    this.mood.activeElement = "fire";

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const env = p < 0.15 ? p / 0.15 : Math.pow(1 - (p - 0.15) / 0.85, 1.2);
      outerMat.uniforms.uTime.value = this.time;
      outerMat.uniforms.uOpacity.value = env;
      innerMat.uniforms.uTime.value = this.time * 1.4;
      innerMat.uniforms.uOpacity.value = env * 0.9;
      group.scale.set(0.6 + p * 0.65, 0.7 + p * 0.5, 0.6 + p * 0.65);
    });
  }

  // 15. ICE SHATTER (Faceted 3D Crystal Prison + Tumbling Ice Shards + Frost Veins)
  _fxIceShatter(targetPos, duration = 1.5) {
    targetPos = this._arenaGround(targetPos, 0);
    const THREE = this.THREE;
    const group = new THREE.Group();
    group.position.set(targetPos.x, targetPos.y, targetPos.z);

    const crystalMat = createIceCrystalMaterial(THREE);
    crystalMat.userData.arenaTint = ARENA_ELEMENT_TINTS.ice;
    const crystals = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const h = i === 0 ? 1.85 : 1.05 + (i % 3) * 0.35;
      const r = i === 0 ? 0.55 : 0.28 + (i % 2) * 0.12;
      const prism = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), crystalMat);
      prism.position.set(i === 0 ? 0 : Math.cos(a) * 0.42, h * 0.45, i === 0 ? 0 : Math.sin(a) * 0.42);
      if (i > 0) {
        prism.rotation.z = -Math.cos(a) * 0.32;
        prism.rotation.x = Math.sin(a) * 0.32;
      }
      group.add(prism);
      crystals.push(prism);
    }

    this._spawnGroundCrack(targetPos, "ice", 2.2, duration);
    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 1.1, targetPos.z), 0x38bdf8, 13.0, duration);
    this.mood.activeElement = "ice";

    let shattered = false;
    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      crystalMat.uniforms.uTime.value = this.time;
      const grow = Math.min(1, p / 0.2);
      group.scale.setScalar(0.2 + grow * 0.85);
      if (!shattered && p >= 0.58) {
        shattered = true;
        this._spawnStarFlare(new THREE.Vector3(targetPos.x, targetPos.y + 0.9, targetPos.z), "ice", 2.2, 0.38);
        this._spawnShockwave(targetPos, "ice", 2.8, 0.5, 0.06);
        this.emitParticles("shard", new THREE.Vector3(targetPos.x, targetPos.y + 0.9, targetPos.z), 55, {
          element: "ice", spread: 0.4, speedMin: 3.0, speedMax: 8.5, upBias: 2.2, gravity: 9.5, scaleMin: 0.9, scaleMax: 2.0,
        });
        this.emitParticles("orb", new THREE.Vector3(targetPos.x, targetPos.y + 0.6, targetPos.z), 45, {
          element: "ice", spread: 1.2, speedMin: 0.5, speedMax: 2.0, gravity: -0.6,
        });
        this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.28);
      }
      if (shattered) {
        crystalMat.uniforms.uOpacity.value = Math.max(0, 1 - (p - 0.58) / 0.12);
      }
    });
  }

  // 16. CHAIN LIGHTNING (Jagged 3D Volumetric Lightning Bolts Jumping Target-to-Target)
  _fxChainLightning(casterPos, targets, duration = 0.85) {
    const THREE = this.THREE;
    const group = new THREE.Group();
    const chainPts = [
      new THREE.Vector3(casterPos.x + 0.3, casterPos.y + 1.05, casterPos.z),
      ...(targets.length ? targets : [new THREE.Vector3(casterPos.x + 2.2, casterPos.y + 0.9, casterPos.z)]).map((t) => new THREE.Vector3(t.x, t.y + 0.95, t.z)),
    ];

    const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.99, 1.0).multiplyScalar(4.5) });
    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.28, 0.72, 1.0).multiplyScalar(3.2),
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const buildBolt = (a, b, jitter = 0.32) => {
      const segs = 10;
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const pt = new THREE.Vector3().lerpVectors(a, b, t);
        if (i > 0 && i < segs) {
          pt.x += (Math.random() - 0.5) * jitter;
          pt.y += (Math.random() - 0.5) * jitter * 1.25;
          pt.z += (Math.random() - 0.5) * jitter;
        }
        pts.push(pt);
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.032, 6, false), coreMat));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.095, 6, false), haloMat));
    };

    for (let i = 0; i < chainPts.length - 1; i++) {
      buildBolt(chainPts[i], chainPts[i + 1], 0.34);
      buildBolt(chainPts[i], chainPts[i + 1], 0.52); // secondary forked arc
      this._spawnStarFlare(chainPts[i + 1], "lightning", 1.8, 0.4);
      this.emitParticles("spark", chainPts[i + 1], 32, { element: "lightning", speedMin: 3.0, speedMax: 8.5, gravity: 4.5 });
    }

    this.spawnLight(chainPts[1], 0x60a5fa, 18.0, duration, 0.5);
    this.mood.activeElement = "lightning";
    this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.25);

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const flicker = Math.sin(age * 65) > -0.35 ? 1 : 0.3;
      haloMat.opacity = Math.pow(1 - p, 1.3) * 0.75 * flicker;
      group.visible = p < 0.88 || Math.random() > 0.4;
    });
  }

  // 17. IGNITION EXPLOSION (Boiling 3D Fireball + Rising Toroidal Smoke Ring + Embers)
  _fxIgnitionExplosion(targetPos, duration = 1.35) {
    const THREE = this.THREE;
    const group = new THREE.Group();
    const center = new THREE.Vector3(targetPos.x, targetPos.y + 0.9, targetPos.z);
    group.position.copy(center);

    const fbMat = createMoltenFireballMaterial(THREE, 4.2);
    fbMat.userData.arenaTint = ARENA_ELEMENT_TINTS.fire;
    const fireball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 3), fbMat);
    group.add(fireball);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x3b2820,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
    const smokeRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.22, 12, 32), ringMat);
    smokeRing.rotation.x = Math.PI / 2;
    group.add(smokeRing);

    this._spawnShockwave(targetPos, "fire", 3.8, 0.65, 0.06);
    this._spawnGroundCrack(targetPos, "fire", 2.6, 1.8);
    this._spawnStarFlare(center, "fire", 3.0, 0.45);
    this.spawnLight(center, 0xff6b00, 20.0, duration, 0.3);
    this.emitParticles("spark", center, 80, { element: "fire", speedMin: 3.5, speedMax: 10.0, gravity: 5.5 });
    this.emitParticles("orb", center, 60, { element: "fire", spread: 1.5, speedMin: 0.8, speedMax: 3.0, gravity: -1.4 });
    this.mood.activeElement = "fire";
    this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.45);

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      fbMat.uniforms.uTime.value = this.time;
      const s = p < 0.2 ? 0.35 + (p / 0.2) * 1.1 : 1.45 * (1 - (p - 0.2) * 0.45);
      fireball.scale.setScalar(Math.max(0.05, s));
      fbMat.uniforms.uOpacity.value = Math.pow(1 - p, 1.4);
      smokeRing.position.y = p * 2.2;
      smokeRing.scale.setScalar(1 + p * 1.6);
      ringMat.opacity = Math.pow(1 - p, 1.5) * 0.65;
    });
  }

  // 19. HEAL SPORES (Emerald Ground Ring + Spiraling Helix of Luminous Green Motes)
  _fxHealSpores(casterPos, duration = 1.6) {
    if (this.arenaMode) {
      const pal = this._arenaPaletteFor("mycelium");
      this._arenaRune(casterPos, pal, 2.4, duration);
      this._arenaRing(casterPos, pal, 2.2, 0.5, 0.05);
      this._arenaCyclone(casterPos, "mycelium", Math.min(duration, 1.3));
      return;
    }
    const THREE = this.THREE;
    const pal = getPalette("mycelium");
    const group = new THREE.Group();
    group.position.set(casterPos.x, casterPos.y, casterPos.z);

    const ringMat = createMagicCircleMaterial(THREE, pal, 2.8);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), ringMat);
    ring.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
    ring.position.y = 0.04;
    group.add(ring);

    const beamMat = createVolumetricBeamMaterial(THREE, pal, 2.4);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.85, 2.6, 24, 1, true), beamMat);
    beam.position.y = 1.3;
    group.add(beam);

    this.spawnLight(new THREE.Vector3(casterPos.x, casterPos.y + 1.1, casterPos.z), 0x34d399, 10.0, duration);
    this.emitParticles("orb", new THREE.Vector3(casterPos.x, casterPos.y + 0.3, casterPos.z), 80, {
      element: "mycelium", spread: 1.0, speedMin: 0.5, speedMax: 1.6, gravity: -1.8,
      orbitCenter: new THREE.Vector3(casterPos.x, casterPos.y + 1.2, casterPos.z), orbitSwirl: 5.5, lifeMin: 0.9, lifeMax: 1.6,
    });
    this.mood.activeElement = "mycelium";

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const env = p < 0.15 ? p / 0.15 : Math.pow(1 - (p - 0.15) / 0.85, 1.3);
      ringMat.uniforms.uTime.value = this.time;
      ringMat.uniforms.uOpacity.value = env;
      beamMat.uniforms.uTime.value = this.time;
      beamMat.uniforms.uOpacity.value = env * 0.65;
    });
  }

  // 20. DEFEAT DISSOLVE (Cracks of Light + Upward Luminous Spore Dissolve + Gear Gleam)
  _fxDefeatDissolve(pos, element = "divine", duration = 1.6) {
    const THREE = this.THREE;
    this._spawnStarFlare(new THREE.Vector3(pos.x, pos.y + 0.85, pos.z), element, 2.2, 0.65);
    this._spawnShockwave(pos, element, 2.6, 0.7, 0.05);
    this.spawnLight(new THREE.Vector3(pos.x, pos.y + 0.9, pos.z), getPalette(element).glow, 13.0, duration);
    this.emitParticles("orb", new THREE.Vector3(pos.x, pos.y + 0.5, pos.z), 110, {
      element, spread: 0.75, spreadY: 1.1, speedMin: 0.4, speedMax: 1.8, gravity: -1.9, lifeMin: 0.9, lifeMax: 1.8, scaleMin: 0.7, scaleMax: 1.8,
    });
  }

  // ---- Arena replacements -------------------------------------------------

  // Clean stylized energy cyclone: 3 thin sweeping tapered crescent wind-blades
  // orbiting the fighter at tilted angles + crisp rising diamond sparks.
  _arenaCyclone(pos, element = "fire", duration = 1.4) {
    pos = this._arenaGround(pos, 0);
    const THREE = this.THREE;
    const pal = this._arenaPaletteFor(element);
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);
    const blades = [];
    const bladeGeo = buildCrescentGeometry(THREE, 1.0, Math.PI * 0.95, 0.13);
    bladeGeo.userData = {};
    for (let i = 0; i < 3; i++) {
      const mat = createCrispBladeMaterial(THREE, i === 1 ? { ...pal, primary: pal.secondary, secondary: pal.primary } : pal);
      const pivot = new THREE.Group();
      const blade = new THREE.Mesh(bladeGeo, mat);
      blade.userData.sharedGeo = true;
      pivot.add(blade);
      const tilt = new THREE.Group();
      tilt.rotation.z = (i - 1) * 0.32;
      tilt.rotation.x = (i - 1) * 0.22 + 0.12;
      tilt.add(pivot);
      pivot.position.y = 0.45 + i * 0.55;
      const sc = 1.25 - i * 0.18;
      blade.scale.set(sc, 1, sc);
      tilt.userData = { mat, phase: (i / 3) * Math.PI * 2, dir: i % 2 ? -1 : 1, speed: 13 + i * 2.5 };
      group.add(tilt);
      blades.push(tilt);
    }
    this._arenaRune(pos, pal, 2.6, duration);
    this._arenaRing(pos, pal, 2.6, 0.45, 0.05);
    this.spawnLight(new THREE.Vector3(pos.x, pos.y + 1.2, pos.z), pal.glow, 10, duration, 0.3);

    // rising diamond sparks
    const sparkGeo = buildDiamondGeometry(THREE, 0.12, 0.34);
    const sparks = [];
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: col3(THREE, i % 2 ? pal.core : pal.secondary).multiplyScalar(1.3),
        transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(sparkGeo, mat);
      m.userData = { a: Math.random() * Math.PI * 2, r: 0.6 + Math.random() * 0.7, off: Math.random(), spd: 0.9 + Math.random() * 0.8, mat };
      group.add(m);
      sparks.push(m);
    }
    this.mood.activeElement = element;

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const env = p < 0.12 ? p / 0.12 : Math.pow(1 - (p - 0.12) / 0.88, 1.4);
      const grow = 0.55 + 0.45 * Math.min(1, p / 0.18);
      for (const b of blades) {
        b.userData && (b.children[0].rotation.y = b.userData.phase + age * b.userData.speed * b.userData.dir);
        b.userData.mat.uniforms.uOpacity.value = env;
        b.scale.setScalar(grow);
      }
      for (const s of sparks) {
        const d = s.userData;
        const t = (d.off + age * d.spd * 0.9) % 1;
        const a = d.a + age * 9;
        const r = d.r * (1 - t * 0.45) * grow;
        s.position.set(Math.cos(a) * r, 0.1 + t * 2.6, Math.sin(a) * r);
        s.rotation.y = -a;
        d.mat.opacity = env * Math.sin(t * Math.PI);
      }
    });
  }

  // Spore cloud replacement: crisp radial burst of needle shards + star + rings.
  _arenaShardBurst(casterPos, targetPos, element = "mycelium", duration = 1.1) {
    const THREE = this.THREE;
    const pal = this._arenaPaletteFor(element);
    const mid = new THREE.Vector3().lerpVectors(casterPos, targetPos, 0.6);
    mid.y += 0.85;
    // Mid-air burst at body height: stars + needles only (no horizontal floor ring floating in the air).
    this._arenaStar(mid, pal, 2.2 * 1.15, 0.22, 4, Math.random() * 0.6);
    this._arenaStar(mid, pal, 1.5 * 1.15, 0.18, 8, 0.39);
    this._arenaNeedles(mid, pal, Math.round(16 * 1.15));
    this._arenaRing(new THREE.Vector3(mid.x, targetPos.y + 0.85, mid.z), pal, 3.0, 0.42, 0, true);
    // Floor shockwave ring on the platform beneath the burst.
    this._arenaRing(new THREE.Vector3(mid.x, targetPos.y, mid.z), pal, 2.8, 0.45, 0.04);
    // Faceted diamond shards flying outward on straight lines
    const group = new THREE.Group();
    group.position.copy(mid);
    const geo = new THREE.OctahedronGeometry(0.11, 0);
    const shards = [];
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: col3(THREE, i % 3 === 0 ? pal.core : i % 3 === 1 ? pal.primary : pal.secondary).multiplyScalar(1.35),
        transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.userData.sharedGeo = i > 0;
      const th = Math.random() * Math.PI * 2;
      const ph = (Math.random() - 0.5) * Math.PI * 0.8;
      m.userData.dir = new THREE.Vector3(Math.cos(th) * Math.cos(ph), Math.sin(ph), Math.sin(th) * Math.cos(ph));
      m.userData.spd = 3.2 + Math.random() * 3.0;
      m.userData.mat = mat;
      group.add(m);
      shards.push(m);
    }
    this.spawnLight(mid, pal.glow, 10, 0.5);
    this.mood.activeElement = element;
    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const e = 1 - Math.pow(1 - Math.min(1, p / 0.7), 2.5);
      for (const m of shards) {
        m.position.copy(m.userData.dir).multiplyScalar(0.2 + e * m.userData.spd * 0.55);
        m.position.y -= p * p * 0.6;
        m.lookAt(m.position.clone().multiplyScalar(2).add(group.position));
        m.scale.set(0.7, 0.7, 2.6 * (1 - p * 0.5));
        m.userData.mat.opacity = Math.pow(1 - p, 1.3);
      }
    });
  }

  // Root snare replacement: racing ground energy lines + sharp upward crystal
  // spikes around the target (no helical coil / beehive cage).
  _arenaRootSnare(casterPos, targetPos, duration = 1.6) {
    casterPos = this._arenaGround(casterPos, 0);
    targetPos = this._arenaGround(targetPos, 0);
    const THREE = this.THREE;
    const pal = this._arenaPaletteFor("mycelium");
    const group = new THREE.Group();
    const lines = [];
    const dx = targetPos.x - casterPos.x;
    const dz = targetPos.z - casterPos.z;
    const len = Math.max(0.5, Math.hypot(dx, dz));
    const yaw = Math.atan2(dx, dz);
    for (let i = 0; i < 5; i++) {
      const mat = createCrispBeamMaterial(THREE, pal);
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.07 + (i % 2) * 0.03, 1), mat);
      strip.rotation.x = -Math.PI / 2 + this.groundPlaneTilt;
      const holder = new THREE.Group();
      holder.add(strip);
      strip.rotation.z = Math.PI / 2;
      holder.rotation.y = yaw + (i - 2) * 0.07;
      holder.position.set(casterPos.x, casterPos.y + 0.04, casterPos.z + (i - 2) * 0.22);
      holder.userData = { mat, strip, delay: i * 0.04 };
      group.add(holder);
      lines.push(holder);
    }
    const spikes = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      const h = 0.9 + (i % 3) * 0.35;
      const mat = new THREE.MeshBasicMaterial({
        color: col3(THREE, i % 2 ? pal.primary : pal.secondary).multiplyScalar(1.3),
        transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, h, 4), mat);
      const r = 0.55 + (i % 2) * 0.25;
      spike.position.set(targetPos.x + Math.cos(a) * r, targetPos.y, targetPos.z + Math.sin(a) * r);
      spike.rotation.z = -Math.cos(a) * 0.35;
      spike.rotation.x = Math.sin(a) * 0.35;
      spike.userData = { mat, h, delay: 0.28 + i * 0.025 };
      group.add(spike);
      spikes.push(spike);
    }
    this._arenaRune(targetPos, pal, 2.6, duration);
    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 0.8, targetPos.z), pal.glow, 9, duration);
    this.mood.activeElement = "mycelium";
    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const fade = p > 0.75 ? (1 - p) / 0.25 : 1;
      for (const l of lines) {
        const g = Math.min(1, Math.max(0, (p - l.userData.delay) / 0.28));
        const st = l.userData.strip;
        st.scale.y = Math.max(0.001, len * g);
        st.position.z = (len * g) / 2;
        l.userData.mat.uniforms.uTime.value = this.time;
        l.userData.mat.uniforms.uOpacity.value = fade * (p > 0.55 ? Math.max(0, 1 - (p - 0.55) / 0.2) : 1);
      }
      for (const s of spikes) {
        const g = Math.min(1, Math.max(0, (p - s.userData.delay) / 0.12));
        const e = g < 1 ? 1 - Math.pow(1 - g, 3) : 1;
        s.scale.set(1, Math.max(0.001, e * fade), 1);
        s.position.y = targetPos.y + (s.userData.h * e * fade) / 2;
        s.userData.mat.opacity = 0.95 * fade;
      }
    });
  }

  // Sleek vertical energy lance / pillar: tapered core spear + 2 rising spiral
  // energy ribbons + sharp concentric ground rune rings.
  _arenaPillar(targetPos, element = "divine", duration = 1.4, opts = {}) {
    targetPos = this._arenaGround(targetPos, 0);
    if (this.arenaMode) this._enforceLightColumnCap();
    const THREE = this.THREE;
    const pal = this._arenaPaletteFor(element);
    const group = new THREE.Group();
    group.position.set(targetPos.x, targetPos.y, targetPos.z);
    const H = opts.height ?? 8.5;
    const coreMat = createCrispBeamMaterial(THREE, pal);
    const core = new THREE.Mesh(buildLanceGeometry(THREE, H, 0.34), coreMat);
    core.rotation.x = Math.PI; // tip down toward the ground
    core.position.y = H / 2;
    const shellMat = createCrispBeamMaterial(THREE, { ...pal, primary: pal.secondary, secondary: pal.primary, core: pal.rim });
    const shell = new THREE.Mesh(buildLanceGeometry(THREE, H, 0.62), shellMat);
    shell.rotation.x = Math.PI;
    shell.position.y = H / 2;
    group.add(core, shell);

    const ribbons = [];
    for (let h = 0; h < 2; h++) {
      const pts = [];
      for (let i = 0; i <= 48; i++) {
        const t = i / 48;
        const a = t * Math.PI * 4.0 + h * Math.PI;
        const rad = 0.55 + t * 0.35;
        pts.push(new THREE.Vector3(Math.cos(a) * rad, t * 6.0, Math.sin(a) * rad));
      }
      const m = createCrispBladeMaterial(THREE, pal);
      ribbons.push(m);
      group.add(new THREE.Mesh(buildRibbonGeometry(THREE, pts, 0.12), m));
    }
    this._arenaRune(targetPos, pal, 4.6, duration);
    this._arenaRing(targetPos, pal, 3.8, 0.5, 0.05);
    this._arenaStar(new THREE.Vector3(targetPos.x, targetPos.y + 0.9, targetPos.z), pal, 2.6, 0.26, 8);
    this._arenaNeedles(new THREE.Vector3(targetPos.x, targetPos.y + 0.3, targetPos.z), pal, 22, { upBias: 3, speed: 8 });
    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 2.2, targetPos.z), pal.glow, 11, duration, 0.15);
    if (opts.darken) {
      this.mood.skyDarkenTarget = 0.7;
      this.mood.cameraZoomBias = 0.35;
    }
    this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.4);
    this.mood.activeElement = element;
    this.mood.runePulse = 1.0;

    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      const drop = Math.min(1, p / 0.08);
      const fade = p > 0.6 ? Math.pow(1 - (p - 0.6) / 0.4, 1.3) : 1;
      const w = p < 0.2 ? 0.4 + (p / 0.2) * 0.8 : 1.2 - ((p - 0.2) / 0.8) * 0.9;
      core.scale.set(w, drop, w);
      shell.scale.set(w, drop, w);
      core.position.y = (H * drop) / 2;
      shell.position.y = (H * drop) / 2;
      coreMat.uniforms.uTime.value = this.time;
      coreMat.uniforms.uOpacity.value = fade;
      shellMat.uniforms.uTime.value = this.time;
      shellMat.uniforms.uOpacity.value = fade * 0.55;
      group.rotation.y = age * 2.2;
      for (const m of ribbons) m.uniforms.uOpacity.value = fade * 0.95;
      if (opts.darken && p > 0.7) this.mood.skyDarkenTarget = 0;
    }, { isLightColumn: true });
  }

  // Crisp faceted energy bolts with tapered ribbon trails (arcane barrage /
  // generated projectile moves). Bolts fly straight from sigil to target.
  _arenaBolts(casterPos, targetPos, element = "arcane", duration = 1.0, count = 3) {
    const THREE = this.THREE;
    const pal = this._arenaPaletteFor(element);
    const group = new THREE.Group();
    const bolts = [];
    const mats = [];
    const dir = new THREE.Vector3().subVectors(targetPos, casterPos);
    dir.y = 0;
    if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0);
    dir.normalize();
    for (let i = 0; i < count; i++) {
      const start = new THREE.Vector3(casterPos.x + dir.x * 0.4, casterPos.y + 0.75 + i * 0.32, casterPos.z + (i - (count - 1) / 2) * 0.35);
      const end = new THREE.Vector3(targetPos.x, targetPos.y + 0.85, targetPos.z + (i - (count - 1) / 2) * 0.12);
      const bolt = new THREE.Group();
      const headMat = new THREE.MeshBasicMaterial({ color: col3(THREE, pal.core).multiplyScalar(1.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), headMat);
      head.scale.set(2.4, 0.8, 0.8);
      const bodyMat = new THREE.MeshBasicMaterial({ color: col3(THREE, pal.primary).multiplyScalar(1.35), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), bodyMat);
      body.scale.set(1.6, 1.1, 1.1);
      body.position.x = -0.22;
      bolt.add(head, body);
      const d = new THREE.Vector3().subVectors(end, start).normalize();
      bolt.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d);
      bolt.userData = { start, end, delay: i * 0.1, hit: false };
      group.add(bolt);
      bolts.push(bolt);

      const pts = [];
      for (let k = 0; k <= 10; k++) pts.push(new THREE.Vector3().lerpVectors(start, end, k / 10));
      const rMat = createCrispBeamMaterial(THREE, pal);
      mats.push(rMat);
      const rib = new THREE.Mesh(buildRibbonGeometry(THREE, pts, 0.07), rMat);
      rib.userData.delay = i * 0.1;
      group.add(rib);
    }
    this.spawnLight(new THREE.Vector3(targetPos.x, targetPos.y + 1.0, targetPos.z), pal.glow, 9, duration);
    this.mood.activeElement = element;
    this._addEffect(group, duration, (age, dur) => {
      const p = age / dur;
      for (const b of bolts) {
        const t = Math.min(1, Math.max(0, (age - b.userData.delay) / (dur * 0.42)));
        b.position.lerpVectors(b.userData.start, b.userData.end, t);
        b.visible = t > 0 && t < 1;
        if (t >= 1 && !b.userData.hit) {
          b.userData.hit = true;
          this._arenaStar(b.userData.end, pal, 1.6, 0.2, 4, Math.random());
          this._arenaNeedles(b.userData.end, pal, 8, { speed: 6 });
        }
      }
      for (const m of mats) {
        m.uniforms.uTime.value = this.time;
        m.uniforms.uOpacity.value = Math.pow(1 - p, 1.4) * 0.9;
      }
    });
  }

  // Crisp ignition impact: star flash, dual rings, radial needles (no fireball
  // sphere, no smoke torus).
  _arenaIgnition(targetPos, duration = 0.9) {
    const THREE = this.THREE;
    const pal = this._arenaPaletteFor("fire");
    const c = new THREE.Vector3(targetPos.x, targetPos.y + 0.9, targetPos.z);
    this._arenaStar(c, pal, 3.2, 0.26, 8, Math.random());
    this._arenaStar(c, pal, 2.2, 0.2, 4, 0.2);
    this._arenaRing(c, pal, 3.6, 0.42, 0, true);
    this._arenaRing(targetPos, pal, 4.0, 0.55, 0.06);
    this._spawnGroundCrack(targetPos, "fire", 2.6, 1.4);
    this._arenaNeedles(c, pal, 30, { speed: 10 });
    this.spawnLight(c, pal.glow, 16, 0.6, 0.3);
    this.mood.activeElement = "fire";
    this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.45);
  }

  // Arena drives CombatVFX3D from a stub runtime without simulated projectiles,
  // so arrow volleys are flown here ballistically in stage px: straight across,
  // gravity drop, stop on a fighter or stick into the platform top beneath.
  _arenaLaunchArrows(runtime, fighter, casterPos, count = 5) {
    const THREE = this.THREE;
    const S = ARENA_VFX_COORD_SCALE;
    const facing = fighter?.facing || 1;
    const sx0 = fighter?.x ?? casterPos.x * S;
    const sy0 = (fighter?.y ?? -casterPos.y * S) - 36;
    const enemies = [];
    if (runtime?.fighters) {
      for (const f of runtime.fighters.values()) {
        if (f.id === fighter?.id || (fighter?.side && f.side === fighter.side) || (f.hp != null && f.hp <= 0)) continue;
        if (Math.sign((f.x - sx0) || facing) !== Math.sign(facing)) continue;
        enemies.push(f);
      }
    }
    const pal = this._arrowPalette();
    for (let i = 0; i < count; i++) {
      const k = count === 1 ? 0 : (i / (count - 1)) - 0.5;
      const mesh = this._buildArrowMesh(pal);
      this.root.add(mesh);
      this._arenaLocalArrows.push({
        mesh, pal, ownerId: fighter?.id,
        x: sx0 + facing * 26,
        y: sy0 + (i - (count - 1) / 2) * 8,
        vx: 620 * facing,
        vy: k * 0.24 * 620 * 0.35,
        delay: i * 0.04,
        age: 0,
        trail: [],
        ribbon: null,
        ribbonMat: null,
        enemies,
      });
    }
  }

  _stepArenaLocalArrows(dt) {
    const list = this._arenaLocalArrows;
    if (!list || !list.length) return;
    const S = ARENA_VFX_COORD_SCALE;
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i];
      a.age += dt;
      if (a.age < a.delay) { a.mesh.visible = false; continue; }
      a.mesh.visible = true;
      a.vy += 150 * dt;
      const px = a.x;
      const py = a.y;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      let ended = null;
      // Fighter hit: segment passes within body box.
      for (const f of a.enemies) {
        const minX = Math.min(px, a.x) - 22;
        const maxX = Math.max(px, a.x) + 22;
        if (f.x >= minX && f.x <= maxX && a.y >= f.y - 70 && a.y <= f.y + 4) { ended = "hit"; break; }
      }
      if (!ended) {
        // Platform top crossing (only where a platform actually spans this x).
        const plats = this.arenaPlatforms || ARENA_PLATFORMS;
        for (const p of plats) {
          if (a.x < p.x || a.x > p.x + p.w) continue;
          if (py <= p.y + 0.5 && a.y >= p.y) { a.y = p.y; ended = "ground"; break; }
        }
      }
      if (!ended && (a.x < -40 || a.x > 1000 || a.y > 560 || a.age > 3)) ended = "gone";
      const pos = this.mapCoord(a.x, a.y, a.ownerId);
      a.mesh.position.copy(pos);
      this._orientArrow(a.mesh, a.vx, a.vy);
      if (!ended) {
        a.trail.push(pos.clone());
        if (a.trail.length > 9) a.trail.shift();
        if (a.trail.length >= 3) {
          if (a.ribbon) { this.root.remove(a.ribbon); a.ribbon.geometry.dispose(); }
          else a.ribbonMat = createCrispBeamMaterial(this.THREE, a.pal);
          a.ribbon = new this.THREE.Mesh(buildRibbonGeometry(this.THREE, a.trail, 0.06), a.ribbonMat);
          this.root.add(a.ribbon);
        }
        continue;
      }
      list.splice(i, 1);
      this.root.remove(a.mesh);
      a.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      if (a.ribbon) { this.root.remove(a.ribbon); a.ribbon.geometry.dispose(); a.ribbonMat?.dispose(); }
      if (ended === "ground") {
        const stuck = this._buildArrowMesh(a.pal);
        // Tip of the arrow rests on the platform top.
        stuck.position.copy(this.mapCoord(a.x, a.y, a.ownerId));
        this._orientArrow(stuck, a.vx, a.vy);
        this._addEffect(stuck, 1.4, (age, dur) => {
          const fade = age / dur > 0.7 ? (1 - age / dur) / 0.3 : 1;
          stuck.traverse((o) => { if (o.material) { o.material.transparent = true; o.material.opacity = fade; } });
        });
        this._arenaNeedles(stuck.position, a.pal, 6, { speed: 4, upBias: 2 });
      } else if (ended === "hit") {
        this._arenaStar(pos, a.pal, 1.3, 0.18, 4, Math.random());
        this._arenaNeedles(pos, a.pal, 6, { speed: 5 });
      }
    }
  }

  // ---- Ballistic arrows -----------------------------------------------------
  _arrowPalette() {
    return this._arenaCastPalette || ARENA_VFX_PALETTES[1];
  }

  _buildArrowMesh(pal) {
    const THREE = this.THREE;
    const g = new THREE.Group();
    // Local +X is the arrow's forward direction.
    const shaftMat = new THREE.MeshBasicMaterial({ color: col3(THREE, pal.primary).multiplyScalar(1.35), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.8, 6), shaftMat);
    shaft.rotation.z = -Math.PI / 2;
    shaft.position.x = -0.1;
    const headMat = new THREE.MeshBasicMaterial({ color: col3(THREE, pal.core).multiplyScalar(1.45), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.26, 4), headMat);
    head.rotation.z = -Math.PI / 2;
    head.position.x = 0.4;
    const fletchMat = new THREE.MeshBasicMaterial({ color: col3(THREE, pal.secondary).multiplyScalar(1.35), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const fletch = new THREE.Mesh(buildDiamondGeometry(THREE, 0.12, 0.26), fletchMat);
    fletch.rotation.z = Math.PI / 2;
    fletch.position.x = -0.46;
    g.add(shaft, shaft.clone(), head, fletch);
    g.children[1].rotation.x = Math.PI / 2;
    return g;
  }

  _orientArrow(obj, vx, vy) {
    // world direction: x right, runtime y downward => world y = -vy
    const ang = Math.atan2(-vy, vx);
    obj.rotation.set(0, 0, ang);
  }

  _syncArenaArrows() {
    if (!this.arenaMode) return;
    const THREE = this.THREE;
    const rt = this._runtime;
    if (!this._arrowViews) this._arrowViews = new Map();
    if (!rt || !Array.isArray(rt.projectiles)) return;
    const live = new Set();
    for (const p of rt.projectiles) {
      if (!p.arrow) continue;
      live.add(p.id);
      let v = this._arrowViews.get(p.id);
      const pos = this.mapCoord(p.x, p.y, p.ownerId);
      if (!v) {
        const pal = this._arrowPalette();
        const mesh = this._buildArrowMesh(pal);
        this.root.add(mesh);
        v = { mesh, pal, trail: [], ownerId: p.ownerId, ribbon: null, ribbonMat: null };
        this._arrowViews.set(p.id, v);
      }
      v.mesh.position.copy(pos);
      this._orientArrow(v.mesh, p.vx, p.vy);
      v.last = { x: p.x, y: p.y, vx: p.vx, vy: p.vy };
      v.trail.push(pos.clone());
      if (v.trail.length > 9) v.trail.shift();
      if (v.trail.length >= 3) {
        if (v.ribbon) {
          this.root.remove(v.ribbon);
          v.ribbon.geometry.dispose();
        } else {
          v.ribbonMat = createCrispBeamMaterial(THREE, v.pal);
        }
        v.ribbon = new THREE.Mesh(buildRibbonGeometry(THREE, v.trail, 0.06), v.ribbonMat);
        this.root.add(v.ribbon);
      }
    }
    for (const [id, v] of this._arrowViews) {
      if (live.has(id)) continue;
      this._arrowViews.delete(id);
      this.root.remove(v.mesh);
      v.mesh.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
      if (v.ribbon) {
        this.root.remove(v.ribbon);
        v.ribbon.geometry.dispose();
        v.ribbonMat?.dispose();
      }
      const end = v.end;
      const L = v.last;
      if (end && end.grounded && L) {
        // Stick into the ground/platform, oriented along the impact velocity.
        const stuck = this._buildArrowMesh(v.pal);
        const topStage = this._arenaPlatformTopStage(end.x, end.y - 1);
        stuck.position.copy(this.mapCoord(end.x, topStage, v.ownerId));
        this._orientArrow(stuck, end.vx ?? L.vx, end.vy ?? L.vy);
        this._addEffect(stuck, 1.4, (age, dur) => {
          const fade = age / dur > 0.7 ? (1 - age / dur) / 0.3 : 1;
          stuck.traverse((o) => { if (o.material) { o.material.transparent = true; o.material.opacity = fade; } });
        });
        this._arenaNeedles(stuck.position, v.pal, 6, { speed: 4, upBias: 2 });
      } else if (L) {
        const hp = this.mapCoord(L.x, L.y, v.ownerId);
        this._arenaStar(hp, v.pal, 1.3, 0.18, 4, Math.random());
        this._arenaNeedles(hp, v.pal, 6, { speed: 5 });
      }
      v.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }
  }

  // ============================================================================
  // EVENT DISPATCHER (Driven strictly by CombatRuntime events)
  // ============================================================================
  handleEvent(ev, runtime) {
    if (!this.vfxEnabled) return;
    if (ev.type === "projectileEnd" && this.arenaMode && this._arrowViews) {
      const v = this._arrowViews.get(ev.projectileId);
      if (v) v.end = { grounded: Boolean(ev.grounded), hit: Boolean(ev.hit), vx: ev.vx, vy: ev.vy };
      return;
    }
    return this._withArenaPalette(() => this._handleEventInner(ev, runtime));
  }

  _handleEventInner(ev, runtime) {
    const THREE = this.THREE;
    const fighter = runtime.fighters.get(ev.fighterId || ev.attackerId);
    const casterPos = fighter ? this.mapCoord(fighter.x, fighter.y, fighter.id) : new THREE.Vector3(0, 0, 0);
    const targetPos = this._getTargetPos(runtime, fighter?.id);

    if (ev.type === "moveStart") {
      const move = fighter?.activeMove?.move;
      const cue = move?.vfxSpec?.cueId || move?.vfxSpec?.cue || move?.id || "";
      const elem = ev.element || move?.element || "physical";
      this.mood.activeElement = elem;

      // Reset weapon trail for this fighter
      const old = this.weaponTrails.get(ev.fighterId);
      if (old) {
        if (old.mesh) {
          this.root.remove(old.mesh);
          old.mesh.geometry?.dispose();
        }
        old.mat?.dispose();
        this.weaponTrails.delete(ev.fighterId);
      }
      const styleIdx = fighter?.characterId === "rangerHero" ? 1.0 : fighter?.characterId === "arcaneSage" ? 2.0 : 0.0;
      const pal = getPalette(elem);
      if (this.arenaMode) this._rollArenaCastPalette();
      this.weaponTrails.set(ev.fighterId, {
        points: [],
        mesh: null,
        mat: createRibbonMaterial(THREE, pal, { boost: pal.boost * 1.15, style: styleIdx }),
        width: fighter?.characterId === "paladinChampion" ? 0.42 : fighter?.characterId === "arcaneSage" ? 0.28 : 0.24,
        lastUpdate: this.time,
      });

      // Anticipation glint / charge aura
      this._spawnStarFlare(new THREE.Vector3(casterPos.x + (fighter?.facing || 1) * 0.45, casterPos.y + 1.05, casterPos.z), elem, 1.1, 0.32);
      this.spawnLight(new THREE.Vector3(casterPos.x, casterPos.y + 1.2, casterPos.z), pal.glow, 7.5, 0.45);

      // Immediate signature cues that start during anticipation/execution
      if (cue === "shield_bash_shockwave") {
        this._spawnStarFlare(new THREE.Vector3(casterPos.x + 0.5, casterPos.y + 0.85, casterPos.z), "divine", 1.6, 0.38);
      } else if (cue === "dash_trail") {
        this.emitParticles("spark", new THREE.Vector3(casterPos.x, casterPos.y + 0.4, casterPos.z), 36, {
          element: elem, dirX: -(fighter?.facing || 1), dirY: 0.2, speedMin: 2.5, speedMax: 6.5, gravity: 2.0,
        });
      }
    }

    if (ev.type === "phaseChange" && ev.phase === "execution") {
      const move = fighter?.activeMove?.move;
      const cue = move?.vfxSpec?.cueId || move?.vfxSpec?.cue || move?.id || "";
      const elem = move?.element || "physical";

      switch (cue) {
        case "divine_smite":          if (this.arenaMode) this._arenaPillar(targetPos, "divine", 1.45, { darken: true }); else this._fxDivineSmite(casterPos, targetPos); break;
        case "gravity_well":          this._fxGravityWell(targetPos); break;
        case "arcane_bolt_barrage":   if (this.arenaMode) this._arenaBolts(casterPos, targetPos, "arcane", 1.0, 3); else this._fxArcaneBoltBarrage(casterPos, targetPos); break;
        case "rune_circle_summon":    this._fxRuneCircleSummon(targetPos); break;
        case "meteor_call":           this._fxMeteorCall(targetPos); break;
        case "mycelium_root_snare":   if (this.arenaMode) this._arenaRootSnare(casterPos, targetPos); else this._fxMyceliumRootSnare(casterPos, targetPos); break;
        case "spore_cloud_burst":     if (this.arenaMode) this._arenaShardBurst(casterPos, targetPos, "mycelium"); else this._fxSporeCloudBurst(casterPos, targetPos); break;
        case "piercing_arrow_volley": if (this.arenaMode) { if (!Array.isArray(runtime?.projectiles)) this._arenaLaunchArrows(runtime, fighter, casterPos, 5); this._arenaStar(new THREE.Vector3(casterPos.x + (fighter?.facing || 1) * 0.5, casterPos.y + 0.95, casterPos.z), this._arrowPalette(), 1.0, 0.2, 4); } else this._fxPiercingArrowVolley(casterPos, targetPos); break;
        case "overgrowth":            this._fxOvergrowth(targetPos); break;
        case "flame_whirl":           if (this.arenaMode) this._arenaCyclone(casterPos, "fire", 1.55); else this._fxFlameWhirl(casterPos); break;
        case "ice_shatter":           this._fxIceShatter(targetPos); break;
        case "chain_lightning":       this._fxChainLightning(casterPos, this._getAllEnemyPositions(runtime, fighter?.id)); break;
        case "ignition_explosion":    if (this.arenaMode) this._arenaIgnition(targetPos); else this._fxIgnitionExplosion(targetPos); break;
        case "heal_spores":           this._fxHealSpores(casterPos); break;
        case "defeat_dissolve":       this._fxDefeatDissolve(targetPos, elem); break;
        case "shield_bash_shockwave":
          this._spawnShockwave(targetPos, "divine", 3.2, 0.65, 0.05);
          this._spawnGroundCrack(targetPos, "physical", 2.4, 1.5);
          this.emitParticles("orb", new THREE.Vector3(targetPos.x, this.arenaMode ? this._arenaGround(targetPos, 0).y + 0.2 : 0.2, targetPos.z), 36, { element: "physical", speedMin: 1.5, speedMax: 4.5, gravity: 2.5 });
          this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.3);
          break;
        default: {
          // Procedural / generated moves get rich elemental + primitive 3D VFX!
          const atk = move?.primitives?.attack?.[0];
          const beh = move?.primitives?.behavior?.[0];
          if (elem === "fire") { if (this.arenaMode) this._arenaCyclone(targetPos, "fire", 1.15); else this._fxFlameWhirl(targetPos, 1.15); }
          else if (elem === "gravity") this._fxGravityWell(targetPos, 1.25);
          else if (elem === "ice") this._fxIceShatter(targetPos, 1.2);
          else if (elem === "lightning") this._fxChainLightning(casterPos, this._getAllEnemyPositions(runtime, fighter?.id), 0.75);
          else if (elem === "mycelium") { if (this.arenaMode) this._arenaRootSnare(casterPos, targetPos, 1.3); else this._fxMyceliumRootSnare(casterPos, targetPos, 1.3); }
          else if (atk === "radialBurst" || beh === "summon") this._fxRuneCircleSummon(targetPos, 1.35);
          else if (atk === "projectile") {
            const mv = move;
            const isArrow = /arrow|thorn[_ -]?shot|bow/.test(`${mv?.id || ""} ${mv?.name || ""}`.toLowerCase()) || (mv?.weaponId === "longbow" && String(mv?.id || "").startsWith("gen_"));
            if (this.arenaMode && isArrow) { if (!Array.isArray(runtime?.projectiles)) this._arenaLaunchArrows(runtime, fighter, casterPos, mv?.rules?.projectile?.count || 1); this._arenaStar(new THREE.Vector3(casterPos.x + (fighter?.facing || 1) * 0.5, casterPos.y + 0.95, casterPos.z), this._arrowPalette(), 1.0, 0.2, 4); }
            else if (this.arenaMode) this._arenaBolts(casterPos, targetPos, elem, 0.95, 3);
            else this._fxArcaneBoltBarrage(casterPos, targetPos, 0.95);
          }
          else {
            this._spawnShockwave(targetPos, elem, 2.4, 0.5, 0.05);
            this.spawnLight(new THREE.Vector3(targetPos.x, 1.0, targetPos.z), getPalette(elem).glow, 11.0, 0.55);
          }
          break;
        }
      }
    }

    if (ev.type === "weaponSample") {
      const tr = this.weaponTrails.get(ev.fighterId);
      if (tr) {
        if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return;
        const wp = this.mapCoord(ev.x, ev.y, ev.fighterId);
        // Add subtle 3D arc depth in Z so sword swings sweep dramatically around the 3D character!
        const arcZ = Math.sin((ev.angle || 0) * 1.4) * 0.65;
        wp.z += arcZ;
        wp.y = this.arenaMode ? wp.y + 0.15 : Math.max(0.22, wp.y + 0.15);
        if (tr.points.length === 0 || tr.points[tr.points.length - 1].distanceToSquared(wp) > 1e-4) tr.points.push(wp);
        if (tr.points.length > 20) tr.points.shift();
        tr.lastUpdate = this.time;
        if (tr.points.length >= 3) {
          if (tr.mesh) {
            this.root.remove(tr.mesh);
            tr.mesh.geometry?.dispose();
          }
          tr.mesh = new THREE.Mesh(buildRibbonGeometry(THREE, tr.points, tr.width), tr.mat);
          this._tuneArenaHdrGain(tr.mesh);
          this._installArenaChromaGuard(tr.mat);
          this.root.add(tr.mesh);
        }
      }
    }

    if (ev.type === "teleport") {
      const fromP = this.mapCoord(ev.fromX, ev.fromY ?? 270, ev.fighterId);
      const toP = this.mapCoord(ev.toX, ev.toY ?? 270, ev.fighterId);
      this._fxBlinkStep(fromP, toP);
    }

    if (ev.type === "perfectParry") {
      const pPos = this.mapCoord(ev.x ?? 320, ev.y ?? 230);
      const pBaseY = pPos.y;
      pPos.y = pBaseY + 0.9;
      this._spawnStarFlare(pPos, "divine", 3.4, 0.55);
      this._spawnShockwave(new THREE.Vector3(pPos.x, pBaseY, pPos.z), "divine", 3.6, 0.65, 0.08);
      this.spawnLight(pPos, 0xffd700, 22.0, 0.6);
      this.emitParticles("spark", pPos, 75, { element: "divine", speedMin: 4.0, speedMax: 10.5, gravity: 4.5 });
      this.mood.timeSlowTint = 1.0;
      this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.35);
    }

    if (ev.type === "hit") {
      const hPos = this.mapCoord(ev.x ?? 350, ev.y ?? 240, ev.targetId);
      hPos.y += 0.8;
      const elem = ev.element || "physical";
      this._spawnStarFlare(hPos, elem, 1.85, 0.34);
      this.spawnLight(hPos, getPalette(elem).glow, 14.0, 0.32);
      this.emitParticles("spark", hPos, 42, { element: elem, speedMin: 3.0, speedMax: 8.5, gravity: 6.5 });
      this.emitParticles("orb", hPos, 18, { element: elem, speedMin: 0.8, speedMax: 2.5, gravity: -1.2 });
      this.mood.cameraShake = Math.max(this.mood.cameraShake, Math.min(0.4, (ev.damage || 20) / 110));
    }

    if (ev.type === "shatter") {
      const sPos = this.mapCoord(ev.x ?? 350, ev.y ?? 240, ev.targetId);
      this._spawnStarFlare(new THREE.Vector3(sPos.x, sPos.y + 0.9, sPos.z), "ice", 2.5, 0.42);
      this.emitParticles("shard", new THREE.Vector3(sPos.x, sPos.y + 0.9, sPos.z), 48, { element: "ice", speedMin: 3.5, speedMax: 9.0, gravity: 9.0 });
    }

    if (ev.type === "ignition") {
      if (this.arenaMode) this._arenaIgnition(this.mapCoord(ev.x ?? 350, ev.y ?? 270, ev.targetId), 0.9);
      else this._fxIgnitionExplosion(this.mapCoord(ev.x ?? 350, ev.y ?? 270, ev.targetId), 1.1);
    }

    if (ev.type === "chainJump") {
      const a = this.mapCoord(ev.fromX, ev.fromY ?? 230);
      const b = this.mapCoord(ev.toX, ev.toY ?? 230);
      this._fxChainLightning(a, [b], 0.55);
    }

    if (ev.type === "heal") {
      this._fxHealSpores(casterPos, 1.1);
    }

    if (ev.type === "defeat") {
      const dF = runtime.fighters.get(ev.fighterId);
      if (dF) this._fxDefeatDissolve(this.mapCoord(dF.x, dF.y, dF.id), dF.element || "divine");
    }

    if (ev.type === "slashSmear") {
      const pos = this.mapCoord(ev.x ?? casterPos.x, ev.y ?? casterPos.y, ev.fighterId);
      const facing = ev.facing >= 0 ? 1 : -1;
      const elem = ev.element || "physical";
      const pal = this.arenaMode ? this._arenaPaletteFor(elem) : getPalette(elem);
      const shape = ev.shape || "sweep";
      const scale = ev.scale || 1.0;
      this._spawnChoreoSlashArc(pos, facing, pal, shape, scale);
    }

    if (ev.type === "clashLock") {
      const pos = this.mapCoord(ev.x ?? 320, ev.y ?? 230);
      const midPos = new THREE.Vector3(pos.x, pos.y + 0.92, pos.z + 0.15);
      const pal = this.arenaMode ? this._arenaPaletteFor("divine") : getPalette("divine");
      const intensity = ev.intensity || 1.0;
      this._arenaStar(midPos, pal, 2.3 * intensity, 0.24, 4, (ev.spin || 0.35));
      this._arenaStar(midPos, pal, 1.6 * intensity, 0.20, 8, -(ev.spin || 0.35) * 0.7);
      this._arenaRing(midPos, pal, 2.2 * intensity, 0.28, 0.0, true);
      this._arenaNeedles(midPos, pal, Math.round(18 * intensity), {
        element: "divine",
        speed: 8.5 * intensity,
        gravity: 5.5,
      });
      this.spawnLight(midPos, pal.glow || 0xffd700, 14.0 * intensity, 0.26, 0.22);
      this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.18 * intensity);
    }

    if (ev.type === "speedLines") {
      const pos = this.mapCoord(ev.x ?? casterPos.x, ev.y ?? casterPos.y, ev.fighterId);
      const dirX = ev.dirX ?? (fighter?.facing || 1);
      const dirY = ev.dirY ?? 0;
      const elem = ev.element || "physical";
      const pal = this.arenaMode ? this._arenaPaletteFor(elem) : getPalette(elem);
      const origin = new THREE.Vector3(pos.x, pos.y + 0.78, pos.z);
      this._spawnSpeedStreaks(origin, dirX, dirY, pal, ev.count || 3, ev.scale || 1.0);
    }

    if (ev.type === "evadeWhoosh") {
      const pos = this.mapCoord(ev.x ?? casterPos.x, ev.y ?? casterPos.y, ev.fighterId);
      const facing = ev.facing >= 0 ? 1 : -1;
      const elem = ev.element || "arcane";
      const pal = this.arenaMode ? this._arenaPaletteFor(elem) : getPalette(elem);
      this._spawnChoreoSlashArc(pos, -facing, pal, ev.kind === "backflip" ? "backflip" : "evade", 0.82);
    }

    if (ev.type === "guardBreak") {
      const pos = this.mapCoord(ev.x ?? 350, ev.y ?? 240, ev.targetId);
      const hitPos = new THREE.Vector3(pos.x, pos.y + 0.9, pos.z + 0.1);
      const pal = this.arenaMode ? this._arenaPaletteFor("fire") : getPalette("fire");
      this._arenaStar(hitPos, pal, 2.9, 0.28, 4, 0.2);
      this._arenaRing(hitPos, pal, 3.2, 0.42, 0.0, true);
      this._arenaRing(pos, pal, 3.0, 0.45, 0.05, false);
      this.emitParticles("shard", hitPos, 32, {
        element: "divine",
        color: pal.core,
        colorB: pal.primary,
        speedMin: 4.5,
        speedMax: 10.5,
        gravity: 9.0,
        lifeMin: 0.26,
        lifeMax: 0.52,
        scaleMin: 0.85,
        scaleMax: 1.55,
      });
      this.spawnLight(hitPos, pal.glow || 0xff9f43, 18.0, 0.36);
      this.mood.cameraShake = Math.max(this.mood.cameraShake, 0.32);
    }
  }

  _spawnChoreoSlashArc(basePos, facing, pal, shape = "sweep", scale = 1.0) {
    const THREE = this.THREE;
    const makeArc = (pts, width, dur) => {
      if (pts.length < 3) return;
      const mat = createRibbonMaterial(THREE, pal, { boost: (pal.boost || 1.35) * 1.15, style: 0.0 });
      const geom = buildRibbonGeometry(THREE, pts, width * scale);
      const mesh = new THREE.Mesh(geom, mat);
      this._tuneArenaHdrGain(mesh);
      this._installArenaChromaGuard(mat);
      this._addEffect(mesh, dur, (age, d) => {
        const p = age / d;
        mat.uniforms.uTime.value = this.time;
        mat.uniforms.uOpacity.value = p < 0.22 ? 1.0 : Math.pow(1 - (p - 0.22) / 0.78, 1.35);
      });
    };

    const cx = basePos.x;
    const cy = basePos.y + 0.88;
    const cz = basePos.z + 0.12;
    const R = 1.32 * scale;
    const segs = 12;

    if (shape === "sweep") {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const a = (-1.15 + t * 2.35) * facing;
        pts.push(new THREE.Vector3(
          cx + Math.sin(a) * R * 1.15 + facing * 0.35,
          cy + (t - 0.5) * 0.24 * scale,
          cz + Math.cos(a) * R * 0.52,
        ));
      }
      makeArc(pts, 0.42, 0.24);
      this._arenaNeedles(new THREE.Vector3(cx + facing * 0.9, cy, cz), pal, 10, { dirX: facing, speed: 7.5 });
    } else if (shape === "upper") {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const a = -1.25 + t * 2.55;
        pts.push(new THREE.Vector3(
          cx + facing * (0.25 + Math.cos(a) * R * 0.95),
          cy + Math.sin(a) * R * 1.15 + 0.18,
          cz + Math.sin(t * Math.PI) * 0.32,
        ));
      }
      makeArc(pts, 0.40, 0.25);
    } else if (shape === "cleave") {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const a = 1.65 - t * 2.55;
        pts.push(new THREE.Vector3(
          cx + facing * (0.18 + Math.cos(a) * R * 1.18),
          cy + Math.sin(a) * R * 1.25 + 0.12,
          cz + Math.sin(t * Math.PI) * 0.28,
        ));
      }
      makeArc(pts, 0.54, 0.28);
      this._arenaRing(basePos, pal, 2.5 * scale, 0.36, 0.05, false);
    } else if (shape === "flurry") {
      for (let k = 0; k < 2; k++) {
        const pts = [];
        const tilt = k === 0 ? 0.55 : -0.55;
        for (let i = 0; i <= 9; i++) {
          const t = i / 9;
          const a = (-0.95 + t * 1.9) * facing;
          pts.push(new THREE.Vector3(
            cx + facing * (0.42 + Math.cos(a * 0.7) * R * 0.78),
            cy + (t - 0.5) * R * 1.1 * tilt + (k === 0 ? 0.12 : -0.08),
            cz + Math.sin(t * Math.PI) * 0.30,
          ));
        }
        makeArc(pts, 0.28, 0.18);
      }
      this._arenaNeedles(new THREE.Vector3(cx + facing * 1.0, cy, cz), pal, 12, { dirX: facing, speed: 9.0 });
    } else if (shape === "spin") {
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const a = t * Math.PI * 1.85 * facing;
        pts.push(new THREE.Vector3(
          cx + Math.cos(a) * R * 1.05,
          cy + 0.15 + Math.sin(t * Math.PI) * 0.24,
          cz + Math.sin(a) * R * 0.65,
        ));
      }
      makeArc(pts, 0.38, 0.26);
    } else if (shape === "thrust") {
      const pts = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        pts.push(new THREE.Vector3(
          cx + facing * (-0.2 + t * 2.1 * scale),
          cy + Math.sin(t * Math.PI) * 0.08,
          cz + 0.06,
        ));
      }
      makeArc(pts, 0.26, 0.20);
      this._arenaStar(new THREE.Vector3(cx + facing * 1.55 * scale, cy, cz), pal, 1.8 * scale, 0.18, 4, 0);
    } else if (shape === "backflip" || shape === "evade") {
      const pts = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const a = t * Math.PI * (shape === "backflip" ? 1.45 : 0.85);
        pts.push(new THREE.Vector3(
          cx + facing * (Math.cos(a) * 0.85 * scale),
          cy - 0.15 + Math.sin(a) * (shape === "backflip" ? 1.15 : 0.48) * scale,
          cz - 0.05,
        ));
      }
      makeArc(pts, 0.22, 0.22);
    }
  }

  _spawnSpeedStreaks(origin, dirX, dirY, pal, count = 3, scale = 1.0) {
    const THREE = this.THREE;
    const len = Math.hypot(dirX, dirY) || 1;
    const nx = dirX / len;
    const ny = dirY / len;
    for (let i = 0; i < count; i++) {
      const offY = (i - (count - 1) * 0.5) * 0.34 * scale;
      const pts = [];
      const streakLen = (1.15 + (i % 2) * 0.45) * scale;
      for (let s = 0; s <= 5; s++) {
        const t = s / 5;
        pts.push(new THREE.Vector3(
          origin.x - nx * t * streakLen,
          origin.y + offY - ny * t * streakLen * 0.6,
          origin.z - 0.05 + (i - 1) * 0.06,
        ));
      }
      const mat = createRibbonMaterial(THREE, pal, { boost: (pal.boost || 1.2) * 0.95, style: 1.0 });
      const mesh = new THREE.Mesh(buildRibbonGeometry(THREE, pts, 0.11 * scale), mat);
      this._tuneArenaHdrGain(mesh);
      this._installArenaChromaGuard(mat);
      this._addEffect(mesh, 0.18, (age, d) => {
        const p = age / d;
        mat.uniforms.uTime.value = this.time;
        mat.uniforms.uOpacity.value = Math.pow(1 - p, 1.4) * 0.85;
      });
    }
    this.emitParticles("spark", origin, Math.min(18, count * 5), {
      element: "physical",
      color: pal.core,
      colorB: pal.primary,
      dirX: -nx,
      dirY: -ny * 0.4,
      speedMin: 3.5,
      speedMax: 7.5,
      gravity: 1.2,
      lifeMin: 0.12,
      lifeMax: 0.24,
      scaleMin: 0.7,
      scaleMax: 1.25,
    });
  }

  // ============================================================================
  // PER-FRAME UPDATE
  // ============================================================================
  update(dt) {
    if (!this.vfxEnabled) return;
    this._syncArenaArrows();
    return this._withArenaPalette(() => this._updateInner(dt));
  }

  _updateInner(dt) {
    const scale = this.vfxTimeScale;
    if (!(scale > 0) || scale === 1) {
      this._advance(dt);
      this._syncParticleInstances();
      return;
    }
    // Fast-forward by simulating scale normal frames' worth of VFX time, split into
    // sub-steps no larger than one authored frame step. Particle InstancedMesh matrices
    // and colors are synced ONCE after all sub-steps complete instead of per sub-step.
    const baseDt = Math.min(0.05, Math.max(0.001, dt));
    let remaining = baseDt * scale;
    const stepDt = Math.min(baseDt, 0.05);
    let guard = 0;
    while (remaining > 1e-9 && guard < 64) {
      const chunk = Math.min(stepDt, remaining);
      this._advance(chunk);
      remaining -= chunk;
      guard += 1;
    }
    this._syncParticleInstances();
  }

  _advance(dt) {
    if (this.arenaMode) this._stepArenaLocalArrows(Math.min(0.05, Math.max(0.001, dt)));
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.time += clampedDt;

    // Smooth mood transitions
    this.mood.skyDarken += (this.mood.skyDarkenTarget - this.mood.skyDarken) * Math.min(1, clampedDt * 5.0);
    this.mood.timeSlowTint = Math.max(0, this.mood.timeSlowTint - clampedDt * 2.2);
    this.mood.cameraShake = Math.max(0, this.mood.cameraShake - clampedDt * 1.9);
    this.mood.cameraZoomBias = Math.max(0, this.mood.cameraZoomBias - clampedDt * 0.65);
    this.mood.runePulse = Math.max(0, this.mood.runePulse - clampedDt * 0.7);

    // Update active 3D shader effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.age += clampedDt;
      if (fx.age >= fx.duration) {
        this._disposeEffect(fx);
        this.effects.splice(i, 1);
      } else if (fx.onUpdate) {
        fx.onUpdate(fx.age, fx.duration);
      }
    }

    // Fade out and cleanly dispose weapon ribbon trails after swing completes
    for (const [id, tr] of this.weaponTrails.entries()) {
      const idleAge = this.time - tr.lastUpdate;
      if (tr.mat) {
        tr.mat.uniforms.uTime.value = this.time;
        tr.mat.uniforms.uOpacity.value = idleAge > 0.12 ? Math.max(0, 1 - (idleAge - 0.12) / 0.35) : 1.0;
      }
      if (idleAge > 0.5) {
        if (tr.mesh) {
          this.root.remove(tr.mesh);
          tr.mesh.geometry?.dispose();
          tr.mesh = null;
        }
        tr.mat?.dispose();
        tr.mat = null;
        tr.points.length = 0;
        this.weaponTrails.delete(id);
      }
    }

    // Update pooled dynamic PointLights (with arena-mode total intensity cap to prevent whiteout)
    let totalLightIntensity = 0;
    for (const slot of this.lightPool) {
      if (slot.life > 0) {
        slot.life -= clampedDt;
        const p = Math.max(0, slot.life / slot.maxLife);
        const fl = slot.flicker ? (1 - slot.flicker + Math.sin(this.time * 42 + slot.maxLife * 10) * slot.flicker) : 1;
        slot.light.intensity = slot.baseIntensity * Math.pow(p, 0.85) * fl;
        totalLightIntensity += slot.light.intensity;
      } else {
        slot.light.intensity = 0;
      }
    }
    if (Number.isFinite(this.maxTotalLightIntensity) && totalLightIntensity > this.maxTotalLightIntensity) {
      const scale = this.maxTotalLightIntensity / totalLightIntensity;
      for (const slot of this.lightPool) {
        if (slot.light.intensity > 0) slot.light.intensity *= scale;
      }
    }

    // Simulate particle physics (O(1) swap-and-pop removal)
    const particles = this.particles;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= clampedDt;
      if (p.life <= 0) {
        particles[i] = particles[particles.length - 1];
        particles.pop();
        continue;
      }
      if (p.orbitCenter && p.orbitSwirl) {
        const dx = p.orbitCenter.x - p.x;
        const dy = p.orbitCenter.y - p.y;
        const dz = p.orbitCenter.z - p.z;
        const dist = Math.max(0.25, Math.hypot(dx, dz));
        // Pull inward + tangential swirl
        p.vx += (dx * 3.8 - (dz / dist) * p.orbitSwirl) * clampedDt;
        p.vy += (dy * 2.5 - p.gravity) * clampedDt;
        p.vz += (dz * 3.8 + (dx / dist) * p.orbitSwirl) * clampedDt;
      } else {
        p.vy -= p.gravity * clampedDt;
      }
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.vz *= p.drag;
      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.z = Math.max(p.minZ ?? -3.0, Math.min(p.maxZ ?? 3.0, p.z + p.vz * clampedDt));
      const fy = p.floorY ?? 0.03;
      if (p.y < fy) {
        p.y = fy;
        p.vy = Math.abs(p.vy) * 0.35;
      }
      p.rot += p.rotSpd * clampedDt;
    }
  }

  _syncParticleInstances() {
    let sCount = 0;
    let oCount = 0;
    let dCount = 0;
    const dummy = this._dummy;
    const tmpCol = this._tmpColor;
    const dirVec = this._dirVec;
    const zAxis = this._zAxis;
    const particles = this.particles;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const lifeRatio = p.life / p.maxLife;
      const sc = p.scale * Math.min(1, lifeRatio * 2.2);
      dummy.position.set(p.x, p.y, p.z);

      if (p.kind === "spark" && sCount < 550) {
        dirVec.set(p.vx, p.vy, p.vz);
        const spd = dirVec.length();
        if (spd > 0.01) {
          dirVec.divideScalar(spd);
          dummy.quaternion.setFromUnitVectors(zAxis, dirVec);
        }
        dummy.scale.set(sc * 0.85, sc * 0.85, sc * Math.max(0.7, Math.min(3.5, spd * 0.45)));
        dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(sCount, dummy.matrix);
        tmpCol.setRGB(p.r * lifeRatio, p.g * lifeRatio, p.b * lifeRatio);
        this.sparkMesh.setColorAt(sCount, tmpCol);
        sCount++;
      } else if (p.kind === "orb" && oCount < 450) {
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        this.orbMesh.setMatrixAt(oCount, dummy.matrix);
        tmpCol.setRGB(p.r * lifeRatio, p.g * lifeRatio, p.b * lifeRatio);
        this.orbMesh.setColorAt(oCount, tmpCol);
        oCount++;
      } else if (p.kind === "shard" && dCount < 220) {
        dummy.rotation.set(p.rot, p.rot * 0.7, p.rot * 0.4);
        dummy.scale.set(sc, sc * 1.4, sc * 0.5);
        dummy.updateMatrix();
        this.shardMesh.setMatrixAt(dCount, dummy.matrix);
        tmpCol.setRGB(p.r, p.g, p.b);
        this.shardMesh.setColorAt(dCount, tmpCol);
        dCount++;
      }
    }

    this.sparkMesh.count = sCount;
    this.orbMesh.count = oCount;
    this.shardMesh.count = dCount;
    if (sCount > 0) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }
    if (oCount > 0) {
      this.orbMesh.instanceMatrix.needsUpdate = true;
      if (this.orbMesh.instanceColor) this.orbMesh.instanceColor.needsUpdate = true;
    }
    if (dCount > 0) {
      this.shardMesh.instanceMatrix.needsUpdate = true;
      if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    if (this._unsub) this._unsub();
    this.clear();
    this.sparkMesh.geometry.dispose();
    this.sparkMesh.material.dispose();
    this.orbMesh.geometry.dispose();
    this.orbMesh.material.dispose();
    this.shardMesh.geometry.dispose();
    this.shardMesh.material.dispose();
    this.scene.remove(this.root);
  }
}
