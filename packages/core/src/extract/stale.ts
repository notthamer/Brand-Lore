import type { MonthExtraction } from "./schema.js";

/** The capture meta.json says this month's snapshot was rendered from. */
export interface PickedCapture { timestamp: string; archiveUrl: string }

/**
 * Why a cached ok extraction no longer describes the month's snapshot, or undefined when it still does (#4).
 * A run month is stale when it was extracted from another capture than the one meta.json now picks: compared on
 * the timestamp the record carries, or for records written before that field on the archive URL it was run
 * against, and kept when it carries neither. A reused month follows its root: stale when the root was found
 * stale in this pass, or when its own fingerprint is no longer the one the reuse was decided on (the month was
 * re-captured, or the tokeniser now reads tokens it missed, #5).
 */
export function staleExtraction(
  rec: MonthExtraction,
  picked: PickedCapture | undefined,
  ctx: { fingerprint?: { tokenHash: string; heroHash: string }; staleRoots?: ReadonlySet<string> } = {},
): string | undefined {
  if (rec.source.kind === "reused") {
    if (ctx.staleRoots?.has(rec.source.from)) return `root ${rec.source.from} is stale`;
    const fp = ctx.fingerprint;
    if (fp && rec.fingerprint && (rec.fingerprint.tokenHash !== fp.tokenHash || rec.fingerprint.heroHash !== fp.heroHash)) return "fingerprint changed since the reuse was decided";
    return undefined;
  }
  if (!picked) return undefined;
  if (rec.source.timestamp) return rec.source.timestamp === picked.timestamp ? undefined : `extracted from ${rec.source.timestamp}, snapshot now ${picked.timestamp}`;
  if (/^https?:\/\//.test(rec.source.url ?? "")) return rec.source.url === picked.archiveUrl ? undefined : `extracted from ${rec.source.url}, snapshot now ${picked.archiveUrl}`;
  return undefined;
}
