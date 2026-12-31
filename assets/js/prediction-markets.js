/**
 * Mushroom Prediction Market Correlation Engine (Polymarket + Kalshi)
 * Pure ES module, zero external dependencies, deterministic & WASM-ready JSON contract.
 */

const STOPWORDS = new Set([
  "a","about","above","after","again","against","all","am","an","and","any","are","as","at",
  "be","because","been","before","being","below","between","both","but","by","can","could",
  "did","do","does","doing","down","during","each","few","for","from","further","get","gets",
  "got","had","has","have","having","he","her","here","hers","herself","him","himself","his",
  "how","i","if","in","into","is","it","its","itself","just","let","like","may","me","might",
  "more","most","must","my","myself","new","news","no","nor","not","now","of","off","on",
  "once","only","or","other","our","ours","ourselves","out","over","own","per","really",
  "report","reports","said","same","say","says","see","she","should","show","shows","so",
  "some","such","take","than","that","the","their","theirs","them","themselves","then",
  "there","these","they","this","those","through","to","today","too","under","until","up",
  "us","use","used","using","very","via","want","was","way","we","week","were","what","when",
  "where","which","while","who","whom","why","will","with","within","without","would","year",
  "years","yes","yet","you","your","yours","yourself","yourselves","first","last","next",
  "market","markets","price","prices","update","live","breaking","watch","read","thread",
  "post","video","photo","million","billion","percent","global","world","time","day","days",
  "month","months","data","study","paper","code","open","source","free","best","top","high",
  "low","big","make","made","still","back","even","much","many","well","good","great","help",
  "work","working","company","companies","people","state","states","government","public",
  "national","international","group","system","service","services","platform","network",
  "december","january","february","march","april","june","july","august","september","october","november"
]);

