import { chromium, type Browser } from "playwright";
import pLimit from "p-limit";
import { join } from "node:path";
import { buildPlan, DEFAULT_STEP, formatPlan } from "./plan.js";
import { precheckCapture } from "./precheck.js";
import { type CandidateHooks, gapReason, type RecheckFailure, redoPlan, tryCandidates } from "./candidates.js";
import { classify } from "./checks.js";
import { picturesMissing } from "./settle.js";
import { archiveUrl, renderSnapshot, type RenderResult, VIEWPORT } from "./render.js";
import { archiveErrorDays, BrandStore, MAX_ARCHIVE_ERROR_DAYS, retryableGap } from "./store.js";
import { withContext } from "./exit.js";
import type { Attempt, Capture, IngestSummary, MonthPlan, SnapshotMeta, Step } from "./types.js";
import { normaliseTarget } from "../util/slug.js";
import { RetryableError, withBackoff } from "../util/backoff.js";
import { log } from "../util/log.js";
import { acquireLock, Breaker, pace } from "../util/pace.js";

export interface IngestOptions {
  url: string;
  /** Earlier homes: true reads the verified homes.json; a list checks those addresses first (ingest/homes.ts). */
  homes?: boolean | string[];
  /** YYYY or YYYY-MM. Defaults to ten years before `to`, or the archive's first capture if later. */
  from?: string;
  /** YYYY or YYYY-MM. Defaults to the current month. */
  to?: string;
  step?: Step;
  out?: string;
  concurrency?: number;
  retryGaps?: boolean;
  /** Months (YYYY-MM) to render again even if cached, e.g. after a renderer fix. Same capture, rendered again. */
  force?: string[];
  /** Months to render again on the same capture, keeping the old one if the new render fails (--rerender-unsettled). */
  rerender?: string[];
  /** Months to capture again on another candidate day (suspect captures); the old capture stays if none renders. */
  recapture?: string[];
  /** Cached months that fail today's text checks (`--recheck`); re-rendered without the old capture, a gap if none renders. */
  rechecked?: RecheckFailure[];
  identity?: boolean;
  start?: string;
}

export async function ingest(opts: IngestOptions): Promise<IngestSummary> {
  const started = Date.now();
  const step = opts.step ?? DEFAULT_STEP;
  const forced = new Set(opts.force ?? []);
  const recapture = new Set(opts.recapture ?? []);
  const rerender = new Set(opts.rerender ?? []);
  const rechecked = new Map((opts.rechecked ?? []).map((f) => [f.month, f] as const));
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const release = acquireLock(opts.out ?? "data", `ingest ${target.host}`);
  const redoMonths = [...new Set([...forced, ...recapture, ...rechecked.keys(), ...rerender])];
  const plan = await buildPlan({ ...opts, force: redoMonths, step, concurrency: opts.concurrency ?? 1 });
  for (const line of formatPlan(plan)) log.info(line);
  log.info(`brandlore ingest ${target.url} -> ${store.root}`);
  const months = plan.monthPlans.map((p) => p.month);
  const planned = new Set(months);
  const outside = [...new Set([...recapture, ...rechecked.keys()])].filter((m) => !planned.has(m)).sort();
  if (outside.length) log.warn(`${outside.length} month(s) to re-capture are outside ${plan.from}..${plan.to} at step ${step} and are left as they are: ${outside.join(" ")}`);

  const summary: IngestSummary = {
    url: target.url, host: target.host, from: plan.from, to: plan.to, step,
    firstCapture: plan.firstCapture?.timestamp, estimateMs: plan.estimateMs,
    months: months.length, ok: 0, gaps: 0, skipped: 0, durationMs: 0, perMonth: {},
    archived: plan.archived, retryable: [],
  };

  const browser = await chromium.launch();
  const limit = pLimit(Math.max(1, opts.concurrency ?? 1));
  const breaker = new Breaker();
  let finished = 0;
  const total = plan.monthPlans.length;

  try {
    await Promise.all(
      plan.monthPlans.map((p) =>
        limit(async () => {
          const { meta, cached, kept } = await ingestMonth(p, store, {
            redo: { force: forced, recapture, rechecked, rerender }, retryGaps: opts.retryGaps ?? false,
            process: (redo, existing) => processMonth(browser, store, p.host ?? target.host, p, breaker, redo, existing),
          });
          if (cached) summary.skipped++;
          if (meta.status === "ok") summary.ok++; else summary.gaps++;
          if (retryableGap(meta)) summary.retryable.push(p.month);
          summary.perMonth[p.month] = { status: meta.status, reason: meta.reason, timestamp: meta.picked?.timestamp };
          finished++;
          const tag = meta.status === "ok" ? "ok  " : `gap ${meta.reason}`;
          log.info(`${String(finished).padStart(3)}/${total} ${p.month} ${tag}${cached || kept ? " (cached)" : ""}`);
        }),
      ),
    );
  } finally {
    await browser.close().catch(() => {});
    release();
  }

  summary.durationMs = Date.now() - started;
  summary.retryable.sort();
  await store.writeSummary(summary);
  log.info(`done: ${summary.ok} ok, ${summary.gaps} gaps, ${summary.skipped} cached, ${(summary.durationMs / 1000).toFixed(0)}s`);
  const trouble = summary.retryable.filter((m) => summary.perMonth[m].reason === "archive_error");
  const unsettled = summary.retryable.filter((m) => summary.perMonth[m].reason !== "archive_error");
  if (trouble.length) log.warn(`${trouble.length} month(s) failed because the archive was throttling or down (${trouble.join(" ")}); rerun the same command to retry them`);
  if (unsettled.length) log.warn(`${unsettled.length} recent month(s) have no usable capture in the archive's index yet (${unsettled.join(" ")}); a later run tries them again`);
  return summary;
}

