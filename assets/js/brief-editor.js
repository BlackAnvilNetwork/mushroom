// Keep the source take immutable. All demuxing, encoding and downloads stay local.
export function editTake({ el, frame, host, status, download, blob, hasAudio, audio, selection, poster }) {
  const replay = new AbortController();
  const webm = blob.type.includes("webm");
  const filename = "mushroom-brief-" + Date.now() + (webm ? ".webm" : ".mp4");
  const original = URL.createObjectURL(blob);
  const player = el("video", { class: "msh-share-canvas", controls: true, playsinline: true, poster, src: original });
  player.style.aspectRatio = "auto";
  player.style.maxHeight = "52vh";
  player.style.objectFit = "contain";
  frame.replaceChildren(player);
  download.download = filename;
  download.href = original;
  const action = (text, fn) => el("button", { type: "button", class: "msh-btn", onClick: fn }, text);
  let closed = false, task, input, previewURL, resultURL, raf;
  let duration, library, indexed;
  const range = label => el("input", { type: "range", min: 0, step: .01, "aria-label": label });
  const start = range("Trim start"), end = range("Trim end");
  const from = el("output"), to = el("output"), length = el("strong");
  const mute = el("input", { type: "checkbox" });
  let file;
  const share = action("Share video", async () => {
    try { await navigator.share({ files: [file] }); }
    catch (error) {
      if (!closed && error.name !== "AbortError") status.textContent = "Use Download video to save this file.";
    }
  });
  function shareFile(source) {
    share.hidden = true;
    if (!source || !navigator.share || !navigator.canShare) return;
    file = new File([source], filename, { type: source.type.split(";")[0] });
    share.hidden = !navigator.canShare({ files: [file] });
  }
  const wave = el("canvas", { width: 600, height: 56, "aria-label": "Voice waveform" });
  const trimQuiet = action("Trim quiet ends", () => {
    const data = audio.getChannelData(0);
    let first = Infinity, last = 0;
    for (let i = 0; i < data.length; i += 960) {
      let energy = 0;
      for (const x of data.subarray(i, i + 960)) energy += x * x;
      if (energy / 960 > .000025) {
        first = Math.min(first, i / 48000);
        last = (i + 960) / 48000;
      }
    }
    if (!last) { status.textContent = "No clear speech detected. Adjust the handles manually."; return; }
    start.value = Math.max(0, first - .16);
    end.value = Math.min(duration, last + .22);
    sync(start);
  });
  const peaks = new Float32Array(200);
  if (audio) {
    const data = audio.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const bin = Math.floor(i * peaks.length / data.length);
      peaks[bin] = Math.max(peaks[bin], Math.abs(data[i]));
    }
  }
  const reset = action("Reset edits", () => {
    start.value = 0;
    end.value = duration;
    mute.checked = false;
    sync(start);
  });
  const play = action("Play selection", () => {
    player.currentTime = +start.value;
    player.play().catch(() => { status.textContent = "Use the video controls to play your take."; });
  });
  const apply = action("Apply edits", exportClip);
  apply.classList.add("msh-btn-gold");
  const controls = el("fieldset", { class: "msh-trim" }, [
    el("div", { class: "msh-video-row" }, [el("span", {}, "TRIM"), length]),
    audio ? wave : null,
    el("label", {}, ["Start", start, from]),
    el("label", {}, ["End", end, to]),
    el("div", { class: "msh-video-row" }, [play, hasAudio ? el("label", {}, [mute, " Mute video"]) : null, audio ? trimQuiet : null, reset, apply, share]),
  ]);
  function watch() {
    if (player.paused || closed) return;
    if (player.currentTime >= +end.value) player.pause();
    else raf = requestAnimationFrame(watch);
  }
  player.onplay = () => {
    if (!duration) return;
    if (player.currentTime < +start.value || player.currentTime >= +end.value) player.currentTime = +start.value;
    cancelAnimationFrame(raf);
    watch();
  };
  function sync(changed) {
    player.pause();
    if (resultURL) URL.revokeObjectURL(resultURL);
    resultURL = null;
    const gap = Math.min(.25, duration);
    if (changed === start) start.value = Math.min(+start.value, +end.value - gap);
    if (changed === end) end.value = Math.max(+end.value, +start.value + gap);
    if (changed === start) player.currentTime = +start.value;
    if (changed === end) player.currentTime = Math.max(+start.value, +end.value - .05);
    player.muted = mute.checked;
    from.textContent = (+start.value).toFixed(2) + "s";
    to.textContent = (+end.value).toFixed(2) + "s";
    length.textContent = (+end.value - +start.value).toFixed(2) + "s selected";
    if (selection) Object.assign(selection, {
      start: +start.value, end: +end.value < duration ? +end.value : null, mute: mute.checked,
    });
    const edited = +start.value > 0 || +end.value < duration || mute.checked;
    download.href = original;
    download.hidden = edited;
    shareFile(edited ? null : blob);
    if (audio) {
      const ctx = wave.getContext("2d");
      ctx.clearRect(0, 0, 600, 56);
      peaks.forEach((peak, i) => {
        const t = duration * i / peaks.length;
        ctx.fillStyle = t < +start.value || t > +end.value ? "#4a524c" : "#95debb";
        const h = Math.max(1, 27 * Math.sqrt(peak));
        ctx.fillRect(i * 3, 28 - h, 2, 2 * h);
      });
    }
    apply.hidden = !edited;
    reset.disabled = !edited;
    status.textContent = edited ? "Preview the selection, then apply your edits." : "Take ready · devices off";
  }
  async function convert(options) {
    const { Output, BufferTarget, WebMOutputFormat, Mp4OutputFormat, Conversion } = library;
    const output = new Output({ format: webm ? new WebMOutputFormat() : new Mp4OutputFormat(), target: new BufferTarget() });
    const conversion = await Conversion.init({ input, output, ...options });
    if (closed) return;
    if (!conversion.isValid || conversion.discardedTracks.some(t => t.track.isVideoTrack() ||
        (!options.audio?.discard && t.track.isAudioTrack()))) throw Error("Unsupported codec");
    task = conversion;
    conversion.onProgress = n => {
      if (!closed) status.textContent = (options.trim ? "Applying edits" : "Preparing timeline") + " · " + Math.round(n * 100) + "%";
    };
    try {
      await conversion.execute();
      return new Blob([output.target.buffer], { type: webm ? "video/webm" : "video/mp4" });
    } finally {
      task = null;
    }
  }
  async function exportClip() {
    player.pause();
    controls.disabled = true;
    try {
      const clip = !window.VideoEncoder
        ? await (await import("./brief-replay.js")).replaySelection(indexed || blob,
          +start.value, +end.value, hasAudio && !mute.checked, replay.signal, n => {
            if (!closed) status.textContent = "Trimming in real time · " + Math.round(n * 100) + "%";
          })
        : await convert({
          trim: { start: +start.value, end: +end.value },
          audio: { discard: mute.checked },
        });
      if (closed) return;
      resultURL = URL.createObjectURL(clip);
      download.href = resultURL;
      shareFile(clip);
      download.hidden = false;
      apply.hidden = true;
      status.textContent = "Edited video ready · Reset edits restores the original.";
      download.focus();
    } catch {
      if (!closed) status.textContent = "This browser couldn’t export the selection. Reset edits to download the original.";
    } finally {
      controls.disabled = false;
    }
  }
  async function init() {
    library = await import("../vendor/mediabunny/mediabunny.min.mjs");
    if (closed) return;
    input = new library.Input({ formats: library.ALL_FORMATS, source: new library.BlobSource(blob) });
    duration = Math.floor((await input.computeDuration()) * 100) / 100;
    if (closed) return;
    if (!Number.isFinite(duration) || duration <= 0) throw Error("Missing duration");
    // MediaRecorder WebM often has no seek index. Remux without re-encoding.
    if (webm) {
      indexed = await convert({});
      if (closed) return;
      previewURL = URL.createObjectURL(indexed);
      player.src = previewURL;
    }
    start.max = end.max = duration;
    start.value = selection?.start || 0;
    end.value = selection?.end ?? duration;
    mute.checked = !!selection?.mute;
    start.oninput = () => sync(start);
    end.oninput = () => sync(end);
    mute.onchange = () => sync(mute);
    host.replaceChildren(controls);
    sync(selection?.start ? start : null);
  }
  init().catch(() => {
    if (!closed) status.textContent = "Trimming unavailable. Your original video is ready to download.";
  });
  return () => {
    closed = true;
    replay.abort();
    cancelAnimationFrame(raf);
    player.pause();
    player.removeAttribute("src");
    player.load();
    host.replaceChildren();
    if (task) task.cancel().catch(() => {}).finally(() => input?.dispose());
    else input?.dispose();
    for (const url of [original, previewURL, resultURL]) if (url) URL.revokeObjectURL(url);
  };
}
