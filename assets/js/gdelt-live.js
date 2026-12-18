/** Lazy GDELT 15-minute export + mentions loader. No API key. */

const ROOT = {
  "01": "made a statement",
  "02": "appealed",
  "03": "expressed intent to cooperate",
  "04": "consulted",
  "05": "engaged diplomatically",
  "06": "materially cooperated",
  "07": "provided aid",
  "08": "yielded",
  "09": "investigated",
  "10": "demanded",
  "11": "disapproved",
  "12": "rejected",
  "13": "threatened",
  "14": "protested",
  "15": "showed military force",
  "16": "reduced relations",
  "17": "coerced",
  "18": "assaulted",
  "19": "fought",
  "20": "used mass violence",
};

const FIPS = {
  US: "United States",
  UK: "United Kingdom",
  RS: "Russia",
  CH: "China",
  IN: "India",
  IS: "Israel",
  IR: "Iran",
  PK: "Pakistan",
  NI: "Nigeria",
  GM: "Germany",
  FR: "France",
  JA: "Japan",
  KS: "South Korea",
  KN: "North Korea",
  TW: "Taiwan",
  AS: "Australia",
  CA: "Canada",
  BR: "Brazil",
  MX: "Mexico",
  SF: "South Africa",
  EG: "Egypt",
  TU: "Turkey",
  SA: "Saudi Arabia",
  IZ: "Iraq",
  SY: "Syria",
  YM: "Yemen",
  AF: "Afghanistan",
  BG: "Bangladesh",
  ID: "Indonesia",
  RP: "Philippines",
  VM: "Vietnam",
  TH: "Thailand",
  MY: "Malaysia",
  SN: "Singapore",
  PO: "Portugal",
  SP: "Spain",
  IT: "Italy",
  PL: "Poland",
  UP: "Ukraine",
  BO: "Belarus",
  LG: "Latvia",
  LH: "Lithuania",
  EN: "Estonia",
  FI: "Finland",
  SW: "Sweden",
  NO: "Norway",
  DA: "Denmark",
  NL: "Netherlands",
  BE: "Belgium",
  SZ: "Switzerland",
  AU: "Austria",
  GR: "Greece",
  HU: "Hungary",
  RO: "Romania",
  BU: "Bulgaria",
  EZ: "Czechia",
  LO: "Slovakia",
  SI: "Slovenia",
  HR: "Croatia",
  BK: "Bosnia and Herzegovina",
  RI: "Serbia",
  KV: "Kosovo",
  AL: "Albania",
  MK: "North Macedonia",
  GG: "Georgia",
  AM: "Armenia",
  AJ: "Azerbaijan",
  KZ: "Kazakhstan",
  UZ: "Uzbekistan",
  NZ: "New Zealand",
  AR: "Argentina",
  CI: "Chile",
  CO: "Colombia",
  PE: "Peru",
  VE: "Venezuela",
  CU: "Cuba",
  HA: "Haiti",
  NU: "Nicaragua",
  GT: "Guatemala",
  HO: "Honduras",
  ES: "El Salvador",
  CS: "Costa Rica",
  PM: "Panama",
  DR: "Dominican Republic",
  JM: "Jamaica",
  KE: "Kenya",
  ET: "Ethiopia",
  SO: "Somalia",
  SU: "Sudan",
  OD: "South Sudan",
  LY: "Libya",
  MO: "Morocco",
  AG: "Algeria",
  TS: "Tunisia",
  CG: "Congo",
  CF: "Congo Republic",
  UG: "Uganda",
  TZ: "Tanzania",
  MZ: "Mozambique",
  AO: "Angola",
  WA: "Namibia",
  BC: "Botswana",
  ZI: "Zimbabwe",
  ZA: "Zambia",
  MI: "Malawi",
  MA: "Madagascar",
  MP: "Mauritius",
  CE: "Sri Lanka",
  NP: "Nepal",
  BM: "Myanmar",
  CB: "Cambodia",
  LA: "Laos",
  MG: "Mongolia",
  PP: "Papua New Guinea",
  FJ: "Fiji",
};

