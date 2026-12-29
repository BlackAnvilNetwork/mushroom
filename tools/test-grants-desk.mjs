import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  GRANT_SOURCES, GRANT_SOURCE_BY_ID as S, GRANTS_DESK, collectAll, collectSource, daysUntil, deadlineLabel,
  filterGrants, fmtGrantMoney, grantAmountLabel, isExpired, makeGrant, mergeGrantSources, money,
  normalizeCalifornia, normalizeCommonGrant, normalizeEuResult, normalizeGrantsGovDetail, normalizeGrantsGovHit,
  normalizeUk, parseAmountText, parseEsdc, plain, toDay, approxUsd, applicantGroups,
} from "../assets/js/grants-data.js";
import { CONTENT_DESKS } from "../assets/js/ranking.js";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-29T12:00:00Z");

test("helpers parse dates, money and markup", () => {
  assert.equal(toDay("01/07/2028"), "2028-01-07");
  assert.equal(toDay("2028-01-07-00-00-00"), "2028-01-07");
  assert.equal(toDay("Ongoing"), null);
  assert.equal(daysUntil("2026-12-30", NOW), 1);
  assert.equal(money("none"), null);
  assert.equal(money("$1,250.00"), 1250);
  assert.equal(money(999999999), null);
  assert.equal(plain("<p>Hello&rsquo;s &sect;2</p>"), "Hello’s §2");
  assert.deepEqual(parseAmountText("up to $50,000"), { min: null, max: 50000 });
  assert.deepEqual(parseAmountText("Between $20,000 and $100,000 per year"), { min: 20000, max: 100000 });
  assert.deepEqual(parseAmountText("Up to $ 5 million"), { min: null, max: 5e6 });
  assert.deepEqual(parseAmountText("Funding is assessed case by case"), { min: null, max: null });
  assert.deepEqual(applicantGroups(["Native American tribal governments", "Small businesses"]), ["business", "indigenous"]);
});

test("Grants.gov detail normalizes into the shared shape", () => {
  const g = normalizeGrantsGovDetail(S.grants_gov, {
    id: 123, opportunityNumber: "ABC-1", opportunityTitle: "Forest <i>Research</i>", docType: "synopsis",
    agencyDetails: { agencyName: "Forest Service" }, topAgencyDetails: { agencyName: "Department of Agriculture" },
    synopsis: {
      synopsisDesc: "<p>Study trees.</p>", awardFloor: "100000", awardCeiling: "500000", estimatedFunding: "2000000",
      numberOfAwards: "4", postingDateStr: "2026-12-01-00-00-00", responseDateStr: "2027-02-01-00-00-00", costSharing: false,
      applicantTypes: [{ description: "Private institutions of higher education" }],
      applicantEligibilityDesc: "Must be accredited.", fundingActivityCategories: [{ description: "Natural Resources" }],
      fundingInstruments: [{ description: "Grant" }], fundingDescLinkUrl: "javascript:alert(1)",
    },
  });
  assert.equal(g.id, "grants_gov:123");
  assert.equal(g.funder, "Forest Service");
  assert.equal(g.parentFunder, "Department of Agriculture");
  assert.equal(g.region, "United States");
  assert.equal(g.awardMin, 100000);
  assert.equal(g.awardMax, 500000);
  assert.equal(g.totalFunding, 2000000);
  assert.equal(g.awards, "4");
  assert.equal(g.closeDate, "2027-02-01");
  assert.deepEqual(g.eligibility, ["Private universities"]);
  assert.deepEqual(g.applicants, ["education"]);
  assert.equal(g.requirements, "Must be accredited.");
  assert.equal(g.applyUrl, undefined);
  assert.match(g.url, /^https:\/\/www\.grants\.gov\/search-results-detail\/123$/);
  assert.equal(grantAmountLabel(g), "US$100K – US$500K");
  assert.equal(normalizeGrantsGovDetail(S.grants_gov, { id: 1, opportunityTitle: "x", synopsis: { fundingInstruments: [{ description: "Procurement Contract" }] } }), null);
  assert.equal(normalizeGrantsGovHit(S.grants_gov, { id: "9", title: "t", oppStatus: "forecasted" }).status, "upcoming");
});

