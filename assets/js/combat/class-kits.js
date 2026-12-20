/**
 * Class-Specific Ability Loadouts, Role/Archetype Resolution & Tactical AI Selector.
 * Pure deterministic simulation config (zero DOM/rendering dependencies).
 */

import { getCharacterProfile, getWeapon } from "./profiles-and-primitives.js";
import { SIGNATURE_MOVES_BY_ID } from "./signature-moves.js";

export const UNIVERSAL_KO_MOVE_ID = "defeat_dissolve";

export const ULTIMATE_FINISHER_MOVE_IDS = Object.freeze([
  "divine_smite",
  "meteor_call",
  "overgrowth",
]);

export const HEAVY_BIG_HIT_MOVE_IDS = Object.freeze([
  "gravity_well",
  "ignition_explosion",
  "flame_whirl",
]);

export const FINISHER_MOVE_IDS = Object.freeze([
  ...ULTIMATE_FINISHER_MOVE_IDS,
  ...HEAVY_BIG_HIT_MOVE_IDS,
]);

export const FINISHER_VFX_DURATION_SEC = Object.freeze({
  divine_smite: 1.45,
  meteor_call: 1.65,
  overgrowth: 2.1,
  gravity_well: 1.75,
  ignition_explosion: 1.35,
  flame_whirl: 1.55,
});

function resolveMoveId(moveOrId) {
  if (!moveOrId) return "";
  if (typeof moveOrId === "string") return moveOrId;
  return String(moveOrId.moveId || moveOrId.id || moveOrId.move?.id || "");
}

export function isUltimateFinisherMove(moveOrId) {
  return ULTIMATE_FINISHER_MOVE_IDS.includes(resolveMoveId(moveOrId));
}

export function isHeavyBigHitMove(moveOrId) {
  return HEAVY_BIG_HIT_MOVE_IDS.includes(resolveMoveId(moveOrId));
}

export function isFinisherMove(moveOrId) {
  return FINISHER_MOVE_IDS.includes(resolveMoveId(moveOrId));
}

export function getFinisherTier(moveOrId) {
  const id = resolveMoveId(moveOrId);
  if (ULTIMATE_FINISHER_MOVE_IDS.includes(id)) return "ultimate";
  if (HEAVY_BIG_HIT_MOVE_IDS.includes(id)) return "heavy";
  return "standard";
}

export function getFinisherVfxDurationSec(moveOrId) {
  const id = resolveMoveId(moveOrId);
  return FINISHER_VFX_DURATION_SEC[id] || 1.45;
}

/**
 * Computes the two-phase synced ring-out throw schedule for a lethal big hit / finisher:
 * Phase A holds the defeated warrior inside the finisher VFX until ~78% of its lifetime,
 * then Phase B launches them out of the ring right before the effect fades.
 */
export function computeFinisherRingOutSchedule(moveOrId, options = {}) {
  const moveId = resolveMoveId(moveOrId);
  const effectDurationSec = Number(options.effectDurationSec) > 0
    ? Number(options.effectDurationSec)
    : getFinisherVfxDurationSec(moveId);
  const rawRatio = Number.isFinite(Number(options.throwRatio)) ? Number(options.throwRatio) : 0.78;
  const throwRatio = Math.max(0.72, Math.min(0.86, rawRatio));
  const holdDurationSec = Number((effectDurationSec * throwRatio).toFixed(3));
  const remainingEffectSec = Number(Math.max(0.05, effectDurationSec - holdDurationSec).toFixed(3));
  return {
    moveId,
    isFinisher: isFinisherMove(moveId),
    tier: getFinisherTier(moveId),
    effectDurationSec,
    throwRatio,
    holdDurationSec,
    remainingEffectSec,
  };
}

export const STATUS_EFFECT_META = Object.freeze({
  burn:      Object.freeze({ id: "burn",      label: "BURNING",   color: "#fb923c", bg: "rgba(251,146,60,0.22)",  durationSec: 3.2, dpsRatio: 0.035 }),
  frozen:    Object.freeze({ id: "frozen",    label: "FROZEN",    color: "#38bdf8", bg: "rgba(56,189,248,0.24)",  durationSec: 2.0, speedMult: 0.25 }),
  rooted:    Object.freeze({ id: "rooted",    label: "ROOTED",    color: "#4ade80", bg: "rgba(74,222,128,0.22)",  durationSec: 2.4, speedMult: 0.08 }),
  shocked:   Object.freeze({ id: "shocked",   label: "SHOCKED",   color: "#facc15", bg: "rgba(250,204,21,0.24)",  durationSec: 2.1, vulnMult: 1.18 }),
  staggered: Object.freeze({ id: "staggered", label: "STAGGERED", color: "#fde047", bg: "rgba(253,224,71,0.22)",  durationSec: 1.4, speedMult: 0.45 }),
  parry:     Object.freeze({ id: "parry",     label: "PARRY",     color: "#fef08a", bg: "rgba(254,240,138,0.26)", durationSec: 1.8, dmgReduction: 0.55 }),
});

