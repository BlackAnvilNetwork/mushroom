const unit = x => Math.min(1, Math.max(0, x));
const clamp = (x, bound) => Math.min(bound, Math.max(-bound, x));

// Mirror movement so the mushroom follows the user like a mirror. Left/right below refer to the viewer's
// mirrored sides, not the rig's anatomical left and right.
export function facePose(result, previous, aspect = 1, elapsed = 48) {
  const p = result.faceLandmarks[0];
  if (!p) return null;
  const left = p[33], right = p[263], nose = p[1];
  const dx = (right.x - left.x) * aspect, dy = right.y - left.y;
  const span = Math.max(.01, Math.hypot(dx, dy));
  const middle = (left.y + right.y) / 2;
  const scores = Object.fromEntries(result.faceBlendshapes[0].categories.map(s => [s.categoryName, s.score]));
  const score = name => scores[name] || 0;
  const pair = name => (score(name + "Left") + score(name + "Right")) / 2;
  const smooth = (key, value, bound, tau = 52) => {
    const v = clamp(value, bound);
    return previous?.[key] == null ? v : v + (previous[key] - v) * Math.exp(-elapsed / tau);
  };
  // Project inner lip separation onto the vertical axis of the rotated face.
  const gap = p[13] && p[14] ? Math.abs(dx * (p[14].y - p[13].y) -
    dy * aspect * (p[14].x - p[13].x)) / (span * span) : null;
  const jaw = unit((score("jawOpen") - .025) * 2.45);
  const closure = unit(Math.max(pair("mouthPress") * 1.8, score("mouthClose"),
    gap == null ? 0 : 1 - gap / .014));
  const aperture = Math.max(jaw, gap == null ? 0 : unit((gap - .006) * 6.7));
  // A tilted head or a downward glance can make just one eyelid score spike.
  // Require agreement, with hysteresis to avoid flutter at the threshold.
  const lids = Math.min(score("eyeBlinkLeft"), score("eyeBlinkRight"));
  const blink = lids >= (previous?.blink ? .32 : .52);
  const closureAmount = smooth("blinkL", blink ? 1 : 0, 1, blink ? 14 : 30);
  const gaze = (key, value) => {
    if (blink || closureAmount > .25) return previous?.[key] ?? 0;
    const target = Math.sign(value) * Math.max(0, Math.abs(value) - .12);
    return smooth(key, target, .75, 105);
  };
  return {
    yaw: smooth("yaw", ((left.x + right.x) / 2 - nose.x) * aspect / span * 2, .58),
    pitch: smooth("pitch", ((nose.y - middle) / span - .43) * 1.25, .28),
    roll: smooth("roll", Math.atan2(dy, dx), .42),
    lift: smooth("lift", (.42 - middle) * .32, .065),
    blink, blinkL: closureAmount, blinkR: closureAmount,
    gazeX: gaze("gazeX", score("eyeLookInLeft") + score("eyeLookOutRight") -
      score("eyeLookOutLeft") - score("eyeLookInRight")),
    gazeY: gaze("gazeY", (pair("eyeLookUp") - pair("eyeLookDown")) * 1.8),
    wide: smooth("wide", pair("eyeWide") * .7, .55, 115),
    smile: smooth("smile", pair("mouthSmile") * 1.65 - pair("mouthFrown"), 1),
    round: smooth("round", Math.max(score("mouthFunnel"), score("mouthPucker")) * 1.75, 1, 22),
    stretch: smooth("stretch", pair("mouthStretch") * 2.4, 1, 24),
    closure,
    mouth: smooth("mouth", aperture * (1 - closure), 1, 14),
  };
}

export async function loadLandmarker() {
  const { FaceLandmarker, FilesetResolver } = await import("../vendor/mediapipe/vision_bundle.mjs");
  const root = new URL("../vendor/mediapipe/", import.meta.url);
  const files = await FilesetResolver.forVisionTasks(root.href + "wasm");
  return FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: root.href + "face_landmarker.task" },
    runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true,
  });
}

// One frame in flight. Dropping stale frames prevents a queue of delayed expressions.
export async function createTracker(fps = 30) {
  let worker, model, busy = false, closed = false, pose, received = -Infinity;
  let last = -Infinity, lastVideoTime = -1;
  if (typeof OffscreenCanvas !== "undefined" && typeof createImageBitmap === "function") {
    try {
      worker = new Worker(new URL("./brief-face-worker.js", import.meta.url));
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(reject, 12000);
        worker.onerror = () => { clearTimeout(timeout); reject(); };
        worker.onmessage = ({ data }) => {
          clearTimeout(timeout);
          if (data.ready) resolve();
          else reject();
        };
        worker.postMessage("init");
      });
    } catch {
      worker?.terminate();
      worker = null;
    }
  }
  const fallback = async () => {
    worker?.terminate();
    worker = null;
    const local = await loadLandmarker();
    if (closed) local.close();
    else model = local;
  };
  if (!worker) await fallback();
  else {
    worker.onerror = () => fallback().catch(() => {});
    worker.onmessage = ({ data }) => {
      busy = false;
      if (data.error) return fallback().catch(() => {});
      if (data.pose) {
        pose = data.pose;
        received = data.time;
      }
    };
  }
  return {
    get timestamp() { return received; },
    read(video, now) {
      if (!busy && (worker || model) && now - last >= Math.max(1000 / fps - 1, worker ? 30 : 50) &&
          video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        const elapsed = now - last;
        last = now;
        lastVideoTime = video.currentTime;
        if (worker) {
          busy = true;
          createImageBitmap(video).then(frame => {
            if (closed || !worker) return frame.close();
            worker.postMessage({ frame, time: now }, [frame]);
          }).catch(() => { busy = false; });
        } else {
          const next = facePose(model.detectForVideo(video, now), pose,
            video.videoWidth / video.videoHeight, elapsed);
          if (next) { pose = next; received = now; }
        }
      }
      return now - received < 155 ? pose : null;
    },
    close() { closed = true; worker?.terminate(); model?.close(); },
  };
}
