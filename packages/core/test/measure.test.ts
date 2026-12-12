import { afterAll, describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { browsers } from "../bin/browser.js";
import { PageReader, foldColours, inkColour, shapeFacts, surfaceColour, type PageFacts } from "../src/providers/brandlore/measure.js";
import { mostRead } from "../src/extract/typography.js";
import { ownName } from "../src/providers/brandlore/index.js";
import { archivedAsset, isOwnReading, logoBytesOrFetch, normaliseReading, type PageReading } from "../src/providers/brandlore/reading.js";

const facts = (o: Partial<PageFacts> = {}): PageFacts => ({ seen: {}, firstSeen: {}, first: {}, canvas: "rgb(255, 255, 255)", fills: {}, inks: {}, lines: {}, chars: {}, charsOn: {}, marks: {}, tokens: {}, styles: [], radii: [], borders: [], shadows: {}, gradients: {}, gaps: {}, durations: [], easings: {}, animations: [], contexts: {}, buttons: [], breakpoints: [], favicons: [], ...o });
/** A screenshot of flat bands: [colour, share of the height]. */
const shot = (...bands: [[number, number, number], number][]) => { const p = new PNG({ width: 120, height: 100 }); let y = 0; for (const [c, h] of bands) for (const end = y + h * 100; y < end; y++) for (let x = 0; x < 120; x++) p.data.set([...c, 255], (y * 120 + x) * 4); return PNG.sync.write(p); };
const brand = (r: PageReading) => normaliseReading(r);

describe("what the page shows decides", () => {
  it("shades nobody can tell apart are one colour", () => expect(foldColours({ "rgb(240, 240, 240)": 5, "rgb(242, 241, 240)": 3, "rgb(200, 0, 0)": 1 })).toEqual([{ hex: "#F0F0F0", count: 8 }, { hex: "#C80000", count: 1 }]));
  it("the ink is the strongest colour with a real share of the words, not the most common grey", () => {
    expect(inkColour({ "rgb(119, 119, 119)": 800, "rgb(17, 17, 17)": 200 }, "#FFFFFF")).toBe("#111111");
    expect(inkColour({ "rgb(119, 119, 119)": 980, "rgb(17, 17, 17)": 20 }, "#FFFFFF")).toBe("#777777");
    expect(inkColour({ "rgb(240, 240, 240)": 50, "rgb(120, 130, 140)": 50 }, "#0A0A0A")).toBe("#F0F0F0");
  });
  it("the surface is the fill the screenshot shows, not one hidden under a picture", () => {
    const f = { canvas: "rgb(255, 255, 255)", seen: { "rgb(250, 253, 93)": 9e6 }, firstSeen: { "rgb(250, 253, 93)": 2e6 } };
    const area = (blue: number, white: number) => (hexes: string[]) => Object.fromEntries(hexes.map((h) => [h, h === "#FFFFFF" ? white : blue]));
    expect(surfaceColour(f, area(0, 0.9))).toBe("#FFFFFF");
    expect(surfaceColour(f, area(0.7, 0.1))).toBe("#FAFD5D");
    expect(surfaceColour(f, area(0.01, 0))).toBe("#FFFFFF"); // all pictures: the page's own background
  });
});

describe("the body text", () => {
  it("is the size most words are set in, not a large lead paragraph or a row of short labels", () => {
    const s = (size: string, chars: number, count: number) => ({ size, chars, count });
    expect(mostRead([s("14px", 60, 12), s("16px", 900, 3), s("30px", 200, 1)])!.size).toBe("16px");
    expect(mostRead([s("30px", 900, 1), s("16px", 400, 3)])!.size).toBe("16px");
    expect(mostRead([s("30px", 900, 1), s("12px", 20, 3)])!.size).toBe("30px");
    expect(mostRead<{ size: string; count: number }>([{ size: "14px", count: 12 }, { size: "16px", count: 3 }])!.size).toBe("14px");
  });
});

describe("the brand colour", () => {
  const white = "rgb(255, 255, 255)", ink = "rgb(20, 20, 20)", green = "rgb(0, 160, 90)", pink = "rgb(255, 56, 92)", purple = "rgb(120, 60, 220)";
  const page = (o: Partial<PageFacts>) => facts({ firstSeen: { [white]: 1 }, seen: { [white]: 1 }, fills: { [white]: 30 }, inks: { [ink]: 60 }, chars: { [ink]: 900 }, charsOn: { [white]: { [ink]: 900 } }, ...o });
  const button = (backgroundColor: string) => ({ text: "Get started", backgroundColor, color: white, borderRadius: "8px", boxShadow: "none", count: 1 });
  it("is the main button's when that is a colour, even beside a more common one", () => {
    const b = brand(shapeFacts(page({ fills: { [white]: 30, [green]: 1, [purple]: 9 }, first: { [green]: 1, [purple]: 9 }, buttons: [button(green)] })));
    expect([b.colors.primary, b.colors.cta, b.evidence?.primary_confidence]).toEqual(["#00A05A", "#00A05A", "cta"]);
  });
  it("is the logo's one colour when the button is black", () => {
    const b = brand(shapeFacts(page({ buttons: [button(ink)], logo: { inline: true, markup: "<svg/>", source: "svg", colours: [pink] } })));
    expect(b.colors.primary).toBe("#FF385C");
  });
  it("is the ink when the button is black and a colour appears once in an illustration", () => {
    const b = brand(shapeFacts(page({ fills: { [white]: 30, [purple]: 1 }, first: { [purple]: 1 }, buttons: [button(ink)] })));
    expect([b.colors.primary, b.evidence?.primary_confidence]).toEqual(["#141414", "monochrome"]);
  });
  it("is never a rare colour that the first screen does not show", () => {
    const r = shapeFacts(page({ fills: { [white]: 30, [purple]: 3 } }), shot([[255, 255, 255], 1]));
    expect(r.colors!.palette!.find((p) => p.normalized === "#783CDC")).toMatchObject({ elsewhere: true });
    expect(brand(r).colors.primary).toBe("#141414");
  });
  it("a hidden button does not win over one on the screenshot", () => {
    const r = shapeFacts(page({ fills: { [white]: 30, [green]: 1, [purple]: 1 }, buttons: [button(purple), button(green)] }), shot([[255, 255, 255], 0.9], [[0, 160, 90], 0.1]));
    expect(r.components!.buttons!.map((b) => b.states!.default!.backgroundColor)).toEqual([green]);
  });
});

describe("the logo's file is only ever asked of the archive, at the month's capture", () => {
  const at = "https://web.archive.org/web/20200115000000if_/https://example.com/";
  it.each([
    ["https://example.com/logo.png", "https://web.archive.org/web/20200115000000im_/https://example.com/logo.png"],
    ["http://brandlore.invalid/img/logo.png", "https://web.archive.org/web/20200115000000im_/https://example.com/img/logo.png"],
    ["http://brandlore.invalid/web/20191201000000im_/https://example.com/l.svg", "https://web.archive.org/web/20191201000000im_/https://example.com/l.svg"],
    ["data:image/png;base64,AA", "data:image/png;base64,AA"],
  ])("%s", (url, want) => expect(archivedAsset(url, at)).toBe(want));
});

describe("a logo that is a picture file", () => {
  const url = "https://web.archive.org/web/20200115000000im_/https://example.com/logo.svg", svg = "<svg xmlns='http://www.w3.org/2000/svg'/>";
  it("waits when the archive asks for a pause, then asks once more", async () => {
    const waits: number[] = []; let n = 0;
    const got = await logoBytesOrFetch({ logo: { url } }, "", async () => (n++ ? new Response(svg, { headers: { "content-type": "image/svg+xml" } }) : new Response("", { status: 429, headers: { "retry-after": "7" } })), async (ms) => { waits.push(ms); });
    expect([got?.format, n, waits]).toEqual(["svg", 2, [7000]]);
  });
  it("a sheet of icons is not a logo, and is never asked for", async () => {
    expect(await logoBytesOrFetch({ logo: { url: url.replace("logo.svg", "header-sprite.png") } }, "", async () => { throw new Error("asked"); })).toBeUndefined();
  });
  it("knows the site's own name, so GitHub's mark on GitHub is its logo", () => { expect(ownName("https://web.archive.org/web/20210115005505if_/https://www.github.com/")).toBe("github"); expect(ownName("https://web.archive.org/web/2021/http://bbc.co.uk/")).toBe("bbc"); });
});

// The rest opens a real browser; a computer that has not fetched it yet skips these.
describe.skipIf(!browsers()[0]?.ready)("a page opened in the browser", () => {
  const reader = new PageReader(); afterAll(() => reader.close());
  const html = `<!doctype html><html><head><meta property="og:site_name" content="Acme"><script>document.documentElement.dataset.ran = "yes"</script><style>
    :root{--brand-color:#0a7}body{margin:0;background:#fffdf5;color:#222;font:16px/1.5 Georgia,serif}h1{font:700 64px/1 "Acme Sans",Arial;letter-spacing:-2px}
    .cta{display:inline-block;background:#0a7;color:#fff;padding:12px 24px;border-radius:24px;transition:background .2s ease-out}.gone{display:none;background:red}
    .card{border:1px solid #ddd;box-shadow:0 4px 20px rgba(0,0,0,.2);border-radius:8px;padding:8px}pre span{color:#f0f}@media (max-width:600px){h1{font-size:20px}}</style></head>
    <body><header><a href="/"><svg class="logo" width="90" height="24" viewBox="0 0 90 24"><path d="M0 0h90v24H0z" style="fill:#0a7"/></svg></a><a href="/search"><svg class="search" width="20" height="20"><path d="M0 0h9v9z"/></svg></a></header>
    <h1>Hello there</h1><p>Some words that make a paragraph of body copy on the page.</p><a class="cta" href="/go">Get started</a><div class="card">A card</div><div class="gone">Hidden words</div><pre><span>code()</span></pre>
    <img src="https://example.com/never.png"><script src="https://example.com/never.js"></script></body></html>`;
  it("reads type, colour, corners, shadow, motion, buttons, tokens and the logo, and nothing hidden", async () => {
    const r = await reader.read(html), b = brand(r);
    expect(isOwnReading(r)).toBe(true);
    expect(b.colors).toMatchObject({ primary: "#00AA77", cta: "#00AA77", surface: "#FFFDF5", text: "#222222" });
    expect(b.type.heading).toMatchObject({ family: "Acme Sans", weight: "700" }); expect(b.type.body.family).toBe("Georgia");
    expect(r.typography!.styles![0]).toMatchObject({ context: "heading-1", size: "64px", lineHeight: "1.00", spacing: "-2px" });
    expect([b.shape.radius, b.elevation.shadowDepth]).toEqual(["large", 2]);
    expect(r.motion!.durations).toEqual([{ value: "0.2s", ms: 200, count: 1 }]);
    expect(r.logo).toMatchObject({ inline: true, colour: "#00AA77" }); expect(r.logo!.markup).toContain('fill="rgb(0, 170, 119)"');
    expect(JSON.stringify(r.colors!.palette)).not.toMatch(/FF0000|FF00FF/);
    expect(r.colors!.palette!.find((p) => p.normalized === "#00AA77")!.tokens).toContain("--brand-color");
  });
  it("gives the same answer twice, and runs none of the page's scripts", async () => {
    expect(await reader.read(html)).toEqual(await reader.read(html));
    expect(JSON.stringify(await reader.facts(`<body><p id=a>Before</p><script>document.getElementById("a").textContent="After, and longer"</script>`))).toContain('"chars":{"rgb(0, 0, 0)":6}');
  });
  it("another company's mark is not the logo, unless it is this one's", async () => {
    const page = `<header><a href="/" aria-label="Homepage"><svg class="octicon mark-github" width="32" height="32"><path d="M0 0h9v9z"/></svg></a></header>`;
    expect((await reader.read(page, undefined, "github")).logo).toMatchObject({ inline: true });
    expect((await reader.read(page, undefined, "example")).logo).toBeUndefined();
  });
  it("an empty page is measured, not a crash", async () => { const b = brand(await reader.read("")); expect([b.colors.surface, b.type.heading.family]).toEqual(["#FFFFFF", "unknown"]); });
});
