import { queueButton } from "./studio-tools.js";
import { decodePointer } from "./pointer-codec.js";
/**
 * Mushroom Share Studio & Deep-Link Article Spotlight
 * Authoritative, viral sharing UX for every Mushroom article & signal.
 */

import {
  SITE_ORIGIN,
  X_MAX_CHARS,
  buildPlatformShareUrls,
  buildShareCopy,
  cleanText,
  computeRelevancy,
  countXChars,
  extractLeadMetric,
  extractMarketTensionSummary,
  findRelatedForSpotlight,
  parseDeepLinkParams,
  rememberSharedSignal,
  resolveDeepLinkState,
  resolveDeskInfo,
  resolveShareUrl,
  shortSignalId,
  slugify,
} from "./share-utils.js";
import {
  copyShareCardImage,
  downloadShareCard,
  preloadShareCardFrame,
  renderShareCardBlob,
  renderShareCardCanvas,
} from "./share-card-renderer.js";
import { mountSignalMarketStrip } from "./prediction-markets-ui.js";
import { emitEvent } from "./live-motion.js";
import { fmtAge } from "./util.js";

let shareIndexCache = null;
let shareIndexPromise = null;
let runtimeCtxGetter = null;
let activeModal = null;
let activeSpotlight = null;
let activeDeepLinkState = null;
let lastFocusBeforeModal = null;
// Monotonic token so a slower, earlier openShareStudio() call (still awaiting the share index)
// can never append a second modal on top of a newer one.
let shareStudioOpenSeq = 0;
let originalDocTitle = null;

function clearDeepLinkTimeout() {
  if (activeDeepLinkState?.timeoutId) {
    clearTimeout(activeDeepLinkState.timeoutId);
    activeDeepLinkState.timeoutId = 0;
  }
}

export function hasPendingDeepLink() {
  return Boolean(
    activeDeepLinkState &&
      (activeDeepLinkState.status === "loading" ||
        activeDeepLinkState.status === "cached" ||
        activeDeepLinkState.status === "fallback"),
  );
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  return node;
}

const SHARE_ICON_SVG =
  '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 3.5l3 3-3 3"/><path d="M16.5 6.5H10a5 5 0 00-5 5v1.5"/><path d="M16.5 12.5v3a1.5 1.5 0 01-1.5 1.5H4.5A1.5 1.5 0 013 15.5V7"/></svg>';

const X_LOGO_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>';

export function setShareRuntimeContext(getter) {
  runtimeCtxGetter = typeof getter === "function" ? getter : null;
}

export function setShareIndex(indexObj) {
  if (indexObj && typeof indexObj === "object") {
    shareIndexCache = indexObj.byId || indexObj;
  }
}

export async function loadShareIndex() {
  if (shareIndexCache) return shareIndexCache;
  if (!shareIndexPromise) {
    shareIndexPromise = fetch("./data/share-index.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        shareIndexCache = data?.byId || (data && typeof data === "object" ? data : {});
        return shareIndexCache;
      })
      .catch(() => {
        shareIndexCache = {};
        return shareIndexCache;
      });
  }
  return shareIndexPromise;
}

function getCtx(overrideCtx = {}) {
  const base = typeof runtimeCtxGetter === "function" ? runtimeCtxGetter() || {} : {};
  return { ...base, ...overrideCtx };
}

function getEffectiveOrigin() {
  return SITE_ORIGIN;
}

async function copyText(str) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      /* permission denied / insecure context: fall through to the legacy path */
    }
  }
  const ta = document.createElement("textarea");
  ta.value = str;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  ta.setAttribute("readonly", "");
  document.body.appendChild(ta);
  const previouslyFocused = document.activeElement;
  let ok = false;
  try {
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    ok = Boolean(document.execCommand("copy"));
  } catch {
    ok = false;
  } finally {
    ta.remove();
    if (previouslyFocused && typeof previouslyFocused.focus === "function") {
      try {
        previouslyFocused.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }
  return ok;
}

function isShareDismissed(err) {
  // navigator.share rejects with AbortError when the user closes the share sheet.
  return Boolean(err && err.name === "AbortError");
}

function normalizeSignalInput(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.raw && typeof raw.raw === "object" && raw.raw.title) {
    return { ...raw.raw, ...raw, id: raw.id || raw.raw.id };
  }
  return raw;
}

/**
 * Reusable Share button for every article/signal card across Mushroom.
 */
export function createShareButton(signalOrGetter, { compact = false, label = "Share", className = "", title = "Share article to X & social" } = {}) {
  const btn = el(
    "button",
    {
      type: "button",
      class: `msh-share-btn${compact ? " is-compact" : ""}${className ? " " + className : ""}`,
      "aria-label": title,
      title,
      onClick: (event) => {
        event.preventDefault();
        event.stopPropagation();
        const sig = typeof signalOrGetter === "function" ? signalOrGetter() : signalOrGetter;
        if (sig) openShareStudio(sig);
      },
      onKeydown: (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.stopPropagation();
        }
      },
    },
    [
      el("span", { class: "msh-share-ico", html: SHARE_ICON_SVG }),
      compact ? null : el("span", { class: "msh-share-lbl" }, label),
    ],
  );
  if (!signalOrGetter || typeof signalOrGetter === "function") return btn;
  return el("span", { class: "msh-story-tools" }, [btn, studioActions(signalOrGetter, compact)]);
}

