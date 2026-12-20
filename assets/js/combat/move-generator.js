/**
 * Deterministic Seeded Procedural Move Generator.
 * Combines character combat profiles, weapon envelopes, elemental rules,
 * movement primitives, attack primitives, choreography modifiers, and ability behaviors
 * into fixed, validated, JSON-serializable move definitions.
 */

import {
  MOVEMENT_PRIMITIVES,
  ATTACK_PRIMITIVES,
  CHOREOGRAPHY_MODIFIERS,
  ABILITY_BEHAVIORS,
  getCharacterProfile,
  getWeapon,
  getElement,
} from "./profiles-and-primitives.js";
import {
  MOVE_SCHEMA_VERSION,
  buildArcWeaponPath,
  buildLinearWeaponPath,
  buildOverheadWeaponPath,
  buildSpinWeaponPath,
  computeMoveTimeline,
} from "./move-format.js";
import { validateMove } from "./move-validator.js";

function fnv1a32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(rng, entries) {
  const total = entries.reduce((sum, e) => sum + Math.max(0, e.weight), 0);
  if (total <= 0) return entries[0]?.item;
  let r = rng() * total;
  for (const e of entries) {
    r -= Math.max(0, e.weight);
    if (r <= 0) return e.item;
  }
  return entries[entries.length - 1]?.item;
}

const ELEMENT_PREFIX = {
  fire: ["Cinder", "Blazing", "Solar", "Pyre", "Scorch"],
  ice: ["Glacial", "Rime", "Frost", "Crystal", "Hoar"],
  lightning: ["Voltaic", "Storm", "Arc", "Tempest", "Thunder"],
  mycelium: ["Spore", "Briar", "Fungal", "Thorn", "Canopy"],
  gravity: ["Astral", "Void", "Singularity", "Eclipse", "Umbral"],
  divine: ["Radiant", "Sunlit", "Aegis", "Gilded", "Sanctified"],
  arcane: ["Runic", "Ether", "Starlit", "Sigil", "Prism"],
  physical: ["Iron", "Tempered", "Vanguard", "Kinetic", "Gale"],
};

const ATTACK_NOUN = {
  slash: ["Arc", "Sweep", "Reaver", "Edge"],
  thrust: ["Lance", "Skewer", "Piercer", "Lunge"],
  cleave: ["Breaker", "Sundering", "Guillotine", "Cleave"],
  projectile: ["Volley", "Barrage", "Comet", "Bolts"],
  radialBurst: ["Nova", "Pulse", "Tempest", "Eruption"],
  counter: ["Riposte", "Reprisal", "Aegis", "Deflection"],
};

function buildWeaponPathFor(attackId, weapon, reach, modIds, dispX) {
  const speedScale = 1 / Math.max(0.6, weapon.timing.executionScale);
  const hasSpin = modIds.includes("rotation");
  const hasRev = modIds.includes("reversals");

  if (hasSpin || attackId === "radialBurst") {
    return buildSpinWeaponPath({
      reach: Math.min(reach, 118),
      turns: hasSpin ? 1.5 : 1.0,
      steps: 8,
      speedScale,
    });
  }
  if (attackId === "thrust" || attackId === "projectile") {
    return buildLinearWeaponPath({
      startX: hasRev ? 36 : 16,
      endX: Math.min(130, Math.max(68, reach * 0.85)),
      y: -36,
      angle: 0,
      steps: 6,
      speedScale,
    });
  }
  if (attackId === "cleave") {
    return buildOverheadWeaponPath({
      reach: Math.min(120, reach),
      steps: 7,
      speedScale,
    });
  }
  return buildArcWeaponPath({
    reach: Math.min(116, reach),
    startAngle: hasRev ? 1.2 : -1.5,
    endAngle: hasRev ? -1.35 : 1.2,
    centerY: -36,
    steps: 7,
    speedScale,
  });
}

function buildCollisionShapes(attackId, weapon, reach, hasSpin) {
  if (attackId === "projectile") {
    return [{ type: "ray", offsetX: 28, offsetY: -38, width: Math.round(reach), height: 52, angle: 0 }];
  }
  if (attackId === "radialBurst" || hasSpin) {
    return [{ type: "circle", offsetX: Math.round(Math.min(48, reach * 0.3)), offsetY: -30, radius: Math.round(Math.min(132, reach * 0.96)) }];
  }
  if (attackId === "thrust") {
    return [{ type: "box", offsetX: Math.round(reach * 0.56), offsetY: -34, width: Math.round(reach * 0.92), height: 52, angle: 0 }];
  }
  const span = attackId === "cleave" ? 2.3 : 1.8;
  return [{ type: "arc", offsetX: Math.round(reach * 0.32), offsetY: -34, radius: Math.round(reach), angle: 0, arcSpan: span }];
}

