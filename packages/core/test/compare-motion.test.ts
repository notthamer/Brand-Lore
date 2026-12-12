import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adjudicationQueue, aggregateIcons, aggregateMotion, alignFamilies, benchMotionIcons, cellDisagrees, claimsAgree, compareIconsMonth,
  compareMotionMonth, compareSignatures, patternOutcome, rejectedEvidence, signatureCells, snapshotHash, type AdjudicationFile, type SignatureCell,
} from "../src/extract/compare-motion.js";
import { compareProviders } from "../src/extract/run.js";
import { dembrandtIcons } from "../src/providers/brandlore/baseline.js";
import { tasteIconDetail } from "../src/providers/taste.js";
import { HOVER_STYLES, MOTION_PATTERNS, type IconFamily, type IconSignature, type IconStyle, type MotionPattern, type MotionSignature, type PatternState } from "../src/extract/signatures.js";

// ---- synthetic, brand-neutral signatures ----

function motion(o: { patterns?: Partial<Record<MotionPattern, PatternState>>; medianMs?: number | null; family?: MotionSignature["easing"]["family"]; curve?: MotionSignature["easing"]["curve"]; names?: string[]; declared?: number; caveats?: string[] } = {}): MotionSignature {
  return {
    version: 1,
    durations: { source: "css", scale: [], medianMs: o.medianMs ?? null, p90Ms: null, tempo: null, distinct: 0, total: 0 },
    easing: { family: o.family ?? null, curve: o.curve ?? null, shares: {}, truncated: 0 },
    hover: { dominant: null, counts: Object.fromEntries(HOVER_STYLES.map((h) => [h, 0])) as MotionSignature["hover"]["counts"] },
    keyframes: { declared: o.declared ?? o.names?.length ?? 0, used: 0, names: (o.names ?? []).map((name) => ({ name, kind: "other" as const, used: true })) },
    scrollDriven: 0,
    contexts: {},
    patterns: Object.fromEntries(MOTION_PATTERNS.map((p) => [p, { state: o.patterns?.[p] ?? "not_measured", confidence: null, evidence: [] }])) as unknown as MotionSignature["patterns"],
    render: "measured",
    caveats: o.caveats ?? [],
  };
}

function fam(glyphs: [string, string?][], o: Partial<IconFamily> = {}): IconFamily {
  return { format: "svg-inline", style: "outline", grid: 24, strokeWidth: null, sizes: [], sizeSource: "none", colourMode: "unknown", count: glyphs.length, distinct: glyphs.length, glyphs: glyphs.map(([hash, firstPath]) => ({ hash, ...(firstPath ? { firstPath } : {}) })), ...o };
}

function icons(families: IconFamily[], caveats: string[] = []): IconSignature {
  return { version: 1, families, dominant: families.length ? 0 : null, totals: { count: families.reduce((a, f) => a + f.count, 0), distinct: 0, families: families.length }, declaredUnused: [], excluded: { illustrations: 0, logos: 0, avatars: 0, archive: 0 }, render: "measured", caveats };
}

