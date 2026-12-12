# Insights and designer views (draft, not approved)

Written 2026-11-01 from the product owner's request for two feature sets. Every number below was read from `data/stripe.com`, `data/airbnb.com`, `data/vercel.com` and `data/linear.app`; no command was run. Nothing here is built. Where this doc differs from `docs/brand-history-contract.md`, `docs/experience-spec.md` (§13 overrides its earlier sections) or DECISIONS, those win. These are development brands, so the numbers are reported and never used to tune a rule. Any new rule below goes through the held-out protocol in `docs/overfit-audit.md`.

## Rules shared by every item

- **Insight lines are code.** Items a to d are deterministic templates in the lib copy registry, built in Stage 4 C1 next to the why templates. Each slot holds a typed value and the JSON path it came from in `brand-history.json`. No model writes an insight line.
- **A model may only rephrase (C2, optional).** The validator re-renders the template from its slots. It rejects a rephrasing that contains any number, colour, date or name that is not in the slots, that drops a slot, or that uses a banned word outside a quote. The banned words are the pre-registered list in DECISIONS "Stage 4 pre-registration": because, in response to, planned, rehearsed, discontinued, for accessibility, the industry, A/B test. When a rephrasing is rejected, the template text is used. "For accessibility" is banned, so contrast lines state ratios and never motives.
- **The four registers** (spec §1.3 rule 4). Measured values are monospace. Claude's readings sit in a reading panel with the model id. Quotes are cited. Forecasts are dashed and labelled.
- **"Now"** is the latest readable month in the file, never today's date.
- **Measured and reused are counted apart.** A reused month copies a measured value and never counts as extra evidence.
- **Fonts are never published as files.** Specimens are images.

## The items

