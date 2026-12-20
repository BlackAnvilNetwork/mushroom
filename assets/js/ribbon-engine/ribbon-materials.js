/**
 * Shared PBR Material Library for the 3D Volumetric Ribbon Character Engine.
 *
 * Uses THREE.MeshStandardMaterial with physically calibrated roughness,
 * metalness, and subtle emissives so sculptural 3D ribbon layers catch key,
 * fill, and rim lighting cleanly in both Dark and Light themes.
 */

export const MATERIAL_PRESETS = {
  // Organic mushroom anatomy
  capPrimary: { color: 0xd94336, roughness: 0.44, metalness: 0.08, emissive: 0x3b0b08, emissiveIntensity: 0.16 },
  capSecondary: { color: 0xb72d24, roughness: 0.48, metalness: 0.1, emissive: 0x2a0806, emissiveIntensity: 0.12 },
  capSpot: { color: 0xf7ecd8, roughness: 0.52, metalness: 0.04, emissive: 0x3a3226, emissiveIntensity: 0.12 },
  capGill: { color: 0xf0d6a7, roughness: 0.58, metalness: 0.05, emissive: 0x6b4b1e, emissiveIntensity: 0.22 },
  stemSkin: { color: 0xe8dcc7, roughness: 0.56, metalness: 0.04, emissive: 0x1e1912, emissiveIntensity: 0.08 },
  stemShade: { color: 0xcab99c, roughness: 0.62, metalness: 0.05, emissive: 0x15110c, emissiveIntensity: 0.06 },
  darkCore: { color: 0x24312d, roughness: 0.66, metalness: 0.18, emissive: 0x0a1412, emissiveIntensity: 0.1 },
  eyeGlow: { color: 0x5ce09e, roughness: 0.18, metalness: 0.1, emissive: 0x38d88a, emissiveIntensity: 0.95 },
  browDark: { color: 0x1d2522, roughness: 0.55, metalness: 0.15 },

  // Modular equipment PBR materials
  steelPlate: { color: 0x9aa8b6, roughness: 0.28, metalness: 0.78, emissive: 0x101822, emissiveIntensity: 0.12 },
  darkSteel: { color: 0x455361, roughness: 0.36, metalness: 0.74, emissive: 0x0b1016, emissiveIntensity: 0.1 },
  goldTrim: { color: 0xe8b84b, roughness: 0.26, metalness: 0.84, emissive: 0x3c2908, emissiveIntensity: 0.18 },
  energyCyan: { color: 0x38bdf8, roughness: 0.18, metalness: 0.2, emissive: 0x22a8e8, emissiveIntensity: 1.05 },
  haloGold: { color: 0xfad46b, roughness: 0.16, metalness: 0.65, emissive: 0xf0b232, emissiveIntensity: 1.15 },
  capeFabric: { color: 0x2c6b53, roughness: 0.76, metalness: 0.05, emissive: 0x0b2219, emissiveIntensity: 0.14 },
  leather: { color: 0x6b472b, roughness: 0.72, metalness: 0.08, emissive: 0x170e07, emissiveIntensity: 0.06 },
  woodStaff: { color: 0x7c5334, roughness: 0.68, metalness: 0.06, emissive: 0x1b1008, emissiveIntensity: 0.06 },
  bladeEdge: { color: 0xdce6f0, roughness: 0.18, metalness: 0.9, emissive: 0x1e2c3a, emissiveIntensity: 0.16 },
  packAccent: { color: 0xf97316, roughness: 0.32, metalness: 0.35, emissive: 0xb84708, emissiveIntensity: 0.45 },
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
      roughness: cfg.roughness ?? 0.5,
      metalness: cfg.metalness ?? 0.15,
      emissive: cfg.emissive ?? 0x000000,
      emissiveIntensity: cfg.emissiveIntensity ?? 0,
      side: cfg.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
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
