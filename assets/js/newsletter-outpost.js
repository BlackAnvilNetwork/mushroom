// Mushroom Post Outpost — left-edge live-edge lumber newsletter panel.
// Wires into the Kit newsletter module (assets/js/kit-newsletter.js) without
// changing its public API: submissions go through subscribeToKit(), and the
// module's open/close hooks are routed here by kit-newsletter.js.

import {
  KIT_NEWSLETTER_CONFIG,
  validateEmail,
  subscribeToKit,
  isNewsletterSubscribed,
} from "./kit-newsletter.js";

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

const STAGE_W = 1120;
const STAGE_H = 630;
const LOOP = { cx: 560, cy: 338, rx: 345, ry: 122 };
const FRONT = Math.PI / 2; // bottom of the loop, nearest the viewer
const MAILBOX = Math.PI * 0.98; // left-front, beside the mailbox

let booted = false;
let dom = null;
let isOpen = false;
let previousFocus = null;
let assetsPromise = null;
const images = {};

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
    "outpost-backdrop.webp", "outpost-foreground.webp", "pip.webp", "bramble.webp", "mailcar.webp",
    ...HEADGEAR.map((h) => "acc-" + h.id + ".webp"),
    ...GEAR.filter((g) => g.id !== "letter").map((g) => "acc-" + g.id + ".webp"),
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
    '<div class="msh-outpost-slab" aria-hidden="true"></div>',
    '<button type="button" class="msh-outpost-close" aria-label="Close the Mushroom Post Outpost"><span aria-hidden="true">×</span></button>',
    '<div class="msh-outpost-inner">',
    '<figure class="msh-outpost-stage">',
    '<canvas class="msh-outpost-canvas" width="1120" height="630" role="img" aria-label="Pip and Bramble, two mushroom mail carriers, driving their little mail car around the Mushroom Post Outpost. Click them for a reaction." tabindex="0"></canvas>',
    '<figcaption class="msh-outpost-caption" aria-live="polite">Pip &amp; Bramble are on the evening mail run</figcaption>',
    '</figure>',
    '<p class="msh-outpost-kicker"><img src="./assets/img/ui/brand-crest.webp" alt="" aria-hidden="true" width="18" height="29" decoding="async">Mushroom Post Outpost · Forest Newsroom</p>',
    '<h2 id="msh-outpost-title" class="msh-outpost-title">Subscribe to Mushroom Newsletter</h2>',
    '<svg class="msh-outpost-rule" viewBox="0 0 420 10" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M2 6 C 60 2, 120 9, 190 5 S 320 2, 418 6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
    '<p id="msh-outpost-desc" class="msh-outpost-desc">Dispatches from the forest desk — the stories behind the signals, hand-delivered to your inbox.</p>',
    '<p class="msh-outpost-returning" hidden>A signup was already sent from this browser. If you haven\'t confirmed it, check your inbox.</p>',
    '<form class="msh-outpost-form" method="post" action="' + KIT_NEWSLETTER_CONFIG.endpoint + '" accept-charset="UTF-8" novalidate>',
    '<div class="msh-outpost-field"><label for="msh-outpost-email">Email address</label>',
    '<input id="msh-outpost-email" name="email_address" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com" maxlength="254" required aria-describedby="msh-outpost-feedback msh-outpost-consent"></div>',
    '<button type="button" class="msh-outpost-name-toggle" aria-expanded="false" aria-controls="msh-outpost-name-wrap">+ Add your first name <span>(optional)</span></button>',
    '<div class="msh-outpost-field msh-outpost-name-wrap" id="msh-outpost-name-wrap" hidden><label for="msh-outpost-name">First name <span>(optional)</span></label><input id="msh-outpost-name" name="fields[first_name]" type="text" autocomplete="given-name" maxlength="100"></div>',
    '<div class="msh-outpost-honeypot" aria-hidden="true"><label for="msh-outpost-website">Leave this field empty</label><input id="msh-outpost-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>',
    '<button type="submit" class="msh-outpost-cta"><span class="msh-outpost-cta-art" aria-hidden="true"></span><span class="msh-outpost-cta-label">Subscribe to Dispatches</span></button>',
    '<p id="msh-outpost-feedback" class="msh-outpost-feedback" role="status" aria-live="polite" aria-atomic="true" hidden></p>',
    '<p id="msh-outpost-consent" class="msh-outpost-consent">Double opt-in: Kit emails you a link to confirm. Unsubscribe anytime.</p>',
    '</form>',
    '<div class="msh-outpost-success" hidden><div role="status" aria-live="polite" aria-atomic="true"><h3>Almost there — check your inbox.</h3><p>Follow the confirmation link in your email to complete your subscription. If you don\'t see it, check your spam folder.</p></div></div>',
    '<div class="msh-outpost-crew" aria-live="polite"><span class="msh-outpost-crew-title">Tonight\'s mail crew</span><span class="msh-outpost-crew-row" data-crew="pip"></span><span class="msh-outpost-crew-row" data-crew="bramble"></span><span class="msh-outpost-crew-hint">Click the diorama to make them laugh, toot the horn, or swap accessories.</span></div>',
    '<p class="msh-outpost-fallback">Prefer Kit? <a href="' + KIT_NEWSLETTER_CONFIG.hostedUrl + '" target="_blank" rel="noopener noreferrer">Open the hosted signup form<span class="msh-outpost-sr"> (opens in a new tab)</span></a>.</p>',
    '</div>',
  ].join("");

  document.body.append(tab, scrim, panel);

  dom = {
    tab, scrim, panel,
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
    close: panel.querySelector(".msh-outpost-close"),
  };
  wireDom();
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

