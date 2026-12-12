# Product direction: the judge (Stage 3) and how to show a brand's progression

Written 2026-10-30 after Stage 2. Refines the Product experience section of `SPEC.md`; the spec stays the source of truth for stages and targets.

## Context

Stage 2 gives one brand system per month per brand. Stage 3 has to decide where the real rebrands are, and the product has to show the progression in a way a brand owner, marketer or designer actually learns from. This document is the brainstorm for both, grounded in what other Wayback-based projects did and in what someone working on a brand needs. It ends with the Stage 3 plan outline.

## 1. What others built on Wayback, and the lesson from each

| Project | What it shows | What it lacks | Lesson for Brand Lore |
| --- | --- | --- | --- |
| Wayback "Changes" (EDGI diff, 2019) | two captures side by side, added text blue, removed yellow | text only, two dates at a time, no notion of design | people want to *diff*, but a design diff is colours, type and layout, not words |
| Version Museum, Web Design Museum | one screenshot per year, hand curated, famous sites | fixed list, no why, no measurement | a gallery by year is the baseline people already understand; the year labels and browser frames are familiar and should be kept |
| wayback-video | a scrolling video through the years | passive, nothing to inspect, no eras | motion makes history feel alive; keep a scrub, not a video |
| Retrosite | yearly timeline reports, archive quality notes, editable labels, tech-stack inference, export | no extraction, no eras, no why | "inspect the archive first" and "editable labels" are good UX; export as a package is expected |
| Dembrandt drift gate | token diff between two runs, per-token changes | only from the day you start, no history | per-token deltas are the right unit of explanation; show *which* tokens moved |
| Brand New (UnderConsideration) | before and after of a rebrand, critique, the stated reason | manual, one rebrand at a time | the before/after pair plus the stated reason is the format designers trust |
| 1000logos style logo histories | a strip of logos with years | logo only | the strip is the shareable artefact; our barcode is that strip for the whole system |

Nobody combines measured eras, a why, and a next step. That is the gap, and it is what the spec already promises.

## 2. What someone working on a brand actually wants to know

Asked in their order of urgency:

1. **How many eras, and when.** The whole history at a glance, in one strip. Five seconds.
2. **What changed at each break**, in three concrete things: "navy to blurple", "Camphor to Söhne", "pill buttons to 8 px". Not adjectives.
3. **Why**, with evidence or an honest "no event found". Funding, launch, new CDO, acquisition.
4. **What never changed.** The DNA: the blue that survived three redesigns, the wordmark. This is the part that tells a team what they must not break.
5. **How peers moved at the same time.** Did everyone go dark in 2022? Is this brand early or late? Context turns a timeline into a judgment.
6. **Cadence and age.** How often do they rebrand, and how long since the last one. "Overdue" is a conversation starter for an agency.
7. **Is the current look dated**, against what trendsetters are doing now. This is the spec's trend engine, later.
8. **Proof on demand.** Before/after screenshots, the hex values, the fonts, the archive link. Without this, designers do not trust the card.
9. **Something to share.** A barcode, a before/after, an era card, as an image, in one click.

Everything in the display should serve one of these nine.

## 3. The judge: how Stage 3 decides a rebrand is real

### 3.1 Signals, per consecutive month pair
- **Colour**: ΔE_OK for primary, accent, surface, text; palette coverage change. Already in `extract/compare.ts` and `schema.ts`.
- **Type**: heading or body family key changed (`fontKey`). A family change is the single strongest rebrand signal we have seen (Camphor to Söhne, Inter to Inter Display).
- **Shape**: radius bucket change; shadow depth change.
- **Layout density** (later): from Dembrandt's spacing and layout classification.
- **Hero hash**: hamming distance from the pre-pass, as a cheap visual change signal.

One weighted score per pair. Weights start by hand (type 0.35, primary/accent 0.3, surface/text 0.15, shape 0.1, hero 0.1) and are tuned against the labels.

