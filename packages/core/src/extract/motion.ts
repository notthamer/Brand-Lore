/**
 * The motion signature of one month (package A): durations, easing, hover styles, keyframes and ten named
 * interaction patterns, from the page reading's motion block, the page's CSS (extract/pagecss.ts), the saved HTML and,
 * when the month was rendered with it, the renderer probe. Recorded and shown, never scored. Pure.
 *
 * A pattern is "absent" only where the evidence can support absence (the plan's table): hover and marquee from the
 * cache, tabs and accordions from the markup, a background video from the lack of any <video>, and carousel,
 * sticky header, scroll reveal and parallax only from the probe. Everything else is "not_measured".
 */
import { parseDurationMs, parseEasing, parseTransition, splitTopLevel, keyframeKey, type ParsedEasing } from "./motionparse.js";
import { attr, htmlVocabulary, inVariantBlock, parseAttrs, parsePageCss, resolveVars, scanTags, selectorPresent, splitSelectorList, unprefixed, type CssKeyframes, type CssRule, type HtmlTag, type PageCss } from "./pagecss.js";
import { maxBlurPx } from "./schema.js";
import { isOwnReading, type ReadingMotion } from "../providers/brandlore/reading.js";
import {
  EASING_FAMILIES, HOVER_STYLES, MAX_KEYFRAME_NAMES, MOTION_PATTERNS, MOTION_SIGNATURE_VERSION,
  type Bezier, type EasingFamily, type EvidenceSource, type HoverStyle, type KeyframeKind, type MotionContext, type MotionInputs,
  type MotionKeyframe, type MotionPattern, type MotionProbe, type MotionSignature, type MotionTempo, type PatternVerdict, type SignatureConfidence,
} from "./signatures.js";

// ---- thresholds (the probe only measures; every rule lives here) ----

/** Tempo from the count-weighted median: under 200 ms fast, under 400 ms moderate, else slow. */
export const TEMPO_FAST_MS = 200;
export const TEMPO_SLOW_MS = 400;
/**
 * A header is pinned when it stays put while the page scrolls: its top holds within this many px of the same
 * position across the deep scroll steps, and that position lies in the top band of the viewport. Holding position is
 * what sticky means; a floating nav held a few px below the edge is as sticky as one flush with it.
 */
export const HEADER_PIN_PX = 4;
/** The held position must lie in this top share of the viewport (a bar, not a floating panel mid-screen). */
export const HEADER_TOP_BAND = 0.15;
/** …at scroll steps at least this many viewports down… */
export const HEADER_DEPTH_VIEWPORTS = 1.5;
/** …at no fewer than this many such steps, and at least this share of the viewport wide. */
export const HEADER_MIN_STEPS = 2;
export const HEADER_MIN_WIDTH_SHARE = 0.5;
/** A scroll-linked translate change of at least this many px that time alone does not drive is parallax. */
export const PARALLAX_MIN_PX = 8;
/** A video covering this share of the first viewport is a background video. */
export const VIDEO_MIN_SHARE = 0.25;
/** A video no larger than this (by its width or height attribute) is not a background. */
export const VIDEO_MIN_PX = 48;
/** Reveal markers or hidden/revealed elements needed for scroll reveal. */
export const REVEAL_MIN = 3;
/** Children overflowing a horizontal track needed for a carousel. */
export const CAROUSEL_MIN_OVERFLOW = 3;
/** Marquee keyframes translate X by one of these spans, in percent, within the tolerance. */
export const MARQUEE_SPANS = [50, 100] as const;
export const MARQUEE_SPAN_TOL = 2;
/** A time-driven sample moving at least this many px sideways (and at most half as much vertically) is a marquee. */
export const MARQUEE_PROBE_MIN_DX = 1;
export const ACCORDION_DETAILS_MIN = 2;
export const ACCORDION_EXPANDED_MIN = 3;

const RANK: Record<SignatureConfidence, number> = { low: 1, medium: 2, high: 3 };
const BY_RANK: SignatureConfidence[] = ["low", "low", "medium", "high"];

// ---- durations ----

/** One duration entry as the page reading lists it ({value: "0.16s", ms: 160, count: 88}); a CSS-derived list uses the same shape. */
export interface DurationEntry { value?: string; ms?: number; count?: number }

export interface DurationStats {
  /** Count-weighted median, ms: the entry at index floor(total / 2) of the count-expanded ascending list. */
  medianMs: number | null;
  /** Count-weighted 90th percentile, ms, the entry at index floor(total * 0.9). */
  p90Ms: number | null;
  /** Distinct positive durations, ms, ascending (the scale). */
  scale: number[];
  distinct: number;
  /** Sum of counts (an entry without a count counts once). */
  total: number;
}

/**
 * The one motion definition (stylefeatures and insights disagreed): durations from `ms` when it is a number, else
 * `value` through parseDurationMs, so "0.08s" is 80 ms and never 0.08. Non-positive and unparseable entries are
 * not motion and are dropped from every figure; a count below 1 or missing counts once.
 */
export function durationStats(durations: readonly DurationEntry[] | undefined): DurationStats {
  const byMs = new Map<number, number>();
  for (const d of Array.isArray(durations) ? durations : []) {
    const ms = typeof d?.ms === "number" && Number.isFinite(d.ms) ? d.ms : parseDurationMs(d?.value);
    if (ms === undefined || !(ms > 0)) continue;
    const count = typeof d.count === "number" && Number.isFinite(d.count) && d.count >= 1 ? Math.floor(d.count) : 1;
    byMs.set(ms, (byMs.get(ms) ?? 0) + count);
  }
  const scale = [...byMs.keys()].sort((a, b) => a - b);
  const total = scale.reduce((a, ms) => a + byMs.get(ms)!, 0);
  const at = (index: number): number | null => {
    let seen = 0;
    for (const ms of scale) { seen += byMs.get(ms)!; if (index < seen) return ms; }
    return null;
  };
  return { medianMs: total ? at(Math.floor(total / 2)) : null, p90Ms: total ? at(Math.min(total - 1, Math.floor(total * 0.9))) : null, scale, distinct: scale.length, total };
}

export function tempoOf(medianMs: number | null): MotionTempo | null {
  if (medianMs === null) return null;
  return medianMs < TEMPO_FAST_MS ? "fast" : medianMs < TEMPO_SLOW_MS ? "moderate" : "slow";
}

// ---- transforms ----

interface Len { n: number; unit: string }
export interface TransformShape { identity: boolean; tx?: Len; ty?: Len; scale?: number; rotate: boolean; other: boolean; unknown: boolean }

function len(tok: string | undefined): Len | undefined {
  if (tok === undefined) return undefined;
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(px|%|r?em|vw|vh|vmin|vmax|ch|ex)?$/i.exec(tok.trim());
  if (!m) return undefined;
  const n = Number(m[1]);
  return { n: n === 0 ? 0 : n, unit: n === 0 ? "px" : (m[2] ?? "px").toLowerCase() };
}

const num = (tok: string | undefined) => { const n = Number((tok ?? "").trim()); return tok !== undefined && tok.trim() !== "" && Number.isFinite(n) ? n : undefined; };
const angle = (tok: string | undefined) => { const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(deg|rad|turn|grad)?$/i.exec((tok ?? "").trim()); return m ? Number(m[1]) : undefined; };

