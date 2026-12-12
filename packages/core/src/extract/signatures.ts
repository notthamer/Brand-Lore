/**
 * The motion and icon signatures of one month (WP0 contract). Both are recorded and shown, never scored: no
 * detection weight reads them, and icon results never write into style.textures. Both are pure functions of the
 * cached month (the page reading, page.html, styles/, meta.json probes), built inside enrich() so a fresh extract and
 * `--renormalise` produce the same record. A missing signature means "not built yet"; a built one with
 * render "not_measured" means the month was rendered before the probes existed.
 */
import type { PageReading } from "../providers/brandlore/reading.js";
import type { IconProbe, MotionProbe } from "../ingest/types.js";

export type { IconProbe, IconProbeFontGlyph, IconProbeImage, IconProbeSvg, MotionProbe, MotionProbeHeader, MotionProbeScrollSample, MotionProbeTimeSample, MotionProbeTrack, MotionProbeVideo } from "../ingest/types.js";
export { ICON_PROBE_VERSION, MOTION_PROBE_VERSION } from "../ingest/types.js";

export const MOTION_SIGNATURE_VERSION = 1;
export const ICON_SIGNATURE_VERSION = 1;

/** Where a piece of evidence came from: the page's reading ("dembrandt" in books made before December 2026), the saved CSS, the saved HTML, or the renderer probe. */
export type EvidenceSource = "page" | "dembrandt" | "css" | "html" | "render";
export interface SignatureEvidence { source: EvidenceSource; detail: string }
export type SignatureConfidence = "low" | "medium" | "high";
/** Whether the render probe exists for the month. */
export type RenderMeasured = "measured" | "not_measured";

// ---- motion ----

export type EasingFamily = "ease" | "linear" | "ease-in" | "ease-out" | "ease-in-out" | "spring" | "custom" | "steps";
export const EASING_FAMILIES: readonly EasingFamily[] = ["ease", "linear", "ease-in", "ease-out", "ease-in-out", "spring", "custom", "steps"];
/** cubic-bezier control points x1, y1, x2, y2. */
export type Bezier = [number, number, number, number];

export type DurationSource = "page" | "dembrandt" | "css" | "none";
/** Overall pace of the transitions, from the count-weighted median (thresholds in extract/motion.ts). */
export type MotionTempo = "fast" | "moderate" | "slow";

export type HoverStyle = "colour" | "fade" | "lift" | "scale" | "shadow" | "underline" | "transform";
export const HOVER_STYLES: readonly HoverStyle[] = ["colour", "fade", "lift", "scale", "shadow", "underline", "transform"];

export type KeyframeKind = "fade" | "slide" | "scale" | "rotate" | "marquee" | "shimmer" | "pulse" | "bounce" | "colour" | "other";
export const MAX_KEYFRAME_NAMES = 24;

/** The named interaction patterns, in the fixed order every MotionSignature lists them. */
export const MOTION_PATTERNS = ["hover_transform", "hover_lift", "marquee", "tab_switching", "accordion", "video_background", "carousel", "sticky_header", "scroll_reveal", "parallax"] as const;
export type MotionPattern = (typeof MOTION_PATTERNS)[number];

export type PatternState = "present" | "absent" | "not_measured";
/**
 * One pattern's verdict. "absent" only where the evidence can support absence (see the plan's table); otherwise
 * "not_measured". Confidence is the highest of the evidence, one level up when two sources agree; null when not measured.
 */
export interface PatternVerdict { state: PatternState; confidence: SignatureConfidence | null; evidence: SignatureEvidence[] }

export interface MotionKeyframe {
  /** The CSS name as declared (the hash part for "kq3vzt (slideFadeIn)"). */
  name: string;
  /** The readable label when the name carried one in brackets. */
  label?: string;
  kind: KeyframeKind;
  /** Referenced by an animation in the CSS or listed by the page reading as running. */
  used: boolean;
}

export interface MotionContext { count: number; durationsMs: number[]; easing: string | null; props: string[] }

