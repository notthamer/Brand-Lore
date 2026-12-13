#!/bin/sh
# The books a new copy of Brand Lore opens with: packages/web/proto/presets/ (shelf.json, hero.json, b/, img/), kept in git.
# build/presets.txt names the books. They are taken from the packaged public site (dist.sh), so a book kept off the public site
# (data/public-shelf.txt) can never get in. Run it again after a rebuild or a change to the list: npm run brandlore:presets
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
env -u ONLY -u SITE_URL DIST="$tmp/site" sh "$here/build/dist.sh" > "$tmp/log" 2>&1 || { tail -5 "$tmp/log" >&2; exit 1; }
rm -rf "$here/presets"; mkdir -p "$here/presets/b" "$here/presets/img"
# only the books build/presets.txt names, in its order, numbered from one; nothing in the pack names any other book on this computer
node -e '
const fs = require("fs"), { join } = require("path"), [site, out, list] = process.argv.slice(1), json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const want = fs.readFileSync(list, "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim().toLowerCase()).filter(Boolean);
const shelf = json(join(site, "shelf.json")), hero = json(join(site, "hero.json")), recs = [];
for (const host of want) {
  const r = shelf.find((x) => x.host === host && !x.example && !x.binding);
  if (!r || !fs.existsSync(join(site, "b", host + ".json"))) { console.error("presets: " + host + " is on the list but is not a book on the public shelf"); process.exit(1); }
  delete r.preset; r.no = recs.push(r);
  fs.copyFileSync(join(site, "b", host + ".json"), join(out, "b", host + ".json")); fs.cpSync(join(site, "img", host), join(out, "img", host), { recursive: true });
}
if (!recs.length) { console.error("presets: the list names no books"); process.exit(1); }
const mine = (k) => (hero[k] || []).filter((x) => want.includes(x.host));
fs.writeFileSync(join(out, "shelf.json"), JSON.stringify(recs));
fs.writeFileSync(join(out, "hero.json"), JSON.stringify({ fossils: mine("fossils"), windows: mine("windows"), gossip: mine("gossip") }));
console.log("presets: " + recs.map((r) => r.host).join(", "));
' "$tmp/site" "$here/presets" "$here/build/presets.txt"
echo "presets: $(find "$here/presets" -type f | wc -l | tr -d ' ') files, $(du -sh "$here/presets" | cut -f1)"
