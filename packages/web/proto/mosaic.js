// Brand Lore mosaic cover: a brand's homepage sorted into square tiles on its cloth, with its captured mark set into them.
// Pure core (no DOM), so checks/mosaic.mjs runs it in Node; draw() needs only a 2D canvas context.
//   levels   homepage brightness per cell, ranked into bare cloth, deep ink, mid ink: the same density for every site
//   fitMark  the captured mark's alpha fitted into a centred box of cells, aspect kept
//   compose  field + mark + accent into one cell array, with one clear cell around the mark
//   inks     cloth and mark from tone.js (so the shelf stays one family), plus deep, mid and an optional accent
//   cropFor  which window of a whole page becomes the field: the busiest one, leaning to the top
//   rectOf   the cell rectangle a fitted mark fills: the window the full logo is set in, as a vector, over bare cloth
(function (root) {
  const T = root.BLTone || (typeof require !== "undefined" ? require("./tone.js") : null);
  const GRID = { cols: 21, rows: 25 }, CUT = { cloth: 0.4, deep: 0.74 }, DARK_SITE = 0.2, MARK_BOX = { w: 0.72, h: 0.44 }, MARK_ON = 0.35;
  const ACCENT = { minC: 0.1, minGap: 60, near: 30 }, MID_MIN = 2.5, CELL = { cloth: 0, deep: 1, mid: 2, mark: 3, accent: 4 }, CROP_LEAN = 0.35;

  // lum: one 0..1 value per cell. Ranked, not thresholded, so a dark page and a bright page fill the same share of tiles.
  function levels(lum) {
    const n = lum.length, idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => lum[a] - lum[b] || a - b), out = new Uint8Array(n);
    for (let r = 0; r < n; r++) { const q = n > 1 ? r / (n - 1) : 0; out[idx[r]] = q < CUT.cloth ? CELL.cloth : q < CUT.deep ? CELL.deep : CELL.mid; }
    return out;
  }
  const median = (a) => { const s = Array.from(a).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const isDarkSite = (lum) => median(lum) < DARK_SITE;

  // alpha: 0..1 coverage, aw x ah. The mark's bounding box is scaled into the centred MARK_BOX; a cell is on when enough of it is covered.
  function fitMark(alpha, aw, ah, cols = GRID.cols, rows = GRID.rows) {
    let x0 = aw, y0 = ah, x1 = -1, y1 = -1;
    for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) if (alpha[y * aw + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const mask = new Uint8Array(cols * rows); if (x1 < 0) return mask;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, maxW = Math.max(1, Math.floor(cols * MARK_BOX.w)), maxH = Math.max(1, Math.floor(rows * MARK_BOX.h));
    const s = Math.min(maxW / bw, maxH / bh), cw = Math.max(1, Math.min(maxW, Math.round(bw * s))), ch = Math.max(1, Math.min(maxH, Math.round(bh * s)));
    const ox = Math.floor((cols - cw) / 2), oy = Math.floor((rows - ch) / 2);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      const sx0 = x0 + Math.floor((cx * bw) / cw), sx1 = Math.max(sx0 + 1, x0 + Math.floor(((cx + 1) * bw) / cw)), sy0 = y0 + Math.floor((cy * bh) / ch), sy1 = Math.max(sy0 + 1, y0 + Math.floor(((cy + 1) * bh) / ch));
      let sum = 0, cnt = 0; for (let y = sy0; y < sy1 && y < ah; y++) for (let x = sx0; x < sx1 && x < aw; x++) { sum += alpha[y * aw + x]; cnt++; }
      if (cnt && sum / cnt >= MARK_ON) mask[(oy + cy) * cols + ox + cx] = 1;
    }
    return mask;
  }
  // lum: brightness of a whole page sampled at the grid's width, cols x total rows. Returns the first row of the window (rows tall)
  // with the most variance, discounted toward the bottom so the top of the page (the brand's face) wins near-ties. Deterministic.
  function cropFor(lum, cols = GRID.cols, total = Math.floor(lum.length / cols), rows = GRID.rows) {
    if (total <= rows) return 0;
    let best = 0, score = -1;
    for (let y0 = 0; y0 + rows <= total; y0++) {
      let s1 = 0, s2 = 0; const n = cols * rows;
      for (let i = y0 * cols; i < (y0 + rows) * cols; i++) { s1 += lum[i]; s2 += lum[i] * lum[i]; }
      const v = s2 / n - (s1 / n) ** 2, sc = v * (1 - CROP_LEAN * (y0 / (total - rows)));
      if (sc > score + 1e-12) { score = sc; best = y0; }
    }
    return best;
  }
  // the bounding rectangle of a fitted mark, in cells; null for no mark
  function rectOf(mask, cols = GRID.cols, rows = GRID.rows) {
    let x0 = cols, y0 = rows, x1 = -1, y1 = -1;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (mask[y * cols + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return x1 < 0 ? null : { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  // a mask that fills a rectangle: composed like a mark, it leaves the window and one clear cell around it
  function rectMask(r, cols = GRID.cols, rows = GRID.rows) { const m = new Uint8Array(cols * rows); if (r) for (let y = r.y0; y < r.y0 + r.h; y++) for (let x = r.x0; x < r.x0 + r.w; x++) m[y * cols + x] = 1; return m; }
  function markBox(cols = GRID.cols, rows = GRID.rows) { const w = Math.max(1, Math.floor(cols * MARK_BOX.w)), h = Math.max(1, Math.floor(rows * MARK_BOX.h)); return { x0: Math.floor((cols - w) / 2), y0: Math.floor((rows - h) / 2), w, h }; }

  // rgb: [r,g,b, r,g,b, ...] 0..255 per cell. A cell is an accent cell when it has real chroma close to the accent's hue.
  function accentFlags(rgb, accentHex) {
    const n = Math.floor(rgb.length / 3), out = new Uint8Array(n), a = accentHex && T.oklch(accentHex); if (!a) return out;
    const hx = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    for (let i = 0; i < n; i++) { const c = T.oklch("#" + hx(rgb[i * 3]) + hx(rgb[i * 3 + 1]) + hx(rgb[i * 3 + 2])); if (c && c.C > ACCENT.minC && T.hueGap(c.h, a.h) < ACCENT.near) out[i] = 1; }
    return out;
  }

  function compose(lv, mask, flags, cols = GRID.cols, rows = GRID.rows) {
    const n = cols * rows, cells = new Uint8Array(n);
    for (let i = 0; i < n; i++) cells[i] = mask && mask[i] ? CELL.mark : flags && flags[i] ? CELL.accent : lv[i];
    if (mask) for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { // one clear cell around the mark
      if (mask[y * cols + x]) continue; let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < rows && xx >= 0 && xx < cols && mask[yy * cols + xx]) { near = true; break; } }
      if (near) cells[y * cols + x] = CELL.cloth;
    }
    return cells;
  }

  // colour, palette: as tone.js takes them. dark: the site itself is dark, so the book binds in warm ink and the brand colour moves into the tiles.
  // opts.accent: the latest era's measured accent, tried before the palette; opts.signature: the colour the brand kept longest,
  // the one colour of a brand with no hue of its own
  function inks(colour, palette, opts) {
    const o = opts || {}, dark = !!o.dark, t = T.tone(colour, palette), src = T.oklch(colour) || { L: 0.5, C: 0, h: 0 };
    let cl = t.lch.cloth, cloth = t.hex.cloth, mark = t.hex.foil, light = t.light;
    // a dark site binds in warm ink whatever its hue (owner, 2026-12-05: warm ink like the press's darkest cloth, Linear too)
    if (dark && t.track !== "ink") { const k = T.tone("#111111", palette); cloth = k.hex.cloth; cl = k.lch.cloth; light = false; mark = T.contrast(t.hex.foil, cloth) >= T.MIN_CONTRAST && !t.light ? t.hex.foil : k.hex.foil; }
    let accent = null;
    for (const p of [o.accent, ...(palette || [])]) { const q = T.oklch(p); if (q && q.C > ACCENT.minC && (t.neutral || T.hueGap(q.h, cl.h) > ACCENT.minGap)) { accent = T.toHex(Math.max(0.6, Math.min(0.75, q.L)), Math.min(q.C, 0.19), q.h); break; } }
    // deep tiles: the cloth a step deeper, a blind deboss; mid tiles: the foil, so the field reads as stamped, not tone on tone
    const deep = T.toHex(Math.max(0.1, cl.L - 0.07), cl.C, cl.h);
    let mid = mark;
    // a dark site or a hueless brand keeps the brand's own colour in its tiles: its signature, then its accent, then its colour
    if (dark || t.neutral) { const sg = o.signature && T.oklch(o.signature), own = sg && sg.C > ACCENT.minC ? sg : src.C > ACCENT.minC ? src : null;
      if (own) mid = T.toHex(Math.max(0.58, Math.min(0.72, own.L)), Math.min(own.C, 0.17), own.h); else if (accent) mid = accent;
      if (T.contrast(mid, cloth) < MID_MIN) mid = mark; // a stone or linen cloth too close to the brand colour: the tiles take the foil
      if (mid === accent || (t.neutral && own) || (accent && T.hueGap(T.oklch(accent).h, T.oklch(mid).h) < ACCENT.near)) accent = null; } // a hueless brand's one colour is its signature: no second colour beside it
    return { cloth, deep, mid, mark, accent, dark, light, neutral: t.neutral };
  }

  // ctx: a 2D canvas context. o: { x, y, cell, gap, bareMark } in canvas pixels. Cloth cells are left bare; with bareMark so are mark
  // cells, for a full logo set over them as a vector.
  function draw(ctx, cells, ink, o, cols = GRID.cols, rows = GRID.rows) {
    const fill = [null, ink.deep, ink.mid, o.bareMark ? null : ink.mark, ink.accent || ink.mid], gap = o.gap == null ? Math.max(1, Math.round(o.cell / 11)) : o.gap;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const c = fill[cells[y * cols + x]]; if (!c) continue; ctx.fillStyle = c; ctx.fillRect(o.x + x * o.cell, o.y + y * o.cell, o.cell - gap, o.cell - gap); }
  }

  const api = { MID_MIN, levels, isDarkSite, fitMark, markBox, cropFor, rectOf, rectMask, accentFlags, compose, inks, draw, GRID, CUT, CELL, DARK_SITE, MARK_BOX, CROP_LEAN };
  root.BLMosaic = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
