# Deploying the site

The site is static files. No application server runs per visitor: every visitor's browser draws the shelf, the woven wall and the books.
Any static host with a CDN serves it at any traffic (Cloudflare Pages, Vercel, Netlify, S3 behind CloudFront). A "heavy server" is not needed.

`npm run brandlore` runs `packages/web/proto/serve.mjs`, the static site plus a local runner that quotes and binds a brand from the browser. The runner is for this machine only (it starts the CLI and spends your API keys); never deploy `serve.mjs`, `runner/` or the `/api/` routes. The deployed site shows a site that is not on the shelf with the commands to run it, as `npm run brandlore:static` does.

The only heavy computing is the pipeline (`npx brandlore ...`), which renders archived homepages in headless Chrome. It runs on your machine,
or on one worker machine if visitors may request new brands; never once per page view.

## What to publish

Build first: `npm run brandlore:build` (reads `data/`, writes the files below into `packages/web/proto/`). Publish from `packages/web/proto/`:

- `index.html`, `tone.js`, `mosaic.js`, `wall.js`, `spine.js`, `book3d.js`
- `vendor/` (three.js, MIT) and `assets/` (fonts with their OFL licences, and images the page uses)
- `shelf.json` (the shelf's index, one small record per book) and `hero.json`
- `b/` (one file per brand, loaded when that brand is shown)
- `img/`: the `.webp` captures, `.svg` logos and specimens. The `.jpg` files are the build's cache and need not be published when the build reports "images: WebP".

Leave out: `serve.mjs`, `runner/`, `fixtures.json` (example brands for the checks), `data.json` and `brand.json` (the whole shelf in one file, read by the checks and tools, never by the page), `checks/`, `build/`, `work/`, `atlas-spec/`.

## Before publishing

- The order of the public shelf: list the websites in `data/public-shelf.txt`, one a line, first book first. A minus in front (`-example.com`) keeps that book off the site. Books not on the list come after it, newest run first; with no file, the whole shelf is newest first. `build/dist.sh` applies it to the packaged copy only.
- Share cards: `og:image` and `twitter:image` in `index.html` point at `assets/og.png` relatively, which works for a local preview; X and LinkedIn need an absolute URL, so set them to `https://<your domain>/assets/og.png` once the domain is chosen. `assets/og.png` is a 1200x630 capture of the hero (remake it with any hero you like).
- Without the local runner (any published site) the page falls back on its own: a site not on the shelf shows the one command to bind it yourself, and a live-run link goes to that site's page.
- Type specimens: `node packages/web/proto/build/specimens.mjs [host ...]` renders a specimen for every era that lacks one from the font its plate homepage loaded (fetched from that month's archived copy, held in memory only; no font file is stored or published), then `npm run brandlore:build`. It retries only the eras that failed; the archive rate-limits a heavy day, so run it again later if it says "archive refused".

## Host settings

- Compression: brotli or gzip for `.html`, `.js`, `.json`, `.svg` (three.js drops from 0.67 MB to about 0.17 MB). Most hosts do this by default.
- Caching: `vendor/`, `assets/` and `img/` can be cached for a long time (`Cache-Control: public, max-age=31536000, immutable`): every image address the build writes carries its file's time (`?v=`), so a rebuilt picture gets a new address. `index.html`, `shelf.json`, `hero.json` and `b/` short (a few minutes), so a new run shows up.
- Every route is a `#hash` on `index.html`, so no rewrites are needed.

## What grows with the shelf

| | Per brand | On the home page |
|---|---|---|
| `shelf.json` | about 1.1 KB | all of it (about 220 KB before compression at 200 brands) |
| `b/<host>.json` | about 55 KB | only the hero's brand and the focused book |
| `img/<host>/` WebP | a few MB | the hero's captures as it plays, then what is opened |

`checks/perf.mjs` (in `npm run brandlore:check`) holds the home page to its budgets: what it downloads, how many brand files it fetches, and the work it does in use and left alone.
