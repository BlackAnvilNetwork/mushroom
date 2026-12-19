// Cmd+K / Ctrl+K / '/' Global Command Palette.
// Instant fuzzy search across views, actions, live alerts, clusters, 4,997 signals, and 486 feeds.

import { fmtAge } from "./util.js";
import { MODAL_STATE, MODAL_TRANSITIONS, transitionState } from "./state-machines.js";

let modalEl = null;
let modalState = MODAL_STATE.CLOSED;
let inputEl = null;
let listEl = null;
let activeIdx = 0;
let currentResults = [];
let paletteProvider = null;
let lastFocus = null;

function transitionPalette(event) {
  const transition = transitionState(modalState, event, MODAL_TRANSITIONS);
  if (!transition.accepted) return false;
  modalState = transition.state;
  return true;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  return node;
}

function scoreMatch(text, terms) {
  const hay = String(text || "").toLowerCase();
  let score = 0;
  for (const t of terms) {
    const idx = hay.indexOf(t);
    if (idx < 0) return 0;
    score += idx === 0 ? 5 : 2;
  }
  return score;
}

function buildResults(query) {
  const ctx = paletteProvider?.() || {};
  const q = String(query || "").trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  const items = [];

  const views = [
    { group: "Navigate", title: "Observatory · World Board", hint: "Digest, regime, alerts & domain pulse", run: () => ctx.goView?.("digest", "board") },
    { group: "Navigate", title: "Observatory · World Map Cockpit", hint: "Interactive SVG map + 24h GDELT scrubber", run: () => ctx.goView?.("digest", "map") },
    { group: "Navigate", title: "Observatory · Dense Cards", hint: "Cross-domain bento intelligence cards", run: () => ctx.goView?.("digest", "cards") },
    { group: "Navigate", title: "Explore · Search & Filter Signals", hint: `${(ctx.signals || []).length.toLocaleString()} live signals`, run: () => ctx.goView?.("explore") },
    { group: "Navigate", title: "Measured · Live Charts", hint: "Quakes, rates, macro & crypto series", run: () => ctx.goView?.("charts") },
    { group: "Navigate", title: "Feeds · Source Health Telemetry", hint: `${(ctx.adapters || []).length} configured feeds`, run: () => ctx.goView?.("sources") },
    { group: "Navigate", title: "Deep now · Archive Research Desks", hint: "OpenAlex, Crossref, GDELT, SEC, Wiki", run: () => ctx.goView?.("bulk") },
    { group: "Navigate", title: "Agents · JSON & API Workbench", hint: "Static endpoints, curl & bulk catalog", run: () => ctx.goView?.("agent") },
    { group: "Navigate", title: "Radio · Global Live Radio Map", hint: "210+ live stations · 19 genres · uninterrupted playback", run: () => ctx.goView?.("radio") },
    { group: "Actions", title: "Toggle Light / Dark Theme", hint: "Switch between Obsidian & Broadsheet themes", run: () => ctx.toggleTheme?.() },
    { group: "Actions", title: "Refresh All Live Feeds", hint: "Force sweep across browser-direct adapters", run: () => ctx.refreshAll?.() },
  ];

  if (!terms.length) {
    items.push(...views);
    for (const alert of (ctx.alerts || []).slice(0, 4)) {
      items.push({
        group: "Active Alerts",
        title: alert.title,
        hint: `${alert.kind || "alert"}${alert.severity != null ? ` · severity ${alert.severity}` : ""}`,
        badge: String(alert.kind || "ALERT").toUpperCase().slice(0, 8),
        run: () => ctx.inspectAlert?.(alert),
      });
    }
    return items;
  }

  // Filter views & actions
  for (const v of views) {
    const s = scoreMatch(`${v.title} ${v.hint}`, terms);
    if (s > 0) items.push({ ...v, _s: s + 10 });
  }

  // Filter alerts
  for (const alert of ctx.alerts || []) {
    const s = scoreMatch(`${alert.title} ${alert.kind}`, terms);
    if (s > 0) {
      items.push({
        group: "Active Alerts",
        title: alert.title,
        hint: String(alert.kind || "alert"),
        badge: "ALERT",
        _s: s + 6,
        run: () => ctx.inspectAlert?.(alert),
      });
    }
  }

  // Filter clusters
  for (const cluster of ctx.clusters || []) {
    const s = scoreMatch(`${cluster.label} ${cluster.channel} ${(cluster.sources || []).join(" ")}`, terms);
    if (s > 0) {
      items.push({
        group: "Narrative Clusters",
        title: cluster.label,
        hint: `${cluster.count} sources · ${cluster.channel || "cluster"}`,
        badge: `${cluster.count}×`,
        _s: s + 5,
        run: () => ctx.inspectCluster?.(cluster),
      });
    }
  }

  // Filter signals (top 12)
  const sigMatches = [];
  for (const sig of ctx.signals || []) {
    const s = scoreMatch(`${sig.title} ${sig.source} ${sig.category} ${(sig.tags || []).join(" ")}`, terms);
    if (s > 0) sigMatches.push({ sig, s });
  }
  sigMatches.sort((a, b) => b.s - a.s || (b.sig.score || 0) - (a.sig.score || 0));
  for (const { sig } of sigMatches.slice(0, 12)) {
    items.push({
      group: "Signals",
      title: sig.title,
      hint: `${sig.source || sig.category} · ${sig.timestamp ? fmtAge(sig.timestamp) : ""}`,
      badge: sig.category?.split("/")[0]?.trim() || "Signal",
      _s: 3,
      run: () => ctx.inspectSignal?.(sig),
    });
  }

  // Filter feeds (top 6)
  const feedMatches = [];
  for (const ad of ctx.adapters || []) {
    const s = scoreMatch(`${ad.name} ${ad.id} ${ad.category || ""}`, terms);
    if (s > 0) feedMatches.push({ ad, s });
  }
  feedMatches.sort((a, b) => b.s - a.s);
  for (const { ad } of feedMatches.slice(0, 6)) {
    items.push({
      group: "Feeds",
      title: ad.name,
      hint: `${ad.category || "Feed"} · ${ad.id}`,
      badge: "FEED",
      _s: 2,
      run: () => ctx.goFeed?.(ad.name),
    });
  }

  // Always offer full Explore search
  items.push({
    group: "Search",
    title: `Filter all signals in Explore for "${query.trim()}"`,
    hint: "Press Shift+Enter or click to search the full Explore stream",
    badge: "EXPLORE",
    _s: 1,
    run: () => ctx.searchExplore?.(query.trim()),
  });

  return items;
}

