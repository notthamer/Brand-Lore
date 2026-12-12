import { realBrandName } from "./name.js";
/**
 * assembleHistory: the cache in, brand-history.json out. Pure: no I/O, no clock, no network, no model. run.ts reads
 * the files and writes the result; guards.ts decides whether it may be written.
 */
import type { BrandSystem } from "../extract/schema.js";
import { representative, smoothPrimaries, type MonthBrand } from "../detect/eras.js";
import type { ErasFile } from "../detect/run.js";
import type { Capture, Identity } from "../ingest/types.js";
import { PATH_TEMPLATES } from "../lib/paths.js";
import type { TimelineFileT } from "../timeline/schema.js";
import { attachTimeline } from "../timeline/attach.js";
import { decodeEntities } from "../util/entities.js";
import { titleDrafts } from "./chapters.js";
import { copySeries, type RawCopy } from "./copy.js";
import { assignSlots, boundaryRecord, decorateChips, eraId, eraReading, insightCaveats, monthsUsed, plateMonth, representativeBlock, type DetectEra } from "./eras.js";
import { addMonths, calendar, captureState, monthRecord, monthsBetween, type MonthInput } from "./months.js";
import { brandBlock } from "./prologue.js";
import { HISTORY_VERSION, MODEL_NOT_RECORDED, type BrandHistory, type CaptureRowT, type CaptureStateT, type CopyRowT, type MonthRecordT } from "./schema.js";
import { SURVIVAL, survivalTracks } from "./survival.js";
import { DAMAGED_CSS_SHARE, INCOHERENT_DRIFT_DAYS } from "./months.js";
import { FOLD_MIN_WORDS } from "./copy.js";
import { MODAL_MIN_SHARE } from "./chapters.js";

/** A cached vision verdict (confirm/<month>[.from-<prev>].json), for the markers that keep only a note. */
export interface ConfirmRecord { month: string; from?: string; verdict: { verdict: string; layout?: string; confidence?: string; note: string; broken_side?: string }; model?: string }

export interface HistoryInputs {
  host: string;
  url: string;
  provider: string;
  generatedAt: string;
  coreVersion: string;
  inputsHash: string;
  eras: ErasFile;
  identity: Identity | null;
  ingest: { from?: string; to?: string; step?: string } | null;
  cdx: { fetchedAt?: string; captures: Capture[] } | null;
  history: { fetchedAt?: string; captures: Capture[] } | null;
  first: { capture?: Capture } | null;
  /** Every month with a snapshot folder; months without one are unsampled. */
  months: MonthInput[];
  /** The extracted series as series.ts loads it (snapshot-rejected months already out), before broken months and smoothing. */
  series: MonthBrand[];
  logoSources: ReadonlyMap<string, string>;
  copy: RawCopy[];
  confirm: ConfirmRecord[];
  referenceAgreement: BrandHistory["quality"]["referenceAgreement"];
  /** The company timeline, when `brandlore timeline` has run. */
  timeline?: TimelineFileT | null;
}

export interface Assembled {
  history: BrandHistory;
  copy: CopyRowT[];
  captures: Record<string, CaptureRowT[]>;
}

