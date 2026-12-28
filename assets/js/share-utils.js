/**
 * Mushroom Viral Article Sharing — Pure Utilities
 * Deterministic, zero-dependency ES module (browser + Node compatible).
 */

export const SITE_ORIGIN = "https://blackanvilnetwork.github.io/mushroom";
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
  const rawProb =
    mkt.yesProb ??
    mkt.yes_prob ??
    mkt.probability ??
    mkt.prob ??
    top.yesProb ??
    (typeof mkt.yesPct === "number" ? mkt.yesPct / 100 : null);
  const yesPct = Number.isFinite(Number(rawProb))
    ? Math.round(Number(rawProb) <= 1 ? Number(rawProb) * 100 : Number(rawProb))
    : null;

  if (yesPct == null || yesPct < 0 || yesPct > 100) return null;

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

  const question = cleanText(mkt.question || mkt.eventTitle || mkt.title || top.question || "", 96);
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
export function extractLeadMetric(signal) {
  const m = signal?.metrics;
  if (!m || typeof m !== "object") return null;

  if (Number.isFinite(Number(m.change_pct))) {
    const v = Number(m.change_pct);
    return `${v >= 0 ? "+" : ""}${v.toFixed(1)}% 24h`;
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
 * Resolve canonical share URL for a signal:
 * - Static s/<short-id>.html when present in shareIndex (gives exact per-article X/OG card!)
 * - Dynamic ?signal=<id> with compact fallback metadata otherwise (never dead-ends!)
 */
export function resolveShareUrl(signal, { shareIndex = null, baseOrigin = SITE_ORIGIN } = {}) {
  const origin = String(baseOrigin || SITE_ORIGIN).replace(/\/+$/, "");
  const id = String(signal?.id || "").trim();

  if (id && shareIndex && typeof shareIndex === "object" && shareIndex[id]) {
    const rel = String(shareIndex[id]).replace(/^\/+/, "");
    return {
      url: `${origin}/${rel}`,
      isStaticCard: true,
      shortId: shortSignalId(id),
    };
  }

  const params = new URLSearchParams();
  const effectiveId = id || shortSignalId(signal);
  params.set("signal", effectiveId);

  const title = cleanText(signal?.title || "", 120);
  if (title) params.set("t", title);

  const desk = resolveDeskInfo(signal);
  if (desk.label) params.set("d", desk.label);

  const src = cleanText(signal?.source || signal?.sourceId || "", 48);
  if (src) params.set("src", src);

  return {
    url: `${origin}/?${params.toString()}`,
    isStaticCard: false,
    shortId: shortSignalId(effectiveId),
  };
}

/**
 * Parse ?signal=<id> or #signal/<id> deep links on page load.
 */
export function parseDeepLinkParams(search = "", hash = "") {
  const params = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  let signalId = params.get("signal") || "";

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
    summary: cleanText(params.get("s") || "", 320) || null,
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
    maxChars = X_MAX_CHARS,
  } = {},
) {
  const desk = resolveDeskInfo(signal);
  const rel = computeRelevancy(signal, rankObj);
  const market = extractMarketTensionSummary(signal, marketMatch);
  const metric = extractLeadMetric(signal);
  const title = cleanText(signal?.title || "Live intelligence signal");
  const summary = cleanText(signal?.soundByte || signal?.summary || signal?.why_it_matters || "");
  const source = cleanText(signal?.source || signal?.sourceId || "Mushroom");

  // Budget for tweet text when URL is passed via &url= (X appends space + 23-char t.co link)
  const textBudget = Math.max(80, maxChars - (X_TCO_URL_LEN + 1));

  let body = "";

  if (tone === "authority") {
    const prefix = `[${desk.label.toUpperCase()} BRIEF] `;
    const suffixParts = [];
    if (source) suffixParts.push(`Source: ${source}`);
    suffixParts.push(`Relevancy ${rel.score}/100`);
    if (market) suffixParts.push(`Markets: ${market.yesPct}% YES`);
    const suffix = `\n\n${suffixParts.join(" · ")} — via Mushroom`;

    const avail = Math.max(48, textBudget - prefix.length - suffix.length);
    let core = title;
    if (summary && summary.toLowerCase() !== title.toLowerCase() && core.length + 30 < avail) {
      core = `${title}. ${fitText(summary, avail - title.length - 2)}`;
    } else {
      core = fitText(title, avail);
    }
    body = `${prefix}${core}${suffix}`;
  } else if (tone === "data") {
    if (market) {
      const lead = `PRESS vs. MONEY: Markets price "${fitText(market.question, 62)}" at ${market.yesPct}% YES (${market.venueLabel}).`;
      const tail = `\n\nRelevancy ${rel.score}/100 · Live brief on Mushroom`;
      const avail = Math.max(40, textBudget - lead.length - tail.length - 2);
      const headlineLine = fitText(title, avail);
      body = `${lead}\n\n${headlineLine}${tail}`;
    } else {
      const stat = metric ? `${metric} · ` : "";
      const lead = `SIGNAL DATA [${stat}Relevancy ${rel.score}/100 · Tier ${rel.tier}]`;
      const tail = `\n\nTracked live across ${desk.label} on Mushroom`;
      const avail = Math.max(44, textBudget - lead.length - tail.length - 2);
      const headlineLine = fitText(title, avail);
      body = `${lead}\n\n${headlineLine}${tail}`;
    }
  } else {
    // "breaking" — high-virality editorial hook
    const tag = rel.tier === "S" ? "⚡ MAJOR SIGNAL" : `📡 ${desk.label.toUpperCase()}`;
    const hookParts = [];
    if (market) hookParts.push(`Markets at ${market.yesPct}% YES (${market.verdict})`);
    else if (metric) hookParts.push(metric);
    hookParts.push(`Rel ${rel.score}/100`);
    const tail = `\n\n${hookParts.join(" · ")} — Full brief on Mushroom`;
    const prefix = `${tag}: `;
    const avail = Math.max(48, textBudget - prefix.length - tail.length);
    const headlineLine = fitText(title, avail);
    body = `${prefix}${headlineLine}${tail}`;
  }

  // Final safety clamp to strictly guarantee X 280-char bound
  if (countXChars(body, true) > maxChars) {
    body = fitText(body, textBudget);
  }

  const xCharCount = countXChars(body, true);

  return {
    tone,
    text: body,
    fullTextWithUrl: `${body}\n${shareUrl}`,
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
export function buildPlatformShareUrls({ text, title, summary, shareUrl }) {
  const safeUrl = String(shareUrl || SITE_ORIGIN);
  const safeText = String(text || title || "Mushroom Global Intelligence");
  const safeTitle = String(title || "Mushroom Global Intelligence");
  const encUrl = encodeURIComponent(safeUrl);
  const encText = encodeURIComponent(safeText);
  const encTitle = encodeURIComponent(safeTitle);
  const fullWa = encodeURIComponent(`${safeText}\n${safeUrl}`);
  const mailBody = encodeURIComponent(
    `${safeTitle}\n\n${summary ? summary + "\n\n" : ""}Read the full live brief on Mushroom:\n${safeUrl}\n`,
  );

  return {
    x: `https://x.com/intent/tweet?text=${encText}&url=${encUrl}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encUrl}`,
    reddit: `https://www.reddit.com/submit?url=${encUrl}&title=${encTitle}`,
    telegram: `https://t.me/share/url?url=${encUrl}&text=${encText}`,
    whatsapp: `https://wa.me/?text=${fullWa}`,
    hackernews: `https://news.ycombinator.com/submitlink?u=${encUrl}&t=${encTitle}`,
    email: `mailto:?subject=${encodeURIComponent(`[Mushroom Brief] ${safeTitle}`)}&body=${mailBody}`,
  };
}
