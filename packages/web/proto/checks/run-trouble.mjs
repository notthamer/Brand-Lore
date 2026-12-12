// Every way a quote or a run goes wrong says who is at fault and what to do, against the local runner with the stand-in CLI
// (fake-cli.mjs) set to fail one way at a time: Claude out of credit before a run (Bind is held), a site the archive never saw,
// the archive down while quoting, Claude busy while quoting (the quote still stands), Claude's credit running out mid-run (the run
// stops itself at once), and an archive that gives back no readable homepage. Its own server per case, on port 4176.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url)), PORT = 4176, U = `http://127.0.0.1:${PORT}/`, SRC = join(ROOT, "data/notion.com");
let failed = 0; const bad = (why) => { console.log("FAIL", why); failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function server(env) {
  const T = fs.mkdtempSync(join(os.tmpdir(), "bl-trouble-"));
  const srv = spawn(process.execPath, [join(ROOT, "packages/web/proto/serve.mjs")], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, PORT: String(PORT), BL_DATA: T, BL_CLI: join(ROOT, "packages/web/proto/checks/fake-cli.mjs"), BL_BUILD: join(ROOT, "packages/web/proto/checks/fake-build.sh"), BL_FAKE_SRC: SRC, BL_FAKE_MS: "60", ...env } });
  for (let i = 0; i < 40; i++) { try { await fetch(U); break; } catch { await sleep(150); } }
  return async () => { srv.kill("SIGTERM"); await new Promise((r) => srv.once("exit", r)); fs.rmSync(T, { recursive: true, force: true }); };
}
const quoteState = (p) => p.evaluate(() => { const $ = (id) => document.getElementById(id), vis = (id) => !!$(id) && !$(id).hidden && $(id).offsetParent !== null;
  return { lab: $("f-lab").textContent, sub: $("f-sub").textContent, warns: [...$("f-warns").children].map((x) => ({ cls: x.className, text: x.textContent })), quote: vis("f-quote"),
    go: $("q-go").disabled, goText: $("q-go").textContent, alt: vis("f-alt"), retry: vis("f-retry"), other: vis("f-other"), cmds: vis("f-none") }; });
// the quote has answered when its panel or the way out shows (the label starts as "On file", then "Quoting")
const settled = (p) => p.waitForFunction(() => !document.getElementById("f-quote").hidden || !document.getElementById("f-alt").hidden, null, { timeout: 20000 });

