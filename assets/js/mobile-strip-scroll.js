/**
 * Mobile horizontal menu strips: keep the active chip visible (on load, on
 * selection and after re-render) and flag strips that have more chips to the
 * right so CSS can draw a subtle edge fade. Mobile only (<= 768px).
 */
const STRIP_SELECTOR = [
  ".v3-desk-nav", ".vi-arena-filters", ".cards-group-tabs", ".map-filters", ".v2-map-side-tabs",
  ".v3-mb-pills", ".v3-hazard-filters", ".wb-ctrl-group", ".v3-explore-desks", ".mode-toggle",
  ".v3-rank-tiers", ".v3-sector-pills", ".cmc-views", ".cmc-sorts", ".feed-chips", ".bulk-pill-bar",
  ".ah-seg-group", ".ah-format-tabs", ".ah-sample-chips", ".agent-json-tabs", ".ah-telemetry-strip",
  ".rm-region-pills", ".rm-genre-strip", ".rm-mode-toggle", ".vi-ability-btns", ".v3-rank-right", "nav.hub-nav",
].join(",");
const ACTIVE_SELECTOR = ".on, .is-active, .active, [aria-current='page'], [aria-current='true'], [aria-selected='true'], [aria-pressed='true']";
const mq = window.matchMedia("(max-width: 768px)");
const lastActive = new WeakMap();
let queued = false;

function activeChild(strip) {
  for (const child of strip.children) {
    if (child.matches(ACTIVE_SELECTOR)) return child;
    const inner = child.querySelector(ACTIVE_SELECTOR);
    if (inner) return child;
  }
  return null;
}

function revealActive(strip, force) {
  const active = activeChild(strip);
  if (!active) return;
  if (!force && lastActive.get(strip) === active) return;
  lastActive.set(strip, active);
  const s = strip.getBoundingClientRect();
  const a = active.getBoundingClientRect();
  const pad = 12;
  if (a.left < s.left + pad) strip.scrollLeft -= s.left + pad - a.left;
  else if (a.right > s.right - pad - 14) strip.scrollLeft += a.right - (s.right - pad - 14);
}

function updateFade(strip) {
  const more = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 4;
  strip.classList.toggle("msh-hscroll-more", more);
}

function sync(force = false) {
  queued = false;
  const mobile = mq.matches;
  document.querySelectorAll(STRIP_SELECTOR).forEach((strip) => {
    if (!mobile) {
      strip.classList.remove("msh-hscroll-more");
      return;
    }
    if (strip.clientWidth === 0) return;
    if (strip.scrollWidth > strip.clientWidth + 2) revealActive(strip, force);
    updateFade(strip);
  });
}

function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => sync(false));
}

if (typeof document !== "undefined") {
  const start = () => {
    sync(true);
    const root = document.body;
    new MutationObserver(schedule).observe(root, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["class", "aria-current", "aria-selected", "aria-pressed", "hidden"],
    });
    document.addEventListener("scroll", (e) => {
      const t = e.target;
      if (t instanceof Element && t.matches(STRIP_SELECTOR)) updateFade(t);
    }, true);
    document.addEventListener("click", (e) => {
      const strip = e.target instanceof Element ? e.target.closest(STRIP_SELECTOR) : null;
      if (strip && mq.matches) setTimeout(() => { revealActive(strip, true); updateFade(strip); }, 60);
    }, true);
    window.addEventListener("resize", () => sync(true));
    window.addEventListener("hashchange", () => setTimeout(() => sync(true), 80));
    mq.addEventListener?.("change", () => sync(true));
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}

export { STRIP_SELECTOR };
