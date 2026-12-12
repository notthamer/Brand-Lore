# Stage 4 draft design (not approved)

Written 2026-10-31 by a design pass over the code and the four development brands' data, before the experience spec. It is the starting point for the Stage 4 plan, which is still to be written and approved in plan mode. Where it and `docs/brand-history-contract.md` §2–§4 and §8 differ, the contract wins: it adds `why.status: stale` with `boundaryRef`, two state axes per month (capture and tokens), the one-pair rule for chips and the Then image, `verdict.pairSeen`, `roleSource` for style-pass roles, and model ids under `reading`.

Open questions for the Stage 4 plan: why wording (templates only, or model-written with a validator), sources (archive and Hacker News, paid web search, or cached pages only), DNA meaning (heirlooms with the strict set kept, or strict only), and pace (pause after each task, or straight through).

---

## Draft

Paths are written as `core/...`, where `core` = `packages/core`. Names follow the rename: CLI `brandlore`, provider `brandlore`, `src/providers/brandlore`. The detection file stays `data/<host>/eras.json`.

## 0. What the code and data showed (these shape the plan)

1. **The base month is never stored.** `detectEras` scores each boundary against the base month (`sorted[base]`, `core/src/detect/eras.ts:281`). The boundary record keeps only `index`, and chips use `sorted[index-1]` (`eras.ts:325,335`). The `noBase` set is computed in `detectWithoutBroken` but never written to `eras.json`. A history assembler therefore cannot recompute chips from the base month unless detect writes it out.
2. **Gap months still sit inside eras.** On `airbnb.com`, 6 months marked gap in `meta.json` are inside eras (2019-07, 2020-01, 2022-10, 2023-04, 2023-10, 2024-01). Detect only checks `extract status === "ok"`.
3. **Voice reads are not cached.** `readVoice` runs on every `detect` run. A detect rerun therefore costs money and changes the voice fields at random, which breaks "reruns skip finished work".
4. **Digests do not help bisection on these brands.** Airbnb 2014-07-15..10-16 has 93 daily captures and 93 distinct digests; Stripe 2016-07..10 is the same. "Raw fetches only where digests differ" saves nothing on dynamic homepages. The real budget is about log2(days) plus one verification fetch, which matches the lore doc's 5 to 7.
5. **`page.html` has no script tags.** `stripScripts` (`core/src/ingest/store.ts:47`) drops every non-JSON `<script>`, so the stack lane must use the `techStack` two-signal markers, link/img/iframe hosts, GTM ids in `<noscript>`, and font files. Script hosts appear only in raw `id_` HTML.
6. **Nothing decodes HTML entities.** `heroCopy` and `titleOf` return `&amp;` as is. Verbatim quotes need a decoder; parse5 is already a dependency.
7. **No CDX prefix query and no raw-HTML fetch are exported.** `fetchCdx` is private. `PACE_MS` has no entry for `hn.algolia.com`, so it would get 0 ms pacing.

## 1. Task list (one session and one commit each)

| Task | Command | Network / model | Writes |
|---|---|---|---|
| A0 Stage 3 contract fixes | `brandlore detect` (rerun) | voice calls once, then cached | `eras.json` (+`baseMonth`, `prevMonth`, `noBase`), `voice/<hash>.json` |
| A History v0 | `brandlore history <url>` | none | `data/<host>/brand-history.json` |
| B1 Events from cache | `brandlore events <url>` | none | `events/facts.json`, `events/lanes.json`, `events/candidates.json` |
| B2 Bisection and provenance | `brandlore events <url> --fetch bisect,provenance` | archive, 1 req/s, lock | `events/raw/<ts>.html`, `events/bisect/<start>.json`, `events/provenance.json` |
| B3 Ledger, HN, rename | `brandlore events <url> --fetch ledger,hn,rename` | archive and HN, paced, lock | `events/ledger/<prefix>/…`, `events/ledger.json`, `events/hn/<win>.json`, `events/rename.json` |
| C1 Explain without the model | `brandlore explain <url> --no-model` | none | `data/<host>/explain.json`, then `brand-history.json` rebuilt |
| C2 Model call, review, eval | `brandlore explain <url>`, `review --serve`, `eval --triggers` | one call per brand | `explain/director-<hash>.json`, cost in `ledger.json`, `eval/reviews/<host>.json`, `data/eval/triggers.json` |

**One file, one assembler.** `brand-history.json` is always written by the pure `assembleHistory(inputs)`, and its inputs optionally include `explain.json`. Both `history` and `explain` call `writeHistory`, so rerunning `history` never wipes a why. Each stage keeps its own cache file; `brand-history.json` is a build product.

