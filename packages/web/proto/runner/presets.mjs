// The preset books: the ones a new copy of Brand Lore opens with, kept in git under presets/ (build/presets.sh makes the pack).
// Putting them on the shelf copies each book's file and pictures beside the page and adds its record to shelf.json and hero.json, so
// everything that reads those files (the page, Share, Publish, Delete) treats a preset like any other book.
//   - A book this computer made itself always wins: a site with its own record on the shelf is never replaced by its preset.
//   - A deleted book stays deleted: its site goes into data/.presets-off.json. Remove that file to bring the presets back.
//   - The build writes shelf.json and hero.json again from data/ alone, so build.sh runs this last, and the server runs it at its start.
// BL_PRESETS=0 turns the presets off; BL_PRESETS=<folder> reads the pack from somewhere else (the checks).
import fs from "node:fs";
import { promises as fsp } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const read = async (f) => { try { return JSON.parse(await fsp.readFile(f, "utf8")); } catch { return null; } };
const save = async (f, v) => { await fsp.mkdir(dirname(f), { recursive: true }); await fsp.writeFile(`${f}.tmp`, JSON.stringify(v)); await fsp.rename(`${f}.tmp`, f); };
const OFF = (data) => join(data, ".presets-off.json");
/** Where the pack is, or null when the presets are turned off. */
export const packDir = (web, env = process.env.BL_PRESETS) => (env === "0" ? null : env ? resolve(env) : join(web, "presets"));

/** Copy a folder, skipping every file already there with the same size and no older (a second start copies nothing). */
async function sync(src, dst) {
  await fsp.mkdir(dst, { recursive: true }); let n = 0;
  for (const e of await fsp.readdir(src, { withFileTypes: true })) {
    const a = join(src, e.name), b = join(dst, e.name);
    if (e.isDirectory()) { n += await sync(a, b); continue; }
    const [s, d] = await Promise.all([fsp.stat(a), fsp.stat(b).catch(() => null)]);
    if (d && d.size === s.size && d.mtimeMs >= s.mtimeMs) continue;
    await fsp.copyFile(a, b, fs.constants.COPYFILE_FICLONE); n++; // a clone where the disk can (APFS): no second copy of the pictures
  }
  return n;
}
const perYear = (perMonth = {}) => { const y = {}; for (const [m, n] of Object.entries(perMonth || {})) y[m.slice(0, 4)] = (y[m.slice(0, 4)] || 0) + n; return y; };
const KINDS = ["fossils", "windows", "gossip"];

/** Put the preset books on this shelf. Resolves to the sites now on it as presets. */
export async function seedPresets({ web, data, pack = packDir(web) }) {
  const list = pack && (await read(join(pack, "shelf.json"))); if (!Array.isArray(list) || !list.length) return [];
  const off = new Set((await read(OFF(data))) || []), shelf = (await read(join(web, "shelf.json"))) || [], packHero = (await read(join(pack, "hero.json"))) || {};
  const own = shelf.filter((r) => !r.preset), mine = new Set(own.map((r) => r.host)), was = new Set(shelf.filter((r) => r.preset).map((r) => r.host));
  const hero = (await read(join(web, "hero.json"))) || {}; for (const k of KINDS) if (!Array.isArray(hero[k])) hero[k] = []; hero.density = hero.density || {};
  // a preset already here comes out of the hero first, with the numbers of the file it was put in with, so a second start (or a
  // newer pack) never counts a book twice; one whose site is now off simply stays out
  for (const host of was) { const old = await read(join(web, "b", `${host}.json`));
    for (const k of KINDS) hero[k] = hero[k].filter((x) => x.host !== host);
    for (const [y, n] of Object.entries(perYear(old && old.d && old.d.perMonth))) hero.density[y] = Math.max(0, (hero.density[y] || 0) - n); }
  const shown = [];
  for (const rec of list) {
    const host = rec.host, book = await read(join(pack, "b", `${host}.json`));
    if (!host || off.has(host) || mine.has(host) || !book) continue;
    await save(join(web, "b", `${host}.json`), book);
    if (fs.existsSync(join(pack, "img", host))) await sync(join(pack, "img", host), join(web, "img", host));
    for (const k of KINDS) hero[k].push(...(packHero[k] || []).filter((x) => x.host === host));
    for (const [y, n] of Object.entries(perYear(book.d && book.d.perMonth))) hero.density[y] = (hero.density[y] || 0) + n;
    shown.push({ ...rec, preset: true });
  }
  hero.density = Object.fromEntries(Object.entries(hero.density).sort());
  // this computer's books first, as the build ordered and numbered them; then the presets; the example books last
  const real = own.filter((r) => !r.example), ex = own.filter((r) => r.example); let no = Math.max(0, ...real.map((r) => r.no || 0));
  for (const r of [...shown, ...ex]) r.no = ++no;
  const next = [...real, ...shown, ...ex];
  if (shown.length || was.size) { await save(join(web, "hero.json"), hero); await save(join(web, "shelf.json"), next); } // nothing of ours here: the build's files stay as they are
  return shown.map((r) => r.host);
}

/** A deleted book's preset stays off this shelf. Nothing is written for a site the pack does not hold. */
export async function hidePreset({ web, data, host, pack = packDir(web) }) {
  const list = pack && (await read(join(pack, "shelf.json"))); if (!Array.isArray(list) || !list.some((r) => r.host === host)) return false;
  const off = new Set((await read(OFF(data))) || []); off.add(host); await save(OFF(data), [...off].sort()); return true;
}

// node runner/presets.mjs: the build's last step
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const web = resolve(dirname(fileURLToPath(import.meta.url)), ".."), data = resolve(process.env.BL_DATA || join(web, "../../../data"));
  const on = await seedPresets({ web, data }); if (on.length) console.log(`presets: ${on.length} on the shelf`);
}
