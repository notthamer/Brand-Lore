# Brand Lore PRD

Oct 27, 2026 · @Thamer AlGahtani

Brand Lore is a time machine for brands. Paste a URL and see every era the brand went through, why each one changed, and what comes next. Open source, built on Taste Labs' Brand API, made as a portfolio piece for their team.

## Problem

A brand's past is invisible and its present is tribal knowledge, so nobody can answer the three questions that matter: how did we get here, are we starting to look generic, and where are we heading.

The only record of a brand's history is a pile of Wayback Machine snapshots nobody reads. The reasons behind each redesign live in the heads of designers who have since moved on, so a rebrand that took months is remembered as a date, if at all.

What counts as current is just as hidden. A Vercel designer told me my site looked old because dither was out. I had no way of knowing, and neither does any founder, marketer or agency without a designer friend. An LLM is no help on its own, because its sense of design froze at training time.

The tools that exist do not close the gap:

- Galleries and videos of famous sites (Internet Time Machine, wayback-video) show *what* a page looked like, for a fixed list of brands.
- Color-history charts (Cloudflare, Datawrapper) track one dimension, by hand, for their own sites.
- Vibe-coded detectors judge today's page and say nothing about how it got there.

None of them extract the brand, find the eras, explain why, or say what comes next.

## How we solve it

Brand Lore treats the Wayback Machine as the brand's memory and live trend data as the evidence an AI can judge with. Each part of the problem maps to one part of the product.

| Problem | How Brand Lore solves it |
| --- | --- |
| The history is invisible | Pull one snapshot per month from the Wayback Machine, extract each one's brand system with Taste Extract, and diff them. Months where the brand really changed, confirmed by Taste Verify, become eras. |
| The why is lost | Claude as art director explains each rebrand from dated company events (funding, launches, hires) and must cite one or say none was found. A guessed reason is a bug. |
| Current vs. dated is tribal knowledge | A trend engine snapshots trendsetters like Vercel and Linear every month and tags style features, so "dither is out" becomes a measured curve instead of a rumor. |
| Nobody knows what comes next | Predict the next era from the brand's DNA plus rising trends, grounded in Taste Search, reviewed by a separate critic, rendered as a homepage mockup, and backtested against real rebrands. |
| Reports go unread | The output is a dial you turn, a brand barcode you can share, and era cards. Not a document. |

The analysis core is open source and runs with two keys, Taste and an LLM; the website is the hosted layer that renders its output. Because it is built on their API, it doubles as a demo of Extract, Verify and Search doing something they were not built for, which is the point of sending it to Taste Labs.

## Goals and non-goals

**Goals**

1. Any public URL in, a full brand timeline out, with no manual setup.
2. Detect real rebrands automatically, and ignore noise like a seasonal banner or a broken snapshot.
3. Explain each era in one or two lines, grounded in dated company events, never guessed.
4. Predict the next era from the brand's DNA and live trend data, and render it as a mockup.
5. Make the output something people share: a brand barcode and an era story, not a wall of text.
6. Use the Taste Labs Brand API in all three modes (Extract, Verify, Search) so the demo doubles as a showcase of their product.

**Non-goals**

- Not a brand generator for companies with no site. Taste's Search endpoint already covers that.
- Not a live monitoring or alerting product. Brand Lore looks backward and forward, not at today's A/B tests.
- Not a pixel-perfect site cloner. The mockup shows direction, not a shippable homepage.
- Not a replacement for a designer's taste. The critic and the trend engine make taste visible; they don't own it.

## Users and use cases

The first user is Taste Labs, as an interview piece. After that, the same output serves several groups.

| User | What they type in | What they get out |
| --- | --- | --- |
| Taste Labs | Their own API, pointed at history | A dataset of how good brands mature, and a demo of Extract, Verify and Search working together |
| Founders and indie makers | Their own site | Which era they're in, what looks dated, and a mockup of the next era |
| Design agencies | A prospect's site | A brand-history deck for a rebrand pitch, with the exact moment the brand went generic |
| Marketers and competitive intel | A competitor's site | Rebrands as strategy signals, lined up with funding rounds and launches |
| Design writers and researchers | A list of 100+ startups | Trend curves: the year everyone went dark mode, the rise and fall of bento grids |

