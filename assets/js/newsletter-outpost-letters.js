// Mushroom Post Outpost — letters pinned to the noticeboard.
// Every letter the crew sends to the board stays pinned there: it is kept in
// localStorage (capped at the most recent BOARD_LETTER_CAP) so it survives
// closing/reopening the outpost and full page reloads. Pure storage helpers,
// shared by the 3D pocket dimension and the 2D painted fallback.

export const BOARD_LETTERS_KEY = "mushroom.outpost.boardLetters.v1";
export const BOARD_LETTER_CAP = 50;

// Session fallback when localStorage is missing or blocked (private mode, SSR tests).
let memory = [];

function storageOf(storage) {
  if (storage) return storage;
  try {
    if (typeof localStorage === "undefined" || !localStorage) return null;
    return localStorage;
  } catch { return null; }
}

/** Normalise one stored entry to { g: 0|1, t: number }. */
function clean(entry) {
  if (entry && typeof entry === "object") return { g: entry.g ? 1 : 0, t: Number(entry.t) || 0 };
  return { g: entry ? 1 : 0, t: 0 };
}

/** Read the pinned letters (oldest first, at most BOARD_LETTER_CAP). */
export function readBoardLetters(storage) {
  const s = storageOf(storage);
  if (!s) return memory.slice();
  try {
    const raw = s.getItem(BOARD_LETTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.letters) ? parsed.letters : [];
    return list.map(clean).slice(-BOARD_LETTER_CAP);
  } catch {
    return [];
  }
}

function write(list, storage) {
  const s = storageOf(storage);
  const capped = list.slice(-BOARD_LETTER_CAP);
  if (!storage) memory = capped;
  if (!s) return capped;
  try { s.setItem(BOARD_LETTERS_KEY, JSON.stringify(capped)); } catch { /* quota / private mode: keep in memory */ }
  return capped;
}

/** Pin one more letter to the board and persist. Returns the stored list. */
export function pinBoardLetter(gold = false, storage) {
  const list = readBoardLetters(storage);
  list.push({ g: gold ? 1 : 0, t: Date.now() });
  return write(list, storage);
}

/** Replace the stored list (used to seed/trim). */
export function writeBoardLetters(list, storage) {
  return write((Array.isArray(list) ? list : []).map(clean), storage);
}

/**
 * Deterministic slot on the noticeboard for the i-th pinned letter (0 = oldest).
 * Letters fill the two side beams, then the top beam, then a second layer
 * nudged outward, so up to BOARD_LETTER_CAP stay visible around the form.
 * Coordinates are board-local (the board group's space).
 */
export function boardLetterSlot(index, metrics, layoutName = "desktop") {
  const mobile = layoutName === "mobile";
  const k = mobile ? 0.72 : 1;
  const sideT = mobile ? 0.24 : 0.46;
  const beam = 0.3 * k;
  const top = metrics.faceY + metrics.faceH / 2;
  const i = Math.max(0, Math.floor(index));
  const perSide = mobile ? 7 : 8;
  const perTop = mobile ? 4 : 6;
  const perLayer = perSide * 2 + perTop;
  const layer = Math.floor(i / perLayer);
  const j = i % perLayer;
  const nudge = layer * 0.05 * k;
  const z = 0.34 * k + 0.08 + layer * 0.035;
  if (j < perSide * 2) {
    const sd = j % 2 === 0 ? -1 : 1;
    const row = Math.floor(j / 2);
    const span = metrics.faceH - 0.3 * k;
    return {
      x: sd * (metrics.faceW / 2 + sideT * 0.5 + nudge),
      y: top - 0.12 * k - ((row + 0.5) / perSide) * span,
      z,
      rot: sd * (0.06 + ((row * 7) % 5) * 0.025),
      scale: 0.92,
    };
  }
  const col = j - perSide * 2;
  const half = metrics.faceW / 2 - 0.2;
  const x = -half + ((col + 0.5) / perTop) * half * 2;
  return { x, y: top + beam * 0.95 + nudge, z, rot: (((col * 3) % 5) - 2) * 0.04, scale: 0.92 };
}
