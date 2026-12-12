import { describe, expect, it } from "vitest";
import { KEYWORD_BEZIERS, keyframeKey, parseDurationMs, parseEasing, parseTransition, splitTopLevel } from "../src/extract/motionparse.js";
import { durationStats } from "../src/extract/motion.js";

describe("parseDurationMs", () => {
  it("reads seconds as seconds: 0.08s is 80 ms, never 0.08", () => {
    expect(parseDurationMs("0.08s")).toBe(80);
    expect(parseDurationMs(".3s")).toBe(300);
    expect(parseDurationMs(" 2S ")).toBe(2000);
  });
  it("reads milliseconds, a bare zero, and a number as milliseconds already", () => {
    expect(parseDurationMs("150ms")).toBe(150);
    expect(parseDurationMs("0")).toBe(0);
    expect(parseDurationMs(160)).toBe(160);
  });
  it("rounds float noise to a thousandth of a millisecond", () => {
    expect(parseDurationMs("0.451754s")).toBe(451.754);
    expect(parseDurationMs("0.858333s")).toBe(858.333);
  });
  it("keeps a negative delay, and rejects what is not a time", () => {
    expect(parseDurationMs("-0.2s")).toBe(-200);
    for (const v of ["auto", "var(--d)", "12", "", "1.5px", undefined, null, Number.NaN]) expect(parseDurationMs(v as string)).toBeUndefined();
  });
});

describe("parseEasing", () => {
  it("maps each keyword to its standard curve and keeps its family", () => {
    expect(parseEasing("ease")).toMatchObject({ family: "ease", bezier: [0.25, 0.1, 0.25, 1] });
    expect(parseEasing("linear")).toMatchObject({ family: "linear", bezier: [0, 0, 1, 1] });
    expect(parseEasing("ease-in")).toMatchObject({ family: "ease-in", bezier: [0.42, 0, 1, 1] });
    expect(parseEasing("ease-out")).toMatchObject({ family: "ease-out", bezier: [0, 0, 0.58, 1] });
    expect(parseEasing("EASE-IN-OUT")).toMatchObject({ family: "ease-in-out", bezier: [0.42, 0, 0.58, 1] });
    expect(parseEasing("initial")).toMatchObject({ family: "ease" });
    // A copy, so a caller cannot mutate the table.
    parseEasing("ease")!.bezier![0] = 9;
    expect(KEYWORD_BEZIERS.ease[0]).toBe(0.25);
  });
  it("a cubic-bezier equal to a keyword's curve takes the keyword", () => {
    expect(parseEasing("cubic-bezier(0.42, 0, 0.58, 1)")?.family).toBe("ease-in-out");
    expect(parseEasing("cubic-bezier(0,0,1,1)")?.family).toBe("linear");
    expect(parseEasing("cubic-bezier(.25,.1,.25,1)")?.family).toBe("ease");
  });
  it("classifies other curves by shape, whatever spacing or case they are written in", () => {
    expect(parseEasing("Cubic-Bezier( .4 , 0 , .2 , 1 )")).toMatchObject({ family: "ease-in-out", bezier: [0.4, 0, 0.2, 1] });
    expect(parseEasing("cubic-bezier(0.65, 0, 0.35, 1)")?.family).toBe("ease-in-out");
    expect(parseEasing("cubic-bezier(0.25, 0.46, 0.45, 0.94)")?.family).toBe("ease-out");
    expect(parseEasing("cubic-bezier(0.16, 1, 0.3, 1)")?.family).toBe("ease-out");
    expect(parseEasing("cubic-bezier(0, 0, 0.2, 1)")?.family).toBe("ease-out");
    expect(parseEasing("cubic-bezier(0.4, 0, 1, 1)")?.family).toBe("ease-in");
    expect(parseEasing("cubic-bezier(0.3, 0.3, 0.7, 0.7)")?.family).toBe("linear");
    expect(parseEasing("cubic-bezier(0.1, 0.6, 0.9, 0.4)")?.family).toBe("custom");
  });
  it("a curve whose y leaves 0..1 is spring, with overshoot", () => {
    expect(parseEasing("cubic-bezier(0.34, 1.56, 0.64, 1)")).toMatchObject({ family: "spring", overshoot: true, bezier: [0.34, 1.56, 0.64, 1] });
    expect(parseEasing("cubic-bezier(0.68, -0.55, 0.27, 1)")?.family).toBe("spring");
    expect(parseEasing("spring(1, 100, 10, 0)")).toMatchObject({ family: "spring", bezier: null });
  });
  it("steps and the step keywords", () => {
    expect(parseEasing("steps(4)")).toMatchObject({ family: "steps", bezier: null, steps: { count: 4, position: "jump-end" } });
    expect(parseEasing("steps(2, start)")?.steps).toEqual({ count: 2, position: "jump-start" });
    expect(parseEasing("steps(3, jump-none)")?.steps).toEqual({ count: 3, position: "jump-none" });
    expect(parseEasing("step-start")?.steps).toEqual({ count: 1, position: "jump-start" });
    expect(parseEasing("step-end")?.steps).toEqual({ count: 1, position: "jump-end" });
    expect(parseEasing("steps(0)")).toBeUndefined();
  });
  it("linear(): spring when it overshoots, else by its shape; stops counted", () => {
    expect(parseEasing("linear(0, 1)")).toMatchObject({ family: "linear", stops: 2, bezier: null });
    expect(parseEasing("linear(0, 0.5 25%, 1)")?.family).toBe("ease-out");
    expect(parseEasing("linear(0, 0.1 50%, 1)")?.family).toBe("ease-in");
    expect(parseEasing("linear(0, 0.05 25%, 0.95 75%, 1)")?.family).toBe("ease-in-out");
    expect(parseEasing("linear(0, 1.2 60%, 0.95 80%, 1)")).toMatchObject({ family: "spring", overshoot: true, stops: 4 });
    expect(parseEasing("linear(0, 0.25 25% 75%, 1)")?.stops).toBe(4);
  });
  it("a value cut at a comma is truncated, never a guessed curve", () => {
    expect(parseEasing("cubic-bezier(0.33")).toMatchObject({ family: "custom", bezier: null, truncated: true });
    expect(parseEasing("steps(1")).toMatchObject({ family: "steps", truncated: true });
  });
  it("undefined for what is not a timing function", () => {
    for (const v of ["var(--ease)", "inherit", "constructor", "__proto__", "0.3s", "", "cubic-bezier(1.2, 0, 0, 1)", "cubic-bezier(0, 0, 1)", undefined]) expect(parseEasing(v)).toBeUndefined();
  });
});

