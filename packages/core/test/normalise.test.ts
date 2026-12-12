import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";

// renormalise loads .env; here it must not read the real one, and the test checks that it is asked to.
vi.mock("../src/util/env.js", async (orig) => ({ ...(await orig<typeof import("../src/util/env.js")>()), loadEnv: vi.fn(() => ({})) }));
const { loadEnv } = await import("../src/util/env.js");
const { renormalise, restyleStopReason } = await import("../src/extract/run.js");
const { captureHints } = await import("../src/providers/brandlore/index.js");
import { normaliseTaste } from "../src/providers/taste.js";
import { dembrandtLogoBytes, normaliseDembrandt } from "../src/providers/brandlore/dembrandt.js";

const taste = JSON.parse(readFileSync(new URL("./fixtures/taste-made-up.json", import.meta.url), "utf8"));
const dembrandt = JSON.parse(readFileSync(new URL("./fixtures/dembrandt-stripe-2024-06.json", import.meta.url), "utf8"));

describe("normaliseTaste on a made-up result in the API's shape", () => {
  const b = normaliseTaste(taste);
  it("picks the roles, with cta separate from primary", () => {
    expect(b.colors).toMatchObject({ primary: "#C8321E", cta: "#C8321E", surface: "#FFFDF8", text: "#2B1D14" });
    expect(b.colors.accent).toBe("#F2B705");
    expect(b.colors.palette.length).toBe(4);
  });
  it("reads type, shape, elevation, style", () => {
    expect(b.type.heading.family).toBe("Bakery Display");
    expect(b.type.body.family).toBe("Bakery Text");
    expect(b.shape.radius).toBe("full");
    expect(b.elevation).toEqual({ shadowDepth: 3, shadowLevels: 2 });
    expect(b.style.primary).toBe("Flat Design");
    expect(b.style.keywords).toContain("orderly");
    expect(b.logo?.format).toBe("svg");
  });
  it("survives an empty design system", () => {
    const e = normaliseTaste({});
    expect(e.colors.primary).toMatch(/^#/);
    expect(e.shape.radius).toBe("unknown");
    expect(e.elevation.shadowDepth).toBe(0);
  });
});

describe("normaliseDembrandt on the real Stripe 2024-06 local run", () => {
  const b = normaliseDembrandt(dembrandt);
  it("reads the brand colour, text and surface, and derives cta", () => {
    expect(b.colors).toMatchObject({ primary: "#635BFF", surface: "#F6F9FC", text: "#425466" });
    expect(b.colors.cta).toBe("#0A2540");
    expect(b.colors.palette[0].share).toBeGreaterThan(0);
  });
  it("reads type from heading and body contexts, radius from the CTA button, shadows and evidence", () => {
    expect(b.type.heading.family).toBe("sohne-var");
    expect(b.type.body.family).toBe("sohne-var");
    expect(["small", "medium", "large", "full"]).toContain(b.shape.radius);
    expect(b.evidence?.radius_source).toMatch(/CTA button/);
    expect(b.elevation.shadowDepth).toBe(3);
    expect(b.evidence?.primary).toMatch(/cta/i);
  });
  it("extracts the inline svg logo", () => {
    const logo = dembrandtLogoBytes(dembrandt);
    expect(logo?.format).toBe("svg");
    expect(logo?.bytes.toString("utf8").startsWith("<svg")).toBe(true);
  });
});

describe("captureHints reads the render that passed (#14)", () => {
  it("takes the ok attempt with the picked timestamp, not a broken render of the same capture", async () => {
    const dir = await mkdtemp(join(tmpdir(), "brandlore-hints-"));
    try {
      const cta = (text: string) => [{ text, href: "", className: "", type: "", area: 9000, top: 300, height: 40, backgroundColor: "rgb(99, 91, 255)", color: "#fff", borderRadius: "4px", boxShadow: "none", fontWeight: "600" }];
      await writeFile(join(dir, "meta.json"), JSON.stringify({
        month: "2020-01", status: "ok", picked: { timestamp: "20200115000000", digest: "d", archiveUrl: "u" }, viewport: { width: 1440, height: 900 },
        attempts: [
          { timestamp: "20200115000000", result: "broken", reason: "blank_page", facts: { ctaCandidates: cta("from the broken render"), buttonRadii: { none: 1 } } },
          { timestamp: "20200115000000", result: "ok", facts: { ctaCandidates: cta("from the ok render"), buttonRadii: { small: 1 } } },
        ],
      }));
      const h = await captureHints(dir);
      expect(h.ctaCandidates?.[0].text).toBe("from the ok render");
      expect(h.buttonRadii).toEqual({ small: 1 });
      expect(h.viewportHeight).toBe(900);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("renormalise --restyle (auth, quota and the missing .env)", () => {
  const hero = (() => { const img = new PNG({ width: 64, height: 40 }); img.data.fill(255); return PNG.sync.write(img); })();
  async function fixture(): Promise<string> {
    const out = await mkdtemp(join(tmpdir(), "brandlore-restyle-"));
    const root = join(out, "example.com");
    for (const month of ["2020-01", "2020-04"]) {
      const dir = join(root, "snapshots", month);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "hero.png"), hero);
      await writeFile(join(dir, "page.html"), "<html><body><h1>Example</h1></body></html>");
      await mkdir(join(root, "extract", "brandlore"), { recursive: true });
      await mkdir(join(root, "raw", "brandlore"), { recursive: true });
      await writeFile(join(root, "raw", "brandlore", `${month}.json`), JSON.stringify({ dembrandt }));
      await writeFile(join(root, "extract", "brandlore", `${month}.json`), JSON.stringify({ month, provider: "brandlore", status: "ok", source: { kind: "run", url: "https://web.archive.org/web/20200115000000if_/https://example.com/", startedAt: "", ms: 0, cost: {} }, fingerprint: { tokenHash: "t", heroHash: "h" }, brand: normaliseDembrandt(dembrandt) }));
    }
    return out;
  }
  const failingClient = (err: unknown) => { const calls = { n: 0 }; return { calls, client: { messages: { parse: async () => { calls.n++; throw err; } } } as unknown as Anthropic }; };

  it("classifies the errors every later month would hit too", () => {
    expect(restyleStopReason(Object.assign(new Error("invalid x-api-key"), { status: 401 }))?.kind).toBe("auth");
    expect(restyleStopReason(Object.assign(new Error("permission denied"), { status: 403 }))?.kind).toBe("auth");
    expect(restyleStopReason(Object.assign(new Error("Your credit balance is too low to access the Anthropic API."), { status: 400 }))?.kind).toBe("quota");
    // The SDK throws this without a status when no key reached it: the bug from the last data run.
    expect(restyleStopReason(new Error('Could not resolve authentication method. Expected one of apiKey, authToken, credentials, config, or profile to be set.'))?.kind).toBe("auth");
    expect(restyleStopReason(Object.assign(new Error("Overloaded"), { status: 529 }))).toBeUndefined();
    expect(restyleStopReason(new Error("style pass returned no result (refusal)"))).toBeUndefined();
  });

  it("loads .env, stops at the first auth error, still rebuilds every month, and fails with one message", async () => {
    const out = await fixture();
    try {
      vi.mocked(loadEnv).mockClear();
      const { calls, client } = failingClient(new Error("Could not resolve authentication method. Expected one of apiKey, authToken, credentials, config, or profile to be set."));
      await expect(renormalise({ url: "https://example.com", out, provider: "brandlore", restyle: true, client })).rejects.toThrow(/restyle stopped at 2020-01 \(auth\).*ANTHROPIC_API_KEY/);
      expect(loadEnv).toHaveBeenCalled();
      expect(calls.n).toBe(1);
      const rec = JSON.parse(await readFile(join(out, "example.com", "extract", "brandlore", "2020-04.json"), "utf8"));
      expect(rec.status).toBe("ok");
      expect(rec.brand.style.features).toBeDefined(); // enrich ran on the rebuild
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("keeps calling after an error that is about one month only", async () => {
    const out = await fixture();
    try {
      const { calls, client } = failingClient(new Error("style pass returned no result (refusal)"));
      await expect(renormalise({ url: "https://example.com", out, provider: "brandlore", restyle: true, client })).resolves.toMatchObject({ rebuilt: 2 });
      expect(calls.n).toBe(2);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});

describe("normaliseTaste: roles from Taste's prose", async () => {
  const { normaliseTaste, isTextColour } = await import("../src/providers/taste.js");
  it("does not mistake a brand colour used for text links for the text colour", () => {
    expect(isTextColour("Stripe Blurple", "The core brand color family, used for buttons, text links and icons")).toBe(false);
    expect(isTextColour("Slate Body Text", "The primary text color for paragraphs")).toBe(true);
    expect(isTextColour("Ink", "Body copy and headings")).toBe(true);
  });
  const ds = (extra: object = {}) => ({
    colors: {
      baseline: [
        { name: "Stripe Blurple", hex: "#6772E5", type: "brand", rules: { description: "The core brand color family, used for buttons, text links and icons" } },
        { name: "Slate", hex: "#525F7F", type: "neutral", rules: { description: "Secondary text and code blocks" } },
      ],
      secondary: [
        { name: "Body Text", hex: "#8898AA", type: "neutral", rules: { description: "The primary text color for paragraphs" } },
        { name: "Notice Background", hex: "#FFFF00", type: "accent", rules: { description: "Yellow strip", when_to_use: ["Capture notices"] } },
      ],
    },
    surfaces: { solid_colors: [{ name: "White Background", hex: "#FFFFFF" }, { name: "Wayback Banner Yellow", hex: "#FFFF00" }] },
    ...extra,
  });
  it("keeps the brand colour as primary and drops archive furniture from every role", () => {
    const b = normaliseTaste(ds() as never);
    expect(b.colors.primary).toBe("#6772E5");
    expect(b.colors.text).toBe("#8898AA");
    expect(b.colors.accent).not.toBe("#FFFF00");
    expect(b.colors.palette.map((p) => p.hex)).not.toContain("#FFFF00");
  });
  it("calls a page with no chromatic colour or CTA monochrome, with the text colour as primary", () => {
    const b = normaliseTaste({ colors: { baseline: [{ name: "Shadow Black", hex: "#000000", rules: { description: "Used only through alpha channels" } }, { name: "Primary Text", hex: "#F7F8F8", rules: { description: "The primary text color" } }] }, surfaces: { solid_colors: [{ name: "Page Background", hex: "#08090A" }] } } as never);
    expect(b.colors.primary).toBe("#F7F8F8");
    expect(b.evidence?.primary).toMatch(/monochrome/);
  });
});

describe("normaliseTaste on a dark page without a named text colour", async () => {
  const { normaliseTaste } = await import("../src/providers/taste.js");
  it("takes the colour with the most contrast against the page, not the darkest", () => {
    const b = normaliseTaste({ colors: { baseline: [{ name: "Shadow Black", hex: "#000000", rules: { description: "Alpha shadows only" } }, { name: "Mist", hex: "#F7F8F8", rules: { description: "Headlines and paragraphs" } }] }, surfaces: { solid_colors: [{ name: "Page Background", hex: "#08090A" }] } } as never);
    expect(b.colors.text).toBe("#F7F8F8");
    expect(b.colors.primary).toBe("#F7F8F8");
  });
});

// ---- Taste interactions and icons, and the raw Dembrandt baseline's motion and icons (synthetic, brand-neutral) ----

describe("Taste icon style table (frozen before any of our icon output)", async () => {
  const { TASTE_ICON_STYLE_TABLE, tasteIconStyle } = await import("../src/providers/taste.js");
  it("is the plan's table, value for value", () => {
    expect(TASTE_ICON_STYLE_TABLE).toEqual({
      outline: ["Line Art / Monoline", "Monoline / Line Art", "Line Art", "Stroke-based lines / Curves"],
      filled: ["Filled", "Filled Monochrome", "Filled / Silhouette", "Filled / Multi-path", "Filled / Flat"],
      mixed: ["Solid / Monoline", "Solid / Line Art", "Monoline and Filled", "Monoline / Solid", "Monoline / Filled", "Filled and Monoline", "Line Art / Solid Accent [outline]"],
      illustrative: ["Illustrative", "Illustrative / Filled [filled]", "Filled Illustration [filled]", "Filled Illustrative with Strokes [mixed]", "Mixed / Illustrative [mixed]", "Illustrative / Full Color [duotone]", "Filled / Illustrative / Duotone [duotone]"],
      duotone: ["Filled Duo-tone [filled]", "Gradient Filled / Multitone", "Filled / Colorful [filled]", "Geometric / Colored [filled]", "Solid Shapes / Colored Strokes [mixed]"],
      raster3d: [],
    });
  });
  it("maps every label to its class, with the bracketed class as a second reading", () => {
    expect(tasteIconStyle("Line Art")).toEqual({ style: "outline" });
    expect(tasteIconStyle("Filled / Silhouette")).toEqual({ style: "filled" });
    expect(tasteIconStyle("Monoline and Filled")).toEqual({ style: "mixed" });
    expect(tasteIconStyle("Line Art / Solid Accent")).toEqual({ style: "mixed", second: "outline" });
    expect(tasteIconStyle("Illustrative / Full Color")).toEqual({ style: "illustrative", second: "duotone" });
    expect(tasteIconStyle("Gradient Filled / Multitone")).toEqual({ style: "duotone" });
    expect(tasteIconStyle("Solid Shapes / Colored Strokes")).toEqual({ style: "duotone", second: "mixed" });
  });
  it("ignores case and spacing around slashes, and leaves any other label unmapped", () => {
    expect(tasteIconStyle("line art/monoline")).toEqual({ style: "outline" });
    expect(tasteIconStyle("  Filled  Monochrome ")).toEqual({ style: "filled" });
    expect(tasteIconStyle("Glyph / Rounded")).toBe("unmapped");
    expect(tasteIconStyle("Outline")).toBe("unmapped"); // not in the table: never guessed from its words
    expect(tasteIconStyle(undefined)).toBe("unmapped");
    // No Taste label reads as a raster or 3D style; Taste always reports SVG.
    for (const labels of Object.values(TASTE_ICON_STYLE_TABLE)) for (const l of labels) expect(tasteIconStyle(l.replace(/\s*\[.*\]$/, ""))).not.toBe("unmapped");
  });
});

describe("tasteTransitions: one entry's CSS as the cascade reads it", async () => {
  const { tasteTransitions } = await import("../src/providers/taste.js");
  it("reads shorthands, lists and keyword or bezier easings", () => {
    expect(tasteTransitions("transition: all .15s ease;")).toEqual([{ property: "all", durationMs: 150, easing: expect.objectContaining({ family: "ease" }) }]);
    const two = tasteTransitions("transition: opacity 0.2s ease-out, transform 300ms cubic-bezier(0, 0, .2, 1)");
    expect(two.map((t) => [t.property, t.durationMs, t.easing?.family])).toEqual([["opacity", 200, "ease-out"], ["transform", 300, "ease-out"]]);
  });
  it("lets longhands replace the shorthand's lists and repeats the shorter lists over the property list", () => {
    const t = tasteTransitions("transition: 120ms; transition-property: color, opacity, box-shadow;");
    expect(t.map((x) => [x.property, x.durationMs])).toEqual([["color", 120], ["opacity", 120], ["box-shadow", 120]]);
    expect(t.every((x) => x.easing === undefined)).toBe(true); // unwritten easing is not the CSS default
    const l = tasteTransitions("transition-property: a, b, c; transition-duration: .1s, .2s; transition-timing-function: linear");
    expect(l.map((x) => [x.property, x.durationMs, x.easing?.family])).toEqual([["a", 100, "linear"], ["b", 200, "linear"], ["c", 100, "linear"]]);
  });
  it("declares no transition in a keyframes entry or a plain declaration", () => {
    expect(tasteTransitions("@keyframes spin { to { transform: rotate(1turn) } }")).toEqual([]);
    expect(tasteTransitions("transform: translateY(1px)")).toEqual([]);
    expect(tasteTransitions("")).toEqual([]);
  });
});

describe("normaliseTaste: interactions to a MotionSignature", async () => {
  const { normaliseTaste, tasteMotion, TASTE_UNMAPPED } = await import("../src/providers/taste.js");
  const { MOTION_PATTERNS } = await import("../src/extract/signatures.js");
  const interactions = {
    global_patterns: ["sticky_header", "Hover Transform", "page_curl"],
    animations: [
      { name: "linkHover", css: "transition: color 100ms ease", description: "Link colour changes on hover" },
      { name: "cardHover", css: "transition: transform 200ms ease, box-shadow 200ms ease", description: "Cards lift on hover" },
      { name: "menuOpen", css: "transition: height 900ms ease-in-out, max-height 900ms, visibility 900ms", description: "Menu panel opens" },
      { name: "x1y2z3 (fadeUp)", css: "@keyframes x1y2z3{from{opacity:0}to{opacity:1}}", description: "Entry fade" },
      { name: "spin", css: "@keyframes spin { to { transform: rotate(1turn) } }", description: "Loader" },
      { name: "q9w8 (slideIn)", css: "", description: "Named by hash with no CSS shown" },
      { name: "Logo strip scroll", css: "", description: "JS-driven horizontal strip" },
    ],
  };
  const m = tasteMotion(interactions)!;
  it("lists patterns in the fixed order: listed present, vocabulary not listed absent, other strings unmapped", () => {
    expect(Object.keys(m.patterns)).toEqual([...MOTION_PATTERNS]);
    expect(m.patterns.sticky_header.state).toBe("present");
    expect(m.patterns.hover_transform.state).toBe("present");
    expect(m.patterns.parallax.state).toBe("absent");
    expect(m.patterns.parallax.evidence[0].detail).toMatch(/does not list parallax/);
    expect(m.caveats).toContain(`${TASTE_UNMAPPED} pattern: page_curl`);
  });
  it("marks every pattern not measured when Taste returned no pattern list", () => {
    const none = tasteMotion({ animations: [] })!;
    expect(Object.values(none.patterns).every((p) => p.state === "not_measured")).toBe(true);
  });
  it("reads durations from transition entries: typical over hover-affected properties, scale and p90 over all", () => {
    expect(m.durations.source).toBe("css");
    expect(m.durations.scale).toEqual([100, 200, 900]);
    expect(m.durations.medianMs).toBe(200); // color 100, transform 200, box-shadow 200; the three menu properties are not hover-affected
    expect(m.durations.p90Ms).toBe(900);
  });
  it("takes the easing by mode over written timing functions", () => {
    expect(m.easing.family).toBe("ease");
    expect(m.easing.curve).toEqual([0.25, 0.1, 0.25, 1]);
    expect(m.easing.shares).toEqual({ ease: 0.75, "ease-in-out": 0.25 });
  });
  it("reads hover styles from transitioned properties and words, lift replacing transform", () => {
    expect(m.hover.counts.colour).toBeGreaterThanOrEqual(1);
    expect(m.hover.counts.lift).toBe(1);
    expect(m.hover.counts.shadow).toBe(1);
    expect(m.hover.counts.transform).toBe(0);
  });
  it("takes keyframes from @keyframes CSS and hash (label) names; other CSS-less entries are JS animations", () => {
    expect(m.keyframes.names.map((k) => [k.name, k.label])).toEqual([["x1y2z3", "fadeUp"], ["spin", undefined], ["q9w8", "slideIn"]]);
    expect(m.keyframes.declared).toBe(3);
    expect(m.caveats.some((c) => /1 animation\(s\) with no CSS/.test(c))).toBe(true);
  });
  it("records a known Taste error as Taste's claim: a header with position relative still maps to sticky_header present", () => {
    // Taste lists sticky_header while its own navigation section says the header is relative. The mapping carries
    // Taste's claim; whether the header is pinned is for adjudication, not for the mapping to correct.
    const b = normaliseTaste({ interactions: { global_patterns: ["sticky_header"], animations: [] }, navigation: { top_nav: { position: "relative" } } } as never);
    expect(b.motion!.patterns.sticky_header).toMatchObject({ state: "present", confidence: null });
    expect(b.motion!.patterns.sticky_header.evidence[0].detail).toMatch(/global_patterns lists sticky_header/);
    // And the other way round: a sticky header Taste did not list is absent in the mapping.
    const c = normaliseTaste({ interactions: { global_patterns: [], animations: [] }, navigation: { top_nav: { position: "sticky" } } } as never);
    expect(c.motion!.patterns.sticky_header.state).toBe("absent");
  });
  it("builds neither signature when Taste returned neither section, and keeps the token fields unchanged when it did", () => {
    const empty = normaliseTaste({});
    expect(empty.motion).toBeUndefined();
    expect(empty.icons).toBeUndefined();
    const withSections = normaliseTaste({ interactions, icons: [] } as never);
    const { motion: _m, icons: _i, ...tokens } = withSections;
    expect(tokens).toEqual(normaliseTaste({}));
    expect(Object.keys(withSections).slice(-2)).toEqual(["motion", "icons"]);
  });
});

describe("normaliseTaste: icons to an IconSignature", async () => {
  const { tasteIcons, tasteIconDetail } = await import("../src/providers/taste.js");
  const { svgGeometryHash, firstPathKey } = await import("../src/util/svghash.js");
  const line = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 12h16"/></svg>';
  const line2 = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 4v16"/></svg>';
  const solid = '<svg viewBox="0 0 16 16"><path fill="#123456" d="M0 0h16v16H0z"/></svg>';
  const icons = [
    { name: "UI icons", style: "Line Art / Monoline", format: "SVG", sizes: { small: "16px", medium: "24px" }, examples: [{ svg_code: line }, { svg_code: line2 }, { svg_code: line.replace("fill=\"none\"", "fill=\"none\" class=\"x\"") }] },
    { name: "Badges", style: "Glyph / Rounded", format: "SVG", sizes: { small: "16px", medium: "16px" }, examples: [{ svg_code: solid }] },
  ];
  const s = tasteIcons(icons)!;
  it("makes one family per entry with format, style, sizes, grid, stroke width and colour mode", () => {
    expect(s.families).toHaveLength(2);
    expect(s.families[0]).toMatchObject({ format: "svg-inline", style: "outline", grid: 24, strokeWidth: 1.5, sizes: [16, 24], sizeSource: "render", colourMode: "currentColor", count: 3, distinct: 2, name: "UI icons" });
    expect(s.families[1]).toMatchObject({ style: "unknown", grid: 16, strokeWidth: null, sizes: [16], colourMode: "single" });
    expect(s.dominant).toBe(0);
    expect(s.totals).toEqual({ count: 4, distinct: 3, families: 2 });
  });
  it("hashes examples by geometry, deduped, as our icons are hashed", () => {
    expect(s.families[0].glyphs).toEqual([{ hash: svgGeometryHash(line), firstPath: firstPathKey(line) }, { hash: svgGeometryHash(line2), firstPath: firstPathKey(line2) }]);
  });
  it("keeps the raw label and svg_code beside the family, and an unmapped label as a caveat", () => {
    const d = tasteIconDetail(icons);
    expect(d[1]).toMatchObject({ label: "Glyph / Rounded", reading: "unmapped", svgs: [solid] });
    expect(s.caveats).toEqual(["taste unmapped icon style: Glyph / Rounded"]);
  });
});

describe("dembrandtBaseline: Dembrandt's motion and icons verbatim", async () => {
  const { dembrandtBaseline, BASELINE_ICONS_UNCOVERED, BASELINE_MOTION_UNCOVERED } = await import("../src/providers/brandlore/baseline.js");
  const raw = {
    colors: { semantic: { primary: "#112233", background: "#FFFFFF", text: "#000000" }, palette: [] },
    motion: {
      durations: [{ value: "0.2s", ms: 200, count: 5 }, { value: "0.1s", ms: 100, count: 9 }],
      easings: [{ value: "ease", type: "ease", count: 3 }, { value: "cubic-bezier(0.4, 0, 0.2, 1)", type: "custom", count: 7 }],
      animations: [{ name: "abc12 (fadeIn)", duration: "0.3s", easing: "cubic-bezier(0.33", count: 1 }, { name: "spin" }],
      interactiveDeltas: [{ tag: "a", pattern: "color-shift", delta: { color: { from: "a", to: "b" } } }, { tag: "button", pattern: "transform", delta: { transform: { from: "none", to: "matrix(1, 0, 0, 1, 0, 0)" } } }],
    },
    iconSystem: [{ name: "SVG Icons", type: "svg" }, { name: "Glyph Font", type: "icon-font", version: "2" }, { name: "Odd", type: "lottie" }],
  };
  const b = dembrandtBaseline(raw as never);
  it("maps the scale, dominant easing, keyframe names, hover deltas and hover_transform as Dembrandt gives them", () => {
    const m = b.motion!;
    expect(m.durations).toMatchObject({ source: "dembrandt", scale: [100, 200], medianMs: null, p90Ms: null, tempo: null });
    expect(m.easing.family).toBe("ease-in-out"); // the most counted value, through the shared parser
    expect(m.easing.curve).toEqual([0.4, 0, 0.2, 1]);
    expect(m.keyframes.names.map((k) => [k.name, k.label])).toEqual([["abc12", "fadeIn"], ["spin", undefined]]);
    expect(m.hover.counts).toMatchObject({ colour: 1, transform: 1 }); // the identity transform is kept: verbatim
    expect(m.patterns.hover_transform.state).toBe("present");
  });
  it("leaves everything else not measured or null, never a negative", () => {
    const m = b.motion!;
    for (const [p, v] of Object.entries(m.patterns)) if (p !== "hover_transform") expect(v.state).toBe("not_measured");
    expect(m.caveats).toContain(BASELINE_MOTION_UNCOVERED);
    expect(dembrandtBaseline({ motion: { interactiveDeltas: [] } } as never).motion!.patterns.hover_transform.state).toBe("not_measured");
    expect(dembrandtBaseline({ motion: { interactiveDeltas: [{ pattern: "fade-in" }] } } as never).motion!.patterns.hover_transform.state).toBe("absent");
    expect(dembrandtBaseline({} as never).motion).toBeUndefined();
  });
  it("maps icon format and library name only", () => {
    const i = b.icons!;
    expect(i.families.map((f) => [f.format, f.name, f.style, f.sizeSource, f.count])).toEqual([["svg-inline", "SVG Icons", "unknown", "none", 0], ["icon-font", "Glyph Font", "unknown", "none", 0]]);
    expect(i.caveats).toEqual([BASELINE_ICONS_UNCOVERED, "dembrandt icon type not mapped: lottie"]);
    expect(i.dominant).toBeNull();
  });
  it("keeps the baseline's token fields as they were", () => {
    const { motion: _m, icons: _i, ...tokens } = b;
    const { motion: _m2, iconSystem: _s, ...rest } = raw;
    expect(tokens).toEqual(dembrandtBaseline(rest as never));
  });
});
