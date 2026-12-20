#!/usr/bin/env node
/**
 * Art-direction turnaround capture for the 3D Mushroom archetypes.
 *
 *   node tools/capture-art-direction-turnarounds.mjs [--archetype=paladinChampion|rangerHero|arcaneSage|all]
 *        [--url=http://127.0.0.1:PORT/ribbon-rig-stage.html] [--out=/workspace/mushroom-ribbon-3d-shots/art-direction]
 *        [--size=1024] [--mount-mage=auto|always|never] [--stage=ribbon-rig-stage.html]
 *
 * For each archetype captures Front / Side / Rear / 3-4 views, a labelled 2x2 turnaround
 * sheet, and a face/cap/gills close-up; then a combined close-up grid. Uses the existing
 * `ribbon-rig-stage.html` when present; otherwise serves an in-memory standalone page that
 * mounts the same `assets/js/ribbon-rig-stage.js` stage (the Observatory's live stage).
 * Asserts 0 console.error / pageerror / WebGL errors.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ALL_ARCHETYPES = ["paladinChampion", "rangerHero", "arcaneSage"];
const LABELS = { paladinChampion: "Mushroom Knight (paladinChampion)", rangerHero: "Forest Ranger (rangerHero)", arcaneSage: "Purple Arcane Mage (arcaneSage)" };
const SHORT = { paladinChampion: "Mushroom Knight", rangerHero: "Forest Ranger", arcaneSage: "Purple Arcane Mage" };

function parseArgs(argv) {
  const opts = { archetype: "all", url: null, out: "/workspace/mushroom-ribbon-3d-shots/art-direction", size: 1024, mountMage: "auto", stage: "ribbon-rig-stage.html", help: false };
  for (const a of argv) {
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a.startsWith("--archetype=")) opts.archetype = a.slice(12);
    else if (a.startsWith("--url=")) opts.url = a.slice(6);
    else if (a.startsWith("--out=")) opts.out = a.slice(6);
    else if (a.startsWith("--size=")) opts.size = Math.max(512, parseInt(a.slice(7), 10) || 1024);
    else if (a.startsWith("--mount-mage=")) opts.mountMage = a.slice(13);
    else if (a.startsWith("--stage=")) opts.stage = a.slice(8);
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

const HELP = `capture-art-direction-turnarounds.mjs
  --archetype=all|paladinChampion|rangerHero|arcaneSage   (default all)
  --url=<url>            use an already-running server instead of starting one
  --stage=<file>         stage html relative to repo root (default ribbon-rig-stage.html)
  --out=<dir>            output dir (default /workspace/mushroom-ribbon-3d-shots/art-direction)
  --size=<px>            per-view capture size (default 1024)
  --mount-mage=auto|always|never   mount archetypes/mage-gear.js for arcaneSage (default auto:
                         only if the stage itself has not mounted mage gear)
`;

async function loadPlaywright() {
  for (const c of ["playwright", "playwright-core"]) {
    try {
      return await import(c);
    } catch {
      /* try next */
    }
  }
  for (const p of ["/node_modules/playwright-core/index.mjs", "/workspace/mushroom/node_modules/playwright-core/index.mjs", "/usr/local/lib/pnpm/5/node_modules/playwright-core/index.mjs"]) {
    if (fs.existsSync(p)) return await import(pathToFileURL(p).href);
  }
  try {
    const req = createRequire(path.join(ROOT, "package.json"));
    return await import(pathToFileURL(req.resolve("playwright-core")).href);
  } catch {
    /* ignore */
  }
  throw new Error("Playwright not found (playwright / playwright-core).");
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const FALLBACK_STAGE_HTML = `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ribbon Rig Stage (standalone art-direction capture)</title>
<link rel="stylesheet" href="/assets/css/design-system.css">
<link rel="stylesheet" href="/assets/css/app.css">
<link rel="stylesheet" href="/assets/css/v2-cockpit.css">
<link rel="stylesheet" href="/assets/css/visual-intelligence.css">
<style>html,body{margin:0;background:#0b1410}#stage-root{max-width:1500px;margin:0 auto;padding:12px}</style>
</head>
<body>
<div id="stage-root"></div>
<script type="module">
import { renderRibbonRigStageSection } from "/assets/js/ribbon-rig-stage.js";
document.getElementById("stage-root").append(renderRibbonRigStageSection());
window.__standaloneStage = true;
</script>
</body>
</html>`;

