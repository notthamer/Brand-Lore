import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { completeTruncated, keyframeKind, keyframeShape, motionSignature, parseAnimation, patternVerdict, transformMotion, transformShape } from "../src/extract/motion.js";
import { parseEasing } from "../src/extract/motionparse.js";
import { parseStylesheet } from "../src/extract/pagecss.js";
import type { MotionInputs, MotionProbe } from "../src/extract/signatures.js";
import type { DembrandtResult } from "../src/providers/brandlore/dembrandt.js";

vi.mock("../src/util/env.js", async (orig) => ({ ...(await orig<typeof import("../src/util/env.js")>()), loadEnv: vi.fn(() => ({})) }));
const { extractBrand, renormalise, reusedBrand } = await import("../src/extract/run.js");
const { BrandLoreProvider } = await import("../src/providers/brandlore/index.js");
const { assembleBrand } = await import("../src/providers/brandlore/assemble.js");

const sig = (i: Partial<MotionInputs>) => motionSignature({ css: [], html: "", ...i });
const dem = (motion: DembrandtResult["motion"]): DembrandtResult => ({ motion });
const page = (body: string) => `<html><body>${body}</body></html>`;

function probe(p: Partial<MotionProbe> = {}): MotionProbe {
  return {
    version: 1, reducedMotion: true, viewport: { width: 1440, height: 900 }, scrollHeight: 6000, steps: [0, 900, 1800, 2700, 3600],
    timeDriven: [], header: null, scrollTranslates: [], hiddenBelowFold: 0, revealedOnScroll: 0, videos: [], tabs: { tablists: 0, visibleTabs: 0, selected: 0 }, tracks: [], ...p,
  };
}
const header = (top: (y: number) => number, width = 1440) => ({ label: "header", position: "sticky", steps: [0, 900, 1800, 2700, 3600].map((scrollY) => ({ scrollY, top: top(scrollY), left: 0, width, height: 64, visible: true })) });

describe("durations: Dembrandt first, else the page's own transitions with var() resolved", () => {
  const html = page(`<a class="card">x</a><nav class="menu">m</nav>`);
  const css = [{ text: `:root{--hover:150ms cubic-bezier(0.215,0.61,0.355,1)}
    .card{transition:transform var(--hover),opacity var(--hover)}
    .menu{transition-duration:250ms}
    .unused-widget{transition:all 2s}
    @media (prefers-reduced-motion: reduce){.card{transition:opacity 1ms}}` }];

  it("reads CSS transitions when Dembrandt's lists are empty, only on selectors the page holds", () => {
    const s = sig({ raw: dem({ durations: [], easings: [] }), css, html });
    expect(s.durations).toMatchObject({ source: "css", scale: [150, 250], medianMs: 150, total: 3, tempo: "fast" });
    expect(s.easing).toMatchObject({ family: "ease-out", curve: [0.215, 0.61, 0.355, 1], shares: { "ease-out": 1 } });
    expect(s.caveats).toContain("durations from the CSS: Dembrandt listed none");
  });

  it("keeps Dembrandt's durations when it has them, count-weighted, '0.08s' read as 80 ms", () => {
    const s = sig({ raw: dem({ durations: [{ value: "0.08s", count: 5 }, { value: "0.5s", ms: 500, count: 1 }] }), css, html });
    expect(s.durations).toMatchObject({ source: "dembrandt", scale: [80, 500], medianMs: 80, p90Ms: 500, distinct: 2, total: 6 });
  });
});