export const CLASS_KITS = Object.freeze({
  paladinChampion: Object.freeze({
    id: "paladinChampion",
    name: "Paladin Champion",
    shortName: "Paladin",
    role: "Armored Vanguard",
    roleTag: "VANGUARD",
    icon: "🛡",
    accent: "#fbbf24",
    weapons: Object.freeze(["claymore", "swordAndShield"]),
    defaultWeaponId: "claymore",
    preferredRange: Object.freeze({ min: 0, ideal: 68, max: 132 }),
    slots: Object.freeze({
      basic: Object.freeze(["claymore_arc_slash"]),
      control: Object.freeze(["shield_bash_shockwave"]),
      defense: Object.freeze(["perfect_parry"]),
      aoe: Object.freeze(["flame_whirl"]),
      ultimate: Object.freeze(["divine_smite"]),
    }),
    moveIds: Object.freeze([
      "claymore_arc_slash",
      "shield_bash_shockwave",
      "perfect_parry",
      "flame_whirl",
      "divine_smite",
    ]),
    tacticalAI: Object.freeze({
      style: "frontline_bruiser",
      kiteRange: 0,
      engageRange: 105,
      healThreshold: 0,
      parryPressureThreshold: 0.55,
      ultEnergyThreshold: 55,
    }),
  }),

  rangerHero: Object.freeze({
    id: "rangerHero",
    name: "Forest Ranger",
    shortName: "Ranger",
    role: "Nimble Skirmisher",
    roleTag: "SKIRMISHER",
    icon: "🏹",
    accent: "#4ade80",
    weapons: Object.freeze(["longbow", "oakLanternStaff"]),
    defaultWeaponId: "longbow",
    preferredRange: Object.freeze({ min: 88, ideal: 178, max: 310 }),
    slots: Object.freeze({
      basic: Object.freeze(["piercing_arrow_volley"]),
      control: Object.freeze(["mycelium_root_snare"]),
      zone: Object.freeze(["spore_cloud_burst"]),
      mobility: Object.freeze(["dash_trail"]),
      sustain: Object.freeze(["heal_spores"]),
      ultimate: Object.freeze(["overgrowth"]),
    }),
    moveIds: Object.freeze([
      "piercing_arrow_volley",
      "mycelium_root_snare",
      "spore_cloud_burst",
      "dash_trail",
      "heal_spores",
      "overgrowth",
    ]),
    tacticalAI: Object.freeze({
      style: "kite_skirmisher",
      kiteRange: 92,
      engageRange: 275,
      healThreshold: 0.56,
      snareRange: 155,
      ultEnergyThreshold: 55,
    }),
  }),

  arcaneSage: Object.freeze({
    id: "arcaneSage",
    name: "Arcane Sage",
    shortName: "Sage",
    role: "Cosmic Caster",
    roleTag: "CASTER",
    icon: "✦",
    accent: "#c084fc",
    weapons: Object.freeze(["arcaneStaff", "oakLanternStaff"]),
    defaultWeaponId: "arcaneStaff",
    preferredRange: Object.freeze({ min: 118, ideal: 220, max: 345 }),
    slots: Object.freeze({
      basic: Object.freeze(["arcane_bolt_barrage"]),
      zone: Object.freeze(["rune_circle_summon"]),
      control: Object.freeze(["gravity_well"]),
      burst: Object.freeze(["chain_lightning", "ice_shatter", "ignition_explosion"]),
      mobility: Object.freeze(["blink_step"]),
      ultimate: Object.freeze(["meteor_call"]),
    }),
    moveIds: Object.freeze([
      "arcane_bolt_barrage",
      "rune_circle_summon",
      "gravity_well",
      "chain_lightning",
      "ice_shatter",
      "ignition_explosion",
      "blink_step",
      "meteor_call",
    ]),
    tacticalAI: Object.freeze({
      style: "ranged_caster",
      kiteRange: 108,
      engageRange: 320,
      healThreshold: 0,
      blinkRange: 88,
      ultEnergyThreshold: 60,
    }),
  }),
});

