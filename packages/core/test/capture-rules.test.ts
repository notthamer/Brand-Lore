import { describe, expect, it } from "vitest";
import {
  classify, CLOSE_TEXT_RE, countPlaceholderBoxes, FRAMEWORK_ERROR_SELECTORS, isPlaceholderBox, parseArchiveUrl,
  scriptWeightedLength, timestampDriftDays, THRESHOLDS,
} from "../src/ingest/checks.js";
import type { RenderFacts } from "../src/ingest/types.js";
import { PNG } from "pngjs";
import { heroStats } from "../src/ingest/render.js";
import type { Rgb } from "../src/ingest/checks.js";

const healthy: RenderFacts = {
  httpStatus: 200,
  finalUrl: "https://web.archive.org/web/20190614212022if_/https://example.jp/",
  title: "株式会社例 | 公式サイト",
  bodyTextSample: "製品 会社情報 採用情報 お問い合わせ",
  visibleTextLength: 4200,
  heroVisibleTextLength: 500,
  stylesheetLinks: 3,
  cssOk: 3,
  cssFailed: 0,
  bodyFontFamily: "\"Hiragino Sans\", sans-serif",
  uniformFraction: 0.41,
};
const reasonOf = (facts: Partial<RenderFacts>, host = "example.jp") => {
  const r = classify({ ...healthy, ...facts }, host);
  return r.ok ? "ok" : r.reason;
};

describe("scriptWeightedLength: dense scripts count for more than Latin letters", () => {
  it("weights Han 3, Kana and Hangul 2.5, everything else 1", () => {
    expect(scriptWeightedLength("abc")).toBe(3);
    expect(scriptWeightedLength("決済")).toBe(6);
    expect(scriptWeightedLength("オンライン")).toBe(12.5);
    expect(scriptWeightedLength("한국어")).toBe(7.5);
    expect(scriptWeightedLength("オンライン決済を簡単に")).toBe(12.5 + 6 + 2.5 + 6 + 2.5);
  });
  it("leaves Arabic, Cyrillic and accented Latin at one per character", () => {
    expect(scriptWeightedLength("مرحبا")).toBe(5);
    expect(scriptWeightedLength("Привет")).toBe(6);
    expect(scriptWeightedLength("Čeština")).toBe(7);
  });
  it("lets a sixty-character Japanese hero on a plain background clear the sparse-hero floor", () => {
    const hero = "オンライン決済を、もっとシンプルに。あらゆる規模のビジネスのための決済インフラ。今すぐ始める 詳しく見る";
    expect(hero.length).toBeLessThan(THRESHOLDS.minHeroVisibleText);
    expect(scriptWeightedLength(hero)).toBeGreaterThan(THRESHOLDS.minHeroVisibleText);
  });
});

/** A hero screenshot: a page colour with optional filled rectangles, as PNG bytes like page.screenshot returns. */
function shot(bg: Rgb, rects: { x: number; y: number; w: number; h: number; c: Rgb }[] = [], width = 360, height = 240): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let c = bg;
      for (const r of rects) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) c = r.c;
      const i = (width * y + x) << 2;
      png.data[i] = c.r; png.data[i + 1] = c.g; png.data[i + 2] = c.b; png.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}
/** The reference the production path hands isPlaceholderBox: heroStats(hero.png).dominant. */
const pageColour = (bg: Rgb, rects?: Parameters<typeof shot>[1]) => heroStats(shot(bg, rects)).dominant;

describe("heroStats: the dominant colour is the page's own colour", () => {
  it("reads pure white and pure black exactly, not as a bucket centre", () => {
    expect(pageColour({ r: 255, g: 255, b: 255 })).toEqual({ r: 255, g: 255, b: 255 });
    expect(pageColour({ r: 0, g: 0, b: 0 })).toEqual({ r: 0, g: 0, b: 0 });
    expect(heroStats(shot({ r: 0, g: 0, b: 0 })).uniformFraction).toBe(1);
  });
  it("is not dragged towards light skeleton boxes that share white's 4-bit bucket", () => {
    // 40% of the viewport in #f0f0f0 cards: same bucket as #ffffff, so a bucket mean would read #f9f9f9.
    const cards = [0, 1, 2, 3].map((k) => ({ x: 10 + k * 88, y: 40, w: 76, h: 136, c: { r: 240, g: 240, b: 240 } }));
    const ref = pageColour({ r: 255, g: 255, b: 255 }, cards);
    expect(ref).toEqual({ r: 255, g: 255, b: 255 });
    const boxes = Array.from({ length: 6 }, () => ({ key: "30x20", r: 240, g: 240, b: 240, a: 1 }));
    expect(countPlaceholderBoxes(boxes, ref)).toBe(6);
  });
});

