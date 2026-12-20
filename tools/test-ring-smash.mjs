import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  RING_SMASH_CHANCE,
  RING_SMASH_DRAMATIC_CHANCE,
  RING_SMASH_FLY_SEC,
  RING_SMASH_SPLAT_SEC,
  RING_SMASH_SLIDE_SEC,
  isRingSmashState,
  ringSmashSlideProgress,
  rollRingSmash,
} from "../assets/js/arena-3d.js";

test("ring smash chances are rare: 20% normally, 28% on dramatic KOs", () => {
  assert.equal(RING_SMASH_CHANCE, 0.2);
  assert.equal(RING_SMASH_DRAMATIC_CHANCE, 0.28);
  assert.equal(rollRingSmash(false, () => 0.19), true);
  assert.equal(rollRingSmash(false, () => 0.21), false);
  assert.equal(rollRingSmash(true, () => 0.27), true);
  assert.equal(rollRingSmash(true, () => 0.29), false);
});

test("ring smash phases are dramatic but bounded in duration", () => {
  assert.ok(RING_SMASH_FLY_SEC >= 0.34 && RING_SMASH_FLY_SEC <= 0.42);
  assert.ok(RING_SMASH_SPLAT_SEC >= 0.55 && RING_SMASH_SPLAT_SEC <= 0.7);
  assert.ok(RING_SMASH_SLIDE_SEC >= 0.95 && RING_SMASH_SLIDE_SEC <= 1.25);
  assert.ok(isRingSmashState("smash_fly") && isRingSmashState("smash_splat") && isRingSmashState("smash_slide"));
  assert.equal(isRingSmashState("launched"), false);
});

test("slide creeps slowly at first, then accelerates, and ends at 1", () => {
  assert.equal(ringSmashSlideProgress(0), 0);
  const creep = ringSmashSlideProgress(0.3);
  assert.ok(creep < 0.05, `creep should be tiny, got ${creep}`);
  let prev = ringSmashSlideProgress(0.3);
  let prevSpeed = -1;
  for (let t = 0.35; t <= RING_SMASH_SLIDE_SEC; t += 0.05) {
    const p = ringSmashSlideProgress(t);
    assert.ok(p >= prev);
    const speed = p - prev;
    assert.ok(speed >= prevSpeed - 1e-9, "slide accelerates");
    prevSpeed = speed;
    prev = p;
  }
  assert.ok(Math.abs(ringSmashSlideProgress(RING_SMASH_SLIDE_SEC) - 1) < 1e-6);
  assert.ok(Math.abs(ringSmashSlideProgress(5) - 1) < 1e-6);
});

test("arena wires ring smash into every ring-out path and cleans up like a ring-out", () => {
  const src = fs.readFileSync(new URL("../assets/js/arena-3d.js", import.meta.url), "utf8");
  assert.equal((src.match(/maybeStartRingSmash\(/g) || []).length, 4); // def + departing + clash KO + finisher throw
  assert.match(src, /if \(isRingSmashState\(f\.koState\)\) \{\s*stepRingSmash\(f, dt\);\s*continue;/);
  assert.match(src, /function finishKoFighter[\s\S]*?fighters\.delete\(f\.id\)[\s\S]*?syncFightersFromSession\(\)/);
  assert.doesNotMatch(src, /RING SMASH!/);
});