test("EU calls pick their own budget and the next deadline", () => {
  const g = normalizeEuResult(S.eu_sedia, {
    summary: "Open topic",
    metadata: {
      type: ["1"], identifier: ["HORIZON-X-1"], REFERENCE: ["1TOPICSen"], status: ["31094501"],
      startDate: ["2027-01-10T00:00:00.000+0000"], deadlineDate: ["2026-06-01T00:00:00.000+0000", "2027-03-01T00:00:00.000+0000"],
      url: ["https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/topic-details/HORIZON-X-1"],
      descriptionByte: ["<p>Expected Outcome:</p><p>Better things</p>"],
      topicConditions: ["<h4>1. Admissibility</h4><h4>2. Eligible Countries</h4><p>Described in Annex B of the Work Programme.</p><h4>4. Award criteria</h4>"],
      budgetOverview: [JSON.stringify({ budgetTopicActionMap: { a: [
        { action: "HORIZON-X-2 - RIA", expectedGrants: 9, minContribution: 1e6, maxContribution: 9e6, budgetYearMap: { 2027: "9" } },
        { action: "HORIZON-X-1 - RIA", expectedGrants: 3, minContribution: 0, maxContribution: 2e6, budgetYearMap: { 2027: "6000000" } },
      ] } })],
    },
  }, NOW);
  assert.equal(g.currency, "EUR");
  assert.equal(g.closeDate, "2027-03-01");
  assert.equal(g.status, "upcoming");
  assert.equal(g.awardMax, 2e6);
  assert.equal(g.awardMin, undefined);
  assert.equal(g.totalFunding, 6e6);
  assert.equal(g.awards, "3");
  assert.match(g.funder, /Horizon Europe/);
  assert.match(g.requirements, /^Eligible Countries/);
});

test("UK, Canada, California and CommonGrants rows normalize", () => {
  const uk = normalizeUk(S.uk_find_a_grant, { id: "a", label: "trees-1", grantName: "Trees", grantFunder: "Defra", grantMaximumAward: 30000, grantMinimumAward: 1, grantTotalAwardAmount: 1e6, grantApplicationOpenDate: "2026-01-01T00:01", grantApplicationCloseDate: "2027-01-05T00:00", grantApplicantType: ["Personal / Individual"], grantLocation: ["England"] }, { grantEligibilityTab: { nodeType: "document", content: [{ nodeType: "paragraph", content: [{ nodeType: "text", value: "Landowners may apply." }] }] } }, NOW);
  assert.equal(uk.currency, "GBP");
  assert.equal(uk.awardMin, undefined);
  assert.equal(uk.requirements, "Landowners may apply.");
  assert.match(deadlineLabel(uk, NOW), /^7 days left/);

  const html = '<label><input class="wb-tagfilter-ctrl" type="checkbox" value="apply-notprofit">\n Charities</label>' +
    '<li class="tagfilter-item panel" data-wb-tags="open social type-grant process-continuous apply-notprofit "><div><p class="h4"><a href="/en/x.html">Fund X</a></p><p>Helps people.</p><div class="bg-info text-info"><p class="h4">up to $50,000</p></div><ul><li><span>Accepting applications</span></li></ul></div></li>' +
    '<li class="tagfilter-item panel" data-wb-tags="closed "><p><a href="/en/y.html">Fund Y</a></p></li>';
  const esdc = parseEsdc(S.esdc_canada, html);
  assert.equal(esdc.length, 1);
  assert.equal(esdc[0].awardMax, 50000);
  assert.equal(esdc[0].rolling, true);
  assert.deepEqual(esdc[0].eligibility, ["Charities"]);
  assert.equal(esdc[0].url, "https://www.canada.ca/en/x.html");

  const cal = normalizeCalifornia(S.california_portal, { PortalID: 5, Title: "Water", AgencyDept: "DWR", Status: "active", Type: "Grant", EstAmounts: "Between $10,000.00 and $20,000.00", EstAvailFunds: "$100,000.00", EstAwards: "Exactly 5", ApplicationDeadline: "Ongoing", ApplicantType: "Nonprofit; Business" });
  assert.equal(cal.awardMax, 20000);
  assert.equal(cal.awards, "5");
  assert.equal(normalizeCalifornia(S.california_portal, { PortalID: 6, Title: "L", Type: "Loan" }), null);

  const cf = (v) => ({ value: v });
  const base = { id: "u1", title: "Program", status: { value: "open" }, funders: { primary: { name: "AAFC" } }, source: "https://agriculture.canada.ca/p", funding: { maxAwardAmount: { amount: "100000.00", currency: "CAD" }, details: "Up to $100K" }, customFields: { availability: cf("rolling"), fundingInstrument: cf("grant"), applicantTypes: cf(["Nonprofit"]), eligibilityCriteria: cf({ details: "Registered nonprofits." }) } };
  const og = normalizeCommonGrant(S.opengrants_canada, base);
  assert.equal(og.currency, "CAD");
  assert.equal(og.requirements, "Registered nonprofits.");
  assert.equal(og.rolling, true);
  assert.equal(normalizeCommonGrant(S.opengrants_canada, { ...base, status: { value: "custom" } }), null);
});

