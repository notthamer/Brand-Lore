// More of the site, in the book: a book whose data carries other pages (d.site, written by build/proto_data.py from
// data/<host>/site/facts.json) gains an "Elsewhere on the site" spread inside each era that has a page read, a contents entry for
// it, the whole-page viewer over a page's own readings and a line on the volume page; a book without it is exactly as before.
// The site data here is made up and laid over a real book on the shelf as it is served, so nothing is built and no file is changed.
// Its own server on port 4178 with the stand-in command, so no model is called.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url)), PORT = 4178, U = `http://127.0.0.1:${PORT}/`;
let failed = 0; const bad = (why) => { console.log("FAIL", why); failed++; };
const T = fs.mkdtempSync(join(os.tmpdir(), "bl-site-"));
const srv = spawn(process.execPath, [join(ROOT, "packages/web/proto/serve.mjs")], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, PORT: String(PORT), BL_DATA: T, BL_CLI: join(ROOT, "packages/web/proto/checks/fake-cli.mjs"), BL_BUILD: join(ROOT, "packages/web/proto/checks/fake-build.sh") } });
const done = async (code) => { srv.kill("SIGTERM"); fs.rmSync(T, { recursive: true, force: true }); process.exit(code); };
for (let i = 0; i < 40; i++) { try { await fetch(U); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const b = await chromium.launch();
try {
  const shelf = await fetch(`${U}shelf.json`).then((r) => r.json()), rec = shelf.find((r) => !r.example && !r.binding && (r.spans || []).length >= 2);
  if (!rec) { bad("no book with two eras on the shelf to lay the pages over"); throw new Error("no book"); }
  const host = rec.host, book = await fetch(`${U}b/${host}.json`).then((r) => r.json()), eras = book.d.eras, N = eras.length, pic = Object.values(book.d.draw || {})[0] || "";
  const first = eras[0], last = eras[N - 1], ok = (m, extra = {}) => ({ m, st: "ok", img: pic, full: pic, title: "A title", archiveUrl: `https://web.archive.org/web/${m.replace("-", "")}01000000/https://${host}/x`, ...extra });
  // four pages: one read in every era, one that came late, one that went away, one whose copy could not be read
  const site = { every: "era", pages: [
    { key: "pricing", path: "/pricing", label: "Pricing", kind: "pricing", firstSeen: first.start, lastSeen: last.end, byEra: Object.fromEntries(eras.map((e) => [String(e.n), ok(e.start, { headline: `Plans in ${e.start}`, prices: ["$0", "$12/month"] })])) },
    { key: "enterprise", path: "/enterprise", label: "Enterprise", kind: "product", firstSeen: last.start, lastSeen: last.end, byEra: { [first.n]: { m: null, st: "none" }, [last.n]: ok(last.start) } },
    { key: "labs", path: "/labs", label: "Labs", kind: "other", firstSeen: first.start, lastSeen: first.start, byEra: { [first.n]: ok(first.start), [last.n]: { m: null, st: "none" } } },
    { key: "about", path: "/about", label: "About", kind: "about", firstSeen: first.start, lastSeen: last.end, byEra: { [first.n]: { m: first.start, st: "gap", why: "blank_page" }, [last.n]: { m: null, st: "none", why: "redirects_home" } } } ],
    appeared: [{ path: "/pricing", label: "Pricing", kind: "pricing", m: first.start, n: first.n }, { path: "/enterprise", label: "Enterprise", kind: "product", m: last.start, n: last.n }] };
  const open = async (withSite) => {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message));
    if (withSite) await p.route(`**/b/${host}.json*`, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ...book, d: { ...book.d, site } }) }));
    await p.goto(`${U}#brand/${host}/contents`); await p.waitForFunction(() => document.getElementById("book-loading").hidden && document.querySelectorAll("#sheets .page").length > 0, null, { timeout: 30000 }); await p.waitForTimeout(600);
    const seen = await p.evaluate(() => ({ toc: [...document.querySelectorAll(".toc li")].map((li) => li.textContent.replace(/\s+/g, " ").trim()),
      pages: [...document.querySelectorAll(".page")].filter((pg) => pg.querySelector(".sp")).map((pg) => ({ over: pg.querySelector(".body").scrollHeight - pg.querySelector(".body").clientHeight, text: pg.querySelector(".body").innerText.replace(/\s+/g, " ") })), shots: document.querySelectorAll(".spshot").length }));
    return { p, errs, seen };
  };
  // with the pages
  { const { p, errs, seen } = await open(true), all = seen.pages.map((x) => x.text).join(" ¶ "), entries = seen.toc.filter((t) => /^Elsewhere on the site/.test(t)).length;
    console.log("with", host, JSON.stringify({ eras: N, entries, pages: seen.pages.length, shots: seen.shots, over: seen.pages.map((x) => x.over) }));
    if (entries !== N) bad(`the contents lists the spread ${entries} times for ${N} eras`); if (seen.pages.length < N) bad("an era with a page read has no spread");
    if (seen.shots !== N + 2) bad(`expected ${N + 2} pictures, one per reading, found ${seen.shots}`); if (seen.pages.some((x) => x.over > 1)) bad("a spread's text runs off its page");
    for (const [what, re] of [["the era's own headline", new RegExp(`Plans in ${first.start}`)], ["the prices seen", /Prices on the page: \$0 · \$12\/month/], ["a page that came later", /Enterprise\s*\/enterprise\s*Not there yet\. The archive first kept it in /],
      ["a page that went away", /Labs\s*\/labs\s*Gone\. The archive last kept it in /], ["a copy that could not be read", /About\s*\/about\s*The archive's copy from \w+ \d{4} could not be read as a page\./], ["an address that led home", /About\s*\/about\s*Its address led back to the homepage\./],
      ["what is new in the era", /New on the site in this era\s*Enterprise/i]]) if (!re.test(all)) bad(`the spread does not show ${what}`);
    // the viewer steps through one page's own readings, and links the exact archived copy
    await p.evaluate(() => document.querySelector(".spshot").click()); await p.waitForTimeout(500);
    const v1 = await p.evaluate(() => ({ open: !document.getElementById("viewer").hidden, alt: document.getElementById("vw-img").alt, at: document.getElementById("vw-at").textContent, url: document.getElementById("vw-url").textContent, wb: document.getElementById("vw-wb").href }));
    await p.locator("#vw-next").click(); const v2 = await p.evaluate(() => ({ at: document.getElementById("vw-at").textContent, wb: document.getElementById("vw-wb").href })); await p.locator("#vw-x").click();
    console.log("viewer", JSON.stringify(v1), JSON.stringify(v2));
    if (!v1.open || !/Pricing page/.test(v1.alt) || !new RegExp(`capture 1 of ${N}`).test(v1.at) || !/\/pricing$/.test(v1.url) || v1.wb !== site.pages[0].byEra[String(first.n)].archiveUrl) bad("the viewer does not open on the page's own reading");
    if (!/capture 2 of/.test(v2.at) || v2.wb === v1.wb) bad("the viewer does not step to the page's next reading");
    await p.goto(`${U}#vol/${host}`); await p.waitForFunction(() => document.querySelectorAll("#v-det > *").length > 0, null, { timeout: 15000 });
    const det = await p.evaluate(() => document.getElementById("v-det").textContent); if (!/Other pages read\s*4: Pricing, Enterprise, Labs, About/.test(det)) bad("the volume page does not say which other pages were read");
    if (errs.length) bad(`page errors with the pages: ${errs[0]}`); await p.close(); }
  // without them: the same book as ever
  { const { p, errs, seen } = await open(false);
    console.log("without", JSON.stringify({ entries: seen.toc.filter((t) => /Elsewhere/.test(t)).length, pages: seen.pages.length, shots: seen.shots }));
    if (seen.toc.some((t) => /Elsewhere/.test(t)) || seen.pages.length || seen.shots) bad("a book made without the option shows the spread");
    await p.goto(`${U}#vol/${host}`); await p.waitForFunction(() => document.querySelectorAll("#v-det > *").length > 0, null, { timeout: 15000 });
    if (/Other pages read/.test(await p.evaluate(() => document.getElementById("v-det").textContent))) bad("a book made without the option lists other pages");
    if (errs.length) bad(`page errors without the pages: ${errs[0]}`); await p.close(); }
} catch (e) { bad(String(e && e.message || e).split("\n")[0]); }
await b.close(); if (failed) { console.log(failed, "failed"); await done(1); } console.log("site ok"); await done(0);
