// Paper unit tests: properties of any turn, not snapshots. Paper never stretches; the leaf lies flat at rest on either side; in
// flight the fore-edge trails the spine; a board never bends; the bend is gone once the leaf has landed; a click turn takes about
// as long as a hand turn (450 to 650 ms to land, stripe.press about 0.6 s); a slow drag let go short of upright falls back.
import { createRequire } from "node:module";
const P = createRequire(import.meta.url)("../paper.js");
let failed = 0, ran = 0; const bad = (why) => { failed++; if (failed <= 25) console.log("FAIL", why); }; const ok = (c, why) => { ran++; if (!c) bad(why); };
const lengthOf = (s, r) => { let L = 0; const o = r * (s.n + 1); for (let i = 1; i <= s.n; i++) L += Math.hypot(s.x[o + i] - s.x[o + i - 1], s.z[o + i] - s.z[o + i - 1]); return L; };
const run = (t, until, ms = 3000) => { const out = []; for (let k = 0; k * 4 < ms; k++) { P.advance(t, 0.004); out.push({ ms: (k + 1) * 4, psi: t.psi, beta: t.beta, s: P.shape(t) }); if (until && until(t)) break; } return out; };

for (const board of [false, true]) for (const dir of [1, -1]) {
  const tag = `${board ? "board" : "paper"} ${dir > 0 ? "forward" : "back"}`;
  const t = P.kick(P.turn(dir, board, dir > 0 ? 0 : -180)); const frames = run(t, (x) => P.settled(x));
  // no stretch in any row at any moment, and never through the pages beneath
  let worstL = 0, below = 0; for (const f of frames) for (let r = 0; r <= f.s.rows; r += 3) { worstL = Math.max(worstL, Math.abs(lengthOf(f.s, r) - 1)); for (let i = 0; i <= f.s.n; i++) if (f.s.z[r * (f.s.n + 1) + i] < -1e-6) below++; }
  ok(worstL < 1e-4, `${tag}: the leaf stretched by ${worstL}`); ok(!below, `${tag}: the leaf went through the pages under it (${below} nodes)`);
  // lands on the far side, flat, in a hand turn's time
  const last = frames[frames.length - 1], landed = frames.find((f) => (dir > 0 ? f.psi >= Math.PI - 1e-9 : f.psi <= 1e-9));
  ok(P.settled(t), `${tag}: did not settle within 3 s`);
  ok(landed && landed.ms >= (board ? 450 : 380) && landed.ms <= (board ? 900 : 650), `${tag}: first landed at ${landed && landed.ms} ms`);
  const fx = last.s.x[last.s.n], fz = Math.max(...last.s.z);
  ok(Math.abs(fx - (dir > 0 ? -1 : 1)) < 0.02 && fz < 0.02, `${tag}: not flat at rest (fore-edge x ${fx.toFixed(3)}, highest z ${fz.toFixed(3)})`);
  // mid-flight: paper's fore-edge trails the spine's angle (it bends), a board is one plane
  const mid = frames.find((f) => Math.abs(f.psi - Math.PI / 2) < 0.12);
  if (mid) { const s = mid.s, n = s.n, tipAng = Math.atan2(s.z[n] - s.z[n - 1], s.x[n] - s.x[n - 1]), rootAng = Math.atan2(s.z[1], s.x[1]);
    if (board) ok(Math.abs(tipAng - rootAng) < 1e-3, `${tag}: a board bent by ${((tipAng - rootAng) / Math.PI * 180).toFixed(2)}°`);
    else ok(dir * (rootAng - tipAng) > 4 * Math.PI / 180, `${tag}: the fore-edge does not trail mid-turn (${((rootAng - tipAng) / Math.PI * 180).toFixed(1)}°)`); }
  else bad(`${tag}: never passed upright`);
}
// flat at rest before a turn starts
{ const s = P.shape(P.turn(1, false, 0)); ok(Math.abs(s.x[s.n] - 1) < 1e-6 && Math.max(...s.z) < 1e-9, "a leaf at rest on the right is not flat"); }
// held at the head, the head corner leads: rows near the head are further over than rows near the foot
{ const t = P.turn(1, false, 0, true); t.grab = 0.1; t.target = Math.PI * 0.55; run(t, null, 500); const s = P.shape(t), head = s.x[s.n], foot = s.x[s.rows * (s.n + 1) + s.n];
  ok(head < foot - 0.01, `held at the head, the head does not lead (head x ${head.toFixed(3)}, foot x ${foot.toFixed(3)})`); }
// a drag let go short of upright falls back where it came from
{ const t = P.turn(1, false, 0, true); t.target = Math.PI * 0.35; run(t, null, 400); t.drag = false; run(t, (x) => P.settled(x)); ok(t.psi === 0, `a page let go at 63° did not fall back (psi ${t.psi.toFixed(3)})`); }
console.log(failed ? `${failed} of ${ran} failed` : `paper: ${ran} passed`); process.exit(failed ? 1 : 0);