## Product experience

The detailed interaction spec is `docs/experience-spec.md` (reference, not built), with the data it needs listed field by field in `docs/brand-history-contract.md`. Where the screens below differ from it, the spec wins; its open product questions are in its §12. Brand Lore's visual branding is designed last, against real data.

The whole product is one screen that feels like a time machine. No report, no paragraphs; the data is the interface.

**Input.** One URL field. Optional: a date range and a "compare with" URL for a second brand. Nothing else to configure.

**Charging up.** Pulling and extracting ten years of snapshots takes a few minutes, so the loading state is part of the show: a dial spinning up, eras lighting up on the barcode as they're found. Pre-generated timelines for 15 well-known brands load instantly, so first-time visitors never wait.

**The dial.** One large time-travel dial with a glowing date readout. Turning it scrubs through the years; the archived homepage swaps in behind it and the brand colors cross-fade instead of jumping. Each snapshot sits inside a browser frame from its own year.

**The brand barcode.** A strip along the bottom where each month is a thin slice of that month's palette. Rebrands show up as sharp breaks; slow drift shows as a gradient. It is the shareable image of the product, exportable as PNG.

**Era cards.** When the dial crosses a rebrand, the screen glitches like a time jump and a small card appears: the era's name ("the gradient era"), its dates, the three things that changed, and the one-line why, with a link to the event it's grounded in. Expanding the card shows the full extracted brand system for that era.

**Next era.** Past the current date, the dial keeps going. The last stop is a mockup of the brand's predicted next era, with a short note on which trends it borrowed, which it ignored, and what DNA it kept.

**Gaps.** A month where the archive is broken shows as static on the barcode, not an error.

## System architecture

&#91;embedded content: system architecture · 6 pipeline stages, 5 services\]

Two pieces, split on purpose. The open-source core is a CLI plus a dumb orchestrator: five stages in plain code, every stage's output cached, ending in one `brand-history.json` per brand plus screenshots. It never draws a pixel of UI, so anyone can run it with their own keys and build their own front end on the file. The website is the hosted presentation layer: it reads that file and renders the dial, the barcode, the era cards and the next-era mockup. The one render inside the core is the headless mockup screenshot the critic needs in stage 5; it imports the same homepage template the website uses, as a library, so the two never drift. Claude only judges, explains and proposes; Taste does the extraction and the on-brand scoring; the trend engine that feeds Predict is a separate scheduled job, drawn in the trend section.

## Pipeline stages

Each stage reads the previous stage's cached output and writes its own, and a rerun skips anything already done. The core ends at stage 5 with a data file; everything visual lives in the website.

| Stage | Input | What happens | Output |
| --- | --- | --- | --- |
| 1 Ingest | URL, date range | Query the Wayback CDX API for successful captures, collapsed to one per month. Load each with the `if_` playback flag so the Wayback toolbar never leaks into the page. Render in Playwright, screenshot, and store the HTML and CSS. A snapshot with missing stylesheets, a blank page or a redirect loop is marked broken and the nearest capture in that month is tried once. | One rendered snapshot per month, or a gap |
| 2 Extract | Rendered snapshot | Call Taste Extract on the archived page (fallback: Dembrandt). Normalize into one schema with roles: primary, accent, surface, text, heading font, body font, radius, shadow depth, logo. | Brand system JSON per month |
| 3 Detect eras | Series of brand systems | Compute a change score between consecutive months: color distance in OKLCH, font family change, radius and density shifts. Call Taste Verify with the previous month as the reference brand; a low on-brand score confirms a real rebrand rather than a seasonal banner. Group months between rebrands into eras. | List of eras with start, end and change score |
| 4 Explain | Era pair, screenshots, event list | Search for dated company events in the window around the rebrand (funding, launches, leadership changes). Claude as art director names the era, lists the three biggest changes, and writes a one-line why that cites a specific event or says no event was found. | Era card text with a cited source |
| 5 Predict | All eras, trend curves, Taste Search | Claude identifies the brand's DNA (what survived every era) and its direction. Trend curves say which styles are rising and fading. Taste Search returns the nearest curated brands for grounding. Claude proposes the next era; a headless render of the website's homepage template produces a screenshot, a separate critic scores it, and the loop runs at most three times. | Next-era brand system plus rationale, written into brand-history.json |

