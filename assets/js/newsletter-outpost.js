// Mushroom Post Outpost — sunlit forest noticeboard newsletter panel popping out from the left edge.
// Wires into the Kit newsletter module (assets/js/kit-newsletter.js) without
// changing its public API: submissions go through subscribeToKit(), and the
// module's open/close hooks are routed here by kit-newsletter.js.

import {
  KIT_NEWSLETTER_CONFIG,
  validateEmail,
  subscribeToKit,
  isNewsletterSubscribed,
} from "./kit-newsletter.js";
import { readBoardLetters, pinBoardLetter, BOARD_LETTER_CAP } from "./newsletter-outpost-letters.js";

const ASSET_BASE = new URL("../img/outpost/", import.meta.url);

export const HEADGEAR = Object.freeze([
  { id: "postalcap", label: "postal cap", kind: "hat" },
  { id: "goggles", label: "brass aviator goggles", kind: "hat" },
  { id: "leafhood", label: "leafy rain hood", kind: "hat" },
  { id: "acornberet", label: "acorn beret", kind: "hat" },
]);

export const GEAR = Object.freeze([
  { id: "satchel", label: "leather mail satchel", kind: "gear" },
  { id: "lantern", label: "glowing spore lantern", kind: "gear" },
  { id: "scarf", label: "scarlet knit scarf", kind: "gear" },
  { id: "horn", label: "brass post horn", kind: "gear" },
  { id: "parcel", label: "twine-tied parcel", kind: "gear" },
  { id: "letter", label: "wax-sealed letter", kind: "gear" },
]);

export const CREW = Object.freeze({
  pip: { name: "Pip", headgear: "postalcap", gear: "scarf" },
  bramble: { name: "Bramble", headgear: "acornberet", gear: "satchel" },
});

/** Next accessory in a list, wrapping around. Pure helper (unit tested). */
export function nextAccessory(list, currentId, step = 1) {
  if (!Array.isArray(list) || !list.length) return null;
  const index = list.findIndex((item) => item.id === currentId);
  const next = ((index < 0 ? 0 : index + step) % list.length + list.length) % list.length;
  return list[next];
}

/** Pick a click reaction. Pure helper (unit tested). */
export const CLICK_REACTIONS = Object.freeze(["laugh", "horn", "swap", "victory"]);
export function pickClickReaction(counter) {
  const n = Math.abs(Math.floor(Number(counter) || 0));
  return CLICK_REACTIONS[n % CLICK_REACTIONS.length];
}

export function isValidOutpostEmail(value) {
  return validateEmail(value);
}

const SCENES = {
  desktop: { w: 1079, h: 817, cx: .495, cy: .842, rx: .30, ry: .052, car: .78 },
  mobile: { w: 658, h: 1216, cx: .495, cy: .778, rx: .285, ry: .035, car: .72 },
};
/** Split layout shared with the news-event envelope (.v2-drawer). Mirrored in newsletter-outpost.css. */
export const OUTPOST_LAYOUT = Object.freeze({ breakpoint: 768, splitFraction: 0.4 });
const SPLIT_MEDIA = "(max-width: " + OUTPOST_LAYOUT.breakpoint + "px)";

/**
 * Pure layout plan for a viewport: which views are visible and where they sit.
 * Wider than the breakpoint the outpost takes the left 40% and news takes the rest;
 * on mobile exactly one of the two is shown.
 */
export function computeOutpostLayout({ width, height = 0, newsOpen = false, outpostOpen = false, mobileView = "news" } = {}) {
  const mobile = width <= OUTPOST_LAYOUT.breakpoint;
  const splitX = Math.round(width * OUTPOST_LAYOUT.splitFraction * 100) / 100;
  const rect = (x, w) => ({ x, y: 0, width: w, height });
  if (mobile) {
    if (!newsOpen) {
      return { mode: "mobile", showToggle: false, outpost: outpostOpen ? rect(0, width) : null, news: null };
    }
    const showOutpost = mobileView === "outpost";
    return {
      mode: "mobile",
      showToggle: true,
      active: showOutpost ? "outpost" : "news",
      outpost: showOutpost ? rect(0, width) : null,
      news: showOutpost ? null : rect(0, width),
    };
  }
  if (!outpostOpen) return { mode: "split", showToggle: false, outpost: null, news: newsOpen ? rect(0, width) : null };
  return {
    mode: "split",
    showToggle: false,
    outpost: rect(0, splitX),
    news: newsOpen ? rect(splitX, width - splitX) : null,
  };
}

/** Pick the scene composition that best fills the box the outpost is given. */
export function pickOutpostScene(width, height) {
  if (width <= OUTPOST_LAYOUT.breakpoint) return "mobile";
  const boxW = width * OUTPOST_LAYOUT.splitFraction;
  return boxW / Math.max(1, height) < SPLIT_PORTRAIT_MAX ? "mobile" : "desktop";
}
export const SPLIT_PORTRAIT_MAX = 0.95;

let STAGE_W = SCENES.desktop.w;
let STAGE_H = SCENES.desktop.h;
// Wide sunlit trail passing in front of the mossy cairn and curving around its sides.
const LOOP = { cx: 0, cy: 0, rx: 0, ry: 0 };
let CAR_SCALE = .78;
let activeScene = "";

const FRONT = Math.PI / 2; // bottom of the loop, nearest the viewer
const MAILBOX = Math.PI * 0.98; // left-front, beside the mailbox

let booted = false;
let dom = null;
let isOpen = false;
let previousFocus = null;
let assetsPromise = null;
const images = {};

function syncScene() {
  const name = pickOutpostScene(window.innerWidth, window.innerHeight);
  if (dom) dom.panel.classList.toggle("is-portrait", name === "mobile");
  if (name === activeScene) return;
  const sc = SCENES[name];
  STAGE_W = sc.w;
  STAGE_H = sc.h;
  Object.assign(LOOP, { cx: sc.cx * sc.w, cy: sc.cy * sc.h, rx: sc.rx * sc.w, ry: sc.ry * sc.h });
  CAR_SCALE = sc.car;
  if (activeScene) {
    state.particles.length = 0;
    state.letters.length = 0;
    state.pinned = readBoardLetters();
  }
  activeScene = name;
}

const motionQuery = typeof window !== "undefined" && window.matchMedia
  ? window.matchMedia("(prefers-reduced-motion: reduce)")
  : null;
const reducedMotion = () => Boolean(motionQuery && motionQuery.matches);

const state = {
  t: FRONT,
  speed: 0.22,
  targetSpeed: 0.22,
  mode: "cruise", // cruise | deliver | zip | victory | paused
  modeUntil: 0,
  stopAt: null,
  mood: "happy", // happy | curious | laugh | puzzled | celebrate | wave
  moodUntil: 0,
  bounce: 0,
  tilt: 0,
  lean: 0,
  headlight: 0.55,
  headlightTarget: 0.55,
  flag: 0,
  flagTarget: 0,
  deliveries: 0,
  clicks: 0,
  pip: { ...CREW.pip, wave: 0, hop: 0 },
  bramble: { ...CREW.bramble, wave: 0, hop: 0, holdLetter: 0 },
  particles: [],
  letters: [],
  pinned: null,
  lastTime: 0,
  raf: 0,
  running: false,
  lookX: 0,
  lookTarget: 0,
  caption: "",
};

function asset(name) {
  return new URL(name, ASSET_BASE).href;
}

function loadImage(name) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = asset(name);
  });
}

