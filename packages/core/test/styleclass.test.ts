import { describe, expect, it } from "vitest";
import { classifyStyle, topStyles } from "../src/extract/styleclass.js";
import { styleFeatures, type StyleFeatures } from "../src/extract/stylefeatures.js";
import type { BrandSystem } from "../src/extract/schema.js";

const base: StyleFeatures = {
  paletteSize: 8, chromaticCount: 1, hueCount: 1, cssHueCount: 1, maxChroma: 0.15, meanChroma: 0.04, surfaceLightness: 1, darkSurface: false, darkHero: false, contrast: 16, oneAccent: true, primaryHue: 250, primaryChroma: 0.15,
  radius: "medium", radiusPx: 8, radiusVariety: 2, hairlineBorders: 4, thickBorders: 0,
  shadowDepth: 0, shadowCount: 0, insetShadows: 0, hardShadows: 0, backdropFilters: 0, translucentSurfaces: 0,
  gradientCount: 0, blurFilters: 0, grain: false, glow: false, glass: false, inkCoverage: 0.3, composition: "centred", gradientArea: 0.02, edgeShare: 0.03, darkShare: 0.02,
  imageCount: 2, photoShare: 0, illustration: false, photo: false, transitionCount: 0,
  headingClass: "sans-grotesk", headingFamily: "Inter", bodyClass: "sans-grotesk", heroPx: 56, scaleRatio: 3.5, tracking: "tight", uppercaseLabels: 0, monoLabels: false, weightContrast: 100, headingWeight: 500, variableFont: true,
};

describe("classifyStyle", () => {
  it("calls a sparse grotesk page with one colour Swiss or Minimalism", () => {
    const v = classifyStyle(base);
    expect(topStyles(v.scores)).toEqual(expect.arrayContaining(["Swiss / International", "Minimalism"]));
    expect(v.drivers.length).toBeGreaterThan(0);
  });
  it("calls a dark page with mono labels and a glow Dark Mode Tech", () => {
    const v = classifyStyle({ ...base, surfaceLightness: 0.1, darkSurface: true, darkHero: true, monoLabels: true, glow: true, gradientCount: 1 });
    expect(v.primary).toBe("Dark Mode Tech");
    expect(v.tags).toEqual(expect.arrayContaining(["dark-mode", "mono-labels", "glow"]));
  });
  it("calls many multi-hue gradients Gradient / Aurora", () => {
    const v = classifyStyle({ ...base, gradientCount: 8, gradientArea: 0.3, hueCount: 4, chromaticCount: 4, maxChroma: 0.25, glow: true, inkCoverage: 0.6 });
    expect(v.primary).toBe("Gradient / Aurora");
    expect(v.drivers[0]).toBe("gradient across the hero");
  });
  it("calls serif headings with photography Editorial", () => {
    // Changed for #11: with a blue primary this fixture is a near-tie with Corporate (0.80 vs 0.75), so the rules
    // now abstain and name Editorial as the top; a neutral primary and serif body make it a clear Editorial.
    const tie = classifyStyle({ ...base, headingClass: "serif", photo: true, photoShare: 0.8, imageCount: 10, tracking: "normal" });
    expect(tie.top).toBe("Editorial");
    expect(tie.primary).toBeNull();
    expect(topStyles(tie.scores)[0]).toBe("Editorial");
    const clear = classifyStyle({ ...base, headingClass: "serif", bodyClass: "serif", photo: true, photoShare: 0.8, imageCount: 10, tracking: "normal", primaryChroma: 0.02, primaryHue: undefined });
    expect(clear.primary).toBe("Editorial");
  });
  it("calls backdrop-filter with translucent panels Glassmorphism", () => {
    const v = classifyStyle({ ...base, glass: true, backdropFilters: 4, translucentSurfaces: 6, shadowDepth: 2, shadowCount: 3, gradientCount: 3, inkCoverage: 0.6 });
    expect(v.primary).toBe("Glassmorphism");
    const noGlassSeen = classifyStyle({ ...base, backdropFilters: 40, translucentSurfaces: 60, inkCoverage: 0.3 });
    expect(noGlassSeen.primary).not.toBe("Glassmorphism");
  });
  it("calls square corners, borders, uppercase mono labels Brutalism", () => {
    const v = classifyStyle({ ...base, radius: "none", hairlineBorders: 40, thickBorders: 6, headingClass: "mono", bodyClass: "mono", uppercaseLabels: 8, hardShadows: 3, inkCoverage: 0.7, tracking: "normal" });
    expect(v.primary).toBe("Brutalism");
  });
  it("calls three hues, pills, heavy type and illustration Playful", () => {
    const v = classifyStyle({ ...base, hueCount: 4, chromaticCount: 4, radius: "full", headingWeight: 800, illustration: true, meanChroma: 0.14, inkCoverage: 0.6, tracking: "normal", headingClass: "sans-geometric" });
    expect(v.primary).toBe("Playful");
  });
});

