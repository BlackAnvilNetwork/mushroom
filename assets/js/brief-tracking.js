// Estimate head turns relative to the eye line, mirrored like the webcam cutout.
export function facePose(result, previous) {
  const p = result.faceLandmarks[0];
  if (!p) return null;
  const left = p[33], right = p[263], nose = p[1];
  const dx = right.x - left.x, dy = right.y - left.y;
  const span = Math.max(.01, Math.hypot(dx, dy));
  const middle = (left.y + right.y) / 2;
  const scores = result.faceBlendshapes[0].categories;
  const score = name => scores.find(s => s.categoryName === name)?.score || 0;
  const smooth = (key, value, bound) => {
    const limited = Math.max(-bound, Math.min(bound, value));
    return previous ? previous[key] * .45 + limited * .55 : limited;
  };
  return {
    yaw: smooth("yaw", ((left.x + right.x) / 2 - nose.x) / span * 2, .65),
    pitch: smooth("pitch", ((nose.y - middle) / span - .43) * 1.25, .32),
    roll: smooth("roll", Math.atan2(dy, dx), .45),
    lift: smooth("lift", (.42 - middle) * .32, .075),
    blink: score("eyeBlinkLeft") + score("eyeBlinkRight") > .85,
    mouth: Math.min(1, Math.max(0, score("jawOpen") - .025) * 2.25),
  };
}

export async function createTracker() {
  const { FaceLandmarker, FilesetResolver } = await import("../vendor/mediapipe/vision_bundle.mjs");
  const root = new URL("../vendor/mediapipe/", import.meta.url);
  const files = await FilesetResolver.forVisionTasks(root.href + "wasm");
  const model = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: root.href + "face_landmarker.task" },
    runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true,
  });
  let last = -Infinity, pose;
  return {
    read(video, now) {
      if (now - last >= 60 && video.readyState >= 2) {
        last = now;
        pose = facePose(model.detectForVideo(video, now), pose);
      }
      return pose;
    },
    close: () => model.close(),
  };
}
