import { describe, expect, it } from "vitest";
import { formatDuration, medianMs, summarisePlan } from "../src/ingest/plan.js";
import type { MonthPlan } from "../src/ingest/types.js";

const withCap = (month: string): MonthPlan => {
  const c = { timestamp: `${month.replace("-", "")}15000000`, original: "https://x.com/", digest: month };
  return { month, candidates: [c], primary: c };
};
const empty = (month: string): MonthPlan => ({ month, candidates: [] });

describe("medianMs", () => {
  it("is null for no samples", () => expect(medianMs([])).toBeNull());
  it("ignores throttle stalls that would wreck a mean", () => {
    expect(medianMs([18000, 19000, 20000, 6_600_000, 21000])).toBe(20000);
  });
  it("averages the middle pair for even counts", () => expect(medianMs([10, 30])).toBe(20));
});

describe("summarisePlan", () => {
  const monthPlans = [withCap("2019-01"), empty("2019-02"), withCap("2019-03"), withCap("2019-04")];
  it("separates never-captured months from cached ones and estimates the rest", () => {
    const s = summarisePlan({ monthPlans, done: new Set(["2019-01"]), perRenderMs: 20_000, concurrency: 2 });
    expect(s).toMatchObject({ months: 4, withCapture: 3, noCapture: ["2019-02"], alreadyDone: 1, toRender: 2, concurrency: 2 });
    expect(s.estimateMs).toBe(20_000);
  });
  it("does not count a settled no-capture gap as done work", () => {
    const s = summarisePlan({ monthPlans, done: new Set(["2019-02"]), perRenderMs: 20_000, concurrency: 1 });
    expect(s.alreadyDone).toBe(0);
    expect(s.toRender).toBe(3);
    expect(s.estimateMs).toBe(60_000);
  });
  it("treats concurrency below one as one", () => {
    expect(summarisePlan({ monthPlans, done: new Set(), perRenderMs: 1000, concurrency: 0 }).estimateMs).toBe(3000);
  });
});

describe("formatDuration", () => {
  it("picks sensible units", () => {
    expect(formatDuration(42_000)).toBe("42s");
    expect(formatDuration(13 * 60_000)).toBe("~13 min");
    expect(formatDuration(2.5 * 3_600_000)).toBe("~2.5 h");
  });
});
