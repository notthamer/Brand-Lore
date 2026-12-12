# Stage 5 draft design (not approved)

## 1. Status and how to read

- **Draft, not approved.** It is the starting point for the Stage 5 plan, which still has to be written and approved in plan mode. Nothing here is a decision until DECISIONS.md records it.
- **Sources.** Two read-only research passes on 2026-11-01: (1) requirements and data on hand (SPEC.md, `docs/brand-history-contract.md` §9, `docs/experience-spec.md` §6.5, the lore, prior-art and overfit docs, DECISIONS, the code, `data/` for the four development brands); (2) prior art on forecasting styles and on backtesting forecasts honestly. A few numbers were measured read-only from the cache for this draft; each says so.
- **Precedence.** Where this draft differs from the contract §9 or experience spec §6.5, those win until the product owner changes them. §7 lists the conflicts.
- **Conventions.** `core/...` = `packages/core`. CLI `brandlore`. "Estimate" means not measured. Model prices are the published $4 / $20 per million input / output tokens for `claude-opus-5-5`.
- **Nothing in this draft ran a model or touched the archive.**

**Recommendation in one paragraph.** v0 predicts what the next era looks like, never when it comes. The forecast is the last era's tokens with heirlooms locked, a damped continuation of the brand's own direction on a few measured features, and a short list of trend tags adopted or dropped from curves cut at the cutoff. Claude chooses from a closed menu built from that evidence and writes no free values. The backtest scores token specs, never the mockup or the critic, against seven baselines. "No change" is the bar that matters: on all three brands eligible today, the hidden era is already close to the era before it.

---

## 2. What Stage 5 must deliver

### 2.1 Data (contract §9, in priority order)

| # | Field | Contents |
|---|---|---|
| 1 | `next` | `status: not_run \| done \| ineligible{reason} \| stale \| failed`, `basedOn{detectedAt, lastEraStart}`, `parentEraStart`, `predicted: true`, `generatedAt`, no date field, tokens in the era schema (so copy, Diff and export work unchanged) |
| 2 | `rounds[1..3]` | 1440×900 mockup, tokens, scores on a stated 0–1 scale (cohesion, recognisability, trend fit), `fixes[]`, `passed`; `finalRound`, `stopReason: passed \| max_rounds`; `mockup.copySource` (brand copy is quoted and labelled) |
| 3 | `rationale` | `kept[]` (track ids `t:{kind}:{slug}`, shared with `survival[].trackId`); `borrowed[]`, `ignored[]` (trend id, state, curve slice, n); `groundedIn[]{name, image, link}` |
| 4 | `backtest` | `eligible`, `reason`, `hiddenEraStart`, `cutoffMonth` ("trained on months up to …"), predicted tokens and mockup, distance per dimension to what shipped, `tasteVerify` beside it, the trend-only baseline per dimension, `win`, the global scoreboard file name |
| 5 | `trends` file | monthly share per feature across the watchlist, state, n watched, `nonDiscriminating` flag |

SPEC adds: inputs are all eras, trend curves and Taste Search; a separate critic sees only the screenshot and the parent eras; at most 3 rounds; the mockup imports the website's homepage template as a library so the two never drift.

### 2.2 What the web app shows (experience spec §6.5)

- **Forecast state.** The stage shows the final round's mockup with the bar "Predicted · template render, not the brand's page · generated {date}". The readout reads "NEXT · undated". Heirloom bars continue dashed into the Next slot. Token rows draw predicted values dashed.
- **Next tab, top to bottom.** Tokens (flagged predicted) · Kept (heirloom track ids) · Borrowed (sparkline, "n of N watched sites") · Ignored (fading trends) · Grounded in (thumbnails, links) · Takes (rounds 1–3 with scores and fixes) · How good is this?
- **How good is this?** With 3 or more eras: hidden era, distance per dimension, trend-only baseline, win or lose, and "n of 20 (target 14)". With fewer: "No backtest for this brand: 2 eras detected".
- **Backtest ghost.** A dashed span over the hidden era, and a "Backtest" viewer mode that onion-skins the mockup over the shipped first month.
- **Before Stage 5.** "Next · not predicted yet", no placeholder mockup.
- **Exports.** Anything under `next` carries the watermark and `"predicted": true`.

### 2.3 Rules that already bind Stage 5

