// Mosaic cover unit tests: properties that must hold for any homepage, mark and brand colour, not snapshots of today's brands.
import { createRequire } from "node:module";
const req = createRequire(import.meta.url), T = req("../tone.js"), M = req("../mosaic.js");
let failed = 0, ran = 0; const bad = (why) => { failed++; if (failed <= 25) console.log("FAIL", why); };
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const { cols, rows } = M.GRID, N = cols * rows, same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const hsl = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return hex(f(0), f(8), f(4)); };

// levels: fixed density whatever the page, deterministic, unchanged by any brightness curve
for (const kind of ["random", "dark", "bright", "flat", "two-tone"]) for (let k = 0; k < 20; k++) {
  ran++; const lum = Array.from({ length: N }, (_, i) => kind === "random" ? rnd() : kind === "dark" ? rnd() * 0.08 : kind === "bright" ? 0.9 + rnd() * 0.1 : kind === "flat" ? 0.5 : i % 7 === 0 ? 0.9 : 0.1);
  const lv = M.levels(lum), n = [0, 0, 0]; lv.forEach((v) => n[v]++);
  if (Math.abs(n[0] / N - M.CUT.cloth) > 0.01 || Math.abs(n[1] / N - (M.CUT.deep - M.CUT.cloth)) > 0.01) bad(`levels density ${kind} ${n}`);
  if (!same(lv, M.levels(lum))) bad(`levels not deterministic ${kind}`);
  if (kind === "random" && !same(lv, M.levels(lum.map((v) => v * v)))) bad("levels changed under a brightness curve");
}
// fitMark: stays in its box, never empty for a real mark, empty for no mark, keeps the wider side wider
const box = M.markBox();
for (let k = 0; k < 200; k++) {
  ran++; const aw = 40 + Math.floor(rnd() * 200), ah = 40 + Math.floor(rnd() * 200), w = 4 + Math.floor(rnd() * (aw - 8)), h = 4 + Math.floor(rnd() * (ah - 8)), x = Math.floor(rnd() * (aw - w)), y = Math.floor(rnd() * (ah - h)), round = rnd() < 0.5;
  const a = new Float32Array(aw * ah);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const dx = (i + 0.5) / w - 0.5, dy = (j + 0.5) / h - 0.5; if (!round || dx * dx + dy * dy <= 0.25) a[(y + j) * aw + x + i] = 1; }
  const m = M.fitMark(a, aw, ah); let on = 0, mx0 = cols, mx1 = -1, my0 = rows, my1 = -1;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (m[j * cols + i]) { on++; mx0 = Math.min(mx0, i); mx1 = Math.max(mx1, i); my0 = Math.min(my0, j); my1 = Math.max(my1, j);
    if (i < box.x0 || i >= box.x0 + box.w || j < box.y0 || j >= box.y0 + box.h) bad(`mark cell ${i},${j} outside its box`); }
  if (!on) bad(`mark vanished ${w}x${h} in ${aw}x${ah}`);
  else if (w > h * 1.6 && mx1 - mx0 < my1 - my0) bad("wide mark became tall"); else if (h > w * 1.6 && my1 - my0 < mx1 - mx0) bad("tall mark became wide");
  if (!same(m, M.fitMark(a, aw, ah))) bad("fitMark not deterministic");
}
ran++; if (M.fitMark(new Float32Array(100), 10, 10).some((v) => v)) bad("empty mark produced cells");
// compose: the mark is whole, has a clear cell around it, and accents never touch it
for (let k = 0; k < 60; k++) {
  ran++; const lv = M.levels(Array.from({ length: N }, rnd)), mask = new Uint8Array(N), flags = Uint8Array.from({ length: N }, () => (rnd() < 0.2 ? 1 : 0));
  const bx = 4 + Math.floor(rnd() * 8), by = 5 + Math.floor(rnd() * 10), bw = 2 + Math.floor(rnd() * 6), bh = 2 + Math.floor(rnd() * 6);
  for (let j = by; j < by + bh; j++) for (let i = bx; i < bx + bw; i++) mask[j * cols + i] = 1;
  const c = M.compose(lv, mask, flags);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const v = c[j * cols + i];
    if (mask[j * cols + i]) { if (v !== M.CELL.mark) bad("mark cell overwritten"); continue; }
    let near = false; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = j + dy, xx = i + dx; if (yy >= 0 && yy < rows && xx >= 0 && xx < cols && mask[yy * cols + xx]) near = true; }
    if (near && v !== M.CELL.cloth) bad("no clear cell around the mark"); if (!near && flags[j * cols + i] && v !== M.CELL.accent) bad("accent cell lost"); if (v === M.CELL.mark) bad("mark cell outside the mask"); }
}
// inks: readable mark on any cloth, ordered tones, well-formed, deterministic; for a sweep of hues and lightnesses, greys and bad input
const cases = []; for (let h = 0; h < 360; h += 15) for (const s of [0.15, 0.5, 0.9]) for (const l of [0.12, 0.3, 0.5, 0.7, 0.9]) cases.push(hsl(h, s, l));
for (const g of [0, 23, 64, 128, 200, 250, 255]) cases.push(hex(g, g, g)); cases.push("", "nope", null, "#12");
for (const c of cases) for (const dark of [false, true]) for (const pal of [[], ["#FF6118", "#00D4FF"], ["#297A3A"]]) {
  ran++; const k = M.inks(c, pal, { dark }), tag = `${c} dark=${dark} pal=${pal.length}`;
  for (const f of ["cloth", "deep", "mid", "mark"]) if (!/^#[0-9a-f]{6}$/.test(k[f])) bad(`${tag} ${f} malformed ${k[f]}`);
  if (k.accent !== null && !/^#[0-9a-f]{6}$/.test(k.accent)) bad(`${tag} accent malformed`);
  if (T.contrast(k.mark, k.cloth) < T.MIN_CONTRAST - 1e-9) bad(`${tag} mark contrast ${T.contrast(k.mark, k.cloth).toFixed(2)}`);
  if (T.contrast(k.mid, k.cloth) < M.MID_MIN - 1e-9) bad(`${tag} mid ink does not stand out from the cloth (${T.contrast(k.mid, k.cloth).toFixed(2)})`);
  if (!(T.luminance(k.deep) < T.luminance(k.cloth)) && T.luminance(k.cloth) > 0.002) bad(`${tag} deep ink is not a step deeper than the cloth`);
  if (JSON.stringify(k) !== JSON.stringify(M.inks(c, pal, { dark }))) bad(`${tag} not deterministic`);
}
// cropFor: deterministic, inside the page, finds the busy band of a page that is flat elsewhere, keeps the top when nothing differs
for (let k = 0; k < 80; k++) {
  ran++; const total = rows + 1 + Math.floor(rnd() * 90), band = Math.floor(rnd() * (total - 6)), lum = new Float32Array(cols * total).fill(0.92);
  for (let y = band; y < Math.min(total, band + 6); y++) for (let x = 0; x < cols; x++) lum[y * cols + x] = (x + y) % 2 ? 0.05 : 0.95;
  const y0 = M.cropFor(lum, cols, total);
  if (y0 < 0 || y0 + rows > total) bad(`crop ${y0} outside a page of ${total} rows`);
  if (y0 > band || y0 + rows < Math.min(total, band + 6)) bad(`crop ${y0} misses the busy band at ${band} (page ${total})`);
  if (M.cropFor(lum, cols, total) !== y0) bad("crop not deterministic");
}
ran++; if (M.cropFor(new Float32Array(cols * 90).fill(0.5), cols, 90) !== 0) bad("a flat page should keep the top");
ran++; if (M.cropFor(new Float32Array(cols * rows).fill(0.5), cols, rows) !== 0) bad("a page one window tall starts at the top");
// rectOf and rectMask: the window holds the whole fitted mark and composes with one clear cell around it
for (let k = 0; k < 60; k++) {
  ran++; const a = new Float32Array(120 * 60), w = 10 + Math.floor(rnd() * 100), h = 6 + Math.floor(rnd() * 50);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (rnd() < 0.7) a[j * 120 + i] = 1;
  const m = M.fitMark(a, 120, 60), r = M.rectOf(m); if (!r) { bad("rectOf lost a mark"); continue; }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (m[j * cols + i] && (i < r.x0 || i >= r.x0 + r.w || j < r.y0 || j >= r.y0 + r.h)) bad("mark cell outside its window");
  const c = M.compose(M.levels(Array.from({ length: N }, rnd)), M.rectMask(r), null);
  for (let j = r.y0 - 1; j <= r.y0 + r.h; j++) for (let i = r.x0 - 1; i <= r.x0 + r.w; i++) { if (j < 0 || i < 0 || j >= rows || i >= cols) continue;
    const inside = i >= r.x0 && i < r.x0 + r.w && j >= r.y0 && j < r.y0 + r.h; if (!inside && c[j * cols + i] !== M.CELL.cloth) bad("no clear ring around the logo window"); }
}
ran++; if (M.rectOf(new Uint8Array(N)) !== null) bad("rectOf of no mark");
// draw with bareMark leaves the window unpainted; without it the mark tiles are painted
{ ran++; const r = { x0: 5, y0: 9, w: 11, h: 5 }, cells = M.compose(new Uint8Array(N).fill(M.CELL.mid), M.rectMask(r), null), ink = M.inks("#533AFD", []);
  const painted = (bare) => { const hits = []; M.draw({ set fillStyle(v) {}, fillRect: (x, y) => hits.push([x, y]) }, cells, ink, { x: 0, y: 0, cell: 10, gap: 1, bareMark: bare }); return hits; };
  const inWin = (hs) => hs.filter(([x, y]) => x / 10 >= r.x0 && x / 10 < r.x0 + r.w && y / 10 >= r.y0 && y / 10 < r.y0 + r.h).length;
  if (inWin(painted(true))) bad("bareMark painted tiles under the logo"); if (inWin(painted(false)) !== r.w * r.h) bad("mark tiles missing without bareMark"); }
// inks: the era's measured accent is used; a brand with no hue takes its signature colour as the one ink
{ ran++; const k = M.inks("#533AFD", ["#50617A", "#000000"], { accent: "#FF6118" }), a = k.accent && T.oklch(k.accent);
  if (!a || T.hueGap(a.h, T.oklch("#FF6118").h) > 6) bad(`measured accent not used: ${k.accent}`); }
{ ran++; const k = M.inks("#171717", ["#297A3A", "#4D4D4D"], { signature: "#0070F3" }), m = T.oklch(k.mid);
  if (T.hueGap(m.h, T.oklch("#0070F3").h) > 6) bad(`no-hue brand did not take its signature: mid ${k.mid}`); if (k.accent) bad("no-hue brand kept a second colour"); }
{ ran++; const k = M.inks("#171717", ["#297A3A"], {}), m = T.oklch(k.mid); if (T.hueGap(m.h, T.oklch("#297A3A").h) > 6) bad("no-hue brand without a signature should fall back to its palette colour"); }
for (const c of cases) for (const sig of [null, "#0070F3", "#E5484D", "#777777", "junk"]) { ran++; const k = M.inks(c, ["#FF6118"], { accent: "#00D4FF", signature: sig, dark: false });
  if (T.contrast(k.mark, k.cloth) < T.MIN_CONTRAST - 1e-9) bad(`${c} sig ${sig} mark contrast`); if (T.contrast(k.mid, k.cloth) < M.MID_MIN - 1e-9) bad(`${c} sig ${sig} mid does not stand out`);
  if (JSON.stringify(k) !== JSON.stringify(M.inks(c, ["#FF6118"], { accent: "#00D4FF", signature: sig, dark: false }))) bad(`${c} sig ${sig} not deterministic`); }
console.log(failed ? `mosaic: ${failed} of ${ran} failed` : `mosaic: ${ran} checks passed`); process.exit(failed ? 1 : 0);
