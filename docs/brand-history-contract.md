# brand-history.json: the data contract the interface needs

Written 2026-10-31. Derived from `docs/experience-spec.md` §10 with the completeness check's corrections (§13 there) folded in. This is the checklist for Stage 4 and Stage 5: every field the interface reads, tagged by the stage that must produce it. Nothing here is built yet. The web app reads only this file and the shared libraries; it never computes eras, chips, distances, change points, confidence or why lines itself.

**Tags**

| Tag | Source |
| --- | --- |
| S3 | Already in `eras.json` |
| v0 | `brand-history.json` v0 assembly: copied from the cache or computed by pure code, no network, no model |
| S1+ | A new capture field; needs a re-render |
| S4 | Stage 4 Explain |
| S5 | Stage 5 Predict |
| lib | Shared library used by the core and the web |

**Nouns** (used everywhere, including exports)

- **capture**: one archive timestamp.
- **render**: our screenshot of one capture.
- **token month**: a render with tokens; **measured** = extracted from it, **reused** = copied from an earlier render with similar CSS and a same-looking hero.
- **image only**: a render without tokens.
- **now**: the latest readable month in the file, never today's date.

## 1. File, brand, archive, resolution

| Field | Tag | Notes |
| --- | --- | --- |
| `schemaVersion`, `generatedAt`, core version, renderer revision, `provider` | v0 (`provider` S3) | Footer, export header |
| `detectedAt`, `step`, `weights`, `thresholds` | S3 | |
| `brand{host, brandName, startMonth, startReason, confidence, previousOwner{until, evidence}, previousDomain{host, handoffTs}, lastSeen, sparse}` | v0 from `identity.json` | Brand start, previous owner and `startReason` are a model reading: carried under `reading{model}` |
| `brand.foundedYear` | v0 | Only when its source is verified; never from `unverified_model` |
| `brand.window{from, to, defaulted, truncatedFrom}` | v0 | Not saved today |
| `brand.prologue[]{month, quote, archiveUrl}` | v0 | Entities decoded; `archiveUrl` from `history.json`. Empty with no previous owner means no chapter 0 |
| `archive{firstCapture, monthsEverCaptured, perMonth[{month, captures, distinct}], cdxFetchedAt}` | v0 | From `history.json` and `cdx.json` |
| `captures/{YYYY-MM}.json` (lazy) `[{ts, digest, status?}]` | v0 | Day-axis views |
| `resolution[]{from, to, screenshotStep, tokenStep}` | v0 | Resolution chip |

## 2. `months[]`: one per calendar month, slim

Two state axes, never one enum (a month can be reused and suspect at once).

