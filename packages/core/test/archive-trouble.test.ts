import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attemptCapture, ingestMonth, runMonth } from "../src/ingest/run.js";
import { loadFirstCapture } from "../src/ingest/cdx.js";
import { PACE_MS } from "../src/util/pace.js";
import { access } from "node:fs/promises";
import { precheckCapture, type Fetcher } from "../src/ingest/precheck.js";
import { archiveErrorDays, BrandStore, isMetaDone, MAX_ARCHIVE_ERROR_DAYS, retryableGap } from "../src/ingest/store.js";
import type { RenderResult } from "../src/ingest/render.js";
import type { Capture, MonthPlan, RenderFacts, SnapshotMeta } from "../src/ingest/types.js";

const healthy: RenderFacts = {
  httpStatus: 200,
  finalUrl: "https://web.archive.org/web/20240115000000if_/https://example.com/",
  title: "Example - Home",
  bodyTextSample: "Example builds tools for teams of every size.",
  visibleTextLength: 4200,
  stylesheetLinks: 1,
  cssOk: 1,
  cssFailed: 0,
  bodyFontFamily: "Inter, sans-serif",
  uniformFraction: 0.4,
};
const row = (timestamp: string): Capture => ({ timestamp, original: "https://example.com/", digest: timestamp, status: 200 });
const plan: MonthPlan = { month: "2024-01", candidates: [row("20240115000000"), row("20240110000000")], primary: row("20240115000000") };
const answering = (status: number): Fetcher => async () => new Response("<html><body>Service Unavailable</body></html>", { status });
const fastBackoff = { attempts: 2, baseMs: 1 };

let root: string;
let store: BrandStore;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "brandlore-trouble-")); store = new BrandStore(root); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe("archive trouble during a month (#5)", () => {
  it("a 503 or 504 at pre-check and render leaves the month retryable and feeds the breaker", async () => {
    for (const status of [503, 504]) {
      const breaker = { fail: vi.fn(async () => {}), ok: vi.fn() };
      const render = vi.fn(async (): Promise<RenderResult> => ({ facts: { ...healthy, httpStatus: status } }));
      const meta = await runMonth(plan, {
        precheck: (c) => precheckCapture(c, answering(status)),
        render: (c) => attemptCapture(render, store, "example.com", plan.month, c, fastBackoff),
      }, breaker);
      expect(meta).toMatchObject({ status: "gap", reason: "archive_error" });
      // Both candidates were rendered (the pre-check did not skip them) and each tried twice behind the backoff.
      expect(render).toHaveBeenCalledTimes(4);
      expect(breaker.fail).toHaveBeenCalledTimes(2);
      expect(breaker.ok).not.toHaveBeenCalled();
      expect(retryableGap(meta)).toBe("archive_error");
      expect(isMetaDone(meta, false)).toBe(false);
    }
  });

  it("the outage page waits behind the backoff and becomes an archive_error attempt", async () => {
    const outage = { ...healthy, title: "Wayback Machine", bodyTextSample: "The Wayback Machine is having trouble. Please try again later." };
    const render = vi.fn(async (): Promise<RenderResult> => ({ facts: outage }));
    const attempt = await attemptCapture(render, store, "example.com", plan.month, row("20240115000000"), { attempts: 3, baseMs: 1 });
    expect(render).toHaveBeenCalledTimes(3);
    expect(attempt).toMatchObject({ result: "error", reason: "archive_error" });
  });

  it("a page shot with first-screen pictures missing is read once more, and the better shot is kept", async () => {
    const shot = (imagesBroken: number, html: string): RenderResult => ({ facts: { ...healthy, settle: { ms: 1, imagesBroken, videosReady: true, stable: true } }, artifacts: { html, css: [], hero: Buffer.from(""), full: Buffer.from("") } });
    const read = async (shots: (RenderResult | Error)[]) => { let n = 0; const render = vi.fn(async (): Promise<RenderResult> => { const r = shots[Math.min(n++, shots.length - 1)]; if (r instanceof Error) throw r; return r; });
      const attempt = await attemptCapture(render, store, "example.com", plan.month, row("20240115000000"), { ...fastBackoff, reshootMs: 0 }); return { attempt, calls: render.mock.calls.length }; };
    // every picture there: one reading
    let r = await read([shot(0, "<a>")]); expect(r.calls).toBe(1); expect(r.attempt.result).toBe("ok");
    // pictures missing, there on the second reading: the second is kept
    r = await read([shot(4, "<a>"), shot(0, "<b>")]); expect(r.calls).toBe(2); expect(r.attempt.facts?.settle?.imagesBroken).toBe(0);
    // never more than one extra reading; fewer missing still wins
    r = await read([shot(4, "<a>"), shot(2, "<b>"), shot(0, "<c>")]); expect(r.calls).toBe(2); expect(r.attempt.facts?.settle?.imagesBroken).toBe(2);
    // a second reading that is no better, unreadable, or fails outright never loses the first
    r = await read([shot(2, "<a>"), shot(5, "<b>")]); expect(r.attempt).toMatchObject({ result: "ok" }); expect(r.attempt.facts?.settle?.imagesBroken).toBe(2);
    r = await read([shot(2, "<a>"), { facts: { ...healthy, httpStatus: 502 } }]); expect(r.attempt.result).toBe("ok"); expect(r.attempt.facts?.settle?.imagesBroken).toBe(2);
    r = await read([shot(2, "<a>"), new Error("net::ERR_CONNECTION_REFUSED")]); expect(r.calls).toBe(2); expect(r.attempt.result).toBe("ok");
  });

  it("an outage that clears inside the backoff renders the month ok", async () => {
    let n = 0;
    const artifacts = { html: "<html></html>", css: [], hero: Buffer.from(""), full: Buffer.from("") };
    const render = async (): Promise<RenderResult> => (n++ === 0 ? { facts: { ...healthy, httpStatus: 502 } } : { facts: healthy, artifacts });
    const breaker = { fail: vi.fn(async () => {}), ok: vi.fn() };
    const meta = await runMonth(plan, { precheck: async () => ({ ok: true, ms: 0 }), render: (c) => attemptCapture(render, store, "example.com", plan.month, c, fastBackoff) }, breaker);
    expect(meta).toMatchObject({ status: "ok", picked: { timestamp: "20240115000000" } });
    expect(n).toBe(2);
    expect(breaker.ok).toHaveBeenCalledTimes(1);
    expect(breaker.fail).not.toHaveBeenCalled();
  });
});

