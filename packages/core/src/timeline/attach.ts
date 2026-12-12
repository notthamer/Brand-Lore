/**
 * Placing the company timeline on the brand's history (pre-registered 2026-11-04). Every event belongs to the era
 * whose span holds its date (the gossip under each volume); a year-precision event is placed only when its whole year
 * lies in one era. Each change gets at most two "also at the time" events from its search window S, inside or leading
 * the core window, never after it. Date is not cause: nothing here says why.
 */
import { DAY_MS, gapDays, relationOf, tsMs, type EventWindow, SEARCH_PAD_DAYS } from "../events/window.js";
import type { TimelineEventT } from "./schema.js";

export const ALSO_MAX = 2;

const monthOf = (d: string) => d.slice(0, 7);

/** The era index an event belongs to, "prologue" before the first era, or null when a year spans two eras. */
export function placeOf(ev: Pick<TimelineEventT, "date">, starts: readonly string[]): number | "prologue" | null {
  const of = (m: string) => { let k = -1; for (let i = 0; i < starts.length; i++) if (starts[i] <= m) k = i; return k; };
  const a = of(monthOf(ev.date.from)), b = of(monthOf(ev.date.to));
  if (a !== b) return null;
  return a < 0 ? "prologue" : a;
}

/** Epoch ms for a window check: a day, or the middle of a month. Year precision is too coarse to sit near a change. */
export function pointOf(ev: Pick<TimelineEventT, "date">): number | null {
  if (ev.date.precision === "year") return null;
  const from = Date.parse(`${ev.date.from}T12:00:00Z`), to = Date.parse(`${ev.date.to}T12:00:00Z`);
  return ev.date.precision === "day" ? from : (from + to) / 2;
}

export function windowOf(b: { prevMonth: string; firstMonth: string; tsPrev?: string | null; tsFirst?: string | null }): EventWindow | null {
  if (!b.tsPrev || !b.tsFirst) return null;
  const a = tsMs(b.tsPrev), z = tsMs(b.tsFirst); if (!(a < z)) return null;
  const pad = SEARCH_PAD_DAYS * DAY_MS;
  return { prevMonth: b.prevMonth, firstMonth: b.firstMonth, tsPrev: b.tsPrev, tsFirst: b.tsFirst, core: { from: a, to: z }, search: { from: a - pad, to: z + pad } };
}

const TIER = { primary: 0, press: 1, secondary: 2 } as const;

export interface Also { eventId: string; relation: "inside" | "lead"; gapDays: number }

/** The also-at-the-time events of one change, ranked: inside before lead, stronger source, nearer, more publishers, earlier. */
export function alsoFor(w: EventWindow, events: readonly TimelineEventT[]): Also[] {
  const hits: (Also & { ev: TimelineEventT })[] = [];
  for (const ev of events) {
    const ms = pointOf(ev); if (ms == null || !(ms > w.search.from && ms <= w.search.to)) continue;
    const relation = relationOf(ms, w); if (relation === "lag") continue;
    hits.push({ eventId: ev.id, relation, gapDays: Math.round(gapDays(ms, w) * 10) / 10, ev });
  }
  hits.sort((p, q) => (p.relation === q.relation ? 0 : p.relation === "inside" ? -1 : 1) || TIER[p.ev.tier] - TIER[q.ev.tier] || Number(p.ev.weak) - Number(q.ev.weak)
    || p.gapDays - q.gapDays || q.ev.corroboration - p.ev.corroboration || p.ev.date.from.localeCompare(q.ev.date.from) || p.eventId.localeCompare(q.eventId));
  return hits.slice(0, ALSO_MAX).map(({ eventId, relation, gapDays }) => ({ eventId, relation, gapDays }));
}

export function attachTimeline(events: readonly TimelineEventT[], eraStarts: readonly string[], boundaries: readonly { prevMonth: string; firstMonth: string; tsPrev?: string | null; tsFirst?: string | null }[]) {
  const during: string[][] = eraStarts.map(() => []), prologue: string[] = [], unplaced: string[] = [];
  for (const ev of events) { const at = placeOf(ev, eraStarts); if (at === "prologue") prologue.push(ev.id); else if (at == null) unplaced.push(ev.id); else during[at].push(ev.id); }
  const also = boundaries.map((b) => { const w = windowOf(b); return w ? alsoFor(w, events) : []; });
  return { during, prologue, unplaced, also };
}
