/**
 * From verified candidates to events (pre-registered 2026-11-04): the people rule, then a merge of the same class
 * within 31 days and a matching subject; corroboration counts distinct publishers; dates more than 7 days apart inside
 * one event go to review.
 */
import { createHash } from "node:crypto";
import type { SubjectT, TimelineEventT } from "./schema.js";
import { fold, type Verified } from "./verify.js";

export const MERGE_DAYS = 31;
export const CONFLICT_DAYS = 7;
const PEOPLE_CLASSES = new Set(["leadership", "design_lead", "founding"]);
/** Company roles a person may be named in. */
export const ROLE = /\b(co-?founder|founder|chief [a-z ]*officer|ceo|cto|cfo|coo|cmo|cpo|cdo|president|head of (?:design|brand|creative)|(?:vp|vice president) of (?:design|brand)|design director|director of design|creative director|brand director)\b/i;

/** Keep only subject fields the source supports; a person needs a people class, a stated company role and their name in the quote. */
export function subjectOf(v: Verified): SubjectT {
  const s = v.candidate.subject, out: SubjectT = {};
  const q = fold(v.source.quote);
  if (s.amount) out.amount = s.amount.trim();
  if (s.round) out.round = s.round.trim();
  if (s.org) out.org = s.org.trim();
  if (s.role) out.role = s.role.trim();
  if (s.person && PEOPLE_CLASSES.has(v.candidate.class) && s.role && ROLE.test(s.role) && q.includes(fold(s.person))) out.person = s.person.trim();
  return out;
}

const day = (s: string) => Date.parse(`${s}T00:00:00Z`);
const mid = (d: { from: string; to: string }) => (day(d.from) + day(d.to)) / 2;
const norm = (s?: string) => (s ? fold(s).replace(/[^\p{L}\p{N}]+/gu, "") : "");

/** Same subject: a shared non-empty field agrees and none disagrees; two empty subjects match. */
export function sameSubject(a: SubjectT, b: SubjectT): boolean {
  let shared = 0;
  for (const k of ["amount", "round", "person", "org"] as const) {
    const x = norm(a[k]), y = norm(b[k]); if (!x || !y) continue;
    if (x !== y && !x.includes(y) && !y.includes(x)) return false; shared++;
  }
  const empty = (s: SubjectT) => !s.amount && !s.round && !s.person && !s.org;
  return shared > 0 || (empty(a) && empty(b));
}

const precisionRank = { day: 0, month: 1, year: 2 } as const;
const sourceRank = { quote: 0, page: 1, url: 2, model: 3 } as const;

export function mergeVerified(vs: Verified[], suppressed: Set<string> = new Set()): TimelineEventT[] {
  const groups: { items: Verified[]; subject: SubjectT }[] = [];
  const sorted = [...vs].sort((a, b) => mid(a.date) - mid(b.date));
  for (const v of sorted) {
    const subject = subjectOf(v);
    const g = groups.find((g) => g.items[0].candidate.class === v.candidate.class && Math.abs(mid(g.items[0].date) - mid(v.date)) <= MERGE_DAYS * 86_400_000 && sameSubject(g.subject, subject));
    if (g) { g.items.push(v); for (const [k, val] of Object.entries(subject)) if (val && !g.subject[k as keyof SubjectT]) g.subject[k as keyof SubjectT] = val; }
    else groups.push({ items: [v], subject });
  }
  const events: TimelineEventT[] = [];
  for (const g of groups) {
    // the best-dated item leads: an explicit date in a quote, then the page's date, then the URL, then the model's
    const lead = [...g.items].sort((a, b) => sourceRank[a.date.source] - sourceRank[b.date.source] || precisionRank[a.date.precision] - precisionRank[b.date.precision])[0];
    const urls = new Set<string>(); const sources = g.items.map((v) => v.source).filter((s) => (urls.has(s.url) ? false : (urls.add(s.url), true)));
    const publishers = new Set(sources.map((s) => norm(s.publisher) || s.url));
    const spread = Math.max(...g.items.map((v) => mid(v.date))) - Math.min(...g.items.map((v) => mid(v.date)));
    const id = `e:${lead.candidate.class}:${lead.date.from}:${createHash("sha1").update(JSON.stringify([lead.candidate.class, lead.date.from, g.subject])).digest("hex").slice(0, 8)}`;
    if (suppressed.has(id)) continue;
    events.push({
      id, class: lead.candidate.class, claim: lead.candidate.claim, date: lead.date, subject: g.subject, sources,
      corroboration: publishers.size, tier: sources.some((x) => x.tier === "primary") ? "primary" : sources.some((x) => x.tier === "press") ? "press" : "secondary",
      weak: sources.every((x) => x.tier === "secondary") && publishers.size < 2, gradeCap: g.items.some((v) => v.gradeCap === "B") ? "B" : "C",
      review: spread > CONFLICT_DAYS * 86_400_000 && g.items.some((v) => v.date.precision === "day") ? ["date_conflict"] : [],
    });
  }
  return events.sort((a, b) => a.date.from.localeCompare(b.date.from) || a.id.localeCompare(b.id));
}
