// Shelf tone unit tests: properties that must hold for any brand colour, not snapshots of today's brands.
// A sweep of hues and lightnesses, greys, edge inputs and every built and example palette.
import { readFileSync } from "node:fs"; import { createRequire } from "node:module";
const T = createRequire(import.meta.url)("../tone.js");
let failed = 0, ran = 0; const bad = (why) => { failed++; if (failed <= 25) console.log("FAIL", why); };
const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const hsl = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return hex(f(0), f(8), f(4)); };

const rel = (x) => x.C / Math.max(1e-6, T.cmax(x.L, x.h));
function props(c, pal, tag) {
  ran++; const t = T.tone(c, pal), t2 = T.tone(c, pal), src = T.oklch(c), cl = t.lch.cloth;
  if (JSON.stringify(t) !== JSON.stringify(t2)) bad(`${tag} not deterministic`);
  for (const k of ["cloth", "foil", "stage", "ink", "dim", "page", "pageInk", "pool", "poolMid"]) if (!/^oklch\(\d+(\.\d)?% \d\.\d{3} \d+\)$/.test(t[k]) || !/^#[0-9a-f]{6}$/.test(t.hex[k])) bad(`${tag} ${k} malformed ${t[k]} ${t.hex[k]}`);
  const ratio = T.contrast(t.hex.cloth, t.hex.foil); if (!(ratio >= T.MIN_CONTRAST - 1e-9)) bad(`${tag} foil contrast ${ratio.toFixed(2)} on ${t.hex.cloth}/${t.hex.foil}`);
  if (T.contrast(t.hex.stage, t.hex.ink) < 7) bad(`${tag} stage/ink contrast`);
  if (T.contrast(t.hex.stage, t.hex.dim) < 4.5) bad(`${tag} stage/dim contrast`);
  if (T.contrast(t.hex.page, t.hex.pageInk) < 7 - 1e-9) bad(`${tag} reader page/ink contrast ${T.contrast(t.hex.page, t.hex.pageInk).toFixed(2)}`);
  if (T.oklch(t.hex.pool).L > 0.26 || T.oklch(t.hex.poolMid).L > T.oklch(t.hex.pool).L) bad(`${tag} the stage pool is not a dark falloff`);
  // the hex and the CSS colour are the same colour (chroma fitted into sRGB, never clipped by the browser)
  const back = T.oklch(t.hex.cloth); if (Math.abs(back.L - cl.L) > 0.01 || (cl.C > 0.02 && T.hueGap(back.h, cl.h) > 3)) bad(`${tag} hex drifts from the CSS colour`);
  // foil is metal or ink, never a pale tint of the cloth's own hue: gold, silver, or (only where those fail) near-white or near-black
  const f = t.lch.foil, metal = (Math.abs(f.L - T.FOIL.gold[0]) < 1e-6 && Math.abs(f.h - T.FOIL.gold[2]) < 1e-6) || (Math.abs(f.L - T.FOIL.silver[0]) < 1e-6 && Math.abs(f.h - T.FOIL.silver[2]) < 1e-6);
  if (!metal && !(f.L >= 0.97 || f.L <= 0.19)) bad(`${tag} foil ${t.hex.foil} is neither metal nor ink`);
  if (t.light && f.L > 0.2) bad(`${tag} a light cloth needs a dark foil`);
  if (t.neutral) {
    if (!["ink", "stone", "linen"].includes(t.track) || cl.C > 0.012) bad(`${tag} hueless cloth not ink, stone or linen: ${t.track} C ${cl.C.toFixed(3)}`);
    if (src && src.C >= T.NEUTRAL_C) bad(`${tag} chromatic input treated as hueless`);
  } else {
    if (T.hueGap(cl.h, src.h) > 0.5) bad(`${tag} hue moved ${src.h.toFixed(1)} → ${cl.h.toFixed(1)}`);
    if (!["pigment", "dye", "cloth"].includes(t.track)) bad(`${tag} chromatic input on track ${t.track}`);
    // never the dusty middle: a quiet bookcloth (C ≤ 0.07) or a strong one (relative chroma ≥ 0.6)
    if (cl.C > 0.0701 && rel(cl) < 0.6) bad(`${tag} cloth in the dusty middle: C ${cl.C.toFixed(3)} rel ${rel(cl).toFixed(2)}`);
    if (cl.L < 0.22 || cl.L > 0.9) bad(`${tag} cloth lightness ${cl.L.toFixed(3)} off the shelf`);
    if (t.track === "pigment" && rel(cl) < 0.6) bad(`${tag} pigment not strong (rel ${rel(cl).toFixed(2)})`);
    if (t.track === "cloth" && (cl.C > 0.0701 || cl.C < 0.0199)) bad(`${tag} bookcloth chroma ${cl.C.toFixed(3)}`);
    if (src.C >= T.NEUTRAL_C && t.neutral) bad(`${tag} neutral flag`);
  }
  return t;
}

// 1. a sweep: 36 hues × 6 lightnesses × 3 saturations, each with a contrasting palette colour and with none
for (let h = 0; h < 360; h += 10) for (const l of [0.08, 0.25, 0.45, 0.6, 0.78, 0.95]) for (const s of [0.3, 0.7, 1]) {
  const c = hsl(h, s, l); props(c, [hsl((h + 150) % 360, 0.8, 0.5)], `sweep ${c}`); props(c, [], `sweep-nopal ${c}`); }
// 2. greys and near-greys: charcoal, stone, bone, never tinted by their own faint hue
const greys = ["#000000", "#111111", "#171717", "#333333", "#484848", "#777777", "#9a9a9a", "#bbbbbb", "#dddddd", "#f7f8f8", "#ffffff", "#222326", "#f5f5f0"];
for (const g of greys) { const t = props(g, ["#5E6AD2"], `grey ${g}`); if (!t.neutral) bad(`grey ${g} not neutral`); }
{ const a = T.tone("#050505"), b = T.tone("#f9f9f9"), c = T.tone("#808080"); if (!(a.lch.cloth.L < c.lch.cloth.L && c.lch.cloth.L < b.lch.cloth.L)) bad("ink < stone < linen"); if (!b.light || a.light) bad("only linen is a light cloth");
  if (a.track !== "ink" || Math.abs(a.lch.cloth.L - T.NEUTRALS.ink) > 1e-9) bad("a near-black brand binds in warm ink"); }
// 2b. the tracks: a vivid brand is pigment, a mid-saturated one dye, a muted one bookcloth; brands of one hue but different strength part
{ const v = T.tone("#533AFD"), m = T.tone("#5E6AD2"), q = T.tone("#7d7f9e"); if (v.track !== "pigment" || m.track !== "dye" || q.track !== "cloth") bad(`tracks ${v.track} ${m.track} ${q.track}`);
  if (Math.abs(v.lch.cloth.L - m.lch.cloth.L) < 0.005 && Math.abs(v.lch.cloth.C - m.lch.cloth.C) < 0.02) bad("a vivid and a mid-saturated brand of one hue bind alike"); }
// 3. edge inputs never throw and still give a usable cover
for (const x of ["#abc", "ABCDEF", " #5e6ad2 ", "", null, undefined, "not a colour", "#12345", "#gggggg", "rgb(1,2,3)"]) { try { props(x, ["#zzz", null, "#FF385C"], `edge ${JSON.stringify(x)}`); } catch (e) { bad(`edge ${JSON.stringify(x)} threw ${e.message}`); } }
if (T.tone("#abc").hex.cloth !== T.tone("#aabbcc").hex.cloth) bad("3-digit hex differs from its 6-digit form");
// 4. every built brand and example (whatever is on file)
let shelf = []; try { shelf = JSON.parse(readFileSync(new URL("../shelf.json", import.meta.url))); } catch { console.log("no shelf.json yet: run npm run brandlore:build"); }
for (const b of shelf) if (!b.binding) props(b.colour, b.palette, `book ${b.host}`);
// 5. hue is kept exactly: two brands a few degrees apart stay apart
{ const a = T.tone("#635BFF").lch.cloth.h, z = T.tone("#5B6BFF").lch.cloth.h; if (Math.abs(a - z) < 2) bad("nearby hues collapsed"); }
console.log(`tone: ${ran} cases, ${failed} failed`); process.exitCode = failed ? 1 : 0;
