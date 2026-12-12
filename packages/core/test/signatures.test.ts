import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { attachSignatureChanges, iconLabel, MIN_GLYPHS_FOR_SET, motionLabel, signatureDrift, signatureFieldLabel } from "../src/detect/signatures.js";
import { renderReview, signatureLine } from "../src/detect/review.js";
import { cadence, detectEras, type MonthBrand } from "../src/detect/eras.js";
import { WEIGHTS } from "../src/detect/score.js";
import { detectBrand, type ErasFile } from "../src/detect/run.js";
import type { BrandSystem } from "../src/extract/schema.js";
import { MOTION_PATTERNS, type IconFamily, type IconGlyph, type IconSignature, type MotionPattern, type MotionSignature, type MotionTempo, type EasingFamily, type HoverStyle, type PatternState, type PatternVerdict } from "../src/extract/signatures.js";

// Synthetic, brand-neutral signatures: every field the display reads is set explicitly.
const verdict = (state: PatternState): PatternVerdict => ({ state, confidence: state === "not_measured" ? null : "medium", evidence: state === "present" ? [{ source: "css", detail: "rule" }] : [] });
interface MotionSpec { tempo?: MotionTempo | null; medianMs?: number | null; family?: EasingFamily | null; hover?: HoverStyle | null; declared?: number; used?: number; patterns?: Partial<Record<MotionPattern, PatternState>> }
function motion(o: MotionSpec = {}): MotionSignature {
  const median = "medianMs" in o ? o.medianMs! : 200;
  return {
    version: 1,
    durations: { source: median === null ? "none" : "css", scale: median === null ? [] : [median], medianMs: median, p90Ms: median, tempo: "tempo" in o ? o.tempo! : "moderate", distinct: median === null ? 0 : 1, total: median === null ? 0 : 4 },
    easing: { family: "family" in o ? o.family! : "ease-out", curve: null, shares: {}, truncated: 0 },
    hover: { dominant: "hover" in o ? o.hover! : "colour", counts: { colour: 1, fade: 0, lift: 0, scale: 0, shadow: 0, underline: 0, transform: 0 } },
    keyframes: { declared: o.declared ?? 0, used: o.used ?? 0, names: [] },
    scrollDriven: 0,
    contexts: {},
    patterns: Object.fromEntries(MOTION_PATTERNS.map((p) => [p, verdict(o.patterns?.[p] ?? "absent")])) as Record<MotionPattern, PatternVerdict>,
    render: "measured",
    caveats: [],
  };
}
const glyphs = (prefix: string, n: number): IconGlyph[] => Array.from({ length: n }, (_, k) => ({ hash: `${prefix}h${k}`, firstPath: `${prefix}p${k}` }));
const family = (o: Partial<IconFamily> = {}): IconFamily => {
  const g = o.glyphs ?? glyphs("a", 4);
  return { format: "svg-inline", style: "outline", grid: 24, strokeWidth: 1.5, sizes: [16, 24], sizeSource: "attributes", colourMode: "currentColor", count: g.length * 2, distinct: g.length, ...o, glyphs: g };
};
const icons = (families: IconFamily[]): IconSignature => ({
  version: 1, families, dominant: families.length ? 0 : null,
  totals: { count: families.reduce((a, f) => a + f.count, 0), distinct: families.reduce((a, f) => a + f.distinct, 0), families: families.length },
  declaredUnused: [], excluded: { illustrations: 0, logos: 0, avatars: 0, archive: 0 }, render: "not_measured", caveats: [],
});
const signed = (m?: MotionSignature, i?: IconSignature) => ({ motion: m, icons: i });

