/**
 * The twelve assembly guards (docs/brand-history-contract.md §7). Any failure rejects the build: run.ts writes
 * brand-history.rejected.json with every failure and leaves brand-history.json untouched.
 */
import { typeChip, WEIGHTS, type Component } from "../detect/score.js";
import type { ErasFile } from "../detect/run.js";
import type { MonthBrand } from "../detect/eras.js";
import type { Identity } from "../ingest/types.js";
import { timestampToDate } from "../ingest/months.js";
import { comparePair, displayValue } from "../lib/compare.js";
import type { ConfirmRecord } from "./assemble.js";
import { addMonths, calendar, monthsBetween } from "./months.js";
import { foundedVerified } from "./prologue.js";
import { MODEL_NOT_RECORDED, type BrandHistory } from "./schema.js";

export interface GuardContext {
  eras: ErasFile;
  identity: Identity | null;
  /** The style-pass model each month's extraction record names (resolved through reuse). */
  extractionModels: ReadonlyMap<string, string | undefined>;
  /** The detection series with primaries smoothed, by month. */
  series: ReadonlyMap<string, MonthBrand>;
  logoSources: ReadonlyMap<string, string>;
  /** The cached vision verdicts (confirm/*.json) the minor and broken markers were matched to. */
  confirm: readonly ConfirmRecord[];
}

const READ_KEYS = new Set(["voice", "startReason"]);

/** Paths of keys that must sit under a `reading` object but do not. */
function unreadModelFields(node: unknown, path: string[], out: string[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((x, i) => unreadModelFields(x, [...path, String(i)], out)); return; }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const under = path.includes("reading");
    if (!under && (READ_KEYS.has(k) || (k === "verdict" && v && typeof v === "object"))) out.push([...path, k].join("."));
    if (k === "insights") continue; // detection's own measurements; their audience label names its source
    unreadModelFields(v, [...path, k], out);
  }
}

function predictedOutsideNext(node: unknown, path: string[], out: string[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((x, i) => predictedOutsideNext(x, [...path, String(i)], out)); return; }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (path.length === 0 && k === "next") continue;
    if (k === "predicted") out.push([...path, k].join("."));
    predictedOutsideNext(v, [...path, k], out);
  }
}