function loadAssets() {
  if (assetsPromise) return assetsPromise;
  const names = [
    "pip.webp", "bramble.webp", "mailcar.webp",
  ];
  assetsPromise = Promise.all(names.map(async (name) => {
    images[name] = await loadImage(name);
  }));
  return assetsPromise;
}

function ensureStyles() {
  if (document.getElementById("msh-outpost-css")) return;
  const link = document.createElement("link");
  link.id = "msh-outpost-css";
  link.rel = "stylesheet";
  link.href = new URL("../css/newsletter-outpost.css", import.meta.url).href;
  document.head.append(link);
}

function buildDom() {
  if (dom) return dom;
  ensureStyles();

  const tab = document.createElement("button");
  tab.type = "button";
  tab.className = "msh-outpost-tab";
  tab.id = "msh-outpost-tab";
  tab.setAttribute("aria-expanded", "false");
  tab.setAttribute("aria-controls", "msh-outpost-panel");
  tab.setAttribute("aria-label", "Open the Mushroom Post Outpost to subscribe to the newsletter");
  tab.innerHTML = [
    '<span class="msh-outpost-peek" aria-hidden="true"><img src="' + asset("pip.webp") + '" alt="" decoding="async" loading="lazy"></span>',
    '<img class="msh-outpost-envelope" src="' + asset("envelope-trigger.webp") + '" alt="" aria-hidden="true" decoding="async" loading="lazy">',
    '<span class="msh-outpost-tab-label" aria-hidden="true">Newsletter</span>',
  ].join("");

  const scrim = document.createElement("div");
  scrim.className = "msh-outpost-scrim";
  scrim.hidden = true;

  const panel = document.createElement("aside");
  panel.className = "msh-outpost-panel";
  panel.id = "msh-outpost-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-labelledby", "msh-outpost-title");
  panel.setAttribute("aria-describedby", "msh-outpost-desc");
  panel.setAttribute("aria-hidden", "true");
  panel.inert = true;
  panel.innerHTML = [
    '<div class="msh-outpost-scene">',
    '<div class="msh-outpost-slab" aria-hidden="true"></div>',
    '<button type="button" class="msh-outpost-close" aria-label="Close the Mushroom Post Outpost"><span aria-hidden="true">×</span></button>',
    '<div class="msh-outpost-inner">',
    '<figure class="msh-outpost-stage">',
    '<canvas class="msh-outpost-canvas" width="1120" height="630" role="img" aria-label="Pip and Bramble, two forest mail carriers, driving their little mail car around the Mushroom Post Outpost. Click them for a reaction." tabindex="0"></canvas>',
    '<figcaption class="msh-outpost-caption" aria-live="polite">Pip &amp; Bramble are on the mail run</figcaption>',
    '</figure>',
    '<div class="msh-outpost-copy">',
    '<p class="msh-outpost-kicker"><img src="./assets/img/ui/brand-crest.webp" alt="" aria-hidden="true" width="18" height="29" decoding="async"><span>Mushroom Post</span></p>',
    '<h2 id="msh-outpost-title" class="msh-outpost-title">Subscribe to Mushroom Newsletter</h2>',
    '<p id="msh-outpost-desc" class="msh-outpost-desc">The sharpest Mushroom signals, straight to your inbox: the top stories, where Polymarket and Kalshi money is moving, and the Dark Movers the press hasn&#39;t caught yet.</p>',
    '<p class="msh-outpost-returning" hidden>Already signed up? Click the confirmation link in your inbox to start getting dispatches.</p>',
    '<form class="msh-outpost-form" method="post" action="' + KIT_NEWSLETTER_CONFIG.endpoint + '" accept-charset="UTF-8" novalidate>',
    '<div class="msh-outpost-field"><label class="msh-outpost-sr" for="msh-outpost-email">Email address</label>',
    '<input id="msh-outpost-email" name="email_address" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com" maxlength="254" required aria-describedby="msh-outpost-feedback"></div>',
    '<div class="msh-outpost-field msh-outpost-name-wrap" id="msh-outpost-name-wrap" hidden><label for="msh-outpost-name">First name <span>(optional)</span></label><input id="msh-outpost-name" name="fields[first_name]" type="text" autocomplete="given-name" maxlength="100"></div>',
    '<div class="msh-outpost-honeypot" aria-hidden="true"><label for="msh-outpost-website">Leave this field empty</label><input id="msh-outpost-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>',
    '<button type="submit" class="msh-outpost-cta"><span class="msh-outpost-cta-art" aria-hidden="true"></span><span class="msh-outpost-cta-label">Subscribe</span></button>',
    '<p id="msh-outpost-feedback" class="msh-outpost-feedback" role="status" aria-live="polite" aria-atomic="true" hidden></p>',
    '</form>',
    '<div class="msh-outpost-success" hidden><img class="msh-outpost-seal" src="' + asset("wax-seal.webp") + '" alt="" aria-hidden="true" decoding="async"><div role="status" aria-live="polite" aria-atomic="true"><h3>You\'re on the route.</h3><p>Check your inbox to confirm your first dispatch.</p></div><button type="button" class="msh-outpost-success-close">Close</button></div>',
    '<p class="msh-outpost-fallback"><a href="' + KIT_NEWSLETTER_CONFIG.hostedUrl + '" target="_blank" rel="noopener noreferrer">Unsubscribe anytime · Hosted on Kit<span class="msh-outpost-sr"> (opens the hosted signup form in a new tab)</span></a></p>',
    '</div>',
    '</div>',
    '</div>',
  ].join("");

  const toggle = document.createElement("div");
  toggle.className = "msh-outpost-switch";
  toggle.id = "msh-outpost-switch";
  toggle.setAttribute("role", "group");
  toggle.setAttribute("aria-label", "Switch between News and Mushroom Post");
  toggle.hidden = true;
  toggle.innerHTML = [
    '<button type="button" class="msh-outpost-switch-btn" data-view="news" aria-pressed="true">News</button>',
    '<button type="button" class="msh-outpost-switch-btn" data-view="outpost" aria-pressed="false" aria-controls="msh-outpost-panel">',
    '<span class="msh-outpost-switch-art" aria-hidden="true"><img class="msh-outpost-switch-pip" src="' + asset("pip.webp") + '" alt="" decoding="async" loading="lazy"><img class="msh-outpost-switch-env" src="' + asset("envelope-trigger.webp") + '" alt="" decoding="async" loading="lazy"></span>',
    '<span>Mushroom Post</span></button>',
  ].join("");

  document.body.append(tab, scrim, panel, toggle);

  dom = {
    tab, scrim, panel, toggle,
    scene: panel.querySelector(".msh-outpost-scene"),
    switchNews: toggle.querySelector('[data-view="news"]'),
    switchOutpost: toggle.querySelector('[data-view="outpost"]'),
    canvas: panel.querySelector(".msh-outpost-canvas"),
    caption: panel.querySelector(".msh-outpost-caption"),
    form: panel.querySelector(".msh-outpost-form"),
    email: panel.querySelector("#msh-outpost-email"),
    name: panel.querySelector("#msh-outpost-name"),
    nameWrap: panel.querySelector("#msh-outpost-name-wrap"),
    nameToggle: panel.querySelector(".msh-outpost-name-toggle"),
    honeypot: panel.querySelector("#msh-outpost-website"),
    cta: panel.querySelector(".msh-outpost-cta"),
    ctaLabel: panel.querySelector(".msh-outpost-cta-label"),
    feedback: panel.querySelector("#msh-outpost-feedback"),
    success: panel.querySelector(".msh-outpost-success"),
    returning: panel.querySelector(".msh-outpost-returning"),
    fallback: panel.querySelector(".msh-outpost-fallback"),
    crew: panel.querySelector(".msh-outpost-crew"),
    successClose: panel.querySelector(".msh-outpost-success-close"),
    close: panel.querySelector(".msh-outpost-close"),
  };
  wireDom();
  syncScene();
  renderCrew();
  return dom;
}

