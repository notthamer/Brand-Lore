// The turning leaf, drawn by the GPU as one sheet of paper (DECISIONS "the paper leaf", owner 2026-12-10 after the press reference).
// The pages at rest are live DOM; while a page turns, its sheet is hidden and this canvas draws it: one mesh across the page, bent by
// paper.js (never stretched, never in strips), its two sides baked to textures ahead of time. A strip-built curl came apart on the
// GPU (Town: a picture floated off its strip mid-turn); one textured mesh cannot.
//
// The canvas lies flat in #sheets, above every sheet, so the book's lean and pose carry it as they carry the pages; its camera is the
// CSS one (#sheets' perspective and origin), so a flat leaf lands on the page beneath it pixel for pixel and the hand-over never shows.
import * as THREE from "three";
import { domToCanvas } from "./vendor/modern-screenshot/index.mjs";

const N = 48, ROWS = 12;
// the lamp of the strips it replaces: up front and a little to the left; a side darkens as it turns away and catches a faint sheen toward it
const LAMP = [-0.2, 0.98], D0 = LAMP[1];
const VERT = `attribute vec2 shade; varying vec2 vUv; varying vec2 vShade;
void main() { vUv = uv; vShade = shade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `uniform sampler2D map; varying vec2 vUv; varying vec2 vShade;
void main() { vec4 t = texture2D(map, vUv); vec3 c = mix(t.rgb * vShade.x, vec3(1.0), vShade.y); gl_FragColor = vec4(c, 1.0);
#include <colorspace_fragment>
}`;

export function createLeaf(box, P = window.BLPaper) {
  const canvas = document.createElement("canvas"); canvas.className = "gl-leaf"; canvas.setAttribute("aria-hidden", "true"); box.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true }); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const V = (ROWS + 1) * (N + 1), pos = new THREE.BufferAttribute(new Float32Array(V * 3), 3); pos.setUsage(THREE.DynamicDrawUsage);
  const idx = []; for (let r = 0; r < ROWS; r++) for (let i = 0; i < N; i++) { const a = r * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const side = (front) => { const g = new THREE.BufferGeometry(), uv = new Float32Array(V * 2), sh = new THREE.BufferAttribute(new Float32Array(V * 2), 2); sh.setUsage(THREE.DynamicDrawUsage);
    for (let r = 0; r <= ROWS; r++) for (let i = 0; i <= N; i++) { const k = r * (N + 1) + i; uv[2 * k] = front ? i / N : 1 - i / N; uv[2 * k + 1] = 1 - r / ROWS; }
    g.setAttribute("position", pos); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("shade", sh); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({ uniforms: { map: { value: null } }, vertexShader: VERT, fragmentShader: FRAG, side: front ? THREE.FrontSide : THREE.BackSide });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; scene.add(mesh); return { mesh, m, sh }; };
  const F = side(true), B = side(false);
  const baked = new WeakMap(), tex = new WeakMap(); let geo = null, on = null, queue = [], busy = false;

  // the canvas covers the spread with room for a leaf standing up toward the reader (perspective grows it by about 7%)
  function layout(pw, ph) {
    const W = box.clientWidth || 2 * pw, H = box.clientHeight || ph, mx = pw * 0.14, my = ph * 0.12;
    const cx0 = -mx, cy0 = -my, cw = W + 2 * mx, chh = H + 2 * my, scale = (box.getBoundingClientRect().width / (box.offsetWidth || 1)) || 1;
    Object.assign(canvas.style, { left: `${cx0}px`, top: `${cy0}px`, width: `${cw}px`, height: `${chh}px` });
    renderer.setPixelRatio(Math.min(3, (devicePixelRatio || 1) * scale)); renderer.setSize(cw, chh, false);
    // the CSS camera: #sheets' perspective, looking straight at its origin (the spine's middle); y up in the scene, down on the page
    const cs = getComputedStyle(box), D = parseFloat(cs.perspective) || 6500, [ox, oy] = cs.perspectiveOrigin.split(" ").map(parseFloat), near = 10;
    camera.position.set(ox, -oy, D); camera.updateMatrixWorld();
    camera.projectionMatrix.makePerspective((cx0 - ox) * near / D, (cx0 + cw - ox) * near / D, (oy - cy0) * near / D, (oy - cy0 - chh) * near / D, near, D * 4);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    geo = { pw, ph, spine: W / 2, key: `${Math.round(pw)}x${Math.round(ph)}@${renderer.getPixelRatio().toFixed(2)}` };
  }

  // a page side baked to a texture at its size on screen; kept until the book is laid out at another size
  async function bake(el) {
    const have = baked.get(el); if (have && have.key === geo.key) return have.canvas;
    // a side not facing the reader is hidden, and its children inherit that; the copy would bake them hidden too, so the side shows while
    // it is copied (its back faces away from the reader, so nothing flashes)
    el.classList.add("baking"); let c;
    try { c = await domToCanvas(el, { width: geo.pw, height: geo.ph, scale: renderer.getPixelRatio(), backgroundColor: null,
      style: { transform: "none", visibility: "visible", backfaceVisibility: "visible", webkitBackfaceVisibility: "visible", position: "relative", inset: "auto", left: "0", top: "0" } }); } finally { el.classList.remove("baking"); }
    baked.set(el, { key: geo.key, canvas: c }); const old = tex.get(el); if (old) old.dispose(); tex.delete(el); return c;
  }
  const sidesOf = (sh) => [sh.querySelector(":scope > .side.r"), sh.querySelector(":scope > .side.l")];
  const isReady = (sh) => !!geo && sidesOf(sh).every((el) => el && baked.get(el) && baked.get(el).key === geo.key);
  async function pump() { if (busy) return; busy = true;
    while (queue.length) { const el = queue.shift(); if (!el.isConnected || (baked.get(el) && baked.get(el).key === geo.key)) continue;
      await new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 400 }) : setTimeout(r, 30)));
      try { await bake(el); renderer.initTexture(texOf(el)); } catch (e) { baked.set(el, { key: "failed", canvas: null }); } }
    busy = false; }
  /** Bake the sides of these sheets ahead of time, nearest first. */
  function warm(sheets) { if (!geo) return; const want = sheets.filter(Boolean).flatMap(sidesOf).filter(Boolean); queue = [...want, ...queue.filter((e) => !want.includes(e))]; pump(); }

  const texOf = (el) => { let t = tex.get(el); if (!t) { t = new THREE.CanvasTexture(baked.get(el).canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; tex.set(el, t); } return t; };
  /** Start drawing this sheet's turn; false when its sides are not baked yet (the turn then stays a plain DOM rotation). */
  function begin(sh) { if (!isReady(sh)) return false; const [r, l] = sidesOf(sh); F.m.uniforms.map.value = texOf(r); B.m.uniforms.map.value = texOf(l); on = sh; canvas.style.visibility = "visible"; return true; }
  /** Pose the leaf for turn state t (paper.js) and draw it. */
  function draw(t) { if (!on || !geo) return;
    const s = P.shape(t, N, ROWS), { pw, ph, spine } = geo, p = pos.array, fs = F.sh.array, bs = B.sh.array;
    for (let r = 0; r <= ROWS; r++) for (let i = 0; i <= N; i++) { const k = r * (N + 1) + i, o = r * (N + 1);
      p[3 * k] = spine + s.x[k] * pw; p[3 * k + 1] = -(r / ROWS) * ph; p[3 * k + 2] = s.z[k] * pw;
      const a = Math.max(0, i - 1), b = Math.min(N, i + 1), th = Math.atan2(s.z[o + b] - s.z[o + a], s.x[o + b] - s.x[o + a]);
      for (const [arr, sg] of [[fs, 1], [bs, -1]]) { const d = sg * (-Math.sin(th) * LAMP[0] + Math.cos(th) * LAMP[1]) - D0;
        arr[2 * k] = d < 0 ? 1 - Math.min(0.5, -d * 0.62) : 1; arr[2 * k + 1] = d > 0 ? Math.min(0.12, d * 2.5) : 0; } }
    pos.needsUpdate = true; F.sh.needsUpdate = true; B.sh.needsUpdate = true; renderer.render(scene, camera);
    // for the checks: how far the leaf bends (spine to fore-edge, degrees, middle row) and how far the head corner leads the foot (page widths)
    const m = (ROWS >> 1) * (N + 1), ang = (a, b) => Math.atan2(s.z[m + b] - s.z[m + a], s.x[m + b] - s.x[m + a]) * 180 / Math.PI;
    canvas.dataset.bend = (ang(0, 1) - ang(N - 1, N)).toFixed(2); canvas.dataset.lead = (s.x[N] - s.x[ROWS * (N + 1) + N]).toFixed(3); }
  /** Hand the page back to the DOM: the canvas clears on the next frame, after the sheet has shown again. */
  function end() { on = null; requestAnimationFrame(() => { if (on) return; renderer.clear(); canvas.style.visibility = "hidden"; }); }
  function dispose() { renderer.dispose(); canvas.remove(); }
  canvas.style.visibility = "hidden";
  { const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true; F.m.uniforms.map.value = blank; B.m.uniforms.map.value = blank;
    try { renderer.compile(scene, camera); renderer.render(scene, camera); renderer.clear(); } catch (e) { /* drawn on first use instead */ } }
  return { canvas, layout, warm, begin, draw, end, dispose, ready: isReady, get active() { return on; }, bake };
}
