import { describe, expect, it } from "vitest";
import { CTA_MIN_SURFACE_DELTA, ctaWords, negativeWords, pickCta, scoreCta, type CtaCandidate } from "../src/extract/cta.js";

const cand = (text: string, extra: Partial<CtaCandidate> = {}): CtaCandidate => ({ text, bg: "#635BFF", ...extra });
const score = (c: CtaCandidate, surface = "#FFFFFF") => scoreCta(c, { surface }).score;

describe("ctaWords is language-independent", () => {
  it("reads the strong call-to-action words of twelve languages", () => {
    const labels: Record<string, string> = {
      en: "Get started", de: "Jetzt kostenlos testen", fr: "Commencer", es: "Regístrate gratis", pt: "Comece agora", it: "Inizia ora",
      nl: "Probeer gratis", ru: "Начать бесплатно", tr: "Ücretsiz dene", ar: "ابدأ الآن", ja: "無料で始める", zh: "免费注册", ko: "무료로 시작하기",
    };
    for (const [lang, label] of Object.entries(labels)) expect(ctaWords(label), lang).toBe("strong");
  });
  it("matches whole words in spaced scripts, so fragments inside other words do not fire", () => {
    expect(ctaWords("Forget password")).toBeUndefined();
    expect(ctaWords("Budget overview")).toBeUndefined();
    expect(ctaWords("Startups")).toBeUndefined();
    expect(ctaWords("Démarrer")).toBe("strong");
    expect(ctaWords("Créer un compte")).toBe("strong");
    expect(ctaWords("КУПИТЬ")).toBe("strong");
    expect(ctaWords("İNDİR")).toBe("strong");
  });
  it("matches by substring in CJK, where labels carry particles", () => {
    expect(ctaWords("今すぐ登録する")).toBe("strong");
    expect(ctaWords("立即购买")).toBe("strong");
    expect(ctaWords("회원가입")).toBe("strong");
  });
  it("knows soft words and navigation words", () => {
    expect(ctaWords("Learn more")).toBe("soft");
    expect(ctaWords("En savoir plus")).toBe("soft");
    expect(ctaWords("詳しく見る")).toBe("soft");
    expect(negativeWords("Skip to content")).toBe(true);
    expect(negativeWords("Accept all cookies")).toBe(true);
    expect(negativeWords("Sign in")).toBe(true);
    expect(negativeWords("ログイン")).toBe(true);
    expect(negativeWords("Start now")).toBe(false);
  });
});

describe("scoreCta tier-1 signals need no words", () => {
  it("scores href patterns, submit buttons and framework classes above a plain large button", () => {
    const plain = score(cand("Lorem ipsum", { area: 20000 }));
    expect(score(cand("ここをクリック", { href: "/signup" }))).toBeGreaterThan(plain);
    expect(score(cand("ここをクリック", { href: "mailto:hello@example.com" }))).toBeGreaterThan(plain);
    expect(score(cand("ここをクリック", { href: "https://wa.me/966500000000" }))).toBeGreaterThan(plain);
    expect(score(cand("ここをクリック", { href: "https://apps.apple.com/app/id123" }))).toBeGreaterThan(plain);
    expect(score(cand("ここをクリック", { href: "/get-started?ref=hero" }))).toBeGreaterThan(plain);
    expect(score(cand("ここをクリック", { type: "submit" }))).toBeGreaterThan(plain);
    for (const className of ["btn btn-primary", "button button--primary", "MuiButton-root MuiButton-containedPrimary", "sqs-button-element--primary", "wp-block-button__link", "elementor-button", "w-button", "rounded bg-primary px-4"]) {
      expect(score(cand("ここをクリック", { className })), className).toBeGreaterThan(plain);
    }
    expect(score(cand("ここをクリック", { href: "/startups" }))).toBe(score(cand("ここをクリック")));
    expect(score(cand("ここをクリック", { className: "text-primary" }))).toBe(score(cand("ここをクリック")));
  });
  it("rewards hero proximity, area, weight, chroma and Dembrandt confidence", () => {
    const base = score(cand("x"));
    expect(score(cand("x", { top: 300 }))).toBe(base + 3);
    expect(score(cand("x", { top: 800 }))).toBe(base);
    expect(score(cand("x", { area: 8000 }))).toBe(base + 2);
    expect(score(cand("x", { fontWeight: "600" }))).toBe(base + 1);
    expect(score(cand("x", { bg: "#777777" }))).toBe(base - 3);
    expect(score(cand("x", { confidence: "high", count: 2 }))).toBe(base + 4 + 2);
    expect(scoreCta(cand("Get started", { href: "/signup" }), { surface: "#FFFFFF" }).signals).toEqual(expect.arrayContaining(["word", "href"]));
  });
  it("penalises navigation labels only when no call-to-action word is present", () => {
    expect(score(cand("Close"))).toBeLessThan(score(cand("x")));
    // Labels with both kinds of word: the strong word wins and the navigation word costs nothing (#31).
    for (const [both, strong] of [["Sign up or log in", "Sign up"], ["Start free, skip the demo", "Start free"]]) {
      expect(negativeWords(both), both).toBe(true);
      expect(ctaWords(both), both).toBe("strong");
      expect(score(cand(both)), both).toBe(score(cand(strong)));
    }
  });
});

