/**
 * Stage 4 B1 output files under data/<host>/events/: pages/<month>.json, facts.json, lanes.json, candidates.json.
 * Every value here comes from the cached homepages and brand-history.json: no network, no model. Field names follow
 * docs/brand-history-contract.md §8 (boundaryRef, sources[]{name, silent}, readable k of n).
 */
import { z } from "zod";

export const EVENTS_VERSION = "events-v0";

const Month = z.string().regex(/^\d{4}-\d{2}$/);
const Ts = z.string().regex(/^\d{14}$/);
const Int = z.number().int();

export const VISIBILITIES = ["visible", "hidden_attr", "aria_hidden", "inert", "style_hidden"] as const;
export const Visibility = z.enum(VISIBILITIES);
export const ZONES = ["nav", "header", "footer", "main", "aside", "body"] as const;
export const Zone = z.enum(ZONES);
export const TEXT_SOURCES = ["visible", "sr_only", "alt", "aria_label", "title", "none"] as const;
export const TextSource = z.enum(TEXT_SOURCES);
export const FACT_KINDS = ["homepage_headline", "homepage_link", "homepage_link_text", "stack"] as const;
export const FactKind = z.enum(FACT_KINDS);
export const LINK_KINDS = ["homepage_link", "homepage_link_text"] as const;
export const STACK_KINDS = ["framework", "host", "face", "gtm"] as const;
export const StackKind = z.enum(STACK_KINDS);
/** Stack kinds that can be cited; GTM ids are a partial lane (page.html keeps no script src) and never citable. */
export const CITABLE_STACK_KINDS = ["framework", "host", "face"] as const;
export const RELATIONS = ["inside", "lead", "lag"] as const;
export const Relation = z.enum(RELATIONS);
/** Rules a listed rejection can carry. */
export const REJECT_RULES = ["outside_window", "returned", "run_not_held", "run_censored", "chip_restated", "headline_unavailable"] as const;
export const RejectRule = z.enum(REJECT_RULES);
/** Rules that are counted per window, never listed. */
export const COUNTED_RULES = ["seen_before", "warmup"] as const;

export const PageLink = z.object({
  /** The full original URL, archive prefix removed. */
  url: z.string(),
  /** The URL key novelty is decided on. */
  key: z.string(),
  host: z.string(),
  self: z.boolean(),
  /** Verbatim: entities decoded, whitespace collapsed. */
  claim: z.string(),
  textKey: z.string(),
  textSource: TextSource,
  flags: z.array(z.string()),
  visibility: Visibility,
  zone: Zone,
  lang: z.string().nullable(),
  tag: z.enum(["a", "area", "svg:a"]),
  /** Occurrences of this (key, textKey) pair on the page. */
  count: Int,
});

const Source = z.object({ type: z.string(), file: z.string(), zone: Zone.optional() });

export const StackItem = z.object({
  key: z.string(),
  kind: StackKind,
  id: z.string(),
  claim: z.string(),
  target: z.string().nullable(),
  /** Null when the item has no domain (a framework, a data: URI face). */
  self: z.boolean().nullable(),
  source: Source,
});

export const PageFile = z.object({
  schemaVersion: z.literal(EVENTS_VERSION),
  month: Month,
  ts: Ts,
  archiveUrl: z.string().nullable(),
  suspect: z.boolean(),
  headlineKey: z.string().nullable(),
  links: z.array(PageLink),
  stack: z.array(StackItem),
});

export const Fact = z.object({
  id: z.string().regex(/^f:\d{4}-\d{2}:[a-z_]+:[0-9a-f]{8}$/),
  kind: FactKind,
  stackKind: StackKind.optional(),
  /** The novelty key: URL key, headline key or stack item key. */
  key: z.string(),
  claim: z.string(),
  textKey: z.string(),
  month: Month,
  ts: Ts,
  archiveUrl: z.string().nullable(),
  target: z.string().nullable(),
  self: z.boolean().nullable(),
  source: Source,
  visibility: Visibility.nullable(),
  textSource: TextSource.optional(),
  lang: z.string().nullable(),
  provenance: z.literal("rendered_unchecked"),
  flags: z.array(z.string()),
  /** The last non-suspect readable capture before the first sighting (the key was absent there). */
  after: Ts.nullable(),
  /** Months of the series the key is present in. */
  sightings: Int,
  lastMonth: Month,
  /** On a fact first seen in a suspect month: the first non-suspect month the key is present in. */
  firstNonSuspect: z.object({ month: Month, ts: Ts }).nullable().optional(),
});

export const LaneRun = z.object({
  first: Month, firstTs: Ts, last: Month, lastTs: Ts,
  sightings: Int, held: z.boolean(), censored: z.boolean(),
  /** The run comes after the item's first held run (earlier unheld runs do not count). */
  returned: z.boolean(),
  index: Int,
  /** Null for GTM (lane-only) and for runs that start in the series' first month (warm-up). */
  factId: z.string().nullable(),
});

export const Lane = z.object({
  key: z.string(), kind: StackKind, claim: z.string(),
  citable: z.boolean(),
  /** GTM ids: page.html keeps no script src, so the lane is partial and an absence ends nothing. */
  partial: z.boolean(),
  runs: z.array(LaneRun),
});

export const Range = z.object({ from: z.string(), to: z.string(), days: z.number() });
export const WindowJson = z.object({
  prevMonth: Month, firstMonth: Month, tsPrev: Ts, tsFirst: Ts,
  /** C = (tsPrev, tsFirst]. */
  core: Range,
  /** S = C ± 91 days, the same half-open convention. */
  search: Range,
});

