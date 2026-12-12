import { describe, expect, it } from "vitest";
import { assetKey, bundleSnapshot } from "../src/providers/brandlore/bundle.js";

describe("bundleSnapshot", () => {
  const index = [{ file: "0.css", url: "https://web.archive.org/web/20240614231431cs_/https://b.stripecdn.com/a/x.css" }];
  it("matches stylesheets across different archive timestamps and inlines them", () => {
    const html = '<html><head><link rel="stylesheet" href="https://web.archive.org/web/20240615000314cs_/https://b.stripecdn.com/a/x.css"><link rel="stylesheet" href="https://web-static.archive.org/_static/css/banner-styles.css?v=1"></head><body><p>hi</p></body></html>';
    const out = bundleSnapshot(html, index, () => "p{color:#0a2540}");
    expect(out.inlined).toBe(1);
    expect(out.dropped).toBe(1);
    expect(out.html).toContain('<style data-brandlore-inlined="0.css">p{color:#0a2540}</style>');
    expect(out.html).not.toContain("banner-styles");
    expect(out.html).toContain("<p>hi</p>");
  });
  it("assetKey strips the archive prefix and query", () => {
    expect(assetKey("https://web.archive.org/web/20240615000314cs_/https://x.com/a.css?v=2")).toBe("https://x.com/a.css");
    expect(assetKey("https://x.com/a.css")).toBe("https://x.com/a.css");
    expect(assetKey("/web/20170115000314cs_/https://stripe.com/assets/v3/default-ef2b.css")).toBe("https://stripe.com/assets/v3/default-ef2b.css");
    expect(assetKey("//web.archive.org/web/20170115000314cs_/https://fast.fonts.net/t/1.css?apiType=css")).toBe("https://fast.fonts.net/t/1.css");
  });
});
