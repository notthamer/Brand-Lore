// Brand Lore paper: a turning leaf as a physical sheet (DECISIONS "the paper leaf", owner 2026-12-10 after the press reference).
// Pure: no DOM, so the reader draws it (leaf.js) and the unit tests (checks/paper.mjs) run it in Node.
//
//   the turn   a plate hinged at the spine under gravity, as before: short of upright it falls back, past it it falls over; air drag
//              slows it and holds its free edge back; held by the edge, the edge follows the pointer and the rest lags; it lands
//              with a small rebound. Boards are rigid, slower and land with less bounce. (Unchanged from the reader's physStep.)
//   the shape  paper bends but never stretches (a developable surface): the leaf is a chain of N equal segments from the spine to
//              the fore-edge, each at its own angle, eased from the angle at the spine toward the angle of the free edge, weighted
//              toward the edge (the press reference: pow(u, 0.49), smoothstep). Positions are the running sum of the segments, so the
//              length is exact whatever the angles. The corner held leads: rows nearer it bend a little further (the tip fold),
//              which gives the cone-like lead of a hand turn. A board never bends.
(function (root) {
  const RAD = Math.PI / 180;
  const PHYS = {
    paper: { G: 40, c: 1.2, kick: 1.3, e: 0.22, air: 3.6, hold: 26, k: 260, kb: 320, zb: 0.32 },
    board: { G: 24, c: 0.5, kick: 1.22, e: 0.1, air: 0, hold: 0, k: 110, kb: 1, zb: 1 },
  };
  // the shape's knobs (the press reference's tuned paper, read from their bundle: bendFalloff 0.49, tipFold 1 with falloff 0.45)
  const SHAPE = { falloff: 0.49, tip: 0.45, tipFrom: 0.45 };
  const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

  /** A new turn: dir +1 lifts the right page over to the left, -1 back; a0 is the sheet's angle now (degrees, 0 flat right, -180 flat left). */
  function turn(dir, board, a0, drag) {
    const psi = (typeof a0 === "number" ? -a0 : dir > 0 ? 0 : 180) * RAD;
    return { phys: true, dir, P: board ? PHYS.board : PHYS.paper, board: !!board, psi, w: 0, beta: 0, bw: 0, slant: 0, grab: 0.5, edge: psi, target: psi, ew: 0, drag: !!drag, angle: -psi / RAD, landed: false, single: false };
  }
  /** A click or key turn: the sheet is kicked so it clears upright and falls over. */
  function kick(t) { t.w = t.dir * t.P.kick * Math.sqrt(2 * t.P.G); return t; }

  /** One step of dt seconds (call with dt <= 1/240 for a stable fall). */
  function step(t, dt) {
    const P = t.P;
    if (t.drag) {
      const prev = t.edge; t.edge += (t.target - t.edge) * (1 - Math.exp(-dt * 38)); t.ew = t.ew * 0.7 + ((t.edge - prev) / dt) * 0.3;
      const want = Math.max(0, Math.min(Math.PI, t.edge - t.dir * P.hold * Math.sin(t.edge) * RAD)), z = 2 * 0.82 * Math.sqrt(P.k);
      t.w += (P.k * (want - t.psi) - z * t.w) * dt; t.psi += t.w * dt;
    } else {
      t.w += (-P.G * Math.cos(t.psi) - P.c * t.w) * dt; t.psi += t.w * dt;
      const bt = P.air * t.w, zb = 2 * P.zb * Math.sqrt(P.kb); t.bw += (P.kb * (bt - t.beta) - zb * t.bw) * dt; t.beta += t.bw * dt;
    }
    if (t.psi >= Math.PI) { t.psi = Math.PI; if (t.w > 0) { if (!t.drag) t.landed = true; t.bw += t.w * 6; t.w = -t.w * P.e; } }
    if (t.psi <= 0) { t.psi = 0; if (t.w < 0) { if (!t.drag) t.landed = true; t.bw += t.w * 6; t.w = -t.w * P.e; } }
    if (t.drag) t.beta = (t.psi - t.edge) / RAD;
    if (t.board) { t.beta = 0; t.bw = 0; }
    const lo = (t.psi - Math.PI) / RAD, hi = t.psi / RAD; if (t.beta > hi || t.beta < lo) { t.beta = Math.max(lo, Math.min(hi, t.beta)); t.bw = 0; }
    if (!t.drag) t.edge = t.psi - t.beta * RAD;
    // the slant: above 0 the head corner leads, below 0 the foot. Held, the corner you hold leads (the grab height sets it); in flight
    // the air holds the foot back, so the head leads
    const smax = t.board ? 0 : t.single ? 0.18 : 0.3, sT = t.drag ? smax * (1 - 2 * t.grab) : Math.min(smax * 0.75, 0.03 * Math.abs(t.w));
    t.slant += (sT - t.slant) * (1 - Math.exp(-dt * (t.drag ? 14 : 7)));
    t.angle = -t.psi / RAD;
  }
  /** Run a span of time in fixed substeps (frame-rate independent). */
  function advance(t, seconds) { let dt = Math.min(0.05, seconds); while (dt > 1e-6) { const d = Math.min(dt, 1 / 240); step(t, d); dt -= d; } }
  /** At rest against a side and still: the turn is over (or a queue is waiting and the edge has nearly settled). */
  function settled(t, hurry) {
    const atWall = t.psi === 0 || t.psi === Math.PI, still = Math.abs(t.w) < 0.3 && Math.abs(t.beta) < 0.5 && Math.abs(t.bw) < 12;
    return !t.drag && t.landed && atWall && (still || (hurry && Math.abs(t.beta) < 4));
  }

  /**
   * The leaf's shape: rows+1 rows (head to foot) of n+1 nodes (spine to fore-edge), in page widths. x runs from the spine toward the
   * fore-edge of a page lying flat on the right (so a turned leaf has negative x), z toward the reader. Returns { x, z, n, rows }.
   */
  function shape(t, n = 48, rows = 12) {
    const x = new Float32Array((rows + 1) * (n + 1)), z = new Float32Array((rows + 1) * (n + 1)), seg = 1 / n;
    const root = t.psi, tip = t.board ? t.psi : t.psi - t.beta * RAD, bend = tip - root;
    for (let r = 0; r <= rows; r++) {
      // the tip fold: rows on the leading corner's side are further over, most at the fore-edge
      const v = r / rows, lean = t.board ? 0 : t.dir * t.slant * (1 - 2 * v) * 2.2;
      let px = 0, pz = 0, o = r * (n + 1); x[o] = 0; z[o] = 0;
      for (let i = 1; i <= n; i++) {
        const u = (i - 0.5) / n, wgt = smooth(Math.pow(u, SHAPE.falloff)), tipw = smooth((u - SHAPE.tipFrom) / (1 - SHAPE.tipFrom));
        let th = root + bend * wgt + lean * Math.abs(bend) * tipw * SHAPE.tip;
        th = Math.max(0, Math.min(Math.PI, th)); // the leaf never passes through the pages under it
        px += seg * Math.cos(th); pz += seg * Math.sin(th); x[o + i] = px; z[o + i] = pz;
      }
    }
    return { x, z, n, rows };
  }
  const api = { PHYS, SHAPE, turn, kick, step, advance, settled, shape };
  root.BLPaper = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