---

## Task A0: Stage 3 contract fixes (a few hours)

**Changes**
- `core/src/detect/eras.ts`: each boundary entry gets `base: number`. `Era` gets `baseMonth?` (`sorted[opening.base].month`) and `prevMonth?` (`sorted[index-1].month`). This is additive and leaves scoring unchanged.
- New `core/src/detect/series.ts`: `loadSeries(store, provider, {identity, host})`, factored out of `detectBrand` (`run.ts:220-241`). It skips any month whose `meta.json` status is not ok and logs `extracted_but_gap`. Detect and history both use it.
- `core/src/detect/run.ts`: `ErasFile.noBase: string[]` written out. The voice read is cached at `data/<host>/voice/<sha1(model+VOICE_SYSTEM+copy)>.json`.
- `core/src/ingest/store.ts`: getters `erasPath(provider)`, `historyPath`, `eventsDir`, `explainPath`, `voiceDir`.

**Tests** (in `core/test/detect.test.ts`)
- When the month before a boundary is a reverted transient, `baseMonth !== prevMonth`.
- A temp store with a gap meta and an ok extraction keeps that month out of the series.
- A voice cache hit makes 0 calls to a fake client (call counter).

**Verify on `airbnb.com`.** Rerun detect, then diff `eras.json` without `detectedAt`. Expected: the 6 gap months are gone, every era has `baseMonth`, a second run makes $0 of calls. Run `eval --all` before and after.

**Log in DECISIONS:** "gap months out of the series; Stage 3 scoreboard before → after".

---

## Task A: History v0, no network, no model

**Command.** `brandlore history <url> [--out data] [--provider brandlore]` writes `data/<host>/brand-history.json` next to `eras.json`. Asset paths are relative to that file (`snapshots/2016-10/hero.png`).

**Exit codes**
- 0: written.
- 1: no `eras.json`, or fewer than 2 extracted months.
- 3: `eras.json` is partial, lacks `baseMonth` (detect predates A0), or has `extracted_but_gap` months.

The file is always rebuilt (cheap) but only written when content changes. It stores `inputsHash`.

**New files**

- `core/src/history/schema.ts`
  - Zod schema `BrandHistoryV0`, types via `z.infer`, `HISTORY_VERSION = "brand-history-v0"`.
  - `core/schema/brand-history.v0.schema.json` is generated with `z.toJSONSchema` and committed. No new dependency.
  - Fixture `core/test/fixtures/brand-history.v0.example.json` uses a synthetic `example.test`.
- `core/src/util/entities.ts`: `decodeEntities(s)` through parse5 `parseFragment`.
- `core/src/history/copy.ts`
  - `headlineKey(text)`: NFKC, lowercase, whitespace collapse, trailing punctuation stripped, a doubled H1 ("X X") collapsed to "X".
  - `foldSeries(months)`: if one key is a word-boundary prefix of the other and they share at least 3 words (`countWords`), the later key folds to the earlier. This is the "grew a suffix" case.
  - `titleKey(title, brandName, host)`: drops `| – — : ·` segments where `fuzzyEqual` matches the brand name or host.
- `core/src/history/months.ts`: `monthRecord(meta, extraction, html, styleIndex, cdxYearCounts)` returns:
  - `status`, `gapReason`, `retryable` (from `retryableGap`)
  - `capture {ts, archiveUrl, digest}`, `inSeries`, `eraId`, `reusedFrom`
  - `roles {primary, cta, accent, surface, text}` after `smoothPrimaries`, plus `primarySmoothed`
  - `palette [{hex, share, area}]`
  - `copy {headline, headlineKey, subhead, title, titleKey, provenance: "unchecked"}`
  - `assets {hero, full}`
  - `honesty {coherenceDays, css {links, failed}, skeleton, capturesInYear, flags[]}`

  Copy is read for every ok snapshot, not only series months; this gives monthly resolution for chapters.
- `core/src/history/eras.ts`: `eraRecord(era, seriesByMonth, metas)` returns:
  - id, dates, months, `changeType`, `confidence`, `openedBy`, `margin`, `provisional`, verdict summary
  - `baseMonth`, `prevMonth`, `between`
  - `window {tsPrev, tsFirst, days, unreadable {k, n}}`
  - `chips`: `topChanges(base.brand, first.brand, pairScore(base, first, hamming, logoChanged))` run through `relabelLogoChips`
  - `changes` (top 3), `kept[]`
  - `weakSides[]`: which side of the boundary rests on a month with archive-honesty flags
  - `chapter`, `datedBy: []`, `why: {status: "pending"}`

  This needs one tiny export from `score.ts`: `componentValue(brand, c)`, factored out of `topChanges`.
