// Mushroom newsletter — public Kit form, no API keys or third-party scripts.
// Future entry points only need a data-newsletter-trigger attribute.

export const KIT_NEWSLETTER_CONFIG = Object.freeze({
  formName: "Newsletter site",
  formId: "10397489",
  uid: "81390f53d5",
  endpoint: "https://app.kit.com/forms/10397489/subscriptions",
  hostedUrl: "https://mushroom-4.kit.com/81390f53d5",
  embedUrl: "https://mushroom-4.kit.com/81390f53d5/index.js",
  storageKey: "mushroom.newsletter.10397489",
  timeoutMs: 15000,
});

export function validateEmail(value) {
  if (typeof value !== "string") return false;
  const email = value.trim();
  if (!email || email.length > 254) return false;
  const parts = email.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  if (!/^[A-Za-z0-9!#$%&'*+\/=?^_{|}~.-]+$/.test(local)) return false;
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  if (!labels.every((label) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label))) return false;
  return /^(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{2,59})$/.test(labels[labels.length - 1]);
}

function normalizeInput(input) {
  if (typeof input === "string") return { email: input, firstName: "", honeypot: "" };
  return {
    email: input?.email ?? "",
    firstName: input?.firstName ?? "",
    honeypot: input?.honeypot ?? "",
  };
}

export function buildKitFormData(input) {
  const { email, firstName } = normalizeInput(input);
  if (!validateEmail(email)) throw new TypeError("Please enter a valid email address.");
  const data = new FormData();
  data.append("email_address", email.trim());
  const name = typeof firstName === "string" ? firstName.trim().slice(0, 100) : "";
  if (name) data.append("fields[first_name]", name);
  return data;
}

let memorySubscribed = false;
const inflight = new Map();

function getStorage(options) {
  try {
    if (options && "storage" in options) return options.storage;
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function isNewsletterSubscribed(options = {}) {
  try {
    const storage = getStorage(options);
    if (storage && storage.getItem(KIT_NEWSLETTER_CONFIG.storageKey)) return true;
  } catch {
    /* Storage can be disabled; fall back to this page's memory. */
  }
  return options && "storage" in options ? false : memorySubscribed;
}

function rememberSubscription(options) {
  try {
    const storage = getStorage(options);
    if (storage) {
      // Store only the signup flag, never the visitor's email address or name.
      storage.setItem(KIT_NEWSLETTER_CONFIG.storageKey, JSON.stringify({ status: "pending_confirmation", at: new Date().toISOString() }));
      return;
    }
  } catch {
    /* Keep the in-memory state below. */
  }
  if (!(options && "storage" in options)) memorySubscribed = true;
}

function failure(status, message, extra = {}) {
  return { ok: false, status, message, fallbackUrl: KIT_NEWSLETTER_CONFIG.hostedUrl, ...extra };
}

function extractError(payload) {
  const candidates = [payload?.errors?.messages, payload?.errors, payload?.error, payload?.message, payload?.messages];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim().slice(0, 300);
    if (Array.isArray(candidate)) {
      const text = candidate.filter((item) => typeof item === "string" && item.trim()).join(" ");
      if (text) return text.slice(0, 300);
    }
  }
  return "";
}

function safeKitUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return "";
    const host = url.hostname.toLowerCase();
    if (["kit.com", "convertkit.com"].some((base) => host === base || host.endsWith("." + base))) return url.href;
  } catch {
    /* Ignore invalid URLs. */
  }
  return "";
}

