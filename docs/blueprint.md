# Mushroom — Architecture Blueprint

Mushroom is a global live-data aggregator, search explorer and agent-ready digest. It refreshes on a 15-minute cadence from a local cache and never hammers sources.

**Deployment target: a pure static GitHub Pages site, with no GitHub Actions and no server.** Everything the browser needs is either (a) fetched directly from CORS-open public endpoints and cached in IndexedDB for 15 minutes, or (b) read from pre-generated static JSON/SQLite snapshot files committed to the repo.

Source data: see sources-catalog.json. It lists 210 sources verified live on 2026-12-17, each with a cors_open flag.

## 1. Two delivery paths (static-site constraint)

| Path | Used for | How it updates |
|---|---|---|
| **A. Browser-direct** | The 131 verified sources with cors_open: true | The client fetches them on load or when stale (>15 min), then stores the normalized result in IndexedDB with fetched_at. |
| **B. Static snapshots** | The 79 verified sources with cors_open: false (most publisher RSS, SEC EDGAR files, arXiv, FRED CSV, ECB XML, Google News RSS, BLS POST, Grants.gov POST, etc.) | A local script (mushroom snapshot, run by the owner or any machine/cron they choose, **not** GitHub Actions) fetches, normalizes and writes data/snapshots/<source>.json plus data/digest.json, data/manifest.json and optionally data/mushroom.sqlite. The owner commits and pushes, and Pages serves the files. The site reads them with same-origin fetch. |

Rules:
- Path B freshness equals the last snapshot push. The UI shows "snapshot as of <time>" per source, so stale data is never presented as live.
- Never put API keys in the static bundle. Key-required sources (29 candidates) are excluded unless a snapshot job that holds the key runs outside the browser.
- Don't use public CORS proxies. They are unreliable and can break provider terms.
- MediaWiki APIs (Wikipedia/Wikidata/Wikinews recentchanges) showed no ACAO header in the probe. They support CORS when the URL includes the origin=* query parameter, so add it before treating them as browser-direct.

## 2. Unified Signal schema ("sound byte")

Every item from every source is normalized to one record:

```json
{
  "id": "sha1(source_id + canonical_url_or_native_id)",
  "source_id": "usgs_all_day",
  "category": "world_weather_earth_space_infra",
  "subcategory": "earthquakes",
  "kind": "event | article | metric | filing | job | grant | release | trend",
  "title": "M 5.1 - 40 km S of ...",
  "summary": "short plain-text sound byte (<= 280 chars)",
  "url": "https://...",
  "published_at": "2026-12-18T06:30:00Z",
  "fetched_at": "2026-12-18T06:45:12Z",
  "geo": {"lat": 0.0, "lon": 0.0, "country": "US"},
  "entities": ["..."],
  "tags": ["..."],
  "metrics": {"magnitude": 5.1, "price_usd": null, "change_pct": null, "count": null},
  "score": 0.0,
  "lang": "en",
  "license": "US public domain",
  "delivery": "browser_direct | snapshot_json"
}
```

Normalization rules:
- Strip HTML from RSS descriptions.
- Canonicalize URLs by dropping tracking parameters.
- Convert times to UTC ISO-8601.
- Keep only headline, summary and link for publisher feeds. Don't republish full article text.

score is a rank in [0,1] that combines:
- recency decay
- source weight
- cross-source cluster size (the same story from N outlets)
- magnitude, for metrics and events

## 3. 15-minute cache pipeline (stateless snapshots)

```
sources-catalog.json
   |  (filter enabled, respect suggested_cache_minutes)
   v
fetch (UA: MushroomAggregator/0.1, timeout 10s, per-host concurrency <= 2, conditional GET via ETag/Last-Modified)
   v
parse adapters: json | rss/atom | csv | xml  ->  Signal[]
   v
dedupe by id + fuzzy title clustering  ->  categorize  ->  score
   v
snapshot: signals (latest window) + digest + manifest(source status, counts, fetched_at)
```

- A snapshot is **stateless**: each run regenerates the current window from sources. History accumulates only by appending deduped Signals to the archive (JSONL or SQLite) when the snapshot job runs.
- Per-source TTL: 15 minutes by default. Use the catalog's suggested_cache_minutes for stricter sources: Remotive and BLS get 6 h, YC and historical files get daily, CelesTrak gets 2 h.
- Backoff: on 429, 5xx or timeout, keep serving the cached copy and mark the source degraded in the manifest.
- Browser side: a scheduler checks IndexedDB on load and every 15 minutes while the tab is visible. Fetches run with concurrency 4 and per-source timeouts.

