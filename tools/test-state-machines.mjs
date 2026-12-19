import test from "node:test";
import assert from "node:assert/strict";

import {
  ARENA_LIFECYCLE,
  ARENA_LIFECYCLE_TRANSITIONS,
  CLASH_PHASE,
  CLASH_TRANSITIONS,
  FIGHTER_STATE,
  FIGHTER_TRANSITIONS,
  RADIO_PLAYBACK_STATE,
  RADIO_PLAYBACK_TRANSITIONS,
  SCENE_LOOP_STATE,
  SCENE_LOOP_TRANSITIONS,
  SWEEP_STATE,
  SWEEP_TRANSITIONS,
  transitionState,
} from "../assets/js/state-machines.js";

function step(state, event, graph) {
  const result = transitionState(state, event, graph);
  assert.equal(result.accepted, true, `Expected ${state} + ${event} to be legal`);
  return result.state;
}

test("refresh sweep is single-flight and always has a defined finish transition", () => {
  let state = SWEEP_STATE.IDLE;
  state = step(state, "START", SWEEP_TRANSITIONS);
  assert.equal(state, SWEEP_STATE.RUNNING);

  const duplicate = transitionState(state, "START", SWEEP_TRANSITIONS);
  assert.equal(duplicate.accepted, false);
  assert.equal(duplicate.state, SWEEP_STATE.RUNNING);

  state = step(state, "FINISH", SWEEP_TRANSITIONS);
  assert.equal(state, SWEEP_STATE.IDLE);

  const invalidFinish = transitionState(state, "FINISH", SWEEP_TRANSITIONS);
  assert.equal(invalidFinish.accepted, false);
});

test("radio playback transitions expose connection, playback, pause, failure and stop", () => {
  let state = RADIO_PLAYBACK_STATE.IDLE;
  state = step(state, "CONNECT", RADIO_PLAYBACK_TRANSITIONS);
  assert.equal(state, RADIO_PLAYBACK_STATE.CONNECTING);
  state = step(state, "PLAY", RADIO_PLAYBACK_TRANSITIONS);
  assert.equal(state, RADIO_PLAYBACK_STATE.PLAYING);
  state = step(state, "PAUSE", RADIO_PLAYBACK_TRANSITIONS);
  assert.equal(state, RADIO_PLAYBACK_STATE.PAUSED);
  state = step(state, "CONNECT", RADIO_PLAYBACK_TRANSITIONS);
  state = step(state, "FAIL", RADIO_PLAYBACK_TRANSITIONS);
  assert.equal(state, RADIO_PLAYBACK_STATE.ERROR);
  state = step(state, "STOP", RADIO_PLAYBACK_TRANSITIONS);
  assert.equal(state, RADIO_PLAYBACK_STATE.IDLE);
});

test("fighter combat lifecycle is active -> ring-out/slain -> removed", () => {
  let state = FIGHTER_STATE.ACTIVE;
  state = step(state, "RING_OUT", FIGHTER_TRANSITIONS);
  assert.equal(state, FIGHTER_STATE.RING_OUT);
  state = step(state, "REMOVE", FIGHTER_TRANSITIONS);
  assert.equal(state, FIGHTER_STATE.REMOVED);

  const illegalAttack = transitionState(state, "SLAY", FIGHTER_TRANSITIONS);
  assert.equal(illegalAttack.accepted, false);
  assert.equal(illegalAttack.state, FIGHTER_STATE.REMOVED);

  state = step(state, "REENTER", FIGHTER_TRANSITIONS);
  assert.equal(state, FIGHTER_STATE.ACTIVE);
  state = step(state, "SLAY", FIGHTER_TRANSITIONS);
  assert.equal(state, FIGHTER_STATE.SLAIN);
  state = step(state, "REMOVE", FIGHTER_TRANSITIONS);
  assert.equal(state, FIGHTER_STATE.REMOVED);
});

test("clash phases must approach, impact, then finish (or cancel)", () => {
  let phase = CLASH_PHASE.IDLE;
  phase = step(phase, "START", CLASH_TRANSITIONS);
  assert.equal(phase, CLASH_PHASE.APPROACH);
  phase = step(phase, "IMPACT", CLASH_TRANSITIONS);
  assert.equal(phase, CLASH_PHASE.RESOLVING);
  phase = step(phase, "FINISH", CLASH_TRANSITIONS);
  assert.equal(phase, CLASH_PHASE.IDLE);

  const noEarlyImpact = transitionState(phase, "IMPACT", CLASH_TRANSITIONS);
  assert.equal(noEarlyImpact.accepted, false);
  phase = step(phase, "START", CLASH_TRANSITIONS);
  phase = step(phase, "CANCEL", CLASH_TRANSITIONS);
  assert.equal(phase, CLASH_PHASE.IDLE);
});

test("arena and Three.js scene lifecycle share explicit visibility/disposal semantics", () => {
  for (const [initial, graph, states] of [
    [ARENA_LIFECYCLE.RUNNING, ARENA_LIFECYCLE_TRANSITIONS, ARENA_LIFECYCLE],
    [SCENE_LOOP_STATE.RUNNING, SCENE_LOOP_TRANSITIONS, SCENE_LOOP_STATE],
  ]) {
    let state = initial;
    state = step(state, "OFFSCREEN", graph);
    assert.equal(state, states.OFFSCREEN);
    state = step(state, "HIDE", graph);
    assert.equal(state, states.BACKGROUND);
    state = step(state, "SHOW", graph);
    assert.equal(state, states.RUNNING);
    state = step(state, "DISPOSE", graph);
    assert.equal(state, states.DISPOSED);

    const resumeDisposed = transitionState(state, "SHOW", graph);
    assert.equal(resumeDisposed.accepted, false);
    assert.equal(resumeDisposed.state, states.DISPOSED);
  }
});

test("invalid events leave the current state unchanged", () => {
  const result = transitionState("idle", "IMPACT", CLASH_TRANSITIONS);
  assert.deepEqual(result, { accepted: false, changed: false, state: "idle" });
});
