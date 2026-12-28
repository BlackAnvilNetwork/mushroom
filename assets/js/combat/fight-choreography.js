/**
 * Choreographed Fight Styles & Synchronized Call-and-Response Exchange Director
 *
 * Gives Mushroom's 3D Battle Arena distinct, recognizable fighting styles and tight
 * multi-beat synchronized exchanges (feints, parries, weapon clash locks, duck/backflip
 * evades, rapid strike flurries, guard-breaks, sliding knockbacks, and climactic KO
 * finishers) with crisp per-pair hitstop — without changing any character art or models.
 */

export const FIGHT_STYLES = Object.freeze({
  blade_duelist: Object.freeze({
    id: "blade_duelist",
    label: "Blade Duelist",
    shortLabel: "DUELIST",
    preferredRange: 72,
    dashSpeedMult: 1.08,
    preferredPatterns: Object.freeze(["duelist_blade_clash", "madness_rapid_exchange", "breaker_guard_shatter"]),
    basicMoves: Object.freeze(["slash_sweep", "thrust_lunge", "slash_upper"]),
    vfxElement: "divine",
  }),
  flurry_brawler: Object.freeze({
    id: "flurry_brawler",
    label: "Flurry Brawler",
    shortLabel: "BRAWLER",
    preferredRange: 58,
    dashSpeedMult: 1.18,
    preferredPatterns: Object.freeze(["acrobat_slip_flurry", "madness_rapid_exchange", "duelist_blade_clash"]),
    basicMoves: Object.freeze(["flurry", "slash_upper", "thrust_lunge"]),
    vfxElement: "fire",
  }),
  heavy_breaker: Object.freeze({
    id: "heavy_breaker",
    label: "Heavy Breaker",
    shortLabel: "BREAKER",
    preferredRange: 78,
    dashSpeedMult: 0.96,
    preferredPatterns: Object.freeze(["breaker_guard_shatter", "duelist_blade_clash", "madness_rapid_exchange"]),
    basicMoves: Object.freeze(["heavy_cleave", "slash_sweep", "slash_upper"]),
    vfxElement: "fire",
  }),
  nimble_acrobat: Object.freeze({
    id: "nimble_acrobat",
    label: "Nimble Acrobat",
    shortLabel: "ACROBAT",
    preferredRange: 66,
    dashSpeedMult: 1.24,
    preferredPatterns: Object.freeze(["acrobat_slip_flurry", "madness_rapid_exchange", "gunfu_backflip_counter"]),
    basicMoves: Object.freeze(["spin_kick", "flurry", "slash_sweep"]),
    vfxElement: "mycelium",
  }),
  arcane_gunfu: Object.freeze({
    id: "arcane_gunfu",
    label: "Arcane Gun-Fu",
    shortLabel: "GUN-FU",
    preferredRange: 105,
    dashSpeedMult: 1.06,
    preferredPatterns: Object.freeze(["gunfu_backflip_counter", "duelist_blade_clash", "madness_rapid_exchange"]),
    basicMoves: Object.freeze(["quick_shot", "slash_sweep", "spin_kick"]),
    vfxElement: "arcane",
  }),
});

export const FIGHT_STYLE_IDS = Object.freeze(Object.keys(FIGHT_STYLES));

function hashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministically assigns one of the 5 recognizable fight styles to a fighter
 * based on archetype, desk, and rank/id hash so every arena roster has rich variety.
 */
