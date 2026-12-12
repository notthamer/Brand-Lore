import { describe, expect, it } from "vitest";
import { normaliseDembrandt, rolesFromTokens, tokenRole, type DembrandtResult } from "../src/providers/brandlore/dembrandt.js";
import { radiusBucket } from "../src/extract/schema.js";

describe("tokenRole", () => {
  it("reads the site's vocabulary", () => {
    expect(tokenRole("--accentColor")).toBe("brand");
    expect(tokenRole("--color-brand-bg")).toBe("brand");
    expect(tokenRole("--palette-text-brand")).toBe("brand");
    expect(tokenRole("--stripeAccentDark")).toBe("brand");
    expect(tokenRole("--hds-color-button-primary-bg")).toBe("cta");
    expect(tokenRole("--buttonColor")).toBeUndefined();
    expect(tokenRole("--geist-background")).toBe("surface");
    expect(tokenRole("--color-bg-primary")).toBe("surface");
    expect(tokenRole("--backgroundColor")).toBe("surface");
    expect(tokenRole("--cardBackground")).toBeUndefined();
    expect(tokenRole("--textColor")).toBe("text");
    expect(tokenRole("--geist-foreground")).toBe("text");
    expect(tokenRole("--color-text-primary")).toBe("text");
    expect(tokenRole("--color-text-secondary")).toBeUndefined();
    expect(tokenRole("--geist-link-color")).toBe("link");
    expect(tokenRole("--accents-5")).toBeUndefined();
    expect(tokenRole("--palette-rausch700")).toBeUndefined();
    expect(tokenRole("--navHoverColor")).toBeUndefined();
  });
});

describe("rolesFromTokens", () => {
  it("picks the most saturated brand-token colour and leaves surface and text to the page semantics", () => {
    const r = rolesFromTokens([
      { hex: "#0A2540", share: 0.3, tokens: ["--stripeAccentDark", "--titleColor", "--navColor"] },
      { hex: "#635BFF", share: 0.05, tokens: ["--accentColor", "--buttonColor", "--linkColor"] },
      { hex: "#FFFFFF", share: 0.1, tokens: ["--backgroundColor", "--cardBackground"] },
      { hex: "#425466", share: 0.1, tokens: ["--textColor"] },
      { hex: "#DA1249", share: 0.001, tokens: ["--palette-text-brand"] },
    ]);
    expect(r.brand?.hex).toBe("#635BFF");
    expect(Object.keys(r)).toEqual(["brand"]);
  });
  it("prefers a token that names the brand colour itself over one that names a use of it", () => {
    // Was written with Airbnb's `--palette-rausch`; the rule is generic, so the fixture is now a generic name (#2).
    const r = rolesFromTokens([
      { hex: "#DA1249", share: 0.01, tokens: ["--palette-border-brand", "--palette-text-brand"] },
      { hex: "#FF385C", share: 0.01, tokens: ["--color-brand"] },
    ]);
    expect(r.brand).toEqual({ hex: "#FF385C", token: "--color-brand" });
  });
  it("treats a bare primary token as a brand token of strength 1: chromatic and in use only (#2)", () => {
    for (const t of ["--primary", "--color-primary", "--primary-color", "--bs-primary", "--mdc-theme-primary", "--ion-color-primary"]) expect(tokenRole(t), t).toBe("brand");
    expect(tokenRole("--primary-foreground")).toBeUndefined();
    expect(tokenRole("--primary-hover")).toBeUndefined();
    expect(tokenRole("--color-text-primary")).toBe("text");
    expect(tokenRole("--color-bg-primary")).toBe("surface");
    // shadcn's neutral --primary never wins, a saturated one does, and a brand-named token outranks it.
    expect(rolesFromTokens([{ hex: "#0F172A", share: 0.2, tokens: ["--primary"] }]).brand).toBeUndefined();
    expect(rolesFromTokens([{ hex: "#2563EB", share: 0.02, tokens: ["--primary"] }]).brand).toEqual({ hex: "#2563EB", token: "--primary" });
    expect(rolesFromTokens([{ hex: "#2563EB", share: 0.2, tokens: ["--primary"] }, { hex: "#E11D48", share: 0.01, tokens: ["--color-brand"] }]).brand?.hex).toBe("#E11D48");
    expect(tokenRole("--palette-rausch")).toBeUndefined();
    expect(tokenRole("--palette-charm")).toBeUndefined();
  });
  it("ignores a brand token on a colour that is barely used", () => {
    expect(rolesFromTokens([{ hex: "#DA1249", share: 0.001, tokens: ["--palette-border-brand"] }]).brand).toBeUndefined();
  });
});