const ACCESSORY_LABELS = Object.freeze({
  postalcap: "postal cap", goggles: "aviator goggles", leafhood: "leaf hood", acornberet: "acorn beret",
  satchel: "mail satchel", lantern: "spore lantern", scarf: "scarlet scarf", horn: "post horn", parcel: "parcel", letter: "sealed letter",
});

function renderCrew() {
  if (!dom || !dom.crew) return;
  for (const who of ["pip", "bramble"]) {
    const row = dom.crew.querySelector('[data-crew="' + who + '"]');
    if (!row) continue;
    const crew = state[who];
    const hat = crew.headgear ? '<img src="' + asset("acc-" + crew.headgear + ".webp") + '" alt="">' : "";
    const gear = crew.gear && crew.gear !== "letter" ? '<img src="' + asset("acc-" + crew.gear + ".webp") + '" alt="">' : "";
    row.innerHTML = '<strong>' + (who === "pip" ? "Pip" : "Bramble") + '</strong>' + hat + '<span>' + ACCESSORY_LABELS[crew.headgear] + '</span>' + gear + '<span>' + ACCESSORY_LABELS[crew.gear] + '</span>';
  }
}

function setCaption(text) {
  state.caption = text;
  if (dom) dom.caption.textContent = text;
  renderCrew();
}

function setMood(mood, seconds = 2.4) {
  state.mood = mood;
  state.moodUntil = seconds > 0 ? performance.now() + seconds * 1000 : 0;
  if (mood === "laugh" || mood === "celebrate") state.bounce = 1;
}

function spawn(kind, x, y, count, opts = {}) {
  if (reducedMotion()) return;
  if (pocket) {
    if (kind === "spore" || kind === "note" || kind === "question" || kind === "toot") pocket.burst(kind, kind === "toot" ? 3 : count);
    return;
  }
  for (let i = 0; i < count; i++) {
    state.particles.push({
      kind,
      x: x + (Math.random() - 0.5) * (opts.spread || 30),
      y: y + (Math.random() - 0.5) * (opts.spreadY || 10),
      vx: (Math.random() - 0.5) * (opts.vx || 30) + (opts.dx || 0),
      vy: -(opts.vy || 30) * (0.5 + Math.random()),
      life: 0,
      ttl: (opts.ttl || 1.6) * (0.7 + Math.random() * 0.6),
      size: (opts.size || 6) * (0.6 + Math.random() * 0.8),
      rot: Math.random() * Math.PI,
      hue: opts.hue,
    });
  }
  if (state.particles.length > 160) state.particles.splice(0, state.particles.length - 160);
}

function carPose() {
  const x = LOOP.cx + LOOP.rx * Math.cos(state.t);
  const y = LOOP.cy + LOOP.ry * Math.sin(state.t);
  const dx = -LOOP.rx * Math.sin(state.t);
  const dy = LOOP.ry * Math.cos(state.t);
  const facing = dx >= 0 ? 1 : -1;
  const depth = (Math.sin(state.t) + 1) / 2; // 0 back, 1 front
  const scale = 0.74 + depth * 0.3;
  return { x, y, facing, depth, scale, behind: Math.sin(state.t) < -0.08 };
}

function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function tossLetter(count = 1) {
  if (reducedMotion()) return;
  if (pocket) {
    pocket.toss(count);
    state.deliveries++;
    state.pip.hop = 1;
    state.bramble.hop = .8;
    return;
  }
  const pose = carPose();
  for (let i = 0; i < count; i++) {
    const side = pose.x < STAGE_W * .5 ? -1 : 1;
    const choose = i % 2 === 0 ? side : -side;
    const mobile = activeScene === "mobile";
    const tx = STAGE_W * (choose < 0 ? (mobile ? .10 : .18) : (mobile ? .90 : .81));
    const ty = STAGE_H * ((mobile ? .43 : .42) - (i % 3) * .06);
    const sx = pose.x;
    const sy = pose.y - 115 * pose.scale * CAR_SCALE;
    state.letters.push({ sx, sy, tx, ty, x: sx, y: sy, life: -i * .16, ttl: 1.05, rot: 0 });
  }
  if (state.letters.length > 14) state.letters.splice(0, state.letters.length - 14);
  state.deliveries++;
  state.pip.hop = 1;
  state.bramble.hop = .8;
}

let lastInteractionToss = -Infinity;
function interactionToss(force = false) {
  syncScene();
  const now = performance.now();
  if (!force && now - lastInteractionToss < 1300) return;
  lastInteractionToss = now;
  tossLetter(1);
  startLoop();
}

function reactToClick() {
  syncScene();
  const reaction = pickClickReaction(state.clicks++);
  const pose = carPose();
  if (reaction === "laugh") {
    setMood("laugh", 2.6);
    state.pip.hop = 1;
    state.bramble.hop = 1;
    spawn("note", pose.x, pose.y - 150 * pose.scale * CAR_SCALE, 5, { vy: 40, spread: 100, size: 7 });
    setCaption("Pip & Bramble burst out laughing");
  } else if (reaction === "horn") {
    setMood("laugh", 2);
    state.bounce = 1;
    spawn("toot", pose.x + pose.facing * 150 * pose.scale * CAR_SCALE, pose.y - 65 * pose.scale * CAR_SCALE, 5, { dx: pose.facing * 40, vy: 16, size: 7 });
    setCaption("Pip & Bramble toot the mail car horn");
  } else if (reaction === "swap") {
    setMood("wave", 1.8);
    setCaption("Pip & Bramble wave hello");
  } else {
    state.mode = "victory";
    state.modeUntil = performance.now() + 3200;
    state.stopAt = null;
    state.targetSpeed = 1.25;
    setMood("celebrate", 3.2);
    spawn("spore", pose.x, pose.y - 60, 18, { vy: 60, spread: 120, ttl: 2.2 });
    setCaption("Victory lap around the post!");
  }
  interactionToss(true);
  startLoop();
  draw(performance.now());
}

// ---------- 3D pocket dimension (lazy; 2D painting is the fallback) ----------

let pocket = null;
let pocketPromise = null;
let pocketFailed = false;

/** Cheap capability probe: WebGLRenderingContext exists and the browser can create a context. */
export function canUsePocket3D(win = typeof window !== "undefined" ? window : null) {
  if (!win || !win.WebGL2RenderingContext) return false;
  try {
    if (new URLSearchParams(win.location?.search || "").get("outpost") === "2d") return false;
  } catch { /* ignore */ }
  return true;
}

function fallbackTo2D() {
  pocketFailed = true;
  pocket = null;
  if (!dom) return;
  dom.panel.classList.remove("is-3d", "is-3d-pending");
  delete dom.panel.dataset.renderer;
  loadAssets().then(() => { resizeCanvas(); draw(performance.now()); });
}

