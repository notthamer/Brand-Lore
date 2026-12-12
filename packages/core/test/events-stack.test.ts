import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { techStack } from "../src/detect/insights.js";
import { faceFileForKey, HELD_AT, laneRuns, stackItems, type LaneMonth } from "../src/events/stack.js";
import { faceChainKeyOf } from "../src/events/window.js";
import type { StackKindT } from "../src/events/schema.js";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/events/${name}`, import.meta.url), "utf8");
const html = fixture("stack.html");
const sheets = [
  { file: "snapshots/2020-01/styles/0.css", url: "https://web-static.archive.org/_static/css/iconochive.css?v=1", text: fixture("archive.css") },
  { file: "snapshots/2020-01/styles/1.css", url: "https://web.archive.org/web/20200115120000cs_/https://static.cdnhost.test/css/site.css", text: fixture("site.css") },
];
const items = stackItems({ html, sheets, brand: "example.test", base: "https://example.test/", pageFile: "snapshots/2020-01/page.html" });
const ids = (kind: StackKindT) => items.filter((i) => i.kind === kind).map((i) => i.id).sort();

describe("stack items", () => {
  it("frameworks need both signals, by techStack without Dembrandt's list", () => {
    expect(ids("framework")).toEqual(["Next.js"]);
    expect(ids("framework")).toEqual(techStack(html).frameworks);
    const oneSignal = stackItems({ html: '<div id="__next"></div>', sheets: [], brand: "example.test", base: "https://example.test/", pageFile: "p" });
    expect(oneSignal.filter((i) => i.kind === "framework")).toEqual([]);
    expect(techStack('<div id="__next"></div>').signals["Next.js"]).toBe(1);
  });
  it("asset hosts come from img, iframe, source, video, audio src or srcset and the six link rels, by registrable domain", () => {
    expect(ids("host")).toEqual([
      "analytics.test", "audiohost.test", "barehost.test", "cdnhost.test", "fonthost.test", "iconhost.test", "imagehost.test",
      "jsdelivery.test", "mediahost.test", "picturehost.test", "preconnectbare.test", "preconnecthost.test", "srcsethost.test", "videohost.test",
    ]);
  });
  it("groups hosts under a private suffix by their ICANN domain, while a brand on a private suffix still drops its own assets", () => {
    const page = (brand: string, srcs: string[]) => stackItems({ html: srcs.map((u) => `<img src="${u}">`).join(""), sheets: [], brand, base: `https://${brand}/`, pageFile: "p" });
    const two = page("example.test", ["https://d111111abcdef8.cloudfront.net/a.png", "https://d222222abcdef8.cloudfront.net/b.png"]).filter((i) => i.kind === "host");
    expect(two.map((i) => i.id)).toEqual(["cloudfront.net"]);
    // A brand served from a private-suffix host: its own assets are excluded; another site on that suffix is not.
    const own = page("brandsite.netlify.app", ["https://brandsite.netlify.app/own.png", "https://othersite.netlify.app/x.png"]).filter((i) => i.kind === "host");
    expect(own.map((i) => i.id)).toEqual(["netlify.app"]);
    expect(own[0].target).toBe("https://othersite.netlify.app/x.png");
  });
  it("never counts archive hosts, the brand's own domain, other link rels, anchors or noscript markup", () => {
    for (const h of ["archive.org", "example.test", "touchhost.test", "althost.test", "canonhost.test", "pixelhost.test", "anchorhost.test"]) expect(ids("host"), h).not.toContain(h);
  });
  it("reads GTM ids from JSON blocks and noscript iframes (raw text under parse5's defaults), never from plain scripts", () => {
    expect(ids("gtm")).toEqual(["GTM-ABCD12", "GTM-NOSCR1"]);
    expect(html).toContain("GTM-INLIN1");
    expect(items.find((i) => i.id === "GTM-NOSCR1")!.target).toBe("https://www.googletagmanager.com/ns.html?id=GTM-NOSCR1&gtm_auth=x");
  });
  it("reads faces from the page's own sheets and inline blocks; archive stylesheet faces never appear", () => {
    expect(ids("face")).toEqual(["dataface", "deltaserif", "epsilongrotesk", "gammagrotesk", "glyphset", "hashyface", "localfirst", "weightyface"]);
    expect(items.some((i) => /iconochive/i.test(i.claim) || /iconochive/i.test(i.target ?? ""))).toBe(false);
  });
  it("a face declared only with local() loads no file and is no stack item; local() beside url() and data: URIs stay", () => {
    expect(items.some((i) => /fallback/i.test(i.claim) || /fallback/i.test(i.id))).toBe(false);
    expect(items.find((i) => i.id === "localfirst")).toMatchObject({ claim: "Local First", target: "https://static.cdnhost.test/fonts/Local-First.woff2" });
    expect(items.find((i) => i.id === "dataface")).toMatchObject({ target: null });
  });
  it("frameworks and data: URI faces have no domain: self is null", () => {
    expect(items.find((i) => i.kind === "framework")!.self).toBeNull();
    expect(items.find((i) => i.id === "dataface")!.self).toBeNull();
  });
  it("resolves a relative font src against the sheet's original URL", () => {
    expect(items.find((i) => i.id === "gammagrotesk")).toMatchObject({ claim: "Gamma Grotesk", target: "https://static.cdnhost.test/fonts/Gamma-Grotesk.woff2", self: false, source: { type: "font_face", file: "snapshots/2020-01/styles/1.css" } });
    expect(items.find((i) => i.id === "deltaserif")).toMatchObject({ target: "https://example.test/fonts/Delta-Serif.woff2", self: true, source: { file: "snapshots/2020-01/page.html" } });
  });
  it("keys a face by its file's family, falling back to the family for hashed, weight-only and icon stems", () => {
    expect(items.find((i) => i.id === "epsilongrotesk")!.claim).toBe("House Sans");
    expect(items.find((i) => i.id === "hashyface")!.claim).toBe("Hashy Face");
    expect(items.find((i) => i.id === "weightyface")!.claim).toBe("Weighty Face");
    expect(items.find((i) => i.id === "glyphset")!.claim).toBe("Glyph Set");
    expect(items.find((i) => i.id === "dataface")!.target).toBeNull();
  });
});

