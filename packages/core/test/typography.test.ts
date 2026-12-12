import { describe, expect, it } from "vitest";
import { analyseTypography, classifyFace, faceFor, parseFontFaces, sameTypeFace, type TypeStyle } from "../src/extract/typography.js";

const stripe: TypeStyle[] = [
  { context: "display", count: 3, family: "sohne-var", fallbacks: "Helvetica Neue, Arial", size: "94px (5.88rem)", weight: 500, lineHeight: "1.04", spacing: "-3.76px" },
  { context: "heading-1", count: 9, family: "sohne-var", fallbacks: "Helvetica Neue, Arial", size: "38px", weight: 500, lineHeight: "1.26" },
  { context: "body", count: 40, family: "sohne-var", fallbacks: "Helvetica Neue, Arial", size: "18px", weight: 300, lineHeight: "1.56" },
  { context: "label", count: 6, family: "Source Code Pro", fallbacks: "Menlo, monospace", size: "13px", weight: 400, transform: "uppercase" },
];
const css = [`@font-face{font-family:sohne-var;font-weight:100 900;src:url(https://web.archive.org/web/20240614im_/https://b.stripecdn.com/fonts/sohne-var.a1b2c3d4e5.woff2?v=2) format("woff2")}`];

describe("classifyFace", () => {
  it("knows the table, the name and the fallback stack", () => {
    expect(classifyFace("sohne-var").classification).toBe("sans-grotesk");
    expect(classifyFace("Airbnb Cereal VF").classification).toBe("sans-geometric");
    expect(classifyFace("GeistSans").classification).toBe("sans-grotesk");
    expect(classifyFace("Geist Mono").classification).toBe("mono");
    expect(classifyFace("Berkeley Mono").classification).toBe("mono");
    expect(classifyFace("Iconochive-Regular").classification).toBe("icon");
    expect(classifyFace("Acme Grotesk").classification).toBe("sans-grotesk");
    expect(classifyFace("Mystery", "Georgia, serif")).toMatchObject({ classification: "serif", known: false });
    expect(classifyFace("Linear", "SF Pro Display, -apple-system")).toMatchObject({ classification: "sans-grotesk", known: false });
  });
});

describe("parseFontFaces", () => {
  it("reads family, weights and src without the archive prefix or query", () => {
    const f = parseFontFaces(css);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ family: "sohne-var", key: "sohne", weights: "100 900" });
    expect(f[0].src[0]).toBe("https://b.stripecdn.com/fonts/sohne-var.a1b2c3d4e5.woff2");
  });
});

describe("analyseTypography", () => {
  const t = analyseTypography(stripe, css);
  it("lists faces with roles, source, weights and file identity", () => {
    const h = faceFor(t, "heading")!;
    expect(h).toMatchObject({ family: "sohne-var", classification: "sans-grotesk", source: "self-hosted", roles: ["heading", "body"], weights: [300, 500], variable: true });
    expect(h.fileHash).toHaveLength(10);
    expect(faceFor(t, "mono")).toMatchObject({ family: "Source Code Pro", classification: "mono", source: "system" });
  });
  it("measures scale and rhythm", () => {
    expect(t.scale).toMatchObject({ heroPx: 94, bodyPx: 18, ratio: 5.22, distinctSizes: 4 });
    expect(t.rhythm).toMatchObject({ bodyLineHeight: 1.56, headingTracking: "tight", uppercaseLabels: 6, weightContrast: 200 });
  });
  it("tags what a designer would notice", () => {
    expect(t.tags).toEqual(expect.arrayContaining(["grotesk", "big-type-hero", "tight-tracking", "variable-font", "mono-labels", "uppercase-labels"]));
    expect(t.unknown).toEqual([]);
  });
  it("treats a renamed self-hosted file as the same face and a different file as a different one", () => {
    const a = faceFor(analyseTypography([{ context: "body", family: "Inter Variable", size: "16px" }], [`@font-face{font-family:Inter Variable;src:url(/web/2024id_/https://static.linear.app/fonts/InterVariable.woff2)}`]), "body");
    const b = faceFor(analyseTypography([{ context: "body", family: "Linear", size: "16px" }], [`@font-face{font-family:Linear;src:url(https://static.linear.app/fonts/InterVariable.woff2?v=4)}`]), "body");
    const c = faceFor(analyseTypography([{ context: "body", family: "Camphor", size: "16px" }], []), "body");
    expect(sameTypeFace(a, b)).toBe(true);
    expect(sameTypeFace(a, c)).toBe(false);
  });
  it("ignores icon fonts when picking the heading face", () => {
    const t2 = analyseTypography([{ context: "label", count: 50, family: "Iconochive-Regular", size: "16px" }, { context: "heading-1", count: 2, family: "Camphor", size: "40px" }]);
    expect(faceFor(t2, "heading")?.family).toBe("Camphor");
  });
});

