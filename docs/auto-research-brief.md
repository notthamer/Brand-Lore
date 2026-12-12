# Auto-research brief: toward Taste-level extraction without overfitting

A brief for a separate session. It is self-contained: read this file, CLAUDE.md, DECISIONS.md, docs/overfit-audit.md (held-out protocol) and docs/engineering-audit.md before starting.

## Goal

Find, by an automated and auditable search, which extraction enhancements make Brand Lore's per-month brand system more accurate, and combine the ones that hold up into the best path. "Accurate" is defined against evidence, not against another tool's output, and every choice is made on data the search did not tune on.

**What "Taste level" means here.**
- **Fields Taste measures in a browser:** font family, size within 1 px, weight; button colour within ΔE_OK 0.08; gradient angle within 5° and stops within 0.08; largest shadow blur within 2 px; motion and icon signatures as defined in `src/extract/signatures.ts`. Reached when our adjudicated error rate is within 5 points of Taste's on validation months that have Taste references.
- **Fields Taste judges with a model:** primary, accent, surface and text roles. Taste is not a reference for these. The target is to beat Taste against blind human labels, with the paired interval above zero on the test set.

## Data splits

| Set | Brands | Use |
| --- | --- | --- |
| Development | stripe.com, linear.app, vercel.com, airbnb.com | Debugging only. The evaluator refuses the ten Taste benchmark months on these brands. |
| Validation | 12 held-out brands, chosen per step 1 of the overfit-audit protocol, 3 seeded months each | Choosing between variants. Blind role labels from a contact sheet with a colour picker, no provider output shown. Taste runs on 2 months per brand. |
| Test (locked) | 6 brands the agents never inspect | Scored once at the end. Label-file hashes are written into DECISIONS before the run. Taste runs on 2 months per brand. |

Stratify held-out brands across photo-led consumer, dark developer tool, enterprise, e-commerce and media; at least one CJK and one right-to-left site; template stacks (WordPress, Squarespace, Shopify, Webflow); a monochrome brand; a pale or yellow brand; a brand whose root redirects to a locale path; a brand with pre-2012 history.

## Taste credits

One 100-credit purchase, $19 at current pricing, 2 credits per month:

| Use | Credits |
| --- | --- |
| Validation, 24 months | 48 |
| Test, 12 months | 24 |
| Two repeat runs of one month, to measure Taste's own drift | 4 |
| Reserve for failures | 24 |

## Candidate enhancement families

Each is a registry entry with a hypothesis, a target metric and a cost tier: tier 0 rebuild from cache (free), tier 1 re-ask the style pass (about $0.015 a month), tier 2 local probe of the bundle, tier 3 archive re-render (avoid).

1. Area-weighted token pass in our renderer: colours, fonts, radius and shadows weighted by rendered area in the first screens, replacing inference from element counts.
2. Surface and text roles from token values, read from the custom-property values instead of Dembrandt's nearest colour buckets.
3. Button scoring weightings: href, form type, framework class, position, words.
4. Accent definitions: flat area floor, lightness band, distance from the roles.
5. Text colour from body paragraphs, weighted by character count.
6. Palette trimming by rendered area.
7. Font family from the font files' name tables.
8. Section detection: blocks, their order and size, as a structure signal.
9. Model role checks consistent across neighbouring months.
10. Motion and icon refinements. Start from the known failures (false raster families, family over-counting, scroll reveal, carousel and parallax false positives, computed-style easing). It was found on development brands, so each item still needs motivation from two validation brands.

## Search procedure

1. **Registry and flags.** `packages/core/src/variants/registry.ts` lists variants. `brandlore extract --renormalise --variant <id>[,<id>]` and `brandlore compare --variant` write to `extract/brandlore@<id>/`, so the baseline is never overwritten.
2. **Ledger.** `eval/autoresearch/ledger.jsonl` gets one row per attempt, including build failures and abandoned ideas: commit, hypothesis, the two or more validation brands that motivated it, metrics per brand, deltas, interval, decision.
3. **Acceptance rule.** A variant is accepted only when all hold: it improves the target metric on at least 2 validation brands; no brand regresses beyond its margin; a seeded paired bootstrap that resamples brands (10,000 draws) gives a 95% interval excluding zero; the four-brand scoreboard (16/19 caught, 0.25 false per brand as of 2026-10-31) and the test suite are no worse.
4. **Cap.** At most 12 variants are judged against one validation set; after that, fresh validation brands are labelled before more variants are tried.
5. **Combinations.** Only accepted variants are combined: greedy by largest effect, or all combinations when there are 4 or fewer. Each combination is re-judged by the same rule.
6. **Final test.** Freeze and tag the result, score the locked test set once, and publish whatever it says. Defaults change only if the test agrees.

## Guardrails

- A test fails if any development, validation or test host, brand name or label string appears in `src/`.
- No hashed class names or site-specific selectors in rules.
- Taste output is never an extractor input.
- Test data lives outside the agents' worktrees.
- Metrics, tolerances, splits, seeds, the cap and the acceptance rule are written into DECISIONS before the first run, and not changed after.
- Any number produced after a change motivated by results is marked post-hoc in the ledger.

## Workflow shape

1. **Propose:** one agent per family. It sees development outputs and validation totals only, never per-month validation labels. A guardrail judge rejects proposals that are brand-specific or repeat a ledger entry.
2. **Implement:** one git worktree per variant, behind its flag, with a brand-neutral property test that fails when the variant is reverted. Typecheck and the suite must pass.
3. **Evaluate:** a deterministic script, not an agent, runs the variant on validation and writes the ledger row.
4. **Judge:** two adversarial reviewers recompute the numbers from the ledger and check for leakage and guardrail breaches.
5. **Combine** accepted variants as above.
6. **Final test** as above.

Human approval is required before buying credits, after labelling, before the test run, and before merging.

## Prerequisites

- The motion and icon signatures, shared parsers (`extract/motionparse.ts`, `util/svghash.ts`), seeded statistics module (`util/stats.ts`) and adjudication store (`eval/adjudication/`) from the interactions-and-icons work, merged.
- 18 held-out brands ingested at quarterly steps (about 13 to 20 minutes each) and extracted.
- The blind contact-sheet and swatch-picker labelling pages, and the user's labels for validation and test.
- Taste credits bought.
- The pre-registration entry in DECISIONS.

## Outputs

- `eval/autoresearch/ledger.jsonl`, every attempt.
- `data/eval/autoresearch-validation.json` and `data/eval/autoresearch-test.json`.
- DECISIONS lines for every accepted and rejected family.
- A branch with accepted variants behind flags; defaults change only after the test passes.
- The list of rejected ideas and why, so they are not retried blindly.