const CONCEPTS = [
  // Macro / Economics
  { id: "fed_rates", label: "Federal Reserve / Rates", category: "Economics", weight: 30,
    patterns: [/\bfederal reserve\b/i, /\bfomc\b/i, /\bjerome powell\b/i, /\bfed chair\b/i, /\brate cut(s)?\b/i, /\brate hike(s)?\b/i, /\binterest rate(s)?\b/i, /\bfed\s+(cut|cuts|hike|hikes|hold|holds|pause|rate|rates|meeting|decision)\b/i, /\bkevin warsh\b/i, /\bkevin hassett\b/i] },
  { id: "inflation_cpi", label: "Inflation / CPI", category: "Economics", weight: 28,
    patterns: [/\binflation\b/i, /\bcpi\b/i, /\bconsumer price index\b/i, /\bpce\b/i] },
  { id: "recession_gdp", label: "Recession / GDP", category: "Economics", weight: 28,
    patterns: [/\brecession\b/i, /\bgdp\b/i, /\bgross domestic product\b/i, /\bstagflation\b/i] },
  { id: "tariffs", label: "Tariffs & Trade", category: "Economics", weight: 28,
    patterns: [/\btariff(s)?\b/i, /\btrade war\b/i, /\bimport dut(y|ies)\b/i] },
  { id: "unemployment", label: "Jobs & Unemployment", category: "Economics", weight: 24,
    patterns: [/\bunemployment rate\b/i, /\bnonfarm payroll(s)?\b/i, /\bjobs report\b/i, /\bjobless claims\b/i] },
  { id: "oil_energy", label: "Crude Oil / Energy", category: "Business & Markets", weight: 26,
    patterns: [/\bcrude oil\b/i, /\bwti\b/i, /\bbrent crude\b/i, /\bopec\b/i, /\boil price(s)?\b/i, /\bbarrel of oil\b/i] },
  { id: "gold", label: "Gold", category: "Business & Markets", weight: 24,
    patterns: [/\bgold price(s)?\b/i, /\bspot gold\b/i, /\bbullion\b/i, /\bgold\s+(hit|reach|above|below|exceed|record|surge|drop)/i] },
  { id: "sp500", label: "S&P 500 / Equities", category: "Business & Markets", weight: 26,
    patterns: [/\bs&p\s*500\b/i, /\bspx\b/i, /\bnasdaq\s*100\b/i, /\bdow jones\b/i] },

  // Crypto
  { id: "bitcoin", label: "Bitcoin (BTC)", category: "Crypto", weight: 32,
    patterns: [/\bbitcoin\b/i, /\bbtc\b/i, /\bsatoshi\b/i] },
  { id: "ethereum", label: "Ethereum (ETH)", category: "Crypto", weight: 30,
    patterns: [/\bethereum\b/i, /\beth\b/i, /\bvitalik\b/i] },
  { id: "solana", label: "Solana (SOL)", category: "Crypto", weight: 30,
    patterns: [/\bsolana\b/i, /\bsol\s+(price|etf|hit|reach|above|below|token|crypto)\b/i] },
  { id: "xrp", label: "XRP / Ripple", category: "Crypto", weight: 30,
    patterns: [/\bxrp\b/i, /\bripple\b/i] },
  { id: "dogecoin", label: "Dogecoin", category: "Crypto", weight: 28,
    patterns: [/\bdogecoin\b/i, /\bdoge\b/i] },
  { id: "hyperliquid", label: "Hyperliquid", category: "Crypto", weight: 32,
    patterns: [/\bhyperliquid\b/i] },
  { id: "coinbase", label: "Coinbase", category: "Crypto", weight: 28,
    patterns: [/\bcoinbase\b/i] },
  { id: "microstrategy", label: "MicroStrategy", category: "Crypto", weight: 28,
    patterns: [/\bmicrostrategy\b/i, /\bmstr\b/i, /\bmichael saylor\b/i] },
  { id: "stablecoin", label: "Stablecoins / Tether", category: "Crypto", weight: 26,
    patterns: [/\bstablecoin(s)?\b/i, /\btether\b/i, /\busdt\b/i, /\busdc\b/i, /\bcircle ipo\b/i] },
  { id: "sbf_ftx", label: "FTX / SBF", category: "Crypto", weight: 30,
    patterns: [/\bsam bankman-fried\b/i, /\bsbf\b/i, /\bftx\b/i] },

  // Tech & AI
  { id: "openai", label: "OpenAI", category: "Tech & AI", weight: 32,
    patterns: [/\bopenai\b/i, /\bchatgpt\b/i, /\bsam altman\b/i, /\bgpt-?5\b/i, /\bgpt-?6\b/i] },
  { id: "anthropic", label: "Anthropic / Claude", category: "Tech & AI", weight: 32,
    patterns: [/\banthropic\b/i, /\bclaude\s*(3|4|5|opus|sonnet|haiku|ai|code|model)?\b/i, /\bdario amodei\b/i] },
  { id: "xai", label: "xAI / Grok", category: "Tech & AI", weight: 32,
    patterns: [/\bxai\b/i, /\bgrok\b/i] },
  { id: "nvidia", label: "Nvidia (NVDA)", category: "Tech & AI", weight: 30,
    patterns: [/\bnvidia\b/i, /\bnvda\b/i, /\bjensen huang\b/i] },
  { id: "apple", label: "Apple (AAPL)", category: "Tech & AI", weight: 26,
    patterns: [/\bapple\b/i, /\baapl\b/i, /\btim cook\b/i] },
  { id: "google", label: "Google / DeepMind", category: "Tech & AI", weight: 26,
    patterns: [/\bgoogle\b/i, /\balphabet\b/i, /\bdeepmind\b/i, /\bgemini\b/i, /\bsundar pichai\b/i] },
  { id: "meta", label: "Meta", category: "Tech & AI", weight: 26,
    patterns: [/\bmeta platforms\b/i, /\bzuckerberg\b/i, /\bmeta\s+(ai|stock|shares|llama|quest|glasses|ceo)\b/i] },
  { id: "microsoft", label: "Microsoft", category: "Tech & AI", weight: 26,
    patterns: [/\bmicrosoft\b/i, /\bmsft\b/i, /\bsatya nadella\b/i] },
  { id: "amazon", label: "Amazon", category: "Tech & AI", weight: 26,
    patterns: [/(?<!(?:of|from|in|across|through) the )\bamazon\b(?!\s+(?:rainforest|river|basin|jungle|region|forest|in brazil)\b)/i, /\bamzn\b/i, /\baws\b/i, /\bjeff bezos\b/i] },
  { id: "tesla", label: "Tesla", category: "Tech & AI", weight: 30,
    patterns: [/\btesla\b/i, /\btsla\b/i, /\brobotaxi\b/i, /\bcybercab\b/i] },
  { id: "spacex", label: "SpaceX", category: "Tech & AI", weight: 32,
    patterns: [/\bspacex\b/i, /\bstarship\b/i, /\bstarlink\b/i, /\bfalcon 9\b/i] },
  { id: "elon_musk", label: "Elon Musk", category: "Tech & AI", weight: 28,
    patterns: [/\belon musk\b/i] },
  { id: "tiktok", label: "TikTok", category: "Tech & AI", weight: 30,
    patterns: [/\btiktok\b/i, /\bbytedance\b/i] },
  { id: "ipo", label: "IPO", category: "Business & Markets", weight: 20,
    patterns: [/\bipo\b/i, /\binitial public offering\b/i, /\bgo public\b/i] },
  { id: "ai_frontier", label: "AI Models / AGI", category: "Tech & AI", weight: 22,
    patterns: [/\bagi\b/i, /\bartificial general intelligence\b/i, /\blmarena\b/i, /\bchatbot arena\b/i, /\bfrontier model\b/i, /\bdeepseek\b/i] },

  // Politics
  { id: "trump", label: "Donald Trump", category: "Politics", weight: 28,
    patterns: [/\btrump\b/i, /\bdonald trump\b/i] },
  { id: "vance", label: "JD Vance", category: "Politics", weight: 28,
    patterns: [/\bjd vance\b/i, /\bj\.d\. vance\b/i] },
  { id: "congress", label: "U.S. Congress / Shutdown", category: "Politics", weight: 24,
    patterns: [/\bgovernment shutdown\b/i, /\bdebt ceiling\b/i, /\bu\.s\. senate\b/i, /\bmidterm(s)?\b/i, /\bhouse speaker\b/i, /\bmike johnson\b/i] },
  { id: "scotus", label: "Supreme Court", category: "Politics", weight: 28,
    patterns: [/\bsupreme court\b/i, /\bscotus\b/i] },
  { id: "fda", label: "FDA", category: "Tech & AI", weight: 26,
    patterns: [/\bfda\b/i, /\bfood and drug administration\b/i] },
  { id: "sec_reg", label: "SEC / Regulatory", category: "Business & Markets", weight: 24,
    patterns: [/\bsec\s+(approv|sue|lawsuit|etf|chair|rule|crypto|filing)/i, /\bsecurities and exchange commission\b/i, /\bcftc\b/i] },

  // Geopolitics
  { id: "ukraine_russia", label: "Ukraine / Russia", category: "Geopolitics", weight: 30,
    patterns: [/\bukraine\b/i, /\brussia\b/i, /\bputin\b/i, /\bzelensky(y)?\b/i, /\bcrimea\b/i, /\bkerch\b/i, /\bdonbas\b/i, /\bkremlin\b/i] },
  { id: "china_taiwan", label: "China / Taiwan", category: "Geopolitics", weight: 28,
    patterns: [/\btaiwan\b/i, /\bxi jinping\b/i, /\bbeijing\b/i, /\bchina\b/i, /\bchinese\b/i, /\btsmc\b/i] },
  { id: "iran", label: "Iran", category: "Geopolitics", weight: 30,
    patterns: [/\biran\b/i, /\biranian\b/i, /\btehran\b/i, /\bkhamenei\b/i, /\birgc\b/i, /\bstrait of hormuz\b/i] },
  { id: "israel_gaza", label: "Israel / Gaza", category: "Geopolitics", weight: 30,
    patterns: [/\bisrael\b/i, /\bgaza\b/i, /\bnetanyahu\b/i, /\bhamas\b/i, /\bhezbollah\b/i, /\blebanon\b/i] },
  { id: "ceasefire", label: "Ceasefire / Conflict", category: "Geopolitics", weight: 22,
    patterns: [/\bceasefire\b/i, /\bpeace deal\b/i, /\bmilitary strike(s)?\b/i, /\bairstrike(s)?\b/i, /\binvasion\b/i] },
  { id: "nato", label: "NATO", category: "Geopolitics", weight: 28,
    patterns: [/\bnato\b/i] },
  { id: "france", label: "France", category: "Geopolitics", weight: 26,
    patterns: [/\bmacron\b/i, /\ble pen\b/i, /\bfrench election\b/i, /\bfrance\b/i] },
  { id: "uk", label: "United Kingdom", category: "Geopolitics", weight: 24,
    patterns: [/\bstarmer\b/i, /\bkeir starmer\b/i, /\bdowning street\b/i, /\bbank of england\b/i, /\buk\b/i, /\bu\.k\.(?!\w)/i, /\bunited kingdom\b/i, /\bbritain\b/i, /\bbritish\b/i] },
  { id: "canada", label: "Canada", category: "Geopolitics", weight: 26,
    patterns: [/\bcanada\b/i, /\bcanadian\b/i, /\bmark carney\b/i, /\bpoilievre\b/i, /\bbank of canada\b/i] },
  { id: "cuba", label: "Cuba", category: "Geopolitics", weight: 28,
    patterns: [/\bcuba\b/i, /\bcuban\b/i, /\bcubans\b/i, /\bhavana\b/i, /\bd[ií]az-?canel\b/i] },
  { id: "venezuela", label: "Venezuela", category: "Geopolitics", weight: 28,
    patterns: [/\bvenezuela\b/i, /\bvenezuelan\b/i, /\bmaduro\b/i, /\bmachado\b/i, /\bdelcy\s+rodr[ií]guez\b/i, /\bcaracas\b/i] },
  { id: "argentina", label: "Argentina", category: "Geopolitics", weight: 28,
    patterns: [/\bargentina\b/i, /\bargentine\b/i, /\bargentinian\b/i, /\bmilei\b/i, /\bbuenos aires\b/i] },
  { id: "syria", label: "Syria", category: "Geopolitics", weight: 28,
    patterns: [/\bsyria\b/i, /\bdamascus\b/i] },
  { id: "japan", label: "Japan / BOJ", category: "Geopolitics", weight: 26,
    patterns: [/\bbank of japan\b/i, /\bboj\b/i, /\byen\b/i, /\bjapanese\b/i, /\bjapan\b/i] },

  // Climate & Earth
  { id: "hurricane", label: "Hurricane / Tropical Storm", category: "Climate & Earth", weight: 28,
    patterns: [/\bhurricane\b/i, /\btropical storm\b/i, /\bcategory [345]\b/i] },
  { id: "earthquake", label: "Earthquake", category: "Climate & Earth", weight: 26,
    patterns: [/\bearthquake\b/i, /\bseismic\b/i, /\bmagnitude\s*[6789]\b/i] },
  { id: "cyber", label: "Cybersecurity / Cyberattack", category: "Tech & AI", weight: 28,
    patterns: [/\bcyber-?attack(s|ed)?\b/i, /\bcybersecurity\b/i, /\bcyber security\b/i, /\bcyber-?incident\b/i, /\bransomware\b/i, /\bcyber\s+(threat(s)?|conflict|power|defen[cs]e|warfare|espionage|crime)\b/i, /\bdata breach\b/i, /\bhack(ed|ers?)\b/i] },
  { id: "space", label: "Space / Spaceflight", category: "Tech & AI", weight: 26,
    patterns: [/\bnasa\b/i, /\bmoon\b/i, /\bmars\b/i, /\blunar\b/i, /\bastronaut(s)?\b/i, /\bblue origin\b/i, /\bspace (station|launch|mission|flight|exploration|telescope)\b/i, /\bartemis\b/i, /\biss\b/i] },

  { id: "climate_temp", label: "Global Temperature / Climate", category: "Climate & Earth", weight: 26,
    patterns: [/\bhottest year\b/i, /\bglobal temperature\b/i, /\bel ni[nñ]o\b/i, /\bla ni[nñ]a\b/i, /\bclimate change\b/i] },
];

