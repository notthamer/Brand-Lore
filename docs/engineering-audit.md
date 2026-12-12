# Engineering audit, 2026-10-31

## Summary

This audit read the codebase through five lenses: performance, enhancement, technical debt, reliability and scale. Each lens produced 12 findings, 60 in all. Every finding then went to two adversarial verifiers, who re-read the code, re-measured the claims against the cached data for Stripe, Linear, Vercel and Airbnb, and in several cases reproduced the failure with a fake fetcher, a fake npx, the real Dembrandt binary or a killed browser. 12 findings held, usually with corrected numbers. 7 split the verifiers and are listed as contested. 41 were refuted. Where a verifier's number differs from the original claim, this report uses the verifier's. Most refutations came from the performance and scale lenses, because the savings were small next to archive time or the proposals targeted a hosted, many-brand pipeline that SPEC does not plan: the site serves 15 pre-generated brands. Three things matter most. First, Stage 4 and the web have nothing stable to build on: eras.json carries no archive timestamps, gaps, identity, per-month colours or base months, brand-history.json does not exist although SPEC requires it, and no code gathers the dated events that every why must cite. Second, failures are cached as success: a Dembrandt error, a failed style pass, a fallback extraction and an archive outage all end up as finished months that never retry. None has fired on the four brands, but a new user with no API key, a broken browser or a bad archive day would get a quietly wrong timeline. Third, the four development brands were tuned on a code path new brands never run: a fresh extract and `--renormalise` build the brand record in different orders and disagree on 38 of 128 months. Boundaries and eval are unchanged, but era cards differ.

## Findings that held

Ordered by impact, then by effort. Paths are under `packages/core/src` unless shown otherwise. Impact and effort show both verifiers' ratings where they differed.

| # | Lens | Finding | Impact | Effort | Where |
| --- | --- | --- | --- | --- | --- |
| 1 | Enhancement | eras.json lacks what Stage 4 and the web need: base month, archive timestamps, gaps, identity, per-month colours. brand-history.json is never written | High | Days | `detect/run.ts:28-61`, `detect/eras.ts:325,335` |
| 2 | Enhancement | Explain has no event source, though cached pages already hold dated, citable copy on 8 of 19 boundary windows | Medium to high | Day to days | `ingest/cdx.ts:9`, `ingest/identity.ts` |
| 3 | Debt | Fresh extract and `--renormalise` build the brand record in different orders: 38 of 128 months differ | Medium | Hours | `providers/brandlore/index.ts:134-144`, `extract/run.ts:313-345` |
| 4 | Reliability | Dembrandt's error JSON is accepted and cached as an ok month with black and white tokens | Medium | Hours | `providers/brandlore/dembrandt.ts:42-46` |
| 5 | Reliability | Archive 429 and 5xx answers and its outage page become final gaps, and the breaker never trips | Medium | Hours | `ingest/precheck.ts:45,141`, `ingest/checks.ts:183,188`, `ingest/store.ts:48-54` |
| 6 | Reliability | Extract depends on the archive, the live site, Claude and the clock through buildPlan: 60 months shrink to 40 offline | Medium | Hours | `extract/run.ts:135`, `ingest/plan.ts:136-166,173` |
| 7 | Enhancement | DNA requires presence in every era, so it collapses to white; Rausch holds 9 of 12 Airbnb eras | Medium | Hours to a day | `detect/eras.ts:144,346-351` |
| 8 | Reliability | Failed style passes and fallback extractions are cached as ok and never rerun | Medium | Hours to a day | `providers/brandlore/index.ts:121-150`, `extract/run.ts:213` |
| 9 | Performance | Dembrandt bundles are kept after use: 113 of 754 MB on four brands | Low | Hours | `providers/brandlore/index.ts:91-94`, `providers/brandlore/dembrandt.ts:11` |
| 10 | Debt | The css-analyzer fallback is untested and unused, defines primary its own way, and agrees with ours on 24 of 128 months; two dead exports | Low | Hours | `providers/brandlore/fallback.ts:24`, `extract/run.ts:24,362`, `providers/brandlore/index.ts:14`, `providers/brandlore/dembrandt.ts:288` |
| 11 | Reliability | Exit codes report success on failed runs, the no-key error is misclassified, errors lack context | Low | Hours | `cli.ts:100,125,156-158,195`, `detect/confirm.ts:46`, `detect/run.ts:293` |
| 12 | Reliability | The CDX range cache never expires and no_capture gaps are final, so the newest month can freeze for a quarter | Low | Hours | `ingest/cdx.ts:221-225`, `ingest/store.ts:48-54` |

## Do next

