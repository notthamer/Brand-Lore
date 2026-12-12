/**
 * `brandlore history <url>`: read the cache, assemble brand-history.json, validate it against the schema and the
 * guards, and write it only when its content changed. No network, no model. A build that fails a guard writes
 * brand-history.rejected.json with every failure instead and leaves the last good file alone.
 */
import { createHash } from "node:crypto";
import { open, readdir, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TimelineFileT } from "../timeline/schema.js";
import { BrandStore } from "../ingest/store.js";
import type { Capture, Identity, SnapshotMeta } from "../ingest/types.js";
import { titleOf } from "../ingest/precheck.js";
import type { MonthExtraction } from "../extract/schema.js";
import type { ErasFile } from "../detect/run.js";
import { loadSeries } from "../detect/series.js";
import { logoHash, readLogoMeta } from "../detect/logo.js";
import { heroCopy } from "../detect/voice.js";
import { jpegHeight } from "../detect/insights.js";
import { smoothPrimaries } from "../detect/eras.js";
import { historyExitCode } from "../ingest/exit.js";
import { normaliseTarget } from "../util/slug.js";
import { brandNameOf } from "./name.js";
import { log } from "../util/log.js";
import { assembleHistory, ownedEras, type ConfirmRecord, type HistoryInputs } from "./assemble.js";
import { runGuards } from "./guards.js";
import type { MonthInput } from "./months.js";
import { BrandHistoryV0, CopyFile, HISTORY_VERSION, type BrandHistory } from "./schema.js";

export interface HistoryResult {
  status: "written" | "unchanged" | "rejected" | "missing";
  /** The eras file was partial (confirmation stopped early). */
  partial?: boolean;
  exitCode: number;
  path?: string;
  reason?: string;
  failures?: string[];
  history?: BrandHistory;
}

