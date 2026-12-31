# NewsMash data integrity and coverage plan

This plan tracks work after the 31 December 2026 UTC field report. It defines acceptance tests for future changes. Adding a source, publishing a seed or migrating to [newsmash.org](https://newsmash.org/) does not by itself meet these tests.

## What the evidence supports

Baseline at commit `ceed1bd318da`. Recompute these figures before comparing a later build.

| Artifact | Reproducible observation | Interpretation |
| --- | --- | --- |
| `data/manifest.json`, 28 Dec | 487 results across 486 IDs. Of 83 errors, one is a GDELT placeholder with a successful snapshot under the same ID. 49 rows say “No items parsed”. | Investigate 82 IDs with errors only. Separate valid empty responses, schema drift, access denial, throttling and transport failure. |
| `data/seed-snapshot.json`, 28 Dec | 3,937 normalized signals from 391 IDs. 121 have a country code and none has a top-level language value. | Report unknown and inapplicable separately. Country metadata alone cannot establish geographic bias. |
| `data/search-index.json`, 28 Dec | Sorting by stored score gives 27 markets records in the top 100 versus 313 in the full index. | A single index distribution. Measure actual browser, digest, agent and arena exposures separately. |
| `data/prediction-markets.json`, 18 Dec | Comparing each `closeTime` to 31 Dec 00:00 UTC yields 144 Polymarket and 7 Kalshi rows at or past close, out of 500 per venue. No row has `status` or `asOf`. | 151 elapsed seed deadlines. Venue resolution and live display rates require separate checks. |

The field report supplies regression cases. A visible symptom may originate at the venue, adapter, cache, selection algorithm, link generator or renderer. Record the first divergent step before attributing a cause.

### Where the sample is concentrated

Sort the 3,937 search-index rows by descending stored score, preserving file order on ties. Group by `categoryId` before and after taking the first 100.

| Category | All records | Top 100 |
| --- | ---: | ---: |
| Tech | 1,282 | 18 |
| World | 863 | 46 |
| Trending | 735 | 9 |
| Business | 466 | 0 |
| Markets | 313 | 27 |
| Jobs | 278 | 0 |

Four adapters supplied 74 of those 100 rows. GDELT contributed 28, NWS 16, Binance 15 and NVD 15. Check whether batch size, age, score rules or repeated coverage explain the concentration. Business and jobs enter the index but disappear at this cutoff. Adding feeds alone may leave that ranking effect intact.

### Field evidence from 31 December UTC

These are user-observed comparisons. Preserve the original records and compare equivalent quote types at a common time before estimating differences.

| Surface | Evidence to replay |
| --- | --- |
| Dark Movers | Crimean Bridge appeared at 96% and +73¢, matching the Dec 28 digest. The venue showed Yes at 100%. Anthropic HIGH $2T showed 81% while its specific bracket was resolved Yes and siblings remained open. |
| Agent and Explorer | The Dec 13 presidential-actions threshold of at least five showed 4% and “Priced In” after Dec 20 close. Kalshi showed Determined / No. The Jan 1 Bitcoin $35,000–39,999.99 range showed 10%, matching the Dec 18 seed, against a venue display below 1% and 0.2¢ Yes offer. The link selected $50,000–54,999.99. Inspect the seed's 403 note, Node refresh history and missing Kalshi telemetry separately. |
| Measured | About −505 bp combined Bitstamp $48,591 and CoinGecko about $51,176. Telemetry showed Bitstamp from Dec 28 20:31Z and a separate CoinGecko $51,212 reading from Dec 31 05:40Z. The exact chart input times were invisible. |
| Deep now | An earthquake query surfaced an AI scene-editing paper. One corpus kept the previous query. An unlikely filter left results and counts unchanged on two loads. The openFDA destination differed on firm and recall number. |
| Navigation and data reuse | The newest visible digest and map window were Dec 28. The map opened with a null selection. A customer-service job displayed CSS and a software-dev adapter label. Compare the originating listing, observation dates and staged grant requirements before adjusting card fields. |

### Coverage work in this change

The supplemental snapshot contains 68 dated records across ten adapters from nine providers. Headlines cover Portuguese, Indonesian, English and French. Count both AllAfrica editions together when measuring independence. Five World Bank series use different observation months. The single historical FEWS NET record tests ingestion and cannot establish current food-price coverage. PortWatch collects 15 rows and Environment Canada five bulletins, including ended alerts. These limits do not imply exhaustive coverage.

Use `data/sources-catalog.json` → `acquisition_sources` to prioritize the remaining 33 candidates. Start with displacement and food security (IOM DTM, HDX HAPI, IPC), then labor and public spending (ILOSTAT, IATI, Open Contracting), and connectivity (OONI and M-Lab). Compare marginal unique events, language and region coverage against the existing sources before increasing ranking weight.

## P0 — Make every live claim auditable

1. **Trace a single outcome through the entire pipeline.** Capture the upstream response, normalized row, generated file, cache entry, displayed row and destination at a fixed UTC clock. Use venue + contract ID + outcome ID or side as the identity. Preserve parent event, bracket bounds and units, resolution rules, raw status, normalized status, order acceptance, close and settlement times. Retain quote type (bid, ask, midpoint or last), value, unit, observation time, status check time, fetch time and publication time. Unknown fields stay unknown.
2. **Enforce one eligibility rule.** Require verified open and tradable status for that outcome, an unelapsed close time, valid identity and fresh status and quote within documented venue budgets. Recheck on read, at expiry and after tab resume. On stale or failed refresh, show snapshot age or unavailable. Keep closed, determined, settled, suspended and uncertain rows out of live counts, rankings, matching, tension scores and agent exports. Preserve dated history. A clock passing close does not establish a winning side.
3. **Refresh per outcome.** `tools/fetch-prediction-markets.mjs` filters at collection. `assets/js/prediction-markets.js` refreshes a limited Polymarket subset in place. A successful batch cannot refresh absent rows. Invalidate cached matches on status changes and expiration. Publish blocked feeds through a monitored owner-run scheduler with staged validation and atomic snapshot publication. Keep GitHub Pages static, keys off the client, and avoid public proxies and GitHub Actions. For each venue expose last attempt, last success, eligible count, skipped rows, errors, refresh lag and status disagreements in Telemetry.
4. **Preserve identity at handoff.** Link to the exact contract when supported. Otherwise label the link “Opens event” and display the matched bracket and ID. For openFDA, resolve the canonical recall number and verify firm and record identity. Never silently substitute the first search result.
5. **Check every derived view.** `btcVenues` in `assets/js/charts.js` strips timestamps. Review `assets/js/stats.js` separately. Propagate provenance for every operand. Require compatible instruments, currencies, quote types, source windows, maximum age and maximum inter-input skew. Define and test thresholds per calculation. Withhold contemporaneous comparisons if timing is unknown or out of bounds. Display the individual prices with dates instead. A 15-minute window describes data coverage, not proof of a successful publication.

**Release gate.** Zero false-live, wrong-destination or unsynchronized live calculations in deterministic fixtures. Cover the resolved Crimean Bridge and Anthropic HIGH brackets alongside an open sibling, elapsed `KXTRUMPACT-26DEC13-T5`, `KXBTCY-27JAN0100-B37500` with another bracket selected by default, the Dec 28 Bitstamp and Dec 31 CoinGecko inputs, and a different recall returned for a similar ID. Include valid controls, missing status, stale seed, partial responses, 403, 429, clock rollover, offline cache and recovery. Check Dark Movers, Explorer, Measured, the related-market modal, static hubs, Agent Hub and machine-readable exports.

## P1 — Verify relevance and source coverage

- In `assets/js/bulk-live.js`, return the effective query, request revision, corpus, source window, fetch time and actual delivery mode with each response. Some loaders return fallback rows inside successful calls. Separate query hits from global context and dated seed fallback. Cancel or discard superseded results. Show loading, applied filters, matched count, zero results and errors. Check GDELT, arXiv and GLEIF with a known match, an unlikely term, and rapid topic changes with reversed response order. Assert zero unrelated fallback rows counted as matches. Show why each agent keyword hit matched.
- Validate subject, event, geography, date, threshold and resolution conditions before offering a related market. Explain evidence and score. Keep topical similarity separate from directional evidence. Suppress weak pairs and label hypotheses. Negative controls include FDA/Mars and Cuba/Fuentes. A leadership change headline cannot alone establish regime collapse. Evaluate a held-out, independently labeled set across venues, languages and topics. Report precision at K, recall, abstentions and unsupported claims with denominators, including ambiguous cases.
- For each new or repaired feed, record the provider family, upstream source, rights, auth, native ID, data format, cadence and delivery method. Verify a parsed observation and its destination before marking a feed verified. Test browser reads from https://newsmash.org including required preflights. Treat an external HTTP success as insufficient proof of CORS. Keep restricted or untested feeds explicitly identified. Track snapshots by publication time separately from the five-minute browser sweep.
- Preserve source language, event country and publisher country separately. Normalize GDELT codes with a documented crosswalk. Validate Unicode tokenization and independence by publisher and syndication chain. Remove transport method from authority scoring. Compare ranking changes on the same inputs before releasing them.

## P2 — Preserve context and make existing data useful

- Round-trip view, selected signal, filters and query through links, reload and Back. Test Dark Movers to leaderboard, static signal to spotlight to Observatory and back, and Grants search. Align static and browser navigation labels.
- Show latest available digest and GDELT windows, publication age and fallback. Label slider direction and dates. Replace null selection with instructions and add legible geographic and cluster cues.
- Sanitize job previews, classify by actual role and expose pay, location, type, publication, discovery and verification times when available. Show grant prerequisites and staged deadlines on collapsed cards.

## P3 — Verify usability and regression safety

Keep the ranked stream, related-market modal, source links, interactive charts, grants filters and radio fallback. Test keyboard-only operation, reduced motion, readable cards and charts on mobile and desktop, persistent signup dismissal and a failed station with retry followed by a working station.

## Validation and monitoring

Run relevant `tools/test-*.mjs` suites with fixed-clock fixtures. Repeat representative human and agent journeys with cold, warm and storage-denied caches. Compare a stratified sample directly against provider records at matching times and quote types. Publish numerator, denominator, unknowns and observation window per surface. Alert on stale-as-live results, identity mismatches and missed refresh budgets.

Over 30 days, compare collected, retained, ranked and actually displayed records by language, region, provider family, topic and evidence type. Measure independent provider concentration, top-K amplification, failure and fallback rates, and timestamp completeness. Use domain-specific baselines, report missingness and compare matched time windows. Keep added coverage only where it contributes distinct observations or genuinely independent corroboration.
