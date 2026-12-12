import { describe, expect, it, vi } from "vitest";
import { ownerEvidence } from "../src/detect/run.js";
import { snapshotAdmits } from "../src/detect/series.js";
import { lostItsStyles } from "../src/ingest/checks.js";
import { RetryableError, withBackoff } from "../src/util/backoff.js";
import { CSS_WAITS_MS, recoverStylesheets } from "../src/ingest/render.js";

const U = (n: number) => `https://web.archive.org/web/20260101000000cs_/https://brand.test/${n}.css`;
const css = () => new Response("a{color:red}", { status: 200, headers: { "content-type": "text/css" } });
const refuse = (status: number) => new Response("no", { status });
function run(urls: string[], answer: (url: string, n: number) => Response | Error) {
  const failed = new Map<string, number | string>(urls.map((u) => [u, 429])), raw: never[] = [], waits: number[] = [];
  let n = 0;
  const page = { addStyleTag: vi.fn(async () => ({}) as never) };
  const done = recoverStylesheets(page, failed, raw, {
    fetch: async (u) => { const r = answer(u, n++); if (r instanceof Error) throw r; return r; },
    sleep: async (ms) => { waits.push(ms); },
  });
  return done.then(() => ({ failed, raw, waits, calls: n, page }));
}

describe("recoverStylesheets", () => {
  it("waits out a throttled archive, then loads the sheet", async () => {
    const r = await run([U(1)], (_, n) => (n < 2 ? refuse(429) : css()));
    expect(r.waits).toEqual(CSS_WAITS_MS.slice(0, 2));
    expect(r.failed.size).toBe(0);
    expect(r.raw).toHaveLength(1);
  });
  it("shares the waits between a page's sheets and leaves the status behind", async () => {
    const r = await run([U(1), U(2), U(3)], () => refuse(503));
    expect(r.waits).toEqual(CSS_WAITS_MS);
    expect([...r.failed.values()]).toEqual([503, 503, 503]);
  });
  it("does not wait for a sheet the archive never kept", async () => {
    const r = await run([U(1)], () => refuse(404));
    expect(r.waits).toEqual([]);
    expect(r.calls).toBe(2);
    expect(r.failed.get(U(1))).toBe(404);
  });
  it("tries a dropped connection once more", async () => {
    const r = await run([U(1)], (_, n) => (n === 0 ? new Error("reset") : css()));
    expect(r.failed.size).toBe(0);
  });
});

describe("ownerEvidence", () => {
  it("takes the web search's word only when the identity step left nothing", () => {
    expect(ownerEvidence(null, { earlierOwner: true })).toEqual({ previousOwner: true });
    expect(ownerEvidence({ previousOwner: false }, { earlierOwner: true })).toEqual({ previousOwner: false });
    expect(ownerEvidence(null, { earlierOwner: false })).toBeNull();
    expect(ownerEvidence(undefined, undefined)).toBeNull();
  });
});

describe("withBackoff", () => {
  it("stops at the error's own limit when that is lower than the caller's", async () => {
    let n = 0;
    await expect(withBackoff(async () => { n++; throw new RetryableError("archive 429", 429, 2); }, { attempts: 6, baseMs: 1 })).rejects.toThrow("archive 429");
    expect(n).toBe(2);
  });
});

describe("a page that lost most of its stylesheets", () => {
  const meta = (f: object) => ({ status: "ok", attempts: [{ result: "ok", facts: { stylesheetLinks: 4, ...f } }] });
  it("is judged on its own sheets: an older record's toolbar sheets are taken off", () => {
    expect(lostItsStyles({ stylesheetLinks: 4, cssOk: 3, cssFailed: 3 }, 2)).toBe(true); // really 1 loaded of 4
    expect(lostItsStyles({ stylesheetLinks: 4, cssOk: 3, cssFailed: 3 }, 0)).toBe(false); // no toolbar sheets stored: 3 of 6
    expect(lostItsStyles({ stylesheetLinks: 4, cssOk: 3, cssFailed: 3, cssArchive: 2 }, 2)).toBe(false); // a new record never counted them
  });
  it("is not called on one failed link when the page loads its styles by script", () => {
    expect(lostItsStyles({ stylesheetLinks: 1, cssOk: 3, cssFailed: 1 }, 2)).toBe(false);
    expect(lostItsStyles({ stylesheetLinks: 4, cssOk: 4, cssFailed: 4 }, 0)).toBe(false);
    expect(lostItsStyles({ stylesheetLinks: 0, cssOk: 0, cssFailed: 0 })).toBe(false);
    expect(lostItsStyles(undefined)).toBe(false);
  });
  it("stays out of the series, so it opens no era and names no new owner", () => {
    expect(snapshotAdmits(meta({ cssOk: 3, cssFailed: 3 }), 2)).toEqual({ ok: false, reason: "damaged: 3 of its stylesheets failed" });
    expect(snapshotAdmits(meta({ cssOk: 5, cssFailed: 1 }), 2).ok).toBe(true);
    expect(snapshotAdmits({ status: "ok", attempts: [{ result: "broken", facts: { stylesheetLinks: 4, cssOk: 0, cssFailed: 4 } }, { result: "ok", facts: { stylesheetLinks: 4, cssOk: 4, cssFailed: 0 } }] }).ok).toBe(true);
  });
});
