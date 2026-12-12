import { existsSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { finishAnimations, hideModals, joinMotionProbe, measureDom, probeBeforeContent, scrollForLazyLoad, scrollWithProbe, VIEWPORT } from "../src/ingest/render.js";
import type { MotionProbeHeader } from "../src/ingest/types.js";

// The in-page halves of the renderer, run in the same Chromium the pipeline uses, on local fixtures (no network).
const haveChromium = existsSync(chromium.executablePath());

/**
 * page.evaluate callbacks may hold no functions of their own: tsx wraps them in __name(), which the page lacks,
 * and the evaluate then fails silently in production. Every evaluate made through this page is checked, and a
 * violation is also recorded, so a caller that catches the evaluate's error (the probes do) cannot hide it.
 */
const violations: string[] = [];
function guarded(page: Page): Page {
  return new Proxy(page, {
    get(target, key) {
      if (key === "evaluate") {
        return (fn: unknown, arg?: unknown) => {
          const src = String(fn);
          if (/=>|\bfunction\b|__name/.test(src.slice(src.indexOf("=>") + 2))) violations.push(src.slice(0, 120));
          expect(src.slice(src.indexOf("=>") + 2), "no inner functions in page.evaluate").not.toMatch(/=>|\bfunction\b|__name/);
          return target.evaluate(fn as never, arg as never);
        };
      }
      const v = Reflect.get(target, key, target) as unknown;
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

describe.skipIf(!haveChromium)("renderer in-page helpers (real Chromium)", () => {
  let browser: Browser;
  let context: BrowserContext;
  beforeAll(async () => {
    browser = await chromium.launch();
    context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: "reduce" });
  }, 60_000);
  afterAll(async () => { await browser?.close(); });
  afterEach(() => { expect(violations, "no inner functions in page.evaluate").toEqual([]); violations.length = 0; });

  const open = async (html: string) => {
    const page = await context.newPage();
    await page.setContent(html);
    return { page, g: guarded(page) };
  };

  it("scrolls instantly under html{scroll-behavior:smooth}: reaches the lazy content and is back at the top when it returns", async () => {
    const { page, g } = await open(`<html style="scroll-behavior:smooth"><body style="margin:0;height:9000px">
      <script>window.maxY = 0; addEventListener("scroll", function () { if (scrollY > maxY) maxY = scrollY; });</script></body></html>`);
    await scrollForLazyLoad(g);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { maxY: number }).maxY)).toBeGreaterThanOrEqual(5600);
    await page.close();
  });

  it("hideModals counts only dialogs the visitor can see, so a page's own tint layer survives a closed modal", async () => {
    const { page, g } = await open(`<body style="margin:0">
      <div id="search" role="dialog" style="position:fixed;inset:0;visibility:hidden;opacity:0">Search <button aria-label="Close">×</button></div>
      <div id="fade" role="dialog" style="position:fixed;inset:0;opacity:0.01">Newsletter</div>
      <div id="drawer" role="dialog" style="position:fixed;top:0;left:0;width:600px;height:900px;transform:translateX(-100%)">Menu</div>
      <div id="signup" class="modal" style="position:fixed;inset:0;z-index:1000;visibility:hidden">Join <button>Close</button></div>
      <div id="tint" style="position:fixed;inset:0;z-index:-1;background:rgba(0,0,0,.45)"></div>
      <h1>Hero</h1></body>`);
    expect(await hideModals(g)).toBe(0);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("tint")!).display)).toBe("block");
    await page.close();
  });

  it("hideModals hides a visible dialog and its backdrop in any colour syntax (oklab alpha)", async () => {
    const { page, g } = await open(`<body style="margin:0"><h1>Hero</h1>
      <div id="tint" style="position:fixed;inset:0;z-index:50;background:oklab(0 0 0 / 0.5)"></div>
      <div id="welcome" role="dialog" style="position:fixed;top:100px;left:300px;width:800px;height:500px;background:#fff;z-index:60">Welcome</div></body>`);
    expect(await hideModals(g)).toBe(2);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("tint")!).display)).toBe("none");
    await page.close();
  });

  it("finishAnimations reveals entrance animations but not faded-out overlays, and keeps a carousel's translate", async () => {
    const { page, g } = await open(`<body style="margin:0">
      <div id="preloader" style="position:fixed;inset:0;z-index:9999;background:#fff;opacity:0;visibility:hidden">Loading</div>
      <div id="menu" style="position:fixed;inset:0;z-index:5;background:#fff;opacity:0">Menu</div>
      <div id="dropdown" style="position:absolute;top:60px;left:900px;width:320px;height:240px;z-index:1200;opacity:0;visibility:hidden">Products</div>
      <div style="position:relative;width:1440px;height:300px;overflow:hidden">
        <div id="slide" style="position:absolute;left:0;top:0;width:1440px;height:300px;transform:translateX(1440px);opacity:0">Slide 2</div>
      </div>
      <h2 id="enter" style="opacity:0;transform:translateY(40px)">Hello</h2>
      <p id="zoom" style="opacity:0;transform:scale(0.9)">Zoom</p></body>`);
    expect(await finishAnimations(g)).toBe(3);
    const styleOf = (id: string) => page.evaluate((i) => { const s = document.getElementById(i)!.style; return { opacity: s.opacity, visibility: s.visibility, transform: s.transform }; }, id);
    expect(await styleOf("preloader")).toEqual({ opacity: "0", visibility: "hidden", transform: "" });
    expect(await styleOf("menu")).toMatchObject({ opacity: "0" });
    expect(await styleOf("dropdown")).toEqual({ opacity: "0", visibility: "hidden", transform: "" });
    expect(await styleOf("slide")).toEqual({ opacity: "", visibility: "", transform: "translateX(1440px)" });
    expect(await styleOf("enter")).toEqual({ opacity: "", visibility: "", transform: "" });
    expect(await styleOf("zoom")).toEqual({ opacity: "", visibility: "", transform: "" });
    await page.close();
  });

  it("measureDom reads oklch colours: a bg-white/10 ghost is no CTA, and oklch skeleton boxes are reported as sRGB", async () => {
    const box = (bg: string) => `<div style="width:200px;height:100px;background:${bg}"></div>`;
    const { page, g } = await open(`<body style="margin:0;background:#0b0b0f">
      <a id="ghost" href="/contact" style="display:inline-block;width:160px;height:44px;background:oklch(1 0 0 / 0.1);color:#fff">Contact sales</a>
      <a id="solid" href="/start" style="display:inline-block;width:160px;height:44px;background:oklch(0.62 0.21 259);color:#fff">Get started</a>
      <div style="display:flex;gap:8px">${box("oklch(0.928 0.006 264.531)").repeat(6)}</div>
      <div style="display:flex;gap:8px">${box("oklch(0 0 0 / 0.06)").repeat(2)}</div></body>`);
    const dom = await measureDom(g);
    expect(dom.ctaCandidates.map((c) => c.text)).toEqual(["Get started"]);
    const grey = dom.boxes.filter((b) => b.key === "20x10" && b.a === 1);
    expect(grey).toHaveLength(6);
    expect(grey[0]).toMatchObject({ r: expect.closeTo(229, 0), g: expect.closeTo(231, 0), b: expect.closeTo(235, 0) });
    const shimmer = dom.boxes.filter((b) => b.a < 1);
    expect(shimmer).toHaveLength(2);
    expect(shimmer[0]).toMatchObject({ r: 0, g: 0, b: 0, a: 0.06 });
    await page.close();
  });

  it("measureDom ignores horizontally off-screen slides, skip links and 1px screen-reader text", async () => {
    const img = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#e33"/></svg>')}`;
    const cta = (left: number, bg: string, text: string) => `<a href="/s" style="position:absolute;left:${left}px;top:100px;width:160px;height:44px;display:block;background:${bg};color:#fff">${text}</a>`;
    const { page, g } = await open(`<body style="margin:0;overflow-x:hidden">
      <a href="#main" style="position:absolute;left:-9999px;top:0">Skip to content</a>
      <span style="position:absolute;top:0;left:0;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap">Screen reader only description</span>
      <div style="position:relative;width:4320px;height:500px">
        ${cta(0, "#635bff", "Start now")}${cta(1440, "#0a2540", "Start today")}${cta(2880, "#00d4ff", "Start free")}
        <p style="position:absolute;left:1500px;top:200px;margin:0">Second slide headline</p>
        <img src="${img}" width="200" height="200" style="position:absolute;left:400px;top:200px">
        <img src="${img}" width="200" height="200" style="position:absolute;left:1700px;top:200px">
        <div aria-busy="true" style="position:absolute;left:700px;top:200px;width:200px;height:40px"></div>
        <div aria-busy="true" style="position:absolute;left:2000px;top:200px;width:200px;height:40px"></div>
        <div style="position:absolute;left:2900px;top:250px;display:flex">${'<div style="width:200px;height:100px;background:#eee"></div>'.repeat(6)}</div>
      </div></body>`);
    const dom = await measureDom(g);
    expect(dom.ctaCandidates.map((c) => c.text)).toEqual(["Start now"]);
    expect(dom.viewportLinks).toBe(1);
    expect(dom.heroVisibleTextChars).toBe("Start now".length);
    expect(dom.viewportImages).toBe(1);
    expect(dom.busyBoxes).toBe(1);
    expect(dom.boxes.filter((b) => b.r === 238)).toHaveLength(0);
    expect(Object.values(dom.buttonRadii).reduce((a, b) => a + b, 0)).toBe(160 * 44);
    await page.close();
  });

  // ---- render probes (raw measurements; the pattern thresholds live in extract/motion.ts) ----

  /** The plan's sticky rule, applied to the raw steps only to read them: visible, within 4 px of the top, half the viewport wide, past 1.5 viewports. */
  const pinnedSteps = (h: MotionProbeHeader | null) =>
    (h?.steps ?? []).filter((s) => s.scrollY > 1.5 * VIEWPORT.height && s.visible && Math.abs(s.top) <= 4 && s.width >= VIEWPORT.width / 2).length;

  it("motion probe: a sticky header stays pinned past 1.5 viewports, a static one scrolls away, one parked off screen sideways is not the header", async () => {
    const body = (header: string) => `<body style="margin:0;overflow-x:hidden">${header}<main style="height:5000px;padding-top:120px"><h1>Title</h1><p>Copy</p></main></body>`;
    const sticky = await open(body('<header style="position:sticky;top:0;height:64px;background:#fff">Nav</header>'));
    const s = await scrollWithProbe(sticky.g);
    expect(s.error).toBeUndefined();
    expect(s.header).toMatchObject({ label: "header", position: "sticky" });
    expect(s.steps.length).toBeGreaterThanOrEqual(6);
    expect(pinnedSteps(s.header)).toBeGreaterThanOrEqual(2);

    const flat = await open(body('<header style="height:64px;background:#fff">Nav</header>'));
    const f = await scrollWithProbe(flat.g);
    expect(f.error).toBeUndefined();
    expect(f.header).toMatchObject({ label: "header", position: "static" });
    expect(f.header!.steps.find((x) => x.scrollY >= 1400)).toMatchObject({ top: -1400, visible: false });
    expect(pinnedSteps(f.header)).toBe(0);

    const parked = await open(body('<header style="position:fixed;top:0;left:-2000px;width:1440px;height:64px;background:#fff">Menu</header>'));
    const p = await scrollWithProbe(parked.g);
    expect(p.error).toBeUndefined();
    expect(p.header).toBeNull();
    expect(pinnedSteps(p.header)).toBe(0);
    for (const x of [sticky, flat, parked]) await x.page.close();
  });

  it("motion probe: with a tall hero <header>, the header reported is the nav pinned outside it", async () => {
    const { page, g } = await open(`<body style="margin:0">
      <div class="nav" style="position:fixed;top:0;left:0;right:0;height:56px;background:#fff;z-index:10">Nav</div>
      <header style="height:640px;padding-top:56px"><h1>Hero</h1></header>
      <main style="height:5000px"><p>Copy</p></main></body>`);
    const m = await scrollWithProbe(g);
    expect(m.error).toBeUndefined();
    expect(m.header).toMatchObject({ label: "div", position: "fixed" });
    expect(pinnedSteps(m.header)).toBeGreaterThanOrEqual(2);
    await page.close();
  });

  it("motion probe: script-driven parallax moves with the scroll, a CSS animation is time-driven", async () => {
    const { page, g } = await open(`<head><style>@keyframes slide { from { transform: translateX(0) } to { transform: translateX(-400px) } }</style></head>
      <body style="margin:0;height:5000px">
      <aside style="width:200px;height:40px;background:#ccc;animation:slide 2s linear infinite">Logos</aside>
      <figure id="px" style="margin:1200px 0 0;height:300px;background:#eee">Layer</figure>
      <div style="transform:translateX(-50%);margin-left:50%;width:200px">Centred</div>
      <script>addEventListener("scroll", function () { document.getElementById("px").style.transform = "translateY(" + scrollY * 0.3 + "px)"; });</script></body>`);
    const m = await scrollWithProbe(g);
    expect(m.error).toBeUndefined();
    const layer = m.scrollTranslates.find((x) => x.tag === "figure");
    expect(layer).toBeDefined();
    expect(layer!.deltaPx).toBeGreaterThanOrEqual(8);
    expect(layer!.timeDriven).toBe(false);
    const ticker = m.timeDriven.find((x) => x.tag === "aside");
    expect(ticker).toBeDefined();
    expect(Math.abs(ticker!.dx)).toBeGreaterThanOrEqual(8);
    expect(ticker!.rotatesOrScales).toBe(false);
    // Moving during the scroll as well, but on time: never mistaken for scroll-driven motion.
    for (const x of m.scrollTranslates.filter((t) => t.tag === "aside")) expect(x.timeDriven).toBe(true);
    // A translate that never changes is layout.
    expect(m.scrollTranslates.filter((x) => !x.timeDriven).map((x) => x.tag)).toEqual(["figure"]);
    await page.close();
  });

  it("motion probe: counts hidden elements below the fold before finishAnimations, not one parked at left:1600px, a hidden subtree once, or a fading slide", async () => {
    const card = '<div style="opacity:0;height:80px;margin:8px 0">Card</div>';
    const { page, g } = await open(`<body style="margin:0;overflow-x:hidden">
      <h1>Hero</h1><div style="opacity:0;height:40px">Hidden in the first viewport</div>
      <div style="height:1200px"></div>
      ${card.repeat(4)}
      <section style="visibility:hidden;height:200px"><p>One</p><p>Two</p><p>Three</p></section>
      <div style="position:relative;height:120px"><div style="position:absolute;inset:0">Slide 1</div><div style="position:absolute;inset:0;opacity:0">Slide 2</div></div>
      <div style="position:absolute;left:1600px;top:1500px;width:200px;height:80px;opacity:0">Off to the side</div>
      <div style="height:2000px"></div></body>`);
    const m = await scrollWithProbe(g);
    expect(m.error).toBeUndefined();
    expect(m.hiddenBelowFold).toBe(5);
    expect(m.revealedOnScroll).toBe(0);
    expect(await finishAnimations(g)).toBeGreaterThanOrEqual(5);
    await page.close();
  });

  it("motion probe: an element revealed as it scrolls into view counts as revealed", async () => {
    const { page, g } = await open(`<body style="margin:0;height:5000px">
      ${[1500, 2200, 2900].map((top) => `<div class="r" style="position:absolute;top:${top}px;left:100px;width:300px;height:100px;opacity:0">Card</div>`).join("")}
      <script>addEventListener("scroll", function () { for (const el of document.querySelectorAll(".r")) if (el.getBoundingClientRect().top < innerHeight) el.style.opacity = "1"; });</script></body>`);
    const m = await scrollWithProbe(g);
    expect(m.error).toBeUndefined();
    expect(m.revealedOnScroll).toBe(3);
    expect(m.hiddenBelowFold).toBe(0);
    await page.close();
  });

  it("late probe: a hero video is a video with its viewport share, 36px and 72px ones are icon posters; tabs and a slide track are seen", async () => {
    const { page, g } = await open(`<body style="margin:0;overflow-x:hidden">
      <video autoplay muted loop playsinline poster="/media/hero.jpg" style="display:block;width:1440px;height:720px"></video>
      <a href="/stays"><video autoplay muted loop poster="/media/home-icon.png" style="display:block;width:36px;height:36px"></video></a>
      <button><video playsinline poster="/media/tab-icon.png" style="display:block;width:72px;height:72px"></video></button>
      <div role="tablist"><button role="tab" aria-selected="true">One</button><button role="tab" aria-selected="false">Two</button><button role="tab" style="position:absolute;left:1600px">Three</button></div>
      <div style="width:1440px;overflow:hidden"><div id="track" style="display:flex">${'<div style="flex:0 0 600px;height:100px">Slide</div>'.repeat(5)}</div></div></body>`);
    const late = await probeBeforeContent(g);
    expect(late.error).toBeUndefined();
    expect(late.motion.videos).toHaveLength(1);
    expect(late.motion.videos[0]).toMatchObject({ autoplay: true, muted: true, loop: true, top: 0, width: 1440, height: 720, viewportShare: 0.8, hasPoster: true });
    expect(late.icons.posters).toEqual([
      expect.objectContaining({ index: 1, src: "/media/home-icon.png", width: 36, height: 36, inLink: true }),
      expect.objectContaining({ index: 2, src: "/media/tab-icon.png", width: 72, height: 72, inLink: true }),
    ]);
    expect(late.motion.tabs).toEqual({ tablists: 1, visibleTabs: 2, selected: 1 });
    expect(late.motion.tracks[0]).toMatchObject({ children: 5, overflowing: 3 });
    await page.close();
  });

  it("late probe: svgs in document order with rendered size and computed paint, small images, and icon-font glyphs", async () => {
    const { page, g } = await open(`<head><style>
        .ic path { fill: none; stroke: currentColor; stroke-width: 1.5 }
        .glyph::before { content: "\\e900"; font-family: "Pictoset"; font-size: 20px }
      </style></head><body style="margin:0;color:rgb(10, 20, 30);font-family:Arial">
      <svg width="0" height="0" style="position:absolute"><symbol id="i-star" viewBox="0 0 24 24"><path d="M12 2l3 7h7l-6 4 2 7-6-4-6 4 2-7-6-4h7z"/></symbol></svg>
      <a href="/search"><svg class="ic" viewBox="0 0 24 24" style="width:24px;height:24px"><path d="M11 4a7 7 0 1 0 0 14  7 7 0 0 0 0-14z"/><path d="M20 20l-4-4"/></svg></a>
      <svg viewBox="0 0 24 24" width="20" height="20"><use href="#i-star" fill="rgb(200, 0, 0)"/></svg>
      <svg viewBox="0 0 400 300" style="width:400px;height:300px"><rect width="400" height="300" fill="#eee"/><circle cx="200" cy="150" r="80" fill="#c33"/></svg>
      <img src="/img/pin.png" alt="Pin" style="width:32px;height:32px"><img src="/img/photo.jpg" style="width:300px;height:200px">
      <i class="glyph"></i><i class="glyph"></i></body>`);
    const { icons } = await probeBeforeContent(g);
    expect(icons.error).toBeUndefined();
    expect(icons.svgTotal).toBe(4);
    expect(icons.svgs.map((s) => s.index)).toEqual([0, 1, 2, 3]);
    expect(icons.svgs[0]).toMatchObject({ visible: false });
    // Painted by a stylesheet rule, stroke currentColor resolved through the link's colour: neither is in the markup.
    expect(icons.svgs[1]).toMatchObject({ width: 24, height: 24, visible: true, firstPath: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z", fills: ["none"], strokes: ["rgb(0, 0, 238)"], strokeWidth: 1.5, color: "rgb(0, 0, 238)", inLink: true });
    expect(icons.svgs[2]).toMatchObject({ width: 20, height: 20, firstPath: "", fills: ["rgb(200, 0, 0)"], strokes: ["none"], strokeWidth: null, inLink: false });
    expect(icons.svgs[3]).toMatchObject({ width: 400, height: 300, fills: ["rgb(238, 238, 238)", "rgb(204, 51, 51)"] });
    expect(icons.images).toEqual([expect.objectContaining({ index: 0, src: "/img/pin.png", width: 32, height: 32, alt: "Pin" })]);
    expect(icons.fontGlyphs).toEqual([{ family: "Pictoset", count: 2, sizes: [20], pseudo: 2 }]);
    await page.close();
  });

  it("late probe: an icon drawn at scale(2) for an effect keeps its layout size (video poster, image and svg)", async () => {
    const { page, g } = await open(`<body style="margin:0">
      <button><video playsinline poster="/media/tab.png" style="display:block;width:36px;height:36px;transform:scale(2);transform-origin:0 0"></video></button>
      <img src="/img/pin.png" style="display:block;width:24px;height:24px;transform:scale(3);transform-origin:0 0">
      <svg viewBox="0 0 24 24" style="display:block;width:20px;height:20px;transform:scale(2.5);transform-origin:0 0"><path d="M2 2h20v20H2z"/></svg></body>`);
    const { icons } = await probeBeforeContent(g);
    expect(icons.posters).toEqual([expect.objectContaining({ src: "/media/tab.png", width: 36, height: 36 })]);
    expect(icons.images).toEqual([expect.objectContaining({ src: "/img/pin.png", width: 24, height: 24 })]);
    expect(icons.svgs[0]).toMatchObject({ width: 20, height: 20 });
    await page.close();
  });

  it("late probe: a <line> reports fill none, not its unpainted default black, so a line-drawn icon reads as stroke only", async () => {
    const { page, g } = await open(`<body style="margin:0;color:rgb(10, 20, 30)">
      <svg viewBox="0 0 24 24" width="24" height="24"><line x1="4" y1="4" x2="20" y2="20" stroke="currentColor" stroke-width="2"/><line x1="20" y1="4" x2="4" y2="20" stroke="currentColor" stroke-width="2"/></svg>
      <svg viewBox="0 0 24 24" width="24" height="24"><line x1="4" y1="12" x2="20" y2="12" stroke="currentColor"/><polygon points="12,4 20,20 4,20"/></svg></body>`);
    const { icons } = await probeBeforeContent(g);
    expect(icons.error).toBeUndefined();
    expect(icons.svgs[0]).toMatchObject({ fills: ["none"], strokes: ["rgb(10, 20, 30)"], strokeWidth: 2 });
    // Any other shape keeps its computed fill: a polygon with no fill attribute paints black.
    expect(icons.svgs[1]).toMatchObject({ fills: ["none", "rgb(0, 0, 0)"], strokes: ["rgb(10, 20, 30)", "none"] });
    await page.close();
  });

  it("the probes leave page.content() unchanged and delete their stash", async () => {
    const fixture = `<head><style>@keyframes spin { to { transform: rotate(360deg) } } .glyph::before { content: "\\e901"; font-family: "Pictoset" }</style></head>
      <body style="margin:0;height:5000px;overflow-x:hidden">
      <header style="position:sticky;top:0;height:64px;background:#fff"><a href="/"><svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 12h18" stroke="currentColor"/></svg></a><i class="glyph"></i></header>
      <video autoplay muted loop style="display:block;width:1440px;height:600px"></video>
      <div role="tablist"><button role="tab" aria-selected="true">A</button><button role="tab">B</button></div>
      <div style="width:200px;height:20px;animation:spin 1s linear infinite">Spinner</div>
      <figure id="px" style="margin:1200px 0 0;height:300px">Layer</figure>
      ${'<div style="opacity:0;height:80px">Card</div>'.repeat(3)}
      <script>addEventListener("scroll", function () { document.getElementById("px").style.transform = "translateY(" + scrollY * 0.3 + "px)"; });</script></body>`;
    const plain = await open(fixture);
    await scrollForLazyLoad(plain.g);
    await finishAnimations(plain.g);
    // renderSnapshot waits 300 to 500 ms here; the fixture's scroll handler needs that frame to see the return to the top.
    await plain.page.waitForTimeout(300);
    const without = await plain.page.content();

    const probed = await open(fixture);
    const scroll = await scrollWithProbe(probed.g);
    await finishAnimations(probed.g);
    await probed.page.waitForTimeout(300);
    const late = await probeBeforeContent(probed.g);
    const withProbe = await probed.page.content();
    const probe = joinMotionProbe(scroll, late);
    expect(probe.error).toBeUndefined();
    expect(probe.header?.label).toBe("header");
    expect(probe.videos).toHaveLength(1);
    expect(withProbe).toBe(without);
    expect(await probed.page.evaluate(() => Object.keys(window).filter((k) => k.startsWith("__brandlore")))).toEqual([]);
    for (const x of [plain, probed]) await x.page.close();
  });
});