describe("easing: truncated values completed only when the CSS holds exactly one completion", () => {
  const one = new Map([["cubic-bezier", [parseEasing("cubic-bezier(0.33, 1, 0.68, 1)")!]]]);
  const two = new Map([["cubic-bezier", [parseEasing("cubic-bezier(0.33, 1, 0.68, 1)")!, parseEasing("cubic-bezier(0.33, 0, 0.67, 1)")!]]]);
  it("completes a unique prefix and refuses an ambiguous one", () => {
    const cut = parseEasing("cubic-bezier(0.33")!;
    expect(completeTruncated(cut, one)?.bezier).toEqual([0.33, 1, 0.68, 1]);
    expect(completeTruncated(cut, two)).toBeUndefined();
    expect(completeTruncated(parseEasing("cubic-bezier(0.3")!, one)).toBeUndefined(); // 0.3 is not 0.33
  });
  it("counts the ambiguous one as truncated and leaves it out of the shares", () => {
    const raw = dem({ easings: [{ value: "ease", count: 3 }], animations: [{ name: "a", easing: "cubic-bezier(0.33", count: 2 }, { name: "b", easing: "cubic-bezier(0.4", count: 1 }] });
    const s = sig({ raw, css: [{ text: ".x{transition:opacity .2s cubic-bezier(.33,1,.68,1)} .y{transition:opacity .2s cubic-bezier(.4,0,.2,1)} .z{transition:opacity .2s cubic-bezier(.4,0,.6,1)}" }] });
    expect(s.easing.truncated).toBe(1);
    expect(s.easing.shares).toEqual({ ease: 0.6, "ease-out": 0.4 });
    expect(s.easing.family).toBe("ease");
  });
});

describe("hover: identity transforms dropped, CSS :hover rules only on selectors the page holds", () => {
  it("drops Dembrandt's identity matrix and none-to-identity, keeps a real lift", () => {
    expect(transformMotion(undefined, "matrix(1, 0, 0, 1, 0, 0)").identity).toBe(true);
    expect(transformMotion("none", "matrix(1, 0, 0, 1, 0, 0)").identity).toBe(true);
    expect(transformMotion(undefined, "matrix(1, 0, 0, 1, 0, -1)")).toEqual({ identity: false, lift: true, scale: false, other: false });
    expect(transformMotion(undefined, "scale(1.05)")).toMatchObject({ scale: true, lift: false });
    expect(transformShape("translateY(calc(-1 * var(--x)))").unknown).toBe(true);

    const identity = sig({ raw: dem({ interactiveDeltas: [{ tag: "a", pattern: "transform", delta: { transform: "matrix(1, 0, 0, 1, 0, 0)" as never } }, { tag: "a", pattern: "transform", delta: { transform: { from: "none", to: "matrix(1, 0, 0, 1, 0, 0)" } } }] }), html: page("<a>x</a>") });
    expect(identity.patterns.hover_transform).toMatchObject({ state: "absent", confidence: "medium" });
    expect(identity.hover.counts.transform).toBe(0);

    const lift = sig({ raw: dem({ interactiveDeltas: [{ tag: "a", pattern: "transform", delta: { transform: "matrix(1, 0, 0, 1, 0, -1)" as never } }, { tag: "a", pattern: "color-shift", delta: { color: { from: "rgb(0, 0, 0)", to: "rgb(9, 9, 9)" } } }] }), html: page("<a>x</a>") });
    expect(lift.patterns.hover_transform).toMatchObject({ state: "present", confidence: "high" });
    expect(lift.patterns.hover_lift).toMatchObject({ state: "present", confidence: "high" });
    expect(lift.hover.counts).toMatchObject({ lift: 1, colour: 1 });
  });

  it("reads :hover rules whose selector exists, including ones that move a custom property another rule draws with", () => {
    const css = [{ text: `.card{box-shadow:0 1px 2px #0002}.card:hover{box-shadow:0 8px 24px #0003}
      .ghost:hover{transform:translateY(-4px)}
      .arrow{transform:var(--tip,translateX(0))} a:hover .arrow{--tip:translateX(3px)}
      .pressed{box-shadow:0 1px 2px #0002}.pressed:hover{box-shadow:inset 0 0 12px #0003,0 1px 2px #0002}` }];
    const s = sig({ raw: dem({ interactiveDeltas: [] }), css, html: page(`<div class="card"></div><a href="/">go <svg class="arrow"></svg></a><button class="pressed">p</button>`) });
    expect(s.patterns.hover_transform).toMatchObject({ state: "present", confidence: "medium" });
    expect(s.patterns.hover_transform.evidence[0].detail).toMatch(/a:hover \.arrow/);
    expect(s.patterns.hover_lift.evidence[0].detail).toMatch(/1 :hover rule\(s\).*\.card:hover/); // the inset shadow is not a lift; .ghost is not on the page
    expect(s.hover.counts).toMatchObject({ shadow: 2, transform: 1, lift: 0 });
  });
});

