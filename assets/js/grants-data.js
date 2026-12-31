/**
 * Grants desk data layer. Mirrors the signal adapters: CORS-open sources refresh in
 * the browser, the rest come from a committed snapshot built by tools/build-grants.mjs.
 * Grants stay out of the main signal stream so they never leak into the arena or digest.
 */
import { clip, stripHtml, UA } from "./util.js";

const NODE = typeof window === "undefined";
const DAY = 86_400_000;

export const GRANTS_INDEX_URL = "./data/grants/index.json";
export const GRANTS_DESK = { id: "grants", label: "Grants", short: "Grants" };

/* ------------------------------------------------------------------ helpers */

const ENTITIES = {
  rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…",
  eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", bull: "•", middot: "·", copy: "©",
  reg: "®", trade: "™", euro: "€", pound: "£", deg: "°", ocirc: "ô", ecirc: "ê", iuml: "ï",
  sect: "§", para: "¶", aacute: "á", oacute: "ó", uacute: "ú", iacute: "í", ntilde: "ñ", uuml: "ü", ouml: "ö", auml: "ä",
};

export function plain(value) {
  if (value == null) return "";
  let text = String(value)
    .replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr)\b[^>]*>/gi, " ")
    .replace(/\u00ad/g, "")
    .replace(/&shy;/gi, "");
  text = stripHtml(text).replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
  // Some feeds double-encode markup.
  if (/&lt;|<[a-z/][^>]*>/i.test(text)) text = stripHtml(text).replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
  return text.replace(/\s+/g, " ").trim();
}

export function toDay(value) {
  if (value == null || value === "") return null;
  const text = String(value).trim();
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return validDay(+m[1], +m[2], +m[3]);
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return validDay(+m[3], +m[1], +m[2]);
  return null;
}

function validDay(y, mo, d) {
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

export function dayMs(day) {
  if (!day) return null;
  const ms = Date.parse(day + "T00:00:00Z");
  return Number.isFinite(ms) ? ms : null;
}

/** Whole days until a deadline; 0 on the deadline day itself. */
export function daysUntil(day, nowMs = Date.now()) {
  const ms = dayMs(day);
  if (ms == null) return null;
  const today = Math.floor(nowMs / DAY) * DAY;
  return Math.round((ms - today) / DAY);
}

export function money(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[$,€£\s]/g, ""));
  // Agencies fill unset fields with placeholders such as 999999999 or 2^31-1.
  if (n === 999999999 || n === 9999999999 || n === 2147483647 || n === 99999999) return null;
  return Number.isFinite(n) && n >= 100 ? n : null;
}

const floorOf = (v) => { const n = money(v); return n != null && n > 1 ? n : null; };

