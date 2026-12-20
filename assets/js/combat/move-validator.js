/**
 * Strict 7-Axis Move Validator.
 * Checks reachability, weaponCompatibility, timing, cost, cooldown, balance, and performance.
 */

import { getCharacterProfile, getWeapon, ELEMENTS } from "./profiles-and-primitives.js";
import { computeMoveTimeline } from "./move-format.js";

export const VALIDATION_LIMITS = Object.freeze({
  minPhaseMs: 35,
  maxPhaseMs: 1200,
  maxTotalDurationMs: 2600,
  maxCost: 100,
  maxHitboxes: 6,
  maxProjectiles: 8,
  maxParticles: 120,
  maxRibbons: 4,
  maxDps: 95,
  maxUltimateDps: 115,
  maxStaggerPerSec: 120,
  maxKnockbackMag: 420,
  maxDisplacementX: 340,
});

function maxShapeReach(shapes) {
  let reach = 0;
  for (const s of shapes || []) {
    const ox = Math.abs(Number(s.offsetX) || 0);
    const r = Number(s.radius) || Number(s.width) || 0;
    const ext = s.type === "ray" ? ox + (Number(s.width) || 0) : ox + r;
    if (ext > reach) reach = ext;
  }
  return reach;
}

function maxWeaponPathReach(weaponPath) {
  let reach = 0;
  for (const p of weaponPath || []) {
    const d = Math.hypot(Number(p.x) || 0, (Number(p.y) || 0) + 34);
    if (d > reach) reach = d;
  }
  return reach;
}

/**
 * Validate a fixed move definition against all 7 required axes.
 */
