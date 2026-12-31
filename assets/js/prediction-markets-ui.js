/**
 * Mushroom v3 — Prediction Market UI Components (Polymarket + Kalshi)
 * Pure ES module, zero dependencies, XSS-safe HTML string renderers.
 */

export function escHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeHref(url) {
  const u = String(url || "").trim();
  return /^https?:\/\//i.test(u) ? u : "#";
}

export function fmtUsd(n) {
  const v = Number(n) || 0;
  if (v >= 1e6) return "$" + (v / 1e6).toFixed(v >= 1e7 ? 1 : 2) + "M";
  if (v >= 1e3) return "$" + (v / 1e3).toFixed(v >= 1e5 ? 0 : 1) + "K";
  return "$" + Math.round(v);
}

export function fmtPct(prob) {
  const p = Math.max(0, Math.min(1, Number(prob) || 0)) * 100;
  return (p < 1 && p > 0 ? "<1" : Math.round(p)) + "%";
}

export function fmtDelta(delta) {
  if (delta === null || delta === undefined || !Number.isFinite(Number(delta))) {
    return { text: "—", cls: "pm-delta--flat" };
  }
  const d = Number(delta);
  if (Math.abs(d) < 0.05) return { text: "0.0¢", cls: "pm-delta--flat" };
  const sign = d > 0 ? "+" : "";
  return { text: sign + d.toFixed(1) + "¢", cls: d > 0 ? "pm-delta--up" : "pm-delta--down" };
}

export function fmtCloseDate(iso) {
  if (!iso) return "Open";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Open";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function alignClass(alignment) {
  const low = String(alignment || "").toLowerCase();
  if (low === "divergent") return "pm-align--divergent";
  if (low === "confirming") return "pm-align--confirming";
  if (low === "catalyst") return "pm-align--catalyst";
  return "pm-align--priced-in";
}

/**
 * Compact inline prediction-market strip for a Mushroom signal card.
 * Returns empty string when no genuine contextual match exists.
 */
export function renderSignalMarketStrip(matchResult, opts = {}) {
  if (!matchResult || !Array.isArray(matchResult.matches) || matchResult.matches.length === 0) return "";
  const venues = matchResult.venuesMatched || [];
  const venueLabel = venues.length === 2 ? "Polymarket + Kalshi" : venues[0] === "kalshi" ? "Kalshi" : "Polymarket";
  const cv = matchResult.crossVenue;
  const spreadChip = cv && cv.comparable
    ? '<span class="pm-spread-chip" title="Cross-venue YES probability spread">' + escHtml(cv.spreadPts.toFixed(cv.spreadPts % 1 === 0 ? 0 : 1) + "¢ spread") + "</span>"
    : "";
  const sigAttr = matchResult.signalId ? ' data-pm-signal-id="' + escHtml(matchResult.signalId) + '"' : "";

  const rowsHtml = matchResult.matches.slice(0, 2).map((item) => {
    const m = item.market;
    const isPoly = item.venue === "polymarket";
    const venueTag = isPoly ? '<span class="pm-venue pm-venue--poly">POLY</span>' : '<span class="pm-venue pm-venue--kalshi">KALSHI</span>';
    const d = fmtDelta(m.change24h);
    const corrText = item.correlationScore + "% · " + item.alignment;
    return (
      '<a class="pm-row" style="--pm-prob:' + Math.max(0, Math.min(100, Math.round((Number(m.yesProb) || 0) * 100))) + '%" href="' + escHtml(safeHref(m.url)) + '" target="_blank" rel="noopener noreferrer" title="' + escHtml(m.question) + '">' +
        venueTag +
        '<span class="pm-q">' + escHtml(m.question) + " · Event link</span>" +
        '<span class="pm-odds"><span class="pm-yes"><span class="pm-yes-lbl">YES</span>' + escHtml(fmtPct(m.yesProb)) + '</span><span class="pm-delta ' + d.cls + '">' + escHtml(d.text) + "</span></span>" +
        '<span class="pm-corr-pill ' + alignClass(item.alignment) + '">' + escHtml(corrText) + "</span>" +
      "</a>"
    );
  }).join("");

  return (
    '<section class="pm-strip" aria-label="Related prediction markets"' + sigAttr + ">" +
      '<div class="pm-strip-head">' +
        '<span class="pm-strip-label"><span class="pm-strip-label-dot" aria-hidden="true"></span>Related Markets · ' + escHtml(venueLabel) + "</span>" +
        '<span class="pm-strip-meta">' + spreadChip + '<button type="button" class="pm-expand-btn" data-pm-expand="1"' + sigAttr + ">Correlation ↗</button></span>" +
      "</div>" +
      '<div class="pm-rows">' + rowsHtml + "</div>" +
    "</section>"
  );
}