Eight items. The first five are fixes of a few hours each that change how months are cached. After them, renormalise the four brands, run `brandlore eval --all` once and log the result in DECISIONS.md. The last three lay Stage 4's foundation on that settled data.

1. **One build order for the brand record, #3.** Why: new brands run a path the four development brands were never scored on. Value: removes a split that changes 38 of 128 months, including Linear's accent on all 3 of its eras. Keeping the renormalise order changes no stored record, boundary or eval score. Hours.
2. **Make the Dembrandt step fail loudly, #4 with #10 and #9.** Why: an error today becomes an ok month with black and white tokens, and the fallback behind it is dead code that is also cached as ok. Value: closes a failure reproduced with the real binary, a NAVIGATION_TIMEOUT accepted in 3.9 s. Removes a primary rule that agrees with ours on only 24 of 128 months, two dead exports and a dependency. Unlinking the bundle in the same file frees 113 of 754 MB. Hours.
3. **Mark degraded style passes and treat the no-key error as auth, #8 with the auth part of #11.** Why: a new user without a key gets every month cached without the style pass and every boundary marked failed. Value: the pass swaps a role in 100 of 128 months and the primary in 41. Losing it on one month moves boundaries in 15 of 128 simulations, and on a three-month block in 26 of 120. Hours to a day.
4. **Make archive trouble retryable, #5 with #12.** Why: throttling, outages and a lagging index all turn into final gaps. Value: this is insurance, with 0 cases in 364 real attempts, but a 503 was reproduced as a final gap with 0 renders, and a quarterly run in the first week of a quarter can freeze the newest month for three months. Hours.
5. **Let extract read its months from disk, #6.** Why: a stage whose inputs are all on disk should not need the archive. Value: offline, Stripe's plan shrank from 60 months to 40 after 34 s of retries once the history cache was a day old, and threw by 2027-01. Listing from disk matches today's month sets on all four brands. Hours.
6. **Write brand-history.json v0, #1.** Why: SPEC requires it, and Stage 4 and the web need archive URLs, timestamps, gaps, identity, per-month colours and base months that eras.json lacks. Value: one versioned contract for Stage 4, the web and third-party front ends, and correct chips on the 3 boundaries whose chips skip the base month, including Airbnb 2013-10's `#00B0FF → #00B0FF`. First keep Airbnb's 6 gap months out of eras. Days.
7. **Replace all-eras DNA with survival spans, #7, written into brand-history.json.** Why: the DNA strip, the Then and Now view and Stage 5's DNA constraint will read this field, and today it says white. Value: Airbnb's DNA becomes Rausch, the primary of 9 of 12 eras since 2014-10, and Stripe's becomes blurple, held since 2016-10. Hours to a day.
8. **Gather event candidates from cached pages, #2, as Stage 4 step 1.** Why: SPEC requires every why to cite a dated event or say none was found, and no code gathers events. Value: cached homepages alone hold the actual cause on 3 of 19 boundary windows and a plausible one on 5 more, each already carrying an archive URL and timestamp. A day to days.

Not in the sprint: the rest of #11, which is low impact. If there is slack, the cheapest contested items are the 30-minute doc fixes and the one-hour abort when the browser is gone.

## Findings by lens

### Performance

**#9 Stop keeping Dembrandt bundles after use**

Evidence. ErasProvider.extract writes `extract/bundles/<month>.bundle.html`, the page with its CSS inlined, at index.ts:93 and never deletes it. Nothing reads these files once Dembrandt returns: renormalise, detect and recheck all read page.html and styles/. Re-measured, the bundles take 14.8 MB on Stripe, 18.3 on Linear, 25.7 on Vercel and 57.3 on Airbnb, 113 of the four brands' 754 MB. Each is 1 to 3.6 MB. The original claim that they are rewritten every run is wrong: cached and reused months skip extraction, so Stripe has 60 extractions but 28 bundles. A write that size is trivial beside a 23 s Dembrandt run, so the gain is disk only, and snapshots still dominate at 56 to 306 MB per brand.

Proposal. Unlink the bundle in a finally block once Dembrandt returns. The in-memory server and the `--keep-bundles` flag in the original proposal are not needed, because bundleSnapshot rebuilds the file from page.html and styles/ whenever someone wants to inspect it.

Risk. Low. The file is useful when Dembrandt misreads a page, and it can be rebuilt on demand.

### Enhancement

**#1 eras.json lacks what Stage 4 and the web need**