export const CLASS_ARCHETYPE_IDS = Object.freeze(Object.keys(CLASS_KITS));

const ROLE_PATTERNS = [
  ["arcaneSage", /\b(arcane[_\s-]?sage|sage|mage|wizard|oracle|caster|analyst|mystic|sorcer(?:er|ess)?|arcane|astral|prediction|poly|kalshi)\b/i],
  ["rangerHero", /\b(ranger[_\s-]?hero|forest[_\s-]?ranger|ranger|scout|archer|druid|rogue|skirmisher|hunter|woodsman|mycelium|ninja|cyber|tech)\b/i],
  ["paladinChampion", /\b(paladin[_\s-]?champion|paladin|tank|vanguard|warrior|sentinel|knight|warden|guardian|champion|bruiser|melee|markets|macro|geopolitics|hazards|earth)\b/i],
];

function deterministicHash(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministically resolve any agent/fighter role, class, desk, or archetype string/object
 * into one of the three canonical class archetypes ("paladinChampion", "rangerHero", "arcaneSage").
 */
export function resolveClassArchetype(input, fallbackSeed = "") {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (CLASS_KITS[trimmed]) return trimmed;
    for (const [id, re] of ROLE_PATTERNS) {
      if (re.test(trimmed)) return id;
    }
    return CLASS_ARCHETYPE_IDS[deterministicHash(trimmed || fallbackSeed) % CLASS_ARCHETYPE_IDS.length];
  }

  if (input && typeof input === "object") {
    const explicitCandidates = [
      input.archetypeId,
      input.characterId,
      input.archetype,
      input.ribbonArchetype,
      input.warriorArchetype,
      input.classId,
      input.className,
    ];
    for (const raw of explicitCandidates) {
      if (!raw) continue;
      const s = String(raw).trim();
      if (CLASS_KITS[s]) return s;
      for (const [id, re] of ROLE_PATTERNS) {
        if (re.test(s)) return id;
      }
    }

    const roleText = [
      input.role,
      input.deskRole,
      input.spriteKey,
      input.desk,
      input.category,
    ].filter(Boolean).join(" ");

    if (input.marketBacked && (input.marketBonus || 0) >= 12) {
      return "arcaneSage";
    }
    for (const [id, re] of ROLE_PATTERNS) {
      if (re.test(roleText)) return id;
    }

    const seed = input.id || input.title || fallbackSeed || String(input.rank || 0);
    return CLASS_ARCHETYPE_IDS[deterministicHash(seed) % CLASS_ARCHETYPE_IDS.length];
  }

  return CLASS_ARCHETYPE_IDS[deterministicHash(fallbackSeed) % CLASS_ARCHETYPE_IDS.length];
}

export function getClassKit(archetypeOrInput) {
  const id = typeof archetypeOrInput === "string" && CLASS_KITS[archetypeOrInput]
    ? archetypeOrInput
    : resolveClassArchetype(archetypeOrInput);
  return CLASS_KITS[id] || CLASS_KITS.paladinChampion;
}

export function getClassMoves(archetypeOrInput) {
  const kit = getClassKit(archetypeOrInput);
  return kit.moveIds.map((id) => SIGNATURE_MOVES_BY_ID[id]).filter(Boolean);
}

/**
 * Resolve the Battle Arena weapon ID compatible with both the class kit and a specific move.
 */
export function resolveWeaponForClassMove(archetypeId, move) {
  const kit = getClassKit(archetypeId);
  const reqAttack = move?.primitives?.attack?.[0];
  const compat = Array.isArray(move?.compatibleWeapons) ? move.compatibleWeapons : null;
  const fits = (wid) => {
    const w = getWeapon(wid);
    if (compat && compat.length && !compat.includes(wid)) return false;
    if (reqAttack && Array.isArray(w.allowedAttackPrimitives) && !w.allowedAttackPrimitives.includes(reqAttack)) return false;
    return true;
  };
  if (move?.weaponId && kit.weapons.includes(move.weaponId) && fits(move.weaponId)) return move.weaponId;
  for (const wid of kit.weapons) {
    if (fits(wid)) return wid;
  }
  if (move?.weaponId && fits(move.weaponId)) return move.weaponId;
  if (compat && compat.length) {
    for (const wid of compat) {
      if (fits(wid)) return wid;
    }
    return compat[0];
  }
  return move?.weaponId || kit.defaultWeaponId;
}

