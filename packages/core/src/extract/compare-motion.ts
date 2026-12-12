/**
 * Motion and icon signatures compared between providers, and the pooled benchmark over every month that has the
 * reference (plan: "Benchmark: ours vs raw Dembrandt vs Taste"). Kept apart from compareMonth, whose headline token
 * score stays byte-identical. Agreement with Taste is a diagnostic; correctness comes from adjudicated verdicts in
 * eval/adjudication/<host>-<month>.json (rubric in eval/adjudication/rubric.md). Tolerances, the style table and the
 * metrics were fixed before any of our output existed and are not tuned on these months.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BrandStore } from "../ingest/store.js";
import { normaliseTarget } from "../util/slug.js";
import { log } from "../util/log.js";
import { bootstrapByGroup, mcnemarExact, seededSample, wilson, type BootstrapResult, type McNemarResult, type RateInterval } from "../util/stats.js";
import { tasteIconDetail, TASTE_UNMAPPED, type TasteIconFamilyDetail, type TasteResult } from "../providers/taste.js";
import { classifySvgStyle, familyStyle } from "./icons.js";
import { BASELINE_ICONS_UNCOVERED } from "../providers/brandlore/baseline.js";
import { MOTION_PATTERNS, type Bezier, type EasingFamily, type IconFamily, type IconFormat, type IconSignature, type IconStyle, type MotionPattern, type MotionSignature, type PatternState } from "./signatures.js";
import type { BrandSystem, MonthExtraction, ProviderName } from "./schema.js";

export type SignatureDimension = "motion" | "icons";

/** Fixed before the benchmark ran (plan, "Metrics"). */
export const SIGNATURE_TOLERANCES = {
  /** Typical hover duration: same when within this many ms. */
  typicalMs: 50,
  /** Easing curve: same when every control point is within this. */
  curvePoint: 0.05,
  /** Icon sizes: a size is matched by one within this many px. */
  sizePx: 2,
} as const;

const ratio = (num: number, den: number): number | null => (den > 0 ? +(num / den).toFixed(3) : null);

// ---------------------------------------------------------------- motion

export type PatternOutcome = "tp" | "fp" | "fn" | "tn" | "abstain" | "ref_not_measured";
export interface PatternCell { pattern: MotionPattern; ref: PatternState; cand: PatternState; outcome: PatternOutcome }

/** A pattern cell: a reference that did not measure excludes the cell (counted); a candidate that did not is an abstention. */
export function patternOutcome(ref: PatternState, cand: PatternState): PatternOutcome {
  if (ref === "not_measured") return "ref_not_measured";
  if (cand === "not_measured") return "abstain";
  if (ref === "present") return cand === "present" ? "tp" : "fn";
  return cand === "present" ? "fp" : "tn";
}

/** Largest per-control-point difference between two curves. */
export function curveDistance(a: Bezier, b: Bezier): number {
  return +Math.max(...a.map((v, i) => Math.abs(v - b[i]))).toFixed(4);
}

export interface MotionMonthComparison {
  month: string;
  patterns: PatternCell[];
  /** Typical hover duration (durations.medianMs); null fields are missing coverage, never a miss. */
  duration: { ref: number | null; cand: number | null; diffMs: number | null; within: boolean | null };
  easing: { ref: EasingFamily | null; cand: EasingFamily | null; familySame: boolean | null; refCurve: Bezier | null; candCurve: Bezier | null; maxPointDiff: number | null; curveWithin: boolean | null };
  /** Joined on the CSS name (the hash part of "hash (label)"); capped when a list holds fewer names than it declares. */
  keyframes: { ref: number; cand: number; matched: string[]; missed: string[]; extra: string[]; recall: number | null; jaccard: number | null; refCapped: boolean; candCapped: boolean };
  /** Reference and candidate strings the Taste mapping had no word for. */
  unmapped: { ref: string[]; cand: string[] };
}

const unmappedOf = (caveats: readonly string[]) => caveats.filter((c) => c.startsWith(TASTE_UNMAPPED)).map((c) => c.slice(TASTE_UNMAPPED.length).trim());

export function compareMotionMonth(month: string, ref: MotionSignature, cand: MotionSignature, t = SIGNATURE_TOLERANCES): MotionMonthComparison {
  const patterns = MOTION_PATTERNS.map((p) => {
    const r = ref.patterns[p]?.state ?? "not_measured", c = cand.patterns[p]?.state ?? "not_measured";
    return { pattern: p, ref: r, cand: c, outcome: patternOutcome(r, c) };
  });
  const rd = ref.durations.medianMs, cd = cand.durations.medianMs;
  const diffMs = rd !== null && cd !== null ? +(cd - rd).toFixed(3) : null;
  const rf = ref.easing.family, cf = cand.easing.family;
  const rc = ref.easing.curve, cc = cand.easing.curve;
  const maxPointDiff = rc && cc ? curveDistance(rc, cc) : null;
  const rn = new Set(ref.keyframes.names.map((k) => k.name)), cn = new Set(cand.keyframes.names.map((k) => k.name));
  const matched = [...rn].filter((n) => cn.has(n)).sort();
  const union = new Set([...rn, ...cn]);
  return {
    month,
    patterns,
    duration: { ref: rd, cand: cd, diffMs, within: diffMs === null ? null : Math.abs(diffMs) <= t.typicalMs },
    easing: { ref: rf, cand: cf, familySame: rf && cf ? rf === cf : null, refCurve: rc, candCurve: cc, maxPointDiff, curveWithin: maxPointDiff === null ? null : maxPointDiff <= t.curvePoint },
    keyframes: {
      ref: rn.size, cand: cn.size, matched,
      missed: [...rn].filter((n) => !cn.has(n)).sort(), extra: [...cn].filter((n) => !rn.has(n)).sort(),
      recall: rn.size ? +(matched.length / rn.size).toFixed(3) : null,
      jaccard: union.size ? +(matched.length / union.size).toFixed(3) : null,
      refCapped: ref.keyframes.names.length < ref.keyframes.declared, candCapped: cand.keyframes.names.length < cand.keyframes.declared,
    },
    unmapped: { ref: unmappedOf(ref.caveats), cand: unmappedOf(cand.caveats) },
  };
}

export interface PatternTally { tp: number; fp: number; fn: number; tn: number; abstain: number; refNotMeasured: number; precision: number | null; recall: number | null }

function tally(cells: PatternCell[]): PatternTally {
  const n = (o: PatternOutcome) => cells.filter((c) => c.outcome === o).length;
  const tp = n("tp"), fp = n("fp"), fn = n("fn");
  return { tp, fp, fn, tn: n("tn"), abstain: n("abstain"), refNotMeasured: n("ref_not_measured"), precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn) };
}

export interface MotionAggregate {
  months: number;
  patterns: Record<MotionPattern, PatternTally>;
  pooled: PatternTally;
  duration: { compared: number; within: number; rate: number | null; missingRef: number; missingCand: number };
  easing: { familyCompared: number; familySame: number; familyRate: number | null; curveCompared: number; curveWithin: number; curveRate: number | null; missingRef: number; missingCand: number };
  keyframes: { monthsWithRef: number; refNames: number; matched: number; pooledRecall: number | null; meanRecall: number | null; meanJaccard: number | null; cappedMonths: number };
  unmapped: number;
}

