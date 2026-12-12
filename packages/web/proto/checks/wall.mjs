// Woven wall unit tests: properties that must hold for any homepage and any era colour, not snapshots of today's brands.
import { createRequire } from "node:module";
const req = createRequire(import.meta.url), T = req("../tone.js"), Wl = req("../wall.js");
let failed = 0, ran = 0, skipped = 0; const bad = (why) => { failed++; if (failed <= 25) console.log("FAIL", why); };
let seed = 777; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const hsl = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return hex(f(0), f(8), f(4)); };
const colours = [...Array.from({ length: 60 }, (_, i) => hsl(i * 6, 0.4 + rnd() * 0.6, 0.25 + rnd() * 0.5)), "#000000", "#171717", "#FFFFFF", "#808080", "#F5F5F0", "#0B0B0C"];

// ramp: seven tones, lightness rising, in the era's hue; a hueless colour gets the warm black-to-chalk ramp, never a cold grey
for (const c of colours) {
  ran++; const R = Wl.ramp(c), o = T.oklch(c), L = R.tones.map((x) => T.oklch(x).L);
  if (R.tones.length !== 7) bad(`${c}: ${R.tones.length} tones`);
  for (let i = 1; i < 7; i++) if (L[i] <= L[i - 1]) bad(`${c}: tone ${i} not lighter than ${i - 1}`);
  if (L[0] > 0.15) bad(`${c}: the floor is not near black (L ${L[0].toFixed(3)})`);
  if (o.C < Wl.NEUTRAL_C) { if (!R.neutral) bad(`${c}: hueless colour given a hue ramp`); for (const x of R.tones) if (T.oklch(x).C > 0.012) bad(`${c}: hueless tone ${x} has chroma`); if (R.era !== null) bad(`${c}: hueless era colour kept`); }
  else { if (R.neutral) bad(`${c}: chromatic colour treated as hueless`); if (R.era !== c.toUpperCase()) bad(`${c}: era colour not kept exactly`);
    for (const x of R.tones.slice(1, 6)) { const t = T.oklch(x); if (t.C > 0.03 && T.hueGap(t.h, o.h) > 12) bad(`${c}: tone ${x} leaves the hue (${T.hueGap(t.h, o.h).toFixed(1)}°)`); } }
}
// a hueless era with a lasting brand colour weaves in a deep cast of that hue (not grey); still dark at the floor, lightness rising
for (const tint of ["#0070F3", "#E5484D", "#00A699", "#808080", null]) { ran++; const R = Wl.ramp("#111111", tint), q = tint && T.oklch(tint), L = R.tones.map((x) => T.oklch(x).L);
  for (let i = 1; i < 7; i++) if (L[i] <= L[i - 1]) bad(`tint ${tint}: tone ${i} not lighter`); if (L[0] > 0.15) bad(`tint ${tint}: floor not near black`);
  if (q && q.C >= Wl.HUE_C) { const mid = R.tones.slice(2, 6).map((x) => T.oklch(x)); if (mid.some((m) => m.C < 0.015 || T.hueGap(m.h, q.h) > 12)) bad(`tint ${tint}: the black era still weaves grey (${R.tones.slice(2, 6)})`); }
  else for (const x of R.tones) if (T.oklch(x).C > 0.012) bad(`no tint ${tint}: a tone has chroma`); }
// ranks: fixed shares whatever the page; deterministic
for (const kind of ["random", "dark", "bright", "flat", "two-tone"]) for (let k = 0; k < 10; k++) {
  ran++; const n = 40 * 24, lum = Array.from({ length: n }, (_, i) => kind === "random" ? rnd() : kind === "dark" ? rnd() * 0.06 : kind === "bright" ? 0.94 + rnd() * 0.06 : kind === "flat" ? 0.5 : i % 9 ? 0.05 : 0.95);
  const r = Wl.ranks(lum), r2 = Wl.ranks(lum.slice()), cnt = new Array(7).fill(0); r.forEach((v) => cnt[v]++);
  if (r.some((v, i) => v !== r2[i])) bad(`ranks not deterministic (${kind})`);
  Wl.SHARE.forEach((s, i) => { if (Math.abs(cnt[i] - s * n) > 1.5) bad(`${kind}: tone ${i} holds ${cnt[i]} tiles, wants ${(s * n).toFixed(0)}`); });
  if (kind !== "flat") for (let i = 0; i < n; i++) for (let j = 0; j < 5; j++) { const a = (rnd() * n) | 0, b = (rnd() * n) | 0; if (lum[a] < lum[b] && r[a] > r[b]) { bad(`${kind}: a darker tile ranks above a brighter one`); i = n; break; } }
}
// weave: every tile a colour; a tile painted in the era's own hue takes the era hue, other strong colours keep theirs, greys take tones
for (const c of colours.filter((x) => T.oklch(x).C >= Wl.NEUTRAL_C)) {
  ran++; const o = T.oklch(c), n = 300, lum = new Float32Array(n), rgb = new Float32Array(n * 3);
  const same = T.toHex(Math.min(0.85, Math.max(0.3, o.L)), o.C, o.h), other = hsl(((o.h + 150) % 360 + 330) % 360, 0.95, 0.5), so = T.oklch(same), oo = T.oklch(other);
  if (so.C <= Wl.HUE_C || T.hueGap(so.h, o.h) > 6 || oo.C <= Wl.OWN.minC + 0.01 || T.hueGap(oo.h, o.h) < Wl.OWN.near + 10) { skipped++; continue; } // the fixture itself must be what it claims
  const pick = (i) => (i % 3 === 0 ? same : i % 3 === 1 ? other : "#7f7f7f");
  for (let i = 0; i < n; i++) { const p = pick(i), v = [1, 3, 5].map((k) => parseInt(p.slice(k, k + 2), 16)); rgb.set(v, i * 3); lum[i] = (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255; }
  const w = Wl.weave(lum, rgb, c), tones = new Set(Wl.ramp(c).tones);
  if (w.length !== n || w.some((x) => !/^#[0-9a-f]{6}$/i.test(x))) { bad(`${c}: weave gave a missing or malformed colour`); continue; }
  for (let i = 0; i < n; i++) { const t = T.oklch(w[i]);
    if (i % 3 === 0 && T.hueGap(t.h, o.h) > 8) bad(`${c}: an era-hue tile left the era hue (${w[i]})`);
    if (i % 3 === 0 && Math.abs(so.L - o.L) < 0.02 && w[i] !== c.toUpperCase()) bad(`${c}: a tile in the era colour itself did not keep it (${w[i]})`);
    if (i % 3 === 1 && T.hueGap(t.h, T.oklch(other).h) > 8) bad(`${c}: a strong colour lost its hue (${w[i]} for ${other})`);
    if (i % 3 === 2 && !tones.has(w[i])) bad(`${c}: a grey tile is not one of the era's tones (${w[i]})`); }
  const again = Wl.weave(lum, rgb, c); if (again.some((x, i) => x !== w[i])) bad(`${c}: weave not deterministic`);
}
// no sampled colours: tones only
{ ran++; const lum = Array.from({ length: 100 }, () => rnd()), w = Wl.weave(lum, null, "#5E6AD2"), t = new Set(Wl.ramp("#5E6AD2").tones); if (w.some((x) => !t.has(x))) bad("without rgb, a tile left the tones"); }

if (skipped > 20) bad(`${skipped} weave fixtures skipped: the fixture colours are too weak`);
console.log(failed ? `wall: ${failed} failed of ${ran}` : `wall: ${ran} checks passed`); process.exitCode = failed ? 1 : 0;
