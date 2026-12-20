/**
 * Storybook Fantasy Adventurer Modular 3D Ribbon Equipment Catalog
 * & Runtime Equipment Manager.
 *
 * All 10 independent modular equipment assets are built purely from SVG-path
 * volumetric 3D ribbon definitions, tailored to the chibi mushroom adventurer
 * proportions, and attach/detach cleanly on the 13 standardized sockets at
 * runtime without rebuilding the character.
 */

import { buildRibbonMesh } from "./ribbon-geometry.js";

export const EQUIPMENT_CATALOG = {
  // 1. Charming stout chibi broadsword / leaf-blade
  sword: {
    id: "sword",
    name: "Leaf-Blade Broadsword",
    category: "weapon",
    slotGroup: "mainHandWeapon",
    sockets: ["rightHand"],
    parts: [
      {
        socket: "rightHand",
        offset: { position: [-0.01, -0.01, 0.02], rotation: [1.05, 0.12, -0.18] },
        ribbons: [
          {
            id: "sword-hilt",
            kind: "sweep",
            path: "M 0 -0.11 L 0 0.05",
            width: 0.030,
            thickness: 0.028,
            crossSection: "tubular",
            curvature: 0,
            depth: 0,
            segments: 8,
            material: "leatherWarm",
            parentSegment: "rightHand",
          },
          {
            id: "sword-pommel",
            kind: "lathe",
            path: "M 0.012 -0.14 Q 0.036 -0.12 0.018 -0.10",
            width: 0.03,
            thickness: 0.020,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 16,
            material: "brassGold",
            parentSegment: "rightHand",
          },
          {
            id: "sword-crossguard",
            kind: "sweep",
            path: "M -0.11 0.065 Q 0 0.038 0.11 0.065",
            width: [0.022, 0.036, 0.022],
            thickness: 0.026,
            crossSection: "beveled",
            curvature: 0.18,
            depth: 0,
            segments: 12,
            material: "brassGold",
            parentSegment: "rightHand",
          },
          {
            id: "sword-blade-core",
            kind: "sweep",
            path: "M 0 0.05 C 0 0.22 0.012 0.42 0 0.58",
            width: [0.072, 0.092, 0.010],
            thickness: [0.024, 0.020, 0.006],
            crossSection: "lenticular",
            curvature: 0.06,
            depth: 0,
            segments: 14,
            material: "bladeSilver",
            parentSegment: "rightHand",
          },
          {
            id: "sword-rune-strip",
            kind: "sweep",
            path: "M 0 0.09 L 0 0.44",
            width: [0.024, 0.020, 0.006],
            thickness: 0.028,
            crossSection: "beveled",
            curvature: 0,
            depth: 0,
            segments: 10,
            material: "sporeGlow",
            parentSegment: "rightHand",
          },
        ],
      },
    ],
  },

  // 2. Curved oak-wood adventurer staff topped with glowing spore-lantern orb
  staff: {
    id: "staff",
    name: "Spore-Lantern Staff",
    category: "weapon",
    slotGroup: "mainHandWeapon",
    sockets: ["rightHand"],
    parts: [
      {
        socket: "rightHand",
        offset: { position: [-0.01, -0.01, 0.03], rotation: [0.32, 0, -0.08] },
        ribbons: [
          {
            id: "staff-shaft",
            kind: "sweep",
            path: "M 0 -0.34 C 0.022 -0.04 -0.026 0.26 0.01 0.62",
            width: [0.028, 0.034, 0.038],
            thickness: [0.028, 0.034, 0.038],
            crossSection: "tubular",
            curvature: 0,
            depth: 0,
            twist: Math.PI * 1.4,
            segments: 18,
            material: "woodOak",
            parentSegment: "rightHand",
          },
          {
            id: "staff-grip-wrap",
            kind: "sweep",
            path: "M 0 -0.10 L 0 0.10",
            width: 0.044,
            thickness: 0.042,
            crossSection: "beveled",
            curvature: 0,
            depth: 0,
            twist: Math.PI * 1.6,
            segments: 10,
            material: "leatherWarm",
            parentSegment: "rightHand",
          },
          {
            id: "staff-lantern-cradle",
            kind: "sweep",
            path: "M 0.01 0.58 C -0.13 0.68 -0.12 0.88 0.01 0.94 C 0.14 0.88 0.15 0.68 0.01 0.58",
            width: [0.022, 0.030, 0.022],
            thickness: 0.020,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0,
            segments: 20,
            material: "brassGold",
            parentSegment: "rightHand",
          },
          {
            id: "staff-lantern-orb",
            kind: "lathe",
            path: "M 0.008 0.70 Q 0.072 0.76 0.008 0.82",
            width: 0.04,
            thickness: 0.028,
            crossSection: "lenticular",
            segments: 6,
            radialSegments: 20,
            material: "lanternAmber",
            parentSegment: "rightHand",
            attachment: { position: [0.01, 0, 0] },
          },
        ],
      },
    ],
  },

  // 3. Carved oak & brushed-brass rounded leaf/buckler shield with mushroom emblem
  shield: {
    id: "shield",
    name: "Oak & Brass Buckler",
    category: "offhand",
    slotGroup: "offHand",
    sockets: ["leftHand"],
    parts: [
      {
        socket: "leftHand",
        offset: { position: [0.06, 0.02, 0.05], rotation: [0, Math.PI * 0.44, 0] },
        ribbons: [
          {
            id: "shield-wood-body",
            kind: "sweep",
            path: "M 0 -0.19 C 0 -0.04 0 0.08 0 0.20",
            width: [0.09, 0.26, 0.21],
            thickness: 0.028,
            crossSection: "curved-shell",
            curvature: 0.28,
            depth: 0.018,
            depthProfile: [-0.012, 0.026, -0.01],
            segments: 14,
            material: "woodOak",
            parentSegment: "leftHand",
          },
          {
            id: "shield-rim-left",
            kind: "sweep",
            path: "M -0.03 -0.19 C -0.13 -0.06 -0.14 0.08 -0.10 0.20",
            width: 0.030,
            thickness: 0.022,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0.026,
            depthProfile: [-0.01, 0.018, -0.008],
            segments: 12,
            material: "brassGold",
            parentSegment: "leftHand",
          },
          {
            id: "shield-rim-right",
            kind: "sweep",
            path: "M 0.03 -0.19 C 0.13 -0.06 0.14 0.08 0.10 0.20",
            width: 0.030,
            thickness: 0.022,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0.026,
            depthProfile: [-0.01, 0.018, -0.008],
            segments: 12,
            material: "brassGold",
            parentSegment: "leftHand",
          },
          {
            id: "shield-emblem-cap",
            kind: "sweep",
            path: "M -0.055 0.03 Q 0 0.075 0.055 0.03",
            width: [0.022, 0.044, 0.022],
            thickness: 0.020,
            crossSection: "lenticular",
            curvature: 0.22,
            depth: 0.058,
            segments: 8,
            material: "capPrimary",
            parentSegment: "leftHand",
          },
          {
            id: "shield-emblem-stem",
            kind: "sweep",
            path: "M 0 -0.055 L 0 0.025",
            width: 0.030,
            thickness: 0.018,
            crossSection: "beveled",
            curvature: 0.1,
            depth: 0.056,
            segments: 6,
            material: "capSpot",
            parentSegment: "leftHand",
          },
        ],
      },
    ],
  },

  // 4. Explorer Brass Goggles + Leather Cap-Band (celebrates the lush mushroom cap!)
  helmet: {
    id: "helmet",
    name: "Explorer Brass Goggles",
    category: "armor",
    slotGroup: "headArmor",
    sockets: ["head"],
    parts: [
      {
        socket: "head",
        offset: { position: [0, 0.135, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "goggles-leather-strap",
            kind: "lathe",
            path: "M 0.578 0.00 Q 0.595 0.032 0.578 0.064",
            width: 0.05,
            thickness: 0.024,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 32,
            radiusScaleX: 1.03,
            radiusScaleZ: 0.99,
            material: "leatherWarm",
            parentSegment: "head",
          },
          {
            id: "goggles-frame-left",
            kind: "lathe",
            path: "M 0.062 -0.028 Q 0.072 0.0 0.062 0.028",
            width: 0.03,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "brassGold",
            parentSegment: "head",
            attachment: { position: [0.105, 0.038, 0.582], rotation: [Math.PI * 0.42, 0, -0.14] },
          },
          {
            id: "goggles-lens-left",
            kind: "lathe",
            path: "M 0.004 -0.008 Q 0.052 0.005 0.056 -0.008",
            width: 0.02,
            thickness: 0.016,
            crossSection: "lenticular",
            segments: 4,
            radialSegments: 18,
            material: "goggleGlass",
            parentSegment: "head",
            attachment: { position: [0.105, 0.038, 0.594], rotation: [Math.PI * 0.42, 0, -0.14] },
          },
          {
            id: "goggles-frame-right",
            kind: "lathe",
            path: "M 0.062 -0.028 Q 0.072 0.0 0.062 0.028",
            width: 0.03,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "brassGold",
            parentSegment: "head",
            attachment: { position: [-0.105, 0.038, 0.582], rotation: [Math.PI * 0.42, 0, 0.14] },
          },
          {
            id: "goggles-lens-right",
            kind: "lathe",
            path: "M 0.004 -0.008 Q 0.052 0.005 0.056 -0.008",
            width: 0.02,
            thickness: 0.016,
            crossSection: "lenticular",
            segments: 4,
            radialSegments: 18,
            material: "goggleGlass",
            parentSegment: "head",
            attachment: { position: [-0.105, 0.038, 0.594], rotation: [Math.PI * 0.42, 0, 0.14] },
          },
          {
            id: "goggles-bridge",
            kind: "sweep",
            path: "M -0.05 0.038 Q 0 0.052 0.05 0.038",
            width: 0.024,
            thickness: 0.018,
            crossSection: "beveled",
            curvature: 0.15,
            depth: 0.598,
            segments: 8,
            material: "brassGold",
            parentSegment: "head",
          },
        ],
      },
    ],
  },

  // 5. Adventurer Forest-Green Tunic & Leather Belt/Cross-Strap Cuirass
  chestArmor: {
    id: "chestArmor",
    name: "Adventurer Tunic & Belt",
    category: "armor",
    slotGroup: "chestArmor",
    sockets: ["chest"],
    parts: [
      {
        socket: "chest",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "tunic-body-wrap",
            kind: "lathe",
            path: "M 0.258 -0.14 C 0.285 -0.04 0.275 0.08 0.215 0.175",
            width: 0.06,
            thickness: 0.024,
            crossSection: "curved-shell",
            segments: 8,
            radialSegments: 28,
            radiusScaleX: 1.03,
            radiusScaleZ: 0.97,
            material: "tunicForest",
            parentSegment: "chest",
          },
          {
            id: "tunic-leather-belt",
            kind: "lathe",
            path: "M 0.278 -0.085 Q 0.290 -0.055 0.282 -0.025",
            width: 0.05,
            thickness: 0.026,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 26,
            radiusScaleX: 1.03,
            radiusScaleZ: 0.97,
            material: "leatherWarm",
            parentSegment: "chest",
          },
          {
            id: "tunic-brass-buckle",
            kind: "sweep",
            path: "M -0.042 -0.055 L 0.042 -0.055",
            width: 0.062,
            thickness: 0.024,
            crossSection: "beveled",
            curvature: 0.12,
            depth: 0.285,
            segments: 6,
            material: "brassGold",
            parentSegment: "chest",
          },
          {
            id: "tunic-strap-cross",
            kind: "sweep",
            path: "M -0.16 0.15 Q 0 0.05 0.19 -0.055",
            width: 0.036,
            thickness: 0.020,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0.258,
            depthProfile: [-0.04, 0.032, -0.03],
            segments: 12,
            material: "leatherDark",
            parentSegment: "chest",
          },
        ],
      },
    ],
  },

  // 6. Cute Rounded Layered Leather & Brass Leaf Pauldrons
  shoulderArmor: {
    id: "shoulderArmor",
    name: "Leaf-Leather Pauldrons",
    category: "armor",
    slotGroup: "shoulderArmor",
    sockets: ["leftShoulder", "rightShoulder"],
    parts: [
      {
        socket: "leftShoulder",
        offset: { position: [0.02, 0.02, 0], rotation: [0, 0, -0.25] },
        ribbons: [
          {
            id: "pauldron-left-leaf1",
            kind: "lathe",
            path: "M 0.078 0.04 Q 0.118 0.015 0.106 -0.045",
            width: 0.05,
            thickness: 0.022,
            crossSection: "curved-shell",
            startAngle: -Math.PI * 0.65,
            endAngle: Math.PI * 0.65,
            segments: 5,
            radialSegments: 18,
            material: "leatherWarm",
            parentSegment: "leftShoulder",
          },
          {
            id: "pauldron-left-leaf2",
            kind: "lathe",
            path: "M 0.102 -0.03 Q 0.118 -0.065 0.098 -0.098",
            width: 0.05,
            thickness: 0.020,
            crossSection: "curved-shell",
            startAngle: -Math.PI * 0.56,
            endAngle: Math.PI * 0.56,
            segments: 5,
            radialSegments: 16,
            material: "tunicForest",
            parentSegment: "leftShoulder",
          },
          {
            id: "pauldron-left-trim",
            kind: "sweep",
            path: "M -0.065 0.02 Q 0 0.052 0.065 0.02",
            width: 0.024,
            thickness: 0.018,
            crossSection: "beveled",
            curvature: 0.24,
            depth: 0.098,
            plane: "yz",
            segments: 10,
            material: "brassGold",
            parentSegment: "leftShoulder",
          },
        ],
      },
      {
        socket: "rightShoulder",
        offset: { position: [-0.02, 0.02, 0], rotation: [0, Math.PI, 0.25] },
        ribbons: [
          {
            id: "pauldron-right-leaf1",
            kind: "lathe",
            path: "M 0.078 0.04 Q 0.118 0.015 0.106 -0.045",
            width: 0.05,
            thickness: 0.022,
            crossSection: "curved-shell",
            startAngle: -Math.PI * 0.65,
            endAngle: Math.PI * 0.65,
            segments: 5,
            radialSegments: 18,
            material: "leatherWarm",
            parentSegment: "rightShoulder",
          },
          {
            id: "pauldron-right-leaf2",
            kind: "lathe",
            path: "M 0.102 -0.03 Q 0.118 -0.065 0.098 -0.098",
            width: 0.05,
            thickness: 0.020,
            crossSection: "curved-shell",
            startAngle: -Math.PI * 0.56,
            endAngle: Math.PI * 0.56,
            segments: 5,
            radialSegments: 16,
            material: "tunicForest",
            parentSegment: "rightShoulder",
          },
          {
            id: "pauldron-right-trim",
            kind: "sweep",
            path: "M -0.065 0.02 Q 0 0.052 0.065 0.02",
            width: 0.024,
            thickness: 0.018,
            crossSection: "beveled",
            curvature: 0.24,
            depth: 0.098,
            plane: "yz",
            segments: 10,
            material: "brassGold",
            parentSegment: "rightShoulder",
          },
        ],
      },
    ],
  },

  // 7. Chunky Adorable Cuffed Leather Adventurer Boots
  boots: {
    id: "boots",
    name: "Leather Adventurer Boots",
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
            path: "M 0.080 -0.005 Q 0.092 0.035 0.098 0.072",
            width: 0.04,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 20,
            material: "leatherWarm",
            parentSegment: "leftFoot",
          },
          {
            id: "boot-left-toe",
            kind: "sweep",
            path: "M -0.068 -0.014 C 0.02 0.022 0.105 0.002 0.158 -0.042",
            width: [0.114, 0.152, 0.116],
            thickness: 0.046,
            crossSection: "lenticular",
            curvature: 0.26,
            depth: 0,
            plane: "yz",
            segments: 12,
            material: "leatherDark",
            parentSegment: "leftFoot",
          },
          {
            id: "boot-left-buckle",
            kind: "lathe",
            path: "M 0.094 0.052 Q 0.102 0.064 0.096 0.076",
            width: 0.03,
            thickness: 0.016,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 18,
            material: "brassGold",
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
            path: "M 0.080 -0.005 Q 0.092 0.035 0.098 0.072",
            width: 0.04,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 20,
            material: "leatherWarm",
            parentSegment: "rightFoot",
          },
          {
            id: "boot-right-toe",
            kind: "sweep",
            path: "M -0.068 -0.014 C 0.02 0.022 0.105 0.002 0.158 -0.042",
            width: [0.114, 0.152, 0.116],
            thickness: 0.046,
            crossSection: "lenticular",
            curvature: 0.26,
            depth: 0,
            plane: "yz",
            segments: 12,
            material: "leatherDark",
            parentSegment: "rightFoot",
          },
          {
            id: "boot-right-buckle",
            kind: "lathe",
            path: "M 0.094 0.052 Q 0.102 0.064 0.096 0.076",
            width: 0.03,
            thickness: 0.016,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 18,
            material: "brassGold",
            parentSegment: "rightFoot",
          },
        ],
      },
    ],
  },

  // 8. Cozy Forager Leather Rucksack + Rolled Sage-Canvas Bedroll
  backpack: {
    id: "backpack",
    name: "Forager Rucksack",
    category: "accessory",
    slotGroup: "backPack",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, -0.04, -0.09], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "rucksack-body",
            kind: "sweep",
            path: "M 0 -0.14 C 0 -0.02 0 0.08 0 0.14",
            width: [0.22, 0.28, 0.22],
            thickness: 0.13,
            crossSection: "lenticular",
            curvature: -0.14,
            depth: 0,
            segments: 10,
            material: "leatherWarm",
            parentSegment: "back",
          },
          {
            id: "rucksack-flap",
            kind: "sweep",
            path: "M 0 0.01 C 0 0.08 0 0.12 0 0.15",
            width: [0.24, 0.25, 0.21],
            thickness: 0.036,
            crossSection: "curved-shell",
            curvature: -0.2,
            depth: -0.065,
            segments: 8,
            material: "leatherDark",
            parentSegment: "back",
          },
          {
            id: "rucksack-clasp",
            kind: "sweep",
            path: "M 0 -0.02 L 0 0.04",
            width: 0.044,
            thickness: 0.024,
            crossSection: "beveled",
            curvature: 0,
            depth: -0.082,
            segments: 6,
            material: "brassGold",
            parentSegment: "back",
          },
          {
            id: "rucksack-bedroll",
            kind: "sweep",
            path: "M -0.15 0.175 L 0.15 0.175",
            width: 0.086,
            thickness: 0.082,
            crossSection: "tubular",
            curvature: 0,
            depth: -0.015,
            segments: 10,
            material: "canvasSage",
            parentSegment: "back",
          },
        ],
      },
    ],
  },

  // 9. Flowing Forest-Emerald Adventurer Cloak (5 sweeping layered cloth ribbons)
  cape: {
    id: "cape",
    name: "Forest Explorer Cloak",
    category: "accessory",
    slotGroup: "backCape",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, 0.10, -0.01], rotation: [0, 0, 0] },
        animatedTag: "capePivot",
        ribbons: [
          {
            id: "cape-clasp-bar",
            kind: "sweep",
            path: "M -0.20 0.00 Q 0 0.02 0.20 0.00",
            width: 0.032,
            thickness: 0.022,
            crossSection: "beveled",
            curvature: 0.16,
            depth: 0,
            segments: 10,
            material: "brassGold",
            parentSegment: "back",
          },
          {
            id: "cape-strip-center",
            kind: "sweep",
            path: "M 0 0.00 C 0 -0.18 0 -0.36 0 -0.52",
            width: [0.13, 0.18, 0.22],
            thickness: 0.018,
            crossSection: "curved-shell",
            curvature: -0.16,
            depth: -0.025,
            depthProfile: [0, -0.11, -0.20],
            segments: 14,
            material: "capeFabric",
            parentSegment: "back",
          },
          {
            id: "cape-strip-left",
            kind: "sweep",
            path: "M 0.11 -0.01 C 0.15 -0.18 0.20 -0.34 0.24 -0.49",
            width: [0.09, 0.12, 0.14],
            thickness: 0.016,
            crossSection: "curved-shell",
            curvature: -0.18,
            depth: -0.02,
            depthProfile: [0, -0.09, -0.18],
            segments: 14,
            material: "tunicForest",
            parentSegment: "back",
          },
          {
            id: "cape-strip-right",
            kind: "sweep",
            path: "M -0.11 -0.01 C -0.15 -0.18 -0.20 -0.34 -0.24 -0.49",
            width: [0.09, 0.12, 0.14],
            thickness: 0.016,
            crossSection: "curved-shell",
            curvature: -0.18,
            depth: -0.02,
            depthProfile: [0, -0.09, -0.18],
            segments: 14,
            material: "tunicForest",
            parentSegment: "back",
          },
        ],
      },
    ],
  },

  // 10. Luminous Golden Spore-Crown Halo floating above the plush mushroom cap
  halo: {
    id: "halo",
    name: "Spore-Crown Halo",
    category: "accessory",
    slotGroup: "headHalo",
    sockets: ["head"],
    parts: [
      {
        socket: "head",
        offset: { position: [0, 0.62, -0.02], rotation: [-0.14, 0, 0] },
        animatedTag: "haloPivot",
        ribbons: [
          {
            id: "halo-outer-band",
            kind: "lathe",
            path: "M 0.25 -0.016 Q 0.278 0.00 0.25 0.016",
            width: 0.036,
            thickness: 0.022,
            crossSection: "beveled",
            waveAmp: 0.014,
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
            path: "M 0.20 -0.010 Q 0.215 0.00 0.20 0.010",
            width: 0.024,
            thickness: 0.014,
            crossSection: "lenticular",
            waveAmp: 0.018,
            waveFreq: 3,
            wavePhase: Math.PI,
            segments: 4,
            radialSegments: 28,
            material: "sporeGlow",
            parentSegment: "head",
          },
        ],
      },
    ],
  },
};

