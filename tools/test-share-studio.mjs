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
  extractMarketTensionSummary,
  parseDeepLinkParams,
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

test("buildShareCopy stays strictly within X 280-char limit across all 3 tones", () => {
  const longSignal = {
    ...SAMPLE_SIGNAL,
    title:
      "Unprecedented multi-region sovereign debt repricing triggers coordinated central bank liquidity swap lines across G10 desks amid volatile energy markets and cross-border capital rotation",
  };
  for (const tone of ["breaking", "authority", "data"]) {
    const out = buildShareCopy(longSignal, {
      tone,
      shareUrl: `${SITE_ORIGIN}/s/da2b1f466fd8.html`,
      marketMatch: SAMPLE_MARKET_MATCH,
    });
    assert.ok(out.text.length > 20, `tone ${tone} should produce non-empty copy`);
    assert.ok(
      countXChars(out.text, true) <= X_MAX_CHARS,
      `tone ${tone} exceeded 280 X chars: ${countXChars(out.text, true)}`,
    );
    assert.equal(out.xRemaining >= 0, true);
  }
});

test("data tone highlights Press-vs-Money odds when marketMatch is present", () => {
  const summary = extractMarketTensionSummary(SAMPLE_SIGNAL, SAMPLE_MARKET_MATCH);
  assert.equal(summary.yesPct, 31);
  assert.equal(summary.verdict, "DIVERGENT");
  assert.equal(summary.spreadPts, 4);

  const out = buildShareCopy(SAMPLE_SIGNAL, {
    tone: "data",
    shareUrl: `${SITE_ORIGIN}/s/da2b1f466fd8.html`,
    marketMatch: SAMPLE_MARKET_MATCH,
  });
  assert.match(out.text, /PRESS vs\. MONEY/i);
  assert.match(out.text, /31% YES/);
});

test("buildPlatformShareUrls generates valid intent URLs for all platforms", () => {
  const urls = buildPlatformShareUrls({
    text: "Major signal on Mushroom",
    title: SAMPLE_SIGNAL.title,
    summary: SAMPLE_SIGNAL.summary,
    shareUrl: `${SITE_ORIGIN}/s/da2b1f466fd8.html`,
  });
  assert.ok(urls.x.startsWith("https://x.com/intent/tweet?"));
  assert.ok(urls.linkedin.startsWith("https://www.linkedin.com/sharing/share-offsite/?"));
  assert.ok(urls.reddit.startsWith("https://www.reddit.com/submit?"));
  assert.ok(urls.telegram.startsWith("https://t.me/share/url?"));
  assert.ok(urls.whatsapp.startsWith("https://wa.me/?"));
  assert.ok(urls.hackernews.startsWith("https://news.ycombinator.com/submitlink?"));
  assert.ok(urls.email.startsWith("mailto:?"));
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
