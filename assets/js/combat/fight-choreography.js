/**
 * Choreographed Fight Styles & Synchronized Call-and-Response Exchange Director
 *
 * Delivers grounded, readable martial-arts & weapon duels driven by live relevancy data:
 *   neutral footsies & stance -> telegraphed opening strike -> timed parry / blade lock
 *   or low duck / backflip evade -> measured counter -> clean disengage & reset.
 */

export const FIGHT_STYLES = Object.freeze({
  blade_duelist: Object.freeze({
    id: "blade_duelist",
    label: "Blade Duelist",
    shortLabel: "DUELIST",
    preferredRange: 84,
    dashSpeedMult: 1.04,
    preferredPatterns: Object.freeze(["duelist_blade_clash", "madness_rapid_exchange", "breaker_guard_shatter"]),
    basicMoves: Object.freeze(["slash_sweep", "thrust_lunge", "slash_upper"]),
    vfxElement: "divine",
  }),
  flurry_brawler: Object.freeze({
    id: "flurry_brawler",
    label: "Flurry Brawler",
    shortLabel: "BRAWLER",
    preferredRange: 68,
    dashSpeedMult: 1.12,
    preferredPatterns: Object.freeze(["acrobat_slip_flurry", "madness_rapid_exchange", "duelist_blade_clash"]),
    basicMoves: Object.freeze(["flurry", "slash_upper", "thrust_lunge"]),
    vfxElement: "fire",
  }),
  heavy_breaker: Object.freeze({
    id: "heavy_breaker",
    label: "Heavy Breaker",
    shortLabel: "BREAKER",
    preferredRange: 88,
    dashSpeedMult: 0.94,
    preferredPatterns: Object.freeze(["breaker_guard_shatter", "duelist_blade_clash", "madness_rapid_exchange"]),
    basicMoves: Object.freeze(["heavy_cleave", "slash_sweep", "slash_upper"]),
    vfxElement: "fire",
  }),
  nimble_acrobat: Object.freeze({
    id: "nimble_acrobat",
    label: "Nimble Acrobat",
    shortLabel: "ACROBAT",
    preferredRange: 76,
    dashSpeedMult: 1.16,
    preferredPatterns: Object.freeze(["acrobat_slip_flurry", "madness_rapid_exchange", "gunfu_backflip_counter"]),
    basicMoves: Object.freeze(["spin_kick", "flurry", "slash_sweep"]),
    vfxElement: "mycelium",
  }),
  arcane_gunfu: Object.freeze({
    id: "arcane_gunfu",
    label: "Arcane Gun-Fu",
    shortLabel: "GUN-FU",
    preferredRange: 112,
    dashSpeedMult: 1.02,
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
 * Grounded, readable multi-beat choreographed exchange library.
 * Every normal exchange follows real martial-arts rhythm:
 *   1) Footsies / Stance Check (no VFX noise)
 *   2) Telegraphed Opening & Defensive Answer (parry / clash / duck / backflip)
 *   3) Earned Counter / Riposte with crisp impact hitstop
 *   4) Clean Disengage / Reset back to neutral spacing
 */