## 4. Storage and search

- **Browser (IndexedDB)**, via a small wrapper:
  - stores: signals (key id, indexes category, published_at, source_id), cache_meta (source_id -> fetched_at, etag), snapshots.
- **Search:**
  - Load data/mushroom.sqlite (FTS5) with **sql.js / SQLite WASM** in the browser for full-text search over snapshots.
  - For browser-direct items, use an in-memory **MiniSearch/FlexSearch** index built from IndexedDB.
  - DuckDB-WASM is optional, for analytics and graph aggregations over Parquet snapshots.
- **Archive scale:** append-only JSONL per day (data/archive/YYYY-MM-DD.jsonl) plus SQLite FTS5. For bulk corpora, publish prebuilt SQLite/Parquet shards (for example by month) as release assets or repo files, within GitHub's file-size limits.

## 5. Agent-facing outputs (static JSON "API")

GitHub Pages serves static files, so endpoints are static JSON documents:

| Path | Content |
|---|---|
| /data/manifest.json | generated_at, per-source status/count/fetched_at/delivery, totals |
| /data/digest.json | the 15-minute "giga update": top sound bytes per category, movers, alerts |
| /data/category/<category>.json | ranked Signals for one pillar |
| /data/snapshots/<source_id>.json | normalized Signals for one source |
| /data/sources.json | copy of the catalog (with cors_open) |
| /data/search-index.json | optional prebuilt MiniSearch index for agents without WASM |

Agents can also query the SQLite file directly. Document the schema in the repo README. If a real query API is wanted later, it would need a host other than Pages.

Digest shape:

```json
{"generated_at":"...","window_minutes":15,
 "headline":"one-paragraph giga update",
 "categories":{"business":[{"title":"...","why_it_matters":"...","url":"...","score":0.91}]},
 "movers":{"crypto":[],"fx":[],"markets":[]},
 "alerts":[{"kind":"earthquake","title":"..."}],
 "opportunities":[{"kind":"grant|job","title":"...","deadline":"..."}]}
```

## 6. Web explorer dashboard

Audience: xennials and millennials who still want to make it, so the design favours fast scanning and action.

- **Top bar:** global search, category chips for the six pillars, a freshness indicator, and a light/dark toggle.
- **Giga Update panel:** the digest headline plus the top sound bytes per category, refreshed every 15 minutes.
- **Feed explorer:** a virtualized, sortable list (score, time, source) with filters for category, source, kind and time range. Each card shows title, sound byte, source, age and outbound link.
- **Graphs:**
  - crypto and FX sparklines
  - earthquake and event maps (GeoJSON)
  - trend lines for pageviews and HN/GitHub activity
  - category volume over time
  - Use a lightweight chart library.
- **Opportunity board:** jobs, grants and funding calls with deadlines.
- **Source health page:** lists every source with status, latency, CORS mode and last fetch.
- Accessibility: keyboard navigation and readable contrast. Mobile-first layout.

## 7. Scale blueprint toward 100M+ searchable data points

Live 15-minute streams give breadth, not volume. One full pull of the original 210 verified sources returned about 515k items in total, and much of that is slow-moving reference or historical data (ECB FX history alone is 222,688 rows). The catalog now lists 403 verified sources (193 added by the 2026-12-18 wave2 probe) and 59 bulk corpora. Reaching 100M+ requires the free bulk corpora below, queried or loaded once and refreshed incrementally. The machine-readable form is `data/bulk-index.json`; its `estimated_records` sum to about 129.7 billion (about 19.2 billion without Common Crawl and OpenStreetMap). Corpora are linked and queried, not mirrored in this repo.

