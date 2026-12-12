import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pLimit from "p-limit";
import { BrandStore } from "../ingest/store.js";
import { DEFAULT_STEP } from "../ingest/plan.js";
import { expandRange } from "../ingest/months.js";
import type { SnapshotMeta, Step } from "../ingest/types.js";
import { normaliseTarget } from "../util/slug.js";
import { loadEnv, requireEnv } from "../util/env.js";
import { log } from "../util/log.js";
import { acquireLock } from "../util/pace.js";
import { brandAnchors, cachedFingerprintFresh, FINGERPRINT_VERSION, fingerprintSnapshot, hamming, isUnchanged, missingAnchors, tokenSimilarity, type CachedFingerprint, type Fingerprint } from "./fingerprint.js";
import { staleExtraction } from "./stale.js";
import type { BrandSystem, Cost, Degradation, MonthExtraction, ProviderName } from "./schema.js";
import { emptyLedger, mergeLedger, readLedger, recordFailed, recordReused, recordRun, recordSpend } from "./ledger.js";
import type { BrandProvider } from "../providers/types.js";
import { TasteProvider, DEFAULT_CREDIT_USD, normaliseTaste, type TasteResult } from "../providers/taste.js";
import { BrandLoreProvider } from "../providers/brandlore/index.js";
import { dembrandtLogoBytes, dembrandtLogoBytesOrFetch, type DembrandtResult } from "../providers/brandlore/dembrandt.js";
import { assembleBrand, cachedLogoRecords, cachedStyle, degradationFromRaw, readSnapshotInputs, type BrandLoreRaw, type SnapshotInputs } from "../providers/brandlore/assemble.js";
import { enrich } from "../providers/brandlore/enrich.js";
import { StyleGate, STYLE_MAX_TRIES } from "../providers/brandlore/stylegate.js";
import { dembrandtBaseline } from "../providers/brandlore/baseline.js";
import { aggregate, compareMonth, formatComparison, type MonthComparison } from "./compare.js";
import type Anthropic from "@anthropic-ai/sdk";

export { restyleStopReason } from "../providers/brandlore/stylegate.js";

export interface ExtractOptions {
  url: string;
  /** Months to extract again although cached: their snapshot was re-rendered on the same capture (ingest --rerender-unsettled). */
  force?: string[];
  provider: ProviderName;
  from?: string;
  to?: string;
  step?: Step;
  out?: string;
  /** Explicit months instead of the range. Required for taste. */
  months?: string[];
  concurrency?: number;
  /** Max new provider runs this invocation. */
  limit?: number;
  dryRun?: boolean;
  /** brandlore only */
  source?: "local" | "archive";
  llm?: boolean;
  model?: string;
  /** taste only: full extraction (default) or a section list */
  sections?: string[] | null;
  /** brandlore: reuse the chain root for months whose fingerprint and anchors are unchanged (default true). `--no-reuse` sets false. */
  reuse?: boolean;
  /** Tests: this provider instead of the one --provider builds. */
  providerImpl?: BrandProvider;
}

export interface ExtractSummary {
  provider: ProviderName;
  months: number;
  cached: number;
  reused: number;
  ran: number;
  failed: number;
  skippedByLimit: number;
  /** Degraded months whose style pass ran again from the cached Dembrandt output and now has an answer (#8). */
  restyled: number;
  /** Months written this run without a style answer, cached as degraded (#8). */
  degraded: number;
  durationMs: number;
}

const CORE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

function makeProvider(opts: ExtractOptions, store: BrandStore): BrandProvider {
  if (opts.providerImpl) return opts.providerImpl;
  loadEnv();
  if (opts.provider === "taste") {
    return new TasteProvider({
      apiKey: requireEnv("TASTE_API_KEY"),
      creditUsd: Number(process.env.TASTE_CREDIT_USD ?? DEFAULT_CREDIT_USD),
      sections: opts.sections ?? null,
    });
  }
  return new BrandLoreProvider({ bundleDir: store.bundleDir, cwd: CORE_DIR, source: opts.source, llm: opts.llm, model: opts.model });
}

/** The directory label: our provider on the archive playback is stored apart from the real results. */
function providerLabel(opts: ExtractOptions): ProviderName {
  return opts.provider === "brandlore" && opts.source === "archive" ? "brandlore-archive" : opts.provider;
}

