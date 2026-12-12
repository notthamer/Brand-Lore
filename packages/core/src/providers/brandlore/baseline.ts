/**
 * Raw Dembrandt as a benchmark: its own semantic roles, first-listed type styles and most common radius, taken
 * verbatim from the cached output with none of our normalisation. Scored against the same Taste months as ours,
 * it shows what the normaliser adds. Built from the cache, so it never runs Dembrandt or Taste again. Its motion
 * and icons are Dembrandt's own fields mapped verbatim; what Dembrandt cannot express is null or not_measured.
 */
import { normaliseHex, radiusBucket, shadowDepth, type BrandSystem, type PaletteEntry } from "../../extract/schema.js";
import { durationStats } from "../../extract/motion.js";
import { keyframeKey, parseEasing } from "../../extract/motionparse.js";
import {
  HOVER_STYLES, ICON_SIGNATURE_VERSION, MAX_KEYFRAME_NAMES, MOTION_PATTERNS, MOTION_SIGNATURE_VERSION,
  type HoverStyle, type IconFamily, type IconFormat, type IconSignature, type MotionKeyframe, type MotionPattern, type MotionSignature, type PatternVerdict,
} from "../../extract/signatures.js";
import type { DembrandtIconSystem, DembrandtMotion, DembrandtResult } from "./dembrandt.js";

export function dembrandtBaseline(raw: DembrandtResult): BrandSystem {
  const sem = raw.colors?.semantic ?? {};
  const palette: PaletteEntry[] = [];
  const total = (raw.colors?.palette ?? []).reduce((s, p) => s + (p.count ?? 0), 0) || 1;
  for (const p of raw.colors?.palette ?? []) {
    const hex = normaliseHex(p.normalized ?? p.color);
    if (hex && !palette.some((q) => q.hex === hex)) palette.push({ hex, name: p.role || undefined, share: +((p.count ?? 0) / total).toFixed(4) });
  }
  const surface = normaliseHex(sem.background) ?? "#FFFFFF";
  const text = normaliseHex(sem.text) ?? "#000000";
  const primary = normaliseHex(sem.primary) ?? text;
  const accent = normaliseHex(sem.accent) ?? primary;
  const firstButton = (raw.components?.buttons ?? [])[0];
  const cta = normaliseHex(firstButton?.states?.default?.backgroundColor) ?? undefined;
  const styles = raw.typography?.styles ?? [];
  const heading = styles.find((s) => /display|heading/.test(s.context ?? "")) ?? styles[0];
  const body = styles.find((s) => /body|text|paragraph/.test(s.context ?? "")) ?? styles[0];
  const font = (s?: { family?: string; fallbacks?: string; weight?: number | string }) => ({ family: s?.family ?? "unknown", cssFamily: s ? [s.family, s.fallbacks].filter(Boolean).join(", ") : undefined, weight: s?.weight !== undefined ? String(s.weight) : undefined });
  const first = (raw.borderRadius?.values ?? [])[0];
  const radius = radiusBucket(first?.numericValue ?? first?.value ?? null);
  const shadows = (raw.shadows ?? []).map((s) => s.shadow ?? "").filter(Boolean);
  const motion = dembrandtMotion(raw.motion);
  const icons = dembrandtIcons(raw.iconSystem);
  return {
    colors: { primary, cta, accent, surface, text, palette },
    type: { heading: font(heading), body: font(body) },
    shape: { radius: radius.bucket, radiusPx: radius.px },
    elevation: { shadowDepth: shadowDepth(shadows), shadowLevels: shadows.length },
    style: { primary: null, keywords: [], textures: [] },
    evidence: { primary: `dembrandt semantic.primary (${raw.colors?.semanticEvidence?.primary?.rule ?? "no rule"})`, radius: "dembrandt's first listed radius" },
    ...(motion ? { motion } : {}),
    ...(icons ? { icons } : {}),
  };
}

/** Dembrandt's hover-delta pattern names as hover styles; any other name is not mapped. */
const DELTA_HOVER: Readonly<Record<string, HoverStyle>> = { "color-shift": "colour", "fade-in": "fade", "fade-out": "fade", transform: "transform" };

/** What the raw Dembrandt motion block cannot say, listed on every baseline so a reader never takes a null for a negative. */
export const BASELINE_MOTION_UNCOVERED = "dembrandt baseline: typical duration, p90, tempo, easing shares, keyframe kinds, scroll-driven count, contexts and every pattern but hover_transform are not expressed";
export const BASELINE_ICONS_UNCOVERED = "dembrandt baseline: icon style, grid, stroke width, sizes, colour mode, glyph counts and geometry are not expressed; only format and library name";