export function resolveFightStyle(fighter) {
  const arch = fighter?.archetypeId || fighter?.ribbonArchetype || "";
  const rank = Number(fighter?.rank || 1);
  const h = hashStr(fighter?.id || fighter?.contender?.id || String(rank));
  const slot = (rank + h) % 5;

  if (arch === "arcaneSage") {
    const pool = [FIGHT_STYLES.arcane_gunfu, FIGHT_STYLES.arcane_gunfu, FIGHT_STYLES.nimble_acrobat, FIGHT_STYLES.blade_duelist, FIGHT_STYLES.arcane_gunfu];
    return pool[slot];
  }
  if (arch === "rangerHero") {
    const pool = [FIGHT_STYLES.nimble_acrobat, FIGHT_STYLES.arcane_gunfu, FIGHT_STYLES.flurry_brawler, FIGHT_STYLES.blade_duelist, FIGHT_STYLES.heavy_breaker];
    return pool[slot];
  }
  const meleePool = [FIGHT_STYLES.blade_duelist, FIGHT_STYLES.flurry_brawler, FIGHT_STYLES.heavy_breaker, FIGHT_STYLES.blade_duelist, FIGHT_STYLES.flurry_brawler];
  return meleePool[slot];
}

/**
 * Synchronized multi-beat choreographed exchange library.
 * Each beat specifies exact animations, expressions, spacing, velocity impulses,
 * hit/parry/evade outcomes, 3D kinetic VFX cues, and crisp local hitstop.
 */