/** Every snapshots/<YYYY-MM> folder that holds a meta.json: what Stage 1 has written, read from disk alone (#6). */
async function snapshotMetas(store: BrandStore): Promise<Map<string, SnapshotMeta>> {
  const dirs = (await readdir(join(store.root, "snapshots")).catch(() => [] as string[])).filter((d) => /^\d{4}-\d{2}$/.test(d)).sort();
  const out = new Map<string, SnapshotMeta>();
  for (const month of dirs) {
    const meta = await store.readMeta(month);
    if (meta) out.set(month, meta);
  }
  return out;
}

/**
 * The months extract works on (#6), chosen from the months Stage 1 wrote, with no archive, live site, model or
 * clock: `--months` as given; otherwise the step's calendar grid (quarterly keeps Jan, Apr, Jul and Oct, as
 * ingest plans it, so a monthly refine does not triple the run) between --from and --to, each defaulting to the
 * first and last month on disk. The months on disk win over ingest's default window. notIngested is the grid
 * months, or named months, that have no snapshot yet.
 */
export function selectMonths(onDisk: string[], opts: { from?: string; to?: string; step?: Step; months?: string[] }): { months: string[]; notIngested: string[]; range?: { from: string; to: string } } {
  const have = new Set(onDisk);
  if (opts.months?.length) {
    const months = [...new Set(opts.months)].sort();
    return { months, notIngested: months.filter((m) => !have.has(m)) };
  }
  const sorted = [...onDisk].sort();
  const from = opts.from ?? sorted[0];
  const to = opts.to ?? sorted.at(-1);
  if (!from || !to) return { months: [], notIngested: [] };
  let grid: string[];
  try { grid = expandRange(from, to, opts.step ?? DEFAULT_STEP); } catch (err) {
    if (/is after/.test((err as Error).message) && (!opts.from || !opts.to)) grid = []; // a bound past the last month on disk
    else throw err;
  }
  return { months: grid.filter((m) => have.has(m)), notIngested: grid.filter((m) => !have.has(m)), ...(grid.length ? { range: { from: grid[0], to: grid.at(-1)! } } : {}) };
}

async function loadFingerprints(store: BrandStore, months: { month: string; meta: SnapshotMeta }[]): Promise<Map<string, Fingerprint>> {
  type Cached = Record<string, CachedFingerprint>;
  let cache: Cached = {};
  try { cache = JSON.parse(await readFile(store.fingerprintsPath, "utf8")) as Cached; } catch { /* none */ }
  const out = new Map<string, Fingerprint>();
  let dirty = false;
  for (const { month, meta } of months) {
    const ts = meta.picked!.timestamp;
    const hit = cache[month];
    // Same capture and same tokeniser rules; an entry made under older rules (no triplet tokens) is recomputed.
    if (cachedFingerprintFresh(hit, ts)) { out.set(month, hit); continue; }
    const fp = await fingerprintSnapshot(store.monthDir(month));
    cache[month] = { ...fp, timestamp: ts, version: FINGERPRINT_VERSION };
    out.set(month, fp);
    dirty = true;
  }
  if (dirty) {
    await mkdir(dirname(store.fingerprintsPath), { recursive: true });
    await writeFile(store.fingerprintsPath, JSON.stringify(cache, null, 1));
  }
  return out;
}

async function readExtraction(store: BrandStore, provider: string, month: string): Promise<MonthExtraction | null> {
  try { return JSON.parse(await readFile(store.extractPath(provider, month), "utf8")) as MonthExtraction; } catch { return null; }
}

/** A run month's style Degradation, when it has one. */
const styleDegradation = (rec: MonthExtraction | null | undefined): Degradation | undefined => rec?.degraded?.find((d) => d.step === "style");

/** The record without its degraded list, so a rebuilt month that is whole again carries none. */
function withoutDegraded(rec: MonthExtraction): MonthExtraction {
  const { degraded: _old, ...rest } = rec;
  return rest;
}

const addCost = (a: Cost, b: Cost): Cost => ({
  usd: +((a.usd ?? 0) + (b.usd ?? 0)).toFixed(4),
  ...(a.credits || b.credits ? { credits: (a.credits ?? 0) + (b.credits ?? 0) } : {}),
  ...(a.inputTokens || b.inputTokens ? { inputTokens: (a.inputTokens ?? 0) + (b.inputTokens ?? 0) } : {}),
  ...(a.outputTokens || b.outputTokens ? { outputTokens: (a.outputTokens ?? 0) + (b.outputTokens ?? 0) } : {}),
});

