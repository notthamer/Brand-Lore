# Brand Lore experience spec

**Status: reference, not built.** Written 2026-10-31. The visual design and the public page structure are now set by `docs/DESIGN.md` ("Folio", 2026-11-02); see the note at §8.1. This describes what the web app shows and how it behaves, so that Stage 4 and Stage 5 produce the information it needs. It is not visual design: Brand Lore's own look is designed last, against real data (order of work in DECISIONS). The data it implies is listed field by field in `docs/brand-history-contract.md`.

**How it was made.** A design workflow researched interaction patterns from designer and editor tools, the data inventory and its limits, and the audience's jobs. Three competing directions were written: a scrub-first time machine, a multi-track timeline editor, and an evidence index. Two independent judges scored them; both chose the evidence index as the backbone (the only one whose contracts matched the real files), the time machine as the first screen, and the editor's lane rack as the Lanes view. A synthesis merged them, and a completeness check against `data/` produced the corrections in §13.

**How to read it.** §13 overrides any conflicting text in §1–§12. Open product questions are in §12. Commands use the binary name `brandlore`. Tags: S3 exists in `eras.json`; v0 is pure assembly from the cache; S1+ needs a re-render; S4 and S5 are the next stages; lib is a shared library.

## Wireframes (ASCII, Stripe as the example brand)

These illustrate layout and behaviour only. They are not visual design.

Values are from `data/stripe.com` where they exist today; why lines marked (S4) and the Next slot (S5) show what Stage 4 and Stage 5 will fill.

### 1. Desktop, first screen: the time machine (`/stripe.com`)

```
┌──────────────────────────────────────────────────────────────────────────┬────────────────────────────────┐
│ ◧ stripe.com   5 eras since Apr 2012 · last break Apr 2026, 6 months ago │  Era │ Tokens │ Diff │ Proof   │
│ Travel▾  Grid  Lanes  Words  Story  Present     [⌘K go to month, era…] ⤴ ├────────────────────────────────┤
├──────────────────────────────────────────────────────────────────────────┤ ERA 3 of 5                     │
│ web.archive.org/web/20161015010634/stripe.com          Open in archive W │ Oct 2016 – Apr 2020 · 43 mo    │
│ ┌──────────────────────────────────────────────────────────────────────┐ │ 15 token months: 8 measured,   │
│ │                                                                      │ │ 7 reused · 28 image only       │
│ │              [ archived homepage, Oct 2016, 1440×900 ]               │ │                                │
│ │               "The new standard in online payments"                  │ │ "The new standard in online    │
│ │                                                                      │ │  payments"      chapter title  │
│ └──────────────────────────────────────────────────────────────────────┘ │                                │
│ OCT 2016   captured 15 Oct 2016 01:06 UTC · tokens measured · era 3 of 5 │ CHANGED (measured)             │
│ |◀  ◀  ▶  ▶  ▶|     Then/Now     Hero | Full                             │  Whitney SSm → Camphor         │
├──────────────────────────────────────────────────────────────────────────┤  ■#008CDD → ■#6772E5 primary   │
│ events    ·            ●A                ◐B              ○C        (S4)  │  6 px → 4 px radius            │
│ bands         ⟦░⟧           ⟦░░⟧             ⟦░⟧              ⟦░⟧        │                                │
│ barcode  ▐████│███████████│██████████████│████████████████████│███▌┊NEXT┊│ WHY ▭ No dated event found     │
│ sampled  ▮ ▮ ▮ ▮ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮    │   between 15 Jul–15 Oct 2016   │
│ heirloom           ════════ blurple · since Oct 2016 · 3 of 5 eras ═════ │ WHEN Switched 20–21 Sep 2016   │
│ axis    2012    2014    2016▲    2018    2020    2022    2024   2026 ║   │ Receipts ▸                (S4) │
│                         playhead                              Today      │                                │
├──────────────────────────────────────────────────────────────────────────┤ KEPT  white surface · wordmark │
│ Lens: Colour Type Shape Motion Icons Logo Words │ Rebrand 3 Redesign 1 ⋯ │ ■■■■■ Camphor · 4 px           │
│ (index rows continue below, see 3)                                       │ [Copy ▾ CSS]   All tokens →    │
└ provider ours · screenshots monthly 2016–2026, quarterly before · tokens quarterly · schema v0 · Method ──┘
```

### 2. The spine, close up (every row it can show)

```
           2013                2014                2015                2016
           Q1   Q2   Q3   Q4   Q1   Q2   Q3   Q4   Q1   Q2   Q3   Q4   Q1   Q2   Q3   Q4
events     ·                        ◐B                                          ●A        grade glyph at its day (S4)
interlude            ◇ campaign                  ¶ repositioning                          off the era track
bands                     ⟦░░░⟧                                         ⟦░░░⟧            last old capture → first new
barcode   ▐▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│R██████▒▒▒▒████████░░░░▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│R█████
            measured        │      reused   held   gap               │   break: stroke = confidence,
                            │      (hatch)         (static)          │   letter = kind (R D F P C O), ≠ = disagreement
markers              ↺ reverted          · noise           m minor                        shape-coded, never colour only
sampled   ▮   ▮   ▮   ▯   ▮   ▯   ▮   ·   ·   ▮   ▮   ▮   ▮▮▮▮▮▮▮▮▮▮▮▮                    ▮ measured ▯ reused · image only
heirloom  ═══════ white (neutral, never headlines) ══════════════════════════════════════
axis      ┴────────────────────┴────────────────────┴────────────────────┴───────────
          inside a band, unknown months draw neutral, never the old colours
```

### 3. Scrolled down: the logbook under a pinned spine

```
┌ ▣ Oct 2016 · era 3 of 5   |◀ ◀ ▶ ▶ ▶|   ▐███│██████│████████│████████████│██▌┊NEXT┊   (pinned deck) ┐
│ Lens ▾ │ Rebrand 3 · Redesign 1 · Refresh 1 │ Confidence: any │ Noise ○ │ Newest first ▾ │ Density ▾ │
├───────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ┊ NEXT · predicted · undated                                         Not predicted yet (S5)         ┊ │
├───────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ CH 5   Apr 2026 – now     "Financial infrastructure to grow your revenue"                             │
│        ■■■■■ Söhne · small radius · token months: 3 measured · 4 reused        Copy ▾    Then/Now     │
├───────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ BREAK  Apr 2026 · F refresh · medium         between 15 Jan and 15 Apr 2026 · 90 days                 │
│ ┌─────────── THEN · Jan 2026 ──────────┐ ┌─────────── NOW · Apr 2026 ───────────┐ CHANGED (measured)  │
│ │           [ hero ]                   │ │           [ hero ]                   │ ■#635BFF → ■#533AFD │
│ │                                      │ │                                      │ KEPT Söhne · white  │
│ └──────────────────────────────────────┘ └──────────────────────────────────────┘                     │
│ WHY  ○C  Came with a rebuild on Next.js, first seen 15 Feb 2026.                                (S4)  │
│ WHEN Between 15 Jan and 15 Apr 2026                                                                   │
│ ┌ Claude's reading · claude-opus-5-5 ── refreshed · layout reflowed ──────────────┐ Receipts ▸ Proof ▸ │
├───────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ CH 4   Jul 2020 – Jan 2026    "Payments infrastructure for the internet"   echo of Apr 2016           │
│ ...                                                                                                   │
└───────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4. Then/Now at a break (`/stripe.com/break/2016-10`), swipe mode with the token diff

```
┌ Then/Now ─────────────────── 1 2-up  [2 swipe]  3 onion  4 difference     pair: opening ▾      Esc ┐
│ THEN  Jul 2016 · tokens copied from Apr 2016         ┃         NOW  Oct 2016 · tokens measured      │
│ ┌────────────────────────────────────────────────────┃──────────────────────────────────────────────┐ │
│ │   old homepage (left of the divider)               ┃   new homepage (right of the divider)        │ │
│ │                                                 ◀ drag ▶                                          │ │
│ └────────────────────────────────────────────────────┃──────────────────────────────────────────────┘ │
│ hold F flash Then   , . move divider   P pin a moment   Shift+P swap sides   S share PNG               │
├ DIFF (matched by token identity) ─────────────────────────────────────────────────────────────────────┤
│ primary   ■ #008CDD → ■ #6772E5          type    Whitney SSm 300 · 38 px → Camphor 400 · 40 px        │
│ accent    ■ #24B47E   kept               shape   radius 6 px → 4 px · depth 2 → 3                     │
│ surface   □ #FFFFFF   kept               motion  slow 770 ms → fast 100 ms · hover lift added         │
│ [Copy Then tokens]  [Copy Now tokens]  [Copy diff as Markdown]  [Share PNG, honesty marks burned in] │
└───────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 5. Zoomed into one break on a day axis (Z3, filled by Stage 4)

```
Z3 · break Oct 2016                                                         Shift+Z fit · Esc back
           Jul 2016              Aug 2016               Sep 2016               Oct 2016
captures  ▲╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷○╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷○╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷╷▲
          picked 15 Jul (old)    our Aug render          our Sep render                picked 15 Oct (new)
band      ⟦░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ 92 days ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░⟧
probes                         ✕ old        ✕ old     ✕ old ✕ new  ✕ new                     bisection, 5 fetches
switch                                                     ┃ 20–21 Sep 2016
dated by                                                   ▲ Hacker News post 20 Sep (when, never why)
```

### 6. Rail, Tokens tab (copy anything, see where each value came from)

```
┌ Tokens · Era 3 · Oct 2016 – Apr 2020 ───── scope: [era] month range ─┐
│ ROLES     value        source                                        │
│ primary   ■ #6772E5    ◆ Claude's pick (style pass), measured palette │
│ cta       ■ #3ECF8E    measured                                       │
│ accent    ■ #24B47E    measured                                       │
│ surface   □ #FFFFFF    measured                                       │
│ text      ■ #8898AA    ◆ Claude's pick                                │
│ PALETTE   ■■■■■■■ by share                                            │
│ TYPE      Camphor 400 / 300 · humanist · self-hosted                  │
│ SHAPE     radius 4 px · shadow depth 3                                │
│ MOTION    fast 100 ms · ease · hover lift                             │
│ ICONS     icon font 16 px · 4 families                                │
│ LOGO      wordmark (svg)                                              │
│ ──────────────────────────────────────────────────────────────────── │
│ Copy as  [CSS] [Tailwind] [Design tokens] [JSON] [Agent brief]        │
│ npx brandlore tokens stripe.com --era 2016-10 --format css      ⧉     │
└──────────────────────────────────────────────────────────────────────┘
```

### 7. Lanes view (the editor-style rack for power users)

```
LANES · preset Essentials ▾       2012      2014      2016      2018      2020      2022      2024      2026
master (barcode)    ▐████│███████████│██████████████│████████████████████│███▌┊
hero filmstrip      ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢  ▢
primary             ■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■
type heading        Whitney ──────────────┤ Camphor ──────────────┤ Söhne ──────────────────
logo                ●─────────────────────────────────────────────────────────────────────
words               "Payments infra…" ¶   "The new standard…"  ¶ "Payments infra…" (echo)
events              ·               ●A               ◐B                               (S4)
heirlooms           ═══ white ════════════  ═══ blurple since Oct 2016 ═══════════════════
archive health      ▁▂▃▅▇██████████████████████████████████████████  ! incoherent CSS 2014
+ lane  Motion · Icons · Shape · Voice · Stack · Cast (needs Stage 4)
↑ ↓ focus a lane (sets the lens)   Alt+↑ ↓ reorder   [ ] next break in the focused lane
```

### 8. Past today: the predicted next era (`/stripe.com/next`, Stage 5)

```
┌──────────────────────────────────────────────────────────────────────┬ Next ─────────────────────────┐
│ ┊ Predicted · template render, not the brand's page · generated …   ┊│ TOKENS (predicted, dashed)    │
│ ┊ ┌──────────────────────────────────────────────────────────────┐  ┊│ ■■■■■ …   Copy ▾ (flagged)    │
│ ┊ │           [ predicted next-era mockup, 1440×900 ]             │  ┊│ KEPT      blurple · Söhne     │
│ ┊ └──────────────────────────────────────────────────────────────┘  ┊│ BORROWED  ▁▃▅▇  n of N sites  │
│ NEXT · undated        Takes  [1]  2  3     ← → flip the critic's rounds │ IGNORED   ▇▅▃▁                │
├──────────────────────────────────────────────────────────────────────┤ GROUNDED IN  3 brands ▸       │
│ barcode  ▐███│██████│████████│████████████│██▌ Today ║┊ NEXT ┊        │ BACKTEST  vs the hidden era   │
│ heirloom ═══════════════════════════════════════════╪═ ═ ═ kept      │           and a trend baseline│
└──────────────────────────────────────────────────────────────────────┴───────────────────────────────┘
```

### 9. Phone (390 px)

```
┌ 390 px ───────────────────────┐
│ stripe.com · 5 eras    ⌕   ⤴  │
│ ┌───────────────────────────┐ │
│ │      [ hero 390×244 ]     │ │   swipe ← → jumps a break
│ └───────────────────────────┘ │
│ ‹   OCT 2016 · measured    ›  │   ‹ › steps a month
│ ▐██│████│██████│████│█▌┊N┊    │   64 px spine, quarters
│ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮        │   long-press opens a loupe
│ [colour ▾] ■■■■■■■■■■■■■■     │   one focus lane, swipe the chip
│ ┌ BREAK Oct 2016 · R ───────┐ │
│ │   [ swipe viewer ]        │ │
│ │   Whitney → Camphor …     │ │
│ │   ▸ Claude saw ▸ Receipts │ │
│ └───────────────────────────┘ │
├───────────────────────────────┤
│ ▔▔  Era 3 · 3 changes · Copy  │   bottom sheet: peek → half → full
└───────────────────────────────┘
```

### 10. States that must never look broken

```
A gap month on the stage                        The why line, every state (S4)
┌────────────────────────────────────────────┐   ●A   Stated, with the source's own words
│ ░▒░▒░▒░▒░▒░▒░ static ░▒░▒░▒░▒░▒░▒░▒░▒░▒░▒ │   ○A   Pending review (cannot name the era yet)
│  No readable capture: the archive shows    │   ◐B   Alongside {event} ({date})
│  an error page this month.                 │   ○C   Came with {X}, first seen {date}
│  [‹ Oct 2019 readable] [Apr 2020 readable›]│   ▭    No dated event found between {d1} and {d2}
└────────────────────────────────────────────┘   ▨    The archive is silent: 3 of 3 renders unreadable
                                                  ▭    Newsroom first crawled after the window
Unsampled month: no mark, plus the CLI line       ▭    Only rejected candidates (top 3 with the rule)
npx brandlore ingest https://airbnb.com           ─    Not explained yet
  --step monthly --from 2019-06 --to 2019-06
```


## The spec
**Scope.** The web app reads `data/<host>/brand-history.json`. The core CLI never draws UI. Commands use the binary name `brandlore`. Example values were checked against `data/stripe.com` and `data/airbnb.com` on 2026-10-31.

**Tags.** Each data field carries one tag saying where it comes from:

| Tag | Source |
|---|---|
| S3 | Already in `eras.json` |
| v0 | Built by `brand-history.json` v0 assembly: copied from the cache, or computed by pure code with no network |
| S1+ | A new Stage 1 or 2 capture field; needs a re-render |
| S4 | Stage 4 Explain |
| S5 | Stage 5 Predict |
| lib | A library shared by the core and the web, so the web never computes its own version |

---

## 1. The experience in one paragraph, and the core metaphor

### 1.1 The experience

