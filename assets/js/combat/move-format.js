/**
 * Fixed, JSON-Serializable Move Definition Format & Helpers.
 * Moves are compiled once (either authored or procedurally generated) and stored
 * as immutable definitions that CombatRuntime executes deterministically.
 */

export const MOVE_SCHEMA_VERSION = 1;

export const PHASE_ORDER = Object.freeze([
  "anticipation",
  "execution",
  "followThrough",
  "recovery",
]);

/**
 * Compute total duration and timeline offsets for a fixed move definition.
 */
export function computeMoveTimeline(move) {
  const p = move?.phases || {};
  const ant = Math.max(0, Number(p.anticipation?.durationMs) || 0);
  const exe = Math.max(0, Number(p.execution?.durationMs) || 0);
  const fol = Math.max(0, Number(p.followThrough?.durationMs) || 0);
  const rec = Math.max(0, Number(p.recovery?.durationMs) || 0);
  const totalMs = ant + exe + fol + rec;

  const colStart = Math.max(0, Number(p.collisionWindow?.startMs) || 0);
  const colEnd = Math.max(colStart, Number(p.collisionWindow?.endMs) || exe);

  return {
    anticipationStartMs: 0,
    anticipationEndMs: ant,
    executionStartMs: ant,
    executionEndMs: ant + exe,
    collisionStartMs: ant + colStart,
    collisionEndMs: ant + Math.min(exe, colEnd),
    followThroughStartMs: ant + exe,
    followThroughEndMs: ant + exe + fol,
    recoveryStartMs: ant + exe + fol,
    recoveryEndMs: totalMs,
    totalMs,
  };
}

/**
 * Determine active phase and normalized progress [0..1] for elapsedMs.
 */
export function sampleMovePhase(move, elapsedMs) {
  const tl = computeMoveTimeline(move);
  const t = Math.max(0, Math.min(elapsedMs, tl.totalMs));
  const inCollision = t >= tl.collisionStartMs && t <= tl.collisionEndMs;

  if (t < tl.anticipationEndMs) {
    const dur = Math.max(1, tl.anticipationEndMs);
    return { phase: "anticipation", phaseProgress: t / dur, totalProgress: t / Math.max(1, tl.totalMs), inCollision, timeline: tl };
  }
  if (t < tl.executionEndMs) {
    const dur = Math.max(1, tl.executionEndMs - tl.executionStartMs);
    return { phase: "execution", phaseProgress: (t - tl.executionStartMs) / dur, totalProgress: t / Math.max(1, tl.totalMs), inCollision, timeline: tl };
  }
  if (t < tl.followThroughEndMs) {
    const dur = Math.max(1, tl.followThroughEndMs - tl.followThroughStartMs);
    return { phase: "followThrough", phaseProgress: (t - tl.followThroughStartMs) / dur, totalProgress: t / Math.max(1, tl.totalMs), inCollision, timeline: tl };
  }
  const dur = Math.max(1, tl.recoveryEndMs - tl.recoveryStartMs);
  return {
    phase: "recovery",
    phaseProgress: Math.min(1, (t - tl.recoveryStartMs) / dur),
    totalProgress: t / Math.max(1, tl.totalMs),
    inCollision: false,
    timeline: tl,
  };
}

/**
 * Interpolate weapon path waypoint at normalized execution progress u in [0..1].
 */
export function sampleWeaponPath(weaponPath, u) {
  if (!Array.isArray(weaponPath) || weaponPath.length === 0) {
    return { t: u, x: 0, y: -32, angle: 0, velocity: 0 };
  }
  const clamped = Math.max(0, Math.min(1, u));
  if (weaponPath.length === 1 || clamped <= weaponPath[0].t) {
    return { ...weaponPath[0] };
  }
  for (let i = 0; i < weaponPath.length - 1; i++) {
    const a = weaponPath[i];
    const b = weaponPath[i + 1];
    if (clamped >= a.t && clamped <= b.t) {
      const span = Math.max(1e-5, b.t - a.t);
      const k = (clamped - a.t) / span;
      return {
        t: clamped,
        x: a.x + (b.x - a.x) * k,
        y: a.y + (b.y - a.y) * k,
        angle: a.angle + (b.angle - a.angle) * k,
        velocity: a.velocity + (b.velocity - a.velocity) * k,
      };
    }
  }
  return { ...weaponPath[weaponPath.length - 1] };
}

/**
 * Build a smooth arc weaponPath with N waypoints.
 */
export function buildArcWeaponPath({
  reach = 90,
  startAngle = -1.35,
  endAngle = 1.15,
  centerY = -36,
  steps = 7,
  speedScale = 1,
} = {}) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0 : i / (steps - 1);
    const angle = startAngle + (endAngle - startAngle) * t;
    const bell = Math.sin(t * Math.PI);
    pts.push({
      t: Number(t.toFixed(3)),
      x: Number((Math.cos(angle) * reach).toFixed(2)),
      y: Number((centerY + Math.sin(angle) * reach * 0.68).toFixed(2)),
      angle: Number(angle.toFixed(3)),
      velocity: Number((320 * speedScale * (0.35 + 0.65 * bell)).toFixed(1)),
    });
  }
  return pts;
}

/**
 * Build a linear thrust/lunge weaponPath.
 */
