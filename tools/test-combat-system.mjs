import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

import {
  CHARACTER_PROFILES,
  CHARACTER_IDS,
  WEAPONS,
  ELEMENTS,
  CORE_ELEMENT_IDS,
  SIGNATURE_MOVES_LIST,
  SIGNATURE_MOVES_BY_ID,
  getAvailableMoveIdsForLoadout,
  computeMoveTimeline,
  applyMoveTweaks,
  serializeMoveCanonical,
  validateMove,
  generateMove,
  generateThreeClassShowcase,
  CombatRuntime,
  CombatVFXRenderer,
} from "../assets/js/combat/index.js";
import {
  CLASS_KITS,
  CLASS_ARCHETYPE_IDS,
  UNIVERSAL_KO_MOVE_ID,
  resolveClassArchetype,
  getClassKit,
  getClassMoves,
  getClassKitValidationPairs,
  selectClassAbility,
  getMoveStatusEffect,
  ULTIMATE_FINISHER_MOVE_IDS,
  HEAVY_BIG_HIT_MOVE_IDS,
  FINISHER_MOVE_IDS,
  isFinisherMove,
  isUltimateFinisherMove,
  isHeavyBigHitMove,
  getFinisherTier,
  getFinisherVfxDurationSec,
  computeFinisherRingOutSchedule,
} from "../assets/js/combat/class-kits.js";

test("1. Three character profiles produce measurably distinct choreography even with VFX OFF", () => {
  const pal = CHARACTER_PROFILES.paladinChampion;
  const rng = CHARACTER_PROFILES.rangerHero;
  const sag = CHARACTER_PROFILES.arcaneSage;

  // Distinct preferred ranges & attack rhythms
  assert.ok(pal.preferredRange.ideal < rng.preferredRange.ideal, "Paladin fights closer than Ranger");
  assert.ok(rng.preferredRange.ideal < sag.preferredRange.ideal, "Ranger fights closer than Arcane Sage");
  assert.ok(pal.attackRhythm.anticipationBias > rng.attackRhythm.anticipationBias, "Armored Paladin has heavier windup than nimble Ranger");
  assert.ok(sag.choreographyWeights.hoverAmplitude > pal.choreographyWeights.hoverAmplitude, "Arcane Sage hovers while Paladin is grounded");

  // Run procedural moves for all 3 classes with vfxEnabled: false and verify distinct trajectories & timings
  const showcase = generateThreeClassShowcase(3000);
  const timings = showcase.map(({ move }) => computeMoveTimeline(move).totalMs);
  const attackPrims = showcase.map(({ move }) => move.primitives.attack[0]);
  assert.equal(showcase.length, 3);
  assert.ok(new Set(timings).size >= 2, "Distinct classes generate distinct timing profiles");
  assert.ok(new Set(attackPrims).size >= 2, "Distinct classes pick distinct attack primitives");

  // Verify VFX OFF produces zero particles/ribbons while runtime choreography still executes
  const rt = new CombatRuntime();
  const vfx = new CombatVFXRenderer({ vfxEnabled: false });
  vfx.attach(rt);
  rt.addFighter({ id: "a", team: "A", characterId: "paladinChampion", weaponId: "claymore", x: 240 });
  rt.addFighter({ id: "b", team: "B", characterId: "rangerHero", weaponId: "oakLanternStaff", x: 320 });
  assert.equal(rt.startMove("a", showcase[0].move, { targetId: "b" }), true);
  for (let i = 0; i < 45; i++) rt.step(16);
  assert.equal(vfx.particles.length, 0, "VFX OFF emits zero particles");
  assert.equal(vfx.ribbons.size, 0, "VFX OFF emits zero ribbons");
  assert.ok(rt.fighters.get("b").totalDamageTaken > 0, "Combat runtime still deals real hit damage with VFX OFF");
});

