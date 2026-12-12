import { describe, expect, it } from "vitest";
import { classifySvgStyle, familyStyle, iconSignature } from "../src/extract/icons.js";
import type { CssSource, IconProbe, IconProbeSvg, IconSignature } from "../src/extract/signatures.js";
import { svgGeometryHash } from "../src/util/svghash.js";

const page = (body: string, css = "", sheets: CssSource[] = [], extra: Partial<Parameters<typeof iconSignature>[0]> = {}): IconSignature => {
  const html = `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`;
  const sig = iconSignature({ html, css: sheets, ...extra });
  if (!sig) throw new Error("no signature");
  return sig;
};
const svg = (attrs: string, inner: string) => `<svg ${attrs}>${inner}</svg>`;
const probeSvg = (over: Partial<IconProbeSvg>): IconProbeSvg => ({ index: 0, width: 16, height: 16, visible: true, firstPath: "", fills: ["none"], strokes: ["none"], strokeWidth: null, color: "rgb(0, 0, 0)", inHeader: false, inLink: false, ...over });
const probe = (over: Partial<IconProbe>): IconProbe => ({ version: 1, svgTotal: 0, svgs: [], images: [], posters: [], fontGlyphs: [], ...over });

describe("classifySvgStyle: the style of one glyph from its own paint", () => {
  it("outline: every painted shape is stroke-only", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"', '<path d="M4 4h16"></path><circle cx="12" cy="12" r="4"></circle>'))).toBe("outline");
  });

  it("filled: one colour, filled shapes; an unpainted, unclassed glyph takes the spec's black fill", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 16 16"', '<path fill="#112233" d="M0 0h16v16z"></path>'))).toBe("filled");
    expect(classifySvgStyle(svg('viewBox="0 0 16 16"', '<path d="M0 0h16v16z"></path>'))).toBe("filled");
  });

  it("a stroke in the fill's own colour only thickens the shape: filled, not mixed", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 16 16"', '<path fill="#000" stroke="#000" d="M0 0h16v16z"></path>'))).toBe("filled");
  });

  it("mixed: one colour, some shapes stroked and some filled", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 10 10"', '<circle cx="4" cy="4" r="3" fill="none" stroke="#445566"></circle><path fill="#445566" d="M6 6l3 3"></path>'))).toBe("mixed");
  });

  it("duotone: two colours, or one colour at two opacities", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 16 16"', '<path fill="#ff0000" d="M0 0h8v8z"></path><path fill="#0000ff" d="M8 8h8v8z"></path>'))).toBe("duotone");
    expect(classifySvgStyle(svg('viewBox="0 0 16 16"', '<g fill="currentColor"><path d="M0 0h8v8z"></path><path opacity=".4" d="M8 8h8v8z"></path></g>'))).toBe("duotone");
  });

  it("multicolour: three colours or a gradient of two stop colours; a one-colour fade is not a gradient of colours", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 16 16"', '<path fill="#f00" d="M0 0h4v4z"></path><path fill="#0f0" d="M4 4h4v4z"></path><path fill="#00f" d="M8 8h4v4z"></path>'))).toBe("multicolour");
    const grad = (a: string, b: string) => svg('viewBox="0 0 16 16"', `<defs><linearGradient id="g"><stop offset="0" stop-color="${a}"></stop><stop offset="1" stop-color="${b}" stop-opacity="0"></stop></linearGradient></defs><path fill="url(#g)" d="M0 0h16v16z"></path>`);
    expect(classifySvgStyle(grad("#ff0000", "#0000ff"))).toBe("multicolour");
    expect(classifySvgStyle(grad("#ff0000", "#ff0000"))).toBe("filled");
  });

  it("illustrative: three or more colours over eight or more painted shapes", () => {
    const shapes = Array.from({ length: 9 }, (_, i) => `<rect x="${i}" y="0" width="1" height="1" fill="${["#f00", "#0f0", "#00f"][i % 3]}"></rect>`).join("");
    expect(classifySvgStyle(svg('viewBox="0 0 120 80"', shapes))).toBe("illustrative");
  });

  it("paint inherits through <svg> and <g>, inline style beats a presentation attribute, and a <line> has no fill", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 16 16" fill="none"', '<g stroke="#000"><path d="M0 0L16 16"></path></g>'))).toBe("outline");
    expect(classifySvgStyle(svg('viewBox="0 0 16 16" fill="#000"', '<path style="fill:none;stroke:#000" d="M0 0L16 16"></path>'))).toBe("outline");
    expect(classifySvgStyle(svg('viewBox="0 0 16 16"', '<line x1="0" y1="0" x2="16" y2="16" stroke="#000"></line>'))).toBe("outline");
  });

  it("a <use> resolves to its symbol inside the snippet", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 16 16"', '<defs><symbol id="s" viewBox="0 0 16 16"><path fill="none" stroke="#000" d="M0 0L16 16"></path></symbol></defs><use href="#s"></use>'))).toBe("outline");
  });

  it("unknown: nothing painted, or a classed glyph with no paint of its own and no stylesheet given", () => {
    expect(classifySvgStyle(svg('viewBox="0 0 16 16" fill="none"', '<path d="M0 0L16 16"></path>'))).toBe("unknown");
    const classed = svg('class="ico" viewBox="0 0 10 10"', '<path class="ico__line" d="M0 5h7"></path>');
    expect(classifySvgStyle(classed)).toBe("unknown");
    expect(classifySvgStyle(classed, { css: [".ico{fill:none;stroke:currentColor}"] })).toBe("outline");
  });
});

