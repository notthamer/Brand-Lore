import { describe, expect, it } from "vitest";
import {
  buildCdxUrls, buildFirstCaptureUrl, buildHistoryUrl, CDX_REDIRECT_STATUS_FILTER, CDX_STATUS_FILTER, FIRST_CAPTURE_CANDIDATES,
  isReusableRangeCache, mergeDailyRows, parseCdxJson,
} from "../src/ingest/cdx.js";
import type { Capture } from "../src/ingest/types.js";

describe("CDX URLs", () => {
  it("asks for 200 pages and redirects in two queries, each collapsed to one row per day in the range", () => {
    const { pages, redirects } = buildCdxUrls("stripe.com", "2019-01", "2019-06");
    for (const raw of [pages, redirects]) {
      const u = new URL(raw);
      expect(u.searchParams.get("from")).toBe("201901");
      expect(u.searchParams.get("to")).toBe("201906");
      expect(u.searchParams.get("collapse")).toBe("timestamp:8");
      expect(u.searchParams.get("fl")).toBe("timestamp,original,digest,statuscode,mimetype");
    }
    // A per-day collapse over a mixed 200+3xx filter keeps the day's first row, often the 301: pages must be asked alone.
    expect(new URL(pages).searchParams.getAll("filter")).toEqual(["statuscode:200", "mimetype:text/html"]);
    expect(new URL(redirects).searchParams.getAll("filter")).toEqual([`statuscode:${CDX_REDIRECT_STATUS_FILTER}`]);
    expect(CDX_REDIRECT_STATUS_FILTER).toBe("^30[1278]$");
  });
  it("first-capture and history queries share the same fields and filter", () => {
    const u = new URL(buildFirstCaptureUrl("stripe.com"));
    expect(u.searchParams.get("limit")).toBe(String(FIRST_CAPTURE_CANDIDATES));
    expect(u.searchParams.has("from")).toBe(false);
    expect(u.searchParams.get("collapse")).toBe("digest");
    expect(u.searchParams.getAll("filter")).toEqual([`statuscode:${CDX_STATUS_FILTER}`]);
    const h = new URL(buildHistoryUrl("stripe.com"));
    expect(h.searchParams.get("fl")).toBe("timestamp,original,digest,statuscode,mimetype");
    expect(h.searchParams.getAll("filter")).toEqual([`statuscode:${CDX_STATUS_FILTER}`]);
    expect(CDX_STATUS_FILTER).toBe("^(200|30[1278])$");
  });
});

describe("mergeDailyRows", () => {
  const row = (timestamp: string, status: number, digest = timestamp): Capture => ({ timestamp, original: "https://nintendo.co.jp/", digest, status });
  it("keeps the 200 row of a day whose first capture was a 301, and fills page-less days with their redirect", () => {
    // nintendo.co.jp 2016-12: the redirect query's first row each day is the http->https 301; the page query has four 200 days.
    const pages = [row("20161209101500", 200), row("20161217080000", 200), row("20161222120000", 200), row("20161229230000", 200)];
    const redirects = [row("20161209000100", 301), row("20161210000100", 301), row("20161217000100", 301), row("20161222000100", 302), row("20161229000100", 301)];
    const merged = mergeDailyRows(pages, redirects);
    expect(merged.map((c) => [c.timestamp, c.status])).toEqual([
      ["20161209101500", 200], ["20161210000100", 301], ["20161217080000", 200], ["20161222120000", 200], ["20161229230000", 200],
    ]);
    expect(merged.filter((c) => c.status === 200)).toHaveLength(4);
  });
  it("is one row per day, oldest first, whatever order the inputs come in", () => {
    const merged = mergeDailyRows([row("20240103000000", 200), row("20240101000000", 200)], [row("20240102000000", 307), row("20240102120000", 308)]);
    expect(merged.map((c) => c.timestamp)).toEqual(["20240101000000", "20240102000000", "20240103000000"]);
    expect(merged[1].status).toBe(307);
  });
});

describe("isReusableRangeCache", () => {
  it("refuses the lossy mixed 200+3xx cache and keeps split and original 200-only caches", () => {
    const mixed = buildHistoryUrl("nintendo.co.jp").replace("collapse=timestamp%3A6", "collapse=timestamp%3A8");
    expect(isReusableRangeCache({ query: mixed })).toBe(false);
    const { pages, redirects } = buildCdxUrls("nintendo.co.jp", "2012-01", "2026-10");
    expect(isReusableRangeCache({ query: pages, redirectQuery: redirects })).toBe(true);
    expect(isReusableRangeCache({ query: "https://web.archive.org/cdx/search/cdx?url=airbnb.com&output=json&collapse=timestamp%3A8&fl=timestamp%2Coriginal%2Cdigest&filter=statuscode:200&filter=mimetype:text/html" })).toBe(true);
  });
});

describe("parseCdxJson", () => {
  it("handles empty bodies and header-only results", () => {
    expect(parseCdxJson("")).toEqual([]);
    expect(parseCdxJson("[]")).toEqual([]);
    expect(parseCdxJson('[["timestamp","original","digest"]]')).toEqual([]);
  });
  it("maps rows by header name and keeps old caches without status readable", () => {
    const body = '[["original","timestamp","digest"],["http://www.stripe.com:80/","19961218234205","ZD2B"]]';
    expect(parseCdxJson(body)).toEqual([{ timestamp: "19961218234205", original: "http://www.stripe.com:80/", digest: "ZD2B" }]);
  });
  it("keeps 200 HTML rows and every redirect row, drops 200 rows of other types", () => {
    const body = JSON.stringify([
      ["timestamp", "original", "digest", "statuscode", "mimetype"],
      ["20240101000000", "https://example.jp/", "A", "200", "text/html"],
      ["20240102000000", "https://example.jp/", "B", "200", "application/xhtml+xml"],
      ["20240103000000", "https://example.jp/", "C", "200", "text/plain"],
      ["20240104000000", "https://example.jp/", "D", "200", "application/json"],
      ["20240105000000", "https://example.jp/", "E", "301", "unk"],
      ["20240106000000", "https://example.jp/", "F", "302", "text/html"],
      ["20240107000000", "https://example.jp/", "G", "307", "-"],
      ["20240108000000", "https://example.jp/", "H", "404", "text/html"],
    ]);
    const rows = parseCdxJson(body);
    expect(rows.map((r) => r.digest)).toEqual(["A", "B", "E", "F", "G"]);
    expect(rows.map((r) => r.status)).toEqual([200, 200, 301, 302, 307]);
  });
  it("accepts a mimetype with parameters and odd casing", () => {
    const body = JSON.stringify([
      ["timestamp", "original", "digest", "statuscode", "mimetype"],
      ["20240101000000", "https://example.ru/", "A", "200", "Text/HTML; charset=windows-1251"],
    ]);
    expect(parseCdxJson(body)).toHaveLength(1);
  });
});
