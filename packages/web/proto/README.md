# Brand Lore local prototype

A clickable prototype of the local tool: home, find the start, drawing (a replay of a recorded run), reveal, and the brand page time machine. It reads only files built from `data/<host>/`; nothing here talks to the archive or a model.

```
npm run brandlore:build   # rebuild data.json, brand.json, hero.json, fixtures.json and img/ from data/
npm run brandlore         # serve.mjs on http://127.0.0.1:4173 (local only): the site plus the local runner (press go on a new site: quote, bind, watch it live)
npm run brandlore:static  # the site alone, as it deploys (a new site shows the commands to run it)
```

- `index.html`: the prototype. Routes: `#home`, `#find/<host>`, `#draw/<host>/<step>`, `#reveal/<host>`, `#brand/<host>[/<YYYY-MM>]`.
- `build/`: `extract.py` → `insights.py` → `folio_data.py` write `work/`; `proto_data.py` writes the files beside `index.html`. `shelf.json` is the home shelf's index: one small record per book (cover colour, palette, latest logo and capture, era spans, homepages read, run date), newest run first, with a brand still running (captures but no eras) as a `binding` record and the examples last. All read-only on `data/`; `BL_DATA` and `BL_WORK` override the paths.
- The local runner (`serve.mjs`, `runner/`): `/api/quote` prices a window from `brandlore plan --json` and this machine's past runs, `/api/run` runs the stages in order one at a time, `/api/run/<host>/events` streams the run, `/api/shot` serves a homepage the moment it is read. `checks/runner.mjs` holds its pure parts; `checks/run-live.mjs` binds a book end to end against `checks/fake-cli.mjs` on port 4174. What goes wrong is named by `runner/trouble.mjs` (Claude's key, credit, limit or a busy model; the archive missing, down or refusing; this Mac offline, without the headless browser or out of disk): the quote holds Bind until a stopping problem is fixed, a run stops itself the moment one appears, and a passing one shows while it lasts. `checks/run-trouble.mjs` walks each case on port 4176.
- What the page loads: `shelf.json` and `hero.json` on every visit, and `b/<host>.json` (one brand's data) only when that brand is shown: on the hero, focused on the shelf, or opened. `data.json` and `brand.json` hold the whole shelf for the checks and tools; the page never fetches them. `fixtures.json` loads only with `?examples=1` or an `.example` route. Images are WebP when the build can encode them (`cwebp`, else Pillow), with the JPEGs kept as the build's cache; publishing is in `docs/deploy.md`, and `checks/perf.mjs` holds the home page to its budgets.
- Brands are found, not listed: every host in `data/` with `eras.json` and `brand-history.json` is built (`build/hosts.py`), so a brand you run appears after the next `npm run brandlore:build`. `BL_HOSTS=a.com,b.com` limits a build to those hosts. Rebuilds copy only changed images. The checks walk the same brands (`checks/hosts.mjs`).
- Example brands for stress tests, never shown on the home page: `steady.example` (1 era, no logo), `busy.example` (22 eras, a generated wordmark), `sparse.example` (long gaps, no logo). All three are built from whichever brand on file has the most readable captures, without its logo or company events.
- The home hero's woven wall is `wall.js` (checked by `checks/wall.mjs`); it weaves each era from that era's `-d` capture, named in `shelf.json` spans as `shot`. `?wall=0` gives the plain black hero.
- The home shelf reads `shelf.json`; `?examples=1` adds the example brands to it. `checks/shelf.mjs` walks every book, then a 150-book shelf served in place of `shelf.json`.

Generated files are gitignored. Type specimen images (`work/atlas/specimens/`) were rendered once by an agent from archived font files; until the planned `brandlore assets --specimens` task exists, a fresh checkout shows family names instead of specimens. Specimens are images; font files are never stored or published.
