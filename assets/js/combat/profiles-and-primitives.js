/**
 * Data-Driven Combat Profiles, Weapons, Elements, and Composable Primitives.
 * Zero rendering logic; pure simulation & choreography configuration.
 */

export const MOVEMENT_PRIMITIVES = Object.freeze({
  dash: Object.freeze({
    id: "dash",
    label: "Dash",
    displacementX: 118,
    displacementY: 0,
    durationMs: 170,
    iFrames: false,
    grounded: true,
    arcHeight: 0,
    tags: ["gapclose", "linear", "burst"],
  }),
  leap: Object.freeze({
    id: "leap",
    label: "Leap",
    displacementX: 132,
    displacementY: -78,
    durationMs: 280,
    iFrames: false,
    grounded: false,
    arcHeight: 84,
    tags: ["aerial", "commit", "heavy"],
  }),
  spin: Object.freeze({
    id: "spin",
    label: "Spin",
    displacementX: 46,
    displacementY: 0,
    durationMs: 240,
    iFrames: false,
    grounded: true,
    arcHeight: 0,
    rotations: 1.5,
    tags: ["radial", "momentum", "whirl"],
  }),
  slam: Object.freeze({
    id: "slam",
    label: "Slam",
    displacementX: 54,
    displacementY: 36,
    durationMs: 260,
    iFrames: false,
    grounded: true,
    arcHeight: 42,
    tags: ["heavy", "shockwave", "impact"],
  }),
  roll: Object.freeze({
    id: "roll",
    label: "Roll",
    displacementX: 98,
    displacementY: 0,
    durationMs: 190,
    iFrames: true,
    grounded: true,
    arcHeight: 6,
    tags: ["evasive", "agile", "reposition"],
  }),
  teleport: Object.freeze({
    id: "teleport",
    label: "Teleport",
    displacementX: 165,
    displacementY: -12,
    durationMs: 135,
    iFrames: true,
    grounded: false,
    arcHeight: 0,
    tags: ["arcane", "blink", "instant"],
  }),
});

export const ATTACK_PRIMITIVES = Object.freeze({
  slash: Object.freeze({
    id: "slash",
    label: "Slash",
    shape: "arc",
    baseDamage: 20,
    baseStagger: 16,
    baseReach: 88,
    arcSpan: 1.75,
    knockbackX: 145,
    knockbackY: -40,
    hitstopMs: 42,
    tags: ["melee", "arc", "blade"],
  }),
  thrust: Object.freeze({
    id: "thrust",
    label: "Thrust",
    shape: "box",
    baseDamage: 22,
    baseStagger: 18,
    baseReach: 108,
    arcSpan: 0.35,
    knockbackX: 190,
    knockbackY: -22,
    hitstopMs: 48,
    tags: ["melee", "linear", "pierce"],
  }),
  cleave: Object.freeze({
    id: "cleave",
    label: "Cleave",
    shape: "arc",
    baseDamage: 30,
    baseStagger: 28,
    baseReach: 104,
    arcSpan: 2.35,
    knockbackX: 220,
    knockbackY: -95,
    hitstopMs: 68,
    tags: ["melee", "heavy", "wide"],
  }),
  projectile: Object.freeze({
    id: "projectile",
    label: "Projectile",
    shape: "ray",
    baseDamage: 16,
    baseStagger: 10,
    baseReach: 295,
    arcSpan: 0.25,
    knockbackX: 110,
    knockbackY: -18,
    hitstopMs: 22,
    projectileSpeed: 540,
    projectileCount: 1,
    tags: ["ranged", "missile"],
  }),
  radialBurst: Object.freeze({
    id: "radialBurst",
    label: "Radial Burst",
    shape: "circle",
    baseDamage: 24,
    baseStagger: 24,
    baseReach: 118,
    arcSpan: Math.PI * 2,
    knockbackX: 175,
    knockbackY: -70,
    hitstopMs: 52,
    tags: ["aoe", "radial", "zone"],
  }),
  counter: Object.freeze({
    id: "counter",
    label: "Counter",
    shape: "arc",
    baseDamage: 26,
    baseStagger: 36,
    baseReach: 86,
    arcSpan: 1.55,
    knockbackX: 235,
    knockbackY: -65,
    hitstopMs: 85,
    parryWindowMs: 210,
    tags: ["defensive", "parry", "riposte"],
  }),
});