describe("motionLabel and iconLabel", () => {
  it("names present patterns, marks not-measured ones with ? and leaves absent ones out", () => {
    const label = motionLabel(motion({ tempo: "fast", medianMs: 120, hover: "lift", declared: 5, used: 2, patterns: { marquee: "present", sticky_header: "not_measured", parallax: "not_measured", carousel: "absent" } }));
    expect(label).toBe("fast 120 ms · ease-out · hover lift · 2/5 keyframes · marquee · sticky header?, parallax?");
    expect(label).not.toContain("carousel");
  });
  it("reads a record that lacks a pattern as not measured, and says not built or no transitions", () => {
    const m = motion({ medianMs: null, tempo: null, family: null, hover: null });
    delete (m.patterns as Partial<Record<MotionPattern, PatternVerdict>>).accordion;
    expect(motionLabel(m)).toBe("no transitions · accordion?");
    expect(motionLabel(undefined)).toBe("not built");
    const none = motion({ patterns: Object.fromEntries(MOTION_PATTERNS.map((p) => [p, "not_measured"])) });
    expect(motionLabel(none)).toBe("moderate 200 ms · ease-out · hover colour · patterns?");
  });
  it("labels the dominant icon family, with ? for an unknown style", () => {
    expect(iconLabel(icons([family(), family({ format: "icon-font", glyphs: glyphs("f", 2) })]))).toBe("outline svg-inline 16/24 px, 8 glyphs (4 distinct) +1 family");
    expect(iconLabel(icons([family({ style: "unknown", sizes: [] })]))).toBe("style? svg-inline, 8 glyphs (4 distinct)");
    expect(iconLabel(icons([]))).toBe("no icons");
    expect(iconLabel(undefined)).toBe("not built");
  });
  it("falls back to the largest family when the dominant index is out of range", () => {
    const sig = { ...icons([family({ format: "raster", glyphs: glyphs("r", 1) }), family({ format: "svg-sprite" })]), dominant: 7 };
    expect(iconLabel(sig)).toMatch(/^outline svg-sprite/);
  });
});

describe("signatureDrift: display only, and not measured is never a change", () => {
  it("returns plain {field, before, after} records with no component or contribution", () => {
    const d = signatureDrift(signed(motion({ tempo: "fast", medianMs: 100 })), signed(motion({ tempo: "slow", medianMs: 500 })));
    expect(d).toEqual([{ field: "motion.tempo", before: "fast 100 ms", after: "slow 500 ms" }]);
    for (const c of d) expect(Object.keys(c).sort()).toEqual(["after", "before", "field"]);
  });
  it("reports a pattern only when both months measured it", () => {
    const a = motion({ patterns: { sticky_header: "present", scroll_reveal: "absent", marquee: "absent" } });
    const b = motion({ patterns: { sticky_header: "not_measured", scroll_reveal: "not_measured", marquee: "present" } });
    expect(signatureDrift(signed(a), signed(b))).toEqual([{ field: "motion.patterns.marquee", before: "absent", after: "present" }]);
    expect(signatureDrift(signed(b), signed(a))).toEqual([{ field: "motion.patterns.marquee", before: "present", after: "absent" }]);
  });
  it("compares easing and hover only when both sides have one, in a fixed order, motion before icons", () => {
    const a = motion({ family: "ease-out", hover: "colour", patterns: { hover_lift: "absent" } });
    const b = motion({ family: "spring", hover: "lift", patterns: { hover_lift: "present" } });
    const ia = icons([family()]), ib = icons([family({ style: "filled" })]);
    expect(signatureDrift(signed(a, ia), signed(b, ib)).map((c) => c.field)).toEqual(["motion.easing", "motion.hover", "motion.patterns.hover_lift", "icons.style"]);
    expect(signatureDrift(signed(motion({ family: null, hover: null })), signed(b)).map((c) => c.field)).toEqual(["motion.patterns.hover_lift"]);
  });
  it("is empty when either month has not built a signature", () => {
    expect(signatureDrift(signed(undefined, undefined), signed(motion({ tempo: "slow" }), icons([family()])))).toEqual([]);
    expect(signatureDrift(signed(motion(), undefined), signed(motion(), icons([])))).toEqual([]);
  });
  it("reports icons appearing, a new format and a new style, but not a style either side calls unknown", () => {
    expect(signatureDrift(signed(undefined, icons([])), signed(undefined, icons([family()])))).toEqual([{ field: "icons.presence", before: "none", after: "outline svg-inline" }]);
    const svg = icons([family()]);
    const poster = icons([family({ format: "video-poster", style: "illustrative", glyphs: glyphs("v", 3) })]);
    expect(signatureDrift(signed(undefined, svg), signed(undefined, poster))).toEqual([
      { field: "icons.format", before: "svg-inline", after: "video-poster" },
      { field: "icons.style", before: "outline", after: "illustrative" },
    ]);
    expect(signatureDrift(signed(undefined, svg), signed(undefined, icons([family({ style: "unknown" })])))).toEqual([]);
  });
  it(`calls a set redrawn only when both sides have ${MIN_GLYPHS_FOR_SET}+ complete SVG glyphs and share none by hash or first path`, () => {
    const before = icons([family({ glyphs: glyphs("a", 4) })]);
    expect(signatureDrift(signed(undefined, before), signed(undefined, icons([family({ glyphs: glyphs("b", 5) })])))).toEqual([{ field: "icons.glyphs", before: "4 distinct", after: "5 distinct, none shared" }]);
    // One glyph kept by full hash, or by first path alone, is the same set.
    expect(signatureDrift(signed(undefined, before), signed(undefined, icons([family({ glyphs: [...glyphs("b", 4), { hash: "ah0" }] })])))).toEqual([]);
    expect(signatureDrift(signed(undefined, before), signed(undefined, icons([family({ glyphs: [...glyphs("b", 4), { hash: "new", firstPath: "ap1" }] })])))).toEqual([]);
    // A capped list (fewer kept than distinct) cannot show that nothing is shared.
    expect(signatureDrift(signed(undefined, before), signed(undefined, icons([family({ glyphs: glyphs("b", 5), distinct: 40 })])))).toEqual([]);
    // Too few glyphs is a page detail, and raster families never join by URL hash.
    expect(signatureDrift(signed(undefined, before), signed(undefined, icons([family({ glyphs: glyphs("b", 2) })])))).toEqual([]);
    expect(signatureDrift(signed(undefined, icons([family({ format: "raster", glyphs: glyphs("a", 4) })])), signed(undefined, icons([family({ format: "raster", glyphs: glyphs("b", 4) })])))).toEqual([]);
  });
  it("names fields for a card", () => {
    expect(signatureFieldLabel("motion.patterns.sticky_header")).toBe("sticky header");
    expect(signatureFieldLabel("icons.format")).toBe("icon format");
  });
});

