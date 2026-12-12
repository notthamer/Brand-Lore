import { readFileSync } from "node:fs";
import { converter, formatHex } from "culori";
import { describe, expect, it } from "vitest";
import { detectEras, smoothPrimaries, THRESHOLDS, type MonthBrand } from "../src/detect/eras.js";
import { pairScore, topChanges, WEIGHTS, type Component } from "../src/detect/score.js";
import { chroma, deltaE, fontKey, type BrandSystem } from "../src/extract/schema.js";
import type { Typography } from "../src/extract/typography.js";
import { BROKEN_REASONS_FOR_TEST } from "./helpers/reasons.js";
import { chipsForPair, comparePair, displayValue, keptForPair } from "../src/lib/compare.js";
import { formatDay, formatMonth, GAP_LINES, gapLine } from "../src/lib/copy.js";
import { decodeEntities } from "../src/util/entities.js";
import { foldSeries, headlineKey, titleKey } from "../src/history/copy.js";
import { titleDrafts } from "../src/history/chapters.js";
import { boundaryRecord, type DetectEra } from "../src/history/eras.js";
import { calendar, faceChainKey, faceRecord, fileChainKey, monthRecord, roleSourceOf, rolesBeforeStylePass, stylesheetDrift, type MonthInput } from "../src/history/months.js";
import { brandBlock, prologueEntries } from "../src/history/prologue.js";
import { eraShades, hueDistance, hueGuardRefuses, SURVIVAL, survivalTracks } from "../src/history/survival.js";
import { assembleHistory, parseMinorNote, samplingGrid, transientKinds } from "../src/history/assemble.js";
import { runGuards, type GuardContext } from "../src/history/guards.js";
import { BrandHistoryV0, MODEL_NOT_RECORDED, type CaptureStateT, type CopyRowT, type MonthRecordT } from "../src/history/schema.js";
import { schemaFileText } from "../src/history/schema-file.js";
import { brand, GAP_MONTH, MODEL, NEW, OLD, okMeta, syntheticInputs, ts } from "./helpers/history-synthetic.js";

const guardCtx = (i: ReturnType<typeof syntheticInputs>): GuardContext => ({
  eras: i.eras, identity: i.identity,
  extractionModels: new Map(i.months.map((m) => [m.month, m.extraction?.model])),
  series: new Map(smoothPrimaries([...i.series].sort((a, b) => a.month.localeCompare(b.month))).map((m) => [m.month, m])),
  logoSources: new Map(),
  confirm: i.confirm,
});
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe("headline keys and the suffix fold", () => {
  it("folds a headline that grew a suffix when the prefix has at least 3 words", () => {
    expect(foldSeries(["build tools for small teams", "build tools for small teams and everyone else"])).toEqual(["build tools for small teams", "build tools for small teams"]);
    expect(foldSeries(["make it simple", "make it simple again"])).toEqual(["make it simple", "make it simple"]);
  });
  it("does not fold when only 2 words are shared", () => {
    expect(foldSeries(["hello world", "hello world again"])).toEqual(["hello world", "hello world again"]);
  });
  it("does not fold inside a word", () => {
    expect(foldSeries(["ship the work", "ship the workflow"])).toEqual(["ship the work", "ship the workflow"]);
  });
  it("collapses a doubled heading, with or without a space", () => {
    expect(headlineKey("Plan the next thing Plan the next thing")).toBe("plan the next thing");
    expect(headlineKey("Hello thereHello there")).toBe("hello there");
    expect(headlineKey("  Plan   the NEXT thing!  ")).toBe("plan the next thing");
  });
  it("drops title segments that only name the brand or host", () => {
    expect(titleKey("Tools for teams | Acme", { brand: "Acme", host: "acme.test" })).toBe("tools for teams");
    expect(titleKey("acme.test – Tools for teams", { brand: "Acme", host: "acme.test" })).toBe("tools for teams");
  });
});

describe("entities", () => {
  it("decodes named and numeric references, and keeps a bare < as text", () => {
    expect(decodeEntities("Bed &amp; Breakfast &#8211; a &lt;b&gt; tag")).toBe("Bed & Breakfast – a <b> tag");
    expect(decodeEntities("a < b & c")).toBe("a < b & c");
  });
  it("decodes prologue titles and the start reason", () => {
    const i = syntheticInputs();
    const p = prologueEntries(i.identity, i.history!.captures);
    expect(p).toEqual([{ month: "2017-03", quote: "Old Parts & Spares", archiveUrl: "https://web.archive.org/web/20170310000000/http://example.test/" }]);
    const b = brandBlock({ host: "example.test", identity: i.identity, history: i.history!.captures, window: { from: "2020-01", to: "2022-10", defaulted: null, truncatedFrom: null } });
    expect(b.reading?.startReason).toContain("& stays");
  });
});

describe("founded year", () => {
  it("is null when the only source is the model's recall, and guard 7 rejects it", () => {
    const i = syntheticInputs();
    const h = assembleHistory(i).history;
    expect(i.identity?.foundedYear).toBe(2015);
    expect(h.brand.foundedYear).toBeNull();
    const forged = clone(h); forged.brand.foundedYear = 2015;
    expect(runGuards(forged, guardCtx(i)).some((f) => f.startsWith("guard 7"))).toBe(true);
  });
  it("shows a year from a verified source", () => {
    const i = syntheticInputs({ identity: { foundedSource: "verified_registry" as never } });
    expect(assembleHistory(i).history.brand.foundedYear).toBe(2015);
  });
});

