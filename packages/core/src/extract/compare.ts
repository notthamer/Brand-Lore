import { deltaE, fontKey, type BrandSystem } from "./schema.js";

export const COMPARE_THRESHOLDS = {
  /** ΔE_OK below which two role colours count as the same pick. */
  sameColor: 0.08,
  /** ΔE_OK within which a candidate palette entry is "covered" by the reference palette. */
  paletteCover: 0.1,
};

export interface MonthComparison {
  month: string;
  roles: Record<"primary" | "accent" | "surface" | "text", { ref: string; cand: string; deltaE: number; same: boolean }>;
  cta?: { ref: string; cand: string; deltaE: number; same: boolean };
  palette: { coverage: number; reverseCoverage: number };
  fonts: { heading: boolean; body: boolean; refHeading: string; candHeading: string; refBody: string; candBody: string };
  /** null when the reference did not report a radius. */
  radiusMatch: boolean | null;
  shadowDepthDiff: number;
  styleMatch: boolean | null;
  keywordJaccard: number | null;
  /** 0..1, the headline number: mean of role sameness, font matches, radius match and palette coverage. */
  score: number;
}

export interface Aggregate {
  months: number;
  roleSameRate: Record<"primary" | "accent" | "surface" | "text", number>;
  meanRoleDeltaE: Record<"primary" | "accent" | "surface" | "text", number>;
  headingMatchRate: number;
  bodyMatchRate: number;
  radiusMatchRate: number;
  meanPaletteCoverage: number;
  meanShadowDepthDiff: number;
  meanScore: number;
}

const ROLES = ["primary", "accent", "surface", "text"] as const;

export function paletteCoverage(ref: string[], cand: string[], t = COMPARE_THRESHOLDS.paletteCover): number {
  if (cand.length === 0) return 0;
  const covered = cand.filter((c) => ref.some((r) => deltaE(r, c) <= t)).length;
  return covered / cand.length;
}

export function jaccard(a: string[], b: string[]): number | null {
  const sa = new Set(a.map((s) => s.toLowerCase().trim()));
  const sb = new Set(b.map((s) => s.toLowerCase().trim()));
  if (sa.size === 0 && sb.size === 0) return null;
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  return inter / (sa.size + sb.size - inter);
}

export function compareMonth(month: string, ref: BrandSystem, cand: BrandSystem, t = COMPARE_THRESHOLDS): MonthComparison {
  const roles = {} as MonthComparison["roles"];
  for (const r of ROLES) {
    const d = deltaE(ref.colors[r], cand.colors[r]);
    roles[r] = { ref: ref.colors[r], cand: cand.colors[r], deltaE: +d.toFixed(4), same: d <= t.sameColor };
  }
  const cta = ref.colors.cta && cand.colors.cta ? (() => { const d = deltaE(ref.colors.cta!, cand.colors.cta!); return { ref: ref.colors.cta!, cand: cand.colors.cta!, deltaE: +d.toFixed(4), same: d <= t.sameColor }; })() : undefined;
  const refPal = ref.colors.palette.map((p) => p.hex);
  const candPal = cand.colors.palette.map((p) => p.hex);
  const fonts = {
    heading: fontKey(ref.type.heading.family) === fontKey(cand.type.heading.family),
    body: fontKey(ref.type.body.family) === fontKey(cand.type.body.family),
    refHeading: ref.type.heading.family, candHeading: cand.type.heading.family, refBody: ref.type.body.family, candBody: cand.type.body.family,
  };
  const radiusMatch = ref.shape.radius === "unknown" ? null : ref.shape.radius === cand.shape.radius;
  const palette = { coverage: +paletteCoverage(refPal, candPal, t.paletteCover).toFixed(3), reverseCoverage: +paletteCoverage(candPal, refPal, t.paletteCover).toFixed(3) };
  const parts = [...ROLES.map((r) => (roles[r].same ? 1 : 0)), fonts.heading ? 1 : 0, fonts.body ? 1 : 0, palette.coverage];
  if (radiusMatch !== null) parts.push(radiusMatch ? 1 : 0);
  return {
    month, roles, cta, palette, fonts, radiusMatch,
    shadowDepthDiff: Math.abs(ref.elevation.shadowDepth - cand.elevation.shadowDepth),
    styleMatch: ref.style.primary && cand.style.primary ? ref.style.primary.toLowerCase() === cand.style.primary.toLowerCase() : null,
    keywordJaccard: jaccard(ref.style.keywords, cand.style.keywords),
    score: +(parts.reduce((a, b) => a + b, 0) / parts.length).toFixed(3),
  };
}

export function aggregate(rows: MonthComparison[]): Aggregate {
  const n = rows.length || 1;
  const rate = (f: (r: MonthComparison) => boolean) => +(rows.filter(f).length / n).toFixed(3);
  const mean = (f: (r: MonthComparison) => number) => +(rows.reduce((a, r) => a + f(r), 0) / n).toFixed(3);
  const roleSameRate = {} as Aggregate["roleSameRate"];
  const meanRoleDeltaE = {} as Aggregate["meanRoleDeltaE"];
  for (const r of ROLES) { roleSameRate[r] = rate((x) => x.roles[r].same); meanRoleDeltaE[r] = mean((x) => x.roles[r].deltaE); }
  return {
    months: rows.length, roleSameRate, meanRoleDeltaE,
    headingMatchRate: rate((x) => x.fonts.heading), bodyMatchRate: rate((x) => x.fonts.body), radiusMatchRate: rate((x) => x.radiusMatch === true),
    meanPaletteCoverage: mean((x) => x.palette.coverage), meanShadowDepthDiff: mean((x) => x.shadowDepthDiff), meanScore: mean((x) => x.score),
  };
}

export function formatComparison(rows: MonthComparison[], agg: Aggregate, refName: string, candName: string): string[] {
  const lines = [`month    score  primary          cta              accent           surface          text             heading                 radius`];
  const cell = (r: MonthComparison["roles"]["primary"]) => `${r.same ? "=" : "≠"}${r.deltaE.toFixed(2)} ${r.cand}`;
  for (const r of rows) {
    lines.push(`${r.month}  ${r.score.toFixed(2)}   ${cell(r.roles.primary).padEnd(16)} ${(r.cta ? cell(r.cta) : "·").padEnd(16)} ${cell(r.roles.accent).padEnd(16)} ${cell(r.roles.surface).padEnd(16)} ${cell(r.roles.text).padEnd(16)} ${(r.fonts.heading ? "= " : "≠ ") + r.fonts.candHeading.slice(0, 20).padEnd(21)} ${r.radiusMatch === null ? "·" : r.radiusMatch ? "=" : "≠"}`);
  }
  lines.push(`${candName} vs ${refName} over ${agg.months} months: score ${agg.meanScore}, roles same primary ${agg.roleSameRate.primary} accent ${agg.roleSameRate.accent} surface ${agg.roleSameRate.surface} text ${agg.roleSameRate.text}, heading ${agg.headingMatchRate}, body ${agg.bodyMatchRate}, radius ${agg.radiusMatchRate}, palette coverage ${agg.meanPaletteCoverage}`);
  return lines;
}
