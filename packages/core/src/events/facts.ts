/**
 * Facts: the first sighting of every key across the readable months of the series, looking backward only. A key is
 * new when no earlier month of the series holds it; the series' first month is warm-up and gives no fact; a key
 * that comes back after an absence is never new (a return, counted per window, never listed). Ids are
 * `f:<month>:<kind>:<hash8>` with no host in them. Pure.
 */
import { createHash } from "node:crypto";
import { byUrl, pairKey } from "./links.js";
import { CITABLE_STACK_KINDS, type FactKindT, type FactT, type LaneT, type PageLinkT, type StackItemT } from "./schema.js";
import { laneRuns } from "./stack.js";

/** One readable month as the fact builder reads it. */
export interface MonthPage {
  month: string;
  ts: string;
  suspect: boolean;
  /** brand-history flags the month's CSS as drift (incoherent) or damaged. */
  cssFlagged: boolean;
  archiveUrl: string | null;
  /** Path of page.html from the brand folder. */
  file: string;
  /** Links merged per (URL key, text key) pair, visible wins. */
  links: PageLinkT[];
  /** `lang` is the page's `<html lang>`: the headline comes from copy.json, which keeps no element to look nearer. */
  headline: Headline | null;
  stack: StackItemT[];
}

export interface Headline { claim: string; key: string; lang: string | null }

export interface ReturnEvent { kind: Exclude<FactKindT, "stack">; key: string; month: string; ts: string }

export interface Warmup { month: string; ts: string; counts: Record<FactKindT, number> }

export const factId = (month: string, kind: FactKindT, key: string) => `f:${month}:${kind}:${createHash("sha1").update(`${kind}\u0000${key}`).digest("hex").slice(0, 8)}`;

/** Month indexes each key is present in, in order. */
function presence<T>(pages: readonly MonthPage[], keysOf: (p: MonthPage) => Iterable<[string, T]>): Map<string, { at: number[]; values: Map<number, T> }> {
  const out = new Map<string, { at: number[]; values: Map<number, T> }>();
  pages.forEach((p, i) => {
    for (const [k, v] of keysOf(p)) {
      let e = out.get(k);
      if (!e) out.set(k, (e = { at: [], values: new Map() }));
      if (e.at[e.at.length - 1] !== i) { e.at.push(i); e.values.set(i, v); }
    }
  });
  return out;
}

/** The ts of the last non-suspect month before index i (the key was absent there), or null. */
function afterTs(pages: readonly MonthPage[], i: number): string | null {
  for (let j = i - 1; j >= 0; j--) if (!pages[j].suspect) return pages[j].ts;
  return null;
}

function suspectFields(pages: readonly MonthPage[], at: number[]): Pick<FactT, "flags" | "firstNonSuspect"> {
  if (!pages[at[0]].suspect) return { flags: [] };
  const clean = at.find((i) => !pages[i].suspect);
  return { flags: ["suspect"], firstNonSuspect: clean === undefined ? null : { month: pages[clean].month, ts: pages[clean].ts } };
}

/** Returns: a key present in month i, absent in month i-1 of the series, and present in some month before that. */
function returnsOf(kind: ReturnEvent["kind"], key: string, at: number[], pages: readonly MonthPage[]): ReturnEvent[] {
  const out: ReturnEvent[] = [];
  for (let n = 1; n < at.length; n++) if (at[n] - at[n - 1] > 1) out.push({ kind, key, month: pages[at[n]].month, ts: pages[at[n]].ts });
  return out;
}

const zero = (): Record<FactKindT, number> => ({ homepage_headline: 0, homepage_link: 0, homepage_link_text: 0, stack: 0 });