export async function subscribeToKit(input, options = {}) {
  const normalized = normalizeInput(input);
  if (normalized.honeypot) return { ok: false, status: "spam", message: "" };
  if (!validateEmail(normalized.email)) {
    return failure("invalid", "Please enter a valid email address.", { field: "email" });
  }

  const navigatorRef = "navigator" in options ? options.navigator : globalThis.navigator;
  if (navigatorRef?.onLine === false) {
    return failure("offline", "You appear to be offline. Check your connection and try again.");
  }

  const fetchRef = options.fetch || globalThis.fetch;
  const key = normalized.email.trim().toLowerCase();
  if (inflight.has(key)) return inflight.get(key);

  const request = (async () => {
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? KIT_NEWSLETTER_CONFIG.timeoutMs;
    let timer;
    let timedOut = false;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new Error("Kit request timed out"));
        }, timeoutMs);
      });

      const perform = async () => {
        const response = await fetchRef(KIT_NEWSLETTER_CONFIG.endpoint, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          headers: { Accept: "application/json" },
          body: buildKitFormData(normalized),
          signal: controller.signal,
        });
        let payload = null;
        try {
          payload = await response.json();
        } catch (error) {
          if (timedOut || error?.name === "AbortError") throw error;
        }
        return { response, payload };
      };

      const { response, payload } = await Promise.race([perform(), timeout]);

      if (response.ok && payload?.status === "success") {
        rememberSubscription(options);
        return {
          ok: true,
          status: "success",
          message: "Check your inbox for a confirmation email and follow its link to complete your subscription.",
        };
      }
      if (response.ok && payload?.status === "quarantined") {
        return failure("verification_required", "Kit needs an additional verification step. Please continue on Kit to finish signing up.", {
          fallbackUrl: safeKitUrl(payload.url) || KIT_NEWSLETTER_CONFIG.hostedUrl,
        });
      }
      if (response.status === 429) {
        return failure("error", "Too many signup attempts. Please wait a moment and try again.");
      }
      if ((!response.ok && response.status < 500) || (response.ok && payload && typeof payload.status === "string")) {
        return failure("error", extractError(payload) || "Kit could not accept this signup. Check your email address or try the hosted signup form.");
      }
      return failure("unavailable", "We couldn't confirm your signup with Kit. Check your inbox, try again, or use the hosted signup form.");
    } catch {
      return failure(
        timedOut ? "timeout" : navigatorRef?.onLine === false ? "offline" : "network_error",
        timedOut
          ? "Kit is taking longer than expected. Check your inbox before trying again, or use the hosted signup form."
          : "We couldn't reach Kit. Check your connection and try again, or use the hosted signup form."
      );
    } finally {
      clearTimeout(timer);
    }
  })();

  inflight.set(key, request);
  try {
    const result = await request;
    if (result.ok && typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      try {
        window.dispatchEvent(new CustomEvent("mushroom:newsletter-subscribed", { detail: { status: "pending_confirmation" } }));
      } catch {
        /* A listener must not turn a successful signup into a failure. */
      }
    }
    return result;
  } finally {
    inflight.delete(key);
  }
}

let initialized = false;
let overlay = null;
let dialog = null;
let previousFocus = null;
let previousOverflow = "";
let inertElements = [];
let backdropPressed = false;

const $ = (selector) => overlay?.querySelector(selector);

function hasDeepLink() {
  try {
    return new URLSearchParams(window.location.search).get("subscribe") === "1" || window.location.hash === "#subscribe";
  } catch {
    return false;
  }
}

function clearDeepLink() {
  if (!hasDeepLink()) return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get("subscribe") === "1") url.searchParams.delete("subscribe");
    if (url.hash === "#subscribe") url.hash = "";
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch {
    /* The modal still closes if history updates are unavailable. */
  }
}

function setState(state, message = "", fallbackUrl = KIT_NEWSLETTER_CONFIG.hostedUrl) {
  if (!overlay) return;
  dialog.dataset.state = state;
  const form = $(".msh-nl-form");
  const email = $("#msh-nl-email");
  const submit = $(".msh-nl-form .msh-nl-submit");
  const feedback = $(".msh-nl-feedback");

  const done = state === "success";
  const busy = state === "submitting";
  form.hidden = done;
  form.setAttribute("aria-busy", String(busy));
  $(".msh-nl-success").hidden = !done;
  email.disabled = busy;
  $("#msh-nl-name").disabled = busy;
  submit.disabled = busy;
  submit.textContent = busy ? "Sending…" : "Join the newsletter";
  feedback.textContent = busy ? "Sending your signup to Kit…" : state === "error" ? message : "";
  feedback.hidden = !feedback.textContent;
  $(".msh-nl-returning").hidden = done || !isNewsletterSubscribed();
  $(".msh-nl-fallback a").href = fallbackUrl || KIT_NEWSLETTER_CONFIG.hostedUrl;
  $(".msh-nl-fallback").classList.toggle("is-emphasis", state === "error");
}

