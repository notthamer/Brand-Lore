import type { PrecheckResult } from "./precheck.js";
import { archiveUrl } from "./render.js";
import type { Attempt, BrokenReason, Capture, SnapshotMeta } from "./types.js";
import { log } from "../util/log.js";

export interface CandidateHooks {
  /** The cheap raw-HTML check; resolves a redirect row to the capture the archive lands on. */
  precheck: (c: Capture) => Promise<PrecheckResult & { ms: number }>;
  /** Render one capture and judge it. */
  render: (c: Capture) => Promise<Attempt>;
}

export interface CandidateRun {
  attempts: Attempt[];
  picked?: { capture: Capture; attempt: Attempt };
}

/**
 * Walk a month's candidates in order until one renders ok. No capture is rendered twice in a month: a
 * candidate is passed over when its timestamp is in `skip` (the capture a recapture is replacing) or was
 * already tried, and when a redirect row resolves to a capture already tried (two 301 rows with different
 * digests can land on one target, and the second render would only repeat the first). `prior` attempts
 * (a recheck's verdict on the old capture) are recorded first and count as tried.
 */
export async function tryCandidates(
  month: string,
  candidates: Capture[],
  hooks: CandidateHooks,
  opts: { skip?: Iterable<string>; prior?: Attempt[] } = {},
): Promise<CandidateRun> {
  const attempts: Attempt[] = [...(opts.prior ?? [])];
  const tried = new Set<string>(opts.skip ?? []);
  for (const a of attempts) tried.add(a.timestamp);
  for (const candidate of candidates) {
    if (tried.has(candidate.timestamp)) {
      log.info(`${month} ${candidate.timestamp} already tried; next candidate`);
      continue;
    }
    tried.add(candidate.timestamp);
    const pre = await hooks.precheck(candidate);
    if (!pre.ok) {
      log.warn(`${month} ${candidate.timestamp} skipped by pre-check (${pre.reason})`);
      attempts.push({ timestamp: candidate.timestamp, digest: candidate.digest, archiveUrl: archiveUrl(candidate.timestamp, candidate.original), result: "skipped", reason: pre.gapReason ?? "precheck", detail: pre.reason, ms: pre.ms });
      continue;
    }
    const capture = pre.resolved ?? candidate;
    if (capture.timestamp !== candidate.timestamp) {
      if (tried.has(capture.timestamp)) {
        log.info(`${month} ${candidate.timestamp} resolves to ${capture.timestamp}, already tried; next candidate`);
        continue;
      }
      tried.add(capture.timestamp);
    }
    const attempt = await hooks.render(capture);
    attempts.push(attempt);
    if (attempt.result === "ok") return { attempts, picked: { capture, attempt } };
  }
  return { attempts };
}

/**
 * A gap's reason: the last render failure's, since it says more about the month than a pre-check's. When
 * any capture could not be judged because the archive was in trouble, the month is archive_error, which a
 * rerun retries: that capture may be the good one.
 */
export function gapReason(attempts: Attempt[]): BrokenReason {
  if (attempts.some((a) => a.reason === "archive_error")) return "archive_error";
  const last = [...attempts].reverse().find((a) => a.result !== "skipped") ?? attempts.at(-1);
  if (!last) return "no_capture";
  return last.reason ?? "nav_error";
}

/** A cached month that failed `brandlore ingest --recheck`: its picked capture and why it fails today's checks. */
export interface RecheckFailure {
  month: string;
  timestamp?: string;
  reason: BrokenReason;
  detail: string;
}

/**
 * How one month is redone. --force re-renders the same capture (after a renderer change). A suspect
 * recapture and a failed recheck must land on another capture, so the old pick is skipped; a failed
 * recheck also records its verdict as the old pick's attempt. A suspect month whose alternatives all
 * fail keeps its old capture (the vision pass only suspected it); a rechecked month becomes a gap.
 * A rerender (--rerender-unsettled) renders the same capture again and keeps the old one if that fails: the old one was
 * readable, only shot too early, and a slow archive must not turn it into a gap (tastelabs.com 2026-08, 2026-12-10).
 */
export function redoPlan(
  month: string,
  existing: SnapshotMeta | null,
  opts: { force?: ReadonlySet<string>; recapture?: ReadonlySet<string>; rechecked?: ReadonlyMap<string, RecheckFailure>; rerender?: ReadonlySet<string> },
): { redo: boolean; skip: string[]; prior: Attempt[]; keepOnGap: boolean } {
  const failure = opts.rechecked?.get(month);
  const recapture = Boolean(opts.recapture?.has(month));
  const rerender = Boolean(opts.rerender?.has(month));
  const redo = Boolean(opts.force?.has(month)) || recapture || Boolean(failure) || rerender;
  const previous = existing?.status === "ok" ? existing.picked : undefined;
  if (!previous || (!recapture && !failure)) return { redo, skip: [], prior: [], keepOnGap: rerender && !!previous };
  const prior: Attempt[] = failure
    ? [{ timestamp: previous.timestamp, digest: previous.digest, archiveUrl: previous.archiveUrl, result: "broken", reason: failure.reason, detail: `recheck: ${failure.detail}`, ms: 0 }]
    : [];
  return { redo, skip: [previous.timestamp], prior, keepOnGap: recapture && !failure };
}
