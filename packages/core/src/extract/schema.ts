import { converter, differenceEuclidean, formatHex, parse } from "culori";
import type { Typography } from "./typography.js";
import type { StyleFeatures } from "./stylefeatures.js";
import type { IconSignature, MotionSignature } from "./signatures.js";

export type RadiusBucket = "none" | "small" | "medium" | "large" | "full" | "unknown";
export type ShadowDepth = 0 | 1 | 2 | 3;
/** "brandlore-archive" is our provider pointed at the archive playback instead of the local bundle, kept apart so a check never overwrites real results. */
export type ProviderName = "taste" | "brandlore" | "brandlore-archive" | "dembrandt";

export interface FontSpec {
  family: string;
  cssFamily?: string;
  weight?: string;
}

export interface PaletteEntry {
  hex: string;
  name?: string;
  /** Pixel or usage share when the provider reports one, 0..1. */
  share?: number;
  /** Share of the hero viewport this colour covers as a flat fill, 0..1, measured from the screenshot. */
  area?: number;
}

/** The one brand schema every provider lands in. Nothing downstream knows which provider ran. */
export interface BrandSystem {
  /**
   * primary = the dominant chromatic brand colour; cta = the main call-to-action button colour.
   * Kept apart on purpose: on stripe.com 2019 they differ (blurple vs green) and a definition flip
   * between months must never read as a rebrand.
   */
  colors: { primary: string; cta?: string; accent: string; surface: string; text: string; palette: PaletteEntry[] };
  type: { heading: FontSpec; body: FontSpec; typography?: Typography };
  shape: { radius: RadiusBucket; radiusPx?: number };
  elevation: { shadowDepth: ShadowDepth; shadowLevels: number };
  /** tier says what was hashed: inline SVG markup, image bytes, or (never here, see favicon) a favicon; source is the normalised URL. */
  logo?: { file: string; format: string; tier?: "markup" | "bytes" | "favicon"; source?: string };
  favicon?: { file: string; format: string };
  /**
   * primary is the rule-based class from styleclass.ts when it ran (scores present); the model's own answer is
   * kept in `model`, and `disagreement` flags a confident model answer that differs.
   */
  style: {
    primary: string | null;
    keywords: string[];
    textures: string[];
    scores?: Record<string, number>;
    drivers?: string[];
    tags?: string[];
    features?: StyleFeatures;
    model?: { primary: string; confidence: "low" | "medium" | "high" };
    disagreement?: boolean;
  };
  /** Why each role was picked, when the provider says. */
  evidence?: Record<string, string>;
  /**
   * Motion and icon signatures (extract/signatures.ts), recorded and shown, never scored. Missing means not built
   * yet (records written before them keep parsing); a built one says itself which parts the render did not measure.
   */
  motion?: MotionSignature;
  icons?: IconSignature;
}

export interface Cost {
  credits?: number;
  usd?: number;
  inputTokens?: number;
  outputTokens?: number;
}

/**
 * A step of the extractor that did not run or failed for an ok month (#8), so the brand is not what the full
 * extractor makes. Only the style pass today: no key, an API error, no hero.png, `--no-llm`, or not called after
 * an auth or quota error. tries counts calls that failed for a reason of this month's own (not auth, quota or a
 * transient outage); extract restyles a degraded month from the cached Dembrandt output until it reaches
 * STYLE_MAX_TRIES.
 */
export interface Degradation { step: "style"; reason: string; tries: number }

export interface MonthExtraction {
  month: string;
  provider: ProviderName;
  status: "ok" | "failed";
  /** Set on an ok month whose style pass is missing; a reused month carries its root's (#8). */
  degraded?: Degradation[];
  source:
    /** timestamp: the meta.json picked capture the run read; absent in records written before it was kept (#4). */
    | { kind: "run"; url: string; timestamp?: string; startedAt: string; ms: number; cost: Cost; submissionId?: string; model?: string }
    | { kind: "reused"; from: string };
  fingerprint: { tokenHash: string; heroHash: string };
  brand?: BrandSystem;
  error?: string;
}

const toOklch = converter("oklch");
const diffOklab = differenceEuclidean("oklab");

/** Any CSS colour literal to #RRGGBB (alpha dropped), or null when it does not parse. */
export function normaliseHex(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const c = parse(input.trim());
  if (!c) return null;
  const hex = formatHex(c);
  return hex ? hex.toUpperCase() : null;
}

/** Perceptual distance in OKLab (ΔE_OK). About 0.02 is just noticeable; 0.1 is clearly a different colour. */
export function deltaE(a: string, b: string): number {
  const ca = parse(a);
  const cb = parse(b);
  if (!ca || !cb) return Number.NaN;
  return diffOklab(ca, cb);
}