test("2. All 20 named moves exist, pass 7-axis validation, and execute cleanly through all phases", () => {
  const expectedIds = [
    "claymore_arc_slash", "shield_bash_shockwave", "perfect_parry", "divine_smite",
    "arcane_bolt_barrage", "rune_circle_summon", "gravity_well", "blink_step", "meteor_call",
    "mycelium_root_snare", "spore_cloud_burst", "piercing_arrow_volley", "overgrowth",
    "flame_whirl", "ice_shatter", "chain_lightning", "ignition_explosion",
    "dash_trail", "heal_spores", "defeat_dissolve",
  ];

  assert.equal(SIGNATURE_MOVES_LIST.length, 20, "Must contain all 20 named moves");
  for (const id of expectedIds) {
    const move = SIGNATURE_MOVES_BY_ID[id];
    assert.ok(move, `Missing named move: ${id}`);

    const report = validateMove(move, {
      character: CHARACTER_PROFILES[move.archetype],
      weapon: WEAPONS[move.weaponId],
    });
    assert.equal(report.valid, true, `Move ${id} failed validation: ${report.errors.join("; ")}`);
    for (const axis of ["reachability", "weaponCompatibility", "timing", "cost", "cooldown", "balance", "performance"]) {
      assert.equal(report.axes[axis].ok, true, `Move ${id} failed axis ${axis}: ${report.axes[axis].detail}`);
    }

    // Execute move in real CombatRuntime and verify it traverses phases and completes
    const rt = new CombatRuntime();
    rt.addFighter({ id: "hero", team: "A", characterId: move.archetype, weaponId: move.weaponId, x: 240 });
    rt.addFighter({ id: "target", team: "B", characterId: "paladinChampion", weaponId: "swordAndShield", x: 330, maxHp: 500, hp: 500 });
    const started = rt.startMove("hero", move, { targetId: "target", force: true });
    assert.equal(started, true, `Move ${id} failed to start`);

    const seenPhases = new Set(["anticipation"]);
    rt.onEvent((ev) => {
      if (ev.type === "phaseChange") seenPhases.add(ev.phase);
    });

    const tl = computeMoveTimeline(move);
    const steps = Math.ceil((tl.totalMs + 450) / 16);
    for (let i = 0; i < steps; i++) rt.step(16);

    assert.ok(seenPhases.has("execution"), `Move ${id} never entered execution`);
    assert.ok(seenPhases.has("followThrough"), `Move ${id} never entered followThrough`);
    assert.ok(seenPhases.has("recovery"), `Move ${id} never entered recovery`);
  }

  // Verify each character has >= 3 signature moves
  for (const cid of CHARACTER_IDS) {
    assert.ok(CHARACTER_PROFILES[cid].signatureMoveIds.length >= 3, `${cid} must have >= 3 signature moves`);
  }
});

test("3. Equipment changes dynamically alter available moves, reach, timing, and validation", () => {
  const withClaymore = getAvailableMoveIdsForLoadout("paladinChampion", "claymore", SIGNATURE_MOVES_LIST);
  const withLongbow = getAvailableMoveIdsForLoadout("rangerHero", "longbow", SIGNATURE_MOVES_LIST);
  assert.ok(withClaymore.includes("claymore_arc_slash"));
  assert.ok(!withClaymore.includes("piercing_arrow_volley"));
  assert.ok(withLongbow.includes("piercing_arrow_volley"));
  assert.ok(!withLongbow.includes("claymore_arc_slash"));

  // Validating Claymore Arc Slash while equipping Longbow must fail weaponCompatibility
  const badReport = validateMove(SIGNATURE_MOVES_BY_ID.claymore_arc_slash, {
    character: CHARACTER_PROFILES.rangerHero,
    weapon: WEAPONS.longbow,
  });
  assert.equal(badReport.valid, false);
  assert.equal(badReport.axes.weaponCompatibility.ok, false);

  // Procedural generator responds to weapon change (reach & timing)
  const heavy = generateMove({ characterId: "rangerHero", weaponId: "claymore", element: "physical", seed: 777 }).move;
  const nimble = generateMove({ characterId: "rangerHero", weaponId: "twinDaggers", element: "physical", seed: 777 }).move;
  assert.ok(computeMoveTimeline(heavy).totalMs > computeMoveTimeline(nimble).totalMs, "Claymore timing is heavier than Twin Daggers");
});

