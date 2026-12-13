# Contributing

## A book for the public shelf

The public shelf holds books a person has read and approved. Nothing is published automatically.

1. Make the book on your own machine (`npm run brandlore`, paste the brand's address, press go).
2. Read it. Check the era dates against the homepages, and the facts against their sources.
3. Open a **Send us your book** issue: the brand's address, how many eras it found, and anything you corrected.
4. A maintainer reads the book for accuracy, tone and image use. If it goes on the shelf, it is credited to you.
5. The next build of the site publishes it.

A brand can ask for its book to be corrected or removed at any time, and it is removed at the next build.

## A wrong fact in a book

Open a **This brand's book is wrong** issue. Say which book, which era or sentence, what is wrong, and a source for what is
right. Every sentence of lore should rest on an archived page or a sourced event; one that does not is a bug.

## Code

- `npm test` and `npm run typecheck` cover the pipeline in `packages/core`.
- `npm run brandlore:check` covers the shelf, the books and the reader (it needs `npm run brandlore` running in another terminal).
- A new detection or naming rule needs its reason from at least two brands it was not written on, and a brand-neutral
  property test. `packages/core/test/brand-neutral.test.ts` scans for brand names.
- No brand is named in the code. A rule that only works for one brand is not a rule.
- Keys stay in `.env`. Never commit one, and never put one in an issue.