export const Candidate = z.object({
  factId: z.string(),
  kind: FactKind,
  stackKind: StackKind.optional(),
  claim: z.string(),
  key: z.string(),
  month: Month,
  ts: Ts,
  target: z.string().nullable(),
  relation: Relation,
  gapDays: z.number(),
  edgeDays: z.number(),
  nearEdge: z.boolean(),
  visibility: Visibility.nullable(),
  zone: Zone.nullable(),
  self: z.boolean().nullable(),
  sightings: Int,
  flags: z.array(z.string()),
  firstNonSuspect: z.object({ month: Month, ts: Ts }).nullable().optional(),
  provenance: z.literal("rendered_unchecked"),
});

export const Rejection = z.object({
  factId: z.string(),
  kind: FactKind,
  stackKind: StackKind.optional(),
  rule: RejectRule,
  claim: z.string(),
  month: Month,
  ts: Ts,
  edgeDays: z.number().optional(),
  nearEdge: z.boolean().optional(),
});

const KindCounts = z.object({ homepage_headline: Int, homepage_link: Int, homepage_link_text: Int, stack: Int });
const VisibilityCounts = z.object({ visible: Int, hidden_attr: Int, aria_hidden: Int, inert: Int, style_hidden: Int });

export const WindowCandidates = z.object({
  sources: z.array(z.object({ name: z.string(), silent: z.boolean(), available: z.boolean() })),
  candidates: z.array(Candidate),
  counts: z.object({
    byKind: KindCounts,
    byVisibility: z.object({ homepage_link: VisibilityCounts, homepage_link_text: VisibilityCounts }),
    stackByKind: z.object({ framework: Int, host: Int, face: Int }),
  }),
  rejected: z.array(Rejection),
  rejectedCounts: z.object({
    byRule: z.object({ outside_window: Int, returned: Int, run_not_held: Int, run_censored: Int, chip_restated: Int, headline_unavailable: Int }),
    seen_before: KindCounts,
    warmup: KindCounts,
  }),
});

const FaceSide = z.object({ month: Month, heading: z.string().nullable(), body: z.string().nullable() });
export const WindowExtrasJson = z.object({ faces: z.object({ start: FaceSide, end: FaceSide }), headlinesAvailable: z.boolean() });

export const BoundaryEvents = z.object({
  id: z.string(),
  boundaryRef: z.object({ prevMonth: Month, firstMonth: Month, tsPrev: Ts.nullable(), tsFirst: Ts.nullable(), detectedAt: z.string() }),
  status: z.enum(["ok", "no_window"]),
  window: WindowJson.nullable(),
  readable: z.object({ core: z.object({ k: Int, n: Int }), search: z.object({ k: Int, n: Int }) }).nullable(),
  extras: WindowExtrasJson.nullable(),
  result: WindowCandidates.nullable(),
});

export const IdentityRename = z.object({
  kind: z.literal("identity_rename"),
  host: z.string(),
  handoffTs: Ts.nullable(),
  /** B1 never dates a rename (B3 does). */
  undated: z.literal(true),
  model: z.string(),
  decidedAt: z.string().nullable(),
});

export const CandidatesFile = z.object({
  schemaVersion: z.literal(EVENTS_VERSION),
  host: z.string(),
  generatedAt: z.string(),
  inputsHash: z.string(),
  brandHistory: z.object({ detectedAt: z.string(), inputsHash: z.string() }),
  monthSet: z.object({
    months: Int, first: Month.nullable(), last: Month.nullable(),
    suspect: z.array(Month),
    /** Readable months (ok or suspect) without a picked timestamp: skipped. */
    skippedNoTs: z.array(Month),
  }),
  identityRename: IdentityRename.nullable(),
  boundaries: z.array(BoundaryEvents),
});

export const FactsFile = z.object({ schemaVersion: z.literal(EVENTS_VERSION), host: z.string(), generatedAt: z.string(), inputsHash: z.string(), facts: z.array(Fact) });
export const LanesFile = z.object({
  schemaVersion: z.literal(EVENTS_VERSION), host: z.string(), generatedAt: z.string(), inputsHash: z.string(),
  months: z.array(z.object({ month: Month, ts: Ts, suspect: z.boolean(), cssFlagged: z.boolean() })),
  lanes: z.array(Lane),
});

export type PageLinkT = z.infer<typeof PageLink>;
export type StackItemT = z.infer<typeof StackItem>;
export type PageFileT = z.infer<typeof PageFile>;
export type FactT = z.infer<typeof Fact>;
export type LaneT = z.infer<typeof Lane>;
export type LaneRunT = z.infer<typeof LaneRun>;
export type CandidateT = z.infer<typeof Candidate>;
export type RejectionT = z.infer<typeof Rejection>;
export type WindowCandidatesT = z.infer<typeof WindowCandidates>;
export type BoundaryEventsT = z.infer<typeof BoundaryEvents>;
export type CandidatesFileT = z.infer<typeof CandidatesFile>;
export type VisibilityT = z.infer<typeof Visibility>;
export type ZoneT = z.infer<typeof Zone>;
export type TextSourceT = z.infer<typeof TextSource>;
export type FactKindT = z.infer<typeof FactKind>;
export type StackKindT = z.infer<typeof StackKind>;
export type RelationT = z.infer<typeof Relation>;
export type RejectRuleT = z.infer<typeof RejectRule>;
export type WindowExtrasT = z.infer<typeof WindowExtrasJson>;
