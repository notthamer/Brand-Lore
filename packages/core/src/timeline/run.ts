/**
 * `brandlore timeline <url>`: the company timeline from web search (task 2 of docs/company-timeline-plan.md).
 * Runs the four passes in parallel, puts every candidate through the verify gate, merges, and writes
 * data/<host>/timeline/timeline.json with every rejection and the receipts. Spend goes to ledger.json as "timeline".
 * Exit 0 done, 1 failed (no pass produced an answer), 3 partial (a pass failed or a cap stopped one).
 */
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { BrandStore } from "../ingest/store.js";
import { EXIT } from "../ingest/exit.js";
import { mergeLedger, emptyLedger, recordSpend } from "../extract/ledger.js";
import { writeIfChanged } from "../history/run.js";
import { normaliseTarget } from "../util/slug.js";
import { log } from "../util/log.js";
import { defaultClient, type ClientFactory } from "../brandstart/judge.js";
import { pageFetcher } from "./fetch.js";
import { mergeVerified } from "./merge.js";
import { PASSES, searchShare, type Pass } from "./passes.js";
import { runPass, SEARCH_MODEL, type PassRun } from "./search.js";
import { TIMELINE_VERSION, TimelineFile, type PassReceiptT, type RejectedT, type TimelineFileT } from "./schema.js";
import { urlKey, verifyCandidate, type PageFetcher, type Verified } from "./verify.js";
import { brandNameOf } from "../history/name.js";

export const DEFAULT_MAX_USD = 1;
export const DEFAULT_MAX_SEARCHES = 10; // two per pass across five passes (8 before pass E, 2026-12-10)

export interface TimelineOpts { url: string; out?: string; maxUsd?: number; maxSearches?: number; client?: ClientFactory; fetcher?: PageFetcher; now?: Date; model?: string }
export interface TimelineResult { exitCode: number; file: string; timeline: TimelineFileT; reason?: string }

const readJson = async <T>(p: string): Promise<T | null> => { try { return JSON.parse(await readFile(p, "utf8")) as T; } catch { return null; } };

