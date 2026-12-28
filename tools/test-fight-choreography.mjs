import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../assets/vendor/three.module.min.js";
import { createRibbonCharacterInstance, ANIMATION_STATES } from "../assets/js/ribbon-engine/index.js";
import {
  FIGHT_STYLES,
  FIGHT_STYLE_IDS,
  CHOREO_EXCHANGES,
  CHOREO_EXCHANGE_IDS,
  resolveFightStyle,
  createChoreographyDirector,
  CombatVFX3D,
} from "../assets/js/combat/index.js";

test("all 5 fight styles exist and resolveFightStyle distributes styles cleanly across archetypes", () => {
  assert.equal(FIGHT_STYLE_IDS.length, 5);
  const seen = new Set();
  const samples = [
    { id: "sig-1", archetypeId: "paladinChampion", contender: { desk: "markets" }, rank: 1 },
    { id: "sig-2", archetypeId: "paladinChampion", contender: { desk: "geopolitics" }, rank: 2 },
    { id: "sig-3", archetypeId: "paladinChampion", contender: { desk: "hazards" }, rank: 3 },
    { id: "sig-4", archetypeId: "rangerHero", contender: { desk: "tech" }, rank: 4 },
    { id: "sig-5", archetypeId: "arcaneSage", contender: { desk: "prediction" }, rank: 5 },
    { id: "sig-6", archetypeId: "paladinChampion", contender: { desk: "macro" }, rank: 6 },
    { id: "sig-7", archetypeId: "paladinChampion", contender: { desk: "geopolitics" }, rank: 7 },
    { id: "sig-8", archetypeId: "rangerHero", contender: { desk: "markets" }, rank: 8 },
  ];
  for (const s of samples) {
    const style = resolveFightStyle(s);
    assert.ok(FIGHT_STYLES[style.id], `Unknown style ${style.id}`);
    seen.add(style.id);
  }
  assert.ok(seen.size >= 4, `Expected at least 4 distinct styles across sample roster, got ${[...seen].join(",")}`);
});

test("ribbon animator supports all 5 fight-style stances and all 15 choreographed combat one-shots", () => {
  const inst = createRibbonCharacterInstance(THREE, { name: "ChoreoTestRig" });
  const { animator } = inst;

  for (const styleId of FIGHT_STYLE_IDS) {
    animator.setFightStyle(styleId);
    assert.equal(animator.getFightStyle(), styleId);
    animator.setState("idle", { force: true });
    animator.update(0.05);
    const st = animator.getState();
    assert.ok(Number.isFinite(st.joints.torso.y), `Finite torso.y for style ${styleId}`);
  }

  const choreoStates = [
    "stance_step", "feint", "slash_sweep", "slash_upper", "heavy_cleave", "flurry",
    "thrust_lunge", "spin_kick", "quick_shot", "parry", "clash_lock",
    "dodge_duck", "dodge_backflip", "guard_break", "hit_heavy", "finisher_strike",
  ];
  for (const name of choreoStates) {
    assert.ok(ANIMATION_STATES.includes(name), `ANIMATION_STATES missing ${name}`);
    const ok = animator.triggerOneShot(name, 0.35);
    assert.equal(ok, true, `triggerOneShot(${name}) returned false`);
    assert.equal(animator.isOneShotActive(), true);
    for (let i = 0; i < 6; i += 1) animator.update(0.03);
    const mid = animator.getState();
    assert.ok(Number.isFinite(mid.joints.rightShoulder.x), `Finite rightShoulder.x in ${name}`);
    assert.ok(Number.isFinite(mid.joints.pelvis.x), `Finite pelvis.x in ${name}`);
    // Finish one-shot and confirm clean return to loop
    for (let i = 0; i < 12; i += 1) animator.update(0.03);
    assert.equal(animator.isOneShotActive(), false, `${name} should finish cleanly`);
  }
});

