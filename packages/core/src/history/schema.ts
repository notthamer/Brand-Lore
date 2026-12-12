/**
 * brand-history.json v0: the one file the web app reads (docs/brand-history-contract.md). Frozen: later stages add
 * fields, never rename or remove one. Dates are UTC, months YYYY-MM, capture timestamps 14-digit strings. The JSON
 * Schema in schema/brand-history.v0.schema.json is generated from this file (writeJsonSchema) and committed.
 */
import { z } from "zod";
import { TimelineEvent } from "../timeline/schema.js";

export const HISTORY_VERSION = "brand-history-v0";
/** The reading label when a record kept no model id: never guessed from the current default. */
export const MODEL_NOT_RECORDED = "Claude (model not recorded)";

const Month = z.string().regex(/^\d{4}-\d{2}$/);
const Ts = z.string().regex(/^\d{14}$/);
const Hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const Model = z.string().min(1);
const Components = z.record(z.string(), z.number());
const NotRun = z.object({ status: z.literal("not_run") });

export const CaptureState = z.enum(["ok", "gap", "suspect", "unsampled", "prologue", "outside"]);
export const TokenState = z.enum(["measured", "reused", "none"]);
export const RoleSource = z.enum(["rule", "token", "style_pass"]);
export const ROLES = ["primary", "cta", "accent", "surface", "text"] as const;
export const Role = z.enum(ROLES);
export const StepName = z.enum(["monthly", "quarterly", "yearly", "irregular", "none"]);

export const Chip = z.object({ component: z.string(), before: z.string(), after: z.string(), contribution: z.number(), deltaE: z.number().optional() });
export const Kept = z.object({ component: z.string(), value: z.string(), deltaE: z.number().optional() });

const Face = z.object({
  key: z.string(),
  displayName: z.string(),
  fileStem: z.string().nullable(),
  /** False when the family is a hashed build name: the type lane shows "name match only" and never a face change. */
  resolved: z.boolean(),
  classification: z.string().optional(),
});

export const MonthRecord = z.object({
  month: Month,
  capture: CaptureState,
  tokens: TokenState,
  gapReason: z.string().optional(),
  /** From retryableGap: a rerun of ingest tries this month again. Present on gap months only. */
  retryable: z.boolean().optional(),
  retryReason: z.enum(["archive_error", "unsettled"]).optional(),
  /** Advisory only, never a state: the render left this many placeholder boxes (at or above the skeleton threshold). */
  partialLoad: z.object({ placeholderBoxes: z.number() }).optional(),
  /** The era this slot belongs to (its start), or null for gap, suspect, prologue, outside, band slots and slots before the first or after the last readable month. */
  inEra: Month.nullable(),
  /** The break whose band holds this slot (the months strictly between the last readable month before it and the first after). */
  inBand: z.string().nullable(),
  /** The month is one of the token months its era's representative was taken over. */
  inRepresentative: z.boolean(),
  ts: Ts.optional(),
  renderedAt: z.string().optional(),
  reusedFrom: Month.optional(),
  degraded: z.array(z.string()).optional(),
  hasReference: z.boolean(),
  coherence: z.object({ maxStylesheetDriftDays: z.number().nullable(), stylesheets: z.number(), incoherent: z.boolean() }).optional(),
  damage: z.object({ links: z.number(), failed: z.number(), damaged: z.boolean() }).optional(),
  roles: z.object({ primary: Hex, cta: Hex.optional(), accent: Hex, surface: Hex, text: Hex }).optional(),
  primaryConfidence: z.string().optional(),
  /** The primary was inherited from both neighbours (smoothPrimaries), as detection reads it. */
  primarySmoothed: z.boolean().optional(),
  roleSource: z.record(z.string(), RoleSource).optional(),
  rolesBeforeStylePass: z.record(z.string(), Hex).optional(),
  /** The model behind every role marked style_pass and the style keywords, as the extraction record names it. */
  reading: z.object({ model: Model }).optional(),
  palette: z.array(z.object({ hex: Hex, share: z.number().nullable() })).max(6).optional(),
  faces: z.object({ heading: Face, body: Face }).optional(),
  radius: z.string().optional(),
  radiusPx: z.number().nullable().optional(),
  depth: z.number().optional(),
  motion: z.object({ tempoBucket: z.string().nullable(), easing: z.string().nullable(), measured: z.boolean() }).nullable().optional(),
  icons: z.object({ format: z.string().nullable(), measured: z.boolean() }).nullable().optional(),
  style: z.object({ class: z.string().nullable(), keywords: z.array(z.string()) }).optional(),
  logo: z.object({ tier: z.string().nullable(), hash: z.string().nullable(), file: z.string().nullable(), captured: z.boolean() }).optional(),
  heroHash: z.string().optional(),
  markerRefs: z.array(z.string()),
  score: z.number().optional(),
  components: Components.optional(),
  assets: z.object({ hero: z.boolean(), full: z.boolean(), fullHeight: z.number().optional(), fullCapped: z.boolean().optional(), dominant: z.string().optional() }).optional(),
});