describe("familyStyle: one style for a family's distinct glyphs", () => {
  it("takes a style held by three quarters of the classified glyphs", () => {
    expect(familyStyle(["outline", "outline", "outline", "filled"])).toBe("outline");
  });
  it("outline and filled below that share are mixed; other splits take the commonest", () => {
    expect(familyStyle(["outline", "outline", "filled"])).toBe("mixed");
    expect(familyStyle(["duotone", "duotone", "multicolour"])).toBe("duotone");
  });
  it("unknown glyphs do not vote", () => {
    expect(familyStyle(["unknown", "unknown", "filled"])).toBe("filled");
    expect(familyStyle(["unknown"])).toBe("unknown");
    expect(familyStyle([])).toBe("unknown");
  });
});

const ARROW = (attrs: string) => svg(`viewBox="0 0 10 10" ${attrs}`, '<path fill="none" stroke="currentColor" d="M1 1l4 4-4 4"></path>');
const CROSS = svg('viewBox="0 0 10 10" width="10" height="10"', '<path fill="none" stroke="currentColor" d="M1 1L9 9M9 1L1 9"></path>');

describe("iconSignature: families, counts and sizes", () => {
  it("repeated glyphs are deduped by geometry: the same arrow at other sizes and paints counts once as distinct", () => {
    const body = [ARROW('width="10" height="10"'), ARROW('width="10" height="10" class="x"'), ARROW('width="16" height="16"'), ARROW('width="10" height="10" color="#333"'), ARROW('width="10" height="10"'), CROSS].map((s) => `<a href="/next">${s}</a>`).join("");
    const sig = page(body);
    expect(sig.families).toHaveLength(1);
    const f = sig.families[0];
    expect(f).toMatchObject({ format: "svg-inline", style: "outline", grid: 10, count: 6, distinct: 2, sizes: [10, 16], sizeSource: "attributes", colourMode: "currentColor" });
    expect(f.glyphs.map((g) => g.hash)).toEqual([svgGeometryHash(ARROW("")), svgGeometryHash(CROSS)]);
    expect(sig.dominant).toBe(0);
    expect(sig.totals).toEqual({ count: 6, distinct: 2, families: 1 });
  });

  it("size from attributes, then CSS rules (a % of a sized parent included), then the viewBox; over the icon box is an illustration", () => {
    const css = ".ico{width:20px;height:20px}.box{width:36px;height:36px}.full{width:100%;height:100%}";
    const body = [
      svg('viewBox="0 0 24 24" class="ico"', '<path d="M0 0h24v24z"></path>'),
      svg('viewBox="0 0 24 24"', '<path d="M1 1h22v22z"></path>'),
      `<span class="box">${svg('viewBox="0 0 24 24" class="full"', '<path d="M2 2h20v20z"></path>')}</span>`,
      svg('viewBox="0 0 24 24" width="64" height="64"', '<path d="M3 3h18v18z"></path>'),
    ].join("");
    const sig = page(body, css);
    expect(sig.families).toHaveLength(1);
    expect(sig.families[0]).toMatchObject({ grid: 24, count: 3, sizes: [20, 24, 36] });
    expect(sig.excluded.illustrations).toBe(1);
  });

  it("families are ordered by glyph count, the dominant first", () => {
    const sig = page(CROSS + [1, 2, 3].map((i) => svg('viewBox="0 0 24 24" width="24" height="24"', `<path d="M${i} 0h4v4z"></path>`)).join(""));
    expect(sig.families.map((f) => [f.grid, f.count])).toEqual([[24, 3], [10, 1]]);
    expect(sig.dominant).toBe(0);
  });
});

