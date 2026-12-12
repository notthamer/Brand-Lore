/**
 * Windows in days from picked capture timestamps (pre-registered, Stage 4): the core window C = (tsPrev, tsFirst]
 * and the search window S = C ± 91 days, both half-open the same way. One `windowFor` builds them for era
 * boundaries and for C2's synthetic quiet windows alike; nothing downstream knows which kind it was given.
 */
import { timestampToDate } from "../ingest/months.js";
import { fileChainKey } from "../history/months.js";
import { faceFileForKey } from "./stack.js";
import type { RelationT, WindowExtrasT } from "./schema.js";

/** S = C ± this many days. */
export const SEARCH_PAD_DAYS = 91;
/** A candidate, or an outside_window rejection, this close to its window's edge records edgeDays; nearEdge below it. */
export const EDGE_DAYS = 3;
export const DAY_MS = 86_400_000;

/** A half-open span (from, to] in epoch milliseconds. */
export interface Span { from: number; to: number }

export interface EventWindow {
  prevMonth: string;
  firstMonth: string;
  tsPrev: string;
  tsFirst: string;
  core: Span;
  search: Span;
}

/** The fields of a brand-history month record the window code reads. */
export interface WindowMonth {
  month: string;
  capture: string;
  ts?: string;
  faces?: { heading: FaceLike; body: FaceLike };
}
interface FaceLike { key: string; fileStem: string | null; classification?: string }

export const tsMs = (ts: string) => timestampToDate(ts).getTime();
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * The window between two months of a series: C from the picked capture of `prevMonth` (excluded) to that of
 * `firstMonth` (included), S padded by SEARCH_PAD_DAYS on both sides. Null when either month has no picked
 * timestamp or the months are not in order (the caller records `no_window`).
 */
export function windowFor(prevMonth: string, firstMonth: string, months: readonly WindowMonth[]): EventWindow | null {
  if (!(prevMonth < firstMonth)) return null;
  const tsPrev = months.find((m) => m.month === prevMonth)?.ts;
  const tsFirst = months.find((m) => m.month === firstMonth)?.ts;
  if (!tsPrev || !tsFirst) return null;
  const a = tsMs(tsPrev), b = tsMs(tsFirst);
  if (!(a < b)) return null;
  const pad = SEARCH_PAD_DAYS * DAY_MS;
  return { prevMonth, firstMonth, tsPrev, tsFirst, core: { from: a, to: b }, search: { from: a - pad, to: b + pad } };
}

export const inSpan = (ms: number, s: Span) => ms > s.from && ms <= s.to;
/** `s` widened by EDGE_DAYS on both sides: the facts a window looks at, so near-edge rejections are recorded (no tolerance is added to any decision). */
export const widened = (s: Span): Span => ({ from: s.from - EDGE_DAYS * DAY_MS, to: s.to + EDGE_DAYS * DAY_MS });

/** inside C, lead (before C, within S) or lag (after C). */
export function relationOf(ms: number, w: EventWindow): RelationT {
  return ms <= w.core.from ? "lead" : ms > w.core.to ? "lag" : "inside";
}

/** Days from C: 0 inside, else the distance to the nearer end. */
export function gapDays(ms: number, w: EventWindow): number {
  const d = ms <= w.core.from ? w.core.from - ms : ms > w.core.to ? ms - w.core.to : 0;
  return d / DAY_MS;
}

/** Days to the nearer end of a span, from inside or outside. */
export function edgeDays(ms: number, s: Span): number {
  return Math.min(Math.abs(ms - s.from), Math.abs(ms - s.to)) / DAY_MS;
}

export const round2 = (x: number) => Math.round(x * 100) / 100;

export function describeWindow(w: EventWindow) {
  const days = (s: Span) => round2((s.to - s.from) / DAY_MS);
  return {
    prevMonth: w.prevMonth, firstMonth: w.firstMonth, tsPrev: w.tsPrev, tsFirst: w.tsFirst,
    core: { from: iso(w.core.from), to: iso(w.core.to), days: days(w.core) },
    search: { from: iso(w.search.from), to: iso(w.search.to), days: days(w.search) },
  };
}

const CAPTURED = new Set(["ok", "gap", "suspect"]);

/**
 * Readable k of n in a span, by brand-history's definition: n counts the captured months (ok, gap or suspect), k the
 * ok ones (suspect is unreadable). A month with a picked timestamp is in the span when the timestamp is; a gap month
 * has none, so it counts only when its whole calendar month lies inside the span.
 */
export function readableIn(s: Span, months: readonly WindowMonth[]): { k: number; n: number } {
  let k = 0, n = 0;
  for (const m of months) {
    if (!CAPTURED.has(m.capture)) continue;
    let inside: boolean;
    if (m.ts) inside = inSpan(tsMs(m.ts), s);
    else {
      const [y, mo] = m.month.split("-").map(Number);
      const start = Date.UTC(y, mo - 1, 1), end = Date.UTC(y, mo, 1) - 1;
      inside = start > s.from && end <= s.to;
    }
    if (!inside) continue;
    n++;
    if (m.capture === "ok") k++;
  }
  return { k, n };
}

/**
 * The key a brand-history face chains on: the font file's family when its name carries one, else the family key. The
 * file stem is cleaned as stack faces are (faceFileForKey), so a chip face and the same file's stack face share a key.
 */
export function faceChainKeyOf(face: FaceLike | undefined): string | null {
  if (!face) return null;
  return fileChainKey({ file: faceFileForKey(face.fileStem), classification: face.classification }) || face.key;
}

/**
 * What a window's candidates are checked against, by one helper for era and synthetic windows: the heading and body
 * face keys at the window's start month (prevMonth) and end month (firstMonth), and whether the brand's headlines are
 * usable (quality.headlines.status ok).
 */
export function windowExtras(history: { months: readonly WindowMonth[]; quality: { headlines: { status: string } } }, w: EventWindow): WindowExtrasT {
  const by = new Map(history.months.map((m) => [m.month, m]));
  const side = (month: string) => {
    const f = by.get(month)?.faces;
    return { month, heading: faceChainKeyOf(f?.heading), body: faceChainKeyOf(f?.body) };
  };
  return { faces: { start: side(w.prevMonth), end: side(w.firstMonth) }, headlinesAvailable: history.quality.headlines.status === "ok" };
}
