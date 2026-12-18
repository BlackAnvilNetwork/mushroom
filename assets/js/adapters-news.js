/** News / wire-service adapters: RSS and Atom snapshot_json sources fetched by the seed tooling (not browser-direct). */

import { clip, fetchText, parseFeed } from "./util.js";

const P = {
  business: ["business", "Business"],
  tech: ["tech", "Tech / AI"],
  markets: ["markets", "Markets / Crypto"],
  trending: ["trending", "Trending"],
  world: ["world", "World / Earth"],
  jobs: ["jobs", "Jobs"],
};

function adapter(spec) {
  const [categoryId, categoryLabel] = P[spec.pillar];
  return {
    ttlMinutes: 15,
    kind: "article",
    delivery: "browser_direct",
    priority: 2,
    license: "",
    ...spec,
    categoryId,
    categoryLabel,
  };
}

function rss(spec) {
  return adapter({
    kind: "article",
    priority: 2,
    async collect() {
      const xml = await fetchText(this.url);
      return parseFeed(xml)
        .slice(0, spec.limit || 12)
        .map((item) => ({
          title: item.title,
          summary: item.summary || item.title,
          soundByte: clip(item.summary || item.title, 180),
          url: item.link,
          timestamp: item.date,
          tags: spec.tags || [],
          kind: spec.kind || "article",
          key: item.link || item.title,
        }));
    },
    ...spec,
  });
}

function news(spec) {
  return rss({ delivery: "snapshot_json", limit: 12, ...spec });
}

