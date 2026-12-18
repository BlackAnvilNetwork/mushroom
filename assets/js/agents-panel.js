/** Agents tab: copy actions, static JSON, digest preview, schema. */

export const DIGEST_SCHEMA = {
  $comment: "Mushroom 15-minute digest for an autonomous agent. Cite source name and URL. Do not invent numbers that are not in the payload.",
  generated_at: "ISO-8601 timestamp of this slice",
  window_minutes: "integer, 15",
  headline: "one-line regime, tape, and lead-story channel",
  briefing: {
    instruction: "string",
    what_changed: "string, same facts as headline",
    watch_now: ["kind: title"],
    tell_a_human: ["string"],
    gdelt_window: "YYYYMMDDHHMMSS or null",
    next_refresh_minutes: 15,
  },
  alerts: [{ kind: "earthquake|weather|cyber|world_event|crypto_mover", title: "string", url: "string", severity: "string or number" }],
  opportunities: [{ kind: "string", title: "string", why_it_matters: "string", url: "string", source: "string", timestamp: "ISO-8601" }],
  categories: {
    business: ["byte"],
    tech: ["byte"],
    markets: ["byte"],
    trending: ["byte"],
    world: ["byte"],
    jobs: ["byte"],
  },
  byte: { title: "string", why_it_matters: "string", url: "string", score: "number", source: "string", source_id: "string", timestamp: "ISO-8601" },
  movers: {
    crypto: [{ symbol: "string", name: "string", change_pct: "number", price_usd: "number|null", url: "string" }],
    fx: [{ pair: "string", rate: "number", url: "string" }],
  },
  stats: { signals: "number", sources_reporting: "number", sources_degraded: "number", gdelt_events: "number" },
  analysis: "optional. regime, clusters (token, label, count, channel), tape. Present on the in-browser digest.",
  static_files: {
    "data/windows/current.json": "frozen 15-minute world slice",
    "data/windows/index.json": "index of recent 15-minute windows",
    "data/digest.json": "committed seed digest",
    "data/seed-snapshot.json": "full seed signals",
    "data/search-index.json": "compact search index",
    "data/sources-catalog.json": "source catalog (501 sources)",
    "data/bulk-index.json": "bulk dataset catalog, 100M+ records",
    "data/manifest.json": "window totals and per-source health",
  },
};

const STATIC_LINKS = [
  ["./data/windows/current.json", "Current 15-minute world slice"],
  ["./data/windows/index.json", "Index of recent 15-minute windows"],
  ["./data/digest.json", "Seed digest JSON"],
  ["./data/seed-snapshot.json", "Full seed signals"],
  ["./data/search-index.json", "Compact search index"],
  ["./data/sources-catalog.json", "Sources catalog"],
  ["./data/bulk-index.json", "Bulk dataset catalog"],
  ["./data/manifest.json", "Window manifest"],
];

export function ensureDeepAgentsStyles() {
  if (document.querySelector("link[data-deep-agents]")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "./assets/css/deep-agents-upgrades.css";
  link.dataset.deepAgents = "1";
  document.head.append(link);
}

/** Latin-only headline so sigma and odd dashes do not render as stray separators. */
export function cleanAgentHeadline(text) {
  return String(text || "")
    .replace(/\s*σ\s*/g, " stdev ")
    .replace(/\s*Σ\s*/g, " stdev ")
    .replace(/[−–—]/g, "-")
    .replace(/[×✕]/g, "x")
    .replace(/[·•∙‧]/g, " | ")
    .replace(/[\u0000-\u001f\u007f\u200b\u200c\u200d\ufeff\uFFFD]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+\|/g, " |")
    .trim();
}

function showToast(message) {
  let toast = document.querySelector("#da-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "da-toast";
    toast.setAttribute("role", "status");
    document.body.append(toast);
  }
  toast.textContent = message;
  toast.classList.add("is-on");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("is-on"), 1600);
}

let copiedLabel = "";
let copiedUntil = 0;
let copiedMessage = "";

function flashCopied(button, message) {
  const label = button.dataset.label || button.textContent;
  button.dataset.label = label;
  copiedLabel = label;
  copiedMessage = message || "Copied!";
  copiedUntil = Date.now() + 1600;
  button.textContent = "Copied!";
  button.classList.add("is-copied");
  showToast(message || "Copied!");
  clearTimeout(flashCopied.timer);
  flashCopied.timer = setTimeout(() => {
    if (Date.now() < copiedUntil) return;
    copiedLabel = "";
    copiedUntil = 0;
    document.querySelectorAll(".da-copy").forEach((node) => {
      if (node.dataset.label) node.textContent = node.dataset.label;
      node.classList.remove("is-copied");
    });
  }, 1600);
}

