/**
 * Small pure transition helper shared by runtime state machines.
 *
 * Graphs are explicit: currentState -> event -> nextState. Invalid events are
 * rejected without mutating the caller's state, so state transitions cannot be
 * silently inferred from a loose combination of booleans.
 */
export function transitionState(currentState, event, graph) {
  const nextState = graph?.[currentState]?.[event];
  if (typeof nextState !== "string") {
    return { accepted: false, changed: false, state: currentState };
  }
  return {
    accepted: true,
    changed: nextState !== currentState,
    state: nextState,
  };
}

export const RESOURCE_STATE = Object.freeze({
  IDLE: "idle",
  LOADING: "loading",
  READY: "ready",
  DEGRADED: "degraded",
  ERROR: "error",
});

export const RESOURCE_TRANSITIONS = Object.freeze({
  idle: Object.freeze({ START: "loading" }),
  loading: Object.freeze({ READY: "ready", DEGRADED: "degraded", FAIL: "error" }),
  ready: Object.freeze({ START: "loading" }),
  degraded: Object.freeze({ START: "loading" }),
  error: Object.freeze({ START: "loading" }),
});

export const BOOT_STATE = Object.freeze({
  SNAPSHOT_LOADING: "snapshot-loading",
  CACHE_LOADING: "cache-loading",
  READY: "ready",
});

export const BOOT_TRANSITIONS = Object.freeze({
  "snapshot-loading": Object.freeze({ SNAPSHOT_READY: "cache-loading" }),
  "cache-loading": Object.freeze({ READY: "ready" }),
  ready: Object.freeze({}),
});

export const WASM_STATE = Object.freeze({
  IDLE: "idle",
  LOADING: "loading",
  READY: "ready",
  FALLBACK: "fallback",
});

export const WASM_TRANSITIONS = Object.freeze({
  idle: Object.freeze({ START: "loading" }),
  loading: Object.freeze({ SUCCESS: "ready", FAILURE: "fallback" }),
  ready: Object.freeze({}),
  fallback: Object.freeze({ START: "loading" }),
});

export const MODAL_STATE = Object.freeze({
  CLOSED: "closed",
  OPEN: "open",
});

export const MODAL_TRANSITIONS = Object.freeze({
  closed: Object.freeze({ OPEN: "open" }),
  open: Object.freeze({ CLOSE: "closed" }),
});

export const SWEEP_STATE = Object.freeze({
  IDLE: "idle",
  RUNNING: "running",
});

export const SWEEP_TRANSITIONS = Object.freeze({
  idle: Object.freeze({ START: "running" }),
  running: Object.freeze({ FINISH: "idle" }),
});

export const RADIO_PLAYBACK_STATE = Object.freeze({
  IDLE: "idle",
  CONNECTING: "connecting",
  PLAYING: "playing",
  PAUSED: "paused",
  ERROR: "error",
});

export const RADIO_PLAYBACK_TRANSITIONS = Object.freeze({
  idle: Object.freeze({ CONNECT: "connecting", PLAY: "playing", PAUSE: "paused", STOP: "idle" }),
  connecting: Object.freeze({ CONNECT: "connecting", PLAY: "playing", PAUSE: "paused", FAIL: "error", STOP: "idle" }),
  playing: Object.freeze({ CONNECT: "connecting", PLAY: "playing", PAUSE: "paused", FAIL: "error", STOP: "idle" }),
  paused: Object.freeze({ CONNECT: "connecting", PLAY: "playing", PAUSE: "paused", FAIL: "error", STOP: "idle" }),
  error: Object.freeze({ CONNECT: "connecting", PLAY: "playing", PAUSE: "paused", FAIL: "error", STOP: "idle" }),
});

export const ARENA_LIFECYCLE = Object.freeze({
  RUNNING: "running",
  OFFSCREEN: "offscreen",
  BACKGROUND: "background",
  DISPOSED: "disposed",
});

export const ARENA_LIFECYCLE_TRANSITIONS = Object.freeze({
  running: Object.freeze({ OFFSCREEN: "offscreen", HIDE: "background", DISPOSE: "disposed" }),
  offscreen: Object.freeze({ SHOW: "running", HIDE: "background", DISPOSE: "disposed" }),
  background: Object.freeze({ SHOW: "running", OFFSCREEN: "offscreen", DISPOSE: "disposed" }),
  disposed: Object.freeze({}),
});

export const SCENE_LOOP_STATE = Object.freeze({
  RUNNING: "running",
  OFFSCREEN: "offscreen",
  BACKGROUND: "background",
  DISPOSED: "disposed",
});

export const SCENE_LOOP_TRANSITIONS = Object.freeze({
  running: Object.freeze({ OFFSCREEN: "offscreen", HIDE: "background", DISPOSE: "disposed" }),
  offscreen: Object.freeze({ SHOW: "running", HIDE: "background", DISPOSE: "disposed" }),
  background: Object.freeze({ SHOW: "running", OFFSCREEN: "offscreen", DISPOSE: "disposed" }),
  disposed: Object.freeze({}),
});

export const CONTENDER_STATE = Object.freeze({
  ACTIVE: "active",
  ELIMINATED: "eliminated",
});

export const CONTENDER_TRANSITIONS = Object.freeze({
  active: Object.freeze({ ELIMINATE: "eliminated" }),
  eliminated: Object.freeze({}),
});

export const FIGHTER_STATE = Object.freeze({
  ACTIVE: "active",
  RING_OUT: "ring-out",
  SLAIN: "slain",
  REMOVED: "removed",
});

export const FIGHTER_TRANSITIONS = Object.freeze({
  active: Object.freeze({ RING_OUT: "ring-out", SLAY: "slain", REENTER: "active" }),
  "ring-out": Object.freeze({ REMOVE: "removed", REENTER: "active" }),
  slain: Object.freeze({ REMOVE: "removed", REENTER: "active" }),
  removed: Object.freeze({ REENTER: "active" }),
});

export const CLASH_PHASE = Object.freeze({
  IDLE: "idle",
  APPROACH: "approach",
  RESOLVING: "resolving",
});

export const CLASH_TRANSITIONS = Object.freeze({
  idle: Object.freeze({ START: "approach" }),
  approach: Object.freeze({ IMPACT: "resolving", CANCEL: "idle" }),
  resolving: Object.freeze({ FINISH: "idle", CANCEL: "idle" }),
});
