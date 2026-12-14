// Brand Lore films: the short silent loops a chat plays when a link is sent (iMessage plays a page's og:video by itself), and the
// same two in upright shapes for posting. They are drawn from the site's own books: the WebGL hardcovers, their covers and spines,
// and the archived homepages, one frame at a time, so a film never drops a frame and the same book always gives the same film.
//   shelf   every book on the shelf goes by, each turned face-out as it passes the middle, and it comes round to where it began
//   book    one book opens, turns through its eras (each an archived homepage across the spread, with its month) and shuts again
// studio(o) -> { dur, draw(t) -> canvas }; t in seconds. build/film.mjs draws the films with it (?share-build).
// A book's studio also gives poster() -> canvas, the still a person saves from the Share window to send as a picture: the book
// standing closed over its latest homepage woven, with its name, its eras as a strip of their colours and its one line; and
// end(), which gives the drawing surface back. The Share window loads this file only when a poster is asked for.
import * as THREE from "three";
import { mount } from "./book3d.js";

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k;
const smooth = (k) => { k = clamp(k); return k * k * k * (k * (6 * k - 15) + 10); };
const CHALK = "#EFEDE8", DIM = "#9A968F", PAPER = "#F3F1EB", INK = "#1A1917";
const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.round(w); c.height = Math.round(h); return c; };
const image = async (src) => { const im = new Image(); im.src = src; await im.decode(); return im; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fit = (x, text, font, size, max) => { do { x.font = font(size); } while (x.measureText(text).width > max && --size > 12); return size; };

export async function studio({ kind, host, skip = [], W, H, api, px, recs, book }) {
  await Promise.all(["900 60px Doto", "400 20px 'Geist Mono'", "500 40px Geist"].map((f) => document.fonts.load(f)));
  const out = canvas(W, H), x = out.getContext("2d"), tall = H > W;
  // the stage stands outside the window, so the shelf's own loop sleeps and nothing but draw() moves a book
  const box = document.createElement("div"); box.style.cssText = `position:fixed;left:-9000px;top:0;width:${W}px;height:${H}px`; document.body.append(box);
  const at = (l, t, w, h) => ({ getBoundingClientRect: () => { const b = box.getBoundingClientRect(); return { left: b.left + l, top: b.top + t, width: w, height: h, right: b.left + l + w, bottom: b.top + t + h }; } });
  const F = { W, H, x, out, tall, at, api, px, recs, book, box };
  return kind === "shelf" ? shelf(F) : open(F, host, skip);
}

function words(x, text, font, colour, px, y, align = "center") { x.font = font; x.fillStyle = colour; x.textAlign = align; x.textBaseline = "alphabetic"; x.fillText(text, px, y); }
function glow(x, cx, cy, r, colour, a) { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, colour); g.addColorStop(1, "rgba(0,0,0,0)"); x.globalAlpha = a; x.fillStyle = g; x.fillRect(0, 0, x.canvas.width, x.canvas.height); x.globalAlpha = 1; }

