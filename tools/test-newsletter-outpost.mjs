import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  HEADGEAR,
  GEAR,
  CREW,
  CLICK_REACTIONS,
  nextAccessory,
  pickClickReaction,
  isValidOutpostEmail,
  initNewsletterOutpost,
  canUsePocket3D,
  OUTPOST_LAYOUT,
  computeOutpostLayout,
  pickOutpostScene,
} from "../assets/js/newsletter-outpost.js";
import { validateEmail } from "../assets/js/kit-newsletter.js";
import * as THREE from "../assets/vendor/three.module.min.js";
import * as Pocket from "../assets/js/newsletter-outpost-3d.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const src = read("assets/js/newsletter-outpost.js");
const css = read("assets/css/newsletter-outpost.css");

test("outpost module is safe to import without a DOM", () => {
  assert.equal(initNewsletterOutpost(), null);
});

test("app boot lazy-loads the outpost after the Kit newsletter module", () => {
  const app = read("assets/js/app.js");
  assert.match(app, /initKitNewsletter\(\);\s*import\("\.\/newsletter-outpost\.js"\)\.catch/);
  assert.match(src, /requestIdleCallback/);
  assert.doesNotMatch(read("index.html"), /data-newsletter-trigger/);
});

test("outpost DOM exposes the envelope tab, live-edge panel, diorama and newsletter form", () => {
  for (const hook of [
    'id = "msh-outpost-tab"', 'panel.id = "msh-outpost-panel"', "msh-outpost-envelope", "msh-outpost-peek",
    "msh-outpost-slab", "msh-outpost-canvas", "Subscribe to Mushroom Newsletter", 'id="msh-outpost-email"',
    'name="email_address"', 'name="fields[first_name]"', "msh-outpost-honeypot", "msh-outpost-cta-art", ">Subscribe</span>",
  ]) assert.ok(src.includes(hook), hook);
  assert.match(src, /KIT_NEWSLETTER_CONFIG\.endpoint/);
  assert.match(src, /KIT_NEWSLETTER_CONFIG\.hostedUrl/);
});

test("submissions go through the Kit module, never a separate endpoint or secret", () => {
  assert.match(src, /import \{[^}]*subscribeToKit[^}]*\} from "\.\/kit-newsletter\.js";/s);
  assert.match(src, /await subscribeToKit\(input\)/);
  assert.doesNotMatch(src, /fetch\(/);
  assert.doesNotMatch(src, /api_key|api_secret|Authorization/i);
  assert.equal(isValidOutpostEmail("reader@example.com"), validateEmail("reader@example.com"));
  assert.equal(isValidOutpostEmail("not-an-email"), false);
});