/**
 * A transform value's shape: horizontal and vertical translation, uniform scale, and whether it rotates, skews or
 * holds something unreadable (var(), calc()). matrix() and matrix3d() are read for their translation and scale, so
 * the page reading's "matrix(1, 0, 0, 1, 0, 0)" is the identity it is. The individual properties translate, scale and
 * rotate are read through the function of the same name.
 */
export function transformShape(value: string | undefined, property = "transform"): TransformShape {
  const shape: TransformShape = { identity: true, rotate: false, other: false, unknown: false };
  let v = (value ?? "none").trim().toLowerCase();
  if (!v || v === "none" || v === "initial" || v === "unset") return shape;
  if (property === "translate" || property === "scale" || property === "rotate") v = `${property}(${splitTopLevel(v, " ").join(",")})`;
  const fns = topFunctions(v);
  if (!fns.length) { shape.unknown = true; shape.identity = false; return shape; }
  const setT = (axis: "tx" | "ty", tok: string | undefined) => {
    if (tok === undefined) return;
    const l = len(tok);
    // An unreadable length (calc(), an unresolved var()) keeps its text, so a change between frames is still seen.
    if (!l) { shape.unknown = true; shape[axis] = { n: Number.NaN, unit: `?${tok.trim()}` }; return; }
    if (l.n !== 0) shape[axis] = l;
  };
  for (const [, fnRaw, argsRaw] of fns) {
    const fn = fnRaw;
    const args = splitTopLevel(argsRaw).flatMap((a) => (fn === "translate" || fn === "scale" ? splitTopLevel(a, " ") : [a]));
    if (fn === "translatex") setT("tx", args[0]);
    else if (fn === "translatey") setT("ty", args[0]);
    else if (fn === "translate" || fn === "translate3d") { setT("tx", args[0]); setT("ty", args[1]); }
    else if (fn === "translatez" || fn === "perspective") continue;
    else if (fn === "scale" || fn === "scale3d" || fn === "scalex" || fn === "scaley") {
      const vals = args.slice(0, 2).map(num); // scale3d's z does not change the rendered size
      if (vals.some((x) => x === undefined)) { shape.unknown = true; continue; }
      const s = (vals as number[]).find((x) => Math.abs(x - 1) > 1e-6);
      if (s !== undefined) shape.scale = s;
    } else if (fn.startsWith("rotate")) {
      const a = angle(args[args.length - 1]);
      if (a === undefined) shape.unknown = true; else if (a !== 0) shape.rotate = true;
    } else if (fn.startsWith("skew")) {
      if (args.some((x) => angle(x) !== 0)) shape.other = true;
    } else if (fn === "matrix" || fn === "matrix3d") {
      const m = args.map(num);
      if (m.some((x) => x === undefined)) { shape.unknown = true; continue; }
      const k = m as number[];
      const [a, b, c, d, e, f] = fn === "matrix" ? k : [k[0], k[1], k[4], k[5], k[12], k[13]];
      if (Math.abs(e) > 1e-6) shape.tx = { n: e, unit: "px" };
      if (Math.abs(f) > 1e-6) shape.ty = { n: f, unit: "px" };
      if (Math.abs(b) > 1e-6 || Math.abs(c) > 1e-6) shape.rotate = true;
      else if (Math.abs(a - 1) > 1e-6 || Math.abs(d - 1) > 1e-6) shape.scale = Math.abs(a - 1) > 1e-6 ? a : d;
    } else shape.unknown = true;
  }
  shape.identity = !shape.tx && !shape.ty && shape.scale === undefined && !shape.rotate && !shape.other && !shape.unknown;
  return shape;
}

/** The top-level functions of a value with their argument text, nested parentheses kept: "translateX(calc(-1 * var(--a))) scale(2)". */
function topFunctions(v: string): [string, string, string][] {
  const out: [string, string, string][] = [];
  const re = /([a-z][a-z0-9-]*)\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(v))) {
    let depth = 0, j = m.index + m[1].length;
    for (; j < v.length; j++) { if (v[j] === "(") depth++; else if (v[j] === ")") { depth--; if (depth === 0) break; } }
    out.push([v.slice(m.index, j + 1), m[1], v.slice(m.index + m[1].length + 1, j)]);
    re.lastIndex = j + 1;
  }
  return out;
}

export interface TransformMotion { identity: boolean; lift: boolean; scale: boolean; other: boolean }

/** What a change from one transform to another does: nothing (identity, or none to the identity matrix), lift (moves up), scale, or another transform. */
export function transformMotion(from: string | undefined, to: string | undefined, property = "transform"): TransformMotion {
  const a = transformShape(from, property), b = transformShape(to, property);
  if (b.identity && a.identity) return { identity: true, lift: false, scale: false, other: false };
  if (JSON.stringify(a) === JSON.stringify(b)) return { identity: true, lift: false, scale: false, other: false };
  const ay = a.ty ?? { n: 0, unit: b.ty?.unit ?? "px" }, by = b.ty ?? { n: 0, unit: ay.unit };
  const lift = ay.unit === by.unit && by.n - ay.n < -1e-6;
  const scale = (a.scale ?? 1) !== (b.scale ?? 1);
  return { identity: false, lift, scale, other: !lift && !scale };
}

// ---- animations ----

export interface AnimationUse { name: string; durationMs?: number; easing?: ParsedEasing; infinite: boolean; timeline?: string }

const ANIM_KEYWORDS = new Set(["normal", "reverse", "alternate", "alternate-reverse", "none", "forwards", "backwards", "both", "running", "paused", "initial", "inherit", "unset"]);

