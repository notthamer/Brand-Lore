/**
 * More of the site, step 2: read the picked pages. For each page and each era, one archived copy of the page from
 * inside that era (the month nearest the era's plate month), rendered and stored exactly as a homepage month is, under
 * <out>/<host>/site/<key>/snapshots/<YYYY-MM>/. `every: "step"` reads the page for every homepage month on disk instead.
 *
 * Nothing here is seen by extract, detect or history: they read <host>/snapshots only. A page reading never decides an
 * era. The same pacing, lock, pre-check, render checks and gap rules as ingest apply, so a stopped run resumes with the
 * same command and a busy archive leaves retryable gaps, never wrong pictures.
 */
import { chromium } from "playwright";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Capture, MonthPlan, SnapshotMeta } from "../ingest/types.js";
import { loadCaptures } from "../ingest/cdx.js";
import { currentMonth, groupByMonth, pickForMonth, shiftMonths } from "../ingest/months.js";
import { parseArchiveUrl } from "../ingest/checks.js";
import { precheckCapture } from "../ingest/precheck.js";
import { renderSnapshot } from "../ingest/render.js";
import { attemptCapture, ingestMonth, runMonth } from "../ingest/run.js";
import { BrandStore, retryableGap } from "../ingest/store.js";
import { normaliseTarget } from "../util/slug.js";
import { log } from "../util/log.js";
import { acquireLock, Breaker, pace } from "../util/pace.js";
import { labelFromPath, leftOut, pageKey, pageKind, pagePath, type PageKind } from "./discover.js";
import { suggestPages } from "./run.js";
import { writeFacts } from "./facts.js";

export const SITE_READINGS_VERSION = "site-readings.v0";
/** Pages read in one run at most: each is a render per era, at the archive's pace. */
export const MAX_PICKED = 6;

export type Every = "era" | "step";

/** One era as a window to look for a page in: from its first month to the month before the next era begins. */
export interface EraSpan { era: number; start: string; end: string; target: string }

const idx = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const isPage = (c: Capture) => c.status === undefined || c.status === 200;

/**
 * The eras as windows. An era's window runs to the month before the next era starts (the last one to `lastMonth`), so
 * a page captured between two sampled homepage months still belongs to an era. The target is the era's plate month
 * when the history names one, else the middle of the era's months: where the era looks most like itself.
 */
export function eraSpans(eras: readonly { start: string; end: string; months?: readonly string[] }[], plates: ReadonlyMap<string, string>, lastMonth: string): EraSpan[] {
  const sorted = [...eras].sort((a, b) => a.start.localeCompare(b.start));
  return sorted.map((e, i) => {
    const next = sorted[i + 1];
    const end = next ? shiftMonths(next.start, -1) : (lastMonth > e.end ? lastMonth : e.end);
    const months = e.months?.length ? e.months : [e.start];
    const plate = plates.get(e.start);
    const target = plate && plate >= e.start && plate <= end ? plate : months[Math.floor((months.length - 1) / 2)];
    return { era: i + 1, start: e.start, end: end < e.start ? e.start : end, target };
  });
}

/**
 * The month to read a page in for one era: inside the era's window, a month the archive kept the page itself (a
 * redirect-only month only when no page month exists), nearest the target; the earlier of two equally near. Null when
 * the archive holds nothing of the page inside the window.
 */
export function pickEraMonth(captures: readonly Capture[], span: EraSpan): string | null {
  const months = new Map<string, boolean>();
  for (const c of captures) {
    const m = `${c.timestamp.slice(0, 4)}-${c.timestamp.slice(4, 6)}`;
    if (m < span.start || m > span.end) continue;
    months.set(m, months.get(m) || isPage(c));
  }
  const pool = [...months].some(([, page]) => page) ? [...months].filter(([, page]) => page) : [...months];
  let best: string | null = null;
  for (const [m] of pool.sort(([a], [b]) => a.localeCompare(b))) {
    if (best === null || Math.abs(idx(m) - idx(span.target)) < Math.abs(idx(best) - idx(span.target))) best = m;
  }
  return best;
}

