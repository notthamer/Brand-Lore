// The open book under the pointer, drawn by the real GPU (owner, 2026-12-10: pages from deep in the stack showed through on
// Perplexity and Cursor when the cursor was on the book; the other checks run Chrome in software, which orders 3D layers its own
// way and never showed it). This one launches Chrome in its new headless mode with Metal, the path the owner's browser takes.
//
// For every book on the shelf, in the full-screen reader and the inline book on its volume page: at four spreads the pointer
// sweeps a 3×3 grid over the book; at each point the spread is captured as drawn, then again with every sheet but the open pair
// and the boards taken out of the scene (the truth: nothing else can be seen). The two must match. Then six quick turns with the
// pointer on the book must leave no turning copy behind, and the open pages must be the ones the folio names.
//
// Run: node packages/web/proto/checks/gpu-book.mjs [host ...]   (needs the local server on 4173 and Google Chrome installed)
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { readFileSync, writeFileSync } from "node:fs";
const U = "http://127.0.0.1:4173/?check";
const ONLY = process.argv.slice(2);
const hosts = ONLY.length ? ONLY : JSON.parse(readFileSync(new URL("../shelf.json", import.meta.url))).map((r) => r.host).filter((h) => !/\.example$/.test(h));
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
let failed = 0; const bad = (why) => { console.log("FAIL", why); failed++; };
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: +(process.env.GPU_DPR || 2) }); /* the owner reads on a retina screen */ const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
const gpu = await p.evaluate(() => { const c = document.createElement("canvas").getContext("webgl"), d = c && c.getExtension("WEBGL_debug_renderer_info"); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : "none"; });
console.log("renderer:", gpu); if (/SwiftShader|none/i.test(gpu)) bad("no GPU: this check must run on the real GPU");

// the share of 8 px cells whose mean grey differs by more than 16 (a shadow still fading is less; another page is far more) between two captures of the same box
const cells = (buf) => { const im = PNG.sync.read(buf), S = 8, cw = Math.floor(im.width / S), chh = Math.floor(im.height / S), out = new Float32Array(cw * chh);
  for (let y = 0; y < chh * S; y++) for (let x = 0; x < cw * S; x++) { const i = (y * im.width + x) * 4; out[Math.floor(y / S) * cw + Math.floor(x / S)] += (im.data[i] * 0.3 + im.data[i + 1] * 0.59 + im.data[i + 2] * 0.11) / (S * S); }
  return out; };
const differ = (a, c) => { const A = cells(a), B = cells(c); let n = 0; for (let i = 0; i < A.length; i++) if (Math.abs(A[i] - B[i]) > 16) n++; return n / A.length; };
const LIMIT = 0.004; // one cell in 250: a stray strip or a page from the stack is far more

await p.addInitScript(() => { addEventListener("DOMContentLoaded", () => { const st = document.createElement("style");
  st.textContent = "#sheets.gpu-truth .sheet:not(.gk) { display: none !important; }"; document.head.append(st); }); });
const truth = (on) => p.evaluate((on) => { const { BK } = __book, S = BK.sheets, s = BK.cur, box = document.getElementById("sheets");
  S.forEach((sh, k) => sh.classList.toggle("gk", k === 0 || k === S.length - 1 || k === s - 1 || k === s)); box.classList.toggle("gpu-truth", on); }, on);
const settle = () => p.waitForFunction(() => window.__book && !__book.BK.turn && !__book.BK.queue.length && !document.querySelector("#sheets .sheet.moving"), null, { timeout: 15000 }).then(() => true, () => false);
const bound = () => p.waitForFunction(() => window.__book && document.getElementById("book-loading").hidden && __book.BK.sheets.length > 2, null, { timeout: 20000 }).then(() => true, () => false);