describe("pickCta", () => {
  it("drops a button whose background is the surface and keeps a white button on a dark page", () => {
    const dark = pickCta([cand("Learn more", { bg: "#333333" }), cand("Start Deploying", { bg: "#FFFFFF" }), cand("Get a Demo", { bg: "#000000", confidence: "high", count: 5 })], { surface: "#000000" });
    expect(dark?.text).toBe("Start Deploying");
    expect(dark?.bg).toBe("#FFFFFF");
    expect(CTA_MIN_SURFACE_DELTA).toBeCloseTo(0.1);
  });
  it("drops a surface-coloured button even when it would outscore the real one (#25)", () => {
    const ghost = cand("Get started", { bg: "#FFFFFF", confidence: "high", count: 5 });
    const nearGhost = cand("Get started", { bg: "#F7F7F7", confidence: "high", count: 5 });
    const buy = cand("Buy", { bg: "#635BFF" });
    // Only the surface check stands between the ghost and the pick: it scores higher and is opaque and labelled.
    expect(score(ghost)).toBeGreaterThan(score(buy));
    expect(score(nearGhost)).toBeGreaterThan(score(buy));
    expect(pickCta([ghost, buy], { surface: "#FFFFFF" })?.text).toBe("Buy");
    expect(pickCta([nearGhost, buy], { surface: "#FFFFFF" })?.text).toBe("Buy");
    expect(pickCta([cand("Get started", { bg: "#FFFFFF", contrastToSurface: 0.02, confidence: "high", count: 5 }), buy])?.text).toBe("Buy");
    // Without a surface the same ghost is a fair pick.
    expect(pickCta([ghost, buy])?.text).toBe("Get started");
  });
  it("keeps a button in the ink colour: a black button on a white page is the call-to-action", () => {
    const light = pickCta([cand("Sign up", { bg: "#171717" }), cand("Get a Demo", { bg: "#FAFAFA" })], { surface: "#FAFAFA" });
    expect(light?.bg).toBe("#171717");
  });
  it("drops translucent backgrounds and blank labels, and returns nothing without a positive signal", () => {
    expect(pickCta([cand("New", { bg: "rgba(0, 0, 140, 0.08)" }), cand("   ", { bg: "#FF0000" })], { surface: "#FFFFFF" })).toBeUndefined();
    expect(pickCta([cand("Skip to content", { bg: "#777777" })], { surface: "#FFFFFF" })).toBeUndefined();
  });
  it("prefers the worded hero button over a cookie banner of the same size", () => {
    const top = pickCta([
      cand("Accept all", { bg: "#111111", area: 12000, top: 850 }),
      cand("Jetzt starten", { bg: "#111111", area: 12000, top: 420 }),
      cand("Impressum", { bg: "#E0E0E0", area: 3000, top: 880 }),
    ], { surface: "#FFFFFF", viewportHeight: 900 });
    expect(top?.text).toBe("Jetzt starten");
  });
});