describe("normaliseDembrandt with tokens and a CTA", () => {
  const raw: DembrandtResult = {
    colors: {
      semantic: { background: "#FFFFFF", text: "#0A2540" },
      palette: [
        { normalized: "#0a2540", count: 281, tokens: ["--stripeAccentDark", "--titleColor"] },
        { normalized: "#ffffff", count: 73, tokens: ["--backgroundColor"] },
        { normalized: "#635bff", count: 42, tokens: ["--accentColor", "--linkColor"] },
        { normalized: "#425466", count: 93, tokens: ["--textColor"] },
      ],
    },
    typography: { styles: [{ context: "display", family: "sohne-var", size: "94px", weight: 500 }, { context: "body", family: "sohne-var", size: "18px", weight: 300, count: 40 }] },
    borderRadius: { values: [{ value: "4px", count: 48, confidence: "high", numericValue: 4 }] },
    components: { buttons: [{ text: "Start now", confidence: "high", count: 2, states: { default: { backgroundColor: "rgb(10, 37, 64)", borderRadius: "3.35544e+07px" } } }] },
  };
  const b = normaliseDembrandt(raw);
  it("takes the brand from its token and says so; surface and text stay with the page semantics", () => {
    expect(b.colors.primary).toBe("#635BFF");
    expect(b.colors.surface).toBe("#FFFFFF");
    expect(b.colors.text).toBe("#0A2540");
    expect(b.evidence?.primary_definition).toBe("brand token --accentColor");
  });
  it("takes the radius from the CTA button, a pill here, instead of the page mode", () => {
    expect(b.shape.radius).toBe("full");
    expect(b.evidence?.radius_source).toContain("Start now");
    expect(b.colors.cta).toBe("#0A2540");
  });
  it("falls back to the page mode without a CTA", () => {
    expect(normaliseDembrandt({ ...raw, components: {} }).shape).toEqual({ radius: "small", radiusPx: 4 });
  });
});

describe("radiusBucket words", () => {
  it("maps Taste's Tailwind vocabulary", () => {
    expect(radiusBucket("rounded").bucket).toBe("small");
    expect(radiusBucket("rounded-md").bucket).toBe("medium");
    expect(radiusBucket("rounded-lg").bucket).toBe("medium");
    expect(radiusBucket("rounded-xl").bucket).toBe("medium");
    expect(radiusBucket("rounded-2xl").bucket).toBe("large");
    expect(radiusBucket("rounded-none").bucket).toBe("none");
    expect(radiusBucket("rounded-full").bucket).toBe("full");
    expect(radiusBucket("3.35544e+07px").bucket).toBe("full");
  });
});

