// The main app as a book: a hero that is only the prompt, the press shelf of hardcovers that turn face-out on a click, and every brand as a bound volume
// of real pages (cover, half title, title and overview, lifeline and contents, per era an opener, a plate and a reading, rhythm and
// outlook, the company, sources, credits, back cover) turned on hinged sheets; notes open receipts, deep links and the contents land on
// spreads, the outlook states no date, Esc returns to the shelf; phones read one page at a time; reduced motion turns instantly.
import { chromium } from "playwright";
const U = "http://127.0.0.1:4173/";
import { HOSTS, REAL } from "./hosts.mjs";
const b = await chromium.launch(); let failed = 0; const bad = (why) => { console.log("FAIL", why); failed++; };
for (const [w, h, tag] of [[1440, 900, "d"], [390, 844, "m"]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } }); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  // the widest visible element; the 3D stage and shelf, sideways rows, the hidden measuring box, sheets mid-turn, the receipt and the home's astrolabe (clipped by the hero) are left out
  const wide = () => p.evaluate(() => Math.round(Math.max(...[...document.querySelectorAll("body *")].filter((e) => e.getClientRects().length && !e.closest(".gf-ribbon, .slip-w, .cardrow, .shelf-row, .p-wrap, .p-titles, .p-plate, .dband, .gl-host, .stage, .book-pages, .block, .menu:not(.on), .h-sky, .g-eras")).map((e) => e.getBoundingClientRect().right))));
  const where = () => p.locator("#bl-where").innerText();
  const bound = () => p.waitForFunction(() => document.getElementById("book-loading").hidden && document.querySelectorAll("#sheets .page").length > 0, null, { timeout: 15000 }).then(() => true, () => false);
  const fresh = async (hash, ms = 700) => { await p.goto(U + "#home"); await p.goto(U + hash); if (/#brand\//.test(hash)) await bound(); await p.waitForTimeout(ms); };
  const settle = () => p.waitForFunction(() => !document.querySelector(".sheet.moving"), null, { timeout: 8000 }).then(() => true, () => false);

  // the press shelf: one hardcover per real brand and a dashed spine to bind yours; a click turns a spine face-out and tints the home, a second click opens the reader
  await fresh("#home", 1200);
  const books = await p.locator("#shelf-row button.pb:not(.binding)").count(), yours = await p.locator("#shelf-row .pb.blank").count(), covers = await p.locator("#hero .slot").count();
  console.log(tag, "shelf", books, "books", "yours", yours, "books in the hero", covers);
  if (books !== REAL.length || yours !== 1) bad(`${tag} shelf is not one book per brand`); if (covers) bad(`${tag} the hero still shows books`);
  const second = p.locator("#shelf-row button.pb").nth(1); await second.scrollIntoViewIfNeeded(); const stage0 = await p.evaluate(() => getComputedStyle(document.getElementById("s-home")).backgroundColor);
  await second.click(); await p.waitForTimeout(1000);
  const turned = await second.evaluate((e) => [e.getAttribute("aria-pressed"), !!e.querySelector(".face.cover"), getComputedStyle(document.getElementById("s-home")).backgroundColor]);
  console.log(tag, "click turns", turned[0], "cover", turned[1], "stage", stage0, "→", turned[2]); if (turned[0] !== "true" || !turned[1]) bad(`${tag} a clicked spine does not turn face-out`);
  if ((await wide()) > w + 1) bad(`${tag} home overflows`);
  // the second click opens the book's own page (its volume page)
  await second.click(); await p.waitForTimeout(900); if (!/#vol\//.test(p.url())) bad(`${tag} a second click does not open the volume page: ${p.url()}`);

  // no side menu (owner, 2026-12-10: remove it): no floating button on any screen; "/" from a book reaches the prompt on the home page,
  // where a website opens its book; the book's own Contents reaches its sections
  { await fresh("#brand/stripe.com", 700);
    const none = await p.evaluate(() => !document.getElementById("menu-btn") && !document.getElementById("menu") && !document.querySelector(".tb-menu"));
    await p.keyboard.press("/"); await p.waitForFunction(() => document.activeElement && document.activeElement.id === "url", null, { timeout: 5000 }).catch(() => {}); const slash = await p.evaluate(() => ({ at: location.hash, focus: document.activeElement && document.activeElement.id }));
    await p.keyboard.type("https://www.linear.app/"); await p.keyboard.press("Enter"); await p.waitForFunction(() => { const b = document.querySelector("#shelf-row button.pb[aria-pressed=true]"); return !!b && b.dataset.host === "linear.app"; }, null, { timeout: 5000 }).catch(() => {}); const went = await p.evaluate(() => { const b = document.querySelector("#shelf-row button.pb[aria-pressed=true]"); return !!b && b.dataset.host === "linear.app"; }); // a brand on file comes forward on the shelf
    console.log(tag, "no menu", none, "slash →", JSON.stringify(slash), "prompt opens", went);
    if (!none || slash.focus !== "url" || !/^#home$|^$/.test(slash.at) || !went) bad(`${tag} no menu, and / reaches the prompt`); }
  // the home is a tool: on a wide screen a sidebar (New lore, places, the brands on file) stands in for the floating button; on a phone the button stays;
  // under the composer the astrolabe draws one ring per brand on file, its eras as arcs, the years round the edge
  { await p.goto(U + "#home"); await p.waitForTimeout(700);
    // the gallery home: no sidebar, no astrolabe, no menu button, a black page, the sentence the field completes
    const hs = await p.evaluate(() => ({ sidebar: !!document.querySelector(".hside"), astro: !!document.getElementById("astro"), btn: document.getElementById("menu-btn") ? 0 : 1,
      bg: getComputedStyle(document.getElementById("s-home")).backgroundColor, head: document.querySelector(".ghead")?.textContent.trim(), field: !!document.querySelector("#gfield #url"), lib: document.getElementById("g-lib-n")?.textContent }));
    console.log(tag, "gallery home", JSON.stringify(hs));
    if (hs.sidebar || hs.astro || hs.btn < 0.95 || hs.bg !== "rgb(0, 0, 0)" || hs.head !== "Tell me the brand lore of" || !hs.field || +hs.lib !== REAL.length) bad(`${tag} the gallery home`);
    // the woven wall: painted from the archive behind the sentence, an era line under the field with one era pressed; an era on the line turns
    // the wall to it; a site not on file leaves the wall unwoven and says so; clearing the field brings the brands back
    await p.waitForTimeout(2600);
    const wl = () => p.evaluate(() => { const c = document.getElementById("g-wall"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let lit = 0;
      for (let i = 0; i < d.length; i += 4 * 97) if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] > 90) lit++;
      const eras = [...document.querySelectorAll("#g-eras .g-era")]; return { lit, n: eras.length, on: eras.findIndex((e) => e.getAttribute("aria-pressed") === "true"), cap: document.getElementById("g-cap").textContent }; });
    const w0 = await wl(); await p.locator("#g-eras .g-era").first().click(); await p.waitForTimeout(300); const w1 = await wl();
    await p.locator("#url").fill("unknown-site.example"); await p.waitForTimeout(300); const w2 = await wl(); await p.locator("#url").fill(""); await p.waitForTimeout(900); const w3 = await wl();
    console.log(tag, "wall", JSON.stringify([w0, w1, w2, w3].map((w) => [w.lit, w.n, w.on, w.cap.slice(0, 40)])));
    if (w0.lit < 50 || w0.n < 1 || w0.on < 0 || w1.on !== 0 || w2.n !== 0 || !/Not on the shelf yet/.test(w2.cap) || w3.n < 1 || w3.on < 0) bad(`${tag} the woven wall`);
    // the field: a site on file tints the field in its cloth and Enter focuses its book; nonsense gets one plain line
    await p.locator("#url").fill(REAL[0]); const known = await p.evaluate(() => document.getElementById("gfield").classList.contains("known"));
    await p.keyboard.press("Enter"); await p.waitForTimeout(400); const went = await p.evaluate((h) => ({ hash: location.hash, focused: document.querySelector("#shelf-row button.pb[aria-pressed=true]")?.dataset.host === h }), REAL[0]);
    await p.locator("#url").fill("not a website"); await p.keyboard.press("Enter"); const err = await p.locator("#url-err").innerText();
    console.log(tag, "field", known, JSON.stringify(went), err); if (!known || went.hash !== "#home" || !went.focused || err !== "That does not look like a website.") bad(`${tag} the home field`); }

  for (const host of HOSTS) { await fresh("#brand/" + host, 300);
    // the book opens on the cover, then opens itself a beat later
    const front = /FRONT/.test(await where()); await p.waitForTimeout(2600); await settle(); const opened = await p.evaluate(() => !document.getElementById("block").classList.contains("closed"));
    const n = await p.evaluate(() => { const b = JSON.parse(document.body.dataset.probe || "null"); return b; });
    const built = await p.evaluate(() => { const pages = [...document.querySelectorAll("#sheets .page")], heads = pages.map((e) => e.querySelector(".head").textContent); return { pages: pages.length, sheets: document.querySelectorAll(".sheet").length, eras: heads.filter((h) => /THE READING$/.test(h)).length, openers: pages.filter((e) => e.classList.contains("opener") && !e.classList.contains("backop")).length, titleVisit: document.querySelectorAll("#sheets .page a.visit").length, toc: document.querySelectorAll("#sheets .toc li").length, overflow: pages.filter((e) => { const b = e.querySelector(".body"); return !e.classList.contains("opener") && !e.classList.contains("coverpg") && b.scrollHeight > b.clientHeight + 1; }).length }; });
    if (built.titleVisit !== (host.endsWith(".example") ? 0 : 1)) bad(`${tag} ${host} visit link`);
    if (!built.openers || built.toc < built.openers * 3 + 6 || built.overflow) bad(`${tag} ${host} pages: ${JSON.stringify(built)}`);
    // a note on an era's reading opens its receipt; Esc closes it; Sources lists every note once
    await fresh(`#brand/${host}/v1-read`, 600); await settle(); const topLeft = p.locator(".sheet.turned").last();
    await topLeft.locator(".fn").first().click(); await p.waitForTimeout(300); const slip = await p.locator(".slip-w").count(); await p.keyboard.press("Escape"); await p.waitForTimeout(150); const slipGone = !(await p.locator(".slip-w").count());
    const notes = await p.evaluate(() => ({ max: Math.max(...[...document.querySelectorAll("#sheets .page .fn")].map((e) => +e.dataset.n)), listed: document.querySelectorAll("#sheets .src").length, unique: new Set([...document.querySelectorAll("#sheets .src")].map((e) => e.textContent)).size }));
    // the outlook: no dates, no "overdue", no "every N months"; the company shows the not-run state without a record, and lists events with one
    const out = await p.evaluate(() => [...document.querySelectorAll("#sheets .page")].filter((e) => /OUTLOOK/.test(e.querySelector(".head").textContent)).map((e) => e.textContent).join(" "));
    if (!out || /\b(19|20)\d\d\b|overdue|next in|every \d+/i.test(out.replace(/#[0-9a-f]{6}/gi, "").replace(/\bVOL\. [IVXLC]+\b/g, ""))) bad(`${tag} ${host} outlook states a date or schedule: ${out.slice(0, 160)}`);
    const co = await p.evaluate(() => { const pg = [...document.querySelectorAll("#sheets .page")].filter((e) => /THE COMPANY/.test(e.querySelector(".head").textContent)); return { notRun: pg.some((e) => /has not been run/.test(e.textContent)), events: pg.reduce((a, e) => a + e.querySelectorAll(".ev").length, 0) }; });
    const hasCo = await p.evaluate(async (host) => { const f = await (await fetch("fixtures.json")).json(), b = await (await fetch("brand.json")).json(); return !!((b[host] && b[host].company) || (f[host] && f[host].brand && f[host].brand.company)); }, host);
    if (hasCo ? co.notRun || !co.events : !co.notRun || co.events) bad(`${tag} ${host} company ${JSON.stringify(co)} record ${hasCo}`);
    // deep links: an era, the old folio link, the old fan theory link, the old register link
    await fresh(`#brand/${host}/v${built.openers}`, 400); const dl1 = new RegExp(`/v${built.openers}-open$`).test(p.url()) && /\d+ \/ \d+/.test(await where());
    await fresh(`#brand/${host}/v1/2`, 400); const dl2 = /\/v1-plate$/.test(p.url());
    await fresh(`#brand/${host}/next`, 400); const dl3 = /\/rhythm$/.test(p.url()) && /RHYTHM/.test(await where());
    await fresh(`#brand/${host}/register`, 400); const dl4 = /\/sources$/.test(p.url());
    // a Contents entry turns to its spread; Esc closes the book back to the shelf
    await fresh(`#brand/${host}/contents`, 400); await p.locator(".sheet:not(.turned) .toc li.era button").first().click(); await p.waitForTimeout(2200); await settle(); const toc = /\/v1-open$/.test(p.url());
    await p.keyboard.press("Escape"); await p.waitForTimeout(500); const shelf = await p.evaluate(() => { const r = document.getElementById("shelf").getBoundingClientRect(); return location.hash === "#home" && r.top < innerHeight && r.bottom > 0; });
    const wd = await wide(); console.log(tag, host, "front", front, "opened", opened, "pages", built.pages, "sheets", built.sheets, "eras", built.openers, "toc", built.toc, "slip", slip, slipGone, "notes", notes.max, "listed", notes.listed, notes.unique, "company", JSON.stringify(co), "links", dl1, dl2, dl3, dl4, "contents", toc, "shelf", shelf, "widest", wd);
    if (!front || !opened || !slip || !slipGone || notes.max !== notes.listed || notes.unique !== notes.listed || !dl1 || !dl2 || !dl3 || !dl4 || !toc || !shelf || wd > w + 1) bad(`${tag} ${host}`); }

  // a start month lands on its era's opener; the plate is the homepage in a browser window across the spread, titled with its month,
  // in colour from the start; clicking it opens the whole page full screen, ← steps captures, Esc closes back to the plate
  { await fresh("#brand/stripe.com/2016-10", 400); const at = /\/v3-open$/.test(p.url());
    await p.mouse.move(2, 2); await fresh("#brand/stripe.com/v1-plate", 900); /* era I keeps the plate ("The first look"); later eras open on before and after */ const top = p.locator(".sheet:not(.turned)").first();
    const plate = await p.evaluate(() => { const ws = [...document.querySelectorAll("#sheets .plwin")].filter((e) => e.closest(".side") && getComputedStyle(e.closest(".side")).visibility !== "hidden" && e.getClientRects().length);
      const im = ws.map((w) => w.querySelector("img.shot")); return { wins: ws.length, loaded: im.filter((i) => i && i.complete && i.naturalWidth >= 1200).length, filter: ws.length ? getComputedStyle(ws[0]).filter : "?",
        title: [...document.querySelectorAll("#sheets .pltitle")].filter((e) => getComputedStyle(e.closest(".side")).visibility !== "hidden" && e.getClientRects().length).map((e) => e.textContent).join("") }; });
    const scrub = await top.locator(".months button").count();
    const hit = await p.evaluate(() => { for (const w of document.querySelectorAll("#sheets .plwin")) { const r = w.getBoundingClientRect(); if (r.width < 20 || r.right < 0 || r.left > innerWidth) continue; const x = Math.max(r.left, 0) + Math.min(r.width, innerWidth) / 4, y = r.top + r.height / 2, e = document.elementFromPoint(x, y); if (e && w.contains(e)) return [x, y]; } return null; });
    if (hit) await p.mouse.click(hit[0], hit[1]); await p.waitForTimeout(700); const step0 = await p.locator("#vw-at").innerText(); const vOpen = await p.locator("#viewer").isVisible(), vImg = await p.evaluate(() => { const i = document.getElementById("vw-img"); return i.complete && i.naturalWidth >= 1000; });
    await p.keyboard.press("ArrowRight"); await p.waitForTimeout(250); const step = await p.locator("#vw-at").innerText(); await p.keyboard.press("Escape"); await p.waitForTimeout(250);
    const back = (await p.locator("#viewer").isHidden()) && /\/v1-plate$/.test(p.url());
    console.log(tag, "start month", at, "plate", plate, "captures", scrub, "viewer", vOpen, vImg, step, "back", back);
    if (!at || plate.wins < (tag === "d" ? 2 : 1) || plate.loaded < 1 || plate.filter !== "none" || !plate.title.toLowerCase().includes(`as it looked in ${step0.split(" · ")[0].toLowerCase()}`) || !scrub || !vOpen || !vImg || !(parseInt((/capture (\d+)/i.exec(step) || [])[1]) === parseInt((/capture (\d+)/i.exec(step0) || [])[1]) + 1) || !back) bad(`${tag} start month, plate or viewer`); }
  // the hard cover: two boards, each a slab with three edges and a hinge strip, a spine between them, and the page edges on the pastedowns
  { const hc = await p.evaluate(() => { const bd = [...document.querySelectorAll("#sheets .sheet.bd")]; return { boards: bd.length, edges: bd.every((b) => b.querySelectorAll(".bedge").length === 3 && b.querySelector(".bhinge")), spine: !!document.querySelector("#block .bspine"), stacks: document.querySelectorAll("#sheets .side.pd .edges").length, thick: parseFloat(getComputedStyle(document.getElementById("block")).getPropertyValue("--bt")) }; });
    console.log(tag, "hard cover", JSON.stringify(hc)); if (hc.boards !== 2 || !hc.edges || !hc.spine || hc.stacks !== 2 || !(hc.thick >= 3)) bad(`${tag} the boards are not slabs with a spine`); }
  // paper physics: on a wide screen a page in flight is one GPU-drawn sheet (leaf.js) that bends, its DOM sheet hidden under it; once it
  // lands the sheet is back, nothing is left drawn, and the book has advanced. A phone slides one flat page.
  { if (tag === "d") await p.waitForFunction(() => !!document.querySelector("#sheets .gl-leaf"), null, { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(1500);
    const where0 = await p.locator("#bl-where").innerText(); const moving = () => p.evaluate(() => !!document.querySelector("#sheets .sheet.moving"));
    // a phone shows one page, so the first press may only slide to the facing page; press until a sheet is in flight
    for (let i = 0; i < 3; i++) { await p.keyboard.press("ArrowRight"); await p.waitForTimeout(110); if (await moving()) break; await p.waitForTimeout(500); }
    const mid = await p.evaluate(() => { const m = document.querySelector("#sheets .sheet.moving"), c = document.querySelector("#sheets .gl-leaf"); return m ? { gl: m.classList.contains("gl"), bend: c ? +c.dataset.bend : null, strips: document.querySelectorAll("#sheets .flap, #sheets .clone").length } : null; });
    await p.waitForTimeout(2200);
    const end = await p.evaluate(() => { const c = document.querySelector("#sheets .gl-leaf"); return { moving: !!document.querySelector("#sheets .sheet.moving"), hidden: document.querySelectorAll("#sheets .sheet.gl").length, drawn: c ? getComputedStyle(c).visibility : "none" }; });
    const where1 = await p.locator("#bl-where").innerText(); console.log(tag, "paper", JSON.stringify(mid), JSON.stringify(end), where0 !== where1);
    const curls = tag === "d" ? mid && mid.gl && Math.abs(mid.bend) > 2 && !mid.strips : !!mid;
    if (!curls || end.moving || end.hidden || end.drawn === "visible" || where0 === where1) bad(`${tag} a page turn does not curl, land and clean up`);
    // held by its bottom corner, the page leads with that corner: the foot is further over than the head
    if (tag === "d") { const bx = await p.evaluate(() => { const r = document.getElementById("block").getBoundingClientRect(); return { r: r.right, b: r.bottom }; });
      await p.mouse.move(bx.r - 25, bx.b - 30); await p.mouse.down(); await p.mouse.move(bx.r - 220, bx.b - 60, { steps: 8 }); await p.waitForTimeout(350);
      const lead = await p.evaluate(() => { const c = document.querySelector("#sheets .gl-leaf"), m = document.querySelector("#sheets .sheet.moving.gl"); return m && c ? +c.dataset.lead : null; });
      await p.mouse.move(bx.r - 30, bx.b - 30, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(2200);
      const left = await p.evaluate(() => document.querySelectorAll("#sheets .sheet.gl, #sheets .sheet.moving").length); console.log(tag, "corner lead", lead, "left", left);
      if (lead == null || !(lead > 0.01) || left) bad(`${tag} a corner drag does not lead with the held corner, or leaves a sheet hidden`); } }
  // the book fits: at every window size the visible pages stay inside the reading area and the bottom line stays on screen
  if (tag === "d") { const bad0 = []; for (const [vw, vh] of [[1024, 640], [1129, 808], [1280, 720], [1366, 600], [1920, 1080], [2560, 1440], [3440, 1440], [768, 1024], [844, 390]]) {
      await p.setViewportSize({ width: vw, height: vh }); await p.waitForTimeout(450);
      const f = await p.evaluate(() => { const st = document.getElementById("rstage").getBoundingClientRect(), ln = document.querySelector(".book-line").getBoundingClientRect();
        const out = [...document.querySelectorAll("#sheets .side")].filter((s) => getComputedStyle(s).visibility !== "hidden" && s.getClientRects().length).map((s) => s.getBoundingClientRect()).filter((q) => q.left < st.left - 1 || q.right > st.right + 1 || q.top < st.top - 1 || q.bottom > st.bottom + 1).length;
        return { out, line: ln.bottom <= innerHeight + 1 && ln.top >= st.bottom - 1 }; });
      if (f.out || !f.line) bad0.push(`${vw}x${vh}`); }
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(400); console.log(tag, "fits at every size", !bad0.length, bad0.join(" ")); if (bad0.length) bad(`${tag} the book is cut at ${bad0.join(" ")}`); }

  // the walk: with reduced motion every turn is instant; → reaches the back cover in as many presses as there are sheets, ← comes back to the front
  { const q = await b.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" }); await q.goto(U + "#brand/linear.app"); await q.waitForFunction(() => document.getElementById("book-loading").hidden, null, { timeout: 15000 }); await q.waitForTimeout(500); await q.keyboard.press("Home"); await q.waitForTimeout(300);
    const sheets = await q.locator(".sheet").count(); let presses = 0; while (presses < 400 && !(await q.locator("#bl-next").isDisabled())) { await q.keyboard.press("ArrowRight"); await q.waitForTimeout(40); presses++; }
    const endText = await q.locator("#bl-where").innerText(); let backs = 0; while (backs < 400 && !(await q.locator("#bl-prev").isDisabled())) { await q.keyboard.press("ArrowLeft"); await q.waitForTimeout(40); backs++; }
    const frontAgain = /FRONT/.test(await q.locator("#bl-where").innerText()); const want = tag === "m" ? await q.locator("#sheets .page").count() - 1 : sheets;
    console.log(tag, "walk", presses, "presses for", sheets, "sheets (", want, "wanted ) →", endText, "back", backs, frontAgain); if (presses !== want || !/BACK/.test(endText) || !frontAgain) bad(`${tag} the walk through the book`); await q.close(); }

  // find → uncover (300×) → reveal shows the covers and opens the brand
  await p.goto(U + "#find/stripe.com"); await p.waitForTimeout(3000); if (!(await p.locator("#f-plan:not([hidden])").count())) bad("no plan");
  await p.locator("#f-opts button").first().click(); await p.locator("#f-go").click(); await p.waitForTimeout(400); await p.locator('#s-draw [data-speed="300"]').click();
  await p.waitForURL(/#reveal/, { timeout: 60000 }).catch(() => bad(`${tag} no reveal`)); await p.waitForTimeout(800);
  const rc = await p.locator("#r-fan .ed").count(); if (rc !== 5) bad(`${tag} reveal shows ${rc} covers`);
  await p.locator("#r-open").click(); await p.waitForTimeout(800); if (!/#brand\/stripe\.com/.test(p.url())) bad(`${tag} reveal does not open the brand: ${p.url()}`);
  console.log(tag, "reveal covers", rc, "errors", errs); if (errs.length) bad("console errors");
}
await b.close(); process.exitCode = failed ? 1 : 0;
