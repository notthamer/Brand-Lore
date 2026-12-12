/** One row from the Wayback CDX index. */
export interface Capture {
  /** 14-digit archive timestamp, YYYYMMDDhhmmss (UTC). */
  timestamp: string;
  /** The URL the crawler fetched. */
  original: string;
  /** Hash of the captured HTML body. Identical digest means identical HTML. Empty on a capture resolved from a redirect row (the target's hash is unknown). */
  digest: string;
  /** HTTP status the crawler saw: 200, or 301/302/307/308 for a redirect row. Absent in caches written before statuses were kept (treat as 200). */
  status?: number;
  /** When this capture was reached by resolving a redirect row, the redirect row's timestamp. */
  via?: string;
}

export type Step = "monthly" | "quarterly" | "yearly";

export interface MonthPlan {
  /** YYYY-MM */
  month: string;
  /** Up to MAX_CANDIDATES captures, one per candidateKey (page digest, or day for a redirect row), closest to the 15th first. */
  candidates: Capture[];
  /** candidates[0], kept for summaries. */
  primary?: Capture;
  /** candidates[1], kept for summaries. */
  retry?: Capture;
  /** The address this month is read from when it is an earlier home (ingest/homes.ts), not the brand's domain. */
  host?: string;
}

export type BrokenReason =
  | "no_capture"
  /** The archive itself was unreachable or throttling. Transient: reruns retry it automatically. */
  | "archive_error"
  /** The raw archived HTML failed the cheap pre-check (error page, challenge page, tiny body). */
  | "precheck"
  | "nav_error"
  | "redirect_loop"
  | "redirect_offsite"
  /** A redirect capture whose target the archive never captured (or that leaves the archive). */
  | "redirect_unarchived"
  /** Playback landed on a capture more than REDIRECT_MAX_DRIFT_DAYS from the one requested. */
  | "redirect_drift"
  /** A vendor challenge page (Imperva, Akamai, PerimeterX, DataDome, Cloudflare) instead of the site. */
  | "bot_wall"
  | "http_error"
  | "wayback_error_page"
  | "blank_page"
  | "error_page"
  | "missing_css"
  | "unstyled";

export type CheckResult = { ok: true } | { ok: false; reason: BrokenReason; detail?: string };

/** Everything the renderer measured about one page load. Pure data so checks are testable. */
export interface RenderFacts {
  /** Set when navigation itself threw. Other fields are then best-effort or empty. */
  navError?: string;
  /** Status of the main document response, if any. */
  httpStatus?: number;
  /** Archive URL after redirects, e.g. https://web.archive.org/web/2019...if_/https://stripe.com/ */
  finalUrl: string;
  /** Timestamp of the capture we asked for; compared with finalUrl's to catch playback drifting to another month. */
  requestedTimestamp?: string;
  title: string;
  /** First couple of thousand characters of body text, for error-page sniffing. */
  bodyTextSample: string;
  /**
   * Script-weighted length of text that is really visible: element and ancestors opaque, displayed, with a box.
   * Han characters count 3, Kana and Hangul 2.5, everything else 1, so a Japanese hero is not "sparse".
   */
  visibleTextLength: number;
  /** Unweighted character count behind visibleTextLength. */
  visibleTextChars?: number;
  /** Script-weighted text in the first viewport that is really visible (opacity, visibility, display, box). */
  heroVisibleTextLength?: number;
  /** Unweighted character count behind heroVisibleTextLength. */
  heroVisibleTextChars?: number;
  /** Anchors with text whose box intersects the first viewport. A real page has dozens; an error page a couple. */
  viewportLinks?: number;
  /** The framework error selector that matched (.next-error-h1, .__nuxt-error-page, [class*=error-boundary]), if any. */
  frameworkError?: string;
  /** Rules across every readable stylesheet (link and style tags). Zero with no CSS means the page asked for no styling. */
  styleRuleCount?: number;
  /** Pre-CSS styling present: <font> tags or bgcolor attributes. Such a page is styled, in its way. */
  legacyStyling?: boolean;
  /** No stylesheet links, no rules, no legacy markup and nothing failed: a plain page by design, not a broken one. */
  plainStyling?: boolean;
  /** Dominant hero colour as #rrggbb (the commonest exact colour in the dominant 4-bit bucket; the bucket centre before 2026-10-31), the reference for placeholder-box judgement. */
  dominantColour?: string;
  /** innerText length minus what is really visible; large values mean hidden content. */
  hiddenTextLength?: number;
  /** Anchors with text, and how many still wear the browser's default link blue. */
  linkCount?: number;
  defaultLinkCount?: number;
  /** Inline-style hidden elements we un-hid before measuring (entrance animations that never ran). */
  animationsFinished?: number;
  /** <style> tags whose live CSSOM rules were written back before saving (CSS-in-JS otherwise saves empty). */
  cssomSerialised?: number;
  /** <link rel=stylesheet> elements in the DOM, excluding the archive's own _static ones. */
  stylesheetLinks: number;
  /** The page's own stylesheets that loaded; the archive's toolbar sheets are not the brand's and are not counted (they were before 2026-12-12). */
  cssOk: number;
  cssFailed: number;
  /** The archive's own toolbar sheets that loaded. Absent on records made before 2026-12-12, whose cssOk includes them. */
  cssArchive?: number;
  /** Up to ten of the stylesheet URLs that failed, for tuning the thresholds. */
  cssFailedUrls?: string[];
  /** Why each of cssFailedUrls failed, in the same order: the archive's status, or the network's word for it. */
  cssFailedWhy?: (number | string)[];
  /** Computed font-family on <body>. */
  bodyFontFamily: string;
  /** Fraction (0..1) of hero-screenshot pixels sharing the dominant colour. */
  uniformFraction: number;
  /** The wait for the first screen to finish arriving before the screenshots (ingest/settle.ts); absent on older renders. */
  settle?: { ms: number; imagesBroken: number; videosReady: boolean; stable: boolean };
  /** Largest group of same-sized, text-free, uniformly coloured boxes in the viewport: a loading skeleton leaves many. */
  placeholderBoxes?: number;
  /** Images at least 100 px square that actually loaded inside the viewport. */
  viewportImages?: number;
  /** The most prominent call-to-action in the viewport, as the browser computed it (legacy single pick). */
  ctaProbe?: CtaProbe;
  /** Up to eight opaque button-like elements in the viewport, unscored; the extract package ranks them. */
  ctaCandidates?: CtaCandidate[];
  /** Area-weighted radius buckets of button-like elements in the viewport (none, small, medium, large, full). */
  buttonRadii?: Record<string, number>;
  /** Modals and their backdrops hidden before the capture (welcome dialogs, cookie walls). */
  modalsHidden?: number;
  /** What the render saw move: sticky header, reveals, parallax, marquees, videos, tabs, tracks. Absent on months rendered before the probe (not measured, never "absent"). */
  motionProbe?: MotionProbe;
  /** Rendered size and computed paint of icon candidates. Absent on months rendered before the probe. */
  iconProbe?: IconProbe;
}

