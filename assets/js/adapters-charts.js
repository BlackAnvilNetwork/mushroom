import { fetchJson, stripHtml } from "./util.js";

const defaults = {
  categoryId: "trending", categoryLabel: "Trending", delivery: "snapshot_json",
  kind: "trend", ttlMinutes: 180, priority: 2,
};

function appleChart(genre, label) {
  return {
    ...defaults, id: "podcast_chart_" + genre, name: "Apple Podcasts US · " + label,
    url: "https://itunes.apple.com/us/rss/toppodcasts/limit=30/genre=" + genre + "/json",
    async collect() {
      const { feed } = await fetchJson(this.url);
      return feed.entry.map((row, index) => ({
        key: row.id.attributes["im:id"], url: row.id.label, title: row["im:name"].label,
        timestamp: feed.updated.label, summary: "#" + (index + 1) + " in " + label + " · " + row["im:artist"].label,
        metrics: { rank: index + 1, time_basis: "chart update", country: "US", chart: label },
        tags: ["Podcasts", label, "US"],
      }));
    },
  };
}

function publication(id, name, domain) {
  return {
    ...defaults, id: "newsletter_" + id, name: "Substack · " + name, providerFamily: domain,
    url: "https://www." + domain + "/api/v1/posts?limit=20&sort=top",
    async collect() {
      const { posts } = await fetchJson(this.url);
      return posts.filter(row => row.title && row.canonical_url && row.post_date &&
        Date.parse(row.post_date) >= Date.now() - 30 * 86400000 && Number.isFinite(row.reactions?.["❤"]))
        .sort((a, b) => b.reactions["❤"] - a.reactions["❤"]).slice(0, 8)
        .map(row => ({
          key: row.id, title: stripHtml(row.title), timestamp: row.post_date, url: row.canonical_url,
          summary: name + " · " + row.reactions["❤"] + " likes among sampled posts" +
            (row.audience === "only_subscribers" ? " · Subscribers only" : ""),
          metrics: { likes: row.reactions["❤"], comments: row.comment_count, audience: row.audience },
          tags: ["Substack", name, "commentary"],
        }));
    },
  };
}

export const CHART_ADAPTERS = [
  appleChart(1527, "Politics"),
  appleChart(1530, "News Commentary"),
  publication("bulwark", "The Bulwark", "thebulwark.com"),
  publication("free_press", "The Free Press", "thefp.com"),
  publication("silver", "Silver Bulletin", "natesilver.net"),
  publication("racket", "Racket News", "racket.news"),
];