export interface MotionSignature {
  version: typeof MOTION_SIGNATURE_VERSION;
  durations: {
    source: DurationSource;
    /** Distinct durations in ms, ascending. */
    scale: number[];
    /** Count-weighted median and 90th percentile, ms (durationStats). */
    medianMs: number | null;
    p90Ms: number | null;
    tempo: MotionTempo | null;
    distinct: number;
    total: number;
  };
  easing: {
    /** The dominant family and its curve (null for steps, linear() or when nothing parsed). */
    family: EasingFamily | null;
    curve: Bezier | null;
    /** Share of easing uses per family, 0..1. */
    shares: Partial<Record<EasingFamily, number>>;
    /** Truncated values (`cubic-bezier(0.33`) that the CSS could not complete unambiguously. */
    truncated: number;
  };
  hover: { dominant: HoverStyle | null; counts: Record<HoverStyle, number> };
  keyframes: {
    /** Distinct @keyframes names in the CSS. */
    declared: number;
    used: number;
    /** Up to MAX_KEYFRAME_NAMES, used ones first. */
    names: MotionKeyframe[];
  };
  /** Declarations driving an animation from scroll position (animation-timeline: scroll()/view(), scroll-timeline, view-timeline). */
  scrollDriven: number;
  /** The page reading's transition contexts (button, link, nav, hero, card …) as it reported them, durations parsed. */
  contexts: Record<string, MotionContext>;
  /** Every pattern of MOTION_PATTERNS, inserted in that order. */
  patterns: Record<MotionPattern, PatternVerdict>;
  render: RenderMeasured;
  caveats: string[];
}

/** One stylesheet as the build reads it: its URL from styles/index.json when known (archive furniture is dropped by URL), and its text. */
export interface CssSource { url?: string; file?: string; text: string }

/** Everything motionSignature reads. Pure: no I/O, no clock. */
export interface MotionInputs {
  raw?: PageReading;
  /** The stored stylesheets in index order, then the page's inline <style> blocks are found in `html` by the builder. */
  css: CssSource[];
  html: string;
  /** facts.motionProbe of the picked attempt; undefined on months rendered before the probe. */
  probe?: MotionProbe;
  /** The logo's own SVG source when the month has one, so its paths are never read as motion or icons. */
  logoSource?: string;
}

// ---- icons ----

export type IconFormat = "svg-inline" | "svg-sprite" | "icon-font" | "raster" | "video-poster";
export type IconStyle = "outline" | "filled" | "duotone" | "multicolour" | "mixed" | "illustrative" | "unknown";
/** How the family is coloured: by the text colour (currentColor), one fixed colour, several, or unknown. */
export type IconColourMode = "currentColor" | "single" | "multi" | "unknown";
export const MAX_ICON_HASHES = 32;

export interface IconGlyph {
  /** svgGeometryHash of the glyph's source (util/svghash.ts); for rasters a hash of the normalised URL. */
  hash: string;
  /** firstPathKey of the glyph, the fallback join when two builds differ in a secondary shape. */
  firstPath?: string;
}

export interface IconFamily {
  format: IconFormat;
  style: IconStyle;
  /** The commonest viewBox side in px (24 for "0 0 24 24"); null when none. */
  grid: number | null;
  /** The commonest stroke width in viewBox units; null when the family is not stroked. */
  strokeWidth: number | null;
  /** Distinct rendered sizes in px, ascending (from the probe when measured, else attributes or the viewBox). */
  sizes: number[];
  sizeSource: "render" | "attributes" | "viewBox" | "none";
  colourMode: IconColourMode;
  /** Glyphs on the page, and distinct ones by geometry. */
  count: number;
  distinct: number;
  /** Up to MAX_ICON_HASHES distinct glyphs. */
  glyphs: IconGlyph[];
  /** Icon font family, sprite file or image directory, when there is one. */
  name?: string;
}

export interface IconSignature {
  version: typeof ICON_SIGNATURE_VERSION;
  families: IconFamily[];
  /** Index into families of the family with the most glyphs; null when there are none. */
  dominant: number | null;
  totals: { count: number; distinct: number; families: number };
  /** Icon fonts declared by @font-face but drawn nowhere in the DOM. */
  declaredUnused: string[];
  /** Candidates left out, by why. */
  excluded: { illustrations: number; logos: number; avatars: number; archive: number };
  render: RenderMeasured;
  caveats: string[];
}

/** Everything iconSignature reads. Pure: no I/O, no clock. */
export interface IconInputs {
  html: string;
  css: CssSource[];
  /** facts.iconProbe of the picked attempt; undefined on months rendered before the probe. */
  probe?: IconProbe;
  /** The month's logo, so it is excluded and never counted as an icon. */
  logo?: { format?: string; source?: string; markup?: string };
}