/**
 * True when an address (an archive playback URL or a plain one) is the site's homepage: the page was taken down and
 * its address sent home. Such a reading would show the homepage under the page's name, so it is a gap.
 */
export function landsHome(url: string | undefined | null): boolean {
  if (!url) return false;
  const original = parseArchiveUrl(url)?.original ?? url;
  try { return pagePath(new URL(/^https?:\/\//i.test(original) ? original : `https://${original}`).pathname) === ""; } catch { return false; }
}

const SENT_HOME = "redirects to the homepage";

/**
 * A reading that is really the homepage: every candidate was refused because its redirect resolves home, or the one
 * that rendered landed there in the browser. Read from the stored meta, so a cached reading gives the same answer.
 */
export function sentHome(meta: Pick<SnapshotMeta, "status" | "attempts">): boolean {
  if (meta.status === "ok") return landsHome(meta.attempts.find((a) => a.result === "ok")?.facts?.finalUrl);
  return meta.attempts.length > 0 && meta.attempts.every((a) => a.result === "skipped" && a.detail === SENT_HOME);
}

export interface Picked { key: string; path: string; readPath: string; label: string; kind: PageKind }

/**
 * The pages to read, from what the person typed: a key or a path from the suggestions, or any other path on the site
 * (read as written). Sign-in, legal and non-page addresses and the homepage are refused by name; a repeat is read once.
 */
export function resolvePicks(asked: readonly string[], suggested: readonly Picked[]): { picks: Picked[]; refused: { asked: string; why: string }[] } {
  const picks: Picked[] = [], refused: { asked: string; why: string }[] = [], seen = new Set<string>();
  for (const raw of asked.map((a) => a.trim()).filter(Boolean)) {
    const asPath = raw.startsWith("/") ? pagePath(raw) : null;
    const hit = suggested.find((s) => s.key === raw || (asPath !== null && s.path === asPath));
    let pick: Picked | null = hit ? { key: hit.key, path: hit.path, readPath: hit.readPath, label: hit.label, kind: hit.kind } : null;
    if (!pick) {
      if (asPath === null) { refused.push({ asked: raw, why: "not one of the suggested pages; give a path such as /pricing" }); continue; }
      if (!asPath) { refused.push({ asked: raw, why: "that is the homepage" }); continue; }
      const why = leftOut(asPath);
      if (why) { refused.push({ asked: raw, why: why === "sign_in" ? "a sign-in page" : why === "legal" ? "a legal page" : "not a page" }); continue; }
      pick = { key: pageKey(asPath), path: asPath, readPath: raw.split(/[?#]/)[0], label: labelFromPath(asPath), kind: pageKind(asPath) };
    }
    if (seen.has(pick.key)) continue;
    seen.add(pick.key);
    picks.push(pick);
  }
  return { picks, refused };
}

export interface Reading {
  key: string;
  /** The era this reading stands for (1-based, by start); absent when reading every homepage month. */
  era?: number;
  start?: string;
  /** The month read, or null when the archive holds nothing of the page inside the era. */
  month: string | null;
  /** ok: read. gap: a copy exists but did not render as a page. none: no copy in the era, or its address leads to the homepage (reason redirects_home). */
  status: "ok" | "gap" | "none";
  reason?: string;
  timestamp?: string;
  /** True when a rerun can still fill it (a busy archive, a month not yet settled). */
  retryable?: boolean;
}

export interface ReadingsFile {
  schemaVersion: typeof SITE_READINGS_VERSION;
  host: string;
  at: string;
  every: Every;
  pages: Picked[];
  eras: EraSpan[];
  readings: Reading[];
  refused: { asked: string; why: string }[];
  ok: number;
  gaps: number;
  none: number;
  retryable: number;
  durationMs: number;
}

const readJson = async <T>(path: string): Promise<T | null> => { try { return JSON.parse(await readFile(path, "utf8")) as T; } catch { return null; } };

async function okMonths(store: BrandStore): Promise<string[]> {
  const out: string[] = [];
  for (const m of (await readdir(join(store.root, "snapshots")).catch(() => [] as string[])).filter((x) => /^\d{4}-\d{2}$/.test(x)).sort()) {
    if ((await readJson<SnapshotMeta>(store.metaPath(m)))?.status === "ok") out.push(m);
  }
  return out;
}

export interface ReadOptions { url: string; read: string[]; every?: Every; out?: string; retryGaps?: boolean; now?: Date }

/** Read the picked pages and write site/picked.json and site/readings.json. Throws when there are no eras yet (run detect first). */
export async function readPages(opts: ReadOptions): Promise<ReadingsFile> {
  const started = Date.now();
  const every: Every = opts.every ?? "era";
  const out = opts.out ?? "data";
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(out, target.slug));
  const siteDir = join(store.root, "site");

  const erasFile = await readJson<{ eras?: { start: string; end: string; months?: string[] }[] }>(store.erasPath());
  if (!erasFile?.eras?.length) throw new Error(`no eras for ${target.host} yet; the pages are read once per era, so run brandlore detect first`);
  const history = await readJson<{ eras?: { start: string; plateMonth?: string | null }[] }>(store.brandHistoryPath);
  const plates = new Map((history?.eras ?? []).filter((e) => e.plateMonth).map((e) => [e.start, e.plateMonth as string] as const));
  const homeMonths = await okMonths(store);
  const now = opts.now ?? new Date();
  const spans = eraSpans(erasFile.eras, plates, currentMonth(now));

  const offer = await suggestPages({ url: opts.url, out, now });
  const { picks: all, refused } = resolvePicks(opts.read, offer.suggested);
  for (const r of refused) log.warn(`${r.asked}: not read (${r.why})`);
  if (all.length > MAX_PICKED) log.warn(`${all.length} pages asked for; reading the first ${MAX_PICKED}`);
  const picks = all.slice(0, MAX_PICKED);
  if (!picks.length) throw new Error(`no page to read for ${target.host}: ${refused.map((r) => `${r.asked} (${r.why})`).join("; ") || "none was named"}`);

  await mkdir(siteDir, { recursive: true });
  await writeFile(join(siteDir, "picked.json"), JSON.stringify({ host: target.host, at: now.toISOString(), every, pages: picks }, null, 2));

  const slots = every === "era" ? spans.length : homeMonths.length;
  const total = picks.length * slots;
  log.info(`brandlore pages ${target.url}: ${picks.length} page(s) × ${slots} ${every === "era" ? "era(s)" : "homepage month(s)"} = ${total} reading(s) at most -> ${siteDir}`);

  const release = acquireLock(out, `pages ${target.host}`);
  const browser = await chromium.launch();
  const breaker = new Breaker();
  const readings: Reading[] = [];
  let n = 0;
  const from = every === "era" ? spans[0].start : homeMonths[0] ?? spans[0].start;
  const to = currentMonth(now);
  try {
    for (const p of picks) {
      const pageStore = new BrandStore(join(siteDir, p.key));
      let captures: Capture[];
      try {
        captures = await loadCaptures({ host: `${target.host}${p.readPath}`, fromMonth: from, toMonth: to, cachePath: pageStore.cdxPath, now });
      } catch (e) {
        const why = (e as Error).message.split("\n")[0];
        log.warn(`${p.key}: the archive did not answer for its captures (${why}); a rerun tries again`);
        for (let i = 0; i < slots; i++) { n++; readings.push({ key: p.key, ...(every === "era" ? { era: spans[i].era, start: spans[i].start } : {}), month: every === "era" ? null : homeMonths[i], status: "gap", reason: "archive_error", retryable: true }); }
        continue;
      }
      const byMonth = groupByMonth(captures);
      const wanted: { month: string | null; span?: EraSpan }[] = every === "era" ? spans.map((s) => ({ month: pickEraMonth(captures, s), span: s })) : homeMonths.map((m) => ({ month: m }));
      for (const w of wanted) {
        n++;
        const tag = w.span ? { era: w.span.era, start: w.span.start } : {};
        const inMonth = w.month ? byMonth.get(w.month) ?? [] : [];
        if (!w.month || !inMonth.length) {
          readings.push({ key: p.key, ...tag, month: w.month, status: "none" });
          log.info(`${String(n).padStart(3)}/${total} ${p.key} ${w.month ?? (w.span ? `era ${w.span.era}` : "")} none`);
          continue;
        }
        const plan: MonthPlan = { month: w.month, ...pickForMonth(inMonth, w.month) };
        const { meta, cached } = await ingestMonth(plan, pageStore, {
          redo: {}, retryGaps: opts.retryGaps ?? false,
          process: (redo, existing) => runMonth(plan, {
            // A redirect row that resolves to the homepage is refused before any render (recorded as a pre-check skip with this detail).
            precheck: async (c) => {
              const pre = await precheckCapture(c);
              return pre.ok && pre.resolved && landsHome(pre.resolved.original) ? { ok: false as const, reason: SENT_HOME, ms: pre.ms } : pre;
            },
            render: async (capture) => { await pace("render"); return attemptCapture((url) => renderSnapshot(browser, url), pageStore, target.host, plan.month, capture); },
          }, breaker, redo, existing),
        });
        if (sentHome(meta)) {
          readings.push({ key: p.key, ...tag, month: w.month, status: "none", reason: "redirects_home" });
          log.info(`${String(n).padStart(3)}/${total} ${p.key} ${w.month} none (its address leads to the homepage)${cached ? " (cached)" : ""}`);
          continue;
        }
        const retryable = Boolean(retryableGap(meta));
        readings.push({ key: p.key, ...tag, month: w.month, status: meta.status === "ok" ? "ok" : "gap", ...(meta.status === "ok" ? { timestamp: meta.picked?.timestamp } : { reason: meta.reason, ...(retryable ? { retryable } : {}) }) });
        log.info(`${String(n).padStart(3)}/${total} ${p.key} ${w.month} ${meta.status === "ok" ? "ok  " : `gap ${meta.reason}`}${cached ? " (cached)" : ""}`);
      }
    }
  } finally {
    await browser.close().catch(() => {});
    release();
    const file: ReadingsFile = {
      schemaVersion: SITE_READINGS_VERSION, host: target.host, at: now.toISOString(), every, pages: picks, eras: spans, readings, refused,
      ok: readings.filter((r) => r.status === "ok").length, gaps: readings.filter((r) => r.status === "gap").length, none: readings.filter((r) => r.status === "none").length,
      retryable: readings.filter((r) => r.retryable).length, durationMs: Date.now() - started,
    };
    await writeFile(join(siteDir, "readings.json"), JSON.stringify(file, null, 2));
    log.info(`done: ${file.ok} read, ${file.gaps} gap(s), ${file.none} with no copy in the archive, ${(file.durationMs / 1000).toFixed(0)}s`);
    if (file.retryable) log.warn(`${file.retryable} reading(s) failed because the archive was busy or the month has not settled; rerun the same command to retry them`);
    // what the readings say (titles, lead lines, prices, first and last seen): rules only, written even after a stopped run
    await writeFacts(siteDir, target.host, now).catch((e) => log.warn(`the facts of the readings could not be written (${(e as Error).message.split("\n")[0]})`));
  }
  return (await readJson<ReadingsFile>(join(siteDir, "readings.json")))!;
}