function styleStopError(stop: { month: string; kind: string; message: string }, what: string): Error {
  const hint = stop.kind === "auth" ? "set ANTHROPIC_API_KEY in .env at the project root (see CLAUDE.md)" : "check the Anthropic account's credit balance and limits";
  return new Error(`style pass stopped at ${stop.month} (${stop.kind}): ${stop.message.replace(/\.$/, "")}. No later month was called: ${what} Fix: ${hint}, then rerun brandlore extract.`);
}

export async function extractBrand(opts: ExtractOptions): Promise<ExtractSummary> {
  const started = Date.now();
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const step = opts.step ?? DEFAULT_STEP;
  const label = providerLabel(opts);

  if (opts.provider === "taste" && !opts.months?.length) {
    throw new Error("The taste provider costs credits per month. Name the months explicitly with --months, e.g. --months 2019-04,2024-06.");
  }

  // Every input of this stage is on disk, so the months come from disk too (#6): no plan, archive or clock.
  const metas = await snapshotMetas(store);
  const sel = selectMonths([...metas.keys()], { from: opts.from, to: opts.to, step, months: opts.months });
  const months = sel.months.flatMap((month) => { const meta = metas.get(month); return meta?.status === "ok" && meta.picked ? [{ month, meta }] : []; });
  const gaps = sel.months.length - months.length;
  if (!metas.size) log.warn(`${target.host}: no snapshots on disk under ${join(store.root, "snapshots")}; run brandlore ingest first`);
  const where = opts.months?.length ? `${sel.months.length} named` : sel.range ? `${sel.range.from}..${sel.range.to} ${step}` : "range";
  const missing = sel.notIngested.length ? `, ${sel.notIngested.length} not ingested${sel.notIngested.length <= 6 ? ` (${sel.notIngested.join(" ")})` : ""}: run brandlore ingest for them` : "";
  log.info(`${target.host}: ${months.length} rendered months on disk in ${where} (${gaps} gaps${missing})`);

  const fps = await loadFingerprints(store, months);
  // Taste never reuses: every named month is a deliberate paid run.
  const reuseAllowed = opts.provider === "brandlore" && opts.reuse !== false;
  const dry = Boolean(opts.dryRun);
  const limit = opts.limit ?? (opts.provider === "taste" ? 4 : Infinity);

  const release = dry ? () => {} : acquireLock(opts.out ?? "data", `extract ${target.host} ${opts.provider}`);
  const provider = dry ? undefined : makeProvider(opts, store);
  // Degraded months get their style pass again from the cached Dembrandt output when the pass is on (#8).
  const restyleAllowed = opts.provider === "brandlore" && opts.llm !== false && (dry || Boolean(provider?.restyle));
  const ledger = emptyLedger(); // this run's deltas; merged onto disk at the end
  if (!dry) {
    await mkdir(store.extractDir(label), { recursive: true });
    await mkdir(store.rawDir(label), { recursive: true });
  }
  const assetDir = store.extractDir(label);

  let cached = 0, reused = 0, ran = 0, failed = 0, skippedByLimit = 0, dispatched = 0, pending = 0, stale = 0, restyled = 0, restyling = 0, degradedWritten = 0;
  const pl = pLimit(Math.max(1, opts.concurrency ?? (opts.provider === "taste" ? 4 : 2)));
  const inFlight: Promise<unknown>[] = [];
  const degradedNote = (d: Degradation[] | undefined) => (d?.length ? `  degraded: ${d.map((x) => `${x.step} (${x.reason})`).join(", ")}` : "");

  const runMonth = (d: { month: string; meta: SnapshotMeta }, fp: Fingerprint): Promise<MonthExtraction | undefined> => pl(async () => {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const archiveUrl = d.meta.picked!.archiveUrl;
    const timestamp = d.meta.picked!.timestamp;
    try {
      const out = await provider!.extract({ month: d.month, snapshotDir: store.monthDir(d.month), archiveUrl, assetDir });
      const rec: MonthExtraction = {
        month: d.month, provider: label, status: "ok",
        ...(out.degraded?.length ? { degraded: out.degraded } : {}),
        source: { kind: "run", url: archiveUrl, timestamp, startedAt, ms: out.ms, cost: out.cost, submissionId: out.submissionId, model: out.model },
        fingerprint: { tokenHash: fp.tokenHash, heroHash: fp.heroHash }, brand: out.brand,
      };
      await writeFile(store.rawPath(label, d.month), JSON.stringify(out.raw, null, 1));
      await writeFile(store.extractPath(label, d.month), JSON.stringify(rec, null, 2));
      recordRun(ledger, label, out.cost, out.ms);
      ran++;
      if (out.degraded?.length) degradedWritten++;
      const b = out.brand;
      log.info(`${d.month} ${label} ok ${(out.ms / 1000).toFixed(0)}s  primary ${b.colors.primary} accent ${b.colors.accent} surface ${b.colors.surface} text ${b.colors.text}  ${b.type.heading.family} / ${b.type.body.family}  radius ${b.shape.radius} depth ${b.elevation.shadowDepth}${b.style.primary ? `  ${b.style.primary}` : ""}${out.cost.usd ? `  $${out.cost.usd}` : ""}${out.cost.credits ? `  ${out.cost.credits}cr` : ""}${degradedNote(out.degraded)}`);
      return rec;
    } catch (err) {
      const msg = (err as Error).message.split("\n")[0];
      const rec: MonthExtraction = {
        month: d.month, provider: label, status: "failed",
        source: { kind: "run", url: archiveUrl, timestamp, startedAt, ms: Date.now() - t0, cost: {} },
        fingerprint: { tokenHash: fp.tokenHash, heroHash: fp.heroHash }, error: msg,
      };
      await writeFile(store.extractPath(label, d.month), JSON.stringify(rec, null, 2));
      recordFailed(ledger, label, Date.now() - t0);
      failed++;
      log.error(`${d.month} ${label} failed: ${msg}`);
      return undefined;
    }
  });

  // A degraded run month again: the style pass on the cached Dembrandt output and the stored snapshot (#8).
  const restyleMonth = (d: { month: string; meta: SnapshotMeta }, existing: MonthExtraction, tries: number): Promise<MonthExtraction | undefined> => pl(async () => {
    try {
      const raw = await readJsonFile<unknown>(store.rawPath(label, d.month));
      const out = await provider!.restyle!({ month: d.month, snapshotDir: store.monthDir(d.month), archiveUrl: d.meta.picked!.archiveUrl, assetDir, raw, previous: existing.brand, tries });
      const src = existing.source.kind === "run" ? existing.source : undefined;
      const rec: MonthExtraction = {
        ...withoutDegraded(existing),
        ...(out.degraded?.length ? { degraded: out.degraded } : {}),
        ...(src ? { source: { ...src, cost: addCost(src.cost, out.cost), ...(out.model ? { model: out.model } : {}) } } : {}),
        brand: out.brand,
      };
      await writeFile(store.rawPath(label, d.month), JSON.stringify(out.raw, null, 1));
      await writeFile(store.extractPath(label, d.month), JSON.stringify(rec, null, 2));
      recordSpend(ledger, label, out.cost);
      if (out.degraded?.length) degradedWritten++; else restyled++;
      log.info(`${d.month} ${label} restyled from the cached Dembrandt output: ${out.degraded?.length ? `still degraded (${out.degraded.map((x) => x.reason).join(", ")})` : `primary ${out.brand.colors.primary} accent ${out.brand.colors.accent}${out.brand.style.primary ? `  ${out.brand.style.primary}` : ""}${out.cost.usd ? `  $${out.cost.usd}` : ""}`}`);
      return rec;
    } catch (err) {
      log.error(`${d.month} ${label} restyle failed: ${(err as Error).message.split("\n")[0]}; the cached record stays`);
      return undefined;
    }
  });

  // Decide run vs reuse month by month. The chain root is the last month that produced (or is producing) a brand.
  // Reuse needs the fingerprint to match AND every anchor of the root's own brand (its role colours and faces, as
  // far as the root's CSS declares them) to still be in this month's token set, so a palette or type refresh under
  // a stable layout runs instead of inheriting. When the root is still running, the decision waits for it.
  type Root = { month: string; fp: Fingerprint; rec: () => Promise<Pick<MonthExtraction, "brand" | "degraded"> | undefined> };
  let root: Root | null = null;
  // Cached months found stale in this pass, or being restyled: the reused months that inherited from them are re-decided too.
  const staleRoots = new Set<string>();
  const restyledRoots = new Set<string>();
  try {
    for (const m of months) {
      const fp = fps.get(m.month)!;
      const existing = await readExtraction(store, label, m.month);
      const reusedFrom = existing?.source.kind === "reused" ? existing.source.from : undefined;
      const why = existing?.status !== "ok" ? undefined
        : reusedFrom && restyledRoots.has(reusedFrom) ? `root ${reusedFrom} is being restyled`
        : opts.force?.includes(m.month) ? "asked to extract again (--force)"
        : staleExtraction(existing, m.meta.picked, { fingerprint: fp, staleRoots });
      if (why) {
        // The record stays on disk until this month's new run or reuse replaces it.
        stale++;
        staleRoots.add(m.month);
        log.info(`${dry ? "  " : ""}${m.month} stale: ${why}`);
      }
      if (existing?.status === "ok" && !why) {
        const deg = existing.source.kind === "run" ? styleDegradation(existing) : undefined;
        if (deg && restyleAllowed && deg.tries < STYLE_MAX_TRIES) {
          if (dispatched >= limit) { skippedByLimit++; root = { month: m.month, fp, rec: async () => existing }; continue; }
          dispatched++;
          restyledRoots.add(m.month);
          if (dry) {
            restyling++;
            log.info(`  ${m.month} restyle (degraded: ${deg.reason}${deg.tries ? `; ${deg.tries} of ${STYLE_MAX_TRIES} tries used` : ""})`);
            root = { month: m.month, fp, rec: async () => existing };
            continue;
          }
          const p = restyleMonth(m, existing, deg.tries);
          inFlight.push(p);
          root = { month: m.month, fp, rec: () => p.then((r) => r ?? existing) };
          continue;
        }
        cached++;
        root = { month: m.month, fp, rec: async () => existing };
        if (dry) log.info(`  ${m.month} cached  tokens ${fp.tokens.length}${deg ? `  degraded: ${deg.reason}${deg.tries >= STYLE_MAX_TRIES ? ` (not retried after ${deg.tries} tries; --renormalise --restyle forces it)` : opts.llm === false ? " (style pass off)" : ""}` : ""}`);
        continue;
      }
      const stats = root ? `tokens ${fp.tokens.length}  sim ${tokenSimilarity(root.fp.tokens, fp.tokens).toFixed(2)} vs ${root.month}  hero ${hamming(root.fp.heroHash, fp.heroHash)}` : `tokens ${fp.tokens.length}`;
      if (root && reuseAllowed && isUnchanged(root.fp, fp)) {
        const from = root.month;
        const rr = await root.rec();
        const rb = rr?.brand;
        if (rb) {
          const anchors = brandAnchors(rb, root.fp.tokens);
          const missing = missingAnchors(anchors, fp.tokens);
          const n = anchors.colours.length + anchors.fonts.length;
          if (!missing.length) {
            reused++;
            if (dry) log.info(`  ${m.month} reuse (from ${from})  ${stats}  anchors ${n}/${n}`);
            else {
              // A reused month is what its root is, degraded included (#8); its motion and icons are its own.
              const brand = opts.provider === "brandlore" ? await refreshReused(store, label, m.month, from, rb) : rb;
              const rec: MonthExtraction = { month: m.month, provider: label, status: "ok", ...(rr?.degraded?.length ? { degraded: rr.degraded } : {}), source: { kind: "reused", from }, fingerprint: { tokenHash: fp.tokenHash, heroHash: fp.heroHash }, brand };
              await writeFile(store.extractPath(label, m.month), JSON.stringify(rec, null, 2));
              recordReused(ledger, label);
            }
            continue;
          }
          log.info(`${dry ? "  " : ""}${m.month} run: ${missing.join(", ")} of ${from} gone  ${stats}`);
        } else if (dry) {
          // The root is not extracted yet, so its anchors are unknown here; they are checked at run time.
          pending++;
          log.info(`  ${m.month} reuse? (from ${from}, anchors checked once it is extracted)  ${stats}`);
          continue;
        } else {
          // The root failed or was left for the next invocation; this month waits with it rather than inheriting nothing.
          continue;
        }
      } else if (dry) log.info(`  ${m.month} run  ${stats}`);
      if (dispatched >= limit) { skippedByLimit++; root = { month: m.month, fp, rec: async () => undefined }; continue; }
      dispatched++;
      if (dry) { root = { month: m.month, fp, rec: async () => undefined }; continue; }
      const p = runMonth(m, fp);
      inFlight.push(p);
      root = { month: m.month, fp, rec: () => p };
    }
    await Promise.all(inFlight);
  } finally {
    await provider?.close?.();
    release();
  }
  if (!dry) await mergeLedger(store.ledgerPath, ledger);

  const summary: ExtractSummary = { provider: label, months: months.length, cached, reused: reused + pending, ran, failed, skippedByLimit, restyled: dry ? restyling : restyled, degraded: degradedWritten, durationMs: Date.now() - started };
  if (dry) log.info(`${label}: ${months.length} months, ${cached} cached${stale ? `, ${stale} stale` : ""}${restyling ? `, ${restyling} degraded to restyle` : ""}, ${reused} unchanged (reuse)${pending ? ` + ${pending} pending an anchor check` : ""}, ${dispatched - restyling} to run${skippedByLimit ? `, ${skippedByLimit} beyond --limit ${limit}` : ""}${reuseAllowed ? "" : "  (reuse off)"}`);
  else log.info(`done: ${ran} ran, ${restyled ? `${restyled} restyled, ` : ""}${reused} reused, ${cached} cached${stale ? ` (${stale} stale re-decided)` : ""}, ${failed} failed${degradedWritten ? `, ${degradedWritten} degraded (no style answer; the next extract restyles them)` : ""}${skippedByLimit ? `, ${skippedByLimit} left for the next run (--limit)` : ""}, ${(summary.durationMs / 1000).toFixed(0)}s`);
  const stop = provider?.styleStop?.();
  if (stop) throw styleStopError(stop, `${degradedWritten} month(s) were cached without the style pass and marked degraded; the next brandlore extract restyles them from the cached Dembrandt output, with no Dembrandt run.`);
  return summary;
}

