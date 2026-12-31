import test from "node:test";
import assert from "node:assert/strict";
import { WORDS } from "../assets/js/pointer-dictionary.js";
import { encodePointer, decodePointer } from "../assets/js/pointer-codec.js";
import { resolveShareUrl, parseDeepLinkParams, shortSignalId } from "../assets/js/share-utils.js";

test("v1 dictionary is frozen, unique, and valid", () => {
  assert.equal(WORDS.length, 4096);
  assert.equal(new Set(WORDS).size, 4096);
  assert.ok(Object.isFrozen(WORDS));
  assert.ok(WORDS.every(word => /^[a-z]{3,7}$/.test(word)));
});

test("stable published-format vector and boundaries", () => {
  assert.equal(encodePointer("2e28d0607f1d"), "ConcertMidiGuessVictory");
  for (const hex of ["000000000000", "000000000001", "ffffffffffff", "012345abcdef", "ABCDEF012345"]) {
    assert.equal(decodePointer(encodePointer(hex)), hex.toLowerCase());
  }
});

test("all 4096 indices in every position round-trip without collisions", () => {
  const seen = new Map();
  for (const shift of [0n, 12n, 24n, 36n]) {
    for (let i = 0; i < 4096; i++) {
      const hex = (BigInt(i) << shift).toString(16).padStart(12, "0");
      const slug = encodePointer(hex);
      assert.equal(decodePointer(slug), hex);
      assert.ok(!seen.has(slug) || seen.get(slug) === hex);
      seen.set(slug, hex);
    }
  }
  assert.equal(seen.size, 16381);
});

test("65536 deterministic mixed pointers round-trip uniquely", () => {
  const seen = new Set();
  const mask = (1n << 48n) - 1n;
  for (let i = 0n; i < 65536n; i++) {
    const hex = ((i * 0x9e3779b97f4bn) & mask).toString(16).padStart(12, "0");
    const slug = encodePointer(hex);
    assert.equal(decodePointer(slug), hex);
    assert.ok(!seen.has(slug));
    seen.add(slug);
  }
});

test("malformed input is rejected", () => {
  for (const value of [null, undefined, 123, "", "abc", "00000000000g", "0000000000000", " 000000000000"]) {
    assert.throws(() => encodePointer(value), TypeError);
  }
  for (const value of [null, undefined, 123, "", "ConcertMidiGuess", "ConcertMidiGuessVictoryExtra", "concertMidiGuessVictory", "Concert-MidiGuessVictory", "ZzzzzzzzzMidiGuessVictory", "ConcertMidiGuessVictory/"]) {
    assert.equal(decodePointer(value), null);
  }
});

test("share URL generation and legacy query compatibility", () => {
  const id = "2e28d0607f1d";
  const slug = encodePointer(id);
  assert.equal(resolveShareUrl({ id }).url, "https://newsmash.org/" + slug);
  assert.equal(resolveShareUrl({ id }).isStaticCard, false);
  assert.equal(resolveShareUrl({ id }, { shareIndex: { [id]: slug + "/index.html" } }).isStaticCard, true);
  assert.equal(resolveShareUrl({ id }, { baseOrigin: "https://newsmash.github.io/mushroom/" }).url, "https://newsmash.github.io/mushroom/" + slug);
  assert.equal(parseDeepLinkParams("?s=" + id).signalId, id);
  assert.equal(parseDeepLinkParams("?signal=" + id).signalId, id);
  assert.equal(parseDeepLinkParams("", "#signal/" + id).signalId, id);
  const legacy = "nonhexsignal123";
  assert.equal(resolveShareUrl({ id: legacy }).url, "https://newsmash.org/?s=" + shortSignalId(legacy));
});
