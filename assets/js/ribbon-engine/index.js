/**
 * 3D Volumetric SVG-Ribbon Character Engine — Public API
 */

export {
  parseSvgPath,
  sampleSvgPath2D,
  buildCrossSectionRing,
  buildRibbonBufferGeometry,
  buildLatheRibbonStrip,
  buildContinuousCapeGeometry,
  buildRibbonMesh,
  getGeometryCacheStats,
  clearGeometryCache,
} from "./ribbon-geometry.js";

export { MATERIAL_PRESETS, createMaterialLibrary, getExpressionTexture, EXPRESSION_TEXTURE_NAMES } from "./ribbon-materials.js";

export {
  CHARACTER_HEIGHT,
  BALL_COVER_SPECS,
  BODY_CONFIGS,
  SOCKET_NAMES,
  getAnatomicalRibbonDefs,
  createRibbonCharacterRig,
  EXPRESSIONS,
} from "./ribbon-skeleton.js";

export {
  LOADOUT_PRESETS,
  EQUIPMENT_TABLE,
  EQUIPMENT_BY_ID,
  EQUIPMENT_CATALOG,
  EQUIPMENT_IDS,
  buildEquipmentPartGroup,
  createEquipmentManager,
} from "./ribbon-equipment.js";

export { createRibbonAnimator, ANIMATION_STATES } from "./ribbon-animator.js";

export { optimizeRigForArena, mergeStaticBoneMeshes, createRigDrawBatch, createArenaDrawBatcher } from "./ribbon-merge.js";

import { createMaterialLibrary } from "./ribbon-materials.js";
import { createRibbonCharacterRig } from "./ribbon-skeleton.js";
import { createEquipmentManager } from "./ribbon-equipment.js";
import { createRibbonAnimator } from "./ribbon-animator.js";

/**
 * Convenience factory creating a complete, independent 3D Volumetric Ribbon
 * Mushroom Character instance (rig + equipment manager + explicit animator),
 * sharing cached BufferGeometry across all simultaneous instances.
 */
export function createRibbonCharacterInstance(THREE, options = {}) {
  const ownsMaterials = !options.materialLibrary;
  const materialLibrary = options.materialLibrary || createMaterialLibrary(THREE, options.palette || {});
  const rig = createRibbonCharacterRig(THREE, materialLibrary, {
    name: options.name || "RibbonMushroomCharacter",
    bodyConfig: options.bodyConfig || "standard",
  });
  const equipment = createEquipmentManager(THREE, rig, materialLibrary);
  const animator = createRibbonAnimator(THREE, rig, equipment, materialLibrary);

  if (options.initialEquip === "all") {
    equipment.equipAll(options.weapon || "sword");
  } else if (Array.isArray(options.initialEquip)) {
    for (const id of options.initialEquip) equipment.equip(id);
  }
  if (options.initialAnimation) {
    animator.setAnimation(options.initialAnimation);
  }
  animator.update(0.016);

  return {
    root: rig.root,
    rig,
    equipment,
    animator,
    materialLibrary,
    dispose() {
      animator.clearWorldItem();
      if (ownsMaterials) materialLibrary.dispose();
    },
  };
}
