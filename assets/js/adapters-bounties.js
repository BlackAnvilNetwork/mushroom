import { fetchJson, fetchText, stripHtml } from "./util.js";

const defaults = {
  categoryId: "jobs", categoryLabel: "Jobs", kind: "bounty",
  delivery: "snapshot_json", priority: 2, ttlMinutes: 60,
};

function publicRewards(html) {
  // Read the public board's serialized data without evaluating scripts.
  for (const [, chunk] of html.matchAll(/self\.__next_f\.push\((\[.+?\])\)<\/script>/g)) {
    if (!chunk.includes("initialRewards")) continue;
    const [, text] = JSON.parse(chunk);
    for (const line of text.split("\n")) {
      if (!line.includes('"initialRewards":[')) continue;
      const fields = JSON.parse(line.slice(line.indexOf(":") + 1));
      if (Array.isArray(fields[3]?.initialRewards)) return fields[3].initialRewards;
    }
  }
  throw new Error("Missing Opire public board");
}

const opire = {
  ...defaults, id: "opire_rewards", name: "Opire · contribution bounties",
  providerFamily: "opire.dev", url: "https://app.opire.dev/home",
  async collect() {
    const rows = publicRewards(await fetchText(this.url));
    const cutoff = Date.now() - 90 * 86400000;
    return rows.filter(row => row.id && row.title && row.project?.isPublic && row.createdAt > cutoff &&
      row.pendingPrice?.unit === "USD_CENT" && row.pendingPrice.value > 0 &&
      /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/.test(row.url))
      .map(row => {
        const amount = row.pendingPrice.value / 100;
        const repo = row.url.split("/").slice(3, 5).join("/");
        return {
          key: row.id, title: stripHtml(row.title), url: row.url, timestamp: new Date(row.createdAt).toISOString(),
          summary: repo + " · " + amount + " USD pending on Opire · Check issue status and eligibility",
          tags: ["bounty", repo, ...(row.programmingLanguages || [])],
          metrics: { listing_id: row.id, repository: repo, reward: amount, currency: "USD",
            status: "Listed on Opire, payout unverified", time_basis: "created" },
        };
      });
  },
};

const freelancer = {
  ...defaults, id: "freelancer_prize_contests", name: "Freelancer · prize competitions",
  providerFamily: "freelancer.com",
  url: "https://www.freelancer.com/api/contests/0.1/contests/active?limit=50&types%5B%5D=guaranteed",
  async collect() {
    const { result } = await fetchJson(this.url);
    return result.contests.filter(row => row.type === "guaranteed" && row.status === "active" &&
      row.id && row.title && !row.locked && !row.deleted && row.time_ended * 1000 > Date.now() &&
      row.time_posted > 0 && row.prize > 0 && row.currency?.code && row.seo_url?.startsWith("contest/") &&
      row.seo_url.endsWith("-" + row.id + ".html"))
      .map(row => {
        const deadline = new Date(row.time_ended * 1000).toISOString();
        return {
          key: row.id, title: "Prize competition · " + stripHtml(row.title),
          url: "https://www.freelancer.com/" + row.seo_url,
          timestamp: new Date(row.time_posted * 1000).toISOString(),
          summary: row.prize + " " + row.currency.code + " prize · Entries due " + deadline + " · Competitive award",
          tags: ["prize competition", row.currency.code],
          metrics: { listing_id: row.id, subtype: "prize competition", deadline, reward: row.prize,
            currency: row.currency.code, status: "Active contest at collection", time_basis: "posted" },
        };
      });
  },
};

export const BOUNTY_ADAPTERS = [opire, freelancer];