export function safeHttpUrl(value, base) {
  const raw = String(value || "").trim().replace(/&amp;/g, "&");
  if (!raw) return null;
  try {
    const url = base ? new URL(raw, base) : new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

const uniq = (list) => [...new Set((list || []).map((v) => plain(v)).filter(Boolean))];

/** Pull dollar-style figures out of free text such as "Up to $120,000" or "£1.5 million". */
export function parseAmountText(text) {
  const src = String(text || "");
  const found = [];
  const re = /(?:US|CA|C|S|A)?[$€£]\s?(\d[\d,]*(?:\.\d+)?)(?:\s*(billion|million|thousand|bn|m|k)\b)?/gi;
  let m;
  while ((m = re.exec(src))) {
    const base = Number(m[1].replace(/,/g, ""));
    const unit = (m[2] || "").toLowerCase();
    const mult = unit === "billion" || unit === "bn" ? 1e9 : unit === "million" || unit === "m" ? 1e6 : unit === "thousand" || unit === "k" ? 1e3 : 1;
    const n = base * mult;
    if (Number.isFinite(n) && n > 0) found.push({ n, at: m.index, end: re.lastIndex });
  }
  if (!found.length) return { min: null, max: null };
  if (found.length >= 2) {
    const between = src.slice(found[0].end, found[1].at).trim().toLowerCase();
    if (/^(to|-|–|—|and|and up to)$/.test(between) && found[1].n > found[0].n) return { min: found[0].n, max: found[1].n };
  }
  const lead = src.slice(Math.max(0, found[0].at - 40), found[0].at).toLowerCase();
  if (/(up to|maximum( of)?|max|not (to )?exceed|no more than|less than|under)\s*:?\s*$/.test(lead)) return { min: null, max: found[0].n };
  if (/(minimum( of)?|at least|more than|over|from)\s*:?\s*$/.test(lead)) return { min: found[0].n, max: null };
  if (found.length === 1 && found[0].at <= 2) {
    const tail = src.slice(found[0].end).trim();
    if (/^\.?$/.test(tail)) return { min: found[0].n, max: found[0].n };
    if (!/^per week|^per month|^per day|^per hour/i.test(tail)) return { min: null, max: found[0].n };
  }
  return { min: null, max: null };
}

export const APPLICANT_GROUPS = [
  ["individual", "Individuals"],
  ["nonprofit", "Nonprofits"],
  ["business", "Businesses"],
  ["government", "Government & public bodies"],
  ["education", "Universities & researchers"],
  ["indigenous", "Indigenous organizations"],
];

export function applicantGroups(labels) {
  const groups = new Set();
  for (const raw of labels || []) {
    const s = String(raw).toLowerCase();
    if (/unrestricted|any type/.test(s)) { for (const [id] of APPLICANT_GROUPS) groups.add(id); continue; }
    if (/individual|person|personal|self-employed|tradespeople|apprentice/.test(s)) groups.add("individual");
    if (/non-?profit|not-?for-?profit|501|charit|community organi|union/.test(s)) groups.add("nonprofit");
    if (/business|for[- ]?profit|private sector|compan|employer|enterprise|sme/.test(s) && !/non-?profit|not-?for/.test(s)) groups.add("business");
    if (/government|public (agency|sector|housing|body)|local authorit|municipal|state |county|city|public institution|school district/.test(s) && !/tribal|indigenous/.test(s)) groups.add("government");
    if (/universit|college|higher education|research|academic|school/.test(s)) groups.add("education");
    if (/native american|tribal|indigenous|first nation|inuit|m[eé]tis|alaska native|hawaiian/.test(s)) groups.add("indigenous");
  }
  return APPLICANT_GROUPS.map(([id]) => id).filter((id) => groups.has(id));
}

const SHORT_ELIGIBILITY = [
  [/^Nonprofits having a 501\(c\)\(3\).*/i, "501(c)(3) nonprofits"],
  [/^Nonprofits that do not have a 501\(c\)\(3\).*/i, "Other nonprofits"],
  [/^Unrestricted \(i\.e\..*/i, "Unrestricted (any type of entity)"],
  [/^Others \(see text field.*/i, "Others (see requirements)"],
  [/^Public and State controlled institutions of higher education/i, "Public universities"],
  [/^Private institutions of higher education/i, "Private universities"],
  [/^For profit organizations other than small businesses/i, "For-profit organizations"],
  [/^Native American tribal governments \(Federally recognized\)/i, "Tribal governments (federally recognized)"],
  [/^Native American tribal organizations \(other than.*/i, "Other tribal organizations"],
];

const shortEligibility = (label) => {
  for (const [re, out] of SHORT_ELIGIBILITY) if (re.test(label)) return out;
  return label;
};

/** Build one normalized grant record. Empty fields are omitted to keep snapshots small. */
export function makeGrant(source, f) {
  const title = clip(plain(f.title), 200);
  if (!title || f.key == null || f.key === "") return null;
  const eligibilityRaw = uniq(f.eligibility);
  const g = {
    id: source.id + ":" + f.key,
    sourceId: source.id,
    source: source.name,
    region: f.region || source.region,
    title,
    funder: clip(plain(f.funder), 140) || source.name,
    url: safeHttpUrl(f.url) || source.home,
    status: f.status === "upcoming" ? "upcoming" : "open",
    currency: f.currency || source.currency,
  };
  const put = (k, v) => {
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) return;
    g[k] = v;
  };
  put("parentFunder", f.parentFunder && plain(f.parentFunder) !== g.funder ? clip(plain(f.parentFunder), 120) : null);
  put("location", f.location ? clip(plain(f.location), 120) : source.location);
  put("ref", f.ref ? clip(plain(f.ref), 80) : null);
  put("summary", f.summary ? clip(plain(f.summary), 320) : null);
  put("awardMin", floorOf(f.awardMin));
  put("awardMax", money(f.awardMax));
  if (g.awardMin && g.awardMax && g.awardMin > g.awardMax) delete g.awardMin;
  put("totalFunding", money(f.totalFunding));
  put("amountText", f.amountText ? clip(plain(f.amountText), 220) : null);
  put("awards", f.awards != null ? clip(plain(f.awards), 60) : null);
  put("openDate", toDay(f.openDate));
  put("closeDate", toDay(f.closeDate));
  put("estimated", f.estimated ? true : null);
  put("deadlineText", f.deadlineText ? clip(plain(f.deadlineText), 200) : null);
  put("rolling", f.rolling ? true : null);
  put("eligibility", eligibilityRaw.map(shortEligibility).slice(0, 30));
  put("applicants", applicantGroups(eligibilityRaw));
  put("requirements", f.requirements ? clip(plain(f.requirements), 600) : null);
  put("categories", uniq(f.categories).slice(0, 6).map((c) => clip(c, 60)));
  put("instrument", f.instrument ? clip(plain(f.instrument), 80) : null);
  put("costShare", f.costShare ? clip(plain(f.costShare), 160) : null);
  put("howToApply", f.howToApply ? clip(plain(f.howToApply), 300) : null);
  const apply = safeHttpUrl(f.applyUrl);
  put("applyUrl", apply && apply !== g.url ? apply : null);
  put("viaUrl", safeHttpUrl(f.viaUrl));
  put("detailPending", f.detailPending ? true : null);
  return g;
}

/** True when the grant has already closed by its stated deadline. */
export function isExpired(g, nowMs = Date.now()) {
  const left = daysUntil(g.closeDate, nowMs);
  return left != null && left < 0;
}

async function request(url, { method = "GET", body, headers = {}, timeout = 30000, json = true } = {}) {
  const h = { ...headers };
  if (NODE) h["User-Agent"] = UA;
  const res = await fetch(url, { method, body, headers: h, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const text = (await res.text()).replace(/^\uFEFF/, "");
  if (!json) return text;
  try { return JSON.parse(text); } catch { throw new Error("Response was not JSON"); }
}

async function pool(items, limit, worker) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const at = i++;
      out[at] = await worker(items[at], at);
    }
  }));
  return out;
}

async function retry(fn, tries = 3) {
  let last;
  for (let n = 0; n < tries; n++) {
    try { return await fn(); } catch (e) { last = e; if (n < tries - 1) await new Promise((r) => setTimeout(r, 600 * (n + 1))); }
  }
  throw last;
}

/* --------------------------------------------------------------- Grants.gov */

const GG = "https://api.grants.gov/v1/api/";
// text/plain keeps this a CORS "simple request": Grants.gov rejects the JSON preflight.
const ggPost = (path, payload) => request(GG + path, {
  method: "POST",
  headers: { "Content-Type": "text/plain;charset=UTF-8" },
  body: JSON.stringify(payload),
  timeout: 45000,
});

export function normalizeGrantsGovHit(source, hit) {
  const upcoming = hit.oppStatus === "forecasted";
  return makeGrant(source, {
    key: hit.id,
    title: hit.title,
    funder: hit.agency || hit.agencyCode,
    ref: hit.number,
    url: "https://www.grants.gov/search-results-detail/" + encodeURIComponent(hit.id),
    status: upcoming ? "upcoming" : "open",
    openDate: upcoming ? null : hit.openDate,
    closeDate: toDay(hit.closeDate) && Number(toDay(hit.closeDate).slice(0, 4)) - new Date().getUTCFullYear() > 10 ? null : hit.closeDate,
    detailPending: true,
  });
}

export function normalizeGrantsGovDetail(source, data) {
  if (!data || !data.id) return null;
  const isForecast = data.docType === "forecast" || (!data.synopsis && !!data.forecast);
  const s = (isForecast ? data.forecast : data.synopsis) || data.synopsis || data.forecast || {};
  const kinds = (s.fundingInstruments || []).map((c) => c.description || "");
  if (kinds.length && kinds.every((k) => /procurement/i.test(k))) return null;
  const count = Number(s.numberOfAwards);
  const awards = Number.isFinite(count) && count > 0 && count !== 9999 && count !== 99999 && count !== 2147483647 ? count : null;
  let close = toDay(isForecast ? s.estApplicationResponseDateStr : s.responseDateStr);
  const openEnded = !!close && Number(close.slice(0, 4)) - new Date().getUTCFullYear() > 10;
  if (openEnded) close = null;
  return makeGrant(source, {
    key: String(data.id),
    title: data.opportunityTitle,
    funder: data.agencyDetails?.agencyName || s.agencyDetails?.agencyName || s.agencyName || data.owningAgencyCode,
    parentFunder: data.topAgencyDetails?.agencyName || s.topAgencyDetails?.agencyName,
    ref: data.opportunityNumber,
    url: "https://www.grants.gov/search-results-detail/" + encodeURIComponent(data.id),
    status: isForecast ? "upcoming" : "open",
    summary: s.synopsisDesc || s.forecastDesc,
    awardMin: s.awardFloor,
    awardMax: s.awardCeiling,
    totalFunding: s.estimatedFunding,
    awards: awards ? awards.toLocaleString("en-US") : null,
    openDate: isForecast ? s.estSynopsisPostingDateStr : s.postingDateStr,
    closeDate: close,
    rolling: openEnded,
    estimated: isForecast && !!(s.estSynopsisPostingDateStr || s.estApplicationResponseDateStr),
    deadlineText: (isForecast ? s.estApplicationResponseDateDesc : s.responseDateDesc) || (openEnded ? "Listed as open-ended" : null),
    eligibility: (s.applicantTypes || []).map((a) => a.description),
    requirements: s.applicantEligibilityDesc,
    categories: (s.fundingActivityCategories || []).map((c) => c.description),
    instrument: (s.fundingInstruments || []).map((c) => c.description).join(", "),
    costShare: s.costSharing === true ? "Cost sharing or matching required" : s.costSharing === false ? "No cost sharing or matching" : null,
    applyUrl: s.fundingDescLinkUrl,
  });
}

export async function fetchGrantsGovDetail(grantOrId) {
  const source = GRANT_SOURCE_BY_ID.grants_gov;
  const id = String(grantOrId?.id ?? grantOrId).replace(/^grants_gov:/, "");
  const json = await ggPost("fetchOpportunity", { opportunityId: Number(id) });
  if (json.errorcode) throw new Error(json.msg || "Grants.gov error");
  if (!json.data?.id) throw new Error("No opportunity detail");
  return normalizeGrantsGovDetail(source, json.data);
}

async function collectGrantsGov(source, { known = new Map(), hidden = new Set(), onHidden = null, full = false, onProgress, nowMs = Date.now() } = {}) {
  const hits = [];
  let start = 0;
  let total = Infinity;
  while (start < total && start < 4000) {
    const json = await retry(() => ggPost("search2", { rows: 1000, startRecordNum: start, oppStatuses: "posted|forecasted" }));
    const page = json.data?.oppHits || [];
    total = json.data?.hitCount || 0;
    hits.push(...page);
    if (!page.length) break;
    start += page.length;
  }
  const seen = new Set();
  const list = [];
  for (const hit of hits) {
    if (seen.has(hit.id)) continue;
    seen.add(hit.id);
    const g = normalizeGrantsGovHit(source, hit);
    if (!g) continue;
    // Expired forecasts and contract-only notices stay hidden until their status changes.
    if (hidden.has(g.id + "@" + g.status)) continue;
    list.push(g);
  }
  const merged = list.map((g) => {
    const prev = known.get(g.id);
    if (!prev || prev.detailPending || prev.status !== g.status) return g;
    const next = { ...prev, title: g.title };
    if (g.status === "open") {
      if (g.openDate) next.openDate = g.openDate;
      if (g.closeDate) next.closeDate = g.closeDate; else delete next.closeDate;
    }
    return next;
  });
  const todo = merged.map((g, i) => i).filter((i) => merged[i].detailPending);
  // In the browser only backfill a handful of new listings; the rest load on expand.
  const batch = full ? todo : todo.slice(0, 12);
  let done = 0;
  let failed = 0;
  await pool(batch, full ? 6 : 3, async (i) => {
    const before = merged[i];
    try {
      merged[i] = await retry(() => fetchGrantsGovDetail(before), full ? 3 : 1);
      if (onHidden && (!merged[i] || isExpired(merged[i], nowMs))) onHidden(before.id + "@" + before.status);
    } catch { failed++; }
    done++;
    if (onProgress && done % 100 === 0) onProgress(source.id + " details " + done + "/" + batch.length);
  });
  if (full && batch.length && failed > batch.length / 4) throw new Error("Too many Grants.gov detail failures: " + failed);
  return merged.filter(Boolean);
}

/* ------------------------------------------------------- EU Funding & Tenders */

const EU_API = "https://api.tech.ec.europa.eu/search-api/prod/rest/search";
const EU_FIELDS = [
  "type", "title", "identifier", "callIdentifier", "callTitle", "caName", "projectAcronym", "projectName",
  "url", "status", "startDate", "deadlineDate", "budgetOverview", "budget", "currency", "descriptionByte",
  "description", "topicConditions", "typesOfAction", "destinationDescription", "beneficiaryAdministration",
  "furtherInformation", "tags", "crossCuttingPriorities", "ccm2Id", "REFERENCE",
];
const EU_PROGRAMMES = {
  HORIZON: "Horizon Europe", ERC: "European Research Council", HUMA: "Humanitarian Aid", DIGITAL: "Digital Europe", EURATOM: "Euratom", SMP: "Single Market Programme",
  CERV: "Citizens, Equality, Rights and Values", CREA: "Creative Europe", EDF: "European Defence Fund",
  I3: "Interregional Innovation Investments", EU4H: "EU4Health", LIFE: "LIFE Programme", ERASMUS: "Erasmus+",
  ERASMUS2027: "Erasmus+", CEF: "Connecting Europe Facility", ISF: "Internal Security Fund",
  AMIF: "Asylum, Migration and Integration Fund", JUST: "Justice Programme", ESF: "ESF+",
  EMFAF: "European Maritime, Fisheries and Aquaculture Fund", INNOVFUND: "Innovation Fund",
  RFCS: "Research Fund for Coal and Steel", UCPM: "Union Civil Protection Mechanism",
  EUAF: "Union Anti-Fraud Programme", EUAFPA: "Union Anti-Fraud Programme", ESC: "European Solidarity Corps",
  NDICI: "NDICI – Global Europe", JTM: "Just Transition Mechanism", PPPA: "Pilot Projects and Preparatory Actions",
  EUHOME: "EU Home Affairs", CUST: "Customs", FISC: "Fiscalis",
  EP: "European Parliament", IMREG: "Information Measures on Cohesion Policy",
};

const first = (meta, key) => (Array.isArray(meta?.[key]) ? meta[key][0] : meta?.[key]) ?? null;

function euEligibility(conditions) {
  const text = plain(conditions);
  if (!text) return null;
  const start = text.search(/Eligible (countries|participants|applicants)|Eligibility|Other Eligib/i);
  const body = start >= 0 ? text.slice(start) : text;
  const end = body.search(/\d+\.\s*Financial and operational|Evaluation and award|Legal and financial set-up|Award criteria/i);
  return (end > 40 ? body.slice(0, end) : body).trim();
}

export function normalizeEuResult(source, row, nowMs = Date.now()) {
  const m = row?.metadata;
  if (!m) return null;
  const type = String(first(m, "type") || "");
  const identifier = first(m, "identifier") || "";
  const deadlines = (m.deadlineDate || []).map(toDay).filter(Boolean).sort();
  const close = deadlines.find((d) => daysUntil(d, nowMs) >= 0) || deadlines[deadlines.length - 1] || null;
  const prefix = identifier.split(/[-/]/)[0].toUpperCase();
  const programme = /^europeaid/i.test(identifier) ? "EU External Action" : EU_PROGRAMMES[prefix] || null;
  const cascade = type === "8";

  let awardMin = null, awardMax = null, total = null, awards = 0;
  const overview = first(m, "budgetOverview");
  if (overview) {
    try {
      const map = JSON.parse(overview).budgetTopicActionMap || {};
      let sum = 0;
      for (const entries of Object.values(map)) {
        for (const e of entries || []) {
          if (!String(e.action || "").startsWith(identifier)) continue;
          const lo = floorOf(e.minContribution), hi = money(e.maxContribution);
          if (lo) awardMin = awardMin ? Math.min(awardMin, lo) : lo;
          if (hi) awardMax = awardMax ? Math.max(awardMax, hi) : hi;
          awards += Number(e.expectedGrants) || 0;
          for (const v of Object.values(e.budgetYearMap || {})) sum += money(v) || 0;
        }
      }
      total = sum || null;
    } catch { /* ignore malformed budget */ }
  }
  if (!total) total = money(first(m, "budget"));

  const bene = first(m, "beneficiaryAdministration");
  let title = row.summary || first(m, "title");
  if (cascade) title = first(m, "caName") || first(m, "callTitle") || title;

  let summary, requirements;
  if (type === "1") {
    summary = plain(first(m, "descriptionByte")).replace(/^Expected Outcome:\s*/i, "");
    requirements = euEligibility(first(m, "topicConditions"));
  } else if (cascade) {
    summary = first(m, "furtherInformation") || first(m, "description") || bene;
    const desc = plain(first(m, "description"));
    const who = desc.search(/who can (apply|participate|submit)|eligib/i);
    requirements = who >= 0 ? desc.slice(who) : desc;
  } else {
    summary = bene ? "Beneficiary: " + plain(bene) : null;
  }

  const priorities = (m.crossCuttingPriorities || []).map((p) => String(p).replace(/([a-z])([A-Z])/g, "$1 $2"));
  const categories = priorities.length ? priorities : (m.tags || []).slice(0, 4);
  if (!categories.length && programme) categories.push(programme);

  const typeOfAction = (m.typesOfAction || [])[0];
  return makeGrant(source, {
    key: first(m, "REFERENCE") || row.reference || identifier,
    title,
    funder: cascade
      ? (first(m, "projectAcronym") || first(m, "projectName") || "EU-funded") + " project" + (programme ? " · " + programme : "")
      : "European Commission" + (programme ? " · " + programme : ""),
    ref: identifier,
    url: first(m, "url") || row.url,
    status: String(first(m, "status")) === "31094501" ? "upcoming" : "open",
    summary,
    currency: first(m, "currency") || "EUR",
    awardMin, awardMax, totalFunding: total,
    awards: awards ? String(awards) : null,
    openDate: first(m, "startDate"),
    closeDate: close,
    deadlineText: deadlines.filter((d) => d > (close || "")).length
      ? "Further deadlines: " + deadlines.filter((d) => d > close).join(", ")
      : null,
    requirements,
    categories,
    instrument: cascade ? "Cascade funding call" : typeOfAction ? plain(typeOfAction) : type === "2" ? "External action call" : "Grant",
  });
}

async function euPage(page, today) {
  const form = new FormData();
  const part = (k, v) => form.append(k, new Blob([JSON.stringify(v)], { type: "application/json" }));
  part("query", { bool: { must: [
    { terms: { type: ["1", "2", "8"] } },
    { terms: { status: ["31094501", "31094502"] } },
    { range: { deadlineDate: { gte: today + "T00:00:00.000+0000" } } },
  ] } });
  part("languages", ["en"]);
  part("displayFields", EU_FIELDS);
  part("sort", { order: "DESC", field: "startDate" });
  return request(EU_API + "?apiKey=SEDIA&text=***&pageNumber=" + page + "&pageSize=100", { method: "POST", body: form, timeout: 45000 });
}

async function collectEu(source, { nowMs = Date.now() } = {}) {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const head = await retry(() => euPage(1, today));
  const pages = Math.min(12, Math.ceil((head.totalResults || 0) / 100));
  const rest = await pool(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2), 3, (p) => retry(() => euPage(p, today)));
  const out = new Map();
  for (const page of [head, ...rest]) {
    for (const row of page.results || []) {
      const g = normalizeEuResult(source, row, nowMs);
      if (g && !out.has(g.id)) out.set(g.id, g);
    }
  }
  return [...out.values()];
}

