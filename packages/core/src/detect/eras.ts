import { deltaE, fontKey, isNeutral, type BrandSystem } from "../extract/schema.js";
import { pairScore, topChanges, WEIGHTS, type Chip, type Component, type PairScore } from "./score.js";

export type LogoTier = "markup" | "bytes" | "favicon";
/**
 * Logo identity by tier (#107). markup: a hash of the SVG geometry; bytes: a hash of a raster file plus its normalised
 * source URL; favicon: a favicon stood in for the logo and never counts as one. Two months compare only inside one tier.
 */
export interface LogoIdentity { tier: LogoTier; hash: string; source?: string }

export interface MonthBrand {
  month: string;
  brand: BrandSystem;
  heroHash?: string;
  /** Legacy: one hash of the logo file, compared directly when `logo` is absent on both sides. */
  logoHash?: string;
  logo?: LogoIdentity;
  /** The hero headline, for repositioning markers (copy moved, visuals did not). */
  headline?: string;
  reusedFrom?: string;
}

export interface Repositioning { month: string; before: string; after: string; wordOverlap: number }

export const THRESHOLDS = {
  /** Pair score at or above which a month opens a candidate boundary. */
  boundary: 0.30,
  /** The change must still be there one snapshot later, at this fraction of the boundary score. */
  sustain: 0.8,
  /**
   * A near-total change of the viewport (hero dHash) is a candidate even when the tokens barely moved:
   * a layout redesign keeps the palette and type but is still a new era (vercel.com 2026-07). Promo
   * takeovers also move the hero, and the sustain rule is what filters those out.
   */
  heroOnly: 0.85,
  /** A month whose hero is this far from the base without opening a boundary is an outlier (takeover, splash) and does not become the new base. */
  outlierHero: 0.7,
  /**
   * Non-hero score under which a month's tokens are quiet (#7). A far-off hero on quiet tokens is a new photo in the
   * same design, not a takeover, so the month may still become the base, but only when the next snapshot keeps that
   * hero (#22); a takeover moves tokens as well as pixels, and a one-off far hero is not a new base.
   */
  quietTokens: 0.03,
  /** Logo-plus-colour rule (#8): a changed logo together with a primary move at or above this opens a candidate on its own. */
  logoColourPrimary: 0.5,
  /** Below this pair score a "refreshed" verdict does not count as agreeing with the boundary (confidence label). */
  VISION_AGREE_MIN: 0.45,
  /**
   * Pair score at or above which the two screenshots are compared. Measurements only propose a change; the pictures
   * decide it, so the bar to ask is lower than `boundary`, and what they do not support is a minor marker.
   */
  ask: 0.24,
  /** The same for a first screen that moved on quiet measurements: from here the pictures are asked, from `heroOnly` the change is a candidate without them. */
  askHero: 0.7,
  /** A "refreshed" verdict on a layout that was not redesigned opens an era only at or above this pair score. */
  REFRESH_STANDS_MIN: 0.40,
  /** Share of consecutive headline pairs allowed to change before the h1 is judged not to be a headline (#106). */
  headlineSignalMax: 0.5,
  /** The headline churn rule needs at least this many comparable pairs; shorter series keep their markers. */
  headlineMinPairs: 4,
};

/** Which rule opened a boundary: the weighted total, the hero hash alone, or a changed logo with a primary move. */
export type OpenedBy = "total" | "hero" | "logo_colour";

type RuleThresholds = Pick<typeof THRESHOLDS, "boundary" | "heroOnly" | "logoColourPrimary">;

/** The number each rule tests: the weighted total, the hero component, or the primary component (the logo must also have moved). */
export const ruleValue = (s: PairScore, by: OpenedBy): number => (by === "total" ? s.total : by === "hero" ? s.components.hero : s.components.primary);
/** The cutoff each rule tests its value against, before any `sustain` scaling. */
export const ruleThreshold = (t: RuleThresholds, by: OpenedBy): number => (by === "total" ? t.boundary : by === "hero" ? t.heroOnly : t.logoColourPrimary);

/** The first rule a pair passes at `k` times the thresholds, in detection's order, or undefined. */
export function opensBy(s: PairScore, t: RuleThresholds, k = 1): OpenedBy | undefined {
  return s.total >= t.boundary * k ? "total"
    : s.components.hero >= t.heroOnly * k ? "hero"
      : s.components.logo >= 1 && s.components.primary >= t.logoColourPrimary * k ? "logo_colour"
        : undefined;
}