let pocketModulePromise = null;
/** Fetch + parse the 3D module (and its Three.js deps) ahead of the first open. */
function preloadPocketModule() {
  if (!pocketModulePromise && canUsePocket3D()) {
    pocketModulePromise = import("./newsletter-outpost-3d.js").catch((err) => { pocketModulePromise = null; throw err; });
    pocketModulePromise.catch(() => {});
  }
  return pocketModulePromise;
}

/** Resolve after the browser has painted (two animation frames), with a timeout fallback. */
function afterNextPaint() {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(finish, 0)));
    setTimeout(finish, 250);
  });
}

let pocketWarmState = "idle";
let pocketWarmDone = null;
/** Pre-build the 3D pocket before the first open (idle time). Safe to call repeatedly. */
function warmPocket() {
  if (pocket || pocketFailed || pocketPromise || !dom || pocketWarmState !== "idle") return pocketWarmDone;
  if (!canUsePocket3D()) return null;
  if (navigator.connection && navigator.connection.saveData) return null;
  pocketWarmState = "warming";
  pocketWarmDone = preloadPocketModule().then((mod) => {
    if (pocket || pocketFailed || !dom) return pocket;
    syncScene();
    const d = dom;
    const mounted = mod.mountPocketDimension({
      host: d.panel.querySelector(".msh-outpost-slab"),
      panel: d.scene,
      copy: d.panel.querySelector(".msh-outpost-copy"),
      layout: activeScene,
      onFallback: fallbackTo2D,
    });
    if (!mounted) { fallbackTo2D(); return null; }
    pocket = mounted;
    d.panel.classList.remove("is-3d-pending");
    d.panel.classList.add("is-3d");
    d.panel.dataset.renderer = "3d";
    if (ctx) ctx.clearRect(0, 0, d.canvas.width, d.canvas.height);
    // Compile shaders + draw the first frame while closed so opening does not pay for it.
    try { pocket.render(performance.now(), state, activeScene, true); } catch { /* ignore */ }
    if (isOpen) { draw(performance.now()); startLoop(); }
    return pocket;
  }).catch(() => { fallbackTo2D(); return null; }).finally(() => { pocketWarmState = "done"; });
  pocketPromise = pocketWarmDone;
  return pocketWarmDone;
}

function ensurePocket() {
  if (pocket || pocketFailed || !dom) return pocketPromise;
  if (pocketPromise) return pocketPromise;
  if (!canUsePocket3D()) { pocketFailed = true; return null; }
  // The 2D painted shell stays visible while the 3D pocket streams in; no "pending" state hides it.
  pocketPromise = preloadPocketModule().then(async (mod) => {
    if (pocketWarmState === "warming") {
      // A warm-up build is already running in idle slices; let it finish instead of building twice.
      await pocketWarmDone;
      if (pocket || pocketFailed) return pocket;
    }
    // Never build/compile the 3D scene before the panel has been painted.
    await afterNextPaint();
    // If the open was triggered by a click, give the slide-in transition time to finish first.
    if (isOpen && !reducedMotion()) await new Promise((r) => setTimeout(r, 260));
    syncScene();
    const d = dom;
    const mounted = mod.supportsWebGL() ? mod.mountPocketDimension({
      host: d.panel.querySelector(".msh-outpost-slab"),
      panel: d.scene,
      copy: d.panel.querySelector(".msh-outpost-copy"),
      layout: activeScene,
      onFallback: fallbackTo2D,
    }) : null;
    if (!mounted) { fallbackTo2D(); return null; }
    pocket = mounted;
    d.panel.classList.remove("is-3d-pending");
    d.panel.classList.add("is-3d");
    d.panel.dataset.renderer = "3d";
    if (ctx) ctx.clearRect(0, 0, d.canvas.width, d.canvas.height);
    if (isOpen) {
      if (!reducedMotion() && state.mode !== "victory" && state.mode !== "zip") {
        state.t = FRONT - 1.0;
        state.mode = "arrive";
        state.stopAt = FRONT;
        state.targetSpeed = 0.9;
      }
      draw(performance.now());
      startLoop();
    }
    return pocket;
  }).catch(() => { fallbackTo2D(); return null; });
  return pocketPromise;
}

function wireDom() {
  const d = dom;
  d.tab.addEventListener("click", () => (isOpen ? closeOutpost() : openOutpost({ trigger: d.tab })));
  d.tab.addEventListener("pointerenter", () => d.tab.classList.add("is-peeking"));
  const warm = () => { preloadPocketModule(); };
  for (const ev of ["pointerenter", "focus", "touchstart", "pointerdown"]) d.tab.addEventListener(ev, warm, { passive: true });
  for (const ev of ["pointerover", "focusin", "touchstart"]) {
    document.addEventListener(ev, (event) => {
      const t = event.target;
      if (t && t.closest && t.closest("[data-newsletter-trigger]")) warm();
    }, { passive: true, capture: true });
  }
  d.tab.addEventListener("pointerleave", () => d.tab.classList.remove("is-peeking"));
  d.tab.addEventListener("focus", () => d.tab.classList.add("is-peeking"));
  d.tab.addEventListener("blur", () => d.tab.classList.remove("is-peeking"));
  d.close.addEventListener("click", () => closeOutpost());
  d.successClose?.addEventListener("click", () => closeOutpost());
  d.scrim.addEventListener("click", () => { if (!newsOpen) closeOutpost(); });
  d.switchNews.addEventListener("click", () => showMobileView("news"));
  d.switchOutpost.addEventListener("click", () => showMobileView("outpost"));

  d.nameToggle?.addEventListener("click", () => {
    const show = d.nameWrap.hidden;
    d.nameWrap.hidden = !show;
    d.nameToggle.setAttribute("aria-expanded", String(show));
    if (show) d.name.focus({ preventScroll: true });
  });

  d.email.addEventListener("focus", () => {
    setMood("curious", 0);
    state.lookTarget = 0.2;
    setCaption("Pip & Bramble watch you write");
    startLoop();
  });
  d.email.addEventListener("input", () => {
    d.email.removeAttribute("aria-invalid");
    if (d.form.dataset.state === "error") setFormState("idle");
    const len = d.email.value.length;
    state.lookTarget = Math.max(-1, Math.min(1, (len - 10) / 12));
    setMood("curious", 0);
    if (len > 0) {
      setCaption("Pip & Bramble watch you write");
      interactionToss();
    }
    startLoop();
  });
  d.email.addEventListener("blur", () => {
    if (state.mood === "curious") setMood("happy", 0.1);
    state.lookTarget = 0;
  });
  d.panel.addEventListener("pointerenter", () => {
    if (!isOpen) return;
    if (state.mood !== "celebrate") setMood("laugh", 1.6);
    interactionToss();
  });
  d.canvas.addEventListener("pointerenter", () => {
    if (!isOpen) return;
    setMood("wave", 1.6);
    state.pip.hop = 1;
    state.bramble.hop = 1;
  });
  d.name.addEventListener("focus", () => setMood("curious", 0));

  const ctaHover = (on) => {
    state.headlightTarget = on ? 1 : 0.55;
    state.bramble.holdLetter = on ? 1 : 0;
    if (on && state.mood !== "celebrate") {
      setMood("wave", 1.2);
      setCaption("Bramble sends a letter to the noticeboard");
      state.bramble.hop = 1;
      state.pip.hop = .7;
      interactionToss();
    }
    startLoop();
  };
  d.cta.addEventListener("pointerenter", () => ctaHover(true));
  d.cta.addEventListener("pointerleave", () => ctaHover(false));
  d.cta.addEventListener("focus", () => ctaHover(true));
  d.cta.addEventListener("blur", () => ctaHover(false));

  d.canvas.addEventListener("click", () => reactToClick());
  d.canvas.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      reactToClick();
    }
  });

  d.form.addEventListener("submit", onSubmit);

  window.addEventListener("keydown", (event) => {
    if (isOpen && event.key === "Escape") {
      event.preventDefault();
      closeOutpost();
    }
  });
  document.addEventListener("mushroom:newsletter-subscribed", () => {
    if (dom && isNewsletterSubscribed()) showSuccess();
  });
}

