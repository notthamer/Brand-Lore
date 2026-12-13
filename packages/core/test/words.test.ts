import { afterAll, describe, expect, it } from "vitest";
import { WordReader, type SeenLine } from "../src/providers/brandlore/words.js";
import { leadCopy } from "../src/detect/copy.js";
import { seenCopy } from "../src/detect/voice.js";

const reader = new WordReader();
afterAll(() => reader.close());
const read = async (body: string, opts = {}) => seenCopy((await reader.read(`<!doctype html><style>body{margin:0;font:16px Arial}h1,h2,h3,p{margin:0 0 12px}h1{font-size:48px}h2{font-size:34px}</style>${body}`)).lines, opts);
const line = (text: string, size = 40, tag = "div", under = ""): SeenLine => ({ text, size, tag, under });

describe("the headline a visitor reads (real Chromium)", () => {
  it("passes over a heading that is hidden, covered off by its box or below the first screen", async () => {
    const hero = '<p style="font-size:44px">Bread worth waking for</p><p>Baked before sunrise and at your door by seven.</p>';
    expect(await read(`<h1 style="display:none">Choose your currency</h1>${hero}`)).toEqual({ headline: "Bread worth waking for", subhead: "Baked before sunrise and at your door by seven." });
    expect((await read(`<div style="height:0;overflow:hidden"><h2>Hello there dear baker</h2></div>${hero}`)).headline).toBe("Bread worth waking for");
    expect((await read(`${hero}<div style="height:1200px"></div><h1>One more oven</h1>`)).headline).toBe("Bread worth waking for");
    // peeking over the bottom edge is not on the first screen
    expect((await read(`<div style="height:860px">${hero}</div><h2 style="font-size:90px">The oven is here</h2>`)).headline).toBe("Bread worth waking for");
  }, 30_000);
  it("reads a main heading that has not faded or rolled in yet, or that shows a picture of its words", async () => {
    expect((await read('<h1 style="opacity:0">The simple way to bake</h1><h2>Ovens for every home</h2>')).headline).toBe("The simple way to bake");
    expect((await read('<h1 style="overflow:hidden;height:52px"><span style="display:inline-block;transform:translateY(60px)">The simple way to bake</span></h1>')).headline).toBe("The simple way to bake");
    expect((await read('<h1 style="text-indent:-9999px;width:500px;height:200px">The simple way to bake</h1>')).headline).toBe("The simple way to bake");
  }, 30_000);
  it("puts a headline in pieces back together", async () => {
    expect((await read("<h1>Fresh bread,</h1><h1>every single day</h1>")).headline).toBe("Fresh bread, every single day");
    expect((await read('<h1 style="position:absolute;width:1px;height:1px;overflow:hidden">Learns how you bake, then bakes.</h1><p style="font-size:60px">Learns how you bake,</p><div style="height:300px"></div><p style="font-size:60px;text-align:right">then bakes.</p>')).headline).toBe("Learns how you bake, then bakes.");
    expect((await read('<h1 style="display:flex"><span>B</span><span style="margin-left:8px">a</span><span style="margin-left:8px">k</span><span style="margin-left:8px">e</span><span style="margin-left:26px">b</span><span>read</span></h1>')).headline).toBe("Bake bread");
  }, 30_000);
});

describe("seenCopy", () => {
  it("never takes the brand's own name or address, and says nothing rather than guess", () => {
    expect(seenCopy([line("Acme", 60, "h1"), line("Read our latest news", 18)], { brand: "Acme" })).toEqual({ headline: "", subhead: "" });
    expect(seenCopy([line("www.acme.com", 60, "h1")], { host: "acme.com" }).headline).toBe("");
    expect(seenCopy([line("Live There", 60, "h2")]).headline).toBe("Live There");
    expect(seenCopy([line("News", 60, "h2")]).headline).toBe("");
  });
  it("takes the whole heading over its first line, and drops a label or a cut-off line under it", () => {
    expect(seenCopy([line("Bake better", 48, "h1"), line("Bake better bread with friends", 48, "h1")]).headline).toBe("Bake better bread with friends");
    expect(seenCopy([line("Bake better", 48, "h1", "Get started")]).subhead).toBe("");
    expect(seenCopy([line("Bake better", 48, "h1", "Trusted by the bakers of")]).subhead).toBe("");
  });
});

describe("leadCopy", () => {
  it("uses the page's HTML only when the words could not be read", () => {
    const html = "<h1>Hidden heading of the page</h1>";
    expect(leadCopy(html, undefined, {}).headline).toBe("Hidden heading of the page");
    expect(leadCopy(html, [], {}).headline).toBe("");
  });
});