function focusableElements() {
  if (!dialog) return [];
  return [...dialog.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")]
    .filter((el) => !el.disabled && el.tabIndex >= 0 && !el.closest("[hidden], [inert], .msh-nl-honeypot") && el.getClientRects().length > 0);
}

function showSuccess() {
  setState("success");
  if (overlay && !overlay.hidden) $(".msh-nl-done").focus({ preventScroll: true });
}

function createModal() {
  if (overlay) return;
  overlay = document.createElement("div");
  overlay.className = "msh-nl-overlay";
  overlay.hidden = true;
  overlay.innerHTML = [
    '<section class="msh-nl-dialog" id="msh-newsletter-dialog" role="dialog" aria-modal="true" aria-labelledby="msh-nl-title" aria-describedby="msh-nl-description" tabindex="-1" data-state="idle">',
    '<button type="button" class="msh-nl-close" aria-label="Close newsletter signup"><span aria-hidden="true">×</span></button>',
    '<p class="msh-nl-kicker">Mushroom Global Intelligence</p>',
    '<h2 id="msh-nl-title">Keep in touch.</h2>',
    '<p id="msh-nl-description" class="msh-nl-description">Get the Mushroom newsletter in your inbox and stay connected with the stories behind the signals.</p>',
    '<svg class="msh-nl-rule" viewBox="0 0 420 10" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M1 6 C 65 2, 112 8, 184 5 S 315 3, 419 6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
    '<p class="msh-nl-returning" hidden>A signup was already sent from this browser. If you haven\'t confirmed it, check your inbox, or submit the form again below.</p>',
    '<form class="msh-nl-form" method="post" action="https://app.kit.com/forms/10397489/subscriptions" accept-charset="UTF-8" novalidate>',
    '<div class="msh-nl-field"><label for="msh-nl-name">First name <span>(optional)</span></label><input id="msh-nl-name" name="fields[first_name]" type="text" autocomplete="given-name" maxlength="100"></div>',
    '<div class="msh-nl-field"><label for="msh-nl-email">Email address</label><input id="msh-nl-email" name="email_address" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com" maxlength="254" required aria-describedby="msh-nl-feedback msh-nl-consent"></div>',
    '<div class="msh-nl-honeypot" aria-hidden="true"><label for="msh-nl-website">Leave this field empty</label><input id="msh-nl-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>',
    '<div id="msh-nl-feedback" class="msh-nl-feedback" role="status" aria-live="polite" aria-atomic="true" hidden></div>',
    '<button type="submit" class="msh-nl-submit">Join the newsletter</button>',
    '<p id="msh-nl-consent" class="msh-nl-consent">Double opt-in: Kit will email you a link to confirm your subscription. Unsubscribe anytime.</p>',
    '</form>',
    '<div class="msh-nl-success" hidden>',
    '<div role="status" aria-live="polite" aria-atomic="true"><h3>Almost there — check your inbox.</h3><p>Follow the confirmation link in your email to complete your subscription. If you don\'t see it, check your spam folder.</p></div>',
    '<button type="button" class="msh-nl-submit msh-nl-done">Back to Mushroom</button>',
    '</div>',
    '<p class="msh-nl-fallback">Prefer Kit? <a href="https://mushroom-4.kit.com/81390f53d5" target="_blank" rel="noopener noreferrer">Open the hosted signup form<span class="msh-nl-sr"> (opens in a new tab)</span></a>.</p>',
    '</section>'
  ].join("\n");
  dialog = overlay.querySelector('[role="dialog"]');
  document.body.append(overlay);

  overlay.addEventListener("pointerdown", (event) => {
    backdropPressed = event.target === overlay;
  });
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay && backdropPressed) closeNewsletterModal();
    backdropPressed = false;
  });
  $(".msh-nl-close").addEventListener("click", closeNewsletterModal);
  $(".msh-nl-done").addEventListener("click", closeNewsletterModal);

  const form = $(".msh-nl-form");
  const email = $("#msh-nl-email");
  email.addEventListener("input", () => {
    email.removeAttribute("aria-invalid");
    if (dialog.dataset.state === "error") setState("idle");
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (dialog.dataset.state === "submitting") return;
    const honeypot = $("#msh-nl-website").value;
    if (honeypot) {
      showSuccess();
      return;
    }
    if (!validateEmail(email.value)) {
      email.setAttribute("aria-invalid", "true");
      setState("error", "Please enter a valid email address.");
      email.focus();
      return;
    }
    const input = { email: email.value, firstName: $("#msh-nl-name").value };
    setState("submitting");
    if (!overlay.hidden) dialog.focus({ preventScroll: true });
    const result = await subscribeToKit(input);
    if (result.ok || result.status === "spam") {
      form.reset();
      email.removeAttribute("aria-invalid");
      showSuccess();
    } else {
      setState("error", result.message, result.fallbackUrl);
      if (result.field === "email") email.setAttribute("aria-invalid", "true");
      if (!overlay.hidden) $(".msh-nl-submit").focus({ preventScroll: true });
    }
  });
}

export function openNewsletterModal(options = {}) {
  if (typeof document === "undefined" || !document.body) return false;
  if (!initialized) initKitNewsletter();
  createModal();
  if (!overlay.hidden) return true;

  previousFocus = options?.trigger instanceof Element ? options.trigger : document.activeElement;
  if (dialog.dataset.state !== "submitting") {
    if (dialog.dataset.state === "success" && !isNewsletterSubscribed()) $(".msh-nl-form").reset();
    if (dialog.dataset.state !== "success") {
      $("#msh-nl-email").removeAttribute("aria-invalid");
      setState("idle");
    } else {
      setState("success");
    }
  }

  overlay.hidden = false;
  previousOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  inertElements = [];
  for (const el of document.body.children) {
    if (el === overlay || ["SCRIPT", "STYLE", "LINK"].includes(el.tagName)) continue;
    inertElements.push([el, el.hasAttribute("inert")]);
    el.setAttribute("inert", "");
  }
  syncTriggers();
  const target = dialog.dataset.state === "success"
    ? $(".msh-nl-done")
    : dialog.dataset.state === "submitting"
      ? dialog
      : $("#msh-nl-email");
  target.focus({ preventScroll: true });
  return true;
}