const CONCEPT_BY_ID = new Map(CONCEPTS.map((c) => [c.id, c]));

// Subject/entity concepts: a specific country/geopolitical actor or a specific
// company/crypto asset. Generic themes (tariffs, ceasefire, ipo, ai_frontier,
// earthquake, fed_rates, ...) are topics, not entities.
const SUBJECT_ENTITY_CONCEPTS = new Set([
  // Countries / geopolitical actors (ukraine_russia, china_taiwan, israel_gaza are
  // genuinely linked conflict pairs and stay as single subjects).
  "cuba", "venezuela", "argentina", "iran", "syria", "france", "uk", "canada", "japan",
  "ukraine_russia", "china_taiwan", "israel_gaza",
  // Companies / AI labs
  "openai", "anthropic", "xai", "nvidia", "apple", "google", "meta", "microsoft", "amazon",
  "tesla", "spacex", "tiktok",
  // Crypto assets / companies
  "bitcoin", "ethereum", "solana", "xrp", "dogecoin", "coinbase", "microstrategy", "hyperliquid", "sbf_ftx",
]);

// Named people. A person is a subject in their own right (a Trump post should pull
// Trump markets), but a person merely mentioned in a story about a country/company
// ("Trump warns of more strikes in Cuba") must not drag in generic markets about
// that person ("Will Trump bring back manufacturing?").
const SUBJECT_PERSON_CONCEPTS = new Set(["trump", "vance", "elon_musk"]);

// Topic domains. "strict" domains define what a story is about: when the story is
// about cyber, space, an earthquake, a hurricane, climate, tariffs, the Fed, etc.,
// a market must share that domain even if it shares a country/company.
const STRICT_TOPIC_CONCEPTS = new Set([
  "cyber", "space", "earthquake", "hurricane", "climate_temp",
  "fed_rates", "inflation_cpi", "recession_gdp", "tariffs", "unemployment",
  "oil_energy", "gold", "sp500",
]);
// "soft" domains can justify a person-only market for a story that also names an
// entity ("Trump announces new tariffs on China" -> a Trump tariff market).
const SOFT_TOPIC_CONCEPTS = new Set(["ceasefire", "ipo", "ai_frontier", "nato", "stablecoin", "congress", "scotus", "fda", "sec_reg"]);

function pickConcepts(concepts, set) {
  const out = [];
  for (const c of concepts) if (set.has(c) && !out.includes(c)) out.push(c);
  return out;
}
function subjectEntities(concepts) { return pickConcepts(concepts, SUBJECT_ENTITY_CONCEPTS); }

function topicProfile(concepts) {
  return {
    entities: subjectEntities(concepts),
    persons: pickConcepts(concepts, SUBJECT_PERSON_CONCEPTS),
    strict: pickConcepts(concepts, STRICT_TOPIC_CONCEPTS),
    soft: pickConcepts(concepts, SOFT_TOPIC_CONCEPTS),
  };
}

function profileIsEmpty(p) {
  return !p.entities.length && !p.persons.length && !p.strict.length && !p.soft.length;
}

function sharesAny(list, set) {
  for (const x of list) if (set.has(x)) return true;
  return false;
}

// Other places a market can be about that have no concept of their own. If the
// market names one of these and the story never mentions it, the market is about
// somewhere else (e.g. "Earthquake in China" vs a California earthquake market).
const OTHER_PLACE_RE = /\b(california|alaska|hawaii|texas|oklahoma|fiji|turkey|indonesia|papua new guinea|chile|mexico|italy|greece|india|pakistan|brazil|germany|spain|portugal|poland|sweden|norway|serbia|south korea|korea|philippines|colombia|peru|nigeria|kenya|egypt|saudi arabia|australia|new zealand|ireland|scotland|wales)\b/gi;

function marketNamesAbsentPlace(marketText, signalText) {
  const places = String(marketText || "").match(OTHER_PLACE_RE);
  if (!places) return false;
  const sig = String(signalText || "").toLowerCase();
  for (const pl of places) if (!sig.includes(pl.toLowerCase())) return true;
  return false;
}

// Phrases too generic to prove two texts are about the same thing.
const GENERIC_PHRASE_WORDS = new Set([
  "united", "states", "state", "kingdom", "america", "american", "americans", "us", "u.s.", "usa",
  "president", "presidential", "election", "elections", "government", "national", "world", "global",
  "new", "york", "house", "white", "senate", "congress", "court", "supreme", "federal", "reserve",
  "north", "south", "east", "west", "city", "county", "prime", "minister", "party", "of", "the",
]);

function isGenericPhrase(phrase) {
  const words = String(phrase || "").toLowerCase().split(/\s+/).filter(Boolean);
  return words.length === 0 || words.every((w) => GENERIC_PHRASE_WORDS.has(w));
}

// Chart/source boilerplate in summaries ("#2 on Apple top movies US") is not what
// the story is about.
const SUMMARY_BOILERPLATE_RE = /#\d+\s+on Apple top (?:albums|movies|songs|podcasts|tv)[^\u00b7\n]*(?:\u00b7)?/gi;

const DOWNSIDE_QUESTION_RE = /\b(recession|crash|dip to|drop to|fall below|below \$|under \$|shutdown|default|impeach|resign|ousted|out as|leave office|lose|war|invade|invasion|strike|attack|ban|banned|indict|convict|bankrupt|collapse|plunge)\b/i;
const POSITIVE_CATALYST_RE = /\b(approv(?:e|ed|es|al)|pass(?:es|ed)?|surg(?:e|es|ed|ing)|rall(?:y|ies|ied)|soar(?:s|ed|ing)?|jump(?:s|ed|ing)?|breakthrough|record high|all-time high|confirm(?:s|ed)?|launch(?:es|ed)?|deal|agreement|ceasefire|wins?|won|leads?|leading|beats?|raises?|rate cut|cuts? rates?|ipo|filing|military strike(?:s)?|airstrike(?:s)?|attack(?:s|ed)?|escalat(?:e|es|ed|ing)|tariff(?:s)?|sanction(?:s|ed)?|recession|layoffs?|shutdown|indict(?:ed|ment)?)\b/gi;
const NEGATIVE_CATALYST_RE = /\b(reject(?:s|ed)?|block(?:s|ed)?|delay(?:s|ed)?|cancel(?:s|ed|led)?|halt(?:s|ed)?|fail(?:s|ed)?|drop(?:s|ped)?|fall(?:s|ing)?|plung(?:e|es|ed)|slump(?:s|ed)?|crash(?:es|ed)?|den(?:y|ies|ied)|rules? out|unlikely|hold(?:s|ing)? steady|paus(?:e|es|ed)|miss(?:es|ed)?|veto(?:es|ed)?|collaps(?:e|es|ed)|no deal|stalls?|stalled|abandons?|scraps?|withdraws?)\b/gi;
const DOWN_PRICE_RE = /\b(drop(?:s|ped)?|fall(?:s|ing)?|plung(?:e|es|ed)|slump(?:s|ed)?|crash(?:es|ed)?|dip(?:s|ped)?|sell-?off|tumble(?:s|d)?|slide(?:s|d)?|bearish)\b/i;
const UP_PRICE_RE = /\b(surg(?:e|es|ed|ing)|rall(?:y|ies|ied)|soar(?:s|ed|ing)?|jump(?:s|ed|ing)?|record high|all-time high|rebound(?:s|ed)?|bullish|climbs?|gains?)\b/i;

function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

