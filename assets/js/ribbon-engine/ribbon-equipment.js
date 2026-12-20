/**
 * Data-Driven Modular 3D Ribbon Equipment Catalog & Runtime Equipment Manager.
 *
 * All 10 independent modular equipment assets are built purely from SVG-path
 * volumetric 3D ribbon definitions (reusing the cached BufferGeometry engine)
 * and attach/detach cleanly to the skeleton's 13 standardized sockets at
 * runtime without rebuilding the character.
 */

import { buildRibbonMesh } from "./ribbon-geometry.js";

/**
 * 10 Modular Equipment Assets:
 *   sword, staff, shield, helmet, chestArmor, shoulderArmor,
 *   boots, backpack, cape, halo
 */
export const EQUIPMENT_CATALOG = {
  sword: {
    id: "sword",
    name: "Ribbon Greatsword",
    category: "weapon",
    slotGroup: "mainHandWeapon",
    sockets: ["rightHand"],
    parts: [
      {
        socket: "rightHand",
        offset: { position: [-0.01, 0, 0.02], rotation: [0.92, 0.08, -0.14] },
        ribbons: [
          {
            id: "sword-hilt",
            kind: "sweep",
            path: "M 0 -0.14 L 0 0.06",
            width: 0.028,
            thickness: 0.026,
            crossSection: "tubular",
            curvature: 0,
            depth: 0,
            segments: 8,
            material: "leather",
            parentSegment: "rightHand",
          },
          {
            id: "sword-pommel",
            kind: "lathe",
            path: "M 0.012 -0.17 Q 0.032 -0.15 0.018 -0.13",
            width: 0.03,
            thickness: 0.018,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 16,
            material: "goldTrim",
            parentSegment: "rightHand",
          },
          {
            id: "sword-crossguard",
            kind: "sweep",
            path: "M -0.13 0.07 Q 0 0.045 0.13 0.07",
            width: [0.022, 0.036, 0.022],
            thickness: 0.024,
            crossSection: "beveled",
            curvature: 0.15,
            depth: 0,
            segments: 12,
            material: "goldTrim",
            parentSegment: "rightHand",
          },
          {
            id: "sword-blade-core",
            kind: "sweep",
            path: "M 0 0.06 C 0 0.28 0.015 0.56 0 0.82",
            width: [0.076, 0.064, 0.008],
            thickness: [0.024, 0.018, 0.006],
            crossSection: "lenticular",
            curvature: 0.05,
            depth: 0,
            segments: 16,
            material: "bladeEdge",
            parentSegment: "rightHand",
          },
          {
            id: "sword-fuller-ribbon",
            kind: "sweep",
            path: "M 0 0.10 L 0 0.62",
            width: [0.024, 0.018, 0.006],
            thickness: 0.028,
            crossSection: "beveled",
            curvature: 0,
            depth: 0,
            segments: 10,
            material: "energyCyan",
            parentSegment: "rightHand",
          },
        ],
      },
    ],
  },

  staff: {
    id: "staff",
    name: "Mycelium Arc Staff",
    category: "weapon",
    slotGroup: "mainHandWeapon",
    sockets: ["rightHand"],
    parts: [
      {
        socket: "rightHand",
        offset: { position: [0, 0, 0], rotation: [0.22, 0, 0] },
        ribbons: [
          {
            id: "staff-shaft",
            kind: "sweep",
            path: "M 0 -0.58 C 0.018 -0.15 -0.018 0.35 0 0.86",
            width: [0.026, 0.032, 0.036],
            thickness: [0.026, 0.032, 0.036],
            crossSection: "tubular",
            curvature: 0,
            depth: 0,
            twist: Math.PI * 1.5,
            segments: 20,
            material: "woodStaff",
            parentSegment: "rightHand",
          },
          {
            id: "staff-wrap-ribbon",
            kind: "sweep",
            path: "M 0 -0.14 L 0 0.14",
            width: 0.044,
            thickness: 0.042,
            crossSection: "beveled",
            curvature: 0,
            depth: 0,
            twist: Math.PI * 2,
            segments: 12,
            material: "goldTrim",
            parentSegment: "rightHand",
          },
          {
            id: "staff-finial-arc-a",
            kind: "sweep",
            path: "M 0 0.82 C -0.14 0.92 -0.12 1.12 0 1.18 C 0.12 1.12 0.14 0.92 0 0.82",
            width: [0.022, 0.030, 0.022],
            thickness: 0.018,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0,
            segments: 20,
            material: "goldTrim",
            parentSegment: "rightHand",
          },
          {
            id: "staff-finial-energy",
            kind: "lathe",
            path: "M 0.042 0.96 Q 0.068 1.00 0.042 1.04",
            width: 0.03,
            thickness: 0.024,
            crossSection: "lenticular",
            segments: 5,
            radialSegments: 20,
            material: "energyCyan",
            parentSegment: "rightHand",
          },
        ],
      },
    ],
  },

  shield: {
    id: "shield",
    name: "Aegis Ribbon Shield",
    category: "offhand",
    slotGroup: "offHand",
    sockets: ["leftHand"],
    parts: [
      {
        socket: "leftHand",
        offset: { position: [0.065, 0.02, 0.055], rotation: [0, Math.PI * 0.44, 0] },
        ribbons: [
          {
            id: "shield-shell-center",
            kind: "sweep",
            path: "M 0 -0.24 C 0 -0.06 0 0.12 0 0.25",
            width: [0.08, 0.26, 0.20],
            thickness: 0.026,
            crossSection: "curved-shell",
            curvature: 0.28,
            depth: 0.02,
            depthProfile: [-0.015, 0.028, -0.01],
            segments: 14,
            material: "steelPlate",
            parentSegment: "leftHand",
          },
          {
            id: "shield-trim-left",
            kind: "sweep",
            path: "M -0.03 -0.24 C -0.13 -0.08 -0.15 0.10 -0.11 0.25",
            width: 0.032,
            thickness: 0.022,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0.028,
            depthProfile: [-0.012, 0.02, -0.008],
            segments: 14,
            material: "goldTrim",
            parentSegment: "leftHand",
          },
          {
            id: "shield-trim-right",
            kind: "sweep",
            path: "M 0.03 -0.24 C 0.13 -0.08 0.15 0.10 0.11 0.25",
            width: 0.032,
            thickness: 0.022,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0.028,
            depthProfile: [-0.012, 0.02, -0.008],
            segments: 14,
            material: "goldTrim",
            parentSegment: "leftHand",
          },
          {
            id: "shield-crest-core",
            kind: "sweep",
            path: "M 0 -0.12 L 0 0.14",
            width: [0.024, 0.056, 0.024],
            thickness: 0.022,
            crossSection: "lenticular",
            curvature: 0.15,
            depth: 0.062,
            segments: 10,
            material: "energyCyan",
            parentSegment: "leftHand",
          },
        ],
      },
    ],
  },

  helmet: {
    id: "helmet",
    name: "Vanguard Visor Helm",
    category: "armor",
    slotGroup: "headArmor",
    sockets: ["head"],
    parts: [
      {
        socket: "head",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "helm-brim-guard",
            kind: "lathe",
            path: "M 0.44 0.00 Q 0.46 0.05 0.42 0.11",
            width: 0.06,
            thickness: 0.026,
            crossSection: "beveled",
            startAngle: Math.PI * 0.08,
            endAngle: Math.PI * 0.92,
            segments: 5,
            radialSegments: 24,
            material: "steelPlate",
            parentSegment: "head",
          },
          {
            id: "helm-crown-crest",
            kind: "sweep",
            path: "M 0.43 0.06 C 0.38 0.24 0.22 0.39 0 0.42 C -0.22 0.39 -0.38 0.24 -0.43 0.06",
            width: [0.042, 0.072, 0.042],
            thickness: 0.028,
            crossSection: "beveled",
            curvature: 0.22,
            depth: 0,
            plane: "yz",
            segments: 20,
            material: "goldTrim",
            parentSegment: "head",
          },
          {
            id: "helm-visor-band",
            kind: "lathe",
            path: "M 0.175 -0.075 Q 0.185 -0.045 0.175 -0.015",
            width: 0.04,
            thickness: 0.018,
            crossSection: "curved-shell",
            startAngle: Math.PI * 0.22,
            endAngle: Math.PI * 0.78,
            segments: 4,
            radialSegments: 18,
            material: "darkSteel",
            parentSegment: "head",
          },
        ],
      },
    ],
  },

  chestArmor: {
    id: "chestArmor",
    name: "Layered Ribbon Cuirass",
    category: "armor",
    slotGroup: "chestArmor",
    sockets: ["chest"],
    parts: [
      {
        socket: "chest",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "cuirass-upper-plate",
            kind: "lathe",
            path: "M 0.212 0.01 Q 0.232 0.075 0.222 0.135",
            width: 0.06,
            thickness: 0.028,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 26,
            radiusScaleX: 1.12,
            radiusScaleZ: 0.88,
            material: "steelPlate",
            parentSegment: "chest",
          },
          {
            id: "cuirass-lower-plate",
            kind: "lathe",
            path: "M 0.172 -0.14 Q 0.196 -0.07 0.210 -0.005",
            width: 0.06,
            thickness: 0.025,
            crossSection: "curved-shell",
            segments: 5,
            radialSegments: 24,
            radiusScaleX: 1.09,
            radiusScaleZ: 0.86,
            material: "darkSteel",
            parentSegment: "chest",
          },
          {
            id: "cuirass-gorget-trim",
            kind: "lathe",
            path: "M 0.215 0.13 Q 0.192 0.175 0.155 0.20",
            width: 0.04,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 24,
            radiusScaleX: 1.1,
            radiusScaleZ: 0.86,
            material: "goldTrim",
            parentSegment: "chest",
          },
          {
            id: "cuirass-core-emblem",
            kind: "sweep",
            path: "M 0 -0.08 L 0 0.12",
            width: [0.036, 0.074, 0.046],
            thickness: 0.022,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0.205,
            segments: 10,
            material: "energyCyan",
            parentSegment: "chest",
          },
        ],
      },
    ],
  },

  shoulderArmor: {
    id: "shoulderArmor",
    name: "Tiered Ribbon Pauldrons",
    category: "armor",
    slotGroup: "shoulderArmor",
    sockets: ["leftShoulder", "rightShoulder"],
    parts: [
      {
        socket: "leftShoulder",
        offset: { position: [0.025, 0.02, 0], rotation: [0, 0, -0.22] },
        ribbons: [
          {
            id: "pauldron-left-tier1",
            kind: "lathe",
            path: "M 0.095 0.04 Q 0.135 0.015 0.125 -0.045",
            width: 0.05,
            thickness: 0.024,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.65,
            endAngle: Math.PI * 0.65,
            segments: 5,
            radialSegments: 18,
            material: "steelPlate",
            parentSegment: "leftShoulder",
          },
          {
            id: "pauldron-left-tier2",
            kind: "lathe",
            path: "M 0.118 -0.035 Q 0.138 -0.075 0.118 -0.115",
            width: 0.05,
            thickness: 0.022,
            crossSection: "curved-shell",
            startAngle: -Math.PI * 0.58,
            endAngle: Math.PI * 0.58,
            segments: 5,
            radialSegments: 16,
            material: "darkSteel",
            parentSegment: "leftShoulder",
          },
          {
            id: "pauldron-left-trim",
            kind: "sweep",
            path: "M -0.08 0.02 Q 0 0.06 0.08 0.02",
            width: 0.026,
            thickness: 0.020,
            crossSection: "beveled",
            curvature: 0.25,
            depth: 0.112,
            plane: "yz",
            segments: 10,
            material: "goldTrim",
            parentSegment: "leftShoulder",
          },
        ],
      },
      {
        socket: "rightShoulder",
        offset: { position: [-0.025, 0.02, 0], rotation: [0, Math.PI, 0.22] },
        ribbons: [
          {
            id: "pauldron-right-tier1",
            kind: "lathe",
            path: "M 0.095 0.04 Q 0.135 0.015 0.125 -0.045",
            width: 0.05,
            thickness: 0.024,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.65,
            endAngle: Math.PI * 0.65,
            segments: 5,
            radialSegments: 18,
            material: "steelPlate",
            parentSegment: "rightShoulder",
          },
          {
            id: "pauldron-right-tier2",
            kind: "lathe",
            path: "M 0.118 -0.035 Q 0.138 -0.075 0.118 -0.115",
            width: 0.05,
            thickness: 0.022,
            crossSection: "curved-shell",
            startAngle: -Math.PI * 0.58,
            endAngle: Math.PI * 0.58,
            segments: 5,
            radialSegments: 16,
            material: "darkSteel",
            parentSegment: "rightShoulder",
          },
          {
            id: "pauldron-right-trim",
            kind: "sweep",
            path: "M -0.08 0.02 Q 0 0.06 0.08 0.02",
            width: 0.026,
            thickness: 0.020,
            crossSection: "beveled",
            curvature: 0.25,
            depth: 0.112,
            plane: "yz",
            segments: 10,
            material: "goldTrim",
            parentSegment: "rightShoulder",
          },
        ],
      },
    ],
  },

  boots: {
    id: "boots",
    name: "Armored Ribbon Greaves",
    category: "armor",
    slotGroup: "footArmor",
    sockets: ["leftFoot", "rightFoot"],
    parts: [
      {
        socket: "leftFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "boot-left-cuff",
            kind: "lathe",
            path: "M 0.072 0.00 Q 0.080 0.08 0.086 0.155",
            width: 0.05,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 18,
            material: "steelPlate",
            parentSegment: "leftFoot",
          },
          {
            id: "boot-left-toecap",
            kind: "sweep",
            path: "M -0.055 -0.035 C 0.02 -0.005 0.095 -0.04 0.162 -0.085",
            width: [0.104, 0.118, 0.088],
            thickness: 0.028,
            crossSection: "curved-shell",
            curvature: 0.26,
            depth: 0,
            plane: "yz",
            segments: 10,
            material: "darkSteel",
            parentSegment: "leftFoot",
          },
          {
            id: "boot-left-trim",
            kind: "lathe",
            path: "M 0.084 0.135 Q 0.090 0.155 0.086 0.17",
            width: 0.03,
            thickness: 0.018,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 18,
            material: "goldTrim",
            parentSegment: "leftFoot",
          },
        ],
      },
      {
        socket: "rightFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "boot-right-cuff",
            kind: "lathe",
            path: "M 0.072 0.00 Q 0.080 0.08 0.086 0.155",
            width: 0.05,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 18,
            material: "steelPlate",
            parentSegment: "rightFoot",
          },
          {
            id: "boot-right-toecap",
            kind: "sweep",
            path: "M -0.055 -0.035 C 0.02 -0.005 0.095 -0.04 0.162 -0.085",
            width: [0.104, 0.118, 0.088],
            thickness: 0.028,
            crossSection: "curved-shell",
            curvature: 0.26,
            depth: 0,
            plane: "yz",
            segments: 10,
            material: "darkSteel",
            parentSegment: "rightFoot",
          },
          {
            id: "boot-right-trim",
            kind: "lathe",
            path: "M 0.084 0.135 Q 0.090 0.155 0.086 0.17",
            width: 0.03,
            thickness: 0.018,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 18,
            material: "goldTrim",
            parentSegment: "rightFoot",
          },
        ],
      },
    ],
  },

  backpack: {
    id: "backpack",
    name: "Thruster Field Pack",
    category: "accessory",
    slotGroup: "backPack",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, -0.02, -0.08], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "pack-casing-main",
            kind: "sweep",
            path: "M 0 -0.15 C 0 -0.02 0 0.08 0 0.16",
            width: [0.22, 0.26, 0.20],
            thickness: 0.11,
            crossSection: "beveled",
            curvature: -0.15,
            depth: 0,
            segments: 10,
            material: "darkSteel",
            parentSegment: "back",
          },
          {
            id: "pack-thruster-left",
            kind: "lathe",
            path: "M 0.042 -0.17 Q 0.052 -0.02 0.038 0.13",
            width: 0.04,
            thickness: 0.018,
            crossSection: "curved-shell",
            segments: 5,
            radialSegments: 16,
            material: "steelPlate",
            parentSegment: "back",
            attachment: { position: [0.115, 0, -0.02] },
          },
          {
            id: "pack-thruster-right",
            kind: "lathe",
            path: "M 0.042 -0.17 Q 0.052 -0.02 0.038 0.13",
            width: 0.04,
            thickness: 0.018,
            crossSection: "curved-shell",
            segments: 5,
            radialSegments: 16,
            material: "steelPlate",
            parentSegment: "back",
            attachment: { position: [-0.115, 0, -0.02] },
          },
          {
            id: "pack-power-core",
            kind: "sweep",
            path: "M 0 -0.08 L 0 0.10",
            width: 0.052,
            thickness: 0.024,
            crossSection: "lenticular",
            curvature: 0,
            depth: -0.068,
            segments: 8,
            material: "packAccent",
            parentSegment: "back",
          },
        ],
      },
    ],
  },

  cape: {
    id: "cape",
    name: "Flowing Ribbon Cloak",
    category: "accessory",
    slotGroup: "backCape",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, 0.12, -0.035], rotation: [0, 0, 0] },
        animatedTag: "capePivot",
        ribbons: [
          {
            id: "cape-clasp-bar",
            kind: "sweep",
            path: "M -0.22 0.00 Q 0 0.02 0.22 0.00",
            width: 0.034,
            thickness: 0.022,
            crossSection: "beveled",
            curvature: 0.15,
            depth: 0,
            segments: 10,
            material: "goldTrim",
            parentSegment: "back",
          },
          {
            id: "cape-strip-center",
            kind: "sweep",
            path: "M 0 0.00 C 0 -0.28 0 -0.58 0 -0.88",
            width: [0.13, 0.17, 0.21],
            thickness: 0.016,
            crossSection: "curved-shell",
            curvature: -0.15,
            depth: -0.02,
            depthProfile: [0, -0.12, -0.22],
            segments: 16,
            material: "capeFabric",
            parentSegment: "back",
          },
          {
            id: "cape-strip-left",
            kind: "sweep",
            path: "M 0.12 -0.01 C 0.16 -0.26 0.21 -0.56 0.25 -0.84",
            width: [0.09, 0.11, 0.13],
            thickness: 0.015,
            crossSection: "curved-shell",
            curvature: -0.18,
            depth: -0.015,
            depthProfile: [0, -0.10, -0.20],
            segments: 16,
            material: "capeFabric",
            parentSegment: "back",
          },
          {
            id: "cape-strip-right",
            kind: "sweep",
            path: "M -0.12 -0.01 C -0.16 -0.26 -0.21 -0.56 -0.25 -0.84",
            width: [0.09, 0.11, 0.13],
            thickness: 0.015,
            crossSection: "curved-shell",
            curvature: -0.18,
            depth: -0.015,
            depthProfile: [0, -0.10, -0.20],
            segments: 16,
            material: "capeFabric",
            parentSegment: "back",
          },
        ],
      },
    ],
  },

  halo: {
    id: "halo",
    name: "Luminous Ribbon Halo",
    category: "accessory",
    slotGroup: "headHalo",
    sockets: ["head"],
    parts: [
      {
        socket: "head",
        offset: { position: [0, 0.46, -0.02], rotation: [-0.14, 0, 0] },
        animatedTag: "haloPivot",
        ribbons: [
          {
            id: "halo-outer-band",
            kind: "lathe",
            path: "M 0.23 -0.016 Q 0.255 0.00 0.23 0.016",
            width: 0.036,
            thickness: 0.020,
            crossSection: "beveled",
            waveAmp: 0.012,
            waveFreq: 3,
            wavePhase: 0,
            segments: 4,
            radialSegments: 32,
            material: "haloGold",
            parentSegment: "head",
          },
          {
            id: "halo-inner-braid",
            kind: "lathe",
            path: "M 0.185 -0.010 Q 0.198 0.00 0.185 0.010",
            width: 0.024,
            thickness: 0.014,
            crossSection: "lenticular",
            waveAmp: 0.016,
            waveFreq: 3,
            wavePhase: Math.PI,
            segments: 4,
            radialSegments: 28,
            material: "energyCyan",
            parentSegment: "head",
          },
        ],
      },
    ],
  },
};

