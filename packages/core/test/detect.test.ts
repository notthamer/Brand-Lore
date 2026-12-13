import { describe, expect, it } from "vitest";
import { pairScore, sameFace, topChanges, TYPE_SAME_CLASS, WEIGHTS } from "../src/detect/score.js";
import { cadence, classifyChange, detectEras, THRESHOLDS, wordOverlap, type MonthBrand } from "../src/detect/eras.js";
import { BROKEN_RERUNS, detectWithoutBroken, logoHash, normaliseLogoSource, readLogoMeta, relabelLogoChips, settleBoundaries, type ErasFile } from "../src/detect/run.js";
import { brokenSide, classifyApiError, confirmBoundary, VerdictSchema } from "../src/detect/confirm.js";
import type { BrandSystem } from "../src/extract/schema.js";
import type { Face } from "../src/extract/typography.js";
import { MOTION_PATTERNS, type IconSignature, type MotionSignature } from "../src/extract/signatures.js";

const brand = (o: Partial<{ primary: string; cta: string; accent: string; surface: string; text: string; heading: string; radius: BrandSystem["shape"]["radius"]; depth: 0 | 1 | 2 | 3 }> = {}): BrandSystem => ({
  colors: { primary: o.primary ?? "#6772E5", cta: o.cta ?? "#3ECF8E", accent: o.accent ?? "#24B47E", surface: o.surface ?? "#FFFFFF", text: o.text ?? "#425466", palette: [{ hex: o.primary ?? "#6772E5" }, { hex: o.accent ?? "#24B47E" }, { hex: o.surface ?? "#FFFFFF" }] },
  type: { heading: { family: o.heading ?? "Camphor" }, body: { family: o.heading ?? "Camphor" } },
  shape: { radius: o.radius ?? "small", radiusPx: 4 }, elevation: { shadowDepth: o.depth ?? 2, shadowLevels: 3 }, style: { primary: null, keywords: [], textures: [] },
});
const months = (...specs: [string, BrandSystem][]): MonthBrand[] => specs.map(([month, b]) => ({ month, brand: b }));

describe("pairScore", () => {
  it("is zero for identical systems and dominated by a type change", () => {
    expect(pairScore(brand(), brand()).total).toBe(0);
    const s = pairScore(brand(), brand({ heading: "Söhne" }));
    expect(s.components.type).toBe(1);
    expect(s.total).toBeCloseTo(WEIGHTS.type, 3);
  });
  it("keeps an accent-only change under the boundary", () => {
    expect(pairScore(brand(), brand({ accent: "#FF5B4F" })).total).toBeLessThan(0.1);
  });
  it("treats black to near-black as a small change, not a rebrand", () => {
    const a = brand({ primary: "#000000", text: "#000000", cta: "#000000" });
    const b = brand({ primary: "#171717", text: "#171717", cta: "#171717" });
    expect(pairScore(a, b).total).toBeLessThan(0.2);
  });
  it("names the biggest changes as chips", () => {
    const a = brand(); const b = brand({ primary: "#635BFF", heading: "Söhne" });
    const chips = topChanges(a, b, pairScore(a, b));
    expect(chips[0].component).toBe("type");
    expect(chips.map((c) => c.component)).toContain("primary");
  });
  it("names the body faces in a type chip when only the body face moved", () => {
    const a = brand(), b = { ...brand(), type: { heading: { family: "Camphor" }, body: { family: "Georgia" } } } as BrandSystem;
    const chip = topChanges(a, b, pairScore(a, b)).find((c) => c.component === "type")!;
    expect(chip.before).toBe("Camphor · body"); expect(chip.after).toBe("Georgia · body");
    const h = brand({ heading: "Söhne" }), hc = topChanges(a, h, pairScore(a, h)).find((c) => c.component === "type")!;
    expect(hc.before).not.toMatch(/body/); expect(hc.after).toMatch(/Söhne/);
  });
  it("classifies change types", () => {
    expect(classifyChange(pairScore(brand(), brand({ heading: "Söhne", primary: "#635BFF" })))).toBe("rebrand");
    expect(classifyChange(pairScore(brand(), brand({ surface: "#0A0A0A", text: "#FFFFFF" })))).toBe("redesign");
    expect(classifyChange(pairScore(brand(), brand({ depth: 0 })))).toBe("refresh");
  });
});

describe("detectEras", () => {
  const old = brand(); const neu = brand({ primary: "#635BFF", heading: "Söhne", cta: "#635BFF" });
  it("finds one sustained rebrand and the DNA that survived", () => {
    const r = detectEras(months(["2020-01", old], ["2020-04", old], ["2020-07", neu], ["2020-10", neu], ["2021-01", neu]));
    expect(r.eras.map((e) => [e.start, e.end])).toEqual([["2020-01", "2020-04"], ["2020-07", "2021-01"]]);
    expect(r.eras[1].changeType).toBe("rebrand");
    expect(r.eras[1].changes[0].component).toBe("type");
    expect(r.dna.colors).toContain("#FFFFFF");
    expect(r.transients).toEqual([]);
  });
  it("treats a one-month blip as transient, not an era", () => {
    const promo = brand({ primary: "#000000", heading: "Geist Mono", surface: "#111111" });
    const r = detectEras(months(["2024-07", old], ["2024-10", promo], ["2025-01", old], ["2025-04", old]));
    expect(r.eras).toHaveLength(1);
    expect(r.transients.map((t) => t.month)).toEqual(["2024-10"]);
  });
  it("opens a redesign on a sustained near-total hero change even when tokens stay", () => {
    const same = brand();
    const hashA = "0000000000000000", hashB = "ffffffffffffffff";
    const r = detectEras([{ month: "2026-01", brand: same, heroHash: hashA }, { month: "2026-04", brand: same, heroHash: hashA }, { month: "2026-07", brand: same, heroHash: hashB }, { month: "2026-10", brand: same, heroHash: hashB }]);
    expect(r.eras.map((e) => e.start)).toEqual(["2026-01", "2026-07"]);
    expect(r.eras[1].changeType).toBe("redesign");
    const blip = detectEras([{ month: "2024-07", brand: same, heroHash: hashA }, { month: "2024-10", brand: same, heroHash: hashB }, { month: "2025-01", brand: same, heroHash: hashA }, { month: "2025-04", brand: same, heroHash: hashA }]);
    expect(blip.eras).toHaveLength(1);
    expect(blip.transients.map((t) => t.month)).toEqual(["2024-10"]);
  });
  it("reports a boundary inside a gap as a range and the last month as provisional", () => {
    const r = detectEras(months(["2026-01", old], ["2026-04", neu], ["2026-07", neu]));
    expect(r.eras[1].between).toEqual(["2026-02", "2026-04"]);
    const r2 = detectEras(months(["2026-01", old], ["2026-04", old], ["2026-07", neu]));
    expect(r2.eras[1].provisional).toBe(true);
  });
});

describe("logo, repositioning, cadence", () => {
  const b = brand();
  it("a changed logo alone opens a rebrand candidate when sustained", () => {
    const r = detectEras([{ month: "2021-01", brand: b, logoHash: "aaaa" }, { month: "2021-04", brand: b, logoHash: "aaaa" }, { month: "2021-07", brand: brand({ heading: "Söhne" }), logoHash: "bbbb" }, { month: "2021-10", brand: brand({ heading: "Söhne" }), logoHash: "bbbb" }]);
    expect(r.eras).toHaveLength(2);
    expect(r.eras[1].changeType).toBe("rebrand");
    expect(r.eras[1].changes.map((c) => c.component)).toContain("logo");
  });
  it("marks a headline change without a visual change as repositioning, not an era", () => {
    const r = detectEras([{ month: "2022-07", brand: b, headline: "Payments infrastructure for the internet" }, { month: "2022-10", brand: b, headline: "Payments infrastructure for the internet" }, { month: "2023-01", brand: b, headline: "Financial infrastructure to grow your revenue" }]);
    expect(r.eras).toHaveLength(1);
    expect(r.repositionings.map((x) => x.month)).toEqual(["2023-01"]);
    // Two headlines of only stopwords have no comparable words: NaN, not 1 (#1). A real identical pair is 1.
    expect(Number.isNaN(wordOverlap("a b c", "a b c"))).toBe(true);
    expect(wordOverlap("Payments infrastructure for the internet", "Payments infrastructure for the internet")).toBe(1);
  });
  it("computes cadence", () => {
    const r = detectEras(months(["2020-01", b], ["2020-04", b], ["2020-07", brand({ heading: "Söhne", primary: "#635BFF" })], ["2020-10", brand({ heading: "Söhne", primary: "#635BFF" })]));
    const c = cadence(r.eras, "2020-10");
    expect(c).toMatchObject({ eras: 2, eraMonths: [4, 4], lastBoundary: "2020-07", monthsSinceLastBoundary: 3 });
  });
});