describe("normaliseDembrandt with a CTA measured at capture", () => {
  const raw: DembrandtResult = {
    colors: { semantic: { background: "#FFFFFF", text: "#0A2540" }, palette: [{ normalized: "#0a2540", count: 100 }, { normalized: "#ffffff", count: 50 }, { normalized: "#635bff", count: 20 }] },
    borderRadius: { values: [{ value: "8px", count: 30, confidence: "high", numericValue: 8 }] },
  };
  it("uses the measured button when Dembrandt lists none", () => {
    const b = normaliseDembrandt(raw, { cta: { text: "Start now", backgroundColor: "rgb(10, 37, 64)", borderRadius: "16777216px" } });
    expect(b.colors.cta).toBe("#0A2540");
    expect(b.shape.radius).toBe("full");
    expect(b.evidence?.radius_source).toContain("measured at capture");
  });
  it("lets a Dembrandt button win over the hint", () => {
    const withBtn = { ...raw, components: { buttons: [{ text: "Get started", confidence: "high", states: { default: { backgroundColor: "rgb(99, 91, 255)", borderRadius: "4px" } } }] } };
    const b = normaliseDembrandt(withBtn, { cta: { text: "Start now", backgroundColor: "rgb(10, 37, 64)", borderRadius: "16777216px" } });
    expect(b.colors.cta).toBe("#635BFF");
    expect(b.shape.radius).toBe("small");
  });
  it("ignores a hint that is just the page surface", () => {
    // A worded hint that would win on score: only its surface background keeps it out (#25).
    const b = normaliseDembrandt(raw, { cta: { text: "Start now", backgroundColor: "rgb(255, 255, 255)", borderRadius: "999px" } });
    expect(b.shape.radius).toBe("medium");
    expect(b.colors.cta).not.toBe("#FFFFFF");
    expect(normaliseDembrandt(raw, { cta: { text: "Start now", backgroundColor: "rgb(250, 250, 250)", borderRadius: "999px" } }).shape.radius).toBe("medium");
  });
});

describe("ctaButton ignores translucent badges", () => {
  it("skips an rgba badge with low alpha and takes the real button", async () => {
    const { ctaButton } = await import("../src/providers/brandlore/dembrandt.js");
    const raw: DembrandtResult = { components: { buttons: [
      { text: "New Introducing Stripe Terminal", confidence: "high", states: { default: { backgroundColor: "rgba(0, 0, 140, 0.08)", borderRadius: "15px" } } },
      { text: "Start Now", confidence: "medium", states: { default: { backgroundColor: "rgb(62, 207, 142)", borderRadius: "4px" } } },
    ] } };
    expect(ctaButton(raw, { surface: "#FFFFFF", text: "#000000" })).toMatchObject({ text: "Start Now", bg: "#3ECF8E" });
  });
});

describe("pill by proportion", () => {
  it("reads a 16.5px radius on a 33px button as a pill, and 4px on 40px as small", () => {
    const raw: DembrandtResult = { colors: { semantic: { background: "#FFFFFF", text: "#0A2540" }, palette: [{ normalized: "#0a2540", count: 10 }, { normalized: "#ffffff", count: 5 }] } };
    expect(normaliseDembrandt(raw, { cta: { text: "Start now", backgroundColor: "rgb(10, 37, 64)", borderRadius: "16.5px", height: 33 } }).shape.radius).toBe("full");
    expect(normaliseDembrandt(raw, { cta: { text: "Start now", backgroundColor: "rgb(10, 37, 64)", borderRadius: "4px", height: 40 } }).shape.radius).toBe("small");
  });
});

