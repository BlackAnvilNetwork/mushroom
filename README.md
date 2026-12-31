# Mushroom

Mushroom is a pure static explorer for live public data. It opens on GitHub Pages with no build step and no GitHub Actions. The browser fetches CORS-open sources, normalizes them into one signal shape, and caches each source in IndexedDB for 15 minutes (longer when a source asks for it). A committed seed snapshot paints the first view immediately.

[Open Mushroom](https://newsmash.org/) · [Data integrity and coverage plan](docs/data-integrity-plan.md)

## Regional news and observations

Run `node tools/build-global-sources.mjs` to refresh [the supplemental snapshot](data/global-sources-snapshot.json) independently of the main seed. Inspect each source’s status before publication. A partial failure returns a nonzero exit code and preserves available records with their original fetch times. If all sources fail, the previous file stays in place.

The [catalog](data/sources-catalog.json) lists integrated feeds and pending candidates under `acquisition_sources` with access and collection notes. The browser can refresh PortWatch and Environment Canada directly when permitted. Remaining samples refresh on publication. The FEWS NET sample is historical. World Bank dates represent the start of the observation month.

### Public affairs

The supplemental snapshot includes 18 additional U.S. national, state and specialist feeds. Each publisher contributes up to six dated headlines with links. Source names identify news, mixed or commentary feeds. Mixed feeds can include opinion, analysis and podcasts. Explicit opinion paths also carry a commentary tag. The collector preserves the original publication time.

The catalog records AllSides publisher ratings and reference links for this addition. Ratings describe outlet-level tendencies and have no effect on ranking. Measure exposure across the combined pipeline after deduplication, including syndicated stories and GDELT links.

## Turn on GitHub Pages

1. Push this repository to `main`.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Set the branch to **main** and the folder to **/ (root)**.
5. Save. Pages serves `index.html` from the repository root. Asset paths are relative (`./assets/...`, `./data/...`), so the project site works without a bundler.

Do not add a GitHub Actions workflow. Nothing here needs to be compiled, and snapshot refreshes stay on a machine you control.

## What the page does

- **Digest.** A 15-minute giga-update across Business, Tech / AI, Markets / Crypto, Trending, World / Earth, and Jobs. Each item is a short sound byte with a source and a link.
- **Explore.** Client-side search (`/` focuses the box), desk and source filters, and sort by signal score, recency, or relevance. Open a card to inspect metrics.
- **Charts.** Signals by desk, CoinGecko movers, repeated tags, fetch latency, and the USGS magnitude timeline.
- **Sources.** Every wired adapter, with countdown, latency, and a manual refresh, plus the full verified catalog (CORS-open vs snapshot-only, auth, rate-limit notes).
- **Deep now.** Live slices from bulk corpora (GDELT, OpenAlex, Crossref, Wikipedia attention, GitHub, SEC, GLEIF, arXiv, ClinicalTrials, CelesTrak, macro) keyed to the current Digest window — what to read or check next. The static `bulk-index.json` dump catalog stays folded under the desks for agents that need URLs/sizes.
- **Agents.** Copy the current digest as JSON, Markdown, or an LLM prompt. Static files are linked below.

The automatic live-source sweep runs every 5 minutes. Individual sources still honor their configured safe TTLs and any upstream rate-limit backoff. CelesTrak Starlink stays cached for 2 hours, Remotive for 6 hours, and the YC directory for 24 hours, matching `suggested_cache_minutes` in the catalog. A failed live fetch keeps the previous copy and marks that source degraded.

Lobsters does not send an open CORS header, so it is loaded from the committed snapshot and labeled as such. The page does not use a CORS proxy.

## Signal shape

```json
{
  "id": "sha1 of source id plus canonical url or native id",
  "title": "M 4.6 - 12 km NE of …",
  "summary": "plain text, 280 characters or less",
  "soundByte": "one line a person or an agent can scan",
  "category": "World / Earth",
  "source": "USGS earthquakes",
  "url": "https://…",
  "timestamp": "2026-12-18T06:30:00.000Z",
  "metrics": { "magnitude": 4.6 },
  "tags": ["earthquake"]
}
```

Publisher feeds keep the headline, a short summary, and the link. Full article text is not stored.

## Static files for agents

| Path | What it is |
|---|---|
| `data/windows/current.json` | Current 15-minute world slice |
| `data/windows/index.json` | Index of archived GDELT 15-min windows |
| `data/digest.json` | Giga-digest from the last local snapshot |
| `data/discovery/index.json` | [Sources and refresh instructions](docs/discovery-sources.md) for jobs, grants, hackathons, bounties, airdrops, trends and forex |
| `data/manifest.json` | Per-source status, latency, and counts |
| `data/seed-snapshot.json` | Normalized signals used for first paint |
| `data/search-index.json` | Compact title / score index |
| `data/sources-catalog.json` | 415 verified sources (210 original plus 193 wave2 candidates probed 2026-12-18) plus 150 bulk datasets |
| `data/bulk-index.json` | Compact agent index of the 150 bulk corpora with `estimated_records`, cadence and a query hint |
| `data/sources.json` | Same catalog, at the path agents were promised |
| `data/category/<desk>.json` | Signals for one desk |
| `data/snapshots/<source-id>.json` | Signals for one source |

The in-browser copy buttons use whatever is loaded now (seed plus live refreshes). The files above change only when you regenerate and commit them.

## Refresh the snapshot locally

```bash
node tools/build-seed.mjs
```

That script fetches the wired sources, writes the JSON under `data/`, and prints one line per source. Commit the result and push. Run it on any machine or cron you like. It is intentionally not a workflow file.

Architecture notes live in [docs/blueprint.md](docs/blueprint.md). The verification catalog is [data/sources-catalog.json](data/sources-catalog.json).

## Grants desk

Open **Explore → Grants** (or `#explore&desk=grants`). Grants have their own snapshot under `data/grants/` and stay out of the signal stream.

- Live in the browser, cached for 6 hours: Grants.gov, EU Funding & Tenders, the Canada ESDC funding finder and the California Grants Portal.
- Snapshots cover UK Find a grant, UKRI, NSW, FNRS, Research Ireland, FCT and OpenGrants (49 US states, Canada, UK, Singapore and Spain).

Refresh the snapshot locally and commit the result:

```bash
node tools/build-grants.mjs
node tools/build-discovery.mjs --index-only
```

## Local preview

```bash
python3 -m http.server 4173
```

Open `http://127.0.0.1:4173/`. Fetching the page as a `file://` document will block the seed JSON and the live APIs.

## Cache

IndexedDB database `mushroom`, store `sources`, keyed by source id. If IndexedDB is unavailable, the same entries fall back to `localStorage` (`mushroom.cache.v1`). The freshness label in the header shows the mode indirectly through live vs snapshot counts; the Sources desk shows the per-source countdown.