test("4. All 5 core elements (fire, ice, lightning, mycelium, gravity) change gameplay behavior", () => {
  // FIRE: leaves lingering burn zone & ticks DoT
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "paladinChampion", weaponId: "claymore", x: 260 });
    rt.addFighter({ id: "b", team: "B", characterId: "paladinChampion", weaponId: "swordAndShield", x: 325, maxHp: 300, hp: 300 });
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.flame_whirl, { targetId: "b", force: true });
    let zoneTicks = 0;
    rt.onEvent((e) => { if (e.type === "zoneTick" && e.kind === "burnZone") zoneTicks++; });
    for (let i = 0; i < 120; i++) rt.step(16);
    assert.ok(zoneTicks >= 1, "Fire must spawn a burnZone that ticks DoT");
  }

  // ICE: freezes target solid, and hitting a frozen target triggers Ice Shatter bonus
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "rangerHero", weaponId: "twinDaggers", x: 260 });
    rt.addFighter({ id: "b", team: "B", characterId: "paladinChampion", weaponId: "swordAndShield", x: 325, maxHp: 300, hp: 300 });
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.ice_shatter, { targetId: "b", force: true });
    for (let i = 0; i < 40; i++) rt.step(16);
    assert.equal(rt.fighters.get("b").state, "frozen", "Ice hit must freeze target");

    // Second strike shatters frozen crystal for bonus damage
    let shattered = false;
    rt.onEvent((e) => { if (e.type === "shatter") shattered = true; });
    rt.fighters.get("a").x = 270;
    rt.fighters.get("a").activeMove = null;
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.claymore_arc_slash, { targetId: "b", force: true });
    for (let i = 0; i < 45; i++) rt.step(16);
    assert.equal(shattered, true, "Hitting a frozen target must trigger Ice Shatter");
  }

  // LIGHTNING: chains across multiple targets
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "arcaneSage", weaponId: "arcaneStaff", x: 200 });
    rt.addFighter({ id: "t1", team: "B", characterId: "rangerHero", weaponId: "longbow", x: 340, maxHp: 200, hp: 200 });
    rt.addFighter({ id: "t2", team: "B", characterId: "rangerHero", weaponId: "longbow", x: 450, maxHp: 200, hp: 200 });
    rt.addFighter({ id: "t3", team: "B", characterId: "rangerHero", weaponId: "longbow", x: 560, maxHp: 200, hp: 200 });
    let jumps = 0;
    rt.onEvent((e) => { if (e.type === "chainJump") jumps++; });
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.chain_lightning, { targetId: "t1", force: true });
    for (let i = 0; i < 40; i++) rt.step(16);
    assert.ok(jumps >= 2, `Chain Lightning must jump across nearby enemies (got ${jumps} jumps)`);
  }

  // MYCELIUM: roots target in place & spawns spore zone
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "rangerHero", weaponId: "oakLanternStaff", x: 240 });
    rt.addFighter({ id: "b", team: "B", characterId: "paladinChampion", weaponId: "claymore", x: 345, maxHp: 250, hp: 250 });
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.mycelium_root_snare, { targetId: "b", force: true });
    for (let i = 0; i < 40; i++) rt.step(16);
    assert.equal(rt.fighters.get("b").state, "rooted", "Mycelium must root target");
    assert.ok(rt.zones.some((z) => z.kind === "sporeZone"), "Mycelium must spawn a spreading sporeZone");
  }

  // GRAVITY: pulls and displaces target inward toward the vortex center
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "arcaneSage", weaponId: "arcaneStaff", x: 220 });
    rt.addFighter({ id: "b", team: "B", characterId: "rangerHero", weaponId: "longbow", x: 455, maxHp: 250, hp: 250 });
    const startX = rt.fighters.get("b").x;
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.gravity_well, { targetId: "b", force: true });
    for (let i = 0; i < 85; i++) rt.step(16);
    assert.ok(rt.fighters.get("b").x < startX - 20, `Gravity Well must displace target inward (start=${startX}, end=${rt.fighters.get("b").x})`);
  }
});

