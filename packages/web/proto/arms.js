// Brand Lore heraldry: every brand's arms derived from its measured history (docs/DESIGN.md §7, DECISIONS "generated arms").
// deriveArms and blazon are pure (no DOM) so they can move to packages/core later; renderAchievement draws SVG.
(function (root) {
  const HERALDRY_VERSION = "arms-1";
  const METALS = new Set(["Or", "Argent"]);
  const ABBR = { Or: "Or", Argent: "Ar", Gules: "G", Azure: "Az", Vert: "V", Purpure: "Purp", Sable: "S", "Tenné": "T" };
  const NUM = ["", "a", "two", "three", "four", "five", "six"];
  const CHARGES = ["mullet", "roundel", "annulet", "crescent", "lozenge", "mascle", "billet", "cross crosslet", "cross moline", "fleur-de-lis"];
  const PLURAL = { mullet: "mullets", roundel: "roundels", annulet: "annulets", crescent: "crescents", lozenge: "lozenges", mascle: "mascles", billet: "billets", "cross crosslet": "crosses crosslet", "cross moline": "crosses moline", "fleur-de-lis": "fleurs-de-lis" };
  const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
  function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

  // nearest tincture for a hex colour; the raw hex is kept beside it
  function tinctureOf(hex) {
    if (!isHex(hex)) return "Argent";
    const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (d < 0.15) return l > 0.55 ? "Argent" : "Sable";
    if (l < 0.16) return "Sable";
    if (l > 0.92) return "Argent";
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360;
    if (h < 15 || h >= 335) return "Gules";
    if (h < 42) return "Tenné";
    if (h < 70) return "Or";
    if (h < 165) return "Vert";
    if (h < 255) return "Azure";
    return "Purpure";
  }
  const metal = (t) => METALS.has(t);
  const eraColour = (e) => { const c = (e && e.colors) || {}; return [c.primary, c.accent, c.cta, c.text].find(isHex) || "#FFFFFF"; };

  // the arms: a pure function of the brand's measured history and HERALDRY_VERSION
  function deriveArms(b, info) {
    info = info || {}; const repairs = [], key = [];
    const eras = b.eras || [];
    // pieces: one per era, adjacent eras of the same tincture merged
    let pieces = [];
    for (const e of eras) { const hex = eraColour(e), t = tinctureOf(hex); const last = pieces[pieces.length - 1];
      if (last && last.t === t) { last.eras.push(e.n); last.to = e.end; } else pieces.push({ t, hex, eras: [e.n], from: e.start, to: e.end }); }
    if (pieces.length < eras.length) key.push(`${eras.length - pieces.length} neighbouring eras of the same tincture merged`);
    let canton = null;
    if (pieces.length > 8) { const older = pieces.slice(0, pieces.length - 8); pieces = pieces.slice(-8); canton = { t: older[0].t, hex: older[0].hex, count: older.reduce((a, p) => a + p.eras.length, 0) }; key.push(`a canton stands for the ${canton.count} oldest eras`); }
    const k = pieces.length;
    const division = k <= 1 ? "plain" : k === 2 ? "per pale" : k === 3 ? "tierced in pale" : k === 4 ? "quarterly" : k <= 6 ? "paly of six" : "gyronny of eight";
    const slots = division === "paly of six" ? 6 : division === "gyronny of eight" ? 8 : k;
    while (pieces.length < slots) pieces.push({ ...pieces[pieces.length - 1], repeat: true });
    // the line of partition: from the strongest change
    const bds = (info.boundaries && info.boundaries.length ? info.boundaries : b.boundaries) || [];
    const rank = (x) => (x.type === "rebrand" ? 4 : 0) + ({ high: 2, medium: 1 }[x.conf] || 0);
    const top = [...bds].sort((a, c) => rank(c) - rank(a) || String(c.start).localeCompare(String(a.start)))[0];
    let line = "straight";
    if (top && division !== "plain" && division !== "gyronny of eight") {
      const comp = ((top.chips || [])[0] || {}).component;
      line = top.type === "rebrand" ? "indented" : comp === "logo" ? "embattled" : comp === "type" ? "engrailed" : ["primary", "accent", "cta", "surface", "text"].includes(comp) ? "wavy" : "straight"; }
    // a colour that survived: a bordure if it lasted every era, else a chief
    const surv = (info.survival || []).find((s) => s.kind === "colour" && s.headline && !s.neutral) || (info.survival || []).find((s) => s.kind === "colour" && !s.neutral && s.eras && s.eras.n >= 2);
    let chief = null, bordure = null;
    if (surv && surv.shades && surv.shades.length) { const hex = surv.shades[surv.shades.length - 1].hex, t = tinctureOf(hex); const all = surv.eras && surv.eras.n === surv.eras.of;
      (all ? (bordure = { t, hex }) : (chief = { t, hex, since: surv.since })); }
    // charges: one per rebrand, in the latest accent
    const rebrands = bds.filter((x) => x.type === "rebrand").length;
    const last = eras[eras.length - 1] || {}; const ac = (last.colors && (last.accent || last.colors.accent)) || (last.colors && last.colors.cta) || eraColour(last);
    let charges = rebrands ? { type: CHARGES[hash(b.host) % CHARGES.length], count: rebrands, t: tinctureOf(ac), hex: ac } : null;
    // rule of tincture: a charge, chief or bordure may not be metal on metal or colour on colour; the era pieces are never changed
    const fieldClasses = new Set(pieces.map((p) => metal(p.t)));
    const fix = (el, what) => { if (!el) return; const onlyOne = fieldClasses.size === 1 && fieldClasses.has(metal(el.t)); if (!onlyOne) return;
      const was = el.t; el.t = metal(el.t) ? "Sable" : (/^#/.test(el.hex) && tinctureOf(el.hex) === "Or" ? "Or" : "Argent"); repairs.push(`${what} ${was} would sit ${metal(was) ? "metal on metal" : "colour on colour"}; drawn ${el.t}`); };
    fix(charges && !chief ? charges : null, "the charges"); fix(chief, "the chief"); fix(bordure, "the bordure");
    if (charges && chief) { const onChief = false; if (!onChief && fieldClasses.size === 1 && fieldClasses.has(metal(charges.t))) fix(charges, "the charges"); }
    if (canton && chief) { key.push("the canton gives way to the chief"); canton = null; }
    // motto: the headline held longest
    const runs = info.headlines || []; const held = [...runs].sort((a, c) => (c.n || 0) - (a.n || 0))[0];
    // motto: at most 6 words and 36 letters, never ending on a small word
    const SMALL = new Set(["a", "an", "the", "of", "to", "in", "on", "for", "and", "or", "you", "your", "with", "by", "at", "is", "are", "we", "our"]);
    let words = held ? held.text.replace(/[“”"'.!?,:;—–-]+/g, " ").split(/\s+/).filter(Boolean) : [b.name || ""];
    words = words.slice(0, 6); while (words.join(" ").length > 36 && words.length > 1) words.pop(); while (words.length > 1 && SMALL.has(words[words.length - 1].toLowerCase())) words.pop();
    let motto = words.join(" ").toUpperCase();
    return { version: HERALDRY_VERSION, host: b.host, division, line, pieces, canton, chief, bordure, charges, motto, repairs, key, seed: hash(b.host), eras: eras.length, rebrands, topKind: top ? top.type : null };
  }

  function list(ts) { return ts.length < 2 ? ts.join("") : ts.slice(0, -1).join(", ") + " and " + ts[ts.length - 1]; }
  function blazon(c) {
    const ts = c.pieces.filter((p) => !p.repeat || c.division === "paly of six" || c.division === "gyronny of eight").map((p) => p.t);
    const ln = c.line === "straight" ? "" : ` ${c.line}`; let s;
    if (c.division === "plain") s = ts[0];
    else if (c.division === "quarterly") s = `Quarterly${ln}, ${ts.map((t, i) => ["first", "second", "third", "fourth"][i] + " " + t).join(", ")}`;
    else if (c.division === "paly of six" || c.division === "gyronny of eight") s = `${c.division[0].toUpperCase() + c.division.slice(1)}${ln}, ${list(ts)}`;
    else s = `${c.division[0].toUpperCase() + c.division.slice(1)}${ln} ${list(ts)}`;
    const parts = [s];
    if (c.charges) { const n = Math.min(c.charges.count, 7); const arr = n === 2 ? " in pale" : n === 5 ? " in saltire" : ""; parts.push(n > 6 ? `semé of ${PLURAL[c.charges.type]} ${c.charges.t}` : `${NUM[n]} ${n === 1 ? c.charges.type : PLURAL[c.charges.type]}${arr} ${c.charges.t}`); }
    if (c.chief) parts.push(`a chief ${c.chief.t}`);
    if (c.canton) parts.push(`a canton ${c.canton.t}`);
    let out = parts.join(", "); if (c.bordure) out += `, within a bordure ${c.bordure.t}`;
    return out + ".";
  }
  function gloss(c) {
    const bits = [`${c.eras} ${c.eras === 1 ? "era" : "eras"}`];
    if (c.topKind) bits.push(`the sharpest break, a ${c.topKind}${c.line !== "straight" ? ` (the ${c.line} line)` : ""}`);
    bits.push(c.rebrands ? `${c.rebrands} ${c.rebrands === 1 ? "rebrand" : "rebrands"} (the ${c.charges.count === 1 ? "charge" : "charges"})` : "no rebrand, so no charge");
    if (c.bordure) bits.push("a colour kept in every era (the bordure)"); else if (c.chief) bits.push(`a colour kept since ${c.chief.since ? c.chief.since.slice(0, 4) : "later eras"} (the chief)`);
    return bits.join("; ") + ".";
  }

  // ---------- drawing ----------
  const NS = "http://www.w3.org/2000/svg";
  const el = (t, a = {}, p) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) if (v != null) e.setAttribute(k, v); if (p) p.append(e); return e; };
  const SHIELD = (m = 0) => `M${m} ${m} H${200 - m} V${100} C${200 - m} ${168 - m * 0.4} ${150 - m * 0.3} ${214 - m * 0.9} 100 ${240 - m * 1.2} C${50 + m * 0.3} ${214 - m * 0.9} ${m} ${168 - m * 0.4} ${m} 100 Z`;
  function hatchDefs(defs, id, ink, paper, sp) {
    const pat = (name, w, body, rot) => { const p = el("pattern", { id: `${id}-${name}`, width: w, height: w, patternUnits: "userSpaceOnUse", patternTransform: rot ? `rotate(${rot})` : null }, defs); el("rect", { width: w, height: w, fill: paper }, p); p.insertAdjacentHTML("beforeend", body); };
    const L = (x1, y1, x2, y2, wd = 0.75) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${ink}" stroke-width="${wd}"/>`;
    pat("Gules", sp, L(sp / 2, 0, sp / 2, sp)); pat("Azure", sp, L(0, sp / 2, sp, sp / 2));
    pat("Vert", sp, L(sp / 2, 0, sp / 2, sp), -45); pat("Purpure", sp, L(sp / 2, 0, sp / 2, sp), 45);
    pat("Sable", sp, L(sp / 2, 0, sp / 2, sp, 0.85) + L(0, sp / 2, sp, sp / 2, 0.85));
    pat("Tenné", sp * 1.2, L(0, sp * 0.6, sp * 1.2, sp * 0.6) + L(0, 0, sp * 1.2, sp * 1.2) + L(-sp * 0.6, sp * 0.6, sp * 0.6, sp * 1.8));
    pat("Or", sp * 1.4, `<circle cx="${sp * 0.35}" cy="${sp * 0.35}" r="0.75" fill="${ink}"/><circle cx="${sp * 1.05}" cy="${sp * 1.05}" r="0.75" fill="${ink}"/>`);
    pat("shade", 3, L(1.5, 0, 1.5, 3, 0.6), 35);
  }
  // painted tinctures (the default) or the Petra Sancta hatching (opts.hatch) for one-ink printing
  const PAINT = { Or: "#C99A2E", Argent: "#F4EEDF", Gules: "#A3261F", Azure: "#24508F", Vert: "#2F6A3A", Purpure: "#6E2F6B", Sable: "#221C17", "Tenné": "#B5622A" };
  let painted = true;
  const fillOf = (id, t, paper) => (painted ? PAINT[t] || paper : t === "Argent" ? paper : `url(#${id}-${t})`);
  // a line of partition as an offset profile along a straight edge
  function profile(line, u) { const P = line === "wavy" ? 30 : line === "engrailed" ? 24 : 18, A = line === "wavy" ? 4 : 5, ph = ((u % P) + P) % P / P;
    if (line === "indented") return A * (ph < 0.5 ? ph * 4 - 1 : 3 - ph * 4);
    if (line === "embattled") return ph < 0.5 ? A : -A;
    if (line === "wavy") return A * Math.sin(ph * Math.PI * 2);
    if (line === "engrailed") return A - 2 * A * Math.sin(ph * Math.PI);
    return 0; }
  function vStrip(xa, xb, line, edgeA, edgeB) { const pts = []; for (let y = -10; y <= 250; y += 2) pts.push([xa + (edgeA ? 0 : profile(line, y)), y]); for (let y = 250; y >= -10; y -= 2) pts.push([xb + (edgeB ? 0 : profile(line, y)), y]); return "M" + pts.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join(" L") + " Z"; }
  function chargePath(type, R) {
    const star = (n, r1, r2) => { const p = []; for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, r = i % 2 ? r2 : r1; p.push(`${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`); } return "M" + p.join(" L") + " Z"; };
    const circ = (r) => `M${-r} 0 A${r} ${r} 0 1 0 ${r} 0 A${r} ${r} 0 1 0 ${-r} 0 Z`;
    const dia = (w, h) => `M0 ${-h} L${w} 0 L0 ${h} L${-w} 0 Z`;
    const rect = (x, y, w, h) => `M${x} ${y} h${w} v${h} h${-w} Z`;
    switch (type) {
      case "mullet": return star(5, R, R * 0.4);
      case "roundel": return circ(R * 0.8);
      case "annulet": return circ(R * 0.8) + " " + circ(R * 0.5);
      case "crescent": return `M${-R * 0.8} ${-R * 0.1} A${R * 0.82} ${R * 0.82} 0 1 0 ${R * 0.8} ${-R * 0.1} A${R * 0.66} ${R * 0.66} 0 1 1 ${-R * 0.8} ${-R * 0.1} Z`;
      case "lozenge": return dia(R * 0.62, R);
      case "mascle": return dia(R * 0.62, R) + " " + dia(R * 0.32, R * 0.52);
      case "billet": return rect(-R * 0.42, -R * 0.82, R * 0.84, R * 1.64);
      case "cross crosslet": { const a = R * 0.16, s = R * 0.95, c = R * 0.55, t = R * 0.28; return [rect(-a, -s, a * 2, s * 2), rect(-s, -a, s * 2, a * 2), rect(-t, -c - a, t * 2, a * 2), rect(-t, c - a, t * 2, a * 2), rect(-c - a, -t, a * 2, t * 2), rect(c - a, -t, a * 2, t * 2)].join(" "); }
      case "cross moline": { const a = R * 0.2, s = R * 0.62; const arm = (rot) => `<g transform="rotate(${rot})"><path d="M${-a} 0 V${-s} C${-a * 1.2} ${-R * 0.95} ${-R * 0.62} ${-R * 1.02} ${-R * 0.66} ${-R * 0.72} C${-R * 0.42} ${-R * 0.82} ${-a * 0.3} ${-R * 0.8} 0 ${-s * 0.9} C${a * 0.3} ${-R * 0.8} ${R * 0.42} ${-R * 0.82} ${R * 0.66} ${-R * 0.72} C${R * 0.62} ${-R * 1.02} ${a * 1.2} ${-R * 0.95} ${a} ${-s} V0 Z"/></g>`; return { group: [0, 90, 180, 270].map(arm).join("") }; }
      case "fleur-de-lis": return `M0 ${-R} C${R * 0.28} ${-R * 0.66} ${R * 0.3} ${-R * 0.3} ${R * 0.08} ${R * 0.05} L${R * 0.2} ${R * 0.05} C${R * 0.3} ${-R * 0.42} ${R * 0.9} ${-R * 0.5} ${R * 0.86} ${-R * 0.06} C${R * 0.82} ${R * 0.22} ${R * 0.5} ${R * 0.26} ${R * 0.36} ${R * 0.12} L${R * 0.42} ${R * 0.3} L${R * 0.12} ${R * 0.3} L${R * 0.2} ${R} L${-R * 0.2} ${R} L${-R * 0.12} ${R * 0.3} L${-R * 0.42} ${R * 0.3} L${-R * 0.36} ${R * 0.12} C${-R * 0.5} ${R * 0.26} ${-R * 0.82} ${R * 0.22} ${-R * 0.86} ${-R * 0.06} C${-R * 0.9} ${-R * 0.5} ${-R * 0.3} ${-R * 0.42} ${-R * 0.2} ${R * 0.05} L${-R * 0.08} ${R * 0.05} C${-R * 0.3} ${-R * 0.3} ${-R * 0.28} ${-R * 0.66} 0 ${-R} Z`;
      default: return star(5, R, R * 0.4);
    }
  }
  function chargeSlots(n, chief) { const dy = chief ? 22 : 0, sc = chief ? 0.86 : 1;
    const S = { 1: [[100, 108, 40]], 2: [[100, 72, 26], [100, 150, 26]], 3: [[64, 78, 24], [136, 78, 24], [100, 152, 24]], 4: [[64, 76, 21], [136, 76, 21], [64, 146, 21], [136, 146, 21]],
      5: [[60, 70, 17], [140, 70, 17], [100, 116, 17], [60, 162, 17], [140, 162, 17]], 6: [[50, 66, 15], [100, 66, 15], [150, 66, 15], [74, 118, 15], [126, 118, 15], [100, 170, 15]] };
    if (n <= 6) return S[n].map(([x, y, r]) => [x, dy + y * (chief ? 0.9 : 1) + (chief ? 6 : 0), r * sc]);
    const out = []; for (let row = 0; row < 7; row++) for (let col = 0; col < 6; col++) { const x = 14 + col * 36 + (row % 2 ? 18 : 0), y = dy + 22 + row * 34; out.push([x, y, 10]); } return out; }

  // the achievement: helm, torse, mantling, shield and motto. opts.mode: "full" | "shield"
  function renderAchievement(svg, c, opts = {}) {
    painted = !opts.hatch;
    const ink = opts.ink || "#1A1814", paper = opts.paper || "#FBF8F0", id = `ar${Math.random().toString(36).slice(2, 8)}`, full = opts.mode !== "shield";
    const W = full ? 300 : 200, H = full ? 440 : 240; svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.innerHTML = "";
    const defs = el("defs", {}, svg); hatchDefs(defs, id, ink, paper, opts.spacing || 3.4);
    el("clipPath", { id: `${id}-clip` }, defs).append(el("path", { d: SHIELD(c.bordure ? 13 : 0) }));
    const sx = full ? 50 : 0, sy = full ? 152 : 0; const R = (Math.abs(c.seed) % 1000) / 1000;
    if (full) drawCrest(svg, c, { id, ink, paper, R });
    const g = el("g", { transform: `translate(${sx} ${sy})` }, svg);
    if (c.bordure) el("path", { d: SHIELD(0), fill: fillOf(id, c.bordure.t, paper), stroke: "none" }, g);
    const f = el("g", { "clip-path": `url(#${id}-clip)` }, g); const P = c.pieces, line = c.line;
    const piece = (d, p) => el("path", { d, fill: fillOf(id, p.t, paper), stroke: ink, "stroke-width": 1 }, f);
    if (c.division === "plain") piece("M-10 -10 H210 V250 H-10 Z", P[0]);
    else if (c.division === "per pale" || c.division === "tierced in pale" || c.division === "paly of six") { const n = P.length, w = 200 / n; P.forEach((p, i) => piece(vStrip(i ? i * w : -10, i === n - 1 ? 210 : (i + 1) * w, line, i === 0, i === n - 1), p)); }
    else if (c.division === "quarterly") { const hs = (x0, x1, top) => { const pts = []; for (let x = x0; x <= x1; x += 2) pts.push([x, 120 + profile(line, x)]); return pts; };
      const q = (x0, x1, top) => { const e = hs(x0, x1); const d = top ? `M${x0} -10 L${x1} -10 L` + e.reverse().map((p) => p.join(" ")).join(" L") + " Z" : "M" + e.map((p) => p.join(" ")).join(" L") + ` L${x1} 250 L${x0} 250 Z`; return d; };
      piece(q(-10, 100, true), P[0]); piece(q(100, 210, true), P[1]); piece(q(-10, 100, false), P[2]); piece(q(100, 210, false), P[3]);
      el("path", { d: vStrip(98, 102, line, true, true), fill: "none" }, f); }
    else if (c.division === "gyronny of eight") { const cx = 100, cy = 118, Rr = 400; P.forEach((p, i) => { const a0 = -Math.PI / 2 + (i * Math.PI) / 4, a1 = a0 + Math.PI / 4; piece(`M${cx} ${cy} L${cx + Math.cos(a0) * Rr} ${cy + Math.sin(a0) * Rr} L${cx + Math.cos(a1) * Rr} ${cy + Math.sin(a1) * Rr} Z`, p); }); }
    if (c.canton) el("path", { d: "M-10 -10 H70 V68 H-10 Z", fill: fillOf(id, c.canton.t, paper), stroke: ink, "stroke-width": 1.4 }, f);
    if (c.chief) el("path", { d: "M-10 -10 H210 V58 H-10 Z", fill: fillOf(id, c.chief.t, paper), stroke: ink, "stroke-width": 1.4 }, f);
    if (c.charges) { const n = Math.min(c.charges.count, 7); for (const [x, y, r] of chargeSlots(n, !!c.chief)) { const cp = chargePath(c.charges.type, r); const tg = el("g", { transform: `translate(${x} ${y})`, fill: fillOf(id, c.charges.t, paper), stroke: ink, "stroke-width": 1.2, "fill-rule": "evenodd" }, f);
      if (typeof cp === "object") tg.insertAdjacentHTML("beforeend", cp.group); else el("path", { d: cp }, tg); } }
    if (opts.abbr && !painted) c.pieces.forEach((p, i) => { if (p.repeat) return; const n = c.pieces.length; let x = 100, y = 200;
      if (c.division === "per pale" || c.division === "tierced in pale" || c.division === "paly of six") x = (i + 0.5) * (200 / n); if (c.division === "quarterly") { x = i % 2 ? 150 : 50; y = i < 2 ? (c.chief ? 84 : 40) : 190; }
      if (c.division === "gyronny of eight") { const a = -Math.PI / 2 + ((i + 0.5) * Math.PI) / 4; x = 100 + Math.cos(a) * 70; y = 118 + Math.sin(a) * 70; }
      const t = el("text", { x, y, "text-anchor": "middle", "font-family": "IM Fell English, serif", "font-size": 10, fill: ink, stroke: paper, "stroke-width": 3, "paint-order": "stroke" }, f); t.textContent = ABBR[p.t]; });
    el("path", { d: SHIELD(0), fill: "none", stroke: ink, "stroke-width": 2.6, "stroke-linejoin": "round" }, g);
    if (c.bordure) el("path", { d: SHIELD(13), fill: "none", stroke: ink, "stroke-width": 1.2 }, g);
    if (full) drawMotto(svg, c, { id, ink, paper });
    return svg;
  }
  function drawCrest(svg, c, o) { const { id, ink, paper, R } = o; const cx = 150, main = c.pieces[0].t, mt = c.pieces.find((p) => metal(p.t)), metalT = mt ? mt.t : "Argent";
    // mantling: cut leaves along a curve from the helm out past the shield's flanks and down; the domain's hash varies only the curls
    const L = 6, curl = 0.85 + R * 0.35;
    for (const s of [-1, 1]) { const mg = el("g", {}, svg); const spine = (t) => [cx + s * (30 + 118 * Math.sin(t * Math.PI * 0.55)), 92 + 270 * t];
      for (let i = L - 1; i >= 0; i--) { const t = i / (L - 0.4); const [x, y] = spine(t); const len = (46 - i * 2) * curl; const side = i % 2 ? metalT : main;
        const d = `M${x} ${y} C${x + s * len * 0.9} ${y - len * 0.25} ${x + s * len * 1.25} ${y + len * 0.55} ${x + s * len * 0.75} ${y + len * 1.0} C${x + s * len * 0.55} ${y + len * 0.72} ${x + s * len * 0.22} ${y + len * 0.62} ${x - s * 4} ${y + len * 0.55} Z`;
        el("path", { d, fill: fillOf(id, side, paper), stroke: ink, "stroke-width": 1.5, "stroke-linejoin": "round" }, mg);
        el("path", { d: `M${x + s * 2} ${y + 4} C${x + s * len * 0.6} ${y + len * 0.05} ${x + s * len * 0.95} ${y + len * 0.5} ${x + s * len * 0.72} ${y + len * 0.9}`, fill: "none", stroke: ink, "stroke-width": 0.8 }, mg);
        el("path", { d: `M${x + s * len * 0.75} ${y + len} q${s * 12} 6 ${s * 8} 17 q${-s * 9} -1 ${-s * 11} -10`, fill: paper, stroke: ink, "stroke-width": 1.2, "stroke-linejoin": "round" }, mg); } }
    // great helm, front view, light from the left
    const hg = el("g", {}, svg); const x0 = cx - 38, x1 = cx + 38, top = 60, bot = 140;
    el("path", { d: `M${x0 + 2} ${bot} L${x0} ${top + 26} Q${x0 + 2} ${top} ${cx} ${top - 2} Q${x1 - 2} ${top} ${x1} ${top + 26} L${x1 - 2} ${bot} Z`, fill: paper, stroke: ink, "stroke-width": 2.2, "stroke-linejoin": "round" }, hg);
    el("path", { d: `M${cx + 4} ${top - 1} Q${x1 - 2} ${top} ${x1} ${top + 26} L${x1 - 2} ${bot} L${cx + 4} ${bot} Z`, fill: `url(#${id}-shade)`, stroke: "none" }, hg);
    el("line", { x1: cx, y1: top - 2, x2: cx, y2: bot, stroke: ink, "stroke-width": 1.6 }, hg);
    el("rect", { x: x0 + 5, y: top + 32, width: 66, height: 5, fill: ink }, hg); el("rect", { x: x0 + 5, y: top + 42, width: 66, height: 4, fill: ink }, hg);
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) el("circle", { cx: cx + 10 + q * 7, cy: top + 58 + r * 7, r: 1.3, fill: ink }, hg);
    el("path", { d: `M${x0 + 2} ${bot} L${x0 - 8} ${bot + 12} H${x1 + 8} L${x1 - 2} ${bot}`, fill: paper, stroke: ink, "stroke-width": 1.8, "stroke-linejoin": "round" }, hg);
    // torse: six twists of the main metal and colour, sitting on the crown of the helm
    const n = 6, tx = cx - 34, tW = 68, ty = top - 12; for (let i = 0; i < n; i++) { const x = tx + (i * tW) / n, w = tW / n; el("path", { d: `M${x} ${ty + 12} q${w / 2} -13 ${w + 1} -3 l0 9 q${-w / 2} 11 ${-w - 1} 3 Z`, fill: fillOf(id, i % 2 ? metalT : main, paper), stroke: ink, "stroke-width": 1.2, "stroke-linejoin": "round" }, hg); }
  }
  function drawMotto(svg, c, o) { const { ink, paper } = o; const y = 404, x0 = 40, x1 = 260; const g = el("g", {}, svg);
    el("path", { d: `M${x0 - 16} ${y - 9} L${x0} ${y - 13} L${x0} ${y + 11} L${x0 - 16} ${y + 15} L${x0 - 8} ${y + 3} Z`, fill: paper, stroke: ink, "stroke-width": 1.2 }, g);
    el("path", { d: `M${x1 + 16} ${y - 9} L${x1} ${y - 13} L${x1} ${y + 11} L${x1 + 16} ${y + 15} L${x1 + 8} ${y + 3} Z`, fill: paper, stroke: ink, "stroke-width": 1.2 }, g);
    el("path", { d: `M${x0} ${y - 13} Q150 ${y - 25} ${x1} ${y - 13} L${x1} ${y + 11} Q150 ${y - 1} ${x0} ${y + 11} Z`, fill: paper, stroke: ink, "stroke-width": 1.4 }, g);
    const words = c.motto || ""; let fs = 13; const t = el("text", { x: 150, y: y + 2, "text-anchor": "middle", "font-family": "IM Fell English SC, IM Fell English, serif", "font-size": fs, "letter-spacing": 1.2, fill: ink }, g); t.textContent = words;
    try { while (t.getComputedTextLength() > x1 - x0 - 14 && fs > 7) { fs -= 0.5; t.setAttribute("font-size", fs); } } catch {} }

  const api = { PAINT, HERALDRY_VERSION, tinctureOf, deriveArms, blazon, gloss, renderAchievement, ABBR, METALS };
  root.BLArms = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