1. Predicted values live only under `next`, with `predicted: true` and no date field (guard 9, `core/src/history/guards.ts:166-172`). Guard 9 tests top-level keys of `next` only, so `cutoffMonth` and `hiddenEraStart` must stay nested under `backtest`.
2. Prediction is a fourth register: dashed, labelled, watermark locked on.
3. No due dates, no "overdue". Rhythm is a description with its n, never a forecast.
4. Heirlooms replace "survived every era" as the DNA constraint. `dna.strict` is never drawn.
5. Cadence comes only from detected boundaries; hand labels never feed product numbers.
6. Never ask Claude what is current; show it evidence.
7. The held-out protocol applies to every new Stage 5 rule: motivation from at least two held-out brands; development-brand results are reported, never used to promote a rule; five brands are only ever scored.

---

## 3. The data it needs

### 3.1 What exists

| Need | On hand | Gap |
|---|---|---|
| Era tokens | `eras[].representative.tokens` (colors, type, shape, elevation, logo, style) | none |
| Style features | 53 numeric and boolean fields per month in `style.features`, 15 rule-based tags in `style.tags` (`core/src/extract/styleclass.ts`) | none for the 4 brands; `glass` needs the vision pass |
| Heirlooms | `survival[]` with `heirloom` and `headline` (`core/src/history/survival.ts`) | recompute as of a cutoff |
| Cadence | detected boundaries only | not used for timing in v0 |
| Distances | `distances()`, `keptForPair`, `chipsForPair` in `core/src/lib/compare.ts`, the code detection uses | tag, feature and combined distances |
| Mockup inputs | 1440×900 hero screenshots, `copy.json` headline series | template library, local render |
| Trend curves | nothing; a 4-site prototype is possible from the cache (§3.3) | watchlist, seed, `trends` file |
| Peer sets | nothing; no industry field anywhere | industry list, peer sets |
| Verify, Search | `BrandProvider` has `extract`, `restyle`, `styleStop`, `close` only (`core/src/providers/types.ts`); Taste credits exhausted after 10 runs | adapter methods, credits (deferred, §7.3) |
| Schema | `next` is `{status: "not_run"}` (`core/src/history/schema.ts`) | additive union |
| Critic eval | nothing | 20 mockups rated blind 1–5 by the product owner |
| Backtest brands | 3 eligible (below) | about 17 more with 3 or more detected eras |

Other domains in `data/` (dropbox, discord, github, gusto, medium, mi, ring, slack, tesla, wise, x, zoom, microsoft, nintendo.co.jp, geocities, docs.stripe.com, zeit.co, thamer.dev) hold plan, identity or brand-start files only. No snapshots, no eras.

### 3.2 Backtest brands today

Measured read-only for this draft from `brand-history.json`. "Pair score" is detect's `pairScore` on the two era representatives, with hero and logo set to unchanged.

| Brand | Eras | Hidden era | Cutoff | Hidden months | Previous era → hidden era | Pair score |
|---|---|---|---|---|---|---|
| stripe.com | 5 | 2026-04 (redesign, medium) | 2026-01 | 3 quarterly | primary ΔE 0.066, surface 0, text 0.042, cta 0.338, accent 0.402; face unchanged; tags +grain, +hairline-borders, +motion-rich, −big-type-hero | 0.242 |
| vercel.com | 4 | 2026-07 (redesign, medium) | 2026-04 | 2 | primary, surface, text, cta ΔE 0; accent 0.225; tags +whitespace, −big-type-hero, −hairline-borders | 0.079 |
| airbnb.com | 12 | 2025-07 (redesign, low) | 2025-04 | 6 | primary, text, accent ΔE 0; surface 0.024; tags +gradient, +illustrated, +whitespace, −photo-led | 0.075 |
| linear.app | 2 | ineligible | | | | |

What this says:
- **"No change" is close already.** Colour roles mostly did not move. The hidden eras are redesigns, not rebrands. A forecast that changes colours will lose to persistence on colour.
- **The signal is in tags, accent and features.** That is where a forecast can win or lose.
- **Type needs care.** Vercel's type reads as changed only because the face key moved from a hashed build name to `GeistSans`. Airbnb's reads Circular → Airbnb Cereal VF. Check both before trusting the type dimension.
- **Stripe's label says 2026-02; detection says 2026-04.** The cutoff 2026-01 is before both.
- **All three hidden eras are short and two are low or medium confidence.** SPEC wants "real rebrands"; these are what the detector gives.

### 3.3 Trend curve from the cache (prototype, 4 sites)

Recomputed read-only for this draft: the 26 quarterly months where all four brands have an ok extraction (2020-07 to 2026-10), tag counts per year. n is sites × months in that year.

