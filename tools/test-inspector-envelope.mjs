import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildEnvelopeDisplay,
  buildKeyFacts,
  cleanText,
  clipAtBoundary,
  isRedundantText,
  splitCodeSegments,
  bodyNeedsRecovery,
} from "../assets/js/envelope-display.js";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const snapshot = JSON.parse(readFileSync(join(rootDir, "data", "seed-snapshot.json"), "utf8")).signals;

const COOLIFY_DESC =
  "Coolify is an open-source and self-hostable tool for managing servers, applications, and databases. From 4.0.0 until 4.1.1, app/Livewire/Project/Service/Index.php, app/Livewire/Project/Service/DatabaseBackups.php, and app/Livewire/Project/Database/Import.php load service resources without current-team scoping, while app/Livewire/Project/Service/Heading.php performs service actions without effective authorization. An authenticated user with another team's service_uuid and stack_service_uuid can read or alter service application and database settings, regenerate deployment configuration, start or stop services, delete resources, or deploy an attacker-controlled container image on the victim's server. This issue is fixed in version 4.1.1.";

const coolifyTruncated = {
  title: "CVE-2026-48742: Coolify is an open-source and self-hostable tool for managing servers, applications, and databases. From 4.0.0 until 4.1.1, app/Livewire/Pr…",
  subtitle: "CVE-2026-48742 CVSS 9.9: Coolify is an open-source and self-hostable tool for managing servers, applications, and databases. From 4.0.…",
  summary: "Coolify is an open-source and self-hostable tool for managing servers, applications, and databases. From 4.0.0 until 4.1.1, app/Livewire/Project/Service/Index.php, app/Livewire/Project/Service/DatabaseBackups.php, and app/Livewire/Project/Database/Import.php load service resourc…",
  source: "NVD recent CVEs",
  sourceId: "nvd_cves_recent",
  kind: "alert",
  category: "Tech / AI",
  metrics: { cvss: 9.9, severity: "CRITICAL", epss: null },
  timestamp: "2026-12-28T20:29:00Z",
  tags: ["nvd", "cve", "security"],
};

test("CVE envelope: smart headline, no repeated lead, key facts extracted", () => {
  const d = buildEnvelopeDisplay(coolifyTruncated);
  assert.equal(d.advisoryId, "CVE-2026-48742");
  assert.equal(d.headline, "CVE-2026-48742 · Coolify (4.0.0 – 4.1.1)");
  assert.equal(d.lead, "", "soundByte repeats the title and must not render");
  assert.ok(!d.headline.includes("…"));
  const facts = buildKeyFacts(coolifyTruncated, d, Date.parse("2026-12-28T20:31:00Z"));
  const map = Object.fromEntries(facts.map((f) => [f.label, f.value]));
  assert.equal(map.CVSS, "9.9 Critical");
  assert.equal(map["Affected versions"], "4.0.0 – 4.1.1");
  assert.equal(map.Advisory, "CVE-2026-48742");
  assert.equal(map.Source, "NVD recent CVEs");
  assert.equal(map.Updated, "2m ago");
  assert.ok(bodyNeedsRecovery(coolifyTruncated, d), "truncated CVE excerpt should be recovered from NVD");
});

test("CVE envelope: full detail renders once, untruncated, with the impact", () => {
  const item = { ...coolifyTruncated, detail: COOLIFY_DESC };
  const d = buildEnvelopeDisplay(item);
  assert.equal(d.body, COOLIFY_DESC);
  assert.equal(d.bodyTruncated, false);
  assert.ok(d.body.includes("deploy an attacker-controlled container image"));
  assert.equal(d.lead, "");
  assert.ok(!bodyNeedsRecovery(item, d));
  assert.match(d.headline, /broken access control/);
});

test("CVE headlines never end mid-word or mid-path across snapshot advisories", () => {
  const advisories = snapshot.filter((s) => /\bCVE-\d{4}-\d+/.test(s.title));
  assert.ok(advisories.length >= 20, "snapshot should contain advisories");
  for (const s of advisories) {
    const d = buildEnvelopeDisplay({ ...s, subtitle: s.soundByte, raw: s });
    assert.ok(!/[…]|\.\.\.$/.test(d.headline), `ellipsis in headline: ${d.headline}`);
    assert.ok(!/\b(?:of|in|the|and|for|to|with|a|an)$/i.test(d.headline), `headline ends on a dangling word: ${d.headline}`);
    if (d.lead) {
      assert.ok(!isRedundantText(d.lead, d.headline), `lead repeats headline for ${s.id}`);
      if (d.body) assert.ok(!isRedundantText(d.lead, d.body), `lead repeats body for ${s.id}`);
    }
  }
});

test("Universal dedupe: no envelope repeats its title/lead/body across every source in the snapshot", () => {
  const seen = new Set();
  let checked = 0;
  for (const s of snapshot) {
    const item = { ...s, subtitle: s.soundByte, raw: s };
    const d = buildEnvelopeDisplay(item);
    checked += 1;
    assert.ok(d.headline && d.headline.trim(), `empty headline for ${s.id}`);
    assert.ok(!/<\/?[a-z][^>]*>?/i.test(`${d.headline} ${d.lead} ${d.body}`), `HTML leaked for ${s.sourceId}: ${d.body}`);
    if (d.lead) {
      assert.ok(!isRedundantText(d.lead, d.headline), `${s.sourceId}: lead repeats headline: "${d.lead}" vs "${d.headline}"`);
    }
    if (!seen.has(s.sourceId)) {
      seen.add(s.sourceId);
      const facts = buildKeyFacts(item, d);
      assert.ok(facts.length >= 1, `${s.sourceId}: key facts strip should not be empty`);
      for (const f of facts) assert.ok(!/^(null|undefined|NaN|—)$/.test(f.value), `${s.sourceId}: bad fact ${f.label}=${f.value}`);
    }
  }
  assert.ok(checked > 3000);
});

