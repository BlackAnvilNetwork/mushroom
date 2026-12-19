/**
 * Deterministic, presentation-only visual variation for Mushroom Warrior combat.
 * Combat stats, hit detection, and relevancy outcomes are deliberately unaffected.
 */

export const ATTACK_VFX_STYLES = Object.freeze([
  "crescent",
  "crosscut",
  "thrust",
  "spin",
  "shatter",
]);

export const CRITICAL_ATTACK_VFX_STYLES = Object.freeze([
  "starbreak",
  "ringburst",
  "crosscut",
  "shatter",
]);

export const MAGIC_VFX_STYLES = Object.freeze([
  "arc-orb",
  "ember-bolt",
  "rune-shard",
  "spore-wisp",
  "sun-lance",
]);

export const MAGIC_IMPACT_VFX_STYLES = Object.freeze([
  "nova",
  "sigil",
  "shardburst",
  "bloom",
  "thunder",
]);

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x || 1;
}

function hashSeed(seed) {
  const value = String(seed ?? "mushroom");
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Walk every style before repeating; the seed offsets each fighter's order. */
export function selectVfxStyle(styles, seed, sequence = 0) {
  if (!Array.isArray(styles) || styles.length === 0) return null;

  const count = styles.length;
  const hash = hashSeed(seed);
  const offset = hash % count;
  let stride = ((hash >>> 8) % count) || 1;

  while (gcd(stride, count) !== 1) {
    stride = (stride + 1) % count || 1;
  }

  const step = Math.max(0, Math.floor(Number(sequence) || 0));
  return styles[(offset + ((step * stride) % count)) % count];
}

export function selectAttackVfxStyle(seed, sequence = 0, critical = false) {
  const styles = critical ? CRITICAL_ATTACK_VFX_STYLES : ATTACK_VFX_STYLES;
  return selectVfxStyle(styles, seed, sequence);
}

export function selectMagicVfxStyle(seed, sequence = 0) {
  return selectVfxStyle(MAGIC_VFX_STYLES, seed, sequence);
}

export function selectMagicImpactVfxStyle(seed, sequence = 0) {
  return selectVfxStyle(MAGIC_IMPACT_VFX_STYLES, seed, sequence);
}
