import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Capture } from "./types.js";
import { RetryableError, withBackoff } from "../util/backoff.js";
import { precheckCapture } from "./precheck.js";
import { isTransientArchiveStatus } from "./checks.js";
import { monthSettlesAt } from "./months.js";
import { pacedFetch } from "../util/pace.js";
import { log } from "../util/log.js";

const CDX = "https://web.archive.org/cdx/search/cdx";
/**
 * Successful pages and redirects, for the first-capture and history queries (one row per digest or per
 * month is all they need). Brands whose root has answered 301/302 to a locale path for years
 * (microsoft.com, paypal.com, uber.com) have no 200 row at the root in those years; the redirect rows
 * are resolved to their target before rendering. No mimetype filter server-side: redirect rows carry
 * "unk" or "-", so the HTML test is done client-side on the 200 rows only.
 */
export const CDX_STATUS_FILTER = "^(200|30[1278])$";
// Appended by hand: URLSearchParams would merge repeated keys oddly in some clients.
const FILTERS = `&filter=statuscode:${encodeURIComponent(CDX_STATUS_FILTER)}`;
/**
 * The range query is two requests, because collapse=timestamp:8 keeps only the first row of each day
 * and that row is often the http->https or apex->www 301: one mixed query lost the day's 200 page
 * (nintendo.co.jp 2016-12 kept none of its four 200 days). Pages use the original 200 + text/html
 * filter; redirects are asked for separately and only fill days with no page row.
 */
export const CDX_PAGE_FILTERS = "&filter=statuscode:200&filter=mimetype:text/html";
export const CDX_REDIRECT_STATUS_FILTER = "^30[1278]$";
const REDIRECT_FILTERS = `&filter=statuscode:${encodeURIComponent(CDX_REDIRECT_STATUS_FILTER)}`;
const FIELDS = "timestamp,original,digest,statuscode,mimetype";
const HTML_MIMETYPE = /^(?:text\/html|application\/xhtml\+xml)\b/i;

interface CdxCache {
  host: string;
  from: string; // YYYYMM
  to: string;   // YYYYMM
  /** The page (200) query. */
  query: string;
  /** The redirect (3xx) query; absent in caches written before the range query was split. */
  redirectQuery?: string;
  fetchedAt: string;
  captures: Capture[];
}

interface FirstCaptureCache {
  host: string;
  query: string;
  fetchedAt: string;
  capture: Capture | null;
  /** Older captures that failed the pre-check (challenge pages, stubs) and were passed over. */
  skipped: number;
}

/** How many of the oldest distinct captures to pre-check when looking for the first real page. */
export const FIRST_CAPTURE_CANDIDATES = 10;

const toYYYYMM = (month: string) => month.replace("-", "");

/**
 * Two requests per brand, each collapsed to one row per day: successful HTML pages, and redirects.
 * About 4k rows for ten years of a large site, which is small enough to keep and gives retry neighbours
 * for free. mergeDailyRows joins them, one row per day, the page row when the day has one.
 */
export function buildCdxUrls(host: string, fromMonth: string, toMonth: string): { pages: string; redirects: string } {
  const q = new URLSearchParams({
    url: host,
    output: "json",
    from: toYYYYMM(fromMonth),
    to: toYYYYMM(toMonth),
    collapse: "timestamp:8",
    fl: FIELDS,
  });
  return { pages: `${CDX}?${q}${CDX_PAGE_FILTERS}`, redirects: `${CDX}?${q}${REDIRECT_FILTERS}` };
}

const isRedirectRow = (c: Capture) => c.status !== undefined && c.status >= 300 && c.status < 400;

/**
 * One row per day, oldest first: the day's page row when it has one, else its redirect row (which keeps
 * its 3xx status so pickForMonth and the pre-check know to resolve it).
 */
