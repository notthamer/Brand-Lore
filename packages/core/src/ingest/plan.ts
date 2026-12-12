import { readHomes, findHomes } from "./homes.js";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkAvailability, loadCaptures, loadFirstCapture, loadHistory } from "./cdx.js";
import { identifyBrand, probeLive } from "./identity.js";
import { realBrandName } from "../history/name.js";
import type { Identity } from "./types.js";
import { log } from "../util/log.js";
import { BRAND_WINDOW_MONTHS, DEFAULT_WINDOW_MONTHS, expandRange, planMonths, planMonthsAcross, resolveRange, shiftMonths, timestampToMonth } from "./months.js";
import { isSubdomain } from "../util/slug.js";
import { monthsAgo, STALE_MONTHS } from "./identity.js";
import { BrandStore } from "./store.js";
import type { IngestPlan, MonthPlan, SnapshotMeta, Step } from "./types.js";
import { normaliseTarget } from "../util/slug.js";

export interface PlanOptions {
  url: string;
  from?: string;
  to?: string;
  step?: Step;
  out?: string;
  concurrency?: number;
  retryGaps?: boolean;
  /** Months to re-render even when cached, e.g. after a renderer fix. */
  force?: string[];
  /** Run the identity step (who owns the domain, when the brand starts). Default true when `from` is omitted. */
  identity?: boolean;
  /** "auto" (identity decides), "first" (first capture), or a YYYY-MM to start at. */
  start?: string;
  /** Look up the window's daily captures (default true). False skips that CDX call, the slowest and least reliable one:
   * monthPlans is empty and the month counts are zero. For a UI that prices from the month index (history.json). */
  captures?: boolean;
  /** Earlier homes (ingest/homes.ts): true reads the verified homes.json; a list checks those addresses first. */
  homes?: boolean | string[];
  now?: Date;
}

export const DEFAULT_STEP: Step = "quarterly";

/** Measured 2026-10-29 on stripe.com at concurrency 1 with the archive unthrottled. */
export const DEFAULT_PER_RENDER_MS = 19_000;
/** Below this many successful renders on disk, the default is more trustworthy than the data. */
export const MIN_SAMPLES = 5;

