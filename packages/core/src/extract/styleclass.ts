/**
 * Rule-based style classes. Every class is a weighted signature over the measured features; each month gets a
 * score per class, the top class and the features that drove it. Names are Taste's vocabulary so the two agree
 * on words, and the model pass is only a confirmation.
 */
import type { StyleFeatures } from "./stylefeatures.js";

export type StyleClass =
  | "Swiss / International" | "Minimalism" | "Brutalism" | "Flat Design" | "Material Design" | "Corporate" | "Editorial"
  | "Gradient / Aurora" | "Glassmorphism" | "Neumorphism" | "Dark Mode Tech" | "Playful" | "Luxury" | "Y2K";

export interface StyleVerdict {
  /** The rule-based class, or null when the rules abstain (top under RULES_SURE or runner-up within ABSTAIN_MARGIN). */
  primary: StyleClass | null;
  /** The highest-scoring class, named even when the rules abstain. */
  top: StyleClass;
  /** 0..1 per class, every class present. */
  scores: Record<StyleClass, number>;
  /** The three strongest signals behind the top class, as short phrases. */
  drivers: string[];
  tags: string[];
  /** Why the rules abstained, when they did. */
  abstained?: string;
}

/** Below this top score the rules are unsure: the verdict abstains and a confident model class may take over. */
export const RULES_SURE = 0.65;
/** A runner-up this close to the top is a tie: the verdict abstains rather than pick one. */
export const ABSTAIN_MARGIN = 0.08;

type Rule = [label: string, weight: number, test: (f: StyleFeatures) => number];
const yes = (b: boolean | undefined) => (b ? 1 : 0);
const ramp = (x: number, lo: number, hi: number) => Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
const unknownOr = (f: StyleFeatures, v: number) => (f.headingClass === "unknown" ? 0.5 : v);

const grotesk = (f: StyleFeatures) => unknownOr(f, yes(f.headingClass === "sans-grotesk" || f.headingClass === "system"));
const humanist = (f: StyleFeatures) => unknownOr(f, yes(f.headingClass === "sans-humanist"));
const geometric = (f: StyleFeatures) => unknownOr(f, yes(f.headingClass === "sans-geometric"));
const serif = (f: StyleFeatures) => unknownOr(f, yes(f.headingClass === "serif" || f.headingClass === "slab"));
const flat = (f: StyleFeatures) => (f.shadowDepth === 0 ? 1 : f.shadowDepth === 1 ? 0.7 : 0);
const noGradient = (f: StyleFeatures) => ((f.gradientArea ?? 0) >= 0.08 ? 0 : f.gradientCount === 0 ? 1 : f.gradientCount <= 2 ? 0.4 : 0);
const gradientRich = (f: StyleFeatures) => Math.max(ramp(f.gradientCount, 1, 8), ramp(f.gradientArea ?? 0, 0.08, 0.3));
const gradientHero = (f: StyleFeatures) => ramp(f.gradientArea ?? 0, 0.08, 0.3);
const light = (f: StyleFeatures) => yes(!f.darkSurface);
const sparse = (f: StyleFeatures) => (f.inkCoverage === undefined ? 0.5 : 1 - ramp(f.inkCoverage, 0.25, 0.6));
const blueish = (f: StyleFeatures) => (f.primaryHue === undefined || f.primaryChroma < 0.04 ? 0 : yes(f.primaryHue >= 215 && f.primaryHue <= 275));
const goldish = (f: StyleFeatures) => (f.primaryHue === undefined ? 0 : yes(f.primaryHue >= 60 && f.primaryHue <= 100 && f.primaryChroma >= 0.05 && f.primaryChroma < 0.16));