describe("keyframes: from the CSS, deduped by name, used from the page's rules or Dembrandt's list", () => {
  const css = [{ text: `
    @-webkit-keyframes fadeUp{from{opacity:0;-webkit-transform:translateY(8px)}to{opacity:1;-webkit-transform:none}}
    @keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
    @keyframes k1{to{transform:rotate(360deg)}}
    @keyframes k2{50%{transform:scale(.98)}}
    @keyframes k3{0%{background-position:200% 0}to{background-position:-200% 0}}
    @keyframes k4{from{opacity:1}to{opacity:.2}}
    @keyframes k5{from{transform:translateX(0)}to{transform:translateX(-50%)}}
    .hero h1{animation:fadeUp .6s ease-out both}
    .absent-thing{animation:k4 1s}` }];
  it("dedupes prefixed copies, marks use, and names the kind from what moves", () => {
    const s = sig({ raw: dem({ animations: [{ name: "k1 (spinner)", duration: "1s", easing: "linear", count: 1 }] }), css, html: page(`<section class="hero"><h1>t</h1></section>`) });
    expect(s.keyframes.declared).toBe(6);
    expect(s.keyframes.used).toBe(2);
    expect(s.keyframes.names.slice(0, 2)).toEqual([{ name: "fadeUp", kind: "slide", used: true }, { name: "k1", label: "spinner", kind: "rotate", used: true }]);
    expect(Object.fromEntries(s.keyframes.names.map((k) => [k.name, k.kind]))).toMatchObject({ k2: "pulse", k3: "shimmer", k4: "fade", k5: "slide" });
  });
  it("parses the animation shorthand", () => {
    expect(parseAnimation("marq 20s linear infinite, fade .3s ease-out 1 forwards")).toEqual([
      { name: "marq", durationMs: 20000, easing: expect.objectContaining({ family: "linear" }), infinite: true },
      { name: "fade", durationMs: 300, easing: expect.objectContaining({ family: "ease-out" }), infinite: false },
    ]);
  });
});

describe("marquee: a running infinite linear X loop by 50% or 100%, a <marquee>, or a marquee name", () => {
  const loop = "@keyframes rail{from{transform:translate3d(0,0,0)}to{transform:translate3d(-50%,0,0)}}";
  const html = page(`<div class="logos"><div class="track">a b c</div></div>`);
  it("present for an infinite linear loop on the page, absent when the same keyframes run once", () => {
    const yes = sig({ css: [{ text: `${loop}.track{animation:rail 30s linear infinite}` }], html });
    expect(yes.patterns.marquee).toMatchObject({ state: "present", confidence: "medium" });
    expect(yes.keyframes.names[0].kind).toBe("marquee");
    const once = sig({ css: [{ text: `${loop}.track{animation:rail 30s linear}` }], html });
    expect(once.patterns.marquee).toMatchObject({ state: "absent", confidence: "medium" });
    expect(once.keyframes.names[0].kind).toBe("slide");
    const elsewhere = sig({ css: [{ text: `${loop}.other-page{animation:rail 30s linear infinite}` }], html });
    expect(elsewhere.patterns.marquee.state).toBe("absent");
  });
  it("a pixel translation is no loop by the rule; a <marquee> element and a marquee name are", () => {
    const px = sig({ css: [{ text: "@keyframes m{from{transform:translateX(800px)}to{transform:translateX(-800px)}}.track{animation:m 300s linear infinite}" }], html });
    expect(px.patterns.marquee.state).toBe("absent");
    expect(sig({ html: page("<marquee>news</marquee>") }).patterns.marquee).toMatchObject({ state: "present", confidence: "high" });
    const named = sig({ css: [{ text: "@keyframes logo-marquee{to{transform:translateX(-120px)}}.track{animation:logo-marquee 20s ease infinite}" }], html });
    expect(named.patterns.marquee.state).toBe("present");
  });
  it("the probe adds time-driven sideways motion, and agreement raises confidence", () => {
    const s = sig({ css: [{ text: `${loop}.track{animation:rail 30s linear infinite}` }], html, probe: probe({ timeDriven: [{ tag: "div", dx: -3, dy: 0, width: 2000, height: 40, rotatesOrScales: false }] }) });
    expect(s.patterns.marquee).toMatchObject({ state: "present", confidence: "high" });
    const spinner = sig({ html, probe: probe({ timeDriven: [{ tag: "svg", dx: 2, dy: 0, width: 20, height: 20, rotatesOrScales: true }] }) });
    expect(spinner.patterns.marquee.state).toBe("absent");
  });
});

