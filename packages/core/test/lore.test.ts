import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFacts, faceName, headlineRuns, isDesignCredit, kitText, monthWords, type HistoryInput } from "../src/lore/facts.js";
import { checkSentence, claimsOf } from "../src/lore/validate.js";
import { keepChecked, writeLore, type LoreDraftT } from "../src/lore/run.js";

const history: HistoryInput & { months: { month: string }[] } = {
  host: "example.com",
  brand: { brandName: "Example", reading: { startMonth: "2012-04", startReason: "The payments brand first appears in 2012.", previousOwner: { until: "2008-09" } } },
  eras: [
    { number: 1, start: "2012-04", end: "2016-07", titleDraft: { text: "Payments for developers", month: "2012-04" }, reading: { voice: { one_line: "Speaks to developers.", audience: "developers", category_phrase: "payments" } } },
    { number: 2, start: "2016-10", end: null, titleDraft: { text: "Financial infrastructure for the internet", month: "2020-07" }, reading: { voice: { audience: "businesses" }, voiceDrift: { audienceChanged: true } } },
  ],
  boundaries: [{ number: 1, firstMonth: "2016-10", eraStart: "2016-10", changeType: "rebrand", chips: [{ component: "primary", before: "#008CDD", after: "#6772E5" }],
    reading: { verdict: { verdict: "rebranded", changes: ["Typeface switched from Whitney to Camphor"], note: "A new overall look." } } }],
  events: [{ id: "e1", class: "founding", claim: "Example was started in 2010 by Patrick and John Collison.", date: { from: "2010-01-01", precision: "year" }, sources: [{ publisher: "Sohn Conference" }] },
    { id: "e3", class: "design_lead", claim: "Jane Doe became Head of Design.", date: { from: "2016-03-01", precision: "month" }, sources: [{ publisher: "LinkedIn" }] },
    { id: "e2", class: "funding", claim: "Example raised $95 billion valuation round.", date: { from: "2016-11-25", precision: "day" }, sources: [{ publisher: "TechCrunch" }] }],
  months: [{ month: "2012-04" }, { month: "2026-10" }],
};
const copy = { months: [{ month: "2012-04", headline: "Payments for developers" }, { month: "2012-07", headline: "Payments  for developers" }, { month: "2016-10", headline: "The new standard" }] };

describe("the fact pack", () => {
  const pack = buildFacts(history, copy, "2026-10"), byId = new Map(pack.facts.map((f) => [f.id, f]));
  it("words months and years", () => { expect(monthWords("2016-10")).toBe("October 2016"); expect(monthWords("2010")).toBe("2010"); });
  it("states the brand, each era, each change, each headline run and each event, with ids", () => {
    expect(pack.facts.map((f) => f.id)).toEqual(["B", "E1", "E2", "C2", "H1", "H2", "V1", "V2", "V3"]);
    expect(byId.get("B")!.text).toBe("The brand is Example, at example.com.");
    expect(pack.facts.map((f) => f.text).join(" ")).not.toMatch(/another owner|radio business|previous/i);
    expect(byId.get("E2")!.text).toContain("October 2016 to now (121 months)");
    expect(byId.get("E2")!.text).toContain("its audience changed");
    expect(byId.get("C2")!.text).toContain("Typeface switched from Whitney to Camphor");
    expect(byId.get("C2")!.text).toContain("#008CDD → #6772E5");
    expect(byId.get("V1")!.text).toMatch(/^2010: Example was started in 2010 by Patrick and John Collison \[source: Sohn Conference\]\.$/);
  });
  it("a change is numbered by the era it opens", () => { expect(pack.boundaries).toEqual([{ n: 2, month: "2016-10" }]); });
  it("headlines lose invisible spacers, so a run is not split by one", () => {
    expect(headlineRuns({ months: [{ month: "2026-06", headline: "Decoding\u200d domains" }, { month: "2026-11", headline: "Decoding domains" }] })).toEqual([{ text: "Decoding domains", from: "2026-06", to: "2026-11" }]);
  });
  it("headline runs join repeated headlines, whitespace aside", () => {
    expect(headlineRuns(copy)).toEqual([{ text: "Payments for developers", from: "2012-04", to: "2012-07" }, { text: "The new standard", from: "2016-10", to: "2016-10" }]);
  });
});