const videoIcon = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4z"/><circle cx="7" cy="10" r="1.5" fill="currentColor" stroke="none"/></svg>';

export function studioActions(story, compact = false, ctx = {}) {
  const label = "Make video · " + story.title;
  const video = el("button", {
    type: "button", class: "msh-launch", "aria-label": label, title: label,
    onClick: event => {
      event.stopPropagation();
      event.preventDefault();
      openVideoStudio(story, ctx);
    },
    onKeydown: event => event.stopPropagation(),
  }, [el("span", { html: videoIcon }), compact ? null : el("span", {}, "Make Video")]);
  return el("span", { class: "msh-studio-actions" }, [video, queueButton(el, story)]);
}

export async function openVideoStudio(raw, context = {}, fromShare = false) {
  const story = normalizeSignalInput(raw);
  if (!story) return;
  ++shareStudioOpenSeq;
  const origin = activeModal ? lastFocusBeforeModal : document.activeElement;
  if (activeModal) closeShareStudio();
  lastFocusBeforeModal = origin;
  const ctx = getCtx(context);
  const options = {
    marketMatch: ctx.marketMatch || story.pmMatch || story.marketMatch || ctx.getMarketMatch?.(story),
    rankObj: ctx.rankObj || story._rank || story.rank,
  };
  const card = renderShareCardCanvas(story, options);
  card.className = "msh-share-canvas";
  const frame = el("div", { class: "msh-share-canvas-frame" }, card);
  const panel = el("div", { class: "msh-video" }, "Opening Studio…");
  const leave = () => !["recording", "saving", "done"].includes(panel.dataset.state)
    || window.confirm("Leave this take? Download the video first if you want to keep it.");
  const close = () => { if (leave()) closeShareStudio(); };
  const dialog = el("div", {
    class: "msh-studio", role: "dialog", "aria-modal": "true", "aria-label": "Mushroom Studio", tabindex: "-1",
    onKeydown: e => {
      e.stopPropagation();
      if (e.key !== "Tab") return;
      const focusable = [...dialog.querySelectorAll("button, a[href], summary, textarea, input, select, video")]
        .filter(node => !node.disabled && node.getClientRects().length);
      const first = focusable[0], last = focusable.at(-1);
      if (e.shiftKey && [dialog, first].includes(document.activeElement)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    },
  }, [
    el("header", {}, [
      el("span", { class: "msh-studio-brand" }, [el("span", { html: videoIcon }), "Mushroom Studio"]),
      el("button", { type: "button", class: "msh-share-close", "aria-label": "Close Mushroom Studio", onClick: close }, "✕"),
    ]),
    el("div", { class: "msh-studio-main" }, [
      el("section", { class: "msh-share-preview-col" }, [frame]),
      el("section", { class: "msh-studio-side" }, [
        el("small", {}, [story.source, "60s max"].filter(Boolean).join(" · ")),
        el("h2", {}, story.title), panel,
      ]),
    ]),
  ]);
  const backdrop = el("div", { class: "msh-share-backdrop msh-studio-bg" }, dialog);
  // The record button loses focus when Stop replaces it. Catch Escape even
  // when focus falls back to body, before shortcuts in the underlying page.
  const escape = event => {
    if (event.key !== "Escape" || activeModal !== backdrop) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  };
  document.addEventListener("keydown", escape, true);
  backdrop.addEventListener("studio-close", () => document.removeEventListener("keydown", escape, true), { once: true });
  activeModal = backdrop;
  document.documentElement.classList.add("msh-share-open");
  document.body.append(backdrop);
  requestAnimationFrame(() => backdrop.classList.add("is-open"));
  dialog.focus();
  const back = async message => {
    if (!message && !leave()) return;
    closeShareStudio();
    if (fromShare || message) {
      await openShareStudio(story, context);
      if (message) activeModal?.querySelector(".msh-share-hint")?.replaceChildren(message);
    }
  };
  try {
    const [{ openVideo }] = await Promise.all([
      import("./brief-video.js"), preloadShareCardFrame().catch(() => null),
    ]);
    if (activeModal !== backdrop) return;
    renderShareCardCanvas(story, { ...options, canvas: card });
    const dispose = openVideo({ el, panel, frame, card, story, back, fromShare, go: target => {
      if (!leave()) return false;
      openVideoStudio(target);
      return true;
    } });
    backdrop.addEventListener("studio-close", dispose, { once: true });
  } catch {
    if (activeModal === backdrop) back("Studio couldn’t load. You can still share the card.");
  }
}

export function isShareStudioOpen() {
  return Boolean(activeModal && activeModal.isConnected);
}

export function closeShareStudio() {
  if (!activeModal) return;
  activeModal.dispatchEvent(new Event("studio-close"));
  activeModal.classList.remove("is-open");
  const ref = activeModal;
  activeModal = null;
  document.documentElement.classList.remove("msh-share-open");
  setTimeout(() => ref.remove(), 160);
  if (lastFocusBeforeModal && typeof lastFocusBeforeModal.focus === "function") {
    try {
      lastFocusBeforeModal.focus();
    } catch {
      /* ignore */
    }
  }
  lastFocusBeforeModal = null;
}

/**
 * Open the flagship Mushroom Share Studio modal for any signal/article.
 */
export async function openShareStudio(rawSignal, overrideCtx = {}) {
  const signal = normalizeSignalInput(rawSignal);
  if (!signal) return;

  const openSeq = ++shareStudioOpenSeq;
  if (isShareStudioOpen()) closeShareStudio();
  const focusBeforeOpen = document.activeElement;

  const ctx = getCtx(overrideCtx);
  const marketMatch =
    ctx.marketMatch ||
    signal.pmMatch ||
    signal.marketMatch ||
    (typeof ctx.getMarketMatch === "function" ? ctx.getMarketMatch(signal) : null);
  const rankObj = ctx.rankObj || signal._rank || signal.rank || null;

  // Persist a compact snapshot in same-browser localStorage so live-only share links resolve immediately
  rememberSharedSignal(signal);

  // Resolve shareIndex (fast if already cached, else quick await)
  const shareIndex = shareIndexCache || (await loadShareIndex());
  // A newer open request started while we were awaiting: drop this stale one.
  if (openSeq !== shareStudioOpenSeq) return;
  if (isShareStudioOpen()) closeShareStudio();
  lastFocusBeforeModal =
    focusBeforeOpen && !focusBeforeOpen.closest?.(".msh-share-backdrop") ? focusBeforeOpen : lastFocusBeforeModal;
  const urlInfo = resolveShareUrl(signal, { shareIndex, baseOrigin: getEffectiveOrigin() });
  const desk = resolveDeskInfo(signal);
  const rel = computeRelevancy(signal, rankObj);
  const marketSummary = extractMarketTensionSummary(signal, marketMatch);

  let currentTone = "breaking";
  let includeLink = true;
  let copyBundle = buildShareCopy(signal, {
    tone: currentTone,
    shareUrl: urlInfo.url,
    marketMatch,
    rankObj,
    includeLink,
  });

  // Build canvas preview
  const previewCanvas = renderShareCardCanvas(signal, { marketMatch, rankObj });
  previewCanvas.className = "msh-share-canvas";
  previewCanvas.setAttribute("aria-label", `1200x630 editorial share card preview for ${signal.title || "signal"}`);

  // Re-render once hand-drawn frame PNG and web fonts finish decoding
  Promise.all([
    preloadShareCardFrame(),
    document.fonts?.ready ? document.fonts.ready.catch(() => {}) : Promise.resolve(),
  ]).then(() => {
    if (previewCanvas.isConnected) {
      renderShareCardCanvas(signal, { marketMatch, rankObj, canvas: previewCanvas });
    }
  }).catch(() => {});

  const toastEl = el("div", { class: "msh-share-toast", role: "status", "aria-live": "polite" });
  let toastTimer = 0;
  function showToast(msg, tone = "good") {
    toastEl.textContent = msg;
    toastEl.dataset.tone = tone;
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 3200);
    emitEvent(msg, { tone: tone === "error" ? "warn" : "synced", durationMs: 2600 });
  }

  // Composer textarea & live X char counter
  const composer = el("textarea", {
    class: "msh-share-textarea",
    rows: "4",
    "aria-label": "Post copy for X and social platforms",
  });
  composer.value = copyBundle.text;

  const charCounter = el("span", { class: "msh-share-counter" });

  const linkCheckbox = el("input", {
    type: "checkbox",
    class: "msh-link-checkbox",
    "aria-label": "Include link in X post",
  });
  linkCheckbox.checked = includeLink;

  const includeLinkToggle = el("label", { class: "msh-link-toggle" }, [
    linkCheckbox,
    el("span", {}, "Include link"),
  ]);

  // Dynamic platform links updated whenever composer text changes
  const platformLinks = {};

  function syncComposerMetrics() {
    const val = composer.value;
    const hasUrlInText = /https?:\/\/\S+/i.test(val);
    const used = countXChars(val, includeLink && !hasUrlInText);
    const rem = X_MAX_CHARS - used;
    charCounter.textContent = `${used} / ${X_MAX_CHARS} X chars`;
    charCounter.classList.toggle("is-warn", rem <= 25 && rem >= 0);
    charCounter.classList.toggle("is-over", rem < 0);

    const urls = buildPlatformShareUrls({
      text: val,
      title: signal.title || "Mushroom Intelligence Brief",
      summary: signal.soundByte || signal.summary || "",
      shareUrl: urlInfo.url,
      includeLink,
    });
    for (const [k, anchor] of Object.entries(platformLinks)) {
      if (anchor && urls[k]) anchor.href = urls[k];
    }
  }

  linkCheckbox.addEventListener("change", () => {
    includeLink = linkCheckbox.checked;
    copyBundle = buildShareCopy(signal, {
      tone: currentTone,
      shareUrl: urlInfo.url,
      marketMatch,
      rankObj,
      includeLink,
    });
    composer.value = copyBundle.text;
    syncComposerMetrics();
  });

  composer.addEventListener("input", syncComposerMetrics);

  // Tone selector buttons
  const TONES = [
    { id: "breaking", label: "⚡ Breaking / Viral", hint: "High-hook alert" },
    { id: "authority", label: "🏛 Authority / Brief", hint: "Institutional tone" },
    { id: "data", label: "📊 Data / Contrarian", hint: marketSummary ? "Press vs. Money odds" : "Quant angle" },
  ];

  const toneBtns = TONES.map((t) =>
    el(
      "button",
      {
        type: "button",
        class: `msh-tone-btn${t.id === currentTone ? " is-active" : ""}`,
        "aria-pressed": t.id === currentTone ? "true" : "false",
        onClick: () => {
          currentTone = t.id;
          for (const b of toneBtns) {
            const active = b.dataset.tone === currentTone;
            b.classList.toggle("is-active", active);
            b.setAttribute("aria-pressed", active ? "true" : "false");
          }
          copyBundle = buildShareCopy(signal, {
            tone: currentTone,
            shareUrl: urlInfo.url,
            marketMatch,
            rankObj,
            includeLink,
          });
          composer.value = copyBundle.text;
          syncComposerMetrics();
        },
      },
      [el("strong", {}, t.label), el("small", {}, t.hint)],
    ),
  );
  toneBtns.forEach((b, i) => { b.dataset.tone = TONES[i].id; });

  // Card image actions
  const copyImgBtn = el(
    "button",
    {
      type: "button",
      class: "msh-btn msh-btn-gold",
      onClick: async () => {
        copyImgBtn.disabled = true;
        try {
          await copyShareCardImage(signal, { marketMatch, rankObj });
          showToast("Copied 1200×630 PNG — paste straight into X, Discord, or Slack!");
        } catch {
          try {
            await downloadShareCard(signal, { marketMatch, rankObj });
            showToast("Browser blocked image clipboard — downloaded PNG instead.");
          } catch (err) {
            showToast(`Could not export image: ${err.message}`, "error");
          }
        } finally {
          copyImgBtn.disabled = false;
        }
      },
    },
    "Copy Card Image (PNG)",
  );

  const downloadImgBtn = el(
    "button",
    {
      type: "button",
      class: "msh-btn",
      onClick: async () => {
        try {
          const fname = await downloadShareCard(signal, { marketMatch, rankObj });
          showToast(`Downloaded ${fname}`);
        } catch (err) {
          showToast(`Download failed: ${err.message}`, "error");
        }
      },
    },
    "Download PNG",
  );

  // Primary X CTA
  const xCta = el(
    "a",
    {
      class: "msh-btn msh-btn-x",
      href: "#",
      target: "_blank",
      rel: "noopener noreferrer",
      onClick: () => showToast("Opened X post composer"),
    },
    [el("span", { class: "msh-x-ico", html: X_LOGO_SVG }), el("span", {}, "Post on X")],
  );
  platformLinks.x = xCta;

  const PLATFORMS = [
    ["linkedin", "LinkedIn"],
    ["reddit", "Reddit"],
    ["telegram", "Telegram"],
    ["whatsapp", "WhatsApp"],
    ["hackernews", "Hacker News"],
    ["email", "Email"],
  ];

  const platformButtons = PLATFORMS.map(([key, label]) => {
    const a = el(
      "a",
      {
        class: "msh-plat-btn",
        href: "#",
        target: key === "email" ? "_self" : "_blank",
        rel: key === "email" ? null : "noopener noreferrer",
      },
      label,
    );
    platformLinks[key] = a;
    return a;
  });

  // Native Share button (supports sharing PNG card file on mobile/modern browsers)
  const nativeShareBtn =
    typeof navigator !== "undefined" && typeof navigator.share === "function"
      ? el(
          "button",
          {
            type: "button",
            class: "msh-plat-btn is-native",
            onClick: async () => {
              const shareData = {
                title: signal.title || "Mushroom Intelligence Brief",
                text: composer.value,
                url: urlInfo.url,
              };
              try {
                const blob = await renderShareCardBlob(signal, { marketMatch, rankObj });
                const file = new File([blob], `mushroom-${slugify(signal.title, 36)}.png`, { type: "image/png" });
                if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
                  await navigator.share({ ...shareData, files: [file] });
                  showToast("Shared brief + editorial card!");
                  return;
                }
              } catch (err) {
                // Closing the share sheet rejects with AbortError: don't pop a second sheet.
                if (isShareDismissed(err)) return;
                /* otherwise fall back to link+text share */
              }
              try {
                await navigator.share(shareData);
                showToast("Shared brief!");
              } catch {
                /* user dismissed */
              }
            },
          },
          "Native Share…",
        )
      : null;

  // Canonical URL copy bar
  const urlInput = el("input", {
    type: "text",
    class: "msh-url-input",
    readonly: "readonly",
    value: urlInfo.url,
    "aria-label": "Canonical Mushroom share link",
    onClick: (e) => e.target.select(),
  });

  const copyLinkBtn = el(
    "button",
    {
      type: "button",
      class: "msh-btn msh-btn-gold",
      onClick: async () => {
        rememberSharedSignal(signal);
        const ok = await copyText(urlInfo.url);
        if (ok) showToast("Copied canonical Mushroom link");
        else {
          urlInput.focus();
          urlInput.select();
          showToast("Clipboard blocked — link selected, press Ctrl/Cmd+C to copy.", "error");
        }
      },
    },
    "Copy Link",
  );

  const copyPostBtn = el(
    "button",
    {
      type: "button",
      class: "msh-btn",
      onClick: async () => {
        const ok = await copyText(composer.value);
        if (ok) showToast(includeLink ? "Copied post text + link" : "Copied post text");
        else {
          composer.focus();
          composer.select();
          showToast("Clipboard blocked — post text selected, press Ctrl/Cmd+C to copy.", "error");
        }
      },
    },
    "Copy Post Text",
  );

  syncComposerMetrics();

  const frame = el("div", { class: "msh-share-canvas-frame" }, previewCanvas);
  const imageHeader = el("div", { class: "msh-share-sec-head" }, [
    el("span", {}, "EDITORIAL SHARE CARD · 1200×630 PNG"),
    el("span", { class: "msh-share-hint" }, "Paste directly into X, Discord, or Slack"),
  ]);
  const makeVideo = el("button", {
    type: "button", class: "msh-btn msh-btn-gold",
    onClick: () => openVideoStudio(signal, overrideCtx, true),
  }, "Make Video");
  const imageActions = el("div", { class: "msh-share-card-actions" }, [copyImgBtn, downloadImgBtn, makeVideo]);

  const dialog = el(
    "div",
    {
      class: "msh-share-dialog",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "msh-share-title",
      tabIndex: "-1",
      onClick: (e) => e.stopPropagation(),
    },
    [
      el("header", { class: "msh-share-head" }, [
        el("div", { class: "msh-share-head-meta" }, [
          el("span", { class: "msh-share-kicker" }, "MUSHROOM SHARE STUDIO"),
          el("h2", { id: "msh-share-title" }, "Share Intelligence Brief"),
        ]),
        el("div", { class: "msh-share-head-right" }, [
          el("span", { class: "msh-share-badge" }, `${desk.label} · REL ${rel.score}`),
          urlInfo.isStaticCard
            ? el("span", { class: "msh-share-badge is-rich", title: "Dedicated static Open Graph & X Card HTML page" }, "✓ Rich X Card")
            : null,
          el(
            "button",
            {
              type: "button",
              class: "msh-share-close",
              "aria-label": "Close Share Studio",
              onClick: () => closeShareStudio(),
            },
            "✕",
          ),
        ]),
      ]),

      el("div", { class: "msh-share-body" }, [
        // Left column: 1200x630 Editorial Card Preview + Image Copy/Download
        el("section", { class: "msh-share-preview-col" }, [
          imageHeader,
          frame, imageActions,
          el("div", { class: "msh-url-box" }, [
            el("label", { class: "msh-url-label" }, [
              el("span", {}, "CANONICAL SHARE LINK"),
              el("small", {}, urlInfo.isStaticCard ? "Static per-article OG/X preview page" : "Live signal link · static social preview unavailable"),
            ]),
            el("div", { class: "msh-url-row" }, [urlInput, copyLinkBtn]),
          ]),
        ]),

        // Right column: Tone Selector + Composer + X CTA + Platforms
        el("section", { class: "msh-share-compose-col" }, [
          el("div", { class: "msh-share-sec-head" }, [
            el("span", {}, "POST ANGLE"),
            el("div", { class: "msh-share-meta-controls" }, [includeLinkToggle, charCounter]),
          ]),
          el("div", { class: "msh-tone-grid", role: "group", "aria-label": "Copy tone presets" }, toneBtns),
          composer,
          el("div", { class: "msh-primary-actions" }, [xCta, copyPostBtn]),
          el("div", { class: "msh-share-sec-head msh-plat-head" }, [
            el("span", {}, "DISTRIBUTE EVERYWHERE"),
          ]),
          el("div", { class: "msh-plat-grid" }, [...platformButtons, nativeShareBtn]),
        ]),
      ]),

      toastEl,
    ],
  );

  const backdrop = el(
    "div",
    {
      class: "msh-share-backdrop",
      onClick: () => closeShareStudio(),
    },
    [dialog],
  );

  document.body.appendChild(backdrop);
  document.documentElement.classList.add("msh-share-open");
  activeModal = backdrop;
  requestAnimationFrame(() => backdrop.classList.add("is-open"));
  dialog.focus();
}

