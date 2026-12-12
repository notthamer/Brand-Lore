/**
 * The content method's search (pre-registered, DECISIONS 2026-11-01): read today's page, walk back from the latest
 * segment while each earlier segment's representative still looks like today's site, then binary-search the first
 * capture that shows the brand inside the earliest matching segment (single-switch assumption).
 *
 * Redirect rows are followed through the archive to the capture they land on, across sites (the brand may first show
 * on the domain as a redirect to its own older domain), within REDIRECT_MAX_DRIFT_DAYS, and the landing page is what
 * is compared. Reads are cached per row timestamp, so the methods that share pages fetch each page once; every read
 * records the requests it took, so a method's cost is the same whichever method ran first.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Agent, request } from "node:https";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { brotliDecompressSync, constants as zlibConstants, gunzipSync, inflateRawSync, inflateSync } from "node:zlib";
import type { Capture } from "../ingest/types.js";
import { judgeRawHtml, rawUrl, rawTextOf, type Fetcher } from "../ingest/precheck.js";
import { BOT_WALL_PATTERNS, isTransientArchiveStatus, parseArchiveUrl, timestampDriftDays, WAYBACK_ERROR_PATTERNS, WAYBACK_OUTAGE_PATTERNS } from "../ingest/checks.js";
import { RetryableError, withBackoff } from "../util/backoff.js";
import { decodeBody } from "../util/decode.js";
import { decodeEntities } from "../util/entities.js";
import { log } from "../util/log.js";
import { Breaker, paceRequest } from "../util/pace.js";
import { sameSite } from "../util/slug.js";
import { isAmbiguous, MATCH_THRESHOLD, pageFeatures, similarity, type PageFeatures } from "./content.js";

/** A redirect row's landing capture further than this from the row is another time's page (the user's 45 days). */
export const REDIRECT_MAX_DRIFT_DAYS = 45;
const MAX_HOPS = 6;
const READ_TIMEOUT_MS = 30_000;
/**
 * Rows that failed with archive trouble (transient) tried around one bisection point before the search stops
 * unsettled. Rows that can never be read (junk, a landing too far away, a 403) do not count: the search steps past
 * them through the whole open interval.
 */
export const MAX_FAILURES_PER_STEP = 4;
/**
 * The reference is the latest page row that is a real page (the pre-check's verdict: a title, not a challenge or
 * error page, not a stub). Tried one row per month, newest first, within this many calendar months of the newest
 * page row: a site behind a bot wall can have a year of challenge pages as its newest captures.
 */
export const REFERENCE_MONTHS = 36;
/** Page rows tried per earlier segment for its representative. */
export const REPRESENTATIVE_TRIES = 3;
/** A page with no title and fewer words than this says nothing about who held the domain (a challenge or loader shell). */
export const JUNK_MAX_WORDS = 20;

export interface PageRead {
  /** The row read: its timestamp, URL and status as the index has them. */
  ts: string;
  original: string;
  status: number;
  ok: boolean;
  reason?: string;
  /** Archive trouble (throttling, outage, network): never cached, a rerun asks again. */
  transient?: boolean;
  /** The capture the playback landed on, after any redirects. */
  landed?: { timestamp: string; original: string; host: string };
  /** Landed on another registrable domain than the one asked about. */
  crossSite?: boolean;
  hops: number;
  /** HTTP requests this read took (redirect hops and retries included) and its wall time. */
  requests: number;
  ms: number;
  features?: PageFeatures;
  /** The pre-check (judgeRawHtml) passes: a real page, usable as the reference. */
  realPage?: boolean;
  /** Read, but not the site's content (a challenge or error page, a title-less near-empty shell): no evidence either way. */
  junk?: string;
  /** For the model: the title as written, the meta description and the start of the text. */
  rawTitle?: string;
  description?: string;
  textSample?: string;
  /** Set on a read served from the cache in this run (not stored). */
  cached?: boolean;
}

export interface Reader { read(c: Capture): Promise<PageRead> }

