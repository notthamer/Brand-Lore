// Deleting a book from this computer's shelf. What was read and paid for (data/<host>) goes to the Trash, so it can be put back; what
// the build can make again for free (the book's file, its pictures, the build's working copies, its place in the shared files) is
// removed outright. The Trash comes first: if that fails, nothing has changed.
import { execFile } from "node:child_process";
import { promises as fsp } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { hidePreset } from "./presets.mjs";

/** A host's pictures, words and homepage counts taken out of the hero's shared file. perMonth: that book's homepages by month. */
export function dropFromHero(hero, host, perMonth = {}) {
  for (const k of ["fossils", "windows", "gossip"]) if (Array.isArray(hero[k])) hero[k] = hero[k].filter((x) => x.host !== host);
  for (const [m, n] of Object.entries(perMonth || {})) { const y = m.slice(0, 4); if (hero.density && hero.density[y]) hero.density[y] = Math.max(0, hero.density[y] - n); }
  return hero;
}

const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { timeout: 60_000 }, (e) => (e ? no(e) : ok())));
/** Move a folder to the Trash: macOS's own command (Finder's Put Back then works), else a plain move. `dir` is a stand-in for the checks. */
export async function toTrash(path, name, dir = process.env.BL_TRASH) {
  if (!dir) { try { return await run("/usr/bin/trash", [path]); } catch { /* an older macOS has no trash command */ } }
  await fsp.rename(path, join(dir || join(homedir(), ".Trash"), `${name} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}`));
}

const read = async (f) => { try { return JSON.parse(await fsp.readFile(f, "utf8")); } catch { return null; } };
const save = async (f, v) => { await fsp.writeFile(`${f}.tmp`, JSON.stringify(v)); await fsp.rename(`${f}.tmp`, f); };

/** Delete one book. data: the data folder; web: the page's folder; work: the build's. Resolves to null when there is no such book. */
export async function removeBook({ host, data, web, work, trash = toTrash }) {
  const dir = join(data, host), there = !!(await fsp.lstat(dir).catch(() => null)), shelf = await read(join(web, "shelf.json")), on = Array.isArray(shelf) && shelf.some((r) => r.host === host && !r.example);
  if (!there && !on) return null;
  if (there) await trash(dir, host);
  const book = await read(join(web, "b", `${host}.json`)), hero = await read(join(web, "hero.json"));
  if (on) await save(join(web, "shelf.json"), shelf.filter((r) => r.host !== host));
  if (hero) await save(join(web, "hero.json"), dropFromHero(hero, host, book && book.d && book.d.perMonth));
  for (const f of ["data.json", "brand.json"]) { const j = await read(join(web, f)); if (j && j[host]) { delete j[host]; await save(join(web, f), j); } }
  for (const p of [join(web, "b", `${host}.json`), join(web, "img", host), ...["atlas/full", "atlas/thumbs", "folio/img"].map((d) => join(work, d, host))]) await fsp.rm(p, { recursive: true, force: true });
  await hidePreset({ web, data, host }); // a preset book that is deleted does not come back at the next start
  return { host, trashed: there };
}