export const CHOREO_EXCHANGES = Object.freeze({
  duelist_blade_clash: Object.freeze({
    id: "duelist_blade_clash",
    label: "Duelist's Blade Clash",
    beats: Object.freeze([
      {
        dur: 0.65,
        spacing: 96,
        aAnim: "stance_step", aExpr: "neutral",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: 48, bDash: 28,
      },
      {
        dur: 0.48,
        spacing: 64,
        aAnim: "slash_sweep", aExpr: "angry",
        bAnim: "parry", bExpr: "angry",
        aDash: 145, bDash: -32,
        hitstop: 0.055,
        vfx: [
          { type: "slashSmear", who: "a", shape: "sweep", scale: 0.95 },
          { type: "clashLock", at: "mid", intensity: 0.85, spin: 0.30 },
        ],
      },
      {
        dur: 0.68,
        spacing: 56,
        lockHold: true,
        aAnim: "clash_lock", aExpr: "angry",
        bAnim: "clash_lock", bExpr: "angry",
        aDash: 24, bDash: 24,
        vfx: [
          { type: "clashLock", at: "mid", intensity: 0.95, spin: -0.35, delay: 0.24 },
        ],
      },
      {
        dur: 0.52,
        spacing: 74,
        aAnim: "hit_heavy", aExpr: "hurt",
        bAnim: "thrust_lunge", bExpr: "angry",
        aDash: -225, aJump: -95,
        bDash: 165,
        damage: { from: "b", to: "a", mult: 0.82, crit: true },
        hitstop: 0.068,
        vfx: [
          { type: "slashSmear", who: "b", shape: "thrust", scale: 1.0 },
          { type: "hit", who: "a" },
        ],
      },
      {
        dur: 0.55,
        spacing: 108,
        aAnim: "stance_step", aExpr: "neutral",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: -40, bDash: -55,
      },
    ]),
  }),

  acrobat_slip_flurry: Object.freeze({
    id: "acrobat_slip_flurry",
    label: "Acrobat Slip & Counter",
    beats: Object.freeze([
      {
        dur: 0.62,
        spacing: 98,
        aAnim: "stance_step", aExpr: "neutral",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: 55, bDash: 20,
      },
      {
        dur: 0.56,
        spacing: 62,
        aAnim: "heavy_cleave", aExpr: "angry",
        bAnim: "dodge_duck", bExpr: "happy",
        aDash: 120, bDash: 85,
        vfx: [
          { type: "slashSmear", who: "a", shape: "cleave", scale: 0.98 },
          { type: "evadeWhoosh", who: "b", kind: "duck" },
        ],
      },
      {
        dur: 0.64,
        spacing: 56,
        aAnim: "hit", aExpr: "hurt",
        bAnim: "flurry", bExpr: "angry",
        aDash: -48, bDash: 90,
        damage: { from: "b", to: "a", mult: 0.65, crit: false, hits: 2 },
        hitstop: 0.048,
        vfx: [
          { type: "slashSmear", who: "b", shape: "flurry", scale: 0.92 },
          { type: "hit", who: "a", delay: 0.24 },
        ],
      },
      {
        dur: 0.54,
        spacing: 74,
        aAnim: "hit_heavy", aExpr: "hurt",
        bAnim: "slash_upper", bExpr: "angry",
        aDash: -245, aJump: -155,
        bDash: 125,
        damage: { from: "b", to: "a", mult: 0.85, crit: true },
        hitstop: 0.068,
        vfx: [
          { type: "slashSmear", who: "b", shape: "upper", scale: 1.0 },
        ],
      },
      {
        dur: 0.54,
        spacing: 112,
        aAnim: "stance_step", aExpr: "neutral",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: -35, bDash: -65,
      },
    ]),
  }),

  breaker_guard_shatter: Object.freeze({
    id: "breaker_guard_shatter",
    label: "Breaker Guard-Shatter",
    beats: Object.freeze([
      {
        dur: 0.66,
        spacing: 94,
        aAnim: "feint", aExpr: "angry",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: 50, bDash: 15,
      },
      {
        dur: 0.48,
        spacing: 66,
        aAnim: "slash_sweep", aExpr: "angry",
        bAnim: "parry", bExpr: "angry",
        aDash: 120, bDash: -30,
        hitstop: 0.048,
        vfx: [
          { type: "slashSmear", who: "a", shape: "sweep", scale: 0.92 },
          { type: "clashLock", at: "mid", intensity: 0.80, spin: 0.22 },
        ],
      },
      {
        dur: 0.72,
        spacing: 64,
        aAnim: "heavy_cleave", aExpr: "angry",
        bAnim: "guard_break", bExpr: "surprised",
        aDash: 155, bDash: -105,
        damage: { from: "a", to: "b", mult: 0.82, crit: true },
        hitstop: 0.078,
        vfx: [
          { type: "slashSmear", who: "a", shape: "cleave", scale: 1.12 },
          { type: "guardBreak", who: "b" },
        ],
      },
      {
        dur: 0.56,
        spacing: 78,
        aAnim: "thrust_lunge", aExpr: "angry",
        bAnim: "hit_heavy", bExpr: "hurt",
        aDash: 140,
        bDash: -275, bJump: -175,
        damage: { from: "a", to: "b", mult: 0.88, crit: true },
        hitstop: 0.070,
        vfx: [
          { type: "hit", who: "b" },
        ],
      },
      {
        dur: 0.56,
        spacing: 114,
        aAnim: "stance_step", aExpr: "neutral",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: -45, bDash: -30,
      },
    ]),
  }),

  gunfu_backflip_counter: Object.freeze({
    id: "gunfu_backflip_counter",
    label: "Gun-Fu Evade & Counter",
    beats: Object.freeze([
      {
        dur: 0.60,
        spacing: 96,
        aAnim: "stance_step", aExpr: "angry",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: 65, bDash: -15,
      },
      {
        dur: 0.52,
        spacing: 70,
        aAnim: "thrust_lunge", aExpr: "angry",
        bAnim: "dodge_backflip", bExpr: "happy",
        aDash: 175,
        bDash: -205, bJump: -210,
        vfx: [
          { type: "slashSmear", who: "a", shape: "thrust", scale: 0.92 },
          { type: "evadeWhoosh", who: "b", kind: "backflip" },
        ],
      },
      {
        dur: 0.48,
        spacing: 126,
        aAnim: "hit", aExpr: "hurt",
        bAnim: "quick_shot", bExpr: "angry",
        aDash: -65, bDash: -28,
        damage: { from: "b", to: "a", mult: 0.72, crit: false },
        hitstop: 0.048,
        vfx: [
          { type: "slashSmear", who: "b", shape: "thrust", scale: 0.95 },
          { type: "hit", who: "a" },
        ],
      },
      {
        dur: 0.54,
        spacing: 132,
        aAnim: "stance_step", aExpr: "neutral",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: -35, bDash: -30,
      },
    ]),
  }),

  madness_rapid_exchange: Object.freeze({
    id: "madness_rapid_exchange",
    label: "Measured Martial Exchange",
    beats: Object.freeze([
      {
        dur: 0.58,
        spacing: 92,
        aAnim: "stance_step", aExpr: "neutral",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: 50, bDash: 35,
      },
      {
        dur: 0.44,
        spacing: 62,
        aAnim: "slash_sweep", aExpr: "angry",
        bAnim: "parry", bExpr: "angry",
        aDash: 135, bDash: -24,
        hitstop: 0.045,
        vfx: [
          { type: "slashSmear", who: "a", shape: "sweep", scale: 0.92 },
          { type: "clashLock", at: "mid", intensity: 0.80, spin: 0.32 },
        ],
      },
      {
        dur: 0.44,
        spacing: 60,
        aAnim: "dodge_duck", aExpr: "angry",
        bAnim: "slash_upper", bExpr: "angry",
        aDash: 80, bDash: 75,
        vfx: [
          { type: "slashSmear", who: "b", shape: "upper", scale: 0.90 },
          { type: "evadeWhoosh", who: "a", kind: "duck" },
        ],
      },
      {
        dur: 0.52,
        spacing: 66,
        aAnim: "thrust_lunge", aExpr: "angry",
        bAnim: "hit_heavy", bExpr: "hurt",
        aDash: 185, bDash: -235, bJump: -135,
        damage: { from: "a", to: "b", mult: 0.86, crit: true },
        hitstop: 0.064,
        vfx: [
          { type: "slashSmear", who: "a", shape: "thrust", scale: 1.02 },
          { type: "hit", who: "b" },
        ],
      },
      {
        dur: 0.56,
        spacing: 112,
        aAnim: "stance_step", aExpr: "neutral",
        bAnim: "stance_step", bExpr: "neutral",
        aDash: -45, bDash: -35,
      },
    ]),
  }),

  clash_finisher_climax: Object.freeze({
    id: "clash_finisher_climax",
    label: "Relevancy Clash Finisher",
    isFinisherExchange: true,
    beats: Object.freeze([
      {
        dur: 0.56,
        spacing: 58,
        lockHold: true,
        aAnim: "clash_lock", aExpr: "angry",
        bAnim: "clash_lock", bExpr: "angry",
        aDash: 110, bDash: 90,
        hitstop: 0.055,
        vfx: [
          { type: "clashLock", at: "mid", intensity: 1.15, spin: 0.42 },
        ],
      },
      {
        dur: 0.50,
        spacing: 64,
        aAnim: "slash_sweep", aExpr: "angry",
        bAnim: "guard_break", bExpr: "surprised",
        aDash: 165, bDash: -110,
        hitstop: 0.072,
        vfx: [
          { type: "slashSmear", who: "a", shape: "sweep", scale: 1.12 },
          { type: "guardBreak", who: "b" },
        ],
      },
      {
        dur: 0.66,
        spacing: 70,
        aAnim: "finisher_strike", aExpr: "angry",
        bAnim: "hit_heavy", bExpr: "hurt",
        aDash: 210, bDash: -100,
        triggerKoOnStart: true,
        hitstop: 0.090,
        vfx: [
          { type: "speedLines", who: "a", count: 3, scale: 1.05 },
          { type: "slashSmear", who: "a", shape: "cleave", scale: 1.25 },
        ],
      },
    ]),
  }),
});