/**
 * Map a signature move to its Battle Arena status effect metadata (if any).
 */
export function getMoveStatusEffect(move) {
  if (!move) return null;
  const effType = move.rules?.elementEffect?.type;
  if (effType === "burn" || move.id === "flame_whirl" || move.id === "ignition_explosion" || move.id === "meteor_call") {
    return STATUS_EFFECT_META.burn;
  }
  if (effType === "freeze" || move.id === "ice_shatter") {
    return STATUS_EFFECT_META.frozen;
  }
  if (effType === "root" || move.id === "mycelium_root_snare" || move.id === "overgrowth") {
    return STATUS_EFFECT_META.rooted;
  }
  if (effType === "chain" || move.id === "chain_lightning") {
    return STATUS_EFFECT_META.shocked;
  }
  if (move.id === "perfect_parry") {
    return STATUS_EFFECT_META.parry;
  }
  if (move.id === "shield_bash_shockwave" || move.id === "gravity_well" || move.id === "divine_smite") {
    return STATUS_EFFECT_META.staggered;
  }
  return null;
}

function getCd(cooldowns, moveId) {
  if (!cooldowns) return 0;
  if (cooldowns instanceof Map) return Number(cooldowns.get(moveId)) || 0;
  return Number(cooldowns[moveId]) || 0;
}

function isMoveReady(move, energy, cooldowns, ignoreResources = false) {
  if (!move) return false;
  if (ignoreResources) return true;
  const cost = Number(move.rules?.cost) || 0;
  if (energy < cost) return false;
  return getCd(cooldowns, move.id) <= 0;
}

/**
 * Build a normalized ability descriptor for Battle Arena execution & HUD display.
 */
export function describeClassAbility(archetypeId, move) {
  const kit = getClassKit(archetypeId);
  const resolvedMove = typeof move === "string" ? SIGNATURE_MOVES_BY_ID[move] : move;
  if (!resolvedMove) return null;
  const rules = resolvedMove.rules || {};
  const isUltimate = kit.slots.ultimate?.includes(resolvedMove.id) || resolvedMove.category === "ultimate";
  const isHeal = resolvedMove.id === "heal_spores";
  const isDefense = resolvedMove.id === "perfect_parry";
  const isMobility = resolvedMove.id === "blink_step" || resolvedMove.id === "dash_trail";
  const isRanged = resolvedMove.primitives?.attack?.includes("projectile")
    || resolvedMove.id === "divine_smite"
    || resolvedMove.id === "gravity_well"
    || resolvedMove.id === "meteor_call"
    || resolvedMove.id === "rune_circle_summon"
    || resolvedMove.id === "chain_lightning"
    || resolvedMove.id === "ice_shatter"
    || resolvedMove.id === "ignition_explosion"
    || resolvedMove.id === "mycelium_root_snare"
    || resolvedMove.id === "spore_cloud_burst"
    || resolvedMove.id === "overgrowth";

  let slotRole = "core";
  for (const [roleKey, ids] of Object.entries(kit.slots)) {
    if (ids.includes(resolvedMove.id)) {
      slotRole = roleKey;
      break;
    }
  }

  const baseDmg = Number(rules.damage) || 0;
  const damageMultiplier = isUltimate ? 1.55 : baseDmg >= 30 ? 1.25 : baseDmg >= 20 ? 1.05 : 0.85;
  const cooldownSec = Math.max(1.1, ((Number(rules.cooldownMs) || 1400) / 1000) * 0.72);
  const energyCost = Math.min(80, Number(rules.cost) || 0);
  const range = isRanged ? kit.preferredRange.max : Math.max(105, kit.preferredRange.max);

  return {
    move: resolvedMove,
    moveId: resolvedMove.id,
    name: resolvedMove.name,
    element: resolvedMove.element || getCharacterProfile(kit.id).elementalAffinity.primary,
    weaponId: resolveWeaponForClassMove(kit.id, resolvedMove),
    kit,
    slotRole,
    isUltimate,
    isFinisher: isFinisherMove(resolvedMove.id),
    isHeavyBigHit: isHeavyBigHitMove(resolvedMove.id),
    finisherTier: getFinisherTier(resolvedMove.id),
    vfxDurationSec: getFinisherVfxDurationSec(resolvedMove.id),
    isHeal,
    isDefense,
    isMobility,
    isRanged,
    statusEffect: getMoveStatusEffect(resolvedMove),
    energyCost,
    cooldownSec,
    damageMultiplier,
    range,
    animationKind: (kit.id === "arcaneSage" || isHeal || isUltimate || resolvedMove.id === "rune_circle_summon" || resolvedMove.id === "mycelium_root_snare" || resolvedMove.id === "spore_cloud_burst")
      ? "cast"
      : "melee",
  };
}