export function aggregateMotion(rows: MotionMonthComparison[]): MotionAggregate {
  const patterns = {} as Record<MotionPattern, PatternTally>;
  for (const p of MOTION_PATTERNS) patterns[p] = tally(rows.flatMap((r) => r.patterns.filter((c) => c.pattern === p)));
  const dur = rows.filter((r) => r.duration.within !== null);
  const fam = rows.filter((r) => r.easing.familySame !== null);
  const cur = rows.filter((r) => r.easing.curveWithin !== null);
  const kf = rows.filter((r) => r.keyframes.recall !== null);
  const jac = rows.filter((r) => r.keyframes.jaccard !== null);
  const refNames = kf.reduce((a, r) => a + r.keyframes.ref, 0), matched = kf.reduce((a, r) => a + r.keyframes.matched.length, 0);
  const mean = (xs: number[]) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(3) : null);
  return {
    months: rows.length,
    patterns,
    pooled: tally(rows.flatMap((r) => r.patterns)),
    duration: { compared: dur.length, within: dur.filter((r) => r.duration.within).length, rate: ratio(dur.filter((r) => r.duration.within).length, dur.length), missingRef: rows.filter((r) => r.duration.ref === null).length, missingCand: rows.filter((r) => r.duration.ref !== null && r.duration.cand === null).length },
    easing: {
      familyCompared: fam.length, familySame: fam.filter((r) => r.easing.familySame).length, familyRate: ratio(fam.filter((r) => r.easing.familySame).length, fam.length),
      curveCompared: cur.length, curveWithin: cur.filter((r) => r.easing.curveWithin).length, curveRate: ratio(cur.filter((r) => r.easing.curveWithin).length, cur.length),
      missingRef: rows.filter((r) => r.easing.ref === null).length, missingCand: rows.filter((r) => r.easing.ref !== null && r.easing.cand === null).length,
    },
    keyframes: { monthsWithRef: kf.length, refNames, matched, pooledRecall: ratio(matched, refNames), meanRecall: mean(kf.map((r) => r.keyframes.recall!)), meanJaccard: mean(jac.map((r) => r.keyframes.jaccard!)), cappedMonths: rows.filter((r) => r.keyframes.candCapped || r.keyframes.refCapped).length },
    unmapped: rows.reduce((a, r) => a + r.unmapped.ref.length + r.unmapped.cand.length, 0),
  };
}

// ---------------------------------------------------------------- icons

export interface IconPairing { ref: number; cand: number; via: "hash" | "firstPath"; overlap: number }

/**
 * Families paired one to one by shared glyph geometry: full svgGeometryHash first, then firstPathKey for the
 * families left, most shared glyphs first (ties by index). A family with no glyphs never pairs.
 */
export function alignFamilies(ref: readonly IconFamily[], cand: readonly IconFamily[]): IconPairing[] {
  const out: IconPairing[] = [];
  const usedR = new Set<number>(), usedC = new Set<number>();
  const pass = (via: IconPairing["via"], keys: (f: IconFamily) => Set<string>) => {
    const pairs: IconPairing[] = [];
    ref.forEach((r, i) => {
      if (usedR.has(i)) return;
      const rk = keys(r);
      cand.forEach((c, j) => {
        if (usedC.has(j)) return;
        let overlap = 0;
        for (const k of keys(c)) if (rk.has(k)) overlap++;
        if (overlap) pairs.push({ ref: i, cand: j, via, overlap });
      });
    });
    pairs.sort((a, b) => b.overlap - a.overlap || a.ref - b.ref || a.cand - b.cand);
    for (const p of pairs) if (!usedR.has(p.ref) && !usedC.has(p.cand)) { usedR.add(p.ref); usedC.add(p.cand); out.push(p); }
  };
  pass("hash", (f) => new Set(f.glyphs.map((g) => g.hash)));
  pass("firstPath", (f) => new Set(f.glyphs.map((g) => g.firstPath).filter((k): k is string => Boolean(k))));
  return out.sort((a, b) => a.ref - b.ref);
}

/** A family's style options: its style, plus the Taste table's second reading when the side is Taste. "unknown" is no claim. */
function styleOptions(f: IconFamily, detail?: TasteIconFamilyDetail): IconStyle[] {
  if (f.style === "unknown") return [];
  const second = detail && detail.reading !== "unmapped" ? detail.reading.second : undefined;
  return second && second !== f.style ? [f.style, second] : [f.style];
}

const FORMAT_CLASS: Readonly<Record<IconFormat, string>> = { "svg-inline": "svg", "svg-sprite": "svg", "icon-font": "icon-font", raster: "raster", "video-poster": "raster" };
const formatClasses = (sig: IconSignature) => [...new Set(sig.families.map((f) => FORMAT_CLASS[f.format]))].sort();
const libraryKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const libraries = (sig: IconSignature) => [...new Set(sig.families.filter((f) => f.format === "icon-font" && f.name).map((f) => libraryKey(f.name!)))].sort();
/**
 * A family count is expressed only by a signature that counts glyphs: the raw Dembrandt baseline names libraries,
 * not families (marked by its coverage caveat), and a family listed with no glyphs is a name, not a family.
 */
const familyCount = (sig: IconSignature): number | null => (sig.caveats.includes(BASELINE_ICONS_UNCOVERED) || sig.families.some((f) => f.count === 0) ? null : sig.families.length);
const sizesKnown = (f: IconFamily) => f.sizeSource !== "none" && f.sizes.length > 0;

export interface IconStyleCell { ref: IconStyle[]; cand: IconStyle[]; exact: boolean | null; lenient: boolean | null }
export interface IconPairComparison extends IconPairing {
  style: IconStyleCell;
  sizes: { ref: number[]; cand: number[]; matched: number; total: number } | null;
}
/** Our classifier on the Taste side's own svg_code, so a style disagreement can be told from an alignment miss. */
export interface VocabularyCell { family: number; label: string; taste: IconStyle[]; ours: IconStyle; exact: boolean | null; lenient: boolean | null; unmapped: boolean }

export interface IconMonthComparison {
  month: string;
  families: { ref: number | null; cand: number | null; diff: number | null };
  /** False when either side carries no glyph geometry, so alignment is missing coverage rather than a miss. */
  alignable: boolean;
  aligned: IconPairComparison[];
  unalignedRef: number[];
  unalignedCand: number[];
  vocabulary: VocabularyCell[] | null;
  format: { ref: string[]; cand: string[]; same: boolean; jaccard: number | null; dominantSame: boolean | null };
  /** Icon-font library names; null when either side names none. */
  library: { ref: string[]; cand: string[]; same: boolean | null };
  unmapped: { ref: string[]; cand: string[] };
}

export interface IconCompareOptions {
  /** Taste detail (raw labels and svg_code) for whichever side is Taste, index-aligned with its families. */
  refTaste?: TasteIconFamilyDetail[];
  candTaste?: TasteIconFamilyDetail[];
  /** Our per-glyph classifier and family vote (icons.ts); injectable for tests. */
  classify?: (svg: string) => IconStyle;
  familyVote?: (styles: IconStyle[]) => IconStyle;
  tolerances?: typeof SIGNATURE_TOLERANCES;
}