function renderList() {
  if (!listEl) return;
  listEl.replaceChildren();
  if (!currentResults.length) {
    listEl.append(el("p", { class: "v2-cmdk-empty" }, "No matching views, alerts, signals, or feeds."));
    return;
  }
  let lastGroup = "";
  currentResults.forEach((item, idx) => {
    if (item.group !== lastGroup) {
      lastGroup = item.group;
      listEl.append(el("div", { class: "v2-cmdk-group" }, item.group));
    }
    const row = el(
      "button",
      {
        type: "button",
        class: `v2-cmdk-item${idx === activeIdx ? " is-active" : ""}`,
        role: "option",
        "aria-selected": idx === activeIdx ? "true" : "false",
        onMouseenter: () => {
          activeIdx = idx;
          syncActive();
        },
        onClick: () => {
          closeCommandPalette();
          item.run?.();
        },
      },
      [
        el("div", { class: "v2-cmdk-item-main" }, [
          el("span", { class: "v2-cmdk-item-title" }, item.title),
          item.hint ? el("small", { class: "v2-cmdk-item-hint" }, item.hint) : null,
        ]),
        item.badge ? el("span", { class: "v2-cmdk-badge" }, item.badge) : null,
      ],
    );
    listEl.append(row);
  });
}

function syncActive() {
  if (!listEl) return;
  const rows = listEl.querySelectorAll(".v2-cmdk-item");
  rows.forEach((r, i) => {
    r.classList.toggle("is-active", i === activeIdx);
    r.setAttribute("aria-selected", i === activeIdx ? "true" : "false");
    if (i === activeIdx) r.scrollIntoView({ block: "nearest" });
  });
}

