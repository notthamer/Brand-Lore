// Brand Lore hardcovers in WebGL (DESIGN.md "The shelf"), lit and moved the way stripe.press's are (measured 2026-12-05):
// a real object per book (boards over a page block, a square back, a hinged front board), bookcloth with a soft sheen and almost no
// gloss, foil that is a little shinier and pressed in, three warm and cool lights with no room reflection, a spot that follows the
// pointer, and shadows on a wall behind the row. The DOM shelf stays the authority: its buttons hold focus, keys, clicks and state;
// every frame each visible book is set where its button stands, turns on a spring toward the state the button shows, slides toward
// the viewer under the pointer and leans a degree or so with it.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// ---------- procedural cloth: a plain weave, warp and weft crossing over and under, with slubs; height turned into a normal map ----------
function weave(size = 256, P = 4) {
  let seed = 9; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const n = size / P, slubA = Array.from({ length: n }, () => 0.7 + 0.6 * rnd()), slubB = Array.from({ length: n }, () => 0.7 + 0.6 * rnd()), H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const tx = Math.floor(x / P), ty = Math.floor(y / P), fx = (x % P + 0.5) / P, fy = (y % P + 0.5) / P, over = (tx + ty) % 2 === 0;
    const warp = Math.sin(Math.PI * fx) * slubA[tx] * (0.55 + 0.45 * Math.sin(Math.PI * fy)), weft = Math.sin(Math.PI * fy) * slubB[ty] * (0.55 + 0.45 * Math.sin(Math.PI * fx));
    H[y * size + x] = (over ? warp : weft) * 0.7 + (rnd() - 0.5) * 0.18; }
  // buckram is not a screen: fibre streaks and slubs of uneven length break the grid up, warp and weft both
  for (let k = 0; k < size * 7; k++) { const x0 = Math.floor(rnd() * size), y0 = Math.floor(rnd() * size), len = 3 + Math.floor(rnd() * 14), v = (rnd() - 0.45) * 0.7, warp = rnd() < 0.5;
    for (let t = 0; t < len; t++) { const xx = warp ? x0 : (x0 + t) % size, yy = warp ? (y0 + t) % size : y0; H[yy * size + xx] += v * Math.sin(Math.PI * (t + 0.5) / len); } }
  const c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d"), img = x.createImageData(size, size), at = (i, j) => H[((j + size) % size) * size + ((i + size) % size)];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const dx = (at(i + 1, j) - at(i - 1, j)) * 1.6, dy = (at(i, j + 1) - at(i, j - 1)) * 1.6, l = Math.hypot(dx, dy, 1), k = (j * size + i) * 4;
    img.data[k] = (-dx / l * 0.5 + 0.5) * 255; img.data[k + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[k + 3] = 255; }
  x.putImageData(img, 0, 0); return c; }
// the pressed hinge: a soft valley a little in from the spine (11% of the board), drawn into a bump canvas
// the joint, pressed deep as a cased book's is (owner, 2026-12-05: "the same dent on the side on all books"): a narrow valley 8% in from
// the spine with a raised lip either side, so the key light draws a dark line beside a bright one down the whole board
function hingeInto(x, w, h, at = 0.08, width = 0.014) {
  const g = x.createLinearGradient(0, 0, w, 0), st = [[0, "#d8d8d8"], [at - 2.6 * width, "#d8d8d8"], [at - 1.2 * width, "#ffffff"], [at, "#000000"], [at + 1.2 * width, "#ffffff"], [at + 2.6 * width, "#d8d8d8"], [1, "#d8d8d8"]];
  for (const [o, c] of st) g.addColorStop(Math.max(0, Math.min(1, o)), c); x.fillStyle = g; x.fillRect(0, 0, w, h); }