export function compareIconsMonth(month: string, ref: IconSignature, cand: IconSignature, opts: IconCompareOptions = {}): IconMonthComparison {
  const t = opts.tolerances ?? SIGNATURE_TOLERANCES;
  const classify = opts.classify ?? ((svg: string) => classifySvgStyle(svg));
  const vote = opts.familyVote ?? familyStyle;
  const alignable = ref.families.some((f) => f.glyphs.length) && cand.families.some((f) => f.glyphs.length);
  const pairs = alignable ? alignFamilies(ref.families, cand.families) : [];
  const aligned: IconPairComparison[] = pairs.map((p) => {
    const rf = ref.families[p.ref], cf = cand.families[p.cand];
    const ro = styleOptions(rf, opts.refTaste?.[p.ref]), co = styleOptions(cf, opts.candTaste?.[p.cand]);
    const both = ro.length > 0 && co.length > 0;
    const sizes = sizesKnown(rf) && sizesKnown(cf)
      ? { ref: rf.sizes, cand: cf.sizes, matched: rf.sizes.filter((s) => cf.sizes.some((c) => Math.abs(c - s) <= t.sizePx)).length, total: rf.sizes.length }
      : null;
    return { ...p, style: { ref: ro, cand: co, exact: both ? ro[0] === co[0] : null, lenient: both ? ro.some((s) => co.includes(s)) : null }, sizes };
  });
  const taste = opts.refTaste ?? opts.candTaste;
  const vocabulary = taste
    ? taste.map((d, i): VocabularyCell => {
      const tasteOpts = d.reading === "unmapped" ? [] : [d.reading.style, ...(d.reading.second ? [d.reading.second] : [])];
      const ours = vote(d.svgs.map((s) => classify(s)));
      const both = tasteOpts.length > 0 && ours !== "unknown";
      return { family: i, label: d.label, taste: tasteOpts, ours, exact: both ? ours === tasteOpts[0] : null, lenient: both ? tasteOpts.includes(ours) : null, unmapped: d.reading === "unmapped" };
    })
    : null;
  const rFormats = formatClasses(ref), cFormats = formatClasses(cand);
  const fUnion = new Set([...rFormats, ...cFormats]);
  const rDom = ref.dominant !== null ? FORMAT_CLASS[ref.families[ref.dominant].format] : null;
  const cDom = cand.dominant !== null ? FORMAT_CLASS[cand.families[cand.dominant].format] : null;
  const rLib = libraries(ref), cLib = libraries(cand);
  const rCount = familyCount(ref), cCount = familyCount(cand);
  return {
    month,
    families: { ref: rCount, cand: cCount, diff: rCount !== null && cCount !== null ? cCount - rCount : null },
    alignable,
    aligned,
    unalignedRef: alignable ? ref.families.map((_, i) => i).filter((i) => !pairs.some((p) => p.ref === i)) : [],
    unalignedCand: alignable ? cand.families.map((_, i) => i).filter((i) => !pairs.some((p) => p.cand === i)) : [],
    vocabulary,
    format: { ref: rFormats, cand: cFormats, same: rFormats.join() === cFormats.join(), jaccard: fUnion.size ? +(rFormats.filter((f) => cFormats.includes(f)).length / fUnion.size).toFixed(3) : null, dominantSame: rDom && cDom ? rDom === cDom : null },
    library: { ref: rLib, cand: cLib, same: rLib.length && cLib.length ? rLib.join() === cLib.join() : null },
    unmapped: { ref: unmappedOf(ref.caveats), cand: unmappedOf(cand.caveats) },
  };
}

export interface IconAggregate {
  months: number;
  alignment: { months: number; refFamilies: number; aligned: number; rate: number | null; byHash: number; byFirstPath: number };
  style: { compared: number; exact: number; lenient: number; exactRate: number | null; lenientRate: number | null; refNoClaim: number; candNoClaim: number };
  vocabulary: { compared: number; exact: number; lenient: number; exactRate: number | null; lenientRate: number | null; unmapped: number; oursUnknown: number };
  sizes: { pairs: number; refSizes: number; matched: number; rate: number | null };
  familyCount: { months: number; meanAbsDiff: number | null; missing: number };
  format: { months: number; same: number; rate: number | null; dominantCompared: number; dominantSame: number };
  library: { compared: number; same: number; rate: number | null };
}

export function aggregateIcons(rows: IconMonthComparison[]): IconAggregate {
  const al = rows.filter((r) => r.alignable);
  const pairs = rows.flatMap((r) => r.aligned);
  const styled = pairs.filter((p) => p.style.exact !== null);
  const voc = rows.flatMap((r) => r.vocabulary ?? []);
  const vocC = voc.filter((v) => v.exact !== null);
  const sized = pairs.filter((p) => p.sizes);
  const fc = rows.filter((r) => r.families.diff !== null);
  const dom = rows.filter((r) => r.format.dominantSame !== null);
  const lib = rows.filter((r) => r.library.same !== null);
  const refFamilies = al.reduce((a, r) => a + (r.unalignedRef.length + r.aligned.length), 0);
  return {
    months: rows.length,
    alignment: { months: al.length, refFamilies, aligned: pairs.length, rate: ratio(pairs.length, refFamilies), byHash: pairs.filter((p) => p.via === "hash").length, byFirstPath: pairs.filter((p) => p.via === "firstPath").length },
    style: { compared: styled.length, exact: styled.filter((p) => p.style.exact).length, lenient: styled.filter((p) => p.style.lenient).length, exactRate: ratio(styled.filter((p) => p.style.exact).length, styled.length), lenientRate: ratio(styled.filter((p) => p.style.lenient).length, styled.length), refNoClaim: pairs.filter((p) => !p.style.ref.length).length, candNoClaim: pairs.filter((p) => p.style.ref.length && !p.style.cand.length).length },
    vocabulary: { compared: vocC.length, exact: vocC.filter((v) => v.exact).length, lenient: vocC.filter((v) => v.lenient).length, exactRate: ratio(vocC.filter((v) => v.exact).length, vocC.length), lenientRate: ratio(vocC.filter((v) => v.lenient).length, vocC.length), unmapped: voc.filter((v) => v.unmapped).length, oursUnknown: voc.filter((v) => !v.unmapped && v.ours === "unknown").length },
    sizes: { pairs: sized.length, refSizes: sized.reduce((a, p) => a + p.sizes!.total, 0), matched: sized.reduce((a, p) => a + p.sizes!.matched, 0), rate: ratio(sized.reduce((a, p) => a + p.sizes!.matched, 0), sized.reduce((a, p) => a + p.sizes!.total, 0)) },
    familyCount: { months: fc.length, meanAbsDiff: fc.length ? +(fc.reduce((a, r) => a + Math.abs(r.families.diff!), 0) / fc.length).toFixed(3) : null, missing: rows.length - fc.length },
    format: { months: rows.length, same: rows.filter((r) => r.format.same).length, rate: ratio(rows.filter((r) => r.format.same).length, rows.length), dominantCompared: dom.length, dominantSame: dom.filter((r) => r.format.dominantSame).length },
    library: { compared: lib.length, same: lib.filter((r) => r.library.same).length, rate: ratio(lib.filter((r) => r.library.same).length, lib.length) },
  };
}

// ---------------------------------------------------------------- cells (adjudication and paired statistics)

export type CellField = "pattern" | "duration" | "easing-family" | "easing-curve" | "keyframe" | "icon-style" | "icon-size" | "icon-format" | "icon-family-count";
export const CELL_FIELDS: readonly CellField[] = ["pattern", "duration", "easing-family", "easing-curve", "keyframe", "icon-style", "icon-size", "icon-format", "icon-family-count"];
const FIELD_DIMENSION: Readonly<Record<CellField, SignatureDimension>> = { pattern: "motion", duration: "motion", "easing-family": "motion", "easing-curve": "motion", keyframe: "motion", "icon-style": "icons", "icon-size": "icons", "icon-format": "icons", "icon-family-count": "icons" };

/**
 * A claim as a value a verdict can be checked against: pattern "present"/"absent"; duration ms; easing family;
 * curve "x1,y1,x2,y2"; keyframe "present"; icon style options joined by "|" (a Taste second reading is a second
 * option); icon sizes joined by ","; formats joined by ","; family count. Null is no claim (an abstention).
 */
export type Claim = string | number | null;

export interface SignatureCell {
  /** Stable across providers and runs: "pattern:sticky_header", "keyframe:fadeIn", "icon-style:<glyph hash>". */
  id: string;
  field: CellField;
  /** The blind question a judge answers (rubric.md), with no claim and no provider name. */
  question: string;
  claims: Record<string, Claim>;
  /** For icon cells, the glyph that names the family: its geometry hash and first-path key. */
  glyph?: { hash: string; firstPath?: string };
}