describe("logoHash", () => {
  it("ignores attribute churn and sees only the geometry", () => {
    const a = Buffer.from('<svg aria-label="Vercel Logotype" fill="var(--fg)" height="26" viewBox="0 0 283 64"><path d="M1 1 L2 2"/></svg>');
    const b = Buffer.from('<svg aria-label="Vercel logotype" height="22" role="img" viewBox="0 0 283 64"><path d="M1 1 L2 2"/></svg>');
    const c = Buffer.from('<svg viewBox="0 0 283 64"><path d="M9 9 L0 0"/></svg>');
    expect(logoHash(a, "svg")).toBe(logoHash(b, "svg"));
    expect(logoHash(a, "svg")).not.toBe(logoHash(c, "svg"));
  });
});

describe("same face and hero-assist", () => {
  it("does not call two names the same face over a shared stack of system fillers (#3: the file hash carries the Linear rename)", () => {
    // This case used to be true: an all-filler stack is the framework default behind any face, not evidence of identity.
    const stack = ", SF Pro Display, -apple-system, system-ui, Segoe UI";
    expect(sameFace({ family: "Linear", cssFamily: "Linear" + stack }, { family: "Inter Variable", cssFamily: "Inter Variable" + stack })).toBe(false);
    expect(sameFace({ family: "Camphor", cssFamily: "Camphor, Open Sans, Segoe UI, sans-serif" }, { family: "Söhne", cssFamily: "sohne-var, Helvetica Neue, Arial, sans-serif" })).toBe(false);
  });
  it("does not open a boundary on a half-changed hero alone (that is a takeover, not an era)", () => {
    const flat = { ...brand({ surface: "#121212" }), style: { primary: null, keywords: [], textures: ["flat"] } };
    const glow = { ...brand({ surface: "#060606" }), style: { primary: null, keywords: [], textures: ["gradient", "glow"] } };
    const r = detectEras([{ month: "2020-10", brand: flat, heroHash: "0000000000000000" }, { month: "2021-01", brand: glow, heroHash: "000000000000ffff" }, { month: "2021-04", brand: glow, heroHash: "000000000000ffff" }]);
    expect(r.eras).toHaveLength(1);
  });
});

describe("campaign months", () => {
  it("never opens a boundary on a takeover month and does not use it as the base", () => {
    const b = brand();
    const conf = { ...brand({ primary: "#000000", surface: "#111111", heading: "Geist Mono" }), style: { primary: null, keywords: [], textures: ["pattern"] } };
    const r = detectEras([
      { month: "2022-07", brand: b, headline: "Develop. Preview. Ship.", heroHash: "0000000000000000" },
      { month: "2022-10", brand: conf, headline: "Next.js Conf, October 25", heroHash: "ffffffffffffffff" },
      { month: "2023-01", brand: b, headline: "Develop. Preview. Ship.", heroHash: "000000000000ffff" },
      { month: "2023-04", brand: b, headline: "Develop. Preview. Ship.", heroHash: "000000000000ffff" },
    ]);
    expect(r.eras).toHaveLength(1);
    expect(r.transients.map((t) => t.month)).toEqual(["2022-10"]);
    expect(r.transients[0].reason).toMatch(/campaign/);
  });
});

describe("smoothPrimaries", () => {
  it("lets a campaign month inherit the brand colour its neighbours share", () => {
    const red = brand({ primary: "#FF5A5F" }), grey = brand({ primary: "#484848" });
    const r = detectEras(months(["2018-04", red], ["2018-07", grey], ["2018-10", red], ["2019-01", red]));
    expect(r.eras).toHaveLength(1);
  });
});

// #1: wordOverlap tokenised on [a-z0-9] only, so every non-Latin headline was an empty set and read as identical.
describe("wordOverlap across scripts", () => {
  it("is 1 for identical and 0 for disjoint headlines in Japanese, Arabic, Russian and accented French", () => {
    expect(wordOverlap("オンライン決済を簡単に", "オンライン決済を簡単に")).toBe(1);
    expect(wordOverlap("オンライン決済を簡単に", "世界中の企業が選ぶ金融基盤")).toBe(0);
    expect(wordOverlap("البنية التحتية للمدفوعات عبر الإنترنت", "البنية التحتية للمدفوعات عبر الإنترنت")).toBe(1);
    expect(wordOverlap("البنية التحتية للمدفوعات عبر الإنترنت", "ابدأ تجارتك اليوم بسهولة")).toBe(0);
    expect(wordOverlap("Платёжная инфраструктура для интернета", "Платёжная инфраструктура для интернета")).toBe(1);
    expect(wordOverlap("Платёжная инфраструктура для интернета", "Развивайте бизнес быстрее")).toBe(0);
    expect(wordOverlap("L'infrastructure de paiement pour Internet", "L'infrastructure de paiement pour Internet")).toBe(1);
    expect(wordOverlap("Développez votre activité en ligne", "Créez des expériences mémorables")).toBe(0);
  });
  it("keeps one- and two-character Han, Kana, Hangul and Thai words but still drops short Latin and Cyrillic tokens", () => {
    // #27: differing pairs, so dropping a script from the unspaced set changes the answer. Identical pairs cannot tell.
    expect(wordOverlap("決済", "配送")).toBe(0); // Han, two characters each
    expect(wordOverlap("決済を", "決済に")).toBeCloseTo(1 / 3, 6); // Hiragana を / に; without Kana both sides are {決済}: 1
    expect(wordOverlap("ペイ決済", "カード決済")).toBeCloseTo(1 / 3, 6); // Katakana ペイ; without Kana {決済} vs {カード, 決済}: 1/2
    expect(wordOverlap("온라인 결제", "온라인 송금")).toBeCloseTo(1 / 3, 6); // Hangul 결제 / 송금; without Hangul {온라인} on both: 1
    expect(wordOverlap("จ่ายง่าย", "จ่ายง่าย")).toBe(1);
    // Cyrillic is spaced: the two-letter "Мы" is dropped like a short Latin token, so {для, вас} vs {вас}: 1/2 (kept, 2/3).
    expect(wordOverlap("Мы для вас", "Мы вас")).toBe(0.5);
    expect(wordOverlap("Develop. Preview. Ship.", "Build and ship.")).toBeLessThan(0.5);
    expect(wordOverlap("Go to the app", "Go to a page")).toBe(0);
  });
  it("compares the whole mixed-script headline, not just its Latin fragments", () => {
    expect(wordOverlap("Stripe でオンライン決済", "Stripe で越境EC")).toBeLessThan(0.5);
    expect(wordOverlap("Stripe でオンライン決済", "Stripe でオンライン決済")).toBe(1);
  });
  it("normalises width, case and compatibility forms", () => {
    expect(wordOverlap("Ｓｔｒｉｐｅ でオンライン決済", "stripe でオンライン決済")).toBe(1);
    expect(wordOverlap("CAFÉ Noir", "café noir")).toBe(1);
  });
  it("returns NaN when neither headline has a comparable word, and detectEras treats that as no evidence", () => {
    expect(Number.isNaN(wordOverlap("", ""))).toBe(true);
    expect(Number.isNaN(wordOverlap("a b", "c d"))).toBe(true);
    expect(wordOverlap("a b", "payments")).toBe(0);
    const b = brand();
    const r = detectEras([{ month: "2022-07", brand: b, headline: "Go" }, { month: "2022-10", brand: b, headline: "Do" }, { month: "2023-01", brand: b, headline: "Go" }]);
    expect(r.repositionings).toEqual([]);
    expect(r.transients).toEqual([]);
  });
});

// #3: the fallback-stack rule called any two faces the same when the framework default stack behind them matched.
const TAILWIND = ", ui-sans-serif, system-ui, sans-serif, Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji";
const face = (family: string, o: Partial<Face> = {}): Face => ({ family, key: family.toLowerCase().replace(/[^a-z0-9]+/g, ""), classification: "sans-grotesk", source: "self-hosted", roles: ["heading", "body"], weights: [400], share: 1, ...o });
const withType = (family: string, cssFamily: string, heading?: Face, extra: Partial<BrandSystem> = {}): BrandSystem => {
  const b = brand();
  return { ...b, ...extra, type: { heading: { family, cssFamily }, body: { family, cssFamily }, typography: heading ? { faces: [heading], scale: { heroPx: 48, bodyPx: 16, ratio: 3, distinctSizes: 2 }, rhythm: { headingTracking: "unknown", uppercaseLabels: 0, weightContrast: 0 }, tags: [], unknown: [] } : undefined } };
};