describe("styleFeatures", () => {
  const brand: BrandSystem = {
    colors: { primary: "#635BFF", cta: "#635BFF", accent: "#00D4FF", surface: "#FFFFFF", text: "#0A2540", palette: [{ hex: "#FFFFFF", share: 0.4 }, { hex: "#0A2540", share: 0.3 }, { hex: "#635BFF", share: 0.1 }, { hex: "#00D4FF", share: 0.05 }, { hex: "#FF80FF", share: 0.01 }] },
    type: { heading: { family: "sohne-var", weight: "500" }, body: { family: "sohne-var", weight: "300" } },
    shape: { radius: "medium", radiusPx: 6 }, elevation: { shadowDepth: 2, shadowLevels: 4 },
    style: { primary: null, keywords: [], textures: ["gradient", "illustration"] },
  };
  it("counts hues from the used palette, CSS texture signals and markup images", () => {
    const f = styleFeatures({
      brand,
      css: ["a{backdrop-filter:blur(12px)} b{background:rgba(255,255,255,.6)} c{background:linear-gradient(90deg,#000,#fff)} d{filter:blur(40px)}"],
      html: `<img src="a.jpg"><img src="b.svg"><img src="c.jpeg"><img src="d.webp">`,
      modelTextures: ["gradient", "illustration"],
    });
    expect(f).toMatchObject({ chromaticCount: 2, hueCount: 2, backdropFilters: 1, translucentSurfaces: 1, gradientCount: 0, blurFilters: 1, imageCount: 4, photoShare: 0.75, photo: false, illustration: true, darkSurface: false, glass: false });
    expect(styleFeatures({ brand, html: `<img src="a.jpg"><img src="b.jpg"><img src="c.jpeg">` }).photo).toBe(true);
    expect(styleFeatures({ brand, hero: { inkCoverage: 0.5, composition: "centred", hueCount: 5, colourfulness: 0.4 } }).hueCount).toBe(5);
    expect(f.contrast).toBeGreaterThan(10);
  });
});

describe("heroStats", () => {
  it("measures gradient area, ink and darkness on a synthetic hero", async () => {
    const { PNG } = await import("pngjs");
    const { heroStats } = await import("../src/extract/hero.js");
    const w = 200, h = 200, img = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (w * y + x) << 2;
      const left = x < 100;
      // left half: a smooth horizontal ramp from blue to pink; right half: flat white
      img.data[i] = left ? Math.round(x * 2.5) : 255; img.data[i + 1] = left ? 80 : 255; img.data[i + 2] = left ? 255 - Math.round(x * 1.2) : 255; img.data[i + 3] = 255;
    }
    const s = heroStats(PNG.sync.write(img), "#FFFFFF")!;
    expect(s.gradientArea).toBeGreaterThan(0.35);
    expect(s.inkCoverage).toBeGreaterThan(0.45);
    expect(s.inkCoverage).toBeLessThan(0.62);
    expect(s.edgeShare).toBeLessThan(0.05);
    expect(s.darkShare).toBe(0);
    expect(s.hueCount).toBeGreaterThanOrEqual(2);
    expect(s.colourfulness).toBeGreaterThan(0.2);
    expect(s.composition).toBe("left");
  });
});

