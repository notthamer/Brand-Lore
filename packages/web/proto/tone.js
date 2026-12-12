// Brand Lore shelf tone: any brand colour mapped to a bookcloth the way a press binds books (DESIGN.md "The press shelf",
// DECISIONS "the press cloth rule"). Pure: no DOM, so the shelf check and unit tests run it in Node.
//   cloth  the brand's hue kept, on one of four tracks, never the dusty half-saturated middle:
//          pigment (vivid brands: near the hue's own strongest chroma), dye (mid-saturated: deep), bookcloth (muted: quiet,
//          chroma 0.02 to 0.07), and for hueless brands warm ink, stone or linen
//   foil   metal, never a pale tint of the cloth: gold on a coloured cloth, silver on a hueless one, dark ink on a light one;
//          pale or dark ink only where the metal cannot reach 4.5:1 (an extracted palette's other colours are too often
//          status greens and link blues to stamp a cover with)
//   stage, ink, dim  the page around the focused book; page, pageInk  the reader's surround in the book's own pair;
//   pool, poolMid  the light the focused book throws on the black stage
(function (root) {
  const NEUTRAL_C = 0.04, NEUTRAL_H = 85, NEUTRALS = { ink: 0.125, stone: 0.57, linen: 0.895 }; // ink: the press's darkest cloth read grey-brown on black (owner, 2026-12-05: "the grey is an issue"), so a step deeper
  const TRACK = { pigment: 0.8, dye: 0.4, minC: 0.1, deep: 0.08 };
  const FOIL = { gold: [0.84, 0.105, 85], silver: [0.91, 0.03, 200], pale: [0.975, 0.012], dark: [0.18, 0.03] }, MIN_CONTRAST = 4.5;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function parse(hex) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    const s = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
    return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
  }
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const gam = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  // sRGB hex to OKLCH (L 0..1, C, h in degrees); null for anything that is not a hex colour
  function oklch(hex) {
    const rgb = parse(hex); if (!rgb) return null;
    const [r, g, b] = rgb.map(lin);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return { L, C: Math.hypot(A, B), h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 };
  }
  // OKLCH to linear sRGB, unclamped (a channel outside 0..1 means out of gamut)
  function linear(L, C, h) {
    const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  }
  const inGamut = (L, C, h) => linear(L, C, h).every((v) => v >= -1e-4 && v <= 1 + 1e-4);
  // the largest chroma at or under C that stays inside sRGB, so the CSS colour and the hex agree
  function fit(L, C, h) { let lo = 0, hi = C; if (inGamut(L, C, h)) return C; for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamut(L, mid, h)) lo = mid; else hi = mid; } return lo; }
  function toHex(L, C, h) { return "#" + linear(L, C, h).map((v) => Math.round(Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, "0")).join(""); }
  function luminance(hex) { const rgb = parse(hex); if (!rgb) return null; const [r, g, b] = rgb.map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
  function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  const hueGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const css = (L, C, h) => `oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${h.toFixed(0)})`;
  const colour = (L, C, h) => { const c = fit(L, C, h); return { L, C: c, h, css: css(L, c, h), hex: toHex(L, c, h) }; };
  const cmax = (L, h) => fit(L, 0.4, h);
  // the lightness where a hue reaches its strongest in-gamut chroma
  const CUSP = new Map();
  function cusp(h) { const k = Math.round(h); if (CUSP.has(k)) return CUSP.get(k); let best = { L: 0.6, C: 0 };
    for (let L = 0.3; L <= 0.95; L += 0.01) { const C = cmax(L, k); if (C > best.C) best = { L, C }; } CUSP.set(k, best); return best; }
  // the cloth for a brand colour: its track, lightness and chroma (hue kept)
  function bind(c) {
    if (c.C < NEUTRAL_C) return c.L < 0.4 ? { track: "ink", L: NEUTRALS.ink, C: 0.009, h: 60 } : c.L > 0.85 ? { track: "linen", L: NEUTRALS.linen, C: 0.01, h: 95 } : { track: "stone", L: clamp(c.L, 0.47, 0.67), C: 0.006, h: 95 };
    const h = c.h, r0 = c.C / Math.max(1e-6, cmax(c.L, h)), D = TRACK.deep;
    if (r0 >= TRACK.pigment && c.C >= TRACK.minC) { const k = cusp(h), Lmax = h >= 80 && h <= 115 ? 0.82 : h >= 120 && h <= 220 ? 0.56 : 0.64;
      const L = clamp(0.5 * c.L + 0.5 * k.L - 0.06 - D, 0.38 - D / 2, Lmax - D); return { track: "pigment", L, C: Math.min(0.95 * cmax(L, h), 0.23), h }; }
    if (r0 >= TRACK.dye && c.C >= TRACK.minC) { const L = clamp(c.L - 0.2, 0.3, 0.42); const m = cmax(L, h); return { track: "dye", L, C: Math.min(Math.max(c.C, 0.6 * m), 0.85 * m, 0.2), h }; }
    const L = clamp(c.L, 0.26, 0.82); return { track: "cloth", L, C: clamp(Math.min(c.C, 0.4 * cmax(L, h)), 0.02, 0.07), h };
  }

  function tone(brandColour, palette) {
    const c = oklch(brandColour) || { L: 0.5, C: 0, h: NEUTRAL_H }, neutral = c.C < NEUTRAL_C, b = bind(c), { L, C, h } = b, light = L >= 0.7;
    let cloth = colour(L, C, h), foil = null;
    if (light) foil = colour(FOIL.dark[0], Math.min(C, FOIL.dark[1]), h);
    else foil = neutral ? colour(...FOIL.silver) : colour(...FOIL.gold);
    if (contrast(cloth.hex, foil.hex) < MIN_CONTRAST) { const pale = colour(FOIL.pale[0], FOIL.pale[1], h), dk = colour(FOIL.dark[0], Math.min(C, FOIL.dark[1]), h);
      foil = contrast(cloth.hex, pale.hex) >= contrast(cloth.hex, dk.hex) ? pale : dk; }
    // a mid-lightness pigment can sit where no foil reaches 4.5:1: move the cloth away from its foil until it does
    for (let i = 0; i < 40 && contrast(cloth.hex, foil.hex) < MIN_CONTRAST; i++) cloth = colour(cloth.L + (foil.L > cloth.L ? -0.01 : 0.01), C, h);
    const ink = colour(0.91, 0.03, h), stage = colour(0.165, Math.min(cloth.C, 0.1) * 0.45, h), dim = colour(0.68, 0.03, h);
    // the reader's surround: the cloth taken deeper with its foil as type (a light cloth gets a light page with dark ink)
    let page = light ? colour(0.9, Math.min(C, 0.03), h) : colour(Math.max(0.18, cloth.L - 0.1), cloth.C * 0.8, h), pageInk = foil;
    for (let i = 0; i < 30 && contrast(page.hex, pageInk.hex) < 7; i++) page = colour(page.L + (pageInk.L > page.L ? -0.01 : 0.01), page.C, h);
    const pool = colour(0.24, Math.min(cloth.C, 0.12) * 0.55, h), poolMid = colour(0.15, Math.min(cloth.C, 0.12) * 0.35, h);
    const out = { cloth, foil, stage, ink, dim, page, pageInk, pool, poolMid }, css = {}, hex = {};
    for (const k in out) { css[k] = out[k].css; hex[k] = out[k].hex; }
    return { ...css, light, neutral, track: b.track, hex, lch: { cloth, foil } };
  }

  const api = { tone, bind, cusp, cmax, oklch, toHex, contrast, luminance, hueGap, NEUTRALS, TRACK, FOIL, MIN_CONTRAST, NEUTRAL_C };
  root.BLTone = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