export function lightness(hex: string): number {
  const c = parse(hex);
  return c ? (toOklch(c)?.l ?? 0) : 0;
}

export function chroma(hex: string): number {
  const c = parse(hex);
  return c ? (toOklch(c)?.c ?? 0) : 0;
}

/** Near white, near black or grey: too little chroma to be an accent. */
export const isNeutral = (hex: string) => chroma(hex) < 0.04;

/** Tailwind's scale, which is also the vocabulary Taste reports: rounded-none, rounded-sm, rounded, rounded-md … */
const TAILWIND_RADIUS: [RegExp, number][] = [
  [/rounded-none|\bnone\b|sharp|square/, 0], [/rounded-sm|slightly rounded|subtle/, 2], [/rounded-3xl/, 24], [/rounded-2xl/, 16],
  [/rounded-xl/, 12], [/rounded-lg|large/, 8], [/rounded-md|medium/, 6], [/\brounded\b/, 4],
];

export function radiusBucket(value: string | number | null | undefined): { bucket: RadiusBucket; px?: number } {
  if (value === null || value === undefined || value === "") return { bucket: "unknown" };
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (/rounded-full|\bfull\b|9999px|50%|100%|pill|e\+0\d/.test(v)) return { bucket: "full" };
    // Words, as Taste and Tailwind use them.
    const word = TAILWIND_RADIUS.find(([re]) => re.test(v));
    if (word) return { ...radiusBucket(word[1]), px: word[1] };
    const m = /(-?\d*\.?\d+)\s*(px|rem|em)?/.exec(v);
    if (!m) return { bucket: "unknown" };
    const n = Number(m[1]) * (m[2] === "rem" || m[2] === "em" ? 16 : 1);
    return { ...radiusBucket(n), px: n };
  }
  if (value >= 999) return { bucket: "full", px: value };
  if (value <= 0) return { bucket: "none", px: value };
  if (value <= 4) return { bucket: "small", px: value };
  if (value <= 12) return { bucket: "medium", px: value };
  return { bucket: "large", px: value };
}

/** Largest blur radius in a box-shadow value: the third length of each comma-separated layer (x y blur spread). */
export function maxBlurPx(shadowCss: string): number {
  let max = 0;
  for (const layer of shadowCss.split(/,(?![^(]*\))/)) {
    const numeric = layer
      .replace(/(rgba?|hsla?|oklch|oklab|color)\([^)]*\)|#[0-9a-f]+|\binset\b|\bnone\b/gi, " ")
      .trim()
      .split(/\s+/)
      .map((tok) => /^-?\d*\.?\d+(px)?$/.test(tok) ? Math.abs(parseFloat(tok)) : null)
      .filter((n): n is number => n !== null);
    const blur = numeric.length >= 3 ? numeric[2] : 0;
    if (blur > max) max = blur;
  }
  return max;
}

export function shadowDepth(shadowCssValues: string[]): ShadowDepth {
  const values = shadowCssValues.filter((v) => v && v !== "none");
  if (values.length === 0) return 0;
  const blur = Math.max(...values.map(maxBlurPx));
  if (blur < 10) return 1;
  if (blur < 40) return 2;
  return 3;
}

/**
 * Face-level aliases: the native-script name and the Latin name of one face share a key (#101). Tested against
 * the cleaned lowercase name before the word list runs, so "游ゴシック", "Yu Gothic UI" and "YuGothic" all land on
 * "yugothic". One face per entry, never a foundry; bare words that are substrings of other faces (宋体 inside 思源宋体)
 * are anchored. No `\b` next to CJK: JavaScript's word boundary is ASCII-only.
 */
