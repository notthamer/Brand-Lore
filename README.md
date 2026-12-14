<div align="center">

# Brand Lore

**A time machine for brands.**

Give it a website. It reads the homepages the Internet Archive kept, finds each era the brand went through,
and binds the story into a book.

[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](LICENSE)
![Node 22](https://img.shields.io/badge/node-22-black.svg)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-black.svg)
[![Contributions welcome](https://img.shields.io/badge/contributions-welcome-black.svg)](CONTRIBUTING.md)

[Quick start](#quick-start) · [What it costs](#what-it-costs) · [How it works](#how-it-works) · [Command line](#command-line) · [Contributing](#contributing)

![A Brand Lore book, with the brand's homepage woven into its cover](docs/readme/book.png)

</div>

## Why

A brand's history is hard to see. Old homepages sit in the archive one at a time, and nobody writes down when the colour
changed, when the typeface went, or what the page used to promise. Brand Lore puts them side by side, works out where one
look ended and the next began, and tells you what changed, when, and who made it when that is known.

## What you get

- **A book for every brand.** A cover woven from the brand's own homepage, then a chapter for each era.
- **Each era's design kit.** Colours, typefaces, sizes, corners, motion and icons, measured from the archived page.
- **A written story.** Claude writes it, and each sentence's names, dates, numbers and quotes are checked against the facts
  it cites. What does not check out is cut.
- **Sources throughout.** Every homepage links to its archived copy, and every company event links to where it was reported.
- **A shelf of your own.** It runs on your computer. You can publish it as a static site, with a share card for each book.

## Quick start

You need:

- **A Mac.** Laying out a book uses macOS's own image tool, `sips`.
- **Node 22**, and **Python 3** with [Pillow](https://pypi.org/project/pillow/) (`python3 -m pip install pillow`).
- **An Anthropic API key**, from the [Claude Console](https://console.anthropic.com).

```sh
git clone https://github.com/notthamer/Brand-Lore.git brand-lore
cd brand-lore
npm install
cp .env.example .env            # your settings file
open -e .env                    # paste your key after ANTHROPIC_API_KEY= and save
npm run brandlore               # prints the address to open, usually http://127.0.0.1:4173
```

The first start also downloads the browser that opens old pages. It takes about a minute, once.

Your shelf opens with nine books already on it, from Airbnb and Stripe to Linear, so you can look around before you spend
anything. They are ordinary books: open them, share them, or delete the ones you do not want.

Paste a website into the page. Brand Lore checks what the archive holds, shows the time and the cost, and waits for you to
say go. The book lands on your shelf when it is bound.

To send a book to someone, open it and press **Share**. The poster (an upright picture of the book under the Brand Lore logo,
with its name and its eras as color tiles), the video and the card are files you can send straight away. **Publish**
puts that one book online and gives you a link. It uses your own [Vercel](https://vercel.com) account, and shows you the command
to sign in if you need it. Nothing else in Brand Lore needs Vercel.

A published link carries a short silent film of the book opening and turning through its eras. iMessage plays it in the chat;
other apps show the still card. The film needs [ffmpeg](https://ffmpeg.org) on your computer (`brew install ffmpeg` on a Mac) and
adds about a minute and a half to the first publish. Without ffmpeg the book is published the same, with the still card.

To remove a book, press **Delete** beside it under Runs, or on the book's own page. What was read goes to the Trash. To get
it back, put its folder back in `data/` and run `npm run brandlore:build`. A deleted preset book
stays off your shelf; delete `data/.presets-off.json` and start Brand Lore again to bring them all back.

![Brand Lore reading Linear's archived homepages while the cover fills in](docs/readme/run.png)

## What it costs

Brand Lore is free. You pay Anthropic for the Claude calls, on your own key, and you see the estimate before anything runs.

| | A typical book |
| --- | --- |
| Without the company's story | about $0.40 to $0.70 |
| With the company's story (funding, founders, launches) | about $0.80 to $1.90 |
| Time | about 30 to 50 minutes for 30 homepages |

**More of the site** is an option on the same screen, off unless you tick it. Brand Lore suggests the pages the homepage
linked to most (pricing, products, about), you pick up to six, and each is read once per era and shown inside that era:
how it looked, its headline, the prices on it, and which pages were new. It adds time (about a minute a page per era) and
no cost. The eras themselves are still decided by the homepage alone.

Most of the time is spent being polite to the archive, at one request a second. If a run stops, start it again: it carries
on where it left off, and finished work is not paid for twice.

## How it works

1. **Read.** It asks the [Wayback Machine](https://web.archive.org/) for the brand's homepage, four times a year by
   default, and opens each copy in a real browser. Blank, broken and parked pages are set aside.
2. **Measure.** Brand Lore opens each saved page offline and reads its colours, type, corners, shadows, motion, buttons and
   logo as the browser drew them, with the screenshot to settle what was really on view. A short Claude pass names the style.
3. **Find the eras.** It compares the looks over time and marks where the design changed for good. Claude compares the pages
   on each side of a change to confirm it.
4. **Gather the facts.** Headlines, links and, if you ask for it, company events from the web, each checked against its source.
5. **Write and bind.** Claude writes each era's story from those facts, and the book is laid out.

### What leaves your computer

There is no Brand Lore account and no tracking. Brand Lore talks to the Internet Archive, to the brand's site and the pages it cites,
and to Anthropic, which receives homepage screenshots, measurements and text. Your key stays in `.env`, and every book's
data stays in `data/`. Git ignores both. If you press Publish, that one book goes to your Vercel account, where anyone with the link can see it.

## Command line

The page runs these commands for you. You can also run them yourself:

```sh
npx brandlore plan https://example.com      # what the archive holds, and how long a run would take
npx brandlore ingest https://example.com    # read the archived homepages
npx brandlore extract https://example.com   # measure each look (paid)
npx brandlore detect https://example.com    # find the eras (paid)
npx brandlore history https://example.com   # put the history together
npx brandlore events https://example.com    # find what the homepages announced
npx brandlore lore https://example.com      # write the story (paid)
npm run brandlore:build                     # bind the books on your shelf
```

For more of the site, `npx brandlore pages https://example.com` lists the pages worth reading and
`npx brandlore pages https://example.com --read pricing,about` reads them once per era (free; run it after `detect`).
For the company's story, run `npx brandlore timeline https://example.com` (paid), then `history` again, before `lore`.
`plan` and `ingest` also make one small Claude call to learn who owns the site and when the brand began; `--no-identity`
skips it. `npx brandlore ledger https://example.com` shows what a brand has cost so far, and `--help` after any command lists its
options.

## Project layout

| Path | What it is |
| --- | --- |
| `packages/core` | The `brandlore` command and the pipeline behind it (TypeScript) |
| `packages/web/proto` | The shelf, the books and the reader, plus the local server that runs the pipeline |
| `docs` | [Publishing a shelf](docs/deploy.md), [the design system](docs/DESIGN.md) and [how it paces the archive](docs/archive-pacing.md) |
| `data` | Your books' saved work, made on your computer and never committed |

## Good to know

- **The archive has gaps.** A book can only show what was kept, and some pages were saved half-loaded.
- **Eras are a judgement.** The rules look for lasting changes, so they can miss a quiet one or split a busy period.
- **Read a book before you share it.** The checks catch many mistakes, not all of them.
- **It is early.** This is version 0.1.0, and it only runs on macOS for now. Help with Linux and Windows is welcome.

## Contributing

Bug reports, fixes and new books are all welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

- **Found a mistake in a book?** [Open a correction](https://github.com/notthamer/Brand-Lore/issues/new?template=book-is-wrong.md).
- **Made a book worth sharing?** [Send it in](https://github.com/notthamer/Brand-Lore/issues/new?template=send-us-your-book.md).
- **Changing code?** Run these first:

```sh
npm test
npm run typecheck
```

## Credits

Homepages come from the [Internet Archive](https://archive.org/), which makes all of this possible. Please consider
[donating to them](https://archive.org/donate). Brand Lore is built with [Claude](https://www.anthropic.com/claude),
[Playwright](https://playwright.dev/) and [three.js](https://threejs.org/). Earlier versions measured pages with
[Dembrandt](https://www.npmjs.com/package/dembrandt). The bundled typefaces are under the SIL Open Font License.

Brand names, logos and homepages belong to their owners. Brand Lore is not affiliated with, or endorsed by, any brand it
reads. A brand can ask for its book to be corrected or removed from the public shelf at any time.

## License

[MIT](LICENSE)