/**
 * Raw Dembrandt motion, verbatim: the duration scale, the dominant (most counted) easing through the shared parser,
 * keyframe names from its capped animations list, hover styles from its deltas as it labels them (no identity
 * transforms dropped), and hover_transform present when a delta is a transform, absent when it sampled deltas and
 * none is. Everything else is null, not_measured or empty, never a measured negative.
 */
export function dembrandtMotion(m: DembrandtMotion | undefined): MotionSignature | undefined {
  if (!m || typeof m !== "object") return undefined;
  const stats = durationStats(m.durations);
  const easings = (m.easings ?? []).filter((e) => typeof e?.value === "string");
  let top: (typeof easings)[number] | undefined;
  for (const e of easings) if (!top || (e.count ?? 0) > (top.count ?? 0)) top = e;
  const dominantEasing = top ? parseEasing(top.value) : undefined;
  const truncated = easings.filter((e) => parseEasing(e.value)?.truncated).length;
  const counts = Object.fromEntries(HOVER_STYLES.map((h) => [h, 0])) as Record<HoverStyle, number>;
  const deltas = Array.isArray(m.interactiveDeltas) ? m.interactiveDeltas : [];
  for (const d of deltas) { const h = DELTA_HOVER[d?.pattern ?? ""]; if (h) counts[h]++; }
  let dominant: HoverStyle | null = null;
  for (const h of HOVER_STYLES) if (counts[h] > (dominant ? counts[dominant] : 0)) dominant = h;
  const names = new Map<string, MotionKeyframe>();
  for (const a of m.animations ?? []) {
    if (typeof a?.name !== "string" || !a.name.trim()) continue;
    const k = keyframeKey(a.name);
    if (k.css && !names.has(k.css)) names.set(k.css, { name: k.css, ...(k.label ? { label: k.label } : {}), kind: "other", used: true });
  }
  const transforms = deltas.filter((d) => d?.pattern === "transform").length;
  const patterns = {} as Record<MotionPattern, PatternVerdict>;
  for (const p of MOTION_PATTERNS) patterns[p] = { state: "not_measured", confidence: null, evidence: [] };
  if (transforms) patterns.hover_transform = { state: "present", confidence: null, evidence: [{ source: "dembrandt", detail: `${transforms} interactive delta(s) with pattern transform` }] };
  else if (deltas.length) patterns.hover_transform = { state: "absent", confidence: null, evidence: [{ source: "dembrandt", detail: `${deltas.length} interactive delta(s), none a transform` }] };
  const list = [...names.values()];
  return {
    version: MOTION_SIGNATURE_VERSION,
    durations: { source: stats.total ? "dembrandt" : "none", scale: stats.scale, medianMs: null, p90Ms: null, tempo: null, distinct: stats.distinct, total: stats.total },
    easing: { family: dominantEasing && !dominantEasing.truncated ? dominantEasing.family : null, curve: dominantEasing?.bezier ?? null, shares: {}, truncated },
    hover: { dominant, counts },
    keyframes: { declared: list.length, used: list.length, names: list.slice(0, MAX_KEYFRAME_NAMES) },
    scrollDriven: 0,
    contexts: {},
    patterns,
    render: "not_measured",
    caveats: [BASELINE_MOTION_UNCOVERED, ...(deltas.length ? [] : ["dembrandt sampled no interactive deltas; hover_transform not measured"])],
  };
}

/** Dembrandt's iconSystem type as our format; a type it may add later is not guessed. */
const ICON_TYPE_FORMAT: Readonly<Record<string, IconFormat>> = { svg: "svg-inline", "icon-font": "icon-font" };

/**
 * Raw Dembrandt icons, verbatim: one family per iconSystem entry with its format and library name. Style is
 * unknown, sizes have no source and counts are 0 because Dembrandt reports none of them (a count of 0 with
 * sizeSource "none" is "not expressed"; compare-motion treats it so). An empty iconSystem is Dembrandt's own answer.
 */
export function dembrandtIcons(systems: DembrandtIconSystem[] | undefined): IconSignature | undefined {
  if (!Array.isArray(systems)) return undefined;
  const families: IconFamily[] = [];
  const caveats = [BASELINE_ICONS_UNCOVERED];
  for (const s of systems) {
    const format = ICON_TYPE_FORMAT[(s?.type ?? "").toLowerCase()];
    if (!format) { caveats.push(`dembrandt icon type not mapped: ${s?.type ?? "(none)"}`); continue; }
    families.push({ format, style: "unknown", grid: null, strokeWidth: null, sizes: [], sizeSource: "none", colourMode: "unknown", count: 0, distinct: 0, glyphs: [], ...(s.name ? { name: s.name } : {}) });
  }
  return {
    version: ICON_SIGNATURE_VERSION,
    families,
    dominant: null,
    totals: { count: 0, distinct: 0, families: families.length },
    declaredUnused: [],
    excluded: { illustrations: 0, logos: 0, avatars: 0, archive: 0 },
    render: "not_measured",
    caveats,
  };
}