export const CHOREOGRAPHY_MODIFIERS = Object.freeze({
  rotation: Object.freeze({
    id: "rotation",
    label: "Rotation",
    spinTurns: 1.0,
    arcScale: 1.32,
    executionScale: 1.12,
    damageScale: 1.08,
  }),
  delays: Object.freeze({
    id: "delays",
    label: "Delayed Feint",
    anticipationScale: 1.34,
    damageScale: 1.18,
    staggerScale: 1.22,
    feintPauseMs: 95,
  }),
  reversals: Object.freeze({
    id: "reversals",
    label: "Backstep Reversal",
    reverseDisplacement: true,
    arcFlip: true,
    recoveryScale: 0.9,
    damageScale: 1.05,
  }),
  repeatedStrikes: Object.freeze({
    id: "repeatedStrikes",
    label: "Repeated Strikes",
    strikeCount: 2,
    executionScale: 1.24,
    damageScale: 0.66, // per strike (net ~1.32x)
    staggerScale: 0.72,
  }),
});

export const ABILITY_BEHAVIORS = Object.freeze({
  chain: Object.freeze({
    id: "chain",
    label: "Chain",
    maxJumps: 3,
    jumpRange: 175,
    decay: 0.74,
    costBonus: 8,
  }),
  split: Object.freeze({
    id: "split",
    label: "Split",
    splitCount: 3,
    spreadRad: 0.34,
    damageScale: 0.58,
    costBonus: 7,
  }),
  pull: Object.freeze({
    id: "pull",
    label: "Pull",
    pullStrength: 240,
    pullRadius: 155,
    durationMs: 1400,
    costBonus: 9,
  }),
  trap: Object.freeze({
    id: "trap",
    label: "Trap",
    zoneRadius: 82,
    durationMs: 2600,
    tickMs: 420,
    costBonus: 8,
  }),
  summon: Object.freeze({
    id: "summon",
    label: "Summon",
    zoneRadius: 96,
    durationMs: 2800,
    pulseMs: 650,
    costBonus: 11,
  }),
  reflect: Object.freeze({
    id: "reflect",
    label: "Reflect",
    reflectWindowMs: 260,
    reflectMultiplier: 1.25,
    costBonus: 6,
  }),
});

