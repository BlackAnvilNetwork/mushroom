const unit = x => Math.min(1, Math.max(0, x));
const follow = (v, target, dt, ms) => target + (v - target) * Math.exp(-dt / ms);

// Work in dBFS so a quiet microphone still produces a useful range of motion.
// The floor follows quiet passages, not syllable peaks. All time constants are
// in milliseconds, independent of the render rate.
export function speechEnvelope() {
  let floor = -62, peak = -37, level = 0, last, voicedAt = -Infinity;
  const room = [];
  return (db, now, round = 0, hiss = 0) => {
    const dt = last == null ? 33 : Math.max(1, now - last);
    last = now;
    // Digital silence from muted/uninitialised tracks isn't room tone.
    // Estimate the lower decile, not a running average of the speaker's voice.
    if (db > -85) {
      room.push({ db, now });
      while (room[0].now < now - 1800) room.shift();
      const sorted = room.map(sample => sample.db).sort((a, b) => a - b);
      const ambient = sorted[Math.floor(sorted.length * .1)];
      const stable = sorted.length >= 6 && sorted.at(-1) - ambient < 6;
      const targetFloor = Math.max(-72, Math.min(ambient, stable ? -38 : -49));
      floor = follow(floor, targetFloor, dt, stable || targetFloor < floor ? 85 : 4600);
    }
    peak = Math.max(db, follow(peak, floor + 22, dt, 2600));
    const strength = unit((db - floor - 7) / Math.max(11, peak - floor - 6));
    const target = Math.pow(strength, .76) * (1 - hiss * .65);
    level = follow(level, target, dt, target > level ? 10 : 37);
    if (level < .025) level = 0;
    // Let the camera lead through short consonants, then relax a held jaw.
    if (strength > .08) voicedAt = now;
    const jaw = unit((voicedAt + 145 - now) / 95);
    return { level, jaw, round: round * level, hiss: hiss * strength };
  };
}

export function createSpeechReader(analyser, sampleRate) {
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = .12;
  const samples = new Float32Array(analyser.fftSize);
  const spectrum = new Float32Array(analyser.frequencyBinCount);
  const envelope = speechEnvelope();
  return now => {
    analyser.getFloatTimeDomainData(samples);
    analyser.getFloatFrequencyData(spectrum);
    let sum = 0, low = 0, mid = 0, high = 0;
    for (const v of samples) sum += v * v;
    // Broad spectral hints for rounded vowels and unvoiced consonants.
    for (let i = 1; i < spectrum.length; i++) {
      const hz = i * sampleRate / samples.length;
      if (hz < 100) continue;
      if (hz > 8500) break;
      const power = 10 ** (spectrum[i] / 10);
      if (hz < 850) low += power;
      else if (hz < 3350) mid += power;
      else high += power;
    }
    const total = low + mid + high + 1e-12;
    return envelope(10 * Math.log10(sum / samples.length + 1e-12), now,
      unit((low / total - .55) * 2.4), unit((high / total - .18) * 2));
  };
}

export function articulation(face, voice) {
  const { level = 0, jaw = 1, round = 0, hiss = 0 } = voice || {};
  if (!face) return { open: level, round: round * .68, smile: 0, stretch: hiss, hiss };
  // Lip contact takes precedence over residual sound for M, B and P.
  const audible = level * (1 - face.closure);
  return {
    open: unit(Math.max(face.mouth * jaw, audible * .70) + audible * .17),
    round: Math.max(face.round * jaw, round * .32),
    stretch: Math.max(face.stretch * jaw, hiss * .75),
    smile: face.smile,
    hiss: hiss * (1 - face.closure),
  };
}
