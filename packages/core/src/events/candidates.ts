/**
 * Candidates in one window, by one pure function for era boundaries and C2's synthetic quiet windows alike: it never
 * learns which kind of window it was given. Windows: a stack run must start inside C (pre-registered); a headline or
 * a link must first appear inside S, as inside, lead or lag. "Ceiling C" for links and headlines is their grade cap,
 * which C1 enforces (at most C, a lead only at B, no lag cite), not a window. Every fact the window looks at is either
 * a candidate or a rejection with one rule; returns (seen_before) and warm-up keys are counted per kind over that
 * kind's window, never listed. Grades come later (C1).
 */
import { CITABLE_STACK_KINDS, FACT_KINDS, LINK_KINDS, VISIBILITIES, type CandidateT, type FactKindT, type FactT, type LaneRunT, type LaneT, type RejectionT, type RejectRuleT, type RelationT, type WindowCandidatesT, type WindowExtrasT } from "./schema.js";
import type { ReturnEvent, Warmup } from "./facts.js";
import { EDGE_DAYS, edgeDays, gapDays, inSpan, relationOf, round2, tsMs, widened, type EventWindow, type Span } from "./window.js";

export interface MonthFacts {
  facts: readonly FactT[];
  returns: readonly ReturnEvent[];
  warmup: Warmup | null;
  /** Citable stack runs that start in the warm-up month. */
  warmupRuns: number;
}

/** The span a kind must first appear in: C for a stack run, S for a headline or a link. */
export const windowOf = (kind: FactKindT, w: EventWindow): Span => (kind === "stack" ? w.core : w.search);

/** A face candidate that only restates the boundary's own type chip: its key is the end month's face and the start month's face differs. */
export function chipRestated(faceKey: string, extras: WindowExtrasT): boolean {
  const { start, end } = extras.faces;
  return (faceKey === end.heading && start.heading !== null && start.heading !== end.heading)
    || (faceKey === end.body && start.body !== null && start.body !== end.body);
}

const RELATION_ORDER: Record<RelationT, number> = { inside: 0, lead: 1, lag: 2 };
const selfOrder = (s: boolean | null) => (s === true ? 0 : s === false ? 1 : 2);

/** Ranking (grade is added in C1): relation, own domain before external, smaller gap, earlier first seen, id. */
export function rankCandidates(a: CandidateT, b: CandidateT): number {
  return RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation]
    || selfOrder(a.self) - selfOrder(b.self)
    || a.gapDays - b.gapDays
    || a.ts.localeCompare(b.ts)
    || (a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0);
}

const kindCounts = () => Object.fromEntries(FACT_KINDS.map((k) => [k, 0])) as Record<FactKindT, number>;
const visCounts = () => Object.fromEntries(VISIBILITIES.map((v) => [v, 0])) as WindowCandidatesT["counts"]["byVisibility"]["homepage_link"];

export function candidatesInWindow(w: EventWindow, monthFacts: MonthFacts, lanes: readonly LaneT[], extras: WindowExtrasT): WindowCandidatesT {
  const runOf = new Map<string, Omit<LaneRunT, "factId">>();
  for (const lane of lanes) for (const r of lane.runs) if (r.factId) runOf.set(r.factId, r);
  const looked = widened(w.search);
  const candidates: CandidateT[] = [];
  const rejected: RejectionT[] = [];

  for (const f of monthFacts.facts) {
    const ms = tsMs(f.ts);
    if (!inSpan(ms, looked)) continue;
    if (f.kind === "stack" && !(CITABLE_STACK_KINDS as readonly string[]).includes(f.stackKind ?? "")) continue;
    const span = windowOf(f.kind, w);
    const reject = (rule: RejectRuleT, edge = false) => {
      const r: RejectionT = { factId: f.id, kind: f.kind, ...(f.stackKind ? { stackKind: f.stackKind } : {}), rule, claim: f.claim, month: f.month, ts: f.ts };
      if (edge) { const e = edgeDays(ms, span); if (e <= EDGE_DAYS) { r.edgeDays = round2(e); r.nearEdge = e < EDGE_DAYS; } }
      rejected.push(r);
    };
    if (!inSpan(ms, span)) { reject("outside_window", true); continue; }
    if (f.kind === "stack") {
      const run = runOf.get(f.id);
      if (!run) continue;
      if (!run.held) { reject(run.censored ? "run_censored" : "run_not_held"); continue; }
      if (run.returned) { reject("returned"); continue; }
      if (f.stackKind === "face" && chipRestated(f.key.slice("face:".length), extras)) { reject("chip_restated"); continue; }
    }
    if (f.kind === "homepage_headline" && !extras.headlinesAvailable) { reject("headline_unavailable"); continue; }
    const e = edgeDays(ms, span);
    candidates.push({
      factId: f.id, kind: f.kind, ...(f.stackKind ? { stackKind: f.stackKind } : {}), claim: f.claim, key: f.key, month: f.month, ts: f.ts, target: f.target,
      relation: relationOf(ms, w), gapDays: round2(gapDays(ms, w)), edgeDays: round2(e), nearEdge: e < EDGE_DAYS,
      visibility: f.visibility, zone: f.source.zone ?? null, self: f.self, sightings: f.sightings, flags: f.flags,
      ...(f.firstNonSuspect !== undefined ? { firstNonSuspect: f.firstNonSuspect } : {}), provenance: f.provenance,
    });
  }
  candidates.sort(rankCandidates);

  const byKind = kindCounts();
  const byVisibility = { homepage_link: visCounts(), homepage_link_text: visCounts() };
  const stackByKind = { framework: 0, host: 0, face: 0 };
  for (const c of candidates) {
    byKind[c.kind]++;
    if ((LINK_KINDS as readonly string[]).includes(c.kind) && c.visibility) byVisibility[c.kind as "homepage_link"][c.visibility]++;
    if (c.kind === "stack" && c.stackKind && c.stackKind in stackByKind) stackByKind[c.stackKind as keyof typeof stackByKind]++;
  }
  const byRule = { outside_window: 0, returned: 0, run_not_held: 0, run_censored: 0, chip_restated: 0, headline_unavailable: 0 };
  for (const r of rejected) byRule[r.rule]++;
  const seenBefore = kindCounts();
  for (const r of monthFacts.returns) if (inSpan(tsMs(r.ts), windowOf(r.kind, w))) seenBefore[r.kind]++;
  const warmup = kindCounts();
  const wu = monthFacts.warmup;
  if (wu) {
    const ms = tsMs(wu.ts);
    for (const k of FACT_KINDS) {
      const n = k === "stack" ? monthFacts.warmupRuns : wu.counts[k];
      if (n && inSpan(ms, windowOf(k, w))) warmup[k] += n;
    }
  }
  const has = (kinds: readonly FactKindT[]) => candidates.some((c) => kinds.includes(c.kind));
  return {
    sources: [
      { name: "homepage_links", silent: !has(LINK_KINDS), available: true },
      { name: "homepage_headline", silent: !has(["homepage_headline"]), available: extras.headlinesAvailable },
      { name: "stack", silent: !has(["stack"]), available: true },
    ],
    candidates,
    counts: { byKind, byVisibility, stackByKind },
    rejected,
    rejectedCounts: { byRule, seen_before: seenBefore, warmup },
  };
}
