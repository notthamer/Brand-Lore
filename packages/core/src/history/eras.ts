/**
 * Eras and boundaries for the history file: the slots each era and each band holds, what each era used, and per
 * boundary the capture window, the one compared pair (Then = the base month detection scored against, Now = the first
 * month, or the first readable series month after it when the first month is unreadable) with its chips and kept
 * tokens through lib compare, the Now side's readability chain, and the vision verdict under its reading.
 */
import { deltaE, fontKey, type BrandSystem } from "../extract/schema.js";
import { CLUSTER_DELTA_E, opensBy, ruleThreshold, ruleValue, type MonthBrand, type OpenedBy } from "../detect/eras.js";
import { pairScore, type PairScore } from "../detect/score.js";
import { VOICE_ESCAPES } from "../detect/voice.js";
import type { ErasFile } from "../detect/run.js";
import { timestampToDate } from "../ingest/months.js";
import { chipsForPair, comparePair, keptForPair, type CompareChip } from "../lib/compare.js";
import { addMonths, calendar, monthsBetween, roleSourceOf } from "./months.js";
import { MODEL_NOT_RECORDED, type BoundaryRecordT, type CaptureStateT, type EraRecordT, type MonthRecordT } from "./schema.js";

export type DetectEra = ErasFile["eras"][number];

export const eraId = (start: string) => `e:${start}`;
export const breakId = (start: string) => `b:${start}`;

export interface Slot { inEra: string | null; inBand: string | null }

export interface EraSpan { start: string; lastListed: string; end: string; months: string[] }

/**
 * Which era or band each slot belongs to. An era runs from its start to its last listed month (the last era to the
 * window's end); its `end` is the last readable month in that run, and slots after it have no era. The band of a
 * break is the months strictly between the last listed month before it (its prevMonth) and its first month.
 * Gap, suspect, prologue and outside slots never belong to an era.
 */
export function assignSlots(eras: Pick<DetectEra, "start" | "end" | "prevMonth">[], capture: ReadonlyMap<string, CaptureStateT>, windowTo: string): { slots: Map<string, Slot>; spans: EraSpan[] } {
  const slots = new Map<string, Slot>();
  for (const m of capture.keys()) slots.set(m, { inEra: null, inBand: null });
  const spans: EraSpan[] = [];
  eras.forEach((e, i) => {
    const runEnd = i + 1 < eras.length ? e.end : (windowTo > e.end ? windowTo : e.end);
    const run = calendar(e.start, runEnd);
    const readable = run.filter((m) => capture.get(m) === "ok");
    const end = readable.length ? readable[readable.length - 1] : e.end;
    for (const m of run) {
      const s = slots.get(m);
      if (!s) continue;
      const c = capture.get(m);
      if (m <= end && (c === "ok" || c === "unsampled")) s.inEra = e.start;
    }
    spans.push({ start: e.start, lastListed: e.end, end, months: calendar(e.start, end) });
    if (i > 0) {
      const prev = e.prevMonth ?? eras[i - 1].end;
      for (let m = addMonths(prev, 1); m < e.start; m = addMonths(m, 1)) {
        const s = slots.get(m);
        if (s) { s.inBand = breakId(e.start); s.inEra = null; }
      }
    }
  });
  return { slots, spans };
}

/** Per era: renders + gaps + unsampled = calendar months from start to end. */
export function monthsUsed(span: EraSpan, months: ReadonlyMap<string, MonthRecordT>): EraRecordT["monthsUsed"] {
  const u = { renders: 0, measured: 0, reused: 0, imageOnly: 0, suspect: 0, gaps: 0, unsampled: 0, calendar: span.months.length };
  for (const m of span.months) {
    const r = months.get(m);
    const c = r?.capture ?? "unsampled";
    if (c === "gap") u.gaps++;
    else if (c === "unsampled") u.unsampled++;
    else if (c === "suspect") { u.renders++; u.suspect++; }
    else if (c === "ok") {
      u.renders++;
      if (r!.tokens === "measured") u.measured++; else if (r!.tokens === "reused") u.reused++; else u.imageOnly++;
    } else u.unsampled++; // prologue or outside cannot sit inside an era span; counted so the sum still holds
  }
  return u;
}