function swapAccessories(who, announce = true) {
  const crew = who === "bramble" ? state.bramble : state.pip;
  const name = who === "bramble" ? "Bramble" : "Pip";
  const hatTurn = (state.deliveries + state.clicks) % 2 === 0;
  if (hatTurn || who === "pip") {
    const next = nextAccessory(HEADGEAR, crew.headgear);
    crew.headgear = next.id;
    if (announce) setCaption(name + " swapped to " + (next.id === "goggles" ? "brass aviator goggles" : "the " + next.label));
  } else {
    const next = nextAccessory(GEAR, crew.gear);
    crew.gear = next.id;
    if (announce) setCaption(name + " picked up the " + next.label);
  }
  crew.hop = 1;
}

function reactToClick() {
  const reaction = pickClickReaction(state.clicks++);
  const pose = carPose();
  if (reaction === "laugh") {
    setMood("laugh", 2.6);
    spawn("note", pose.x, pose.y - 90 * pose.scale, 5, { vy: 40, spread: 80 });
    setCaption("Pip and Bramble burst out laughing");
  } else if (reaction === "horn") {
    setMood("laugh", 2);
    state.bramble.gear = "horn";
    spawn("toot", pose.x + pose.facing * 60, pose.y - 40, 4, { dx: pose.facing * 40, vy: 10 });
    setCaption("Bramble laughs & rings the post horn");
  } else if (reaction === "swap") {
    const who = state.clicks % 4 === 3 ? "bramble" : "pip";
    swapAccessories(who);
    setMood("wave", 1.8);
  } else {
    state.mode = "victory";
    state.modeUntil = performance.now() + 3200;
    state.targetSpeed = 1.25;
    setMood("celebrate", 3.2);
    spawn("spore", pose.x, pose.y - 60, 18, { vy: 60, spread: 120, ttl: 2.2 });
    setCaption("Victory lap around the post!");
  }
  startLoop();
  draw(performance.now());
}

