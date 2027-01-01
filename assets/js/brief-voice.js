// Apply after speech analysis so makeup gain can't drive the character's jaw.
export function voiceEnhancer(context) {
  const band = (hz, gain) => {
    const filter = context.createBiquadFilter();
    filter.type = "peaking";
    filter.frequency.value = hz;
    filter.Q.value = .85;
    filter.gain.value = gain;
    return filter;
  };
  const input = context.createGain();
  const direct = context.createGain();
  const enhanced = context.createGain();
  const output = context.createGain();
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -22;
  compressor.knee.value = 14;
  compressor.ratio.value = 3;
  compressor.attack.value = .004;
  compressor.release.value = .16;
  // Leave normal speech linear, softly limit sudden close-mic peaks.
  const limiter = context.createWaveShaper();
  limiter.curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 2048 - 1;
    return Math.abs(x) < .65 ? x : Math.sign(x) * (.65 + .3 * Math.tanh((Math.abs(x) - .65) / .3));
  });
  input.connect(direct).connect(output);
  const warmth = band(145, 1), clarity = band(2850, 1.4);
  input.connect(warmth).connect(band(350, -2)).connect(clarity).connect(compressor)
    .connect(enhanced).connect(limiter).connect(output);
  return { input, output, enable(mode) {
    const on = mode !== "natural";
    warmth.gain.value = mode === "broadcast" ? 3 : 1;
    clarity.gain.value = mode === "broadcast" ? 2.2 : 1.4;
    compressor.ratio.value = mode === "broadcast" ? 3.5 : 2;
    direct.gain.value = on ? 0 : 1;
    enhanced.gain.value = on ? 1.45 : 0;
  } };
}