| Year | n | gradient | mono-labels | hairline-borders | whitespace | big-type-hero | dark-mode | glow | photo-led | serif-revival, flat |
|---|---|---|---|---|---|---|---|---|---|---|
| 2020 | 8 | 7 | 0 | 0 | 5 | 4 | 2 | 4 | 5 | 0 |
| 2021 | 16 | 12 | 0 | 0 | 6 | 9 | 4 | 8 | 12 | 0 |
| 2022 | 16 | 14 | 1 | 3 | 4 | 9 | 4 | 8 | 11 | 0 |
| 2023 | 16 | 16 | 1 | 13 | 4 | 12 | 4 | 11 | 8 | 0 |
| 2024 | 16 | 15 | 7 | 13 | 4 | 7 | 4 | 11 | 10 | 0 |
| 2025 | 16 | 16 | 8 | 15 | 9 | 4 | 4 | 10 | 11 | 0 |
| 2026 | 16 | 14 | 8 | 11 | 11 | 4 | 4 | 9 | 6 | 0 |

Reading:
- gradient is non-discriminating (14–16 of 16 from 2022).
- mono-labels, hairline-borders and whitespace rise; big-type-hero fades after 2023.
- dark-mode at 4 of 16 every year is one site that is always dark. With 4 sites, each site is a quarter of the curve. These are not trends yet; they show the pipeline works.
- hairline-borders jumps from 3 to 13 in one year. Before relying on it, check that a renderer or extractor change did not cause it (the "pace layers" lesson: a rate can measure the extractor).
- All four sites are also backtest subjects, so each must be left out of its own curve.

### 3.4 What must be built first

1. **Watchlist.** A frozen list of about 30 sites with the date it was frozen. SPEC names Vercel, Linear and Stripe. The rest should come from a dated rule, not from today's taste. Proposal: sites featured on a design gallery's archived front page nearest 2019-01 and 2022-01, one per company, capped at 30. Held-out backtest brands are never on it. Galleries are a source of the list, not a site to extract: a gallery page's CSS measures the gallery.
2. **Watchlist snapshots.** The existing ingest and extract, run on each site.
   - SPEC asks for 36 months, monthly. That curve starts about 2023-11. It gives Airbnb's 2025-04 cutoff 17 months of curve and no older cutoff any curve.
   - **Proposal: seed quarterly over 10 years instead.** That is 40 renders per site against 36: almost the same archive load. It covers every cutoff from 2016, so a rolling-origin backtest is possible. Then monthly from now on. This departs from SPEC and needs the product owner's yes.
3. **Trend series per feature** (`data/trends/trends.json`, a file, not Postgres, for v0).
   - Features: the 15 existing deterministic tags. A fixed list, tagged by rules, not by Claude. No bento or dither tag in v0. Adding one is a new rule and goes through the held-out protocol.
   - Plus as-of medians of a few continuous features: `meanChroma`, `inkCoverage`, `surfaceLightness`, `radiusPx`, `headingWeight`.
   - Per feature and month: share, n measured, smoothed share, slope, state (`rising | peaking | fading | flat | too_few`), `nonDiscriminating`.
   - Built so it can be cut at any month and can leave any site out.
4. **Peer sets.** A hand-assigned industry per brand from a fixed list (developer tools, payments, consumer marketplace, enterprise software, media, e-commerce, consumer hardware, logistics, social), frozen with the watchlist. Peers come from the watchlist plus the backtest pool, the target always excluded.
5. **Held-out backtest brands.** About 24 candidates, so that about 17 or more end with 3 or more detected eras. The 15 non-development domains with brand-start labels (`eval/brand-start/labels.json`) are a natural start. This is the same ingest the detection held-out set needs, so one run serves both. The detection labels stay blind, as the overfit protocol requires.
6. **Homepage template library.** Tokens in, HTML out, no framework. Rendered locally by Playwright at 1440×900. No archive. It must exist before a single round can run.
7. **Additive schema.** `next` becomes a union over `status`, so an existing `{status: "not_run"}` still parses.

### 3.5 Cost and archive load (estimates)

Render time is 15–25 s per page through playback, one in flight (`docs/archive-pacing.md`); 22 s is used below.

| Item | Renders | Archive time | Money |
|---|---|---|---|
| Watchlist seed, 30 sites, quarterly 10 years | 1,200 | about 7.3 h | style pass at most $18 ($0.015 a month; reuse lowers it) |
| SPEC's seed, 30 sites, monthly 36 months (for comparison) | 1,080 | about 6.6 h | at most $16 |
| Watchlist upkeep | 30 a month | about 11 min a month | at most $0.45 a month |
| Gallery front pages for the watchlist rule | 2–4 raw fetches | seconds | none |
| Held-out candidates, 24 brands, quarterly up to 15 years | about 1,200 | about 7.3 h | style pass at most $18; detect's vision calls, to be measured on the first brand |
| Taste timelines for the provider comparison, 20 brands (deferred) | none new | about 17 h of Taste time (3.5 min a month, about 300 changed months) | about $100 (2 credits a month at $0.165) |