## Taste Labs integration

All three modes of the Brand API are on the critical path, which is the point: the demo shows their product doing something it was not built for.

| Mode | Where Brand Lore uses it | Why not do it myself |
| --- | --- | --- |
| Extract | Stage 2, once per snapshot | Their extractor handles logo, motion and texture, not just CSS colors, and I'm not maintaining a scraper against 15 years of broken HTML |
| Verify | Stage 3, previous era as the reference | An outside judge of "how far did this drift" that isn't my own code grading itself |
| Search | Stage 5, with each era's description | Grounds the next era in brands a human curated, so the mockup avoids the generic AI look |

Two things I need to test on day one: whether Extract works on archived pages served from web.archive.org, and the per-call cost. If archived pages fail, I render them in Playwright first and submit the rendered HTML. If cost is high, the cheap CSS-diff pre-pass in stage 3 decides which months are worth sending at all.

### Swappable provider

Brand Lore never calls Taste directly. Every brand call goes through one `BrandProvider` interface with three methods (extract, verify, search), and a config flag picks the adapter. Taste is the default; the open-source adapter lets self-hosters run Brand Lore without a Taste key and keeps the demo alive through an outage or pricing change.

| Method | Taste adapter (default) | Open-source adapter |
| --- | --- | --- |
| extract | Taste Extract (reference months only) | Dembrandt on our served Stage 1 snapshot plus a Claude style pass (the default) |
| verify | Taste Verify | The stage 3 change score alone, plus a Claude vision check on the two screenshots |
| search | Taste Search | Nearest brands from my own trend watchlist snapshots |

Both adapters return the same normalized brand schema, so nothing downstream knows which one ran. A timeline always uses one provider end to end, since mixing extractors would show up as fake rebrands.

## Trend engine and next-era prediction

An LLM cannot know on its own that dither is out; its view of design froze at training time. So Brand Lore never asks Claude what is current. It shows Claude the evidence.

&#91;embedded content: trend engine and next-era prediction · one critique loop\]

The trend engine is the evidence. A watchlist of trendsetters (Vercel, Linear, Stripe, and curated galleries like Godly) is snapshotted monthly and tagged for style features: dither, grain, serif headlines, bento grids, dark mode, glassmorphism, big-type hero. Each feature gets a curve of how many watched sites use it, so Brand Lore can say a style is rising, peaking or fading. Trendsetters move first and everyone else follows, so what they adopt now is the next era and what they drop is about to look dated.

Prediction mixes that with the brand's own identity, so it never just chases trends. DNA is whatever survived every era, like a blue that outlived three redesigns; it stays. Direction is the drift across eras, like steadily darker or more minimal. Fading trends are dropped, and only rising trends that fit the DNA are borrowed. Taste Search grounds the result in curated real brands, so the mockup avoids the generic AI look. The critic is a separate Claude call that only sees the rendered screenshot and the parent eras, scores cohesion, recognizability and trend fit, and sends back specific fixes. The loop stops after three rounds so it does not overcorrect.

## Evaluation

The product makes taste claims, so it has to prove them. Three checks, all of which I can show in the demo.

**Backtest the prediction.** Hide a brand's most recent era, predict it from the older ones, and compare the prediction to what actually shipped using Taste Verify plus a color and type distance. Run it on 20 brands with at least three eras. Target: the predicted era scores closer to the real one than a trend-only baseline does, on at least 14 of 20.

**Compare providers.** Run the same backtest twice, once with the Taste adapter and once with the open-source adapter, on identical snapshots and hand labels. Compare hand-labeled eras caught, false rebrands per brand, prediction score, cost per brand and run time. No pass mark; the repo publishes a table showing when to use Taste and when the free adapter is enough.

**Check the era detector against humans.** I hand-label rebrand months for 20 brands by looking at the snapshots. Target: at least 80% of my labels are detected, with fewer than one false rebrand per brand. Seasonal banners and broken snapshots are the known failure modes.

**Check the critic against me.** I rate 20 next-era mockups on a 1 to 5 scale before seeing the critic's score. Target: the critic agrees with my ranking at least 70% of the time. The disagreements are the interesting part, and go in the write-up.

Every why on an era card must cite a dated event or say that none was found. A card that invents a reason is a bug.

