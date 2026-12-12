/**
 * Comparing two months, with the code detection uses: pairScore for the components, topChanges' display values for
 * the chips, and detection's own per-component thresholds for what was kept. Shared by the history file and, later,
 * the web, so a chip on screen and the score behind a boundary always describe the same pair.
 */
import { deltaE, type BrandSystem } from "../extract/schema.js";
import { CLUSTER_DELTA_E, hamming, logoChanged, type MonthBrand } from "../detect/eras.js";
import { componentValue, pairScore, typeChip, typeLabel, WEIGHTS, type Chip, type Component, type PairScore } from "../detect/score.js";

export const COLOUR_COMPONENTS = ["primary", "cta", "accent", "surface", "text"] as const;
export type ColourComponent = (typeof COLOUR_COMPONENTS)[number];
const isColour = (c: Component): c is ColourComponent => (COLOUR_COMPONENTS as readonly string[]).includes(c);

/** A chip with its ΔE_OK when the component is a colour. */
export interface CompareChip extends Chip { deltaE?: number }

export interface KeptItem { component: Component; value: string; deltaE?: number }

/** The score detection gives a pair of months: hero distance from the dHashes, the logo through its tiered identity. */
export function comparePair(a: MonthBrand, b: MonthBrand): PairScore {
  return pairScore(a.brand, b.brand, hamming(a.heroHash, b.heroHash), logoChanged(a, b));
}

const round = (x: number) => +x.toFixed(4);

/** Logo values show the source's basename, as detection relabels its chips. */
export function logoLabel(file: string, sources?: ReadonlyMap<string, string>): string {
  const src = sources?.get(file);
  return src ? src.split("?")[0].split("/").filter(Boolean).pop() ?? file : file;
}

/** One component's display value, relabelled like detection's chips. */
export function displayValue(brand: BrandSystem, c: Component, logoSources?: ReadonlyMap<string, string>): string {
  const v = componentValue(brand, c);
  return c === "logo" ? logoLabel(v, logoSources) : v;
}

/**
 * The top `n` changes of a pair under the score given (the boundary's own score, so contributions agree with it),
 * with display values and ΔE_OK. A component whose two display values read the same is a no-op on screen and is
 * left out before the top `n` are taken; the hero never gets a chip (it is the image itself).
 */
export function chipsForPair(a: BrandSystem, b: BrandSystem, score: PairScore, opts: { n?: number; logoSources?: ReadonlyMap<string, string> } = {}): CompareChip[] {
  return (Object.keys(WEIGHTS) as Component[])
    .filter((c) => c !== "hero")
    .map((c) => {
      const t = c === "type" ? typeChip(a, b) : null; // names the role that moved (heading, or the body when only it changed)
      const before = t ? t.before : displayValue(a, c, opts.logoSources), after = t ? t.after : displayValue(b, c, opts.logoSources);
      const chip: CompareChip = { component: c, before, after, contribution: round(WEIGHTS[c] * (score.components[c] ?? 0)) };
      if (isColour(c) && /^#/.test(before) && /^#/.test(after)) { const d = deltaE(before, after); if (Number.isFinite(d)) chip.deltaE = round(d); }
      return chip;
    })
    .filter((x) => x.contribution > 0 && x.before !== x.after)
    .sort((x, y) => y.contribution - x.contribution)
    .slice(0, opts.n ?? 3);
}

/**
 * What a pair kept, by detection's own thresholds: a colour role within the cluster radius representative() uses
 * (ΔE_OK 0.05) on both sides; type and shape at a component score of exactly 0; the logo only when both months carry
 * a logo identity in the same tier (never a favicon) and detection would not call it changed. A side without a value
 * is unknown, never kept.
 */
export function keptForPair(a: MonthBrand, b: MonthBrand, score: PairScore, logoSources?: ReadonlyMap<string, string>): KeptItem[] {
  const out: KeptItem[] = [];
  for (const c of COLOUR_COMPONENTS) {
    const x = a.brand.colors[c], y = b.brand.colors[c];
    if (!x || !y) continue;
    const d = deltaE(x, y);
    if (Number.isFinite(d) && d <= CLUSTER_DELTA_E) out.push({ component: c, value: y, deltaE: round(d) });
  }
  if (score.components.type === 0) out.push({ component: "type", value: typeLabel(b.brand) });
  if (score.components.shape === 0) out.push({ component: "shape", value: componentValue(b.brand, "shape") });
  const sameTier = a.logo && b.logo && a.logo.tier === b.logo.tier && a.logo.tier !== "favicon";
  if (sameTier && score.components.logo === 0 && !logoChanged(a, b) && b.brand.logo?.file) out.push({ component: "logo", value: logoLabel(b.brand.logo.file, logoSources) });
  return out;
}

/** Per-dimension distances of a pair: ΔE_OK per colour role (null when a side is missing) and the component scores. */
export function distances(a: MonthBrand, b: MonthBrand): { deltaE: Record<ColourComponent, number | null>; components: Record<Component, number> } {
  const de = {} as Record<ColourComponent, number | null>;
  for (const c of COLOUR_COMPONENTS) {
    const x = a.brand.colors[c], y = b.brand.colors[c];
    const d = x && y ? deltaE(x, y) : Number.NaN;
    de[c] = Number.isFinite(d) ? round(d) : null;
  }
  return { deltaE: de, components: comparePair(a, b).components };
}