- `core/src/history/chapters.ts`: `chapterTitles(eras, months, campaignMonths)` returns the title (`rule: opening | modal | title_tag | none`), a `continued` flag, and subtitles with their first month.
- `core/src/history/survival.ts`: `colourSpans(eras, seriesByMonth)` returns `{role, since, until, eraIds, count, of, shades[{hex, firstMonth, lastMonth}], neutral, reachesToday}`. Heirlooms are spans that reach the last era; motifs span at least 2 eras and end earlier; `headline` picks the one to show first. `dnaStrict` is copied from `eras.json`. `faceSpans` (heading face by `fileFamilyKey`, else `fontKey`) is optional and records its `basis`.
- `core/src/history/prologue.ts`: `prologue(identity, historyCaptures)` returns `earlierLives[]`, `firstWords`, `previousOwnerUntil`, `previousDomain`, `foundedYear` (null when the source is `unverified_model`), each with an archive URL taken from `history.json`.
- `core/src/history/assemble.ts` holds the pure `assembleHistory`. `core/src/history/run.ts` does the I/O and validates with zod.

**Reused:** `heroCopy`, `titleOf`, `fuzzyEqual`, `countWords`, `smoothPrimaries`, `pairScore`, `topChanges`, `hamming`, `logoChanged`, `relabelLogoChips`, `deltaE`, `isNeutral`, `chroma`, `fontKey`, `fileFamilyKey`, `faceFor`, `retryableGap`, `THRESHOLDS.skeletonBoxes` (`core/src/ingest/checks.ts:24`).

**Tests.** Each one fails when its rule is reverted. Mutation-check each by hand and note it in the fix notes.
- **Fold:** a random 3+ word headline plus a random suffix gives the same key; two headlines sharing only 2 words do not fold; a doubled H1 folds.
- **Base chips:** when the month before the boundary is a transient, every chip's `before` is the base month's value. No chip has `before === after` (the Airbnb 2013-10 `#00B0FF → #00B0FF` case).
- **Survival:** a synthetic hue walk of steps each within ΔE 0.08 but drifting past the hue guard breaks the chain. A colour in N−1 of N eras that reaches today is an heirloom "N−1 of N", while `dnaStrict` lacks it. A white surface in every era is `neutral` and is not the headline when a chromatic chain exists.
- **Prologue:** `&amp;` is decoded; `foundedYear` is null for `unverified_model`.
- **Gap and honesty:** a gap month is in `months[]` with its reason and in no era. `coherenceDays` is parsed from the `cs_` timestamps in `styles/index.json`.
- **Schema:** the fixture parses, and the committed JSON Schema equals the generated one.
- **Held-out guard:** `core/test/heldout-guard.test.ts`, see section 3.

**Verify on `airbnb.com`** (the one with the most edge cases). Read the file and check: 6 gap months shown as gaps; every era has `baseMonth` and a `window`; chips differ from `eras.json` on the 3 boundaries where base ≠ prev; the heirloom is a chromatic span "k of 12" with its shades; `dnaStrict` is still white; the first prologue title is decoded; early era openings carry incoherence flags. If the numbers differ from the lore doc's (Rausch 9 of 12), log them; do not tune.

**DECISIONS to pre-register (before running on any brand)**
- The v0 schema is frozen. Changes are additive only; dates are UTC; timestamps are 14-digit strings.
- Chips are measured base → first on the smoothed series. "Three changes" = top 3 chips.
- Kept: colour components ≤ 0.2 (ΔE ≤ 0.05, the same cluster radius as `representative()`); type, shape and logo at exactly 0.
- Headline prefix fold needs at least 3 shared words. Subtitles need at least 2 consecutive snapshots. A chapter uses the modal title only if it holds at least 50% of the era's snapshots. Campaign months come from `transients` with a `campaign:` reason.
- Survival chains use ΔE_OK ≤ 0.08 between any shades of consecutive eras.
  - A shade counts for an era if it is present in at least 1/3 of that era's ok months.
  - Hue guard: ≤ 15° against the chain's first shade, applied only when both sides have chroma ≥ 0.04. The 15° is half of a 30° named-hue sector. It is motivated by one development brand, so it is logged as provisional.
  - Roles chained: primary, cta, accent. Surface and text are tracked with a neutral flag only.
  - Logo spans are not in v0.
