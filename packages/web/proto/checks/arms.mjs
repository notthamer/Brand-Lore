// Arms checks: determinism, division coverage and the rule of tincture, for every brand and example brand.
import { readFileSync } from "node:fs"; import { fileURLToPath } from "node:url"; import { dirname, join } from "node:path"; import { createRequire } from "node:module";
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, ".."); const require = createRequire(import.meta.url);
const A = require(join(root, "arms.js")); const D = JSON.parse(readFileSync(join(root, "data.json"))), BR = JSON.parse(readFileSync(join(root, "brand.json"))), FX = JSON.parse(readFileSync(join(root, "fixtures.json")));
let bad = 0; const metal = (t) => A.METALS.has(t);
for (const b of [...Object.values(D), ...Object.values(FX)]) {
  const info = BR[b.host] || b.brand || {}; const a1 = A.deriveArms(b, info), a2 = A.deriveArms(b, info);
  if (A.blazon(a1) !== A.blazon(a2)) { bad++; console.log("NOT DETERMINISTIC", b.host); }
  const cls = new Set(a1.pieces.map((p) => metal(p.t)));
  for (const [n, el] of [["charges", a1.charges], ["chief", a1.chief], ["bordure", a1.bordure]]) if (el && cls.size === 1 && cls.has(metal(el.t))) { bad++; console.log("TINCTURE RULE", b.host, n); }
  console.log(b.host.padEnd(16), String(b.eras.length).padStart(2), "eras ·", a1.division.padEnd(16), "·", A.blazon(a1), a1.repairs.length ? "| repairs: " + a1.repairs.join("; ") : "");
}
process.exitCode = bad ? 1 : 0;
