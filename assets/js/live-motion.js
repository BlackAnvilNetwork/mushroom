// ============================================================================
// Mushroom — Live Motion & Recalculation Telemetry (zero dependencies)
// "If something recalculates, show the recalculation.
//  If something happens, show it happening."
// Respects prefers-reduced-motion: reduce.
// ============================================================================

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const prevValues = new Map();
let pulseDotEl = null;
let pulseTextEl = null;
let pulseMetaEl = null;
let progressFillEl = null;
let headerBeamEl = null;
let sweepStartMs = 0;
let pulseResetTimer = null;
let initialized = false;

export function initLiveMotion() {
  if (initialized || typeof document === "undefined") return;
  initialized = true;

  const header = document.querySelector("header.top");
  if (header && !header.querySelector(".lm-sweep-track")) {
    const track = document.createElement("div");
    track.className = "lm-sweep-track";
    track.setAttribute("aria-hidden", "true");
    progressFillEl = document.createElement("div");
    progressFillEl.className = "lm-sweep-fill";
    headerBeamEl = document.createElement("div");
    headerBeamEl.className = "lm-sweep-beam";
    track.append(progressFillEl, headerBeamEl);
    header.append(track);
  }

  const tabs = document.querySelector("nav.tabs");
  if (tabs && !tabs.querySelector(".lm-pulse")) {
    const pulse = document.createElement("div");
    pulse.className = "lm-pulse";
    pulse.setAttribute("role", "status");
    pulse.setAttribute("aria-live", "polite");

    pulseDotEl = document.createElement("span");
    pulseDotEl.className = "lm-dot is-live";
    pulseDotEl.setAttribute("aria-hidden", "true");

    pulseTextEl = document.createElement("span");
    pulseTextEl.className = "lm-pulse-text";
    pulseTextEl.textContent = "Observatory live";

    pulseMetaEl = document.createElement("span");
    pulseMetaEl.className = "lm-pulse-meta";
    pulseMetaEl.textContent = "";

    pulse.append(pulseDotEl, pulseTextEl, pulseMetaEl);
    tabs.append(pulse);
  }
}

export function updateSweepProgress(remainingMs, totalMs = 900000) {
  initLiveMotion();
  if (!progressFillEl || !Number.isFinite(remainingMs) || totalMs <= 0) return;
  const elapsed = Math.max(0, Math.min(totalMs, totalMs - remainingMs));
  const pct = (elapsed / totalMs) * 100;
  progressFillEl.style.transform = `scaleX(${(pct / 100).toFixed(4)})`;
}

export function emitEvent(text, { tone = "live", meta = "", durationMs = 4500 } = {}) {
  initLiveMotion();
  if (!pulseTextEl || !pulseDotEl) return;

  pulseDotEl.className = `lm-dot is-${tone}`;
  pulseTextEl.textContent = text;
  if (pulseMetaEl) pulseMetaEl.textContent = meta || "";

  const pulse = pulseTextEl.parentElement;
  if (pulse && !prefersReducedMotion()) {
    pulse.classList.remove("lm-pulse-tick");
    void pulse.offsetWidth;
    pulse.classList.add("lm-pulse-tick");
  }

  if (pulseResetTimer) clearTimeout(pulseResetTimer);
  if (tone !== "busy" && durationMs > 0) {
    pulseResetTimer = setTimeout(() => {
      if (pulseDotEl) pulseDotEl.className = "lm-dot is-live";
    }, durationMs);
  }
}

export function beginSweep(label = "Recalculating desks…") {
  initLiveMotion();
  sweepStartMs = performance.now();
  const header = document.querySelector("header.top");
  if (header) header.classList.add("lm-is-sweeping");
  document.documentElement.classList.add("lm-sweeping-active");
  emitEvent(label, { tone: "busy", meta: "live sweep", durationMs: 0 });
}

export function endSweep(summary = "Synced", extraMeta = "") {
  initLiveMotion();
  const elapsed = sweepStartMs > 0 ? Math.max(1, Math.round(performance.now() - sweepStartMs)) : null;
  sweepStartMs = 0;
  const header = document.querySelector("header.top");
  if (header) header.classList.remove("lm-is-sweeping");
  document.documentElement.classList.remove("lm-sweeping-active");

  const meta = extraMeta || (elapsed != null ? `${elapsed}ms` : "");
  emitEvent(summary, { tone: "synced", meta, durationMs: 5000 });
}

/**
 * Trigger a visible hairline recalculation sweep + micro-readout + fast row settle.
 */