export function runGuards(h: BrandHistory, ctx: GuardContext): string[] {
  const f: string[] = [];
  const fail = (n: number, msg: string) => f.push(`guard ${n}: ${msg}`);
  const month = new Map(h.months.map((m) => [m.month, m]));
  const cap = (m: string) => month.get(m)?.capture ?? "unsampled";
  const eraStarts = new Set(h.eras.map((e) => e.start));
  const breakIds = new Set(h.boundaries.map((b) => b.id));

  // 1. No gap or suspect month counts toward an era's representative.
  for (const e of h.eras) for (const m of e.months) if (cap(m) !== "ok") fail(1, `era ${e.start} takes its representative over ${m}, a ${cap(m)} month`);
  for (const m of h.months) if (m.inRepresentative && m.capture !== "ok") fail(1, `${m.month} is marked inRepresentative but is ${m.capture}`);

  // 2. Bands come from tsPrev and tsFirst.
  for (const b of h.boundaries) {
    if (!b.tsPrev || !b.tsFirst) { fail(2, `${b.id} lacks a capture timestamp on ${!b.tsPrev ? `prevMonth ${b.prevMonth}` : `firstMonth ${b.firstMonth}`}`); continue; }
    if (b.tsPrev >= b.tsFirst) fail(2, `${b.id}: tsPrev ${b.tsPrev} is not before tsFirst ${b.tsFirst}`);
    if (month.get(b.prevMonth)?.ts !== b.tsPrev || month.get(b.firstMonth)?.ts !== b.tsFirst) fail(2, `${b.id}: the band's timestamps are not the picked captures of ${b.prevMonth} and ${b.firstMonth}`);
    const days = +((timestampToDate(b.tsFirst).getTime() - timestampToDate(b.tsPrev).getTime()) / 86_400_000).toFixed(1);
    if (b.days !== days) fail(2, `${b.id}: days ${b.days} is not ${days}`);
    const band = calendar(addMonths(b.prevMonth, 1), addMonths(b.firstMonth, -1)).filter((m) => m > b.prevMonth && m < b.firstMonth);
    if (band.join() !== b.band.months.join()) fail(2, `${b.id}: band months are not the months strictly between ${b.prevMonth} and ${b.firstMonth}`);
    const slotted = h.months.filter((m) => m.inBand === b.id).map((m) => m.month);
    if (slotted.some((m) => !band.includes(m))) fail(2, `${b.id}: a slot outside its band is marked inBand`);
    const sw = (b as unknown as { window?: { switch?: { fromTs?: string; toTs?: string } } }).window?.switch;
    if (sw && ((sw.fromTs && sw.fromTs < b.tsPrev) || (sw.toTs && sw.toTs > b.tsFirst))) fail(2, `${b.id}: the switch lies outside (tsPrev, tsFirst]`);
  }

  // 3. Chips, contributions and the Then image describe one pair; before ≠ after. The pair is detection's base month
  // → the first month (or, when the first month is unreadable, the first readable series month after it).
  const detectEra = new Map(ctx.eras.eras.map((e) => [e.start, e]));
  const seriesMonths = [...ctx.series.keys()].sort();
  for (const b of h.boundaries) {
    const d = detectEra.get(b.eraStart);
    if (!d) { fail(3, `${b.id}: no detected era starts at ${b.eraStart}`); continue; }
    if (b.prevMonth !== d.prevMonth || b.baseMonth !== (d.baseMonth ?? d.prevMonth)) fail(3, `${b.id}: base ${b.baseMonth} and prev ${b.prevMonth} are not detection's ${d.baseMonth ?? d.prevMonth} and ${d.prevMonth}`);
    const movedNow = b.nowMonth !== b.firstMonth;
    const nowFollows = cap(b.firstMonth) !== "ok" && b.nowMonth > b.firstMonth && cap(b.nowMonth) === "ok" && ctx.series.has(b.nowMonth) && !seriesMonths.some((m) => m >= b.firstMonth && m < b.nowMonth && cap(m) === "ok");
    if (b.thenMonth !== b.baseMonth || (movedNow && !nowFollows)) fail(3, `${b.id}: chips are not on the base → first pair`);
    const thenMb = ctx.series.get(b.thenMonth), nowMb = ctx.series.get(b.nowMonth);
    const then = thenMb?.brand, now = nowMb?.brand;
    const comps = (movedNow ? (thenMb && nowMb ? comparePair(thenMb, nowMb).components : undefined) : d.openingComponents) as Record<string, number> | undefined;
    for (const c of b.chips) {
      if (c.before === c.after) fail(3, `${b.id}: chip ${c.component} reads ${c.before} on both sides`);
      if (!then || !now) { fail(3, `${b.id}: the pair ${b.thenMonth} → ${b.nowMonth} is not in the series`); break; }
      const t = c.component === "type" ? typeChip(then, now) : null; // a type chip names the role that moved
      if ((t ? t.before : displayValue(then, c.component as Component, ctx.logoSources)) !== c.before || (t ? t.after : displayValue(now, c.component as Component, ctx.logoSources)) !== c.after) fail(3, `${b.id}: chip ${c.component} does not read ${b.thenMonth} → ${b.nowMonth}`);
      const want = +(WEIGHTS[c.component as Component] * (comps?.[c.component] ?? Number.NaN)).toFixed(4);
      if (want !== c.contribution) fail(3, `${b.id}: chip ${c.component} contribution ${c.contribution} is not the boundary score's ${want}`);
    }
  }

  // 4. renders + gaps + unsampled = calendar months in each era's span.
  for (const e of h.eras) {
    const u = e.monthsUsed;
    const span = monthsBetween(e.start, e.end) + 1;
    if (u.renders + u.gaps + u.unsampled !== span || u.calendar !== span) fail(4, `era ${e.start}: renders ${u.renders} + gaps ${u.gaps} + unsampled ${u.unsampled} is not ${span}`);
    if (u.measured + u.reused + u.imageOnly + u.suspect !== u.renders) fail(4, `era ${e.start}: measured + reused + image only + suspect is not renders`);
  }

  // 5. Every transient has measuredAt; no marker sits on a gap or suspect month.
  for (const t of h.markers.transients) if (!t.measuredAt) fail(5, `transient ${t.month} has no measuredAt`);
  for (const x of [...h.markers.transients, ...h.markers.minor, ...h.markers.repositionings]) if (cap(x.month) === "gap" || cap(x.month) === "suspect") fail(5, `${x.id} sits on a ${cap(x.month)} month`);

  // 6. Cadence comes from detected boundaries only.
  const detected = ctx.eras.eras.slice(1).map((e) => e.start);
  if (h.cadence.breaks.join() !== detected.join() || h.boundaries.map((b) => b.firstMonth).join() !== detected.join()) fail(6, "cadence breaks are not the detected boundaries");
  const intervals = detected.slice(1).map((m, i) => monthsBetween(detected[i], m));
  if (h.cadence.intervals.join() !== intervals.join() || h.cadence.n !== intervals.length) fail(6, "cadence intervals are not break to break");

  // 7. foundedYear only with a verified source.
  if (h.brand.foundedYear !== null && !foundedVerified(h.brand.foundedSource)) fail(7, `foundedYear ${h.brand.foundedYear} from ${h.brand.foundedSource}`);

  // 8. Every model-written field sits under reading{model}, copied from the records.
  const stray: string[] = [];
  unreadModelFields(h, [], stray);
  for (const p of stray) fail(8, `${p} is model-written and not under a reading`);
  for (const b of h.boundaries) {
    const e = detectEra.get(b.eraStart);
    if (e?.verdict && b.reading?.model !== (e.verdictModel ?? MODEL_NOT_RECORDED)) fail(8, `${b.id}: verdict model ${b.reading?.model} is not the recorded ${e.verdictModel ?? MODEL_NOT_RECORDED}`);
    if (!e?.verdict && b.reading) fail(8, `${b.id}: a verdict reading with no verdict on record`);
  }
  for (const e of h.eras) {
    const d = detectEra.get(e.start) ?? ctx.eras.eras.find((x) => x.start === e.start);
    if (d?.voice && e.reading?.model !== (d.voiceModel ?? MODEL_NOT_RECORDED)) fail(8, `era ${e.start}: voice model ${e.reading?.model} is not the recorded ${d.voiceModel ?? MODEL_NOT_RECORDED}`);
    if (!d?.voice && e.reading) fail(8, `era ${e.start}: a voice reading with no voice on record`);
  }
  if (ctx.identity && h.brand.reading?.model !== ctx.identity.model) fail(8, `brand reading model ${h.brand.reading?.model} is not identity.json's ${ctx.identity.model}`);
  // Marker readings: the model of a confirm/ record carrying the same note at the marker's month or boundary.
  const recordedModels = (note: string, at: (string | null | undefined)[], anyMonth: boolean) => {
    const same = ctx.confirm.filter((c) => c.verdict.note === note);
    const near = same.filter((c) => at.includes(c.month));
    const recs = near.length || !anyMonth ? near : same;
    return new Set(recs.length ? recs.map((c) => c.model ?? MODEL_NOT_RECORDED) : [MODEL_NOT_RECORDED]);
  };
  for (const x of h.markers.minor) {
    if (!x.reading) continue;
    const ok = recordedModels(x.reading.note, [x.month, x.boundary], false);
    if (!ok.has(x.reading.model)) fail(8, `${x.id}: model ${x.reading.model} is not the confirm record's ${[...ok].join(" or ")}`);
  }
  for (const x of h.markers.broken) {
    const ok = recordedModels(x.reading.note, [x.boundary, x.month], true);
    if (!ok.has(x.reading.model)) fail(8, `${x.id}: model ${x.reading.model} is not the confirm record's ${[...ok].join(" or ")}`);
  }
  // A representative's reading names a style-pass model one of the era's months was extracted with.
  for (const e of h.eras) {
    if (!e.representative) continue;
    const ok = new Set(e.months.filter((m) => month.get(m)?.reading).map((m) => ctx.extractionModels.get(m) ?? MODEL_NOT_RECORDED));
    if (e.representative.reading && !ok.has(e.representative.reading.model)) fail(8, `era ${e.start}: representative model ${e.representative.reading.model} is not an extraction model of its months`);
    if (!e.representative.reading && ok.size) fail(8, `era ${e.start}: representative carries style-pass output without a reading`);
  }
  for (const m of h.months) {
    const modelWritten = Object.values(m.roleSource ?? {}).includes("style_pass") || (m.style?.keywords.length ?? 0) > 0;
    if (modelWritten && m.reading?.model !== (ctx.extractionModels.get(m.month) ?? MODEL_NOT_RECORDED)) fail(8, `${m.month}: style-pass model ${m.reading?.model} is not the extraction record's`);
  }

  // 9. Predicted content exists only under next, with predicted: true and no date field.
  const predicted: string[] = [];
  predictedOutsideNext(h, [], predicted);
  for (const p of predicted) fail(9, `${p} is predicted content outside next`);
  const next = h.next as Record<string, unknown>;
  if (next.status !== "not_run" && next.predicted !== true) fail(9, "next is not marked predicted: true");
  for (const k of Object.keys(next)) if (/date|month|^ts$|Ts$/i.test(k)) fail(9, `next carries a date field ${k}`);

  // 10. Ids for eras, breaks and tracks are stable: derived from content, unique.
  const unique = (kind: string, ids: string[]) => { const s = new Set(ids); if (s.size !== ids.length) fail(10, `${kind} ids are not unique`); };
  for (const e of h.eras) if (e.id !== `e:${e.start}`) fail(10, `era id ${e.id} is not derived from its start`);
  for (const b of h.boundaries) if (b.id !== `b:${b.firstMonth}` || b.eraStart !== b.firstMonth) fail(10, `break id ${b.id} is not derived from its first month`);
  for (const t of h.survival) {
    const base = t.kind === "colour" ? `t:colour:${t.pool}-${t.shades[0]?.hex.replace("#", "").toLowerCase()}` : `t:face:heading-${t.face?.key.replace(/[^a-z0-9]+/g, "-")}`;
    if (t.trackId !== base && t.trackId !== `${base}-${t.since}`) fail(10, `track id ${t.trackId} is not derived from its first shade`);
  }
  for (const x of [...h.markers.transients, ...h.markers.minor, ...h.markers.repositionings, ...h.markers.broken]) if (!new RegExp(`^m:(transient|minor|repositioning|broken):${x.month}$`).test(x.id)) fail(10, `marker id ${x.id} is not derived from its month`);
  unique("era", h.eras.map((e) => e.id)); unique("break", h.boundaries.map((b) => b.id)); unique("track", h.survival.map((t) => t.trackId));
  for (const m of h.months) {
    if (m.inEra && !eraStarts.has(m.inEra)) fail(10, `${m.month} points at a missing era ${m.inEra}`);
    if (m.inBand && !breakIds.has(m.inBand)) fail(10, `${m.month} points at a missing break ${m.inBand}`);
  }

  // 11. An era's end is its last readable month.
  for (const e of h.eras) {
    if (cap(e.end) !== "ok") fail(11, `era ${e.start} ends on ${e.end}, a ${cap(e.end)} month`);
    const later = h.months.filter((m) => m.inEra === e.start && m.month > e.end);
    if (later.length) fail(11, `era ${e.start} holds ${later[0].month}, after its end ${e.end}`);
  }

  // 12. No chip value comes from a gap or suspect month.
  for (const b of h.boundaries) for (const m of [b.thenMonth, b.nowMonth]) if (b.chips.length && cap(m) !== "ok") fail(12, `${b.id}: chips read ${m}, a ${cap(m)} month`);
  for (const t of h.markers.transients) if (t.chips.length && (cap(t.measuredAt) === "gap" || cap(t.measuredAt) === "suspect")) fail(12, `${t.id}: chips read ${t.measuredAt}, a ${cap(t.measuredAt)} month`);
  return f;
}