const CAMEO_KIND = {
  "01": "diplomacy",
  "02": "diplomacy",
  "03": "cooperation",
  "04": "cooperation",
  "05": "cooperation",
  "06": "cooperation",
  "07": "cooperation",
  "08": "cooperation",
  "09": "diplomacy",
  "10": "conflict",
  "11": "conflict",
  "12": "conflict",
  "13": "conflict",
  "14": "protest",
  "15": "conflict",
  "16": "conflict",
  "17": "conflict",
  "18": "conflict",
  "19": "conflict",
  "20": "conflict",
};

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function titleCaseActor(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bUs\b/g, "US")
    .replace(/\bUk\b/g, "UK")
    .replace(/\bUn\b/g, "UN")
    .replace(/\bEu\b/g, "EU")
    .replace(/\bNato\b/g, "NATO");
}

export function countryName(code) {
  const key = String(code || "").toUpperCase();
  return FIPS[key] || key;
}

function usableHeadline(title) {
  const text = String(title || "").trim();
  if (text.length < 16) return false;
  if (/^article\b/i.test(text)) return false;
  if (/^[a-f0-9 .-]{12,}$/i.test(text)) return false;
  if (/^[.·•]/.test(text)) return false;
  const words = text.split(/\s+/).filter((word) => /[a-z]{3,}/i.test(word) && !/^[a-f0-9-]{8,}$/i.test(word));
  return words.length >= 3;
}

const HEADLINE_SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"]);
const HEADLINE_FIXED = {
  us: "US",
  uk: "UK",
  un: "UN",
  eu: "EU",
  nato: "NATO",
  ai: "AI",
  pm: "PM",
  ceo: "CEO",
  nyc: "NYC",
  la: "LA",
  fbi: "FBI",
  cia: "CIA",
  nhs: "NHS",
  wwii: "WWII",
  ww2: "WWII",
};

