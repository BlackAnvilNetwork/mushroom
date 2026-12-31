// Version 1: four 12-bit dictionary indices, in big-endian order.
// The dictionary order is part of the permanent URL format.
import { WORDS } from "./pointer-dictionary.js";

const WORD_COUNT = 4096;
const MASK = 0xfffn;
const HEX = /^[0-9a-f]{12}$/i;
const SLUG = /^(?:[A-Z][a-z]+){4}$/;

if (
  WORDS.length !== WORD_COUNT ||
  new Set(WORDS).size !== WORD_COUNT ||
  WORDS.some(word => typeof word !== "string" || !/^[a-z]{2,}$/.test(word))
) {
  throw new Error("Invalid v1 pointer dictionary");
}

const dictionary = Object.freeze([...WORDS]);
const indices = new Map(dictionary.map((word, index) => [word, index]));

export function encodePointer(hex) {
  if (typeof hex !== "string" || !HEX.test(hex)) {
    throw new TypeError("Expected a 12-digit hexadecimal signal pointer");
  }
  const value = BigInt("0x" + hex);
  return [36n, 24n, 12n, 0n]
    .map(shift => dictionary[Number((value >> shift) & MASK)])
    .map(word => word[0].toUpperCase() + word.slice(1))
    .join("");
}

export function decodePointer(slug) {
  if (typeof slug !== "string" || !SLUG.test(slug)) return null;
  const words = slug.match(/[A-Z][a-z]+/g);
  let value = 0n;
  for (const word of words) {
    const index = indices.get(word.toLowerCase());
    if (index === undefined) return null;
    value = (value << 12n) | BigInt(index);
  }
  return value.toString(16).padStart(12, "0");
}
