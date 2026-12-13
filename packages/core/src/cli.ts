import { setDefaultResultOrder } from "node:dns";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { Command, Option } from "commander";

// web.archive.org resolves to IPv6 first here and those connections often time out (NAT64), which
// turned a one-second "not archived" answer into 24 s of retries. Prefer IPv4.
setDefaultResultOrder("ipv4first");
// That alone is not enough for fetch: it races every address with 250 ms per attempt, and the archive's IPv4 connect can take
// longer, so every Node request to the archive failed (logo, stylesheet recovery, the archive probe) while Chrome and curl got
// through (2026-12-10). Two seconds per attempt lets the IPv4 connect finish.
setDefaultAutoSelectFamilyAttemptTimeout(2000);
import { ingest } from "./ingest/run.js";
import { buildPlan, DEFAULT_STEP, formatPlan } from "./ingest/plan.js";
import { parseMonthList } from "./ingest/months.js";
import { saveNow } from "./ingest/identity.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { normaliseTarget } from "./util/slug.js";
import { findHomes } from "./ingest/homes.js";
import { findFounded, FOUNDED_MODEL } from "./ingest/founded.js";
import { LORE_MODEL, writeLore } from "./lore/run.js";
import { recheckBrand } from "./ingest/recheck.js";
import { extractBrand, printLedger, renormalise } from "./extract/run.js";
import type { ProviderName } from "./extract/schema.js";
import { detectBrand } from "./detect/run.js";
import { writeHistory } from "./history/run.js";
import { writeEvents } from "./events/run.js";
import { DEFAULT_MAX_SEARCHES, DEFAULT_MAX_USD, writeTimeline } from "./timeline/run.js";
import { formatPages, MAX_ASKED, suggestPages } from "./site/run.js";
import { MAX_PICKED, readPages } from "./site/read.js";
import { keepAwake } from "./util/pace.js";
import type { Step } from "./ingest/types.js";
import { detectExitCode, EXIT, extractExitCode, formatFailure, ingestExitCode, StageError } from "./ingest/exit.js";
import { log, logToStderr } from "./util/log.js";

const program = new Command()
  .name("brandlore")
  .description("Brand Lore: a time machine for brands. Open-source core pipeline.")
  .version("0.1.0");

/**
 * Wrap a command's action: an error leaves tagged with the stage and the brand (the first argument), and the
 * top-level handler prints both. Exit codes are in ingest/exit.ts: 0 done, 1 failed, 2 not archived, 3 partial.
 */
function stage<A extends unknown[]>(name: string, fn: (...args: A) => Promise<void>): (...args: A) => Promise<void> {
  return async (...args: A) => {
    try {
      await fn(...args);
    } catch (err) {
      throw new StageError(name, typeof args[0] === "string" ? args[0] : undefined, err);
    }
  };
}

interface RangeOpts { from?: string; to?: string; step: Step; out: string; concurrency: number; retryGaps: boolean; force?: string[]; identity: boolean; start?: string; recaptureSuspect?: boolean; homes?: boolean; also?: string[] }
const homesOpt = (o: RangeOpts): boolean | string[] | undefined => (o.also?.length ? o.also : o.homes ? true : undefined);

/** Options shared by `plan` and `ingest`, so a quote and the run it quotes mean the same thing. */
function withRangeOptions(cmd: Command): Command {
  return cmd
    .option("--from <date>", "start, YYYY or YYYY-MM (default: ten years before --to, or the archive's first capture if later)")
    .option("--to <date>", "end, YYYY or YYYY-MM (default: this month)")
    .addOption(new Option("--step <step>", "sampling resolution").choices(["monthly", "quarterly", "yearly"]).default(DEFAULT_STEP))
    .option("--out <dir>", "data directory", "data")
    .option("--concurrency <n>", "parallel renders; the archive throttles bursts, so 1 is the safe default", (v) => Number(v), 1)
    .option("--retry-gaps", "re-attempt months previously marked as gaps", false)
    .option("--force <months>", "re-render these months even if cached, e.g. 2024-07..2025-01,2021-07", parseMonthList)
    .option("--recapture-suspect", "re-render months that brandlore detect flagged as a suspect capture (broken_capture or a different_site that did not persist)", false)
    .option("--no-identity", "skip the identity step (who owns the domain, when the brand starts)")
    .option("--start <when>", "auto (identity decides, default), first (first capture), or YYYY-MM")
    .option("--homes", "also read the brand's verified earlier homes (brandlore homes writes them): months before its move come from there", false)
    .option("--also <hosts>", "check these addresses as earlier homes and read the verified ones, comma-separated (free)", (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean));
}

