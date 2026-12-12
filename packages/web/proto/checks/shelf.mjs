// The shelf on #home: one mosaic hardcover per book in shelf.json (examples included with ?examples=1), newest run first;
// covers weave a non-blank field the same way every time and carry the logo or "Mark not captured"; spines thicken with homepages read; a click turns a spine face-out and tints the home; keys and the counter wrap; the chapters match the eras; Open the book
// goes to the brand; nothing overflows; the page stays black. Then a 150-book shelf (shelf.json replaced in the browser):
// every book is there, at most five carry the full hard cover, far spines have not loaded their logos, keys wrap, frames stay smooth.
// Last, brand-neutral: the shelf code and tone.js name no brand.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const U = "http://127.0.0.1:4173/", ROOT = new URL("../", import.meta.url);
const SHELF = JSON.parse(readFileSync(new URL("shelf.json", ROOT)));
let failed = 0; const bad = (why) => { console.log("FAIL", why); failed++; }; const HASH = new Map();
const b = await chromium.launch();
const state = (p) => p.evaluate(() => ({ at: document.getElementById("p-pos").textContent, title: document.getElementById("p-now").textContent,
  stage: getComputedStyle(document.getElementById("s-home")).backgroundColor, pressed: [...document.querySelectorAll("#shelf-row button.pb")].findIndex((x) => x.getAttribute("aria-pressed") === "true") }));
// .g-eras is the hero's sliding window of era squares, clipped by its own overflow: a brand with many eras runs past it by design
const wide = (p) => p.evaluate(() => Math.round(Math.max(...[...document.querySelectorAll("body *")].filter((e) => e.getClientRects().length && !e.closest(".gf-ribbon, .p-wrap, .p-titles, .p-plate, .dband, .gl-host, .h-sky, .menu:not(.on), .g-eras")).map((e) => e.getBoundingClientRect().right))));

