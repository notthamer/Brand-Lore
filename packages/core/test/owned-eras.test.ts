import { describe, expect, it } from "vitest";
import { ownedEras } from "../src/history/assemble.js";
import type { ErasFile } from "../src/detect/run.js";

// A previous owner's pages are not the brand's chapters: a persisting ownership change detect confirmed (medium or high)
// starts the brand's own run. Synthetic eras, no real brand.
const era = (start: string, end: string, extra: Record<string, unknown> = {}) => ({ id: 0, start, end, months: [start, end], changes: [], openingScore: 0, representative: {}, insights: [], ...extra });
const file = (eras: ReturnType<typeof era>[], lists: Partial<Record<"transients" | "minor" | "repositionings" | "brokenMonths", { month: string }[]>> = {}) =>
  ({ eras, transients: [], minor: [], repositionings: [], brokenMonths: [], ...lists }) as unknown as ErasFile;
const owner = (start: string, end: string, confidence: string) => era(start, end, { changeType: "ownership_change", ownerChange: true, confidence, openingScore: 0.6, changes: [{ component: "type" }], verdict: { verdict: "different_site" } });

describe("ownedEras", () => {
  it("leaves a file without an ownership change untouched", () => {
    const f = file([era("2015-01", "2016-01"), era("2016-04", "2020-01", { changeType: "rebrand", confidence: "high" })]);
    const o = ownedEras(f);
    expect(o.ownerFrom).toBeNull(); expect(o.eras).toBe(f);
  });
  it("cuts the eras before a confirmed ownership change and makes it era I with no opening boundary", () => {
    const f = file([era("2013-01", "2014-01"), owner("2022-01", "2023-01", "medium"), era("2023-04", "2026-01", { changeType: "rebrand", confidence: "high" })],
      { transients: [{ month: "2013-07" }, { month: "2024-01" }], minor: [{ month: "2013-10" }], repositionings: [{ month: "2014-01" }, { month: "2025-01" }], brokenMonths: [{ month: "2013-04" }] });
    const o = ownedEras(f);
    expect(o.ownerFrom).toBe("2022-01"); expect(o.lastPrevious).toBe("2014-01");
    expect(o.eras.eras.map((e) => e.start)).toEqual(["2022-01", "2023-04"]);
    expect(o.eras.eras.map((e) => e.id)).toEqual([1, 2]);
    const first = o.eras.eras[0] as unknown as Record<string, unknown>;
    expect(first.changeType).toBeUndefined(); expect(first.verdict).toBeUndefined(); expect(first.openingScore).toBe(0); expect(first.changes).toEqual([]);
    for (const k of ["transients", "minor", "repositionings", "brokenMonths"] as const) for (const x of o.eras[k] as { month: string }[]) expect(x.month >= "2022-01").toBe(true);
    expect(o.eras.transients).toHaveLength(1); expect(o.eras.repositionings).toHaveLength(1);
  });
  it("keeps the eras when the ownership change is only low confidence, or is the first era", () => {
    expect(ownedEras(file([era("2013-01", "2014-01"), owner("2022-01", "2023-01", "low")])).ownerFrom).toBeNull();
    expect(ownedEras(file([owner("2022-01", "2023-01", "high"), era("2023-04", "2026-01")])).ownerFrom).toBeNull();
  });
  it("starts at the last of several ownership changes", () => {
    const o = ownedEras(file([era("2012-01", "2013-01"), owner("2015-01", "2016-01", "medium"), owner("2020-01", "2021-01", "high"), era("2021-04", "2026-01")]));
    expect(o.ownerFrom).toBe("2020-01"); expect(o.eras.eras).toHaveLength(2);
  });
});