| Field | Tag | Notes |
| --- | --- | --- |
| `month` | v0 | |
| `capture`: `ok \| gap \| suspect \| unsampled \| prologue \| outside` | v0 | Drawing precedence: gap > suspect > prologue/outside > unsampled |
| `tokens`: `measured \| reused \| none` | v0 | `image only` = capture ok + tokens none |
| `gapReason` (one of 15), `retryable` | v0 | `retryable` from `retryableGap`, not from the reason. One plain line per reason lives in lib copy |
| `partialLoad{placeholderBoxes}` | v0 | Advisory flag, not a state. "Skeleton" is not a month state: real skeletons are already gaps (`blank_page`) |
| `inEra` (era start or null), `inBand` (break id or null), `inRepresentative` | v0 | `inEra` is null only for gap, suspect, prologue, outside and slots inside a band. Unsampled slots keep their era. Slots inside a band draw neutral, never a held palette |
| `ts`, `renderedAt`, `reusedFrom`, `degraded`, `hasReference` | v0 | `archiveUrl` and image paths are derived from host, ts and month, not stored |
| `coherence{maxStylesheetDriftDays}` | v0 | From `styles/index.json` timestamps vs the picked capture |
| `roles{primary, cta, accent, surface, text}`, `primaryConfidence` | v0 | |
| `roleSource{role: rule \| token \| style_pass}`, `rolesBeforeStylePass{…}` | v0 | Parsed from extraction evidence. Most role colours today were assigned or swapped by the style pass; the interface marks them "role: Claude" and the barcode uses the pre-style-pass primary |
| `palette[≤6]{hex, share}` | v0 | |
| `faces{heading, body}{key, displayName, fileStem, resolved}` | v0 | `resolved: false` when keys are hashed build names (Vercel's `__geistSansFont_…`): the type lane shows "name match only" and never a face change |
| `radiusPx`, `depth`, `motion{tempoBucket, easing, measured}`, `icons{format, measured}`, `style{class, keywords}` | v0 | |
| `logo{tier, hash, file, captured}` | v0 | The hash is computed in detect and discarded today; keep it. `captured: false` draws "logo not captured", never "no logo" |
| `heroHash` | v0 | From `fingerprints.json` |
| `markerRefs[]` | v0 | |
| `score`, `components` against the previous measured month | S3 | `series` |
| Copy (lazy `copy.json`): `headline`, `subhead`, `title`, `headlineKey`, `copyProvenance` | v0, refined S4 | For every rendered month (Stripe 145), not only token months. Entities decoded |
| Assets: thumb sheet cell, scrub, hero, full, fullHeight, fullCapped, blur (lazy sheet), dominant | v0 | |
| `zones{h1, logo, cta, nav}` at 1440×900 | S1+ | Needed for the type crop and lens outlines |

## 3. `eras[]`

| Field | Tag | Notes |
| --- | --- | --- |
| `start` (key), `end`, `lastListedMonth`, `months[]` | S3, guarded | `end` is the last readable month |
| `monthsUsed{renders, measured, reused, imageOnly, gaps, unsampled}` | v0 | renders + gaps + unsampled = calendar months in the span. Stripe era 4: 67 renders, 24 token months (5 measured, 19 reused), 43 image only |
| `durationToNextMonths`, `firstTs`, `lastTs` | v0 | |
| `plateMonth` | v0 | Readable, measured preferred, never broken |
| `representative`, `representative.spread`, `representative.basis{weighting}` | S3 + v0 | Weighting by month or by measurement is an open product question |
| `representative.evidenceBy[field]{month, rule}` | v0 | From the latest month holding the representative value, not from the era's last month |
| `voice{…}` under `reading{model, abstained}`, `voiceBasis`, `voiceDrift` | S3 + v0 | Model id recorded when known; "Claude (model not recorded)" otherwise |
| `insights`, `caveats[]` | S3 + v0 | |
| `exports{css, tw, dtcg, json, brief}` | lib | Naming table in lib tokens: CSS `--brand-{role}`, Tailwind v4 `--color-brand-{role}`, DTCG `brand.color.{role}` with `$extensions.brandlore{months, roleSource}` |
| `title{factId, text, rule, continued}`, `subtitles[]`, `name{text, basis}`, `cast{in, out, wallDetected}`, `voiceQuotes[]`, `kept/lost/returned` | S4 | Before Stage 4 the era heading is its date span; the opening headline sits beneath, tagged "not yet checked for campaigns" |

## 4. `boundaries[]`, keyed by era start

| Field | Tag | Notes |
| --- | --- | --- |
| `prevMonth`, `firstMonth`, `baseMonth`, `tsPrev`, `tsFirst`, `days` | v0 (`baseMonth` written by detect) | Detect does not store the base month today |
| `skipped[]{month, reason}`, `afterReadableLagMonths`, `unreadable{k, n}` | v0 | |
| `between` | S3 | Compatibility only; never drawn |
| `openingScore`, `openedBy`, `margin`, `openingComponents`, `changeType` | S3 | Margin 0 is shown as "at the threshold" |
| `sustainedScore` | v0 | Computed and dropped today |
| `seenKind`, `kindsDisagree` | v0 | From the verdict through a fixed map: rebranded → rebrand; refreshed + layout redesigned → redesign; refreshed + same/reflowed → refresh; different_site → ownership_change; broken_capture → no kind, that side suspect; same never on a break |
| `chips[]` | v0 via lib compare | One pair only: Then = `baseMonth` when the month before the band is not the detector's base, else `prevMonth`; Now = `firstMonth`. Display values, ΔE_OK, contribution on that pair, no before = after |
| `kept[]` | v0 via lib compare | Uses detect's own per-component thresholds |
| `signatureChanges`, `signatureLabels` | S3 | |
| `verdict` + `model` + `pairSeen{then, now, thenReadable, nowReadable}` | S3 + v0 | A verdict that compared an unreadable side is struck: "not evidence" |
| `confidence` + `confidenceParts{score, margin, vision, sustained, readability, confirmation}` | S3 + v0 | Readability is displayed, never changes the label unless detect changes under the held-out protocol |
| `provisional`, `suspectCapture`, `ownerChange` | S3 | |
| `why` | v0 placeholder, S4 | See §8 |

## 5. Markers, survival, cadence, quality

| Field | Tag | Notes |
| --- | --- | --- |
| `markers.transients[]{month, kinds[], measuredAt, score, chips}` | v0 + S3 | kinds: `reverted`, `campaign`, `vision_same` (was measurement_noise), `logo_not_seen_again`. A reuse group takes the kind of its `measuredAt` month. No marker sits on a gap or suspect month |
| `markers.minor[]` with structured verdict fields | v0 | Shown by default only when a brand has 2 eras or fewer |
| `markers.repositionings[]{month, before, after, overlap, atBoundary}` | S3 + v0 | |
| `markers.broken[]` | S3 | |
| `dna.strict` | S3 | Kept for compatibility; never drawn |
| `survival[]{trackId, kind: colour \| face, role, shades[{hex, from, to}], since, eras{n, of}, neutral, alias}` | v0 | Track ids in the `t:{kind}:{slug}` namespace, shared with Stage 5's `rationale.kept[]` |
| `cadence{intervals[], n, monthsSinceLastBreak, biggestBreak{start, score, margin}}` | v0 | Break to break from detected boundaries only (Stripe 36, 45, 69), never from labels; never a due date |
| `quality{confirmation, partial, cost, droppedMarkers, referenceAgreement, method}` | S3 + v0 | |

## 6. Libraries and files beyond the JSON

1. **lib compare**: chips, kept list and per-dimension distances; the same code detect uses.
2. **lib tokens**: five export formats, deterministic naming, export header; lines whose role came from the style pass carry a comment saying so.
3. **lib copy**: one plain line per gap reason, the why templates, the date format.
4. **`brandlore assets`**: image tiers and sprites.
5. **`progress.ndjson`** and `brandlore serve` for local live runs.
6. **JSON Schema and fixtures**: Stripe, Airbnb and a synthetic single-era file.
7. **The homepage template lib** that Stage 5's mockup also renders.

## 7. Assembly guards (any failure fails the build)

1. No gap or suspect month counts toward an era's representative (Airbnb has 6 gap months inside eras today).
2. Bands come from `tsPrev` and `tsFirst`; any switch lies in `(tsPrev, tsFirst]`.
3. Chips, contributions and the Then image describe one pair; before ≠ after.
4. renders + gaps + unsampled = calendar months in each era's span.
5. Every transient has `measuredAt`; no marker sits on a gap or suspect month (dropped and counted in `quality`).
6. Cadence comes from detected boundaries only.
7. `foundedYear` only with a verified source.
8. Every model-written field sits under `reading{model}`, copied from the records (`confirm/*.json`, `extract/<provider>/*.json` `source.model`, `identity.json`), never inferred.
9. Predicted content exists only under `next`, with `predicted: true` and no date field.
10. Ids for eras, breaks and tracks are stable across reruns of unchanged input.
11. An era's `end` is its last readable month.
12. No chip value comes from a gap or suspect month.

## 8. What Stage 4 must deliver, in priority order

1. **`why.status: not_run | done | stale`** on every boundary, plus `why.boundaryRef{prevMonth, firstMonth, tsPrev, tsFirst, detectedAt}`. Assembly sets `stale` when detection changed since explain ran.
2. **The why as typed data**, never free text: `{grade, class, relation, gapDays, template, slots{}, citeIds[], alsoIds[≤2], noneReason, receipts, review{status: pending | confirmed | rejected}}`. A template registry in lib maps id → slots → rendered line; the rendered text is for exports only.
   - Relations: `inside | lead | lag | retro`; `lag` is drawn hollow, "after the switch, cannot be the why".
   - `{d1}`, `{d2}` are the core window `(tsPrev, tsFirst]`; the searched bracket draws the search window.
3. **`window.switch{fromTs, toTs, probes[]}`**, both bisection captures rendered at 1440×900 and extracted, so the switch pair can be compared with chips.
4. **`datedBy[]{kind: bisection | hn | font_repo | co_shipped}`**, kept apart from the why.
5. **Receipts**: counts, queries verbatim, the top 3 rejections each with its rule, `sources[]{name, silent, firstCrawled}`, readable k of n per source.
6. **`facts[]`**: verbatim text, `ts`, `archiveUrl`, `raw_confirmed` or `rendered_only`.
7. **The monthly copy series** with `headlineKey` and the suffix fold.
8. **`tracks[]`**: stable ids, runs, shades, flags `neutral`, `alias`, `flicker`, `extractor_drop`, for colour, face, logo, phrase, customer and nav item.
9. **`derived`**: heirlooms, motifs, relics, echoes (both endpoints), rhythm, rituals, ledger, firsts, each with n and a base rate.
10. **`events[]{id, class (13 + other), date{from, to, precision}, sources[]{name, url, ts}, factId, corroboration}`**, relation and gap days stored per (event, boundary); **`interludes[]`** with month range and kind.
    - Company timeline (additive, 2026-11-04; `docs/company-timeline-plan.md`): each event also carries `subject{amount?, round?, role?, person?, org?}`, `sources[]{publisher, publishedAt, quote, check: raw_confirmed}`, `date.source: page | url | snippet | model`, `gradeCap` and `profileTier`; classes are founding, funding, ipo, acquisition_of, acquired_by, leadership, design_lead, agency, rename, launch, other.
    - **`eras[].during[]`**: event ids whose date falls inside the era (the gossip shown under each volume); year-precision events spanning two eras are left out of it.
    - **`boundaries[].alsoAtTheTime[≤2]`**: `{eventId, relation: inside | lead, gapDays}`; never `lag`, never a cause.
    - **`company{profile: public | listed | unlisted, sources[]{name, status: found | silent | not_run | skipped, n, reason?}, searched[]{pass, queries[]}, spendUsd}`**.
11. **Era title, subtitles, name and basis; cast with `wallDetected`; voice quotes as fact ids; `shippedWith` with base rates; kept, lost, returned.**
12. **`review[]`** keyed by the interface's selection ids; **`lore.status{ranAt, version, explained k of n}`**.

## 9. What Stage 5 must deliver, in priority order

1. **`next`** as a branch: `status: not_run | done | ineligible{reason} | stale | failed`, `basedOn{detectedAt, lastEraStart}`, `parentEraStart`, `predicted: true`, `generatedAt`, no date field, tokens in the era schema.
2. **`rounds[1..3]`**: a 1440×900 mockup, tokens, scores on a stated 0–1 scale (cohesion, recognisability, trend fit), `fixes[]`, `passed`; `finalRound`, `stopReason: passed | max_rounds`; `mockup.copySource` (brand copy inside a mockup is quoted and labelled).
3. **`rationale`**: `kept[]` (track ids), `borrowed[]` and `ignored[]` (trend ids with state, a curve slice and n), `groundedIn[]{name, image, link}`.
4. **`backtest`**: `eligible`, `reason`, `hiddenEraStart`, `cutoffMonth` ("trained on months up to …"), predicted tokens and mockup, distance per dimension to what shipped, a Taste Verify score beside them, the trend-only baseline per dimension, `win`, and the name of the global scoreboard file.
5. **A `trends` file**: monthly share per feature across the watchlist, its state, n watched, and a `nonDiscriminating` flag.