describe("accent by rendered area", async () => {
  const { PNG } = await import("pngjs");
  const { paletteAreas } = await import("../src/extract/hero.js");
  const { accentByArea } = await import("../src/providers/brandlore/enrich.js");
  const w = 120, h = 120, img = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (w * y + x) << 2;
    let c: [number, number, number] = [255, 255, 255];          // white surface
    if (x < 30) c = [99, 91, 255];                               // blurple band, 25%
    else if (x < 42) c = [0, 212, 255];                          // cyan band, 10%
    else if (y < 6 && x >= 100) c = [255, 128, 0];               // tiny orange badge, ~1%
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
  }
  const png = PNG.sync.write(img);
  it("measures flat areas per palette colour", () => {
    const a = paletteAreas(png, ["#FFFFFF", "#635BFF", "#00D4FF", "#FF8000", "#123456"]);
    expect(a["#635BFF"]).toBeGreaterThan(0.2);
    expect(a["#00D4FF"]).toBeGreaterThan(0.07);
    expect(a["#FF8000"]).toBeLessThan(0.02);
    expect(a["#123456"]).toBe(0);
  });
  it("picks the largest flat chromatic area after the roles, not the most saturated stray", () => {
    const brand = {
      colors: { primary: "#635BFF", cta: "#635BFF", accent: "#FF8000", surface: "#FFFFFF", text: "#0A2540", palette: [{ hex: "#FFFFFF" }, { hex: "#635BFF" }, { hex: "#00D4FF" }, { hex: "#FF8000" }, { hex: "#0A2540" }] },
      type: { heading: { family: "x" }, body: { family: "x" } }, shape: { radius: "small" as const }, elevation: { shadowDepth: 0 as const, shadowLevels: 0 }, style: { primary: null, keywords: [], textures: [] },
    };
    const areas = paletteAreas(png, brand.colors.palette.map((p) => p.hex));
    expect(accentByArea(brand, areas)?.accent).toBe("#00D4FF");
    // The orange badge covers under 1% of the hero: a stray, not an accent.
    expect(accentByArea({ ...brand, colors: { ...brand.colors, palette: brand.colors.palette.filter((p) => p.hex !== "#00D4FF") } }, areas)).toBeUndefined();
  });
});

describe("dembrandt baseline and button radius fallback", async () => {
  const { dembrandtBaseline } = await import("../src/providers/brandlore/baseline.js");
  it("takes Dembrandt's own roles verbatim", () => {
    const b = dembrandtBaseline({ colors: { semantic: { background: "#FFFFFF", text: "#111111", primary: "#0A2540", accent: "#FF0000" }, palette: [{ normalized: "#0a2540", count: 3 }] }, typography: { styles: [{ context: "body", family: "Inter", size: "16px" }, { context: "display", family: "Söhne", size: "80px" }] }, borderRadius: { values: [{ value: "0px 0px 4px 4px", numericValue: 0, count: 1, confidence: "low" }] } });
    expect(b.colors).toMatchObject({ primary: "#0A2540", accent: "#FF0000", surface: "#FFFFFF", text: "#111111" });
    expect(b.type.heading.family).toBe("Söhne");
    expect(b.shape.radius).toBe("none");
  });
  it("uses the measured buttons' radius mode when there is no CTA", () => {
    const raw: DembrandtResult = { colors: { semantic: { background: "#FFFFFF", text: "#000000" }, palette: [{ normalized: "#000000", count: 5 }] }, borderRadius: { values: [{ value: "8px", numericValue: 8, count: 40, confidence: "high" }] } };
    expect(normaliseDembrandt(raw, { buttonRadii: { full: 50000, small: 2000 } }).shape.radius).toBe("full");
    expect(normaliseDembrandt(raw).shape.radius).toBe("medium");
  });
});

describe("primary band waives lightness for saturated colours (#6)", () => {
  const raw = (hex: string): DembrandtResult => ({ colors: { semantic: { background: "#FFFFFF", text: "#111111" }, palette: [{ normalized: "#ffffff", count: 50 }, { normalized: "#111111", count: 40 }, { normalized: hex, count: 10 }] } });
  it("lets a pale but saturated brand yellow be primary and keeps a pale tint out", () => {
    const yellow = normaliseDembrandt(raw("#fffc00"));
    expect(yellow.colors.primary).toBe("#FFFC00");
    expect(yellow.evidence?.primary_confidence).toBe("share");
    const tint = normaliseDembrandt(raw("#fef9c3"));
    expect(tint.colors.primary).not.toBe("#FEF9C3");
  });
});