describe("sameFace and the fallback stack", () => {
  it("needs a shared family that is not a generic, an emoji font or a known filler", () => {
    expect(sameFace({ family: "Inter", cssFamily: "Inter" + TAILWIND }, { family: "Geist", cssFamily: "Geist" + TAILWIND })).toBe(false);
    expect(sameFace({ family: "Open Sans", cssFamily: "Open Sans, Helvetica, Arial, sans-serif" }, { family: "Lato", cssFamily: "Lato, Helvetica, Arial, sans-serif" })).toBe(false);
    expect(sameFace({ family: "Inter", cssFamily: "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, Noto Sans, sans-serif" }, { family: "Manrope", cssFamily: "Manrope, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, Noto Sans, sans-serif" })).toBe(false);
  });
  it("accepts a rename when the shared stack carries a distinctive family, with no length floor", () => {
    expect(sameFace({ family: "BrandFace", cssFamily: "BrandFace, Graphik, Arial" }, { family: "BrandFace2024", cssFamily: "BrandFace2024, Graphik, Arial" })).toBe(true);
    expect(sameFace({ family: "BrandFace", cssFamily: "BrandFace, Graphik" }, { family: "BrandFace2024", cssFamily: "BrandFace2024, Graphik" })).toBe(true);
    expect(sameFace({ family: "BrandFace", cssFamily: "BrandFace, Graphik, Arial" }, { family: "Other", cssFamily: "Other, Graphik, Georgia" })).toBe(false);
  });
  it("splits key-equal names when one is a known serif or slab and the other a known sans (#4)", () => {
    expect(sameFace({ family: "Museo" }, { family: "Museo Sans" })).toBe(false);
    expect(sameFace({ family: "Source Sans Pro" }, { family: "Source Serif Pro" })).toBe(false);
    expect(sameFace({ family: "Geist" }, { family: "GeistSans" })).toBe(true);
  });
});

describe("typeDelta: the font file decides before the stack is consulted", () => {
  it("calls Inter and Geist different faces over the identical Tailwind tail", () => {
    const a = withType("Inter", "Inter" + TAILWIND, face("Inter", { fileHash: "1111111111" }));
    const b = withType("Geist", "Geist" + TAILWIND, face("Geist", { fileHash: "2222222222" }));
    expect(pairScore(a, b).components.type).toBe(TYPE_SAME_CLASS);
    const a2 = withType("Inter", "Inter" + TAILWIND), b2 = withType("Geist", "Geist" + TAILWIND);
    expect(pairScore(a2, b2).components.type).toBe(1);
  });
  it("keeps Linear's rename the same face through the file hash with an all-filler stack", () => {
    const stack = ", SF Pro Display, -apple-system, system-ui, Segoe UI, Roboto, Oxygen, Ubuntu, Cantarell, Fira Sans, Droid Sans, Helvetica Neue, sans-serif";
    const a = withType("Linear", "Linear" + stack, face("Linear", { fileHash: "c2bd33e780" }));
    const b = withType("Inter Variable", "Inter Variable" + stack, face("Inter Variable", { key: "inter", fileHash: "c2bd33e780" }));
    expect(pairScore(a, b).components.type).toBe(0);
  });
  it("never consults the stack when both files are known and differ under different keys", () => {
    const a = withType("BrandFace", "BrandFace, Graphik, Arial", face("BrandFace", { fileHash: "aaaaaaaaaa" }));
    const b = withType("Other", "Other, Graphik, Arial", face("Other", { fileHash: "bbbbbbbbbb" }));
    expect(pairScore(a, b).components.type).toBe(TYPE_SAME_CLASS);
    // With file identity unknown on one side the distinctive shared stack may still carry the rename.
    const c = withType("Other", "Other, Graphik, Arial", face("Other"));
    expect(pairScore(a, c).components.type).toBe(0);
  });
});

// #13: a monochrome brand's primary is its ink colour, so a primary swing against it is half the evidence.
describe("pairScore halves the primary component when either side is a monochrome fallback", () => {
  it("reads evidence.primary_confidence defensively", () => {
    const a = brand({ primary: "#000000" });
    const b = brand({ primary: "#635BFF" });
    const full = pairScore(a, b).components.primary;
    expect(full).toBeGreaterThan(0);
    const mono = { ...a, evidence: { primary_confidence: "monochrome" } };
    expect(pairScore(mono, b).components.primary).toBeCloseTo(full / 2, 6);
    expect(pairScore(b, mono).components.primary).toBeCloseTo(full / 2, 6);
    expect(pairScore({ ...a, evidence: { primary_confidence: "token" } }, b).components.primary).toBe(full);
    expect(pairScore({ ...a, evidence: undefined }, b).components.primary).toBe(full);
  });
});


// ---- Audit fixes: #7 #8 #104 #106 #107 ----

const H = { zero: "0000000000000000", full: "ffffffffffffffff", bits24: "0000000000ffffff", bits40: "000000ffffffffff" };

describe("#7/#8 boundaries record which rule opened them and the margin to its cutoff", () => {
  const same = brand();
  it("tags a hero-only boundary as hero with its margin to heroOnly, and a token boundary as total with its margin to boundary", () => {
    const r = detectEras([{ month: "2026-01", brand: same, heroHash: H.zero }, { month: "2026-04", brand: same, heroHash: H.zero }, { month: "2026-07", brand: same, heroHash: H.full }, { month: "2026-10", brand: same, heroHash: H.full }]);
    expect(r.eras[1].openedBy).toBe("hero");
    expect(r.eras[1].margin).toBeCloseTo(1 - THRESHOLDS.heroOnly, 4);
    expect(r.eras[1].openingComponents?.hero).toBe(1);
    const neu = brand({ primary: "#635BFF", heading: "Söhne", cta: "#635BFF" });
    const t = detectEras(months(["2020-01", same], ["2020-04", same], ["2020-07", neu], ["2020-10", neu]));
    expect(t.eras[1].openedBy).toBe("total");
    expect(t.eras[1].margin).toBeCloseTo(t.eras[1].openingScore - THRESHOLDS.boundary, 4);
    expect(t.eras[0].openedBy).toBeUndefined();
  });
  it("asks the pictures about smaller changes than it accepts on measurements alone", () => {
    expect(THRESHOLDS.ask).toBeLessThan(THRESHOLDS.boundary);
    expect(THRESHOLDS.REFRESH_STANDS_MIN).toBeGreaterThan(THRESHOLDS.boundary);
  });
  it("threads weights through detection without changing the defaults", () => {
    const a = brand(), b = brand({ heading: "Söhne" });
    const def = detectEras(months(["2020-01", a], ["2020-04", a], ["2020-07", b], ["2020-10", b]));
    expect(def.series[1].score).toBeCloseTo(WEIGHTS.type, 3);
    const typeOnly = { ...WEIGHTS, type: 1, primary: 0, surface: 0, text: 0, cta: 0, accent: 0, shape: 0, hero: 0, logo: 0, texture: 0 };
    const w = detectEras(months(["2020-01", a], ["2020-04", a], ["2020-07", b], ["2020-10", b]), THRESHOLDS, typeOnly);
    expect(w.series[1].score).toBe(1);
    expect(w.eras[1].openingScore).toBe(1);
  });
});

describe("#8 logo-plus-colour rule: a wordmark-led rebrand has a path that does not need the hero hash", () => {
  const blue = brand({ primary: "#1D4ED8" }), red = brand({ primary: "#DC2626" });
  it("opens a boundary on logo 1 and primary >= 0.5 even when the total stays under boundary, subject to sustain", () => {
    const probe = pairScore(blue, red, undefined, true);
    expect(probe.components.primary).toBeGreaterThanOrEqual(0.5);
    expect(probe.total).toBeLessThan(THRESHOLDS.boundary);
    const r = detectEras([{ month: "2021-01", brand: blue, logoHash: "aaaa" }, { month: "2021-04", brand: blue, logoHash: "aaaa" }, { month: "2021-07", brand: red, logoHash: "bbbb" }, { month: "2021-10", brand: red, logoHash: "bbbb" }]);
    expect(r.eras.map((e) => e.start)).toEqual(["2021-01", "2021-07"]);
    expect(r.eras[1].openedBy).toBe("logo_colour");
    expect(r.eras[1].changeType).toBe("rebrand");
    expect(r.eras[1].margin).toBeCloseTo(r.eras[1].openingComponents!.primary - THRESHOLDS.logoColourPrimary, 4);
    const blip = detectEras([{ month: "2021-01", brand: blue, logoHash: "aaaa" }, { month: "2021-04", brand: red, logoHash: "bbbb" }, { month: "2021-07", brand: blue, logoHash: "aaaa" }, { month: "2021-10", brand: blue, logoHash: "aaaa" }]);
    expect(blip.eras).toHaveLength(1);
    expect(blip.transients.map((t) => t.month)).toEqual(["2021-04"]);
  });
  it("does not open on a colour move alone or a logo flip alone", () => {
    expect(detectEras([{ month: "2021-01", brand: blue }, { month: "2021-04", brand: blue }, { month: "2021-07", brand: red }, { month: "2021-10", brand: red }]).eras).toHaveLength(1);
    expect(detectEras([{ month: "2021-01", brand: blue, logoHash: "aaaa" }, { month: "2021-04", brand: blue, logoHash: "aaaa" }, { month: "2021-07", brand: blue, logoHash: "bbbb" }, { month: "2021-10", brand: blue, logoHash: "bbbb" }]).eras).toHaveLength(1);
  });
});

