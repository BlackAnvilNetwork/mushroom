/**
 * AAA Handcrafted Multi-Variant Modular 3D Equipment Catalog & Runtime Manager.
 *
 * 19 handcrafted, exciting, textured fantasy & cyber equipment assets across
 * all 13 standardized attachment sockets — preserving all 10 original item IDs
 * plus rich heroic variants:
 *   Weapons:   sword (Runeblade Greatsword), claymore (Sunforged Claymore),
 *              staff (Spore-Lantern Grand Staff), astralStaff (Astral Crescent Staff)
 *   Shields:   shield (Heraldic Oak & Brass Kite), aegis (Paladin Runic Aegis)
 *   Headgear:  helmet (Master Explorer Goggles), paladinHelm (Paladin Crown-Crest)
 *   Chest:     chestArmor (Ranger Tunic & Baldric), paladinCuirass (Paladin Filigree Cuirass),
 *              cyberExo (Cyber-Exo Conduit Harness)
 *   Shoulders: shoulderArmor (Leaf-Plate Pauldrons), wingedPauldrons (Winged Paladin Pauldrons)
 *   Boots:     boots (Cuffed Ranger Boots), sabatons (Gilded Paladin Sabatons)
 *   Back:      cape (Continuous Pleated Emerald Cape), royalCape (Royal Crimson Mantle),
 *              backpack (Forager Expedition Pack + Camp Lantern)
 *   Halo:      halo (Celestial Filigree Halo)
 */

import { buildRibbonMesh } from "./ribbon-geometry.js";
import { CHARACTER_HEIGHT } from "./ribbon-skeleton.js";

// Step 2 — Cape Proportions & Placement Constants
const CAPE_ATTACH_OFFSET_Y = 0.11;        // back socket world Y = 0.50 -> cape collar world Y = 0.61
const CAPE_ATTACH_OFFSET_Z = -0.066;      // clears upper-back torso/cuirass cleanly (world Z = -0.272)
const CAPE_ATTACH_WORLD_Y = 0.50 + CAPE_ATTACH_OFFSET_Y;
const CAPE_HEM_CLEARANCE_H = 0.04;        // hem ends exactly 0.04H above ground (y = 0.0552)
const CAPE_SHOULDER_WIDTH = 0.42;         // matches upper torso width
const CAPE_HEM_WIDTH_RATIO = 1.2;         // hem width = 1.2x shoulder width (0.504)
const CAPE_HEM_WIDTH = CAPE_SHOULDER_WIDTH * CAPE_HEM_WIDTH_RATIO;
const CAPE_EXACT_LENGTH = CAPE_ATTACH_WORLD_Y - CAPE_HEM_CLEARANCE_H * CHARACTER_HEIGHT;
const CAPE_FLARE_DEG = 3.2;               // strictly <= 5 deg outward flare

export const LOADOUT_PRESETS = {
  rangerHero: {
    id: "rangerHero",
    label: "Ranger Hero",
    items: ["sword", "shield", "helmet", "chestArmor", "shoulderArmor", "boots", "cape", "backpack"],
  },
  paladinChampion: {
    id: "paladinChampion",
    label: "Paladin Champion",
    items: ["claymore", "aegis", "paladinHelm", "paladinCuirass", "wingedPauldrons", "sabatons", "royalCape", "halo"],
  },
  arcaneSage: {
    id: "arcaneSage",
    label: "Arcane Sage",
    items: ["astralStaff", "helmet", "cyberExo", "shoulderArmor", "boots", "royalCape", "halo"],
  },
};