// #14: table rows that are generic keywords are heuristics, not knowledge, and two Klim rows were in the wrong order.
describe("classifyFace table hygiene", () => {
  it("puts Tiempos Headline and Signifier with the serifs", () => {
    expect(classifyFace("Tiempos Headline")).toMatchObject({ classification: "serif", known: true });
    expect(classifyFace("Signifier")).toMatchObject({ classification: "serif", known: true });
    expect(classifyFace("Tiempos Text").classification).toBe("serif");
  });
  it("reports keyword rows as not known so the family still reaches typography.unknown", () => {
    expect(classifyFace("Acme Script")).toMatchObject({ classification: "handwritten", known: false });
    expect(classifyFace("Acme Pixel")).toMatchObject({ classification: "display", known: false });
    expect(classifyFace("Acme Slab")).toMatchObject({ classification: "slab", known: false });
    expect(classifyFace("Pacifico")).toMatchObject({ classification: "handwritten", known: true });
    expect(classifyFace("Rockwell")).toMatchObject({ classification: "slab", known: true });
    const t = analyseTypography([{ context: "heading-1", count: 2, family: "Acme Script", size: "40px" }, { context: "body", count: 10, family: "Rockwell", size: "16px" }]);
    expect(t.unknown).toEqual(["Acme Script"]);
  });
});

// #101: CJK and Korean system faces are classified so Gothic -> Mincho fires the class-change branch.
describe("classifyFace on native-script families", () => {
  it("knows the common Japanese, Chinese and Korean faces in either script", () => {
    for (const f of ["游ゴシック", "Yu Gothic UI", "メイリオ", "ヒラギノ角ゴ ProN", "Hiragino Sans", "ＭＳ Ｐゴシック", "微软雅黑", "Microsoft YaHei", "黑体", "PingFang SC", "苹方-简", "맑은 고딕", "나눔고딕", "Apple SD Gothic Neo", "思源黑体", "Noto Sans JP", "Noto Sans CJK KR"]) {
      expect(classifyFace(f), f).toMatchObject({ classification: "sans-grotesk", known: true });
    }
    for (const f of ["游明朝", "Yu Mincho", "ヒラギノ明朝 ProN", "ＭＳ Ｐ明朝", "宋体", "SimSun", "나눔명조", "Nanum Myeongjo", "思源宋体", "Noto Serif JP"]) {
      expect(classifyFace(f), f).toMatchObject({ classification: "serif", known: true });
    }
  });
});

// #4: one superfamily, two faces.
describe("analyseTypography keeps serif and sans siblings apart", () => {
  it("buckets Source Sans and Source Serif as two faces with their own roles", () => {
    const t = analyseTypography([
      { context: "heading-1", count: 4, family: "Source Serif Pro", fallbacks: "Georgia, serif", size: "48px", weight: 600 },
      { context: "body", count: 30, family: "Source Sans Pro", fallbacks: "Helvetica, Arial, sans-serif", size: "16px", weight: 400 },
    ]);
    expect(t.faces).toHaveLength(2);
    expect(faceFor(t, "heading")).toMatchObject({ family: "Source Serif Pro", classification: "serif" });
    expect(faceFor(t, "body")).toMatchObject({ family: "Source Sans Pro", classification: "sans-humanist" });
    expect(t.tags).toContain("serif-headings");
  });
  it("splits key-equal faces when the table says one is a serif or slab and the other is not", () => {
    const t = analyseTypography([
      { context: "heading-1", count: 4, family: "Museo", size: "48px" },
      { context: "body", count: 30, family: "Museo Sans", size: "16px" },
    ]);
    expect(t.faces).toHaveLength(2);
    expect(faceFor(t, "heading")?.family).toBe("Museo");
    expect(faceFor(t, "body")?.family).toBe("Museo Sans");
  });
  it("sameTypeFace treats key-equal faces as different only when both classes are known and exactly one is serif or slab", () => {
    const base = { source: "google" as const, roles: ["body" as const], weights: [400], share: 0.5 };
    const sans = { ...base, family: "Museo Sans", key: "museo", classification: "sans-geometric" as const };
    const slab = { ...base, family: "Museo", key: "museo", classification: "slab" as const };
    const unknown = { ...base, family: "Museo", key: "museo", classification: "unknown" as const };
    expect(sameTypeFace(sans, slab)).toBe(false);
    expect(sameTypeFace(sans, unknown)).toBe(true);
    expect(sameTypeFace({ ...sans, fileHash: "abc" }, { ...slab, fileHash: "abc" })).toBe(true);
  });
});