test("existing Kit open hooks and triggers are routed to the outpost", () => {
  assert.match(src, /open: \(options = \{\}\) => openOutpost\(options\)/);
  assert.match(src, /\[data-newsletter-trigger\]/);
  assert.match(src, /mushroom:newsletter-open/);
  assert.match(src, /subscribe.*=== "1"/);
  assert.match(src, /#subscribe/);
  assert.match(src, /event\.key === "Escape"/);
});

test("crew has multiple accessory types for hats and gear", () => {
  assert.ok(HEADGEAR.length >= 4);
  assert.ok(GEAR.length >= 5);
  for (const id of ["postalcap", "goggles", "leafhood", "acornberet"]) assert.ok(HEADGEAR.some((h) => h.id === id), id);
  for (const id of ["satchel", "lantern", "scarf", "horn", "parcel"]) assert.ok(GEAR.some((g) => g.id === id), id);
  assert.equal(CREW.pip.name, "Pip");
  assert.equal(CREW.bramble.name, "Bramble");
  for (const item of [...HEADGEAR, ...GEAR]) {
    if (item.id === "letter") continue;
    assert.ok(existsSync(new URL("../assets/img/outpost/acc-" + item.id + ".webp", import.meta.url)), item.id);
  }
});

test("accessory cycling wraps around and recovers from unknown ids", () => {
  assert.equal(nextAccessory(HEADGEAR, "postalcap").id, "goggles");
  assert.equal(nextAccessory(HEADGEAR, HEADGEAR.at(-1).id).id, HEADGEAR[0].id);
  assert.equal(nextAccessory(GEAR, "missing").id, GEAR[0].id);
  assert.equal(nextAccessory(GEAR, GEAR[0].id, -1).id, GEAR.at(-1).id);
  assert.equal(nextAccessory([], "x"), null);
  let id = "postalcap";
  const seen = new Set();
  for (let i = 0; i < HEADGEAR.length; i++) { seen.add(id); id = nextAccessory(HEADGEAR, id).id; }
  assert.equal(seen.size, HEADGEAR.length);
  assert.equal(id, "postalcap");
});

test("click reactions cycle through laugh, horn, swap and victory", () => {
  assert.deepEqual([...CLICK_REACTIONS], ["laugh", "horn", "swap", "victory"]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(pickClickReaction), ["laugh", "horn", "swap", "victory", "laugh", "horn"]);
  assert.equal(pickClickReaction(undefined), "laugh");
});

test("engagement reactions are wired: hover peek, typing, CTA hover, invalid, success, click", () => {
  assert.match(src, /pointerenter", \(\) => d\.tab\.classList\.add\("is-peeking"\)/);
  assert.match(src, /d\.email\.addEventListener\("input"/);
  assert.match(src, /setMood\("curious", 0\)/);
  assert.match(src, /state\.headlightTarget = on \? 1 : 0\.55/);
  assert.match(src, /state\.bramble\.holdLetter = on \? 1 : 0/);
  assert.match(src, /setMood\("puzzled", 3\)/);
  assert.match(src, /state\.mode = "zip"/);
  assert.match(src, /state\.mode = "victory"/);
  assert.doesNotMatch(src, /drawAccessory\(|swapAccessories\(/);
  assert.ok(src.includes("tossLetter(5)"));
  assert.match(src, /d\.canvas\.addEventListener\("click", \(\) => reactToClick\(\)\)/);
  for (const mood of ["laugh", "celebrate", "puzzled", "curious", "wave"]) assert.ok(src.includes('"' + mood + '"'), mood);
});

test("animation pauses when closed and respects reduced motion", () => {
  assert.match(src, /stopLoop\(\);\s*clearDeepLink\(\);/);
  assert.match(src, /if \(reducedMotion\(\)\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(src, /document\.hidden\) stopLoop\(\)/);
});

test("bespoke hand-drawn outpost art exists and the slab and CTA use it", () => {
  for (const name of ["noticeboard-sunlit", "envelope-trigger", "cta-brush-sunlit", "outpost-backdrop", "outpost-foreground", "pip", "bramble", "mailcar"]) {
    assert.ok(existsSync(new URL("../assets/img/outpost/" + name + ".webp", import.meta.url)), name);
  }
  assert.match(css, /outpost\/noticeboard-sunlit\.webp/);
  assert.match(css, /outpost\/cta-brush-sunlit\.webp/);
  assert.match(css, /:root\[data-theme="light"\]/);
  assert.match(css, /@media \(max-width: 768px\)/);
});

const src3d = read("assets/js/newsletter-outpost-3d.js");

test("3D pocket dimension is lazy-loaded on open and reuses the vendored Three.js", () => {
  assert.match(src3d, /import \* as THREE from "\.\.\/vendor\/three\.module\.min\.js";/);
  assert.doesNotMatch(src3d, /https?:\/\//);
  assert.doesNotMatch(src, /from "\.\/newsletter-outpost-3d\.js"/);
  assert.match(src, /import\("\.\/newsletter-outpost-3d\.js"\)/);
  assert.match(src, /export function openOutpost[\s\S]*?ensurePocket\(\);/);
  assert.match(src, /if \(pocket\) pocket\.pause\(\);/);
  assert.match(src3d, /ribbon-engine\//);
});

test("3D pocket dimension has a transparent sky and no opaque backdrop", () => {
  assert.match(src3d, /alpha: true, antialias: true, premultipliedAlpha: true/);
  assert.match(src3d, /renderer\.setClearColor\(0x000000, 0\)/);
  assert.match(src3d, /PCFSoftShadowMap/);
  assert.match(css, /\.msh-outpost-panel\.is-3d \.msh-outpost-slab[\s\S]*?background-image: none !important/);
  const pk = Pocket.buildPocketScene("desktop");
  assert.equal(pk.scene.background, null);
  assert.equal(pk.scene.fog, null);
  assert.ok(pk.world.getObjectByName("island-underside"));
  assert.ok(pk.world.getObjectByName("delivery-track"));
  assert.ok(pk.world.getObjectByName("noticeboard"));
});

test("the 2D outpost remains the fallback when WebGL is unavailable", () => {
  assert.equal(canUsePocket3D(null), false);
  assert.equal(canUsePocket3D({}), false);
  assert.equal(canUsePocket3D({ WebGL2RenderingContext: function () {}, location: { search: "?outpost=2d" } }), false);
  assert.equal(canUsePocket3D({ WebGL2RenderingContext: function () {}, location: { search: "" } }), true);
  assert.equal(Pocket.supportsWebGL(), false);
  assert.equal(Pocket.supportsWebGL({ createElement: () => ({ getContext: () => null }) }), false);
  assert.equal(Pocket.mountPocketDimension({}), null);
  assert.match(src, /onFallback: fallbackTo2D/);
  assert.match(src, /\.catch\(\(\) => \{ fallbackTo2D\(\); return null; \}\)/);
  assert.match(src3d, /webglcontextlost/);
});

test("delivery track is a closed loop around the mound and noticeboard", () => {
  for (const name of ["desktop", "mobile"]) {
    const L = Pocket.POCKET_LAYOUTS[name];
    const curve = Pocket.createTrackCurve(name);
    assert.ok(curve instanceof THREE.CatmullRomCurve3 && curve.closed);
    const front = Pocket.sampleTrack(curve, Math.PI / 2).position;
    const back = Pocket.sampleTrack(curve, Math.PI * 1.5).position;
    assert.ok(front.z > L.trackZ + L.mound[1], name + " front");
    assert.ok(back.z < L.trackZ - L.mound[1], name + " back");
    assert.ok(back.z < L.boardZ);
    for (let i = 0; i < 64; i++) {
      const p = curve.getPointAt(i / 64);
      const m = Math.hypot(p.x / L.mound[0], (p.z - L.trackZ) / L.mound[1]);
      assert.ok(m > 1.2, name + " clears mound");
      assert.ok(Math.hypot(p.x / L.island[0], (p.z - L.trackZ) / L.island[1]) < 0.9, name + " on island");
    }
    assert.equal(Pocket.trackParam(0), 0);
    assert.ok(Math.abs(Pocket.trackParam(-Math.PI / 2) - 0.75) < 1e-9);
  }
});

test("Pip and Bramble ride inside the 3D mail car with rolling wheels", () => {
  const M = Pocket.createPocketMaterials();
  const car = Pocket.buildMailCar(M);
  const C = car.userData;
  assert.equal(C.wheels.length, 4);
  assert.equal(C.pip.name, "Pip");
  assert.equal(C.bramble.name, "Bramble");
  assert.equal(C.pip.parent, C.cabin);
  assert.equal(C.bramble.parent, C.cabin);
  assert.equal(C.cabin.parent, C.chassis);
  car.updateMatrixWorld(true);
  for (const who of [C.pip, C.bramble]) {
    const base = who.getWorldPosition(new THREE.Vector3());
    assert.ok(Math.abs(base.z) < 0.56 && base.x > -0.9 && base.x < 0.8, who.name + " inside cabin");
    assert.ok(base.y > 0.3);
    assert.equal(who.userData.eyes.length, 2);
  }
  assert.ok(C.pip.getObjectByName("chanterelle-body"));
  assert.ok(C.bramble.getObjectByName("bramble-cap"));
  assert.ok(C.cargo.children.some((c) => c.name === "wax-letter"));
  assert.ok(C.cargo.children.some((c) => c.name === "parcel"));
  assert.ok(Math.abs(Pocket.wheelSpin(Math.PI * 2 * Pocket.WHEEL_RADIUS) + Math.PI * 2) < 1e-9);

  const pk = Pocket.buildPocketScene("desktop", M);
  const anim = Pocket.createPocketAnimator(pk);
  Pocket.framePocketCamera(pk);
  const st = { t: Math.PI / 2, speed: 0.3, mood: "happy", mode: "cruise", headlight: 0.55, pip: { hop: 0 }, bramble: { hop: 0, holdLetter: 0 }, lookX: 0, bounce: 0 };
  anim.step(0.1, st);
  st.t += 0.2;
  anim.step(0.1, st);
  assert.ok(anim.travelled > 0);
  assert.ok(pk.car.userData.wheels[0].rotation.z < 0);
  anim.toss(3);
  anim.burst("spore", 5);
  anim.burst("toot", 2);
  for (const mood of ["curious", "laugh", "celebrate", "puzzled", "wave"]) { st.mood = mood; anim.step(0.2, st); }
  assert.equal(anim.counts().letters, 3);
});

test("the newsletter form stays aligned on the 3D parchment face", () => {
  const M = Pocket.createPocketMaterials();
  for (const name of ["desktop", "mobile"]) {
    const pk = Pocket.buildPocketScene(name, M);
    const F = Pocket.FORM_RECTS[name];
    Pocket.framePocketCamera(pk);
    const r = Pocket.projectFormRect(pk);
    for (const k of ["x", "y", "w", "h"]) assert.ok(Math.abs(r[k] - F[k]) < 1e-3, name + k);
    // the floating island stays fully inside the transparent canvas
    pk.scene.updateMatrixWorld(true);
    const isle = pk.scene.getObjectByName("floating-island");
    assert.ok(isle, name + " island");
    const v = new THREE.Vector3();
    isle.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 7) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(pk.camera);
        assert.ok(Math.abs(v.x) < 1 && Math.abs(v.y) < 1, name + " island clipped");
      }
    });
    Pocket.framePocketCamera(pk, F.aspect, Pocket.PARALLAX_MAX_YAW, Pocket.PARALLAX_MAX_PITCH);
    const s = Pocket.projectFormRect(pk);
    assert.ok(Math.abs(s.x + s.w / 2 - (F.x + F.w / 2)) < 0.01);
    assert.ok(Math.abs(s.w - F.w) < 0.02);
  }
});

const overlaps = (a, b) => Boolean(a && b && a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 && a.y < b.y + b.height && b.y < a.y + a.height);

test("desktop and tablet split: outpost takes exactly 40% and never overlaps the news envelope", () => {
  assert.equal(OUTPOST_LAYOUT.splitFraction, 0.4);
  assert.equal(OUTPOST_LAYOUT.breakpoint, 768);
  for (const [width, height] of [[769, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440]]) {
    const L = computeOutpostLayout({ width, height, newsOpen: true, outpostOpen: true });
    assert.equal(L.mode, "split");
    assert.equal(L.showToggle, false);
    assert.equal(L.outpost.x, 0);
    assert.ok(Math.abs(L.outpost.width - width * 0.4) < 0.01, width + " 40%");
    assert.ok(Math.abs(L.news.width - width * 0.6) < 0.01, width + " 60%");
    assert.equal(L.news.x, L.outpost.width);
    assert.equal(overlaps(L.outpost, L.news), false);
    const alone = computeOutpostLayout({ width, height, outpostOpen: true });
    assert.ok(Math.abs(alone.outpost.width - width * 0.4) < 0.01);
    assert.equal(alone.news, null);
  }
  const split = css.slice(css.indexOf("@media not all and (max-width: 768px)"));
  assert.match(split, /\.msh-outpost-panel \{[^}]*left: 0;[^}]*width: 40%;/);
  assert.match(split, /html\.msh-outpost-split \.msh-outpost-scrim \{[^}]*width: 40%;/);
  assert.match(split, /html\.msh-outpost-split \.v2-drawer-backdrop \{[^}]*left: 40%;[^}]*overflow: hidden;/);
  assert.match(split, /html\.msh-outpost-split \.v2-drawer \{[^}]*max-width: 100%;/);
});

test("opening the news envelope pops the outpost beside it and closing it retracts both", () => {
  const drawer = read("assets/js/inspector-drawer.js");
  assert.match(drawer, /documentElement\.classList\.add\("v2-drawer-open"\)/);
  assert.match(drawer, /documentElement\.classList\.remove\("v2-drawer-open"\)/);
  assert.match(src, /classList\.contains\("v2-drawer-open"\)/);
  assert.match(src, /observe\(document\.documentElement, \{ attributes: true, attributeFilter: \["class"\] \}\)/);
  assert.match(src, /\} else if \(!isOpen\) \{\s*openOutpost\(\{ fromNews: true \}\);/);
  assert.match(src, /\} else if \(isOpen && \(openedByNews \|\| mobile\)\)/);
  assert.match(src, /if \(!openedByNews[^\n]*\n\s*setTimeout\(\(\) => \{ if \(isOpen\) focusTarget\.focus/);
  assert.match(src, /d\.tab\.addEventListener\("click", \(\) => \(isOpen \? closeOutpost\(\) : openOutpost\(\{ trigger: d\.tab \}\)\)\)/);
  assert.match(src, /if \(!newsOpen\) closeOutpost\(\)/);
});

test("mobile shows only one view at a time with a News / Mushroom Post switch", () => {
  for (const width of [320, 375, 390, 430, 640, 768]) {
    const news = computeOutpostLayout({ width, height: 844, newsOpen: true, outpostOpen: true });
    assert.equal(news.mode, "mobile");
    assert.equal(news.showToggle, true);
    assert.equal(news.active, "news");
    assert.ok(news.news && news.outpost === null);
    const post = computeOutpostLayout({ width, height: 844, newsOpen: true, mobileView: "outpost" });
    assert.equal(post.active, "outpost");
    assert.ok(post.outpost && post.news === null);
    assert.equal(post.outpost.width, width);
  }
  assert.match(src, /if \(mobile\) \{[\s\S]{0,120}?if \(isOpen\) closeOutpost\(\);/);
  assert.ok(src.includes('data-view="news"'));
  assert.ok(src.includes('data-view="outpost"'));
  assert.match(css, /html\.msh-outpost-mobile-post \.v2-drawer-backdrop \{ visibility: hidden;/);
  assert.match(css, /html\.msh-outpost-news-mobile \.msh-outpost-tab \{ display: none; \}/);
  assert.match(css, /\.msh-outpost-switch \{[^}]*max-width: calc\(100% - 20px\);/);
  // hiding the outpost on mobile goes through closeOutpost, which stops rendering
  assert.match(src, /else closeOutpost\(\);\s*syncLayoutClasses\(\);/);
  assert.match(src, /export function closeOutpost[\s\S]*?stopLoop\(\);/);
});

test("the 3D renderer and camera resize with the outpost scene box", () => {
  assert.equal(pickOutpostScene(390, 844), "mobile");
  assert.equal(pickOutpostScene(1440, 900), "mobile");
  assert.equal(pickOutpostScene(3440, 1200), "desktop");
  assert.match(src, /panel: d\.scene,/);
  assert.match(src, /function resizeCanvas\(\) \{[\s\S]*?if \(pocket\) pocket\.resize\(\);/);
  assert.match(src3d, /width = Math\.max\(1, panel\.clientWidth\);/);
  assert.match(src3d, /renderer\.setSize\(width, height, false\);/);
  assert.match(src3d, /pk\.camera\.aspect = width \/ height;/);
  assert.match(src3d, /new ResizeObserver/);
  assert.match(src3d, /framePocketCamera\(pk, width \/ height,/);
  const pk = Pocket.buildPocketScene("mobile");
  Pocket.framePocketCamera(pk, 0.54);
  assert.equal(pk.camera.aspect, 0.54);
  assert.match(css, /\.msh-outpost-panel\.is-portrait \.msh-outpost-scene \{[^}]*aspect-ratio: 658 \/ 1216;/);
});

// ---- board letter persistence + fast open (perf/outpost-fast-open) ----
import * as BoardLetters from "../assets/js/newsletter-outpost-letters.js";

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test("letters pinned to the board persist in storage and are capped at the most recent 50", () => {
  const s = memoryStorage();
  assert.deepEqual(BoardLetters.readBoardLetters(s), []);
  for (let i = 0; i < 3; i++) BoardLetters.pinBoardLetter(i % 2 === 0, s);
  assert.equal(BoardLetters.readBoardLetters(s).length, 3);
  // survives a "reload": a fresh read of the same storage
  assert.equal(JSON.parse(s.getItem(BoardLetters.BOARD_LETTERS_KEY)).length, 3);
  for (let i = 0; i < 60; i++) BoardLetters.pinBoardLetter(false, s);
  assert.equal(BoardLetters.BOARD_LETTER_CAP, 50);
  assert.equal(BoardLetters.readBoardLetters(s).length, 50);
  s.setItem(BoardLetters.BOARD_LETTERS_KEY, "not json");
  assert.deepEqual(BoardLetters.readBoardLetters(s), []);
});

test("pinned letter slots stay on the board frame for every stored letter", () => {
  for (const name of ["desktop", "mobile"]) {
    const metrics = Pocket.boardMetrics(name);
    for (let i = 0; i < BoardLetters.BOARD_LETTER_CAP; i++) {
      const slot = BoardLetters.boardLetterSlot(i, metrics, name);
      for (const k of ["x", "y", "z", "rot", "scale"]) assert.ok(Number.isFinite(slot[k]), name + " " + i + " " + k);
      assert.ok(slot.z > 0, "in front of the board face");
    }
  }
});

test("3D letters that reach the board are pinned and stay instead of fading out", () => {
  const M = Pocket.createPocketMaterials();
  const pk = Pocket.buildPocketScene("desktop", M);
  const anim = Pocket.createPocketAnimator(pk);
  const st = { t: Math.PI / 2, speed: 0.3, mood: "happy", mode: "cruise", headlight: 0.55, pip: { hop: 0 }, bramble: { hop: 0, holdLetter: 0 }, lookX: 0, bounce: 0 };
  const before = anim.counts().pinned;
  anim.toss(3);
  for (let i = 0; i < 40; i++) anim.step(0.1, st);
  assert.equal(anim.counts().letters, 0, "flight finished");
  assert.equal(anim.counts().pinned, before + 3, "all three letters pinned");
  for (let i = 0; i < 200; i++) anim.step(0.1, st);
  assert.equal(anim.counts().pinned, before + 3, "pinned letters are not removed on a timer");
  const group = pk.board.getObjectByName("pinned-letters");
  assert.ok(group && group.children.length === before + 3);
  for (const child of group.children) assert.ok(child.scale.x > 0.5, "pinned letter stays full size");
  // a fresh animator (scene rebuilt / panel reopened) restores the pinned letters
  const again = Pocket.createPocketAnimator(pk);
  assert.equal(again.counts().pinned, before + 3);
});

test("2D fallback keeps arrived letters on the board and the shell is not hidden while 3D loads", () => {
  assert.doesNotMatch(src, /state\.letters = state\.letters\.filter\(\(l\) => l\.life < l\.ttl \+ 0\.25\)/);
  assert.match(src, /pinBoardLetter\(/);
  assert.doesNotMatch(src, /classList\.add\("is-3d-pending"\)/);
  assert.doesNotMatch(css, /\.is-3d-pending \.msh-outpost-copy \{ opacity: 0/);
  assert.match(src, /preloadPocketModule/);
  assert.match(src, /afterNextPaint/);
});