const FACE_ALIASES: [RegExp, string][] = [
  [/游ゴシック|\byu ?gothic\b/u, "yugothic"],
  [/游明朝|\byu ?mincho\b/u, "yumincho"],
  [/メイリオ|\bmeiryo\b/u, "meiryo"],
  [/ヒラギノ角ゴ|ヒラギノ ?sans|\bhiragino (kaku gothic|sans)\b/u, "hiraginosans"],
  [/ヒラギノ丸ゴ|\bhiragino maru gothic\b/u, "hiraginomarugothic"],
  [/ヒラギノ明朝|\bhiragino mincho\b/u, "hiraginomincho"],
  [/\bms ?p ?(gothic|ゴシック)/u, "mspgothic"],
  [/\bms ?p ?(mincho|明朝)/u, "mspmincho"],
  [/\bms ?(gothic|ゴシック)/u, "msgothic"],
  [/\bms ?(mincho|明朝)/u, "msmincho"],
  [/微软雅黑|微軟雅黑|\bmicrosoft ya ?hei\b/u, "microsoftyahei"],
  [/微软正黑体|微軟正黑體|\bmicrosoft jheng ?hei\b/u, "microsoftjhenghei"],
  [/思源黑体|思源黑體|\bsource han sans\b|\bnoto sans (cjk|jp|sc|tc|kr|hk)\b/u, "sourcehansans"],
  [/思源宋体|思源宋體|\bsource han serif\b|\bnoto serif (cjk|jp|sc|tc|kr|hk)\b/u, "sourcehanserif"],
  [/^(宋体|宋體)$|^sim ?sun$/u, "simsun"],
  [/^(黑体|黑體)$|^sim ?hei$/u, "simhei"],
  [/华文黑体|華文黑體|\bst ?hei ?ti\b|\bhei ?ti (sc|tc)\b/u, "stheiti"],
  [/苹方-繁|蘋方-繁|\bping ?fang tc\b/u, "pingfangtc"],
  [/\bping ?fang hk\b/u, "pingfanghk"],
  [/苹方|蘋方|\bping ?fang\b/u, "pingfangsc"],
  [/맑은 ?고딕|\bmalgun gothic\b/u, "malgungothic"],
  [/나눔 ?고딕(?! ?코딩)|\bnanum ?gothic\b(?! ?coding)/u, "nanumgothic"],
  [/나눔 ?명조|\bnanum ?myeongjo\b/u, "nanummyeongjo"],
  [/\bapple sd (gothic neo|산돌고딕)|애플 ?sd ?산돌고딕/u, "applesdgothicneo"],
  [/^(돋움|dotum)$/u, "dotum"],
  [/^(굴림|gulim)$/u, "gulim"],
  [/^(바탕|batang)$/u, "batang"],
];

/** Words that name a cut, a width, a loader or a vendor suffix rather than the face. "pron" and "w[0-9]" are Hiragino's version tokens; a bare number is a weight or a release (Source Sans 3). */
const FACE_NOISE = /\b(variable|var|display|text|sans|serif|slab|mono|font|ui|regular|book|medium|bold|light|std|pro|pron|w[0-9]|[0-9]+)\b/g;
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{N}]+/gu;

/**
 * NFKD folds width (ＭＳ → MS) and separates Latin diacritics, which are then dropped (Söhne → Sohne); NFC puts
 * kana voicing marks and Hangul jamo back together, so ゴ stays ゴ and 고딕 stays 고딕. Letters NFKD leaves whole
 * (ø, æ, ß, ł) survive as themselves.
 */
const foldName = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");

/**
 * One key per typeface across providers and build tools: "Söhne Variable", `sohne-var, "Helvetica Neue"`,
 * "__Inter_e7970e", "__geistSansFont_", "geistSansFont", "GeistSans" and "Geist" must all collapse to the face.
 * "Geist Mono" keeps its own key because mono is a different face, not a weight; so do "Source Serif" next to
 * "Source Sans" and "Roboto Slab" next to "Roboto" (#4). Never empty: a name the rules strip to nothing keys to its
 * own cleaned letters, so "游ゴシック" and "serif" each keep a key of their own (#101).
 */
export function fontKey(family: string): string {
  const raw = family.split(",")[0].replace(/["']/g, "").trim();
  let k = foldName(raw);
  k = k.replace(/^_+/, "").replace(/_+$/, "").replace(/_[0-9a-fA-F]{4,}$/, "");
  k = k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/\s+/g, " ").trim();
  const alias = FACE_ALIASES.find(([re]) => re.test(k));
  if (alias) return alias[1];
  const mono = /\bmono\b|monospace/.test(k);
  // The generic "sans-serif" is one unit; only after it is gone does a remaining "serif" or "slab" name a face.
  k = k.replace(/\bsans-serif\b/g, " ");
  const serifish = mono ? "" : /\bslab\b/.test(k) ? "slab" : /\bserif\b/.test(k) ? "serif" : "";
  k = k.replace(FACE_NOISE, " ").replace(NOT_LETTER_OR_DIGIT, "");
  if (!k) return foldName(raw).toLowerCase().replace(NOT_LETTER_OR_DIGIT, "") || "unnamed";
  return `${k}${mono ? "mono" : serifish}`;
}

/** WCAG 2.x relative luminance and contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = parse(hex);
    if (!c) return 0;
    const rgb = converter("rgb")(c);
    const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return +((hi + 0.05) / (lo + 0.05)).toFixed(2);
}