export type ChangeType = "rebrand" | "redesign" | "refresh" | "repositioning" | "campaign" | "ownership_change";

export interface Era {
  id: number;
  start: string;
  end: string;
  months: string[];
  representative: BrandSystem;
  openingScore: number;
  changes: Chip[];
  changeType?: ChangeType;
  /** When the boundary falls inside unrendered months: [first missing month, first rendered month]. */
  between?: [string, string];
  /** True when the opening boundary is the last month and could not be checked for persistence. */
  provisional?: boolean;
  openedBy?: OpenedBy;
  /** Distance above the opening rule's cutoff at detection time (score minus threshold); small values are marginal boundaries. */
  margin?: number;
  /** The component scores of the opening pair (base month against the first month of the era). */
  openingComponents?: Record<Component, number>;
  /**
   * The month the opening score was measured against: the last stable month before the boundary. It differs from
   * prevMonth when the month just before the boundary was a blip (a transient, a campaign month or a month kept off the
   * base). Chips are measured on this pair, so they agree with the score.
   */
  baseMonth?: string;
  /** The last series month before the era starts (the vision check's before side). */
  prevMonth?: string;
}

export interface Transient { month: string; score: number; changes: Chip[]; reason: string }

export interface ErasResult {
  thresholds: typeof THRESHOLDS;
  series: { month: string; score: number; components: Record<Component, number> }[];
  eras: Era[];
  transients: Transient[];
  /** Headline changes, whether or not the visual system moved with them. Those without a boundary are pure repositioning. */
  repositionings: Repositioning[];
  /**
   * Whether the h1 behaved like a headline across the series (#106). signal is the share of consecutive comparable
   * pairs whose word overlap fell under 0.5; a news site or a shop name reads as unavailable and emits no copy markers.
   */
  headlines: { status: "ok" | "unavailable"; signal: number | null; pairs: number; empty: number; reason?: string };
  dna: { colors: string[]; fonts: string[] };
}

const monthIndex = (m: string) => { const [y, mo] = m.split("-").map(Number); return y * 12 + (mo - 1); };
const addMonths = (m: string, n: number) => { const i = monthIndex(m) + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };

