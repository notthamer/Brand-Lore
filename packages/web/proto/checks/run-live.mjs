// Press go on a site not on the shelf, end to end, against the local runner with the stand-in CLI (fake-cli.mjs, fake-build.sh) and a
// throwaway data folder: the quote fills (homepages, time, cost) and recounts when the window or the step changes; Bind it starts a run;
// the live screen fills the strip with every homepage read, weaves the cover, counts the dollars, splits the strip into eras and ends
// bound; the pill follows the run home; Stop and Carry on work; a phone has room for all of it. Its own server on port 4174.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url)), PORT = 4174, U = `http://127.0.0.1:${PORT}/`, SRC = join(ROOT, "data/notion.com");
let failed = 0; const bad = (why) => { console.log("FAIL", why); failed++; };
const T = fs.mkdtempSync(join(os.tmpdir(), "bl-run-"));
const srv = spawn(process.execPath, [join(ROOT, "packages/web/proto/serve.mjs")], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, PORT: String(PORT), BL_DATA: T, BL_CLI: join(ROOT, "packages/web/proto/checks/fake-cli.mjs"), BL_BUILD: join(ROOT, "packages/web/proto/checks/fake-build.sh"), BL_FAKE_SRC: SRC, BL_FAKE_MS: "120" } });
const done = async (code) => { srv.kill("SIGTERM"); fs.rmSync(T, { recursive: true, force: true }); process.exit(code); };
for (let i = 0; i < 40; i++) { try { await fetch(U); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
const b = await chromium.launch();
try {
  for (const [w, hh, tag] of [[1440, 900, "d"], [390, 844, "m"]]) {
    const p = await b.newPage({ viewport: { width: w, height: hh } }), errs = []; p.on("pageerror", (e) => errs.push(e.message));
    const host = `fake${tag}.example`;
    // the quote
    await p.goto(`${U}#find/${host}`); await p.waitForFunction(() => !document.getElementById("f-quote").hidden, null, { timeout: 20000 });
    const q0 = await p.evaluate(() => ({ n: document.getElementById("q-n").textContent, t: document.getElementById("q-time").textContent, usd: document.getElementById("q-usd").textContent, parts: document.querySelectorAll("#q-parts > div").length, go: document.getElementById("q-go").textContent, lab: document.querySelector("#f-plq .lab").textContent }));
    await p.locator("#q-opts button", { hasText: "Year" }).click(); const q1 = await p.locator("#q-n").textContent();
    await p.locator("#q-opts button", { hasText: "Quarter" }).click();
    const tr = await p.locator("#q-track").boundingBox(); await p.mouse.move(tr.x + 2, tr.y + tr.height / 2); await p.mouse.down(); await p.mouse.move(tr.x + tr.width * 0.5, tr.y + tr.height / 2, { steps: 4 }); await p.mouse.up();
    const q2 = await p.locator("#q-n").textContent(); const range = await p.locator("#q-range").textContent();
    await p.locator("#q-h0").focus(); for (let i = 0; i < 300; i++) await p.keyboard.press("ArrowLeft"); const q3 = await p.locator("#q-n").textContent();
    await p.locator("#q-tl").check(); const withStory = await p.locator("#q-usd").textContent(); await p.locator("#q-tl").uncheck();
    const wideQ = await p.evaluate(() => document.documentElement.scrollWidth);
    console.log(tag, "quote", JSON.stringify(q0), "| year", q1, "| dragged", q2, range, "| back", q3, "| with the story", withStory, "| width", wideQ);
    if (!/homepage/.test(q0.n) || !/min|minute/.test(q0.t) || !/\$/.test(q0.usd) || q0.parts < 4 || !/Bind it/.test(q0.go) || !/Not on the shelf/.test(q0.lab)) bad(`${tag} the quote is incomplete`);
    if (parseInt(q1) >= parseInt(q0.n) && parseInt(q0.n) > 3) bad(`${tag} reading once a year does not read fewer homepages`);
    if (parseInt(q2) >= parseInt(q3)) bad(`${tag} a narrower window does not read fewer homepages`); if (wideQ > w + 1) bad(`${tag} the quote overflows`);
    // bind it, and watch
    await p.locator("#q-go").click(); await p.waitForFunction(() => location.hash.endsWith("/live"), null, { timeout: 8000 });
    await p.waitForFunction(() => document.querySelectorAll("#lv-strip .lv-th").length >= 4, null, { timeout: 15000 });
    const mid = await p.evaluate(() => ({ th: document.querySelectorAll("#lv-strip .lv-th").length, year: document.getElementById("lv-year").textContent, rail: document.querySelectorAll("#d-rail > div").length, now: !!document.querySelector("#d-rail > div.now"), clock: document.getElementById("d-clock").textContent }));
    if (tag === "d") { const t = p.locator("#lv-strip .lv-th").first(); await t.hover(); await p.waitForTimeout(300); }
    const peek = await p.evaluate(() => document.getElementById("lv-peek").classList.contains("on"));
    await p.waitForFunction(() => !document.getElementById("lv-end").hidden, null, { timeout: 60000 });
    const end = await p.evaluate(() => ({ th: document.querySelectorAll("#lv-strip .lv-th").length, looks: document.querySelectorAll("#lv-strip .lk").length, eras: document.getElementById("d-eras").textContent, split: document.querySelectorAll("#lv-strip .lv-th.era").length,
      spent: document.getElementById("d-spent").textContent, msg: document.getElementById("lv-msg").textContent, life: document.querySelectorAll("#d-code .st").length, found: document.querySelectorAll("#d-found li").length, wide: document.documentElement.scrollWidth }));
    console.log(tag, "live", JSON.stringify(mid), "peek", peek, "| end", JSON.stringify(end));
    if (!mid.year || mid.rail !== 7 || !mid.now) bad(`${tag} the live screen does not show the year and the stages`); if (tag === "d" && !peek) bad(`${tag} scrubbing the strip does not show the homepage`);
    if (end.th < 8 || end.looks < 8 || +end.eras < 2 || end.split < 1 || end.life !== +end.eras || end.found !== +end.eras) bad(`${tag} the run did not fill the strip, the looks and the eras`);
    if (!/\$0\.[1-9]/.test(end.spent) || !/Bound in/.test(end.msg)) bad(`${tag} the bound run does not say what it spent`); if (end.wide > w + 1) bad(`${tag} the live screen overflows`);
    // stop, and carry on (the next stand-in run is slower, so the stop lands mid-read)
    if (tag === "d") {
      await p.goto(`${U}#find/stop.example`); await p.waitForFunction(() => !document.getElementById("f-quote").hidden, null, { timeout: 20000 }); await p.locator("#q-go").click();
      await p.waitForFunction(() => document.querySelectorAll("#lv-strip .lv-th").length >= 2, null, { timeout: 15000 }); await p.locator("#d-stop").click();
      await p.waitForFunction(() => !document.getElementById("lv-end").hidden, null, { timeout: 15000 });
      const st = await p.evaluate(() => ({ msg: document.getElementById("lv-msg").textContent, again: document.getElementById("lv-again").textContent }));
      // the pill follows a run home
      await p.locator("#lv-again").click(); await p.waitForFunction(() => document.querySelectorAll("#lv-strip .lv-th").length >= 1, null, { timeout: 15000 }); await p.locator("#d-bg").click(); await p.waitForTimeout(600);
      const pill = await p.evaluate(() => ({ shown: !document.getElementById("run-pill").hidden, t: document.getElementById("run-pill-t").textContent, title: document.title }));
      console.log(tag, "stop", JSON.stringify(st), "| pill", JSON.stringify(pill));
      if (!/Stopped/.test(st.msg) || st.again !== "Carry on") bad(`${tag} stop does not offer to carry on`); // the stand-in binds in seconds, so the pill may already say it is bound; running, the tab title carries the count too
      if (!pill.shown || !/stop\.example/.test(pill.t) || (!/is bound/.test(pill.t) && !/stop\.example/.test(pill.title))) bad(`${tag} the pill does not follow the run`);
      await fetch(`${U}api/run/stop.example/stop`, { method: "POST" }); await p.waitForTimeout(800);
    }
    console.log(tag, "errors", errs); if (errs.length) bad(`${tag} page errors`); await p.close();
  }
  // carrying on resumes at the stage that stopped: a run stopped while extracting keeps its archive reading and does not read again
  { const H = "resume.example", post = (body) => fetch(`${U}api/run`, { method: "POST", headers: { "content-type": "application/json", origin: U.replace(/\/$/, "") }, body: JSON.stringify(body) });
    const view = async () => { const r = await fetch(`${U}api/status`).then((x) => x.json()); return r.job && r.job.host === H ? r.job : null; };
    const win = { host: H, step: "quarterly", from: "2019-01", to: "2020-12", timeline: false };
    let r = await post(win); if (!r.ok) bad(`resume: the first run did not start (${r.status})`);
    let v = null; for (let i = 0; i < 200; i++) { v = await view(); if (!v || (v.stages[1] && v.stages[1].state === "run")) break; await new Promise((z) => setTimeout(z, 100)); }
    await fetch(`${U}api/run/${H}/stop`, { method: "POST" }); for (let i = 0; i < 100 && (await view()); i++) await new Promise((z) => setTimeout(z, 100));
    r = await post({ ...win, resume: true }); const j = r.ok ? await r.json() : null;
    console.log("resume", JSON.stringify(j && { at: j.at, stages: j.stages.map((s) => `${s.key}:${s.state}`).join(" "), log: j.log }));
    if (!j || j.stages[0].state !== "done" || j.at < 1 || !j.log.some((l) => /carrying on from/.test(l))) bad("carrying on started over instead of resuming at the stage that stopped");
    await fetch(`${U}api/run/${H}/stop`, { method: "POST" }); await new Promise((z) => setTimeout(z, 800)); }
} catch (e) { bad(String(e && e.message || e).split("\n")[0]); }
await b.close(); if (failed) { console.log(failed, "failed"); await done(1); } console.log("run-live ok"); await done(0);
