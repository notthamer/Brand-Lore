---
name: brandlore-cli
description: Brand Lore CLI reference - the npx brandlore commands and flags for plan, ingest, extract, compare, bench, spotcheck, label, baseline, ledger, detect, events, timeline, eval and review. Use when running, re-running or debugging any pipeline stage for a brand.
---

# brandlore CLI

Paid commands are flagged in `CLAUDE.md`; check the cost before running them.

```
npx brandlore plan https://stripe.com                 # is it archived, who owns it, brand start, months to render, quoted wait; no browser
npx brandlore plan https://airbnb.com --start first   # ignore the identity decision; --start YYYY-MM also works; --from always wins
npx brandlore plan https://example.com --save-now     # not archived: ask the Wayback Machine to capture it today
npx brandlore plan https://example.com --json --no-captures   # quicker quote: skips the window's daily capture lookup (months to render not counted)
npx brandlore founded https://example.com [--json] [--force]   # paid, 1-2 cents: when the company was founded and the brand launched, from a quick web search (Haiku, 1-2 searches), with a confidence and sources; cached in founded.json
npx brandlore lore https://stripe.com [--force] [--model <id>]   # paid, about 1-4 cents: the brand's story (overview; per era a title, hook and story; a why per change only from a sourced design/naming/ownership/CEO event); every sentence's names, dates, numbers and quotes checked against its cited facts; cached in lore.json
npx brandlore ingest https://stripe.com               # last ten years, quarterly; --from/--to/--step optional
npx brandlore ingest https://stripe.com --step monthly --from 2019-01 --to 2019-06 --concurrency 1
npx brandlore ingest https://linear.app --force 2024-07..2025-01   # re-render cached months after a renderer change
npx brandlore ingest https://airbnb.com --recheck                 # re-test cached captures against today's checks, re-render failures
npx brandlore ingest https://airbnb.com --recapture-suspect       # re-render months detect flagged as broken or suspect, on another day
npx brandlore ingest https://airbnb.com --rerender-unsettled      # re-render (same capture, free) months shot before their first screen arrived, or that lost most of their stylesheets; a failed re-render keeps the old one
npx brandlore extract https://stripe.com --dry-run               # Stage 2: which months changed, which would run
npx brandlore extract https://stripe.com                         # our extractor (Dembrandt on our snapshot + Claude style pass), free; --no-reuse to skip fingerprint reuse
npx brandlore extract https://stripe.com --provider taste --months 2019-04   # paid reference, 2 credits per month, explicit months only
npx brandlore extract https://stripe.com --renormalise --restyle # rebuild from cache and re-ask the style pass (about $0.015 a month)
npx brandlore compare https://stripe.com                         # score brandlore against taste on the months both have
npx brandlore compare https://stripe.com --dimension motion      # motion (or icons) signatures against taste; --candidate dembrandt for the raw baseline
npx brandlore bench motion-icons                                 # pooled ours vs Dembrandt vs Taste with intervals; writes the blind adjudication queue
npx brandlore spotcheck --labeller you                           # blind human spot-check of the 43 seeded adjudicated cells (eval/adjudication/spotcheck, each cell's human field)
npx brandlore label https://dhl.com --labeller you               # blind contact sheet for era labels; --swatches for the role picker (eval/labels, eval/roles)
npx brandlore baseline https://stripe.com                        # raw Dembrandt as a benchmark (from the cache), then compare --candidate dembrandt
npx brandlore ledger https://stripe.com                          # runs, credits, dollars, seconds per provider
npx brandlore detect https://stripe.com                          # Stage 3: eras.json with change type, chips, vision verdict, voice, insights
npx brandlore events https://stripe.com                          # Stage 4 B1: events/ (pages, facts, lanes, candidates per boundary) from the cached homepages; no network, no model; skips unchanged inputs, --force to rebuild
npx brandlore timeline https://stripe.com                       # Stage 4 company timeline: 5 parallel web searches (Sonnet; E finds the studio, foundry and design leads behind the look), every quote checked on a page we fetch; $1.00 and 10 searches a brand by default; then rerun history
npx brandlore eval --all                                         # scoreboard against eval/labels/<host>.json
npx brandlore eval --all --style                                 # style class per labelled era (eras[].style), top-1 and top-2 agreement
npx brandlore review https://stripe.com --serve                  # boundary cards; confirm/reject writes the label file
```
