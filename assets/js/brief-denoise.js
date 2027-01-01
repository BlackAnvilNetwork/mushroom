import createModule from "../vendor/rnnoise/rnnoise-sync.js";

// One mono frame of 48 kHz audio. Keep buffering independent of the browser's
// render quantum and reuse the same WASM memory for the lifetime of the take.
const FRAME = 480;
const wasm = createModule();
class BriefDenoiser extends AudioWorkletProcessor {
  constructor() {
    super();
    this.state = wasm._rnnoise_create(0);
    this.ptr = wasm._malloc(FRAME * 4);
    this.pcm = wasm.HEAPF32.subarray(this.ptr / 4, this.ptr / 4 + FRAME);
    this.pcm.fill(0);
    // RNNoise returns the previous frame. Blend a small, aligned dry signal
    // to preserve quiet consonants and avoid hard cuts between words.
    this.previous = new Float32Array(FRAME);
    this.current = new Float32Array(FRAME);
    this.index = 0;
    this.gain = .15;
    this.confidence = 0;
    this.port.onmessage = () => {
      if (!this.state) return;
      wasm._rnnoise_destroy(this.state);
      wasm._free(this.ptr);
      this.state = 0;
    };
  }
  process(inputs, outputs) {
    if (!this.state) return false;
    const source = inputs[0][0];
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++) {
      out[i] = this.pcm[this.index] / 32768;
      const sample = source ? source[i] * 32768 : 0;
      this.current[this.index] = sample;
      this.pcm[this.index++] = sample;
      if (this.index === FRAME) {
        const probability = wasm._rnnoise_process_frame(this.state, this.ptr, this.ptr);
        // Expand quiet non-speech instead of boosting room tone with the voice.
        // Keep the original consonants only when the model detects speech.
        let power = 0;
        for (const x of this.pcm) power += x * x;
        const rms = Math.sqrt(power / FRAME) / 32768;
        // Keep a little of the time-aligned original through softer word
        // endings. Smooth confidence so the timbre doesn't switch every 10 ms.
        this.confidence = Math.max(Math.min(1, probability * 2), this.confidence * .85);
        const speech = this.confidence;
        const target = .12 + .88 * Math.max(speech, Math.min(1, rms / .012));
        const next = target > this.gain ? target : this.gain + .22 * (target - this.gain);
        const mix = .32 * speech;
        for (let j = 0; j < FRAME; j++) {
          const gain = this.gain + (next - this.gain) * (j + 1) / FRAME;
          this.pcm[j] = gain * ((1 - mix) * this.pcm[j] + mix * this.previous[j]);
        }
        this.gain = next;
        const previous = this.previous;
        this.previous = this.current;
        this.current = previous;
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor("brief-denoise", BriefDenoiser);
