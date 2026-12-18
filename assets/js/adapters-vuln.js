/** Keyless vulnerability and threat adapters. Snapshot sources are fetched by the seed tooling. */

import { clip, fetchJson, fetchText, parseFeed, stripHtml } from "./util.js";

const P = {
  tech: ["tech", "Tech / AI"],
};

function adapter(spec) {
  const [categoryId, categoryLabel] = P[spec.pillar || "tech"];
  return {
    ttlMinutes: 30,
    kind: "alert",
    delivery: "browser_direct",
    priority: 2,
    license: "",
    pillar: "tech",
    ...spec,
    categoryId,
    categoryLabel,
  };
}

function rss(spec) {
  return adapter({
    kind: "article",
    async collect() {
      const xml = await fetchText(this.url, { timeout: 30000 });
      return parseFeed(xml)
        .slice(0, spec.limit || 12)
        .map((item) => ({
          title: item.title,
          summary: item.summary || item.title,
          soundByte: clip(item.summary || item.title, 180),
          url: item.link,
          timestamp: item.date,
          tags: spec.tags || [],
          kind: "article",
          key: item.link || item.title,
        }));
    },
    ...spec,
  });
}

function euvdTitle(row) {
  const alias = String(row.aliases || "")
    .split(/\s+/)
    .find((id) => /^CVE-/.test(id));
  const desc = clip(stripHtml(row.description || row.id), 140);
  return `${alias || row.id}: ${desc}`;
}

function euvdRows(payload) {
  const rows = Array.isArray(payload) ? payload : payload.items || [];
  return rows.slice(0, 20).map((row) => ({
    title: euvdTitle(row),
    summary: clip(stripHtml(row.description || row.id), 280),
    soundByte: clip(stripHtml(row.description || row.id), 180),
    url: `https://euvd.enisa.europa.eu/vulnerability/${row.id}`,
    timestamp: row.dateUpdated || row.datePublished,
    tags: ["euvd", "security"],
    kind: "alert",
    metrics: {
      cvss: Number.isFinite(Number(row.baseScore)) ? Number(row.baseScore) : null,
      epss: Number.isFinite(Number(row.epss)) && Number(row.epss) > 0 ? Number(row.epss) / (Number(row.epss) > 1 ? 100 : 1) : null,
    },
    key: row.id,
  }));
}

export const VULN_ADAPTERS = [
  adapter({
    id: "euvd_exploited",
    name: "EUVD exploited vulnerabilities",
    priority: 1,
    delivery: "snapshot_json",
    url: "https://euvdservices.enisa.europa.eu/api/search?exploited=true&size=20&page=0",
    async collect() {
      return euvdRows(await fetchJson(this.url, { timeout: 30000 }));
    },
  }),
  adapter({
    id: "euvd_critical",
    name: "EUVD critical vulnerabilities",
    delivery: "snapshot_json",
    url: "https://euvdservices.enisa.europa.eu/api/search?fromScore=9&toScore=10&size=20&page=0",
    async collect() {
      try {
        return euvdRows(await fetchJson(this.url, { timeout: 30000 }));
      } catch {
        return euvdRows(await fetchJson("https://euvdservices.enisa.europa.eu/api/criticalvulnerabilities", { timeout: 30000 }));
      }
    },
  }),
  adapter({
    id: "feodo_c2",
    name: "Feodo Tracker C2 hosts",
    priority: 1,
    delivery: "snapshot_json",
    ttlMinutes: 60,
    url: "https://feodotracker.abuse.ch/downloads/ipblocklist.json",
    async collect() {
      const rows = await fetchJson(this.url);
      return (Array.isArray(rows) ? rows : [])
        .slice()
        .sort((a, b) => Number(b.status === "online") - Number(a.status === "online") || String(b.last_online || "").localeCompare(String(a.last_online || "")))
        .slice(0, 20)
        .map((row) => ({
          title: `${row.malware || "Malware"} C2 ${row.ip_address}:${row.port}`,
          summary: `${row.status || "unknown"} · ${row.as_name || "AS unknown"} · ${row.country || ""} · last online ${row.last_online || "n/a"}`,
          soundByte: `${row.malware || "Malware"} command-and-control host ${row.ip_address}`,
          url: `https://feodotracker.abuse.ch/browse/host/${row.ip_address}/`,
          timestamp: row.last_online || row.first_seen,
          tags: ["feodo", "c2", row.malware, row.status].filter(Boolean),
          kind: "alert",
          metrics: { port: row.port, online: row.status === "online" },
          key: `${row.ip_address}:${row.port}`,
        }));
    },
  }),
  rss({
    id: "cccs_alerts",
    name: "Canadian Centre for Cyber Security",
    url: "https://www.cyber.gc.ca/api/cccs/atom/v1/get?feed=alerts_advisories&lang=en",
    tags: ["cccs", "security", "canada"],
    limit: 12,
  }),
  rss({
    id: "news_therecord",
    name: "The Record",
    url: "https://therecord.media/feed",
    tags: ["security", "therecord"],
    limit: 12,
  }),
  rss({
    id: "news_securityweek",
    name: "SecurityWeek",
    delivery: "snapshot_json",
    url: "https://www.securityweek.com/feed/",
    tags: ["security", "securityweek"],
    limit: 12,
  }),
  rss({
    id: "sans_isc_diary",
    name: "SANS ISC diary",
    delivery: "snapshot_json",
    url: "https://isc.sans.edu/rssfeed.xml",
    tags: ["sans", "isc", "security"],
    limit: 10,
  }),
  rss({
    id: "msrc_update_guide",
    name: "Microsoft Security Update Guide",
    delivery: "snapshot_json",
    ttlMinutes: 120,
    url: "https://api.msrc.microsoft.com/update-guide/rss",
    tags: ["msrc", "microsoft", "cve"],
    limit: 16,
  }),
];