Evidence. None of the four eras.json files contains a capture timestamp or a web.archive.org URL. They list no gap months: those live only in ingest.json and snapshots/*/meta.json. Airbnb has 8. Vercel's 33 all fall before its 2020-04 start, so they matter less than first claimed. There is no reused flag and no identity block: brandName and previousDomain, zeit.co for Vercel, live only in identity.json. `series` holds scores but no colours, so the barcode has nothing to slice. Logo paths are cache file names and there is no kept list. Nothing writes brand-history.json, which SPEC requires. Chips take their before value from the month just before the boundary, at eras.ts:325 and 335, while the score compares against the base month. The two differ on 3 boundaries, and on Airbnb 2013-10 the card reads `primary: #00B0FF → #00B0FF`. A verifier also found 6 Airbnb months that meta.json marks as gaps still sitting in eras: 2020-10 was judged against the error page captured for 2020-01.

Proposal. Add a pure assembleHistory that writes a versioned brand-history.json from cached files. Per month: status, gap reason, timestamp, archive URL, reusedFrom, role colours, palette weights, hero and full paths. Per boundary: baseMonth, prevMonth, chips computed from the base month to the first month, kept tokens and the between range. Add an identity block, asset paths relative to the file, a JSON Schema and one fixture, so the web build and third-party front ends share one contract. Keep the 6 Airbnb gap months out of eras first, which adds effort.

Risk. Schema churn while Stages 4 and 5 land: freeze a v0 and only add fields. Computing chips from the base month changes some chips and review cards. The vision step is told the chips are facts but sees heroes from the previous era's last month, so changing chips also means checking what vision is shown.

**#2 Explain has no event source: mine the archive's own dated record first**

Evidence. No code gathers events: a search for event, funding, newsroom and press finds nothing. SPEC requires every why to cite a dated event or say none was found, and the only key it promises besides Taste is an LLM key. The archive already holds dated, citable copy. On cached pages alone, across 19 boundary windows, one verifier found the actual cause on 3: 'Introducing the Bélo' at Airbnb 2014-10, the Trips keynote at 2017-01 and '2025 Summer Release'. A plausible cause shows on 5 more: Next.js Conf 2020 and 2023, Sessions, Go Near and Initiatives. 4 windows show only unrelated launches and 7 show nothing. The other verifier found 8 of 19 windows linking dated posts such as 'ZEIT is now Vercel' and '$21M in funding'. Three corrections: the Vercel 2024-10 page has no Next.js Conf copy, Guest Favorites at Airbnb 2024-01 falls mid-era, and 6 of 11 Airbnb boundaries have no candidate at all.

Proposal. Add `brandlore events <url>` as Stage 4 step 1. For each boundary window, the between range plus one step either side, collect candidates with archive URL and timestamp from cached page.html: headline, subhead and banner diffs, and the post slugs already present in homepage links, such as blog/zeit-is-now-vercel. heroCopy and the archiveUrl in meta.json can be reused. Drop the CDX query for newsroom index titles from the original proposal, since the slugs make it unnecessary. An optional web-search tool behind the LLM key can add outside sources. The art director may cite only candidate ids, and anything uncited becomes 'no event found'.

Risk. A launch that happens to coincide with a redesign invites a false citation, and announcement copy can be a campaign rather than the cause, so cite only what the page says caused the change. Blog page titles need HTML parsing. If CDX is queried at all, use exact URLs with limits, since prefix queries time out on large hosts, see overfit-audit #100.

**#7 DNA requires presence in every era, so it collapses to white**

Evidence. DNA keeps a token only if every era's representative has it, at eras.ts:349-351, and the palette comes from each era's last month only, at :144. So Airbnb's dna.colors is `['#FFFFFF']`, Stripe's is `['#FFFFFF','#23364E']`, Vercel's is white and three greys, and fonts is empty on all three. Yet Rausch, #FF5A5F to #FF385C at ΔE_OK 0.048, inside the 0.08 rule, is the primary of 9 of 12 Airbnb eras since 2014-10. Stripe's blurple family, #6772E5, #635BFF and #533AFD, with steps of 0.067 and 0.066, holds 3 of 5 eras since 2016-10. A spans prototype gave Rausch and a geometric sans since 2014-10 and blurple since 2016-10. Corrections: Circular stops at era 11, the Then and Now kept list is pairwise, and only review.ts:38 and a log line read dna today, because the DNA strip and Stage 5 are unbuilt. dna is also computed before settling, so Airbnb counts 13 eras instead of 12.

Proposal. Replace the all-eras rule with survival spans per token: colour families chained across consecutive eras at ΔE_OK ≤ 0.08, face key and classification, logo identity and radius bucket. Store `{token, role, since, eras, shades[]}` for spans that reach the current era, with the strict all-eras set beside it. Flag neutrals separately so white never headlines. Build it from all era months, not only the last, and after settling.

Risk. Chained ΔE can drift through small steps into a different colour, but a cap on total drift would cut Stripe's blurple, which drifts 0.125 end to end. Palette chains add noise unless filtered by role. Spans also depend on the boundaries being right.

### Debt

**#3 Fresh extract and --renormalise build the brand record in different orders**

Evidence. A fresh extract runs enrich, then the style pass, applyStyle, enrich again with model textures, then applyStyle, at index.ts:134, 142 and 144. `--renormalise` runs one enrich with model textures before any role swap, then applyStyle, at run.ts:344-345. enrich computes the accent by area and the hero stats from brand.colors, and applyStyle's role swaps change those colours. Replaying both orders over all 128 cached raw months, accent differs on 35, style class on 8, and whole records on 91, because features also differ on 87. Stored records match the renormalise order on 128 of 128 and the fresh order on 90, so the four brands were tuned and scored on a path new brands never run. Boundaries, confidences and eval are identical under both orders: the largest score change is 0.04 and none crosses 0.30. Era cards still differ. On the fresh path the accent collapses to the primary on all 3 Linear eras, on Vercel 2020-10 at #000000 and on Stripe 2020-07, and Linear 2024-07 drops the model's #5E6AD2 for #FFFFFF and logs a false "rerun with --restyle". No parity test exists.

Proposal. Write one pure assembleBrand in providers/eras, taking the raw output, the snapshot and an optional style, with a fixed order: normalise, logo and favicon, enrich, applyStyle. That is the renormalise order, so stored data and eval stay unchanged. Call it from both ErasProvider.extract and renormalise, leaving the provider only the Dembrandt run and the style call. Add a test that runs one fixture month through both entry points and asserts identical records. Log the choice in DECISIONS.md.

Risk. Low. Stored records already follow the renormalise order, so nothing on disk changes. Had the fresh order won, about 27% of months would change accent.

**#10 The css-analyzer fallback is untested, unused and defines primary its own way**

Evidence. When Dembrandt fails, fallbackFromCss runs, at brandlore/index.ts:129. Its primary is the most frequent chromatic colour in a 0.1 to 0.9 lightness band, at fallback.ts:24. Dembrandt's normaliser takes the most saturated colour with at least 3% share in 0.08 to 0.92 plus a chroma waiver, at dembrandt.ts:207-213, and Taste's ranks by chroma in 0.08 to 0.92, at taste.ts:159. Run on the 128 cached months, the fallback's primary matches ours on just 24. It has no tests and no real use: all 128 raw records have Dembrandt output and every ledger shows 0 failed. extract/run.ts:24 imports it only for `void fallbackFromCss;` at line 362. ctaHint, at brandlore/index.ts:14, and ctaColour, at dembrandt.ts:288, have no callers. The verifiers found it worse than claimed: a fallback month is cached as ok, is never marked stale and can seed reuse chains, while a failed month retries and detect skips it. A missing browser install would quietly send every month to the fallback.

Proposal. Delete the fallback, the `void` import, ctaHint, ctaColour and the css-analyzer dependency. Record a Dembrandt failure as a failed month, which already retries and which detect already skips. The fifth-brand measurement in the original proposal is unnecessary.

Risk. Low. No cached month uses the fallback, so no coverage is lost.

### Reliability

**#4 Dembrandt's error JSON is accepted as a successful extraction**

Evidence. With `--json-only`, Dembrandt prints `{url, error:{code, message}}` to stdout and exits non-zero on extraction errors and timeouts. runDembrandt rejects only when nothing starting with `{` was printed, at dembrandt.ts:45. A verifier ran the real Dembrandt 0.39.2 against a refused local port: it printed a NAVIGATION_TIMEOUT error, exited 67, and runDembrandt resolved in 3.9 s. Normalised on real Stripe snapshots, that JSON gives #000000 for primary, accent and text, #FFFFFF for surface, 'unknown' fonts and radius and an empty palette, and ErasProvider writes status ok. Extract never retries an ok month and detect reads it as real. None of the 128 raw runs holds an error today. Corrections: the BROWSER_UNAVAILABLE code never fires in practice, since a missing binary auto-installs or reports EXTRACTION_FAILED, and exit 3 is SYNC_FAILED with valid JSON.

Proposal. Reject when the parsed object has an `error` key or lacks `colors` or `typography`, and put the error code in the message. Do not reject on exit code alone, because exit 3 carries a valid result. Stop the whole extract when the message says the browser is missing, keyed on the message rather than the code. Do this together with #10, or a rejected month falls through to the fallback, which is also cached as ok. Add a unit test that feeds the error JSON.

Risk. Low. A future Dembrandt that adds a top-level `error` field to successful output would be rejected, so check schemaVersion alongside.

**#5 Archive 429 and 5xx answers and its outage page are stored as final gaps**

Evidence. Reproduced with a fake fetcher: a 200 row answered with 429 or 500 to 504 makes precheckCapture return `{ok:false, reason:'status 503'}` with no gapReason, so nothing renders and the month becomes gap 'precheck'. A redirect row answered with 408, 502 or 504 becomes redirect_unarchived. At render time 500, 502 and 504 count as http_error, and the 'Wayback Machine is having trouble' page counts as wayback_error_page. isDone retries only archive_error, so all of these are final, and none calls breaker.fail. In an outage the run marks every remaining month a final gap at about one request per second. This contradicts precheck's own docstring and line 83, which say a throttled archive should not become a skipped capture, and the redirect path already returns ok on 429 and 503. It has not happened yet: 0 cases in 364 real attempts, and `--retry-gaps` recovers.

Proposal. Put the transient set in one function, isTransientArchiveStatus, used by precheck, render and classify. In precheck, treat 408, 429 and 5xx as unknown and let the render decide, or throw RetryableError. Classify 5xx and the trouble page as archive_error and feed breaker.fail. Add tests with fake 503 and 504 fetchers that check the month stays not done.

Risk. A capture that really is a permanent 5xx would retry on every rerun. Cap it at three archive_error reruns per capture, recorded in attempts, before it becomes a content gap.

**#6 Extract depends on the archive, the live site, Claude and the clock through buildPlan**

Evidence. Without `--months`, extract calls buildPlan, at run.ts:135. That calls the Availability API, refetches history after 24 hours, can call Claude for identity, probes the live site with HEAD and requeries CDX when the range moves. A verifier copied Stripe's caches to /tmp and stubbed fetch to fail. With a fresh cache the plan had 60 months. Once history.json was over a day old, as it is today, the plan spent 34 s on retries and shrank to 40 months, quietly dropping the early years. At 2027-01-05 it threw 'CDX network: fetch failed'. A flaky Availability answer gives 0 months. The cached identity.json is ignored, because it is read only when the history fetch succeeds and identity is wanted. Extract also ignores `--no-identity` and `--start`. Detect already reads extract files from disk and months already on disk survive, so this only bites when the archive is unreachable.

Proposal. Have extract list its months from snapshots/*/meta.json, filtered by `--from`, `--to` and `--step`, and never call buildPlan. This matches today's month sets on all four brands. In buildPlan, read identity.json whatever the history fetch returns. Drop the original idea of defaulting to the range in ingest.json: refine runs overwrite that file, and it would freeze `to`.