function wireDom() {
  const d = dom;
  d.tab.addEventListener("click", () => (isOpen ? closeOutpost() : openOutpost({ trigger: d.tab })));
  d.tab.addEventListener("pointerenter", () => d.tab.classList.add("is-peeking"));
  d.tab.addEventListener("pointerleave", () => d.tab.classList.remove("is-peeking"));
  d.tab.addEventListener("focus", () => d.tab.classList.add("is-peeking"));
  d.tab.addEventListener("blur", () => d.tab.classList.remove("is-peeking"));
  d.close.addEventListener("click", () => closeOutpost());
  d.scrim.addEventListener("click", () => closeOutpost());

  d.nameToggle.addEventListener("click", () => {
    const show = d.nameWrap.hidden;
    d.nameWrap.hidden = !show;
    d.nameToggle.setAttribute("aria-expanded", String(show));
    if (show) d.name.focus({ preventScroll: true });
  });

  d.email.addEventListener("focus", () => {
    setMood("curious", 0);
    state.stopAt = FRONT;
    state.lookTarget = 0.2;
    setCaption("Pip and Bramble lean in to watch you write");
    startLoop();
  });
  d.email.addEventListener("input", () => {
    d.email.removeAttribute("aria-invalid");
    if (d.form.dataset.state === "error") setFormState("idle");
    const len = d.email.value.length;
    state.lookTarget = Math.max(-1, Math.min(1, (len - 10) / 12));
    setMood("curious", 0);
    if (len > 0) setCaption("Pip and Bramble lean in to watch you write");
    startLoop();
  });
  d.email.addEventListener("blur", () => {
    if (state.mood === "curious") setMood("happy", 0.1);
    state.stopAt = null;
    state.lookTarget = 0;
  });
  d.name.addEventListener("focus", () => setMood("curious", 0));

  const ctaHover = (on) => {
    state.headlightTarget = on ? 1 : 0.55;
    state.bramble.holdLetter = on ? 1 : 0;
    if (on && state.mood !== "celebrate") {
      setMood("wave", 1.2);
      setCaption("Bramble holds up a wax-sealed letter, ready to mail");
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
  d.ctaLabel.textContent = busy ? "Sending by mail car…" : "Subscribe to Dispatches";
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
  state.mode = "zip";
  state.targetSpeed = 1.6;
  state.stopAt = null;
  setMood("wave", 0);
  setCaption("The mail car speeds off to deliver your signup");
  startLoop();
  const result = await subscribeToKit(input);
  if (result.ok || result.status === "spam") {
    d.form.reset();
    d.email.removeAttribute("aria-invalid");
    showSuccess();
    state.mode = "deliver";
    state.stopAt = MAILBOX;
    state.targetSpeed = 1.1;
    setCaption("Delivered! Pip and Bramble celebrate your signup");
  } else {
    setFormState("error", result.message || "Something went wrong. Please try again.", result.fallbackUrl);
    if (result.field === "email") d.email.setAttribute("aria-invalid", "true");
    state.mode = "cruise";
    state.targetSpeed = 0.22;
    setMood("puzzled", 3.2);
    const pose = carPose();
    spawn("question", pose.x, pose.y - 110 * pose.scale, 1, { vy: 18, ttl: 2.2, size: 22 });
    setCaption("The mail car hit a bump — please try again");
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
  previousFocus = options?.trigger instanceof Element ? options.trigger : document.activeElement;
  const d = dom;
  d.returning.hidden = d.form.dataset.state === "success" || !isNewsletterSubscribed();
  d.scrim.hidden = false;
  requestAnimationFrame(() => {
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
  loadAssets().then(() => {
    resizeCanvas();
    // arrival: start from the back and roll to the front with a bounce
    if (!reducedMotion()) {
      state.t = FRONT - 1.15;
      state.mode = "arrive";
      state.stopAt = FRONT;
      state.targetSpeed = 0.9;
    }
    setMood("wave", 2.2);
    if (document.activeElement === d.email && d.email.value) setCaption("Pip and Bramble lean in to watch you write");
    else if (document.activeElement === d.email) {
      setMood("curious", 0);
      setCaption("Pip and Bramble lean in to watch you write");
    } else setCaption("Welcome to the Mushroom Post Outpost!");
    startLoop();
    draw(performance.now());
  });
  resizeCanvas();
  const focusTarget = d.form.hidden ? d.close : d.email;
  setTimeout(() => focusTarget.focus({ preventScroll: true }), reducedMotion() ? 0 : 380);
  return true;
}

export function closeOutpost() {
  if (!dom || !isOpen) return false;
  isOpen = false;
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
  setTimeout(() => {
    if (!isOpen) d.scrim.hidden = true;
    if (back && typeof back.focus === "function") back.focus({ preventScroll: true });
  }, reducedMotion() ? 0 : 420);
  return true;
}

export function isOutpostOpen() {
  return isOpen;
}

let ctx = null;
let dpr = 1;

function resizeCanvas() {
  if (!dom) return;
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
  } else if (state.mood === "curious") {
    // brake near the front while the visitor writes
    const ahead = (angleDiff(FRONT, state.t) + Math.PI * 2) % (Math.PI * 2);
    if (ahead < 0.6) desired = 0.22 * (ahead / 0.6);
    if (ahead < 0.02 || ahead > Math.PI * 1.98) desired = 0;
  }
  if (state.mode === "delivered" || state.mode === "mailboxPause") desired = 0;
  if (state.mode === "mailboxPause" && state.modeUntil && now > state.modeUntil - 10) {
    state.stopAt = null;
  }
  state.speed += (desired - state.speed) * Math.min(1, dt * 4);
  state.t = (state.t + state.speed * dt) % (Math.PI * 2);

  // periodic mailbox delivery while cruising
  if (state.mode === "cruise" && state.stopAt === null && state.mood !== "curious") {
    const ahead = (angleDiff(MAILBOX, state.t) + Math.PI * 2) % (Math.PI * 2);
    if (ahead < 0.03 && state.speed > 0.1) {
      state.stopAt = MAILBOX;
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
    spawn("firefly", 120 + Math.random() * 880, 120 + Math.random() * 380, 1, { vy: 6, ttl: 3.5, size: 3 });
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
    const k = Math.min(1, l.life / l.ttl);
    l.x = l.sx + (l.tx - l.sx) * k;
    l.y = l.sy + (l.ty - l.sy) * k - Math.sin(k * Math.PI) * 70;
    l.rot = Math.sin(l.life * 9) * 0.4;
  }
  state.letters = state.letters.filter((l) => l.life < l.ttl + 0.25);
}

function deliverLetter(celebrate = true) {
  const pose = carPose();
  state.letters.push({ sx: pose.x, sy: pose.y - 50 * pose.scale, tx: 548, ty: 318, x: pose.x, y: pose.y, life: 0, ttl: 0.9, rot: 0 });
  state.flagTarget = 1;
  state.deliveries++;
  state.bramble.wave = 1;
  if (celebrate) {
    setMood("celebrate", 3);
    setTimeout(() => {
      spawn("spore", 560, 300, 26, { vy: 70, spread: 220, ttl: 2.6, size: 7 });
      spawn("envelope", 560, 320, 8, { vy: 80, spread: 200, ttl: 2.8, size: 16 });
    }, 700);
  } else {
    setMood("laugh", 1.8);
    spawn("note", pose.x, pose.y - 80, 3, { vy: 36, spread: 60 });
  }
  if (state.deliveries % 2 === 0) swapAccessories(state.deliveries % 4 === 0 ? "bramble" : "pip", false);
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

function drawAccessory(crew, who, x, y, h, flip, t) {
  // x,y = feet center; h = mushroom height
  const dir = flip ? -1 : 1;
  const hat = images["acc-" + crew.headgear + ".webp"];
  const anchors = who === "pip"
    ? { hatY: 0.80, hatX: -0.02, hatW: 0.62, eyeY: 0.62, neckY: 0.47, handX: 0.30, handY: 0.36 }
    : { hatY: 0.93, hatX: 0.0, hatW: 0.5, eyeY: 0.56, neckY: 0.44, handX: 0.32, handY: 0.34 };
  if (crew.headgear === "goggles") {
    const gw = h * 0.42;
    drawSprite(hat, x + dir * h * 0.06, y - h * anchors.eyeY + gw * 0.2, gw, gw * (hat ? hat.height / hat.width : 0.45), { flip });
  } else if (!(who === "pip" && crew.headgear === "postalcap")) {
    const hw = h * anchors.hatW;
    const hh = hw * (hat ? hat.height / hat.width : 0.6);
    drawSprite(hat, x + dir * h * anchors.hatX, y - h * anchors.hatY + hh * (crew.headgear === "leafhood" ? 0.55 : 0.35), hw, hh, { flip, rot: dir * -0.08 });
  }
  const gearImg = crew.gear === "letter" ? null : images["acc-" + crew.gear + ".webp"];
  const bob = Math.sin(t * 3) * h * 0.01;
  if (crew.gear === "scarf") {
    const w = h * 0.34;
    drawSprite(gearImg, x, y - h * anchors.neckY + w * 0.55 + bob, w, w * (gearImg ? gearImg.height / gearImg.width : 0.9), { flip });
  } else if (crew.gear === "satchel") {
    if (who === "pip") {
      const w = h * 0.3;
      drawSprite(gearImg, x - dir * h * 0.2, y - h * 0.12 + w * 0.9, w, w * (gearImg ? gearImg.height / gearImg.width : 0.8), { flip });
    }
  } else if (crew.gear === "letter" || crew.holdLetter > 0.5) {
    drawLetter(x + dir * h * anchors.handX, y - h * (anchors.handY + 0.12) + bob, h * 0.26, -0.15 * dir);
  } else if (gearImg) {
    const w = h * (crew.gear === "lantern" ? 0.22 : 0.28);
    const gx = x + dir * h * (anchors.handX + 0.04);
    const gy = y - h * (crew.gear === "lantern" ? 0.2 : 0.16);
    if (crew.gear === "lantern") {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(gx, gy - w, 0, gx, gy - w, w * 2.2);
      g.addColorStop(0, "rgba(255, 206, 110, 0.45)");
      g.addColorStop(1, "rgba(255, 206, 110, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(gx, gy - w, w * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    drawSprite(gearImg, gx, gy + w * 0.9, w, w * (gearImg.height / gearImg.width), { flip, rot: crew.gear === "horn" ? -0.2 * dir : 0 });
  }
  if (crew.holdLetter > 0.5 && crew.gear !== "letter") {
    drawLetter(x + dir * h * anchors.handX, y - h * (anchors.handY + 0.1), h * 0.26, -0.15 * dir);
  }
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
  ctx.translate(x + lean, y - hop);
  ctx.rotate(rot);
  ctx.translate(-(x + lean), -(y - hop));
  drawAccessory(crew, who, x + lean, y - hop, h, flip, t);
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
  const w = 392 * pose.scale;
  const h = w * (img.height / img.width);
  const flip = pose.facing < 0;
  const bounceY = Math.sin(now / 140) * 1.6 * Math.min(1, state.speed * 2);
  const x = pose.x;
  const y = pose.y + bounceY;
  // shadow
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.32)";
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
  grad.addColorStop(0, "rgba(255, 214, 130," + (0.16 + state.headlight * 0.34).toFixed(3) + ")");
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
  const mh = 176 * pose.scale;
  const seatY = y - h * 0.24;
  const pipX = x + dir * w * 0.075;
  const brambleX = x - dir * w * 0.105;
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
    ctx.save();
    ctx.globalAlpha = l.life > l.ttl ? Math.max(0, 1 - (l.life - l.ttl) / 0.25) : 1;
    drawLetter(l.x, l.y, 22, l.rot);
    ctx.restore();
  }
}

function drawFlag() {
  if (state.flag < 0.02) return;
  // mailbox flag near (612, 290) in 1280-space -> 535, 254 in 1120-space; draw a small raised flag accent
  const x = 535, y = 262;
  ctx.save();
  ctx.globalAlpha = Math.min(1, state.flag);
  ctx.translate(x, y + (1 - state.flag) * 14);
  ctx.strokeStyle = "#3b2a1a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -22);
  ctx.stroke();
  ctx.fillStyle = "#c8452f";
  ctx.beginPath();
  ctx.moveTo(0, -22);
  ctx.lineTo(16, -17);
  ctx.lineTo(0, -12);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function draw(now) {
  if (!dom) return;
  if (!ctx) resizeCanvas();
  if (!ctx) return;
  const canvas = dom.canvas;
  ctx.setTransform(canvas.width / STAGE_W, 0, 0, canvas.height / STAGE_H, 0, 0);
  ctx.clearRect(0, 0, STAGE_W, STAGE_H);
  const bg = images["outpost-backdrop.webp"];
  if (bg) ctx.drawImage(bg, 0, 0, STAGE_W, STAGE_H);
  else {
    ctx.fillStyle = "#0d1317";
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  }
  const t = now / 1000;
  const pose = carPose();
  const fg = images["outpost-foreground.webp"];
  if (pose.behind) {
    drawCar(pose, t, now);
    if (fg) ctx.drawImage(fg, 381, 3, 349, 396);
  } else {
    if (fg) ctx.drawImage(fg, 381, 3, 349, 396);
    drawFlag();
    drawCar(pose, t, now);
  }
  if (pose.behind) drawFlag();
  drawParticles();
  // vignette to blend into lumber
  const vg = ctx.createRadialGradient(STAGE_W / 2, STAGE_H / 2, STAGE_H * 0.42, STAGE_W / 2, STAGE_H / 2, STAGE_W * 0.62);
  vg.addColorStop(0, "rgba(8, 12, 14, 0)");
  vg.addColorStop(1, "rgba(8, 12, 14, 0.55)");
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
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
  window.MushroomOutpost = Object.freeze({
    open: openOutpost,
    close: closeOutpost,
    isOpen: isOutpostOpen,
    react: reactToClick,
    getState: () => ({ t: state.t, speed: state.speed, mood: state.mood, mode: state.mode, pip: { headgear: state.pip.headgear, gear: state.pip.gear }, bramble: { headgear: state.bramble.headgear, gear: state.bramble.gear } }),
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
