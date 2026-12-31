import { canonicalUrl, fetchJson, fetchText, parseFeed, stripHtml } from "./util.js";

// Several directories expose event dates but no publication date. Preserve those
// dates separately and make the observation clock explicit in each such record.
function directory(id, name, kind, url, collect) {
  return {
    id, name, kind, url, collect,
    categoryId: "jobs", categoryLabel: "Jobs",
    delivery: "snapshot_json", priority: 2, ttlMinutes: 60,
    providerFamily: new URL(url).hostname.replace(/^(www|api)\./, ""),
  };
}

function observed(key, title, url, parts, metrics, tags) {
  return {
    key, title: stripHtml(title), url: canonicalUrl(url), tags,
    summary: parts.filter(Boolean).join(" · "),
    timestamp: new Date().toISOString(), metrics: { ...metrics, time_basis: "observed" },
  };
}

function hackathon({ id, title, url, start, end, location, createdAt, deadline, status }) {
  const now = Date.now();
  if (!id || !title || !/^https:\/\//.test(url) || !(Date.parse(end) > now) ||
      !(Date.parse(start) <= Date.parse(end)) || (deadline && !(Date.parse(deadline) > now))) return [];
  const phase = Date.parse(start) > now ? "Upcoming" : "Underway";
  const item = observed(id, title, url, [
    phase, location, start.slice(0, 10) + " to " + end.slice(0, 10),
    deadline ? "Apply by " + deadline : "Check registration with organizer",
  ], { listing_id: id, starts_at: start, ends_at: end, location, deadline: deadline || null,
    status: status || phase }, ["hackathon", location]);
  if (createdAt) {
    item.timestamp = createdAt;
    item.metrics.time_basis = "created";
  }
  return [item];
}

const devpost = directory("devpost_hackathons", "Devpost · open and upcoming", "hackathon",
  "https://devpost.com/api/hackathons?status%5B%5D=open&status%5B%5D=upcoming&order_by=deadline&per_page=40", async function () {
    const entries = [];
    // Devpost caps pages at 40. Stop at the provider total, with a bounded fetch budget.
    for (let page = 1; page <= 25; page++) {
      const { hackathons, meta } = await fetchJson(this.url + "&page=" + page);
      for (const row of hackathons) {
        if (!row.id || !["open", "upcoming"].includes(row.open_state) || row.invite_only || row.winners_announced) continue;
        if (!/^https:\/\/[\w-]+\.devpost\.com\//.test(row.url)) continue;
        // Submission windows omit the exact cutoff and timezone. Keep the original precision.
        const period = row.submission_period_dates;
        const dates = period?.split(" - ") || [];
        const last = dates.at(-1);
        if (!last) continue;
        const closing = /^\d/.test(last) ? dates[0].split(" ")[0] + " " + last : last;
        const day = Date.parse(closing + " UTC");
        if (!Number.isFinite(day) || day + 86400000 <= Date.now()) continue;
        const location = row.displayed_location?.location;
        const prize = stripHtml(row.prize_amount);
        const themes = (row.themes || []).map(t => t.name);
        entries.push(observed(row.id, row.title, row.url, [
          row.open_state, location, "Submissions " + period, prize, row.organization_name,
        ], { listing_id: row.id, status: row.open_state, location, submission_window: period,
          deadline: new Date(day).toISOString().slice(0, 10), deadline_precision: "date",
          prize, sponsor: row.organization_name }, ["hackathon", ...themes]));
      }
      if (!hackathons.length || page * meta.per_page >= meta.total_count) break;
    }
    return entries;
  });

const hackClub = directory("hackclub_events", "Hack Club · student hackathons", "hackathon",
  "https://hackathons.hackclub.com/api/events/upcoming/", async function () {
    const rows = await fetchJson(this.url);
    return rows.flatMap(row => hackathon({
      id: row.id, title: row.name, url: row.website, start: row.start, end: row.end,
      createdAt: row.createdAt, location: row.virtual ? "Online" : [row.city, row.state, row.country].filter(Boolean).join(", "),
    }));
  });

const mlh = directory("mlh_events", "Major League Hacking", "hackathon",
  "https://www.mlh.com/events", async function () {
    const html = await fetchText(this.url);
    const events = html.matchAll(/itemType="https:\/\/schema\.org\/Event">([\s\S]*?)<\/a>/g);
    return [...events].flatMap(([, card]) => {
      const props = Object.fromEntries([...card.matchAll(/<meta itemProp="(\w+)" content="([^"]*)"/g)]
        .map(([, key, value]) => [key, stripHtml(value)]));
      const title = card.match(/<h4\b[^>]*>(.*?)<\/h4>/)?.[1];
      const location = [props.addressLocality, props.addressRegion, props.addressCountry].filter(Boolean).join(", ");
      return hackathon({ id: props.url + "/" + props.startDate, title, url: props.url,
        start: props.startDate, end: props.endDate, location: location || "Online" });
    });
  });

const devfolio = directory("devfolio_hackathons", "Devfolio", "hackathon",
  "https://devfolio.co/hackathons", async function () {
    const html = await fetchText(this.url);
    const page = JSON.parse(html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1]);
    const lists = page.props.pageProps.dehydratedState.queries.map(q => q.state.data).find(d => d?.open_hackathons);
    return [...lists.open_hackathons, ...lists.upcoming_hackathons]
      .filter(row => row.type === "HACKATHON" && /^[a-z0-9-]+$/.test(row.slug))
      .flatMap(row => hackathon({ id: row.uuid, title: row.name, url: "https://" + row.slug + ".devfolio.co/",
        start: row.starts_at, end: row.ends_at, location: row.is_online ? "Online" : row.timezone }));
  });