describe("compareMotionMonth", () => {
  it("scores pattern cells: not-measured references are excluded and counted, candidate abstentions are counted", () => {
    expect([
      patternOutcome("present", "present"), patternOutcome("present", "absent"), patternOutcome("absent", "present"),
      patternOutcome("absent", "absent"), patternOutcome("present", "not_measured"), patternOutcome("not_measured", "present"),
    ]).toEqual(["tp", "fn", "fp", "tn", "abstain", "ref_not_measured"]);
    const ref = motion({ patterns: { sticky_header: "present", marquee: "present", carousel: "absent", parallax: "absent", accordion: "present", tab_switching: "not_measured" } });
    const cand = motion({ patterns: { sticky_header: "present", marquee: "absent", carousel: "present", parallax: "absent", tab_switching: "present" } });
    const agg = aggregateMotion([compareMotionMonth("2020-01", ref, cand)]);
    expect(agg.pooled).toMatchObject({ tp: 1, fp: 1, fn: 1, tn: 1, abstain: 1 });
    expect(agg.pooled.refNotMeasured).toBe(5); // tab_switching plus the four patterns neither side set
    expect(agg.pooled.precision).toBe(0.5);
    expect(agg.pooled.recall).toBe(0.5);
    expect(agg.patterns.accordion.abstain).toBe(1);
  });
  it("calls typical durations the same within 50 ms, and a missing one missing coverage, not a miss", () => {
    const at = (c: number | null) => compareMotionMonth("m", motion({ medianMs: 150 }), motion({ medianMs: c })).duration;
    expect(at(200)).toMatchObject({ diffMs: 50, within: true });
    expect(at(100)).toMatchObject({ within: true });
    expect(at(201).within).toBe(false);
    expect(at(null).within).toBeNull();
    const agg = aggregateMotion([compareMotionMonth("a", motion({ medianMs: 150 }), motion({ medianMs: null })), compareMotionMonth("b", motion({ medianMs: 150 }), motion({ medianMs: 260 }))]);
    expect(agg.duration).toMatchObject({ compared: 1, within: 0, missingCand: 1 });
  });
  it("compares easing families, and curves within 0.05 per control point", () => {
    const e = (curve: [number, number, number, number]) => compareMotionMonth("m", motion({ family: "ease", curve: [0.25, 0.1, 0.25, 1] }), motion({ family: "ease", curve })).easing;
    expect(e([0.29, 0.1, 0.25, 1])).toMatchObject({ familySame: true, curveWithin: true, maxPointDiff: 0.04 });
    expect(e([0.25, 0.1, 0.25, 0.94]).curveWithin).toBe(false);
    expect(compareMotionMonth("m", motion({ family: "ease-out" }), motion({ family: "linear" })).easing).toMatchObject({ familySame: false, curveWithin: null });
  });
  it("joins keyframes on the CSS name for recall and Jaccard, and flags a capped list", () => {
    const k = compareMotionMonth("m", motion({ names: ["a1", "b2", "c3"] }), motion({ names: ["b2", "c3", "d4"], declared: 30 })).keyframes;
    expect(k).toMatchObject({ matched: ["b2", "c3"], missed: ["a1"], extra: ["d4"], recall: 0.667, jaccard: 0.5, candCapped: true, refCapped: false });
    expect(compareMotionMonth("m", motion(), motion({ names: ["x"] })).keyframes.recall).toBeNull();
  });
});