### 3.2 Rules that turn scores into eras
- **Threshold** on the score to propose a boundary.
- **Sustained change**: the new state must hold for the next snapshot too (spec rule), so promos, A/B tests and the Next.js Conf takeover do not count. A one-month blip is marked `transient`, kept for the UI as a footnote, not an era.
- **Definition stability**: `primary` is the dominant brand colour for every month; the CTA colour is a separate `cta` field so a definition flip can never read as a rebrand (the Stripe 2019 lesson).
- **Gaps**: a boundary that falls inside a gap is placed at the first good month after it with a `between` range (Stripe 2026: "between 2026-02 and 2026-03").
- **Grouping**: months between confirmed boundaries form an era with a representative brand system (median of its months, not the first month).

### 3.3 Confirmation, two independent opinions
- **Ours**: the score plus a Claude vision call that sees the before and after heroes and answers one question with structured output: same brand system, refreshed, or rebranded, with the three biggest visual changes named. Cheap, per candidate boundary only (a handful per brand).
- **Taste Verify**, optional, where a second opinion is worth 2 credits: previous era's archive URL as the reference, the candidate month as the candidate, score 0..1. Low score confirms. Used for the demo brands and the provider comparison, not for every URL.

A boundary is confirmed when the score passes and the vision check says "rebranded", or when Verify agrees. Disagreements are surfaced, not hidden.

### 3.4 How we know the judge is right
- **Labels** already exist in `eval/labels/<host>.json` for four brands, with rebrand months, confidence and explicit negatives. Extend with primary/accent/font per reference month so the judge's named changes can be checked too.
- **Scoring**: a detected boundary matches a label if within one snapshot step (one quarter at quarterly). Report per brand: labelled rebrands caught, false rebrands, and the spec's targets (≥ 80% caught, < 1 false per brand).
- **Provider comparison**: run the judge on the `brandlore` series and on a Taste series for the demo brands; whichever catches more labelled rebrands with fewer false alarms did extraction better. This is the real answer to "who did it better".

### 3.5 The judge as a review page (the idea worth building)
Every candidate boundary rendered as a card: before hero, after hero, the score bar per dimension, the vision verdict, the three named changes, and two buttons, Confirm and Reject, plus a note field. Accepting writes to the label file. The same page is therefore the labelling tool, the debugging tool and, polished, the "proof on demand" view for users. One component serves three jobs.

## 4. Display concepts, ranked by value to the nine questions

1. **The barcode, upgraded.** One slice per month coloured by the palette, era boundaries as sharp breaks, gaps as hatched static, event markers (funding, launch) as small ticks above, and the *next era* continuing past today in a dashed outline. Shareable as PNG. Answers 1, 6 and 9 at once.
2. **Then / Now slider.** At each boundary, a draggable divider over the before and after heroes in period browser frames, with the three token changes listed as chips: `#6772E5 → #635BFF`, `Camphor → Söhne`, `pill → 8 px`. Brand New's format, measured. Answers 2 and 8.
3. **Era cards** as in the spec: name, dates, three changes, the why with a cited event or "no event found", expandable to the full brand system. Answers 2, 3, 8.
4. **DNA strip.** Below the barcode, the colours and type that survived every era, drawn as a thin constant line through the whole timeline. Answers 4. Nobody else shows this.
5. **Peer stack.** Several brands' barcodes stacked and aligned by year, so industry waves (dark mode 2021, gradients 2020, mono type 2024) read as vertical bands. The "compare with" URL from the spec becomes this. Answers 5.
6. **Change heatmap.** Small multiples, one row per dimension (colour, type, shape, layout), months across, cell brightness = change score. Shows slow drift versus sharp breaks and which dimension led each rebrand. Answers 2 for analysts; hide behind an "analysis" toggle for everyone else.
7. **Cadence and age stat.** "3 rebrands in 10 years, last one 2 years ago" with the median gap across the peer set. Answers 6.
8. **Dial** as in the spec for scrubbing, with colours cross-fading. Keep it, but it is the ride, not the insight; the barcode and cards carry the insight.
9. **Dated-ness gauge**, when the trend engine exists. Answers 7.
10. **Exports**: barcode PNG, then/now PNG, era card PNG, and a Markdown or JSON package for the researcher audience. Answers 9.

Honesty rules for all of it: gaps shown as gaps, borrowed months hatched, `between` ranges when a boundary is uncertain, and every why either cites a dated event or says none was found.

## 5. Recommendation and what Stage 3 builds first

Build the judge and the review page before any of the pretty display, because the review page *is* how we get the labels that make the detector trustworthy, and the barcode is only honest once the eras are.