export const EQUIPMENT_CATALOG = {
  // =========================================================================
  // WEAPONS (rightHand) — BIG, BOLD, HEROIC AAA FANTASY SCALE
  // =========================================================================
  sword: {
    id: "sword",
    name: "Runeblade Greatsword",
    category: "weapon",
    slot: "weapon",
    slotGroup: "weapon",
    sockets: ["gripR"],
    parts: [
      {
        socket: "gripR",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Stitched leather-wrapped grip centered at origin y = 0 (-0.10 .. +0.10)
          {
            id: "rb-hilt",
            kind: "sweep",
            path: "M 0 -0.10 L 0 0.10",
            width: 0.036,
            thickness: 0.034,
            crossSection: "tubular",
            twist: Math.PI * 1.2,
            segments: 10,
            material: "leatherDark",
            parentSegment: "gripR",
          },
          // Faceted filigree gold pommel
          {
            id: "rb-pommel",
            kind: "lathe",
            path: "M 0.014 -0.15 Q 0.044 -0.125 0.022 -0.098",
            width: 0.04,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 16,
            material: "filigreeGold",
            parentSegment: "gripR",
          },
          // Sweeping winged filigree-gold crossguard at y = +0.105
          {
            id: "rb-crossguard",
            kind: "sweep",
            path: "M -0.17 0.15 Q -0.08 0.085 0 0.108 Q 0.08 0.085 0.17 0.15",
            width: [0.026, 0.048, 0.054, 0.048, 0.026],
            thickness: 0.032,
            crossSection: "beveled",
            curvature: 0.16,
            segments: 18,
            material: "filigreeGold",
            parentSegment: "gripR",
          },
          // Broad tapered double-edged etched-steel blade pointing strictly along +Y
          {
            id: "rb-blade-steel",
            kind: "sweep",
            path: "M 0 0.115 C 0 0.36 0 0.68 0 0.94",
            width: [0.112, 0.124, 0.090, 0.012],
            thickness: [0.028, 0.024, 0.016, 0.006],
            crossSection: "lenticular",
            curvature: 0.04,
            segments: 18,
            material: "bladeSteel",
            parentSegment: "gripR",
          },
          // Central etched fuller groove
          {
            id: "rb-blade-fuller",
            kind: "sweep",
            path: "M 0 0.14 L 0 0.72",
            width: [0.044, 0.038, 0.014],
            thickness: 0.030,
            crossSection: "beveled",
            segments: 12,
            material: "darkSteel",
            parentSegment: "gripR",
          },
          // Clean, deliberate symmetric emissive rune line down center trim
          {
            id: "rb-rune-vein",
            kind: "sweep",
            path: "M 0 0.16 L 0 0.68",
            width: [0.014, 0.016, 0.006],
            thickness: 0.033,
            crossSection: "beveled",
            segments: 12,
            material: "bladeGlow",
            parentSegment: "gripR",
          },
        ],
      },
    ],
  },

  claymore: {
    id: "claymore",
    name: "Sunforged Ember Claymore",
    category: "weapon",
    slot: "weapon",
    slotGroup: "weapon",
    sockets: ["gripR"],
    parts: [
      {
        socket: "gripR",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Crimson-wrapped long hilt centered at origin y = 0 (-0.11 .. +0.11)
          {
            id: "cm-hilt",
            kind: "sweep",
            path: "M 0 -0.11 L 0 0.11",
            width: 0.038,
            thickness: 0.036,
            crossSection: "tubular",
            twist: Math.PI * 1.4,
            segments: 10,
            material: "clothCrimson",
            parentSegment: "gripR",
          },
          // Horned royal gold pommel
          {
            id: "cm-pommel",
            kind: "sweep",
            path: "M -0.055 -0.155 Q 0 -0.115 0.055 -0.155",
            width: [0.024, 0.044, 0.024],
            thickness: 0.028,
            crossSection: "beveled",
            segments: 10,
            material: "filigreeGold",
            parentSegment: "gripR",
          },
          // Flared solar filigree crossguard at y = +0.115
          {
            id: "cm-guard",
            kind: "sweep",
            path: "M -0.20 0.18 Q -0.09 0.095 0 0.118 Q 0.09 0.095 0.20 0.18",
            width: [0.028, 0.056, 0.062, 0.056, 0.028],
            thickness: 0.034,
            crossSection: "beveled",
            curvature: 0.20,
            segments: 18,
            material: "filigreeGold",
            parentSegment: "gripR",
          },
          // Massive forged steel greatsword blade pointing strictly along +Y
          {
            id: "cm-blade-core",
            kind: "sweep",
            path: "M 0 0.12 C 0 0.40 0 0.72 0 1.00",
            width: [0.128, 0.140, 0.102, 0.014],
            thickness: [0.030, 0.026, 0.018, 0.006],
            crossSection: "lenticular",
            curvature: 0.04,
            segments: 18,
            material: "etchedSteel",
            parentSegment: "gripR",
          },
          // Twin symmetric solar-gold fuller trim lines
          {
            id: "cm-solar-left",
            kind: "sweep",
            path: "M -0.036 0.16 L -0.024 0.80",
            width: [0.014, 0.012, 0.006],
            thickness: 0.032,
            crossSection: "beveled",
            segments: 12,
            material: "emberGlow",
            parentSegment: "gripR",
          },
          {
            id: "cm-solar-right",
            kind: "sweep",
            path: "M 0.036 0.16 L 0.024 0.80",
            width: [0.014, 0.012, 0.006],
            thickness: 0.032,
            crossSection: "beveled",
            segments: 12,
            material: "emberGlow",
            parentSegment: "gripR",
          },
        ],
      },
    ],
  },

  staff: {
    id: "staff",
    name: "Spore-Lantern Grand Staff",
    category: "weapon",
    slotGroup: "mainHandWeapon",
    sockets: ["rightHand"],
    parts: [
      {
        socket: "gripR",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Tall gnarled carved-oak shaft
          {
            id: "st-shaft",
            kind: "sweep",
            path: "M 0 -0.44 C 0.028 -0.08 -0.032 0.34 0.02 0.78 C 0.07 0.92 0.14 1.02 0.02 1.12",
            width: [0.032, 0.040, 0.046, 0.036],
            thickness: [0.032, 0.040, 0.046, 0.036],
            crossSection: "tubular",
            twist: Math.PI * 1.8,
            segments: 24,
            material: "woodOak",
            parentSegment: "rightHand",
          },
          // Brass binding collars along shaft
          {
            id: "st-grip-leather",
            kind: "sweep",
            path: "M 0 -0.12 L 0 0.12",
            width: 0.050,
            thickness: 0.048,
            crossSection: "beveled",
            twist: Math.PI * 1.5,
            segments: 10,
            material: "leatherWarm",
            parentSegment: "rightHand",
          },
          {
            id: "st-brass-collar",
            kind: "lathe",
            path: "M 0.026 0.68 Q 0.048 0.73 0.028 0.78",
            width: 0.04,
            thickness: 0.018,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 16,
            material: "filigreeGold",
            parentSegment: "rightHand",
          },
          // Brass lantern cage cradling the glowing amber crystal
          {
            id: "st-lantern-cage",
            kind: "sweep",
            path: "M 0.02 0.78 C -0.14 0.88 -0.14 1.10 0.02 1.16 C 0.18 1.10 0.18 0.88 0.02 0.78",
            width: [0.022, 0.030, 0.022],
            thickness: 0.020,
            crossSection: "beveled",
            segments: 20,
            material: "filigreeGold",
            parentSegment: "rightHand",
          },
          // Glowing bioluminescent crystal lantern orb
          {
            id: "st-lantern-orb",
            kind: "lathe",
            path: "M 0.008 0.88 Q 0.088 0.96 0.008 1.04",
            width: 0.04,
            thickness: 0.032,
            crossSection: "lenticular",
            segments: 6,
            radialSegments: 20,
            material: "lanternAmber",
            parentSegment: "rightHand",
            attachment: { position: [0.02, 0, 0] },
          },
          // Orbiting arcane spore ring
          {
            id: "st-orbit-ring",
            kind: "lathe",
            path: "M 0.125 -0.008 Q 0.140 0 0.125 0.008",
            width: 0.02,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 24,
            material: "sporeGlow",
            parentSegment: "rightHand",
            attachment: { position: [0.02, 0.96, 0], rotation: [0.45, 0, 0.35] },
          },
        ],
      },
    ],
  },

  astralStaff: {
    id: "astralStaff",
    name: "Astral Crescent Staff",
    category: "weapon",
    slotGroup: "mainHandWeapon",
    sockets: ["rightHand"],
    parts: [
      {
        socket: "gripR",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "as-shaft",
            kind: "sweep",
            path: "M 0 -0.45 L 0 0.82",
            width: [0.030, 0.038, 0.044],
            thickness: [0.030, 0.038, 0.044],
            crossSection: "beveled",
            twist: Math.PI * 2,
            segments: 18,
            material: "obsidianRoyal",
            parentSegment: "rightHand",
          },
          {
            id: "as-gold-bands",
            kind: "lathe",
            path: "M 0.026 0.72 Q 0.054 0.79 0.034 0.86",
            width: 0.04,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 18,
            material: "filigreeGold",
            parentSegment: "rightHand",
          },
          // Sculpted royal golden crescent moon finial
          {
            id: "as-crescent",
            kind: "sweep",
            path: "M -0.12 1.18 C -0.22 1.02 -0.16 0.82 0.02 0.82 C 0.20 0.82 0.24 1.02 0.14 1.18",
            width: [0.022, 0.058, 0.022],
            thickness: 0.030,
            crossSection: "beveled",
            curvature: 0.2,
            segments: 20,
            material: "filigreeGold",
            parentSegment: "rightHand",
          },
          // Levitating glowing astral violet star crystal
          {
            id: "as-star-crystal",
            kind: "lathe",
            path: "M 0.006 0.92 L 0.082 1.03 L 0.006 1.14",
            width: 0.04,
            thickness: 0.028,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 8,
            material: "astralViolet",
            parentSegment: "rightHand",
            attachment: { position: [0.01, 0, 0] },
          },
        ],
      },
    ],
  },

  // =========================================================================
  // SHIELDS (leftHand) — HEROIC, LAYERED, TEXTURED
  // =========================================================================
  shield: {
    id: "shield",
    name: "Heraldic Oak & Brass Kite",
    category: "offhand",
    slot: "shield",
    slotGroup: "shield",
    sockets: ["shieldMount"],
    parts: [
      {
        socket: "shieldMount",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Curved carved-oak kite shield body (height = 0.54 <= 0.5H = 0.69)
          {
            id: "sh-oak-body",
            kind: "sweep",
            path: "M 0 -0.26 C 0 -0.06 0 0.12 0 0.25",
            width: [0.05, 0.30, 0.29, 0.23],
            thickness: 0.030,
            crossSection: "curved-shell",
            curvature: 0.24,
            depth: 0.02,
            depthProfile: [-0.014, 0.032, -0.010],
            segments: 16,
            material: "carvedOak",
            parentSegment: "shieldMount",
          },
          // Hammered-gold outer rims + top crown bar
          {
            id: "sh-rim-left",
            kind: "sweep",
            path: "M -0.022 -0.26 C -0.15 -0.08 -0.165 0.09 -0.12 0.25",
            width: 0.032,
            thickness: 0.028,
            crossSection: "beveled",
            curvature: 0.18,
            depth: 0.030,
            depthProfile: [-0.010, 0.024, -0.008],
            segments: 14,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          {
            id: "sh-rim-right",
            kind: "sweep",
            path: "M 0.022 -0.26 C 0.15 -0.08 0.165 0.09 0.12 0.25",
            width: 0.032,
            thickness: 0.028,
            crossSection: "beveled",
            curvature: 0.18,
            depth: 0.030,
            depthProfile: [-0.010, 0.024, -0.008],
            segments: 14,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          {
            id: "sh-rim-top",
            kind: "sweep",
            path: "M -0.125 0.248 Q 0 0.278 0.125 0.248",
            width: 0.032,
            thickness: 0.028,
            crossSection: "beveled",
            curvature: 0.16,
            depth: 0.028,
            segments: 10,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          // Raised embossed golden crest medallion + central emerald boss
          {
            id: "sh-medallion",
            kind: "lathe",
            path: "M 0.082 0.00 Q 0.056 0.020 0.006 0.022",
            width: 0.03,
            thickness: 0.016,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "shieldMount",
            attachment: { position: [0, 0.01, 0.058], rotation: [Math.PI * 0.5, 0, 0] },
          },
          {
            id: "sh-gem-core",
            kind: "lathe",
            path: "M 0.034 0.00 Q 0.022 0.020 0.004 0.024",
            width: 0.02,
            thickness: 0.014,
            crossSection: "lenticular",
            segments: 4,
            radialSegments: 16,
            material: "crystalGlow",
            parentSegment: "shieldMount",
            attachment: { position: [0, 0.01, 0.072], rotation: [Math.PI * 0.5, 0, 0] },
          },
        ],
      },
    ],
  },

  aegis: {
    id: "aegis",
    name: "Paladin Runic Aegis",
    category: "offhand",
    slot: "shield",
    slotGroup: "shield",
    sockets: ["shieldMount"],
    parts: [
      {
        socket: "shieldMount",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Etched-steel winged kite shield plate (height = 0.56 <= 0.5H = 0.69)
          {
            id: "ae-steel-plate",
            kind: "sweep",
            path: "M 0 -0.27 C 0 -0.05 0 0.13 0 0.26",
            width: [0.05, 0.31, 0.32, 0.22],
            thickness: 0.030,
            crossSection: "beveled",
            curvature: 0.22,
            depth: 0.020,
            depthProfile: [-0.014, 0.034, -0.010],
            segments: 16,
            material: "etchedSteel",
            parentSegment: "shieldMount",
          },
          // Royal gold wing trims
          {
            id: "ae-wing-left",
            kind: "sweep",
            path: "M -0.02 -0.27 C -0.155 -0.09 -0.18 0.09 -0.13 0.27",
            width: [0.028, 0.042, 0.034],
            thickness: 0.028,
            crossSection: "beveled",
            curvature: 0.18,
            depth: 0.032,
            depthProfile: [-0.010, 0.024, -0.008],
            segments: 14,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          {
            id: "ae-wing-right",
            kind: "sweep",
            path: "M 0.02 -0.27 C 0.155 -0.09 0.18 0.09 0.13 0.27",
            width: [0.028, 0.042, 0.034],
            thickness: 0.028,
            crossSection: "beveled",
            curvature: 0.18,
            depth: 0.032,
            depthProfile: [-0.010, 0.024, -0.008],
            segments: 14,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          {
            id: "ae-crown-bar",
            kind: "sweep",
            path: "M -0.132 0.265 Q 0 0.295 0.132 0.265",
            width: 0.032,
            thickness: 0.028,
            crossSection: "beveled",
            depth: 0.030,
            segments: 10,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          // Clean, deliberate symmetric emissive rune cross lines on steel trim (zero stray flecks)
          {
            id: "ae-rune-vert",
            kind: "sweep",
            path: "M 0 -0.14 L 0 0.16",
            width: [0.014, 0.018, 0.014],
            thickness: 0.018,
            crossSection: "beveled",
            depth: 0.060,
            segments: 10,
            material: "bladeGlow",
            parentSegment: "shieldMount",
          },
          {
            id: "ae-rune-horiz",
            kind: "sweep",
            path: "M -0.085 0.03 L 0.085 0.03",
            width: [0.014, 0.018, 0.014],
            thickness: 0.018,
            crossSection: "beveled",
            depth: 0.060,
            segments: 8,
            material: "bladeGlow",
            parentSegment: "shieldMount",
          },
        ],
      },
    ],
  },

  helmet: {
    id: "helmet",
    name: "Master Explorer Goggles",
    category: "armor",
    slotGroup: "headArmor",
    sockets: ["head"],
    parts: [
      {
        socket: "head",
        offset: { position: [0, 0.12, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "gog-leather-strap",
            kind: "lathe",
            path: "M 0.580 0.00 Q 0.598 0.036 0.580 0.072",
            width: 0.05,
            thickness: 0.026,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 36,
            radiusScaleX: 1.02,
            radiusScaleZ: 0.99,
            material: "leatherWarm",
            parentSegment: "head",
          },
          {
            id: "gog-frame-left",
            kind: "lathe",
            path: "M 0.068 -0.032 Q 0.080 0.0 0.068 0.032",
            width: 0.03,
            thickness: 0.026,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "head",
            attachment: { position: [0.11, 0.040, 0.585], rotation: [Math.PI * 0.42, 0, -0.14] },
          },
          {
            id: "gog-lens-left",
            kind: "lathe",
            path: "M 0.004 -0.008 Q 0.058 0.008 0.062 -0.008",
            width: 0.02,
            thickness: 0.018,
            crossSection: "lenticular",
            segments: 4,
            radialSegments: 20,
            material: "goggleGlass",
            parentSegment: "head",
            attachment: { position: [0.11, 0.040, 0.598], rotation: [Math.PI * 0.42, 0, -0.14] },
          },
          {
            id: "gog-frame-right",
            kind: "lathe",
            path: "M 0.068 -0.032 Q 0.080 0.0 0.068 0.032",
            width: 0.03,
            thickness: 0.026,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "head",
            attachment: { position: [-0.11, 0.040, 0.585], rotation: [Math.PI * 0.42, 0, 0.14] },
          },
          {
            id: "gog-lens-right",
            kind: "lathe",
            path: "M 0.004 -0.008 Q 0.058 0.008 0.062 -0.008",
            width: 0.02,
            thickness: 0.018,
            crossSection: "lenticular",
            segments: 4,
            radialSegments: 20,
            material: "goggleGlass",
            parentSegment: "head",
            attachment: { position: [-0.11, 0.040, 0.598], rotation: [Math.PI * 0.42, 0, 0.14] },
          },
          {
            id: "gog-bridge",
            kind: "sweep",
            path: "M -0.052 0.040 Q 0 0.058 0.052 0.040",
            width: 0.028,
            thickness: 0.022,
            crossSection: "beveled",
            depth: 0.602,
            segments: 8,
            material: "filigreeGold",
            parentSegment: "head",
          },
        ],
      },
    ],
  },

  paladinHelm: {
    id: "paladinHelm",
    name: "Paladin Crown-Crest",
    category: "armor",
    slotGroup: "headArmor",
    sockets: ["head"],
    parts: [
      {
        socket: "head",
        offset: { position: [0, 0.12, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Etched-steel & gold armored cap brow-diadem
          {
            id: "ph-diadem-band",
            kind: "lathe",
            path: "M 0.584 -0.01 Q 0.606 0.04 0.582 0.095",
            width: 0.06,
            thickness: 0.028,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 36,
            radiusScaleX: 1.02,
            radiusScaleZ: 0.99,
            material: "etchedSteel",
            parentSegment: "head",
          },
          {
            id: "ph-gold-trim",
            kind: "lathe",
            path: "M 0.594 0.075 Q 0.605 0.095 0.588 0.115",
            width: 0.03,
            thickness: 0.022,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 36,
            radiusScaleX: 1.02,
            radiusScaleZ: 0.99,
            material: "filigreeGold",
            parentSegment: "head",
          },
          // Soaring royal front crown crest + glowing sapphire gem
          {
            id: "ph-front-crest",
            kind: "sweep",
            path: "M -0.18 0.06 Q -0.08 0.14 0 0.24 Q 0.08 0.14 0.18 0.06",
            width: [0.032, 0.062, 0.082, 0.062, 0.032],
            thickness: 0.030,
            crossSection: "beveled",
            curvature: 0.2,
            depth: 0.595,
            depthProfile: [-0.04, 0.015, 0.025, 0.015, -0.04],
            segments: 16,
            material: "filigreeGold",
            parentSegment: "head",
          },
          {
            id: "ph-crest-gem",
            kind: "sweep",
            path: "M 0 0.06 L 0 0.16",
            width: [0.020, 0.048, 0.020],
            thickness: 0.032,
            crossSection: "lenticular",
            depth: 0.625,
            segments: 6,
            material: "sapphireGem",
            parentSegment: "head",
          },
        ],
      },
    ],
  },

  // =========================================================================
  // CHEST ARMOR & CLOTHING (chest)
  // =========================================================================
  chestArmor: {
    id: "chestArmor",
    name: "Ranger Tunic & Baldric",
    category: "armor",
    slotGroup: "chestArmor",
    sockets: ["chest"],
    parts: [
      {
        socket: "chest",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Woven forest-emerald quilted adventurer tunic
          {
            id: "rt-tunic-body",
            kind: "lathe",
            path: "M 0.264 -0.145 C 0.292 -0.04 0.282 0.085 0.218 0.18",
            width: 0.06,
            thickness: 0.026,
            crossSection: "curved-shell",
            segments: 10,
            radialSegments: 32,
            radiusScaleX: 1.03,
            radiusScaleZ: 0.97,
            material: "tunicForest",
            parentSegment: "chest",
          },
          // Turned gold-trimmed collar
          {
            id: "rt-collar",
            kind: "lathe",
            path: "M 0.214 0.165 Q 0.228 0.185 0.205 0.205",
            width: 0.04,
            thickness: 0.020,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 28,
            radiusScaleX: 1.03,
            radiusScaleZ: 0.97,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          // Wide stitched-leather adventurer belt + embossed brass buckle
          {
            id: "rt-belt",
            kind: "lathe",
            path: "M 0.286 -0.092 Q 0.300 -0.058 0.290 -0.024",
            width: 0.05,
            thickness: 0.028,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 28,
            radiusScaleX: 1.03,
            radiusScaleZ: 0.97,
            material: "leatherWarm",
            parentSegment: "chest",
          },
          {
            id: "rt-buckle",
            kind: "sweep",
            path: "M -0.048 -0.058 L 0.048 -0.058",
            width: 0.072,
            thickness: 0.028,
            crossSection: "beveled",
            depth: 0.298,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          // Diagonal stitched-leather baldric strap
          {
            id: "rt-baldric",
            kind: "sweep",
            path: "M -0.17 0.16 Q 0 0.05 0.20 -0.058",
            width: 0.044,
            thickness: 0.024,
            crossSection: "beveled",
            depth: 0.268,
            depthProfile: [-0.04, 0.036, -0.03],
            segments: 12,
            material: "leatherDark",
            parentSegment: "chest",
          },
          // Twin side adventurer belt pouches
          {
            id: "rt-pouch-left",
            kind: "sweep",
            path: "M 0 -0.095 L 0 -0.02",
            width: 0.082,
            thickness: 0.056,
            crossSection: "beveled",
            segments: 6,
            material: "leatherDark",
            parentSegment: "chest",
            attachment: { position: [0.295, 0, 0.06], rotation: [0, 0.25, 0] },
          },
          {
            id: "rt-pouch-right",
            kind: "sweep",
            path: "M 0 -0.095 L 0 -0.02",
            width: 0.082,
            thickness: 0.056,
            crossSection: "beveled",
            segments: 6,
            material: "leatherDark",
            parentSegment: "chest",
            attachment: { position: [-0.295, 0, 0.06], rotation: [0, -0.25, 0] },
          },
        ],
      },
    ],
  },

  paladinCuirass: {
    id: "paladinCuirass",
    name: "Paladin Filigree Cuirass",
    category: "armor",
    slotGroup: "chestArmor",
    sockets: ["chest"],
    parts: [
      {
        socket: "chest",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Sculpted etched-steel breastplate
          {
            id: "pc-plate-main",
            kind: "lathe",
            path: "M 0.270 -0.11 C 0.302 -0.02 0.295 0.09 0.225 0.185",
            width: 0.06,
            thickness: 0.032,
            crossSection: "beveled",
            segments: 10,
            radialSegments: 32,
            radiusScaleX: 1.04,
            radiusScaleZ: 0.99,
            material: "etchedSteel",
            parentSegment: "chest",
          },
          // Ornate royal gold gorget & lower plate trim
          {
            id: "pc-gorget",
            kind: "lathe",
            path: "M 0.224 0.16 Q 0.244 0.185 0.214 0.21",
            width: 0.05,
            thickness: 0.026,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 30,
            radiusScaleX: 1.04,
            radiusScaleZ: 0.99,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          // Royal crimson waist sash & golden buckle
          {
            id: "pc-sash",
            kind: "lathe",
            path: "M 0.285 -0.145 Q 0.305 -0.105 0.296 -0.065",
            width: 0.05,
            thickness: 0.028,
            crossSection: "curved-shell",
            segments: 5,
            radialSegments: 30,
            radiusScaleX: 1.04,
            radiusScaleZ: 0.99,
            material: "royalCrimson",
            parentSegment: "chest",
          },
          // Embossed sunburst chest crest + sapphire core
          {
            id: "pc-sunburst",
            kind: "sweep",
            path: "M -0.13 0.08 Q 0 0.02 0.13 0.08",
            width: [0.024, 0.068, 0.024],
            thickness: 0.028,
            crossSection: "beveled",
            depth: 0.295,
            depthProfile: [-0.032, 0.022, -0.032],
            segments: 12,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          {
            id: "pc-core-gem",
            kind: "sweep",
            path: "M 0 -0.02 L 0 0.10",
            width: [0.018, 0.048, 0.018],
            thickness: 0.030,
            crossSection: "lenticular",
            depth: 0.312,
            segments: 6,
            material: "sapphireGem",
            parentSegment: "chest",
          },
        ],
      },
    ],
  },

  cyberExo: {
    id: "cyberExo",
    name: "Cyber-Exo Harness",
    category: "armor",
    slotGroup: "chestArmor",
    sockets: ["chest"],
    parts: [
      {
        socket: "chest",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "cx-carbon-rig",
            kind: "lathe",
            path: "M 0.268 -0.13 C 0.296 -0.03 0.288 0.085 0.220 0.18",
            width: 0.06,
            thickness: 0.030,
            crossSection: "beveled",
            segments: 8,
            radialSegments: 32,
            radiusScaleX: 1.04,
            radiusScaleZ: 0.98,
            material: "cyberCarbon",
            parentSegment: "chest",
          },
          {
            id: "cx-reactor-ring",
            kind: "lathe",
            path: "M 0.072 0.00 Q 0.056 0.020 0.034 0.020",
            width: 0.03,
            thickness: 0.020,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "etchedSteel",
            parentSegment: "chest",
            attachment: { position: [0, 0.05, 0.292], rotation: [Math.PI * 0.5, 0, 0] },
          },
          {
            id: "cx-reactor-core",
            kind: "lathe",
            path: "M 0.044 0.00 Q 0.032 0.022 0.004 0.026",
            width: 0.02,
            thickness: 0.018,
            crossSection: "lenticular",
            segments: 4,
            radialSegments: 16,
            material: "sapphireGem",
            parentSegment: "chest",
            attachment: { position: [0, 0.05, 0.298], rotation: [Math.PI * 0.5, 0, 0] },
          },
          {
            id: "cx-conduit-left",
            kind: "sweep",
            path: "M 0.06 0.06 Q 0.14 0.12 0.18 0.18",
            width: 0.020,
            thickness: 0.020,
            crossSection: "tubular",
            depth: 0.278,
            depthProfile: [0.01, 0, -0.04],
            segments: 10,
            material: "sporeGlow",
            parentSegment: "chest",
          },
          {
            id: "cx-conduit-right",
            kind: "sweep",
            path: "M -0.06 0.06 Q -0.14 0.12 -0.18 0.18",
            width: 0.020,
            thickness: 0.020,
            crossSection: "tubular",
            depth: 0.278,
            depthProfile: [0.01, 0, -0.04],
            segments: 10,
            material: "sporeGlow",
            parentSegment: "chest",
          },
        ],
      },
    ],
  },

  // =========================================================================
  // SHOULDERS (leftShoulder + rightShoulder)
  // =========================================================================
  shoulderArmor: {
    id: "shoulderArmor",
    name: "Leaf-Plate Pauldrons",
    category: "armor",
    slot: "shoulders",
    slotGroup: "shoulders",
    sockets: ["leftShoulder", "rightShoulder"],
    jointCoverMaterials: {
      leftShoulder: "stitchedLeather",
      rightShoulder: "stitchedLeather",
      leftElbow: "stitchedLeather",
      rightElbow: "stitchedLeather",
    },
    parts: [
      {
        socket: "leftShoulder",
        offset: { position: [0.008, 0.012, 0], rotation: [0, 0, -0.14] },
        ribbons: [
          // Tightly proportioned oiled-leather leaf pauldron (max radius 0.086 <= 1.25 * 0.072 = 0.090)
          {
            id: "sp-l-leaf1",
            kind: "lathe",
            path: "M 0.084 -0.042 Q 0.088 0.008 0.066 0.048",
            width: 0.04,
            thickness: 0.016,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.65,
            endAngle: Math.PI * 0.65,
            segments: 6,
            radialSegments: 20,
            material: "stitchedLeather",
            parentSegment: "leftShoulder",
          },
          {
            id: "sp-l-trim",
            kind: "lathe",
            path: "M 0.087 -0.048 L 0.089 -0.032",
            width: 0.02,
            thickness: 0.012,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.65,
            endAngle: Math.PI * 0.65,
            segments: 3,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "leftShoulder",
          },
        ],
      },
      {
        socket: "rightShoulder",
        offset: { position: [-0.008, 0.012, 0], rotation: [0, Math.PI, 0.14] },
        ribbons: [
          {
            id: "sp-r-leaf1",
            kind: "lathe",
            path: "M 0.084 -0.042 Q 0.088 0.008 0.066 0.048",
            width: 0.04,
            thickness: 0.016,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.65,
            endAngle: Math.PI * 0.65,
            segments: 6,
            radialSegments: 20,
            material: "stitchedLeather",
            parentSegment: "rightShoulder",
          },
          {
            id: "sp-r-trim",
            kind: "lathe",
            path: "M 0.087 -0.048 L 0.089 -0.032",
            width: 0.02,
            thickness: 0.012,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.65,
            endAngle: Math.PI * 0.65,
            segments: 3,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "rightShoulder",
          },
        ],
      },
    ],
  },

  wingedPauldrons: {
    id: "wingedPauldrons",
    name: "Winged Paladin Pauldrons",
    category: "armor",
    slot: "shoulders",
    slotGroup: "shoulders",
    sockets: ["leftShoulder", "rightShoulder", "leftForearm", "rightForearm"],
    jointCoverMaterials: {
      leftShoulder: "etchedSteel",
      rightShoulder: "etchedSteel",
      leftElbow: "etchedSteel",
      rightElbow: "etchedSteel",
    },
    parts: [
      {
        socket: "leftShoulder",
        offset: { position: [0.008, 0.012, 0], rotation: [0, 0, -0.14] },
        ribbons: [
          // Sleek etched-steel pauldron (max radius 0.087 <= 1.25 * 0.072 = 0.090)
          {
            id: "wp-l-plate1",
            kind: "lathe",
            path: "M 0.084 -0.044 Q 0.088 0.010 0.068 0.050",
            width: 0.04,
            thickness: 0.016,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.68,
            endAngle: Math.PI * 0.68,
            segments: 6,
            radialSegments: 20,
            material: "etchedSteel",
            parentSegment: "leftShoulder",
          },
          {
            id: "wp-l-gold-lip",
            kind: "lathe",
            path: "M 0.088 -0.048 L 0.089 -0.032",
            width: 0.02,
            thickness: 0.012,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.68,
            endAngle: Math.PI * 0.68,
            segments: 3,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "leftShoulder",
          },
        ],
      },
      {
        socket: "rightShoulder",
        offset: { position: [-0.008, 0.012, 0], rotation: [0, Math.PI, 0.14] },
        ribbons: [
          {
            id: "wp-r-plate1",
            kind: "lathe",
            path: "M 0.084 -0.044 Q 0.088 0.010 0.068 0.050",
            width: 0.04,
            thickness: 0.016,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.68,
            endAngle: Math.PI * 0.68,
            segments: 6,
            radialSegments: 20,
            material: "etchedSteel",
            parentSegment: "rightShoulder",
          },
          {
            id: "wp-r-gold-lip",
            kind: "lathe",
            path: "M 0.088 -0.048 L 0.089 -0.032",
            width: 0.02,
            thickness: 0.012,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.68,
            endAngle: Math.PI * 0.68,
            segments: 3,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "rightShoulder",
          },
        ],
      },
      // Fitted steel bracers (1.10x forearm radius 0.062 -> 0.068) leaving forearm & rounded mitt clearly visible!
      {
        socket: "leftForearm",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "wp-l-bracer",
            kind: "lathe",
            path: "M 0.062 -0.034 L 0.068 0.024",
            width: 0.03,
            thickness: 0.010,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "etchedSteel",
            parentSegment: "leftForearm",
          },
          {
            id: "wp-l-bracer-trim",
            kind: "lathe",
            path: "M 0.064 -0.038 L 0.065 -0.028",
            width: 0.02,
            thickness: 0.010,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "leftForearm",
          },
        ],
      },
      {
        socket: "rightForearm",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "wp-r-bracer",
            kind: "lathe",
            path: "M 0.062 -0.034 L 0.068 0.024",
            width: 0.03,
            thickness: 0.010,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "etchedSteel",
            parentSegment: "rightForearm",
          },
          {
            id: "wp-r-bracer-trim",
            kind: "lathe",
            path: "M 0.064 -0.038 L 0.065 -0.028",
            width: 0.02,
            thickness: 0.010,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "rightForearm",
          },
        ],
      },
    ],
  },

  boots: {
    id: "boots",
    name: "Cuffed Ranger Boots",
    category: "armor",
    slot: "boots",
    slotGroup: "boots",
    jointCoverMaterials: { leftAnkle: "stitchedLeather", rightAnkle: "stitchedLeather" },
    sockets: ["leftFoot", "rightFoot"],
    parts: [
      {
        socket: "leftFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "rb-l-cuff",
            kind: "lathe",
            path: "M 0.084 -0.008 Q 0.096 0.035 0.104 0.078",
            width: 0.04,
            thickness: 0.024,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 22,
            material: "leatherWarm",
            parentSegment: "leftFoot",
          },
          {
            id: "rb-l-toe",
            kind: "sweep",
            path: "M -0.070 -0.014 C 0.02 0.024 0.108 0.002 0.162 -0.042",
            width: [0.118, 0.156, 0.118],
            thickness: 0.048,
            crossSection: "lenticular",
            curvature: 0.26,
            plane: "yz",
            segments: 12,
            material: "leatherDark",
            parentSegment: "leftFoot",
          },
          {
            id: "rb-l-buckle",
            kind: "lathe",
            path: "M 0.100 0.056 Q 0.108 0.068 0.102 0.080",
            width: 0.03,
            thickness: 0.018,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "leftFoot",
          },
        ],
      },
      {
        socket: "rightFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "rb-r-cuff",
            kind: "lathe",
            path: "M 0.084 -0.008 Q 0.096 0.035 0.104 0.078",
            width: 0.04,
            thickness: 0.024,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 22,
            material: "leatherWarm",
            parentSegment: "rightFoot",
          },
          {
            id: "rb-r-toe",
            kind: "sweep",
            path: "M -0.070 -0.014 C 0.02 0.024 0.108 0.002 0.162 -0.042",
            width: [0.118, 0.156, 0.118],
            thickness: 0.048,
            crossSection: "lenticular",
            curvature: 0.26,
            plane: "yz",
            segments: 12,
            material: "leatherDark",
            parentSegment: "rightFoot",
          },
          {
            id: "rb-r-buckle",
            kind: "lathe",
            path: "M 0.100 0.056 Q 0.108 0.068 0.102 0.080",
            width: 0.03,
            thickness: 0.018,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "rightFoot",
          },
        ],
      },
    ],
  },

  sabatons: {
    id: "sabatons",
    name: "Gilded Paladin Sabatons",
    category: "armor",
    slot: "boots",
    slotGroup: "boots",
    jointCoverMaterials: { leftKnee: "etchedSteel", rightKnee: "etchedSteel", leftAnkle: "etchedSteel", rightAnkle: "etchedSteel" },
    sockets: ["leftFoot", "rightFoot"],
    parts: [
      {
        socket: "leftFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "sb-l-greave",
            kind: "lathe",
            path: "M 0.086 -0.008 Q 0.098 0.042 0.108 0.092",
            width: 0.05,
            thickness: 0.026,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 22,
            material: "etchedSteel",
            parentSegment: "leftFoot",
          },
          {
            id: "sb-l-toe",
            kind: "sweep",
            path: "M -0.072 -0.014 C 0.02 0.026 0.112 0.004 0.170 -0.042",
            width: [0.122, 0.162, 0.116],
            thickness: 0.050,
            crossSection: "beveled",
            curvature: 0.26,
            plane: "yz",
            segments: 12,
            material: "etchedSteel",
            parentSegment: "leftFoot",
          },
          {
            id: "sb-l-trim",
            kind: "lathe",
            path: "M 0.102 0.074 Q 0.114 0.088 0.106 0.102",
            width: 0.03,
            thickness: 0.020,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "leftFoot",
          },
        ],
      },
      {
        socket: "rightFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "sb-r-greave",
            kind: "lathe",
            path: "M 0.086 -0.008 Q 0.098 0.042 0.108 0.092",
            width: 0.05,
            thickness: 0.026,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 22,
            material: "etchedSteel",
            parentSegment: "rightFoot",
          },
          {
            id: "sb-r-toe",
            kind: "sweep",
            path: "M -0.072 -0.014 C 0.02 0.026 0.112 0.004 0.170 -0.042",
            width: [0.122, 0.162, 0.116],
            thickness: 0.050,
            crossSection: "beveled",
            curvature: 0.26,
            plane: "yz",
            segments: 12,
            material: "etchedSteel",
            parentSegment: "rightFoot",
          },
          {
            id: "sb-r-trim",
            kind: "lathe",
            path: "M 0.102 0.074 Q 0.114 0.088 0.106 0.102",
            width: 0.03,
            thickness: 0.020,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "rightFoot",
          },
        ],
      },
    ],
  },

  // =========================================================================
  // BACK: CONTINUOUS PLEATED CAPES (ZERO GAPS!) + EXPEDITION PACK
  // =========================================================================
  cape: {
    id: "cape",
    name: "Forest Explorer Cape",
    category: "accessory",
    slot: "cape",
    slotGroup: "cape",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, CAPE_ATTACH_OFFSET_Y, CAPE_ATTACH_OFFSET_Z], rotation: [0, 0, 0] },
        animatedTag: "capePivot",
        ribbons: [
          {
            id: "cape-clasp-bar",
            kind: "sweep",
            path: "M -0.21 0.00 Q 0 0.018 0.21 0.00",
            width: 0.032,
            thickness: 0.022,
            crossSection: "beveled",
            curvature: 0.14,
            segments: 12,
            material: "filigreeGold",
            parentSegment: "back",
          },
          {
            id: "cape-continuous-emerald",
            kind: "cape",
            topWidth: CAPE_SHOULDER_WIDTH,
            bottomWidth: CAPE_HEM_WIDTH,
            length: CAPE_EXACT_LENGTH,
            flareDeg: CAPE_FLARE_DEG,
            curveDepth: 0.036,
            pleats: 7,
            pleatDepth: 0.018,
            shoulderWrap: 0.036,
            scallop: 0.008,
            uSegs: 40,
            vSegs: 20,
            material: "capeFabric",
            parentSegment: "back",
          },
        ],
      },
    ],
  },

  royalCape: {
    id: "royalCape",
    name: "Royal Crimson Mantle",
    category: "accessory",
    slot: "cape",
    slotGroup: "cape",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, CAPE_ATTACH_OFFSET_Y, CAPE_ATTACH_OFFSET_Z], rotation: [0, 0, 0] },
        animatedTag: "capePivot",
        ribbons: [
          {
            id: "rc-clasp-bar",
            kind: "sweep",
            path: "M -0.21 0.00 Q 0 0.020 0.21 0.00",
            width: 0.034,
            thickness: 0.024,
            crossSection: "beveled",
            curvature: 0.14,
            segments: 14,
            material: "filigreeGold",
            parentSegment: "back",
          },
          {
            id: "rc-continuous-crimson",
            kind: "cape",
            topWidth: CAPE_SHOULDER_WIDTH,
            bottomWidth: CAPE_HEM_WIDTH,
            length: CAPE_EXACT_LENGTH,
            flareDeg: CAPE_FLARE_DEG,
            curveDepth: 0.036,
            pleats: 7,
            pleatDepth: 0.018,
            shoulderWrap: 0.036,
            scallop: 0.008,
            uSegs: 42,
            vSegs: 20,
            material: "royalCrimson",
            parentSegment: "back",
          },
        ],
      },
    ],
  },

  backpack: {
    id: "backpack",
    name: "Forager Expedition Pack",
    category: "accessory",
    slotGroup: "backPack",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, -0.03, -0.10], rotation: [0, 0, 0] },
        ribbons: [
          // Stitched oiled-leather rucksack body
          {
            id: "bp-body",
            kind: "sweep",
            path: "M 0 -0.15 C 0 -0.02 0 0.08 0 0.15",
            width: [0.24, 0.30, 0.24],
            thickness: 0.14,
            crossSection: "lenticular",
            curvature: -0.14,
            segments: 10,
            material: "leatherWarm",
            parentSegment: "back",
          },
          // Top leather flap + twin brass buckle straps
          {
            id: "bp-flap",
            kind: "sweep",
            path: "M 0 0.01 C 0 0.08 0 0.13 0 0.16",
            width: [0.26, 0.27, 0.23],
            thickness: 0.040,
            crossSection: "curved-shell",
            curvature: -0.2,
            depth: -0.070,
            segments: 8,
            material: "leatherDark",
            parentSegment: "back",
          },
          {
            id: "bp-strap-l",
            kind: "sweep",
            path: "M 0.07 -0.07 L 0.07 0.08",
            width: 0.032,
            thickness: 0.022,
            crossSection: "beveled",
            depth: -0.088,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "back",
          },
          {
            id: "bp-strap-r",
            kind: "sweep",
            path: "M -0.07 -0.07 L -0.07 0.08",
            width: 0.032,
            thickness: 0.022,
            crossSection: "beveled",
            depth: -0.088,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "back",
          },
          // Rolled sage-canvas bedroll strapped on top
          {
            id: "bp-bedroll",
            kind: "sweep",
            path: "M -0.17 0.185 L 0.17 0.185",
            width: 0.094,
            thickness: 0.090,
            crossSection: "tubular",
            segments: 10,
            material: "canvasSage",
            parentSegment: "back",
          },
          // Side ruby health potion flask
          {
            id: "bp-potion",
            kind: "lathe",
            path: "M 0.008 -0.08 Q 0.046 -0.05 0.018 0.00",
            width: 0.03,
            thickness: 0.018,
            crossSection: "lenticular",
            segments: 5,
            radialSegments: 14,
            material: "potionRuby",
            parentSegment: "back",
            attachment: { position: [0.165, 0.0, -0.02] },
          },
          // Hanging warm glowing brass camp lantern
          {
            id: "bp-lantern-glow",
            kind: "lathe",
            path: "M 0.008 -0.11 Q 0.042 -0.07 0.008 -0.03",
            width: 0.03,
            thickness: 0.018,
            crossSection: "lenticular",
            segments: 5,
            radialSegments: 14,
            material: "lanternAmber",
            parentSegment: "back",
            attachment: { position: [-0.165, 0.0, -0.02] },
          },
        ],
      },
    ],
  },

  // =========================================================================
  // HALO (head)
  // =========================================================================
  halo: {
    id: "halo",
    name: "Celestial Filigree Halo",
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
            path: "M 0.255 -0.018 Q 0.285 0.00 0.255 0.018",
            width: 0.038,
            thickness: 0.024,
            crossSection: "beveled",
            waveAmp: 0.014,
            waveFreq: 3,
            wavePhase: 0,
            segments: 4,
            radialSegments: 36,
            material: "haloGold",
            parentSegment: "head",
          },
          {
            id: "halo-inner-braid",
            kind: "lathe",
            path: "M 0.205 -0.010 Q 0.220 0.00 0.205 0.010",
            width: 0.024,
            thickness: 0.015,
            crossSection: "lenticular",
            waveAmp: 0.018,
            waveFreq: 3,
            wavePhase: Math.PI,
            segments: 4,
            radialSegments: 30,
            material: "sapphireGem",
            parentSegment: "head",
          },
        ],
      },
    ],
  },
};

