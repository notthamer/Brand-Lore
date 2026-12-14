// Publish, from the Share window to a link a stranger can open, against a stand-in for Vercel (fake-vercel.mjs): offline, free, on a
// throwaway copy with one of this machine's books. Brand Lore must start, read and share files with no Vercel at all; signed out or not
// installed it shows the command; it never publishes over a project it did not make, and only ever sends the one book asked for.
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { projectName } from "../runner/publish.mjs";
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url)), WEB = join(ROOT, "packages/web/proto"), T = fs.mkdtempSync(join(os.tmpdir(), "bl-pub-"));
let failed = 0, n = 0; const ok = (name, yes, why = "") => { n++; if (!yes) failed++; console.log(yes ? "ok  " : "FAIL", name, yes ? "" : String(why).slice(0, 400)); };
const open = [], put = (f, v) => { fs.mkdirSync(join(f, ".."), { recursive: true }); fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)); }, has = (...p) => fs.existsSync(join(...p)), text = (...p) => fs.readFileSync(join(...p), "utf8");
const root = join(T, "app"), web = join(root, "packages/web/proto"), data = join(T, "data"), V = join(T, "vercel"), proj = (x) => join(V, "projects", x);
async function start(env = {}) {
  const s = net.createServer(); await new Promise((r) => s.listen(0, "127.0.0.1", r)); const port = s.address().port; await new Promise((r) => s.close(r)); const U = `http://127.0.0.1:${port}`;
  const p = spawn(process.execPath, [join(web, "serve.mjs")], { cwd: root, stdio: "ignore", env: { ...process.env, PORT: String(port), BL_DATA: data, BL_CLI: join(WEB, "checks/fake-cli.mjs"), BL_VERCEL: join(WEB, "checks/fake-vercel.mjs"), BL_FAKE_VERCEL: V, ANTHROPIC_API_KEY: "made-up-key", BL_TRASH: join(T, "trash"), BL_FILM_FPS: "2", NODE_OPTIONS: `--import=${new URL(`file://${join(T, "net.mjs")}`).href}`, ...env } }); open.push(p);
  for (let i = 0; i < 60; i++) { try { await fetch(`${U}/api/status`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const get = async (h, q = "") => (await fetch(`${U}/api/publish?host=${h}${q}`)).json(), post = async (h, o = U, path = "publish") => { const r = await fetch(`${U}/api/${path}`, { method: "POST", headers: { "content-type": "application/json", origin: o }, body: JSON.stringify({ host: h }) }); return { status: r.status, ...(await r.json()) }; };
  const end = async (h) => { for (let i = 0; i < 150; i++) { const s = await get(h); if (s.going && s.going.state !== "going") return s; await new Promise((r) => setTimeout(r, 400)); } return get(h); };
  return { U, get, post, end, stop: () => new Promise((r) => { p.once("exit", r); p.kill("SIGTERM"); }) };
}
try {
  ok("project names are safe for Vercel", ["my-brand.com", "a--b.co.uk", "xn--mnchen-3ya.de", `${"x".repeat(200)}.com`].every((h) => /^[a-z0-9](?!.*---)[a-z0-9-]{0,98}[a-z0-9]$/.test(projectName(h))) && projectName("my-brand.com") === "brandlore-my-brand-com");
  const shelf = has(WEB, "shelf.json") ? JSON.parse(text(WEB, "shelf.json")).filter((r) => !r.example && !r.binding && has(WEB, "b", `${r.host}.json`)).slice(0, 2) : [];
  if (shelf.length < 2) console.log("skip the rest: this machine has fewer than two books");
  else {
    const [A, B] = shelf, name = projectName(A.host), taken = proj(name), mine = `${name}-2`, link = `https://${mine}.vercel.app/books/${A.host}/`; fs.mkdirSync(web, { recursive: true }); fs.symlinkSync(join(ROOT, "node_modules"), join(root, "node_modules")); fs.mkdirSync(join(V, "projects"), { recursive: true });
    for (const f of fs.readdirSync(WEB).filter((x) => /\.(js|mjs|html)$/.test(x))) fs.copyFileSync(join(WEB, f), join(web, f)); for (const d of ["runner", "assets", "vendor", "build"]) fs.cpSync(join(WEB, d), join(web, d), { recursive: true });
    put(join(web, "shelf.json"), shelf); put(join(web, "hero.json"), text(WEB, "hero.json")); for (const r of shelf) { put(join(web, "b", `${r.host}.json`), text(WEB, "b", `${r.host}.json`)); fs.cpSync(join(WEB, "img", r.host), join(web, "img", r.host), { recursive: true }); put(join(data, r.host, "lore.json"), "{}"); }
    // the internet, as far as the server can tell: the public address opens for anyone, the one with the account's name asks to sign in
    put(join(T, "net.mjs"), `import fs from "node:fs"; const real = globalThis.fetch; globalThis.fetch = async (u, o) => { const m = /^https:\\/\\/([a-z0-9-]+)\\.vercel\\.app\\/(.*)$/.exec(String(u)); if (!m) return real(u, o); const f = ${JSON.stringify(join(V, "projects"))} + "/" + m[1] + "/" + m[2] + "index.html"; const yes = !process.env.BL_FAKE_WALL && !m[1].endsWith("-made-up-user") && fs.existsSync(f); return { ok: yes, status: yes ? 200 : 401, text: async () => (yes ? fs.readFileSync(f, "utf8") : "sign in") }; };\n`);
    const b = await chromium.launch(), page = async (U) => { const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message)); await p.goto(`${U}/#vol/${A.host}`); await p.waitForSelector("#v-share"); await p.waitForTimeout(700); return p; };
    const share = async (p) => { await p.click("#v-share"); await p.waitForFunction(() => document.getElementById("share").open && !document.getElementById("sh-pub").hidden, null, { timeout: 15000 }); }, side = (p) => p.locator("#share .sh-side").innerText(), note = (p, re) => p.waitForFunction((s) => new RegExp(s).test(document.getElementById("sh-note").textContent), re, { timeout: 90000 });

    // ---------- no Vercel on this computer ----------
    { const s = await start({ BL_VERCEL: "missing" }), p = await page(s.U); ok("no Vercel: Brand Lore starts and shows its books", (await p.locator("#v-title").textContent()).length > 0);
      await share(p); ok("no Vercel: the video and the card are still there", await p.isEnabled("#sh-reel") && await p.isEnabled("#sh-card")); await p.click("#sh-pub"); await p.waitForSelector("#sh-cmd:not([hidden])"); ok("no Vercel: it gives the command to install and sign in", (await p.textContent("#sh-cmd-t")) === "npm install -g vercel && vercel login"); await p.close(); await s.stop(); }
    // ---------- installed, signed out; then signed in, and the whole way to a link ----------
    { const s = await start(), p = await page(s.U); ok("nothing asks Vercel until Publish is pressed", !has(V, "log")); await share(p); ok("opening Share does not ask it either", !has(V, "log")); ok("Share offers no local link", !/127\.0\.0\.1|localhost/.test(await side(p)) && !(await p.isVisible("#sh-copy")), await side(p));
      await p.click("#sh-pub"); await p.waitForSelector("#sh-cmd:not([hidden])"); ok("signed out: signing in is the one main thing", (await p.textContent("#sh-cmd-h")) === "Sign in to Vercel" && (await p.textContent("#sh-cmd-t")) === "vercel login" && !(await p.isVisible("#sh-pub")) && (await p.locator("#share .sh-acts .main:visible").count()) === 1);
      await p.context().grantPermissions(["clipboard-read", "clipboard-write"]); await p.click("#sh-cmd-c"); ok("the clipboard gets the command alone", (await p.evaluate(() => navigator.clipboard.readText())) === "vercel login" && (await p.textContent("#sh-cmd-l")) === "Copied"); await p.click("#sh-cmd-k"); await p.waitForFunction(() => /Not signed in yet/.test(document.getElementById("sh-cmd-e").textContent)); ok("pressed too early: it says so and stays", await p.isVisible("#sh-cmd-c")); if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}-signin.png` });
      ok("signed out: the server sends nothing", (await s.post(A.host)).status === 409 && !fs.readdirSync(join(V, "projects")).length);
      put(join(V, "signed-in"), "x"); put(join(taken, "theirs.txt"), "someone's own project"); await note(p, "Anyone with the link"); ok("signed in: it notices with nothing pressed, and sends nothing yet", !/^deploy/m.test(text(V, "log"))); ok("signed in: it says who will see it and whose account, and waits", /made-up-user/.test(await side(p)) && !(await p.isVisible("#sh-cmd")) && fs.readdirSync(join(V, "projects")).length === 1); if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}-confirm.png` });
      await p.click("#sh-pub"); await note(p, "You can close this window"); ok("one at a time", (await s.post(B.host)).status === 409); ok("no deleting while it goes", (await s.post(A.host, s.U, "delete")).status === 409); await note(p, "It is online"); if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}-online.png` });
      ok("it ends on a link anyone can open", (await side(p)).includes(link.slice(8, -1)) && await p.isVisible("#sh-copy"), await side(p)); ok("the server keeps the link", (await s.get(A.host)).url === link, JSON.stringify(await s.get(A.host)));
      ok("a project of that name that was not ours is untouched", fs.readdirSync(taken).join() === "theirs.txt"); const sent = proj(mine), page1 = text(sent, "books", A.host, "index.html"); ok("the share card's address is written in full", page1.includes(`content="${link}card.png"`) && has(sent, "books", A.host, "card.png"));
      // the film a chat plays (iMessage): beside the card, named in full, drawn once however many times the book is packed
      const FF = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0, mark = has(data, A.host, "film.json") ? text(data, A.host, "film.json") : "";
      if (!FF) console.log("skip the film cases: this computer has no ffmpeg");
      else { const f = has(sent, "books", A.host, "film.mp4") ? fs.readFileSync(join(sent, "books", A.host, "film.mp4")) : Buffer.alloc(0);
        ok("the book's film is sent beside its card, an MP4 of a sane size", f.length > 2000 && f.length < 5e6 && f.subarray(4, 8).toString() === "ftyp", f.length);
        ok("the share page names the film in full, for this book", page1.includes(`property="og:video" content="${link}film.mp4?v=`) && page1.includes('property="og:video:type" content="video/mp4"') && page1.includes(`content="${link}card.png"`), page1.slice(0, 1500));
        ok("the film is kept with the book, and the server says the link has one", !!mark && has(data, A.host, "film.mp4") && (await s.get(A.host)).film === true); }
      const others = JSON.parse(text(WEB, "shelf.json")).map((r) => r.host).filter((h) => h !== A.host), told = fs.readdirSync(sent, { recursive: true }).filter((f) => /\.json$/.test(f)).filter((f) => others.some((h) => text(sent, f).includes(`"${h}"`))); ok("nothing sent names the other brands on this computer", !told.length, told.join());
      ok("only this book was sent", fs.readdirSync(join(sent, "b")).join() === `${A.host}.json` && fs.readdirSync(join(sent, "img")).join() === A.host && !text(sent, "shelf.json").includes(B.host)); ok("no server, no key", !has(sent, "serve.mjs") && !has(sent, "runner") && !has(sent, ".env") && !/KEY-LEAKED/.test(text(V, "log")));
      const before = fs.readdirSync(join(V, "projects")).length, logs = text(V, "log").split("\n").filter((l) => /^deploy/.test(l)).length; await s.post(A.host); await s.end(A.host); ok("publishing again updates the same link, in one go", (await s.get(A.host)).url === link && fs.readdirSync(join(V, "projects")).length === before && text(V, "log").split("\n").filter((l) => /^deploy/.test(l)).length === logs + 1);
      if (FF) ok("publishing again does not draw the film again", text(data, A.host, "film.json") === mark && has(sent, "books", A.host, "film.mp4"));
      fs.rmSync(sent, { recursive: true }); await s.post(A.host); const again = await s.end(A.host); ok("taken down at Vercel: it can be published afresh", again.going.state === "done" && !!again.url, JSON.stringify(again));
      ok("another website cannot publish", (await s.post(A.host, "https://evil.example")).status === 403); ok("a book that is not here: says so", (await s.post("never.example")).status === 404);
      await p.reload(); await p.waitForSelector("#v-del"); await p.click("#v-del"); await p.waitForFunction(() => /stays online/.test(document.getElementById("del-say").textContent), null, { timeout: 5000 }).catch(() => {}); ok("deleting a published book says the link stays online", /stays online/.test(await p.textContent("#del-say"))); ok("no page errors", !p.errs.length, p.errs.join()); await p.close(); await s.stop(); }
    // ---------- what can go wrong ----------
    { const s = await start({ BL_FAKE_VERCEL_FAIL: "Too many requests - try again in 5 minutes" }); await s.post(B.host); const r = await s.end(B.host); ok("Vercel refuses: its reason is passed on and no link is claimed", r.going.state === "failed" && /Too many requests/.test(r.going.error) && !r.url, JSON.stringify(r)); await s.stop(); }
    { const s = await start({ BL_FAKE_WALL: "1" }); await s.post(B.host); const r = await s.end(B.host); ok("a link only its owner can open is not called online", r.going.state === "failed" && /Deployment Protection/.test(r.going.error) && !r.url, JSON.stringify(r)); await s.stop(); }
    // ---------- no ffmpeg on this computer: the book is published all the same, with its still card ----------
    { for (const f of ["film.mp4", "film.json"]) fs.rmSync(join(data, B.host, f), { force: true }); const s = await start({ BL_FFMPEG: "missing" }); await s.post(B.host); const r = await s.end(B.host), at = proj(projectName(B.host)), pg = has(at, "books", B.host, "index.html") ? text(at, "books", B.host, "index.html") : "";
      ok("no ffmpeg: the book is published all the same", r.going.state === "done" && !!r.url && r.film === false, JSON.stringify(r)); ok("no ffmpeg: its page names the still card and no film", pg.includes("card.png") && !pg.includes("og:video") && !has(at, "books", B.host, "film.mp4")); await s.stop(); }
    await b.close();
  }
} finally { for (const p of open) if (p.exitCode === null) p.kill("SIGKILL"); fs.rmSync(T, { recursive: true, force: true }); }
console.log(failed ? `publish: ${failed} of ${n} failed` : `publish: ${n} cases ok`); process.exit(failed ? 1 : 0);
