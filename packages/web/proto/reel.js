// Brand Lore reel: one brand's eras woven on a wall, in the site's own type. Three uses, one drawing:
//   record(book)  the time-lapse, recorded in the visitor's browser as a portrait video (1080x1350, the feed size of X,
//                 LinkedIn and Instagram) with the brand, each era's year and chapter title and the book's address burned in
//   card(book)    the book's share card (1200x630): what a chat or a feed shows when the book's link is pasted
//   play(book, canvas)  the arrival: the reel drawn live on a page canvas, for someone who opened a shared link
// Nothing is uploaded: frames are drawn on a canvas; the video is made with MediaRecorder.
// BLReel.plan(n) is pure (the timing of a reel of n eras) and runs in Node for checks.
(function (root) {
  const INTRO = 900, WAVE = 650, FLIP = 520, OUTRO = 2600, FPS = 30;
  const CHALK = "#EFEDE8", DIM = "#9A968F", RULE = "#262627";
  // a layout: the frame, the wall's grid and where its words go
  const REEL = { W: 1080, H: 1350, wall: { x: 0, y: 150, cols: 40, rows: 25, cell: 27 } }, // the wall is 1080x675, a capture's 16:10
    CARD = { W: 1200, H: 630, wall: { x: 552, y: 0, cols: 26, rows: 26, cell: 648 / 26 } }, // the wall fills the right, bleeding off the edge
    FULL = { W: 1200, H: 630, wall: { x: 0, y: -10, cols: 48, rows: 26, cell: 25 } }, // a card whose wall is the whole image
    TALL = { W: 1080, H: 1350, wall: { x: 0, y: 0, cols: 36, rows: 45, cell: 30 } }, // a portrait reel whose wall is the whole frame
    STRATA = { W: 1080, H: 1350, wall: { x: 0, y: 130, cols: 36, rows: 30, cell: 30 }, strata: true }, // eras stacked as bands, 1080x900
    PAGES = { W: 1080, H: 1350, wall: { x: 0, y: 0, cols: 36, rows: 45, cell: 30 }, pages: true }, // the real homepages in a frame, for someone who has never seen this
    STAGE = { W: 1600, H: 1000, wall: { x: 0, y: 0, cols: 48, rows: 30, cell: 1600 / 48 }, pages: true }; // the arrival on a wide screen: the wall is the whole frame, as in the hero

  // when each era starts and how long it holds: about 11 s of eras whatever their number, each between 1.1 and 2.4 s
  function plan(n) {
    const per = Math.max(1100, Math.min(2400, 11000 / Math.max(1, n))), starts = [];
    for (let i = 0; i < n; i++) starts.push(INTRO + i * per);
    return { per, starts, outro: INTRO + n * per, total: INTRO + n * per + OUTRO };
  }
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const isDark = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ""); if (!m) return true; const v = parseInt(m[1], 16); return ((v >> 16) & 255) + ((v >> 8) & 255) + (v & 255) < 60; };

  // the best container this browser records: MP4 posts everywhere; WebM where MP4 is not offered
  function pickType() {
    if (typeof MediaRecorder === "undefined") return null;
    for (const t of ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]) if (MediaRecorder.isTypeSupported(t)) return t;
    return null;
  }
  const canRecord = () => !!pickType() && typeof HTMLCanvasElement !== "undefined" && !!HTMLCanvasElement.prototype.captureStream;

  const loadImg = (src) => new Promise((res) => { if (!src) return res(null); const i = new Image(); i.decoding = "async"; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

  // lines of words that fit a width; the last line ends in an ellipsis when words are left over
  function wrap(ctx, text, max, lines = 2) {
    const words = String(text || "").split(/\s+/).filter(Boolean), out = []; let cur = "", used = 0;
    for (const w of words) { const t = cur ? cur + " " + w : w; if (ctx.measureText(t).width <= max || !cur) { cur = t; used++; } else { out.push(cur); cur = w; used++; if (out.length === lines) { used--; break; } } }
    if (out.length < lines && cur) out.push(cur);
    if (used < words.length) { let l = out[lines - 1] || ""; while (l && ctx.measureText(l + "…").width > max) l = l.replace(/\s*\S+$/, ""); out[lines - 1] = l + "…"; }
    return out;
  }

  // book: { host, brand, url, signature, logline, eras: [{ shot, colour, when, title, change, months }] }
  const prepared = new Map();
  function prepare(book, L = REEL) {
    const key = `${book.host}|${L.wall.cols}x${L.wall.rows}${L.strata ? "|strata" : ""}${L.pages ? "|pages" : ""}`; if (prepared.has(key)) return prepared.get(key);
    const p = (async () => {
      const fonts = ["900 92px Doto", "500 44px Geist", "400 30px Geist", "400 24px 'Geist Mono'"];
      await Promise.all(fonts.map((f) => (document.fonts ? document.fonts.load(f).catch(() => null) : null)));
      const [sigil, ...ims] = await Promise.all([loadImg("assets/favicon.svg"), ...book.eras.map((e) => loadImg(e.shot))]);
      const { cols, rows } = L.wall, Wl = root.BLWall;
      const tiles = book.eras.map((e, i) => {
        const im = ims[i]; if (im && Wl) { const s = Wl.sample(im, cols, rows); return Wl.weave(s.lum, s.rgb, e.colour, book.signature); }
        const t = Wl ? Wl.ramp(e.colour, book.signature).tones : ["#111111", "#161616", "#1c1c1c"];
        return Array.from({ length: cols * rows }, (_, k) => t.at(((k * 2654435761) >>> 0) % 3)); });
      const lights = book.eras.map((e) => (Wl ? Wl.ramp(e.colour, book.signature).light : CHALK));
      let bands = null;
      if (L.strata) { const n = book.eras.length; bands = book.eras.map((e, i) => { const r0 = Math.floor((i * rows) / n), r1 = Math.floor(((i + 1) * rows) / n), br = Math.max(1, r1 - r0), im = ims[i];
        const t = im && Wl ? (() => { const s = Wl.sample(im, cols, br); return Wl.weave(s.lum, s.rgb, e.colour, book.signature); })() : Array.from({ length: cols * br }, (_, k) => (Wl ? Wl.ramp(e.colour, book.signature).tones : ["#111111"]).at(k % 3) || "#111111");
        return { r0, rows: br, tiles: t }; }); }
      // the homepages themselves, sharp (the plate, else the capture the wall is woven from)
      const pics = L.pages ? await Promise.all(book.eras.map(async (e, i) => (e.shot && (await loadImg(e.shot.replace(/-d\.(jpg|webp)/, "-p.$1")))) || ims[i])) : ims;
      return { book, sigil, tiles, lights, bands, pics, covers: new Map(), plan: plan(book.eras.length), L };
    })();
    prepared.set(key, p); return p;
  }

  // the wall at time t: era k weaves over era k-1 in a wave from the top left; before the first era, the first weaves in from black
  function wall(ctx, P, t, k) {
    const { L, tiles, lights, plan: pl } = P, { x: X, y: Y, cols, rows, cell } = L.wall, gap = Math.max(1.5, cell * 0.075), s = cell - gap, r = Math.min(3, s * 0.12);
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const i = cy * cols + cx, x = X + cx * cell + gap / 2, y = Y + cy * cell + gap / 2, d = ((cx / cols) * 0.6 + (cy / rows) * 0.4) * WAVE;
      let col, hh = s, flash = 0;
      if (k < 0) { const p = clamp((t - 120 - d) / FLIP); if (p <= 0.5) continue; const e = ease(p), c = Math.abs(Math.cos(e * Math.PI)); col = tiles[0][i]; hh = Math.max(0.5, s * c); flash = c < 0.5 ? (0.5 - c) * 0.9 : 0; }
      else { const p = k === 0 ? 1 : clamp((t - pl.starts[k] - d) / FLIP);
        if (p >= 1) col = tiles[k][i]; else if (p <= 0) col = tiles[k - 1][i];
        else { const e = ease(p), c = Math.abs(Math.cos(e * Math.PI)); col = e < 0.5 ? tiles[k - 1][i] : tiles[k][i]; hh = Math.max(0.5, s * c); flash = c < 0.5 ? (0.5 - c) * 0.9 : 0; } }
      if (!col) continue;
      ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x, y + (s - hh) / 2, s, hh, Math.min(r, hh / 2)); ctx.fill();
      if (flash > 0) { ctx.globalAlpha = flash; ctx.fillStyle = lights[Math.max(0, k)] || CHALK; ctx.fill(); ctx.globalAlpha = 1; }
    }
  }
  // the era strip: one segment per era, as long as it lasted; the one on the wall outlined in chalk
  function strip(ctx, eras, x0, y, w, hgt, k, all) {
    const months = eras.map((e) => Math.max(1, e.months || 1)), sum = months.reduce((a, b) => a + b, 0), gap = Math.max(3, hgt * 0.4); let x = x0;
    eras.forEach((e, i) => { const sw = Math.max(hgt * 0.6, (months[i] / sum) * (w - gap * (eras.length - 1))), on = i === k, dark = isDark(e.colour);
      ctx.globalAlpha = all || i <= k ? 1 : 0.32; ctx.fillStyle = dark ? "#0b0b0b" : e.colour; ctx.beginPath(); ctx.roundRect(x, y, sw, hgt, hgt / 2); ctx.fill();
      if (dark || on) { ctx.lineWidth = on ? Math.max(2, hgt * 0.2) : 1.5; ctx.strokeStyle = on ? CHALK : "rgba(239,237,232,.34)"; ctx.stroke(); }
      x += sw + gap; });
    ctx.globalAlpha = 1;
  }
  // what changed in this era: a short "old → new" in mono capitals, a longer note as a quiet sentence on up to two lines
  function change(ctx, text, x, y, w, mono, sans) { if (!text) return; const t = String(text);
    if (t.length <= 44) { ctx.font = `400 ${mono}px 'Geist Mono'`; ctx.fillStyle = DIM; ctx.fillText(t.toUpperCase(), x, y); return; }
    ctx.font = `400 ${sans}px Geist`; ctx.fillStyle = DIM; wrap(ctx, t, w, 2).forEach((l, j) => ctx.fillText(l, x, y + j * sans * 1.32)); }
  const head = (ctx, P, x, y, size) => { if (P.sigil) ctx.drawImage(P.sigil, x, y - size * 0.82, size, size); ctx.fillStyle = CHALK; ctx.font = `900 ${Math.round(size * 0.87)}px Doto`; ctx.fillText("Brand Lore", x + size * 1.35, y); };
  // the mark and the name, in the middle of a frame: the last thing a video says
  const sign = (ctx, P, cx, y, size) => { ctx.font = `900 ${Math.round(size * 0.87)}px Doto`; head(ctx, P, cx - (size * 1.35 + ctx.measureText("Brand Lore").width) / 2, y, size); };
  const years = (b) => { const a = String(b.eras[0].when || "").slice(-4), z = String(b.eras[b.eras.length - 1].when || "").slice(-4); return a && z && a !== z ? `${a}–${z}` : a; };
  const bare = (u) => String(u || "").replace(/^https?:\/\//, "").replace(/\/$/, "");

  // the portrait reel's frame at time t (ms): deterministic, so a preview, the arrival and the recording draw the same reel
  function draw(ctx, P, t) {
    const { book, plan: pl, L } = P, n = book.eras.length, M = 60;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    let k = -1; for (let i = 0; i < n; i++) if (t >= pl.starts[i]) k = i;
    const outro = t >= pl.outro ? clamp((t - pl.outro) / 600) : 0;
    wall(ctx, P, t, k);
    const wy = L.wall.y, wh = L.wall.rows * L.wall.cell, g = ctx.createLinearGradient(0, wy + wh * 0.55, 0, wy + wh); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.85)");
    ctx.fillStyle = g; ctx.fillRect(0, wy, L.W, wh); if (outro) { ctx.fillStyle = `rgba(0,0,0,${0.4 * outro})`; ctx.fillRect(0, wy, L.W, wh); }
    head(ctx, P, M, 89, 46); ctx.font = "400 22px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.textAlign = "right"; ctx.fillText("A TIME MACHINE FOR BRANDS", L.W - M, 84); ctx.textAlign = "left";
    const y0 = wy + wh + 92;
    ctx.fillStyle = CHALK; ctx.font = "900 92px Doto"; ctx.fillText(book.brand, M, y0);
    const bw = ctx.measureText(book.brand).width; ctx.font = "400 24px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText(`${book.host.toUpperCase()} · ${n} ERA${n === 1 ? "" : "S"}`, M + bw + 26, y0 - 8);
    if (!outro && k >= 0) {
      const e = book.eras[k]; ctx.globalAlpha = clamp((t - pl.starts[k] - 120) / 320);
      ctx.font = "400 24px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText(`${String(k + 1).padStart(2, "0")} / ${String(n).padStart(2, "0")} · ${String(e.when || "").toUpperCase()}`, M, y0 + 66);
      ctx.font = "500 46px Geist"; ctx.fillStyle = CHALK; wrap(ctx, e.title, L.W - 2 * M, 2).forEach((l, j) => ctx.fillText(l, M, y0 + 128 + j * 56));
      change(ctx, e.change, M, y0 + 246, L.W - 2 * M, 24, 30);
      ctx.globalAlpha = 1;
    } else if (outro) {
      ctx.globalAlpha = outro; ctx.font = "500 46px Geist"; ctx.fillStyle = CHALK;
      wrap(ctx, `Every homepage ${book.brand} ever had, bound into a book.`, L.W - 2 * M, 2).forEach((l, j) => ctx.fillText(l, M, y0 + 86 + j * 56));
      ctx.font = "400 24px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText("READ IT, OR MAKE ONE FOR ANY BRAND. FREE AND OPEN SOURCE.", M, y0 + 208); ctx.globalAlpha = 1;
    }
    const ty = L.H - 92; strip(ctx, book.eras, M, ty, L.W - 2 * M, 14, outro ? -1 : k, !!outro);
    ctx.font = "400 22px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText(String(book.eras[0].when || "").slice(-4), M, ty + 52);
    ctx.textAlign = "right"; ctx.fillStyle = outro ? CHALK : DIM; ctx.fillText(bare(book.shown || book.url), L.W - M, ty + 52); ctx.textAlign = "left";
  }

  // one era's homepage cover-fitted to w x h, from the top of the page; a missing capture says so
  function cover(P, i, w, h) { const key = `${i}|${w}x${h}`; if (P.covers.has(key)) return P.covers.get(key);
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"), im = P.pics[i];
    if (im) { const z = Math.max(w / im.naturalWidth, h / im.naturalHeight), sw = w / z, sh = h / z; x.drawImage(im, (im.naturalWidth - sw) / 2, 0, sw, sh, 0, 0, w, h); }
    else { x.fillStyle = "#0d0d0e"; x.fillRect(0, 0, w, h); x.fillStyle = DIM; x.font = "400 22px 'Geist Mono'"; x.textAlign = "center"; x.fillText("THIS HOMEPAGE WAS NOT KEPT", w / 2, h / 2); }
    P.covers.set(key, c); return c; }
  // a browser window holding the real homepage of era k; at each new era the page turns over tile by tile into the next one
  function pageFrame(ctx, P, t, k, X, Y, w, h) {
    const { book, plan: pl, lights } = P, bar = 46, cols = Math.round(w / 34), rows = Math.round(h / 34), cw = w / cols, ch = h / rows, i1 = Math.max(0, k);
    ctx.save(); ctx.beginPath(); ctx.roundRect(X, Y, w, bar + h, 14); ctx.clip();
    ctx.fillStyle = "#161617"; ctx.fillRect(X, Y, w, bar); ctx.fillStyle = "#000"; ctx.fillRect(X, Y + bar, w, h);
    for (let j = 0; j < 3; j++) { ctx.fillStyle = "#3a3a3c"; ctx.beginPath(); ctx.arc(X + 26 + j * 20, Y + bar / 2, 5.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.textAlign = "left"; ctx.font = "400 19px 'Geist Mono'"; ctx.fillStyle = "#CFCDC7"; ctx.fillText(book.host, X + 96, Y + bar / 2 + 7);
    ctx.textAlign = "right"; ctx.fillStyle = CHALK; ctx.fillText(String(book.eras[i1].when || "").toUpperCase(), X + w - 20, Y + bar / 2 + 7); ctx.textAlign = "left";
    const y0 = Y + bar, start = k <= 0 ? 120 : pl.starts[k], prev = k > 0 ? cover(P, k - 1, w, h) : null, cur = cover(P, i1, w, h);
    if (t - start > WAVE + FLIP) ctx.drawImage(cur, X, y0);
    else for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const p = clamp((t - start - ((cx / cols) * 0.6 + (cy / rows) * 0.4) * WAVE) / FLIP); let src = cur, hh = ch, c = 1;
      if (p <= 0) src = prev; else if (p < 1) { const e = ease(p); c = Math.abs(Math.cos(e * Math.PI)); src = e < 0.5 ? prev : cur; hh = Math.max(0.5, ch * c); }
      if (!src) continue; const dx = X + cx * cw, dy = y0 + cy * ch + (ch - hh) / 2;
      ctx.drawImage(src, cx * cw, cy * ch, cw, ch, dx, dy, cw + 0.5, hh);
      if (c < 0.5) { ctx.globalAlpha = (0.5 - c) * 0.8; ctx.fillStyle = lights[i1] || CHALK; ctx.fillRect(dx, dy, cw, hh); ctx.globalAlpha = 1; } }
    ctx.restore(); ctx.strokeStyle = "rgba(239,237,232,.24)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(X, Y, w, bar + h, 14); ctx.stroke();
  }
  const versions = (b) => `${b.eras.length} VERSION${b.eras.length === 1 ? "" : "S"} · ${years(b)} · FROM THE INTERNET ARCHIVE`;
  const eraLine = (e, k, n) => `${String(e.when || "").toUpperCase().slice(0, 3)} · VERSION ${k + 1} OF ${n}`;

  // "pages", portrait: the logo, the brand, each era's real homepage in a window, and its year. It ends on the logo and the book's address
  function drawPages(ctx, P, t) {
    const { book, plan: pl, L } = P, n = book.eras.length, M = 64, k = eraAt(pl, n, t), outro = t >= pl.outro ? clamp((t - pl.outro) / 600) : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    wall(ctx, P, t, k); ctx.fillStyle = "rgba(0,0,0,.76)"; ctx.fillRect(0, 0, L.W, L.H);
    head(ctx, P, M, 138, 84);
    const fw = 952, fh = 595, fy = 218; pageFrame(ctx, P, t, outro ? n - 1 : k, M, fy, fw, fh);
    const by = fy + 46 + fh, yr = String(book.eras[Math.max(0, Math.min(k, n - 1))].when || "").slice(-4); // by: the window's foot
    fitFont(ctx, book.brand, L.W - 2 * M, 132, 64); ctx.fillStyle = CHALK; ctx.fillText(book.brand, M - 6, by + 150);
    ctx.font = "900 132px Doto"; ctx.fillStyle = "#B9B6AF"; ctx.fillText(yr, M - 6, by + 296);
    strip(ctx, book.eras, M, L.H - 92, L.W - 2 * M, 16, outro ? -1 : k, !!outro);
    if (outro) { ctx.globalAlpha = outro; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H); sign(ctx, P, L.W / 2, L.H / 2 + 20, 150);
      const u = bare(book.shown || book.url); ctx.textAlign = "center"; fitFont(ctx, u, L.W - 2 * M, 30, 18, "400 {}px 'Geist Mono'"); ctx.fillStyle = "#B9B6AF"; ctx.fillText(u, L.W / 2, L.H / 2 + 110); ctx.textAlign = "left"; ctx.globalAlpha = 1; }
  }

  // the wide arrival: the same telling on a laptop, the words on the left and the real homepage in its window on the right
  function drawStage(ctx, P, t) {
    const { book, plan: pl, L } = P, n = book.eras.length, M = 72, CW = 590, k = eraAt(pl, n, t), outro = t >= pl.outro ? clamp((t - pl.outro) / 600) : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    wall(ctx, P, t, k); ctx.fillStyle = "rgba(0,0,0,.72)"; ctx.fillRect(0, 0, L.W, L.H);
    head(ctx, P, M, 96, 40);
    fitFont(ctx, `How ${book.brand}’s homepage changed`, CW, 46, 30, "500 {}px Geist"); ctx.fillStyle = CHALK; ctx.fillText(`How ${book.brand}’s homepage changed`, M, 262);
    ctx.font = "400 19px 'Geist Mono'"; ctx.fillStyle = "#B9B6AF"; ctx.fillText(versions(book), M, 302);
    pageFrame(ctx, P, t, outro ? n - 1 : k, L.W - M - 816, 208, 816, 510);
    if (!outro && k >= 0) { const e = book.eras[k], a = clamp((t - pl.starts[k] - 100) / 300);
      ctx.font = "900 176px Doto"; ctx.fillStyle = CHALK; ctx.fillText(String(e.when || "").slice(-4), M - 6, 540);
      ctx.font = "400 21px 'Geist Mono'"; ctx.fillStyle = "#B9B6AF"; ctx.fillText(eraLine(e, k, n), M, 590);
      ctx.globalAlpha = a; ctx.font = "500 46px Geist"; ctx.fillStyle = CHALK; const tl = wrap(ctx, e.title, CW, 2); tl.forEach((l, j) => ctx.fillText(l, M, 660 + j * 56));
      change(ctx, e.change, M, 660 + tl.length * 56 + 4, CW, 20, 24); ctx.globalAlpha = 1; }
    else if (outro) { ctx.globalAlpha = outro; ctx.font = "500 56px Geist"; ctx.fillStyle = CHALK; wrap(ctx, `Brand Lore bound all ${n} into a book.`, CW, 3).forEach((l, j) => ctx.fillText(l, M, 480 + j * 66));
      ctx.font = "400 21px 'Geist Mono'"; ctx.fillStyle = "#B9B6AF"; ctx.fillText("OPEN IT TO READ WHY EACH ONE CHANGED", M, 700); ctx.globalAlpha = 1; }
    strip(ctx, book.eras, M, L.H - 82, L.W - 2 * M, 12, outro ? -1 : k, !!outro);
    ctx.font = "400 20px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText(String(book.eras[0].when || "").slice(-4), M, L.H - 36);
    ctx.textAlign = "right"; ctx.fillText(String(book.eras[n - 1].when || "").slice(-4), L.W - M, L.H - 36); ctx.textAlign = "left";
  }

  // the share card: the book's last era woven on the right, its name, years and logline on the left
  function drawCard(ctx, P) {
    const { book, L } = P, n = book.eras.length, M = 56, colW = L.wall.x - M - 40;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    wall(ctx, P, 1e9, n - 1);
    const g = ctx.createLinearGradient(L.wall.x - 2, 0, L.wall.x + 150, 0); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.fillRect(L.wall.x - 2, 0, 152, L.H);
    head(ctx, P, M, 82, 38);
    let size = 104; ctx.font = `900 ${size}px Doto`; while (ctx.measureText(book.brand).width > colW && size > 56) { size -= 4; ctx.font = `900 ${size}px Doto`; }
    ctx.fillStyle = CHALK; ctx.fillText(book.brand, M - 4, 236);
    ctx.font = "400 21px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText(`${book.host.toUpperCase()} · ${n} ERA${n === 1 ? "" : "S"} · ${years(book)}`, M, 282);
    ctx.font = "400 27px Geist"; ctx.fillStyle = "#cfcdc7"; wrap(ctx, book.logline || `Every homepage ${book.brand} ever had, bound into a book.`, colW, 4).forEach((l, j) => ctx.fillText(l, M, 340 + j * 37));
    strip(ctx, book.eras, M, L.H - 74, colW, 12, -1, true);
    ctx.font = "400 18px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText("READ THE BOOK →", M, L.H - 30);
  }

  // tiles chosen per cell: pick(cx, cy) gives a colour or nothing
  function tilesBy(ctx, L, pick) {
    const { x: X, y: Y, cols, rows, cell } = L.wall, gap = Math.max(1.5, cell * 0.075), s = cell - gap, r = Math.min(3, s * 0.12);
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) { const c = pick(cx, cy); if (!c) continue; ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(X + cx * cell + gap / 2, Y + cy * cell + gap / 2, s, s, r); ctx.fill(); }
  }
  const fitFont = (ctx, text, max, size, min, face = "900 {}px Doto") => { let z = size; ctx.font = face.replace("{}", z); while (ctx.measureText(text).width > max && z > min) { z -= 4; ctx.font = face.replace("{}", z); } return z; };
  const eraBand = (cx, cols, n) => Math.min(n - 1, Math.floor((cx * n) / cols));
  // the foot every full-bleed card shares: the name, large, and the eras as a strip of colour. No other words: a chat shows a card small,
  // with the link's own title under it (Apple asks for pictures without text, TN3156)
  function foot(ctx, P, M) {
    const { book, L } = P; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; const y = L.H - 46;
    fitFont(ctx, book.brand, L.W - 2 * M, 150, 72); const drop = ctx.measureText(book.brand).actualBoundingBoxDescent || 0;
    ctx.fillStyle = CHALK; ctx.fillText(book.brand, M - 6, y - 34 - Math.max(drop, 8)); strip(ctx, book.eras, M, y - 12, L.W - 2 * M, 12, -1, true);
  }
  // A, "wall": the book's last era woven edge to edge, the name set low on a shade
  function cardWall(ctx, P) {
    const { book, tiles, L } = P, n = book.eras.length, M = 56;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    tilesBy(ctx, L, (cx, cy) => tiles[n - 1][cy * L.wall.cols + cx]);
    let g = ctx.createLinearGradient(0, L.H * 0.35, 0, L.H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.6, "rgba(0,0,0,.78)"); g.addColorStop(1, "rgba(0,0,0,.95)"); ctx.fillStyle = g; ctx.fillRect(0, 0, L.W, L.H);
    g = ctx.createLinearGradient(0, 0, 0, 230); g.addColorStop(0, "rgba(0,0,0,.88)"); g.addColorStop(0.55, "rgba(0,0,0,.62)"); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, L.W, 230);
    head(ctx, P, M, 112, 72); foot(ctx, P, M);
  }
  // B, "eras": every era side by side, each band woven from its own homepage, so the whole history reads left to right
  function cardEras(ctx, P, label) {
    const { book, tiles, L } = P, n = book.eras.length, M = 56, cols = L.wall.cols;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    tilesBy(ctx, L, (cx, cy) => tiles[eraBand(cx, cols, n)][cy * cols + cx]);
    if (label) { ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.fillRect(0, 0, L.W, L.H); }
    let g = ctx.createLinearGradient(0, 0, 0, 96); g.addColorStop(0, "rgba(0,0,0,.8)"); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, L.W, 96);
    // each band's year at its top, and a hairline where one era hands over to the next
    ctx.font = "400 15px 'Geist Mono'"; ctx.textBaseline = "alphabetic"; let shown = "";
    for (let i = 0; i < n; i++) { const x0 = Math.ceil((i * cols) / n) * L.wall.cell, yr = String(book.eras[i].when || "").slice(-4);
      if (i) { ctx.fillStyle = "rgba(0,0,0,.9)"; ctx.fillRect(x0 - 2, 0, 3, L.H); }
      if (n <= 14 && yr !== shown) { shown = yr; ctx.fillStyle = i === n - 1 ? CHALK : "#CFCDC7"; ctx.fillText(yr, x0 + 10, 30); } }
    if (label) { // C, "label": a black plate in the middle, like a record's label
      const w = 560, hh = 270, x = (L.W - w) / 2, y = (L.H - hh) / 2;
      ctx.fillStyle = "#000"; ctx.beginPath(); ctx.roundRect(x, y, w, hh, 18); ctx.fill(); ctx.strokeStyle = "rgba(239,237,232,.18)"; ctx.lineWidth = 1.5; ctx.stroke();
      if (P.sigil) ctx.drawImage(P.sigil, x + 32, y + 30, 26, 26); ctx.font = "900 22px Doto"; ctx.fillStyle = DIM; ctx.fillText("Brand Lore", x + 68, y + 50);
      fitFont(ctx, book.brand, w - 64, 104, 56); ctx.fillStyle = CHALK; ctx.fillText(book.brand, x + 28, y + 160);
      ctx.font = "400 17px 'Geist Mono'"; ctx.fillStyle = "#CFCDC7"; ctx.fillText(`${book.host.toUpperCase()} · ${n} ERA${n === 1 ? "" : "S"} · ${years(book)}`, x + 32, y + 200);
      strip(ctx, book.eras, x + 32, y + hh - 46, w - 64, 10, -1, true); return; }
    g = ctx.createLinearGradient(0, L.H * 0.42, 0, L.H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.6, "rgba(0,0,0,.8)"); g.addColorStop(1, "rgba(0,0,0,.95)"); ctx.fillStyle = g; ctx.fillRect(0, 0, L.W, L.H);
    head(ctx, P, L.W - M - 190, L.H - 82, 26); foot(ctx, P, M);
  }

  const eraAt = (pl, n, t) => { let k = -1; for (let i = 0; i < n; i++) if (t >= pl.starts[i]) k = i; return k; };
  const meta = (b) => `${b.host.toUpperCase()} · ${b.eras.length} ERA${b.eras.length === 1 ? "" : "S"}`;
  function shadeY(ctx, W, y0, y1, a0, a1) { const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, `rgba(0,0,0,${a0})`); g.addColorStop(1, `rgba(0,0,0,${a1})`); ctx.fillStyle = g; ctx.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); }
  const outroWords = (ctx, book, x, y, w, size, align = "left") => { ctx.textAlign = align; ctx.font = `500 ${size}px Geist`; ctx.fillStyle = CHALK;
    const ls = wrap(ctx, `Every homepage ${book.brand} ever had, bound into a book.`, w, 3); ls.forEach((l, j) => ctx.fillText(l, x, y + j * size * 1.18)); ctx.textAlign = "left"; return y + ls.length * size * 1.18; };

  // A, "full": the wall fills the frame; the brand, the era's date, title and change sit low on a shade
  function drawFull(ctx, P, t) {
    const { book, plan: pl, L } = P, n = book.eras.length, M = 64, k = eraAt(pl, n, t), outro = t >= pl.outro ? clamp((t - pl.outro) / 600) : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    wall(ctx, P, t, k); shadeY(ctx, L.W, 640, L.H, 0, 0.94); shadeY(ctx, L.W, 160, 0, 0, 0.7);
    if (outro) { ctx.fillStyle = `rgba(0,0,0,${0.45 * outro})`; ctx.fillRect(0, 0, L.W, L.H); }
    head(ctx, P, M, 92, 36);
    if (k >= 0 && !outro) { ctx.font = "400 22px 'Geist Mono'"; ctx.fillStyle = "#CFCDC7"; ctx.textAlign = "right"; ctx.fillText(`${String(k + 1).padStart(2, "0")} / ${String(n).padStart(2, "0")}`, L.W - M, 86); ctx.textAlign = "left"; }
    fitFont(ctx, book.brand, L.W - 2 * M, 104, 60); ctx.fillStyle = CHALK; ctx.fillText(book.brand, M - 4, 896 - 24 - (ctx.measureText(book.brand).actualBoundingBoxDescent || 0));
    if (!outro && k >= 0) { const e = book.eras[k]; ctx.globalAlpha = clamp((t - pl.starts[k] - 120) / 320);
      ctx.font = "400 24px 'Geist Mono'"; ctx.fillStyle = "#CFCDC7"; ctx.fillText(String(e.when || "").toUpperCase(), M, 920);
      ctx.font = "500 56px Geist"; ctx.fillStyle = CHALK; const tl = wrap(ctx, e.title, L.W - 2 * M, 2); tl.forEach((l, j) => ctx.fillText(l, M, 994 + j * 64));
      change(ctx, e.change, M, 994 + tl.length * 64 + 8, L.W - 2 * M, 24, 28); ctx.globalAlpha = 1; }
    else if (outro) { ctx.globalAlpha = outro; outroWords(ctx, book, M, 960, L.W - 2 * M, 54); ctx.globalAlpha = 1; }
    strip(ctx, book.eras, M, L.H - 104, L.W - 2 * M, 12, outro ? -1 : k, !!outro);
    ctx.font = "400 22px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText(meta(book), M, L.H - 52); ctx.textAlign = "right"; ctx.fillStyle = outro ? CHALK : DIM; ctx.fillText(bare(book.shown || book.url), L.W - M, L.H - 52); ctx.textAlign = "left";
  }

  // B, "strata": each era weaves its own band, top to bottom, so the history piles up like layers; the frame ends as the whole history
  function drawStrata(ctx, P, t) {
    const { book, plan: pl, L, bands, lights } = P, n = book.eras.length, M = 64, k = eraAt(pl, n, t), outro = t >= pl.outro ? clamp((t - pl.outro) / 600) : 0;
    const { x: X, y: Y, cols, cell } = L.wall, gap = Math.max(1.5, cell * 0.075), s = cell - gap, r = Math.min(3, s * 0.12);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    for (let i = 0; i <= Math.min(k, n - 1); i++) { const b = bands[i], start = pl.starts[i];
      for (let cy = 0; cy < b.rows; cy++) for (let cx = 0; cx < cols; cx++) { const p = clamp((t - start - ((cx / cols) * 0.75 + (cy / Math.max(1, b.rows)) * 0.25) * WAVE) / FLIP); if (p <= 0.5) continue;
        const e = ease(p), c = Math.abs(Math.cos(e * Math.PI)), hh = Math.max(0.5, s * c), x = X + cx * cell + gap / 2, y = Y + (b.r0 + cy) * cell + gap / 2;
        ctx.fillStyle = b.tiles[cy * cols + cx]; ctx.beginPath(); ctx.roundRect(x, y + (s - hh) / 2, s, hh, Math.min(r, hh / 2)); ctx.fill();
        if (c < 0.5) { ctx.globalAlpha = (0.5 - c) * 0.9; ctx.fillStyle = lights[i] || CHALK; ctx.fill(); ctx.globalAlpha = 1; } }
      const by = Y + b.r0 * cell, bh = b.rows * cell, cur = i === k && !outro;
      if (!cur && !outro) { ctx.fillStyle = "rgba(0,0,0,.5)"; ctx.fillRect(X, by, cols * cell, bh); }
      if (i) { ctx.fillStyle = "#000"; ctx.fillRect(X, by - 2, cols * cell, 3); }
      // the band's year on a black tab at its left
      // the month and year, in mono capitals: two eras can begin in the same year
      const yr = String(book.eras[i].when || "").toUpperCase(), fz = Math.max(15, Math.min(22, bh * 0.3)); ctx.font = `400 ${fz}px 'Geist Mono'`; const tw = ctx.measureText(yr).width;
      ctx.globalAlpha = clamp((t - start - 200) / 300); ctx.fillStyle = "rgba(0,0,0,.84)"; ctx.beginPath(); ctx.roundRect(X + 18, by + (bh - fz * 1.9) / 2, tw + 24, fz * 1.9, 5); ctx.fill();
      ctx.fillStyle = cur || outro ? CHALK : "#9A968F"; ctx.fillText(yr, X + 30, by + bh / 2 + fz * 0.36); ctx.globalAlpha = 1; }
    head(ctx, P, M, 84, 36); ctx.font = "400 20px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.textAlign = "right"; ctx.fillText("A TIME MACHINE FOR BRANDS", L.W - M, 78); ctx.textAlign = "left";
    const y0 = Y + L.wall.rows * cell; fitFont(ctx, book.brand, 640, 84, 52); ctx.fillStyle = CHALK; ctx.fillText(book.brand, M - 4, y0 + 96);
    const bw = ctx.measureText(book.brand).width; ctx.font = "400 22px 'Geist Mono'"; ctx.fillStyle = DIM; ctx.fillText(meta(book), M + bw + 22, y0 + 88);
    if (!outro && k >= 0) { const e = book.eras[k]; ctx.globalAlpha = clamp((t - pl.starts[k] - 120) / 320); ctx.font = "500 44px Geist"; ctx.fillStyle = CHALK;
      wrap(ctx, `${e.title}`, L.W - 2 * M, 2).forEach((l, j) => ctx.fillText(l, M, y0 + 162 + j * 52)); ctx.globalAlpha = 1; }
    else if (outro) { ctx.globalAlpha = outro; outroWords(ctx, book, M, y0 + 162, L.W - 2 * M, 40); ctx.globalAlpha = 1; }
    ctx.font = "400 20px 'Geist Mono'"; ctx.fillStyle = outro ? CHALK : DIM; ctx.textAlign = "right"; ctx.fillText(bare(book.shown || book.url), L.W - M, L.H - 36); ctx.textAlign = "left";
  }

  // C, "year": the wall fills the frame and one big year turns over with each era, the chapter under it
  function drawYear(ctx, P, t) {
    const { book, plan: pl, L } = P, n = book.eras.length, M = 64, k = eraAt(pl, n, t), outro = t >= pl.outro ? clamp((t - pl.outro) / 600) : 0, cx = L.W / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#000"; ctx.fillRect(0, 0, L.W, L.H);
    wall(ctx, P, t, k);
    const g = ctx.createRadialGradient(cx, 760, 60, cx, 760, 640); g.addColorStop(0, "rgba(0,0,0,.82)"); g.addColorStop(1, "rgba(0,0,0,.25)"); ctx.fillStyle = g; ctx.fillRect(0, 0, L.W, L.H);
    shadeY(ctx, L.W, 200, 0, 0, 0.75); shadeY(ctx, L.W, L.H - 240, L.H, 0, 0.9);
    if (outro) { ctx.fillStyle = `rgba(0,0,0,${0.4 * outro})`; ctx.fillRect(0, 0, L.W, L.H); }
    head(ctx, P, M, 84, 34); ctx.textAlign = "center"; fitFont(ctx, book.brand, L.W - 2 * M, 96, 56); ctx.fillStyle = CHALK; ctx.fillText(book.brand, cx, 300);
    const drop = ctx.measureText(book.brand).actualBoundingBoxDescent || 0; ctx.font = "400 22px 'Geist Mono'"; ctx.fillStyle = "#CFCDC7"; ctx.fillText(meta(book), cx, 300 + drop + 22 + 22);
    if (!outro && k >= 0) { const e = book.eras[k], yr = String(e.when || "").slice(-4), p = clamp((t - pl.starts[k]) / 420), q = ease(p), prev = k ? String(book.eras[k - 1].when || "").slice(-4) : "";
      ctx.save(); ctx.beginPath(); ctx.rect(0, 520, L.W, 300); ctx.clip(); ctx.font = "900 250px Doto"; ctx.fillStyle = CHALK;
      if (prev && prev !== yr && q < 1) { ctx.globalAlpha = 1 - q; ctx.fillText(prev, cx, 770 - q * 220); }
      ctx.globalAlpha = prev && prev !== yr ? q : 1; ctx.fillText(yr, cx, 770 + (prev && prev !== yr ? (1 - q) * 220 : 0)); ctx.restore(); ctx.globalAlpha = 1;
      ctx.globalAlpha = clamp((t - pl.starts[k] - 200) / 320); ctx.font = "400 24px 'Geist Mono'"; ctx.fillStyle = "#CFCDC7"; ctx.fillText(String(e.when || "").toUpperCase().slice(0, 3) + ` · ERA ${k + 1} OF ${n}`, cx, 846);
      ctx.font = "500 50px Geist"; ctx.fillStyle = CHALK; wrap(ctx, e.title, L.W - 2 * M - 80, 2).forEach((l, j) => ctx.fillText(l, cx, 922 + j * 60)); ctx.globalAlpha = 1; }
    else if (outro) { ctx.globalAlpha = outro; outroWords(ctx, book, cx, 700, L.W - 2 * M - 60, 56, "center"); ctx.globalAlpha = 1; }
    ctx.textAlign = "left"; strip(ctx, book.eras, cx - 300, L.H - 112, 600, 12, outro ? -1 : k, !!outro);
    ctx.textAlign = "center"; ctx.font = "400 22px 'Geist Mono'"; ctx.fillStyle = outro ? CHALK : DIM; ctx.fillText(bare(book.shown || book.url), cx, L.H - 56); ctx.textAlign = "left";
  }
  const REELS = { split: [REEL, draw], full: [TALL, drawFull], strata: [STRATA, drawStrata], year: [TALL, drawYear], pages: [PAGES, drawPages] };

  const frame = (L) => { const cv = document.createElement("canvas"); cv.width = L.W; cv.height = L.H; return cv; };

  // the time-lapse, recorded in real time; onFrame(canvas, 0..1) lets a page show it as it records. Resolves { blob, type, ext }.
  async function record(book, { onFrame, signal, style = "pages" } = {}) {
    const type = pickType(); if (!type) throw new Error("This browser cannot record video");
    const [L, draw] = REELS[style] || REELS.split, P = await prepare(book, L), cv = frame(L), ctx = cv.getContext("2d"); draw(ctx, P, 0);
    const stream = cv.captureStream(FPS), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }), parts = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
    const done = new Promise((res) => { rec.onstop = res; });
    rec.start(250); const t0 = performance.now();
    await new Promise((res) => { const tick = () => { const t = performance.now() - t0; if (signal && signal.aborted) return res();
      draw(ctx, P, Math.min(t, P.plan.total)); if (onFrame) onFrame(cv, Math.min(1, t / P.plan.total));
      if (t >= P.plan.total + 200) return res(); requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    rec.stop(); await done; stream.getTracks().forEach((x) => x.stop());
    if (signal && signal.aborted) throw new DOMException("stopped", "AbortError");
    const base = type.split(";")[0]; return { blob: new Blob(parts, { type: base }), type: base, ext: base === "video/mp4" ? "mp4" : "webm", canvas: cv };
  }

  // the arrival: the reel drawn live on a page canvas, portrait (1080x1350) or, with wide, the full-frame stage (1600x1000); css scales it; resolves when it ends or is stopped
  async function play(book, cv, { signal, still, wide, style = "pages" } = {}) {
    const [L, fn] = wide ? [STAGE, drawStage] : REELS[style] || REELS.pages, P = await prepare(book, L), ctx = cv.getContext("2d"); cv.width = L.W; cv.height = L.H;
    if (still) { fn(ctx, P, P.plan.outro - 1); return; }
    const t0 = performance.now();
    await new Promise((res) => { const tick = () => { const t = performance.now() - t0; if (signal && signal.aborted) return res(); fn(ctx, P, Math.min(t, P.plan.total)); if (t >= P.plan.total) return res(); requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  }

  // the site's own card, for every page that is not a book: the logo, large, on one era of one book's wall (when: that era's month)
  async function main(book, when, cv) {
    const P = await prepare(book, FULL), L = FULL, c = cv || frame(L); c.width = L.W; c.height = L.H; const x = c.getContext("2d"), i = book.eras.findIndex((e) => e.when === when), T = P.tiles[i < 0 ? book.eras.length - 1 : i];
    x.fillStyle = "#000"; x.fillRect(0, 0, L.W, L.H); tilesBy(x, L, (cx, cy) => T[cy * L.wall.cols + cx]);
    const g = x.createRadialGradient(L.W / 2, 0, 40, L.W / 2, 0, 620); g.addColorStop(0, "rgba(0,0,0,.84)"); g.addColorStop(0.55, "rgba(0,0,0,.7)"); g.addColorStop(1, "rgba(0,0,0,.05)");
    x.save(); x.translate(0, L.H / 2); x.scale(1, 0.62); x.fillStyle = g; x.fillRect(0, -L.H, L.W, 2 * L.H); x.restore();
    x.textAlign = "left"; x.textBaseline = "alphabetic"; sign(x, P, L.W / 2, 330, 160); x.font = "900 44px Doto"; x.textAlign = "center"; x.fillText("Every brand has lore. Read it.", L.W / 2, 430);
    return cv ? c : new Promise((res) => c.toBlob(res, "image/png"));
  }

  // the share card as a PNG blob (or onto a given canvas); style: "split" (the first card), "wall", "eras" or "label"
  async function card(book, cv, style = "wall") {
    const L = style === "split" ? CARD : FULL, P = await prepare(book, L), c = cv || frame(L); c.width = L.W; c.height = L.H; const x = c.getContext("2d");
    if (style === "wall") cardWall(x, P); else if (style === "eras") cardEras(x, P, false); else if (style === "label") cardEras(x, P, true); else drawCard(x, P);
    return cv ? c : new Promise((res) => c.toBlob(res, "image/png"));
  }

  // one still of a reel direction at time t, for previews
  async function still(book, cv, style, t) { const [L, fn] = REELS[style] || REELS.split, P = await prepare(book, L); cv.width = L.W; cv.height = L.H; fn(cv.getContext("2d"), P, t == null ? P.plan.outro - 1 : t); return cv; }
  const api = { still, REELS: Object.keys(REELS), plan, pickType, canRecord, prepare, draw, drawStage, record, play, card, main, REEL, CARD, STAGE };
  root.BLReel = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