const Voice = z.looseObject({ tone: z.array(z.string()), person: z.string(), audience: z.string(), one_line: z.string() });

export const EraRecord = z.object({
  /** Company timeline: event ids dated inside the era (additive). */
  during: z.array(z.string()).optional(),
  id: z.string(),
  number: z.number().int(),
  start: Month,
  /** The last readable month of the era. */
  end: Month,
  /** The last month eras.json lists for the era. */
  lastListedMonth: Month,
  /** The era's months in detection's series that are readable: the months its representative is taken over. */
  months: z.array(Month),
  monthsUsed: z.object({
    renders: z.number().int(), measured: z.number().int(), reused: z.number().int(), imageOnly: z.number().int(),
    /** Renders flagged suspect: counted in renders, never in measured, reused or imageOnly. */
    suspect: z.number().int(),
    gaps: z.number().int(), unsampled: z.number().int(), calendar: z.number().int(),
  }),
  durationToNextMonths: z.number().int().nullable(),
  firstTs: Ts.nullable(),
  lastTs: Ts.nullable(),
  plateMonth: Month.nullable(),
  changeType: z.string().nullable(),
  confidence: z.string().nullable(),
  representative: z.object({
    tokens: z.looseObject({ colors: z.looseObject({ primary: Hex, accent: Hex, surface: Hex, text: Hex }) }),
    spread: z.record(z.string(), z.object({ share: z.number(), distinct: z.number().int() })),
    basis: z.object({ weighting: z.literal("by month"), months: z.number().int() }),
    evidenceBy: z.record(z.string(), z.object({ month: Month, rule: z.enum(["rule", "token", "style_pass", "smoothed"]), evidence: z.string().optional() })),
    /** The style-pass model behind the representative's keywords and any style_pass role. */
    reading: z.object({ model: Model }).nullable(),
  }).nullable(), // null when the era holds no readable token month
  reading: z.object({
    model: Model,
    abstained: z.boolean(),
    voice: Voice,
    voiceBasis: z.string().nullable(),
    /** Null when either side abstained. */
    voiceDrift: z.looseObject({}).nullable(),
  }).nullable(),
  insights: z.looseObject({}).nullable(),
  caveats: z.array(z.object({ kind: z.enum(["capped", "wallNotDetected"]), field: z.string(), detail: z.string() })),
  titleDraft: z.object({
    text: z.string().nullable(),
    month: Month.nullable(),
    rule: z.enum(["opening", "modal", "title_tag", "none"]),
    continued: z.boolean(),
    /** Not yet checked against the raw archived HTML or for campaigns beyond the transients: Stage 4 does that. */
    checked: z.literal(false),
  }),
});

const OpenedByRule = z.enum(["total", "hero", "logo_colour"]);

const Verdict = z.looseObject({ verdict: z.string(), layout: z.string().nullable(), confidence: z.string(), note: z.string() });