// ============================================================================
// DEEP-LINK ARTICLE SPOTLIGHT (?signal=<id> or #signal/<id>)
// ============================================================================

function setMetaTag(attrName, attrVal, content) {
  if (!content || typeof document === "undefined") return;
  let tag = document.querySelector(`meta[${attrName}="${attrVal}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attrName, attrVal);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

function updateDocumentMetaForSignal(signal) {
  if (typeof document === "undefined" || !signal) return;
  if (originalDocTitle == null) originalDocTitle = document.title;
  const title = `${cleanText(signal.title, 96)} — Mushroom Intelligence`;
  const desc = cleanText(signal.soundByte || signal.summary || signal.why_it_matters || "Live global intelligence brief on Mushroom.", 200);
  document.title = title;
  setMetaTag("name", "description", desc);
  setMetaTag("property", "og:title", title);
  setMetaTag("property", "og:description", desc);
  setMetaTag("name", "twitter:title", title);
  setMetaTag("name", "twitter:description", desc);
}

export function isArticleSpotlightOpen() {
  return Boolean(activeSpotlight && activeSpotlight.isConnected);
}

// Only recognize a single dictionary-encoded segment beneath the app base.
function friendlyPathPointer(url = new URL(location.href)) {
  const base = new URL(document.baseURI);
  if (base.origin !== url.origin || !url.pathname.startsWith(base.pathname)) return null;
  return decodePointer(url.pathname.slice(base.pathname.length).replace(/\/$/, ""));
}

export function closeArticleSpotlight({ clearUrl = true, immediate = false } = {}) {
  if (clearUrl) {
    clearDeepLinkTimeout();
    activeDeepLinkState = null;
  }
  if (activeSpotlight) {
    activeSpotlight.classList.remove("is-open");
    const ref = activeSpotlight;
    activeSpotlight = null;
    document.documentElement.classList.remove("msh-spotlight-open");
    if (immediate) ref.remove();
    else setTimeout(() => ref.remove(), 180);

    if (originalDocTitle) {
      document.title = originalDocTitle;
    }
  }

  if (clearUrl && typeof history !== "undefined" && typeof location !== "undefined") {
    try {
      const url = new URL(location.href);
      const friendly = friendlyPathPointer(url);
      if (friendly || url.searchParams.has("s") || url.searchParams.has("signal")) {
        if (friendly) url.pathname = new URL(document.baseURI).pathname;
        ["s", "signal", "t", "d", "src", "u"].forEach((p) => url.searchParams.delete(p));
        history.replaceState(history.state, "", url.pathname + (url.search ? url.search : "") + (url.hash.startsWith("#signal") ? "#digest" : url.hash));
      } else if (location.hash.startsWith("#signal")) {
        history.replaceState(history.state, "", url.pathname + url.search + "#digest");
      }
    } catch {
      /* ignore */
    }
  }
}



/**
 * Open the authoritative Shared Article Spotlight when arriving from a shared link.
 */
export function openArticleSpotlight(rawSignal, overrideCtx = {}) {
  const signal = normalizeSignalInput(rawSignal);
  if (!signal) return;

  if (isArticleSpotlightOpen()) closeArticleSpotlight({ clearUrl: false, immediate: true });

  const ctx = getCtx(overrideCtx);
  const marketMatch =
    ctx.marketMatch ||
    signal.pmMatch ||
    signal.marketMatch ||
    (typeof ctx.getMarketMatch === "function" ? ctx.getMarketMatch(signal) : null);
  const rankObj = ctx.rankObj || signal._rank || signal.rank || null;
  const desk = resolveDeskInfo(signal);
  const rel = computeRelevancy(signal, rankObj);
  const leadMetric = extractLeadMetric(signal);
  const related = findRelatedForSpotlight(signal, ctx.signals);
  const shortId = shortSignalId(signal).toUpperCase();

  updateDocumentMetaForSignal(signal);

  const marketStrip = marketMatch?.matches?.length ? mountSignalMarketStrip(signal, marketMatch) : null;

  // Key metrics grid
  const metricPairs = [];
  if (signal.source) metricPairs.push(["Source", signal.source]);
  metricPairs.push(["Desk", desk.label]);
  if (!signal._isLoading) {
    metricPairs.push(["Relevancy", `${rel.score}/100 (Tier ${rel.tier})`]);
  } else {
    metricPairs.push(["Status", "Checking full snapshot & live feeds…"]);
  }
  if (signal.timestamp) metricPairs.push(["Observed", fmtAge(signal.timestamp)]);
  if (leadMetric) metricPairs.push(["Key Reading", leadMetric]);
  if (signal.metrics && typeof signal.metrics === "object") {
    for (const [k, v] of Object.entries(signal.metrics)) {
      if (metricPairs.length >= 8) break;
      if (v == null || v === "" || typeof v === "object") continue;
      if (["window", "alert"].includes(k)) continue;
      metricPairs.push([k.replace(/_/g, " "), String(v)]);
    }
  }

  const card = el(
    "article",
    {
      class: "msh-spot-card",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "msh-spot-headline",
      tabIndex: "-1",
      onClick: (e) => e.stopPropagation(),
    },
    [
      el("header", { class: "msh-spot-mast" }, [
        el("div", { class: "msh-spot-brand" }, [
          el("span", { class: "msh-spot-dot" }),
          el("strong", {}, "MUSHROOM"),
          el("span", { class: "msh-spot-sub" }, "SHARED INTELLIGENCE BRIEF"),
        ]),
        el("div", { class: "msh-spot-mast-right" }, [
          el("span", { class: "msh-spot-id" }, `#${shortId}`),
          el(
            "button",
            {
              type: "button",
              class: "msh-share-close",
              "aria-label": "Enter live Mushroom Observatory",
              onClick: () => closeArticleSpotlight(),
            },
            "✕",
          ),
        ]),
      ]),

      el("div", { class: "msh-spot-content" }, [
        el("div", { class: "msh-spot-pills" }, [
          el("span", { class: "msh-spot-pill is-desk", style: `border-color:${desk.color};color:${desk.color}` }, desk.label),
          !signal._isLoading
            ? el("span", { class: "msh-spot-pill is-rel" }, `RELEVANCY ${rel.score}/100 · TIER ${rel.tier}`)
            : null,
          signal.timestamp ? el("span", { class: "msh-spot-pill" }, fmtAge(signal.timestamp)) : null,
          signal._isLoading
            ? el("span", { class: "msh-spot-pill is-loading" }, "Locating live brief…")
            : null,
          signal._fromSharedCache
            ? el("span", { class: "msh-spot-pill is-cached" }, "Saved share snapshot")
            : null,
          signal._isFallback ? el("span", { class: "msh-spot-pill" }, "Archived link snapshot") : null,
        ]),

        el("h1", { id: "msh-spot-headline", class: "msh-spot-title" }, signal.title || "Intelligence Signal"),

        (signal.soundByte || signal.summary || signal.why_it_matters)
          ? el("p", { class: "msh-spot-summary" }, signal.soundByte || signal.summary || signal.why_it_matters)
          : null,

        marketStrip
          ? el("section", { class: "msh-spot-market" }, [
              el("div", { class: "msh-spot-kicker" }, "PRESS vs. MONEY · PREDICTION MARKET SIGNAL"),
              marketStrip,
            ])
          : null,

        el(
          "dl",
          { class: "msh-spot-metrics" },
          metricPairs.map(([k, v]) =>
            el("div", { class: "msh-spot-metric" }, [el("dt", {}, k), el("dd", {}, v)]),
          ),
        ),

        el("div", { class: "msh-spot-actions" }, [
          !signal._isLoading ? studioActions(signal, false, ctx) : null,
          !signal._isLoading
            ? el(
                "button",
                {
                  type: "button",
                  class: "msh-btn msh-btn-gold",
                  onClick: () => openShareStudio(signal, ctx),
                },
                [el("span", { class: "msh-share-ico", html: SHARE_ICON_SVG }), el("span", {}, "Share This Brief")],
              )
            : null,
          signal.url
            ? el("a", { class: "msh-btn", href: signal.url, target: "_blank", rel: "noopener noreferrer" }, "Read Original Source ↗")
            : null,
          el(
            "button",
            {
              type: "button",
              class: "msh-btn msh-btn-enter",
              onClick: () => closeArticleSpotlight(),
            },
            "Enter Live Mushroom Observatory →",
          ),
        ]),

        related.length
          ? el("section", { class: "msh-spot-related" }, [
              el("div", { class: "msh-spot-kicker" }, `RELATED IN ${desk.label.toUpperCase()}`),
              el(
                "div",
                { class: "msh-spot-rel-grid" },
                related.map((relSig) =>
                  el(
                    "button",
                    {
                      type: "button",
                      class: "msh-spot-rel-item",
                      onClick: () => openArticleSpotlight(relSig, ctx),
                    },
                    [
                      el("strong", {}, relSig.title),
                      el("small", {}, `${relSig.source || relSig.category || ""} · ${relSig.timestamp ? fmtAge(relSig.timestamp) : ""}`),
                    ],
                  ),
                ),
              ),
            ])
          : null,
      ]),
    ],
  );

  const overlay = el(
    "div",
    {
      class: "msh-spot-backdrop",
      onClick: () => closeArticleSpotlight(),
    },
    [card],
  );

  document.body.appendChild(overlay);
  document.documentElement.classList.add("msh-spotlight-open");
  activeSpotlight = overlay;
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  card.focus();
}

