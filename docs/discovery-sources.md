# Where Mushroom pulls its data

The 31 December 2026 collection covers **57 providers and platforms** across seven areas. **37** were absent from the ranked adapter list and Grants desk in the [base revision](https://github.com/newsmash/mushroom/tree/664c94460c05dd48db11a6105e8dfa804bfcb0135f1057bb68f3b37455517d15). The comparison groups related endpoints by service, including UKRI's projects and funding calls. It measures new integrations against those two lists only.

A feed is a repeatable request to a board, API, chart, directory or publisher. One provider can serve many feeds. The [machine-readable directory](../data/discovery/index.json) contains 285 populated feeds, including nine existing grant feeds. The 276 additional collection entries include wider queries on existing sources. Individual vacancies, posts, grants, currency pairs and reward listings contribute zero to these counts.

| Area | New providers or platforms | Additional feed entries | Total in this directory |
|---|---:|---:|---:|
| Jobs | 6 | 118 | 118 |
| Grants | 4 | 54 | 63 |
| Platform trends | 4 | 75 | 75 |
| Hackathons | 9 | 9 | 9 |
| Bounties and prize competitions | 3 | 5 | 5 |
| Airdrop discovery | 5 | 6 | 6 |
| Forex | 6 | 9 | 9 |
| **Total** | **37** | **276** | **285** |

Each provider link below points to one upstream collection request. Some require a POST body or a date parameter. See the linked collectors for request details. Open **Explore → Source directory** to search feeds by provider, URL or name and see collection status.

## Jobs

[Six job services](../assets/js/adapters-job-feeds.js) and [112 employer boards](../assets/js/adapters-openings.js) supply the Jobs view. Each employer board contributes at most 45 recent entries. Ramp already has a ranked feed and this collection requests compensation too.

| Upstream collection | Feeds | Coverage |
|---|---:|---|
| [WordPress Jobs](<https://jobs.wordpress.net/feed/>) | 1 | New |
| [NoDesk](<https://nodesk.co/remote-jobs/index.xml>) | 1 | New |
| [Real Work From Anywhere](<https://www.realworkfromanywhere.com/rss.xml>) | 1 | New |
| [Cryptocurrency Jobs](<https://cryptocurrencyjobs.co/index.xml>) | 1 | New |
| [Working Nomads](<https://www.workingnomads.com/api/exposed_jobs/>) | 1 | New |
| [NYC Open Data](<https://data.cityofnewyork.us/resource/kpav-sd4t.json?$limit=100>) | 1 | New |
| [SmartRecruiters](<https://api.smartrecruiters.com/v1/companies/BoschGroup/postings?limit=100>) | 34 | Expanded |
| [Greenhouse](<https://boards-api.greenhouse.io/v1/boards/spacex/jobs>) | 51 | Expanded |
| [Ashby](<https://api.ashbyhq.com/posting-api/job-board/notion?includeCompensation=true>) | 27 | Expanded |

### Employer directory

The separate [board directory](../data/discovery/employers.json) includes 12,612 board endpoints on Greenhouse, Ashby and Lever. **Explore → Employer boards → Fetch jobs** requests a single board on demand. Browser restrictions or retired boards can prevent retrieval. The directory can overlap the curated feeds above. Its historical counts and endpoints are excluded from the populated feed totals.

[Dougal Paw](https://dougalpaw.com/guides/all-greenhouse-ashby-companies/) and [LastRound AI](https://lastroundai.com/blog/salary-transparency-study-2026) provide the underlying directory data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [builder](../tools/build-employer-boards.py) combines entries by platform and board slug, normalizes URLs and retains newer counts.

## Grants

The [grant collectors](../assets/js/grants-data.js) add 49 US state feeds from OpenGrants. California retains its official portal. UKRI calls extend existing research project coverage. The other four new services cover New South Wales, Belgium, Ireland and Portugal. Grants.gov and EU Funding & Tenders use POST.

| Upstream collection | Feeds | Coverage |
|---|---:|---|
| [Grants.gov](<https://api.grants.gov/v1/api/search2>) | 1 | Existing |
| [EU Funding & Tenders](<https://api.tech.ec.europa.eu/search-api/prod/rest/search>) | 1 | Existing |
| [Canada ESDC funding finder](<https://www.canada.ca/en/employment-social-development/services/funding/programs.html>) | 1 | Existing |
| [OpenGrants](<https://opengrants.io/grants-in-canada/commongrants.json>) | 53 | Expanded |
| [UK Find a grant](<https://www.find-government-grants.service.gov.uk/grants>) | 1 | Existing |
| [California Grants Portal](<https://data.ca.gov/api/3/action/datastore_search?resource_id=111c8c88-21f6-453c-ae2c-b4785a0624f5&limit=1000&filters=%7B%22Status%22%3A%5B%22active%22%2C%22forecasted%22%5D%7D>) | 1 | Existing |
| [UK Research and Innovation](<https://www.ukri.org/opportunity/>) | 1 | Expanded |
| [NSW Government](<https://www.nsw.gov.au/grants-and-funding>) | 1 | New |
| [F.R.S.–FNRS](<https://www.frs-fnrs.be/fr/financements>) | 1 | New |
| [Research Ireland](<https://www.researchireland.ie/funding/>) | 1 | New |
| [Fundação para a Ciência e a Tecnologia](<https://www.fct.pt/en/concursos/?tab=open>) | 1 | New |

## Platform trends

[Channel and regional feeds](../assets/js/adapters-social.js) and [charts](../assets/js/adapters-charts.js) include Fox News, Newsmax, Ben Shapiro, Tucker Carlson, MS NOW, The Young Turks, MeidasTouch and David Pakman. Video views rank recent uploads within each sampled channel. Other sources report their own rankings or engagement. This selection cannot establish political balance or audience share.

| Upstream collection | Feeds | Coverage |
|---|---:|---|
| [YouTube](<https://www.youtube.com/feeds/videos.xml?channel_id=UCXIJgqnII2ZOINSWNOGFThA>) | 20 | New |
| [Rumble](<https://rumble.com/c/StevenCrowder>) | 3 | New |
| [Bluesky](<https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=nytimes.com&limit=30&filter=posts_no_replies>) | 4 | Expanded |
| [Google Trends](<https://trends.google.com/trending/rss?geo=CA>) | 20 | Expanded |
| [Wikipedia pageviews](<https://wikimedia.org/api/rest_v1/metrics/pageviews/top/fr.wikipedia/all-access/2026/12/30>) | 12 | Expanded |
| [Stack Exchange](<https://api.stackexchange.com/2.3/questions?order=desc&sort=hot&site=politics&pagesize=20>) | 8 | Expanded |
| [PeerTube.tv](<https://peertube.tv/api/v1/videos?sort=-trending&count=30>) | 1 | New |
| [DEV Community](<https://dev.to/api/articles?top=7&per_page=30>) | 1 | Expanded |
| [Apple Podcasts](<https://itunes.apple.com/us/rss/toppodcasts/limit=30/genre=1527/json>) | 2 | Expanded |
| [Substack](<https://www.thebulwark.com/api/v1/posts?limit=20&sort=top>) | 4 | New |

## Hackathons

The [event collectors](../assets/js/adapters-rewards.js) cover student, general and blockchain events. Registration deadlines may precede start dates. Aggregators can carry the same event.

| Upstream collection | Feeds | Coverage |
|---|---:|---|
| [Hackalendar](<https://hackalendar.com/api/events>) | 1 | New |
| [HackQuest](<https://www.hackquest.io/hackathons>) | 1 | New |
| [Unstop](<https://unstop.com/api/public/opportunity/search-result?opportunity=hackathons&oppstatus=open&per_page=50>) | 1 | New |
| [Brabble](<https://brabble.ai/rss/hackathons.xml>) | 1 | New |
| [Devpost](<https://devpost.com/api/hackathons?status%5B%5D=open&status%5B%5D=upcoming&order_by=deadline&per_page=40>) | 1 | New |
| [Hack Club](<https://hackathons.hackclub.com/api/events/upcoming/>) | 1 | New |
| [Major League Hacking](<https://www.mlh.com/events>) | 1 | New |
| [Devfolio](<https://devfolio.co/hackathons>) | 1 | New |
| [ETHGlobal](<https://ethglobal.com/events>) | 1 | New |

## Bounties and prize competitions

[Superteam and GitHub](../assets/js/adapters-rewards.js) provide listings and unassigned labeled issues. [Opire and Freelancer](../assets/js/adapters-bounties.js) add contribution rewards and a separate competitive prize feed. Labels alone cannot verify a payout.

| Upstream collection | Feeds | Coverage |
|---|---:|---|
| [Superteam Earn](<https://superteam.fun/api/listings?tab=bounties&status=open>) | 1 | New |
| [GitHub Issues](<https://api.github.com/search/issues?q=is%3Aissue+is%3Aopen+no%3Aassignee+label%3A%22bounty%22&sort=updated&order=desc&per_page=100>) | 2 | Expanded |
| [Opire](<https://app.opire.dev/home>) | 1 | New |
| [Freelancer](<https://www.freelancer.com/api/contests/0.1/contests/active?limit=50&types%5B%5D=guaranteed>) | 1 | New |

## Airdrop discovery

The [collectors](../assets/js/adapters-airdrops.js) retain directory links for research. A listing does not establish eligibility, a live claim or a guaranteed payout.

| Upstream collection | Feeds | Coverage |
|---|---:|---|
| [Airdrops.io](<https://airdrops.io/latest/>) | 2 | New |
| [AirdropAlert](<https://airdropalert.com/browse-airdrops/>) | 1 | New |
| [DropsTab](<https://dropstab.com/activities>) | 1 | New |
| [airdropSEA](<https://www.airdropsea.app/airdrops>) | 1 | New |
| [CryptoTotem](<https://cryptototem.com/airdrops/>) | 1 | New |

## Forex

The [FX collector](../tools/build-forex.mjs) gathers daily reference rates from eight central banks and Frankfurter. The Explorer computes each cross rate from the same provider and observation date. These values describe published reference rates, with no executable bid or ask.

| Upstream collection | Feeds | Coverage |
|---|---:|---|
| [National Bank of Poland](<https://api.nbp.pl/api/exchangerates/tables/a/last/7/?format=json>) | 1 | New |
| [Czech National Bank](<https://api.cnb.cz/cnbapi/exrates/daily?lang=EN>) | 1 | New |
| [National Bank of Georgia](<https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/?date=2026-12-31>) | 1 | New |
| [National Bank of Ukraine](<https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?date=20261231&json>) | 1 | New |
| [Norges Bank](<https://data.norges-bank.no/api/data/EXR/B..NOK.SP?format=csv&lastNObservations=7>) | 1 | New |
| [Bank of Russia](<https://www.cbr.ru/scripts/XML_daily.asp>) | 1 | New |
| [Frankfurter](<https://api.frankfurter.dev/v2/rates?base=USD&from=2026-12-17&to=2026-12-31>) | 1 | Expanded |
| [European Central Bank](<https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml>) | 1 | Expanded |
| [Bank of Canada](<https://www.bankofcanada.ca/valet/observations/group/FX_RATES_DAILY/json?recent=7>) | 1 | Expanded |

## Refresh and publication

Run from the repository root. The first three commands collect data for the snapshots. The fourth rebuilds the optional board directory from the two published datasets.

```sh
node tools/build-grants.mjs
node tools/build-forex.mjs
node tools/build-discovery.mjs
python3 tools/build-employer-boards.py
```

To limit a refresh, pass one or more group names to `node tools/build-discovery.mjs` from `jobs`, `smartrecruiters`, `greenhouse`, `ashby`, `trends`, `hackathons`, `bounties` and `airdrops`. The jobs group covers the six job services. Each employer platform has its own group. After a grants or forex refresh alone, run `node tools/build-discovery.mjs --index-only`.

Publish the resulting data files together. Snapshot updates require a new build and commit. The page refresh control cannot republish them. Check each feed's `status` and `fetchedAt` before using its records. A retained snapshot can predate the latest attempt. Resolve each entry in `paths` relative to the index URL. Currency counts represent quote currencies. Other counts describe records collected before display filters and cross-feed deduplication.

Pagination, time windows and publisher coverage limit each collection. Check the original provider before relying on an opening or deadline.