const CORE_VERSION = (() => { try { return (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version; } catch { return "unknown"; } })();

/** Reads files and remembers a digest of each, so the inputs hash covers exactly what the assembly read. */
export class Reader {
  readonly digests = new Map<string, string>();
  constructor(private readonly root: string) {}
  private note(path: string, bytes: Buffer | string) { this.digests.set(path.slice(this.root.length + 1), createHash("sha1").update(bytes).digest("hex")); }
  async text(path: string): Promise<string | null> { try { const t = await readFile(path, "utf8"); this.note(path, t); return t; } catch { return null; } }
  async json<T>(path: string): Promise<T | null> { const t = await this.text(path); if (t === null) return null; try { return JSON.parse(t) as T; } catch { return null; } }
  async bytes(path: string): Promise<Buffer | null> { try { const b = await readFile(path); this.note(path, b); return b; } catch { return null; } }
  /** The first bytes of a large file (a JPEG's size marker sits near its start). */
  async head(path: string, n = 262_144): Promise<Buffer | null> {
    try { const fh = await open(path, "r"); try { const buf = Buffer.alloc(n); const { bytesRead } = await fh.read(buf, 0, n, 0); const b = buf.subarray(0, bytesRead); this.note(path, b); return b; } finally { await fh.close(); } } catch { return null; }
  }
  async exists(path: string): Promise<boolean> { try { const fh = await open(path, "r"); await fh.close(); return true; } catch { return false; } }
  hash(): string {
    const h = createHash("sha1");
    for (const k of [...this.digests.keys()].sort()) h.update(`${k}\0${this.digests.get(k)}\n`);
    return h.digest("hex");
  }
}

const MONTH_DIR = /^\d{4}-\d{2}$/;
const MONTH_FILE = /^(\d{4}-\d{2})\.json$/;

/** A file's content without the build stamp, to decide whether anything changed. */
export const stable = (x: unknown) => JSON.stringify(x, (k, v) => (k === "generatedAt" ? undefined : v));

export async function writeIfChanged(path: string, value: unknown): Promise<boolean> {
  let old: string | null = null;
  try { old = await readFile(path, "utf8"); } catch { /* new file */ }
  if (old !== null) {
    try { if (stable(JSON.parse(old)) === stable(value)) return false; } catch { /* rewrite a corrupt file */ }
  }
  await writeFile(path, JSON.stringify(value, null, 2));
  return true;
}

export async function loadHistoryInputs(opts: { url: string; out?: string; provider?: string; now?: Date }): Promise<{ inputs: HistoryInputs; store: BrandStore; reader: Reader; seriesLength: number } | { missing: string }> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const provider = opts.provider ?? "brandlore";
  const r = new Reader(store.root);
  const eras = await r.json<ErasFile>(store.erasPath(provider));
  if (!eras) return { missing: `no ${provider === "brandlore" ? "eras.json" : `eras.${provider}.json`} for ${target.host}; run brandlore detect first` };
  if (eras.eras.slice(1).some((e) => !e.baseMonth || !e.prevMonth)) return { missing: `${target.host}: eras.json has no baseMonth/prevMonth (detect predates Stage 4 A0); rerun brandlore detect` };
  const idRaw = await r.json<Identity>(store.identityPath);
  // a placeholder name ("unknown") is no name: the web search's name stands in (history/name.ts)
  const founded = await r.json<{ brandName?: string | null }>(join(store.root, "founded.json"));
  const identity = idRaw ? { ...idRaw, brandName: brandNameOf(idRaw.brandName, founded?.brandName, target.host) } as Identity : idRaw;
  const ingest = await r.json<{ from?: string; to?: string; step?: string }>(store.summaryPath);
  const cdx = await r.json<{ fetchedAt?: string; captures: Capture[] }>(store.cdxPath);
  const history = await r.json<{ fetchedAt?: string; captures: Capture[] }>(store.historyPath);
  const first = await r.json<{ capture?: Capture }>(store.firstPath);
  const fingerprints = (await r.json<Record<string, { heroHash?: string }>>(store.fingerprintsPath)) ?? {};
  const timeline = await r.json<TimelineFileT>(join(store.timelineDir, "timeline.json"));

  // The series exactly as detection loads it; its files are read again below for the hash.
  const loaded = await loadSeries(store, provider, { brand: identity?.brandName, host: target.host });
  if (loaded.series.length < 2) return { missing: `${target.host}: fewer than two extracted months for ${provider}; run brandlore extract first` };

  const folders = (await readdir(join(store.root, "snapshots")).catch(() => [] as string[])).filter((d) => MONTH_DIR.test(d));
  const extracted = (await readdir(store.extractDir(provider)).catch(() => [] as string[])).map((f) => MONTH_FILE.exec(f)?.[1]).filter((m): m is string => Boolean(m));
  const allMonths = [...new Set([...folders, ...extracted])].sort();
  const records = new Map<string, MonthExtraction>();
  for (const m of extracted) { const rec = await r.json<MonthExtraction>(store.extractPath(provider, m)); if (rec) records.set(m, rec); }
  const modelOf = (m: string): string | undefined => {
    let rec = records.get(m);
    for (let i = 0; i < 5 && rec?.source.kind === "reused"; i++) rec = records.get(rec.source.from);
    return rec?.source.kind === "run" ? rec.source.model : undefined;
  };
  const logoHashes = new Map<string, string | null>();
  const months: MonthInput[] = [];
  const copy: HistoryInputs["copy"] = [];
  for (const m of allMonths) {
    const dir = store.monthDir(m);
    const meta = await r.json<SnapshotMeta>(join(dir, "meta.json"));
    const styleIndex = await r.json<{ url?: string; status?: number }[]>(join(dir, "styles", "index.json"));
    const rec = records.get(m);
    let extraction: MonthInput["extraction"] = null;
    let logo: MonthInput["logo"] = null;
    if (rec?.status === "ok" && rec.brand) {
      extraction = { kind: rec.source.kind, ...(rec.source.kind === "reused" ? { from: rec.source.from } : {}), model: modelOf(m), degraded: rec.degraded?.map((d) => d.step), brand: rec.brand };
      const lm = readLogoMeta(rec.brand.logo);
      if (lm && rec.brand.logo) {
        const file = rec.brand.logo.file;
        if (!logoHashes.has(file)) { const b = await r.bytes(join(store.extractDir(provider), file)); logoHashes.set(file, b ? logoHash(b, rec.brand.logo.format) : null); }
        logo = { tier: lm.tier, hash: logoHashes.get(file) ?? null, file, ...(lm.source ? { source: lm.source } : {}) };
      }
    }
    const taste = await r.json<MonthExtraction>(store.extractPath("taste", m));
    const fullHead = meta?.status === "ok" ? await r.head(join(dir, "full.jpg")) : null;
    months.push({
      month: m, meta, styleIndex, extraction, logo,
      heroHash: fingerprints[m]?.heroHash,
      hasReference: taste?.status === "ok",
      files: { hero: meta?.status === "ok" ? await r.exists(join(dir, "hero.png")) : false, full: Boolean(fullHead) },
      ...(fullHead ? { fullHeight: jpegHeight(fullHead) } : {}),
    });
    if (meta?.status === "ok") {
      const html = await r.text(join(dir, "page.html"));
      if (html) { const c = heroCopy(html, { brand: identity?.brandName, host: target.host }); copy.push({ month: m, headline: c.headline, subhead: c.subhead, title: titleOf(html) }); }
    }
  }
  const confirmFiles = (await readdir(join(store.root, "confirm")).catch(() => [] as string[])).filter((f) => f.endsWith(".json")).sort();
  const confirm: ConfirmRecord[] = [];
  for (const f of confirmFiles) {
    const c = await r.json<{ verdict?: ConfirmRecord["verdict"]; model?: string }>(join(store.root, "confirm", f));
    const mm = /^(\d{4}-\d{2})(?:\.from-(\d{4}-\d{2}))?\.json$/.exec(f);
    if (c?.verdict && mm) confirm.push({ month: mm[1], ...(mm[2] ? { from: mm[2] } : {}), verdict: c.verdict, ...(c.model ? { model: c.model } : {}) });
  }
  const cmp = await r.json<{ reference?: string; candidate?: string; aggregate?: { meanScore?: number }; months?: { month: string; score: number }[] }>(join(store.compareDir, `${provider}-vs-taste.json`));
  const referenceAgreement = cmp?.months ? { reference: cmp.reference ?? "taste", meanScore: cmp.months.length && typeof cmp.aggregate?.meanScore === "number" ? +cmp.aggregate.meanScore.toFixed(4) : null, months: cmp.months.map((x) => ({ month: x.month, score: +x.score.toFixed(4) })) } : null;
  const inputs: HistoryInputs = {
    host: target.host, url: target.url, provider,
    generatedAt: (opts.now ?? new Date()).toISOString(),
    coreVersion: CORE_VERSION,
    inputsHash: "",
    eras, identity, ingest, cdx, history, first,
    months, series: loaded.series, logoSources: loaded.logoSources, copy, confirm, referenceAgreement, timeline,
  };
  inputs.inputsHash = r.hash();
  return { inputs, store, reader: r, seriesLength: loaded.series.length };
}