## Technical requirements and constraints

**Stack.** Two packages. The core is a Node CLI and orchestrator with a job queue, with Playwright for snapshots and the critic's headless mockup screenshot; the website is a Next.js app that only reads the core's output, Postgres for brands, eras and trend rows, object storage for HTML, CSS and screenshots. Claude for the art director, critic and feature tagger. Taste Brand API for Extract, Verify and Search.

**Wayback Machine.** The CDX API lists captures; playback with the `if_` flag serves the raw archived page. It is free, needs no key, and is rate-limited, so fetches are serialized with backoff and every fetched asset is cached forever. It only has what its crawler happened to save, so small sites have gaps and the timeline shows them as gaps.

**Cost control.** Ten years of monthly snapshots is 120 per brand. A cheap pre-pass hashes each month's CSS and screenshot; only months that differ from the previous one go to Taste Extract, which cuts paid calls to roughly 10 to 20 per brand. Claude calls are made per era, not per month.

**Keys.** Two user-supplied keys for self-hosting: Taste and an LLM provider. The hosted demo uses my keys on 15 pre-generated brands and does not accept arbitrary URLs until I know the cost per run.

**Latency.** Rendering an archived page takes about 20 seconds, serialized, because the Wayback Machine throttles bursts and each page is dozens of asset requests. So a fresh brand takes about 3 minutes at yearly resolution, 13 minutes quarterly and 40 minutes monthly for ten years, plus a few minutes for the later stages. The flow hides this: pasting a URL runs one cheap index query that shows the first capture and the months available, the default is the last ten years at quarterly (CLI and hosted site), and the exact wait is quoted before anything renders, from the render count and measured render times. A finished timeline can be refined to a finer step and only the missing months are rendered. That wait is the "charging up" state in the UI, with eras appearing on the barcode as they finish, and the 15 demo brands are pre-generated so first-time visitors never wait.

## Risks and mitigations

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Taste Extract fails on pages served from web.archive.org | Medium | Test on day one. Fallback: render in Playwright, submit the rendered HTML, or use Dembrandt |
| Archived snapshots missing CSS or fonts look wrecked and poison the extraction | High | Detect blank or unstyled renders, retry a neighboring capture once, otherwise mark the month a gap |
| Era detector fires on banners, promos and A/B tests | Medium | Require a sustained change over at least two months plus a low Verify score before calling it a rebrand |
| The why is invented | Medium | Hard rule: cite a dated event or say none was found. Judged in the backtest |
| Trend engine is thin at launch because it has no history | High | Seed it with Wayback snapshots of the watchlist for the last 36 months, so the curves exist on day one |
| Predictions look like generic AI design | Medium | DNA constraint plus Taste Search grounding plus the critic loop. Backtest against a trend-only baseline |
| Per-call cost makes arbitrary URLs expensive | Medium | Pre-pass filtering, pre-generated demo brands, user-supplied keys for self-hosting |
| Wayback rate limits stall a run | Low | Serialized fetches with backoff, permanent cache, pre-generation for the demo |

## Build approach

I build Brand Lore spec-driven: this PRD is the spec, and a coding agent writes most of the code in small, checked steps. The pipeline goes stage by stage because its mistakes hide and compound: a wrong color in extract becomes a fake rebrand, then a bad prediction. The website is the exception: I one-shot it from this PRD plus a sample `brand-history.json`, then iterate visually, as in design.

1. **Spec in the repo.** This PRD lives in the repo as `SPEC.md`, referenced from `CLAUDE.md`, so every agent session starts from it.
2. **Plan before code.** Each task starts in plan mode: the agent reads the spec, asks me questions, and I approve a step-by-step plan before any code.
3. **One small task at a time.** A task is one pipeline stage or less, in its own session.
4. **Verify with real output.** Tests cover the pure logic, and after every stage I read its JSON output for one real brand. A task is done when its checks pass, not when the agent says so.
5. **Review what matters.** I read era detection, the provider interface and the prompts closely, and skim the boilerplate. The agent walks me through each stage once it's built; the bar is that I can explain what any file does and why.
6. **Commit after every task.** Each commit is a save point I can roll back to.
7. **Log decisions.** One line per choice, such as why OKLCH or why the critic stops at 3 rounds. The log becomes the project write-up.