export const ELEMENTS = Object.freeze({
  physical: Object.freeze({
    id: "physical",
    label: "Physical",
    primaryColor: "#e2e8f0",
    secondaryColor: "#94a3b8",
    accentColor: "#f8fafc",
    ribbonFlavor: "steel",
    gameplayRule: "Crisp kinetic impact with clean stagger and knockback.",
    statusEffect: null,
    damageMultiplier: 1.0,
    staggerMultiplier: 1.08,
  }),
  divine: Object.freeze({
    id: "divine",
    label: "Divine",
    primaryColor: "#fde047",
    secondaryColor: "#f59e0b",
    accentColor: "#fffbeb",
    ribbonFlavor: "radiantGold",
    gameplayRule: "High-stagger radiant shockwaves and guard-breaking pillars.",
    statusEffect: { type: "radiant", durationMs: 1200, bonusStagger: 12 },
    damageMultiplier: 1.12,
    staggerMultiplier: 1.28,
  }),
  arcane: Object.freeze({
    id: "arcane",
    label: "Arcane",
    primaryColor: "#c084fc",
    secondaryColor: "#7c3aed",
    accentColor: "#f3e8ff",
    ribbonFlavor: "runeSilk",
    gameplayRule: "Homing rune trajectories, summon circles, and blink displacement.",
    statusEffect: { type: "arcaneMark", durationMs: 1800, damageAmp: 1.12 },
    damageMultiplier: 1.08,
    staggerMultiplier: 0.94,
  }),
  fire: Object.freeze({
    id: "fire",
    label: "Fire",
    primaryColor: "#fb923c",
    secondaryColor: "#ef4444",
    accentColor: "#fef08a",
    ribbonFlavor: "flameRibbon",
    gameplayRule: "Leaves lingering burning zones that tick DoT and build ignition stacks toward explosion.",
    statusEffect: { type: "burn", durationMs: 2600, tickMs: 450, tickDamage: 4, ignitionThreshold: 2 },
    zoneSpec: { kind: "burnZone", radius: 74, durationMs: 2800, tickMs: 450, tickDamage: 5 },
    damageMultiplier: 1.14,
    staggerMultiplier: 0.96,
  }),
  ice: Object.freeze({
    id: "ice",
    label: "Ice",
    primaryColor: "#38bdf8",
    secondaryColor: "#0284c7",
    accentColor: "#e0f2fe",
    ribbonFlavor: "frostCrystal",
    gameplayRule: "Chills and freezes targets solid; striking a frozen target triggers Ice Shatter bonus burst.",
    statusEffect: { type: "freeze", durationMs: 1450, shatterBonusMultiplier: 1.65, shatterRadius: 88 },
    damageMultiplier: 0.98,
    staggerMultiplier: 1.15,
  }),
  lightning: Object.freeze({
    id: "lightning",
    label: "Lightning",
    primaryColor: "#facc15",
    secondaryColor: "#38bdf8",
    accentColor: "#fef9c3",
    ribbonFlavor: "arcLightning",
    gameplayRule: "Chains arcs across nearby enemies with decaying damage and micro-stagger.",
    statusEffect: { type: "shock", durationMs: 950, microStaggerMs: 170 },
    chainSpec: { maxJumps: 3, jumpRange: 185, decay: 0.75 },
    damageMultiplier: 1.06,
    staggerMultiplier: 1.12,
  }),
  mycelium: Object.freeze({
    id: "mycelium",
    label: "Mycelium",
    primaryColor: "#4ade80",
    secondaryColor: "#16a34a",
    accentColor: "#ecfdf5",
    ribbonFlavor: "mycelialTendril",
    gameplayRule: "Roots targets in place with white fungal threads and spreads lingering spore patches.",
    statusEffect: { type: "root", durationMs: 1650, spreadRadius: 72 },
    zoneSpec: { kind: "sporeZone", radius: 84, durationMs: 3000, tickMs: 500, tickDamage: 4, slowFactor: 0.58 },
    damageMultiplier: 1.0,
    staggerMultiplier: 1.04,
  }),
  gravity: Object.freeze({
    id: "gravity",
    label: "Gravity",
    primaryColor: "#a855f7",
    secondaryColor: "#312e81",
    accentColor: "#e9d5ff",
    ribbonFlavor: "voidRibbon",
    gameplayRule: "Pulls and displaces targets inward into a vortex, then collapses with implosion shock.",
    statusEffect: { type: "pull", durationMs: 1400, pullStrength: 265 },
    zoneSpec: { kind: "gravityWell", radius: 138, durationMs: 1600, tickMs: 100, pullStrength: 265, collapseDamage: 16 },
    damageMultiplier: 1.04,
    staggerMultiplier: 1.2,
  }),
});