describe("dark-mode colour roles (#6)", () => {
  it("takes a white button on a black page as the CTA and drops only a button near the surface", () => {
    const raw: DembrandtResult = {
      colors: { semantic: { background: "#000000", text: "#FFFFFF" }, palette: [{ normalized: "#000000", count: 60 }, { normalized: "#ffffff", count: 30 }, { normalized: "#111111", count: 10 }] },
      components: { buttons: [
        { text: "Learn more", confidence: "high", count: 3, states: { default: { backgroundColor: "rgb(17, 17, 17)", borderRadius: "6px" } } },
        { text: "Start Deploying", confidence: "high", count: 1, states: { default: { backgroundColor: "rgb(255, 255, 255)", borderRadius: "6px" } } },
        // Outscores Start Deploying (count 5) and sits on the surface itself: only the surface check drops it (#25).
        { text: "Get started", confidence: "high", count: 5, states: { default: { backgroundColor: "rgb(0, 0, 0)", borderRadius: "6px" } } },
      ] },
    };
    const b = normaliseDembrandt(raw);
    expect(b.colors.cta).toBe("#FFFFFF");
    expect(b.evidence?.radius_source ?? "").not.toContain("Get started");
    expect(b.colors.surface).toBe("#000000");
  });
  it("accepts a CTA in the ink colour on a light page", () => {
    const raw: DembrandtResult = {
      colors: { semantic: { background: "#FAFAFA", text: "#171717" }, palette: [{ normalized: "#fafafa", count: 60 }, { normalized: "#171717", count: 30 }] },
      components: { buttons: [{ text: "Sign Up", confidence: "high", count: 1, states: { default: { backgroundColor: "rgb(23, 23, 23)", borderRadius: "6px" } } }] },
    };
    expect(normaliseDembrandt(raw).colors.cta).toBe("#171717");
  });
  it("falls back to the most used palette colour as the surface, not the lightest, and to a readable ink", () => {
    const raw: DembrandtResult = { colors: { palette: [{ normalized: "#0b0b0b", count: 500 }, { normalized: "#ffffff", count: 50 }, { normalized: "#e5e5e5", count: 200 }, { normalized: "#333333", count: 40 }] } };
    const b = normaliseDembrandt(raw);
    expect(b.colors.surface).toBe("#0B0B0B");
    expect(b.colors.text).toBe("#E5E5E5");
  });
});