describe("absence only where the evidence supports it", () => {
  it("without the probe, carousel, sticky header, scroll reveal and parallax are not measured", () => {
    const s = sig({ raw: dem({ interactiveDeltas: [] }), css: [{ text: ".x{color:red}" }], html: page("<div class='x'>x</div>") });
    for (const p of ["carousel", "sticky_header", "scroll_reveal", "parallax"] as const) expect(s.patterns[p]).toEqual({ state: "not_measured", confidence: null, evidence: [] });
    expect(s.render).toBe("not_measured");
    expect(s.patterns.video_background).toMatchObject({ state: "absent", confidence: "high" });
    expect(s.patterns.tab_switching).toMatchObject({ state: "absent", confidence: "medium" });
  });

  it("with the probe they can be absent, at medium at most (reduced-motion capture); a failed probe is not measured", () => {
    const s = sig({ html: page("<div>x</div>"), probe: probe({ header: header(() => -64) }) });
    for (const p of ["carousel", "sticky_header", "scroll_reveal", "parallax"] as const) expect(s.patterns[p]).toMatchObject({ state: "absent", confidence: "medium" });
    expect(s.render).toBe("measured");
    const failed = sig({ html: page("<div>x</div>"), probe: probe({ error: "evaluate threw" }) });
    expect(failed.render).toBe("not_measured");
    expect(failed.patterns.sticky_header.state).toBe("not_measured");
  });

  it("a video in the HTML that the rules cannot place leaves the pattern not measured, not absent", () => {
    const s = sig({ html: page(`<section><h1>t</h1></section><section><video src="v.mp4" controls></video></section>`) });
    expect(s.patterns.video_background.state).toBe("not_measured");
    const hero = sig({ html: page(`<section class="hero"><video autoplay muted loop playsinline src="v.mp4"></video></section><section>more</section>`) });
    expect(hero.patterns.video_background).toMatchObject({ state: "present", confidence: "medium" });
    const tiny = sig({ html: page(`<section><video autoplay muted width="32" height="32"></video></section>`) });
    expect(tiny.patterns.video_background.state).toBe("not_measured");
  });
});

