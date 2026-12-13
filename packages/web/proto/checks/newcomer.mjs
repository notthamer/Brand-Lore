// What someone new meets in their first minutes, free and with no archive or model call: the app starts when its usual port is taken and
// says where it went, says so plainly when the port they chose is taken or impossible, still refuses other websites on the port it moved
// to, notices a key added to .env while it runs, and the commands shown for a site not on the shelf make a whole book, in order.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stagesFor } from "../runner/stages.mjs";
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url)), WEB = join(ROOT, "packages/web/proto"), T = fs.mkdtempSync(join(os.tmpdir(), "bl-new-"));
let failed = 0, n = 0; const ok = (name, yes, why = "") => { n++; if (!yes) { failed++; console.log("FAIL", name, why); } else console.log("ok  ", name); };
const open = [];

function start(env = {}, script = join(WEB, "serve.mjs"), cwd = ROOT) {
  const e = { ...process.env, BL_DATA: T, BL_CLI: join(WEB, "checks/fake-cli.mjs"), ...env }; for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  const p = spawn(process.execPath, [script], { cwd, env: e, stdio: ["ignore", "pipe", "pipe"] }); open.push(p);
  let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  const gone = new Promise((r) => p.once("exit", (code) => r(code)));
  const up = (async () => { for (let i = 0; i < 100; i++) { const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(out); if (m) return +m[1]; if (p.exitCode !== null) return null; await new Promise((r) => setTimeout(r, 80)); } return null; })();
  return { up, gone, out: () => out, stop: async () => { if (p.exitCode === null) p.kill("SIGTERM"); await gone; } };
}
const hold = (port) => new Promise((r) => { const s = net.createServer(); s.once("error", () => r(null)); s.listen(port, "127.0.0.1", () => r(s)); });
const ask = (port, path, headers = {}) => new Promise((r, j) => http.get({ host: "127.0.0.1", port, path, headers }, (x) => { let b = ""; x.on("data", (d) => (b += d)); x.on("end", () => r({ status: x.statusCode, body: b })); }).on("error", j));