## Scope and milestones

Three cuts. The MVP alone is enough to send to Taste Labs; v1 is the public launch.

**MVP, the interview piece (about 2 weekends)**

- [x] Day one spike: Taste Extract on an archived page (works, 5 min per extraction; cost per call still unpublished)
- [ ] Ingest, Extract, Detect eras for one brand end to end, with gaps handled
- [ ] Era cards with a cited why, generated by the art director
- [ ] The dial, the brand barcode and the browser-framed snapshots
- [ ] 5 pre-generated brands, hosted
- [ ] Short demo video, and a personal note to the Taste team

**v1, public launch**

- [ ] Trend engine seeded with 36 months of watchlist history
- [ ] Next-era prediction with the critic loop and the mockup
- [ ] Backtest on 20 brands with both providers, results published in the repo
- [ ] 15 pre-generated brands, PNG export of the barcode
- [ ] Open-source core (CLI and pipeline) with two-key self-hosting, website kept separate, post on X tagging Taste Labs

**v2, if it gets traction**

- [ ] Compare two brands side by side on one dial
- [ ] Batch mode: a list of 100 startups in, trend report out
- [ ] Era detection on inner pages, not only the homepage

## Prior art

Watching a site change over time has been done. Extracting the brand per era, detecting rebrands and explaining them has not, as far as I found.

| Project | What it does | What Brand Lore adds |
| --- | --- | --- |
| [Internet Time Machine](https://github.com/topics/wayback-machine) | Drag through time on a fixed set of famous sites; screenshots, comparisons, games | Any URL, brand extraction, eras, the why, prediction |
| [Cloudflare's color audit](https://blog.cloudflare.com/thinking-about-color/) | Wayback plus CSS Stats to scrub six years of their own palettes | Public, any brand, full brand system beyond color, explanations |
| [Datawrapper web color history](https://blog.datawrapper.de/web-color-history/) | Charts of how Google's and Wikipedia's screenshot colors shifted by year | Automated era detection, fonts and logo, the why |
| [wayback-video](https://dev.to/) | Turns a site's archive into a scrolling MP4 | Analysis of any kind |
| [Homogenization of Web Design, CHI 2021](https://dl.acm.org/doi/10.1145/3411764.3445156) | Computer vision over 2003 to 2019 shows web design converging | A per-brand, interactive version with current data and prediction |
| [LogoEvolve](https://logoevolve.com/) | Hand-written, sourced stories of logo changes | Automated, covers the whole brand, not only the logo |
| [oldweb.today](https://oldweb.today/) | Archived pages inside emulated period browsers | Borrowed as a visual device, not the product |
| [Taste Labs Brand API](https://www.tastelabs.ai/) | Extract, Verify and Search on live sites | Points the same API at history |

Two near neighbors surfaced in a final check (October 28, 2026). Dembrandt's app now has a snapshot timeline and a token-drift diff with per-category delta scores, but only over its own extractions from the day you start uploading them: no archive backfill, no eras, no explanation, no prediction. So the mechanics of diffing two extractions on a scrubbable timeline are no longer novel on their own, and the backfill plus the why is where Brand Lore has to earn it. Fashion forecasting tools like Heuritech and WGSN build trend curves from imagery, which is the closest analogue to the trend engine, but nothing of the kind exists for web and brand design. The "vibe-coded detector" category (Slopdar, Is My App Slop and others) is crowded and is not what Brand Lore does; Brand Lore tells you how you got here and where you are going, not whether you used an AI builder.

## Open questions

- [x] Does Taste Extract accept pages served from web.archive.org? Yes (verified 2026-10-30 on stripe.com 2024-06). Per-call price: not published; credits are deducted per call and refunded on failure.
- [ ] Monthly resolution or quarterly for the MVP? Monthly is 120 snapshots per brand; quarterly is 40 and may miss short-lived eras.
- [ ] Which 15 brands for the demo? They need long Wayback histories and at least three visible rebrands.
- [ ] Which features does the trend tagger track at launch? A fixed list is easier to backtest than an open vocabulary.
- [x] Name check: the product is Brand Lore (chosen 2026-10-31 over Eras, Strata and Patina; the CLI is `brandlore`).
