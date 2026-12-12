import { describe, expect, it } from "vitest";
import { bootstrapByGroup, mcnemarExact, quantile, seededRandom, seededSample, seedFrom, wilson } from "../src/util/stats.js";

describe("seeded PRNG", () => {
  it("repeats a sequence for one seed, string or number, and differs across seeds", () => {
    const a = seededRandom("seed-a"), b = seededRandom("seed-a"), c = seededRandom("seed-b");
    const xa = Array.from({ length: 8 }, a), xb = Array.from({ length: 8 }, b), xc = Array.from({ length: 8 }, c);
    expect(xa).toEqual(xb);
    expect(xa).not.toEqual(xc);
    expect(xa.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(seedFrom("seed-a")).toBe(seedFrom("seed-a"));
    expect(Array.from({ length: 3 }, seededRandom(7))).toEqual(Array.from({ length: 3 }, seededRandom(7)));
  });
  it("samples k distinct items in their original order, the same for the same seed", () => {
    const items = Array.from({ length: 40 }, (_, i) => i);
    const s = seededSample(items, 6, "x");
    expect(s).toHaveLength(6);
    expect(new Set(s).size).toBe(6);
    expect([...s].sort((a, b) => a - b)).toEqual(s);
    expect(seededSample(items, 6, "x")).toEqual(s);
    expect(seededSample(items, 99, "x")).toEqual(items);
    expect(seededSample(items, 0, "x")).toEqual([]);
  });
});

describe("wilson", () => {
  it("matches the textbook interval and stays inside 0..1 at the edges", () => {
    const w = wilson(8, 10)!;
    expect(w.rate).toBe(0.8);
    expect(w.low).toBeCloseTo(0.4902, 3);
    expect(w.high).toBeCloseTo(0.9433, 3);
    const zero = wilson(0, 10)!;
    expect(zero.low).toBe(0);
    expect(zero.high).toBeCloseTo(0.2775, 3);
    expect(wilson(10, 10)!.high).toBeCloseTo(1, 10);
    expect(wilson(10, 10)!.high).toBeLessThanOrEqual(1);
  });
  it("has no interval for no cells", () => {
    expect(wilson(0, 0)).toBeUndefined();
  });
});

describe("mcnemarExact", () => {
  it("is the two-sided binomial tail on the discordant pairs", () => {
    expect(mcnemarExact(0, 0).pValue).toBe(1);
    expect(mcnemarExact(1, 9).pValue).toBeCloseTo((2 * 11) / 1024, 10);
    expect(mcnemarExact(9, 1).pValue).toBeCloseTo((2 * 11) / 1024, 10);
    expect(mcnemarExact(5, 5).pValue).toBe(1);
    expect(mcnemarExact(0, 6).pValue).toBeCloseTo(2 / 64, 10);
  });
  it("does not underflow with many discordant pairs", () => {
    // 0.5 ** 1240 is 0 in floating point: a linear-space tail would report p = 0.
    const p = mcnemarExact(600, 640).pValue;
    expect(p).toBeGreaterThan(0.2);
    expect(p).toBeLessThan(0.35);
  });
});

describe("bootstrapByGroup", () => {
  it("resamples whole groups, so a month's cells move together", () => {
    // Nine right cells in one month, one wrong cell in another: a resample is either month twice or one of each.
    const items = [...Array.from({ length: 9 }, () => ({ g: "m1", v: 1 })), { g: "m2", v: 0 }];
    const mean = (xs: readonly { v: number }[]) => (xs.length ? xs.reduce((a, x) => a + x.v, 0) / xs.length : undefined);
    const r = bootstrapByGroup(items, (x) => x.g, mean, { seed: "g", iterations: 2000 })!;
    expect(r.estimate).toBeCloseTo(0.9);
    expect(r.groups).toBe(2);
    // Drawing m2 twice (a quarter of resamples) gives 0; per-cell resampling would almost never get below 0.5.
    expect(r.low).toBe(0);
    expect(r.high).toBe(1);
  });
  it("is reproducible for a seed and counts resamples with nothing to measure", () => {
    const items = [{ g: "a", v: 1 }, { g: "b", v: 0 }, { g: "c", v: 1 }];
    const stat = (xs: readonly { g: string; v: number }[]) => (xs.some((x) => x.g === "a") ? xs.reduce((s, x) => s + x.v, 0) / xs.length : undefined);
    const one = bootstrapByGroup(items, (x) => x.g, stat, { seed: 3, iterations: 300 })!;
    const two = bootstrapByGroup(items, (x) => x.g, stat, { seed: 3, iterations: 300 })!;
    expect(one).toEqual(two);
    expect(one.undefinedResamples).toBeGreaterThan(0);
    expect(bootstrapByGroup([], () => "x", () => undefined, { seed: 1 })).toBeUndefined();
  });
  it("interpolates quantiles", () => {
    expect(quantile([0, 10], 0.5)).toBe(5);
    expect(quantile([1, 2, 3, 4], 0)).toBe(1);
    expect(quantile([1, 2, 3, 4], 1)).toBe(4);
  });
});
