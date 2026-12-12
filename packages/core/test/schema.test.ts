import { describe, expect, it } from "vitest";
import { deltaE, fontKey, isNeutral, maxBlurPx, normaliseHex, radiusBucket, shadowDepth } from "../src/extract/schema.js";

describe("colour helpers", () => {
  it("normalises any css colour to uppercase hex without alpha", () => {
    expect(normaliseHex("rgb(10, 37, 64)")).toBe("#0A2540");
    expect(normaliseHex("#fff")).toBe("#FFFFFF");
    expect(normaliseHex("rgba(0,0,0,0.5)")).toBe("#000000");
    expect(normaliseHex("not a colour")).toBeNull();
  });
  it("deltaE is zero for equal colours and larger for different ones", () => {
    expect(deltaE("#0A2540", "#0a2540")).toBe(0);
    expect(deltaE("#0A2540", "#0B2541")).toBeLessThan(0.02);
    expect(deltaE("#0A2540", "#635BFF")).toBeGreaterThan(0.2);
  });
  it("knows neutrals", () => {
    expect(isNeutral("#F6F9FC")).toBe(true);
    expect(isNeutral("#425466")).toBe(true);
    expect(isNeutral("#635BFF")).toBe(false);
  });
});

describe("buckets", () => {
  it("radius keywords and pixels", () => {
    expect(radiusBucket("rounded-full").bucket).toBe("full");
    expect(radiusBucket("9999px").bucket).toBe("full");
    expect(radiusBucket("0px").bucket).toBe("none");
    expect(radiusBucket("4px")).toEqual({ bucket: "small", px: 4 });
    expect(radiusBucket(8)).toEqual({ bucket: "medium", px: 8 });
    expect(radiusBucket("1rem")).toEqual({ bucket: "large", px: 16 });
    expect(radiusBucket(null).bucket).toBe("unknown");
  });
  it("shadow depth from the largest blur", () => {
    expect(maxBlurPx("0 50px 100px -20px rgba(50,50,93,0.25),0 30px 60px -30px rgba(0,0,0,0.3)")).toBe(100);
    expect(shadowDepth([])).toBe(0);
    expect(shadowDepth(["0 1px 2px rgba(0,0,0,.1)"])).toBe(1);
    expect(shadowDepth(["0 4px 20px rgba(0,0,0,.1)"])).toBe(2);
    expect(shadowDepth(["0 50px 100px -20px rgba(50,50,93,0.25)"])).toBe(3);
  });
  it("fontKey matches the same face across providers", () => {
    expect(fontKey("Söhne Variable")).toBe(fontKey("sohne-var, \"Helvetica Neue\", Arial"));
    expect(fontKey("Inter")).not.toBe(fontKey("Söhne"));
  });
});