export function buildLinearWeaponPath({
  startX = 12,
  endX = 104,
  y = -34,
  angle = 0,
  steps = 6,
  speedScale = 1,
} = {}) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0 : i / (steps - 1);
    const ease = 1 - Math.pow(1 - t, 2);
    pts.push({
      t: Number(t.toFixed(3)),
      x: Number((startX + (endX - startX) * ease).toFixed(2)),
      y: Number(y.toFixed(2)),
      angle: Number(angle.toFixed(3)),
      velocity: Number((420 * speedScale * (1 - 0.35 * t)).toFixed(1)),
    });
  }
  return pts;
}

/**
 * Build an overhead slam weaponPath.
 */
export function buildOverheadWeaponPath({
  reach = 98,
  steps = 7,
  speedScale = 1,
} = {}) {
  return buildArcWeaponPath({
    reach,
    startAngle: -2.25,
    endAngle: 0.35,
    centerY: -44,
    steps,
    speedScale: speedScale * 1.15,
  });
}

/**
 * Build a 360-degree spin weaponPath.
 */
export function buildSpinWeaponPath({
  reach = 92,
  turns = 1.5,
  steps = 9,
  speedScale = 1,
} = {}) {
  return buildArcWeaponPath({
    reach,
    startAngle: -Math.PI,
    endAngle: -Math.PI + Math.PI * 2 * turns,
    centerY: -34,
    steps,
    speedScale: speedScale * 1.1,
  });
}

/**
 * Clone a fixed move definition cleanly for tweaking in the Combat Lab without mutating originals.
 */
export function cloneMoveDefinition(move) {
  return JSON.parse(JSON.stringify(move));
}

/**
 * Apply live Lab tweaks (timing scales & trajectory scales) to a move definition, returning a new fixed move.
 */
export function applyMoveTweaks(baseMove, tweaks = {}) {
  const move = cloneMoveDefinition(baseMove);
  const antScale = Math.max(0.4, Math.min(2.2, Number(tweaks.anticipationScale ?? 1)));
  const exeScale = Math.max(0.4, Math.min(2.2, Number(tweaks.executionScale ?? 1)));
  const recScale = Math.max(0.4, Math.min(2.2, Number(tweaks.recoveryScale ?? 1)));
  const reachScale = Math.max(0.55, Math.min(1.65, Number(tweaks.reachScale ?? 1)));
  const arcScale = Math.max(0.55, Math.min(1.85, Number(tweaks.arcScale ?? 1)));
  const spinBonus = Number(tweaks.spinBonus ?? 0);

  move.phases.anticipation.durationMs = Math.round(move.phases.anticipation.durationMs * antScale);
  const origExe = Math.max(1, move.phases.execution.durationMs);
  const newExe = Math.round(origExe * exeScale);
  move.phases.execution.durationMs = newExe;
  move.phases.recovery.durationMs = Math.round(move.phases.recovery.durationMs * recScale);

  const cw = move.phases.collisionWindow;
  if (cw) {
    cw.startMs = Math.round((cw.startMs / origExe) * newExe);
    cw.endMs = Math.max(cw.startMs + 20, Math.min(newExe, Math.round((cw.endMs / origExe) * newExe)));
    if (Array.isArray(cw.shapes)) {
      for (const s of cw.shapes) {
        if (typeof s.offsetX === "number") s.offsetX = Number((s.offsetX * reachScale).toFixed(1));
        if (typeof s.radius === "number") s.radius = Number((s.radius * reachScale).toFixed(1));
        if (typeof s.width === "number") s.width = Number((s.width * reachScale).toFixed(1));
        if (typeof s.arcSpan === "number") s.arcSpan = Number(Math.min(Math.PI * 2, s.arcSpan * arcScale).toFixed(3));
      }
    }
  }

  if (move.phases.execution.motion) {
    move.phases.execution.motion.dx = Number(((move.phases.execution.motion.dx || 0) * reachScale).toFixed(1));
  }

  if (Array.isArray(move.phases.execution.weaponPath)) {
    const pts = move.phases.execution.weaponPath;
    const n = Math.max(1, pts.length - 1);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const u = i / n;
      const newAngle = p.angle * arcScale + spinBonus * Math.PI * 2 * u;
      const mag = Math.hypot(p.x, p.y + 34) * reachScale;
      if (spinBonus !== 0) {
        p.x = Number((Math.cos(newAngle) * mag).toFixed(2));
        p.y = Number((-34 + Math.sin(newAngle) * mag * 0.68).toFixed(2));
      } else {
        p.x = Number((p.x * reachScale).toFixed(2));
      }
      p.angle = Number(newAngle.toFixed(3));
    }
  }

  move.tweaks = { anticipationScale: antScale, executionScale: exeScale, recoveryScale: recScale, reachScale, arcScale, spinBonus };
  return move;
}

/**
 * Serialize move to canonical JSON string (stable key ordering for seed determinism checks).
 */
export function serializeMoveCanonical(move) {
  const sortKeys = (val) => {
    if (Array.isArray(val)) return val.map(sortKeys);
    if (val && typeof val === "object") {
      const out = {};
      for (const k of Object.keys(val).sort()) {
        out[k] = sortKeys(val[k]);
      }
      return out;
    }
    return val;
  };
  return JSON.stringify(sortKeys(move));
}