describe("face keys without build hashes", () => {
  const faceKey = (family: string, url: string) => {
    const css = `@font-face{font-family:"${family}";src:url(${url}) format("woff2")}`;
    const faces = stackItems({ html: "", sheets: [{ file: "s.css", url: "https://example.test/s.css", text: css }], brand: "example.test", base: "https://example.test/", pageFile: "p" }).filter((i) => i.kind === "face");
    expect(faces).toHaveLength(1);
    return faces[0].id;
  };
  it("a hash after the name's first dot never reaches the key", () => {
    const plain = faceKey("Acme Sans", "https://cdnhost.test/f/Acme_Sans.p.0aaaa1bbbb2cc.woff2");
    expect(faceKey("Acme Sans", "https://cdnhost.test/media/Acme_Sans.p.0s2yyo-clipe_.woff2")).toBe(plain);
    expect(plain).not.toMatch(/clipe|bbbb/);
    expect(faceKey("Acme Serif", "https://cdnhost.test/f/Acme_Serif-Bold.a03f9428.woff2")).toBe(faceKey("Acme Serif", "https://cdnhost.test/f/Acme_Serif-Bold.0h3wi2z_eouyg.woff2"));
  });
  it("a Google Fonts file and a base64-named file fall back to the family key", () => {
    const v8 = faceKey("Acme Mono", "https://fonts.gstatic.com/s/acmemono/v8/XyzAbcQrs7TuvWxy2Lmn.woff2");
    expect(v8).toBe(faceKey("Acme Mono", "https://fonts.gstatic.com/s/acmemono/v9/PqrStuVwx5YzaBcd8Efg.woff2"));
    expect(v8).toBe("acmemono");
    // A Google Fonts name with no digit is no hash token, yet still names no face.
    expect(faceKey("Acme Mono", "https://fonts.gstatic.com/s/acmemono/v10/XyzAbcQrsTuvWxyLmn.woff2")).toBe("acmemono");
    expect(faceKey("Acme Grotesk", "https://cdnhost.test/media/XyzAbcQrs7TuvWxy2Lmn.woff2")).toBe("acmegrotesk");
    expect(faceFileForKey("PqrStuVwx5YzaBcd8Efg")).toBe("");
    expect(faceFileForKey("Acme_Sans-Bold")).toBe("Acme_Sans-Bold");
  });
  it("a chip face from brand-history's file stem gets the same key as the same file's stack face", () => {
    expect(faceChainKeyOf({ key: "unrelated", fileStem: "Acme_Sans.p.0s2yyo-clipe_" })).toBe(faceKey("Acme Sans", "https://cdnhost.test/media/Acme_Sans.p.0s2yyo-clipe_.woff2"));
    expect(faceChainKeyOf({ key: "acmemono", fileStem: "XyzAbcQrs7TuvWxy2Lmn" })).toBe("acmemono");
  });
});