export const NEWS_ADAPTERS = [
  news({ id: "news_bbc_africa", name: "BBC Africa", pillar: "world", url: "https://feeds.bbci.co.uk/news/world/africa/rss.xml", tags: ["bbc", "africa", "world-news"] }),
  news({ id: "news_bbc_asia", name: "BBC Asia", pillar: "world", url: "https://feeds.bbci.co.uk/news/world/asia/rss.xml", tags: ["bbc", "asia", "world-news"] }),
  news({ id: "news_bbc_europe", name: "BBC Europe", pillar: "world", url: "https://feeds.bbci.co.uk/news/world/europe/rss.xml", tags: ["bbc", "europe", "world-news"] }),
  news({ id: "news_bbc_latam", name: "BBC Latin America", pillar: "world", url: "https://feeds.bbci.co.uk/news/world/latin_america/rss.xml", tags: ["bbc", "latin-america", "world-news"] }),
  news({ id: "news_bbc_middle_east", name: "BBC Middle East", pillar: "world", url: "https://feeds.bbci.co.uk/news/world/middle_east/rss.xml", tags: ["bbc", "middle-east", "world-news"] }),
  news({ id: "news_guardian_uk", name: "Guardian UK", pillar: "trending", priority: 3, url: "https://www.theguardian.com/uk/rss", tags: ["guardian", "uk"], limit: 10 }),
  news({ id: "news_npr_politics", name: "NPR Politics", pillar: "trending", url: "https://feeds.npr.org/1014/rss.xml", tags: ["npr", "politics"] }),
  news({ id: "news_npr_world", name: "NPR World", pillar: "world", url: "https://feeds.npr.org/1004/rss.xml", tags: ["npr", "world-news"] }),
  news({ id: "news_skynews_world", name: "Sky News World", pillar: "trending", url: "https://feeds.skynews.com/feeds/rss/world.xml", tags: ["skynews", "world-news"] }),
  news({ id: "news_wapo_world", name: "Washington Post World", pillar: "trending", priority: 1, url: "https://feeds.washingtonpost.com/rss/world", tags: ["washington-post", "world-news"] }),
  news({ id: "news_hn_frontpage", name: "Hacker News front page (hnrss)", pillar: "tech", priority: 1, url: "https://hnrss.org/frontpage", tags: ["hacker-news", "tech"] }),
  news({ id: "news_hn_newest", name: "Hacker News newest (hnrss)", pillar: "tech", priority: 3, url: "https://hnrss.org/newest", tags: ["hacker-news", "tech"], limit: 10 }),
  news({ id: "news_krebs", name: "Krebs on Security", pillar: "tech", url: "https://krebsonsecurity.com/feed/", tags: ["security", "krebs"] }),
  news({ id: "news_un_news", name: "UN News", pillar: "world", priority: 1, url: "https://news.un.org/feed/subscribe/en/news/all/rss.xml", tags: ["un", "world-news"] }),
  news({ id: "news_un_press", name: "UN Press", pillar: "world", url: "https://www.un.org/press/en/rss.xml", tags: ["un", "press"] }),
  news({ id: "news_phys_org", name: "Phys.org", pillar: "tech", priority: 3, url: "https://phys.org/rss-feed/", tags: ["science", "physics"], limit: 10 }),
  news({ id: "news_arxiv_cs_cl", name: "arXiv cs.CL", pillar: "tech", priority: 3, url: "https://rss.arxiv.org/rss/cs.CL", tags: ["arxiv", "nlp", "preprint"], limit: 10 }),
  news({ id: "news_arxiv_cs_cr", name: "arXiv cs.CR", pillar: "tech", priority: 3, url: "https://rss.arxiv.org/rss/cs.CR", tags: ["arxiv", "security", "preprint"], limit: 10 }),
  news({ id: "news_arxiv_cs_cv", name: "arXiv cs.CV", pillar: "tech", priority: 3, url: "https://rss.arxiv.org/rss/cs.CV", tags: ["arxiv", "vision", "preprint"], limit: 10 }),
  news({ id: "news_arxiv_cs_lg", name: "arXiv cs.LG", pillar: "tech", url: "https://rss.arxiv.org/rss/cs.LG", tags: ["arxiv", "machine-learning", "preprint"], limit: 10 }),
  news({ id: "news_arxiv_econ", name: "arXiv econ", pillar: "business", priority: 3, url: "https://rss.arxiv.org/rss/econ", tags: ["arxiv", "economics", "preprint"], limit: 10 }),
  news({ id: "news_arxiv_physics", name: "arXiv physics", pillar: "world", priority: 3, url: "https://rss.arxiv.org/rss/physics", tags: ["arxiv", "physics", "preprint"], limit: 10 }),
  news({ id: "news_arxiv_q_bio", name: "arXiv q-bio", pillar: "world", priority: 3, url: "https://rss.arxiv.org/rss/q-bio", tags: ["arxiv", "biology", "preprint"], limit: 10 }),
  news({ id: "news_dw_business", name: "DW Business", pillar: "business", url: "https://rss.dw.com/rdf/rss-en-bus", tags: ["dw", "business"] }),
  news({ id: "news_dw_world", name: "DW World", pillar: "world", priority: 1, url: "https://rss.dw.com/rdf/rss-en-world", tags: ["dw", "world-news"] }),
  news({ id: "news_nyt_africa", name: "NYT Africa", pillar: "world", url: "https://rss.nytimes.com/services/xml/rss/nyt/Africa.xml", tags: ["nyt", "africa", "world-news"] }),
  news({ id: "news_nyt_americas", name: "NYT Americas", pillar: "world", url: "https://rss.nytimes.com/services/xml/rss/nyt/Americas.xml", tags: ["nyt", "americas", "world-news"] }),
  news({ id: "news_nyt_europe", name: "NYT Europe", pillar: "world", url: "https://rss.nytimes.com/services/xml/rss/nyt/Europe.xml", tags: ["nyt", "europe", "world-news"] }),
  news({ id: "news_nyt_middle_east", name: "NYT Middle East", pillar: "world", url: "https://rss.nytimes.com/services/xml/rss/nyt/MiddleEast.xml", tags: ["nyt", "middle-east", "world-news"] }),
  news({ id: "news_nyt_science", name: "NYT Science", pillar: "world", priority: 3, url: "https://rss.nytimes.com/services/xml/rss/nyt/Science.xml", tags: ["nyt", "science"] }),
  news({ id: "news_nyt_technology", name: "NYT Technology", pillar: "tech", url: "https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml", tags: ["nyt", "tech"] }),
  news({ id: "news_nyt_world", name: "NYT World", pillar: "trending", priority: 1, url: "https://rss.nytimes.com/services/xml/rss/nyt/World.xml", tags: ["nyt", "world-news"] }),
  news({ id: "news_politico_congress", name: "Politico Congress", pillar: "trending", url: "https://rss.politico.com/congress.xml", tags: ["politico", "congress", "us-politics"] }),
  news({ id: "news_ieee_spectrum", name: "IEEE Spectrum", pillar: "tech", url: "https://spectrum.ieee.org/feeds/feed.rss", tags: ["ieee", "engineering"] }),
  news({ id: "news_techcrunch_ai", name: "TechCrunch AI", pillar: "tech", url: "https://techcrunch.com/category/artificial-intelligence/feed/", tags: ["techcrunch", "ai"] }),
  news({ id: "news_techcrunch_security", name: "TechCrunch Security", pillar: "tech", priority: 3, url: "https://techcrunch.com/category/security/feed/", tags: ["techcrunch", "security"], limit: 10 }),
  news({ id: "news_toi_world", name: "Times of India World", pillar: "world", priority: 3, url: "https://timesofindia.indiatimes.com/rssfeeds/296589292.cms", tags: ["times-of-india", "india", "world-news"] }),
  news({ id: "news_abc_au_business", name: "ABC Australia Business", pillar: "business", priority: 3, url: "https://www.abc.net.au/news/feed/2942460/rss.xml", tags: ["abc-au", "australia", "business"], limit: 10 }),
  news({ id: "news_abc_au_politics", name: "ABC Australia Politics", pillar: "trending", priority: 3, url: "https://www.abc.net.au/news/feed/45910/rss.xml", tags: ["abc-au", "australia", "politics"], limit: 10 }),
  news({ id: "news_amnesty", name: "Amnesty International", pillar: "world", priority: 3, url: "https://www.amnesty.org/en/feed/", tags: ["amnesty", "human-rights"] }),
  news({ id: "news_bleepingcomputer", name: "BleepingComputer", pillar: "tech", url: "https://www.bleepingcomputer.com/feed/", tags: ["security", "bleepingcomputer"] }),
  news({ id: "news_cell", name: "Cell current issue", pillar: "tech", priority: 3, url: "https://www.cell.com/cell/current.rss", tags: ["cell", "biology", "journal"], limit: 10 }),
  news({ id: "news_cna_asia", name: "CNA (Channel NewsAsia)", pillar: "world", url: "https://www.channelnewsasia.com/rssfeeds/8395986", tags: ["cna", "asia", "world-news"] }),
  news({ id: "news_cnet", name: "CNET News", pillar: "tech", priority: 3, url: "https://www.cnet.com/rss/news/", tags: ["cnet", "consumer-tech"], limit: 10 }),
  news({ id: "news_darkreading", name: "Dark Reading", pillar: "tech", priority: 3, url: "https://www.darkreading.com/rss.xml", tags: ["security", "darkreading"], limit: 10 }),
  news({ id: "news_dod_news", name: "US Defense Department news", pillar: "world", priority: 3, url: "https://www.defense.gov/DesktopModules/ArticleCS/RSS.ashx?ContentType=1&Site=945&max=10", tags: ["defense", "us-government"] }),
  news({ id: "news_economist_business", name: "The Economist Business", pillar: "business", url: "https://www.economist.com/business/rss.xml", tags: ["economist", "business"] }),
  news({ id: "news_economist_finance", name: "The Economist Finance & Economics", pillar: "business", url: "https://www.economist.com/finance-and-economics/rss.xml", tags: ["economist", "economics"] }),
  news({ id: "news_economist_intl", name: "The Economist International", pillar: "world", url: "https://www.economist.com/international/rss.xml", tags: ["economist", "world-news"] }),
  news({ id: "news_economist_scitech", name: "The Economist Science & Technology", pillar: "tech", priority: 3, url: "https://www.economist.com/science-and-technology/rss.xml", tags: ["economist", "science"], limit: 10 }),
  news({ id: "news_economist_world_week", name: "The Economist The World This Week", pillar: "world", url: "https://www.economist.com/the-world-this-week/rss.xml", tags: ["economist", "world-news"] }),
  news({ id: "news_eff", name: "EFF updates", pillar: "tech", priority: 3, url: "https://www.eff.org/rss/updates.xml", tags: ["eff", "digital-rights"], limit: 10 }),
  news({ id: "news_euronews_world", name: "Euronews World", pillar: "world", priority: 1, url: "https://www.euronews.com/rss?format=mrss&level=theme&theme=world", tags: ["euronews", "world-news"] }),
  news({ id: "news_euronews_all", name: "Euronews top stories", pillar: "trending", url: "https://www.euronews.com/rss", tags: ["euronews", "europe"] }),
  news({ id: "news_foreign_affairs", name: "Foreign Affairs", pillar: "world", url: "https://www.foreignaffairs.com/rss.xml", tags: ["foreign-affairs", "geopolitics"] }),
  news({ id: "news_france24_africa", name: "France 24 Africa", pillar: "world", url: "https://www.france24.com/en/africa/rss", tags: ["france24", "africa", "world-news"] }),
  news({ id: "news_france24_europe", name: "France 24 Europe", pillar: "world", url: "https://www.france24.com/en/europe/rss", tags: ["france24", "europe", "world-news"] }),
  news({ id: "news_france24_middle_east", name: "France 24 Middle East", pillar: "world", url: "https://www.france24.com/en/middle-east/rss", tags: ["france24", "middle-east", "world-news"] }),
  news({ id: "news_ft_home", name: "Financial Times", pillar: "business", url: "https://www.ft.com/?format=rss", tags: ["ft", "markets"] }),
  news({ id: "news_hrw", name: "Human Rights Watch", pillar: "world", url: "https://www.hrw.org/rss/news", tags: ["hrw", "human-rights"] }),
  news({ id: "news_japantimes", name: "The Japan Times", pillar: "world", priority: 3, url: "https://www.japantimes.co.jp/feed/", tags: ["japan-times", "japan", "world-news"] }),
  news({ id: "news_doj_press", name: "DOJ press releases", pillar: "business", url: "https://www.justice.gov/news/rss?type=press_release&m=1", tags: ["doj", "us-government"] }),
  news({ id: "news_nasa_releases", name: "NASA news releases", pillar: "world", url: "https://www.nasa.gov/news-release/feed/", tags: ["nasa", "space"] }),
  news({ id: "news_nature_ml_intel", name: "Nature Machine Intelligence", pillar: "tech", priority: 3, url: "https://www.nature.com/natmachintell.rss", tags: ["nature", "ai", "journal"], limit: 10 }),
  news({ id: "news_nature_biotech", name: "Nature Biotechnology", pillar: "tech", priority: 3, url: "https://www.nature.com/nbt.rss", tags: ["nature", "biotech", "journal"], limit: 10 }),
  news({ id: "news_nature_climate", name: "Nature Climate Change", pillar: "world", priority: 3, url: "https://www.nature.com/nclimate.rss", tags: ["nature", "climate", "journal"] }),
  news({ id: "news_new_scientist", name: "New Scientist", pillar: "tech", priority: 3, url: "https://www.newscientist.com/feed/home/", tags: ["new-scientist", "science"], limit: 10 }),
  news({ id: "news_noaa", name: "NOAA news", pillar: "world", url: "https://www.noaa.gov/rss.xml", tags: ["noaa", "weather", "climate"] }),
  news({ id: "news_ohchr", name: "UN Human Rights (OHCHR)", pillar: "world", priority: 3, url: "https://www.ohchr.org/en/rss.xml", tags: ["ohchr", "un", "human-rights"] }),
  news({ id: "news_rferl", name: "Radio Free Europe / Radio Liberty", pillar: "world", url: "https://www.rferl.org/api/epiqq", tags: ["rferl", "eurasia", "world-news"] }),
  news({ id: "news_schneier", name: "Schneier on Security", pillar: "tech", priority: 3, url: "https://www.schneier.com/feed/atom/", tags: ["security", "schneier"], limit: 10 }),
  news({ id: "news_sciencedaily", name: "ScienceDaily Top Science", pillar: "tech", priority: 3, url: "https://www.sciencedaily.com/rss/top/science.xml", tags: ["sciencedaily", "science"], limit: 10 }),
  news({ id: "news_scmp_asia", name: "SCMP Asia", pillar: "world", url: "https://www.scmp.com/rss/91/feed", tags: ["scmp", "asia", "world-news"] }),
  news({ id: "news_scmp_china", name: "SCMP China", pillar: "world", url: "https://www.scmp.com/rss/4/feed", tags: ["scmp", "china"] }),
  news({ id: "news_scmp_business", name: "SCMP Business", pillar: "business", priority: 3, url: "https://www.scmp.com/rss/92/feed", tags: ["scmp", "business", "asia"], limit: 10 }),
  news({ id: "news_scmp_tech", name: "SCMP Tech", pillar: "tech", priority: 3, url: "https://www.scmp.com/rss/5/feed", tags: ["scmp", "tech", "china"], limit: 10 }),
  news({ id: "news_smh_world", name: "Sydney Morning Herald World", pillar: "world", priority: 3, url: "https://www.smh.com.au/rss/world.xml", tags: ["smh", "australia", "world-news"] }),
  news({ id: "news_straitstimes_world", name: "Straits Times World", pillar: "world", priority: 3, url: "https://www.straitstimes.com/news/world/rss.xml", tags: ["straits-times", "singapore", "world-news"] }),
  news({ id: "news_register_security", name: "The Register Security", pillar: "tech", priority: 3, url: "https://www.theregister.com/security/headlines.atom", tags: ["security", "theregister"], limit: 10 }),
  news({ id: "news_verge_science", name: "The Verge Science", pillar: "tech", priority: 3, url: "https://www.theverge.com/rss/science/index.xml", tags: ["verge", "science"], limit: 10 }),
  news({ id: "news_verge_tech", name: "The Verge Tech", pillar: "tech", priority: 3, url: "https://www.theverge.com/rss/tech/index.xml", tags: ["verge", "tech"], limit: 10 }),
  news({ id: "news_wired_business", name: "WIRED Business", pillar: "business", priority: 3, url: "https://www.wired.com/feed/category/business/latest/rss", tags: ["wired", "business"], limit: 10 }),
  news({ id: "news_wired_science", name: "WIRED Science", pillar: "tech", priority: 3, url: "https://www.wired.com/feed/category/science/latest/rss", tags: ["wired", "science"], limit: 10 }),
  news({ id: "news_wired_security", name: "WIRED Security", pillar: "tech", priority: 3, url: "https://www.wired.com/feed/category/security/latest/rss", tags: ["wired", "security"], limit: 10 }),
  news({ id: "news_wto", name: "WTO news", pillar: "business", priority: 3, url: "https://www.wto.org/library/rss/latest_news_e.xml", tags: ["wto", "trade"], limit: 10 }),
  news({ id: "news_hackernews_thn", name: "The Hacker News (security)", pillar: "tech", priority: 3, url: "https://feeds.feedburner.com/TheHackersNews", tags: ["security", "thehackernews"], limit: 10 }),
];