const ethGlobal = directory("ethglobal_hackathons", "ETHGlobal", "hackathon",
  "https://ethglobal.com/events", async function () {
    const html = await fetchText(this.url);
    // Read the serialized event fields only. Do not execute embedded scripts.
    const eventData = html.replaceAll('\\"', '"');
    const matches = eventData.matchAll(/\{"id":\d+,"name":"[^"]+","slug":"[\w-]+","type":"hackathon",[^{}]*?"signupDeadline":(?:"[^"]+"|null)/g);
    return [...matches].flatMap(([fields]) => {
      const row = JSON.parse(fields + "}");
      if (!["future", "current"].includes(row.status)) return [];
      return hackathon({ id: row.id, title: row.name, url: "https://ethglobal.com/events/" + row.slug,
        start: row.startTime, end: row.endTime, deadline: row.signupDeadline, location: row.medium });
    });
  });

const superteam = directory("superteam_bounties", "Superteam Earn", "bounty",
  "https://superteam.fun/api/listings?tab=bounties&status=open", async function () {
    const rows = await fetchJson(this.url);
    return rows.filter(row => row.id && row.type === "bounty" && row.status === "OPEN" &&
      !row.isWinnersAnnounced && !row.winnersAnnouncedAt && Date.parse(row.deadline) > Date.now() &&
      row.slug && row.rewardAmount > 0 && row.token).map(row =>
        observed(row.id, row.title, "https://superteam.fun/earn/listing/" + encodeURIComponent(row.slug) + "/", [
          "Bounty", row.sponsor?.name, row.rewardAmount + " " + row.token, "Due " + row.deadline, "Payout unverified",
        ], { listing_id: row.id, deadline: row.deadline, status: row.status, sponsor: row.sponsor?.name,
          reward: row.rewardAmount, currency: row.token, participants: row.agentAccess }, ["bounty", row.token]));
  });

// An issue label is a discovery signal. It cannot establish that a reward is funded.
function githubBounties(id, name, label) {
  const query = "is:issue is:open no:assignee label:\"" + label + "\"";
  const params = new URLSearchParams({ q: query, sort: "updated", order: "desc", per_page: "100" });
  return directory(id, name, "bounty", "https://api.github.com/search/issues?" + params, async function () {
    const { items, incomplete_results } = await fetchJson(this.url);
    if (incomplete_results) throw new Error("Incomplete GitHub issue search");
    const results = [];
    const counts = new Map();
    for (const row of items) {
      const repo = row.html_url?.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/\d+$/)?.[1];
      if (!repo || row.state !== "open" || row.assignees?.length || row.pull_request || row.locked) continue;
      const labels = row.labels.map(l => l.name);
      if (!labels.some(l => l.toLowerCase() === label.toLowerCase())) continue;
      if (label === "bounty" && labels.some(l => l.toLowerCase() === "💎 bounty")) continue;
      if (Date.parse(row.updated_at) < Date.now() - 90 * 86400000) continue;
      if (/\/(bounty-plaza|bounty-bot)$/.test(repo) || /\[radar\]|\$0\b|\b(?:paid out|claimed|closed|expired)\b/i.test(row.title)) continue;
      const owner = repo.split("/")[0];
      const count = counts.get(owner) || 0;
      if (count >= 6) continue;
      counts.set(owner, count + 1);
      const award = [row.title, ...labels].join(" ").match(/(?:\$[\d,.]+k?|\b[\d,.]+\s*(?:USDC|USD|USDT|ETH|SOL)\b)/i)?.[0];
      results.push({
        key: row.id, title: row.title, url: row.html_url, timestamp: row.updated_at,
        summary: [repo + " #" + row.number, award, "Unassigned at collection", "Bounty terms and payout unverified"].filter(Boolean).join(" · "),
        tags: ["bounty", repo, "open source"], metrics: { listing_id: row.id, repository: repo, issue: row.number,
          status: "open issue", time_basis: "updated", created_at: row.created_at, reward_text: award || null },
      });
    }
    return results;
  });
}

