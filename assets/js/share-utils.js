import { encodePointer } from "./pointer-codec.js";

/**
 * Mushroom Viral Article Sharing — Pure Utilities
 * Deterministic, zero-dependency ES module (browser + Node compatible).
 */

export const SITE_ORIGIN = "https://newsmash.org";
export const OG_IMAGE_URL = `${SITE_ORIGIN}/assets/img/og-mushroom.png`;
export const X_MAX_CHARS = 280;
export const X_TCO_URL_LEN = 23;

const DESK_LABELS = {
  markets: "Markets & Crypto",
  geopolitics: "Geopolitics",
  world: "World",
  earth: "Earth & Hazards",
  tech: "Tech & AI",
  business: "Business",
  research: "Research",
  jobs: "Jobs & Talent",
  trending: "Trending",
  space: "Space",
};

const DESK_COLORS = {
  markets: "#e4b15a",
  business: "#e4b15a",
  geopolitics: "#8cc0ff",
  world: "#8cc0ff",
  earth: "#ff8266",
  tech: "#b6e36a",
  research: "#c6a8ff",
  jobs: "#7dcea0",
  trending: "#f0b86e",
  space: "#9dd6ff",
};

/**
 * Clean ASCII slug for filenames & readable tokens.
 */
export function slugify(text, maxLen = 52) {
  const raw = String(text || "signal")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (raw || "signal").slice(0, maxLen).replace(/-+$/g, "") || "signal";
}

/**
 * Deterministic 32-bit FNV-1a hex hash (fallback when signal.id isn't hex-like).
 */
function fnv1aHex(input) {
  let h = 0x811c9dc5;
  const str = String(input || "");
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Stable, URL-safe short ID for static s/<short-id>.html share pages.
 */
export function shortSignalId(signalOrId) {
  const id = typeof signalOrId === "string"
    ? signalOrId
    : String(signalOrId?.id || signalOrId?.url || signalOrId?.title || "");
  const clean = id.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  if (clean.length >= 12) return clean.slice(0, 12);
  const h1 = fnv1aHex(id);
  const h2 = fnv1aHex("msh:" + id);
  return (h1 + h2).slice(0, 12);
}

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  hellip: "…",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
};

/**
 * Decode common HTML entities (named + decimal/hex numeric) up to two passes
 * so double-encoded RSS payloads like &amp;lt;p&amp;gt; are cleanly resolved.
 */
