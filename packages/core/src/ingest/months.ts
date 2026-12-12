import type { Capture, MonthPlan, Step } from "./types.js";

/** Accepts "YYYY" or "YYYY-MM"; returns [year, month] with month defaulting as given. */
function parseBound(s: string, defaultMonth: number): [number, number] {
  const m = /^(\d{4})(?:-(\d{1,2}))?$/.exec(s.trim());
  if (!m) throw new Error(`Bad date "${s}". Use YYYY or YYYY-MM.`);
  const year = Number(m[1]);
  const month = m[2] ? Number(m[2]) : defaultMonth;
  if (month < 1 || month > 12) throw new Error(`Bad month in "${s}".`);
  return [year, month];
}

export const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;

/** YYYY-MM for the given instant, UTC. */
export function currentMonth(now: Date = new Date()): string {
  return monthKey(now.getUTCFullYear(), now.getUTCMonth() + 1);
}

/** YYYY-MM shifted by n months (negative goes back). */
export function shiftMonths(month: string, n: number): string {
  const [y, m] = parseBound(month, 1);
  const idx = y * 12 + (m - 1) + n;
  return monthKey(Math.floor(idx / 12), (idx % 12) + 1);
}

/**
 * Days the archive's CDX index trails its captures. Measured 2026-10-29/30: linear.app and nintendo.co.jp
 * both stopped at 10-23, about a week behind; twice that is the margin.
 */
export const INDEX_LAG_DAYS = 14;

/** When every capture of a month should be in the archive's index: the month's close plus INDEX_LAG_DAYS, UTC. */
export function monthSettlesAt(month: string): Date {
  const [y, m] = parseBound(month, 1);
  return new Date(Date.UTC(y, m, 1) + INDEX_LAG_DAYS * 86_400_000);
}

/** Default window when the user gives no start and the brand start is unknown: the last ten years. */
export const DEFAULT_WINDOW_MONTHS = 120;
/** When the identity step knows the brand start, the default runs from it, capped at fifteen years (60 quarters). */
export const BRAND_WINDOW_MONTHS = 180;

/**
 * Fill in missing bounds. `to` defaults to the current month; `from` defaults to ten years before
 * `to`, but never earlier than the archive's first capture, so a young site starts where it starts.
 * Explicit bounds are kept as given (a bare "YYYY" means Jan as a start and Dec as an end).
 */
export function resolveRange(opts: { from?: string; to?: string; firstCaptureMonth?: string; windowMonths?: number; now?: Date }): {
  from: string;
  to: string;
  defaulted: { from: boolean; to: boolean };
  /** Set when the brand's history starts before the window: the month to pass as --from for the full run. */
  truncatedFrom?: string;
} {
  const to = opts.to ? monthKey(...parseBound(opts.to, 12)) : currentMonth(opts.now);
  let from: string;
  let truncatedFrom: string | undefined;
  if (opts.from) {
    from = monthKey(...parseBound(opts.from, 1));
  } else {
    const window = opts.windowMonths ?? DEFAULT_WINDOW_MONTHS;
    const earliest = shiftMonths(to, -(window - 1));
    const first = opts.firstCaptureMonth;
    if (first && first > to) throw new Error(`The archive's first capture (${first}) is after "to" (${to}).`);
    // A start one month outside the window is not worth a truncation note; fifteen years and a month is fifteen years.
    const edge = shiftMonths(earliest, -1);
    from = first && first >= edge ? first : earliest;
    if (first && first < edge) truncatedFrom = first;
  }
  if (from > to) throw new Error(`"from" (${from}) is after "to" (${to}).`);
  return { from, to, defaulted: { from: !opts.from, to: !opts.to }, truncatedFrom };
}

const STEP_MONTHS: Record<Step, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/**
 * Every month between from and to, inclusive. "2019" means 2019-01 as a start and 2019-12 as an end.
 * Coarser steps are calendar-aligned: quarterly keeps Jan, Apr, Jul, Oct and yearly keeps Jan, so
 * snapshot folders stay YYYY-MM and refining to a finer step later only adds months.
 */
export function expandRange(from: string, to: string, step: Step = "monthly"): string[] {
  const [fy, fm] = parseBound(from, 1);
  const [ty, tm] = parseBound(to, 12);
  if (fy * 12 + fm > ty * 12 + tm) throw new Error(`"from" (${from}) is after "to" (${to}).`);
  const every = STEP_MONTHS[step];
  const out: string[] = [];
  for (let y = fy, m = fm; y * 12 + m <= ty * 12 + tm; m++) {
    if (m > 12) { m = 1; y++; }
    if ((m - 1) % every === 0) out.push(monthKey(y, m));
  }
  return out;
}

