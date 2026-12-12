/**
 * Five ways to say where a brand's history on its domain begins, behind one result shape, for the brand-start
 * comparison (pre-registered, DECISIONS 2026-11-01). Nothing here changes `plan`: identity runs today's step
 * unchanged and writes its answer under brandstart/, never to the pipeline's identity.json.
 */
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { loadHistory } from "../ingest/cdx.js";
import { IDENTITY_MODEL, identifyBrand } from "../ingest/identity.js";
import { chooseStartMonth } from "../ingest/plan.js";
import type { Capture, Identity } from "../ingest/types.js";
import { loadEnv } from "../util/env.js";
import { requestCount } from "../util/pace.js";
import { isPageRow, monthOf, type CaptureSet } from "./captures.js";
import { gatePick, makeHybridJudge, pickSegment, usdOf, type ClientFactory } from "./judge.js";
import { registrationNote, type RdapRecord } from "./rdap.js";
import { contentSearch, TouchLog, type ContentOutcome, type PageRead, type Reader } from "./search.js";
import { dayNumber, scanGaps, splitSegments, STAT_PARAMS, type Gap } from "./stats.js";

export const METHODS = ["identity", "stat", "stat-llm", "content", "hybrid"] as const;
export type MethodId = (typeof METHODS)[number];
/**
 * Bumped per method when its logic changes, so cached results from the old logic are run again and the other
 * methods' cached answers (identity's model call among them) are kept. content and hybrid 2: the post-hoc fixes of
 * 2026-11-01 (DECISIONS).
 */
export const RESULT_VERSIONS: Record<MethodId, number> = { identity: 1, stat: 1, "stat-llm": 1, content: 2, hybrid: 2 };
/** The hybrid's model budget per domain (pre-registered). */
export const HYBRID_MAX_CALLS = 3;

export interface BrandStartResult {
  method: MethodId;
  host: string;
  version: number;
  decidedAt: string;
  /** The first capture that shows the brand (a 14-digit archive timestamp), and its month. */
  startTs: string | null;
  startMonth: string | null;
  /** Another owner or a parked page held the domain before the brand. */
  previousOwner: boolean | null;
  /** content and hybrid: the first capture that shows the brand from the domain itself rather than a redirect to another site. */
  servesItselfTs?: string;
  evidence: Record<string, unknown>;
  /** Cost of a cold run: archive requests (index queries and page reads, cached reads counted as what they took), registry lookups, model dollars, wall time. */
  archiveRequests: number;
  rdapRequests: number;
  usd: number;
  ms: number;
  /** Some archive reads failed with transient trouble: the bench runs this method again next time. */
  partial?: boolean;
  /**
   * No answer: archive trouble left the method unsettled (startTs, startMonth and previousOwner are null). Always
   * partial too; the bench scores it as a failure.
   */
  incomplete?: string;
}

export interface MethodContext {
  host: string;
  url: string;
  dir: string;
  captures: () => Promise<CaptureSet>;
  reader: () => Promise<Reader>;
  rdap: () => Promise<RdapRecord>;
  client: ClientFactory;
  /** Test seam for identifyBrand's client. */
  identityClient?: Anthropic;
}

const date = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
const sig = (x: number) => Number(x.toPrecision(3));

export interface StatLayer { gaps: Gap[]; flagged: Gap[]; segments: Capture[][] }

export function statLayer(captures: Capture[]): StatLayer {
  const gaps = scanGaps(captures.map((c) => dayNumber(c.timestamp)), STAT_PARAMS);
  const flagged = gaps.filter((g) => g.flagged);
  return { gaps, flagged, segments: splitSegments(captures, flagged) };
}

function statEvidence(captures: Capture[], layer: StatLayer) {
  return {
    params: STAT_PARAMS,
    captureDays: captures.length,
    firstCapture: captures[0]?.timestamp,
    flaggedGaps: layer.flagged.map((g) => ({ from: date(captures[g.i].timestamp), to: date(captures[g.i + 1].timestamp), days: g.days, lambda: sig(g.lambda), expected: sig(g.expected), p: sig(g.p), byHardLimit: g.byHardLimit })),
    unflaggedGaps: layer.gaps.filter((g) => !g.flagged).length,
    segments: layer.segments.map((s, i) => ({ segment: i, from: date(s[0].timestamp), to: date(s[s.length - 1].timestamp), captureDays: s.length })),
  };
}