function startStaticServer(stageFile) {
  const stageExists = fs.existsSync(path.join(ROOT, stageFile));
  const server = http.createServer((req, res) => {
    try {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if ((urlPath === `/${stageFile}` || urlPath === "/__stage") && !stageExists) {
        res.writeHead(200, { "content-type": MIME[".html"] });
        res.end(FALLBACK_STAGE_HTML);
        return;
      }
      const rel = urlPath === "/" ? "/index.html" : urlPath;
      const file = path.normalize(path.join(ROOT, rel));
      if (!file.startsWith(ROOT)) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end("not found");
          return;
        }
        res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
        res.end(data);
      });
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, stageExists }));
  });
}

const WEBGL_RE = /webgl|shader|glsl|framebuffer|context lost|too many errors|INVALID_(OPERATION|VALUE|ENUM)/i;

async function launchBrowser(pw) {
  const opts = {
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"],
  };
  if (fs.existsSync("/usr/bin/google-chrome")) opts.executablePath = "/usr/bin/google-chrome";
  return pw.chromium.launch(opts);
}

async function settle(page, frames = 45) {
  await page.evaluate(async (n) => {
    const s = window.__ribbonStage;
    for (let i = 0; i < n; i++) {
      s.step?.(1 / 60);
      await new Promise((r) => requestAnimationFrame(r));
    }
  }, frames);
}

async function waitForStage(page) {
  await page.waitForFunction(() => window.__ribbonStage && window.__ribbonStage.primary && document.querySelector("canvas"), null, { timeout: 45000 });
  await page.evaluate(() => {
    window.__ribbonStage.setTurntable?.(false);
    window.__ribbonStage.primary.animator?.setAnimation?.("idle");
  });
  await settle(page, 40);
}

async function applyArchetype(page, archetype, mountMage) {
  return page.evaluate(
    async ({ archetype, mountMage }) => {
      const s = window.__ribbonStage;
      const eq = s.primary.equipment;
      const rig = s.primary.rig;
      if (window.__mageGear) {
        window.__mageGear.detach(rig);
        window.__mageGear = null;
      }
      s.setInstanceCount?.(1);
      eq.equipPreset(archetype);
      for (const m of rig.anatomicalMeshes || []) if (typeof m.name === "string" && m.name.startsWith("cap-")) m.visible = true;
      let mounted = false;
      if (archetype === "arcaneSage" && mountMage !== "never") {
        let already = false;
        rig.root.traverse((o) => {
          if (o.userData && (o.userData.mageGear || o.userData.archetype === "arcaneSage")) already = true;
        });
        if (mountMage === "always" || !already) {
          const Mage = await import("/assets/js/ribbon-engine/archetypes/mage-gear.js");
          const gear = Mage.buildMageGear(s.primary.materialLibrary || {});
          eq.unequipAll();
          const res = gear.attachToRig(rig, { hideBaseCap: true });
          if (res.missing.length) throw new Error(`mage gear missing sockets: ${res.missing.join(", ")}`);
          window.__mageGear = gear;
          mounted = true;
        }
      }
      s.fitCamera?.(true);
      return { mounted, equipped: eq.getEquippedIds() };
    },
    { archetype, mountMage },
  );
}

async function setView(page, preset) {
  await page.evaluate((p) => window.__ribbonStage.setCameraPreset(p, true), preset);
  await settle(page);
}

async function focusHeadCloseup(page) {
  await page.evaluate(() => {
    const s = window.__ribbonStage;
    const rig = s.primary.rig;
    rig.root.updateMatrixWorld(true);
    const e = rig.joints.head.matrixWorld.elements;
    s.setCameraFocus(e[12], e[13] + 0.2, e[14], 2.05, 0.42, -0.26);
  });
  await settle(page);
}

/**
 * Hide every DOM element that is not the stage canvas or one of its ancestors
 * (controls panel, HUD readouts, labels, legends...) so nothing can bleed into the capture.
 */
async function hideStageChrome(page) {
  const hidden = await page.evaluate(() => {
    const canvas = document.querySelector("canvas.rr-canvas") || document.querySelector("canvas");
    if (!canvas) return 0;
    const keep = new Set();
    for (let n = canvas; n; n = n.parentElement) keep.add(n);
    let count = 0;
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      if (keep.has(el) || el.contains(canvas)) continue;
      if (el.tagName === "SCRIPT" || el.tagName === "STYLE" || el.tagName === "LINK") continue;
      el.style.setProperty("display", "none", "important");
      el.style.setProperty("visibility", "hidden", "important");
      count++;
    }
    for (const el of keep) {
      if (el === document.body || el === document.documentElement) continue;
      el.style.setProperty("background", "transparent", "important");
      el.style.setProperty("border", "none", "important");
      el.style.setProperty("box-shadow", "none", "important");
    }
    document.documentElement.style.setProperty("background", "#1c1d21", "important");
    document.body.style.setProperty("background", "#1c1d21", "important");
    window.dispatchEvent(new Event("resize"));
    return count;
  });
  await settle(page, 10);
  return hidden;
}

