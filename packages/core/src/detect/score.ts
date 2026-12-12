import { deltaE, fontKey, isNeutral, lightness, type BrandSystem } from "../extract/schema.js";
import { classifyFace, faceFor, faceLabel, sameTypeFace, serifSplit, type Face } from "../extract/typography.js";

export type Component = "type" | "primary" | "surface" | "text" | "cta" | "accent" | "shape" | "hero" | "logo" | "texture";

/** How much each component counts. Type, primary and logo carry the rebrand; accent is weak on purpose (Vercel rotates it). */
export const WEIGHTS: Record<Component, number> = { type: 0.26, primary: 0.19, surface: 0.12, text: 0.07, cta: 0.07, accent: 0.04, shape: 0.05, hero: 0.08, logo: 0.08, texture: 0.04 };

/**
 * Families that say nothing about which face a site uses: CSS generics, emoji and symbol fonts, and the fillers every
 * framework default stack carries (Tailwind's sans, serif and mono stacks, Bootstrap, GitHub's system stack,
 * Material's Roboto stack) and the operating-system CJK faces Japanese, Chinese and Korean stacks end on. A shared
 * stack made only of these is the framework's or the OS's, not the brand's (#3, #26).
 */
const STACK_FILLER = new Set([
  "sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded", "emoji", "math", "fangsong", "inherit", "initial",
  "-apple-system", "blinkmacsystemfont", "sf pro", "sf pro display", "sf pro text", "sf pro icons", "san francisco", "segoe ui", "roboto", "helvetica neue", "helvetica", "arial",
  "noto sans", "liberation sans", "oxygen", "oxygen-sans", "ubuntu", "cantarell", "fira sans", "droid sans", "georgia", "times", "times new roman", "courier new", "verdana", "tahoma",
  "trebuchet ms", "lucida grande", "lucida sans unicode", "cambria",
  "sfmono-regular", "sf mono", "menlo", "monaco", "consolas", "liberation mono", "courier",
  "meiryo", "meiryo ui", "メイリオ", "osaka", "apple sd gothic neo", "malgun gothic", "맑은 고딕", "simsun", "simhei", "宋体", "黑体", "stheiti", "heiti sc", "heiti tc",
]);
/** CJK system families by prefix, since stacks spell their weights and variants out (Hiragino Kaku Gothic ProN W3, PingFang SC, MS PGothic, 游ゴシック体). */
const CJK_SYSTEM = /^(hiragino|ヒラギノ|pingfang|microsoft (yahei|jhenghei)|微软雅黑|微軟正黑|yu ?gothic|yu ?mincho|游ゴシック|游明朝|ms (p|ui )?(gothic|mincho)|ms p?(ゴシック|明朝))/;
/** Stack entries are lower-cased by the caller; NFKC folds full-width spellings such as ＭＳ Ｐゴシック. */
const isFiller = (f: string) => { const n = f.normalize("NFKC").toLowerCase(); return STACK_FILLER.has(n) || CJK_SYSTEM.test(n) || /emoji|symbol/.test(n); };

/**
 * Two font specs are the same face when their keys match (and the classes do not put one on each side of the
 * serif line, #4), or when the first family differs but the identical fallback stack behind it carries at least one
 * distinctive family: a self-hosted rename keeps its own fallbacks, a framework default stack proves nothing (#3).
 */