Risk. Low. Document that the months on disk win.

**#8 Failed style passes and fallbacks are cached as ok, mixing extractors within a timeline**

Evidence. When the style pass throws, from a missing key, a 401, a 429 or 529 after the SDK's two retries, or a network error, the catch at index.ts:146 writes status ok with `raw.style={error}`. A Dembrandt failure writes an ok record from the fallback. An ok record is never rerun, since staleExtraction looks only at timestamps. The only way out is a full `--renormalise --restyle`, which keeps fallback months as they are. The pass matters: its role swaps appear in 33 of 53 Airbnb months, 22 of 27 Linear, 27 of 28 Stripe and 18 of 20 Vercel, and it swaps the primary itself in 41 of 128. In a pure detectEras simulation, unstyling one month changes boundaries in 15 of 128 cases, and unstyling a three-month block does so in 26 of 120. Today 0 of 128 months are degraded, and the sustain rule and the vision 'same' demotion catch scattered blips. The real risk is a new user with no key or no Dembrandt browser, whose every month is silently cached as degraded.

Proposal. Store status ok plus `degraded: ['style']`, or 'fallback' if #10 is not done. Have extract rerun degraded months by default, reusing the cached Dembrandt output as `--restyle` does. Stop the run on the first auth or quota error with restyleStopReason, as renormalise does. Have detect log degraded months and keep them out of the base, as with noBase.

