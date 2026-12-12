// The packaged site's own shelf order, from data/public-shelf.txt when there is one: a website a line, first book first; a minus in
// front keeps that book off the site, with its data, its pictures and its place in the hero. Books the list does not name follow in
// the order they had. Run by dist.sh on the packaged copy; the shelf on this computer is never touched.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The list as hosts in order and hosts to leave out; blank lines and # lines are skipped. */
export function parseOrder(text) {
  const lines = text.split("\n").map((l) => l.replace(/#.*/, "").trim().toLowerCase()).filter(Boolean);
  return { order: lines.filter((l) => !l.startsWith("-")), hidden: lines.filter((l) => l.startsWith("-")).map((l) => l.slice(1).trim()) };
}
/** The shelf's records in the list's order, without the hidden ones; the rest keep their order after them. */
export function arrange(shelf, { order, hidden }) {
  const at = (r) => { const i = order.indexOf(r.host); return i < 0 ? order.length : i; };
  return shelf.filter((r) => !hidden.includes(r.host)).map((r, i) => [r, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

const [, self, dist, list] = process.argv;
if (self && self.endsWith("public-shelf.mjs") && dist && existsSync(list)) {
  const json = (f) => JSON.parse(readFileSync(join(dist, f), "utf8")), save = (f, v) => writeFileSync(join(dist, f), JSON.stringify(v));
  const o = parseOrder(readFileSync(list, "utf8")), shelf = json("shelf.json"), have = new Set(shelf.map((r) => r.host));
  for (const h of [...o.order, ...o.hidden]) if (!have.has(h)) console.log(`public shelf: ${h} is on the list but has no book`);
  const out = arrange(shelf, o); if (!out.length) { console.error("public shelf: the list leaves no books"); process.exit(1); }
  save("shelf.json", out);
  const hero = json("hero.json"); for (const k of ["fossils", "windows", "gossip"]) if (Array.isArray(hero[k])) hero[k] = hero[k].filter((x) => !o.hidden.includes(x.host));
  for (const h of o.hidden.filter((x) => have.has(x))) {
    const f = join("b", `${h}.json`); if (existsSync(join(dist, f))) { for (const [m, n] of Object.entries((json(f).d || {}).perMonth || {})) if (hero.density && hero.density[m.slice(0, 4)]) hero.density[m.slice(0, 4)] -= n; rmSync(join(dist, f)); }
    rmSync(join(dist, "img", h), { recursive: true, force: true });
  }
  save("hero.json", hero);
  console.log(`public shelf: ${out.map((r) => r.host).join(", ")}${o.hidden.length ? ` (left off: ${o.hidden.join(", ")})` : ""}`);
}