// ---------- the shelf ----------
async function shelf({ W, H, x, out, tall, at, api: one, px, recs: shown, box }) {
  // the row stands twice, end to end, so it runs off both sides of the frame and the film can come round without a seam
  const recs = [...shown, ...shown.map((r) => Object.create(r, { host: { value: `${r.host} again` }, of: { value: r } }))], api = Object.fromEntries(Object.entries(one).map(([k, f]) => [k, (r, ...a) => f(r.of || r, ...a)]));
  const m = recs.length, n = shown.length, bh = tall ? Math.min(H * 0.46, W * 0.86) : H * 0.78, k = bh / px.ph, cw = px.pw * k, gap = 5 * k, foot = tall ? H / 2 + bh * 0.46 : H * 0.875;
  const HOLD = 1.1, STEP = 0.4, dur = HOLD + n * STEP; let items = [], focus = 0;
  // where the row stands at t: at rest on the first book, then on through every book, dwelling a little on each, back to the first
  const where = (t) => { const p = clamp((t - HOLD) / (dur - HOLD)) * n, i = Math.floor(p), f = p - i; return i + lerp(f, smooth(f), 0.75); };
  mount(box, { ...api, items: () => items }, { key: "__film", keep: true }); const gl = window.__film;
  const lay = (t) => { focus = where(t); const row = recs.map((r, i) => { let d = i - focus; if (d > m / 2) d -= m; if (d <= -m / 2) d += m; const o = smooth(1 - Math.abs(d)), dep = r.t * k, h = bh * (r.k || 1); return { r, d, o, dep, h, wide: Math.abs(cw * o ** 0.7) + dep * (1 - o) + gap + 22 * k * o }; }).sort((a, b) => a.d - b.d);
    let run = 0; for (const b of row) { b.c = run + b.wide / 2; run += b.wide; }
    const a = row.filter((b) => b.d <= 0).at(-1), z = row.find((b) => b.d > 0) || a, mid = lerp(a.c, z.c, -a.d / Math.max(1e-6, z.d - a.d));
    items = row.map((b) => { const c = W / 2 + b.c - mid, w = b.o > 0.5 ? cw : b.dep; return { el: at(c - w / 2, foot - b.h, w, b.h), r: b.r, i: 0, cw: cw, ch: b.h, depth: b.dep, pressed: true, enter: false, hover: false, near: true, open: 0, faceRot: (1 - b.o) * Math.PI / 2 }; });
    return row; };
  for (let i = 0; i <= n; i += 2) { lay(HOLD + i * STEP); gl.frame(1 / 30); } await wait(4000); for (let i = 0; i < 4; i++) { lay(0); gl.frame(1 / 30); await wait(250); }
  const draw = (t) => { const row = lay(t % dur); gl.frame(1 / 30); const now = row.filter((b) => b.o > 0.001);
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
    for (const b of now) glow(x, W / 2, foot - bh * 0.45, Math.max(W, H) * 0.52, b.r.ink.cloth, 0.6 * b.o);
    x.drawImage(gl.renderer.domElement, 0, 0, W, H);
    if (!tall) return out; // in a chat the link's own title stands under the film; upright, the film says the name itself
    const s = 120, y = foot - bh - H * 0.07;
    for (const b of now) { const a = smooth((b.o - 0.58) / 0.36); if (!a) continue; x.globalAlpha = a; fit(x, b.r.brand || b.r.name, (z) => `900 ${z}px Doto`, s, W * 0.86); words(x, b.r.brand || b.r.name, x.font, CHALK, W / 2 - b.d * 60, y); x.globalAlpha = 1; }
    { words(x, "Every brand has lore.", "900 54px Doto", CHALK, W / 2, foot + H * 0.095); words(x, "Read it.", "900 54px Doto", CHALK, W / 2, foot + H * 0.095 + 60); }
    return out; };
  return { dur, draw, names: shown.map((r) => r.host) };
}

// ---------- the book ----------
const SEG = 28;
// a leaf: one sheet hinged at the spine, p from 0 (lying on the right) to 1 (lying on the left); its free edge leads and the paper bends
function bend(geo, w, h, p, lift, back) {
  const pos = geo.attributes.position, A = Math.PI * p, B = Math.sin(A) * 1.15; let px = 0, pz = 0;
  for (let i = 0; i <= SEG; i++) { const u = i / SEG; if (i) { const a = clamp(A + B * (u - 0.45), 0, Math.PI); px += Math.cos(a) * w / SEG; pz += Math.sin(a) * w / SEG; }
    const z = pz + lerp(lift, back * smooth(Math.min(1, u * 9)), p); for (const row of [0, 1]) pos.setXYZ(row * (SEG + 1) + i, px, row ? -h / 2 : h / 2, z); }
  pos.needsUpdate = true; geo.computeVertexNormals(); }

