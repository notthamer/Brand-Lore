/**
 * Score every brand-start method on the cited labels (eval/brand-start/labels.json) under the pre-registered rules
 * (DECISIONS 2026-11-01): a range label scores 0 inside it, else the months to its nearest end; first_capture is
 * right when the method returns the domain's first capture month (within one month); serves-itself is a second
 * score where the label has one; previous owner is scored where the label is not null. Each method is paired
 * with identity per domain. With 19 domains the numbers are directional, and the report says so.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { log } from "../util/log.js";
import { mcnemarExact, wilson } from "../util/stats.js";
import { monthOf, type CaptureSet } from "./captures.js";
import { METHODS, type BrandStartResult, type MethodId } from "./methods.js";
import { brandStartDir, runBrandStart, type DomainRun } from "./run.js";

export type Label = { from: string; to: string } | { kind: "first_capture" };
export interface LabelEntry { host: string; type: string; label: Label; servesItself?: string; previousOwner: boolean | null; confidence?: string; dev?: boolean }
export interface LabelsFile { version: number; domains: LabelEntry[] }

export const monthIdx = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;

/** Months between an answer and a label: 0 inside a range, else to its nearest end; first_capture against the domain's first capture month. */
export function startError(month: string, label: Label, firstCaptureMonth?: string): number | null {
  if ("kind" in label) return firstCaptureMonth ? Math.abs(monthIdx(month) - monthIdx(firstCaptureMonth)) : null;
  const m = monthIdx(month), a = monthIdx(label.from), b = monthIdx(label.to);
  return m < a ? a - m : m > b ? m - b : 0;
}

export interface DomainScore {
  host: string;
  method: MethodId;
  dev: boolean;
  label: string;
  answered: boolean;
  startMonth: string | null;
  error: number | null;
  hit1: boolean;
  hit3: boolean;
  serves?: { label: string; month: string | null; error: number | null; hit1: boolean; hit3: boolean };
  previousOwner: boolean | null;
  /** null when the label is null (not scored). A failed method counts as wrong. */
  previousOwnerCorrect: boolean | null;
  archiveRequests: number;
  rdapRequests: number;
  usd: number;
  seconds: number;
  partial?: boolean;
  failure?: string;
}

const labelText = (l: Label) => ("kind" in l ? "first capture" : l.from === l.to ? l.from : `${l.from}..${l.to}`);

export function scoreDomain(entry: LabelEntry, method: MethodId, result: BrandStartResult | undefined, firstCaptureMonth: string | undefined, failure?: string): DomainScore {
  // An incomplete result (archive trouble left the method unsettled) is no answer: scored as a failure.
  if (!failure && result?.incomplete) failure = `incomplete: ${result.incomplete}`;
  const month = result?.startMonth ?? null;
  const error = month ? startError(month, entry.label, firstCaptureMonth) : null;
  const s: DomainScore = {
    host: entry.host, method, dev: Boolean(entry.dev), label: labelText(entry.label), answered: month !== null, startMonth: month, error,
    hit1: error !== null && error <= 1, hit3: error !== null && error <= 3,
    previousOwner: result?.previousOwner ?? null,
    previousOwnerCorrect: entry.previousOwner === null ? null : result ? result.previousOwner === entry.previousOwner : false,
    archiveRequests: result?.archiveRequests ?? 0, rdapRequests: result?.rdapRequests ?? 0, usd: result?.usd ?? 0, seconds: +((result?.ms ?? 0) / 1000).toFixed(1),
    ...(result?.partial ? { partial: true } : {}), ...(failure ? { failure } : {}),
  };
  if (entry.servesItself) {
    const sm = result?.servesItselfTs ? monthOf(result.servesItselfTs) : month;
    const se = sm ? Math.abs(monthIdx(sm) - monthIdx(entry.servesItself)) : null;
    s.serves = { label: entry.servesItself, month: sm, error: se, hit1: se !== null && se <= 1, hit3: se !== null && se <= 3 };
  }
  return s;
}

export interface Rate { k: number; n: number; rate: number; low: number; high: number }
const rate = (k: number, n: number): Rate => { const w = wilson(k, n); return w ? { k, n, rate: +w.rate.toFixed(3), low: +w.low.toFixed(3), high: +w.high.toFixed(3) } : { k, n, rate: 0, low: 0, high: 0 }; };
const mean = (xs: number[]) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : null);
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export interface MethodSummary {
  method: MethodId;
  n: number;
  answered: number;
  /** Failed or incomplete (archive trouble left the method unsettled): each counts as a miss and an owner error. */
  failures: { host: string; error: string }[];
  /** Domains whose answer was scored although some archive reads failed with transient trouble (marked ~ in the table). */
  partial: string[];
  hits1: Rate;
  hits3: Rate;
  meanError: number | null;
  medianError: number | null;
  previousOwner: { scored: number; correct: number; errors: number; rate: Rate };
  servesItself: { n: number; hits1: number; hits3: number; meanError: number | null };
  cost: { archiveRequestsPerDomain: number; rdapRequestsPerDomain: number; usdPerDomain: number; usdTotal: number; secondsPerDomain: number; secondsTotal: number; usesModel: boolean };
  /** Paired with identity on the same domains: absolute error smaller (better) or larger (worse), and exact McNemar on 3-month hits. */
  vsIdentity?: { better: number; worse: number; same: number; onlyThis: number; onlyIdentity: number; mcnemarP: number };
  dev: { n: number; hits3: number };
  heldOut: { n: number; hits3: number };
}

