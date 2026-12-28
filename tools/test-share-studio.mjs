import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  OG_IMAGE_URL,
  SITE_ORIGIN,
  X_MAX_CHARS,
  buildPlatformShareUrls,
  buildShareCopy,
  countXChars,
  SHARED_SIGNAL_CACHE_LIMIT,
  extractMarketTensionSummary,
  findRelatedForSpotlight,
  findSignalByDeepLinkId,
  isNoveltyFungiSignal,
  lookupCachedSharedSignal,
  parseDeepLinkParams,
  rememberSharedSignal,
  resolveDeepLinkState,
  resolveShareUrl,
  shortSignalId,
} from "../assets/js/share-utils.js";
import { renderStaticShareHtml, selectSignalsForSharePages } from "./build-share-pages.mjs";

const ROOT = resolve(import.meta.dirname, "..");

const SAMPLE_SIGNAL = {
  id: "da2b1f466fd82ea694966ea961547507e15bf9bd",
  title: "Fed Chair signals extended rate pause as Treasury yields climb across the curve",
  summary: "Bond markets repriced near-term cuts after fresh inflation prints beat consensus.",
  soundByte: "Bond markets repriced near-term cuts after fresh inflation prints beat consensus.",
  category: "Markets & Crypto",
  categoryId: "markets",
  source: "Reuters Macro",
  sourceId: "reuters_macro",
  url: "https://example.com/fed-pause",
  timestamp: "2026-12-28T06:00:00.000Z",
  metrics: { change_pct: 3.4 },
  score: 0.94,
};

const SAMPLE_MARKET_MATCH = {
  matches: [
    {
      venue: "polymarket",
      question: "Will the Fed cut rates before June 2027?",
      yesProb: 0.31,
      url: "https://polymarket.com/event/fed-cut",
    },
    {
      venue: "kalshi",
      question: "Fed rate cut before June 2027?",
      yesProb: 0.35,
    },
  ],
  alignment: { verdict: "DIVERGENT" },
  crossVenueSpreadPts: 4,
};

test("resolveShareUrl prefers static s/<short-id>.html when present in shareIndex", () => {
  const shareIndex = { [SAMPLE_SIGNAL.id]: "s/da2b1f466fd8.html" };
  const res = resolveShareUrl(SAMPLE_SIGNAL, { shareIndex });
  assert.equal(res.isStaticCard, true);
  assert.equal(res.url, `${SITE_ORIGIN}/s/da2b1f466fd8.html`);
  assert.equal(res.shortId, "da2b1f466fd8");
});

test("resolveShareUrl falls back to clean ultra-short ?s=<12-char> URL with zero query bloat", () => {
  const res = resolveShareUrl(SAMPLE_SIGNAL, { shareIndex: {} });
  assert.equal(res.isStaticCard, false);
  assert.equal(res.url, `${SITE_ORIGIN}/?s=da2b1f466fd8`);
  assert.ok(res.url.length < 65, `URL too long (${res.url.length}): ${res.url}`);
  assert.ok(!res.url.includes("&t="), "Must not include title query bloat");
  assert.ok(!res.url.includes("&src="), "Must not include source query bloat");
});

test("parseDeepLinkParams handles ?s=<12-char>, ?signal=<full>, and #signal/<id>", () => {
  const shortQ = parseDeepLinkParams("?s=26399eb0e1db", "");
  assert.equal(shortQ.signalId, "26399eb0e1db");
  assert.equal(shortQ.fallback.summary, null);

  const q = parseDeepLinkParams("?signal=abc123&t=Breaking+News&d=Geopolitics&src=AP", "");
  assert.equal(q.signalId, "abc123");
  assert.equal(q.fallback.title, "Breaking News");
  assert.equal(q.fallback.category, "Geopolitics");
  assert.equal(q.fallback.source, "AP");

  const h = parseDeepLinkParams("", "#signal/xyz789");
  assert.equal(h.signalId, "xyz789");

  assert.equal(parseDeepLinkParams("", "#digest"), null);
});