| # | Item | What it shows | Data source (fields) | Built by | Missing today |
|---|---|---|---|---|---|
| a | Rebrand story | Era count. Each break's measured kind, Claude's kind where the two differ, confidence and top 3 chips | `boundaries[]{eraStart, changeType, seenKind, kindsDisagree, confidence, chips}`, `eras[]{start, end, monthsUsed, provisional}` | C1 templates `story_summary`, `story_break` | The template registry |
| b | Positioning shifts | Old headline, new headline, their months, and whether the change came at a break or between breaks | `brand-history/copy.json` `months[]{headline, headlineKey, copyProvenance}`, `markers.repositionings[]{month, overlap, atBoundary}`, `markers.transients[]{kinds}` | C1 template `position_shift` | A fold for tripled headlines. Raw-HTML provenance (B2) |
| c | What survived | Heirloom tracks with their shades, since when, and n of M eras | `survival[]{trackId, kind, shades[{hex, from, to}], since, eras{n, of}, neutral, heirloom, headline}` | C1 templates `heirloom_kept`, `heirloom_refined`, `heirloom_deepened`, `heirloom_none` | A pre-registered verb table |
| d | Cadence | Break-to-break intervals with n, and months since the last break | `cadence{intervals, n, breaks, now, monthsSinceLastBreak}` | C1 templates `cadence_intervals`, `cadence_one_break` | Nothing |
| e | The why | A dated event with its grade, or a none reason | `boundaries[].why` (contract §8), from `events/` and `explain.json` | B2, B3, C1, C2 as pre-registered | Unchanged |
| f | Next era | A labelled forecast with no date | `next` (contract §9) | Stage 5 | All of it |
| g | Cross-brand patterns | Shared moves across brands | `trends` file, peer sets | Stage 5 trend engine and the held-out set | A curated brand set |
| 1 | Contrast and accessibility | Text role on surface role, as a WCAG ratio with an AA chip per era. CTA fill on surface. CTA label on fill where a probe caught the button | `months[].roles{text, surface, cta}`, `roleSource`, `rolesBeforeStylePass`, `eras[].representative.tokens.colors`, `snapshots/<m>/meta.json` `attempts[].facts.ctaProbe{backgroundColor, color, fontWeight}` | A pure lib `contrast()`, used by the v0 assembly (additive `eras[].contrast{text, ctaFill, ctaLabel, confidence, basis}`). The website draws the chip; the Tokens tab (spec K3) already lists contrast | A body-text probe at capture (S1+). `ctaProbe` is not copied into brand-history |
| 2 | Type specimens | "Aa", A to Z, a to z, 0 to 9 and the era's weights, at its hero and body sizes, set in the real font file | `typography.faces[]{family, key, file, weights, source}`, `typography.scale{heroPx, bodyPx}`, data: URI faces in `snapshots/<m>/styles/*.css` | A new assets task, `brandlore assets --specimens` (paced archive) | Font bytes, specimen PNGs, `eras[].specimens[]` |
| 3 | Headline size trend | A monthly line of the largest heading size per brand, with era medians | `extract/brandlore/<m>.json` `brand.type.typography.scale.heroPx` (also `style.features.heroPx`) | v0 additive `months[].type{heroPx, bodyPx}`; website sparkline | The field in brand-history. `zones.h1` (S1+) for a true hero size |
| 4 | Copyable, exportable tokens | One-click hex copy. Era export as CSS variables, Tailwind v4, DTCG JSON, a JSON slice or an agent brief. For Figma: DTCG JSON, which Figma token plugins import, plus an SVG swatch sheet that pastes into Figma as shapes | `eras[].representative`, `roleSource`, `representative.evidenceBy`, `monthsUsed`, `provisional` | lib tokens in the core, used byte for byte by the website; a proposed `brandlore tokens <url> --era <start> --format css\|tw\|dtcg\|json\|brief`; website copy and download (K4, K6, K9, K11) | lib tokens, the CLI, the endpoint |
| 5 | The same component across eras | A CTA button per era (rebuilt from tokens, with the capture probe beside it) and a nav strip. Later: the search bar and exact hero crops | `roles.cta`, `radiusPx`, extraction `evidence.cta_source`, `ctaProbe{text, backgroundColor, color, borderRadius, height}`, `snapshots/<m>/hero.png` | Website (rebuild); assets task (nav strip crop); ingest probe (S1+) | `zones{h1, logo, cta, nav}`, plus `search`. Probe rect, font size and label colour |
| 6 | Imagery style lane | One icon plus a word per era, from its opening break | `boundaries[].reading.verdict.imagery` (copied from `eras.json` `eras[].verdict.imagery`), `reading.model` | Website lane, reading v0 as it is | A value for the first era |
| 7 | Full page and layout grid | `full.jpg` in the viewer with a container overlay | `snapshots/<m>/full.jpg`, `months[].assets{full, fullHeight, fullCapped}`, Taste `raw/taste/<m>.json` `result.design_system.layout.grid` | Website viewer (spec P10 already toggles hero and full page); assets task (full tier); ingest `layoutProbe` (S1+) | Container width and columns |
| 8 | Logo evolution | One logo per era on neutral plates | `months[].logo{tier, hash, file, captured}`, `extract/brandlore/<m>.logo.svg` | Assets task (sanitise, rasterise, plates); website row | `zones.logo` (S1+) for eras with no captured logo. A comparison of rendered images |

## Notes and guards

**a. Rebrand story.** Example from Stripe: "5 eras since Apr 2012. Rebrand in Oct 2013 (medium), Oct 2016 (high) and Jul 2020 (high); redesign in Apr 2026 (medium)." Guards:
- Kinds are measured kinds. Claude's kind is shown wherever the two differ: Airbnb 2012-07 (rebrand, Claude saw redesign), Airbnb 2013-10 (rebrand, Claude saw refresh), Vercel 2026-07 (redesign, Claude saw rebrand).
- Confidence appears on every break. All 8 of Airbnb's redesigns are low confidence, so the line never says "redesigned 8 times" without saying so.
- The first era is not a break.
- Chips are the top 3 of the one pair on screen (guard 3).
- A provisional era is flagged.