/**
 * A reused month's brand: its root's record, with the motion and icon signatures rebuilt from the month's own
 * snapshot so they stay per month. They go through enrich, the one build a fresh extract and --renormalise use; every
 * other field is the root's, key order included. The Dembrandt reading is the root's, the only one of this design.
 * A signature the builders do not return is dropped rather than inherited from the root.
 */
export function reusedBrand(root: BrandSystem, raw: DembrandtResult | undefined, snap: Pick<SnapshotInputs, "html" | "css"> & Partial<Pick<SnapshotInputs, "index" | "probes">>): BrandSystem {
  const built = enrich(root, raw, { css: snap.css, index: snap.index, html: snap.html, probes: snap.probes }).brand;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(root)) {
    if (k === "motion" || k === "icons") { if (built[k]) out[k] = built[k]; continue; }
    out[k] = v;
  }
  if (built.motion && !("motion" in out)) out.motion = built.motion;
  if (built.icons && !("icons" in out)) out.icons = built.icons;
  return out as unknown as BrandSystem;
}

/** reusedBrand from the store: the root's cached Dembrandt output and this month's snapshot. Without the snapshot the root's signatures are dropped. */
async function refreshReused(store: BrandStore, label: string, month: string, from: string, root: BrandSystem): Promise<BrandSystem> {
  try {
    const raw = (await readJsonFile<BrandLoreRaw>(store.rawPath(label, from)))?.dembrandt;
    return reusedBrand(root, raw, await readSnapshotInputs(store.monthDir(month), month));
  } catch (err) {
    log.warn(`${month} (reused from ${from}): motion and icons not rebuilt from its own snapshot: ${(err as Error).message.split("\n")[0]}`);
    const { motion: _m, icons: _i, ...rest } = root;
    return rest;
  }
}

