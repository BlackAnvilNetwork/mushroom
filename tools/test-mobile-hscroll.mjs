#!/usr/bin/env node
/** Mobile polish checks: swipeable horizontal menus, flush dock caps, compact Winners/Losers. */
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(join(ROOT, p), "utf8");
let failures = 0;
const check = (ok, msg) => {
  if (ok) console.log(`  ok   ${msg}`);
  else { failures++; console.error(`  FAIL ${msg}`); }
};

const theme = await read("assets/css/site-theme.css");
const bundle = await read("assets/css/bundle.min.css");
const index = await read("index.html");
const helper = await read("assets/js/mobile-strip-scroll.js");

const marker = "/* ---- Mobile polish: swipeable horizontal menus";
const start = theme.indexOf(marker);
check(start > 0, "mobile polish block exists in site-theme.css");
const block = theme.slice(start);
check(/^\s*\/\*[^*]*\*\/\s*@media \(max-width: 768px\)/.test(block), "mobile polish block is scoped to @media (max-width: 768px)");
// Block must be a single media query: count braces.
let depth = 0, closed = false;
for (const ch of block.slice(block.indexOf("@media"))) {
  if (ch === "{") depth++;
  else if (ch === "}") { depth--; if (depth === 0) { closed = true; break; } }
}
check(closed && block.slice(block.indexOf("@media")).trim().endsWith("}"), "mobile polish rules all live inside the mobile media query");

const strips = [
  ".v3-desk-nav", ".vi-arena-filters", ".v3-explore-desks", ".v3-rank-tiers", ".v3-rank-right", ".mode-toggle",
  ".cmc-views", ".cmc-sorts", ".feed-chips", ".bulk-pill-bar", ".ah-format-tabs", ".ah-sample-chips",
  ".ah-seg-group", ".rm-region-pills", ".rm-genre-strip", ".vi-ability-btns",
];
for (const s of strips) check(block.includes(s), `strip ${s} covered by mobile scroll rule`);
for (const decl of [
  "flex-wrap: nowrap !important", "overflow-x: auto !important", "overscroll-behavior-x: contain",
  "touch-action: pan-x pan-y", "-webkit-overflow-scrolling: touch", "scrollbar-width: none !important",
  "flex: 0 0 auto !important", "white-space: nowrap !important",
]) check(block.includes(decl), `declares ${decl}`);
check(/\.msh-hscroll-more\s*\{[^}]*mask-image:\s*linear-gradient\(to right/.test(block), "right-edge fade mask for overflowing strips");
check(bundle.includes("msh-hscroll-more") && bundle.includes("pan-x pan-y"), "bundle.min.css rebuilt with mobile strip rules");

check(index.includes('src="./assets/js/mobile-strip-scroll.js"'), "index.html loads mobile-strip-scroll.js");
check(helper.includes("v3-explore-desks") && helper.includes("scrollLeft"), "helper scrolls the active chip (incl. Grants desk) into view");
check(helper.includes("max-width: 768px"), "helper only acts on mobile");

check(/\.v2-mobile-dock button::before\s*\{\s*top:\s*-5px !important/.test(block), "inactive dock caps lowered onto the buttons");
check(/\.v2-mobile-dock button\[aria-current="page"\]::before\s*\{\s*top:\s*-9px !important/.test(block), "active dock cap lowered onto the button");

check(/\.vi-winners-ribbon\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\) !important/.test(block), "Winners/Losers side by side on mobile");
check(/\.vi-ribbon-track\s*\{\s*height:\s*3px !important/.test(block), "Winners/Losers bars thinned to 3px");

// Desktop untouched: the dock cap rules outside the block keep their original offsets.
const desktop = theme.slice(0, start);
check(/\.v2-mobile-dock button::before \{[\s\S]*?top: -18px !important/.test(desktop), "base dock cap offset unchanged");

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log("\nmobile hscroll checks passed");