describe("role source from extraction evidence", () => {
  const ev = { primary: "token: most used chromatic colour, declared as a custom property", accent: "chromatic: largest flat area", text: "chromatic: ink", text_llm: "swapped #000000 -> #1C2B4F: the text renders dark blue", surface_llm_stale: "role check judged #FFFFFF, not #F7F7F7; rerun with --restyle" };
  it("marks style-pass swaps, declared tokens and rules", () => {
    expect(roleSourceOf(ev, "primary")).toBe("token");
    expect(roleSourceOf(ev, "accent")).toBe("rule");
    expect(roleSourceOf(ev, "text")).toBe("style_pass");
    expect(roleSourceOf(ev, "surface")).toBe("rule");
    expect(roleSourceOf({ cta_token: "--button-bg" }, "cta")).toBe("token");
    expect(roleSourceOf({ primary: "neutral-rescue-token: replaced by a declared token" }, "primary")).toBe("token");
  });
  it("recovers the value before the style pass", () => {
    expect(rolesBeforeStylePass(ev)).toEqual({ text: "#000000" });
  });
});

describe("faces", () => {
  it("marks hashed build names unresolved", () => {
    const b = brand({ heading: "__someSansFont_a1b2c3" });
    const f = faceRecord(b, "heading");
    expect(f.resolved).toBe(false);
    expect(f.displayName).toBe("someSansFont");
    expect(faceRecord(brand({ heading: "Alpha Grotesk" }), "heading").resolved).toBe(true);
    expect(faceRecord(brand({ heading: "Alpha_d4e5f6" }), "heading").resolved).toBe(false);
  });
});

describe("archive honesty", () => {
  it("measures stylesheet drift from the cs_ timestamps", () => {
    const d = stylesheetDrift([{ url: "https://web.archive.org/web/20200101000000cs_/https://x.test/a.css" }, { url: "https://web.archive.org/web/20200801000000cs_/https://x.test/b.css" }, { url: "inline" }], "20200115000000");
    expect(d).toEqual({ maxDays: 199, stylesheets: 2 });
  });
});

describe("months, eras and gaps", () => {
  const i = syntheticInputs();
  const h = assembleHistory(i).history;
  it("keeps a gap month in months[] with its reason, in no era and out of every representative", () => {
    const gap = h.months.find((m) => m.month === GAP_MONTH)!;
    expect(gap).toMatchObject({ capture: "gap", gapReason: "blank_page", inEra: null, inBand: null, inRepresentative: false, tokens: "none", retryable: false });
    for (const e of h.eras) expect(e.months).not.toContain(GAP_MONTH);
    expect(h.eras[0].monthsUsed.gaps).toBe(1);
  });
  it("counts renders + gaps + unsampled as the calendar months of each era", () => {
    for (const e of h.eras) {
      const span = h.months.filter((m) => m.month >= e.start && m.month <= e.end).length;
      expect(e.monthsUsed.renders + e.monthsUsed.gaps + e.monthsUsed.unsampled).toBe(span);
      expect(e.monthsUsed.measured + e.monthsUsed.reused + e.monthsUsed.imageOnly + e.monthsUsed.suspect).toBe(e.monthsUsed.renders);
    }
    expect(h.eras[0].monthsUsed).toMatchObject({ renders: 4, measured: 3, reused: 1, gaps: 1, unsampled: 8, calendar: 13 });
  });
  it("puts the slots between the last old month and the first new one in the break's band", () => {
    const band = h.months.filter((m) => m.inBand === "b:2021-04").map((m) => m.month);
    expect(band).toEqual(["2021-02", "2021-03"]);
    expect(h.boundaries[0].band.months).toEqual(band);
    expect(h.boundaries[0]).toMatchObject({ tsPrev: "20210115120000", tsFirst: "20210415120000", days: 90 });
  });
  it("passes every guard, parses against the schema, and is stable across reruns", () => {
    expect(runGuards(h, guardCtx(i))).toEqual([]);
    expect(BrandHistoryV0.safeParse(h).success).toBe(true);
    expect(JSON.stringify(assembleHistory(syntheticInputs()).history)).toBe(JSON.stringify(h));
  });
  it("rejects a gap month counted toward a representative (guard 1) and a broken month sum (guard 4)", () => {
    const a = clone(h); a.eras[0].months.push(GAP_MONTH);
    expect(runGuards(a, guardCtx(i)).some((f) => f.startsWith("guard 1"))).toBe(true);
    const b = clone(h); b.eras[0].monthsUsed.unsampled += 1;
    expect(runGuards(b, guardCtx(i)).some((f) => f.startsWith("guard 4"))).toBe(true);
  });
  it("rejects a model-written field outside a reading (guard 8) and predicted content outside next (guard 9)", () => {
    const a = clone(h) as unknown as { boundaries: Record<string, unknown>[] }; a.boundaries[0].verdict = { verdict: "rebranded" };
    expect(runGuards(a as never, guardCtx(i)).some((f) => f.startsWith("guard 8"))).toBe(true);
    const b = clone(h) as unknown as { eras: Record<string, unknown>[] }; b.eras[0].predicted = true;
    expect(runGuards(b as never, guardCtx(i)).some((f) => f.startsWith("guard 9"))).toBe(true);
  });
  it("draws the verdict and the voice under their recorded models, and the brand start under identity's", () => {
    expect(h.boundaries[0].reading?.model).toBe("claude-test-model");
    expect(h.eras[1].reading?.model).toBe("claude-test-model");
    expect(h.brand.reading?.model).toBe("claude-identity-model");
    expect(h.boundaries[0].seenKind).toBe("rebrand");
    expect(h.next).toEqual({ status: "not_run" });
    expect(h.boundaries[0].why).toEqual({ status: "not_run" });
  });
  it("measures cadence break to break against the latest readable month", () => {
    expect(h.cadence).toMatchObject({ breaks: ["2021-04"], intervals: [], n: 0, now: "2022-10", monthsSinceLastBreak: 18 });
  });
});