export function timestampToDate(ts: string): Date {
  const n = (a: number, b: number) => Number(ts.slice(a, b));
  return new Date(Date.UTC(n(0, 4), n(4, 6) - 1, n(6, 8), n(8, 10) || 0, n(10, 12) || 0, n(12, 14) || 0));
}

export const timestampToMonth = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}`;

export function groupByMonth(captures: Capture[]): Map<string, Capture[]> {
  const map = new Map<string, Capture[]>();
  for (const c of captures) {
    const key = timestampToMonth(c.timestamp);
    const list = map.get(key);
    if (list) list.push(c); else map.set(key, [c]);
  }
  return map;
}

/** How many different days we will try for one month before calling it a gap. */
export const MAX_CANDIDATES = 3;

/** A row the crawler got a page from, not a redirect. Rows from caches written before statuses were kept count as 200. */
const isPageRow = (c: Capture) => c.status === undefined || c.status === 200;

/**
 * What makes two candidates the same. A page row is its HTML, so its digest: byte-identical HTML cannot
 * render differently. A redirect row's digest hashes the identical 3xx body while its target depends on
 * the day, so redirect rows are told apart by day (microsoft.com 2020-01: 31 rows, one digest).
 */
export const candidateKey = (c: Capture) => (isPageRow(c) ? `page:${c.digest}` : `redirect:${c.timestamp.slice(0, 8)}`);

/**
 * Candidates = captures closest to noon on the 15th, one per candidateKey, at most MAX_CANDIDATES.
 * 200 rows come first; redirect rows are used only when a month has no page row at all, and each is
 * resolved to its target by the pre-check before any render.
 */
export function pickForMonth(captures: Capture[], month: string): Pick<MonthPlan, "candidates" | "primary" | "retry"> {
  if (captures.length === 0) return { candidates: [] };
  const pages = captures.filter(isPageRow);
  const pool = pages.length > 0 ? pages : captures;
  const [y, m] = month.split("-").map(Number);
  const mid = Date.UTC(y, m - 1, 15, 12);
  const sorted = [...pool].sort(
    (a, b) => Math.abs(timestampToDate(a.timestamp).getTime() - mid) - Math.abs(timestampToDate(b.timestamp).getTime() - mid),
  );
  const candidates: Capture[] = [];
  const seen = new Set<string>();
  for (const c of sorted) {
    const key = candidateKey(c);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(c);
    if (candidates.length === MAX_CANDIDATES) break;
  }
  return { candidates, primary: candidates[0], retry: candidates[1] };
}

/** "2024-07..2025-01,2021-07" -> every month listed, expanded and deduplicated, sorted. */
export function parseMonthList(spec: string): string[] {
  const out = new Set<string>();
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const range = part.split("..");
    if (range.length === 2) for (const m of expandRange(range[0], range[1])) out.add(m);
    else if (range.length === 1) out.add(monthKey(...parseBound(part, 1)));
    else throw new Error(`Bad month list "${spec}".`);
  }
  return [...out].sort();
}

/**
 * Months across a brand's addresses (earlier homes, ingest/homes.ts): a month is read from the brand's own domain when it holds a page
 * that month; otherwise from the earlier home whose stretch [from, until) covers it and holds a page then; otherwise as before (the
 * domain's own rows, redirects included). A home is never read at or after its move.
 */
export function planMonthsAcross(months: string[], captures: Capture[], homes: { host: string; from: string; until: string; captures: Capture[] }[]): MonthPlan[] {
  const own = groupByMonth(captures), hs = homes.map((h) => ({ ...h, by: groupByMonth(h.captures) }));
  return months.map((month) => {
    const mine = own.get(month) ?? [];
    if (mine.some(isPageRow)) return { month, ...pickForMonth(mine, month) };
    const home = hs.find((h) => h.from <= month && month < h.until && (h.by.get(month) ?? []).some(isPageRow));
    if (home) return { month, ...pickForMonth(home.by.get(month)!, month), host: home.host };
    return { month, ...pickForMonth(mine, month) };
  });
}

export function planMonths(months: string[], captures: Capture[]): MonthPlan[] {
  const grouped = groupByMonth(captures);
  return months.map((month) => ({ month, ...pickForMonth(grouped.get(month) ?? [], month) }));
}