export const BoundaryRecord = z.object({
  /** Company timeline: at most 2 events in the search window, inside or leading the core window, never after; never a cause (additive). */
  alsoAtTheTime: z.array(z.object({ eventId: z.string(), relation: z.enum(["inside", "lead"]), gapDays: z.number() })).max(2).optional(),
  id: z.string(),
  eraStart: Month,
  number: z.number().int(),
  prevMonth: Month,
  firstMonth: Month,
  baseMonth: Month,
  /** The pair the chips, contributions and the Then image describe. */
  thenMonth: Month,
  nowMonth: Month,
  /** The picked captures of prevMonth and firstMonth: the core window is (tsPrev, tsFirst]. */
  tsPrev: Ts.nullable(),
  tsFirst: Ts.nullable(),
  days: z.number().nullable(),
  band: z.object({ months: z.array(Month) }),
  /** The Now side's unreadable captures, walking forward from firstMonth to the first readable one (the band's are in `unreadable`). */
  skipped: z.array(z.object({ month: Month, capture: CaptureState, reason: z.string() })),
  /** Months from firstMonth to the first readable capture at or after it: 0 when firstMonth is readable, null when none follows. */
  afterReadableLagMonths: z.number().int().nullable(),
  /** Unreadable captures inside the band, of the captures there. */
  unreadable: z.object({ k: z.number().int(), n: z.number().int() }),
  between: z.tuple([Month, Month]).nullable(),
  openingScore: z.number(),
  openedBy: z.string().nullable(),
  margin: z.number().nullable(),
  openingComponents: Components,
  changeType: z.string().nullable(),
  /** The weighted total of base → the month after firstMonth (the pair the sustain rule re-tests); confidenceParts.sustained names the rule. */
  sustainedScore: z.number().nullable(),
  seenKind: z.enum(["rebrand", "redesign", "refresh", "ownership_change"]).nullable(),
  kindsDisagree: z.boolean(),
  chips: z.array(Chip),
  kept: z.array(Kept),
  signatureChanges: z.array(z.looseObject({ field: z.string(), before: z.string(), after: z.string() })),
  signatureLabels: z.looseObject({}).nullable(),
  reading: z.object({ model: Model, verdict: Verdict }).nullable(),
  pairSeen: z.object({ then: Month, now: Month, thenReadable: z.boolean(), nowReadable: z.boolean() }).nullable(),
  /** The verdict compared an unreadable side: shown struck, "not evidence". */
  verdictStruck: z.boolean(),
  confirmation: z.looseObject({ status: z.string() }).nullable(),
  confidence: z.string().nullable(),
  confidenceParts: z.object({
    /** The value the opening rule tested against its own cutoff: value - threshold = margin. */
    score: z.object({ rule: OpenedByRule.nullable(), value: z.number(), threshold: z.number().nullable() }),
    margin: z.number().nullable(),
    vision: z.object({ verdict: z.string(), confidence: z.string(), struck: z.boolean() }).nullable(),
    /** The sustain re-test on base → the next month: the rule it passed (else the opening rule), its value against the scaled cutoff, and the total. */
    sustained: z.object({ checked: z.boolean(), rule: OpenedByRule.nullable(), value: z.number().nullable(), threshold: z.number().nullable(), total: z.number().nullable() }),
    readability: z.object({ thenReadable: z.boolean(), nowReadable: z.boolean(), afterReadableLagMonths: z.number().int().nullable() }),
    confirmation: z.string().nullable(),
  }),
  provisional: z.boolean(),
  suspectCapture: z.boolean(),
  ownerChange: z.boolean(),
  why: NotRun,
});

const TransientKind = z.enum(["reverted", "campaign", "vision_same", "logo_not_seen_again"]);

export const SurvivalTrack = z.object({
  trackId: z.string().regex(/^t:(colour|face):[a-z0-9-]+$/),
  kind: z.enum(["colour", "face"]),
  /** The role the track played most; `roles` lists every role it played. */
  role: z.string(),
  roles: z.array(z.string()),
  pool: z.enum(["brand", "surface", "text", "heading"]),
  shades: z.array(z.object({ hex: Hex, from: Month, to: Month })),
  face: z.object({ key: z.string(), displayName: z.string(), basis: z.enum(["file", "name"]) }).optional(),
  since: Month,
  until: Month,
  eras: z.object({ n: z.number().int(), of: z.number().int() }),
  eraStarts: z.array(Month),
  neutral: z.boolean(),
  /** Another track that holds the same colour in the same eras (a role alias). */
  alias: z.string().nullable(),
  /** Reaches the last era. */
  heirloom: z.boolean(),
  /** The one track to show first: the longest chromatic heirloom, a neutral only when no chromatic chain exists. */
  headline: z.boolean(),
  /** A link in the chain rests on the hue guard, a rule motivated by one development brand. */
  provisional: z.boolean(),
});