describe("icon families: alignment, style, sizes, vocabulary, coverage", () => {
  it("pairs families one to one by full geometry hash, then by first path", () => {
    const ref = [fam([["h1"], ["h2"]]), fam([["h3", "p3"]]), fam([["h7"]])];
    const cand = [fam([["h3x", "p3"]]), fam([["h1"], ["h2"], ["h9"]]), fam([["h7"]]), fam([["h1"]])];
    expect(alignFamilies(ref, cand)).toEqual([
      { ref: 0, cand: 1, via: "hash", overlap: 2 },
      { ref: 1, cand: 0, via: "firstPath", overlap: 1 },
      { ref: 2, cand: 2, via: "hash", overlap: 1 },
    ]);
  });
  it("counts style agreement exactly and with the Taste table's second reading", () => {
    const tasteSvg = '<svg viewBox="0 0 24 24"><path d="M1 1h2"/></svg>';
    const detail = tasteIconDetail([{ name: "UI", style: "Line Art / Solid Accent", format: "SVG", sizes: { small: "16px", medium: "24px" }, examples: [{ svg_code: tasteSvg }] }]);
    const ref = icons([detail[0].family]);
    const hash = detail[0].family.glyphs[0].hash;
    const cand = icons([fam([[hash]], { style: "outline", sizes: [17, 30], sizeSource: "render" })]);
    const r = compareIconsMonth("m", ref, cand, { refTaste: detail, classify: () => "outline" });
    expect(r.aligned[0].style).toEqual({ ref: ["mixed", "outline"], cand: ["outline"], exact: false, lenient: true });
    expect(r.aligned[0].sizes).toEqual({ ref: [16, 24], cand: [17, 30], matched: 1, total: 2 });
    expect(compareIconsMonth("m", ref, cand, {}).aligned[0].style.lenient).toBe(false); // no Taste detail, no second reading
    // Our classifier on Taste's own svg_code: separates a vocabulary difference from an alignment miss.
    expect(r.vocabulary).toEqual([{ family: 0, label: "Line Art / Solid Accent", taste: ["mixed", "outline"], ours: "outline", exact: false, lenient: true, unmapped: false }]);
    const agg = aggregateIcons([r]);
    expect(agg.style).toMatchObject({ compared: 1, exact: 0, lenient: 1 });
    expect(agg.sizes).toMatchObject({ refSizes: 2, matched: 1, rate: 0.5 });
  });
  it("treats what the raw Dembrandt baseline cannot express as missing coverage, and its empty icon list as its answer", () => {
    const ref = icons([fam([["h1"]]), fam([["h2"]], { format: "svg-sprite" })]);
    const none = compareIconsMonth("m", ref, dembrandtIcons([])!);
    expect(none.families).toEqual({ ref: 2, cand: null, diff: null });
    expect(none.alignable).toBe(false);
    expect(none.unalignedRef).toEqual([]);
    expect(none.format).toMatchObject({ ref: ["svg"], cand: [], same: false });
    const named = compareIconsMonth("m", ref, dembrandtIcons([{ name: "SVG Icons", type: "svg" }])!);
    expect(named.families.diff).toBeNull();
    expect(named.format.same).toBe(true); // inline and sprite are both svg
    expect(aggregateIcons([none, named]).familyCount).toMatchObject({ months: 0, missing: 2 });
    const ours = compareIconsMonth("m", ref, icons([fam([["h1"]])]));
    expect(ours.families).toEqual({ ref: 2, cand: 1, diff: -1 });
  });
  it("compares icon-font library names, normalised, only when both sides name one", () => {
    const font = (name: string) => icons([fam([["g"]], { format: "icon-font", name })]);
    expect(compareIconsMonth("m", font("Glyph Font"), font("glyphfont")).library).toEqual({ ref: ["glyphfont"], cand: ["glyphfont"], same: true });
    expect(compareIconsMonth("m", icons([fam([["g"]])]), font("Glyph Font")).library.same).toBeNull();
  });
});

