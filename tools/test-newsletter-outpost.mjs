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
} from "../assets/js/newsletter-outpost.js";
import { validateEmail } from "../assets/js/kit-newsletter.js";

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
  assert.match(css, /@media \(max-width: 640px\)/);
});