/* ---------------------------------------------------- California Grants Portal */

export function normalizeCalifornia(source, r) {
  if (!r || !r.PortalID || /^loan$/i.test(String(r.Type || "").trim())) return null;
  const split = (v) => String(v || "").split(";").map((s) => s.trim()).filter(Boolean);
  const amounts = String(r.EstAmounts || "");
  const range = amounts.match(/Between\s+\$([\d,.]+)\s+and\s+\$([\d,.]+)/i);
  const exact = amounts.match(/^(?:Exactly|Up to)\s+\$([\d,.]+)/i);
  const awards = String(r.EstAwards || "");
  const deadline = String(r.ApplicationDeadline || "");
  const rolling = /ongoing|rolling|continuous/i.test(deadline);
  const total = money(r.EstAvailFunds);
  const notes = [r.ApplicantTypeNotes, r.LOI && !/^no$/i.test(r.LOI) ? "Letter of intent: " + r.LOI : null, r.FundingMethod ? "Funding method: " + r.FundingMethod : null].filter(Boolean);
  let min = range ? range[1] : null;
  let max = range ? range[2] : exact ? exact[1] : null;
  // The portal uses $1–$5,000,000,000 as a placeholder when no range is set.
  if (range && money(range[1]) === 1 && money(range[2]) >= 5e9) { min = null; max = null; }
  return makeGrant(source, {
    key: r.PortalID,
    title: r.Title,
    funder: r.AgencyDept,
    location: "California" + (r.Geography && !/statewide|within the state of california/i.test(r.Geography) ? " · " + r.Geography : ""),
    url: "https://www.grants.ca.gov/?p=" + encodeURIComponent(r.PortalID),
    applyUrl: safeHttpUrl(r.GrantURL) || safeHttpUrl(r.AgencyURL),
    status: r.Status === "forecasted" ? "upcoming" : "open",
    summary: r.Purpose || r.Description,
    awardMin: min,
    awardMax: max,
    totalFunding: total,
    amountText: !min && !max && amounts && !range ? (/dependant|dependent/i.test(amounts) ? "Award size depends on applications received" : "Award amount: " + amounts) : null,
    awards: /^(Exactly|Between)\s+\d/i.test(awards) ? awards.replace(/^Exactly\s+/i, "").replace(/^Between\s+(\S+)\s+and\s+(\S+)/i, "$1–$2") : null,
    openDate: r.OpenDate,
    closeDate: rolling ? null : deadline,
    rolling,
    deadlineText: !rolling && deadline && !toDay(deadline) ? deadline : (r.OpenDate && !toDay(r.OpenDate) ? "Expected opening: " + r.OpenDate : null),
    eligibility: split(r.ApplicantType),
    requirements: notes.join(" · "),
    categories: split(r.Categories),
    instrument: split(r.Type).join(" / "),
    costShare: r.MatchingFunds ? (/not required/i.test(r.MatchingFunds) ? "No matching funds required" : "Matching funds: " + r.MatchingFunds + (r.MatchingFundsNotes ? " (" + r.MatchingFundsNotes + ")" : "")) : null,
  });
}

