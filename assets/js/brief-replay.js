// Compatibility path when WebCodecs cannot encode. Replay only the rendered
// mushroom clip into MediaRecorder. This never requests camera or mic access.
export async function replaySelection(blob, start, end, audible, signal, progress) {
  const video = document.createElement("video");
  video.playsInline = true;
  video.muted = true;
  const url = URL.createObjectURL(blob);
  let stream, context, raf, recorder, timer;
  try {
    const wait = event => new Promise((resolve, reject) => {
      video.addEventListener(event, resolve, { once: true });
      video.addEventListener("error", reject, { once: true });
      signal.addEventListener("abort", reject, { once: true });
    });
    if (signal.aborted) throw Error("Cancelled");
    if (audible) {
      context = new AudioContext();
      await context.resume();
    }
    const ready = wait("loadeddata");
    video.src = url;
    await ready;
    if (start) {
      const seek = wait("seeked");
      video.currentTime = start;
      await seek;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    stream = canvas.captureStream(30);
    if (context) {
      const audio = context.createMediaStreamDestination();
      context.createMediaElementSource(video).connect(audio);
      stream.addTrack(audio.stream.getAudioTracks()[0]);
      video.muted = false;
    }
    recorder = new MediaRecorder(stream, { mimeType: blob.type.split(";")[0], videoBitsPerSecond: 4000000 });
    const chunks = [];
    return await new Promise((resolve, reject) => {
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = reject;
      recorder.onstop = () => chunks.length ? resolve(new Blob(chunks, { type: recorder.mimeType })) : reject(Error("Empty trim"));
      signal.addEventListener("abort", reject, { once: true });
      video.onerror = reject;
      timer = setTimeout(() => reject(Error("Playback stalled")), (end - start + 5) * 1000);
      const draw = () => {
        if (video.ended || video.currentTime >= end) return recorder.stop();
        if (document.hidden || signal.aborted) return reject(Error("Playback interrupted"));
        ctx.drawImage(video, 0, 0);
        progress((video.currentTime - start) / (end - start));
        raf = requestAnimationFrame(draw);
      };
      recorder.start();
      video.play().then(draw, reject);
    });
  } finally {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    if (recorder?.state === "recording") recorder.stop();
    video.pause();
    video.removeAttribute("src");
    video.load();
    stream?.getTracks().forEach(track => track.stop());
    await context?.close().catch(() => {});
    URL.revokeObjectURL(url);
  }
}