export function hamming(a?: string, b?: string): number | undefined {
  if (!a || !b) return undefined;
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

/** Which kind of change the moved components describe. */
export function classifyChange(score: PairScore): ChangeType {
  const c = score.components;
  const identity = c.type >= 0.6 || c.primary >= 0.5 || c.logo >= 1;
  const system = c.surface >= 0.4 || c.text >= 0.5 || c.shape >= 1 || c.hero >= 0.9; // radius or layout change is system; depth alone is polish
  if (identity) return "rebrand";
  if (system) return "redesign";
  return "refresh";
}

/** ΔE_OK within which two role colours fall into one cluster when an era's representative is taken (and kept, lib/compare.ts). */
export const CLUSTER_DELTA_E = 0.05;

/** Per-field mode across a run of months: the era's representative brand system. */
export function representative(months: MonthBrand[]): BrandSystem {
  const modeColor = (pick: (b: BrandSystem) => string | undefined): string | undefined => {
    const vals = months.map((m) => pick(m.brand)).filter((v): v is string => Boolean(v));
    if (!vals.length) return undefined;
    const clusters: { hex: string; n: number }[] = [];
    for (const v of vals) {
      const hit = clusters.find((c) => deltaE(c.hex, v) <= CLUSTER_DELTA_E);
      if (hit) hit.n++; else clusters.push({ hex: v, n: 1 });
    }
    return clusters.sort((a, b) => b.n - a.n)[0].hex;
  };
  const modeBy = <T,>(pick: (b: BrandSystem) => T, key: (t: T) => string): T => {
    const counts = new Map<string, { v: T; n: number }>();
    for (const m of months) { const v = pick(m.brand); const k = key(v); const e = counts.get(k); if (e) e.n++; else counts.set(k, { v, n: 1 }); }
    return [...counts.values()].sort((a, b) => b.n - a.n)[0].v;
  };
  const last = months[months.length - 1].brand;
  return {
    colors: {
      primary: modeColor((b) => b.colors.primary) ?? last.colors.primary,
      cta: modeColor((b) => b.colors.cta),
      accent: modeColor((b) => b.colors.accent) ?? last.colors.accent,
      surface: modeColor((b) => b.colors.surface) ?? last.colors.surface,
      text: modeColor((b) => b.colors.text) ?? last.colors.text,
      palette: last.colors.palette,
    },
    type: { heading: modeBy((b) => b.type.heading, (f) => fontKey(f.family)), body: modeBy((b) => b.type.body, (f) => fontKey(f.family)), typography: modeBy((b) => b.type, (t) => fontKey(t.heading.family)).typography },
    shape: modeBy((b) => b.shape, (s) => s.radius),
    elevation: modeBy((b) => b.elevation, (e) => String(e.shadowDepth)),
    logo: last.logo,
    style: modeBy((b) => b.style, (s) => s.primary ?? ""),
    evidence: last.evidence,
  };
}

/**
 * A month whose primary fell to a neutral while both neighbours share the same chromatic primary is a
 * campaign month (illustrated or dark hero, brand colour off the page); it inherits the neighbours' primary so
 * the brand colour does not read as leaving and returning.
 */
export function smoothPrimaries(series: MonthBrand[]): MonthBrand[] {
  return series.map((m, i, arr) => {
    const prev = arr[i - 1]?.brand.colors.primary, next = arr[i + 1]?.brand.colors.primary;
    const cur = m.brand.colors.primary;
    // A neutral primary, or a weakly evidenced one (a low-share colour that happened to be the most saturated),
    // between two months that agree on a chromatic primary inherits it; the flip was the measurement, not the brand.
    const weak = m.brand.evidence?.primary_confidence === "weak";
    if (prev && next && (isNeutral(cur) || weak) && !isNeutral(prev) && deltaE(prev, next) <= 0.05 && deltaE(prev, cur) > 0.05) {
      return { ...m, brand: { ...m.brand, colors: { ...m.brand.colors, primary: prev }, evidence: { ...(m.brand.evidence ?? {}), primary_smoothed: `${weak ? "weak" : "neutral"} primary between two months of ${prev}` } } };
    }
    return m;
  });
}

/**
 * A logo source URL without the parts that change between deploys: the Wayback prefix, image-optimiser params
 * (w, q, dpl, dpr, s, v, format…) and a content hash before the extension. Idempotent, so extract and detect may both apply it.
 */
export function normaliseLogoSource(url: string): string {
  const u = url.trim().replace(/^(?:https?:\/\/web\.archive\.org)?\/web\/\d{4,17}[a-z_]*\//i, "");
  const q = u.indexOf("?");
  let path = q >= 0 ? u.slice(0, q) : u;
  const query = q >= 0 ? u.slice(q + 1) : "";
  path = path.replace(/[.-][0-9a-f]{6,}(?=\.[a-z0-9]+$)/i, "");
  const keep = query.split("&").filter((p) => p && !/^(w|h|q|s|v|dpl|dpr|fm|fit|crop|auto|format|width|height|quality)=/i.test(p));
  return keep.length ? `${path}?${keep.join("&")}` : path;
}

/**
 * Did the logo change between two months (#107)? Only inside one tier: markup hashes differ; bytes hashes differ *and*
 * the normalised source URL differs (same URL with new bytes is a re-encode). A favicon, a tier mismatch or a missing
 * side is unknown and scores 0, never 1. Falls back to the legacy single hash when neither side carries a tier.
 */
export function logoChanged(a: MonthBrand, b: MonthBrand): boolean {
  if (a.logo && b.logo) {
    if (a.logo.tier !== b.logo.tier || a.logo.tier === "favicon" || a.logo.hash === b.logo.hash) return false;
    if (a.logo.tier === "bytes") return Boolean(a.logo.source && b.logo.source && normaliseLogoSource(a.logo.source) !== normaliseLogoSource(b.logo.source));
    return true;
  }
  if (a.logo || b.logo) return false;
  return Boolean(a.logoHash && b.logoHash && a.logoHash !== b.logoHash);
}

/** pairScore re-totalled under other weights, so one sweep can cover every cutoff (#8). The default weights return pairScore's own total. */
function scoreWith(a: BrandSystem, b: BrandSystem, heroHamming: number | undefined, logo: boolean, weights: Record<Component, number>): PairScore {
  const s = pairScore(a, b, heroHamming, logo);
  if (weights === WEIGHTS) return s;
  let total = 0;
  for (const k of Object.keys(s.components) as Component[]) total += (weights[k] ?? 0) * s.components[k];
  return { total: +total.toFixed(4), components: s.components };
}

/**
 * noBase: months that never open a boundary and never serve as the base, like campaign months. The caller passes the
 * months whose opening boundary the vision check judged "same": their token difference was measurement noise (two
 * inconsistent role picks on near-identical pages), and adopting them as the base would score the next real change
 * against the noise instead of the last good month.
 */
export function detectEras(series: MonthBrand[], thresholds = THRESHOLDS, weights: Record<Component, number> = WEIGHTS, opts: { noBase?: ReadonlySet<string> } = {}): ErasResult {
  const noBase = opts.noBase ?? new Set<string>();
  const sorted = smoothPrimaries([...series].sort((a, b) => a.month.localeCompare(b.month)));
  const scores: ErasResult["series"] = [];
  const pair = new Map<string, PairScore>();
  const score = (a: MonthBrand, b: MonthBrand, o: { logo?: boolean } = {}) => scoreWith(a.brand, b.brand, hamming(a.heroHash, b.heroHash), o.logo ?? logoChanged(a, b), weights);
  for (let i = 1; i < sorted.length; i++) {
    const s = score(sorted[i - 1], sorted[i]);
    pair.set(sorted[i].month, s);
    scores.push({ month: sorted[i].month, score: s.total, components: s.components });
  }
  // Is the h1 a headline at all (#106)? On a news site or a shop it changes every capture or names the store; then the
  // copy markers would be confident noise, so they are switched off for the whole series and the voice read is told.
  const heads = sorted.map((m) => m.headline?.trim() ?? "");
  let pairs = 0, moved = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (!heads[i - 1] || !heads[i]) continue;
    const o = heads[i - 1] === heads[i] ? 1 : wordOverlap(heads[i - 1], heads[i]);
    if (!Number.isFinite(o)) continue;
    pairs++; if (o < 0.5) moved++;
  }
  const empty = heads.filter((h) => !h).length;
  const signal = pairs ? +(moved / pairs).toFixed(2) : null;
  const mostlyEmpty = empty > sorted.length / 2;
  const churn = pairs >= thresholds.headlineMinPairs && signal !== null && signal > thresholds.headlineSignalMax;
  const headlines: ErasResult["headlines"] = mostlyEmpty || churn
    ? { status: "unavailable", signal, pairs, empty, reason: mostlyEmpty ? `${empty} of ${sorted.length} months have no headline` : `the headline changed in ${moved} of ${pairs} consecutive pairs` }
    : { status: "ok", signal, pairs, empty };
  // Repositioning: the headline changed substantially while the pair score stayed under the boundary.
  const repositionings: Repositioning[] = [];
  for (let i = 1; i < sorted.length && headlines.status === "ok"; i++) {
    const a = sorted[i - 1].headline?.trim(); const b = sorted[i].headline?.trim();
    if (!a || !b || a === b) continue;
    const overlap = wordOverlap(a, b);
    if (Number.isFinite(overlap) && overlap < 0.5) repositionings.push({ month: sorted[i].month, before: a, after: b, wordOverlap: +overlap.toFixed(2) });
  }

  // Walk against the last *stable* month, so a transient blip neither opens an era nor makes the
  // return to normal look like a second change.
  const boundaries: { index: number; base: number; score: PairScore; provisional: boolean; openedBy: OpenedBy; margin: number }[] = [];
  const transients: Transient[] = [];
  // A candidate passes by total score, by a near-total hero change, or by a changed logo with a primary move (#8:
  // wordmark-led rebrands on a stable face). "Sustained" re-applies the same rules one snapshot later, scaled by
  // `sustain`, so a redesign that persists is kept whichever rule found it and a blip that reverts is a transient.
  // A half-changed hero on its own is deliberately not enough: it catches a subtle glow added behind the same
  // tokens (Linear 2020-12) but also every conference takeover on Vercel.
  const opens = (s: PairScore, k: number): OpenedBy | undefined => opensBy(s, thresholds, k);
  const marginOf = (s: PairScore, by: OpenedBy) => +(ruleValue(s, by) - ruleThreshold(thresholds, by)).toFixed(4);
  // Campaign months: the headline differs from both neighbours while the neighbours agree with each other
  // (a conference takeover, a launch splash). They never open a boundary and never serve as the base.
  const campaign = new Set<number>();
  for (let i = 1; i < sorted.length - 1 && headlines.status === "ok"; i++) {
    const a = sorted[i - 1].headline?.trim(), m = sorted[i].headline?.trim(), b = sorted[i + 1].headline?.trim();
    if (!a || !m || !b) continue;
    const am = wordOverlap(a, m), mb = wordOverlap(m, b), ab = wordOverlap(a, b);
    if ([am, mb, ab].every(Number.isFinite) && am < 0.5 && mb < 0.5 && ab >= 0.5) campaign.add(i);
  }
  let base = 0;
  for (let i = 1; i < sorted.length; i++) {
    let s = score(sorted[base], sorted[i]);
    if (campaign.has(i)) {
      if (opens(s, 1)) transients.push({ month: sorted[i].month, score: s.total, changes: topChanges(sorted[base].brand, sorted[i].brand, s), reason: `campaign: headline "${sorted[i].headline?.slice(0, 40)}" differs from both neighbours` });
      continue; // base stays
    }
    if (noBase.has(sorted[i].month)) {
      if (opens(s, 1)) transients.push({ month: sorted[i].month, score: s.total, changes: topChanges(sorted[base].brand, sorted[i].brand, s), reason: "vision judged this month the same as the one before; its token change is measurement noise" });
      continue; // base stays
    }
    let by = opens(s, 1);
    if (!by) {
      // Not a candidate. A month whose hero is far from the base becomes the base only when its tokens are quiet too
      // (a new photo in the same design, #7) and the next snapshot keeps that hero (#22): a one-off far hero would
      // otherwise become the base and make the following month's return look like a hero change. A takeover moves
      // tokens as well and must not become the base. The last month has no next snapshot and stays off the base.
      if (s.components.hero < thresholds.outlierHero) { base = i; continue; }
      const nonHero = s.total - weights.hero * s.components.hero;
      const heroKept = i + 1 < sorted.length && score(sorted[i], sorted[i + 1]).components.hero < thresholds.outlierHero;
      if (nonHero < thresholds.quietTokens && heroKept) base = i;
      continue;
    }
    if (i + 1 < sorted.length) {
      const ahead = score(sorted[base], sorted[i + 1]);
      // The logo delta must persist one snapshot later like the total (#107): a one-month flip is a missing file or a re-export.
      if (s.components.logo >= 1 && ahead.components.logo < 1) { s = score(sorted[base], sorted[i], { logo: false }); by = opens(s, 1); }
      if (!by || !opens(ahead, thresholds.sustain)) {
        transients.push({ month: sorted[i].month, score: s.total, changes: topChanges(sorted[base].brand, sorted[i].brand, s), reason: by ? `reverted by ${sorted[i + 1].month}` : `logo change not seen again in ${sorted[i + 1].month}` });
        continue; // base stays on the stable month
      }
      boundaries.push({ index: i, base, score: s, provisional: false, openedBy: by, margin: marginOf(s, by) });
    } else {
      boundaries.push({ index: i, base, score: s, provisional: true, openedBy: by, margin: marginOf(s, by) });
    }
    base = i;
  }

  const eras: Era[] = [];
  let start = 0;
  const cuts: (Omit<(typeof boundaries)[number], "openedBy" | "margin"> & { openedBy?: OpenedBy; margin?: number })[] = [...boundaries, { index: sorted.length, base: sorted.length - 1, score: { total: 0, components: {} as Record<Component, number> }, provisional: false }];
  for (let k = 0; k < cuts.length; k++) {
    const end = cuts[k].index;
    const run = sorted.slice(start, end);
    if (run.length === 0) { start = end; continue; }
    const opening = k === 0 ? null : cuts[k - 1];
    const prev = opening ? sorted[opening.index - 1] : null;
    const baseRec = opening ? sorted[opening.base] : null;
    const first = run[0];
    const between: [string, string] | undefined = prev && monthIndex(first.month) - monthIndex(prev.month) > 1 ? [addMonths(prev.month, 1), first.month] : undefined;
    eras.push({
      id: eras.length + 1,
      start: first.month,
      end: run[run.length - 1].month,
      months: run.map((m) => m.month),
      representative: representative(run),
      openingScore: opening ? opening.score.total : 0,
      // Measured on the pair the score used (base → first), so a blip just before the boundary cannot make a chip
      // read before = after while the score says something moved.
      changes: opening && baseRec ? topChanges(baseRec.brand, first.brand, opening.score) : [],
      changeType: opening ? classifyChange(opening.score) : undefined,
      between,
      provisional: opening?.provisional || undefined,
      openedBy: opening?.openedBy,
      margin: opening?.margin,
      openingComponents: opening ? opening.score.components : undefined,
      ...(baseRec ? { baseMonth: baseRec.month } : {}),
      ...(prev ? { prevMonth: prev.month } : {}),
    });
    start = end;
  }

  // DNA: what every era kept.
  const reps = eras.map((e) => e.representative);
  const colorPool = reps[0] ? [reps[0].colors.primary, reps[0].colors.accent, reps[0].colors.surface, reps[0].colors.text, ...(reps[0].colors.cta ? [reps[0].colors.cta] : []), ...reps[0].colors.palette.map((p) => p.hex)] : [];
  const dnaColors = [...new Set(colorPool)].filter((hex) => reps.every((r) => [r.colors.primary, r.colors.accent, r.colors.surface, r.colors.text, r.colors.cta ?? "", ...r.colors.palette.map((p) => p.hex)].some((h) => h && deltaE(h, hex) <= 0.08)));
  const fontPool = reps[0] ? [fontKey(reps[0].type.heading.family), fontKey(reps[0].type.body.family)] : [];
  const dnaFonts = [...new Set(fontPool)].filter((k) => reps.every((r) => fontKey(r.type.heading.family) === k || fontKey(r.type.body.family) === k));

  return { thresholds, series: scores, eras, transients, repositionings, headlines, dna: { colors: dnaColors, fonts: dnaFonts } };
}

const WORD_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "word" });
/** Scripts written without spaces, where one or two characters are a whole word and must not be dropped as short tokens. */
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const NOT_WORD_CHAR = /[^\p{L}\p{N}]+/u;
/**
 * Jaccard overlap of the words in two headlines, any script (#1). ICU segments unspaced scripts into words; each
 * word-like segment is then split on anything that is not a letter or digit, so "don't" and "Node.js" tokenise as
 * they always did. Tokens of one or two characters are dropped in spaced scripts only. NaN when neither side has a
 * comparable word: callers treat that as no evidence, not as identical.
 */