try {
  // ---------- the port ----------
  const usual = await hold(4173); // null when something on this machine already has it: taken either way
  { const s = start({ PORT: undefined }), port = await s.up;
    ok("4173 taken: it starts on another port", port > 4173 && port <= 4193, s.out()); ok("4173 taken: it says it moved", s.out().includes(`Port 4173 is already in use, so Brand Lore moved to ${port}.`), s.out());
    if (port) { ok("the page opens there", (await ask(port, "/")).status === 200); ok("the API answers its own page there", (await ask(port, "/api/status")).status === 200);
      ok("a foreign name is refused there", (await ask(port, "/api/status", { host: `evil.example:${port}` })).status === 403); ok("the old port's name is refused there", (await ask(port, "/api/status", { host: "127.0.0.1:4173" })).status === 403);
      ok("another website is refused there", (await ask(port, "/api/status", { "sec-fetch-site": "cross-site" })).status === 403); }
    await s.stop(); }
  if (usual) usual.close();
  { const s0 = await hold(0), port = s0.address().port, s = start({ PORT: String(port) }), code = await s.gone;
    ok("a chosen port that is taken: it stops", code === 1, `exit ${code}`); ok("and says what to type", s.out().includes(`PORT=${port + 1} npm run brandlore`), s.out()); ok("with no wall of code", !/\n\s+at |node:net|throw er/.test(s.out()), s.out()); s0.close(); }
  for (const bad of ["99999", "abc"]) { const s = start({ PORT: bad }), code = await Promise.race([s.gone, new Promise((r) => setTimeout(() => r("still running"), 5000))]);
    ok(`PORT=${bad}: it stops and explains`, code === 1 && /Pick a number/.test(s.out()) && !/\n\s+at /.test(s.out()), `${code} ${s.out()}`); await s.stop(); }

  // ---------- the key: a copy of the app with its own .env, and a stand-in for Anthropic that accepts one key ----------
  { const C = join(T, "copy"), W2 = join(C, "packages/web/proto"); fs.mkdirSync(W2, { recursive: true }); fs.copyFileSync(join(WEB, "serve.mjs"), join(W2, "serve.mjs")); fs.cpSync(join(WEB, "runner"), join(W2, "runner"), { recursive: true });
    const pre = join(C, "no-network.mjs"); fs.writeFileSync(pre, `globalThis.fetch = async (u, o) => { const good = o.headers["x-api-key"] === "made-up-good-key"; return { status: good ? 200 : 401, text: async () => "authentication_error invalid x-api-key" }; };\n`);
    fs.copyFileSync(join(ROOT, ".env.example"), join(C, ".env"));
    const src = join(T, "made-up"); for (const m of ["2021-01", "2022-01", "2023-01", "2024-01"]) { fs.mkdirSync(join(src, "snapshots", m), { recursive: true }); fs.writeFileSync(join(src, "snapshots", m, "hero.png"), ""); }
    fs.writeFileSync(join(src, "history.json"), "{}");
    const s0 = await hold(0), free = s0.address().port; await new Promise((r) => s0.close(r));
    const run = start({ PORT: String(free), ANTHROPIC_API_KEY: undefined, BL_CLI: undefined, BL_FAKE_SRC: src, NODE_OPTIONS: `--import=${new URL(`file://${pre}`).href}` }, join(W2, "serve.mjs"), C), port = await run.up;
    fs.mkdirSync(join(C, "packages/core/bin"), { recursive: true }); fs.writeFileSync(join(C, "packages/core/package.json"), `{"type":"module"}`); fs.copyFileSync(join(WEB, "checks/fake-cli.mjs"), join(C, "packages/core/bin/brandlore.js"));
    const go = async () => (await ask(port, "/api/quote?host=new.example")).body;
    const before = await go(); ok(".env.example as it comes: it asks for a key", /needs an API key/.test(before), before.slice(0, 300)); ok("and does not ask for a restart", !/restart/i.test(before));
    fs.writeFileSync(join(C, ".env"), "ANTHROPIC_API_KEY=made-up-bad-key\n"); const bad = await go(); ok("a wrong key is named at once", /did not accept the API key/.test(bad), bad.slice(0, 300)); ok("the key is never repeated back", !/made-up-bad-key/.test(bad + run.out()));
    fs.writeFileSync(join(C, ".env"), "ANTHROPIC_API_KEY=made-up-good-key\n"); const good = await go(); ok("a right key works at once, no restart", /"host":"new\.example"/.test(good) && !/API key|"error"/.test(good), good.slice(0, 300)); await run.stop(); }

  // ---------- the commands shown for a site that is not on the shelf (the published page: no runner) ----------
  { const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
    const srv = http.createServer((q, r) => { const p = new URL(q.url, "http://x").pathname; if (p === "/shelf.json") { r.writeHead(200, { "content-type": "application/json" }); return r.end("[]"); }
      const f = join(WEB, p === "/" ? "index.html" : decodeURIComponent(p)); if (p.startsWith("/api/") || !f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); r.end(fs.readFileSync(f)); });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const b = await chromium.launch(), p = await b.newPage();
    await p.goto(`http://127.0.0.1:${srv.address().port}/#find/new.example`); await p.waitForFunction(() => !document.getElementById("f-none").hidden, null, { timeout: 15000 });
    const text = await p.textContent("#f-cmd"), lines = text.split("\n").filter((l) => l && !l.startsWith("#")), cmds = lines.map((l) => (l === "npm run brandlore:build" ? "build" : (/^npx brandlore (\w+) https:\/\/new\.example(?: --read \S+)?$/.exec(l) || [])[1]));
    const want = ["plan", ...stagesFor({ host: "new.example", timeline: true, pages: ["pricing", "about"] }).map((s) => (s.build ? "build" : s.cli[0]))];
    ok("the commands match the app's own stages, in order", JSON.stringify(cmds) === JSON.stringify(want), `${cmds} / wanted ${want}`); ok("the story is written before the book is bound", cmds.includes("lore") && cmds.indexOf("lore") < cmds.indexOf("build"));
    await b.close(); srv.close(); }
} finally { for (const p of open) if (p.exitCode === null) p.kill("SIGKILL"); fs.rmSync(T, { recursive: true, force: true }); }
console.log(failed ? `newcomer: ${failed} of ${n} failed` : `newcomer: ${n} cases ok`); process.exit(failed ? 1 : 0);