Stage 3 task outline, in its own session:
1. `extract/schema.ts`: add `cta` beside `primary`; Dembrandt's CTA rule and Taste's primary button fill it. Re-extract nothing; derive from cached raw where possible.
2. `detect/score.ts` (pure): pair scores per dimension and the weighted total; tests on synthetic series.
3. `detect/eras.ts` (pure): threshold, sustained-change rule, gap placement, grouping, representative system; tests against the four label files, printing caught/false per brand.
4. `detect/confirm.ts`: Claude vision verdict per candidate boundary (structured output), optional Taste Verify adapter behind the provider interface.
5. `brandlore detect <url>` writes `data/<slug>/eras.json`; `brandlore eval` prints the scoreboard across brands and providers.
6. The review page: a static HTML generator (`brandlore review <url>`) that writes one page with the boundary cards and writes accepted labels back; the web app later replaces it with the same component.
7. Run on all four brands (after extracting Linear, Vercel and Airbnb with our provider), tune weights and threshold, record the scoreboard in DECISIONS.

Display work (barcode, then/now, DNA, peer stack) starts when `eras.json` exists for the four brands, as the first web task, reading only that file.

## 6. Audience decision and screen set (2026-10-30)

**Primary audience: design engineers**, people who build products with AI tools and care how they look. They want the story and the proof in one place and will hand an era's tokens to their agent. **Secondary: designers** (same screens, tokens one click deeper). **Third: design-curious founders** (presets and the share image). Consequences: tokens are first-class and copyable on every era; every era exports as JSON and a design-tokens file; a CLI command and an endpoint expose eras to agents; presets are a gallery of live barcodes; the dial is the ride, the barcode and cards are the insight; honesty markers (hatched gaps, boundary ranges, confidence) are always visible.

Screens:
1. **Home**: presets gallery, each card the brand's real barcode with era count and last rebrand; one URL field with the quoted wait and step/window selectors; charging-up state with eras lighting up as they land.
2. **Timeline**: archived homepage in a period browser frame, cross-fading on scrub; dial with year and month; barcode with era breaks, event ticks above, DNA strip below, hatched gaps, boundary ranges, dashed predicted next era; era card on the right (name, dates, three changes as token chips, why with a cited event or "no event found", expand to tokens).
3. **Then / Now**: draggable divider over the before and after heroes at a break; changed chips (`#6772E5 → #635BFF`, `Camphor → Söhne`, `pill → 8 px`); kept list; confidence bar with its parts (score, vision verdict, sustained); evidence links to both archive captures and the event; copy tokens, share PNG.
4. **Tokens drawer**: roles with swatches and copy buttons, cta beside primary, palette with shares, type with weights, shape, elevation, style class and keywords, logo, source and reference agreement, and "use it" as a CLI line and an endpoint.
5. **Compare**: peer stack of barcodes aligned by year, vertical bands where several brands rebrand together, cadence line per brand.

Build order: the judge and review page (Stage 3) first, then Home + Timeline + Then/Now reading `eras.json`, then Tokens drawer and exports, then Compare when four or more brands have eras.

## Status (2026-10-30)

Stage 3 is built: `data/<slug>/eras.json` exists for stripe.com, linear.app, vercel.com and airbnb.com with eras, change types, chips, vision verdicts, voice, insights, repositioning markers, transients, minor changes, DNA and cadence. `brandlore review` renders the boundary cards. The web work can start from these files.

## Status (2026-10-31)

The five screens are now specified in `docs/experience-spec.md` (reference, not built): Home is `/`; Timeline is the Travel stage plus the Index below it; Then/Now is the viewer at each break; the Tokens drawer is the rail's Tokens tab; Compare becomes the Peers view, later, at about 15 brands. The audience question below was answered on 2026-10-30 (design engineers first); the spec's §12 carries the remaining open questions.

## Open questions for you
- Is the primary audience for the first version the brand owner (wants the story and the share) or the designer (wants the proof and the tokens)? It changes which of concepts 1 to 3 leads the screen.
- Do you want the review page to be user facing eventually (crowd confirmation of eras), or internal only?
- Peer stack needs a curated peer set per industry. Hand-picked lists for the 15 demo brands, or derived from the search provider / our watchlist?