/**
 * Deterministic tactical ability selector for Battle Arena fighters.
 * Respects class role, engagement range, HP thresholds, energy, and per-ability cooldowns.
 */
export function selectClassAbility(fighterState, context = {}) {
  const archetypeId = resolveClassArchetype(fighterState?.archetypeId || fighterState?.characterId || fighterState);
  const kit = getClassKit(archetypeId);
  const hp = Number(fighterState?.hp ?? 100);
  const maxHp = Math.max(1, Number(fighterState?.maxHp ?? 100));
  const hpRatio = hp / maxHp;
  const energy = Number(fighterState?.energy ?? 60);
  const cooldowns = fighterState?.cooldowns || null;
  const lastMoveId = fighterState?.lastMoveId || null;
  const turnIdx = Number(fighterState?.abilityIndex || 0);

  const distance = Number(context.distance ?? kit.preferredRange.ideal);
  const targetHpRatio = Number(context.targetHpRatio ?? 0.7);
  const targetDmgPct = Number(context.targetDmgPct ?? 0);
  const nearbyEnemyCount = Number(context.nearbyEnemyCount ?? 1);
  const incomingThreat = Boolean(context.incomingThreat);
  const isFinishingKo = Boolean(context.isFinishingKo);
  const allowFallback = context.allowFallback !== false;

  // Arena-wide ultimate finisher concurrency cap & cooldown pacing:
  // at most 1 active ultimate finisher spotlight in the arena at once.
  const activeFinisherCount = Math.max(0, Number(context.activeFinisherCount ?? 0));
  const maxConcurrentFinishers = Math.max(1, Number(context.maxConcurrentFinishers ?? 1));
  const finisherCooldownRemaining = Math.max(0, Number(context.finisherCooldownRemaining ?? 0));
  const forceUltimate = Boolean(context.forceUltimate);
  const ultimateAllowed = forceUltimate || (activeFinisherCount < maxConcurrentFinishers && finisherCooldownRemaining <= 0);
  const targetVulnerable = targetHpRatio <= 0.48 || targetDmgPct >= 65;
  const peakEnergy = energy >= Math.max(90, kit.tacticalAI.ultEnergyThreshold);

  const tryPick = (moveId, ignoreResources = false) => {
    const move = SIGNATURE_MOVES_BY_ID[moveId];
    if (!move || !kit.moveIds.includes(moveId)) return null;
    if (isUltimateFinisherMove(moveId) && !ultimateAllowed) return null;
    if (!isMoveReady(move, energy, cooldowns, ignoreResources)) return null;
    return describeClassAbility(archetypeId, move);
  };

  if (archetypeId === "paladinChampion") {
    if (isFinishingKo) {
      return tryPick("divine_smite", true) || tryPick("flame_whirl", true) || tryPick("claymore_arc_slash", true);
    }
    if ((incomingThreat || hpRatio < 0.45) && lastMoveId !== "perfect_parry") {
      const parry = tryPick("perfect_parry");
      if (parry) return parry;
    }
    if (ultimateAllowed && (targetVulnerable || peakEnergy) && energy >= kit.tacticalAI.ultEnergyThreshold && distance <= 190) {
      const ult = tryPick("divine_smite");
      if (ult) return ult;
    }
    if ((nearbyEnemyCount >= 2 || hpRatio <= 0.7) && distance <= 145 && lastMoveId !== "flame_whirl") {
      const whirl = tryPick("flame_whirl");
      if (whirl) return whirl;
    }
    if (distance <= 135 && lastMoveId !== "shield_bash_shockwave" && (turnIdx % 2 === 1 || incomingThreat)) {
      const bash = tryPick("shield_bash_shockwave");
      if (bash) return bash;
    }
    const core = tryPick("claymore_arc_slash");
    if (core) return core;
  } else if (archetypeId === "rangerHero") {
    if (isFinishingKo) {
      return tryPick("overgrowth", true) || tryPick("spore_cloud_burst", true) || tryPick("piercing_arrow_volley", true);
    }
    if (hpRatio <= kit.tacticalAI.healThreshold) {
      const heal = tryPick("heal_spores");
      if (heal) return heal;
    }
    if (ultimateAllowed && (targetVulnerable || peakEnergy) && energy >= kit.tacticalAI.ultEnergyThreshold && distance <= 290) {
      const ult = tryPick("overgrowth");
      if (ult) return ult;
    }
    if (distance <= kit.tacticalAI.snareRange && lastMoveId !== "mycelium_root_snare") {
      const snare = tryPick("mycelium_root_snare");
      if (snare) return snare;
    }
    if (distance <= kit.tacticalAI.kiteRange && (incomingThreat || hpRatio < 0.78) && lastMoveId !== "dash_trail") {
      const dash = tryPick("dash_trail");
      if (dash) return dash;
    }
    if ((nearbyEnemyCount >= 2 || turnIdx % 3 === 2) && distance <= 240 && lastMoveId !== "spore_cloud_burst") {
      const spore = tryPick("spore_cloud_burst");
      if (spore) return spore;
    }
    const volley = tryPick("piercing_arrow_volley");
    if (volley) return volley;
  } else if (archetypeId === "arcaneSage") {
    if (isFinishingKo) {
      return tryPick("meteor_call", true) || tryPick("gravity_well", true) || tryPick("ignition_explosion", true);
    }
    if (distance <= kit.tacticalAI.blinkRange && (incomingThreat || hpRatio < 0.75) && lastMoveId !== "blink_step") {
      const blink = tryPick("blink_step");
      if (blink) return blink;
    }
    if (ultimateAllowed && (targetVulnerable || peakEnergy) && energy >= kit.tacticalAI.ultEnergyThreshold && distance <= 340) {
      const ult = tryPick("meteor_call");
      if (ult) return ult;
    }
    if ((nearbyEnemyCount >= 2 || turnIdx % 4 === 2) && lastMoveId !== "gravity_well") {
      const grav = tryPick("gravity_well");
      if (grav) return grav;
    }
    // Combo follow-up after Rune Circle or Gravity Well -> Elemental Burst Trio!
    const burstOrder = nearbyEnemyCount >= 2
      ? ["chain_lightning", "ignition_explosion", "ice_shatter"]
      : ["ice_shatter", "chain_lightning", "ignition_explosion"];
    if (lastMoveId === "rune_circle_summon" || lastMoveId === "gravity_well" || turnIdx % 3 === 1) {
      for (let i = 0; i < burstOrder.length; i += 1) {
        const cand = burstOrder[(i + turnIdx) % burstOrder.length];
        if (cand === lastMoveId) continue;
        const burst = tryPick(cand);
        if (burst) return burst;
      }
    }
    if (lastMoveId !== "rune_circle_summon" && turnIdx % 4 === 0) {
      const rune = tryPick("rune_circle_summon");
      if (rune) return rune;
    }
    const barrage = tryPick("arcane_bolt_barrage");
    if (barrage) return barrage;
  }

  // Fallback: any ready move in this class kit
  for (const id of kit.moveIds) {
    if (id === lastMoveId) continue;
    const picked = tryPick(id);
    if (picked) return picked;
  }
  for (const id of kit.moveIds) {
    const picked = tryPick(id);
    if (picked) return picked;
  }
  if (allowFallback) {
    const fallbackId = kit.slots.basic[0] || kit.moveIds[0];
    return describeClassAbility(archetypeId, SIGNATURE_MOVES_BY_ID[fallbackId]);
  }
  return null;
}

/**
 * Helper to validate every weapon/move pairing for a class kit cleanly.
 */
export function getClassKitValidationPairs(archetypeId) {
  const kit = getClassKit(archetypeId);
  const character = getCharacterProfile(kit.id);
  return kit.moveIds.map((moveId) => {
    const move = SIGNATURE_MOVES_BY_ID[moveId];
    const weaponId = resolveWeaponForClassMove(kit.id, move);
    return {
      archetypeId: kit.id,
      character,
      weapon: getWeapon(weaponId),
      weaponId,
      move,
    };
  });
}
