// The share window on a book that is only on this computer (npm run brandlore, any port in PORT, 4173 by default): it never offers a local
// address as something to send, it leads with Publish (checks/publish.mjs goes the whole way), and no frame of the video carries the local address. The same page marked as
// published leads with the link. Skips when this machine has no book yet.
import { chromium } from "playwright";
const U = `http://127.0.0.1:${process.env.PORT || 4173}/`; let failed = 0; const ok = (name, yes, why = "") => { if (!yes) failed++; console.log(yes ? "ok  " : "FAIL", name, yes ? "" : why); };
const shelf = (await fetch(`${U}shelf.json`).then((r) => r.json()).catch(() => [])).filter((r) => !r.example && !r.binding); if (!shelf.length) { console.log("skip share: no book here"); process.exit(0); }
const b = await chromium.launch(), host = shelf[0].host;
const open = async (published) => { const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.addInitScript(() => { window.__drawn = new Set(); const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { window.__drawn.add(String(t)); return f.call(this, t, ...a); }; });
  if (published) await p.route(U, async (r) => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()).replace('<meta name="theme-color"', '<meta name="bl-share" content="books"><meta name="theme-color"') }); });
  await p.goto(`${U}#vol/${host}`); await p.waitForSelector("#v-share"); await p.waitForTimeout(800); await p.click("#v-share"); await p.waitForFunction(() => document.getElementById("share").open); await p.waitForTimeout(600);
  return { p, side: await p.locator("#share .sh-side").innerText(), main: await p.evaluate(() => [...document.querySelectorAll("#share .sh-acts .main")].filter((x) => x.offsetParent).map((x) => x.id)) }; };
{ const { p, side, main } = await open(false);
  ok("here: no local address is shown", !/127\.0\.0\.1|localhost/.test(side), side); if (/update it/i.test(side)) console.log("note: this book is already online; its own link shows"); else { ok("here: it says how to get a link", /put the book online/.test(side), side); ok("here: Publish leads", main.join() === "sh-pub", main.join()); }
  // the poster: an upright picture of this book, saved as a file, naming the brand and never the local address
  { const dp = p.waitForEvent("download", { timeout: 60000 }); await p.click("#sh-poster"); const d = await dp, cv = await p.evaluate(() => { const c = document.querySelector("#sh-stage canvas"); return c ? [c.width, c.height] : []; }), words = await p.evaluate(() => [...window.__drawn]);
    ok("here: the poster is saved as a picture of this book", d.suggestedFilename() === `brandlore-${host}-poster.png` && cv.join() === "1080,1350", `${d.suggestedFilename()} ${cv}`); ok("here: the poster says Brand Lore and no local address", words.includes("Brand Lore") && !words.some((t) => /127\.0\.0\.1|localhost/.test(t)));
    ok("here: the drawing surface is given back", await p.evaluate(() => !window.__film)); }
  const dl = p.waitForEvent("download", { timeout: 90000 }); await p.click("#sh-reel"); await dl; const drawn = await p.evaluate(() => [...window.__drawn]);
  ok("here: the video names the brand's site", drawn.some((t) => t.includes(host))); ok("here: no frame carries the local address", !drawn.some((t) => /127\.0\.0\.1|localhost/.test(t)), drawn.filter((t) => /127\.|localhost/.test(t)).join()); await p.close(); }
{ const { side, main } = await open(true); ok("published: the link leads, with the book's own page", main.join() === "sh-copy" && side.includes(`books/${host}/`), `${main} ${side}`); }
await b.close(); console.log(failed ? `share: ${failed} failed` : "share: ok"); process.exit(failed ? 1 : 0);