describe("chips", () => {
  it("never shows a chip whose two sides read the same", () => {
    // The radius bucket moved while the pixel value did not: the score sees a shape change, the label does not.
    const a: BrandSystem = { ...brand(), shape: { radius: "small", radiusPx: 4 } };
    const b: BrandSystem = { ...brand({ primary: "#1D4ED8" }), shape: { radius: "medium", radiusPx: 4 } };
    const s = pairScore(a, b);
    expect(topChanges(a, b, s).some((c) => c.before === c.after)).toBe(true);
    const chips = chipsForPair(a, b, s);
    expect(chips.length).toBeGreaterThan(0);
    for (const c of chips) expect(c.before).not.toBe(c.after);
    expect(chips.find((c) => c.component === "primary")?.deltaE).toBeGreaterThan(0);
  });
  it("reads chips from the base month when the month before the break was a blip", () => {
    const series: MonthBrand[] = [
      { month: "2020-01", brand: brand() }, { month: "2020-04", brand: brand() },
      { month: "2020-07", brand: brand({ primary: "#15803D" }) },
      { month: "2020-10", brand: brand({ primary: "#15803D", heading: "Beta Serif", surface: "#0A0A0A", text: "#F5F5F5" }) },
      { month: "2021-01", brand: brand({ primary: "#15803D", heading: "Beta Serif", surface: "#0A0A0A", text: "#F5F5F5" }) },
    ];
    const era = detectEras(series, undefined, undefined, { noBase: new Set(["2020-07"]) }).eras.find((e) => e.start === "2020-10")!;
    const base = series.find((m) => m.month === era.baseMonth)!, first = series.find((m) => m.month === "2020-10")!;
    const chips = chipsForPair(base.brand, first.brand, { total: era.openingScore, components: era.openingComponents! });
    expect(era.baseMonth).toBe("2020-04");
    expect(chips.find((c) => c.component === "primary")).toMatchObject({ before: "#C2410C", after: "#15803D" });
  });
  it("keeps colour roles within the cluster radius and an unchanged type", () => {
    const a: MonthBrand = { month: "2020-01", brand: brand() }, b: MonthBrand = { month: "2020-04", brand: brand({ primary: "#1D4ED8" }) };
    const kept = keptForPair(a, b, pairScore(a.brand, b.brand)).map((k) => k.component);
    expect(kept).toEqual(expect.arrayContaining(["surface", "text", "type", "shape"]));
    expect(kept).not.toContain("primary");
    expect(kept).not.toContain("logo");
  });
});

describe("survival", () => {
  const toHex = (l: number, c: number, h: number) => formatHex(converter("rgb")({ mode: "oklch", l, c, h }))!.toUpperCase();
  const eraOf = (start: string, colour: string, surface = "#FFFFFF") => ({ start, months: [start], brand: brand({ primary: colour, accent: colour, cta: colour, surface }) });
  const run = (eras: { start: string; months: string[]; brand: BrandSystem }[]) => survivalTracks(eras, new Map(eras.map((e) => [e.start, e.brand])));

  it("breaks a hue walk of small steps once it drifts past the hue guard", () => {
    const hues = [250, 257, 264, 271, 278];
    const eras = hues.map((h, i) => eraOf(`202${i}-01`, toHex(0.55, 0.15, h)));
    const tracks = run(eras).filter((t) => t.pool === "brand");
    // Every step is a small ΔE, but 271° is 21° from the chain's first shade.
    expect(hueDistance(eras[0].brand.colors.primary, eras[3].brand.colors.primary)!).toBeGreaterThan(15);
    const first = tracks.find((t) => t.since === "2020-01")!;
    expect(first.eras.n).toBe(3);
    expect(first.provisional).toBe(true);
    expect(tracks.some((t) => t.since === "2023-01")).toBe(true);
  });

  it("calls a colour in N-1 of N eras that reaches today an heirloom while the strict DNA lacks it", () => {
    const red = "#E5484D";
    const series: MonthBrand[] = [
      ["2020-01", brand({ primary: "#15803D", heading: "Alpha Grotesk" })], ["2020-04", brand({ primary: "#15803D", heading: "Alpha Grotesk" })],
      ["2020-07", brand({ primary: red, heading: "Beta Serif", surface: "#0B0B0B", text: "#F5F5F5" })], ["2020-10", brand({ primary: red, heading: "Beta Serif", surface: "#0B0B0B", text: "#F5F5F5" })],
      ["2021-01", brand({ primary: red, heading: "Gamma Mono", surface: "#FFFFFF", text: "#222222" })], ["2021-04", brand({ primary: red, heading: "Gamma Mono", surface: "#FFFFFF", text: "#222222" })],
    ].map(([month, b]) => ({ month: month as string, brand: b as BrandSystem }));
    const r = detectEras(series);
    expect(r.eras).toHaveLength(3);
    const tracks = survivalTracks(r.eras.map((e) => ({ start: e.start, months: e.months })), new Map(series.map((m) => [m.month, m.brand])));
    const t = tracks.find((x) => x.kind === "colour" && x.shades[0].hex === red)!;
    expect(t).toMatchObject({ heirloom: true, eras: { n: 2, of: 3 }, since: "2020-07", neutral: false, headline: true });
    expect(r.dna.colors).not.toContain(red);
  });

  it("flags white in every era as neutral and never headlines it while a chromatic chain exists", () => {
    const eras = [eraOf("2020-01", "#6B7280"), eraOf("2021-01", "#E5484D"), eraOf("2022-01", "#E5484D")];
    const tracks = run(eras);
    const white = tracks.find((t) => t.pool === "surface" && t.shades[0].hex === "#FFFFFF")!;
    expect(white).toMatchObject({ neutral: true, heirloom: true, eras: { n: 3, of: 3 }, headline: false });
    expect(tracks.find((t) => t.headline)?.shades[0].hex).toBe("#E5484D");
  });

  it("lets a neutral headline only when no chromatic chain exists", () => {
    const tracks = run([eraOf("2020-01", "#111111"), eraOf("2021-01", "#111111")]);
    expect(tracks.find((t) => t.headline)?.neutral).toBe(true);
  });
});

