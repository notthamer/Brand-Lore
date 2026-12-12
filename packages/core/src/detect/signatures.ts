/**
 * Motion and icon signatures on the era cards: labels and drift, display only. Nothing here is scored. The drift is a
 * SignatureChange, not a Chip: it has no component and no contribution, so it can never enter pairScore, topChanges,
 * classifyChange or the boundary rules, and a card shows it on its own muted line.
 *
 * Not measured is never a change: a pattern that either month did not measure, a style either side calls unknown, or
 * a signature either month has not built yet produces no drift.
 */
import type { BrandSystem } from "../extract/schema.js";
import { MOTION_PATTERNS, type IconFamily, type IconSignature, type MotionPattern, type MotionSignature, type PatternState } from "../extract/signatures.js";

export type SignatureField =
  | "motion.tempo" | "motion.easing" | "motion.hover" | `motion.patterns.${MotionPattern}`
  | "icons.presence" | "icons.format" | "icons.style" | "icons.glyphs";

/** One motion or icon field that moved across a boundary. Deliberately not a Chip: no component, no contribution. */
export interface SignatureChange { field: SignatureField; before: string; after: string }

/** The motion and icon labels of one month, as a card shows them; "not built" when the record has no signature yet. */
export interface SignatureLabels { motion: string; icons: string }

/** What an era card carries about motion and icons: the boundary pair's labels and the fields that moved between them. */
export interface EraSignatures {
  /** Fields that moved from the previous era's last month to this era's first month (the pair the hero images show). */
  signatureChanges: SignatureChange[];
  signatureLabels: { before: SignatureLabels; after: SignatureLabels };
}

type Signed = Pick<BrandSystem, "motion" | "icons">;

/** A glyph comparison needs this many distinct SVG glyphs on each side; fewer is a page detail, not an icon set. */
export const MIN_GLYPHS_FOR_SET = 3;

const words = (s: string) => s.replace(/_/g, " ");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "moderate 200 ms" or "no transitions". */
function durationLabel(m: MotionSignature): string {
  const d = m.durations;
  if (d.medianMs === null) return "no transitions";
  return `${d.tempo ? `${d.tempo} ` : ""}${Math.round(d.medianMs)} ms`;
}

/**
 * "moderate 200 ms · ease-out · hover lift · 2/5 keyframes · marquee, tab switching · sticky header?, parallax?":
 * present patterns by name, not-measured ones with "?", absent ones left out; "patterns?" when none was measured.
 */
export function motionLabel(m: MotionSignature | undefined): string {
  if (!m) return "not built";
  const parts = [durationLabel(m)];
  if (m.easing.family) parts.push(m.easing.family);
  if (m.hover.dominant) parts.push(`hover ${m.hover.dominant}`);
  if (m.keyframes.declared > 0) parts.push(`${m.keyframes.used}/${m.keyframes.declared} keyframes`);
  const present: string[] = [], unknown: string[] = [];
  for (const p of MOTION_PATTERNS) {
    const state = patternState(m, p);
    if (state === "present") present.push(words(p));
    else if (state === "not_measured") unknown.push(`${words(p)}?`);
  }
  if (present.length) parts.push(present.join(", "));
  // A month that measured no pattern at all says so once rather than listing all of them.
  if (unknown.length) parts.push(unknown.length === MOTION_PATTERNS.length ? "patterns?" : unknown.join(", "));
  return parts.join(" · ");
}

/** The dominant family, or the one with the most glyphs when the index is missing or out of range. */
function dominantFamily(i: IconSignature): IconFamily | undefined {
  if (i.dominant !== null && i.families[i.dominant]) return i.families[i.dominant];
  return [...i.families].sort((a, b) => b.count - a.count)[0];
}

const familyName = (f: IconFamily) => `${f.style === "unknown" ? "style?" : f.style} ${f.format}`;

/** "outline svg-inline 16/24 px, 12 glyphs (9 distinct) +1 family", "no icons" or "not built". */
export function iconLabel(i: IconSignature | undefined): string {
  if (!i) return "not built";
  const d = dominantFamily(i);
  if (!d) return "no icons";
  const sizes = d.sizes.length ? ` ${d.sizes.map((s) => Math.round(s)).join("/")} px` : "";
  const more = i.families.length - 1;
  return `${familyName(d)}${sizes}, ${plural(d.count, "glyph")} (${d.distinct} distinct)${more > 0 ? ` +${plural(more, "family", "families")}` : ""}`;
}

/** A pattern's state, read defensively: a record without the pattern counts as not measured. */
function patternState(m: MotionSignature, p: MotionPattern): PatternState {
  return m.patterns?.[p]?.state ?? "not_measured";
}

const measured = (s: PatternState) => s === "present" || s === "absent";