withRangeOptions(
  program
    .command("plan")
    .description("Quote a run before rendering: first capture, range, months to render, estimated time. No browser.")
    .argument("<url>", "site to plan, e.g. https://stripe.com")
    .option("--json", "print the plan as JSON (what a UI would consume)", false)
    .option("--save-now", "if the site is not archived, ask the Wayback Machine to capture it today", false)
    .option("--no-captures", "skip the window's daily capture lookup: quicker, but the months to render are not counted (for a UI that prices from the month index)"),
).action(stage("plan", async (url: string, o: RangeOpts & { json: boolean; saveNow: boolean; captures: boolean }) => {
  if (o.json) logToStderr();
  const plan = await buildPlan({ url, from: o.from, to: o.to, step: o.step, out: o.out, concurrency: o.concurrency, retryGaps: o.retryGaps, force: o.force, identity: o.identity, start: o.start, captures: o.captures, homes: homesOpt(o) });
  if (o.json) {
    const { monthPlans, ...rest } = plan;
    console.log(JSON.stringify({ ...rest, picked: monthPlans.map((p) => ({ month: p.month, timestamp: p.primary?.timestamp })) }, null, 2));
  } else {
    for (const line of formatPlan(plan)) console.log(line);
  }
  if (!plan.archived) {
    if (o.saveNow) {
      const r = await saveNow(plan.url);
      console.log(r.ok ? `save requested: archive answered ${r.status}${r.location ? `, capture at ${r.location}` : ""}. Run brandlore plan again in a few minutes.` : `save request failed with ${r.status}`);
    }
    process.exitCode = EXIT.notArchived;
  }
}));

program
  .command("founded")
  .description("When the brand began, from a quick web search (one or two searches, a few cents): the company's founding, the brand's start at this domain, a confidence and sources. Cached in <out>/<host>/founded.json. Paid.")
  .argument("<url>", "site, e.g. https://canva.com")
  .option("--out <dir>", "data directory", "data")
  .option("--json", "print the answer as JSON", false)
  .option("--force", "search again even if cached", false)
  .option("--model <id>", "model for the search", FOUNDED_MODEL)
  .option("--first <month>", "the archive's first capture, YYYY-MM, as a hint")
  .action(stage("founded", async (url: string, o: { out: string; json: boolean; force: boolean; model: string; first?: string }) => {
    const f = await findFounded({ url, out: o.out, force: o.force, model: o.model, firstCapture: o.first });
    if (o.json) { console.log(JSON.stringify(f, null, 2)); return; }
    console.log(`${f.host}: ${f.brandName} · founded ${f.companyFounded ?? "?"}${f.parentCompany ? ` (${f.parentCompany})` : ""} · brand starts ${f.brandStart ?? "?"} → window from ${f.startMonth ?? "?"} (${f.confidence})${f.earlierOwner ? " · the domain had an earlier owner" : ""}`);
    console.log(`  ${f.reason}`); for (const x of f.sources) console.log(`  ${x.title}: ${x.url}`);
    console.log(f.cached ? "  (cached)" : `  ${f.searches} searches, $${f.usd.toFixed(4)}, ${(f.ms / 1000).toFixed(1)}s, ${f.model}`);
  }));

program
  .command("homes")
  .description("Earlier homes: the addresses the brand's site lived at before this domain, checked against the archive and the live web (free, no model call). Candidates come from founded.json (run founded first) and --candidate. Writes <out>/<host>/homes.json; ingest reads them with --homes.")
  .argument("<url>", "site, e.g. https://stripe.press")
  .option("--out <dir>", "data directory", "data")
  .option("--candidate <host...>", "an address to check as well, host or host|YYYY-MM (when it moved)")
  .option("--json", "print the result as JSON", false)
  .action(stage("homes", async (url: string, o: { out: string; candidate?: string[]; json: boolean }) => {
    const t = normaliseTarget(url); let fromSearch: string[] = [];
    try { const f = JSON.parse(await readFile(join(o.out, t.slug, "founded.json"), "utf8")) as { earlierHomes?: { host: string; until: string | null }[] }; fromSearch = (f.earlierHomes ?? []).map((h) => `${h.host}|${h.until ?? ""}`); } catch { /* no search on file */ }
    const r = await findHomes({ url, out: o.out, candidates: [...fromSearch, ...(o.candidate ?? [])] });
    if (o.json) { console.log(JSON.stringify(r, null, 2)); return; }
    if (!r.homes.length && !r.rejected.length) console.log(`${r.host}: no earlier homes named${fromSearch.length ? "" : " (run founded first, or pass --candidate)"}`);
    for (const h of r.homes) console.log(`${r.host}: earlier home ${h.host}, ${h.from} to ${h.until === "9999-12" ? "now" : h.until} (${h.months} months kept; ${h.evidence})`);
    for (const x of r.rejected) console.log(`  not read: ${x.host}: ${x.reason}`);
  }));