// Memoized by exact input text: market-tension rebuilds re-run concept matching over
// thousands of signals x markets, and the same titles/questions recur every rebuild.
// Callers only read the returned array (wrap it in a Set), so sharing it is safe.
const CONCEPT_CACHE_LIMIT = 20000;
const conceptCache = new Map();

export function extractConcepts(text) {
  if (!text) return [];
  const key = typeof text === "string" ? text : String(text);
  const cached = conceptCache.get(key);
  if (cached) return cached;
  const hits = [];
  for (const c of CONCEPTS) {
    for (const pat of c.patterns) {
      if (pat.test(text)) { hits.push(c.id); break; }
    }
  }
  if (conceptCache.size >= CONCEPT_CACHE_LIMIT) {
    // Drop the oldest quarter (Map preserves insertion order) to keep memory bounded.
    let drop = CONCEPT_CACHE_LIMIT >> 2;
    for (const k of conceptCache.keys()) {
      conceptCache.delete(k);
      if (--drop <= 0) break;
    }
  }
  conceptCache.set(key, hits);
  return hits;
}

export function extractKeyPhrases(text) {
  const phrases = new Set();
  const s = String(text || "");
  const multi = s.match(/\b[A-Z][A-Za-z0-9&'.-]{1,}(?:\s+[A-Z][A-Za-z0-9&'.-]{1,}){1,2}\b/g) || [];
  for (const raw of multi) {
    const cleaned = raw.trim().replace(/^(?:Will|Does|Has|Have|Can|Is|Are|The|By|In|On|At|For|From)\s+/i, "");
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const low = cleaned.toLowerCase();
      if (!parts.every((p) => STOPWORDS.has(p.toLowerCase()))) phrases.add(low);
    }
  }
  const tokens = s.toLowerCase().match(/\b[a-z][a-z0-9-]{4,}\b/g) || [];
  const tokenSet = new Set();
  for (const t of tokens) {
    if (!STOPWORDS.has(t) && !/^\d+$/.test(t)) tokenSet.add(t);
  }
  return { phrases: Array.from(phrases), tokens: Array.from(tokenSet) };
}

function parseOptionalProb(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(clamp(n, 0, 1) * 10000) / 10000;
}

function parseClobTokenId(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.clobTokenId === "string" && raw.clobTokenId.trim()) {
    return raw.clobTokenId.trim();
  }
  let ids = raw.clobTokenIds;
  if (typeof ids === "string") {
    try { ids = JSON.parse(ids); } catch { ids = null; }
  }
  if (Array.isArray(ids) && ids.length > 0 && ids[0] !== null && ids[0] !== undefined) {
    const first = String(ids[0]).trim();
    return first || null;
  }
  return null;
}

// The stream refreshes every five minutes. Quotes expire independently of page reloads.
export const MARKET_MAX_AGE_MS = 15 * 60_000;

export function isLiveOutcome(m, nowMs = Date.now()) {
  if (!m || !["polymarket", "kalshi"].includes(m.venue) || !String(m.id || "").trim()) return false;
  if (!["open", "active"].includes(m.status) || m.closed || m.resolved || m.archived ||
      m.settled || m.settlementTime || m.result || m.acceptingOrders === false || m.active === false) return false;
  const age = nowMs - Date.parse(m.quoteAsOf);
  return Number.isFinite(nowMs) && Date.parse(m.closeTime) > nowMs &&
    age >= 0 && age < MARKET_MAX_AGE_MS && Number.isFinite(m.yesProb) && m.yesProb >= 0 && m.yesProb <= 1;
}

export function polymarketStatus(row) {
  if (row.closed || row.archived || row.resolved || row.umaResolutionStatus === "resolved") return "closed";
  return row.active === true && row.closed === false && row.acceptingOrders === true ? "open" : "unknown";
}

function arrayField(value) {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return []; }
  }
  return Array.isArray(value) ? value : [];
}

export function polymarketYes(row) {
  const names = arrayField(row.outcomes).map(x => String(x).trim().toLowerCase());
  const prices = arrayField(row.outcomePrices);
  if (names.length !== 2 || !names.includes("yes") || !names.includes("no") || prices.length !== 2) return null;
  const idx = names.indexOf("yes");
  const raw = prices[idx];
  if ((typeof raw !== "string" && typeof raw !== "number") || !String(raw).trim()) return null;
  const price = Number(raw);
  if (!Number.isFinite(price) || price < 0 || price > 1) return null;
  return { price, token: arrayField(row.clobTokenIds)[idx] || null, yesFirst: idx === 0 };
}

export function normalizeMarket(raw) {
  if (!raw || (raw.venue !== "polymarket" && raw.venue !== "kalshi")) return null;
  const price = Number(raw.yesProb);
  const yesProb = ["string", "number"].includes(typeof raw.yesProb) && String(raw.yesProb).trim() && price >= 0 && price <= 1 ? price : null;
  if (yesProb === null) return null;
  const noProb = Number.isFinite(Number(raw.noProb)) ? clamp(Number(raw.noProb), 0, 1) : Math.round((1 - yesProb) * 10000) / 10000;
  const change24h = raw.change24h === null || raw.change24h === undefined || raw.change24h === "" || !Number.isFinite(Number(raw.change24h))
    ? null : Math.round(Number(raw.change24h) * 10) / 10;
  const change1h = raw.change1h !== null && raw.change1h !== undefined && raw.change1h !== "" && Number.isFinite(Number(raw.change1h))
    ? Math.round(Number(raw.change1h) * 10) / 10
    : (raw.oneHourPriceChange !== null && raw.oneHourPriceChange !== undefined && raw.oneHourPriceChange !== "" && Number.isFinite(Number(raw.oneHourPriceChange))
      ? Math.round(Number(raw.oneHourPriceChange) * 1000) / 10
      : null);
  const bestBid = parseOptionalProb(raw.bestBid);
  const bestAsk = parseOptionalProb(raw.bestAsk);
  let spread = null;
  if (raw.spread !== null && raw.spread !== undefined && raw.spread !== "" && Number.isFinite(Number(raw.spread)) && Number(raw.spread) >= 0) {
    spread = Math.round(Number(raw.spread) * 10000) / 10000;
  } else if (bestBid !== null && bestAsk !== null && bestAsk >= bestBid) {
    spread = Math.round((bestAsk - bestBid) * 10000) / 10000;
  }
  const clobTokenId = parseClobTokenId(raw);
  return {
    venue: raw.venue,
    id: String(raw.id || raw.ticker || ""),
    ticker: String(raw.ticker || raw.id || ""),
    question: String(raw.question || raw.eventTitle || "").trim(),
    eventTitle: String(raw.eventTitle || raw.question || "").trim(),
    yesProb: Math.round(yesProb * 10000) / 10000,
    noProb: Math.round(noProb * 10000) / 10000,
    change24h,
    change1h,
    bestBid,
    bestAsk,
    spread,
    clobTokenId,
    volume24h: Math.max(0, Number(raw.volume24h) || 0),
    totalVolume: Math.max(0, Number(raw.totalVolume) || 0),
    liquidity: Math.max(0, Number(raw.liquidity) || 0),
    closeTime: raw.closeTime || null,
    status: raw.closed || raw.resolved || raw.archived || raw.settled || raw.result ||
      raw.acceptingOrders === false || raw.active === false ? "closed" : raw.status || "unknown",
    settlementTime: raw.settlementTime || null,
    quoteAsOf: raw.quoteAsOf || null,
    quoteType: raw.quoteType || "unknown",
    quoteSource: raw.quoteSource || "snapshot",
    linkScope: raw.linkScope || "event",
    url: String(raw.url || ""),
    category: String(raw.category || "General"),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    entities: Array.isArray(raw.entities) ? raw.entities.map(String) : [],
  };
}