describe("classifyStyle abstains when the rules are unsure (#11)", () => {
  it("emits primary null below RULES_SURE, keeping scores, drivers and tags", async () => {
    const { RULES_SURE, ABSTAIN_MARGIN } = await import("../src/extract/styleclass.js");
    expect(RULES_SURE).toBe(0.65);
    expect(ABSTAIN_MARGIN).toBe(0.08);
    // A muddled page: humanist type, a few hues, some gradients, soft shadows, mid radius; nothing dominant.
    const v = classifyStyle({ ...base, headingClass: "sans-humanist", bodyClass: "sans-humanist", hueCount: 3, chromaticCount: 3, gradientCount: 2, gradientArea: 0.1, shadowDepth: 2, shadowCount: 2, radius: "large", tracking: "normal", inkCoverage: 0.5, imageCount: 8, meanChroma: 0.08, maxChroma: 0.14, primaryHue: 20 });
    const top = Math.max(...Object.values(v.scores));
    expect(top).toBeLessThan(RULES_SURE);
    expect(v.primary).toBeNull();
    expect(v.top).toBeTruthy();
    expect(v.abstained).toMatch(/</);
    expect(Object.keys(v.scores).length).toBe(14);
    expect(v.drivers.length).toBeGreaterThan(0);
    expect(Array.isArray(v.tags)).toBe(true);
  });
  it("emits primary null when the runner-up is within the margin", () => {
    // Sparse, grotesk, one colour: Swiss and Minimalism tie closely; the verdict says so instead of guessing.
    const v = classifyStyle({ ...base, inkCoverage: 0.2 });
    const [a, b] = Object.values(v.scores).sort((x, y) => y - x);
    if (a - b < 0.08) expect(v.primary).toBeNull(); else expect(v.primary).toBe(v.top);
  });
  it("still names a class when one signature clearly wins", () => {
    const v = classifyStyle({ ...base, gradientCount: 8, gradientArea: 0.3, hueCount: 4, chromaticCount: 4, maxChroma: 0.25, glow: true, inkCoverage: 0.6 });
    expect(v.primary).toBe("Gradient / Aurora");
    expect(v.abstained).toBeUndefined();
  });
});

describe("dark surface is CSS lightness; a dark hero is its own feature (#11)", () => {
  const brand: BrandSystem = {
    colors: { primary: "#C8102E", cta: "#C8102E", accent: "#C8102E", surface: "#FFFFFF", text: "#111111", palette: [{ hex: "#FFFFFF", share: 0.5 }, { hex: "#111111", share: 0.3 }, { hex: "#C8102E", share: 0.05 }] },
    type: { heading: { family: "Noto Sans Arabic", weight: "700" }, body: { family: "Noto Sans Arabic", weight: "400" } },
    shape: { radius: "small", radiusPx: 4 }, elevation: { shadowDepth: 1, shadowLevels: 1 }, style: { primary: null, keywords: [], textures: [] },
  };
  it("a light page with a full-bleed dark photo hero is not a dark surface", () => {
    const f = styleFeatures({ brand, hero: { inkCoverage: 0.7, composition: "full-bleed", darkShare: 0.8, edgeShare: 0.4, gradientArea: 0.01 } });
    expect(f.darkSurface).toBe(false);
    expect(f.darkHero).toBe(true);
    const v = classifyStyle(f);
    expect(v.tags).not.toContain("dark-mode");
    expect(v.scores["Dark Mode Tech"]).toBeLessThan(0.4);
    const dark = styleFeatures({ brand: { ...brand, colors: { ...brand.colors, surface: "#0B0B0B", text: "#F5F5F5" } }, hero: { inkCoverage: 0.3, composition: "centred", darkShare: 0.9 } });
    expect(dark.darkSurface).toBe(true);
    expect(classifyStyle(dark).tags).toContain("dark-mode");
  });
  it("a dark hero alone counts inside Dark Mode Tech at half weight", () => {
    const lightHero = classifyStyle({ ...base, darkHero: false }).scores["Dark Mode Tech"];
    const darkHero = classifyStyle({ ...base, darkHero: true }).scores["Dark Mode Tech"];
    expect(darkHero).toBeGreaterThan(lightHero);
    expect(darkHero - lightHero).toBeLessThan(0.4 * 0.3 + 0.001);
  });
});

