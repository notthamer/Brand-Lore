---
name: brandlore-cli
description: Brand Lore CLI reference - the npx brandlore commands and flags for plan, founded, homes, pages, ingest, extract, detect, history, events, timeline, lore and ledger. Use when running, re-running or debugging any pipeline stage for a brand.
---

# brandlore CLI

Commands that spend money say so below; check the cost before running them.

```
npx brandlore plan https://stripe.com                 # is it archived, who owns it, brand start, months to render, quoted wait; no browser
npx brandlore plan https://airbnb.com --start first   # ignore the identity decision; --start YYYY-MM also works; --from always wins
npx brandlore plan https://example.com --save-now     # not archived: ask the Wayback Machine to capture it today
npx brandlore plan https://example.com --json --no-captures   # quicker quote: skips the window's daily capture lookup (months to render not counted)
npx brandlore founded https://example.com [--json] [--force]   # paid, 1-2 cents: when the company was founded and the brand launched, from a quick web search (Haiku, 1-2 searches), with a confidence and sources; cached in founded.json
npx brandlore pages https://example.com [--json] [--force] [--max 12]   # free, opt-in: more of the site. Suggests the pages worth reading beside the homepage (pricing, products, about, a person's projects) from the homepage's own links and what the archive kept of each; archive index only, about 15 s, cached a day in site/pages.json. Exit 3 when the archive could not be asked for part of it
npx brandlore pages https://example.com --read pricing,/about [--every era|step] [--retry-gaps]   # free, needs eras (after detect): reads up to 6 picked pages, one rendered archive copy of each per era (--every step: per homepage month on disk), into site/<key>/snapshots/<YYYY-MM>/ and site/readings.json; about 30-60 s a reading at the archive's pace; holds data/.lock; a rerun reuses finished readings. Never seen by extract or detect. Exit 3 when the archive was busy for some
npx brandlore lore https://stripe.com [--force] [--model <id>]   # paid, about 7-22 cents: the brand's story (overview; per era a title, hook and story; a why per change only from a sourced design/naming/ownership/CEO event); every sentence's names, dates, numbers and quotes checked against its cited facts; cached in lore.json
npx brandlore ingest https://stripe.com               # last ten years, quarterly; --from/--to/--step optional
npx brandlore ingest https://stripe.com --step monthly --from 2019-01 --to 2019-06 --concurrency 1
npx brandlore ingest https://linear.app --force 2024-07..2025-01   # re-render cached months after a renderer change
npx brandlore ingest https://airbnb.com --recheck                 # re-test cached captures against today's checks, re-render failures
npx brandlore ingest https://airbnb.com --recapture-suspect       # re-render months detect flagged as broken or suspect, on another day
npx brandlore ingest https://airbnb.com --rerender-unsettled      # re-render (same capture, free) months shot before their first screen arrived, or that lost most of their stylesheets; a failed re-render keeps the old one
npx brandlore extract https://stripe.com --dry-run               # Stage 2: which months changed, which would run
npx brandlore extract https://stripe.com                         # paid, about $0.015 a month that changed (our own page reader on the snapshot + a Claude style pass); --no-llm is free; --no-reuse to skip fingerprint reuse
npx brandlore extract https://stripe.com --renormalise --restyle # rebuild from cache and re-ask the style pass (about $0.015 a month)
npx brandlore ledger https://stripe.com                          # runs, dollars, seconds per provider
npx brandlore detect https://stripe.com                          # Stage 3, paid (about 2 cents a change): eras.json with change type, chips, vision verdict, voice, insights
npx brandlore events https://stripe.com                          # Stage 4 B1: events/ (pages, facts, lanes, candidates per boundary) from the cached homepages; no network, no model; skips unchanged inputs, --force to rebuild
npx brandlore timeline https://stripe.com                       # Stage 4 company timeline, paid: 5 parallel web searches (Sonnet; E finds the studio, foundry and design leads behind the look), every quote checked on a page we fetch; $1.00 and 10 searches a brand by default; then rerun history
```
