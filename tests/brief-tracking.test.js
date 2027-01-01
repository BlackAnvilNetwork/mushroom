import test from "node:test";
import assert from "node:assert/strict";
import { facePose } from "../assets/js/brief-tracking.js";

function landmarks(nose, eyes, jaw = 0, blink = 0) {
  const points = [];
  [points[33], points[263]] = eyes;
  points[1] = nose;
  return {
    faceLandmarks: [points],
    faceBlendshapes: [{ categories: [
      { categoryName: "jawOpen", score: jaw },
      { categoryName: "eyeBlinkLeft", score: blink },
      { categoryName: "eyeBlinkRight", score: blink },
    ] }],
  };
}

test("head turns are mirrored and eye and jaw movement work without microphone input", () => {
  const eyes = [{ x: .4, y: .39 }, { x: .6, y: .45 }];
  const speaking = facePose(landmarks({ x: .43, y: .55 }, eyes, .45, .8));
  assert.equal(speaking.blink, true);
  assert(speaking.mouth > .9);
  assert(speaking.yaw > 0 && speaking.pitch > 0 && speaking.roll > 0);
  const quiet = facePose(landmarks({ x: .57, y: .45 }, eyes, .01));
  assert.equal(quiet.blink, false);
  assert.equal(quiet.mouth, 0);
  assert(quiet.yaw < 0 && quiet.pitch < 0);
});

test("tracking smooths sudden motion and yields to idle or audio when the face leaves", () => {
  const eyes = [{ x: .4, y: .42 }, { x: .6, y: .42 }];
  const initial = facePose(landmarks({ x: .5, y: .5 }, eyes));
  const turn = landmarks({ x: .25, y: .52 }, eyes);
  const next = facePose(turn, initial);
  assert(next.yaw > initial.yaw && next.yaw < facePose(turn).yaw);
  assert.equal(facePose({ faceLandmarks: [] }, next), null);
});

test("one-sided eyelid noise is rejected while gaze, smiles and rounded lips survive landmark mapping", () => {
  const sample = landmarks({ x: .5, y: .53 }, [{ x: .4, y: .42 }, { x: .6, y: .42 }]);
  const p = sample.faceLandmarks[0];
  p[13] = { x: .5, y: .58 };
  p[14] = { x: .5, y: .62 };
  const values = { eyeBlinkLeft: .9, eyeLookInLeft: .45, mouthSmileLeft: .6,
    mouthSmileRight: .5, mouthFunnel: .5, eyeLookUpRight: .34 };
  sample.faceBlendshapes[0].categories = Object.entries(values).map(([categoryName, score]) => ({ categoryName, score }));
  const pose = facePose(sample, null, 4 / 3);
  assert.equal(pose.blinkL, 0);
  assert.equal(pose.blinkR, 0);
  assert(pose.gazeX > .2 && pose.gazeY > .1);
  assert(pose.mouth > .7 && pose.round > .8 && pose.smile > .7);
  p[14] = p[13];
  assert.equal(facePose(sample).closure, 1);
});

test("both eyes blink together, hold gaze and reopen without flutter", () => {
  const sample = (blink, gaze) => {
    const input = landmarks({ x: .5, y: .52 }, [{ x: .4, y: .42 }, { x: .6, y: .42 }], 0, blink);
    input.faceBlendshapes[0].categories.push({ categoryName: "eyeLookInLeft", score: gaze });
    return input;
  };
  const open = facePose(sample(.2, .08));
  assert.equal(open.gazeX, 0);
  const shut = facePose(sample(.8, .95), open);
  assert(shut.blinkL > .95 && shut.blinkL === shut.blinkR);
  assert.equal(shut.gazeX, 0);
  const held = facePose(sample(.4, .85), shut);
  assert(held.blink);
  const released = facePose(sample(.1, .05), held);
  assert(!released.blink && released.blinkL < .25);
});