describe("markers", () => {
  it("maps detection's reason text to transient kinds", () => {
    expect(transientKinds('campaign: headline "x" differs from both neighbours')).toEqual(["campaign"]);
    expect(transientKinds("vision judged this month the same as the one before; its token change is measurement noise")).toEqual(["vision_same"]);
    expect(transientKinds("reverted by 2024-04")).toEqual(["reverted"]);
    expect(transientKinds("logo change not seen again in 2024-04")).toEqual(["logo_not_seen_again"]);
  });
  it("splits a minor marker's note back into verdict fields", () => {
    expect(parseMinorNote("refreshed, layout reflowed, high confidence: The hero grew.")).toEqual({ verdict: "refreshed", layout: "reflowed", confidence: "high", brokenSide: null, month: null, text: "The hero grew." });
    expect(parseMinorNote("broken_capture, after 2020-07: Half a page.")).toMatchObject({ verdict: "broken_capture", brokenSide: "after", month: "2020-07", text: "Half a page." });
    expect(parseMinorNote("unconfirmed: hero moved, tokens quiet")).toBeNull();
  });
});

describe("resolution", () => {
  it("bridges unreadable months on the grid and drops an extra off-grid month", () => {
    expect(samplingGrid(["2020-01", "2020-04", "2020-10"], ["2020-07"])).toEqual(["2020-01", "2020-04", "2020-07", "2020-10"]);
    expect(samplingGrid(["2020-01", "2020-04", "2020-06", "2020-07", "2020-10"])).toEqual(["2020-01", "2020-04", "2020-07", "2020-10"]);
  });
});

describe("lib copy", () => {
  it("has one plain line per gap reason, each naming the archive or the site", () => {
    expect(Object.keys(GAP_LINES).sort()).toEqual([...BROKEN_REASONS_FOR_TEST].sort());
    for (const line of Object.values(GAP_LINES)) expect(line).toMatch(/\b(archive|site)\b/i);
    expect(gapLine("not_a_reason")).toMatch(/archive/);
  });
  it("formats days and months", () => {
    expect(formatDay("20140716082709")).toBe("16 Jul 2014");
    expect(formatDay("2014-07-16")).toBe("16 Jul 2014");
    expect(formatMonth("2016-10")).toBe("Oct 2016");
  });
});

describe("schema", () => {
  it("matches the committed JSON Schema", () => {
    expect(readFileSync(new URL("../schema/brand-history.v0.schema.json", import.meta.url), "utf8")).toBe(schemaFileText());
  });
  it("parses the synthetic fixture", () => {
    const fixture = JSON.parse(readFileSync(new URL("./fixtures/brand-history.v0.example.json", import.meta.url), "utf8")) as unknown;
    const r = BrandHistoryV0.safeParse(fixture);
    expect(r.success).toBe(true);
    expect((fixture as { host: string }).host).toBe("example.test");
  });
});

/** A small seeded generator, so property tests are random in shape but the same on every run. */
const seeded = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

describe("headline fold at a sentence end", () => {
  it("folds a headline that grew a second sentence", () => {
    expect(foldSeries(["make it simple", "make it simple. now faster"])).toEqual(["make it simple", "make it simple"]);
    expect(foldSeries(["make it simple", "make it simple! now faster"])).toEqual(["make it simple", "make it simple"]);
    expect(foldSeries(["make it simple", "make it simple… now faster"])).toEqual(["make it simple", "make it simple"]);
    expect(foldSeries([headlineKey("Make it simple"), headlineKey("Make it simple. Now faster.")])).toEqual(["make it simple", "make it simple"]);
  });
  it("still refuses a full stop inside a token", () => {
    expect(foldSeries(["make it simple", "make it simple.now faster"])).toEqual(["make it simple", "make it simple.now faster"]);
  });
  it("folds any 3+ word headline plus a suffix, whatever the separator (property)", () => {
    const rnd = seeded(7);
    const head = ["build", "ship", "tools", "money", "teams", "every", "small", "plan", "work", "better", "faster", "online"];
    const tail = ["and", "more", "for", "everyone", "today", "now", "anywhere", "together"];
    const seps = [" ", ", ", ": ", " — ", ". ", "! ", "? "];
    for (let k = 0; k < 300; k++) {
      const words = [...head].sort(() => rnd() - 0.5).slice(0, 3 + Math.floor(rnd() * 4));
      const suffix = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => tail[Math.floor(rnd() * tail.length)]);
      const a = headlineKey(words.join(" ")), b = headlineKey(`${words.join(" ")}${seps[k % seps.length]}${suffix.join(" ")}`);
      expect(foldSeries([a, b]), `${a} | ${b}`).toEqual([a, a]);
    }
  });
});

describe("confidence parts", () => {
  it("measures a hero-opened break against the hero cutoff, so value - threshold is the margin", () => {
    // Tokens never move; only the hero changes at 2021-04.
    const i = syntheticInputs({ brandOf: () => OLD });
    const b = assembleHistory(i).history.boundaries[0];
    expect(b.openedBy).toBe("hero");
    expect(b.confidenceParts.score).toEqual({ rule: "hero", value: 1, threshold: THRESHOLDS.heroOnly });
    expect(+(b.confidenceParts.score.value - b.confidenceParts.score.threshold!).toFixed(4)).toBe(b.margin);
    expect(b.openingScore).toBeLessThan(THRESHOLDS.boundary);
    // Sustained by the hero rule at the scaled cutoff, while the total stays under the scaled boundary.
    expect(b.confidenceParts.sustained).toMatchObject({ checked: true, rule: "hero", value: 1, threshold: +(THRESHOLDS.heroOnly * THRESHOLDS.sustain).toFixed(4) });
    expect(b.confidenceParts.sustained.total).toBeLessThan(THRESHOLDS.boundary * THRESHOLDS.sustain);
    expect(b.confidenceParts.sustained.total).toBeCloseTo(b.sustainedScore!, 4);
  });
  it("measures a total-opened break against the boundary", () => {
    const b = assembleHistory(syntheticInputs()).history.boundaries[0];
    expect(b.openedBy).toBe("total");
    expect(b.confidenceParts.score).toEqual({ rule: "total", value: b.openingScore, threshold: THRESHOLDS.boundary });
    expect(+(b.confidenceParts.score.value - b.confidenceParts.score.threshold!).toFixed(4)).toBe(b.margin);
    expect(b.confidenceParts.sustained).toMatchObject({ checked: true, rule: "total", threshold: +(THRESHOLDS.boundary * THRESHOLDS.sustain).toFixed(4) });
    expect(b.confidenceParts.sustained.value).toBe(b.confidenceParts.sustained.total);
  });
});

