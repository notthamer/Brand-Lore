# Company timeline plan (approved 2026-11-03, amended 2026-11-04)

> Status: resumed 2026-11-04. Tasks 1 to 4 are done (pre-registration; web search and the verify gate; placement in brand-history.json; the display in the chronicle). Task 5 (Wikidata) is next. Amendments from the owner on 2026-11-04 ("focus on the lore: Series B raises, CEO changes, acquisitions … we need a parallel web search … this is the gossip, get what we can for each era and place it"): web search moves first; it runs as parallel passes per class group; verified events are placed under the era they fall in. The open decisions at the end are answered.

## Context

The design story is measured well, but the lore is thin. The owner wants the company's history beside the design history: funding rounds, CEO changes, design-lead hires, agencies, acquisitions and renames, each dated and sourced. It has to work for any brand: a public giant with a long record, a startup with three press mentions, or a tiny company with no public record at all.

Today the pipeline has none of this:
- B1 reads only the brand's own homepages.
- B3 (newsroom, Hacker News, rename) and "rung 6" (outside web search) are planned in `docs/stage-4-draft.md` and `docs/lore-and-triggers.md` but not built.
- `brand-history.json` has `lore` and `boundaries[].why` as `not_run`.
- Nothing calls an outside source except the archive, RDAP and Taste. No `web_search` tool is used anywhere.

The outcome is a new Stage 4 step, `brandlore timeline <url>`. It builds a verified company timeline from a fixed set of source adapters. The timeline is shown on the brand page's company lane and in "also at the time" boxes, never as a cause in v0. It scales because each source is optional, cached, paced and budgeted, and "no public record found" is a first-class, well-presented result.

## Rules carried over (they bind every task)

- **Cite or none.** An event exists only with a date, a URL and a quote found in the fetched page (`DECISIONS.md`, Stage 4 pre-registration). A guessed fact is a bug.
- **Date is not cause.** Timeline events attach to a break only as "Also at the time: {X} ({date})", at most 2 per break (`stage-4-draft.md`, C1 templates). "Because" is never used in v0. Lag events (after the new era began) never attach to it.
- **Windows** come from `src/events/window.ts`: core window C = (tsPrev, tsFirst], search window S = C ± 91 days, via `windowFor`, `relationOf` and `gapDays`.
- **Leadership: a hire is never inferred** (`lore-and-triggers.md` §3.1). It must be stated by a source.
- **Banned words, the held-out protocol and the null test** apply as written (`DECISIONS.md`, `docs/overfit-audit.md`). No brand names appear in `src/timeline/**`; the held-out guard test (`test/heldout-guard.test.ts`) is extended to that path.
- **Schema is frozen: additive only** (`src/history/schema.ts`). The contract already defines `events[]{id, class, date{from,to,precision}, sources[]{name,url,ts}, factId, corroboration}` (`brand-history-contract.md` §8 item 10). We fill that rather than invent a new shape.

## New rule to pre-register: people

There is no privacy rule today. Proposed, logged in DECISIONS before any run:
- A person is named only in a company role (founder, CEO, chief or head of design, design director, creative director), and only when a source states that role and date.
- No personal details beyond the name, the role and the dates.
- An agency is named as an organisation.
- A person is never named from a single unreferenced source; that becomes "Lore · unverified".
- Any event is removable on request, recorded as a suppression list in `timeline/suppress.json`.

## How it scales to any company

**1. Resolve the company first, never guess it.**
- A Wikidata item is accepted only if its official website (P856) matches the brand's registrable domain, or the `previousDomain` in `identity.json`.
- Name-only matches are rejected.
- If none matches, the profile is `unlisted`, and only domain-anchored sources run: the newsroom and web search restricted to results that mention the domain.

**2. Profile tiers, decided by what is found, not assumed.**

| Profile | How it is decided | Sources run |
|---|---|---|
| `public` | The Wikidata item has a stock exchange (P414) or an SEC CIK (P5531) | Wikidata, SEC EDGAR, newsroom, web search to fill gaps |
| `listed` | A matched Wikidata item | Wikidata, newsroom, web search to fill gaps |
| `unlisted` | No matched item | Newsroom, web search (small budget) |

The page never assumes a CEO change happened. Absent classes are shown as "none found in {sources}".

