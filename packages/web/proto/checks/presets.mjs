// The preset books (runner/presets.mjs), on throwaway folders with a made-up pack and no browser: a new copy opens with them, a second
// start changes nothing, a book this computer made wins over its preset, a deleted preset stays deleted, and no pack means no change.
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { seedPresets, hidePreset, packDir } from "../runner/presets.mjs";
import { removeBook } from "../runner/remove.mjs";
const T = fs.mkdtempSync(join(os.tmpdir(), "bl-pre-"));
let failed = 0; const ok = (name, yes, why = "") => { if (!yes) { failed++; console.log("FAIL", name, why); } else console.log("ok  ", name); };
const put = (f, v) => { fs.mkdirSync(join(f, ".."), { recursive: true }); fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)); };
const json = (...p) => JSON.parse(fs.readFileSync(join(...p), "utf8")), has = (...p) => fs.existsSync(join(...p));
const total = (web) => Object.values(json(web, "hero.json").density).reduce((a, b) => a + b, 0);

/** A pack of two books, one.example (3 homepages in 2020) and two.example (2 in 2021), each with a picture. */
function world(name) {
  const web = join(T, name, "web"), data = join(T, name, "data"), pack = join(web, "presets"), H = ["one.example", "two.example"];
  put(join(pack, "shelf.json"), H.map((host, i) => ({ host, brand: host, no: i + 1 })));
  put(join(pack, "hero.json"), { fossils: H.map((host) => ({ host, img: `img/${host}/logo.svg` })), windows: [{ host: H[0] }], gossip: [{ host: H[1] }], density: {} });
  put(join(pack, "b/one.example.json"), { d: { perMonth: { "2020-01": 2, "2020-04": 1 } } }); put(join(pack, "b/two.example.json"), { d: { perMonth: { "2021-01": 2 } } });
  for (const h of H) put(join(pack, "img", h, "logo.svg"), "<svg/>");
  fs.mkdirSync(data, { recursive: true });
  return { web, data, pack };
}

try {
  { const a = world("new"), on = await seedPresets(a);
    ok("a new copy opens with the preset books", on.join() === "one.example,two.example" && json(a.web, "shelf.json").every((r) => r.preset) && has(a.web, "b/one.example.json") && has(a.web, "img/two.example/logo.svg"));
    ok("the home screen counts their homepages", total(a.web) === 5 && json(a.web, "hero.json").fossils.length === 2, JSON.stringify(json(a.web, "hero.json")));
    const before = fs.readFileSync(join(a.web, "hero.json"), "utf8") + fs.readFileSync(join(a.web, "shelf.json"), "utf8"); await seedPresets(a); await seedPresets(a);
    ok("a second start changes nothing", before === fs.readFileSync(join(a.web, "hero.json"), "utf8") + fs.readFileSync(join(a.web, "shelf.json"), "utf8"));
    // a newer pack: the book's file changes, and its old numbers leave before the new ones come
    put(join(a.pack, "b/one.example.json"), { d: { perMonth: { "2020-01": 10 } } }); await seedPresets(a); ok("a newer pack replaces the old numbers", total(a.web) === 12, String(total(a.web)));
    const r = await removeBook({ host: "one.example", data: a.data, web: a.web, work: join(a.web, "work"), trash: async () => {} });
    ok("a preset can be deleted", r && !r.trashed && !has(a.web, "b/one.example.json") && !has(a.web, "img/one.example") && json(a.web, "shelf.json").length === 1 && total(a.web) === 2, JSON.stringify(r));
    ok("and stays deleted at the next start", (await seedPresets(a)).join() === "two.example" && json(a.data, ".presets-off.json").join() === "one.example" && !has(a.web, "b/one.example.json"));
    ok("the pack itself is never touched", has(a.pack, "b/one.example.json") && has(a.pack, "img/one.example/logo.svg") && json(a.pack, "shelf.json").length === 2);
    fs.rmSync(join(a.data, ".presets-off.json")); ok("removing the list brings it back", (await seedPresets(a)).length === 2 && total(a.web) === 12); }
  { const a = world("own"); // the build has just written this computer's own shelf: its own one.example, a run still going, an example book
    put(join(a.web, "shelf.json"), [{ host: "half.example", binding: true }, { host: "one.example", brand: "Mine", no: 1 }, { host: "busy.example", example: true, no: 2 }]);
    put(join(a.web, "hero.json"), { fossils: [{ host: "one.example", mine: true }], windows: [], gossip: [], density: { 2020: 7 } }); put(join(a.web, "b/one.example.json"), { mine: true });
    const on = await seedPresets(a), s = json(a.web, "shelf.json");
    ok("a book made here wins over its preset", on.join() === "two.example" && json(a.web, "b/one.example.json").mine === true && s.find((r) => r.host === "one.example").brand === "Mine" && json(a.web, "hero.json").fossils.filter((x) => x.host === "one.example").length === 1);
    ok("own books first, presets next, examples last, numbered in that order", s.map((r) => `${r.host}:${r.no || 0}`).join() === "half.example:0,one.example:1,two.example:2,busy.example:3", s.map((r) => `${r.host}:${r.no || 0}`).join());
    ok("their homepages are added to this computer's own", total(a.web) === 9);
    await removeBook({ host: "one.example", data: a.data, web: a.web, work: join(a.web, "work"), trash: async () => {} });
    ok("deleting your own book does not bring its preset in", (await seedPresets(a)).join() === "two.example" && !json(a.web, "shelf.json").some((r) => r.host === "one.example")); }
  { const a = world("off"); put(join(a.web, "shelf.json"), [{ host: "mine.example", no: 1 }]); const was = fs.readFileSync(join(a.web, "shelf.json"), "utf8");
    ok("BL_PRESETS=0 turns them off", packDir(a.web, "0") === null && (await seedPresets({ ...a, pack: packDir(a.web, "0") })).length === 0 && fs.readFileSync(join(a.web, "shelf.json"), "utf8") === was && !has(a.web, "hero.json"));
    fs.rmSync(a.pack, { recursive: true }); ok("no pack: nothing changes", (await seedPresets(a)).length === 0 && fs.readFileSync(join(a.web, "shelf.json"), "utf8") === was && !(await hidePreset({ ...a, host: "mine.example" })) && !has(a.data, ".presets-off.json")); }
} finally { fs.rmSync(T, { recursive: true, force: true }); }
console.log(failed ? `${failed} FAILED` : "all ok"); process.exit(failed ? 1 : 0);
