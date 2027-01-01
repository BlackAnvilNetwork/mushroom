# MediaPipe Image Segmenter and Face Landmarker

Share Brief loads these files only for webcam capture. No camera frames or audio are sent to a server.

- Google MediaPipe Tasks Vision, npm package [@mediapipe/tasks-vision 0.10.22-rc.20250304](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.22-rc.20250304). The browser bundle and both WebAssembly runtime variants are copied from the package.
- Google MediaPipe [Selfie Segmenter float16 v1](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite), saved as selfie.tflite.
- Google MediaPipe [Face Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) for local head pose, jaw movement and blinks. The app does not store landmarks.
- [Apache License 2.0](LICENSE.txt). See [Image Segmenter](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) for model documentation.