export function summarise(method: MethodId, scores: DomainScore[], identity?: DomainScore[]): MethodSummary {
  const n = scores.length;
  const answered = scores.filter((s) => s.answered);
  const errors = answered.map((s) => s.error).filter((e): e is number => e !== null);
  const owner = scores.filter((s) => s.previousOwnerCorrect !== null);
  const ownerOk = owner.filter((s) => s.previousOwnerCorrect).length;
  const serves = scores.filter((s) => s.serves);
  const sum = (f: (s: DomainScore) => number) => scores.reduce((a, s) => a + f(s), 0);
  const per = (x: number) => (n ? +(x / n).toFixed(1) : 0);
  const out: MethodSummary = {
    method, n, answered: answered.length,
    failures: scores.filter((s) => s.failure).map((s) => ({ host: s.host, error: s.failure! })),
    partial: scores.filter((s) => s.partial && !s.failure).map((s) => s.host),
    hits1: rate(scores.filter((s) => s.hit1).length, n),
    hits3: rate(scores.filter((s) => s.hit3).length, n),
    meanError: mean(errors), medianError: median(errors),
    previousOwner: { scored: owner.length, correct: ownerOk, errors: owner.length - ownerOk, rate: rate(ownerOk, owner.length) },
    servesItself: { n: serves.length, hits1: serves.filter((s) => s.serves!.hit1).length, hits3: serves.filter((s) => s.serves!.hit3).length, meanError: mean(serves.map((s) => s.serves!.error).filter((e): e is number => e !== null)) },
    cost: {
      archiveRequestsPerDomain: per(sum((s) => s.archiveRequests)), rdapRequestsPerDomain: per(sum((s) => s.rdapRequests)),
      usdPerDomain: n ? +(sum((s) => s.usd) / n).toFixed(5) : 0, usdTotal: +sum((s) => s.usd).toFixed(4),
      secondsPerDomain: per(sum((s) => s.seconds)), secondsTotal: +sum((s) => s.seconds).toFixed(0), usesModel: sum((s) => s.usd) > 0,
    },
    dev: { n: scores.filter((s) => s.dev).length, hits3: scores.filter((s) => s.dev && s.hit3).length },
    heldOut: { n: scores.filter((s) => !s.dev).length, hits3: scores.filter((s) => !s.dev && s.hit3).length },
  };
  if (identity && method !== "identity") {
    const byHost = new Map(identity.map((s) => [s.host, s]));
    let better = 0, worse = 0, same = 0, onlyThis = 0, onlyIdentity = 0;
    for (const s of scores) {
      const id = byHost.get(s.host);
      if (!id) continue;
      const a = s.error ?? Infinity, b = id.error ?? Infinity;
      if (a < b) better++; else if (a > b) worse++; else same++;
      if (s.hit3 && !id.hit3) onlyThis++;
      if (!s.hit3 && id.hit3) onlyIdentity++;
    }
    out.vsIdentity = { better, worse, same, onlyThis, onlyIdentity, mcnemarP: +mcnemarExact(onlyThis, onlyIdentity).pValue.toFixed(4) };
  }
  return out;
}

/**
 * Cheapest first: a method that calls no model before one that does (a model call has to earn its place), then
 * archive and registry requests per domain, then dollars, then seconds.
 */
export function costKey(s: MethodSummary): number[] {
  return [s.cost.usesModel ? 1 : 0, s.cost.archiveRequestsPerDomain + s.cost.rdapRequestsPerDomain, s.cost.usdPerDomain, s.cost.secondsPerDomain];
}