/** The blind question per pattern; the rubric quotes these. */
export const PATTERN_QUESTIONS: Readonly<Record<MotionPattern, string>> = {
  hover_transform: "Does any link, button or card move, rotate or resize (a CSS transform) when the pointer hovers over it?",
  hover_lift: "Does any button or card rise when hovered (moves up, or gains a larger shadow)?",
  marquee: "Does a row of content (logos, text) scroll sideways continuously on its own, with no user input?",
  tab_switching: "Is there a set of at least two tabs that switches the content shown with them?",
  accordion: "Outside the navigation, is there a list of sections that expand and collapse when their heading is clicked?",
  video_background: "Does a muted video play on its own behind or as part of the first screen?",
  carousel: "Is there a slider or carousel of at least three slides arranged sideways?",
  sticky_header: "Does the page header stay pinned to the top of the window while the page scrolls down?",
  scroll_reveal: "Do at least three elements appear (fade or slide in) as they scroll into view?",
  parallax: "While scrolling, does a background or layer move at a different speed from the page (not on a timer)?",
};

export const FIELD_QUESTIONS: Readonly<Record<Exclude<CellField, "pattern" | "keyframe" | "icon-style" | "icon-size">, string>> = {
  duration: "When the pointer hovers the main links and buttons, how long do their transitions take, in milliseconds (the typical value)?",
  "easing-family": "Which timing function do most of the page's transitions use: ease, linear, ease-in, ease-out, ease-in-out, spring (overshoots), custom, or steps?",
  "easing-curve": "What are the four cubic-bezier control points of the commonest transition timing function?",
  "icon-format": "With which formats does the page draw its icons: inline SVG or SVG sprite (svg), icon font (icon-font), raster image or video poster (raster)?",
  "icon-family-count": "How many distinct icon families does the page use (sets of icons that share format, style and grid)?",
};

export interface ProviderSignatures { motion?: MotionSignature; icons?: IconSignature; taste?: TasteIconFamilyDetail[] }

const patternClaim = (s: PatternState | undefined): Claim => (s === "present" || s === "absent" ? s : null);
const curveClaim = (c: Bezier | null | undefined): Claim => (c ? c.join(",") : null);

/**
 * Icon families across providers grouped into one cluster per page family: two families join when they share a
 * glyph hash or a first-path key. A cluster is named by its smallest glyph hash, so the name does not depend on
 * provider order; each provider is represented by its first family in the cluster.
 */
function iconClusters(byProvider: Readonly<Record<string, ProviderSignatures>>, providers: string[]): { glyph: { hash: string; firstPath?: string }; members: Record<string, number> }[] {
  const nodes: { p: string; i: number; f: IconFamily }[] = [];
  for (const p of providers) (byProvider[p].icons?.families ?? []).forEach((f, i) => { if (f.glyphs.length) nodes.push({ p, i, f }); });
  const parent = nodes.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const owner = new Map<string, number>();
  nodes.forEach((n, k) => {
    for (const g of n.f.glyphs) for (const key of [`h:${g.hash}`, ...(g.firstPath ? [`p:${g.firstPath}`] : [])]) {
      const o = owner.get(key);
      if (o === undefined) owner.set(key, k); else parent[find(k)] = find(o);
    }
  });
  const groups = new Map<number, number[]>();
  nodes.forEach((_, k) => { const r = find(k); groups.set(r, [...(groups.get(r) ?? []), k]); });
  const out: { glyph: { hash: string; firstPath?: string }; members: Record<string, number> }[] = [];
  for (const ks of groups.values()) {
    const glyph = ks.flatMap((k) => nodes[k].f.glyphs).sort((a, b) => a.hash.localeCompare(b.hash))[0];
    const members: Record<string, number> = {};
    for (const k of ks) if (members[nodes[k].p] === undefined) members[nodes[k].p] = nodes[k].i;
    out.push({ glyph: { hash: glyph.hash, ...(glyph.firstPath ? { firstPath: glyph.firstPath } : {}) }, members });
  }
  return out.sort((a, b) => a.glyph.hash.localeCompare(b.glyph.hash));
}

/**
 * Every cell one month offers, with each provider's claim. Providers are read in name order, so cell ids do not
 * depend on which provider is the reference. Keyframe cells exist for every listed name; a provider that does not
 * list a name makes no claim about it (every list is partial or capped). Icon families are clustered across
 * providers by shared geometry (iconClusters), one style and one size cell per cluster.
 */
export function signatureCells(byProvider: Readonly<Record<string, ProviderSignatures>>): SignatureCell[] {
  const providers = Object.keys(byProvider).sort();
  const cells: SignatureCell[] = [];
  const claims = (f: (p: ProviderSignatures) => Claim) => Object.fromEntries(providers.map((p) => [p, f(byProvider[p])]));
  for (const pat of MOTION_PATTERNS) cells.push({ id: `pattern:${pat}`, field: "pattern", question: PATTERN_QUESTIONS[pat], claims: claims((s) => patternClaim(s.motion?.patterns[pat]?.state)) });
  cells.push({ id: "duration:typical", field: "duration", question: FIELD_QUESTIONS.duration, claims: claims((s) => s.motion?.durations.medianMs ?? null) });
  cells.push({ id: "easing:family", field: "easing-family", question: FIELD_QUESTIONS["easing-family"], claims: claims((s) => s.motion?.easing.family ?? null) });
  cells.push({ id: "easing:curve", field: "easing-curve", question: FIELD_QUESTIONS["easing-curve"], claims: claims((s) => curveClaim(s.motion?.easing.curve)) });
  const names = [...new Set(providers.flatMap((p) => byProvider[p].motion?.keyframes.names.map((k) => k.name) ?? []))].sort();
  for (const name of names) cells.push({ id: `keyframe:${name}`, field: "keyframe", question: `Is a @keyframes rule named "${name}" declared in the page's CSS?`, claims: claims((s) => (s.motion?.keyframes.names.some((k) => k.name === name) ? "present" : null)) });

  for (const { glyph: g, members } of iconClusters(byProvider, providers)) {
    const family = (p: string) => (members[p] === undefined ? undefined : byProvider[p].icons!.families[members[p]]);
    const style = (p: string): Claim => {
      const f = family(p);
      const opts = f ? styleOptions(f, byProvider[p].taste?.[members[p]]) : [];
      return opts.length ? opts.join("|") : null;
    };
    const size = (p: string): Claim => { const f = family(p); return f && sizesKnown(f) ? f.sizes.join(",") : null; };
    const by = (f: (p: string) => Claim) => Object.fromEntries(providers.map((p) => [p, f(p)]));
    cells.push({ id: `icon-style:${g.hash}`, field: "icon-style", question: `What is the style of the icon family that contains the glyph with geometry hash ${g.hash}: outline, filled, duotone, multicolour, mixed or illustrative?`, claims: by(style), glyph: g });
    cells.push({ id: `icon-size:${g.hash}`, field: "icon-size", question: `At what size in px is the icon family containing the glyph with geometry hash ${g.hash} usually rendered?`, claims: by(size), glyph: g });
  }
  cells.push({ id: "icon-format", field: "icon-format", question: FIELD_QUESTIONS["icon-format"], claims: claims((s) => (s.icons ? formatClasses(s.icons).join(",") || "none" : null)) });
  cells.push({ id: "icon-family-count", field: "icon-family-count", question: FIELD_QUESTIONS["icon-family-count"], claims: claims((s) => (s.icons ? familyCount(s.icons) : null)) });
  return cells;
}

const nums = (c: Claim) => String(c).split(",").map(Number).filter(Number.isFinite);

/** Two claims on one field say the same thing, within the field's tolerance. Null on either side is not a comparison. */
export function claimsAgree(field: CellField, a: Claim, b: Claim, t = SIGNATURE_TOLERANCES): boolean | null {
  if (a === null || b === null) return null;
  switch (field) {
    case "duration": return Math.abs(Number(a) - Number(b)) <= t.typicalMs;
    case "easing-curve": { const x = nums(a), y = nums(b); return x.length === 4 && y.length === 4 && curveDistance(x as Bezier, y as Bezier) <= t.curvePoint; }
    case "icon-style": { const x = String(a).split("|"), y = String(b).split("|"); return x.some((s) => y.includes(s)); }
    case "icon-size": { const x = nums(a), y = nums(b); return x.some((s) => y.some((v) => Math.abs(s - v) <= t.sizePx)); }
    case "icon-format": return String(a).split(",").sort().join() === String(b).split(",").sort().join();
    default: return String(a) === String(b);
  }
}