Risk. Detect's noBase logic breaks when every month is degraded, so that case needs its own handling. Failed calls are not billed, so reruns while the API is down cost little, but still gate them on the error kind and stop after a few tries per month.

**#11 Exit codes report success on failed runs, and errors lack context**

Evidence. ingest exits 0 when summary.ok is above 0, and ok counts cached months, so a rerun where every new render failed still exits 0. extract exits 0 unless every run failed, so 1 success and 39 failures exit 0, and style degradations count as successes. detect never sets an exit code. classifyApiError returns 'other' for the SDK's 'Could not resolve authentication method', so detect never sets partial and marks every boundary failed. restyleStopReason already catches that message, tested at normalise.test.ts:112, but detect does not. The top-level catch prints only err.message. A truncated hero.png makes extract die with pngjs's 'There are some read requests waitng on finished stream', naming no month or path, because loadFingerprints has no try. Corrections: boundaries are demoted on failure whatever the error class, nothing reads ingest.json, and the real data shows 0 of 322 bad heroes and no failed extract or confirmation. The truncated PNG is contrived.

Proposal. First, treat the status-less authentication error as auth in classifyApiError; the verifiers agree that part is clearly worth it. Then define exit codes: 0 all done, 3 partial with retryable months, degraded months or unconfirmed boundaries left, 1 fatal, 2 not archived. Wrap per-month work so errors carry the month and path, and print the stack under `BRANDLORE_DEBUG=1`. A runs.log per brand is optional.