- Archive honesty: incoherence flag above 180 days (the six-month rule from prior art; 30 days is descriptive only). Damage flag when failed/links ≥ 0.5. Skeleton uses the existing render threshold. Coverage = capture days in that calendar year from `cdx.json`.

---

## Task B1: Events from cached pages, no network

**Command.** `brandlore events <url>`. Exit 0; exit 1 when `brand-history.json` is missing. It skips its work when `inputsHash` is unchanged.

**New files**
- `core/src/events/facts.ts`: `Fact` type (`id`, `kind`, verbatim `claim`, `month`, `ts`, `url`, `source {type, file, zone}`, `provenance`, `flags`). Ids are `f:<month>:<kind>:<hash8>` with no host in them.
- `core/src/events/links.ts`: `pageLinks(html, registrableDomain)` walks the parse5 tree.
  - It returns zones (hero, nav, footer, body) and drops hidden subtrees (`aria-hidden`, `hidden`, `inert`, the `HIDDEN_CLASS` from `voice.ts`).
  - It returns `route` via `linkRoute`.
  - `linkKey = route.slug + normalised text`, with digits kept so an edition year counts.
- `core/src/events/stack.ts`
  - `stackFacts(html, styleIndex, typography)` reads frameworks (`techStack`, both signals required), link/img/iframe/font hosts, `GTM-[A-Z0-9]+` ids, and self-hosted face file stems.
  - `laneRuns(perMonth, minRun=2)` builds first-seen and last-seen runs, following the stack lane in prior art 5.2.
- `core/src/events/candidates.ts`: **`candidatesInWindow(window, monthFacts, lanes, extras)`** must work on any window, so that C2's null test runs the identical code on quiet windows. Candidate kinds:
  - `homepage_headline`: a new `headlineKey` in window S
  - `homepage_link`: a `linkKey` never seen before
  - `stack`: a run starting inside C and held at least 2 snapshots
  - `identity_rename`: from `previousDomain`, undated until B3

  It drops a candidate that restates a chip of the same boundary (for example, the face that the type chip already names).
- `core/src/events/run.ts`.

**Tests.** A link wrapped in `aria-hidden` disappears. A key seen in any earlier month is never a candidate. An A-B-A item never forms a run. `candidatesInWindow` gives the same output whether the window comes from an era or is synthetic. A tautological face candidate is dropped.

**Verify on `stripe.com`.** Per boundary, read the candidate counts by kind. Check that a framework run starts near the last boundary and holds for at least 2 months, and that link candidates carry zones. No grading happens here.

**DECISIONS:**
- Windows are in days from picked timestamps. Core window C = (tsPrev, tsFirst]. Search window S = C ± 91 days, fixed rather than one step, so monthly and quarterly brands get the same window and the null test stays comparable.
- Novelty is keyed on path + text.
- English announcement regexes ("Introducing", "is now") are not used.
- GTM ids are lane-only and never citable.

---

## Task B2: Bisection and provenance (paced archive)

**Command.** `brandlore events <url> --fetch bisect,provenance`. It takes `acquireLock(out)`, calls `keepAwake()`, and uses `Breaker`.

**Exit codes**
- 0: done.
- 3: some fetches failed after backoff, or the breaker stopped the run with a partial cache.
- 1: nothing was fetched, or the lock is held.

An `undecided` or `flicker` result is an answer, not a failure.

**New and exported functions**
- `core/src/ingest/precheck.ts`: `export fetchRawHtml(capture, fetchImpl?)` → `{status, html, bytes, landedTs}`, built from `rawUrl`, `pacedFetch` and `decodeBody`. 3xx rows go through `resolveRedirectCapture`; `isTransientArchiveStatus` raises `RetryableError` under `withBackoff`. Results are cached forever at `events/raw/<ts>.html`.
- `core/src/events/fingerprint.ts`: `rawFingerprint(html)` → a set of stylesheet and asset paths (archive prefix, query and content hashes stripped), `@font-face` families and file stems, `titleKey`, h1 key, `techStack` markers, and inline-style `cssTokens`. `side(fp, oldFp, newFp)` uses `tokenSimilarity`.
- `core/src/events/bisect.ts`: the pure `bisect(captures, classify)` plus an async wrapper.
  - Captures are the `cdx.json` daily rows inside C. The anchors are the raw HTML at tsPrev and at tsFirst.
  - A capture whose digest equals an already classified neighbour takes that side without a fetch.
  - A capture that fails `judgeRawHtml` is skipped and a neighbour is tried.
  - One verification fetch after the switch detects flicker.
  - Output: `{pair: [tsOld, tsNew], fetches, status: ok | undecided | flicker | no_captures, sims}`.