export const BrandHistoryV0 = z.object({
  schemaVersion: z.literal(HISTORY_VERSION),
  generatedAt: z.string(),
  inputsHash: z.string(),
  coreVersion: z.string(),
  /** Not recorded by the renderer today. */
  rendererRevision: z.string().nullable(),
  provider: z.string(),
  host: z.string(),
  url: z.string(),
  detectedAt: z.string(),
  step: z.string(),
  weights: Components,
  thresholds: Components,
  paths: z.record(z.string(), z.string()),
  brand: z.object({
    host: z.string(),
    brandName: z.string().nullable(),
    lastSeen: Month.nullable(),
    sparse: z.boolean().nullable(),
    /** The identity step's reading: brand start, owner and start reason are the model's decisions. */
    reading: z.object({
      model: Model,
      decidedAt: z.string().nullable(),
      startMonth: Month,
      startReason: z.string(),
      confidence: z.string(),
      previousOwner: z.object({ until: Month.nullable(), evidence: z.string().nullable() }).nullable(),
      previousDomain: z.object({ host: z.string(), handoffTs: Ts.nullable() }).nullable(),
    }).nullable(),
    /** Only with a verified source; never from the model's recall. */
    foundedYear: z.number().int().nullable(),
    foundedSource: z.string().nullable(),
    window: z.object({
      from: Month, to: Month,
      /** Whether the bounds were defaults: not saved by ingest today, so null. */
      defaulted: z.object({ from: z.boolean(), to: z.boolean() }).nullable(),
      truncatedFrom: Month.nullable(),
    }),
    prologue: z.array(z.object({ month: Month, quote: z.string(), archiveUrl: z.string().nullable() })),
    /** The owner change detect confirmed in the pages (a persisting different site, medium or high): the story starts
     *  at `from`, the previous owner's last page read is `lastPrevious`. Measured, unlike reading.previousOwner. */
    ownerChange: z.object({ from: Month, lastPrevious: Month }).nullable().optional(),
  }),
  archive: z.object({
    firstCapture: z.object({ ts: Ts, url: z.string() }).nullable(),
    monthsEverCaptured: z.number().int().nullable(),
    /** captures = capture days in cdx.json (one row per day), distinct = distinct page digests among them. */
    perMonth: z.array(z.object({ month: Month, captures: z.number().int(), distinct: z.number().int() })),
    cdxFetchedAt: z.string().nullable(),
    historyFetchedAt: z.string().nullable(),
  }),
  resolution: z.array(z.object({ from: Month, to: Month, screenshotStep: StepName, tokenStep: StepName })),
  months: z.array(MonthRecord),
  eras: z.array(EraRecord),
  boundaries: z.array(BoundaryRecord),
  markers: z.object({
    transients: z.array(z.object({ id: z.string(), month: Month, kinds: z.array(TransientKind), measuredAt: Month, score: z.number(), chips: z.array(Chip), reason: z.string() })),
    minor: z.array(z.object({
      id: z.string(), month: Month, score: z.number(), chips: z.array(Chip), openedBy: z.string().nullable(),
      suspectCapture: z.boolean(), boundary: Month.nullable(), unconfirmed: z.boolean(),
      /** A code-written note (no verdict), e.g. an unconfirmed hero move. */
      note: z.string().nullable(),
      reading: z.object({ model: Model, verdict: z.string(), layout: z.string().nullable(), confidence: z.string().nullable(), brokenSide: z.string().nullable(), note: z.string() }).nullable(),
    })),
    repositionings: z.array(z.object({ id: z.string(), month: Month, before: z.string(), after: z.string(), overlap: z.number(), atBoundary: z.boolean() })),
    broken: z.array(z.object({ id: z.string(), month: Month, side: z.string(), boundary: Month, suspectCapture: z.boolean(), reading: z.object({ model: Model, note: z.string() }) })),
  }),
  /** Kept for compatibility; never drawn. */
  dna: z.object({ strict: z.object({ colors: z.array(z.string()), fonts: z.array(z.string()) }), drawn: z.literal(false) }),
  survival: z.array(SurvivalTrack),
  cadence: z.object({
    intervals: z.array(z.number().int()),
    n: z.number().int(),
    breaks: z.array(Month),
    /** The latest readable month in the file, never today's date. */
    now: Month.nullable(),
    monthsSinceLastBreak: z.number().int().nullable(),
    biggestBreak: z.object({ start: Month, score: z.number(), margin: z.number().nullable() }).nullable(),
  }),
  quality: z.object({
    confirmation: z.object({ requested: z.number().int(), judged: z.number().int(), failed: z.number().int() }),
    partial: z.boolean(),
    cost: z.object({ usd: z.number(), calls: z.number().int() }),
    droppedMarkers: z.array(z.object({ kind: z.string(), month: Month, capture: CaptureState })),
    referenceAgreement: z.object({ reference: z.string(), meanScore: z.number().nullable(), months: z.array(z.object({ month: Month, score: z.number() })) }).nullable(),
    excludedMonths: z.array(z.object({ month: Month, reason: z.string() })),
    noBase: z.array(Month),
    headlines: z.looseObject({ status: z.string() }),
    method: z.record(z.string(), z.union([z.string(), z.number()])),
  }),
  next: NotRun,
  lore: NotRun,
  /** Company timeline (additive): verified events, those before the first era, and the receipts of what was searched. */
  events: z.array(TimelineEvent).optional(),
  company: z.object({
    profile: z.enum(["public", "listed", "unlisted"]), resolved: z.boolean(), generatedAt: z.string(),
    prologue: z.array(z.string()), unplaced: z.array(z.string()),
    sources: z.array(z.object({ name: z.string(), status: z.enum(["found", "silent", "not_run", "skipped"]), n: z.number().int(), reason: z.string().optional() })),
    searched: z.array(z.object({ pass: z.string(), classes: z.array(z.string()), status: z.string(), queries: z.array(z.string()) })),
    rejected: z.number().int(), spendUsd: z.number(),
  }).optional(),
});

