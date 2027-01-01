import test from "node:test";
import assert from "node:assert/strict";
import { dimensions, poseReader, voiceReader } from "../assets/js/brief-performance.js";

test("phone and desktop frames use the requested short edge", () => {
  assert.deepEqual(dimensions(720, "portrait"), [720, 1280]);
  assert.deepEqual(dimensions(1080, "square"), [1080, 1080]);
  assert.deepEqual(dimensions(1080, "landscape"), [1920, 1080]);
});

test("long tracking stalls interpolate the head without extending a blink or holding the jaw", () => {
  const motion = [
    { t: 0, face: { yaw: -.3, blinkL: 1, blinkR: 1, closure: 1, mouth: 0, round: 0, stretch: 0 } },
    { t: 1.6, face: { yaw: .3, blinkL: 0, blinkR: 0, closure: 0, mouth: .8, round: 0, stretch: 0 } },
  ];
  const read = poseReader(motion, true);
  assert.equal(read(.8).yaw, 0);
  assert.equal(read(.8).blinkL, 0);
  assert.equal(read(.8).closure, 0);
  assert.equal(read(.8).mouth, 0);
  assert.equal(read(2), null);
  assert.equal(poseReader(motion, false)(.8).mouth, .4);
  assert.equal(poseReader([], true)(0), null);
  assert.equal(motion[0].face.blinkL, 1);
});

test("offline speech follows the audio clock through silence at both export rates", () => {
  const pcm = new Float32Array(48000);
  for (let i = 4800; i < 24000; i++) pcm[i] = Math.sin(2 * Math.PI * i / 240) * .1;
  for (const fps of [30, 60]) {
    const read = voiceReader(pcm);
    const frames = Array.from({ length: fps }, (_, i) => read(i / fps));
    assert.equal(frames[0].level, 0);
    assert(frames[Math.floor(.2 * fps)].level > .7);
    assert(frames[Math.floor(.2 * fps)].round > .4);
    assert.equal(frames.at(-1).level, 0);
    assert.equal(frames.at(-1).jaw, 0);
  }
});