async function open({ W, H, x, out, tall, at, api, px, recs, book, box }, host, skip) {
  const r = recs.find((b) => b.host === host), bk = await book(host); if (!r || !bk) throw new Error(`no book ${host}`);
  // up to five of its eras: the first, the last and the ones evenly between
  const all = bk.eras, clean = all.map((e, i) => ({ ...e, n: i + 1 })).filter((e) => !skip.includes(e.when)), m = Math.min(5, clean.length), eras = Array.from({ length: m }, (_, i) => clean[Math.round(i * (clean.length - 1) / Math.max(1, m - 1))]);
  const bh = tall ? (W * 0.94) / (2 * px.pw / px.ph) : H * 0.9, k = bh / px.ph, cw = px.pw * k, dep = Math.max(30 * k, r.t * k * 0.8), item = { el: at(W / 2 - cw / 2, H / 2 - bh / 2, cw, bh), r, i: 0, cw, ch: bh, depth: dep, pressed: true, enter: false, hover: false, near: true, open: 0, faceRot: 0 };
  // when each thing happens, in seconds
  const T0 = 0.75, SWING = 0.95, TURN = 0.8, GAP = eras.length > 2 ? 0.82 : 1.3, first = T0 + 0.5, lastDown = first + (eras.length - 1) * GAP + TURN, shut = lastDown + 0.85, SHUT = 1.15, dur = shut + SHUT + 0.35;
  const part = (t, a, d) => smooth((t - a) / d), rise = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
  const board = (t) => part(t, T0, SWING) - part(t, shut + 0.2, SHUT - 0.2), leafAt = (t, i) => rise(clamp((t - first - i * GAP) / TURN)) * (1 - rise(clamp((t - shut - (eras.length - 1 - i) * 0.05) / (SHUT * 0.62))));

  // ---------- the pages ----------
  const S = 1100 / bh, pics = await Promise.all(eras.map((e) => image(e.pic || e.shot)));
  const sq = Math.max(2, bh * 0.017), bt = Math.max(2.2, Math.min(4, dep * 0.075)), pw = cw - bt - sq, ph = bh - 2 * sq, PW = pw * S, PH = ph * S;
  const sheet = () => { const c = canvas(PW, PH), g = c.getContext("2d"); g.fillStyle = PAPER; g.fillRect(0, 0, PW, PH); return [c, g]; };
  const gutter = (g, left) => { const a = g.createLinearGradient(left ? PW : 0, 0, left ? PW * 0.86 : PW * 0.14, 0); a.addColorStop(0, "rgba(40,34,24,.42)"); a.addColorStop(0.3, "rgba(40,34,24,.13)"); a.addColorStop(1, "rgba(40,34,24,0)"); g.fillStyle = a; g.fillRect(0, 0, PW, PH); };
  // a spread: the homepage laid across both pages, its month under it on the left, its chapter on the right
  const M = PW * 0.07, iw = 2 * (PW - M), ih = iw * 10 / 16, iy = M;
  const half = (i, left) => { const [c, g] = sheet(), e = eras[i], ox = left ? M : M - PW; g.save(); g.beginPath(); g.rect(0, 0, PW, PH); g.clip(); g.drawImage(pics[i], ox, iy, iw, ih); g.strokeStyle = "rgba(0,0,0,.14)"; g.lineWidth = 1.5; g.strokeRect(ox, iy, iw, ih); g.restore();
    const y = (iy + ih + PH) / 2; g.textBaseline = "middle"; g.fillStyle = INK;
    if (left) { g.textAlign = "left"; g.font = "900 96px Doto"; g.fillText(e.when, M, y); }
    else { g.textAlign = "right"; g.font = "400 30px 'Geist Mono'"; g.fillStyle = "#7A766E"; g.fillText(`ERA ${e.n} OF ${all.length}`, PW - M, y); }
    gutter(g, left); return c; };
  const title = () => { const [c, g] = sheet(); g.fillStyle = INK; g.textAlign = "center"; fit(g, bk.brand, (z) => `900 ${z}px Doto`, 150, PW - 2 * M); g.fillText(bk.brand, PW / 2, PH * 0.46); g.font = "400 30px 'Geist Mono'"; g.fillStyle = "#7A766E"; g.fillText(`${all[0].when.slice(-4)} TO NOW`, PW / 2, PH * 0.53); gutter(g, false); return c; };
  const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const paper = (c, side) => { const t = tex(c); if (side === THREE.BackSide) { t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; t.offset.x = 1; } return new THREE.MeshStandardMaterial({ map: t, color: 0xdbe4f4, roughness: 0.92, side, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.2 }); };
  const turns = eras.map((_, i) => { const geo = new THREE.PlaneGeometry(1, 1, SEG, 1), g = new THREE.Group(), a = new THREE.Mesh(geo, paper(i ? half(i - 1, false) : title(), THREE.FrontSide)), b = new THREE.Mesh(geo, paper(half(i, true), THREE.BackSide)); a.castShadow = true; a.receiveShadow = b.receiveShadow = true; g.add(a, b); return { geo, g }; });
  const base = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), paper(half(eras.length - 1, false), THREE.FrontSide)); base.receiveShadow = true;

  // ---------- the wall behind: each era's homepage woven, dimmed, changing in a sweep as its page turns ----------
  const cell = tall ? 36 : 30, cols = Math.ceil(W / cell), rows = Math.ceil(H / cell), sig = bk.signature, WL = window.BLWall, weave = pics.map((im, i) => { const s = WL.sample(im, cols, rows); return WL.weave(s.lum, s.rgb, eras[i].colour, sig); });
  const last = weave.at(-1), tile = (c, i, q) => { const cx = (i % cols) * cell, cy = ((i / cols) | 0) * cell, hh = (cell - 3) * q; x.fillStyle = c || "#0b0b0c"; x.beginPath(); x.roundRect(cx + 1.5, cy + 1.5 + (cell - 3 - hh) / 2, cell - 3, hh, Math.min(4, hh / 2)); x.fill(); };
  const back = (t, dim = 0.6) => { x.globalAlpha = 1; for (let i = 0; i < cols * rows; i++) { const lag = ((i % cols) / cols) * 0.35 + ((i * 7919) % 97) / 97 * 0.12; let c = last[i], q = 1;
      const steps = weave.map((w, j) => [first + j * GAP + 0.1, w]).concat([[shut + 0.15, last]]);
      let from = last; for (const [s, w] of steps) { const p = (t - s - lag) / 0.42; if (p <= 0) break; if (p >= 1) { from = w; c = w[i]; q = 1; } else { c = p < 0.5 ? from[i] : w[i]; q = Math.abs(Math.cos(p * Math.PI)); } }
      tile(c, i, q); }
    x.fillStyle = `rgba(0,0,0,${dim})`; x.fillRect(0, 0, W, H); const g = x.createRadialGradient(W / 2, H / 2, H * 0.1, W / 2, H / 2, Math.max(W, H) * 0.62); g.addColorStop(0, "rgba(0,0,0,.5)"); g.addColorStop(1, "rgba(0,0,0,.12)"); x.fillStyle = g; x.fillRect(0, 0, W, H); };

  // ---------- the pose: closed, it stands turned and rolled as on its own page; open, it lies toward the reader with its spine in the middle ----------
  let now = 0; const closed = { s: !tall ? 0.84 : H / W > 1.6 ? 1.04 : 0.9, x: -0.05, y: 0.5, z: 0.2 }, opened = { s: 1, x: -0.16, y: 0, z: 0 };
  const pose = (books) => { const b = books.get(host); if (!b) return; if (!b.film) { b.film = true; for (const l of turns) b.g.add(l.g); b.g.add(base); b.film = { spine: b.g.children[2], z: b.g.children[2].position.z }; b.flap.children[0].material[5].color.set(r.ink.cloth).lerp(new THREE.Color(0xffffff), 0.1); } // lined in its own cloth
    const o = smooth(clamp((now - T0 + 0.1) / (SWING + 0.15))) - smooth(clamp((now - shut) / SHUT)), drift = Math.sin(now / dur * Math.PI * 2), lv = (a) => lerp(closed[a], opened[a], o), s = lv("s") * (1 + 0.012 * drift);
    const d = b.size.d, hx = -b.size.w / 2 + bt, z0 = d / 2 - bt - 0.1;
    const bd = board(now); b.flap.rotation.y = -Math.PI * bd; b.flap.position.z = lerp(d / 2 - bt / 2, z0 - bt / 2 - 0.4, bd); // laid flat, the board sits under the pages it carries
    b.film.spine.position.z = b.film.z - (bt + 2) * bd; // the back gives as the book opens, so the fold is paper to paper
    base.position.set(hx + pw / 2, b.size.h / 2, z0 + 0.1);
    turns.forEach((l, i) => { l.g.position.set(hx, b.size.h / 2, z0); l.g.visible = bd > 0.02; bend(l.geo, pw, ph, leafAt(now, i), 0.2 + (eras.length - i) * 0.25, (i + 1) * 0.3); }); base.visible = bd > 0.02;
    b.turn.rotation.set(lv("x"), lv("y") + drift * 0.07 * (1 - o), lv("z")); b.turn.scale.setScalar(s); b.turn.updateMatrix();
    const c = new THREE.Vector3(lerp(0, hx, o), b.size.h / 2, 0).multiplyScalar(s).applyEuler(b.turn.rotation); b.turn.position.set(-c.x, -c.y + (tall ? 0 : H * 0.004), -c.z); };
  mount(box, { ...api, items: () => [item] }, { key: "__film", pose }); const gl = window.__film;
  gl.frame(1 / 30); await wait(3000); for (let i = 0; i < 4; i++) { gl.frame(1 / 30); await wait(250); }
  const draw = (t) => { now = t % dur; x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#000"; x.fillRect(0, 0, W, H); back(now); gl.frame(1 / 30); x.drawImage(gl.renderer.domElement, 0, 0, W, H);
    if (tall) { const y = H / 2 - bh * 0.5 - H * 0.085, low = H / 2 + bh * 0.5 + H * 0.1; fit(x, bk.brand, (z) => `900 ${z}px Doto`, 130, W * 0.86); words(x, bk.brand, x.font, CHALK, W / 2, y);
      words(x, `${all.length} ${all.length === 1 ? "ERA" : "ERAS"} · ${all[0].when.slice(-4)} TO NOW`, "400 30px 'Geist Mono'", DIM, W / 2, low); words(x, "Brand Lore", "900 46px Doto", CHALK, W / 2, low + 62); }
    return out; };
  // ---------- the poster (upright shapes) ----------
  const wrap = (text, font, max, most) => { x.font = font; const ls = []; let l = ""; for (const w of String(text || "").trim().split(/\s+/).filter(Boolean)) { const t = l ? `${l} ${w}` : w; if (!l || x.measureText(t).width <= max) l = t; else { ls.push(l); l = w; } } if (l) ls.push(l);
    if (ls.length > most) { ls.length = most; let e = ls[most - 1]; while (e.includes(" ") && x.measureText(`${e}…`).width > max) e = e.slice(0, e.lastIndexOf(" ")); ls[most - 1] = `${e.replace(/[.,;:]$/, "")}…`; } return ls; };
  const poster = () => { now = 0; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.fillStyle = "#000"; x.fillRect(0, 0, W, H); back(0, 0.38); gl.frame(1 / 30);
    // the wall stays bright at the sides; behind the words above and below it fades toward black, and the book stands a little high to leave them room
    const up = H * 0.022, shade = (y0, y1) => { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, "rgba(0,0,0,.78)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); };
    shade(0, H * 0.3); shade(H, H * 0.66); x.drawImage(gl.renderer.domElement, 0, -up, W, H); x.shadowColor = "rgba(0,0,0,.9)"; x.shadowBlur = 16;
    const u = W / 1080, mono = (z) => `400 ${Math.round(z * u)}px 'Geist Mono'`, top = H / 2 - bh * 0.5 - H * 0.085, n = all.length, from = all[0].when.slice(-4);
    fit(x, bk.brand, (z) => `900 ${z}px Doto`, Math.round(130 * u), W * 0.86); words(x, bk.brand, x.font, CHALK, W / 2, top);
    words(x, [bk.brand.toLowerCase().includes(host) ? "" : host.toUpperCase(), `${n} ${n === 1 ? "ERA" : "ERAS"}`, `${from} TO NOW`].filter(Boolean).join(" · "), mono(26), DIM, W / 2, top + 54 * u);
    // its eras, oldest first, each a tile of the colour its homepage wore, between the year it began and now
    const y = H / 2 + bh * 0.5 + H * 0.048 - up * 2.2, gap = 7 * u, sz = Math.min(34 * u, (W * 0.56 - (n - 1) * gap) / n), run = n * sz + (n - 1) * gap, x0 = W / 2 - run / 2;
    all.forEach((e, i) => { x.fillStyle = e.colour || "#333"; x.beginPath(); x.roundRect(x0 + i * (sz + gap), y, sz, sz, Math.min(6 * u, sz / 4)); x.fill(); x.strokeStyle = "rgba(255,255,255,.16)"; x.lineWidth = 1; x.stroke(); });
    words(x, from, mono(24), DIM, x0 - 18 * u, y + sz / 2 + 8 * u, "right"); words(x, "NOW", mono(24), DIM, x0 + run + 18 * u, y + sz / 2 + 8 * u, "left");
    // its one line: two lines of it, or three a little smaller when it runs long
    const big = `500 ${Math.round(31 * u)}px Geist`, small = `500 ${Math.round(27 * u)}px Geist`, long = wrap(bk.logline, big, W * 0.8, 9).length > 2, ls = wrap(bk.logline, long ? small : big, W * 0.82, long ? 3 : 2), ly = y + sz + (long ? 58 : 66) * u;
    ls.forEach((l, i) => words(x, l, x.font, CHALK, W / 2, ly + i * (long ? 37 : 42) * u));
    words(x, "Brand Lore", `900 ${Math.round(40 * u)}px Doto`, CHALK, W / 2, H - 46 * u); x.shadowBlur = 0; x.shadowColor = "transparent"; return out; };
  const end = () => { try { gl.renderer.dispose(); gl.renderer.forceContextLoss(); } catch { /* already gone */ } box.remove(); if (window.__film === gl) delete window.__film; };
  return { dur, draw, poster, end, eras: eras.map((e) => e.when) };
}