/**
 * Expanded Correlation Inspector Panel / Drawer for a matched signal.
 */
export function renderMarketCorrelationPanel(signal, matchResult) {
  if (!matchResult || !Array.isArray(matchResult.matches) || matchResult.matches.length === 0) return "";
  const cv = matchResult.crossVenue;
  const spreadBanner = cv
    ? (
      '<div class="pm-spread-banner">' +
        '<div><div class="pm-spread-banner-title">' + (cv.comparable ? "Cross-Venue Arbitrage / Spread" : "Dual-Venue Contextual Coverage") + "</div>" +
        '<div class="pm-spread-banner-val">' + escHtml(cv.summary) + "</div></div>" +
        (cv.comparable ? '<span class="pm-spread-chip">Consensus ' + escHtml(fmtPct(cv.consensusProb)) + " YES</span>" : "") +
      "</div>"
    )
    : "";

  const cardsHtml = matchResult.matches.map((item) => {
    const m = item.market;
    const isPoly = item.venue === "polymarket";
    const venueName = isPoly ? "Polymarket" : "Kalshi";
    const venueTag = isPoly ? '<span class="pm-venue pm-venue--poly">POLYMARKET</span>' : '<span class="pm-venue pm-venue--kalshi">KALSHI</span>';
    const barCls = isPoly ? "pm-bar-yes--poly" : "pm-bar-yes--kalshi";
    const d = fmtDelta(m.change24h);
    const yesWidth = Math.max(2, Math.min(98, Math.round(m.yesProb * 100)));
    const chipsHtml = (item.matchedTerms || []).map((t) => '<span class="pm-chip">' + escHtml(t) + "</span>").join("");
    const volStr = fmtUsd(m.volume24h) + " 24h vol · " + fmtUsd(m.liquidity) + " liq";
    return (
      '<article class="pm-card">' +
        '<div class="pm-card-top">' + venueTag + '<span class="pm-corr-pill ' + alignClass(item.alignment) + '">' + escHtml(item.strength + " · " + item.alignment) + "</span></div>" +
        '<h4 class="pm-card-q">' + escHtml(m.question) + "</h4>" +
        '<div class="pm-prob-row">' +
          '<span><span class="pm-prob-big">' + escHtml(fmtPct(m.yesProb)) + '</span> <span class="pm-yes-lbl">YES</span> <span class="pm-delta ' + d.cls + '">' + escHtml(d.text) + "</span></span>" +
          '<span class="pm-prob-no">NO ' + escHtml(fmtPct(m.noProb)) + "</span>" +
        "</div>" +
        '<div class="pm-bar-track" role="img" aria-label="YES probability ' + escHtml(fmtPct(m.yesProb)) + '"><div class="pm-bar-yes ' + barCls + '" style="width:' + yesWidth + '%"></div></div>' +
        '<div class="pm-stats-row"><span>' + escHtml(volStr) + "</span><span>Closes " + escHtml(fmtCloseDate(m.closeTime)) + "</span></div>" +
        '<div class="pm-stats-row">' + escHtml([m.id, m.quoteSource, m.quoteType, m.quoteAsOf].filter(Boolean).join(" · ")) + "</div>" +
        '<div class="pm-rationale-box">' +
          '<div class="pm-rationale-head"><span class="pm-score-num">Article ↔ Market Correlation: ' + escHtml(item.correlationScore) + "/100</span></div>" +
          '<p class="pm-rationale-text">' + escHtml(item.rationale) + "</p>" +
          (chipsHtml ? '<div class="pm-chips">' + chipsHtml + "</div>" : "") +
        "</div>" +
        '<a class="pm-cta" href="' + escHtml(safeHref(m.url)) + '" target="_blank" rel="noopener noreferrer">Open event on ' + escHtml(venueName) + " ↗</a>" +
      "</article>"
    );
  }).join("");

  return (
    '<section class="pm-panel" aria-label="Prediction market correlation inspector">' +
      '<header class="pm-panel-head">' +
        '<div>' +
          '<div class="pm-panel-eyebrow">Article ↔ Prediction Market Correlation</div>' +
          '<h3 class="pm-panel-title">' + escHtml((signal && signal.title) || "Signal") + "</h3>" +
          (signal && signal.source ? '<div class="pm-panel-source">' + escHtml(signal.source) + (signal.category ? " · " + escHtml(signal.category) : "") + "</div>" : "") +
        "</div>" +
      "</header>" +
      spreadBanner +
      '<div class="pm-cards-grid">' + cardsHtml + "</div>" +
    "</section>"
  );
}

