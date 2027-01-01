import { poseReader, voiceReader } from "./brief-performance.js";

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
    const readFace = poseReader(motion, !!pcm);
    const readVoice = pcm && voiceReader(pcm);
    const process = sample => {
      const t = sample.timestamp;
      if (!gaps.some(([from, to]) => t > from + .017 && t < to - .017)) return sample;
      // Use nearby head poses, but derive missing syllables from continuous audio.
      const voice = readVoice?.(t);
      const face = readFace(t);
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