/** A claim against an adjudicated answer: the claim is right when it agrees with the answer; null when there is no claim. */
export const claimCorrect = (field: CellField, claim: Claim, answer: Claim, t = SIGNATURE_TOLERANCES) => claimsAgree(field, claim, answer, t);

/** Providers disagree when two claims do not agree, or (keyframes) one lists a name another with a list omits. */
export function cellDisagrees(cell: SignatureCell, withSignature: ReadonlySet<string> = new Set(Object.keys(cell.claims))): boolean {
  const claimed = Object.entries(cell.claims).filter(([, c]) => c !== null);
  if (cell.field === "keyframe") return claimed.length > 0 && [...withSignature].some((p) => cell.claims[p] === null);
  for (let i = 0; i < claimed.length; i++) for (let j = i + 1; j < claimed.length; j++) if (claimsAgree(cell.field, claimed[i][1], claimed[j][1]) === false) return true;
  return false;
}

export interface QueuedCell { host: string; month: string; id: string; field: CellField; question: string; glyph?: SignatureCell["glyph"]; reason: "disagreement" | "seeded-agreement"; humanSample: boolean }

/** Share of agreeing cells sent to the judges, and the human spot-check rule: max(15, 20%) of the queued cells. */
export const ADJUDICATION_SAMPLE = { agreeing: 0.1, humanMin: 15, humanShare: 0.2 } as const;

/**
 * The adjudication queue: every cell where providers disagree plus a seeded 10% of cells where they agree, and a
 * seeded human spot-check sample of max(15, 20%) of the queue. Cells no provider claims are left out. The queue
 * holds questions only; claims and provider names stay out of what judges see.
 */
export function adjudicationQueue(months: readonly { host: string; month: string; cells: SignatureCell[]; withSignature?: ReadonlySet<string> }[], seed: number | string): QueuedCell[] {
  const disagree: QueuedCell[] = [], agree: QueuedCell[] = [];
  for (const m of months) {
    for (const c of m.cells) {
      if (!Object.values(c.claims).some((v) => v !== null)) continue;
      const q = { host: m.host, month: m.month, id: c.id, field: c.field, question: c.question, ...(c.glyph ? { glyph: c.glyph } : {}), humanSample: false };
      if (cellDisagrees(c, m.withSignature)) disagree.push({ ...q, reason: "disagreement" });
      else agree.push({ ...q, reason: "seeded-agreement" });
    }
  }
  const queue = [...disagree, ...seededSample(agree, Math.ceil(agree.length * ADJUDICATION_SAMPLE.agreeing), `${seed}:agreeing`)];
  const key = (q: QueuedCell) => `${q.host}|${q.month}|${q.id}`;
  queue.sort((a, b) => key(a).localeCompare(key(b)));
  const human = new Set(seededSample(queue, Math.min(queue.length, Math.max(ADJUDICATION_SAMPLE.humanMin, Math.ceil(queue.length * ADJUDICATION_SAMPLE.humanShare))), `${seed}:human`).map(key));
  return queue.map((q) => ({ ...q, humanSample: human.has(key(q)) }));
}

// ---------------------------------------------------------------- adjudication store

/** Files a verdict may quote. Text files are checked for the quote; images and probes carry a region or their own output. */
export const EVIDENCE_TEXT_FILES = /^(?:page\.html|styles\/[^/]+\.css|dembrandt\.json)$/;
export const EVIDENCE_IMAGE_FILES = /^(?:hero\.png|full\.jpg)$/;

export interface VerdictEvidence { file: string; selector?: string; quote?: string; region?: string; probe?: { script: string; output: string } }
export interface JudgeVerdict { judge: string; answer: Claim | "undecidable"; evidence: VerdictEvidence[] }
export interface CellVerdict {
  /** "decided" with an answer, or "undecidable" after a third judge (kept and counted, never dropped). */
  status: "decided" | "undecidable";
  answer?: Claim;
  judges: JudgeVerdict[];
  /**
   * The user's blind spot-check, when the cell was in the human sample. agree is null on a cell the judges left
   * undecidable (nothing to agree with); such cells stay out of the agreement rate.
   */
  human?: { answer: Claim | "undecidable"; agree: boolean | null; labeller?: string; answeredAt?: string };
}
export interface AdjudicationFile { host: string; month: string; snapshotHash: string; rubricVersion: number; cells: Record<string, CellVerdict> }

export const RUBRIC_VERSION = 2;

/**
 * sha1 over the evidence files of a snapshot (page.html, styles/*, hero.png, full.jpg) by name and bytes, so a
 * verdict stays valid across provider changes and goes stale only when the evidence itself changes.
 */
export async function snapshotHash(monthDir: string): Promise<string | undefined> {
  const h = createHash("sha1");
  const styles = (await readdir(join(monthDir, "styles")).catch(() => [] as string[])).sort().map((f) => `styles/${f}`);
  let any = false;
  for (const f of ["page.html", "hero.png", "full.jpg", ...styles]) {
    const bytes = await readFile(join(monthDir, f)).catch(() => undefined);
    if (!bytes) continue;
    any = true;
    h.update(f).update("\0").update(bytes).update("\0");
  }
  return any ? h.digest("hex") : undefined;
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Quotes that cannot be found: a text-file quote must appear in that file (whitespace collapsed), a probe quote in
 * the probe's recorded output, an image needs a region; any other file is not allowed evidence.
 */
export function rejectedEvidence(verdict: CellVerdict, files: (file: string) => string | undefined): string[] {
  const bad: string[] = [];
  for (const j of verdict.judges) {
    for (const e of j.evidence ?? []) {
      const where = `${j.judge}: ${e.file}${e.selector ? ` ${e.selector}` : ""}`;
      if (e.probe) { if (!e.quote || !collapse(e.probe.output).includes(collapse(e.quote))) bad.push(`${where}: quote not in probe output`); continue; }
      if (EVIDENCE_IMAGE_FILES.test(e.file)) { if (!e.region) bad.push(`${where}: image evidence needs a region`); continue; }
      if (!EVIDENCE_TEXT_FILES.test(e.file)) { bad.push(`${where}: not allowed evidence`); continue; }
      const text = files(e.file);
      if (!e.quote || text === undefined || !collapse(text).includes(collapse(e.quote))) bad.push(`${where}: quote not found`);
    }
  }
  return bad;
}

// ---------------------------------------------------------------- runner: one brand, two providers

async function readJson<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { return undefined; }
}

async function okMonths(store: BrandStore, provider: string): Promise<string[]> {
  return (await readdir(store.extractDir(provider)).catch(() => [] as string[])).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 7)).sort();
}

async function tasteDetail(store: BrandStore, provider: string, month: string): Promise<TasteIconFamilyDetail[] | undefined> {
  if (provider !== "taste") return undefined;
  const raw = await readJson<TasteResult>(store.rawPath("taste", month));
  const icons = raw?.result?.design_system?.icons;
  return Array.isArray(icons) ? tasteIconDetail(icons) : undefined;
}

export interface SignatureComparisonFile<R, A> { reference: string; candidate: string; dimension: SignatureDimension; comparedAt: string; aggregate: A; months: R[]; notBuilt: { ref: string[]; cand: string[] } }

