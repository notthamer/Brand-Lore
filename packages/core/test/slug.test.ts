import { describe, expect, it } from "vitest";
import { isSubdomain, normaliseTarget, registrableDomain, sameSite } from "../src/util/slug.js";

describe("normaliseTarget", () => {
  it("strips scheme, www and path", () => {
    expect(normaliseTarget("https://www.stripe.com/pricing")).toEqual({ url: "https://stripe.com/", host: "stripe.com", slug: "stripe.com" });
  });
  it("accepts a bare host", () => {
    expect(normaliseTarget("linear.app").slug).toBe("linear.app");
  });
});

describe("registrableDomain", () => {
  it("uses the public suffix list, not a two-level list", () => {
    expect(registrableDomain("www.nintendo.co.jp")).toBe("nintendo.co.jp");
    expect(registrableDomain("shop.example.ne.jp")).toBe("example.ne.jp");
    expect(registrableDomain("tienda.example.gob.mx")).toBe("example.gob.mx");
    expect(registrableDomain("docs.stripe.com")).toBe("stripe.com");
    expect(registrableDomain("пример.рф")).toBe("пример.рф");
  });
  it("falls back to the host itself when there is no registrable domain", () => {
    expect(registrableDomain("localhost")).toBe("localhost");
    expect(registrableDomain("10.0.0.1")).toBe("10.0.0.1");
  });
});

describe("sameSite", () => {
  it("treats www and locale subdomains as the same site, other registrable domains as different", () => {
    expect(sameSite("stripe.com", "www.stripe.com")).toBe(true);
    expect(sameSite("stripe.com", "stripe.dev")).toBe(false);
    expect(sameSite("microsoft.com", "www.microsoft.com")).toBe(true);
    expect(sameSite("example.co.uk", "shop.example.co.uk")).toBe(true);
    expect(sameSite("example.co.uk", "other.co.uk")).toBe(false);
    expect(sameSite("example.com.br", "example.com.ar")).toBe(false);
  });
  it("compares hosts case-insensitively", () => {
    expect(sameSite("Example.COM", "WWW.example.com")).toBe(true);
  });
});

describe("isSubdomain", () => {
  it("knows apex, www and public-suffix TLDs from real subdomains", () => {
    expect(isSubdomain("stripe.com")).toBe(false);
    expect(isSubdomain("www.stripe.com")).toBe(false);
    expect(isSubdomain("bbc.co.uk")).toBe(false);
    expect(isSubdomain("nintendo.co.jp")).toBe(false);
    expect(isSubdomain("example.ne.jp")).toBe(false);
    expect(isSubdomain("example.gob.mx")).toBe(false);
    expect(isSubdomain("docs.stripe.com")).toBe(true);
    expect(isSubdomain("app.example.co.uk")).toBe(true);
    expect(isSubdomain("shop.example.ne.jp")).toBe(true);
  });
  it("treats a site on a shared host (github.io) as its own apex", () => {
    expect(isSubdomain("someone.github.io")).toBe(false);
    expect(isSubdomain("docs.someone.github.io")).toBe(true);
  });
});
