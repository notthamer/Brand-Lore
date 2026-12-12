import { describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildLabelFile, deriveLabel, DERIVE_LABEL_JS, renderContactSheet, type Derived, type Questions, type SheetMonth } from "../src/label/contactsheet.js";
import { buildMonthSet, dedupeColours, pickSwatchMonths, renderSwatches, seededShuffle, type ProviderBrand } from "../src/label/swatches.js";
import { atomicWrite, chooseOutputPath, saveLabelJson, type Existing, type Probe } from "../src/label/store.js";
import { resolveAsset } from "../src/label/server.js";
import { deltaE, type BrandSystem } from "../src/extract/schema.js";
import type { Labels } from "../src/detect/eval.js";

const tmp = () => mkdtemp(join(tmpdir(), "label-test-"));
const months = ["2019-01", "2019-04", "2019-07", "2019-10", "2020-01"];

describe("derived label", () => {
  it("is rebrand on a new logo or main colour, redesign on a new layout or face, no era on a photo swap", () => {
    const no = { logo: "no", colour: "no", typeface: "no" } as const;
    expect(deriveLabel({ ...no, logo: "yes", layout: "photo" })).toBe("rebrand");
    expect(deriveLabel({ ...no, colour: "yes", layout: "photo" })).toBe("rebrand");
    expect(deriveLabel({ ...no, layout: "layout" })).toBe("redesign");
    expect(deriveLabel({ ...no, typeface: "yes", layout: "unsure" })).toBe("redesign");
    expect(deriveLabel({ ...no, layout: "photo" })).toBe("no era");
    expect(deriveLabel({ logo: "unsure", colour: "unsure", layout: "unsure" })).toBe("unclear");
    expect(deriveLabel({})).toBe("unclear");
  });
  it("is the same rule in the page's script, on every combination of answers", () => {
    const js = new Function(`${DERIVE_LABEL_JS}; return deriveLabel;`)() as (q: Partial<Questions>) => Derived;
    const yn = [undefined, "yes", "no", "unsure"] as const;
    for (const logo of yn) for (const colour of yn) for (const typeface of yn) for (const layout of [undefined, "layout", "photo", "unsure"] as const) {
      const q = { logo, colour, typeface, layout };
      expect(js(q)).toBe(deriveLabel(q));
    }
  });
  it("files boundaries in rebrands, photo swaps and campaigns as negatives, in a shape the eval reads", () => {
    const file = buildLabelFile({
      marks: [
        { month: "2019-04", confidence: "sure", questions: { logo: "yes" } },
        { month: "2019-10", confidence: "likely", questions: { logo: "no", colour: "no", typeface: "no", layout: "photo" } },
        { month: "2020-01", questions: { logo: "no", colour: "no", layout: "layout" } },
        { month: "2019-01", confidence: "sure", questions: { logo: "yes" } }, // first month: no before, dropped
      ],
      campaigns: [{ month: "2019-07" }],
      broken: ["2019-07", "1999-01"],
    }, { host: "example.test", months, labeller: "ann", imageSet: { hash: "sha256:x", count: 5 }, labelledAt: "2026-10-31" });
    const asLabels: Labels = file; // compile-time: the eval's Labels type accepts the file
    expect(asLabels.rebrands.map((r) => r.month)).toEqual(["2019-04", "2020-01"]);
    expect(file.rebrands.map((r) => [r.derived, r.previous, r.confidence])).toEqual([["rebrand", "2019-01", "sure"], ["redesign", "2019-10", "unsure"]]);
    expect(file.notRebrands.map((n) => [n.month, n.kind])).toEqual([["2019-07", "campaign"], ["2019-10", "photo"]]);
    expect(file.eras).toEqual([{ start: "2019-01", end: "2019-01" }, { start: "2019-04", end: "2019-10", opening: "rebrand" }, { start: "2020-01", end: "2020-01", opening: "redesign" }]);
    expect(file.brokenMonths).toEqual(["2019-07"]);
    expect(file.coverage).toEqual({ from: "2019-01", to: "2020-01", step: "quarterly" });
    expect([file.method, file.labeller, file.imageSet.hash]).toEqual(["blind contact sheet", "ann", "sha256:x"]);
  });
});