function base(method: MethodId, host: string): Pick<BrandStartResult, "method" | "host" | "version" | "decidedAt"> {
  return { method, host, version: RESULT_VERSIONS[method], decidedAt: new Date().toISOString() };
}

async function runIdentity(ctx: MethodContext): Promise<BrandStartResult> {
  const t0 = Date.now();
  const history = await loadHistory({ host: ctx.host, cachePath: join(ctx.dir, "history.json") });
  if (!history.length) throw new Error("the archive has no capture history");
  let usd = 0;
  const real = ctx.identityClient ?? (loadEnv(), new Anthropic());
  const counting = { messages: { parse: async (args: Parameters<Anthropic["messages"]["parse"]>[0]) => {
    const r = await real.messages.parse(args);
    usd += usdOf(IDENTITY_MODEL, r.usage);
    return r;
  } } } as unknown as Anthropic;
  const before = requestCount("web.archive.org");
  const identity: Identity = await identifyBrand({ host: ctx.host, url: ctx.url, captures: history, client: counting });
  const reads = requestCount("web.archive.org") - before;
  const sorted = [...history].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const startCap = sorted.find((c) => monthOf(c.timestamp) >= identity.startMonth);
  return {
    ...base("identity", ctx.host),
    startTs: startCap?.timestamp ?? null,
    startMonth: identity.startMonth,
    previousOwner: identity.previousOwner,
    evidence: { identity, appliedByPlan: chooseStartMonth(identity, sorted[0] ? monthOf(sorted[0].timestamp) : undefined), historyMonths: history.length },
    archiveRequests: 1 + reads, rdapRequests: 0, usd: +usd.toFixed(6), ms: Date.now() - t0,
  };
}

async function runStat(ctx: MethodContext): Promise<BrandStartResult> {
  const set = await ctx.captures();
  const caps = set.captures;
  if (!caps.length) throw new Error("the archive has no captures");
  const layer = statLayer(caps);
  const start = layer.segments[layer.segments.length - 1][0];
  return {
    ...base("stat", ctx.host),
    startTs: start.timestamp, startMonth: monthOf(start.timestamp), previousOwner: layer.segments.length > 1,
    evidence: statEvidence(caps, layer),
    archiveRequests: set.requests, rdapRequests: 0, usd: 0, ms: set.ms,
  };
}

function brief(r: PageRead): Record<string, unknown> {
  const at = r.landed?.timestamp ?? r.ts;
  if (!r.ok || !r.features) return { month: monthOf(at), unreadable: r.reason ?? "unreadable" };
  return {
    month: monthOf(at),
    ...(r.status !== 200 ? { redirectRow: r.status } : {}),
    ...(r.crossSite ? { landedOn: r.landed?.host } : {}),
    title: r.rawTitle ?? r.features.title,
    description: (r.description ?? "").slice(0, 200),
    words: r.features.vocab.length,
    ...(r.features.parked ? { parked: true } : {}),
    ...(r.junk ? { junk: r.junk } : {}),
  };
}

