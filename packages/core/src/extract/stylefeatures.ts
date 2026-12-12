/**
 * Deterministic style features: what can be measured about a page's design principles from its tokens, CSS,
 * markup and hero image, with no model. The style classes in styleclass.ts are signatures over these.
 */
import { chroma, contrastRatio, isNeutral, lightness, maxBlurPx, type BrandSystem, type RadiusBucket } from "./schema.js";
import type { Typography, FaceClass } from "./typography.js";
import type { PageReading } from "../providers/brandlore/reading.js";
import { durationStats } from "./motion.js";
import { converter, parse } from "culori";

const toOklch = converter("oklch");

export interface StyleFeatures {
  // colour
  paletteSize: number;
  /** Chromatic colours with ≥ 2% usage. */
  chromaticCount: number;
  /** Distinct 30° hue buckets: CSS colours with ≥ 2% usage, or the hero's pixels when they show more (imagery counts). */
  hueCount: number;
  cssHueCount: number;
  heroHueCount?: number;
  colourfulness?: number;
  maxChroma: number;
  meanChroma: number;
  surfaceLightness: number;
  /** The CSS surface is dark (OKLCH lightness < 0.4). Gates and the light rules read this alone. */
  darkSurface: boolean;
  /** The hero screenshot is mostly dark (≥ 60% dark pixels): a full-bleed photo or a dark band on a light page. Dark Mode Tech only, at half weight. */
  darkHero: boolean;
  contrast: number;
  oneAccent: boolean;
  primaryHue?: number;
  primaryChroma: number;
  // shape
  radius: RadiusBucket;
  radiusPx?: number;
  radiusVariety: number;
  hairlineBorders: number;
  thickBorders: number;
  // depth
  shadowDepth: number;
  shadowCount: number;
  insetShadows: number;
  hardShadows: number;
  backdropFilters: number;
  translucentSurfaces: number;
  // texture
  gradientCount: number;
  blurFilters: number;
  grain: boolean;
  glow: boolean;
  glass: boolean;
  // hero image
  inkCoverage?: number;
  composition?: string;
  gradientArea?: number;
  edgeShare?: number;
  darkShare?: number;
  spacingBase?: number;
  // imagery
  imageCount: number;
  photoShare: number;
  illustration: boolean;
  photo: boolean;
  // motion
  transitionCount: number;
  medianDurationMs?: number;
  // type
  headingClass: FaceClass | "unknown";
  headingFamily: string;
  bodyClass: FaceClass | "unknown";
  heroPx: number;
  scaleRatio: number;
  tracking: string;
  uppercaseLabels: number;
  monoLabels: boolean;
  weightContrast: number;
  headingWeight: number;
  variableFont: boolean;
}

export interface FeatureInput {
  brand: BrandSystem;
  raw?: PageReading;
  css?: string[];
  html?: string;
  typography?: Typography;
  hero?: { inkCoverage: number; composition: string; gradientArea?: number; edgeShare?: number; darkShare?: number; hueCount?: number; colourfulness?: number };
  /** Textures named by the vision pass, when it has run: photo, illustration, grain, glow, 3d … */
  modelTextures?: string[];
}

/** A hero whose sampled pixels are this often on hard edges, with almost no smooth ramp, is photography or dense imagery. */
export const BUSY_HERO_EDGE = 0.35;
export const BUSY_HERO_MAX_GRADIENT = 0.05;
/** Large webp/avif images count as photographs only when the hero shows at least this much edge: decorative glows and product shots ship in the same formats. */
export const MODERN_FORMAT_MIN_EDGE = 0.15;
const LARGE_IMAGE_PX = 800;

/**
 * Image references in the markup, wherever they sit: `<img src>`, `srcset` (img and `<picture>` sources), inline
 * `background-image: url()`, and the inner URL of optimiser wrappers (`/_next/image?url=`, Cloudinary `image/fetch`,
 * Imgix). Returned distinct, HTML-unescaped, with the requested width when the URL or descriptor says one.
 */
export function imageRefs(html: string): { url: string; width: number }[] {
  const out = new Map<string, number>();
  const add = (raw: string, width = 0) => {
    let u = raw.replace(/&amp;/g, "&").replace(/&quot;/g, "").replace(/^["'\s]+|["'\s]+$/g, "");
    if (!u || /^data:/i.test(u)) return;
    let w = width;
    for (const m of u.matchAll(/[?&](?:w|im_w|width)=(\d+)/g)) w = Math.max(w, Number(m[1]));
    const t = /\/w_(\d+)[,/]/.exec(u); if (t) w = Math.max(w, Number(t[1]));
    const inner = /[?&](?:url|src)=([^&]+)/.exec(u);
    if (inner) { try { u = decodeURIComponent(inner[1]); } catch { u = inner[1]; } }
    const fetched = /\/image\/fetch\/(?:[^/]*\/)?(https?:\/\/.+)$/i.exec(u); if (fetched) u = fetched[1];
    out.set(u, Math.max(out.get(u) ?? 0, w));
  };
  for (const m of html.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    const tag = m[0];
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag); if (src) add(src[1]);
    const data = /\bdata-src\s*=\s*["']([^"']+)["']/i.exec(tag); if (data) add(data[1]);
    const set = /\bsrcset\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (set) for (const part of set[1].split(",")) { const [u, d] = part.trim().split(/\s+/); if (u) add(u, d && /^\d+w$/.test(d) ? Number(d.slice(0, -1)) : 0); }
  }
  for (const m of html.matchAll(/background(?:-image)?\s*:\s*url\(([^)]+)\)/gi)) add(m[1]);
  return [...out].map(([url, width]) => ({ url, width }));
}

