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
        wasm._rnnoise_process_frame(this.state, this.ptr, this.ptr);
        for (let j = 0; j < FRAME; j++) this.pcm[j] = .88 * this.pcm[j] + .12 * this.previous[j];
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
