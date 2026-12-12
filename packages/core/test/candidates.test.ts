import { describe, expect, it } from "vitest";
import { gapReason, type RecheckFailure, redoPlan, tryCandidates, type CandidateHooks } from "../src/ingest/candidates.js";
import type { PrecheckResult } from "../src/ingest/precheck.js";
import type { Attempt, Capture, SnapshotMeta } from "../src/ingest/types.js";

const row = (timestamp: string, status = 200, digest = timestamp): Capture => ({ timestamp, original: "https://example.jp/", digest, status });
const okAttempt = (c: Capture): Attempt => ({ timestamp: c.timestamp, digest: c.digest, archiveUrl: `https://web.archive.org/web/${c.timestamp}if_/${c.original}`, result: "ok", ms: 1 });
const brokenAttempt = (c: Capture): Attempt => ({ ...okAttempt(c), result: "broken", reason: "blank_page" });

/** Hooks that record every render and answer from tables keyed by timestamp. */
function hooks(opts: { resolve?: Record<string, string>; broken?: string[]; rejected?: string[] } = {}) {
  const rendered: string[] = [];
  const h: CandidateHooks = {
    precheck: async (c): Promise<PrecheckResult & { ms: number }> => {
      if (opts.rejected?.includes(c.timestamp)) return { ok: false, reason: "bot wall", gapReason: "bot_wall", ms: 1 };
      const to = opts.resolve?.[c.timestamp];
      return to ? { ok: true, resolved: { timestamp: to, original: "https://www.example.jp/ja-jp/", digest: "", status: 200, via: c.timestamp }, ms: 1 } : { ok: true, ms: 1 };
    },
    render: async (c) => {
      rendered.push(c.timestamp);
      return opts.broken?.includes(c.timestamp) ? brokenAttempt(c) : okAttempt(c);
    },
  };
  return { h, rendered };
}

describe("tryCandidates", () => {
  it("renders candidates in order until one is ok", async () => {
    const { h, rendered } = hooks({ broken: ["20240115000000"] });
    const run = await tryCandidates("2024-01", [row("20240115000000"), row("20240110000000"), row("20240120000000")], h);
    expect(rendered).toEqual(["20240115000000", "20240110000000"]);
    expect(run.picked?.capture.timestamp).toBe("20240110000000");
  });
  it("skips the previously picked capture of a recaptured month and lands on another day", async () => {
    const { h, rendered } = hooks();
    const run = await tryCandidates("2024-01", [row("20240115000000"), row("20240110000000")], h, { skip: ["20240115000000"] });
    expect(rendered).toEqual(["20240110000000"]);
    expect(run.picked?.capture.timestamp).toBe("20240110000000");
  });
  it("skips a redirect row that resolves to the previously picked capture", async () => {
    const { h, rendered } = hooks({ resolve: { "20240115000000": "20240114235300", "20240112000000": "20240111080000" } });
    const run = await tryCandidates("2024-01", [row("20240115000000", 301, "R"), row("20240112000000", 301, "R")], h, { skip: ["20240114235300"] });
    expect(rendered).toEqual(["20240111080000"]);
    expect(run.picked?.capture).toMatchObject({ timestamp: "20240111080000", digest: "" });
  });
  it("never renders one target twice when two redirect rows resolve to it (attempt 1 broken, the next lands elsewhere)", async () => {
    const { h, rendered } = hooks({
      resolve: { "20240115000000": "20240114235300", "20240113000000": "20240114235300", "20240118000000": "20240118090000" },
      broken: ["20240114235300"],
    });
    const run = await tryCandidates("2024-01", [row("20240115000000", 301, "R1"), row("20240113000000", 302, "R2"), row("20240118000000", 301, "R3")], h);
    expect(rendered).toEqual(["20240114235300", "20240118090000"]);
    expect(run.attempts.filter((a) => a.timestamp === "20240114235300")).toHaveLength(1);
    expect(run.picked?.capture.timestamp).toBe("20240118090000");
  });
  it("records prior attempts first and counts them as tried", async () => {
    const { h, rendered } = hooks();
    const prior: Attempt = { ...brokenAttempt(row("20240115000000")), reason: "error_page", detail: "recheck: application error" };
    const run = await tryCandidates("2024-01", [row("20240115000000")], h, { prior: [prior] });
    expect(rendered).toEqual([]);
    expect(run.picked).toBeUndefined();
    expect(run.attempts).toEqual([prior]);
    expect(gapReason(run.attempts)).toBe("error_page");
  });
  it("records pre-check rejections as skipped attempts with their gap reason", async () => {
    const { h } = hooks({ rejected: ["20240115000000"], broken: ["20240110000000"] });
    const run = await tryCandidates("2024-01", [row("20240115000000"), row("20240110000000")], h);
    expect(run.attempts.map((a) => [a.result, a.reason])).toEqual([["skipped", "bot_wall"], ["broken", "blank_page"]]);
    expect(gapReason(run.attempts)).toBe("blank_page"); // a render failure says more than a pre-check
    expect(gapReason(run.attempts.slice(0, 1))).toBe("bot_wall");
    expect(gapReason([])).toBe("no_capture");
  });
  it("makes a month retryable when any capture could not be judged for archive trouble (#5)", () => {
    const trouble: Attempt = { ...brokenAttempt(row("20240115000000")), result: "error", reason: "archive_error", detail: "archive 503" };
    expect(gapReason([trouble, brokenAttempt(row("20240110000000"))])).toBe("archive_error");
    expect(gapReason([brokenAttempt(row("20240110000000")), trouble])).toBe("archive_error");
  });
});

