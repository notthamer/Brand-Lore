import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { snapshotHash } from "../src/extract/compare-motion.js";
import { svgGeometryHash } from "../src/util/svghash.js";
import { parseDocument, elements, attr } from "../src/extract/dom.js";
import { GLYPH_ANCHOR, humanAgrees, locateGlyph, OFFLINE_CSP, offlinePage, pageSheets, parseHumanAnswer, spotcheckCells, startSpotcheckServer } from "../src/label/spotcheck.js";

describe("parseHumanAnswer", () => {
  it("reads each field as the rubric's answer type", () => {
    expect(parseHumanAnswer("pattern", "Present")).toBe("present");
    expect(parseHumanAnswer("keyframe", "absent")).toBe("absent");
    expect(parseHumanAnswer("duration", "150")).toBe(150);
    expect(parseHumanAnswer("easing-family", "ease-out")).toBe("ease-out");
    expect(parseHumanAnswer("easing-curve", "0.25, .1, 0.25, 1")).toBe("0.25,0.1,0.25,1");
    expect(parseHumanAnswer("easing-curve", "ease-in")).toBe("0.42,0,1,1");
    expect(parseHumanAnswer("easing-curve", "cubic-bezier(.19,1,.22,1)")).toBe("0.19,1,0.22,1");
    expect(parseHumanAnswer("icon-style", "outline")).toBe("outline");
    expect(parseHumanAnswer("icon-size", 24)).toBe(24);
    expect(parseHumanAnswer("icon-format", ["svg", "icon-font", "svg"])).toBe("icon-font,svg");
    expect(parseHumanAnswer("icon-format", ["none"])).toBe("none");
    expect(parseHumanAnswer("icon-format", [])).toBe("none");
    expect(parseHumanAnswer("icon-family-count", "3")).toBe(3);
    for (const f of ["pattern", "duration", "icon-format", "easing-curve"] as const) expect(parseHumanAnswer(f, "undecidable")).toBe("undecidable");
  });
  it("refuses what is not an answer", () => {
    expect(() => parseHumanAnswer("pattern", "maybe")).toThrow(/one of/);
    expect(() => parseHumanAnswer("duration", "fast")).toThrow(/number/);
    expect(() => parseHumanAnswer("icon-family-count", "2.5")).toThrow(/whole number/);
    expect(() => parseHumanAnswer("icon-format", ["svg", "png"])).toThrow(/formats/);
    expect(() => parseHumanAnswer("easing-curve", "1,2,3")).toThrow(/four numbers/);
    expect(() => parseHumanAnswer("icon-style", "unknown")).toThrow(/one of/);
  });
});

describe("humanAgrees", () => {
  const decided = (answer: string | number) => ({ status: "decided", answer });
  it("uses the field's tolerance", () => {
    expect(humanAgrees("duration", 180, decided(150))).toBe(true);
    expect(humanAgrees("duration", 250, decided(150))).toBe(false);
    expect(humanAgrees("icon-size", 17, decided("16"))).toBe(true);
    expect(humanAgrees("icon-format", "svg,icon-font", decided("icon-font,svg"))).toBe(true);
    expect(humanAgrees("pattern", "absent", decided("present"))).toBe(false);
  });
  it("counts can't-tell on a decided cell as not agreeing, and has nothing to agree with on an undecidable one", () => {
    expect(humanAgrees("pattern", "undecidable", decided("present"))).toBe(false);
    expect(humanAgrees("pattern", "present", { status: "undecidable" })).toBeNull();
    expect(humanAgrees("pattern", "present", undefined)).toBeNull();
  });
});

const ICON = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M1 1L15 15" stroke="currentColor" fill="none"/></svg>';
const SPRITE = '<svg style="display:none"><symbol id="i-star" viewBox="0 0 24 24"><path d="M12 2l3 7h7l-6 4 2 7-6-4-6 4 2-7-6-4h7z"/></symbol></svg>';
const page = (body: string, head = "") => `<!doctype html><html><head><meta charset="utf-8">${head}<link rel="stylesheet" href="https://web.archive.org/x.css"><base href="https://web.archive.org/"><meta http-equiv="refresh" content="0;url=https://example.test/"><script>alert(1)</script><style>.inline{color:red}</style></head><body>${body}<script src="https://web.archive.org/a.js"></script></body></html>`;