const CAL_URL = "https://data.ca.gov/api/3/action/datastore_search?resource_id=111c8c88-21f6-453c-ae2c-b4785a0624f5&limit=1000&filters=" +
  encodeURIComponent(JSON.stringify({ Status: ["active", "forecasted"] }));

async function collectCalifornia(source) {
  const json = await request(CAL_URL);
  return (json.result?.records || []).map((r) => normalizeCalifornia(source, r)).filter(Boolean);
}

/* ------------------------------------------------------------ Canada · ESDC */

export function parseEsdc(source, html) {
  const labels = new Map();
  for (const m of html.matchAll(/<input[^>]*class="wb-tagfilter-ctrl"[^>]*value="([^"]+)"[^>]*>([\s\S]*?)<\/label>/g)) {
    if (!labels.has(m[1])) labels.set(m[1], plain(m[2]));
  }
  const out = [];
  const items = html.split(/<li class="tagfilter-item/).slice(1);
  for (const block of items) {
    const tags = (block.match(/data-wb-tags="([^"]*)"/)?.[1] || "").split(/\s+/).filter(Boolean);
    if (!tags.includes("open")) continue;
    const link = block.match(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const body = block.split(/<\/li>\s*$/)[0];
    const desc = body.match(/<\/a><\/p>\s*<p>([\s\S]*?)<\/p>/)?.[1];
    const amount = plain(body.match(/class="bg-info[^"]*"[^>]*>\s*<p[^>]*>([\s\S]*?)<\/p>/)?.[1]);
    const theme = [...body.matchAll(/<span>([^<]+)<\/span>/g)].map((x) => plain(x[1]));
    const parsed = parseAmountText(amount);
    const url = safeHttpUrl(link[1], source.home);
    const pick = (prefix) => tags.filter((t) => t.startsWith(prefix)).map((t) => labels.get(t)).filter(Boolean);
    const continuous = tags.includes("process-continuous");
    const g = makeGrant(source, {
      key: url,
      title: link[2],
      funder: "Employment and Social Development Canada",
      parentFunder: "Government of Canada",
      url,
      summary: desc,
      awardMin: parsed.min,
      awardMax: parsed.max,
      amountText: amount,
      rolling: continuous,
      deadlineText: continuous ? "Continuous intake" : "See the program page for the closing date",
      eligibility: pick("apply-"),
      categories: [...new Set([...theme.slice(1), ...pick("topic-")])],
      instrument: pick("type-").join(", "),
      howToApply: pick("process-").join(", "),
    });
    if (g) out.push(g);
  }
  return out;
}

async function collectEsdc(source) {
  return parseEsdc(source, await request(source.home, { json: false }));
}

/* --------------------------------------------------------- UK Find a grant */

export function nextData(html) {
  const m = String(html).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("No page data");
  return JSON.parse(m[1]).props?.pageProps || {};
}

export function richText(node) {
  if (!node) return "";
  if (Array.isArray(node)) return node.map(richText).join("");
  if (node.nodeType === "text") return node.value || "";
  const inner = richText(node.content || []);
  return /paragraph|heading|list-item/.test(node.nodeType || "") ? inner + " " : inner;
}

export function normalizeUk(source, r, detail = null, nowMs = Date.now()) {
  const d = detail || {};
  // Market-engagement notices carry token £1–£2 amounts and are not fundable grants.
  if ((money(r.grantMaximumAward) || 0) <= 2 && (money(r.grantTotalAwardAmount) || 0) <= 2 && /market engagement/i.test(r.grantShortDescription || "")) return null;
  if ((money(r.grantMaximumAward) || 0) <= 2 && (money(r.grantTotalAwardAmount) || 0) <= 2) r = { ...r, grantMinimumAward: null, grantMaximumAward: null, grantTotalAwardAmount: null };
  const open = toDay(r.grantApplicationOpenDate);
  return makeGrant(source, {
    key: r.id || r.label,
    title: r.grantName,
    funder: r.grantFunder,
    location: (r.grantLocation || []).join(", "),
    url: "https://www.find-government-grants.service.gov.uk/grants/" + encodeURIComponent(r.label),
    applyUrl: d.grantWebpageUrl,
    status: open && daysUntil(open, nowMs) > 0 ? "upcoming" : "open",
    summary: r.grantShortDescription,
    awardMin: r.grantMinimumAward,
    awardMax: r.grantMaximumAward,
    totalFunding: r.grantTotalAwardAmount,
    openDate: r.grantApplicationOpenDate,
    closeDate: r.grantApplicationCloseDate,
    deadlineText: richText(d.grantDatesTab),
    eligibility: r.grantApplicantType,
    requirements: richText(d.grantEligibilityTab),
    howToApply: richText(d.grantApplyTab),
    instrument: "Grant",
  });
}

async function collectUk(source, { nowMs = Date.now() } = {}) {
  const head = nextData(await retry(() => request(source.endpoint, { json: false })));
  const rows = [...(head.searchResult || [])];
  const size = rows.length || 10;
  const pages = Math.min(40, Math.ceil((head.totalGrants || 0) / size));
  const more = await pool(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2), 3,
    (p) => retry(() => request(source.endpoint + "?page=" + p, { json: false })).then((h) => nextData(h).searchResult || []));
  for (const list of more) rows.push(...list);
  const unique = [...new Map(rows.map((r) => [r.id || r.label, r])).values()];
  if (unique.length < (head.totalGrants || 0) * 0.8) throw new Error("Incomplete UK listing");
  return pool(unique, 4, async (r) => {
    let detail = null;
    try {
      const page = await retry(() => request("https://www.find-government-grants.service.gov.uk/grants/" + encodeURIComponent(r.label), { json: false }), 2);
      detail = nextData(page).grantDetail?.fields || null;
    } catch { /* the summary row is still useful */ }
    return normalizeUk(source, r, detail, nowMs);
  }).then((list) => list.filter(Boolean));
}

/* ------------------------------------------------- OpenGrants CommonGrants */

export function normalizeCommonGrant(source, o) {
  const status = o?.status?.value;
  if (status !== "open" && status !== "forecasted") return null;
  const cf = (k) => o.customFields?.[k]?.value;
  const instrument = String(cf("fundingInstrument") || "");
  if (/^(loan|in-kind|equity)$/i.test(instrument)) return null;
  if (source.location && !/^(grant|grant\+loan)$/i.test(instrument)) return null;
  if (source.location && /\b(tax credit|tax exemption|loan program)\b/i.test(o.title) && !/\b(grant|repayment)\b/i.test(o.title)) return null;
  const availability = cf("availability");
  if (availability === "standing_program" || availability === "closed") return null;
  const f = o.funding || {};
  const currency = f.maxAwardAmount?.currency || f.minAwardAmount?.currency || f.totalAmountAvailable?.currency || cf("currency") || source.currency;
  const close = toDay(o.keyDates?.closeDate?.date);
  const openDate = toDay(o.keyDates?.postDate?.date) || toDay(o.keyDates?.applicationOpenDate?.date) || toDay(o.keyDates?.openDate?.date);
  const cost = cf("costSharing");
  const matching = cf("matchingFunds");
  const elig = cf("eligibilityCriteria")?.details || cf("applicantTypesNotes");
  const strings = cf("stringsAttached");
  const nextDisplay = cf("nextDeadlineDisplay");
  const cycle = cf("cycle");
  const rolling = availability === "rolling";
  // Some state records marked open_undated describe awards already made.
  // Require an actual closing date, rolling intake or an explicitly forecast round.
  if (source.location && !close && !rolling && status !== "forecasted") return null;
  let deadlineText = null;
  if (!close) deadlineText = [nextDisplay && !/^varies/i.test(nextDisplay) ? nextDisplay : null, cycle].filter(Boolean).join(" · ") || nextDisplay || null;
  const geography = cf("geography");
  const localArea = geography && !/^(national|statewide)$/i.test(geography) ? geography : null;
  return makeGrant(source, {
    key: o.id,
    title: o.title,
    funder: o.funders?.primary?.name,
    location: [source.location, localArea].filter(Boolean).join(" · "),
    url: safeHttpUrl(o.source) || cf("programUrl") || cf("opengrantsListingUrl"),
    viaUrl: cf("programUrl"),
    status: status === "forecasted" ? "upcoming" : "open",
    summary: cf("purpose") || o.description,
    currency,
    awardMin: f.minAwardAmount?.amount,
    awardMax: f.maxAwardAmount?.amount,
    totalFunding: f.totalAmountAvailable?.amount,
    amountText: f.details || cf("estimatedAmounts"),
    openDate,
    closeDate: close,
    rolling: rolling && !close,
    deadlineText,
    eligibility: cf("applicantTypes") || (o.acceptedApplicantTypes || []).map((a) => a.description || a.value),
    requirements: [elig, strings ? "Conditions: " + strings : null].filter(Boolean).join(" "),
    categories: cf("categories"),
    instrument: instrument === "grant+loan" ? "Grant / loan" : instrument ? instrument[0].toUpperCase() + instrument.slice(1) : null,
    costShare: matching ? "Matching: " + matching : cost?.isRequired === false ? "No cost sharing required" : cost?.isRequired ? "Cost sharing required" + (cost.percentage ? " (" + cost.percentage + "%)" : "") : null,
    howToApply: cf("howToApply"),
  });
}

function openGrantsSource(id, slug, region, currency, country) {
  const home = "https://opengrants.io/grants-in-" + slug + "/";
  return {
    id,
    name: "OpenGrants · " + country,
    region,
    currency,
    home,
    endpoint: home + "commongrants.json",
    delivery: "snapshot_json",
    license: "CC BY 4.0 · © OpenGrants, reformatted by Mushroom",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    async collect(opts = {}) {
      const json = await retry(() => request(this.endpoint, { timeout: 60000 }));
      return (json.opportunities || []).map((o) => normalizeCommonGrant(this, o)).filter(Boolean);
    },
  };
}

// Direct funding calls. Only accept the status and first application deadline
// shown in the current publisher listing. Never infer a deadline from a title.
function calendarDay(text) {
  const match = plain(text).match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?\s+(20\d{2})\b/i);
  if (!match) return null;
  const month = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(match[2].slice(0, 3).toLowerCase());
  return validDay(Number(match[3]), month + 1, Number(match[1]));
}

