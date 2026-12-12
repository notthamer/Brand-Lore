import { describe, expect, it } from "vitest";
import { classify, isTransientArchiveStatus, originalFromArchiveUrl } from "../src/ingest/checks.js";
import type { RenderFacts } from "../src/ingest/types.js";

const healthy: RenderFacts = {
  httpStatus: 200,
  finalUrl: "https://web.archive.org/web/20190614212022if_/https://stripe.com/",
  title: "Stripe - Online payment processing",
  bodyTextSample: "Stripe is a suite of payment APIs that powers commerce for businesses of all sizes.",
  visibleTextLength: 4200,
  stylesheetLinks: 3,
  cssOk: 3,
  cssFailed: 0,
  bodyFontFamily: "Camphor, Open Sans, sans-serif",
  uniformFraction: 0.41,
};

const reasonOf = (facts: Partial<RenderFacts>, host = "stripe.com") => {
  const r = classify({ ...healthy, ...facts }, host);
  return r.ok ? "ok" : r.reason;
};

describe("originalFromArchiveUrl", () => {
  it("strips the archive prefix", () => {
    expect(originalFromArchiveUrl("https://web.archive.org/web/20190614212022if_/https://www.stripe.com/")).toBe("https://www.stripe.com/");
    expect(originalFromArchiveUrl("https://stripe.com/")).toBeNull();
  });
});

describe("classify", () => {
  it("accepts a healthy render", () => expect(reasonOf({})).toBe("ok"));
  it("maps navigation failures", () => {
    expect(reasonOf({ navError: "net::ERR_TOO_MANY_REDIRECTS" })).toBe("redirect_loop");
    expect(reasonOf({ navError: "Timeout 45000ms exceeded" })).toBe("nav_error");
  });
  it("flags http errors", () => expect(reasonOf({ httpStatus: 404 })).toBe("http_error"));
  it("calls the archive throttling or down archive_error, never a content gap (#5)", () => {
    for (const status of [408, 429, 500, 502, 503, 504]) expect(reasonOf({ httpStatus: status })).toBe("archive_error");
    expect(reasonOf({ httpStatus: 410 })).toBe("http_error");
    expect(isTransientArchiveStatus(undefined)).toBe(false);
    expect(isTransientArchiveStatus(200)).toBe(false);
    expect(isTransientArchiveStatus(404)).toBe(false);
  });
  it("calls the archive's outage page archive_error and its content error pages wayback_error_page (#5)", () => {
    expect(reasonOf({ title: "Wayback Machine", bodyTextSample: "The Wayback Machine is having trouble right now. Please try again later." })).toBe("archive_error");
    expect(reasonOf({ title: "Wayback Machine", bodyTextSample: "Got an HTTP 404 response at crawl time" })).toBe("wayback_error_page");
  });
  it("recognises the archive's own error page", () => {
    expect(reasonOf({ title: "Wayback Machine", bodyTextSample: "Hrm. The Wayback Machine has not archived that URL." })).toBe("wayback_error_page");
  });
  it("flags a redirect to another site but allows www", () => {
    expect(reasonOf({ finalUrl: "https://web.archive.org/web/2019if_/https://stripe.dev/" })).toBe("redirect_offsite");
    expect(reasonOf({ finalUrl: "https://web.archive.org/web/2019if_/https://www.stripe.com/" })).toBe("ok");
  });
  it("flags blank pages by text or by uniform pixels", () => {
    expect(reasonOf({ visibleTextLength: 3 })).toBe("blank_page");
    expect(reasonOf({ uniformFraction: 0.995 })).toBe("blank_page");
  });
  it("flags missing stylesheets", () => {
    expect(reasonOf({ cssOk: 0, cssFailed: 3 })).toBe("missing_css");
    expect(reasonOf({ cssOk: 1, cssFailed: 2 })).toBe("missing_css");
    expect(reasonOf({ cssOk: 2, cssFailed: 1 })).toBe("ok");
  });
  it("flags an unstyled page with no stylesheets, no rules and the UA font", () => {
    expect(reasonOf({ stylesheetLinks: 0, cssOk: 0, bodyFontFamily: "Times", styleRuleCount: 0, legacyStyling: false })).toBe("unstyled");
    expect(reasonOf({ stylesheetLinks: 0, cssOk: 0, bodyFontFamily: "Inter, sans-serif" })).toBe("ok");
  });
});

