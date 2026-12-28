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
import {
  buildRangerScarf,
  buildRangerCloak,
  buildRangerTunicAndBelt,
  buildRangerBracers,
  buildRangerBoots,
  buildRangerTrousers,
  buildOakLanternStaff,
} from "./archetypes/ranger-gear.js";
import {
  buildMageWizardCap,
  buildMageCloak,
  buildMageMantle,
  buildMageRobes,
  buildMageBelt,
  buildMageSleeve,
  buildMageBoot,
  buildMageStaff,
} from "./archetypes/mage-gear.js";

// Step 2 — Cape Proportions & Placement Constants
const CAPE_ATTACH_OFFSET_Y = 0.11;        // back socket world Y = 0.50 -> cape collar world Y = 0.61
const CAPE_ATTACH_OFFSET_Z = -0.048;      // clears upper-back torso/cuirass cleanly (world Z = -0.272)
const CAPE_ATTACH_WORLD_Y = 0.56 + CAPE_ATTACH_OFFSET_Y;
const CAPE_HEM_CLEARANCE_H = 0.04;        // hem ends exactly 0.04H above ground (y = 0.0552)
const CAPE_SHOULDER_WIDTH = 0.36;         // matches upper torso width
const CAPE_HEM_WIDTH_RATIO = 1.2;         // hem width = 1.2x shoulder width (0.504)
const CAPE_HEM_WIDTH = CAPE_SHOULDER_WIDTH * CAPE_HEM_WIDTH_RATIO;
const CAPE_EXACT_LENGTH = CAPE_ATTACH_WORLD_Y - CAPE_HEM_CLEARANCE_H * CHARACTER_HEIGHT;
const CAPE_FLARE_DEG = 3.2;               // strictly <= 5 deg outward flare