export async function writeTimeline(o: TimelineOpts): Promise<TimelineResult> {
  const target = normaliseTarget(o.url), store = new BrandStore(join(o.out ?? "data", target.slug)), dir = store.timelineDir;
  const maxUsd = o.maxUsd ?? DEFAULT_MAX_USD, maxSearches = o.maxSearches ?? DEFAULT_MAX_SEARCHES, now = o.now ?? new Date();
  const identity = await readJson<{ brandName?: string; startMonth?: string }>(store.identityPath);
  const founded = await readJson<{ brandName?: string }>(join(store.root, "founded.json"));
  const brand = brandNameOf(identity?.brandName, founded?.brandName, target.host);
  const sinceYear = identity?.startMonth ? +identity.startMonth.slice(0, 4) : undefined;
  const ctx = { brand, host: target.host, sinceYear, today: now.toISOString().slice(0, 7) };
  const suppress = new Set((await readJson<{ ids?: string[] }>(join(dir, "suppress.json")))?.ids ?? []);
  await mkdir(dir, { recursive: true });
  const fetch = o.fetcher ?? pageFetcher(join(dir, "pages"));
  const client = o.client ?? defaultClient, share = searchShare(maxSearches);
  // the passes run at once; the caps are checked before each starts (all start together, so each is bounded by its tool caps)
  let budgetLeft = maxUsd, searchesLeft = maxSearches; const plan: { pass: Pass; searches: number }[] = [];
  for (const pass of PASSES) { const s = Math.min(share, searchesLeft); if (s <= 0 || budgetLeft <= 0) { plan.push({ pass, searches: 0 }); continue; } plan.push({ pass, searches: s }); searchesLeft -= s; }
  log.info(`timeline ${target.host}: ${plan.filter((p) => p.searches).length} passes in parallel, ${maxSearches} searches and $${maxUsd.toFixed(2)} at most`);
  const runs = await Promise.all(plan.map(async ({ pass, searches }): Promise<{ pass: Pass; run?: PassRun; error?: string; skipped?: boolean }> => {
    if (!searches) return { pass, skipped: true };
    try { const run = await runPass({ pass, ctx, searches, dir: join(dir, "search"), client, model: o.model }); log.info(`  pass ${pass.id} (${pass.classes.join(", ")}): ${run.answer.candidates.length} candidates, ${run.searches} searches, $${run.usd.toFixed(3)}${run.cached ? " (cached)" : ""}`); return { pass, run }; }
    catch (err) { const msg = (err as Error).message; log.warn(`  pass ${pass.id} failed: ${msg}`); return { pass, error: msg }; }
  }));
  const verified: Verified[] = [], rejected: RejectedT[] = [], receipts: PassReceiptT[] = [];
  let spent = 0, searchesUsed = 0;
  for (const r of runs) {
    const base = { pass: r.pass.id, classes: r.pass.classes, model: o.model ?? SEARCH_MODEL };
    if (r.skipped) { receipts.push({ ...base, status: "skipped_budget", queries: [], searches: 0, fetches: 0, candidates: 0, usd: 0 }); continue; }
    if (!r.run) { receipts.push({ ...base, status: "failed", queries: [], searches: 0, fetches: 0, candidates: 0, usd: 0, error: r.error }); continue; }
    const run = r.run; if (!run.cached) { spent += run.usd; searchesUsed += run.searches; }
    receipts.push({ ...base, status: run.cached ? "cached" : "done", queries: run.queries, searches: run.searches, fetches: run.fetches, candidates: run.answer.candidates.length, usd: run.usd, cacheFile: run.file.split("/").slice(-2).join("/") });
    const seen = new Set(run.seen.map(urlKey)), dup = new Set<string>();
    for (const c of run.answer.candidates) {
      const k = `${c.class}|${urlKey(c.url)}|${c.date}`; if (dup.has(k)) { rejected.push({ pass: r.pass.id, rule: "duplicate", detail: "same class, URL and date earlier in this pass", candidate: c }); continue; } dup.add(k);
      const v = await verifyCandidate(c, { pass: r.pass.id, seen, fetch, brandHost: target.host });
      if ("rule" in v) rejected.push(v); else verified.push(v);
    }
  }
  const events = mergeVerified(verified, suppress);
  const answered = receipts.filter((p) => p.status === "done" || p.status === "cached").length;
  const timeline: TimelineFileT = TimelineFile.parse({
    schemaVersion: TIMELINE_VERSION, host: target.host, brand, generatedAt: now.toISOString(),
    entity: { resolved: false, profile: "unlisted", note: "Resolved by domain and brand name only; the Wikidata adapter (task 5) is not built yet." },
    budget: { maxUsd, maxSearches, spentUsd: +spent.toFixed(4), searches: searchesUsed, stoppedBy: receipts.some((p) => p.status === "skipped_budget") ? (searchesLeft <= 0 ? "searches" : "usd") : "none" },
    sources: [
      { name: "search", status: events.length ? "found" : answered ? "silent" : "not_run", n: events.length, ...(events.length ? {} : { reason: answered ? "no candidate passed the verify gate" : "no pass produced an answer" }) },
      { name: "wikidata", status: "not_run", n: 0, reason: "task 5" }, { name: "edgar", status: "not_run", n: 0, reason: "task 6" }, { name: "newsroom", status: "not_run", n: 0, reason: "waits for B3" },
    ],
    passes: receipts, events, rejected,
  });
  const file = join(dir, "timeline.json");
  await writeIfChanged(file, timeline);
  if (spent > 0) { const l = emptyLedger(); recordSpend(l, "timeline", { usd: +spent.toFixed(4) }); await mergeLedger(store.ledgerPath, l); }
  const failed = receipts.some((p) => p.status === "failed" || p.status === "skipped_budget");
  return { exitCode: answered === 0 ? EXIT.failed : failed ? EXIT.partial : EXIT.ok, file, timeline, ...(answered === 0 ? { reason: "no search pass produced an answer" } : {}) };
}