const hackalendar = directory("hackalendar", "Hackalendar", "hackathon",
  "https://hackalendar.com/api/events", async function () {
    const { data } = await fetchJson(this.url);
    return data.filter(r => r.status === "published").flatMap(r => hackathon({
      id: r.id, title: r.name, url: r.url, start: r.startAt, end: r.endAt,
      deadline: r.registrationDeadline, location: r.venue || r.mode,
    }));
  });

const hackQuest = directory("hackquest", "HackQuest · builder events", "hackathon",
  "https://www.hackquest.io/hackathons", async function () {
    const data = (await fetchText(this.url)).replaceAll('\\"', '"');
    const results = [];
    for (const block of data.split(/(?=\{"announce":\w+,"id":)/).slice(1)) {
      const fields = block.match(/^\{"announce":\w+,"id":"([\w-]+)","name":"([^"]+)","participants":\d+,"alias":"([\w-]+)","status":"publish"/);
      const timeline = block.match(/"timeline":(\{[^{}]+\})/);
      if (!fields || !timeline) continue;
      const [, id, title, alias] = fields;
      const dates = JSON.parse(timeline[1]);
      results.push(...hackathon({ id, title, url: "https://www.hackquest.io/hackathons/" + alias,
        start: dates.submissionOpen, end: dates.submissionClose, deadline: dates.registrationClose }));
    }
    return results;
  });

const unstop = directory("unstop_hackathons", "Unstop · hackathon registration", "hackathon",
  "https://unstop.com/api/public/opportunity/search-result?opportunity=hackathons&oppstatus=open&per_page=50", async function () {
    const entries = [];
    for (let page = 1; page <= 12; page++) {
      const { data } = await fetchJson(this.url + "&page=" + page);
      for (const row of data.data) {
        const reg = row.regnRequirements;
        if (row.type !== "hackathons" || row.visibility !== "public" || row.status !== "LIVE" ||
            !row.regn_open || reg?.reg_status !== "STARTED" || !(Date.parse(reg.end_regn_dt) > Date.now()) ||
            !row.id || !row.public_url?.startsWith("hackathons/")) continue;
        const prize = row.prizes?.find(p => p.rank === "1" && p.cash > 0 && p.currencyCode);
        const sponsor = row.organisation?.name;
        entries.push(observed(row.id, row.title, "https://unstop.com/" + row.public_url, [
          sponsor, row.region, "Register by " + reg.end_regn_dt,
          prize && "First prize " + prize.cash + " " + prize.currencyCode,
        ], { listing_id: row.id, sponsor, location: row.region, registration_start: reg.start_regn_dt,
          deadline: reg.end_regn_dt, status: "Registration open", team_min: reg.min_team_size,
          team_max: reg.max_team_size, first_prize: prize?.cash, currency: prize?.currencyCode },
        ["hackathon", row.region]));
      }
      if (page >= data.last_page || !data.data.length) break;
    }
    return entries;
  });

// Brabble puts the registration cutoff in pubDate. Only include organizers
// without a direct feed above, so their mirror entries don't boost confidence.
const brabble = directory("brabble_hackathons", "Brabble · additional registrations", "hackathon",
  "https://brabble.ai/rss/hackathons.xml", async function () {
    const rows = parseFeed(await fetchText(this.url));
    const entries = [];
    for (const row of rows) {
      const match = row.summary.match(/via (.+?) - Registration closes (.+? GMT)/);
      if (!match || /^(Unstop|Devpost|Devfolio|Hack Club|ETHGlobal|MLH|HackQuest|Hackalendar)$/i.test(match[1])) continue;
      if (!row.link.startsWith("https://brabble.ai/s/") || !(Date.parse(match[2]) > Date.now())) continue;
      entries.push(observed(row.link, row.title, row.link, [row.summary], {
        upstream: match[1], deadline: new Date(match[2]).toISOString(), status: "Listed by directory",
      }, ["hackathon", match[1]]));
    }
    return entries;
  });
brabble.ttlMinutes = 720;

export const REWARD_ADAPTERS = [
  hackalendar, hackQuest, unstop, brabble,
  devpost, hackClub, mlh, devfolio, ethGlobal, superteam,
  githubBounties("github_bounties", "GitHub · unassigned bounty issues", "bounty"),
  githubBounties("github_diamond_bounties", "GitHub · diamond bounty issues", "💎 bounty"),
];
