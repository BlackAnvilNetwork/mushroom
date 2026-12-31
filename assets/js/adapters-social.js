/** Public attention snapshots. Keep native charts separate from our within-feed rankings. */
import { clip, fetchJson, fetchText, stripHtml } from "./util.js";

const defaults = {
  categoryId: "trending", categoryLabel: "Trending", delivery: "snapshot_json",
  kind: "trend", ttlMinutes: 60, priority: 2,
};

function element(xml, tag) {
  return stripHtml(xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i"))?.[1] || "");
}

// Compare cumulative views only among sampled uploads within each channel.
function channel(platform, publisher, family, url, extract, language = "en") {
  return {
    ...defaults, id: "social_" + platform.toLowerCase() + "_" + publisher.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
    name: platform + " · " + publisher, providerFamily: family, language, url,
    async collect() {
      const rows = extract(await fetchText(url));
      const now = Date.now();
      const videos = new Map();
      for (const row of rows) {
        const age = now - Date.parse(row.timestamp);
        if (row.title && row.key && Number.isFinite(row.views) && row.views >= 0 && age >= 0 && age < 7 * 86400000) {
          videos.set(row.key, row);
        }
      }
      return [...videos.values()].sort((a, b) => b.views - a.views).slice(0, 8).map((video, index) => ({
        key: video.key, title: video.title, url: video.url, timestamp: video.timestamp,
        summary: `${video.views.toLocaleString("en-US")} views · #${index + 1} of ${videos.size} sampled ${publisher} uploads from the last seven days on ${platform}`,
        metrics: { views: video.views, sample_rank: index + 1, sample_size: videos.size },
        tags: [platform, publisher, "video", "views"],
      }));
    },
  };
}

function youtube(publisher, family, channelId, language) {
  const url = "https://www.youtube.com/feeds/videos.xml?channel_id=" + channelId;
  return channel("YouTube", publisher, family, url, xml => {
    const entries = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
    return entries.filter(item => element(item, "yt:channelId") === channelId).map(item => {
      const id = element(item, "yt:videoId");
      return {
        key: id, title: element(item, "title"), timestamp: element(item, "published"),
        views: Number(item.match(/<media:statistics\b[^>]*\bviews="(\d+)"/i)?.[1]),
        url: "https://www.youtube.com/watch?v=" + encodeURIComponent(id),
      };
    });
  }, language);
}

function rumble(publisher, family, handle) {
  const url = "https://rumble.com/c/" + handle;
  return channel("Rumble", publisher, family, url, html => {
    const grids = html.matchAll(/<rum-videos-grid>\s*<script type="application\/json">([\s\S]*?)<\/script>/gi);
    const rows = [];
    for (const [, json] of grids) {
      for (const video of JSON.parse(json).items || []) {
        if (video.object_type !== "video" || video.visibility !== "public" || video.is_age_restricted ||
            video.live_placeholder || video.by?.url?.toLowerCase() !== url.toLowerCase() ||
            !/^\/v[\w-]+.*\.html$/.test(video.relative_url)) continue;
        rows.push({
          key: video.id, title: stripHtml(video.title), timestamp: video.upload_date,
          views: video.views, url: "https://rumble.com" + video.relative_url,
        });
      }
    }
    return rows;
  });
}

function bluesky(actor) {
  const url = "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=" + actor + "&limit=30&filter=posts_no_replies";
  return {
    ...defaults, id: "social_bsky_" + actor.replaceAll(".", "_"), name: "Bluesky · " + actor, providerFamily: actor, url,
    async collect() {
      const { feed } = await fetchJson(url);
      const now = Date.now();
      const posts = feed.map(item => item.post).filter(post => {
        const time = Date.parse(post.record?.createdAt);
        return post.author?.handle === actor && post.record.text?.trim() && post.uri &&
          time <= now && time >= now - 7 * 86400000 && Number.isFinite(post.likeCount);
      });
      return posts.sort((a, b) => b.likeCount - a.likeCount).slice(0, 8).map((post, index) => ({
        key: post.uri, title: clip(post.record.text, 150),
        url: "https://bsky.app/profile/" + post.author.did + "/post/" + post.uri.split("/").at(-1),
        timestamp: post.record.createdAt,
        summary: `${post.likeCount} likes · #${index + 1} of ${posts.length} sampled posts by ${actor} from the last seven days`,
        metrics: { likes: post.likeCount, reposts: post.repostCount, replies: post.replyCount, sample_rank: index + 1, sample_size: posts.length },
        tags: [actor, "Bluesky", "likes"],
      }));
    },
  };
}

function google(country) {
  return {
    ...defaults, id: "google_trends_" + country.toLowerCase(), name: "Google Trends · " + country, providerFamily: "google",
    url: "https://trends.google.com/trending/rss?geo=" + country,
    async collect() {
      const rss = await fetchText(this.url);
      return (rss.match(/<item\b[\s\S]*?<\/item>/gi) || []).flatMap(item => {
        const query = element(item, "title");
        const traffic = element(item, "ht:approx_traffic");
        if (!query || !traffic) return [];
        return [{
          key: query, title: query + " · " + country, timestamp: element(item, "pubDate"),
          url: "https://trends.google.com/trends/explore?geo=" + country + "&q=" + encodeURIComponent(query),
          summary: traffic + " searches · Google Trends · " + country, tags: ["Google Trends", "search", country],
          metrics: { traffic, search_market: country },
        }];
      }).slice(0, 10);
    },
  };
}

function wikipedia(language) {
  const base = "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/" + language + ".wikipedia/all-access/";
  return {
    ...defaults, id: "wiki_trend_" + language, name: "Wikipedia · " + language, language,
    providerFamily: "wikipedia", ttlMinutes: 720, url: base,
    async collect() {
      // Daily rollups may take more than one day. Keep the actual source date.
      for (const offset of [1, 2, 3]) {
        const date = new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
        let data;
        try {
          data = await fetchJson(base + date.replaceAll("-", "/"));
        } catch (error) {
          if (error.status === 404) continue;
          throw error;
        }
        const day = data.items?.[0];
        if (!day?.articles || [day.year, day.month, day.day].join("-") !== date) continue;
        return day.articles.filter(row => row.article && !row.article.includes(":") && row.rank > 1 &&
          !/^(Main_Page|Pagina_principale|Página_principal|Accueil|Заглавная_страница|Hoofdpagina|Strona_główna|首頁|首页|Halaman_Utama|Ana_Sayfa|الصفحة_الرئيسية|मुखपृष्ठ|대문)$/i.test(row.article))
          .slice(0, 16).map(row => ({
            key: row.article, title: row.article.replaceAll("_", " "), timestamp: date,
            summary: `${row.views.toLocaleString("en-US")} pageviews · #${row.rank} on ${language}.wikipedia · ${date} UTC`,
            url: "https://" + language + ".wikipedia.org/wiki/" + encodeURIComponent(row.article),
            metrics: { views: row.views, rank: row.rank, period: date }, tags: ["Wikipedia", language, "pageviews"],
          }));
      }
      throw new Error("No completed Wikipedia day available");
    },
  };
}

function stackExchange(site) {
  return {
    ...defaults, id: "stack_hot_" + site, name: "Stack Exchange · " + site, providerFamily: "stackexchange",
    url: "https://api.stackexchange.com/2.3/questions?order=desc&sort=hot&site=" + site + "&pagesize=20",
    async collect() {
      const { items } = await fetchJson(this.url);
      return items.map(row => ({
        key: row.question_id, title: stripHtml(row.title), timestamp: new Date(row.creation_date * 1000).toISOString(),
        url: row.link, tags: ["Stack Exchange", site, ...row.tags],
        summary: `${site} hot questions · ${row.view_count} views · ${row.answer_count} answers · ${stripHtml(row.owner?.display_name || "community")} · ${row.content_license}`,
        metrics: { views: row.view_count, answers: row.answer_count, score: row.score, last_activity: row.last_activity_date },
      }));
    },
  };
}

export const SOCIAL_ADAPTERS = [
  youtube("Fox News", "foxnews.com", "UCXIJgqnII2ZOINSWNOGFThA"),
  youtube("MS NOW", "ms.now", "UCaXkIU1QidjPwiAYu6GcHjg"),
  youtube("Newsmax", "newsmax.com", "UCx6h-dWzJ5NpAlja1YsApdg"),
  youtube("CNN", "cnn.com", "UCupvZG-5ko_eiXAupbDfxWw"),
  youtube("The Young Turks", "tyt.com", "UC1yBKRuGpC1tSM73A0ZjYjQ"),
  youtube("Ben Shapiro", "dailywire.com", "UCnQC_G5Xsjhp9fEJKuIcrSw"),
  youtube("David Pakman", "davidpakman.com", "UCvixJtaXuNdMPUGdOPcY8Ag"),
  youtube("Tucker Carlson", "tuckercarlson.com", "UCGttrUON87gWfU6dMWm1fcA"),
  youtube("MeidasTouch", "meidasnews.com", "UC9r9HYFxEQOBXSopFS61ZWg"),
  youtube("Glenn Beck", "theblaze.com", "UCvqtzdcURSqNjY9RQEK4XmQ"),
  youtube("The Hill", "thehill.com", "UCPWXiRWZ29zrxPFIQT7eHSA"),
  youtube("Breaking Points", "breakingpoints.com", "UCDRIjKy6eZOvKtOELtTdeUA"),
  youtube("Reuters", "reuters.com", "UChqUTb7kYRX8-EiaN3XFrSQ"),
  youtube("CBC News", "cbc.ca", "UCuFFtHWoLl5fauMMD5Ww2jA"),
  youtube("BBC News", "bbc.com", "UC16niRr50-MSBwiO3YDb3RA"),
  youtube("France 24 English", "france24.com", "UCQfwfsi5VrQ8yKZ-UWmAEFg"),
  youtube("DW News", "dw.com", "UCknLrEdhRCp1aegoMqRaCZg"),
  youtube("Al Jazeera English", "aljazeera.com", "UCNye-wNBqNL5ZzHSJj3l8Bg"),
  youtube("Aaj Tak", "aajtak.in", "UCt4t-jeY85JegMlZ-E5UWtA", "hi"),
  youtube("Bloomberg Television", "bloomberg.com", "UCIALMKvObZNtJ6AmdCLP7Lg"),
  rumble("Steven Crowder", "louderwithcrowder.com", "StevenCrowder"),
  rumble("Dan Bongino", "bongino.com", "Bongino"),
  rumble("Russell Brand", "russellbrand.com", "russellbrand"),
  bluesky("nytimes.com"),
  bluesky("theguardian.com"),
  bluesky("thehill.com"),
  bluesky("apnews.com"),
  ...["CA", "MX", "BR", "AR", "AU", "NZ", "IN", "ID", "JP", "KR", "NG", "ZA", "EG", "FR", "DE", "IT", "ES", "PL", "TR", "PH"].map(google),
  ...["fr", "pt", "it", "ar", "hi", "zh", "id", "ko", "tr", "pl", "ru", "nl"].map(wikipedia),
  ...["politics", "economics", "money", "law", "ai", "datascience", "softwareengineering", "space"].map(stackExchange),
  {
    ...defaults, id: "social_peertube", name: "PeerTube.tv · trending videos", providerFamily: "peertube.tv",
    url: "https://peertube.tv/api/v1/videos?sort=-trending&count=30",
    async collect() {
      const { data } = await fetchJson(this.url);
      return data.filter(v => v.nsfw === false && v.privacy?.id === 1 && !v.isLive).map(v => ({
        key: v.uuid, title: stripHtml(v.name), timestamp: v.publishedAt, url: v.url,
        summary: `Trending on PeerTube.tv · ${v.views} views · ${v.likes} likes`,
        metrics: { views: v.views, likes: v.likes, comments: v.comments }, language: v.language?.id,
        tags: ["PeerTube", "video", v.category?.label].filter(Boolean),
      }));
    },
  },
  {
    ...defaults, id: "social_dev_top_week", name: "DEV Community · top this week", providerFamily: "dev.to",
    url: "https://dev.to/api/articles?top=7&per_page=30",
    async collect() {
      const articles = await fetchJson(this.url);
      return articles.map(row => ({
        key: row.id, title: stripHtml(row.title), timestamp: row.published_at, url: row.url,
        summary: `DEV weekly top · ${row.public_reactions_count} reactions · ${row.comments_count} comments`,
        metrics: { reactions: row.public_reactions_count, comments: row.comments_count },
        tags: ["DEV", ...row.tag_list],
      }));
    },
  },
];