for (const [w, h, tag] of [[1440, 900, "d"], [390, 844, "m"]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } }); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await p.goto(U + "?examples=1#home"); await p.waitForFunction(() => document.querySelectorAll("#shelf-row button.pb").length > 0); await p.waitForTimeout(800);
  // one book per record, in the file's order (newest run first, examples last)
  const hosts = await p.evaluate(() => [...document.querySelectorAll("#shelf-row button.pb")].map((x) => x.dataset.host));
  if (JSON.stringify(hosts) !== JSON.stringify(SHELF.map((r) => r.host))) bad(`${tag} shelf order ${hosts} ≠ shelf.json`);
  if ((await p.locator("#shelf-row .pb.blank").count()) !== 1) bad(`${tag} no Bind a brand spine`);
  // spines thicken with homepages read
  const t = await p.evaluate(() => [...document.querySelectorAll("#shelf-row button.pb")].map((x) => parseFloat(x.style.getPropertyValue("--t"))));
  SHELF.forEach((a, i) => SHELF.forEach((z, j) => { if (!a.binding && !z.binding && a.read > z.read && t[i] < t[j]) bad(`${tag} ${a.host} read more than ${z.host} but its spine is thinner`); }));
  // walk every book: its cover, era bar, chapters, way in, and the tint
  const tints = new Set();
  for (let i = 0; i < SHELF.length; i++) {
    const r = SHELF[i]; if (i) { await p.locator("#p-next").click(); await p.waitForTimeout(250); }
    const s = await state(p); tints.add(s.stage);
    if (s.pressed !== i || s.at !== `${String(i + 1).padStart(2, "0")} / ${String(SHELF.length).padStart(2, "0")}`) bad(`${tag} counter at ${i}: ${JSON.stringify(s)}`);
    if (r.binding) continue;
    await p.waitForFunction((i) => { const c = document.querySelectorAll("#shelf-row button.pb")[i].querySelector(".face.cover canvas"); return c && c.dataset.hash; }, i, { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(100);
    const c = await p.evaluate((i) => { const f = document.querySelectorAll("#shelf-row button.pb")[i].querySelector(".face.cover"), cv = f && f.querySelector("canvas");
      const px = cv && cv.width ? cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data : [], seen = new Set(); for (let k = 0; k < px.length; k += 4 * 97) seen.add(px[k] + "," + px[k + 1] + "," + px[k + 2]);
      return f && { hash: cv.dataset.hash || null, square: cv.width === Math.round(cv.offsetWidth * Math.min(2, devicePixelRatio || 1)), colours: seen.size, logo: !f.querySelector(".mz-logo").hidden, nc: !!f.querySelector(".mz-nc"), named: (f.querySelector(".mz-named") || {}).textContent || null,
        name: f.querySelector(".mz-name").textContent, meta: f.querySelector(".mz-meta").textContent, open: document.querySelector("#p-detail .open")?.getAttribute("href"), chapters: document.querySelectorAll("#p-detail .chapters li").length,
        sw: [...document.querySelectorAll("#p-detail .chapters .sw")].map((x) => getComputedStyle(x).backgroundColor) }; }, i);
    if (!c) { bad(`${tag} ${r.host} focused but has no cover`); continue; }
    if (!c.hash) bad(`${tag} ${r.host} the mosaic never drew`); if (!c.square) bad(`${tag} ${r.host} canvas buffer does not match the face (tiles would stretch)`);
    if (r.cap && c.colours < 3) bad(`${tag} ${r.host} the field is blank (${c.colours} colours)`);
    // no captured logo: the brand's name takes the mark's window (never the old "Mark not captured" note)
    if (r.logo ? !c.logo || c.named : c.logo || c.nc || c.named !== r.brand) bad(`${tag} ${r.host} cover: logo ${r.logo} → shown ${c.logo}, name mark ${c.named}, "mark not captured" ${c.nc}`);
    if (c.name !== r.brand || !c.meta.startsWith(`${r.n} era`)) bad(`${tag} ${r.host} frame: ${c.name} / ${c.meta}`);
    if (HASH.has(r.host) && HASH.get(r.host) !== c.hash) bad(`${tag} ${r.host} the same book wove a different field (${HASH.get(r.host)} ≠ ${c.hash})`); HASH.set(r.host, c.hash);
    if (c.chapters !== r.n) bad(`${tag} ${r.host} chapters ${c.chapters} ≠ eras ${r.n}`);
    if (c.open !== `#vol/${r.host}`) bad(`${tag} ${r.host} the window's link → ${c.open}`); // the book's page, where the book opens in place
    if (c.sw.some((x) => !x || x === "rgba(0, 0, 0, 0)")) bad(`${tag} ${r.host} a chapter has no colour`);
  }
  // the page never takes a brand's colour: black behind every book (gallery handoff section 8)
  if (tints.size !== 1 || ![...tints][0].startsWith("rgb(0, 0, 0)")) bad(`${tag} the home took a brand's colour: ${[...tints]}`);
  // keys and counter wrap; a click turns the spine face-out; full covers stay near the focus
  await p.locator("#p-next").click(); await p.waitForTimeout(200); if ((await state(p)).pressed !== 0) bad(`${tag} the counter does not wrap forward`);
  await p.locator("#p-prev").click(); await p.waitForTimeout(200); if ((await state(p)).pressed !== SHELF.length - 1) bad(`${tag} the counter does not wrap back`);
  const two = p.locator("#shelf-row button.pb").nth(2); await two.click(); await p.waitForTimeout(300);
  if ((await state(p)).pressed !== 2) bad(`${tag} a click does not turn the spine`);
  await p.keyboard.press("End"); await p.waitForTimeout(150); if ((await state(p)).pressed !== SHELF.length - 1) bad(`${tag} End`);
  await p.keyboard.press("ArrowRight"); await p.waitForTimeout(150); if ((await state(p)).pressed !== 0) bad(`${tag} ArrowRight does not wrap`);
  await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(150); if ((await state(p)).pressed !== SHELF.length - 1) bad(`${tag} ArrowLeft does not wrap`);
  const full = await p.locator("#shelf-row .face.cover").count(); if (full > 5) bad(`${tag} ${full} full covers on the shelf`);
  const gl = await p.evaluate(() => ({ on: document.getElementById("s-home").classList.contains("gl-on"), w: window.__shelf3d && { books: __shelf3d.books(), dressed: __shelf3d.dressed() } }));
  if (gl.on && (!gl.w || !gl.w.books || gl.w.dressed > 5)) bad(`${tag} the WebGL shelf: ${JSON.stringify(gl)}`);
  await p.waitForTimeout(900); const wd = await wide(p); if (wd > w + 1) bad(`${tag} home overflows (${wd})`);
  console.log(tag, "books", hosts.length, "spines", t.join(","), "tints", tints.size, "full covers", full, "webgl", JSON.stringify(gl), "widest", wd, "errors", errs); if (errs.length) bad(`${tag} page errors`);
  await p.close();
}

// the press interaction (desktop, WebGL): the focused book ends square-on, forward of the row and in the middle of the view; a hovered
// spine slides toward the viewer and, rested on, turns face-out; a quick pointer sweep over the face-out cover lifts its front board; a drag brings another book forward
{
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(U + "?wall=0#home"); await p.waitForFunction(() => window.__shelf3d && __shelf3d.books() > 0); await p.locator("#shelf").scrollIntoViewIfNeeded();
  // the book "ends" square-on: wait for its turn to settle (up to 3.5 s) rather than sample at a fixed moment (a loaded machine is slower)
  // the turn and the glide run on the shelf tempo (0.85 s slots, up to 1.4 s glide): wait for the outcome, square-on and in the middle
  await p.locator("#p-next").click();
  await p.waitForFunction(() => { const b = document.querySelector("#shelf-row button.pb[aria-pressed=true]"), w = document.getElementById("p-wrap").getBoundingClientRect(); if (!b) return false; const r = b.getBoundingClientRect();
    return Math.abs(__shelf3d.rot(b.dataset.host)) < 0.02 && Math.abs(r.left + r.width / 2 - (w.left + w.width / 2)) <= 6; }, null, { timeout: 5000 }).catch(() => {});
  const st = await p.evaluate(() => { const btn = document.querySelector("#shelf-row button.pb[aria-pressed=true]"), r = btn.getBoundingClientRect(), w = document.getElementById("p-wrap").getBoundingClientRect();
    return { host: btn.dataset.host, rot: __shelf3d.rot(btn.dataset.host), z: __shelf3d.z(btn.dataset.host), off: Math.abs(r.left + r.width / 2 - (w.left + w.width / 2)) }; });
  const spine = p.locator("#shelf-row button.pb[aria-pressed=false]").first(), sh = await spine.getAttribute("data-host"), sb = await spine.boundingBox();
  const z0 = await p.evaluate((h) => __shelf3d.z(h), sh); await p.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2); await p.waitForTimeout(700); const z1 = await p.evaluate((h) => __shelf3d.z(h), sh);
  const picked = await p.evaluate(() => ({ host: document.querySelector("#shelf-row button.pb[aria-pressed=true]").dataset.host })); // resting on a spine turns it face-out (owner, 2026-12-10, after stripe.press); the lift is read on that book
  const fb = await p.locator("#shelf-row button.pb[aria-pressed=true]").boundingBox(); let flap = 0;
  for (let k = 0; k < 10; k++) { await p.mouse.move(fb.x + fb.width * (0.15 + k * 0.07), fb.y + fb.height * 0.45); flap = Math.max(flap, await p.evaluate((h) => __shelf3d.flap(h), picked.host || st.host)); }
  const before = await state(p), wr = await p.locator("#p-wrap").boundingBox();
  await p.mouse.move(wr.x + 1000, wr.y + 200); await p.mouse.down(); await p.mouse.move(wr.x + 450, wr.y + 200, { steps: 12 }); await p.mouse.up();
  await p.waitForFunction((i) => [...document.querySelectorAll("#shelf-row button.pb")].findIndex((x) => x.getAttribute("aria-pressed") === "true") !== i, before.pressed, { timeout: 4000 }).catch(() => {}); const after = await state(p);
  console.log("press", JSON.stringify({ ...st, rot: +st.rot.toFixed(3), z: Math.round(st.z), off: Math.round(st.off), hover: [Math.round(z0), Math.round(z1)], flap: +(flap * 180 / Math.PI).toFixed(2), drag: [before.pressed, after.pressed], errs }));
  if (Math.abs(st.rot) > 0.02) bad(`press: the focused book is not square-on (${st.rot.toFixed(3)} rad)`);
  if (!(st.z > 20)) bad(`press: the focused book did not come forward (${st.z})`);
  if (st.off > 6) bad(`press: the focused book is ${Math.round(st.off)} px from the middle`);
  if (!(z1 - z0 > 30)) bad(`press: hover did not pull the spine toward the viewer (${Math.round(z0)} → ${Math.round(z1)})`);
  if (!(flap > 0.2 * Math.PI / 180 && flap <= 4.01 * Math.PI / 180)) bad(`press: the cover did not lift a little under a quick pointer (${(flap * 180 / Math.PI).toFixed(2)}°)`);
  if (after.pressed === before.pressed) bad("press: a drag did not bring another book forward");
  // the book is the way in: a second click on the face-out book opens its page; there a click on the book swings its board open and the
  // reader takes the card, the address staying on the page; Esc closes it back onto the card
  const oh = await p.evaluate(() => document.querySelector("#shelf-row button.pb[aria-pressed=true]").dataset.host); await p.locator("#shelf-row button.pb[aria-pressed=true]").click(); await p.waitForTimeout(1500);
  const onVol = await p.evaluate(() => location.hash); const cb = await p.locator("#v-card").boundingBox(); await p.mouse.click(cb.x + cb.width * 0.45, cb.y + cb.height * 0.5); await p.waitForTimeout(500);
  const mid = await p.evaluate((h) => ({ opening: __vol3d.opening(h), flap: __vol3d.flap(h) }), oh); await p.waitForFunction(() => document.getElementById("v-card").classList.contains("reading") && document.querySelectorAll("#v-card #sheets .page").length > 4, null, { timeout: 30000 });
  const reading = await p.evaluate(() => ({ hash: location.hash, pages: document.querySelectorAll("#v-card #sheets .page").length, button: !!document.getElementById("v-open") }));
  await p.keyboard.press("Escape"); await p.waitForTimeout(3000); const shut = await p.evaluate((h) => ({ hash: location.hash, reading: document.getElementById("v-card").classList.contains("reading"), home: document.getElementById("reader").parentElement.id, flap: __vol3d.flap(h) }), oh);
  console.log("open", JSON.stringify({ onVol, mid, reading, shut }));
  if (onVol !== `#vol/${oh}`) bad(`press: a second click went to ${onVol}, not the book's page`);
  if (!mid.opening || !(mid.flap > 0.05)) bad(`press: the book did not open where it floats (${JSON.stringify(mid)})`);
  if (reading.hash !== `#vol/${oh}` || reading.pages < 5 || reading.button) bad(`press: reading in place went wrong (${JSON.stringify(reading)})`);
  if (shut.reading || shut.home !== "s-brand" || shut.hash !== `#vol/${oh}` || Math.abs(shut.flap) > 0.05) bad(`press: Esc did not close the book onto the card (${JSON.stringify(shut)})`);
  if (errs.length) bad(`press: page errors ${errs.slice(0, 3).join(" | ")}`); await p.close();
}

