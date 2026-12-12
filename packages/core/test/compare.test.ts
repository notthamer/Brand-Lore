import { describe, expect, it } from "vitest";
import { aggregate, compareMonth, jaccard, paletteCoverage } from "../src/extract/compare.js";
import type { BrandSystem } from "../src/extract/schema.js";

const brand = (over: Partial<BrandSystem["colors"]> = {}, heading = "Söhne Variable"): BrandSystem => ({
  colors: { primary: "#0A2540", accent: "#635BFF", surface: "#F6F9FC", text: "#425466", palette: [{ hex: "#0A2540" }, { hex: "#635BFF" }, { hex: "#F6F9FC" }, { hex: "#425466" }], ...over },
  type: { heading: { family: heading }, body: { family: "Söhne Variable" } },
  shape: { radius: "full" }, elevation: { shadowDepth: 3, shadowLevels: 8 }, style: { primary: "Flat Design", keywords: ["systematic", "technical"], textures: [] },
});

describe("compareMonth", () => {
  it("scores identical brands as a perfect match", () => {
    const r = compareMonth("2024-06", brand(), brand());
    expect(r.score).toBe(1);
    expect(r.roles.primary.same).toBe(true);
    expect(r.fonts.heading).toBe(true);
    expect(r.styleMatch).toBe(true);
  });
  it("measures swapped roles and a different heading font", () => {
    const r = compareMonth("2024-06", brand(), brand({ primary: "#635BFF", accent: "#0A2540" }, "Inter"));
    expect(r.roles.primary.same).toBe(false);
    expect(r.roles.accent.deltaE).toBeGreaterThan(0.2);
    expect(r.fonts.heading).toBe(false);
    expect(r.palette.coverage).toBe(1); // same colours, different roles
    expect(r.score).toBeLessThan(0.7);
  });
  it("palette coverage and jaccard", () => {
    expect(paletteCoverage(["#0A2540", "#FFFFFF"], ["#0B2541"])).toBe(1);
    expect(paletteCoverage(["#0A2540"], ["#FF0000"])).toBe(0);
    expect(jaccard(["a", "b"], ["b", "c"])).toBeCloseTo(1 / 3);
    expect(jaccard([], [])).toBeNull();
  });
  it("aggregates rates", () => {
    const agg = aggregate([compareMonth("a", brand(), brand()), compareMonth("b", brand(), brand({ text: "#000000" }))]);
    expect(agg.months).toBe(2);
    expect(agg.roleSameRate.primary).toBe(1);
    expect(agg.roleSameRate.text).toBe(0.5);
  });
});