/**
 * Settle a pending loading deep-link spotlight cleanly to its final state
 * once full seed hydration and initial live feed refresh have completed (or timed out).
 */
export function settlePendingDeepLink(signals = null, overrideCtx = {}) {
  if (!activeDeepLinkState || activeDeepLinkState.status !== "loading") return false;
  const latestCtx = { ...activeDeepLinkState.ctx, ...overrideCtx };
  const latestSignals = Array.isArray(signals) ? signals : latestCtx.signals || [];
  return handleDeepLinkIfPresent(latestSignals, latestCtx, { isLoading: false });
}

/**
 * Inspect current URL for ?s=<id>, ?signal=<id>, or #signal/<id> and open/upgrade Article Spotlight.
 * Supports multi-stage hydration (hero-seed -> seed-snapshot -> IndexedDB cache -> live RSS sweep)
 * without flashing a false "Archived link snapshot" while feeds are still loading.
 */
export function handleDeepLinkIfPresent(signals = [], overrideCtx = {}, options = {}) {
  let searchStr = options.search ?? (typeof location !== "undefined" ? location.search : "");
  if (options.search === undefined && typeof location !== "undefined") {
    try {
      const url = new URL(location.href);
      const sid = friendlyPathPointer(url);
      if (sid) {
        const params = new URLSearchParams(searchStr);
        params.delete("signal");
        params.set("s", sid);
        searchStr = params.toString();
        // The path is now authoritative; remove redundant routing parameters.
        if (url.searchParams.has("s") || url.searchParams.has("signal")) {
          url.searchParams.delete("s");
          url.searchParams.delete("signal");
          history.replaceState(history.state, "", url.pathname + url.search + url.hash);
        }
      }
    } catch {
      // Existing query/hash resolution remains available.
    }
  }
  const hashStr = options.hash ?? (typeof location !== "undefined" ? location.hash : "");
  const parsed = parseDeepLinkParams(searchStr, hashStr);
  if (!parsed) return false;

  const { signalId, fallback } = parsed;
  const needle = signalId.toLowerCase();
  const isLoading = Boolean(options.isLoading);
  const settleTimeoutMs = Number.isFinite(Number(options.settleTimeoutMs)) ? Number(options.settleTimeoutMs) : 9000;
  const mergedCtx = { ...overrideCtx, signals };

  // Pre-warm shareIndex in background if not yet loaded
  if (!shareIndexCache) loadShareIndex().catch(() => {});

  const resolved = resolveDeepLinkState(signals, parsed, { isLoading, storage: options.storage });
  if (!resolved) return false;
  if (resolved.status === "fallback" && !fallback.summary) {
    resolved.signal.summary = "This intelligence brief is no longer available in the current snapshot. It may have expired or rotated out of the active dataset. Explore the Observatory for current signals.";
  }

  // If already resolved to this exact real signal and spotlight is open, avoid redundant re-render
  if (
    resolved.status === "resolved" &&
    activeDeepLinkState?.needle === needle &&
    activeDeepLinkState?.status === "resolved" &&
    activeDeepLinkState?.resolvedId === resolved.signal.id &&
    isArticleSpotlightOpen()
  ) {
    return true;
  }

  // Never downgrade a valid same-browser cached snapshot to an empty archived fallback
  if (
    resolved.status === "fallback" &&
    activeDeepLinkState?.needle === needle &&
    activeDeepLinkState?.status === "cached" &&
    isArticleSpotlightOpen()
  ) {
    clearDeepLinkTimeout();
    return true;
  }

  // If already showing loading state for this same signal and still loading, keep the timer and avoid flicker
  if (
    resolved.status === "loading" &&
    activeDeepLinkState?.needle === needle &&
    activeDeepLinkState?.status === "loading" &&
    isArticleSpotlightOpen()
  ) {
    activeDeepLinkState.ctx = mergedCtx;
    return true;
  }

  clearDeepLinkTimeout();

  let timeoutId = 0;
  if (resolved.status === "loading" && settleTimeoutMs > 0) {
    timeoutId = setTimeout(() => {
      settlePendingDeepLink(null, {});
    }, settleTimeoutMs);
  }

  activeDeepLinkState = {
    signalId,
    needle,
    status: resolved.status,
    resolvedId: resolved.status === "resolved" ? resolved.signal.id : null,
    fallback,
    ctx: mergedCtx,
    timeoutId,
  };

  openArticleSpotlight(resolved.signal, mergedCtx);
  return true;
}