async function readJsonFile<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { return undefined; }
}

/**
 * Rebuild every normalised extraction from the cached raw provider output, with no provider calls.
 * Used whenever the normaliser's definitions change (e.g. primary vs cta); reused months follow their root.
 * Our records are built by assembleBrand, the same function a fresh extract uses (#3), so a rebuild of an
 * unchanged month reproduces it. A month whose cached output has no style answer is marked degraded and
 * reported (#8); `brandlore extract` restyles it.
 *
 * restyle: re-run only the Claude style pass for each extracted month, from the cached Dembrandt output and the stored
 * snapshot (no Dembrandt run, no archive traffic), so the model judges the roles the current normaliser produces.
 * The first authentication or quota error stops the calls: the remaining months are rebuilt with their cached
 * style, and the run then fails with that one message.
 */
export async function renormalise(opts: { url: string; out?: string; provider: ProviderName; restyle?: boolean; model?: string; client?: Anthropic }): Promise<{ rebuilt: number; reused: number; skipped: number; degraded: string[]; usd?: number }> {
  // The style pass builds its Anthropic client from ANTHROPIC_API_KEY, which lives in .env (extractBrand loads it in makeProvider).
  if (opts.restyle) loadEnv();
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const months = (await readdir(store.extractDir(opts.provider)).catch(() => [] as string[])).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 7)).sort();
  let rebuilt = 0, reused = 0, skipped = 0, restyleUsd = 0;
  const gate = new StyleGate({ model: opts.model, client: opts.client });
  const degraded = new Map<string, Degradation[]>();
  const fresh = new Map<string, MonthExtraction>();
  for (const month of months) {
    const rec = await readExtraction(store, opts.provider, month);
    if (!rec || rec.status !== "ok") { skipped++; continue; }
    if (rec.source.kind === "reused") continue; // second pass
    let raw: unknown;
    try { raw = JSON.parse(await readFile(store.rawPath(opts.provider, month), "utf8")); } catch { skipped++; continue; }
    let brand = rec.brand!;
    let deg: Degradation[] | undefined = rec.degraded;
    if (opts.provider === "taste") {
      const ds = (raw as TasteResult).result?.design_system;
      if (!ds) { skipped++; continue; }
      brand = { ...normaliseTaste(ds), logo: rec.brand?.logo };
    } else {
      const r = raw as BrandLoreRaw;
      if (!r.dembrandt) {
        log.warn(`${month}: no cached Dembrandt output to rebuild from (a record from the removed css-analyzer fallback); delete ${store.extractPath(opts.provider, month)} and rerun brandlore extract`);
        skipped++;
        continue;
      }
      const snap = await readSnapshotInputs(store.monthDir(month), month);
      const inputs: Parameters<typeof assembleBrand>[0] = { dembrandt: r.dembrandt, snapshot: snap, ...cachedLogoRecords(rec.brand, r.dembrandt) };
      // a logo is rebuilt from the cached Dembrandt output and the stored page, so a fix to how it is saved (a sprite's
      // <use> resolved, a data: src read, 2026-12-06) reaches months already extracted, including months that saved none
      // the archive is asked for the logo only while the month has none saved (it was too slow when Dembrandt ran)
      const lb = inputs.logo ? dembrandtLogoBytes(r.dembrandt, snap.html) : await dembrandtLogoBytesOrFetch(r.dembrandt, snap.html);
      if (lb && inputs.logo?.tier === "markup" && inputs.logo.file.startsWith(month)) {
        const path = join(store.extractDir(opts.provider), inputs.logo.file), old = await readFile(path).catch(() => null);
        if (lb.format === inputs.logo.format && (!old || !old.equals(lb.bytes))) await writeFile(path, lb.bytes);
      } else if (lb && !inputs.logo) {
        const file = `${month}.logo.${lb.format}`;
        await writeFile(join(store.extractDir(opts.provider), file), lb.bytes);
        inputs.logo = { file, format: lb.format, tier: lb.tier, ...(lb.source ? { source: lb.source } : {}) };
      }
      let style = cachedStyle(r);
      let styleDeg = style ? undefined : styleDegradation(rec) ?? degradationFromRaw(r);
      if (opts.restyle && snap.heroPng && opts.provider === "brandlore" && !gate.stop) {
        const g = await gate.run(month, snap.heroPng, assembleBrand(inputs), styleDeg?.tries ?? 0);
        restyleUsd += g.cost.usd ?? 0;
        if (g.style) {
          style = g.style;
          styleDeg = undefined;
          r.style = g.style;
          await writeFile(store.rawPath(opts.provider, month), JSON.stringify(r, null, 1));
        } else {
          if (!gate.stop) log.warn(`${month} restyle failed: ${g.degraded!.reason}; keeping the cached style`);
          if (styleDeg) styleDeg = g.degraded;
        }
      }
      brand = assembleBrand(inputs, style);
      deg = styleDeg ? [styleDeg] : undefined;
    }
    const next: MonthExtraction = { ...withoutDegraded(rec), ...(deg?.length ? { degraded: deg } : {}), brand };
    await writeFile(store.extractPath(opts.provider, month), JSON.stringify(next, null, 2));
    if (deg?.length) degraded.set(month, deg);
    fresh.set(month, next);
    rebuilt++;
  }
  for (const month of months) {
    const rec = await readExtraction(store, opts.provider, month);
    if (!rec || rec.status !== "ok" || rec.source.kind !== "reused") continue;
    const root = fresh.get(rec.source.from) ?? (await readExtraction(store, opts.provider, rec.source.from));
    if (!root?.brand) { skipped++; continue; }
    const brand = opts.provider !== "taste" ? await refreshReused(store, opts.provider, month, rec.source.from, root.brand) : root.brand;
    const next: MonthExtraction = { ...withoutDegraded(rec), ...(root.degraded?.length ? { degraded: root.degraded } : {}), brand };
    await writeFile(store.extractPath(opts.provider, month), JSON.stringify(next, null, 2));
    if (root.degraded?.length) degraded.set(month, root.degraded);
    reused++;
  }
  log.info(`${target.host} ${opts.provider}: renormalised ${rebuilt} extracted months, ${reused} reused months refreshed, ${skipped} skipped`);
  const degradedMonths = [...degraded.keys()].sort();
  if (degradedMonths.length) log.warn(`${target.host} ${opts.provider}: ${degradedMonths.length} degraded month(s) have no style answer: ${degradedMonths.map((m) => `${m} (${degraded.get(m)!.map((d) => d.reason).join(", ")})`).join("; ").slice(0, 600)}. Run brandlore extract to restyle them from the cached Dembrandt output.`);
  if (opts.restyle) log.info(`${target.host}: restyle cost $${restyleUsd.toFixed(3)}`);
  const restyleStop = gate.stop;
  if (restyleStop) {
    const hint = restyleStop.kind === "auth" ? "set ANTHROPIC_API_KEY in .env at the project root (see CLAUDE.md)" : "check the Anthropic account's credit balance and limits";
    throw new Error(`restyle stopped at ${restyleStop.month} (${restyleStop.kind}): ${restyleStop.message.replace(/\.$/, "")}. No later month was called: months before it were restyled, ${restyleStop.month} and after kept their cached style, and all were renormalised. Fix: ${hint}, then rerun --renormalise --restyle.`);
  }
  return { rebuilt, reused, skipped, degraded: degradedMonths };
}