describe("classify: visibility and styling rules", () => {
  it("rejects a near-uniform hero with no really visible text (Linear dark hero)", () => {
    expect(reasonOf({ visibleTextLength: 4000, heroVisibleTextLength: 60, uniformFraction: 0.88 })).toBe("blank_page");
  });
  it("accepts a normal hero", () => {
    expect(reasonOf({ visibleTextLength: 4000, heroVisibleTextLength: 400 })).toBe("ok");
  });
  it("accepts a minimal white page with a headline (airbnb 2017) and an image-led sparse hero (airbnb 2018)", () => {
    expect(reasonOf({ heroVisibleTextLength: 150, uniformFraction: 0.983 })).toBe("ok");
    expect(reasonOf({ heroVisibleTextLength: 93, uniformFraction: 0.25 })).toBe("ok");
  });
  it("still rejects an almost entirely one-colour page regardless of text (error pages)", () => {
    expect(reasonOf({ heroVisibleTextLength: 206, uniformFraction: 0.994 })).toBe("blank_page");
  });
  it("is unchanged for renders that predate the hero measure", () => {
    expect(reasonOf({ heroVisibleTextLength: undefined })).toBe("ok");
  });
  it("flags default-blue links as unstyled only when a stylesheet also failed (a plain site may choose blue links)", () => {
    expect(reasonOf({ linkCount: 12, defaultLinkCount: 10, cssFailed: 1 })).toBe("unstyled");
    expect(reasonOf({ linkCount: 12, defaultLinkCount: 10 })).toBe("ok");
    expect(reasonOf({ linkCount: 3, defaultLinkCount: 3, cssFailed: 1 })).toBe("ok");
    expect(reasonOf({ linkCount: 12, defaultLinkCount: 2, cssFailed: 1 })).toBe("ok");
  });
  it("treats a reload loop as a redirect loop", () => {
    expect(reasonOf({ navError: "reload loop: 4 navigations" })).toBe("redirect_loop");
  });
});

describe("classify: loading skeletons", () => {
  it("rejects a viewport of repeated grey placeholder boxes with little text", () => {
    expect(reasonOf({ placeholderBoxes: 8, heroVisibleTextLength: 120, uniformFraction: 0.6 })).toBe("blank_page");
  });
  it("accepts a real card grid with text", () => {
    expect(reasonOf({ placeholderBoxes: 8, heroVisibleTextLength: 600, uniformFraction: 0.6 })).toBe("ok");
    expect(reasonOf({ placeholderBoxes: 2, heroVisibleTextLength: 120, uniformFraction: 0.6 })).toBe("ok");
  });
});

describe("classify: skeletons with a loaded nav, and client-side error pages", () => {
  it("rejects a category bar over placeholder cards when no image has loaded", () => {
    expect(reasonOf({ placeholderBoxes: 34, heroVisibleTextLength: 524, viewportImages: 0, uniformFraction: 0.6 })).toBe("blank_page");
  });
  it("accepts the same page once its listing photos are in", () => {
    expect(reasonOf({ placeholderBoxes: 59, heroVisibleTextLength: 1119, viewportImages: 5, uniformFraction: 0.4 })).toBe("ok");
  });
  it("rejects the site's own error screen", () => {
    expect(reasonOf({ heroVisibleTextLength: 223, visibleTextLength: 223, bodyTextSample: "Something went wrong Unfortunately, a server error prevented your request from being completed.", uniformFraction: 0.9 })).toBe("error_page");
  });
  it("does not call a long page an error for one apology in its footer", () => {
    expect(reasonOf({ heroVisibleTextLength: 2400, bodyTextSample: "Welcome ... if something went wrong contact support" })).toBe("ok");
  });
});
