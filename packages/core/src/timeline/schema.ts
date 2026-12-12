/**
 * The company timeline (Stage 4, docs/company-timeline-plan.md): the classes, what a search pass returns, what a
 * verified event looks like, and the file written to data/<host>/timeline/timeline.json. Additive to the contract.
 */
import { z } from "zod";

export const TIMELINE_VERSION = "timeline-v0";
export const CLASSES = ["founding", "funding", "ipo", "acquisition_of", "acquired_by", "leadership", "design_lead", "agency", "rename", "launch", "other"] as const;
export const EventClass = z.enum(CLASSES);
export type EventClassT = z.infer<typeof EventClass>;
export const PRECISIONS = ["day", "month", "year"] as const;

/** One candidate as a search pass returns it: nothing in it is trusted until the verify gate has checked it. */
export const Candidate = z.object({
  class: EventClass,
  claim: z.string(),
  date: z.string().describe("YYYY, YYYY-MM or YYYY-MM-DD, as precise as the source states"),
  datePrecision: z.enum(PRECISIONS),
  url: z.string(),
  publisher: z.string(),
  quote: z.string().describe("copied word for word from the page at url"),
  subject: z.object({
    amount: z.string().nullable(),
    round: z.string().nullable(),
    role: z.string().nullable(),
    person: z.string().nullable(),
    org: z.string().nullable(),
  }),
});
export type CandidateT = z.infer<typeof Candidate>;
export const PassAnswer = z.object({ candidates: z.array(Candidate) });
export type PassAnswerT = z.infer<typeof PassAnswer>;

export const DateSource = z.enum(["quote", "page", "url", "model"]);
export const Subject = z.object({ amount: z.string().optional(), round: z.string().optional(), role: z.string().optional(), person: z.string().optional(), org: z.string().optional() });
export type SubjectT = z.infer<typeof Subject>;

export const Source = z.object({
  name: z.literal("search"),
  pass: z.string(),
  url: z.string(),
  publisher: z.string(),
  publishedAt: z.string().nullable(),
  quote: z.string(),
  check: z.literal("raw_confirmed"),
  via: z.enum(["live", "archive"]),
  page: z.string(),
  tier: z.enum(["primary", "press", "secondary"]),
});
export type SourceT = z.infer<typeof Source>;

export const TimelineEvent = z.object({
  id: z.string(),
  class: EventClass,
  claim: z.string(),
  date: z.object({ from: z.string(), to: z.string(), precision: z.enum(PRECISIONS), source: DateSource }),
  subject: Subject,
  sources: z.array(Source).min(1),
  corroboration: z.number().int().min(1),
  gradeCap: z.enum(["B", "C"]),
  /** The best tier among the sources; weak: only secondary sources and one publisher. */
  tier: z.enum(["primary", "press", "secondary"]),
  weak: z.boolean(),
  review: z.array(z.enum(["date_conflict"])),
});
export type TimelineEventT = z.infer<typeof TimelineEvent>;

export const REJECT_RULES = ["url_not_seen", "fetch_failed", "quote_too_short", "quote_absent", "bad_date", "suppressed", "duplicate"] as const;
export const Rejected = z.object({ pass: z.string(), rule: z.enum(REJECT_RULES), detail: z.string(), candidate: Candidate });
export type RejectedT = z.infer<typeof Rejected>;

export const PassReceipt = z.object({
  pass: z.string(),
  classes: z.array(EventClass),
  status: z.enum(["done", "cached", "skipped_budget", "failed"]),
  queries: z.array(z.string()),
  searches: z.number().int(),
  fetches: z.number().int(),
  candidates: z.number().int(),
  usd: z.number(),
  model: z.string(),
  error: z.string().optional(),
  cacheFile: z.string().optional(),
});
export type PassReceiptT = z.infer<typeof PassReceipt>;

export const TimelineFile = z.object({
  schemaVersion: z.literal(TIMELINE_VERSION),
  host: z.string(),
  brand: z.string(),
  generatedAt: z.string(),
  entity: z.object({ resolved: z.boolean(), profile: z.enum(["public", "listed", "unlisted"]), note: z.string() }),
  budget: z.object({ maxUsd: z.number(), maxSearches: z.number(), spentUsd: z.number(), searches: z.number(), stoppedBy: z.enum(["none", "usd", "searches"]) }),
  sources: z.array(z.object({ name: z.string(), status: z.enum(["found", "silent", "not_run", "skipped"]), n: z.number().int(), reason: z.string().optional() })),
  passes: z.array(PassReceipt),
  events: z.array(TimelineEvent),
  rejected: z.array(Rejected),
});
export type TimelineFileT = z.infer<typeof TimelineFile>;