const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
// the page block's edge: thin sheets, a little uneven, a cool off-white
function sheets(n = 256) {
  let seed = 3; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const c = canvas(8, n), x = c.getContext("2d");
  for (let y = 0; y < n; y++) { const v = 226 + Math.round(rnd() * 16) - (y % 3 === 0 ? 12 : 0); x.fillStyle = `rgb(${v},${v},${v + 2})`; x.fillRect(0, y, 8, 1); }
  return c; }

// motion: first measured on stripe.press (the turn t90 about 170 ms with a 2 to 3% overshoot, hover at rate 10/s), then slowed at the
// owner's word (2026-12-11, "too fast, slow a bit and make it smooth"): the turn is critically damped, about 450 ms to 90% with no
// overshoot, so it lands with the slots widening under it (--shelf-t in index.html); hover pulls toward the viewer at rate 6/s; the
// pointer lean eases at rate 4/s
const SPRING = { k: 75, c: 17.3 }, HOVER = { pull: 0.185, rate: 6, yaw: 0.8 * Math.PI / 180 }, LEAN = { pitch: 1.3, roll: 1.25, yaw: 0.6, rate: 4 }, FWD = 0.22;
const FLAP = { max: 4 * Math.PI / 180, k: 60, c: 12, gain: 0.00035 };
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
export function mount(host, api, opts = {}) {
  const gl = document.createElement("canvas"); gl.className = "gl-shelf"; gl.setAttribute("aria-hidden", "true"); host.append(gl);
  const renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: true, powerPreference: "high-performance" });
  const DPR = Math.min(2, devicePixelRatio || 1); let ratio = DPR, ema = 0.016, calm = performance.now() + 2000, fast = 0; renderer.setPixelRatio(DPR); renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // brand cloth keeps its measured colour; the light totals are set so a face-on cover reads near its texture
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(18, 1, 10, 30000);
  // lights: no room reflection (it laid a grey sheen over every cloth); a warm key from the upper left in front, a cool fill from the
  // lower left in front with no shadow, a warm ambient, and a cream spot that follows the pointer and casts its own soft shadow
  const ambient = new THREE.AmbientLight(0xeadfce, 0.72);
  const key = new THREE.DirectionalLight(0xffe6c8, 1.45); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 6; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.6;
  const fill = new THREE.DirectionalLight(0xdcf6fa, 1.0);
  const fine = matchMedia("(pointer: fine)").matches;
  const spot = new THREE.SpotLight(0xfff7e2, fine ? 0.9 : 0, 0, 0.36, 0.94, 0); spot.castShadow = fine; spot.shadow.mapSize.set(512, 512); spot.shadow.radius = 3; spot.shadow.bias = -0.0006;
  scene.add(ambient, key, key.target, fill, fill.target, spot, spot.target);
  // the shadow falls on a wall behind the row, not on a floor
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.55 })); wall.receiveShadow = true; scene.add(wall);
  const WEAVE = new THREE.CanvasTexture(weave()); WEAVE.wrapS = WEAVE.wrapT = THREE.RepeatWrapping; WEAVE.anisotropy = 8;
  const HINGE = (() => { const c = canvas(256, 4); hingeInto(c.getContext("2d"), 256, 4); return new THREE.CanvasTexture(c); })();
  const SHEETS = new THREE.CanvasTexture(sheets()); SHEETS.wrapS = SHEETS.wrapT = THREE.RepeatWrapping;
  const GEO = new Map(), geo = (k, make) => GEO.get(k) || (GEO.set(k, make()), GEO.get(k));
  const books = new Map(); let W = 0, H = 0, run = 0, last = 0;
  const ptr = { x: 0, y: 0, sx: -1e4, sy: -1e4, lx: 0, ly: 0, speed: 0, t: 0 }, lean = { x: 0, y: 0 }, spotAt = new THREE.Vector3();
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), v2 = new THREE.Vector2(), hit = new THREE.Vector3();
  // a screen point (css px in the overlay) to the shelf plane z = 0
  const onPlane = (sx, sy) => { v2.set((sx / W) * 2 - 1, -(sy / H) * 2 + 1); ray.setFromCamera(v2, camera); return ray.ray.intersectPlane(plane, hit) ? hit.clone() : null; };

  // bookcloth: a soft sheen (fibre catching light at the edges), almost no gloss, the weave as relief
  function cloth(colour, repeatW, repeatH, extra = {}) {
    const n = WEAVE.clone(); n.needsUpdate = true; n.repeat.set(repeatW, repeatH);
    // the sheen is the cloth lightened toward white, less so the darker the cloth: a black cloth's fibres glint dark, not grey
    const c0 = new THREE.Color(colour), lum = 0.2126 * c0.r + 0.7152 * c0.g + 0.0722 * c0.b, sheen = c0.clone().lerp(new THREE.Color(0xffffff), 0.08 + 0.27 * Math.min(1, lum * 4));
    return new THREE.MeshPhysicalMaterial({ color: colour, normalMap: n, normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.9, metalness: 0, specularIntensity: 0.25,
      sheen: 0.8, sheenRoughness: 0.55, sheenColor: sheen, ...extra }); }
  // a texture upload stalls a frame or two; that is not a slow GPU, so it holds off the resolution drop
  const tex = (c, srgb = true) => { calm = Math.max(calm, performance.now() + 600); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  // the foil maps for a dressed cover, from a white-on-black mask of everything stamped: foil is smoother and catches more light
  // (roughness 0.42 against the cloth's 0.92, specular 1 against 0.25) and is pressed into the board (a bump, with the hinge)
  // three.js ignores a bump map on a material that has a normal map, so the joint is drawn into the cover's own normal map: the weave
  // tiled at its usual size, and down it, 8% in from the spine, a valley with a raised lip either side (the press's deep joint)
  function coverNormal(w, h, cssW) {
    const c = canvas(w, h), x = c.getContext("2d"), tw = 150 * (w / cssW);
    for (let yy = 0; yy < h; yy += tw) for (let xx = 0; xx < w; xx += tw) x.drawImage(WEAVE.image, xx, yy, tw, tw);
    const at = 0.08 * w, wd = Math.max(2, 0.012 * w), A = 1.1, dh = (u) => { const a = Math.abs(u), sg = Math.sign(u) || 1; return 2 * u * Math.exp(-u * u) - 0.35 * Math.exp(-((a - 1.7) ** 2) / 0.4) * (2 * (a - 1.7) / 0.4) * sg; };
    for (let i = Math.floor(at - 3.2 * wd); i <= Math.ceil(at + 3.2 * wd); i++) { const g = A * dh((i - at) / wd), l = Math.hypot(g, 1);
      x.fillStyle = `rgb(${Math.round((-g / l * 0.5 + 0.5) * 255)},128,${Math.round((1 / l * 0.5 + 0.5) * 255)})`; x.fillRect(i, 0, 1, h); }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t; }
  function foilMaps(mask) {
    const w = mask.width, h = mask.height, d = mask.getContext("2d").getImageData(0, 0, w, h), a = canvas(w, h), ax = a.getContext("2d"), o = ax.createImageData(w, h);
    for (let i = 0; i < d.data.length; i += 4) { o.data[i] = o.data[i + 1] = o.data[i + 2] = 255; o.data[i + 3] = d.data[i]; } ax.putImageData(o, 0, 0); // the mask as coverage
    const tinted = (fill) => { const c = canvas(w, h), x = c.getContext("2d"); x.drawImage(a, 0, 0); x.globalCompositeOperation = "source-in"; x.fillStyle = fill; x.fillRect(0, 0, w, h); return c; };
    const rough = canvas(w, h), rx = rough.getContext("2d"); rx.fillStyle = "rgb(235,235,235)"; rx.fillRect(0, 0, w, h); rx.drawImage(tinted("rgb(107,107,107)"), 0, 0);
    const spec = canvas(w, h), sx = spec.getContext("2d"); sx.fillStyle = "rgba(255,255,255,0.25)"; sx.fillRect(0, 0, w, h); sx.drawImage(a, 0, 0);
    const bump = canvas(w, h), bx = bump.getContext("2d"); hingeInto(bx, w, h); bx.globalAlpha = 0.3; bx.drawImage(tinted("#000"), 0, 0); bx.globalAlpha = 1; // foil pressed lighter than the joint
    return { rough: tex(rough, false), spec: tex(spec, false), bump: tex(bump, false), normal: coverNormal(w, h, mask.width / 2), glow: tex(mask, false) }; }

  // one hardcover, in css px: local x from -w/2 (spine) to w/2 (fore-edge), y from 0 (tail) to h (head), z from -d/2 (back) to d/2 (front)
  function makeBook(r, size) {
    const { w, h, d } = size, bt = Math.max(2.2, Math.min(4, d * 0.075)), sq = Math.max(2, h * 0.017), g = new THREE.Group(), clothCol = new THREE.Color(r.ink.cloth);
    const reps = (a, b) => [a / 150, b / 150]; // one weave tile (64 threads) per 150 px: threads about 2.3 px apart, a linen grain you can see at shelf size
    const edge = cloth(clothCol, ...reps(w, h)), coverMat = cloth(clothCol, ...reps(w, h), { bumpMap: HINGE, bumpScale: 6 }), backMat = cloth(clothCol, ...reps(w, h));
    // a square back, as a textbook is bound: the spine is a flat board the depth of the book; the covers run from it to the fore-edge
    const boardW = w - bt + 0.5, bx = -w / 2 + bt + boardW / 2 - 0.5, hingeX = -w / 2 + bt * 0.5;
    const boardGeo = geo(`b${boardW.toFixed(1)}x${h.toFixed(1)}x${bt.toFixed(1)}`, () => new RoundedBoxGeometry(boardW, h, bt, 2, 0.9));
    // the front board hangs on a hinge at the spine, so it can lift a few degrees under the pointer and swing open
    const flap = new THREE.Group(); flap.position.set(hingeX, 0, d / 2 - bt / 2);
    // inside the board, an endpaper; the first leaf under it, plain paper: what an opened cover shows
    const endpaper = new THREE.MeshStandardMaterial({ color: 0xece7dc, roughness: 0.85 }), leaf = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.8 });
    const front = new THREE.Mesh(boardGeo, [edge, edge, edge, edge, coverMat, endpaper]); front.position.set(bx - hingeX, h / 2, 0); flap.add(front);
    const back = new THREE.Mesh(boardGeo, [edge, edge, edge, edge, edge, backMat]); back.position.set(bx, h / 2, -d / 2 + bt / 2);
    const spineMat = cloth(clothCol, d / 150, h / 150, { normalScale: new THREE.Vector2(0.38, 0.38) });
    const spine = new THREE.Mesh(geo(`s${d.toFixed(1)}x${h.toFixed(1)}x${bt.toFixed(1)}`, () => new RoundedBoxGeometry(bt, h, d, 2, 0.9)), [edge, spineMat, edge, edge, edge, edge]); spine.position.set(-w / 2 + bt / 2, h / 2, 0);
    const paper = new THREE.MeshStandardMaterial({ map: SHEETS, roughness: 0.5, color: 0xe9e9e9 }), paperTop = new THREE.MeshStandardMaterial({ map: SHEETS, roughness: 0.5, color: 0xe9e9e9 });
    const pw = w - bt - sq, ph = h - 2 * sq, pd = d - 2 * bt - 0.6;
    const block = new THREE.Mesh(geo(`p${pw.toFixed(1)}x${ph.toFixed(1)}x${pd.toFixed(1)}`, () => new THREE.BoxGeometry(pw, ph, pd)), [paper, paper, paperTop, paperTop, leaf, paper]); block.position.set(-w / 2 + bt + pw / 2, h / 2, 0);
    for (const m of [front, back, spine, block]) { m.castShadow = true; m.receiveShadow = true; }
    g.add(flap, back, spine, block);
    const turn = new THREE.Group(); turn.add(g);
    const b = { r, size, turn, g, flap, mats: { coverMat, backMat, spineMat }, maps: null, rot: Math.PI / 2, vr: 0, z: 0, yaw: 0, fl: 0, vf: 0, opening: null, full: false };
    // textures: the spine always; the cover and back only while the book is near the focus
    api.spineCanvas(r, Math.round(d), Math.round(h)).then((c) => { if (!books.has(r.host)) return; spineMat.map = tex(c); spineMat.color.set(0xffffff); spineMat.needsUpdate = true; kick(); });
    return b; }
  function dress(b, on) {
    if (on === b.full) return; b.full = on; const m = b.mats.coverMat;
    if (on) { const Wc = Math.round(b.size.w), Hc = Math.round(b.size.h); if (Wc < 2 || Hc < 2) { b.full = false; return; }
      api.coverCanvas(b.r, Wc, Hc).then((c) => { if (!b.full) return; m.map = tex(c); m.color.set(0xffffff); m.needsUpdate = true; kick(); });
      if (api.coverMask) api.coverMask(b.r, Wc, Hc).then((mk) => { if (!b.full || !mk || mk.width < 2 || mk.height < 2) return; const f = foilMaps(mk); b.maps = f;
        m.userData.weave = m.userData.weave || m.normalMap; Object.assign(m, { roughnessMap: f.rough, specularIntensityMap: f.spec, specularIntensity: 1, normalMap: f.normal, normalScale: new THREE.Vector2(0.7, 0.7),
          emissiveMap: f.glow, emissive: new THREE.Color(b.r.ink.mark), emissiveIntensity: 0.4 }); m.needsUpdate = true; kick(); }); // the foil gives off a little light of its own
      api.backCanvas(b.r, Wc, Hc).then((c) => { if (!b.full) return; b.mats.backMat.map = tex(c); b.mats.backMat.color.set(0xffffff); b.mats.backMat.needsUpdate = true; kick(); }); }
    else { for (const mm of [m, b.mats.backMat]) if (mm.map) { mm.map.dispose(); mm.map = null; mm.color.set(b.r.ink.cloth); mm.needsUpdate = true; }
      if (b.maps) { for (const t of Object.values(b.maps)) t.dispose(); b.maps = null; Object.assign(m, { roughnessMap: null, specularIntensityMap: null, specularIntensity: 0.25, normalMap: m.userData.weave || m.normalMap, normalScale: new THREE.Vector2(0.42, 0.42), emissiveMap: null, emissive: new THREE.Color(0x000000) }); m.needsUpdate = true; } } }
  function drop(hst) { const b = books.get(hst); if (!b) return; scene.remove(b.turn); if (b.maps) for (const t of Object.values(b.maps)) t.dispose();
    b.turn.traverse((o) => { [].concat(o.material || []).forEach((mm) => { if (mm.map) mm.map.dispose(); if (mm.normalMap) mm.normalMap.dispose(); mm.dispose(); }); }); books.delete(hst); }

  function resize() {
    const rc = host.getBoundingClientRect(); W = Math.max(1, Math.round(rc.width)); H = Math.max(1, Math.round(rc.height));
    renderer.setSize(W, H, false); gl.style.width = W + "px"; gl.style.height = H + "px";
    // one world unit is one css px on the shelf plane; a long lens (18°) stands back and looks very slightly down
    const dist = (H / 2) / Math.tan((camera.fov * Math.PI) / 360); camera.aspect = W / H;
    camera.position.set(0, H * 0.05, dist); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix(); kick(); }
  addEventListener("resize", resize); new ResizeObserver(resize).observe(host);
  addEventListener("pointermove", (e) => { const hb = host.getBoundingClientRect(), now = performance.now(), sx = e.clientX - hb.left, sy = e.clientY - hb.top;
    if (ptr.t) { const dt = Math.max(8, now - ptr.t); ptr.speed = Math.min(4000, Math.hypot(sx - ptr.sx, sy - ptr.sy) / dt * 1000); }
    ptr.t = now; ptr.sx = sx; ptr.sy = sy; ptr.x = Math.max(-1, Math.min(1, (sx / W) * 2 - 1)); ptr.y = Math.max(-1, Math.min(1, (sy / H) * 2 - 1)); kick(); }, { passive: true });
  host.closest(".p-wrap, .pshelf")?.addEventListener("scroll", kick, { passive: true, capture: true });
  // out of view, a renderer does no work. The observer is a hint, not the truth: a hide and a show inside one frame (the reader taking
  // the card, then Esc) can reach it late or not at all, so before stopping the loop the host's real box is checked
  let inView = true; new IntersectionObserver(([e]) => { inView = e.isIntersecting; if (inView) kick(); }).observe(host);
  const onScreen = () => { if (inView) return true; const r = host.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
  // a renderer out of view (another screen, scrolled away) does nothing: no pointer wakes it and no frame is drawn
  function kick() { if (!onScreen()) return; run = Math.max(run, performance.now() + 1100); if (!loop.on) { loop.on = true; last = performance.now(); requestAnimationFrame(loop); } }

  function frame(dt) {
    const hb = host.getBoundingClientRect(), items = api.items(); let moving = false, minY = Infinity, maxY = -Infinity, maxX = -Infinity, minX = Infinity, hMax = 0;
    const seen = new Set(), still = RM();
    // the lean: every book pitches a little with the pointer's height, the face-out book rolls with its side (rate 4/s, no overshoot)
    const lk = ease(LEAN.rate, dt); lean.x += ((still ? 0 : ptr.x) - lean.x) * lk; lean.y += ((still ? 0 : ptr.y) - lean.y) * lk;
    if (Math.abs(lean.x - ptr.x) + Math.abs(lean.y - ptr.y) > 0.002 && !still) moving = true;
    ptr.speed *= Math.exp(-6 * dt);
    for (const it of items) {
      const rc = it.el.getBoundingClientRect(), sx = rc.left - hb.left, sw = rc.width, base = rc.bottom - hb.top;
      if (sx + sw < -80 || sx > W + 80) continue; seen.add(it.r.host);
      let b = books.get(it.r.host);
      const p0 = onPlane(sx + sw / 2, base), p1 = onPlane(sx + sw / 2, rc.top - hb.top); if (!p0 || !p1) continue;
      const hgt = p1.y - p0.y, size = { w: it.cw * (hgt / it.ch), h: hgt, d: it.depth * (hgt / it.ch) };
      if (b) b.turn.visible = true;
      if (!b || Math.abs(b.size.h - size.h) > 1 || Math.abs(b.size.d - size.d) > 1) { if (b) drop(it.r.host); b = makeBook(it.r, size); books.set(it.r.host, b); scene.add(b.turn); b.rot = it.pressed && !it.enter ? it.faceRot : Math.PI / 2; }
      dress(b, it.near);
      // the turn: a spring toward face-out or spine-out
      const tr = it.pressed ? it.faceRot : Math.PI / 2, ar = -SPRING.k * (b.rot - tr) - SPRING.c * b.vr;
      if (still) { b.rot = tr; b.vr = 0; } else { b.vr += ar * dt; b.rot += b.vr * dt; }
      // hover: the spine slides toward the viewer (no lift, no bounce) and turns a hair
      const hz = it.hover && !it.pressed ? HOVER.pull * size.h : 0, hy = it.hover && !it.pressed ? HOVER.yaw : 0, hk = ease(HOVER.rate, dt);
      b.z += (hz - b.z) * (still ? 1 : hk); b.yaw += (hy - b.yaw) * (still ? 1 : hk);
      // the front board lifts a few degrees with the pointer's speed over the face-out book, and springs back
      // opening: the board swings through 162° over the middle of the move while the book comes forward and tips back a little
      let op = 0; if (b.opening) { op = Math.min(1, (performance.now() - b.opening.t0) / b.opening.dur); moving = true; if (op >= 1 && !b.opening.done) { b.opening.done = true; b.opening.res(); } }
      const oe = op < 0.5 ? 4 * op ** 3 : 1 - (-2 * op + 2) ** 3 / 2, sw2 = Math.max(0, Math.min(1, (op - 0.12) / 0.72)), swing = sw2 < 0.5 ? 2 * sw2 * sw2 : 1 - (-2 * sw2 + 2) ** 2 / 2;
      const over = !b.opening && it.pressed && ptr.sx >= sx && ptr.sx <= sx + sw && ptr.sy >= rc.top - hb.top && ptr.sy <= base;
      const tf = it.open != null ? it.open : over && !still ? Math.min(FLAP.max, ptr.speed * FLAP.gain) : 0, af = -FLAP.k * (b.fl - tf) - FLAP.c * b.vf;
      if (b.opening) { b.fl = swing * 2.83; b.vf = 0; } else if (it.open != null || still) { b.fl += (tf - b.fl) * (still ? 1 : ease(5, dt)); b.vf = 0; } else { b.vf += af * dt; b.fl += b.vf * dt; }
      b.flap.rotation.y = -b.fl;
      if (Math.abs(b.rot - tr) > 1e-3 || Math.abs(b.vr) > 1e-3 || Math.abs(b.z - hz) > 0.05 || Math.abs(b.fl - tf) > 1e-3 || Math.abs(b.vf) > 1e-3) moving = true;
      // the front stays on the shelf line as the book turns; the face-out book then comes forward a fifth of its height
      const c = Math.cos(b.rot), s = Math.sin(b.rot), f = Math.max(0, 1 - b.rot / (Math.PI / 2)), front = (b.size.w / 2) * Math.abs(s) + (b.size.d / 2) * Math.abs(c);
      const D = Math.PI / 180;
      b.turn.position.set(p0.x + oe * size.w * 0.18, p0.y + oe * size.h * 0.03, -front + f * FWD * size.h + b.z + oe * size.h * 0.32);
      const tl = it.tilt || { x: 0, z: 0 }; // a pose of its own: a book alone on a page is tipped back and rolled, as the press poses one
      b.turn.rotation.set(tl.x - lean.y * LEAN.pitch * D - oe * 0.16, b.rot + b.yaw + lean.x * LEAN.yaw * D * f + oe * 0.12, tl.z - lean.x * LEAN.roll * D * f);
      minY = Math.min(minY, p0.y); maxY = Math.max(maxY, p1.y); minX = Math.min(minX, p0.x); maxX = Math.max(maxX, p0.x); hMax = Math.max(hMax, size.h);
    }
    for (const [hst, b] of books) if (!seen.has(hst)) { b.turn.visible = false; if (!opts.keep) dress(b, false); }
    if (books.size > 60) [...books.keys()].filter((hst) => !seen.has(hst)).slice(0, books.size - 60).forEach(drop);
    if (minY < Infinity) {
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, span = Math.max(900, maxX - minX + 1200), back = hMax * 1.05;
      wall.position.set(cx, cy, -back); wall.scale.set(span * 1.6, hMax * 4, 1);
      // the key: high to the left and in front; its shadow box covers the row and the wall behind it
      key.position.set(cx - hMax * 1.6, cy + hMax * 1.3, hMax * 0.9); key.target.position.set(cx - hMax * 0.2, cy, -back * 0.5);
      const sc = key.shadow.camera, half = span / 2 + hMax; Object.assign(sc, { left: -half, right: half, top: hMax * 2, bottom: -hMax * 2, near: 10, far: hMax * 8 }); sc.updateProjectionMatrix();
      fill.position.set(cx - hMax * 0.3, cy - hMax * 0.35, hMax * 0.6); fill.target.position.set(cx, cy, 0);
      // the spot: in front of the row, aimed where the pointer is, gliding after it
      if (fine) { const tx = (ptr.sx > -1e3 ? onPlane(ptr.sx, ptr.sy) : null) || new THREE.Vector3(cx, cy, 0); spotAt.lerp(tx, spotAt.lengthSq() ? ease(4, dt) : 1);
        spot.target.position.copy(spotAt); spot.position.set(spotAt.x * 0.5 + cx * 0.5, spotAt.y + hMax * 0.5, hMax * 2.4);
        const sc2 = spot.shadow.camera; sc2.near = hMax * 0.5; sc2.far = hMax * 6; sc2.updateProjectionMatrix(); if (spotAt.distanceTo(tx) > 0.5) moving = true; }
    }
    if (opts.pose) opts.pose(books); // the films set each book by hand, frame by frame (film.js)
    renderer.render(scene, camera); return moving; }
  const RM = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  // adaptive resolution: when frames run slow while books move (a weak or software GPU), draw at a lower pixel ratio until the motion
  // ends, then once more at full sharpness; a GPU that keeps up never leaves full resolution
  function setRatio(r) { if (Math.abs(r - ratio) < 0.01) return; ratio = r; renderer.setPixelRatio(r); renderer.setSize(W, H, false); }
  // only sustained slowness lowers it (an exponential average over about ten frames, past 45 ms, outside the first 2 s and any
  // texture upload: shader compiles and uploads stall the first frames on every machine); and it climbs back a step at a time as soon
  // as frames run fast again, without waiting for the books to stop (the pointer keeps them moving)
  function loop(t) { const raw = (t - last) / 1000, dt = Math.min(0.05, raw); last = t; ema = ema * 0.9 + Math.min(0.5, raw) * 0.1;
    if (t > calm && ema > 0.045 && ratio > 0.5) { setRatio(Math.max(0.5, ratio * 0.75)); calm = t + 500; fast = 0; }
    else if (ratio < DPR && ema < 0.022 && ++fast > 30) { setRatio(Math.min(DPR, ratio * 1.25)); fast = 0; calm = t + 400; }
    if (!onScreen()) { loop.on = false; return; } const moving = frame(dt || 0.016);
    if (moving || t < run) requestAnimationFrame(loop);
    else { loop.on = false; if (ratio < DPR) { setRatio(DPR); frame(0); } ema = 0.016; } }
  loop.on = false; resize();
  window[opts.key || "__shelf3d"] = { ratio: () => ratio, books: () => [...books.values()].filter((b) => b.turn.visible).length, kept: () => books.size, dressed: () => [...books.values()].filter((b) => b.full).length,
    rot: (hst) => books.get(hst)?.rot, flap: (hst) => books.get(hst)?.fl, z: (hst) => books.get(hst)?.turn.position.z, kick, renderer, frame };
  // open(host): the book opens where it stands and the promise settles when the board is open; close(host): the board springs shut
  function open(hst, dur = 1050) { return new Promise((res) => { const b = books.get(hst); if (!b || !b.turn.visible || RM()) return res(); b.opening = { t0: performance.now(), dur, res, done: false }; kick(); }); }
  // a board closed while its view is hidden (the reader covers it) settles shut at once: no one can see the swing, and a hidden renderer
  // does not run its springs, so it would otherwise stay open until something moved it
  function close(hst) { const b = books.get(hst); if (!b || !b.opening) return; b.opening = null; b.vf = 0;
    if (!onScreen()) { b.fl = 0; b.flap.rotation.y = 0; } kick(); }
  Object.assign(window[opts.key || "__shelf3d"], { open, close, opening: (hst) => !!books.get(hst)?.opening });
  return { kick, open, close }; }