describe("photo heuristic beyond <img src=*.jpg> (#11)", () => {
  const brand: BrandSystem = {
    colors: { primary: "#1D4ED8", accent: "#1D4ED8", surface: "#FFFFFF", text: "#111111", palette: [{ hex: "#FFFFFF", share: 0.5 }, { hex: "#111111", share: 0.3 }, { hex: "#1D4ED8", share: 0.05 }] },
    type: { heading: { family: "Inter" }, body: { family: "Inter" } }, shape: { radius: "small" }, elevation: { shadowDepth: 0, shadowLevels: 0 }, style: { primary: null, keywords: [], textures: [] },
  };
  it("counts JPEG references through picture/srcset, inline backgrounds, optimiser URLs and image CDNs", () => {
    expect(styleFeatures({ brand, html: `<picture><source srcset="/a.jpg 1x, /a@2x.jpg 2x"><img src="/a.png"></picture><picture><source srcset="/b.jpeg"><img src="/b.png"></picture><img srcset="/c-800.jpg 800w, /c-1600.jpg 1600w" src="/c.png">` }).photo).toBe(true);
    expect(styleFeatures({ brand, html: `<section style="background-image:url(/hero.jpg)"></section><div style="background-image: url('/team.jpeg')"></div><div style="background-image:url(&quot;/office.jpg&quot;)"></div>` }).photo).toBe(true);
    expect(styleFeatures({ brand, html: `<img src="/_next/image?url=%2Fa.jpg&amp;w=1200"><img src="/_next/image?url=%2Fb.jpg&amp;w=1200"><img src="/_next/image?url=%2Fc.jpg&amp;w=1200">` }).photo).toBe(true);
    expect(styleFeatures({ brand, html: `<img src="https://res.cloudinary.com/x/image/upload/a.jpg"><img src="https://acme.imgix.net/b.jpg?auto=format"><img src="https://res.cloudinary.com/x/image/upload/f_jpg,w_1200/c.png">` }).photo).toBe(true);
    expect(styleFeatures({ brand, html: `<img src="/logo.svg"><img src="/icon.png"><picture><source srcset="/diagram.png"><img src="/diagram.png"></picture>` }).photo).toBe(false);
  });
  it("does not read logos through an image CDN or optimised png as photography", () => {
    const logos = Array.from({ length: 6 }, (_, i) => `<img src="https://res.cloudinary.com/x/image/fetch/https://raw.githubusercontent.com/o/r/logos/${i}.svg">`).join("");
    expect(styleFeatures({ brand, html: logos }).photo).toBe(false);
    expect(styleFeatures({ brand, html: `<img src="/_next/image?url=%2Fa.png&w=1200"><img src="/_next/image?url=%2Fb.png&w=1200"><img src="/_next/image?url=%2Fc.png&w=1200">` }).photo).toBe(false);
  });
  it("counts large webp or avif only on a visibly busy hero, so decorative glows stay out", () => {
    const glows = `<img srcset="/glow-a.webp 1920w, /glow-a.webp 3840w"><img src="/_next/image?url=%2Fglow-b.webp&w=3840"><img src="/_next/image?url=%2Fglow-c.webp&w=1920"><img src="/_next/image?url=%2Fglow-d.avif&w=1920">`;
    expect(styleFeatures({ brand, html: glows, hero: { inkCoverage: 0.3, composition: "centred", edgeShare: 0.03, gradientArea: 0.2 } }).photo).toBe(false);
    expect(styleFeatures({ brand, html: glows, hero: { inkCoverage: 0.6, composition: "full-bleed", edgeShare: 0.22, gradientArea: 0.02 } }).photo).toBe(true);
    expect(styleFeatures({ brand, html: `<img srcset="/thumb.webp 320w"><img srcset="/thumb2.webp 320w"><img srcset="/thumb3.webp 320w">`, hero: { inkCoverage: 0.6, composition: "full-bleed", edgeShare: 0.22, gradientArea: 0.02 } }).photo).toBe(false);
  });
  it("reads a busy, flat-lit hero as photography when the page shows images", () => {
    const busy = { inkCoverage: 0.8, composition: "full-bleed", edgeShare: 0.4, gradientArea: 0.01 };
    expect(styleFeatures({ brand, html: `<img src="/x.png">`, hero: busy }).photo).toBe(true);
    expect(styleFeatures({ brand, html: `<img src="/x.png">`, hero: { ...busy, gradientArea: 0.2 } }).photo).toBe(false);
    expect(styleFeatures({ brand, html: ``, hero: busy }).photo).toBe(false);
  });
});