describe("#7 outlierHero advances the base when the tokens are quiet (a new photo is not a takeover)", () => {
  const same = brand();
  it("a photo-led page whose hero drifts every quarter on identical tokens never opens a boundary", () => {
    // Against a frozen base month 3 sits 40 bits (1.0) from month 1 and would open a hero boundary; against month 2 it is 16 bits.
    const r = detectEras([{ month: "2016-01", brand: same, heroHash: H.zero }, { month: "2016-04", brand: same, heroHash: H.bits24 }, { month: "2016-07", brand: same, heroHash: H.bits40 }, { month: "2016-10", brand: same, heroHash: H.bits40 }]);
    expect(r.eras).toHaveLength(1);
  });
  it("keeps the base frozen when the far-off hero came with moved tokens (a takeover month)", () => {
    const takeover = { ...brand({ accent: "#FF5B4F" }), style: { primary: null, keywords: [], textures: ["pattern", "glow"] } };
    const r = detectEras([{ month: "2016-01", brand: same, heroHash: H.zero }, { month: "2016-04", brand: takeover, heroHash: H.bits24 }, { month: "2016-07", brand: same, heroHash: H.bits40 }, { month: "2016-10", brand: same, heroHash: H.bits40 }]);
    expect(r.eras.map((e) => e.start)).toEqual(["2016-01", "2016-07"]);
    expect(r.eras[1].openedBy).toBe("hero");
  });
});

describe("#107 logo identity by tier", () => {
  const b = brand(), neu = brand({ primary: "#635BFF", heading: "Söhne", cta: "#635BFF" });
  const logo = (tier: "markup" | "bytes" | "favicon", hash: string, source?: string) => ({ tier, hash, source });
  const comp = (a: MonthBrand["logo"], c: MonthBrand["logo"]) => detectEras([{ month: "2021-01", brand: b, logo: a }, { month: "2021-04", brand: b, logo: c }]).series[0].components.logo;
  it("counts a change only when both months share a tier and differ there", () => {
    expect(comp(logo("markup", "a"), logo("markup", "b"))).toBe(1);
    expect(comp(logo("markup", "a"), logo("markup", "a"))).toBe(0);
    expect(comp(logo("markup", "a"), logo("bytes", "b"))).toBe(0);
    expect(comp(logo("markup", "a"), undefined)).toBe(0);
    expect(comp(logo("favicon", "a"), logo("favicon", "b"))).toBe(0);
  });
  it("in the bytes tier a new encoding under the same normalised source is not a change", () => {
    expect(comp(logo("bytes", "a", "https://cdn.x/logo.png?w=200"), logo("bytes", "b", "https://cdn.x/logo.png?w=400&q=80"))).toBe(0);
    expect(comp(logo("bytes", "a", "https://cdn.x/logo.png"), logo("bytes", "b", "https://cdn.x/logo-2021.png"))).toBe(1);
    expect(comp(logo("bytes", "a"), logo("bytes", "b"))).toBe(0);
  });
  it("still reads the legacy logoHash field", () => {
    expect(detectEras([{ month: "2021-01", brand: b, logoHash: "a" }, { month: "2021-04", brand: b, logoHash: "b" }]).series[0].components.logo).toBe(1);
  });
  it("drops the logo from the opening score when it does not persist one snapshot later, and a change that only opened through that logo is a transient", () => {
    const thin = brand({ heading: "Söhne" });
    const t = detectEras([{ month: "2021-01", brand: b, logoHash: "aaaa" }, { month: "2021-04", brand: b, logoHash: "aaaa" }, { month: "2021-07", brand: thin, logoHash: "bbbb" }, { month: "2021-10", brand: thin, logoHash: "aaaa" }]);
    expect(t.eras).toHaveLength(1);
    expect(t.transients[0]).toMatchObject({ month: "2021-07" });
    expect(t.transients[0].reason).toMatch(/logo change not seen again/);
    const r = detectEras([{ month: "2021-01", brand: b, logoHash: "aaaa" }, { month: "2021-04", brand: b, logoHash: "aaaa" }, { month: "2021-07", brand: neu, logoHash: "bbbb" }, { month: "2021-10", brand: neu, logoHash: "aaaa" }]);
    expect(r.eras).toHaveLength(2);
    expect(r.eras[1].openingComponents?.logo).toBe(0);
    expect(r.eras[1].changes.map((c) => c.component)).not.toContain("logo");
    const kept = detectEras([{ month: "2021-01", brand: b, logoHash: "aaaa" }, { month: "2021-04", brand: b, logoHash: "aaaa" }, { month: "2021-07", brand: neu, logoHash: "bbbb" }, { month: "2021-10", brand: neu, logoHash: "bbbb" }]);
    expect(kept.eras[1].openingComponents?.logo).toBe(1);
  });
});

describe("#107 logoHash hashes SVG geometry, not markup", () => {
  it("rounds numbers to two decimals, ignores viewBox, ids, href, fill and data-* and reads points, rect and circle", () => {
    const a = Buffer.from('<svg viewBox="0 0 283 64"><path id="p1" fill="#000" d="M1.004 1 L2 2.001"/><rect x="0" y="0" width="10" height="10" fill="#f00" data-k="1"/><circle cx="5" cy="5" r="2"/><polygon points="0,0 10,0 5,10"/></svg>');
    const b = Buffer.from('<svg viewBox="0 0 566 128" xmlns:xlink="x"><path id="zz" fill="currentColor" d="M1 1 L2 2"/><rect x="0.001" y="0" width="10" height="10" fill="#0f0" id="r"/><circle cx="5" cy="5" r="2" data-x="2"/><polygon points="0,0 10,0 5,10"/><use href="#zz"/></svg>');
    const c = Buffer.from('<svg viewBox="0 0 283 64"><path d="M1 1 L2 2"/><rect x="0" y="0" width="10" height="10"/><circle cx="5" cy="5" r="3"/><polygon points="0,0 10,0 5,10"/></svg>');
    expect(logoHash(a, "svg")).toBe(logoHash(b, "svg"));
    expect(logoHash(a, "svg")).not.toBe(logoHash(c, "svg"));
  });
  it("normalises a logo source: Wayback prefix, optimiser params and content hashes go", () => {
    expect(normaliseLogoSource("https://web.archive.org/web/20240615000314im_/https://cdn.acme.com/img/logo.png?w=200&q=80&dpl=abc&format=webp")).toBe("https://cdn.acme.com/img/logo.png");
    expect(normaliseLogoSource("/web/20240615000314/https://cdn.acme.com/img/logo.a1b2c3d4e5.svg?v=3")).toBe("https://cdn.acme.com/img/logo.svg");
    expect(normaliseLogoSource("https://cdn.acme.com/_next/static/media/logo.5f3a9c2b.png?dpr=2&s=1")).toBe("https://cdn.acme.com/_next/static/media/logo.png");
    expect(normaliseLogoSource("https://cdn.acme.com/logo.png?utm=1")).toBe("https://cdn.acme.com/logo.png?utm=1");
  });
  it("reads tier and source defensively from the extract record, never a favicon as the logo", () => {
    expect(readLogoMeta({ file: "2024-06.logo.svg", format: "svg" })).toEqual({ tier: "markup", source: undefined });
    expect(readLogoMeta({ file: "x.png", format: "png", tier: "bytes", source: "https://a/logo.png?w=1" } as never)).toEqual({ tier: "bytes", source: "https://a/logo.png" });
    expect(readLogoMeta({ file: "x.ico", format: "ico", tier: "favicon" } as never)).toEqual({ tier: "favicon", source: undefined });
    expect(readLogoMeta(undefined)).toBeUndefined();
    expect(relabelLogoChips([{ component: "logo", before: "2021-01.logo.svg", after: "2021-07.logo.png", contribution: 0.08 }], new Map([["2021-01.logo.svg", "https://a/img/mark.svg"], ["2021-07.logo.png", "https://a/img/mark-2021.png?w=2"]]))).toEqual([{ component: "logo", before: "mark.svg", after: "mark-2021.png", contribution: 0.08 }]);
  });
});

