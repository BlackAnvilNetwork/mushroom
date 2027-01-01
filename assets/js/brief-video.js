const LIMIT = 60_000;
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

async function createFilter() {
  const { FilesetResolver, ImageSegmenter } = await import("../vendor/mediapipe/vision_bundle.mjs");
  const root = new URL("../vendor/mediapipe/", import.meta.url);
  const files = await FilesetResolver.forVisionTasks(root.href + "wasm");
  return ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: root.href + "selfie.tflite" },
    runningMode: "VIDEO", outputConfidenceMasks: true, outputCategoryMask: false,
  });
}

// Only this masked canvas reaches the composition. Never draw raw camera frames on it.
function cutout(video, filter) {
  const layer = document.createElement("canvas");
  layer.width = 480;
  layer.height = Math.round(480 * video.videoHeight / video.videoWidth);
  const ctx = layer.getContext("2d");
  const matte = document.createElement("canvas");
  const mask = matte.getContext("2d");
  let pixels, last = -Infinity, lean = 0;
  return (c, now) => {
    if (now - last >= 65 && video.readyState >= 2) {
      last = now;
      filter.segmentForVideo(video, now, result => {
        const person = result.confidenceMasks[0];
        if (!pixels || matte.width !== person.width || matte.height !== person.height) {
          matte.width = person.width;
          matte.height = person.height;
          pixels = mask.createImageData(matte.width, matte.height);
        }
        const confidence = person.getAsFloat32Array();
        let area = 0, moment = 0;
        for (let i = 0; i < confidence.length; i++) {
          const a = Math.max(0, Math.min(1, (confidence[i] - .48) * 3.6));
          pixels.data[i * 4 + 3] = a * 255;
          area += a;
          moment += (i % matte.width) * a;
        }
        lean = lean * .7 + (area ? .5 - moment / area / matte.width : 0) * .9;
        mask.putImageData(pixels, 0, 0);
        ctx.clearRect(0, 0, layer.width, layer.height);
        ctx.drawImage(matte, 0, 0, layer.width, layer.height);
        ctx.globalCompositeOperation = "source-in";
        ctx.drawImage(video, 0, 0, layer.width, layer.height);
        ctx.globalCompositeOperation = "source-over";
      });
    }
    const height = Math.min(475, 610 * layer.height / layer.width);
    const width = height * layer.width / layer.height;
    c.save();
    c.beginPath();
    c.rect(730, 98, 470, 532);
    c.clip();
    c.translate(962, 630);
    c.scale(-1, 1);
    c.drawImage(layer, -width / 2, -height, width, height);
    c.restore();
    return lean;
  };
}