export function wordOverlap(a: string, b: string): number {
  const words = (t: string) => {
    const out = new Set<string>();
    for (const seg of WORD_SEGMENTER.segment(t.normalize("NFKC").toLowerCase())) {
      if (!seg.isWordLike) continue;
      for (const w of seg.segment.split(NOT_WORD_CHAR)) if (w && (w.length > 2 || UNSPACED_SCRIPT.test(w))) out.add(w);
    }
    return out;
  };
  const wa = words(a); const wb = words(b);
  if (!wa.size && !wb.size) return Number.NaN;
  let inter = 0; for (const w of wa) if (wb.has(w)) inter++;
  return inter / (wa.size + wb.size - inter);
}

/** Era lengths and rebrand cadence, in months, from the eras list and the series end. */
export function cadence(eras: Era[], lastMonth: string): { eras: number; eraMonths: number[]; meanEraMonths: number; monthsSinceLastBoundary: number | null; lastBoundary: string | null } {
  const lengths = eras.map((e) => monthIndex(e.end) - monthIndex(e.start) + 1);
  const last = eras.length > 1 ? eras[eras.length - 1].start : null;
  return {
    eras: eras.length, eraMonths: lengths,
    meanEraMonths: lengths.length ? +(lengths.reduce((a, b) => a + b, 0) / lengths.length).toFixed(1) : 0,
    monthsSinceLastBoundary: last ? monthIndex(lastMonth) - monthIndex(last) : null,
    lastBoundary: last,
  };
}
