// Brand Lore spines (DESIGN.md "The press shelf"): the side of the book, drawn into a canvas the WebGL shelf prints onto the cloth.
// On linen grain with the light falling across a slightly rounded back: the era count at the head, the name large down the spine,
// the brand's eras as a lifeline stamped in their own colours (one band per era, as long as the era lasted), the logo pressed in
// foil at the foot, the catalogue number under it (the lore spine, chosen by the owner on 2026-12-05).
// Text and marks are foil with a pressed shadow. Deterministic: the same book draws the same spine.
(function (root) {
  const T = root.BLTone;
  const ROMAN = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]], roman = (n) => { let s = ""; for (const [v, c] of ROMAN) while (n >= v) { s += c; n -= v; } return s; };
  const hashOf = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  // linen: warp and weft fibres a little lighter and darker than the cloth, and a fine tooth; then the light across the back
  function cloth(x, W, H, col, seed, light = true) {
    let s = seed || 1; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    x.fillStyle = col; x.fillRect(0, 0, W, H);
    const L = (T && T.oklch(col) || { L: 0.4 }).L, k = 0.6 + 0.8 * L; // light cloth shows its grain more
    for (let i = 0; i < W * H / 9; i++) { const vx = rnd() * W, vy = rnd() * H, v = rnd(), len = 2 + rnd() * 7, warp = rnd() < 0.5;
      x.fillStyle = v < 0.5 ? `rgba(255,255,255,${(0.035 * k).toFixed(3)})` : `rgba(0,0,0,${(0.09 * k).toFixed(3)})`; warp ? x.fillRect(vx, vy, 0.6, len) : x.fillRect(vx, vy, len, 0.6); }
    if (!light) return; // a cover takes its light from the 3D scene; a spine's rounded back is drawn in
    const g = x.createLinearGradient(0, 0, W, 0); g.addColorStop(0, "rgba(255,255,255,.075)"); g.addColorStop(0.3, "rgba(255,255,255,.02)"); g.addColorStop(0.62, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.26)");
    x.fillStyle = g; x.fillRect(0, 0, W, H); }
  // foil: a pressed shadow a hair below, then the foil itself
  function stamp(x, draw, foil, u) { x.save(); x.globalAlpha = 0.45; x.fillStyle = "rgba(0,0,0,1)"; x.translate(0, 0.8 * u); draw("#000"); x.restore(); x.save(); x.fillStyle = foil; draw(foil); x.restore(); }
  function down(x, text, cx, y, font, foil, u, align = "left", maxW) { stamp(x, () => { x.save(); x.translate(cx, y); x.rotate(Math.PI / 2); x.font = font; x.textAlign = align; x.textBaseline = "middle"; x.fillText(text, 0, 0, maxW); x.restore(); }, foil, u); }
  function logoAt(x, img, foil, cx, cy, bw, bh, u) {
    const iw = img.naturalWidth || 300, ih = img.naturalHeight || 100, turn = iw / ih > 1.6; // a wordmark runs down the spine; a mark sits upright
    const fw = turn ? bh : bw, fh = turn ? bw : bh, k = Math.min(fw / iw, fh / ih), w = iw * k, h = ih * k, c = canvas(w * 2, h * 2), cx2 = c.getContext("2d");
    cx2.drawImage(img, 0, 0, c.width, c.height); cx2.globalCompositeOperation = "source-in"; cx2.fillStyle = foil; cx2.fillRect(0, 0, c.width, c.height);
    const sh = canvas(c.width, c.height), sx = sh.getContext("2d"); sx.drawImage(c, 0, 0); sx.globalCompositeOperation = "source-in"; sx.fillStyle = "#000"; sx.fillRect(0, 0, sh.width, sh.height);
    for (const [src, a, dy] of [[sh, 0.45, 0.8 * u], [c, 1, 0]]) { x.save(); x.globalAlpha = a; x.translate(cx, cy + dy); if (turn) x.rotate(Math.PI / 2); x.drawImage(src, -w / 2, -h / 2, w, h); x.restore(); } }
  // the brand's eras, one band each as long as it lasted, in its own colour; a band too close to the cloth is drawn as a foil outline
  function lifeline(x, spans, cloth, foil, cx, y0, y1, bw, u) {
    const tot = spans.reduce((a, s) => a + (s.months || 1), 0) || 1, gap = Math.max(1, 1.4 * u), len = y1 - y0 - gap * Math.max(0, spans.length - 1); let y = y0;
    spans.forEach((s) => { const h = Math.max(1.5 * u, (len * (s.months || 1)) / tot), weak = T && T.contrast(s.colour, cloth) < 1.7;
      if (weak) { x.strokeStyle = foil; x.globalAlpha = 0.7; x.lineWidth = Math.max(1, 0.8 * u); x.strokeRect(cx - bw / 2 + 0.5, y + 0.5, bw - 1, Math.max(1, h - 1)); x.globalAlpha = 1; }
      else { x.fillStyle = "rgba(0,0,0,.4)"; x.fillRect(cx - bw / 2, y + 0.8 * u, bw, h); x.fillStyle = s.colour; x.fillRect(cx - bw / 2, y, bw, h); }
      y += h + gap; }); }

  // A wordmark set where the name goes: a logo wider than 1.8:1 at height h (shrunk to fit length maxLen), when that height still
  // reads (minH or more). Returns { h, len } or null, so a mark-only logo or a wordmark too long to read leaves the name in type.
  function wordmarkFit(img, maxLen, h, minH) {
    const a = (img.naturalWidth || 0) / (img.naturalHeight || 1); if (!(a >= 1.8)) return null;
    const hh = Math.min(h, maxLen / a); return hh >= minH ? { h: hh, len: hh * a } : null; }

  // r: a shelf record; ink: its mosaic inks; W, H: the spine in css px; o: { logo (an Image or null), scale }
  function draw(r, ink, W, H, o = {}) {
    const S = o.scale || 2, c = canvas(W * S, H * S), x = c.getContext("2d"); x.scale(S, S);
    const foil = ink.mark, u = Math.max(0.6, W / 60), nameSize = Math.min(W * 0.44, 32);
    cloth(x, W, H, ink.cloth, hashOf(r.host));
    stamp(x, () => { x.font = `${Math.max(9, Math.min(15, W * 0.22))}px 'Xanh Mono', monospace`; x.textAlign = "center"; x.textBaseline = "top"; x.fillText(roman(r.n || 1), W / 2, H * 0.035); }, foil, u);
    // the name: the brand's own wordmark down the spine when it has one that reads at this size, else the name in type
    const word = o.logo && wordmarkFit(o.logo, H * 0.42, Math.min(nameSize * 0.8, W * 0.6), Math.max(6, nameSize * 0.45));
    if (word) logoAt(x, o.logo, foil, W / 2, H * 0.1 + word.len / 2, W * 0.6, word.len, u);
    else down(x, r.brand, W / 2, H * 0.1, `600 ${nameSize}px 'Instrument Sans', 'Helvetica Neue', sans-serif`, foil, u, "left", H * 0.42);
    if ((r.spans || []).length) lifeline(x, r.spans, ink.cloth, foil, W / 2, H * 0.58, H * 0.8, Math.max(5, W * 0.2), u);
    stamp(x, () => { x.font = `${Math.max(8, Math.min(11, W * 0.16))}px 'Xanh Mono', monospace`; x.textAlign = "center"; x.textBaseline = "alphabetic"; x.fillText(String(r.no || 0).padStart(3, "0"), W / 2, H * 0.975); }, foil, u);
    if (o.logo && !word) logoAt(x, o.logo, foil, W / 2, H * 0.885, W * 0.6, H * 0.08, u); // a mark-only logo stays at the foot
    return c; }

  const api = { draw, cloth, roman, wordmarkFit };
  root.BLSpine = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