test("News signal keeps its headline and shows the summary once", () => {
  const news = snapshot.find((s) => s.sourceId === "bbc_world_rss");
  const d = buildEnvelopeDisplay({ ...news, subtitle: news.soundByte, raw: news });
  assert.equal(d.headline, news.title);
  assert.equal(d.lead, "", "soundByte equals summary, so it must not render twice");
  assert.equal(d.body, news.summary);
  const facts = buildKeyFacts({ ...news, raw: news }, d);
  assert.ok(facts.some((f) => f.label === "Source" && f.value === news.source));
  assert.ok(facts.some((f) => f.label === "Desk"));
});

test("Market signal: price / change facts, duplicate lead removed", () => {
  const coin = snapshot.find((s) => s.sourceId === "binance_ticker24");
  const item = { ...coin, subtitle: coin.soundByte, raw: coin };
  const d = buildEnvelopeDisplay(item);
  const labels = buildKeyFacts(item, d).map((f) => f.label);
  assert.ok(labels.includes("Price"));
  assert.ok(labels.includes("24h change"));
  assert.ok(!(d.lead && d.body && isRedundantText(d.lead, d.body)));
});

test("Prediction market fields surface probability, move, and volume", () => {
  const pm = {
    title: "Will the Fed decrease interest rates by 25 bps after the January 2027 meeting?",
    category: "Prediction Markets",
    source: "Polymarket",
    metrics: { yesProb: 0.35, change24h: 0.042, volume24h: 428525, liquidity: 538807 },
  };
  const facts = Object.fromEntries(buildKeyFacts(pm).map((f) => [f.label, f.value]));
  assert.equal(facts.Yes, "35%");
  assert.equal(facts["24h move"], "+4.2 pts");
  assert.equal(facts["24h volume"], "$428,525");
});

test("Earthquake and research signals get tailored key facts", () => {
  const quake = snapshot.find((s) => s.sourceId === "usgs_all_day");
  const qItem = { ...quake, subtitle: quake.soundByte, raw: quake };
  const qFacts = Object.fromEntries(buildKeyFacts(qItem).map((f) => [f.label, f.value]));
  assert.match(qFacts.Magnitude, /^M \d/);
  assert.match(qFacts.Depth, /km$/);
  assert.ok(qFacts.Location);

  const paper = {
    title: "Model Compression and Inference Acceleration for Large Language Models: A Survey",
    summary: "arXiv:2612.27335v1 Announce Type: new Abstract: As large language models (LLMs) scale, multimodal contexts and reasoning chains grow longer.",
    soundByte: "arXiv:2612.27335v1 Announce Type: new Abstract: As large language models (LLMs) scale, multimodal contexts and reasoning chains grow longer.",
    source: "arXiv cs.LG", sourceId: "arxiv_cs_lg", kind: "article", tags: ["arxiv", "preprint"],
  };
  const pItem = { ...paper, subtitle: paper.soundByte, raw: paper };
  const pd = buildEnvelopeDisplay(pItem);
  assert.ok(!/^arXiv:/.test(pd.body), "arXiv boilerplate prefix removed from abstract");
  assert.equal(pd.lead, "");
  const pFacts = Object.fromEntries(buildKeyFacts(pItem, pd).map((f) => [f.label, f.value]));
  assert.ok(pFacts.arXiv);
});

test("Null metrics never become 0 and HTML fragments are stripped", () => {
  const facts = buildKeyFacts({ title: "ETH", metrics: { price_usd: null, change_pct: null, cvss: null }, source: "X" });
  assert.ok(!facts.some((f) => f.label === "Price" || f.label === "Change" || f.label === "CVSS"));
  assert.equal(cleanText("<b>Filed:</b> 2026-12-17 <b>AccNo:</b> 123"), "Filed: 2026-12-17 AccNo: 123");
  assert.ok(!cleanText('<p dir="ltr"><span style="color: #000; ver…').includes("<"));
});

test("Boundary clipping and code-path segmentation", () => {
  const clipped = clipAtBoundary("From 4.0.0 until 4.1.1, app/Livewire/Project/Service/Index.php loads resources", 40);
  assert.ok(!clipped.includes("…"));
  assert.ok(!/\/$|Pr$/.test(clipped), clipped);
  const segs = splitCodeSegments("From 4.0.0, app/Livewire/Project/Service/Index.php loads service_uuid via escapeshellcmd().");
  const code = segs.filter((s) => s.code).map((s) => s.text);
  assert.ok(code.includes("app/Livewire/Project/Service/Index.php"), JSON.stringify(code));
  assert.ok(code.includes("service_uuid"), JSON.stringify(code));
  assert.ok(code.includes("escapeshellcmd()"), JSON.stringify(code));
});

test("Drawer and badge renderer are wired to the envelope model and compact badges", () => {
  const drawer = readFileSync(join(rootDir, "assets/js/inspector-drawer.js"), "utf8");
  assert.match(drawer, /buildEnvelopeDisplay\(item\)/);
  assert.match(drawer, /renderKeyFacts/);
  assert.doesNotMatch(drawer, /item\.summary && item\.summary !== item\.subtitle/);
  const badges = readFileSync(join(rootDir, "assets/js/intelligence-badges.js"), "utf8");
  assert.match(badges, /v3-ib-chip-row/);
  assert.match(badges, /Explain badges/);
  const bundle = readFileSync(join(rootDir, "assets/css/bundle.min.css"), "utf8");
  assert.match(bundle, /v2-drawer-facts/);
  assert.match(bundle, /v3-ib-chip-row/);
});