test("extractMarketTensionSummary returns null for empty question or missing/non-numeric yesProb and buildShareCopy never emits empty quotes or bogus 0% YES", () => {
  const emptyQuestionMatch = {
    venuesMatched: ["polymarket", "kalshi"],
    matches: [{ venue: "polymarket", market: { question: "   ", yesProb: null } }],
  };
  assert.equal(extractMarketTensionSummary(SAMPLE_SIGNAL, emptyQuestionMatch), null);

  const nullProbMatch = {
    matches: [{ venue: "polymarket", market: { question: "Valid question?", yesProb: null } }],
  };
  assert.equal(extractMarketTensionSummary(SAMPLE_SIGNAL, nullProbMatch), null);

  const stringProbMatch = {
    matches: [{ venue: "polymarket", market: { question: "Valid question?", yesProb: "" } }],
  };
  assert.equal(extractMarketTensionSummary(SAMPLE_SIGNAL, stringProbMatch), null);

  for (const tone of ["breaking", "authority", "data"]) {
    const out = buildShareCopy(SAMPLE_SIGNAL, {
      tone,
      shareUrl: `${SITE_ORIGIN}/?s=da2b1f466fd8`,
      marketMatch: emptyQuestionMatch,
    });
    assert.ok(!out.text.includes('""'), `tone ${tone} must never emit empty quotes`);
    assert.ok(!out.text.includes("0% YES"), `tone ${tone} must never emit bogus 0% YES`);
    assert.ok(!out.text.includes("  "), `tone ${tone} must not contain double spaces`);
  }
});

test('default breaking tone includes canonical share link in exact 3-block BREAKING + MONEY + URL format', () => {
  const anthropicSignal = {
    id: "5baa7f7ceceb9999",
    title: "Anthropic is stealing researchers' work and banning their accounts?",
    categoryId: "tech",
    source: "Hacker News",
    score: 0.91,
  };
  const anthropicMarket = {
    venuesMatched: ["polymarket", "kalshi"],
    matches: [
      {
        venue: "polymarket",
        market: {
          question: "Will Anthropic have the best AI model at the end of December 2026?",
          yesProb: 0.14,
        },
      },
    ],
  };
  const canonicalUrl = `${SITE_ORIGIN}/?s=5baa7f7ceceb`;

  const out = buildShareCopy(anthropicSignal, {
    tone: "breaking",
    shareUrl: canonicalUrl,
    marketMatch: anthropicMarket,
  });

  assert.equal(out.includeLink, true);
  assert.equal(
    out.text,
    `BREAKING: Anthropic is stealing researchers' work and banning their accounts?\n\nMONEY: "Will Anthropic have the best AI model at the end of December 2026?" at 14% YES.\n\n${canonicalUrl}`,
  );
  assert.ok(!out.text.includes("Relevancy"), "Default post must not include Relevancy fluff");
  assert.ok(!out.text.includes("Polymarket"), "Default post must not include venue clutter");
  assert.ok(!out.text.includes("PRESS vs. MONEY"), "Default post must not include PRESS vs. MONEY label");
  assert.equal(out.xCharCount, countXChars(out.text, false));
  assert.ok(out.xCharCount <= X_MAX_CHARS);
});

test("includeLink: false strips the canonical share URL cleanly when toggled off", () => {
  const shortUrl = `${SITE_ORIGIN}/?s=da2b1f466fd8`;
  const out = buildShareCopy(SAMPLE_SIGNAL, {
    tone: "breaking",
    shareUrl: shortUrl,
    marketMatch: SAMPLE_MARKET_MATCH,
    includeLink: false,
  });
  assert.equal(out.includeLink, false);
  assert.ok(!out.text.includes("http"), "Post with includeLink: false must omit link");
  assert.equal(out.xCharCount, out.text.length);
});