function setFormState(kind, message = "", fallbackUrl = KIT_NEWSLETTER_CONFIG.hostedUrl) {
  const d = dom;
  d.form.dataset.state = kind;
  const busy = kind === "submitting";
  d.form.setAttribute("aria-busy", String(busy));
  d.email.disabled = busy;
  d.name.disabled = busy;
  d.cta.disabled = busy;
  d.ctaLabel.textContent = busy ? "Sending…" : "Subscribe";
  d.feedback.textContent = busy ? "Sending your signup to Kit…" : kind === "error" ? message : "";
  d.feedback.hidden = !d.feedback.textContent;
  d.fallback.classList.toggle("is-emphasis", kind === "error");
  const link = d.fallback.querySelector("a");
  if (link) link.href = fallbackUrl || KIT_NEWSLETTER_CONFIG.hostedUrl;
}

function showSuccess() {
  const d = dom;
  d.form.hidden = true;
  d.success.hidden = false;
  d.returning.hidden = true;
  d.form.dataset.state = "success";
}

async function onSubmit(event) {
  event.preventDefault();
  const d = dom;
  if (d.form.dataset.state === "submitting") return;
  if (d.honeypot.value) {
    showSuccess();
    return;
  }
  if (!validateEmail(d.email.value)) {
    d.email.setAttribute("aria-invalid", "true");
    setFormState("error", "Please enter a valid email address.");
    setMood("puzzled", 3);
    const pose = carPose();
    spawn("question", pose.x, pose.y - 110 * pose.scale, 1, { vy: 18, ttl: 2.2, size: 22 });
    setCaption("Hmm? That address puzzles Bramble");
    startLoop();
    d.email.focus();
    return;
  }
  const input = { email: d.email.value, firstName: d.nameWrap.hidden ? "" : d.name.value, honeypot: "" };
  setFormState("submitting");
  interactionToss(true);
  state.mode = "zip";
  state.targetSpeed = 1.6;
  state.stopAt = null;
  setMood("wave", 0);
  setCaption("Off goes the mail car!");
  startLoop();
  const result = await subscribeToKit(input);
  if (result.ok || result.status === "spam") {
    d.form.reset();
    d.email.removeAttribute("aria-invalid");
    showSuccess();
    state.mode = "victory";
    state.stopAt = null;
    state.modeUntil = performance.now() + 4000;
    state.targetSpeed = .95;
    setMood("celebrate", 4);
    tossLetter(5);
    const pose = carPose();
    spawn("spore", pose.x, pose.y - 90, 22, { vy: 65, spread: 180, ttl: 2.6, size: 7 });
    spawn("note", pose.x, pose.y - 130, 4, { vy: 40, spread: 100, ttl: 2, size: 7 });
    setCaption("Delivered! The crew celebrates");
  } else {
    setFormState("error", result.message || "Something went wrong. Please try again.", result.fallbackUrl);
    if (result.field === "email") d.email.setAttribute("aria-invalid", "true");
    state.mode = "cruise";
    state.targetSpeed = 0.22;
    setMood("puzzled", 3.2);
    const pose = carPose();
    spawn("question", pose.x, pose.y - 110 * pose.scale, 1, { vy: 18, ttl: 2.2, size: 22 });
    setCaption("A bump in the road — try again");
  }
  startLoop();
}