Risk. Scripts that treat any non-zero exit as failure will start failing on partial runs. Document code 3 as the honest answer.

**#12 Recent months freeze: the CDX range cache never expires and no_capture gaps count as done**

Evidence. loadCaptures reuses cdx.json whenever the cached range covers the requested one, with no age check, at cdx.ts:222, while history.json has a one-day check at :151. All four caches end at 202610. isDone treats a no_capture gap as final unless `--retry-gaps` is passed. The archive index lags about a week: linear.app, fetched 10-29, and nintendo, fetched 10-30, both stop at 20261023, and Linear has no page capture by day 3 in 19 of 69 months. So a default quarterly run in the first week of January, April, July or October can write a final no_capture gap, and because the cache key is the last planned month, the cache stays stale for the whole quarter. It has not happened yet: all four 2026-10 months are ok. The link to Stage 5 was overstated.

Proposal. A smaller fix than first proposed. Refetch the CDX range when the cache predates the close of its last month, which is two requests. Treat no_capture and precheck gaps within three months of now as not done, using meta.renderedAt to decide rather than a new field.

Risk. Brands that are run often make one more small paced query per run, which the measured budget of one request per second absorbs.

### Scale

No scale finding held. Two are contested and ten were refuted, mostly because they target a hosted, many-brand pipeline that SPEC does not plan: the site serves 15 pre-generated brands, and open-source users run on their own machines and IPs.

## Contested

The two crash findings agree on a one-hour fix, abort the run without writing when the browser is gone, even where they disagree on impact.

- **Performance. Parallel vision calls, cached voice reads, recorded cost.** For: a fresh Airbnb detect makes 14 confirm calls in about 60 s serially, a rerun spends about 25 of its 26 s on 12 Haiku voice calls, and confirm caches and restyle never record spend. Against: running 4 confirms at once saves about 40 s on Airbnb and 4 to 13 s elsewhere, about 2% of an extract, while four parallel Opus calls risk 429s that demote boundaries; cost recording is the separate, worthwhile part.
- **Enhancement. A blind labelling tool and a role-adjudication page.** For: review renders only detected boundaries from eras.json, so it can neither record a miss nor label blind, and the held-out protocol asks for blind labels on 10 to 12 brands. Against: no held-out brand is ingested yet, the click-to-label path has never been used, a static contact sheet from Stage 1 output meets the protocol in hours, and a font cannot be picked blind from a screenshot.
- **Enhancement. User-facing token labels are raw CSS identifiers.** For: 4 of 5 type chips read raw, such as `__Inter_20951f … → __geistSansFont_9294e1 …` on Vercel 2023-10. Against: the vision step saw those strings and still wrote Söhne, Geist Sans and Whitney, per-row names in fonts.json would mislabel Inter Tight and Neue Haas, and a 10-line label-time prettifier fixes all 37 families with no rerun.
- **Debt. CLAUDE.md, DECISIONS and the pacing doc contradict the code.** For: five drifts check out: ten years against a 180-month window, extract called free at $0.0153 a month, two retunes never logged, and render backoff of 5 s to 90 s against the documented 2, 4, 8 and 16 s. Against: brand-history.json is SPEC's planned file, the Stage 3 tick meets SPEC's aggregate target, the line fixes take 30 minutes, and a doc generator plus a test that parses DECISIONS cost more than they return.
- **Reliability. A browser crash or full disk becomes a final nav_error gap.** For: a closed browser throws TargetClosedError, which is saved as nav_error, marked done and counted as ok by the breaker. Against: 0 of about 360 months show it, `--retry-gaps` recovers, relaunching would retry crashing pages forever, and an isConnected check plus an abort is enough.
- **Scale. Artifacts carry no code or rule version.** For: the data already mixes generations: Stripe 2024-06 and Airbnb 2016-07 were re-rendered after their Dembrandt output, ctaProbe is on 4 of 145 Stripe months, and staleExtraction misses this. Against: stamps do not reduce the $410 or 21 IP-days a global change costs, eras.json already stores weights and thresholds, and a renderer hash marks everything stale; normaliser and prompt hashes are the useful part.
- **Scale. A Chromium crash turns every remaining month into a final gap.** For: after SIGTERM to Chromium, Node stays alive, newContext throws TargetClosedError in 1 ms and the month becomes a done gap. Against: a renderer crash leaves the browser connected, 0 of 364 attempts show it, `--retry-gaps` recovers, and an hour's fix covers it; per-brand containers are separate infrastructure.