describe("fileFamilyKey and renamed font files", async () => {
  const { fileFamilyKey } = await import("../src/extract/typography.js");
  it("reads the family out of a font file name and ignores subsets, axes and build tags", () => {
    expect(fileFamilyKey("https://static.linear.app/fonts/inter-var-subset-latin.woff2")).toBe("inter");
    expect(fileFamilyKey("/fonts/inter-var-latin-opsz-sep27.woff2?v=3")).toBe("inter");
    expect(fileFamilyKey("InterVariable.woff2")).toBe("inter");
    expect(fileFamilyKey("sohne-var.a1b2c3d4e5.woff2")).toBe("sohne");
    expect(fileFamilyKey("/_next/static/media/5ce348bf30bf5439.27spqqad3wyeo.woff2")).toBe("");
    expect(fileFamilyKey(undefined)).toBe("");
  });
  it("keeps a renamed self-hosted file as one face and two families as two", () => {
    const a = faceFor(analyseTypography([{ context: "body", family: "Inter", size: "16px" }], [`@font-face{font-family:Inter;src:url(/fonts/inter-var-subset-latin.woff2)}`]), "body");
    const b = faceFor(analyseTypography([{ context: "body", family: "Linear", size: "16px" }], [`@font-face{font-family:Linear;src:url(/fonts/inter-var-latin-opsz-sep27.woff2)}`]), "body");
    const c = faceFor(analyseTypography([{ context: "body", family: "Geist", size: "16px" }], [`@font-face{font-family:Geist;src:url(/fonts/geist-var-latin.woff2)}`]), "body");
    expect(sameTypeFace(a, b)).toBe(true);
    expect(sameTypeFace(a, c)).toBe(false);
  });
  // Synthetic names, no real brand: a foundry abbreviation, a brand's own cut and a hashed Next.js file are one face.
  const face = (family: string, file?: string, extra = "") => faceFor(analyseTypography([{ context: "body", family, size: "16px" }], file ? [`@font-face{font-family:"${family}";src:url(${file})}${extra}`] : []), "body");
  it("reads a family behind a foundry abbreviation, a brand's own cut and a hashed file as one face", () => {
    expect(fileFamilyKey("/f/645e9c34_ABCQuarzo-400.ttf")).toBe("quarzo");
    expect(fileFamilyKey("/f/PPQuarzo-Regular.woff2")).toBe("quarzo");
    const cut = face("Quarzo 400", "/f/QuarzoACME-400.ttf"), retail = face("ABC 400", "/f/ABCQuarzo-400.ttf"), next = face("__quarzo_1a2b3c", "/_next/static/media/5ce348bf30bf5439.woff2");
    expect(sameTypeFace(cut, retail)).toBe(true);
    expect(sameTypeFace(retail, next)).toBe(true);
    expect(sameTypeFace(face("ABC Quarzo Plus"), face("Quarzo"))).toBe(true);
    expect(sameTypeFace(face("ABC Quarzo Plus Variable", "/f/ABCQuarzoPlusVariable-Regular.woff2"), face("Acme Quarzo", "/f/AcmeQuarzoVariable.woff2"))).toBe(true);
  });
  it("needs whole words: two added words, or a shared generic word, are other faces", () => {
    expect(sameTypeFace(face("Neue Haas Grotesk", "/f/NeueHaasGrotesk.woff2"), face("FK Grotesk", "/f/FKGrotesk.woff2"))).toBe(false);
    expect(sameTypeFace(face("Quarzolino", "/f/Quarzolino.woff2"), face("Quarzo", "/f/Quarzo.woff2"))).toBe(false);
    expect(sameTypeFace(face("Haas Grotesk", "/f/HaasGrotesk.woff2"), face("FK Grotesk", "/f/FKGrotesk.woff2"))).toBe(false);
  });
  it("keeps a mono or serif cut, a short shared start and an unrelated family as other faces", () => {
    expect(sameTypeFace(face("Quarzo", "/f/Quarzo-Regular.woff2"), face("Quarzo Mono", "/f/QuarzoMono-Regular.woff2"))).toBe(false);
    expect(sameTypeFace(face("Quarzo"), face("Quarzo Serif"))).toBe(false);
    expect(sameTypeFace(face("Arc", "/f/Arc-Regular.woff2"), face("Arcadia", "/f/Arcadia-Regular.woff2"))).toBe(false);
    expect(sameTypeFace(face("ABC 400", "/f/ABCQuarzo-400.ttf"), face("Velmora", "/f/Velmora-400.ttf"))).toBe(false);
    expect(sameTypeFace(face("GT 400"), face("Velmora"))).toBe(false);
  });
});
