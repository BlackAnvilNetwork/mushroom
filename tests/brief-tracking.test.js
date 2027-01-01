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