program
  .command("pages")
  .description("More of the site: suggest the pages worth reading beside the homepage (pricing, products, about, a person's projects), from the homepage's own links and what the archive kept of each. Free: archive index only, no browser, no model. Writes <out>/<host>/site/pages.json.")
  .argument("<url>", "site, e.g. https://example.com")
  .option("--out <dir>", "data directory", "data")
  .option("--json", "print the suggestions as JSON", false)
  .option("--force", "ask again even if suggested within the last day", false)
  .option("--max <n>", "ask the archive about this many linked pages at most (one request each)", (v) => Number(v), MAX_ASKED)
  .option("--read <pages>", `read these pages, comma-separated keys or paths (e.g. pricing,/about), ${MAX_PICKED} at most: one rendered archive copy of each per era, into <out>/<host>/site/<key>/snapshots. Needs eras (run detect first). Free, at the archive's pace (about 25 s a reading)`, (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean))
  .addOption(new Option("--every <when>", "with --read: once per era, or for every homepage month on disk").choices(["era", "step"]).default("era"))
  .option("--retry-gaps", "with --read: try again the readings previously marked as gaps", false)
  .action(stage("pages", async (url: string, o: { out: string; json: boolean; force: boolean; max: number; read?: string[]; every: "era" | "step"; retryGaps: boolean }) => {
    if (o.read?.length) {
      keepAwake();
      const r = await readPages({ url, read: o.read, every: o.every, out: o.out, retryGaps: o.retryGaps });
      if (o.json) console.log(JSON.stringify(r, null, 2));
      process.exitCode = r.retryable ? EXIT.partial : r.ok ? EXIT.ok : EXIT.failed;
      return;
    }
    if (o.json) logToStderr();
    const f = await suggestPages({ url, out: o.out, force: o.force, max: o.max });
    if (o.json) console.log(JSON.stringify(f, null, 2)); else for (const line of formatPages(f)) console.log(line);
    process.exitCode = !f.archived ? EXIT.notArchived : f.partial ? EXIT.partial : EXIT.ok;
  }));

/** Months eras.json flags as suspect captures, in eras or demoted to minor; ingest re-renders them on another candidate day. */
async function suspectMonths(url: string, out: string): Promise<string[]> {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { normaliseTarget } = await import("./util/slug.js");
  try {
    const file = JSON.parse(await readFile(join(out, normaliseTarget(url).slug, "eras.json"), "utf8")) as { eras?: { start: string; suspectCapture?: boolean }[]; minor?: { month: string; suspectCapture?: boolean }[]; brokenMonths?: { month: string }[] };
    const months = [...new Set([
      ...(file.eras ?? []).filter((e) => e.suspectCapture).map((e) => e.start),
      ...(file.minor ?? []).filter((m) => m.suspectCapture).map((m) => m.month),
      ...(file.brokenMonths ?? []).map((b) => b.month),
    ])].sort();
    console.log(months.length ? `re-capturing suspect months: ${months.join(" ")}` : "no suspect captures in eras.json");
    return months;
  } catch { console.log("no eras.json yet; nothing to re-capture"); return []; }
}

/** Months captured before their first screen had arrived (ingest/settle.ts): re-rendered on the same capture, free. */
async function unsettledMonths(url: string, out: string): Promise<string[]> {
  const { readFile, readdir } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { normaliseTarget } = await import("./util/slug.js");
  const { unsettledReason } = await import("./ingest/settle.js");
  const { lostItsStyles } = await import("./ingest/checks.js");
  const { storedArchiveSheets } = await import("./detect/series.js");
  const dir = join(out, normaliseTarget(url).slug, "snapshots"), found: string[] = [];
  for (const m of (await readdir(dir).catch(() => [] as string[])).sort()) {
    const meta = JSON.parse(await readFile(join(dir, m, "meta.json"), "utf8").catch(() => "null")) as { status?: string; attempts?: { result: string; facts?: never }[] } | null;
    if (meta?.status !== "ok") continue;
    const facts = [...(meta.attempts ?? [])].reverse().find((a) => a.result === "ok")?.facts;
    const why = lostItsStyles(facts, await storedArchiveSheets(join(dir, m))) ? "stylesheets_missing" : unsettledReason(facts);
    if (why) { found.push(m); console.log(`  ${m} ${why}`); }
  }
  console.log(found.length ? `re-rendering ${found.length} month(s) shot before their first screen arrived` : "every month's first screen had arrived");
  return found;
}