describe("isPlaceholderBox: judged against the dominant viewport colour, not an absolute light grey", () => {
  const white = pageColour({ r: 255, g: 255, b: 255 });
  const dark = pageColour({ r: 17, g: 24, b: 39 });
  const black = pageColour({ r: 0, g: 0, b: 0 });
  it("never counts a box in the page's own colour, on pure black or pure white", () => {
    expect(isPlaceholderBox({ r: 0, g: 0, b: 0 }, black)).toBe(false);
    expect(isPlaceholderBox({ r: 255, g: 255, b: 255 }, white)).toBe(false);
    const sixBlack = Array.from({ length: 6 }, () => ({ key: "12x6", r: 0, g: 0, b: 0, a: 1 }));
    expect(countPlaceholderBoxes(sixBlack, black)).toBe(0); // a Vercel-style #000 page is not a skeleton of itself
  });
  it("counts the common light skeleton greys on a white page", () => {
    expect(isPlaceholderBox({ r: 243, g: 244, b: 246 }, white)).toBe(true); // gray-100
    expect(isPlaceholderBox({ r: 240, g: 240, b: 240 }, white)).toBe(true); // #f0f0f0
    expect(isPlaceholderBox({ r: 242, g: 242, b: 242 }, white)).toBe(true); // #f2f2f2
    const gray100 = Array.from({ length: 6 }, () => ({ key: "30x20", r: 243, g: 244, b: 246, a: 1 }));
    expect(countPlaceholderBoxes(gray100, white)).toBe(6);
  });
  it("accepts light-grey boxes on a white page", () => {
    expect(isPlaceholderBox({ r: 229, g: 231, b: 235 }, white)).toBe(true); // gray-200, dL 0.07
    expect(isPlaceholderBox({ r: 243, g: 244, b: 246 }, white)).toBe(true); // gray-100, dL 0.03
    expect(isPlaceholderBox({ r: 209, g: 213, b: 219 }, white)).toBe(true); // gray-300, dL 0.13
  });
  it("accepts slightly lighter boxes on a dark page (the unmarked dark skeleton the old rule missed)", () => {
    expect(isPlaceholderBox({ r: 31, g: 41, b: 55 }, dark)).toBe(true); // gray-800 on gray-900, dL 0.07
    expect(isPlaceholderBox({ r: 39, g: 39, b: 42 }, { r: 24, g: 24, b: 27 })).toBe(true);
  });
  it("rejects boxes that match the page, sit far from it, or carry colour", () => {
    expect(isPlaceholderBox({ r: 255, g: 255, b: 255 }, white)).toBe(false); // same as page
    expect(isPlaceholderBox({ r: 156, g: 163, b: 175 }, white)).toBe(false); // gray-400, dL 0.29
    expect(isPlaceholderBox({ r: 99, g: 91, b: 255 }, white)).toBe(false); // brand blue
    expect(isPlaceholderBox({ r: 0, g: 0, b: 0 }, white)).toBe(false); // photo placeholder
    expect(isPlaceholderBox({ r: 55, g: 65, b: 81 }, dark)).toBe(false); // gray-700 on gray-900, dL 0.16
    expect(isPlaceholderBox({ r: 229, g: 231, b: 235 }, dark)).toBe(false); // light grey on dark
  });
  it("composites translucent boxes onto the page before judging", () => {
    expect(isPlaceholderBox({ r: 0, g: 0, b: 0, a: 0.06 }, white)).toBe(true); // rgba(0,0,0,.06) shimmer on white
    expect(isPlaceholderBox({ r: 255, g: 255, b: 255, a: 0.08 }, dark)).toBe(true); // rgba(255,255,255,.08) on dark
    expect(isPlaceholderBox({ r: 0, g: 0, b: 0, a: 0.9 }, white)).toBe(false);
  });
  it("countPlaceholderBoxes returns the largest group of same-sized placeholder boxes", () => {
    const boxes = [
      ...Array.from({ length: 6 }, () => ({ key: "30x20", r: 229, g: 231, b: 235, a: 1 })),
      ...Array.from({ length: 3 }, () => ({ key: "12x12", r: 229, g: 231, b: 235, a: 1 })),
      ...Array.from({ length: 9 }, () => ({ key: "30x20", r: 99, g: 91, b: 255, a: 1 })),
    ];
    expect(countPlaceholderBoxes(boxes, white)).toBe(6);
    expect(countPlaceholderBoxes(boxes, dark)).toBe(0);
    expect(countPlaceholderBoxes([], white)).toBe(0);
  });
});

