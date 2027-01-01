import { createSpeechReader } from "./brief-speech.js";
import { editTake } from "./brief-editor.js";
import { createTracker } from "./brief-tracking.js";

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
  let session = 0, input, output, audio, filter, drawCamera, readVoice, presenter;
  let raf, timer, recorder, tracker, closeEditor, started, lastFrame = -Infinity;
  const button = (label, onClick) => el("button", { type: "button", class: "msh-btn", onClick }, label);
  const showCamera = el("input", { type: "checkbox", checked: true });
  const mic = el("input", { type: "checkbox", checked: true });
  const cameraLabel = el("label", {}, [showCamera, " Show webcam"]);
  const micLabel = el("label", {}, [mic, " Microphone"]);
  const editor = el("div", { class: "msh-edit-host" });
  const character = el("select", { "aria-label": "3D mushroom" }, [
    el("option", { value: "arena" }, "Arena mushroom"),
    el("option", { value: "pip" }, "Pip"),
    el("option", { value: "bramble" }, "Bramble"),
  ]);
  const status = el("span", { role: "status" });
  const signal = el("span", { class: "msh-tracking" });
  const meter = el("meter", { min: 0, max: 1, value: 0, "aria-label": "Speech activity" });
  const feedback = el("div", { class: "msh-video-row" }, [signal, meter]);
  let lastFeedback = -Infinity;
  const clock = el("strong", {}, "0:00 / 1:00");
  const record = button("Record", start);
  record.classList.add("msh-btn-gold");
  const stop = button("Stop", finish);
  const retry = button("Try again", () => prepare());
  const download = el("a", { class: "msh-btn msh-btn-gold" }, "Download video");
  const exit = button("Back to card", () => back());
  const settings = el("div", { class: "msh-video-row" }, [character, cameraLabel, micLabel, clock]);
  panel.replaceChildren(settings, editor, el("div", { class: "msh-video-row" }, [record, stop, download, retry, exit]),
    status, feedback, el("small", {}, "Recorded on this device only. Check the cutout before recording. Download before closing."));
  function state(name, message) {
    status.textContent = message;
    panel.dataset.state = name;
    record.hidden = name !== "ready";
    stop.hidden = name !== "recording";
    download.hidden = name !== "done";
    retry.hidden = !["done", "error"].includes(name);
    retry.textContent = name === "done" ? "Retake" : "Try again";
    settings.hidden = name === "done";
    feedback.hidden = name !== "ready" && name !== "recording";
    exit.disabled = ["recording", "saving"].includes(name);
    mic.disabled = showCamera.disabled = name !== "ready";
    character.disabled = name !== "ready";
  }
  function release() {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    stopTracks(input);
    stopTracks(output);
    camera.srcObject = null;
    audio?.close().catch(() => {});
    tracker?.close();
    tracker = null;
    filter?.close();
    presenter?.dispose();
    presenter = null;
    input = output = audio = filter = drawCamera = readVoice = null;
    lastFrame = -Infinity;
  }
  function reset() {
    session++;
    if (recorder?.state === "recording") recorder.stop();
    recorder = null;
    release();
    closeEditor?.();
    closeEditor = null;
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
      const visible = !!drawCamera && showCamera.checked;
      const lean = visible ? drawCamera(c, now) : 0;
      const face = tracker?.read(camera, now);
      const voice = mic.checked ? readVoice(now) : null;
      if (now - lastFeedback >= 90) {
        lastFeedback = now;
        const hint = face ? "Face detected" : tracker ? (voice ? "No face detected · following voice" : "Look toward the camera") : "";
        if (signal.textContent !== hint) signal.textContent = hint;
        meter.hidden = !voice;
        meter.value = voice?.level || 0;
      }
      presenter.draw(c, now, voice, lean, face, !visible);
      if (recorder?.state === "recording") {
        const seconds = Math.min(60, Math.floor((performance.now() - started) / 1000));
        clock.textContent = (seconds === 60 ? "1:00" : "0:" + String(seconds).padStart(2, "0")) + " / 1:00";
        if (seconds >= 60) return finish();
      }
      raf = requestAnimationFrame(draw);
    } catch {
      if (recorder?.state === "recording") finish();
      else fail("Preview interrupted. Check your browser’s 3D settings and try again.");
    }
  }
  async function prepare() {
    reset();
    const id = session;
    frame.replaceChildren(card);
    clock.textContent = "0:00 / 1:00";
    state("loading", "Setting up your preview…");
    cameraLabel.hidden = micLabel.hidden = true;
    const noDevices = () => back("Video needs a camera or microphone. You can still share this card.");
    if (!navigator.mediaDevices?.getUserMedia) {
      queueMicrotask(() => { if (id === session) noDevices(); });
      return;
    }
    if (!window.MediaRecorder || !canvas.captureStream) return fail("Video recording needs a browser with MediaRecorder and canvas capture.");
    try {
      input = new MediaStream();
      state("loading", "Allow camera or microphone access to animate the mushroom.");
      // Ask separately so a missing or blocked camera never prevents voice recording.
      for (const constraints of [
        { video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } },
        { audio: { echoCancellation: true, noiseSuppression: true } },
      ]) {
        const stream = await navigator.mediaDevices.getUserMedia(constraints).catch(() => null);
        if (id !== session) return stopTracks(stream);
        for (const track of stream?.getTracks() || []) input.addTrack(track);
      }
      if (!input.getTracks().length) return noDevices();
      const [videoTrack] = input.getVideoTracks();
      const [voice] = input.getAudioTracks();
      for (const track of input.getTracks()) track.onended = () => {
        if (id !== session) return;
        if (recorder?.state === "recording") finish();
        else if (!recorder && !input.getTracks().some(t => t.readyState === "live")) noDevices();
        else if (!recorder) fail("A device disconnected. Try again with the remaining device.");
      };
      micLabel.hidden = !voice;
      mic.checked = !!voice;
      if (voice) {
        audio = new AudioContext();
        const analyser = audio.createAnalyser();
        readVoice = createSpeechReader(analyser, audio.sampleRate);
        audio.createMediaStreamSource(input).connect(analyser);
      }
      if (videoTrack) {
        state("loading", "Setting up face tracking and background removal on this device…");
        camera.srcObject = input;
        await camera.play();
        if (id !== session) return;
        const faceModel = await createTracker().catch(() => null);
        if (id !== session) return faceModel?.close();
        tracker = faceModel;
        const model = await createFilter().catch(() => null);
        if (id !== session) return model?.close();
        filter = model;
        if (filter) drawCamera = cutout(camera, filter);
        if (!tracker && !filter) {
          videoTrack.stop();
          if (!voice) return fail("Couldn’t start camera effects. Please try again.");
        }
      }
      showCamera.checked = !!drawCamera;
      cameraLabel.hidden = !drawCamera;
      function describe() {
        const motion = tracker ? "Face tracking" : mic.checked ? "Voice animation" : showCamera.checked ? "Body motion" : "Idle animation";
        const source = showCamera.checked ? "webcam visible" : tracker ? "webcam hidden" : "mushroom only";
        status.textContent = motion + " · " + source + (mic.checked ? " · microphone on" : " · silent video");
      }
      mic.onchange = () => {
        voice.enabled = mic.checked;
        describe();
      };
      showCamera.onchange = describe;
      state("loading", "Loading the 3D mushroom…");
      const { createPresenter } = await import("./brief-mushroom.js");
      if (id !== session) return;
      presenter = createPresenter(character.value);
      character.onchange = () => {
        presenter.dispose();
        presenter = null;
        try { presenter = createPresenter(character.value); }
        catch { fail("Couldn’t load the 3D mushroom. Please check WebGL."); }
      };
      frame.replaceChildren(canvas);
      state("ready", "");
      describe();
      draw(performance.now());
    } catch {
      if (id === session) fail("Couldn’t start the 3D preview. Check your devices and WebGL settings.");
    }
  }
  function start() {
    const id = session;
    try {
      audio?.resume().catch(() => {});
      output = canvas.captureStream(30);
      if (mic.checked) input.getAudioTracks().forEach(track => output.addTrack(track));
      const mimeType = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find(t => MediaRecorder.isTypeSupported(t));
      recorder = new MediaRecorder(output, { ...(mimeType && { mimeType }), videoBitsPerSecond: 4_000_000 });
      const chunks = [];
      recorder.ondataavailable = e => { if (e.data.size && session === id) chunks.push(e.data); };
      recorder.onerror = () => { if (id === session) fail("Recording failed. Please retry."); };
      recorder.onstop = () => {
        if (id !== session) return;
        const type = chunks[0]?.type || recorder.mimeType;
        recorder = null;
        release();
        if (!chunks.length) return fail("No frames recorded. Try a longer take.");
        state("done", "Preparing timeline · devices off");
        closeEditor = editTake({
          el, frame, host: editor, status, download, blob: new Blob(chunks, { type }), hasAudio: mic.checked,
        });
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
  prepare();
  exit.focus();
  return dispose;
}