export const EQUIPMENT_IDS = Object.keys(EQUIPMENT_CATALOG);

/**
 * Build a standalone THREE.Group for a single part of an equipment item.
 * Can be attached to a character socket OR placed in the 3D world (e.g., pickup pedestal).
 */
export function buildEquipmentPartGroup(THREE, itemId, partIndex, materialLibrary) {
  const def = EQUIPMENT_CATALOG[itemId];
  if (!def) throw new Error(`Unknown equipment item: ${itemId}`);
  const part = def.parts[partIndex];
  const group = new THREE.Group();
  group.name = `equip_${itemId}_${part.socket}`;
  group.userData = {
    itemId,
    socket: part.socket,
    animatedTag: part.animatedTag || null,
  };

  if (part.offset?.position) {
    group.position.set(...part.offset.position);
  }
  if (part.offset?.rotation) {
    group.rotation.set(...part.offset.rotation);
  }

  for (const rDef of part.ribbons) {
    const mesh = buildRibbonMesh(THREE, rDef, materialLibrary);
    group.add(mesh);
  }
  return group;
}

/**
 * Runtime Equipment Manager attached to a Ribbon Character Rig.
 * Attaches, detaches, and swaps modular 3D equipment cleanly on sockets
 * without rebuilding the character or resetting animation state.
 */