export function mergeDailyRows(pages: Capture[], redirects: Capture[]): Capture[] {
  const byDay = new Map<string, Capture>();
  for (const c of pages) {
    if (isRedirectRow(c)) continue;
    const day = c.timestamp.slice(0, 8);
    if (!byDay.has(day)) byDay.set(day, c);
  }
  for (const c of redirects) {
    if (!isRedirectRow(c)) continue;
    const day = c.timestamp.slice(0, 8);
    if (!byDay.has(day)) byDay.set(day, c);
  }
  return [...byDay.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

/**
 * A range cache is reusable unless it came from the single mixed 200+3xx query, whose per-day collapse
 * dropped 200 rows. Caches from the original 200-only query stay valid (they only lack redirect rows).
 */
export function isReusableRangeCache(cache: { query: string; redirectQuery?: string }): boolean {
  if (cache.redirectQuery) return true;
  let q = cache.query;
  try { q = decodeURIComponent(q); } catch { /* keep raw */ }
  return !/statuscode:[^&]*30/.test(q);
}

/**
 * CDX returns oldest first, so the first rows with the same filters are the oldest successful HTML
 * captures. Collapsed on digest so ten rows are ten different pages, not ten copies of a stub.
 */
export function buildFirstCaptureUrl(host: string): string {
  const q = new URLSearchParams({
    url: host, output: "json", limit: String(FIRST_CAPTURE_CANDIDATES), collapse: "digest", fl: FIELDS,
  });
  return `${CDX}?${q}${FILTERS}`;
}

interface HistoryCache { host: string; query: string; fetchedAt: string; captures: Capture[] }

/**
 * The archive's Availability API: one tiny request on a different host (archive.org, not
 * web.archive.org) that says whether any capture exists. Fast and rarely refused, so it is the
 * first thing `plan` asks. Null when the request itself failed, so the caller falls back to CDX.
 */
export async function checkAvailability(host: string): Promise<{ available: boolean; closest?: { timestamp: string; url: string } } | null> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(`https://archive.org/wayback/available?url=${encodeURIComponent(host)}`, { signal: ctl.signal }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const json = (await res.json()) as { archived_snapshots?: { closest?: { available?: boolean; timestamp?: string; url?: string } } };
    const c = json.archived_snapshots?.closest;
    return c?.available && c.timestamp ? { available: true, closest: { timestamp: c.timestamp, url: c.url ?? "" } } : { available: false };
  } catch {
    return null;
  }
}

/** One capture per month across all time: the brand's whole archive footprint in one small request. */
export function buildHistoryUrl(host: string): string {
  const q = new URLSearchParams({ url: host, output: "json", collapse: "timestamp:6", fl: FIELDS });
  return `${CDX}?${q}${FILTERS}`;
}

/** How many of a host's addresses the page list asks for at most; a list this long is cut off and says so. */
export const HOST_PAGES_LIMIT = 3000;

/**
 * Every address the archive kept as a page on one host, one row each (its first capture). Slow and cut off on a large
 * site (the rows come in address order), so it is only the fallback for a homepage whose links could not be read.
 */
export function buildHostPagesUrl(host: string, limit = HOST_PAGES_LIMIT): string {
  const q = new URLSearchParams({ url: host, matchType: "host", output: "json", collapse: "urlkey", fl: FIELDS, limit: String(limit) });
  return `${CDX}?${q}${CDX_PAGE_FILTERS}`;
}

/**
 * The domain's monthly capture history, cached for a day (unlike the range cache it must notice
 * a brand new domain getting its first capture). Empty means the archive has nothing for it.
 */
export async function loadHistory(opts: { host: string; cachePath: string }): Promise<Capture[]> {
  const cached = await readCache<HistoryCache>(opts.cachePath);
  if (cached && cached.host === opts.host && Date.now() - new Date(cached.fetchedAt).getTime() < 86_400_000) return cached.captures;
  const query = buildHistoryUrl(opts.host);
  const captures = await fetchCdx(query);
  await writeCache(opts.cachePath, { host: opts.host, query, fetchedAt: new Date().toISOString(), captures } satisfies HistoryCache);
  return captures;
}

/**
 * Rows by header name. With statuscode present: 200 rows are kept when their mimetype is HTML (or
 * missing), every 3xx row is kept, anything else is dropped. Without it (an older cache) rows pass
 * through unchanged and read as 200.
 */
export function parseCdxJson(body: string): Capture[] {
  if (!body.trim()) return [];
  const rows = JSON.parse(body) as string[][];
  if (rows.length === 0) return [];
  const [header, ...data] = rows;
  const ti = header.indexOf("timestamp");
  const oi = header.indexOf("original");
  const di = header.indexOf("digest");
  const si = header.indexOf("statuscode");
  const mi = header.indexOf("mimetype");
  const out: Capture[] = [];
  for (const r of data) {
    if (si < 0) { out.push({ timestamp: r[ti], original: r[oi], digest: r[di] }); continue; }
    const status = Number(r[si]);
    const mimetype = mi >= 0 ? r[mi] ?? "" : "";
    const redirect = status >= 300 && status < 400;
    const html = status === 200 && (!mimetype || mimetype === "-" || HTML_MIMETYPE.test(mimetype));
    if (!redirect && !html) continue;
    out.push({ timestamp: r[ti], original: r[oi], digest: r[di], status });
  }
  return out;
}

/** One CDX query, paced, behind the backoff. Whole-history queries of a busy homepage take longer than the default 30 s. */
export async function fetchCdx(url: string, opts: { timeoutMs?: number; attempts?: number } = {}): Promise<Capture[]> {
  return withBackoff(
    async () => {
      let res: Response;
      try {
        res = await pacedFetch(url, { headers: { "user-agent": "brandlore/0.1 (+https://github.com/notthamer)" }, timeoutMs: opts.timeoutMs ?? 30_000 });
      } catch (err) {
        // Connection resets and timeouts happen after a few quick CDX calls; they are the archive's mood, not ours.
        throw new RetryableError(`CDX network: ${(err as Error).message}`);
      }
      if (isTransientArchiveStatus(res.status)) throw new RetryableError(`CDX ${res.status}`, res.status);
      if (!res.ok) throw new Error(`CDX ${res.status}: ${await res.text()}`);
      return parseCdxJson(await res.text());
    },
    { attempts: opts.attempts ?? 5, baseMs: 2000, maxMs: 16_000, onRetry: (err, delay, attempt) => log.warn(`CDX ${err.message}, retry ${attempt} in ${(delay / 1000).toFixed(0)}s`) },
  );
}

async function readCache<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeCache(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2));
}