Archive jobs never run beside another archive job, even with another data directory: the throttle is per IP and `data/.lock` is per directory. Both archive tasks queue behind the job running now.

---

## 4. The prediction approach for v0

### 4.1 Recommended: persistence, heirlooms, direction, as-of trends, model as chooser

Everything is computed as of the cutoff month (the last month of the parent era in a backtest, the newest month in the product).

1. **Start from persistence.** Copy the parent era's representative tokens.
2. **Lock heirlooms** (§4.4).
3. **Continue the brand's direction** on the 5 continuous features, from era representatives only.
   - With 3 or more eras, and the last two steps of the same sign: next = last + φ × mean of the last two steps, φ = 0.5 (damped).
   - Otherwise no step.
   - Cap: never larger than the brand's largest past step.
   - Damped smoothing was the strongest method on short trajectories in the fashion forecasting work (Fashion Forward, ICCV 2017).
4. **Build the trend candidates** from the as-of `trends` file, target left out.
   - Borrow candidates: rising tags the brand lacks.
   - Drop candidates: fading tags the brand has.
   - Never a candidate: non-discriminating, too-few, or in conflict with an heirloom. The conflict table is pre-registered: dark-mode against a light surface heirloom, serif-revival against a heading-face heirloom.
5. **Build the closed menu** for each non-heirloom choice:
   - accent and cta: keep; the brand's own past shades from `survival[]`; a peer-analogue shade.
   - heading classification: keep; one other class from the existing list.
   - radius: keep, or the direction step.
   - each candidate tag: adopt or not, with a probability.
6. **Choose.** Two arms, both kept:
   - **No-model arm.** Rules pick: adopt the one rising candidate with the steepest slope, drop fading tags present, keep everything else. Tag probabilities: 0.9 for present tags and 0.1 for absent ones, moved 0.3 of the way toward the as-of share when the tag is rising or fading. This arm has no model leakage and is the fallback.
   - **Model arm.** Claude gets the masked history, the menu, the as-of curve slices and the k = 5 peer analogues. It returns one menu option per slot, a probability per candidate tag, and the ids that justify each choice. A validator rejects anything off the menu.
   - **Ship rule (pre-registered).** The product shows the model arm only if it beats the no-model arm on the held-out backtest. Otherwise it shows the no-model forecast and says so.
7. **Render and critique** (product and backtest, §4.3). The critic may only move choices within the same menu. At most 3 rounds.
8. **Ground.** `groundedIn[]` lists the k = 5 nearest peers with their own archived hero thumbnails and archive links. This is SPEC's open-source search: "nearest brands from my own watchlist snapshots". Taste Search is a later swap.

**Eligibility (proposal).** Predict with 2 or more detected eras, since an heirloom needs two. Backtest with 3 or more. Linear is predicted with no backtest card. A single-era brand gets `ineligible{reason: "one era"}`.

### 4.2 Alternatives considered

| Approach | Why it loses for v0 | Where it stays |
|---|---|---|
| Claude proposes freely from history and curves (SPEC as written) | Free values drift to the LLM default look (minimal whitespace, standard sans: Shin et al.). Shown rationales often do not match the output (over 25% in Design Theater). Model leakage cannot be audited. | A backtest baseline ("history, no trend evidence") and a later experiment with free accent values |
| Per-feature adoption probabilities from curve level and slope plus the brand's past adoption lag | Lag needs past eras measured against as-of curves; most brands have 2–4 eras, so the lag is noise | Inside the menu's tag probabilities, without a per-brand lag |
| Nearest-peer analogues carry the forecast | Catalogue of about 22 brands is too small; averaging 5 analogues beats 1, but errors stay high (Goodwin et al.) | A baseline and a menu source |
| Learned sequence model (VAE, ARIMA, neural) | 2–12 eras per brand. ARIMA and neural nets lost to smoothing even with far more data | Not viable |
| Generate the mockup and score the picture | Similarity seen after the fact is not a forecast (Burnap, Hauser); critics favour familiar outputs (Wataoka et al.) | The mockup is presentation only |
| Taste Search as the grounding | Returns today's curated brands, possibly the target itself: a backtest leak. Credits exhausted | Product only, later, behind a flag |

### 4.3 What the model may and may not choose