test("non-market signal falls back to news on top + single DATA line (or headline only) with canonical link by default", () => {
  const optUrl = `${SITE_ORIGIN}/?s=opt1`;
  const withMetric = buildShareCopy(
    {
      id: "opt-1",
      title: "Optimism Bridge",
      categoryId: "markets",
      metrics: { tvl_usd: 693459498, change_pct: 64.14 },
    },
    { tone: "breaking", shareUrl: optUrl },
  );
  assert.equal(withMetric.text, `BREAKING: Optimism Bridge\n\nDATA: TVL $693.46M (+64.1% 24h)\n\n${optUrl}`);

  const newsUrl = `${SITE_ORIGIN}/?s=news1`;
  const headlineOnly = buildShareCopy(
    { id: "news-1", title: "Central Bank Announces Emergency Liquidity Facility", categoryId: "world" },
    { tone: "breaking", shareUrl: newsUrl },
  );
  assert.equal(headlineOnly.text, `BREAKING: Central Bank Announces Emergency Liquidity Facility\n\n${newsUrl}`);
});

test("buildShareCopy stays strictly within X 280-char limit across all 3 tones (with and without link)", () => {
  const longSignal = {
    ...SAMPLE_SIGNAL,
    title:
      "Unprecedented multi-region sovereign debt repricing triggers coordinated central bank liquidity swap lines across G10 desks amid volatile energy markets and cross-border capital rotation",
  };
  for (const includeLink of [false, true]) {
    for (const tone of ["breaking", "authority", "data"]) {
      const out = buildShareCopy(longSignal, {
        tone,
        shareUrl: `${SITE_ORIGIN}/s/da2b1f466fd8.html`,
        marketMatch: SAMPLE_MARKET_MATCH,
        includeLink,
      });
      assert.ok(out.text.length > 20, `tone ${tone} should produce non-empty copy`);
      assert.ok(
        countXChars(out.text, false) <= X_MAX_CHARS,
        `tone ${tone} (includeLink=${includeLink}) exceeded 280 X chars: ${countXChars(out.text, false)}`,
      );
      assert.equal(out.xRemaining >= 0, true);
      assert.ok(!out.text.includes("Relevancy"), `tone ${tone} must not include Relevancy fluff`);
      assert.ok(!out.text.includes("Live brief on Mushroom"), `tone ${tone} must not include Mushroom footer fluff`);
    }
  }
});

test("data tone puts news on top and MONEY split below when marketMatch is present", () => {
  const summary = extractMarketTensionSummary(SAMPLE_SIGNAL, SAMPLE_MARKET_MATCH);
  assert.equal(summary.yesPct, 31);
  assert.equal(summary.verdict, "DIVERGENT");
  assert.equal(summary.spreadPts, 4);

  const out = buildShareCopy(SAMPLE_SIGNAL, {
    tone: "data",
    shareUrl: `${SITE_ORIGIN}/s/da2b1f466fd8.html`,
    marketMatch: SAMPLE_MARKET_MATCH,
  });
  assert.ok(out.text.startsWith("Fed Chair signals extended rate pause"));
  assert.match(out.text, /MONEY: "Will the Fed cut rates before June 2027\?" — 31% YES \/ 69% NO\./);
  assert.ok(out.text.endsWith(`\n\n${SITE_ORIGIN}/s/da2b1f466fd8.html`));
});

test("buildPlatformShareUrls includes canonical link by default without duplicating &url= on X", () => {
  const shareUrl = `${SITE_ORIGIN}/s/da2b1f466fd8.html`;

  // Default (includeLink = true) when text does not yet contain URL -> appends &url=
  const defaultUrls = buildPlatformShareUrls({
    text: "BREAKING: Major signal",
    title: SAMPLE_SIGNAL.title,
    summary: SAMPLE_SIGNAL.summary,
    shareUrl,
  });
  assert.ok(defaultUrls.x.includes("&url="), "X intent should include &url= by default when URL is not yet in text");
  assert.ok(defaultUrls.linkedin.startsWith("https://www.linkedin.com/sharing/share-offsite/?"));
  assert.ok(defaultUrls.reddit.startsWith("https://www.reddit.com/submit?"));
  assert.ok(defaultUrls.telegram.startsWith("https://t.me/share/url?"));
  assert.ok(defaultUrls.whatsapp.startsWith("https://wa.me/?"));
  assert.ok(defaultUrls.hackernews.startsWith("https://news.ycombinator.com/submitlink?"));
  assert.ok(defaultUrls.email.startsWith("mailto:?"));

  // Default when text ALREADY ends with canonical shareUrl -> must NOT duplicate &url=
  const alreadyInTextUrls = buildPlatformShareUrls({
    text: `BREAKING: Major signal\n\n${shareUrl}`,
    title: SAMPLE_SIGNAL.title,
    summary: SAMPLE_SIGNAL.summary,
    shareUrl,
  });
  assert.ok(!alreadyInTextUrls.x.includes("&url="), "X intent must not duplicate &url= when URL is already in text");

  // Explicit includeLink: false -> omits &url= on X while preserving all other platforms
  const noLinkUrls = buildPlatformShareUrls({
    text: "BREAKING: Major signal",
    title: SAMPLE_SIGNAL.title,
    summary: SAMPLE_SIGNAL.summary,
    shareUrl,
    includeLink: false,
  });
  assert.ok(noLinkUrls.x.startsWith("https://x.com/intent/tweet?text="));
  assert.ok(!noLinkUrls.x.includes("&url="), "X intent must omit &url= when includeLink is false");
});