const SHEETS = [
  { file: "0.css", url: "https://web-static.archive.org/_static/css/banner-styles.css" },
  { file: "2.css", url: "https://web.archive.org/web/2020cs_/https://example.test/a.css" },
  { file: "3.css", url: "https://web.archive.org/web/2020cs_/https://example.test/b.css" },
  { file: "4.css", url: "https://web.archive.org/web/2020cs_/https://example.test/imported.css" },
];
const unsafe = (html: string) => [...elements(parseDocument(html))].filter((e) => e.tagName === "script" || e.tagName === "base" || (e.tagName === "meta" && attr(e, "http-equiv")) || (e.tagName === "link" && !/^styles\//.test(attr(e, "href") ?? "")));

describe("offlinePage", () => {
  it("removes scripts (HTML and SVG), base, refresh and non-stylesheet links, and keeps inline styles where they were", () => {
    const html = page(`<p class="inline">hi</p><svg width="10" height="10"><script>alert(2)</script><rect width="10" height="10"/></svg>`, '<link rel="icon" href="/favicon.ico">');
    const out = offlinePage(html, SHEETS).html;
    expect(unsafe(out)).toEqual([]);
    expect(out).toContain("<style>.inline{color:red}</style>");
    expect(out).not.toContain("favicon");
  });
  it("cannot be tricked by a stray < into rebuilding a stripped tag", () => {
    const html = page('<<script></script>meta http-equiv="refresh" content="0;url=http://127.0.0.1:9/x"><<script></script>script>alert(1)<<script></script>/script><<script></script>link rel="stylesheet" href="http://127.0.0.1:9/y.css">');
    expect(unsafe(offlinePage(html, SHEETS).html)).toEqual([]);
  });
  it("rewrites each stylesheet link in place, in the page's order, with its media; links never-linked stored sheets first; archive sheets never", () => {
    const html = `<!doctype html><html><head><title>t</title><link rel="stylesheet" href="https://web.archive.org/web/2020cs_/https://example.test/b.css"><style>.x{}</style><link rel="stylesheet" media="print" href="/web/2020cs_/https://example.test/a.css?v=2"><link rel="stylesheet" href="https://web-static.archive.org/_static/css/banner-styles.css"></head><body></body></html>`;
    const { html: out, unlinked } = offlinePage(html, SHEETS);
    const links = [...elements(parseDocument(out))].filter((e) => e.tagName === "link").map((e) => `${attr(e, "href")}${attr(e, "media") ? ` ${attr(e, "media")}` : ""}`);
    expect(links).toEqual(["styles/4.css", "styles/3.css", "styles/2.css print"]);
    expect(unlinked).toEqual(["4.css"]);
    expect(out.indexOf("styles/3.css")).toBeLessThan(out.indexOf("<style>.x{}</style>"));
    expect(out.indexOf("<style>.x{}</style>")).toBeLessThan(out.indexOf("styles/2.css"));
  });
  it("empties frames and objects so they keep their box and load nothing", () => {
    const out = offlinePage(page('<iframe srcdoc="<meta http-equiv=refresh content=0;url=http://x>" width="300"></iframe><object data="http://x/y.swf"></object>'), SHEETS).html;
    expect(out).toContain('<iframe width="300"></iframe>');
    expect(out).not.toMatch(/srcdoc|data="/);
  });
  it("outlines every element drawing the glyph, inline or through a sprite, with the fragment target on the glyph itself", () => {
    const html = page(`${SPRITE}<nav><a href="/home" class="lnk">${ICON}</a></nav><main>${ICON}<svg width="20" height="20"><use href="#i-star"/></svg></main>`);
    const inline = offlinePage(html, SHEETS, { hash: svgGeometryHash(ICON) });
    expect(inline.glyphMatches).toBe(2);
    expect(inline.anchor).toBe(GLYPH_ANCHOR);
    const doc = parseDocument(inline.html);
    const marked = [...elements(doc)].filter((e) => attr(e, "data-brandlore-glyph"));
    expect(marked.map((e) => attr(e, "data-brandlore-glyph"))).toEqual(["1", "2"]);
    // The first glyph is still inside its link: no element was inserted for the parser to re-parent it around.
    expect((marked[0].parentNode as { tagName?: string }).tagName).toBe("a");
    expect(attr(marked[0], "id")).toBe(GLYPH_ANCHOR);
    const symbol = /<symbol[\s\S]*?<\/symbol>/.exec(SPRITE)![0];
    expect(offlinePage(html, SHEETS, { hash: svgGeometryHash(symbol) }).glyphMatches).toBe(2); // the sprite sheet's <svg> and the <use>
    expect(offlinePage(html, SHEETS, { hash: "0000000000000000" })).toMatchObject({ glyphMatches: 0, anchor: null });
  });
  it("uses the glyph's own id as the fragment target when it has one", () => {
    const withId = ICON.replace("<svg ", '<svg id="home-icon" ');
    const r = offlinePage(page(withId), SHEETS, { hash: svgGeometryHash(ICON) });
    expect(r.anchor).toBe("home-icon");
    expect(r.html).not.toContain(GLYPH_ANCHOR);
  });
  it("locates small images by the hash icons.ts gives them", async () => {
    const { createHash } = await import("node:crypto");
    const { assetKey } = await import("../src/providers/brandlore/bundle.js");
    const src = "https://web.archive.org/web/2020im_/https://example.test/icons/home.png";
    const hash = createHash("sha1").update(`raster:${assetKey(src)}`).digest("hex").slice(0, 16);
    expect(locateGlyph(`<img src="${src}" width="20" height="20"><img src="other.png">`, { hash })).toHaveLength(1);
  });
});

describe("pageSheets", () => {
  it("keeps stored sheets in order and drops archive furniture", () => {
    expect(pageSheets([{ file: "0.css", url: "https://web-static.archive.org/_static/css/banner-styles.css" }, { file: "2.css", url: "https://web.archive.org/web/2020cs_/https://example.test/a.css" }, { file: "index.json" }, { file: "3.css" }])).toEqual(["2.css", "3.css"]);
  });
});

describe("spotcheck server", () => {
  let root: string;
  let out: string;
  let adj: string;
  const ac = new AbortController();
  let base: string;
  const SECRET = ["JUDGE-NOTE-SECRET", "taste", "dembrandt", "seeded-agreement", "disagreement"];
  const cells = [
    { host: "example.test", month: "2020-01", id: "pattern:sticky_header", field: "pattern", question: "Does the page header stay pinned to the top of the window while the page scrolls down?", humanSample: true, reason: "disagreement" },
    { host: "example.test", month: "2020-01", id: "duration:typical", field: "duration", question: "How long do transitions take?", humanSample: false, reason: "seeded-agreement" },
    { host: "example.test", month: "2020-01", id: "icon-size:abc", field: "icon-size", question: "At what size is the icon family rendered?", glyph: { hash: svgGeometryHash(ICON) }, humanSample: true, reason: "seeded-agreement" },
  ];
  const get = (p: string, headers: Record<string, string> = {}) => fetch(base + p, { headers });
  const post = (body: unknown, headers: Record<string, string> = {}) => fetch(base + "answer", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "brandlore-spot-"));
    out = join(root, "data");
    adj = join(root, "adjudication");
    const dir = join(out, "example.test", "snapshots", "2020-01");
    await mkdir(join(dir, "styles"), { recursive: true });
    await writeFile(join(dir, "page.html"), page(`<header class="top">Example</header><nav>${ICON}</nav>`));
    await writeFile(join(dir, "hero.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await writeFile(join(dir, "full.jpg"), Buffer.from([0xff, 0xd8]));
    await writeFile(join(dir, "styles", "2.css"), ".top{position:sticky;top:0}");
    await writeFile(join(dir, "styles", "index.json"), JSON.stringify([{ file: "0.css", url: "https://web-static.archive.org/_static/css/banner-styles.css" }, { file: "2.css", url: "https://web.archive.org/web/2020cs_/https://example.test/a.css" }]));
    await mkdir(join(out, "eval"), { recursive: true });
    await writeFile(join(out, "eval", "adjudication-queue.motion-icons.json"), JSON.stringify({ seed: "s1", rubricVersion: 2, cells }));
    await mkdir(adj, { recursive: true });
    const judges = (answer: string | number) => [{ judge: "j1", answer, evidence: [{ file: "styles/2.css", quote: ".top{position:sticky" }], note: "JUDGE-NOTE-SECRET" }, { judge: "j2", answer, evidence: [{ file: "styles/2.css", quote: "top:0" }] }];
    await writeFile(join(adj, "example.test-2020-01.json"), JSON.stringify({ host: "example.test", month: "2020-01", snapshotHash: await snapshotHash(dir), rubricVersion: 2, cells: { "pattern:sticky_header": { status: "decided", answer: "present", judges: judges("present") }, "icon-size:abc": { status: "decided", answer: 16, judges: judges(16) } } }));
    base = await startSpotcheckServer({ out, adjudicationDir: adj, labeller: "tester", signal: ac.signal, now: () => new Date("2026-10-31T12:00:00Z") });
  });
  afterAll(() => ac.abort());

  it("offers only the sampled cells and shows no provider, judge or cell reason on any page", async () => {
    expect(spotcheckCells({ cells: cells as never })).toHaveLength(2);
    const bodies = await Promise.all(["", "c/0", "c/1", "c/0/page", "c/1/page", "s/example.test/2020-01/source", "s/example.test/2020-01/styles/2.css"].map(async (p) => (await get(p)).text()));
    for (const b of bodies) for (const s of SECRET) expect(b.toLowerCase()).not.toContain(s.toLowerCase());
    expect(bodies[1]).toContain("Does the page header stay pinned");
    expect(bodies[2]).toContain(`/c/1/page#${GLYPH_ANCHOR}`);
    expect(bodies[0]).not.toContain("How long do transitions take");
    expect((await get("c/2")).status).toBe(404);
  });
  it("serves the saved page with no script and no network, the glyph outlined, and only the month's own sheets", async () => {
    const res = await get("c/1/page");
    expect(res.headers.get("content-security-policy")).toBe(OFFLINE_CSP);
    expect(OFFLINE_CSP).toMatch(/sandbox allow-same-origin$/); // blocks meta refresh, which CSP fetch rules do not
    const html = await res.text();
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('data-brandlore-glyph="1"');
    expect(html).toContain('href="styles/2.css"');
    expect((await get("c/1/styles/2.css")).status).toBe(200);
    expect((await get("c/1/styles/0.css")).status).toBe(404); // archive furniture is not evidence
    expect((await get("s/example.test/2020-01/styles/0.css")).status).toBe(404);
    expect((await get("s/other.test/2020-01/source")).status).toBe(404);
    expect((await get("s/example.test/2020-01/meta.json")).status).toBe(404);
    expect((await get("s/example.test/2020-01/hero.png")).headers.get("content-type")).toBe("image/png");
  });
  it("answers only its own host and origin, and JSON posts", async () => {
    // fetch drops a Host header it is given, so a raw request sends the rebinding case.
    const { request } = await import("node:http");
    const u = new URL(base);
    const status = await new Promise<number>((resolve, reject) => { const r = request({ host: "127.0.0.1", port: Number(u.port), path: "/", headers: { host: "evil.test" } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); }); r.on("error", reject); r.end(); });
    expect(status).toBe(421);
    expect((await post({ index: 0, answer: "present" }, { origin: "http://evil.test" })).status).toBe(403);
    expect((await fetch(base + "answer", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" })).status).toBe(415);
    expect((await post({ index: 0, answer: "sometimes" })).status).toBe(400);
    expect((await post({ index: 9, answer: "present" })).status).toBe(400);
  });
  it("saves the answer and the agreement onto the verdict, and the reply says nothing about it", async () => {
    const r1 = await post({ index: 0, answer: "absent", note: "header scrolls away" });
    const body = await r1.text();
    expect(r1.status).toBe(200);
    expect(body).not.toMatch(/agree|present|absent|answer"/);
    await post({ index: 1, answer: "17" });
    const v = JSON.parse(await readFile(join(adj, "example.test-2020-01.json"), "utf8"));
    expect(v.cells["pattern:sticky_header"].human).toEqual({ answer: "absent", agree: false, labeller: "tester", answeredAt: "2026-10-31T12:00:00.000Z" });
    expect(v.cells["icon-size:abc"].human).toMatchObject({ answer: 17, agree: true });
    const saved = JSON.parse(await readFile(join(adj, "spotcheck", "tester.json"), "utf8"));
    expect(saved.answers["example.test 2020-01 pattern:sticky_header"]).toEqual({ answer: "absent", note: "header scrolls away", answeredAt: "2026-10-31T12:00:00.000Z" });
    expect(await (await get("")).text()).toContain("2 of 2 cells answered");
  });
  it("applies an answer saved before its verdict existed once the verdict is there", async () => {
    const dir2 = join(out, "example.test", "snapshots", "2020-02");
    await mkdir(join(dir2, "styles"), { recursive: true });
    await writeFile(join(dir2, "page.html"), page("<p>later</p>"));
    await writeFile(join(dir2, "styles", "index.json"), "[]");
    const q = { seed: "s2", rubricVersion: 2, cells: [{ host: "example.test", month: "2020-02", id: "pattern:marquee", field: "pattern", question: "Does a row scroll sideways?", humanSample: true, reason: "disagreement" }] };
    const qFile = join(root, "queue2.json");
    await writeFile(qFile, JSON.stringify(q));
    const one = new AbortController();
    const url1 = await startSpotcheckServer({ out, adjudicationDir: adj, queueFile: qFile, labeller: "late", signal: one.signal });
    expect((await fetch(url1 + "answer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ index: 0, answer: "absent" }) })).status).toBe(200);
    expect(await (await fetch(url1)).text()).toMatch(/1 saved answer is not yet on a verdict/);
    const verdictFile = join(adj, "example.test-2020-02.json");
    await writeFile(verdictFile, JSON.stringify({ host: "example.test", month: "2020-02", snapshotHash: await snapshotHash(dir2), rubricVersion: 2, cells: { "pattern:marquee": { status: "decided", answer: "absent", judges: [] } } }));
    const index = await (await fetch(url1)).text();
    expect(index).not.toMatch(/not yet on a verdict/);
    expect(JSON.parse(await readFile(verdictFile, "utf8")).cells["pattern:marquee"].human).toMatchObject({ answer: "absent", agree: true, labeller: "late" });
    one.abort();
  });
  it("resumes from the answers file, and refuses another labeller's file", async () => {
    const again = new AbortController();
    const url = await startSpotcheckServer({ out, adjudicationDir: adj, labeller: "tester", signal: again.signal });
    expect(await (await fetch(url)).text()).toContain("2 of 2 cells answered");
    again.abort();
    const other = JSON.parse(await readFile(join(adj, "spotcheck", "tester.json"), "utf8"));
    await writeFile(join(adj, "spotcheck", "someone.json"), JSON.stringify({ ...other, labeller: "tester" }));
    await expect(startSpotcheckServer({ out, adjudicationDir: adj, labeller: "someone" })).rejects.toThrow(/another labeller/);
  });
});
