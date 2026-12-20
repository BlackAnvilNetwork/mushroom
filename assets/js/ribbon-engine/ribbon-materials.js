/**
 * Shared Organic & Storybook Fantasy PBR Material Library
 * for the 3D Volumetric SVG-Ribbon Mushroom Adventurer Engine.
 *
 * Calibrated for warm, velvety organic mushroom anatomy (soft scarlet-coral cap,
 * creamy ivory stem, honey-warm underside gills, glossy expressive eyes, rosy
 * peach cheeks) paired with cozy storybook adventurer gear (warm saddle leather,
 * forest-emerald cloth, brushed antique brass, carved oak, silvery blade steel).
 */

export const MATERIAL_PRESETS = {
  // Organic mushroom creature anatomy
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

  // Storybook fantasy adventurer equipment materials
  leatherWarm: { color: 0x8d5734, roughness: 0.68, metalness: 0.04, emissive: 0x211108, emissiveIntensity: 0.08 },
  leatherDark: { color: 0x5d3820, roughness: 0.72, metalness: 0.05, emissive: 0x160c05, emissiveIntensity: 0.06 },
  tunicForest: { color: 0x2f7556, roughness: 0.76, metalness: 0.03, emissive: 0x0d261b, emissiveIntensity: 0.12 },
  capeFabric: { color: 0x26694d, roughness: 0.78, metalness: 0.02, emissive: 0x0b2419, emissiveIntensity: 0.14 },
  canvasSage: { color: 0xc2b89a, roughness: 0.82, metalness: 0.0, emissive: 0x262218, emissiveIntensity: 0.08 },
  brassGold: { color: 0xe6b64c, roughness: 0.28, metalness: 0.78, emissive: 0x422d08, emissiveIntensity: 0.18 },
  goggleGlass: { color: 0x5de0e6, roughness: 0.12, metalness: 0.25, emissive: 0x28b8c8, emissiveIntensity: 0.78 },
  woodOak: { color: 0x7b4f2e, roughness: 0.72, metalness: 0.03, emissive: 0x1c1008, emissiveIntensity: 0.07 },
  bladeSilver: { color: 0xe3ecf5, roughness: 0.20, metalness: 0.86, emissive: 0x24303e, emissiveIntensity: 0.16 },
  sporeGlow: { color: 0x67f2b8, roughness: 0.16, metalness: 0.1, emissive: 0x3ce69c, emissiveIntensity: 1.05 },
  lanternAmber: { color: 0xffcf66, roughness: 0.18, metalness: 0.1, emissive: 0xf7a828, emissiveIntensity: 1.1 },
  haloGold: { color: 0xfce078, roughness: 0.16, metalness: 0.62, emissive: 0xf2b738, emissiveIntensity: 1.12 },

  // Backwards-compatible aliases
  darkCore: { color: 0xecd8bc, roughness: 0.74, metalness: 0.0 },
  eyeGlow: { color: 0x67f2b8, roughness: 0.16, metalness: 0.1, emissive: 0x3ce69c, emissiveIntensity: 0.95 },
  browDark: { color: 0x4b3328, roughness: 0.62, metalness: 0.02 },
  steelPlate: { color: 0x8d5734, roughness: 0.68, metalness: 0.04 },
  darkSteel: { color: 0x5d3820, roughness: 0.72, metalness: 0.05 },
  goldTrim: { color: 0xe6b64c, roughness: 0.28, metalness: 0.78, emissive: 0x422d08, emissiveIntensity: 0.18 },
  energyCyan: { color: 0x67f2b8, roughness: 0.16, metalness: 0.1, emissive: 0x3ce69c, emissiveIntensity: 1.0 },
  leather: { color: 0x8d5734, roughness: 0.68, metalness: 0.04 },
  woodStaff: { color: 0x7b4f2e, roughness: 0.72, metalness: 0.03 },
  bladeEdge: { color: 0xe3ecf5, roughness: 0.20, metalness: 0.86 },
  packAccent: { color: 0xffcf66, roughness: 0.2, metalness: 0.1, emissive: 0xf7a828, emissiveIntensity: 0.8 },
};

/**
 * Create a cached material library bound to a Three.js module instance.
 * Optional paletteOverrides allows tinting/recoloring without rebuilding geometry.
 */
export function createMaterialLibrary(THREE, paletteOverrides = {}) {
  const cache = new Map();

  function get(key) {
    if (cache.has(key)) return cache.get(key);
    const base = MATERIAL_PRESETS[key] || MATERIAL_PRESETS.stemSkin;
    const override = paletteOverrides[key] || {};
    const cfg = { ...base, ...override };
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
