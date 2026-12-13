import { describe, expect, it } from "vitest";
import { eraSpans, landsHome, sentHome, pickEraMonth, resolvePicks, type EraSpan, type Picked } from "../src/site/read.js";
import type { Capture } from "../src/ingest/types.js";

// daily rows of one page: "YYYYMMDD" a page, "YYYYMMDD>" a redirect
const caps = (...ds: string[]): Capture[] => ds.map((d) => ({ timestamp: `${d.slice(0, 8)}120000`, original: "https://example.com/pricing", digest: `d${d}`, status: d.endsWith(">") ? 301 : 200 }));
const span = (start: string, end: string, target: string): EraSpan => ({ era: 1, start, end, target });

describe("eras as windows", () => {
  const eras = [
    { start: "2020-01", end: "2020-10", months: ["2020-01", "2020-04", "2020-07", "2020-10"] },
    { start: "2021-04", end: "2021-04", months: ["2021-04"] },
    { start: "2021-07", end: "2023-01", months: ["2021-07", "2022-01", "2022-07", "2023-01"] },
  ];
  it("runs each era to the month before the next begins, and the last one to now", () => {
    const s = eraSpans(eras, new Map(), "2023-06");
    expect(s.map((x) => [x.era, x.start, x.end])).toEqual([[1, "2020-01", "2021-03"], [2, "2021-04", "2021-06"], [3, "2021-07", "2023-06"]]);
  });
  it("aims at the plate month when the history names one inside the era, else the middle of the era", () => {
    const s = eraSpans(eras, new Map([["2020-01", "2020-07"], ["2021-07", "2019-01"]]), "2023-06");
    expect(s.map((x) => x.target)).toEqual(["2020-07", "2021-04", "2022-01"]);
  });
  it("numbers eras by their start, whatever order they arrive in", () => {
    expect(eraSpans([...eras].reverse(), new Map(), "2023-06")).toEqual(eraSpans(eras, new Map(), "2023-06"));
  });
  it("leaves no month between the first era and now outside a window, and none in two", () => {
    const s = eraSpans(eras, new Map(), "2023-06");
    for (let i = 1; i < s.length; i++) expect(s[i].start > s[i - 1].end).toBe(true);
    expect(s[0].start).toBe("2020-01");
    expect(s[s.length - 1].end).toBe("2023-06");
    for (const x of s) { expect(x.target >= x.start && x.target <= x.end).toBe(true); expect(x.end >= x.start).toBe(true); }
  });
  it("never ends the last era before its own last month", () => {
    expect(eraSpans(eras, new Map(), "2022-01").at(-1)!.end).toBe("2023-01");
  });
});

describe("the month to read a page in", () => {
  it("takes the page month nearest the target, inside the window only", () => {
    const c = caps("20191201", "20200215", "20200620", "20200901", "20210501");
    expect(pickEraMonth(c, span("2020-01", "2021-03", "2020-07"))).toBe("2020-06");
    expect(pickEraMonth(c, span("2020-01", "2021-03", "2020-02"))).toBe("2020-02");
    expect(pickEraMonth(c, span("2021-04", "2021-06", "2021-04"))).toBe("2021-05");
  });
  it("takes the earlier of two equally near", () => {
    expect(pickEraMonth(caps("20200501", "20200901"), span("2020-01", "2020-12", "2020-07"))).toBe("2020-05");
  });
  it("prefers a month with the page itself over a nearer month of redirects", () => {
    expect(pickEraMonth(caps("20200701>", "20201101"), span("2020-01", "2020-12", "2020-07"))).toBe("2020-11");
  });
  it("falls back to a redirect month when the window has no page at all", () => {
    expect(pickEraMonth(caps("20200301>", "20200801>"), span("2020-01", "2020-12", "2020-07"))).toBe("2020-08");
  });
  it("is null when the archive holds nothing of the page inside the era", () => {
    expect(pickEraMonth(caps("20190101", "20220101"), span("2020-01", "2020-12", "2020-07"))).toBeNull();
    expect(pickEraMonth([], span("2020-01", "2020-12", "2020-07"))).toBeNull();
  });
  it("does not depend on the order of the rows", () => {
    const c = caps("20200215", "20200620", "20200901");
    expect(pickEraMonth([...c].reverse(), span("2020-01", "2021-03", "2020-08"))).toBe(pickEraMonth(c, span("2020-01", "2021-03", "2020-08")));
  });
});

