import { workspace } from "./studio-workspace.js";
import { studioTools } from "./studio-tools.js";
import { mixedTrack } from "./brief-mix.js";
import { produce, selectEncoder, stage } from "./brief-export.js";
import { decodeVoice } from "./brief-performance.js";
import { voiceEnhancer } from "./brief-voice.js";
import { repairVideo } from "./brief-repair.js";
import { createSpeechReader } from "./brief-speech.js";
import { editTake } from "./brief-editor.js";
import { createTracker } from "./brief-tracking.js";

const LIMIT = 60_000;
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

export function openVideo({ el, panel, frame, card, back, story, go, fromShare }) {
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
  const micLabel = el("label", { class: "msh-mic" }, [mic, " Microphone"]);
  let poses = [], take, encoder, compatibility = false;
  const recording = () => panel.dataset.state === "recording";
  const compact = matchMedia("(pointer: coarse)").matches || navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4;
  const select = (name, values) => el("select", { "aria-label": name },
    values.map(([value, label]) => el("option", { value }, label)));
  const mode = select("Voice mode", [["natural", "Natural"], ["studio", "Studio"], ["broadcast", "Broadcast"]]);
  mode.value = "studio";
  const modeLabel = el("label", {}, ["Voice ", mode]);
  const listen = button("Preview voice", audition);
  let playback, renderedSettings;
  const configuration = () => [character.value, layout.value, mode.value, quality.value].join("/");
  const changed = () => !!closeEditor && configuration() !== renderedSettings;
  function stopPreview() {
    const context = playback;
    playback = null;
    context?.close().catch(() => {});
    listen.textContent = "Preview voice";
  }
  async function audition() {
    if (playback) return stopPreview();
    const selected = take;
    if (!selected?.audio) return;
    frame.querySelector("video")?.pause();
    try {
      const context = playback = new AudioContext();
      listen.textContent = "Stop preview";
      await context.resume();
      if (context !== playback) return;
      const source = context.createBufferSource();
      source.buffer = mixedTrack(selected.audio, mode.value);
      source.connect(context.destination);
      source.onended = () => { if (playback === context) stopPreview(); };
      const start = selected.selection.start || 0;
      source.start(0, start, (selected.selection.end ?? source.buffer.duration) - start);
    } catch {
      stopPreview();
      status.textContent = "Couldn’t preview audio. Render to hear your changes.";
    }
  }
  function changeSettings() {
    stopPreview();
    if (!take || !closeEditor) return;
    editor.hidden = changed();
    panel.classList.toggle("msh-outdated", changed());
    tabs.update("done", changed(), true, true);
    status.textContent = changed() ? "Settings changed. Render again to update this video." : "Video ready";
  }
  const layout = select("Video layout", [["landscape", "Landscape"], ["portrait", "Vertical"], ["square", "Square"]]);
  const quality = select("Export quality", [["72030", "720p · 30 fps"], ["108030", "1080p · 30 fps"], ["108060", "1080p · 60 fps"]]);
  const render = button("Render again", renderTake);
  let cancelRender;
  const cancel = button("Cancel render", () => cancelRender?.());
  const editor = el("div", { class: "msh-edit-host" });
  const character = el("select", { "aria-label": "3D mushroom" }, [
    el("option", { value: "arena" }, "Ranger"),
    el("option", { value: "pip" }, "Pip"),
    el("option", { value: "bramble" }, "Bramble"),
  ]);
  const status = el("span", { role: "status" });
  const signal = el("span", { class: "msh-tracking" });
  const meter = el("meter", { min: 0, max: 1, value: 0, "aria-label": "Speech activity" });
  const feedback = el("div", { class: "msh-signal" }, signal);
  let lastFeedback = -Infinity;
  const clock = el("strong", { class: "msh-clock" }, "0:00 / 1:00");
  const record = button("Record", start);
  record.classList.add("msh-btn-gold");
  const stop = button("Stop", finish);
  const retry = button("Try again", () => {
    if (panel.dataset.state !== "done" || window.confirm("Discard this take and record again?")) prepare();
  });
  const download = el("a", { class: "msh-btn msh-btn-gold" }, "Download video");
  const exit = button(fromShare ? "Back to card" : "Close", () => back());
  if (fromShare) {
    exit.classList.add("msh-studio-back");
    exit.setAttribute("aria-label", "Back to card");
    exit.title = "Back to card";
    exit.textContent = "←";
    panel.closest(".msh-studio").querySelector("header").prepend(exit);
  }
  const tools = studioTools(el, story, go);
  const prefsKey = "mushroom:studio-settings:v1";
  const prefs = {};
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(prefsKey))); } catch { /* Private browsing */ }
  const applyChoice = (control, value) => {
    if ([...control.options].some(o => o.value === value)) control.value = value;
  };
  if (matchMedia("(max-width: 600px) and (pointer: coarse)").matches) layout.value = "portrait";
  for (const [key, control] of Object.entries({ character, layout, mode, quality, mic })) {
    if (control !== mic) applyChoice(control, prefs[key]);
    control.addEventListener("change", () => {
      changeSettings();
      prefs[key] = control === mic ? mic.checked : control.value;
      try { localStorage.setItem(prefsKey, JSON.stringify(prefs)); } catch { /* Session only */ }
    });
  }
  let background;
  function refreshPreview() {
    if (!encoder || !presenter) return;
    const portrait = layout.value === "portrait";
    canvas.width = portrait ? 540 : layout.value === "square" ? 720 : 960;
    canvas.height = portrait ? 960 : layout.value === "square" ? 720 : 540;
    background = stage(card, canvas.width, canvas.height, layout.value);
  }
  layout.addEventListener("change", refreshPreview);
  // Touch shortcuts are preview-only. A vertical drag still scrolls Studio.
  let touch;
  canvas.style.touchAction = "pan-y pinch-zoom";
  canvas.onpointerdown = event => {
    touch = event.isPrimary && event.pointerType === "touch" && panel.dataset.state === "ready" ? event : null;
  };
  canvas.onpointercancel = () => { touch = null; };
  canvas.onpointerup = event => {
    const origin = touch;
    touch = null;
    if (!origin || event.pointerId !== origin.pointerId || panel.dataset.state !== "ready") return;
    const dx = event.clientX - origin.clientX, dy = event.clientY - origin.clientY;
    if (Math.abs(dy) > 30) return;
    const swipe = Math.abs(dx) >= 55;
    if (!swipe && (!encoder || Math.abs(dx) > 10 || Math.abs(dy) > 10)) return;
    const control = swipe ? character : layout;
    const count = control.options.length;
    control.selectedIndex = (control.selectedIndex + count + (swipe && dx > 0 ? -1 : 1)) % count;
    control.dispatchEvent(new Event("change"));
  };
  const advanced = el("details", { class: "msh-studio-section" }, [
    el("summary", {}, "Advanced settings"), el("label", {}, ["Export quality ", quality]),
  ]);
  const portraits = [...character.options].map(option => {
    const name = option.textContent;
    return el("button", {
      type: "button", "aria-label": name, "aria-pressed": String(option.selected),
      onClick: () => {
        if (character.disabled || option.selected) return;
        character.value = option.value;
        character.dispatchEvent(new Event("change"));
      },
    }, [
      el("img", { src: new URL("../img/ui/studio-" + option.value + ".webp", import.meta.url).href, alt: "" }),
      el("span", {}, name),
    ]);
  });
  character.hidden = true;
  character.addEventListener("change", () => {
    portraits.forEach((portrait, i) => portrait.setAttribute("aria-pressed", String(i === character.selectedIndex)));
  });
  const settings = el("div", { class: "msh-settings" }, [
    character, el("div", { class: "msh-presenters", role: "group", "aria-label": "Presenter" }, portraits), modeLabel,
    el("label", {}, ["Format", layout]),
  ]);
  const actions = el("div", { class: "msh-video-row msh-mix-actions" }, [listen, render]);
  record.classList.add("msh-record");
  stop.classList.add("msh-stop");
  const devices = el("div", { class: "msh-input" }, [micLabel, meter]);
  const controls = el("div", { class: "msh-transport" },
    [devices, record, stop, clock, cancel, download, retry, tools.next]);
  const hint = el("small", { class: "msh-gesture-hint" });
  const phase = el("span", { class: "msh-phase" });
  const format = el("span", { class: "msh-format" });
  function showFormat() {
    const ratio = { portrait: "9∶16", landscape: "16∶9", square: "1∶1" }[layout.value];
    format.textContent = encoder ? ratio + "   /   " + quality.selectedOptions[0].textContent : "1200 × 630";
  }
  for (const field of [quality, layout]) field.addEventListener("change", () => {
    if (!closeEditor) showFormat();
  });
  const outputProgress = el("progress", { max: 1, "aria-label": "Rendering video" });
  const tabs = workspace(el, { tools, settings, actions, advanced, editor });
  panel.replaceChildren(
    el("section", { class: "msh-share-preview-col" }, [
      el("div", { class: "msh-monitor-head" }, [phase, format]),
      frame, controls, outputProgress, el("div", { class: "msh-studio-status" }, [status, feedback]),
      hint,
    ]),
    el("section", { class: "msh-studio-side" }, [
      el("div", { class: "msh-story-title" }, [el("small", {}, story.source || "Current story"), el("h2", {}, story.title)]),
      tabs.nav, tabs.body,
    ]),
  );
  function state(name, message) {
    status.textContent = message;
    panel.dataset.state = name;
    const view = tabs.update(name, changed(), !!take);
    tools.state(name, view === "Script");
    phase.textContent = { loading: "Setting up", ready: "Preview", recording: "Recording", saving: "Rendering", done: "Playback", error: "Interrupted" }[name];
    if (name === "ready" || (name === "done" && !changed())) showFormat();
    format.hidden = name === "loading" || name === "error";
    outputProgress.hidden = name !== "saving";
    outputProgress.removeAttribute("value");
    panel.classList.toggle("msh-outdated", changed());
    hint.hidden = name !== "ready" || !matchMedia("(pointer: coarse)").matches;
    hint.textContent = encoder ? "Tap preview to reframe · Swipe to switch mushrooms" : "Swipe preview to switch mushrooms";
    advanced.hidden = !encoder || !["ready", "done", "error"].includes(name);
    devices.hidden = !["ready", "recording"].includes(name) || !input?.getAudioTracks().length;
    exit.hidden = !fromShare || ["recording", "saving"].includes(name);
    cancel.hidden = name !== "saving" || !cancelRender;
    record.hidden = name !== "ready";
    stop.hidden = name !== "recording";
    download.hidden = name !== "done";
    retry.hidden = !["done", "error"].includes(name);
    retry.textContent = take || name === "done" ? "Retake" : "Try again";
    const editing = !!take && (name === "done" || name === "error");
    settings.hidden = name !== "ready" && !editing;
    actions.hidden = !editing;
    layout.parentElement.hidden = !encoder;
    render.hidden = !editing;
    listen.hidden = !editing || !take.audio;
    micLabel.hidden = editing || !input?.getAudioTracks().length;
    modeLabel.hidden = editing ? !take.audio : micLabel.hidden;
    clock.hidden = !["ready", "recording"].includes(name);
    layout.hidden = quality.hidden = !encoder;
    layout.disabled = quality.disabled = name !== "ready" && !editing;
    feedback.hidden = name !== "ready" && name !== "recording";
    exit.disabled = ["recording", "saving"].includes(name);
    mic.disabled = name !== "ready";
    mode.disabled = (mic.disabled && !editing) || !mic.checked;
    character.disabled = name !== "ready" && !editing;
  }
  function release() {
    background = null;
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
    stopPreview();
    cancelRender = take = encoder = chunks = null;
    renderedSettings = null;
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
    if (now - lastFrame < 1000 / (compact && encoder ? 20 : 30) - 1) {
      raf = requestAnimationFrame(draw);
      return;
    }
    lastFrame = now;
    try {
      if (background) {
        c.resetTransform();
        c.drawImage(background.canvas, 0, 0);
        c.setTransform(background.transform);
      } else {
        c.drawImage(card, 0, 0);
        c.fillStyle = backdrop;
        c.fillRect(725, 95, 475, 535);
      }
      const face = tracker?.read(camera, now);
      const voice = mic.checked ? readVoice(now) : null;
      if (now - lastFeedback >= 90) {
        lastFeedback = now;
        const hint = face ? "Face detected" : tracker ? (voice ? "Following voice" : "Look toward the camera") : "";
        if (signal.textContent !== hint) signal.textContent = hint;
        meter.hidden = !voice;
        feedback.hidden = !hint;
        meter.value = voice?.level || 0;
      }
      presenter.draw(c, now, voice, face);
      if (recording()) {
        if (face && poses.at(-1)?.face !== face && tracker.timestamp >= started) {
          poses.push({ t: (tracker.timestamp - started) / 1000, face });
        }
        const seconds = Math.min(60, Math.floor((performance.now() - started) / 1000));
        clock.textContent = (seconds === 60 ? "1:00" : "0:" + String(seconds).padStart(2, "0")) + " / 1:00";
        if (seconds >= 60) return finish();
      }
      raf = requestAnimationFrame(draw);
    } catch {
      if (recording()) finish();
      else fail("Preview interrupted. Check your browser’s 3D settings and try again.");
    }
  }
  async function prepare() {
    reset();
    const id = session;
    mode.onchange = null;
    canvas.width = 1200;
    canvas.height = 630;
    frame.replaceChildren(card);
    clock.textContent = "0:00 / 1:00";
    state("loading", "Setting up your preview…");
    editor.hidden = false;
    modeLabel.hidden = micLabel.hidden = true;
    const noDevices = () => back("Video needs a camera or microphone. You can still share this card.");
    if (!navigator.mediaDevices?.getUserMedia) {
      queueMicrotask(() => { if (id === session) noDevices(); });
      return;
    }
    if (!window.MediaRecorder) return fail("Video recording needs a browser with MediaRecorder and canvas capture.");
    try {
      input = new MediaStream();
      state("loading", "Allow camera or microphone access to animate the mushroom.");
      // Ask separately so a missing or blocked camera never prevents voice recording.
      for (const constraints of [
        { video: { facingMode: "user", width: { ideal: compact ? 480 : 640 }, height: { ideal: compact ? 360 : 480 }, frameRate: { ideal: compact ? 20 : 30 } } },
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
        if (recording()) finish();
        else if (!recorder && !input.getTracks().some(t => t.readyState === "live")) noDevices();
        else if (!recorder) fail("A device disconnected. Try again with the remaining device.");
      };
      modeLabel.hidden = micLabel.hidden = !voice;
      mic.checked = !!voice;
      quality.value = compact ? "72030" : "108030";
      encoder = compatibility ? null : await selectEncoder(!!voice, compact ? 720 : 1080).catch(() => null);
      if (id !== session) return;
      if (!encoder && !compact && !compatibility) {
        quality.value = "72030";
        encoder = await selectEncoder(!!voice, 720).catch(() => null);
        if (id !== session) return;
      }
      if (!encoder && !canvas.captureStream) return fail("Canvas capture isn't supported in this browser.");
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
        const effect = encoder ? null : voiceEnhancer(context);
        effect?.enable(mode.value);
        mode.onchange = () => effect?.enable(mode.value);
        effect?.output.connect(destination);
        const connectVoice = node => {
          node.connect(effect?.input || destination);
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
        const faceModel = await createTracker(compact ? 20 : 30).catch(() => null);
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
        status.textContent = motion + (mic.checked ? (denoiser ? " · noise reduction" : " · mic on") : " · silent video") + (encoder ? "" : " · compatibility recording");
      }
      mic.onchange = () => {
        mode.disabled = !mic.checked;
        voice.enabled = mic.checked;
        describe();
      };
      state("loading", "Loading the 3D mushroom…");
      const { createPresenter } = await import("./brief-mushroom.js");
      if (id !== session) return;
      presenter = createPresenter(character.value, compact ? 320 : 480);
      // Sample the actual preview cost before selecting a desktop default.
      if (encoder && !compact) {
        presenter.draw(c, performance.now(), null, null);
        const begin = performance.now();
        for (let i = 0; i < 3; i++) presenter.draw(c, performance.now(), null, null);
        c.getImageData(960, 350, 1, 1);
        if (performance.now() - begin > 100) quality.value = "72030";
      }
      character.onchange = () => {
        if (!presenter) return;
        presenter.dispose();
        presenter = null;
        try { presenter = createPresenter(character.value, compact ? 320 : 480); }
        catch { fail("Couldn’t load the 3D mushroom. Please check WebGL."); }
      };
      if (voice && tracker && prefs.mic === false) {
        mic.checked = false;
        voice.enabled = false;
      }
      if (encoder) applyChoice(quality, prefs.quality);
      refreshPreview();
      frame.replaceChildren(canvas);
      state("ready", "");
      describe();
      draw(performance.now());
    } catch {
      if (id === session) fail("Couldn’t start the 3D preview. Check your devices and WebGL settings.");
    }
  }
  let stopped, chunks;
  function start() {
    const id = session;
    try {
      audio?.resume().catch(() => {});
      chunks = [];
      // On capable devices only the cleaned microphone goes to MediaRecorder.
      // Silent takes need just a clock and the numeric face samples.
      output = encoder ? new MediaStream() : canvas.captureStream(30);
      if (mic.checked) cleaned.getAudioTracks().forEach(track => output.addTrack(track));
      if (output.getTracks().length) {
        const formats = encoder ? ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"]
          : ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
        const mimeType = formats.find(t => MediaRecorder.isTypeSupported(t));
        recorder = new MediaRecorder(output, { ...(mimeType && { mimeType }), videoBitsPerSecond: 4000000, audioBitsPerSecond: 128000 });
        recorder.ondataavailable = e => { if (e.data.size && session === id) chunks.push(e.data); };
        recorder.onerror = () => { if (id === session) fail("Recording failed. Please retry."); };
        recorder.onstop = () => { if (session === id) save(id); };
        recorder.start(1000);
      }
      started = performance.now();
      timer = setTimeout(finish, LIMIT);
      state("recording", mic.checked ? "Recording with microphone" : "Recording without audio");
    } catch {
      if (encoder) compatibility = true;
      fail("This browser could not start recording. Try again in compatibility mode.");
    }
  }
  function finish() {
    if (!recording()) return;
    stopped = performance.now();
    state("saving", "Preparing your download…");
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    if (!recorder) save(session);
    else if (recorder.state === "recording") recorder.stop();
  }
  async function save(id) {
    const motion = poses;
    const type = chunks[0]?.type || recorder?.mimeType;
    const source = new Blob(chunks, { type });
    recorder = chunks = null;
    release();
    state("saving", "Preparing performance · devices off");
    if (!encoder) {
      if (!source.size) return fail("No frames recorded. Try a longer take.");
      let blob = source;
      try {
        blob = await repairVideo(source, {
          card, backdrop, motion, started, character: character.value,
          cancelled: () => id !== session,
          progress: n => { if (id === session) status.textContent = "Restoring motion · " + Math.round(n * 100) + "%"; },
        });
      } catch {
        if (id === session) {
          show(source);
          signal.textContent = "Couldn’t repair motion. Check this take for pauses.";
          feedback.hidden = false;
          meter.hidden = true;
        }
        return;
      }
      if (id === session) show(blob);
      return;
    }
    try {
      const sound = mic.checked ? await decodeVoice(source) : null;
      if (id !== session) return;
      const duration = sound?.duration ?? Math.min(60, (stopped - started) / 1000);
      if (!(duration > 0)) throw Error("Empty take");
      take = { motion, audio: sound, encoder, duration, card, selection: {} };
      await renderTake();
    } catch {
      if (id === session) { compatibility = true; fail("Couldn’t decode this take. Try again in compatibility mode."); }
    }
  }
  function show(blob) {
    closeEditor?.();
    renderedSettings = configuration();
    mode.onchange = null;
    state("done", "Preparing timeline · devices off");
    closeEditor = editTake({
      el, frame, host: editor, status, download, blob, hasAudio: mic.checked, audio: take?.audio, selection: take?.selection,
      poster: take?.poster,
    });
    frame.querySelector("video")?.addEventListener("play", stopPreview);
    panel.closest(".msh-studio").scrollTop = 0;
    download.focus({ preventScroll: true });
  }
  async function renderTake() {
    const id = session;
    let aborted = false;
    stopPreview();
    const wasHidden = download.hidden;
    const cancelled = () => aborted || id !== session;
    const restore = message => {
      cancelRender = null;
      state(closeEditor ? "done" : "error", message);
      if (closeEditor) download.hidden = wasHidden;
      editor.hidden = changed();
    };
    cancelRender = () => {
      aborted = true;
      restore("Render cancelled. Your performance is still here.");
    };
    const options = () => ({
      character: character.value, layout: layout.value, mode: mode.value,
      lines: Number(quality.value.slice(0, -2)), fps: Number(quality.value.slice(-2)),
    });
    state("saving", "Rendering locally · keep this tab open");
    editor.hidden = true;
    frame.querySelector("video")?.pause();
    const progress = n => {
      if (cancelled()) return;
      outputProgress.value = n;
      status.textContent = "Rendering " + options().lines + "p · " + Math.round(100 * n) + "% · keep this tab open";
    };
    try {
      let blob;
      try {
        blob = await produce(take, options(), cancelled, progress);
      } catch (error) {
        if (cancelled() || quality.value === "72030") throw error;
        quality.value = "72030";
        blob = await produce(take, options(), cancelled, progress);
      }
      if (!cancelled()) show(blob);
    } catch {
      if (cancelled()) return;
      restore("Export interrupted. Try another format or lower quality. Your performance is still here.");
    } finally {
      if (!cancelled()) {
        cancelRender = null;
        editor.hidden = changed();
      }
    }
  }
  function visibility() {
    if (document.hidden) finish();
  }
  function dispose() {
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("pagehide", dispose);
    reset();
    tools.dispose();
    panel.replaceChildren();
  }
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", dispose);
  prepare();
  panel.closest(".msh-studio")?.focus();
  return dispose;
}