describe("the design kit", () => {
  const kit = { month: "2022-04", colors: { primary: "#635BFF", cta: "#0A2540", text: "#0A2540", surface: "#FFFFFF", palette: [{ hex: "#0A2540", share: 0.541 }, { hex: "#FFFFFF", share: 0.167 }] },
    type: { heading: { family: "sohne-var" }, typography: { faces: [{ family: "sohne-var", classification: "sans-grotesk", foundry: "Klim", roles: ["heading", "body"], weights: [300, 700], variable: true }, { family: "monospace", classification: "mono", foundry: "system", roles: ["mono"] }],
      scale: { heroPx: 94, bodyPx: 14 }, rhythm: { bodyLineHeight: 1.43, headingTrackingEm: -0.04 } } },
    shape: { radius: "full", radiusPx: 16.5 }, elevation: { shadowDepth: 3 }, motion: { durations: { medianMs: 200, tempo: "moderate" }, easing: { family: "ease-out" }, hover: { dominant: "fade" } },
    icons: { families: [{ style: "outline", strokeWidth: 1.5, format: "svg-inline" }] }, style: { primary: "Gradient / Aurora", keywords: ["gradient-rich", "polished"], textures: ["gradient"] } };
  it("names faces as a reader would", () => { expect(faceName("sohne-var")).toBe("Sohne"); expect(faceName("WhitneySSm A")).toBe("Whitney"); expect(faceName("Camphor")).toBe("Camphor"); });
  it("says the era's type, sizes, colours with contrast, palette, corners, depth, motion, icons and style", () => {
    const t = kitText(4, kit);
    for (const bit of ["Era 4's kit, measured on its April 2022 homepage", "display type Sohne by Klim (sans grotesk, weights 300 to 700, variable)", "the page's largest heading 94 px with -0.04 em tracking, body 14 px at 1.43 line height",
      "primary colour #635BFF, button #0A2540, text #0A2540 on #FFFFFF", "text contrast 15.5:1", "flat colours besides any photo or picture: #0A2540, #FFFFFF", "corners full (17 px)", "shadow depth 3 of 4", "motion moderate 200 ms ease-out, hover fade", "icons outline 1.5 px stroke (svg-inline)", "style Gradient / Aurora (gradient-rich, polished), textures gradient"])
      expect(t).toContain(bit);
    expect(t).not.toMatch(/monospace/);
  });
  it("goes into the pack as K<n>, after its era", () => {
    const pack = buildFacts(history, copy, "2026-10", new Map([[2, kit]]));
    expect(pack.facts.map((f) => f.id).slice(0, 5)).toEqual(["B", "E1", "E2", "K2", "C2"]);
  });
  it("marks design credits: a design lead, a studio, a foundry, identity press", () => {
    expect(isDesignCredit({ class: "design_lead", claim: "Jane became Head of Design." })).toBe(true);
    expect(isDesignCredit({ class: "other", claim: "Figma Sans has been designed by Swiss American foundry Grilli Type." })).toBe(true);
    expect(isDesignCredit({ class: "other", claim: "New identity for Figma done in-house." })).toBe(true);
    expect(isDesignCredit({ class: "funding", claim: "Example raised $95 billion." })).toBe(false);
  });
});