describe("a suspect first month", () => {
  // The suspect start reads a different site; detection's representative is planted as if that month had set it.
  const odd = brand({ primary: "#15803D", heading: "Beta Serif" });
  const suspectStart = (eras: ReturnType<typeof syntheticInputs>["eras"]["eras"]) => eras.map((e, k) => (k === 1 ? { ...e, suspectCapture: true as const, representative: odd, verdict: { ...e.verdict!, verdict: "different_site" as const } } : e));
  const i = syntheticInputs({ eras: suspectStart });
  const h = assembleHistory(i).history;
  it("passes every guard: the suspect month leaves the era and the representative", () => {
    expect(h.months.find((m) => m.month === "2021-04")?.capture).toBe("suspect");
    expect(runGuards(h, guardCtx(i))).toEqual([]);
    expect(h.eras[1].months).not.toContain("2021-04");
    expect(h.eras[1].representative?.basis.months).toBe(h.eras[1].months.length);
    expect(h.eras[1].representative?.tokens.colors.primary).toBe(NEW.colors.primary);
    expect(h.eras[1].plateMonth).not.toBe("2021-04");
  });
  it("gives an era whose only token month is suspect no representative", () => {
    const j = syntheticInputs({ eras: (eras) => suspectStart(eras).map((e, k) => (k === 1 ? { ...e, months: [e.start] } : e)) });
    const g = assembleHistory(j).history;
    expect(g.eras[1]).toMatchObject({ months: [], representative: null, plateMonth: null });
    expect(runGuards(g, guardCtx(j))).toEqual([]);
    expect(BrandHistoryV0.safeParse(g).success).toBe(true);
  });
  it("reads the chips' Now side from the first readable series month and records the skipped month", () => {
    const b = h.boundaries[0];
    expect(b).toMatchObject({ firstMonth: "2021-04", nowMonth: "2021-07", afterReadableLagMonths: 3, skipped: [{ month: "2021-04", capture: "suspect", reason: "suspect" }] });
    expect(b.confidenceParts.readability).toEqual({ thenReadable: true, nowReadable: false, afterReadableLagMonths: 3 });
    const ctx = guardCtx(i);
    const then = ctx.series.get(b.thenMonth)!, now = ctx.series.get("2021-07")!;
    const pair = comparePair(then, now);
    expect(b.chips.length).toBeGreaterThan(0);
    for (const c of b.chips) {
      expect(c.after).toBe(displayValue(now.brand, c.component as Component));
      expect(c.contribution).toBe(+(WEIGHTS[c.component as Component] * pair.components[c.component as Component]).toFixed(4));
    }
  });
});

describe("the Now side's readability chain", () => {
  const rec = (month: string, capture: CaptureStateT, extra: Partial<MonthRecordT> = {}): MonthRecordT => ({ month, capture, tokens: capture === "ok" ? "measured" : "none", inEra: null, inBand: null, inRepresentative: false, hasReference: false, markerRefs: [], ...(capture === "ok" || capture === "suspect" ? { ts: ts(month) } : {}), ...extra });
  const boundaryOn = (captures: Record<string, CaptureStateT>, o: { prev: string; first: string; to: string; broken?: Record<string, string>; reasons?: Record<string, string> }) => {
    const months = new Map(calendar(o.prev, o.to).map((m) => [m, rec(m, captures[m] ?? "unsampled", captures[m] === "gap" ? { gapReason: o.reasons?.[m] ?? "blank_page" } : {})]));
    const seriesMonths = Object.keys(captures).filter((m) => captures[m] === "ok" || captures[m] === "suspect").sort();
    const series = new Map(seriesMonths.map((m) => [m, { month: m, brand: m < o.first ? OLD : NEW } as MonthBrand]));
    const s = pairScore(OLD, NEW);
    const era = { start: o.first, prevMonth: o.prev, baseMonth: o.prev, end: o.to, months: seriesMonths.filter((m) => m >= o.first), openingScore: s.total, openedBy: "total", margin: +(s.total - THRESHOLDS.boundary).toFixed(4), openingComponents: s.components } as unknown as DetectEra;
    return boundaryRecord(era, { number: 1, months, series, sortedSeries: seriesMonths, logoSources: new Map(), thresholds: THRESHOLDS as never, brokenReason: new Map(Object.entries(o.broken ?? {})) });
  };
  it("walks forward from an unreadable first month to the first readable capture", () => {
    const b = boundaryOn({ "2022-04": "ok", "2022-07": "suspect", "2022-10": "gap", "2023-01": "suspect", "2023-04": "gap", "2024-04": "ok", "2024-07": "ok" }, { prev: "2022-04", first: "2022-07", to: "2024-07", broken: { "2023-01": "broken_capture" }, reasons: { "2023-04": "error_page" } });
    expect(b.afterReadableLagMonths).toBe(21);
    expect(b.skipped).toEqual([
      { month: "2022-07", capture: "suspect", reason: "suspect" }, { month: "2022-10", capture: "gap", reason: "blank_page" },
      { month: "2023-01", capture: "suspect", reason: "broken_capture" }, { month: "2023-04", capture: "gap", reason: "error_page" },
    ]);
    expect(b.confidenceParts.readability).toEqual({ thenReadable: true, nowReadable: false, afterReadableLagMonths: 21 });
    expect(b.unreadable).toEqual({ k: 0, n: 0 });
    expect(b.nowMonth).toBe("2024-04");
  });
  it("gives a readable first month no lag, however unreadable the band before it", () => {
    const b = boundaryOn({ "2019-10": "ok", "2020-01": "gap", "2020-04": "gap", "2020-07": "suspect", "2020-10": "ok", "2021-01": "ok" }, { prev: "2019-10", first: "2020-10", to: "2021-01" });
    expect(b.afterReadableLagMonths).toBe(0);
    expect(b.skipped).toEqual([]);
    expect(b.unreadable).toEqual({ k: 3, n: 3 });
    expect(b.nowMonth).toBe("2020-10");
  });
  it("is null when nothing readable follows the first month", () => {
    const b = boundaryOn({ "2022-04": "ok", "2022-07": "suspect", "2022-10": "gap" }, { prev: "2022-04", first: "2022-07", to: "2022-10" });
    expect(b.afterReadableLagMonths).toBeNull();
    expect(b.skipped.map((x) => x.month)).toEqual(["2022-07", "2022-10"]);
    expect(b.chips).toEqual([]);
  });
});