describe("archive_error is retried until it has failed on three different days (#5)", () => {
  const gap = (days?: string[]): SnapshotMeta => ({ month: "2024-01", status: "gap", reason: "archive_error", attempts: [], viewport: { width: 1440, height: 900 }, renderedAt: "2026-10-30T10:00:00.000Z", archiveErrorDays: days });
  it("counts distinct days, starting from an older meta's renderedAt", () => {
    expect(archiveErrorDays(null, "2026-10-31T09:00:00.000Z")).toEqual(["2026-10-31"]);
    expect(archiveErrorDays(gap(), "2026-10-31T09:00:00.000Z")).toEqual(["2026-10-30", "2026-10-31"]);
    expect(archiveErrorDays(gap(["2026-10-30"]), "2026-10-30T23:00:00.000Z")).toEqual(["2026-10-30"]);
  });
  it("stays retryable on one or two days and becomes a final gap on the third", () => {
    expect(MAX_ARCHIVE_ERROR_DAYS).toBe(3);
    expect(isMetaDone(gap(), false)).toBe(false);
    expect(isMetaDone(gap(["2026-10-29", "2026-10-30"]), false)).toBe(false);
    expect(isMetaDone(gap(["2026-10-28", "2026-10-29", "2026-10-30"]), false)).toBe(true);
    expect(isMetaDone(gap(["2026-10-28", "2026-10-29", "2026-10-30"]), true)).toBe(false);
  });
});

describe("ingestMonth", () => {
  it("puts the month in front of anything thrown, such as the breaker stopping the run (#11)", async () => {
    const run = ingestMonth(plan, store, { redo: {}, retryGaps: false, process: async () => { throw new Error("archive unreachable: 5 failures in a row"); } });
    await expect(run).rejects.toThrow(/^2024-01: archive unreachable: 5 failures in a row$/);
  });
  it("processes a retryable gap again and reuses a final one", async () => {
    const process = vi.fn(async (): Promise<SnapshotMeta> => ({ month: plan.month, status: "gap", reason: "blank_page", attempts: [], viewport: { width: 1440, height: 900 }, renderedAt: "2026-10-31T00:00:00.000Z" }));
    await store.writeMeta({ month: plan.month, status: "gap", reason: "archive_error", attempts: [], viewport: { width: 1440, height: 900 }, renderedAt: "2026-10-30T00:00:00.000Z" });
    expect(await ingestMonth(plan, store, { redo: {}, retryGaps: false, process })).toMatchObject({ cached: false, meta: { reason: "blank_page" } });
    expect(await ingestMonth(plan, store, { redo: {}, retryGaps: false, process })).toMatchObject({ cached: true, meta: { reason: "blank_page" } });
    expect(process).toHaveBeenCalledTimes(1);
  });
});

describe("loadFirstCapture under archive trouble (#5)", () => {
  const pace = PACE_MS["web.archive.org"];
  afterEach(() => { PACE_MS["web.archive.org"] = pace; vi.unstubAllGlobals(); });
  it("uses a capture the archive could not judge for this run but does not cache it forever", async () => {
    PACE_MS["web.archive.org"] = 0;
    const rows = JSON.stringify([["timestamp", "original", "digest", "statuscode", "mimetype"], ["20120115000000", "https://example.com/", "A", "200", "text/html"]]);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("/cdx/") ? new Response(rows, { status: 200 }) : new Response("busy", { status: 503 }))));
    const cachePath = join(root, "first.json");
    const capture = await loadFirstCapture({ host: "example.com", cachePath });
    expect(capture?.timestamp).toBe("20120115000000");
    await expect(access(cachePath)).rejects.toThrow();
  });
});
