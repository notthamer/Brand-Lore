// Deleting a book from this computer's shelf, on a throwaway copy of the page with a stand-in Trash: the server part with made-up books
// (runs anywhere), then the buttons in a browser with copies of two real books when this machine has them. Never touches the real shelf.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const WEB = fileURLToPath(new URL("../", import.meta.url)), T = fs.mkdtempSync(join(os.tmpdir(), "bl-del-"));
let failed = 0, n = 0; const ok = (name, yes, why = "") => { n++; if (!yes) { failed++; console.log("FAIL", name, why); } else console.log("ok  ", name); };
const open = [], put = (f, v) => { fs.mkdirSync(join(f, ".."), { recursive: true }); fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)); }, json = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (...p) => fs.existsSync(join(...p));

async function app(name, { trash = join(T, name, "trash"), env = {} } = {}) {
  const root = join(T, name, "app"), web = join(root, "packages/web/proto"), data = join(T, name, "data"), work = join(T, name, "work"); for (const d of [web, data, work]) fs.mkdirSync(d, { recursive: true });
  for (const f of fs.readdirSync(WEB).filter((x) => /\.(js|mjs|html)$/.test(x))) fs.copyFileSync(join(WEB, f), join(web, f));
  for (const d of ["runner", "assets", "vendor"]) fs.cpSync(join(WEB, d), join(web, d), { recursive: true });
  const start = async () => { const s = net.createServer(); await new Promise((r) => s.listen(0, "127.0.0.1", r)); const port = s.address().port; await new Promise((r) => s.close(r));
    const p = spawn(process.execPath, [join(web, "serve.mjs")], { cwd: root, stdio: "ignore", env: { ...process.env, PORT: String(port), BL_DATA: data, BL_WORK: work, BL_TRASH: trash, BL_CLI: join(WEB, "checks/fake-cli.mjs"), ...env } }); open.push(p);
    const U = `http://127.0.0.1:${port}`; for (let i = 0; i < 60; i++) { try { await fetch(`${U}/api/status`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const del = async (host, headers = {}) => { const r = await fetch(`${U}/api/delete`, { method: "POST", headers: { "content-type": "application/json", origin: U, ...headers }, body: JSON.stringify({ host }) }); return { status: r.status, ...(await r.json()) }; };
    return { U, del }; };
  return { web, data, work, trash, start };
}

try {
  // ---------- the server, with two made-up books and a run that never became a book ----------
  { const a = await app("made-up"), H = ["one.example", "two.example"]; fs.mkdirSync(a.trash);
    for (const h of H) { put(join(a.data, h, "lore.json"), "{}"); put(join(a.web, "b", `${h}.json`), { d: { perMonth: { "2020-01": 1, "2020-04": 1, "2021-01": 1 } } }); put(join(a.web, "img", h, "x.webp"), "x"); put(join(a.work, "atlas/full", h, "x"), "x"); put(join(a.work, "folio/img", h, "x"), "x"); }
    put(join(a.data, "half.example", "ingest.json"), "{}"); put(join(a.web, "shelf.json"), H.map((host) => ({ host }))); for (const f of ["data.json", "brand.json"]) put(join(a.web, f), Object.fromEntries(H.map((h) => [h, {}])));
    put(join(a.web, "hero.json"), { fossils: H.map((host) => ({ host })), windows: H.map((host) => ({ host })), gossip: H.map((host) => ({ host })), density: { 2020: 4, 2021: 2 } });
    const { del, U } = await a.start(), untouched = () => H.every((h) => has(a.data, h) && has(a.web, "b", `${h}.json`)) && json(join(a.web, "shelf.json")).length === 2;
    ok("another website cannot delete", (await del("one.example", { origin: "https://evil.example" })).status === 403 && untouched());
    ok("a plain form post cannot delete", (await del("one.example", { "content-type": "text/plain" })).status === 403 && untouched());
    for (const bad of ["..", "../data", "", "/", ".", "data"]) ok(`"${bad}" is refused`, (await del(bad)).status === 400 && untouched());
    ok("a book that is not here: says so", (await del("never.example")).status === 404 && untouched());
    put(join(a.data, ".lock"), { pid: process.pid, what: "ingest two.example" }); const held = await del("one.example"); ok("not while a run is going", held.status === 409 && /Stop it or let it finish/.test(held.error) && untouched(), JSON.stringify(held)); fs.rmSync(join(a.data, ".lock"));
    const r = await del("https://www.One.example/pricing"); ok("it deletes, however the address is written", r.status === 200 && r.host === "one.example", JSON.stringify(r));
    ok("what was read is in the Trash, whole", fs.readdirSync(a.trash).length === 1 && has(a.trash, fs.readdirSync(a.trash)[0], "lore.json"));
    ok("nothing of it is left", !has(a.data, "one.example") && !has(a.web, "b/one.example.json") && !has(a.web, "img/one.example") && !has(a.work, "atlas/full/one.example") && !has(a.work, "folio/img/one.example"));
    const hero = json(join(a.web, "hero.json")); ok("it is gone from every shared file", ["shelf.json", "hero.json", "data.json", "brand.json"].every((f) => !fs.readFileSync(join(a.web, f), "utf8").includes("one.example")));
    ok("the years are counted again", hero.density[2020] === 2 && hero.density[2021] === 1, JSON.stringify(hero.density));
    ok("the other book is whole", has(a.data, "two.example/lore.json") && has(a.web, "b/two.example.json") && has(a.web, "img/two.example/x.webp") && json(join(a.web, "shelf.json"))[0].host === "two.example" && !!json(join(a.web, "data.json"))["two.example"]);
    ok("deleting it twice is harmless", (await del("one.example")).status === 404);
    ok("a run that never became a book can go too", (await del("half.example")).status === 200 && !has(a.data, "half.example"));
    const two = await Promise.all([del("two.example"), del("two.example")]); ok("a double press deletes once", two.filter((x) => x.status === 200).length === 1, JSON.stringify(two)); ok("the last book leaves an empty shelf", json(join(a.web, "shelf.json")).length === 0 && (await fetch(U)).status === 200); }
  { const a = await app("no-trash", { trash: join(T, "nowhere", "at", "all") }); put(join(a.data, "one.example", "lore.json"), "{}"); put(join(a.web, "shelf.json"), [{ host: "one.example" }]); put(join(a.web, "b/one.example.json"), "{}");
    const { del } = await a.start(), r = await del("one.example"); ok("the Trash fails: nothing is deleted, and it says so", r.status === 500 && /nothing was deleted/.test(r.error) && has(a.data, "one.example/lore.json") && has(a.web, "b/one.example.json") && json(join(a.web, "shelf.json")).length === 1, JSON.stringify(r)); }

  // ---------- the buttons, with copies of two real books ----------
  const shelf = has(WEB, "shelf.json") ? json(join(WEB, "shelf.json")).filter((r) => !r.example && !r.binding && has(WEB, "b", `${r.host}.json`)).slice(0, 2) : [];
  if (shelf.length < 2) console.log("skip the buttons: this machine has fewer than two books");
  else { const a = await app("real"), [A, B] = shelf; fs.mkdirSync(a.trash); put(join(a.web, "shelf.json"), shelf); put(join(a.web, "hero.json"), json(join(WEB, "hero.json")));
    for (const r of shelf) { fs.mkdirSync(join(a.web, "b"), { recursive: true }); fs.copyFileSync(join(WEB, "b", `${r.host}.json`), join(a.web, "b", `${r.host}.json`)); fs.cpSync(join(WEB, "img", r.host), join(a.web, "img", r.host), { recursive: true }); put(join(a.data, r.host, "lore.json"), "{}"); }
    const { U } = await a.start(), b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 860 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(`${U}/#home`); const row = `#runs button[aria-label="Delete ${A.brand}"]`; await p.waitForSelector(row); ok("each run has a Delete button", (await p.locator('#runs button[aria-label^="Delete "]').count()) === 2);
    await p.locator(row).click(); ok("it asks first, naming the book", (await p.textContent("#del-t")) === `Delete ${A.brand}?` && /Trash/.test(await p.textContent("#del-say")) && /costs money/.test(await p.textContent("#del-say")));
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    ok("keeping it is the first answer", await p.evaluate(() => document.activeElement.id === "del-no")); await p.keyboard.press("Enter"); ok("Keep it closes and changes nothing", !(await p.evaluate(() => document.getElementById("del").open)) && has(a.data, A.host));
    await p.locator(row).click(); await p.keyboard.press("Escape"); ok("Escape changes nothing", has(a.data, A.host));
    put(join(a.data, ".lock"), { pid: process.pid, what: "ingest other.example" }); await p.locator(row).click(); await p.click("#del-yes"); await p.waitForFunction(() => document.getElementById("del-err").textContent); ok("a refusal is shown in the dialog", /Stop it or let it finish/.test(await p.textContent("#del-err")) && has(a.data, A.host)); fs.rmSync(join(a.data, ".lock"));
    await Promise.all([p.waitForEvent("load"), p.click("#del-yes")]); await p.waitForSelector(".toast"); ok("it says what happened", (await p.textContent(".toast")).includes(`${A.brand} was deleted. It is in the Trash.`));
    ok("the shelf and the runs show one book", (await p.locator("#shelf-row button.pb").count()) === 1 && (await p.locator("#runs li").count()) === 1 && !has(a.data, A.host));
    await p.setViewportSize({ width: 390, height: 844 }); await p.goto(`${U}/#vol/${B.host}`); await p.waitForSelector("#v-del"); await p.locator("#v-del").click(); ok("a phone's width: the book's page deletes too, and the dialog fits", await p.evaluate(() => { const r = document.querySelector(".del-in").getBoundingClientRect(); return document.getElementById("del").open && r.left >= 0 && r.right <= innerWidth; }));
    await Promise.all([p.waitForEvent("load"), p.click("#del-yes")]); await p.waitForTimeout(1200); ok("deleting the last book lands on an empty home", (await p.evaluate(() => location.hash)) === "#home" && (await p.locator("#shelf-row button.pb").count()) === 0); ok("no page errors", !errs.length, errs.join(" | "));
    // the published page: marked bl-share, it has no runner and must never offer to delete
    put(join(a.web, "shelf.json"), [A]); fs.copyFileSync(join(WEB, "b", `${A.host}.json`), join(a.web, "b", `${A.host}.json`)); fs.writeFileSync(join(a.web, "index.html"), fs.readFileSync(join(a.web, "index.html"), "utf8").replace('<meta name="theme-color"', '<meta name="bl-share" content="books"><meta name="theme-color"'));
    const q = await b.newPage(); await q.goto(`${U}/#home`); await q.waitForSelector("#runs li"); await q.waitForTimeout(800); const home = await q.locator('#runs button[aria-label^="Delete "]').count(); await q.goto(`${U}/#vol/${A.host}`); await q.waitForSelector("#v-share"); await q.waitForTimeout(800); ok("the published site never offers it", home === 0 && (await q.locator("#v-del").count()) === 0); await b.close(); }
} finally { for (const p of open) if (p.exitCode === null) p.kill("SIGKILL"); fs.rmSync(T, { recursive: true, force: true }); }
console.log(failed ? `delete: ${failed} of ${n} failed` : `delete: ${n} cases ok`); process.exit(failed ? 1 : 0);