describe("iconSignature: what is left out", () => {
  const LOGO = svg('viewBox="0 0 100 30" width="100" height="30"', '<path d="M0 0h100v30H0z"></path>');
  const MARK = svg('viewBox="0 0 30 30" width="30" height="30"', '<path d="M15 0l15 30H0z"></path>');

  it("the logo by its own geometry, and an image that starts a link to the site root", () => {
    const sig = page(`<header>${LOGO}<a href="https://web.archive.org/web/2020/https://example.test/">${MARK}<span>Home</span></a></header>${CROSS}`, "", [], { logo: { format: "svg", markup: LOGO } });
    expect(sig.excluded.logos).toBe(2);
    expect(sig.totals.count).toBe(1);
  });

  it("an arrow after the text of a root link stays an icon", () => {
    const sig = page(`<a href="https://web.archive.org/web/2020/https://account.example.test/">Sign in ${ARROW('width="10" height="10"')}</a>`);
    expect(sig.excluded.logos).toBe(0);
    expect(sig.totals.count).toBe(1);
  });

  it("the archive's own furniture", () => {
    const sig = page(`<div id="wm-ipp-base">${CROSS}<img src="https://web-static.archive.org/_static/images/toolbar/x.png" width="16" height="16"></div>${CROSS}`);
    expect(sig.excluded.archive).toBe(2);
    expect(sig.totals.count).toBe(1);
  });

  it("an icon hidden from outside (a closed menu) still counts; a shape hidden inside a glyph is not drawn", () => {
    const sig = page(`<div style="visibility:hidden">${CROSS}</div>`);
    expect(sig.totals.count).toBe(1);
    expect(classifySvgStyle(svg('viewBox="0 0 10 10"', '<path fill="#000" d="M0 0h10v10z"></path><path visibility="hidden" fill="#f00" d="M1 1h1v1z"></path>'))).toBe("filled");
  });
});