describe("keyframeKey", () => {
  it("splits a reporter's 'hash (label)' into the CSS name and the label", () => {
    expect(keyframeKey("kq3vzt (slideFadeIn)")).toEqual({ css: "kq3vzt", label: "slideFadeIn" });
    expect(keyframeKey("  abcd(spin)  ")).toEqual({ css: "abcd", label: "spin" });
  });
  it("a plain name is its own key, case kept, quotes dropped", () => {
    expect(keyframeKey("fadeIn")).toEqual({ css: "fadeIn" });
    expect(keyframeKey(' "slide-up" ')).toEqual({ css: "slide-up" });
    expect(keyframeKey("pulse ()")).toEqual({ css: "pulse" });
  });
});

describe("parseTransition", () => {
  it("splits a shorthand into parts with duration, delay and easing", () => {
    const parts = parseTransition("opacity .2s ease-out, transform 150ms cubic-bezier(0, 0, .2, 1) 50ms");
    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatchObject({ property: "opacity", durationMs: 200, delayMs: 0, easing: { family: "ease-out" } });
    expect(parts[1]).toMatchObject({ property: "transform", durationMs: 150, delayMs: 50, easing: { family: "ease-out", bezier: [0, 0, 0.2, 1] } });
  });
  it("tolerates the property name and !important; no easing written means none reported; none is no parts", () => {
    expect(parseTransition("transition: 250ms;")).toEqual([{ property: "all", durationMs: 250, delayMs: 0 }]);
    expect(parseTransition("color 0.3s linear !important")[0]).toMatchObject({ property: "color", durationMs: 300, easing: { family: "linear" } });
    expect(parseTransition("none")).toEqual([]);
  });
  it("flags a part that still holds var()", () => {
    expect(parseTransition("color var(--d) var(--e)")[0]).toMatchObject({ property: "color", unresolved: true });
  });
  it("splitTopLevel keeps commas inside functions", () => {
    expect(splitTopLevel("a 1s cubic-bezier(0, 0, 1, 1), b 2s")).toEqual(["a 1s cubic-bezier(0, 0, 1, 1)", "b 2s"]);
  });
});

describe("durationStats: one motion definition", () => {
  const entries = [{ value: "0.1s", ms: 100, count: 8 }, { value: "0.16s", ms: 160, count: 88 }, { value: "0.2s", ms: 200, count: 1 }];
  it("the median is count-weighted", () => {
    const s = durationStats(entries);
    expect(s).toMatchObject({ medianMs: 160, distinct: 3, total: 97, scale: [100, 160, 200] });
    // Unweighted, the middle of the three would also be 160; this one separates the two readings.
    expect(durationStats([{ ms: 100, count: 10 }, { ms: 300, count: 1 }, { ms: 500, count: 1 }]).medianMs).toBe(100);
  });
  it("p90 is count-weighted too", () => {
    expect(durationStats([{ ms: 100, count: 9 }, { ms: 900, count: 1 }]).p90Ms).toBe(900);
    expect(durationStats([{ ms: 100, count: 18 }, { ms: 900, count: 1 }]).p90Ms).toBe(100);
  });
  it("reads value when ms is missing, so 0.08s is 80 ms", () => {
    expect(durationStats([{ value: "0.08s", count: 2 }])).toMatchObject({ medianMs: 80, scale: [80] });
  });
  it("merges equal durations, drops zero and unparseable entries, counts a missing count once", () => {
    expect(durationStats([{ value: "0.1s" }, { value: "100ms", count: 2 }, { value: "0s", count: 50 }, { value: "auto", count: 50 }])).toEqual({ medianMs: 100, p90Ms: 100, scale: [100], distinct: 1, total: 3 });
  });
  it("is empty and null for no durations", () => {
    expect(durationStats(undefined)).toEqual({ medianMs: null, p90Ms: null, scale: [], distinct: 0, total: 0 });
  });
});