You open a brand and you are inside a time machine.
- The stage shows the archived homepage. Under it runs the brand's barcode: one slice per month, painted in that month's measured colours.
- Drag the strip and the homepage changes under your hand.
- Each break in the strip is a rebrand. You can stop on it, hold F to see what it replaced, and copy its tokens.
- Scroll down and the strip stays pinned while the history becomes a logbook:
  - one row per era (a chapter, titled in the brand's own words);
  - one row per break: a before/after showing exactly which tokens moved, why it changed (or an honest "no event found"), and the archive capture two clicks away.
- The current era's tokens can be copied from the first screen in five formats.
- After today there is one dashed, undated slot: the predicted next era.
- One playhead drives every region, and every view has a URL.
- Every value on screen is in exactly one of four registers: measured, Claude's reading, cited, or predicted.

### 1.2 The metaphor: a time machine with a logbook

- **The machine** is the stage, the readout and the spine. It is for feeling and finding, and time is its only control.
- **The logbook** is the index rows and the rail. It is for judging, proving and taking. It reads like `git log` for a brand's look: chapters are entries, breaks are diffs, and tokens are what you take away.
- **How a designer would put it:** "You drag a strip made of the brand's own colours and the homepage changes under your hand. Every break is a rebrand you can hold to see what it replaced, and right below is the git log of the brand's look, with tokens I can paste into my agent."

### 1.3 Rules every surface follows

1. **One playhead.** Every region follows it. Nothing else holds a "current month".
2. **Looking never costs you your place.** Hover skims and holding F peeks. Only a click, a release or a key moves the playhead.
3. **Spectacle matches evidence.** How strong a transition is depends on confidence and change kind (§4.10).
4. **Four registers that never mix:**

   | Register | Look | Used for |
   |---|---|---|
   | Measured | Monospace values on a neutral surround (grey, chroma 0), no container | Tokens, scores, timestamps |
   | Reading | Inset panel headed "Claude's reading · {model id}" | Vision verdicts, voice tone, style class, `*_llm` swaps, minor-marker notes |
   | Cited | Quotation marks plus source, date and link | Headlines, quotes, events, prologue titles |
   | Predicted | Dashed border plus a "Predicted · not a capture" label | Everything under `next` |

5. **Thin data is drawn, not footnoted.** Gaps, bands, reuse, sampling and confidence are drawn wherever their subject appears, including PNGs. They cannot be switched off.
6. **Evidence is counted, not implied.** Every month count splits measured from reused: Stripe era 4 is "24 snapshots · 5 measured · 19 reused". Markers count measurements, not months.
7. **The client never decides.** Eras, chips, distances, change points, track identity, confidence and why lines all come from the file or from a lib. Filters change emphasis only: they never merge eras or recompute anything.
8. **Two clicks to the archive.** Any claim opens its evidence in one click and the public capture in two.
9. **Ten core keys.** Drag, click a break and copy cover the main path. Everything beyond the core keys is in ⌘K, and each palette entry shows its key.

### 1.4 Decisions this spec makes

| # | Conflict | Decision | Reason |
|---|---|---|---|
| 1 | Which direction leads | C's contracts, row model, registers and rail are the backbone. A's Travel stage is the first viewport of `/{host}`. B's lane rack is the Lanes view | SPEC asks for "one screen that feels like a time machine". product-direction says "the dial is the ride; barcode and cards carry the insight". Both judges agree |
| 2 | Document or time machine | One page with two zones: the stage on top, the index below, one playhead. Deep links to an era, break or token land on its index row | It answers SPEC's "not a document" without losing C's analysis |
| 3 | Era card, inspector or rail | One right rail with tabs Era · Tokens · Diff · Proof. Next replaces Era in the forecast state | Avoids duplicate surfaces |
| 4 | Band geometry | Bands run from `tsPrev` to `tsFirst` at day precision, at every zoom. `between` is never drawn | Airbnb 2014-10: `between` is 2014-08..2014-10, the last old capture is 20140715060522, and the Bélo switch is 16–17 Jul 2014 |
| 5 | Cadence | Break-to-break intervals from detected boundaries only. Stripe: 36, 45, 69 (n = 3). `eraMonths` (16, 34, 43, 67, 7) is never shown as an interval. Hand labels never feed product stats | A and B used 67 |
| 6 | Pin and anchor | Two separate states. The pin is the fixed "Then" for compare (P). The anchor is the distance baseline, defaults to now (A), is drawn only when a lens is on, and its row is labelled | Pin-as-anchor re-shaded the spine unexpectedly |
| 7 | Range and pair | A range is scope only (zoom, export, ride, grid). A pair is pin↔playhead or a break pair. "Compare range ends" is a separate action (Shift+C) | Keeps export scope and compare apart |
| 8 | Colour for rendered-only and unsampled months | Hold the previous measured palette; never colours sampled from screenshot pixels. Add an 8 px sampling row and a "Sampled months only" toggle | No unpipelined colour measurement, and no empty comb |
| 9 | Slice weighting | Palette by share with a 20% primary floor and a legend. Area weighting is dropped | Stripe era 4's `#635BFF` has share 0.069 and area 0.0002 |
| 10 | Era tint and period frame | Both off by default. The tint appears only on the Present backdrop, where no swatches are shown. The frame is a setting. The `if_` URL is a caption above the stage | Colour judgement |
| 11 | Per-lane keyframes | Not shipped. With a lens on, `[ ]` stops at breaks that have a chip in that dimension, plus core-flagged minor and transient months | New thresholds would need the held-out protocol first |
| 12 | Peek and flicker keys | One key, F. Hold shows Then; tapping blinks at your own pace; optional auto-flicker while held, at most 2.5 Hz, off by default. `\` is dropped | Works on any layout; WCAG 2.3.1 |
| 13 | J/K | Shuttle only. There are no list-navigation keys; the index follows `[ ]` and native scroll | One meaning per key |
| 14 | Index order | Newest first; keys always follow time; an order toggle | Puts the current era next to the stage |
| 15 | Compare digits | 1 2-up · 2 swipe · 3 onion · 4 difference. Swipe on first use, then the last mode is remembered per user and kept in the URL | Research map |
| 16 | Range keys | I / O, and X sets the range to the era | Editor convention |
| 17 | Key binding | By physical key (`event.code`), with labels from the layout map. Single-key shortcuts can be turned off | Non-US layouts; WCAG 2.1.4 |
| 18 | Phone gestures | Swiping the stage jumps a break; ‹ › steps a month; a loupe for scrubbing | 2 px per month is not a finger target |
| 19 | Unreadable sides | A named skip chain, plus a readability part in confidence supplied by the core | Airbnb era 11 has no readable after side for 21 months |
| 20 | Phone lanes | One focus-lane row; never hidden outright | Most share links land on phones |
| 21 | Peers | Later, at about 15 brands. Not in the v1 navigation | 4 brands are a panel, not an industry |
| 22 | Charging up on the hosted site | Never faked. Local only, through `brandlore serve` | Honesty |
| 23 | Honesty marks in PNGs | Locked on, with no toggle | Shared images travel without context |

---

## 2. Information architecture

### 2.1 Objects and ids

These ids are used in URLs, `sel=`, flags and the review queue.

| Object | Key | Selection id |
|---|---|---|
| Moment | `(host, YYYY-MM)` | `month:2016-08` |
| Capture | `(host, 14-digit timestamp)` | `capture:20161015010634` |
| Era | Its **start month**, never its index (indexes renumber on reruns) | `era:2016-10` |
| Break | Its era's start month | `break:2016-10` |
| Why | Its break | `why:2016-10` |
| Marker | Kind plus month | `marker:transient:2023-07` |
| Track | Stable id from the core | `track:t:colour:blurple` |
| Token value | Role plus month | `token:primary@2020-07` |
| Next | — | `next`, `next:round:2` |

### 2.2 Selection model

There are eight states; six of them are stored in the URL.

| State | Meaning | Set by | Cleared by | URL | Drawn as |
|---|---|---|---|---|---|
| **Playhead** | The committed month. Everything follows it | Click or release, steps, jumps, go-to, scroll-spy (§3.6) | Never; it always exists | Path month; omitted means latest readable | A 2 px line through every spine row, capped "Oct 2016 · 15 Oct" |
| **Skim** | Hover preview | Pointer over the spine | Pointer leaves | Not stored | Skim card above the spine. The stage does not change |
| **Peek** | Then is shown while held | Hold F; long-press on touch | Release | Not stored | Stage image swapped, corner label "THEN · Jul 2016" |
| **Pin** | The fixed "Then" month for compare | P, Alt+click a column, "Pin as Then" | P on the pin, Esc | `pin=2016-07` or the pair path | Flag "Then" in the band row |
| **Range** | In and out points: scope for zoom, export, ride, grid | I / O, Shift+drag on the spine, X (era) | Esc | `range=2016-10..2020-04` | Bracket in the band row, plus a chip "Range · 43 months · 8 measured · 0 gaps" |
| **Anchor** | Distance baseline for the lens distance row | A at the playhead | A on the anchor resets it to now | `anchor=2020-07`; default `now` is omitted | Flag "Anchor" in the band row, only when a lens is on |
| **Lens** | One dimension in focus | D chord, a filter chip, a chip's component label, a lane header | D D, Esc | `lens=type` (`role=cta` for colour) | A lens row on the spine (§4.4) |
| **Selection** | One object shown in the rail | Click or Enter on an object | Esc | `sel=break:2016-10` | 2 px outline |

**Precedence.**
- The rail shows the selection if there is one, otherwise the playhead's era.
- Skim never changes the stage or the rail.
- Peek changes only the stage image, and only while held.

**Pair resolution** for C, the compare action:
1. An explicit pair route.
2. Otherwise, pin ↔ playhead.
3. Otherwise, the break that opened the playhead's era. In the first era, use the first break. On a single-era brand, use first readable month ↔ latest readable month.

Shift+C compares the two ends of the range.

### 2.3 Routes

| Route | Opens |
|---|---|
| `/` | Home: preset gallery and URL field |
| `/{host}` | Travel stage at the latest readable month; Era tab open; ride cued but not playing |
| `/{host}/{YYYY-MM}` | Playhead on that month. A month with no folder resolves per §4.2 and shows "asked → showing" |
| `/{host}/{YYYY-MM-DD}` | Resolves to its month. If the day falls inside a band, opens the Z3 break window |
| `/{host}/{YYYY-MM}?ts=20161015010634` | Z4 month view with that capture selected |
| `/{host}/era/{start}` | Index scrolled to that chapter row; stage scrolled away; Era tab |
| `/{host}/break/{start}` | Then/Now overlay on that break, opening pair; Diff tab |
| `/{host}/{then}...{now}` | Then/Now overlay on a free pair |
| `/compare/{hostA}@{A}...{hostB}@{B}` | Cross-brand pair, with a provider banner if needed |
| `/{host}/next` | Forecast state (§6.5) |
| `/{host}/story` | Story view, server-rendered and indexable |
| `/{host}/embed` | Embed (§8.5) |
| `/method` | Scoreboard and limits |
| Any route + `.json` | Its slice of `brand-history.json` |
| Any route + `.png` | Its share image, which is also its OG image |
| Any route + `.md` | Agent brief for era and break routes; quoted Markdown for others |
| `/{host}/era/{start}.tokens.{css,tw.css,dtcg.json,json,brief.md}` | Token endpoints (lib) |

**Stale era links.** After a rerun, an era start may move. The link redirects to the era that contains that month and shows a banner: "This link pointed to an era starting 2022-01; after a rerun that month is in era 9 (2020-10 → 2022-04)."

**Mapping to the five screens in product-direction:**

| Screen | Here |
|---|---|
| Home | `/` |
| Timeline | `/{host}` (Travel plus Index) |
| Then/Now | The viewer, in place or as the overlay at `/break/{start}` |
| Tokens drawer | The rail's Tokens tab |
| Compare | Later, as the Peers view |

### 2.4 Query parameters

Defaults are left out of the canonical URL.

| Param | Values | Default |
|---|---|---|
| `view` | `travel`, `grid`, `lanes`, `words`, `present` | `travel` (the stage-plus-index page) |
| `order` | `new`, `old` | `new` |
| `density` | `compact`, `comfortable`, `full` | `comfortable`; `compact` when there are more than 6 eras |
| `lens`, `role` | `colour`, `type`, `shape`, `motion`, `icons`, `logo`, `layout`, `words`; `role=` primary…text | none |
| `pin`, `range`, `anchor`, `sel` | §2.2 | none |
| `kinds`, `conf` | Break kinds shown; confidence floor | all; none |
| `noise` | `1` shows transient and minor marks | `0` (banner counts them) |
| `axis` | `cal`, `era` | `cal` |
| `zoom` | `2016-01..2017-12`, `era:2020-07`, `break:2016-10`, `month:2016-08` | fit |
| `sampled` | `1` draws unsampled months neutral | `0` |
| `mode`, `d`, `op`, `basis`, `src`, `y` | Viewer: mode; divider 0–1; onion opacity; `opening`, `plates`, `switch`; `hero`, `full`; full-page scroll px | `swipe`, 0.5, 0.5, `opening`, `hero`, 0 |
| `tab`, `scope`, `fmt` | Rail tab; token scope `era`, `month`, `range`; export format `css`, `tw`, `dtcg`, `json`, `brief` | `era`, `era`, last used |
| `lanes` | Lanes view order and visibility, e.g. `master,hero,colour,type,logo` | Essentials preset |
| `ride` | `cued` | Set by presets |

`notation` (hex, OKLCH, RGB) is a local setting. It is never in the URL, so shared links stay stable.

### 2.5 History, undo and Esc

**Places use browser Back and Forward.**
- `pushState` on committed navigation: click or release on the spine, `[ ]` jumps, palette go, opening a break, a pair or a view, and changing brand.
- `replaceState` during scrubbing and stepping. Arrow steps within 1 s coalesce into one entry.
- Divider, opacity and zoom changes never add entries.
- Back restores the index anchor row and its pixel offset.

**View edits use ⌘Z and ⌘⇧Z.**
- A separate stack of 50 per session.
- Covers pin, range, anchor, lens, filters, noise, axis, density, order, lane layout and basis.
- Each undo shows a toast, for example "Undid: cleared pin".

**Esc** closes one layer at a time, in this order: popover → palette → Proof card (pops one) → Then/Now → range → pin → lens → zoom.

**Flags** are never undone by Back. A flag shows a 5 s undo toast; after that it can be withdrawn from "My flags".

---

## 3. Layout regions

### 3.1 Desktop, 1280 px and wider (reference 1440×900)

```
┌ Top bar 48 ───────────────────────────────────────────────┬ Rail 380 ─────────┐
├ Caption 20: web.archive.org/web/20161015010634/stripe.com ┤ Era│Tokens│Diff│Proof│
│ Stage: hero 1440×900 fitted (≈ 930×580)                   │                   │
│ Readout 72 (3 lines) · transport                          │  (rail is sticky  │
├ Deck (sticky once the stage scrolls away) ─────────────────┤   for the whole   │
│  mini readout 40 · spine 138                              │   page)           │
├ Filter bar 36 (sticky) ───────────────────────────────────┤                   │
│ Index rows: Next · Ch 5 · Break 2026-04 · Ch 4 · … · Ch 0 │                   │
└ Provenance footer 24 (fixed) ─────────────────────────────┴───────────────────┘
```

| Region | Size | Contents and behaviour |
|---|---|---|
| **Top bar** | 48 | Favicon from the latest readable capture, then host and `brandName`. Header stat: "5 eras since Apr 2012 · last break Apr 2026, 6 months ago". View switcher: Travel · Grid · Lanes · Words · Story · Present. A ⌘K field: "Go to a month, era, token, event or action". Share. A ⋯ menu: Download `brand-history.json`, Schema, Method, Flag, Settings. Scrolls away with the stage. |
| **Caption** | 20 | The `if_` capture URL in low contrast, and "Open in archive (W)". Replaces the period browser frame (frame is off by default). |
| **Stage** | Fills the column; 16:10; at most 1:1 | The hero, or a state panel (§4.2). Overlays: state banner, compare split, peek label, zone outline for the lens (only when zone boxes exist). The backdrop is neutral. |
| **Readout** | 72 | **Line 1:** "OCT 2016", 40 px tabular figures. **Line 2:** "captured 15 Oct 2016 01:06 UTC · tokens measured · era 3 of 5". **Line 3:** appears only after a snap, e.g. "asked 12 Jun 2019 → showing Jun 2019"; it stays 4 s, then becomes an ⓘ dot. **Transport:** `|◀ ◀ ▶ ▶ ▶|` (break, month, play, month, break), Then/Now, mode buttons 1–4 (only in compare), Hero/Full, Open in archive. |
| **Deck** | 40 + 138 | **Mini readout:** 64×40 thumbnail, date, state, transport. It appears only once the stage has left the viewport. **Spine** rows from top to bottom:<br>– header stat 20<br>– event lane 12 [S4]<br>– interlude lane 12<br>– band row 10<br>– barcode 48<br>– sampling row 8<br>– heirloom lane 10<br>– axis 18<br>– lens row 24, only with a lens<br>A minimap row of 12 appears above the header when zoomed in. Lanes with no data collapse to 0 and are listed greyed under "+ lanes" with the reason ("needs Stage 4"). The track is about 1012 px, so about 5.7 px per month for Stripe's 178 months. The Today marker is followed by the 56 px Next slot. |
| **Filter bar** | 36 | Lens chips. Break kinds with counts ("Rebrand 3 · Redesign 1 · Refresh 0"). Confidence floor. "Noise 1" toggle. Order. Density. Axis. |
| **Index** | Scrolls | Rows (§3.5). The reading line is at 35% of the viewport height. |
| **Rail** | 380; resizable 320–520; collapses to a 48 px tab | Tabs (§3.6). |
| **Footer** | 24, fixed, never hidden | "provider ours · screenshots monthly 2016-01..2026-10, quarterly before · tokens quarterly · detected 2026-10-31 · schema brand-history v0 · Method". The same string is burned into every PNG. |

### 3.2 1024–1279 px

- The rail floats over the right edge of the content column and collapses to its tab after the first scrub. Opening it pushes nothing.
- Spine track: about 870 px.

### 3.3 Tablet, 600–1023 px

- Stage at full width; the rail becomes a 360 px right overlay toggled by T.
- The event and interlude lanes merge into one 14 px marker row.
- The view switcher moves into ⌘K and the ⋯ menu.

### 3.4 Phone

**Portrait, under 600 px**, stacked from top to bottom:
1. Top bar 44: "stripe.com · 5 eras · last Apr 2026", search icon, share.
2. Stage at full width: 390×244.
3. Readout row 56: ‹ date ›, and line 2 shortened to its state word.
4. Spine 64: band row, barcode 40, sampling row 8, axis. Markers appear as glyphs above the barcode. At 390 px a month is about 2 px; below 2 px, months aggregate to quarters (§4.4).
5. One focus-lane row 32. A lane chip at its left; swipe the chip to change lane. Shows the lens encoding, with no anchor row.
6. Index as cards. Each break card has a full-width swipe viewer, then measured chips, then collapsed "Claude saw" and receipts.
7. The rail becomes a bottom sheet:
   - peek, 96 px: era title, three chips, Copy;
   - half: Tokens;
   - full: Proof.

**Landscape** is Present: stage, spine and readout only.

Grid shows two columns. Desktop-only state in a shared link (lane order, anchor row) falls back to the nearest supported view with the note "Opened without lanes: wider screen needed".

### 3.5 Index row anatomy

The rows run in this order (newest first):
Next → Chapter N → Break N → … → Chapter 1 → Prologue (chapter 0).
With `order=old` the order is reversed.

**Index header** (one line at the top of the index):
- Before Stage 4: "Why: 11 breaks · not explained yet (Stage 4 not run)".
- After Stage 4, for example: "Why: 1 cited · 8 no event found · 2 archive silent".

This turns repeated "none" lines into a stated pattern, not noise.

**Chapter row, Comfortable density**

1. **Header.** `Ch 4` · era name in small caps (only when its basis is not the title) · `Jul 2020 – Jan 2026 · 69 months to the next break` · `24 snapshots: 5 measured · 19 reused · 0 gaps`.
2. **Title (h2).**
   - The quoted chapter title with its basis, e.g. `"Payments infrastructure for the internet"` · opening headline.
   - Tags: `continued`, `echo of 2016-04`.
   - Subtitles with their months.
   - Before S4, the opening headline from v0 `months[].headline` is used, marked `opening headline`. Without one: "Untitled (no headline captured)".
3. **Plate.**
   - 480×300 image of `plateMonth`, labelled "Plate: Apr 2023 · captured 15 Apr 2023".
   - ‹ › on the plate steps through the era's months and moves the playhead.
   - When the playhead is not on the plate month, the label reads "Showing Jan 2018 (plate: Apr 2017)".
4. **Token strip.**
   - Five role swatches, each with its hex printed underneath.
   - Type: `Söhne (sohne-var) · Klim · variable 300–700`.
   - Shape: `4 px · depth 3`.
   - Motion: `fast · ease`, or `? not measured`.
   - Icon format and the logo thumbnail.
5. **Kept.** Heirloom chips that reach this era [v0 colour], or "Heirlooms not computed yet".
6. **Voice.** Headline and subhead quotes (cited register), then a reading panel with the tone tags.
7. **Cast** [S4]. Names in and out, or "No logo wall detected".
8. **Filmstrip.**
   - Collapsed: "24 snapshots · 19 reused · show".
   - Expanded: 120×75 thumbnails, each with a status glyph. Transient, minor and interlude footnotes sit inline at their month.
9. **Actions.** Copy tokens ▾ · Open tokens · Pin as Then · Share · ⋯ (Flag, `.json`, `.md`).

**Break row, Comfortable density**

1. **Header.**
   - `Break · Oct 2016` · `Measured: rebrand · Claude saw: rebranded · high`, plus a mini confidence bar.
   - A `≠` badge when the measured kind and the seen kind disagree.
   - **When:** "Between 15 Jul and 15 Oct 2016 · 92 days", or "Switched 20–21 Sep 2016" [S4].
2. **Pair (left 60%).**
   - Inactive rows show a static 2-up of the two 480×300 tiers.
   - The active row (the one at the reading line) becomes an interactive swipe.
   - "Expand" opens the Then/Now overlay.
   - Side labels: `Then · Jul 2016 · 15 Jul 00:16` and `Now · Oct 2016 · 15 Oct 01:06`.
3. **Evidence column (right 40%), in this fixed order:**
   1. Measured chips, by contribution.
   2. Signature changes (motion, icons), labelled "not scored".
   3. Claude saw (reading).
   4. Kept.
   5. Shipped together [S4].
   6. Why, then When, then Receipts ▸.
   7. Links to both captures and the event.
4. **Footer.** Copy diff as patch ▾ · Share Then/Now · Pin this pair · Flag.

**Compact rows** read like `git log --oneline`:
- `Ch 4 · 2020-07→2026-01 · "Payments infrastructure for the internet" · ■■■■■ · Söhne · 4 px · 5/19 · [Copy]`
- `▌2020-07 Rebrand · high · Camphor → Söhne · #6772E5 → #635BFF · — no event found`

**Full rows** add blame labels, open receipts, the confidence parts and the open filmstrip. Clicking a row header toggles its own density.

**Filtered break:** `Break 2017-04 · redesign · low (filtered)`, one line, greyed.

**Next row and Prologue row:** see §6.5 and §6.3.

### 3.6 Rail tabs

| Tab | Contents |
|---|---|
| **Era** (default) | **Header:** "Era 3 of 5 · Oct 2016 – Apr 2020 · 45 months to the next break · 15 snapshots: 8 measured · 7 reused". When the playhead is not at the era start: "you are at Mar 2018, 17 months in".<br>**Then:** name line (if any); the title; "Measured · Claude saw · confidence"; Changed (up to 3 chips, "+n"); Why and When (§6.2); Kept; a token preview (5 swatches, heading face, radius, Copy ▾, All tokens).<br>**Collapsed sections:** Voice, Cast, Shipped together, Motion and icons, Insights (with caveat flags), The homepage said.<br>**Divergence line**, when the playhead month's own tokens differ from the era's: "Jul 2023 differs from the era: primary #0A2540 (transient, measurement noise)". |
| **Tokens** (T) | §5.6 |
| **Diff** | Opens automatically in compare and on break selection. Token diff by identity (§5.6, K8) |
| **Proof** (R) | A stacked inspector with a breadcrumb and ‹ back. Card types: value, capture, break confidence, why receipts, fact (§5.5) |
| **Next** | Replaces Era in the forecast state (§6.5) |

---

## 4. Time model

### 4.1 Axis and slots

- **Slots.** One slot per calendar month in the rendered window: Stripe 178 (2012-01..2026-10), Airbnb 178, Linear 94.
- **Scale.** Linear in calendar months. Gaps are never compressed.
- **Stepping.** Lands on any slot that has a folder, including gaps; it skips unsampled slots (§5.1).
- **Resolution chip** in the axis corner. It states the screenshot and token resolution for each stretch, e.g. "Screenshots quarterly 2012–2015, monthly 2016–2026 · tokens quarterly". The data is v0 `resolution[]`.

### 4.2 Month state vocabulary

Each slot has exactly one state. The same vocabulary is used on every surface and in every PNG.

| State | Source | Barcode slice | Sampling row (8 px) | Stage | Readout line 2 | Default compare side | Pinnable |
|---|---|---|---|---|---|---|---|
| `measured` | Extracted with its own tokens | Own palette | Full filled tick | Hero | "tokens measured" | Yes | Yes |
| `reused` | `reusedFrom` set (Stripe: 32 of 60 extracted months) | Source palette with a 45° hatch in its own colours at ±8% lightness | Full hollow tick | Hero | "tokens copied from Apr 2024 (same CSS fingerprint)" | Yes, labelled | Yes |
| `image_only` | Rendered, not extracted (Stripe: 85) | Previous measured palette, held; dotted top edge from Z1 | 3 px tick | Hero | "image only · tokens from Jul 2016 / Oct 2016" | Yes, labelled; chips use the nearest measured month on that side | Yes |
| `unsampled` | No folder at this step | Previous palette, held, with no mark; drawn neutral 20% grey when `sampled=1` | None | Neutral panel: "Not rendered at this step · nearest Apr 2019 and Jul 2019", plus the CLI line `npx brandlore ingest https://airbnb.com --step monthly --from 2019-06 --to 2019-06` | "not sampled" | No | No |
| `gap` | Attempted and failed; 16 reasons | Still greyscale static (deterministic) | Hatched | Static texture, the reason in words, and nearest readable months as buttons. Never a broken image | "no readable capture: error page" | Never | Refused (§5.3, P8) |
| `gap`, retryable | `archive_error` | Static plus a ↻ corner | Hatched | Same, plus the `--recheck` line | "archive error · retryable" | Never | Refused |
| `skeleton` | v0 from `placeholderBoxes` where recorded (Airbnb 2022-07: 59, 2023-01: 31, 2023-07: 57). Older renders need S1+ | Static with a dotted outline | Hatched plus ! | Hero with the banner "Loading skeleton: 59 placeholder boxes" | "capture is a loading skeleton" | Never | With a warning |
| `suspect` | `brokenMonths`, broken render | Palette with a 2 px amber right edge and a ! cap | Tick plus ! | Hero with a banner quoting the note: "Sorry, something went wrong" | "capture may be broken" | Never; the skip chain is named (§5.3) | With a warning |
| `prologue` | Before the identity start | Folded into the prologue block (§4.9) | — | Title card | "before brand start" | Never | No |
| `outside` | After the brand start but before the window | Truncation stub | — | — | — | Never | No |
| `predicted` | `next` | Dashed 56 px Next slot | — | Mockup with a "Predicted · not a capture" bar | "NEXT · undated" | Only against the current era | No |

**Client-only state.** If the app gets a 404 on an image asset, the stage shows a neutral panel: "Image missing from this cache", the path, and an Open in archive link. This is never the static texture, and it is never a month state.

### 4.3 Slice encoding

- **Default (palette by share).**
  - Top palette entries are stacked by `share`, dark to light (OKLCH L).
  - Entries under 3% merge into a neutral "other".
  - The primary always gets at least 20% of the height.
  - Legend (hover ⓘ on the barcode): "Slice: top colours by share on the page; primary shown at least 20% tall".
- **Alternatives** (setting `bar`):
  - `roles`: 5 equal bands for primary, cta, accent, surface and text.
  - `primary`: one colour.
- No overlay ever tints, dims or recolours a slice. Highlight and distance draw in their own rows.

### 4.4 Zoom levels

There is one source of truth: `zoom=` in the URL.
- The minimap brush and the keys write it.
- Scroll-spy never writes it.
- Widths below assume a 1012 px track.

| Level | Domain | Px per month | What is drawn | Enter | Exit |
|---|---|---|---|---|---|
| **Z0 History** | The whole window, plus the prologue block and the Next slot (outside the domain) | 5.7 (Stripe) | Year ticks. Era labels: number plus short title when the span is at least 64 px; number at 16–63 px; a dot below 16 px with a 24 px hit target. Breaks, bands, notches. **Aggregation:** under 2 px per month, columns become quarters; under 2 px per quarter, years. An aggregate shows its dominant slice. Any gap, skeleton or suspect month inside forces a hatched or amber cap. Break lines are always drawn at their exact positions | Default; Shift+Z; double-click empty spine | — |
| **Z1 Era or range** | One era plus 10% of each neighbour, or the range | 8–60 | Month ticks every 3 to 12 months; minor ticks; amber edges; dotted held edges; a thumbnail on skim | Click an era label; Z | Shift+Z |
| **Z2 Filmstrip** | About 12–24 months | 64–120 | A thumbnail above each rendered month's slice (from the sprite), a status glyph per month, and values in the lens row | Keep zooming in | Shift+Z |
| **Z3 Break window** | `tsPrev − 30 d` to `tsFirst + 30 d`, on a **day** axis | ~10 px per day | Every archive capture as a 1 px tick, with picked captures bold. Rendered image-only months inside the band are filled and steppable (Stripe 2016-08 and 2016-09). Probes and the switch tick [S4]. Events and interludes at day position [S4]. Before S4, only the two picked captures and "92 days" | Z on a break; double-click a band; a day URL inside a band | Shift+Z, Esc |
| **Z4 Month** | One month, with its neighbours peeking in | ~33 px per day | All captures that month: picked filled, others hollow, bisection pair outlined [S4]. Clicking a capture we did not render opens a card: "Not rendered by Brand Lore · Open in archive". Reused months draw an arrow to their source. The status reason | Double-click a column; `?ts=` | Shift+Z, Esc |

**Zoom inputs:** ⌘ or Ctrl plus wheel, pinch, and + / −. Pointer zoom is anchored at the pointer; key zoom keeps the playhead fixed. Z3 and Z4 use lazy `captures/{YYYY-MM}.json` [v0 from `cdx.json`].

### 4.5 Axis modes

- **Calendar** (default).
- **Equal-era** (E): every era gets the same width, and months are linear inside each era.
  - Year ticks become compressed and irregular.
  - A persistent chip reads "Equal eras: time not to scale". It is burned into PNGs.
  - The prologue and Next keep their fixed widths.
  - The app suggests this mode once per brand, with a dismissable toast, when the median era label width is under 12 px. Airbnb's eras of 1 to 34 months are the case it is for.

### 4.6 Breaks and bands

- **Band.** A 40% neutral bracket in the band row. It runs from `tsPrev` (the last readable capture before the break) to `tsFirst` (the first readable capture of the new era), at day precision inside the month columns.
  - Hover: "Changed between 15 Jul and 15 Oct 2016 (92 days) · 3 captures, 0 unreadable".
  - When a side was skipped, the band widens to the readable captures. Airbnb 2020-10's band runs from Oct 2019 (about 366 days) and reads "4 of 6 captures unreadable".
- **Break line.** It goes through the barcode at the switch day when one is known [S4]. Otherwise it sits at the left edge of the first readable month's column.
  - Stroke by confidence: high is 2 px solid, medium 1 px solid, low 1 px dashed.
  - A kind letter sits above: R rebrand, D redesign, F refresh, P repositioning, C campaign, O owner change.
  - `≠` is added when the measured and seen kinds disagree (Airbnb 2013-10: measured rebrand, Claude saw refreshed).
  - The stroke and the transition use the **weaker** of the two kinds.
- **Clusters.** Breaks whose 24 px hit targets overlap merge into a badge with a count. Airbnb 2017-01 and 2017-04 are about 17 px apart at Z0. Zooming splits the badge; clicking it zooms to fit those breaks.
- **Filtered breaks.** They stay as a thin grey line and a one-line index row. Eras never merge.
- **Provisional breaks** (`provisional`, charging up, after a quota stop): dashed, with the tag "provisional · may move".

### 4.7 Switch day [S4]

- The band fades to 15% and a solid switch tick appears inside it.
- The When row reads "Switched 20–21 Sep 2016", followed by `datedBy`.
- The Switch-pair basis shows the two bisection captures, one day apart.
- **Guard:** the tick must fall inside `[tsPrev, tsFirst]`. If it does not, assembly fails (§10.9). A tick outside its own band is a data error, never something to draw.

### 4.8 Markers off the era track

All markers are coded by shape and never by colour alone.

| Marker | Glyph and row | Hidden by noise (N) | `[ ]` stop | Hover |
|---|---|---|---|---|
| Transient, `reverted` | ↺ notch in the band row | Yes | Only with noise shown | Kind, score, chips, "not an era". Reuse inheritance (see below) |
| Transient, `measurement_noise` | · notch | Yes | Only with noise shown | Same |
| Transient, `campaign` | ◇ on the interlude lane, never on the barcode | No | Shift+[ ] | The headline, verbatim |
| Minor | 4 px tick under the barcode, labelled "m" | Yes; always shown on single-era brands | Only with noise shown | Chips; the note inside a reading panel |
| Repositioning | ¶ on the interlude lane (or the Words lens row); a dot on the break badge when it falls at a break | No | Shift+[ ] | Both headlines verbatim |
| Broken or suspect | Amber edge (§4.2) | No | No | The note |
| Event [S4] | Grade glyph (§6.2) on the event lane at day position; a bracket for a range. A `lead` event gets a dotted leader to its break with the gap ("−86 d"); a `retro` event sits after the break, marked "said later" | No | Shift+[ ] | Class, date, sources agreeing, relation |
| Interlude [S4] | ◇ campaign, ▽ conference, ○ world, on the interlude lane | No | Shift+[ ] | The quote |
| Ritual [S4] | ⟲ on the event lane | No | No | "Summer Release · followed by a break in 2 of 5 years" |

**Reuse inheritance.** A marker carries `measuredAt`.
- Stripe's three transients (2023-07, 2023-10, 2024-01) are **one** measurement: 2023-10 and 2024-01 reuse 2023-07's tokens.
- The 2023-07 notch is solid. The other two are hollow, with the hover text "carried by reused tokens from Jul 2023".
- With noise hidden, the banner reads: "Hiding 1 transient (measured Jul 2023, carried into Oct 2023 and Jan 2024) · Show".
- A hidden transient's slice keeps its measured colour: Stripe 2023-07 stays navy.

### 4.9 Before and after the window

- **Prologue block.** Months before the identity start fold into one striped block at the left edge, at least 48 px wide.
  - Label: "before Oct 2011". Vercel: "2012–2020 · 33 months · previous owner until 2018-12 · previously zeit.co".
  - Clicking it, or pressing ← past the first moment (a 24 px detent when dragging), enters chapter 0 (§6.3). The block expands to its true width.
- **Truncation stub.** Used when the brand starts before the window. A dashed stub reads "History from Feb 2009 · 35 months not rendered (15-year window)".
  - Clicking it opens Proof with the line `npx brandlore ingest https://airbnb.com --from 2009-02 --to 2011-12`.
- **Rename seam.** A labelled seam on the axis, "renamed from zeit.co", not a cut. The hover gives the handoff gap between the last zeit.co capture and the first vercel.com capture [v0 when both domains have CDX data].
- **Today and Next.**
  - The Today marker is a double hairline labelled with the `detectedAt` date.
  - The Next slot follows it: 56 px, dashed, with a fixed width outside the calendar domain, so fit-to-zoom ignores it.
  - Label: "Next · predicted · undated", or before S5 "Not predicted yet" (no CLI line, because no command exists).
  - A 24 px detent sits at Today. A second End, or a continued drag past the detent, enters the forecast state.

### 4.10 Images and motion during travel

| Phase | What shows | Target |
|---|---|---|
| Dragging | Scrub tier (480×300 AVIF), hard swap with no blending, so the screen never shows a design that never existed. Phones use the 240×150 sprite cell | ≤ 50 ms per new frame |
| Release, step or click inside an era | Full 1440×900 hero; 160 ms cross-fade from the scrub tier | ≤ 300 ms from cache |
| Crossing a visible break at under 3 moments per second | Transition by evidence (below). Faster scrubs swap with no transition. Any input skips the rest of a transition | — |
| Landing on a gap | Still static plus its reason; no animated noise | Instant |

**Transitions by evidence**, using the weaker of the measured and seen kinds:

| Break | Transition |
|---|---|
| High-confidence rebrand | 450 ms "strip swap":<br>0–90 ms: the old hero holds and the break line pulses once.<br>90–330 ms: the stage is cut into 12 horizontal strips that swap top to bottom for the new hero's, each offset ±24 px and settling (the barcode's own geometry).<br>330–450 ms: chips stagger in 40 ms apart. |
| Medium confidence, or a redesign | Strips without offset, 280 ms |
| Low confidence, or a refresh by either kind | Dissolve, 200 ms |
| Transient, minor, or any change inside an era | Ordinary cross-fade |