export function validateMove(move, context = {}) {
  const errors = [];
  const warnings = [];
  const axes = {
    reachability: { ok: true, detail: "" },
    weaponCompatibility: { ok: true, detail: "" },
    timing: { ok: true, detail: "" },
    cost: { ok: true, detail: "" },
    cooldown: { ok: true, detail: "" },
    balance: { ok: true, detail: "" },
    performance: { ok: true, detail: "" },
  };

  if (!move || typeof move !== "object") {
    return {
      valid: false,
      axes,
      errors: ["Move definition is missing or not an object."],
      warnings,
      metrics: {},
    };
  }

  const character = context.character || getCharacterProfile(move.archetype);
  const weapon = context.weapon || getWeapon(move.weaponId || character.defaultWeaponId);
  const rules = move.rules || {};
  const phases = move.phases || {};
  const tl = computeMoveTimeline(move);

  // 1. TIMING
  const ant = Number(phases.anticipation?.durationMs) || 0;
  const exe = Number(phases.execution?.durationMs) || 0;
  const fol = Number(phases.followThrough?.durationMs) || 0;
  const rec = Number(phases.recovery?.durationMs) || 0;
  const cw = phases.collisionWindow || {};
  const cwStart = Number(cw.startMs);
  const cwEnd = Number(cw.endMs);

  const timingErrs = [];
  if (ant < VALIDATION_LIMITS.minPhaseMs || exe < VALIDATION_LIMITS.minPhaseMs || fol < VALIDATION_LIMITS.minPhaseMs || rec < VALIDATION_LIMITS.minPhaseMs) {
    timingErrs.push(`All 4 phases must be >= ${VALIDATION_LIMITS.minPhaseMs}ms (got ${ant}/${exe}/${fol}/${rec}).`);
  }
  if (tl.totalMs > VALIDATION_LIMITS.maxTotalDurationMs) {
    timingErrs.push(`Total duration ${tl.totalMs}ms exceeds cap ${VALIDATION_LIMITS.maxTotalDurationMs}ms.`);
  }
  if (!Number.isFinite(cwStart) || !Number.isFinite(cwEnd) || cwStart < 0 || cwEnd <= cwStart || cwEnd > exe) {
    timingErrs.push(`collisionWindow [${cwStart}, ${cwEnd}] must lie strictly inside execution [0, ${exe}].`);
  }
  const cancelAt = Number(phases.recovery?.cancellableAtMs ?? rec);
  if (cancelAt < 0 || cancelAt > rec) {
    timingErrs.push(`recovery.cancellableAtMs (${cancelAt}) must be within [0, ${rec}].`);
  }
  if (timingErrs.length) {
    axes.timing = { ok: false, detail: timingErrs.join(" ") };
    errors.push(...timingErrs);
  } else {
    axes.timing = { ok: true, detail: `${ant}/${exe}/${fol}/${rec}ms (total ${tl.totalMs}ms, hit ${cwStart}-${cwEnd}ms)` };
  }

  // 2. REACHABILITY
  const shapes = Array.isArray(cw.shapes) ? cw.shapes : [];
  const shapeReach = maxShapeReach(shapes);
  const pathReach = maxWeaponPathReach(phases.execution?.weaponPath);
  const dispX = Math.abs(Number(phases.execution?.motion?.dx) || 0);
  const effectiveMaxReach = Math.max(weapon.reach, character.preferredRange.max) * 1.45 + dispX;

  const reachErrs = [];
  if (shapes.length === 0) {
    reachErrs.push("Move must define at least 1 collision shape.");
  }
  if (dispX > VALIDATION_LIMITS.maxDisplacementX) {
    reachErrs.push(`Execution displacement ${dispX}px exceeds cap ${VALIDATION_LIMITS.maxDisplacementX}px.`);
  }
  if (shapeReach > effectiveMaxReach + 90) {
    reachErrs.push(`Collision reach ${Math.round(shapeReach)}px exceeds character/weapon envelope ${Math.round(effectiveMaxReach)}px.`);
  }
  if (rules.damage > 0 && shapeReach < 24) {
    reachErrs.push(`Damaging move has unreachable hitbox (${Math.round(shapeReach)}px).`);
  }
  if (reachErrs.length) {
    axes.reachability = { ok: false, detail: reachErrs.join(" ") };
    errors.push(...reachErrs);
  } else {
    axes.reachability = { ok: true, detail: `hitbox ${Math.round(shapeReach)}px, path ${Math.round(pathReach)}px, lunge ${Math.round(dispX)}px` };
  }

  // 3. WEAPON COMPATIBILITY
  const compatErrs = [];
  const primaryAttack = move.primitives?.attack?.[0];
  const isUtility = move.category === "utility";
  if (!isUtility) {
    if (Array.isArray(move.compatibleWeapons) && move.compatibleWeapons.length > 0 && !move.compatibleWeapons.includes(weapon.id)) {
      compatErrs.push(`Move "${move.id}" is not compatible with equipped weapon "${weapon.id}" (allowed: ${move.compatibleWeapons.join(", ")}).`);
    } else if (primaryAttack && !weapon.allowedAttackPrimitives.includes(primaryAttack)) {
      compatErrs.push(`Attack primitive "${primaryAttack}" is incompatible with weapon "${weapon.id}" (allowed: ${weapon.allowedAttackPrimitives.join(", ")}).`);
    }
  }
  if (move.element && !ELEMENTS[move.element]) {
    compatErrs.push(`Unknown element "${move.element}".`);
  }
  if (compatErrs.length) {
    axes.weaponCompatibility = { ok: false, detail: compatErrs.join(" ") };
    errors.push(...compatErrs);
  } else {
    axes.weaponCompatibility = { ok: true, detail: `${weapon.name} (${primaryAttack || "utility"})` };
  }

  // 4. COST
  const cost = Number(rules.cost ?? -1);
  const costErrs = [];
  if (!Number.isFinite(cost) || cost < 0 || cost > VALIDATION_LIMITS.maxCost) {
    costErrs.push(`Cost ${cost} out of bounds [0, ${VALIDATION_LIMITS.maxCost}].`);
  }
  if ((rules.damage || 0) >= 35 && cost < 15) {
    costErrs.push(`High-damage move (${rules.damage}) must cost at least 15 energy (got ${cost}).`);
  }
  if (costErrs.length) {
    axes.cost = { ok: false, detail: costErrs.join(" ") };
    errors.push(...costErrs);
  } else {
    axes.cost = { ok: true, detail: `${cost} energy` };
  }

  // 5. COOLDOWN
  const cd = Number(rules.cooldownMs ?? -1);
  const cdErrs = [];
  if (!Number.isFinite(cd) || cd < 200 || cd > 12000) {
    cdErrs.push(`Cooldown ${cd}ms out of bounds [200, 12000]ms.`);
  }
  if (cd < tl.totalMs * 0.85) {
    cdErrs.push(`Cooldown ${cd}ms is shorter than move duration (${tl.totalMs}ms).`);
  }
  if (move.isUltimate && cd < 3000) {
    cdErrs.push(`Ultimate move cooldown (${cd}ms) must be >= 3000ms.`);
  }
  if (cdErrs.length) {
    axes.cooldown = { ok: false, detail: cdErrs.join(" ") };
    errors.push(...cdErrs);
  } else {
    axes.cooldown = { ok: true, detail: `${cd}ms` };
  }

  // 6. BALANCE
  const dmg = Number(rules.damage) || 0;
  const stag = Number(rules.stagger) || 0;
  const kbMag = Math.hypot(Number(rules.knockback?.x) || 0, Number(rules.knockback?.y) || 0);
  const effectiveSec = Math.max(0.35, Math.max(tl.totalMs, cd * 0.65) / 1000);
  const dps = dmg / effectiveSec;
  const staggerPerSec = stag / effectiveSec;
  const dpsCap = move.isUltimate ? VALIDATION_LIMITS.maxUltimateDps : VALIDATION_LIMITS.maxDps;

  const balErrs = [];
  if (dps > dpsCap) {
    balErrs.push(`Effective DPS ${dps.toFixed(1)} exceeds cap ${dpsCap}.`);
  }
  if (staggerPerSec > VALIDATION_LIMITS.maxStaggerPerSec) {
    balErrs.push(`Stagger/sec ${staggerPerSec.toFixed(1)} exceeds cap ${VALIDATION_LIMITS.maxStaggerPerSec}.`);
  }
  if (kbMag > VALIDATION_LIMITS.maxKnockbackMag) {
    balErrs.push(`Knockback magnitude ${Math.round(kbMag)} exceeds cap ${VALIDATION_LIMITS.maxKnockbackMag}.`);
  }
  if (rules.zone && (rules.zone.durationMs > 5000 || rules.zone.radius > 190)) {
    balErrs.push(`Zone spec exceeds duration/radius balance cap.`);
  }
  if (balErrs.length) {
    axes.balance = { ok: false, detail: balErrs.join(" ") };
    errors.push(...balErrs);
  } else {
    axes.balance = { ok: true, detail: `${dps.toFixed(1)} DPS, ${Math.round(kbMag)} KB` };
  }

  // 7. PERFORMANCE
  const projCount = Number(rules.projectile?.count) || 0;
  const particleBudget = Number(move.vfxSpec?.particleBudget ?? 48);
  const ribbonBudget = Number(move.vfxSpec?.ribbonBudget ?? 2);
  const perfErrs = [];
  if (shapes.length > VALIDATION_LIMITS.maxHitboxes) {
    perfErrs.push(`Hitbox count ${shapes.length} exceeds cap ${VALIDATION_LIMITS.maxHitboxes}.`);
  }
  if (projCount > VALIDATION_LIMITS.maxProjectiles) {
    perfErrs.push(`Projectile count ${projCount} exceeds cap ${VALIDATION_LIMITS.maxProjectiles}.`);
  }
  if (particleBudget > VALIDATION_LIMITS.maxParticles) {
    perfErrs.push(`Particle budget ${particleBudget} exceeds cap ${VALIDATION_LIMITS.maxParticles}.`);
  }
  if (ribbonBudget > VALIDATION_LIMITS.maxRibbons) {
    perfErrs.push(`Ribbon budget ${ribbonBudget} exceeds cap ${VALIDATION_LIMITS.maxRibbons}.`);
  }
  if (perfErrs.length) {
    axes.performance = { ok: false, detail: perfErrs.join(" ") };
    errors.push(...perfErrs);
  } else {
    axes.performance = { ok: true, detail: `${shapes.length} shapes, ${particleBudget}ptcl, ${ribbonBudget}rib` };
  }

  if (move.vfxSpec && !move.vfxSpec.ribbonStyle) {
    warnings.push("vfxSpec.ribbonStyle not explicitly specified; renderer will infer from character/element.");
  }

  return {
    valid: errors.length === 0,
    axes,
    errors,
    warnings,
    metrics: {
      totalDurationMs: tl.totalMs,
      shapeReach: Math.round(shapeReach),
      pathReach: Math.round(pathReach),
      displacementX: Math.round(dispX),
      dps: Number(dps.toFixed(1)),
      staggerPerSec: Number(staggerPerSec.toFixed(1)),
      knockbackMag: Math.round(kbMag),
      cost,
      cooldownMs: cd,
      particleBudget,
      ribbonBudget,
    },
  };
}