const hostOf = (url: string) => { try { return new URL(url).hostname.toLowerCase(); } catch { return ""; } };
const monthNumber = (ts: string) => Number(ts.slice(0, 4)) * 12 + Number(ts.slice(4, 6)) - 1;

/**
 * A read that fails the same way on every attempt: response headers over the client's limit, a body whose gzip
 * stream is corrupt. Not archive trouble, so it is cached like a 403 and never retried.
 */
export class UnreadableError extends Error {
  constructor(message: string) { super(message); this.name = "UnreadableError"; }
}
const PERMANENT_CODES = new Set(["UND_ERR_HEADERS_OVERFLOW", "HPE_HEADER_OVERFLOW", "Z_DATA_ERROR", "Z_BUF_ERROR"]);
/** The error code, on the error or down its cause chain, of a failure that will repeat. */
export function permanentCode(err: unknown): string | undefined {
  let e = err as { code?: unknown; cause?: unknown } | undefined;
  for (let depth = 0; e && depth < 6; depth++, e = e.cause as typeof e) if (typeof e.code === "string" && PERMANENT_CODES.has(e.code)) return e.code;
  return undefined;
}

/**
 * pacedFetch's timeout covers the response headers only; a body that stalls afterwards would hang the read for
 * as long as the socket allows (one read took 25 minutes). The body gets its own deadline, and an unread body is
 * cancelled without waiting on it.
 */