function clearDeepLink() {
  try {
    const url = new URL(window.location.href);
    let changed = false;
    if (url.searchParams.get("subscribe") === "1") { url.searchParams.delete("subscribe"); changed = true; }
    if (url.hash === "#subscribe") { url.hash = ""; changed = true; }
    if (changed) window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch {
    /* ignore */
  }
}

export function openOutpost(options = {}) {
  if (typeof document === "undefined" || !document.body) return false;
  buildDom();
  if (isOpen) return true;
  isOpen = true;
  openedByNews = Boolean(options?.fromNews);
  syncScene();
  previousFocus = options?.trigger instanceof Element ? options.trigger : document.activeElement;
  const d = dom;
  d.returning.hidden = d.form.dataset.state === "success" || !isNewsletterSubscribed();
  d.scrim.hidden = false;
  requestAnimationFrame(() => {
    if (!isOpen) return;
    d.scrim.classList.add("is-visible");
    d.panel.classList.add("is-open");
    d.tab.classList.add("is-open");
  });
  d.panel.classList.add("is-open");
  d.panel.setAttribute("aria-hidden", "false");
  d.panel.inert = false;
  d.tab.setAttribute("aria-expanded", "true");
  d.tab.classList.add("is-open");
  document.documentElement.classList.add("msh-outpost-active");
  ensurePocket();
  loadAssets().then(() => {
    resizeCanvas();
    // arrival: start from the back and roll to the front with a bounce
    if (!reducedMotion() && !(pocket && state.mode === "arrive")) {
      state.t = FRONT - 1.15;
      state.mode = "arrive";
      state.stopAt = FRONT;
      state.targetSpeed = 0.9;
    }
    setMood("wave", 2.2);
    if (document.activeElement === d.email && d.email.value) setCaption("Pip & Bramble watch you write");
    else if (document.activeElement === d.email) {
      setMood("curious", 0);
      setCaption("Pip & Bramble watch you write");
    } else setCaption("Welcome to the Mushroom Post");
    startLoop();
    draw(performance.now());
  });
  resizeCanvas();
  if (pocket) pocket.resize();
  const focusTarget = d.form.hidden ? d.close : d.email;
  if (!openedByNews && !(newsOpen && isMobileLayout())) {
    setTimeout(() => { if (isOpen) focusTarget.focus({ preventScroll: true }); }, reducedMotion() ? 0 : 380);
  }
  syncLayoutClasses();
  return true;
}

export function closeOutpost() {
  if (!dom || !isOpen) return false;
  isOpen = false;
  const hadFocus = dom.panel.contains(document.activeElement);
  const keepNews = newsOpen || closingWithNews || openedByNews;
  openedByNews = false;
  const d = dom;
  d.panel.classList.remove("is-open");
  d.scrim.classList.remove("is-visible");
  d.tab.classList.remove("is-open");
  d.panel.setAttribute("aria-hidden", "true");
  d.panel.inert = true;
  d.tab.setAttribute("aria-expanded", "false");
  document.documentElement.classList.remove("msh-outpost-active");
  stopLoop();
  clearDeepLink();
  const back = previousFocus && previousFocus.isConnected ? previousFocus : d.tab;
  previousFocus = null;
  syncLayoutClasses();
  setTimeout(() => {
    if (!isOpen) d.scrim.hidden = true;
    if (keepNews) {
      if (!hadFocus || !newsOpen || isOpen) return;
      const target = isMobileLayout() ? d.switchNews : document.querySelector(".v2-drawer");
      target?.focus?.({ preventScroll: true });
      return;
    }
    if (back && typeof back.focus === "function") back.focus({ preventScroll: true });
  }, reducedMotion() ? 0 : 420);
  return true;
}

export function isOutpostOpen() {
  return isOpen;
}

/* ---- Pairing with the news-event envelope (assets/js/inspector-drawer.js) ---- */
let newsOpen = false;
let openedByNews = false;
let closingWithNews = false;
let lastMobile = false;
const mobileLayoutQuery = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(SPLIT_MEDIA) : null;
function isMobileLayout() {
  return mobileLayoutQuery ? mobileLayoutQuery.matches : window.innerWidth <= OUTPOST_LAYOUT.breakpoint;
}
function isNewsOpen() {
  return document.documentElement.classList.contains("v2-drawer-open");
}

function syncLayoutClasses() {
  if (!dom) return;
  const html = document.documentElement;
  const mobile = isMobileLayout();
  const split = !mobile && newsOpen && isOpen;
  const paired = newsOpen;
  const toggleShown = mobile && newsOpen;
  html.classList.toggle("msh-outpost-split", split);
  html.classList.toggle("msh-outpost-paired", paired && (isOpen || mobile));
  html.classList.toggle("msh-outpost-news-mobile", toggleShown);
  html.classList.toggle("msh-outpost-mobile-post", toggleShown && isOpen);
  if (!toggleShown && dom.toggle.contains(document.activeElement)) document.activeElement.blur();
  dom.toggle.hidden = !toggleShown;
  for (const [btn, on] of [[dom.switchNews, !isOpen], [dom.switchOutpost, isOpen]]) {
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.classList.toggle("is-active", on);
  }
  const drawer = document.querySelector(".v2-drawer");
  if (drawer) {
    if (split || toggleShown) drawer.setAttribute("aria-modal", "false");
    else drawer.setAttribute("aria-modal", "true");
    drawer.inert = Boolean(toggleShown && isOpen);
  }
  dom.tab.inert = toggleShown;
}

function showMobileView(view) {
  if (!newsOpen) return;
  if (view === "outpost") openOutpost({ fromNews: true, trigger: document.activeElement });
  else closeOutpost();
  syncLayoutClasses();
}

function onNewsChanged() {
  const now = isNewsOpen();
  if (now === newsOpen) return;
  newsOpen = now;
  const mobile = isMobileLayout();
  lastMobile = mobile;
  if (now) {
    if (mobile) {
      // Mobile shows one view at a time, and an opened news event wins.
      if (isOpen) closeOutpost();
    } else if (!isOpen) {
      openOutpost({ fromNews: true });
    }
  } else if (isOpen && (openedByNews || mobile)) {
    closingWithNews = true;
    closeOutpost();
    closingWithNews = false;
  }
  syncLayoutClasses();
}

function onLayoutResize() {
  syncScene();
  const mobile = isMobileLayout();
  if (mobile === lastMobile) return;
  lastMobile = mobile;
  if (newsOpen) {
    if (mobile) { if (isOpen) closeOutpost(); }
    else if (!isOpen) openOutpost({ fromNews: true });
  }
  syncLayoutClasses();
}

function watchNewsEnvelope() {
  lastMobile = isMobileLayout();
  if (typeof MutationObserver === "function") {
    new MutationObserver(onNewsChanged).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }
  onNewsChanged();
  syncLayoutClasses();
}

let ctx = null;
let dpr = 1;

function resizeCanvas() {
  if (!dom) return;
  syncScene();
  if (pocket) pocket.resize();
  const canvas = dom.canvas;
  const rect = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx = canvas.getContext("2d");
}

function startLoop() {
  if (!isOpen || state.running) return;
  state.running = true;
  state.lastTime = performance.now();
  if (reducedMotion()) {
    draw(state.lastTime);
    state.running = false;
    return;
  }
  state.raf = requestAnimationFrame(tick);
}

function stopLoop() {
  if (pocket) pocket.pause();
  state.running = false;
  if (state.raf) cancelAnimationFrame(state.raf);
  state.raf = 0;
}

function tick(now) {
  if (!state.running || !isOpen) { state.running = false; return; }
  const dt = Math.min(0.25, (now - state.lastTime) / 1000 || 0.016);
  state.lastTime = now;
  update(dt, now);
  draw(now);
  state.raf = requestAnimationFrame(tick);
}

function update(dt, now) {
  syncScene();
  if (state.moodUntil && now > state.moodUntil) {
    state.mood = "happy";
    state.moodUntil = 0;
  }
  if (state.modeUntil && now > state.modeUntil) {
    state.mode = "cruise";
    state.modeUntil = 0;
    state.targetSpeed = 0.22;
  }

  // speed easing
  let desired = state.targetSpeed;
  if (state.stopAt !== null) {
    const diff = angleDiff(state.stopAt, state.t);
    const ahead = (diff + Math.PI * 2) % (Math.PI * 2);
    if (ahead < 0.5) desired = Math.max(0, state.targetSpeed * (ahead / 0.5));
    if (ahead < 0.012 || ahead > Math.PI * 1.98) {
      desired = 0;
      if (state.mode === "arrive") {
        state.mode = "cruise";
        state.stopAt = null;
        state.bounce = 1;
        state.targetSpeed = 0.22;
      } else if (state.mode === "deliver") {
        state.mode = "delivered";
        state.modeUntil = now + 2600;
        deliverLetter();
      } else if (state.mode === "mailbox") {
        state.mode = "mailboxPause";
        state.modeUntil = now + 1800;
        deliverLetter(false);
      }
    }
  } else if (state.mood === "curious" && state.mode === "cruise") {
    // keep rolling gently along the trail while the visitor writes
    desired = 0.18;
  }
  if (pocket && state.mode === "cruise" && state.stopAt === null) {
    // Slow down across the front curve near the viewer; hurry a little round the back.
    const front = Math.sin(state.t);
    desired = state.mood === "curious" ? (front > 0.5 ? 0.16 : 0.42) : (front > 0.3 ? 0.3 : 0.48);
  }
  if (state.mode === "delivered" || state.mode === "mailboxPause") desired = 0;
  if (state.mode === "mailboxPause" && state.modeUntil && now > state.modeUntil - 10) {
    state.stopAt = null;
  }
  state.speed += (desired - state.speed) * Math.min(1, dt * 4);
  state.t = (state.t + state.speed * dt) % (Math.PI * 2);

  // periodic mailbox delivery while cruising
  if (state.mode === "cruise" && state.stopAt === null && (state.mood !== "curious" || pocket)) {
    const stopPoint = pocket ? FRONT + 0.5 : MAILBOX;
    const ahead = (angleDiff(stopPoint, state.t) + Math.PI * 2) % (Math.PI * 2);
    if (ahead < (pocket ? 0.1 : 0.03) && state.speed > 0.1) {
      state.stopAt = stopPoint;
      state.mode = "mailbox";
    }
  }
  if (state.mode === "mailboxPause" && !state.modeUntil) state.mode = "cruise";

  // decays
  state.bounce = Math.max(0, state.bounce - dt * 0.9);
  state.pip.hop = Math.max(0, state.pip.hop - dt * 1.6);
  state.bramble.hop = Math.max(0, state.bramble.hop - dt * 1.6);
  state.headlight += (state.headlightTarget - state.headlight) * Math.min(1, dt * 5);
  state.flag += (state.flagTarget - state.flag) * Math.min(1, dt * 6);
  state.lookX += (state.lookTarget - state.lookX) * Math.min(1, dt * 4);
  if (state.flagTarget === 1 && state.mode === "cruise") state.flagTarget = 0;

  const pose = carPose();
  if (state.speed > 0.5 && Math.random() < dt * 14) {
    spawn("puff", pose.x - pose.facing * 95 * pose.scale, pose.y - 8, 1, { vy: 14, dx: -pose.facing * 20, ttl: 1.1, size: 9 });
  }
  if (Math.random() < dt * 2.2) {
    spawn("firefly", STAGE_W * (.08 + Math.random() * .84), STAGE_H * (.08 + Math.random() * .84), 1, { vy: 6, ttl: 3.5, size: 3 });
  }

  for (const p of state.particles) {
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += dt;
  }
  state.particles = state.particles.filter((p) => p.life < p.ttl);
  for (const l of state.letters) {
    l.life += dt;
    const k = Math.max(0, Math.min(1, l.life / l.ttl));
    l.x = l.sx + (l.tx - l.sx) * k;
    l.y = l.sy + (l.ty - l.sy) * k - Math.sin(k * Math.PI) * 70;
    l.rot = Math.sin(l.life * 9) * 0.4;
  }
  // Letters that reach the board are pinned there and stay; they are persisted so they
  // survive closing the outpost and reloading the page.
  const arrived = state.letters.filter((l) => l.life >= l.ttl);
  if (arrived.length) {
    state.letters = state.letters.filter((l) => l.life < l.ttl);
    for (const l of arrived) pinBoardLetter(Boolean(l.gold));
    state.pinned = readBoardLetters();
  }
}

/** Board-local slot for the i-th pinned letter in the 2D painted scene (stage pixels). */
function pinned2DSlot(index) {
  const mobile = activeScene === "mobile";
  const i = Math.max(0, index);
  const perSide = mobile ? 7 : 8;
  const perTop = mobile ? 4 : 6;
  const perLayer = perSide * 2 + perTop;
  const layer = Math.floor(i / perLayer);
  const j = i % perLayer;
  if (j < perSide * 2) {
    const sd = j % 2 === 0 ? -1 : 1;
    const row = Math.floor(j / 2);
    const x = STAGE_W * (sd < 0 ? (mobile ? .10 : .18) : (mobile ? .90 : .81)) + sd * layer * STAGE_W * .012;
    const y0 = STAGE_H * (mobile ? .30 : .27);
    const y1 = STAGE_H * (mobile ? .62 : .60);
    return { x, y: y0 + ((row + 0.5) / perSide) * (y1 - y0), rot: sd * 0.08 };
  }
  const col = j - perSide * 2;
  return { x: STAGE_W * (.34 + ((col + 0.5) / perTop) * .32), y: STAGE_H * (mobile ? .25 : .21) - layer * 8, rot: 0 };
}

function deliverLetter(celebrate = true) {
  tossLetter(celebrate ? 3 : 1);
  const pose = carPose();
  if (celebrate) {
    setMood("celebrate", 3);
  } else {
    setMood("laugh", 1.8);
    spawn("note", pose.x, pose.y - 110, 3, { vy: 36, spread: 60 });
  }
  setTimeout(() => {
    if (state.mode === "delivered") {
      state.mode = "cruise";
      state.stopAt = null;
      state.targetSpeed = 0.22;
    }
  }, 2600);
}

// ---------- drawing ----------

function drawSprite(img, x, y, w, h, opts = {}) {
  if (!img || !ctx) return;
  ctx.save();
  ctx.translate(x, y);
  if (opts.rot) ctx.rotate(opts.rot);
  ctx.scale((opts.flip ? -1 : 1) * (opts.sx || 1), opts.sy || 1);
  if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
  ctx.drawImage(img, -w / 2, -h, w, h);
  ctx.restore();
}

function drawLetter(x, y, w, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = "#efe3c6";
  ctx.strokeStyle = "#5a4326";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-w / 2, -w * 0.34);
  ctx.lineTo(w / 2, -w * 0.36);
  ctx.lineTo(w / 2 + 1, w * 0.34);
  ctx.lineTo(-w / 2 - 1, w * 0.33);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-w / 2, -w * 0.34);
  ctx.lineTo(0, 0.02 * w);
  ctx.lineTo(w / 2, -w * 0.36);
  ctx.stroke();
  ctx.fillStyle = "#d9a441";
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMushroom(who, x, y, h, flip, t, now) {
  const crew = state[who];
  const img = images[who + ".webp"];
  if (!img) return;
  const w = h * (img.width / img.height);
  let sy = 1, sx = 1, rot = 0, hop = 0;
  const laugh = state.mood === "laugh" || state.mood === "celebrate";
  if (laugh) {
    const k = Math.sin(now / 90 + (who === "pip" ? 0 : 1.3));
    sy = 1 + k * 0.06;
    sx = 1 - k * 0.04;
    hop = Math.abs(k) * h * 0.06;
  }
  hop += crew.hop * Math.abs(Math.sin(now / 120)) * h * 0.12;
  if (state.mood === "wave") rot = Math.sin(now / 160 + (who === "pip" ? 0 : 1.5)) * .09;
  if (state.mood === "puzzled") rot = (who === "bramble" ? 0.16 : -0.1) + Math.sin(now / 400) * 0.03;
  if (state.mood === "curious") rot = (who === "pip" ? 0.07 : 0.05) * (flip ? -1 : 1);
  const lean = state.mood === "curious" ? h * 0.02 : 0;
  // shadow
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.ellipse(x, y, w * 0.36, h * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  drawSprite(img, x + lean, y - hop, w, h, { flip, sx, sy, rot });
  ctx.save();
  if (rot) {
    // accessories follow tilt approximately
  }
  ctx.restore();
  if (laugh) {
    // rosy laugh cheeks boost
    ctx.save();
    ctx.fillStyle = "rgba(232, 110, 90, 0.28)";
    const dir = flip ? -1 : 1;
    ctx.beginPath();
    ctx.ellipse(x + dir * w * 0.2, y - hop - h * (who === "pip" ? 0.5 : 0.47), w * 0.09, h * 0.035, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawCar(pose, t, now) {
  const img = images["mailcar.webp"];
  if (!img) return;
  const w = 392 * pose.scale * CAR_SCALE;
  const h = w * (img.height / img.width);
  const flip = pose.facing < 0;
  const bounceY = Math.sin(now / 140) * 1.6 * Math.min(1, state.speed * 2);
  const x = pose.x;
  const y = pose.y + bounceY;
  // shadow
  ctx.save();
  ctx.fillStyle = "rgba(74, 48, 18, 0.30)";
  ctx.beginPath();
  ctx.ellipse(x, y + 2, w * 0.46, h * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // headlight cone
  const dir = pose.facing;
  const hx = x + dir * w * 0.47;
  const hy = y - h * 0.52;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const reach = w * (0.3 + state.headlight * 0.28);
  const grad = ctx.createRadialGradient(hx, hy, 2, hx + dir * reach * 0.5, hy, reach);
  grad.addColorStop(0, "rgba(255, 214, 130," + (0.04 + state.headlight * 0.08).toFixed(3) + ")");
  grad.addColorStop(1, "rgba(255, 200, 110, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(hx + dir * reach, hy - reach * 0.32);
  ctx.lineTo(hx + dir * reach, hy + reach * 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  drawSprite(img, x, y, w, h, { flip });

  // riders sit in the open cabin, drawn over the body so caps, faces and accessories read clearly
  const mh = 176 * pose.scale * CAR_SCALE;
  const seatY = y - h * 0.24;
  const pipX = x + dir * w * 0.09;
  const brambleX = x - dir * w * 0.125;
  drawMushroom("bramble", brambleX, seatY + mh * 0.03, mh * 0.94, flip, t, now);
  drawMushroom("pip", pipX, seatY, mh, flip, t, now);

  // spinning spokes hint: subtle rotating highlight on wheels
  if (state.speed > 0.05) {
    ctx.save();
    ctx.strokeStyle = "rgba(255, 220, 150, 0.28)";
    ctx.lineWidth = 1.5;
    const wheelR = h * 0.2;
    const wy = y - wheelR * 0.95;
    const phase = t * 40;
    for (const wx of [x - w * 0.36, x + w * 0.33]) {
      for (let i = 0; i < 3; i++) {
        const a = phase + (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(a) * wheelR * 0.7, wy - Math.sin(a) * wheelR * 0.7);
        ctx.lineTo(wx + Math.cos(a) * wheelR * 0.7, wy + Math.sin(a) * wheelR * 0.7);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  return { w, h };
}

function drawParticles() {
  for (const p of state.particles) {
    const k = p.life / p.ttl;
    const alpha = Math.max(0, 1 - k);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (p.kind === "puff") {
      ctx.fillStyle = "rgba(214, 226, 190, " + (0.35 * alpha).toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 + k * 1.6), 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === "firefly") {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255, 226, 140, " + (0.5 + 0.5 * Math.sin(p.life * 6)).toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(p.x + Math.sin(p.life * 2) * 8, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === "spore") {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "#f3c969";
      ctx.beginPath();
      ctx.arc(p.x, p.y - k * 20, p.size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === "note") {
      ctx.fillStyle = "#f1d28a";
      ctx.font = "600 " + Math.round(p.size * 3) + "px 'Fraunces', Georgia, serif";
      ctx.fillText(p.rot > 3 ? "♪" : "♫", p.x, p.y);
    } else if (p.kind === "question") {
      ctx.fillStyle = "#f1d28a";
      ctx.font = "650 " + Math.round(p.size * 1.6) + "px 'Fraunces', Georgia, serif";
      ctx.fillText("?", p.x, p.y);
    } else if (p.kind === "toot") {
      ctx.strokeStyle = "rgba(241, 210, 138, 0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 + k * 2), -0.8, 0.8);
      ctx.stroke();
    } else if (p.kind === "envelope") {
      drawLetter(p.x, p.y, p.size, p.rot);
    }
    ctx.restore();
  }
  for (const l of state.letters) {
    if (l.life < 0) continue;
    ctx.save();
    const k = Math.min(1, l.life / l.ttl);
    ctx.globalAlpha = Math.min(1, .35 + Math.max(0, l.life) * 8);
    drawLetter(l.x, l.y, activeScene === "mobile" ? 30 : 29, l.rot);
    ctx.restore();
  }
  const pinned = state.pinned || (state.pinned = readBoardLetters());
  pinned.slice(-BOARD_LETTER_CAP).forEach((entry, i) => {
    const slot = pinned2DSlot(i);
    ctx.save();
    drawLetter(slot.x, slot.y, activeScene === "mobile" ? 24 : 23, slot.rot);
    ctx.restore();
  });
}

function draw(now) {
  if (!dom) return;
  syncScene();
  if (pocket && pocket.render(now, state, activeScene, reducedMotion())) return;
  if (!ctx) resizeCanvas();
  if (!ctx) return;
  const canvas = dom.canvas;
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  // The painted sunlit noticeboard scene is the panel background (CSS); the canvas only carries the crew.
  ctx.save();
  ctx.setTransform(cw / STAGE_W, 0, 0, ch / STAGE_H, 0, 0);
  const t = now / 1000;
  const pose = carPose();

  drawCar(pose, t, now);

  drawParticles();
  ctx.restore();
}

function routeOpenHooks() {
  const api = window.MushroomNewsletter;
  if (!api || api.__outpostRouted) return;
  const originalClose = api.close;
  const routed = Object.freeze({
    ...api,
    open: (options = {}) => openOutpost(options),
    close: () => {
      const closedModal = originalClose();
      const closedOutpost = closeOutpost();
      return closedModal || closedOutpost;
    },
    __outpostRouted: true,
  });
  try {
    window.MushroomNewsletter = routed;
  } catch {
    /* If the global cannot be replaced, triggers still route via capture listeners. */
  }
}

function wantsDeepLink() {
  try {
    return new URLSearchParams(window.location.search).get("subscribe") === "1" || window.location.hash === "#subscribe";
  } catch {
    return false;
  }
}

function installInterceptors() {
  // Future [data-newsletter-trigger] buttons open the outpost instead of the legacy modal.
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button > 0) return;
    const source = event.target?.closest ? event.target : event.target?.parentElement;
    const trigger = source?.closest?.("[data-newsletter-trigger]");
    if (!trigger || trigger.disabled || trigger.getAttribute("aria-disabled") === "true") return;
    if (trigger.tagName === "A" && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openOutpost({ trigger });
  }, true);
  const onOpenEvent = (event) => {
    event.stopImmediatePropagation();
    const detail = event?.detail;
    openOutpost(detail && typeof detail === "object" && detail.trigger ? { trigger: detail.trigger } : {});
  };
  document.addEventListener("mushroom:newsletter-open", onOpenEvent, true);
  window.addEventListener("mushroom:newsletter-open", onOpenEvent, true);
}

export function initNewsletterOutpost() {
  if (typeof window === "undefined" || typeof document === "undefined" || !document.body) return null;
  if (booted) return window.MushroomOutpost;
  booted = true;
  buildDom();
  installInterceptors();
  routeOpenHooks();
  window.addEventListener("resize", () => {
    onLayoutResize();
    if (isOpen) {
      resizeCanvas();
      draw(performance.now());
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else if (isOpen) startLoop();
  });
  // If the legacy modal was opened by a deep link before this module loaded, swap to the outpost.
  const legacy = document.getElementById("msh-newsletter-dialog");
  const legacyOpen = legacy && legacy.closest(".msh-nl-overlay") && !legacy.closest(".msh-nl-overlay").hidden;
  if (legacyOpen) {
    window.MushroomNewsletter?.close?.();
    openOutpost();
  } else if (wantsDeepLink()) {
    openOutpost();
  }
  watchNewsEnvelope();
  // Warm the 3D module on idle, then pre-build the pocket while it is still closed, so the
  // first click only has to slide in an already-built scene.
  const idle = (fn) => (typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500));
  idle(() => {
    const mod = preloadPocketModule();
    if (mod) mod.then(() => idle(() => warmPocket())).catch(() => {});
  });
  window.MushroomOutpost = Object.freeze({
    open: openOutpost,
    close: closeOutpost,
    isOpen: isOutpostOpen,
    react: reactToClick,
    getState: () => ({ t: state.t, speed: state.speed, mood: state.mood, mode: state.mode, running: state.running, scene: activeScene, newsOpen, split: document.documentElement.classList.contains("msh-outpost-split"), pip: { headgear: state.pip.headgear, gear: state.pip.gear }, bramble: { headgear: state.bramble.headgear, gear: state.bramble.gear }, renderer: pocket ? "3d" : "2d", pocket: pocket ? pocket.info() : null }),
  });
  return window.MushroomOutpost;
}

function scheduleBoot() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const start = () => {
    const run = () => initNewsletterOutpost();
    if (wantsDeepLink()) run();
    else if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 2500 });
    else setTimeout(run, 900);
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}

scheduleBoot();