describe("the probe's thresholds", () => {
  it("sticky header: held at one position in the top band at two steps past 1.5 viewports, at least half the viewport wide", () => {
    expect(sig({ probe: probe({ header: header(() => 0) }) }).patterns.sticky_header).toMatchObject({ state: "present", confidence: "high" });
    expect(sig({ probe: probe({ header: header(() => 3.5) }) }).patterns.sticky_header.state).toBe("present");
    // Holding position is what sticky means: a floating nav held 16 px below the edge is sticky (changed 2026-10-31,
    // the first rule measured distance from the edge and called it absent; recorded as post-hoc in the notes).
    expect(sig({ probe: probe({ header: header(() => 16) }) }).patterns.sticky_header.state).toBe("present");
    expect(sig({ probe: probe({ header: header((y) => ((y - 1800) / 900) * 12) }) }).patterns.sticky_header.state).toBe("absent"); // drifting 12 px a step, not held
    expect(sig({ probe: probe({ header: header(() => 400) }) }).patterns.sticky_header.state).toBe("absent"); // held mid-screen: not a header bar
    expect(sig({ probe: probe({ header: header((y) => (y < 1350 ? 0 : -64)) }) }).patterns.sticky_header.state).toBe("absent"); // pinned only near the top
    expect(sig({ probe: probe({ header: header(() => 0, 600) }) }).patterns.sticky_header.state).toBe("absent"); // a narrow bar
    expect(sig({ probe: probe({ steps: [0, 900], header: header(() => 0) }) }).patterns.sticky_header.state).toBe("not_measured"); // page too short
  });

  it("a CSS sticky header rule is low and loses to the probe's measured absence", () => {
    const css = [{ text: ".site-header{position:sticky;top:0}" }];
    const html = page(`<div class="site-header">h</div>`);
    expect(sig({ css, html }).patterns.sticky_header).toMatchObject({ state: "present", confidence: "low" });
    const measured = sig({ css, html, probe: probe({ header: header(() => -64) }) });
    expect(measured.patterns.sticky_header).toMatchObject({ state: "absent", confidence: "medium" });
    expect(measured.patterns.sticky_header.evidence.at(-1)?.detail).toMatch(/^against: /);
  });

  it("scroll reveal, parallax and carousel from the probe; time-driven motion is not parallax", () => {
    expect(sig({ probe: probe({ revealedOnScroll: 3 }) }).patterns.scroll_reveal).toMatchObject({ state: "present", confidence: "high" });
    expect(sig({ probe: probe({ revealedOnScroll: 2, hiddenBelowFold: 2 }) }).patterns.scroll_reveal.state).toBe("absent");
    expect(sig({ html: page(`<div data-aos="fade"></div><div data-aos="fade"></div><div class="wow"></div>`) }).patterns.scroll_reveal).toMatchObject({ state: "present", confidence: "medium" });
    expect(sig({ probe: probe({ scrollTranslates: [{ tag: "img", deltaPx: 40, timeDriven: false }] }) }).patterns.parallax.state).toBe("present");
    expect(sig({ probe: probe({ scrollTranslates: [{ tag: "img", deltaPx: 40, timeDriven: true }, { tag: "p", deltaPx: 7, timeDriven: false }] }) }).patterns.parallax.state).toBe("absent");
    expect(sig({ probe: probe({ tracks: [{ tag: "ul", children: 6, overflowing: 3, scrollWidth: 3000, clientWidth: 1200, top: 900 }] }) }).patterns.carousel.state).toBe("present");
    expect(sig({ probe: probe({ tracks: [{ tag: "ul", children: 6, overflowing: 2, scrollWidth: 3000, clientWidth: 1200, top: 900 }] }) }).patterns.carousel.state).toBe("absent");
  });

  it("tabs and accordions from the markup, outside the navigation", () => {
    const tabs = page(`<div role="tablist"><button role="tab" aria-selected="true">a</button><button role="tab" aria-selected="false">b</button></div>`);
    expect(sig({ html: tabs }).patterns.tab_switching).toMatchObject({ state: "present", confidence: "medium" });
    expect(sig({ html: tabs, probe: probe({ tabs: { tablists: 1, visibleTabs: 2, selected: 1 } }) }).patterns.tab_switching).toMatchObject({ state: "present", confidence: "high" });
    const menu = `<button aria-expanded="false" aria-controls="m1">a</button>`.repeat(3);
    expect(sig({ html: page(`<nav>${menu}</nav>`) }).patterns.accordion.state).toBe("absent");
    expect(sig({ html: page(`<main>${menu}</main>`) }).patterns.accordion.state).toBe("present");
    expect(sig({ html: page(`<details><summary>q</summary>a</details>`.repeat(2)) }).patterns.accordion.state).toBe("present");
  });
});

