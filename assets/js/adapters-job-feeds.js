import { canonicalUrl, fetchJson, fetchText, parseFeed, stripHtml } from "./util.js";

const defaults = {
  kind: "job", categoryId: "jobs", categoryLabel: "Jobs", delivery: "snapshot_json",
  priority: 2, ttlMinutes: 360,
};

function jobFeed(id, name, url, section) {
  return {
    ...defaults, id, name, url,
    async collect() {
      const rows = parseFeed(await fetchText(url));
      const now = Date.now();
      return rows.filter(row => {
        const age = now - Date.parse(row.date);
        return row.link.startsWith("https://") && age >= 0 && age < 45 * 86400000;
      }).slice(0, 40).map(row => ({
        key: canonicalUrl(row.link), title: stripHtml(row.title), timestamp: row.date,
        url: row.link, summary: stripHtml(row.summary || section), tags: [section, "jobs"],
        metrics: { time_basis: "published" },
      }));
    },
  };
}

export const JOB_FEEDS = [
  jobFeed("jobs_wordpress", "WordPress Jobs", "https://jobs.wordpress.net/feed/", "WordPress"),
  jobFeed("jobs_nodesk", "NoDesk", "https://nodesk.co/remote-jobs/index.xml", "Remote"),
  jobFeed("jobs_realwork", "Real Work From Anywhere", "https://www.realworkfromanywhere.com/rss.xml", "Remote"),
  jobFeed("jobs_cryptocurrency", "Cryptocurrency Jobs", "https://cryptocurrencyjobs.co/index.xml", "Blockchain"),
  {
    ...defaults, id: "jobs_working_nomads", name: "Working Nomads",
    url: "https://www.workingnomads.com/api/exposed_jobs/",
    async collect() {
      const data = await fetchJson(this.url);
      return data.filter(r => r.company_name && r.pub_date && r.url && r.title).map(r => ({
        key: r.url, title: stripHtml(r.title) + " · " + r.company_name,
        url: r.url, timestamp: r.pub_date, tags: [r.category_name, "Remote"],
        summary: [r.location, r.category_name, r.tags].filter(Boolean).join(" · "),
        metrics: { employer: r.company_name, location: r.location, workplace: "Remote" },
      }));
    },
  },
  {
    ...defaults, id: "jobs_nyc", name: "NYC Open Data · external vacancies",
    url: "https://data.cityofnewyork.us/resource/kpav-sd4t.json?$limit=100",
    async collect() {
      const data = await fetchJson(this.url);
      return data.filter(row => row.posting_type === "External" && row.job_id && row.posting_date &&
        row.business_title && (!row.post_until || Date.parse(row.post_until + " 23:59:59 UTC") > Date.now()))
        .map(row => {
          const pay = row.salary_range_from && row.salary_range_to
            ? "USD " + row.salary_range_from + "–" + row.salary_range_to + " " + row.salary_frequency : "";
          return {
            key: row.job_id, title: row.business_title + " · " + row.agency, timestamp: row.posting_date.slice(0, 10),
            url: "https://data.cityofnewyork.us/resource/kpav-sd4t.json?job_id=" + encodeURIComponent(row.job_id),
            tags: ["New York", row.job_category, row.agency], geo: { country: "US" },
            summary: [row.work_location, pay, row.post_until && "Closes " + row.post_until].filter(Boolean).join(" · "),
            metrics: { posting_id: row.job_id, employer: row.agency, compensation: pay, location: row.work_location,
              deadline: row.post_until && new Date(Date.parse(row.post_until + " 23:59:59 UTC")).toISOString() },
          };
        });
    },
  },
];