const brand = (heading: string, primary: string, sig: { motion?: MotionSignature; icons?: IconSignature } = {}): BrandSystem => ({
  colors: { primary, cta: primary, accent: primary, surface: "#FFFFFF", text: "#222222", palette: [{ hex: primary }] },
  type: { heading: { family: heading }, body: { family: heading } },
  shape: { radius: "small", radiusPx: 4 }, elevation: { shadowDepth: 1, shadowLevels: 2 }, style: { primary: null, keywords: [], textures: [] },
  ...sig,
});

describe("attachSignatureChanges: the boundary pair the card shows, nothing else changes", () => {
  const quiet = motion({ tempo: "moderate", patterns: { sticky_header: "not_measured" } });
  const lively = motion({ tempo: "fast", medianMs: 120, patterns: { marquee: "present", sticky_header: "not_measured" } });
  // The era's first month is lively; its later months drift back, so the representative would read differently.
  const series: MonthBrand[] = [
    { month: "2020-01", brand: brand("FaceA", "#3366CC", { motion: motion({ hover: "fade", patterns: { sticky_header: "not_measured" } }), icons: icons([family()]) }) },
    { month: "2020-04", brand: brand("FaceA", "#3366CC", { motion: quiet, icons: icons([family()]) }) },
    { month: "2020-07", brand: brand("FaceB", "#CC3366", { motion: lively, icons: icons([family({ style: "filled" })]) }) },
    { month: "2020-10", brand: brand("FaceB", "#CC3366", { motion: quiet, icons: icons([family()]) }) },
    { month: "2021-01", brand: brand("FaceB", "#CC3366", { motion: quiet, icons: icons([family()]) }) },
  ];
  const r = detectEras(series);
  it("compares the previous era's last month with this era's first month", () => {
    expect(r.eras.map((e) => e.start)).toEqual(["2020-01", "2020-07"]);
    const eras = attachSignatureChanges(r.eras, series);
    expect(eras[1].signatureChanges).toEqual([
      { field: "motion.tempo", before: "moderate 200 ms", after: "fast 120 ms" },
      { field: "motion.patterns.marquee", before: "absent", after: "present" },
      { field: "icons.style", before: "outline", after: "filled" },
    ]);
    expect(eras[1].signatureLabels?.before.motion).toBe("moderate 200 ms · ease-out · hover colour · sticky header?");
    expect(eras[1].signatureLabels?.after.motion).toBe("fast 120 ms · ease-out · hover colour · marquee · sticky header?");
    expect(eras[0].signatureChanges).toBeUndefined();
  });
  it("copies every other field, scores and chips included, and adds nothing when no month built a signature", () => {
    const eras = attachSignatureChanges(r.eras, series);
    eras.forEach((e, i) => { const { signatureChanges: _c, signatureLabels: _l, ...rest } = e; expect(rest).toEqual(r.eras[i]); });
    for (const chip of eras.flatMap((e) => e.changes)) expect(Object.keys(WEIGHTS)).toContain(chip.component);
    const bare = series.map((m) => ({ ...m, brand: { ...m.brand, motion: undefined, icons: undefined } }));
    expect(attachSignatureChanges(r.eras, bare)).toEqual(r.eras);
  });
  it("puts a muted, unscored line on each review card, ? for not measured, not built for old files", () => {
    const eras = attachSignatureChanges(r.eras, series);
    const file = { ...r, eras, host: "example.test", provider: "brandlore", detectedAt: "", step: "quarterly", weights: WEIGHTS, cadence: cadence(eras, "2021-01"), minor: [], brokenMonths: [], confirmation: { requested: 1, judged: 0, failed: 0 }, cost: { usd: 0, calls: 0 } } as ErasFile;
    const html = renderReview(file, (m) => `${m}.png`, false);
    expect(html).toContain('<p class="sig">motion / icons (not scored): tempo moderate 200 ms → fast 120 ms · marquee absent → present · icon style outline → filled<br>2020-04: motion moderate 200 ms · ease-out · hover colour · sticky header?; icons outline svg-inline 16/24 px, 8 glyphs (4 distinct)<br>2020-07: motion fast 120 ms');
    const old = renderReview({ ...file, eras: r.eras }, (m) => `${m}.png`, false);
    expect(old).toContain('<p class="sig">motion / icons (not scored): not built</p>');
    const still = attachSignatureChanges(r.eras, series.map((m) => ({ ...m, brand: { ...m.brand, motion: quiet, icons: icons([family()]) } })));
    expect(signatureLine(still[1], "2020-04")).toContain("motion / icons (not scored): no change<br>");
  });
});