test("5. Explicit combat states: block, dodge i-frames, perfect parry time-slow, cooldowns, combos, defeat", () => {
  // Blocking reduces damage to chip
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "paladinChampion", weaponId: "claymore", x: 260 });
    rt.addFighter({ id: "b", team: "B", characterId: "paladinChampion", weaponId: "swordAndShield", x: 320, maxHp: 200, hp: 200 });
    rt.triggerBlock("b", 1200);
    let blocked = false;
    rt.onEvent((e) => { if (e.type === "block") blocked = true; });
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.claymore_arc_slash, { targetId: "b", force: true });
    for (let i = 0; i < 45; i++) rt.step(16);
    assert.equal(blocked, true);
    assert.ok(rt.fighters.get("b").totalDamageTaken < 10, "Blocking reduces hit to light chip damage");
  }

  // Dodging grants i-frames (zero damage)
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "paladinChampion", weaponId: "claymore", x: 260 });
    rt.addFighter({ id: "b", team: "B", characterId: "rangerHero", weaponId: "twinDaggers", x: 315, maxHp: 200, hp: 200 });
    rt.fighters.get("b").iFramesMs = 800;
    let dodged = false;
    rt.onEvent((e) => { if (e.type === "dodge") dodged = true; });
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.claymore_arc_slash, { targetId: "b", force: true });
    for (let i = 0; i < 45; i++) rt.step(16);
    assert.equal(dodged, true);
    assert.equal(rt.fighters.get("b").totalDamageTaken, 0, "Dodge i-frames prevent damage");
  }

  // Perfect Parry triggers time-slow and staggers the attacker
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "paladinChampion", weaponId: "claymore", x: 260 });
    rt.addFighter({ id: "b", team: "B", characterId: "paladinChampion", weaponId: "swordAndShield", x: 315, maxHp: 200, hp: 200 });
    rt.triggerParry("b", 700);
    let parried = false;
    rt.onEvent((e) => { if (e.type === "perfectParry") parried = true; });
    rt.startMove("a", SIGNATURE_MOVES_BY_ID.claymore_arc_slash, { targetId: "b", force: true });
    for (let i = 0; i < 30; i++) rt.step(16);
    assert.equal(parried, true, "Perfect parry must trigger");
    assert.equal(rt.fighters.get("a").state, "staggered", "Parried attacker becomes staggered");
    assert.ok(rt.timeScale < 0.5, "Perfect parry slows time");
  }

  // Cooldown enforcement & Defeat transition
  {
    const rt = new CombatRuntime();
    rt.addFighter({ id: "a", team: "A", characterId: "paladinChampion", weaponId: "claymore", x: 260 });
    rt.addFighter({ id: "b", team: "B", characterId: "arcaneSage", weaponId: "arcaneStaff", x: 320, maxHp: 20, hp: 20 });
    assert.equal(rt.startMove("a", SIGNATURE_MOVES_BY_ID.claymore_arc_slash, { targetId: "b" }), true);
    assert.equal(rt.canExecuteMove("a", SIGNATURE_MOVES_BY_ID.claymore_arc_slash).ok, false, "Move on cooldown/busy cannot immediately restart");
    for (let i = 0; i < 50; i++) rt.step(16);
    assert.equal(rt.fighters.get("b").state, "defeated", "Target at 0 HP transitions to defeated");
  }
});

test("6. Procedural generator produces valid moves for all 3 classes and replays byte-for-byte identically from seed", () => {
  for (const cid of CHARACTER_IDS) {
    const prof = CHARACTER_PROFILES[cid];
    for (const elem of CORE_ELEMENT_IDS) {
      const cfg = { characterId: cid, weaponId: prof.defaultWeaponId, element: elem, seed: 4242 };
      const run1 = generateMove(cfg);
      const run2 = generateMove(cfg);

      assert.equal(run1.validation.valid, true, `Generated move for ${cid}/${elem} failed validation: ${run1.validation.errors.join("; ")}`);
      assert.equal(
        serializeMoveCanonical(run1.move),
        serializeMoveCanonical(run2.move),
        `Seed replay must be byte-for-byte identical for ${cid}/${elem}`
      );
    }
  }

  // Tweaking move in Lab preserves schema & updates timeline cleanly
  const tweaked = applyMoveTweaks(SIGNATURE_MOVES_BY_ID.claymore_arc_slash, { anticipationScale: 1.2, reachScale: 1.1 });
  assert.equal(validateMove(tweaked).valid, true);
});