/** A range cache whose newest month has not settled is reused for this long, then asked again. */
export const UNSETTLED_RANGE_MAX_AGE_MS = 86_400_000;

/**
 * Does a range cache fetched at `fetchedAt` still hold every capture up to `toMonth`? A cache fetched after
 * toMonth settled (its close plus the archive's index lag) never expires: the past does not change. One
 * fetched before is reused for a day at most, and never once the month has settled, so the first run after
 * that asks again. Without this, a quarterly run in a quarter's first week froze the newest month for the
 * whole quarter: the cache covered the range and was never asked again.
 */
export function rangeCacheFresh(fetchedAt: string, toMonth: string, now: Date = new Date()): boolean {
  const fetched = new Date(fetchedAt).getTime();
  if (Number.isNaN(fetched)) return false;
  const settles = monthSettlesAt(toMonth).getTime();
  if (fetched >= settles) return true;
  if (now.getTime() >= settles) return false;
  return now.getTime() - fetched < UNSETTLED_RANGE_MAX_AGE_MS;
}

const fromYYYYMM = (m: string) => `${m.slice(0, 4)}-${m.slice(4, 6)}`;

/**
 * Load captures for [fromMonth, toMonth], reusing the cache file when it covers the range and is fresh for
 * it (rangeCacheFresh). A stale cache is asked again over the union of both ranges, so a wider earlier
 * run keeps its coverage.
 */
export async function loadCaptures(opts: { host: string; fromMonth: string; toMonth: string; cachePath: string; now?: Date }): Promise<Capture[]> {
  const from = toYYYYMM(opts.fromMonth);
  const to = toYYYYMM(opts.toMonth);
  const inRange = (c: Capture) => c.timestamp.slice(0, 6) >= from && c.timestamp.slice(0, 6) <= to;
  const cached = await readCache<CdxCache>(opts.cachePath);
  const covers = Boolean(cached && cached.host === opts.host && cached.from <= from && cached.to >= to && isReusableRangeCache(cached));
  if (cached && covers && rangeCacheFresh(cached.fetchedAt, opts.toMonth, opts.now)) {
    log.info(`CDX cache hit (${cached.captures.length} captures, fetched ${cached.fetchedAt})`);
    return cached.captures.filter(inRange);
  }
  if (cached && covers) log.info(`CDX cache from ${cached.fetchedAt} predates ${opts.toMonth} settling in the archive's index; asking again`);
  const qFrom = cached && covers ? cached.from : from;
  const qTo = cached && covers ? cached.to : to;
  const urls = buildCdxUrls(opts.host, fromYYYYMM(qFrom), fromYYYYMM(qTo));
  log.info(`CDX query ${urls.pages}`);
  const pages = await fetchCdx(urls.pages);
  log.info(`CDX redirect query ${urls.redirects}`);
  const redirects = await fetchCdx(urls.redirects);
  const captures = mergeDailyRows(pages, redirects);
  await writeCache(opts.cachePath, { host: opts.host, from: qFrom, to: qTo, query: urls.pages, redirectQuery: urls.redirects, fetchedAt: (opts.now ?? new Date()).toISOString(), captures } satisfies CdxCache);
  log.info(`CDX returned ${captures.length} daily captures (${pages.length} page days, ${captures.length - pages.length} redirect-only days)`);
  return captures.filter(inRange);
}

/**
 * The archive's oldest successful HTML capture that looks like a real page, cached forever (it
 * cannot get older). The oldest rows are pre-checked in order so a bot wall or a 3 KB stub is not
 * reported as "first seen"; if nothing passes, the oldest row is used anyway so every brand has a
 * start. Null when the archive has nothing. This is the first capture of the *domain*: for an old
 * domain it may predate the current company, and telling those apart is out of scope here.
 */
export async function loadFirstCapture(opts: { host: string; cachePath: string }): Promise<Capture | null> {
  const cached = await readCache<FirstCaptureCache>(opts.cachePath);
  if (cached && cached.host === opts.host) return cached.capture;
  const query = buildFirstCaptureUrl(opts.host);
  log.info(`CDX first-capture query ${query}`);
  const rows = await fetchCdx(query);
  let capture: Capture | null = rows[0] ?? null;
  let skipped = 0;
  let unjudged: string | undefined;
  for (const row of rows) {
    const verdict = await precheckCapture(row);
    if (verdict.ok) { capture = row; unjudged = verdict.archiveTrouble; break; }
    skipped++;
    log.info(`first capture ${row.timestamp} skipped (${verdict.reason})`);
  }
  // This cache is kept forever, so a capture taken only because the archive could not be asked is used for this run and not stored.
  if (unjudged) log.warn(`first capture ${capture?.timestamp} not judged (${unjudged}); not cached, the next run asks again`);
  else await writeCache(opts.cachePath, { host: opts.host, query, fetchedAt: new Date().toISOString(), capture, skipped } satisfies FirstCaptureCache);
  return capture;
}