describe("#106 headlines: a series whose h1 is never a headline turns the copy markers off", () => {
  const b = brand();
  it("marks headlines unavailable when consecutive pairs keep changing or most are empty, and emits no markers", () => {
    const news = ["Mayor resigns after vote", "Storm closes three bridges", "Markets fall on rate fears", "Local team wins the cup", "New rail line opens early", "Election date announced"];
    const r = detectEras(news.map((headline, i) => ({ month: `202${Math.floor(i / 4)}-${String((i % 4) * 3 + 1).padStart(2, "0")}`, brand: b, headline })));
    expect(r.headlines.status).toBe("unavailable");
    expect(r.headlines.signal).toBeGreaterThan(0.5);
    expect(r.repositionings).toEqual([]);
    expect(r.transients).toEqual([]);
    const empty = detectEras([{ month: "2020-01", brand: b, headline: "" }, { month: "2020-04", brand: b }, { month: "2020-07", brand: b }, { month: "2020-10", brand: b, headline: "Welcome home" }, { month: "2021-01", brand: b, headline: "Belong anywhere" }]);
    expect(empty.headlines.status).toBe("unavailable");
    expect(empty.repositionings).toEqual([]);
  });
  it("keeps the markers on a stable marketing series and on short series", () => {
    const stable = ["Payments for the internet", "Payments for the internet", "Payments for the internet", "Payments for the internet", "Financial infrastructure to grow revenue", "Financial infrastructure to grow revenue"];
    const r = detectEras(stable.map((headline, i) => ({ month: `202${Math.floor(i / 4)}-${String((i % 4) * 3 + 1).padStart(2, "0")}`, brand: b, headline })));
    expect(r.headlines.status).toBe("ok");
    expect(r.repositionings).toHaveLength(1);
  });
});

describe("#104 confirmation fails closed", () => {
  const sys = brand(), neu = brand({ primary: "#635BFF", heading: "Söhne", cta: "#635BFF" }), other = brand({ primary: "#DC2626", heading: "Georgia", surface: "#111111", text: "#EEEEEE" });
  const comps = (o: Partial<Record<"type" | "primary" | "surface" | "text" | "cta" | "accent" | "shape" | "hero" | "logo" | "texture", number>> = {}) => ({ type: 0, primary: 0, surface: 0, text: 0, cta: 0, accent: 0, shape: 0, hero: 0, logo: 0, texture: 0, ...o });
  const era = (id: number, start: string, end: string, o: Partial<ErasFile["eras"][number]> = {}): ErasFile["eras"][number] => ({ id, start, end, months: [start, end].filter((m, i, a) => a.indexOf(m) === i), representative: sys, openingScore: 0.4, changes: [], changeType: "rebrand", openedBy: "total", openingComponents: comps({ type: 1 }), ...o });
  const verdict = (v: "same" | "refreshed" | "rebranded" | "different_site" | "broken_capture", confidence: "high" | "medium" | "low" = "high") => ({ verdict: v, changes: ["x"], confidence, imagery: "none" as const, note: "n" });
  const series = [{ month: "2020-01", brand: sys }, { month: "2020-04", brand: sys }, { month: "2020-07", brand: neu }, { month: "2020-10", brand: neu }, { month: "2021-01", brand: neu }];
  it("demotes a hero-opened boundary without a verdict to minor with the unconfirmed note, whatever its score", () => {
    const { eras, minor } = settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { openedBy: "hero", openingScore: 0.28, openingComponents: comps({ hero: 1 }), changeType: "redesign", confirmation: { status: "failed", reason: "other: boom" } })], { series });
    expect(eras).toHaveLength(1);
    expect(eras[0]).toMatchObject({ id: 1, start: "2020-01", end: "2021-01" });
    expect(minor).toHaveLength(1);
    expect(minor[0]).toMatchObject({ month: "2020-07", note: "unconfirmed: hero moved, tokens quiet", openedBy: "hero" });
  });
  it("keeps a hero-opened boundary on rebranded or different_site, never on refreshed at any score when no redesigned layout is reported", () => {
    const hero = (v?: ReturnType<typeof verdict>) => settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { openedBy: "hero", openingScore: 0.55, openingComponents: comps({ hero: 1, surface: 0.6 }), changeType: "redesign", verdict: v, confirmation: v ? { status: "ok" } : { status: "skipped", reason: "--no-confirm" } })], { series });
    expect(hero(verdict("refreshed")).eras).toHaveLength(1);
    expect(hero(verdict("same")).eras).toHaveLength(1);
    expect(hero(verdict("rebranded")).eras).toHaveLength(2);
    expect(hero(verdict("rebranded")).eras[1].confidence).toBe("high");
    expect(hero(verdict("different_site")).eras).toHaveLength(2);
  });
  it("keeps an unconfirmed token boundary with its token changeType at low confidence", () => {
    const { eras } = settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { confirmation: { status: "skipped", reason: "--no-confirm" } })], { series });
    expect(eras).toHaveLength(2);
    expect(eras[1]).toMatchObject({ changeType: "rebrand", confidence: "low" });
  });
  it("the pictures decide: same never opens an era, refreshed needs a clear measured change unless the layout was redesigned", () => {
    const at = (score: number, v: ReturnType<typeof verdict>) => settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { openingScore: score, verdict: v, confirmation: { status: "ok" } })], { series });
    expect(at(0.44, verdict("same")).eras).toHaveLength(1);
    expect(at(0.9, verdict("same")).eras).toHaveLength(1);
    expect(at(0.39, verdict("refreshed")).eras).toHaveLength(1);
    expect(at(0.6, { ...verdict("refreshed"), layout: "same" } as ReturnType<typeof verdict>).eras).toHaveLength(1);
    expect(at(0.25, { ...verdict("refreshed"), layout: "redesigned", confidence: "medium" } as ReturnType<typeof verdict>).eras).toHaveLength(2);
    expect(at(0.25, { ...verdict("refreshed"), layout: "redesigned", confidence: "low" } as ReturnType<typeof verdict>).eras).toHaveLength(1);
    expect(at(0.25, verdict("rebranded")).eras).toHaveLength(2);
    expect(at(0.44, verdict("refreshed")).eras[1].confidence).toBe("low");
    expect(at(0.46, verdict("refreshed", "high")).eras[1].confidence).toBe("high");
    expect(at(0.46, verdict("refreshed", "medium")).eras[1].confidence).toBe("medium");
    expect(at(0.46, verdict("rebranded", "medium")).eras[1].confidence).toBe("medium");
  });
  it("accepts ownership_change only when the era is not provisional and the next snapshot is also far from the month before", () => {
    const ds = verdict("different_site");
    const own = [{ month: "2020-01", brand: sys }, { month: "2020-04", brand: sys }, { month: "2020-07", brand: other }, { month: "2020-10", brand: other }];
    const ok = settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2020-10", { verdict: ds, confirmation: { status: "ok" } })], { series: own });
    expect(ok.eras[1]).toMatchObject({ changeType: "ownership_change", ownerChange: true, confidence: "low" });
    expect(ok.eras[1].suspectCapture).toBeUndefined();
    const agreed = settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2020-10", { verdict: ds, confirmation: { status: "ok" } })], { series: own, identity: { previousOwner: true, previousOwnerUntil: "2020-04" } });
    expect(agreed.eras[1].confidence).toBe("medium");
    const provisional = settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2020-07", { months: ["2020-07"], provisional: true, verdict: ds, confirmation: { status: "ok" } })], { series: own.slice(0, 3) });
    expect(provisional.eras[1]).toMatchObject({ changeType: "rebrand", suspectCapture: true, verdict: ds });
    expect(provisional.eras[1].ownerChange).toBeUndefined();
    const junk = [{ month: "2020-01", brand: sys }, { month: "2020-04", brand: sys }, { month: "2020-07", brand: other }, { month: "2020-10", brand: sys }];
    const reverted = settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2020-10", { verdict: ds, confirmation: { status: "ok" } })], { series: junk });
    expect(reverted.eras[1]).toMatchObject({ changeType: "rebrand", suspectCapture: true });
  });
  it("lets identity agree with the detected owner change nearest at or before its handover month, even when it dates it late", () => {
    const ds = verdict("different_site"), third = brand({ primary: "#16A34A", heading: "Courier", surface: "#FAFAFA", text: "#222222" });
    const own = [{ month: "2020-01", brand: sys }, { month: "2020-04", brand: other }, { month: "2020-07", brand: other }, { month: "2021-01", brand: third }, { month: "2021-04", brand: third }];
    const eras3 = () => [era(1, "2020-01", "2020-01", { months: ["2020-01"] }), era(2, "2020-04", "2020-07", { verdict: ds, confirmation: { status: "ok" } }), era(3, "2021-01", "2021-04", { verdict: ds, confirmation: { status: "ok" } })];
    const late = settleBoundaries(eras3(), { series: own, identity: { previousOwner: true, previousOwnerUntil: "2022-07" } });
    expect(late.eras.map((e) => e.confidence)).toEqual([undefined, "low", "medium"]);
    const between = settleBoundaries(eras3(), { series: own, identity: { previousOwner: true, previousOwnerUntil: "2020-10" } });
    expect(between.eras.map((e) => e.confidence)).toEqual([undefined, "medium", "medium"]);
    const none = settleBoundaries(eras3(), { series: own, identity: { previousOwner: false, previousOwnerUntil: null } });
    expect(none.eras.slice(1).map((e) => e.confidence)).toEqual(["low", "low"]);
  });
  it("judges a one-month different_site era by the snapshot after it: a new owner's quick rebrand persists, a return to the old site does not", () => {
    const ds = verdict("different_site"), third = brand({ primary: "#16A34A", heading: "Courier", surface: "#FAFAFA", text: "#222222" });
    const eras3 = () => [era(1, "2020-01", "2020-04"), era(2, "2020-07", "2020-07", { months: ["2020-07"], verdict: ds, confirmation: { status: "ok" } }), era(3, "2020-10", "2021-01", { verdict: verdict("rebranded"), confirmation: { status: "ok" } })];
    const quick = settleBoundaries(eras3(), { series: [{ month: "2020-01", brand: sys }, { month: "2020-04", brand: sys }, { month: "2020-07", brand: other }, { month: "2020-10", brand: third }, { month: "2021-01", brand: third }] });
    expect(quick.eras[1]).toMatchObject({ start: "2020-07", changeType: "ownership_change", ownerChange: true });
    expect(quick.eras[1].suspectCapture).toBeUndefined();
    const back = settleBoundaries(eras3(), { series: [{ month: "2020-01", brand: sys }, { month: "2020-04", brand: sys }, { month: "2020-07", brand: other }, { month: "2020-10", brand: sys }, { month: "2021-01", brand: third }] });
    expect(back.eras[1]).toMatchObject({ suspectCapture: true });
    expect(back.eras[1].ownerChange).toBeUndefined();
  });
  it("treats broken_capture as no era change and flags the month", () => {
    const { eras, minor } = settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { verdict: verdict("broken_capture"), confirmation: { status: "ok" } })], { series });
    expect(eras).toHaveLength(1);
    expect(minor[0]).toMatchObject({ month: "2020-07", suspectCapture: true });
    expect(minor[0].note).toMatch(/broken_capture/);
  });
  it("relabels a rebrand whose identity rests on the logo alone unless vision says rebranded", () => {
    const logoOnly = { openingScore: 0.32, openingComponents: comps({ logo: 1, surface: 0.6, text: 0.6 }), changeType: "rebrand" as const };
    expect(settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { ...logoOnly, verdict: { ...verdict("refreshed"), layout: "redesigned" } as ReturnType<typeof verdict>, confirmation: { status: "ok" } })], { series }).eras[1].changeType).toBe("redesign");
    expect(settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { ...logoOnly, openingComponents: comps({ logo: 1, accent: 1 }), confirmation: { status: "skipped" } })], { series }).eras[1].changeType).toBe("refresh");
    expect(settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { ...logoOnly, verdict: verdict("rebranded"), confirmation: { status: "ok" } })], { series }).eras[1].changeType).toBe("rebrand");
    expect(settleBoundaries([era(1, "2020-01", "2020-04"), era(2, "2020-07", "2021-01", { openingComponents: comps({ logo: 1, primary: 0.6 }), confirmation: { status: "skipped" } })], { series }).eras[1].changeType).toBe("rebrand");
  });
  it("classifies API errors so the run can abort on auth and quota and retry the rest", () => {
    expect(classifyApiError(Object.assign(new Error("401 authentication_error"), { status: 401 })).kind).toBe("auth");
    expect(classifyApiError(Object.assign(new Error("forbidden"), { status: 403 })).kind).toBe("auth");
    expect(classifyApiError(Object.assign(new Error("Your credit balance is too low to access the Anthropic API"), { status: 400 })).kind).toBe("quota");
    expect(classifyApiError(Object.assign(new Error("rate limited"), { status: 429 })).kind).toBe("transient");
    expect(classifyApiError(Object.assign(new Error("overloaded"), { status: 529 })).kind).toBe("transient");
    expect(classifyApiError(Object.assign(new Error("server"), { status: 503 })).kind).toBe("transient");
    expect(classifyApiError(new Error("ENOENT: no such file hero.png")).kind).toBe("other");
  });
  it("retries transient failures and parses the broken_capture verdict", async () => {
    let calls = 0;
    const ok = { parsed_output: { verdict: "broken_capture", changes: ["blank page"], confidence: "high", imagery: "none", note: "after is an error page" }, stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } };
    const client = { messages: { parse: async () => { calls++; if (calls < 3) throw Object.assign(new Error("overloaded"), { status: 529 }); return ok; } } } as never;
    const r = await confirmBoundary({ beforePng: Buffer.alloc(1), afterPng: Buffer.alloc(1), chips: [], beforeMonth: "2020-04", afterMonth: "2020-07", client, retries: 2, retryDelayMs: 0 });
    expect(calls).toBe(3);
    expect(r.verdict.verdict).toBe("broken_capture");
    let authCalls = 0;
    const authClient = { messages: { parse: async () => { authCalls++; throw Object.assign(new Error("invalid x-api-key"), { status: 401 }); } } } as never;
    await expect(confirmBoundary({ beforePng: Buffer.alloc(1), afterPng: Buffer.alloc(1), chips: [], beforeMonth: "a", afterMonth: "b", client: authClient, retries: 2, retryDelayMs: 0 })).rejects.toThrow();
    expect(authCalls).toBe(1);
  });
});

