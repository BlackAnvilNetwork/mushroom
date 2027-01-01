// Keep the source take immutable. All demuxing, encoding and downloads stay local.
export function editTake({ el, frame, host, status, download, blob, hasAudio }) {
  const webm = blob.type.includes("webm");
  const filename = "mushroom-brief-" + Date.now() + (webm ? ".webm" : ".mp4");
  const original = URL.createObjectURL(blob);
  const player = el("video", { class: "msh-share-canvas", controls: true, playsinline: true, src: original });
  frame.replaceChildren(player);
  download.download = filename;
  download.href = original;
  const action = (text, fn) => el("button", { type: "button", class: "msh-btn", onClick: fn }, text);
  let closed = false, task, input, previewURL, resultURL, raf;
  let duration, library;
  const range = label => el("input", { type: "range", min: 0, step: .01, "aria-label": label });
  const start = range("Trim start"), end = range("Trim end");
  const from = el("output"), to = el("output"), length = el("strong");
  const mute = el("input", { type: "checkbox" });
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
    el("label", {}, ["Start", start, from]),
    el("label", {}, ["End", end, to]),
    el("div", { class: "msh-video-row" }, [play, hasAudio ? el("label", {}, [mute, " Mute video"]) : null, reset, apply]),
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
    const edited = +start.value > 0 || +end.value < duration || mute.checked;
    download.href = original;
    download.hidden = edited;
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
      const clip = await convert({
        trim: { start: +start.value, end: +end.value },
        audio: { discard: mute.checked },
      });
      if (closed) return;
      resultURL = URL.createObjectURL(clip);
      download.href = resultURL;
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
      const indexed = await convert({});
      if (closed) return;
      previewURL = URL.createObjectURL(indexed);
      player.src = previewURL;
    }
    start.max = end.max = duration;
    start.value = 0;
    end.value = duration;
    start.oninput = () => sync(start);
    end.oninput = () => sync(end);
    mute.onchange = () => sync(mute);
    host.replaceChildren(controls);
    sync();
  }
  init().catch(() => {
    if (!closed) status.textContent = "Trimming unavailable. Your original video is ready to download.";
  });
  return () => {
    closed = true;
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