const b = await chromium.launch();
const cases = [
  ["Claude out of credit holds Bind", { BL_FAKE_CLAUDE: "claude_credit" }, async (p) => {
    await p.goto(`${U}#find/credit.example`); await settled(p); const s = await quoteState(p);
    if (!s.quote) bad("credit: the quote should still show the window and the price");
    if (!s.warns.some((w) => /stop/.test(w.cls) && /out of credit/.test(w.text) && /console\.anthropic\.com/.test(w.text))) bad(`credit: no red notice saying where to add credit ${JSON.stringify(s.warns)}`);
    if (!s.go || !/Fix this first/.test(s.goText)) bad(`credit: Bind should be held (${s.go}, ${s.goText})`);
    if (!s.alt || !s.other || !s.retry) bad("credit: Check again and Try another brand should show");
    const r = await fetch(`${U}api/run`, { method: "POST", headers: { "content-type": "application/json", origin: U.slice(0, -1) }, body: JSON.stringify({ host: "credit.example" }) });
    if (r.status !== 409 || (await r.json()).trouble?.kind !== "claude_credit") bad("credit: the server should refuse to start the run");
    await p.click("#f-other"); await sleep(700); if (!(await p.evaluate(() => location.hash === "#home" && document.activeElement && document.activeElement.id === "url"))) bad("credit: Try another brand should land in the address field");
    return s.warns[0] && s.warns[0].text; }],
  ["a site the archive never saw", { BL_FAKE_ARCHIVED: "0" }, async (p) => {
    await p.goto(`${U}#find/never.example`); await settled(p); const s = await quoteState(p);
    if (s.lab !== "Not in the archive" || !/no captures/.test(s.sub) || !/spelling/.test(s.sub)) bad(`never: ${s.lab} / ${s.sub}`);
    if (s.quote || s.cmds) bad("never: no quote and no commands"); if (!s.other || s.retry) bad("never: only Try another brand");
    return s.sub; }],
  ["the archive down while quoting", { BL_FAKE_PLAN_FAIL: "x plan failed: CDX 503: Service Unavailable" }, async (p) => {
    await p.goto(`${U}#find/down.example`); await settled(p); const s = await quoteState(p);
    if (s.lab !== "Could not quote" || !s.warns.some((w) => /Wayback Machine is not answering/.test(w.text))) bad(`down: ${s.lab} ${JSON.stringify(s.warns)}`);
    if (!s.retry || !s.other) bad("down: Check again and Try another brand");
    return s.warns[0] && s.warns[0].text; }],
  ["Claude busy while quoting: the quote stands", { BL_FAKE_IDENTITY_SKIP: '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}' }, async (p) => {
    await p.goto(`${U}#find/claudebusy.example`); await settled(p);
    await p.waitForFunction(() => document.getElementById("f-warns").children.length > 0, null, { timeout: 20000 }); const s = await quoteState(p);
    if (!s.quote || s.go) bad(`busy: the quote should stand and Bind work (${s.quote}, ${s.go})`);
    // one notice for the problem, though the web search and the archive reading both met it; either may answer first
    if (!s.warns.some((w) => /warn/.test(w.cls) && /Claude is busy/.test(w.text) && /first capture|reading of the archive will place the window/.test(w.text)) || s.warns.filter((w) => /Claude is busy/.test(w.text)).length !== 1) bad(`busy: amber notice ${JSON.stringify(s.warns)}`);
    return s.warns[0] && s.warns[0].text; }],
  ["Claude's credit runs out mid-run: the run stops itself", { BL_FAKE_CREDIT: "1", BL_FAKE_MS: "250" }, async (p) => {
    await p.goto(`${U}#find/midrun.example`); await settled(p); await p.click("#q-go");
    await p.waitForFunction(() => !document.getElementById("lv-end").hidden, null, { timeout: 60000 });
    const s = await p.evaluate(() => ({ warns: document.getElementById("lv-warns").textContent, msg: document.getElementById("lv-msg").textContent, other: !document.getElementById("lv-other").hidden, again: document.getElementById("lv-again").textContent }));
    const st = await (await fetch(`${U}api/status`)).json();
    if (!/out of credit/.test(s.warns) || !/kept/.test(s.msg) || !s.other || s.again !== "Carry on") bad(`midrun: ${JSON.stringify(s)}`);
    if (st.job) bad("midrun: the run should have ended");
    return s.warns; }],
  ["the archive gives back nothing", { BL_FAKE_GAPS: "1" }, async (p) => {
    await p.goto(`${U}#find/empty.example`); await settled(p); await p.click("#q-go");
    await p.waitForFunction(() => !document.getElementById("lv-end").hidden, null, { timeout: 60000 });
    const w = await p.locator("#lv-warns").textContent(); if (!/No homepage could be read/.test(w)) bad(`empty: ${w}`); return w; }],
];
try {
  for (const [name, env, fn] of cases) {
    const stop = await server(env), p = await b.newPage({ viewport: { width: 1440, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message));
    try { const said = await fn(p); console.log("ok", name, "|", String(said || "").replace(/\s+/g, " ").slice(0, 150)); } catch (e) { bad(`${name}: ${e.message.split("\n")[0]}`); }
    if (errs.length) bad(`${name}: page errors ${errs.join("; ")}`);
    await p.close(); await stop();
  }
} finally { await b.close(); }
console.log(failed ? `run-trouble: ${failed} failed` : "run-trouble ok"); process.exit(failed ? 1 : 0);