export const SIGNATURES: Record<StyleClass, Rule[]> = {
  "Swiss / International": [
    ["grotesk headings", 0.25, grotesk],
    ["≤ 2 hues", 0.15, (f) => yes(f.hueCount <= 2)],
    ["flat surfaces", 0.15, flat],
    ["no gradients", 0.1, noGradient],
    ["tight tracking", 0.1, (f) => yes(f.tracking === "tight")],
    ["high contrast", 0.1, (f) => ramp(f.contrast, 7, 15)],
    ["large type scale", 0.1, (f) => ramp(f.scaleRatio, 2.5, 5)],
    ["no pill radius", 0.05, (f) => yes(f.radius !== "full")],
  ],
  "Minimalism": [
    ["≤ 1 chromatic colour", 0.2, (f) => yes(f.chromaticCount <= 1)],
    ["sparse viewport", 0.25, sparse],
    ["flat surfaces", 0.15, flat],
    ["no gradients", 0.1, noGradient],
    ["low chroma", 0.1, (f) => 1 - ramp(f.meanChroma, 0.03, 0.12)],
    ["few images", 0.1, (f) => yes(f.imageCount <= 4)],
    ["no photography", 0.1, (f) => yes(!f.photo)],
  ],
  "Brutalism": [
    ["no radius", 0.25, (f) => yes(f.radius === "none")],
    ["visible borders", 0.2, (f) => ramp(f.hairlineBorders + f.thickBorders * 2, 10, 60)],
    ["mono or system type", 0.2, (f) => unknownOr(f, yes(f.headingClass === "mono" || f.headingClass === "system" || f.bodyClass === "mono"))],
    ["hard or no shadows", 0.1, (f) => yes(f.hardShadows > 0 || f.shadowCount === 0)],
    ["uppercase labels", 0.15, (f) => ramp(f.uppercaseLabels, 1, 6)],
    ["very high contrast", 0.1, (f) => ramp(f.contrast, 10, 21)],
  ],
  "Flat Design": [
    ["flat surfaces", 0.25, flat],
    ["small or medium radius", 0.15, (f) => yes(f.radius === "small" || f.radius === "medium")],
    ["saturated accents", 0.2, (f) => ramp(f.maxChroma, 0.1, 0.22)],
    ["no gradients", 0.15, noGradient],
    ["illustration", 0.15, (f) => yes(f.illustration)],
    ["light surface", 0.1, light],
  ],
  "Material Design": [
    ["Roboto-like humanist sans", 0.35, (f) => (/roboto|google sans|product sans/i.test(f.headingFamily) ? 1 : humanist(f) * 0.5)],
    ["layered soft shadows", 0.25, (f) => (f.shadowDepth >= 2 ? ramp(f.shadowCount, 2, 6) : 0)],
    ["medium radius", 0.15, (f) => yes(f.radius === "medium")],
    ["saturated primary", 0.15, (f) => ramp(f.primaryChroma, 0.1, 0.2)],
    ["light surface", 0.1, light],
  ],
  "Corporate": [
    ["blue primary", 0.25, blueish],
    ["photography", 0.2, (f) => yes(f.photo)],
    ["light surface", 0.2, light],
    ["humanist or grotesk sans", 0.15, (f) => Math.max(humanist(f), grotesk(f))],
    ["soft shadows", 0.1, (f) => yes(f.shadowDepth >= 1 && f.shadowDepth <= 2)],
    ["small or medium radius", 0.05, (f) => yes(f.radius === "small" || f.radius === "medium")],
    ["≤ 2 hues", 0.05, (f) => yes(f.hueCount <= 2)],
  ],
  "Editorial": [
    ["serif headings", 0.4, serif],
    ["large type scale", 0.15, (f) => ramp(f.scaleRatio, 2.5, 5)],
    ["photography", 0.15, (f) => yes(f.photo)],
    ["generous whitespace", 0.1, sparse],
    ["≤ 2 hues", 0.1, (f) => yes(f.hueCount <= 2)],
    ["serif body", 0.1, (f) => yes(f.bodyClass === "serif")],
  ],
  "Gradient / Aurora": [
    ["gradient across the hero", 0.35, gradientHero],
    ["gradients on elements", 0.2, (f) => ramp(f.gradientCount, 0.5, 8)],
    ["≥ 3 hues", 0.15, (f) => ramp(f.hueCount, 2, 4)],
    ["glow", 0.15, (f) => yes(f.glow)],
    ["saturated colour", 0.15, (f) => ramp(f.maxChroma, 0.12, 0.25)],
  ],
  "Glassmorphism": [
    ["glass panels seen", 0.5, (f) => yes(f.glass)],
    ["backdrop-filter in CSS", 0.15, (f) => yes(f.backdropFilters > 0)],
    ["translucent surfaces", 0.1, (f) => ramp(f.translucentSurfaces, 1, 5)],
    ["soft deep shadows", 0.1, (f) => yes(f.shadowDepth >= 2)],
    ["gradients", 0.15, gradientRich],
  ],
  "Neumorphism": [
    ["inset shadows", 0.35, (f) => ramp(f.insetShadows, 1, 4)],
    ["light low-contrast surface", 0.3, (f) => yes(!f.darkSurface && f.contrast < 7)],
    ["≤ 1 hue", 0.15, (f) => yes(f.hueCount <= 1)],
    ["large radius", 0.2, (f) => yes(f.radius === "large" || f.radius === "full")],
  ],
  "Dark Mode Tech": [
    ["dark surface", 0.4, (f) => (f.darkSurface ? 1 : f.darkHero ? 0.5 : 0)],
    ["mono labels", 0.2, (f) => yes(f.monoLabels)],
    ["one accent", 0.15, (f) => yes(f.oneAccent || f.chromaticCount === 0)],
    ["glow or gradient accents", 0.15, (f) => yes(f.glow || f.gradientCount > 0)],
    ["grotesk type", 0.1, grotesk],
  ],
  "Playful": [
    ["≥ 3 hues", 0.3, (f) => ramp(f.hueCount, 2, 4)],
    ["pill or large radius", 0.2, (f) => yes(f.radius === "full" || f.radius === "large")],
    ["heavy headings", 0.15, (f) => ramp(f.headingWeight, 600, 800)],
    ["illustration", 0.2, (f) => yes(f.illustration)],
    ["colourful viewport", 0.15, (f) => Math.max(ramp(f.meanChroma, 0.06, 0.15), ramp(f.colourfulness ?? 0, 0.1, 0.3))],
  ],
  "Luxury": [
    ["serif or display headings", 0.3, (f) => unknownOr(f, yes(f.headingClass === "serif" || f.headingClass === "display"))],
    ["black or ivory surface, low chroma", 0.2, (f) => yes((f.surfaceLightness < 0.25 || f.surfaceLightness > 0.95) && f.meanChroma < 0.06)],
    ["gold or muted accent", 0.2, (f) => Math.max(goldish(f), yes(f.primaryChroma < 0.08 && f.chromaticCount <= 1) * 0.6)],
    ["generous whitespace", 0.15, sparse],
    ["uppercase or wide-tracked labels", 0.15, (f) => Math.max(ramp(f.uppercaseLabels, 1, 6), yes(f.tracking === "wide"))],
  ],
  "Y2K": [
    ["display or pixel face", 0.3, (f) => unknownOr(f, yes(f.headingClass === "display"))],
    ["clashing saturated hues", 0.3, (f) => (f.hueCount >= 3 ? ramp(f.maxChroma, 0.18, 0.3) : 0)],
    ["hard shadows or thick borders", 0.2, (f) => yes(f.hardShadows > 0 || f.thickBorders >= 5)],
    ["chrome gradients", 0.2, gradientRich],
  ],
};

