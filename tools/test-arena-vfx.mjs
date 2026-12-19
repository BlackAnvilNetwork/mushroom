import test from "node:test";
import assert from "node:assert/strict";
import {
  ATTACK_VFX_STYLES,
  CRITICAL_ATTACK_VFX_STYLES,
  MAGIC_VFX_STYLES,
  MAGIC_IMPACT_VFX_STYLES,
  selectAttackVfxStyle,
  selectMagicImpactVfxStyle,
  selectMagicVfxStyle,
  selectVfxStyle,
} from "../assets/js/arena-vfx.js";

function assertCyclesAll(select, styles, seed) {
  const seen = new Set(styles.map((_, index) => select(seed, index)));
  assert.deepEqual(seen, new Set(styles));
}

test("successive melee hits cycle through every attack silhouette", () => {
  for (const seed of ["mushroom-1", "mushroom-2", "market-champion", "wildcard"]) {
    assertCyclesAll((id, index) => selectAttackVfxStyle(id, index), ATTACK_VFX_STYLES, seed);
  }
});

test("critical hits use their own high-impact silhouette family", () => {
  for (const seed of ["champion", "challenger", "spore-knight"]) {
    assertCyclesAll((id, index) => selectAttackVfxStyle(id, index, true), CRITICAL_ATTACK_VFX_STYLES, seed);
  }
});

test("magic casts and impacts cycle through all visual variants", () => {
  for (const seed of ["spellcaster-1", "spellcaster-2", "markets", "earth"]) {
    assertCyclesAll(selectMagicVfxStyle, MAGIC_VFX_STYLES, seed);
    assertCyclesAll(selectMagicImpactVfxStyle, MAGIC_IMPACT_VFX_STYLES, seed);
  }
});

test("selection is deterministic and handles empty or negative requests", () => {
  const first = selectMagicVfxStyle("same-fighter", 3);
  assert.equal(selectMagicVfxStyle("same-fighter", 3), first);
  assert.notEqual(selectMagicVfxStyle("same-fighter", 4), first);
  assert.equal(selectVfxStyle([], "empty", 0), null);
  assert.equal(selectVfxStyle(MAGIC_VFX_STYLES, "negative", -10), selectMagicVfxStyle("negative", 0));
});