- `core/src/events/provenance.ts`: `confirmQuote(quote, rawHtml)`. It folds NFKC, entities, whitespace and case, then checks the quote against `rawTextOf(raw)`. Result: `raw_confirmed`, `rendered_only`, or `unchecked` (the fetch failed).

**Traps from the lore doc** (sections 3.2, 3.3, 5.1, 5.2) handled here:
- Rendered pages leak later copy (Airbnb 2018 renders contain 2020 copy).
- A-B-A flicker.
- Client-rendered skeleton brands, where the raw HTML is a shell. The asset-name features carry the decision; otherwise the result is `undecided`.
- The archive answered "Temporarily Offline" on 5 of 9 index calls in testing. This is handled by retry with backoff, not by giving up.

**Tests**
- On a synthetic monotone series of N captures (random N, random switch), the exact pair is found within ⌈log2 N⌉+3 fetches, counted on a fake fetcher.
- Digest-equal neighbours are not fetched.
- A reversion after the switch gives `flicker`; similarities within the margin give `undecided`.
- An asset with a new content hash maps to the same feature.
- A quote present only in the rendered page gives `rendered_only`.
- A 503 from the fake fetcher retries, then the run reports partial.

**Verify on `stripe.com` 2016-10.** The lore doc measured 20160920000223 → 20160921080212 in 5 fetches. Read the pair and the fetch count; this checks the measurement and must not lead to tuning. Then read the provenance rows for the chapter titles.

**DECISIONS:**
- Side is decided when the similarity margin is at least 0.10; otherwise `undecided`.
- Fetch cap: ⌈log2 n⌉+3, at most 10 per boundary. At most 2 unreadable captures are skipped per step. One verification fetch after the switch.
- Provenance is checked for every chapter title and every quoted fact behind a candidate.
- `rendered_only` and `unchecked` copy facts are never cited at any grade, which is stricter than the doc's "not A or B".

---

## Task B3: Newsroom ledger, Hacker News, rename (paced network)

**Command.** `brandlore events <url> --fetch ledger,hn,rename`. Same lock, breaker and exit codes as B2. Exit 3 also covers a truncated prefix.

**New and exported functions**
- `core/src/ingest/cdx.ts`
  - Pure `buildPrefixUrl(prefix, resumeKey?)`: `matchType=prefix`, `collapse=urlkey`, `fl=urlkey,timestamp,original,statuscode`, `filter=statuscode:200`, `limit=5000`, `showResumeKey=true`, and **no `from` bound**.
  - `parseCdxPage(body)` → `{rows, resumeKey}`.
  - `export queryCdxPrefix(prefix, {cacheDir, maxRows})`: `pacedFetch` with a 60 s timeout, `withBackoff` with 5 attempts. Pages are cached at `events/ledger/<prefix-slug>/page-NNNN.json` with `index.json {resumeKey, done, truncated}`, so a stopped run resumes.
- `core/src/events/ledger.ts`
  - `derivePrefixes(monthLinks, domain)`: a path segment or subdomain on the registrable domain whose homepage links point to at least 3 distinct child slugs in at least 2 months, combined with a seed list. At most 4 prefixes.
  - `normalisePosts(rows)`: leaf URLs only, at least 2 slug tokens, locale folded (`linkRoute`).
  - `postKind(slug)`: `design_named` on a whole-token match against the frozen `DESIGN_TERMS`; `edition` when the slug stem carries a 4-digit year and recurs in at least 2 years; `other` otherwise.
  - `prefixSilence(prefix, window)` decides `ledger_silent`.
  - `postDate(post, page, hn)`: the raw page is fetched only for candidates that could be cited, at most 3 per boundary. It reads `<title>` plus `article:published_time` or JSON-LD `datePublished` for the quote and the date.
- `core/src/events/hn.ts`: `searchHn(host, window)` on `hn.algolia.com/api/v1/search_by_date` with `restrictSearchableAttributes=url` and `tags=story`, filtered by the time window. Add `PACE_MS["hn.algolia.com"] = 1000`. Cached per window. Hits must be on the brand's registrable domain. A homepage-URL item goes to `datedBy`; an item linking a ledger post gives that post a tighter date bound. HN is never a why.
- `core/src/events/rename.ts`: from `previousDomain`, `loadHistory` on the old host, then `loadCaptures` around its last month, gives `{lastOld, firstNew}`.