export function medianMs(samples: number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Median wall time of successful render attempts across every brand in the data directory.
 * Median, not mean: the archive's throttle stalls (10 to 110 min attempts) would otherwise dominate.
 */
export async function measurePerRenderMs(outDir: string): Promise<{ ms: number; source: "measured" | "default"; samples: number }> {
  const samples: number[] = [];
  let brands: string[] = [];
  try {
    brands = await readdir(outDir);
  } catch {
    /* no data yet */
  }
  for (const brand of brands) {
    const snapshots = join(outDir, brand, "snapshots");
    let months: string[] = [];
    try {
      months = await readdir(snapshots);
    } catch {
      continue;
    }
    for (const month of months) {
      try {
        const meta = JSON.parse(await readFile(join(snapshots, month, "meta.json"), "utf8")) as SnapshotMeta;
        for (const a of meta.attempts) if (a.result === "ok") samples.push(a.ms);
      } catch {
        /* partial month, skip */
      }
    }
  }
  const median = samples.length >= MIN_SAMPLES ? medianMs(samples) : null;
  return median === null ? { ms: DEFAULT_PER_RENDER_MS, source: "default", samples: samples.length } : { ms: median, source: "measured", samples: samples.length };
}

/** Pure counting and estimate, given which months are already settled in the cache. */
export function summarisePlan(opts: { monthPlans: MonthPlan[]; done: Set<string>; perRenderMs: number; concurrency: number }) {
  const noCapture = opts.monthPlans.filter((p) => !p.primary).map((p) => p.month);
  const withCapture = opts.monthPlans.length - noCapture.length;
  const alreadyDone = opts.monthPlans.filter((p) => p.primary && opts.done.has(p.month)).length;
  const toRender = withCapture - alreadyDone;
  const concurrency = Math.max(1, opts.concurrency);
  return {
    months: opts.monthPlans.length,
    withCapture,
    noCapture,
    alreadyDone,
    toRender,
    concurrency,
    estimateMs: Math.round((toRender * opts.perRenderMs) / concurrency),
  };
}

/**
 * Where the default window starts. The identity step's later start is applied only at high confidence;
 * otherwise the run begins at the first capture and the plan says what the model proposed, so a wrong
 * identity call is visible and recoverable rather than a silent cut.
 */
export function chooseStartMonth(identity: Identity | undefined, firstCaptureMonth: string | undefined): { startMonth?: string; skipped?: { from: string; to: string }; proposed?: string } {
  const later = identity?.startMonth && (!firstCaptureMonth || identity.startMonth > firstCaptureMonth) ? identity.startMonth : undefined;
  if (!later) return { startMonth: firstCaptureMonth };
  if (identity!.confidence !== "high") return { startMonth: firstCaptureMonth, proposed: later };
  return { startMonth: later, skipped: firstCaptureMonth ? { from: firstCaptureMonth, to: shiftMonths(later, -1) } : undefined };
}

/** A plan for a host the archive has never captured: nothing to render, and the UI must say so at once. */
function notArchivedPlan(target: ReturnType<typeof normaliseTarget>, step: Step, live: IngestPlan["live"], range: { from: string; to: string; defaulted: { from: boolean; to: boolean } }, concurrency: number): IngestPlan {
  return {
    url: target.url, host: target.host, archived: false, live, captureMonths: 0,
    from: range.from, to: range.to, step, defaulted: range.defaulted, firstCapture: undefined, monthPlans: [],
    months: 0, withCapture: 0, noCapture: [], alreadyDone: 0, toRender: 0, perRenderMs: DEFAULT_PER_RENDER_MS,
    estimateSource: "default", concurrency: Math.max(1, concurrency), estimateMs: 0,
  };
}

/**
 * Whether the archive has the host. The Availability API answers fast but has said "never captured" for a host whose
 * capture index lists years of months (posthog.com, 2026-12-06), so its "no" needs the index to agree; without an index
 * answer the "no" stands, as before. An empty index is a "no" whatever the availability check said.
 */
export function archiveVerdict(availability: { available: boolean } | null, history: unknown[] | null): "archived" | "not_archived" | "conflict" {
  if (history && history.length === 0) return "not_archived";
  if (availability && !availability.available) return history ? "conflict" : "not_archived";
  return "archived";
}

/** Everything `ingest` needs to know before launching a browser, and everything `brandlore plan` prints. */
export async function buildPlan(opts: PlanOptions): Promise<IngestPlan> {
  const step = opts.step ?? DEFAULT_STEP;
  const target = normaliseTarget(opts.url);
  const outDir = opts.out ?? "data";
  const store = new BrandStore(join(outDir, target.slug));

  // First and fastest: does the archive know this host at all? The Availability API answers in about a
  // second and is rarely refused; a definite "no" ends here, before any CDX call or model call.
  const from = opts.start && /^\d{4}-\d{2}$/.test(opts.start) ? opts.start : opts.from;
  const identityWanted = (opts.identity ?? true) && opts.start !== "first" && !from;
  const availability = await checkAvailability(target.host);
  let history: Awaited<ReturnType<typeof loadHistory>> | null = null;
  try {
    history = await loadHistory({ host: target.host, cachePath: store.historyPath });
  } catch (err) {
    log.warn(`archive history unavailable (${(err as Error).message.split("\n")[0]}); continuing without the identity step`);
  }
  const verdict = archiveVerdict(availability, history);
  if (verdict === "conflict") log.warn(`the Wayback availability check said ${target.host} was never captured, but the capture index lists ${history!.length} months; going by the index`);
  if (verdict === "not_archived") {
    const probe = await probeLive(target.url);
    const range = resolveRange({ from, to: opts.to, now: opts.now });
    return { ...notArchivedPlan(target, step, probe.status, range, opts.concurrency ?? 1), redirectsTo: probe.finalHost && probe.finalHost !== target.host ? probe.finalHost : undefined, subdomain: isSubdomain(target.host) || undefined };
  }
  const captureMonths = history ? new Set(history.map((c) => c.timestamp.slice(0, 6))).size : -1;

  const first = await loadFirstCapture({ host: target.host, cachePath: store.firstPath });
  const firstCapture = first ? { timestamp: first.timestamp, month: timestampToMonth(first.timestamp) } : undefined;

  // Identity: who owns the domain and when the brand starts. Only decides anything when `from` is omitted.
  let identity: Identity | undefined;
  if (history && identityWanted) {
    try {
      const cached = JSON.parse(await readFile(store.identityPath, "utf8")) as Identity;
      if (!cached.lastSeen || !cached.ownerChangeEvidence) throw new Error("stale identity schema");
      if (!realBrandName(cached.brandName)) throw new Error("the cached identity has no usable name"); // asked again, not carried on
      identity = cached;
    } catch {
      try {
        identity = await identifyBrand({ host: target.host, url: target.url, captures: history });
        await writeFile(store.identityPath, JSON.stringify(identity, null, 2));
      } catch (err) {
        log.warn(`identity step skipped: ${(err as Error).message.split("\n")[0]}`);
      }
    }
  }
  // earlier homes: the addresses the brand lived at before its domain; the window may open at the earliest of them
  const homes = opts.homes === true ? await readHomes(store.root) : Array.isArray(opts.homes) && opts.homes.length ? (await findHomes({ url: target.url, out: outDir, candidates: opts.homes })).homes : [];
  const chosen = chooseStartMonth(identity, firstCapture?.month);
  const startMonth = homes.length && (!chosen.startMonth || homes[0].from < chosen.startMonth) ? homes[0].from : chosen.startMonth;
  // With a known brand start the default window runs from it, capped at fifteen years; without, ten years back.
  const range = resolveRange({ from, to: opts.to, firstCaptureMonth: startMonth, windowMonths: identity ? BRAND_WINDOW_MONTHS : DEFAULT_WINDOW_MONTHS, now: opts.now });
  const probe = await probeLive(target.url);
  const months = expandRange(range.from, range.to, step);

  const skipCaptures = opts.captures === false;
  const captures = skipCaptures ? [] : await loadCaptures({ host: target.host, fromMonth: months[0], toMonth: months.at(-1)!, cachePath: store.cdxPath, now: opts.now });
  const homeCaps = skipCaptures ? [] : await Promise.all(homes.map(async (h) => {
    const lo = h.from > months[0] ? h.from : months[0], last = months.at(-1)!, hi = shiftMonths(h.until, -1) < last ? shiftMonths(h.until, -1) : last;
    const caps = lo > hi ? [] : await loadCaptures({ host: h.host, fromMonth: lo, toMonth: hi, cachePath: join(store.root, "homes", h.host.replace(/[^a-z0-9.-]/g, "-"), "cdx.json"), now: opts.now });
    return { host: h.host, from: h.from, until: h.until, captures: caps }; }));
  const monthPlans = skipCaptures ? [] : homes.length ? planMonthsAcross(months, captures, homeCaps) : planMonths(months, captures);

  const forced = new Set(opts.force ?? []);
  const done = new Set<string>();
  for (const p of monthPlans) if (!forced.has(p.month) && (await store.isDone(p.month, opts.retryGaps ?? false))) done.add(p.month);

  const speed = await measurePerRenderMs(outDir);
  const counts = summarisePlan({ monthPlans, done, perRenderMs: speed.ms, concurrency: opts.concurrency ?? 1 });

  return {
    url: target.url, host: target.host, archived: true, live: probe.status, captureMonths, identity,
    redirectsTo: probe.finalHost && probe.finalHost !== target.host ? probe.finalHost : undefined,
    subdomain: isSubdomain(target.host) || undefined,
    truncatedFrom: range.truncatedFrom,
    from: range.from, to: range.to, step, defaulted: range.defaulted,
    firstCapture, monthPlans, ...counts, perRenderMs: speed.ms, estimateSource: speed.source,
    ...(homes.length ? { homes: homes.map((h) => ({ ...h, read: monthPlans.filter((p) => p.host === h.host).length })) } : {}),
    ...(skipCaptures ? { capturesSkipped: true as const } : {}),
  };
}

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 90) return `~${m} min`;
  return `~${(m / 60).toFixed(1)} h`;
}

