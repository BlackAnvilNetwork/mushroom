// Envelope display model for the Inspector Drawer ("envelope").
// Pure functions (no DOM) so the same logic is unit-testable in Node and runs in the browser.
// Goals: zero duplicated title/lead/body copy, clean headlines that never end mid-word or
// mid-path, full readable body copy, and an above-the-fold key-facts strip for every signal type.

import { fmtAge, fmtUsd, stripHtml } from "./util.js";

const ADVISORY_ID_RE = /\b(CVE-\d{4}-\d{4,7}|GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4})\b/i;
const ELLIPSIS_END_RE = /\s*(?:…|\.{3})\s*$/;

export function cleanText(value) {
  if (value == null) return "";
  let text = String(value);
  if (/<[a-z!/][^>]*>?/i.test(text) || /&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i.test(text)) {
    text = stripHtml(text.replace(/<\/?(?:p|div|br|li|ul|ol|h\d|tr|td|section|article)\b[^>]*>/gi, " "));
    // Some feeds double-encode markup (&lt;p&gt;), so strip once more after decoding.
    if (/<[a-z!/][^>]*>/i.test(text)) text = stripHtml(text);
    // Ingest clipping can cut inside a tag, leaving a dangling "<span style=…" fragment.
    text = text.replace(/<\/?[a-z!][^>]*$/i, " ").replace(/<[^>]*…$/, " ");
  }
  return text.replace(/\s+/g, " ").trim();
}

export function endsTruncated(text) {
  return ELLIPSIS_END_RE.test(String(text || ""));
}

function dropEllipsis(text) {
  return String(text || "").replace(ELLIPSIS_END_RE, "").trim();
}