/** The pre-registered rule: the cheapest method whose 3-month hits are within one domain of the best and that makes no more previous-owner errors than the best. */
export function recommend(summaries: MethodSummary[]): { method: MethodId | null; best: { hits3: number; methods: MethodId[]; ownerErrors: number }; eligible: MethodId[]; costOrder: MethodId[]; rule: string } {
  const rule = "cheapest method whose 3-month hit count is within one domain of the best and with no more previous-owner errors than the best (cost: no model first, then requests per domain, dollars, seconds); failed and incomplete results count as misses and owner errors";
  if (!summaries.length) return { method: null, best: { hits3: 0, methods: [], ownerErrors: 0 }, eligible: [], costOrder: [], rule };
  const bestHits = Math.max(...summaries.map((s) => s.hits3.k));
  const bests = summaries.filter((s) => s.hits3.k === bestHits);
  const ownerErrors = Math.min(...bests.map((s) => s.previousOwner.errors));
  const cmp = (a: MethodSummary, b: MethodSummary) => { const ka = costKey(a), kb = costKey(b); for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i]; return 0; };
  const costOrder = [...summaries].sort(cmp).map((s) => s.method);
  const eligible = summaries.filter((s) => s.hits3.k >= bestHits - 1 && s.previousOwner.errors <= ownerErrors).sort(cmp);
  return { method: eligible[0]?.method ?? null, best: { hits3: bestHits, methods: bests.map((s) => s.method), ownerErrors }, eligible: eligible.map((s) => s.method), costOrder, rule };
}

async function firstCaptureMonth(dir: string): Promise<string | undefined> {
  try {
    const set = JSON.parse(await readFile(join(dir, "captures.json"), "utf8")) as CaptureSet;
    if (set.captures[0]) return monthOf(set.captures[0].timestamp);
  } catch { /* fall through */ }
  try {
    const hist = JSON.parse(await readFile(join(dir, "history.json"), "utf8")) as { captures: { timestamp: string }[] };
    const ts = hist.captures.map((c) => c.timestamp).sort()[0];
    if (ts) return monthOf(ts);
  } catch { /* none */ }
  return undefined;
}

const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));
const lpad = (s: string, n: number) => (s.length >= n ? s : " ".repeat(n - s.length) + s);

export function formatTable(summaries: MethodSummary[], scores: DomainScore[], rec: ReturnType<typeof recommend>, methods: MethodId[], settled?: SettledView): string[] {
  const lines: string[] = [];
  const pct = (r: Rate) => `${r.k}/${r.n} [${Math.round(r.low * 100)}-${Math.round(r.high * 100)}%]`;
  lines.push(`${pad("method", 9)} ${lpad("hit≤1", 16)} ${lpad("hit≤3", 16)} ${lpad("mean", 6)} ${lpad("median", 6)} ${lpad("owner", 6)} ${lpad("serves≤3", 8)} ${lpad("req/dom", 7)} ${lpad("rdap", 4)} ${lpad("$ total", 8)} ${lpad("s/dom", 6)} ${lpad("vs identity +/-/= (p)", 22)} ${lpad("fail", 4)} ${lpad("part", 4)}`);
  for (const s of summaries) {
    const v = s.vsIdentity ? `${s.vsIdentity.better}/${s.vsIdentity.worse}/${s.vsIdentity.same} (${s.vsIdentity.mcnemarP})` : "";
    lines.push(`${pad(s.method, 9)} ${lpad(pct(s.hits1), 16)} ${lpad(pct(s.hits3), 16)} ${lpad(String(s.meanError ?? "-"), 6)} ${lpad(String(s.medianError ?? "-"), 6)} ${lpad(`${s.previousOwner.correct}/${s.previousOwner.scored}`, 6)} ${lpad(`${s.servesItself.hits3}/${s.servesItself.n}`, 8)} ${lpad(String(s.cost.archiveRequestsPerDomain), 7)} ${lpad(String(s.cost.rdapRequestsPerDomain), 4)} ${lpad(s.cost.usdTotal.toFixed(4), 8)} ${lpad(String(s.cost.secondsPerDomain), 6)} ${lpad(v, 22)} ${lpad(String(s.failures.length), 4)} ${lpad(String(s.partial.length), 4)}`);
  }
  lines.push("");
  lines.push(`${pad("domain", 14)} ${pad("label", 17)} ${methods.map((m) => pad(m, 15)).join(" ")}`);
  const hosts = [...new Set(scores.map((s) => s.host))];
  for (const h of hosts) {
    const row = scores.filter((s) => s.host === h);
    const label = row[0]?.label ?? "";
    const cells = methods.map((m) => {
      const s = row.find((x) => x.method === m);
      if (!s) return pad("-", 15);
      if (s.failure) return pad(/^incomplete/.test(s.failure) ? "incomplete" : "failed", 15);
      return pad(`${s.startMonth ?? "none"} ${s.error ?? "?"}${s.previousOwnerCorrect === false ? "!" : ""}${s.partial ? "~" : ""}`, 15);
    });
    lines.push(`${pad(h + (row[0]?.dev ? "*" : ""), 14)} ${pad(label, 17)} ${cells.join(" ")}`);
  }
  lines.push("");
  lines.push("cells: start month, error in months; ! = previous owner called wrong; ~ = scored although some reads failed with archive trouble (partial); incomplete = archive trouble left the method without an answer (a failure); * = development brand. 19 domains: directional, not significant.");
  lines.push(`recommendation: ${rec.method ?? "none"} (best 3-month hits ${rec.best.hits3} by ${rec.best.methods.join(", ")}; eligible ${rec.eligible.join(", ")}; ${rec.rule})`);
  if (settled) {
    lines.push(`settled domains only (${settled.hosts.length}; left out, any method failed, incomplete or partial: ${settled.leftOut.join(", ") || "none"}): ${settled.summaries.map((s) => `${s.method} ${s.hits3.k}/${s.hits3.n} hits≤3, ${s.previousOwner.errors} owner errors`).join("; ")}; recommendation ${settled.recommendation.method ?? "none"}`);
  }
  return lines;
}