const REP_FIELDS = ["primary", "cta", "accent", "surface", "text", "heading", "body", "radius", "depth", "style"] as const;
type RepField = (typeof REP_FIELDS)[number];
const COLOUR_FIELDS = new Set<RepField>(["primary", "cta", "accent", "surface", "text"]);

function fieldValue(b: BrandSystem, f: RepField): string | undefined {
  switch (f) {
    case "primary": case "accent": case "surface": case "text": return b.colors[f];
    case "cta": return b.colors.cta;
    case "heading": return fontKey(b.type.heading.family);
    case "body": return fontKey(b.type.body.family);
    case "radius": return b.shape.radius;
    case "depth": return String(b.elevation.shadowDepth);
    case "style": return b.style.primary ?? undefined;
  }
}
const sameValue = (f: RepField, a: string, b: string) => (COLOUR_FIELDS.has(f) ? deltaE(a, b) <= CLUSTER_DELTA_E : a === b);

/** How settled each representative field was over the era's token months, and the latest month that holds it. */
type RepresentativeT = NonNullable<EraRecordT["representative"]>;

export function representativeBlock(rep: BrandSystem, months: { month: string; brand: BrandSystem; model?: string }[]): RepresentativeT {
  const spread: RepresentativeT["spread"] = {};
  const evidenceBy: RepresentativeT["evidenceBy"] = {};
  const sorted = [...months].sort((a, b) => a.month.localeCompare(b.month));
  for (const f of REP_FIELDS) {
    const rv = fieldValue(rep, f);
    if (rv === undefined) continue;
    const vals = sorted.map((m) => fieldValue(m.brand, f));
    const groups: string[] = [];
    for (const v of vals) if (v !== undefined && !groups.some((g) => sameValue(f, g, v))) groups.push(v);
    const holding = sorted.filter((_, i) => vals[i] !== undefined && sameValue(f, rv, vals[i]!));
    spread[f] = { share: sorted.length ? +(holding.length / sorted.length).toFixed(3) : 0, distinct: groups.length };
    const latest = holding[holding.length - 1];
    if (!latest) continue;
    const ev = latest.brand.evidence ?? {};
    if (COLOUR_FIELDS.has(f)) {
      const rule = f === "primary" && ev.primary_smoothed ? "smoothed" : roleSourceOf(ev, f);
      const text = rule === "style_pass" ? /^(swapped\s+#\w+\s*->\s*#\w+)/i.exec(ev[`${f}_llm`] ?? "")?.[1] : rule === "smoothed" ? ev.primary_smoothed : ev[f];
      evidenceBy[f] = { month: latest.month, rule, ...(text ? { evidence: text } : {}) };
    } else if (f === "style") {
      evidenceBy[f] = { month: latest.month, rule: ev.style_tiebreak ? "style_pass" : "rule" };
    } else {
      evidenceBy[f] = { month: latest.month, rule: "rule", ...(f === "radius" && ev.radius_source ? { evidence: ev.radius_source } : {}) };
    }
  }
  const models = new Map<string, number>();
  for (const m of months) if (m.model) models.set(m.model, (models.get(m.model) ?? 0) + 1);
  const model = [...models.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  // The last month's evidence is not the era's (evidenceBy replaces it), and the style pass's own class answer is
  // model-written: both stay out of the copied tokens, which `reading` attributes.
  const { evidence: _drop, ...rest } = rep;
  const { model: _model, ...style } = rest.style;
  const tokens = { ...rest, style };
  return { tokens: tokens as RepresentativeT["tokens"], spread, basis: { weighting: "by month", months: months.length }, evidenceBy, reading: model ? { model } : null };
}

/** The readable month that best stands for the era: a measured month preferred, closest to the representative; never a suspect or gap month. */
export function plateMonth(rep: BrandSystem, months: { month: string; brand: BrandSystem; tokens: string }[]): string | null {
  const pool = months.filter((m) => m.tokens === "measured").length ? months.filter((m) => m.tokens === "measured") : months;
  let best: { month: string; d: number } | null = null;
  for (const m of pool) {
    const d = pairScore(rep, m.brand).total;
    if (!best || d < best.d || (d === best.d && m.month > best.month)) best = { month: m.month, d };
  }
  return best?.month ?? null;
}

/** An era's voice abstained when the model could say neither whom the copy addresses nor in which person. */
export const voiceAbstained = (v: { audience?: string; person?: string } | undefined) => Boolean(v && VOICE_ESCAPES.has(v.audience ?? "") && VOICE_ESCAPES.has(v.person ?? ""));

export function eraReading(era: DetectEra, prev: DetectEra | undefined): EraRecordT["reading"] {
  if (!era.voice) return null;
  const abstained = voiceAbstained(era.voice);
  const drift = abstained || !prev?.voice || voiceAbstained(prev.voice) ? null : (era.voiceDrift ?? null);
  return { model: era.voiceModel ?? MODEL_NOT_RECORDED, abstained, voice: era.voice, voiceBasis: era.voiceBasis ?? null, voiceDrift: drift };
}

/** Caveats on an era's insights that the numbers alone hide. */
export function insightCaveats(insights: DetectEra["insights"]): EraRecordT["caveats"] {
  if (!insights) return [];
  const out: EraRecordT["caveats"] = [];
  const NAV_WORDS_CAP = 40, SOCIAL_PROOF_CAP = 16;
  if (insights.sprawl?.navWords?.length >= NAV_WORDS_CAP) out.push({ kind: "capped", field: "insights.sprawl.navWords", detail: `the list stops at ${NAV_WORDS_CAP}; navLinks counts ${insights.sprawl.navLinks}` });
  if ((insights.socialProof?.length ?? 0) >= SOCIAL_PROOF_CAP) out.push({ kind: "capped", field: "insights.socialProof", detail: `the list stops at ${SOCIAL_PROOF_CAP}` });
  if (!insights.socialProof?.length) out.push({ kind: "wallNotDetected", field: "insights.socialProof", detail: "no customer logo row found on the page; absence of a wall is not shown as absence of customers" });
  return out;
}

/** The fixed verdict map (contract §4). broken_capture and same give no kind; a struck verdict gives none either. */
export function seenKindOf(verdict: { verdict: string; layout?: string } | undefined, struck: boolean): BoundaryRecordT["seenKind"] {
  if (!verdict || struck) return null;
  switch (verdict.verdict) {
    case "rebranded": return "rebrand";
    case "different_site": return "ownership_change";
    case "refreshed": return verdict.layout === "redesigned" ? "redesign" : verdict.layout === "same" || verdict.layout === "reflowed" ? "refresh" : null;
    default: return null;
  }
}

/** ΔE on colour chips and no chip whose two sides read the same. */
export function decorateChips(chips: { component: string; before: string; after: string; contribution: number }[]): CompareChip[] {
  return chips.filter((c) => c.before !== c.after).map((c) => {
    const out: CompareChip = { ...c } as CompareChip;
    if (["primary", "cta", "accent", "surface", "text"].includes(c.component) && /^#/.test(c.before) && /^#/.test(c.after)) { const d = deltaE(c.before, c.after); if (Number.isFinite(d)) out.deltaE = +d.toFixed(4); }
    return out;
  });
}

const daysBetween = (a: string, b: string) => +((timestampToDate(b).getTime() - timestampToDate(a).getTime()) / 86_400_000).toFixed(1);
const READABLE = (c: CaptureStateT | undefined) => c === "ok";
const round4 = (x: number) => +x.toFixed(4);
const CAPTURED = new Set<CaptureStateT>(["ok", "gap", "suspect"]);

export interface BoundaryContext {
  number: number;
  months: ReadonlyMap<string, MonthRecordT>;
  /** The detection series with primaries smoothed, by month. */
  series: ReadonlyMap<string, MonthBrand>;
  sortedSeries: string[];
  logoSources: ReadonlyMap<string, string>;
  thresholds: ErasFile["thresholds"];
  brokenReason: ReadonlyMap<string, string>;
  /** The next era's start: the Now side's readable month and the chips' Now month are looked for before it. */
  nextStart?: string | null;
}

export interface NowSide {
  /** The unreadable captures met walking forward from the first month, with their gap or broken reason. */
  skipped: BoundaryRecordT["skipped"];
  /** The first readable capture at or after the first month (before the next era), or null. */
  firstReadable: string | null;
  /** Months from the first month to firstReadable: 0 when the first month is readable, null when nothing readable follows. */
  lag: number | null;
}

/**
 * The Now side's readability chain: walk forward from the first month over the captured months (ok, gap or suspect,
 * calendar order; unsampled slots are stepped over) up to the first readable one. The band's unreadable captures are
 * not part of it; they are counted in `unreadable`.
 */
export function nowSideChain(first: string, months: ReadonlyMap<string, MonthRecordT>, brokenReason: ReadonlyMap<string, string>, nextStart?: string | null): NowSide {
  const skipped: BoundaryRecordT["skipped"] = [];
  for (const m of [...months.keys()].filter((x) => x >= first && (!nextStart || x < nextStart)).sort()) {
    const r = months.get(m)!;
    if (!CAPTURED.has(r.capture)) continue;
    if (READABLE(r.capture)) return { skipped, firstReadable: m, lag: monthsBetween(first, m) };
    skipped.push({ month: m, capture: r.capture, reason: r.capture === "gap" ? r.gapReason ?? "gap" : brokenReason.get(m) ?? "suspect" });
  }
  return { skipped, firstReadable: null, lag: null };
}

/** The month the chips' Now side reads: the first readable series month at or after the first month, before the next era. */
export function chipNowMonth(first: string, sortedSeries: readonly string[], months: ReadonlyMap<string, MonthRecordT>, nextStart?: string | null): string | null {
  for (const m of sortedSeries) if (m >= first && (!nextStart || m < nextStart) && READABLE(months.get(m)?.capture)) return m;
  return null;
}

export function boundaryRecord(era: DetectEra, ctx: BoundaryContext): BoundaryRecordT {
  const prev = era.prevMonth!, first = era.start, base = era.baseMonth ?? prev;
  const tsPrev = ctx.months.get(prev)?.ts ?? null, tsFirst = ctx.months.get(first)?.ts ?? null;
  const band = calendar(addMonths(prev, 1), addMonths(first, -1)).filter((m) => m > prev && m < first);
  const folder = band.filter((m) => { const c = ctx.months.get(m)?.capture; return c === "ok" || c === "gap" || c === "suspect"; });
  const unreadable = folder.filter((m) => !READABLE(ctx.months.get(m)?.capture));
  const nowSide = nowSideChain(first, ctx.months, ctx.brokenReason, ctx.nextStart);
  const opening: PairScore = { total: era.openingScore, components: (era.openingComponents ?? {}) as PairScore["components"] };
  const thenReadable = READABLE(ctx.months.get(base)?.capture), nowReadable = READABLE(ctx.months.get(first)?.capture);
  // Chips, kept and the Then image describe one pair: base → first under the boundary's own score; when the first
  // month is unreadable, the Now side moves to the first readable series month and the pair is scored afresh. No chip
  // reads an unreadable Then month.
  const nowMonth = chipNowMonth(first, ctx.sortedSeries, ctx.months, ctx.nextStart);
  const then = thenReadable ? ctx.series.get(base) : undefined, now = nowMonth ? ctx.series.get(nowMonth) : undefined;
  const pair = then && now ? (nowMonth === first ? opening : comparePair(then, now)) : null;
  const chips = then && now && pair ? chipsForPair(then.brand, now.brand, pair, { logoSources: ctx.logoSources }) : [];
  const kept = then && now && pair ? keptForPair(then, now, pair, ctx.logoSources) : [];
  // Sustained re-tests detection's rules on base → the series month after the first, at `sustain` times each cutoff.
  const T = ctx.thresholds;
  const at = ctx.sortedSeries.indexOf(first);
  const baseBrand = ctx.series.get(base);
  const next = at >= 0 && at + 1 < ctx.sortedSeries.length ? ctx.series.get(ctx.sortedSeries[at + 1]) : undefined;
  const ahead = !era.provisional && baseBrand && next ? comparePair(baseBrand, next) : null;
  const rule = (era.openedBy ?? null) as OpenedBy | null;
  const sustainedRule = ahead ? opensBy(ahead, T, T.sustain) ?? rule : null;
  const sustained = {
    checked: !era.provisional,
    rule: sustainedRule,
    value: ahead ? round4(sustainedRule ? ruleValue(ahead, sustainedRule) : ahead.total) : null,
    threshold: ahead && sustainedRule ? round4(ruleThreshold(T, sustainedRule) * T.sustain) : null,
    total: ahead ? round4(ahead.total) : null,
  };
  const sustainedScore = ahead ? ahead.total : null;
  const struck = Boolean(era.pairSeen && !(era.pairSeen.thenReadable && era.pairSeen.nowReadable));
  const seenKind = seenKindOf(era.verdict, struck);
  // The score part names the value the opening rule tested, so value - threshold is the margin.
  const score = { rule, value: rule ? ruleValue(opening, rule) : era.openingScore, threshold: rule ? ruleThreshold(T, rule) : null };
  return {
    id: breakId(first),
    eraStart: first,
    number: ctx.number,
    prevMonth: prev, firstMonth: first, baseMonth: base,
    thenMonth: base, nowMonth: nowMonth ?? first,
    tsPrev, tsFirst,
    days: tsPrev && tsFirst ? daysBetween(tsPrev, tsFirst) : null,
    band: { months: band },
    skipped: nowSide.skipped,
    afterReadableLagMonths: nowSide.lag,
    unreadable: { k: unreadable.length, n: folder.length },
    between: era.between ?? null,
    openingScore: era.openingScore,
    openedBy: era.openedBy ?? null,
    margin: era.margin ?? null,
    openingComponents: era.openingComponents ?? {},
    changeType: era.changeType ?? null,
    sustainedScore,
    seenKind,
    kindsDisagree: Boolean(seenKind && era.changeType && seenKind !== era.changeType),
    chips,
    kept,
    signatureChanges: (era.signatureChanges ?? []).map((c) => ({ ...c })),
    signatureLabels: (era.signatureLabels as unknown as Record<string, unknown>) ?? null,
    reading: era.verdict ? { model: era.verdictModel ?? MODEL_NOT_RECORDED, verdict: { ...era.verdict, layout: era.verdict.layout ?? null } } : null,
    pairSeen: era.pairSeen ?? null,
    verdictStruck: struck,
    confirmation: (era.confirmation as unknown as BoundaryRecordT["confirmation"]) ?? null,
    confidence: era.confidence ?? null,
    confidenceParts: {
      score,
      margin: era.margin ?? null,
      vision: era.verdict ? { verdict: era.verdict.verdict, confidence: era.verdict.confidence, struck } : null,
      sustained,
      readability: { thenReadable, nowReadable, afterReadableLagMonths: nowSide.lag },
      confirmation: era.confirmation?.status ?? null,
    },
    provisional: Boolean(era.provisional),
    suspectCapture: Boolean(era.suspectCapture),
    ownerChange: Boolean(era.ownerChange),
    why: { status: "not_run" },
  };
}