describe("redoPlan", () => {
  const meta = (status: "ok" | "gap"): SnapshotMeta => ({
    month: "2024-01", status, viewport: { width: 1440, height: 900 }, renderedAt: "2026-10-01T00:00:00Z", attempts: [],
    picked: status === "ok" ? { timestamp: "20240115000000", digest: "D", archiveUrl: "https://web.archive.org/web/20240115000000if_/https://example.jp/" } : undefined,
  });
  const failure: RecheckFailure = { month: "2024-01", timestamp: "20240115000000", reason: "error_page", detail: "application error" };
  it("--force re-renders the same capture", () => {
    expect(redoPlan("2024-01", meta("ok"), { force: new Set(["2024-01"]) })).toEqual({ redo: true, skip: [], prior: [], keepOnGap: false });
    expect(redoPlan("2024-02", meta("ok"), { force: new Set(["2024-01"]) }).redo).toBe(false);
  });
  it("a rerender renders the same capture again and keeps the old one if that fails; a gap has nothing to keep", () => {
    expect(redoPlan("2024-01", meta("ok"), { rerender: new Set(["2024-01"]) })).toEqual({ redo: true, skip: [], prior: [], keepOnGap: true });
    expect(redoPlan("2024-01", meta("gap"), { rerender: new Set(["2024-01"]) })).toEqual({ redo: true, skip: [], prior: [], keepOnGap: false });
    expect(redoPlan("2024-02", meta("ok"), { rerender: new Set(["2024-01"]) }).redo).toBe(false);
  });
  it("a suspect recapture skips the old pick and keeps it when nothing else renders", () => {
    expect(redoPlan("2024-01", meta("ok"), { recapture: new Set(["2024-01"]) })).toEqual({ redo: true, skip: ["20240115000000"], prior: [], keepOnGap: true });
  });
  it("a failed recheck skips the old pick, records why, and becomes a gap when nothing else renders", () => {
    const r = redoPlan("2024-01", meta("ok"), { rechecked: new Map([["2024-01", failure]]), recapture: new Set(["2024-01"]) });
    expect(r).toMatchObject({ redo: true, skip: ["20240115000000"], keepOnGap: false });
    expect(r.prior).toEqual([expect.objectContaining({ timestamp: "20240115000000", result: "broken", reason: "error_page", detail: "recheck: application error" })]);
  });
  it("has nothing to skip for a month that is not an ok capture", () => {
    expect(redoPlan("2024-01", meta("gap"), { recapture: new Set(["2024-01"]) })).toEqual({ redo: true, skip: [], prior: [], keepOnGap: false });
    expect(redoPlan("2024-01", null, { recapture: new Set(["2024-01"]) }).skip).toEqual([]);
  });
});