describe("cells, agreement and the adjudication queue", () => {
  const taste = { motion: motion({ patterns: { sticky_header: "present", marquee: "absent" }, medianMs: 150, family: "ease", curve: [0.25, 0.1, 0.25, 1], names: ["k1"] }), icons: icons([fam([["h1", "p1"]], { style: "mixed", sizes: [16], sizeSource: "render" })]), taste: [{ name: "", label: "", reading: { style: "mixed" as IconStyle, second: "outline" as IconStyle }, svgs: [], family: fam([["h1", "p1"]]) }] };
  const brandlore = { motion: motion({ patterns: { sticky_header: "absent", marquee: "absent" }, medianMs: 190, family: "ease", curve: [0.25, 0.1, 0.25, 1], names: ["k1", "k2"] }), icons: icons([fam([["h1b", "p1"]], { style: "outline", sizes: [17], sizeSource: "render" })]) };
  const cells = signatureCells({ taste, brandlore });
  const cell = (id: string) => cells.find((c) => c.id === id)!;
  it("gives every cell each provider's claim, a blind question, and no provider name in the question", () => {
    expect(cell("pattern:sticky_header").claims).toEqual({ brandlore: "absent", taste: "present" });
    expect(cell("pattern:parallax").claims).toEqual({ brandlore: null, taste: null });
    expect(cell("duration:typical").claims).toEqual({ brandlore: 190, taste: 150 });
    expect(cell("keyframe:k2").claims).toEqual({ brandlore: "present", taste: null }); // an unlisted name is no claim
    expect(cell("icon-style:h1").claims).toEqual({ brandlore: "outline", taste: "mixed|outline" }); // joined by first path
    expect(cell("icon-size:h1").claims).toEqual({ brandlore: "17", taste: "16" });
    expect(cell("icon-format").claims).toEqual({ brandlore: "svg", taste: "svg" });
    expect(cells.some((c) => c.id === "icon-style:h1b")).toBe(false); // the same family is not asked twice
    for (const c of cells) expect(c.question).not.toMatch(/taste|brand ?lore|eras|dembrandt/i);
    expect(signatureCells({ brandlore, taste }).map((c) => c.id)).toEqual(cells.map((c) => c.id));
  });
  it("agrees within each field's tolerance and disagrees outside it", () => {
    expect(claimsAgree("duration", 150, 200)).toBe(true);
    expect(claimsAgree("duration", 150, 201)).toBe(false);
    expect(claimsAgree("easing-curve", "0.25,0.1,0.25,1", "0.3,0.1,0.25,1")).toBe(true);
    expect(claimsAgree("easing-curve", "0.25,0.1,0.25,1", "0.31,0.1,0.25,1")).toBe(false);
    expect(claimsAgree("icon-style", "mixed|outline", "outline")).toBe(true);
    expect(claimsAgree("icon-style", "mixed", "outline")).toBe(false);
    expect(claimsAgree("icon-size", "16,24", "26")).toBe(true);
    expect(claimsAgree("icon-size", "16", "19")).toBe(false);
    expect(claimsAgree("icon-format", "svg,icon-font", "icon-font,svg")).toBe(true);
    expect(claimsAgree("pattern", "present", null)).toBeNull();
  });
  it("calls a cell disputed only when two claims disagree, or a provider with a list omits a listed keyframe", () => {
    expect(cellDisagrees(cell("pattern:sticky_header"))).toBe(true);
    expect(cellDisagrees(cell("pattern:marquee"))).toBe(false);
    expect(cellDisagrees(cell("duration:typical"))).toBe(false); // 40 ms apart
    expect(cellDisagrees(cell("keyframe:k1"))).toBe(false);
    expect(cellDisagrees(cell("keyframe:k2"))).toBe(true);
    expect(cellDisagrees(cell("icon-style:h1"))).toBe(false); // Taste's second reading is outline
  });
  it("queues every disputed cell, a seeded 10% of agreeing ones and a human sample of max(15, 20%), with no claims", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ host: "example.test", month: `20${String(10 + i).padStart(2, "0")}-01`, cells: [
      { id: "pattern:sticky_header", field: "pattern", question: "q", claims: { a: "present", b: i % 3 === 0 ? "absent" : "present" } },
      { id: "duration:typical", field: "duration", question: "q", claims: { a: 100, b: 120 } },
      { id: "pattern:parallax", field: "pattern", question: "q", claims: { a: null, b: null } },
    ] as SignatureCell[] }));
    const q = adjudicationQueue(many, "seed-1");
    expect(q.filter((c) => c.reason === "disagreement")).toHaveLength(10);
    expect(q.filter((c) => c.reason === "seeded-agreement")).toHaveLength(Math.ceil(50 * 0.1));
    expect(q.some((c) => c.id === "pattern:parallax")).toBe(false);
    expect(q.filter((c) => c.humanSample)).toHaveLength(15);
    expect(adjudicationQueue(many, "seed-1")).toEqual(q);
    expect(adjudicationQueue(many, "seed-2").filter((c) => c.reason === "seeded-agreement")).not.toEqual(q.filter((c) => c.reason === "seeded-agreement"));
    for (const c of q) expect(Object.keys(c).sort()).toEqual(["field", "host", "humanSample", "id", "month", "question", "reason"]);
  });
});

