import { speechEnvelope } from "./brief-speech.js";
import { voiceEnhancer } from "./brief-voice.js";

export function dimensions(lines, layout) {
  const long = lines * 16 / 9;
  if (layout === "portrait") return [lines, long];
  if (layout === "square") return [lines, lines];
  return [long, lines];
}

// The camera clock is independent of preview paints. Do not stretch blinks or
// mouth shapes across tracking dropouts, even when the head can be interpolated.
export function poseReader(samples, audible) {
  let cursor = 0;
  return t => {
    while (cursor < samples.length && samples[cursor].t < t) cursor++;
    const a = samples[cursor - 1], b = samples[cursor];
    if (!a || !b) {
      const near = a || b;
      return near && Math.abs(near.t - t) < .1 ? near.face : null;
    }
    const span = b.t - a.t;
    const k = (t - a.t) / span;
    const pose = { ...a.face };
    for (const key in pose) {
      if (typeof pose[key] === "number") pose[key] += (b.face[key] - pose[key]) * k;
    }
    if (span > .16) {
      const left = Math.max(0, 1 - (t - a.t) / .08);
      const right = Math.max(0, 1 - (b.t - t) / .08);
      pose.blinkL = pose.blinkR = a.face.blinkL * left + b.face.blinkL * right;
      if (audible) for (const key of ["closure", "mouth", "round", "stretch"]) pose[key] *= left + right;
    }
    return pose;
  };
}

// Estimate vowel rounding and sibilants with two one-pole filters on the
// recorded mono signal. A centered 25 ms window avoids a frame of attack lag.
export function voiceReader(pcm) {
  const read = speechEnvelope();
  return t => {
    const offset = Math.max(0, Math.round(t * 48000) - 600);
    let low = 0, mid = 0, bass = 0, hiss = 0, energy = 0;
    for (const x of pcm.subarray(offset, offset + 1200)) {
      low += .105 * (x - low);
      mid += .355 * (x - mid);
      bass += low * low;
      hiss += (x - mid) ** 2;
      energy += x * x;
    }
    const fraction = (value, threshold) => Math.min(1, Math.max(0, (value / (energy + 1e-10) - threshold) * 2));
    return read(10 * Math.log10(energy / 1200 + 1e-12), t * 1000, fraction(bass, .64), fraction(hiss, .17));
  };
}

export async function decodeVoice(blob) {
  const decoded = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
  const mono = new AudioBuffer({ length: Math.min(decoded.length, 60 * 48000), sampleRate: 48000 });
  mono.copyToChannel(decoded.getChannelData(0).subarray(0, mono.length), 0);
  return mono;
}

export async function polishVoice(buffer) {
  const ctx = new OfflineAudioContext(1, buffer.length + 288, 48000);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const effect = voiceEnhancer(ctx);
  effect.enable(true);
  source.connect(effect.input);
  effect.output.connect(ctx.destination);
  source.start();
  const processed = (await ctx.startRendering()).getChannelData(0).subarray(288);
  // Level active 50 ms windows only. Cap makeup at +6 dB and preserve headroom.
  let sum = 0, count = 0, peak = 0;
  for (let i = 0; i < processed.length; i += 2400) {
    const block = processed.subarray(i, i + 2400);
    let energy = 0;
    for (const x of block) {
      energy += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    if (energy > block.length * .0001) { sum += energy; count += block.length; }
  }
  const gain = count ? Math.min(2, .9 / peak, .115 / Math.sqrt(sum / count)) : 1;
  const result = ctx.createBuffer(1, buffer.length, 48000);
  const data = result.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = processed[i] * gain;
  return result;
}
