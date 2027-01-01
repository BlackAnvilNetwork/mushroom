// Run from the repository root with Chrome and playwright-core installed.
// Pass --minute to exercise the real recording limit. Only fake devices are used.
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { existsSync, statSync, createReadStream } from "node:fs";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
// AudioWorklet fetches bypass Playwright page routing. Serve only test assets on loopback.
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/") {
    res.setHeader("Content-Type", "text/html");
    return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/css/bundle.min.css"><body>');
  }
  if (!/^\/(assets|data)\/[\w./-]+$/.test(path) || path.includes("..") || !existsSync("." + path) || !statSync("." + path).isFile()) {
    res.writeHead(404);
    return res.end();
  }
  const types = { js: "text/javascript", mjs: "text/javascript", css: "text/css", wasm: "application/wasm", json: "application/json", webp: "image/webp", png: "image/png" };
  res.setHeader("Content-Type", types[path.split(".").pop()] || "application/octet-stream");
  createReadStream("." + path).pipe(res);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
try {
  const tablet = process.argv.includes("--tablet");
  const mobile = process.argv.includes("--mobile");
  const legacy = process.argv.includes("--legacy");
  const page = await browser.newPage(tablet ? { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true } : mobile ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {});
  if (legacy) await page.addInitScript(() => { window.VideoEncoder = undefined; });
  page.setDefaultTimeout(25_000);
  const errors = [];
  const masks = [];
  page.on("request", req => { if (req.url().endsWith("selfie.tflite")) masks.push(req.url()); });
  page.on("console", m => { if (m.type() === "error") console.error(m.text().slice(0, 160)); });
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await page.goto(origin);
  await page.evaluate(async () => {
    window.tracks = [];
    window.cameraRecorded = false;
    window.capturedVideo = false;
    const Recorder = window.MediaRecorder;
    window.MediaRecorder = class extends Recorder {
      constructor(stream, options) {
        super(stream, options);
        if (stream.getVideoTracks().length) window.capturedVideo = true;
        if (stream.getVideoTracks().some(track => window.tracks.includes(track))) window.cameraRecorded = true;
      }
    };
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async options => {
      if (window.deny || (window.noCamera && options.video) || (window.noMic && options.audio)) throw new Error("Permission denied");
      const stream = await capture(options);
      window.tracks.push(...stream.getTracks());
      return stream;
    };
    window.studio = await import("/assets/js/share-studio.js");
    await window.studio.openShareStudio({
      id: "abcdef123456", title: "The next frontier for satellite imaging",
      source: "Science", summary: "How new data changes what we see from orbit.",
      timestamp: new Date().toISOString(),
    });
  });
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const tab = name => page.getByRole("tab", { name, exact: true }).click();
  const snap = async view => {
    if (process.env.PREVIEW_DIR) await page.screenshot({ path: process.env.PREVIEW_DIR + "/" +
      (tablet ? "tablet" : mobile ? "mobile" : "desktop") + "-" + view + ".png" });
  };
  const state = async expected => {
    await page.waitForFunction(v => [v, "error"].includes(document.querySelector(".msh-video").dataset.state),
      expected, { timeout: expected === "done" ? 300_000 : 25_000 });
    assert.equal(await page.locator(".msh-video").getAttribute("data-state"), expected,
      await page.locator(".msh-video [role=status]").innerText());
  };
  const devicesOff = () => page.evaluate(() => window.tracks.every(t => t.readyState === "ended"));
  if (process.argv.includes("--studio")) {
    await page.evaluate(async () => {
      window.studio.closeShareStudio();
      const main = document.createElement("main");
      main.id = "main";
      document.body.append(main);
      for (const title of ["First story", "Second story", "Third story"]) {
        const card = document.createElement("article");
        card.className = "card v3-exp-card";
        card.onclick = () => { window.unwantedClick = true; };
        const story = { title, id: title, source: "Science", summary: "New data from orbit.", timestamp: new Date().toISOString() };
        card.append(title, window.studio.createShareButton(story));
        main.append(card);
      }
    });
    await click("Add to recording queue · Second story");
    await click("Add to recording queue · Third story");
    assert.equal(await page.evaluate(() => window.tracks.length), 0);
    await click("Make video · First story");
    await state("ready");
    assert.equal(await page.evaluate(() => window.unwantedClick), undefined);
    assert.equal(await page.locator(".msh-share-compose-col:visible").count(), 0);
    assert.equal(await page.getByLabel("Export quality").isVisible(), false);
    if (mobile) {
      const preview = page.locator(".msh-studio canvas");
      await preview.tap();
      assert.equal(await page.getByLabel("Video layout").inputValue(), "square");
      const touch = { pointerId: 7, pointerType: "touch", isPrimary: true, clientY: 100 };
      await preview.dispatchEvent("pointerdown", { ...touch, clientX: 210 });
      await preview.dispatchEvent("pointerup", { ...touch, clientX: 100 });
      assert.equal(await page.getByLabel("3D mushroom").inputValue(), "pip");
    }
    await tab("Queue");
    await click("Move up · Third story");
    await snap("queue");
    await click("Move down · Third story");
    await page.locator(".msh-queue-view").getByRole("button", { name: "Remove from recording queue · Third story" }).click();
    await tab("Script");
    const script = page.getByLabel("Teleprompter script");
    assert.match(await script.inputValue(), /New data from orbit/);
    await script.fill("Imagine watching the changes in a forest from orbit. How do we know what the satellite is seeing? " +
      "Start with the light bouncing off the trees. Healthy leaves reflect light differently from dry leaves. " +
      "Now compare images of the same stretch of forest over time. A shift in those patterns could tell us where to look more closely. " +
      "What would you look for in your own neighborhood? This script must stay private.");
    await tab("Setup");
    await click("Bramble");
    await page.getByLabel("Voice mode").selectOption("broadcast");
    await page.getByLabel("Video layout").selectOption("square");
    await page.getByLabel("Microphone").uncheck();
    await tab("Script");
    await click("Record");
    page.once("dialog", d => d.dismiss());
    await page.keyboard.press("Escape");
    await state("recording");
    await page.waitForTimeout(1300);
    await click("Pause scrolling");
    const offset = await script.evaluate(node => node.scrollTop);
    await page.waitForTimeout(120);
    assert.equal(await script.evaluate(node => node.scrollTop), offset);
    await click("Restart script");
    await snap("script");
    if (await page.getByText("Resume scrolling").isVisible()) await click("Resume scrolling");
    await page.waitForTimeout(500);
    assert(await script.evaluate(node => node.scrollTop > 0));
    await click("Stop");
    await state("done");
    await page.getByLabel("Trim start").waitFor();
    page.once("dialog", d => d.accept());
    await click("Next story →");
    await page.getByRole("heading", { name: "Second story" }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll(".msh-video").length === 1);
    await state("ready");
    assert.equal(await page.getByLabel("3D mushroom").inputValue(), "bramble");
    assert.equal(await page.getByLabel("Voice mode").inputValue(), "broadcast");
    assert.equal(await page.getByLabel("Video layout").inputValue(), "square");
    assert.equal(await page.getByLabel("Microphone").isChecked(), false);
    assert(!await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes("must stay private")));
    await page.keyboard.press("Escape");
    await page.locator(".msh-studio").waitFor({ state: "detached" });
    assert(await devicesOff());
    await page.evaluate(async () => {
      const { openSignalInInspector } = await import("/assets/js/inspector-drawer.js");
      openSignalInInspector({ id: "inspector", title: "Inside the drawer", source: "Science",
        url: "https://example.org/", summary: "A sample story", timestamp: new Date().toISOString() });
    });
    if (process.env.PREVIEW_DIR) await page.screenshot({ path: process.env.PREVIEW_DIR + "/drawer.png" });
    await click("Make video · Inside the drawer");
    await state("ready");
    await page.keyboard.press("Escape");
    await page.locator(".msh-studio").waitFor({ state: "detached" });
    assert(await page.getByText("Share Brief", { exact: true }).isVisible());
    assert(await devicesOff());
    assert.deepEqual(errors, []);
    console.log("Studio entry, teleprompter, queue, settings and cleanup passed");
  } else {
    await click("Make Video");
    await state("ready");
    assert.equal(await page.getByLabel("Show webcam").count(), 0);
    assert.match(await page.locator(".msh-video [role=status]").innerText(), /Face tracking/);
    assert.match(await page.locator(".msh-video [role=status]").innerText(), /noise reduction/);
    assert.equal(await page.getByLabel("3D mushroom").inputValue(), "arena");
    assert.equal(await page.evaluate(() => window.tracks.length), 2);
    const mode = page.getByLabel("Voice mode");
    assert.equal(await mode.inputValue(), "studio");
    await mode.selectOption("natural");
    await page.getByLabel("Microphone").uncheck();
    assert(await mode.isDisabled());
    await page.getByLabel("Microphone").check();
    await mode.selectOption("studio");
    await page.waitForTimeout(300);
    await snap("studio");
    if (!legacy) {
      if (mobile) assert.equal(await page.getByLabel("Video layout").inputValue(), "portrait");
      await page.getByLabel("Video layout").selectOption("landscape");
      await page.getByText("Advanced settings").click();
      await page.getByLabel("Export quality").selectOption("72030");
      await page.getByText("Advanced settings").click();
    }
    await click("Record");
    const stalled = process.argv.includes("--stall");
    assert.equal(await mode.inputValue(), "studio");
    assert(await page.getByLabel("Voice mode").isDisabled());
    const start = Date.now();
    const minute = process.argv.includes("--minute");
    if (!minute) {
      if (stalled) {
        await page.waitForTimeout(950);
        await page.evaluate(() => {
          const end = performance.now() + 1650;
          while (performance.now() < end) { /* simulate a blocked UI */ }
        });
      }
      await page.waitForTimeout(stalled ? 1300 : 2500);
      await click("Stop");
    }
    if (minute) {
      await page.waitForFunction(() => document.querySelector(".msh-video").dataset.state !== "recording", null, { timeout: 65000 });
      assert(Math.abs(Date.now() - start - 60_000) < 3000);
    }
    await state("done");
    assert(await devicesOff());
    await page.getByLabel("Trim start").waitFor();
    await page.waitForFunction(() => document.querySelector("video").readyState >= 2);
    await page.waitForTimeout(500);
    await snap("edit");
    if (stalled) {
      const result = await page.getByText("Download video").evaluate(async link => {
        const lib = await import("/assets/vendor/mediabunny/mediabunny.min.mjs");
        const input = new lib.Input({ formats: lib.ALL_FORMATS, source: new lib.BlobSource(await (await fetch(link.href)).blob()) });
        const video = await input.getPrimaryVideoTrack();
        const times = [];
        for await (const p of new lib.EncodedPacketSink(video).packets()) times.push(p.timestamp);
        times.sort((a, b) => a - b);
        const gap = Math.max(...times.slice(1).map((t, i) => t - times[i]));
        const frames = new Set();
        const sink = new lib.CanvasSink(video);
        for await (const { canvas } of sink.canvases(1.2, 2.3)) frames.add(canvas.toDataURL());
        const audioEnd = await (await input.getPrimaryAudioTrack()).computeDuration();
        input.dispose();
        return { gap, frames: frames.size, audioEnd, videoEnd: times.at(-1) };
      });
      console.log("Stall recovery", result);
      assert(result.gap < .18 && result.frames >= 20);
      assert(result.audioEnd > 3.5 && Math.abs(result.audioEnd - result.videoEnd) < .2);
    }
    assert.equal(await page.evaluate(() => window.capturedVideo), legacy);
    const download = page.waitForEvent("download");
    await page.getByText("Download video").click();
    assert.equal(await (await download).failure(), null);
    await page.locator("video").evaluate(v => v.play());
    await page.waitForFunction(() => {
      const v = document.querySelector("video");
      return v.currentTime > 0 && [1200, 1280].includes(v.videoWidth) && [630, 720].includes(v.videoHeight) && v.webkitAudioDecodedByteCount > 0;
    });
    const range = async (name, seconds) => page.getByLabel(name).evaluate((e, value) => {
      e.value = value;
      e.dispatchEvent(new Event("input", { bubbles: true }));
    }, seconds);
    await range("Trim start", .4);
    await range("Trim end", 1.8);
    if (process.env.PREVIEW_DIR) await page.locator(".msh-share-preview-col").screenshot({
      path: process.env.PREVIEW_DIR + "/editor.png",
    });
    await click("Play selection");
    await page.waitForFunction(() => document.querySelector("video").currentTime > .6);
    const checkExport = async muted => {
      await click("Apply edits");
      await page.getByText("Download video").waitFor();
      const metadata = await page.getByText("Download video").evaluate(async link => {
        const { Input, BlobSource, ALL_FORMATS } = await import("/assets/vendor/mediabunny/mediabunny.min.mjs");
        const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(await (await fetch(link.href)).blob()) });
        const data = [await input.computeDuration(), !!(await input.getPrimaryAudioTrack()), !!(await input.getPrimaryVideoTrack())];
        input.dispose();
        return data;
      });
      console.log("Export duration, audio, video", metadata);
      assert(Math.abs(metadata[0] - 1.4) < .16);
      assert.equal(metadata[1], !muted);
      assert(metadata[2]);
    };
    await checkExport(false);
    await page.getByLabel("Mute video").check();
    await checkExport(true);
    await click("Reset edits");
    assert.equal(await page.getByLabel("Trim start").inputValue(), "0");
    if (!legacy) {
      await click("Trim quiet ends");
      await tab("Setup");
      await page.getByLabel("Video layout").selectOption("portrait");
      await click("Pip");
      assert(await page.getByText("Download video").isHidden());
      await mode.selectOption("broadcast");
      await click("Preview voice");
      await page.getByRole("button", { name: "Stop preview" }).waitFor();
      assert(await page.getByText("Download video").isHidden());
      await mode.selectOption("natural");
      await click("Preview voice");
      await click("Stop preview");
      await mode.selectOption("broadcast");
      await click("Render again");
      await click("Cancel render");
      await state("done");
      await click("Render again");
      await state("done");
      await page.getByLabel("Trim start").waitFor();
      await page.waitForFunction(() => document.querySelector("video").videoHeight === 1280);
      assert(await devicesOff());
      if (mobile) assert(await page.locator(".msh-video").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.PREVIEW_DIR) await page.locator(".msh-share-canvas-frame").screenshot({
        path: process.env.PREVIEW_DIR + "/portrait.png",
      });
    }
    await page.evaluate(() => { window.noCamera = true; });
    page.once("dialog", d => d.accept());
    await click("Retake");
    await state("ready");
    assert.equal(await page.getByLabel("Show webcam").count(), 0);
    assert(await page.getByLabel("Microphone").isChecked());
    for (const name of ["arena", "pip", "bramble"]) {
      await click({ arena: "Ranger", pip: "Pip", bramble: "Bramble" }[name]);
      await page.waitForTimeout(500);
      await state("ready");
      if (process.env.PREVIEW_DIR) await page.locator(".msh-share-canvas-frame").screenshot({
        path: process.env.PREVIEW_DIR + "/" + name + ".png",
      });
    }
    await click("Record");
    await page.waitForTimeout(1400);
    await click("Stop");
    await state("done");
    await page.getByLabel("Trim start").waitFor();
    await page.evaluate(() => { window.deny = true; });
    page.once("dialog", d => d.accept());
    await click("Retake");
    await page.getByRole("button", { name: "Make Video", exact: true }).waitFor();
    assert(await devicesOff());
    await page.evaluate(() => { window.noCamera = window.deny = false; window.noMic = true; });
    await click("Make Video");
    await state("ready");
    assert(await page.getByLabel("Microphone").isHidden());
    assert(await page.getByLabel("Voice mode").isHidden());
    assert.equal(await page.getByLabel("Show webcam").count(), 0);
    assert(await page.getByRole("group", { name: "Presenter" }).isVisible());
    if (!legacy) {
      await page.getByLabel("Video layout").selectOption("square");
      await page.getByText("Advanced settings").click();
      await page.getByLabel("Export quality").selectOption("108060");
      await click("Record");
      await page.waitForTimeout(900);
      await click("Stop");
      await state("done");
      await page.getByLabel("Trim start").waitFor();
      await page.waitForFunction(() => document.querySelector("video").videoHeight === 1080);
      assert(await page.getByLabel("Mute video").count() === 0);
      const rate = await page.getByText("Download video").evaluate(async link => {
        const lib = await import("/assets/vendor/mediabunny/mediabunny.min.mjs");
        const input = new lib.Input({ formats: lib.ALL_FORMATS, source: new lib.BlobSource(await (await fetch(link.href)).blob()) });
        const stats = await (await input.getPrimaryVideoTrack()).computePacketStats();
        input.dispose();
        return stats.averagePacketRate;
      });
      assert(Math.abs(rate - 60) < 2);
    }
    await page.evaluate(() => window.studio.closeShareStudio());
    assert(await devicesOff());
    assert.equal(await page.evaluate(() => window.cameraRecorded), false);
    assert.deepEqual(masks, []);
    assert.deepEqual(errors, []);
    console.log("Share Brief recording, editing and device fallbacks passed");
  }
} finally {
  server.close();
  await browser.close();
}