describe("modal close affordance text", () => {
  it("matches only a short explicit close label", () => {
    for (const t of ["×", "✕", "✖", "X", "x", "Close", "close", "Dismiss", "閉じる", "إغلاق", "Закрыть", "Schließen", "Fermer", "Cerrar"]) expect(CLOSE_TEXT_RE.test(t)).toBe(true);
    for (const t of ["Get started", "Sign in", "Learn more", "Close your account today", "Explore", "Buy"]) expect(CLOSE_TEXT_RE.test(t)).toBe(false);
  });
  it("framework error selectors cover Next, Nuxt and generic error boundaries", () => {
    expect(FRAMEWORK_ERROR_SELECTORS).toContain(".next-error-h1");
    expect(FRAMEWORK_ERROR_SELECTORS).toContain(".__nuxt-error-page");
    expect(FRAMEWORK_ERROR_SELECTORS).toContain("error-boundary");
  });
});

describe("archive URL parsing and timestamp drift", () => {
  it("parses timestamp and original from if_, id_ and bare playback URLs", () => {
    expect(parseArchiveUrl("https://web.archive.org/web/20190614212022if_/https://www.stripe.com/")).toEqual({ timestamp: "20190614212022", original: "https://www.stripe.com/" });
    expect(parseArchiveUrl("https://web.archive.org/web/20230115003156/https://www.airbnb.com/")).toEqual({ timestamp: "20230115003156", original: "https://www.airbnb.com/" });
    expect(parseArchiveUrl("/web/20240114235300id_/http://www.microsoft.com/")).toEqual({ timestamp: "20240114235300", original: "http://www.microsoft.com/" });
    expect(parseArchiveUrl("https://stripe.com/")).toBeNull();
  });
  it("measures drift in days between two archive timestamps", () => {
    expect(timestampDriftDays("20240115000000", "20240114235300")).toBeCloseTo(0.005, 2);
    expect(Math.round(timestampDriftDays("20240115000000", "20231101000000"))).toBe(75);
  });
});