**Ledger traps from lore doc section 3.2**
- A prefix first crawled late makes old posts look new: that prefix is `ledger_silent`.
- Whole-word matching ("blogosphere" must not match "logo").
- A first capture is only an upper bound on the publish date.
- A query with a lower bound returned a 2014 post as "first seen" in 2020, hence no `from`.
- Product-UI posts read like design posts: they go to review (`product_vs_site`).
- `news.airbnb.com` needs paging past 50,000 rows.
- The engineering audit warned that prefix queries time out on large hosts; resume keys and caps cover this.

**Tests**
- The URL builder never emits `from=`.
- The pager follows resume keys and resumes from a cached `index.json` after a simulated crash.
- `ledger_silent` property: a prefix first captured inside window−91 days is always silent.
- "blogosphere" never matches; a term inside a longer token never matches.
- The leaf filter works.
- Prefix derivation picks a 3-child, 2-month segment and caps at 4.
- HN drops off-domain hits; the HN pace key exists.
- The date rule: the page date wins only when it is at or before the first capture.

**Verify on `stripe.com`.** Read the chosen prefixes and why each was chosen, the post count (the doc saw 687), first-crawl dates, which windows are silent, and the 2016-09-20 HN item landing in `datedBy`.

**DECISIONS:**
- `DESIGN_TERMS` is frozen, English only, and written from general vocabulary: redesign, rebrand, rebranding, brand, identity, logo, logotype, wordmark, typeface, font, website, homepage, design. It is logged as informed by the doc's dev examples.
- Seed prefixes: blog, news, newsroom, press, changelog.
- At most 200k rows per prefix; beyond that the prefix is marked truncated.
- Post date: the page date if it is no later than first capture + 1 day; otherwise the first capture. A conflict of more than 7 days goes to review as `date_conflict` and caps the grade at C.
- `edition` posts are "also at the time" only, until a held-out null test says otherwise.

---

## Task C1: Explain without the model (attach, grade, rank, templates, validator)

**Command.** `brandlore explain <url> --no-model`. It writes `data/<host>/explain.json`, then calls `writeHistory`.

**Exit codes**
- 0: every why validated.
- 3: some required source was not fetched or is partial; receipts say which.
- 1: any why failed validation. The file is still written, with that why demoted.

**New files**
- `core/src/explain/attach.ts`: `relation(eventDate, window, switch?)` → `inside | lead | lag | out`. When bisection succeeded, inside = (tsPrev, switch.new]. Lead = up to 91 days before tsPrev. Lag = after tsFirst or after switch.new. Lag items from the ledger within 30 days go to `datedBy`. The `retro` relation is cut in v0.
- `core/src/explain/grade.ts`: `SOURCE_CEILING`, eligibility, and an A-candidate flag. Unconfirmed A is shown with the B template.
- `core/src/explain/rank.ts`: lexicographic order: grade, then inside before lead, then the brand's own domain, then smaller |days|, then earlier first seen, then id. No weighted score.
- `core/src/explain/templates.ts`: frozen templates.
  - `a_stated`: "{change} on {date}. {source}: "{quote}"."
  - `b_alongside`: "Alongside {event} ({date})."
  - `b_lead`: the B line plus "{n} days before the last capture of the old design."
  - `c_came_with`: "Came with {X}, first seen {date}."
  - `none_*`: one line per reason (section 3.7 of the lore doc), plus "No dated event found. Switched between {a} and {b}." when the switch is known.
  - Also line: "Also at the time: {X} ({date})." At most 2.
  - `{X}` and `{change}` phrases come from a fixed table per source kind or chip component. Dates are "16 Jul 2014".
- `core/src/explain/validate.ts`: `validateWhy(why, facts)`. Rules in the DECISIONS below.
- `core/src/explain/none.ts`: the none reason and its precedence.
- `core/src/explain/run.ts`: reads `brand-history.json`, `events/*` and `eval/reviews/<host>.json`. Writes receipts (homepage months, candidates seen, ledger posts in S and in C per prefix with first-crawl dates, verbatim queries, top 3 rejections with their rule) and the `review[]` queue.