const isJpeg = (u: string) => /\.jpe?g(\?|#|$)/i.test(u) || /[?&](?:fm|format|f)=jpe?g\b|\/f_jpe?g[,/]/i.test(u);
const isModern = (u: string) => /\.(webp|avif)(\?|#|$)/i.test(u) || /[?&](?:fm|format|f)=(webp|avif)\b|\/f_(webp|avif)[,/]/i.test(u);

/**
 * Photo-shaped markup beyond `<img src="*.jpg">`: JPEG references through any path count (srcset, inline backgrounds,
 * optimiser and CDN URLs); large webp/avif references count only when the hero is visibly busy, because decorative
 * glows and product renders ship in the same formats as photographs; png and svg never count.
 */
export function photoMarkupSignals(html: string, heroEdgeShare = 0): number {
  const refs = imageRefs(html);
  const jpegs = refs.filter((r) => isJpeg(r.url)).length;
  const modern = heroEdgeShare >= MODERN_FORMAT_MIN_EDGE ? refs.filter((r) => isModern(r.url) && r.width >= LARGE_IMAGE_PX).length : 0;
  return jpegs + modern;
}

const hueOf = (hex: string): number | undefined => { const c = parse(hex); const h = c ? toOklch(c)?.h : undefined; return h === undefined || Number.isNaN(h) ? undefined : h; };
const count = (re: RegExp, texts: string[]) => texts.reduce((a, t) => a + (t.match(re)?.length ?? 0), 0);

export function styleFeatures(input: FeatureInput): StyleFeatures {
  const { brand, raw } = input;
  const css = input.css ?? [];
  const t = input.typography;
  const palette = brand.colors.palette;
  // Surface and text are roles, not accents: a navy ink has enough chroma to count otherwise.
  const chromatic = palette.filter((p) => !isNeutral(p.hex) && (p.share ?? 0) >= 0.02 && p.hex !== brand.colors.surface && p.hex !== brand.colors.text);
  const hues = new Set(chromatic.map((p) => Math.floor(((hueOf(p.hex) ?? 0) % 360) / 30)));
  const chromas = palette.map((p) => chroma(p.hex));
  const surfaceL = lightness(brand.colors.surface);
  const primaryC = chroma(brand.colors.primary);

  const radii = (raw?.borderRadius?.values ?? []).filter((v) => v.confidence !== "low" && (v.count ?? 0) >= 2);
  const radiusVariety = new Set(radii.map((v) => Math.round(v.numericValue ?? (parseFloat(String(v.value)) || 0)))).size;
  const borders = raw?.borders?.combinations ?? [];
  const hairline = borders.filter((b) => /^1px$/.test(b.width ?? "") && /solid/.test(b.style ?? "")).reduce((a, b) => a + (b.count ?? 0), 0);
  const thick = borders.filter((b) => /^([2-9]|\d{2})px$/.test(b.width ?? "") && /solid/.test(b.style ?? "")).reduce((a, b) => a + (b.count ?? 0), 0);

  const shadows = (raw?.shadows ?? []).map((s) => ({ css: s.shadow ?? "", n: s.count ?? 1 })).filter((s) => s.css && s.css !== "none");
  const inset = shadows.filter((s) => /inset/.test(s.css)).reduce((a, s) => a + s.n, 0);
  const hard = shadows.filter((s) => !/inset/.test(s.css) && maxBlurPx(s.css) === 0 && /\b[2-9]px\b|\b\d{2}px\b/.test(s.css)).reduce((a, s) => a + s.n, 0);

  const backdrop = count(/backdrop-filter\s*:\s*(?!none)/gi, css);
  const translucent = count(/background(?:-color)?\s*:\s*rgba\([^)]*,\s*0?\.[1-9]\d*\s*\)/gi, css);
  // Element usage from the page reading, never stylesheet inventory: a design system's CSS lists every gradient and
  // blur it can do, on every page, whether or not this page shows one.
  const gradientCount = raw?.gradients?.length ?? 0;
  const blur = count(/(?<!backdrop-)filter\s*:[^;]*blur\(/gi, css);
  const html = input.html ?? "";
  const textures = new Set((input.modelTextures ?? brand.style.textures ?? []).map((x) => x.toLowerCase()));
  const grain = /feTurbulence|noise\.(png|webp|jpg)|grain/i.test(html) || textures.has("grain") || textures.has("dither");
  const glow = textures.has("glow") || shadows.some((sh) => maxBlurPx(sh.css) >= 40 && /rgba?\((?!0,\s*0,\s*0)\d/.test(sh.css));
  const glass = textures.has("glass");

  const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
  const photos = imgs.filter((i) => /\.(jpe?g|webp|avif)\b/i.test(i)).length;
  const photoSignals = photoMarkupSignals(html, input.hero?.edgeShare ?? 0);
  // webp and avif carry product shots as often as photographs, and dense graphics are as edgy as photos, so photo
  // needs the vision pass, three JPEG references (img, srcset, inline background, optimiser or CDN URL), three large
  // modern-format images on a visibly busy hero, or a busy flat-lit hero on a page that does show images.
  const busyHero = (input.hero?.edgeShare ?? 0) >= BUSY_HERO_EDGE && (input.hero?.gradientArea ?? 1) < BUSY_HERO_MAX_GRADIENT && (imgs.length > 0 || photoSignals > 0);
  const photo = textures.has("photo") || photoSignals >= 3 || busyHero;
  const illustration = textures.has("illustration") || textures.has("3d");

  // The one motion definition (durationStats): distinct durations keep the motion-rich meaning (the page reading lists one
  // entry per distinct value), and the median is count-weighted with "0.08s" read as 80 ms, as insights reads it.
  const motion = durationStats(raw?.motion?.durations);
  const medianDurationMs = motion.medianMs ?? undefined;

  const textFaces = (t?.faces ?? []).filter((f) => f.classification !== "icon");
  const heading = textFaces.find((f) => f.roles.includes("heading")) ?? textFaces[0];
  const body = textFaces.find((f) => f.roles.includes("body")) ?? textFaces[0];
  const headingWeight = parseInt(brand.type.heading.weight ?? "400", 10) || 400;

  return {
    paletteSize: palette.length,
    chromaticCount: chromatic.length,
    // Hero hues count only when the hero is not photography: a listing grid of photos is not a four-hue brand.
    hueCount: photo ? hues.size : Math.max(hues.size, input.hero?.hueCount ?? 0),
    cssHueCount: hues.size,
    heroHueCount: input.hero?.hueCount,
    colourfulness: input.hero?.colourfulness,
    maxChroma: +(Math.max(0, ...chromas)).toFixed(3),
    meanChroma: +(chromas.length ? chromas.reduce((a, b) => a + b, 0) / chromas.length : 0).toFixed(3),
    surfaceLightness: +surfaceL.toFixed(3),
    darkSurface: surfaceL < 0.4,
    darkHero: (input.hero?.darkShare ?? 0) >= 0.6,
    contrast: contrastRatio(brand.colors.text, brand.colors.surface),
    oneAccent: chromatic.length === 1,
    primaryHue: hueOf(brand.colors.primary),
    primaryChroma: +primaryC.toFixed(3),
    radius: brand.shape.radius,
    radiusPx: brand.shape.radiusPx,
    radiusVariety,
    hairlineBorders: hairline,
    thickBorders: thick,
    shadowDepth: brand.elevation.shadowDepth,
    shadowCount: shadows.length,
    insetShadows: inset,
    hardShadows: hard,
    backdropFilters: backdrop,
    translucentSurfaces: translucent,
    gradientCount,
    blurFilters: blur,
    grain,
    glow,
    glass,
    inkCoverage: input.hero?.inkCoverage,
    composition: input.hero?.composition,
    gradientArea: input.hero?.gradientArea,
    edgeShare: input.hero?.edgeShare,
    darkShare: input.hero?.darkShare,
    spacingBase: raw?.spacing?.scaleType ? parseInt(String(raw.spacing.scaleType), 10) || undefined : undefined,
    imageCount: imgs.length,
    photoShare: imgs.length ? +(photos / imgs.length).toFixed(2) : 0,
    illustration,
    photo,
    transitionCount: motion.distinct,
    medianDurationMs,
    headingClass: heading?.classification ?? "unknown",
    headingFamily: heading?.family ?? brand.type.heading.family,
    bodyClass: body?.classification ?? "unknown",
    heroPx: t?.scale.heroPx ?? 0,
    scaleRatio: t?.scale.ratio ?? 0,
    tracking: t?.rhythm.headingTracking ?? "unknown",
    uppercaseLabels: t?.rhythm.uppercaseLabels ?? 0,
    monoLabels: t?.tags.includes("mono-labels") ?? false,
    weightContrast: t?.rhythm.weightContrast ?? 0,
    headingWeight,
    variableFont: t?.tags.includes("variable-font") ?? false,
  };
}