describe("primary confidence and the weak tier (#13)", () => {
  const palette = [{ normalized: "#ffffff", count: 600 }, { normalized: "#111111", count: 300 }, { normalized: "#ff385c", count: 12 }, { normalized: "#8899aa", count: 40 }];
  const raw: DembrandtResult = { colors: { semantic: { background: "#FFFFFF", text: "#111111" }, palette } };
  it("takes the most saturated chromatic colour above the token floor as a weak primary before the ink", () => {
    const b = normaliseDembrandt(raw);
    expect(b.colors.primary).toBe("#FF385C");
    expect(b.evidence?.primary_confidence).toBe("weak");
  });
  it("is monochrome when nothing chromatic is in use, and says so", () => {
    const b = normaliseDembrandt({ colors: { semantic: { background: "#FFFFFF", text: "#111111" }, palette: palette.filter((p) => p.normalized !== "#ff385c") } });
    expect(b.colors.primary).toBe("#111111");
    expect(b.evidence?.primary_confidence).toBe("monochrome");
  });
  it("labels token, share and cta picks", () => {
    expect(normaliseDembrandt({ colors: { semantic: { background: "#FFFFFF", text: "#111111" }, palette: [...palette, { normalized: "#2563eb", count: 20, tokens: ["--color-brand"] }] } }).evidence?.primary_confidence).toBe("token");
    expect(normaliseDembrandt({ colors: { semantic: { background: "#FFFFFF", text: "#111111" }, palette: [{ normalized: "#ffffff", count: 60 }, { normalized: "#111111", count: 30 }, { normalized: "#2563eb", count: 10 }] } }).evidence?.primary_confidence).toBe("share");
    const cta = normaliseDembrandt({ colors: { semantic: { background: "#FFFFFF", text: "#111111" }, palette: [{ normalized: "#ffffff", count: 600 }, { normalized: "#111111", count: 300 }, { normalized: "#2563eb", count: 2 }] }, components: { buttons: [{ text: "Start now", confidence: "high", states: { default: { backgroundColor: "rgb(37, 99, 235)" } } }] } });
    expect(cta.colors.primary).toBe("#2563EB");
    expect(cta.evidence?.primary_confidence).toBe("cta");
  });
  it("reads a chromatic theme-color that is in use ahead of the weak share pick, and ignores a neutral or unused one", async () => {
    const { themeColorFromHtml } = await import("../src/providers/brandlore/dembrandt.js");
    expect(themeColorFromHtml(`<html><head><meta name="theme-color" content="#08090a"></head></html>`)).toBe("#08090A");
    expect(themeColorFromHtml(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000"><meta name="theme-color" content="#FAFAFA">`)).toBe("#FAFAFA");
    expect(themeColorFromHtml(`<title>x</title>`)).toBeUndefined();
    const two = { colors: { semantic: { background: "#FFFFFF", text: "#111111" }, palette: [...palette, { normalized: "#3b82f6", count: 14 }] } };
    expect(normaliseDembrandt(two).colors.primary).toBe("#FF385C");
    const b = normaliseDembrandt(two, { themeColor: "#3B82F6" });
    expect(b.colors.primary).toBe("#3B82F6");
    expect(b.evidence?.primary_confidence).toBe("weak");
    expect(b.evidence?.primary_definition).toMatch(/theme-color/);
    expect(normaliseDembrandt(two, { themeColor: "#FFFFFF" }).colors.primary).toBe("#FF385C");
    expect(normaliseDembrandt(two, { themeColor: "#00FF00" }).colors.primary).toBe("#FF385C");
  });
});

describe("CTA candidates measured at capture share the scorer (#10)", () => {
  const raw: DembrandtResult = { colors: { semantic: { background: "#FFFFFF", text: "#0A2540" }, palette: [{ normalized: "#0a2540", count: 100 }, { normalized: "#ffffff", count: 50 }, { normalized: "#635bff", count: 20 }] } };
  const candidates = [
    { text: "Skip to content", backgroundColor: "rgb(255, 255, 255)", area: 9000, top: 0, height: 40, borderRadius: "0px" },
    { text: "Accept all", backgroundColor: "rgb(10, 37, 64)", area: 12000, top: 860, height: 44, borderRadius: "4px" },
    { text: "無料で始める", href: "/signup", className: "btn btn-primary", backgroundColor: "rgb(99, 91, 255)", area: 9000, top: 420, height: 48, borderRadius: "24px", fontWeight: "600" },
  ];
  it("picks the hero button by href, class and Japanese words, and reads its pill from height", () => {
    const b = normaliseDembrandt(raw, { ctaCandidates: candidates });
    expect(b.colors.cta).toBe("#635BFF");
    expect(b.shape.radius).toBe("full");
    expect(b.evidence?.radius_source).toContain("measured at capture");
    expect(b.evidence?.cta_source).toMatch(/href/);
  });
  it("falls back to the old single probe when no candidates were recorded", () => {
    const b = normaliseDembrandt(raw, { cta: { text: "Start now", backgroundColor: "rgb(10, 37, 64)", borderRadius: "16777216px" } });
    expect(b.colors.cta).toBe("#0A2540");
  });
});

describe("logo tier, source and favicon (#107)", async () => {
  const { dembrandtLogoBytes, dembrandtFaviconBytes, normaliseLogoSource } = await import("../src/providers/brandlore/dembrandt.js");
  const png = "data:image/png;base64,iVBORw0KGgo=";
  it("tiers inline markup and fetched bytes, and never returns a favicon as the logo", () => {
    const inline = dembrandtLogoBytes({ logo: { markup: "<svg viewBox='0 0 1 1'></svg>", inline: true } });
    expect(inline).toMatchObject({ format: "svg", tier: "markup" });
    const raster = dembrandtLogoBytes({ logo: { source: "css-background", url: "http://web.archive.org/web/20130424085429im_/https://a2.muscache.com/airbnb/static/logos/106x40-3425d508d5f59c9180e42348ce5a3c48.png", dataUri: png } });
    expect(raster).toMatchObject({ format: "png", tier: "bytes", source: "a2.muscache.com/airbnb/static/logos/106x40.png" });
    expect(dembrandtLogoBytes({ favicons: [{ url: "https://x.com/favicon.ico", dataUri: "data:image/x-icon;base64,AAAB" }] })).toBeUndefined();
    const fav = dembrandtFaviconBytes({ favicons: [{ url: "https://x.com/favicon.ico", dataUri: "data:image/x-icon;base64,AAAB" }] });
    expect(fav).toMatchObject({ format: "ico" });
  });
  it("normalises the source URL: archive and local prefixes, optimiser wrappers, size and version params, content hashes", () => {
    expect(normaliseLogoSource("http://127.0.0.1:64050/web/20240615000314im_/https://cdn.example.com/img/logo.svg?v=3&w=120&q=75&dpl=abc&dpr=2&s=sig&format=webp&x=1")).toBe("cdn.example.com/img/logo.svg?x=1");
    expect(normaliseLogoSource("https://web.archive.org/web/20240615000314im_/https://example.com/_next/image?url=%2F_next%2Fstatic%2Fmedia%2Flogo.5f3a2b1c.png&w=256&q=75")).toBe("example.com/_next/static/media/logo.png");
    expect(normaliseLogoSource("https://res.cloudinary.com/acme/image/upload/v1612345678/logo.png")).toBe("res.cloudinary.com/acme/image/upload/logo.png");
    expect(normaliseLogoSource("https://Example.com/static/logo-a1b2c3d4e5f6.png")).toBe("example.com/static/logo.png");
    expect(normaliseLogoSource("data:image/png;base64,AAAA")).toBeUndefined();
    expect(normaliseLogoSource(undefined)).toBeUndefined();
  });
});

describe("applyStyle and stale role checks", async () => {
  const { applyStyle } = await import("../src/providers/brandlore/style.js");
  const base = {
    colors: { primary: "#673FD7", accent: "#673FD7", surface: "#000212", text: "#F7F8F8", palette: [{ hex: "#673FD7" }, { hex: "#F7F8F8" }, { hex: "#000212" }] },
    type: { heading: { family: "Inter" }, body: { family: "Inter" } }, shape: { radius: "small" as const }, elevation: { shadowDepth: 0 as const, shadowLevels: 0 },
    style: { primary: null, keywords: [], textures: [] }, evidence: { primary_confidence: "weak" },
  };
  const check = (judgedPrimary: string | undefined, ok: boolean, suggested: string | null) => ({
    primary_style: "Dark Mode Tech" as const, confidence: "medium" as const, keywords: ["a", "b", "c"], textures: [],
    role_check: { primary_ok: ok, accent_ok: true, surface_ok: true, text_ok: true, suggested: { primary: suggested, accent: null, surface: null, text: null }, note: "near-monochrome page" },
    ...(judgedPrimary ? { judged: { primary: judgedPrimary, accent: "#673FD7", surface: "#000212", text: "#F7F8F8" } } : {}),
  });
  it("applies a swap the model made against this primary and marks the tier as the model's", () => {
    const b = applyStyle(base as never, check("#673FD7", false, "#F7F8F8") as never);
    expect(b.colors.primary).toBe("#F7F8F8");
    expect(b.evidence?.primary_confidence).toBe("model");
  });
  it("ignores a check judged against a different primary and says so", () => {
    const b = applyStyle(base as never, check("#5E6AD2", true, null) as never);
    expect(b.colors.primary).toBe("#673FD7");
    expect(b.evidence?.primary_confidence).toBe("weak");
    expect(b.evidence?.primary_llm_stale).toContain("--restyle");
  });
  it("still applies legacy checks that carry no judged roles", () => {
    expect(applyStyle(base as never, check(undefined, false, "#F7F8F8") as never).colors.primary).toBe("#F7F8F8");
  });
});