**b. Positioning shifts.** Guards:
- Quote from folded headline runs, never from the `before` and `after` strings in `markers.repositionings`. Those strings are unfolded: Linear 2024-07's `after` is the same headline twice.
- `headlineKey` folds a doubled H1 but not a tripled one. Linear 2026-02..2026-10 repeats "The product development system for teams and agents" three times, and its key keeps all three copies. Before C1, fix the fold so that any whole-string repetition (X repeated k times, k ≥ 2) folds to X, with a brand-neutral property test.
- A run needs at least 2 consecutive snapshots (the pre-registered subtitle rule) and must not be a campaign transient. This already drops Airbnb's single-snapshot "Go Near" (2020-10), "Help house 100,000 refugees fleeing Ukraine" (2022-04), "Popular homes in Los Angeles" (2025-10) and "Popular homes in Lake Tahoe" (2026-07). Whether an empty headline breaks a run is a new choice; pre-register it before C1.
- All copy is `rendered_unchecked` today. Until B2 confirms a quote against the raw HTML, it carries "not yet checked against the archived HTML".
- The line holds quotes and dates only. No words like pivot, upmarket or enterprise.

**c. What survived.**
- Stripe: #6772E5 → #635BFF → #533AFD since 2016-10, 3 of 5 eras. In OKLCH, L goes 0.601, 0.578, 0.521 and C goes 0.172, 0.235, 0.268.
- Airbnb: #FF5A5F → #FF385C since 2014-10, 9 of 12 eras. L goes 0.689 to 0.658 and C goes 0.200 to 0.231.
- Linear: #5E6AD2, one shade, 2 of 2 eras, so "kept".
- Vercel has no chromatic heirloom (its blue chain ends in 2023), so the line reads "No colour heirloom", with the neutrals listed under it.

Guards:
- "Kept" requires exactly one shade.
- When the shade changed, the verb comes from a table registered before C1 runs: L down and C up gives "deepened", L up gives "lightened", anything else gives "refined".
- "Every era" only when n equals M.
- No colour names unless a cited source gives one: no "Rausch" or "blurple" from a model.
- A neutral never headlines while a chromatic chain exists. `dna.strict` is never drawn.
- Face heirlooms: Stripe Söhne 2 of 5. Airbnb Cereal 4 of 12 since 2020-10, served under the CSS name "Circular". Hashed build names never chain.

**d. Cadence.**
- Stripe: 36, 45 and 69 months (n = 3; breaks 2013-10, 2016-10, 2020-07, 2026-04). The last break was 6 months before now (2026-10).
- Vercel: 36 and 33.
- Airbnb: 15, 12, 27, 3, 12, 6, 24, 15, 6, 36 (n = 10).
- Linear has one break (2024-07) and no interval yet.

Guards:
- No average, no "every N years", no due date, no "overdue", no "next in".
- Intervals come from detected boundaries only, never from labels.
- The window start is not a break.
- Every kind counts, and the line says so.

**e. The why.** Unchanged from the pre-registration (DECISIONS "Stage 4 pre-registration, events and explain" and "grading and the null test"). The line cites a dated event at its grade or gives a none reason. Motive words are banned. Sources the user adds (the AI web search) can only produce measured coincidences, such as "alongside" at B, never a cause.

**f. Next era.** Built in Stage 5 as `docs/stage-5-draft.md` describes. It lives only under `next`, with `predicted: true` and no date field, in the dashed Predicted register. It is backtested against "no change".

**g. Cross-brand patterns.** Deferred until a curated set exists: the held-out brands (about 24 candidates, S5-5), the demo brands, and the watchlist that feeds the trend engine (S5-1, S5-4). Four development brands are anecdotes. Any cross-brand page (the atlas, the Peers view) shows them only as "early signal · 4 development brands", with no wave bands below about 15 brands (spec §8.1). The request's own example does not hold on monthly data (item 3).

**1. Contrast.** WCAG 2 relative luminance. AA thresholds: 4.5:1 for normal text; 3:1 for large text (24 px, or 18.66 px bold); 3:1 for a non-text fill (1.4.11).

Stripe, text role on white, by era:
- Era 1: #313131, 13.01:1.
- Era 2: #6F7C82, 4.30:1. Fails, and the rule picked it on 9 of 12 token months.
- Era 3: #8898AA, 2.95:1. The style pass set the text role on all 15 token months (#8898AA on 13 of them). Before the style pass, the rule read #000000 (2016-10).
- Era 4: split 12 and 12 between #0A2540 (15.54:1) and #425466 (7.80:1).
- Era 5: #061B31, 17.37:1, set by the style pass.

The era 3 CTA #3ECF8E is 2.00:1 on white. The 2017-07 probe shows a white label on it, also 2.00:1.