describe("applyStyle lets a sure model win when the rules are unsure (#11)", async () => {
  const { applyStyle } = await import("../src/providers/brandlore/style.js");
  const { classifyStyle: cls } = await import("../src/extract/styleclass.js");
  const mk = (verdict: ReturnType<typeof cls>): BrandSystem => ({
    colors: { primary: "#1D4ED8", accent: "#1D4ED8", surface: "#FFFFFF", text: "#111111", palette: [] },
    type: { heading: { family: "Inter" }, body: { family: "Inter" } }, shape: { radius: "small" }, elevation: { shadowDepth: 0, shadowLevels: 0 },
    style: { primary: verdict.primary, keywords: [], textures: [], scores: verdict.scores, drivers: verdict.drivers, tags: verdict.tags },
  });
  const model = (primary_style: "Corporate" | "Skeuomorphism" | "Gradient / Aurora", confidence: "low" | "medium" | "high") => ({
    primary_style, confidence, keywords: ["a", "b", "c"], textures: [] as never[],
    role_check: { primary_ok: true, accent_ok: true, surface_ok: true, text_ok: true, suggested: { primary: null, accent: null, surface: null, text: null }, note: "" },
  });
  const unsure = cls({ ...base, headingClass: "sans-humanist", bodyClass: "sans-humanist", hueCount: 3, chromaticCount: 3, gradientCount: 2, gradientArea: 0.1, shadowDepth: 2, shadowCount: 2, radius: "large", tracking: "normal", inkCoverage: 0.5, imageCount: 8, meanChroma: 0.08, maxChroma: 0.14, primaryHue: 20 });
  const sure = cls({ ...base, gradientCount: 8, gradientArea: 0.3, hueCount: 4, chromaticCount: 4, maxChroma: 0.25, glow: true, inkCoverage: 0.6 });
  it("a high-confidence model class inside the rule set wins whenever the rule top is under RULES_SURE", () => {
    expect(unsure.primary).toBeNull();
    const b = applyStyle(mk(unsure), model("Corporate", "high"));
    expect(b.style.primary).toBe("Corporate");
    expect(b.evidence?.style_tiebreak).toMatch(/unsure/);
  });
  it("a low-confidence model answer leaves the abstention in place; a medium one outside the rule set is taken", () => {
    const b = applyStyle(mk(unsure), model("Skeuomorphism", "low"));
    expect(b.style.primary).toBeNull();
    expect(b.style.model).toEqual({ primary: "Skeuomorphism", confidence: "low" });
    expect(applyStyle(mk(unsure), model("Skeuomorphism", "medium")).style.primary).toBe("Skeuomorphism");
    expect(applyStyle(mk(unsure), model("Corporate", "medium")).style.primary).toBeNull();
  });
  it("sure rules keep their class and flag a confident disagreement", () => {
    const b = applyStyle(mk(sure), model("Corporate", "high"));
    expect(b.style.primary).toBe("Gradient / Aurora");
    expect(b.style.disagreement).toBe(true);
  });
});

describe("motion features use the one motion definition (durationStats)", () => {
  const brand: BrandSystem = {
    colors: { primary: "#3366CC", cta: "#3366CC", accent: "#3366CC", surface: "#FFFFFF", text: "#202020", palette: [{ hex: "#FFFFFF", share: 0.6 }, { hex: "#202020", share: 0.3 }, { hex: "#3366CC", share: 0.1 }] },
    type: { heading: { family: "Inter", weight: "600" }, body: { family: "Inter", weight: "400" } },
    shape: { radius: "medium", radiusPx: 8 }, elevation: { shadowDepth: 0, shadowLevels: 0 },
    style: { primary: null, keywords: [], textures: [] },
  };
  it("reads '0.08s' as 80 ms and weights the median by count; transitionCount stays the distinct count", () => {
    const f = styleFeatures({ brand, raw: { motion: { durations: [{ value: "0.08s", count: 5 }, { value: "0.5s", count: 1 }] } } });
    expect(f.medianDurationMs).toBe(80);
    expect(f.transitionCount).toBe(2);
  });
  it("motion-rich still means ten distinct durations", () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ value: `${(i + 1) / 10}s`, ms: (i + 1) * 100, count: 1 }));
    expect(classifyStyle(styleFeatures({ brand, raw: { motion: { durations: ten } } })).tags).toContain("motion-rich");
    expect(classifyStyle(styleFeatures({ brand, raw: { motion: { durations: ten.slice(0, 9) } } })).tags).not.toContain("motion-rich");
  });
});