describe("iconSignature: paint from the page's CSS", () => {
  it("class rules paint the glyph; :hover rules and rules for another viewport do not", () => {
    const css = ".ico{fill:none;stroke:currentColor;stroke-width:2px}.ico:hover{fill:#f00}@media (max-width:600px){.ico{fill:#00f}}@media print{.ico{fill:#0f0}}";
    const sig = page(svg('class="ico" viewBox="0 0 10 10" width="10" height="10"', '<path d="M1 1l4 4-4 4"></path>'), css);
    expect(sig.families[0]).toMatchObject({ style: "outline", strokeWidth: 2, colourMode: "currentColor" });
  });

  it("the more specific rule wins, and !important beats it", () => {
    const glyph = `<div class="wrap">${svg('class="ico" viewBox="0 0 10 10" width="10" height="10"', '<path d="M1 1l4 4-4 4"></path>')}</div>`;
    const base = ".ico{fill:none;stroke-width:1px}";
    expect(page(glyph, `${base}.wrap .ico{stroke:#123456}.ico{stroke:currentColor}`).families[0].colourMode).toBe("single");
    expect(page(glyph, `${base}.wrap .ico{stroke:#123456}.ico{stroke:currentColor!important}`).families[0].colourMode).toBe("currentColor");
  });

  it("stylesheets served by the archive are not the page's", () => {
    const sheets: CssSource[] = [{ url: "https://web-static.archive.org/_static/css/banner-styles.css", text: ".ico{fill:none;stroke:#000}" }];
    const sig = page(svg('class="ico" viewBox="0 0 10 10" width="10" height="10"', '<path d="M1 1h8v8z"></path>'), "", sheets);
    expect(sig.families[0].style).toBe("filled");
  });
});

describe("iconSignature: sprites", () => {
  it("uses of an inline sprite form one family, glyphs by their symbol's geometry and paint inherited through the use", () => {
    const symbols = ["M0 0h16v16z", "M1 1h14v14z", "M2 2h12v12z", "M3 3h10v10z"].map((d, i) => `<symbol id="s${i}" viewBox="0 0 16 16"><path d="${d}"></path></symbol>`);
    const sheet = `<svg style="display:none">${symbols.join("")}</svg>`;
    const use = (id: string) => svg('width="16" height="16" fill="currentColor"', `<use href="#${id}"></use>`);
    const sig = page(sheet + use("s0") + use("s0") + use("s1"));
    expect(sig.families).toHaveLength(1);
    expect(sig.families[0]).toMatchObject({ format: "svg-sprite", style: "filled", grid: 16, count: 3, distinct: 2, colourMode: "currentColor", sizes: [16] });
    expect(sig.families[0].glyphs[0].hash).toBe(svgGeometryHash(symbols[0]));
    expect(sig.caveats).toContain("sprite symbols: 4 declared, 2 used");
  });
});

describe("iconSignature: icon fonts", () => {
  const css = [
    '@font-face{font-family:"Pict Glyphs";src:url(/f/pict.woff)}',
    '@font-face{font-family:"Spare Icons";src:url(/f/spare.woff)}',
    '@font-face{font-family:"Body Sans";src:url(/f/body.woff)}',
    '.g:before{font-family:"Pict Glyphs";font-size:20px}',
    '.g-star:before{content:"\\e001"}.g-home:before{content:"\\e002"}',
  ].join("");
  const archive: CssSource = { url: "https://web-static.archive.org/_static/css/iconochive.css", text: '@font-face{font-family:"Archive Glyphs"}.ar-x:before{content:"\\e900";font-family:"Archive Glyphs"}' };

  it("glyphs drawn through ::before content form a family; declared-only icon fonts are declaredUnused; archive fonts and the logo link are left out", () => {
    const body = '<i class="g g-star"></i><i class="g g-star"></i><i class="g g-home"></i><a href="/"><i class="g g-home"></i></a><span class="ar-x"></span>';
    const sig = page(body, css, [archive]);
    expect(sig.families).toHaveLength(1);
    expect(sig.families[0]).toMatchObject({ format: "icon-font", name: "Pict Glyphs", count: 3, distinct: 2, sizes: [20], style: "unknown", colourMode: "currentColor" });
    expect(sig.declaredUnused).toEqual(["Spare Icons"]);
    expect(sig.excluded.logos).toBe(1);
  });

  it("private-use text in an element is a glyph of its font", () => {
    const sig = page('<span style="font-family:Marks"></span><span style="font-family:Marks"></span><span>plain text</span>');
    expect(sig.families[0]).toMatchObject({ format: "icon-font", name: "Marks", count: 2, distinct: 2 });
  });
});