test("renderStaticShareHtml outputs valid OG & X summary_large_image tags with XSS escaping", () => {
  const xssSignal = {
    ...SAMPLE_SIGNAL,
    title: 'Alert <script>alert("xss")</script> & "quoted" headline',
  };
  const html = renderStaticShareHtml(xssSignal, { shortId: shortSignalId(xssSignal.id) });
  assert.match(html, /property="og:type" content="article"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.ok(html.includes(OG_IMAGE_URL));
  assert.ok(!html.includes("<script>alert("), "XSS payload must be escaped");
  assert.match(html, /location\.replace\("\.\.\/\?s=/);
});

test("selectSignalsForSharePages diversifies across desks and respects limit", () => {
  const mock = [];
  const desks = ["markets", "world", "earth", "tech", "jobs"];
  for (let i = 0; i < 60; i++) {
    mock.push({
      id: `sig-${i}`,
      title: `Signal headline number ${i}`,
      categoryId: desks[i % desks.length],
      score: 1 - i * 0.01,
    });
  }
  const picked = selectSignalsForSharePages(mock, 25);
  assert.equal(picked.length, 25);
  const pickedDesks = new Set(picked.map((s) => s.categoryId));
  assert.equal(pickedDesks.size, 5);
});

test("committed data/share-index.json, s/*.html, and assets/img/og-mushroom.png exist and are valid", async () => {
  const idx = JSON.parse(await readFile(join(ROOT, "data", "share-index.json"), "utf8"));
  assert.ok(idx.count >= 100, `expected >= 100 static share pages, got ${idx.count}`);
  const entries = Object.entries(idx.byId);
  assert.equal(entries.length, idx.count);
  const [firstId, firstRel] = entries[0];
  const pageHtml = await readFile(join(ROOT, firstRel), "utf8");
  assert.match(pageHtml, /property="og:title"/);
  assert.match(pageHtml, /name="twitter:card" content="summary_large_image"/);
  assert.ok(pageHtml.includes(shortSignalId(firstId)));

  const ogStat = await stat(join(ROOT, "assets", "img", "og-mushroom.png"));
  assert.ok(ogStat.size > 15000, "og-mushroom.png should be a crisp rendered PNG");
});

test("extractMarketTensionSummary handles real nested matches[0].market shape from matchMarketsForSignal", () => {
  const realMatch = {
    venuesMatched: ["polymarket", "kalshi"],
    matches: [
      {
        venue: "polymarket",
        market: {
          venue: "polymarket",
          question: "Russia x Ukraine ceasefire by December 31, 2026?",
          yesProb: 0.0975,
          change24h: 6.3,
          volume24h: 283126,
          url: "https://polymarket.com/event/russia-x-ukraine-ceasefire-by",
        },
      },
    ],
  };
  const summary = extractMarketTensionSummary(SAMPLE_SIGNAL, realMatch);
  assert.equal(summary.yesPct, 10);
  assert.equal(summary.noPct, 90);
  assert.equal(summary.venueLabel, "Polymarket · Kalshi");
  assert.equal(summary.question, "Russia x Ukraine ceasefire by December 31, 2026?");
  assert.equal(summary.change24h, 6.3);
  assert.equal(summary.volume24h, 283126);
});

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

test("multi-stage deep-link resolution stays in loading state on hero-seed miss and upgrades when full seed/live arrives", () => {
  const parsed = parseDeepLinkParams("?s=3D7D68885AC6", "");
  assert.ok(parsed);
  const storage = makeMemoryStorage();

  const heroSubset = [SAMPLE_SIGNAL];
  const stage1 = resolveDeepLinkState(heroSubset, parsed, { isLoading: true, storage });
  assert.equal(stage1.status, "loading");
  assert.equal(stage1.signal._isLoading, true);
  assert.ok(!stage1.signal._isFallback);
  assert.match(stage1.signal.title, /Locating live intelligence brief/i);

  const livePersonalBranding = {
    id: "3d7d68885ac69f21aa99887766554433221100ff",
    title: "Why Executive Personal Branding Now Drives Enterprise Deal Flow",
    summary: "Founder visibility on X and Substack increasingly outpaces legacy PR spend.",
    categoryId: "business",
    category: "Business",
    source: "Harvard Business Review",
    sourceId: "hbr_rss",
    url: "https://example.com/personal-branding",
    timestamp: "2026-12-28T09:00:00.000Z",
    score: 0.84,
  };

  const stage2 = resolveDeepLinkState([...heroSubset, livePersonalBranding], parsed, { isLoading: true, storage });
  assert.equal(stage2.status, "resolved");
  assert.equal(stage2.signal.id, livePersonalBranding.id);
  assert.equal(stage2.signal.title, livePersonalBranding.title);
});

test("deep-link settles cleanly to archived fallback only after loading finishes with no match", () => {
  const parsed = parseDeepLinkParams("?s=3d7d68885ac6", "");
  const storage = makeMemoryStorage();

  const stillLoading = resolveDeepLinkState([SAMPLE_SIGNAL], parsed, { isLoading: true, storage });
  assert.equal(stillLoading.status, "loading");

  const settled = resolveDeepLinkState([SAMPLE_SIGNAL], parsed, { isLoading: false, storage });
  assert.equal(settled.status, "fallback");
  assert.equal(settled.signal._isFallback, true);
  assert.match(settled.signal.title, /#3D7D68885AC6/);
});

test("same-browser localStorage shared-signal cache resolves live-only share links immediately and respects cap", () => {
  const storage = makeMemoryStorage();
  const liveSignal = {
    id: "3d7d68885ac6abcdef1234567890abcdef123456",
    title: "Personal Branding Strategy for Technical Founders",
    summary: "How domain experts build durable inbound authority.",
    categoryId: "business",
    source: "First Round Review",
    sourceId: "firstround",
    url: "https://example.com/pb",
    timestamp: "2026-12-28T09:15:00.000Z",
    score: 0.86,
  };

  assert.equal(rememberSharedSignal(liveSignal, storage), true);
  // Synthetic fallback/loading signals must never pollute the cache
  assert.equal(rememberSharedSignal({ id: "deadbeef1234", title: "Archived", _isFallback: true }, storage), false);
  assert.equal(rememberSharedSignal({ id: "deadbeef5678", title: "Loading", _isLoading: true }, storage), false);

  const hit = lookupCachedSharedSignal("3D7D68885AC6", storage);
  assert.ok(hit);
  assert.equal(hit.title, liveSignal.title);
  assert.equal(hit._fromSharedCache, true);

  const parsed = parseDeepLinkParams("?s=3d7d68885ac6", "");
  const fromCache = resolveDeepLinkState([SAMPLE_SIGNAL], parsed, { isLoading: true, storage });
  assert.equal(fromCache.status, "cached");
  assert.equal(fromCache.signal.title, liveSignal.title);

  // When the real signal arrives later, it upgrades from cached -> resolved
  const upgraded = resolveDeepLinkState([SAMPLE_SIGNAL, liveSignal], parsed, { isLoading: false, storage });
  assert.equal(upgraded.status, "resolved");
  assert.equal(upgraded.signal._fromSharedCache, undefined);

  // Verify 50-entry LRU cap
  for (let i = 0; i < SHARED_SIGNAL_CACHE_LIMIT + 15; i++) {
    rememberSharedSignal({ id: `${String(i).padStart(4, "0")}sigcap0000`, title: `Signal ${i}` }, storage);
  }
  const raw = JSON.parse(storage.getItem("mushroom.sharedSignals.v1"));
  assert.equal(raw.length, SHARED_SIGNAL_CACHE_LIMIT);
  assert.equal(raw[0].title, `Signal ${SHARED_SIGNAL_CACHE_LIMIT + 14}`);
});

test("findRelatedForSpotlight excludes iNaturalist/fungi novelty feeds on general and fallback briefs", () => {
  const fungiSignals = [
    { id: "f1", sourceId: "inat_mushrooms", source: "iNaturalist recent fungi", categoryId: "world", title: "Oyster Mushrooms (Pleurotus)", score: 0.715 },
    { id: "f2", sourceId: "inat_mushrooms", source: "iNaturalist recent fungi", categoryId: "world", title: "Sweetbread Mushroom (Clitopilus prunulus)", score: 0.715 },
    { id: "f3", sourceId: "inat_mushrooms", source: "iNaturalist recent fungi", categoryId: "world", title: "Field Mushrooms and Allies (Agaricaceae)", score: 0.715 },
  ];
  const intelSignals = [
    { id: "w1", sourceId: "reuters_world", source: "Reuters World", categoryId: "world", title: "UN Security Council convenes emergency briefing on Middle East", score: 0.91 },
    { id: "w2", sourceId: "ft_macro", source: "Financial Times", categoryId: "markets", title: "Sovereign bond yields surge across G7 economies", score: 0.93 },
    { id: "w3", sourceId: "ap_geo", source: "AP Geopolitics", categoryId: "geopolitics", title: "NATO expands Baltic maritime surveillance corridor", score: 0.89 },
    { id: "w4", sourceId: "usgs_all_day", source: "USGS earthquakes", categoryId: "earth", title: "M 5.8 earthquake strikes off northern Japan", score: 0.88 },
  ];
  const pool = [...fungiSignals, ...intelSignals];

  assert.equal(isNoveltyFungiSignal(fungiSignals[0]), true);
  assert.equal(isNoveltyFungiSignal(intelSignals[0]), false);

  const fallbackBrief = {
    id: "3d7d68885ac6",
    title: "Shared Mushroom Brief (#3D7D68885AC6)",
    category: "Global Intelligence",
    source: "Mushroom Observatory",
    _isFallback: true,
  };
  const relatedForFallback = findRelatedForSpotlight(fallbackBrief, pool);
  assert.equal(relatedForFallback.length, 4);
  assert.ok(
    relatedForFallback.every((s) => !isNoveltyFungiSignal(s)),
    `Fallback related signals must not include iNaturalist fungi: ${relatedForFallback.map((s) => s.title).join(", ")}`,
  );

  // When the shared signal itself IS a fungi observation, fungi related signals ARE allowed
  const relatedForFungi = findRelatedForSpotlight(fungiSignals[0], pool);
  assert.ok(relatedForFungi.some((s) => isNoveltyFungiSignal(s)));
});

test("findSignalByDeepLinkId handles case-insensitive short IDs and full SHA prefixes", () => {
  assert.equal(findSignalByDeepLinkId([SAMPLE_SIGNAL], "DA2B1F466FD8")?.id, SAMPLE_SIGNAL.id);
  assert.equal(findSignalByDeepLinkId([SAMPLE_SIGNAL], "da2b1f466fd82ea6")?.id, SAMPLE_SIGNAL.id);
  assert.equal(findSignalByDeepLinkId([SAMPLE_SIGNAL], SAMPLE_SIGNAL.id)?.id, SAMPLE_SIGNAL.id);
  assert.equal(findSignalByDeepLinkId([SAMPLE_SIGNAL], "000000000000"), null);
});
