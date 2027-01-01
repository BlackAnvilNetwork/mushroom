// Mono 48 kHz, 10 ms analysis windows. No resampling or time shifts.
const BLOCK = 480;
const db = power => 10 * Math.log10(power + 1e-12);
const gain = value => 10 ** (value / 20);
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const profiles = {
  studio: { warmth: 1, cut: -1.8, clarity: 1.4, level: -16, compression: .42, ess: .36 },
  broadcast: { warmth: 3, cut: -2.5, clarity: 2.2, level: -15, compression: .62, ess: .48 },
};

// Peaking EQ, Q = 0.85. Keep the recorded performance immutable for comparisons.
function band(data, hz, boost) {
  const w = 2 * Math.PI * hz / 48000;
  const a = gain(boost / 2), alpha = Math.sin(w) / 1.7;
  const scale = 1 / (1 + alpha / a);
  const b0 = (1 + alpha * a) * scale, b1 = -2 * Math.cos(w) * scale;
  const b2 = (1 - alpha * a) * scale, a2 = (1 - alpha / a) * scale;
  let z1 = 0, z2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i], y = x * b0 + z1;
    z1 = x * b1 - y * b1 + z2;
    z2 = x * b2 - y * a2;
    data[i] = y;
  }
}

function analyse(data) {
  const blocks = [];
  let low = 0, bass = 0, mid = 0;
  for (let i = 0; i < data.length; i += BLOCK) {
    let power = 0, body = 0, treble = 0, peak = 0;
    const end = Math.min(data.length, i + BLOCK);
    for (let j = i; j < end; j++) {
      const x = data[j];
      low += .04 * (x - low);
      bass += .04 * (low - bass);
      mid += .4 * (x - mid);
      body += bass * bass;
      treble += (x - mid) ** 2;
      power += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    blocks.push({ level: db(power / (end - i)), bass: body / (power + 1e-10),
      hiss: treble / (power + 1e-10), peak, attenuation: 0 });
  }
  return blocks;
}

// Only attenuate a short, isolated, high-frequency burst when the rest of
// the speaker's recording has substantial low-frequency energy. Protect
// consonants attached to words and leave uncertain passages intact.
function reduceBursts(blocks, floor, reference) {
  const voiced = blocks.filter(b => b.level > reference - 10);
  if (voiced.length < 100 || voiced.filter(b => b.bass > .06).length < voiced.length * .3) return;
  let start = 0, quiet = 0;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].level < floor) {
      if (++quiet === 12 && start >= 12 && i - 11 - start <= 34) {
        const burst = blocks.slice(start, i - 11);
        const loud = Math.max(...burst.map(b => b.level));
        if (loud < reference - 3 && burst.every(b => b.level < loud - 14 || b.bass < .02)) {
          for (const b of burst) b.attenuation = 22;
        }
      }
    } else {
      if (quiet >= 12) start = i;
      quiet = 0;
    }
  }
}

export function mixVoice(pcm, mode) {
  const data = pcm.slice();
  if (mode === "natural" || !data.length) return data;
  const profile = profiles[mode];
  if (!profile) throw Error("Unknown voice mode");
  band(data, 145, profile.warmth);
  band(data, 350, profile.cut);
  band(data, 2850, profile.clarity);
  const blocks = analyse(data);
  const levels = blocks.map(b => b.level).sort((a, b) => a - b);
  const active = levels.filter(x => x > -55);
  if (!active.length) return data;
  const reference = active[Math.floor(active.length * .8)];
  const floor = clamp(levels[Math.floor(levels.length * .12)] + 9, -55, Math.min(-42, reference - 16));
  reduceBursts(blocks, floor, reference);

  // Smooth gain across adjacent words. A short lookahead avoids boosting
  // the first syllable after a pause. Taper quiet tails instead of gating.
  const base = clamp(profile.level - reference, -12, 10);
  let envelope = reference, limiter = 0, previous = 0, mid = 0, reduction = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    let level = b.level, peak = b.peak;
    for (let j = i + 1; j < Math.min(i + 5, blocks.length); j++) {
      level = Math.max(level, blocks[j].level);
      peak = Math.max(peak, blocks[j].peak);
    }
    if (level > floor) envelope += (level - envelope) * (level > envelope ? .38 : .046);
    const ride = clamp((reference - envelope) * profile.compression, -7, 6);
    const tail = clamp((floor + 3 - level) * .55, 0, 9);
    const wanted = base + ride - tail - b.attenuation;
    limiter = Math.max(0, wanted + db(peak * peak) + 1.5, limiter - .32);
    const target = gain(wanted - limiter);
    if (!i) previous = target;
    const ess = profile.ess * clamp((b.hiss - .15) / .22, 0, 1);
    const end = Math.min(data.length, (i + 1) * BLOCK);
    for (let j = i * BLOCK; j < end; j++) {
      const x = data[j];
      mid += .4 * (x - mid);
      reduction += (ess - reduction) * .008;
      const amplitude = previous + (target - previous) * ((j % BLOCK + 1) / BLOCK);
      const y = (x - reduction * (x - mid)) * amplitude;
      data[j] = Math.abs(y) <= .8 ? y : Math.sign(y) * (.8 + .1 * Math.tanh((Math.abs(y) - .8) * 10));
    }
    previous = target;
  }
  return data;
}

export function mixedTrack(buffer, mode) {
  if (!buffer || mode === "natural") return buffer;
  const result = new AudioBuffer({ length: buffer.length, sampleRate: 48000 });
  result.copyToChannel(mixVoice(buffer.getChannelData(0), mode), 0);
  return result;
}