/**
 * ONE canonical equipment table feeding UI buttons, footer readout, and equip/unequip logic.
 * Every entry has { id, displayName, slot }.
 */
export const EQUIPMENT_TABLE = [
  { id: "sword",           displayName: "Runeblade",       slot: "weapon" },
  { id: "claymore",        displayName: "Claymore",        slot: "weapon" },
  { id: "staff",           displayName: "Spore Staff",     slot: "weapon" },
  { id: "astralStaff",     displayName: "Astral Staff",    slot: "weapon" },
  { id: "shield",          displayName: "Oak Kite",        slot: "shield" },
  { id: "aegis",           displayName: "Runic Aegis",     slot: "shield" },
  { id: "helmet",          displayName: "Brass Goggles",   slot: "head" },
  { id: "paladinHelm",     displayName: "Paladin Crown",   slot: "head" },
  { id: "chestArmor",      displayName: "Ranger Tunic",    slot: "chest" },
  { id: "paladinCuirass",  displayName: "Paladin Plate",   slot: "chest" },
  { id: "cyberExo",        displayName: "Cyber-Exo",       slot: "chest" },
  { id: "shoulderArmor",   displayName: "Leaf Pauldrons",  slot: "shoulders" },
  { id: "wingedPauldrons", displayName: "Winged Plate",    slot: "shoulders" },
  { id: "boots",           displayName: "Ranger Boots",    slot: "boots" },
  { id: "sabatons",        displayName: "Sabatons",        slot: "boots" },
  { id: "cape",            displayName: "Emerald Cape",    slot: "cape" },
  { id: "royalCape",       displayName: "Crimson Mantle",  slot: "cape" },
  { id: "backpack",        displayName: "Expedition Pack", slot: "backpack" },
  { id: "halo",            displayName: "Filigree Halo",   slot: "halo" },
];