/**
 * One month of a run: reuse it when it is done, otherwise process it and write its meta (a recapture whose
 * alternatives all fail keeps the old one). Anything thrown leaves with the month in front of its message.
 */
export async function ingestMonth(
  p: MonthPlan,
  store: BrandStore,
  opts: { redo: Parameters<typeof redoPlan>[2]; retryGaps: boolean; process: (redo: ReturnType<typeof redoPlan>, existing: SnapshotMeta | null) => Promise<SnapshotMeta> },
): Promise<{ meta: SnapshotMeta; cached: boolean; kept?: true }> {
  try {
    const existing = await store.readMeta(p.month);
    const redo = redoPlan(p.month, existing, opts.redo);
    if (existing && !redo.redo && (await store.isDone(p.month, opts.retryGaps))) return { meta: existing, cached: true };
    const fresh = await opts.process(redo, existing);
    if (fresh.status !== "ok" && redo.keepOnGap && existing) {
      log.warn(`${p.month} ${opts.redo.rerender?.has(p.month) ? "did not render again" : "no other candidate rendered"}; keeping ${existing.picked?.timestamp}`);
      return { meta: existing, cached: false, kept: true };
    }
    await store.writeMeta(fresh);
    return { meta: fresh, cached: false };
  } catch (err) {
    throw withContext(p.month, err);
  }
}

async function processMonth(browser: Browser, store: BrandStore, host: string, p: MonthPlan, breaker: Breaker, redo: { skip?: string[]; prior?: Attempt[] } = {}, existing: SnapshotMeta | null = null): Promise<SnapshotMeta> {
  // One cheap request on the raw HTML before a 20 s render skips error pages, bot walls and stubs, and
  // resolves a redirect row to the same-site capture the archive lands on.
  return runMonth(p, {
    precheck: (c) => precheckCapture(c),
    render: async (capture) => {
      await pace("render");
      return attemptCapture((url) => renderSnapshot(browser, url), store, host, p.month, capture);
    },
  }, breaker, redo, existing);
}

/**
 * One month: walk its candidates, feed the breaker from every render (archive trouble counts against it,
 * anything else resets it), and build the month's meta. An archive_error gap records the day it failed.
 */
export async function runMonth(p: MonthPlan, hooks: CandidateHooks, breaker: Pick<Breaker, "fail" | "ok">, redo: { skip?: string[]; prior?: Attempt[] } = {}, existing: SnapshotMeta | null = null): Promise<SnapshotMeta> {
  const base = { month: p.month, viewport: VIEWPORT, renderedAt: new Date().toISOString() };
  const run = await tryCandidates(p.month, p.candidates, {
    precheck: hooks.precheck,
    render: async (capture) => {
      const attempt = await hooks.render(capture);
      if (attempt.reason === "archive_error") await breaker.fail(attempt.detail ?? "archive error"); else breaker.ok();
      return attempt;
    },
  }, redo);
  if (run.picked) {
    const { capture, attempt } = run.picked;
    return { ...base, status: "ok", picked: { timestamp: capture.timestamp, digest: capture.digest, archiveUrl: attempt.archiveUrl }, attempts: run.attempts };
  }
  const reason = gapReason(run.attempts);
  if (reason !== "archive_error") return { ...base, status: "gap", reason, picked: undefined, attempts: run.attempts };
  const days = archiveErrorDays(existing, base.renderedAt);
  if (days.length >= MAX_ARCHIVE_ERROR_DAYS) log.warn(`${p.month} archive trouble on ${days.length} different days (${days.join(", ")}); kept as a gap now, --retry-gaps tries it again`);
  return { ...base, status: "gap", reason, picked: undefined, attempts: run.attempts, archiveErrorDays: days };
}