describe("weak primaries are smoothed and dampened", async () => {
  const { smoothPrimaries } = await import("../src/detect/eras.js");
  const { pairScore } = await import("../src/detect/score.js");
  const mk = (month: string, primary: string, confidence?: string) => ({
    month, brand: {
      colors: { primary, accent: primary, surface: "#FFFFFF", text: "#111111", palette: [] },
      type: { heading: { family: "Inter" }, body: { family: "Inter" } }, shape: { radius: "small" as const }, elevation: { shadowDepth: 0 as const, shadowLevels: 0 },
      style: { primary: null, keywords: [], textures: [] }, evidence: confidence ? { primary_confidence: confidence } : undefined,
    },
  });
  it("lets a weak primary between two agreeing months inherit theirs", () => {
    const out = smoothPrimaries([mk("2024-01", "#0070F3", "share"), mk("2024-04", "#00DFD8", "weak"), mk("2024-07", "#0070F3", "share")] as never);
    expect(out[1].brand.colors.primary).toBe("#0070F3");
    expect(out[1].brand.evidence?.primary_smoothed).toContain("weak");
  });
  it("leaves a confident primary alone even when the neighbours agree", () => {
    const out = smoothPrimaries([mk("2024-01", "#0070F3", "share"), mk("2024-04", "#00DFD8", "token"), mk("2024-07", "#0070F3", "share")] as never);
    expect(out[1].brand.colors.primary).toBe("#00DFD8");
  });
  it("halves the primary component only for a monochrome fallback; weak primaries are smoothed instead", () => {
    const strong = pairScore(mk("a", "#0070F3", "share").brand as never, mk("b", "#E00B41", "share").brand as never).components.primary;
    const weak = pairScore(mk("a", "#0070F3", "share").brand as never, mk("b", "#E00B41", "weak").brand as never).components.primary;
    const mono = pairScore(mk("a", "#0070F3", "share").brand as never, mk("b", "#222222", "monochrome").brand as never).components.primary;
    const monoFull = pairScore(mk("a", "#0070F3", "share").brand as never, mk("b", "#222222", "share").brand as never).components.primary;
    expect(weak).toBeCloseTo(strong, 5);
    expect(mono).toBeCloseTo(monoFull / 2, 5);
  });
});

// ---- Review fixes: #12 #20 #21 #22 #26 ----

type V = ErasFile["eras"][number]["verdict"] & {};
const verdictOf = (verdict: V["verdict"], o: Partial<V> = {}): V => ({ verdict, layout: "same", changes: ["x"], confidence: "high", imagery: "none", note: "n", ...o });
const zeroComps = (o: Partial<Record<"type" | "primary" | "surface" | "text" | "cta" | "accent" | "shape" | "hero" | "logo" | "texture", number>> = {}) => ({ type: 0, primary: 0, surface: 0, text: 0, cta: 0, accent: 0, shape: 0, hero: 0, logo: 0, texture: 0, ...o });
const eraOf = (id: number, start: string, end: string, o: Partial<ErasFile["eras"][number]> = {}): ErasFile["eras"][number] => ({ id, start, end, months: [start, end].filter((m, i, a) => a.indexOf(m) === i), representative: brand(), openingScore: 0.4, changes: [], changeType: "rebrand", openedBy: "total", openingComponents: zeroComps({ type: 1 }), ...o });
const twoEras = (o: Partial<ErasFile["eras"][number]>) => [eraOf(1, "2020-01", "2020-04"), eraOf(2, "2020-07", "2021-01", { confirmation: { status: "ok" }, ...o })];
const flatSeries = [{ month: "2020-01", brand: brand() }, { month: "2020-04", brand: brand() }, { month: "2020-07", brand: brand() }, { month: "2021-01", brand: brand() }];

