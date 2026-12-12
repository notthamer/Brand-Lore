import type { IngestSummary } from "./types.js";
import { normaliseTarget } from "../util/slug.js";

/**
 * Exit codes for every command. 0: everything asked for is done. 1: the run failed or produced nothing
 * usable. 2: the site is not in the Wayback Machine. 3: partial: work is left that a rerun can finish
 * (retryable months, failed or degraded extractions, unconfirmed boundaries). A final gap (the archive
 * holds no usable page for a month) is an answer, not a failure.
 */
export const EXIT = { ok: 0, failed: 1, notArchived: 2, partial: 3 } as const;

export function ingestExitCode(s: Pick<IngestSummary, "archived" | "months" | "ok" | "retryable">): number {
  if (!s.archived) return EXIT.notArchived;
  if (s.months > 0 && s.ok === 0) return EXIT.failed;
  return s.retryable.length ? EXIT.partial : EXIT.ok;
}

/** How many months an extract summary reports as degraded: a count, a list of months, or absent. */
function degradedCount(d: unknown): number {
  if (typeof d === "number") return d;
  if (Array.isArray(d)) return d.length;
  return 0;
}

/** Extract: 1 when every month it ran failed, 3 when some failed or came back degraded, else 0. */
export function extractExitCode(s: { ran: number; failed: number; degraded?: unknown }): number {
  if (s.failed > 0 && s.ran === 0) return EXIT.failed;
  return s.failed > 0 || degradedCount(s.degraded) > 0 ? EXIT.partial : EXIT.ok;
}

/** Detect: 3 when the file is partial (confirmation stopped early) or any boundary's confirmation failed. */
export function detectExitCode(f: { partial?: boolean; confirmation?: { failed: number } }): number {
  return f.partial || (f.confirmation?.failed ?? 0) > 0 ? EXIT.partial : EXIT.ok;
}

/**
 * History: 1 when there is nothing to assemble (no eras file, fewer than two extracted months, an eras file from
 * before Stage 4 A0) or a guard rejected the build; 3 when the file was written from a partial eras file; else 0.
 */
export function historyExitCode(r: { status: "written" | "unchanged" | "rejected" | "missing"; partial?: boolean }): number {
  if (r.status === "missing" || r.status === "rejected") return EXIT.failed;
  return r.partial ? EXIT.partial : EXIT.ok;
}

/**
 * Events (Stage 4 B1): 1 when the inputs cannot be trusted (brand-history.json missing, not v0 or failing its
 * schema; brand-history/copy.json missing or invalid; brand-history built from an older detection than eras.json,
 * or no eras.json to check it against; a month brand-history lists as readable whose page.html or meta.json is
 * missing); else 0, whether the files were written or the inputs were unchanged.
 */
export function eventsExitCode(r: { status: "written" | "unchanged" | "missing" | "invalid" | "stale" }): number {
  return r.status === "written" || r.status === "unchanged" ? EXIT.ok : EXIT.failed;
}

/** The same error with a label in front of its message (a month, a path), the original kept as its cause. */
export function withContext(label: string, err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  return new Error(`${label}: ${message}`, { cause: err });
}

/** A command's failure, carrying the stage and the brand it belongs to. */
export class StageError extends Error {
  constructor(readonly stage: string, readonly url: string | undefined, readonly original: unknown) {
    super(original instanceof Error ? original.message : String(original), { cause: original });
    this.name = "StageError";
  }
}

const hostOf = (url: string) => { try { return normaliseTarget(url).host; } catch { return url; } };

/** One line naming the stage, the brand and the error; with `debug` (BRANDLORE_DEBUG=1) every stack in the cause chain follows. */
export function formatFailure(err: unknown, debug = false): string {
  const head = err instanceof StageError ? `brandlore ${err.stage}${err.url ? ` ${hostOf(err.url)}` : ""}: ${err.message}` : err instanceof Error ? err.message : String(err);
  if (!debug) return head;
  const stacks: string[] = [];
  let cur: unknown = err instanceof StageError ? err.original : err;
  for (let depth = 0; cur instanceof Error && depth < 8; depth++, cur = cur.cause) stacks.push(cur.stack ?? cur.message);
  return [head, ...stacks].join("\n");
}