/** Shape version of the probes below; a reader that meets a higher version treats the probe as not measured. */
export const MOTION_PROBE_VERSION = 1;
export const ICON_PROBE_VERSION = 1;

/**
 * Raw measurements for the motion patterns the cache cannot show. The probe records, it never judges: thresholds
 * (pinned within 4 px, past 1.5 viewports, >= 8 px of translate, >= 25% of the viewport) live in extract/motion.ts.
 * Every list is capped by the renderer; `error` set means the probe threw and nothing below is to be trusted.
 */
export interface MotionProbe {
  version: typeof MOTION_PROBE_VERSION;
  /** The capture ran with prefers-reduced-motion: reduce, so a pattern the probe did not see is absent at medium confidence at most. */
  reducedMotion: boolean;
  viewport: { width: number; height: number };
  /** document scrollHeight when the scroll began, px. */
  scrollHeight: number;
  /** Scroll positions sampled, px from the top, in order (the lazy-load scroll loop's steps). */
  steps: number[];
  /** Transforms sampled twice, 250 ms apart, before the scroll: elements moving on time alone (marquees, tickers, spinners). */
  timeDriven: MotionProbeTimeSample[];
  /** The page header (header, [role=banner], or the first wide top-level bar) at each scroll step; null when none was found. */
  header: MotionProbeHeader | null;
  /** Elements whose translate changed across scroll steps, largest change first. */
  scrollTranslates: MotionProbeScrollSample[];
  /** Elements hidden (opacity < 0.1 or visibility hidden, with a box) below the first viewport, counted before finishAnimations un-hid them. */
  hiddenBelowFold: number;
  /** Elements that went from hidden to visible during the scroll. */
  revealedOnScroll: number;
  videos: MotionProbeVideo[];
  tabs: { tablists: number; visibleTabs: number; selected: number };
  /** Horizontal tracks: an element whose children overflow it sideways (carousels, sliders, logo rails). */
  tracks: MotionProbeTrack[];
  error?: string;
}

export interface MotionProbeTimeSample {
  tag: string;
  /** Translate change between the two samples, px. */
  dx: number;
  dy: number;
  /** Rendered box at the first sample, px. */
  width: number;
  height: number;
  /** Rotation or scale changed between the samples (a spinner or pulse, not a slide). */
  rotatesOrScales: boolean;
}