withRangeOptions(
  program
    .command("ingest")
    .description("Stage 1: pull one rendered Wayback snapshot per month for a URL")
    .argument("<url>", "site to ingest, e.g. https://stripe.com"),
)
  .option("--recheck", "run today's text checks on every cached ok month's page.html and re-render the months that fail, on another candidate day", false)
  .option("--rerender-unsettled", "re-render (same capture) the months shot before their first screen had arrived: a hero video not yet playing, first-screen images not loaded, most stylesheets missing", false)
  .action(stage("ingest", async (url: string, o: RangeOpts & { recheck: boolean; rerenderUnsettled: boolean }) => {
    keepAwake();
    const rerender = o.rerenderUnsettled ? await unsettledMonths(url, o.out) : [];
    const recapture = o.recaptureSuspect ? await suspectMonths(url, o.out) : [];
    const rechecked = o.recheck ? await recheckBrand({ url, out: o.out }) : [];
    if (o.recheck) {
      console.log(rechecked.length ? `${rechecked.length} cached month(s) fail today's checks; re-capturing them:` : "every cached month passes today's checks");
      for (const f of rechecked) console.log(`  ${f.month} ${f.timestamp ?? "?"} ${f.reason}: ${f.detail}`);
    }
    const summary = await ingest({ url, from: o.from, to: o.to, step: o.step, out: o.out, concurrency: o.concurrency, retryGaps: o.retryGaps, force: o.force, recapture, rechecked, rerender, identity: o.identity, start: o.start, homes: homesOpt(o) });
    process.exitCode = ingestExitCode(summary);
  }));

withRangeOptions(
  program
    .command("extract")
    .description("Stage 2: one brand system per rendered month, measured on this machine, with a short Claude style pass")
    .argument("<url>", "site to extract, e.g. https://stripe.com"),
)
  .option("--months <list>", "explicit months, e.g. 2019-04,2024-06 or 2024-01..2024-06", parseMonthList)
  .option("--limit <n>", "at most this many new months this run", (v) => Number(v))
  .option("--dry-run", "print which months would run, reuse or skip; nothing is extracted", false)
  .option("--no-llm", "skip the Claude style pass")
  .option("--model <id>", "Claude model for the style pass")
  .option("--renormalise", "rebuild every look from its cached measurements, free", false)
  .option("--restyle", "with --renormalise: re-run the Claude style pass on the cached reading (about $0.015 a month)", false)
  .option("--no-reuse", "extract every month, even ones whose page did not change")
  .action(stage("extract", async (url: string, o: RangeOpts & { months?: string[]; limit?: number; dryRun: boolean; llm: boolean; model?: string; renormalise: boolean; restyle: boolean; reuse: boolean }) => {
    if (o.renormalise) { await renormalise({ url, out: o.out, provider: "brandlore", restyle: o.restyle, model: o.model }); return; }
    keepAwake();
    const summary = await extractBrand({ url, provider: "brandlore", from: o.from, to: o.to, step: o.step, out: o.out, months: o.months, force: o.force, concurrency: o.concurrency, limit: o.limit, dryRun: o.dryRun, llm: o.llm, model: o.model, reuse: o.reuse });
    process.exitCode = extractExitCode(summary);
  }));

program
  .command("detect")
  .description("Stage 3: eras from the extracted months, with change type, insights, voice and a vision check per boundary")
  .argument("<url>")
  .option("--out <dir>", "data directory", "data")
  .option("--provider <name>", "which extraction series to read", "brandlore")
  .option("--model <id>", "Claude model for the vision check")
  .option("--no-confirm", "skip the vision check")
  .option("--no-voice", "skip the voice read")
  .option("--no-insights", "skip the insight axes")
  .action(stage("detect", async (url: string, o: { out: string; provider: ProviderName; model?: string; confirm: boolean; voice: boolean; insights: boolean }) => {
    const file = await detectBrand({ url, out: o.out, provider: o.provider, model: o.model, confirm: o.confirm, voice: o.voice, insights: o.insights });
    process.exitCode = detectExitCode(file);
  }));