**Tests**
- Relation boundaries hold over random offsets; a lag candidate is never cited.
- Homepage candidates never grade above C; `rendered_only` facts are never cited; B needs a window ≤ 183 days or a known switch.
- Shuffling the input candidates gives the same cite.
- Changing one random character outside a quote makes validation fail. Banned words are rejected outside quotes and allowed inside quotes.
- None precedence; `archive_silent` at k/n ≥ 0.5 with n ≥ 2.
- Unconfirmed A renders as B.
- Running `history` again after `explain` keeps the why.

**Verify on `airbnb.com`.** Read the grade counts, the none reasons (expect `archive_silent` on the 366-day window ending 2020-10), 0 validator failures, the receipts, and the review queue.

**DECISIONS:**
- Ceilings:
  - Homepage headline and link: C.
  - Stack (framework, face, host): C.
  - Ledger `design_named`: B, provisional, because the null test was passed only on development brands.
  - Ledger `edition` and `other`: "also at the time" only.
  - `identity_rename` inside C: B plus review `owner`; as a lead: "also" only.
  - Bisection, HN, and lag posts: `datedBy` only.
  - Crisis or world events: never the why.
- A needs human confirmation, and "because" is never used in v0.
- None precedence: `archive_silent` > `only_rejected` > `ledger_silent` > `no_candidate`.
- Validator rules:
  1. The text equals the template rendered from its slots.
  2. Every slot traces to a cited field.
  3. The grade is at or below the source ceiling.
  4. No lag cite; a lead only at B, with its gap in days.
  5. No `rendered_only` or `unchecked` copy is cited.
  6. Banned words (because, in response to, planned, rehearsed, discontinued, for accessibility, the industry, A/B test) do not appear outside quotes.
  7. The none reason agrees with the receipts.
  8. At most 2 also ids, all distinct.

---

## Task C2: The art director call, review, `eval --triggers`

**Director.** New `core/src/explain/director.ts`, one call per brand, using `client.messages.parse` with `zodOutputFormat` and an injectable client.
- The schema is built per brand. Each boundary has a small enum: the top 3 eligible candidates at the highest grade present. Each era has a small enum of name options: the chapter title verbatim; "the {face} era" only when the type chip moved; the trigger name only for a confirmed A.
- The model cannot pick "none" while an eligible candidate exists.
- Code re-checks every pick. If a pick is invalid, the answer is a refusal, or the parse fails, the deterministic pick is used and the run exits 3.
- Archived text is passed as data. Because the output is an enum, injected text cannot reach the card.
- Cache: `explain/director-<sha1(model+promptVersion+input)>.json`.
- Cost: `recordSpend(delta, "director", …)`, then `mergeLedger(store.ledgerPath, delta)`.
- Model choice (log it): prices in `MODEL_PRICES` match the API's current table. `claude-opus-5-5` at effort `low` costs about $0.016 per brand for 2k tokens in and 400 out; thinking cannot be disabled on Opus 5.5, so effort must be set explicitly. The lore doc's Haiku 5.5 choice ($0.0004) is a one-flag swap. Prompt caching is irrelevant for one ~2k-token call per brand.
- No documented structured-output limit on large enums was found, so the enums are kept per boundary and small.

**Review.**
- Extend `renderReview` (`core/src/detect/review.ts`) with an optional `history`. Each card gets the why line, grade, relation, `datedBy`, receipts inside `<details>`, and review reasons with confirm and reject buttons.
- `POST /review` writes **`eval/reviews/<host>.json`** with `{target, reason, decision, note, at}`, not the label file.
- Extract the request handler as a pure function so it can be tested.

**`eval --triggers`.** New `core/src/explain/eval.ts`, wired into the `eval` command in `core/src/cli.ts`.
- Label fields in `eval/labels/<host>.json`: `rebrands[].trigger {class, date | dateRange, url, grade, note, searched[], blind, labeller, labelledAt}`.
- Reports: labelled triggers cited (date within 7 days and the same class, or the same URL); wrong cites; none when a trigger was labelled; guessed (whys re-validated at eval time; must be 0).
- Null test: quiet windows run through the same `candidatesInWindow` and attach/grade code. It prints the false-cite rate per source kind with a Wilson 95% interval (`util/stats.ts`) beside the hit rate, and keeps non-blind labels separate.
- Exit 1 if guessed > 0; otherwise 0. No targets until held-out labels exist.

**Tests**
- A fake client returning an id outside the eligible set triggers the fallback; a refusal triggers the fallback; a cache hit makes 0 calls; the cost lands in a temp `ledger.json`.
- The review handler writes the reviews file.
- No quiet window falls within 2 steps of a boundary or a label.
- A tampered why counts as guessed.