// a shelf of 150 books: shelf.json replaced in the browser by real records under made-up hosts
{
  const real = SHELF.filter((r) => !r.binding), big = Array.from({ length: 150 }, (_, k) => ({ ...real[k % real.length], host: `book${k}.test`, brand: `Book ${k}`, example: undefined }));
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.route("**/shelf.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(big) }));
  const t0 = Date.now(); await p.goto(U + "#home"); await p.waitForFunction(() => document.querySelectorAll("#shelf-row button.pb").length >= 150); const ready = Date.now() - t0;
  await p.locator("#shelf").scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
  const n = await p.locator("#shelf-row button.pb").count(), full = await p.locator("#shelf-row .face.cover").count(), faces = await p.locator("#shelf-row .face").count(), marks = await p.locator("#shelf-row canvas").count();
  if (n !== 150) bad(`scale: ${n} books`); if (full > 5) bad(`scale: ${full} full covers`); if (marks > 10) bad(`scale: ${marks} mosaic canvases on the shelf`);
  await p.locator("#shelf-row button.pb").first().focus();
  await p.evaluate(() => { window.__ft = []; let last = performance.now(); const loop = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 180) requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
  for (let k = 0; k < 12; k++) { await p.keyboard.press("ArrowRight"); await p.waitForTimeout(120); }
  await p.waitForTimeout(1200); const ft = await p.evaluate(() => window.__ft.slice(2).sort((a, z) => a - z)), p95 = ft[Math.floor(ft.length * 0.95)];
  if ((await state(p)).pressed !== 12) bad("scale: arrows did not move 12 books");
  if ((await p.locator("#shelf-row .face.cover").count()) > 5) bad("scale: full covers grew while moving");
  await p.keyboard.press("End"); await p.waitForTimeout(150); const end = await state(p); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(150); const wrap = await state(p);
  if (end.at !== "150 / 150" || wrap.pressed !== 0) bad(`scale: End ${end.at}, wrap ${wrap.pressed}`);
  // WebGL in headless Chrome without a GPU runs on SwiftShader (a software rasteriser); its frames are many times slower than any real GPU's
  const gpu = await p.evaluate(() => { try { const g = document.createElement("canvas").getContext("webgl2"), e = g.getExtension("WEBGL_debug_renderer_info"); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : "unknown"; } catch { return "none"; } });
  const budget = /swiftshader/i.test(gpu) ? 500 : 50;
  if (p95 > budget) bad(`scale: frame p95 ${p95.toFixed(1)} ms while moving focus (budget ${budget} ms on ${gpu})`);
  const gl3 = await p.evaluate(() => window.__shelf3d ? { books: __shelf3d.books(), kept: __shelf3d.kept(), dressed: __shelf3d.dressed() } : null);
  if (gl3 && (gl3.dressed > 5 || gl3.kept > 60)) bad(`scale: the WebGL shelf holds ${gl3.kept} books, ${gl3.dressed} with full textures`);
  const wd = await wide(p); if (wd > 1441) bad(`scale: home overflows (${wd})`);
  console.log("scale books", n, "faces", faces, "full covers", full, "canvases", marks, "webgl", JSON.stringify(gl3), "renderer", gpu, "budget", budget, "ready", ready, "ms", "frame p95", p95.toFixed(1), "ms", "errors", errs); if (errs.length) bad("scale: page errors");
  await p.close();
}
await b.close();

// brand-neutral: the shelf's CSS and code and the tone name no brand (copy elsewhere, like the placeholder, may; Vercel, capitalised, is where Share publishes a book, not a brand on the shelf)
{
  const html = readFileSync(new URL("index.html", ROOT), "utf8"), tone = readFileSync(new URL("tone.js", ROOT), "utf8") + readFileSync(new URL("mosaic.js", ROOT), "utf8") + readFileSync(new URL("wall.js", ROOT), "utf8") + readFileSync(new URL("spine.js", ROOT), "utf8");
  const css = html.slice(html.indexOf("/* ---------- home: the press shelf"), html.indexOf("/* ---------- home: the runs"));
  const js = html.slice(html.indexOf("// ---------- the press shelf:"), html.indexOf("// the prompt drives the headline"));
  if (css.length < 1000 || js.length < 1000) bad("could not find the shelf blocks to scan");
  for (const [name, src] of [["shelf css", css], ["shelf js", js.replace(/\bVercel\b|\b[sv]\.vercel\b/g, "")], ["tone.js, mosaic.js, wall.js and spine.js", tone]]) { const m = src.match(/\b(stripe|airbnb|linear\.app|vercel)\b/i); if (m) bad(`${name} names a brand: ${m[0]}`); }
}
console.log(failed ? `shelf: ${failed} failed` : "shelf: ok"); process.exitCode = failed ? 1 : 0;
