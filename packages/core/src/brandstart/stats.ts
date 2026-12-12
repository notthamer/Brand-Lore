/**
 * The statistical layer of the brand-start comparison (pre-registered, DECISIONS 2026-11-01): captures as a Poisson
 * process with a local rate. A gap is improbable when p = exp(-λ·g) falls below α, with λ the lower of the capture
 * rates on either side of it; any gap of `hardGapDays` or more is flagged whatever its p. Segments are cut at every
 * flagged gap. Pure: day numbers in, gaps and segments out.
 */

/** The user's parameters, unchanged. */
export const STAT_PARAMS = { k: 10, alpha: 1e-3, minGapDays: 90, hardGapDays: 730 } as const;
export type StatParams = { k: number; alpha: number; minGapDays: number; hardGapDays: number };

/** Days since 1970-01-01 (UTC) of a 14-digit archive timestamp (only YYYYMMDD is read). */
export function dayNumber(ts: string): number {
  return Math.floor(Date.UTC(Number(ts.slice(0, 4)), Number(ts.slice(4, 6)) - 1, Number(ts.slice(6, 8))) / 86_400_000);
}

export interface Gap {
  /** Index of the capture before the gap; the one after is i + 1. */
  i: number;
  /** Day numbers of the captures either side. */
  start: number;
  end: number;
  days: number;
  /** Captures per day over the k captures up to and including i, and over the k + 1 from i + 1; null when undefined. */
  rateBefore: number | null;
  rateAfter: number | null;
  /** The rate used: the lower defined side rate, else the global rate. */
  lambda: number;
  expected: number;
  p: number;
  flagged: boolean;
  /** Flagged by the hard limit alone (p was not below α). */
  byHardLimit: boolean;
}

/** (len(w) - 1) / span over a window of day numbers; null with fewer than two captures or a zero span. */
function windowRate(w: number[]): number | null {
  if (w.length < 2) return null;
  const span = w[w.length - 1] - w[0];
  return span > 0 ? (w.length - 1) / span : null;
}

/**
 * Every gap of at least minGapDays between consecutive captures, with its local rate and p, flagged or not.
 * `days` must be sorted ascending (one capture per day is the normal input; repeated days are zero gaps).
 */
export function scanGaps(days: number[], params: StatParams = STAT_PARAMS): Gap[] {
  const n = days.length;
  const out: Gap[] = [];
  if (n < 2) return out;
  const globalSpan = days[n - 1] - days[0];
  const globalRate = globalSpan > 0 ? (n - 1) / globalSpan : 0;
  for (let i = 0; i < n - 1; i++) {
    const g = days[i + 1] - days[i];
    if (g < params.minGapDays) continue;
    const rateBefore = windowRate(days.slice(Math.max(0, i - params.k + 1), i + 1));
    const rateAfter = windowRate(days.slice(i + 1, i + 1 + params.k + 1));
    const defined = [rateBefore, rateAfter].filter((r): r is number => r !== null);
    const lambda = defined.length ? Math.min(...defined) : globalRate;
    const expected = lambda * g;
    const p = Math.exp(-expected);
    const improbable = p < params.alpha;
    const hard = g >= params.hardGapDays;
    out.push({ i, start: days[i], end: days[i + 1], days: g, rateBefore, rateAfter, lambda, expected, p, flagged: improbable || hard, byHardLimit: hard && !improbable });
  }
  return out;
}

/** The flagged gaps only, as the user's find_gaps returns them. */
export function findGaps(days: number[], params: StatParams = STAT_PARAMS): Gap[] {
  return scanGaps(days, params).filter((g) => g.flagged);
}

/** Cut the (sorted) items at each flagged gap's end capture: a gap at index i starts a new segment at i + 1. */
export function splitSegments<T>(items: T[], gaps: Pick<Gap, "i">[]): T[][] {
  if (items.length === 0) return [];
  const cuts = [...new Set(gaps.map((g) => g.i + 1))].filter((c) => c > 0 && c < items.length).sort((a, b) => a - b);
  const out: T[][] = [];
  let from = 0;
  for (const c of cuts) { out.push(items.slice(from, c)); from = c; }
  out.push(items.slice(from));
  return out;
}
