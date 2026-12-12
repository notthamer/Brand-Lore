import { describe, expect, it } from "vitest";
import { resolveSvgUse } from "../src/providers/brandlore/dembrandt.js";

// Synthetic sprite pages: a logo that points into a sprite must carry the sprite's mark with it.
describe("resolveSvgUse", () => {
  const page = `<body><svg style="display:none"><symbol id="acme-mark" viewBox="0 0 10 10"><g><path d="M0 0h10v10z"/></g></symbol><symbol id="other"><path d="M1 1"/></symbol></svg><header>…</header></body>`;
  it("copies the referenced symbol, nested groups and all, into the saved file", () => {
    const out = resolveSvgUse(`<svg viewBox="0 0 10 10" fill="none"><use href="#acme-mark"></use></svg>`, page);
    expect(out).toBe(`<svg viewBox="0 0 10 10" fill="none"><defs><symbol id="acme-mark" viewBox="0 0 10 10"><g><path d="M0 0h10v10z"/></g></symbol></defs><use href="#acme-mark"></use></svg>`);
    expect(out).not.toContain(`id="other"`);
  });
  it("reads xlink:href and a self-closing referenced element", () => {
    expect(resolveSvgUse(`<svg><use xlink:href="#dot"/></svg>`, `<path id="dot" d="M0 0"/>`)).toBe(`<svg><defs><path id="dot" d="M0 0"/></defs><use xlink:href="#dot"/></svg>`);
  });
  it("leaves a logo with no <use>, a reference the page lacks, or one already defined in the file unchanged", () => {
    const plain = `<svg><path d="M0 0"/></svg>`;
    expect(resolveSvgUse(plain, page)).toBe(plain);
    expect(resolveSvgUse(`<svg><use href="#missing"/></svg>`, page)).toBe(`<svg><use href="#missing"/></svg>`);
    const self = `<svg><defs><symbol id="acme-mark"/></defs><use href="#acme-mark"/></svg>`;
    expect(resolveSvgUse(self, page)).toBe(self);
  });
});

describe("dembrandtLogoBytes with a data: src", async () => {
  const { dembrandtLogoBytes } = await import("../src/providers/brandlore/dembrandt.js");
  it("saves an <img> logo whose src is a data URI, with no source identity", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><path d="M0 0h10v10z"/></svg>`;
    const l = dembrandtLogoBytes({ logo: { source: "img", url: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` } } as never);
    expect(l?.format).toBe("svg"); expect(l?.bytes.toString("utf8")).toBe(svg); expect(l?.source).toBeUndefined();
  });
});
