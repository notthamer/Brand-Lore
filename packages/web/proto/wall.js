// Brand Lore woven wall: the home's hero backdrop. Each era of a brand is its own archived homepage, sampled into square tiles and
// woven in a ramp of the era's colour; at every rebrand the wall re-weaves in a wave from where the change started.
// Pure core (ramp, ranks, weave) runs in Node for checks/wall.mjs; mount() and sample() need a canvas.
//   ramp    seven tones of one era colour, floor to highlight, chroma strongest near the colour's own lightness; a hueless era
//           gets a warm black-to-chalk ramp (never a cold grey)
//   ranks   page brightness per tile ranked into the seven tones by fixed shares: a calm dark field with a few bright threads,
//           the same density for a dark page and a bright one
//   weave   one colour per tile: tiles the page painted in the era's own hue take the era colour itself, other strong colours
//           keep their hue (clamped into the wall's range), everything else takes its tone
(function (root) {
  const T = root.BLTone || (typeof require !== "undefined" ? require("./tone.js") : null);
  const SHARE = [0.30, 0.19, 0.15, 0.12, 0.10, 0.08, 0.06];
  const L_HUE = [0.13, 0.18, 0.25, 0.34, 0.47, 0.64, 0.87], L_NONE = [0.07, 0.1, 0.135, 0.18, 0.26, 0.56, 0.93];
  const NEUTRAL_C = 0.03, HUE_C = 0.08, OWN = { minC: 0.12, near: 28, L: [0.45, 0.74], maxC: 0.17 }, WARM = 85;

  // an OKLCH colour brought into sRGB by shedding chroma, never lightness: a deep saturated hue at L 0.13 must stay near black
  function fit(L, C, h) { for (let i = 0; i < 30; i++, C *= 0.86) { const x = T.toHex(L, C, h), o = T.oklch(x); if (o && Math.abs(o.L - L) < 0.01) return x; } return T.toHex(L, 0, h); }
  // tint: the brand's lasting colour; a hueless era weaves in a deep cast of it (blue-black, not grey) when there is one
  function ramp(colour, tint) {
    const c = T.oklch(colour), t = tint && T.oklch(tint);
    if (!c || c.C < NEUTRAL_C) { const hue = t && t.C >= HUE_C ? t.h : null;
      if (hue === null) return { tones: L_NONE.map((L, i) => fit(L, i ? 0.006 : 0.003, WARM)), era: null, light: "#EFEDE8", neutral: true };
      const k = Math.min(t.C, 0.2); return { tones: L_NONE.map((L, i) => fit(L, i === L_NONE.length - 1 ? 0.025 : k * (0.12 + 0.28 * Math.sin(Math.PI * Math.min(1, L / 0.6))), hue)), era: null, light: fit(0.82, Math.min(k, 0.1), hue), neutral: true, tint: hue }; }
    const tones = L_HUE.map((L, i) => fit(L, i === L_HUE.length - 1 ? Math.min(c.C * 0.45, 0.07) : c.C * (0.3 + 0.7 * Math.exp(-(((L - c.L) / 0.24) ** 2))), c.h));
    return { tones, era: colour.toUpperCase(), light: fit(0.82, Math.min(c.C, 0.12), c.h), neutral: false };
  }
  function ranks(lum) {
    const n = lum.length, idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => lum[a] - lum[b] || a - b), out = new Uint8Array(n);
    const cut = []; let acc = 0; for (const s of SHARE) cut.push((acc += s));
    for (let r = 0, k = 0; r < n; r++) { const q = (r + 0.5) / n; while (k < cut.length - 1 && q > cut[k]) k++; out[idx[r]] = k; }
    return out;
  }
  const hx = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  // lum: 0..1 per tile; rgb: r,g,b per tile 0..255; colour: the era colour
  function weave(lum, rgb, colour, tint) {
    const R = ramp(colour, tint), rk = ranks(lum), out = new Array(lum.length), e = R.neutral ? null : T.oklch(colour);
    for (let i = 0; i < lum.length; i++) {
      let col = R.tones[rk[i]];
      if (rgb) { const c = T.oklch("#" + hx(rgb[i * 3]) + hx(rgb[i * 3 + 1]) + hx(rgb[i * 3 + 2]));
        if (c && e && c.C > HUE_C && T.hueGap(c.h, e.h) < OWN.near) col = Math.abs(c.L - e.L) < 0.03 ? R.era : fit(Math.max(0.3, Math.min(0.85, e.L + (c.L - e.L) * 0.45)), e.C, e.h);
        else if (c && c.C > OWN.minC) col = fit(Math.max(OWN.L[0], Math.min(OWN.L[1], c.L)), Math.min(c.C, OWN.maxC), c.h); }
      out[i] = col; }
    return out;
  }

  // ---------- browser: sampling and the renderer ----------
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  // an image cover-fitted to cols x rows, anchored to the top of the page (the brand's face), averaged per tile
  function sample(img, cols, rows) {
    const k = 4, iw = img.naturalWidth, ih = img.naturalHeight, s = Math.max(cols / iw, rows / ih), sw = cols / s, sh = rows / s;
    const c = canvas(cols * k, rows * k), x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, (iw - sw) / 2, 0, sw, sh, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data, lum = new Float32Array(cols * rows), rgb = new Float32Array(cols * rows * 3);
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) { let r = 0, g = 0, b = 0;
      for (let y = 0; y < k; y++) for (let xx = 0; xx < k; xx++) { const i = ((cy * k + y) * c.width + cx * k + xx) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      const n = k * k, i = cy * cols + cx; rgb[i * 3] = r / n; rgb[i * 3 + 1] = g / n; rgb[i * 3 + 2] = b / n; lum[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / n / 255; }
    return { lum, rgb };
  }
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

  // opts: { pool(): {x, y, rx, ry} | null, the reading pool behind the sentence, in css px of the canvas }
  function mount(cv, opts = {}) {
    const RM = matchMedia("(prefers-reduced-motion: reduce)").matches, ctx = cv.getContext("2d"), PAD = 14, FLIP = 1100; // a tile turns over slowly
    let W = 0, H = 0, dpr = 1, cell = 20, gap = 2, rad = 3, cols = 0, rows = 0, ox = 0, oy = 0;
    let cur = [], from = [], t0 = new Float64Array(0), busyUntil = 0, weaveT = 0, still = null, stillKey = "", light = "#EFEDE8";
    let px = 0.5, py = 0.4, lx = 0.5, ly = 0.4, pin = false, par = [0, 0], parT = [0, 0], raf = 0, seen = true, glint = 0, glints = [], onSize = null;
    const sprites = new Map();
    function sprite(col) { // one tile: rounded, a thread of light along its top, shade along its foot, a faint twill
      const key = col + cell; let s = sprites.get(key); if (s) return s;
      const n = Math.round((cell - gap) * dpr), c = canvas(n, n), x = c.getContext("2d"), r = rad * dpr;
      x.fillStyle = col; x.beginPath(); x.roundRect(0, 0, n, n, r); x.fill(); x.save(); x.clip();
      const o = T.oklch(col), L = o ? o.L : 0.5, a = 0.025 + 0.09 * L, g = x.createLinearGradient(0, 0, 0, n);
      g.addColorStop(0, `rgba(255,255,255,${a.toFixed(3)})`); g.addColorStop(0.12, `rgba(255,255,255,${(a * 0.3).toFixed(3)})`); g.addColorStop(0.7, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.22)");
      x.fillStyle = g; x.fillRect(0, 0, n, n);
      // a basket weave: each quarter of the tile is three threads, across in two quarters and down in the other two, each thread lit
      // along one edge and shaded along the other, so the tile reads as woven cloth and not a flat pixel
      const q = n / 2, th = q / 3, hi = `rgba(255,255,255,${(0.02 + 0.07 * L).toFixed(3)})`, lo = `rgba(0,0,0,${(0.1 + 0.12 * L).toFixed(3)})`, lw = Math.max(0.5, th * 0.22);
      for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) { const across = (bx + by) % 2 === 0, ox = bx * q, oy = by * q;
        for (let t = 0; t < 3; t++) { const p0 = t * th;
          x.fillStyle = hi; across ? x.fillRect(ox, oy + p0, q, lw) : x.fillRect(ox + p0, oy, lw, q);
          x.fillStyle = lo; across ? x.fillRect(ox, oy + p0 + th - lw, q, lw) : x.fillRect(ox + p0 + th - lw, oy, lw, q); } }
      x.restore(); if (sprites.size > 600) sprites.clear(); sprites.set(key, c); return c; }
    function resize() {
      const r = cv.getBoundingClientRect(); if (!r.width || !r.height) return false;
      dpr = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; cell = W < 700 ? 14 : 18; gap = W < 700 ? 1.5 : 2; rad = W < 700 ? 2 : 2.5;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      const c2 = Math.ceil((W + 2 * PAD) / cell), r2 = Math.ceil((H + 2 * PAD) / cell), changed = c2 !== cols || r2 !== rows;
      cols = c2; rows = r2; ox = (W - cols * cell) / 2; oy = (H - rows * cell) / 2; sprites.clear(); still = null; poolAt = null;
      if (changed) { cur = new Array(cols * rows).fill(null); from = cur.slice(); t0 = new Float64Array(cols * rows); }
      return changed; }
    function bake() { // the settled wall, drawn once into a still
      const key = `${cur.length}|${cell}|${W}x${H}`; if (still && stillKey === key) return still;
      still = canvas((cols * cell + 2) * dpr, (rows * cell + 2) * dpr); const x = still.getContext("2d");
      for (let i = 0; i < cur.length; i++) if (cur[i]) x.drawImage(sprite(cur[i]), (i % cols) * cell * dpr, ((i / cols) | 0) * cell * dpr);
      stillKey = key; return still; }
    function show(colours, o = {}) {
      if (!cols) resize(); const now = performance.now(), mode = RM ? "instant" : o.mode || "wave", [qx, qy] = o.origin || [-W * 0.1, H * 0.5];
      if (o.light !== undefined) light = o.light;
      let end = now;
      for (let i = 0; i < cur.length; i++) {
        const x = (i % cols) * cell + ox, y = ((i / cols) | 0) * cell + oy;
        from[i] = cur[i]; cur[i] = colours[i] || null;
        const d = mode === "weave" ? ((i / cols) | 0) * 34 + (i % cols) * 3 : mode === "wave" ? Math.hypot(x - qx, y - qy) / cell * 26 + Math.random() * 220 : 0; // a long, soft sweep
        t0[i] = mode === "instant" ? 0 : now + d; end = Math.max(end, t0[i] + FLIP); }
      if (mode === "weave") weaveT = now;
      busyUntil = end; still = null; kick(); }
    function blank() { show(Array.from({ length: cols * rows }, (_, i) => ((i * 7) % 13 === 0 ? "#0C0C0D" : "#060607")), { mode: "wave", light: null }); }
    let dirty = true, restUntil = 0, sleep = 0, drawn = 0, lit = null, litFor = null, poolAt = null, lastIn = performance.now();
    // nobody has touched the page for half a minute: the glints stop and idle() tells the page to hold its eras, until the next input
    const IDLE = 30000, idle = (now) => now - lastIn > IDLE;
    // the fixed light, painted onto the tiles only: the fall of shade, the reading pool under the sentence and the vignette (c is in css px of the canvas)
    function shade(c) {
      c.globalCompositeOperation = "source-atop";
      let g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.3)"); c.fillStyle = g; c.fillRect(0, 0, W, H);
      const pool = poolAt || (poolAt = opts.pool ? opts.pool() : null);
      if (pool) { c.save(); c.translate(pool.x, pool.y); c.scale(pool.rx / pool.ry, 1); g = c.createRadialGradient(0, 0, 0, 0, 0, pool.ry);
        g.addColorStop(0, "rgba(0,0,0,.82)"); g.addColorStop(0.55, "rgba(0,0,0,.6)"); g.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = g; c.fillRect(-pool.ry * 3, -pool.ry * 3, pool.ry * 6, pool.ry * 6); c.restore(); }
      g = c.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.3, W / 2, H * 0.45, Math.max(W, H) * 0.75); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.62)"); c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = "source-over"; }
    // the settled wall with its fixed light baked in, so a quiet frame is one copy and a glint repaints only its own tile
    function litStill() { const s = bake(); if (lit && litFor === s) return lit;
      poolAt = opts.pool ? opts.pool() : null; lit = canvas(s.width, s.height); const c = lit.getContext("2d"); c.drawImage(s, 0, 0);
      c.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr); shade(c); litFor = s; return lit; }
    function glintAt(q, now, bx, by, s) { // one tile turning over in place, lit like its neighbours
      const p = (now - q.t) / FLIP; if (p <= 0) return; const x = bx + (q.i % cols) * cell, y = by + ((q.i / cols) | 0) * cell, k = Math.abs(Math.cos(ease(p) * Math.PI)), hh = Math.max(0.5, s * k);
      ctx.save(); ctx.beginPath(); ctx.rect(x - 1, y - 1, s + 2, s + 2); ctx.clip(); ctx.clearRect(x - 1, y - 1, s + 2, s + 2); ctx.drawImage(sprite(cur[q.i]), x, y + (s - hh) / 2, s, hh);
      if (k < 0.5 && light) { ctx.globalAlpha = (0.5 - k) * 0.9; ctx.fillStyle = light; ctx.fillRect(x, y + (s - hh) / 2, s, hh); ctx.globalAlpha = 1; }
      ctx.translate(bx - ox, by - oy); shade(ctx); ctx.restore(); }
    function frame(now) {
      raf = 0; const flipping = now < busyUntil, weaving = weaveT && now - weaveT < rows * 34 + FLIP;
      const easing = Math.abs(parT[0] - par[0]) + Math.abs(parT[1] - par[1]) > 0.05 || (pin && Math.abs(px - lx) + Math.abs(py - ly) > 0.0008);
      const amb = !RM && now > restUntil && !idle(now), live = dirty || flipping || easing || glints.length || (amb && now > glint) || weaving;
      // nothing moving on the wall: sleep until the next glint or the end of a rest; idle, sleep until an input (the pointer, a show or a resize wake it sooner)
      if (!live) { if (!RM && seen && !document.hidden) { clearTimeout(sleep); const at = amb ? glint : now <= restUntil ? restUntil : 0; if (at) sleep = setTimeout(kick, Math.max(16, at - now)); } return; }
      // at most 30 frames a second: a flip lasts 1.1 s and reads the same, at half the work
      if (now - drawn < 30) { raf = requestAnimationFrame(frame); return; }
      drawn = now; const full = dirty || flipping || easing || weaving || (pin && !RM && !!light); dirty = false;
      par[0] += (parT[0] - par[0]) * 0.06; par[1] += (parT[1] - par[1]) * 0.06; lx += (px - lx) * 0.08; ly += (py - ly) * 0.08;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalCompositeOperation = "source-over";
      const bx = ox + par[0], by = oy + par[1], s = cell - gap;
      // glints: a few settled tiles turn over in place now and then, as thread catches the light
      if (amb && now > glint && !flipping) { glint = now + 1800 + Math.random() * 1600; for (let k = 0; k < 2; k++) { const i = (Math.random() * cur.length) | 0; if (cur[i]) glints.push({ i, t: now + k * 110 }); } }
      const ended = []; glints = glints.filter((q) => (now < q.t + FLIP ? true : (ended.push(q), false)));
      if (!full) { // only glints move: put back the tiles that finished, turn the ones still turning; the rest of the wall is untouched
        const L = litStill();
        for (const q of ended) { const tx = (q.i % cols) * cell, ty = ((q.i / cols) | 0) * cell, x = bx + tx, y = by + ty; ctx.clearRect(x - 1, y - 1, s + 2, s + 2); ctx.drawImage(L, (tx - 1) * dpr, (ty - 1) * dpr, (s + 2) * dpr, (s + 2) * dpr, x - 1, y - 1, s + 2, s + 2); }
        for (const q of glints) glintAt(q, now, bx, by, s);
      } else if (flipping) { ctx.clearRect(0, 0, W, H);
        for (let i = 0; i < cur.length; i++) {
          const x = bx + (i % cols) * cell, y = by + ((i / cols) | 0) * cell, p = t0[i] ? (now - t0[i]) / FLIP : 1;
          if (p >= 1 || !t0[i]) { if (cur[i]) ctx.drawImage(sprite(cur[i]), x, y, s, s); continue; }
          if (p <= 0) { if (from[i]) ctx.drawImage(sprite(from[i]), x, y, s, s); continue; }
          const e = ease(p), k = Math.abs(Math.cos(e * Math.PI)), col = e < 0.5 ? from[i] : cur[i]; if (!col) continue;
          const hh = Math.max(0.5, s * k); ctx.drawImage(sprite(col), x, y + (s - hh) / 2, s, hh);
          if (k < 0.5 && light) { ctx.globalAlpha = (0.5 - k) * 0.9; ctx.fillStyle = light; ctx.fillRect(x, y + (s - hh) / 2, s, hh); ctx.globalAlpha = 1; } }
        shade(ctx);
      } else { ctx.clearRect(0, 0, W, H); ctx.drawImage(litStill(), bx, by, cols * cell + 2, rows * cell + 2); for (const q of glints) glintAt(q, now, bx, by, s); }
      // the pointer's light, on the tiles only
      if (full && pin && !RM && light) { const r = Math.max(220, W * 0.17), g = ctx.createRadialGradient(lx * W, ly * H, 0, lx * W, ly * H, r); g.addColorStop(0, light); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalCompositeOperation = "source-atop"; ctx.globalAlpha = 0.34; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; }
      if (weaving) { const yy = by + Math.min(rows, (now - weaveT) / 34) * cell; ctx.fillStyle = "rgba(239,237,232,.5)"; ctx.fillRect(0, yy, W, 1); }
      if (!RM && seen && !document.hidden) raf = requestAnimationFrame(frame); }
    function kick() { dirty = true; clearTimeout(sleep); sleep = 0; if (!raf && cols) raf = requestAnimationFrame(frame); }
    const INPUTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll"];
    const wake = () => { const now = performance.now(), was = idle(now); lastIn = now; if (was && seen && !document.hidden) kick(); };
    for (const t of INPUTS) addEventListener(t, wake, { passive: true });
    // the wall animates only while a quarter of it is in view: scrolled down to the shelf, it rests
    const io = new IntersectionObserver(([e]) => { seen = e.intersectionRatio >= 0.25; if (seen) kick(); }, { threshold: [0, 0.25, 0.5] }); io.observe(cv);
    const ro = new ResizeObserver(() => { if (resize() && onSize) onSize(cols, rows); kick(); }); ro.observe(cv);
    const vis = () => { if (!document.hidden) kick(); }; document.addEventListener("visibilitychange", vis);
    return {
      grid: () => { if (!cols) resize(); return { cols, rows, cell, ox, oy }; },
      onResize(fn) { onSize = fn; },
      show, blank, kick,
      rest(ms) { restUntil = performance.now() + ms; }, // the glints pause while something else on the page is busy
      pointer(x, y) { px = x / W; py = y / H; pin = true; parT = [-(px - 0.5) * 16, -(py - 0.5) * 10]; kick(); },
      leave() { pin = false; parT = [0, 0]; kick(); },
      get seen() { return seen; },
      idle: () => idle(performance.now()),
      destroy() { io.disconnect(); ro.disconnect(); document.removeEventListener("visibilitychange", vis); for (const t of INPUTS) removeEventListener(t, wake); cancelAnimationFrame(raf); clearTimeout(sleep); } };
  }

  const api = { ramp, ranks, weave, sample, mount, SHARE, L_HUE, L_NONE, NEUTRAL_C, HUE_C, OWN };
  root.BLWall = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