#8898AA (2017-07) is probably secondary text, so the era 3 chip is low confidence.

Guards:
- The chip says "text role on surface", never "body text".
- Confidence is low when the style pass set the text role in most of the era's months, or when Taste disagrees on a month it has.
- When an era's months split between values, the chip shows the range, and it passes only if the lowest value passes.
- Text on panels or images is not covered. Stripe 2012's hero copy sits on a navy panel (#23364E) while the surface role is #FFFFFF.
- No ratio comes from a gap or suspect month.
- Fix (S1+, needs a re-render): a text probe at capture that records the computed colour of the largest text block in the first viewport and its effective background (the first opaque ancestor; null over an image or a gradient).

**2. Type specimens.** Today:
- Font binaries are not stored. `faces[].file` is a URL. `fileHash` is a sha1 of that URL path with build hashes stripped (`extract/typography.ts:167`), not a hash of the bytes.
- data: URI faces do live in the stored CSS: Stripe's Whitney SSm A and B (2014-01..2016-01) and Camphor (2016-12..2018-01).
- System faces have no file: Stripe era 1 (HelveticaNeue, proxima-nova) and Airbnb eras 1 to 3 (Helvetica Neue).

Proposed step, for each era's heading and body face on its plate month:
- Get the bytes from a data: URI in that month's stored CSS. Failing that, fetch the file from the archive at the capture timestamp (`web.archive.org/web/{ts}id_/{file}`), at 1 request/s while holding `data/.lock`.
- Render a fixed card in the existing headless Chromium with `font-synthesis: none`. Missing glyphs stay blank through a blank fallback font, never a system font.
- Write `data/<host>/assets/specimens/<trackId>-<month>.png` and record `eras[].specimens[]{face, source: data_uri | archive | none, fetchedTs, bytesSha256, weights, coverage}`.
- Keep the bytes only in the gitignored cache.