describe("base month chips through assembly", () => {
  // 2021-01 is a blip detection may not use as the base, so the break at 2021-04 is scored from 2020-10.
  const blip = brand({ primary: "#15803D", heading: "Gamma Mono" });
  const i = syntheticInputs({ brandOf: (m) => (m === "2021-01" ? blip : m < "2021-04" ? OLD : NEW), noBase: ["2021-01"] });
  const h = assembleHistory(i).history;
  const e = i.eras.eras[1], b = h.boundaries[0], ctx = guardCtx(i);
  it("reads Then from detection's base month, not the month before the band", () => {
    expect(e).toMatchObject({ baseMonth: "2020-10", prevMonth: "2021-01" });
    expect(b).toMatchObject({ prevMonth: "2021-01", baseMonth: "2020-10", thenMonth: "2020-10" });
    const base = ctx.series.get("2020-10")!.brand;
    expect(b.chips.length).toBeGreaterThan(0);
    for (const c of b.chips) expect(c.before).toBe(displayValue(base, c.component as Component));
    expect(b.chips.find((c) => c.component === "primary")?.before).toBe(OLD.colors.primary);
    expect(runGuards(h, ctx)).toEqual([]);
  });
  it("fails guard 3 when the Then side is moved to prevMonth, chips and all", () => {
    const forged = clone(h), fb = forged.boundaries[0];
    fb.baseMonth = fb.thenMonth = fb.prevMonth;
    fb.chips = chipsForPair(ctx.series.get(fb.prevMonth)!.brand, ctx.series.get(fb.firstMonth)!.brand, { total: e.openingScore, components: e.openingComponents! });
    expect(fb.chips.find((c) => c.component === "primary")?.before).toBe(blip.colors.primary);
    expect(runGuards(forged, ctx).filter((f) => f.startsWith("guard 3"))).not.toEqual([]);
  });
});

describe("every assembly guard rejects its planted failure", () => {
  const i = syntheticInputs();
  const h = assembleHistory(i).history;
  const failsOn = (n: number, edit: (x: typeof h) => void, ctx: GuardContext = guardCtx(i)) => {
    const x = clone(h); edit(x);
    return runGuards(x, ctx).some((f) => f.startsWith(`guard ${n}:`));
  };
  it("guard 2: a band whose first capture is not after the last old one", () => expect(failsOn(2, (x) => { x.boundaries[0].tsFirst = x.boundaries[0].tsPrev; })).toBe(true));
  it("guard 3: a chip whose contribution is not the boundary score's", () => expect(failsOn(3, (x) => { x.boundaries[0].chips[0].contribution += 0.01; })).toBe(true));
  it("guard 5: a transient on a gap month", () => expect(failsOn(5, (x) => { x.markers.transients.push({ id: `m:transient:${GAP_MONTH}`, month: GAP_MONTH, kinds: ["reverted"], measuredAt: GAP_MONTH, score: 0.4, chips: [], reason: "reverted by 2020-10" }); })).toBe(true));
  it("guard 6: cadence intervals that are not break to break", () => expect(failsOn(6, (x) => { x.cadence.intervals = [1]; })).toBe(true));
  it("guard 10: an era id not derived from its start", () => expect(failsOn(10, (x) => { x.eras[0].id = "e:x"; })).toBe(true));
  it("guard 11: an era that ends on a gap month", () => expect(failsOn(11, (x) => { x.eras[0].end = GAP_MONTH; })).toBe(true));
  it("guard 12: chips read from a gap month", () => {
    expect(h.boundaries[0].chips.length).toBeGreaterThan(0);
    expect(failsOn(12, (x) => { x.boundaries[0].thenMonth = GAP_MONTH; })).toBe(true);
  });
  it("guard 8: a marker or representative reading whose model is not the record's", () => {
    const note = "The hero grew.";
    const confirm = [{ month: "2021-10", verdict: { verdict: "refreshed", layout: "reflowed", confidence: "high", note }, model: MODEL }];
    const ctx = { ...guardCtx(i), confirm };
    const minor = (model: string) => (x: typeof h) => { x.markers.minor.push({ id: "m:minor:2021-10", month: "2021-10", score: 0.2, chips: [], openedBy: "hero", suspectCapture: false, boundary: null, unconfirmed: false, note: null, reading: { model, verdict: "refreshed", layout: "reflowed", confidence: "high", brokenSide: null, note } }); };
    expect(failsOn(8, minor(MODEL), ctx)).toBe(false);
    expect(failsOn(8, minor("forged-model"), ctx)).toBe(true);
    expect(failsOn(8, minor(MODEL))).toBe(true); // no record carries the note: the model is not recorded
    expect(failsOn(8, minor(MODEL_NOT_RECORDED))).toBe(false);
    const broken = (model: string) => (x: typeof h) => { x.markers.broken.push({ id: "m:broken:2021-10", month: "2021-10", side: "after", boundary: "2021-10", suspectCapture: true, reading: { model, note } }); };
    expect(failsOn(8, broken(MODEL), ctx)).toBe(false);
    expect(failsOn(8, broken("forged-model"), ctx)).toBe(true);
    expect(h.eras[0].representative?.reading?.model).toBe(MODEL);
    expect(failsOn(8, (x) => { x.eras[0].representative!.reading = { model: "forged-model" }; })).toBe(true);
    expect(failsOn(8, (x) => { x.eras[0].representative!.reading = null; })).toBe(true);
  });
});