describe("#12 broken_capture flags the side the verdict names", () => {
  it("flags the previous era's last month for broken_side before, the era's first month for after or a missing side", () => {
    const before = settleBoundaries(twoEras({ verdict: verdictOf("broken_capture", { broken_side: "before" }) }), { series: flatSeries });
    expect(before.eras).toHaveLength(1);
    expect(before.minor[0]).toMatchObject({ month: "2020-04", suspectCapture: true, boundary: "2020-07" });
    expect(before.broken).toEqual([{ month: "2020-04", side: "before", boundary: "2020-07", note: "n", suspectCapture: true }]);
    const after = settleBoundaries(twoEras({ verdict: verdictOf("broken_capture", { broken_side: "after" }) }), { series: flatSeries });
    expect(after.minor[0]).toMatchObject({ month: "2020-07", suspectCapture: true });
    expect(after.broken[0]).toMatchObject({ month: "2020-07", side: "after" });
    const cached = settleBoundaries(twoEras({ verdict: verdictOf("broken_capture") }), { series: flatSeries });
    expect(cached.broken[0]).toMatchObject({ month: "2020-07", side: "after" });
  });
  it("parses broken_side, still parses a verdict cached without it, and reads a missing side as after", () => {
    const base = { verdict: "broken_capture", layout: "same", changes: ["blank"], confidence: "high", imagery: "none", note: "before is a skeleton" };
    expect(VerdictSchema.safeParse({ ...base, broken_side: "before" }).success).toBe(true);
    expect(VerdictSchema.safeParse(base).success).toBe(true);
    expect(VerdictSchema.safeParse({ ...base, broken_side: "both" }).success).toBe(false);
    expect(brokenSide({ broken_side: "before" })).toBe("before");
    expect(brokenSide({})).toBe("after");
  });
});

describe("#20 a hero-opened boundary stands on a redesigned layout only at medium or high confidence", () => {
  const hero = (layout: V["layout"], confidence: V["confidence"]) => settleBoundaries(twoEras({ openedBy: "hero", openingScore: 0.2, openingComponents: zeroComps({ hero: 1 }), changeType: "redesign", verdict: verdictOf("refreshed", { layout, confidence }) }), { series: flatSeries });
  it("keeps it on redesigned at high or medium, demotes it on low and on any other layout", () => {
    expect(hero("redesigned", "high").eras).toHaveLength(2);
    expect(hero("redesigned", "medium").eras).toHaveLength(2);
    const low = hero("redesigned", "low");
    expect(low.eras).toHaveLength(1);
    expect(low.minor[0].note).toMatch(/^refreshed, layout redesigned, low confidence/);
    expect(hero("reflowed", "high").eras).toHaveLength(1);
    expect(hero("same", "high").eras).toHaveLength(1);
  });
});

describe("#21 a broken capture is taken out of the series and detection runs again", () => {
  const old = brand(), neu = brand({ primary: "#635BFF", heading: "Söhne", cta: "#635BFF" });
  // A partial render: the new header loaded, the content did not, so ink stands in for the brand colours.
  const broken = brand({ heading: "Söhne", primary: "#222222", cta: "#222222" });
  const judgeBy = (pick: (before: string, after: string) => V) => {
    const asked: string[] = [];
    const judge = async (eras: ErasFile["eras"], round: number) => {
      for (let i = 1; i < eras.length; i++) { asked.push(`${round}:${eras[i - 1].end}>${eras[i].start}`); eras[i].verdict = pick(eras[i - 1].end, eras[i].start); eras[i].confirmation = { status: "ok" }; }
    };
    return { asked, judge };
  };
  it("yields one boundary at the first good month of the new design, with between covering the gap", async () => {
    const series = months(["2020-01", old], ["2020-04", old], ["2020-07", broken], ["2020-10", neu], ["2021-01", neu], ["2021-04", neu]);
    // In place, the broken month opens the boundary and becomes the base, and the redesign after it scores under the
    // boundary against it: merging the broken boundary away would leave one era from 2020-01 to 2021-04.
    expect(detectEras(series).eras.map((e) => e.start)).toEqual(["2020-01", "2020-07"]);
    const { judge, asked } = judgeBy((_, after) => (after === "2020-07" ? verdictOf("broken_capture", { broken_side: "after", note: "after is an error page" }) : verdictOf("rebranded")));
    const r = await detectWithoutBroken(series, judge);
    expect(r.settled.eras.map((e) => [e.start, e.end])).toEqual([["2020-01", "2020-04"], ["2020-10", "2021-04"]]);
    expect(r.settled.eras[1].between).toEqual(["2020-05", "2020-10"]);
    expect(r.settled.eras[1].verdict?.verdict).toBe("rebranded");
    expect(r.brokenMonths).toEqual([{ month: "2020-07", side: "after", boundary: "2020-07", note: "after is an error page", suspectCapture: true }]);
    expect(r.series.map((m) => m.month)).not.toContain("2020-07");
    expect(r.settled.minor).toEqual([]);
    expect(r.rounds).toBe(2);
    expect(asked).toEqual(["0:2020-04>2020-07", "1:2020-04>2020-10"]);
  });
  it("takes out the before month when the earlier screenshot is the broken one", async () => {
    const series = months(["2020-01", old], ["2020-04", old], ["2020-07", old], ["2020-10", neu], ["2021-01", neu]);
    const { judge, asked } = judgeBy((before) => (before === "2020-07" ? verdictOf("broken_capture", { broken_side: "before" }) : verdictOf("rebranded")));
    const r = await detectWithoutBroken(series, judge);
    expect(r.settled.eras.map((e) => [e.start, e.end])).toEqual([["2020-01", "2020-04"], ["2020-10", "2021-01"]]);
    expect(r.settled.eras[1].between).toEqual(["2020-05", "2020-10"]);
    expect(r.brokenMonths).toMatchObject([{ month: "2020-07", side: "before", boundary: "2020-10" }]);
    expect(asked).toEqual(["0:2020-07>2020-10", "1:2020-04>2020-10"]);
  });
  it(`stops after ${BROKEN_RERUNS} re-runs and keeps the last broken boundary as a suspect minor marker; never leaves fewer than two months`, async () => {
    const series = months(["2020-01", old], ["2020-04", old], ["2020-07", neu], ["2020-10", neu], ["2021-01", neu], ["2021-04", neu]);
    const { judge } = judgeBy(() => verdictOf("broken_capture"));
    const r = await detectWithoutBroken(series, judge);
    expect(r.rounds).toBe(BROKEN_RERUNS + 1);
    expect(r.brokenMonths.map((b) => b.month)).toEqual(["2020-07", "2020-10"]);
    expect(r.settled.eras).toHaveLength(1);
    expect(r.settled.minor).toMatchObject([{ month: "2021-01", suspectCapture: true, boundary: "2021-01" }]);
    const two = await detectWithoutBroken(months(["2020-01", old], ["2020-04", neu]), judgeBy(() => verdictOf("broken_capture")).judge);
    expect(two.brokenMonths).toEqual([]);
    expect(two.settled.minor).toMatchObject([{ month: "2020-04", suspectCapture: true }]);
  });
});

describe("#22 a far-off hero on quiet tokens becomes the base only when the next snapshot keeps it", () => {
  const same = brand();
  /** 27 bits from zero (0.84: past outlierHero, under heroOnly) and 51 bits from H.bits24. */
  const far = "0007ffffff000000";
  it("a one-off far hero stays off the base, so the next month is not read as a hero change against it", () => {
    const r = detectEras([{ month: "2013-01", brand: same, heroHash: H.zero }, { month: "2013-04", brand: same, heroHash: H.bits24 }, { month: "2013-07", brand: same, heroHash: far }, { month: "2013-10", brand: same, heroHash: far }]);
    expect(r.eras).toHaveLength(1);
    expect(r.transients).toEqual([]);
  });
  it("a photo swap that the next snapshot keeps becomes the base, so later drift is read against the new photo", () => {
    const r = detectEras([{ month: "2016-01", brand: same, heroHash: H.zero }, { month: "2016-04", brand: same, heroHash: H.bits24 }, { month: "2016-07", brand: same, heroHash: H.bits24 }, { month: "2016-10", brand: same, heroHash: H.bits40 }, { month: "2017-01", brand: same, heroHash: H.bits40 }]);
    expect(r.eras).toHaveLength(1);
  });
});

