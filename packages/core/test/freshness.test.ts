import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadCaptures, rangeCacheFresh } from "../src/ingest/cdx.js";
import { INDEX_LAG_DAYS, monthSettlesAt } from "../src/ingest/months.js";
import { isMetaDone, retryableGap } from "../src/ingest/store.js";
import type { Attempt, SnapshotMeta } from "../src/ingest/types.js";
import { PACE_MS } from "../src/util/pace.js";

describe("monthSettlesAt", () => {
  it("is the month's close plus the index lag, across a year end", () => {
    expect(INDEX_LAG_DAYS).toBe(14);
    expect(monthSettlesAt("2026-10").toISOString()).toBe("2026-11-15T00:00:00.000Z");
    expect(monthSettlesAt("2026-12").toISOString()).toBe("2027-01-15T00:00:00.000Z");
  });
});

describe("rangeCacheFresh (#12)", () => {
  const at = (iso: string) => new Date(iso);
  it("never expires a cache fetched after its newest month settled", () => {
    expect(rangeCacheFresh("2026-11-16T00:00:00Z", "2026-10", at("2027-06-01T00:00:00Z"))).toBe(true);
    expect(rangeCacheFresh("2026-10-30T00:00:00Z", "2026-07", at("2027-06-01T00:00:00Z"))).toBe(true);
  });
  it("reuses a cache of an unsettled month for a day, then asks again", () => {
    expect(rangeCacheFresh("2027-01-03T08:00:00Z", "2027-01", at("2027-01-03T20:00:00Z"))).toBe(true);
    expect(rangeCacheFresh("2027-01-03T08:00:00Z", "2027-01", at("2027-01-05T08:00:00Z"))).toBe(false);
  });
  it("asks again on the first run after the month settles, however young the cache", () => {
    expect(rangeCacheFresh("2027-02-14T23:00:00Z", "2027-01", at("2027-02-15T01:00:00Z"))).toBe(false);
  });
  it("refuses a cache with no readable fetch time", () => {
    expect(rangeCacheFresh("", "2019-01", at("2027-01-01T00:00:00Z"))).toBe(false);
  });
});

describe("loadCaptures (#12)", () => {
  let root: string;
  const pace = PACE_MS["web.archive.org"];
  const cdxBody = (rows: [string, number][]) => JSON.stringify([["timestamp", "original", "digest", "statuscode", "mimetype"], ...rows.map(([ts, st]) => [ts, "https://example.com/", `D${ts}`, String(st), st === 200 ? "text/html" : "unk"])]);
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "brandlore-cdx-")); PACE_MS["web.archive.org"] = 0; });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); PACE_MS["web.archive.org"] = pace; vi.unstubAllGlobals(); });

  const cache = (fetchedAt: string) => ({
    host: "example.com", from: "201901", to: "202701", query: "q", redirectQuery: "r", fetchedAt,
    captures: [{ timestamp: "20190115000000", original: "https://example.com/", digest: "A", status: 200 }],
  });

  it("asks again over the union of both ranges when the cache predates the newest month settling", async () => {
    const path = join(root, "cdx.json");
    await writeFile(path, JSON.stringify(cache("2027-01-03T08:00:00Z")));
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      return new Response(url.includes("statuscode:200") ? cdxBody([["20190115000000", 200], ["20270120000000", 200]]) : cdxBody([]), { status: 200 });
    }));
    const captures = await loadCaptures({ host: "example.com", fromMonth: "2024-01", toMonth: "2027-01", cachePath: path, now: new Date("2027-01-20T00:00:00Z") });
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("from=201901");
    expect(urls[0]).toContain("to=202701");
    // The newest month's capture arrived; the answer is cut to the range asked for.
    expect(captures.map((c) => c.timestamp)).toEqual(["20270120000000"]);
    const written = JSON.parse(await readFile(path, "utf8"));
    expect(written).toMatchObject({ from: "201901", to: "202701", fetchedAt: "2027-01-20T00:00:00.000Z" });
    expect(written.captures).toHaveLength(2);
  });

  it("reuses a fresh cache without a request", async () => {
    const path = join(root, "cdx.json");
    await writeFile(path, JSON.stringify(cache("2027-01-03T08:00:00Z")));
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const captures = await loadCaptures({ host: "example.com", fromMonth: "2019-01", toMonth: "2027-01", cachePath: path, now: new Date("2027-01-03T12:00:00Z") });
    expect(fetch).not.toHaveBeenCalled();
    expect(captures).toHaveLength(1);
  });
});

describe("gaps recorded before the month settled (#12)", () => {
  const meta = (month: string, renderedAt: string, attempts: Attempt[] = [], reason: SnapshotMeta["reason"] = "no_capture"): SnapshotMeta => ({ month, status: "gap", reason, attempts, viewport: { width: 1440, height: 900 }, renderedAt });
  const skipped: Attempt = { timestamp: "20270102000000", digest: "D", archiveUrl: "u", result: "skipped", reason: "precheck", detail: "1557 bytes", ms: 1 };
  const rendered: Attempt = { ...skipped, result: "broken", reason: "blank_page" };

  it("retries a no_capture gap written in the month's first week", () => {
    expect(retryableGap(meta("2027-01", "2027-01-03T08:00:00Z"))).toBe("unsettled");
    expect(isMetaDone(meta("2027-01", "2027-01-03T08:00:00Z"), false)).toBe(false);
  });
  it("retries a gap whose every candidate failed the pre-check, but not one that rendered", () => {
    expect(isMetaDone(meta("2027-01", "2027-01-03T08:00:00Z", [skipped], "precheck"), false)).toBe(false);
    expect(isMetaDone(meta("2027-01", "2027-01-03T08:00:00Z", [skipped, rendered], "blank_page"), false)).toBe(true);
  });
  it("keeps a no_capture gap final once it was recorded after the month settled", () => {
    expect(retryableGap(meta("2027-01", "2027-02-16T00:00:00Z"))).toBeUndefined();
    expect(isMetaDone(meta("2019-02", "2026-10-29T13:02:17.265Z"), false)).toBe(true);
    expect(isMetaDone(meta("2019-02", "2026-10-29T13:02:17.265Z"), true)).toBe(false);
  });
});