## Refuted

**Performance**

- Run extract alongside ingest: extract already defaults to concurrency 1, so logged runs were serial; raising that default gets about half the saving, while pipelining adds a second archive page load that DECISIONS records as hitting the throttle.
- Block archive URLs in Dembrandt bundles, about 6 s a month: Chromium attempts 3,273 archive requests, not 24,002, and run time within each brand ignores them; only 4 months with 100 or more fetches run 10 to 15 s slower.
- Test Sonnet or Haiku for the Opus style pass: saves $0.15 to $0.72 a brand on user-paid keys, there is no Opus-against-Opus baseline to prove no regression, and restyle overwrites the Opus output in place.
- Downscale screenshots sent to Claude to 960x600: saves $0.09 to $0.27 a brand once, not enough to risk the vision gate behind 13 of 14 rebrands.
- Gzip page.html and stylesheets, 240 MB on four brands: it is a gitignored local cache, under a cent a month in object storage, and readers that catch errors as empty strings would silently read nothing.
- Time render phases and tune the 15 s networkidle cap: archive speed drives render time, not the cap; per-phase timing, about an hour, and overlapping the precheck, about 2 to 3 minutes a brand, are the solid parts.
- Store full.jpg's height and keep a 960 px preview: saves about 16 MB a brand, cannot be undone without re-rendering from the archive, and needs a resizer Node lacks; storing scrollHeight alone is worth it, since 180 of 322 heights hit the 6000 cap.
- Use the Message Batches API: saves about $0.83 per four-brand restyle and about $4 once across 15 demo brands, against a day of polling, expiry and a second code path.
- Call Dembrandt in-process with one shared Chromium: saves about 0.45 s on 18 to 35 s months, about 2%, moves Dembrandt to another Chromium build and loses process isolation; running node on the resolved bin gets half the saving in an hour.
- Fold the repeated hero decodes and the double enrich: about 0.3% of a month, and skipping the second enrich changed output in 45 of 50 months because applyStyle swaps the colours it depends on.

**Enhancement**

- Serve snapshots as the brand's own origin so Dembrandt's logo signals fire: 52 of 176 months lack a logo, but mostly for other reasons, data-URI CSS backgrounds, a 21x18 px mark under the 24 px floor, image bytes the cache lacks; rewriting home links alone fixes Linear's 12.
- Area-weighted paint pass for palette weights: Stripe's hero is a WebGL canvas or a raster image the pass would file as media, nothing reads the weights yet, and quantising the existing hero.png covers 85 to 98% of the hero in hours.
- Media-masked layout signature for photo-led heroes: it causes no errors today, Airbnb scores 9 of 9, the Linear evidence was wrong, and there are no held-out labels to tune a new threshold.
- Perceptual hash of a header crop for logo identity: removing logo flips moves no labelled boundary, and filtering Dembrandt's hero and footer picks or rendering the SVG for comparison fixes the false chips in hours.
- Bisect between-ranges to a one-month window: 9 or 10 of the 44 months are already rendered, bisection's 39 renders is barely below rendering every month, and `ingest --step monthly` plus `extract --months` already do it.
- Judge style per era with hysteresis: the per-month call must stay for its role swaps and textures, and hysteresis lowered era top-1; the real bug is that representative counts abstentions as a class, and ignoring them lifts top-1 from 8 to 11 of 22.
- Stitch the predecessor domain for renamed brands: it affects 1 of 10 cached hosts, Vercel's 2020-04 page already says "ZEIT is now Vercel", and a link in brand-history.json costs hours instead of reworking five host-keyed modules.

**Debt**