/** A comparison of one dimension for one brand, from the cached extractions; no provider is called. */
export async function compareSignatures(opts: { url: string; out?: string; reference: ProviderName; candidate: ProviderName; dimension: SignatureDimension; classify?: (svg: string) => IconStyle }): Promise<SignatureComparisonFile<MotionMonthComparison | IconMonthComparison, MotionAggregate | IconAggregate> & { file: string }> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const motionRows: MotionMonthComparison[] = [], iconRows: IconMonthComparison[] = [];
  const notBuilt = { ref: [] as string[], cand: [] as string[] };
  for (const month of await okMonths(store, opts.reference)) {
    const ref = await readJson<MonthExtraction>(store.extractPath(opts.reference, month));
    const cand = await readJson<MonthExtraction>(store.extractPath(opts.candidate, month));
    if (ref?.status !== "ok" || !ref.brand || cand?.status !== "ok" || !cand.brand) continue;
    const rs = ref.brand[opts.dimension], cs = cand.brand[opts.dimension];
    if (!rs) notBuilt.ref.push(month);
    if (!cs) notBuilt.cand.push(month);
    if (!rs || !cs) continue;
    if (opts.dimension === "motion") motionRows.push(compareMotionMonth(month, rs as MotionSignature, cs as MotionSignature));
    else iconRows.push(compareIconsMonth(month, rs as IconSignature, cs as IconSignature, { refTaste: await tasteDetail(store, opts.reference, month), candTaste: await tasteDetail(store, opts.candidate, month), classify: opts.classify }));
  }
  const months = opts.dimension === "motion" ? motionRows : iconRows;
  const aggregate = opts.dimension === "motion" ? aggregateMotion(motionRows) : aggregateIcons(iconRows);
  const body = { reference: opts.reference, candidate: opts.candidate, dimension: opts.dimension, comparedAt: new Date().toISOString(), aggregate, months, notBuilt };
  await mkdir(store.compareDir, { recursive: true });
  const file = join(store.compareDir, `${opts.candidate}-vs-${opts.reference}.${opts.dimension}.json`);
  await writeFile(file, JSON.stringify(body, null, 2));
  const lines = opts.dimension === "motion" ? formatMotion(aggregate as MotionAggregate, opts.reference, opts.candidate) : formatIcons(aggregate as IconAggregate, opts.reference, opts.candidate);
  for (const line of lines) log.info(line);
  if (notBuilt.ref.length || notBuilt.cand.length) log.warn(`${target.host} ${opts.dimension}: signature not built on ${opts.reference} ${notBuilt.ref.join(" ") || "-"}, ${opts.candidate} ${notBuilt.cand.join(" ") || "-"}; rebuild with brandlore extract --renormalise or brandlore baseline`);
  return { ...body, file };
}

const pct = (x: number | null) => (x === null ? "  -  " : `${(x * 100).toFixed(0).padStart(3)}%`);

export function formatMotion(a: MotionAggregate, ref: string, cand: string): string[] {
  const lines = [`pattern            tp  fp  fn  tn  abst  ref-nm  precision  recall`];
  for (const p of MOTION_PATTERNS) {
    const x = a.patterns[p];
    lines.push(`${p.padEnd(18)} ${String(x.tp).padStart(2)}  ${String(x.fp).padStart(2)}  ${String(x.fn).padStart(2)}  ${String(x.tn).padStart(2)}  ${String(x.abstain).padStart(4)}  ${String(x.refNotMeasured).padStart(6)}  ${pct(x.precision).padStart(9)}  ${pct(x.recall).padStart(6)}`);
  }
  lines.push(`${cand} vs ${ref} motion over ${a.months} months: patterns precision ${pct(a.pooled.precision)} recall ${pct(a.pooled.recall)} (${a.pooled.abstain} abstained, ${a.pooled.refNotMeasured} not measured by ${ref}); typical duration within ${SIGNATURE_TOLERANCES.typicalMs} ms ${a.duration.within}/${a.duration.compared}; easing family ${a.easing.familySame}/${a.easing.familyCompared}, curve ${a.easing.curveWithin}/${a.easing.curveCompared}; keyframe recall ${pct(a.keyframes.pooledRecall)} (${a.keyframes.matched}/${a.keyframes.refNames}), mean Jaccard ${a.keyframes.meanJaccard ?? "-"}`);
  return lines;
}

export function formatIcons(a: IconAggregate, ref: string, cand: string): string[] {
  return [
    `${cand} vs ${ref} icons over ${a.months} months: families aligned ${a.alignment.aligned}/${a.alignment.refFamilies} (${a.alignment.byHash} by hash, ${a.alignment.byFirstPath} by first path; ${a.alignment.months} months alignable)`,
    `  style exact ${a.style.exact}/${a.style.compared}, with second reading ${a.style.lenient}/${a.style.compared}; our classifier on ${ref === "taste" || cand === "taste" ? "Taste's" : "the reference's"} svg_code exact ${a.vocabulary.exact}/${a.vocabulary.compared}, lenient ${a.vocabulary.lenient}/${a.vocabulary.compared} (${a.vocabulary.unmapped} unmapped labels)`,
    `  sizes within ${SIGNATURE_TOLERANCES.sizePx} px ${a.sizes.matched}/${a.sizes.refSizes}; family count mean |diff| ${a.familyCount.meanAbsDiff ?? "-"} (${a.familyCount.missing} months not expressed); format same ${a.format.same}/${a.format.months}; library name ${a.library.same}/${a.library.compared}`,
  ];
}

// ---------------------------------------------------------------- bench: every month with the reference, pooled

export const BENCH_SEED = "eras-bench-motion-icons-v1";
export const BENCH_NOTE = "Development brands only, not a benchmark: these months informed the design, there is no held-out set, and agreement with Taste is a diagnostic, not correctness.";

export interface BenchMonth { host: string; month: string; reused: boolean; providers: string[]; snapshotHash?: string }

export interface PairedResult {
  a: string;
  b: string;
  cells: number;
  aCorrect: number;
  bCorrect: number;
  mcnemar: McNemarResult;
  /** Month-level bootstrap of (a correct - b correct) per cell. */
  bootstrap: BootstrapResult | null;
  verdict: string;
}

export interface FieldRates { cells: number; correct: number; wrong: number; abstain: number; interval: RateInterval | null }

export interface BenchSection {
  months: number;
  /** Per field, then "motion", "icons" and "all": each provider's rate with its Wilson interval. */
  rates: Record<string, Record<string, FieldRates>>;
  /** First two candidates, paired on the same cells. */
  paired: Record<string, PairedResult | null>;
  /** Adjudicated sections only: the first candidate paired with the reference on the same cells. */
  pairedWithReference?: Record<string, PairedResult | null>;
}

export interface BenchReport {
  kind: "bench-motion-icons";
  version: 1;
  note: string;
  generatedAt: string;
  seed: number | string;
  iterations: number;
  reference: string;
  candidates: string[];
  tolerances: typeof SIGNATURE_TOLERANCES;
  months: BenchMonth[];
  /** Per candidate, the per-dimension comparison against the reference, pooled with and without reused months. */
  comparisons: Record<string, { all: { motion: MotionAggregate; icons: IconAggregate }; excludingReused: { motion: MotionAggregate; icons: IconAggregate } }>;
  /** Agreement with the reference: diagnostic only. */
  agreement: { all: BenchSection; excludingReused: BenchSection };
  adjudication: {
    status: "pending" | "partial" | "complete";
    files: number;
    stale: string[];
    missing: string[];
    undecidable: number;
    rejectedEvidence: string[];
    /** Fields whose human spot-check agreement is under 85%: only the Taste comparison is reported for them. */
    suppressed: string[];
    humanAgreement: Record<string, { checked: number; agree: number; rate: number | null }>;
    all: BenchSection | null;
    excludingReused: BenchSection | null;
  };
}

/** Human spot-check agreement under which a field reports only the Taste comparison. */
export const HUMAN_AGREEMENT_MIN = 0.85;

interface ScoredCell { group: string; field: CellField; reused: boolean; scores: Record<string, boolean | null> }

/**
 * Pooled groups. "all-but-keyframes" was added after the first adjudicated run (post-hoc, see DECISIONS): keyframe
 * cells are over half the queue and no provider is wrong on them, so the "all" rate mostly measures coverage.
 */
const GROUPS: Readonly<Record<string, (f: CellField) => boolean>> = { motion: (f) => FIELD_DIMENSION[f] === "motion", icons: (f) => FIELD_DIMENSION[f] === "icons", all: () => true, "all-but-keyframes": (f) => f !== "keyframe" };