/** An `animation` shorthand to its parts: name, duration, timing function, iteration count. "none" is no part. */
export function parseAnimation(value: string): AnimationUse[] {
  const out: AnimationUse[] = [];
  for (const part of splitTopLevel(value.trim())) {
    let name: string | undefined, durationMs: number | undefined, easing: ParsedEasing | undefined, infinite = false;
    for (const tok of splitTopLevel(part, " ")) {
      const t = tok.toLowerCase();
      if (/\d(ms|s)$/i.test(t)) { const ms = parseDurationMs(t); if (ms !== undefined) { if (durationMs === undefined) durationMs = ms; continue; } }
      if (t === "infinite") { infinite = true; continue; }
      if (/^\d*\.?\d+$/.test(t)) continue; // iteration count
      if (!easing) { const e = parseEasing(t); if (e) { easing = e; continue; } }
      if (ANIM_KEYWORDS.has(t)) continue;
      if (!name && (/^-?[a-z_][\w-]*$/i.test(tok) || /^(["']).*\1$/.test(tok))) name = tok.replace(/^(["'])(.*)\1$/, "$2");
    }
    if (name) out.push({ name, ...(durationMs !== undefined ? { durationMs } : {}), ...(easing ? { easing } : {}), infinite });
  }
  return out;
}

/** The effective declarations of a rule by unprefixed property: the unprefixed one when written, else the last prefixed one. */
function effective(rule: CssRule): Map<string, string> {
  const out = new Map<string, string>();
  const plain = new Set<string>();
  for (const d of rule.decls) {
    const p = d.property.startsWith("--") ? d.property : unprefixed(d.property);
    const isPlain = p === d.property;
    if (plain.has(p) && !isPlain) continue;
    if (isPlain) plain.add(p);
    out.set(p, d.value);
  }
  return out;
}

/** The animations a rule runs: its `animation` shorthand, with the longhands (name, duration, timing function, iteration count, timeline) applied over it index by index. */
function ruleAnimations(decls: Map<string, string>, resolve: (v: string) => string): AnimationUse[] {
  const short = decls.has("animation") ? parseAnimation(resolve(decls.get("animation")!)) : [];
  const names = decls.has("animation-name") ? splitTopLevel(resolve(decls.get("animation-name")!)).map((n) => n.replace(/^(["'])(.*)\1$/, "$2")) : undefined;
  const uses: AnimationUse[] = names ? names.filter((n) => n.toLowerCase() !== "none").map((name, i) => ({ ...(short[i] ?? { infinite: false }), name })) : short;
  if (!uses.length) return uses;
  const list = (p: string) => (decls.has(p) ? splitTopLevel(resolve(decls.get(p)!)) : undefined);
  const durs = list("animation-duration"), tfs = list("animation-timing-function"), its = list("animation-iteration-count"), tls = list("animation-timeline");
  return uses.map((u, i) => {
    const r = { ...u };
    if (durs?.length) { const ms = parseDurationMs(durs[i % durs.length]); if (ms !== undefined) r.durationMs = ms; }
    if (tfs?.length) { const e = parseEasing(tfs[i % tfs.length]); if (e) r.easing = e; }
    if (its?.length) r.infinite = /^infinite$/i.test(its[i % its.length].trim());
    if (tls?.length) r.timeline = tls[i % tls.length].trim();
    return r;
  });
}

// ---- keyframes ----

const COLOUR_PROPS = new Set(["color", "background", "background-color", "border-color", "border", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "fill", "stroke", "outline-color", "text-decoration-color", "caret-color", "stop-color"]);
const TRANSFORM_PROPS = new Set(["transform", "translate", "scale", "rotate"]);

function framePos(key: string): number | undefined {
  if (key === "from") return 0;
  if (key === "to") return 1;
  const m = /^(-?\d*\.?\d+)%$/.exec(key);
  return m ? Number(m[1]) / 100 : undefined;
}

export interface KeyframeShape {
  changed: Set<string>;
  translate: boolean;
  /** Only X moves (no Y, scale or rotation). */
  xOnly: boolean;
  /** Horizontal span from the first to the last frame, in percent when both ends are percentages (or zero). */
  xSpanPct?: number;
  yOnly: boolean;
  scale: boolean;
  rotate: boolean;
  /** Every changed property ends where it started (missing ends are the element's own value). */
  returns: boolean;
  /** Distinct frame positions ("0%, 100%" is two). */
  frames: number;
}

/** What a @keyframes block animates, frame by frame, var() resolved where the page defines it. */
export function keyframeShape(k: CssKeyframes, resolve: (v: string) => string = (v) => v): KeyframeShape {
  const byProp = new Map<string, Map<number, string>>();
  for (const f of k.frames) {
    const positions = f.keys.map(framePos).filter((p): p is number => p !== undefined);
    for (const d of f.decls) {
      const p = unprefixed(d.property);
      if (p.startsWith("animation")) continue; // per-frame timing functions are not animated values
      const m = byProp.get(p) ?? new Map<number, string>();
      for (const pos of positions) m.set(pos, resolve(d.value).trim().toLowerCase().replace(/\s+/g, " "));
      byProp.set(p, m);
    }
  }
  const changed = new Set<string>();
  let returns = true;
  for (const [p, m] of byProp) {
    const values = new Set(m.values());
    const covers = m.has(0) && m.has(1);
    if (values.size > 1 || !covers) changed.add(p);
    if ((m.get(0) ?? "<base>") !== (m.get(1) ?? "<base>") && (values.size > 1 || !covers)) returns = false;
  }
  // Transforms: one shape per declared position, the element's own (identity) at a missing end.
  const tf = new Map<number, TransformShape>();
  for (const prop of TRANSFORM_PROPS) {
    const m = byProp.get(prop);
    if (!m) continue;
    for (const [pos, v] of m) tf.set(pos, transformShape(v, prop));
  }
  // Declared frames are compared with each other; a transform declared in one frame only is compared with the
  // element's own, taken as none (from{translateX(-100%)} slides in; 50%{scale(.98)} pulses).
  const positions = [...tf.keys()].sort((a, b) => a - b);
  const id = transformShape("none");
  const all = positions.length >= 2 ? positions.map((p) => tf.get(p)!) : positions.length === 1 ? (positions[0] === 0 ? [tf.get(0)!, id] : [id, tf.get(positions[0])!]) : [];
  const start = all[0] ?? id, end = all[all.length - 1] ?? id;
  const key = (l: Len | undefined) => (l ? `${l.n}${l.unit}` : "0");
  const differs = (f: (s: TransformShape) => string) => new Set(all.map(f)).size > 1;
  const xMoves = differs((s) => key(s.tx));
  const yMoves = differs((s) => key(s.ty));
  const scale = differs((s) => String(s.scale ?? 1));
  const rotate = differs((s) => String(s.rotate || s.other));
  const pct = (l: Len | undefined) => (!l ? 0 : l.unit === "%" ? l.n : undefined);
  const x0 = pct(start.tx), x1 = pct(end.tx);
  return {
    changed, translate: xMoves || yMoves, xOnly: xMoves && !yMoves && !scale && !rotate,
    ...(x0 !== undefined && x1 !== undefined && xMoves ? { xSpanPct: Math.abs(x1 - x0) } : {}),
    yOnly: yMoves && !xMoves && !scale && !rotate, scale, rotate, returns, frames: new Set(k.frames.flatMap((f) => f.keys.map(framePos))).size,
  };
}

const isMarqueeName = (s: string | undefined) => !!s && /marquee|ticker/i.test(s);
const isXLoop = (s: KeyframeShape) => s.xOnly && s.xSpanPct !== undefined && MARQUEE_SPANS.some((x) => Math.abs(s.xSpanPct! - x) <= MARQUEE_SPAN_TOL);

/** A keyframe's kind from what it animates; marquee needs an infinite linear use (a one-off slide by 100% is a drawer). */
export function keyframeKind(s: KeyframeShape, opts: { name?: string; label?: string; infiniteLinear?: boolean } = {}): KeyframeKind {
  if (isMarqueeName(opts.name) || isMarqueeName(opts.label)) return "marquee";
  if (isXLoop(s) && opts.infiniteLinear) return "marquee";
  const changed = [...s.changed];
  if (s.changed.has("background-position") || (s.xOnly && (s.xSpanPct ?? 0) >= 150)) return "shimmer";
  if (s.rotate && !s.translate) return "rotate";
  if (s.translate) return s.yOnly && s.returns && s.frames >= 3 ? "bounce" : "slide";
  if (s.scale) return s.returns ? "pulse" : "scale";
  if (s.changed.has("opacity") || (s.changed.has("visibility") && s.changed.size === 1)) return s.returns ? "pulse" : "fade";
  if (changed.length && changed.every((p) => COLOUR_PROPS.has(p))) return "colour";
  return kindFromName(opts.label) ?? kindFromName(opts.name) ?? "other";
}

/** Only when the content says nothing: the generic animation word in a readable name (hashed names carry none). */
function kindFromName(name: string | undefined): KeyframeKind | undefined {
  if (!name) return undefined;
  const n = name.toLowerCase();
  if (/shimmer|skeleton/.test(n)) return "shimmer";
  if (/spin|rotat/.test(n)) return "rotate";
  if (/pulse|blink|throb|beat/.test(n)) return "pulse";
  if (/bounce/.test(n)) return "bounce";
  if (/slide/.test(n)) return "slide";
  if (/fade/.test(n)) return "fade";
  if (/zoom|scale|grow/.test(n)) return "scale";
  return undefined;
}

// ---- verdicts ----

/** One piece of evidence for or against a pattern, with the confidence it carries on its own. */
export interface PatternEvidence { source: EvidenceSource; detail: string; conf: SignatureConfidence }
type Ev = PatternEvidence;

function combine(evs: Ev[], absent: boolean): number {
  if (!evs.length) return 0;
  let max = Math.max(...evs.map((e) => RANK[e.conf]));
  if (new Set(evs.map((e) => e.source)).size >= 2) max = Math.min(3, max + 1);
  // Absence the probe saw is medium at most (the capture runs with reduced motion): a high absence needs high cache evidence.
  if (absent && max === 3 && !evs.some((e) => e.source !== "render" && e.conf === "high")) max = 2;
  return max;
}

/**
 * One pattern's verdict from the evidence for and against it. Confidence is the highest of the side's evidence,
 * one level up when two different sources agree; absence the probe saw is capped at medium, and `absentCap` caps a
 * pattern whose absence the table allows only at a level. The stronger side wins, presence on a tie; the losing
 * side's evidence is kept, marked "against".
 */
export function patternVerdict(present: Ev[], absent: Ev[], absentCap: SignatureConfidence = "high"): PatternVerdict {
  const p = combine(present, false);
  const a = Math.min(combine(absent, true), RANK[absentCap]);
  const strip = (e: Ev, against = false) => ({ source: e.source, detail: against ? `against: ${e.detail}` : e.detail });
  if (present.length && (!absent.length || p >= a)) return { state: "present", confidence: BY_RANK[p], evidence: [...present.map((e) => strip(e)), ...absent.map((e) => strip(e, true))] };
  if (absent.length) return { state: "absent", confidence: BY_RANK[a], evidence: [...absent.map((e) => strip(e)), ...present.map((e) => strip(e, true))] };
  return { state: "not_measured", confidence: null, evidence: [] };
}

// ---- the HTML ----

interface HtmlFacts {
  marquees: number;
  tablists: number; tabs: number; selectedTabs: number;
  details: number; summaries: number; expandedControls: number;
  videos: number; heroVideos: number;
  carouselRoles: number; sliderClasses: number;
  revealMarkers: number; parallaxMarkers: number;
}

const SLIDER_CLASS = /(?:^|[-_])(?:carousel|slider|swiper|slick|glide|splide|flickity)(?:$|[-_])/i;
const REVEAL_ATTRS = new Set(["data-aos", "data-sr", "data-sr-id", "data-scroll"]);
const REVEAL_CLASSES = new Set(["wow", "in-view"]);

function htmlFacts(html: string, tags: HtmlTag[]): HtmlFacts {
  const f: HtmlFacts = { marquees: 0, tablists: 0, tabs: 0, selectedTabs: 0, details: 0, summaries: 0, expandedControls: 0, videos: 0, heroVideos: 0, carouselRoles: 0, sliderClasses: 0, revealMarkers: 0, parallaxMarkers: 0 };
  // Site navigation (nav, header, role navigation or banner) by offset, and where the first <section> ends.
  const navRanges: [number, number][] = [];
  let firstSectionEnd: number | undefined;
  const stack: { name: string; start: number; nav: boolean }[] = [];
  for (const t of tags) {
    if (t.close) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name !== t.name) continue;
        const open = stack[i];
        stack.length = i;
        if (open.nav) navRanges.push([open.start, t.end]);
        if (open.name === "section" && firstSectionEnd === undefined) firstSectionEnd = t.end;
        break;
      }
      continue;
    }
    if (t.selfClosing) continue;
    const role = (attr(t.attrs, "role") ?? "").toLowerCase();
    stack.push({ name: t.name, start: t.start, nav: t.name === "nav" || t.name === "header" || role === "navigation" || role === "banner" });
  }
  const inNav = (o: number) => navRanges.some(([s, e]) => o >= s && o < e);
  const heroLimit = firstSectionEnd ?? Math.floor(html.length / 3);
  for (const t of tags) {
    if (t.close) continue;
    if (t.name === "marquee") f.marquees++;
    if (t.name === "details" && !inNav(t.start)) f.details++;
    if (t.name === "summary" && !inNav(t.start)) f.summaries++;
    if (t.name === "video") {
      f.videos++;
      const w = Number(attr(t.attrs, "width")), h = Number(attr(t.attrs, "height"));
      const tooSmall = (Number.isFinite(w) && w > 0 && w <= VIDEO_MIN_PX) || (Number.isFinite(h) && h > 0 && h <= VIDEO_MIN_PX);
      if (attr(t.attrs, "autoplay") !== undefined && !tooSmall && t.start < heroLimit) f.heroVideos++;
    }
    if (!t.attrs.trim()) continue;
    const a = new Map(parseAttrs(t.attrs));
    const role = (a.get("role") ?? "").toLowerCase();
    if (role === "tablist") f.tablists++;
    if (role === "tab") { f.tabs++; if (a.has("aria-selected")) f.selectedTabs++; }
    if (a.has("aria-expanded") && a.has("aria-controls") && !inNav(t.start)) f.expandedControls++;
    const rd = (a.get("aria-roledescription") ?? "").toLowerCase();
    if (rd === "carousel" || rd === "slide") f.carouselRoles++;
    const classes = (a.get("class") ?? "").split(/\s+/).filter(Boolean);
    if (classes.some((c) => SLIDER_CLASS.test(c))) f.sliderClasses++;
    if ([...a.keys()].some((k) => REVEAL_ATTRS.has(k)) || classes.some((c) => REVEAL_CLASSES.has(c))) f.revealMarkers++;
    if (a.has("data-speed") || [...a.keys()].some((k) => k.startsWith("data-parallax"))) f.parallaxMarkers++;
  }
  return f;
}

// ---- easing ----

interface EasingUse { parsed: ParsedEasing; count: number }

/** Every complete timing function the CSS writes, by function name, for completing values cut at a comma. */
function completions(text: string): Map<string, ParsedEasing[]> {
  const out = new Map<string, ParsedEasing[]>();
  const seen = new Set<string>();
  for (const m of text.matchAll(/\b(cubic-bezier|steps|linear)\(([^()]*)\)/gi)) {
    const p = parseEasing(m[0]);
    if (!p || p.truncated || seen.has(p.css)) continue;
    seen.add(p.css);
    const fn = m[1].toLowerCase();
    out.set(fn, [...(out.get(fn) ?? []), p]);
  }
  return out;
}

/** A truncated value ("cubic-bezier(0.33") completed when the CSS holds exactly one curve with those leading arguments. */
export function completeTruncated(p: ParsedEasing, all: Map<string, ParsedEasing[]>): ParsedEasing | undefined {
  const m = /^([a-z-]+)\((.*)$/.exec(p.css);
  if (!m) return undefined;
  const prefix = m[2].split(",").map((s) => s.trim()).filter(Boolean);
  if (!prefix.length) return undefined;
  const matches = (all.get(m[1]) ?? []).filter((c) => {
    const args = splitTopLevel(c.css.slice(c.css.indexOf("(") + 1, -1));
    return prefix.every((a, i) => {
      const x = Number(a), y = Number(args[i]);
      return Number.isFinite(x) && Number.isFinite(y) ? Math.abs(x - y) < 1e-6 : a === args[i]?.trim();
    });
  });
  const distinct = new Map(matches.map((c) => [c.css, c]));
  return distinct.size === 1 ? [...distinct.values()][0] : undefined;
}

// ---- the signature ----

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The largest blur of a box-shadow's outer layers: an inset shadow deepening is a pressed look, never a lift. */
export function outerBlurPx(value: string | undefined): number {
  if (!value) return 0;
  return Math.max(0, ...splitTopLevel(value).filter((l) => !/\binset\b/i.test(l)).map((l) => maxBlurPx(l)));
}
const cut = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function motionSignature(inputs: MotionInputs): MotionSignature {
  const caveats: string[] = [];
  const motion: ReadingMotion | undefined = inputs.raw?.motion;
  if (!inputs.raw) caveats.push("no page reading: durations, easing and hover from the CSS alone");
  const measured = isOwnReading(inputs.raw) ? "page" as const : "dembrandt" as const;
  const list = <T>(x: T[] | undefined): T[] => (Array.isArray(x) ? x : []);
  // The logo's own markup never counts as motion.
  const html = inputs.logoSource && inputs.logoSource.length > 20 ? inputs.html.split(inputs.logoSource).join("") : inputs.html;
  const page: PageCss = parsePageCss(inputs.css, html);
  const tags = scanTags(html);
  const vocab = htmlVocabulary(html, tags);
  const resolve = (v: string) => resolveVars(v, page.custom).value;
  const presentCache = new Map<string, boolean>();
  const present = (sel: string) => { let p = presentCache.get(sel); if (p === undefined) { p = selectorPresent(sel, vocab); presentCache.set(sel, p); } return p; };
  // The rules that describe this page's motion: outside reduced-motion and print blocks, on selectors the DOM holds.
  const live = page.rules.filter((r) => !inVariantBlock(r.at) && present(r.selector)).map((r) => ({ rule: r, decls: effective(r) }));
  const cssReadable = page.rules.length > 0;
  const probe: MotionProbe | undefined = inputs.probe && !inputs.probe.error ? inputs.probe : undefined;
  if (inputs.probe?.error) caveats.push(`render probe failed (${cut(inputs.probe.error, 80)}): read as not measured`);
  if (!probe) caveats.push("rendered without the probe: carousel, sticky header, scroll reveal and parallax are not measured unless the cache shows them");
  else if (probe.reducedMotion) caveats.push("captured with reduced motion: an absence the probe saw is medium confidence at most");

  // Durations: the page reading first; when it lists none, the transitions of the page's own rules, var() resolved.
  let durationSource: MotionSignature["durations"]["source"] = "none";
  let stats = durationStats(list(motion?.durations));
  if (stats.total) durationSource = measured;
  else {
    const entries: DurationEntry[] = [];
    for (const { decls } of live) {
      const t = decls.get("transition");
      if (t !== undefined) for (const part of parseTransition(resolve(t))) if (part.durationMs > 0) entries.push({ ms: part.durationMs });
      const td = decls.get("transition-duration");
      if (td !== undefined) for (const tok of splitTopLevel(resolve(td))) { const ms = parseDurationMs(tok); if (ms !== undefined && ms > 0) entries.push({ ms }); }
    }
    stats = durationStats(entries);
    if (stats.total) { durationSource = "css"; caveats.push("durations from the CSS: the page reading has none"); }
  }

  // Animations the page's rules run, and the ones the page reading saw running (its list is capped).
  const uses: AnimationUse[] = [];
  const allUses: AnimationUse[] = [];
  for (const r of page.rules) {
    if (inVariantBlock(r.at)) continue;
    const decls = effective(r);
    if (!decls.has("animation") && !decls.has("animation-name")) continue;
    const u = ruleAnimations(decls, resolve);
    allUses.push(...u);
    if (present(r.selector)) uses.push(...u);
  }
  const running = new Map<string, { easing?: ParsedEasing; label?: string }>();
  for (const a of list(motion?.animations)) {
    if (typeof a?.name !== "string") continue;
    const k = keyframeKey(a.name);
    running.set(k.css, { ...(parseEasing(a.easing) ? { easing: parseEasing(a.easing) } : {}), ...(k.label ? { label: k.label } : {}) });
  }

  // Easing: the page reading's transition and animation easings; when it lists none, the page's own rules.
  const easingUses: EasingUse[] = [];
  let truncated = 0;
  let comp: Map<string, ParsedEasing[]> | undefined;
  const addEasing = (value: string | undefined, count: number) => {
    let p = parseEasing(value);
    if (!p) return;
    if (p.truncated) {
      comp ??= completions(page.text);
      const full = completeTruncated(p, comp);
      if (!full) { truncated++; return; }
      p = full;
    }
    easingUses.push({ parsed: p, count: Math.max(1, Math.floor(count)) });
  };
  for (const e of list(motion?.easings)) addEasing(e?.value, typeof e?.count === "number" ? e.count : 1);
  for (const a of list(motion?.animations)) addEasing(a?.easing, typeof a?.count === "number" ? a.count : 1);
  if (!easingUses.length && !truncated) {
    for (const { decls } of live) {
      const t = decls.get("transition");
      if (t !== undefined) for (const part of parseTransition(resolve(t))) if (part.easing && part.durationMs > 0) addEasing(part.easing.css, 1);
      const tf = decls.get("transition-timing-function");
      if (tf !== undefined) for (const tok of splitTopLevel(resolve(tf))) addEasing(tok, 1);
    }
    for (const u of uses) if (u.easing) addEasing(u.easing.css, 1);
    if (easingUses.length) caveats.push("easing from the CSS: the page reading has none");
  }
  if (truncated) caveats.push(`${truncated} easing value(s) cut at a comma with no single completion in the CSS`);
  const familyCount = new Map<EasingFamily, number>();
  let easingTotal = 0;
  for (const u of easingUses) { familyCount.set(u.parsed.family, (familyCount.get(u.parsed.family) ?? 0) + u.count); easingTotal += u.count; }
  const shares: Partial<Record<EasingFamily, number>> = {};
  let family: EasingFamily | null = null;
  for (const f of EASING_FAMILIES) {
    const c = familyCount.get(f);
    if (!c) continue;
    shares[f] = round3(c / easingTotal);
    if (family === null || c > familyCount.get(family)!) family = f;
  }
  let curve: Bezier | null = null;
  if (family) {
    const byCurve = new Map<string, { b: Bezier; n: number }>();
    for (const u of easingUses) if (u.parsed.family === family && u.parsed.bezier) { const k = u.parsed.bezier.join(","); const e = byCurve.get(k) ?? { b: u.parsed.bezier, n: 0 }; e.n += u.count; byCurve.set(k, e); }
    let best: { b: Bezier; n: number } | undefined;
    for (const e of byCurve.values()) if (!best || e.n > best.n) best = e;
    curve = best ? [...best.b] as Bezier : null;
  }

  // Hover: the page reading's measured deltas (identity transforms dropped) plus :hover rules on selectors the page holds.
  const counts = Object.fromEntries(HOVER_STYLES.map((s) => [s, 0])) as Record<HoverStyle, number>;
  const deltas = Array.isArray(motion?.interactiveDeltas) ? motion!.interactiveDeltas : undefined;
  let demTransform = 0, demLift = 0, demShadow = 0;
  for (const d of deltas ?? []) {
    const styles = new Set<HoverStyle>();
    let known = false;
    let lifted = false;
    for (const [rawKey, v] of Object.entries((d?.delta ?? {}) as Record<string, unknown>)) {
      const k = rawKey.toLowerCase();
      const from = typeof v === "string" ? undefined : (v as { from?: string })?.from;
      const to = typeof v === "string" ? v : (v as { to?: string })?.to;
      if (COLOUR_PROPS.has(k) || /color$/.test(k)) { styles.add("colour"); known = true; }
      else if (k === "opacity") { styles.add("fade"); known = true; }
      else if (TRANSFORM_PROPS.has(k)) {
        known = true;
        const tm = transformMotion(from, to, k);
        if (tm.identity) continue;
        demTransform++;
        if (tm.lift) { styles.add("lift"); lifted = true; }
        if (tm.scale) styles.add("scale");
        if (tm.other) styles.add("transform");
      } else if (k === "box-shadow") {
        known = true;
        styles.add("shadow");
        if (outerBlurPx(String(to ?? "")) > outerBlurPx(String(from ?? "none"))) { demShadow++; lifted = true; }
      } else if (k.startsWith("text-decoration")) {
        known = true;
        if (/underline/.test(String(to ?? "")) && !/underline/.test(String(from ?? ""))) styles.add("underline");
      }
    }
    if (!known) {
      const pat = String(d?.pattern ?? "");
      if (pat === "color-shift") styles.add("colour");
      else if (/^fade/.test(pat)) styles.add("fade");
    }
    if (lifted) demLift++;
    for (const s of styles) counts[s]++;
  }
  const cssHover = { rules: 0, transform: 0, lift: 0, example: "", liftExample: "" };
  const bySelector = new Map<string, CssRule[]>();
  for (const r of page.rules) {
    if (inVariantBlock(r.at)) continue;
    for (const s of splitSelectorList(r.selector)) { const k = s.replace(/\s+/g, " "); bySelector.set(k, [...(bySelector.get(k) ?? []), r]); }
  }
  // Where each custom property is read: a :hover rule that only sets --x moves whatever the page's rules draw with var(--x).
  const customUsers = new Map<string, { property: string; value: string }[]>();
  for (const { decls } of live) for (const [p, v] of decls) {
    if (p.startsWith("--") || !/var\(/i.test(v)) continue;
    for (const m of v.matchAll(/(?<![\w-])var\(\s*(--[\w-]+)/gi)) customUsers.set(m[1], [...(customUsers.get(m[1]) ?? []), { property: p, value: v }]);
  }
  const restOf = (items: string[], property: string): string | undefined => {
    let out: string | undefined;
    for (const item of items) for (const r of bySelector.get(item.replace(/:hover\b/g, "").replace(/\s+/g, " ").trim()) ?? []) { const v = effective(r).get(property); if (v !== undefined) out = resolve(v); }
    return out;
  };
  for (const { rule, decls } of live) {
    const hoverItems = splitSelectorList(rule.selector).filter((s) => /:hover\b/.test(s) && present(s));
    if (!hoverItems.length) continue;
    cssHover.rules++;
    const styles = new Set<HoverStyle>();
    let lift = false, transformed = false;
    // The rule's own declarations, and for each custom property it sets, the declarations that read it.
    const effects: { property: string; value: string; rest?: string }[] = [];
    for (const [p, raw] of decls) {
      if (!p.startsWith("--")) { effects.push({ property: p, value: resolve(raw), rest: restOf(hoverItems, p) }); continue; }
      const over = new Map([[p, raw]]);
      for (const u of customUsers.get(p) ?? []) effects.push({ property: u.property, value: resolveVars(u.value, page.custom, over).value, rest: resolve(u.value) });
    }
    for (const { property: p, value: v, rest } of effects) {
      if (COLOUR_PROPS.has(p)) styles.add("colour");
      else if (p === "opacity") { if (rest === undefined || rest.trim() !== v.trim()) styles.add("fade"); }
      else if (TRANSFORM_PROPS.has(p)) {
        const tm = transformMotion(rest, v, p);
        if (tm.identity) continue;
        transformed = true;
        if (tm.lift) { styles.add("lift"); lift = true; }
        if (tm.scale) styles.add("scale");
        if (tm.other) styles.add("transform");
      } else if (p === "box-shadow") {
        styles.add("shadow");
        if (outerBlurPx(v) > outerBlurPx(rest)) lift = true;
      } else if (p === "text-decoration" || p === "text-decoration-line") {
        if (/underline/.test(v) && !/underline/.test(rest ?? "")) styles.add("underline");
      }
    }
    if (transformed) { cssHover.transform++; if (!cssHover.example) cssHover.example = hoverItems[0]; }
    if (lift) { cssHover.lift++; if (!cssHover.liftExample) cssHover.liftExample = hoverItems[0]; }
    for (const s of styles) counts[s]++;
  }
  let dominant: HoverStyle | null = null;
  for (const s of HOVER_STYLES) if (counts[s] > 0 && (dominant === null || counts[s] > counts[dominant])) dominant = s;

  // Keyframes: declared in the CSS, deduped by name (the last definition wins, as in the cascade).
  const kfByName = new Map<string, CssKeyframes>();
  for (const k of page.keyframes) if (!inVariantBlock(k.at)) kfByName.set(k.name, k);
  const keyframes: (MotionKeyframe & { shape: KeyframeShape; xLoopUsed: boolean })[] = [];
  for (const [name, k] of kfByName) {
    const shape = keyframeShape(k, resolve);
    const run = running.get(name);
    const used = running.has(name) || uses.some((u) => u.name === name);
    const usesOf = (running.has(name) ? allUses : uses).filter((u) => u.name === name);
    const infiniteLinear = usesOf.some((u) => u.infinite && (u.easing?.family ?? run?.easing?.family) === "linear");
    const kind = keyframeKind(shape, { name, label: run?.label, infiniteLinear });
    keyframes.push({ name, ...(run?.label ? { label: run.label } : {}), kind, used, shape, xLoopUsed: used && infiniteLinear && isXLoop(shape) });
  }
  const names = [...keyframes.filter((k) => k.used), ...keyframes.filter((k) => !k.used)].slice(0, MAX_KEYFRAME_NAMES).map(({ name, label, kind, used }) => ({ name, ...(label ? { label } : {}), kind, used }));

  // Scroll-driven declarations, and which timelines they name.
  let scrollDriven = 0;
  const viewTimelines = new Set<string>(), scrollTimelines = new Set<string>();
  for (const { decls } of live) {
    for (const p of ["view-timeline", "view-timeline-name"]) { const v = decls.get(p); if (v && !/^none$/i.test(v)) { scrollDriven++; viewTimelines.add(v.trim().split(/\s+/)[0]); } }
    for (const p of ["scroll-timeline", "scroll-timeline-name"]) { const v = decls.get(p); if (v && !/^none$/i.test(v)) { scrollDriven++; scrollTimelines.add(v.trim().split(/\s+/)[0]); } }
  }
  let viewTimelineRules = 0, scrollTransformRules = 0, fixedBackgrounds = 0;
  for (const { decls } of live) {
    const tl = decls.get("animation-timeline");
    if (tl && !/^(auto|none)$/i.test(tl.trim())) {
      scrollDriven++;
      const v = tl.trim();
      if (/\bview\(/i.test(v) || viewTimelines.has(v)) viewTimelineRules++;
      else if (/\bscroll\(/i.test(v) || scrollTimelines.has(v)) {
        const animates = ruleAnimations(decls, resolve).some((u) => { const k = kfByName.get(u.name); return k ? keyframeShape(k, resolve).changed.has("transform") || keyframeShape(k, resolve).translate : false; });
        if (animates) scrollTransformRules++;
      }
    }
    const ba = decls.get("background-attachment");
    const bg = decls.get("background");
    if ((ba && /\bfixed\b/i.test(ba)) || (bg && splitTopLevel(bg, " ").some((t) => /^fixed$/i.test(t)))) fixedBackgrounds++;
  }

  // Sticky or fixed rules on a header selector the page holds.
  let stickyHeaderRules = 0, stickyExample = "";
  for (const { rule, decls } of live) {
    const pos = decls.get("position");
    if (!pos || !/^(?:-webkit-)?(sticky|fixed)$/i.test(pos.trim())) continue;
    const item = splitSelectorList(rule.selector).find((s) => present(s) && /(?:^|[\s>+~])header\b|[.#][\w-]*(?:header|navbar|topbar|masthead|site-nav|nav-bar|appbar)[\w-]*/i.test(s) && !/:hover\b/.test(s));
    if (item) { stickyHeaderRules++; if (!stickyExample) stickyExample = item; }
  }

  const h = htmlFacts(html, tags);
  const htmlReadable = html.trim().length > 0;
  const deepSteps = probe ? probe.steps.filter((y) => y >= HEADER_DEPTH_VIEWPORTS * probe.viewport.height).length : 0;

  // ---- patterns ----
  const patterns = {} as Record<MotionPattern, PatternVerdict>;
  const cacheAbsent = (detail: string): Ev[] => {
    const out: Ev[] = [];
    if (deltas) out.push({ source: measured, detail: `${detail}: none in ${deltas.length} measured hover deltas`, conf: "medium" });
    if (cssReadable) out.push({ source: "css", detail: `${detail}: none in ${cssHover.rules} :hover rules on the page`, conf: "medium" });
    return out;
  };
  for (const name of MOTION_PATTERNS) {
    const yes: Ev[] = [], no: Ev[] = [];
    let cap: SignatureConfidence = "high";
    switch (name) {
      case "hover_transform": {
        if (demTransform) yes.push({ source: measured, detail: `${demTransform} hover delta(s) with a non-identity transform`, conf: "high" });
        if (cssHover.transform) yes.push({ source: "css", detail: `${cssHover.transform} :hover transform(s) on page selectors, e.g. ${cut(cssHover.example)}`, conf: "medium" });
        if (!yes.length) no.push(...cacheAbsent("hover transform"));
        cap = "medium";
        break;
      }
      case "hover_lift": {
        if (demLift) yes.push({ source: measured, detail: `${demLift} hover delta(s) move up or grow their shadow`, conf: "high" });
        if (cssHover.lift) yes.push({ source: "css", detail: `${cssHover.lift} :hover rule(s) move up or deepen the shadow, e.g. ${cut(cssHover.liftExample)}`, conf: "medium" });
        if (!yes.length) no.push(...cacheAbsent("hover lift"));
        cap = "medium";
        break;
      }
      case "marquee": {
        if (h.marquees) yes.push({ source: "html", detail: `${h.marquees} <marquee> element(s)`, conf: "high" });
        const loops = keyframes.filter((k) => k.xLoopUsed);
        if (loops.length) yes.push({ source: "css", detail: `infinite linear keyframes translating X by ${loops[0].shape.xSpanPct}%: ${cut(loops.map((k) => k.name).join(", "))}`, conf: "medium" });
        const named = keyframes.filter((k) => k.used && (isMarqueeName(k.name) || isMarqueeName(k.label)));
        if (named.length) yes.push({ source: "css", detail: `running keyframes named for a marquee: ${cut(named.map((k) => k.name).join(", "))}`, conf: "medium" });
        if (probe) {
          const moving = probe.timeDriven.filter((s) => !s.rotatesOrScales && Math.abs(s.dx) >= MARQUEE_PROBE_MIN_DX && Math.abs(s.dy) <= Math.abs(s.dx) / 2);
          if (moving.length) yes.push({ source: "render", detail: `${moving.length} element(s) moving sideways on time alone (largest ${Math.max(...moving.map((s) => Math.abs(s.dx))).toFixed(1)} px in 250 ms)`, conf: "medium" });
          else no.push({ source: "render", detail: `nothing moved sideways on time alone (${probe.timeDriven.length} time samples)`, conf: "medium" });
        }
        if (!yes.length && (htmlReadable || cssReadable)) no.push({ source: cssReadable ? "css" : "html", detail: `no <marquee>, and none of ${kfByName.size} keyframes is a running infinite linear X loop`, conf: "medium" });
        cap = "medium";
        break;
      }
      case "tab_switching": {
        if (h.tablists && h.tabs >= 2 && h.selectedTabs) yes.push({ source: "html", detail: `${h.tablists} tablist(s) with ${h.tabs} tabs, ${h.selectedTabs} carrying aria-selected`, conf: "medium" });
        if (probe) {
          if (probe.tabs.tablists && probe.tabs.visibleTabs >= 2) yes.push({ source: "render", detail: `${probe.tabs.visibleTabs} visible tabs in ${probe.tabs.tablists} tablist(s)`, conf: "high" });
          else no.push({ source: "render", detail: `no tablist with two visible tabs (${probe.tabs.tablists} tablists, ${probe.tabs.visibleTabs} visible tabs)`, conf: "medium" });
        }
        if (!yes.length && htmlReadable) no.push({ source: "html", detail: `no tablist with two tabs and aria-selected (${h.tablists} tablists, ${h.tabs} tabs)`, conf: "medium" });
        cap = "medium";
        break;
      }
      case "accordion": {
        const details = Math.min(h.details, h.summaries);
        if (details >= ACCORDION_DETAILS_MIN) yes.push({ source: "html", detail: `${details} <details> with <summary> outside the navigation`, conf: "medium" });
        if (h.expandedControls >= ACCORDION_EXPANDED_MIN) yes.push({ source: "html", detail: `${h.expandedControls} aria-expanded controls with aria-controls outside the navigation`, conf: "medium" });
        if (!yes.length && htmlReadable) no.push({ source: "html", detail: `${details} details/summary and ${h.expandedControls} aria-expanded controls outside the navigation`, conf: "medium" });
        cap = "medium";
        break;
      }
      case "video_background": {
        if (h.heroVideos) yes.push({ source: "html", detail: `${h.heroVideos} autoplay <video> in the first section`, conf: "medium" });
        if (probe) {
          const big = probe.videos.filter((v) => v.viewportShare >= VIDEO_MIN_SHARE && (v.autoplay || v.playing));
          if (big.length) yes.push({ source: "render", detail: `a playing video covers ${(Math.max(...big.map((v) => v.viewportShare)) * 100).toFixed(0)}% of the first viewport`, conf: "high" });
          else no.push({ source: "render", detail: `no autoplaying video covers ${VIDEO_MIN_SHARE * 100}% of the first viewport (${probe.videos.length} videos)`, conf: "medium" });
        }
        if (!yes.length && htmlReadable && h.videos === 0) no.push({ source: "html", detail: "no <video> in the page", conf: "high" });
        break;
      }
      case "carousel": {
        if (h.carouselRoles) yes.push({ source: "html", detail: `${h.carouselRoles} element(s) with a carousel or slide role description`, conf: "medium" });
        if (h.sliderClasses) yes.push({ source: "html", detail: `${h.sliderClasses} element(s) with a carousel or slider class`, conf: "low" });
        if (probe) {
          const tracks = probe.tracks.filter((t) => t.overflowing >= CAROUSEL_MIN_OVERFLOW);
          if (tracks.length) yes.push({ source: "render", detail: `${tracks.length} horizontal track(s) with ${Math.max(...tracks.map((t) => t.overflowing))} children overflowing`, conf: "medium" });
          else no.push({ source: "render", detail: `no horizontal track with ${CAROUSEL_MIN_OVERFLOW} children overflowing (${probe.tracks.length} tracks)`, conf: "medium" });
        }
        break;
      }
      case "sticky_header": {
        if (stickyHeaderRules) yes.push({ source: "css", detail: `${stickyHeaderRules} sticky or fixed rule(s) on a header selector, e.g. ${cut(stickyExample)}`, conf: "low" });
        if (probe && deepSteps >= HEADER_MIN_STEPS) {
          const hd = probe.header;
          const deep = hd ? hd.steps.filter((s) => s.scrollY >= HEADER_DEPTH_VIEWPORTS * probe.viewport.height && s.visible && s.width >= HEADER_MIN_WIDTH_SHARE * probe.viewport.width) : [];
          const tops = deep.map((s) => s.top).sort((a, b) => a - b);
          const held = tops.length ? tops[Math.floor(tops.length / 2)] : NaN;
          const inBand = Number.isFinite(held) && held >= -HEADER_PIN_PX && held <= HEADER_TOP_BAND * probe.viewport.height;
          const pinned = inBand ? deep.filter((s) => Math.abs(s.top - held) <= HEADER_PIN_PX).length : 0;
          if (hd && pinned >= HEADER_MIN_STEPS) yes.push({ source: "render", detail: `header held at ${held} px from the top at ${pinned} scroll steps past ${HEADER_DEPTH_VIEWPORTS} viewports`, conf: "high" });
          else if (hd) no.push({ source: "render", detail: `header pinned at ${pinned} of ${deepSteps} scroll steps past ${HEADER_DEPTH_VIEWPORTS} viewports`, conf: "medium" });
          else no.push({ source: "render", detail: "no header found by the probe", conf: "low" });
        }
        break;
      }
      case "scroll_reveal": {
        if (h.revealMarkers >= REVEAL_MIN) yes.push({ source: "html", detail: `${h.revealMarkers} elements with reveal-on-scroll markers`, conf: "medium" });
        if (viewTimelineRules) yes.push({ source: "css", detail: `${viewTimelineRules} rule(s) animating on a view() timeline`, conf: "medium" });
        if (probe) {
          if (probe.revealedOnScroll >= REVEAL_MIN) yes.push({ source: "render", detail: `${probe.revealedOnScroll} elements went from hidden to visible during the scroll`, conf: "high" });
          else if (probe.hiddenBelowFold >= REVEAL_MIN) yes.push({ source: "render", detail: `${probe.hiddenBelowFold} elements hidden below the fold before the scroll`, conf: "medium" });
          else no.push({ source: "render", detail: `${probe.hiddenBelowFold} hidden below the fold, ${probe.revealedOnScroll} revealed during the scroll`, conf: "medium" });
        }
        break;
      }
      case "parallax": {
        if (fixedBackgrounds) yes.push({ source: "css", detail: `${fixedBackgrounds} rule(s) with a fixed background attachment`, conf: "low" });
        if (scrollTransformRules) yes.push({ source: "css", detail: `${scrollTransformRules} rule(s) moving a transform on a scroll() timeline`, conf: "medium" });
        if (h.parallaxMarkers) yes.push({ source: "html", detail: `${h.parallaxMarkers} element(s) with data-speed or data-parallax`, conf: "medium" });
        if (probe && probe.steps.length >= 2) {
          const moved = probe.scrollTranslates.filter((s) => s.deltaPx >= PARALLAX_MIN_PX && !s.timeDriven);
          if (moved.length) yes.push({ source: "render", detail: `${moved.length} element(s) translate with the scroll (largest ${Math.max(...moved.map((s) => s.deltaPx)).toFixed(0)} px)`, conf: "medium" });
          else no.push({ source: "render", detail: `no element translated ${PARALLAX_MIN_PX} px with the scroll`, conf: "medium" });
        }
        break;
      }
    }
    patterns[name] = patternVerdict(yes, no, cap);
  }

  const contexts: Record<string, MotionContext> = {};
  for (const [k, c] of Object.entries(motion?.contexts ?? {})) {
    if (!c || typeof c !== "object") continue;
    contexts[k] = {
      count: typeof c.count === "number" ? c.count : 0,
      durationsMs: list(c.durations).map((d) => parseDurationMs(d)).filter((x): x is number => x !== undefined),
      easing: typeof c.easing === "string" ? c.easing : null,
      props: list(c.props).filter((p): p is string => typeof p === "string"),
    };
  }

  return {
    version: MOTION_SIGNATURE_VERSION,
    durations: { source: durationSource, scale: stats.scale, medianMs: stats.medianMs, p90Ms: stats.p90Ms, tempo: tempoOf(stats.medianMs), distinct: stats.distinct, total: stats.total },
    easing: { family, curve, shares, truncated },
    hover: { dominant, counts },
    keyframes: { declared: kfByName.size, used: keyframes.filter((k) => k.used).length, names },
    scrollDriven,
    contexts,
    patterns,
    render: probe ? "measured" : "not_measured",
    caveats,
  };
}