/**
 * Generate a deterministic, validated procedural move definition.
 */
export function generateMove(rawConfig = {}) {
  const character = getCharacterProfile(rawConfig.characterId || "paladinChampion");
  const weapon = getWeapon(rawConfig.weaponId || character.defaultWeaponId);
  const elementId = rawConfig.element || character.elementalAffinity.primary;
  const element = getElement(elementId);
  const seed = Number.isFinite(Number(rawConfig.seed)) ? Number(rawConfig.seed) : 1337;
  const styleBias = rawConfig.styleBias || "balanced"; // balanced | aggressive | defensive | agile | heavy

  const normalizedConfig = {
    characterId: character.id,
    weaponId: weapon.id,
    element: element.id,
    seed,
    styleBias,
  };

  const hashInput = JSON.stringify(normalizedConfig);
  const rng = mulberry32(fnv1a32(hashInput));

  // 1. Choose movement primitive(s) filtered by weapon & weighted by character profile
  const allowedMoves = weapon.allowedMovementPrimitives.filter((id) => MOVEMENT_PRIMITIVES[id]);
  const moveEntries = (allowedMoves.length ? allowedMoves : Object.keys(MOVEMENT_PRIMITIVES)).map((id) => {
    let w = character.choreographyWeights.movement[id] ?? 0.1;
    if (styleBias === "agile" && (id === "roll" || id === "dash" || id === "teleport")) w *= 1.8;
    if (styleBias === "heavy" && (id === "slam" || id === "leap")) w *= 1.8;
    return { item: id, weight: Math.max(0.02, w) };
  });
  const primaryMoveId = pickWeighted(rng, moveEntries);
  const movePrim = MOVEMENT_PRIMITIVES[primaryMoveId];

  // 2. Choose attack primitive filtered by weapon & weighted by character profile
  const allowedAttacks = weapon.allowedAttackPrimitives.filter((id) => ATTACK_PRIMITIVES[id]);
  const attackEntries = (allowedAttacks.length ? allowedAttacks : Object.keys(ATTACK_PRIMITIVES)).map((id) => {
    let w = character.choreographyWeights.attack[id] ?? 0.12;
    if (styleBias === "defensive" && id === "counter") w *= 2.4;
    if (styleBias === "aggressive" && (id === "cleave" || id === "slash" || id === "projectile")) w *= 1.5;
    return { item: id, weight: Math.max(0.02, w) };
  });
  const primaryAttackId = pickWeighted(rng, attackEntries);
  const attackPrim = ATTACK_PRIMITIVES[primaryAttackId];

  // 3. Choose 1 choreography modifier weighted by character profile
  const modEntries = Object.keys(CHOREOGRAPHY_MODIFIERS).map((id) => ({
    item: id,
    weight: Math.max(0.04, character.choreographyWeights.modifier[id] ?? 0.2),
  }));
  const modId = pickWeighted(rng, modEntries);
  const mod = CHOREOGRAPHY_MODIFIERS[modId];

  // 4. Choose 1 ability behavior aligned with element & profile
  const behaviorEntries = Object.keys(ABILITY_BEHAVIORS).map((id) => {
    let w = character.choreographyWeights.behavior[id] ?? 0.1;
    if (element.id === "lightning" && id === "chain") w *= 3.5;
    if (element.id === "gravity" && id === "pull") w *= 3.5;
    if (element.id === "mycelium" && id === "trap") w *= 3.0;
    if (element.id === "fire" && id === "trap") w *= 2.2;
    if (primaryAttackId === "projectile" && id === "split") w *= 2.5;
    if (primaryAttackId === "counter" && id === "reflect") w *= 3.0;
    return { item: id, weight: Math.max(0.02, w) };
  });
  const behaviorId = pickWeighted(rng, behaviorEntries);
  const behavior = ABILITY_BEHAVIORS[behaviorId];

  // 5. Compute timings strictly shaped by character attackRhythm + weapon timing + modifier
  const rhythm = character.attackRhythm;
  const antMs = Math.round(
    145 * rhythm.anticipationBias * weapon.timing.anticipationScale * (mod.anticipationScale || 1) * (0.9 + rng() * 0.2)
  );
  const exeMs = Math.round(
    185 * rhythm.executionBias * weapon.timing.executionScale * (mod.executionScale || 1) * (0.92 + rng() * 0.16)
  );
  const folMs = Math.round(110 * rhythm.recoveryBias * (0.9 + rng() * 0.2));
  const recMs = Math.round(
    160 * rhythm.recoveryBias * weapon.timing.recoveryScale * (mod.recoveryScale || 1) * (0.9 + rng() * 0.2)
  );

  // Clamp phases inside valid bounds
  const anticipationMs = Math.max(70, Math.min(360, antMs));
  const executionMs = Math.max(120, Math.min(340, exeMs));
  const followThroughMs = Math.max(80, Math.min(220, folMs));
  const recoveryMs = Math.max(95, Math.min(310, recMs));

  const cwStart = Math.max(15, Math.round(executionMs * 0.16));
  const cwEnd = Math.min(executionMs - 10, Math.max(cwStart + 50, Math.round(executionMs * 0.88)));

  // 6. Compute reach, motion displacement, weaponPath & matching collision shapes
  const reach = Math.round(
    Math.min(
      Math.max(weapon.reach, character.preferredRange.ideal),
      weapon.reach * (0.92 + rng() * 0.18)
    )
  );
  const dirSign = mod.reverseDisplacement ? -0.65 : 1;
  const dispX = Math.round(
    Math.max(-180, Math.min(210, movePrim.displacementX * (0.55 + character.mobility * 0.65) * dirSign))
  );
  const dispY = Math.round(movePrim.displacementY || 0);

  const weaponPath = buildWeaponPathFor(primaryAttackId, weapon, reach, [modId], dispX);
  const shapes = buildCollisionShapes(primaryAttackId, weapon, reach, modId === "rotation");

  // 7. Compute rules (damage, stagger, knockback, cost, cooldown, elemental behavior)
  const rawDamage =
    (weapon.baseDamage * 0.55 + attackPrim.baseDamage * 0.55) *
    element.damageMultiplier *
    (mod.damageScale || 1) *
    (mod.strikeCount ? mod.strikeCount * 0.88 : 1);
  const damage = Math.max(12, Math.min(38, Math.round(rawDamage)));
  const stagger = Math.max(10, Math.min(40, Math.round((weapon.staggerPower * 0.5 + attackPrim.baseStagger * 0.5) * element.staggerMultiplier)));
  const kbX = Math.round(Math.min(260, attackPrim.knockbackX * (element.id === "gravity" ? -0.75 : 1)));
  const kbY = Math.round(Math.max(-140, attackPrim.knockbackY));

  const totalDur = anticipationMs + executionMs + followThroughMs + recoveryMs;
  const cost = Math.max(12, Math.min(42, Math.round(12 + damage * 0.42 + (behavior.costBonus || 0) * 0.6)));
  const cooldownMs = Math.max(totalDur + 350, Math.min(3200, Math.round(totalDur * 1.65 + cost * 18)));

  const rules = {
    damage,
    stagger,
    knockback: { x: kbX, y: kbY },
    cost,
    cooldownMs,
    hitstopMs: attackPrim.hitstopMs,
    timeScale: primaryAttackId === "counter" ? 0.35 : 1.0,
    parryActiveMs: primaryAttackId === "counter" ? character.defensiveHabits.parryWindowMs : 0,
    iFrames: Boolean(movePrim.iFrames),
    blockable: primaryAttackId !== "counter" && element.id !== "gravity",
    parryable: primaryAttackId !== "radialBurst" && element.id !== "gravity",
    unblockable: element.id === "gravity" || primaryAttackId === "counter",
    behaviors: [behaviorId],
    elementEffect: element.statusEffect ? { ...element.statusEffect } : null,
    comboRoutes: weapon.availableCombos.slice(0, 2),
  };

  if (primaryAttackId === "projectile") {
    const count = behaviorId === "split" ? 3 : mod.strikeCount ? 2 : 1;
    rules.projectile = {
      count,
      speed: Math.round((attackPrim.projectileSpeed || 540) * (0.9 + rng() * 0.2)),
      spreadRad: count > 1 ? 0.26 : 0,
      homing: element.id === "arcane" ? 0.72 : 0.15,
      radius: 10,
    };
  }
  if (element.chainSpec || behaviorId === "chain") {
    rules.chain = { ...(element.chainSpec || { maxJumps: 3, jumpRange: 175, decay: 0.74 }) };
  }
  if (element.zoneSpec) {
    rules.zone = { ...element.zoneSpec };
  } else if (behaviorId === "trap" || behaviorId === "summon") {
    rules.zone = {
      kind: element.id === "fire" ? "burnZone" : element.id === "mycelium" ? "sporeZone" : "runeCircle",
      radius: Math.min(115, behavior.zoneRadius || 86),
      durationMs: Math.min(2800, behavior.durationMs || 2400),
      tickMs: 500,
      tickDamage: 5,
    };
  }

  // 8. Deterministic Name & ID
  const prefixes = ELEMENT_PREFIX[element.id] || ELEMENT_PREFIX.physical;
  const nouns = ATTACK_NOUN[primaryAttackId] || ATTACK_NOUN.slash;
  const prefix = prefixes[Math.floor(rng() * prefixes.length)];
  const noun = nouns[Math.floor(rng() * nouns.length)];
  const moveLabel = `${prefix} ${movePrim.label} ${noun}`;
  const id = `gen_${character.id.slice(0, 3)}_${weapon.id.slice(0, 4)}_${element.id.slice(0, 3)}_${seed}`;

  // 9. Data-driven VFX spec driven by character + weapon + element + primitives
  const ribbonStyle =
    element.id === "physical"
      ? character.vfxIdentity.ribbonStyle || weapon.ribbonStyle
      : element.ribbonFlavor;

  const move = {
    schemaVersion: MOVE_SCHEMA_VERSION,
    id,
    name: moveLabel,
    group: "Procedural",
    category: "procedural",
    archetype: character.id,
    weaponId: weapon.id,
    compatibleWeapons: [weapon.id],
    element: element.id,
    seed,
    config: normalizedConfig,
    description: `Seed #${seed} ${character.name} (${weapon.name}, ${element.label}): ${movePrim.label} + ${attackPrim.label} [${mod.label}, ${behavior.label}].`,
    primitives: {
      movement: [primaryMoveId],
      attack: [primaryAttackId],
      modifiers: [modId],
      behaviors: [behaviorId],
    },
    phases: {
      anticipation: {
        durationMs: anticipationMs,
        pose: primaryAttackId === "projectile" ? "cast_charge" : "windup_stance",
        motion: { dx: Math.round(-dispX * 0.14), dy: 0 },
        telegraph: `${element.id}_charge`,
      },
      execution: {
        durationMs: executionMs,
        pose: `${primaryMoveId}_${primaryAttackId}`,
        motion: {
          dx: dispX,
          dy: dispY,
          teleport: primaryMoveId === "teleport",
          iFrames: Boolean(movePrim.iFrames),
          rotations: primaryMoveId === "spin" || modId === "rotation" ? 1.5 : 0,
        },
        weaponPath,
      },
      collisionWindow: {
        startMs: cwStart,
        endMs: cwEnd,
        shapes,
      },
      followThrough: {
        durationMs: followThroughMs,
        pose: "follow_settle",
        motion: { dx: Math.round(dispX * 0.12), dy: 0 },
      },
      recovery: {
        durationMs: recoveryMs,
        pose: "ready_stance",
        cancellableAtMs: Math.round(recoveryMs * 0.58),
      },
    },
    rules,
    vfxSpec: {
      cueId: `procedural_${element.id}_${primaryAttackId}`,
      ribbonStyle,
      accentColor: element.primaryColor,
      secondaryColor: element.secondaryColor,
      characterRibbonStyle: character.vfxIdentity.ribbonStyle,
      layers: [
        `${element.id}Telegraph`,
        `${character.vfxIdentity.ribbonStyle}Trail`,
        `${primaryAttackId}Impact`,
        ...(rules.zone ? [`${rules.zone.kind}Field`] : []),
        ...(rules.chain ? ["chainBranches"] : []),
      ],
      particleBudget: Math.min(84, 34 + (rules.zone ? 18 : 0) + (rules.chain ? 14 : 0) + (rules.projectile ? 12 : 0)),
      ribbonBudget: Math.min(4, primaryMoveId === "teleport" || modId === "rotation" ? 3 : 2),
    },
  };

  // 10. Validate & attach validation report (auto-clamp DPS if needed)
  let report = validateMove(move, { character, weapon });
  if (!report.valid && !report.axes.balance.ok) {
    const tl = computeMoveTimeline(move);
    move.rules.damage = Math.max(12, Math.floor(move.rules.damage * 0.8));
    move.rules.cooldownMs = Math.max(move.rules.cooldownMs, tl.totalMs + 600);
    report = validateMove(move, { character, weapon });
  }

  return { move, validation: report };
}

/**
 * Generate a 3-character showcase batch (Paladin, Ranger, Sage) from a base seed.
 */
export function generateThreeClassShowcase(baseSeed = 2026) {
  return [
    generateMove({ characterId: "paladinChampion", weaponId: "claymore", element: "fire", seed: baseSeed + 1 }),
    generateMove({ characterId: "rangerHero", weaponId: "oakLanternStaff", element: "mycelium", seed: baseSeed + 2 }),
    generateMove({ characterId: "arcaneSage", weaponId: "arcaneStaff", element: "gravity", seed: baseSeed + 3 }),
  ];
}
