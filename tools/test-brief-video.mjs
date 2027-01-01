// Run from the repository root with Chrome and playwright-core installed.
// Pass --minute to exercise the real recording limit. Only fake devices are used.
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(25_000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.hostname !== "mushroom.test") return route.abort();
    if (url.pathname === "/") return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><link rel="stylesheet" href="/assets/css/share-studio.css"><body>',
    });
    const path = "." + url.pathname;
    return existsSync(path) ? route.fulfill({ path }) : route.fulfill({ status: 404 });
  });
  await page.goto("https://mushroom.test/");
  await page.evaluate(async () => {
    window.tracks = [];
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async options => {
      if (window.deny) throw new Error("Permission denied");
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
  const state = async expected => {
    await page.waitForFunction(v => [v, "error"].includes(document.querySelector(".msh-video").dataset.state),
      expected, { timeout: expected === "done" ? 70_000 : 25_000 });
    assert.equal(await page.locator(".msh-video").getAttribute("data-state"), expected,
      await page.locator(".msh-video [role=status]").innerText());
  };
  const devicesOff = () => page.evaluate(() => window.tracks.every(t => t.readyState === "ended"));
  await click("Make Video");
  await state("ready");
  assert.equal(await page.getByLabel("Presenter").inputValue(), "both");
  assert.equal(await page.getByLabel("3D mushroom").inputValue(), "arena");
  assert.equal(await page.evaluate(() => window.tracks.length), 2);
  await click("Record");
  const start = Date.now();
  const minute = process.argv.includes("--minute");
  if (!minute) {
    await page.waitForTimeout(2500);
    await click("Stop");
  }
  await state("done");
  if (minute) assert(Math.abs(Date.now() - start - 60_000) < 3000);
  assert(await devicesOff());
  const download = page.waitForEvent("download");
  await page.getByText("Download video").click();
  assert.equal(await (await download).failure(), null);
  await page.locator("video").evaluate(v => v.play());
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v.currentTime > 0 && v.videoWidth === 1200 && v.videoHeight === 630 && v.webkitAudioDecodedByteCount > 0;
  });
  await page.evaluate(() => { window.deny = true; });
  await click("Retake");
  await state("error");
  await page.getByLabel("Presenter").selectOption("avatar");
  await page.getByLabel("Microphone").uncheck();
  await state("ready");
  for (const name of ["arena", "pip", "bramble"]) {
    await page.getByLabel("3D mushroom").selectOption(name);
    await page.waitForTimeout(500);
    await state("ready");
    if (process.env.PREVIEW_DIR) await page.locator(".msh-share-canvas-frame").screenshot({
      path: process.env.PREVIEW_DIR + "/" + name + ".png",
    });
  }
  await click("Record");
  await page.waitForTimeout(1200);
  await click("Stop");
  await state("done");
  await click("Back to card");
  await page.evaluate(() => { window.deny = false; });
  await click("Make Video");
  await state("ready");
  await page.getByLabel("Presenter").selectOption("camera");
  await state("ready");
  assert(await page.getByLabel("3D mushroom").isHidden());
  await page.evaluate(() => window.studio.closeShareStudio());
  assert(await devicesOff());
  assert.deepEqual(errors, []);
  console.log("Share Brief video recording passed", minute ? "(60-second auto-stop)" : "(manual stop)");
} finally {
  await browser.close();
}