| May | May not |
|---|---|
| Pick one menu option per non-heirloom slot | Change, drop or re-role an heirloom |
| Give a probability per candidate tag | Cite a trend id that is not in the as-of `trends` file, or borrow a fading, non-discriminating or too-few tag |
| Pick which candidate tags to adopt or drop | Write a hex, face or radius that is not on the menu |
| Order the peer analogues it relied on | Write brand copy: mockup copy is the newest `copy.json` headline at or before the cutoff, quoted, with `copySource` |
| Fill rationale templates with ids (kept, borrowed, ignored, peers) | Write a date, a timing, "due", "overdue" or "next year" |
| As critic: score the screenshot against the parent eras and return fixes as menu moves | See the domain, brand name, logo text or headline copy in a backtest |
| | As critic: see the shipped era, or act as the backtest metric |

The rendered mockup is extracted again with our own extractor, locally, and compared with the proposed tokens. A round whose rendered tokens differ (a role over ΔE 0.05, another face) fails as template drift. This checks the picture against the spec instead of trusting the rationale.

### 4.4 Heirlooms as constraints (kept)

- `kept[]` = every `survival[]` track with `heirloom: true` as of the parent era: it reaches the parent era and spans 2 or more eras. The value kept is the track's shade in the parent era.
- Kept values are copied into the predicted tokens at their role. The validator fails the run if any changes. They are never menu slots.
- Examples as of today: Stripe `t:colour:brand-6772e5` (headline), `t:colour:surface-ffffff`, `t:colour:text-0a2540`, `t:face:heading-sohne`; Airbnb `t:colour:brand-ff5a5f` (9 of 12 eras); Linear `#5E6AD2` (2 of 2); Vercel neutrals and Geist only.
- In a backtest, survival is recomputed on the eras before the cutoff. An heirloom that only became one in the hidden era must not be kept.
- Known limit: Stripe's chain drifted #6772E5 → #635BFF → #533AFD, and the hidden era moved primary by ΔE 0.066. "Kept exactly" loses a little there. Letting an heirloom's shade drift inside the chain radius (ΔE 0.08) is an open question, not v0.

### 4.5 Keeping predicted content apart

- The forecast is cached in `data/<host>/predict/next.json` and backtests in `data/<host>/predict/backtest/<hiddenEraStart>.json`. `brand-history.json` takes them through the same pure assembler.
- `next` stays `{status: "not_run"}` in the history file until a round with a mockup exists. A forecast without a mockup is never shown.
- `next` carries `predicted: true`. Its only dated metadata are `generatedAt` and `basedOn.detectedAt`. `cutoffMonth` and `hiddenEraStart` live under `backtest`. The guard 9 test is extended with a planted nested-predicted case.
- No predicted value may appear in `months[]`, `eras[]`, `survival[]` or `cadence`. Guard 9 already checks this; a planted-failure test pins it for each new field.
- The `trends` file is evidence, not prediction. It lives outside `brand-history.json`, and only `borrowed[]` and `ignored[]` slices are copied in.

---

## 5. The backtest

### 5.1 Time cutoff and hidden era

- **Question asked:** given that a new era starts, what does it look like? The timing is known from hindsight and is not scored. This fits "no due dates".
- **Hidden era:** for the scoreboard, the newest detected era. A rolling origin (hide each era from the third onward) is reported per brand as a secondary result, never pooled across eras, because eras within a brand are correlated.
- **Cutoff:** the last series month of the parent era. Every input is cut there: the brand's months, survival, representatives, trends, peers, copy.
- **Eras before the cutoff:** taken from the full detection run, truncated. They are not re-detected on the cut series (that would cost new vision calls). The leak is small: the parent era's boundary was confirmed from months inside the parent era. Stated in the pre-registration.
- **Target:** the hidden era's representative over its readable months. The first month is reported too, and drives the ghost view.

### 5.2 Leakage guards

| Leak | Guard |
|---|---|
| Brand history after the cutoff | Inputs are built by one as-of function; a test plants a future month and expects it to be ignored |
| Target inside its own trend curve | Leave-one-out: the target never counts toward the curve or peers used for itself (Stripe, Linear and Vercel are on the watchlist) |
| Trendsetters chosen with hindsight | Watchlist frozen now by a dated rule, hashed, never edited after the first held-out run |
| Peers' futures | Only peer months at or before the cutoff; an analogue's "next era" must start before the cutoff |
| Taste Search returns today's galleries | Off in backtests |
| Claude knows the real redesign | Mask domain, name, logo text, headline copy and brand face names (classification, weight and metrics instead). Run a probe: ask the same model to name the brand from the masked input; a brand it names is reported as identifiable. Report results split by whether the hidden era started before or after the model's knowledge cutoff (`claude-opus-5-5` reports June 2026; its release date is the strict bound). Today only Vercel 2026-07 falls after it. The no-model arm is the leak-free reference. |
| "Ignore what you know" instructions | Not used as a guard: they close only about half of the gap to true ignorance (Simulated Ignorance Fails, IJCAI 2026) |
| Critic sees the answer | The critic gets the mockup and the parent eras only |
| Tuning on the test | All parameters frozen before the held-out run. Development brands are reported, never used to tune. Five held-out brands are sealed: their Stage 5 outputs are not opened before the scored run. |
| Choosing brands that rebranded | Unavoidable for "hide the newest era". Stated, and the rolling origin is reported beside it |