export const LOADOUT_PRESETS = {
  rangerHero: {
    id: "rangerHero",
    label: "Forest Ranger",
    items: ["rangerLanternStaff", "rangerCloak", "rangerTunic", "rangerShoulders", "rangerTrousers", "rangerBoots"],
  },
  paladinChampion: {
    id: "paladinChampion",
    label: "Mushroom Knight",
    items: ["claymore", "aegis", "paladinCuirass", "wingedPauldrons", "sabatons", "royalCape"],
  },
  arcaneSage: {
    id: "arcaneSage",
    label: "Arcane Mage",
    items: ["mageWizardCap", "mageCloak", "mageRobes", "mageSleeves", "mageBoots", "mageAmethystStaff"],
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
    name: "Knight Broadsword",
    category: "weapon",
    slot: "weapon",
    slotGroup: "weapon",
    sockets: ["gripR"],
    parts: [
      {
        socket: "gripR",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        // Held-properly grip: rotate the broadsword ~20 deg around the hilt (local X)
        // so the leather grip stays in the fist with the knuckles along the crossguard
        // while the blade swings from "mostly forward" to cleanly DOWNWARD and
        // slightly forward-outward, matching the Knight concept art.
        gripAdjust: { rotation: [0.35, 0, 0] },
        ribbons: [
          // Dark brown leather-wrapped hilt centered at origin y = 0 (-0.095 .. +0.095)
          {
            id: "cm-hilt",
            kind: "sweep",
            path: "M 0 -0.095 L 0 0.095",
            width: 0.032,
            thickness: 0.030,
            crossSection: "tubular",
            twist: Math.PI * 1.2,
            segments: 10,
            material: "leatherBrown",
            parentSegment: "gripR",
          },
          // Warm antique gold pommel
          {
            id: "cm-pommel",
            kind: "lathe",
            path: "M 0.012 -0.142 Q 0.036 -0.118 0.018 -0.092",
            width: 0.03,
            thickness: 0.020,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 16,
            material: "filigreeGold",
            parentSegment: "gripR",
          },
          // Chunky medieval antique gold crossguard at y = +0.105
          {
            id: "cm-guard",
            kind: "sweep",
            path: "M -0.165 0.122 Q -0.075 0.095 0 0.106 Q 0.075 0.095 0.165 0.122",
            width: [0.028, 0.044, 0.052, 0.044, 0.028],
            thickness: 0.036,
            crossSection: "beveled",
            curvature: 0.12,
            segments: 16,
            material: "filigreeGold",
            parentSegment: "gripR",
          },
          // Chunky heroic beveled forged steel broadsword blade (chibi-heroic width, bright edge, crisp point)
          {
            id: "cm-blade-core",
            kind: "sweep",
            path: "M 0 0.115 L 0 0.840 L 0 0.990",
            width: [0.138, 0.130, 0.118, 0.008],
            thickness: [0.032, 0.026, 0.020, 0.004],
            crossSection: "lenticular",
            curvature: 0.02,
            segments: 18,
            material: "bladeSteel",
            parentSegment: "gripR",
          },
          // Bold central dark-steel fuller groove
          {
            id: "cm-fuller",
            kind: "sweep",
            path: "M 0 0.145 L 0 0.76",
            width: [0.036, 0.030, 0.012],
            thickness: 0.033,
            crossSection: "beveled",
            segments: 12,
            material: "darkSteel",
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
    name: "Knight Kite Shield",
    category: "offhand",
    slot: "shield",
    slotGroup: "shield",
    sockets: ["shieldMount"],
    parts: [
      {
        socket: "shieldMount",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        // Held slightly forward (+Z) and outward (+X) of the left forearm with a
        // ~10 deg defensive yaw so the kite shield sits cleanly in front of the
        // forearm, bicep and pauldron with zero clipping.
        gripAdjust: { position: [0.035, 0.0, 0.19], rotation: [0, -0.175, 0] },
        ribbons: [
          // Bold dark gunmetal steel medieval kite shield plate (height = 0.56 <= 0.5H = 0.70)
          {
            id: "ae-steel-plate",
            kind: "sweep",
            path: "M 0 -0.275 C 0 -0.05 0 0.14 0 0.268",
            width: [0.058, 0.34, 0.35, 0.25],
            thickness: 0.030,
            crossSection: "beveled",
            curvature: 0.22,
            depth: 0.020,
            depthProfile: [-0.014, 0.034, -0.010],
            segments: 16,
            material: "etchedSteel",
            parentSegment: "shieldMount",
          },
          // Thick faceted antique gold beveled border frame
          {
            id: "ae-wing-left",
            kind: "sweep",
            path: "M -0.022 -0.275 C -0.170 -0.09 -0.195 0.10 -0.145 0.270",
            width: [0.034, 0.046, 0.038],
            thickness: 0.034,
            crossSection: "beveled",
            curvature: 0.18,
            depth: 0.030,
            depthProfile: [-0.012, 0.026, -0.010],
            segments: 14,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          {
            id: "ae-wing-right",
            kind: "sweep",
            path: "M 0.022 -0.275 C 0.170 -0.09 0.195 0.10 0.145 0.270",
            width: [0.034, 0.046, 0.038],
            thickness: 0.034,
            crossSection: "beveled",
            curvature: 0.18,
            depth: 0.030,
            depthProfile: [-0.012, 0.026, -0.010],
            segments: 14,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          {
            id: "ae-crown-bar",
            kind: "sweep",
            path: "M -0.146 0.268 Q 0 0.302 0.146 0.268",
            width: 0.038,
            thickness: 0.034,
            crossSection: "beveled",
            depth: 0.028,
            segments: 10,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          // Prominent raised 3D antique gold diamond boss sitting solidly proud of shield face
          {
            id: "ae-diamond-boss",
            kind: "sweep",
            path: "M 0 -0.092 L 0 0.102",
            width: [0.012, 0.148, 0.012],
            thickness: [0.020, 0.048, 0.020],
            crossSection: "beveled",
            depth: 0.098,
            depthProfile: [0, 0.018, 0],
            segments: 8,
            material: "filigreeGold",
            parentSegment: "shieldMount",
          },
          // Visible inner brown leather forearm strap connecting shield convincingly to left forearm
          {
            id: "ae-arm-strap",
            kind: "sweep",
            path: "M -0.075 0.01 Q 0 0.01 0.075 0.01",
            width: 0.032,
            thickness: 0.016,
            crossSection: "beveled",
            depth: -0.022,
            depthProfile: [0.018, -0.034, 0.018],
            segments: 10,
            material: "leatherBrown",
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
    name: "Knight Plate & Scarf",
    category: "armor",
    slot: "chest",
    slotGroup: "chest",
    sockets: ["chest"],
    parts: [
      {
        socket: "chest",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Dark charcoal/gunmetal padded undersuit & pelvis armor (ZERO white thigh/pelvis skin showing!)
          {
            id: "pc-undersuit-pelvis",
            kind: "lathe",
            path: "M 0.025 -0.255 C 0.145 -0.245 0.186 -0.185 0.176 -0.095",
            width: 0.05,
            thickness: 0.028,
            crossSection: "beveled",
            segments: 8,
            radialSegments: 32,
            radiusScaleX: 1.09,
            radiusScaleZ: 0.96,
            material: "darkSteel",
            parentSegment: "chest",
          },
          // Chunky faceted dark gunmetal steel breastplate hugging the stockier heroic torso
          {
            id: "pc-plate-body",
            kind: "lathe",
            path: "M 0.166 -0.115 C 0.180 -0.015 0.214 0.075 0.194 0.160",
            width: 0.06,
            thickness: 0.032,
            crossSection: "beveled",
            segments: 10,
            radialSegments: 32,
            radiusScaleX: 1.09,
            radiusScaleZ: 0.96,
            material: "etchedSteel",
            parentSegment: "chest",
          },
          // Bold raised antique gold V-trim across upper chest plate
          {
            id: "pc-v-ridge",
            kind: "sweep",
            path: "M -0.165 0.068 Q 0 -0.014 0.165 0.068",
            width: [0.020, 0.028, 0.020],
            thickness: 0.022,
            crossSection: "beveled",
            depth: 0.214,
            depthProfile: [-0.056, 0.016, -0.056],
            segments: 12,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          // Lower breastplate antique gold rim bevel above the belt
          {
            id: "pc-lower-trim",
            kind: "lathe",
            path: "M 0.176 -0.098 L 0.179 -0.082",
            width: 0.018,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 3,
            radialSegments: 32,
            radiusScaleX: 1.09,
            radiusScaleZ: 0.97,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          // Diagonal brown leather chest strap sitting cleanly proud of breastplate behind brooch
          {
            id: "pc-chest-strap",
            kind: "sweep",
            path: "M -0.145 0.108 Q -0.015 0.022 0.135 -0.095",
            width: 0.036,
            thickness: 0.020,
            crossSection: "beveled",
            depth: 0.214,
            depthProfile: [-0.036, 0.020, -0.026],
            segments: 12,
            material: "leatherBrown",
            parentSegment: "chest",
          },
          // Thick layered crimson neck scarf / cowl seated snugly under the chin (leaves mouth & brooch fully visible!)
          {
            id: "pc-scarf-main",
            kind: "lathe",
            path: "M 0.194 0.086 C 0.224 0.112 0.210 0.150 0.148 0.165",
            width: 0.06,
            thickness: 0.038,
            crossSection: "curved-shell",
            segments: 8,
            radialSegments: 32,
            radiusScaleX: 1.12,
            radiusScaleZ: 1.04,
            waveAmp: 0.008,
            waveFreq: 5,
            material: "clothCrimson",
            parentSegment: "chest",
          },
          {
            id: "pc-scarf-fold-front",
            kind: "sweep",
            path: "M -0.172 0.118 Q 0 0.072 0.172 0.118",
            width: [0.032, 0.052, 0.032],
            thickness: 0.036,
            crossSection: "lenticular",
            depth: 0.200,
            depthProfile: [-0.048, 0.022, -0.048],
            segments: 14,
            material: "clothCrimson",
            parentSegment: "chest",
          },
          {
            id: "pc-scarf-fold-upper",
            kind: "sweep",
            path: "M -0.152 0.145 Q 0 0.118 0.152 0.145",
            width: [0.024, 0.036, 0.024],
            thickness: 0.028,
            crossSection: "lenticular",
            depth: 0.196,
            depthProfile: [-0.040, 0.018, -0.040],
            segments: 12,
            material: "clothCrimson",
            parentSegment: "chest",
          },
          // Prominent 3D faceted antique gold diamond brooch gleaming cleanly below the crimson scarf
          {
            id: "pc-gold-brooch",
            kind: "sweep",
            path: "M 0 0.016 L 0 0.104",
            width: [0.008, 0.088, 0.008],
            thickness: [0.014, 0.038, 0.014],
            crossSection: "beveled",
            depth: 0.234,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          // Chunky dark brown saddle-leather waist belt
          {
            id: "pc-leather-belt",
            kind: "lathe",
            path: "M 0.180 -0.152 L 0.182 -0.092",
            width: 0.04,
            thickness: 0.030,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 32,
            radiusScaleX: 1.09,
            radiusScaleZ: 0.98,
            material: "leatherBrown",
            parentSegment: "chest",
          },
          // Chunky square antique gold belt buckle standing crisply proud of the leather belt
          {
            id: "pc-belt-buckle",
            kind: "sweep",
            path: "M 0 -0.158 L 0 -0.086",
            width: 0.078,
            thickness: 0.030,
            crossSection: "beveled",
            depth: 0.214,
            segments: 4,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          // Layered dark-steel hip tassets with antique gold trim flanking the tabard
          {
            id: "pc-tasset-l",
            kind: "sweep",
            path: "M 0.132 -0.125 L 0.162 -0.268",
            width: [0.105, 0.122, 0.098],
            thickness: 0.022,
            crossSection: "beveled",
            depth: 0.138,
            depthProfile: [0.018, 0.004, -0.012],
            segments: 8,
            material: "etchedSteel",
            parentSegment: "chest",
          },
          {
            id: "pc-tasset-l-trim",
            kind: "sweep",
            path: "M 0.118 -0.265 Q 0.162 -0.278 0.205 -0.258",
            width: 0.018,
            thickness: 0.024,
            crossSection: "beveled",
            depth: 0.132,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          {
            id: "pc-tasset-r",
            kind: "sweep",
            path: "M -0.132 -0.125 L -0.162 -0.268",
            width: [0.105, 0.122, 0.098],
            thickness: 0.022,
            crossSection: "beveled",
            depth: 0.138,
            depthProfile: [0.018, 0.004, -0.012],
            segments: 8,
            material: "etchedSteel",
            parentSegment: "chest",
          },
          {
            id: "pc-tasset-r-trim",
            kind: "sweep",
            path: "M -0.118 -0.265 Q -0.162 -0.278 -0.205 -0.258",
            width: 0.018,
            thickness: 0.024,
            crossSection: "beveled",
            depth: 0.132,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          // Angled brown leather belt tail hanging past the left hip tasset (Concept Art 1 detail)
          {
            id: "pc-belt-tail",
            kind: "sweep",
            path: "M 0.055 -0.145 L 0.135 -0.285",
            width: [0.036, 0.032, 0.018],
            thickness: 0.016,
            crossSection: "beveled",
            depth: 0.175,
            depthProfile: [0.012, 0.004, -0.006],
            segments: 6,
            material: "leatherBrown",
            parentSegment: "chest",
          },
          // Hanging crimson front tabard with antique gold trim
          {
            id: "pc-front-tabard",
            kind: "sweep",
            path: "M 0 -0.135 L 0 -0.295",
            width: [0.106, 0.116, 0.096],
            thickness: 0.018,
            crossSection: "beveled",
            depth: 0.184,
            depthProfile: [0.008, 0.002, -0.008],
            segments: 10,
            material: "clothCrimson",
            parentSegment: "chest",
          },
          {
            id: "pc-tabard-trim",
            kind: "sweep",
            path: "M -0.052 -0.140 L -0.050 -0.292",
            width: 0.014,
            thickness: 0.020,
            crossSection: "beveled",
            depth: 0.186,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "chest",
          },
          {
            id: "pc-tabard-trim-r",
            kind: "sweep",
            path: "M 0.052 -0.140 L 0.050 -0.292",
            width: 0.014,
            thickness: 0.020,
            crossSection: "beveled",
            depth: 0.186,
            segments: 6,
            material: "filigreeGold",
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
    name: "Knight Pauldrons & Vambraces",
    category: "armor",
    slot: "shoulders",
    slotGroup: "shoulders",
    sockets: ["leftShoulder", "rightShoulder", "leftForearm", "rightForearm"],
    jointCoverMaterials: {
      leftShoulder: "etchedSteel",
      rightShoulder: "etchedSteel",
      leftElbow: "etchedSteel",
      rightElbow: "etchedSteel",
      leftWrist: "darkSteel",
      rightWrist: "darkSteel",
    },
    parts: [
      {
        socket: "leftShoulder",
        offset: { position: [0.008, 0.012, 0], rotation: [0, 0, -0.12] },
        ribbons: [
          // Chunky upper layered dark-steel pauldron dome
          {
            id: "wp-l-plate1",
            kind: "lathe",
            path: "M 0.088 -0.044 Q 0.092 0.012 0.068 0.062",
            width: 0.042,
            thickness: 0.018,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.72,
            endAngle: Math.PI * 0.72,
            segments: 6,
            radialSegments: 22,
            material: "etchedSteel",
            parentSegment: "leftShoulder",
          },
          // Lower overlapping lame plate
          {
            id: "wp-l-plate2",
            kind: "lathe",
            path: "M 0.082 -0.084 Q 0.088 -0.056 0.082 -0.036",
            width: 0.036,
            thickness: 0.015,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.72,
            endAngle: Math.PI * 0.72,
            segments: 4,
            radialSegments: 22,
            material: "etchedSteel",
            parentSegment: "leftShoulder",
          },
          // Thick antique gold rim trim on both pauldron tiers
          {
            id: "wp-l-gold-lip",
            kind: "lathe",
            path: "M 0.086 -0.088 L 0.088 -0.072",
            width: 0.020,
            thickness: 0.013,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.72,
            endAngle: Math.PI * 0.72,
            segments: 3,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "leftShoulder",
          },
          {
            id: "wp-l-gold-upper",
            kind: "lathe",
            path: "M 0.090 -0.048 L 0.092 -0.034",
            width: 0.018,
            thickness: 0.012,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.72,
            endAngle: Math.PI * 0.72,
            segments: 3,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "leftShoulder",
          },
          // Dark gunmetal armored bicep sleeve (zero bare white stem!)
          {
            id: "wp-l-uarm-sleeve",
            kind: "lathe",
            path: "M 0.066 -0.196 C 0.072 -0.128 0.074 -0.056 0.068 -0.018",
            width: 0.036,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 6,
            radialSegments: 20,
            material: "darkSteel",
            parentSegment: "leftShoulder",
          },
          {
            id: "wp-l-bicep-trim",
            kind: "lathe",
            path: "M 0.066 -0.155 L 0.067 -0.142",
            width: 0.016,
            thickness: 0.010,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "leftShoulder",
          },
        ],
      },
      {
        socket: "rightShoulder",
        offset: { position: [-0.008, 0.012, 0], rotation: [0, Math.PI, 0.12] },
        ribbons: [
          {
            id: "wp-r-plate1",
            kind: "lathe",
            path: "M 0.088 -0.044 Q 0.092 0.012 0.068 0.062",
            width: 0.042,
            thickness: 0.018,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.72,
            endAngle: Math.PI * 0.72,
            segments: 6,
            radialSegments: 22,
            material: "etchedSteel",
            parentSegment: "rightShoulder",
          },
          {
            id: "wp-r-plate2",
            kind: "lathe",
            path: "M 0.082 -0.084 Q 0.088 -0.056 0.082 -0.036",
            width: 0.036,
            thickness: 0.015,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.72,
            endAngle: Math.PI * 0.72,
            segments: 4,
            radialSegments: 22,
            material: "etchedSteel",
            parentSegment: "rightShoulder",
          },
          {
            id: "wp-r-gold-lip",
            kind: "lathe",
            path: "M 0.086 -0.088 L 0.088 -0.072",
            width: 0.020,
            thickness: 0.013,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.72,
            endAngle: Math.PI * 0.72,
            segments: 3,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "rightShoulder",
          },
          {
            id: "wp-r-gold-upper",
            kind: "lathe",
            path: "M 0.090 -0.048 L 0.092 -0.034",
            width: 0.018,
            thickness: 0.012,
            crossSection: "beveled",
            startAngle: -Math.PI * 0.72,
            endAngle: Math.PI * 0.72,
            segments: 3,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "rightShoulder",
          },
          {
            id: "wp-r-uarm-sleeve",
            kind: "lathe",
            path: "M 0.066 -0.196 C 0.072 -0.128 0.074 -0.056 0.068 -0.018",
            width: 0.036,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 6,
            radialSegments: 20,
            material: "darkSteel",
            parentSegment: "rightShoulder",
          },
          {
            id: "wp-r-bicep-trim",
            kind: "lathe",
            path: "M 0.066 -0.155 L 0.067 -0.142",
            width: 0.016,
            thickness: 0.010,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "rightShoulder",
          },
        ],
      },
      {
        socket: "leftForearm",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Chunky dark-steel forearm vambrace + gold cuff & elbow bands + armored gauntlet mitt
          {
            id: "wp-l-bracer",
            kind: "lathe",
            path: "M 0.060 -0.072 L 0.068 0.072",
            width: 0.032,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 20,
            material: "etchedSteel",
            parentSegment: "leftForearm",
          },
          {
            id: "wp-l-bracer-trim",
            kind: "lathe",
            path: "M 0.064 -0.066 L 0.066 -0.048",
            width: 0.018,
            thickness: 0.012,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "leftForearm",
          },
          {
            id: "wp-l-bracer-top",
            kind: "lathe",
            path: "M 0.070 0.056 L 0.071 0.072",
            width: 0.018,
            thickness: 0.012,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "leftForearm",
          },
          {
            id: "wp-l-gauntlet",
            kind: "lathe",
            path: "M 0.052 -0.145 Q 0.058 -0.112 0.054 -0.074",
            width: 0.026,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 18,
            material: "darkSteel",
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
            path: "M 0.060 -0.072 L 0.068 0.072",
            width: 0.032,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 5,
            radialSegments: 20,
            material: "etchedSteel",
            parentSegment: "rightForearm",
          },
          {
            id: "wp-r-bracer-trim",
            kind: "lathe",
            path: "M 0.064 -0.066 L 0.066 -0.048",
            width: 0.018,
            thickness: 0.012,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "rightForearm",
          },
          {
            id: "wp-r-bracer-top",
            kind: "lathe",
            path: "M 0.070 0.056 L 0.071 0.072",
            width: 0.018,
            thickness: 0.012,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 20,
            material: "filigreeGold",
            parentSegment: "rightForearm",
          },
          {
            id: "wp-r-gauntlet",
            kind: "lathe",
            path: "M 0.052 -0.145 Q 0.058 -0.112 0.054 -0.074",
            width: 0.026,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 18,
            material: "darkSteel",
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
    name: "Knight Greaves & Sabatons",
    category: "armor",
    slot: "boots",
    slotGroup: "boots",
    sockets: ["leftFoot", "rightFoot", "leftThigh", "rightThigh"],
    jointCoverMaterials: {
      leftHip: "darkSteel",
      rightHip: "darkSteel",
      leftKnee: "etchedSteel",
      rightKnee: "etchedSteel",
      leftAnkle: "etchedSteel",
      rightAnkle: "etchedSteel",
    },
    parts: [
      {
        socket: "leftFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          // Chunky rounded armored greave
          {
            id: "sb-l-greave",
            kind: "lathe",
            path: "M 0.082 -0.008 C 0.088 0.052 0.088 0.118 0.082 0.150",
            width: 0.044,
            thickness: 0.020,
            crossSection: "beveled",
            segments: 6,
            radialSegments: 22,
            material: "etchedSteel",
            parentSegment: "leftFoot",
          },
          // Big chunky rounded dark-steel sabaton boot grounded flat at y = 0
          {
            id: "sb-l-boot",
            kind: "sweep",
            path: "M -0.064 -0.008 C 0.024 0.032 0.108 0.010 0.158 -0.034",
            width: [0.116, 0.152, 0.122],
            thickness: 0.048,
            crossSection: "beveled",
            curvature: 0.26,
            plane: "yz",
            segments: 12,
            material: "etchedSteel",
            parentSegment: "leftFoot",
          },
          {
            id: "sb-l-sole",
            kind: "sweep",
            path: "M -0.066 -0.040 Q 0.040 -0.040 0.158 -0.040",
            width: [0.118, 0.154, 0.128],
            thickness: 0.020,
            crossSection: "beveled",
            plane: "yz",
            segments: 10,
            material: "darkSteel",
            parentSegment: "leftFoot",
          },
          // Antique gold upper greave band & ankle/instep strap
          {
            id: "sb-l-trim",
            kind: "lathe",
            path: "M 0.086 0.134 Q 0.092 0.146 0.086 0.158",
            width: 0.024,
            thickness: 0.016,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "leftFoot",
          },
          {
            id: "sb-l-ankle-strap",
            kind: "lathe",
            path: "M 0.086 0.006 L 0.088 0.022",
            width: 0.018,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "leftFoot",
          },
          {
            id: "sb-l-toe-strap",
            kind: "sweep",
            path: "M -0.064 -0.016 Q 0 0.022 0.064 -0.016",
            width: 0.022,
            thickness: 0.018,
            crossSection: "beveled",
            depth: 0.096,
            depthProfile: [-0.018, 0.016, -0.018],
            segments: 8,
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
            path: "M 0.082 -0.008 C 0.088 0.052 0.088 0.118 0.082 0.150",
            width: 0.044,
            thickness: 0.020,
            crossSection: "beveled",
            segments: 6,
            radialSegments: 22,
            material: "etchedSteel",
            parentSegment: "rightFoot",
          },
          {
            id: "sb-r-boot",
            kind: "sweep",
            path: "M -0.064 -0.008 C 0.024 0.032 0.108 0.010 0.158 -0.034",
            width: [0.116, 0.152, 0.122],
            thickness: 0.048,
            crossSection: "beveled",
            curvature: 0.26,
            plane: "yz",
            segments: 12,
            material: "etchedSteel",
            parentSegment: "rightFoot",
          },
          {
            id: "sb-r-sole",
            kind: "sweep",
            path: "M -0.066 -0.040 Q 0.040 -0.040 0.158 -0.040",
            width: [0.118, 0.154, 0.128],
            thickness: 0.020,
            crossSection: "beveled",
            plane: "yz",
            segments: 10,
            material: "darkSteel",
            parentSegment: "rightFoot",
          },
          {
            id: "sb-r-trim",
            kind: "lathe",
            path: "M 0.086 0.134 Q 0.092 0.146 0.086 0.158",
            width: 0.024,
            thickness: 0.016,
            crossSection: "beveled",
            segments: 4,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "rightFoot",
          },
          {
            id: "sb-r-ankle-strap",
            kind: "lathe",
            path: "M 0.086 0.006 L 0.088 0.022",
            width: 0.018,
            thickness: 0.014,
            crossSection: "beveled",
            segments: 2,
            radialSegments: 22,
            material: "filigreeGold",
            parentSegment: "rightFoot",
          },
          {
            id: "sb-r-toe-strap",
            kind: "sweep",
            path: "M -0.064 -0.016 Q 0 0.022 0.064 -0.016",
            width: 0.022,
            thickness: 0.018,
            crossSection: "beveled",
            depth: 0.096,
            depthProfile: [-0.018, 0.016, -0.018],
            segments: 8,
            material: "filigreeGold",
            parentSegment: "rightFoot",
          },
        ],
      },
      // Full dark-steel thigh cuisses & front-facing gold-trimmed diamond knee cops (zero bare white thighs!)
      {
        socket: "leftThigh",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "sb-l-cuisse",
            kind: "lathe",
            path: "M 0.076 -0.172 C 0.086 -0.108 0.088 -0.036 0.082 0.030",
            width: 0.044,
            thickness: 0.016,
            crossSection: "beveled",
            segments: 6,
            radialSegments: 22,
            material: "darkSteel",
            parentSegment: "leftThigh",
          },
          {
            id: "sb-l-knee-cop",
            kind: "lathe",
            path: "M 0.082 -0.180 Q 0.094 -0.152 0.084 -0.124",
            width: 0.028,
            thickness: 0.016,
            crossSection: "beveled",
            startAngle: Math.PI * 0.12,
            endAngle: Math.PI * 0.88,
            segments: 4,
            radialSegments: 18,
            material: "etchedSteel",
            parentSegment: "leftThigh",
          },
          {
            id: "sb-l-knee-gold",
            kind: "lathe",
            path: "M 0.088 -0.130 L 0.090 -0.118",
            width: 0.016,
            thickness: 0.012,
            crossSection: "beveled",
            startAngle: Math.PI * 0.12,
            endAngle: Math.PI * 0.88,
            segments: 2,
            radialSegments: 18,
            material: "filigreeGold",
            parentSegment: "leftThigh",
          },
          {
            id: "sb-l-knee-diamond",
            kind: "sweep",
            path: "M 0 -0.182 L 0 -0.126",
            width: [0.008, 0.056, 0.008],
            thickness: [0.010, 0.026, 0.010],
            crossSection: "beveled",
            depth: 0.094,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "leftThigh",
          },
        ],
      },
      {
        socket: "rightThigh",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        ribbons: [
          {
            id: "sb-r-cuisse",
            kind: "lathe",
            path: "M 0.076 -0.172 C 0.086 -0.108 0.088 -0.036 0.082 0.030",
            width: 0.044,
            thickness: 0.016,
            crossSection: "beveled",
            segments: 6,
            radialSegments: 22,
            material: "darkSteel",
            parentSegment: "rightThigh",
          },
          {
            id: "sb-r-knee-cop",
            kind: "lathe",
            path: "M 0.082 -0.180 Q 0.094 -0.152 0.084 -0.124",
            width: 0.028,
            thickness: 0.016,
            crossSection: "beveled",
            startAngle: Math.PI * 0.12,
            endAngle: Math.PI * 0.88,
            segments: 4,
            radialSegments: 18,
            material: "etchedSteel",
            parentSegment: "rightThigh",
          },
          {
            id: "sb-r-knee-gold",
            kind: "lathe",
            path: "M 0.088 -0.130 L 0.090 -0.118",
            width: 0.016,
            thickness: 0.012,
            crossSection: "beveled",
            startAngle: Math.PI * 0.12,
            endAngle: Math.PI * 0.88,
            segments: 2,
            radialSegments: 18,
            material: "filigreeGold",
            parentSegment: "rightThigh",
          },
          {
            id: "sb-r-knee-diamond",
            kind: "sweep",
            path: "M 0 -0.182 L 0 -0.126",
            width: [0.008, 0.056, 0.008],
            thickness: [0.010, 0.026, 0.010],
            crossSection: "beveled",
            depth: 0.094,
            segments: 6,
            material: "filigreeGold",
            parentSegment: "rightThigh",
          },
        ],
      },
    ],
  },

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
          // Heroic wide flowing tattered crimson cape — visibly flares behind BOTH legs/knees in Front view!
          {
            id: "rc-continuous-crimson",
            kind: "cape",
            topWidth: 0.44,
            bottomWidth: 0.88,
            length: CAPE_EXACT_LENGTH,
            flareDeg: 6.5,
            curveDepth: 0.046,
            pleats: 9,
            pleatDepth: 0.026,
            shoulderWrap: 0.056,
            scallop: 0.012,
            tatter: 0.044,
            uSegs: 56,
            vSegs: 24,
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
    name: "Gold Halo",
    category: "accessory",
    slot: "halo",
    slotGroup: "halo",
    sockets: ["head"],
    parts: [
      {
        socket: "head",
        offset: { position: [0, 0.65, -0.02], rotation: [-0.08, 0, 0] },
        animatedTag: "haloFloat",
        ribbons: [
          // Exactly ONE clean solid gold torus (tube radius ~0.008H = 0.0112) — zero blue squiggle!
          {
            id: "halo-gold-torus",
            kind: "lathe",
            path: "M 0.185 0.000 Q 0.196 0.011 0.185 0.022 Q 0.174 0.011 0.185 0.000",
            width: 0.022,
            thickness: 0.012,
            crossSection: "tubular",
            segments: 6,
            radialSegments: 32,
            material: "haloGold",
            parentSegment: "head",
          },
        ],
      },
    ],
  },

  // =========================================================================
  // FOREST RANGER ARCHETYPE GEAR (from archetypes/ranger-gear.js)
  // =========================================================================
  rangerLanternStaff: {
    id: "rangerLanternStaff",
    name: "Gnarled Oak Lantern Staff",
    category: "weapon",
    slot: "weapon",
    slotGroup: "weapon",
    sockets: ["gripR"],
    parts: [
      {
        socket: "gripR",
        offset: { position: [-0.04, 0.14, 0.06], rotation: [0, Math.PI, -0.24] },
        builder: (THREE, materialLibrary) => buildOakLanternStaff(THREE, materialLibrary),
      },
    ],
  },
  rangerCloak: {
    id: "rangerCloak",
    name: "Forest Ranger Hooded Cloak",
    category: "accessory",
    slot: "cape",
    slotGroup: "cape",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        animatedTag: "capePivot",
        builder: (THREE, materialLibrary) => buildRangerCloak(THREE, materialLibrary),
      },
    ],
  },
  rangerTunic: {
    id: "rangerTunic",
    name: "Forest Ranger Tunic & Scarf",
    category: "armor",
    slot: "chest",
    slotGroup: "chest",
    sockets: ["chest"],
    parts: [
      {
        socket: "chest",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => {
          const g = new THREE.Group();
          g.name = "ranger_tunic_bundle";
          const tunicParts = buildRangerTunicAndBelt(THREE, materialLibrary);
          tunicParts.chest.scale.set(0.80, 0.96, 0.78);
          for (const unused of [tunicParts.waist, tunicParts.shoulders?.left, tunicParts.shoulders?.right]) {
            unused?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); });
          }
          const scarf = buildRangerScarf(THREE, materialLibrary);
          scarf.scale.set(0.92, 0.94, 0.92);
          g.add(tunicParts.chest, scarf);
          return g;
        },
      },
    ],
  },
  rangerShoulders: {
    id: "rangerShoulders",
    name: "Ranger Sleeves & Bracers",
    category: "armor",
    slot: "shoulders",
    slotGroup: "shoulders",
    sockets: ["leftShoulder", "rightShoulder", "leftForearm", "rightForearm"],
    jointCoverMaterials: {
      leftShoulder: "clothOlive",
      rightShoulder: "clothOlive",
      leftElbow: "clothOlive",
      rightElbow: "clothOlive",
    },
    parts: [
      {
        socket: "leftShoulder",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => { const p = buildRangerTunicAndBelt(THREE, materialLibrary); for (const u of [p.chest, p.waist, p.shoulders?.right]) u?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); return p.shoulders.left; },
      },
      {
        socket: "rightShoulder",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => { const p = buildRangerTunicAndBelt(THREE, materialLibrary); for (const u of [p.chest, p.waist, p.shoulders?.left]) u?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); return p.shoulders.right; },
      },
      {
        socket: "leftForearm",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => { const p = buildRangerBracers(THREE, materialLibrary); for (const u of [p.right]) u?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); return p.left; },
      },
      {
        socket: "rightForearm",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => { const p = buildRangerBracers(THREE, materialLibrary); for (const u of [p.left]) u?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); return p.right; },
      },
    ],
  },
  rangerBoots: {
    id: "rangerBoots",
    name: "Laced Leather Ranger Boots",
    category: "armor",
    slot: "boots",
    slotGroup: "boots",
    sockets: ["leftFoot", "rightFoot"],
    jointCoverMaterials: {
      leftAnkle: "leatherDark",
      rightAnkle: "leatherDark",
    },
    parts: [
      {
        socket: "leftFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => { const p = buildRangerBoots(THREE, materialLibrary); for (const u of [p.right]) u?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); return p.left; },
      },
      {
        socket: "rightFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => { const p = buildRangerBoots(THREE, materialLibrary); for (const u of [p.left]) u?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); return p.right; },
      },
    ],
  },

  rangerTrousers: {
    id: "rangerTrousers",
    name: "Ranger Adventurer Trousers",
    category: "armor",
    slot: "trousers",
    slotGroup: "trousers",
    sockets: ["leftThigh", "rightThigh"],
    parts: [
      {
        socket: "leftThigh",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => { const p = buildRangerTrousers(THREE, materialLibrary); for (const u of [p.right]) u?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); return p.left; },
      },
      {
        socket: "rightThigh",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => { const p = buildRangerTrousers(THREE, materialLibrary); for (const u of [p.left]) u?.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); return p.right; },
      },
    ],
  },

  // =========================================================================
  // PURPLE ARCANE MAGE ARCHETYPE GEAR (from archetypes/mage-gear.js)
  // =========================================================================
  mageWizardCap: {
    id: "mageWizardCap",
    name: "Curled Purple Wizard Cap",
    category: "armor",
    slot: "head",
    slotGroup: "head",
    sockets: ["head"],
    hideBaseCap: true,
    eyeVariant: "violet",
    parts: [
      {
        socket: "head",
        offset: { position: [0, 0.085, 0], rotation: [-0.08, 0, 0] },
        builder: (_THREE, materialLibrary) => buildMageWizardCap(materialLibrary),
      },
    ],
  },
  mageCloak: {
    id: "mageCloak",
    name: "Royal Purple Embroidered Cloak",
    category: "accessory",
    slot: "cape",
    slotGroup: "cape",
    sockets: ["back"],
    parts: [
      {
        socket: "back",
        offset: { position: [0, 0.04, 0.075], rotation: [0, 0, 0] },
        animatedTag: "capePivot",
        builder: (_THREE, materialLibrary) => buildMageCloak(materialLibrary),
      },
    ],
  },
  mageRobes: {
    id: "mageRobes",
    name: "Arcane Mantle, Robes & Belt",
    category: "armor",
    slot: "chest",
    slotGroup: "chest",
    sockets: ["chest", "waist"],
    parts: [
      {
        socket: "chest",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (THREE, materialLibrary) => {
          const g = new THREE.Group();
          g.name = "mage_mantle_and_robes";
          const mantle = buildMageMantle(materialLibrary);
          mantle.position.y = -0.105;
          mantle.scale.set(0.94, 0.90, 0.94);
          g.add(mantle, buildMageRobes(materialLibrary));
          return g;
        },
      },
      {
        socket: "waist",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (_THREE, materialLibrary) => buildMageBelt(materialLibrary),
      },
    ],
  },
  mageSleeves: {
    id: "mageSleeves",
    name: "Arcane Mage Cuffed Sleeves",
    category: "armor",
    slot: "shoulders",
    slotGroup: "shoulders",
    sockets: ["leftForearm", "rightForearm"],
    jointCoverMaterials: {
      leftShoulder: "clothPurple",
      rightShoulder: "clothPurple",
      leftElbow: "clothPurple",
      rightElbow: "clothPurple",
    },
    parts: [
      {
        socket: "leftForearm",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (_THREE, materialLibrary) => buildMageSleeve("left", materialLibrary),
      },
      {
        socket: "rightForearm",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (_THREE, materialLibrary) => buildMageSleeve("right", materialLibrary),
      },
    ],
  },
  mageBoots: {
    id: "mageBoots",
    name: "Arcane Cuffed Leather Boots",
    category: "armor",
    slot: "boots",
    slotGroup: "boots",
    sockets: ["leftFoot", "rightFoot"],
    jointCoverMaterials: {
      leftAnkle: "leatherDark",
      rightAnkle: "leatherDark",
    },
    parts: [
      {
        socket: "leftFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (_THREE, materialLibrary) => buildMageBoot("left", materialLibrary),
      },
      {
        socket: "rightFoot",
        offset: { position: [0, 0, 0], rotation: [0, 0, 0] },
        builder: (_THREE, materialLibrary) => buildMageBoot("right", materialLibrary),
      },
    ],
  },
  mageAmethystStaff: {
    id: "mageAmethystStaff",
    name: "Amethyst Crystal Staff",
    category: "weapon",
    slot: "weapon",
    slotGroup: "weapon",
    sockets: ["gripR"],
    parts: [
      {
        socket: "gripR",
        offset: { position: [-0.04, 0.02, 0.04], rotation: [0, 0, -0.06] },
        builder: (_THREE, materialLibrary) => buildMageStaff(materialLibrary),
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
  { id: "halo",               displayName: "Filigree Halo",    slot: "halo" },
  { id: "rangerLanternStaff", displayName: "Oak Lantern Staff",slot: "weapon" },
  { id: "rangerCloak",        displayName: "Ranger Cloak",     slot: "cape" },
  { id: "rangerTunic",        displayName: "Ranger Tunic",     slot: "chest" },
  { id: "rangerShoulders",    displayName: "Ranger Sleeves",   slot: "shoulders" },
  { id: "rangerBoots",        displayName: "Laced Boots",      slot: "boots" },
  { id: "rangerTrousers",     displayName: "Ranger Trousers",  slot: "trousers" },
  { id: "mageWizardCap",      displayName: "Wizard Cap",       slot: "head" },
  { id: "mageCloak",          displayName: "Arcane Cloak",     slot: "cape" },
  { id: "mageRobes",          displayName: "Arcane Robes",     slot: "chest" },
  { id: "mageSleeves",        displayName: "Arcane Sleeves",   slot: "shoulders" },
  { id: "mageBoots",          displayName: "Arcane Boots",     slot: "boots" },
  { id: "mageAmethystStaff",  displayName: "Amethyst Staff",   slot: "weapon" },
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

  // Optional inner grip/hold correction: the outer socket group keeps its
  // canonical identity transform (handle centered at the socket origin) while
  // the sculpted meshes are re-oriented inside it so the item sits properly in
  // the hand (Knight broadsword blade down & forward-outward, kite shield held
  // forward of the left forearm).
  let content = group;
  if (part.gripAdjust) {
    content = new THREE.Group();
    content.name = `${group.name}_gripAdjust`;
    if (part.gripAdjust.position) content.position.set(...part.gripAdjust.position);
    if (part.gripAdjust.rotation) content.rotation.set(...part.gripAdjust.rotation);
    content.userData = { gripAdjust: true, itemId };
    group.add(content);
  }

  if (typeof part.builder === "function") {
    const built = part.builder(THREE, materialLibrary);
    if (built) content.add(built);
  } else if (Array.isArray(part.ribbons)) {
    for (const rDef of part.ribbons) {
      const mesh = buildRibbonMesh(THREE, rDef, materialLibrary);
      content.add(mesh);
    }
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
    let hideBaseCap = false;
    let eyeVariant = "espresso";
    for (const entry of slotMap.values()) {
      if (entry.def.hideBaseCap) hideBaseCap = true;
      if (entry.def.eyeVariant) eyeVariant = entry.def.eyeVariant;
    }
    if (typeof rig.setBaseCapVisible === "function") {
      rig.setBaseCapVisible(!hideBaseCap);
    }
    if (typeof rig.setEyeVariant === "function") {
      rig.setEyeVariant(eyeVariant);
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