export function formatPlan(p: IngestPlan): string[] {
  if (!p.archived) {
    const liveNote = p.live === "live" ? `the site is online${p.redirectsTo ? ` (it redirects to ${p.redirectsTo}; try that host)` : ""}, but the Wayback Machine has never captured it` : p.live === "unreachable" ? "the site did not answer either; check the address" : "the Wayback Machine has no capture of it";
    return [
      `${p.host}: not in the Wayback Machine. ${liveNote}.`,
      `  nothing to render. Options: --save-now asks the archive to capture it today so a timeline can start next month;`,
      `  a live snapshot of today's page is a later feature.`,
    ];
  }
  const lines: string[] = [];
  const id = p.identity;
  if (id) {
    const founded = id.foundedYear ? ` (founded ${id.foundedYear}${id.foundedSource === "unverified_model" ? ", unverified" : ""}${id.foundedConflict ? ", conflicts with the start" : ""})` : "";
    lines.push(`${p.host}: ${id.brandName}${founded} · first archived ${p.firstCapture?.month ?? "?"} · brand starts ${id.startMonth} (${id.confidence})`);
    lines.push(`  ${id.startReason}${id.previousOwner && id.previousOwnerUntil && id.previousOwnerUntil < id.startMonth ? ` · previous owner until ${id.previousOwnerUntil}` : ""}`);
    const choice = chooseStartMonth(id, p.firstCapture?.month);
    if (choice.skipped && p.defaulted.from && p.from === id.startMonth) lines.push(`  skipping ${choice.skipped.from}..${choice.skipped.to} as a previous owner (${id.confidence}); add --start first to include them`);
    if (choice.proposed) lines.push(`  identity proposes ${choice.proposed} (${id.confidence}); not applied, the run starts at the first capture; pass --start ${choice.proposed} to use it`);
    if (id.previousDomain) lines.push(`  earlier history may live at ${id.previousDomain}; run it separately for now`);
    if (monthsAgo(id.lastSeen) > STALE_MONTHS) lines.push(`  last captured ${id.lastSeen}: the site may be dead or moved`);
  } else {
    lines.push(`${p.host}: ${p.firstCapture ? `first seen ${p.firstCapture.month}` : "no captures in the archive"}`);
  }
  for (const h of p.homes ?? []) lines.push(`  also reading ${h.host}, an earlier home: ${h.from} to ${h.until === "9999-12" ? "now" : h.until} (${h.read} of the planned months; ${h.evidence})`);
  if (p.subdomain) lines.push(`  ${p.host} is a subdomain; it is treated as its own site`);
  if (p.redirectsTo) lines.push(`  the live site now redirects to ${p.redirectsTo}; run that host for the current brand`);
  if (p.captureMonths >= 0 && p.captureMonths < 4) lines.push(`  sparse archive: only ${p.captureMonths} captured months in total; consider --step yearly`);
  if (p.truncatedFrom) lines.push(`  history goes back to ${p.truncatedFrom}; add --from ${p.truncatedFrom} for the full run`);
  const fromNote = p.defaulted.from
    ? ((p.homes ?? []).some((h) => h.from === p.from) ? "from the earliest home" : id && id.startMonth === p.from ? "from brand start" : p.firstCapture && p.firstCapture.month === p.from ? "from first capture" : p.truncatedFrom ? (id ? "capped at fifteen years" : "capped at ten years") : "default ten-year window")
    : "from as given";
  lines.push(`range ${p.from} to ${p.to} (${fromNote}), ${p.step}: ${p.months} snapshots, ${p.withCapture} with captures, ${p.noCapture.length} never captured`);
  lines.push(`${p.alreadyDone} cached, ${p.toRender} to render`);
  lines.push(`estimate ${formatDuration(p.estimateMs)} at concurrency ${p.concurrency} (${p.estimateSource} ${Math.round(p.perRenderMs / 1000)}s per render)`);
  if (p.noCapture.length) lines.push(`never captured: ${p.noCapture.slice(0, 12).join(" ")}${p.noCapture.length > 12 ? ` +${p.noCapture.length - 12} more` : ""}`);
  return lines;
}
