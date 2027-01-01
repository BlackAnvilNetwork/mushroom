import { mixedTrack } from "./brief-mix.js";
import { dimensions, poseReader, voiceReader } from "./brief-performance.js";

export async function selectEncoder(audio, lines) {
  if (!window.VideoEncoder || (audio && !window.AudioEncoder)) return null;
  const lib = await import("../vendor/mediabunny/mediabunny.min.mjs");
  const [width, height] = dimensions(lines, "landscape");
  for (const [video, sound, type] of [["avc", "aac", "mp4"], ["vp8", "opus", "webm"]]) {
    if (audio && !await lib.canEncodeAudio(sound, { sampleRate: 48000, numberOfChannels: 1, bitrate: 128000 })) continue;
    if (await lib.canEncodeVideo(video, { width, height, bitrate: lines === 720 ? 3000000 : 6000000 })) {
      return { lib, video, sound, type };
    }
  }
  return null;
}

export function stage(card, width, height, layout) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const bg = ctx.createRadialGradient(width / 2, height * .68, 0, width / 2, height * .68, width);
  bg.addColorStop(0, "#1b3546");
  bg.addColorStop(1, "#081323");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  if (layout === "landscape") {
    const scale = width / 1200;
    ctx.setTransform(scale, 0, 0, scale, 0, (height - 630 * scale) / 2);
    ctx.drawImage(card, 0, 0);
    const shade = ctx.createRadialGradient(962, 320, 155, 962, 320, 275);
    shade.addColorStop(0, "#102139");
    shade.addColorStop(.55, "rgba(12,26,44,.96)");
    shade.addColorStop(1, "rgba(9,19,33,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(725, 95, 475, 535);
  } else {
    const cardHeight = width * .525;
    const size = Math.min(width, height - cardHeight);
    const top = (height - cardHeight - size) / 2;
    ctx.drawImage(card, 0, top, width, cardHeight);
    const scale = size / 480;
    ctx.setTransform(scale, 0, 0, scale, width / 2 - 960 * scale, top + cardHeight - 110 * scale);
  }
  return { canvas, transform: ctx.getTransform() };
}

export async function produce(take, options, cancelled, progress) {
  const { audio, motion, card, duration, encoder } = take;
  const { lib, video, sound, type } = encoder;
  const { character, lines, layout, fps, mode } = options;
  const [width, height] = dimensions(lines, layout);
  const { createPresenter } = await import("./brief-mushroom.js");
  const track = mixedTrack(audio, mode);
  if (cancelled()) return;
  const background = stage(card, width, height, layout);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const output = new lib.Output({
    format: type === "mp4" ? new lib.Mp4OutputFormat() : new lib.WebMOutputFormat(),
    target: new lib.BufferTarget(),
  });
  const frames = new lib.CanvasSource(canvas, {
    codec: video, bitrate: (lines === 720 ? 3000000 : 6000000) * (fps === 60 ? 1.5 : 1),
  });
  output.addVideoTrack(frames, { frameRate: fps });
  const samples = track && new lib.AudioBufferSource({ codec: sound, bitrate: 128000 });
  if (samples) output.addAudioTrack(samples);
  const pose = poseReader(motion, !!audio);
  const speech = audio && voiceReader(audio.getChannelData(0));
  const presenter = createPresenter(character, Math.ceil(480 * background.transform.a));
  let lock;
  try {
    lock = await navigator.wakeLock?.request("screen").catch(() => {});
    await output.start();
    async function renderFrames() {
      const count = Math.ceil(duration * fps);
      for (let i = 0; i < count; i++) {
        if (cancelled()) throw Error("Cancelled");
        const t = i / fps;
        ctx.resetTransform();
        ctx.drawImage(background.canvas, 0, 0);
        ctx.setTransform(background.transform);
        presenter.draw(ctx, t * 1000, speech?.(t), pose(t));
        // Some mobile players leave a black surface until the first tap.
        // Use the actual rendered composition, never a camera frame.
        if (i === 0) take.poster = canvas.toDataURL("image/jpeg", .9);
        await frames.add(t, Math.min(1 / fps, duration - t));
        if (i % 6 === 0) {
          progress(i / count);
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
      frames.close();
    }
    await Promise.all([renderFrames(), samples && samples.add(track).then(() => samples.close())]);
    await output.finalize();
    return new Blob([output.target.buffer], { type: "video/" + type });
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    presenter.dispose();
    await lock?.release().catch(() => {});
    canvas.width = background.canvas.width = 1;
  }
}
