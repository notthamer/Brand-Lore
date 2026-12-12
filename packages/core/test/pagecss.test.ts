import { describe, expect, it } from "vitest";
import { customValue, htmlVocabulary, inVariantBlock, isArchiveStylesheet, pageStylesheets, parseAttrs, parsePageCss, parseStylesheet, resolveVars, scanTags, selectorPresent, selectorSpecificity } from "../src/extract/pagecss.js";

describe("pageStylesheets: archive furniture by URL, duplicates once, inline blocks after the sheets", () => {
  it("drops both archive static hosts, keeps a site path that merely contains _static", () => {
    expect(isArchiveStylesheet("https://web-static.archive.org/_static/css/banner.css?v=1")).toBe(true);
    expect(isArchiveStylesheet("https://web.archive.org/_static/css/toolbar.css")).toBe(true);
    expect(isArchiveStylesheet("//web-static.archive.org/_static/css/x.css")).toBe(true);
    expect(isArchiveStylesheet("https://web.archive.org/web/2020cs_/https://example.test/_static/site.css")).toBe(false);
    expect(isArchiveStylesheet(undefined)).toBe(false);
  });

  it("reads one copy of a sheet stored under two URLs, and an inline block equal to a sheet", () => {
    const sheet = ".a{transition:opacity .2s}";
    const { sheets, dropped } = pageStylesheets([
      { url: "https://web.archive.org/web/2020cs_/https://example.test/a.css", text: sheet },
      { url: "https://web.archive.org/web/2020/https://example.test/a.css", text: `${sheet}\n` },
      { url: "https://web-static.archive.org/_static/css/banner.css", text: ".wb{transition:all 9s}" },
    ], `<html><head><style>${sheet}</style><style>.b{color:red}</style></head></html>`);
    expect(sheets.map((s) => [s.origin, s.text.trim()])).toEqual([["sheet", sheet], ["inline", ".b{color:red}"]]);
    expect(dropped).toEqual({ archive: 1, duplicate: 2 });
  });
});

describe("parseStylesheet: a brace-aware splitter", () => {
  it("ignores braces and semicolons inside comments, strings and url(); keeps nested @media and @supports", () => {
    const css = `/* .x { } } */ .icon:before{content:"};{";background:url(data:image/svg+xml;utf8,<svg/>)}
      @supports (display:grid){@media (min-width: 600px){.card{transition:transform .3s}}}
      .after{color:red}`;
    const { rules } = parseStylesheet(css);
    expect(rules.map((r) => r.selector)).toEqual([".icon:before", ".card", ".after"]);
    expect(rules[0].decls.map((d) => d.property)).toEqual(["content", "background"]);
    expect(rules[1].at).toEqual(["supports (display:grid)", "media (min-width: 600px)"]);
    expect(rules[1].decls[0]).toEqual({ property: "transition", value: "transform .3s", important: false });
  });

  it("keeps keyframes apart, prefixed or not, inside @media too; resolves nested & selectors", () => {
    const css = `@-webkit-keyframes spin{from{-webkit-transform:rotate(0)}to{-webkit-transform:rotate(360deg)}}
      @media screen{@keyframes "glow"{0%,50%{opacity:0}100%{opacity:1}}}
      .btn{color:red;&:hover{transform:translateY(-2px)}.label{opacity:.5}}`;
    const { rules, keyframes } = parseStylesheet(css);
    expect(keyframes.map((k) => [k.name, k.frames.length, k.at])).toEqual([["spin", 2, []], ["glow", 2, ["media screen"]]]);
    expect(keyframes[1].frames[0].keys).toEqual(["0%", "50%"]);
    expect(rules.map((r) => r.selector)).toEqual([".btn", ".btn:hover", ".btn .label"]);
  });

  it("flags reduced-motion and print blocks as variants", () => {
    expect(inVariantBlock(["media (prefers-reduced-motion: reduce)"])).toBe(true);
    expect(inVariantBlock(["media print"])).toBe(true);
    expect(inVariantBlock(["media (prefers-reduced-motion: no-preference)"])).toBe(false);
    expect(inVariantBlock(["media screen and (min-width: 900px)"])).toBe(false);
  });
});

describe("custom properties and var()", () => {
  const page = parsePageCss([{ text: `
    :root{--speed:150ms;--ease:cubic-bezier(0.2,0,0,1);--t:var(--speed) var(--ease)}
    .menu.menu--instant{--speed:0ms}
    @media (prefers-reduced-motion: reduce){:root{--speed:1ms}}
    .loop{--a:var(--b)} .loop2{--b:var(--a)}` }], "");

  it("takes the base definition (least specific selector), never a modifier's or a reduced-motion one", () => {
    expect(selectorSpecificity(":root")).toBeLessThan(selectorSpecificity(".menu.menu--instant"));
    expect(customValue(page.custom, "--speed")).toBe("150ms");
    expect(resolveVars("opacity var(--t)", page.custom)).toEqual({ value: "opacity 150ms cubic-bezier(0.2,0,0,1)", unresolved: false });
  });

  it("uses the fallback when the property is undefined, cuts cycles, and lets an override win", () => {
    expect(resolveVars("var(--missing, var(--speed))", page.custom).value).toBe("150ms");
    expect(resolveVars("var(--a)", page.custom).unresolved).toBe(true);
    expect(resolveVars("var(--t)", page.custom, new Map([["--speed", "400ms"]])).value).toBe("400ms cubic-bezier(0.2,0,0,1)");
    expect(resolveVars("somevar(--speed)", page.custom).value).toBe("somevar(--speed)");
  });
});

describe("the HTML side: tags, attributes and which selectors can match", () => {
  const html = `<html><body><style>.never-a-tag > p { }</style><header class="site-header is-pinned" id="top" data-state='open'>
    <a class="md:flex link" href="/x" title="a .ghost class">x</a></header><!-- <section class="commented"> --><svg viewBox="0 0 1 1"><path d="M0 0"/></svg></body></html>`;
  const vocab = htmlVocabulary(html);

  it("reads attribute names and values without taking class tokens or quoted text for names", () => {
    expect(parseAttrs(` class="a b" data-x='1' hidden id=main`)).toEqual([["class", "a b"], ["data-x", "1"], ["hidden", ""], ["id", "main"]]);
    expect(vocab.attributes).toEqual(new Set(["class", "id", "data-state", "href", "title", "viewbox", "d"]));
    expect(vocab.classes).toEqual(new Set(["site-header", "is-pinned", "md:flex", "link"]));
    expect(vocab.ids).toEqual(new Set(["top"]));
    expect(scanTags(html).some((t) => t.name === "p")).toBe(false); // inside <style>
    expect(vocab.classes.has("commented")).toBe(false);
  });

  it("a selector is present when every class, id, type and attribute it names is in the DOM", () => {
    expect(selectorPresent(".site-header", vocab)).toBe(true);
    expect(selectorPresent("header.site-header:hover > a.link::after", vocab)).toBe(true);
    expect(selectorPresent(".md\\:flex", vocab)).toBe(true);
    expect(selectorPresent("#top [data-state]", vocab)).toBe(true);
    expect(selectorPresent(".link:not(.ghost)", vocab)).toBe(true);
    expect(selectorPresent(".ghost", vocab)).toBe(false);
    expect(selectorPresent("[title='a .ghost class'] .link", vocab)).toBe(true); // ".ghost" inside an attribute value is not a class
    expect(selectorPresent("footer .link", vocab)).toBe(false);
    expect(selectorPresent("footer .link, .is-pinned", vocab)).toBe(true);
    expect(selectorPresent("svg path", vocab)).toBe(true);
  });
});