| Bulk dataset | Size (measured live unless marked est.) |
|---|---|
| OpenAlex works | 300,072,601 works |
| Crossref works | 190,009,739 records |
| Wikidata | 124,575,929 content items |
| GDELT 2.0 15-min files | 407,461 event files since 2015-02, new window every 15 min (~96/day); roughly 400M event rows historically (extrapolated) |
| English Wikipedia | 7,281,036 articles |
| GitHub repos (search total) | 33,847,356 |
| GLEIF LEI | 3,532,420 entities |
| SEC EDGAR bulk | companyfacts.zip about 1.43 GB, submissions.zip about 1.59 GB, 10,344 tickers |
| SEC EDGAR company tickers | 10,344 companies |
| World Bank indicators | 29,544 indicators (tens of millions of observations, est.) |
| US Treasury debt to the penny | 8,456 rows |
| ECB euro FX history | 222,688 observations |
| arXiv | ~2.9M papers (est.) |
| ClinicalTrials.gov | 616,730 studies |
| Himalayas remote jobs | 124,461 jobs |
| CelesTrak Starlink GP | 11,141 objects |
| PubMed / MEDLINE | 41,613,033 citations |
| Europe PMC | ~43M records (est.; endpoint 503 during probe) |
| GBIF occurrences | 3,921,207,260 |
| OpenStreetMap planet | ~10.5B nodes (est.) |
| Common Crawl WARC corpus | ~100B pages across all crawls (est.) |
| Internet Archive texts | 53,797,272 items |
| Zenodo records | 8,109,608 |
| DataCite DOIs | 144,449,515 |
| ORCID public records | 31,125,833 |
| USPTO PatentsView | ~9M grants (est.) |
| openFDA drug adverse events | 21,054,159 reports |
| NOAA NCEI climate archive | ~3B station-day observations (est.) |
| NASA FIRMS active fires | ~500M detections (est.) |
| Copernicus CDS / ERA5 | ~1B+ grid values, order of magnitude (est.) |
| Our World in Data energy and CO2 | ~100k rows (est.) |
| IMF DataMapper | ~1.5M observations (est.) |
| OECD SDMX | ~200M observations (est.) |
| BIS statistics | ~15M observations (est.) |
| UN Comtrade | ~3B trade records (est.) |
| CelesTrak / SATCAT | ~70k catalogued objects |
| USGS ComCat earthquakes | ~5.5M events (est.) |
| Global Volcanism Program | ~12.5k eruption records |
| HDX humanitarian datasets | 27,978 datasets |
| data.europa.eu | 2,118,890 datasets |
| data.gov catalog | ~300k datasets (est.) |
| Semantic Scholar | ~200M papers (est.) |
| bioRxiv + medRxiv | ~480k preprints (est.) |
| ChEMBL | 2,921,148 molecules |
| UniProtKB | ~250M entries (est.) |
| RCSB PDB | 264,433 entries |
| AlphaFold DB | ~214M predictions (est.) |
| Ensembl | genomes, ~50M annotation rows (est.) |
| Reactome | ~17k pathways and reactions (est.) |
| Open Food Facts | 4,972,463 products |
| Stack Exchange data dump | ~60M posts (est.) |
| Chronicling America (LoC) | ~21M pages (est.) |
| Wikimedia Commons | 151,580,617 files |
| Public Domain Review | ~2k essays (est.) |
| Wikipedia pageviews | ~10M rows/month (est.) |
| GitHub Archive | ~5B events (est.) |
| Open Library | ~40M editions (est.) |
| Hugging Face Hub | ~3.5M models, datasets and Spaces (est.) |
| npm / PyPI / crates | ~4.3M packages (est.) |

OpenAlex, Crossref, DataCite, or GBIF alone passes 100M. A practical plan:
1. Start with live streams plus GDELT incremental 15-minute files.
2. Add SEC, GLEIF, PubMed, DataCite and Wikidata subsets.
3. Shard the OpenAlex or Crossref metadata into SQLite FTS/Parquet. The browser downloads only the shards a query needs, or search runs over prebuilt compact indexes.
4. For web-scale corpora (Common Crawl, OpenStreetMap, GBIF), agents query hosted indexes and APIs using the `agent_query_hint` in `data/bulk-index.json` and never download whole corpora.

Keep bulk ingestion offline in the snapshot job. Pages only serves the resulting shards.

## 8. Suggested repo layout

```
mushroom/
  index.html, assets/            # static explorer (vanilla JS or a small bundled app)
  sources-catalog.json
  mushroom-blueprint.md
  data/
    manifest.json  digest.json  sources.json
    category/*.json  snapshots/*.json
    mushroom.sqlite              # optional FTS5 snapshot
    archive/*.jsonl
  tools/
    verify_sources.py            # live verification + CORS probe
    snapshot.py                  # fetch -> normalize -> dedupe -> write data/*
    adapters/                    # per-format/per-source normalizers
```

Deploy by pushing to the Pages branch (for example gh-pages or /docs). No Actions workflow is needed.