export function createEquipmentManager(THREE, rig, materialLibrary) {
  const equipped = new Map(); // itemId -> { def, nodes: [{ socket, group }] }

  function unequip(itemId) {
    const entry = equipped.get(itemId);
    if (!entry) return false;
    for (const { socket, group } of entry.nodes) {
      const sockObj = rig.sockets[socket];
      if (sockObj && group.parent === sockObj) {
        sockObj.remove(group);
      } else if (group.parent) {
        group.parent.remove(group);
      }
    }
    equipped.delete(itemId);
    return true;
  }

  function equip(itemId, externalNode = null) {
    const def = EQUIPMENT_CATALOG[itemId];
    if (!def) return false;

    // Replace any existing item occupying the same exclusive slotGroup
    for (const [otherId, otherEntry] of [...equipped.entries()]) {
      if (otherEntry.def.slotGroup === def.slotGroup) {
        unequip(otherId);
      }
    }

    const nodes = [];
    for (let i = 0; i < def.parts.length; i++) {
      const part = def.parts[i];
      const sockObj = rig.sockets[part.socket];
      if (!sockObj) {
        throw new Error(`Socket '${part.socket}' missing on character rig`);
      }
      const group =
        i === 0 && externalNode
          ? externalNode
          : buildEquipmentPartGroup(THREE, itemId, i, materialLibrary);

      // Enforce deterministic socket attachment transform
      if (part.offset?.position) group.position.set(...part.offset.position);
      else group.position.set(0, 0, 0);
      if (part.offset?.rotation) group.rotation.set(...part.offset.rotation);
      else group.rotation.set(0, 0, 0);
      group.scale.set(1, 1, 1);

      if (group.parent) group.parent.remove(group);
      sockObj.add(group);
      nodes.push({ socket: part.socket, group });
    }

    equipped.set(itemId, { def, nodes });
    return true;
  }

  function unequipAll() {
    for (const itemId of [...equipped.keys()]) {
      unequip(itemId);
    }
  }

  function equipAll(weaponId = "sword") {
    unequipAll();
    const order = [
      weaponId,
      "shield",
      "helmet",
      "chestArmor",
      "shoulderArmor",
      "boots",
      "backpack",
      "cape",
      "halo",
    ];
    for (const id of order) {
      if (EQUIPMENT_CATALOG[id]) equip(id);
    }
  }

  function replaceWeapon(weaponId) {
    if (!weaponId || weaponId === "none") {
      unequip("sword");
      unequip("staff");
      return true;
    }
    return equip(weaponId);
  }

  function replaceArmor(oldItemId, newItemId) {
    if (oldItemId) unequip(oldItemId);
    if (newItemId) return equip(newItemId);
    return true;
  }

  function isEquipped(itemId) {
    return equipped.has(itemId);
  }

  function getEquippedIds() {
    return [...equipped.keys()];
  }

  function getSocketMap() {
    const map = {};
    for (const s of Object.keys(rig.sockets)) map[s] = [];
    for (const [itemId, entry] of equipped.entries()) {
      for (const n of entry.nodes) {
        if (!map[n.socket]) map[n.socket] = [];
        map[n.socket].push(itemId);
      }
    }
    return map;
  }

  function getAnimatedNodes(tag) {
    const out = [];
    for (const entry of equipped.values()) {
      for (const n of entry.nodes) {
        if (n.group.userData?.animatedTag === tag) out.push(n.group);
      }
    }
    return out;
  }

  return {
    equip,
    unequip,
    unequipAll,
    equipAll,
    replaceWeapon,
    replaceArmor,
    isEquipped,
    getEquippedIds,
    getSocketMap,
    getAnimatedNodes,
  };
}