export interface MotionProbeHeader {
  /** tag plus id or role of the element measured, for the evidence line (never used by a rule). */
  label: string;
  /** Computed position at the first step (static, relative, sticky, fixed). */
  position: string;
  /** One entry per scroll step: where the header's box was in the viewport. */
  steps: { scrollY: number; top: number; left: number; width: number; height: number; visible: boolean }[];
}

export interface MotionProbeScrollSample {
  tag: string;
  /** Largest translate change across the scroll steps, px. */
  deltaPx: number;
  /** The same element also moved between the two time samples: its motion is not scroll-driven. */
  timeDriven: boolean;
}

export interface MotionProbeVideo {
  autoplay: boolean;
  muted: boolean;
  loop: boolean;
  /** Box at the top of the page, px; top is from the document top. */
  top: number;
  width: number;
  height: number;
  /** Share of the first viewport the video covers, 0..1. */
  viewportShare: number;
  hasPoster: boolean;
  playing: boolean;
}

export interface MotionProbeTrack {
  tag: string;
  /** Element children of the track, and how many of them sit wholly or partly outside its visible box sideways. */
  children: number;
  overflowing: number;
  scrollWidth: number;
  clientWidth: number;
  /** Distance of the track from the document top, px. */
  top: number;
}

/**
 * Rendered size and computed paint per icon candidate, read-only. `svgs[].index` is the element's position in
 * document.querySelectorAll("svg") of the live DOM just before page.content(), the same document order a parser
 * meets in page.html; extract/icons.ts joins by index and accepts the join only when `firstPath` agrees.
 */
export interface IconProbe {
  version: typeof ICON_PROBE_VERSION;
  /** <svg> elements in the DOM, so a capped `svgs` list is visible as such. */
  svgTotal: number;
  svgs: IconProbeSvg[];
  /** <img> elements rendered no larger than the icon box, with their intrinsic size (a 3D icon served large and shown small). */
  images: IconProbeImage[];
  /** <video> posters rendered no larger than the icon box. */
  posters: IconProbeImage[];
  /** Glyphs drawn by a font: elements or ::before/::after with private-use or single-glyph content, grouped by computed font family. */
  fontGlyphs: IconProbeFontGlyph[];
  error?: string;
}

export interface IconProbeSvg {
  index: number;
  width: number;
  height: number;
  visible: boolean;
  /** The first <path>'s d as the DOM holds it, whitespace collapsed, cut to 64 characters; "" when there is none. */
  firstPath: string;
  /** Distinct computed fill and stroke over the svg's shapes, up to four each ("none" included as such; a <line>, which has no interior, reads fill "none"). */
  fills: string[];
  strokes: string[];
  /** Computed stroke-width of the first stroked shape, px; null when nothing is stroked. */
  strokeWidth: number | null;
  /** Computed color on the svg (what currentColor resolves to). */
  color: string;
  inHeader: boolean;
  /** Inside an <a> or <button>. */
  inLink: boolean;
}

export interface IconProbeImage {
  /** Position among document.querySelectorAll("img") (or "video" for posters). */
  index: number;
  /** URL with any archive prefix stripped. */
  src: string;
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  alt: string;
  inHeader: boolean;
  inLink: boolean;
}

export interface IconProbeFontGlyph {
  /** First family of the computed font-family. */
  family: string;
  count: number;
  /** Distinct computed font sizes, px, ascending. */
  sizes: number[];
  /** How many of the glyphs came from ::before or ::after content. */
  pseudo: number;
}

export interface CtaProbe {
  text: string;
  backgroundColor: string;
  color: string;
  borderRadius: string;
  boxShadow: string;
  fontWeight: string;
  /** Rendered height in px; a radius of half the height or more is a pill whatever the number says. */
  height?: number;
}

/** One button-like element in the first viewport, measured and left unscored for the extract package. */
export interface CtaCandidate {
  text: string;
  /** href attribute with any archive prefix stripped; empty for a <button>. */
  href: string;
  className: string;
  /** type attribute (submit, button) or empty. */
  type: string;
  /** Rendered width x height in px. */
  area: number;
  /** Distance from the viewport top in px. */
  top: number;
  height: number;
  backgroundColor: string;
  color: string;
  borderRadius: string;
  boxShadow: string;
  fontWeight: string;
}

export interface Attempt {
  timestamp: string;
  digest: string;
  archiveUrl: string;
  /** skipped = the pre-check rejected the capture before any render. */
  result: "ok" | "broken" | "error" | "skipped";
  reason?: BrokenReason;
  detail?: string;
  ms: number;
  facts?: RenderFacts;
}