/** Comparable form: lowercase, no advisory ids / CVSS prefixes / punctuation / ellipses. */
export function normalizeForCompare(text) {
  return dropEllipsis(cleanText(text))
    .toLowerCase()
    .replace(/\b(?:cve-\d{4}-\d{4,7}|ghsa-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4})\b/g, " ")
    .replace(/\bcvss\s*\d+(?:\.\d+)?\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True when `candidate` repeats `reference` (same text, or a truncated prefix / excerpt of it).
 */
export function isRedundantText(candidate, reference) {
  const a = normalizeForCompare(candidate);
  const b = normalizeForCompare(reference);
  if (!a) return true;
  if (!b) return false;
  if (a === b) return true;
  const compactA = a.replace(/ /g, "");
  const compactB = b.replace(/ /g, "");
  if (compactA === compactB) return true;
  if (compactA.length >= 12 && compactB.startsWith(compactA)) return true;
  // Candidate extends the reference: redundant only if it adds almost nothing new.
  if (compactB.length >= 12 && compactA.startsWith(compactB)) return compactA.length - compactB.length <= Math.max(24, compactB.length * 0.2);
  if (compactA.length >= 24 && compactB.includes(compactA)) return true;
  // Candidate contains the whole reference plus only a short boilerplate prefix/suffix.
  if (compactB.length >= 24 && compactA.includes(compactB)) return compactA.length - compactB.length <= Math.max(28, compactB.length * 0.25);
  const wa = new Set(a.split(" ").filter((w) => w.length > 1));
  const wb = new Set(b.split(" ").filter((w) => w.length > 1));
  if (wa.size >= 4 && wb.size >= 4) {
    let shared = 0;
    for (const w of wa) if (wb.has(w)) shared += 1;
    if (shared / wa.size >= 0.85 && wa.size <= wb.size + 1) return true;
  }
  return false;
}

/** Trim text to <= max chars, ending on a sentence or word boundary (never mid-word/mid-path). */
export function clipAtBoundary(text, max = 120) {
  const full = cleanText(text);
  const truncated = endsTruncated(full);
  let t = dropEllipsis(full);
  if (t.length <= max && !truncated) return t;
  if (t.length > max) {
    const cut = t.slice(0, max + 1);
    const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    if (sentence >= Math.min(40, max * 0.4)) return cut.slice(0, sentence + 1).trim();
    const colon = cut.lastIndexOf(": ");
    if (colon >= max * 0.5) return cut.slice(0, colon).trim();
    const sp = cut.lastIndexOf(" ");
    t = (sp >= Math.min(24, max * 0.3) ? cut.slice(0, sp) : cut.slice(0, max)).trim();
    return t.replace(/[\s,:;\-–—/]+$/, "");
  }
  // Fits, but the source was cut mid-token: drop the dangling fragment.
  const sp = t.lastIndexOf(" ");
  if (sp > 12) {
    const last = t.slice(sp + 1);
    if (!/[.!?)\]"']$/.test(last)) t = t.slice(0, sp);
  }
  return t.replace(/[\s,:;\-–—/]+$/, "");
}

/** If an excerpt ends mid-word/mid-sentence, back it up to the last full sentence or word. */
export function tidyTruncatedExcerpt(text) {
  const full = cleanText(text);
  if (!endsTruncated(full)) return full;
  let t = dropEllipsis(full);
  const lastStop = Math.max(t.lastIndexOf(". "), t.lastIndexOf("! "), t.lastIndexOf("? "));
  if (lastStop >= t.length * 0.45 && lastStop > 40) return t.slice(0, lastStop + 1).trim();
  if (/[.!?]["')\]]?$/.test(t)) return t;
  const sp = t.lastIndexOf(" ");
  if (sp > 12) t = t.slice(0, sp);
  return `${t.replace(/[\s,:;\-–—/]+$/, "")}…`;
}

/** True when `text` contains nearly all of the meaningful words of `reference`. */
function containsMostOf(text, reference) {
  const a = new Set(normalizeForCompare(text).split(" ").filter((w) => w.length > 2));
  const b = [...new Set(normalizeForCompare(reference).split(" ").filter((w) => w.length > 2))];
  if (b.length < 4) return false;
  let shared = 0;
  for (const w of b) if (a.has(w)) shared += 1;
  return shared / b.length >= 0.8;
}

export function extractAdvisoryId(...texts) {
  for (const t of texts) {
    const m = String(t || "").match(ADVISORY_ID_RE);
    if (m) return m[1].toUpperCase();
  }
  return null;
}

function stripAdvisoryPrefix(text, id) {
  let t = cleanText(text);
  if (id) {
    const esc = id.replace(/[-]/g, "\\-");
    t = t.replace(new RegExp(`^\\s*${esc}\\s*(?:CVSS\\s*\\d+(?:\\.\\d+)?)?\\s*[:\\-–—]?\\s*`, "i"), "");
  }
  return t.replace(/^CVSS\s*\d+(?:\.\d+)?\s*[:\-–—]?\s*/i, "").trim();
}

function cleanVersionToken(v) {
  return String(v || "").replace(/[,.;:)]+$/, "").trim();
}

export function extractAffectedVersions(text) {
  const t = cleanText(text);
  if (!t) return "";
  let m = t.match(/\bfrom\s+(?:version\s+)?(\d[\w.\-]*)\s+(?:until|through|to|before)\s+(?:version\s+)?(\d[\w.\-]*)/i);
  if (m) return `${cleanVersionToken(m[1])} – ${cleanVersionToken(m[2])}`;
  m = t.match(/\bfrom\s+n\/a\s+(?:through|up to|to)\s+(\d[\w.\-]*)/i);
  if (m) return `≤ ${cleanVersionToken(m[1])}`;
  m = t.match(/\bversions?\s+(\d[\w.\-]*)\s+(?:through|to|-)\s+(\d[\w.\-]*)/i);
  if (m) return `${cleanVersionToken(m[1])} – ${cleanVersionToken(m[2])}`;
  m = t.match(/\b(?:prior to|before)\s+(?:version\s+)?(\d[\w.\-]*\d)/i);
  if (m) return `< ${cleanVersionToken(m[1])}`;
  m = t.match(/\bthrough\s+(?:version\s+)?(\d[\w.\-]*\d)/i);
  if (m) return `≤ ${cleanVersionToken(m[1])}`;
  m = t.match(/\b(?:fixed|patched|resolved)\s+in\s+(?:version\s+)?(\d[\w.\-]*\d)/i);
  if (m) return `fixed in ${cleanVersionToken(m[1])}`;
  m = t.match(/\b(?:versions?\s+)?(\d+(?:\.\d+)+)\s+and\s+earlier\b/i);
  if (m) return `≤ ${cleanVersionToken(m[1])}`;
  return "";
}

function shortenProduct(name) {
  let p = cleanText(name).replace(/^(?:the|a|an)\s+/i, "").replace(/[\s,;:]+$/, "");
  p = p.replace(/\s+(?:plugin|plug-in)\s+for\s+.*$/i, (s) => (p.length > 48 ? "" : s));
  if (endsTruncated(p) || /…/.test(p)) p = clipAtBoundary(p, 56);
  if (p.length > 56) p = clipAtBoundary(p, 56);
  return p;
}

export function extractAdvisoryProduct(text, tags = []) {
  const t = stripAdvisoryPrefix(text, extractAdvisoryId(text));
  if (!t) return "";
  let m;
  // "Coolify is an open-source and self-hostable tool ..."
  m = t.match(/^([A-Z][\w.+#\-]*(?:\s+[A-Z][\w.+#\-]*){0,3})\s+(?:is|are)\s+(?:an?|the)\s/);
  if (m) return shortenProduct(m[1]);
  // "hope-boot 1.0.0 has a deserialization vulnerability"
  m = t.match(/^([\w.+#\-]+(?:\s+[\w.+#\-]+){0,3}?)\s+v?\d+(?:\.\d+)+\s+(?:has|have|contains|is affected)/);
  if (m) return shortenProduct(m[1]);
  // Patchstack style: "... vulnerability in Vendor Product slug allows ..."
  m = t.match(/vulnerabilit(?:y|ies)\s+in\s+(.+?)\s+(?:allows?|allowing)\b/i);
  if (m) {
    let p = m[1].trim();
    const tokens = p.split(/\s+/);
    if (tokens.length >= 3 && /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(tokens[tokens.length - 1])) tokens.pop();
    if (tokens.length >= 3) {
      // Drop a leading vendor when the product name repeats later ("Metagauss RegistrationMagic ...").
      const rest = tokens.slice(1).join(" ").toLowerCase();
      if (!rest.includes(tokens[0].toLowerCase()) && tokens.length > 3) tokens.shift();
    }
    p = tokens.join(" ");
    return shortenProduct(p);
  }
  // "A vulnerability was detected in Tenda HG9 and HG10 56.1.1.11."
  m = t.match(/\b(?:detected|found|discovered|identified)\s+in\s+(.+?)(?:\s+v?\d+(?:\.\d+)+.*)?[.](?:\s|$)/i);
  if (m) return shortenProduct(m[1]);
  // "Use after free in FileAPI in Google Chrome prior to 159..."
  m = t.match(/\bin\s+([A-Z][\w.+\-]*(?:\s+[A-Z][\w.+\-]*){0,3})\s+(?:prior to|before|through)\s+\d/);
  if (m) return shortenProduct(m[1]);
  // "... self-hosted deployments of PingAM (including ...) when ..."
  m = t.match(/\b(?:deployments?|instances?|installations?|versions?)\s+of\s+([\w.+#-]+(?:\s+[A-Z][\w.+#-]*){0,2})/);
  if (m) return shortenProduct(m[1]);
  // "VMware ESX, Workstation, and Fusion contain a heap ..."
  m = t.match(/^(.{3,70}?)\s+(?:contains?|does not|do not|allows?|has|have)\s+/);
  if (m && !/^(?:a|an|the|this)\b/i.test(m[1])) return shortenProduct(m[1]);
  // "Vulnerability in the Oracle Platform Security ... product of Oracle Fusion Middleware"
  m = t.match(/^Vulnerability in the (.+?)(?:\s+product\b|\s+component\b|[.(])/i);
  if (m) return shortenProduct(m[1]);
  // CISA KEV tags carry [vendor, product]
  const tagList = (tags || []).map(String);
  if (tagList.includes("kev") && tagList.length >= 5) return shortenProduct(`${tagList[3]} ${tagList[4]}`.replace(/\s+/g, " "));
  return "";
}

function vulnClassLabel(text) {
  const t = cleanText(text);
  const patterns = [
    [/remote code execution|\bRCE\b|execute (?:arbitrary )?(?:code|operating-system commands|os commands)|command injection/i, "remote code execution"],
    [/sql injection/i, "SQL injection"],
    [/cross-site scripting|\bXSS\b/i, "cross-site scripting"],
    [/authentication bypass|bypass authentication/i, "authentication bypass"],
    [/privilege escalation|elevate privileges|elevated privileges/i, "privilege escalation"],
    [/authorization|improper access control|without current-team scoping|IDOR|insecure direct object/i, "broken access control"],
    [/path traversal|directory traversal/i, "path traversal"],
    [/deserializ/i, "insecure deserialization"],
    [/server-side request forgery|\bSSRF\b/i, "SSRF"],
    [/denial[- ]of[- ]service|\bDoS\b/i, "denial of service"],
    [/upload of file with dangerous type|web shell|arbitrary file upload/i, "arbitrary file upload"],
    [/information disclosure|disclose (?:sensitive )?information|expose sensitive/i, "information disclosure"],
    [/cross-site request forgery|\bCSRF\b/i, "CSRF"],
    [/buffer overflow|out-of-bounds|heap overflow|use after free/i, "memory corruption"],
  ];
  for (const [re, label] of patterns) if (re.test(t)) return label;
  return "";
}

function rawOf(item) {
  return item?.raw && typeof item.raw === "object" ? item.raw : {};
}

function mergedMetrics(item) {
  const raw = rawOf(item);
  return { ...(raw.metrics && typeof raw.metrics === "object" ? raw.metrics : {}), ...(item?.metrics && typeof item.metrics === "object" ? item.metrics : {}) };
}

function num(v) {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function bodyCandidates(item) {
  const raw = rawOf(item);
  return [item?.detail, raw.detail, item?.description, raw.description, item?.summary, raw.summary, item?.subtitle, raw.soundByte, item?.soundByte]
    .map(cleanText)
    .filter(Boolean);
}

function longestText(list) {
  let best = "";
  // Prefer complete (non-excerpt) text over a longer-looking excerpt that carries an ID/CVSS prefix.
  const complete = list.filter((t) => !endsTruncated(t));
  const pool = complete.length ? complete : list;
  for (const t of pool) {
    if (dropEllipsis(t).length > dropEllipsis(best).length) best = t;
  }
  return best;
}

function stripPaperBoilerplate(text) {
  return cleanText(text)
    .replace(/(^|\s)#{1,6}\s+/g, "$1")
    .replace(/\*\*|__/g, "")
    .replace(/^arXiv:\S+\s+Announce Type:\s*\S+\s+Abstract:\s*/i, "")
    .replace(/^Abstract:\s*/i, "")
    .trim();
}

/**
 * Build the display model for any envelope item.
 * Returns { headline, lead, body, bodyTruncated, advisoryId, product, affectedVersions, kind }.
 */
export function buildEnvelopeDisplay(item) {
  if (!item) return { headline: "Untitled signal", lead: "", body: "", bodyTruncated: false, advisoryId: null };
  const raw = rawOf(item);
  const title = cleanText(item.title || raw.title || "");
  const subtitle = cleanText(item.subtitle || "");
  const candidates = bodyCandidates(item);
  const advisoryId = extractAdvisoryId(title, item.summary, raw.summary, subtitle, raw.soundByte, item.detail, raw.detail, item.url, raw.url);
  const advIdForBody = extractAdvisoryId(title, item.summary, raw.summary, subtitle, raw.soundByte, item.detail, raw.detail);
  const informative = advIdForBody
    ? candidates.filter((c) => {
        const stripped = stripAdvisoryPrefix(c, advIdForBody);
        return stripped && !isRedundantText(stripped, stripAdvisoryPrefix(title, advIdForBody)) ;
      })
    : candidates;
  const longest = longestText(informative.length ? informative : candidates);

  let headline = "";
  let product = "";
  let affectedVersions = "";
  if (advisoryId) {
    const descPool = [item.detail, raw.detail, longest, title, subtitle].map(cleanText).filter(Boolean);
    const desc = descPool.find((d) => stripAdvisoryPrefix(d, advisoryId).length > 0) || title;
    const descBody = stripAdvisoryPrefix(desc, advisoryId);
    product = "";
    // Prefer complete descriptions over ingest-clipped titles when naming the product.
    for (const cand of [...descPool].sort((a, b) => Number(endsTruncated(a)) - Number(endsTruncated(b)))) {
      const p = extractAdvisoryProduct(stripAdvisoryPrefix(cand, advisoryId), item.tags || raw.tags || []);
      if (p && !endsTruncated(p) && !/…/.test(p)) {
        product = p;
        break;
      }
    }
    for (const d of descPool) {
      affectedVersions = extractAffectedVersions(d);
      if (affectedVersions) break;
    }
    const titleRest = stripAdvisoryPrefix(title, advisoryId);
    const titleLooksBoilerplate = endsTruncated(title) || titleRest.length > 90 || /\bis an?\b|\btool for\b/i.test(titleRest);
    if (product) {
      headline = `${advisoryId} · ${product}${affectedVersions ? ` (${affectedVersions})` : ""}`;
      const vuln = vulnClassLabel(descPool.join(" "));
      if (vuln && !product.toLowerCase().includes(vuln)) headline += ` — ${vuln}`;
    } else if (titleRest && !titleLooksBoilerplate) {
      headline = `${advisoryId} · ${titleRest}`;
    } else {
      let fb = clipAtBoundary(descBody || titleRest, 96) || "Security advisory";
      for (let i = 0; i < 6 && /\b(?:of|in|the|and|for|to|with|a|an|on|by|via|that|which|is|are|allows?|plus)$/i.test(fb); i += 1) fb = fb.replace(/\s+\S+$/, "");
      headline = `${advisoryId} · ${fb}`;
    }
  } else {
    headline = title || subtitle || "Untitled signal";
    if (endsTruncated(headline)) {
      // Try to recover the full headline from a longer field that starts with the same text.
      const stem = normalizeForCompare(headline);
      const recovered = candidates.find((c) => stem.length >= 12 && normalizeForCompare(c).startsWith(stem) && !endsTruncated(c) && dropEllipsis(c).length <= 180);
      headline = recovered ? cleanText(recovered) : clipAtBoundary(headline, 180);
    }
    headline = stripPaperBoilerplate(headline) || headline;
  }

  // Body: the longest available description, cleaned.
  let body = stripPaperBoilerplate(longest);
  if (advisoryId) body = stripAdvisoryPrefix(body, advisoryId) || body;
  const bodyTruncated = endsTruncated(body);
  if (bodyTruncated) body = tidyTruncatedExcerpt(body);

  // Drop body when it merely repeats the headline or the original title with nothing new.
  if (body && (isRedundantText(body, headline) || (!advisoryId && isRedundantText(body, title) && normalizeForCompare(body).length <= normalizeForCompare(title).length + 12))) {
    body = "";
  }
  if (body && !advisoryId && title) {
    const nb = normalizeForCompare(body);
    const nt = normalizeForCompare(title);
    if (nt.length >= 6 && nb.endsWith(nt) && nb.length - nt.length <= 48) body = "";
  }
  // If the body opens by repeating the headline verbatim, trim that echo.
  if (body && !advisoryId) {
    const h = dropEllipsis(title).replace(/[.…]+$/, "").trim();
    if (h.length >= 16 && body.toLowerCase().startsWith(h.toLowerCase())) {
      const rest = body.slice(h.length).replace(/^[\s:;.\-–—]+/, "").trim();
      if (rest.length >= 24) body = rest;
    }
  }

  const nearDuplicate = (a, b) => {
    const nums = (x) => new Set((cleanText(x).match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, "")));
    const na = nums(a);
    const nb = nums(b);
    if (!na.size || !nb.size) return false;
    for (const n of na) if (!nb.has(n)) return false;
    // Every figure quoted in the lead is already in the body, so the lead adds no new data.
    return true;
  };

  // Lead (soundByte / subtitle): only if it adds information beyond headline AND body.
  let lead = stripPaperBoilerplate(subtitle);
  if (lead) {
    if (isRedundantText(lead, headline) || isRedundantText(lead, title)) lead = "";
    else if (title && (containsMostOf(lead, title) || containsMostOf(title, lead))) lead = "";
    else if (body && (isRedundantText(lead, body) || nearDuplicate(lead, body))) lead = "";
    else if (endsTruncated(lead)) lead = tidyTruncatedExcerpt(lead);
    if (lead && title) {
      const nl = normalizeForCompare(lead.replace(/\s*\([^)]*\)\s*$/, ""));
      const nt = normalizeForCompare(title);
      if (nt.length >= 4 && nl.endsWith(nt) && nl.length - nt.length <= 60) lead = "";
    }
  }
  if (lead && body && isRedundantText(body, lead) && dropEllipsis(lead).length > dropEllipsis(body).length) {
    body = lead;
    lead = "";
  }

  return {
    headline: headline || "Untitled signal",
    lead,
    body,
    bodyTruncated: Boolean(body) && bodyTruncated,
    advisoryId,
    product,
    affectedVersions,
    originalTitle: title,
  };
}

/** Split body text into [{ text, code }] segments, marking file paths / code identifiers. */
export function splitCodeSegments(text) {
  const t = String(text || "");
  const re = /(`[^`]+`)|((?:\.{0,2}\/)?(?:[\w@.-]+\/)+[\w@.-]+\.[A-Za-z][\w]{0,5}\b)|((?:\/[\w.-]+)+\/[\w.-]+)|\b([A-Za-z_]\w*\(\))|\b([a-z]+(?:_[a-z0-9]+)+)\b/g;
  const out = [];
  let last = 0;
  let m;
  while ((m = re.exec(t))) {
    if (m.index > last) out.push({ text: t.slice(last, m.index), code: false });
    const token = m[0];
    if (m[1]) out.push({ text: token.slice(1, -1), code: true });
    else out.push({ text: token, code: true });
    last = m.index + token.length;
  }
  if (last < t.length) out.push({ text: t.slice(last), code: false });
  return out;
}

function fmtPctSigned(v, digits = 1) {
  const n = num(v);
  if (n == null) return "";
  return `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
}

function fmtCompactUsd(v) {
  const n = num(v);
  if (n == null) return "";
  return fmtUsd(n);
}

function fmtProb(v) {
  const n = num(v);
  if (n == null) return "";
  const pct = n <= 1 ? n * 100 : n;
  return `${pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

function fmtCount(v) {
  const n = num(v);
  if (n == null) return "";
  return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

function severityFromCvss(score) {
  if (score == null) return "";
  if (score >= 9) return "Critical";
  if (score >= 7) return "High";
  if (score >= 4) return "Medium";
  if (score > 0) return "Low";
  return "None";
}

function titleCase(s) {
  const t = String(s || "").toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}

function quakeLocation(title) {
  const m = cleanText(title).match(/^M\s*\d+(?:\.\d+)?\s*[-–—]\s*(.+)$/i);
  return m ? m[1].trim() : "";
}

const METRIC_LABELS = {
  points: "Points",
  comments: "Comments",
  stars: "Stars",
  forks: "Forks",
  downloads: "Downloads",
  weekly_downloads: "Weekly downloads",
  views: "Views",
  uses: "Uses",
  posts: "Posts",
  likes: "Likes",
  citations: "Citations",
  works: "Works",
  cited_by: "Cited by",
  goldstein: "Goldstein",
  mentions: "Mentions",
  articles: "Articles",
  tone: "Tone",
  rank: "Rank",
  kp: "Kp index",
  miss_km: "Miss distance (km)",
  area_km2: "Area (km²)",
  temp_c: "Temp (°C)",
  us_aqi: "US AQI",
  aqi: "AQI",
  listeners: "Listeners",
  upvotes: "Upvotes",
  answers: "Answers",
  page_count: "Pages",
  open_interest: "Open interest",
};

/**
 * Above-the-fold key facts tailored to the signal type.
 * Returns [{ label, value, tone }] with at most `max` entries.
 */
export function buildKeyFacts(item, display = null, now = Date.now()) {
  if (!item) return [];
  const raw = rawOf(item);
  const m = mergedMetrics(item);
  const d = display || buildEnvelopeDisplay(item);
  const facts = [];
  const used = new Set();
  const add = (label, value, tone = "", key = "") => {
    if (value == null) return;
    const v = String(value).trim();
    if (!v || v === "—" || v === "null" || v === "undefined" || v === "NaN") return;
    if (facts.some((f) => f.label === label)) return;
    facts.push({ label, value: v, tone });
    if (key) used.add(key);
  };
  const source = cleanText(item.source || raw.source || "");
  const desk = cleanText(item.category || raw.category || "");
  const ts = item.timestamp || raw.timestamp || item.ts || raw.ts || null;
  const age = ts ? fmtAge(ts, now) : "";
  const tags = (item.tags || raw.tags || []).map((t) => String(t).toLowerCase());
  const sourceId = String(item.sourceId || raw.sourceId || "").toLowerCase();

  if (d.advisoryId) {
    const cvss = num(m.cvss);
    const sev = m.severity ? titleCase(m.severity) : severityFromCvss(cvss);
    if (cvss != null) add("CVSS", `${cvss.toFixed(1)}${sev ? ` ${sev}` : ""}`, cvss >= 9 ? "danger" : cvss >= 7 ? "warn" : "info", "cvss");
    else if (sev) add("Severity", sev, "warn", "severity");
    if (d.affectedVersions) add("Affected versions", d.affectedVersions);
    add("Advisory", d.advisoryId);
    const epss = num(m.epss);
    if (epss != null) add("EPSS", `${(epss <= 1 ? epss * 100 : epss).toFixed(epss < 0.01 ? 2 : 1)}%`, "", "epss");
    if (m.due) add("KEV due", cleanText(m.due), "", "due");
    if (m.ransomware === true || m.ransomware === "Known") add("Ransomware", "Known use", "danger", "ransomware");
    used.add("severity");
    add("Source", source);
    if (age) add(tags.includes("kev") ? "Added" : "Updated", age);
    return facts.slice(0, 7);
  }

  const yes = num(m.yesProb ?? raw.yesProb ?? item.yesProb ?? m.probability ?? m.yes_prob);
  if (yes != null) {
    add("Yes", fmtProb(yes), "info");
    const ch = num(m.change24h ?? raw.change24h ?? m.change_24h);
    if (ch != null) add("24h move", `${ch > 0 ? "+" : ""}${(Math.abs(ch) <= 1 ? ch * 100 : ch).toFixed(1)} pts`, ch > 0 ? "good" : ch < 0 ? "danger" : "");
    const vol = num(m.volume24h ?? raw.volume24h ?? m.volume_24h);
    if (vol != null) add("24h volume", fmtCompactUsd(vol));
    const liq = num(m.liquidity ?? raw.liquidity);
    if (liq != null) add("Liquidity", fmtCompactUsd(liq));
    add("Venue", cleanText(raw.venue || m.venue || source));
    return facts.slice(0, 6);
  }

  const mag = num(m.magnitude);
  if (mag != null) {
    add("Magnitude", `M ${mag.toFixed(1)}`, mag >= 6 ? "danger" : mag >= 5 ? "warn" : "info", "magnitude");
    const depth = num(m.depth_km);
    if (depth != null) add("Depth", `${depth.toFixed(depth < 10 ? 1 : 0)} km`, "", "depth_km");
    const loc = quakeLocation(d.originalTitle || item.title);
    if (loc) add("Location", loc);
    if (m.tsunami === 1 || m.tsunami === true) add("Tsunami", "Flag set", "danger", "tsunami");
    used.add("tsunami");
    const felt = num(m.felt);
    if (felt != null && felt > 0) add("Felt reports", fmtCount(felt), "", "felt");
    used.add("felt");
    used.add("sig");
    used.add("alert");
    add("Source", source);
    if (age) add("Observed", age);
    return facts.slice(0, 6);
  }

  const isPaper = /arxiv|pubmed|pmc|openalex|biorxiv|medrxiv|crossref|doaj|research|preprint/.test(`${sourceId} ${tags.join(" ")} ${source.toLowerCase()}`) && (item.kind || raw.kind) !== "metric";
  if (isPaper) {
    const summary = cleanText(item.summary || raw.summary || "");
    const arx = `${summary} ${item.soundByte || raw.soundByte || ""}`.match(/arXiv:(\d{4}\.\d{4,5}(?:v\d+)?)/i);
    if (arx) add("arXiv", arx[1]);
    // PubMed style: "Journal · Authors · 2026 Dec 15."
    const parts = summary.split(/\s+·\s+/);
    if (!arx && parts.length >= 2 && parts.length <= 4 && !endsTruncated(summary)) {
      add("Journal", parts[0]);
      if (parts[1]) add("Authors", clipAtBoundary(parts[1], 60));
      if (parts[2]) add("Published", parts[2].replace(/\.$/, ""));
    }
    if (tags.includes("preprint") || /arxiv/.test(sourceId)) add("Type", "Preprint");
    add("Source", source);
    if (age) add("Observed", age);
    return facts.slice(0, 6);
  }

  // Markets / crypto / macro
  const price = num(m.price_usd ?? m.mark_usd);
  const change = num(m.change_24h_pct ?? m.change_pct);
  const isMarket = price != null || num(m.market_cap_usd ?? m.market_cap) != null || num(m.tvl_usd) != null || num(m.rate) != null;
  if (price != null) add("Price", fmtCompactUsd(price), "", "price_usd");
  if (m.mark_usd != null) used.add("mark_usd");
  if (num(m.rate) != null) add("Rate", String(Number(Number(m.rate).toPrecision(6))), "", "rate");
  if (change != null && (isMarket || Math.abs(change) > 0)) {
    add(m.change_24h_pct != null || price != null ? "24h change" : "Change", fmtPctSigned(change, Math.abs(change) < 1 ? 2 : 1), change > 0 ? "good" : change < 0 ? "danger" : "", "change");
  }
  used.add("change_pct");
  used.add("change_24h_pct");
  const mcap = num(m.market_cap_usd ?? m.market_cap);
  if (mcap != null) add("Market cap", fmtCompactUsd(mcap), "", "market_cap");
  used.add("market_cap_usd");
  const tvl = num(m.tvl_usd);
  if (tvl != null) add("TVL", fmtCompactUsd(tvl), "", "tvl_usd");
  const vol = num(m.volume_24h_usd ?? m.volume_usd);
  if (vol != null) add("24h volume", fmtCompactUsd(vol), "", "volume");
  used.add("volume_24h_usd");
  used.add("volume_usd");
  const ch7 = num(m.change_7d_pct ?? m.change_7d);
  if (ch7 != null && facts.length < 4) add("7d change", fmtPctSigned(ch7), ch7 > 0 ? "good" : ch7 < 0 ? "danger" : "", "change_7d");
  used.add("change_7d");
  used.add("change_7d_pct");

  // Corroboration / engagement
  const outlets = num(m.outlets ?? m.sources);
  if (outlets != null && outlets > 0) add("Outlets", fmtCount(outlets), "", "sources");
  used.add("outlets");
  used.add("sources");

  // Generic numeric metrics with friendly labels
  for (const [k, label] of Object.entries(METRIC_LABELS)) {
    if (facts.length >= 4) break;
    if (used.has(k)) continue;
    const v = num(m[k]);
    if (v == null) continue;
    add(label, k === "goldstein" || k === "tone" ? `${v > 0 ? "+" : ""}${v.toFixed(1)}` : fmtCount(v), "", k);
  }

  if (!isMarket) {
    add("Source", source);
    if (desk && desk !== source) add("Desk", desk);
  } else {
    add("Source", source);
  }
  if (age) add("Observed", age);
  const score = num(item.score ?? raw.score);
  if (score != null && facts.length < 6) add("Signal score", score.toFixed(3));
  return facts.slice(0, 6);
}

/** True when the stored body is an excerpt cut short by the ingest clip. */
export function bodyNeedsRecovery(item, display) {
  const raw = rawOf(item);
  if (item?.detail || raw.detail) return false;
  const d = display || buildEnvelopeDisplay(item);
  const longest = longestText(bodyCandidates(item));
  return Boolean(d.advisoryId) && endsTruncated(longest);
}

/** Fetch the full NVD description for a CVE (NVD sends Access-Control-Allow-Origin: *). */
export async function recoverAdvisoryDetail(advisoryId, fetchImpl = globalThis.fetch) {
  if (!advisoryId || !/^CVE-\d{4}-\d{4,7}$/.test(advisoryId) || typeof fetchImpl !== "function") return "";
  try {
    const res = await fetchImpl(`https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(advisoryId)}`, { headers: { accept: "application/json" } });
    if (!res.ok) return "";
    const json = await res.json();
    const cve = json?.vulnerabilities?.[0]?.cve;
    const desc = cve?.descriptions?.find((x) => x.lang === "en")?.value || "";
    return cleanText(desc);
  } catch {
    return "";
  }
}
