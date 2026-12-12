import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { elements, parseDocument } from "../src/extract/dom.js";
import { byUrl, keyHost, linkText, mergeLinks, pageLinks, textKey, urlKey, visibilityOf, zoneOf } from "../src/events/links.js";
import type { PageLinkT } from "../src/events/schema.js";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/events/${name}`, import.meta.url), "utf8");
const BASE = "https://example.test/";
const BRAND = "example.test";
const key = (href: string) => urlKey(href, BASE, BRAND)?.key ?? null;
const links = pageLinks(fixture("links.html"), BRAND, BASE);
const at = (k: string) => links.filter((l) => l.key === k);
const one = (k: string) => { const l = at(k); expect(l, k).toHaveLength(1); return l[0]; };

describe("URL key", () => {
  it("strips the archive prefix in both forms (absolute, protocol-relative and root-relative)", () => {
    expect(key("https://web.archive.org/web/20200115120000/https://example.test/a")).toBe("example.test/a");
    expect(key("//web.archive.org/web/20200115120000im_/https://example.test/a")).toBe("example.test/a");
    expect(key("/web/20200115120000/https://example.test/a")).toBe("example.test/a");
    expect(key("/web/20200115120000/http://example.test/a")).toBe("example.test/a");
    expect(urlKey("/web/20200115120000/https://example.test/a?x=1", BASE, BRAND)!.url).toBe("https://example.test/a?x=1");
  });
  it("reads a link the archive left relative against the page's own URL, not the archive's host", () => {
    expect(urlKey("https://web.archive.org/zh-sg", BASE, BRAND)).toMatchObject({ key: "example.test", self: true });
    expect(urlKey("https://web.archive.org/careers/open", BASE, BRAND)).toMatchObject({ key: "example.test/careers/open", self: true });
  });
  it("drops www and a leading language label on a subdomain, never on the registrable domain itself", () => {
    expect(key("https://www.example.test/x")).toBe("example.test/x");
    expect(key("https://fr.example.test/x")).toBe("example.test/x");
    expect(key("https://pt-br.example.test/x")).toBe("example.test/x");
    expect(key("https://en-gb.example.test/x")).toBe("example.test/x");
    expect(keyHost("de.test")).toBe("de.test");
    // Three letters are never a locale label.
    expect(key("https://api.example.test/x")).toBe("api.example.test/x");
  });
  it("keeps a country-only subdomain label as a site of its own (tv. is not a language)", () => {
    expect(urlKey("https://tv.example.test/", BASE, BRAND)).toMatchObject({ key: "tv.example.test", self: true });
    expect(keyHost("tv.example.test")).toBe("tv.example.test");
    expect(keyHost("us.example.test")).toBe("us.example.test");
  });
  it("keeps an own subdomain distinct from the root, and self", () => {
    expect(urlKey("https://docs.example.test/start", BASE, BRAND)).toMatchObject({ key: "docs.example.test/start", self: true });
    expect(urlKey("https://example.test/start", BASE, BRAND)).toMatchObject({ key: "example.test/start", self: true });
    expect(urlKey("https://partner.test/offer", BASE, BRAND)).toMatchObject({ key: "partner.test/offer", self: false });
  });
  it("keeps the full path, lowercased: two posts in one section differ", () => {
    expect(key("https://example.test/Blog/First-Post")).toBe("example.test/blog/first-post");
    expect(key("https://example.test/blog/second-post")).toBe("example.test/blog/second-post");
    expect(key("https://example.test/blog/first-post")).not.toBe(key("https://example.test/blog/second-post"));
  });
  it("drops a two-letter locale path prefix (with or without a region), never a three-letter segment", () => {
    expect(key("https://example.test/de/pricing")).toBe("example.test/pricing");
    expect(key("https://example.test/en-gb/pricing")).toBe("example.test/pricing");
    expect(key("https://example.test/de")).toBe("example.test");
    expect(key("https://example.test/api/pricing")).toBe("example.test/api/pricing");
    expect(key("https://example.test/xx/pricing")).toBe("example.test/xx/pricing");
  });
  it("a language prefix with several subtags (region, three-digit region, script) is dropped", () => {
    expect(key("https://example.test/zh-hans-cn-us")).toBe("example.test");
    expect(key("https://example.test/pt-br-us")).toBe("example.test");
    expect(key("https://example.test/es-419-us/x")).toBe("example.test/x");
    expect(key("https://example.test/en_gb/x")).toBe("example.test/x");
  });
  it("a two-letter code followed by a word that is not a locale subtag is a page of its own", () => {
    expect(key("https://example.test/ai-sdk")).toBe("example.test/ai-sdk");
    expect(key("https://example.test/no-code")).toBe("example.test/no-code");
    expect(key("https://docs.example.test/no-code/tap")).toBe("docs.example.test/no-code/tap");
  });
  it("a country code is dropped only when more path follows; alone it is a page of its own", () => {
    expect(key("https://example.test/us/pricing")).toBe("example.test/pricing");
    expect(key("https://example.test/us/x")).toBe("example.test/x");
    expect(key("https://example.test/us")).toBe("example.test/us");
    expect(key("https://example.test/us/")).toBe("example.test/us");
    expect(key("https://example.test/ai")).toBe("example.test/ai");
    expect(key("https://example.test/tv")).toBe("example.test/tv");
    expect(key("https://example.test/fm")).toBe("example.test/fm");
  });
  it("never strips a locale-looking prefix from another site's path", () => {
    expect(urlKey("https://partner.test/in/x", BASE, BRAND)).toMatchObject({ key: "partner.test/in/x", self: false });
    expect(key("https://partner.test/de/offer")).toBe("partner.test/de/offer");
  });
  it("trims trailing slashes and drops the fragment", () => {
    expect(key("https://example.test/a/")).toBe("example.test/a");
    expect(key("https://example.test/")).toBe("example.test");
    expect(key("https://example.test/a#top")).toBe("example.test/a");
  });
  it("drops utm_*, gclid and fbclid; keeps every other parameter in order", () => {
    expect(key("https://example.test/a?utm_source=x&p=123&UTM_Medium=y")).toBe("example.test/a?p=123");
    expect(key("https://example.test/a?gclid=1&fbclid=2")).toBe("example.test/a");
    expect(key("https://example.test/a?b=2&a=1")).toBe("example.test/a?b=2&a=1");
    expect(key("https://example.test/a?utmost=1")).toBe("example.test/a?utmost=1");
  });
  it("drops #, mailto:, tel: and javascript: hrefs, also behind an archive prefix", () => {
    for (const h of ["#x", "#", "mailto:a@example.test", "MAILTO:a@example.test", "tel:+1", "javascript:void(0)", "/web/20200115120000/mailto:a@example.test"]) expect(urlKey(h, BASE, BRAND), h).toBeNull();
    expect(key("https://example.test/#x")).toBe("example.test");
  });
});

describe("link text", () => {
  it("keeps the claim verbatim: entities decoded, whitespace collapsed, U+FEFF kept; textKey folds it", () => {
    const l = one("example.test/launch");
    expect(l.claim).toBe("﻿Launch & Learn 2021");
    expect(l.textKey).toBe("launch & learn 2021");
    expect(textKey("Ｓｅｓｓｉｏｎｓ​ 2024")).toBe("sessions 2024");
  });
  it("inserts spaces only at block boundaries and <br>; inline text runs together", () => {
    expect(one("example.test/blog/first-post?p=123").claim).toBe("NewPost");
    expect(one("example.test/blog/second-post").claim).toBe("Second post");
    expect(one("example.test/news").claim).toBe("Line one line two");
  });
  it("never reads noscript, template or script markup", () => {
    expect(one("example.test/events").claim).toBe("Events");
    expect(at("example.test/noscript-link")).toHaveLength(0);
    expect(at("example.test/template-link")).toHaveLength(0);
  });
  it("falls back to screen-reader text, then alt, then aria-label, then title", () => {
    expect(one("example.test/careers")).toMatchObject({ claim: "Careers at the company", textSource: "sr_only" });
    expect(one("example.test/gallery")).toMatchObject({ claim: "Product gallery", textSource: "alt" });
    expect(one("example.test/search")).toMatchObject({ claim: "Search the site", textSource: "aria_label" });
    expect(one("example.test/help")).toMatchObject({ claim: "Help centre", textSource: "title" });
    expect(one("example.test/map-region")).toMatchObject({ claim: "Region", textSource: "alt", tag: "area" });
  });
  it("an svg or role=\"img\" element's aria-label names the link like an img alt; aria-hidden images are skipped", () => {
    expect(one("example.test/logo-card")).toMatchObject({ claim: "Acme Logo", textSource: "alt", flags: [] });
    expect(one("example.test/badge")).toMatchObject({ claim: "Star badge", textSource: "alt" });
    // The hidden icon's label is ignored, so the link's own aria-label names it.
    expect(one("example.test/menu")).toMatchObject({ claim: "Open the menu", textSource: "aria_label" });
    expect(one("example.test/order")).toMatchObject({ claim: "First image", textSource: "alt" });
    expect(one("example.test/wrapped")).toMatchObject({ claim: "Real name", textSource: "alt" });
  });
  it("flags a link with no text at all (claim is the target path) and keeps it", () => {
    expect(one("example.test/empty-card")).toMatchObject({ claim: "/empty-card/", textKey: "", textSource: "none", flags: ["no_text"] });
  });
  it("visible text wins over the fallbacks", () => {
    const doc = parseDocument('<a href="/x" aria-label="Label" title="Title"><img src="/i.png" alt="Alt"><span class="sr-only">Reader</span>Shown</a>');
    const a = [...elements(doc)].find((e) => e.tagName === "a")!;
    expect(linkText(a, "https://example.test/x")).toMatchObject({ claim: "Shown", textSource: "visible" });
  });
});

describe("links on a page", () => {
  it("includes anchors, area and SVG links (href and xlink:href); drops the four href kinds", () => {
    expect(one("example.test/svg-link")).toMatchObject({ claim: "Diagram", tag: "svg:a" });
    expect(one("example.test/svg-xlink")).toMatchObject({ claim: "Old diagram", tag: "svg:a" });
    expect(links.some((l) => /mailto|tel:|javascript/.test(l.url))).toBe(false);
    expect(links.some((l) => l.claim === "Jump")).toBe(false);
  });
  it("records why a link is collapsed, from the nearest hiding element, including inline style", () => {
    expect(one("example.test/hidden-attr").visibility).toBe("hidden_attr");
    expect(one("example.test/aria-hidden").visibility).toBe("aria_hidden");
    expect(one("example.test/inert").visibility).toBe("inert");
    expect(one("example.test/style-none").visibility).toBe("style_hidden");
    expect(one("example.test/style-vis").visibility).toBe("style_hidden");
    expect(one("example.test/style-block").visibility).toBe("visible");
    expect(one("example.test/aria-false").visibility).toBe("visible");
    expect(one("example.test/nested").visibility).toBe("aria_hidden");
  });
  it("keeps collapsed links, and a desktop copy merges its hidden mobile twin to visible", () => {
    expect(at("example.test/products").map((l) => l.visibility)).toEqual(["hidden_attr", "visible"]);
    const merged = mergeLinks(links);
    const products = merged.filter((l) => l.key === "example.test/products");
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ visibility: "visible", count: 2 });
    expect(merged.find((l) => l.key === "example.test/hidden-attr")?.visibility).toBe("hidden_attr");
    expect(merged.find((l) => l.key === "example.test/pricing")).toMatchObject({ count: 2 });
  });
  it("the same URL with two texts stays two pairs; per URL the visible pair stands", () => {
    const pairs: PageLinkT[] = mergeLinks([
      { ...one("example.test/hidden-attr"), claim: "A", textKey: "a" },
      { ...one("example.test/style-block"), key: "example.test/hidden-attr", claim: "B", textKey: "b" },
    ]);
    expect(pairs).toHaveLength(2);
    expect(byUrl(pairs).get("example.test/hidden-attr")).toMatchObject({ claim: "B", visibility: "visible" });
  });
  it("reads the zone (descriptive) by tag or role, else body, and the nearest lang", () => {
    expect(at("example.test/pricing").map((l) => l.zone)).toEqual(["nav", "nav"]);
    expect(at("example.test")[0].zone).toBe("header");
    expect(one("example.test/sidebar").zone).toBe("aside");
    expect(one("example.test/legal").zone).toBe("footer");
    expect(one("example.test/status").zone).toBe("footer");
    expect(one("example.test/loose").zone).toBe("body");
    expect(one("example.test/news").zone).toBe("main");
    expect(one("example.test/bonjour").lang).toBe("fr");
    expect(one("example.test/news").lang).toBe("en");
  });
  it("keys the fixture's own subdomain, locale and archive-relative links as the rules say", () => {
    expect(one("docs.example.test/start")).toMatchObject({ self: true, zone: "nav" });
    expect(one("example.test/about")).toMatchObject({ claim: "Über uns", url: "http://fr.example.test/de/about/" });
    expect(one("example.test/api-docs").claim).toBe("API");
    expect(one("partner.test/offer").self).toBe(false);
    expect(at("example.test").map((l) => l.claim)).toEqual(["Home", "中文"]);
  });
  it("visibilityOf and zoneOf read the element they are given", () => {
    const doc = parseDocument('<nav style="display:none"><a href="/a">A</a></nav>');
    const a = [...elements(doc)].find((e) => e.tagName === "a")!;
    expect(visibilityOf(a)).toBe("style_hidden");
    expect(zoneOf(a)).toBe("nav");
  });
});