function ensureModal() {
  if (modalEl) return modalEl;
  const root = document.querySelector("#v2-cmdk-root") || document.body.appendChild(el("div", { id: "v2-cmdk-root" }));
  const backdrop = el("div", {
    class: "v2-cmdk-backdrop",
    hidden: "true",
    onClick: (e) => {
      if (e.target === backdrop) closeCommandPalette();
    },
  });

  inputEl = el("input", {
    type: "search",
    class: "v2-cmdk-input",
    placeholder: "Search 4,997 signals, 486 feeds, alerts, or jump to any tab…",
    "aria-label": "Command palette search",
    autocomplete: "off",
    onInput: () => {
      activeIdx = 0;
      currentResults = buildResults(inputEl.value);
      renderList();
    },
    onKeydown: (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        activeIdx = Math.min(currentResults.length - 1, activeIdx + 1);
        syncActive();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        activeIdx = Math.max(0, activeIdx - 1);
        syncActive();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (event.shiftKey && inputEl.value.trim()) {
          const q = inputEl.value.trim();
          closeCommandPalette();
          paletteProvider?.()?.searchExplore?.(q);
          return;
        }
        const picked = currentResults[activeIdx];
        if (picked) {
          closeCommandPalette();
          picked.run?.();
        }
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeCommandPalette();
      }
    },
  });

  listEl = el("div", { class: "v2-cmdk-list", role: "listbox" });

  const dialog = el(
    "div",
    {
      class: "v2-cmdk-dialog",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": "Command palette",
    },
    [
      el("div", { class: "v2-cmdk-head" }, [
        el("span", { class: "v2-cmdk-icon", "aria-hidden": "true" }, "⌘"),
        inputEl,
        el("button", { type: "button", class: "v2-cmdk-esc", onClick: () => closeCommandPalette() }, "ESC"),
      ]),
      listEl,
      el("footer", { class: "v2-cmdk-foot" }, [
        el("span", {}, "↑↓ Navigate"),
        el("span", {}, "↵ Open"),
        el("span", {}, "⇧↵ Search in Explore"),
      ]),
    ],
  );

  backdrop.append(dialog);
  root.replaceChildren(backdrop);
  modalEl = backdrop;
  return modalEl;
}

export function isCommandPaletteOpen() {
  return modalState === MODAL_STATE.OPEN;
}

export function openCommandPalette(initialQuery = "") {
  const modal = ensureModal();
  if (!isCommandPaletteOpen()) {
    lastFocus = document.activeElement;
    transitionPalette("OPEN");
  }
  inputEl.value = initialQuery;
  activeIdx = 0;
  currentResults = buildResults(initialQuery);
  renderList();
  modal.hidden = false;
  requestAnimationFrame(() => {
    if (modalState !== MODAL_STATE.OPEN || modalEl !== modal) return;
    modal.classList.add("is-open");
    inputEl.focus();
    inputEl.select();
  });
}

export function closeCommandPalette() {
  if (!modalEl || !transitionPalette("CLOSE")) return;
  modalEl.classList.remove("is-open");
  modalEl.hidden = true;
  if (lastFocus && typeof lastFocus.focus === "function") {
    try { lastFocus.focus(); } catch { /* ignore */ }
  }
  lastFocus = null;
}

export function initCommandPalette(provider) {
  paletteProvider = provider;
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (isCommandPaletteOpen()) closeCommandPalette();
      else openCommandPalette("");
    }
  });
}
