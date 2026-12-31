import { fetchText, stripHtml } from "./util.js";

// Preserve only directory permalinks and labels. A listed project does not establish
// an open claim, token launch, qualification or reward.
function directory(id, name, url, parse) {
  const origin = new URL(url).origin;
  return {
    id, name, url, kind: "airdrop", categoryId: "markets", categoryLabel: "Markets / Crypto",
    providerFamily: new URL(url).hostname.replace(/^www\./, ""),
    delivery: "snapshot_json", priority: 2, ttlMinutes: 180,
    async collect() {
      const html = await fetchText(url);
      const observed = new Date().toISOString();
      const records = [];
      for (const entry of parse(html)) {
        const title = stripHtml(entry.name || "");
        if (!title || !entry.link || !URL.canParse(entry.link, origin)) continue;
        const target = new URL(entry.link, origin);
        if (target.origin !== origin || target.search || target.hash || target.pathname === "/") continue;
        const updated = entry.updated;
        if (updated && !(Date.parse(updated) >= Date.now() - 90 * 86400000)) continue;
        const status = entry.status || "Directory listing";
        records.push({
          key: target.pathname, title, url: target.href, timestamp: updated || observed,
          summary: [status, "Eligibility and payout unverified"].join(" · "),
          tags: ["airdrop", "unverified", name],
          metrics: { listing_id: target.pathname, status, time_basis: updated ? "updated" : "observed",
            verified: false, ...(entry.date ? { event_date: entry.date } : {}) },
        });
      }
      return records;
    },
  };
}

const latest = directory("airdrops_io_latest", "Airdrops.io · latest", "https://airdrops.io/latest/", function* (html) {
  for (const [card] of html.matchAll(/<article\b[^>]*\bairdrop-click\b[^>]*>[\s\S]*?<\/article>/g)) {
    if (!/\bongoing\b/.test(card.split(">")[0])) continue;
    const link = /class="card-link-overlay" href="(https:\/\/airdrops\.io\/[\w-]+\/)"/.exec(card)?.[1];
    const name = /<h3\b[^>]*>(.*?)<\/h3>/.exec(card)?.[1];
    yield { name, link, status: "Listed as ongoing by Airdrops.io" };
  }
});

const calendar = directory("airdrops_io_calendar", "Airdrops.io · calendar", "https://airdrops.io/calendar/", function* (html) {
  const today = new Date().toISOString().slice(0, 10);
  for (const [, date, link, name, event] of html.matchAll(/<time datetime="([\d-]+)">[^<]+<\/time>:\s*<a href="(https:\/\/airdrops\.io\/[\w-]+\/)">([^<]+)<\/a>, (Claim opens|Claim ends|Distribution|Snapshot)\./g)) {
    if (date >= today) yield { name, link, date, status: "Calendar · " + event + " " + date };
  }
});

const alert = directory("airdrop_alert", "AirdropAlert", "https://airdropalert.com/browse-airdrops/", function* (html) {
  const list = /<script[^>]+data-aa-browse-itemlist="1"[^>]*>([\s\S]+?)<\/script>/.exec(html);
  if (!list) throw new Error("AirdropAlert list missing");
  for (const item of JSON.parse(list[1]).itemListElement) {
    if (/^https:\/\/airdropalert\.com\/airdrops\/[\w-]+\/$/.test(item.url)) {
      yield { name: item.name, link: item.url, status: "Listed by AirdropAlert" };
    }
  }
});

const dropsTab = directory("dropstab_airdrops", "DropsTab", "https://dropstab.com/activities", function* (html) {
  for (const row of html.split('role="row"').slice(1)) {
    const [project, state] = row.split("</td>", 2);
    const link = /href="(https:\/\/dropstab\.com\/coins\/[\w-]+\/activities)"/.exec(project)?.[1];
    const label = stripHtml(project.slice(1)).trim();
    if (!/AirDrop$/i.test(label) || !/>[^<]*\bActive<\/span>/.test(state)) continue;
    yield { name: label.replace(/AirDrop$/i, "").trim(), link, status: "Listed as active by DropsTab" };
  }
});

const sea = directory("airdropsea_guides", "airdropSEA · project guides", "https://www.airdropsea.app/airdrops", function* (html) {
  for (const [, link, card] of html.matchAll(/<a class="sea-card-hit" href="(\/[\w-]+)">([\s\S]*?)<\/a>/g)) {
    if (/\b(closed|ended|expired)\b/i.test(stripHtml(card))) continue;
    const name = /<b class="s-shout">([^<]+)<\/b>/.exec(card)?.[1];
    yield { name, link, status: "Project guide · campaign status unknown" };
  }
});

const totem = directory("cryptototem_airdrops", "CryptoTotem · guides", "https://cryptototem.com/airdrops/", function* (html) {
  for (const [row] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)) {
    const project = /<a href=['"](\/airdrops\/[\w-]+\/)['"]><div[^>]*>([^<]+)<\/div>/.exec(row);
    const day = /<td class=['"]list-last-update full responsive['"]>([A-Za-z]{3} \d{1,2}, \d{4})<\/td>/.exec(row)?.[1];
    if (!project || !day || !Number.isFinite(Date.parse(day + " UTC"))) continue;
    yield { name: project[2], link: project[1], updated: new Date(day + " UTC").toISOString().slice(0, 10),
      status: "Guide update · campaign status unknown" };
  }
});

export const AIRDROP_ADAPTERS = [latest, calendar, alert, dropsTab, sea, totem];