Guards:
- Publish images only. The site never serves a font file or an `@font-face src`, and the export contract is unchanged.
- A face with no file shows its name and "system font, no file". It is never set in a substitute font (§13.29).
- Hashed names (Vercel's `__geistSansFont_…`) render from their file and show "(CSS name)" until the face-name map has an entry.

**3. Headline size trend.** Monthly heroPx over token months:
- Stripe: 30 (2012-04, 2012-07), 32 (2012-10..2013-07), 43.2 (2013-10, 2014-01), 38.4 (2014-04..2016-07), 40 (2016-10..2020-04), 94 (2020-07..2026-01), 56 (2026-04..2026-10).
- Vercel: 89.43 (2020-04, 2020-07), 160 (2020-10..2022-07), 88 (2022-10), 112 (2023-01..2023-07), 128 (2023-10, 2024-01), 40 (2024-04), 48 (2024-07..2026-04), 64 (2026-07, 2026-10).
- Linear: 62, then 66 (2020-07), 80 (2022-10..2024-04), 56 (2024-07), 64 (2025-10), 72 (2026-04..2026-10).

So in 2026 Stripe shrank (94 to 56) while Vercel grew (48 to 64) and Linear grew (64 to 72). Vercel's big drop came inside era 3, from 128 to 40 in 2024-04.

Guards:
- Plot the months. Per era, show the median of the measured months.
- Never use `representative.tokens.type.typography.scale.heroPx`. It is copied from the first month that holds the era's most common heading face (`detect/eras.ts:172`). Vercel era 3 reads 128 there, but 7 of its 9 measured months read 40 or 48; the median is 48.
- Count measured months only. Stripe's 94 rests on 5 measured months; 19 are reused.
- heroPx is the largest heading size anywhere on the 1440 px page, not a located hero H1. Airbnb 2022-07..2025-04 reads 14 to 32 px because its homepage has no hero headline. Label the line "largest heading" until `zones.h1` exists.

**4. Tokens.** Guards come from the spec §5.6 export contract and §13.2, §13.13 and §13.34:
- A header with the era, measured and reused counts, provider and schema.
- A role set by the style pass carries `/* role set by Claude style pass */` in CSS and `"roleSource": "style_pass"` in JSON (for example Stripe era 3's text and accent).
- A field that was not measured is null, never a default value.
- No `@font-face src`.
- Copy is disabled on provisional eras.
- Anything under `next` carries PREDICTED.
- Order is deterministic.
- The copied hex is the measured value.

**5. The same component across eras.**
- Airbnb radius by era: 5, 3, 2, 0, 4, 4, 4, 4, 24, 24, 24, 2 px. Era 12's months read 2, 20, 2, 4, 20, 32 px (2025-07..2026-10). Its 2 px representative rests on 3 of 6 months in the "small" bucket, and the latest month reads 32. 24 px falls in the "large" bucket, not pill.
- Stripe era 4: the representative is 8 px. The months read 4 (2020-07..2022-01), 16.5 (2022-04..2023-04 and 2024-06, on a 33 px button, so a pill) and 8 (2023-07..2026-01).
- `ctaProbe` exists on 18 months, 15 of them readable. 6 of the 15 missed the main button or its label:
  - Stripe 2012-04, 2012-07 and 2012-10 record the navy panel behind a gradient button (#23364E with a blue label), while the hero shows a blue button with a white label. Stripe era 1's cta role, #23364E, is that same panel.
  - Stripe 2019-04 ("Contact Sales") and 2026-07 ("Sign up with Google") caught secondary buttons.
  - Airbnb 2023-01 ("Show map") records a label the same colour as its fill.

Guards:
- The rebuilt button is labelled "rebuilt from tokens, not a capture".
- A probe counts as "measured at capture" only when its fill matches the era's cta role within ΔE 0.05 (the kept radius). Otherwise it is "a button on the page".
- No label ratio when the label matches the fill or the fill is transparent.
- Show the spread when an era's months fall in more than one radius bucket.
- The nav strip is labelled "top N px of the capture" until `zones.nav` exists.
- Probe extension (S1+): rect, font size, padding, family, a background-image flag, and the label colour read from the element that holds the text.

**6. Imagery lane.** The value says what the after hero leans on: one read of one screenshot per break by claude-opus-5-5 (`detect/confirm.ts`).
- Stripe: product_ui (2013-10, 2016-10, 2020-07), then abstract (2026-04).
- Airbnb: photography (2012-07, 2013-10, 2014-10, 2017-01), typographic (2017-04), photography (2018-04, 2018-10), illustration (2020-10), photography (2022-01, 2022-07), 3d (2025-07).
- Vercel: typographic, abstract, typographic.
- Linear: product_ui.

Guards:
- Reading register, an icon always paired with a word.
- Struck when the verdict is struck.
- No share-of-imagery claims.
- The first era shows "not read". An optional read of each era's plate month would fill it and costs one call per era.

**7. Full page and grid.**
- The capture is capped at 6,000 px on 75 of 145 Stripe months, 24 of 27 Vercel months, 81 of 91 Linear months and 0 of 52 Airbnb months.
- Our extractor measures no container width and no columns.
- Proposed `layoutProbe` at capture (S1+): the container edges are the most common left and right edges of visible blocks wider than 600 px in the first 2,700 px. Columns and gap are recorded only from a computed `display: grid` `grid-template-columns`; otherwise null.

Guards:
- The overlay draws the measured container. Columns are drawn only when measured; otherwise the overlay reads "12-column reference guide, not measured".
- Taste values carry "Taste" and their month.
- "First 6,000 px" when the capture is capped.

**8. Logo evolution.**
- Stripe: not captured 2012-04..2016-07 (eras 1 and 2, 18 token months); then one hash per era.
- Airbnb: not captured 2012-04, 2013-01..2017-01 (17 token months, including the 2014 change) and 2017-10..2018-01.
- Vercel: 5 hashes over 7 token months (2024-10..2026-04), and nothing captured for its current era (2026-07..2026-10).
- Linear: not captured 2019-04..2022-01.

Guards:
- One plate per era, showing its most common rendered logo.
- An era with no captured logo gets a "logo not captured" hatch, never "no logo" (§13.30).
- A hash change means "markup changed" until the rasterised images differ, under a perceptual-hash threshold registered in advance.
- SVGs are sanitised (no scripts or external references) and published as PNG.
- Plates are neutral (chroma 0): light or dark, whichever gives the logo's ink at least 3:1, with both available.

## Build order

1. **v0 additive fields** (no network, no model): `months[].type`, `months[].ctaProbe`, `eras[].contrast`, logo runs, lib contrast and lib tokens. Alongside C1 or just before it.
2. **C1:** templates a to d next to the why. **C2:** the optional rephrase.
3. **Assets task:** specimens (paced archive), logo plates, the nav strip, image tiers.
4. **Ingest probes (S1+):** the text probe, the CTA probe extension, `layoutProbe`, and zones including `search`. This is one renderer change followed by `ingest --force` per brand, which loads the archive, so it is queued after the running jobs.
5. **Stage 5** for the next era; cross-brand patterns after the curated set exists.

## Numbers in the request checked against the data

- **Stripe text 2.95:1, then 15.5:1.** The ratios are right. Both colours came from the style pass, though. Half of era 4's months read #425466 (7.80:1). Era 2 (#6F7C82, 4.30:1) also fails.
- **"Font files and their hashes are stored."** No. URLs are stored, and the hash is of the URL path.
- **Stripe headline 32 → 94 → 56.** Holds.
- **Vercel 89 → 160 → 64, "both shrank in 2026".** No. The eras read 89.43, 160, 128, 64. By month, Vercel's headline fell to 40 to 48 px in 2024-04 and grew to 64 in 2026-07. Linear also grew in 2026.
- **Airbnb radius 0 → 4 → 24 → 2.** Holds from 2014-10 only (5, 3 and 2 before that). Era 12 ranges from 2 to 32 px.
- **Airbnb photos → illustration → 3D.** Photography returned in 2022-01 and 2022-07, and 2017-04 read typographic.
- **Stripe product UI → abstract in 2026, Stripe eras 1 and 2 missing logos.** Both hold.

## Pipeline data problems found while prototyping these views (2026-11-02)

Two independent checks of the data atlas against the files found these. They are measurement bugs to fix at the source; the atlas marks the affected values as uncertain instead of hiding them.

| Problem | Example | Fix at the source |
|---|---|---|
| The text role is not always the body copy | Stripe 2016–2020 text #8898AA is the nav and footer grey; the body copy was #6B7C93, later #525F7F. Era 4 text #0A2540 is the heading colour; body was #425466 | Pick text from the body-text style (paragraph contexts weighted by count), and let the style pass only confirm it |
| Era values settle ties by month order | Stripe era 4 text 12–12, Linear era 1 CTA share 0.14, Airbnb era 12 radius 3–3 | When the representative share is 0.5 or less, mark the field uncertain (or carry a range) and never export it as a token |
| The capture CTA probe can read the outer element | Stripe 2012 recorded the navy panel (rgb 35,54,78) behind a blue gradient button | Probe the visible child when it carries the background image and label colour; reject a probe whose label fails 3:1 on its own background |
| Radius can come from months with no button evidence | Stripe era 4 is 8 px while both CTA-measured months show a 16.5 px pill | Prefer CTA-evidenced radius for the era value and the boundary chip |
| Hero size picks up icon glyphs and misses CSS variables | Airbnb 2015-07..2016-10 read 100 px (a glyph; the headline was 60 px); Airbnb 2022 read 16 px (size set via --tl-font-size) | Exclude icon-font and glyph elements; resolve var() font sizes |
| Era hero size is the first modal month, not a summary | Vercel era 2023-10 reads 128 px while 9 of 11 measured months are 40–48 px | Store the median and range of measured months |
| A logo of another brand can be saved | Vercel 2024-10 saved the Next.js mark | Reject logo candidates whose label or title names another brand; ignore one-month blips between identical neighbours |
| Section titles are recorded as headlines | Airbnb 2025-10..2026-07 "Popular homes in <city>", "Inspiration for future getaways" | Require the hero zone (needs zones{h1}) or flag headlines that change city between captures |
| Headline repeats are only folded once | Linear 2026 prints its headline three times | Fold any whole-text repetition, not only doubles |
| Webfont names leak into face names | "Whitney SSm A", "sohne-var", "__geistSansFont_9294e1" | Map subset and build names to family names (Whitney, Söhne, Geist Sans) in the face record |