**Ride** (§5.1, A15). It never interpolates across unsampled slots; it holds the last frame. It respects the range and the noise filter.

**Reduced motion** (`prefers-reduced-motion`, or the setting):
- every change is an instant cut;
- no strips and no pulse;
- peek works by press-to-toggle;
- auto-flicker is unavailable;
- the ride advances on cuts.

---

## 5. Interaction inventory

Triggers are written as **mouse · key · touch**. A dash means there is no trigger of that kind. Keys are physical (`event.code`) and never fire while focus is in a text field. The "Data" column names fields in §10.

### 5.1 Scrubbing and navigation

| # | Trigger | Behaviour | Shown | Data |
|---|---|---|---|---|
| N1 | Hover a column · — · — | Skim; the playhead stays put | Skim card: 240×150 thumbnail, "Oct 2016 · captured 15 Oct · era 3 · measured" (or "reused from Jul 2016", or "gap: error page"), and the top chip if the month starts an era. The visible index row of that era gets a hover ring | `months[].img.thumb, ts, status, eraStart` |
| N2 | Click a column · — · tap | Commits the playhead; one history entry | Stage loads the hero; readout and rail update; aria-live announces an era change | `months[]` |
| N3 | Drag on the barcode or the playhead head · — · drag with a loupe | Scrub, snapping to slots, and to a break start within 8 px. Alt disables snapping. In Travel the stage follows live. In deck mode the mini thumbnail follows live and the **index scrolls once on release** | Scrub tier; live readout. Loupe: 56 px above the finger, 7 magnified slots, the date and a thumbnail | `img.scrub`, sprite |
| N4 | Transport ◀ ▶ · ← / → · readout ‹ › | Previous or next slot that has a folder. A held key repeats at 8 per second on the scrub tier; full resolution loads on key-up | As N2 | `months[]` |
| N5 | — · Alt + ← / → · — | Previous or next `measured` month | Readout: "tokens measured here" | `status` |
| N6 | Click a year label · Shift + ← / → · — | Same calendar month ±1 year, snapped to the nearest slot with "asked → showing" | As N2 | — |
| N7 | Transport \|◀ ▶\|, click a break line or an era label · [ / ] · swipe on the stage | Previous or next visible break. Lands on the first readable month after the band; plays the transition; rail shows Era with Changed in view. **With a lens on:** the next break with a chip in that dimension; with Words, every headline change. On a single-era brand: minor changes and repositionings, called "changes" | Index (if visible) scrolls the break row to the reading line; the band flashes once (an outline under reduced motion) | `boundaries[].firstMonth, chips[].component`, `markers` |
| N8 | Click a marker · Shift + [ / ] · tap a marker | Previous or next marker, of any kind or of the lens's kind | Marker card pinned | `markers`, `lore.events` |
| N9 | — · Home / End, End again · readout long-press menu | First moment; latest; then Next (past the detent) | — | — |
| N10 | Click the readout · G (opens ⌘K in Go mode) · tap the readout | Loose date input: "2019", "jun 2019", "q3 2016", "2019-06-12", "20161015010634" | The asked and shown dates side by side, always | `months[].ts`, `captures` |
| N11 | Vertical wheel over the barcode · — · — | Steps one moment per notch (jog). A horizontal wheel pans when zoomed | — | — |
| N12 | Scroll the index · native scroll · vertical swipe | Scroll-spy: a row crossing the reading line moves the playhead to that row's anchor (a chapter's start month, a break's first month, or Next). Only active when the stage is out of view | Left bar on the owning row | — |
| N13 | Click the prologue block or the truncation stub · ← past the first moment · tap | Chapter 0, or the stub's explanation | §6.3 | `brand.prologue`, `window.truncatedFrom` |
| N14 | Click the Next slot · End twice · tap | Forecast state | §6.5 | `next` |
| N15 | Play · Space · play button | Ride: 0.6 s per rendered moment, 2.0 s dwell on each break's first month, gaps shown for 0.3 s. Stops at Today; Space at Today enters Next if a prediction exists. In deck mode, Space first scrolls back to the stage (the index position is saved for Back) | Transitions per §4.10 | Sprite, `img.scrub` |
| N16 | — · Shift+Space · — | Breaks-only ride: before side 1.2 s, the transition, after side 2.5 s with chips. Interludes it passes appear as toasts | — | — |
| N17 | — · J / K / L, K + J/L · — | Shuttle: L at 1×, then 2×, then 4×; J reverse; K pause; K held with J or L steps one moment | — | — |
| N18 | Zoom gestures · Z, Shift+Z, + / − · pinch, double-tap | Zoom levels per §4.4 | Minimap with viewport box, breaks, pin, anchor and range | `zoom=` |
| N19 | Drag the minimap box or its edges · — · drag | Pans, or zooms from the edges | — | — |
| N20 | Double-click a band · Z on a break · double-tap a band | Z3 break window | Day axis | `tsPrev, tsFirst`, `captures`; probes [S4] |
| N21 | Double-click a column · Z on a month (the playhead month, at Z1 or deeper) · — | Z4 month view | Capture ticks | `captures/{YYYY-MM}.json` |
| N22 | Click a capture tick (Z3 or Z4) · Enter · tap | Loads that capture if we rendered it; otherwise opens the "Not rendered by Brand Lore · Open in archive" card | — | `captures[].ts, digest`, `months[].ts` |