function calls(id, name, region, currency, endpoint, parse) {
  return {
    id, name, region, currency, endpoint, home: endpoint, delivery: "snapshot_json",
    license: name + " · linked opportunity metadata",
    async collect({ nowMs = Date.now() } = {}) {
      const html = await request(endpoint, { json: false });
      const grants = [];
      for (const row of parse(html)) {
        const url = safeHttpUrl(row.path, endpoint);
        if (!row.path || !url || new URL(url).origin !== new URL(endpoint).origin) continue;
        if (!row.closeDate && !row.rolling) continue;
        if (row.closeInstant && Date.parse(row.closeInstant) <= nowMs) continue;
        const grant = makeGrant(this, { ...row, key: new URL(url).pathname, url });
        if (grant) grants.push(grant);
      }
      return grants;
    },
  };
}

function* ukriCalls(html) {
  for (const block of html.split(/<div id="post-\d+"/).slice(1)) {
    const link = block.match(/class="ukri-funding-opp__link" href="([^"]+)"[^>]*>(.*?)<\/a>/s);
    const fields = new Map();
    for (const [, key, value] of block.matchAll(/<dt[^>]*>(.*?)<\/dt>\s*<dd[^>]*>(.*?)<\/dd>/gs)) {
      fields.set(plain(key), value);
    }
    const status = plain(fields.get("Opportunity status:")).toLowerCase();
    if (!link || !["open", "upcoming"].includes(status)) continue;
    const closing = fields.get("Closing date:");
    const deadlineText = plain(closing);
    yield {
      path: link[1], title: link[2], status, funder: fields.get("Funders:"),
      instrument: fields.get("Funding type:"), summary: block.match(/class="entry-content">(.*?)<!--/s)?.[1],
      openDate: calendarDay(fields.get("Opening date:")), closeDate: calendarDay(closing),
      rolling: /no closing date/i.test(deadlineText), deadlineText,
      amountText: fields.has("Total fund:") ? "Total fund: " + plain(fields.get("Total fund:")) : null,
    };
  }
}