export function triggerRecalc({
  scopeEl = null,
  label = "Recalculated",
  count = null,
  unit = "items",
  durationMs = null,
  settleSelector = null,
} = {}) {
  initLiveMotion();
  const target = scopeEl || document.querySelector("main#main");
  const ms = durationMs != null ? Math.max(1, Math.round(durationMs)) : null;
  const countStr = count != null ? `${Number(count).toLocaleString("en-US")} ${unit}` : "";
  const parts = [label, countStr, ms != null ? `${ms}ms` : ""].filter(Boolean);
  const readout = parts.join(" · ");

  emitEvent(label, {
    tone: "recalc",
    meta: [countStr, ms != null ? `${ms}ms` : ""].filter(Boolean).join(" · "),
    durationMs: 3600,
  });

  if (target) {
    // Hairline sweep beam on the scope container
    target.classList.remove("lm-recalc-sweep");
    void target.offsetWidth;
    target.classList.add("lm-recalc-sweep");
    setTimeout(() => target.classList.remove("lm-recalc-sweep"), 680);

    // Inline micro-readout if a rank-bar or recalc slot exists inside target
    const slot =
      target.querySelector(".lm-recalc-readout") ||
      document.querySelector("main#main .lm-recalc-readout");
    if (slot) {
      slot.textContent = readout;
      slot.classList.remove("lm-flash-recalc");
      void slot.offsetWidth;
      slot.classList.add("lm-flash-recalc");
    }

    // Subtle fast settle on first 8 visible cards/rows
    if (!prefersReducedMotion() && settleSelector) {
      const items = target.querySelectorAll(settleSelector);
      const limit = Math.min(items.length, 8);
      for (let i = 0; i < limit; i++) {
        const item = items[i];
        item.style.setProperty("--lm-stagger", `${i * 18}ms`);
        item.classList.remove("lm-settle");
        void item.offsetWidth;
        item.classList.add("lm-settle");
      }
    }
  }
}

/**
 * Parse the first number in a string so we can smoothly tween tabular-nums values.
 */
function parseNumericToken(str) {
  const s = String(str ?? "");
  const m = s.match(/(-?\d[\d,]*(?:\.\d+)?)/);
  if (!m) return null;
  const raw = m[1];
  const val = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(val)) return null;
  const decimals = raw.includes(".") ? raw.split(".")[1].length : 0;
  const hasCommas = raw.includes(",");
  const idx = m.index ?? 0;
  return {
    val,
    decimals,
    hasCommas,
    prefix: s.slice(0, idx),
    suffix: s.slice(idx + raw.length),
  };
}

function formatToken(num, decimals, hasCommas) {
  if (hasCommas) {
    return num.toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return num.toFixed(decimals);
}

/**
 * Animate any elements with [data-lm-key] inside root when their numeric values change
 * (or flash them on forced recalculation).
 */
export function reconcileLiveNumbers(root = document, { forceFlash = false } = {}) {
  if (!root) return;
  const nodes = root.querySelectorAll("[data-lm-key]");
  const reduced = prefersReducedMotion();

  for (const el of nodes) {
    const key = el.getAttribute("data-lm-key");
    if (!key) continue;
    const nextText = (el.textContent || "").trim();
    const prevText = prevValues.get(key);
    prevValues.set(key, nextText);

    if (prevText === undefined) {
      if (forceFlash) {
        applyFlash(el, "recalc");
      }
      continue;
    }

    if (prevText === nextText) {
      if (forceFlash) applyFlash(el, "recalc");
      continue;
    }

    const prevTok = parseNumericToken(prevText);
    const nextTok = parseNumericToken(nextText);
    if (!prevTok || !nextTok || prevTok.val === nextTok.val) {
      applyFlash(el, "recalc");
      continue;
    }

    const dir = nextTok.val > prevTok.val ? "up" : "down";
    applyFlash(el, dir);

    if (reduced) continue;

    const startVal = prevTok.val;
    const endVal = nextTok.val;
    const duration = 320;
    const startTime = performance.now();

    const step = (now) => {
      if (!el.isConnected) return;
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = startVal + (endVal - startVal) * eased;
      el.textContent = `${nextTok.prefix}${formatToken(cur, nextTok.decimals, nextTok.hasCommas)}${nextTok.suffix}`;
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        el.textContent = nextText;
      }
    };
    requestAnimationFrame(step);
  }
}

export function applyFlash(el, tone = "recalc") {
  if (!el) return;
  const cls = tone === "up" ? "lm-flash-up" : tone === "down" ? "lm-flash-down" : "lm-flash-recalc";
  el.classList.remove("lm-flash-up", "lm-flash-down", "lm-flash-recalc");
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 780);
}

/**
 * Mark the main content region with a crisp view-transition settle on tab switch.
 */
export function announceViewSwitch(viewId) {
  const labels = {
    digest: "Observatory",
    explore: "Explore",
    charts: "Measured",
    sources: "Feeds",
    bulk: "Deep now",
    agent: "Agents",
    radio: "Radio",
  };
  const name = labels[viewId] || viewId;
  emitEvent(`View · ${name}`, { tone: "live", durationMs: 2800 });

  const main = document.querySelector("main#main");
  if (main && !prefersReducedMotion()) {
    main.classList.remove("lm-view-enter");
    void main.offsetWidth;
    main.classList.add("lm-view-enter");
  }
}
