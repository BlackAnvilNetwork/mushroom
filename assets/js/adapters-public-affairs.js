import { canonicalUrl, fetchText, parseFeed } from "./util.js";

// Format describes the feed. A mixed feed may include both reporting and opinion.
function publication(id, publisher, format, coverage, url) {
  const domain = new URL(url).hostname.replace(/^(www|moxie)\./, "");
  return {
    id, name: publisher + " · " + format, url,
    categoryId: "trending", categoryLabel: "Trending", kind: "article",
    delivery: "snapshot_json", priority: 2, ttlMinutes: 60,
    providerFamily: domain, language: "en",
    async collect() {
      const rows = parseFeed(await fetchText(url));
      const now = Date.now();
      const items = new Map();
      for (const row of rows) {
        const published = Date.parse(row.date);
        if (!Number.isFinite(published) || published > now || !URL.canParse(row.link)) continue;
        const target = new URL(row.link);
        if (!["https:", "http:"].includes(target.protocol)) continue;
        if (target.hostname !== domain && !target.hostname.endsWith("." + domain)) continue;
        const link = canonicalUrl(row.link);
        if (items.has(link)) continue;
        const section = /\/(opinion|editorials?|commentary|columns?)\//i.test(target.pathname)
          ? "commentary" : format;
        items.set(link, {
          key: link, title: row.title, url: link, timestamp: row.date,
          tags: [publisher, coverage, section], kind: section === "commentary" ? "commentary" : "article",
        });
      }
      // Keep large feeds from crowding out smaller publishers.
      return [...items.values()].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 6);
    },
  };
}

export const PUBLIC_AFFAIRS_ADAPTERS = [
  publication("news_examiner", "Washington Examiner", "news", "US national",
    "https://www.washingtonexaminer.com/news/feed/"),
  publication("news_center_square", "The Center Square", "news", "State policy",
    "https://www.thecentersquare.com/search/?f=rss&t=article&c=national&l=20&s=start_time&sd=desc"),
  publication("news_dispatch", "The Dispatch", "mixed", "Politics and analysis",
    "https://thedispatch.com/feed/"),
  publication("news_american_conservative", "The American Conservative", "commentary", "Foreign policy",
    "https://www.theamericanconservative.com/feed/"),
  publication("news_just_the_news", "Just the News", "mixed", "Government",
    "https://justthenews.com/rss.xml"),
  publication("news_daily_caller", "The Daily Caller", "mixed", "US politics",
    "https://dailycaller.com/feed/"),
  publication("news_carolina_journal", "Carolina Journal", "mixed", "North Carolina",
    "https://www.carolinajournal.com/feed/"),
  publication("news_christian_post", "The Christian Post", "mixed", "Religion and society",
    "https://www.christianpost.com/rss"),
  publication("news_fox_politics", "Fox News Politics", "news", "US politics",
    "https://moxie.foxnews.com/google-publisher/politics.xml"),
  publication("news_ny_post", "New York Post", "news", "US national",
    "https://nypost.com/us-news/feed/"),
  publication("news_daily_signal", "The Daily Signal", "mixed", "Public policy",
    "https://www.dailysignal.com/feed/"),
  publication("news_federalist", "The Federalist", "commentary", "Politics and culture",
    "https://thefederalist.com/feed/"),
  publication("news_college_fix", "The College Fix", "mixed", "Higher education",
    "https://www.thecollegefix.com/feed/"),
  publication("news_daily_wire", "The Daily Wire", "mixed", "US politics",
    "https://www.dailywire.com/feeds/rss.xml"),
  publication("news_blaze", "Blaze Media", "mixed", "US politics",
    "https://www.theblaze.com/feeds/feed.rss"),
  publication("news_florida_voice", "Florida's Voice", "mixed", "Florida",
    "https://flvoicenews.com/feed/"),
  publication("news_tennessee_star", "Tennessee Star", "mixed", "Tennessee",
    "https://tennesseestar.com/feed/"),
  publication("news_maine_wire", "The Maine Wire", "mixed", "Maine",
    "https://www.themainewire.com/feed/"),
];
