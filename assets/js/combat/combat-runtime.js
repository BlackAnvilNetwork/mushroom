/**
 * Deterministic Combat Runtime State Machine.
 * Strictly separated from VFX rendering: executes fixed move definitions,
 * advances explicit fighter states, evaluates real collision shapes,
 * handles blocking/dodging/parrying/knockback/stagger/cooldowns/combos,
 * enforces all elemental gameplay rules, and emits structured events.
 */

import { getCharacterProfile, getWeapon, getElement } from "./profiles-and-primitives.js";
import { computeMoveTimeline, sampleMovePhase, sampleWeaponPath } from "./move-format.js";

export const FIGHTER_STATES = Object.freeze([
  "idle",
  "moving",
  "attacking",
  "blocking",
  "dodging",
  "parrying",
  "staggered",
  "frozen",
  "rooted",
  "knockback",
  "defeated",
  "victory",
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Test if a target hurtbox center (tx, ty, radius) intersects a move collision shape.
 */
export function testShapeHit(originX, originY, facing, shape, tx, ty, targetRadius = 26) {
  const sx = originX + (shape.offsetX || 0) * facing;
  const sy = originY + (shape.offsetY || 0);
  const dx = tx - sx;
  const dy = ty - sy;

  if (shape.type === "circle" || shape.type === "zone") {
    const r = (shape.radius || 60) + targetRadius;
    return dx * dx + dy * dy <= r * r;
  }

  if (shape.type === "box") {
    const hw = (shape.width || 60) * 0.5 + targetRadius;
    const hh = (shape.height || 50) * 0.5 + targetRadius;
    return Math.abs(dx) <= hw && Math.abs(dy) <= hh;
  }

  if (shape.type === "ray") {
    const len = shape.width || 240;
    const hh = (shape.height || 44) * 0.5 + targetRadius;
    const along = dx * facing;
    return along >= -targetRadius && along <= len + targetRadius && Math.abs(dy) <= hh;
  }

  if (shape.type === "arc") {
    const dist = Math.hypot(dx, dy);
    const r = (shape.radius || 80) + targetRadius;
    if (dist > r) return false;
    if (dist < targetRadius * 0.85) return true;
    const localDx = dx * facing;
    const angle = Math.atan2(dy, localDx);
    const centerAngle = shape.angle || 0;
    const halfSpan = Math.min(Math.PI, (shape.arcSpan || 1.6) * 0.5 + 0.35);
    let diff = angle - centerAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return Math.abs(diff) <= halfSpan;
  }

  return false;
}

// Arrow-type projectiles: ballistic, gravity-affected shots.
export const ARROW_GRAVITY = 150; // px/s^2, runtime y grows downward
export function isArrowProjectileMove(move, attacker = null) {
  if (!move?.rules?.projectile) return false;
  const text = `${move.id || ""} ${move.name || ""}`.toLowerCase();
  if (/arrow|thorn[_ -]?shot|bow/.test(text)) return true;
  const weaponId = move.weaponId || attacker?.weaponId || "";
  return weaponId === "longbow" && String(move.id || "").startsWith("gen_");
}

export class CombatRuntime {
  constructor(options = {}) {
    this.bounds = options.bounds || { minX: 60, maxX: 860, groundY: 290 };
    this.timeMs = 0;
    this.hitstopMs = 0;
    this.timeScale = 1.0;
    this.timeScaleTimerMs = 0;
    this.fighters = new Map();
    this.zones = [];
    this.projectiles = [];
    this.eventLog = [];
    this.maxEventLog = options.maxEventLog || 240;
    this.listeners = new Set();
    this._nextEntityId = 1;
  }

  onEvent(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(type, payload) {
    const ev = {
      id: this._nextEntityId++,
      timeMs: Math.round(this.timeMs),
      type,
      ...payload,
    };
    this.eventLog.push(ev);
    if (this.eventLog.length > this.maxEventLog) {
      this.eventLog.splice(0, this.eventLog.length - this.maxEventLog);
    }
    for (const fn of this.listeners) {
      try {
        fn(ev);
      } catch {
        // Keep simulation deterministic even if an external listener throws
      }
    }
    return ev;
  }

  addFighter(spec) {
    const profile = getCharacterProfile(spec.characterId || "paladinChampion");
    const weapon = getWeapon(spec.weaponId || profile.defaultWeaponId);
    const id = spec.id || `fighter_${this._nextEntityId++}`;

    const fighter = {
      id,
      name: spec.name || profile.name,
      team: spec.team || "A",
      characterId: profile.id,
      profile,
      weaponId: weapon.id,
      weapon,
      element: spec.element || profile.elementalAffinity.primary,
      x: spec.x ?? 260,
      y: spec.y ?? this.bounds.groundY,
      vx: 0,
      vy: 0,
      facing: spec.facing ?? 1,
      radius: 26,
      hp: spec.hp ?? profile.maxHp,
      maxHp: spec.maxHp ?? profile.maxHp,
      energy: spec.energy ?? profile.maxEnergy,
      maxEnergy: spec.maxEnergy ?? profile.maxEnergy,
      state: "idle",
      stateTimerMs: 0,
      iFramesMs: 0,
      parryWindowMs: 0,
      staggerMs: 0,
      comboCount: 0,
      comboWindowMs: 0,
      cooldowns: new Map(),
      statusEffects: new Map(), // type -> { remainingMs, tickAccMs, stacks, ... }
      activeMove: null, // { move, elapsedMs, lastPhase, hitTargets: Set, startX, startY, spawnedZone, spawnedProj, targetId }
      aiBehavior: spec.aiBehavior || "none", // none | stand | block | parry | dodge | move
      aiPhaseMs: 0,
      lastWeaponSample: { x: (spec.x ?? 260) + 22 * (spec.facing ?? 1), y: (spec.y ?? this.bounds.groundY) - 32, angle: 0, velocity: 0 },
      totalDamageDealt: 0,
      totalDamageTaken: 0,
    };

    this.fighters.set(id, fighter);
    return fighter;
  }

  setFighterLoadout(fighterId, { characterId, weaponId, element } = {}) {
    const f = this.fighters.get(fighterId);
    if (!f) return null;
    if (characterId) {
      f.profile = getCharacterProfile(characterId);
      f.characterId = f.profile.id;
      f.maxHp = f.profile.maxHp;
      f.hp = Math.min(f.hp, f.maxHp);
      f.maxEnergy = f.profile.maxEnergy;
      f.energy = Math.min(f.energy, f.maxEnergy);
    }
    if (weaponId) {
      f.weapon = getWeapon(weaponId);
      f.weaponId = f.weapon.id;
    }
    if (element) {
      f.element = element;
    }
    return f;
  }

  resetArena() {
    this.timeMs = 0;
    this.hitstopMs = 0;
    this.timeScale = 1.0;
    this.timeScaleTimerMs = 0;
    this.zones.length = 0;
    this.projectiles.length = 0;
    this.eventLog.length = 0;
    for (const f of this.fighters.values()) {
      f.hp = f.maxHp;
      f.energy = f.maxEnergy;
      f.vx = 0;
      f.vy = 0;
      f.state = "idle";
      f.stateTimerMs = 0;
      f.iFramesMs = 0;
      f.parryWindowMs = 0;
      f.staggerMs = 0;
      f.comboCount = 0;
      f.comboWindowMs = 0;
      f.cooldowns.clear();
      f.statusEffects.clear();
      f.activeMove = null;
      f.totalDamageDealt = 0;
      f.totalDamageTaken = 0;
    }
  }

  canExecuteMove(fighterId, move) {
    const f = this.fighters.get(fighterId);
    if (!f || !move) return { ok: false, reason: "missing_fighter_or_move" };
    if (f.state === "defeated") return { ok: false, reason: "defeated" };
    if (f.state === "frozen") return { ok: false, reason: "frozen" };
    if (f.state === "staggered") return { ok: false, reason: "staggered" };
    if (f.activeMove) {
      // Allow combo cancel during recovery after cancellableAtMs
      const sample = sampleMovePhase(f.activeMove.move, f.activeMove.elapsedMs);
      const cancelAt = f.activeMove.move.phases.recovery?.cancellableAtMs ?? 9999;
      const inRecMs = f.activeMove.elapsedMs - sample.timeline.recoveryStartMs;
      if (!(sample.phase === "recovery" && inRecMs >= cancelAt)) {
        return { ok: false, reason: "busy" };
      }
    }
    const cd = f.cooldowns.get(move.id) || 0;
    if (cd > 0) return { ok: false, reason: "cooldown", remainingMs: cd };
    const cost = move.rules?.cost || 0;
    if (f.energy < cost) return { ok: false, reason: "insufficient_energy" };
    return { ok: true };
  }

  startMove(fighterId, move, options = {}) {
    const f = this.fighters.get(fighterId);
    if (!f || !move) return false;
    if (!options.force) {
      const check = this.canExecuteMove(fighterId, move);
      if (!check.ok) return false;
    }

    const rules = move.rules || {};
    f.energy = Math.max(0, f.energy - (rules.cost || 0));
    if (rules.cooldownMs > 0) {
      f.cooldowns.set(move.id, rules.cooldownMs);
    }

    // Face target if provided
    if (options.targetId && this.fighters.has(options.targetId)) {
      const t = this.fighters.get(options.targetId);
      if (Math.abs(t.x - f.x) > 4) f.facing = t.x >= f.x ? 1 : -1;
    }

    f.state = rules.parryActiveMs > 0 ? "parrying" : "attacking";
    if (rules.parryActiveMs > 0) {
      f.parryWindowMs = rules.parryActiveMs;
    }
    if (rules.iFrames) {
      f.iFramesMs = Math.max(f.iFramesMs, move.phases.execution.durationMs);
    }

    f.lastWeaponSample = { x: f.x + 22 * f.facing, y: f.y - 34, angle: 0, velocity: 0 };
    f.activeMove = {
      move,
      elapsedMs: 0,
      lastPhase: "anticipation",
      hitTargets: new Set(),
      startX: f.x,
      startY: f.y,
      teleported: false,
      spawnedZone: false,
      spawnedProjectile: false,
      appliedUtility: false,
      targetId: options.targetId || null,
    };

    this.emit("moveStart", {
      fighterId: f.id,
      character: f.characterId,
      weaponId: f.weaponId,
      moveId: move.id,
      moveName: move.name,
      element: move.element || f.element,
      phase: "anticipation",
      origin: { x: f.x, y: f.y, facing: f.facing },
      vfxSpec: move.vfxSpec,
    });

    return true;
  }

  triggerBlock(fighterId, durationMs = 450) {
    const f = this.fighters.get(fighterId);
    if (!f || f.state === "defeated" || f.state === "frozen" || f.state === "staggered") return false;
    f.activeMove = null;
    f.state = "blocking";
    f.stateTimerMs = durationMs;
    return true;
  }

  triggerParry(fighterId, windowMs) {
    const f = this.fighters.get(fighterId);
    if (!f || f.state === "defeated" || f.state === "frozen" || f.state === "staggered") return false;
    f.activeMove = null;
    f.state = "parrying";
    f.parryWindowMs = windowMs ?? f.profile.defensiveHabits.parryWindowMs;
    f.stateTimerMs = f.parryWindowMs + 120;
    return true;
  }

  triggerDodge(fighterId, dir = -1, durationMs = 240) {
    const f = this.fighters.get(fighterId);
    if (!f || f.state === "defeated" || f.state === "frozen" || f.state === "rooted") return false;
    f.activeMove = null;
    f.state = "dodging";
    f.stateTimerMs = durationMs;
    f.iFramesMs = Math.round(durationMs * 0.85);
    f.vx = dir * f.profile.moveSpeed * 1.65;
    this.emit("dodge", {
      fighterId: f.id,
      character: f.characterId,
      origin: { x: f.x, y: f.y, facing: f.facing },
      element: f.element,
      phase: "execution",
    });
    return true;
  }

  step(dtMs) {
    const rawDt = Math.max(0, Math.min(100, dtMs));
    if (this.hitstopMs > 0) {
      this.hitstopMs = Math.max(0, this.hitstopMs - rawDt);
      return;
    }

    if (this.timeScaleTimerMs > 0) {
      this.timeScaleTimerMs = Math.max(0, this.timeScaleTimerMs - rawDt);
      if (this.timeScaleTimerMs === 0) this.timeScale = 1.0;
    }

    const dt = rawDt * this.timeScale;
    const dtSec = dt / 1000;
    this.timeMs += dt;

    // 1. Update fighters
    for (const f of this.fighters.values()) {
      this._stepFighter(f, dt, dtSec);
    }

    // 2. Update active projectiles
    this._stepProjectiles(dt, dtSec);

    // 3. Update active elemental zones
    this._stepZones(dt, dtSec);
  }

  _stepFighter(f, dt, dtSec) {
    // Cooldowns & energy regen
    for (const [moveId, rem] of f.cooldowns.entries()) {
      const next = rem - dt;
      if (next <= 0) f.cooldowns.delete(moveId);
      else f.cooldowns.set(moveId, next);
    }
    if (f.state !== "defeated") {
      f.energy = Math.min(f.maxEnergy, f.energy + dtSec * 12);
    }
    if (f.iFramesMs > 0) f.iFramesMs = Math.max(0, f.iFramesMs - dt);
    if (f.parryWindowMs > 0) f.parryWindowMs = Math.max(0, f.parryWindowMs - dt);
    if (f.comboWindowMs > 0) {
      f.comboWindowMs = Math.max(0, f.comboWindowMs - dt);
      if (f.comboWindowMs === 0) f.comboCount = 0;
    }

    // Status effects
    this._stepStatusEffects(f, dt, dtSec);

    // Dummy AI behavior (used in Lab for Block/Parry/Dodge/Move testing)
    this._stepDummyAI(f, dt, dtSec);

    // Active move execution
    if (f.activeMove && f.state !== "defeated" && f.state !== "staggered" && f.state !== "frozen") {
      this._stepActiveMove(f, dt, dtSec);
    } else if (f.stateTimerMs > 0) {
      f.stateTimerMs = Math.max(0, f.stateTimerMs - dt);
      if (f.stateTimerMs === 0 && f.state !== "defeated" && f.state !== "frozen" && f.state !== "rooted") {
        f.state = "idle";
      }
    }

    // Integrate physics (unless rooted/frozen)
    const isRooted = f.statusEffects.has("root");
    const isFrozen = f.statusEffects.has("freeze");
    if (!isRooted && !isFrozen) {
      f.x = clamp(f.x + f.vx * dtSec, this.bounds.minX, this.bounds.maxX);
      f.y = Math.min(this.bounds.groundY, f.y + f.vy * dtSec);
    }
    if (f.y < this.bounds.groundY) {
      f.vy += 980 * dtSec;
    } else {
      f.y = this.bounds.groundY;
      f.vy = 0;
    }
    // Friction
    f.vx *= Math.pow(0.08, dtSec);
    if (Math.abs(f.vx) < 2) f.vx = 0;
  }

  _stepDummyAI(f, dt, dtSec) {
    if (!f.aiBehavior || f.aiBehavior === "none" || f.state === "defeated" || f.state === "frozen" || f.state === "staggered") {
      return;
    }
    f.aiPhaseMs += dt;
    if (f.aiBehavior === "block" && f.state !== "blocking") {
      f.state = "blocking";
      f.stateTimerMs = 500;
    } else if (f.aiBehavior === "parry") {
      if (f.parryWindowMs <= 0) {
        f.state = "parrying";
        f.parryWindowMs = 300;
        f.stateTimerMs = 360;
      }
    } else if (f.aiBehavior === "dodge") {
      if (f.aiPhaseMs >= 520) {
        f.aiPhaseMs = 0;
        this.triggerDodge(f.id, f.x > 580 ? -1 : 1, 260);
      }
    } else if (f.aiBehavior === "move" && !f.statusEffects.has("root")) {
      f.state = "moving";
      f.vx = Math.sin(this.timeMs * 0.0032) * 145;
    }
  }

  _stepStatusEffects(f, dt, dtSec) {
    for (const [type, eff] of f.statusEffects.entries()) {
      eff.remainingMs -= dt;
      if (type === "burn") {
        eff.tickAccMs = (eff.tickAccMs || 0) + dt;
        const tickMs = eff.tickMs || 450;
        if (eff.tickAccMs >= tickMs) {
          eff.tickAccMs -= tickMs;
          const dmg = eff.tickDamage || 4;
          f.hp = Math.max(0, f.hp - dmg);
          f.totalDamageTaken += dmg;
          this.emit("statusTick", {
            fighterId: f.id,
            status: "burn",
            damage: dmg,
            impactPoint: { x: f.x, y: f.y - 32 },
            element: "fire",
          });
          if (f.hp <= 0) this._triggerDefeat(f);
        }
      } else if (type === "heal") {
        eff.tickAccMs = (eff.tickAccMs || 0) + dt;
        if (eff.tickAccMs >= 320) {
          eff.tickAccMs -= 320;
          const heal = Math.round((eff.totalHeal || 24) / 5);
          f.hp = Math.min(f.maxHp, f.hp + heal);
          this.emit("heal", {
            fighterId: f.id,
            amount: heal,
            impactPoint: { x: f.x, y: f.y - 32 },
            element: "mycelium",
          });
        }
      }
      if (eff.remainingMs <= 0) {
        f.statusEffects.delete(type);
        if ((type === "freeze" && f.state === "frozen") || (type === "root" && f.state === "rooted")) {
          f.state = "idle";
        }
      }
    }
  }

  _stepActiveMove(f, dt, dtSec) {
    const am = f.activeMove;
    const move = am.move;
    const tl = computeMoveTimeline(move);
    am.elapsedMs += dt;
    const sample = sampleMovePhase(move, am.elapsedMs);

    if (sample.phase !== am.lastPhase) {
      am.lastPhase = sample.phase;
      this.emit("phaseChange", {
        fighterId: f.id,
        character: f.characterId,
        weaponId: f.weaponId,
        moveId: move.id,
        element: move.element || f.element,
        phase: sample.phase,
        origin: { x: f.x, y: f.y, facing: f.facing },
        vfxSpec: move.vfxSpec,
      });
    }

    // Apply phase motion (distinct per character/move even with VFX off)
    const phaseDef = move.phases[sample.phase];
    const motion = phaseDef?.motion;
    const isRooted = f.statusEffects.has("root");
    if (motion && !isRooted) {
      if (sample.phase === "execution" && motion.teleport && !am.teleported && sample.phaseProgress >= 0.45) {
        am.teleported = true;
        const from = { x: f.x, y: f.y };
        f.x = clamp(f.x + (motion.dx || 0) * f.facing, this.bounds.minX, this.bounds.maxX);
        this.emit("teleport", {
          fighterId: f.id,
          character: f.characterId,
          moveId: move.id,
          element: move.element || f.element,
          from,
          to: { x: f.x, y: f.y },
          vfxSpec: move.vfxSpec,
        });
      } else if (!motion.teleport) {
        const durSec = Math.max(0.05, (phaseDef.durationMs || 150) / 1000);
        if (motion.dx) {
          f.x = clamp(f.x + (motion.dx * f.facing / durSec) * dtSec, this.bounds.minX, this.bounds.maxX);
        }
        if (motion.dy) {
          f.y = Math.min(this.bounds.groundY, f.y + (motion.dy / durSec) * dtSec);
        }
      }
    }

    // Sample weapon path during execution
    if (sample.phase === "execution") {
      const wp = sampleWeaponPath(move.phases.execution.weaponPath, sample.phaseProgress);
      f.lastWeaponSample = {
        x: f.x + wp.x * f.facing,
        y: f.y + wp.y,
        angle: wp.angle,
        velocity: wp.velocity,
      };
      this.emit("weaponSample", {
        fighterId: f.id,
        character: f.characterId,
        weaponId: f.weaponId,
        moveId: move.id,
        element: move.element || f.element,
        phase: sample.phase,
        progress: sample.phaseProgress,
        trajectory: f.lastWeaponSample,
        velocity: wp.velocity,
        vfxSpec: move.vfxSpec,
      });

      // Utility actions (heal / defeat preview)
      if (!am.appliedUtility && move.rules?.utilityKind) {
        am.appliedUtility = true;
        if (move.rules.utilityKind === "heal") {
          const heal = move.rules.healAmount || 24;
          f.hp = Math.min(f.maxHp, f.hp + heal);
          f.statusEffects.set("heal", { remainingMs: 1400, tickAccMs: 0, totalHeal: heal });
          this.emit("heal", {
            fighterId: f.id,
            amount: heal,
            impactPoint: { x: f.x, y: f.y - 34 },
            element: move.element || "mycelium",
            vfxSpec: move.vfxSpec,
          });
        } else if (move.rules.utilityKind === "defeat") {
          this.emit("defeat", {
            fighterId: f.id,
            character: f.characterId,
            impactPoint: { x: f.x, y: f.y - 34 },
            element: move.element || "divine",
            vfxSpec: move.vfxSpec,
          });
        }
      }

      // Spawn projectiles once on execution start
      if (!am.spawnedProjectile && move.rules?.projectile) {
        am.spawnedProjectile = true;
        this._spawnProjectiles(f, move, am.targetId);
      }

      // Spawn elemental / summon zone once on collision window start
      if (!am.spawnedZone && sample.inCollision && move.rules?.zone) {
        am.spawnedZone = true;
        const zoneShape = move.phases.collisionWindow.shapes.find((s) => s.type === "zone" || s.type === "circle");
        const zx = f.x + (zoneShape?.offsetX || 80) * f.facing;
        const zy = f.y + (zoneShape?.offsetY || -8);
        this._spawnZone(f, move, zx, zy);
      }

      // Collision window evaluation (real shape checks)
      if (sample.inCollision && !move.rules?.projectile && (move.rules?.damage > 0 || move.rules?.stagger > 0)) {
        const shapes = move.phases.collisionWindow.shapes || [];
        for (const target of this.fighters.values()) {
          if (target.id === f.id || target.team === f.team || target.state === "defeated") continue;
          if (am.hitTargets.has(target.id)) continue;
          const hit = shapes.some((s) => testShapeHit(f.x, f.y, f.facing, s, target.x, target.y - 28, target.radius));
          if (hit) {
            am.hitTargets.add(target.id);
            this._resolveHit(f, target, move, { x: target.x, y: target.y - 32 });
          }
        }
      }
    }

    // Complete move
    if (am.elapsedMs >= tl.totalMs) {
      f.activeMove = null;
      if (f.state === "attacking" || f.state === "parrying") {
        f.state = "idle";
      }
      this.emit("moveEnd", {
        fighterId: f.id,
        character: f.characterId,
        moveId: move.id,
        element: move.element || f.element,
      });
    }
  }

  _spawnProjectiles(attacker, move, targetId) {
    const spec = move.rules.projectile;
    const count = spec.count || 1;
    const spread = spec.spreadRad || 0.2;
    for (let i = 0; i < count; i++) {
      const offsetAngle = count === 1 ? 0 : ((i / (count - 1)) - 0.5) * spread;
      const speed = spec.speed || 520;
      const vx = Math.cos(offsetAngle) * speed * attacker.facing;
      const vy = Math.sin(offsetAngle) * speed;
      const proj = {
        id: this._nextEntityId++,
        ownerId: attacker.id,
        team: attacker.team,
        move,
        element: move.element || attacker.element,
        x: attacker.x + 26 * attacker.facing,
        y: attacker.y - 36 + (i - (count - 1) / 2) * 8,
        vx,
        vy,
        speed,
        homing: spec.homing || 0,
        piercing: Boolean(spec.piercing),
        radius: spec.radius || 10,
        targetId,
        lifeMs: 1400,
        hitTargets: new Set(),
      };
      // Arrow-type shots (longbow / arrow / thorn-shot moves) fly ballistically:
      // launched straight across, no homing, pulled down by gravity until they
      // hit a fighter or stick into the ground.
      if (isArrowProjectileMove(move, attacker)) {
        proj.arrow = true;
        proj.homing = 0;
        proj.vx = speed * attacker.facing;
        proj.vy = count === 1 ? 0 : offsetAngle * speed * 0.35;
        proj.gravity = ARROW_GRAVITY;
        proj.lifeMs = 2600;
      }
      this.projectiles.push(proj);
      this.emit("projectileSpawn", {
        projectileId: proj.id,
        arrow: Boolean(proj.arrow),
        fighterId: attacker.id,
        character: attacker.characterId,
        moveId: move.id,
        element: proj.element,
        origin: { x: proj.x, y: proj.y },
        velocity: { x: proj.vx, y: proj.vy },
        vfxSpec: move.vfxSpec,
      });
    }
  }

  _stepProjectiles(dt, dtSec) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.lifeMs -= dt;
      if (p.homing > 0 && p.targetId && this.fighters.has(p.targetId)) {
        const t = this.fighters.get(p.targetId);
        if (t.state !== "defeated") {
          const dx = t.x - p.x;
          const dy = (t.y - 32) - p.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          const dvx = (dx / len) * p.speed;
          const dvy = (dy / len) * p.speed;
          const k = Math.min(1, p.homing * dtSec * 6);
          p.vx += (dvx - p.vx) * k;
          p.vy += (dvy - p.vy) * k;
        }
      }
      if (p.arrow && p.gravity) p.vy += p.gravity * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      let grounded = false;
      if (p.arrow && p.y >= this.bounds.groundY) {
        p.y = this.bounds.groundY;
        grounded = true;
      }

      const attacker = this.fighters.get(p.ownerId);
      let consumed = false;
      for (const target of this.fighters.values()) {
        if (target.id === p.ownerId || target.team === p.team || target.state === "defeated") continue;
        if (p.hitTargets.has(target.id)) continue;
        const dist = Math.hypot(target.x - p.x, (target.y - 30) - p.y);
        if (dist <= target.radius + p.radius) {
          p.hitTargets.add(target.id);
          if (attacker) {
            const perBoltScale = p.move.rules.projectile?.count > 1 ? 1 / Math.sqrt(p.move.rules.projectile.count) : 1;
            this._resolveHit(attacker, target, p.move, { x: p.x, y: p.y }, perBoltScale);
          }
          if (!p.piercing) {
            consumed = true;
            break;
          }
        }
      }
      if (consumed || grounded || p.lifeMs <= 0 || p.x < this.bounds.minX - 60 || p.x > this.bounds.maxX + 60) {
        if (p.arrow) {
          this.emit("projectileEnd", {
            projectileId: p.id,
            fighterId: p.ownerId,
            moveId: p.move?.id,
            x: p.x,
            y: p.y,
            vx: p.vx,
            vy: p.vy,
            grounded,
            hit: consumed,
          });
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  _spawnZone(attacker, move, x, y) {
    const spec = move.rules.zone;
    const zone = {
      id: this._nextEntityId++,
      ownerId: attacker.id,
      team: attacker.team,
      moveId: move.id,
      kind: spec.kind,
      element: move.element || attacker.element,
      x: clamp(x, this.bounds.minX + 20, this.bounds.maxX - 20),
      y,
      radius: spec.radius || 84,
      durationMs: spec.durationMs || 2400,
      remainingMs: spec.durationMs || 2400,
      tickMs: spec.tickMs || 450,
      tickAccMs: 0,
      tickDamage: spec.tickDamage || 0,
      pullStrength: spec.pullStrength || 0,
      collapseDamage: spec.collapseDamage || 0,
      slowFactor: spec.slowFactor || 1,
      vfxSpec: move.vfxSpec,
    };
    this.zones.push(zone);
    this.emit("zoneSpawn", {
      zoneId: zone.id,
      fighterId: attacker.id,
      character: attacker.characterId,
      kind: zone.kind,
      element: zone.element,
      origin: { x: zone.x, y: zone.y },
      radius: zone.radius,
      durationMs: zone.durationMs,
      vfxSpec: move.vfxSpec,
    });
  }

  _stepZones(dt, dtSec) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.remainingMs -= dt;
      z.tickAccMs += dt;

      // Gravity pull continuous displacement
      if (z.kind === "gravityWell" && z.pullStrength > 0) {
        for (const t of this.fighters.values()) {
          if (t.team === z.team || t.state === "defeated") continue;
          const dx = z.x - t.x;
          const dist = Math.abs(dx);
          if (dist <= z.radius && dist > 6) {
            const pull = Math.sign(dx) * z.pullStrength * dtSec;
            t.x = clamp(t.x + pull, this.bounds.minX, this.bounds.maxX);
          }
        }
      }

      // Periodic zone tick (burnZone / sporeZone / runeCircle / overgrowthForest)
      if (z.tickDamage > 0 && z.tickAccMs >= z.tickMs) {
        z.tickAccMs -= z.tickMs;
        for (const t of this.fighters.values()) {
          if (t.team === z.team || t.state === "defeated") continue;
          const dist = Math.hypot(t.x - z.x, (t.y - 24) - z.y);
          if (dist <= z.radius + t.radius) {
            t.hp = Math.max(0, t.hp - z.tickDamage);
            t.totalDamageTaken += z.tickDamage;
            const owner = this.fighters.get(z.ownerId);
            if (owner) owner.totalDamageDealt += z.tickDamage;
            if (z.kind === "sporeZone" || z.kind === "overgrowthForest") {
              t.vx *= z.slowFactor;
            }
            this.emit("zoneTick", {
              zoneId: z.id,
              kind: z.kind,
              targetId: t.id,
              damage: z.tickDamage,
              element: z.element,
              impactPoint: { x: t.x, y: t.y - 28 },
            });
            if (t.hp <= 0) this._triggerDefeat(t);
          }
        }
      }

      if (z.remainingMs <= 0) {
        // Gravity well inward collapse implosion
        if (z.kind === "gravityWell" && z.collapseDamage > 0) {
          for (const t of this.fighters.values()) {
            if (t.team === z.team || t.state === "defeated") continue;
            const dist = Math.hypot(t.x - z.x, (t.y - 24) - z.y);
            if (dist <= z.radius + t.radius) {
              t.hp = Math.max(0, t.hp - z.collapseDamage);
              t.totalDamageTaken += z.collapseDamage;
              t.vy = -180;
              this.emit("zoneCollapse", {
                zoneId: z.id,
                kind: z.kind,
                targetId: t.id,
                damage: z.collapseDamage,
                element: z.element,
                impactPoint: { x: z.x, y: z.y },
              });
              if (t.hp <= 0) this._triggerDefeat(t);
            }
          }
        }
        this.zones.splice(i, 1);
      }
    }
  }

  _resolveHit(attacker, defender, move, impactPoint, damageScale = 1) {
    const rules = move.rules || {};
    const elementId = move.element || attacker.element;

    // 1. Dodge i-frames check
    if (defender.iFramesMs > 0) {
      this.emit("dodge", {
        fighterId: defender.id,
        attackerId: attacker.id,
        moveId: move.id,
        element: elementId,
        impactPoint,
      });
      return;
    }

    // 2. Perfect Parry check
    if (defender.parryWindowMs > 0 && rules.parryable !== false) {
      defender.parryWindowMs = 0;
      defender.state = "idle";
      attacker.activeMove = null;
      attacker.state = "staggered";
      attacker.stateTimerMs = 540;
      attacker.vx = -attacker.facing * 210;
      this.hitstopMs = Math.max(this.hitstopMs, 90);
      this.timeScale = 0.28;
      this.timeScaleTimerMs = 360;
      this.emit("perfectParry", {
        attackerId: attacker.id,
        defenderId: defender.id,
        character: defender.characterId,
        moveId: move.id,
        element: "divine",
        impactPoint,
        vfxSpec: { cueId: "perfect_parry", ribbonStyle: "radiantGold", accentColor: "#fde047" },
      });
      return;
    }

    // 3. Block check
    let dmg = Math.round((rules.damage || 15) * damageScale);
    if (defender.state === "blocking" && rules.blockable !== false && !rules.unblockable) {
      const chip = Math.max(2, Math.round(dmg * 0.22));
      defender.hp = Math.max(0, defender.hp - chip);
      defender.totalDamageTaken += chip;
      attacker.totalDamageDealt += chip;
      defender.vx = attacker.facing * 95;
      this.hitstopMs = Math.max(this.hitstopMs, 35);
      this.emit("block", {
        attackerId: attacker.id,
        defenderId: defender.id,
        moveId: move.id,
        chipDamage: chip,
        element: elementId,
        impactPoint,
      });
      if (defender.hp <= 0) this._triggerDefeat(defender);
      return;
    }

    // 4. Ice Shatter check (hitting an already-frozen target triggers shatter bonus!)
    let shattered = false;
    if (defender.statusEffects.has("freeze")) {
      const freezeSpec = defender.statusEffects.get("freeze");
      defender.statusEffects.delete("freeze");
      if (defender.state === "frozen") defender.state = "staggered";
      dmg = Math.round(dmg * (freezeSpec.shatterBonusMultiplier || 1.65));
      shattered = true;
      this.emit("shatter", {
        attackerId: attacker.id,
        defenderId: defender.id,
        moveId: move.id,
        bonusDamage: dmg,
        element: "ice",
        impactPoint,
        vfxSpec: { cueId: "ice_shatter", ribbonStyle: "frostCrystal", accentColor: "#38bdf8" },
      });
    }

    // 5. Apply damage, combo, knockback, stagger, hitstop
    defender.hp = Math.max(0, defender.hp - dmg);
    defender.totalDamageTaken += dmg;
    attacker.totalDamageDealt += dmg;
    attacker.comboCount += 1;
    attacker.comboWindowMs = 1800;

    const kbX = (rules.knockback?.x || 120) / Math.max(0.6, defender.profile.weight);
    const kbY = (rules.knockback?.y || -40) / Math.max(0.6, defender.profile.weight);
    defender.vx = attacker.facing * kbX;
    defender.vy = kbY;

    const staggerMs = Math.round((rules.stagger || 16) * 14);
    if (staggerMs > 0 && defender.state !== "defeated") {
      defender.activeMove = null;
      defender.state = kbX > 180 ? "knockback" : "staggered";
      defender.stateTimerMs = Math.max(defender.stateTimerMs, staggerMs);
    }

    if (rules.hitstopMs > 0) {
      this.hitstopMs = Math.max(this.hitstopMs, rules.hitstopMs);
    }
    if (rules.timeScale && rules.timeScale < 1) {
      this.timeScale = rules.timeScale;
      this.timeScaleTimerMs = 260;
    }

    this.emit("hit", {
      attackerId: attacker.id,
      defenderId: defender.id,
      character: attacker.characterId,
      weaponId: attacker.weaponId,
      moveId: move.id,
      element: elementId,
      damage: dmg,
      stagger: rules.stagger || 0,
      comboCount: attacker.comboCount,
      shattered,
      impactPoint,
      velocity: attacker.lastWeaponSample.velocity,
      trajectory: attacker.lastWeaponSample,
      vfxSpec: move.vfxSpec,
    });

    // 6. Apply elemental gameplay rules (fire burn/ignition, ice freeze, mycelium root, gravity pull, lightning chain)
    this._applyElementalEffect(attacker, defender, move, elementId, impactPoint, dmg);

    if (defender.hp <= 0) {
      this._triggerDefeat(defender);
    }
  }

  _applyElementalEffect(attacker, defender, move, elementId, impactPoint, baseDmg) {
    const eff = move.rules?.elementEffect || getElement(elementId).statusEffect;

    if (elementId === "fire" || eff?.type === "burn") {
      const prev = defender.statusEffects.get("burn");
      const stacks = (prev?.stacks || 0) + 1;
      const threshold = eff?.ignitionThreshold || 2;
      if (stacks >= threshold) {
        defender.statusEffects.delete("burn");
        const blastDmg = 14;
        defender.hp = Math.max(0, defender.hp - blastDmg);
        defender.totalDamageTaken += blastDmg;
        attacker.totalDamageDealt += blastDmg;
        this.emit("ignition", {
          attackerId: attacker.id,
          defenderId: defender.id,
          damage: blastDmg,
          element: "fire",
          impactPoint,
          vfxSpec: { cueId: "ignition_explosion", ribbonStyle: "flameRibbon", accentColor: "#f97316" },
        });
      } else {
        defender.statusEffects.set("burn", {
          remainingMs: eff?.durationMs || 2600,
          tickMs: eff?.tickMs || 450,
          tickDamage: eff?.tickDamage || 4,
          tickAccMs: 0,
          stacks,
        });
      }
      // Fire also leaves a lingering burn zone if move didn't already spawn one
      if (!move.rules?.zone) {
        this._spawnZone(attacker, { ...move, rules: { ...move.rules, zone: { kind: "burnZone", radius: 68, durationMs: 2200, tickMs: 450, tickDamage: 4 } } }, impactPoint.x, this.bounds.groundY - 6);
      }
    } else if (elementId === "ice" || eff?.type === "freeze") {
      defender.statusEffects.set("freeze", {
        remainingMs: eff?.durationMs || 1450,
        shatterBonusMultiplier: eff?.shatterBonusMultiplier || 1.65,
      });
      defender.activeMove = null;
      defender.state = "frozen";
      defender.vx = 0;
    } else if (elementId === "mycelium" || eff?.type === "root") {
      defender.statusEffects.set("root", {
        remainingMs: eff?.durationMs || 1650,
      });
      defender.state = "rooted";
      defender.vx = 0;
      if (!move.rules?.zone) {
        this._spawnZone(attacker, { ...move, rules: { ...move.rules, zone: { kind: "sporeZone", radius: 74, durationMs: 2400, tickMs: 500, tickDamage: 4, slowFactor: 0.58 } } }, impactPoint.x, this.bounds.groundY - 6);
      }
    } else if (elementId === "gravity" || eff?.type === "pull") {
      const pullDir = Math.sign(attacker.x - defender.x);
      defender.x = clamp(defender.x + pullDir * 44, this.bounds.minX, this.bounds.maxX);
      if (!move.rules?.zone) {
        this._spawnZone(attacker, { ...move, rules: { ...move.rules, zone: { kind: "gravityWell", radius: 132, durationMs: 1400, tickMs: 100, pullStrength: 260, collapseDamage: 14 } } }, impactPoint.x, this.bounds.groundY - 32);
      }
    }

    // Chain Lightning multi-target jumps
    const chainSpec = move.rules?.chain || (elementId === "lightning" ? getElement("lightning").chainSpec : null);
    if (chainSpec) {
      const visited = new Set([defender.id]);
      let from = defender;
      let jumpDmg = baseDmg;
      for (let j = 0; j < (chainSpec.maxJumps || 3); j++) {
        let best = null;
        let bestDist = chainSpec.jumpRange || 185;
        for (const cand of this.fighters.values()) {
          if (cand.id === attacker.id || cand.team === attacker.team || cand.state === "defeated" || visited.has(cand.id)) continue;
          const d = Math.hypot(cand.x - from.x, cand.y - from.y);
          if (d <= bestDist) {
            bestDist = d;
            best = cand;
          }
        }
        if (!best) break;
        visited.add(best.id);
        jumpDmg = Math.max(4, Math.round(jumpDmg * (chainSpec.decay || 0.75)));
        best.hp = Math.max(0, best.hp - jumpDmg);
        best.totalDamageTaken += jumpDmg;
        attacker.totalDamageDealt += jumpDmg;
        best.state = "staggered";
        best.stateTimerMs = Math.max(best.stateTimerMs, 170);
        this.emit("chainJump", {
          attackerId: attacker.id,
          fromId: from.id,
          toId: best.id,
          fromPoint: { x: from.x, y: from.y - 34 },
          toPoint: { x: best.x, y: best.y - 34 },
          damage: jumpDmg,
          jumpIndex: j + 1,
          element: "lightning",
          vfxSpec: move.vfxSpec,
        });
        if (best.hp <= 0) this._triggerDefeat(best);
        from = best;
      }
    }
  }

  _triggerDefeat(fighter) {
    if (fighter.state === "defeated") return;
    fighter.state = "defeated";
    fighter.activeMove = null;
    this.hitstopMs = Math.max(this.hitstopMs, 85);
    this.emit("defeat", {
      fighterId: fighter.id,
      character: fighter.characterId,
      impactPoint: { x: fighter.x, y: fighter.y - 34 },
      element: "divine",
      vfxSpec: { cueId: "defeat_dissolve", ribbonStyle: "radiantGold", accentColor: "#fde047" },
    });
  }
}