describe("candidate de-duplication", () => {
  it("merges colours within ΔE_OK 0.02 into one swatch with both sources, keeps farther ones apart", () => {
    const [a, near, far] = ["#635BFF", "#655DFF", "#7A73FF"];
    expect(deltaE(a, near)).toBeLessThanOrEqual(0.02);
    expect(deltaE(a, near)).toBeGreaterThan(0);
    expect(deltaE(a, far)).toBeGreaterThan(0.02);
    const out = dedupeColours([{ hex: a, source: "p1:primary" }, { hex: near.toLowerCase(), source: "p2:primary" }, { hex: far, source: "p3:palette#1" }, { hex: "not a colour", source: "p4" }]);
    expect(out).toEqual([{ hex: a, sources: ["p1:primary", "p2:primary"] }, { hex: far, sources: ["p3:palette#1"] }]);
  });
});

const brand = (primary: string, cta: string, palette: { hex: string; name?: string }[], heading: string): BrandSystem => ({
  colors: { primary, cta, accent: primary, surface: "#FFFFFF", text: "#1A1A1A", palette },
  type: { heading: { family: heading }, body: { family: "Inter" } },
  shape: { radius: "small" }, elevation: { shadowDepth: 1, shadowLevels: 1 }, style: { primary: null, keywords: [], textures: [] },
});
const brands: ProviderBrand[] = [
  { provider: "brandlore", brand: brand("#0A66FF", "#00A86B", [{ hex: "#0A66FF" }, { hex: "#F4F4F5" }], "Plex Grotesk") },
  { provider: "dembrandt", brand: brand("#0A66FE", "#111111", [{ hex: "#FF5A1F", name: "accent" }], "Plex Grotesk") },
  { provider: "taste", brand: brand("#6B7280", "#00A86B", [{ hex: "#6B7280", name: "Zephyr Slate Signature" }], "Haas Display") },
];