describe("what the record could not read", () => {
  const face = (family: string, share: number) => ({ family, roles: ["heading", "body"], weights: [400, 700], share });
  it("names the face the headline is set in, not the most used face with a heading role", () => {
    const t = kitText(1, { month: "2024-12", type: { heading: { family: "Headline Serif" }, typography: { faces: [face("Common Sans", 0.6), face("Headline Serif", 0.1)] } } } as never);
    expect(t).toContain("display type Headline Serif"); expect(t).toContain("body type Common Sans");
  });
  it("names a face by its file when its CSS name is only the foundry, and says one design once", () => {
    const f = (family: string, file: string, share: number) => ({ ...face(family, share), source: "self-hosted", file });
    const t = kitText(1, { month: "2024-12", type: { heading: { family: "TWK 400" }, typography: { faces: [f("TWK 400", "https://a.co/1_TWKRoundel-400.ttf", 0.6), f("Roundel 400", "https://a.co/2_RoundelACME-400.ttf", 0.4)] } } } as never);
    expect(t).toContain("display type Roundel"); expect(t).not.toContain("body type");
  });
  it("never takes a system fallback for the display face, nor a tab title for a headline, nor the body size for a heading's", () => {
    const k = kitText(1, { month: "2023-04", type: { heading: { family: "Times" }, typography: { scale: { heroPx: 36, bodyPx: 36 }, faces: [{ ...face("Brand Sans", 0.8), source: "self-hosted" }, { ...face("Times", 0.2), source: "system" }] } } } as never);
    expect(k).toContain("display type Brand Sans"); expect(k).not.toContain("36 px heading"); expect(k).not.toContain("largest heading");
    const h = { host: "acme.test", brand: { brandName: "Acme" }, eras: [{ number: 1, start: "2018-10", end: null, titleDraft: { text: "Acme | Bread", month: "2018-10", rule: "title_tag" } }], boundaries: [] } as unknown as HistoryInput;
    expect(buildFacts(h, null).facts.find((f) => f.id === "E1")!.text).toContain("browser-tab title");
  });
  it("states no colours when no palette was measured", () => {
    const k = (palette: { hex: string; share: number }[]) => kitText(1, { month: "2024-12", colors: { primary: "#000000", text: "#000000", surface: "#FFFFFF", palette }, type: { heading: { family: "unknown" } } } as never);
    expect(k([])).not.toMatch(/#000000|contrast|unknown/i); expect(k([{ hex: "#000000", share: 1 }])).toContain("text contrast 21.0:1");
  });
  it("keeps the words from before the first era out of the story", () => {
    const h = { host: "acme.test", brand: { brandName: "Acme" }, eras: [{ number: 1, start: "2016-01", end: null }], boundaries: [] } as unknown as HistoryInput;
    const t = buildFacts(h, { months: [{ month: "2014-01", headline: "Buy this domain" }, { month: "2016-01", headline: "Introducing Acme" }] }).facts.map((f) => f.text).join(" ");
    expect(t).toContain("Introducing Acme"); expect(t).not.toContain("Buy this domain");
  });
  it("tells a heading's size only when a first screen could hold it", () => {
    const k = (heroPx: number) => kitText(1, { month: "2024-12", type: { typography: { scale: { heroPx, bodyPx: 16 } } } } as never);
    expect(k(64)).toContain("largest heading 64 px"); expect(k(240)).not.toContain("240"); expect(k(14)).not.toContain("14 px");
  });
  it("never gives a fully round corner a size", () => {
    const k = (radiusPx: number) => kitText(1, { month: "2024-12", shape: { radius: "full", radiusPx } } as never);
    expect(k(9999)).toContain("corners full"); expect(k(9999)).not.toContain("9999"); expect(k(17)).toContain("corners full (17 px)");
  });
  it("joins a headline caught mid-typing to the one beside it", () => {
    const run = (...h: string[]) => headlineRuns({ months: h.map((headline, i) => ({ month: `2024-0${i + 1}`, headline })) }).map((r) => r.text);
    expect(run("Where bakers work together", "W bakers work together", "Where bakers work together")).toEqual(["Where bakers work together"]);
    expect(run("Time is bread.", "Time is bread. Bake both.")).toEqual(["Time is bread. Bake both."]);
    expect(run("We bake good bread", "They bake good bread")).toHaveLength(2);
  });
  it("gives the writer no voice when the read abstained", () => {
    const h = (abstained: boolean) => ({ host: "acme.test", brand: { brandName: "Acme" }, eras: [{ number: 1, start: "2024-12", end: null, reading: { abstained, voice: { one_line: "The page supplies no headline." } } }], boundaries: [] }) as unknown as HistoryInput;
    const era = (a: boolean) => buildFacts(h(a), null).facts.find((f) => f.id === "E1")!.text;
    expect(era(false)).toContain("no headline"); expect(era(true)).not.toContain("no headline");
  });
});

describe("the fact check", () => {
  const pack = buildFacts(history, copy, "2026-10"), facts = new Map(pack.facts.map((f) => [f.id, f]));
  it("finds the claims in a sentence: dates, numbers, quotes, colours and names, not the grammar", () => {
    const c = claimsOf(`In October 2016, Patrick's company moved from #008CDD to a deeper indigo and wrote "The new standard" for 3 audiences.`);
    expect(c).toEqual(expect.arrayContaining([{ kind: "month", value: "October 2016" }, { kind: "quote", value: "The new standard" }, { kind: "hex", value: "#008CDD" }, { kind: "year", value: "2016" }, { kind: "number", value: "3" }, { kind: "name", value: "Patrick" }]));
    expect(c.find((x) => x.value === "In")).toBeUndefined();
  });
  it("passes a sentence whose claims are all in its cited facts", () => {
    expect(checkSentence({ text: "Brothers Patrick and John Collison started Example in 2010.", cites: ["V1"] }, facts, "Example")).toEqual([]);
    expect(checkSentence({ text: "In October 2016 the look changed: Whitney gave way to Camphor.", cites: ["C2"] }, facts, "Example")).toEqual([]);
  });
  it("fails an invented name, a wrong year, an uncited fact and a misquote", () => {
    expect(checkSentence({ text: "Then Jony Ive redesigned the site.", cites: ["C2"] }, facts, "Example").join()).toMatch(/Jony/);
    expect(checkSentence({ text: "Patrick Collison started Example in 2011.", cites: ["V1"] }, facts, "Example").join()).toMatch(/2011/);
    expect(checkSentence({ text: "It raised $95 billion.", cites: ["V1"] }, facts, "Example").join()).toMatch(/95/);
    expect(checkSentence({ text: "It raised $95 billion.", cites: ["V3"] }, facts, "Example")).toEqual([]);
    expect(checkSentence({ text: `Its headline read "Money for coders".`, cites: ["H1"] }, facts, "Example").join()).toMatch(/quote/);
    expect(checkSentence({ text: "A sentence with no source.", cites: [] }, facts, "Example").join()).toMatch(/cites no fact/);
    expect(checkSentence({ text: "Something.", cites: ["V9"] }, facts, "Example").join()).toMatch(/unknown fact/);
  });
});

const draft: LoreDraftT = {
  logline: { text: "Example went from developers to the whole internet.", cites: ["E1"] },
  overview: [{ text: "Brothers Patrick and John Collison started Example in 2010.", cites: ["V1"] }, { text: "Then Jony Ive arrived.", cites: ["V1"] }],
  eras: [
    { n: 1, title: "Payments for developers", hook: { text: "It began with developers.", cites: ["E1"] }, story: [{ text: "It spoke to developers.", cites: ["E1"] }], steal: { text: "Say who it is for.", cites: ["E1"] }, credit: null },
    { n: 2, title: "The Collison years", hook: { text: "In October 2016 the look changed.", cites: ["C2"] }, story: [{ text: "Whitney gave way to Camphor.", cites: ["C2"] }, { text: "It was 2015.", cites: ["C2"] }],
      steal: { text: "Change the type and the colour together.", cites: ["V1"] }, credit: { text: "Brothers Patrick and John Collison made it.", cites: ["V1"] } },
  ],
  boundaries: [{ n: 2, why: { text: "Around the time it raised $95 billion.", cites: ["V3"] } }],
};
const designWhy: LoreDraftT = { ...draft, boundaries: [{ n: 2, why: { text: "It came months after Jane Doe became Head of Design.", cites: ["V2"] } }] };

describe("keeping what holds", () => {
  const pack = buildFacts(history, copy, "2026-10");
  it("drops failing sentences and titles, keeps the rest", () => {
    const k = keepChecked(draft, pack);
    expect(k.overview.map((s) => s.text)).toEqual(["Brothers Patrick and John Collison started Example in 2010."]);
    expect(k.eras[0].title).toBe("Payments for developers");
    expect(k.eras[1].title).toBeNull();
    expect(k.eras[1].story.map((s) => s.text)).toEqual(["Whitney gave way to Camphor."]);
    expect(k.boundaries[0].why).toBeNull(); // a funding round is context, never the why
    expect(k.dropped.find((d) => d.where === "why 2")!.problems.join()).toMatch(/design, naming/);
    expect(k.logline?.text).toBe("Example went from developers to the whole internet.");
    expect(k.eras[0].steal?.text).toBe("Say who it is for.");
    expect(k.eras[1].steal).toBeNull(); // a lesson resting on a founding story, not on era 2's own facts
    expect(k.eras[1].credit).toBeNull(); // the founders are not a design credit
    expect(k.dropped.map((d) => d.where).sort()).toEqual(["era 2 credit", "era 2 steal", "era 2 story 2", "era 2 title", "overview 2", "why 2"]);
  });
  it("reads a title-case word as a name only when the facts use it as one", () => {
    const titled = (title: string): LoreDraftT => ({ ...draft, eras: draft.eras.map((e) => (e.n === 1 ? { ...e, title } : e)) });
    expect(keepChecked(titled("White Pages, Bold Buttons"), pack).eras[0].title).toBe("White Pages, Bold Buttons");
    expect(keepChecked(titled("The Collison Years"), pack).eras[0].title).toBeNull(); // a name from the facts, but not era 1's
    expect(keepChecked(titled("Payments in 2019"), pack).eras[0].title).toBeNull(); // a year not in era 1's facts
  });
  it("keeps a why that cites a design lead from the year before the change, and a credit from a design-credit fact", () => {
    expect(keepChecked(designWhy, pack).boundaries[0].why?.text).toBe("It came months after Jane Doe became Head of Design.");
    const credited: LoreDraftT = { ...draft, eras: draft.eras.map((e) => (e.n === 2 ? { ...e, credit: { text: "Jane Doe led the design.", cites: ["V2"] } } : e)) };
    expect(keepChecked(credited, pack).eras[1].credit?.text).toBe("Jane Doe led the design.");
    // a design credit dated years after the era began is someone who came later
    const late = { ...history, events: [...history.events!, { id: "e9", class: "design_lead", claim: "Max Late became Head of Design.", date: { from: "2024-05-01", precision: "month" } }] };
    const latePack = buildFacts(late, copy, "2026-10"), lateId = latePack.facts.find((f) => f.text.includes("Max Late"))!.id;
    const lateDraft: LoreDraftT = { ...draft, eras: draft.eras.map((e) => (e.n === 2 ? { ...e, credit: { text: "Max Late led the design.", cites: [lateId] } } : e)) };
    expect(keepChecked(lateDraft, latePack).eras[1].credit).toBeNull();
  });
});

describe("writeLore", () => {
  it("asks once more with the problems, keeps what holds, caches by its inputs and records the spend", async () => {
    const out = await mkdtemp(join(tmpdir(), "lore-")), root = join(out, "example.com");
    await mkdir(join(root, "brand-history"), { recursive: true });
    await writeFile(join(root, "brand-history.json"), JSON.stringify(history)); await writeFile(join(root, "brand-history", "copy.json"), JSON.stringify(copy));
    const bodies: { messages: { content: string }[] }[] = [];
    const client = { messages: { parse: async (b: unknown) => { bodies.push(b as never); return { usage: { input_tokens: 4000, output_tokens: 2000 }, parsed_output: draft }; } } };
    const r = await writeLore({ url: "https://example.com", out, client });
    expect(bodies).toHaveLength(2);
    expect(bodies[1].messages.at(-1)!.content).toMatch(/Jony/);
    expect(r.lore.calls).toBe(2); expect(r.lore.usd).toBeCloseTo(2 * (4000 * 2 + 2000 * 10) / 1e6, 5);
    expect(r.lore.dropped).toHaveLength(6);
    const again = await writeLore({ url: "https://example.com", out, client });
    expect(again.cached).toBe(true); expect(bodies).toHaveLength(2);
    expect(JSON.parse(await readFile(join(root, "ledger.json"), "utf8")).providers.lore.usd).toBeCloseTo(0.056, 3);
  });
});
