import { describe, expect, it } from "vitest";
import { brandNameOf, isErrorTitle, nameFromHost, realBrandName } from "../src/history/name.js";

describe("the brand's name", () => {
  it("a placeholder is no name", () => {
    for (const p of ["unknown", "Unknown", "N/A", "n/a", "none", "null", "", "  ", "-", "?", "not found"]) expect(realBrandName(p)).toBeNull();
    expect(realBrandName(undefined)).toBeNull();
  });
  it("a real name stands, trimmed", () => { expect(realBrandName("  Taste Labs ")).toBe("Taste Labs"); expect(realBrandName("Unknown Mortal Orchestra")).toBe("Unknown Mortal Orchestra"); });
  it("the web search's name stands in for a placeholder", () => {
    expect(brandNameOf("unknown", "Town")).toBe("Town");
    expect(brandNameOf("Stripe", "Stripe, Inc.")).toBe("Stripe");
    expect(brandNameOf("unknown", "unknown")).toBeNull();
  });
  it("the words a model uses for no answer are no name, whatever their case", () => {
    for (const p of ["Unidentified", "unidentified", "Unnamed", "Untitled", "Unspecified", "Not identified", "No brand", "Brand", "The company", "Website", "Homepage", "TBA", "..."]) expect(realBrandName(p)).toBeNull();
  });
  it("an error, throttle or challenge page's title is no name", () => {
    for (const t of ["429 Too Many Requests", "Too Many Requests", "403 Forbidden", "404 Not Found", "Page not found", "Error 503: Service Unavailable", "Access Denied", "Just a moment...", "Attention Required! | Cloudflare", "502 Bad Gateway", "Rate limit exceeded", "Coming soon", "Domain for sale"]) {
      expect(isErrorTitle(t)).toBe(true); expect(realBrandName(t)).toBeNull(); }
  });
  it("a real name that only resembles one stands", () => {
    for (const n of ["404 Media", "Unknown Mortal Orchestra", "Brandfolder", "Home Depot", "Error Prone Labs", "Forbidden Planet", "Company of Heroes", "Index Ventures", "Example Corp", "Coming Soon Studio"]) { expect(realBrandName(n)).toBe(n); expect(isErrorTitle(n)).toBe(false); }
  });
  it("the domain's own word is the name of last resort, and never empty", () => {
    expect(nameFromHost("paper.design")).toBe("Paper"); expect(nameFromHost("www.my-shop.co.uk")).toBe("My Shop"); expect(nameFromHost("x")).toBe("X");
    expect(brandNameOf("Unidentified", "Paper", "paper.design")).toBe("Paper");
    expect(brandNameOf("Unidentified", "unknown", "paper.design")).toBe("Paper");
    expect(brandNameOf("429 Too Many Requests", null, "a-b.example")).toBe("A B");
  });
  it("whatever a model answers, a book given a host always has a real name", () => {
    const answers = ["", " ", "unknown", "Unidentified", "N/A", "429 Too Many Requests", "Access Denied", "?", "null", "The brand", "Not sure", "Untitled", "Error"];
    for (const a of answers) for (const f of [null, "unknown", "Just a moment..."]) { const n = brandNameOf(a, f, "some-host.example"); expect(n).toBe("Some Host"); expect(realBrandName(n)).toBe(n); }
  });
});
