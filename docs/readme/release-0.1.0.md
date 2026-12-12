# Brand Lore 0.1.0

A draft of the notes for the first public release. Paste it into the GitHub release when the repo goes public.

---

**A time machine for brands.** Give Brand Lore a website and it reads every homepage the Internet Archive kept, finds each era
the brand went through, and binds the story into a book you can turn page by page.

This is the first public release. It runs on your own computer with your own key.

## What is in it

- **The shelf and the reader** (`npm run proto`): paste a brand's address, see the time and the cost, press go, and read the
  book when it is bound. Every book has its own page, a 3D cover woven from its homepage, a share card and a 15-second
  time-lapse.
- **The pipeline** (`npx brandlore`): `plan` quotes a run; `ingest` pulls one archived homepage a month; `extract` measures
  each month's colours, type and layout; the detect stage marks the months the design changed for good; the lore is written
  by Claude and every sentence must point to an archived page or a sourced event.
- **Polite to the archive:** one request a second, and a stopped run carries on from where it stopped.

## What you need

- A Mac, for now (the step that lays a book out uses macOS's own image tool), Node 22, and Python 3 with Pillow
- An Anthropic API key. A Taste API key is optional.
- About $0.40 to $0.70 a book, or $0.80 to $1.90 with the company's story; about 30 to 50 minutes for 30 homepages

## Known limits

- Books are made on macOS only.
- A brand the archive barely kept makes a thin book; the quote says how many homepages there are before anything is spent.
- The lore is written by a model. It is checked against its sources, and it can still be wrong: there is an issue template
  for corrections.

## Thanks

To the Internet Archive, whose Wayback Machine makes every page of every book possible.