### 5.3 Baselines it must beat

Every baseline copies persistence wherever it has no opinion. All are scored with the same metrics.

| # | Baseline | Definition | Why |
|---|---|---|---|
| 1 | No change | Parent era's tokens and tags, unchanged | The primary bar; persistence wins often on short histories |
| 2 | Drift only | 1 plus the direction step on the 5 features | Does the trend evidence add anything? |
| 3 | Trend-follow (SPEC's trend-only, proposed reading) | 1 plus every rising tag adopted, every fading tag dropped, features moved to the watchlist's as-of median; no heirloom or conflict check | SPEC's target: brand-aware selection against blind trend-following |
| 4 | Population average | Watchlist as-of median features and modal tags | Catches convergence (layouts converged by over 30% since 2007: Goree et al.) |
| 5 | Nearest peer, k = 1 and k = 5 | Same-industry peers whose pre-change era was nearest the parent era; apply their mean change | Reference-class check |
| 6 | Generic LLM default | Claude with only the cutoff month and the menu shape: "a modern homepage in YYYY-MM" | Catches the LLM default look |
| 7 | Claude with history, no trends | Model arm without curve slices | Tests the trend engine |

Two controls, not baselines: a permutation null (another brand's real next era from the same period) to calibrate the distance, and the masked-against-unmasked probe.

A brand-blind trend-only (colours from the population too) is too easy to beat on colour. If the product owner prefers that reading, it is added as baseline 3b, and baseline 1 stays required.

### 5.4 Metrics per dimension

| Dimension | Measure | Code |
|---|---|---|
| Colour roles | ΔE_OK per role (primary, cta, accent, surface, text) | `lib/compare.ts` `distances()` |
| Type | detect's type component; heading classification match | `detect/score.ts` |
| Shape, texture | detect's shape and texture components; radius px absolute error | `detect/score.ts` |
| Tags | Brier score over the 15 tags (probabilities clipped to 0.05–0.95); log score; Jaccard on the adopted set | new |
| Continuous features | absolute error per feature on a fixed scale (shares as is, radius / 32 px, weight / 900), as skill against persistence (MASE-style) | new |
| Combined | 0.5 × token distance (`pairScore` without hero and logo, weights renormalised) + 0.25 × tag Brier + 0.25 × mean feature error | new |
| Taste Verify | on-brand score, reported beside, never in `win`; `null` with a reason until credits exist | provider, later |
| Critic | never a backtest metric | |

Hero and logo are not predicted, so they are not scored.

### 5.5 Win rule and scoreboard

- **Win, per brand:** combined distance of the shipped arm < baseline's combined distance − 0.01 (tie margin). A tie is not a win, and ties are dropped from the sign test.
- **SPEC target:** win against baseline 3 on at least 14 of 20. Wins against baseline 1 are reported beside it as a second required gate. Beating trend-follow while losing to "no change" means the forecast adds nothing.
- **Small samples.** By sign test, 14 of 20 gives one-sided p ≈ 0.058, which misses 5%; 15 of 20 gives p ≈ 0.021; 13 of 18 gives p ≈ 0.048. The pre-registration must say whether 14 is a product target or a claim of skill.
- **Which brands count:** held-out brands only. The three development brands are reported in their own row.
- **What is scored:** the final-round tokens, which are what the product shows. Round 1 and the distance the loop moved the tokens are reported beside. Runs before the critic exists are labelled "forecast without critique" and are development only.
- **Scoreboard file:** `data/eval/backtest.brandlore.json`, with per-brand rows, per-dimension distances, every baseline, the probe result and cost. `backtest.<provider>.json` later for Taste.

### 5.6 Critic check (SPEC: agrees with the owner at least 70%)

- 20 mockups, rated 1–5 by the product owner before seeing any critic score.
- Agreement = pairwise concordance: over all pairs with different human ratings, the share the critic orders the same way by its mean score. Ties excluded. Rank-based, so the 0–1 and 1–5 scales do not need mapping.
- The disagreements are written up, as SPEC asks.
- Literature: LLM UI critiques score far below human critiques (0.48 against 0.75 in UICrit) and agreement between people is only fair (κ ≈ 0.3). Expect to miss 70%.

### 5.7 Pre-registration items (fix before any run)

1. Watchlist: the rule, the list, its hash, the freeze date; the industry list and the assignments.
2. Seed: quarterly over 10 years (or SPEC's monthly 36 months).
3. Feature list: the 15 tags and the 5 continuous features. Glass counts only where the vision pass ran.
4. Trend states: smoothing (4-quarter mean), slope (least squares over the last 4 quarters), thresholds for rising, peaking and fading, `nonDiscriminating` (share at or above 0.9 or at or below 0.05 across the window), and the minimum n (10 sites measured in the month, else `too_few`).
5. Direction: features, φ = 0.5, the same-sign rule, the cap.
6. Menu construction, the heirloom conflict table, and the no-model arm's rules and tag probabilities (0.9 / 0.1, weight 0.3).
7. Model arm: model id, effort, prompt hashes for proposer and critic, output schema, validator, masking list, probe wording and the identifiable rule.
8. Critic: score scale wording, the pass threshold (proposal: all three scores at or above 0.7), menu-only fixes, the template-drift tolerance.
9. Backtest: target (representative), cutoff rule, eras taken truncated rather than re-detected, rolling origin as secondary.
10. Metrics: the combined weights, the scales, the tie margin 0.01, Brier clipping.
11. Win and gates: baseline 3 reading, baseline 1 as a second gate, 14 or 15 of 20, ties dropped.
12. Brand sets: development (4), held-out (list), sealed (5), the ship rule for the model arm.
13. Budget: `--max-usd` per run, exit 3 when hit.
14. Taste: off for the v0 scoreboard; `tasteVerify: null` with a reason.

---

## 6. Tasks split into sessions

One session and one commit each. Pure logic gets unit tests. Each task is verified by reading its real output for one brand before the next starts.

| Task | What | Network | Model cost (estimate) | Can run now, beside the archive job | Checkpoint |
|---|---|---|---|---|---|
| S5-0 Pre-registration | §5.7 written to DECISIONS and `eval/stage5/prereg.json`; watchlist rule; candidate held-out list; industry list | none | $0 | yes (docs only) | Product owner approves; the open questions in §7.2 answered |
| S5-1 Trends from the cache | `core/src/trends/`: as-of cut, leave-one-out, smoothing, states, `nonDiscriminating`; `brandlore trends --from-cache` on the 4 brands | none | $0 | yes | gradient flagged non-discriminating; dark-mode `too_few`; a planted future month ignored |
| S5-2 Forecast without the model | `core/src/predict/`: persistence, heirlooms, direction, candidates, menu, validator, no-model arm; additive schema; `predict/next.json` | none | $0 | yes | Read Stripe's forecast: heirlooms intact, one tag move at most, every id resolves |
| S5-3 Backtest harness without the model | `core/src/backtest/`: as-of inputs, baselines 1–5, metrics, win, scoreboard | none | $0 | yes | Development rows for Stripe, Vercel, Airbnb, reported and not tuned |
| S5-4 Watchlist seed | Gallery fetch for the rule; ingest and extract the frozen watchlist, quarterly over 10 years | archive, paced, lock | style pass at most $18 | no: queue after the running archive job | `trends.json` from the real watchlist, read month by month for 3 tags |
| S5-5 Held-out brands | Ingest, extract and detect about 24 candidates; detection labels stay blind | archive, paced, lock | style pass at most $18; detect calls measured on the first brand | no: queue after S5-4 or before it | At least 17 brands with 3 or more eras; sealed five picked by seed |
| S5-6 Template library and local render | `packages/template`: tokens → HTML; Playwright render 1440×900; copy quoted from `copy.json`; re-extraction check | none | $0 | yes | Mockups of the 4 brands' current real tokens, viewed by the owner: is each brand recognisable from its own tokens? |
| S5-7 Model arm and probe | Proposer prompt, structured output, validator, masking, probe; baselines 6–7 | model only | about $0.16 a proposer call; about $0.03 a probe; under $3 for the development brands | yes | Stripe's rationale read; probe results for the 4 brands |
| S5-8 Critic loop and critic eval | Rounds 1–3, menu-only fixes, pass threshold, `rounds[]`; 20 mockups rated blind | model, local render | about $0.07 a critic call, at most about $0.70 a brand; about $2 for the eval set | after S5-6 and S5-7 | Concordance against the owner's ratings, disagreements written up |
| S5-9 Held-out backtest | All arms and baselines on the held-out brands, once; sealed five scored | model | about $0.5 a hidden era without the loop; about $1.2 with it; $25–40 for 20 brands (newest era plus rolling origin); capped | after all above | Scoreboard written to DECISIONS as it came out |
| S5-10 Taste (deferred) | Verify and Search in the adapter, provider comparison | Taste | about $100+, about 17 h | needs credits | Provider table as SPEC asks |

Notes:
- **What can start in parallel today.** S5-0, S5-1, S5-2, S5-3 and S5-6 need no archive. S5-7 needs only the model. They can run beside the archive job.
- **Avoiding the other job's files.** That job is editing `core/src/cli.ts`, `ingest/cdx.ts`, `util/pace.ts`, `test/heldout-guard.test.ts` and `core/src/brandstart/`. Stage 5 code goes in new folders (`trends/`, `predict/`, `backtest/`, `packages/template`). Wire the CLI last, after that job's `cli.ts` change lands, or work in a worktree.
- **Held-out guard.** The held-out guard must also scan the Stage 5 folders: no host, brand name or label string from `eval/labels/` in the code. Coordinate the test file change with the other job.
- **Per-call costs** assume about 15k input and 5k output tokens for the proposer, and about 8k input (one mockup at about 1.7k image tokens, three parent plates) and 2k output for the critic. Measure them on the first brand and log them in `ledger.json`.

---

## 7. Risks, open questions, cuts

### 7.1 Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| "No change" wins on most brands; the forecast adds nothing | High (§3.2) | Persistence is a named gate. The card says so plainly. The product still shows heirlooms and rising trends as evidence. |
| Watchlist too thin; one site moves a curve | High at 4 sites | 30 sites, minimum n 10, `too_few` state |
| Tags measure the extractor, not the web | Medium | One core version for the whole seed; renderer revision recorded; a share that jumps on most sites in one month is flagged suspect |
| Claude already knows the redesign | High for Stripe and Airbnb | Masking, probe, split by knowledge cutoff, the no-model arm as reference |
| Critic pulls toward familiar, generic output | Medium | Menu-only fixes, round-1 and movement reported, never a metric |
| Template makes every brand look alike | Medium | S5-6 checkpoint on real tokens before any prediction is shown |
| 20 brands too few for a claim | High | Sign-test numbers stated; the per-brand table published as is |
| Hidden eras are short and low confidence | High | Representative target, confidence shown beside each row |
| Archive time and lock contention | Medium | About 15 h queued behind the running job; the same command resumes |
| Stage 5 needs a lot built before one prediction | High | Tasks ordered so data and scoring work without the model or the template |

### 7.2 Open questions for the product owner

1. **DNA.** SPEC says Claude identifies what "survived every era". Heirlooms are computed and are the constraint. Confirm.
2. **Trend-only.** Use the trend-follow reading (baseline 3) and add "no change" as a second required gate?
3. **Target.** 14 of 20, or 15 of 20 so the claim is significant? Held-out brands only on the scoreboard?
4. **Seed.** Quarterly over 10 years instead of monthly over 36 months?
5. **Watchlist.** The dated gallery rule, or a named list now? Galleries in v0 only as a source of the list?
6. **Eligibility.** Predict with 2 eras (Linear yes, no backtest card) and mark one-era brands ineligible?
7. **Taste.** Buy credits for Verify, Search and the provider comparison (about $100+), or defer all three?
8. **Template.** A shared `packages/template` rendered by the core to a PNG. This amends "the core never renders UI": the PNG is a data artifact. Confirm.
9. **Model role.** Closed menu only in v0? Should a model arm that loses still write the rationale wording?
10. **Heirloom drift.** Kept exactly, or allowed to drift inside the chain radius?
11. **"Overdue".** Keep it banned (experience spec, lore) despite product-direction §2 Q6?
12. **Development rows.** Show development-brand backtests in the card, marked as development?
13. **Storage.** A `trends` file for v0, Postgres later?

### 7.3 Cut from v0

- Taste Search and Taste Verify. `groundedIn` comes from watchlist peers; `tasteVerify` is `null` with a reason.
- The provider comparison run.
- Galleries as extracted sites; the lead-lag test of "trendsetters move first"; the looks-like-year check.
- New tags (bento, dither) and colour-trend series.
- A scheduled monthly job. Run upkeep by hand monthly.
- Free values from the model, heirloom drift, logo and hero prediction, a name for the next era.
- Timing of any kind.
- Re-detection on the cut series; a rolling origin for the curve arms before the seed starts.
- Postgres.