function motionDrift(a: MotionSignature, b: MotionSignature): SignatureChange[] {
  const out: SignatureChange[] = [];
  if (a.durations.tempo && b.durations.tempo && a.durations.tempo !== b.durations.tempo) out.push({ field: "motion.tempo", before: durationLabel(a), after: durationLabel(b) });
  if (a.easing.family && b.easing.family && a.easing.family !== b.easing.family) out.push({ field: "motion.easing", before: a.easing.family, after: b.easing.family });
  if (a.hover.dominant && b.hover.dominant && a.hover.dominant !== b.hover.dominant) out.push({ field: "motion.hover", before: a.hover.dominant, after: b.hover.dominant });
  for (const p of MOTION_PATTERNS) {
    const sa = patternState(a, p), sb = patternState(b, p);
    if (measured(sa) && measured(sb) && sa !== sb) out.push({ field: `motion.patterns.${p}`, before: sa, after: sb });
  }
  return out;
}

const SVG_FORMATS = new Set<IconFamily["format"]>(["svg-inline", "svg-sprite"]);

/**
 * The SVG glyphs of a signature by geometry, or undefined when any SVG family's list was capped (fewer glyphs kept
 * than distinct): a capped sample cannot show that two sets share nothing.
 */
function svgGlyphs(i: IconSignature): { hashes: Set<string>; firstPaths: Set<string>; distinct: number } | undefined {
  const hashes = new Set<string>(), firstPaths = new Set<string>();
  let distinct = 0;
  for (const f of i.families) {
    if (!SVG_FORMATS.has(f.format)) continue;
    if (f.glyphs.length < f.distinct) return undefined;
    distinct += f.distinct;
    for (const g of f.glyphs) { hashes.add(g.hash); if (g.firstPath) firstPaths.add(g.firstPath); }
  }
  return { hashes, firstPaths, distinct };
}

function iconDrift(a: IconSignature, b: IconSignature): SignatureChange[] {
  const da = dominantFamily(a), db = dominantFamily(b);
  if (!da && !db) return [];
  if (!da || !db) return [{ field: "icons.presence", before: da ? familyName(da) : "none", after: db ? familyName(db) : "none" }];
  const out: SignatureChange[] = [];
  if (da.format !== db.format) out.push({ field: "icons.format", before: da.format, after: db.format });
  if (da.style !== db.style && da.style !== "unknown" && db.style !== "unknown") out.push({ field: "icons.style", before: da.style, after: db.style });
  // A redrawn set: both sides have enough complete SVG glyphs and not one is shared by geometry, full hash or first path.
  const ga = svgGlyphs(a), gb = svgGlyphs(b);
  if (ga && gb && ga.distinct >= MIN_GLYPHS_FOR_SET && gb.distinct >= MIN_GLYPHS_FOR_SET) {
    const shared = [...gb.hashes].some((h) => ga.hashes.has(h)) || [...gb.firstPaths].some((p) => ga.firstPaths.has(p));
    if (!shared) out.push({ field: "icons.glyphs", before: `${ga.distinct} distinct`, after: `${gb.distinct} distinct, none shared` });
  }
  return out;
}

/** Motion and icon fields that moved from a to b, motion first, in a fixed order. Empty when nothing measurable moved. */
export function signatureDrift(a: Signed, b: Signed): SignatureChange[] {
  return [
    ...(a.motion && b.motion ? motionDrift(a.motion, b.motion) : []),
    ...(a.icons && b.icons ? iconDrift(a.icons, b.icons) : []),
  ];
}

const FIELD_LABELS: Record<string, string> = { "motion.tempo": "tempo", "motion.easing": "easing", "motion.hover": "hover", "icons.presence": "icons", "icons.format": "icon format", "icons.style": "icon style", "icons.glyphs": "icon glyphs" };

/** "tempo", "sticky header", "icon format": how a card names a field. */
export function signatureFieldLabel(field: SignatureField): string {
  return FIELD_LABELS[field] ?? words(field.replace(/^motion\.patterns\./, ""));
}

/**
 * Motion and icon display for each era after the first, from the boundary pair: the previous era's last month and
 * this era's first month in `series`, the months the card's hero images show. An era whose two months carry neither
 * signature gets nothing (not built). Returns new era objects; every other field, scores included, is copied as is.
 */
export function attachSignatureChanges<E extends { start: string; end: string }>(eras: readonly E[], series: readonly { month: string; brand: Signed }[]): (E & Partial<EraSignatures>)[] {
  const byMonth = new Map(series.map((m) => [m.month, m.brand]));
  return eras.map((era, i) => {
    if (i === 0) return { ...era };
    const before = byMonth.get(eras[i - 1].end), after = byMonth.get(era.start);
    if (!before || !after || (!before.motion && !before.icons && !after.motion && !after.icons)) return { ...era };
    return {
      ...era,
      signatureChanges: signatureDrift(before, after),
      signatureLabels: { before: { motion: motionLabel(before.motion), icons: iconLabel(before.icons) }, after: { motion: motionLabel(after.motion), icons: iconLabel(after.icons) } },
    };
  });
}