export function sameFace(a: { family: string; cssFamily?: string }, b: { family: string; cssFamily?: string }): boolean {
  const tail = (f: { cssFamily?: string }) => (f.cssFamily ?? "").split(",").slice(1).map((x) => x.replace(/["']/g, "").trim().toLowerCase()).filter(Boolean);
  const sa = tail(a), sb = tail(b);
  if (fontKey(a.family) === fontKey(b.family)) return !serifSplit(classifyFace(a.family, sa.join(", ")).classification, classifyFace(b.family, sb.join(", ")).classification);
  if (!sa.length || sa.length !== sb.length || !sa.every((x, i) => x === sb[i])) return false;
  return sa.some((x) => !isFiller(x));
}

/**
 * Same face for one role. The font file decides first: two known files that differ under different names are two
 * faces, and the stack is never asked. Only when file identity is missing on a side does the spec comparison run.
 */
function roleSame(fa: Face | undefined, fb: Face | undefined, sa: { family: string; cssFamily?: string }, sb: { family: string; cssFamily?: string }): boolean {
  if (fa && fb) {
    if (sameTypeFace(fa, fb)) return true;
    if (fa.fileHash && fb.fileHash && fa.fileHash !== fb.fileHash && fa.key !== fb.key) return false;
  }
  return sameFace(sa, sb);
}

export function textureDelta(a: string[], b: string[]): number {
  const sa = new Set(a.map((x) => x.toLowerCase())), sb = new Set(b.map((x) => x.toLowerCase()));
  if (!sa.size && !sb.size) return 0;
  let inter = 0; for (const x of sa) if (sb.has(x)) inter++;
  return 1 - inter / (sa.size + sb.size - inter);
}
/** ΔE_OK at which a colour change counts as total (1.0). 0.25 is roughly navy to blurple. */
export const DELTA_E_FULL = 0.25;
/** Hero dHash bits at which the viewport counts as fully different. */
export const HERO_FULL_BITS = 32;

export interface PairScore {
  total: number;
  components: Record<Component, number>;
}

export interface Chip {
  component: Component;
  before: string;
  after: string;
  contribution: number;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/**
 * Colour change in 0..1. OKLab exaggerates lightness steps between near-blacks (#000000 vs #171717 reads as a
 * full change), so two neutrals are compared on lightness alone over a wider scale.
 */
const colourDelta = (a?: string, b?: string) => {
  if (!a || !b) return 0;
  if (isNeutral(a) && isNeutral(b)) return clamp01(Math.abs(lightness(a) - lightness(b)) / 0.6);
  return clamp01(deltaE(a, b) / DELTA_E_FULL);
};

/**
 * Type change in 0..1. With typography analysed on both sides the font file decides identity (a renamed
 * self-hosted file is the same face), and a change of classification (humanist → grotesk, sans → serif) counts
 * for more than a swap inside one class. Falls back to the heading/body specs when typography is missing.
 */
export function typeDelta(a: BrandSystem, b: BrandSystem): number {
  const ta = a.type.typography, tb = b.type.typography;
  const ha = faceFor(ta, "heading"), hb = faceFor(tb, "heading");
  const ba = faceFor(ta, "body"), bb = faceFor(tb, "body");
  const headingSame = roleSame(ha, hb, a.type.heading, b.type.heading);
  const bodySame = roleSame(ba, bb, a.type.body, b.type.body);
  const classKnown = (x?: { classification: string }) => x && x.classification !== "unknown" && x.classification !== "system";
  const headingClassChanged = classKnown(ha) && classKnown(hb) && ha!.classification !== hb!.classification;
  const bodyClassChanged = classKnown(ba) && classKnown(bb) && ba!.classification !== bb!.classification;
  if (!headingSame) return headingClassChanged || !ha || !hb ? 1 : TYPE_SAME_CLASS;
  if (!bodySame) return bodyClassChanged ? 0.7 : 0.6;
  return 0;
}
/** A heading face swap inside one classification (Circular → Cereal, both geometric) is a slightly smaller move than across classes. */
export const TYPE_SAME_CLASS = 0.9;

/** The extract stage's confidence in the primary: when it fell back to the ink colour ("monochrome"), a primary swing is half the evidence (#13). */
const monochromePrimary = (x: BrandSystem) => x.evidence?.primary_confidence === "monochrome";

export function pairScore(a: BrandSystem, b: BrandSystem, heroHamming?: number, logoChanged?: boolean): PairScore {
  const components: Record<Component, number> = {
    type: typeDelta(a, b),
    primary: colourDelta(a.colors.primary, b.colors.primary) * (monochromePrimary(a) || monochromePrimary(b) ? 0.5 : 1),
    surface: colourDelta(a.colors.surface, b.colors.surface),
    text: colourDelta(a.colors.text, b.colors.text),
    cta: colourDelta(a.colors.cta, b.colors.cta),
    accent: colourDelta(a.colors.accent, b.colors.accent),
    shape: a.shape.radius !== b.shape.radius && a.shape.radius !== "unknown" && b.shape.radius !== "unknown" ? 1 : Math.abs(a.elevation.shadowDepth - b.elevation.shadowDepth) / 3,
    hero: heroHamming === undefined ? 0 : clamp01(heroHamming / HERO_FULL_BITS),
    logo: logoChanged ? 1 : 0,
    texture: textureDelta(a.style.textures, b.style.textures),
  };
  let total = 0;
  for (const k of Object.keys(WEIGHTS) as Component[]) total += WEIGHTS[k] * components[k];
  return { total: +total.toFixed(4), components };
}

/** "Söhne (grotesk, self-hosted) 500 · 94 px", or the bare family when typography was not analysed. */
export function typeLabel(b: BrandSystem): string {
  const f = faceFor(b.type.typography, "heading");
  if (!f) return b.type.heading.family;
  const hero = b.type.typography?.scale.heroPx;
  return `${faceLabel(f)}${b.type.heading.weight ? ` ${b.type.heading.weight}` : ""}${hero ? ` · ${Math.round(hero)} px` : ""}`;
}

const radiusLabel = (b: BrandSystem) => (b.shape.radius === "full" ? "pill" : b.shape.radiusPx !== undefined ? `${Math.round(b.shape.radiusPx)} px` : b.shape.radius);

/** One component's display value, as a chip shows it (shared with lib/compare.ts). */
export function componentValue(brand: BrandSystem, c: Component): string {
  switch (c) {
    case "type": return typeLabel(brand);
    case "primary": case "surface": case "text": case "accent": return brand.colors[c];
    case "cta": return brand.colors.cta ?? "–";
    case "shape": return `${radiusLabel(brand)}, depth ${brand.elevation.shadowDepth}`;
    case "hero": return "viewport";
    case "logo": return brand.logo?.file ?? "–";
    case "texture": return brand.style.textures.join("+") || "none";
  }
}

/** The components that moved most, as before → after values a card can show. */
/** The body face as a type chip shows it, marked as the body: "Tiempos (serif, self-hosted) · body". */
function bodyLabel(b: BrandSystem): string {
  const f = faceFor(b.type.typography, "body");
  return f ? `${faceLabel(f)} · body` : `${b.type.body.family} · body`;
}
/** A type change names the role that moved: when the heading face held and the body face changed, the chip shows the body faces. */
export function typeChip(a: BrandSystem, b: BrandSystem): { before: string; after: string } {
  const ta = a.type.typography, tb = b.type.typography;
  const headingSame = roleSame(faceFor(ta, "heading"), faceFor(tb, "heading"), a.type.heading, b.type.heading);
  const bodySame = roleSame(faceFor(ta, "body"), faceFor(tb, "body"), a.type.body, b.type.body);
  return headingSame && !bodySame ? { before: bodyLabel(a), after: bodyLabel(b) } : { before: typeLabel(a), after: typeLabel(b) };
}

export function topChanges(a: BrandSystem, b: BrandSystem, score: PairScore, n = 3): Chip[] {
  return (Object.keys(WEIGHTS) as Component[])
    .map((c) => ({ component: c, ...(c === "type" ? typeChip(a, b) : { before: componentValue(a, c), after: componentValue(b, c) }), contribution: +(WEIGHTS[c] * score.components[c]).toFixed(4) }))
    .filter((x) => x.contribution > 0 && x.component !== "hero")
    .sort((x, y) => y.contribution - x.contribution)
    .slice(0, n);
}