describe("rejectedEvidence: quotes are checked against the files", () => {
  const files = (f: string) => (f === "page.html" ? '<header class="top">\n  <nav>' : f === "styles/0.css" ? ".top{position:relative}" : undefined);
  const v = (evidence: object[]) => ({ status: "decided" as const, answer: "absent", judges: [{ judge: "j1", answer: "absent", evidence: evidence as never }] });
  it("accepts a quote found in the named file, whitespace collapsed", () => {
    expect(rejectedEvidence(v([{ file: "styles/0.css", selector: ".top", quote: ".top{position:relative}" }, { file: "page.html", selector: "header", quote: '<header class="top"> <nav>' }]), files)).toEqual([]);
  });
  it("rejects a quote not found, an image without a region, a file that is not allowed evidence and a probe quote not in its output", () => {
    const bad = rejectedEvidence(v([
      { file: "styles/0.css", selector: ".top", quote: "position:sticky" },
      { file: "hero.png" },
      { file: "taste.json", quote: "sticky_header" },
      { file: "page.html", probe: { script: "scroll", output: "top 0,0" }, quote: "top -900" },
      { file: "full.jpg", region: "top 80 px" },
    ]), files);
    expect(bad).toHaveLength(4);
    expect(bad[0]).toMatch(/quote not found/);
    expect(bad[1]).toMatch(/needs a region/);
    expect(bad[2]).toMatch(/not allowed/);
    expect(bad[3]).toMatch(/probe output/);
  });
});

// ---- runners on a temporary data directory ----

const rec = (provider: string, month: string, brand: object, source: object = { kind: "run", url: "fixture", startedAt: "2020-01-01T00:00:00.000Z", ms: 0, cost: {} }) => ({ month, provider, status: "ok", source, fingerprint: { tokenHash: "t", heroHash: "h" }, brand });
const tokens = (over: Record<string, unknown> = {}, heading = "Example Sans") => ({
  colors: { primary: "#1A2B3C", accent: "#C04040", surface: "#FAFAFA", text: "#222222", cta: "#1A2B3C", palette: [{ hex: "#1A2B3C" }, { hex: "#C04040" }, { hex: "#FAFAFA" }, { hex: "#222222" }], ...over },
  type: { heading: { family: heading }, body: { family: "Example Serif" } },
  shape: { radius: "medium", radiusPx: 8 },
  elevation: { shadowDepth: 2, shadowLevels: 3 },
  style: { primary: "Flat", keywords: ["calm", "plain"], textures: [] },
});
async function put(file: string, body: unknown) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, typeof body === "string" ? body : JSON.stringify(body));
}

describe("compareSignatures writes one file per dimension from the cached extractions", () => {
  let out: string;
  beforeAll(async () => { out = await mkdtemp(join(tmpdir(), "brandlore-sig-")); });
  afterAll(async () => { await rm(out, { recursive: true, force: true }); });
  it("compares motion and icons, reads Taste's raw icons for the second reading, and lists months not built", async () => {
    const root = join(out, "example.test");
    const svg = '<svg viewBox="0 0 24 24"><path d="M2 2h20"/></svg>';
    const tasteIcons = [{ name: "UI", style: "Line Art / Solid Accent", format: "SVG", sizes: { small: "16px" }, examples: [{ svg_code: svg }] }];
    const detail = tasteIconDetail(tasteIcons);
    await put(join(root, "raw", "taste", "2020-01.json"), { status: "completed", result: { design_system: { icons: tasteIcons } } });
    await put(join(root, "extract", "taste", "2020-01.json"), rec("taste", "2020-01", { ...tokens(), motion: motion({ patterns: { sticky_header: "present" }, medianMs: 150 }), icons: icons([detail[0].family]) }));
    await put(join(root, "extract", "brandlore", "2020-01.json"), rec("brandlore", "2020-01", { ...tokens(), motion: motion({ patterns: { sticky_header: "present" }, medianMs: 180 }), icons: icons([fam([[detail[0].family.glyphs[0].hash]], { style: "outline" })]) }));
    await put(join(root, "extract", "taste", "2020-04.json"), rec("taste", "2020-04", { ...tokens(), motion: motion(), icons: icons([]) }));
    await put(join(root, "extract", "brandlore", "2020-04.json"), rec("brandlore", "2020-04", tokens()));
    const m = await compareSignatures({ url: "https://example.test", out, reference: "taste", candidate: "brandlore", dimension: "motion" });
    expect(m.file).toBe(join(root, "compare", "brandlore-vs-taste.motion.json"));
    expect(m.months).toHaveLength(1);
    expect(m.notBuilt).toEqual({ ref: [], cand: ["2020-04"] });
    const saved = JSON.parse(await readFile(m.file, "utf8"));
    expect(saved).toMatchObject({ reference: "taste", candidate: "brandlore", dimension: "motion", aggregate: { months: 1, duration: { within: 1 } } });
    const i = await compareSignatures({ url: "https://example.test", out, reference: "taste", candidate: "brandlore", dimension: "icons", classify: () => "outline" });
    expect(existsSync(join(root, "compare", "brandlore-vs-taste.icons.json"))).toBe(true);
    expect((i.aggregate as ReturnType<typeof aggregateIcons>).style).toMatchObject({ exact: 0, lenient: 1 });
    expect(existsSync(join(root, "compare", "brandlore-vs-taste.json"))).toBe(false); // the tokens file is not touched
  });
});