describe("patternVerdict: the stronger side wins, two sources agreeing raise one level", () => {
  it("raises on agreement, caps absence, prefers presence on a tie", () => {
    expect(patternVerdict([{ source: "css", detail: "a", conf: "medium" }, { source: "html", detail: "b", conf: "medium" }], [])).toMatchObject({ state: "present", confidence: "high" });
    expect(patternVerdict([], [{ source: "render", detail: "x", conf: "high" }])).toMatchObject({ state: "absent", confidence: "medium" });
    expect(patternVerdict([], [{ source: "css", detail: "x", conf: "medium" }, { source: "dembrandt", detail: "y", conf: "medium" }], "medium").confidence).toBe("medium");
    expect(patternVerdict([{ source: "css", detail: "a", conf: "medium" }], [{ source: "render", detail: "x", conf: "medium" }]).state).toBe("present");
  });
});

describe("keyframeShape and keyframeKind", () => {
  const kf = (css: string) => parseStylesheet(css).keyframes[0];
  it("compares declared frames with each other, and a lone frame with the element's own", () => {
    expect(keyframeKind(keyframeShape(kf("@keyframes a{from{opacity:0;transform:translate(-50%,-50%) scale(.9)}50%{opacity:1;transform:translate(-50%,-50%) scale(1)}to{opacity:0}}")))).toBe("scale");
    expect(keyframeKind(keyframeShape(kf("@keyframes a{from{transform:translateX(-100%)}}")))).toBe("slide");
    expect(keyframeKind(keyframeShape(kf("@keyframes a{from{opacity:0;transform:translateX(calc(-1 * var(--amount)))}to{opacity:1;transform:translateX(0)}}")))).toBe("slide");
    expect(keyframeKind(keyframeShape(kf("@keyframes a{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}")))).toBe("bounce");
    expect(keyframeKind(keyframeShape(kf("@keyframes a{50%{visibility:hidden}}")))).toBe("pulse");
    expect(keyframeKind(keyframeShape(kf("@keyframes a{to{stroke-dashoffset:0}}")), { name: "shimmer-band" })).toBe("shimmer");
  });
});

describe("the logo's own markup never counts", () => {
  it("drops the logo source from the HTML before reading it", () => {
    const logo = `<svg class="logo"><style>@keyframes logo-marquee{to{transform:translateX(-50%)}}.logo{animation:logo-marquee 9s linear infinite}</style></svg>`;
    expect(sig({ html: page(logo) }).patterns.marquee.state).toBe("present");
    expect(sig({ html: page(logo), logoSource: logo }).patterns.marquee.state).toBe("absent");
  });
});

// ---- reused months: motion and icons are their own, everything else is the root's ----

const DEM: DembrandtResult = {
  meta: { dembrandtVersion: "0.39.2", schemaVersion: "1.19.0" },
  colors: { semantic: { background: "#FFFFFF", text: "#202020" }, palette: [{ normalized: "#ffffff", count: 50 }, { normalized: "#202020", count: 30 }, { normalized: "#3366cc", count: 10 }] },
  typography: { styles: [{ context: "heading-1", family: "Inter", size: "48px", weight: 600, count: 3 }, { context: "body", family: "Inter", size: "16px", weight: 400, count: 20 }] },
  motion: { durations: [], easings: [], animations: [], interactiveDeltas: [] },
};
const ANSWER = { primary_style: "Flat Design", confidence: "medium", keywords: ["clean"], textures: [], role_check: { primary_ok: true, accent_ok: true, surface_ok: true, text_ok: true, suggested: { primary: null, accent: null, surface: null, text: null }, note: "" } };
const HERO = (() => { const img = new PNG({ width: 40, height: 20 }); img.data.fill(255); return PNG.sync.write(img); })();
const tmp: string[] = [];
afterEach(async () => { for (const d of tmp.splice(0)) await rm(d, { recursive: true, force: true }); });