export function openVideo({ el, panel, frame, card, back }) {
  const canvas = el("canvas", { width: 1200, height: 630, class: "msh-share-canvas", "aria-label": "Video preview" });
  const c = canvas.getContext("2d");
  // Dim the card's metric panel behind the presenter, keeping the editorial bay clear.
  const backdrop = c.createRadialGradient(962, 320, 155, 962, 320, 275);
  backdrop.addColorStop(0, "#102139");
  backdrop.addColorStop(.55, "rgba(12, 26, 44, .96)");
  backdrop.addColorStop(1, "rgba(9, 19, 33, 0)");
  const camera = el("video", { playsinline: true });
  camera.muted = true;
  let session = 0, input, output, audio, filter, drawCamera, analyser, samples, presenter;
  let raf, timer, recorder, url, started, level = 0, lastFrame = -Infinity;
  const button = (label, onClick) => el("button", { type: "button", class: "msh-btn", onClick }, label);
  const mode = el("select", { "aria-label": "Presenter" }, [
    el("option", { value: "both" }, "Webcam + mushroom"),
    el("option", { value: "avatar" }, "Mushroom only"),
    el("option", { value: "camera" }, "Webcam only"),
  ]);
  const mic = el("input", { type: "checkbox", checked: true });
  const character = el("select", { "aria-label": "3D mushroom" }, [
    el("option", { value: "arena" }, "Arena mushroom"),
    el("option", { value: "pip" }, "Pip"),
    el("option", { value: "bramble" }, "Bramble"),
  ]);
  const status = el("span", { role: "status" });
  const clock = el("strong", {}, "0:00 / 1:00");
  const record = button("Record", start);
  record.classList.add("msh-btn-gold");
  const stop = button("Stop", finish);
  const retry = button("Try again", () => prepare());
  const download = el("a", { class: "msh-btn msh-btn-gold" }, "Download video");
  const exit = button("Back to card", back);
  const settings = el("div", { class: "msh-video-row" }, [mode, character, el("label", {}, [mic, " Microphone"]), clock]);
  panel.replaceChildren(settings, el("div", { class: "msh-video-row" }, [record, stop, download, retry, exit]),
    status, el("small", {}, "Recorded on this device only. Check the cutout before recording. Download before closing."));
  function state(name, message) {
    status.textContent = message;
    panel.dataset.state = name;
    record.hidden = name !== "ready";
    stop.hidden = name !== "recording";
    download.hidden = name !== "done";
    retry.hidden = !["done", "error"].includes(name);
    retry.textContent = name === "done" ? "Retake" : "Try again";
    settings.hidden = name === "done";
    mode.disabled = mic.disabled = exit.disabled = ["recording", "saving"].includes(name);
    character.disabled = name !== "ready";
  }
  function release() {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    stopTracks(input);
    stopTracks(output);
    camera.srcObject = null;
    audio?.close().catch(() => {});
    filter?.close();
    presenter?.dispose();
    presenter = null;
    input = output = audio = filter = drawCamera = analyser = samples = null;
    level = 0;
    lastFrame = -Infinity;
  }
  function reset() {
    session++;
    if (recorder?.state === "recording") recorder.stop();
    recorder = null;
    release();
    if (url) URL.revokeObjectURL(url);
    url = null;
    download.removeAttribute("href");
  }
  function fail(message) {
    reset();
    frame.replaceChildren(card);
    state("error", message);
  }
  function draw(now) {
    if (now - lastFrame < 1000 / 30 - 1) {
      raf = requestAnimationFrame(draw);
      return;
    }
    lastFrame = now;
    try {
      c.drawImage(card, 0, 0);
      c.fillStyle = backdrop;
      c.fillRect(725, 95, 475, 535);
      const lean = drawCamera?.(c, now) || 0;
      if (analyser) {
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const v of samples) energy += (v - 128) ** 2;
        level = Math.max(level * .74, Math.min(1, Math.sqrt(energy / samples.length) / 13));
      }
      presenter?.draw(c, now, level, lean);
      if (recorder?.state === "recording") {
        const seconds = Math.min(60, Math.floor((performance.now() - started) / 1000));
        clock.textContent = (seconds === 60 ? "1:00" : "0:" + String(seconds).padStart(2, "0")) + " / 1:00";
        if (seconds >= 60) return finish();
      }
      raf = requestAnimationFrame(draw);
    } catch {
      if (recorder?.state === "recording") finish();
      else fail("Preview interrupted. Check WebGL or try another presenter mode.");
    }
  }
  async function prepare() {
    reset();
    const id = session;
    frame.replaceChildren(card);
    clock.textContent = "0:00 / 1:00";
    state("loading", "Setting up your preview…");
    if (!window.MediaRecorder || !canvas.captureStream) return fail("Video recording needs a browser with MediaRecorder and canvas capture.");
    const webcam = mode.value !== "avatar";
    character.hidden = mode.value === "camera";
    if ((webcam || mic.checked) && !navigator.mediaDevices?.getUserMedia)
      return fail("Camera and microphone need HTTPS and browser permission. You can also use Mushroom only with the microphone off.");
    try {
      input = new MediaStream();
      if (webcam || mic.checked) {
        state("loading", "Allow access in your browser, or change the presenter and microphone settings.");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: webcam && { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
          audio: mic.checked && { echoCancellation: true, noiseSuppression: true },
        });
        if (id !== session) return stopTracks(stream);
        input = stream;
        for (const track of stream.getTracks()) track.onended = () => {
          if (id !== session) return;
          if (recorder?.state === "recording") finish();
          else if (!recorder) fail("A device disconnected. Check your camera and microphone.");
        };
      }
      if (mic.checked) {
        audio = new AudioContext();
        analyser = audio.createAnalyser();
        analyser.fftSize = 512;
        samples = new Uint8Array(analyser.fftSize);
        audio.createMediaStreamSource(input).connect(analyser);
      }
      if (webcam) {
        state("loading", "Loading background removal on this device…");
        camera.srcObject = input;
        await camera.play();
        if (id !== session) return;
        const model = await createFilter();
        if (id !== session) return model.close();
        filter = model;
        drawCamera = cutout(camera, filter);
      }
      if (!character.hidden) {
        state("loading", "Loading the 3D mushroom…");
        const { createPresenter } = await import("./brief-mushroom.js");
        if (id !== session) return;
        try {
          presenter = createPresenter(character.value, !webcam);
          character.onchange = () => {
            presenter.dispose();
            presenter = null;
            try { presenter = createPresenter(character.value, !webcam); }
            catch { fail("3D needs WebGL. Try Webcam only."); }
          };
        } catch {
          return fail("3D needs WebGL. Try Webcam only.");
        }
      }
      frame.replaceChildren(canvas);
      state("ready", mic.checked ? "Preview · microphone on" : "Preview · no audio");
      draw(performance.now());
    } catch {
      if (id !== session) return;
      fail(filter || camera.srcObject ? "Background removal unavailable. Try Mushroom only." :
        "Device access unavailable. Check permissions, choose Mushroom only or turn off the microphone.");
    }
  }
  function start() {
    const id = session;
    try {
      audio?.resume().catch(() => {});
      output = canvas.captureStream(24);
      input.getAudioTracks().forEach(track => output.addTrack(track));
      const mimeType = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find(t => MediaRecorder.isTypeSupported(t));
      recorder = new MediaRecorder(output, mimeType ? { mimeType } : {});
      const chunks = [];
      recorder.ondataavailable = e => { if (e.data.size && session === id) chunks.push(e.data); };
      recorder.onerror = () => { if (id === session) fail("Recording failed. Please retry."); };
      recorder.onstop = () => {
        if (id !== session) return;
        const type = chunks[0]?.type || recorder.mimeType;
        recorder = null;
        release();
        if (!chunks.length) return fail("No frames recorded. Try a longer take.");
        url = URL.createObjectURL(new Blob(chunks, { type }));
        download.href = url;
        download.download = "mushroom-brief-" + Date.now() + (type.includes("mp4") ? ".mp4" : ".webm");
        frame.replaceChildren(el("video", { class: "msh-share-canvas", controls: true, playsinline: true, src: url }));
        state("done", "Take ready · devices off");
        download.focus();
      };
      recorder.start(1000);
      started = performance.now();
      timer = setTimeout(finish, LIMIT);
      state("recording", mic.checked ? "Recording with microphone" : "Recording without audio");
    } catch {
      fail("This browser could not start recording. Try another browser.");
    }
  }
  function finish() {
    if (recorder?.state !== "recording") return;
    state("saving", "Preparing your download…");
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    recorder.stop();
  }
  function visibility() {
    if (document.hidden) finish();
  }
  function dispose() {
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("pagehide", dispose);
    reset();
    panel.replaceChildren();
  }
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", dispose);
  mode.onchange = mic.onchange = prepare;
  prepare();
  mode.focus();
  return dispose;
}