export function decodeHtmlEntities(value) {
  let s = String(value ?? "");
  for (let pass = 0; pass < 2; pass++) {
    const next = s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, ent) => {
      if (ent.startsWith("#x") || ent.startsWith("#X")) {
        const code = Number.parseInt(ent.slice(2), 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (ent.startsWith("#")) {
        const code = Number.parseInt(ent.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      const mapped = NAMED_ENTITIES[ent.toLowerCase()];
      return mapped !== undefined ? mapped : match;
    });
    if (next === s) break;
    s = next;
  }
  return s;
}

/**
 * Strip raw & double-encoded HTML tags, scripts/styles, and RSS boilerplate,
 * returning clean plain text safe for meta descriptions, OG tags, and SSR HTML.
 */
export function stripHtml(value) {
  if (value == null) return "";
  let s = decodeHtmlEntities(String(value));
  // Drop script/style blocks completely
  s = s.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  // Replace block-level / line-break tags with spaces so words don't glue together
  s = s.replace(/<\/?(?:p|div|br|li|ul|ol|h[1-6]|blockquote|tr|td|th|article|section|header|footer)[^>]*>/gi, " ");
  // Strip any remaining HTML tags
  s = s.replace(/<[^>]+>/g, " ");
  // Decode entities once more in case tags wrapped entity-encoded text
  s = decodeHtmlEntities(s);
  // Strip stray angle-bracket remnants from truncated RSS tags
  s = s.replace(/<\/?[a-z][a-z0-9:-]*(?:\s[^>]*)?$/i, " ");
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Clean single-line plain text helper (HTML-stripped & entity-decoded).
 */
export function cleanText(value, maxLen = 0) {
  const s = stripHtml(value);
  if (!maxLen || s.length <= maxLen) return s;
  return s.slice(0, Math.max(1, maxLen - 1)).trimEnd() + "…";
}

/**
 * Canonical semantic slug + shortId for /signal/<slug>-<shortId>/ URLs.
 */
export function canonicalSignalSlug(signal, shortId = null) {
  const sid = shortId || shortSignalId(signal);
  const titleSlug = slugify(cleanText(signal?.title || "signal"), 56);
  return `${titleSlug}-${sid}`;
}

export function canonicalSignalPath(signal, shortId = null) {
  return `signal/${canonicalSignalSlug(signal, shortId)}/`;
}

/**
 * Resolve display desk key & label for any signal or digest item.
 */
export function resolveDeskInfo(signal) {
  const rawKey = String(signal?._desk || signal?.categoryId || signal?.desk || "").toLowerCase().trim();
  const label =
    DESK_LABELS[rawKey] ||
    cleanText(signal?.category || "", 28) ||
    "Global Intelligence";
  const color = DESK_COLORS[rawKey] || "#e4b15a";
  return { key: rawKey || "world", label, color };
}

/**
 * Normalize relevancy score (0..100) and tier (S/A/B/C).
 */
export function computeRelevancy(signal, rankObj = null) {
  const rank = rankObj || signal?._rank || signal?.rank || null;
  let score = null;
  if (rank && Number.isFinite(Number(rank.score))) {
    score = Math.round(Math.max(1, Math.min(100, Number(rank.score))));
  } else if (Number.isFinite(Number(signal?.score))) {
    const raw = Number(signal.score);
    score = raw <= 1.5
      ? Math.round(Math.max(1, Math.min(100, raw * 100)))
      : Math.round(Math.max(1, Math.min(100, raw)));
  } else if (Number.isFinite(Number(signal?.effectivePower))) {
    score = Math.round(Math.max(1, Math.min(100, Number(signal.effectivePower) / 2)));
  } else {
    score = 72;
  }

  let tier = String(rank?.tier || "").toUpperCase();
  if (!["S", "A", "B", "C"].includes(tier)) {
    tier = score >= 88 ? "S" : score >= 74 ? "A" : score >= 58 ? "B" : "C";
  }
  return { score, tier };
}

/**
 * Extract structured Press-vs-Money / prediction-market readout if available.
 */
export function extractMarketTensionSummary(signal, marketMatch = null) {
  const pm = marketMatch || signal?.pmMatch || signal?.marketMatch || null;
  const matches = Array.isArray(pm?.matches) ? pm.matches : [];
  if (!matches.length) return null;

  const top = matches[0];
  const mkt = top?.market && typeof top.market === "object" ? top.market : top;
  const question = cleanText(mkt.question || mkt.eventTitle || mkt.title || top.question || "", 96);
  if (!question) return null;

  const candidates = [
    mkt.yesProb,
    mkt.yes_prob,
    mkt.probability,
    mkt.prob,
    top.yesProb,
    typeof mkt.yesPct === "number" && Number.isFinite(mkt.yesPct) ? mkt.yesPct / 100 : null,
  ];
  const rawProb = candidates.find((v) => typeof v === "number" && Number.isFinite(v));
  if (typeof rawProb !== "number" || !Number.isFinite(rawProb)) return null;

  const yesPct = Math.round(rawProb <= 1 ? rawProb * 100 : rawProb);
  if (yesPct < 0 || yesPct > 100) return null;

  const venues = [];
  const rawVenues = Array.isArray(pm?.venuesMatched) && pm.venuesMatched.length
    ? pm.venuesMatched
    : matches.slice(0, 3).map((m) => m?.venue || m?.market?.venue || m?.source || "");
  for (const vRaw of rawVenues) {
    const v = String(vRaw || "").trim();
    if (v && !venues.some((x) => x.toLowerCase() === v.toLowerCase())) {
      venues.push(v.charAt(0).toUpperCase() + v.slice(1));
    }
  }
  const verdict = String(
    pm?.alignment?.verdict ||
      pm?.alignment?.label ||
      top?.alignment?.verdict ||
      pm?.verdict ||
      top?.verdict ||
      "",
  ).toUpperCase();

  const spreadPts = Number.isFinite(Number(pm?.crossVenueSpreadPts))
    ? Math.round(Number(pm.crossVenueSpreadPts))
    : Number.isFinite(Number(pm?.spreadPts))
      ? Math.round(Number(pm.spreadPts))
      : null;

  const change24h = Number.isFinite(Number(mkt.change24h)) ? Number(mkt.change24h) : null;
  const volume24h = Number.isFinite(Number(mkt.volume24h)) && Number(mkt.volume24h) > 0
    ? Number(mkt.volume24h)
    : Number.isFinite(Number(mkt.totalVolume)) && Number(mkt.totalVolume) > 0
      ? Number(mkt.totalVolume)
      : null;

  return {
    question,
    yesPct,
    noPct: 100 - yesPct,
    venues: venues.length ? venues : ["Polymarket"],
    venueLabel: (venues.length ? venues : ["Polymarket"]).join(" · "),
    verdict: verdict || (yesPct >= 82 ? "PRICED IN" : yesPct <= 25 ? "LONGSHOT" : "LIVE ODDS"),
    spreadPts,
    change24h,
    volume24h,
    url: mkt.url || top.url || null,
  };
}

/**
 * Extract the sharpest single quantitative reading from signal.metrics.
 */
function fmtUsdShort(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  const a = Math.abs(v);
  if (a >= 1e12) return "$" + (v / 1e12).toFixed(2) + "T";
  if (a >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
  return "$" + v.toFixed(2);
}

export function extractLeadMetric(signal) {
  const m = signal?.metrics;
  if (!m || typeof m !== "object") return null;

  if (typeof m.change_pct === "number" && Number.isFinite(m.change_pct)) {
    const pct = `${m.change_pct >= 0 ? "+" : ""}${m.change_pct.toFixed(1)}% 24h`;
    if (typeof m.tvl_usd === "number" && Number.isFinite(m.tvl_usd) && m.tvl_usd > 0) {
      return `TVL ${fmtUsdShort(m.tvl_usd)} (${pct})`;
    }
    return pct;
  }
  if (typeof m.tvl_usd === "number" && Number.isFinite(m.tvl_usd) && m.tvl_usd > 0) {
    return `TVL ${fmtUsdShort(m.tvl_usd)}`;
  }
  if (Number.isFinite(Number(m.magnitude))) {
    return `M${Number(m.magnitude).toFixed(1)} magnitude`;
  }
  if (Number.isFinite(Number(m.goldstein))) {
    const g = Number(m.goldstein);
    const articles = Number(m.articles || m.mentions || 0);
    return `Goldstein ${g > 0 ? "+" : ""}${g.toFixed(1)}${articles ? ` · ${articles} reports` : ""}`;
  }
  if (Number.isFinite(Number(m.price_usd))) {
    const p = Number(m.price_usd);
    return p >= 1000 ? `$${Math.round(p).toLocaleString("en-US")}` : `$${p.toFixed(2)}`;
  }
  if (m.severity && typeof m.severity === "string") {
    return `Severity: ${m.severity}`;
  }
  if (Number.isFinite(Number(m.stars)) && Number(m.stars) > 0) {
    return `★ ${Number(m.stars).toLocaleString("en-US")}`;
  }
  if (Number.isFinite(Number(m.points)) && Number(m.points) > 0) {
    return `${Number(m.points)} pts`;
  }
  return null;
}

/**
 * Prefer an indexed static preview during migration. Friendly paths are used
 * for new static previews and unindexed hexadecimal pointers.
 */
export function resolveShareUrl(signal, { shareIndex = null, baseOrigin = SITE_ORIGIN } = {}) {
  const origin = String(baseOrigin || SITE_ORIGIN).replace(/\/+$/, "");
  const id = String(signal?.id || "").trim();
  const sid = shortSignalId(id || signal);
  const indexed = id && shareIndex && typeof shareIndex === "object" &&
    Object.prototype.hasOwnProperty.call(shareIndex, id)
    ? String(shareIndex[id] || "").replace(/^\/+/, "")
    : "";
  const slug = /^[0-9a-f]{12}$/i.test(sid) ? encodePointer(sid) : null;
  if (slug && [slug, slug + "/", slug + "/index.html"].includes(indexed)) {
    return { url: `${origin}/${slug}`, isStaticCard: true, shortId: sid };
  }
  if (/^s\/[a-z0-9]{12}\.html$/.test(indexed)) {
    return { url: `${origin}/${indexed}`, isStaticCard: true, shortId: sid };
  }
  if (slug) {
    return { url: `${origin}/${slug}`, isStaticCard: false, shortId: sid };
  }
  return {
    url: `${origin}/?s=${encodeURIComponent(sid)}`,
    isStaticCard: false,
    shortId: sid,
  };
}

/**
 * Parse ?signal=<id> or #signal/<id> deep links on page load.
 */
export function parseDeepLinkParams(search = "", hash = "") {
  const params = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  const hasFullSignal = params.has("signal");
  let signalId = params.get("s") || params.get("signal") || "";

  if (!signalId && hash) {
    const cleanHash = String(hash).replace(/^#/, "");
    const m = cleanHash.match(/^signal(?:\/|\=|\:)([^&?]+)/i);
    if (m) {
      try {
        signalId = decodeURIComponent(m[1]);
      } catch {
        signalId = m[1];
      }
    }
  }

  signalId = String(signalId || "").trim();
  if (!signalId) return null;

  const fallback = {
    id: signalId,
    title: cleanText(params.get("t") || "", 180) || null,
    category: cleanText(params.get("d") || "", 60) || null,
    source: cleanText(params.get("src") || "", 80) || null,
    summary: hasFullSignal ? cleanText(params.get("s") || "", 320) || null : null,
    url: params.get("u") || null,
  };

  return { signalId, fallback };
}

/**
 * Accurate X character length (any http(s) URL counts as 23 chars via t.co).
 */
export function countXChars(text, separateUrl = false) {
  const raw = String(text || "");
  const replaced = raw.replace(/https?:\/\/\S+/gi, "x".repeat(X_TCO_URL_LEN));
  return replaced.length + (separateUrl ? 1 + X_TCO_URL_LEN : 0);
}

/**
 * Truncate text cleanly at word boundary to fit within maxLen characters.
 */
function fitText(str, maxLen) {
  const clean = cleanText(str);
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, Math.max(1, maxLen - 1));
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > maxLen * 0.6 ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[,;:—–-]+$/, "").trimEnd() + "…";
}

/**
 * Build crafted, X-ready social copy across 3 editorial tones:
 * - "breaking": Punchy viral hook + tension/metric + callout
 * - "authority": Calm institutional intelligence brief (Bloomberg/Economist cadence)
 * - "data": Leads with Press-vs-Money odds divergence or quantitative reading
 *
 * Always respects X's 280-char limit (including 23-char t.co URL).
 */
export function buildShareCopy(
  signal,
  {
    tone = "breaking",
    shareUrl = SITE_ORIGIN,
    marketMatch = null,
    rankObj = null,
    includeLink = true,
    maxChars = X_MAX_CHARS,
  } = {},
) {
  const desk = resolveDeskInfo(signal);
  const market = extractMarketTensionSummary(signal, marketMatch);
  const metric = extractLeadMetric(signal);
  const title = cleanText(signal?.title || "Live intelligence signal");
  const summary = cleanText(signal?.soundByte || signal?.summary || signal?.why_it_matters || "");
  const source = cleanText(signal?.source || signal?.sourceId || "");

  // When includeLink is true, reserve "\n\n" + 23-char t.co URL inside the 280-char X budget
  const linkCost = includeLink ? X_TCO_URL_LEN + 2 : 0;
  const textBudget = Math.max(80, maxChars - linkCost);

  let body = "";

  if (tone === "authority") {
    if (market && market.question) {
      const moneyLine = `Market odds: "${fitText(market.question, 96)}" — ${market.yesPct}% YES.`;
      const avail = Math.max(48, textBudget - moneyLine.length - 2);
      body = `${fitText(title, avail)}\n\n${moneyLine}`;
    } else if (metric) {
      const dataLine = source ? `${metric} · ${source}` : metric;
      const avail = Math.max(48, textBudget - dataLine.length - 2);
      body = `${fitText(title, avail)}\n\n${dataLine}`;
    } else if (summary && summary.toLowerCase() !== title.toLowerCase()) {
      const head = fitText(title, Math.min(130, textBudget));
      const rem = textBudget - head.length - 2;
      body = rem >= 36 ? `${head}\n\n${fitText(summary, rem)}` : head;
    } else {
      body = fitText(title, textBudget);
    }
  } else if (tone === "data") {
    if (market && market.question) {
      const moneyLine = `MONEY: "${fitText(market.question, 96)}" — ${market.yesPct}% YES / ${market.noPct}% NO.`;
      const avail = Math.max(48, textBudget - moneyLine.length - 2);
      body = `${fitText(title, avail)}\n\n${moneyLine}`;
    } else if (metric) {
      const dataLine = `DATA: ${metric}`;
      const avail = Math.max(48, textBudget - dataLine.length - 2);
      body = `${fitText(title, avail)}\n\n${dataLine}`;
    } else {
      body = fitText(title, textBudget);
    }
  } else {
    // "breaking" (default): News on top, money follows — no link, no fluff
    const prefix = "BREAKING: ";
    if (market && market.question) {
      const moneyLine = `MONEY: "${fitText(market.question, 96)}" at ${market.yesPct}% YES.`;
      const avail = Math.max(48, textBudget - prefix.length - moneyLine.length - 2);
      body = `${prefix}${fitText(title, avail)}\n\n${moneyLine}`;
    } else if (metric) {
      const dataLine = `DATA: ${metric}`;
      const avail = Math.max(48, textBudget - prefix.length - dataLine.length - 2);
      body = `${prefix}${fitText(title, avail)}\n\n${dataLine}`;
    } else {
      body = `${prefix}${fitText(title, Math.max(48, textBudget - prefix.length))}`;
    }
  }

  // Final safety clamp to strictly guarantee X 280-char bound
  if (countXChars(body, false) > textBudget) {
    body = fitText(body, textBudget);
  }

  const finalText = includeLink && shareUrl ? `${body}\n\n${shareUrl}` : body;
  const xCharCount = countXChars(finalText, false);

  return {
    tone,
    text: finalText,
    bodyText: body,
    includeLink: Boolean(includeLink),
    fullTextWithUrl: `${body}\n\n${shareUrl}`,
    shareUrl,
    xCharCount,
    xRemaining: maxChars - xCharCount,
    title,
    description: fitText(summary || `${desk.label} intelligence signal tracked live on Mushroom.`, 180),
  };
}

/**
 * Build one-click share URLs for X, LinkedIn, Reddit, Telegram, WhatsApp, HN, Email.
 */
export function buildPlatformShareUrls({ text, title, summary, shareUrl, includeLink = true }) {
  const safeUrl = String(shareUrl || SITE_ORIGIN);
  const safeText = String(text || title || "Mushroom Global Intelligence");
  const safeTitle = String(title || "Mushroom Global Intelligence");
  const encUrl = encodeURIComponent(safeUrl);
  const encText = encodeURIComponent(safeText);
  const encTitle = encodeURIComponent(safeTitle);
  const textHasUrl = safeText.includes(safeUrl);
  const fullWa = encodeURIComponent(textHasUrl ? safeText : `${safeText}\n${safeUrl}`);
  const mailBody = encodeURIComponent(
    `${safeTitle}\n\n${summary ? summary + "\n\n" : ""}Read the full live brief on Mushroom:\n${safeUrl}\n`,
  );

  const xUrl = includeLink && !textHasUrl
    ? `https://x.com/intent/tweet?text=${encText}&url=${encUrl}`
    : `https://x.com/intent/tweet?text=${encText}`;

  return {
    x: xUrl,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encUrl}`,
    reddit: `https://www.reddit.com/submit?url=${encUrl}&title=${encTitle}`,
    telegram: `https://t.me/share/url?url=${encUrl}&text=${encText}`,
    whatsapp: `https://wa.me/?text=${fullWa}`,
    hackernews: `https://news.ycombinator.com/submitlink?u=${encUrl}&t=${encTitle}`,
    email: `mailto:?subject=${encodeURIComponent(`[Mushroom Brief] ${safeTitle}`)}&body=${mailBody}`,
  };
}

// ============================================================================
// DEEP-LINK RESOLUTION, SAME-BROWSER SHARED CACHE & RELATED SIGNAL FILTERING
// ============================================================================

export const SHARED_SIGNAL_CACHE_KEY = "mushroom.sharedSignals.v1";
export const SHARED_SIGNAL_CACHE_LIMIT = 50;

const NOVELTY_FUNGI_RE = /\b(?:inat_mushrooms|inaturalist|recent fungi|fungi|mycology)\b/i;

const RELATED_STOPWORDS = new Set([
  "shared",
  "mushroom",
  "brief",
  "intelligence",
  "signal",
  "archived",
  "snapshot",
  "locating",
  "live",
  "observatory",
  "global",
  "about",
  "with",
  "from",
  "that",
  "this",
  "have",
  "will",
  "after",
  "into",
  "over",
  "under",
  "more",
  "than",
  "were",
  "been",
  "their",
  "what",
  "when",
  "where",
  "which",
  "while",
  "your",
  "they",
  "them",
  "then",
  "also",
  "just",
  "says",
  "said",
]);

/**
 * Returns true if a signal comes from a novelty fungi / iNaturalist observation feed.
 */
export function isNoveltyFungiSignal(signal) {
  if (!signal || typeof signal !== "object") return false;
  const hay = `${signal.sourceId || ""} ${signal.source || ""} ${signal.category || ""}`;
  return NOVELTY_FUNGI_RE.test(hay);
}

/**
 * Match a deep-link signal ID (full SHA, prefix, or 12-char shortSignalId) against a signal list.
 */
export function findSignalByDeepLinkId(signals, signalId) {
  const needle = String(signalId || "").trim().toLowerCase();
  if (!needle || !Array.isArray(signals) || !signals.length) return null;
  const needleShort = shortSignalId(needle);
  return (
    signals.find((s) => {
      if (!s || typeof s !== "object") return false;
      const sid = String(s.id || "").trim().toLowerCase();
      if (sid && (sid === needle || sid.startsWith(needle) || shortSignalId(sid) === needle)) {
        return true;
      }
      const computed = shortSignalId(s);
      return computed === needle || (needle.length >= 12 && computed === needleShort);
    }) || null
  );
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return typeof globalThis !== "undefined" && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function readSharedSignalCache(storage) {
  const store = resolveStorage(storage);
  if (!store || typeof store.getItem !== "function") return [];
  try {
    const raw = store.getItem(SHARED_SIGNAL_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Persist a compact snapshot of a shared signal in localStorage (LRU, capped at 50 entries)
 * so same-browser visits to live-only ?s=<shortId> links render immediately with full metadata.
 */
export function rememberSharedSignal(signal, storage) {
  if (!signal || typeof signal !== "object") return false;
  if (signal._isFallback || signal._isLoading) return false;
  const title = cleanText(signal.title || "", 200);
  if (!title) return false;
  const store = resolveStorage(storage);
  if (!store || typeof store.setItem !== "function") return false;

  const sid = shortSignalId(signal);
  const compact = {
    id: String(signal.id || sid),
    shortId: sid,
    title,
    summary: cleanText(signal.summary || "", 420) || null,
    soundByte: cleanText(signal.soundByte || "", 320) || null,
    why_it_matters: cleanText(signal.why_it_matters || "", 320) || null,
    category: cleanText(signal.category || "", 80) || null,
    categoryId: signal.categoryId ? String(signal.categoryId) : null,
    desk: signal.desk ? String(signal.desk) : null,
    source: cleanText(signal.source || "", 100) || null,
    sourceId: signal.sourceId ? String(signal.sourceId) : null,
    url: signal.url ? String(signal.url) : null,
    timestamp: signal.timestamp || null,
    score: Number.isFinite(Number(signal.score)) ? Number(signal.score) : null,
    savedAt: Date.now(),
  };

  try {
    const existing = readSharedSignalCache(store).filter(
      (entry) => entry && entry.shortId !== sid && String(entry.id || "").toLowerCase() !== compact.id.toLowerCase(),
    );
    existing.unshift(compact);
    if (existing.length > SHARED_SIGNAL_CACHE_LIMIT) {
      existing.length = SHARED_SIGNAL_CACHE_LIMIT;
    }
    store.setItem(SHARED_SIGNAL_CACHE_KEY, JSON.stringify(existing));
    return true;
  } catch {
    return false;
  }
}

/**
 * Look up a previously shared signal from the same-browser localStorage cache.
 */
export function lookupCachedSharedSignal(signalId, storage) {
  const needle = String(signalId || "").trim().toLowerCase();
  if (!needle) return null;
  const entries = readSharedSignalCache(storage);
  const hit = entries.find((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const eid = String(entry.id || "").toLowerCase();
    const eshort = String(entry.shortId || shortSignalId(entry)).toLowerCase();
    return eshort === needle || eid === needle || (eid && eid.startsWith(needle));
  });
  if (!hit) return null;
  return { ...hit, _fromSharedCache: true };
}

/**
 * Select up to 4 related intelligence briefs for the Article Spotlight.
 * - Excludes novelty fungi / iNaturalist observation feeds unless the shared signal itself is fungi/mycology.
 * - Never tokenizes synthetic fallback/loading titles ("Shared Mushroom Brief", etc.).
 * - For generic fallback/loading briefs, returns diverse high-relevancy Observatory signals.
 */
export function findRelatedForSpotlight(signal, allSignals = []) {
  if (!signal || !Array.isArray(allSignals) || !allSignals.length) return [];
  const allowFungi = isNoveltyFungiSignal(signal);
  const isGenericSynthetic = Boolean(signal._isFallback || signal._isLoading);

  const candidates = allSignals.filter((s) => {
    if (!s || s.id === signal.id || s.title === signal.title) return false;
    if (!s.title) return false;
    if (!allowFungi && isNoveltyFungiSignal(s)) return false;
    return true;
  });

  if (!candidates.length) return [];

  if (isGenericSynthetic) {
    const ranked = [...candidates].sort((a, b) => {
      const ra = computeRelevancy(a).score;
      const rb = computeRelevancy(b).score;
      return rb - ra || (Number(b.score) || 0) - (Number(a.score) || 0);
    });
    const picked = [];
    const seenSources = new Set();
    for (const s of ranked) {
      if (picked.length >= 4) break;
      const srcKey = String(s.sourceId || s.source || "").toLowerCase();
      if (srcKey && seenSources.has(srcKey)) continue;
      if (srcKey) seenSources.add(srcKey);
      picked.push(s);
    }
    if (picked.length < 4) {
      for (const s of ranked) {
        if (picked.length >= 4) break;
        if (!picked.includes(s)) picked.push(s);
      }
    }
    return picked;
  }

  const desk = resolveDeskInfo(signal).key;
  const words = new Set(
    String(signal.title || "")
      .toLowerCase()
      .replace(/[^a-z0-9s]/g, " ")
      .split(/s+/)
      .filter((w) => w.length > 3 && !RELATED_STOPWORDS.has(w)),
  );
  const scored = [];
  for (const s of candidates) {
    let pts = 0;
    if (resolveDeskInfo(s).key === desk) pts += 2;
    if (s.sourceId && s.sourceId === signal.sourceId) pts += 1;
    const t = String(s.title || "").toLowerCase();
    for (const w of words) {
      if (t.includes(w)) pts += 2;
    }
    if (pts > 0) scored.push({ s, pts, rel: computeRelevancy(s).score });
  }
  scored.sort((a, b) => b.pts - a.pts || b.rel - a.rel || (Number(b.s.score) || 0) - (Number(a.s.score) || 0));
  return scored.slice(0, 4).map((x) => x.s);
}

/**
 * Pure multi-stage deep-link resolver:
 * 1. Match live/seed signals -> status: "resolved"
 * 2. Match same-browser localStorage shared cache -> status: "cached"
 * 3. While seed hydration or live refresh is still in flight -> status: "loading"
 * 4. After all loading finishes without a match -> status: "fallback"
 */
export function resolveDeepLinkState(signals = [], parsed = null, { isLoading = false, storage } = {}) {
  if (!parsed || !parsed.signalId) return null;
  const { signalId, fallback = {} } = parsed;

  const found = findSignalByDeepLinkId(signals, signalId);
  if (found) {
    return { status: "resolved", signal: found };
  }

  const cached = lookupCachedSharedSignal(signalId, storage);
  if (cached) {
    return { status: "cached", signal: cached };
  }

  const shortUpper = shortSignalId(signalId).toUpperCase();
  if (isLoading) {
    return {
      status: "loading",
      signal: {
        id: signalId,
        title: fallback.title || `Locating live intelligence brief (#${shortUpper})`,
        summary:
          fallback.summary ||
          "Hydrating the full Observatory snapshot and checking live feeds for this shared brief…",
        category: fallback.category || "Global Intelligence",
        source: fallback.source || "Mushroom Observatory",
        url: fallback.url || null,
        timestamp: null,
        score: null,
        _isLoading: true,
      },
    };
  }

  return {
    status: "fallback",
    signal: {
      id: signalId,
      title: fallback.title || `Shared Mushroom Brief (#${shortUpper})`,
      summary:
        fallback.summary ||
        "This live intelligence signal has rotated out of the active 15-minute window. Enter the live Mushroom Observatory to explore current signals across all desks.",
      category: fallback.category || "Global Intelligence",
      source: fallback.source || "Mushroom Observatory",
      url: fallback.url || null,
      timestamp: null,
      score: 0.78,
      _isFallback: true,
    },
  };
}