program
  .command("history")
  .description("Stage 4 A: assemble brand-history.json from the cache (eras, months, boundaries, markers, survival); no network, no model")
  .argument("<url>")
  .option("--out <dir>", "data directory", "data")
  .option("--provider <name>", "which detection to read", "brandlore")
  .action(stage("history", async (url: string, o: { out: string; provider: string }) => {
    const r = await writeHistory({ url, out: o.out, provider: o.provider });
    if (r.status === "missing") log.error(r.reason ?? "nothing to assemble");
    process.exitCode = r.exitCode;
  }));

program
  .command("events")
  .description("Stage 4 B1: candidate events near each era boundary from the cached homepages (new links, new link wording, headlines, stack runs); no network, no model")
  .argument("<url>")
  .option("--out <dir>", "data directory", "data")
  .option("--force", "rebuild even when the inputs hash is unchanged", false)
  .action(stage("events", async (url: string, o: { out: string; force: boolean }) => {
    const r = await writeEvents({ url, out: o.out, force: o.force });
    if (r.reason && r.exitCode !== 0) log.error(r.reason);
    process.exitCode = r.exitCode;
  }));

program
  .command("lore")
  .description("Stage 4: the brand's story from what Brand Lore knows (eras, changes, headlines, voice, company events): an overview, and per era a title, hook and story; every sentence fact-checked against its cited facts. One Claude call per brand (about 5-15 cents), cached in lore.json")
  .argument("<url>")
  .option("--out <dir>", "data directory", "data")
  .option("--force", "write again even when the facts are unchanged", false)
  .option("--model <id>", "Claude model", LORE_MODEL)
  .action(stage("lore", async (url: string, o: { out: string; force: boolean; model: string }) => {
    const r = await writeLore({ url, out: o.out, force: o.force, model: o.model });
    const l = r.lore, words = (ss: { text: string }[]) => ss.reduce((a, s) => a + s.text.split(" ").length, 0);
    log.info(`lore: ${l.brand}, ${l.eras.length} eras, overview ${words(l.overview)} words, stories ${l.eras.map((e) => words(e.story)).join("/")} words, ${l.boundaries.filter((b) => b.why).length}/${l.boundaries.length} whys, ${l.dropped.length} sentence(s) dropped${r.cached ? " (cached)" : `, $${l.usd.toFixed(4)} in ${l.calls} call(s)`} -> ${r.file}`);
    for (const d of l.dropped) log.info(`  dropped ${d.where}: ${d.problems.join("; ")}`);
  }));

program
  .command("timeline")
  .description("Stage 4 company timeline: funding, leadership, acquisitions, renames, launches and design press from four parallel web searches; every quote checked on a page we fetch ourselves; writes timeline/timeline.json")
  .argument("<url>")
  .option("--out <dir>", "data directory", "data")
  .option("--max-usd <usd>", "spend cap for this brand's searches", (v) => Number(v), DEFAULT_MAX_USD)
  .option("--max-searches <n>", "web searches at most, shared across the passes", (v) => Number(v), DEFAULT_MAX_SEARCHES)
  .action(stage("timeline", async (url: string, o: { out: string; maxUsd: number; maxSearches: number }) => {
    const r = await writeTimeline({ url, out: o.out, maxUsd: o.maxUsd, maxSearches: o.maxSearches });
    const t = r.timeline;
    log.info(`timeline: ${t.events.length} events, ${t.rejected.length} rejected, ${t.budget.searches} searches, $${t.budget.spentUsd.toFixed(3)} → ${r.file}`);
    for (const e of t.events) log.info(`  ${e.date.from}${e.date.precision !== "day" ? ` (${e.date.precision})` : ""}  ${e.class.padEnd(14)} ${e.claim}  [${e.sources.map((s) => s.publisher).join(", ")}${e.gradeCap === "C" ? "; date unconfirmed" : ""}${e.weak ? "; secondary source" : ""}]`);
    if (r.reason) log.error(r.reason);
    process.exitCode = r.exitCode;
  }));

program
  .command("ledger")
  .description("Runs, dollars and seconds per provider for a brand")
  .argument("<url>")
  .option("--out <dir>", "data directory", "data")
  .action(stage("ledger", async (url: string, o: { out: string }) => { await printLedger({ url, out: o.out }); }));

program.parseAsync(process.argv).catch((err) => {
  console.error(formatFailure(err, process.env.BRANDLORE_DEBUG === "1"));
  process.exit(EXIT.failed);
});