export const CHOREO_EXCHANGES = Object.freeze({
  duelist_blade_clash: Object.freeze({
    id: "duelist_blade_clash",
    label: "Duelist's Blade Clash",
    beats: Object.freeze([
      {
        dur: 0.24,
        spacing: 78,
        aAnim: "feint", aExpr: "angry",
        bAnim: "feint", bExpr: "angry",
        aDash: 140, bDash: 60,
        vfx: [{ type: "speedLines", who: "a", count: 2, scale: 0.85 }],
      },
      {
        dur: 0.28,
        spacing: 62,
        aAnim: "slash_sweep", aExpr: "angry",
        bAnim: "parry", bExpr: "surprised",
        aDash: 210, bDash: -55,
        hitstop: 0.055,
        vfx: [
          { type: "slashSmear", who: "a", shape: "sweep", scale: 1.1 },
          { type: "perfectParry", at: "mid" },
        ],
      },
      {
        dur: 0.44,
        spacing: 54,
        lockHold: true,
        aAnim: "clash_lock", aExpr: "angry",
        bAnim: "clash_lock", bExpr: "angry",
        aDash: 40, bDash: 40,
        hitstop: 0.035,
        vfx: [
          { type: "clashLock", at: "mid", intensity: 1.15, spin: 0.35 },
          { type: "clashLock", at: "mid", intensity: 0.95, spin: -0.45, delay: 0.20 },
        ],
      },
      {
        dur: 0.34,
        spacing: 72,
        aAnim: "hit_heavy", aExpr: "hurt",
        bAnim: "thrust_lunge", bExpr: "angry",
        aDash: -310, aJump: -175,
        bDash: 240,
        damage: { from: "b", to: "a", mult: 0.85, crit: true },
        hitstop: 0.068,
        vfx: [
          { type: "speedLines", who: "b", count: 3, scale: 1.0 },
          { type: "slashSmear", who: "b", shape: "thrust", scale: 1.15 },
          { type: "hit", who: "a" },
        ],
      },
    ]),
  }),

  acrobat_slip_flurry: Object.freeze({
    id: "acrobat_slip_flurry",
    label: "Acrobat Slip & Flurry",
    beats: Object.freeze([
      {
        dur: 0.22,
        spacing: 82,
        aAnim: "feint", aExpr: "angry",
        bAnim: "feint", bExpr: "neutral",
        aDash: 185, bDash: 45,
        vfx: [{ type: "speedLines", who: "a", count: 3, scale: 0.9 }],
      },
      {
        dur: 0.34,
        spacing: 58,
        aAnim: "heavy_cleave", aExpr: "angry",
        bAnim: "dodge_duck", bExpr: "happy",
        aDash: 165, bDash: 120,
        vfx: [
          { type: "slashSmear", who: "a", shape: "cleave", scale: 1.12 },
          { type: "evadeWhoosh", who: "b", kind: "duck" },
        ],
      },
      {
        dur: 0.48,
        spacing: 54,
        aAnim: "hit", aExpr: "hurt",
        bAnim: "flurry", bExpr: "angry",
        aDash: -65, bDash: 130,
        damage: { from: "b", to: "a", mult: 0.55, crit: false, hits: 2 },
        hitstop: 0.042,
        vfx: [
          { type: "slashSmear", who: "b", shape: "flurry", scale: 1.05 },
          { type: "hit", who: "a" },
          { type: "slashSmear", who: "b", shape: "flurry", scale: 1.12, delay: 0.22 },
        ],
      },
      {
        dur: 0.38,
        spacing: 68,
        aAnim: "hit_heavy", aExpr: "hurt",
        bAnim: "spin_kick", bExpr: "angry",
        aDash: -340, aJump: -265,
        bDash: 190, bJump: -165,
        damage: { from: "b", to: "a", mult: 0.92, crit: true },
        hitstop: 0.072,
        vfx: [
          { type: "slashSmear", who: "b", shape: "spin", scale: 1.15 },
          { type: "speedLines", who: "a", count: 4, scale: 1.1 },
          { type: "hit", who: "a" },
        ],
      },
    ]),
  }),

  breaker_guard_shatter: Object.freeze({
    id: "breaker_guard_shatter",
    label: "Breaker Guard-Shatter",
    beats: Object.freeze([
      {
        dur: 0.26,
        spacing: 76,
        aAnim: "slash_sweep", aExpr: "angry",
        bAnim: "parry", bExpr: "angry",
        aDash: 150, bDash: -45,
        hitstop: 0.045,
        vfx: [
          { type: "slashSmear", who: "a", shape: "sweep", scale: 1.05 },
          { type: "clashLock", at: "mid", intensity: 0.9, spin: 0.25 },
        ],
      },
      {
        dur: 0.48,
        spacing: 64,
        aAnim: "heavy_cleave", aExpr: "angry",
        bAnim: "guard_break", bExpr: "surprised",
        aDash: 215, bDash: -120,
        damage: { from: "a", to: "b", mult: 0.78, crit: true },
        hitstop: 0.082,
        vfx: [
          { type: "slashSmear", who: "a", shape: "cleave", scale: 1.28 },
          { type: "guardBreak", who: "b" },
        ],
      },
      {
        dur: 0.36,
        spacing: 72,
        aAnim: "slash_upper", aExpr: "angry",
        bAnim: "hit_heavy", bExpr: "hurt",
        aDash: 185, aJump: -135,
        bDash: -380, bJump: -310,
        damage: { from: "a", to: "b", mult: 0.95, crit: true },
        hitstop: 0.075,
        vfx: [
          { type: "slashSmear", who: "a", shape: "upper", scale: 1.22 },
          { type: "speedLines", who: "b", count: 4, scale: 1.15 },
          { type: "hit", who: "b" },
        ],
      },
    ]),
  }),

  gunfu_backflip_counter: Object.freeze({
    id: "gunfu_backflip_counter",
    label: "Gun-Fu Backflip Counter",
    beats: Object.freeze([
      {
        dur: 0.26,
        spacing: 72,
        aAnim: "thrust_lunge", aExpr: "angry",
        bAnim: "dodge_backflip", bExpr: "happy",
        aDash: 240,
        bDash: -255, bJump: -260,
        vfx: [
          { type: "slashSmear", who: "a", shape: "thrust", scale: 1.05 },
          { type: "evadeWhoosh", who: "b", kind: "backflip" },
          { type: "speedLines", who: "b", count: 3, scale: 0.95 },
        ],
      },
      {
        dur: 0.28,
        spacing: 128,
        aAnim: "hit", aExpr: "hurt",
        bAnim: "quick_shot", bExpr: "angry",
        aDash: -90, bDash: -40,
        damage: { from: "b", to: "a", mult: 0.62, crit: false },
        hitstop: 0.045,
        vfx: [
          { type: "slashSmear", who: "b", shape: "thrust", scale: 1.0 },
          { type: "hit", who: "a" },
        ],
      },
      {
        dur: 0.34,
        spacing: 136,
        aAnim: "hit_heavy", aExpr: "hurt",
        bAnim: "quick_shot", bExpr: "angry",
        aDash: -290, aJump: -195,
        bDash: -55,
        damage: { from: "b", to: "a", mult: 0.88, crit: true },
        hitstop: 0.065,
        vfx: [
          { type: "slashSmear", who: "b", shape: "thrust", scale: 1.18 },
          { type: "speedLines", who: "a", count: 3, scale: 1.05 },
          { type: "hit", who: "a" },
        ],
      },
    ]),
  }),

  madness_rapid_exchange: Object.freeze({
    id: "madness_rapid_exchange",
    label: "Madness Rapid Exchange",
    beats: Object.freeze([
      {
        dur: 0.24,
        spacing: 60,
        aAnim: "slash_sweep", aExpr: "angry",
        bAnim: "parry", bExpr: "angry",
        aDash: 180, bDash: -30,
        hitstop: 0.042,
        vfx: [
          { type: "slashSmear", who: "a", shape: "sweep", scale: 1.05 },
          { type: "clashLock", at: "mid", intensity: 0.95, spin: 0.4 },
        ],
      },
      {
        dur: 0.24,
        spacing: 58,
        aAnim: "dodge_duck", aExpr: "angry",
        bAnim: "slash_upper", bExpr: "angry",
        aDash: 110, bDash: 90,
        vfx: [
          { type: "slashSmear", who: "b", shape: "upper", scale: 1.02 },
          { type: "evadeWhoosh", who: "a", kind: "duck" },
        ],
      },
      {
        dur: 0.38,
        spacing: 54,
        aAnim: "flurry", aExpr: "angry",
        bAnim: "hit", bExpr: "hurt",
        aDash: 135, bDash: -65,
        damage: { from: "a", to: "b", mult: 0.62, crit: false, hits: 2 },
        hitstop: 0.040,
        vfx: [
          { type: "slashSmear", who: "a", shape: "flurry", scale: 1.08 },
          { type: "hit", who: "b" },
          { type: "slashSmear", who: "a", shape: "flurry", scale: 1.08, delay: 0.18 },
        ],
      },
      {
        dur: 0.26,
        spacing: 64,
        aAnim: "parry", aExpr: "surprised",
        bAnim: "spin_kick", bExpr: "angry",
        aDash: -95, bDash: 150, bJump: -135,
        hitstop: 0.055,
        vfx: [
          { type: "slashSmear", who: "b", shape: "spin", scale: 1.08 },
          { type: "perfectParry", at: "mid" },
        ],
      },
      {
        dur: 0.34,
        spacing: 70,
        aAnim: "thrust_lunge", aExpr: "angry",
        bAnim: "hit_heavy", bExpr: "hurt",
        aDash: 265, bDash: -335, bJump: -215,
        damage: { from: "a", to: "b", mult: 0.90, crit: true },
        hitstop: 0.068,
        vfx: [
          { type: "speedLines", who: "a", count: 3, scale: 1.0 },
          { type: "slashSmear", who: "a", shape: "thrust", scale: 1.2 },
          { type: "hit", who: "b" },
        ],
      },
    ]),
  }),

  clash_finisher_climax: Object.freeze({
    id: "clash_finisher_climax",
    label: "Relevancy Clash Finisher",
    isFinisherExchange: true,
    beats: Object.freeze([
      {
        dur: 0.34,
        spacing: 56,
        lockHold: true,
        aAnim: "clash_lock", aExpr: "angry",
        bAnim: "clash_lock", bExpr: "angry",
        aDash: 160, bDash: 120,
        hitstop: 0.052,
        vfx: [
          { type: "speedLines", who: "a", count: 3, scale: 1.05 },
          { type: "clashLock", at: "mid", intensity: 1.3, spin: 0.45 },
        ],
      },
      {
        dur: 0.32,
        spacing: 62,
        aAnim: "slash_sweep", aExpr: "angry",
        bAnim: "guard_break", bExpr: "surprised",
        aDash: 205, bDash: -135,
        hitstop: 0.072,
        vfx: [
          { type: "slashSmear", who: "a", shape: "sweep", scale: 1.22 },
          { type: "guardBreak", who: "b" },
        ],
      },
      {
        dur: 0.46,
        spacing: 68,
        aAnim: "finisher_strike", aExpr: "angry",
        bAnim: "hit_heavy", bExpr: "hurt",
        aDash: 250, bDash: -120,
        triggerKoOnStart: true,
        hitstop: 0.090,
        vfx: [
          { type: "speedLines", who: "a", count: 4, scale: 1.2 },
          { type: "slashSmear", who: "a", shape: "cleave", scale: 1.35 },
        ],
      },
    ]),
  }),
});