/** Capture the stage canvas, composited over an opaque dark charcoal studio backdrop (canvas is alpha:true). */
async function snapCanvas(page, canvasLocator, file) {
  const buf = await canvasLocator.screenshot();
  const dataUrl = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d");
    const bg = ctx.createRadialGradient(c.width * 0.5, c.height * 0.42, c.width * 0.05, c.width * 0.5, c.height * 0.5, c.width * 0.75);
    bg.addColorStop(0, "#3a3b42");
    bg.addColorStop(0.55, "#26272c");
    bg.addColorStop(1, "#16171a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0);
    return c.toDataURL("image/png");
  }, `data:image/png;base64,${buf.toString("base64")}`);
  if (file) saveDataUrl(dataUrl, file);
  return dataUrl;
}

async function composeSheet(page, title, tiles, cols, tileSize) {
  return page.evaluate(
    async ({ title, tiles, cols, tileSize }) => {
      const rows = Math.ceil(tiles.length / cols);
      const header = 84;
      const labelH = 52;
      const pad = 16;
      const c = document.createElement("canvas");
      c.width = cols * tileSize + (cols + 1) * pad;
      c.height = header + rows * (tileSize + labelH) + (rows + 1) * pad;
      const ctx = c.getContext("2d");
      const bg = ctx.createLinearGradient(0, 0, 0, c.height);
      bg.addColorStop(0, "#232428");
      bg.addColorStop(1, "#15161a");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = "#f3ead6";
      ctx.font = "bold 40px system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(title, pad + 8, header / 2 + 6);
      for (let i = 0; i < tiles.length; i++) {
        const t = tiles[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = pad + col * (tileSize + pad);
        const y = header + pad + row * (tileSize + labelH + pad);
        const img = new Image();
        img.src = t.dataUrl;
        await img.decode();
        ctx.drawImage(img, x, y, tileSize, tileSize);
        ctx.strokeStyle = "rgba(201, 150, 59, 0.55)";
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, tileSize - 3, tileSize - 3);
        ctx.fillStyle = "#e9c97a";
        ctx.font = "bold 28px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(t.label, x + tileSize / 2, y + tileSize + labelH / 2, tileSize - 12);
        ctx.textAlign = "left";
      }
      return c.toDataURL("image/png");
    },
    { title, tiles, cols, tileSize },
  );
}

