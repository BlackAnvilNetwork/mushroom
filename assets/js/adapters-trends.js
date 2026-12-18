/** Keyless trend, creator, and chart adapters. Snapshot sources are fetched by the seed tooling. */

import { clip, fetchJson, fetchText, stripHtml } from "./util.js";

const P = {
  trending: ["trending", "Trending"],
};

function adapter(spec) {
  const [categoryId, categoryLabel] = P[spec.pillar || "trending"];
  return {
    ttlMinutes: 20,
    kind: "trend",
    delivery: "browser_direct",
    priority: 1,
    license: "",
    pillar: "trending",
    ...spec,
    categoryId,
    categoryLabel,
  };
}

function num(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function utcDay(daysAgo) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - daysAgo);
  const y = String(date.getUTCFullYear());
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return { y, m, d, stamp: `${y}${m}${d}`, iso: `${y}-${m}-${d}` };
}

function pctChange(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

function signedPct(value) {
  if (value == null) return "";
  const rounded = Math.round(value);
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

const WIKI_SKIP = /^(Main_Page|Hauptseite|Portada|メインページ|メインページ|Special:|Spezial:|Especial:|特別:|Wikipedia:|Portal:|File:|Datei:|Category:|Kategorie:|Help:|Template:)/;

async function wikiTop(project) {
  for (const days of [1, 2, 3]) {
    const day = utcDay(days);
    const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/${project}/all-access/${day.y}/${day.m}/${day.d}`;
    try {
      const json = await fetchJson(url, { timeout: 25000 });
      return { day, articles: json.items?.[0]?.articles || [] };
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  throw new Error(`${project} pageviews unavailable`);
}

async function wikiSeries(project, article, endStamp) {
  const start = utcDay(8);
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${project}/all-access/user/${encodeURIComponent(article)}/daily/${start.stamp}/${endStamp}`;
  try {
    const json = await fetchJson(url, { timeout: 20000 });
    return (json.items || []).map((row) => ({ stamp: String(row.timestamp || "").slice(0, 8), views: num(row.views) || 0 }));
  } catch {
    return [];
  }
}

function wikiHost(project) {
  if (project === "en.wikipedia") return "https://en.wikipedia.org/wiki/";
  if (project === "de.wikipedia") return "https://de.wikipedia.org/wiki/";
  if (project === "es.wikipedia") return "https://es.wikipedia.org/wiki/";
  if (project === "ja.wikipedia") return "https://ja.wikipedia.org/wiki/";
  return `https://${project}.org/wiki/`;
}

function wikiTrendAdapter(id, name, project, limit = 12) {
  return adapter({
    id,
    name,
    ttlMinutes: 60,
    async collect() {
      const { day, articles } = await wikiTop(project);
      const picked = articles.filter((row) => row.article && !WIKI_SKIP.test(row.article)).slice(0, limit);
      const rows = [];
      for (const article of picked) {
        const series = project === "en.wikipedia" ? await wikiSeries(project, article.article, day.stamp) : [];
        const latest = series.at(-1)?.views ?? article.views;
        const previous = series.length > 1 ? series.at(-2).views : null;
        const week = series.reduce((sum, row) => sum + row.views, 0);
        const change = pctChange(latest, previous);
        const title = article.article.replace(/_/g, " ");
        const movement = change == null ? "" : ` ${signedPct(change)} versus the day before.`;
        const weekText = week ? ` ${week.toLocaleString("en-US")} views across the last ${series.length} days.` : "";
        rows.push({
          title,
          summary: `${Number(article.views).toLocaleString("en-US")} views on ${day.iso}, rank ${article.rank}.${movement}${weekText}`,
          soundByte: `${title} drew ${Number(article.views).toLocaleString("en-US")} Wikipedia views.`,
          url: `${wikiHost(project)}${article.article}`,
          timestamp: `${day.iso}T00:00:00Z`,
          tags: ["wikipedia", project, "trend"],
          kind: "trend",
          metrics: {
            views: article.views,
            rank: article.rank,
            change_pct: change,
            week_views: week || null,
          },
          key: `${day.stamp}-${article.article}`,
        });
      }
      return rows;
    },
  });
}

function tagText(block, tag) {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? stripHtml(match[1]) : "";
}

function parseGoogleTrends(xml, geo) {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  return blocks.map((block) => {
    const title = tagText(block, "title");
    const traffic = tagText(block, "ht:approx_traffic") || tagText(block, "approx_traffic");
    const newsTitle = tagText(block, "ht:news_item_title") || tagText(block, "news_item_title");
    const newsUrl = tagText(block, "ht:news_item_url") || tagText(block, "news_item_url");
    const newsSource = tagText(block, "ht:news_item_source") || tagText(block, "news_item_source");
    const explore = `https://trends.google.com/trends/explore?geo=${geo}&q=${encodeURIComponent(title)}`;
    return {
      title: `${title} · ${geo}`,
      summary: clip([traffic ? `${traffic} searches` : "", newsTitle ? `${newsTitle}${newsSource ? ` · ${newsSource}` : ""}` : ""].filter(Boolean).join(". "), 280),
      soundByte: `${title} is trending in Google searches for ${geo}.`,
      url: newsUrl || explore,
      timestamp: tagText(block, "pubDate"),
      tags: ["google", "trends", geo],
      kind: "trend",
      metrics: { traffic: traffic || null },
      key: `${geo}-${title}`,
    };
  }).filter((row) => row.title && row.url);
}

function itunesEntries(json) {
  const entry = json.feed?.entry;
  if (!entry) return [];
  return Array.isArray(entry) ? entry : [entry];
}

function itunesChart(id, name, path, limit = 15) {
  return adapter({
    id,
    name,
    kind: "trend",
    url: `https://itunes.apple.com/${path}/limit=${limit}/json`,
    async collect() {
      const json = await fetchJson(this.url, { timeout: 25000 });
      return itunesEntries(json).slice(0, limit).map((entry, index) => {
        const title = entry["im:name"]?.label || entry.title?.label || "Untitled";
        const artist = entry["im:artist"]?.label || "";
        const genre = entry.category?.attributes?.label || "";
        const url = entry.id?.label || entry.link?.attributes?.href || "";
        const rank = index + 1;
        return {
          title: artist ? `${title} · ${artist}` : title,
          summary: clip([`#${rank} on ${name}`, genre, entry.summary?.label || entry["im:releaseDate"]?.label || ""].filter(Boolean).join(" · "), 280),
          soundByte: `${title}${artist ? ` by ${artist}` : ""} is #${rank} on ${name}.`,
          url,
          timestamp: entry["im:releaseDate"]?.label || new Date().toISOString(),
          tags: ["apple", "chart", genre].filter(Boolean),
          kind: "trend",
          metrics: { rank },
          key: `${id}-${entry.id?.attributes?.["im:id"] || url || title}`,
        };
      }).filter((row) => row.url);
    },
  });
}

async function bskyProfile(actor) {
  return fetchJson(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`, { timeout: 15000 });
}

async function bskyAuthorPosts(actor) {
  const json = await fetchJson(
    `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&limit=8&filter=posts_no_replies`,
    { timeout: 15000 },
  );
  return (json.feed || []).map((item) => item.post).filter(Boolean);
}

export const TREND_ADAPTERS = [
  adapter({
    id: "google_trends_gb",
    name: "Google Trends UK",
    delivery: "snapshot_json",
    url: "https://trends.google.com/trending/rss?geo=GB",
    async collect() {
      return parseGoogleTrends(await fetchText(this.url, { timeout: 25000 }), "GB");
    },
  }),
  wikiTrendAdapter("wiki_trend_en", "Wikipedia trend · English", "en.wikipedia", 12),
  wikiTrendAdapter("wiki_trend_de", "Wikipedia trend · German", "de.wikipedia", 8),
  wikiTrendAdapter("wiki_trend_es", "Wikipedia trend · Spanish", "es.wikipedia", 8),
  wikiTrendAdapter("wiki_trend_ja", "Wikipedia trend · Japanese", "ja.wikipedia", 8),
  adapter({
    id: "mastodon_tag_velocity",
    name: "Mastodon tag movement",
    url: "https://mastodon.social/api/v1/trends/tags?limit=12",
    async collect() {
      const rows = await fetchJson(this.url);
      return (Array.isArray(rows) ? rows : []).slice(0, 12).map((tag) => {
        const history = tag.history || [];
        const latest = num(history[0]?.uses) || 0;
        const previous = num(history[1]?.uses);
        const accounts = num(history[0]?.accounts) || 0;
        const week = history.reduce((sum, row) => sum + (num(row.uses) || 0), 0);
        const change = pctChange(latest, previous);
        return {
          title: `#${tag.name}`,
          summary: `${latest.toLocaleString("en-US")} uses by ${accounts.toLocaleString("en-US")} accounts in the latest day. ${week.toLocaleString("en-US")} uses across the last ${history.length} days.${change == null ? "" : ` ${signedPct(change)} versus the prior day.`}`,
          soundByte: `#${tag.name} is moving on Mastodon.`,
          url: tag.url,
          timestamp: history[0]?.day ? new Date(Number(history[0].day) * 1000).toISOString() : new Date().toISOString(),
          tags: ["mastodon", tag.name],
          kind: "trend",
          metrics: { uses: latest, accounts, change_pct: change, week_uses: week },
          key: tag.name,
        };
      });
    },
  }),
  adapter({
    id: "bsky_creators",
    name: "Bluesky creators on trends",
    ttlMinutes: 30,
    async collect() {
      const [trends, hot] = await Promise.all([
        fetchJson("https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrends?limit=12"),
        fetchJson("https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?feed=at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.generator/whats-hot&limit=20"),
      ]);
      const actors = [];
      const seen = new Set();
      const remember = (actor, reason) => {
        const key = actor?.did || actor?.handle;
        if (!key || seen.has(key)) return;
        seen.add(key);
        actors.push({ actor, reason });
      };
      for (const trend of trends.trends || []) {
        for (const actor of (trend.actors || []).slice(0, 2)) remember(actor, trend.displayName);
      }
      for (const item of hot.feed || []) remember(item.post?.author, "What's Hot");
      const chosen = actors.slice(0, 14);
      const rows = [];
      for (const { actor, reason } of chosen) {
        try {
          const profile = await bskyProfile(actor.handle || actor.did);
          const posts = await bskyAuthorPosts(profile.handle || profile.did);
          const latest = posts[0];
          const text = latest?.record?.text || "";
          const likes = posts.reduce((sum, post) => sum + (num(post.likeCount) || 0), 0);
          const reposts = posts.reduce((sum, post) => sum + (num(post.repostCount) || 0), 0);
          const rkey = (latest?.uri || "").split("/").pop();
          rows.push({
            title: `${profile.displayName || profile.handle} · @${profile.handle}`,
            summary: clip(
              `${(profile.followersCount || 0).toLocaleString("en-US")} followers · ${(profile.postsCount || 0).toLocaleString("en-US")} posts · on ${reason}. Latest: ${text || profile.description || "No recent post text."} Recent posts drew ${likes.toLocaleString("en-US")} likes and ${reposts.toLocaleString("en-US")} reposts.`,
              280,
            ),
            soundByte: `${profile.displayName || profile.handle} is active on ${reason}.`,
            url: latest && rkey ? `https://bsky.app/profile/${profile.handle}/post/${rkey}` : `https://bsky.app/profile/${profile.handle}`,
            timestamp: latest?.record?.createdAt || latest?.indexedAt || new Date().toISOString(),
            tags: ["bluesky", "creator", reason],
            kind: "trend",
            metrics: {
              followers: profile.followersCount || 0,
              likes,
              reposts,
              posts: profile.postsCount || 0,
            },
            key: profile.did || profile.handle,
          });
        } catch {
          /* skip a creator the public API cannot read */
        }
      }
      return rows;
    },
  }),
  adapter({
    id: "mastodon_creators",
    name: "Mastodon creators on trends",
    url: "https://mastodon.social/api/v1/trends/statuses?limit=20",
    async collect() {
      const statuses = await fetchJson(this.url);
      const seen = new Set();
      const rows = [];
      for (const status of Array.isArray(statuses) ? statuses : []) {
        const account = status.account || {};
        if (!account.id || seen.has(account.id)) continue;
        seen.add(account.id);
        const text = stripHtml(status.content || "");
        rows.push({
          title: `${account.display_name || account.acct} · @${account.acct}`,
          summary: clip(
            `${(account.followers_count || 0).toLocaleString("en-US")} followers · ${(account.statuses_count || 0).toLocaleString("en-US")} posts. Trending post: ${text} · ${(status.favourites_count || 0).toLocaleString("en-US")} favourites, ${(status.reblogs_count || 0).toLocaleString("en-US")} boosts, ${(status.replies_count || 0).toLocaleString("en-US")} replies.`,
            280,
          ),
          soundByte: `${account.display_name || account.acct} has a trending Mastodon post.`,
          url: status.url || account.url,
          timestamp: status.created_at,
          tags: ["mastodon", "creator"],
          kind: "trend",
          metrics: {
            followers: account.followers_count || 0,
            favourites: status.favourites_count || 0,
            reblogs: status.reblogs_count || 0,
            replies: status.replies_count || 0,
          },
          key: account.id,
        });
        if (rows.length >= 12) break;
      }
      return rows;
    },
  }),
  itunesChart("apple_songs_us", "Apple top songs US", "us/rss/topsongs"),
  itunesChart("apple_songs_gb", "Apple top songs UK", "gb/rss/topsongs"),
  itunesChart("apple_songs_jp", "Apple top songs Japan", "jp/rss/topsongs"),
  itunesChart("apple_albums_us", "Apple top albums US", "us/rss/topalbums"),
  itunesChart("apple_podcasts_us", "Apple top podcasts US", "us/rss/toppodcasts"),
  itunesChart("apple_apps_us", "Apple top free apps US", "us/rss/topfreeapplications"),
  itunesChart("apple_movies_us", "Apple top movies US", "us/rss/topmovies", 10),
  adapter({
    id: "listenbrainz_artists",
    name: "ListenBrainz top artists",
    ttlMinutes: 60,
    url: "https://api.listenbrainz.org/1/stats/sitewide/artists?range=week&count=15",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.payload?.artists || []).slice(0, 15).map((artist, index) => ({
        title: artist.artist_name,
        summary: `${Number(artist.listen_count || 0).toLocaleString("en-US")} ListenBrainz listens this week. Rank ${index + 1}.`,
        soundByte: `${artist.artist_name} is a top ListenBrainz artist this week.`,
        url: artist.artist_mbid
          ? `https://musicbrainz.org/artist/${artist.artist_mbid}`
          : `https://musicbrainz.org/search?query=${encodeURIComponent(artist.artist_name)}&type=artist`,
        timestamp: new Date().toISOString(),
        tags: ["listenbrainz", "artist"],
        kind: "trend",
        metrics: { listens: artist.listen_count || 0, rank: index + 1 },
        key: artist.artist_mbid || artist.artist_name,
      }));
    },
  }),
  adapter({
    id: "listenbrainz_recordings",
    name: "ListenBrainz top recordings",
    ttlMinutes: 60,
    url: "https://api.listenbrainz.org/1/stats/sitewide/recordings?range=week&count=15",
    async collect() {
      const json = await fetchJson(this.url);
      return (json.payload?.recordings || []).slice(0, 15).map((row, index) => ({
        title: `${row.track_name} · ${row.artist_name}`,
        summary: `${Number(row.listen_count || 0).toLocaleString("en-US")} listens this week${row.release_name ? ` · ${row.release_name}` : ""}. Rank ${index + 1}.`,
        soundByte: `${row.track_name} by ${row.artist_name} is a top ListenBrainz recording this week.`,
        url: row.recording_mbid
          ? `https://musicbrainz.org/recording/${row.recording_mbid}`
          : `https://musicbrainz.org/search?query=${encodeURIComponent(`${row.track_name} ${row.artist_name}`)}&type=recording`,
        timestamp: new Date().toISOString(),
        tags: ["listenbrainz", "recording"],
        kind: "trend",
        metrics: { listens: row.listen_count || 0, rank: index + 1 },
        key: row.recording_mbid || `${row.artist_name}-${row.track_name}`,
      }));
    },
  }),
];
