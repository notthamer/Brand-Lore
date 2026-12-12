import { realBrandName } from "./name.js";
/**
 * The brand block and chapter 0, from the identity step's record. Brand start, previous owner and the start reason
 * are that step's model reading and stay under `reading`; the founding year is shown only with a verified source.
 * The prologue quotes the page titles captured before the brand start, entities decoded, each with its archive link.
 */
import type { Capture, Identity } from "../ingest/types.js";
import { decodeEntities } from "../util/entities.js";
import { archiveUrl } from "../lib/paths.js";
import type { BrandHistory } from "./schema.js";

/** Founding-year sources that count as verified. The identity step only knows unverified_model and unknown today. */
export function foundedVerified(source: string | null | undefined): boolean {
  return typeof source === "string" && /^verified(_|$)/.test(source);
}

export function prologueEntries(identity: Pick<Identity, "startMonth" | "evidence"> | null, history: Capture[]): BrandHistory["brand"]["prologue"] {
  if (!identity?.evidence) return [];
  const byMonth = new Map<string, Capture>();
  for (const c of history) { const m = `${c.timestamp.slice(0, 4)}-${c.timestamp.slice(4, 6)}`; if (!byMonth.has(m)) byMonth.set(m, c); }
  const seen: { month: string; title: string }[] = [];
  const add = (month: string | undefined, title: string | undefined) => { if (month && title?.trim() && month < identity.startMonth) seen.push({ month, title }); };
  for (const t of identity.evidence.timeline ?? []) add(t.month, t.title);
  for (const g of identity.evidence.gaps ?? []) { add(g.before?.month, g.before?.title); add(g.after?.month, g.after?.title); }
  seen.sort((a, b) => a.month.localeCompare(b.month));
  const out: BrandHistory["brand"]["prologue"] = [];
  const quotes = new Set<string>();
  for (const s of seen) {
    const quote = decodeEntities(s.title).replace(/\s+/g, " ").trim();
    if (!quote || quotes.has(quote)) continue;
    quotes.add(quote);
    const cap = byMonth.get(s.month);
    out.push({ month: s.month, quote, archiveUrl: cap ? archiveUrl(cap.timestamp, cap.original) : null });
  }
  return out;
}

export function brandBlock(input: {
  host: string;
  identity: Identity | null;
  history: Capture[];
  window: BrandHistory["brand"]["window"];
}): BrandHistory["brand"] {
  const id = input.identity;
  const reading: BrandHistory["brand"]["reading"] = id ? {
    model: id.model,
    decidedAt: id.decidedAt ?? null,
    startMonth: id.startMonth,
    startReason: decodeEntities(id.startReason ?? ""),
    confidence: id.confidence,
    previousOwner: id.previousOwner ? { until: id.previousOwnerUntil ?? null, evidence: id.ownerChangeEvidence ?? null } : null,
    previousDomain: id.previousDomain ? { host: id.previousDomain, handoffTs: null } : null,
  } : null;
  return {
    host: input.host,
    brandName: realBrandName(id?.brandName),
    lastSeen: id?.lastSeen ?? null,
    sparse: id ? id.sparse : null,
    reading,
    foundedYear: id && foundedVerified(id.foundedSource) ? id.foundedYear : null,
    foundedSource: id?.foundedSource ?? null,
    window: input.window,
    prologue: prologueEntries(id, input.history),
  };
}