export const CopyRow = z.object({
  month: Month,
  headline: z.string(),
  subhead: z.string(),
  title: z.string(),
  titleKey: z.string(),
  /** Folded: a later headline that only grew a suffix keeps the earlier key. */
  headlineKey: z.string(),
  copyProvenance: z.literal("rendered_unchecked"),
});
export const CopyFile = z.object({ schemaVersion: z.literal(HISTORY_VERSION), months: z.array(CopyRow) });
export const CaptureRow = z.object({ ts: Ts, digest: z.string(), status: z.number().int().optional() });

export type BrandHistory = z.infer<typeof BrandHistoryV0>;
export type MonthRecordT = z.infer<typeof MonthRecord>;
export type EraRecordT = z.infer<typeof EraRecord>;
export type BoundaryRecordT = z.infer<typeof BoundaryRecord>;
export type SurvivalTrackT = z.infer<typeof SurvivalTrack>;
export type CopyRowT = z.infer<typeof CopyRow>;
export type CaptureRowT = z.infer<typeof CaptureRow>;
export type ChipT = z.infer<typeof Chip>;
export type CaptureStateT = z.infer<typeof CaptureState>;
export type RoleSourceT = z.infer<typeof RoleSource>;

/** The committed JSON Schema, generated from the zod schema; input mode leaves objects open, so additive fields stay valid. */
export function historyJsonSchema(): Record<string, unknown> {
  return { title: "brand-history.json v0", ...z.toJSONSchema(BrandHistoryV0, { io: "input" }) } as Record<string, unknown>;
}