/**
 * Months a paired comparison needs before it can name a winner. A bootstrap over one month resamples that month
 * every time, so its interval has no width and any difference would read as "better" (added after the first
 * adjudicated run, post-hoc; see DECISIONS). Below this the verdict is "too few months".
 */
export const MIN_PAIRED_GROUPS = 5;

function pairResult(sel: ScoredCell[], a: string, b: string, seed: string, iterations: number): PairedResult {
  const ac = sel.filter((c) => c.scores[a] === true).length, bc = sel.filter((c) => c.scores[b] === true).length;
  const onlyA = sel.filter((c) => c.scores[a] === true && c.scores[b] !== true).length, onlyB = sel.filter((c) => c.scores[b] === true && c.scores[a] !== true).length;
  const boot = bootstrapByGroup(sel, (c) => c.group, (xs) => (xs.length ? xs.reduce((s, c) => s + (c.scores[a] === true ? 1 : 0) - (c.scores[b] === true ? 1 : 0), 0) / xs.length : undefined), { seed, iterations }) ?? null;
  const verdict = !boot || boot.groups < MIN_PAIRED_GROUPS ? "too few months" : boot.low > 0 ? `${a} better` : boot.high < 0 ? `${b} better` : "not distinguishable";
  return { a, b, cells: sel.length, aCorrect: ac, bCorrect: bc, mcnemar: mcnemarExact(onlyA, onlyB), bootstrap: boot, verdict };
}

function section(cells: ScoredCell[], providers: string[], pair: [string, string] | undefined, months: number, seed: number | string, iterations: number, referencePair?: [string, string]): BenchSection {
  const rates: BenchSection["rates"] = {};
  const paired: BenchSection["paired"] = {};
  const withReference: Record<string, PairedResult | null> = {};
  const keys = [...CELL_FIELDS, ...Object.keys(GROUPS)];
  for (const k of keys) {
    const sel = cells.filter((c) => (k in GROUPS ? GROUPS[k](c.field) : c.field === k));
    if (!sel.length) continue;
    rates[k] = {};
    for (const p of providers) {
      const correct = sel.filter((c) => c.scores[p] === true).length, wrong = sel.filter((c) => c.scores[p] === false).length;
      rates[k][p] = { cells: sel.length, correct, wrong, abstain: sel.length - correct - wrong, interval: wilson(correct, sel.length) ?? null };
    }
    // The first pair keeps its original seed so earlier reports reproduce; the reference pair gets its own.
    if (pair) paired[k] = pairResult(sel, pair[0], pair[1], `${seed}:${k}`, iterations);
    if (referencePair) withReference[k] = pairResult(sel, referencePair[0], referencePair[1], `${seed}:${k}:vs-reference`, iterations);
  }
  return { months, rates, paired, ...(referencePair ? { pairedWithReference: withReference } : {}) };
}

/**
 * Pool every month that has the reference, across every brand under `out`: the per-dimension comparisons for each
 * candidate (with and without months whose record was reused from another month), agreement with the reference per
 * cell with Wilson intervals, and the first two candidates paired (exact McNemar, month-level bootstrap; "better"
 * only when the interval excludes zero). Adjudicated verdicts, when present and not stale, are scored the same way
 * and fields below 85% human agreement are suppressed. Writes data/eval/bench-motion-icons.json and the blind
 * adjudication queue beside it. No provider is called.
 */
export async function benchMotionIcons(opts: { out?: string; reference?: ProviderName; candidates?: ProviderName[]; adjudicationDir?: string; seed?: number | string; iterations?: number; classify?: (svg: string) => IconStyle } = {}): Promise<BenchReport & { file: string; queueFile: string; lines: string[] }> {
  const out = opts.out ?? "data";
  const reference = opts.reference ?? "taste";
  const candidates = opts.candidates ?? ["brandlore", "dembrandt"];
  const seed = opts.seed ?? BENCH_SEED;
  const iterations = opts.iterations ?? 2000;
  const providers = [reference, ...candidates.filter((c) => c !== reference)];
  const months: BenchMonth[] = [];
  const motionRows: Record<string, { reused: boolean; row: MotionMonthComparison }[]> = {};
  const iconRows: Record<string, { reused: boolean; row: IconMonthComparison }[]> = {};
  const agreementCells: ScoredCell[] = [];
  const adjudicatedCells: ScoredCell[] = [];
  const queueInput: { host: string; month: string; cells: SignatureCell[]; withSignature: ReadonlySet<string> }[] = [];
  const adj: BenchReport["adjudication"] = { status: "pending", files: 0, stale: [], missing: [], undecidable: 0, rejectedEvidence: [], suppressed: [], humanAgreement: {}, all: null, excludingReused: null };
  const human: Record<string, { checked: number; agree: number }> = {};

  const hosts = (await readdir(out).catch(() => [] as string[])).filter((d) => d !== "eval").sort();
  for (const host of hosts) {
    const store = new BrandStore(join(out, host));
    for (const month of await okMonths(store, reference)) {
      const recs: Record<string, MonthExtraction | undefined> = {};
      for (const p of providers) recs[p] = await readJson<MonthExtraction>(store.extractPath(p, month));
      const refRec = recs[reference];
      if (refRec?.status !== "ok" || !refRec.brand) continue;
      const present = providers.filter((p) => recs[p]?.status === "ok" && recs[p]!.brand);
      const reused = present.some((p) => recs[p]!.source.kind === "reused");
      const sigs: Record<string, ProviderSignatures> = {};
      for (const p of present) {
        const b = recs[p]!.brand as BrandSystem;
        sigs[p] = { ...(b.motion ? { motion: b.motion } : {}), ...(b.icons ? { icons: b.icons } : {}), ...(p === "taste" ? { taste: await tasteDetail(store, p, month) } : {}) };
      }
      const hash = await snapshotHash(store.monthDir(month));
      months.push({ host, month, reused, providers: present, ...(hash ? { snapshotHash: hash } : {}) });
      const ref = sigs[reference];
      for (const c of candidates) {
        const cand = sigs[c];
        if (!cand) continue;
        if (ref.motion && cand.motion) (motionRows[c] ??= []).push({ reused, row: compareMotionMonth(`${host} ${month}`, ref.motion, cand.motion) });
        if (ref.icons && cand.icons) (iconRows[c] ??= []).push({ reused, row: compareIconsMonth(`${host} ${month}`, ref.icons, cand.icons, { refTaste: ref.taste, candTaste: cand.taste, classify: opts.classify }) });
      }
      const cells = signatureCells(sigs);
      const withSignature = (c: SignatureCell) => new Set(present.filter((p) => sigs[p][FIELD_DIMENSION[c.field]]));
      queueInput.push({ host, month, cells, withSignature: new Set(present.filter((p) => sigs[p].motion)) });
      const group = `${host} ${month}`;
      for (const cell of cells) {
        const truth = cell.claims[reference];
        if (truth === null || truth === undefined) continue;
        agreementCells.push({ group, field: cell.field, reused, scores: Object.fromEntries(candidates.map((p) => [p, withSignature(cell).has(p) ? claimsAgree(cell.field, cell.claims[p] ?? null, truth) : null])) });
      }
      // Adjudicated verdicts for this month, when the evidence they quote is still the evidence on disk.
      const verdictFile = join(opts.adjudicationDir ?? join("eval", "adjudication"), `${host}-${month}.json`);
      const verdicts = await readJson<AdjudicationFile>(verdictFile);
      if (!verdicts) { adj.missing.push(group); continue; }
      adj.files++;
      if (!hash || verdicts.snapshotHash !== hash) { adj.stale.push(group); continue; }
      const texts = new Map<string, string | undefined>();
      for (const f of new Set(Object.values(verdicts.cells).flatMap((v) => v.judges.flatMap((j) => (j.evidence ?? []).map((e) => e.file))))) {
        if (!EVIDENCE_TEXT_FILES.test(f)) continue;
        // dembrandt.json is the month's cached Dembrandt raw output (raw/brandlore/<month>.json).
        const brandloreSource = recs.brandlore?.source;
        const path = f === "dembrandt.json" ? store.rawPath("brandlore", brandloreSource?.kind === "reused" ? brandloreSource.from : month) : join(store.monthDir(month), f);
        texts.set(f, await readFile(path, "utf8").catch(() => undefined));
      }
      const fileText = (f: string) => texts.get(f);
      for (const cell of cells) {
        const v = verdicts.cells[cell.id];
        if (!v) continue;
        if (v.human && v.human.agree !== null) {
          const h = (human[cell.field] ??= { checked: 0, agree: 0 });
          h.checked++;
          if (v.human.agree) h.agree++;
        }
        const bad = rejectedEvidence(v, fileText);
        if (bad.length) { adj.rejectedEvidence.push(...bad.map((b) => `${group} ${cell.id} ${b}`)); adj.undecidable++; continue; }
        if (v.status !== "decided" || v.answer === undefined || v.answer === null) { adj.undecidable++; continue; }
        const answer = v.answer;
        adjudicatedCells.push({ group, field: cell.field, reused, scores: Object.fromEntries(providers.map((p) => [p, claimCorrect(cell.field, cell.claims[p] ?? null, answer)])) });
      }
    }
  }

  const pair = candidates.length >= 2 ? ([candidates[0], candidates[1]] as [string, string]) : undefined;
  const allMonths = months.length, freshMonths = months.filter((m) => !m.reused).length;
  const comparisons: BenchReport["comparisons"] = {};
  for (const c of candidates) {
    const mr = motionRows[c] ?? [], ir = iconRows[c] ?? [];
    comparisons[c] = {
      all: { motion: aggregateMotion(mr.map((r) => r.row)), icons: aggregateIcons(ir.map((r) => r.row)) },
      excludingReused: { motion: aggregateMotion(mr.filter((r) => !r.reused).map((r) => r.row)), icons: aggregateIcons(ir.filter((r) => !r.reused).map((r) => r.row)) },
    };
  }
  for (const [field, h] of Object.entries(human)) adj.humanAgreement[field] = { ...h, rate: ratio(h.agree, h.checked) };
  adj.suppressed = Object.entries(adj.humanAgreement).filter(([, h]) => h.rate !== null && h.rate < HUMAN_AGREEMENT_MIN).map(([f]) => f).sort();
  const kept = adjudicatedCells.filter((c) => !adj.suppressed.includes(c.field));
  if (adj.files) {
    adj.status = adj.missing.length || adj.stale.length ? "partial" : "complete";
    const refPair = candidates.length ? ([candidates[0], reference] as [string, string]) : undefined;
    adj.all = section(kept, providers, pair, allMonths, `${seed}:adjudicated`, iterations, refPair);
    adj.excludingReused = section(kept.filter((c) => !c.reused), providers, pair, freshMonths, `${seed}:adjudicated:fresh`, iterations, refPair);
  }
  const report: BenchReport = {
    kind: "bench-motion-icons", version: 1, note: BENCH_NOTE, generatedAt: new Date().toISOString(), seed, iterations, reference, candidates,
    tolerances: SIGNATURE_TOLERANCES, months, comparisons,
    agreement: {
      all: section(agreementCells, candidates, pair, allMonths, `${seed}:agreement`, iterations),
      excludingReused: section(agreementCells.filter((c) => !c.reused), candidates, pair, freshMonths, `${seed}:agreement:fresh`, iterations),
    },
    adjudication: adj,
  };
  const evalDir = join(out, "eval");
  await mkdir(evalDir, { recursive: true });
  const file = join(evalDir, "bench-motion-icons.json");
  await writeFile(file, JSON.stringify(report, null, 2));
  const queueFile = join(evalDir, "adjudication-queue.motion-icons.json");
  await writeFile(queueFile, JSON.stringify({ seed, rubricVersion: RUBRIC_VERSION, sample: ADJUDICATION_SAMPLE, cells: adjudicationQueue(queueInput, seed) }, null, 2));
  const lines = formatBench(report);
  for (const line of lines) log.info(line);
  return { ...report, file, queueFile, lines };
}