/** The pause before a page shot with pictures missing is read again: long enough for an archive that was refusing requests to ease. */
export const RESHOOT_WAIT_MS = 10_000;

/**
 * Render one capture and judge it. Archive trouble (a refused connection, a 408, 429 or 5xx, the outage
 * page) waits behind the backoff and, if it outlasts it, becomes an archive_error attempt. A readable page shot while
 * first-screen pictures were still missing is read once more after a pause, and the shot with fewer missing is the one kept:
 * a busy archive serves the page and refuses its pictures, and a homepage of empty frames is not what a visitor saw.
 */
export async function attemptCapture(render: (url: string) => Promise<RenderResult>, store: BrandStore, host: string, month: string, capture: Capture, backoff: { attempts?: number; baseMs?: number; reshootMs?: number } = {}): Promise<Attempt> {
  const url = archiveUrl(capture.timestamp, capture.original);
  const t0 = Date.now();
  try {
    // The archive's outage page arrives as a normal render; classify names it archive_error, and it waits
    // behind the same backoff as a refused connection or a 5xx.
    let { facts, artifacts, check } = await withBackoff(async () => {
      const r = await render(url);
      const verdict = classify(r.facts, host);
      if (!verdict.ok && verdict.reason === "archive_error") throw new RetryableError(verdict.detail ?? "archive trouble");
      return { ...r, check: verdict };
    }, {
      ...backoff,
      onRetry: (err, delay, n) => log.warn(`${month} archive unreachable (${err.message.split("\n")[0]}), retry ${n} in ${(delay / 1000).toFixed(0)}s`),
    });
    const missing = picturesMissing(facts);
    if (check.ok && artifacts && missing > 0) {
      log.warn(`${month} ${capture.timestamp} shot with ${missing} first-screen picture(s) missing; reading the same copy once more`);
      await new Promise((r) => setTimeout(r, backoff.reshootMs ?? RESHOOT_WAIT_MS));
      const again = await render(url).catch(() => null);
      const verdict = again ? classify(again.facts, host) : null;
      if (again?.artifacts && verdict?.ok && picturesMissing(again.facts) < missing) ({ facts, artifacts, check } = { ...again, check: verdict });
      const left = picturesMissing(facts);
      if (left > 0) log.warn(`${month} ${capture.timestamp} kept with ${left} picture(s) still missing; "ingest --rerender-unsettled" reads it again later`);
    }
    // Keep bulky text out of meta.json; the sample is only for error sniffing.
    const slimFacts = { ...facts, bodyTextSample: facts.bodyTextSample.slice(0, 200) };
    if (check.ok && artifacts) {
      await store.writeArtifacts(month, artifacts);
      return { timestamp: capture.timestamp, digest: capture.digest, archiveUrl: url, result: "ok", ms: Date.now() - t0, facts: slimFacts };
    }
    if (artifacts) await store.writeBrokenShot(month, capture.timestamp, artifacts.hero);
    const reason = check.ok ? undefined : check.reason;
    const detail = check.ok ? undefined : check.detail;
    log.warn(`${month} ${capture.timestamp} broken: ${reason} (${detail ?? ""})`);
    return { timestamp: capture.timestamp, digest: capture.digest, archiveUrl: url, result: "broken", reason, detail, ms: Date.now() - t0, facts: slimFacts };
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).split("\n")[0];
    const reason = err instanceof RetryableError ? "archive_error" : "nav_error";
    log.error(`${month} ${capture.timestamp} ${reason}: ${msg}`);
    return { timestamp: capture.timestamp, digest: capture.digest, archiveUrl: url, result: "error", reason, detail: msg, ms: Date.now() - t0 };
  }
}
