# Share Brief video production

## Mushroom Studio

Use the camera beside a feed story, Make Video in the article inspector, or Share Brief → Make Video. The camera opens a live preview. Recording starts only when you press Record.

- Add a story to the recording queue with +, without requesting devices. Open Queue to select, reorder, or remove stories. After downloading, use Next story to advance. Switching stories discards the current performance after confirmation.
- Open Script → Talking points for the story summary and discussion prompts. The optional teleprompter starts with the headline and available summary. Edit the text, choose a reading speed, and leave Script open to scroll during recording. Pause, resume or restart the prompter without interrupting the take. The estimated time is based on word count. Neither script nor prompts appear in the video.
- On a phone the initial format is vertical when supported. Tap the preview to change framing or swipe horizontally to switch mushrooms before recording. Setup offers presenter portraits and a format menu. Export quality is under Advanced settings.
- Edit appears after recording. Trim, mute, download or share the result. If you change the presenter, voice, format or quality under Setup, choose Render again to update your video. Restoring the previous settings also restores the download.
- Explicit character, format, quality, microphone and voice choices are stored locally. The queue uses tab session storage. If storage is unavailable, the queue still works in memory.

## Capture and privacy

With a supported encoder, the preview is separate from the recording. The browser keeps a timestamped sequence of face controls and, when enabled, a noise-reduced microphone track. Silent takes use elapsed time. The tracker processes camera frames locally. No camera frames enter the recording, and no audio, pose data or video is uploaded. Closing the studio or starting a retake discards the performance. Download or share first.

## Production

1. Choose an encoder using the browser's actual video and audio capabilities. Prefer H.264 and AAC in MP4, then VP8 and Opus in WebM. Start touch and constrained devices at 720p30. Check preview cost before defaulting to 1080p on desktops.
2. Release capture devices before rendering. Use the decoded microphone clock when available. Combine interpolated poses with short-window speech energy and spectral cues. Missing expressions are estimated. Voice mode affects the soundtrack separately from mouth motion. Natural keeps the cleaned microphone sound. Studio (default) and Broadcast use different EQ and compression settings, adjust sibilance and quiet tails, and reduce isolated high sounds in pauses. The detector can mistake a short, high-pitched utterance for noise. Compare with Natural when a word sounds missing.
3. Generate frames sequentially and await encoder backpressure. Request a screen wake lock where available. Keep the tab visible. Try 720p30 if the higher preset fails. A cancelled render keeps the performance available in memory.
4. Use Preview voice to listen to the selected time range with the current mode, even if the final video will be muted. Change the presenter, aspect ratio, voice mode or quality and choose Render again. Apply trims and mute to the new render. Share video appears when the browser accepts the generated file for native sharing.

Without suitable encoders, record the live mushroom canvas instead. Motion repair depends on conversion support. Trimming without VideoEncoder plays the selection through a local recorder at normal speed. Keep the tab active for this step. This path uses simplified live EQ and compression. Select the voice mode and presenter before recording.

## Verification

Run these from the repository root with Chrome and playwright-core available.

- `node --test tests/*.test.js tests/*.test.mjs tools/test-seo.mjs`
- `node tools/test-brief-video.mjs --studio --mobile` checks direct entry, touch shortcuts, queue ordering, prompter scrolling and playback controls, preferences, close protection and the inspector.
- `node tools/test-brief-video.mjs --tablet` exercises a tablet-sized touch viewport.\n- `node tools/test-brief-video.mjs --mobile --stall` uses a touch viewport, synthetic devices and a blocked UI thread.
- `node tools/test-brief-video.mjs --legacy` removes VideoEncoder to exercise compatibility recording and trimming.
- `node tools/test-brief-video.mjs --minute` checks the capture limit separately from rendering time.

## Physical device plan

Test iPhone and iPad Safari, Android Chrome and a lower-memory Android device over HTTPS. Record the selected format, time to render, battery impact and any tab reloads for a full minute. Verify playback in the native photos app after sharing. Compare a quiet sentence with enhancement on and off. Check lip closure, blinks, a fast head turn, camera denial, mic denial, rotation, switching tabs and cancelling a render. Confirm a second render can finish after cancellation.

Future experiments should measure local captioning, phoneme recognition and stronger speech restoration separately on these devices before shipping additional model downloads.