describe("detectBrand writes signatureChanges into eras.json without touching the scores", () => {
  it("attaches the boundary pair's drift after settling, offline (no confirm, voice or insights)", async () => {
    const out = await mkdtemp(join(tmpdir(), "brandlore-sig-"));
    try {
      const quiet = motion({ patterns: { sticky_header: "not_measured" } });
      const months: [string, string, string, MotionSignature][] = [["2020-01", "FaceA", "#3366CC", quiet], ["2020-04", "FaceA", "#3366CC", quiet], ["2020-07", "FaceB", "#CC3366", motion({ tempo: "slow", medianMs: 500, patterns: { sticky_header: "not_measured" } })], ["2020-10", "FaceB", "#CC3366", quiet]];
      const dir = join(out, "example.test", "extract", "brandlore");
      await mkdir(dir, { recursive: true });
      for (const [month, face, primary, m] of months) {
        await writeFile(join(dir, `${month}.json`), JSON.stringify({ month, provider: "brandlore", status: "ok", source: { kind: "reused", from: "2020-01" }, fingerprint: { tokenHash: month, heroHash: "0".repeat(16) }, brand: brand(face, primary, { motion: m, icons: icons([family()]) }) }));
      }
      const file = await detectBrand({ url: "https://example.test", out, confirm: false, voice: false, insights: false });
      const stored = JSON.parse(await readFile(join(out, "example.test", "eras.json"), "utf8")) as ErasFile;
      expect(stored.eras.map((e) => e.start)).toEqual(["2020-01", "2020-07"]);
      expect(stored.eras[1].signatureChanges).toEqual([{ field: "motion.tempo", before: "moderate 200 ms", after: "slow 500 ms" }]);
      expect(stored.eras[1].signatureLabels?.after.motion).toBe("slow 500 ms · ease-out · hover colour · sticky header?");
      expect(file.eras[1].openingScore).toBe(stored.series.find((s) => s.month === "2020-07")!.score);
      for (const c of stored.eras[1].changes) expect(Object.keys(WEIGHTS)).toContain(c.component);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