export function closeNewsletterModal() {
  if (!overlay || overlay.hidden) return false;
  overlay.hidden = true;
  backdropPressed = false;
  document.body.style.overflow = previousOverflow;
  for (const [el, wasInert] of inertElements) {
    if (!wasInert) el.removeAttribute("inert");
  }
  inertElements = [];
  clearDeepLink();
  syncTriggers();
  if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === "function") {
    previousFocus.focus({ preventScroll: true });
  }
  previousFocus = null;
  return true;
}

function decorateTrigger(el) {
  if (!el || typeof el.setAttribute !== "function") return;
  el.setAttribute("aria-haspopup", "dialog");
  el.setAttribute("aria-controls", "msh-newsletter-dialog");
  el.setAttribute("aria-expanded", String(Boolean(overlay && !overlay.hidden)));
}

function syncTriggers() {
  if (typeof document === "undefined") return;
  document.querySelectorAll("[data-newsletter-trigger]").forEach(decorateTrigger);
}

export function bindTrigger(target) {
  if (typeof document === "undefined" || !target) return () => {};
  if (!initialized) initKitNewsletter();
  let elements;
  if (typeof target === "string") elements = [...document.querySelectorAll(target)];
  else if (typeof target.setAttribute === "function") elements = [target];
  else elements = [...target];
  const changed = [];
  for (const el of elements) {
    const added = !el.hasAttribute("data-newsletter-trigger");
    el.setAttribute("data-newsletter-trigger", el.getAttribute("data-newsletter-trigger") || "");
    decorateTrigger(el);
    changed.push([el, added]);
  }
  return () => {
    for (const [el, added] of changed) {
      if (added) {
        el.removeAttribute("data-newsletter-trigger");
        el.removeAttribute("aria-haspopup");
        el.removeAttribute("aria-controls");
        el.removeAttribute("aria-expanded");
      }
    }
  };
}

function handleTrigger(event) {
  if (event.defaultPrevented || event.button > 0) return;
  const source = event.target?.closest ? event.target : event.target?.parentElement;
  const trigger = source?.closest?.("[data-newsletter-trigger]");
  if (!trigger || trigger.disabled || trigger.getAttribute("aria-disabled") === "true") return;
  if (trigger.tagName === "A" && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  event.preventDefault();
  openNewsletterModal({ trigger });
}

function handleOpenEvent(event) {
  const detail = event?.detail;
  openNewsletterModal(detail && typeof detail === "object" && detail.trigger ? { trigger: detail.trigger } : {});
}

function handleDeepLink() {
  if (hasDeepLink()) openNewsletterModal();
}

function handleKeydown(event) {
  if (!overlay || overlay.hidden) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeNewsletterModal();
    return;
  }
  if (event.key === "Tab") {
    const items = focusableElements();
    if (!items.length) {
      event.preventDefault();
      dialog.focus();
    } else {
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !items.includes(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !items.includes(active))) {
        event.preventDefault();
        first.focus();
      }
    }
    event.stopImmediatePropagation();
    return;
  }
  // Keep page-level shortcuts from acting behind the modal, while preserving typing.
  event.stopPropagation();
}

function handleFocus(event) {
  if (overlay && !overlay.hidden && !dialog.contains(event.target)) {
    (focusableElements()[0] || dialog).focus({ preventScroll: true });
  }
}

export function initKitNewsletter() {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  if (initialized) return window.MushroomNewsletter;
  initialized = true;

  window.MushroomNewsletter = Object.freeze({
    open: openNewsletterModal,
    close: closeNewsletterModal,
    subscribe: (input) => subscribeToKit(input).then((result) => {
      if (result.ok && overlay && dialog.dataset.state !== "submitting") {
        $(".msh-nl-form").reset();
        showSuccess();
      }
      return result;
    }),
    bindTrigger,
    config: KIT_NEWSLETTER_CONFIG,
    isSubscribed: () => isNewsletterSubscribed(),
  });

  document.addEventListener("click", handleTrigger);
  document.addEventListener("mushroom:newsletter-open", handleOpenEvent);
  window.addEventListener("mushroom:newsletter-open", handleOpenEvent);
  window.addEventListener("keydown", handleKeydown, true);
  document.addEventListener("focusin", handleFocus);
  window.addEventListener("hashchange", handleDeepLink);
  window.addEventListener("popstate", handleDeepLink);

  const start = () => {
    syncTriggers();
    handleDeepLink();
  };
  if (document.body && document.readyState !== "loading") start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });

  return window.MushroomNewsletter;
}