export const WEAPONS = Object.freeze({
  claymore: Object.freeze({
    id: "claymore",
    name: "Greatsword Claymore",
    category: "heavy_melee",
    reach: 112,
    minRange: 18,
    trajectory: "arc",
    timing: Object.freeze({ anticipationScale: 1.28, executionScale: 1.15, recoveryScale: 1.25 }),
    baseDamage: 28,
    staggerPower: 30,
    availableCombos: ["claymore_arc_slash", "divine_smite", "flame_whirl", "perfect_parry"],
    allowedAttackPrimitives: ["slash", "cleave", "counter", "radialBurst"],
    allowedMovementPrimitives: ["dash", "leap", "spin", "slam"],
    ribbonStyle: "metallicBlade",
  }),
  swordAndShield: Object.freeze({
    id: "swordAndShield",
    name: "Vanguard Sword & Shield",
    category: "defense_melee",
    reach: 88,
    minRange: 12,
    trajectory: "thrust",
    timing: Object.freeze({ anticipationScale: 1.04, executionScale: 0.96, recoveryScale: 0.98 }),
    baseDamage: 21,
    staggerPower: 26,
    availableCombos: ["shield_bash_shockwave", "perfect_parry", "claymore_arc_slash", "divine_smite"],
    allowedAttackPrimitives: ["slash", "thrust", "counter", "radialBurst"],
    allowedMovementPrimitives: ["dash", "slam", "leap"],
    ribbonStyle: "metallicGuard",
  }),
  oakLanternStaff: Object.freeze({
    id: "oakLanternStaff",
    name: "Oak Lantern Staff",
    category: "nature_hybrid",
    reach: 106,
    minRange: 20,
    trajectory: "radial",
    timing: Object.freeze({ anticipationScale: 0.94, executionScale: 0.92, recoveryScale: 0.9 }),
    baseDamage: 19,
    staggerPower: 18,
    availableCombos: ["mycelium_root_snare", "spore_cloud_burst", "overgrowth", "heal_spores"],
    allowedAttackPrimitives: ["slash", "thrust", "radialBurst", "projectile"],
    allowedMovementPrimitives: ["dash", "roll", "spin", "leap"],
    ribbonStyle: "mycelialTendril",
  }),
  longbow: Object.freeze({
    id: "longbow",
    name: "Briarwood Longbow",
    category: "ranged",
    reach: 310,
    minRange: 75,
    trajectory: "ranged",
    timing: Object.freeze({ anticipationScale: 0.88, executionScale: 0.82, recoveryScale: 0.86 }),
    baseDamage: 18,
    staggerPower: 14,
    availableCombos: ["piercing_arrow_volley", "mycelium_root_snare", "dash_trail", "overgrowth"],
    allowedAttackPrimitives: ["projectile", "radialBurst"],
    allowedMovementPrimitives: ["roll", "dash", "leap"],
    ribbonStyle: "windLeaf",
  }),
  arcaneStaff: Object.freeze({
    id: "arcaneStaff",
    name: "Astral Rune Staff",
    category: "caster",
    reach: 300,
    minRange: 80,
    trajectory: "orbital",
    timing: Object.freeze({ anticipationScale: 1.06, executionScale: 0.9, recoveryScale: 0.95 }),
    baseDamage: 22,
    staggerPower: 16,
    availableCombos: ["arcane_bolt_barrage", "rune_circle_summon", "gravity_well", "blink_step", "meteor_call"],
    allowedAttackPrimitives: ["projectile", "radialBurst", "counter"],
    allowedMovementPrimitives: ["teleport", "dash", "spin"],
    ribbonStyle: "arcaneRune",
  }),
  twinDaggers: Object.freeze({
    id: "twinDaggers",
    name: "Sporefang Twin Daggers",
    category: "agile_melee",
    reach: 74,
    minRange: 8,
    trajectory: "arc",
    timing: Object.freeze({ anticipationScale: 0.72, executionScale: 0.74, recoveryScale: 0.75 }),
    baseDamage: 15,
    staggerPower: 12,
    availableCombos: ["dash_trail", "spore_cloud_burst", "ice_shatter", "ignition_explosion"],
    allowedAttackPrimitives: ["slash", "thrust", "counter"],
    allowedMovementPrimitives: ["dash", "roll", "spin", "leap"],
    ribbonStyle: "swiftRibbon",
  }),
});

