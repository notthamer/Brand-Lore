/**
 * One slim record per calendar month. Two state axes: `capture` (what the archive gave us) and `tokens` (what the
 * extractor read), never one enum, because a month can be reused and suspect at once.
 */
import type { BrandSystem } from "../extract/schema.js";
import { faceFor, fileFamilyKey } from "../extract/typography.js";
import { fontKey } from "../extract/schema.js";
import { THRESHOLDS as CHECK_THRESHOLDS } from "../ingest/checks.js";
import { retryableGap } from "../ingest/store.js";
import { timestampToDate } from "../ingest/months.js";
import type { SnapshotMeta } from "../ingest/types.js";
import { MODEL_NOT_RECORDED, ROLES, type CaptureStateT, type MonthRecordT, type RoleSourceT } from "./schema.js";

/** Pre-registered: a page whose stylesheets were captured more than this many days from it is incoherent. */
export const INCOHERENT_DRIFT_DAYS = 180;
/** Pre-registered: a capture whose failed stylesheets are this share of its links or more is damaged. */
export const DAMAGED_CSS_SHARE = 0.5;
/** The full-page screenshot is cut at this height by the renderer. */
export const FULL_HEIGHT_CAP = 12000; // render.ts MAX_FULL_HEIGHT (6000 before 2026-12-10)

const idx = (m: string) => { const [y, mo] = m.split("-").map(Number); return y * 12 + (mo - 1); };
export const monthIndex = idx;
export const addMonths = (m: string, n: number) => { const i = idx(m) + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
export const monthsBetween = (a: string, b: string) => idx(b) - idx(a);

/** Every month from `from` to `to`, inclusive. */
export function calendar(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; idx(m) <= idx(to); m = addMonths(m, 1)) out.push(m);
  return out;
}

export interface ExtractionInput {
  kind: "run" | "reused";
  /** The month a reused record was copied from. */
  from?: string;
  /** The style-pass model the record (or its root, when reused) names. */
  model?: string;
  degraded?: string[];
  brand: BrandSystem;
}

export interface LogoInput { tier: string; hash: string | null; file: string; source?: string }

/** What run.ts read for one month. Pure data. */
export interface MonthInput {
  month: string;
  /** Null when the month has no snapshot folder at this step. */
  meta: SnapshotMeta | null;
  styleIndex: { url?: string; status?: number }[] | null;
  extraction: ExtractionInput | null;
  logo: LogoInput | null;
  heroHash?: string;
  hasReference: boolean;
  files: { hero: boolean; full: boolean };
  fullHeight?: number;
}

/**
 * The capture axis. Months before the brand start that no era holds fold into the prologue (their gap reason is
 * kept); months after the start but before the window are outside; then gap, suspect, ok, and unsampled for a month
 * with no snapshot folder.
 */
export function captureState(input: Pick<MonthInput, "month" | "meta">, ctx: { startMonth: string | null; firstEraStart: string | null; window: { from: string; to: string }; suspect: ReadonlySet<string> }): CaptureStateT {
  const m = input.month;
  const beforeEras = !ctx.firstEraStart || m < ctx.firstEraStart;
  if (ctx.startMonth && m < ctx.startMonth && beforeEras) return "prologue";
  if (m < ctx.window.from || m > ctx.window.to) return "outside";
  if (input.meta?.status === "gap") return "gap";
  if (ctx.suspect.has(m)) return "suspect";
  if (input.meta?.status === "ok") return "ok";
  return "unsampled";
}

/** Where a role colour came from, read from the extraction evidence: the style pass swapped it, a declared token named it, or a rule picked it. */
export function roleSourceOf(evidence: Record<string, string> | undefined, role: string): RoleSourceT {
  const ev = evidence ?? {};
  if (typeof ev[`${role}_llm`] === "string" && /^swapped\s/i.test(ev[`${role}_llm`])) return "style_pass";
  const rule = (ev[role] ?? "").split(":")[0].trim().toLowerCase();
  if (/(^|-)token$/.test(rule)) return "token";
  if (role === "cta" && ev.cta_token) return "token";
  return "rule";
}

/** The value each role had before the style pass swapped it, from evidence of the form "swapped #A -> #B: note". */
export function rolesBeforeStylePass(evidence: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const role of ROLES) {
    const m = /^swapped\s+(#[0-9A-Fa-f]{6})\s*->\s*(#[0-9A-Fa-f]{6})/i.exec(evidence?.[`${role}_llm`] ?? "");
    if (m) out[role] = m[1].toUpperCase();
  }
  return out;
}