/** Write the raw-Dembrandt benchmark series (extract/dembrandt) from the cached brandlore raw output; no calls. */
export async function writeBaseline(opts: { url: string; out?: string }): Promise<{ written: number; skipped: number }> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const months = (await readdir(store.extractDir("brandlore")).catch(() => [] as string[])).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 7)).sort();
  await mkdir(store.extractDir("dembrandt"), { recursive: true });
  let written = 0, skipped = 0;
  for (const month of months) {
    const rec = await readExtraction(store, "brandlore", month);
    if (!rec || rec.status !== "ok") { skipped++; continue; }
    const root = rec.source.kind === "reused" ? rec.source.from : month;
    const raw = await readJsonFile<{ dembrandt?: DembrandtResult }>(store.rawPath("brandlore", root));
    if (!raw?.dembrandt) { skipped++; continue; }
    const out: MonthExtraction = { month, provider: "dembrandt", status: "ok", source: rec.source.kind === "reused" ? rec.source : { kind: "run", url: `cache:${store.rawPath("brandlore", root)}`, startedAt: new Date().toISOString(), ms: 0, cost: { usd: 0 } }, fingerprint: rec.fingerprint, brand: dembrandtBaseline(raw.dembrandt) };
    await writeFile(store.extractPath("dembrandt", month), JSON.stringify(out, null, 2));
    written++;
  }
  log.info(`${target.host} dembrandt baseline: ${written} months written from the cache, ${skipped} skipped`);
  return { written, skipped };
}