test("ChoreographyDirector coordinates multi-beat exchanges, hitstop, VFX, damage, and KO finishers", () => {
  const fA = { id: "a", x: 560, y: 268, vx: 0, vy: 0, facing: 1, onGround: true, hitstun: 0, koState: null, stats: { atk: 40 }, fightStyle: FIGHT_STYLES.blade_duelist };
  const fB = { id: "b", x: 625, y: 268, vx: 0, vy: 0, facing: -1, onGround: true, hitstun: 0, koState: null, stats: { atk: 40 }, fightStyle: FIGHT_STYLES.nimble_acrobat };
  const fighters = new Map([["a", fA], ["b", fB]]);

  const vfxEvents = [];
  const dmgEvents = [];
  let koFired = false;

  const director = createChoreographyDirector({
    getFighter: (id) => fighters.get(id),
    onVfx: (ev) => vfxEvents.push(ev),
    onBeatDamage: (atk, def, spec) => dmgEvents.push({ atk: atk.id, def: def.id, spec }),
  });

  // Auto-pair nearby fighters
  director.step(0.016, fighters, null);
  assert.equal(director.getActiveCount(), 1);
  assert.equal(director.isInExchange("a"), true);
  assert.equal(director.isInExchange("b"), true);
  assert.ok(fA.choreoAnim?.name, "Attacker received choreoAnim");
  assert.ok(fB.choreoAnim?.name, "Defender received choreoAnim");

  // Run full exchange to completion
  for (let i = 0; i < 280; i += 1) {
    if (fA.localHitstop > 0) fA.localHitstop = Math.max(0, fA.localHitstop - 0.016);
    if (fB.localHitstop > 0) fB.localHitstop = Math.max(0, fB.localHitstop - 0.016);
    director.step(0.016, fighters, null);
  }
  assert.equal(director.getActiveCount(), 0, "Exchange should complete and release fighters");
  assert.ok(vfxEvents.length >= 3, `Expected >= 3 choreography VFX events, got ${vfxEvents.length}`);
  assert.ok(dmgEvents.length >= 1, `Expected >= 1 beat damage event, got ${dmgEvents.length}`);

  // Verify clash_finisher_climax triggers onFinishKo cleanly
  director.startExchange(fA, fB, "clash_finisher_climax", {
    force: true,
    onFinishKo: () => { koFired = true; },
  });
  for (let i = 0; i < 180; i += 1) {
    if (fA.localHitstop > 0) fA.localHitstop = Math.max(0, fA.localHitstop - 0.016);
    if (fB.localHitstop > 0) fB.localHitstop = Math.max(0, fB.localHitstop - 0.016);
    director.step(0.016, fighters, null);
  }
  assert.equal(koFired, true, "clash_finisher_climax must invoke onFinishKo");
  assert.equal(CHOREO_EXCHANGE_IDS.length, 6);
  for (const id of CHOREO_EXCHANGE_IDS) {
    assert.ok(CHOREO_EXCHANGES[id].beats.length >= 3, `Pattern ${id} should have >= 3 beats`);
  }
});

test("CombatVFX3D handles all 5 kinetic choreography VFX events and sloped arenaPlatforms cleanly", () => {
  const scene = new THREE.Scene();
  const S = 44;
  const map = (sx, sy) => new THREE.Vector3(sx / S, -sy / S, 10);
  const slopedPlats = [
    {
      id: "top_deck", x: 269, y: 125, w: 633, h: 18, solid: false, tier: "apex",
      segments: [
        { x0: 269, y0: 161, x1: 413, y1: 161 },
        { x0: 413, y0: 161, x1: 466, y1: 125 },
        { x0: 466, y0: 125, x1: 902, y1: 125 },
      ],
    },
    { id: "lower_right", x: 557, y: 393, w: 288, h: 24, solid: true, tier: "main" },
  ];
  const vfx = new CombatVFX3D(THREE, scene, map, { arenaMode: true, arenaPlatforms: slopedPlats, vfxTimeScale: 4 });
  // Check sloped ramp midpoint interpolation (x=439.5 is midpoint of 413..466 -> y=143)
  assert.equal(vfx._arenaPlatformTopStage(340, 150), 161);
  assert.equal(Math.round(vfx._arenaPlatformTopStage(439.5, 130)), 143);
  assert.equal(vfx._arenaPlatformTopStage(700, 110), 125);

  const rt = {
    fighters: new Map([
      ["a", { id: "a", side: "A", characterId: "paladinChampion", x: 620, y: 125, facing: 1 }],
      ["b", { id: "b", side: "B", characterId: "rangerHero", x: 685, y: 125, facing: -1 }],
    ]),
  };
  for (const shape of ["sweep", "upper", "cleave", "flurry", "spin", "thrust"]) {
    vfx.handleEvent({ type: "slashSmear", fighterId: "a", x: 620, y: 125, facing: 1, shape, element: "divine" }, rt);
  }
  vfx.handleEvent({ type: "clashLock", x: 652, y: 125, intensity: 1.2 }, rt);
  vfx.handleEvent({ type: "speedLines", fighterId: "a", x: 620, y: 125, dirX: 1, dirY: 0, count: 3 }, rt);
  vfx.handleEvent({ type: "evadeWhoosh", fighterId: "b", x: 685, y: 125, facing: -1, kind: "backflip" }, rt);
  vfx.handleEvent({ type: "guardBreak", targetId: "b", x: 685, y: 125 }, rt);
  assert.ok(vfx.effects.length > 0, "Expected active 3D choreography effects");

  for (let i = 0; i < 40; i += 1) vfx.update(1 / 60);
  assert.equal(vfx.effects.length, 0, "All choreography effects should expire and dispose cleanly");
  vfx.dispose();
});