- The published CLI cannot run because tsx and Dembrandt are devDependencies: nothing is published, the npm name eras belongs to an unrelated package, and on the documented clone path the lockfile pins Dembrandt 0.39.2, which all 128 raw records show.
- No on-disk contract has a schema version: a version cannot recreate fields old files never had, no bug traces to the field-sniffing branches, and the public contract is brand-history.json; a schemaVersion stamp and a renderer revision take hours.
- Renderer helpers swallow exceptions as 0: render-dom.test.ts already runs them in real Chromium, 6 of 6 pass, and no swallowed failure shows in the data; testing the CSSOM step and recording its errors is the hours-sized part.
- Corrupt JSON is read as missing and overwritten: 0 of 1,230 JSON files are corrupt, labels are in git, and the ledger can be rebuilt from extract records; ENOENT-only catches are enough.
- Provider boundary leaks and cross-stage imports: no eras.taste.json exists, insights never feed the score, and there are no runtime import cycles; moving classifyApiError and MODEL_PRICES is a 30-minute tidy-up.
- Four LLM call sites each own model, pricing, retries and caching: voice costs about $0.0003 a call and the SDK already retries twice; a voice cache plus a model check in the confirm cache takes about an hour.
- Helpers re-implemented with diverging behaviour: the duplicates are real but change no output, and swapping extract's logo normaliser into detect would break logo detection.
- CTA logic split between renderer and extract, with a dead English-only probe: the probe only fires when candidates exist, so it changes nothing; delete about 20 lines instead of building an adapter.
- Orchestrator files of 400 to 600 lines: page.evaluate forbids inner functions, the pure parts are already tested, and only the BrandStore accessors pay off, in about an hour.

**Reliability**

- No atomic writes, and Ctrl-C exits mid-write: 0 torn files among 1,226 JSON, 322 PNG and 322 JPG files, and writes take about 1.3 ms of a 23.7 s render; making review refuse a label file it cannot parse is the part worth keeping.
- Paid Taste calls are not idempotent or resumable: ledger rows match the extract records on all four brands, all 10 POSTs were accepted in about 1 s, and the worst case is four calls at $0.33 on a benchmark provider now at 0 credits.
- Runtime needs devDependencies and two browser installs with no preflight: it fails only off the documented clone path, Dembrandt installs its own browser on first launch, and the proposed require.resolve throws ERR_PACKAGE_PATH_NOT_EXPORTED.
- Linux and Windows gaps: nobody runs it there yet and 0 of 128 runs fell back; the one real bug is spawning npx without a shell on Windows, fixed by spawning process.execPath on the resolved Dembrandt bin and warning when not on macOS.
- data/.lock races and PID reuse: the race needs two launches in the same instant and PID reuse hits about 0.4 to 0.6% of the time; a wx create, SIGTERM and SIGHUP handlers and a delete-the-lock hint are enough.

**Scale**

- One data/.lock serialises every brand: a lock left by SIGTERM clears itself, no workers exist, and taking extract off the lock would add archive bursts because Dembrandt loads archive URLs.
- One egress IP renders about 2,500 pages a day, so 1,000 brands need 21 IP-days: no 1,000-brand plan exists, SPEC caps hosting at 15 pre-generated brands, about 8 hours, and local users render from their own IPs.
- No queue or job model: the hosted site only reads core output and runs no pipeline in v1; an in-process `brandlore run` with a progress file gets most of the value in a day.
- Incremental refresh freezes the newest month: it overlaps held #12 and was refuted as a scale problem, because it has never happened and a three to five line fix covers it.
- Per-brand trees of small uncompressed files: 754 MB on four brands, about $2 a month on R2 even at 1,000 brands, and Playwright, Dembrandt and review need local files; only dropping bundles is cheap, see #9.
- Stages 1 to 3 cost about $0.70 a brand in model calls: closer to $0.58 for a fresh brand, hosting is capped at 15 brands, and the style pass is no tie-breaker, since it swaps the primary in 41 of 128 months.
- The ledger covers only Stage 2: about $2 is unrecorded against $5.28 in the ledgers and meta.json already keeps per-attempt time; mergeLedger in renormalise and detect plus an append-only ingest log take hours.
- Dembrandt and tsx as devDependencies pull an unpinned Dembrandt: the same as the debt finding, since the lockfile pins 0.39.2 on the documented path and the npm name is taken.
- Every plan and extract scans all meta.json and re-contacts the archive: the scan reads 360 files in about 20 ms, and CPU-count concurrency would burst the archive; extract listing months without buildPlan is the real part, see #6.
- The dial would load full-size PNG heroes: packages/web does not exist yet, and next/image will make WebP, srcset and placeholders without pipeline code.
