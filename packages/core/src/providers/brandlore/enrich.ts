/**
 * The deterministic layer on top of Dembrandt's tokens: typography faces, measured style features and the
 * rule-based style class. Pure given its inputs, so `extract --renormalise` rebuilds it from the cache.
 */
import type { BrandSystem } from "../../extract/schema.js";
import { analyseTypography, type Typography } from "../../extract/typography.js";
import { styleFeatures, type StyleFeatures } from "../../extract/stylefeatures.js";
import { classifyStyle, type StyleVerdict } from "../../extract/styleclass.js";
import { heroStats, paletteAreas } from "../../extract/hero.js";
import { isNeutral, lightness } from "../../extract/schema.js";
import { motionSignature } from "../../extract/motion.js";
import { iconSignature } from "../../extract/icons.js";
import type { CssSource } from "../../extract/signatures.js";
import type { IconProbe, MotionProbe } from "../../ingest/types.js";
import type { StyleIndexEntry } from "./bundle.js";

/** A colour must cover this much of the hero as a flat fill to be the accent; below it is a stray or a gradient stop. */
export const ACCENT_MIN_AREA = 0.01;

/**
 * Accent by rendered area: the chromatic colour, other than the primary, CTA, surface and text, that covers the
 * most of the hero as a flat fill. Element counts let a gradient stop or one badge win; area is what a viewer sees.
 */
export function accentByArea(brand: BrandSystem, areas: Record<string, number>): { accent: string; area: number } | undefined {
  const taken = new Set([brand.colors.primary, brand.colors.cta, brand.colors.surface, brand.colors.text].filter(Boolean) as string[]);
  const candidates = brand.colors.palette
    .filter((p) => !taken.has(p.hex) && !isNeutral(p.hex) && lightness(p.hex) > 0.2 && lightness(p.hex) < 0.92 && p.hex !== "#0000EE")
    .map((p) => ({ hex: p.hex, area: areas[p.hex] ?? 0 }))
    .filter((p) => p.area >= ACCENT_MIN_AREA)
    .sort((a, b) => b.area - a.area);
  return candidates[0] ? { accent: candidates[0].hex, area: candidates[0].area } : undefined;
}
import type { DembrandtResult } from "./dembrandt.js";

export interface EnrichContext {
  css: string[];
  /** styles/index.json in the order of `css` (index[i] names css[i]): the URLs let the signatures drop archive stylesheets. */
  index?: StyleIndexEntry[];
  html?: string;
  heroPng?: Buffer;
  /** facts.motionProbe and facts.iconProbe of the picked attempt; absent on months rendered before the probes. */
  probes?: { motion?: MotionProbe; icons?: IconProbe };
  /** Textures from the vision pass when it has already run (renormalise), so photo/illustration feed the class. */
  modelTextures?: string[];
}

export interface Enrichment { typography: Typography; features: StyleFeatures; verdict: StyleVerdict }

export function enrich(brand: BrandSystem, raw: DembrandtResult | undefined, ctx: EnrichContext): { brand: BrandSystem; enrichment: Enrichment } {
  const inline = ctx.html ? [...ctx.html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]) : [];
  const typography = analyseTypography(raw?.typography?.styles ?? [], [...ctx.css, ...inline]);
  const hero = ctx.heroPng ? heroStats(ctx.heroPng, brand.colors.surface) : undefined;
  let colors = brand.colors;
  let evidence = brand.evidence;
  if (ctx.heroPng) {
    const areas = paletteAreas(ctx.heroPng, brand.colors.palette.map((p) => p.hex));
    const palette = brand.colors.palette.map((p) => ({ ...p, area: areas[p.hex] }));
    const byArea = accentByArea({ ...brand, colors: { ...brand.colors, palette } }, areas);
    colors = { ...brand.colors, palette, accent: byArea?.accent ?? brand.colors.primary };
    evidence = { ...(brand.evidence ?? {}), accent_definition: byArea ? `largest flat chromatic area in the hero after the roles: ${(byArea.area * 100).toFixed(1)}%` : "no chromatic colour beyond the roles covers 1% of the hero; accent = primary" };
  }
  brand = { ...brand, colors, evidence };
  const features = styleFeatures({ brand, raw, css: ctx.css, html: ctx.html, typography, hero, modelTextures: ctx.modelTextures });
  const verdict = classifyStyle(features);
  const styleEvidence: Record<string, string> = verdict.abstained ? { style_rules: `abstained: ${verdict.abstained}` } : {};
  // Motion and icons: recorded and shown, never scored, and never written into style (textures is a scored component).
  // Each is attached only when its builder returns one, so a stub or a month it cannot read changes no record.
  const cssSources: CssSource[] = ctx.css.map((text, i) => ({ ...(ctx.index?.[i] ? { url: ctx.index[i].url, file: ctx.index[i].file } : {}), text }));
  const html = ctx.html ?? "";
  const logoMarkup = raw?.logo?.inline && raw.logo.markup ? raw.logo.markup : undefined;
  const motion = motionSignature({ raw, css: cssSources, html, probe: ctx.probes?.motion, ...(logoMarkup ? { logoSource: logoMarkup } : {}) });
  const icons = iconSignature({ html, css: cssSources, probe: ctx.probes?.icons, ...(brand.logo || logoMarkup ? { logo: { format: brand.logo?.format, source: brand.logo?.source, markup: logoMarkup } } : {}) });
  const next: BrandSystem = {
    ...brand,
    type: { ...brand.type, typography },
    style: { ...brand.style, primary: verdict.primary, scores: verdict.scores, drivers: verdict.drivers, tags: verdict.tags, features },
    evidence: { ...(brand.evidence ?? {}), ...styleEvidence },
    ...(motion ? { motion } : {}),
    ...(icons ? { icons } : {}),
  };
  return { brand: next, enrichment: { typography, features, verdict } };
}