describe("heading face chain keys", () => {
  const typography = (family: string, file: string, classification = "sans-grotesk"): Typography => ({
    faces: [{ family, key: fontKey(family), classification: classification as never, source: "self-hosted", roles: ["heading", "body"], weights: [400], file, share: 1 }],
    scale: { heroPx: 48, bodyPx: 16, ratio: 3, distinctSizes: 4 }, rhythm: { headingTracking: "normal", uppercaseLabels: 0, weightContrast: 1 }, tags: [], unknown: [],
  });
  const withFace = (family: string, file: string): BrandSystem => { const b = brand({ heading: family }); return { ...b, type: { ...b.type, typography: typography(family, file) } }; };
  const faces = (eras: { start: string; brand: BrandSystem }[]) => survivalTracks(eras.map((e) => ({ start: e.start, months: [e.start] })), new Map(eras.map((e) => [e.start, e.brand]))).filter((t) => t.kind === "face");

  it("never keys on a file stem made only of weight or style words", () => {
    for (const stem of ["300-light", "300-light-italic", "700-Bold", "SemiBold", "extrabold-italic", "black", "Book"]) {
      expect(fileChainKey({ file: `https://x.test/fonts/alpha/${stem}.woff2` }), stem).toBe("");
      expect(faceChainKey(withFace("Alpha Grotesk", `https://x.test/fonts/alpha/${stem}.woff2`), "heading")).toEqual({ key: fontKey("Alpha Grotesk"), basis: "name", resolved: true });
    }
  });
  it("never keys on an icon, emoji or symbol font file", () => {
    for (const file of ["/f/brandemoji-Regular-1f27af8e.woff2", "/f/acmemoji-Regular.woff2", "/f/acme-icons.woff2", "/f/SymbolSet.woff2", "/f/glyphs-700.woff2"]) expect(fileChainKey({ file }), file).toBe("");
    expect(fileChainKey({ file: "/f/gamma-regular.woff2", classification: "icon" })).toBe("");
  });
  it("still keys on a file that names a family", () => {
    expect(faceChainKey(withFace("Alpha Grotesk", "/fonts/Gamma_Sans-Book-abc123.woff2"), "heading")).toMatchObject({ key: "gamma", basis: "file" });
  });
  it("chains one family across weight-named files and keeps two families on weight-named files apart (property)", () => {
    const one = faces([{ start: "2020-01", brand: withFace("Alpha Grotesk", "/fonts/alpha/300-light.woff2") }, { start: "2021-01", brand: withFace("Alpha Grotesk", "/fonts/alpha/400-regular.woff2") }]);
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ eras: { n: 2, of: 2 }, face: { basis: "name" }, since: "2020-01" });
    const two = faces([{ start: "2020-01", brand: withFace("Alpha Grotesk", "/fonts/alpha/300-light.woff2") }, { start: "2021-01", brand: withFace("Beta Serif", "/fonts/beta/300-light.woff2") }]);
    expect(two).toHaveLength(2);
    expect(two.every((t) => t.eras.n === 1)).toBe(true);
    expect(two.some((t) => t.trackId.endsWith("-light"))).toBe(false);
  });
});