describe("benchMotionIcons pools every month with the reference", () => {
  let out: string, adjDir: string;
  beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), "brandlore-bench-"));
    adjDir = join(out, "adjudication");
    const month = async (host: string, m: string, sigs: { taste: MotionSignature; brandlore: MotionSignature; dembrandt: MotionSignature }, reused = false) => {
      const root = join(out, host);
      await put(join(root, "snapshots", m, "page.html"), `<html><header class="top">${host} ${m}</header></html>`);
      await put(join(root, "snapshots", m, "styles", "0.css"), ".top{position:relative;transition:color 150ms ease}");
      await put(join(root, "extract", "taste", `${m}.json`), rec("taste", m, { ...tokens(), motion: sigs.taste, icons: icons([fam([["h1"]], { style: "outline" })]) }));
      await put(join(root, "extract", "brandlore", `${m}.json`), rec("brandlore", m, { ...tokens(), motion: sigs.brandlore, icons: icons([fam([["h1"]], { style: "outline" })]) }, reused ? { kind: "reused", from: "2019-10" } : undefined));
      await put(join(root, "extract", "dembrandt", `${m}.json`), rec("dembrandt", m, { ...tokens(), motion: sigs.dembrandt, icons: dembrandtIcons([{ name: "SVG Icons", type: "svg" }]) }));
    };
    const t = motion({ patterns: { sticky_header: "present", marquee: "absent", hover_transform: "present" }, medianMs: 150, family: "ease", names: ["k1"] });
    const e = motion({ patterns: { sticky_header: "absent", marquee: "absent", hover_transform: "present" }, medianMs: 150, family: "ease", names: ["k1"] });
    const d = motion({ patterns: { hover_transform: "absent" }, family: "linear" });
    await month("alpha.test", "2020-01", { taste: t, brandlore: e, dembrandt: d }, true);
    await month("alpha.test", "2020-04", { taste: t, brandlore: e, dembrandt: d });
    await month("beta.test", "2021-01", { taste: t, brandlore: e, dembrandt: d });
    await put(join(out, "beta.test", "extract", "taste", "2021-04.json"), { ...rec("taste", "2021-04", tokens()), status: "failed" });
    const hash = await snapshotHash(join(out, "beta.test", "snapshots", "2021-01"));
    const verdicts: AdjudicationFile = {
      host: "beta.test", month: "2021-01", snapshotHash: hash!, rubricVersion: 1,
      cells: {
        "pattern:sticky_header": { status: "decided", answer: "absent", judges: [{ judge: "j1", answer: "absent", evidence: [{ file: "styles/0.css", selector: ".top", quote: ".top{position:relative" }] }], human: { answer: "present", agree: false } },
        "duration:typical": { status: "decided", answer: 150, judges: [{ judge: "j1", answer: 150, evidence: [{ file: "styles/0.css", selector: ".top", quote: "transition:color 150ms ease" }] }] },
        "easing:family": { status: "decided", answer: "ease", judges: [{ judge: "j1", answer: "ease", evidence: [{ file: "styles/0.css", selector: ".top", quote: "cubic-bezier(1,2" }] }] },
        "pattern:marquee": { status: "undecidable", judges: [{ judge: "j1", answer: "undecidable", evidence: [{ file: "full.jpg", region: "middle band" }] }] },
      },
    };
    await put(join(adjDir, "beta.test-2021-01.json"), verdicts);
    await put(join(adjDir, "alpha.test-2020-04.json"), { ...verdicts, host: "alpha.test", month: "2020-04", snapshotHash: "0".repeat(40) });
  });
  afterAll(async () => { await rm(out, { recursive: true, force: true }); });

  it("writes the report with intervals, the reused-month split, the note, and a blind queue beside it", async () => {
    const r = await benchMotionIcons({ out, adjudicationDir: adjDir, iterations: 200 });
    expect(r.file).toBe(join(out, "eval", "bench-motion-icons.json"));
    expect(JSON.parse(await readFile(r.file, "utf8")).kind).toBe("bench-motion-icons");
    expect(r.months.map((m) => [m.host, m.month, m.reused])).toEqual([["alpha.test", "2020-01", true], ["alpha.test", "2020-04", false], ["beta.test", "2021-01", false]]);
    expect(r.agreement.all.months).toBe(3);
    expect(r.agreement.excludingReused.months).toBe(2);
    expect(r.comparisons.brandlore.all.motion.months).toBe(3);
    expect(r.comparisons.brandlore.excludingReused.motion.months).toBe(2);
    const pattern = r.agreement.all.rates.pattern;
    expect(pattern.brandlore).toMatchObject({ cells: 9, correct: 6, wrong: 3 }); // sticky_header disagrees in every month
    expect(pattern.dembrandt).toMatchObject({ cells: 9, correct: 0, wrong: 3, abstain: 6 });
    expect(pattern.brandlore.interval!.low).toBeGreaterThan(0);
    expect(r.agreement.all.paired.pattern).toMatchObject({ a: "brandlore", b: "dembrandt", aCorrect: 6, bCorrect: 0, mcnemar: { b: 6, c: 0 } });
    expect(r.agreement.all.paired.pattern!.verdict).toBe("too few months"); // three months: no winner from a bootstrap that narrow
    expect(r.note).toMatch(/not a benchmark/);
    expect(r.lines.at(-1)).toMatch(/not a benchmark/);
    const queue = JSON.parse(await readFile(r.queueFile, "utf8"));
    expect(queue.cells.length).toBeGreaterThan(0);
    expect(JSON.stringify(queue.cells)).not.toMatch(/"claims"|"brandlore"|"dembrandt"|"taste"/);
  });
  it("scores adjudicated cells against the evidence on disk: stale files, rejected quotes, undecidable and suppressed fields are counted", async () => {
    const { adjudication: a } = await benchMotionIcons({ out, adjudicationDir: adjDir, iterations: 200 });
    expect(a.status).toBe("partial");
    expect(a.files).toBe(2);
    expect(a.stale).toEqual(["alpha.test 2020-04"]);
    expect(a.missing).toEqual(["alpha.test 2020-01"]);
    expect(a.rejectedEvidence).toHaveLength(1);
    expect(a.rejectedEvidence[0]).toMatch(/easing:family/);
    expect(a.undecidable).toBe(2); // the rejected quote and the split cell, kept and counted
    expect(a.humanAgreement.pattern).toEqual({ checked: 1, agree: 0, rate: 0 });
    expect(a.suppressed).toEqual(["pattern"]);
    expect(a.all!.rates.pattern).toBeUndefined();
    expect(a.all!.rates.duration).toMatchObject({ taste: { correct: 1 }, brandlore: { correct: 1 }, dembrandt: { correct: 0, abstain: 1 } });
    // Adjudicated sections also pair the first candidate with the reference, on the same cells.
    expect(a.all!.pairedWithReference!.duration).toMatchObject({ a: "brandlore", b: "taste", aCorrect: 1, bCorrect: 1 });
  });
  it("pools every field but keyframes separately, so coverage on keyframe names cannot carry the pooled rate", async () => {
    const { adjudication: a, agreement, lines } = await benchMotionIcons({ out, adjudicationDir: adjDir, iterations: 200 });
    const all = a.all!.rates.all, rest = a.all!.rates["all-but-keyframes"];
    const keyframes = a.all!.rates.keyframe?.brandlore.cells ?? 0;
    expect(rest.brandlore.cells).toBe(all.brandlore.cells - keyframes);
    expect(agreement.all.pairedWithReference).toBeUndefined();
    expect(lines.some((l) => /w = wrong, a = no claim/.test(l))).toBe(true);
  });
});