test("sources fail independently and duplicates collapse", async () => {
  const good = { ...S.grants_gov, collect: async () => [makeGrant(S.grants_gov, { key: 1, title: "Alpha", closeDate: "2027-01-01" }), makeGrant(S.grants_gov, { key: 2, title: "Old", closeDate: "2026-01-01" })] };
  const bad = { ...S.eu_sedia, collect: async () => { throw new Error("HTTP 500"); } };
  const res = await collectAll([bad, good], { nowMs: NOW });
  assert.equal(res[0].ok, false);
  assert.equal(res[1].grants.length, 1);
  await assert.rejects(collectSource({ ...S.grants_gov, collect: async () => [] }, { nowMs: NOW }));
  const merged = mergeGrantSources(new Map([
    ["uk_find_a_grant", [makeGrant(S.uk_find_a_grant, { key: 1, title: "Same Fund", url: "https://a.gov.uk/x" })]],
    ["opengrants_uk", [makeGrant(S.opengrants_uk, { key: 2, title: "Same fund", url: "https://b.gov.uk/y" })]],
  ]), NOW);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].sourceId, "uk_find_a_grant");
});

test("filters and sorts", () => {
  const a = makeGrant(S.grants_gov, { key: 1, title: "Solar", funder: "DOE", awardMax: 50000, closeDate: "2027-01-02", eligibility: ["Nonprofit"] });
  const b = makeGrant(S.uk_find_a_grant, { key: 2, title: "Wind", funder: "DESNZ", awardMax: 3000000, closeDate: "2027-06-01" });
  const c = makeGrant(S.opengrants_canada, { key: 3, title: "Arts", funder: "CCA", rolling: true, status: "upcoming" });
  const all = [a, b, c];
  const rates = { GBP: 0.8 };
  const ids = (f, query = "") => filterGrants(all, f, { nowMs: NOW, rates, query }).map((g) => g.title);
  assert.deepEqual(ids({ region: "Canada" }), ["Arts"]);
  assert.deepEqual(ids({ deadline: "7" }), ["Solar"]);
  assert.deepEqual(ids({ deadline: "rolling" }), ["Arts"]);
  assert.deepEqual(ids({ amount: "gt2m" }), ["Wind"]);
  assert.deepEqual(ids({ applicant: "nonprofit" }), ["Solar"]);
  assert.deepEqual(ids({ status: "upcoming" }), ["Arts"]);
  assert.deepEqual(ids({ source: "uk_find_a_grant" }), ["Wind"]);
  assert.deepEqual(ids({}, "desnz"), ["Wind"]);
  assert.deepEqual(ids({ sort: "deadline" }), ["Solar", "Wind", "Arts"]);
  assert.deepEqual(ids({ sort: "amount" }), ["Wind", "Solar", "Arts"]);
  assert.deepEqual(ids({ sort: "funder" }), ["Arts", "Wind", "Solar"]);
  assert.equal(ids({}).length, 3);
  assert.equal(approxUsd(b, rates), 3750000);
  assert.equal(fmtGrantMoney(1.5e6, "CAD"), "C$1.5M");
  assert.equal(deadlineLabel(c, NOW), "Rolling intake");
});