function presentHeadline(title) {
  const text = String(title || "")
    .replace(/^[.·•\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  const words = text.split(" ");
  return words
    .map((word, index) => {
      const bare = word.replace(/[^a-z0-9]/gi, "").toLowerCase();
      if (HEADLINE_FIXED[bare]) return word.replace(new RegExp(bare, "i"), HEADLINE_FIXED[bare]);
      if (index > 0 && HEADLINE_SMALL.has(bare)) return word.toLowerCase();
      if (!bare) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

export function headlineFromUrl(url) {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split("/").filter(Boolean);
    const candidates = [...parts].reverse();
    for (const part of candidates) {
      let slug = decodeURIComponent(part).replace(/\.(html?|cms|php|aspx)$/i, "");
      slug = slug
        .replace(/[-_]+/g, " ")
        .replace(/\b[0-9a-f]{8}(?: [0-9a-f]{4}){3} [0-9a-f]{12}\b/gi, " ")
        .replace(/\b\d{5,}\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (!usableHeadline(slug)) continue;
      return presentHeadline(slug);
    }
    return "";
  } catch {
    return "";
  }
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}


const NOISY_URL_RE = /\/(tv|entertainment|celebrity|movies?|music|sports?|football|soccer|basketball|baseball|cricket|tennis|golf|racing|recipes?|cooking|lifestyle|fashion|horoscope|crossword|puzzles?|masterchef|reality-tv)\b/i;
const NOISY_TITLE_RE = /^(actor\s*[↔⇄]|unspecified\b|unknown\b)/i;

export function cleanPlace(place, countryCode = "") {
  const country = countryName(countryCode);
  const raw = String(place || "")
    .replace(/\s*\(general\)\s*/gi, "")
    .replace(/,\s*City of\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const deduped = [];
  for (const part of parts) {
    const low = part.toLowerCase();
    if (deduped.some((existing) => existing.toLowerCase() === low)) continue;
    deduped.push(part);
  }
  if (country && !deduped.some((p) => p.toLowerCase() === country.toLowerCase())) {
    deduped.push(country);
  }
  return deduped.slice(0, 2).join(", ");
}

export function cleanActor(actor) {
  const text = String(actor || "").trim();
  if (!text || /^(actor|unspecified|unknown|media|citizen|people)$/i.test(text)) return "";
  return titleCaseActor(text);
}

export function isNoisyGdeltUrl(url) {
  return NOISY_URL_RE.test(String(url || ""));
}

const SYNTHETIC_ACTION_RE =
  /\b(made a statement|appealed|expressed intent to cooperate|consulted|engaged diplomatically|materially cooperated|provided aid|yielded|investigated|demanded|disapproved|rejected|threatened|protested|showed military force|reduced relations|coerced|assaulted|fought|used mass violence|reported)\b/i;

const GENERIC_ACTOR_RE =
  /^(media|government|police|military|citizen|citizens|people|actor|unspecified|unknown|civilian|civilians|protester|protesters|opposition|rebel|rebels|insurgent|insurgents|terrorist|terrorists|narco terrorist|criminal|criminals|student|students|worker|workers|business|company|journalist|journalists|refugee|refugees|migrant|migrants|security forces?|armed forces?|transport worker|health worker|education|religious|ethnic|party member|gunmen|gunman|militant|militants)$/i;

function actorKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isGenericActor(value) {
  const key = actorKey(value);
  if (!key) return true;
  if (GENERIC_ACTOR_RE.test(key)) return true;
  // GDELT category labels such as "narco terrorist" or "rebel group", not a named person or place.
  return /^(narco |rebel |insurgent |criminal |armed )/.test(key) && key.split(" ").length <= 3;
}

/** Drop synthetic GDELT actor-pair sentences such as "Narco Terrorist & Media fought in Washington". */
export function isNoisyGdeltEvent(eventOrTitle) {
  const event = typeof eventOrTitle === "string" ? { title: eventOrTitle } : eventOrTitle || {};
  const rawTitle = String(event.title || event.headline || "");
  const title = cleanGdeltTitle(rawTitle, event.url || "", event.country || "");
  const actor1 = event.actor1 || event.metrics?.actor1 || "";
  const actor2 = event.actor2 || event.metrics?.actor2 || "";
  const paired = title.match(/^(.+?)\s+(?:and|&|↔|⇄)\s+(.+?)\s+/i);
  const synthetic = SYNTHETIC_ACTION_RE.test(title) || SYNTHETIC_ACTION_RE.test(rawTitle);
  if (!synthetic) return false;
  const left = paired?.[1] || actor1;
  const right = paired?.[2] || actor2;
  if (isGenericActor(left) || isGenericActor(right)) return true;
  if (actor1 && actor2 && isGenericActor(actor1) && isGenericActor(actor2)) return true;
  return false;
}

export function cleanGdeltTitle(title, url = "", countryCode = "") {
  const fromUrl = headlineFromUrl(url);
  if (fromUrl && fromUrl.length >= 20) return fromUrl;
  let text = String(title || "")
    .replace(/\s*\(general\)\s*/gi, "")
    .replace(/\bActor\s*[↔⇄]\s*/gi, "")
    .replace(/\s*[↔⇄]\s*/g, " & ")
    .replace(/,\s*City of\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  // Remove duplicated consecutive place segments like "Belfast, Belfast" or "Tehran, Tehran"
  text = text.replace(/\b([A-Za-z][A-Za-z' -]{2,}),\s*\1\b/gi, "$1");
  // Title-case ALL-CAPS actor words at start of GDELT synthetic sentences
  text = text.replace(/\b([A-Z]{3,})\b/g, (word) => {
    if (["US", "UK", "UN", "EU", "NATO", "FBI", "CIA", "WHO", "IMF", "WTO", "GDP", "AI", "CEO", "PM"].includes(word)) return word;
    return word.charAt(0) + word.slice(1).toLowerCase();
  });
  if (NOISY_TITLE_RE.test(text)) {
    text = text.replace(NOISY_TITLE_RE, "").trim();
  }
  if (!text && countryCode) return `Event in ${countryName(countryCode)}`;
  return text;
}

function headlineTokens(text) {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !HEADLINE_SMALL.has(w)),
  );
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter += 1;
  return inter / (a.size + b.size - inter);
}

export function dedupeGdeltEvents(events) {
  const seenUrl = new Set();
  const keptTokens = [];
  const out = [];
  for (const event of events) {
    if (!event) continue;
    const urlKey = String(event.url || "").split("#")[0].split("?")[0].toLowerCase().trim();
    if (urlKey && seenUrl.has(urlKey)) continue;
    const headline = event.readable?.headline || cleanGdeltTitle(event.title, event.url, event.country);
    const toks = headlineTokens(headline);
    if (toks.size >= 3 && keptTokens.some((prev) => jaccard(prev, toks) >= 0.65)) continue;
    if (urlKey) seenUrl.add(urlKey);
    if (toks.size >= 3) keptTokens.push(toks);
    out.push(event);
  }
  return out;
}


export function readableEvent(event) {
  const actor1 = cleanActor(event.actor1 || "");
  const actor2 = cleanActor(event.actor2 || "");
  const action = event.action || "";
  const country = countryName(event.country);
  const who = [actor1, actor2].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" and ");
  const where = cleanPlace(event.place || "", event.country);
  const sentence = [who || (where ? `Activity in ${where}` : "Reported event"), action, who && where ? `in ${where}` : ""].filter(Boolean).join(" ");
  const articleTitle =
    (event.articles || []).map((article) => presentHeadline(article.title)).find((title) => usableHeadline(title)) ||
    headlineFromUrl(event.url);
  const fallbackTitle = cleanGdeltTitle(event.title, event.url, event.country);
  return {
    headline: articleTitle || fallbackTitle || sentence,
    sentence: sentence || fallbackTitle,
    place: where,
    country,
    who,
    action,
  };
}

async function unzipFirstText(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("not a zip");
  const view = new DataView(buffer);
  const method = view.getUint16(8, true);
  const flags = view.getUint16(6, true);
  let compSize = view.getUint32(18, true);
  const nameLen = view.getUint16(26, true);
  const extraLen = view.getUint16(28, true);
  const start = 30 + nameLen + extraLen;
  if (!compSize || flags & 0x8) {
    const eocd = bytes.lastIndexOf(0x50);
    // Fall back to central directory near the end of the file.
    for (let i = bytes.length - 22; i >= 0; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        const central = view.getUint32(i + 16, true);
        compSize = view.getUint32(central + 20, true);
        break;
      }
    }
    void eocd;
  }
  const slice = buffer.slice(start, start + compSize);
  if (method === 0) return new TextDecoder().decode(slice);
  if (method !== 8) throw new Error(`zip method ${method}`);
  const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(stream).text();
}

async function fetchBuffer(url, timeout = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const response = await fetch(url, { signal: ctrl.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

function stampIso(stamp) {
  const s = String(stamp || "");
  if (!/^\d{14}$/.test(s)) return "";
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}Z`;
}

export function parseExportRows(rows, stamp, limit = 80) {
  const scored = [];
  for (const line of rows) {
    const p = line.split("\t");
    if (p.length < 61) continue;
    const goldstein = num(p[30]) || 0;
    const mentions = num(p[31]) || 0;
    const articles = num(p[33]) || 0;
    const tone = num(p[34]) || 0;
    const actor1 = (p[6] || p[5] || "").trim();
    const actor2 = (p[16] || "").trim();
    const root = String(p[28] || "").slice(0, 2);
    const action = ROOT[root] || "reported";
    const place = (p[52] || p[36] || "").trim();
    const country = (p[53] || p[37] || "").trim();
    const lat = num(p[56]);
    const lon = num(p[57]);
    const url = (p[60] || "").trim();
    if (!/^https?:/i.test(url)) continue;
    if (isNoisyGdeltUrl(url) || isNoisyGdeltEvent({ title: `${actor1}${actor2 ? ` and ${actor2}` : ""} ${action}${place ? ` in ${place}` : ""}`.trim(), actor1, actor2, url, country })) continue;
    const rank = Math.abs(goldstein) * Math.max(mentions, 1) + articles * 0.5 + Math.abs(tone);
    scored.push({
      rank,
      event: {
        id: p[0],
        title: `${actor1}${actor2 ? ` and ${actor2}` : ""} ${action}${place ? ` in ${place}` : ""}`.trim(),
        actor1,
        actor2,
        action,
        place,
        country,
        lat,
        lon,
        url,
        timestamp: stampIso(p[59] || stamp),
        kind: CAMEO_KIND[root] || "other",
        goldstein,
        mentions,
        articlesCount: articles,
        tone,
        eventCode: p[26] || "",
        sourceId: "gdelt_events_15m",
        source: "GDELT",
      },
    });
  }
  scored.sort((a, b) => b.rank - a.rank);
  return scored.slice(0, limit).map((row) => row.event);
}

export function parseMentions(rows) {
  const byEvent = new Map();
  for (const line of rows) {
    const p = line.split("\t");
    if (p.length < 6) continue;
    const id = p[0];
    const url = (p[5] || "").trim();
    if (!id || !/^https?:/i.test(url)) continue;
    if (!byEvent.has(id)) byEvent.set(id, []);
    const list = byEvent.get(id);
    if (list.some((row) => row.url === url)) continue;
    list.push({
      url,
      source: p[4] || hostOf(url),
      title: headlineFromUrl(url) || p[4] || hostOf(url),
    });
  }
  return byEvent;
}

export function normalizeArchiveEvent(row) {
  const title = String(row.title || "");
  const match = title.match(/^(.+?)(?:\s+[↔⇄]\s+(.+?))?\s+(made a statement|appealed|expressed intent to cooperate|consulted(?: \/ met)?|engaged diplomatically|materially cooperated|provided aid|yielded(?: \/ conceded)?|investigated|demanded|disapproved|rejected(?: \/ refused)?|threatened|protested|exhibited military posture|showed military force|reduced relations|coerced|assaulted|fought|used(?: unconventional)? mass violence)(?:\s+in\s+(.+))?$/i);
  const root = String(row.code || "").slice(0, 2);
  return {
    id: String(row.id || ""),
    title,
    actor1: match?.[1] || "",
    actor2: match?.[2] || "",
    action: ROOT[root] || match?.[3] || "",
    place: match?.[4] || "",
    country: row.country || "",
    lat: num(row.lat),
    lon: num(row.lon),
    url: row.url,
    timestamp: row.ts || row.timestamp || "",
    kind: CAMEO_KIND[root] || "other",
    goldstein: num(row.goldstein),
    mentions: num(row.mentions) || 0,
    articlesCount: num(row.articles) || 0,
    tone: num(row.tone),
    eventCode: row.code || "",
    sourceId: "gdelt_events_15m",
    source: "GDELT",
  };
}

export async function loadGdeltWindow(stamp) {
  const exportUrl = `https://data.gdeltproject.org/gdeltv2/${stamp}.export.CSV.zip`;
  const buffer = await fetchBuffer(exportUrl);
  const text = await unzipFirstText(buffer);
  return parseExportRows(text.split(/\r?\n/).filter(Boolean), stamp, 80);
}

export async function loadGdeltMentions(stamp) {
  const url = `https://data.gdeltproject.org/gdeltv2/${stamp}.mentions.CSV.zip`;
  const buffer = await fetchBuffer(url, 30000);
  const text = await unzipFirstText(buffer);
  return parseMentions(text.split(/\r?\n/).filter(Boolean));
}

export function attachArticles(events, mentions) {
  return events.map((event) => {
    const found = (event.id && mentions?.get(String(event.id))) || [];
    const articles = found.length
      ? found
      : event.url
        ? [{ url: event.url, source: hostOf(event.url), title: headlineFromUrl(event.url) || hostOf(event.url) }]
        : [];
    return { ...event, articles, url: articles[0]?.url || event.url };
  });
}