describe("the pages a person asked for", () => {
  const suggested: Picked[] = [
    { key: "pricing", path: "/pricing", readPath: "/en/pricing", label: "Pricing", kind: "pricing" },
    { key: "about", path: "/about", readPath: "/about", label: "About us", kind: "about" },
  ];
  it("finds a suggestion by its key or by any form of its path", () => {
    const r = resolvePicks(["pricing", "/About/", "/en/pricing?x=1"], suggested);
    expect(r.picks.map((p) => p.key)).toEqual(["pricing", "about"]);
    expect(r.picks[0].readPath).toBe("/en/pricing");
    expect(r.refused).toEqual([]);
  });
  it("reads any other path on the site as written", () => {
    const r = resolvePicks(["/Projects/One/"], suggested);
    expect(r.picks).toEqual([{ key: "projects--one", path: "/projects/one", readPath: "/Projects/One/", label: "One", kind: "work" }]);
  });
  it("refuses the homepage, sign-in, legal and non-page addresses, and a word that is no suggestion", () => {
    const r = resolvePicks(["/", "/login", "/privacy", "/logo.svg", "careers", " "], suggested);
    expect(r.picks).toEqual([]);
    expect(r.refused.map((x) => x.asked)).toEqual(["/", "/login", "/privacy", "/logo.svg", "careers"]);
  });
});

describe("a page that was sent home", () => {
  it("knows the homepage in every form, plain or inside an archive address", () => {
    for (const u of ["https://example.com/", "https://www.example.com", "https://example.com/en-gb/", "https://example.com/index.html",
      "https://web.archive.org/web/20240101000000if_/https://example.com/", "https://web.archive.org/web/20240101000000/https://www.example.com/de"]) expect(landsHome(u)).toBe(true);
  });
  it("leaves a real page alone, on this host or another of the brand's", () => {
    for (const u of ["https://example.com/pricing", "https://web.archive.org/web/20240101000000if_/https://example.com/plans/", "https://web.archive.org/web/20240101000000if_/https://blog.example.com/about",
      "https://example.com/us", undefined, null, "", "not a url %%"]) expect(landsHome(u)).toBe(false);
  });
});

describe("a stored reading that is really the homepage", () => {
  const attempt = (result: "ok" | "skipped" | "broken", extra: object = {}) => ({ timestamp: "20240101000000", digest: "d", archiveUrl: "u", result, ms: 1, ...extra });
  it("is one that rendered and landed on the homepage", () => {
    expect(sentHome({ status: "ok", attempts: [attempt("ok", { facts: { finalUrl: "https://web.archive.org/web/20240101000000if_/https://example.com/" } })] as never })).toBe(true);
    expect(sentHome({ status: "ok", attempts: [attempt("ok", { facts: { finalUrl: "https://web.archive.org/web/20240101000000if_/https://example.com/pricing" } })] as never })).toBe(false);
  });
  it("is one whose every candidate was refused for redirecting home, and no other kind of gap", () => {
    const home = attempt("skipped", { reason: "precheck", detail: "redirects to the homepage" });
    expect(sentHome({ status: "gap", attempts: [home, home] as never })).toBe(true);
    expect(sentHome({ status: "gap", attempts: [home, attempt("broken", { reason: "blank_page" })] as never })).toBe(false);
    expect(sentHome({ status: "gap", attempts: [] })).toBe(false);
  });
});