**3. One adapter interface, many sources.**
- Each adapter is `{ name, applies(profile), collect(ctx) → Evidence[], silence(ctx) → reason | null }`.
- **Wikidata** (free, structured): CEO (P169) and founders (P112) with start and end qualifiers (P580/P582), inception (P571), parent and owner (P749/P127), and the statement's reference URLs. A statement without a reference is "Lore · unreferenced" and never names a person.
- **SEC EDGAR** (free, `public` only): the IPO date from the first S-1 or 424B; leadership changes from 8-K Item 5.02 (officer appointments and departures); acquisitions from 8-K Items 1.01 and 2.01. EDGAR requires a descriptive user agent and allows at most 10 requests per second; we pace at 1 per second.
- **Newsroom** (free): the B3 ledger (prefixes derived from the brand's own links plus the seeds blog, news, newsroom, press and changelog), classified by a class lexicon. It depends on B3; until B3 exists, this adapter reports `not_run`.
- **Web search** (paid): one Claude conversation per brand using the web search and web fetch server tools, with a brand-neutral prompt and a JSON answer of candidates (class, date, URL, quote). It runs in two passes:
  - a general company-events pass;
  - a design-press pass restricted to an allow-list of design publications (Dezeen, It's Nice That, Brand New / UnderConsideration, Design Week, Creative Review, Fast Company Design), for agencies and design leads.

  The search covers only the classes the free sources left empty. Queries are recorded verbatim for the receipts.

**4. A verification gate, in code, for every candidate from any source.**
1. Fetch the source URL: paced per host, cached forever under `timeline/pages/`, decoded with `decodeBody`.
2. Fold the text (NFKC, entities, whitespace, case) and require the quote to be present: `raw_confirmed`. `confirmQuote` is written here and shared with B2.
3. Read the date in this order: `article:published_time`, JSON-LD `datePublished`, `<time datetime>`, then a dated URL path. The source of the date is recorded (`page | url | snippet`), and snippet-only dates cap the grade at C.
4. The URL must have appeared in that run's search results or fetched pages.
5. Candidates that fail are kept in `rejected[]` with the reason, never shown.

**5. Merge and corroborate.** Evidence of the same class, with dates within 31 days and a similar subject (amount, round name, person and role, or acquirer), merges into one event. `corroboration` counts distinct publishers. Conflicting dates over 7 days go to review as `date_conflict`.

**6. Budgets, caching and reruns, so many brands are affordable.**
- Free sources are paced and cached forever.
- Web search is capped per brand with `--max-usd` (default $1.00) and `--max-searches` (default 8). Exit 3 when the cap is hit, with partial results kept. The cost goes in `ledger.json` through `recordSpend`.
- `inputsHash` skip as in events. `--refresh-days 30` refetches only the sources whose newest item is older than that.
- `--sources wikidata,edgar,newsroom,search` lets a batch run free sources only.
- Rough cost per brand: free sources $0; web search, at most 8 searches plus fetches on Opus, is expected at about $0.10–0.40 (to be measured on the first run and logged).

**7. Empty and thin records look deliberate.** The output always lists every source with `found n | silent (reason) | not_run | skipped (profile)`, plus the exact web queries. A small company's page reads "No public company record found. Searched: Wikidata (no matching item), newsroom (no posts), web (4 queries, listed)." That is not an error state.

## Data written

- `data/<host>/timeline/`
  - `entity.json`: the resolution result and profile
  - `sources/<name>.json`: raw evidence per adapter, with its silence reason
  - `pages/<sha>.html`: fetched source pages
  - `search/<sha>.json`: the model run, its queries and its candidates
  - `timeline.json`: the verified events, `rejected[]`, receipts and cost
  - `suppress.json`: removals
- Each event: `{id: "e:<class>:<date>:<hash8>", class, date{from,to,precision,source}, subject{amount?, round?, role?, person?, org?}, sources[]{name, url, publisher, publishedAt, quote, check: raw_confirmed}, corroboration, profileTier, gradeCap}`. Classes: founding, funding, ipo, acquisition_of, acquired_by, leadership, design_lead, agency, rename, launch, other.
- `brand-history.json` (additive):
  - `events[]` filled per the contract;
  - each boundary gets `alsoAtTheTime[]` (event ids with relation and gap days, at most 2, ranked lexicographically per the Stage 4 pre-registration);
  - `company{profile, sources[] receipts, searched[]}`.
  - `lore` and `why` stay `not_run` until C1 and C2.

## Files

- New:
  - `packages/core/src/timeline/`: `schema.ts`, `entity.ts`, `sources/wikidata.ts`, `sources/edgar.ts`, `sources/newsroom.ts`, `sources/search.ts`, `verify.ts` (fetch, `confirmQuote`, page date), `merge.ts`, `attach.ts` (uses `src/events/window.ts`), `run.ts`
  - tests: `test/timeline-*.test.ts`
- Reused:
  - `pacedFetch`, `PACE_MS`, `Breaker`, `acquireLock`, `keepAwake` (`src/util/pace.ts`; add `query.wikidata.org`, `www.wikidata.org`, `data.sec.gov`, `efts.sec.gov` and a default per-host pace for fetched source pages, and give `Breaker` a host-neutral message)
  - `withBackoff`, `RetryableError` (`src/util/backoff.ts`)
  - `decodeBody` (`src/util/decode.ts`)
  - `cachedParse` with `usdOf` and the `ParseClient` fake (`src/brandstart/judge.ts`)
  - `recordSpend` and `mergeLedger` (`src/extract/ledger.ts`)
  - `BrandStore` (`src/ingest/store.ts`; add a `timeline` getter)
  - `writeIfChanged` (`src/history/run.ts`)
  - CLI registration in `src/cli.ts` (next to `events`)
  - exit codes in `src/ingest/exit.ts`
- Changed: `src/history/assemble.ts` and `schema.ts` (additive fields), `docs/brand-history-contract.md`, DECISIONS, the CLAUDE.md commands list.
- Web search code is written from the claude-api skill and the SDK docs, not from memory. It uses the current web search and web fetch tool versions and structured output via `messages.parse`, like the rest of the codebase.

## Tasks (one session and one commit each, each verified on real output before the next; order amended 2026-11-04)

1. **Pre-registration and contract** (done 2026-11-04). DECISIONS gets the people rule, the classes, the passes, the design-press allow-list, budgets, the merge window, the verification order, era placement and the eval plan. The contract gets the additive fields; the held-out guard covers `src/timeline/**` and `test/timeline*.test.ts`. No code.
2. **Web search adapter, verify gate, timeline.json.** `brandlore timeline <url>` (sources: search): the four parallel passes, a brand-neutral prompt per pass, structured candidates, the budget caps, recorded queries, the ledger, the verify gate on every candidate (refetch, folded quote, page date, URL seen in the run), merge, `timeline.json` with `rejected[]` and receipts. Entity resolution is the domain and the brand name from `identity.json`; the profile is `unlisted` until Wikidata lands. Tests use a fake client and fake fetcher, including an injected candidate whose quote is absent from the page (rejected), a URL that never appeared in the run (rejected), a snippet-only date (graded C) and a pass that hits its cap. Verify on stripe.com and one small site, reading every event, rejection and the cost.
3. **Era placement and assembly.** `eras[].during[]` and `boundaries[].alsoAtTheTime[]` through `src/events/window.ts` (inside or lead only; never lag), `events[]` and `company` in `brand-history.json`, additive only. Verify the four dev brands and read every placed item.
4. **Display: the gossip.** In the chronicle (`packages/web/proto`, `build/proto_data.py` copies the new fields): an "At the time" list in each volume section (date, class glyph, the claim, the publisher as a numbered note with its quote), "Also at the time" under the change when an event sits in the window, a "The company" section as one dated list, the empty state listing what was searched. Checked at 1440 and 390 on all brands plus a synthetic `unlisted.example` fixture.
5. **Wikidata adapter** (free, structured) as a cross-check and gap filler: entity resolution by P856, CEO and founders with qualifiers, inception, parent and owner; corroboration counts rise when it agrees with search.
6. **SEC EDGAR adapter** (`public` only): IPO, 8-K 5.02 and 1.01/2.01. Verify on airbnb.com.
7. **Newsroom adapter**, after B3 is built.
8. **Evaluation**: the 4 dev brands reported only; the held-out list when the owner provides it (at least 3 small or unlisted companies and 2 non-English brands). Precision of every shown event by hand, recall against a short blind label list per brand, Wilson intervals; nothing tuned on the dev brands.

## Verification (end to end)

- `npm test` and `npm run typecheck` pass after every task.
- `npx brandlore timeline https://stripe.com --sources wikidata` writes `timeline.json` with only `raw_confirmed` or referenced events, and receipts for every source.
- `npx brandlore timeline https://<small-site>` exits 0 with an empty-but-complete receipts file and spends $0 when no web key is used.
- With web search, total spend stays at or under `--max-usd`, and every shown event's quote is present in the cached page. A script re-checks this from disk.
- `npx brandlore history https://stripe.com` keeps every existing field byte-identical apart from the additive ones.
- Prototype: no console errors, no sideways scroll, and the empty state reads as deliberate.

## Decisions (answered by the owner 2026-11-04)

1. **People:** named only in a company role a fetched source states, with its date; removable on request.
2. **Budget:** $1.00 and 8 searches per brand.
3. **Order:** web search first; Wikidata and EDGAR follow as cross-checks; the newsroom waits for B3.
4. **Placement:** every verified event is placed under the era it falls in (the gossip), besides the at-most-2 "also at the time" per change.
5. **The held-out list** must include small or unlisted companies; the owner will provide it.