const interval = (r: FieldRates | undefined) => (r?.interval ? `${r.correct}/${r.cells} ${(r.interval.rate * 100).toFixed(0)}% [${(r.interval.low * 100).toFixed(0)}-${(r.interval.high * 100).toFixed(0)}]` : r ? `0/${r.cells}` : "-");

const counts = (r: FieldRates | undefined) => (r ? `${interval(r)} ${r.wrong}w ${r.abstain}a` : "-");
const diffText = (p: PairedResult | null | undefined) => (p?.bootstrap ? `${p.bootstrap.estimate >= 0 ? "+" : ""}${p.bootstrap.estimate.toFixed(2)} [${p.bootstrap.low.toFixed(2)}, ${p.bootstrap.high.toFixed(2)}]` : "-");

function sectionLines(title: string, s: BenchSection, providers: string[]): string[] {
  const withCounts = Boolean(s.pairedWithReference);
  const w = withCounts ? 30 : 22;
  const named = (m: Record<string, PairedResult | null>): [string, Record<string, PairedResult | null>] => {
    const first = Object.values(m).find(Boolean);
    return [first ? `${first.a} vs ${first.b}` : "paired difference", m];
  };
  const pairs = [named(s.paired), ...(s.pairedWithReference ? [named(s.pairedWithReference)] : [])];
  const head = pairs.map(([name]) => `${name} [95% CI]`.padEnd(26) + "  McNemar p  verdict".padEnd(34)).join(" ");
  const lines = [title + (withCounts ? " (each rate: right/cells, Wilson 95% CI, w = wrong, a = no claim)" : ""), `${"field".padEnd(18)} ${providers.map((p) => p.padEnd(w)).join(" ")} ${head}`];
  for (const [k, r] of Object.entries(s.rates)) {
    const cols = pairs.map(([, m]) => { const p = m[k]; return `${diffText(p).padEnd(26)} ${p ? p.mcnemar.pValue.toFixed(3).padStart(9) : "        -"}  ${(p?.verdict ?? "-").padEnd(22)}`; }).join(" ");
    lines.push(`${k.padEnd(18)} ${providers.map((x) => (withCounts ? counts(r[x]) : interval(r[x])).padEnd(w)).join(" ")} ${cols}`);
  }
  return lines;
}

export function formatBench(r: BenchReport): string[] {
  const reused = r.months.filter((m) => m.reused).map((m) => `${m.host} ${m.month}`);
  const lines = [`bench motion-icons: ${r.months.length} months with ${r.reference} across ${new Set(r.months.map((m) => m.host)).size} brands${reused.length ? `; reused records: ${reused.join(", ")}` : ""}`];
  lines.push(...sectionLines(`agreement with ${r.reference} (diagnostic), all months`, r.agreement.all, r.candidates));
  if (reused.length) lines.push(...sectionLines(`agreement with ${r.reference}, without reused months`, r.agreement.excludingReused, r.candidates));
  const a = r.adjudication;
  if (a.all) {
    lines.push(...sectionLines(`adjudicated correctness (${a.status}; ${a.undecidable} undecidable${a.suppressed.length ? `; suppressed below ${HUMAN_AGREEMENT_MIN * 100}% human agreement: ${a.suppressed.join(", ")}` : ""})`, a.all, [r.reference, ...r.candidates]));
    if (reused.length && a.excludingReused) lines.push(...sectionLines("adjudicated correctness, without reused months", a.excludingReused, [r.reference, ...r.candidates]));
  } else {
    lines.push(`adjudication pending: no verdict files yet (${a.missing.length} months to adjudicate; queue written beside the report)`);
  }
  if (a.stale.length) lines.push(`stale verdicts (snapshot changed): ${a.stale.join(", ")}`);
  lines.push(r.note);
  return lines;
}