export const EQUIPMENT_BY_ID = new Map(EQUIPMENT_TABLE.map((row) => [row.id, row]));
export const EQUIPMENT_IDS = EQUIPMENT_TABLE.map((row) => row.id);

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

/**
 * Single-Map EquipmentManager: stores ONE Map (slot -> entry).
 * Equipping into an occupied slot removes the old item first.
 * Presets clear all slots first. console.assert enforces no slot ever holds two items.
 */
export function createEquipmentManager(THREE, rig, materialLibrary) {
  // ONE canonical Map: slot -> { id, slot, def, nodes }
  const slotMap = new Map();

  function syncJointCovers() {
    if (typeof rig.resetAllJointCovers !== "function") return;
    rig.resetAllJointCovers();
    for (const entry of slotMap.values()) {
      const overrides = entry.def.jointCoverMaterials;
      if (!overrides) continue;
      for (const [jointName, matKey] of Object.entries(overrides)) {
        rig.setJointCoverMaterial(jointName, matKey);
      }
    }
  }

  function assertSlotInvariant() {
    const seenSlots = new Set();
    for (const [slot, entry] of slotMap.entries()) {
      console.assert(!seenSlots.has(slot), `Equipment slot "${slot}" holds duplicate items`);
      console.assert(entry && entry.slot === slot, `Equipment entry slot mismatch for "${slot}"`);
      seenSlots.add(slot);
    }
  }

  function unequipSlot(slot) {
    const entry = slotMap.get(slot);
    if (!entry) return false;
    for (const { socket, group } of entry.nodes) {
      const sockObj = rig.sockets[socket];
      if (sockObj && group.parent === sockObj) sockObj.remove(group);
      else if (group.parent) group.parent.remove(group);
    }
    slotMap.delete(slot);
    syncJointCovers();
    assertSlotInvariant();
    return true;
  }

  function unequip(itemId) {
    const meta = EQUIPMENT_BY_ID.get(itemId);
    if (!meta) return false;
    const current = slotMap.get(meta.slot);
    if (!current || current.id !== itemId) return false;
    return unequipSlot(meta.slot);
  }

  function equip(itemId, externalNode = null) {
    const def = EQUIPMENT_CATALOG[itemId];
    const meta = EQUIPMENT_BY_ID.get(itemId);
    if (!def || !meta) return false;

    const slot = meta.slot;
    // Equipping into an occupied slot automatically removes the old item first
    if (slotMap.has(slot)) {
      unequipSlot(slot);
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

    slotMap.set(slot, { id: itemId, slot, def, nodes });
    syncJointCovers();
    assertSlotInvariant();
    return true;
  }

  function unequipAll() {
    for (const slot of [...slotMap.keys()]) unequipSlot(slot);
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

  function equipPreset(presetId) {
    if (presetId === "naked") {
      unequipAll();
      return true;
    }
    const preset = LOADOUT_PRESETS[presetId];
    if (!preset) return false;
    // Presets ALWAYS clear all slots first
    unequipAll();
    for (const id of preset.items) {
      if (EQUIPMENT_CATALOG[id]) equip(id);
    }
    assertSlotInvariant();
    return true;
  }

  function replaceWeapon(weaponId) {
    if (!weaponId || weaponId === "none") {
      return unequipSlot("weapon");
    }
    return equip(weaponId);
  }

  function replaceArmor(oldItemId, newItemId) {
    if (oldItemId) unequip(oldItemId);
    if (newItemId) return equip(newItemId);
    return true;
  }

  function isEquipped(itemId) {
    const meta = EQUIPMENT_BY_ID.get(itemId);
    if (!meta) return false;
    return slotMap.get(meta.slot)?.id === itemId;
  }

  function getEquippedIds() {
    return [...slotMap.values()].map((e) => e.id);
  }

  function getEquippedDisplayNames() {
    return [...slotMap.values()].map((e) => EQUIPMENT_BY_ID.get(e.id)?.displayName || e.id);
  }

  function getSlotEntries() {
    return new Map([...slotMap.entries()].map(([slot, e]) => [slot, e.id]));
  }

  function getSocketMap() {
    const map = {};
    for (const s of Object.keys(rig.sockets)) map[s] = [];
    for (const entry of slotMap.values()) {
      for (const n of entry.nodes) {
        if (!map[n.socket]) map[n.socket] = [];
        map[n.socket].push(entry.id);
      }
    }
    return map;
  }

  function getAnimatedNodes(tag) {
    const out = [];
    for (const entry of slotMap.values()) {
      for (const n of entry.nodes) {
        if (n.group.userData?.animatedTag === tag) out.push(n.group);
      }
    }
    return out;
  }

  return {
    slotMap,
    equip,
    unequip,
    unequipSlot,
    unequipAll,
    equipAll,
    equipPreset,
    replaceWeapon,
    replaceArmor,
    isEquipped,
    getEquippedIds,
    getEquippedDisplayNames,
    getSlotEntries,
    getSocketMap,
    getAnimatedNodes,
    assertSlotInvariant,
  };
}