export function buildMarketIndex(rawMarkets) {
  const markets = [];
  const byConcept = new Map();
  const byPhrase = new Map();
  for (const r of rawMarkets || []) {
    const m = normalizeMarket(r);
    if (!m || !m.question) continue;
    const text = m.question + " " + m.eventTitle + " " + m.tags.join(" ");
    const concepts = extractConcepts(text);
    const questionProfile = topicProfile(extractConcepts(m.question + " " + m.eventTitle));
    const fullProfile = topicProfile(concepts);
    // Venue tags are noisy (the "US strike on Cuba" market is tagged "Venezuela"), so the
    // question/event text decides the market's entities whenever it names one.
    const marketProfile = {
      entities: questionProfile.entities.length ? questionProfile.entities : fullProfile.entities,
      persons: questionProfile.persons.length ? questionProfile.persons : fullProfile.persons,
      strict: questionProfile.strict.length ? questionProfile.strict : fullProfile.strict,
      soft: questionProfile.soft.length ? questionProfile.soft : fullProfile.soft,
    };
    const kp = extractKeyPhrases(m.question + " " + m.eventTitle);
    const entry = {
      market: m,
      concepts,
      conceptSet: new Set(concepts),
      marketProfile,
      phrases: kp.phrases,
      phraseSet: new Set(kp.phrases),
      tokenSet: new Set(kp.tokens),
      isSports: m.category === "Sports" || /\b(vs\.?|nfl|nba|mlb|nhl|cfb|ufc|epl|ucl|soccer|tennis|super bowl|world series)\b/i.test(text),
      isDownside: DOWNSIDE_QUESTION_RE.test(m.question),
      liquidityBonus: Math.min(10, Math.log10(Math.max(10, m.volume24h + m.liquidity * 0.5 + m.totalVolume * 0.05)) * 1.6),
    };
    const idx = markets.length;
    markets.push(entry);
    for (const cid of concepts) {
      if (!byConcept.has(cid)) byConcept.set(cid, []);
      byConcept.get(cid).push(idx);
    }
    for (const ph of kp.phrases) {
      if (!byPhrase.has(ph)) byPhrase.set(ph, []);
      byPhrase.get(ph).push(idx);
    }
  }
  return { markets, byConcept, byPhrase };
}

function mapSignalCategory(signal) {
  const raw = ((signal && signal.category) || "") + " " + ((signal && signal.categoryId) || "") + " " + ((signal && signal.source) || "") + " " + ((signal && signal.sourceId) || "");
  const low = raw.toLowerCase();
  if (/\b(crypto|bitcoin|market|finance|econom|business|stock|bloomberg|wsj|ft|cnbc|sec)\b/.test(low)) return "finance";
  if (/\b(tech|ai|github|hacker|arxiv|science|space|cyber|security|dev)\b/.test(low)) return "tech";
  if (/\b(world|earth|geopolit|gdelt|news|polit|gov|usgs|weather|climate)\b/.test(low)) return "world";
  if (/\b(job|career|hiring)\b/.test(low)) return "jobs";
  return "general";
}

export function analyzeCorrelation(signal, market, matchedTerms, correlationScore) {
  const title = String((signal && signal.title) || "");
  const summary = String((signal && (signal.summary || signal.soundByte)) || "");
  const text = title + " " + summary;
  const yesPct = Math.round(market.yesProb * 100);
  const delta = market.change24h;
  const isDownside = DOWNSIDE_QUESTION_RE.test(market.question);

  let yesLean = 0;
  const posMatches = text.match(POSITIVE_CATALYST_RE) || [];
  const negMatches = text.match(NEGATIVE_CATALYST_RE) || [];
  if (isDownside) {
    if (DOWN_PRICE_RE.test(text) || /\b(recession|layoffs?|shutdown|strike|attack|escalat|tariff|indict|default|warn|crisis)\b/i.test(text)) yesLean += 1;
    if (UP_PRICE_RE.test(text) || /\b(avoid|avert|ceasefire|deal|rebound|strong growth|no recession|rules? out)\b/i.test(text)) yesLean -= 1;
  } else {
    yesLean = Math.sign(posMatches.length - negMatches.length);
    if (UP_PRICE_RE.test(title) && !DOWN_PRICE_RE.test(title)) yesLean = Math.max(yesLean, 1);
    if (DOWN_PRICE_RE.test(title) && !UP_PRICE_RE.test(title)) yesLean = Math.min(yesLean, -1);
  }

  const termStr = (matchedTerms || []).slice(0, 2).join(" / ") || market.category;
  const deltaStr = delta !== null && Math.abs(delta) >= 0.5 ? " (" + (delta > 0 ? "+" : "") + delta.toFixed(1) + "¢ 24h)" : "";

  if (yesLean > 0 && (market.yesProb <= 0.42 || (delta !== null && delta <= -2.5))) {
    return {
      alignment: "Divergent",
      direction: "yes-leaning",
      rationale: "Headline leans YES on " + termStr + " while market prices only " + yesPct + "% YES" + deltaStr + " — potential mispricing or early catalyst.",
    };
  }
  if (yesLean < 0 && (market.yesProb >= 0.58 || (delta !== null && delta >= 2.5))) {
    return {
      alignment: "Divergent",
      direction: "no-leaning",
      rationale: "Headline leans against " + termStr + " while market remains elevated at " + yesPct + "% YES" + deltaStr + " — watch for odds pullback.",
    };
  }
  if (market.yesProb >= 0.85 || market.yesProb <= 0.15) {
    const side = market.yesProb >= 0.85 ? yesPct + "% YES" : (100 - yesPct) + "% NO";
    return {
      alignment: "Priced In",
      direction: yesLean > 0 ? "yes-leaning" : yesLean < 0 ? "no-leaning" : "neutral",
      rationale: "Market is already high-conviction at " + side + deltaStr + "; coverage around " + termStr + " mostly reflects consensus.",
    };
  }
  if ((yesLean > 0 && (market.yesProb >= 0.55 || (delta !== null && delta >= 1.5))) ||
      (yesLean < 0 && (market.yesProb <= 0.45 || (delta !== null && delta <= -1.5)))) {
    const side = yesLean > 0 ? yesPct + "% YES" : (100 - yesPct) + "% NO";
    return {
      alignment: "Confirming",
      direction: yesLean > 0 ? "yes-leaning" : "no-leaning",
      rationale: "Signal reinforces the " + side + " market lean" + deltaStr + " on " + termStr + ".",
    };
  }
  if (market.yesProb >= 0.30 && market.yesProb <= 0.70) {
    return {
      alignment: "Catalyst",
      direction: yesLean > 0 ? "yes-leaning" : yesLean < 0 ? "no-leaning" : "neutral",
      rationale: "Fresh " + termStr + " signal hitting a contested " + yesPct + "% YES market" + deltaStr + " — key catalyst for odds break.",
    };
  }
  return {
    alignment: "Confirming",
    direction: "neutral",
    rationale: "Relevant " + termStr + " signal tracking a " + yesPct + "% YES market" + deltaStr + ".",
  };
}

function parseNormalizedNumber(raw) {
  const s = String(raw || "").toLowerCase().replace(/[$,%\s]/g, "").replace(/,/g, "");
  const m = s.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!m) return null;
  let val = Number(m[1]);
  if (!Number.isFinite(val)) return null;
  if (m[2] === "k") val *= 1e3;
  else if (m[2] === "m") val *= 1e6;
  else if (m[2] === "b") val *= 1e9;
  return val;
}

function extractQuestionThresholds(question) {
  const matches = String(question || "").match(/\$?\d+(?:[.,]\d+)?(?:\s?[kmb]|%)?/gi) || [];
  const years = new Set();
  const nums = new Set();
  for (const raw of matches) {
    const val = parseNormalizedNumber(raw);
    if (val === null) continue;
    if (/^\d{4}$/.test(raw.trim()) && val >= 2020 && val <= 2040) {
      years.add(val);
    } else {
      nums.add(val);
    }
  }
  return { years, nums };
}

