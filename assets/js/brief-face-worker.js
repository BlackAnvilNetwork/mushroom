// A classic worker allows MediaPipe's WASM loader to call importScripts().
let model, facePose, pose, last = -Infinity;
self.onmessage = async ({ data }) => {
  try {
    if (data === "init") {
      const tracking = await import("./brief-tracking.js");
      facePose = tracking.facePose;
      model = await tracking.loadLandmarker();
      self.postMessage({ ready: true });
      return;
    }
    const { frame, time } = data;
    pose = facePose(model.detectForVideo(frame, time), pose, frame.width / frame.height, time - last);
    last = time;
    self.postMessage({ pose, time });
  } catch {
    self.postMessage({ error: true });
  } finally {
    data.frame?.close();
  }
};