export async function compareProviders(opts: { url: string; out?: string; reference: ProviderName; candidate: ProviderName }): Promise<{ rows: MonthComparison[]; aggregate: ReturnType<typeof aggregate> }> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const refMonths = (await readdir(store.extractDir(opts.reference)).catch(() => [] as string[])).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 7));
  const rows: MonthComparison[] = [];
  for (const month of refMonths.sort()) {
    const ref = await readExtraction(store, opts.reference, month);
    const cand = await readExtraction(store, opts.candidate, month);
    if (ref?.status !== "ok" || !ref.brand || cand?.status !== "ok" || !cand.brand) continue;
    rows.push(compareMonth(month, ref.brand, cand.brand));
  }
  const agg = aggregate(rows);
  await mkdir(store.compareDir, { recursive: true });
  await writeFile(join(store.compareDir, `${opts.candidate}-vs-${opts.reference}.json`), JSON.stringify({ reference: opts.reference, candidate: opts.candidate, comparedAt: new Date().toISOString(), aggregate: agg, months: rows }, null, 2));
  for (const line of formatComparison(rows, agg, opts.reference, opts.candidate)) log.info(line);
  return { rows, aggregate: agg };
}

export async function printLedger(opts: { url: string; out?: string }): Promise<void> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const { formatLedger } = await import("./ledger.js");
  for (const line of formatLedger(await readLedger(store.ledgerPath))) log.info(line);
}
