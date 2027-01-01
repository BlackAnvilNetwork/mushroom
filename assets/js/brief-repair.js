import { speechEnvelope } from "./brief-speech.js";

// Only synthesize missing intervals. Normal takes keep the original encoded bytes.
export async function repairVideo(blob, { motion, started, card, backdrop, character, progress, cancelled }) {
  const lib = await import("../vendor/mediabunny/mediabunny.min.mjs");
  const input = new lib.Input({ formats: lib.ALL_FORMATS, source: new lib.BlobSource(blob) });
  let presenter;
  try {
    const video = await input.getPrimaryVideoTrack();
    const times = [];
    const sink = new lib.EncodedPacketSink(video);
    for await (const packet of sink.packets(undefined, undefined, { metadataOnly: true })) {
      times.push(packet.timestamp);
    }
    times.sort((a, b) => a - b);
    const gaps = [];
    for (let i = 1; i < times.length; i++) {
      if (times[i] - times[i - 1] > .18) gaps.push([times[i - 1], times[i]]);
    }
    if (!gaps.length || cancelled()) return blob;
    progress(0);
    const audio = await input.getPrimaryAudioTrack();
    const pcm = audio && (await new OfflineAudioContext(1, 1, 48000)
      .decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
    const { createPresenter } = await import("./brief-mushroom.js");
    if (cancelled()) return blob;
    presenter = createPresenter(character);
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext("2d");
    const envelope = speechEnvelope();
    let cursor = 0;
    const process = sample => {
      const t = sample.timestamp;
      if (!gaps.some(([from, to]) => t > from + .017 && t < to - .017)) return sample;
      // Use nearby head poses, but derive missing syllables from continuous audio.
      while (cursor < motion.length && motion[cursor].t < t) cursor++;
      const a = motion[cursor - 1], b = motion[cursor];
      let face = null, voice = null;
      if (a && b && b.t - a.t < 3) {
        const k = (t - a.t) / (b.t - a.t);
        face = { ...a.face };
        for (const key of Object.keys(face)) {
          if (typeof face[key] === "number") face[key] += k * (b.face[key] - face[key]);
        }
        // A blink at one edge mustn't turn into a long squint across a stall.
        if (b.t - a.t > .18) {
          face.blinkL = face.blinkR = a.face.blinkL * Math.max(0, 1 - (t - a.t) / .07)
            + b.face.blinkL * Math.max(0, 1 - (b.t - t) / .07);
        }
        if (pcm) Object.assign(face, { closure: 0, mouth: 0, round: 0, stretch: 0 });
      }
      if (pcm) {
        const start = Math.max(0, Math.round(t * 48000) - 600);
        let sum = 0;
        for (const x of pcm.subarray(start, start + 1200)) sum += x * x;
        voice = envelope(10 * Math.log10(sum / 1200 + 1e-12), t * 1000);
      }
      ctx.drawImage(card, 0, 0);
      ctx.fillStyle = backdrop;
      ctx.fillRect(725, 95, 475, 535);
      presenter.draw(ctx, started + t * 1000, voice, face);
      return canvas;
    };
    const webm = blob.type.includes("webm");
    const output = new lib.Output({
      format: webm ? new lib.WebMOutputFormat() : new lib.Mp4OutputFormat(),
      target: new lib.BufferTarget(),
    });
    const task = await lib.Conversion.init({ input, output, video: { frameRate: 30, bitrate: 4000000, process } });
    if (!task.isValid || task.discardedTracks.length) throw Error("Cannot preserve recording tracks");
    task.onProgress = n => {
      if (cancelled()) task.cancel().catch(() => {});
      else progress(n);
    };
    await task.execute();
    return new Blob([output.target.buffer], { type: webm ? "video/webm" : "video/mp4" });
  } finally {
    presenter?.dispose();
    input.dispose();
  }
}