async function bodyWithin(res: Response, ms: number): Promise<Uint8Array> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new RetryableError(`body not received within ${ms / 1000}s`)), ms); });
  try {
    return new Uint8Array(await Promise.race([res.arrayBuffer(), deadline]));
  } catch (err) {
    discard(res);
    if (err instanceof RetryableError) throw err;
    const code = permanentCode(err);
    if (code) throw new UnreadableError(`unreadable body: ${code}`);
    throw new RetryableError(`body: ${(err as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}
const discard = (res: Response) => { res.body?.cancel().catch(() => {}); };

/** The content-encoding the archive declared, kept by archiveFetch, which leaves decoding to decodeContent. */
export const RAW_ENCODING_HEADER = "x-brandlore-raw-content-encoding";
const archiveAgent = new Agent({ keepAlive: true, maxSockets: 2 });

/**
 * Archive playback over node:https, not fetch: fetch decompresses by the declared content-encoding, and the archive
 * can declare gzip over a body that is plain HTML (fetch then fails with Z_DATA_ERROR, or never settles). Paced like
 * pacedFetch; response headers up to 64 KB (playback repeats a page's long security-policy headers); the body is
 * returned raw, and decodeContent decides from its bytes.
 */
export const archiveFetch: Fetcher = async (url, init) => {
  await paceRequest(url);
  return new Promise<Response>((resolve, reject) => {
    const req = request(url, { method: "GET", agent: archiveAgent, maxHeaderSize: 64 * 1024, headers: { "accept-encoding": "gzip, deflate, br", "user-agent": "brandlore/0.1 (brand-start comparison)" } }, (res) => {
      clearTimeout(timer);
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (v === undefined || k === "content-length" || k === "transfer-encoding" || k === "connection" || k === "keep-alive") continue;
        const name = k === "content-encoding" ? RAW_ENCODING_HEADER : k;
        for (const one of Array.isArray(v) ? v : [v]) { try { headers.append(name, one); } catch { /* a value Headers refuses */ } }
      }
      const status = res.statusCode ?? 0;
      const noBody = status === 204 || status === 304;
      if (noBody) res.resume();
      resolve(new Response(noBody ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), { status, headers }));
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error(`no response within ${init.timeoutMs / 1000}s`), { code: "ETIMEDOUT" })), init.timeoutMs);
    req.on("error", (err) => { clearTimeout(timer); reject(err); });
    req.end();
  });
};

/**
 * The page's bytes from a raw body: a gzip stream (by its magic bytes, whatever the header says) is inflated, a
 * truncated one as far as it goes; a body that starts like markup is taken as it is; brotli or deflate is tried
 * when declared and the bytes kept when it fails. A body with gzip's magic bytes that will not inflate is unreadable.
 */
export function decodeContent(buf: Uint8Array, declared: string | null): Uint8Array {
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    try { return new Uint8Array(gunzipSync(buf, { finishFlush: zlibConstants.Z_SYNC_FLUSH })); }
    catch (err) { throw new UnreadableError(`unreadable body: ${(err as { code?: string }).code ?? "gzip"}`); }
  }
  let i = 0;
  while (i < buf.length && i < 512 && (buf[i] === 0x20 || buf[i] === 0x0a || buf[i] === 0x0d || buf[i] === 0x09 || buf[i] === 0xef || buf[i] === 0xbb || buf[i] === 0xbf)) i++;
  if (buf[i] === 0x3c) return buf;
  const enc = (declared ?? "").trim().toLowerCase();
  if (enc === "br") { try { return new Uint8Array(brotliDecompressSync(buf)); } catch { return buf; } }
  if (enc === "deflate") { try { return new Uint8Array(inflateSync(buf)); } catch { try { return new Uint8Array(inflateRawSync(buf)); } catch { return buf; } } }
  return buf;
}
const DESCRIPTION = [/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i, /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i];
const RAW_TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i;

/** Raw pages of one domain through the archive, cached by row timestamp in one JSON file. */
export class PageReader implements Reader {
  private cache: Record<string, PageRead> = {};
  private loaded = false;
  private readonly fetcher: Fetcher;
  constructor(private readonly opts: { host: string; cachePath?: string; fetcher?: Fetcher; breaker?: Breaker; backoff?: { attempts: number; baseMs: number; maxMs: number }; bodyTimeoutMs?: number }) {
    this.fetcher = opts.fetcher ?? archiveFetch;
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.opts.cachePath) return;
    try { this.cache = JSON.parse(await readFile(this.opts.cachePath, "utf8")) as Record<string, PageRead>; } catch { this.cache = {}; }
  }

  private async save(): Promise<void> {
    if (!this.opts.cachePath) return;
    await mkdir(dirname(this.opts.cachePath), { recursive: true });
    await writeFile(this.opts.cachePath, JSON.stringify(this.cache));
  }

  /** One archive request behind the backoff; throws RetryableError when the archive stays in trouble. */
  private async get(url: string, count: () => void): Promise<Response> {
    const b = this.opts.backoff ?? { attempts: 4, baseMs: 3000, maxMs: 20_000 };
    return withBackoff(async () => {
      count();
      let res: Response;
      try {
        res = await this.fetcher(url, { redirect: "manual", timeoutMs: READ_TIMEOUT_MS });
      } catch (err) {
        const code = permanentCode(err);
        if (code) throw new UnreadableError(`unreadable: ${code}`);
        throw new RetryableError(`network: ${(err as Error).message}`);
      }
      if (isTransientArchiveStatus(res.status)) { discard(res); throw new RetryableError(`archive ${res.status}`, res.status); }
      return res;
    }, { ...b, onRetry: (err, delay, attempt) => log.warn(`${this.opts.host}: ${err.message}, retry ${attempt} in ${(delay / 1000).toFixed(0)}s`) });
  }

  async read(c: Capture): Promise<PageRead> {
    await this.load();
    const hit = this.cache[c.timestamp];
    if (hit) return { ...hit, cached: true };
    const r = await this.fetchRead(c);
    if (r.transient) await this.opts.breaker?.fail(r.reason ?? "archive trouble");
    else {
      this.opts.breaker?.ok();
      this.cache[c.timestamp] = r;
      await this.save();
    }
    return r;
  }

  private async fetchRead(c: Capture): Promise<PageRead> {
    const t0 = Date.now();
    let requests = 0;
    const base = { ts: c.timestamp, original: c.original, status: c.status ?? 200 };
    const fail = (reason: string, hops: number, transient = false): PageRead => ({ ...base, ok: false, reason, hops, requests, ms: Date.now() - t0, ...(transient ? { transient } : {}) });
    let url = rawUrl(c);
    try {
      for (let hop = 0; hop <= MAX_HOPS; hop++) {
        const res = await this.get(url, () => { requests++; });
        if (res.status >= 300 && res.status < 400) {
          discard(res);
          const loc = res.headers.get("location");
          if (!loc) return fail(`redirect ${res.status} without a Location`, hop);
          const next = new URL(loc, "https://web.archive.org/").href;
          if (!next.startsWith("https://web.archive.org/") || !parseArchiveUrl(next)) return fail(`redirect leaves the archive: ${next.slice(0, 80)}`, hop);
          if (next === url) return fail("redirect loops on itself", hop);
          url = next;
          continue;
        }
        if (res.status !== 200) { discard(res); return fail(`status ${res.status}`, hop); }
        const arch = parseArchiveUrl(url);
        const landedTs = arch?.timestamp ?? c.timestamp;
        const landedOriginal = arch?.original ?? c.original;
        if (landedTs.length === 14 && timestampDriftDays(c.timestamp, landedTs) > REDIRECT_MAX_DRIFT_DAYS) {
          discard(res);
          return fail(`landed on ${landedTs}, more than ${REDIRECT_MAX_DRIFT_DAYS} days away`, hop);
        }
        const buf = decodeContent(await bodyWithin(res, this.opts.bodyTimeoutMs ?? READ_TIMEOUT_MS), res.headers.get(RAW_ENCODING_HEADER));
        const { text: html } = decodeBody(buf, res.headers.get("content-type"), "html");
        const head = html.slice(0, 4096);
        if (WAYBACK_OUTAGE_PATTERNS.some((re) => re.test(head))) return fail("archive outage page", hop, true);
        if (WAYBACK_ERROR_PATTERNS.some((re) => re.test(head))) return fail("archive error page", hop);
        const rawTitle = decodeEntities(RAW_TITLE.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim();
        const wall = BOT_WALL_PATTERNS.find((re) => re.test(rawTitle));
        if (wall) return fail(`challenge page: ${wall.source.slice(0, 30)}`, hop);
        const landedHost = hostOf(landedOriginal) || hostOf(c.original);
        const features = pageFeatures(html);
        const judged = judgeRawHtml(200, html, buf.byteLength);
        const reason = judged.ok ? undefined : judged.reason;
        const junk = reason && (/^(bot wall|matches|reload stub)/.test(reason) || (reason === "no title" && features.vocab.length < JUNK_MAX_WORDS)) ? reason : undefined;
        const description = decodeEntities(DESCRIPTION.map((re) => re.exec(html)?.[1]).find(Boolean) ?? "").replace(/\s+/g, " ").trim();
        return {
          ...base, ok: true, hops: hop, requests, ms: Date.now() - t0,
          landed: { timestamp: landedTs, original: landedOriginal, host: landedHost },
          crossSite: !sameSite(this.opts.host, landedHost),
          features, realPage: judged.ok && !judged.archiveTrouble, ...(junk ? { junk } : {}),
          rawTitle: rawTitle.slice(0, 160), description: description.slice(0, 240),
          textSample: decodeEntities(rawTextOf(html)).replace(/\s+/g, " ").slice(0, 500),
        };
      }
      return fail(`more than ${MAX_HOPS} redirect hops`, MAX_HOPS);
    } catch (err) {
      if (err instanceof UnreadableError) return fail(err.message, 0);
      if (err instanceof RetryableError) return fail(err.message, 0, true);
      return fail((err as Error).message.split("\n")[0], 0, true);
    }
  }
}

/** Records every row a method touched, so its cost counts cached reads as the requests they took. */
export class TouchLog implements Reader {
  readonly touched = new Map<string, PageRead>();
  constructor(private readonly base: Reader) {}
  async read(c: Capture): Promise<PageRead> {
    const r = await this.base.read(c);
    if (!this.touched.has(c.timestamp) || r.ok) this.touched.set(c.timestamp, r);
    return r;
  }
  get requests(): number { let n = 0; for (const r of this.touched.values()) n += r.requests; return n; }
  get ms(): number { let n = 0; for (const r of this.touched.values()) n += r.ms; return n; }
}

export type Decision = boolean | null;
/** A probe's answer: shows the brand, does not, can never tell (null), or archive trouble this time (transient). */
export type Probe = Decision | "transient";

/** Indices around mid inside the open interval (lo, hi): mid, mid+1, mid-1, mid+2, ... */
function* around(mid: number, lo: number, hi: number): Generator<number> {
  for (let d = 0; mid + d < hi || mid - d > lo; d++) {
    if (mid + d < hi && mid + d > lo) yield mid + d;
    if (d > 0 && mid - d > lo && mid - d < hi) yield mid - d;
  }
}

export interface FirstMatch {
  /** First index known to match. */
  index: number;
  /** The last index known not to match (lo when none was found below index). */
  before: number;
  /** Probe calls made (cached decisions are not repeated). */
  probes: number;
  steps: { index: number; decision: Decision; transient?: true }[];
  /**
   * True when archive trouble left the search unsettled: MAX_FAILURES_PER_STEP transient failures in one step, or an
   * interval whose only undecided rows include one that failed transiently. index is then only an upper bound.
   */
  stoppedByFailures: boolean;
}

/**
 * The first index in (lo, hi] whose probe is true, given that hi matches and that the matches form one run up to hi
 * (single switch). A probe that can never decide (null) is stepped past, through the whole open interval if need be;
 * when every row left is such a row, nothing between lo and hi can show the brand and the answer is hi. A probe that
 * failed with archive trouble is stepped past too, but after MAX_FAILURES_PER_STEP of them in one step, or when one
 * is among the rows left, the search stops unsettled (stoppedByFailures) instead of guessing.
 */
export async function firstMatch(opts: { lo?: number; hi: number; probe: (i: number) => Promise<Probe>; maxFailuresPerStep?: number }): Promise<FirstMatch> {
  let lo = opts.lo ?? -1, hi = opts.hi;
  const maxFail = opts.maxFailuresPerStep ?? MAX_FAILURES_PER_STEP;
  const steps: FirstMatch["steps"] = [];
  const known = new Map<number, Probe>();
  let probes = 0;
  let stoppedByFailures = false;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    let decided: { i: number; v: boolean } | null = null;
    let transient = 0;
    for (const i of around(mid, lo, hi)) {
      let v = known.get(i);
      if (v === undefined) {
        v = await opts.probe(i);
        probes++;
        known.set(i, v);
        steps.push(v === "transient" ? { index: i, decision: null, transient: true } : { index: i, decision: v });
      }
      if (v === true || v === false) { decided = { i, v }; break; }
      if (v === "transient" && ++transient >= maxFail) break;
    }
    if (!decided) { stoppedByFailures = transient > 0; break; }
    if (decided.v) hi = decided.i; else lo = decided.i;
  }
  return { index: hi, before: lo, probes, steps, stoppedByFailures };
}

export const VERDICTS = ["same_brand", "same_company_old_name", "previous_owner", "parked", "unclear"] as const;
export type Verdict = { verdict: (typeof VERDICTS)[number]; reason: string };
export const isSame = (v: Verdict) => v.verdict === "same_brand" || v.verdict === "same_company_old_name";

/** The hybrid's model, behind an interface so the search stays testable. */
export interface HybridJudge {
  segment(rep: PageRead, reference: PageRead, score: number): Promise<Verdict>;
  pair(before: PageRead, after: PageRead, reference: PageRead): Promise<Verdict>;
}

export interface SegmentRead {
  index: number;
  from: string;
  to: string;
  captures: number;
  rep?: string;
  title?: string;
  score?: number;
  titleRatio?: number;
  vocabJaccard?: number;
  parked?: boolean;
  matched?: boolean;
  verdict?: Verdict;
  note?: string;
}

export interface ProbeLog { phase: "reference" | "segment" | "search" | "extend" | "serves"; ts: string; status: number; ok: boolean; landedOn?: string; title?: string; score?: number; parked?: boolean; decision: Decision; transient?: true; reason?: string }

export interface ContentOutcome {
  reference?: { ts: string; title: string; words: number };
  segments: SegmentRead[];
  earliestSegment?: number;
  start?: Capture;
  /** The last row known not to show the brand before the start, when any. */
  before?: string;
  servesItself?: Capture;
  /** Serves-itself left open: a page row on the way failed with archive trouble. */
  servesUnsettled?: string;
  /**
   * true when a capture before the start was decided not to show the brand (a row in the searched segment, or a
   * segment the walk back stopped at); false when the start is the domain's first capture; undefined when earlier
   * captures exist but none of them was decided either way.
   */
  previousOwner?: boolean;
  probes: ProbeLog[];
  judge: { calls: number; verdicts: { on: "segment" | "pair"; ts: string; verdict: Verdict }[] };
  /** No answer can be given from what the archive holds (no captures, no readable page for today's site). */
  failure?: string;
  /**
   * Archive trouble left the method unsettled (today's page or a representative unreadable this time, or a binary
   * search stopped by transient failures): no start is given and the run is tried again. upperBound is the earliest
   * row known to show the brand when the search had got that far.
   */
  incomplete?: string;
  upperBound?: string;
}

const round = (x: number) => +x.toFixed(3);

/**
 * The content method (judge absent) or the hybrid (judge present, at most maxJudgeCalls calls): segments are the
 * stat layer's, oldest first; captures is the whole sorted list they were cut from.
 */
export async function contentSearch(opts: { host: string; captures: Capture[]; segments: Capture[][]; reader: Reader; judge?: HybridJudge; maxJudgeCalls?: number }): Promise<ContentOutcome> {
  const { captures, segments, reader } = opts;
  const maxCalls = opts.judge ? (opts.maxJudgeCalls ?? 3) : 0;
  const out: ContentOutcome = { segments: segments.map((s, index) => ({ index, from: s[0].timestamp, to: s[s.length - 1].timestamp, captures: s.length })), probes: [], judge: { calls: 0, verdicts: [] } };
  if (!captures.length) return { ...out, failure: "no captures" };
  const unsettled = (why: string, upperBound?: string): ContentOutcome => ({ ...out, incomplete: why, ...(upperBound ? { upperBound } : {}) });

  // Today's site: the latest page row that is a real page, one row per month going back, within REFERENCE_MONTHS
  // calendar months of the newest page row. A read that fails with archive trouble stops the walk: an older page must
  // not stand in for today's because of a timeout.
  const pageRows = captures.filter((c) => (c.status ?? 200) === 200);
  const candidates: Capture[] = [];
  const newestMonth = pageRows.length ? monthNumber(pageRows[pageRows.length - 1].timestamp) : 0;
  for (let i = pageRows.length - 1; i >= 0 && newestMonth - monthNumber(pageRows[i].timestamp) < REFERENCE_MONTHS; i--) {
    const prev = candidates[candidates.length - 1];
    if (!prev || prev.timestamp.slice(0, 6) !== pageRows[i].timestamp.slice(0, 6)) candidates.push(pageRows[i]);
  }
  let ref: PageRead | undefined;
  for (const c of candidates) {
    const r = await reader.read(c);
    const usable = r.ok && r.realPage === true && !r.junk;
    out.probes.push({ phase: "reference", ts: r.ts, status: r.status, ok: r.ok, title: r.features?.title, decision: usable ? true : null, ...(r.transient ? { transient: true as const } : {}), reason: r.reason ?? r.junk ?? (usable ? undefined : "not a real page") });
    if (r.transient) return unsettled(`today's page ${r.ts} could not be read (archive trouble: ${r.reason ?? "unknown"})`);
    if (usable) { ref = r; break; }
  }
  if (!ref?.features) return { ...out, failure: pageRows.length ? `no readable page capture for the reference within ${REFERENCE_MONTHS} months of the newest page row` : "no page (200) capture" };
  const reference = ref;
  const refFeatures = ref.features;
  out.reference = { ts: reference.ts, title: refFeatures.title, words: refFeatures.vocab.length };
  // A page shows the brand when it is similar enough to today's page and not parked. In the hybrid, once the judge has
  // called pages a previous owner or parked, it must also be closer to today's page than to those (post-hoc (2)):
  // without a judge there are no rejected pages and this is the content rule unchanged. A page the judge called the
  // same brand counts as showing it, and only it: it never becomes a yardstick for pages the judge did not see.
  const rejected: PageFeatures[] = [];
  const best = (f: PageFeatures, list: PageFeatures[]) => list.reduce((m, r) => Math.max(m, similarity(f, r).score), -1);
  const shows = (f: PageFeatures) => {
    if (f.parked) return false;
    const pos = similarity(f, refFeatures).score;
    return pos >= MATCH_THRESHOLD && pos > best(f, rejected);
  };
  const record = (phase: ProbeLog["phase"], r: PageRead, decision: Decision) => {
    const s = r.features ? similarity(r.features, refFeatures) : undefined;
    out.probes.push({ phase, ts: r.ts, status: r.status, ok: r.ok, ...(r.crossSite ? { landedOn: r.landed?.host } : {}), title: r.features?.title, ...(s ? { score: round(s.score) } : {}), parked: r.features?.parked, decision, ...(r.transient ? { transient: true as const } : {}), reason: r.reason ?? r.junk });
  };
  const decide = (phase: ProbeLog["phase"]) => async (c: Capture): Promise<Probe> => {
    const r = await reader.read(c);
    const d: Decision = r.ok && r.features && !r.junk ? shows(r.features) : null;
    record(phase, r, d);
    return r.transient ? "transient" : d;
  };
  const canAsk = () => opts.judge !== undefined && out.judge.calls < maxCalls;

  // Walk back: the latest segment is always kept; earlier ones while their representative still shows the brand.
  const last = segments.length - 1;
  let earliest = last;
  const repRead = new Map<number, PageRead>();
  for (let s = last - 1; s >= 0; s--) {
    const seg = segments[s];
    const rows = [...seg.filter((c) => (c.status ?? 200) === 200).reverse().slice(0, REPRESENTATIVE_TRIES)];
    if (!rows.length) rows.push(seg[seg.length - 1]);
    let rep: PageRead | undefined;
    for (const c of rows) {
      const r = await reader.read(c);
      if (r.ok && !r.junk) { rep = r; break; }
      record("segment", r, null);
      if (r.transient) return unsettled(`segment ${s}'s representative ${r.ts} could not be read (archive trouble: ${r.reason ?? "unknown"})`);
    }
    const info = out.segments[s];
    if (!rep?.features) { info.note = "no readable representative; the walk stops here"; break; }
    repRead.set(s, rep);
    const sim = similarity(rep.features, refFeatures);
    Object.assign(info, { rep: rep.ts, title: rep.features.title, score: round(sim.score), titleRatio: round(sim.title), vocabJaccard: round(sim.vocab), parked: rep.features.parked });
    let matched = shows(rep.features);
    if (opts.judge && isAmbiguous(rep.features, sim.score) && canAsk()) {
      const v = await opts.judge.segment(rep, reference, sim.score);
      out.judge.calls++;
      out.judge.verdicts.push({ on: "segment", ts: rep.ts, verdict: v });
      info.verdict = v;
      if (isSame(v)) matched = true;
      else if (v.verdict === "previous_owner" || v.verdict === "parked") { matched = false; rejected.push(rep.features); }
    }
    info.matched = matched;
    record("segment", rep, matched);
    if (!matched) break;
    earliest = s;
  }
  out.segments[last].matched = true;
  out.earliestSegment = earliest;

  // Binary search inside the earliest matching segment, up to its representative (known to match).
  const hiIn = (s: number): number => {
    const seg = segments[s];
    const at = (ts?: string) => (ts ? seg.findIndex((c) => c.timestamp === ts) : -1);
    const i = s === last ? at(reference.ts) : at(repRead.get(s)?.ts);
    return i >= 0 ? i : seg.length - 1;
  };
  let seg = segments[earliest];
  let found = await firstMatch({ hi: hiIn(earliest), probe: (i) => decide("search")(seg[i]) });
  if (found.stoppedByFailures) return unsettled("the binary search was stopped by rows that failed with archive trouble", seg[found.index].timestamp);
  let start = seg[found.index];
  let before: Capture | undefined = found.before >= 0 ? seg[found.before] : undefined;

  // Hybrid: the final switch pair, judged while the budget lasts. A "same" verdict makes the judged capture the
  // start; the search below it is the content rule's again, and its new switch pair is judged in turn.
  while (canAsk()) {
    let beforeRead: PageRead | undefined;
    let crossesSegment = false;
    if (before) beforeRead = await reader.read(before);
    else if (earliest > 0 && repRead.has(earliest - 1) && !out.segments[earliest - 1].verdict) { beforeRead = repRead.get(earliest - 1); crossesSegment = true; }
    if (!beforeRead?.ok || !beforeRead.features || beforeRead.junk) break;
    const afterRead = await reader.read(start);
    const v = await opts.judge!.pair(beforeRead, afterRead, reference);
    out.judge.calls++;
    out.judge.verdicts.push({ on: "pair", ts: beforeRead.ts, verdict: v });
    if (!isSame(v)) { if (v.verdict !== "unclear") rejected.push(beforeRead.features); break; }
    if (crossesSegment) {
      earliest -= 1;
      out.segments[earliest].matched = true;
      out.segments[earliest].verdict = v;
      out.earliestSegment = earliest;
      seg = segments[earliest];
      found = await firstMatch({ hi: hiIn(earliest), probe: (i) => decide("extend")(seg[i]) });
    } else {
      found = await firstMatch({ hi: found.before, probe: (i) => decide("extend")(seg[i]) });
    }
    if (found.stoppedByFailures) return unsettled("the search below a judged capture was stopped by rows that failed with archive trouble", seg[found.index].timestamp);
    start = seg[found.index];
    before = found.before >= 0 ? seg[found.before] : undefined;
  }
  out.start = start;
  out.before = before?.timestamp;
  const decidedEarlier = before !== undefined || out.segments.some((s) => s.index < earliest && s.matched === false);
  out.previousOwner = start.timestamp === captures[0].timestamp ? false : decidedEarlier ? true : undefined;

  // Serves itself: the start when the domain shows the brand itself there (a same-site landing); else the first page
  // (200) row after it, in order, read from the domain itself and showing the brand. A forward scan over page rows
  // only: the redirect rows between them land on other sites, so a bisection over both is not single-switch.
  const startRead = await reader.read(start);
  if (startRead.ok && !startRead.junk && !startRead.crossSite) out.servesItself = start;
  else {
    const gi = captures.findIndex((c) => c.timestamp === start.timestamp);
    const hi = captures.findIndex((c) => c.timestamp === reference.ts);
    if (gi >= 0 && hi > gi && !reference.crossSite) {
      for (let i = gi + 1; i <= hi; i++) {
        if ((captures[i].status ?? 200) !== 200) continue;
        const r = await reader.read(captures[i]);
        const d: Decision = r.ok && r.features && !r.junk ? shows(r.features) && !r.crossSite : null;
        record("serves", r, d);
        if (r.transient) { out.servesUnsettled = `${r.ts} could not be read (archive trouble: ${r.reason ?? "unknown"})`; break; }
        if (d) { out.servesItself = captures[i]; break; }
      }
    }
  }
  return out;
}