export const CHOREO_EXCHANGE_IDS = Object.freeze(Object.keys(CHOREO_EXCHANGES));

/**
 * Coordinates focused, readable choreographed duels driven by live relevancy data.
 * Runs 1 spotlight ambient duel at a time (plus any live Relevancy Clash KO climax)
 * with generous breathing room so spectators can follow every stance, parry, and counter.
 */
export function createChoreographyDirector(callbacks = {}) {
  const MAX_AMBIENT_EXCHANGES = 1;
  const FIGHTER_COOLDOWN_SEC = 4.5;
  const GLOBAL_BREATHER_SEC = 1.1;

  const activeExchanges = new Map();
  const fighterToExchange = new Map();
  const fighterCooldown = new Map();
  let globalBreather = 0;
  let nextId = 1;
  let patternCursor = 0;

  function isInExchange(fighterId) {
    return fighterToExchange.has(fighterId);
  }

  function releaseExchange(ex) {
    if (!ex) return;
    fighterToExchange.delete(ex.aId);
    fighterToExchange.delete(ex.bId);
    fighterCooldown.set(ex.aId, FIGHTER_COOLDOWN_SEC);
    fighterCooldown.set(ex.bId, FIGHTER_COOLDOWN_SEC);
    globalBreather = Math.max(globalBreather, GLOBAL_BREATHER_SEC);
    activeExchanges.delete(ex.id);
    const fA = callbacks.getFighter?.(ex.aId);
    const fB = callbacks.getFighter?.(ex.bId);
    if (fA) {
      fA.choreoId = null;
      fA.choreoRole = null;
      fA.attackCd = Math.max(fA.attackCd || 0, 2.6);
    }
    if (fB) {
      fB.choreoId = null;
      fB.choreoRole = null;
      fB.attackCd = Math.max(fB.attackCd || 0, 2.6);
    }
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

    const dir = fB.x >= fA.x ? 1 : -1;
    fA.facing = dir;
    fB.facing = -dir;

    // Gentle spacing alignment only when far off target reach (avoids jarring teleports)
    const dist = Math.abs(fB.x - fA.x);
    if (beat.spacing && Math.abs(dist - beat.spacing) > 26) {
      const midX = (fA.x + fB.x) * 0.5;
      const desiredHalf = beat.spacing * 0.5;
      const blendHalf = (dist * 0.5) + (desiredHalf - dist * 0.5) * 0.65;
      const bounds = callbacks.getSurfaceBounds?.(fA, fB) || { minX: 60, maxX: 900 };
      const clampX = (v) => Math.max(bounds.minX, Math.min(bounds.maxX, v));
      fA.x = clampX(midX - dir * blendHalf);
      fB.x = clampX(midX + dir * blendHalf);
    }

    const animDur = Math.max(0.32, beat.dur + 0.06);
    if (beat.aAnim) {
      fA.choreoAnim = { name: beat.aAnim, dur: animDur, expr: beat.aExpr || "neutral", seq: (fA.choreoAnim?.seq || 0) + 1 };
      if (beat.aAnim !== "stance_step") fA.attackAnim = Math.max(fA.attackAnim || 0, animDur * 0.65);
    }
    if (beat.bAnim) {
      fB.choreoAnim = { name: beat.bAnim, dur: animDur, expr: beat.bExpr || "neutral", seq: (fB.choreoAnim?.seq || 0) + 1 };
      if (beat.bAnim !== "stance_step") fB.attackAnim = Math.max(fB.attackAnim || 0, animDur * 0.65);
    }

    if (beat.aDash) fA.vx = dir * beat.aDash;
    if (beat.bDash) fB.vx = -dir * beat.bDash;
    if (beat.aJump) { fA.vy = beat.aJump; fA.onGround = false; }
    if (beat.bJump) { fB.vy = beat.bJump; fB.onGround = false; }

    if (beat.hitstop > 0) {
      fA.localHitstop = Math.max(fA.localHitstop || 0, beat.hitstop);
      fB.localHitstop = Math.max(fB.localHitstop || 0, beat.hitstop);
      if (beat.hitstop >= 0.068) {
        callbacks.onCameraShake?.(beat.hitstop * 1.6, beat.hitstop >= 0.08 ? 4.4 : 2.6);
      }
    }

    if (Array.isArray(beat.vfx)) {
      const immediate = [];
      for (const v of beat.vfx) {
        if (v.delay > 0) ex.pendingVfx.push({ ...v, fired: false });
        else immediate.push(v);
      }
      if (immediate.length) fireVfxList(immediate, fA, fB);
    }

    if (beat.damage && callbacks.onBeatDamage) {
      const atk = beat.damage.from === "b" ? fB : fA;
      const def = beat.damage.to === "a" ? fA : fB;
      callbacks.onBeatDamage(atk, def, beat.damage);
    }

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
    if (globalBreather > 0) globalBreather = Math.max(0, globalBreather - dt);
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

      const inFreeze = (fA.localHitstop || 0) > 0 && (fB.localHitstop || 0) > 0;
      if (inFreeze) continue;

      const beat = ex.pattern.beats[ex.beatIndex];
      ex.beatElapsed += dt;

      if (ex.pendingVfx.length) {
        for (const pv of ex.pendingVfx) {
          if (!pv.fired && ex.beatElapsed >= pv.delay) {
            pv.fired = true;
            fireVfxList([pv], fA, fB);
          }
        }
      }

      if (beat?.lockHold) {
        const dir = fB.x >= fA.x ? 1 : -1;
        fA.facing = dir;
        fB.facing = -dir;
        fA.vx *= 0.65;
        fB.vx *= 0.65;
      }

      if (ex.beatElapsed >= (beat?.dur || 0.5)) {
        ex.beatIndex += 1;
        if (ex.beatIndex >= ex.pattern.beats.length) {
          releaseExchange(ex);
        } else {
          applyBeat(ex, fA, fB);
        }
      }
    }

    // 2. Start 1 focused data-driven spotlight duel when arena has breathing room
    let ambientCount = 0;
    for (const ex of activeExchanges.values()) {
      if (!ex.pattern.isFinisherExchange) ambientCount += 1;
    }
    if (ambientCount >= MAX_AMBIENT_EXCHANGES || globalBreather > 0) return;

    const candidates = [];
    for (const f of fightersMap.values()) {
      if (f.koState || fighterToExchange.has(f.id) || (fighterCooldown.get(f.id) || 0) > 0) continue;
      if (activeClash && !activeClash.koTriggered && (f.id === activeClash.winnerId || f.id === activeClash.loserId)) continue;
      if (f.hitstun > 0.1 || !f.onGround) continue;
      candidates.push(f);
    }

    // Prioritize highest live-relevancy rivalry pair standing on the same deck!
    let bestPair = null;
    let bestScore = -Infinity;
    for (let i = 0; i < candidates.length; i += 1) {
      const a = candidates[i];
      for (let j = i + 1; j < candidates.length; j += 1) {
        const b = candidates[j];
        const dx = Math.abs(b.x - a.x);
        const dy = Math.abs(b.y - a.y);
        if (dy < 36 && dx < 140 && dx > 22) {
          const pwrA = Number(a.contender?.effectivePower ?? a.contender?.power ?? (11 - (a.rank || 5)) * 10);
          const pwrB = Number(b.contender?.effectivePower ?? b.contender?.power ?? (11 - (b.rank || 5)) * 10);
          const score = pwrA + pwrB - dx * 0.25;
          if (score > bestScore) {
            bestScore = score;
            bestPair = [a, b];
          }
        }
      }
    }
    if (bestPair) {
      startExchange(bestPair[0], bestPair[1]);
    }
  }

  function clear() {
    for (const ex of [...activeExchanges.values()]) releaseExchange(ex);
    fighterCooldown.clear();
    globalBreather = 0;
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