/** Link, link-text and headline facts, with the returns and the warm-up month's counts. */
export function pageFacts(pages: readonly MonthPage[]): { facts: FactT[]; returns: ReturnEvent[]; warmup: Warmup | null } {
  const facts: FactT[] = [];
  const returns: ReturnEvent[] = [];
  if (!pages.length) return { facts, returns, warmup: null };
  const warmup: Warmup = { month: pages[0].month, ts: pages[0].ts, counts: zero() };

  const urls = presence(pages, (p) => byUrl(p.links).entries());
  const pairs = presence(pages, (p) => p.links.map((l) => [pairKey(l.key, l.textKey), l] as [string, PageLinkT]));
  const heads = presence(pages, (p) => (p.headline?.key ? [[p.headline.key, p.headline]] : []) as [string, Headline][]);

  const linkFact = (kind: "homepage_link" | "homepage_link_text", idKey: string, l: PageLinkT, at: number[]): FactT => {
    const p = pages[at[0]];
    const sus = suspectFields(pages, at);
    return {
      id: factId(p.month, kind, idKey), kind, key: l.key, claim: l.claim, textKey: l.textKey, month: p.month, ts: p.ts, archiveUrl: p.archiveUrl,
      target: l.url, self: l.self, source: { type: "page_link", file: p.file, zone: l.zone }, visibility: l.visibility, textSource: l.textSource, lang: l.lang,
      provenance: "rendered_unchecked", ...sus, flags: [...sus.flags, ...l.flags], after: afterTs(pages, at[0]), sightings: at.length, lastMonth: pages[at[at.length - 1]].month,
    };
  };

  for (const [key, e] of urls) {
    returns.push(...returnsOf("homepage_link", key, e.at, pages));
    if (e.at[0] === 0) { warmup.counts.homepage_link++; continue; }
    facts.push(linkFact("homepage_link", key, e.values.get(e.at[0])!, e.at));
  }
  for (const [key, e] of pairs) {
    returns.push(...returnsOf("homepage_link_text", key, e.at, pages));
    if (e.at[0] === 0) continue;
    const l = e.values.get(e.at[0])!;
    // A pair whose URL is new in the same month is the new link itself, not new wording on a known page.
    if (urls.get(l.key)!.at[0] === e.at[0]) continue;
    facts.push(linkFact("homepage_link_text", key, l, e.at));
  }
  for (const [key, e] of heads) {
    returns.push(...returnsOf("homepage_headline", key, e.at, pages));
    if (e.at[0] === 0) { warmup.counts.homepage_headline++; continue; }
    const p = pages[e.at[0]], h = e.values.get(e.at[0])!;
    facts.push({
      id: factId(p.month, "homepage_headline", key), kind: "homepage_headline", key, claim: h.claim, textKey: key, month: p.month, ts: p.ts, archiveUrl: p.archiveUrl,
      target: null, self: true, source: { type: "headline", file: "brand-history/copy.json" }, visibility: null, lang: h.lang,
      provenance: "rendered_unchecked", ...suspectFields(pages, e.at), after: afterTs(pages, e.at[0]), sightings: e.at.length, lastMonth: pages[e.at[e.at.length - 1]].month,
    });
  }
  return { facts, returns, warmup };
}

/** Stack lanes over the series and a fact for every run start (none for GTM, which is lane-only, nor for warm-up runs). */
export function stackLanes(pages: readonly MonthPage[]): { lanes: LaneT[]; facts: FactT[]; warmupRuns: number } {
  const items = new Map<string, Map<number, StackItemT>>();
  pages.forEach((p, i) => { for (const it of p.stack) { let m = items.get(it.key); if (!m) items.set(it.key, (m = new Map())); m.set(i, it); } });
  const lanes: LaneT[] = [];
  const facts: FactT[] = [];
  let warmupRuns = 0;
  for (const [key, seen] of [...items].sort((a, b) => a[0].localeCompare(b[0]))) {
    const first = seen.values().next().value!;
    const kind = first.kind;
    const citable = (CITABLE_STACK_KINDS as readonly string[]).includes(kind);
    const runs = laneRuns(kind, pages.map((p, i) => ({ month: p.month, ts: p.ts, suspect: p.suspect, cssFlagged: p.cssFlagged, present: seen.has(i) })));
    const withFacts = runs.map((r) => {
      const i = pages.findIndex((p) => p.month === r.first);
      if (i === 0 && citable) warmupRuns++;
      if (!citable || i === 0) return { ...r, factId: null };
      const it = seen.get(i)!, p = pages[i];
      const at = [...seen.keys()].filter((j) => !pages[j].suspect);
      const fact: FactT = {
        id: factId(p.month, "stack", key), kind: "stack", stackKind: kind, key, claim: it.claim, textKey: key, month: p.month, ts: p.ts, archiveUrl: p.archiveUrl,
        target: it.target, self: it.self, source: it.source, visibility: null, lang: null, provenance: "rendered_unchecked", flags: [],
        after: afterTs(pages, i), sightings: at.length, lastMonth: pages[at[at.length - 1]].month,
      };
      facts.push(fact);
      return { ...r, factId: fact.id };
    });
    lanes.push({ key, kind, claim: first.claim, citable, partial: kind === "gtm", runs: withFacts });
  }
  return { lanes, facts, warmupRuns };
}
