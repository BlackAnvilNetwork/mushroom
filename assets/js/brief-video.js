import { voiceEnhancer } from "./brief-voice.js";
import { repairVideo } from "./brief-repair.js";
import { createSpeechReader } from "./brief-speech.js";
import { editTake } from "./brief-editor.js";
import { createTracker } from "./brief-tracking.js";

const LIMIT = 60_000;
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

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
  let session = 0, input, output, audio, readVoice, presenter, denoiser, cleaned;
  let raf, timer, recorder, tracker, closeEditor, started, lastFrame = -Infinity;
  const button = (label, onClick) => el("button", { type: "button", class: "msh-btn", onClick }, label);
  const mic = el("input", { type: "checkbox", checked: true });
  const micLabel = el("label", {}, [mic, " Microphone"]);
  const enhance = el("input", { type: "checkbox", checked: true });
  const enhanceLabel = el("label", {}, [enhance, " Enhance voice"]);
  let poses = [];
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
  const settings = el("div", { class: "msh-video-row" }, [character, micLabel, enhanceLabel, clock]);
  panel.replaceChildren(settings, editor, el("div", { class: "msh-video-row" }, [record, stop, download, retry, exit]),
    status, feedback, el("small", {}, "Your camera animates the mushroom locally. Webcam footage never appears in the video. Download before closing."));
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
    mic.disabled = name !== "ready";
    enhance.disabled = mic.disabled || !mic.checked;
    character.disabled = name !== "ready";
  }
  function release() {
    poses = [];
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    stopTracks(input);
    stopTracks(output);
    stopTracks(cleaned);
    denoiser?.port.postMessage("close");
    cleaned = denoiser = null;
    camera.srcObject = null;
    audio?.close().catch(() => {});
    tracker?.close();
    tracker = null;
    presenter?.dispose();
    presenter = null;
    input = output = audio = readVoice = null;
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
      const face = tracker?.read(camera, now);
      const voice = mic.checked ? readVoice(now) : null;
      if (now - lastFeedback >= 90) {
        lastFeedback = now;
        const hint = face ? "Face detected" : tracker ? (voice ? "No face detected · following voice" : "Look toward the camera") : "";
        if (signal.textContent !== hint) signal.textContent = hint;
        meter.hidden = !voice;
        meter.value = voice?.level || 0;
      }
      presenter.draw(c, now, voice, face);
      if (recorder?.state === "recording") {
        if (face) poses.push({ t: (now - started) / 1000, face });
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
    enhanceLabel.hidden = micLabel.hidden = true;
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
      enhanceLabel.hidden = micLabel.hidden = !voice;
      mic.checked = !!voice;
      if (voice) {
        try { audio = new AudioContext({ sampleRate: 48000 }); }
        catch { audio = new AudioContext(); }
        const context = audio;
        const source = context.createMediaStreamSource(input);
        const highpass = context.createBiquadFilter();
        highpass.type = "highpass";
        highpass.frequency.value = 80;
        source.connect(highpass);
        if (context.sampleRate === 48000 && context.audioWorklet) {
          try {
            await context.audioWorklet.addModule(new URL("./brief-denoise.js", import.meta.url));
            if (id !== session) return;
            denoiser = new AudioWorkletNode(context, "brief-denoise", {
              channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1],
            });
          } catch {
            // Retain the browser's noise suppression and rumble filter.
          }
          if (id !== session) return;
        }
        const destination = context.createMediaStreamDestination();
        cleaned = destination.stream;
        const effect = voiceEnhancer(context);
        effect.enable(enhance.checked);
        enhance.onchange = () => effect.enable(enhance.checked);
        effect.output.connect(destination);
        const connectVoice = node => {
          node.connect(effect.input);
          node.connect(analyser);
        };
        const analyser = audio.createAnalyser();
        readVoice = createSpeechReader(analyser, audio.sampleRate);
        if (denoiser) {
          highpass.connect(denoiser);
          denoiser.onprocessorerror = () => {
            if (id !== session) return;
            denoiser.disconnect();
            denoiser = null;
            connectVoice(highpass);
          };
        }
        connectVoice(denoiser || highpass);
      }
      if (videoTrack) {
        state("loading", "Setting up face tracking on this device…");
        camera.srcObject = new MediaStream([videoTrack]);
        await camera.play();
        if (id !== session) return;
        const faceModel = await createTracker().catch(() => null);
        if (id !== session) return faceModel?.close();
        tracker = faceModel;
        if (!tracker) {
          camera.srcObject = null;
          videoTrack.stop();
          if (!voice) return fail("Couldn’t start face tracking. Please try again.");
        }
      }
      function describe() {
        const motion = tracker ? "Face tracking" : mic.checked ? "Voice animation" : "Idle animation";
        status.textContent = motion + (mic.checked ? " · microphone on" + (denoiser ? " · noise reduction" : "") : " · silent video");
      }
      mic.onchange = () => {
        enhance.disabled = !mic.checked;
        voice.enabled = mic.checked;
        describe();
      };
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
      if (mic.checked) cleaned.getAudioTracks().forEach(track => output.addTrack(track));
      const mimeType = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find(t => MediaRecorder.isTypeSupported(t));
      recorder = new MediaRecorder(output, { ...(mimeType && { mimeType }), videoBitsPerSecond: 4_000_000 });
      const chunks = [];
      recorder.ondataavailable = e => { if (e.data.size && session === id) chunks.push(e.data); };
      recorder.onerror = () => { if (id === session) fail("Recording failed. Please retry."); };
      recorder.onstop = async () => {
        if (id !== session) return;
        const type = chunks[0]?.type || recorder.mimeType;
        recorder = null;
        const motion = poses;
        release();
        if (!chunks.length) return fail("No frames recorded. Try a longer take.");
        let blob = new Blob(chunks, { type });
        state("saving", "Checking video · devices off");
        let failed = false;
        try {
          blob = await repairVideo(blob, {
            card, backdrop, motion, started, character: character.value,
            cancelled: () => id !== session,
            progress: n => { if (id === session) status.textContent = "Restoring motion · " + Math.round(n * 100) + "%"; },
          });
        } catch {
          failed = true;
        }
        if (id !== session) return;
        state("done", "Preparing timeline · devices off");
        closeEditor = editTake({
          el, frame, host: editor, status, download, blob, hasAudio: mic.checked,
        });
        if (failed) signal.textContent = "Couldn’t verify motion. Check the original for pauses before sharing.";
        if (failed) { feedback.hidden = false; meter.hidden = true; }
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