function saveDataUrl(dataUrl, file) {
  fs.writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  const archetypes = opts.archetype === "all" ? ALL_ARCHETYPES : opts.archetype.split(",").map((s) => s.trim()).filter(Boolean);
  for (const a of archetypes) if (!ALL_ARCHETYPES.includes(a)) throw new Error(`Unknown archetype '${a}'. Use one of: ${ALL_ARCHETYPES.join(", ")}`);
  fs.mkdirSync(opts.out, { recursive: true });

  const errors = [];
  const warnings = [];
  let serverInfo = null;
  let browser = null;
  const written = [];
  try {
    let baseUrl = opts.url;
    let stageNote = "external url";
    if (!baseUrl) {
      serverInfo = await startStaticServer(opts.stage);
      baseUrl = `http://127.0.0.1:${serverInfo.port}/${opts.stage}`;
      stageNote = serverInfo.stageExists ? `${opts.stage} (on disk)` : `${opts.stage} not found -> in-memory standalone stage using assets/js/ribbon-rig-stage.js`;
    }
    console.log(`[turnarounds] stage: ${stageNote}`);
    console.log(`[turnarounds] url:   ${baseUrl}`);

    const pw = await loadPlaywright();
    browser = await launchBrowser(pw);
    const context = await browser.newContext({ viewport: { width: opts.size + 560, height: opts.size + 200 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on("console", (msg) => {
      const text = msg.text();
      if (msg.type() === "error") errors.push(`console.error: ${text}`);
      else if (msg.type() === "warning" && WEBGL_RE.test(text)) warnings.push(`console.warning: ${text}`);
    });
    page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
    page.on("crash", () => errors.push("page crash"));
    page.on("requestfailed", (req) => {
      const u = req.url();
      if (/\.(js|css|html|wasm)(\?|$)/.test(u)) errors.push(`requestfailed: ${u} ${req.failure()?.errorText || ""}`);
    });

    const resp = await page.goto(baseUrl, { waitUntil: "load", timeout: 60000 });
    if (!resp || !resp.ok()) errors.push(`stage HTTP status ${resp ? resp.status() : "none"} for ${baseUrl}`);
    await waitForStage(page);

    const glInfo = await page.evaluate(() => {
      const cv = document.querySelector("canvas.rr-canvas") || document.querySelector("canvas");
      const gl = cv && (cv.getContext("webgl2") || cv.getContext("webgl"));
      if (!gl) return { ok: false };
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      cv.addEventListener("webglcontextlost", () => console.error("WebGL context lost"));
      return { ok: true, renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
    });
    if (!glInfo.ok) errors.push("WebGL context unavailable on stage canvas");
    else console.log(`[turnarounds] WebGL renderer: ${glInfo.renderer}`);

    await page.evaluate((size) => {
      const host = document.querySelector(".rr-canvas-host") || document.querySelector("canvas")?.parentElement;
      if (host) {
        host.style.width = `${size}px`;
        host.style.height = `${size}px`;
        host.style.minHeight = `${size}px`;
        host.style.maxWidth = "none";
      }
      window.dispatchEvent(new Event("resize"));
    }, opts.size);
    await settle(page, 20);
    const hiddenChrome = await hideStageChrome(page);
    console.log("[turnarounds] hid " + hiddenChrome + " controls/HUD DOM element(s) before capture");

    const canvas = page.locator("canvas.rr-canvas").first();
    const views = [
      ["front", "front", "Front"],
      ["side", "side", "Side"],
      ["rear", "rear", "Rear"],
      ["threequarter", "threeQuarter", "3/4 View"],
    ];
    const closeups = [];

    for (const archetype of archetypes) {
      const st = await applyArchetype(page, archetype, opts.mountMage);
      console.log(`[turnarounds] ${archetype}: equipped=[${st.equipped.join(", ")}]${st.mounted ? " + mage-gear.js mounted" : ""}`);
      await settle(page, 30);
      const tiles = [];
      for (const [suffix, preset, label] of views) {
        await setView(page, preset);
        const file = path.join(opts.out, `${archetype}-${suffix}.png`);
        tiles.push({ label, dataUrl: await snapCanvas(page, canvas, file) });
        written.push(file);
      }
      const sheetFile = path.join(opts.out, `${archetype}-turnaround-sheet.png`);
      saveDataUrl(await composeSheet(page, `${LABELS[archetype]} — Turnaround`, tiles, 2, Math.min(opts.size, 768)), sheetFile);
      written.push(sheetFile);

      await focusHeadCloseup(page);
      const closeFile = path.join(opts.out, `${archetype}-closeup-head.png`);
      closeups.push({ label: `${SHORT[archetype]} — face / cap / gills`, dataUrl: await snapCanvas(page, canvas, closeFile) });
      written.push(closeFile);
    }

    if (closeups.length) {
      const gridFile = path.join(opts.out, "art-direction-closeup-grid.png");
      saveDataUrl(await composeSheet(page, "Art Direction — Face / Cap / Gills Close-ups", closeups, closeups.length > 1 ? Math.min(3, closeups.length) : 1, Math.min(opts.size, 768)), gridFile);
      written.push(gridFile);
    }

    const glErr = await page.evaluate(() => {
      const cv = document.querySelector("canvas.rr-canvas") || document.querySelector("canvas");
      const gl = cv && (cv.getContext("webgl2") || cv.getContext("webgl"));
      if (!gl) return -1;
      let n = 0;
      for (let i = 0; i < 8; i++) {
        if (gl.getError() === gl.NO_ERROR) break;
        n++;
      }
      return gl.isContextLost() ? n + 100 : n;
    });
    if (glErr !== 0) errors.push(`WebGL getError reported ${glErr} error(s) / context issue`);
  } catch (e) {
    errors.push(`fatal: ${e && e.stack ? e.stack : e}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (serverInfo) await new Promise((r) => serverInfo.server.close(r));
  }

  for (const w of warnings) console.warn(`[turnarounds] ${w}`);
  console.log(`[turnarounds] wrote ${written.length} file(s):`);
  for (const f of written) console.log(`  ${f}`);
  if (errors.length) {
    console.error(`[turnarounds] FAILED: ${errors.length} console/page/WebGL error(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    return 1;
  }
  console.log("[turnarounds] OK: 0 console/page/WebGL errors");
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