export async function writeHistory(opts: { url: string; out?: string; provider?: string; now?: Date }): Promise<HistoryResult> {
  const loaded = await loadHistoryInputs(opts);
  if ("missing" in loaded) return { status: "missing", exitCode: historyExitCode({ status: "missing" }), reason: loaded.missing };
  const { inputs, store } = loaded;
  const { history, copy, captures } = assembleHistory(inputs);
  const failures: string[] = [];
  const parsed = BrandHistoryV0.safeParse(history);
  if (!parsed.success) for (const issue of parsed.error.issues.slice(0, 40)) failures.push(`schema: ${issue.path.join(".")}: ${issue.message}`);
  const broken = new Set(inputs.eras.brokenMonths.map((b) => b.month));
  const series = new Map(smoothPrimaries(inputs.series.filter((m) => !broken.has(m.month)).sort((a, b) => a.month.localeCompare(b.month))).map((m) => [m.month, m]));
  const extractionModels = new Map(inputs.months.map((m) => [m.month, m.extraction?.model]));
  // the guards hold the story to the eras it was built from: the brand's own run (ownedEras), a previous owner's eras cut
  failures.push(...runGuards(history, { eras: ownedEras(inputs.eras).eras, identity: inputs.identity, extractionModels, series, logoSources: inputs.logoSources, confirm: inputs.confirm }));
  const rejectedPath = join(store.root, "brand-history.rejected.json");
  if (failures.length) {
    await writeFile(rejectedPath, JSON.stringify({ schemaVersion: HISTORY_VERSION, host: inputs.host, generatedAt: inputs.generatedAt, inputsHash: inputs.inputsHash, failures }, null, 2));
    for (const f of failures) log.warn(`  ${f}`);
    log.warn(`${inputs.host}: ${failures.length} assembly failure(s); wrote brand-history.rejected.json, left brand-history.json as it was`);
    return { status: "rejected", exitCode: historyExitCode({ status: "rejected" }), path: rejectedPath, failures, history };
  }
  await rm(rejectedPath, { force: true });
  const lazy = join(store.root, "brand-history");
  await mkdir(join(lazy, "captures"), { recursive: true });
  let lazyWrites = 0;
  if (await writeIfChanged(join(lazy, "copy.json"), CopyFile.parse({ schemaVersion: HISTORY_VERSION, months: copy }))) lazyWrites++;
  for (const [m, rows] of Object.entries(captures)) if (await writeIfChanged(join(lazy, "captures", `${m}.json`), rows)) lazyWrites++;
  const changed = await writeIfChanged(store.brandHistoryPath, history);
  const partial = Boolean(inputs.eras.partial);
  const b = history.boundaries.length, e = history.eras.length;
  log.info(`${inputs.host}: ${changed ? "wrote" : "unchanged"} brand-history.json (${history.months.length} months, ${e} eras, ${b} boundaries, ${history.survival.filter((t) => t.heirloom).length} heirloom track(s))${lazyWrites ? `, ${lazyWrites} lazy file(s) updated` : ""}${inputs.eras.partial ? "; eras.json is partial" : ""}`);
  const status = changed ? "written" as const : "unchanged" as const;
  return { status, partial, exitCode: historyExitCode({ status, partial }), path: store.brandHistoryPath, history };
}