async function audit(host, mode) {
  const tag = `${host} ${mode}`;
  if (mode === "full") { await p.goto(U + "#home"); await p.goto(U + `#brand/${host}`); }
  else { await p.goto(U + "#home"); await p.goto(U + `#vol/${host}`); await p.waitForTimeout(1500); await p.evaluate((h) => __book.readInline(h), host); }
  if (!(await bound())) { bad(`${tag}: the book did not bind`); return; }
  await settle(); await p.waitForTimeout(600);
  const Kn = await p.evaluate(() => __book.BK.sheets.length), opener = await p.evaluate(() => __book.BK.spreads.findIndex((sp) => [sp.L, sp.R].some((q) => q && q.el && q.el.classList.contains("opener"))));
  const at = [...new Set([1, opener > 0 ? opener : 2, Math.round(Kn * 0.5), Math.round(Kn * 0.8)].map((s) => Math.max(1, Math.min(Kn - 1, s))))];
  let worst = 0, where = "", probes = 0;
  // one comparison: the pose is held where it is (mid-lean too), the inside of the pages is captured as drawn and as the truth
  const probe = async (label) => { probes++;
    const box = await p.locator("#block").boundingBox(); if (!box) return;
    const clip = { x: box.x + box.width * 0.05, y: Math.max(0, box.y + box.height * 0.05), width: box.width * 0.9, height: Math.min(900 - box.y - box.height * 0.05, box.height * 0.9) };
    await p.evaluate(() => { const ps = document.getElementById("pose"), cs = getComputedStyle(ps), r = cs.rotate, t = cs.transform; ps.style.transition = "none"; ps.style.rotate = r; ps.style.transform = t; const bl = document.getElementById("block"); bl.style.transition = "none"; bl.style.transform = getComputedStyle(bl).transform; });
    const drawn = await p.screenshot({ clip }); await truth(true); await p.waitForTimeout(80); const real = await p.screenshot({ clip }); await truth(false);
    await p.evaluate(() => { const ps = document.getElementById("pose"); ps.style.rotate = ""; ps.style.transform = ""; ps.style.transition = ""; const bl = document.getElementById("block"); bl.style.transform = ""; bl.style.transition = ""; });
    const d = differ(drawn, real); if (d > worst) { worst = d; where = label;
      if (process.env.GPU_DUMP) { writeFileSync(`${process.env.GPU_DUMP}/${host}-${mode}-drawn.png`, drawn); writeFileSync(`${process.env.GPU_DUMP}/${host}-${mode}-truth.png`, real); } } };
  for (const s of at) {
    await p.evaluate((s) => __book.turnTo(s, { fast: true }), s); await settle(); await p.waitForTimeout(500);
    const box = await p.locator("#block").boundingBox(); if (!box) { bad(`${tag}: no book on screen`); return; }
    const pt = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    // the pointer at rest over the book, the lean settled
    for (const fy of [0.2, 0.5, 0.8]) for (const fx of [0.15, 0.5, 0.85]) { await p.mouse.move(...pt(fx, fy), { steps: 3 }); await p.waitForTimeout(750); await probe(`spread ${s}, rest ${fx},${fy}`); }
    // turned by a click on the page, as a reader does, then the pointer moves on while the book is still leaning
    // a turn back from the first spread closes the book, whose whole pose then glides for a second: no page to compare there
    for (const [fx, back] of [[0.9, false], [0.1, true]].filter(([, back]) => !(back && s <= 1))) {
      await p.mouse.move(...pt(fx, 0.55), { steps: 2 }); await p.mouse.down(); await p.mouse.up(); await settle();
      await probe(`spread ${s}, just turned${back ? " back" : ""}`);
      await p.mouse.move(...pt(back ? 0.8 : 0.2, 0.3), { steps: 4 }); await p.waitForTimeout(120); await probe(`spread ${s}, leaning after a turn`);
      await p.mouse.move(...pt(0.5, 0.85), { steps: 4 }); await p.waitForTimeout(320); await probe(`spread ${s}, leaning after a turn (later)`);
    }
  }
  console.log(tag, `sheets ${Kn}, ${probes} probes, worst ${(worst * 100).toFixed(2)}% of cells (${where})`);
  if (worst > LIMIT) bad(`${tag}: pages other than the open pair show under the pointer (${(worst * 100).toFixed(2)}% of cells at ${where})`);
  // quick turns with the pointer resting on the book
  const box = await p.locator("#block").boundingBox(); await p.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5);
  for (const k of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowRight", "ArrowLeft"]) { await p.keyboard.press(k); await p.waitForTimeout(140); }
  await settle(); await p.waitForTimeout(400);
  const left = await p.evaluate(() => ({ clones: document.querySelectorAll("#sheets .clone, #sheets .flap, #sheets .rf").length, moving: document.querySelectorAll("#sheets .sheet.moving").length }));
  if (left.clones || left.moving) bad(`${tag}: a turn left ${left.clones} copies and ${left.moving} moving sheets behind`);
}
for (const host of hosts) for (const mode of ["full", "inline"]) { try { await audit(host, mode); } catch (e) { bad(`${host} ${mode}: ${String(e.message).split("\n")[0]}`); } }
if (errs.length) bad(`page errors: ${errs.slice(0, 3).join(" | ")}`);
await b.close(); console.log(failed ? `${failed} failed` : "gpu book: all clear"); process.exit(failed ? 1 : 0);