/** Two months with the same colours and fonts (so the second reuses the first) but different motion. */
async function twoMonths(): Promise<{ out: string; root: string }> {
  const out = await mkdtemp(join(tmpdir(), "brandlore-motion-"));
  tmp.push(out);
  const root = join(out, "example.test");
  const months: Record<string, { css: string; body: string }> = {
    "2020-01": { css: "body{color:#202020;background:#FFFFFF;font-family:Inter} a{color:#3366CC} .card{transition:opacity 200ms ease-out}", body: `<div class="card">c</div>` },
    "2020-04": { css: "body{color:#202020;background:#FFFFFF;font-family:Inter} a{color:#3366CC} .card{transition:transform 600ms linear}", body: `<div class="card">c</div><marquee>news</marquee>` },
  };
  for (const [month, m] of Object.entries(months)) {
    const dir = join(root, "snapshots", month);
    await mkdir(join(dir, "styles"), { recursive: true });
    const ts = `${month.replace("-", "")}15000000`;
    const cssUrl = `https://web.archive.org/web/${ts}cs_/https://example.test/site.css`;
    await writeFile(join(dir, "page.html"), `<html><head><link rel="stylesheet" href="${cssUrl}"></head><body><h1>Example</h1>${m.body}</body></html>`);
    await writeFile(join(dir, "styles", "index.json"), JSON.stringify([{ file: "0.css", url: cssUrl, status: 200, bytes: m.css.length }]));
    await writeFile(join(dir, "styles", "0.css"), m.css);
    await writeFile(join(dir, "hero.png"), HERO);
    await writeFile(join(dir, "meta.json"), JSON.stringify({ month, status: "ok", picked: { timestamp: ts, digest: "d", archiveUrl: `https://web.archive.org/web/${ts}if_/https://example.test/` }, attempts: [], viewport: { width: 1440, height: 900 }, renderedAt: "" }));
  }
  return { out, root };
}

describe("a reused month rebuilds motion from its own snapshot; every other field is its root's", () => {
  it("reusedBrand replaces only motion and icons, keeping the key order", () => {
    const built = assembleBrand({ dembrandt: DEM, snapshot: { html: page("<div class='card'>c</div>"), css: [".card{transition:opacity 200ms}"], hints: {} } });
    const rootBrand = { ...built, motion: { ...built.motion!, caveats: ["the root's own"] } };
    const out = reusedBrand(rootBrand, DEM, { html: page("<div class='card'>c</div><marquee>x</marquee>"), css: [".card{transition:opacity 600ms}"] });
    expect(Object.keys(out)).toEqual(Object.keys(rootBrand));
    expect(out.motion?.durations.scale).toEqual([600]);
    expect(out.motion?.patterns.marquee.state).toBe("present");
    const { motion: _a, icons: _b, ...rest } = out;
    const { motion: _c, icons: _d, ...rootRest } = rootBrand;
    expect(rest).toEqual(rootRest);
  });

  it("extract and renormalise both write the month's own motion on a reused record", async () => {
    const { out, root } = await twoMonths();
    const client = { messages: { parse: async () => ({ parsed_output: structuredClone(ANSWER), stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 10 } }) } } as unknown as Anthropic;
    const impl = new BrandLoreProvider({ bundleDir: join(root, "extract", "bundles"), cwd: root, client, dembrandt: async () => structuredClone(DEM) });
    expect(await extractBrand({ url: "https://example.test", provider: "brandlore", out, providerImpl: impl, concurrency: 1 })).toMatchObject({ ran: 1, reused: 1 });
    const read = async (m: string) => JSON.parse(await readFile(join(root, "extract", "brandlore", `${m}.json`), "utf8"));
    const check = async () => {
      const [a, b] = [await read("2020-01"), await read("2020-04")];
      expect(b.source).toEqual({ kind: "reused", from: "2020-01" });
      expect(a.brand.motion.durations).toMatchObject({ source: "css", scale: [200] });
      expect(b.brand.motion.durations).toMatchObject({ source: "css", scale: [600] });
      expect(a.brand.motion.patterns.marquee.state).toBe("absent");
      expect(b.brand.motion.patterns.marquee.state).toBe("present");
      const strip = (x: Record<string, unknown>) => { const { motion: _m, icons: _i, ...rest } = x; return rest; };
      expect(strip(b.brand)).toEqual(strip(a.brand));
    };
    await check();
    await renormalise({ url: "https://example.test", out, provider: "brandlore" });
    await check();
  });
});
