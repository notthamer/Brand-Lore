# Lore and triggers: what we can conclude, why each era changed, and how to tell the story

Written 2026-10-31 for the product owner. It builds on `SPEC.md` (Stage 4 Explain), `docs/product-direction.md` (the screens) and `docs/engineering-audit.md` (#1 brand-history.json, #2 event candidates, #7 survival spans).

Every number below comes from read-only tests on the cached data for stripe.com, linear.app, vercel.com and airbnb.com, run on 2026-10-31, plus a few web searches and archive index queries. Three lenses (conclusions, triggers, lore) proposed 39 ideas, tested them, and a critic then tried to break them. No repository file was changed and the eras CLI was not run. When a test overturned an idea, this doc says so.

## 1. Summary

### What the lore layer is

The lore layer is the brand's story, told only from things we can point at: a quoted headline with its capture link, a colour that survived three redesigns, a dated blog post. It lives in `brand-history.json` beside the eras and has three parts:

- **Facts.** Every quote, value and date we found, each with its source and capture link.
- **Triggers.** For each era boundary, the dated event cited as the why, or a plain "no event found".
- **Story views.** Chapters, heirlooms, relics, echoes, the cast, the voice of each age and interludes, all computed from the facts.

No sentence on screen is free text. Each one is a quote or a fixed template filled from fields. The model's only jobs are to pick candidate ids and to pick an era name from a fixed list.

### The main lesson from testing

**The homepage tells us what changed, almost never why.** We tested a rule that grades a homepage announcement near a boundary as a "coincident event". It fired on 44 of 92 quiet windows that had no boundary, and on 8 of 19 real ones. So as a cause, homepage copy is noise.

**The dated evidence is elsewhere:**
- the archive's first captures of the brand's own blog, newsroom and changelog posts;
- bisection of the switch to the day;
- Hacker News dates;
- a few dated press pieces.

**Stated causes are rare.** Only one of 19 boundaries has a cause the brand or its agency stated: Airbnb's Bélo in July 2014. "No event found" will therefore be the most common why, and the card has to make it look deliberate, not broken.

### The five things to build first

| # | Build | Why it comes first | Effort (estimate) |
| --- | --- | --- | --- |
| 1 | One candidate table and a templated cite-or-none why, with grades and receipts | It is the spec's hard rule, and it keeps "no event found" and "the archive is silent" as two separate outcomes | 1 to 2 days |
| 2 | Bisection of each boundary to the day | It turns a three-month window into a one-day switch with 5 to 7 archive fetches, which settles what came before and what came after | About a day |
| 3 | Newsroom ledger plus Hacker News dates | The only source that beat the null test: 5 of 14 boundary windows against 2 of 34 quiet ones | 1 to 2 days |
| 4 | Monthly headline and title series, with a fix for headlines that only grew a suffix | It gives verbatim chapter titles, the callbacks and the words-before-pixels findings, all from cached pages | Hours to a day |
| 5 | Survival spans and the prologue | They fix DNA (today Airbnb's DNA says white), and give heirlooms and a chapter 0 | Hours to a day |

## 2. Conclusions we can already draw

### 2.1 Scoreboard

| # | Conclusion | After testing | Strongest example |
| --- | --- | --- | --- |
| 1 | A redesign ships as a package: hero and words move far more often than colour | Held, with a caveat on markup | Stripe 2016-10 |
| 2 | Words and looks keep separate clocks, and each brand has its own habit | Held for Stripe, Linear and Vercel; weak for Airbnb | Stripe "Financial" 2022-11, no visual change |
| 3 | Old lines come back | Held for headlines, failed for colour | Stripe's "Payments infrastructure for the internet" |
| 4 | Brands time redesigns to their own conferences | Refuted | 5 of 25 boundaries against 4.27 expected at random |
| 5 | Brands rarely say why they redesigned | Held | 1 of 19 boundaries |
| 6 | The switch can be dated to the day | Held on 3 of 3 tried | Bélo, 16 to 17 Jul 2014 |
| 7 | A brand colour survives redesigns | Held for Airbnb and Stripe | Rausch since 2014-10 |
| 8 | Typefaces are replaced, not revived | Held on four brands | Whitney, Camphor |
| 9 | The homepage keeps a ledger of its own scale claims | Held for Vercel and Airbnb, weak for Stripe | Vercel requests per week |
| 10 | Every brand colour change raised button contrast | Refuted as stated; holds for Stripe since 2012-10 and Airbnb since 2014-10 | Stripe 3.62 to 6.19 |
| 11 | Who adopted a style first | Held as watchlist facts | Variable fonts |
| 12 | Vocabulary waves ("agent", "AI") | Held as dated firsts, not as an industry claim | Stripe and Linear, same capture |
| 13 | Each brand has a rebrand rhythm | Description only, not a predictor | Linear 22, 20, 20 months (labels) |
| 14 | The logos a brand shows tell its audience story | Partly: Stripe and Vercel only | Facebook, then Meta, on Vercel's wall |
| 15 | Pace layers: how fast each token class turns over | Failed: the rates measure the extractor | Linear's primary as its fastest layer |
| 16 | Brands converge over time | Failed | Index flat, 0.61 to 0.69 |
| 17 | Page weight as design debt | Failed: CSS bytes measure the stack | Linear 2 KB a year under styled-components |

### 2.2 A redesign is mostly a words and hero event

Across the 19 detected boundaries, this is how often each part changed:

| Part | Hero | Copy category | Motion | Texture | Accent | Shape | Logo | CTA | Type | Primary | Surface |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Boundaries where it changed | 19 | 17 | 15 | 12 | 11 | 10 | 6 | 6 | 5 | 5 | 2 |

The headline changed at 11 of 24 boundary-month transitions, against 16 of 287 other month pairs: about 8 times its base rate. The customer wall changed at 11 of 24 against 15 of 287. The sales door ("Contact sales", "Talk to sales") changed twice, both times at a boundary, and never elsewhere.

**Stripe 2016-10, the clearest package:**
- new headline "The new standard in online payments";
- a new logo wall: Saks, Instacart, Lyft, Asana, Kickstarter, Pinterest, Shopify, OpenTable, Slack;
- the first "Contact sales";
- CSS falling from 299 KB to 55 KB.

**Stripe 2026-02:** OpenAI, NVIDIA, Ford, Coinbase, Anthropic, Cursor and Vercel join the wall, and the Next.js fingerprint appears for the first time.

**The sales door:**
- Linear's "Talk to sales" first appears 2024-06, a labelled redesign month.
- Vercel's "Talk to Sales" shows 2024-10 and 2025-01, is absent 2025-04 to 2026-04, and is back in 2026-07, its redesign month.

**Caveats:**
- The headline count must be recomputed once headlines that only grew are folded together. Stripe's 2026-02 "change" is the subhead appended to the same H1, "Financial infrastructure to grow your revenue". The same artefact is already in `eras.json` repositionings at 2026-04.
- Markup changes by construction when a site is rebuilt. At 2020-07 Stripe's alt text went from `lyft` to `Lyft logo`, which looks like Lyft left. It did not: "Lyft logo" runs to 2023-09 and "Slack logo" to 2026-01. So the "shipped together" strip needs name normalisation and must print the base rate beside each row.
- "Copy category" comes from a model read that varies between calls.

### 2.3 Words and looks keep separate clocks

Each brand has its own habit:

| Brand | Habit | Evidence |
| --- | --- | --- |
| Linear | Words move with the look | All 3 headline changes fall on labelled redesign months (2022-10, 2024-06, 2026-02), none elsewhere. "The issue tracking tool you'll enjoy using" held from 2019-04 to 2022-09, through the 2020-12 redesign. |
| Vercel | Words move on their own | Its labels say "Headline copy changes four times over the same visual". The title tag said "The Frontend Cloud" in 2024-01, a quarter before the H1 did (2024-04). |
| Stripe | Words move on their own, then the title tag catches up | "Payments" became "Financial" on 2022-11-15 with no visual change (labelled not a rebrand), and the title tag followed in 2023-12. "Financial infrastructure to grow your revenue" is seen on 2024-04-15, gone on 2024-05-15 and back on 2024-06-15, the month the title tag also switched. |
| Airbnb | Campaign headlines drown the signal | "Help house 100,000 refugees fleeing Ukraine" (2022-04 to 2022-10) and "Popular homes in Los Angeles" (2025-10) read as repositionings. |

The rule that flags a headline change (word overlap under 0.5) misses "Payments" to "Financial", so the series needs exact strings as well.

**What the card may say:** "first said", "seen, gone, seen". It may not say "planned" or "A/B test" unless extra captures confirm it.

### 2.4 Old lines come back

Stripe's "Payments infrastructure for the internet" is the cleanest callback in the set:
- It was the H1 from 2016-04 to 2016-09.
- The 2016-10 redesign replaced it with "The new standard in online payments".
- It returned as the H1 of the 2020-07 redesign and held until 2022-10, about four years after it left.

Colour callbacks failed. At a colour distance of ΔE ≤ 0.08, Airbnb's 2012 magenta `#D30E74` chains to its 2026 `#DA1249` (ΔE 0.066) and reads as a 13-year callback. The hues differ: about 359° against about 16°, computed for this doc. So colour echoes need a hue guard.

### 2.5 Brands do not time redesigns to their own stage

We counted the boundaries that fall within one step of an event the brand itself held (a conference, release or keynote). The baseline is random months in the same series.

| Brand | Boundaries near an owned event | Expected at random |
| --- | --- | --- |
| Stripe | 0 of 5 | 1.28 |
| Vercel | 2 of 3 | 1.60 |
| Linear | 1 of 5 | 0.68 |
| Airbnb | 2 of 12 | 0.71 |
| All | 5 of 25 | 4.27 |

The idea that brands time their redesigns to their own conferences is not supported. Vercel's labels mark its 2022-10 and 2024-10 Next.js Conf takeovers as not rebrands.

### 2.6 Brands rarely say why

There is one clear brand-stated cause in 19 windows: Airbnb 2014-10.

**Announcements are everywhere, so presence means nothing.** The share of months whose homepage carries any announcement candidate:

| Brand | Share of months |
| --- | --- |
| Stripe | 0.96 |
| Linear | 0.82 |
| Vercel | 1.00 |
| Airbnb | 0.29 |

**The homepage "coincident" rule failed the null test.** On real boundary windows it fired 8 of 19 times. On quiet windows, shifted into stretches with no boundary, it fired at about the same rate:

| Brand | Quiet windows where it fired |
| --- | --- |
| Stripe | 18 of 41 |
| Linear | 16 of 23 |
| Vercel | 10 of 14 |
| Airbnb | 0 of 14 |
| All four | 44 of 92 |

**No homepage candidate reached grade A (0 of 19)**, because none of them names a design change.

### 2.7 The switch can be dated to the day

The archive keeps daily captures inside most windows. Bisecting them, by fetching the middle capture and testing which side it is on, found the switch in a handful of fetches:

| Boundary | Last old capture | First new capture | Fetches | Agrees with |
| --- | --- | --- | --- | --- |
| Airbnb 2014-10 | 20140716082709 | 20140717004925 | 6 | Dezeen article dated 16 Jul 2014; blog post `belong-anywhere` first captured 20140717 |
| Stripe 2016-10 | 20160920000223 | 20160921080212 | 5 | Hacker News "New stripe.com website", 2016-09-20 21:11 UTC |
| Vercel 2023-10 | 20231013015657 | 20231014015247 | 7 | Geist font repo created 2023-10-16; `vercel.com/font` first captured 2023-10-27; Next.js Conf on 26 Oct |

These dates answer **when**, not **why**. That split is the most important design rule in section 3.

### 2.8 What survives

| Brand | What survived | Span | Detail |
| --- | --- | --- | --- |
| Airbnb | Rausch | Since 2014-10, 9 of 12 eras | `#FF5A5F` to `#FF385C` at ΔE 0.048. Per month, 2026-04 `#E00B41` (0.081) and 2026-07 `#DA1249` (0.090) fall just outside 0.08, so the span needs era-level chaining or a wider family. |
| Stripe | Blurple | Since 2016-10, 3 of 5 eras | `#6772E5`, `#635BFF`, `#533AFD`. The hue held at about 276 to 278° while chroma climbed 0.172, 0.235, 0.268 (computed for this doc). End to end it drifts 0.125, so show the shades, not one hex. |
| Stripe | The word "payment" | 46 of 60 headline snapshots, all 5 eras | |
| Vercel | Only neutrals (`#000000`, `#171717`) | | A neutral may headline only when no chromatic chain exists. |
| Linear | No colour heirloom | | Its indigo shades sit 0.099 apart. |

Today's `dna` field in `eras.json` says `#FFFFFF` for Airbnb, which is why survival spans are in the first five.

### 2.9 Typefaces are replaced, not revived

**Stripe went Helvetica Neue, then Whitney, then Camphor, then Söhne:**

| Face | Span |
| --- | --- |
| Helvetica Neue | Until 2013-07 |
| Whitney | 2013-10 to 2016-07 |
| Camphor | 2016-10 to 2020-04 |
| Söhne | 2020-07 to today |

None of the retired faces came back.

**Face changes sit near boundaries.** 5 of 8 changes of a self-hosted, non-mono face fall within one step of a boundary.

**Two lore facts the file names reveal:**
- Airbnb served `airbnb_cereal-*` font files from 2018-07 under the family name "Circular". The CSS name changed only in 2024-07, which matches the label "Cereal since 2018". The face changed in 2018 and the name in 2024.
- Linear's "Linear" face (2022-10 to 2025-01) is Inter under another name: the files are `inter-var-subset-latin-opsz-sep27.woff2` and `inter-var-4-latin.woff2`. It is not a new face and not a callback.

### 2.10 The scale ledger: the numbers the homepage told

| Brand | Series, as the homepage said it |
| --- | --- |
| Vercel | Requests per week: 3.1B (2020-04), 10B+ (2021-04), 17B+ (2021-10), 24B+ (2022-01), 29B+ (2022-10), 33B+ (2023-01), up to 41B+, last shown 2023-07. The counter is gone at the 2023-10 redesign. |
| Airbnb | Cities: 19,732 (2012-04), 26,346 (2012-07), 30,790 (2012-10), 34,183 (2013-01), 40,438 (2013-04). Then a round "over 34,000" from 2013-07 to 2014-07, which is lower than the last exact count. |
| Stripe | Weak. About half the matches are demo or pricing widgets ("499 users", "13,000 requests"). The "Global GDP running on Stripe" counter is an animated value read at render time: 1.5745% (2026-02) to 1.7405% (2026-08). |

Always write "the homepage said", never "Stripe had".

### 2.11 Contrast: a measured consequence, never a reason

The claim that every brand colour change raised button contrast is false. Contrast here is white text on the brand colour, computed for this doc:

| Brand | Change | Contrast |
| --- | --- | --- |
| Stripe | `#0068DE` to `#008CDD` at 2012-10 | 5.20 to 3.62 |
| Airbnb | `#D30E74` to `#00B0FF` at 2013-07 | 5.14 to 2.43 |

From 2012-10 at Stripe and from 2014-10 at Airbnb, though, every change did raise it:

| Brand | Steps |
| --- | --- |
| Stripe | 3.62, then 4.11 (2016-10), 4.70 (2020-07), 6.19 (2026-04) |
| Airbnb | 3.05 (2014-10), then 3.52 (2020-10), 4.89 (2026-04), 5.04 (2026-07) |

**Body text.** The "light grey era" happened at 2 of 4 brands, not all:
- Stripe's grey text and its jump to 15.5:1 are partly the role picker. The text role reads `#8898AA` in 13 months (2016-10 to 2019-10), then `#32325D` in 2020-01 and 2020-04, all inside one labelled era.
- Airbnb went from 6.97 to 15.91 in 2020.
- Linear and Vercel never had a light grey era.

Contrast is a chip on the card. It is never the why, and the words "for accessibility" are banned unless a dated source says so.

### 2.12 Firsts within the watchlist

| Feature | Stripe | Linear | Vercel | Airbnb |
| --- | --- | --- | --- | --- |
| Variable fonts, first month | 2020-07 | 2022-07 | 2022-07 | 2024-07 |
| Big-type hero, last month | 2026-01 | still on in 2026-10 | 2024-01 | 2021-01 |

These are facts about four trendsetters, not about the industry. The "gradient" tag fires on 27 of 27 Vercel months and 30 of 31 Linear months, so it cannot tell brands apart.

### 2.13 Vocabulary, dated

**"agent".** Stripe and Linear both first say it in the 2025-05-15 capture:
- Stripe: "Build AI agents Create agents that can manage money".
- Linear: "Introducing Linear for Agents".

That shared date is the sampling grid. 223 of about 315 picked captures fall on the 15th, so the true first appearance is anywhere from 16 Apr to 15 May 2025. Linear's own label also calls that hero chip monthly noise.

**Vercel climbs from nav to headline:**
1. nav "v0" (2023-10)
2. nav "AI Apps" (2024-01)
3. headline "Build and deploy on the AI Cloud." (2025-07)
4. nav "Vercel Agent" (2026-04)
5. headline "Agentic Infrastructure" (2026-07)

**Stripe:** "covid" from 2020-04 and "crypto" from 2022-03. "Building the economic infrastructure for AI" (2026-06) is a banner. Stripe's H1 never names AI.

**Airbnb** never says AI or agent.

**Each brand's headline ladder, quoted from the cached pages:**
- **Stripe:** "Payments for developers" (2012-04), "Web and mobile payments, built for developers" (2013-10), "Payments infrastructure for the internet" (2016-04), "The new standard in online payments" (2016-10), "Payments infrastructure for the internet" (2020-07), "Financial infrastructure for the internet" (2022-11), "Financial infrastructure to grow your revenue" (2024-04, settled 2024-06).
- **Vercel:** "Develop. Preview. Ship." (2020-04), "What will you ship?" (2023-10), "Vercel is the Frontend Cloud…" (2024-04), "Your complete platform for the web." (2024-07), "Build and deploy on the AI Cloud." (2025-07), "Agentic Infrastructure" (2026-07).

### 2.14 Rhythm: a description, not a due date

| Brand | Intervals between redesigns (months) | Note |
| --- | --- | --- |
| Linear | 22, 20, 20 (labels) | 8 months since 2026-02, 0.4 of its median. The detector finds only one boundary, so this rhythm exists only in hand labels. |
| Stripe | 36, 45, 67 | Slowing. Uses the detected 2013-10 plus the labelled 2016-10, 2020-07 and 2026-02. |
| Vercel | 36, 33 | |
| Airbnb | 15, 12, 30, 12, 6, 18, 27, 36 (labels) | Product-led churn rather than a rhythm |

Three brands have three or fewer intervals. Always print n, and never print a due date.

### 2.15 The cast

**What works:**
- Vercel's wall shows Facebook from 2021-07 to 2022-01, then Meta from 2022-04 to 2022-10: the October 2021 rename is visible in the cast.
- Other Vercel spans: Airbnb 2020-07 to 2021-04, HashiCorp 2021-01 to 2023-07, Perplexity 2024-01 to 2024-07, OpenAI from 2026-07.
- Stripe's "New" badges date its product debuts: Atlas 2016-07, Radar 2017-01, Sigma 2017-07, Billing 2018-04, Issuing 2018-10, Terminal 2019-01.

**What fails:**
- **Recall.** No wall is detected in 44 of 60 Stripe months, 28 of 31 Linear months and 57 of 57 Airbnb months. The 2020-07 Stripe page has a `UserLogoGrid` (Instacart, Salesforce, Amazon, Slack, Shopify, Google, Lyft, Zoom) that the current detector misses.
- **False positives.** Linear's "High Priority" and "Low Priority" are mock UI labels, and Stripe's "Terminal" and "Elements" are its own products.

So the card says "logos on the homepage" and "no logo wall detected", never "no customers". A logo leaving the homepage is a curation choice, not churn.

### 2.16 What failed, and why it matters

| Idea | Why it failed | What we keep |
| --- | --- | --- |
| Pace layers | After the two-step filter, Linear's primary is its fastest layer (0.67 a year, flipping between `#5E6AD2`, `#543FD7` and white). Radius runs 0.53 to 0.69 a year from CTA-probe noise. | The boundary component counts in 2.2 |
| Convergence index | `pairScore` is a change score, not a similarity measure; the index ran 0.61 (2020-10) to 0.69 (2026-10) with no trend | The firsts table |
| Peer waves | The clusters found had no shared new terms; four brands is a panel of chance | Revisit with the 15 demo brands |
| Page weight as debt | Linear's CSS is 2 KB a year for 2019 to 2022 because styled-components inlines it. Stripe's nav count of 101 against 8 is a counter bug: `navWords` holds only top-level buttons. | Stripe's ink coverage per era (0.63, 0.76, 0.58, 0.42, 0.29) and visible text growing from 2.1k to 17.7k characters |
| Foreshadowing | Zero clean cases. Airbnb's 2013-07 blue is detection lag; Cereal rests on a labelled non-event (2024-07) | The word climb in 2.13, worded as a sequence |

## 3. Triggers

A trigger is the dated event a card cites as the reason an era began. This section covers the classes, where the evidence comes from, how it attaches to a boundary, what grade it earns, and what the card may say.

### 3.1 Taxonomy

There are 13 fixed classes plus `other`, so every why has a class, a known source and a ceiling on its grade.

| Class | Signal inside the archive | Outside source | Highest grade | Live instance in the cache |
| --- | --- | --- | --- | --- |
| Product launch | "Introducing X", new product in the nav, "New" badge | Brand blog via the ledger | B; A only if the post names the new site | Linear 2024-07 "Introducing Initiatives"; Stripe "Radar New" 2017-01 |
| Release event or conference | Links to `/release`, `/sessions`, `nextjs.org/conf`, "keynote" | Event pages, the ledger | B | Airbnb 2025 Summer Release; Vercel Next.js Conf |
| Funding round | "$21M", "Series B" | Press, Wikipedia | B | Vercel "$21M in funding" (2020-07 hero); Linear `/blog/series-b` (2023-10, mid-era) |
| Owner change or acquisition | Vision verdict `different_site`, `identity.json` previousOwner | Press | A when stated | stripe.com had a different owner until 2008-09 (prologue only) |
| Leadership or design lead | Rarely on homepages | Press | Default none; a hire is never inferred | None found |
| Agency | "Site by" credits | Agency case study, design press | A when the source names the work | Airbnb 2014-10, DesignStudio (Dezeen, Design Week) |
| Name or domain change | `previousDomain`, "is now", "formerly", the handoff in the archive index | Brand post | A | zeit.co last good capture 20200420021949, vercel.com first good 20200421193725, 1.7 days apart |
| Platform or design system rebuild | Framework fingerprint held 2 or more months, a new self-hosted face | Design system post | C; A with a post | Stripe on Next.js from 20260215; Vercel Geist 2023-10 |
| Pivot or new audience | Headline repositioning, audience nav, sales door | Brand post | C; B with a launch | Vercel "Frontend Cloud" to "AI Cloud" to "Agentic Infrastructure"; Stripe nav "Stripe for enterprises / startups / platforms" (2026) |
| Competitor move | Peer boundaries in the same window | | Context only, never the why | Not used |
| Regulation or accessibility | Consent banner, contrast flip, fixed law dates | Law texts | C | Stripe's 2020-07 contrast "fix" is a role-picker artefact, so none |
| Crisis response | Crisis words in a banner, `/blog/covid-19` | Dated newsroom | B, and never the why of a redesign without an A source | Airbnb "Go Near" (2020-10, labelled a campaign); Ukraine banner (2022-04) |
| Legal restructure | Footer © holder changes from A to B | Legal notices | Coincident only, never a design cause | Stripe "© 2025 Stripe, Inc." (20251215) to "© 2026 Stripe, LLC" (20260115) |
| Other | Anything else | | C | |

### 3.2 The evidence ladder

The ladder runs from what the archive already holds to outside sources. The test result decides how high each rung may grade.

| Rung | Source | What it gives | Tested result | Highest grade | Cost |
| --- | --- | --- | --- | --- | --- |
| 0 | Structural fields Stage 3 already computed: framework, self-hosted face, © holder, audience nav, owner verdict | What came with the change, dated by capture | Works at era level: 5 of 8 face changes sit within one step of a boundary. Single-regex framework flags flicker (Airbnb's React flag toggled about 15 times in 59 months), so two fingerprints and two months are required. | C | Free |
| 1 | Homepage copy and links: announcements, post links, event links, "New" badges | Candidates and quotes | Fails the null test: 44 of 92 quiet windows against 8 of 19 real ones | C or "also at the time", until a rule passes | Free |
| 2 | Identity file and archive index handoff | Renames and previous owners | zeit.co to vercel.com in 1.7 days | A for renames | Free, cached |
| 3 | Newsroom ledger: first captures under `/blog`, `/newsroom`, `/news`, `/press`, `/changelog` and the `news.` and `blog.` subdomains | Dated post slugs | Design-named slugs: 5 of 14 boundary windows against 2 of 34 quiet ones. Precision 2 of 7. | B; A after review | One index query per prefix, paced |
| 4 | Bisection | The switch day | 3 of 3 tried, 5 to 7 fetches each | When only | About 7 fetches per boundary |
| 5 | Hacker News (Algolia API) | Dated community posts | Stripe 2016-09-20 and 2020-07-06 | When only, unless the post quotes the brand | Free |
| 6 | Outside web search under a date contract | Press, interviews, case studies | Works when the date can be verified (Dezeen, Business Wire, TechCrunch); otherwise it returns SEO summaries | A if dated, names the change and reviewed; snippet-only dates cap at C | About $0.07 per boundary on Sonnet 5.5, plus search fees (not checked) |
| 7 | Human review in `brandlore review` | Confirms A; decides product UI against site | Needed for every A | A | Minutes per card |

**Newsroom ledger traps found in testing:**
- `news.airbnb.com` was first crawled on 2019-10-16, so 2,935 old posts look new in the 2020-10 window. A prefix whose first capture falls less than one step before the window is `ledger_silent`.
- "blogosphere" matched "logo". Match whole words.
- `airbnb.com/release/2024-summer` was first captured on 2025-01-20, 8 months late. First capture is only an upper bound on the publish date.
- A query with a `from` bound returned Stripe's 2014 Heartbleed post as "first seen" in 2020. Query with no lower bound and filter afterwards.
- Product UI posts read like design posts: Linear's `a-design-reset` and Vercel's `dashboard-redesign` are about the app. They cap at B and go to review.

### 3.3 When is not why

A source that **dates** a change is not a **reason** for it. These items go into `datedBy`, never into `why`:

- bisection days;
- Hacker News's "New stripe.com website" (2016-09-20);
- Vercel's Geist repo (2023-10-16) and its `/font` page (first captured 2023-10-27).

Bisection puts Vercel's switch on 13 or 14 Oct 2023, so the repo and the font page came after it. They shipped with the redesign; they did not cause it. A rule that accepted any in-window source naming the changed part would have wrongly cited them as the cause.

### 3.4 How a trigger attaches to a boundary

Windows are measured in days, from real capture timestamps, not months.

| Term | Definition |
| --- | --- |
| Core window C | From the last capture before the boundary (`tsPrev`) to the first capture of the new era (`tsFirst`), as `(tsPrev, tsFirst]` |
| Search window S | C widened by one step (a quarter) on each side |
| Switch | The bisected pair of days inside C, when bisection succeeds |

Each candidate gets a relation:

| Relation | Meaning | May it be the why? |
| --- | --- | --- |
| inside | Dated inside C | Yes |
| lead | Up to one step before `tsPrev` | Only as B, from a source that passed the null test, with its gap in days shown |
| lag | After `tsFirst`, within one step | Never. An event after the new era began cannot have caused it. |
| retro | Outside S, but names the change | Only as "said later", quoted |

**Why day precision matters: Airbnb 2014-10.**
- The month-level range is [2014-08, 2014-10]. The blog post `belong-anywhere` was first captured on 20140717, which that range drops.
- The day window, from the 2014-07-15 capture to the 2014-10-15 capture, keeps it.
- Bisection then narrows the switch to 16 to 17 Jul.

**Wide windows.** Airbnb 2020-10 has a 366-day core window, because its before month is 2019-10 (2020-01 and 2020-04 are gaps and 2020-07 is broken). Proximity must decay with distance, and the card must show the window's width.

### 3.5 Grades and the wording contract

The grade fixes the words the card may use.

| Grade | Meaning | Required | The card says | Example |
| --- | --- | --- | --- | --- |
| A, stated | A dated source from the brand or its agency names this change | Date, URL, a quote that names the change, human confirmation | "{change} on {date}. {source}: "{quote}"." "Because" is allowed only when the quote gives the reason. | Airbnb 2014-10 |
| B, coincident | A dated event of a known class inside C, or a lead within one step shown with its gap, from a source that passed the null test | Date, URL, a source cleared by the null test | "Alongside {event} ({date})." | Airbnb 2025-07, Summer Release |
| C, structural | The change came with something visible in the archive | Capture timestamp | "Came with {X}, first seen {date}." | Stripe 2026: Next.js first seen 15 Feb 2026 |
| none | Nothing passed | Receipts | "No dated event found between {d1} and {d2}." | Stripe 2016-10 |

**Ranking.** When several candidates compete, one is cited and up to two more appear as "also at the time".
- Order: higher grade first, then inside before lead, then the brand's own source before press.
- Score parts: specificity, proximity, prominence, novelty and corroboration, minus a per-brand base-rate penalty.
- The weights are hand-set, so they are frozen before any tuning and judged only with the null test in 3.9.

### 3.6 The cite-or-none rule, enforced in code

We tested a validator that rejects a free-text why containing a date, number or name absent from the cited sources.

| The validator correctly caught | The validator wrongly passed | The validator wrongly rejected |
| --- | --- | --- |
| "because" at grade B | "Stripe wanted a more modern, premium look" | "Hacker News" |
| An unsupported "$40M Series B" | "After the ZEIT rename, Vercel redesigned for Next.js Conf" | The bisection day "21" |
| "Adyen" | | |

A motive needs no proper noun, so free text plus a validator cannot enforce the spec. The why is built from a template instead. Its slots (class, date, source name, day offset, quote id) are filled from cited fields, and the model may only choose which candidate ids fill them.

### 3.7 "No event found" is a first-class outcome

A "none" carries one of four reasons, and a card shows them differently:

| Reason | When | Card line |
| --- | --- | --- |
| `no_candidate` | Sources were readable and nothing passed | "No dated event found between {d1} and {d2}." |
| `archive_silent` | At least half the window's homepage captures are gaps, skeletons, error pages or broken months | "The archive is silent between {d1} and {d2}: {k} of {n} captures are unreadable." |
| `ledger_silent` | The newsroom prefix was first crawled too late, or has no coverage in the window | Shown in the receipts |
| `only_rejected` | Candidates existed but all failed a rule | "No dated event found." The top three rejections are kept, with their rule, for review. |

**Silence is judged per source.** Airbnb 2022-07 has status `ok` but its captures are skeletons (59 placeholder boxes), so the homepage is silent. Its newsroom is not: the 2022 Summer Release is in the ledger.

**Receipts come collapsed under the line.** Example, Airbnb 2014-10:
- 3 homepage months;
- 1 raw homepage candidate;
- 200 newsroom posts in the search window, 81 in the core window.

Web search queries are listed verbatim, so the receipts never imply more thoroughness than the search had.

### 3.8 Real examples from testing

| Boundary | Grade | Card line | Evidence | Also at the time, or rejected |
| --- | --- | --- | --- | --- |
| Airbnb 2014-10 | A, pending review | "New symbol, the Bélo, between 16 and 17 Jul 2014. Airbnb: "Introducing the Bélo. The story of a symbol of belonging."" | Bisection 20140716082709 to 20140717004925. `belong-anywhere` first captured 20140717. Dezeen, URL dated 2014/07/16, names DesignStudio. Design Week, July 2014: "DesignStudio creates symbol of belonging". The quote is on every capture from 2014-10 on. | `hosts-new-look` (20140719) and the Bélo infographic (20140725) go to `datedBy` |
| Airbnb 2025-07 | B | "Alongside the Airbnb 2025 Summer Release (13 May 2025)." | Ledger `airbnb-2025-summer-release` first captured 20250513. TechCrunch, 13 May 2025. The 2025-07 footer links "Airbnb 2025 Summer Release". | The homepage scan dropped the link because `/release` had appeared in earlier years. Key novelty on path plus text. |
| Airbnb 2022-07 | B, homepage silent | "Alongside the 2022 Summer Release (first seen 11 May 2022)." | Ledger `2022-summer-release` first captured 20220511; homepage captures are skeletons | |
| Stripe 2026-02 (labelled; detected 2026-04) | C | "Came with a rebuild on Next.js, first seen 15 Feb 2026." | Next.js fingerprint first in the 20260215 capture, held through 2026-10; nav "Stripe for enterprises / startups / platforms" in the same capture | Inc to LLC (20260115): never a design cause. "Sessions April 29 to 30, 2026": a campaign. A design blog's "new symbol 2025-09-25": secondary, 7 months before the logo reached the homepage. |
| Vercel 2026-07 | C until a reviewer settles a date conflict | "Came with a front-end change (Tailwind CSS and React Aria in, Radix UI out), first seen 2026-07." Also: "Vercel Ship 2026 (17 Jun 2026)". | Business Wire, 17 Jun 2026; the ledger first saw the Ship 2026 recap on 2026-06-17; the recap page itself is dated 15 Oct | Conflicting dates cap at C and need two sources |
| Vercel 2023-10 | none, dated | "No dated event found. Switched between 13 and 14 Oct 2023." | Bisection | `datedBy`: Geist repo (16 Oct) and `/font` (27 Oct). Also: the page promoted Next.js Conf (26 Oct), a campaign. |
| Vercel 2020-10 | none; the rename is a lead, in review | "No dated event found between 16 Jul and 16 Oct 2020." Also: "Renamed from ZEIT on 21 Apr 2020, 86 days before the last capture of the old design." | "ZEIT is now Vercel" is already on the 2020-04 capture (20200421193725), the rename day. The label says 2020-07 is "still the ZEIT-era layout", so the rename shipped without the redesign. | Rejected: the Series B post (first linked 2021-01, after the start); `dashboard-redesign` (2020-08-14, product UI); Next.js Conf on 27 Oct (after the switch) |
| Stripe 2016-10 | none, dated | "No dated event found. Switched between 20 and 21 Sep 2016." | Bisection; Hacker News post at 21:11 UTC on 20 Sep. Homepage and blog are silent: the ledger lists 687 Stripe posts and none names a design change. | |
| Stripe 2020-07 | none | "No dated event found between 15 Apr and 15 Jul 2020." Also: "Introducing the Billing customer portal". | Hacker News item dated 2020-07-06 dates it | A podcast dated 2021-10-12 on "the 2020 site redesign" is a lag. Undated style guide pages are refused. |
| Linear 2024-06 (labelled; detected 2024-07) | none, in review | "No dated event found for the site." Also: "Introducing Initiatives" (hero), and the "A design reset" post (27 Mar 2024) on the app UI. | The post is 18 days before `tsPrev` (20240414), a lead | Review reason `product_vs_site` |
| Linear 2026-02 (labelled; minor marker 2026-04) | retro, in review | "Linear said later: "Introducing a calmer, more consistent interface." (11 Mar 2026)" | Changelog `/changelog/2026-03-12-ui-refresh`; `now/behind-the-latest-design-refresh` first captured 20260312 | About the product UI. The "UI Refresh" rows inside the page's hidden mock UI must not count. |
| Airbnb 2020-10 | none, archive silent | "The archive is silent here: 3 of 4 captures in the window are unreadable." | 366-day window; the newsroom is `ledger_silent` (first crawled 2019-10-16) | "Go Near" is labelled a campaign. COVID is never the why without an A source. |
| Airbnb 2018-10 | none | "No dated event found between 15 Jul and 15 Oct 2018." | The ledger has 0 posts for 2018 | The rendered page carried 2020 copy ("Project Lighthouse", "frontline stays") that the raw capture lacks, which produced a false B |
| Airbnb 2022-01 (false boundary) | Review flag | `campaign_trigger`: the boundary follows the 2021 Winter Release | Ledger Winter Release first captures from 2021-11 | Flags the boundary for review; never moves it |

### 3.9 Rituals, and the trigger eval

**Rituals.** A ritual is an event seen in at least two years within a month of the same calendar month. It explains campaigns and flags boundaries whose only trigger is a campaign.

| Ritual | Dated occurrences | Result |
| --- | --- | --- |
| Airbnb Summer Release | First captures 2022-05-11, 2023-05-03, 2024-05-01, 2025-05-13, 2026-05-20 | 2 of the 5 releases were followed by a boundary (2022-07, 2025-07) |
| Airbnb Winter Release | First captures 2021-11 to 2025-11 | The one false boundary, 2022-01, follows the 2021 Winter Release |
| Vercel Ship | Recap posts 2024-05-25, 2025-07-03, 2026-06-17 | 2026-07 follows Ship 2026 by weeks; the homepage scan missed it |
| Vercel Next.js Conf | The link stays up all year | 2 of 3 boundaries near it, against 1.60 at random: not a habit |

Print rituals as "k of n" with the base rate, never as "always".

**The trigger eval.** Add a trigger to each rebrand label (class, date, URL, grade, note) and an `brandlore eval --triggers` that reports:
- labelled triggers cited;
- wrong cites;
- none when a trigger was labelled;
- guessed reasons, which must be 0.

The null test reruns the same attach on windows shifted into stretches with no boundary, and publishes the false-cite rate beside the hit rate. It is the test that disproved the homepage grade B, and it matters most on Stripe, where 96% of months carry some announcement.

**Label caveats:**
- Today only one rebrand label names an event (Airbnb 2014-10, "announced July 2014").
- The seeds found here came from the same searches the system would run, so they are not independent.
- Held-out brands must be labelled blind, before the system runs on them, and results reported as counts.

## 4. Lore

Lore is the story vocabulary we put on the timeline. Each element is either quoted or computed. None is written.

### 4.1 The elements

| Element | Plain meaning | Built from | Status | Real example |
| --- | --- | --- | --- | --- |
| Prologue (chapter 0) | The domain's earlier lives and the brand's first words | `identity.json` titles and descriptions, quoted with the month, HTML entities decoded | Works | Before Stripe, stripe.com read "Stripe - Software Solutions. Network, Hosting, and IT Support" (2006-02) and "home \| beta \| stripe - what you want on radio" (2008-09). After a 36-month gap: "Stripe makes it easy for developers to accept credit cards on the web." (2011-10). |
| Chapter | One era, titled in the brand's own words | Monthly headline series | Works on Stripe and Linear; needs rules elsewhere | Stripe era 3, "The new standard in online payments", 15 of 15 snapshots |
| Act | A run of chapters opened by a rebrand | Change type and chips | Demoted: show "N of M" | Airbnb: eras 1 to 3, then eras 4 to 12 from 2014-10 |
| Biggest break (not "turning point") | The boundary with the largest opening score, and its margin | `openingScore` | Demoted: per brand only, not comparable across brands | Airbnb 2014-10, 0.7377, margin 0.4377 |
| Heirloom | Something kept that reaches today | Survival spans | Colour works; type and logo weak | Rausch since 2014-10; blurple since 2016-10 |
| Motif | Something that spanned two or more eras and may have ended | Survival spans | Works | Circular as Airbnb's CSS face name, 2014-10 to 2024-04 |
| Relic | Something that left and never returned | Presence tracks, last-seen month | Weak until guarded | Whitney, Camphor; Stripe nav "Bitcoin" 2015-04 to 2016-07 |
| Echo | Something that left and came back | Presence tracks with minimum runs | Headlines work; colour needs a hue guard | Stripe's 2016 headline back in 2020-07 |
| Foreshadowing | The next era previewed early | | Dropped as specified; only the word climb survives | Vercel "v0" in the nav (2023-10) to "Agentic Infrastructure" (2026-07) |
| Cast | Logos and products on the homepage | Logo walls, "New" badges | Partly | Facebook then Meta; Stripe's debuts |
| Voice of each age | How the brand spoke, quoted | Headline and subhead | Headline works; button and model reading weak | Stripe era 3 is the only "we" era (model reading) |
| Interlude | Campaigns and world moments that were not eras | Campaign transients, campaign headlines, post slugs | A sample, kept off the era track | "Go Near" (2020-10), "Help house 100,000 refugees fleeing Ukraine" (2022-04) |
| Ritual | A recurring yearly event | Newsroom ledger | Works for Airbnb | Summer Release |
| Ledger | The numbers the homepage told about itself | Hero and stat blocks | Vercel and Airbnb | Requests per week |
| Firsts | Who adopted a style first, in the watchlist | Style tags | Watchlist facts | Variable fonts |

### 4.2 How each element is built

**Prologue.**
- Quote the identity strings verbatim, with their month and archive link.
- Show `foundedYear` only when its source is not `unverified_model`. Stripe's 2010 is withheld for that reason.
- Call these "the domain's earlier lives", never the brand's history. A previous owner of stripe.com is not Stripe.
- Vercel's prologue can quote zeit.co's titles (2016-05 to 2020-04, for example "▲ZEIT's mission is to make Cloud computing as easy and accessible as Mobile computing"). zeit.co has no rendered snapshots yet.
- Airbnb's first title is "AirBed & Breakfast: Better Than a Cheap Hotel" (2009-02). It is stored as `&amp;`, so entities must be decoded.

**Chapter titles.**
- Use the opening headline of the era, unless the most common headline holds at least half the era.
- Skip a headline that is a known campaign. Fall back to the title tag, then to "Untitled (no headline captured)".
- Mark a title that repeats the previous era as "continued". Airbnb eras 1 to 3 are all "Find a place to stay.", and Vercel eras 1 and 2 are both "Develop. Preview. Ship."
- Headline changes inside an era become subtitles with their months. Stripe era 4's subtitle is "Financial infrastructure for the internet" from 2022-11.
- Never paraphrase. A model's category phrase counts only if it appears verbatim in the page and has at least three words: "a place" passed the old test, which is too loose.

**Era names.** The model picks one name from a fixed list:
- the quoted chapter title;
- a measured-trait name, such as the heading face or the brand colour;
- the trigger's name, allowed only at grade A ("the Bélo era").

"The AI era" is a claim, so it is not on the list.

**Heirlooms and motifs.**
- Colour: chain role colours across consecutive eras at ΔE ≤ 0.08, with a hue guard, and store the shades.
- Type: identity is the font file stem, not the family name. That links Linear's "Linear" face to Inter, but fails on Vercel, whose Next.js font files are hashed (13 runs), so Vercel needs face metrics instead.
- Logo: merge flicker by run length. `firstPathKey` did not merge Vercel's A-B-A logo flicker (`19e4a9ac`, `499bd932`, `19e4a9ac`).
- Gaps: no Airbnb logo is captured from 2013-01 to 2017-01, so the Bélo is missing from the logo family tree. Show that as a capture gap, not "no logo".

**Relics and echoes.**
- A relic was present for at least two snapshots and four months, and is absent through today.
- An echo has at least two snapshots on each side of an absence of at least four snapshots, spanning at least one era.
- Suppress relics when an extractor count drops by more than half. Stripe's nav extraction falls from 205 entries (2026-01) to 8 (2026-04), which would otherwise tombstone Connect, Checkout, Atlas, Radar and Billing.
- Wording: "last seen on the homepage", never "discontinued".
- Rejected false echoes: country entries (United States out after 2013-07, back 2020-07), Linear's `#5E6AD2` flickering back in 2025-01, and Linear's Inter "returning" in 2025-04, which is the same face under its old name.

**Cast.**
- Restrict to logo-wall containers, normalise names ("Lyft logo" is Lyft), and drop hidden subtrees and mock UI.
- Classifying about 100 names in one Haiku 5.5 call costs about $0.002.
- Report "no logo wall detected" when recall fails.

**Voice of each age.**
- Quote the headline and subhead of the era's opening month.
- Quote the button text only if it is not site chrome. It was chrome in 8 of 23 eras: "Close", "Products", "Log In", "Anywhere". Stripe era 4's button quote reads "Sign in Dashboard Sign in".
- Show the model's tone tags beside the quotes, labelled as Claude's reading.
- Abstain on noscript text. One Airbnb subhead is "Turn Javascript on so Airbnb can work its magic.", and the model read era 8's copy as "cheerfully asking them to enable JavaScript".
- Drop voice drift when either side abstained. Airbnb eras 9 to 12 show "category changed" measured against "unknown" and "none".

**Interludes.**
- Store each as a quote and a kind (campaign, conference, world), with no commentary.
- Draw them off the era track, so a Ukraine or COVID marker never sits on a design change.
- Only quoted or campaign-flagged months count. 2 of Airbnb's 5 transients are measurement noise ("vision judged this month the same"), not campaigns.
- Interludes share one candidate table with triggers. Airbnb's "Introducing Guest Favorites" (2024-01) is a launch, not a campaign.

### 4.3 Worked example: Stripe, from cached facts only

| Chapter | Months | Title (quoted) | What changed | Why | Kept, lost and cast |
| --- | --- | --- | --- | --- | --- |
| 0, prologue | 2004-09 to 2011-10 | "Stripe - Software Solutions" (2004-09 to 2007-05); "home \| beta \| stripe - what you want on radio" (2008-09); then the brand's first words, "Stripe makes it easy for developers to accept credit cards on the web." (2011-10) | | The domain's earlier lives, not Stripe's | Founding year withheld (model-only source) |
| 1 | 2012-04 to 2013-07 | "Payments for developers" (6 of 6 snapshots) | First era | | |
| 2 | 2013-10 to 2016-07 | "Web and mobile payments, built for developers"; subtitle "Payments infrastructure for the internet" (2016-04) | Helvetica Neue to Whitney; accent `#314D5E` to `#008CDD` | Not searched in testing | Nav "Bitcoin" 2015-04 to 2016-07, later a relic |
| 3 | 2016-10 to 2020-04 | "The new standard in online payments" (15 of 15) | Whitney to Camphor; `#008CDD` to `#6772E5` | None found; switched 20 to 21 Sep 2016 | In: Saks, Instacart, Lyft, Asana, Kickstarter, Pinterest, Shopify, OpenTable, Slack. Debuts: Radar to Terminal. The only "we" era (reading). |
| 4 | 2020-07 to 2026-01 | "Payments infrastructure for the internet" (echo, about four years later); subtitles "Financial infrastructure for the internet" (2022-11) and "Financial infrastructure to grow your revenue" (2024-06) | Camphor to Söhne; new logo; `#6772E5` to `#635BFF` | None found; Hacker News dates it to 6 Jul 2020. Also: "Introducing the Billing customer portal". | Voice drift: tone overlap 0.14, audience, category and person all changed. Interlude: `/blog/opposing-racism` linked 2020-07 to 2020-10. |
| 5 | 2026-04 (labelled 2026-02) to today | "Financial infrastructure to grow your revenue" (continued) | New logo; CTA `#0A2540` to `#533AFD`; text `#425466` to `#061B31` | C: came with a rebuild on Next.js, first seen 15 Feb 2026 | In: Amazon, OpenAI, Anthropic, NVIDIA, Ford, Coinbase, Cursor, Vercel. Ledger: the "Global GDP running on Stripe" counter. |

**Across chapters:**
- Heirlooms: blurple since 2016-10 (3 of 5 eras, hue about 276 to 278°), and "payment" in 46 of 60 headline snapshots.
- Relics: Whitney, Camphor; nav "Bitcoin" (2015-04 to 2016-07), "Relay" (2015-10 to 2017-10), "Apple Pay" (2015-01 to 2019-07).
- Rhythm: 36, 45 and 67 months between redesigns, slowing, n = 3, no due date.

### 4.4 Worked example: Airbnb, in brief

- **Prologue.** "AirBed & Breakfast: Better Than a Cheap Hotel" (2009-02).
- **Biggest break.** 2014-10, opening score 0.7377 with margin 0.4377, grade A after review: the Bélo, dated to 16 to 17 Jul 2014. The headline "Welcome home" starts at the same boundary.
- **Heirloom.** Rausch since 2014-10, 9 of 12 eras.
- **Motif.** Circular as the CSS face name from 2014-10 to 2024-04, while the files were Cereal from 2018-07.
- **Relic.** The magenta `#D30E74` (2012-07 to 2013-07), once the hue guard stops it chaining to 2026's `#DA1249`.
- **Ritual.** Summer Release, followed by a boundary in 2 of 5 years.
- **Interludes.** "Go Near" (2020-10), "Help house 100,000 refugees fleeing Ukraine" (2022-04), "Popular homes in Los Angeles" (2025-10).
- **Ledger.** Cities, from 19,732 (2012-04) to 40,438 (2013-04), then "over 34,000".

## 5. Guards against invention and overfitting

### 5.1 Six guards that cover most of the risk

1. **Templates, not prose.** The why and every lore line are templates over cited fields. The model picks candidate ids and an era name from the fixed list, nothing else. Reason: a free-text validator passed "Stripe wanted a more modern, premium look".
2. **Keep "when" apart from "why".** Bisection days, Hacker News posts, font repos and co-shipped pages go in `datedBy`, never in `why`.
3. **Grades with a wording contract.** Only grade A may say "because", and only when the quote states the reason. Every A needs human confirmation in `brandlore review`. A keyword list for A is brittle: the list we tested lacked "symbol" and so missed the Bélo, and adding it now would fit the rule to Airbnb.
4. **Minimum evidence by source.** A source may grade B only if its false-cite rate on quiet windows is below its hit rate. Homepage candidates fail this today, so they stay at C or "also at the time" until a new rule passes.
5. **Text provenance.**
   - The rendered `page.html` can leak later copy. Airbnb's 2018-07 to 2019-04 renders contain "Project Lighthouse" and "frontline stays" (2020 copy) that the raw captures do not.
   - Every quoted fact carries `raw_confirmed` or `rendered_only`, checked against the raw archived HTML, and `rendered_only` facts cannot back A or B.
   - Stage 1 should record the archive timestamps of the resources it served.
   - Hidden subtrees and mock UI are dropped.
6. **Wording.**
   - Allowed: "the homepage said", "first seen on the homepage", "last seen on the homepage", "in the same months", "N of M".
   - Banned: "because" (below A), "in response to", "planned", "rehearsed", "discontinued", "for accessibility", "the industry".

### 5.2 Risks found in testing, and the guard for each

| Risk | Example from testing | Guard |
| --- | --- | --- |
| A crisis read as the cause | Airbnb 2020-10's 366-day window spans COVID; "Go Near" is labelled a campaign | Crisis and world events are never the why without an A source; interludes sit off the era track |
| A start event read as the cause | "ZEIT is now Vercel" dates from 2020-04-21, six months before the 2020-10 boundary | Novelty keyed on the slug, not the wording; the gap is shown in days |
| An event after the start cited | The Series B post first linked 2021-01, after the 2020-10 start | Lag is never a cause |
| Mock UI read as copy | Stripe's "Your unlimited yoga subscription is now active." inside a payment-screen graphic; Linear's "UI Refresh" rows in a hidden sidebar | Drop hidden subtrees and graphic or mock containers. "Fast Refresh" (a Next.js feature) shows that bare "refresh" is too broad. |
| "is now available" scored as a rename | Stripe's "Issuing is now available to all US businesses" | Rename patterns need a brand-token change |
| Recurring events dropped as old | `/release` and `nextjs.org/conf` dropped because the path had appeared in earlier years | Key novelty on path plus text plus edition year |
| Different banners merged | "ZEIT is now Vercel" and "$21M" share `/blog/zeit-is-now-vercel` | Families keyed on path plus text |
| Co-change as tautology | Alt text, nav entries, class names and CSS bytes all change when a site is rebuilt | Normalise names; print the base rate beside each "shipped together" row |
| A neutral as an heirloom | Linear's `#FFFFFF`, Vercel's `#171717` | Neutral flag; a neutral headlines only when no chromatic chain exists |
| Story words from a score | "Turning point", "law" | Use "biggest break" and "N of M" with the boundary list |
| A secondary or undated source | "Söhne around 2020"; undated style guide pages that disagree on weights | Undated pages refused; snippet-only dates cap at C; conflicting dates need two sources and review |

### 5.3 Overfitting to the four development brands

No held-out brand has snapshots yet. `data/` holds only identity files for microsoft.com, nintendo.co.jp, geocities.com, docs.stripe.com and zeit.co.

Every new rule follows the `docs/overfit-audit.md` protocol:
- 10 to 12 stratified brands, at least 3 of them non-English;
- motivation from at least 2 held-out brands;
- 5 brands that are only scored.

| Overfit | Held-out check |
| --- | --- |
| The event lexicon copies these brands' own names (Conf, Sessions, Release, Ship, Summer Release) | Learn each brand's recurring capitalised names that carry a year or date; measure recall against blind-labelled events |
| English announcement words ("Introducing", "is now", "raised") | nintendo.co.jp and one right-to-left brand; the slug, nav, legal and tech candidate kinds must work on their own |
| Mock UI stoplists tuned on Stripe and Linear | Structural rules only (hidden subtrees, fake-control containers, text repeated as list rows); property tests; false-positive rate on held-out brands |
| Newsroom paths, including Linear's `/now`, found by looking | Derive paths from each brand's own homepage links across all months |
| Grade weights hand-set on 19 windows | Freeze them; run the null test on held-out brands before any retune |
| ΔE 0.08 plus a hue guard tuned on Airbnb's magenta; font identity by file stem, which fails on Vercel | Property tests; add one pale or yellow brand and one multi-colour brand |
| Customer walls and sales doors are B2B SaaS features | Run on e-commerce, media and consumer brands, and report "not applicable", not 0 |
| Rhythm (Linear, from labels), acts (Airbnb's Bélo), laws (Stripe only) | Detector output only; backtest any "overdue" claim inside the Stage 5 backtest |
| Copy lift measured on brands whose copy moves at rebrands | Recompute the lift on held-out brands; Linear's and Vercel's labels already say copy is not the signal |
| Bisection fingerprint ("the H1 was enough") on three English brands | Derive the fingerprint from asset names and @font-face; test on client-rendered skeleton brands |
| The Bélo is a famous, well documented case | Expect the grade A rate to fall; publish counts, not percentages |

## 6. The lore section of brand-history.json v0

`brand-history.json` v0 (engineering audit #1) already carries per-month status, timestamps, archive URLs, gaps, identity and per-boundary chips. The lore block sits beside them. The field comments use JSONC.

```jsonc
"lore": {
  "version": "lore-v0",

  // Every quote, value and date we found. Nothing else may appear on screen.
  "facts": [{
    "id": "f:airbnb.com:2014-10:hero:1",
    "kind": "quote",                       // quote | value | date | identity
    "claim": "Introducing the Bélo. The story of a symbol of belonging",  // verbatim, entities decoded
    "month": "2014-10",
    "ts": "20141015004610",
    "url": "https://web.archive.org/web/20141015004610if_/https://www.airbnb.com/",
    "source": { "type": "homepage", "file": "snapshots/2014-10/page.html", "zone": "hero" },
    // or { "type": "newsroom" | "hn" | "outside" | "identity" | "structural",
    //      "publisher": "...", "publishedAt": "...", "dateSource": "page | first_capture | snippet" }
    "provenance": "raw_confirmed",         // raw_confirmed | rendered_only; rendered_only cannot back A or B
    "flags": []                            // footer | mock_ui | demo_number | campaign | aria_hidden
  }],

  // Dated events built from facts. One event can rest on several facts.
  "events": [{
    "id": "e:airbnb.com:belo",
    "class": "agency",                     // one of the classes in section 3.1, or other
    "date": "2014-07-16",                  // or "dateRange": ["...", "..."]
    "factIds": ["f:...dezeen", "f:...designweek", "f:...belong-anywhere"],
    "corroboration": 2                     // independent sources agreeing within 7 days
  }],

  // Presence over time for every kind of token. Heirlooms, relics, echoes and cast are views of this.
  "tracks": [{
    "id": "t:colour:rausch",
    "kind": "colour",                      // colour | face | logo | phrase | customer | navItem | claim | term
    "key": "rausch",
    "shades": ["#FF5A5F", "#FF385C"],
    "runs": [{ "from": "2014-10", "to": "...", "firstFactId": "...", "lastFactId": "..." }],
    "flags": []                            // neutral | alias | flicker | extractor_drop
  }],

  // One row per month: the verbatim copy series.
  "copy": [{
    "month": "2014-10", "headline": "Welcome home",
    "headlineKey": "welcome home",         // folds subhead-appended and duplicated H1s
    "subhead": "...", "title": "...", "factId": "..."
  }],

  // foundedYear stays null when the only source is unverified_model.
  "prologue": { "factIds": ["f:airbnb.com:identity:2009-02"], "foundedYear": null },

  "eras": [{
    "eraId": 4,
    "title": { "factId": "f:...welcome-home", "rule": "opening", "continued": false },  // opening | modal
    "subtitles": [],                       // headline changes inside the era
    "name": { "text": "the Bélo era", "basis": "grade_a_event" },  // title | trait | grade_a_event (only after review confirms the A)
    "window": { "tsPrev": "20140715060522", "tsFirst": "20141015004610", "days": 92,
                "switch": ["2014-07-16", "2014-07-17"] },  // switch from bisection, when it succeeds
    "datedBy": ["f:...bisection", "f:...hosts-new-look"],  // when evidence. Never a why.
    "why": {
      "grade": "A",                        // A | B | C | none
      "class": "agency",
      "relation": "inside",                // inside | lead | retro
      "citeIds": ["e:airbnb.com:belo", "f:airbnb.com:2014-10:hero:1"],
      "alsoIds": [],
      "template": "a_stated",              // a_stated | b_alongside | c_came_with | none_*
      "text": "New symbol, the Bélo, between 16 and 17 Jul 2014. Airbnb: \"Introducing the Bélo. The story of a symbol of belonging.\"",
      "reason": null,                      // for none: no_candidate | archive_silent | ledger_silent | only_rejected
      "receipts": {
        "homepageMonths": 3, "candidatesSeen": 1,
        "newsroomPostsSearch": 200, "newsroomPostsCore": 81,
        "queries": ["..."],                // web queries, verbatim
        "rejected": []                     // top three, each { "id", "rule" }
      }
    },
    "shippedWith": [{ "row": "headline", "changed": true, "factId": "...", "baseRate": "16 of 287" }],
    "kept": ["..."], "lost": ["t:colour:sky-blue"], "returned": [],
    "cast": { "in": [], "out": [], "wallDetected": false },
    "voice": {
      "quotes": ["f:...welcome-home"],     // headline, subhead, non-chrome button text
      "reading": { "by": "model", "tone": ["..."], "abstained": false }  // labelled as a reading
    }
  }],

  "interludes": [{ "factId": "f:...go-near", "kind": "campaign" }],  // campaign | conference | world; off the era track

  // Every derived claim carries its n.
  "derived": {
    "heirlooms": ["t:colour:rausch"], "relics": ["..."], "echoes": ["..."],
    "rhythm": { "intervals": [15, 12, 30, 12, 6, 18, 27, 36], "n": 8, "source": "labels" },
    "rituals": [{ "name": "Summer Release", "years": [2022, 2023, 2024, 2025, 2026],
                  "followedByBoundary": "2 of 5", "baseRate": "..." }],
    "ledger": [{ "family": "cities", "factIds": ["..."] }],
    "firsts": [{ "tag": "variable_font", "month": "2024-07", "factId": "..." }]
  },

  // One queue for every judgement a human must make.
  "review": [{
    "target": "eras[3].why",
    "reason": "grade_a",                   // grade_a | product_vs_site | crisis | owner | agency | date_conflict | campaign_trigger
    "status": "open"
  }]
}
```

The example is Airbnb's 2014-10 boundary, with the values found in testing. Fields shown as "..." come from the run. The `sky-blue` relic id is illustrative: whether `#00B0FF` ever returns has not been checked.

**Rules for the block:**
- Every string is a fact id or a template over fields.
- There is one validator and one review queue.
- `rendered_only` facts cannot back A or B.
- Every derived claim prints its n.

### 6.1 How it fits Stage 4 Explain

CLAUDE.md asks for one stage or less per task. Stage 4 splits into these tasks, each reading the previous one's cache:

| Step | Command (proposed) | What it does | Model or network |
| --- | --- | --- | --- |
| 4a | `brandlore events` | Facts from snapshots, identity and `eras.json`; the copy series; tracks; structural candidates | None; cached pages only |
| 4b | `brandlore events --fetch` | Newsroom ledger, Hacker News, bisection, the raw HTML provenance check; cached under `data/<host>/events/` | Archive and HN, paced through `util/pace.ts`, with retries (the archive was "Temporarily Offline" on 5 of the first 9 index calls in testing, and all succeeded on retry) |
| 4c | `brandlore events --search` (optional) | Outside search under the date contract; cached in `outside.json`; cost in `ledger.json` | LLM key and web search, about $0.07 per boundary on Sonnet 5.5 |
| 4d | `brandlore explain` | Attach, grade, rank, render templates, build derived views | None |
| 4e | Inside `brandlore explain` | The art director picks cite ids among ranked candidates and an era name from the list | One small call per brand, under a cent: about $0.0004 on Haiku 5.5 or $0.008 on Sonnet 5.5, for about 2k tokens in and 400 out |
| 4f | `brandlore review` | A grades, product against site, crises, date conflicts, campaign triggers; decisions written to the label file | Human |
| 4g | Assemble | Writes the lore block into `brand-history.json` | None |
| Eval | `brandlore eval --triggers` | Hit rate, wrong cites, guessed reasons (must be 0), and the null test | None |

The lore block also feeds Stage 5. Heirlooms replace the all-eras DNA in the prediction's constraint. Rhythm is context with its n, never a forecast.

### 6.2 How it fits the screens

| Screen (product-direction.md) | Reads | Shows |
| --- | --- | --- |
| Timeline | `eras[].title`, `why`, `window`; `events`; `derived.heirlooms`; `interludes` | The era card leads with the quoted title and the why line, with a grade glyph and the receipts collapsed. Event ticks above the barcode carry their grade. The DNA strip below shows heirlooms with their shades. Relic tombstones and echo arcs sit behind a toggle. Interludes are markers off the era track. Archive-silent windows are hatched like gaps. |
| Then / Now | `shippedWith`, `kept`, `lost`, `returned`, `window.switch`, `datedBy`, `voice.quotes` | A "shipped together" strip with the base rate beside each row, the switch days, evidence links to both captures and the event, and the two voices side by side |
| Tokens drawer | `tracks` (colour) | Unchanged, plus the heirloom's shades |
| Compare | `derived.firsts` | The firsts table. No wave bands until the 15 demo brands exist. |
| Home and share image | `prologue`, chapter titles | The chapter count and quoted titles on the preset card; the prologue line on hover |

## 7. Ranked build list

### 7.1 Build, in order

| Rank | Item | Value | Effort (estimate) | Data needed | Depends on |
| --- | --- | --- | --- | --- | --- |
| 1 | Candidate table and templated cite-or-none why, with grades, ranking, receipts and the four "none" reasons | High: the spec's hard rule | 1 to 2 days | Cached now | brand-history.json v0 (audit #1) |
| 2 | Bisection to the day, with an automatic before/after fingerprint (asset names, @font-face, H1) | High: dates every boundary and settles lead, lag and retro | About a day | Cached index plus about 5 to 7 fetches per boundary | 1 |
| 3 | Newsroom ledger plus Hacker News dates, with paging, whole-word matching, `ledger_silent` and locale folding | High: the only source that beat the null test | 1 to 2 days | New index queries (`news.airbnb.com` needs paging past 50,000 rows); HN API | 1 |
| 4 | Monthly headline and title series with the prefix fix, exact strings, and deduplicated H1s | High: chapter titles, callbacks, words-before-pixels | Hours to a day | Cached now | None |
| 5 | Survival spans and the prologue: ΔE chains with a hue guard, neutral flag, shades; identity strings decoded | High: fixes DNA; heirlooms; chapter 0 | Hours to a day | Cached now | None |
| 6 | Provenance guard: confirm quotes in the raw archived HTML; drop hidden subtrees and mock UI | High: without it, the time leak creates false grades and false crisis beats | Hours to a day | Raw captures, one fetch per quoted month | 1 |
| 7 | Trigger eval with the null test, and blind trigger labels on held-out brands | High: the only way to upgrade a source's grade | About a day, plus labelling | Labels | 1 to 3 |
| 8 | Review queue for A grades, product against site, crises, date conflicts and campaign triggers, in `brandlore review` | Medium to high: every A needs it | About a day | None | 1 |
| 9 | Outside search under the date contract | Medium: fills grade A for documented rebrands | Days | Web search, about $0.07 per boundary | 1, 3 |
| 10 | Relics and echoes over tracks, with minimum runs and extractor-drop suppression | Medium | About a day | Cached now | 4, 5 |
| 11 | Cast, with wall containers, name normalisation, and one Haiku call to classify names (about $0.002 per 100 names) | Medium, for B2B brands | About a day | Cached now | 6 |
| 12 | Rituals as "k of n" with base rates | Medium to low | Hours | The ledger | 3 |
| 13 | Scale ledger, zone-filtered to hero and stat blocks | Medium to low; Vercel and Airbnb only until the filter works | Hours to a day | Cached now | 6 |
| 14 | Interludes from the shared candidate table | Low | Hours | Cached now | 1 |
| 15 | Firsts table for Compare | Low until more brands | Hours | Cached now | None |

### 7.2 Dropped

| Item | Why dropped |
| --- | --- |
| Homepage announcements as grade B | Failed the null test: 44 of 92 quiet windows against 8 of 19 real ones |
| A free-text why with a validator | It passed two guessed reasons |
| "Brands time redesigns to their own stage" | 5 of 25 against 4.27 at random |
| Pace layers | The rates measure the extractor |
| Foreshadowing as specified | Zero clean cases, and hindsight bias by construction |
| Convergence index | `pairScore` is not a similarity measure; no trend from 0.61 to 0.69 |
| Peer waves | Four brands; the clusters had no shared new terms. Revisit with 15 brands. |
| Page weight as design debt | CSS bytes measure the stack; the nav counter is wrong (101 against 8) |
| Model-written chapter prose | Narrative pressure is how guessed reasons get in; the model picks ids only |

### 7.3 Demoted: keep the measurement, drop the story

| Item | Shown as |
| --- | --- |
| Accessibility walk | A contrast chip; never a why |
| Laws of the brand | "N of M boundaries", with the list |
| Acts and turning point | "Biggest break" with its score and margin, per brand |
| Rhythm | Intervals with n; no due date |
| Scale ledger | Vercel and Airbnb only, until zone filtering works |
| Voice | Quotes only; the model's reading labelled, and dropped where it abstained |
| Interludes | A sample, off the era track |