export interface SnapshotMeta {
  month: string;
  status: "ok" | "gap";
  reason?: BrokenReason;
  picked?: { timestamp: string; digest: string; archiveUrl: string };
  attempts: Attempt[];
  viewport: { width: number; height: number };
  renderedAt: string;
  /** On an archive_error gap: the distinct UTC days (YYYY-MM-DD) runs ended this month in archive trouble. */
  archiveErrorDays?: string[];
}

export interface GapEvidence {
  months: number;
  /** trouble: the archive was throttling or down when this capture was asked for, so it says nothing (never shown to the model). */
  before: { month: string; title: string; description: string; bytes: number; junk: boolean; trouble?: boolean };
  after: { month: string; title: string; description: string; bytes: number; junk: boolean; trouble?: boolean };
}

/** What the model saw that says the domain changed hands: a different brand in the titles, junk pages, or nothing. */
export type OwnerChangeEvidence = "different_brand_name" | "parked_or_junk" | "none";

export interface Identity {
  brandName: string;
  /** Where the name came from: the model's reading of the pages, or the domain's own word when the model gave no usable name. */
  nameSource?: "model" | "host";
  foundedYear: number | null;
  foundedSource: "unverified_model" | "unknown";
  /** Proposed first month of the current brand on this domain. */
  startMonth: string;
  startReason: string;
  confidence: "high" | "medium" | "low";
  previousOwner: boolean;
  previousOwnerUntil: string | null;
  /** Evidence behind a start later than the first capture. Absent in identities decided before the gate existed. */
  ownerChangeEvidence?: OwnerChangeEvidence;
  /** Another domain the brand lived on before this one, when the model or the page names it. */
  previousDomain: string | null;
  /** Month of the latest capture; a site that stopped being captured is probably dead or moved. */
  lastSeen: string;
  /** Fewer than four captured months: everything here is a guess. */
  sparse: boolean;
  /** Founding year the model recalled is later than the proposed start: the start wins, the conflict is shown. */
  foundedConflict: boolean;
  model: string;
  decidedAt: string;
  evidence: { latest: { month: string; title: string; description: string }; gaps: GapEvidence[]; timeline: { month: string; title: string }[]; captureMonths: number };
}

/** What `brandlore plan` computes before any rendering: the exact work and a quoted wait. */
export interface IngestPlan {
  url: string;
  host: string;
  /** Earlier homes read for months before the brand's move to this domain, with how many planned months each serves. */
  homes?: { host: string; from: string; until: string; months: number; redirectsHere: boolean; evidence: string; read: number }[];
  /** False when the Wayback Machine has no successful HTML capture of the host at all. */
  archived: boolean;
  /** Whether the live site answered a quick probe; separates a typo from a real but unarchived site. */
  live: "live" | "unreachable" | "unknown";
  /** Host the live site redirects to today when it is not the one asked for. */
  redirectsTo?: string;
  /** The input was a subdomain (docs., app.); it is treated as its own site. */
  subdomain?: boolean;
  /** The brand's history starts before the default window; pass this as --from for the full run. */
  truncatedFrom?: string;
  /** Months with at least one capture, across all time. */
  captureMonths: number;
  /** The window's daily captures were not looked up (plan --no-captures): no months to render are counted. */
  capturesSkipped?: true;
  identity?: Identity;
  from: string;
  to: string;
  step: Step;
  /** Which bounds came from defaults rather than the user. */
  defaulted: { from: boolean; to: boolean };
  /** Oldest successful HTML capture the archive holds for this host, if any. */
  firstCapture?: { timestamp: string; month: string };
  /** Every month in range at this step, with the captures picked for each. */
  monthPlans: MonthPlan[];
  months: number;
  withCapture: number;
  /** Months in range the archive never captured. Known gaps before rendering anything. */
  noCapture: string[];
  /** Months already rendered (or settled gaps) in the cache. */
  alreadyDone: number;
  toRender: number;
  perRenderMs: number;
  estimateSource: "measured" | "default";
  concurrency: number;
  estimateMs: number;
}

export interface IngestSummary {
  url: string;
  host: string;
  from: string;
  to: string;
  step: Step;
  firstCapture?: string;
  /** The quote given before the run, so the estimator can be checked against durationMs. */
  estimateMs?: number;
  months: number;
  ok: number;
  gaps: number;
  skipped: number;
  durationMs: number;
  perMonth: Record<string, { status: "ok" | "gap"; reason?: BrokenReason; timestamp?: string }>;
  /** False when the Wayback Machine has no capture of the host at all. */
  archived: boolean;
  /** Gaps a rerun will try again (archive trouble, or recorded before the month settled in the archive's index). */
  retryable: string[];
}