export const CHOREO_EXCHANGE_IDS = Object.freeze(Object.keys(CHOREO_EXCHANGES));

/**
 * Coordinates synchronized multi-beat choreographed exchanges between paired fighters
 * in the 3D Battle Arena. Supports up to 3 simultaneous pairs so the whole arena
 * bursts with readable call-and-response martial arts & weapon duels.
 */
export function createChoreographyDirector(callbacks = {}) {
  const activeExchanges = new Map(); // exchangeId -> ExchangeState
  const fighterToExchange = new Map(); // fighterId -> exchangeId
  const fighterCooldown = new Map(); // fighterId -> cooldownSec
  let nextId = 1;
  let patternCursor = 0;

  function isInExchange(fighterId) {
    return fighterToExchange.has(fighterId);
  }

  function releaseExchange(ex) {
    if (!ex) return;
    fighterToExchange.delete(ex.aId);
    fighterToExchange.delete(ex.bId);
    fighterCooldown.set(ex.aId, 1.15);
    fighterCooldown.set(ex.bId, 1.15);
    activeExchanges.delete(ex.id);
    const fA = callbacks.getFighter?.(ex.aId);
    const fB = callbacks.getFighter?.(ex.bId);
    if (fA) { fA.choreoId = null; fA.choreoRole = null; }
    if (fB) { fB.choreoId = null; fB.choreoRole = null; }
  }

  function pickPatternForPair(fA, fB) {
    const styleA = fA.fightStyle || resolveFightStyle(fA);
    const styleB = fB.fightStyle || resolveFightStyle(fB);
    const pool = [...styleA.preferredPatterns, ...styleB.preferredPatterns];
    const chosenId = pool[patternCursor % pool.length] || "duelist_blade_clash";
    patternCursor += 1;
    return CHOREO_EXCHANGES[chosenId] || CHOREO_EXCHANGES.duelist_blade_clash;
  }

  function fireVfxList(vfxList, fA, fB) {
    if (!Array.isArray(vfxList) || !callbacks.onVfx) return;
    const midX = (fA.x + fB.x) * 0.5;
    const midY = (fA.y + fB.y) * 0.5;
    for (const item of vfxList) {
      const target = item.who === "b" ? fB : fA;
      const x = item.at === "mid" ? midX : target.x;
      const y = item.at === "mid" ? midY : target.y;
      callbacks.onVfx({
        ...item,
        fighterId: target.id,
        targetId: item.who === "b" ? fA.id : fB.id,
        x,
        y,
        facing: target.facing || 1,
        dirX: target.facing || 1,
        dirY: 0,
        element: target.fightStyle?.vfxElement || target.combatElement || "physical",
      }, fA, fB);
    }
  }

  function applyBeat(ex, fA, fB) {
    const beat = ex.pattern.beats[ex.beatIndex];
    if (!beat) return;
    ex.beatElapsed = 0;
    ex.pendingVfx = [];

    // Synchronize facing directly toward each other
    const dir = fB.x >= fA.x ? 1 : -1;
    fA.facing = dir;
    fB.facing = -dir;

    // Gentle spacing correction so blades & parries visibly meet!
    const dist = Math.abs(fB.x - fA.x);
    if (beat.spacing && Math.abs(dist - beat.spacing) > 18) {
      const midX = (fA.x + fB.x) * 0.5;
      const half = beat.spacing * 0.5;
      const bounds = callbacks.getSurfaceBounds?.(fA, fB) || { minX: 60, maxX: 900 };
      const clampX = (v) => Math.max(bounds.minX, Math.min(bounds.maxX, v));
      fA.x = clampX(midX - dir * half);
      fB.x = clampX(midX + dir * half);
    }

    // Trigger synchronized animations
    const animDur = Math.max(0.24, beat.dur + 0.08);
    if (beat.aAnim) {
      fA.choreoAnim = { name: beat.aAnim, dur: animDur, expr: beat.aExpr || "angry", seq: (fA.choreoAnim?.seq || 0) + 1 };
      fA.attackAnim = Math.max(fA.attackAnim || 0, animDur * 0.75);
    }
    if (beat.bAnim) {
      fB.choreoAnim = { name: beat.bAnim, dur: animDur, expr: beat.bExpr || "angry", seq: (fB.choreoAnim?.seq || 0) + 1 };
      fB.attackAnim = Math.max(fB.attackAnim || 0, animDur * 0.75);
    }

    // Footwork impulses (lunges, backflips, push-offs, sliding knockbacks)
    if (beat.aDash) fA.vx = dir * beat.aDash;
    if (beat.bDash) fB.vx = -dir * beat.bDash;
    if (beat.aJump) { fA.vy = beat.aJump; fA.onGround = false; }
    if (beat.bJump) { fB.vy = beat.bJump; fB.onGround = false; }

    // Crisp per-pair hitstop (keeps rest of arena silky smooth at 60 FPS!)
    if (beat.hitstop > 0) {
      fA.localHitstop = Math.max(fA.localHitstop || 0, beat.hitstop);
      fB.localHitstop = Math.max(fB.localHitstop || 0, beat.hitstop);
      if (beat.hitstop >= 0.065) {
        callbacks.onCameraShake?.(beat.hitstop * 1.9, beat.hitstop >= 0.08 ? 5.5 : 3.4);
      }
    }

    // Fire immediate VFX and queue delayed VFX within the beat
    if (Array.isArray(beat.vfx)) {
      const immediate = [];
      for (const v of beat.vfx) {
        if (v.delay > 0) ex.pendingVfx.push({ ...v, fired: false });
        else immediate.push(v);
      }
      if (immediate.length) fireVfxList(immediate, fA, fB);
    }

    // Synchronized damage & popups
    if (beat.damage && callbacks.onBeatDamage) {
      const atk = beat.damage.from === "b" ? fB : fA;
      const def = beat.damage.to === "a" ? fA : fB;
      callbacks.onBeatDamage(atk, def, beat.damage);
    }

    // Climactic KO hook for Relevancy Clashes
    if (beat.triggerKoOnStart && ex.onFinishKo) {
      const fn = ex.onFinishKo;
      ex.onFinishKo = null;
      fn(fA, fB);
    }
  }

  function startExchange(fA, fB, patternId = null, opts = {}) {
    if (!fA || !fB || fA.id === fB.id || fA.koState || fB.koState) return null;
    if (opts.force) {
      if (fighterToExchange.has(fA.id)) releaseExchange(activeExchanges.get(fighterToExchange.get(fA.id)));
      if (fighterToExchange.has(fB.id)) releaseExchange(activeExchanges.get(fighterToExchange.get(fB.id)));
    } else if (fighterToExchange.has(fA.id) || fighterToExchange.has(fB.id)) {
      return null;
    }

    const pattern = (patternId && CHOREO_EXCHANGES[patternId]) || pickPatternForPair(fA, fB);
    const id = nextId++;
    const ex = {
      id,
      aId: fA.id,
      bId: fB.id,
      pattern,
      beatIndex: 0,
      beatElapsed: 0,
      pendingVfx: [],
      onFinishKo: opts.onFinishKo || null,
    };
    activeExchanges.set(id, ex);
    fighterToExchange.set(fA.id, id);
    fighterToExchange.set(fB.id, id);
    fA.choreoId = id; fA.choreoRole = "a";
    fB.choreoId = id; fB.choreoRole = "b";

    applyBeat(ex, fA, fB);
    return ex;
  }

  function step(dt, fightersMap, activeClash) {
    for (const [fid, cd] of fighterCooldown.entries()) {
      if (cd - dt <= 0) fighterCooldown.delete(fid);
      else fighterCooldown.set(fid, cd - dt);
    }

    // 1. Advance active synchronized exchanges
    for (const ex of [...activeExchanges.values()]) {
      const fA = fightersMap.get(ex.aId);
      const fB = fightersMap.get(ex.bId);
      if (!fA || !fB || (fA.koState && !ex.pattern.isFinisherExchange) || (fB.koState && !ex.pattern.isFinisherExchange)) {
        releaseExchange(ex);
        continue;
      }

      // Pause beat timer while both fighters are frozen in local hitstop!
      const inFreeze = (fA.localHitstop || 0) > 0 && (fB.localHitstop || 0) > 0;
      if (inFreeze) continue;

      const beat = ex.pattern.beats[ex.beatIndex];
      ex.beatElapsed += dt;

      // Fire any mid-beat delayed VFX (e.g. second clash spark or second flurry arc)
      if (ex.pendingVfx.length) {
        for (const pv of ex.pendingVfx) {
          if (!pv.fired && ex.beatElapsed >= pv.delay) {
            pv.fired = true;
            fireVfxList([pv], fA, fB);
          }
        }
      }

      // Keep clash-locked fighters pressed together with zero drift
      if (beat?.lockHold) {
        const dir = fB.x >= fA.x ? 1 : -1;
        fA.facing = dir;
        fB.facing = -dir;
        fA.vx *= 0.65;
        fB.vx *= 0.65;
      }

      if (ex.beatElapsed >= (beat?.dur || 0.3)) {
        ex.beatIndex += 1;
        if (ex.beatIndex >= ex.pattern.beats.length) {
          releaseExchange(ex);
        } else {
          applyBeat(ex, fA, fB);
        }
      }
    }

    // 2. Pair up nearby rival fighters on compatible surfaces (up to 3 simultaneous exchanges)
    if (activeExchanges.size >= 3) return;
    const candidates = [];
    for (const f of fightersMap.values()) {
      if (f.koState || fighterToExchange.has(f.id) || (fighterCooldown.get(f.id) || 0) > 0) continue;
      if (activeClash && !activeClash.koTriggered && (f.id === activeClash.winnerId || f.id === activeClash.loserId)) continue;
      if (f.hitstun > 0.1 || !f.onGround) continue;
      candidates.push(f);
    }

    for (let i = 0; i < candidates.length && activeExchanges.size < 3; i += 1) {
      const a = candidates[i];
      if (fighterToExchange.has(a.id)) continue;
      let bestB = null;
      let bestDist = 112;
      for (let j = i + 1; j < candidates.length; j += 1) {
        const b = candidates[j];
        if (fighterToExchange.has(b.id)) continue;
        const dx = Math.abs(b.x - a.x);
        const dy = Math.abs(b.y - a.y);
        if (dy < 36 && dx < bestDist && dx > 16) {
          bestDist = dx;
          bestB = b;
        }
      }
      if (bestB) {
        startExchange(a, bestB);
      }
    }
  }

  function clear() {
    for (const ex of [...activeExchanges.values()]) releaseExchange(ex);
    fighterCooldown.clear();
  }

  function getSnapshot() {
    return [...activeExchanges.values()].map((ex) => ({
      id: ex.id,
      patternId: ex.pattern.id,
      label: ex.pattern.label,
      aId: ex.aId,
      bId: ex.bId,
      beatIndex: ex.beatIndex,
      totalBeats: ex.pattern.beats.length,
    }));
  }

  return {
    startExchange,
    step,
    clear,
    isInExchange,
    getSnapshot,
    getActiveCount: () => activeExchanges.size,
  };
}