export interface SettledView { hosts: string[]; leftOut: string[]; summaries: MethodSummary[]; recommendation: ReturnType<typeof recommend> }

/**
 * The same summaries on the domains where every method gave a clean answer (no failure, no incomplete or partial
 * result), so a method is not compared on answers archive trouble decided. One domain set for all methods.
 */
export function settledView(scores: DomainScore[], methods: MethodId[]): SettledView {
  const hosts = [...new Set(scores.map((s) => s.host))];
  const leftOut = hosts.filter((h) => scores.some((s) => s.host === h && (s.failure || s.partial)));
  const keep = new Set(hosts.filter((h) => !leftOut.includes(h)));
  const kept = scores.filter((s) => keep.has(s.host));
  const id = kept.filter((s) => s.method === "identity");
  const summaries = methods.map((m) => summarise(m, kept.filter((s) => s.method === m), id.length ? id : undefined));
  return { hosts: [...keep], leftOut, summaries, recommendation: recommend(summaries) };
}

export async function benchBrandStart(opts: { labelsPath: string; methods?: MethodId[]; out: string; refresh?: boolean }): Promise<{ path: string; summaries: MethodSummary[]; recommendation: ReturnType<typeof recommend>; lines: string[]; scores: DomainScore[] }> {
  const methods = opts.methods ?? [...METHODS];
  const labels = JSON.parse(await readFile(opts.labelsPath, "utf8")) as LabelsFile;
  const runs: DomainRun[] = [];
  const t0 = Date.now();
  for (const [i, entry] of labels.domains.entries()) {
    log.info(`[${i + 1}/${labels.domains.length}] ${entry.host}`);
    try {
      runs.push(await runBrandStart({ url: entry.host, methods, out: opts.out, refresh: opts.refresh }));
    } catch (err) {
      const error = (err as Error).message.split("\n")[0];
      runs.push({ host: entry.host, dir: brandStartDir(opts.out, entry.host), results: [], failures: methods.map((method) => ({ method, error })) });
    }
  }
  const scores: DomainScore[] = [];
  for (const [i, entry] of labels.domains.entries()) {
    const run = runs[i];
    const first = await firstCaptureMonth(run.dir);
    for (const m of methods) {
      const r = run.results.find((x) => x.method === m);
      const f = run.failures.find((x) => x.method === m);
      scores.push(scoreDomain(entry, m, r, first, r ? undefined : f?.error ?? "not run"));
    }
  }
  const idScores = scores.filter((s) => s.method === "identity");
  const summaries = methods.map((m) => summarise(m, scores.filter((s) => s.method === m), idScores.length ? idScores : undefined));
  const recommendation = recommend(summaries);
  const settled = settledView(scores, methods);
  const lines = formatTable(summaries, scores, recommendation, methods, settled);
  const path = join(opts.out, "eval", "bench-brand-start.json");
  await mkdir(join(opts.out, "eval"), { recursive: true });
  await writeFile(path, JSON.stringify({
    generatedAt: new Date().toISOString(), labels: opts.labelsPath, labelsVersion: labels.version, methods,
    note: "19 domains with cited labels: read as directional. Development brands (dev) are flagged; their scores are reported, never used to tune.",
    rules: { range: "error 0 inside the label range, else months to its nearest end", firstCapture: "error against the domain's first capture month; a hit within 1 month", servesItself: "the method's serves-itself month (else its start) against the label's servesItself", previousOwner: "null labels not scored; a failed method counts as wrong", pairing: "absolute error per domain against identity; exact McNemar on 3-month hits", partial: "a failed or incomplete result counts as a miss and an owner error; a partial answer (some reads failed with archive trouble but the method settled) is scored and listed; settled repeats the summaries on the domains where no method failed or was partial" },
    summaries, recommendation, settled: { hosts: settled.hosts, leftOut: settled.leftOut, summaries: settled.summaries, recommendation: settled.recommendation }, domains: scores, wallSeconds: Math.round((Date.now() - t0) / 1000),
  }, null, 2));
  return { path, summaries, recommendation, lines, scores };
}
