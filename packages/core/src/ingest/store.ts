import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { IngestSummary, SnapshotMeta } from "./types.js";
import { monthSettlesAt } from "./months.js";

/**
 * An archive_error gap is retried on every run until it has failed on this many different days. Outages
 * rarely last three days; a capture the archive answers with a 5xx every day is a content gap by then.
 */
export const MAX_ARCHIVE_ERROR_DAYS = 3;

/**
 * Why a gap is not final yet, or undefined when it is (and for an ok month). archive_error: the archive was
 * throttling or down, on fewer than MAX_ARCHIVE_ERROR_DAYS days. unsettled: nothing was rendered (no capture,
 * or every candidate failed the pre-check) and the gap was recorded before the month settled in the
 * archive's index, so captures may still arrive.
 */
export function retryableGap(meta: SnapshotMeta): "archive_error" | "unsettled" | undefined {
  if (meta.status === "ok") return undefined;
  if (meta.reason === "archive_error") return (meta.archiveErrorDays?.length ?? 1) < MAX_ARCHIVE_ERROR_DAYS ? "archive_error" : undefined;
  const rendered = meta.attempts.some((a) => a.result !== "skipped");
  if (!rendered && new Date(meta.renderedAt) < monthSettlesAt(meta.month)) return "unsettled";
  return undefined;
}

/** A month is done when it rendered ok, or when it is a final gap and we are not retrying gaps. */
export function isMetaDone(meta: SnapshotMeta | null, retryGaps: boolean): boolean {
  if (!meta) return false;
  if (meta.status === "ok") return true;
  if (retryableGap(meta)) return false;
  return !retryGaps;
}

/** The distinct UTC days an archive_error month has failed on, including this run's. */
export function archiveErrorDays(previous: SnapshotMeta | null, renderedAt: string): string[] {
  const before = previous?.status === "gap" && previous.reason === "archive_error" ? previous.archiveErrorDays ?? [previous.renderedAt.slice(0, 10)] : [];
  return [...new Set([...before, renderedAt.slice(0, 10)])];
}

const SCRIPT_RE = /<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi;
const KEEP_SCRIPT_TYPE = /type\s*=\s*["']?application\/(ld\+)?json/i;

/**
 * Drop script bodies from a rendered DOM: the page has already executed, and scripts are most of
 * the bytes. Structured data (JSON, JSON-LD) is kept because a later stage may read it.
 */
export function stripScripts(html: string): string {
  return html.replace(SCRIPT_RE, (whole, attrs: string) => (KEEP_SCRIPT_TYPE.test(attrs) ? whole : ""));
}

export class BrandStore {
  constructor(readonly root: string) {}

  get cdxPath() { return join(this.root, "cdx.json"); }
  get firstPath() { return join(this.root, "first.json"); }
  get historyPath() { return join(this.root, "history.json"); }
  get identityPath() { return join(this.root, "identity.json"); }
  get summaryPath() { return join(this.root, "ingest.json"); }
  monthDir(month: string) { return join(this.root, "snapshots", month); }
  // Stage 2
  extractDir(provider: string) { return join(this.root, "extract", provider); }
  extractPath(provider: string, month: string) { return join(this.extractDir(provider), `${month}.json`); }
  rawDir(provider: string) { return join(this.root, "raw", provider); }
  rawPath(provider: string, month: string) { return join(this.rawDir(provider), `${month}.json`); }
  get fingerprintsPath() { return join(this.root, "extract", "fingerprints.json"); }
  get ledgerPath() { return join(this.root, "ledger.json"); }
  get compareDir() { return join(this.root, "compare"); }
  get bundleDir() { return join(this.root, "extract", "bundles"); }
  /** Stage 3's output for a provider: eras.json for ours, eras.<provider>.json for the others. */
  erasPath(provider = "brandlore") { return join(this.root, provider === "brandlore" ? "eras.json" : `eras.${provider}.json`); }
  /** Stage 4's assembled file, the one the web app reads. Not history.json, which is the archive's month index. */
  get brandHistoryPath() { return join(this.root, "brand-history.json"); }
  get eventsDir() { return join(this.root, "events"); }
  get explainPath() { return join(this.root, "explain.json"); }
  get voiceDir() { return join(this.root, "voice"); }
  get timelineDir() { return join(this.root, "timeline"); }
  metaPath(month: string) { return join(this.monthDir(month), "meta.json"); }

  async readMeta(month: string): Promise<SnapshotMeta | null> {
    try {
      return JSON.parse(await readFile(this.metaPath(month), "utf8")) as SnapshotMeta;
    } catch {
      return null;
    }
  }

  /**
   * A month is done when it rendered ok, or when it is a final gap and we are not retrying gaps. Archive
   * errors and gaps recorded before the month settled are not final: a rerun tries them again (retryableGap).
   */
  async isDone(month: string, retryGaps: boolean): Promise<boolean> {
    return isMetaDone(await this.readMeta(month), retryGaps);
  }

  async writeMeta(meta: SnapshotMeta): Promise<void> {
    await mkdir(this.monthDir(meta.month), { recursive: true });
    await writeFile(this.metaPath(meta.month), JSON.stringify(meta, null, 2));
  }

  async writeArtifacts(month: string, a: { html: string; css: { url: string; status: number; body: string }[]; hero: Buffer; full: Buffer }): Promise<void> {
    const dir = this.monthDir(month);
    const styles = join(dir, "styles");
    await mkdir(styles, { recursive: true });
    const index = a.css.map((c, i) => ({ file: `${i}.css`, url: c.url, status: c.status, bytes: Buffer.byteLength(c.body) }));
    await Promise.all([
      writeFile(join(dir, "page.html"), stripScripts(a.html)),
      writeFile(join(dir, "hero.png"), a.hero),
      writeFile(join(dir, "full.jpg"), a.full),
      writeFile(join(styles, "index.json"), JSON.stringify(index, null, 2)),
      ...a.css.map((c, i) => writeFile(join(styles, `${i}.css`), c.body)),
    ]);
  }

  /** Keep the screenshot of a failed attempt next to the gap so the failure is inspectable. */
  async writeBrokenShot(month: string, timestamp: string, hero: Buffer): Promise<void> {
    await mkdir(this.monthDir(month), { recursive: true });
    await writeFile(join(this.monthDir(month), `broken-${timestamp}.png`), hero);
  }

  async writeSummary(summary: IngestSummary): Promise<void> {
    await mkdir(this.root, { recursive: true });
    await writeFile(this.summaryPath, JSON.stringify(summary, null, 2));
  }
}
