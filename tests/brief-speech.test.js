import test from "node:test";
import assert from "node:assert/strict";
import { speechEnvelope, articulation } from "../assets/js/brief-speech.js";

test("digital silence, room noise and pauses do not chatter, even after quiet speech", () => {
  for (const hz of [15, 30, 60]) {
    const read = speechEnvelope();
    const step = 1000 / hz;
    for (let t = 0; t < 900; t += step) assert.equal(read(-120, t).level, 0);
    for (let t = 900; t < 2000; t += step) assert.equal(read(-60 + Math.sin(t) * 2, t).level, 0);
    assert(read(-43, 2020).level > .38);
    assert(read(-30, 2080).level > .85);
    assert(read(-59, 2220).level < .03);
  }
});

test("closed lips take precedence over loud audio, but an open jaw works silently", () => {
  const voice = { level: 1, hiss: .4, round: .5 };
  const pose = { mouth: 0, closure: 1, round: 0, stretch: 0, smile: 0 };
  assert.equal(articulation(pose, voice).open, 0);
  assert.equal(articulation({ ...pose, closure: 0, mouth: .83 }, null).open, .83);
  assert(articulation({ ...pose, closure: 0 }, voice).open > .8);
  assert(articulation(null, voice).round > 0);
  assert.equal(articulation(null, null).open, 0);
});
