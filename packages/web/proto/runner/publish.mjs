// Putting one book online, on the person's own Vercel account, only when they ask for it: the Share window's Publish. Nothing else in
// Brand Lore needs Vercel; without it, or signed out, this answers with the command to type and everything else carries on.
// The book is packed alone (build/dist.sh with ONLY=<host>) and sent with Vercel's own command. Vercel chooses the address, so a first
// publish goes twice: once to learn the address, once with the address written into the share card, which chats need in full.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fsp } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const LOGIN = "vercel login", INSTALL = "npm install -g vercel && vercel login";
/** A Vercel project's name for a site: lower case, letters, digits and single dashes. */
export const projectName = (host, n = 1) => `brandlore-${host.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)}${n > 1 ? `-${n}` : ""}`;

/** Run a command and gather what it says. The Claude key is never handed to it. */
export function run(cmd, args, { env = {}, ms = 300_000, cwd } = {}) {
  return new Promise((ok) => { const e = { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", ...env }; delete e.ANTHROPIC_API_KEY; let out = "", err = "", timer;
    const p = spawn(cmd, args, { cwd, env: e, stdio: ["ignore", "pipe", "pipe"] }); timer = setTimeout(() => p.kill("SIGTERM"), ms);
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("error", (x) => { clearTimeout(timer); ok({ code: -1, missing: x.code === "ENOENT", out, err: err || x.message }); }); p.on("close", (code) => { clearTimeout(timer); ok({ code, out, err }); }); });
}
// BL_VERCEL points at a stand-in for the checks (checks/fake-vercel.mjs)
const vercel = (args, o) => (process.env.BL_VERCEL ? run(process.env.BL_VERCEL === "missing" ? "no-such-vercel" : process.execPath, [process.env.BL_VERCEL, ...args], o) : run("vercel", args, o));

/** Is Vercel here and signed in? { state: ready|signed_out|missing|unreachable, user?, command? } */
export async function vercelState() {
  const r = await vercel(["whoami"], { ms: 25_000 });
  if (r.missing) return { state: "missing", command: INSTALL };
  if (r.code === 0) return { state: "ready", user: r.out.trim().split("\n").pop().trim() };
  if (/credentials|vercel login|log ?in|token|not authori[sz]ed|\b403\b/i.test(r.err + r.out)) return { state: "signed_out", command: LOGIN };
  return { state: "unreachable" };
}

const last = (r) => (r.err + "\n" + r.out).split("\n").map((l) => l.trim()).filter((l) => l && !/^Vercel CLI/.test(l)).reverse().find((l) => /error/i.test(l)) || "Vercel gave no reason";
const say = (text) => Object.assign(new Error(text), { plain: true });
const readJson = async (f) => { try { return JSON.parse(await fsp.readFile(f, "utf8")); } catch { return null; } };
export const published = (data, host) => readJson(join(data, host, "publish.json"));

/** The book's film, the short loop a chat plays when its link is sent (iMessage plays a page's og:video): build/film.mjs draws it once
 *  and it is kept in data/<host>/film.mp4 with a mark of what it was drawn from, so publishing again is quick when nothing changed.
 *  Null when it cannot be made here (no ffmpeg, or the drawing failed): the book is then published with its still card, never refused. */
export async function filmOf({ host, web, data, onStep = () => {} }) {
  const out = join(data, host, "film.mp4"), mark = join(data, host, "film.json"), part = join(data, host, "film.part.mp4"), h = createHash("sha256");
  for (const f of [`b/${host}.json`, "film.js", "book3d.js", "index.html", "build/film.mjs"]) h.update(await fsp.readFile(join(web, f)).catch(() => ""));
  const hash = h.digest("hex").slice(0, 20), was = await readJson(mark), size = async (f) => (await fsp.stat(f).catch(() => null))?.size || 0;
  if (was && was.hash === hash && (await size(out)) > 2000) return out;
  onStep("film"); const r = await run(process.execPath, [join(web, "build/film.mjs"), web, host, part], { ms: 900_000 }); // about a minute and a half on a fast Mac
  if (r.code !== 0 || (await size(part)) <= 2000) { await fsp.rm(part, { force: true }); console.error(`film ${host}: ${r.code === 3 ? "no ffmpeg here, published with the still card" : (r.err || r.out).trim().split("\n").pop()}`); return null; }
  await fsp.rename(part, out); await fsp.writeFile(mark, JSON.stringify({ hash, at: new Date().toISOString() })); return out;
}

/** The first of these addresses that a stranger can open and that shows this book; Vercel also makes addresses only its owner can open. */
async function openTo(urls, host, want, tries) {
  for (let i = 0; i < tries; i++) { if (i) await new Promise((r) => setTimeout(r, 2000));
    for (const u of urls) { const t = await fetch(`${u}/books/${host}/`, { redirect: "follow", signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.text() : "")).catch(() => ""); if (t.includes('property="og:site_name" content="Brand Lore"') && t.includes(want(u))) return u; } }
  return null;
}

/** Does this address hand the film over in pieces? iMessage's player asks for bytes 0-1 first and gives up on a host that answers with
 *  the whole file (seen on another host by the website's session, 2026-12-14): the chat then shows the still card. */
async function inPieces(url) {
  const r = await fetch(url, { headers: { range: "bytes=0-1" }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return !!r && r.status === 206 && /^bytes 0-1\//.test((r.headers && r.headers.get("content-range")) || "");
}

/** Publish one book. onStep hears film, pack, send, address, card, check. The record's film is true (the link plays it), "sent" (it is
 *  online but the host does not serve it in pieces, so chats show the card) or false (none was made). Resolves to the record kept in data/<host>/publish.json. */
export async function publishBook({ host, web, data, user, onStep = () => {} }) {
  const file = join(data, host, "publish.json"), T = await fsp.mkdtemp(join(tmpdir(), "brandlore-publish-"));
  await fsp.mkdir(join(data, host), { recursive: true }); // a preset book has no folder of its own until it is published
  let was = await readJson(file), name = was && was.project;
  try {
    // a project of that name that this book did not make is someone's own: never published over
    if (!name) for (let n = 1; !name; n++) { if (n > 9) throw say("Your Vercel account already has nine projects with this book's name."); const r = await vercel(["project", "inspect", projectName(host, n)], { ms: 60_000 }); if (r.code !== 0) name = projectName(host, n); }
    const dir = join(T, name), film = await filmOf({ host, web, data, onStep });
    const pack = async (site) => { const r = await run("sh", [join(web, "build/dist.sh")], { env: { ONLY: host, DIST: dir, SITE_URL: site || "", FILM: film || "" } }); if (r.code !== 0) throw say(`The book could not be packed: ${(r.err || r.out).trim().split("\n").pop().slice(0, 200)}`);
      if (was && was.projectId) { await fsp.mkdir(join(dir, ".vercel"), { recursive: true }); await fsp.writeFile(join(dir, ".vercel/project.json"), JSON.stringify({ projectId: was.projectId, orgId: was.orgId })); } };
    const send = async () => { const r = await vercel(["deploy", "--prod", "--yes", "--cwd", dir]); const u = (/https:\/\/[a-z0-9.-]+/i.exec(r.out) || [])[0];
      if (r.code !== 0 || !u) throw Object.assign(say(`Vercel did not take it: ${last(r).slice(0, 200)}`), { gone: /deleted|transferred|not found/i.test(r.err + r.out) });
      const link = await readJson(join(dir, ".vercel/project.json")); was = { ...was, project: name, ...(link ? { projectId: link.projectId, orgId: link.orgId } : {}) }; await fsp.writeFile(file, JSON.stringify(was)); return u; };
    onStep("pack"); await pack(was && was.site); onStep("send"); let sent;
    try { sent = await send(); } catch (e) { if (!e.gone || !was || !was.projectId) throw e; was = null; await pack(""); sent = await send(); } // its project was taken down at Vercel: make it again
    onStep("address"); const seen = await vercel(["inspect", sent, "--json"], { ms: 60_000 }), plain = await vercel(["inspect", sent], { ms: 60_000 });
    const all = [...new Set([...(seen.out + seen.err + plain.out + plain.err).matchAll(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.vercel\.app)\b/gi)].map((m) => `https://${m[1].toLowerCase()}`))].filter((u) => u !== sent).sort((a, b) => a.length - b.length);
    let site = await openTo(all, host, () => "Brand Lore", 5); if (!site) throw say("Vercel has the book, but asks visitors to sign in before they can see it. In the project's settings on vercel.com, turn off Deployment Protection, then publish again.");
    if (site !== was.site) { onStep("card"); was.site = site; await pack(site); await send(); }
    onStep("check"); if (!(await openTo([site], host, (u) => `${u}/books/${host}/card.png`, 10))) throw say("The book was sent, but its link does not show it yet. Wait a minute and publish again.");
    const plays = !!film && (await inPieces(`${site}/books/${host}/film.mp4`));
    const rec = { ...was, url: `${site}/books/${host}/`, user, film: plays ? true : film ? "sent" : false, at: new Date().toISOString() }; await fsp.writeFile(file, JSON.stringify(rec)); return rec;
  } finally { await fsp.rm(T, { recursive: true, force: true }); }
}
