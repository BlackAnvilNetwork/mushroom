import test from "node:test";
import assert from "node:assert/strict";
import { mixVoice } from "../assets/js/brief-mix.js";

function tone(data, start, end, hz, level) {
  for (let i = Math.round(48000 * start); i < Math.round(48000 * end); i++) {
    data[i] = level * Math.sin(i * 2 * Math.PI * hz / 48000);
  }
}
function rms(data, start, end) {
  const part = data.subarray(Math.round(start * 48000), Math.round(end * 48000));
  return Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length);
}

test("Natural preserves the input and rendering each profile is repeatable", () => {
  const input = new Float32Array(48001);
  tone(input, 0, 1, 180, .2);
  const original = input.slice();
  const studio = mixVoice(input, "studio");
  assert.equal(studio.length, input.length);
  assert.notDeepEqual(studio, mixVoice(input, "broadcast"));
  assert.deepEqual(studio, mixVoice(input, "studio"));
  assert.deepEqual(mixVoice(input, "natural"), original);
  assert.deepEqual(input, original);
});

for (const mode of ["studio", "broadcast"]) {
  test(mode + " holds silence, leaves headroom and narrows loudness differences", () => {
    const pcm = new Float32Array(48000 * 3);
    assert.deepEqual(mixVoice(pcm, mode), pcm);
    tone(pcm, .2, 1.2, 210, .04);
    tone(pcm, 1.3, 2.4, 210, .4);
    pcm[120000] = 1;
    const out = mixVoice(pcm, mode);
    assert(out.every(x => Math.abs(x) <= .901));
    assert(rms(out, 1.8, 2.2) / rms(out, .8, 1.1) < 8);
  });

  test(mode + " attenuates isolated high tones but protects adjacent syllables", () => {
    const pcm = new Float32Array(48000 * 4);
    tone(pcm, 0, 2, 180, .2);
    tone(pcm, 2, 2.2, 1300, .06);
    tone(pcm, 2.5, 2.7, 1300, .06);
    tone(pcm, 3, 4, 180, .2);
    const out = mixVoice(pcm, mode);
    assert(rms(out, 2.52, 2.68) < rms(out, 2.02, 2.18) * .25);
  });
}