test("7. Performance profiling: generation < 5ms/move, 6-fighter runtime step < 1ms/tick", () => {
  const genCount = 150;
  const t0 = performance.now();
  const generated = [];
  for (let i = 0; i < genCount; i++) {
    const cid = CHARACTER_IDS[i % CHARACTER_IDS.length];
    const elem = CORE_ELEMENT_IDS[i % CORE_ELEMENT_IDS.length];
    generated.push(generateMove({ characterId: cid, weaponId: CHARACTER_PROFILES[cid].defaultWeaponId, element: elem, seed: 9000 + i }).move);
  }
  const genMs = (performance.now() - t0) / genCount;

  const rt = new CombatRuntime();
  for (let i = 0; i < 6; i++) {
    const cid = CHARACTER_IDS[i % 3];
    rt.addFighter({
      id: `f${i}`,
      team: i < 3 ? "A" : "B",
      characterId: cid,
      weaponId: CHARACTER_PROFILES[cid].defaultWeaponId,
      x: 180 + i * 90,
      maxHp: 5000,
      hp: 5000,
    });
  }
  for (let i = 0; i < 6; i++) {
    rt.startMove(`f${i}`, generated[i], { force: true });
  }

  const ticks = 300;
  const s0 = performance.now();
  for (let i = 0; i < ticks; i++) rt.step(16);
  const stepMs = (performance.now() - s0) / ticks;

  console.log(`[PERF] move generation: ${genMs.toFixed(3)} ms/move (${genCount} moves) | 6-fighter runtime step: ${stepMs.toFixed(3)} ms/tick (${ticks} ticks)`);
  assert.ok(genMs < 5.0, `Generation too slow: ${genMs.toFixed(3)}ms`);
  assert.ok(stepMs < 1.0, `Runtime step too slow: ${stepMs.toFixed(3)}ms`);
});

test("Class kits cover all 3 canonical archetypes and resolve every role alias deterministically", () => {
  assert.deepEqual(CLASS_ARCHETYPE_IDS, ["paladinChampion", "rangerHero", "arcaneSage"]);
  for (const arch of CLASS_ARCHETYPE_IDS) {
    const kit = getClassKit(arch);
    assert.equal(kit.id, arch);
    assert.ok(kit.moveIds.length >= 5, `${arch} should have at least 5 signature moves`);
    assert.equal(getClassMoves(arch).length, kit.moveIds.length);
  }
  assert.ok(SIGNATURE_MOVES_BY_ID[UNIVERSAL_KO_MOVE_ID], "Universal KO move defeat_dissolve must exist");

  // Paladin aliases
  for (const alias of ["tank", "paladin", "vanguard", "warrior", "sentinel", "knight", "paladinChampion"]) {
    assert.equal(resolveClassArchetype(alias), "paladinChampion", `alias ${alias} -> paladinChampion`);
  }
  // Ranger aliases
  for (const alias of ["ranger", "scout", "archer", "druid", "rogue", "skirmisher", "rangerHero"]) {
    assert.equal(resolveClassArchetype(alias), "rangerHero", `alias ${alias} -> rangerHero`);
  }
  // Sage aliases
  for (const alias of ["sage", "mage", "wizard", "oracle", "caster", "analyst", "arcaneSage"]) {
    assert.equal(resolveClassArchetype(alias), "arcaneSage", `alias ${alias} -> arcaneSage`);
  }
  // Deterministic fallback for arbitrary unknown strings
  const a = resolveClassArchetype("mysterious_unknown_agent_42");
  const b = resolveClassArchetype("mysterious_unknown_agent_42");
  assert.equal(a, b);
  assert.ok(CLASS_ARCHETYPE_IDS.includes(a));
});

test("Every move in every class kit + defeat_dissolve passes strict 7-axis validateMove", () => {
  for (const arch of CLASS_ARCHETYPE_IDS) {
    const pairs = getClassKitValidationPairs(arch);
    assert.ok(pairs.length >= 5);
    for (const pair of pairs) {
      assert.ok(pair.move, `Missing move in ${arch} kit`);
      const v = validateMove(pair.move, { character: pair.character, weapon: pair.weapon });
      assert.equal(v.valid, true, `${arch} / ${pair.move.id} (${pair.weaponId}) failed validation: ${v.errors.join("; ")}`);
    }
  }
  const koVal = validateMove(SIGNATURE_MOVES_BY_ID[UNIVERSAL_KO_MOVE_ID]);
  assert.equal(koVal.valid, true, `defeat_dissolve failed validation: ${koVal.errors.join("; ")}`);
});