### 5.2 Eras and breaks

| # | Trigger | Behaviour | Shown | Data |
|---|---|---|---|---|
| E1 | Hover an era label · — · long-press | Tooltip | "Era 3 of 5 · "The new standard in online payments" · Oct 2016 – Apr 2020 · 15 snapshots: 8 measured · 7 reused · opened by a rebrand, high" | `eras[]`, `title` |
| E2 | Click an era label or a chapter header · Enter on a focused chapter · tap | Selects the era: rail Era tab; Z1 on the spine | — | — |
| E3 | Double-click an era label · X · double-tap | Sets the era as the range | Range chip | — |
| E4 | Hover a break line or band · — · long-press | Break card | "Rebrand (measured) · Claude saw: rebranded · high · between 15 Jul and 15 Oct 2016 (92 days) · Whitney SSm A → Camphor", a mini before/after, the why glyph | `boundaries[]` |
| E5 | Click a break · Enter on a focused break · tap | Selects the break: rail Diff tab. **The stage moves to the break's Now side**, so the diff and the image always match | — | — |
| E6 | Click a break row's pair or "Expand" · C or Shift+Enter on a break · "Then/Now" in the sheet | Then/Now on that break. In Travel the stage splits in place; in deck mode the overlay opens at `/break/{start}` | §5.3 | — |
| E7 | Click the confidence bar · — · tap | Proof: break confidence card | "score 0.499 vs threshold 0.30 · margin 0.199 · opened by total · vision: rebranded (high) · sustained: yes · readability: both sides readable · confirmed". The 10 component bars use the file's weights | `openingScore, margin, openedBy, openingComponents, verdict, sustainedScore, confidenceParts, thresholds, weights` |
| E8 | Click the plate ‹ › · — · swipe the plate | Steps through the era's months and moves the playhead | Plate label "Showing … (plate …)" | `eras[].months` |
| E9 | Click a filmstrip thumbnail · — · tap | Moves the playhead. Shift+click a second thumbnail sets a free pair | — | `img.thumb` |
| E10 | Click "show" on the filmstrip · Enter · tap | Expands the filmstrip with inline footnotes | — | — |
| E11 | ⋯ → Flag · Shift+F · sheet | Typed flag (§5.5, P8) | — | target id |

### 5.3 Compare and pin

There is one Viewer component. It is hosted either in the stage or in the overlay, and the active break row hosts a light version. Bare viewer keys act on the **active viewer**: the stage when it is visible, otherwise the open overlay, otherwise the break row at the reading line.

| # | Trigger | Behaviour | Shown | Data |
|---|---|---|---|---|
| P1 | "Pin as Then"; Alt+click a column · P (P on the pin clears it) · long-press → Pin | Pins Then at the playhead | "Then" flag; readout gains "Then: Jul 2016" | — |
| P2 | — · hold F; tap to toggle · long-press the stage | Peek or flip. Outside compare: while held, the stage shows the pin, otherwise the last readable month of the previous era, otherwise the first moment. Inside compare: shows the Then side full frame. Auto-flicker while held is a setting, off by default, at most 2.5 swaps per second, and unavailable under reduced motion | Corner label "THEN · Jul 2016 · 15 Jul 00:16" | `boundaries[].prevMonth` |
| P3 | Then/Now button · C (Shift+C: range ends) · button | Opens compare on the pair from §2.2 in the last-used mode | Side labels with month and capture time; rail Diff; URL `/{then}...{now}` or `/break/{start}` | lib compare |
| P4 | Mode buttons · 1 2-up, 2 swipe, 3 onion, 4 difference · segmented control | Switches mode; remembered per user and kept in `mode=` | Onion: opacity slider, 5% steps. Difference: caption "Font loading and anti-aliasing light up too" | — |
| P5 | Drag the divider; click to place it · , / . (1%), Shift (10%) · drag | Swipe divider; `d=` in the URL. Hover-follow is off | Starts over the top chip's zone if zone boxes exist [S1+], otherwise at 50% | `months[].zones` |
| P6 | Slider · , / . · slider | Onion opacity | — | — |
| P7 | ⇄ · Shift+P · ⇄ | Swaps Then and Now (free pairs only; a break pair has a fixed direction) | — | — |
| P8 | Pin or choose a gap · — · — | Refused | "Jan 2020 is an error page. Pin Oct 2019 or Oct 2020?" Suspect months are not offered | `status` |
| P9 | Basis menu · B (cycles) · menu | Pair basis, for break pairs only:<br>– **Opening pair** (default): the last readable month before the band and the first readable month after it.<br>– **Era plates**: each era's `plateMonth`, with chips from `representative`.<br>– **Switch pair** [S4]: the two bisection captures; disabled with the tooltip "needs Stage 4" until then.<br>The chips header always reads "Changes between the two captures on screen" | Corner: "Basis: opening pair" | `prevMonth, firstMonth, plateMonth, window.switch` |
| P10 | Toggle · H · toggle | Hero ↔ full page. Full page forces 2-up with synced scroll (heights differ, so swipe and onion are disabled, with that reason shown); `y=` is kept | "first 6000 px" when the page hit the cap | `img.full, fullHeight, fullCapped` |
| P11 | ⌘ + wheel or pinch on the image; double-click for 2× · ⌘0 to fit · pinch | Image zoom, locked across both sides | Zoom % chip | — |
| P12 | Click a chip · Enter on a focused chip · tap | With zone boxes: zooms 2× to the zone and moves the divider there. Without: highlights the chip's lens and lane and opens its value proof. **No invented box is ever drawn** | Proof: before → after in hex and OKLCH, ΔE_OK, contribution against `openingScore`, months held | `chips[]`, zones [S1+] |
| P13 | In compare: ← / → · ← / → · swipe the Now side | Moves the Now side one moment and turns the pair into a free pair. [ ] moves both sides to the next break pair | "Free pair · crosses 2 breaks: Jul 2020, Apr 2026" (each is a link) | lib compare |
| P14 | Automatic | Unreadable default side: a named skip chain | "Now side: Jul 2022 is a loading skeleton (59 placeholder boxes); Oct 2022 gap (blank page); Jan 2023 skeleton; Apr 2023 gap; Jul 2023 skeleton; Oct 2023 gap; Jan 2024 gap. First readable: Apr 2024, 21 months after the break. [Show the unreadable capture]". The break's confidence parts include "readability: Now side 21 months late" (from the core) | `boundaries[].skipped[], afterReadableLagMonths` |
| P15 | ⌘K "compare stripe.com 2016-10 with airbnb.com 2014-10" · — · — | Cross-brand pair | Banner when the providers differ: "Two extractors: deltas are not comparable" | Both files |
| P16 | Click an echo arc [S4] · — · tap | Pins the echo's departure and moves the playhead to its return; compare opens | — | `derived.echoes` |
| P17 | Close · Esc · back gesture | Leaves compare; the range and pin are kept | — | — |

### 5.4 Filters, lenses and tracks

| # | Trigger | Behaviour | Shown | Data |
|---|---|---|---|---|
| F1 | Filter-bar chip · D then C colour, T type, S shape, M motion, I icons, O logo, Y layout, W words; D D clears · chip row | Sets the lens. It does five things:<br>1. The spine gains a lens row: 16 px encoding plus an 8 px distance row.<br>2. `[ ]` follows the lens.<br>3. Index rows show only that dimension's chips ("+2 more"), and breaks with no chip in it fade to 40% with "no type change".<br>4. The viewer divider starts at that zone (if zones exist).<br>5. The rail's Tokens tab scrolls to the group | Lens encodings: colour = 5 role bands, ↑/↓ picks the role; type = face spans with display names and tombstones; shape = radius step line and depth; motion and icons = bands with "?" hatch for not measured; logo = thumbnail at each change; layout = hero dHash change strip; words = headline spans and ¶ | `months[]` per-dimension fields, lib distance |
| F2 | Automatic with a lens | Distance row from the anchor (default now) | Header "distance from now · type". Bar **height** on a neutral ramp: ΔE_OK per role; same face file 0 or 1, plus a weight term; radius px; logo hash equal or not; headline-key overlap. Never `pairScore`, never blended across dimensions, never a recolour | lib distance |
| F3 | Click a band-row flag slot · A · lane menu | Sets the anchor at the playhead; A on the anchor resets it to now | Pinning Jul 2020 with the Words lens lights up Apr 2016 (the echo) | — |
| F4 | Hover a distance cell · — · long-press | Tooltip | "ΔE_OK 0.21 from the anchor (Jul 2020) · primary", "Same face", "Logo differs" | — |
| F5 | Kind chips with counts, confidence floor · ⌘K "filter" · chip row | Emphasis filter | §4.6 filtered breaks; counts update; the header stat counts the visible breaks, with "(filtered)" | `changeType, confidence` |
| F6 | Noise chip · N · chip | Shows or hides transient and minor marks | The banner (§4.8) | `markers` with `kind, measuredAt` |
| F7 | Toggle · E · ⌘K | Calendar or equal-era axis | §4.5 | — |
| F8 | Setting "Sampled months only" · ⌘K · settings | Draws unsampled months neutral | — | `status` |
| F9 | Hover any token value (swatch, face, chip, palette row, heirloom bar) · focus · long-press | **Linked highlight.** Every month holding it is marked in a 3 px overlay row above the barcode. Matching values in visible rows get a dot. The rail scrolls to it. The legend reads "present in 9 of 12 eras" | Slices are never dimmed | `tracks[].runs` [S4]; v0 colour survival runs; fallback an exact hex or face-key match from `months[]` |
| F10 | Click to lock the highlight · Enter · tap | Locks it until Esc | — | — |
| F11 | Lanes view (V L) | The lane rack (§8.1). ↑/↓ focus a lane, which sets the lens; Enter solos; Alt+↑/↓ reorders; a lane menu hides it. Each header shows its value at the playhead. Change points are drawn **only** where the core flagged them (chips, minor, transients) | Era values bold, month values faint; measured cells solid, reused hatched, held cells dotted; "?" for not measured | `months[]`, `series` |
| F12 | ⌘K "find agent" · — · search | Term search over headlines, subheads and nav [S4 copy series; v0 headline only] | Ticks on the Words lens row; a first-seen range "first seen between 16 Apr and 15 May 2025"; matching quotes highlighted in rows | `lore.copy`, `months[].headline` |

### 5.5 Overlays and proof

| # | Trigger | Behaviour | Shown | Data |
|---|---|---|---|---|
| P1 | Click any value, quote, capture label or the confidence bar · R opens the Proof tab · tap ⓘ | Pushes a Proof card. ‹ or Backspace pops it; Esc closes | A breadcrumb of the card stack | — |
| P2 | Value card | — | Hex, OKLCH and RGB. Role and the rule that picked it ("class: an element class names it primary"). A **"set by Claude style pass"** badge where `*_llm` swapped it. Months it holds. Provider. Agreement with the reference provider on months where it ran. Flag | `representative.evidence`, `*_llm`, `quality.reference` |
| P3 | Capture card | — | `if_` URL and the human archive URL; capture timestamp; "rendered by us on 29 Oct 2026" (never shown as a brand date); `reusedFrom`; stylesheet coherence (Airbnb 2012-04: stylesheets archived 365 days from the page) and damage; attempts; Open in archive (W), archive calendar (Alt+W) | `months[].ts, archiveUrl, renderedAt, coherence, damage` |
| P4 | Break card | — | E7 parts; the vision verdict object with model id and "saw Jul 2016 / Oct 2016"; signature changes | `verdict.model, pairSeen` |
| P5 | Why receipts card [S4] | — | §6.2 receipts | `why.receipts`, `datedBy` |
| P6 | Fact card | — | The verbatim text, timestamp, `if_` URL, and `raw_confirmed` or "rendered only, not in the raw capture" | `lore.facts` |
| P7 | "Copy as citation" on any card | Copies | `stripe.com homepage, captured 15 Oct 2016, https://web.archive.org/web/20161015010634/https://stripe.com/ (via Brand Lore, detected 2026-10-31)` | — |
| P8 | Flag (any card, row or value) · Shift+F · sheet | Typed reason: not a real change · wrong month · missed change ("something changed here") · wrong value · wrong reason · broken capture. Optional note. Hosted: goes to the review queue. Local: written through the `brandlore review` component. **Never moves anything** | Toast: "Flag recorded. Breaks move only after review." Undo for 5 s | target id |
| P9 | Hover a reading panel | Reading provenance | Model id; what it saw; "a reading, not a measurement" | `reading.model` |
| P10 | "Method" in the footer | Method page | 16 of 19 labelled rebrands caught; 0.25 false per brand on four development brands; held-out brands not yet labelled; style eval top-1 58%; limits | `quality.method` |

### 5.6 Tokens and copy (the rail's Tokens tab)

| # | Trigger | Behaviour | Shown | Data |
|---|---|---|---|---|
| K1 | Tab · T · sheet half | Opens Tokens for the selection or the playhead's era | Header: "Era 4 · 2020-07..2026-01 · most common value across 24 months: 5 measured, 19 reused · provider ours" | `representative, monthsUsed, basis` |
| K2 | Scope control · ⌘K "scope month" · control | Scope: era (default), this month, or range (one block per era) | Month scope on a noisy month warns: "differs from the era: primary #0A2540 (transient, measurement noise)". Image-only months: "no tokens; nearest measured Jul 2016 / Oct 2016". Range scope shows spread | `months[].roles`, `spread` |
| K3 | Scroll | Sections | Roles (cta beside primary; a hollow swatch where primary confidence is weak or monochrome); palette with share bars; type (display name, `cssFamily`, foundry, source, weights, variable, licence note); scale; shape; elevation; motion; icons; logo; style (inside a reading panel); contrast | `representative.*` |
| K4 | Click a swatch · Alt+click · Shift+click · tap; long-press for a menu | Copies hex · OKLCH · a CSS variable line | Toast echoing exactly what was copied: `Copied --brand-primary: #635BFF;` | — |
| K5 | Click a blame label "since Jul 2020" | Token blame: the playhead goes to the start of the run. "View prior" steps back through the chain `#635BFF ← #6772E5 ← #008CDD`, each with its month | — | `tracks[]` [S4]; v0 colour survival chains |
| K6 | Format menu · ⌘K "copy era 4 as tailwind" · menu | Format, remembered: CSS custom properties · Tailwind v4 `@theme` · DTCG JSON · JSON slice · agent brief (Markdown) · patch (Diff tab only) | — | lib tokens |
| K7 | Preview toggle | Shows exactly what will be copied | A monospace preview including the header | — |
| K8 | Diff tab | Token diff by identity: changed (ΔE beside each colour), added, removed, renamed (same file stem, new name), returned. Matched by track id, not by role. Deterministic order: roles, palette by share, faces, shape, motion, icons, logo | No-op chips never appear. With no chips: "No measured token changed. Claude saw a redesigned layout (low)", inside a reading panel | lib compare, `tracks` |
| K9 | Copy · ⌘C (when no text is selected) · Copy | Copies the scope in the current format | Toast with the first two lines and the byte count | — |
| K10 | "Copy as patch" (Diff tab) | Patch from the Then era to the Now era | Header "upgrade from era 3 to era 4" | lib tokens |
| K11 | "Use it" row under every copy button | Endpoint, CLI line, download | `/stripe.com/era/2020-07.tokens.json`. CLI (proposed, not built): `npx brandlore tokens https://stripe.com --era 2020-07 --format css`. ⌥⌘C copies the CLI line | — |
| K12 | Charging up | Copy is disabled on provisional eras | "Eras may still move" | `provisional` |

**Export contract.** It applies to every multi-line copy, every download and every endpoint.

```
/* Brand Lore · stripe.com · era 4 "Payments infrastructure for the internet"
   2020-07..2026-01 · most common value across 24 months: 5 measured, 19 reused
   provider: ours · tokens quarterly · detected 2026-10-31 · schema brand-history v0
   not measured: motion.patterns · fonts are the brand's own files: use the fallbacks
   source: /stripe.com/era/2020-07.json */
:root {
  --brand-primary: #635BFF;
  --brand-cta: #0A2540;
  --brand-surface: #FFFFFF;
  --brand-text: #0A2540;
}
```

Rules:
- A field that was not measured is `null` in JSON and a commented `/* not measured */` line in CSS. It never gets a default value.
- CSS never writes an `@font-face src` pointing at the brand's files. `file` stays in JSON as provenance only.
- Predicted content carries `"predicted": true` and a `/* PREDICTED, not shipped */` line.
- Month scope on a noise month adds a warning line.
- Output order is deterministic, so exports can be snapshot-tested.
- The core and the web use the same lib, byte for byte.

**The agent brief adds:**
- the changes from the previous era;
- the heirlooms;
- two hero image URLs and two archive URLs;
- the list of fields that were not measured;
- the font line;
- the voice quotes (cited);
- one paragraph stating that model readings are labelled.

### 5.7 Export and share