**Verify on `airbnb.com`.** Compare the director's picks with the deterministic picks, check the cost row in `ledger.json`, check that reasons show on `review.html`, and run `eval --triggers`. Only one non-blind trigger label exists today, so expect counts, not percentages.

**DECISIONS:**
- Quiet windows: every series month at least 2 steps (and at least 182 days) from any detected boundary or labelled rebrand, with C' = (ts(m−step), ts(m)]. All of them, no sampling.
- A source kind may grade B only if its quiet-window false-cite rate is below its hit rate on **held-out** brands. Dev-brand results are reported, never used to promote.
- Review decisions never count as labels.

---

## 3. Cross-cutting

**Held-out guard test** (`core/test/heldout-guard.test.ts`)
- The deny list is built from `eval/labels/*.json`: full hosts (case-insensitive); the capitalised host core as a whole word, case-sensitive (so code can still say "linear decay"); quoted spans of 2 or more words inside label and note text; and trigger label fields once they exist.
- It scans `core/src/history/**`, `core/src/events/**`, `core/src/explain/**`, `core/schema/*.json` and the Stage 4 test fixtures, and reports `file:line`.
- The scanner function is unit-tested on a synthetic string.
- Existing src already names brands in examples and comments (`cli.ts`, `checks.ts` and others), which is why the scope is the new folders.

**Development brands.** Reading their output to verify a step is fine. Any rule change made after reading is logged as `post-hoc, dev-motivated` and treated as provisional until two held-out brands motivate it.

## 4. Where the docs are wrong or too much for v0

1. **Digest-gated bisection** (this brief's B item) saves nothing on dynamic homepages: 93 of 93 digests differ in both measured windows.
2. **"S = C plus one step"** ties windows to sampling. Use a fixed 91 days.
3. **Review decisions written into the label file** (lore doc 6.1, step 4f) make the eval circular, because a human's A confirmation becomes both input and ground truth. Keep them in `eval/reviews/`.
4. **The ledger's "passed the null test"** (5 of 14 against 2 of 34) was measured on development brands with a lexicon written while looking. Under `docs/overfit-audit.md` it is a hypothesis: ship it as provisional B.
5. **The 3.8 example cards** (Summer Release at B, the Bélo at A) depend on a dev-derived event lexicon and on press v0 does not search. Treat them as illustrations, not test targets.
6. **"rendered_only cannot back A or B"** is too loose. The Airbnb 2018 false B came from leaked rendered copy, so ban it at C too.
7. **The weighted ranking score** (five parts minus a base-rate penalty) is too much for a handful of eligible candidates. Lexicographic order has no knobs to overfit.
8. **The model's value is small** once grading is deterministic. Keep it as an optional tie-breaker and era-name picker, and measure it against the deterministic pick.
9. **The two docs conflict on the newsroom.** Engineering audit #2 says to drop CDX newsroom queries; the lore doc (later, and tested) says the ledger is the only source that passed. Follow the lore doc.
10. **A separate `copy` array** in lore section 6 duplicates the per-month records. Keep copy in `months[]`.

**Cut from v0:** relics, echoes, cast, rituals, the scale ledger, firsts, interludes, the voice block, generic `tracks`, outside web search (4c), `retro`, logo spans, legal © holder, homepage rename/announcement regexes, corroboration counts, and HN beyond homepage-URL items and ledger matches. HN itself is the first thing to drop if B3 runs long.

## 5. Risks

- **The rename** moves the extract directory and the condition that names `eras.json`. Land it with a full test run before A0; history reads provider constants only.
- **A0 changes Airbnb's eras** (gap months removed), so the Stage 3 scoreboard moves. Log before and after.
- **Ledger load.** Big prefixes (Airbnb's news subdomain) need paging and a cap; a truncated prefix gives exit 3, never silence.
- **More nones.** Single-page-app raw HTML will mark many quotes `rendered_only`. This is honest, and it makes "No dated event found" the common card, as the lore doc predicts.
- **Non-English brands.** The English `DESIGN_TERMS` will miss them. Report the ledger as such rather than tuning.
- **Low statistical power.** 19 boundaries on development brands only, so v0 claims nothing until held-out brands are labelled blind.
- **Schema churn** while Stages 4 and 5 land: frozen v0, additive only, enforced by the fixture and the committed JSON Schema.

### Critical Files for Implementation
- packages/core/src/detect/eras.ts
- packages/core/src/detect/run.ts
- packages/core/src/ingest/cdx.ts
- packages/core/src/ingest/precheck.ts
- packages/core/src/detect/review.ts