function* nswCalls(html) {
  for (const block of html.split('<div class="nsw-list-item">').slice(1)) {
    if (!block.includes("Status: <strong>Open</strong>")) continue;
    const link = block.match(/<a href="(\/grants-and-funding\/[^"]+)"[^>]*>(.*?)<\/a>/s);
    if (!link) continue;
    const deadlineText = block.match(/Closing \d+ [A-Za-z]+ \d{4}/)?.[0];
    const audience = plain(block.match(/grant-list-detail__audience">(.*?)<\/div>/s)?.[1]).replace(/^For:\s*/, "");
    yield {
      path: link[1], title: link[2], location: "New South Wales",
      eligibility: audience ? audience.split(", ") : [],
      summary: block.match(/nsw-list-item__copy">(.*?)<\/div>/s)?.[1],
      amountText: block.match(/grant-list-detail__amount">(.*?)<\/div>/s)?.[1],
      closeDate: calendarDay(deadlineText), deadlineText,
    };
  }
}

function* fnrsCalls(html) {
  for (const block of html.split('class="financing-teaser__content"').slice(1)) {
    const state = block.match(/badge__status-(in_progress|upcoming)"/)?.[1];
    const opening = block.match(/<dt>Ouverture<\/dt>\s*<dd>[^]*?<time datetime="([^"]+)"/)?.[1];
    const closing = block.match(/<dt>Clôture<\/dt>\s*<dd>[^]*?<time datetime="([^"]+)"/)?.[1];
    if (!state || !closing) continue;
    const profile = plain(block.match(/<dt>Profil<\/dt>\s*<dd>(.*?)<\/dd>/s)?.[1]);
    yield {
      path: block.match(/class="node-readmore"><a href="([^"]+)"/)?.[1],
      title: block.match(/class="financing-teaser__title">(.*?)<\/h2>/s)?.[1],
      eligibility: profile ? [profile] : [], status: state === "upcoming" ? "upcoming" : "open",
      openDate: opening, closeDate: closing, closeInstant: closing, deadlineText: closing,
    };
  }
}

function* irelandCalls(html) {
  for (const block of html.split('<span class="status absolute').slice(1)) {
    if (!block.includes("</div>Open</span>")) continue;
    const deadlineText = plain(block.match(/class="normal-case">(.*?)<\/div>/s)?.[1]);
    const rolling = /\brolling\b/i.test(deadlineText);
    yield {
      path: block.match(/href="(\/funding\/[^"]+)"/)?.[1],
      title: block.match(/<h3[^>]*>(.*?)<\/h3>/s)?.[1],
      summary: block.match(/class="descriptionBlock[^"]*">(.*?)<\/div>/s)?.[1],
      closeDate: rolling ? null : calendarDay(deadlineText), rolling, deadlineText,
    };
  }
}