test("Tactical selectClassAbility picks role-appropriate moves and respects cooldowns & energy", () => {
  // 1. Forest Ranger: heals when HP <= 56%, snares close rusher, casts Overgrowth at peak energy
  const rangerHeal = selectClassAbility(
    { archetypeId: "rangerHero", hp: 45, maxHp: 100, energy: 50, cooldowns: new Map() },
    { distance: 150, nearbyEnemyCount: 1 }
  );
  assert.equal(rangerHeal.moveId, "heal_spores");
  assert.equal(rangerHeal.isHeal, true);

  const rangerSnare = selectClassAbility(
    { archetypeId: "rangerHero", hp: 95, maxHp: 100, energy: 40, cooldowns: new Map() },
    { distance: 90, nearbyEnemyCount: 1 }
  );
  assert.equal(rangerSnare.moveId, "mycelium_root_snare");
  assert.equal(getMoveStatusEffect(rangerSnare.move)?.id, "rooted");

  const rangerUlt = selectClassAbility(
    { archetypeId: "rangerHero", hp: 95, maxHp: 100, energy: 90, cooldowns: new Map() },
    { distance: 200, nearbyEnemyCount: 2 }
  );
  assert.equal(rangerUlt.moveId, "overgrowth");
  assert.equal(rangerUlt.isUltimate, true);

  // 2. Paladin Champion: parries under threat, Flame Whirl when surrounded, Divine Smite finisher
  const paladinParry = selectClassAbility(
    { archetypeId: "paladinChampion", hp: 70, maxHp: 140, energy: 30, cooldowns: new Map() },
    { distance: 70, incomingThreat: true }
  );
  assert.equal(paladinParry.moveId, "perfect_parry");

  const paladinWhirl = selectClassAbility(
    { archetypeId: "paladinChampion", hp: 100, maxHp: 140, energy: 35, cooldowns: new Map() },
    { distance: 80, nearbyEnemyCount: 3, incomingThreat: false }
  );
  assert.equal(paladinWhirl.moveId, "flame_whirl");

  const paladinUlt = selectClassAbility(
    { archetypeId: "paladinChampion", hp: 120, maxHp: 140, energy: 85, cooldowns: new Map() },
    { distance: 100, targetHpRatio: 0.3 }
  );
  assert.equal(paladinUlt.moveId, "divine_smite");

  // 3. Arcane Sage: blinks away from melee pressure, Gravity Well vs crowd, Meteor Call at peak energy
  const sageBlink = selectClassAbility(
    { archetypeId: "arcaneSage", hp: 65, maxHp: 100, energy: 40, cooldowns: new Map() },
    { distance: 60, incomingThreat: true }
  );
  assert.equal(sageBlink.moveId, "blink_step");

  const sageGravity = selectClassAbility(
    { archetypeId: "arcaneSage", hp: 95, maxHp: 100, energy: 50, cooldowns: new Map() },
    { distance: 220, nearbyEnemyCount: 3 }
  );
  assert.equal(sageGravity.moveId, "gravity_well");

  const sageUlt = selectClassAbility(
    { archetypeId: "arcaneSage", hp: 95, maxHp: 100, energy: 95, cooldowns: new Map() },
    { distance: 240, nearbyEnemyCount: 1 }
  );
  assert.equal(sageUlt.moveId, "meteor_call");

  // 4. Cooldown & energy enforcement: when heal_spores is on cooldown, Ranger must NOT pick it
  const rangerNoHeal = selectClassAbility(
    { archetypeId: "rangerHero", hp: 40, maxHp: 100, energy: 30, cooldowns: new Map([["heal_spores", 4.0]]) },
    { distance: 200, nearbyEnemyCount: 1 }
  );
  assert.notEqual(rangerNoHeal.moveId, "heal_spores");
});

