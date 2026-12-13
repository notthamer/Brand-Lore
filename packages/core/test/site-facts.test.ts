import { describe, expect, it } from "vitest";
import { appearedFrom, pageSays, pricesIn } from "../src/site/facts.js";

describe("prices written on a page", () => {
  it("reads a sign and an amount, with the period right after it", () => {
    expect(pricesIn("Free $0 design, share, ship Pro $20 $16 per user/month yearly billing")).toEqual(["$0", "$20", "$16 per user/month"]);
    expect(pricesIn("Team €12 / seat / month. Business £1,200 a year. Scale US$2.5k per month")).toEqual(["€12 / seat / month", "£1,200 a year", "US$2.5k per month"]);
  });
  it("reads currency codes on either side of the amount", () => {
    expect(pricesIn("from 49 USD per month, or EUR 490 per year")).toEqual(["49 USD per month", "EUR 490 per year"]);
  });
  it("keeps each price once, in the order written, and stops at the limit", () => {
    expect(pricesIn("$5 $5 $ 5 $9 $5")).toEqual(["$5", "$9"]);
    expect(pricesIn(Array.from({ length: 30 }, (_, i) => `$${i + 1}`).join(" ")).length).toBe(8);
  });
  it("never reads a bare number, a year, a count or a percentage as a price", () => {
    expect(pricesIn("Founded in 2019. 100 MB max image size, 20% off, 1M/week tool calls, 3 seats, version 4.2")).toEqual([]);
  });
  it("does not run a period into the next sentence", () => {
    expect(pricesIn("$10 per editor and unlimited viewers")).toEqual(["$10 per editor"]);
    expect(pricesIn("$10 a great deal")).toEqual(["$10"]);
  });
});

describe("what a stored page says", () => {
  const html = `<html><head><title> Pricing  |  Example </title></head><body><nav><h1>Example</h1></nav><main><h1>Choose your plan</h1><p>Pro $16 per user/month</p><script>var x = "$999";</script></main></body></html>`;
  it("gives the title, the lead line and the prices, and reads no script", () => {
    expect(pageSays(html, "example.com")).toEqual({ title: "Pricing | Example", headline: "Choose your plan", prices: ["$16 per user/month"] });
  });
  it("leaves out what the page does not have", () => {
    expect(pageSays("<html><body><p>nothing here</p></body></html>", "example.com")).toEqual({});
  });
});

describe("pages in the order they arrived", () => {
  it("lists each page once by its first month, never one the archive did not keep", () => {
    const p = (path: string, firstSeen: string | null) => ({ path, label: path.slice(1), kind: "other" as const, firstSeen });
    expect(appearedFrom([p("/b", "2021-03"), p("/a", "2021-03"), p("/c", "2019-01"), p("/gone", null), p("/b", "2022-01")]).map((x) => `${x.month} ${x.path}`)).toEqual(["2019-01 /c", "2021-03 /a", "2021-03 /b"]);
  });
});