const M = (present: boolean, o: Partial<LaneMonth> = {}): LaneMonth => ({ month: "", ts: "", suspect: false, cssFlagged: false, present, ...o });
const series = (...ms: LaneMonth[]) => ms.map((m, i) => ({ ...m, month: `2020-${String(i + 1).padStart(2, "0")}`, ts: `2020${String(i + 1).padStart(2, "0")}15120000` }));
const shape = (kind: StackKindT, ms: LaneMonth[]) => laneRuns(kind, ms).map((r) => [r.first, r.sightings, r.held, r.censored, r.returned]);

describe("lane runs", () => {
  it("A, absent, A, A: the first run is not held, so the second is the item's first held run and not returned", () => {
    expect(shape("framework", series(M(true), M(false), M(true), M(true)))).toEqual([["2020-01", 1, false, false, false], ["2020-03", 2, true, false, false]]);
    expect(shape("framework", series(M(true), M(false), M(true), M(false), M(true), M(true)))).toEqual([["2020-01", 1, false, false, false], ["2020-03", 1, false, false, false], ["2020-05", 2, true, false, false]]);
  });
  it("runs after the first held run are returned, held or not", () => {
    expect(shape("framework", series(M(true), M(true), M(false), M(true), M(true)))).toEqual([["2020-01", 2, true, false, false], ["2020-04", 2, true, false, true]]);
    expect(shape("framework", series(M(true), M(true), M(false), M(true), M(false), M(true), M(true)))).toEqual([["2020-01", 2, true, false, false], ["2020-04", 1, false, false, true], ["2020-06", 2, true, false, true]]);
  });
  it("is held at two sightings, not one", () => {
    expect(HELD_AT).toBe(2);
    expect(shape("framework", series(M(false), M(true), M(false)))).toEqual([["2020-02", 1, false, false, false]]);
    expect(shape("framework", series(M(false), M(true), M(true), M(false)))).toEqual([["2020-02", 2, true, false, false]]);
  });
  it("a single sighting still open at the series end is censored", () => {
    expect(shape("framework", series(M(false), M(true)))).toEqual([["2020-02", 1, false, true, false]]);
    expect(shape("face", series(M(false), M(true), M(false, { cssFlagged: true })))).toEqual([["2020-02", 1, false, true, false]]);
  });
  it("suspect months bridge (neither a sighting nor an absence); gap months are not in the list and bridge", () => {
    expect(shape("framework", series(M(true), M(false, { suspect: true }), M(true)))).toEqual([["2020-01", 2, true, false, false]]);
    expect(shape("framework", series(M(true), M(true, { suspect: true }), M(false)))).toEqual([["2020-01", 1, false, false, false]]);
    expect(shape("framework", [M(true, { month: "2020-01", ts: "20200115120000" }), M(true, { month: "2020-07", ts: "20200715120000" })])).toEqual([["2020-01", 2, true, false, false]]);
  });
  it("a CSS-flagged month bridges a missing face or host, never a framework", () => {
    const ms = series(M(true), M(false, { cssFlagged: true }), M(true));
    expect(shape("face", ms)).toEqual([["2020-01", 2, true, false, false]]);
    expect(shape("host", ms)).toEqual([["2020-01", 2, true, false, false]]);
    expect(shape("framework", ms)).toEqual([["2020-01", 1, false, false, false], ["2020-03", 1, false, true, false]]);
  });
  it("a GTM id's absence ends nothing", () => {
    expect(shape("gtm", series(M(true), M(false), M(false), M(true)))).toEqual([["2020-01", 2, true, false, false]]);
  });
});
