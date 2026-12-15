// Brand Lore recap: what someone sees when a book's link is sent to them. A story told in taps, in the manner of a year-in-review:
// one card at a time, each building up (a count, the first homepage, every era in a run, every homepage read, the colours stacking,
// the longest look), ending on the 3D book itself, which turns under a finger and opens into the reader.
// It stands alone over the page: a phone visitor never meets the tool's own screens. Tap right to go on, left to go back, hold to pause.
// BLRecap.open(data, hooks) -> { back(), close() }
//   data   { host, brand, eras: [{ year, when, title, pic, shot, colour, lasted }], read, rebrands, redesigns, thumbs: [src] }
//   hooks  { book(glHost, bookEl, pose) -> Promise<{ open, close, kick }>, read() -> Promise, see?(), share(), shelf?(), closed() }
(function (root) {
  const CSS = `
.rc { position: fixed; inset: 0; z-index: 992; display: grid; place-items: center; background: #000; color: #EFEDE8; font: 16px/1.4 "Geist", system-ui, sans-serif; transition: opacity .4s ease; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
.rc.away { opacity: 0; pointer-events: none; }
.rc-stage { position: relative; width: min(100vw, calc(100dvh * .5625)); height: 100dvh; overflow: hidden; background: #050505; }
@media (min-width: 700px) { .rc-stage { height: min(100dvh, 940px); width: calc(min(100dvh, 940px) * .5625); border-radius: 22px; box-shadow: 0 0 0 1px #262627, 0 40px 120px rgba(0,0,0,.7); } }
.rc-bg { position: absolute; inset: 0; width: 100%; height: 100%; opacity: .55; }
.rc-shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,.8) 0%, rgba(0,0,0,.42) 28%, rgba(0,0,0,.6) 62%, rgba(0,0,0,.92) 100%); }
.rc-top { position: absolute; z-index: 6; left: 0; right: 0; top: 0; padding: max(10px, env(safe-area-inset-top, 0px)) 12px 0; }
.rc-bars { display: flex; gap: 4px; } .rc-bars span { flex: 1; height: 3px; border-radius: 2px; background: rgba(239,237,232,.28); overflow: hidden; } .rc-bars i { display: block; height: 100%; width: 0; background: #EFEDE8; } .rc-bars span.done i { width: 100%; }
.rc-head { display: flex; align-items: center; gap: 8px; margin-top: 12px; padding: 0 4px; } .rc-head img { width: 22px; height: 22px; } .rc-head b { flex: 1; font: 900 19px/1 "Doto", monospace; }
.rc-head button { all: unset; cursor: pointer; padding: 0 12px; border-radius: 15px; border: 1px solid rgba(239,237,232,.3); background: rgba(0,0,0,.4); font: 400 11px/28px "Geist Mono", monospace; letter-spacing: .06em; text-transform: uppercase; color: #CFCDC7; }
.rc-head button:focus-visible, .rc-btn:focus-visible { outline: 2px solid #EFEDE8; outline-offset: 2px; }
.rc-card { position: absolute; inset: 0; z-index: 2; box-sizing: border-box; display: none; flex-direction: column; justify-content: center; gap: 14px; padding: 92px 24px max(76px, calc(env(safe-area-inset-bottom, 0px) + 60px)); }
.rc-card.on { display: flex; } .rc-txt, .rc-vis { display: contents; }
.rc-card.on .rc-txt > *, .rc-card.on .rc-vis > * { animation: rc-in .6s cubic-bezier(.2,.7,.2,1) both; animation-delay: calc(var(--o, 0) * 90ms); }
@keyframes rc-in { from { opacity: 0; transform: translateY(20px); } }
.rc-k { margin: 0; font: 400 12px/1.4 "Geist Mono", monospace; letter-spacing: .08em; text-transform: uppercase; color: #CFCDC7; }
.rc-big { margin: 0; font: 900 clamp(130px, 30vh, 250px)/.8 "Doto", monospace; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.rc-mid { margin: 0; font: 900 clamp(64px, 12vh, 108px)/.9 "Doto", monospace; font-variant-numeric: tabular-nums; }
.rc-mid.tick { animation: rc-tick .32s cubic-bezier(.2,.8,.2,1); } @keyframes rc-tick { from { opacity: .2; transform: translateY(-14px); } }
.rc-say { margin: 0; font: 500 clamp(23px, 3.5vh, 33px)/1.16 "Geist", sans-serif; letter-spacing: -.01em; text-wrap: balance; }
.rc-sub { margin: 0; font: 400 15px/1.45 "Geist", sans-serif; color: #CFCDC7; text-wrap: pretty; }
.rc-win { border-radius: 12px; overflow: hidden; background: #000; box-shadow: 0 0 0 1px rgba(239,237,232,.26), 0 24px 60px rgba(0,0,0,.6); }
.rc-bar { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; background: #161617; font: 400 11px/1 "Geist Mono", monospace; color: #CFCDC7; }
.rc-bar i { width: 7px; height: 7px; border-radius: 50%; background: #3a3a3c; } .rc-bar span { flex: 1; margin-left: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .rc-bar b { font-weight: 400; color: #EFEDE8; text-transform: uppercase; }
.rc-shot { position: relative; aspect-ratio: 16 / 10; overflow: hidden; background: #0b0b0c; }
.rc-shot img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: top; opacity: 0; transform: scale(1.07); transition: opacity .3s ease, transform .9s cubic-bezier(.2,.7,.2,1); } .rc-shot img.on { opacity: 1; transform: none; }
.rc-chips { display: flex; gap: 4px; height: 10px; } .rc-chips i { flex: var(--f, 1); border-radius: 5px; background: var(--c); box-shadow: inset 0 0 0 1px rgba(239,237,232,.3); opacity: .18; transform: scaleY(.5); transition: opacity .3s, transform .3s; } .rc-chips i.on { opacity: 1; transform: none; }
.rc-mosaic { display: grid; grid-template-columns: repeat(var(--cols), 1fr); gap: 3px; }
.rc-mosaic img { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: cover; object-position: top; border-radius: 2px; opacity: 0; transform: scale(.5); }
.rc-card.on .rc-mosaic img { animation: rc-pop .45s cubic-bezier(.2,.9,.3,1.25) both; animation-delay: calc(var(--i) * var(--step) + 350ms); } @keyframes rc-pop { to { opacity: 1; transform: none; } }
.rc-bands { display: flex; flex-direction: column-reverse; gap: 4px; height: min(44vh, 420px); }
.rc-bands div { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 13px; border-radius: 6px; background: var(--c); color: var(--t); box-shadow: inset 0 0 0 1px rgba(239,237,232,.2); font: 400 12px/1 "Geist Mono", monospace; letter-spacing: .04em; text-transform: uppercase; }
.rc-card.on .rc-bands div { animation: rc-rise .55s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(var(--i) * var(--step) + 300ms); } @keyframes rc-rise { from { opacity: 0; transform: translateY(46px) scaleY(.3); } }
.rc-fin { justify-content: flex-end; gap: 12px; padding-bottom: max(26px, calc(env(safe-area-inset-bottom, 0px) + 18px)); }
.rc-bookwrap { position: relative; flex: 1 1 auto; min-height: 0; } .rc-gl { position: absolute; inset: -30px -24px; pointer-events: none; } .rc-gl canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.rc-book { position: absolute; left: 50%; top: 52%; height: 74%; aspect-ratio: .68; transform: translate(-50%, -50%); cursor: grab; touch-action: none; border-radius: 6px; } .rc-book:active { cursor: grabbing; }
.rc-btns { display: flex; flex-wrap: wrap; gap: 8px; }
.rc-btn { all: unset; box-sizing: border-box; cursor: pointer; height: 48px; padding: 0 22px; border-radius: 24px; background: #EFEDE8; color: #0b0b0b; font: 400 12.5px/48px "Geist Mono", monospace; letter-spacing: .06em; text-transform: uppercase; text-align: center; white-space: nowrap; flex: 1 1 auto; }
.rc-btn.q { flex: 0 0 auto; background: rgba(0,0,0,.4); color: #EFEDE8; box-shadow: inset 0 0 0 1px rgba(239,237,232,.32); }
.rc-foot { margin: 0; font: 400 12.5px/1.45 "Geist", sans-serif; color: #9A968F; }
.rc-hint { position: absolute; z-index: 4; left: 0; right: 0; bottom: max(24px, calc(env(safe-area-inset-bottom, 0px) + 14px)); text-align: center; font: 400 11px/1 "Geist Mono", monospace; letter-spacing: .08em; text-transform: uppercase; color: #B9B6AF; animation: rc-pulse 2.2s ease-in-out infinite; pointer-events: none; } @keyframes rc-pulse { 50% { opacity: .35; } }
.rc-nav { display: none; }
/* a laptop: the story fills the window, the words on the left and the picture on the right */
@media (min-width: 900px) and (min-aspect-ratio: 11/10) {
  .rc-stage { width: 100vw; height: 100dvh; border-radius: 0; box-shadow: none; }
  .rc-shade { background: linear-gradient(90deg, rgba(0,0,0,.9) 0%, rgba(0,0,0,.72) 45%, rgba(0,0,0,.5) 100%), linear-gradient(180deg, rgba(0,0,0,.6) 0%, rgba(0,0,0,0) 22%, rgba(0,0,0,0) 78%, rgba(0,0,0,.7) 100%); }
  .rc-top { padding: 18px 30px 0; } .rc-head { margin-top: 16px; } .rc-head img { width: 26px; height: 26px; } .rc-head b { font-size: 23px; } .rc-head button { font-size: 12px; line-height: 34px; padding: 0 16px; border-radius: 17px; }
  .rc-card { grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); align-items: center; gap: 0 clamp(40px, 6vw, 110px); padding: 110px clamp(56px, 8vw, 150px) 84px; } .rc-card.on { display: grid; }
  .rc-card:has(.rc-vis:empty) { grid-template-columns: minmax(0, 860px); justify-content: center; } .rc-vis:empty { display: none; }
  .rc-txt { display: flex; flex-direction: column; gap: 18px; min-width: 0; max-width: 620px; } .rc-vis { display: flex; align-items: center; justify-content: center; min-width: 0; } .rc-vis > * { width: 100%; }
  .rc-k { font-size: 13px; } .rc-big { font-size: clamp(210px, 40vh, 400px); } .rc-mid { font-size: clamp(96px, 17vh, 180px); } .rc-say { font-size: clamp(30px, 4.6vh, 48px); } .rc-sub { font-size: 17px; max-width: 46ch; }
  .rc-win { max-width: 860px; border-radius: 14px; } .rc-bar { height: 38px; font-size: 13px; padding: 0 14px; } .rc-bar i { width: 9px; height: 9px; }
  .rc-chips { height: 12px; max-width: 520px; } .rc-mosaic { gap: 4px; } .rc-bands { height: min(64vh, 620px); } .rc-bands div { font-size: 14px; padding: 0 18px; border-radius: 8px; }
  .rc-fin { padding-bottom: 84px; } .rc-bookwrap { flex: none; height: min(76vh, 760px); } .rc-book { height: 76%; top: 50%; } .rc-gl { inset: -60px -80px; }
  .rc-btns { margin-top: 6px; } .rc-btn { flex: 0 0 auto; padding: 0 28px; } .rc-foot { font-size: 13.5px; }
  .rc-hint { bottom: 30px; }
  .rc-nav { all: unset; display: grid; place-items: center; position: absolute; z-index: 5; top: 50%; width: 44px; height: 44px; margin-top: -22px; border-radius: 22px; cursor: pointer; color: #CFCDC7; font: 400 20px/1 "Geist Mono", monospace; background: rgba(0,0,0,.35); box-shadow: inset 0 0 0 1px rgba(239,237,232,.22); }
  .rc-nav:hover { color: #EFEDE8; box-shadow: inset 0 0 0 1px #EFEDE8; } .rc-nav:focus-visible { outline: 2px solid #EFEDE8; outline-offset: 2px; } .rc-nav.p { left: 18px; } .rc-nav.n { right: 18px; } .rc-nav[hidden] { display: none; }
}
@media (prefers-reduced-motion: reduce) { .rc-card.on .rc-txt > *, .rc-card.on .rc-vis > *, .rc-card.on .rc-mosaic img, .rc-card.on .rc-bands div, .rc-hint, .rc-mid.tick { animation: none !important; opacity: 1; transform: none; } .rc-shot img { transition: none; } }
`;
  const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === "text") e.textContent = v; else if (k === "class") e.className = v; else e.setAttribute(k, v); } for (const c of kids) if (c != null) e.append(c); return e; };
  const RM = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  // a length of time to the nearest year once it is over a year (the exact dates sit beside it)
  const span = (m) => { const y = Math.round(m / 12); return m >= 12 ? `${y} year${y === 1 ? "" : "s"}` : `${m} month${m === 1 ? "" : "s"}`; };
  const lumOf = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ""); if (!m) return 0; const v = parseInt(m[1], 16); return (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255; };
  const load = (src) => new Promise((res) => { if (!src) return res(null); const i = new Image(); i.decoding = "async"; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  function countUp(el, to, ms) { if (RM()) { el.textContent = String(to); return; } const t0 = performance.now(); const tick = (now) => { const p = Math.min(1, (now - t0) / ms); el.textContent = String(Math.round(to * (1 - (1 - p) ** 3))); if (p < 1 && el.isConnected) requestAnimationFrame(tick); }; el.textContent = "0"; requestAnimationFrame(tick); }
  // a small browser window that holds real homepages; show(i) brings one forward
  function windowOf(data, pics) {
    const date = h("b"), shot = h("div", { class: "rc-shot" }), el = h("div", { class: "rc-win" }, h("div", { class: "rc-bar" }, h("i"), h("i"), h("i"), h("span", { text: data.host }), date), shot), ims = new Map();
    return { el, show(i) { const e = data.eras[i]; date.textContent = e.when; let im = ims.get(i);
      if (!im) { im = h("img", { alt: `${data.brand}'s homepage, ${e.when}`, src: (pics[i] && pics[i].src) || e.shot || "" }); ims.set(i, im); shot.append(im); void im.offsetWidth; }
      for (const [k, x] of ims) x.classList.toggle("on", k === i); } };
  }

  function open(data, hooks = {}) {
    if (!document.getElementById("rc-css")) document.head.append(h("style", { id: "rc-css", text: CSS }));
    const n = data.eras.length, E = data.eras, first = E[0], last = E[n - 1], years = first.year === last.year ? first.year : `${first.year} to ${last.year}`;
    const all = data.months || E.reduce((a, e) => a + Math.max(1, e.lasted), 0);
    const pics = E.map(() => null), shots = E.map(() => null); E.forEach((e, i) => { load(e.pic).then((im) => { pics[i] = im; }); load(e.shot).then((im) => { shots[i] = im; if (i === bgAt) paintBg(i, true); }); });
    const wide = matchMedia("(min-width: 900px) and (min-aspect-ratio: 11/10)").matches;
    const bg = h("canvas", { class: "rc-bg", "aria-hidden": "true" }), bars = h("div", { class: "rc-bars" }), skip = h("button", { type: "button", text: "Skip to the book" });
    const stage = h("div", { class: "rc-stage" }, bg, h("div", { class: "rc-shade" }), h("div", { class: "rc-top" }, bars, h("div", { class: "rc-head" }, h("img", { src: "assets/favicon.svg", alt: "" }), h("b", { text: "Brand Lore" }), skip)));
    const hint = h("div", { class: "rc-hint", text: wide ? "Click, or press → to continue" : "Tap to continue" }), prevB = h("button", { type: "button", class: "rc-nav p", "aria-label": "Back", text: "‹" }), nextB = h("button", { type: "button", class: "rc-nav n", "aria-label": "Next", text: "›" }), box = h("div", { class: "rc", role: "dialog", "aria-label": `${data.brand}'s homepage through the years, a story in ${n > 1 ? "seven" : "five"} cards` }, stage);
    stage.append(hint, prevB, nextB);

    // the wall behind the cards: the era's own homepage woven into tiles, dim
    let bgAt = -1; const COLS = wide ? 32 : 18, ROWS = wide ? 18 : 32;
    function paintBg(i, force) { if (i === bgAt && !force) return; bgAt = i; const W = root.BLWall, im = shots[i], x = bg.getContext("2d"); bg.width = COLS * 20; bg.height = ROWS * 20; x.clearRect(0, 0, bg.width, bg.height); if (!W) return;
      let cols; if (im) { const s = W.sample(im, COLS, ROWS); cols = W.weave(s.lum, s.rgb, E[i].colour, data.signature); } else { const t = W.ramp(E[i].colour, data.signature).tones; cols = Array.from({ length: COLS * ROWS }, (_, k) => t[(k * 7) % 3]); }
      for (let k = 0; k < cols.length; k++) { x.fillStyle = cols[k]; x.beginPath(); x.roundRect((k % COLS) * 20 + 1, Math.floor(k / COLS) * 20 + 1, 18, 18, 3); x.fill(); } }

    // ---------- the cards ----------
    const cards = [];
    // a card's words and its picture sit in two groups: one column in reading order on a phone, side by side on a laptop
    const card = (cls, ms, kids, enter, tick) => { const txt = h("div", { class: "rc-txt" }), vis = h("div", { class: "rc-vis" });
      kids.filter(Boolean).forEach((k, i) => { k.style.setProperty("--o", i); k.style.order = String(i); (/rc-(win|mosaic|bands|bookwrap)/.test(k.className) ? vis : txt).append(k); });
      const el = h("section", { class: "rc-card " + cls }, txt, vis); stage.append(el); cards.push({ el, ms, enter, tick }); return el; };
    { // 1, the hook: how many times
      const num = h("p", { class: "rc-big", text: "0" });
      card("", 4600, [h("p", { class: "rc-k", text: data.host }), num, h("p", { class: "rc-say", text: n > 1 ? `different looks ${data.brand}’s homepage has had since ${first.year}.` : `look. ${data.brand}'s homepage has kept the same one since ${first.year}.` }), h("p", { class: "rc-sub", text: "Every version was kept by the Internet Archive. Here they are." })],
        () => { paintBg(0); countUp(num, n, 900 + n * 60); }); }
    { // 2, where it began
      const w = windowOf(data, pics);
      card("", 4200, [h("p", { class: "rc-k", text: `${first.when} · where it started` }), w.el, h("p", { class: "rc-mid", text: first.year }), h("p", { class: "rc-say", text: first.title })], () => { paintBg(0); w.show(0); }); }
    if (n > 1) { // 3, the run: every era in turn, the years ticking and the colours adding up
      const w = windowOf(data, pics), yr = h("p", { class: "rc-mid", text: E[1].year }), say = h("p", { class: "rc-say" }), chips = h("div", { class: "rc-chips" }, ...E.map((e) => h("i", { style: `--c:${e.colour};--f:${Math.max(1, e.lasted)}` })));
      const per = Math.max(900, Math.min(1700, 9000 / (n - 1))); let at = -1;
      const set = (i) => { if (i === at) return; at = i; w.show(i); paintBg(i); yr.textContent = E[i].year; yr.classList.remove("tick"); void yr.offsetWidth; yr.classList.add("tick"); say.textContent = E[i].title; [...chips.children].forEach((c, k) => c.classList.toggle("on", k <= i)); };
      card("", per * (n - 1) + 1200, [h("p", { class: "rc-k", text: n > 2 ? "Then it kept changing" : "Then it changed" }), w.el, yr, say, chips], () => { at = -1; set(1); }, (t) => set(Math.min(n - 1, 1 + Math.floor(t / per)))); }
    { // 4, the scale: every homepage read, building into a wall
      const T = data.thumbs.length > 60 ? data.thumbs.filter((_, i, a) => Math.floor((i * 60) / a.length) !== Math.floor(((i - 1) * 60) / a.length)) : data.thumbs, cols = wide ? (T.length > 30 ? 8 : T.length > 15 ? 6 : 4) : T.length > 30 ? 6 : T.length > 15 ? 5 : 4;
      const num = h("p", { class: "rc-mid", text: "0" }), mos = h("div", { class: "rc-mosaic", style: `--cols:${cols};--step:${Math.max(18, Math.min(60, 2200 / Math.max(1, T.length))).toFixed(0)}ms` }, ...T.map((src, i) => h("img", { src, alt: "", loading: "eager", style: `--i:${i}` })));
      const facts = [span(all), data.rebrands ? `${data.rebrands} rebrand${data.rebrands === 1 ? "" : "s"}` : null, data.redesigns ? `${data.redesigns} redesign${data.redesigns === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");
      card("", 5600, [h("p", { class: "rc-k", text: "To make this, Brand Lore read" }), num, h("p", { class: "rc-say", text: `archived copies of ${data.host}, one by one.` }), mos, h("p", { class: "rc-k", text: facts })], () => { paintBg(n - 1); countUp(num, data.read || T.length, 2000); }); }
    if (n > 1) { // 5, the colours, stacking up from the first
      const B = E.filter((e, i) => !i || e.colour.toLowerCase() !== E[i - 1].colour.toLowerCase()).slice(-9);
      card("", 5200, [h("p", { class: "rc-k", text: "Its main colour, era by era" }), h("div", { class: "rc-bands", style: `--step:${Math.max(90, Math.min(200, 1400 / B.length)).toFixed(0)}ms` }, ...B.map((e, i) => h("div", { style: `--c:${e.colour};--t:${lumOf(e.colour) > 0.55 ? "#0b0b0b" : "#EFEDE8"};--i:${i}` }, h("span", { text: e.year }), h("span", { text: e.colour.toUpperCase() })))),
        h("p", { class: "rc-say", text: B.length > 1 ? `Its main colour changed ${B.length - 1} time${B.length === 2 ? "" : "s"} in ${span(all)}.` : "One colour, kept the whole way." })], () => paintBg(n - 1)); }
    if (n > 1) { // 6, the longest look
      const li = E.reduce((a, e, i) => (e.lasted > E[a].lasted ? i : a), 0), L = E[li], w = windowOf(data, pics);
      card("", 4800, [h("p", { class: "rc-k", text: "Its longest-lasting look" }), h("p", { class: "rc-mid", text: span(L.lasted) }), w.el, h("p", { class: "rc-say", text: L.title }), h("p", { class: "rc-sub", text: `From ${L.when}${li < n - 1 ? ` to ${E[li + 1].when}` : " to today"}.` })], () => { paintBg(li); w.show(li); }); }
    // 7, the book itself: turn it, open it
    const pose = { rot: 0.5, x: -0.05, z: 0.1 }, glHost = h("div", { class: "rc-gl", "aria-hidden": "true" }), bookEl = h("div", { class: "rc-book", role: "button", tabindex: "0", "aria-label": `Open ${data.brand}'s book` });
    const openBtn = h("button", { type: "button", class: "rc-btn", text: "See the book" }), shareBtn = h("button", { type: "button", class: "rc-btn q", text: "Share" }), again = h("button", { type: "button", class: "rc-btn q", text: "Replay" });
    let gl = null, glAsked = false, drag = null, base = 0.5, raf = 0, opening = false;
    const sway = () => { raf = 0; if (!box.isConnected || box.classList.contains("away") || cur !== cards.length - 1) return; if (!drag && !RM()) pose.rot = base + Math.sin(performance.now() / 1500) * 0.1; if (gl) gl.kick(); raf = requestAnimationFrame(sway); };
    // the story steps aside and the book opens on its own page beneath, in its card
    // the button: the story steps aside onto the book's own page, where the book stands closed to be turned and looked at; a tap there opens it
    const seeNow = () => { if (opening) return; opening = true; box.classList.add("away"); setTimeout(() => { opening = false; api.close(); if (hooks.see) hooks.see(); }, RM() ? 0 : 420); };
    const readNow = async () => { if (opening) return; opening = true; box.classList.add("away"); try { if (hooks.read) await hooks.read(); } finally { opening = false; api.close(); } };
    card("rc-fin", 0, [h("p", { class: "rc-k", text: `${data.host} · ${years}` }), h("p", { class: "rc-say", text: n > 1 ? `All ${n}, bound into one book.` : "Bound into a book." }), h("div", { class: "rc-bookwrap" }, bookEl, glHost),
      h("p", { class: "rc-sub", text: wide ? "Drag it to turn it around. Click it to open and read why each change happened." : "Turn it with your finger. Tap it to open it and read why each change happened." }), h("div", { class: "rc-btns" }, openBtn, shareBtn, again),
      h("p", { class: "rc-foot", text: "Brand Lore is free and open source. Make a book for any brand on a laptop." })],
      () => { paintBg(n - 1); if (!glAsked && hooks.book) { glAsked = true; hooks.book(glHost, bookEl, pose).then((g) => { gl = g; if (!raf) raf = requestAnimationFrame(sway); }).catch(() => {}); } if (!raf) raf = requestAnimationFrame(sway); });
    bookEl.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, rot: pose.rot, moved: 0 }; bookEl.setPointerCapture(e.pointerId); });
    bookEl.addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag.x; drag.moved = Math.max(drag.moved, Math.abs(dx)); pose.rot = Math.max(-0.7, Math.min(Math.PI / 2 + 0.25, drag.rot + dx * 0.012)); if (gl) gl.kick(); });
    const drop = (e) => { if (!drag) return; const tap = drag.moved < 7; base = Math.max(-0.4, Math.min(1.2, pose.rot)); drag = null; if (tap && e.type === "pointerup") readNow(); };
    bookEl.addEventListener("pointerup", drop); bookEl.addEventListener("pointercancel", drop);
    bookEl.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); readNow(); } });
    openBtn.onclick = hooks.see ? seeNow : readNow; shareBtn.onclick = () => hooks.share && hooks.share(); again.onclick = () => go(0);

    // ---------- moving through the story ----------
    for (let i = 0; i < cards.length; i++) bars.append(h("span", {}, h("i")));
    let cur = -1, anim = null, tickRaf = 0, hold = null;
    const ticker = () => { tickRaf = 0; const c = cards[cur]; if (!c || !c.tick || !anim) return; c.tick(anim.currentTime || 0); if (anim.playState === "running" || anim.playState === "paused") tickRaf = requestAnimationFrame(ticker); };
    function go(i) {
      i = Math.max(0, Math.min(cards.length - 1, i)); if (anim) { anim.onfinish = null; anim.cancel(); anim = null; } cancelAnimationFrame(tickRaf); cur = i;
      cards.forEach((c, k) => c.el.classList.toggle("on", k === i)); [...bars.children].forEach((b, k) => b.classList.toggle("done", k < i || (k === i && !cards[i].ms)));
      const c = cards[i], fin = i === cards.length - 1; hint.hidden = fin; skip.hidden = fin; prevB.hidden = i === 0; nextB.hidden = fin; if (c.enter) c.enter();
      if (c.ms && !RM()) { anim = bars.children[i].firstChild.animate([{ width: "0%" }, { width: "100%" }], { duration: c.ms, fill: "forwards", easing: "linear" }); anim.onfinish = () => go(cur + 1); if (c.tick) tickRaf = requestAnimationFrame(ticker); }
      else if (c.ms) { bars.children[i].classList.add("done"); if (c.tick) c.tick(c.ms); }
    }
    const free = (t) => !t.closest("button, a, .rc-book");
    stage.addEventListener("pointerdown", (e) => { if (!free(e.target)) return; hold = { t: performance.now(), x: e.clientX }; if (anim) anim.pause(); });
    stage.addEventListener("pointerup", (e) => { if (!hold) return; const quick = performance.now() - hold.t < 260, r = stage.getBoundingClientRect(); hold = null;
      if (!quick) { if (anim) anim.play(); if (cards[cur].tick && !tickRaf) tickRaf = requestAnimationFrame(ticker); return; }
      if (e.clientX - r.left < r.width * (wide ? 0.12 : 0.3)) go(cur - 1); else if (cur < cards.length - 1) go(cur + 1); else if (anim) anim.play(); });
    stage.addEventListener("pointercancel", () => { hold = null; if (anim) anim.play(); });
    const key = (e) => { if (box.classList.contains("away")) return; if (e.key === "ArrowRight" || (e.key === " " && free(e.target))) { e.preventDefault(); e.stopImmediatePropagation(); go(cur + 1); } else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopImmediatePropagation(); go(cur - 1); } else if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); go(cards.length - 1); } };
    addEventListener("keydown", key, true); skip.onclick = () => go(cards.length - 1); prevB.onclick = () => go(cur - 1); nextB.onclick = () => go(cur + 1);
    document.body.append(box); go(0);
    const api = {
      // the reader was closed: back to the book on its card
      back() { box.classList.remove("away"); if (gl) { gl.close(data.host); gl.kick(); } if (!raf) raf = requestAnimationFrame(sway); },
      close() { removeEventListener("keydown", key, true); if (anim) anim.cancel(); box.remove(); if (hooks.closed) hooks.closed(); },
      get card() { return cur; }, get cards() { return cards.length; }, go,
    };
    return api;
  }
  root.BLRecap = { open };
})(typeof window !== "undefined" ? window : globalThis);