export const CHARACTER_PROFILES = Object.freeze({
  paladinChampion: Object.freeze({
    id: "paladinChampion",
    name: "Paladin Champion",
    archetype: "armored_vanguard",
    title: "Armored Mushroom Knight",
    preferredRange: Object.freeze({ min: 18, ideal: 76, max: 118 }),
    aggression: 0.74,
    mobility: 0.44,
    moveSpeed: 195,
    weight: 1.45,
    maxHp: 145,
    maxEnergy: 100,
    defensiveHabits: Object.freeze({
      blockRate: 0.62,
      parryWindowMs: 220,
      dodgeRate: 0.16,
      guardBreakResist: 0.85,
    }),
    weaponPreferences: Object.freeze([
      { weaponId: "claymore", weight: 1.0 },
      { weaponId: "swordAndShield", weight: 0.92 },
      { weaponId: "oakLanternStaff", weight: 0.3 },
    ]),
    defaultWeaponId: "claymore",
    elementalAffinity: Object.freeze({ primary: "divine", secondary: "fire" }),
    attackRhythm: Object.freeze({
      cadenceMs: 920,
      comboLength: 2,
      anticipationBias: 1.26,
      executionBias: 1.12,
      recoveryBias: 1.22,
      burstiness: 0.38,
    }),
    choreographyWeights: Object.freeze({
      movement: { slam: 0.34, dash: 0.24, leap: 0.22, spin: 0.14, roll: 0.04, teleport: 0.02 },
      attack: { cleave: 0.36, slash: 0.28, counter: 0.2, thrust: 0.1, radialBurst: 0.06, projectile: 0.0 },
      modifier: { delays: 0.38, rotation: 0.28, repeatedStrikes: 0.18, reversals: 0.16 },
      behavior: { reflect: 0.34, trap: 0.24, pull: 0.16, chain: 0.12, summon: 0.08, split: 0.06 },
      stanceLean: 0.18,
      strideGravity: 1.35,
      hoverAmplitude: 0,
    }),
    vfxIdentity: Object.freeze({
      ribbonStyle: "metallicBlade",
      palette: Object.freeze(["#f8fafc", "#fde047", "#f59e0b"]),
      trailWidth: 16,
      materialFlavor: "brushed_steel_gold",
    }),
    signatureMoveIds: Object.freeze([
      "claymore_arc_slash",
      "shield_bash_shockwave",
      "perfect_parry",
      "divine_smite",
    ]),
  }),

  rangerHero: Object.freeze({
    id: "rangerHero",
    name: "Forest Ranger",
    archetype: "nimble_skirmisher",
    title: "Mycelial Woodsman",
    preferredRange: Object.freeze({ min: 65, ideal: 155, max: 285 }),
    aggression: 0.68,
    mobility: 0.86,
    moveSpeed: 290,
    weight: 0.92,
    maxHp: 115,
    maxEnergy: 100,
    defensiveHabits: Object.freeze({
      blockRate: 0.24,
      parryWindowMs: 150,
      dodgeRate: 0.66,
      guardBreakResist: 0.48,
    }),
    weaponPreferences: Object.freeze([
      { weaponId: "oakLanternStaff", weight: 1.0 },
      { weaponId: "longbow", weight: 0.96 },
      { weaponId: "twinDaggers", weight: 0.82 },
    ]),
    defaultWeaponId: "oakLanternStaff",
    elementalAffinity: Object.freeze({ primary: "mycelium", secondary: "ice" }),
    attackRhythm: Object.freeze({
      cadenceMs: 560,
      comboLength: 4,
      anticipationBias: 0.78,
      executionBias: 0.82,
      recoveryBias: 0.8,
      burstiness: 0.84,
    }),
    choreographyWeights: Object.freeze({
      movement: { roll: 0.34, dash: 0.3, leap: 0.18, spin: 0.14, slam: 0.03, teleport: 0.01 },
      attack: { projectile: 0.32, slash: 0.24, radialBurst: 0.22, thrust: 0.14, counter: 0.06, cleave: 0.02 },
      modifier: { repeatedStrikes: 0.38, reversals: 0.32, rotation: 0.18, delays: 0.12 },
      behavior: { trap: 0.34, split: 0.3, summon: 0.16, chain: 0.1, pull: 0.06, reflect: 0.04 },
      stanceLean: 0.34,
      strideGravity: 0.92,
      hoverAmplitude: 2,
    }),
    vfxIdentity: Object.freeze({
      ribbonStyle: "mycelialTendril",
      palette: Object.freeze(["#4ade80", "#dcfce7", "#f59e0b"]),
      trailWidth: 11,
      materialFlavor: "mycelium_leaf_wind",
    }),
    signatureMoveIds: Object.freeze([
      "mycelium_root_snare",
      "spore_cloud_burst",
      "piercing_arrow_volley",
      "overgrowth",
    ]),
  }),

  arcaneSage: Object.freeze({
    id: "arcaneSage",
    name: "Arcane Sage",
    archetype: "nimble_caster",
    title: "Astral Spore Weaver",
    preferredRange: Object.freeze({ min: 130, ideal: 225, max: 320 }),
    aggression: 0.62,
    mobility: 0.76,
    moveSpeed: 248,
    weight: 0.78,
    maxHp: 100,
    maxEnergy: 120,
    defensiveHabits: Object.freeze({
      blockRate: 0.28,
      parryWindowMs: 140,
      dodgeRate: 0.56,
      guardBreakResist: 0.42,
    }),
    weaponPreferences: Object.freeze([
      { weaponId: "arcaneStaff", weight: 1.0 },
      { weaponId: "oakLanternStaff", weight: 0.58 },
      { weaponId: "twinDaggers", weight: 0.35 },
    ]),
    defaultWeaponId: "arcaneStaff",
    elementalAffinity: Object.freeze({ primary: "arcane", secondary: "gravity" }),
    attackRhythm: Object.freeze({
      cadenceMs: 740,
      comboLength: 3,
      anticipationBias: 1.02,
      executionBias: 0.88,
      recoveryBias: 0.94,
      burstiness: 0.68,
    }),
    choreographyWeights: Object.freeze({
      movement: { teleport: 0.44, dash: 0.2, spin: 0.16, roll: 0.12, leap: 0.06, slam: 0.02 },
      attack: { projectile: 0.42, radialBurst: 0.34, counter: 0.12, thrust: 0.06, slash: 0.04, cleave: 0.02 },
      modifier: { delays: 0.3, rotation: 0.28, reversals: 0.24, repeatedStrikes: 0.18 },
      behavior: { summon: 0.28, pull: 0.26, chain: 0.22, split: 0.14, reflect: 0.06, trap: 0.04 },
      stanceLean: -0.06,
      strideGravity: 0.65,
      hoverAmplitude: 8,
    }),
    vfxIdentity: Object.freeze({
      ribbonStyle: "arcaneRune",
      palette: Object.freeze(["#c084fc", "#38bdf8", "#f3e8ff"]),
      trailWidth: 13,
      materialFlavor: "astral_silk_rune",
    }),
    signatureMoveIds: Object.freeze([
      "arcane_bolt_barrage",
      "rune_circle_summon",
      "gravity_well",
      "blink_step",
      "meteor_call",
    ]),
  }),
});