describe("#26 framework serif and mono tails and OS CJK tails are fillers", () => {
  const TW_SERIF = ', ui-serif, Georgia, Cambria, "Times New Roman", Times, serif';
  const TW_MONO = ', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
  it("calls two faces different over Tailwind's serif or mono stack", () => {
    expect(sameFace({ family: "Playfair Display", cssFamily: "Playfair Display" + TW_SERIF }, { family: "Lora", cssFamily: "Lora" + TW_SERIF })).toBe(false);
    expect(sameFace({ family: "JetBrains Mono", cssFamily: "JetBrains Mono" + TW_MONO }, { family: "Fira Code", cssFamily: "Fira Code" + TW_MONO })).toBe(false);
  });
  it("calls two faces different over a Japanese, Chinese or Korean system tail, full-width spellings included", () => {
    const ja = ', "Hiragino Kaku Gothic ProN", "Hiragino Sans", Meiryo, "Yu Gothic", "MS PGothic", sans-serif';
    expect(sameFace({ family: "Noto Sans JP", cssFamily: "Noto Sans JP" + ja }, { family: "M PLUS 1p", cssFamily: "M PLUS 1p" + ja })).toBe(false);
    const jaNative = ", ヒラギノ角ゴ ProN W3, メイリオ, 游ゴシック体, ＭＳ Ｐゴシック, sans-serif";
    expect(sameFace({ family: "Noto Sans JP", cssFamily: "Noto Sans JP" + jaNative }, { family: "M PLUS 1p", cssFamily: "M PLUS 1p" + jaNative })).toBe(false);
    const zh = ', "PingFang SC", "Microsoft YaHei", "Microsoft JhengHei", sans-serif';
    expect(sameFace({ family: "HarmonyOS Sans SC", cssFamily: "HarmonyOS Sans SC" + zh }, { family: "Alibaba PuHuiTi", cssFamily: "Alibaba PuHuiTi" + zh })).toBe(false);
    const ko = ', "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    expect(sameFace({ family: "Pretendard", cssFamily: "Pretendard" + ko }, { family: "Spoqa Han Sans", cssFamily: "Spoqa Han Sans" + ko })).toBe(false);
  });
  it("still carries a rename on a distinctive family in front of those tails", () => {
    const ja = ', "Hiragino Kaku Gothic ProN", Meiryo, sans-serif';
    expect(sameFace({ family: "BrandFace", cssFamily: "BrandFace, Graphik" + ja }, { family: "BrandFace2024", cssFamily: "BrandFace2024, Graphik" + ja })).toBe(true);
  });
});

describe("months the vision check calls the same never become the base", async () => {
  const { detectWithoutBroken } = await import("../src/detect/run.js");
  const { detectEras } = await import("../src/detect/eras.js");
  const mk = (month: string, primary: string, hero: string) => ({
    month, heroHash: hero, brand: {
      colors: { primary, cta: primary, accent: primary, surface: "#FFFFFF", text: "#222222", palette: [] },
      type: { heading: { family: "Inter" }, body: { family: "Inter" } }, shape: { radius: "small" as const }, elevation: { shadowDepth: 0 as const, shadowLevels: 0 },
      style: { primary: null, keywords: [], textures: [] },
    },
  });
  // The redesign moves the hero only a little against the noisy month (8 of 64 bits), as in the real case.
  const same = "0".repeat(16), redesign = "ff" + "0".repeat(14);
  // 2013-04 and 2013-07 are the same page measured with two different primaries; 2013-10 is a real redesign in blue.
  const series = [mk("2013-01", "#E1117D", same), mk("2013-04", "#E1117D", same), mk("2013-07", "#00B0FF", same), mk("2013-10", "#00B0FF", redesign), mk("2014-01", "#00B0FF", redesign)];
  const verdictFor = (start: string) => ({ verdict: start === "2013-07" ? "same" : "rebranded", layout: "redesigned", changes: [], confidence: "high", imagery: "none", note: start });
  it("without the rule the noisy month is the base and the redesign is lost", async () => {
    expect(detectEras(series as never).eras.map((e) => e.start)).toEqual(["2013-01", "2013-07"]);
    const judge = async (eras: { start: string; verdict?: unknown; confirmation?: unknown }[]) => { for (const e of eras.slice(1)) { e.verdict = verdictFor(e.start); e.confirmation = { status: "ok", source: "call" }; } };
    const r = await detectWithoutBroken(series as never, judge as never, { maxReruns: 0 });
    expect(r.settled.eras.map((e) => e.start)).toEqual(["2013-01"]);
  });
  it("with the rule the redesign is scored against the last good month and stands", async () => {
    const judge = async (eras: { start: string; verdict?: unknown; confirmation?: unknown }[]) => { for (const e of eras.slice(1)) { e.verdict = verdictFor(e.start); e.confirmation = { status: "ok", source: "call" }; } };
    const r = await detectWithoutBroken(series as never, judge as never);
    expect(r.noBase).toEqual(["2013-07"]);
    expect(r.settled.eras.map((e) => e.start)).toEqual(["2013-01", "2013-10"]);
  });
});

describe("motion and icons carry zero weight in detection", () => {
  // Two signatures that differ in every field the display reads: tempo, easing, hover, every pattern, icon format and style.
  const pattern = (state: "present" | "absent") => ({ state, confidence: "high" as const, evidence: [{ source: "render" as const, detail: "probe" }] });
  const motionOf = (fast: boolean): MotionSignature => ({
    version: 1,
    durations: { source: "css", scale: [fast ? 100 : 600], medianMs: fast ? 100 : 600, p90Ms: fast ? 100 : 600, tempo: fast ? "fast" : "slow", distinct: 1, total: 3 },
    easing: { family: fast ? "ease-out" : "spring", curve: null, shares: {}, truncated: 0 },
    hover: { dominant: fast ? "colour" : "lift", counts: { colour: 1, fade: 0, lift: 1, scale: 0, shadow: 0, underline: 0, transform: 0 } },
    keyframes: { declared: fast ? 0 : 6, used: fast ? 0 : 4, names: [] }, scrollDriven: fast ? 0 : 2, contexts: {},
    patterns: Object.fromEntries(MOTION_PATTERNS.map((p) => [p, pattern(fast ? "absent" : "present")])) as MotionSignature["patterns"],
    render: "measured", caveats: [],
  });
  const iconsOf = (svg: boolean): IconSignature => ({
    version: 1,
    families: [{ format: svg ? "svg-inline" : "video-poster", style: svg ? "outline" : "illustrative", grid: svg ? 24 : null, strokeWidth: svg ? 1.5 : null, sizes: [svg ? 24 : 40], sizeSource: "attributes", colourMode: svg ? "currentColor" : "multi", count: 9, distinct: 3, glyphs: [{ hash: svg ? "s1" : "v1" }, { hash: svg ? "s2" : "v2" }, { hash: svg ? "s3" : "v3" }] }],
    dominant: 0, totals: { count: 9, distinct: 3, families: 1 }, declaredUnused: [], excluded: { illustrations: 0, logos: 0, avatars: 0, archive: 0 }, render: "measured", caveats: [],
  });
  const withSig = (b: BrandSystem, on: boolean): BrandSystem => ({ ...b, motion: motionOf(on), icons: iconsOf(on) });
  const old = brand({ heading: "FaceA", primary: "#3366CC", cta: "#3366CC", accent: "#33AA66", text: "#222222" });
  const neu = brand({ heading: "FaceB", primary: "#CC3366", cta: "#CC3366", accent: "#33AA66", text: "#222222" });

  it("pairScore and topChanges are deep-equal when only motion and icons differ", () => {
    expect(pairScore(withSig(old, true), withSig(old, false))).toEqual(pairScore(old, old));
    expect(pairScore(withSig(old, true), withSig(old, false)).total).toBe(0);
    expect(topChanges(withSig(old, true), withSig(old, false), pairScore(withSig(old, true), withSig(old, false)))).toEqual([]);
    // With real token changes too, the signatures add nothing to the score or the chips.
    const plain = pairScore(old, neu, 20, true);
    const signed = pairScore(withSig(old, true), withSig(neu, false), 20, true);
    expect(signed).toEqual(plain);
    expect(topChanges(withSig(old, true), withSig(neu, false), signed, 10)).toEqual(topChanges(old, neu, plain, 10));
  });
  it("no chip ever has a motion or icons component, and detectEras is unchanged by them", () => {
    expect(Object.keys(WEIGHTS).some((k) => /motion|icon/i.test(k))).toBe(false);
    const specs: [string, BrandSystem, boolean][] = [["2020-01", old, true], ["2020-04", old, false], ["2020-07", neu, true], ["2020-10", neu, false], ["2021-01", old, true], ["2021-04", neu, true]];
    const bare = detectEras(specs.map(([month, b]) => ({ month, brand: b })));
    const signed = detectEras(specs.map(([month, b, on]) => ({ month, brand: withSig(b, on) })));
    expect(signed).toEqual(bare);
    const chips = [...signed.eras.flatMap((e) => e.changes), ...signed.transients.flatMap((t) => t.changes)];
    expect(chips.length).toBeGreaterThan(0);
    for (const c of chips) { expect(Object.keys(WEIGHTS)).toContain(c.component); expect(c.component).not.toMatch(/motion|icon/i); }
  });
});