export function renderAgentsPanel({ h, digest, copyText, digestExport, signalIndexExport, markdownExport, promptExport }) {
  ensureDeepAgentsStyles();
  const wrap = h("div", { class: "view da-root da-agents" });
  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Agent toolkit"),
      h(
        "p",
        {},
        "Copy the in-browser digest export, the full signal index sample, or fetch static JSON — including windows/current.json for the committed slice and Deep now live bulk queries.",
      ),
    ]),
  );

  const briefing = digest?.briefing || {};
  if (briefing.instruction) {
    wrap.append(
      h("section", { class: "panel briefing-panel" }, [
        h("h2", {}, "Briefing for your agent"),
        h("p", {}, briefing.instruction),
        h(
          "p",
          { class: "muted" },
          `${briefing.tell_a_human?.length || 0} tell-a-human lines and ${briefing.watch_now?.length || 0} watch-now items are on the Digest desk and included in every copy button below. Refreshes every ${briefing.next_refresh_minutes || 15} minutes.`,
        ),
      ]),
    );
  }

  const buttons = [
    ["Copy digest export", () => JSON.stringify(digestExport(), null, 2), "Digest export copied"],
    ["Copy full signal index", () => JSON.stringify(signalIndexExport(), null, 2), "Signal index copied"],
    ["Copy Markdown", () => markdownExport(), "Markdown copied"],
    ["Copy briefing prompt", () => promptExport(), "Prompt copied"],
  ];
  const actions = h("div", { class: "agent-actions" });
  for (const [label, read, message] of buttons) {
    const button = h(
      "button",
      {
        type: "button",
        class: "da-copy",
        onClick: async (event) => {
          const node = event.currentTarget;
          flashCopied(node, message);
          const status = document.querySelector("#copy-status");
          if (status) status.textContent = message;
          await copyText(read(), message);
        },
      },
      label,
    );
    button.dataset.label = label;
    if (label === copiedLabel && Date.now() < copiedUntil) {
      button.textContent = "Copied!";
      button.classList.add("is-copied");
    }
    actions.append(button);
  }
  wrap.append(actions);
  wrap.append(
    h("p", { id: "copy-status", class: "muted", "aria-live": "polite" }, Date.now() < copiedUntil ? copiedMessage : ""),
  );

  const links = h("ul", { class: "agent-links" });
  for (const [href, label] of STATIC_LINKS) {
    links.append(
      h("li", {}, [
        h("a", { href, target: "_blank", rel: "noreferrer" }, label),
        h("code", {}, href.replace("./", "")),
      ]),
    );
  }
  wrap.append(
    h("section", { class: "panel" }, [
      h("h2", {}, "Static JSON"),
      h(
        "p",
        { class: "muted" },
        "Use windows/current.json for the frozen 15-minute payload. sources-catalog.json, bulk-index.json, and manifest.json are committed next to the seed.",
      ),
      links,
    ]),
  );

  let preview = "";
  try {
    preview = JSON.stringify(digestExport(), null, 2);
  } catch (error) {
    preview = `{"error":${JSON.stringify(error.message || String(error))}}`;
  }
  wrap.append(
    h("section", { class: "panel" }, [
      h("h2", {}, "Headline in this browser"),
      h("p", { class: "da-headline" }, cleanAgentHeadline(digest?.headline || "")),
      h("details", { class: "da-fold" }, [
        h("summary", {}, "Live 15-minute digest JSON"),
        h(
          "p",
          { class: "muted da-schema-note" },
          "Built in this browser from the current signal set. Same object the digest export button copies.",
        ),
        h("pre", { class: "digest-preview da-json" }, preview),
      ]),
      h("details", { class: "da-fold" }, [
        h("summary", {}, "Machine-readable schema"),
        h(
          "p",
          { class: "muted da-schema-note" },
          "Field guide for the digest export. Values are types and notes, not live measurements.",
        ),
        h("pre", { class: "digest-preview da-json" }, JSON.stringify(DIGEST_SCHEMA, null, 2)),
      ]),
    ]),
  );
  return wrap;
}