| # | Trigger | Behaviour | Shown |
|---|---|---|---|
| S1 | Share · S · share button | Share sheet. The artefact defaults to the focused object: barcode, chapter card, break Then/Now (at the current mode and divider), free pair, Words ladder, Grid sheet, tokens card | Sizes 1200×630, 1080×1080, 1600×400. Toggles: chips, token values. Locked on, with no toggle: gaps, bands, confidence strokes, reuse hatch, sampling row, equal-era chip, Predicted watermark, provenance line, link back |
| S2 | Copy link · Download PNG · Copy image · native sheet on phone | Acts | A toast |
| S3 | ⌘⇧C | Copies the canonical URL of the exact view | — |
| S4 | Crawler fetch | OG image from the `.png` twin | — |
| S5 | ⋯ → Download `brand-history.json` · Schema · `.json` / `.md` of the view | Raw data | — |
| S6 | Range set → ⌘K "export range csv" | Range series as JSON or CSV, one row per month | Each row keeps its status, `reusedFrom` and flags |

### 5.8 Command palette (⌘K, or G for Go mode)

| Type | Example input | Result |
|---|---|---|
| Month | `2016-10`, `oct 2016`, `q3 2016`, `2016` | Moves the playhead, with the resolution line "Asked Jun 2019 → Jun 2019, captured 15 Jun 2019 · image only: tokens from Apr 2019 or Jul 2019" |
| Capture | `20161015010634` | Z4 month view on that capture |
| Era | `era 3`, `camphor era`, `"new standard"` | Selects the era (diacritics ignored) |
| Break | `2020-07 break`, `biggest break` | Selects the break. "Biggest" is labelled "per brand only" |
| Token | `#635bff`, `söhne`, `sohne`, `rausch` | Linked highlight plus blame; goes to the first month within ΔE 0.02 or with the same face file |
| Headline | `payments infrastructure` | Term search ticks |
| Event [S4] | `bélo`, `summer release` | Selects the event |
| Lens or lane | `lens type`, `lane motion`, `solo type` | Sets it |
| Brand | `open airbnb.com` | Switches brand, keeping view settings; the playhead carries over if that month exists |
| View | `grid`, `story`, `present`, `view: type history` | Opens it, or loads a saved view |
| Action | go, compare {A} {B}, compare range, pin, anchor, range, filter, noise on/off, axis, copy {era} {format}, export {artefact} {size}, share, flag, open archive, render monthly (copies the CLI line), save view, reset view, settings | Runs it |
| Setting | `notation oklch`, `density compact`, `shortcuts off` | Changes it |