/** A hashed build name (a leading double underscore, or a trailing _ plus six hex characters) says nothing about the face. */
export function hashedFamily(family: string): boolean {
  const f = family.split(",")[0].replace(/["']/g, "").trim();
  return /^__/.test(f) || /_[0-9a-f]{6}$/i.test(f);
}

const fileStem = (file?: string) => {
  if (!file) return null;
  const base = file.split("?")[0].split("#")[0].split("/").pop() ?? "";
  return base.replace(/\.[a-z0-9]+$/i, "") || null;
};

export function faceRecord(brand: BrandSystem, role: "heading" | "body"): NonNullable<MonthRecordT["faces"]>["heading"] {
  const spec = brand.type[role];
  const face = faceFor(brand.type.typography, role);
  const family = face?.family ?? spec.family;
  const display = family.split(",")[0].replace(/["']/g, "").replace(/^_+/, "").replace(/_[0-9a-f]{4,}$/i, "").replace(/_+$/, "").trim() || family;
  return {
    key: face?.key ?? fontKey(spec.family),
    displayName: display,
    fileStem: fileStem(face?.file),
    resolved: !hashedFamily(family),
    ...(face?.classification ? { classification: face.classification } : {}),
  };
}

/** A file key made only of weight or style words ("300-light-italic" gives "light") names no family. */
const WEIGHT_OR_STYLE_ONLY = /^(?:hairline|thin|extra|ultra|semi|demi|light|book|regular|normal|roman|medium|bold|heavy|black|italic|oblique)+$/;
/** A file stem that names an icon, emoji or symbol font: a glyph set, never the text face. */
const ICON_FONT_STEM = /emoji|moji|icon|symbol|glyph|dingbat/;

/** The family a face's font file names, or "" when the file names none: a hash, only weight or style words, or an icon or emoji font. */
export function fileChainKey(face: { file?: string; classification?: string } | undefined): string {
  const key = fileFamilyKey(face?.file);
  if (!key || face?.classification === "icon" || WEIGHT_OR_STYLE_ONLY.test(key)) return "";
  const stem = (face?.file ?? "").split("?")[0].split("#")[0].split("/").pop()?.toLowerCase() ?? "";
  return ICON_FONT_STEM.test(stem) ? "" : key;
}

/** The face key survival chains on: the font file's family when the file name carries one, else the family key. */
export function faceChainKey(brand: BrandSystem, role: "heading" | "body"): { key: string; basis: "file" | "name"; resolved: boolean } {
  const face = faceFor(brand.type.typography, role);
  const byFile = fileChainKey(face);
  const family = face?.family ?? brand.type[role].family;
  return byFile ? { key: byFile, basis: "file", resolved: true } : { key: face?.key ?? fontKey(brand.type[role].family), basis: "name", resolved: !hashedFamily(family) };
}

const ARCHIVE_TS = /\/web\/(\d{14})[a-z_]*\//i;

/** Largest distance in days between the picked capture and the archive timestamps of its stored stylesheets. */
export function stylesheetDrift(styleIndex: { url?: string }[] | null, pickedTs: string | undefined): { maxDays: number | null; stylesheets: number } {
  if (!styleIndex || !pickedTs) return { maxDays: null, stylesheets: 0 };
  const base = timestampToDate(pickedTs).getTime();
  let max: number | null = null, n = 0;
  for (const s of styleIndex) {
    const m = ARCHIVE_TS.exec(s.url ?? "");
    if (!m) continue;
    n++;
    const days = Math.abs(timestampToDate(m[1]).getTime() - base) / 86_400_000;
    if (max === null || days > max) max = days;
  }
  return { maxDays: max === null ? null : +max.toFixed(1), stylesheets: n };
}

/** The attempt the picked capture came from, with its render facts. */
export function pickedAttempt(meta: SnapshotMeta | null) {
  if (!meta?.picked) return undefined;
  return meta.attempts.find((a) => a.timestamp === meta.picked!.timestamp && a.result === "ok") ?? meta.attempts.find((a) => a.timestamp === meta.picked!.timestamp);
}

export interface MonthContext {
  capture: CaptureStateT;
  inEra: string | null;
  inBand: string | null;
  inRepresentative: boolean;
  /** The brand as detection read it (primaries smoothed), when the month is in the series. */
  seriesBrand?: BrandSystem;
  markerRefs: string[];
  score?: { score: number; components: Record<string, number> };
}

/** One month's record. Gap months carry no tokens: the snapshot stage rejected the page they were read from. */
export function monthRecord(input: MonthInput, ctx: MonthContext): MonthRecordT {
  const meta = input.meta;
  const rec: MonthRecordT = {
    month: input.month,
    capture: ctx.capture,
    tokens: "none",
    inEra: ctx.inEra,
    inBand: ctx.inBand,
    inRepresentative: ctx.inRepresentative,
    hasReference: input.hasReference,
    markerRefs: ctx.markerRefs,
  };
  if (meta?.status === "gap") {
    if (meta.reason) rec.gapReason = meta.reason;
    const r = retryableGap(meta);
    rec.retryable = Boolean(r);
    if (r) rec.retryReason = r;
  }
  if (meta) rec.renderedAt = meta.renderedAt;
  const readableRender = meta?.status === "ok" && (ctx.capture === "ok" || ctx.capture === "suspect");
  if (readableRender && meta?.picked) {
    rec.ts = meta.picked.timestamp;
    const facts = pickedAttempt(meta)?.facts;
    if (facts?.placeholderBoxes !== undefined && facts.placeholderBoxes >= CHECK_THRESHOLDS.skeletonBoxes) rec.partialLoad = { placeholderBoxes: facts.placeholderBoxes };
    const drift = stylesheetDrift(input.styleIndex, meta.picked.timestamp);
    rec.coherence = { maxStylesheetDriftDays: drift.maxDays, stylesheets: drift.stylesheets, incoherent: drift.maxDays !== null && drift.maxDays > INCOHERENT_DRIFT_DAYS };
    if (facts && typeof facts.stylesheetLinks === "number") {
      const links = facts.stylesheetLinks, failed = facts.cssFailed ?? 0;
      rec.damage = { links, failed, damaged: links > 0 && failed / links >= DAMAGED_CSS_SHARE };
    }
    rec.assets = {
      hero: input.files.hero, full: input.files.full,
      ...(input.fullHeight !== undefined ? { fullHeight: input.fullHeight, fullCapped: input.fullHeight >= FULL_HEIGHT_CAP || input.fullHeight === 6000 /* the cap before 2026-12-10 */ } : {}),
      ...(facts?.dominantColour ? { dominant: facts.dominantColour } : {}),
    };
  }
  if (input.heroHash && readableRender) rec.heroHash = input.heroHash;
  const ex = input.extraction;
  if (ex && readableRender) {
    rec.tokens = ex.kind === "reused" ? "reused" : "measured";
    if (ex.kind === "reused" && ex.from) rec.reusedFrom = ex.from;
    if (ex.degraded?.length) rec.degraded = ex.degraded;
    const b = ctx.seriesBrand ?? ex.brand;
    const ev = b.evidence ?? {};
    rec.roles = { primary: b.colors.primary, ...(b.colors.cta ? { cta: b.colors.cta } : {}), accent: b.colors.accent, surface: b.colors.surface, text: b.colors.text };
    if (ev.primary_confidence) rec.primaryConfidence = ev.primary_confidence;
    if (ev.primary_smoothed) rec.primarySmoothed = true;
    const source: Record<string, RoleSourceT> = {};
    for (const role of ROLES) if (role !== "cta" || b.colors.cta) source[role] = roleSourceOf(ev, role);
    rec.roleSource = source;
    const before = rolesBeforeStylePass(ev);
    if (Object.keys(before).length) rec.rolesBeforeStylePass = before;
    const usesModel = Object.values(source).includes("style_pass") || (b.style.keywords?.length ?? 0) > 0;
    if (usesModel) rec.reading = { model: ex.model ?? MODEL_NOT_RECORDED };
    rec.palette = b.colors.palette.filter((p) => /^#[0-9A-Fa-f]{6}$/.test(p.hex)).slice(0, 6).map((p) => ({ hex: p.hex.toUpperCase(), share: typeof p.share === "number" ? p.share : null }));
    rec.faces = { heading: faceRecord(b, "heading"), body: faceRecord(b, "body") };
    rec.radius = b.shape.radius;
    rec.radiusPx = b.shape.radiusPx ?? null;
    rec.depth = b.elevation.shadowDepth;
    rec.motion = b.motion ? { tempoBucket: b.motion.durations?.tempo ?? null, easing: b.motion.easing?.family ?? null, measured: b.motion.render === "measured" } : null;
    if (b.icons) {
      const fam = b.icons.dominant !== null && b.icons.families[b.icons.dominant] ? b.icons.families[b.icons.dominant] : [...b.icons.families].sort((x, y) => y.count - x.count)[0];
      rec.icons = { format: fam?.format ?? null, measured: b.icons.render === "measured" };
    } else rec.icons = null;
    rec.style = { class: b.style.primary ?? null, keywords: b.style.keywords ?? [] };
    rec.logo = input.logo ? { tier: input.logo.tier, hash: input.logo.hash, file: input.logo.file, captured: Boolean(input.logo.hash) && input.logo.tier !== "favicon" } : { tier: null, hash: null, file: null, captured: false };
  }
  if (ctx.score) { rec.score = ctx.score.score; rec.components = ctx.score.components; }
  return rec;
}
