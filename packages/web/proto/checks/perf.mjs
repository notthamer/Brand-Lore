// The home page's weight, so it cannot quietly get heavy again (owner: "laptop still heating", "optimise for lighter"; DECISIONS 2026-12-06).
// Against the running prototype (npm run proto): what the home downloads on load, how many brand files it fetches (the shown brands only,
// never the whole shelf), and the work it does in use and then left alone (after 30 s untouched the wall and the hero hold still).
// Budgets are for a headless, software-drawn Chrome, which works harder than a laptop's GPU; a real browser sits well under them.
import { chromium } from "playwright";
const U = "http://127.0.0.1:4173/";
const BUDGET = { loadMB: 3.5, brandFiles: 3, inUseCpu: 85, idleCpu: 12, idleWallFps: 3 };
let failed = 0; const bad = (why) => { console.log("FAIL", why); failed++; };
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1440, height: 900 } }), errs = [];
p.on("pageerror", (e) => errs.push(e.message));
let brandFiles = 0, whole = 0;
p.on("request", (r) => { const u = new URL(r.url()); if (/^\/b\/[^/]+\.json$/.test(u.pathname)) brandFiles++; if (/^\/(data|brand)\.json$/.test(u.pathname)) whole++; });
await p.addInitScript(() => { window.__wall = 0; const cr = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (...a) { if (this.canvas.id === "g-wall") window.__wall++; return cr.apply(this, a); }; });
const cdp = await p.context().newCDPSession(p); await cdp.send("Performance.enable");
const busy = async () => (await cdp.send("Performance.getMetrics")).metrics.find((x) => x.name === "TaskDuration").value;
await p.goto(U); await p.waitForTimeout(5000);
const mb = (await p.evaluate(() => [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")].reduce((a, e) => a + (e.transferSize || e.encodedBodySize || 0), 0))) / 1e6;
console.log("load", mb.toFixed(2), "MB, brand files", brandFiles, ", whole-shelf files", whole);
if (mb > BUDGET.loadMB) bad(`the home downloads ${mb.toFixed(2)} MB (budget ${BUDGET.loadMB})`);
if (brandFiles > BUDGET.brandFiles) bad(`the home fetched ${brandFiles} brand files (the shown brands only, at most ${BUDGET.brandFiles})`);
if (whole) bad("the home fetched data.json or brand.json, the whole shelf's data");
async function phase(secs, move) { const t0 = await busy(), w0 = await p.evaluate(() => window.__wall), end = Date.now() + secs * 1000;
  while (Date.now() < end) { if (move) await p.mouse.move(300 + Math.random() * 800, 200 + Math.random() * 300, { steps: 4 }); await p.waitForTimeout(move ? 400 : 1000); }
  return { cpu: (100 * ((await busy()) - t0)) / secs, fps: ((await p.evaluate(() => window.__wall)) - w0) / secs }; }
const use = await phase(10, true); await p.mouse.move(1400, 880);
await phase(32, false); const idle = await phase(12, false);
console.log("in use: CPU", use.cpu.toFixed(0) + "%", "| left alone after 30 s: CPU", idle.cpu.toFixed(0) + "%, wall repaints", idle.fps.toFixed(1) + "/s");
if (use.cpu > BUDGET.inUseCpu) bad(`in use the home keeps the main thread ${use.cpu.toFixed(0)}% busy (budget ${BUDGET.inUseCpu}%)`);
if (idle.cpu > BUDGET.idleCpu) bad(`left alone the home stays ${idle.cpu.toFixed(0)}% busy (budget ${BUDGET.idleCpu}%)`);
if (idle.fps > BUDGET.idleWallFps) bad(`left alone the wall still repaints ${idle.fps.toFixed(1)} times a second (budget ${BUDGET.idleWallFps})`);
console.log("errors", errs); if (errs.length) bad("page errors");
await b.close(); if (failed) { console.log(failed, "failed"); process.exit(1); } console.log("perf ok");