let pmModalRoot = null;
let pmLastFocus = null;

function ensureModalRoot() {
  if (typeof document === "undefined") return null;
  if (pmModalRoot && pmModalRoot.isConnected) return pmModalRoot;
  const backdrop = document.createElement("div");
  backdrop.className = "pm-modal-backdrop";
  backdrop.hidden = true;
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", "Article to prediction market correlation");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeMarketCorrelationModal();
  });
  document.body.appendChild(backdrop);
  pmModalRoot = backdrop;
  return backdrop;
}

export function isMarketCorrelationModalOpen() {
  return Boolean(pmModalRoot && !pmModalRoot.hidden);
}

export function closeMarketCorrelationModal() {
  if (!pmModalRoot || pmModalRoot.hidden) return;
  pmModalRoot.hidden = true;
  pmModalRoot.replaceChildren();
  document.body.classList.remove("pm-modal-open");
  if (pmLastFocus && typeof pmLastFocus.focus === "function") {
    try { pmLastFocus.focus(); } catch { /* ignore */ }
  }
  pmLastFocus = null;
}

export function openMarketCorrelationModal(signal, matchResult) {
  if (typeof document === "undefined" || !matchResult || !matchResult.matches?.length) return;
  const backdrop = ensureModalRoot();
  if (!backdrop) return;
  pmLastFocus = document.activeElement;

  const dialog = document.createElement("div");
  dialog.className = "pm-modal";
  dialog.tabIndex = -1;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "pm-modal-close";
  closeBtn.setAttribute("aria-label", "Close correlation inspector");
  closeBtn.textContent = "×";
  closeBtn.addEventListener("click", () => closeMarketCorrelationModal());

  const body = document.createElement("div");
  body.className = "pm-modal-body";
  body.innerHTML = renderMarketCorrelationPanel(signal, matchResult);

  dialog.append(closeBtn, body);
  backdrop.replaceChildren(dialog);
  backdrop.hidden = false;
  document.body.classList.add("pm-modal-open");
  dialog.focus();
}

/**
 * Mounts an interactive inline market strip DOM node for a Mushroom signal card.
 * Stops click/keydown propagation so interacting with the strip or Correlation button
 * never triggers the parent card's click handler.
 */
export function mountSignalMarketStrip(signal, matchResult) {
  if (typeof document === "undefined") return null;
  const html = renderSignalMarketStrip(matchResult);
  if (!html) return null;
  const tpl = document.createElement("template");
  tpl.innerHTML = html.trim();
  const strip = tpl.content.firstElementChild;
  if (!strip) return null;

  strip.addEventListener("click", (e) => {
    e.stopPropagation();
    const btn = e.target && e.target.closest ? e.target.closest("[data-pm-expand]") : null;
    if (btn) {
      e.preventDefault();
      openMarketCorrelationModal(signal, matchResult);
    }
  });
  strip.addEventListener("keydown", (e) => {
    e.stopPropagation();
  });
  return strip;
}