const STEP_BY_GAP = (g: number): "monthly" | "quarterly" | "yearly" | "irregular" => (g === 1 ? "monthly" : g === 3 ? "quarterly" : g === 12 ? "yearly" : "irregular");
const plain = (s: string) => decodeEntities(s).replace(/\s+/g, " ").trim();
const capMonth = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}`;

/**
 * The sampling grid behind a list of months. `bridge` months (unreadable captures) join the grid only where they sit
 * on its step, so a failed capture does not read as a coarser step; an interior month that sits off the grid between
 * two on-grid neighbours (an extra month extracted for a comparison) is left out, so it does not read as a finer one.
 */
export function samplingGrid(months: string[], bridge: string[] = []): string[] {
  const own = new Set(months);
  const out: string[] = [];
  let step = 0;
  for (const m of [...new Set([...months, ...bridge])].sort()) {
    const last = out[out.length - 1];
    if (last && !own.has(m) && !(step && monthsBetween(last, m) % step === 0)) continue;
    if (!last && !own.has(m)) continue;
    out.push(m);
    if (out.length >= 2) step = monthsBetween(out[out.length - 2], m);
  }
  return out.filter((m, i) => {
    if (i === 0 || i === out.length - 1 || i < 2) return true;
    const before = monthsBetween(out[i - 2], out[i - 1]);
    return !(monthsBetween(out[i - 1], out[i + 1]) === before && monthsBetween(out[i - 1], m) !== before);
  });
}

/** Resolution stretches: where the screenshot step and the token step stay the same. */
export function resolutionStretches(window: { from: string; to: string }, folders: string[], tokens: string[], unreadable: string[] = []): BrandHistory["resolution"] {
  const label = (list: string[]) => {
    const sorted = list.filter((m) => m >= window.from && m <= window.to);
    const out = new Map<string, string>();
    for (let i = 0; i + 1 < sorted.length; i++) {
      const step = STEP_BY_GAP(monthsBetween(sorted[i], sorted[i + 1]));
      for (const m of calendar(sorted[i], addMonths(sorted[i + 1], -1))) out.set(m, step);
    }
    if (sorted.length) out.set(sorted[sorted.length - 1], sorted.length > 1 ? out.get(sorted[sorted.length - 2])! : "irregular");
    return out;
  };
  const shots = label(samplingGrid(folders)), toks = label(samplingGrid(tokens, unreadable));
  const out: BrandHistory["resolution"] = [];
  for (const m of calendar(window.from, window.to)) {
    const s = (shots.get(m) ?? "none") as BrandHistory["resolution"][number]["screenshotStep"];
    const t = (toks.get(m) ?? "none") as BrandHistory["resolution"][number]["tokenStep"];
    const last = out[out.length - 1];
    if (last && last.screenshotStep === s && last.tokenStep === t) last.to = m;
    else out.push({ from: m, to: m, screenshotStep: s, tokenStep: t });
  }
  return out;
}

/** Transient kinds from detection's reason text (detect/eras.ts writes these four forms). */
export function transientKinds(reason: string): ("reverted" | "campaign" | "vision_same" | "logo_not_seen_again")[] {
  const out: ("reverted" | "campaign" | "vision_same" | "logo_not_seen_again")[] = [];
  if (/^campaign:/.test(reason)) out.push("campaign");
  if (/^vision judged this month the same/.test(reason)) out.push("vision_same");
  if (/^reverted by /.test(reason)) out.push("reverted");
  if (/^logo change not seen again/.test(reason)) out.push("logo_not_seen_again");
  return out;
}

/** A minor marker's note, as settleBoundaries writes it, split back into its verdict fields. */
export function parseMinorNote(note: string): { verdict: string; layout: string | null; confidence: string | null; brokenSide: string | null; month: string | null; text: string } | null {
  const m = /^(same|refreshed|rebranded|different_site|broken_capture)(?:, layout (\w+), (\w+) confidence)?(?:, (before|after) (\d{4}-\d{2}))?: ([\s\S]*)$/.exec(note);
  if (!m) return null;
  return { verdict: m[1], layout: m[2] && m[2] !== "unknown" ? m[2] : null, confidence: m[3] ?? null, brokenSide: m[4] ?? null, month: m[5] ?? null, text: m[6] };
}

/**
 * The brand's own run on its domain. Detection marks a "different site" boundary that persists as an ownership change;
 * at medium or high confidence the eras before the last such change belong to a previous owner (a parked domain, an
 * unrelated business), so they are not the brand's chapters. They are cut here, the change becomes era I with no opening
 * boundary, and every per-month list is cut to match. `ownerFrom` is that era's first month, null when nothing changed.
 */
export function ownedEras(E: ErasFile): { eras: ErasFile; ownerFrom: string | null; lastPrevious: string | null } {
  const i = E.eras.map((e) => e.changeType === "ownership_change" && Boolean(e.ownerChange) && (e.confidence === "medium" || e.confidence === "high")).lastIndexOf(true);
  if (i <= 0) return { eras: E, ownerFrom: null, lastPrevious: null };
  const from = E.eras[i].start, lastPrevious = E.eras[i - 1].end;
  const { start, end, months, representative, insights, voice, voiceBasis, voiceModel } = E.eras[i];
  const first = { start, end, months, representative, insights, voice, voiceBasis, voiceModel, changes: [], openingScore: 0 } as unknown as ErasFile["eras"][number];
  const eras = [first, ...E.eras.slice(i + 1)].map((e, k) => ({ ...e, id: k + 1 }));
  const on = (m: string) => m >= from;
  return {
    eras: { ...E, eras, transients: E.transients.filter((t) => on(t.month)), minor: E.minor.filter((m) => on(m.month)), repositionings: E.repositionings.filter((r) => on(r.month)), brokenMonths: E.brokenMonths.filter((b) => on(b.month)) },
    ownerFrom: from,
    lastPrevious,
  };
}

export function assembleHistory(input: HistoryInputs): Assembled {
  const owned = ownedEras(input.eras);
  const E = owned.eras;
  const identity = input.identity;
  const metaMonths = input.months.filter((m) => m.meta).map((m) => m.month).sort();
  const firstFolder = metaMonths[0], lastFolder = metaMonths[metaMonths.length - 1];
  const from = [input.ingest?.from, firstFolder].filter((x): x is string => Boolean(x)).sort()[0] ?? E.eras[0].start;
  const to = [input.ingest?.to, lastFolder].filter((x): x is string => Boolean(x)).sort().pop() ?? E.eras[E.eras.length - 1].end;
  const firstCaptureMonth = input.first?.capture ? capMonth(input.first.capture.timestamp) : null;
  const brandStart = identity?.startMonth ?? firstCaptureMonth;
  const truncatedFrom = brandStart && brandStart < addMonths(from, -1) ? brandStart : null;
  const window = { from, to, defaulted: null, truncatedFrom };

  // The series detection read: broken months out, primaries smoothed, exactly as detectWithoutBroken ran it.
  const broken = new Set(E.brokenMonths.map((b) => b.month));
  const series = smoothPrimaries([...input.series].filter((m) => !broken.has(m.month)).sort((a, b) => a.month.localeCompare(b.month)));
  const seriesBy = new Map(series.map((m) => [m.month, m]));
  const sortedSeries = series.map((m) => m.month);

  const suspect = new Set<string>([...broken, ...E.eras.filter((e) => e.suspectCapture).map((e) => e.start), ...E.minor.filter((m) => m.suspectCapture).map((m) => m.month)]);
  const brokenReason = new Map<string, string>(E.brokenMonths.map((b) => [b.month, "broken_capture"]));
  const startMonth = owned.ownerFrom ? (identity?.startMonth && owned.lastPrevious && identity.startMonth > owned.lastPrevious && identity.startMonth <= owned.ownerFrom ? identity.startMonth : owned.ownerFrom) : identity?.startMonth ?? null;
  const rangeFrom = startMonth && startMonth < from ? startMonth : from;
  const inputBy = new Map(input.months.map((m) => [m.month, m]));
  const capture = new Map<string, CaptureStateT>();
  for (const m of calendar(rangeFrom, to)) capture.set(m, captureState({ month: m, meta: inputBy.get(m)?.meta ?? null }, { startMonth, firstEraStart: E.eras[0]?.start ?? null, window, suspect }));
  const { slots, spans } = assignSlots(E.eras, capture, to);

  // Markers, with the ones on gap or suspect months dropped and counted.
  const dropped: BrandHistory["quality"]["droppedMarkers"] = [];
  const onBadMonth = (kind: string, month: string) => { const c = capture.get(month) ?? "unsampled"; if (c === "gap" || c === "suspect") { dropped.push({ kind, month, capture: c }); return true; } return false; };
  const measuredAt = (month: string) => { const ex = inputBy.get(month)?.extraction; return ex?.kind === "reused" && ex.from ? ex.from : month; };
  const transientsRaw = E.transients.filter((t) => !onBadMonth("transient", t.month));
  const ownKinds = new Map(transientsRaw.map((t) => [t.month, transientKinds(t.reason)]));
  const transients = transientsRaw.map((t) => {
    const at = measuredAt(t.month);
    // A reuse group takes the kind of its measuredAt month.
    const kinds = at !== t.month && ownKinds.has(at) ? ownKinds.get(at)! : ownKinds.get(t.month)!;
    return { id: `m:transient:${t.month}`, month: t.month, kinds, measuredAt: at, score: t.score, chips: decorateChips(t.changes), reason: t.reason };
  });
  const confirmFor = (month: string, note: string) => input.confirm.find((c) => c.month === month && c.verdict.note === note);
  const minor = E.minor.filter((m) => !onBadMonth("minor", m.month)).map((m) => {
    const parsed = parseMinorNote(m.note);
    const rec = parsed ? confirmFor(m.suspectCapture && m.boundary ? m.boundary : m.month, parsed.text) : undefined;
    return {
      id: `m:minor:${m.month}`, month: m.month, score: m.score, chips: decorateChips(m.changes), openedBy: m.openedBy ?? null,
      suspectCapture: Boolean(m.suspectCapture), boundary: m.boundary ?? null, unconfirmed: !parsed,
      note: parsed ? null : m.note,
      reading: parsed ? { model: rec?.model ?? MODEL_NOT_RECORDED, verdict: parsed.verdict, layout: parsed.layout, confidence: parsed.confidence, brokenSide: parsed.brokenSide, note: parsed.text } : null,
    };
  });
  const starts = new Set(E.eras.map((e) => e.start));
  const repositionings = E.repositionings.filter((r) => !onBadMonth("repositioning", r.month)).map((r) => ({ id: `m:repositioning:${r.month}`, month: r.month, before: plain(r.before), after: plain(r.after), overlap: r.wordOverlap, atBoundary: starts.has(r.month) }));
  // Broken markers explain why their month is suspect, so they stay on it.
  const brokenMarkers = E.brokenMonths.map((b) => {
    const rec = confirmFor(b.boundary, b.note) ?? input.confirm.find((c) => c.verdict.note === b.note);
    return { id: `m:broken:${b.month}`, month: b.month, side: b.side, boundary: b.boundary, suspectCapture: true, reading: { model: rec?.model ?? MODEL_NOT_RECORDED, note: b.note } };
  });
  const refs = new Map<string, string[]>();
  for (const x of [...transients, ...minor, ...repositionings, ...brokenMarkers]) refs.set(x.month, [...(refs.get(x.month) ?? []), x.id]);

  const scoreBy = new Map(E.series.map((s) => [s.month, s]));
  const repMonths = new Map<string, string>();
  for (const e of E.eras) for (const m of e.months) repMonths.set(m, e.start);
  const months: MonthRecordT[] = [...capture.keys()].map((m) => {
    const inp: MonthInput = inputBy.get(m) ?? { month: m, meta: null, styleIndex: null, extraction: null, logo: null, hasReference: false, files: { hero: false, full: false } };
    const slot = slots.get(m) ?? { inEra: null, inBand: null };
    const c = capture.get(m)!;
    const s = scoreBy.get(m);
    return monthRecord(inp, {
      capture: c, inEra: slot.inEra, inBand: slot.inBand,
      inRepresentative: c === "ok" && repMonths.has(m),
      seriesBrand: seriesBy.get(m)?.brand,
      markerRefs: refs.get(m) ?? [],
      score: s ? { score: s.score, components: s.components } : undefined,
    });
  });
  const monthBy = new Map(months.map((r) => [r.month, r]));

  const copy = copySeries(input.copy, { brand: realBrandName(identity?.brandName) ?? undefined, host: input.host });
  const copyBy = new Map(copy.map((r) => [r.month, r]));
  const campaign = new Set(E.transients.filter((t) => t.reason.startsWith("campaign:")).map((t) => t.month));
  const drafts = titleDrafts(spans.map((s) => ({ start: s.start, snapshots: s.months.filter((m) => monthBy.get(m)?.capture === "ok") })), copyBy, { campaign, headlinesAvailable: E.headlines.status === "ok" });

  const eras = E.eras.map((e: DetectEra, i) => {
    const span = spans[i];
    // Only readable months count toward an era: a suspect month detection kept (a different_site start that did not
    // persist, a suspect minor month) leaves the era's months, and the representative is taken again without it.
    const readable = e.months.filter((m) => monthBy.get(m)?.capture === "ok");
    const tokenMonths = readable.filter((m) => seriesBy.has(m)).map((m) => ({ month: m, brand: seriesBy.get(m)!.brand as BrandSystem, tokens: monthBy.get(m)!.tokens, model: monthBy.get(m)!.reading?.model }));
    const rep = readable.length === e.months.length ? e.representative : tokenMonths.length ? representative(tokenMonths.map((t) => seriesBy.get(t.month)!)) : null;
    const next = E.eras[i + 1];
    return {
      id: eraId(e.start), number: i + 1,
      start: e.start, end: span.end, lastListedMonth: e.end, months: readable,
      monthsUsed: monthsUsed(span, monthBy),
      durationToNextMonths: next ? monthsBetween(e.start, next.start) : null,
      firstTs: monthBy.get(e.start)?.ts ?? null, lastTs: monthBy.get(span.end)?.ts ?? null,
      plateMonth: rep ? plateMonth(rep, tokenMonths) : null,
      changeType: e.changeType ?? null, confidence: e.confidence ?? null,
      representative: rep ? representativeBlock(rep, tokenMonths) : null,
      reading: eraReading(e, E.eras[i - 1]),
      insights: (e.insights as unknown as Record<string, unknown>) ?? null,
      caveats: insightCaveats(e.insights),
      titleDraft: drafts[i],
    };
  });

  const boundaries = E.eras.slice(1).map((e, i) => boundaryRecord(e, { number: i + 1, months: monthBy, series: seriesBy, sortedSeries, logoSources: input.logoSources, thresholds: E.thresholds, brokenReason, nextStart: E.eras[i + 2]?.start ?? null }));

  const okMonths = months.filter((r) => r.capture === "ok").map((r) => r.month);
  const now = okMonths.length ? okMonths[okMonths.length - 1] : null;
  const breaks = boundaries.map((b) => b.firstMonth);
  const intervals = breaks.slice(1).map((m, i) => monthsBetween(breaks[i], m));
  const biggest = [...boundaries].sort((a, b) => b.openingScore - a.openingScore || a.firstMonth.localeCompare(b.firstMonth))[0];

  const survivalEras = E.eras.map((e) => ({ start: e.start, months: e.months.filter((m) => monthBy.get(m)?.capture === "ok") }));
  const survivalSeries = new Map(series.map((m) => [m.month, m.brand]));

  const cdxRows = input.cdx?.captures ?? [];
  const captures: Record<string, CaptureRowT[]> = {};
  for (const c of cdxRows) (captures[capMonth(c.timestamp)] ??= []).push({ ts: c.timestamp, digest: c.digest, ...(c.status !== undefined ? { status: c.status } : {}) });
  const perMonth = Object.keys(captures).sort().map((m) => ({ month: m, captures: captures[m].length, distinct: new Set(captures[m].map((r) => r.digest).filter(Boolean)).size }));

  const history: BrandHistory = {
    schemaVersion: HISTORY_VERSION,
    generatedAt: input.generatedAt,
    inputsHash: input.inputsHash,
    coreVersion: input.coreVersion,
    rendererRevision: null,
    provider: E.provider ?? input.provider,
    host: input.host,
    url: input.url,
    detectedAt: E.detectedAt,
    step: E.step,
    weights: E.weights as unknown as Record<string, number>,
    thresholds: E.thresholds as unknown as Record<string, number>,
    paths: { ...PATH_TEMPLATES },
    brand: { ...brandBlock({ host: input.host, identity, history: input.history?.captures ?? [], window }), ownerChange: owned.ownerFrom && owned.lastPrevious ? { from: owned.ownerFrom, lastPrevious: owned.lastPrevious } : null },
    archive: {
      firstCapture: input.first?.capture ? { ts: input.first.capture.timestamp, url: input.first.capture.original } : null,
      monthsEverCaptured: input.history ? new Set(input.history.captures.map((c) => capMonth(c.timestamp))).size : null,
      perMonth,
      cdxFetchedAt: input.cdx?.fetchedAt ?? null,
      historyFetchedAt: input.history?.fetchedAt ?? null,
    },
    resolution: resolutionStretches(window, metaMonths, months.filter((r) => r.capture === "ok" && r.tokens !== "none").map((r) => r.month), months.filter((r) => r.capture === "gap" || r.capture === "suspect").map((r) => r.month)),
    months,
    eras,
    boundaries,
    markers: { transients, minor, repositionings, broken: brokenMarkers },
    dna: { strict: { colors: E.dna.colors, fonts: E.dna.fonts }, drawn: false },
    survival: survivalTracks(survivalEras, survivalSeries),
    cadence: {
      intervals, n: intervals.length, breaks, now,
      monthsSinceLastBreak: now && breaks.length ? monthsBetween(breaks[breaks.length - 1], now) : null,
      biggestBreak: biggest ? { start: biggest.firstMonth, score: biggest.openingScore, margin: biggest.margin } : null,
    },
    quality: {
      confirmation: E.confirmation,
      partial: Boolean(E.partial),
      cost: E.cost,
      droppedMarkers: dropped,
      referenceAgreement: input.referenceAgreement,
      excludedMonths: E.excludedMonths ?? [],
      noBase: E.noBase ?? [],
      headlines: E.headlines as unknown as BrandHistory["quality"]["headlines"],
      method: {
        chips: "the boundary's own score on its base month → first month, smoothed series, top 3 without no-ops",
        kept: "colour roles within the representative cluster radius; type, shape and logo at component score 0",
        keptColourDeltaE: 0.05,
        survivalLinkDeltaE: SURVIVAL.linkDeltaE,
        survivalPresenceShare: +SURVIVAL.presenceShare.toFixed(4),
        survivalHueGuardDeg: SURVIVAL.hueGuardDeg,
        survivalHueGuardChroma: SURVIVAL.hueGuardChroma,
        headlineFoldMinWords: FOLD_MIN_WORDS,
        chapterModalMinShare: MODAL_MIN_SHARE,
        incoherentDriftDays: INCOHERENT_DRIFT_DAYS,
        damagedCssShare: DAMAGED_CSS_SHARE,
        representativeWeighting: "by month",
        now: "the latest readable month in the file",
      },
    },
    next: { status: "not_run" },
    lore: { status: "not_run" },
  };
  const T = input.timeline;
  if (T) {
    const placed = attachTimeline(T.events, history.eras.map((e) => e.start), history.boundaries);
    history.eras.forEach((e, i) => { e.during = placed.during[i]; });
    history.boundaries.forEach((b, i) => { b.alsoAtTheTime = placed.also[i]; });
    history.events = T.events;
    history.company = {
      profile: T.entity.profile, resolved: T.entity.resolved, generatedAt: T.generatedAt, prologue: placed.prologue, unplaced: placed.unplaced,
      sources: T.sources, searched: T.passes.map((p) => ({ pass: p.pass, classes: p.classes, status: p.status, queries: p.queries })),
      rejected: T.rejected.length, spendUsd: T.budget.spentUsd,
    };
  }
  return { history, copy, captures };
}