async function runStatLlm(ctx: MethodContext): Promise<BrandStartResult> {
  const set = await ctx.captures();
  const caps = set.captures;
  if (!caps.length) throw new Error("the archive has no captures");
  const layer = statLayer(caps);
  const { segments, flagged } = layer;
  if (segments.length === 1) {
    return {
      ...base("stat-llm", ctx.host), startTs: caps[0].timestamp, startMonth: monthOf(caps[0].timestamp), previousOwner: false,
      evidence: { ...statEvidence(caps, layer), note: "one segment: nothing to choose, no model call" },
      archiveRequests: set.requests, rdapRequests: 0, usd: 0, ms: set.ms,
    };
  }
  const touch = new TouchLog(await ctx.reader());
  const pageAt = (seg: Capture[], end: boolean) => { const rows = seg.filter(isPageRow); return (end ? rows[rows.length - 1] : rows[0]) ?? (end ? seg[seg.length - 1] : seg[0]); };
  const cuts: Record<string, unknown>[] = [];
  let transient = 0;
  for (let j = 1; j < segments.length; j++) {
    const b = await touch.read(pageAt(segments[j - 1], true));
    const a = await touch.read(pageAt(segments[j], false));
    transient += Number(Boolean(b.transient)) + Number(Boolean(a.transient));
    cuts.push({ cut: `between segment ${j - 1} and ${j}`, silenceDays: flagged[j - 1].days, p: sig(flagged[j - 1].p), before: brief(b), after: brief(a) });
  }
  const pages = caps.filter(isPageRow);
  const latestRead = pages.length ? await touch.read(pages[pages.length - 1]) : undefined;
  const evidence = {
    segments: segments.map((s, i) => ({ segment: i, from: monthOf(s[0].timestamp), to: monthOf(s[s.length - 1].timestamp), captureDays: s.length })),
    cuts,
    latest: latestRead ? brief(latestRead) : null,
  };
  const pick = await pickSegment({ host: ctx.host, dir: join(ctx.dir, "judge"), client: ctx.client, evidence });
  const gate = gatePick(pick.output, segments.length);
  const start = segments[gate.segment][0];
  return {
    ...base("stat-llm", ctx.host),
    startTs: start.timestamp, startMonth: monthOf(start.timestamp), previousOwner: gate.previousOwner,
    evidence: { ...statEvidence(caps, layer), asked: evidence, answer: pick.output, gate, model: pick.model, cached: pick.cached },
    archiveRequests: set.requests + touch.requests, rdapRequests: 0, usd: pick.usd, ms: set.ms + touch.ms + pick.ms,
    ...(transient ? { partial: true } : {}),
  };
}

async function runContent(ctx: MethodContext, hybrid: boolean): Promise<BrandStartResult> {
  const method: MethodId = hybrid ? "hybrid" : "content";
  const set = await ctx.captures();
  const caps = set.captures;
  if (!caps.length) throw new Error("the archive has no captures");
  const layer = statLayer(caps);
  const touch = new TouchLog(await ctx.reader());
  const judge = hybrid ? makeHybridJudge({ host: ctx.host, dir: join(ctx.dir, "judge"), client: ctx.client }) : undefined;
  const outcome: ContentOutcome = await contentSearch({ host: ctx.host, captures: caps, segments: layer.segments, reader: touch, judge, maxJudgeCalls: HYBRID_MAX_CALLS });
  if (outcome.failure || (!outcome.start && !outcome.incomplete)) throw new Error(`${method}: ${outcome.failure ?? "no start found"}`);
  const rdap = await ctx.rdap();
  const transient = [...touch.touched.values()].filter((r) => r.transient).length;
  const start = outcome.incomplete ? undefined : outcome.start;
  return {
    ...base(method, ctx.host),
    startTs: start?.timestamp ?? null, startMonth: start ? monthOf(start.timestamp) : null, previousOwner: start ? outcome.previousOwner ?? null : null,
    ...(start && outcome.servesItself ? { servesItselfTs: outcome.servesItself.timestamp } : {}),
    evidence: {
      ...statEvidence(caps, layer),
      ...(outcome.incomplete ? { incomplete: outcome.incomplete, upperBound: outcome.upperBound } : {}),
      ...(outcome.servesUnsettled ? { servesUnsettled: outcome.servesUnsettled } : {}),
      reference: outcome.reference, segmentReads: outcome.segments, earliestSegment: outcome.earliestSegment, before: outcome.before,
      probes: outcome.probes, judge: outcome.judge,
      registration: rdap.error ? { error: rdap.error } : { date: rdap.registration, source: rdap.source }, registrationNote: registrationNote(rdap, caps[0].timestamp),
      reads: { rows: touch.touched.size, transient },
    },
    archiveRequests: set.requests + touch.requests, rdapRequests: rdap.requests, usd: +(judge?.usd ?? 0).toFixed(6),
    ms: set.ms + touch.ms + rdap.ms + (judge?.ms ?? 0),
    ...(transient || outcome.incomplete ? { partial: true } : {}),
    ...(outcome.incomplete ? { incomplete: outcome.incomplete } : {}),
  };
}

export async function runMethod(id: MethodId, ctx: MethodContext): Promise<BrandStartResult> {
  switch (id) {
    case "identity": return runIdentity(ctx);
    case "stat": return runStat(ctx);
    case "stat-llm": return runStatLlm(ctx);
    case "content": return runContent(ctx, false);
    case "hybrid": return runContent(ctx, true);
  }
}