test("Finisher classification cleanly distinguishes ultimates, heavy big hits, and standard moves", () => {
  for (const id of ["divine_smite", "meteor_call", "overgrowth"]) {
    assert.equal(isUltimateFinisherMove(id), true, `${id} should be ultimate finisher`);
    assert.equal(isFinisherMove(id), true, `${id} should be finisher`);
    assert.equal(getFinisherTier(id), "ultimate");
    assert.ok(ULTIMATE_FINISHER_MOVE_IDS.includes(id));
    assert.ok(FINISHER_MOVE_IDS.includes(id));
  }
  for (const id of ["gravity_well", "ignition_explosion", "flame_whirl"]) {
    assert.equal(isHeavyBigHitMove(id), true, `${id} should be heavy big hit`);
    assert.equal(isFinisherMove(id), true, `${id} should be finisher`);
    assert.equal(isUltimateFinisherMove(id), false, `${id} should not be ultimate`);
    assert.equal(getFinisherTier(id), "heavy");
    assert.ok(HEAVY_BIG_HIT_MOVE_IDS.includes(id));
  }
  for (const id of ["claymore_arc_slash", "piercing_arrow_volley", "arcane_bolt_barrage", "blink_step"]) {
    assert.equal(isFinisherMove(id), false, `${id} should not be finisher`);
    assert.equal(getFinisherTier(id), "standard");
  }
});

test("selectClassAbility enforces arena finisher concurrency cap & global cooldown with smooth fallback", () => {
  const paladinCapped = selectClassAbility(
    { archetypeId: "paladinChampion", hp: 130, maxHp: 140, energy: 100, cooldowns: new Map() },
    { distance: 100, targetHpRatio: 0.25, activeFinisherCount: 1, maxConcurrentFinishers: 1 }
  );
  assert.notEqual(paladinCapped.moveId, "divine_smite");
  assert.equal(paladinCapped.isUltimate, false);

  const rangerCapped = selectClassAbility(
    { archetypeId: "rangerHero", hp: 100, maxHp: 100, energy: 100, cooldowns: new Map() },
    { distance: 200, targetHpRatio: 0.25, activeFinisherCount: 1, maxConcurrentFinishers: 1 }
  );
  assert.notEqual(rangerCapped.moveId, "overgrowth");
  assert.equal(rangerCapped.isUltimate, false);

  const sageCapped = selectClassAbility(
    { archetypeId: "arcaneSage", hp: 100, maxHp: 100, energy: 100, cooldowns: new Map() },
    { distance: 240, targetHpRatio: 0.25, activeFinisherCount: 1, maxConcurrentFinishers: 1 }
  );
  assert.notEqual(sageCapped.moveId, "meteor_call");
  assert.equal(sageCapped.isUltimate, false);

  const paladinGlobalCd = selectClassAbility(
    { archetypeId: "paladinChampion", hp: 130, maxHp: 140, energy: 100, cooldowns: new Map() },
    { distance: 100, targetHpRatio: 0.25, activeFinisherCount: 0, finisherCooldownRemaining: 2.0 }
  );
  assert.notEqual(paladinGlobalCd.moveId, "divine_smite");

  const paladinFree = selectClassAbility(
    { archetypeId: "paladinChampion", hp: 130, maxHp: 140, energy: 85, cooldowns: new Map() },
    { distance: 110, targetHpRatio: 0.35, targetDmgPct: 80, activeFinisherCount: 0, finisherCooldownRemaining: 0 }
  );
  assert.equal(paladinFree.moveId, "divine_smite");
  assert.equal(paladinFree.isFinisher, true);
  assert.equal(paladinFree.finisherTier, "ultimate");
});

test("computeFinisherRingOutSchedule queues lethal ring-out throw right before finisher VFX dies (~75-85%)", () => {
  for (const id of FINISHER_MOVE_IDS) {
    const dur = getFinisherVfxDurationSec(id);
    const sched = computeFinisherRingOutSchedule(id);
    assert.equal(sched.moveId, id);
    assert.equal(sched.isFinisher, true);
    assert.equal(sched.effectDurationSec, dur);
    assert.ok(sched.throwRatio >= 0.75 && sched.throwRatio <= 0.85, `${id} throwRatio ${sched.throwRatio} should be in [0.75, 0.85]`);
    assert.ok(sched.holdDurationSec > 0.9, `${id} holdDurationSec should delay throw rather than instant launch at 0ms`);
    assert.ok(sched.remainingEffectSec > 0.15, `${id} throw should trigger before VFX dies`);
    assert.ok(Math.abs((sched.holdDurationSec + sched.remainingEffectSec) - sched.effectDurationSec) < 0.01);
  }
});