describe("seeded shuffle and hidden provenance", () => {
  it("gives the same order for the same seed, a different one for another seed, and loses nothing", () => {
    const items = Array.from({ length: 12 }, (_, i) => i);
    const a = seededShuffle(items, "example.test:2019-04:primary");
    expect(seededShuffle(items, "example.test:2019-04:primary")).toEqual(a);
    expect(seededShuffle(items, "example.test:2019-04:cta")).not.toEqual(a);
    expect([...a].sort((x, y) => x - y)).toEqual(items);
    expect(pickSwatchMonths(months, 3, "example.test")).toEqual(pickSwatchMonths([...months].reverse(), 3, "example.test"));
    expect(buildMonthSet("example.test", "2019-04", "snapshots/2019-04/hero.png", brands)).toEqual(buildMonthSet("example.test", "2019-04", "snapshots/2019-04/hero.png", brands));
  });
  it("keeps provider names, palette names and sources out of the page while showing every candidate", () => {
    const set = buildMonthSet("example.test", "2019-04", "snapshots/2019-04/hero.png", brands);
    expect(set.roles.primary.flatMap((c) => c.sources)).toEqual(expect.arrayContaining(["brandlore:primary", "dembrandt:primary", "taste:primary"]));
    const html = renderSwatches({ host: "example.test", sets: [set], savePath: "/swatches" });
    expect(html).not.toMatch(/dembrandt|taste|\bbrand ?lore\b|\beras\b|sources|provenance|palette#|Zephyr/i);
    for (const c of [...set.roles.primary, ...set.palette]) expect(html).toContain(`"${c.hex}"`);
    expect(html).toContain("Haas Display");
  });
});

describe("contact sheet", () => {
  it("carries only months and screenshots, never detector output, even when the caller's objects hold some", () => {
    const leaky = months.map((month) => ({ month, src: `snapshots/${month}/hero.png`, eras: [{ start: month }], score: 0.91, changes: [{ component: "logo" }], verdict: "rebranded", changeType: "rebrand", openingScore: 0.5 })) as SheetMonth[];
    const html = renderContactSheet({ host: "example.test", months: leaky, savePath: "/sheet" });
    expect(html).not.toMatch(/\b(eras|score|changes|verdict|changeType|openingScore|openedBy|chips|confirmation)\b/i);
    expect(html).not.toContain("0.91");
    for (const m of months) expect(html).toContain(`snapshots/${m}/hero.png`);
  });
  it("serves only the heroes of shown months", () => {
    const allowed = new Set(["2019-04"]);
    expect(resolveAsset("/snapshots/2019-04/hero.png", allowed)).toBe("2019-04");
    for (const p of ["/snapshots/2019-07/hero.png", "/eras.json", "/extract/taste/2019-04.json", "/snapshots/2019-04/page.html", "/snapshots/../eras.json"]) expect(resolveAsset(p, allowed)).toBeNull();
  });
});

describe("label files", () => {
  const owned = (f: Record<string, unknown>) => f.labeller === "ann" && f.hash === "h1";
  const probeOf = (files: Record<string, Existing>): Probe => async (p) => files[p] ?? { state: "absent" };
  it("never replace another file: hand labels, another image set or an unreadable file push to the next name", async () => {
    const hand: Existing = { state: "json", value: { host: "example.test", rebrands: [] } };
    expect((await chooseOutputPath("L", "example.test", "ann", owned, probeOf({}))).path).toBe("L/example.test.json");
    expect((await chooseOutputPath("L", "example.test", "ann", owned, probeOf({ "L/example.test.json": hand }))).path).toBe("L/example.test.ann.json");
    const stale: Existing = { state: "json", value: { labeller: "ann", hash: "h0" } };
    expect((await chooseOutputPath("L", "example.test", "ann", owned, probeOf({ "L/example.test.json": hand, "L/example.test.ann.json": stale }))).path).toBe("L/example.test.ann.2.json");
    expect((await chooseOutputPath("L", "example.test", "ann", owned, probeOf({ "L/example.test.json": { state: "unreadable" } }))).path).toBe("L/example.test.ann.json");
    const mine = await chooseOutputPath("L", "example.test", "ann", owned, probeOf({ "L/example.test.json": { state: "json", value: { labeller: "ann", hash: "h1" } } }));
    expect(mine).toEqual({ path: "L/example.test.json", existing: { labeller: "ann", hash: "h1" } });
  });
  it("on disk: a hand file stays byte for byte, the labeller's own file is updated in place", async () => {
    const dir = await tmp();
    const handText = '{ "host": "example.test", "rebrands": [] }\n';
    await writeFile(join(dir, "example.test.json"), handText);
    const first = await saveLabelJson(dir, "example.test", "ann", owned, { labeller: "ann", hash: "h1", n: 1 });
    const second = await saveLabelJson(dir, "example.test", "ann", owned, { labeller: "ann", hash: "h1", n: 2 });
    expect(first).toBe(join(dir, "example.test.ann.json"));
    expect(second).toBe(first);
    expect(await readFile(join(dir, "example.test.json"), "utf8")).toBe(handText);
    expect(JSON.parse(await readFile(first, "utf8")).n).toBe(2);
  });
});

describe("atomic write", () => {
  it("leaves the old file whole and no temporary file when the write fails halfway", async () => {
    const dir = await tmp();
    const target = join(dir, "x.json");
    await writeFile(target, "old content");
    const halfThenFail = async (p: unknown, d: unknown) => { await writeFile(p as string, String(d).slice(0, 5)); throw new Error("disk full"); };
    await expect(atomicWrite(target, "new content, longer", { io: { writeFile: halfThenFail as never } })).rejects.toThrow("disk full");
    expect(await readFile(target, "utf8")).toBe("old content");
    expect(await readdir(dir)).toEqual(["x.json"]);
    await atomicWrite(target, "new content");
    expect(await readFile(target, "utf8")).toBe("new content");
    expect(await readdir(dir)).toEqual(["x.json"]);
  });
  it("refuses to replace an existing file when creating exclusively", async () => {
    const dir = await tmp();
    const target = join(dir, "x.json");
    await writeFile(target, "someone else's");
    await expect(atomicWrite(target, "mine", { exclusive: true })).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(target, "utf8")).toBe("someone else's");
    expect(await readdir(dir)).toEqual(["x.json"]);
  });
});
