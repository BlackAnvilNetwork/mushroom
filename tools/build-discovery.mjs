// Refresh curated feeds separately from the ranked news seed and large directories.
import { readFile, rename, writeFile } from "node:fs/promises";
import { collectGlobalSources } from "./build-global-sources.mjs";
import { GRANT_SOURCES } from "../assets/js/grants-data.js";
import { OPENING_ADAPTERS } from "../assets/js/adapters-openings.js";
import { JOB_FEEDS } from "../assets/js/adapters-job-feeds.js";
import { REWARD_ADAPTERS } from "../assets/js/adapters-rewards.js";
import { BOUNTY_ADAPTERS } from "../assets/js/adapters-bounties.js";
import { AIRDROP_ADAPTERS } from "../assets/js/adapters-airdrops.js";
import { SOCIAL_ADAPTERS } from "../assets/js/adapters-social.js";
import { CHART_ADAPTERS } from "../assets/js/adapters-charts.js";

const root = new URL("../data/discovery/", import.meta.url);
const groups = {
  jobs: JOB_FEEDS,
  smartrecruiters: OPENING_ADAPTERS.filter(a => a.id.startsWith("jobs_smartrecruiters_")),
  greenhouse: OPENING_ADAPTERS.filter(a => a.id.startsWith("jobs_greenhouse_")),
  ashby: OPENING_ADAPTERS.filter(a => a.id.startsWith("jobs_ashby_")),
  trends: [...SOCIAL_ADAPTERS, ...CHART_ADAPTERS],
  hackathons: REWARD_ADAPTERS.filter(a => a.kind === "hackathon"),
  bounties: [...REWARD_ADAPTERS.filter(a => a.kind === "bounty"), ...BOUNTY_ADAPTERS],
  airdrops: AIRDROP_ADAPTERS,
};

async function read(name) {
  return JSON.parse(await readFile(new URL(name + ".json", root), "utf8"));
}

async function publish(name, data) {
  const path = new URL(name + ".json", root);
  const tmp = new URL(path.href + "." + process.pid + ".tmp");
  await writeFile(tmp, JSON.stringify(data) + "\n");
  await rename(tmp, path);
}

const requested = process.argv.slice(2);
const indexOnly = requested.length === 1 && requested[0] === "--index-only";
if (!indexOnly && requested.some(key => !Object.hasOwn(groups, key))) {
  throw new Error("Specify --index-only or groups from " + Object.keys(groups).join(", "));
}
const feeds = [];
const paths = {};
for (const [group, adapters] of Object.entries(groups)) {
  const section = adapters[0].kind === "job" ? "jobs" : group;
  (paths[section] ??= []).push(group + ".json");
  let snapshot = await read(group).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return {};
  });
  if (!requested.length || requested.includes(group)) {
    snapshot = await collectGlobalSources(adapters, snapshot);
    await publish(group, snapshot);
  }
  for (const adapter of adapters) {
    const entry = snapshot.health.find(row => row.sourceId === adapter.id);
    if (!entry || entry.url !== adapter.url) throw new Error("Refresh the group " + group + " for " + adapter.id);
    const host = new URL(entry.url).hostname.replace(/^www\./, "");
    const provider = group === "trends" && entry.sourceId.startsWith("newsletter_") ? "substack.com" : host;
    // Wikimedia requires the observed UTC day as part of the request path.
    const day = entry.sourceId.startsWith("wiki_trend_") &&
      snapshot.signals.find(row => row.sourceId === entry.sourceId)?.metrics?.period;
    const url = day ? entry.url + day.replaceAll("-", "/") : entry.url;
    feeds.push({ section, provider, ...entry, url });
    if (entry.status !== "snapshot") process.exitCode = 1;
  }
}

const fx = await read("forex");
paths.forex = ["forex.json"];
for (const p of fx.providers) {
  feeds.push({ section: "forex", sourceId: p.id, provider: new URL(p.url).hostname, name: p.name,
    url: p.url, status: p.status, fetchedAt: p.fetchedAt, error: p.error, latest: p.dates[0],
    count: new Set(Object.values(p.days).flatMap(Object.keys).filter(code => code !== p.base)).size });
}

const grants = await read("../grants/index");
for (const grant of grants.sources) {
  const source = GRANT_SOURCES.find(s => s.id === grant.id);
  const url = source.endpoint || source.home;
  feeds.push({ section: "grants", sourceId: grant.id, name: source.name, url,
    provider: new URL(url).hostname.replace(/^www\./, ""), status: grant.status,
    count: grant.count, fetchedAt: grant.fetchedAt, error: grant.error });
}
paths.grants = ["../grants/index.json"];
paths.employers = ["employers.json"];
await publish("index", { generated_at: new Date().toISOString(), paths, feeds });
for (const section of Object.keys(paths)) {
  const rows = feeds.filter(r => r.section === section && r.count && ["ok","snapshot"].includes(r.status));
  console.log(section, rows.length, "populated feeds,", new Set(rows.map(r => r.provider)).size, "providers");
}