function* portugalCalls(html) {
  for (const block of html.split('<li class="call__item">').slice(1)) {
    if (!/class="status">\s*Deadline\s*</.test(block)) continue;
    // FCT displays day digits as separate numbered SVG glyphs.
    const digits = [...block.matchAll(/\/numbers\/number-(\d)\.svg/g)].map(m => m[1]).join("");
    const month = plain(block.match(/class="month">(.*?)<\/div>/s)?.[1]);
    yield {
      path: block.match(/href="(\/en\/concursos\/[^"]+)"/)?.[1],
      title: block.match(/class="calendar__title__link">(.*?)<\/span>/s)?.[1],
      summary: block.match(/class="call__description">(.*?)<\/div>/s)?.[1],
      closeDate: calendarDay(digits + " " + month),
    };
  }
}

const DIRECT_CALLS = [
  calls("ukri_calls", "UK Research and Innovation", "United Kingdom", "GBP", "https://www.ukri.org/opportunity/", ukriCalls),
  calls("nsw_grants", "NSW Government", "Australia", "AUD", "https://www.nsw.gov.au/grants-and-funding", nswCalls),
  calls("fnrs_calls", "F.R.S.–FNRS", "Belgium", "EUR", "https://www.frs-fnrs.be/fr/financements", fnrsCalls),
  calls("research_ireland", "Research Ireland", "Ireland", "EUR", "https://www.researchireland.ie/funding/", irelandCalls),
  calls("fct_calls", "Fundação para a Ciência e a Tecnologia", "Portugal", "EUR", "https://www.fct.pt/en/concursos/?tab=open", portugalCalls),
];

// State portals report the same generic titles for different local programs.
// Keep the state in both the displayed geography and the deduplication key.
const STATE_GRANT_SOURCES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "Colorado",
  "Connecticut", "Delaware", "Florida", "Georgia", "Hawaii",
  "Idaho", "Illinois", "Indiana", "Iowa", "Kansas",
  "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts",
  "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana",
  "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico",
  "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma",
  "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota",
  "Tennessee", "Texas", "Utah", "Vermont", "Virginia",
  "Washington", "West Virginia", "Wisconsin", "Wyoming",
].map(state => {
  const slug = state.toLowerCase().replaceAll(" ", "-");
  const id = "opengrants_us_" + slug.replaceAll("-", "_");
  return { ...openGrantsSource(id, slug, "United States", "USD", state), location: state };
});

/* ------------------------------------------------------------------ sources */

export const GRANT_SOURCES = [
  {
    id: "grants_gov", name: "Grants.gov", region: "United States", currency: "USD",
    home: "https://www.grants.gov/", endpoint: GG + "search2", delivery: "browser_direct", ttlMinutes: 360,
    license: "US public domain", hiddenAware: true, collect(opts) { return collectGrantsGov(this, opts); },
  },
  {
    id: "eu_sedia", name: "EU Funding & Tenders", region: "European Union", currency: "EUR",
    home: "https://ec.europa.eu/info/funding-tenders/opportunities/portal/", endpoint: EU_API, delivery: "browser_direct", ttlMinutes: 360,
    license: "© European Union, reuse per Commission Decision 2011/833/EU", collect(opts) { return collectEu(this, opts); },
  },
  {
    id: "esdc_canada", name: "Canada ESDC funding finder", region: "Canada", currency: "CAD",
    home: "https://www.canada.ca/en/employment-social-development/services/funding/programs.html",
    endpoint: "https://www.canada.ca/en/employment-social-development/services/funding/programs.html",
    delivery: "browser_direct", ttlMinutes: 360,
    license: "Employment and Social Development Canada · copy of the version at the linked Canada.ca page", collect() { return collectEsdc(this); },
  },
  openGrantsSource("opengrants_canada", "canada", "Canada", "CAD", "Canada"),
  {
    id: "uk_find_a_grant", name: "UK Find a grant", region: "United Kingdom", currency: "GBP",
    home: "https://www.find-government-grants.service.gov.uk/grants", endpoint: "https://www.find-government-grants.service.gov.uk/grants",
    delivery: "snapshot_json", license: "Open Government Licence v3.0",
    licenseUrl: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    collect(opts) { return collectUk(this, opts); },
  },
  openGrantsSource("opengrants_uk", "the-uk", "United Kingdom", "GBP", "United Kingdom"),
  {
    id: "california_portal", name: "California Grants Portal", region: "United States", location: "California", currency: "USD",
    home: "https://www.grants.ca.gov/", endpoint: CAL_URL, delivery: "browser_direct", ttlMinutes: 360,
    license: "Public domain (California State Library)", collect() { return collectCalifornia(this); },
  },
  openGrantsSource("opengrants_singapore", "singapore", "Singapore", "SGD", "Singapore"),
  openGrantsSource("opengrants_spain", "spain", "Spain", "EUR", "Spain"),
  ...STATE_GRANT_SOURCES,
  ...DIRECT_CALLS,
];

export const GRANT_SOURCE_BY_ID = Object.fromEntries(GRANT_SOURCES.map((s) => [s.id, s]));

/* ------------------------------------------------------------ aggregation */

export async function collectSource(source, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const raw = await source.collect({ ...opts, nowMs });
  const seen = new Set();
  const grants = [];
  for (const g of raw || []) {
    if (!g || seen.has(g.id) || isExpired(g, nowMs)) continue;
    seen.add(g.id);
    grants.push(g);
  }
  if (!grants.length) throw new Error("No grants parsed");
  return grants;
}