- **Synonym sets:** font / typeface / type; color / colour; rebrand / redesign / break / era change; tokens / variables / theme; logo / mark. A synonym match is shown as "Type lens (typeface)".
- **Each row** shows its shortcut on the right.
- **Ranking:** exact match first, then context (the focused row's objects; modes while comparing; tokens while the Tokens tab is open), then recent, then frequent.
- **Empty palette:** recent items plus commands for the current context.

### 5.9 Keyboard map

Every key is bound by `event.code`, and shown with the user's layout labels where `navigator.keyboard.getLayoutMap` is available. Bare keys never fire in inputs or while text is selected. Settings → "Single-key shortcuts: off" disables every bare-key shortcut, and the palette still works.

**Core ten** (on the first-run line, the transport tooltips and the top of `?`):

| Key | Action |
|---|---|
| ← / → | Previous or next moment |
| [ / ] | Previous or next break (follows the lens) |
| Space | Play or pause the ride |
| C | Then/Now on or off |
| hold F | See Then |
| T | Tokens tab |
| ⌘C | Copy tokens in the last format |
| ⌘K | Palette |
| ? | Shortcut sheet |
| Esc | Close one layer |

**Extended** (taught by the palette and the `?` sheet):

| Key | Action | Key | Action |
|---|---|---|---|
| Alt + ← / → | Measured months only | Shift + ← / → | ±12 months |
| Shift + [ / ] | Previous or next marker | Home / End, End again | First, latest, Next |
| G | Palette in Go mode | J / K / L | Shuttle |
| Shift+Space | Breaks-only ride | I / O / X | In point, out point, era as range |
| P / Shift+P | Pin Then; swap sides | A | Anchor here; again on the anchor resets to now |
| 1 2 3 4 | 2-up, swipe, onion, difference | , / . (Shift ×10) | Divider or opacity |
| B / H | Pair basis; hero or full page | Shift+C | Compare range ends |
| Z / Shift+Z / + − | Zoom to era, break or month; fit; zoom | D then C T S M I O Y W, D D | Lens; clear |
| N / E | Noise; axis | R | Proof tab |
| Enter / Shift+Enter | Open the focused object; its Then/Now | S | Share |
| ⌘⇧C / ⌥⌘C | Copy view link; copy CLI line | W / Alt+W | Open in archive; archive calendar |
| Shift+F | Flag | V then I G L W S P H | Views: index top, Grid, Lanes, Words, Story, Present, Home |
| ⌘Z / ⌘⇧Z | Undo or redo view edits | ↑ / ↓, Alt + ↑ / ↓ | Lanes view only: focus a lane (sets the lens); reorder |

**Collisions resolved:**
- J, K and L only ever shuttle.
- ↑ and ↓ scroll natively everywhere except the Lanes view.
- Bare `[ ]` is used, never ⌘[ or ⌘], which are browser back and forward.
- `D` and `V` chords time out after 1.5 s and show a chord hint overlay.
- ⌘C copies tokens only when no text is selected; otherwise native copy wins.

### 5.10 Touch

| Gesture | Action |
|---|---|
| Tap a column | Moves the playhead |
| Drag on the barcode | Scrub, with the loupe |
| Swipe left or right on the stage | Previous or next break |
| Readout ‹ › | Previous or next moment |
| Long-press the stage | Peek at Then; release returns |
| Press and hold the viewer in Then/Now | Flip to Then |
| Drag the divider | Swipe compare |
| Pinch the stage | Zoom the image (locked across both sides) |
| Pinch the spine | Zoom time |
| Two-finger drag on the spine | Set a range |
| Long-press a column or marker | Skim card or marker card; "Pin" in its menu |
| Double-tap an era label | Era as range |
| Swipe the lane chip | Change the focus lane |
| Drag the bottom sheet | peek, half, full |

---

## 6. How each output is presented

### 6.1 Stage 3 outputs (exist today)

| Output | Where and how |
|---|---|
| `eras[]` | Spine era spans, chapter rows, rail Era tab. Counts always split measured and reused |
| `changeType` and `verdict.verdict` | "Measured: rebrand · Claude saw: refreshed · low", side by side, with `≠` when they differ. The weaker kind sets the stroke and the transition |
| `confidence` | Line style, the mini bar, and the E7 parts |
| `changes[]` (chips) | Ranked by contribution, recomputed from the pair on screen (v0 fix). Before = after is dropped. Type chips use display names. Logo chips are thumbnails, never cache file names |
| `signatureChanges`, `signatureLabels` | An evidence-column row marked "not scored". "?" reads "not measured" |
| `openingScore`, `margin`, `openedBy`, `openingComponents` | E7 confidence parts; "Biggest break" in ⌘K, labelled "per brand only" |
| `series[]` | The change-intensity lane (Lanes view): adjacent pairs only, the 0.30 threshold line, hover splits it into 10 components |
| `transients`, `minor`, `repositionings`, `brokenMonths` | §4.8 |
| `headlines.status` | When unavailable, the Words lens is greyed with "Headlines unavailable: this site's h1 does not behave like a headline", and no ¶ or campaign marks are drawn |
| `voice`, `voiceBasis` | Chapter-row reading panel; "No reading: the capture shows a JavaScript notice" when it abstained |
| `voiceDrift` | A rail Era section, hidden when either side abstained |
| `insights` | A rail Era section with caveat flags: "no logo wall detected" (never "no customers"); "page height: first 6000 px"; "nav count unreliable" where flagged |
| `dna` (strict) | **Never rendered** (§6.4) |
| `cadence` | Header stat; the hover shows break-to-break intervals with n. `eraMonths` is not shown |
| `confirmation`, `partial`, `cost` | The Method page and the partial banner |
| `provisional`, `suspectCapture`, `ownerChange` | Dashed break with "provisional · may move"; amber with "suspect capture"; kind letter O and an "owner changed" line in the Era header. None fire today; all are designed |

### 6.2 The why component [S4]

The component accepts only `{status, grade, template, slots, citeIds, alsoIds, noneReason, receipts}`. It has no free-text prop. Slots are links: an event opens the event card, a date opens Z3, a source opens the dated page, a quote opens the fact.

```
[glyph] Why  · templated line with linked slots
        When · Switched 20–21 Sep 2016  |  Between 15 Jul and 15 Oct 2016 · 92 days
        Also · up to 2 items, lighter weight
        Receipts ▸ 3 homepage months · 1 candidate · 200 newsroom posts searched · 3 queries
```

| State | Glyph (shape and letter, never colour alone) | Line | Event lane | Receipts |
|---|---|---|---|---|
| `not_run` | None; grey text | "Not explained yet" | Nothing; the lane header reads "Not explained yet" | — |
| A, stated | ● A | "New symbol, the Bélo, between 16 and 17 Jul 2014. Airbnb: "Introducing the Bélo…"". "because" appears only when the quote states a reason | Filled tick at the switch day | Source link first |
| A, pending review | Dashed ○ A, plus "pending review" | The same line without "because". It cannot name the era | Dashed tick | Yes |
| B, alongside | ◐ B | "Alongside the Airbnb 2025 Summer Release (13 May 2025)." | Half tick; a lead gets a dotted leader with "−n d" | Yes |
| C, came with | ○ C | "Came with a rebuild on Next.js, first seen 15 Feb 2026." | Outline tick | Yes |
| none, `no_candidate` | ▭ | "No dated event found between 15 Apr and 15 Jul 2020." | Thin bracket over the searched window, labelled "searched" | Counts and queries verbatim |
| none, `archive_silent` | ▨ (the gap hatch) | "The archive is silent between {d1} and {d2}: 3 of 4 captures are unreadable." | Band hatched like a gap | Per-source silence |
| none, `ledger_silent` | ▭ | The `no_candidate` line | Hollow bracket | First line: "newsroom first crawled 16 Oct 2019" |
| none, `only_rejected` | ▭ | "No dated event found." | Bracket; the rejections appear as ghost ticks on hover | The top 3 rejections, each with the rule it failed |

- **The When row** is always its own row. Dating evidence (`datedBy`: bisection, a Hacker News post, a font repo, co-shipped) is listed under When, never under Why.
- **Hovering a glyph** shows the grade legend and the wording contract: "Only A may say because. None is a finding, not a failure."
- **On the spine,** `archive_silent` windows are hatched across their band.

### 6.3 Lore elements

| Element | Where | Interaction | Before its data exists | Data |
|---|---|---|---|---|
| **Prologue** (chapter 0) | Its own index row, headed "The domain's earlier lives": each title quoted with its month and archive link, e.g. "home \| beta \| stripe - what you want on radio" (Sep 2008). Then the brand's first words, the previous-owner line, and `foundedYear` only when its source is verified (Stripe's model-only 2010 is withheld). On the stage: one title card per fact | ← / → step the facts; click opens the capture; a hover on Home cards shows the first line | v0 from `identity.json`, with HTML entities decoded | `brand.prologue` [v0], `lore.prologue` [S4] |
| **Chapter title** | Row h2, era label on the spine, rail header, Grid tile, Story heading. Short form: the first words that fit plus an ellipsis; the full quote is in the tooltip | Hover shows the full text and capture; click opens the fact | The opening headline [v0], or "Untitled (no headline captured)" | `title{factId, rule, continued}` [S4] |
| **Continued** | Tag beside the title ("Same headline as era 1") | Hover | v0 headline equality | [S4] |
| **Subtitles** | Under the title with months; ticks on the Words lens | Click moves the playhead | v0 headline runs | `subtitles[]` [S4] |
| **Era name** | Small caps beside "Ch N", only when its basis is `trait` ("the Söhne era") or a reviewed `grade_a_event` ("the Bélo era"). Never "the AI era" | Hover shows the basis | Not shown | `name{text, basis}` [S4] |
| **Heirloom** | Spine heirloom lane (up to 3 bars, "+n"): one bar per track, segmented by shade, e.g. "Rausch · since Oct 2014 · 9 of 12 eras", "Stripe blurple · 3 shades · since Oct 2016 · 3 of 5 eras". Rail Kept; Tokens shade group | Hover gives the linked highlight; click locks it; copy the shades | v0 colour survival spans. Without them: "Heirlooms not computed yet" | `survival[]` [v0], `derived.heirlooms` [S4] |
| **Motif** | Heirloom lane bar that ends before today | As above | v0 colour and face runs | [S4] |
| **Relic** | † tombstone at the last-seen month (toggle "Relics & echoes"). Row text: "Whitney · Oct 2013 → Jul 2016 · last seen on the homepage Jul 2016". Never "discontinued". Suppressed when flagged `extractor_drop` (Stripe's nav falls from 205 entries to 8) | Click moves to the last-seen month | Hidden | `derived.relics` [S4] |
| **Echo** | Arc above the Words or heirloom lane from departure to return, e.g. "Payments infrastructure for the internet", Apr 2016 → Jul 2020. Title tag "echo of 2016-04". Never derived in the client | Hover shows both quotes; click runs P16 | Hidden. Anchor plus the Words lens still shows it visually | `derived.echoes` [S4] |
| **Cast** | Chapter row "Cast · in: … · out: …", names only (no logo crops exist); rename pairs such as "Facebook → Meta" with both months | Hover shows the run | "No logo wall detected" | `cast{in, out, wallDetected}` [S4] |
| **Voice** | Chapter row: headline and subhead quotes, plus button text only if it is not site chrome (Stripe era 4's "Sign in Dashboard Sign in" is chrome). Then the reading panel with tone tags. Break rows have a "Voices" toggle for both sides | Copy a quote with its citation | `voice` [S3] inside the reading panel | `voice.quotes`, `reading.abstained` [S4] |
| **Interlude** | Interlude lane and filmstrip footnotes; never in a break's why area. "Go Near" (Oct 2020) sits in era 9's filmstrip, not on the Oct 2020 break | Hover shows the quote and kind; click moves the playhead | Campaign transients [S3] drawn as ◇ "campaign headline" | `interludes[]` [S4] |
| **Ritual** | ⟲ on the event lane; a "Patterns" block at the end of the index with its base rate | Hover | — | `derived.rituals` [S4] |
| **The homepage said** (ledger) | Rail Era section: quoted numbers with months, e.g. "3.1B requests a week", then "41B+" | Click opens the fact | — | `derived.ledger` [S4] |
| **Rhythm** | Header stat hover: "Intervals 36, 45, 69 months (n = 3, break to break)". Never a due date or "overdue" | Hover | v0 intervals | `derived.rhythm` [S4] |
| **Shipped together** | Break evidence column, rows with base rates: "headline changed · 16 of 287 months" | — | Hidden | `shippedWith[]` [S4] |
| **Kept, lost, returned** | Break evidence column; Diff categories | Click shows the linked highlight | v0 `kept[]` | [S4] |
| **Firsts** | Later, in Peers: "within N brands; possibly up to one step earlier" | — | — | [S4] |
| **Review queue** | Local only: red to-do marks on the event lane; "pending review" badges on hosted pages | Click opens `brandlore review` on the target | — | `review[]` [S4] |

### 6.4 Heirlooms versus the strict DNA set

- **Strict DNA** is `eras.json.dna`: colours within ΔE 0.08 in every era's representative, and fonts present in every era. Today it reads `#FFFFFF, #23364E` for Stripe and `#FFFFFF` for Airbnb.
  - It is computed before settling and from last-month palettes, so it collapses to white.
  - It is kept in the file under `dna.strict` for compatibility and is **never drawn**.
- **Heirlooms** are survival spans: the token, its role, its shades with months, "since", "n of M eras", and a neutral flag.
  - A neutral may headline only when no chromatic chain exists.
  - If no colour chain exists at all (Linear), the lane reads "No colour heirloom", in words.
  - Face identity is the font file stem, with an alias note (Linear's "Linear" face is Inter; Airbnb's CSS name "Circular" served from Cereal files since 2018-07).

### 6.5 The predicted next era [S5]

- **Entering the forecast state:** End twice, a drag past the Today detent, `/next`, Space at Today, or clicking the Next row.
- **Every region changes:**
  - the stage shows the final round's 1440×900 mockup with a fixed bar "Predicted · template render, not the brand's page · generated {date}";
  - the readout reads "NEXT · undated";
  - the rail tab becomes Next;
  - heirloom bars continue into the Next slot dashed (Kept);
  - token lens rows draw predicted values dashed.
- **Next tab, top to bottom:**
  1. Tokens in the era schema; copy is flagged predicted.
  2. **Kept:** heirloom track ids, each linking to its track; hover shows the linked highlight on the real history.
  3. **Borrowed:** rising trends, each with a sparkline and "n of N watched sites".
  4. **Ignored:** fading trends.
  5. **Grounded in:** the nearest curated brands, with thumbnails and links.
  6. **Takes:** critic rounds 1–3 as tabs. With Next selected, ← / → flip through the rounds. Each round shows its scores (cohesion, recognisability, trend fit) and the critic's fixes.
  7. **How good is this?** With 3 or more eras: a backtest card showing the hidden era, distance per dimension predicted against shipped, the trend-only baseline, win or lose, and the global scoreboard "n of 20 (target 14)". With fewer: "No backtest for this brand: 2 eras detected" (Linear).
- **Then/Now/Next:** C compares the current era's plate with the selected take. Chips come from the same lib.
- **Backtest ghost:** a toggle on the hidden era's break.
  - A dashed ghost span sits above the barcode over the hidden era.
  - The viewer offers a fifth mode, "Backtest", which onion-skins the predicted mockup over the shipped first month.
- **Next index row:** at the top of the index in newest-first order, with a dashed border and a watermark. Before S5 it is one line, "Next · not predicted yet", with no placeholder mockup.
- **Exports and PNGs** of anything under `next` carry the watermark and `"predicted": true`.

---

## 7. States and edge cases

| State | Trigger | What the screen does |
|---|---|---|
| First load, preset | `/{host}?ride=cued` from Home | The header stat and spine paint first from slim `months[]` (≤ 1.0 s). The stage shows the blur placeholder, then the hero. The Era tab fills from `eras[]` before any image. A pulsing Play starts the breaks-only ride; nothing autoplays |
| First load, deep link | Any route | The exact state is restored. A resolved date shows "asked → showing". A pair route opens the overlay |
| Charging up (local `brandlore serve` only; the hosted site never fakes it) | `progress.ndjson` events | 1. **Plan** (≤ 10 s): "archived since Dec 1996 · brand start Oct 2011 (medium) · previous owner until Sep 2008 · 60 quarterly months · about 25 min", with step and window selectors and Start.<br>2. **CDX:** the axis and the capture-density strip appear; planned slots are outlined; known gaps are pre-hatched.<br>3. **Render:** slots fill at half height in neutral as each `meta.json` lands; the stage shows the newest render; a ring on the readout reads "rendering Jul 2016 · 34 of 60 · about 11 min"; failures get the retry hatch.<br>4. **Extract:** slots grow to full height in token colours.<br>5. **Detect:** candidate breaks appear dashed and "provisional"; "confirming 2 of 4"; confirmed breaks turn solid and demoted ones become transient notches; rows appear tagged "provisional · may move"; copy is disabled on provisional eras.<br>6. **Done:** "5 eras · 4 breaks", or the partial banner.<br>The user can scrub at any point |
| Partial run (exit 3) | Retryable months, degraded extractions, a quota stop | Banner: "Partial: 4 months to retry (archive error) · 2 extractions degraded · Copy: `npx brandlore ingest https://airbnb.com --recheck`". Retry hatch on those slots. Breaks found after the stop are dashed and "unconfirmed". Exports from affected eras add a header line |
| Not archived (exit 2) | Home paste | "Not in the archive" · "Ask the Wayback Machine to capture it today" (`npx brandlore plan https://example.com --save-now`) · "history builds from today" |
| Unknown host on the hosted site | `/{host}` not in the gallery | "Not in the gallery yet", the plan card (no browser) and the exact CLI lines. The hosted site never runs arbitrary URLs |
| Run failed (exit 1) | Local | Banner with the log path and `ERAS_DEBUG=1` |
| Gaps inside the history | Airbnb's 8 | §4.2. A gap is never part of an era span: the span is drawn split around the hatch, and the Era header counts it ("12 months listed: 4 gaps, 3 skeletons, 5 readable" for Airbnb era 11 until the guard fixes it) |
| Gaps before the brand started | Vercel's 33 | Prologue block; no hatch run |
| Truncated window | Airbnb from 2009-02 | Stub plus the `--from` line |
| Unreadable side | Airbnb era 11 | P14 skip chain and a readability part in confidence |
| Rendered, not extracted | Stripe 85 months | Steppable; tokens greyed with the nearest measured months; inside a band they are the way to see the switch before Stage 4 |
| Unsampled | Quarterly brands | Held colour, no sampling tick, a neutral stage panel with the CLI line |
| Reused | Stripe 32 of 60 | Hatch, hollow tick, "copied from …" everywhere, and split counts |
| Image missing | 404 | Neutral panel, never static |
| Single-era brand | No breaks; cadence nulls | No break lines. `[ ]` steps "changes" (minor, repositionings). Minor ticks are always visible. C compares first ↔ latest. Era card: "One era detected across 94 months. 1 minor change and 3 copy changes are marked." Header: "1 era · no interval yet" |
| Detector disagrees with labels | Linear: 2 detected, 5 labelled | Labels never appear in the product. Minor ticks are on by default when a brand has 2 or fewer eras. The Method page names the miss |
| 12 eras, 10 of 11 breaks low | Airbnb | Compact density by default. Header: "12 eras · 10 of 11 breaks low confidence". Labels as dots below 16 px with 24 px targets. Clusters. The equal-era suggestion. One-capture eras note "rests on 1 capture" |
| 180 months | The monthly cap | Z0 aggregation rules (§4.4); sprites per year; the filmstrip only from Z2 |
| No chips | Airbnb 2018-10 | "No measured token changed. Opened by the hero." Then Claude saw, inside a reading panel; the pair is the evidence |
| No-op chip | `#00B0FF → #00B0FF` | Dropped at the source (guard); also dropped defensively in the UI and counted in the Proof debug line |
| Kinds disagree | Airbnb 2013-10 | `≠`, both kinds, the weaker stroke and transition |
| Not measured | Motion measured on 5 of 60 Stripe months, 0 of 58 Airbnb | "? not measured" hatch; `null` in exports |
| Empty why | Stage 4 not run | `not_run` on every break: "Not explained yet", no glyph. The index header says so. It can never be read as "none" |
| Not predicted / no backtest | No `next`; fewer than 3 eras | "Not predicted yet"; "No backtest for this brand" |
| Headlines unavailable | News or shop sites | §6.1 |
| Non-English or RTL | `lang` | Quotes carry `lang` and `dir="auto"`. Truncation uses measured width, not word counts. Dates are localised but ISO months stay in URLs |
| Rendered-only quote | `rendered_only` fact | Marked "rendered only, not in the raw capture"; cannot back a grade or a title |
| Incoherent capture | Stylesheets archived 365 days from the page | A warning glyph on every surface that uses that month |
| Stale link | Era start moved after a rerun | Redirect plus banner (§2.3) |
| Schema mismatch | A file from a newer schema | "This file is brand-history v1; this viewer reads v0" · View raw JSON |
| Archive 5xx on Open | Archive down | "The archive did not answer · Try again" |
| Offline | Network | Cached views work; archive links are disabled with a note; the sprite stands in, labelled "low resolution" |

---

## 8. Flexibility

### 8.1 Views

> **Update 2026-11-02 (docs/DESIGN.md, "Folio").** The Story view below becomes the public brand page: a chaptered feature composed automatically from brand-history.json (cover, contents, one chapter per era with its turn, end matter), with the barcode as the sticky running head. The Travel stage, lanes, lenses and compare modes move to a later `/{host}/machine` route. DESIGN.md owns the look and the composition rules; this spec still owns the data, states and registers.

All views share the spine, the playhead, pin, range, anchor, lens and rail. Switching keeps your place.

| View | What it is | Key |
|---|---|---|
| **Travel** (default) | Stage plus spine, with the Index below it on the same page | V I (scrolls to the index top) |
| **Then/Now** | The viewer in the stage, or the overlay | C |
| **Grid** | One tile per era: plate, dates, title, 3 chips, 5 swatches, face, why glyph, measured/reused counts. 2–6 tiles per row. Group by era, by year, or all moments (a contact sheet, scoped to the range). Selecting two tiles opens a pair. This is the analysis view | V G |
| **Lanes** | The lane rack, listed below | V L |
| **Words** | The headline ladder: one row per chapter, subtitles with months, ¶ marks, "continued" | V W |
| **Story** | One section per era with quoted title, hero, 3 chips, why and When, and the barcode pinned as a minimap. Server-rendered, printable, indexable | V S |
| **Present** | Full screen: stage, spine and readout. The ride, with the era tint on the backdrop (the only place it appears). Landscape phones open this | V P |
| **Home** | Preset gallery and URL field | V H |
| **Peers** (later) | Stacked barcodes with locked playheads; alignment by calendar, brand age or era index; banner "4 brands: a panel, not an industry"; no wave bands below about 15 brands | — |

**Lanes in the rack:**
- Master (barcode)
- Hero (filmstrip, dHash strip)
- Change intensity
- Colour roles (×5)
- Palette
- Type (heading, body)
- Shape (radius, depth)
- Motion
- Icons
- Logo
- Style (reading)
- Words
- Voice (reading)
- Events [S4]
- Interludes
- Cast [S4]
- Stack
- Heirlooms, relics and echoes
- Archive (capture density, status, coherence)
- Review (local only)

Rack rules:
- Lanes without data stay listed under "+ Lane", greyed, with the reason.
- **Presets:**
  - Essentials: Master, Hero, Colour primary and cta, Type heading, Logo, Words, Events, Heirlooms, Archive collapsed.
  - Tokens: the token lanes.
  - Words: Words, Voice, Interludes, Events, Cast.
  - Evidence: Change intensity, Archive, Hero, Review.
  - All.
- The timeline is mirrored as a `role="grid"`: rows are lanes, cells are months, and every cell has a text value.

### 8.2 Density and settings

**Density:** Compact, Comfortable or Full for index rows, with a per-row override. The spine stays fixed.

| Setting | Default | Stored |
|---|---|---|
| Colour notation (hex, OKLCH, RGB) | hex | Local |
| Copy format | CSS, then the last used | Local |
| Compare mode | swipe, then the last used | Local and URL |
| Barcode encoding (palette by share, roles, primary) | palette by share | Local and URL (`bar=`) |
| Sampled months only | off | URL |
| Noise marks | hidden (banner counts them) | URL |
| Axis | calendar | URL |
| Order | newest first | Local and URL |
| Period frame | off | Local |
| Era tint | Present only | Local |
| Auto-flicker while F is held | off (at most 2.5 Hz) | Local |
| Ride speed | 0.6 s per moment, range 0.3–1.2 | Local |
| Transition style | by evidence, or cut | Local |
| Single-key shortcuts | on | Local |
| Date style | ISO (2016-10) or "Oct 2016" | Local |
| Light or dark chrome | system | Local; swatches always on a neutral surround |
| Reduced motion | follows the OS, can be overridden | Local |

### 8.3 Saved views

- A saved view is the canonical URL plus the lane layout, density and formats. Views are stored locally and appear in ⌘K and on Home.
- Lane layouts are global; pins, ranges and anchors are per brand.
- **Built-in views:**
  - Overview;
  - Every break (steps through the breaks in Then/Now);
  - Type history (Type lens, Lanes solo);
  - Colour roles vs now (Colour lens with the anchor at now);
  - Words;
  - Evidence;
  - Noise shown.
- Deleting a saved view shows an undo toast for 8 s.
- Syncing across devices waits for accounts (open question).

### 8.4 Sharing

Every view has a link, a `.png` (which is its OG image), a `.json` and, for era and break routes, a `.md`. A phone opening a desktop link falls back to the nearest view it supports and says so.

### 8.5 Embedding

- **Interactive:** `/{host}/embed?view=barcode|card|thennow&{state}` in an iframe.
  - Read-only. Keys work only once the frame has focus.
  - Honesty marks and the provenance line are locked on, with a link back.
  - A `postMessage` event `brandlore:playhead` reports the month (later).
- **Static:** `<img src="/{host}.png?size=1600x400">` for the barcode.

### 8.6 Agent and CLI hand-off

| Path | What it is | Status |
|---|---|---|
| Copy | Five formats plus patch, with the export contract | lib, new |
| Endpoint | `/{host}/era/{start}.tokens.{css,tw.css,dtcg.json,json,brief.md}`; every route has a `.json` twin | New |
| Full file | `brand-history.json` plus its JSON Schema | v0 |
| CLI, reproduce | The `npx brandlore ingest/extract/detect …` lines with exact flags (⌥⌘C) | Exists |
| CLI, tokens | `npx brandlore tokens https://stripe.com --era 2020-07 --format css` | Proposed |
| Local viewer | Drop `brand-history.json` or a `data/<host>` folder onto Home; it is parsed in the browser, never uploaded. `brandlore serve` (proposed) serves the folder with progress over SSE | Proposed |
| MCP | — | Later |

---

## 9. Accessibility and performance budgets

### 9.1 Image tiers

These are new: produced by a proposed `brandlore assets` command, pure code over the cache.

| Tier | Size | Format | Approximate weight | Use |
|---|---|---|---|---|
| `blur` | 16×10 | Inline base64 in `months[]` | ≤ 300 B | Placeholder |
| `dominant` | One hex | In `months[]` | — | Cross-fade underlay |
| `thumb` | 240×150 | Sprite sheet per year (12 cells), AVIF with a JPEG fallback | ~10 KB a cell; ~1.8 MB for 180 months | Skim card, filmstrip, phone scrub, Grid at small density |
| `scrub` | 480×300 | AVIF | ~20 KB | Desktop drag, plates, break-row pairs |
| `hero` | 1440×900 | AVIF q≈60 | ~120–250 KB (PNGs today: median 108–879 KB; Stripe 72 MB in total) | Committed stage, viewer |
| `full` | 1440 × ≤ 6000 | Progressive AVIF or JPEG | Varies | On request only, never preloaded |

**Preload order:**
1. Blur and plate of the playhead's era.
2. The thumb sheet for the visible years.
3. Scrub tier for both sides of every break.
4. Every era plate.
5. Hero tier for ±6 months around the playhead.
6. The remaining sheets, at idle.

Under `Save-Data` or a 2G connection: thumbs only, with the hero loaded on commit.

### 9.2 Budgets

| Metric | Budget |
|---|---|
| Slim payload (brand, months[], eras, boundaries, markers) | ≤ 1 KB raw per month; ≤ 60 KB gzip for 180 months. Full extract records lazy, about 30 KB each |
| Spine first paint, cached preset | ≤ 1.0 s desktop; ≤ 1.8 s mid-range phone on 4G |
| Stage LCP | ≤ 1.5 s desktop; ≤ 2.5 s phone on 4G |
| Images before first interaction | ≤ 400 KB |
| Initial JS (Travel and Index) | ≤ 170 KB gzip. Viewer modes, Lanes, Grid and Z3/Z4 are code-split |
| Scrub | ≤ 50 ms per new frame; barcode redraw ≤ 4 ms per frame; 60 fps pointer tracking |
| Commit to full resolution | ≤ 300 ms from cache; ≤ 1 s from network |
| Index | Rows virtualised beyond 3 viewports; plates lazy, 1 viewport ahead; an interactive viewer only on the active row |
| Decoded image memory | ≤ 24 heroes plus the sheets in view, LRU |
| Lanes view | Canvas; 21 lanes × 180 months redrawn in ≤ 8 ms; the DOM grid mirror updates on commit, not per frame |
| Server rendering | Index, Story and OG images; the spine hydrates on the client |

### 9.3 Keyboard and screen readers

- Everything works from the keyboard. Tab order: top bar → readout → spine → filter bar → index → rail. Focus rings are always visible.
- **The spine** is `role="slider"`.
  - `aria-valuetext` example: "October 2016, era 3 of 5, Camphor, tokens measured".
  - Home, End, PageUp and PageDown inside the slider step by year.
- **aria-live** (polite) announces only on commit, at most once per 500 ms. Example: "Era 4, July 2020 to January 2026, rebrand, high confidence, 5 measured months". Drag frames are never announced.
- **Structure:** chapters are `article` elements with an h2; breaks have an h3. The why line is text, with the glyph's meaning in `aria-label` ("Grade B, alongside").
- **Images** get alt text from data, e.g. "stripe.com homepage, captured 15 Oct 2016", plus "Changes: Whitney SSm A to Camphor; #008CDD to #6772E5; 6 px to 4 px".
- **The divider** is a slider with a percentage value.
- **Never colour alone:** hatch, dash, `!`, letters, ↺ · ◇ ¶ † ▭ ▨ ● ◐ ○. Swatch labels are always text.
- **Targets:** at least 24×24 px (WCAG 2.5.8), including 1-month eras and markers.
- **Chrome text contrast** ≥ 4.5:1. Swatches sit on a neutral surround.
- **Single-key shortcuts** can be turned off (WCAG 2.1.4). Keys are bound by physical position.

### 9.4 Reduced motion and flashing

- Cuts instead of fades; no strip swap and no pulses; still gap texture; peek by press-to-toggle.
- No auto-flicker. When auto-flicker is enabled, it is capped at 2.5 swaps per second (WCAG 2.3.1 sets the limit at 3) and works only while a key is held.
- The ride steps on cuts.

---

## 10. The data contract

`brand-history.json` v0 is assembled from the cache with pure code. Tags as in the header: **S3** exists in `eras.json`; **v0** assembly (copied or pure code); **S1+** a capture change; **S4**, **S5** new stages.

### 10.1 File, brand, archive and resolution

| Field | Tag | Used by |
|---|---|---|
| `schemaVersion`, `generatedAt`, core version, renderer revision, `provider` | v0 (`provider` S3) | Footer, errors, export header |
| `detectedAt`, `step`, `weights`, `thresholds` | S3 | Footer, E7, intensity lane |
| `brand.{host, brandName, startMonth, startReason, confidence, previousOwner{until, evidence}, previousDomain{host, handoffTs}, lastSeen, sparse}` | v0 from `identity.json` | Prologue, header, seam |
| `brand.foundedYear`, only when its source is verified | v0 | Prologue |
| `brand.window{from, to, defaulted, truncatedFrom}` | v0 (not saved today) | Stub |
| `brand.prologue[]{month, quote (entities decoded), archiveUrl}` | v0 | Chapter 0 |
| `archive.{firstCapture, monthsEverCaptured, perMonth[{month, captures, distinct}], cdxFetchedAt}` | v0 from `history.json` and `cdx.json` | Density strip, Z3/Z4 |
| `captures/{YYYY-MM}.json` (lazy): `[{ts, digest, status?}]` | v0 | Z3/Z4 ticks |
| `resolution[]{from, to, screenshotStep, tokenStep}` | v0 | Resolution chip, footer |

### 10.2 `months[]`: one per calendar month, slim

| Field | Tag |
|---|---|
| `month`, `status` (`measured`, `reused`, `image_only`, `unsampled`, `gap`, `skeleton`, `suspect`, `prologue`, `outside`), `statusReason`, `retryable` | v0. `skeleton` from `placeholderBoxes` where recorded; S1+ for older renders |
| `ts`, `archiveUrl` (`if_`), `renderedAt`, `reusedFrom`, `degraded`, `hasReference`, `coherence`, `damage` | v0 from `meta.json` and `extract/eras` |
| `roles{primary, cta, accent, surface, text}` plus `primaryConfidence` | v0 |
| `palette[≤ 6]{hex, share}` | v0 |
| `faces{heading, body}{key, displayName, fileStem}`, `radiusPx`, `depth`, `motion{tempoBucket, easing, measured}`, `icons{format, measured}`, `style{class, keywords}` | v0; display names need a face-name map |
| `logo{tier, hash, file}` | v0. The hash is computed in detect and thrown away today; keep it |
| `headline`, `subhead`, `title`, `headlineKey`, `copyProvenance` | v0, computed in detect today but not saved; S4 refines |
| `heroHash` | v0 from `fingerprints.json` |
| `eraStart`: null for gap, skeleton, suspect, unsampled, prologue | v0 |
| `markerRefs[]` | v0 |
| `score`, `components` against the previous measured month | S3 (`series`) |
| `img{thumb{sheet, cell}, scrub, hero, full, fullHeight, fullCapped, blur, dominant}` | v0 assets |
| `zones{h1, logo, cta, nav}` boxes at 1440×900 | S1+ |

### 10.3 `eras[]`

| Field | Tag |
|---|---|
| `start` (the key), `end`, `months[]` | S3, guarded |
| `monthsUsed{total, measured, reused, gaps}` | v0 |
| `durationToNextMonths`, `firstTs`, `lastTs` | v0 |
| `plateMonth`: readable, measured preferred, never broken | v0 |
| `representative` | S3 |
| `representative.spread` per field | v0 |
| `representative.basis{weighting: "by month" \| "by measurement"}` | v0 |
| `voice` with `{reading, model, abstained}`; `voiceBasis`; `voiceDrift` (null when either side abstained) | S3 with a v0 wrapper |
| `insights` plus `caveats[]` (`capped`, `counterBug`, `wallNotDetected`) | S3 plus v0 |
| `exports{css, tw, dtcg, json, brief}` paths | v0 lib |
| `title{factId, text, rule, continued}`, `subtitles[]`, `name{text, basis}`, `cast{in, out, wallDetected}`, `voiceQuotes[]`, `kept/lost/returned` | S4 |

### 10.4 `boundaries[]`, keyed by era start

| Field | Tag |
|---|---|
| `prevMonth`, `firstMonth`, `baseMonth`, `tsPrev`, `tsFirst`, `days` | v0 (`baseMonth` from detect) |
| `skipped[]{month, reason}`, `afterReadableLagMonths`, `unreadable{k, n}` | v0 |
| `between` (compatibility only; never drawn) | S3 |
| `openingScore`, `openedBy`, `margin`, `openingComponents`, `changeType` | S3 |
| `sustainedScore` (computed and dropped today) | v0 |
| `seenKind`, `kindsDisagree` | v0 from `verdict` |
| `chips[]` computed by lib compare from `prevMonth` → `firstMonth`, with display values, ΔE_OK and contribution, no no-ops | v0 fix |
| `kept[]` | v0 |
| `signatureChanges`, `signatureLabels` | S3 |
| `verdict` plus `model`, `pairSeen{then, now}` | S3 plus v0 |
| `confidence` plus `confidenceParts{score, margin, vision, sustained, readability, confirmation}` | S3 plus v0 |
| `provisional`, `suspectCapture`, `ownerChange` | S3 |
| `why{status: "not_run"}` | v0 placeholder |
| `window.switch`, `datedBy[]`, full `why`, `shippedWith[]`, `review` | S4 |

### 10.5 Markers, survival, cadence, quality

| Field | Tag |
|---|---|
| `markers.transients[]{month, kind: reverted \| campaign \| measurement_noise \| logo_not_seen_again, measuredAt, score, chips}` | `kind` and `measuredAt` v0; the rest S3 |
| `markers.minor[]` with structured verdict fields | v0 |
| `markers.repositionings[]{month, before, after, overlap, atBoundary}` | S3 plus a v0 flag |
| `markers.broken[]` | S3 |
| `dna.strict` (never rendered) | S3 |
| `survival[]{trackId, kind: colour \| face, role, shades[{hex, from, to}], since, eras{n, of}, neutral, alias}` | v0 |
| `cadence{intervals[] break to break, n, monthsSinceLastBreak, biggestBreak{start, score, margin}}` | v0 (`monthsSinceLastBoundary` S3) |
| `quality{confirmation, partial, cost, reference agreement per month, method}` | S3 plus v0 |

### 10.6 Libraries and files beyond the JSON

1. **lib compare**: chips, kept list and per-dimension distances. It is the same code detect uses and it ships to the web.
2. **lib tokens**: five formats plus patch, deterministic, with the export header.
3. **`brandlore assets`**: image tiers and sprites (§9.1).
4. **`progress.ndjson`** with `plan`, `cdx`, `month_rendered`, `month_extracted`, `candidate`, `confirmed`, `partial` and `done` events, plus `brandlore serve` over SSE.
5. **The saved plan quote** (`IngestPlan`).
6. **A JSON Schema and fixtures:** Stripe, Airbnb, and a synthetic single-era file.
7. **The homepage template lib** that Stage 5's mockup also renders (SPEC).

### 10.7 Assembly guards

Any of these fails the build.

1. No gap, skeleton or suspect month counts toward an era's `representative`. Today Airbnb has 6 gap months inside eras, and era 11 also has 3 skeletons.
2. Bands are derived from `tsPrev` and `tsFirst`, and any switch day lies inside the band.
3. Chips describe exactly `prevMonth → firstMonth`, and before ≠ after.
4. `monthsUsed` adds up to `months.length`. Export headers read from it.
5. Every transient has `measuredAt`.
6. Cadence comes from detected boundaries only, never from labels.
7. `foundedYear` is present only with a verified source.
8. Every model-written field sits under a `reading` object with `model`.
9. Predicted content exists only under `next`, with `predicted: true` and no date field.
10. Ids for eras, breaks and tracks are stable across reruns of unchanged input.

### 10.8 What Stage 4 must deliver, in priority order

1. **`why.status`** of `not_run` or `done` on every boundary. Explain writes `done` even when the result is none.
2. **The why as typed data:** `{grade, class, relation, gapDays, template, slots{}, citeIds[], alsoIds[≤ 2], noneReason, receipts}`. It is never free text. The rendered `text` is produced by the template lib and used for exports only.
3. **`window.switch{fromTs, toTs, probes[]}`**, with both bisection captures stored and rendered at 1440×900. This powers the Switch-pair basis and the Z3 probes.
4. **`datedBy[]{kind: bisection \| hn \| font_repo \| co_shipped}`**, kept separate from the why.
5. **Receipts:** counts; queries verbatim; the top 3 rejections, each with its rule; `sources[]{name, silent, firstCrawled}`; and readable k of n for each source, for `archive_silent`.
6. **`facts[]`:** verbatim text, `ts`, `archiveUrl`, and `raw_confirmed` or `rendered_only`.
7. **The monthly copy series:** headline, subhead, title and `headlineKey`. It feeds titles, subtitles, "continued", the Words lens, term search and echoes.
8. **`tracks[]`:** stable ids, runs and shades, with flags `neutral`, `alias`, `flicker` and `extractor_drop`, for colour, face (by file stem), logo (merged by run), phrase, customer and nav item.
9. **`derived`:** heirlooms, motifs, relics, echoes (both endpoints), rhythm, rituals, ledger and firsts, each with n and base rate.
10. **`events[]`:** precision (day, month or range), class and number of corroborating sources. **`interludes[]`:** month range and kind.
11. **Era title, subtitles, name and basis; cast with `wallDetected`; voice quotes as fact ids; `shippedWith` with base rates; kept, lost and returned.**
12. **`review[]`:** target ids that equal the UI's selection ids, with a status per target, so pending-A glyphs can render.

### 10.9 What Stage 5 must deliver, in priority order

1. **`next` as a branch:** `parentEraStart`, `predicted: true`, `generatedAt`, no date field, and tokens in the era schema, so copy, Diff and export work unchanged.
2. **`rounds[1..3]`:** a mockup at 1440×900 (the same viewport, so every compare mode works), tokens, scores (cohesion, recognisability, trend fit), `fixes[]`, and `finalRound`.
3. **`rationale`:** `kept[]` (track ids); `borrowed[]` and `ignored[]` (trend ids, each with its state, a curve slice and n); `groundedIn[]{name, image, link}`.
4. **`backtest`:** `eligible` and `reason`; `hiddenEraStart`; the predicted tokens and mockup; distance per dimension to what shipped; the trend-only baseline per dimension; `win`; and a reference to the global scoreboard.
5. **`trends` file:** monthly share per feature across the watchlist, its state, n watched, and a `nonDiscriminating` flag (Vercel's "gradient" fires on 27 of 27 months).

---

## 11. Build order for the web app, smallest useful first

Each step is verified by reading its real output for Stripe and Airbnb before the next one starts.

| Step | Ships | Depends on | Done when |
|---|---|---|---|
| 0 | Core: v0 assembly with all guards, JSON Schema, fixtures, lib compare, lib tokens | Cache only | Airbnb shows no gap inside an era; Stripe era 4 reads 5 measured / 19 reused; the 2014-10 band contains 16 Jul; cadence reads 36/45/69 |
| 1 | **Index page, server-rendered:** spine (canvas plus slider mirror) with the state vocabulary, bands and markers; chapter and break rows with static 2-up pairs (AVIF converted at build time); rail Era, Tokens and Proof; five copy formats; footer; routes plus `.json` twins; Home preset list | Step 0. **No sprite** | A design engineer copies Stripe era 4 tokens in under 30 s, and the values match the file byte for byte |
| 2 | **Then/Now:** the viewer component with 4 modes, F flip, opening and plate bases, pin, the named skip chain, free and cross-brand pairs, the Diff tab, flags (local), share sheet, `.png` OG twins | Step 1 | Airbnb era 11 names its 21-month skip; the PNG keeps every honesty mark |
| 3 | **Travel stage as the default** at `/{host}`: image tiers and sprites, scrub tiers, skim card, readout, evidence-scaled transitions, ride and shuttle, Z1–Z2, phone loupe and sheet | `brandlore assets` | Scrub ≤ 50 ms per frame; a reduced-motion pass |
| 4 | **Lenses and anchor distance row** (core-flagged change points only); Lanes view with presets and grid mirror; Grid; Words; Story | Step 3 | Pinning the anchor at Jul 2020 with the Words lens lights up Apr 2016 |
| 5 | **Z3/Z4 capture views; charging up** through `brandlore serve` plus `progress.ndjson`; Home plan card with CLI hand-off; drop-a-file viewer | Core progress stream, saved plan | A local Stripe run shows every phase and supports scrubbing |
| 6 | **Stage 4 slots filled:** why component (9 states), When row, switch pair, event and interlude lanes, titles and names, tracks (blame, heirlooms, relics, echoes), receipts, review badges | Stage 4 | All four none reasons render on real breaks; no free-text why reaches the DOM |
| 7 | **Stage 5:** Next slot and forecast state, takes, rationale, Then/Now/Next, backtest ghost | Stage 5 | Exports and PNGs from Next carry the predicted flag |
| Later | Peers (about 15 brands), embed `postMessage`, MCP, account-synced saved views | Data scale | — |

---

## 12. Open questions only the product owner can answer

1. **Era tint.** It appears only in Present here. Is the colour cross-fade backdrop SPEC describes core enough to the brand that it should be on in Travel, at the cost of tinting what people judge and screenshot?
2. **Period browser frames.** They are off by default here because they can read as a claim about which browser was used. Keep them off?
3. **Evidence-scaled transitions.** Airbnb's history will mostly dissolve, because 10 of 11 breaks are low confidence. Accept that the most-churned brand gets the least spectacle?
4. **"Overdue".** product-direction calls it a conversation starter for agencies; this spec bans due dates and "overdue". Confirm the ban.
5. **Representative weighting.** Should an era's token values weight reused months (by month, so time held counts) or only measured months? Stripe era 4's values rest on 5 measurements either way. The answer changes the export header wording.
6. **Flags.** On the hosted site: a public review queue (crowd confirmation), or local only? And who confirms grade A before it can name an era?
7. **Hosted runs.** The hosted site never runs arbitrary URLs and only shows the CLI line. Should there ever be a "request this brand" queue?
8. **Image rights.** Can the hosted site serve full-resolution 1440×900 and full-page renders of third-party homepages publicly, and index them in Story pages? Or should it cap resolution and link to the archive for the rest?
9. **Fonts in exports.** Is metadata only (no `@font-face src`) the line? Should exports link to foundry pages?
10. **Naming.** Rename the CLI binary from `eras` to match Brand Lore? And what is the domain for the endpoint URLs in export headers?
11. **Presets.** Which 15 brands, and must a brand have held-out labels before it is featured?
12. **Predictions on thin brands.** Show a Next era for brands that cannot be backtested (fewer than 3 eras, such as Linear), or hide it there?
13. **Accounts.** Are accounts in scope for synced saved views, or are local views and URLs enough for v1?
14. **Usability pass.** The timings (0.6 s per moment, 2 s dwell, 160 ms fade, 450/280/200 ms transitions), the zoom thresholds and the ten core keys are design choices, not tested ones. Can three or four design engineers try them on the Stripe and Airbnb files before step 3 freezes them?

---

## 13. Corrections from the completeness check (these override §1–§12)

1. **Remove the `skeleton` month state. The data contradicts it.** Airbnb 2022-07, 2023-01 and 2023-07 are complete, readable homepages: logo, search bar, category row and four listing cards in `data/airbnb.com/snapshots/{2022-07,2023-01,2023-07}/hero.png`. They passed ingest's own skeleton check (`packages/core/src/ingest/checks.ts`: hero text 1119, 473 and 565 chars). Their 59, 31 and 57 "placeholder boxes" are a few below-the-fold bars that had not loaded. The real skeletons (2022-10, 2023-04, 2023-10) are already gaps (`blank_page`).
   - §4.2: replace the `skeleton` row with: "`partial_load` is an advisory flag, not a state. Capture card line: 'Some regions had not loaded (59 placeholder boxes); the ingest skeleton check passed.' No barcode mark, no banner, usable as a compare side."
   - P14 example: replace with "Then side: Jul 2020 is a suspect render ('Sorry, something went wrong'); Apr 2020 and Jan 2020 are error pages. Last readable: Oct 2019, 12 months before the break."
   - Decision 19 reason: "Airbnb 2020-10 has no readable Then side for 12 months."
   - §11 step 2 Done: "Airbnb 2020-10 names its 12-month skip."
   - §7 era-11 example: "12 months listed: 4 gaps, 8 readable."
   - Drop `skeleton` from §10.2 and from guard 1.
   - Add to §12: "lore-and-triggers §3.7 calls Airbnb 2022-07 a skeleton; it is not. Fix it there before `archive_silent` is built."

2. **Most role colours were set by Claude, so the four-register rule breaks.** Style-pass swaps (`*_llm`) are on almost every month:
   - Stripe era 4: `text_llm` on all 24 months.
   - Linear era 2: `primary_llm` on every month.
   - Vercel era 2: `primary_llm` on every month.
   - Airbnb era 11: `primary_llm` on most months.
   - Stripe's 2023-07 transient is `primary_llm: swapped #635BFF -> #0A2540` (`data/stripe.com/extract/brandlore/2023-10.json`, which reuses 2023-07).

   Changes:
   - Add a row to the §1.3 rule 4 table: "Measured value, model role | monospace value plus a ◆ 'role: Claude' tag | a hex measured on the page whose role was assigned or swapped by the style pass."
   - Remove "`*_llm` swaps" from the Reading row. Only the swap's prose goes into the value card's reading panel.
   - §10.2: add `roleSource{primary|cta|accent|surface|text: rule|token|style_pass}` and `rolesBeforeStylePass{…}` (v0, parsed from evidence).
   - §4.3: "The 20% primary floor uses `rolesBeforeStylePass.primary`; the barcode never changes because of a model choice. A ◆ tick in the sampling row marks months where the style pass changed primary."
   - §4.8 transient hover: "Primary role swapped by the style pass (#635BFF → #0A2540); Claude's vision check saw no change."
   - Export rules: "Lines whose role came from the style pass carry `/* role set by Claude style pass */`; JSON adds `\"roleSource\": \"style_pass\"`."
   - Chips: ◆ on any chip with a style-pass role on either side.

3. **Split the single month status into two axes.** One enum cannot hold states that occur together (reused plus suspect; image-only inside a band). Also, §10.2's `eraStart: null` for unsampled slots would break every quarterly era into dashes (Airbnb: 118 of 178 slots are unsampled).
   - Replace §10.2 `status` with:
     - `capture: ok | gap | suspect | unsampled | prologue | outside`
     - `tokens: measured | reused | none`
     - `inEra`: null only for gap, suspect, prologue, outside, and slots inside a band
     - `inBand`: break id or null
     - `inRepresentative`: true only for capture ok with tokens measured or reused
   - §4.2: add "Drawing precedence: capture state first (gap > suspect > prologue/outside > unsampled), then token state (reused hatch, image-only dotted edge)."
   - `image_only` becomes `capture ok + tokens none`.

4. **Inside a band, do not hold the previous palette.** Decision 8 paints image-only and unsampled slots in the old colours right up to the band's end. That implies the switch happened at the end. Stripe 2016-08 and 2016-09 would read as old even though the switch day is unknown.
   - Add to §4.2 and §4.3: "Slots with `inBand` set draw the band's neutral 40% fill, never a held palette; their own hero still shows on the stage."

5. **Define the nouns. "24 snapshots" is wrong.** Stripe era 4 covers 67 rendered months (monthly 2020-07..2026-01). Of those, 24 have tokens (5 measured, 19 reused) and 43 are image only.
   - Add §2.0 Glossary: "capture = one archive timestamp; render = our screenshot of one capture; token month = a render with tokens (measured = extracted, reused = copied from an earlier render); image only = a render without tokens."
   - Replace "24 snapshots: 5 measured · 19 reused · 0 gaps" with "67 renders · 24 token months (5 measured, 19 reused) · 43 image only · 0 gaps".
   - Era 3: "43 renders · 15 token months (8 measured, 7 reused) · 28 image only".
   - `monthsUsed{renders, measured, reused, imageOnly, gaps, unsampled}`.
   - Guard 4: "renders + gaps + unsampled = calendar months in the span".
   - Band hover, replacing "3 captures, 0 unreadable": "2 renders inside (Aug, Sep 2016, image only) · 0 unreadable · {n} archive captures not rendered".

6. **One vision verdict compared an unreadable capture, and one era ends on a gap.**
   - Airbnb 2020-10's verdict is cached as `data/airbnb.com/confirm/2020-10.from-2020-01.json`: Claude compared Jan 2020 (an error page) with Oct 2020.
   - Era 8's `end` is 2020-01, that same error page.
   - The 2020-10 logo chip's before value is `2020-01.logo.svg`, extracted from it.

   Changes:
   - §10.4: add `verdict.pairSeen{then, now, thenReadable, nowReadable}`, copied from the confirm cache.
   - §6.1 new row: "A verdict that compared an unreadable side is shown struck in its reading panel: 'Claude compared Jan 2020, an error page; this verdict is not evidence.' Confidence part: 'vision: not valid (unreadable side)'."
   - Guard 11: "An era's `end` is its last readable month (`lastListedMonth` keeps the old value)." Era 8 header: "Oct 2018 – Oct 2019 (last readable)".
   - Guard 12: "No chip value may come from a gap or suspect month."

7. **The chips, the score and the Then image come from different months.** `detect/eras.ts` builds chips from `topChanges(prev.brand, first.brand, opening.score)` but computes the score base→first. That is why Airbnb 2013-10 shows `#00B0FF → #00B0FF`: prev (2013-07) is a vision-same transient, and the base (2013-04) differs.
   - Replace guard 3: "Chips, contributions and the Then image describe one pair. Then = `baseMonth` when the month before the band is not the detector's base. Label: 'Then: Apr 2013 (the detector's base; Jul 2013 was a blip)'. Otherwise Then = `prevMonth`."
   - P12: replace "contribution against `openingScore`" with "contribution on the pair on screen".
   - P9 chips header per basis:
     - Opening: "Changes between the two captures on screen".
     - Era plates: "Changes between the eras' most common values (not the two captures on screen)".
     - Switch: "Changes between the two bisection captures".

8. **Map the vision verdict to a kind, and stop overloading the stroke.** Vision returns `same | refreshed | rebranded | different_site | broken_capture` plus `layout: same | reflowed | redesigned` (`detect/confirm.ts`). `changeType` is `rebrand | redesign | refresh | repositioning | campaign | ownership_change`. Without a map, ≠ fires on all 8 Airbnb redesigns and on Stripe 2026-04.
   - Add to §6.1:

     | Vision verdict | Seen kind |
     |---|---|
     | rebranded | rebrand |
     | refreshed, layout redesigned | redesign |
     | refreshed, layout same or reflowed | refresh |
     | different_site | ownership_change |
     | broken_capture | no kind; that side is suspect |
     | same | never on a break |

   - Add: "≠ today: Airbnb 2012-07, 2013-10 and 2022-01 (seen weaker); Vercel 2026-07 (seen stronger: measured redesign, Claude saw rebranded)."
   - §4.6: replace "The stroke and the transition use the weaker of the two kinds" with "Stroke = break confidence only. Kind letter = measured kind, plus the seen kind in lowercase when they differ (R≠f). Transition = the weakest of confidence tier, measured kind and seen kind. Kind filter counts the measured kind and is labelled 'Kinds: measured'."
   - Use `ownership_change` (O), not "owner change".

9. **The pre-Stage-4 title fallback would title Airbnb era 9 with a campaign.** Its opening headline is "Go Near" (the 2020-10 repositioning). That contradicts §6.3 and lore §4.2 (skip known campaigns; use the modal headline if it holds half the era; fall back to the title tag).
   - §3.5 item 2, replacing the v0 fallback: "Before Stage 4 the h2 is the date span ('Oct 2020 – Oct 2021'). The opening headline sits beneath it in the cited register, tagged 'opening headline · not yet checked for campaigns'. A quoted h2 needs `title{rule}` [S4]." Apply the same to E1, Grid, Story and era labels.
   - §10.2: "`headline`, `subhead` and `title` are computed for every rendered month (Stripe 145, not only the 60 token months), so lore's subtitle 'Financial infrastructure for the internet' (2022-11) resolves to its month."

10. **Fix numbers that do not match the files.**
    - §4.6: replace "4 of 6 captures unreadable" with "3 of 3 renders inside are unreadable (Jan and Apr 2020 error pages, Jul 2020 suspect)". The band runs Oct 2019 → Oct 2020, 366 days.
    - §4.9 Vercel: "Jan 2012 – Mar 2020 · 99 months · 33 quarterly attempts, none readable · previous owner until 2018-12 (Claude's reading) · previously zeit.co".
    - §4.2: "15 gap reasons", not 16.
    - Reused copy: replace "same CSS fingerprint" with "similar CSS and a same-looking hero as Apr 2024" (`extract/fingerprint.ts` `isUnchanged`).
    - Header stat: "5 eras · Apr 2012 – Oct 2026 · brand from Oct 2011, 3 months not rendered" and "last break Apr 2026, 6 months before detection (31 Oct 2026)". Add: "'now' = the latest readable month in the file, never today's date."
    - §7 single-era example: use the synthetic fixture, not Linear (Linear has 2 eras).

11. **Add a copy table for gap reasons, and correct the CLI lines.** `ingest/types.ts` defines 15 `BrokenReason` values. `store.ts` `retryableGap` adds `unsettled`, and both it and `archive_error` retry on a plain rerun.
    - Add §4.2a, one user-facing line per reason, each naming the archive or the site as the subject:

      | Reason | Line |
      |---|---|
      | no_capture | The archive has no capture this month |
      | archive_error | The archive did not answer when we asked |
      | precheck | The archived page failed the quick check (error, challenge or near-empty page) |
      | nav_error | The archived page would not load |
      | redirect_loop | The archived page redirects in a loop |
      | redirect_offsite | It redirects to another site |
      | redirect_unarchived | It redirects to a page the archive never captured |
      | redirect_drift | The archive replayed a capture from a different date |
      | bot_wall | The archive captured a bot-check page |
      | http_error | The archive captured an HTTP error |
      | wayback_error_page | The archive showed its own error page |
      | blank_page | The capture rendered blank or as a loading skeleton |
      | error_page | The site served an error page that day |
      | missing_css | The capture's stylesheets are not in the archive |
      | unstyled | The capture renders without its styles |

    - Add: "`retryable` comes from `retryableGap`, not from the reason."
    - Retryable gap and partial banner: `npx brandlore ingest https://airbnb.com` ("a rerun retries archive errors automatically"), not `--recheck`.
    - Suspect panel: `npx brandlore ingest https://airbnb.com --recapture-suspect`.
    - Unsampled panel and truncation stub: show the full chain, `npx brandlore ingest https://airbnb.com --step monthly --from 2019-06 --to 2019-06 && npx brandlore extract https://airbnb.com --months 2019-06 && npx brandlore detect https://airbnb.com`, with "the first line alone gives a screenshot, not tokens".

12. **Fix transient edge cases that exist in the data.**
    - Airbnb's 2024-01 transient sits on an error-page gap (tokens from an error page). Guard 13: "No marker sits on a gap or suspect month; such markers are dropped and counted in `quality`."
    - Airbnb 2025-10 is a campaign headline *with* token chips. Change `kind` to `kinds[]` and add: "A campaign with chips draws ◇ on the interlude lane and a · notch on the barcode."
    - Reuse groups mix kinds (Stripe 2023-07 noise, 2024-01 "reverted by 2024-04"). Add: "A reuse group takes the kind of its `measuredAt` month."
    - Add a glyph for `logo_not_seen_again`: "⊘ notch, hidden by noise."
    - Rename `measurement_noise` to `vision_same`, hover "Claude saw no change; the token change is likely noise".

13. **Take value evidence from a month that holds that value.**
    - Stripe era 4's representative accent is `#0A2540`, but `representative.evidence` (from the last month) says `accent_llm: swapped #635BFF -> #00D4FF`.
    - §10.3: add `representative.evidenceBy[field]{month, rule}`, taken from the latest month holding the representative value.
    - Fix the §5.6 export example to include `--brand-accent: #0A2540; /* role set by Claude style pass */`. Today the example silently drops accent, which breaks its own null rule.

14. **Identity is a model reading.** `identity.json` has `model: claude-haiku-5-5`, and `startReason` is model prose. Brand start, previous owner and the edge of the prologue are all its decisions.
    - Add to rule 4's Reading row: "identity: brand start, previous owner, `startReason`".
    - Plan card, header and prologue: "brand start Oct 2011 · Claude's reading (medium) · evidence: different brand name".

15. **`coherence` and `damage` exist nowhere in `packages/core/src`.**
    - In §10.2, P3 and §7, replace them with: "`coherence{maxStylesheetDriftDays}` [v0, computed from `styles/index.json` timestamps]". Drop "damage", or define it as `cssFailed`/`cssOk` from `meta.attempts[].facts`.

16. **Make spine objects reachable by keyboard.** A `role="slider"` cannot contain focusable children, yet E2, E5 and N8 rely on "Enter on a focused break".
    - §9.3 add: "After the slider in tab order, a `role="toolbar"` 'Spine objects' row with roving tabindex lists eras, breaks and markers in time order; ←/→ move between them; Enter selects."
    - Replace "Home, End, PageUp and PageDown inside the slider step by year" with "PageUp/PageDown step a year; Home/End go to the first and latest moment".
    - Add: "↑/↓ on the focused slider step a year (ARIA slider pattern); with the colour lens on, ↑/↓ step the role only when the lens row has focus." This replaces F1's bare "↑/↓ picks the role".
    - Add: "Space plays only when focus is on the body, stage or spine; on buttons it keeps native behaviour."

17. **⌘⇧C and ⌥⌘C belong to the browser.** On macOS they open the DevTools inspector or console in Chrome, Firefox and Safari.
    - Replace with: "`Y` copies the canonical link of the view (GitHub convention). The CLI line is copied from the 'Use it' row or ⌘K 'copy cli', with no chord."
    - Update §5.6 K11, §5.7 S3 and §5.9.

18. **Bind letters by character, not position.** Binding letters by `event.code` loses the mnemonics on AZERTY and QWERTZ (A for anchor lands on the key labelled Q).
    - Replace decision 17's text with: "Letter shortcuts bind by `event.key` (mnemonic). Punctuation and positional keys (`[ ] , . \ + -`) bind by `event.code`, with labels from `getLayoutMap`. `?` binds by `event.key`."

19. **Renumber the colliding ids.** §5.5 reuses P1–P10, which collide with §5.3 P1–P17 and with the requirement ids P1–P5. "Refused (§5.3, P8)" in §4.2 and "(§5.5, P8)" in E11 are ambiguous.
    - Rename §5.5 to R1–R10. Point §4.2 at "§5.3 P8" and E11 at "R8".

20. **Resolve the touch conflicts and give every trigger a touch path.**
    - §5.10: "In compare, a horizontal drag on the image always moves the divider (handle or image). Stepping the Now side uses the readout ‹ › only. Swipe-for-break works only outside compare and at 1× image zoom. Swipe left = later."
    - K4 vs F9: "A tap on a swatch copies hex. Long-press opens a menu: Copy OKLCH, Copy CSS line, Highlight everywhere."
    - Fill the touch columns:
      - N5: "readout long-press → 'Token months only'".
      - N6: "tap a year label".
      - N16: "long-press Play → 'Breaks only'".
      - N21: "double-tap a column at Z2".
      - E9 free pair: "long-press a second thumbnail → 'Compare with playhead'".
      - Undo: "every view edit shows an Undo toast for 5 s".
    - New rule §5.0: "Nothing is hover-only. Every hover card also opens on keyboard focus after 300 ms and on long-press (500 ms with no movement; more than 6 px of movement within 300 ms starts a scrub)."
    - Phone index cards: "The swipe viewer drags by its handle only, so vertical scrolling stays native."

21. **Scroll-spy contradicts rule 2 and can loop.**
    - Rule 2: "Only a click, a release, a key or scrolling the index moves the playhead."
    - N12: "Scroll-spy uses `replaceState`, and is suppressed during programmatic scrolls (N3's scroll on release, N7, deep links) and for 300 ms after them."
    - §2.2: "A selection clears when the playhead leaves the selected object's span (a break: its band ±1 slot). Until then the rail shows a pill: 'Selection: Break Oct 2016 · playhead at Mar 2018 · ×'."
    - E5: replace "The stage moves to the break's Now side" with "The playhead moves to the Now month (one history entry)".

22. **Complete the Esc order.** §2.5 and §5.5 P1 disagree.
    - §2.5: "Esc closes, in order: chord hint → popover or hover card → palette → share or flag sheet → one Proof card (Backspace too) → locked highlight → selection → Then/Now → forecast state → range → pin → lens → zoom."
    - §5.5 P1: replace "Esc closes" with "Esc pops one card".

23. **Fill the deep-link gaps.**
    - Capture-level pairs: `/{host}/{ts14}...{ts14}` (switch pair, Z3/Z4 comparisons).
    - Add to §2.4:
      - `bar=` (listed in §8.2 but missing from §2.4)
      - `hl=track:…` (locked highlight)
      - `q=` (term search)
      - `group=era|year|all` (Grid)
      - `solo=` (Lanes)
      - `round=1..3` and `ghost=1` (Next)
      - `iz=2,0.42,0.18` (image zoom and centre)
    - Host twins are ambiguous: `/stripe.com.md` reads as the host `stripe.com.md`, since `.md` and `.app` are real TLDs. Rule: "Twins append to a path segment, so `/{host}/index.{json,png,md}` and `/{host}/2016-10.json`; never to a bare host."
    - Add: "`/{host}` normalises (lowercase, strip scheme, `www.`, path) with a 301. `/zeit.co` redirects to `/vercel.com` with the rename seam selected."
    - Flags store `{id, prevMonth, firstMonth, detectedAt}` so they survive the stale-era redirect.

24. **Minor ticks have three different defaults.** §4.8 says "always shown on single-era brands", §7 says "on by default when ≤ 2 eras", and F6 defaults `noise=0`.
    - Pick one: "Minor ticks are shown by default when a brand has ≤ 2 eras (Linear); transients are always hidden by default; `noise=1` shows both." Apply it in §4.8, §7 and §2.4.

25. **Zoom geometry and placement.**
    - Z3 at "~10 px per day" does not fit: Stripe 2016-10 needs about 1,520 px and Airbnb 2020-10 about 4,260 px against a 1,012 px track. Replace with "Z3 fits `tsPrev − 30 d … tsFirst + 30 d` to the track (about 6.7 px/day for Stripe 2016-10, 2.4 px/day for Airbnb 2020-10)".
    - Break line before Stage 4: "drawn at `tsFirst`, labelled 'first seen 15 Oct 2016'". The left edge of the month column implies a date before any new capture.
    - Define Z: "Z zooms one level around the selection, otherwise the playhead (Z0→Z1 era→Z2→Z4); Z on a selected break → Z3."
    - Phone: "The prologue and Next collapse to 16 px tabs under 600 px." At 48 + 56 px they take 28% of a 370 px strip.

26. **Show confidence wherever a break appears.**
    - Grid tile, Story section, skim card at an era start, chapter PNG and embed card each get "Measured kind · Claude saw · break confidence".
    - Rename the parts so the two confidences cannot be confused: "break confidence: low" and "Claude's certainty: medium".
    - Add: "Margin 0 shows 'at the threshold' (Airbnb 2022-01)."

27. **Keep new thresholds out of the UI and the v0 assembly** (overfit protocol).
    - "Readability is a displayed confidence part; it never changes the `confidence` label unless detect changes under the held-out protocol."
    - "`kept[]` uses detect's own per-component thresholds through lib compare."
    - Replace ⌘K's "within ΔE 0.02" with "lib match (the dna/heirloom ΔE 0.08)".
    - "Bands are never narrowed from hero hashes. Narrowing needs extracted image-only months."

28. **Map chip components to lenses.** Airbnb and Vercel chips include `texture` (for example `photo+flat → gradient+photo+shadow_soft`), and the score has a `hero` component. Neither has a lens.
    - Add to F1:

      | Component | Lens |
      |---|---|
      | primary, cta, accent, surface, text | colour, with `role=` |
      | type | type |
      | shape | shape |
      | logo | logo |
      | hero, texture | layout |

    - Texture chips render as tag lists labelled "texture tags (rules)".

29. **Face identity fails on Vercel; type needs a visual.** Vercel's heading families include `__geistSansFont_9294e1`, `__geistSansFont_8289af`, `__geistSansFont_deb525` and `__Inter_e7970e`.
    - §6.4: "When face keys are hashed build names, identity is 'unresolved'. The type lane draws one span with 'name match only' and never a face change."
    - Display names: "Without an entry in the face-name map, show the raw key with '(CSS name)'."
    - Add: "Type is shown as its name plus a crop of the H1 from the hero (needs zones [S1+]); it is never set in a substitute font presented as the brand face."

30. **Add a logo-not-captured state.** No Airbnb logo was captured from 2013-01 to 2017-01. Logo lens and chips: "'logo not captured' hatch; never 'no logo'."

31. **The Stage 4 contract needs these so the why can be designed without guessing.**
    - `why.status: not_run | done | stale`, plus `why.boundaryRef{prevMonth, firstMonth, tsPrev, tsFirst, detectedAt}`. Assembly sets `stale` on a mismatch, rendered "Explained for an earlier detection; rerun explain".
    - A template registry table (id → slots → rendered line) owned by lib, using the lore names: "B, coincident" and "C, structural" (the spec says "alongside" and "came with").
    - Relations `inside | lead | lag | retro`. `lag` gets "after the switch, cannot be the why" and a hollow glyph.
    - "`{d1}`, `{d2}` are the core window C. The 'searched' bracket draws the search window S (C ± one step)."
    - Switch guard written half-open, `(tsPrev, tsFirst]`.
    - `events[]{id, class (13 + other), date{from, to, precision}, sources[]{name, url, ts}, factId, corroboration}`, with relation and gap days stored per (event, boundary).
    - `why.review{status: pending|confirmed|rejected}` on the why itself.
    - `lore.status{ranAt, version, explained k of n}`.
    - "Switch-pair captures are extracted too; otherwise the Switch basis shows images only, with 'chips: opening pair'."

32. **The Stage 5 contract needs these.**
    - `next.status: not_run | done | ineligible{reason} | stale | failed` and `next.basedOn{detectedAt, lastEraStart}`.
    - `rounds[]{scores (scale stated, 0–1), passed}` and `stopReason: passed | max_rounds`.
    - `mockup.copySource`. Any brand copy inside a mockup is quoted and labelled.
    - `backtest.cutoffMonth` with "trained on months up to {m}", and `tasteVerify` beside the per-dimension distances (SPEC: "Taste Verify plus a color and type distance").
    - The global scoreboard reads from a named file.
    - Guard: "`rationale.kept[]` and v0 `survival[].trackId` share the `t:{kind}:{slug}` namespace."

33. **SPEC inputs and Home are under-specified.** SPEC says: "One URL field. Optional: a date range and a 'compare with' URL."
    - Add §3.7 Home anatomy:
      - URL field, a date range (fills `--from/--to` in the plan) and "Compare with" (opens `/compare/{a}@{latest}...{b}@{latest}`).
      - Preset card: real barcode, era count, last break, first quote, prologue line on hover, keyboard grid navigation.
      - States: unknown host, not archived, no JavaScript.
    - Add decision 24: "Q7 (is the current look dated) is deferred to the trend engine; no slot in v1."

34. **Fix token export naming so the output is byte-stable.**
    - Add a naming table to lib tokens:
      - CSS: `--brand-{role}`, `--brand-font-heading`, `--brand-radius`.
      - Tailwind v4 `@theme`: `--color-brand-{role}`, `--font-brand-heading`, `--radius-brand`.
      - DTCG: `brand.color.{role}` with `$type`, `$value`, `$extensions.brandlore{months, roleSource}`. Pin the DTCG version in the header.

35. **The payload budget does not add up.** Headline (up to 200 chars), subhead (up to 300) and blur (about 300 B) alone approach 1 KB per month.
    - §9.2: "Derive, don't store: `archiveUrl` and image paths come from `host`, `ts` and `month`. Copy (headline, subhead, title) and blur placeholders move to a lazy `copy.json` and a blur sheet."

36. **Prologue edge cases.**
    - "When `prologue[]` is empty and there is no previous owner (Linear), there is no chapter 0. A 16 px 'starts Apr 2019' cap replaces the block."
    - "Order at the left edge: prologue | truncation stub | window (Stripe has both)."
    - "An expanded prologue shows the title cards, never gap hatch. The gap reasons are listed in its Proof card."
    - Prologue `archiveUrl` comes from `history.json`, which holds one timestamp per month.

37. **Compare semantics.**
    - P7: "Swap flips the left and right sides. Labels read A/B whenever the left month is later than the right."
    - P2 in era 1 with no pin: "F shows 'Now' (the latest readable month)."
    - P13: "`[ ]` in compare clears the pin and opens the next break pair (undoable)."
    - `, .` act on the divider in swipe mode, on opacity in onion mode, and do nothing in 2-up and difference.

38. **Record model ids at write time.** The ids exist today: vision verdicts in `confirm/*.json` (`claude-opus-5-5`), style pass in `extract/brandlore/*.json` `source.model`, identity in `identity.json`. Voice is not recorded.
    - Guard 8: "`reading.model` is copied from these records. When none exists (voice today), show 'Claude (model not recorded)'; never infer it from current code."


Evidence checked: data/airbnb.com snapshots 2022-07, 2023-01, 2023-07 and confirm/2020-10.from-2020-01.json; data/stripe.com/extract/brandlore/2023-10.json; packages/core/src detect/eras.ts, detect/confirm.ts, ingest/types.ts, ingest/store.ts, ingest/checks.ts, extract/fingerprint.ts, cli.ts.