describe("compare --dimension tokens stays byte-identical", () => {
  // sha1 of brandlore-vs-taste.json for this fixture, written by compareProviders before motion and icons existed (comparedAt masked).
  // Was 6599c475f1a34fc3fdb6a5a7b2dbc78ddc864d75 before the Eras -> Brand Lore rename (2026-10-31): the one changed byte run is the
  // candidate name, "eras" -> "brandlore"; substituting it back reproduces the old hash exactly.
  const TOKENS_SHA1 = "7cc5f674ff00656f3f38ec6c55324f0c1007bb0f";
  const masked = (text: string) => createHash("sha1").update(text.replace(/"comparedAt": "[^"]*"/, '"comparedAt": "<time>"')).digest("hex");
  let out: string;
  const core = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), "brandlore-tok-"));
    const root = join(out, "example.test", "extract");
    const sig = { motion: motion({ patterns: { sticky_header: "present" }, medianMs: 120 }), icons: icons([fam([["h1"]])]) };
    await put(join(root, "taste", "2020-01.json"), rec("taste", "2020-01", { ...tokens(), ...sig }));
    await put(join(root, "brandlore", "2020-01.json"), rec("brandlore", "2020-01", { ...tokens({ accent: "#3060C0" }, "Other Grotesk"), ...sig }));
    await put(join(root, "taste", "2020-04.json"), rec("taste", "2020-04", { ...tokens({ surface: "#101010", text: "#F0F0F0" }), ...sig }));
    await put(join(root, "brandlore", "2020-04.json"), rec("brandlore", "2020-04", tokens({ surface: "#111111", text: "#EEEEEE", cta: undefined })));
  });
  afterAll(async () => { await rm(out, { recursive: true, force: true }); });
  const tokensFile = () => join(out, "example.test", "compare", "brandlore-vs-taste.json");
  it("writes the same bytes for brands that carry motion and icons", async () => {
    await compareProviders({ url: "https://example.test", out, reference: "taste", candidate: "brandlore" });
    expect(masked(await readFile(tokensFile(), "utf8"))).toBe(TOKENS_SHA1);
  });
  it("is what the CLI writes with no --dimension, and --dimension motion leaves the tokens file alone", async () => {
    await rm(join(out, "example.test", "compare"), { recursive: true, force: true });
    const run = (...args: string[]) => spawnSync(process.execPath, ["--import", "tsx", join(core, "src", "cli.ts"), "compare", "https://example.test", "--out", out, ...args], { cwd: core, encoding: "utf8" });
    const plain = run();
    expect(plain.status, plain.stderr).toBe(0);
    expect(masked(await readFile(tokensFile(), "utf8"))).toBe(TOKENS_SHA1);
    expect(existsSync(join(out, "example.test", "compare", "brandlore-vs-taste.motion.json"))).toBe(false);
    await rm(tokensFile());
    const m = run("--dimension", "motion");
    expect(m.status, m.stderr).toBe(0);
    expect(existsSync(join(out, "example.test", "compare", "brandlore-vs-taste.motion.json"))).toBe(true);
    expect(existsSync(tokensFile())).toBe(false);
  }, 30_000);
});