describe("iconSignature: rasters and video posters in the icon box", () => {
  it("small images and posters are families; avatars, spacers and large images are not", () => {
    const css = ".box{display:block;width:36px;height:36px}.fill{width:100%;height:100%}";
    const body = [
      '<img src="/i/one.png" width="36" height="36">',
      '<img src="/i/two.png" width="36" height="36" alt="">',
      '<img src="/p/a.png" width="24" height="24" alt="Avatar of someone">',
      '<img src="/p/b.png" width="24" height="24" style="border-radius:50%">',
      '<img src="/t.gif" width="1" height="1">',
      '<img src="/hero.jpg" width="800" height="400">',
      '<span class="box"><video class="fill" poster="/v/p.png"></video></span>',
    ].join("");
    const sig = page(body, css);
    const byFormat = Object.fromEntries(sig.families.map((f) => [f.format, f]));
    expect(byFormat.raster).toMatchObject({ count: 2, distinct: 2, sizes: [36], name: "/i", style: "unknown" });
    expect(byFormat["video-poster"]).toMatchObject({ count: 1, sizes: [36] });
    expect(sig.excluded.avatars).toBe(2);
    expect(sig.totals.families).toBe(2);
  });
});

describe("iconSignature: the render probe", () => {
  const big = svg('viewBox="0 0 10 10" width="64" height="64"', '<path d="M0 0h10"></path>');
  const small = svg('viewBox="0 0 16 16" width="16" height="16"', '<path d="M5 5h1v1z"></path>');

  it("an svg joined by index and first path takes the rendered size and computed paint", () => {
    const p = probe({ svgTotal: 2, svgs: [probeSvg({ index: 0, width: 20, height: 20, firstPath: "M0 0h10", fills: ["none"], strokes: ["rgb(0, 0, 0)"], strokeWidth: 1.5, color: "rgb(0, 0, 0)" })] });
    const sig = page(big + small, "", [], { probe: p });
    expect(sig.render).toBe("measured");
    const joined = sig.families.find((f) => f.sizeSource === "render");
    expect(joined).toMatchObject({ style: "outline", sizes: [20], strokeWidth: 1.5, colourMode: "currentColor" });
    expect(sig.caveats).toContain("probe joined 1 of 2 svgs");
  });

  it("an entry whose first path disagrees is not joined: the attributes stand", () => {
    const p = probe({ svgTotal: 2, svgs: [probeSvg({ index: 1, width: 40, height: 40, firstPath: "M9 9h1" })] });
    const sig = page(big + small, "", [], { probe: p });
    expect(sig.families).toHaveLength(1);
    expect(sig.families[0]).toMatchObject({ sizes: [16], sizeSource: "attributes", style: "filled" });
    expect(sig.excluded.illustrations).toBe(1);
  });

  it("a measured render lists the images it drew in the icon box: others are not candidates, listed ones take the rendered size", () => {
    const body = '<img src="https://web.archive.org/web/2020im_/https://cdn.example.test/i/one.png?w=240" width="36" height="36"><img src="/i/two.png" width="36" height="36">';
    const p = probe({ images: [{ index: 0, src: "https://cdn.example.test/i/one.png?w=240", width: 24, height: 24, naturalWidth: 240, naturalHeight: 240, alt: "", inHeader: false, inLink: false }] });
    const sig = page(body, "", [], { probe: p });
    expect(sig.families[0]).toMatchObject({ format: "raster", count: 1, sizes: [24], sizeSource: "render" });
  });

  it("a month rendered before the probe is not measured, and an empty page is not built", () => {
    expect(page(CROSS).render).toBe("not_measured");
    expect(iconSignature({ html: "", css: [] })).toBeUndefined();
  });
});