describe("classify: structural error pages, bot walls and drift", () => {
  it("flags a framework error boundary with few viewport links, whatever language the apology is in", () => {
    expect(reasonOf({ frameworkError: ".next-error-h1", viewportLinks: 1, bodyTextSample: "エラーが発生しました" })).toBe("error_page");
    expect(reasonOf({ frameworkError: ".next-error-h1", viewportLinks: 1, bodyTextSample: "Произошла ошибка" })).toBe("error_page");
  });
  it("flags a title that starts with an HTTP status, but not a brand whose name starts with digits", () => {
    expect(reasonOf({ title: "404 Not Found", viewportLinks: 0, bodyTextSample: "nginx" })).toBe("error_page");
    expect(reasonOf({ title: "500 Internal Server Error", viewportLinks: 2 })).toBe("error_page");
    // With almost no links the status-title rule is live, so these test the regex, not the link gate.
    expect(reasonOf({ title: "500px: Discover photography", viewportLinks: 0 })).toBe("ok");
    expect(reasonOf({ title: "500px", viewportLinks: 1 })).toBe("ok");
    expect(reasonOf({ title: "404 Not Found", viewportLinks: 12 })).toBe("ok"); // a themed 404 with full nav is left to the vision pass
  });
  it("is unchanged for renders that predate the structural facts", () => {
    expect(reasonOf({ title: "404 Not Found" })).toBe("ok");
  });
  it("flags vendor bot walls by signature in the title or in a short body", () => {
    expect(reasonOf({ title: "Pardon Our Interruption", bodyTextSample: "As you were browsing something about your browser made us think you were a bot." })).toBe("bot_wall");
    expect(reasonOf({ title: "Access Denied", bodyTextSample: "You don't have permission to access / on this server. Reference #18.4f3a1b2c.1700000000.abc" })).toBe("bot_wall");
    // Akamai under a neutral title: only the Reference # signature can decide it.
    expect(reasonOf({ title: "Example", bodyTextSample: "You don't have permission to access / on this server. Reference #18.4f3a1b2c.1700000000.abc", visibleTextLength: 110 })).toBe("bot_wall");
    expect(reasonOf({ title: "Request unsuccessful. Incapsula incident ID: 123-456", bodyTextSample: "" })).toBe("bot_wall");
    expect(reasonOf({ title: "Site", bodyTextSample: "Press & Hold to confirm you are a human (and not a bot).", visibleTextLength: 80 })).toBe("bot_wall");
    expect(reasonOf({ title: "Site", bodyTextSample: "Checking your browser before accessing example.ru. DDoS protection by Cloudflare", visibleTextLength: 90 })).toBe("bot_wall");
  });
  it("does not call a long real page a bot wall for a footer captcha notice", () => {
    expect(reasonOf({ bodyTextSample: "Welcome. Protected by reCAPTCHA. Please verify you are human when signing up.", visibleTextLength: 5000 })).toBe("ok");
  });
  it("flags playback that drifted to a capture far from the one requested", () => {
    expect(reasonOf({ requestedTimestamp: "20240115000000", finalUrl: "https://web.archive.org/web/20231020000000/https://www.example.jp/" })).toBe("redirect_drift");
    expect(reasonOf({ requestedTimestamp: "20240115000000", finalUrl: "https://web.archive.org/web/20240110000000/https://www.example.jp/" })).toBe("ok");
    expect(reasonOf({ requestedTimestamp: undefined, finalUrl: "https://web.archive.org/web/20231020000000/https://www.example.jp/" })).toBe("ok");
  });
  it("accepts a redirect to a locale path on the same registrable domain", () => {
    expect(reasonOf({ finalUrl: "https://web.archive.org/web/20240114235300/https://www.example.jp/ja-jp/" })).toBe("ok");
    expect(reasonOf({ finalUrl: "https://web.archive.org/web/20240114235300/https://shop.example.co.uk/" }, "example.co.uk")).toBe("ok");
    expect(reasonOf({ finalUrl: "https://web.archive.org/web/20240114235300/https://other.co.uk/" }, "example.co.uk")).toBe("redirect_offsite");
  });
});

describe("classify: unstyled is a per-capture signal with four conditions", () => {
  const plain = { stylesheetLinks: 0, cssOk: 0, cssFailed: 0, bodyFontFamily: "Times New Roman", styleRuleCount: 0, legacyStyling: false };
  it("fires only when no CSS loaded, the body font is the UA default, no rules exist and no legacy markup styles the page", () => {
    expect(reasonOf(plain)).toBe("unstyled");
    expect(reasonOf({ ...plain, bodyFontFamily: "Inter, sans-serif" })).toBe("ok");
    expect(reasonOf({ ...plain, styleRuleCount: 12 })).toBe("ok");
    expect(reasonOf({ ...plain, legacyStyling: true })).toBe("ok"); // a 1998 <font>/bgcolor page is styled, in its way
    expect(reasonOf({ ...plain, cssOk: 1 })).toBe("ok");
  });
  it("stays compatible with facts that predate the rule counts", () => {
    expect(reasonOf({ stylesheetLinks: 0, cssOk: 0, bodyFontFamily: "Times" })).toBe("unstyled");
  });
  it("keeps the default-blue link rule only as a corroboration of failed stylesheets (vercel.com 2021-07)", () => {
    expect(reasonOf({ linkCount: 69, defaultLinkCount: 63, stylesheetLinks: 3, cssOk: 6, cssFailed: 2 })).toBe("unstyled");
    expect(reasonOf({ linkCount: 69, defaultLinkCount: 63, stylesheetLinks: 3, cssOk: 8, cssFailed: 0 })).toBe("ok"); // deliberately default-blue links
    expect(reasonOf({ linkCount: 3, defaultLinkCount: 3, cssFailed: 1 })).toBe("ok");
  });
});