const urlKey = (u) => String(u || "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/#.*$/, "").replace(/\/(?=\?|$)/, "");
const titleKey = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Concatenate sources in priority order, dropping repeats across sources. */
export function mergeGrantSources(bySource, nowMs = Date.now()) {
  const out = [];
  const urls = new Map();
  const titles = new Map();
  for (const source of GRANT_SOURCES) {
    for (const g of bySource.get(source.id) || []) {
      if (isExpired(g, nowMs)) continue;
      const u = g.url === source.home ? null : urlKey(g.url);
      const t = [g.region, source.location || "", titleKey(g.title)].join("|");
      const dupeUrl = u && urls.has(u) && urls.get(u) !== source.id;
      const dupeTitle = titles.has(t) && titles.get(t) !== source.id;
      if (dupeUrl || dupeTitle) continue;
      if (u && !urls.has(u)) urls.set(u, source.id);
      if (!titles.has(t)) titles.set(t, source.id);
      out.push(g);
    }
  }
  return out;
}

/** Collect every source independently; one failure never blocks the others. */
export async function collectAll(sources, opts = {}) {
  const results = await Promise.allSettled(sources.map((s) => collectSource(s, typeof opts === "function" ? opts(s) : opts)));
  return results.map((r, i) => ({
    sourceId: sources[i].id,
    ok: r.status === "fulfilled",
    grants: r.status === "fulfilled" ? r.value : null,
    error: r.status === "fulfilled" ? null : (r.reason?.message || String(r.reason)),
  }));
}

/* --------------------------------------------------------- filter & sorting */

export function grantAmount(g) {
  return g.awardMax || g.awardMin || g.totalFunding || null;
}

/** Approximate USD value, used only for sorting and range filtering across currencies. */
export function approxUsd(g, rates = {}) {
  const amount = grantAmount(g);
  if (!amount) return null;
  if (g.currency === "USD") return amount;
  const rate = rates[g.currency];
  return rate ? amount / rate : amount;
}

export const AMOUNT_BANDS = [
  ["all", "Any amount", 0, Infinity],
  ["lt25k", "Under US$25K", 0, 25_000],
  ["25k-100k", "US$25K–100K", 25_000, 100_000],
  ["100k-500k", "US$100K–500K", 100_000, 500_000],
  ["500k-2m", "US$500K–2M", 500_000, 2_000_000],
  ["gt2m", "US$2M+", 2_000_000, Infinity],
];

export const DEADLINE_BANDS = [
  ["all", "Any deadline"],
  ["7", "Closing in 7 days"],
  ["30", "Closing in 30 days"],
  ["90", "Closing in 90 days"],
  ["rolling", "Rolling / no deadline"],
];

export const GRANT_SORTS = [
  ["featured", "Sort: Featured mix"],
  ["deadline", "Sort: Closing soonest"],
  ["amount", "Sort: Largest amount"],
  ["newest", "Sort: Newest openings"],
  ["funder", "Sort: Funder A–Z"],
];

export const DEFAULT_GRANT_FILTERS = Object.freeze({
  region: "all", source: "all", deadline: "all", amount: "all", applicant: "all", status: "all", category: "all", sort: "featured",
});

const hayCache = new WeakMap();
function hay(g) {
  let h = hayCache.get(g);
  if (!h) {
    h = [g.title, g.funder, g.parentFunder, g.region, g.location, g.source, g.ref, g.summary, g.requirements, g.instrument, ...(g.categories || []), ...(g.eligibility || [])].join(" ").toLowerCase();
    hayCache.set(g, h);
  }
  return h;
}

function featuredScore(g, nowMs) {
  let s = 0;
  if (g.awardMax || g.totalFunding) s += 3;
  if (g.summary) s += 1;
  if (g.eligibility?.length || g.requirements) s += 1;
  if (g.status === "open") s += 2;
  const left = daysUntil(g.closeDate, nowMs);
  if (left != null) s += left >= 7 && left <= 120 ? 2 : 1;
  else if (g.rolling) s += 1;
  return s;
}

/** Round-robin across regions so the first screen isn't a single country's feed. */
function interleave(list, nowMs) {
  const buckets = new Map();
  for (const g of list) {
    if (!buckets.has(g.region)) buckets.set(g.region, []);
    buckets.get(g.region).push(g);
  }
  const queues = [...buckets.values()].map((rows) => rows
    .map((g) => [g, featuredScore(g, nowMs)])
    .sort((a, b) => b[1] - a[1] || (dayMs(b[0].openDate) ?? 0) - (dayMs(a[0].openDate) ?? 0))
    .map(([g]) => g));
  queues.sort((a, b) => b.length - a.length);
  const out = [];
  for (let i = 0; out.length < list.length; i++) for (const q of queues) if (i < q.length) out.push(q[i]);
  return out;
}

export function filterGrants(grants, filters = {}, { query = "", nowMs = Date.now(), rates = {} } = {}) {
  const f = { ...DEFAULT_GRANT_FILTERS, ...filters };
  const terms = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  const band = AMOUNT_BANDS.find((b) => b[0] === f.amount) || AMOUNT_BANDS[0];
  const window = /^\d+$/.test(f.deadline) ? Number(f.deadline) : null;
  const rows = grants.filter((g) => {
    if (f.region !== "all" && g.region !== f.region) return false;
    if (f.source !== "all" && g.sourceId !== f.source) return false;
    if (f.status !== "all" && g.status !== f.status) return false;
    if (f.applicant !== "all" && !(g.applicants || []).includes(f.applicant)) return false;
    if (f.category !== "all" && !(g.categories || []).includes(f.category)) return false;
    if (window != null) {
      const left = daysUntil(g.closeDate, nowMs);
      if (left == null || left < 0 || left > window) return false;
    } else if (f.deadline === "rolling" && g.closeDate) return false;
    if (band[0] !== "all") {
      const v = approxUsd(g, rates);
      if (v == null || v < band[2] || v >= band[3]) return false;
    }
    if (terms.length) {
      const h = hay(g);
      if (!terms.every((t) => h.includes(t))) return false;
    }
    return true;
  });
  const closeKey = (g) => dayMs(g.closeDate) ?? Infinity;
  if (f.sort === "deadline") return rows.sort((a, b) => closeKey(a) - closeKey(b));
  if (f.sort === "amount") return rows.sort((a, b) => (approxUsd(b, rates) ?? -1) - (approxUsd(a, rates) ?? -1));
  if (f.sort === "newest") return rows.sort((a, b) => (dayMs(b.openDate) ?? 0) - (dayMs(a.openDate) ?? 0));
  if (f.sort === "funder") return rows.sort((a, b) => a.funder.localeCompare(b.funder) || a.title.localeCompare(b.title));
  return interleave(rows, nowMs);
}

/* --------------------------------------------------------------- formatting */

const SYMBOLS = { USD: "US$", CAD: "C$", EUR: "€", GBP: "£", SGD: "S$", AUD: "A$" };

export function fmtGrantMoney(value, currency = "USD") {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  const sym = SYMBOLS[currency] ?? currency + " ";
  const trim = (x) => (x >= 100 ? x.toFixed(0) : x.toFixed(x >= 10 ? 1 : 2)).replace(/\.0+$|(\.\d*?)0+$/, "$1");
  if (n >= 1e9) return sym + trim(n / 1e9) + "B";
  if (n >= 1e6) return sym + trim(n / 1e6) + "M";
  if (n >= 1e4) return sym + trim(n / 1e3) + "K";
  return sym + Math.round(n).toLocaleString("en-US");
}

export function grantAmountLabel(g) {
  const c = g.currency;
  if (g.awardMin && g.awardMax && g.awardMax !== g.awardMin) return fmtGrantMoney(g.awardMin, c) + " – " + fmtGrantMoney(g.awardMax, c);
  if (g.awardMax) return (g.awardMin === g.awardMax ? "" : "Up to ") + fmtGrantMoney(g.awardMax, c);
  if (g.awardMin) return "From " + fmtGrantMoney(g.awardMin, c);
  if (g.totalFunding) return fmtGrantMoney(g.totalFunding, c) + " total funding";
  return null;
}

export function fmtGrantDay(day) {
  const ms = dayMs(day);
  if (ms == null) return "";
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function deadlineLabel(g, nowMs = Date.now()) {
  const left = daysUntil(g.closeDate, nowMs);
  if (left == null) return g.rolling ? "Rolling intake" : g.status === "upcoming" ? "Dates to be announced" : "No fixed deadline listed";
  const when = (g.estimated ? "est. " : "") + fmtGrantDay(g.closeDate);
  if (left === 0) return "Closes today";
  if (left <= 60) return left + (left === 1 ? " day left · " : " days left · ") + when;
  return (left > 3 * 365 ? "Open until " : "Closes ") + when;
}