test("committed snapshot is valid and every source is public", () => {
  const index = JSON.parse(read("data/grants/index.json"));
  assert.ok(index.total > 100);
  assert.ok(index.featured.length > 0);
  const at = Date.parse(index.generated_at);
  for (const source of GRANT_SOURCES) {
    assert.ok(["browser_direct", "snapshot_json"].includes(source.delivery));
    assert.match(source.home, /^https:\/\//);
    assert.ok(source.license);
    assert.ok(existsSync(new URL("../data/grants/" + source.id + ".json", import.meta.url)), source.id);
    const snap = JSON.parse(read("data/grants/" + source.id + ".json"));
    assert.ok(snap.grants.length > 0, source.id);
    const seen = new Set();
    for (const g of snap.grants) {
      assert.ok(g.title && g.funder && g.region && g.currency, g.id);
      assert.match(g.url, /^https?:\/\//, g.id);
      assert.ok(!isExpired(g, at), g.id + " expired");
      assert.ok(!seen.has(g.id), g.id);
      seen.add(g.id);
    }
  }
});

test("Grants desk is wired into Explore without disturbing the six signal desks", () => {
  const app = read("assets/js/app.js");
  assert.match(app, /import\("\.\/grants-desk\.js"\)/);
  assert.match(app, /renderGrantsExplore\(deskTabs\)/);
  assert.match(app, /grants-desk\.css/);
  assert.equal(GRANTS_DESK.label, "Grants");
  assert.equal(CONTENT_DESKS.length, 6);
  assert.ok(!CONTENT_DESKS.some((d) => d.id === "grants"));
  const src = read("assets/js/grants-data.js");
  assert.doesNotMatch(src, /x-api-key|authorization:\s*["']bearer/i);
});


test("Grants hub page is wired in everywhere the Opportunities desk hub is linked", async () => {
  const { readdirSync } = await import("node:fs");
  const hub = read("desks/grants/index.html");
  assert.match(hub, /<link rel="canonical" href="https:\/\/newsmash\.github\.io\/mushroom\/desks\/grants\/">/);
  assert.match(hub, /href="\.\.\/\.\.\/#explore&amp;desk=grants"/);
  for (const label of ["Funder", "Award", "Deadline", "Region"]) assert.ok(hub.includes("<dt>" + label + "</dt>"), label);
  assert.ok((hub.match(/<article class="card grant-card">/g) || []).length >= 12, "hub lists a sample of grants");
  assert.match(hub, /Official listing/);
  assert.doesNotMatch(hub, /days? left/);
  for (const block of hub.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(block[1]);

  // Homepage SSR "Explore by Intelligence Desk" nav
  const index = read("index.html");
  const nav = index.match(/<nav class="ssr-desk-links">([\s\S]*?)<\/nav>/)[1];
  assert.match(nav, /desks\/opportunities\//);
  assert.match(nav, /href="\.\/desks\/grants\/">Grants</);

  // Desks directory card + JSON-LD
  const desks = read("desks/index.html");
  assert.match(desks, /<a href="\.\/grants\/">Grants<\/a>/);
  assert.match(desks, /"url": "https:\/\/newsmash\.github\.io\/mushroom\/desks\/grants\/"/);

  // Sitemap + AI indexes
  assert.match(read("sitemap.xml"), /<loc>https:\/\/newsmash\.github\.io\/mushroom\/desks\/grants\/<\/loc>/);
  for (const f of ["llms.txt", "llms-full.txt"]) {
    assert.match(read(f), /\[Grants\]\(https:\/\/newsmash\.github\.io\/mushroom\/desks\/grants\/\)/, f);
  }

  // Footer desk list on every page that lists Opportunities there
  const pages = [];
  const walk = (dir) => {
    for (const e of readdirSync(new URL("../" + dir, import.meta.url), { withFileTypes: true })) {
      const rel = dir + e.name;
      if (e.isDirectory()) { if (!["data", "rust", "tools", ".git", "node_modules"].includes(e.name)) walk(rel + "/"); }
      else if (e.name.endsWith(".html")) pages.push(rel);
    }
  };
  walk("");
  let checked = 0;
  for (const p of pages) {
    const html = read(p);
    if (/<li><a href="(?:\.\.\/)*desks\/opportunities\/">Jobs &amp; Opportunities<\/a><\/li>/.test(html)) {
      checked++;
      assert.equal((html.match(/<li><a href="(?:\.\.\/)*desks\/grants\/">Grants<\/a><\/li>/g) || []).length, 1, p + " footer should link Grants once");
    }
  }
  assert.ok(checked >= 200, "expected footer desk lists on hubs and signal pages, found " + checked);

  // Other-desk buttons on each signal desk page
  for (const d of ["markets", "geopolitics", "earth", "cyber", "culture", "opportunities"]) {
    assert.match(read("desks/" + d + "/index.html"), /<a class="btn" href="\.\.\/grants\/">Grants<\/a>/, d);
  }
});

test("SEO generators keep Grants in the hub directory without adding it to the signal desks", async () => {
  const { DESK_ORDER, HUB_DESK_ORDER } = await import("./seo-templates.mjs");
  assert.equal(DESK_ORDER.length, 6);
  assert.ok(!DESK_ORDER.includes("grants"));
  assert.deepEqual(HUB_DESK_ORDER, [...DESK_ORDER, "grants"]);
  const { buildGrantsHubPage, loadGrantsSnapshot } = await import("./build-grants-hub.mjs");
  const snap = await loadGrantsSnapshot();
  assert.ok(snap.grants.length > 1000);
  const html = buildGrantsHubPage({ ...snap, config: (await import("./site-config.mjs")).getSiteConfig() });
  assert.match(html, /desks\/grants\//);
});