const SHARED_PROPER_NOUNS = new Set([
  "will", "would", "could", "should", "does", "did", "has", "have", "are", "is",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "president", "federal", "reserve", "fomc", "united", "states", "congress", "senate", "house",
  "supreme", "court", "central", "bank", "european", "trump", "donald", "biden", "joe",
  "bitcoin", "btc", "ethereum", "eth", "solana", "sol", "openai", "anthropic", "nvidia", "apple", "google", "meta", "tesla", "spacex",
  "russia", "russian", "ukraine", "ukrainian", "china", "chinese", "israel", "israeli", "iran", "iranian", "japan", "japanese", "taiwan", "gaza", "nato",
  "us", "u.s", "uk", "eu", "gdp", "cpi", "pce", "sec", "etf", "ipo", "ai", "bps", "yes", "no", "q1", "q2", "q3", "q4",
]);

function extractDistinctiveProperNouns(question) {
  const words = String(question || "").replace(/[?"'()[\],.:;]/g, " ").split(/\s+/).filter(Boolean);
  const targets = new Set();
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (/^[A-Z][a-z]{2,}$/.test(w)) {
      const low = w.toLowerCase();
      if (!SHARED_PROPER_NOUNS.has(low)) targets.add(low);
    }
  }
  return targets;
}

export function computeCrossVenueSpread(polyMatch, kalshiMatch) {
  if (!polyMatch || !kalshiMatch) return null;
  const pm = polyMatch.market;
  const km = kalshiMatch.market;

  const pConcepts = new Set(extractConcepts(pm.question + " " + pm.eventTitle));
  const kConcepts = new Set(extractConcepts(km.question + " " + km.eventTitle));
  let sharedConcepts = 0;
  for (const c of pConcepts) if (kConcepts.has(c)) sharedConcepts++;
  if (sharedConcepts < 1) return null;

  const samePolarity = DOWNSIDE_QUESTION_RE.test(pm.question) === DOWNSIDE_QUESTION_RE.test(km.question);
  if (!samePolarity) return null;

  const sameCategory =
    pm.category === km.category ||
    (["Politics", "Geopolitics", "Economics"].includes(pm.category) &&
      ["Politics", "Geopolitics", "Economics"].includes(km.category));
  if (!sameCategory) return null;

  // Strict threshold & year guard: if one question specifies a numeric threshold (e.g. "50 or more people")
  // and the other does not (e.g. "Jensen Huang"), or their numeric thresholds/years disagree, do NOT compute a spread.
  const pT = extractQuestionThresholds(pm.question);
  const kT = extractQuestionThresholds(km.question);
  if ((pT.nums.size > 0) !== (kT.nums.size > 0)) return null;
  if (pT.nums.size > 0 && kT.nums.size > 0) {
    let anySharedNum = false;
    for (const n of pT.nums) if (kT.nums.has(n)) anySharedNum = true;
    if (!anySharedNum) return null;
  }
  if (pT.years.size > 0 && kT.years.size > 0) {
    let anySharedYear = false;
    for (const y of pT.years) if (kT.years.has(y)) anySharedYear = true;
    if (!anySharedYear) return null;
  }

  // Strict named-target guard: any distinctive person/entity target named in one question
  // must also appear in the other question (blocks "pardon 50+ people" vs "pardon Jensen Huang").
  const pTargets = extractDistinctiveProperNouns(pm.question);
  const kTargets = extractDistinctiveProperNouns(km.question);
  const pLow = String(pm.question || "").toLowerCase();
  const kLow = String(km.question || "").toLowerCase();
  for (const t of pTargets) {
    if (!kLow.includes(t)) return null;
  }
  for (const t of kTargets) {
    if (!pLow.includes(t)) return null;
  }

  // High content-token Jaccard overlap on non-generic question terms (>= 0.45)
  const pToks = new Set(extractKeyPhrases(pm.question).tokens);
  const kToks = new Set(extractKeyPhrases(km.question).tokens);
  const genericQ = new Set([
    "before", "after", "which", "country", "company", "president", "united", "states",
    "would", "could", "should", "first", "during", "between", "against", "another",
    "above", "below", "people", "more", "less", "least", "most", "under", "over",
    "2024", "2025", "2026", "2027", "2028", "2029", "2030",
    "bitcoin", "trump", "russia", "china", "ukraine", "israel", "openai", "donald",
  ]);
  const pContent = Array.from(pToks).filter((t) => !genericQ.has(t));
  const kContent = Array.from(kToks).filter((t) => !genericQ.has(t));
  const kContentSet = new Set(kContent);
  let sharedContent = 0;
  for (const t of pContent) if (kContentSet.has(t)) sharedContent++;
  const unionSize = new Set([...pContent, ...kContent]).size || 1;
  const jaccard = sharedContent / unionSize;

  const comparable = jaccard >= 0.45 && (sharedContent >= 2 || jaccard >= 0.6);
  if (!comparable) return null;

  const polyProb = pm.yesProb;
  const kalshiProb = km.yesProb;
  const spreadPts = Math.round(Math.abs(polyProb - kalshiProb) * 1000) / 10;
  const consensusProb = Math.round(((polyProb + kalshiProb) / 2) * 10000) / 10000;
  const widerVenue = polyProb > kalshiProb ? "polymarket" : kalshiProb > polyProb ? "kalshi" : "even";
  const spreadStr = spreadPts.toFixed(spreadPts % 1 === 0 ? 0 : 1);
  return {
    comparable: true,
    polyProb,
    kalshiProb,
    spreadPts,
    consensusProb,
    widerVenue,
    summary: "Poly " + Math.round(polyProb * 100) + "% vs Kalshi " + Math.round(kalshiProb * 100) + "% · " + spreadStr + "¢ spread",
  };
}

export function matchMarketsForSignal(signal, marketIndex, opts = {}) {
  if (!signal || !marketIndex || !Array.isArray(marketIndex.markets)) return null;
  const minScore = opts.minScore !== undefined ? opts.minScore : 48;
  const maxPerVenue = opts.maxPerVenue !== undefined ? opts.maxPerVenue : 1;
  const maxTotal = opts.maxTotal !== undefined ? opts.maxTotal : 3;
  const title = String(signal.title || "").trim();
  const summary = String(signal.summary || signal.soundByte || "").replace(SUMMARY_BOILERPLATE_RE, " ").trim();
  if (!title) return null;
  if (mapSignalCategory(signal) === "jobs") return null;

  const titleConcepts = extractConcepts(title);
  const summaryConcepts = extractConcepts(summary);
  const sigConceptSet = new Set([...titleConcepts, ...summaryConcepts]);
  const titleConceptSet = new Set(titleConcepts);
  // What the story is about: the headline decides whenever it names any subject or
  // topic; the summary only fills in when the headline names none.
  const titleProfile = topicProfile(titleConcepts);
  const sigProfile = profileIsEmpty(titleProfile) ? topicProfile(Array.from(sigConceptSet)) : titleProfile;
  const sigEntitySet = new Set(sigProfile.entities);
  const sigPersonSet = new Set(sigProfile.persons);
  const sigStrictSet = new Set(sigProfile.strict);
  const sigTopicSet = new Set([...sigProfile.strict, ...sigProfile.soft]);
  const sigSubjectSet = new Set([...sigProfile.entities, ...sigProfile.persons, ...sigProfile.strict, ...sigProfile.soft]);
  const tkp = extractKeyPhrases(title);
  const skp = extractKeyPhrases(summary);
  const sigPhraseSet = new Set([...tkp.phrases, ...skp.phrases]);
  const sigTokenSet = new Set([...tkp.tokens, ...skp.tokens]);
  if (sigConceptSet.size === 0 && sigPhraseSet.size === 0) return null;

  const candidateIdx = new Set();
  for (const cid of sigConceptSet) {
    const list = marketIndex.byConcept.get(cid);
    if (list) for (const idx of list) candidateIdx.add(idx);
  }
  for (const ph of sigPhraseSet) {
    const list = marketIndex.byPhrase.get(ph);
    if (list) for (const idx of list) candidateIdx.add(idx);
  }
  if (candidateIdx.size === 0) return null;

  const nowMs = opts.nowMs ?? Date.now();
  const scored = [];
  for (const idx of candidateIdx) {
    const entry = marketIndex.markets[idx];
    const m = entry.market;
    if (!isLiveOutcome(m, nowMs)) continue;
    const mp = entry.marketProfile || topicProfile(entry.concepts || []);
    if (entry.isSports) {
      let hasTitlePhrase = false;
      for (const ph of tkp.phrases) { if (entry.phraseSet.has(ph)) { hasTitlePhrase = true; break; } }
      if (!hasTitlePhrase) continue;
    }
    let score = 0;
    const matchedTerms = [];
    let conceptHits = 0;
    let titleConceptHits = 0;
    for (const cid of entry.concepts) {
      if (sigConceptSet.has(cid)) {
        const c = CONCEPT_BY_ID.get(cid);
        const inTitle = titleConceptSet.has(cid);
        score += ((c && c.weight) || 24) * (inTitle ? 1.15 : 0.72);
        conceptHits++;
        if (inTitle) titleConceptHits++;
        if (c && c.label) matchedTerms.push(c.label);
      }
    }
    let phraseHits = 0;
    for (const ph of entry.phrases) {
      if (sigPhraseSet.has(ph)) {
        score += tkp.phrases.includes(ph) ? 30 : 20;
        phraseHits++;
        const pretty = ph.replace(/\b\w/g, (ch) => ch.toUpperCase());
        if (!matchedTerms.some((t) => t.toLowerCase().includes(ph))) matchedTerms.push(pretty);
      }
    }
    let tokenHits = 0;
    let relevanceTokenHits = 0;
    const matchedTokens = [];
    // Words that merely restate a shared concept (e.g. "federal"/"reserve" for the
    // Fed concept) add no relevance beyond that concept, so they don't count as
    // extra token overlap. Otherwise a loosely related "Federal Reserve Bank of
    // Atlanta president" market outranks actual Fed rate-decision markets.
    const sharedConceptWords = new Set();
    for (const cid of entry.concepts) {
      if (!sigConceptSet.has(cid)) continue;
      const c = CONCEPT_BY_ID.get(cid);
      for (const w of String((c && c.label) || "").toLowerCase().split(/[^a-z0-9]+/)) if (w.length >= 3) sharedConceptWords.add(w);
      sharedConceptWords.add(cid);
    }
    for (const tok of entry.tokenSet) {
      if (sigTokenSet.has(tok)) {
        matchedTokens.push(tok);
        tokenHits++;
        if (!sharedConceptWords.has(tok)) relevanceTokenHits++;
      }
    }
    score += Math.min(26, relevanceTokenHits * 7);

    // ---- Universal subject/topic gate -------------------------------------
    // A post about X only pulls markets about X.
    {
      const sharedPhrases = entry.phrases.filter((ph) => sigPhraseSet.has(ph));
      const titleDistinctivePhrase = sharedPhrases.some((ph) => tkp.phrases.includes(ph) && !isGenericPhrase(ph));
      const sharedConcept = conceptHits > 0;
      const marketHasSubject = mp.entities.length || mp.persons.length || mp.strict.length || mp.soft.length;

      // 1. Market about a specific entity: the story must be about that entity.
      if (mp.entities.length && !sharesAny(mp.entities, sigEntitySet)) continue;

      // 2. Story about a strict topic (cyber, space, quake, tariffs, Fed, ...):
      //    the market must be about that topic too.
      if (sigProfile.strict.length && !sharesAny(mp.strict, sigStrictSet)) continue;

      // 2b. Market about a strict topic (e.g. a Japan earthquake market): the story
      //     must be about that topic too.
      if (mp.strict.length && !sharesAny(mp.strict, sigStrictSet)) continue;

      // 3. Market names another place the story never mentions.
      if (marketNamesAbsentPlace(m.question + " " + m.eventTitle, title + " " + summary)) continue;

      if (sigProfile.entities.length) {
        if (!mp.entities.length) {
          if (mp.persons.length) {
            // 4. Person-only market for a story about an entity: only when the
            //    person is a headline subject AND the market shares a topic.
            const personShared = sharesAny(mp.persons, sigPersonSet);
            const topicShared = sharesAny(mp.strict, sigTopicSet) || sharesAny(mp.soft, sigTopicSet);
            if (!(personShared && topicShared)) continue;
          } else if (mp.strict.length || mp.soft.length) {
            // 5. Topic-only market: must share the story's topic.
            if (!(sharesAny(mp.strict, sigTopicSet) || sharesAny(mp.soft, sigTopicSet))) continue;
          } else if (!titleDistinctivePhrase) {
            // 6. Market with no recognizable subject: only a distinctive headline
            //    phrase (e.g. the same named event) can justify it.
            continue;
          }
        }
      } else if (sigProfile.persons.length) {
        // 7. Story about a person: market must be about that person, unless a
        //    distinctive headline phrase ties them together.
        if (mp.persons.length) {
          if (!sharesAny(mp.persons, sigPersonSet) && !titleDistinctivePhrase) continue;
        } else if (!mp.entities.length && !titleDistinctivePhrase && !(sharesAny(mp.strict, sigTopicSet) || sharesAny(mp.soft, sigTopicSet))) {
          continue;
        }
      } else if (!sharedConcept) {
        // 8. Phrase/token-only fallback: generic phrases ("United States") never
        //    justify a match on their own.
        if (!sharedPhrases.some((ph) => !isGenericPhrase(ph))) continue;
        if (!marketHasSubject && !titleDistinctivePhrase && !sharedPhrases.some((ph) => !isGenericPhrase(ph))) continue;
      }
    }
    // ----------------------------------------------------------------------

    // A shared strict topic (cyber, tariffs, Fed, earthquake, ...) is itself specific:
    // "cyber-attack" vs "cyberattack" share the topic even when tokens differ.
    const sharedStrictTopic = mp.strict.some((c) => sigStrictSet.has(c));
    if (sharedStrictTopic && titleConceptHits >= 1) score += 10;
    const isSpecific = sharedStrictTopic || conceptHits >= 2 || (titleConceptHits >= 1 && (tokenHits >= 1 || phraseHits >= 1)) || (phraseHits >= 1 && tokenHits >= 1);
    if (!isSpecific) continue;
    const qLow = m.question.toLowerCase();
    const sigLow = (title + " " + summary).toLowerCase();
    if (/\b(humans to the moon|visit mars|moon landing|mars landing)\b/.test(qLow) && !/\b(moon|mars|nasa|spacex|starship|astronaut|lunar)\b/.test(sigLow)) continue;
    if (/\b(supreme court|speaker of the house|u\.s\. senate|congress)\b/.test(qLow) && /\b(india|pune|delhi|mumbai|nigeria|pakistan|kenya|brazil|ukrainian parliament)\b/.test(sigLow)) continue;
    if (/\b(bond girl|james bond|avengers|loki|oscar|grammy|eurovision)\b/.test(qLow) && !/\b(bond|movie|film|avengers|oscar|grammy|box office|hollywood)\b/.test(sigLow)) continue;
    if (/\b(resign|resignation|out as|leave office|impeach|ousted)\b/.test(qLow) && !/\b(resign|resignation|fired|fires|oust|impeach|step down|leave office|removal|removed|successor|replace)\b/.test(sigLow)) {
      score -= 14;
    }
    const relevanceScore = score;
    score += entry.liquidityBonus;
    if (m.yesProb >= 0.05 && m.yesProb <= 0.95) score += 6;
    else if (m.yesProb <= 0.015 || m.yesProb >= 0.985) score -= 12;
    const correlationScore = clamp(Math.round(score), 0, 99);
    if (correlationScore < minScore) continue;
    for (const t of matchedTokens) {
      if (matchedTerms.length >= 4) break;
      if (!matchedTerms.some((mt) => mt.toLowerCase().includes(t))) matchedTerms.push(t);
    }
    const strength = correlationScore >= 72 ? "High" : "Medium";
    const analysis = analyzeCorrelation(signal, m, matchedTerms, correlationScore);
    scored.push({
      venue: m.venue,
      market: m,
      correlationScore,
      strength,
      matchedTerms: matchedTerms.slice(0, 4),
      alignment: analysis.alignment,
      direction: analysis.direction,
      rationale: analysis.rationale,
      // Relevance to the story is the primary key; volume/liquidity only breaks ties.
      _relevance: Math.round(relevanceScore * 100) / 100,
      _liquidity: Math.log10(Math.max(10, m.volume24h + m.liquidity)),
    });
  }
  if (scored.length === 0) return null;
  const byRelevance = (a, b) => (b._relevance - a._relevance) || (b._liquidity - a._liquidity) || (b.market.volume24h - a.market.volume24h) || a.market.id.localeCompare(b.market.id);
  scored.sort(byRelevance);

  const polyMatches = [];
  const kalshiMatches = [];
  const seenEvents = new Set();
  for (const item of scored) {
    const evKey = item.venue + "::" + item.market.eventTitle.toLowerCase();
    if (seenEvents.has(evKey)) continue;
    if (item.venue === "polymarket" && polyMatches.length < maxPerVenue) {
      seenEvents.add(evKey);
      const { _rankKey, ...clean } = item;
      polyMatches.push(clean);
    } else if (item.venue === "kalshi" && kalshiMatches.length < maxPerVenue) {
      seenEvents.add(evKey);
      const { _rankKey, ...clean } = item;
      kalshiMatches.push(clean);
    }
    if (polyMatches.length >= maxPerVenue && kalshiMatches.length >= maxPerVenue) break;
  }
  const matches = [...polyMatches, ...kalshiMatches].sort((a, b) => (b._relevance - a._relevance) || (b._liquidity - a._liquidity) || a.venue.localeCompare(b.venue)).slice(0, maxTotal)
    .map(({ _relevance, _liquidity, ...clean }) => clean);
  if (matches.length === 0) return null;
  const topPoly = polyMatches[0] || null;
  const topKalshi = kalshiMatches[0] || null;
  const crossVenue = topPoly && topKalshi ? computeCrossVenueSpread(topPoly, topKalshi) : null;
  return {
    signalId: signal.id || null,
    venuesMatched: [topPoly ? "polymarket" : null, topKalshi ? "kalshi" : null].filter(Boolean),
    topScore: matches[0].correlationScore,
    matches,
    polymarket: topPoly,
    kalshi: topKalshi,
    crossVenue,
  };
}

export function matchSignalsBatch(signals, marketIndex, opts = {}) {
  const results = new Map();
  let bothCount = 0;
  let polyOnlyCount = 0;
  let kalshiOnlyCount = 0;
  let comparableSpreadCount = 0;
  for (const sig of signals || []) {
    const res = matchMarketsForSignal(sig, marketIndex, opts);
    if (!res) continue;
    results.set(sig.id || sig.title, res);
    const hasPoly = Boolean(res.polymarket);
    const hasKalshi = Boolean(res.kalshi);
    if (hasPoly && hasKalshi) {
      bothCount++;
      if (res.crossVenue && res.crossVenue.comparable) comparableSpreadCount++;
    } else if (hasPoly) {
      polyOnlyCount++;
    } else if (hasKalshi) {
      kalshiOnlyCount++;
    }
  }
  return {
    totalSignals: (signals || []).length,
    matchedCount: results.size,
    bothCount,
    polyOnlyCount,
    kalshiOnlyCount,
    comparableSpreadCount,
    results,
  };
}


/**
 * Non-blocking browser CORS refresh for Polymarket Gamma API odds.
 * Merges fresh YES/NO probabilities, 24h deltas, volume, and liquidity into an existing
 * marketIndex in place without blocking initial render. Silently no-ops if offline/rate-limited.
 */
export async function refreshPolymarketLive(marketIndex, opts = {}) {
  if (!marketIndex || !Array.isArray(marketIndex.markets)) {
    return { updatedCount: 0, skipped: true };
  }
  const fetchImpl = opts.fetch || (typeof fetch === "function" ? fetch : null);
  if (!fetchImpl) return { updatedCount: 0, skipped: true };

  // The response only covers a subset. An omitted contract cannot inherit a live status.
  for (const { market } of marketIndex.markets) {
    if (market?.venue === "polymarket") market.status = "unknown";
  }
  const limit = opts.limit || 100;
  const timeoutMs = opts.timeoutMs || 6000;
  const url =
    "https://gamma-api.polymarket.com/markets?active=true&closed=false&limit=" +
    encodeURIComponent(String(limit)) +
    "&order=volume24hr&ascending=false";

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: controller ? controller.signal : undefined,
    });
    if (!res || !res.ok) {
      return {
        updatedCount: 0,
        status: res ? res.status : 0,
        retryAfter: res && res.headers && typeof res.headers.get === "function" ? res.headers.get("retry-after") : null,
      };
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) return { updatedCount: 0 };

    const byKey = new Map();
    for (const entry of marketIndex.markets) {
      const m = entry && entry.market ? entry.market : entry;
      if (!m || m.venue !== "polymarket") continue;
      if (m.id) byKey.set(String(m.id), m);

    }

    let updatedCount = 0;
    for (const r of rows) {
      if (!r || typeof r !== "object") continue;
      const target = byKey.get(String(r.id || ""));
      if (!target) continue;
      const quote = polymarketYes(r);
      if (!quote) continue;
      const yp = quote.price;
      Object.assign(target, {
        status: polymarketStatus(r), closeTime: r.endDate || null, settlementTime: r.closedTime || null,
        quoteAsOf: r.updatedAt || null, quoteSource: "Gamma", quoteType: "outcome price",
        change24h: null, change1h: null, bestBid: null, bestAsk: null, spread: null,
        volume24h: 0, liquidity: 0, totalVolume: Math.max(0, Number(r.volumeNum) || 0),
        clobTokenId: quote.token,
      });
      target.yesProb = Math.round(clamp(yp, 0, 1) * 10000) / 10000;
      target.noProb = Math.round(clamp(1 - target.yesProb, 0, 1) * 10000) / 10000;
      if (quote.yesFirst && r.oneDayPriceChange !== undefined && r.oneDayPriceChange !== null && r.oneDayPriceChange !== "" && Number.isFinite(Number(r.oneDayPriceChange))) {
        target.change24h = Math.round(Number(r.oneDayPriceChange) * 1000) / 10;
      }
      if (quote.yesFirst && r.oneHourPriceChange !== undefined && r.oneHourPriceChange !== null && r.oneHourPriceChange !== "" && Number.isFinite(Number(r.oneHourPriceChange))) {
        target.change1h = Math.round(Number(r.oneHourPriceChange) * 1000) / 10;
      }
      const bid = quote.yesFirst ? parseOptionalProb(r.bestBid) : null;
      const ask = quote.yesFirst ? parseOptionalProb(r.bestAsk) : null;
      if (bid !== null) target.bestBid = bid;
      if (ask !== null) target.bestAsk = ask;
      if (r.spread !== undefined && r.spread !== null && r.spread !== "" && Number.isFinite(Number(r.spread)) && Number(r.spread) >= 0) {
        target.spread = Math.round(Number(r.spread) * 10000) / 10000;
      } else if (target.bestBid !== null && target.bestAsk !== null && target.bestAsk >= target.bestBid) {
        target.spread = Math.round((target.bestAsk - target.bestBid) * 10000) / 10000;
      }

      if (Number.isFinite(Number(r.volume24hr))) target.volume24h = Math.round(Number(r.volume24hr));
      if (Number.isFinite(Number(r.liquidityNum))) target.liquidity = Math.round(Number(r.liquidityNum));
      updatedCount++;
    }
    return { updatedCount, fetchedAt: new Date().toISOString() };
  } catch (err) {
    return { updatedCount: 0, error: err && err.message ? err.message : "refresh_failed" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