export const STYLE_CLASSES = Object.keys(SIGNATURES) as StyleClass[];

/** Multipliers for classes that do not exist on the other kind of surface: a dark tech page is never Corporate. */
const GATES: Partial<Record<StyleClass, (f: StyleFeatures) => number>> = {
  "Corporate": (f) => (f.darkSurface ? 0.6 : 1),
  "Material Design": (f) => (f.darkSurface ? 0.7 : 1),
  "Neumorphism": (f) => (f.darkSurface ? 0.6 : 1),
  "Flat Design": (f) => (f.darkSurface ? 0.8 : 1),
  "Dark Mode Tech": (f) => (f.darkSurface ? 1 : 0.3),
};

export function classifyStyle(f: StyleFeatures): StyleVerdict {
  const scores = {} as Record<StyleClass, number>;
  const fired: Record<StyleClass, { label: string; value: number }[]> = {} as never;
  for (const cls of STYLE_CLASSES) {
    const rules = SIGNATURES[cls];
    const wsum = rules.reduce((a, r) => a + r[1], 0);
    let s = 0;
    fired[cls] = [];
    for (const [label, w, test] of rules) {
      const v = Math.max(0, Math.min(1, test(f)));
      s += w * v;
      if (v >= 0.5) fired[cls].push({ label, value: w * v });
    }
    scores[cls] = +((s / wsum) * (GATES[cls]?.(f) ?? 1)).toFixed(3);
  }
  const ranked = [...STYLE_CLASSES].sort((a, b) => scores[b] - scores[a]);
  const top = ranked[0];
  const runnerUp = ranked[1];
  const drivers = fired[top].sort((a, b) => b.value - a.value).slice(0, 3).map((d) => d.label);
  const abstained = scores[top] < RULES_SURE ? `top ${top} ${scores[top]} < ${RULES_SURE}`
    : scores[top] - scores[runnerUp] < ABSTAIN_MARGIN ? `${top} ${scores[top]} and ${runnerUp} ${scores[runnerUp]} within ${ABSTAIN_MARGIN}` : undefined;
  return { primary: abstained ? null : top, top, scores, drivers, tags: styleTags(f), ...(abstained ? { abstained } : {}) };
}

/** Trend-engine tags: cheap, independent of the class. */
export function styleTags(f: StyleFeatures): string[] {
  const tags: string[] = [];
  if (f.darkSurface) tags.push("dark-mode");
  if (f.gradientCount >= 2 || (f.gradientArea ?? 0) >= 0.15) tags.push("gradient");
  if (f.glow) tags.push("glow");
  if (f.grain) tags.push("grain");
  if (f.glass) tags.push("glass");
  if (f.illustration) tags.push("illustrated");
  if (f.photo) tags.push("photo-led");
  if (f.heroPx >= 72) tags.push("big-type-hero");
  if (f.headingClass === "serif" || f.headingClass === "slab") tags.push("serif-revival");
  if (f.monoLabels) tags.push("mono-labels");
  if (f.radius === "full") tags.push("pill-buttons");
  if (f.hairlineBorders >= 20) tags.push("hairline-borders");
  if (f.shadowDepth === 0 && f.gradientCount === 0) tags.push("flat");
  if (f.inkCoverage !== undefined && f.inkCoverage < 0.25) tags.push("whitespace");
  if (f.transitionCount >= 10) tags.push("motion-rich");
  return tags;
}

/** Top-n classes by score. */
export function topStyles(scores: Record<string, number>, n = 2): string[] {
  return Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}