export const EQUIPMENT_IDS = Object.keys(EQUIPMENT_CATALOG);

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

  if (part.offset?.position) group.position.set(...part.offset.position);
  if (part.offset?.rotation) group.rotation.set(...part.offset.rotation);

  for (const rDef of part.ribbons) {
    const mesh = buildRibbonMesh(THREE, rDef, materialLibrary);
    group.add(mesh);
  }
  return group;
}

export function createEquipmentManager(THREE, rig, materialLibrary) {
  const equipped = new Map();

  function unequip(itemId) {
    const entry = equipped.get(itemId);
    if (!entry) return false;
    for (const { socket, group } of entry.nodes) {
      const sockObj = rig.sockets[socket];
      if (sockObj && group.parent === sockObj) sockObj.remove(group);
      else if (group.parent) group.parent.remove(group);
    }
    equipped.delete(itemId);
    return true;
  }

  function equip(itemId, externalNode = null) {
    const def = EQUIPMENT_CATALOG[itemId];
    if (!def) return false;

    for (const [otherId, otherEntry] of [...equipped.entries()]) {
      if (otherEntry.def.slotGroup === def.slotGroup) {
        unequip(otherId);
      }
    }

    const nodes = [];
    for (let i = 0; i < def.parts.length; i++) {
      const part = def.parts[i];
      const sockObj = rig.sockets[part.socket];
      if (!sockObj) throw new Error(`Socket '${part.socket}' missing on character rig`);

      const group =
        i === 0 && externalNode
          ? externalNode
          : buildEquipmentPartGroup(THREE, itemId, i, materialLibrary);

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
    for (const itemId of [...equipped.keys()]) unequip(itemId);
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
