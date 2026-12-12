import { describe, expect, it } from "vitest";
import { attr, childElements, closest, elements, hrefOf, idIndex, parentElement, parseDocument, parseSnippet, sourceOf, SVG_NS, textContent } from "../src/extract/dom.js";
import { svgGeometryHash } from "../src/util/svghash.js";

const ICON = '<svg viewBox="0 0 24 24" width="24"><use xlink:href="#a"></use><path d="M1 1L23 23"></path></svg>';

describe("parseDocument keeps each element's exact source text", () => {
  it("an svg's source slice is byte-identical to the markup, so its geometry hash is unchanged", () => {
    const html = `<!doctype html>\r\n<html><body><p>before\r\n${ICON}</p><p>after</body></html>`;
    const doc = parseDocument(html);
    const svg = [...elements(doc)].find((e) => e.tagName === "svg")!;
    expect(sourceOf(svg, html)).toBe(ICON);
    expect(svgGeometryHash(sourceOf(svg, html)!)).toBe(svgGeometryHash(ICON));
  });

  it("snippets carry locations too", () => {
    const frag = parseSnippet(ICON);
    const svg = childElements(frag)[0];
    expect(sourceOf(svg, ICON)).toBe(ICON);
  });
});

describe("SVG foreign content is parsed as a browser does", () => {
  const doc = parseDocument(`<body>${ICON}<template><svg id="t"></svg></template><svg id="self"/><div id="after"></div><svg><svg id="inner"></svg></svg></body>`);
  const all = [...elements(doc)];

  it("viewBox keeps its case and xlink:href keeps its prefix", () => {
    const svg = all.find((e) => e.tagName === "svg")!;
    expect(svg.namespaceURI).toBe(SVG_NS);
    expect(attr(svg, "viewBox")).toBe("0 0 24 24");
    const use = all.find((e) => e.tagName === "use")!;
    expect(attr(use, "href")).toBeUndefined();
    expect(attr(use, "xlink:href")).toBe("#a");
    expect(hrefOf(use)).toBe("#a");
  });

  it("document order matches querySelectorAll: template content is out of the tree, <svg/> self-closes, nested svgs count", () => {
    const svgIds = all.filter((e) => e.tagName === "svg").map((e) => attr(e, "id") ?? "-");
    expect(svgIds).toEqual(["-", "self", "-", "inner"]);
    const after = all.find((e) => attr(e, "id") === "after")!;
    expect(parentElement(after)?.tagName).toBe("body");
  });

  it("helpers: closest, textContent, idIndex (first id wins)", () => {
    const d = parseDocument('<div id="x" class="a"><span id="x">hi <b>there</b></span></div>');
    const ids = idIndex(d);
    expect(ids.get("x")?.tagName).toBe("div");
    const b = [...elements(d)].find((e) => e.tagName === "b")!;
    expect(closest(b, (e) => attr(e, "class") === "a")?.tagName).toBe("div");
    expect(textContent(ids.get("x")!)).toBe("hi there");
  });
});