describe("pinned survival rules", () => {
  const toHex = (l: number, c: number, h: number) => formatHex(converter("rgb")({ mode: "oklch", l, c, h }))!.toUpperCase();
  /** A hex whose ΔE_OK from `from` lies in [lo, hi], walking lightness at a fixed hue and chroma. */
  const atDeltaE = (from: string, lo: number, hi: number) => {
    for (let l = 0.2; l <= 0.95; l += 0.0005) { const x = toHex(l, 0.12, 250); const d = deltaE(from, x); if (d >= lo && d <= hi) return x; }
    throw new Error(`no hex at ΔE ${lo}..${hi}`);
  };
  const eraWith = (start: string, b: BrandSystem) => ({ start, months: [start], brand: b });
  const run = (eras: { start: string; months: string[]; brand: BrandSystem }[]) => survivalTracks(eras, new Map(eras.map((e) => [e.start, e.brand])));
  const base = toHex(0.5, 0.12, 250);

  it("keeps a primary just inside the cluster radius and not one just outside it", () => {
    const kept = (to: string) => keptForPair({ month: "2020-01", brand: brand({ primary: base }) }, { month: "2020-04", brand: brand({ primary: to }) }, pairScore(brand({ primary: base }), brand({ primary: to }))).map((k) => k.component);
    expect(kept(atDeltaE(base, 0.046, 0.0499))).toContain("primary");
    expect(kept(atDeltaE(base, 0.0501, 0.054))).not.toContain("primary");
  });
  it("does not list type as kept when the type component moved", () => {
    const a = brand(), b = brand({ heading: "Beta Serif" });
    const s = pairScore(a, b);
    expect(s.components.type).toBeGreaterThan(0);
    expect(keptForPair({ month: "2020-01", brand: a }, { month: "2020-04", brand: b }, s).map((k) => k.component)).not.toContain("type");
  });
  it("links shades of consecutive eras within ΔE 0.08 and not beyond", () => {
    const n = (to: string) => run([eraWith("2020-01", brand({ primary: base })), eraWith("2021-01", brand({ primary: to }))]).find((t) => t.pool === "brand" && t.since === "2020-01")!.eras.n;
    expect(SURVIVAL.linkDeltaE).toBe(0.08);
    expect(n(atDeltaE(base, 0.076, 0.0799))).toBe(2);
    expect(n(atDeltaE(base, 0.0801, 0.084))).toBe(1);
  });
  it("counts a shade present in a third of an era's months, not in a quarter", () => {
    const red = "#E5484D", blue = "#1D4ED8";
    const shades = (months: string[]) => eraShades(months, new Map(months.map((m, k) => [m, brand({ primary: k === 0 ? red : blue })])), ["primary"], 0).map((s) => s.hex);
    expect(shades(["2020-01", "2020-04", "2020-07"])).toContain(red);
    expect(shades(["2020-01", "2020-04", "2020-07", "2020-10"])).not.toContain(red);
  });
  it("refuses a hue 16° from the chain's first shade and allows 14°", () => {
    const first = toHex(0.6, 0.12, 200);
    const atHue = (lo: number, hi: number) => { for (let h = 205; h <= 225; h += 0.05) { const x = toHex(0.6, 0.12, h); const d = hueDistance(first, x)!; if (d >= lo && d <= hi) return x; } throw new Error("no hue"); };
    expect(hueGuardRefuses(first, atHue(13.5, 14.5))).toBe(false);
    expect(hueGuardRefuses(first, atHue(15.5, 16.5))).toBe(true);
  });
  it("guards hue only from chroma 0.04", () => {
    const atChroma = (lo: number, hi: number) => { for (let c = 0.03; c <= 0.05; c += 0.0001) { const x = toHex(0.6, c, 200); if (chroma(x) >= lo && chroma(x) <= hi) return x; } throw new Error("no chroma"); };
    const far = toHex(0.6, 0.12, 260);
    expect(hueGuardRefuses(atChroma(0.0385, 0.0399), far)).toBe(false);
    expect(hueGuardRefuses(atChroma(0.0401, 0.0415), far)).toBe(true);
  });
  it("chains primary, cta and accent as one brand pool, so a colour may change role", () => {
    const red = "#E5484D";
    const tracks = run([eraWith("2020-01", brand({ primary: red, cta: red, accent: "#1D4ED8" })), eraWith("2021-01", brand({ primary: "#15803D", cta: "#15803D", accent: red }))]);
    const t = tracks.find((x) => x.pool === "brand" && x.shades[0].hex === red)!;
    expect(t.eras.n).toBe(2);
    expect(t.roles).toEqual(expect.arrayContaining(["primary", "accent"]));
  });
  it("does not call a colour first seen in the last era an heirloom", () => {
    const red = "#E5484D";
    const tracks = run([eraWith("2020-01", brand({ primary: "#15803D" })), eraWith("2021-01", brand({ primary: "#15803D" })), eraWith("2022-01", brand({ primary: red }))]);
    expect(tracks.find((t) => t.kind === "colour" && t.shades[0].hex === red)).toMatchObject({ heirloom: false, headline: false, eras: { n: 1, of: 3 } });
    expect(tracks.find((t) => t.kind === "colour" && t.shades[0].hex === "#15803D")).toMatchObject({ heirloom: false, eras: { n: 2, of: 3 } });
    expect(tracks.some((t) => t.headline)).toBe(false);
  });
  it("leaves the headline empty when a chromatic chain exists but none reaches today, even beside a neutral heirloom", () => {
    const tracks = run([eraWith("2020-01", brand({ primary: "#E5484D" })), eraWith("2021-01", brand({ primary: "#222222" }))]);
    expect(tracks.some((t) => t.heirloom && t.neutral)).toBe(true);
    expect(tracks.some((t) => !t.neutral && !t.heirloom)).toBe(true);
    expect(tracks.some((t) => t.headline)).toBe(false);
  });
});

describe("pinned chapter and honesty rules", () => {
  const row = (month: string, headline: string): CopyRowT => ({ month, headline, subhead: "", title: "", titleKey: "", headlineKey: headlineKey(headline), copyProvenance: "rendered_unchecked" });
  const drafts = (heads: string[], campaign: string[] = []) => {
    const months = heads.map((_, k) => `2020-${String(k * 3 + 1).padStart(2, "0")}`);
    return titleDrafts([{ start: months[0], snapshots: months }], new Map(months.map((m, k) => [m, row(m, heads[k])])), { campaign: new Set(campaign.map((k) => months[+k])), headlinesAvailable: true })[0];
  };
  it("takes the modal headline at half the snapshots, the opening one below half", () => {
    expect(drafts(["Alpha line here", "Beta line here", "Beta line here", "Gamma line here"])).toMatchObject({ rule: "modal", text: "Beta line here" });
    expect(drafts(["Alpha line here", "Beta line here", "Gamma line here"])).toMatchObject({ rule: "opening", text: "Alpha line here" });
  });
  it("skips campaign months, even when they hold the modal headline", () => {
    expect(drafts(["Alpha line here", "Beta line here", "Beta line here"], ["1", "2"])).toMatchObject({ rule: "modal", text: "Alpha line here", month: "2020-01" });
  });
  const input = (o: { drift?: string; links?: number; failed?: number }): MonthInput => {
    const meta = okMeta("2020-01");
    meta.attempts[0].facts = { ...meta.attempts[0].facts!, stylesheetLinks: o.links ?? 2, cssFailed: o.failed ?? 0 };
    return { month: "2020-01", meta, styleIndex: o.drift ? [{ url: `https://web.archive.org/web/${o.drift}cs_/https://x.test/a.css` }] : null, extraction: null, logo: null, hasReference: false, files: { hero: true, full: true } };
  };
  const month = (o: Parameters<typeof input>[0]) => monthRecord(input(o), { capture: "ok", inEra: null, inBand: null, inRepresentative: false, markerRefs: [] });
  it("flags stylesheets more than 180 days from the capture as incoherent", () => {
    // The picked capture is 2020-01-15 12:00; 180 and 181 days later.
    expect(month({ drift: "20200713120000" }).coherence).toMatchObject({ maxStylesheetDriftDays: 180, incoherent: false });
    expect(month({ drift: "20200714120000" }).coherence).toMatchObject({ maxStylesheetDriftDays: 181, incoherent: true });
  });
  it("flags a capture whose failed stylesheets are half its links as damaged", () => {
    expect(month({ links: 2, failed: 1 }).damage).toMatchObject({ damaged: true });
    expect(month({ links: 3, failed: 1 }).damage).toMatchObject({ damaged: false });
  });
});
