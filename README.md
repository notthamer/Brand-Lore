# Brand Lore

**A time machine for brands.** Give it a website and it reads every homepage the Internet Archive kept, finds each era the
brand went through, and binds the story into a book.

![A Brand Lore book: the brand's homepage woven into its cover](docs/readme/book.png)

Free and open source. It runs on your own computer, with your own key, and shows the cost before it spends anything.

## Start

```sh
git clone https://github.com/notthamer/Brand-Lore.git brand-lore && cd brand-lore && npm install
cp .env.example .env   # add ANTHROPIC_API_KEY
npm run proto          # your shelf, at http://127.0.0.1:4173; paste a website to make its book
```

Once, before the first book: `npx dembrandt install-browser` (the browser that captures each archived page).

Paste a brand's address into the page. Brand Lore checks what the archive holds, shows the time and the cost, and waits for
you to say go. The book lands on your shelf when it is bound.

![Brand Lore reading Linear's archived homepages: the cover fills as each one is read](docs/readme/run.png)

## What you need

- A Mac, for now: the step that lays a book out uses macOS's own image tool (`sips`)
- Node 22, and Python 3 with the Pillow library
- An Anthropic API key (required)
- A Taste API key (optional: a second opinion on each look)

## What it costs

| | A typical book |
| --- | --- |
| Without the company's story | about $0.40 to $0.70 |
| With the company's story | about $0.80 to $1.90 |
| Time | about 30 to 50 minutes for 30 homepages |

The archive is read politely, one request a second, which is where the time goes. A stopped run carries on from where it
stopped with the same command, and nothing already read is paid for twice.

## How it works

1. **Read.** The Internet Archive's Wayback Machine has kept copies of websites since 1996. Brand Lore asks it for the
   brand's homepage, a month at a time.
2. **Find the eras.** It measures each page's colours, type and layout, and marks the months where the design changed for
   good. Small tweaks are ignored.
3. **Bind the book.** Claude writes each era's story. Every sentence must point to an archived page or a sourced event, or
   it is cut.

## What is in here

| Part | What it is |
| --- | --- |
| `packages/core` | The `brandlore` command and the pipeline: reads the archive, extracts each look, finds the eras, gathers the facts, writes the lore |
| `packages/web/proto` | The shelf, the book pages and the reader, plus the local runner that makes a book from a pasted address |
| `data/` | Each book's cached work, made on your machine (not in git) |

`npx brandlore --help` lists the pipeline's own commands. `docs/deploy.md` covers publishing a shelf, or one book on its
own, as static files.

## Credit and rights

Homepages come from the [Internet Archive's Wayback Machine](https://web.archive.org/); every image a book shows carries
its capture date and a link to that capture. Brand names, logos and homepages belong to their owners. Brand Lore is not
affiliated with, or endorsed by, any brand it reads. The lore is written by Claude and checked against its sources.

Found a wrong fact in a book, or made a book you want to show? Open an issue: there is a template for each.
[CONTRIBUTING.md](CONTRIBUTING.md) says how a book reaches the public shelf.

## Licence

MIT. See [LICENSE](LICENSE).
