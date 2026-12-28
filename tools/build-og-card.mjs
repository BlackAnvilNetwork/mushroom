#!/usr/bin/env node
// Renders the static 1200x630 Open Graph / X card at assets/img/og-mushroom.png
// from tools/og-card/card.html and the hand-drawn frame, crest, divider, and pills.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = join(root, "tools", "og-card", "card.html");
const out = join(root, "assets", "img", "og-mushroom.png");
const chrome = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].find((bin) => {
  const probe = spawnSync("which", [bin], { encoding: "utf8" });
  return probe.status === 0;
});
if (!chrome) {
  console.error("No Chrome/Chromium binary found to render the OG card.");
  process.exit(1);
}
const dir = mkdtempSync(join(tmpdir(), "og-card-"));
const shot = join(dir, "card2x.png");
const rendered = spawnSync(chrome, [
  "--headless",
  "--disable-gpu",
  "--hide-scrollbars",
  "--force-device-scale-factor=2",
  "--window-size=1200,630",
  `--screenshot=${shot}`,
  pathToFileURL(html).href,
], { encoding: "utf8" });
if (rendered.status !== 0 || !existsSync(shot)) {
  console.error(rendered.stderr || "Chrome did not write a screenshot.");
  rmSync(dir, { recursive: true, force: true });
  process.exit(1);
}
const py = `
from PIL import Image
im = Image.open(${JSON.stringify(shot)}).convert("RGB")
if im.size != (2400, 1260):
    raise SystemExit(f"unexpected render size {im.size}")
im.resize((1200, 630), Image.LANCZOS).save(${JSON.stringify(out)}, optimize=True, compress_level=9)
`;
const scaled = spawnSync("python3", ["-c", py], { encoding: "utf8" });
rmSync(dir, { recursive: true, force: true });
if (scaled.status !== 0) {
  console.error(scaled.stderr || "Failed to scale OG card.");
  process.exit(1);
}
console.log(`Wrote ${out}`);
