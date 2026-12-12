/**
 * `brandlore events <url>` (Stage 4 B1): candidate company events near each era boundary, from the homepages already
 * in the cache. Reads brand-history.json (months, boundaries, faces, headline availability), brand-history/copy.json
 * (headline keys) and, for every readable month of the series, meta.json, page.html and the page's own stylesheets.
 * Writes events/pages/<month>.json, facts.json, lanes.json and candidates.json. No network, no model, no lock.
 * Skips its work when the inputs hash (every input file's digest plus EVENTS_VERSION) is unchanged and every output
 * is still in place. A readable month whose page.html or meta.json is missing stops the run (exit 1): a page that was
 * never read is never treated as a page without links.
 */
import { createHash } from "node:crypto";
import { access, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { BrandStore } from "../ingest/store.js";
import type { SnapshotMeta } from "../ingest/types.js";
import { eventsExitCode, withContext } from "../ingest/exit.js";
import { elements, parseDocument } from "../extract/dom.js";
import { Reader, writeIfChanged } from "../history/run.js";
import { BrandHistoryV0, CopyFile, HISTORY_VERSION, type BrandHistory, type MonthRecordT } from "../history/schema.js";
import { isArchiveStylesheet } from "../extract/pagecss.js";
import { normaliseTarget, registrableDomain } from "../util/slug.js";
import { log } from "../util/log.js";
import { candidatesInWindow, type MonthFacts } from "./candidates.js";
import { pageFacts, stackLanes, type MonthPage } from "./facts.js";
import { langOf, mergeLinks, pageLinks, resolveHref } from "./links.js";
import { CandidatesFile, EVENTS_VERSION, FactsFile, LanesFile, PageFile, type BoundaryEventsT, type CandidatesFileT, type LaneT } from "./schema.js";
import { stackItems, type StackSheet } from "./stack.js";
import { describeWindow, readableIn, windowExtras, windowFor } from "./window.js";

export type EventsStatus = "written" | "unchanged" | "missing" | "invalid" | "stale";

export interface EventsResult {
  status: EventsStatus;
  exitCode: number;
  reason?: string;
  dir?: string;
  candidates?: CandidatesFileT;
  lanes?: LaneT[];
}

interface StyleEntry { file?: string; url?: string; status?: number }

const sheetsOf = (index: StyleEntry[] | null) =>
  (index ?? []).map((e, i) => ({ file: e.file ?? `${i}.css`, url: e.url, status: e.status })).filter((e) => !isArchiveStylesheet(e.url) && (e.status === undefined || e.status === 200) && /^[\w.-]+$/.test(e.file));

/** The readable months of the series: capture ok or suspect with a picked timestamp; the rest are skipped and counted. */
export function monthSet(history: Pick<BrandHistory, "months">): { months: (MonthRecordT & { ts: string })[]; skippedNoTs: string[] } {
  const readable = history.months.filter((m) => m.capture === "ok" || m.capture === "suspect").sort((a, b) => a.month.localeCompare(b.month));
  return { months: readable.filter((m): m is MonthRecordT & { ts: string } => Boolean(m.ts)), skippedNoTs: readable.filter((m) => !m.ts).map((m) => m.month) };
}

const fail = (status: EventsStatus, reason: string): EventsResult => ({ status, exitCode: eventsExitCode({ status }), reason });

/** The inputs hash: the Reader's digest of every input file, with EVENTS_VERSION in front so a new version never reads as unchanged. */
export function eventsInputsHash(readerHash: string, version: string = EVENTS_VERSION): string {
  return createHash("sha1").update(`${version}\n${readerHash}`).digest("hex");
}

export async function writeEvents(opts: { url: string; out?: string; force?: boolean; now?: Date }): Promise<EventsResult> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const r = new Reader(store.root);

  const historyText = await r.text(store.brandHistoryPath);
  if (historyText === null) return fail("missing", `no brand-history.json for ${target.host}; run brandlore history first`);
  let parsedHistory: ReturnType<typeof BrandHistoryV0.safeParse>;
  try { parsedHistory = BrandHistoryV0.safeParse(JSON.parse(historyText)); } catch { return fail("invalid", `${target.host}: brand-history.json is not JSON`); }
  if (!parsedHistory.success) {
    const i = parsedHistory.error.issues[0];
    return fail("invalid", `${target.host}: brand-history.json is not ${HISTORY_VERSION} or fails its schema (${i.path.join(".")}: ${i.message})`);
  }
  const history = parsedHistory.data;
  const copyText = await r.text(join(store.root, "brand-history", "copy.json"));
  if (copyText === null) return fail("missing", `no brand-history/copy.json for ${target.host}; run brandlore history first`);
  let parsedCopy: ReturnType<typeof CopyFile.safeParse>;
  try { parsedCopy = CopyFile.safeParse(JSON.parse(copyText)); } catch { return fail("invalid", `${target.host}: brand-history/copy.json is not JSON`); }
  if (!parsedCopy.success) return fail("invalid", `${target.host}: brand-history/copy.json fails its schema`);
  // Staleness only: eras.json is not an input of the events themselves, so it stays out of the hash.
  let erasDetectedAt: string | undefined;
  try { erasDetectedAt = (JSON.parse(await readFile(store.erasPath(), "utf8")) as { detectedAt?: string }).detectedAt; } catch { return fail("missing", `no eras.json for ${target.host} to check brand-history.json against`); }
  if (erasDetectedAt !== history.detectedAt) return fail("stale", `${target.host}: brand-history.json was built from detection at ${history.detectedAt}, eras.json is from ${erasDetectedAt}; run brandlore history first`);

  const { months, skippedNoTs } = monthSet(history);
  const dirOf = (m: string) => store.monthDir(m);
  const rel = (m: string, f: string) => `snapshots/${m}/${f}`;

  // Pass 1: digest every input file, so an unchanged cache is skipped before any page is parsed.
  const styleIndex = new Map<string, ReturnType<typeof sheetsOf>>();
  const missingFiles: string[] = [];
  for (const m of months) {
    for (const f of ["meta.json", "page.html"]) if ((await r.bytes(join(dirOf(m.month), f))) === null) missingFiles.push(rel(m.month, f));
    const sheets = sheetsOf(await r.json<StyleEntry[]>(join(dirOf(m.month), "styles", "index.json")));
    styleIndex.set(m.month, sheets);
    for (const s of sheets) await r.bytes(join(dirOf(m.month), "styles", s.file));
  }
  if (missingFiles.length) {
    const shown = missingFiles.slice(0, 5).join(", ") + (missingFiles.length > 5 ? ` and ${missingFiles.length - 5} more` : "");
    return fail("stale", `${target.host}: brand-history.json lists readable months whose snapshot files are missing (${shown}); rerun brandlore ingest and brandlore history`);
  }
  const inputsHash = eventsInputsHash(r.hash());
  const dir = store.eventsDir;
  const paths = { candidates: join(dir, "candidates.json"), facts: join(dir, "facts.json"), lanes: join(dir, "lanes.json") };
  if (!opts.force) {
    try {
      const old = CandidatesFile.safeParse(JSON.parse(await readFile(paths.candidates, "utf8")));
      const oldFacts = FactsFile.safeParse(JSON.parse(await readFile(paths.facts, "utf8")));
      const oldLanes = LanesFile.safeParse(JSON.parse(await readFile(paths.lanes, "utf8")));
      // Every output must still be there and from the same inputs: a deleted page file is written again.
      await Promise.all(months.map((m) => access(join(dir, "pages", `${m.month}.json`))));
      if (old.success && oldFacts.success && oldLanes.success && [old.data, oldFacts.data, oldLanes.data].every((f) => f.inputsHash === inputsHash)) {
        log.info(`${target.host}: events unchanged (inputs hash ${inputsHash.slice(0, 10)})`);
        return { status: "unchanged", exitCode: eventsExitCode({ status: "unchanged" }), dir, candidates: old.data };
      }
    } catch { /* no previous run, or an output is missing */ }
  }

  // Pass 2: read each month, parse it once, keep only what the facts need.
  const brand = registrableDomain(target.host);
  const copyBy = new Map(parsedCopy.data.months.map((c) => [c.month, c]));
  const generatedAt = (opts.now ?? new Date()).toISOString();
  await mkdir(join(dir, "pages"), { recursive: true });
  const pages: MonthPage[] = [];
  for (const m of months) {
    const d = dirOf(m.month);
    // Both files were found in pass 1; a read or parse failure here is an error, never an empty month.
    let meta: SnapshotMeta, html: string;
    try {
      meta = JSON.parse(await readFile(join(d, "meta.json"), "utf8")) as SnapshotMeta;
      html = await readFile(join(d, "page.html"), "utf8");
    } catch (e) { throw withContext(`${target.host} ${m.month}`, e); }
    const archiveUrl = meta.picked?.archiveUrl ?? null;
    const base = (archiveUrl && resolveHref(archiveUrl, target.url)?.url.href) || target.url;
    const sheets: StackSheet[] = [];
    for (const s of styleIndex.get(m.month) ?? []) {
      try { sheets.push({ file: rel(m.month, `styles/${s.file}`), url: s.url, text: await readFile(join(d, "styles", s.file), "utf8") }); } catch { /* listed but not stored */ }
    }
    const doc = parseDocument(html, { locations: false });
    const links = mergeLinks(pageLinks(doc, brand, base));
    const stack = stackItems({ html, doc, sheets, brand, base, pageFile: rel(m.month, "page.html") });
    const c = copyBy.get(m.month);
    // copy.json keeps the headline text, not its element, so its language is the page's <html lang>.
    const root = elements(doc).next().value;
    const headline = c && c.headlineKey ? { claim: c.headline, key: c.headlineKey, lang: root?.tagName === "html" ? langOf(root) : null } : null;
    const page: MonthPage = {
      month: m.month, ts: m.ts, suspect: m.capture === "suspect", cssFlagged: Boolean(m.coherence?.incoherent || m.damage?.damaged),
      archiveUrl, file: rel(m.month, "page.html"), links, headline, stack,
    };
    pages.push(page);
    await writeIfChanged(join(dir, "pages", `${m.month}.json`), PageFile.parse({ schemaVersion: EVENTS_VERSION, month: m.month, ts: m.ts, archiveUrl, suspect: page.suspect, headlineKey: headline?.key ?? null, links, stack }));
  }

  // A month that left the set (now a gap, or re-dated) keeps no page file.
  const keep = new Set(months.map((m) => `${m.month}.json`));
  for (const f of await readdir(join(dir, "pages")).catch(() => [] as string[])) if (/^\d{4}-\d{2}\.json$/.test(f) && !keep.has(f)) await rm(join(dir, "pages", f), { force: true });

  const linkFacts = pageFacts(pages);
  const stack = stackLanes(pages);
  const monthFacts: MonthFacts = { facts: [...linkFacts.facts, ...stack.facts], returns: linkFacts.returns, warmup: linkFacts.warmup, warmupRuns: stack.warmupRuns };

  const boundaries: BoundaryEventsT[] = history.boundaries.map((b) => {
    const boundaryRef = { prevMonth: b.prevMonth, firstMonth: b.firstMonth, tsPrev: b.tsPrev, tsFirst: b.tsFirst, detectedAt: history.detectedAt };
    const w = b.tsPrev && b.tsFirst ? windowFor(b.prevMonth, b.firstMonth, history.months) : null;
    if (!w) return { id: b.id, boundaryRef, status: "no_window" as const, window: null, readable: null, extras: null, result: null };
    const extras = windowExtras(history, w);
    return {
      id: b.id, boundaryRef, status: "ok" as const, window: describeWindow(w),
      readable: { core: readableIn(w.core, history.months), search: readableIn(w.search, history.months) },
      extras, result: candidatesInWindow(w, monthFacts, stack.lanes, extras),
    };
  });

  const reading = history.brand.reading;
  const prev = reading?.previousDomain ?? null;
  const candidates: CandidatesFileT = CandidatesFile.parse({
    schemaVersion: EVENTS_VERSION, host: target.host, generatedAt, inputsHash,
    brandHistory: { detectedAt: history.detectedAt, inputsHash: history.inputsHash },
    monthSet: { months: months.length, first: months[0]?.month ?? null, last: months[months.length - 1]?.month ?? null, suspect: months.filter((m) => m.capture === "suspect").map((m) => m.month), skippedNoTs },
    identityRename: prev && reading ? { kind: "identity_rename", host: prev.host, handoffTs: prev.handoffTs, undated: true, model: reading.model, decidedAt: reading.decidedAt } : null,
    boundaries,
  });
  const facts = FactsFile.parse({ schemaVersion: EVENTS_VERSION, host: target.host, generatedAt, inputsHash, facts: monthFacts.facts });
  const lanes = LanesFile.parse({ schemaVersion: EVENTS_VERSION, host: target.host, generatedAt, inputsHash, months: pages.map((p) => ({ month: p.month, ts: p.ts, suspect: p.suspect, cssFlagged: p.cssFlagged })), lanes: stack.lanes });
  await writeIfChanged(paths.facts, facts);
  await writeIfChanged(paths.lanes, lanes);
  await writeIfChanged(paths.candidates, candidates);

  for (const b of boundaries) {
    if (!b.result) { log.info(`  ${b.id}: no window`); continue; }
    const k = b.result.counts.byKind;
    log.info(`  ${b.id}: headline ${k.homepage_headline}, link ${k.homepage_link}, link_text ${k.homepage_link_text}, stack ${k.stack}; ${b.result.rejected.length} rejected; readable C ${b.readable!.core.k}/${b.readable!.core.n}`);
  }
  log.info(`${target.host}: wrote events (${months.length} months, ${monthFacts.facts.length} facts, ${stack.lanes.length} lanes, ${boundaries.length} boundaries)${skippedNoTs.length ? `; ${skippedNoTs.length} readable month(s) without a timestamp skipped` : ""}`);
  return { status: "written", exitCode: eventsExitCode({ status: "written" }), dir, candidates, lanes: stack.lanes };
}