export const CHARACTER_IDS = Object.freeze(Object.keys(CHARACTER_PROFILES));
export const WEAPON_IDS = Object.freeze(Object.keys(WEAPONS));
export const ELEMENT_IDS = Object.freeze(Object.keys(ELEMENTS));
export const CORE_ELEMENT_IDS = Object.freeze(["fire", "ice", "lightning", "mycelium", "gravity"]);

export function getCharacterProfile(characterId) {
  return CHARACTER_PROFILES[characterId] || CHARACTER_PROFILES.paladinChampion;
}

export function getWeapon(weaponId) {
  return WEAPONS[weaponId] || WEAPONS.claymore;
}

export function getElement(elementId) {
  return ELEMENTS[elementId] || ELEMENTS.physical;
}

/**
 * Returns the subset of moves compatible with a given character + weapon pairing.
 * Changing equipped weapon dynamically updates available combos, reach, and timing.
 */
export function getAvailableMoveIdsForLoadout(characterId, weaponId, allMoves) {
  const profile = getCharacterProfile(characterId);
  const weapon = getWeapon(weaponId || profile.defaultWeaponId);
  const allowedAttacks = new Set(weapon.allowedAttackPrimitives);
  const comboSet = new Set(weapon.availableCombos);
  const sigSet = new Set(profile.signatureMoveIds);
  const available = [];

  for (const move of allMoves) {
    if (!move) continue;
    if (move.category === "utility") {
      available.push(move.id);
      continue;
    }
    if (comboSet.has(move.id)) {
      available.push(move.id);
      continue;
    }
    const compatWeapons = move.compatibleWeapons;
    if (Array.isArray(compatWeapons) && compatWeapons.includes(weapon.id)) {
      available.push(move.id);
      continue;
    }
    const attackPrim = move.primitives?.attack?.[0];
    if (attackPrim && allowedAttacks.has(attackPrim) && (move.category === "elemental" || move.category === "procedural")) {
      available.push(move.id);
      continue;
    }
    if (sigSet.has(move.id) && (!compatWeapons || compatWeapons.includes(weapon.id))) {
      available.push(move.id);
    }
  }
  return available;
}
