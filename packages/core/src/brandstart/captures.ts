/**
 * The domain's whole capture history at day level: page (200, HTML) and redirect (3xx) rows, one per day, the
 * page row when the day has one. Two CDX queries, cached at <brandstart>/captures.json and reused on later runs
 * (the bench reads the same list for every method).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { buildCdxUrls, fetchCdx, mergeDailyRows } from "../ingest/cdx.js";
import type { Capture } from "../ingest/types.js";
import { log } from "../util/log.js";

/** Before the archive's first crawl, so the range is the whole history. */
export const HISTORY_FROM_MONTH = "1996-01";
const CDX_TIMEOUT_MS = 180_000;

export interface CaptureSet {
  host: string;
  queries: { pages: string; redirects: string };
  /** The whole-range query failed and the rows were asked for one calendar year at a time. */
  byYear?: boolean;
  fetchedAt: string;
  /** Index queries this list cost (two), and the wall time they took. */
  requests: number;
  ms: number;
  pageDays: number;
  redirectDays: number;
  captures: Capture[];
}

export const capturesPath = (dir: string) => join(dir, "captures.json");
const nowMonth = (now: Date) => `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

export type RowFetcher = (url: string) => Promise<Capture[]>;

/** Cached when present (refresh: false), else asked of the archive. Throws when the archive cannot be reached. */
export async function loadAllCaptures(opts: { host: string; dir: string; refresh?: boolean; fetchRows?: RowFetcher; now?: Date }): Promise<CaptureSet> {
  const path = capturesPath(opts.dir);
  if (!opts.refresh) {
    try {
      const cached = JSON.parse(await readFile(path, "utf8")) as CaptureSet;
      if (cached.host === opts.host && Array.isArray(cached.captures)) return cached;
    } catch { /* not cached */ }
  }
  const fetchRows = opts.fetchRows ?? ((url: string) => fetchCdx(url, { timeoutMs: CDX_TIMEOUT_MS }));
  const now = nowMonth(opts.now ?? new Date());
  const queries = buildCdxUrls(opts.host, HISTORY_FROM_MONTH, now);
  const t0 = Date.now();
  log.info(`${opts.host}: whole-history CDX (pages, then redirects)`);
  let requests = 0;
  const ask = async (url: string) => { requests++; return fetchRows(url); };
  let pages: Capture[], redirects: Capture[];
  let byYear = false;
  try {
    pages = await ask(queries.pages);
    redirects = await ask(queries.redirects);
  } catch (err) {
    // A very busy homepage's whole history can be cut off mid-answer; the same rows, a year at a time.
    log.warn(`${opts.host}: whole-history CDX failed (${(err as Error).message.split("\n")[0]}); asking year by year`);
    byYear = true;
    pages = []; redirects = [];
    for (const [from, to] of yearRanges(HISTORY_FROM_MONTH, now)) {
      const q = buildCdxUrls(opts.host, from, to);
      pages.push(...await ask(q.pages));
      redirects.push(...await ask(q.redirects));
    }
  }
  const captures = mergeDailyRows(pages, redirects).map((c) => ({ ...c, status: c.status ?? 200 }));
  const set: CaptureSet = {
    host: opts.host, queries, ...(byYear ? { byYear } : {}), fetchedAt: new Date().toISOString(), requests, ms: Date.now() - t0,
    pageDays: captures.filter((c) => c.status === 200).length, redirectDays: captures.filter((c) => c.status !== 200).length, captures,
  };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(set));
  log.info(`${opts.host}: ${captures.length} capture days (${set.pageDays} pages, ${set.redirectDays} redirect-only)`);
  return set;
}

/** Calendar-year month ranges covering [from, to], YYYY-MM each. */
export function yearRanges(fromMonth: string, toMonth: string): [string, string][] {
  const out: [string, string][] = [];
  for (let y = Number(fromMonth.slice(0, 4)); y <= Number(toMonth.slice(0, 4)); y++) {
    out.push([y === Number(fromMonth.slice(0, 4)) ? fromMonth : `${y}-01`, y === Number(toMonth.slice(0, 4)) ? toMonth : `${y}-12`]);
  }
  return out;
}

export const isPageRow = (c: Capture) => (c.status ?? 200) === 200;
export const monthOf = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}`;
