/**
 * Shared motion parsers (WP0). Our motion module, the Taste mapping and the raw Dembrandt baseline all read times,
 * easings and keyframe names through these, so a benchmark difference is an extractor difference, never a parser
 * one. Pure.
 */
import type { Bezier, EasingFamily } from "./signatures.js";

const TIME_RE = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(ms|s)?$/i;

/**
 * A CSS time as milliseconds: "0.08s" is 80, "150ms" is 150, ".3s" is 300, a bare "0" is 0. A number is taken as
 * milliseconds already (Dembrandt's `ms`). Rounded to a thousandth of a millisecond so 0.451754s reads 451.754, not
 * 451.75399999999996. Negative times (delays) are returned as such; anything else (auto, var(), a unitless
 * non-zero) is undefined.
 */
export function parseDurationMs(value: string | number | null | undefined): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  const m = TIME_RE.exec(value.trim());
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return undefined;
  const unit = m[2]?.toLowerCase();
  if (!unit) return n === 0 ? 0 : undefined;
  const ms = unit === "s" ? Math.round(n * 1e6) / 1e3 : Math.round(n * 1e3) / 1e3;
  return ms === 0 ? 0 : ms; // never -0
}

/** The keyword timing functions as the CSS spec defines their curves. `initial` is the initial value, ease. */
export const KEYWORD_BEZIERS: Readonly<Record<"ease" | "linear" | "ease-in" | "ease-out" | "ease-in-out", Bezier>> = {
  ease: [0.25, 0.1, 0.25, 1],
  linear: [0, 0, 1, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

/** How far a control point (or a sampled value) must sit off the diagonal before a start or an end counts as slow or fast. */
export const EASING_SHAPE_EPS = 0.05;
/** Two curves within this per control point are the same curve (the keyword match). */
const SAME_CURVE = 1e-3;

export type StepPosition = "jump-start" | "jump-end" | "jump-none" | "jump-both";

export interface ParsedEasing {
  family: EasingFamily;
  /** The curve's control points: a keyword's standard curve, or the cubic-bezier as written. Null for steps, linear(), spring() and truncated values. */
  bezier: Bezier | null;
  steps?: { count: number; position: StepPosition };
  /** Stop count of a linear() function. */
  stops?: number;
  /** The curve leaves 0..1 (overshoot, anticipation, bounce). */
  overshoot?: boolean;
  /** Cut at a comma, as Dembrandt lists some animation easings ("cubic-bezier(0.33"): the family is a guess and the curve unknown. */
  truncated?: boolean;
  /** The value lowercased with whitespace collapsed. */
  css: string;
}

/** Split on a separator outside parentheses and quotes: "opacity .2s, transform .3s cubic-bezier(0, 0, .2, 1)" is two parts. */
export function splitTopLevel(value: string, sep: "," | " " = ","): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (const ch of value) {
    if (quote) { cur += ch; if (ch === quote) quote = ""; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    const isSep = sep === " " ? /\s/.test(ch) : ch === sep;
    if (isSep && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Family from the shape: a start is slow when the curve sits under the diagonal there and fast when above it, an end
 * the other way round. start and end are the signed distances from the diagonal near each end (control point y - x
 * for a cubic-bezier, the sampled value minus the position at 25% and 75% for linear()).
 */
function familyFromShape(start: number, end: number): EasingFamily {
  const startSlow = start < -EASING_SHAPE_EPS, startFast = start > EASING_SHAPE_EPS;
  const endSlow = end > EASING_SHAPE_EPS, endFast = end < -EASING_SHAPE_EPS;
  if (startSlow && endSlow) return "ease-in-out";
  if (startFast && endFast) return "custom";
  if (startSlow || endFast) return "ease-in";
  if (startFast || endSlow) return "ease-out";
  return "linear";
}

function bezierFamily(b: Bezier): { family: EasingFamily; overshoot?: boolean } {
  for (const [name, k] of Object.entries(KEYWORD_BEZIERS) as [keyof typeof KEYWORD_BEZIERS, Bezier][]) {
    if (k.every((v, i) => Math.abs(v - b[i]) <= SAME_CURVE)) return { family: name };
  }
  if (b[1] < 0 || b[1] > 1 || b[3] < 0 || b[3] > 1) return { family: "spring", overshoot: true };
  return { family: familyFromShape(b[1] - b[0], b[3] - b[2]) };
}

/** linear(0, 0.25 25% 75%, 1): values with positions, missing positions spread evenly between their neighbours (CSS Easing 2). */
function linearStops(args: string): { value: number; pos: number }[] | undefined {
  const parts = splitTopLevel(args);
  const stops: { value: number; pos?: number }[] = [];
  for (const p of parts) {
    const toks = p.split(/\s+/);
    const value = Number(toks[0]);
    if (!Number.isFinite(value)) return undefined;
    const pcts = toks.slice(1).map((t) => (/^-?\d*\.?\d+%$/.test(t) ? Number(t.slice(0, -1)) / 100 : Number.NaN));
    if (pcts.some((x) => !Number.isFinite(x))) return undefined;
    if (pcts.length === 0) stops.push({ value });
    for (const pos of pcts.slice(0, 2)) stops.push({ value, pos });
  }
  if (stops.length < 2) return undefined;
  if (stops[0].pos === undefined) stops[0].pos = 0;
  if (stops[stops.length - 1].pos === undefined) stops[stops.length - 1].pos = 1;
  // A position is never less than any before it.
  let max = -Infinity;
  for (const s of stops) if (s.pos !== undefined) { if (s.pos < max) s.pos = max; max = s.pos; }
  for (let i = 0; i < stops.length; i++) {
    if (stops[i].pos !== undefined) continue;
    let j = i;
    while (stops[j].pos === undefined) j++;
    const a = stops[i - 1].pos!, b = stops[j].pos!;
    for (let k = i; k < j; k++) stops[k].pos = a + ((b - a) * (k - i + 1)) / (j - i + 1);
    i = j;
  }
  return stops as { value: number; pos: number }[];
}

function sampleLinear(stops: { value: number; pos: number }[], x: number): number {
  if (x <= stops[0].pos) return stops[0].value;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (x <= b.pos) return b.pos === a.pos ? b.value : a.value + ((b.value - a.value) * (x - a.pos)) / (b.pos - a.pos);
  }
  return stops[stops.length - 1].value;
}

/**
 * One timing function to a family and a curve. Keywords map to their standard béziers and keep their own family; a
 * cubic-bezier equal to a keyword's curve takes that keyword; one whose y leaves 0..1 is spring (overshoot);
 * otherwise the shape decides (slow start and slow end ease-in-out, slow start ease-in, slow end ease-out, on the
 * diagonal linear, fast at both ends custom). steps() and step-start/step-end are steps. linear() is spring when it
 * overshoots, else classified by its shape at 25% and 75%. spring(...) is spring. A value cut at a comma is
 * truncated: family from its function name, curve null. Undefined for what is not a timing function (var(),
 * inherit, a time).
 */
export function parseEasing(value: string | null | undefined): ParsedEasing | undefined {
  if (typeof value !== "string") return undefined;
  const css = value.trim().toLowerCase().replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
  if (!css) return undefined;
  if (css === "initial") return { family: "ease", bezier: [...KEYWORD_BEZIERS.ease], css };
  if (Object.prototype.hasOwnProperty.call(KEYWORD_BEZIERS, css)) {
    const k = css as keyof typeof KEYWORD_BEZIERS;
    return { family: k, bezier: [...KEYWORD_BEZIERS[k]], css };
  }
  if (css === "step-start") return { family: "steps", bezier: null, steps: { count: 1, position: "jump-start" }, css };
  if (css === "step-end") return { family: "steps", bezier: null, steps: { count: 1, position: "jump-end" }, css };
  const fn = /^([a-z-]+)\((.*)$/.exec(css);
  if (!fn) return undefined;
  const name = fn[1];
  const closed = fn[2].endsWith(")");
  const args = closed ? fn[2].slice(0, -1) : fn[2];
  if (!closed) {
    if (name === "cubic-bezier") return { family: "custom", bezier: null, truncated: true, css };
    if (name === "steps") return { family: "steps", bezier: null, truncated: true, css };
    if (name === "linear") return { family: "custom", bezier: null, truncated: true, css };
    if (name === "spring") return { family: "spring", bezier: null, truncated: true, css };
    return undefined;
  }
  if (name === "cubic-bezier") {
    const nums = splitTopLevel(args).map(Number);
    if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n))) return undefined;
    const b = nums.map(round3) as Bezier;
    if (b[0] < 0 || b[0] > 1 || b[2] < 0 || b[2] > 1) return undefined; // x outside 0..1 is invalid CSS
    const f = bezierFamily(b);
    return { family: f.family, bezier: b, ...(f.overshoot ? { overshoot: true } : {}), css };
  }
  if (name === "steps") {
    const [n, pos] = splitTopLevel(args);
    const count = Number(n);
    if (!Number.isInteger(count) || count < 1) return undefined;
    const p = (pos ?? "jump-end").trim();
    const position: StepPosition | undefined = p === "start" || p === "jump-start" ? "jump-start" : p === "end" || p === "jump-end" ? "jump-end" : p === "jump-none" ? "jump-none" : p === "jump-both" ? "jump-both" : undefined;
    if (!position) return undefined;
    return { family: "steps", bezier: null, steps: { count, position }, css };
  }
  if (name === "linear") {
    const stops = linearStops(args);
    if (!stops) return undefined;
    const overshoot = stops.some((s) => s.value < -SAME_CURVE || s.value > 1 + SAME_CURVE);
    if (overshoot) return { family: "spring", bezier: null, stops: stops.length, overshoot: true, css };
    const family = familyFromShape(sampleLinear(stops, 0.25) - 0.25, sampleLinear(stops, 0.75) - 0.75);
    return { family, bezier: null, stops: stops.length, css };
  }
  if (name === "spring") return { family: "spring", bezier: null, css };
  return undefined;
}

/**
 * A keyframe name as the CSS declares it and the readable label a reporter attached: "kq3vzt (slideFadeIn)" is
 * {css: "kq3vzt", label: "slideFadeIn"}, "fadeIn" is {css: "fadeIn"}. Case is kept (keyframe names are case
 * sensitive); quotes around a string name are dropped.
 */
export function keyframeKey(name: string): { css: string; label?: string } {
  const t = name.trim();
  const m = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(t);
  const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  if (m && m[1].trim()) {
    const label = unquote(m[2]);
    return { css: unquote(m[1]), ...(label ? { label } : {}) };
  }
  return { css: unquote(t) };
}

export interface TransitionPart {
  /** The property transitioned, lowercased; "all" when the part names none. */
  property: string;
  durationMs: number;
  delayMs: number;
  /** The timing function as written; undefined when the part has none (CSS then uses ease). */
  easing?: ParsedEasing;
  /** The part still holds a var() the caller did not resolve; its times and easing may be missing. */
  unresolved?: true;
}

/**
 * A `transition` shorthand value to its parts: "opacity .2s ease-out, transform 150ms cubic-bezier(0, 0, .2, 1) 50ms"
 * is two parts. The first time is the duration, the second the delay; a leading "transition:" and a trailing
 * "!important" or ";" are tolerated. "none" is no parts. Resolve var() before calling for a full reading.
 */
export function parseTransition(value: string): TransitionPart[] {
  const v = value.trim().replace(/^transition\s*:\s*/i, "").replace(/\s*;\s*$/, "").replace(/\s*!important\s*$/i, "").trim();
  if (!v || /^none$/i.test(v)) return [];
  const out: TransitionPart[] = [];
  for (const part of splitTopLevel(v)) {
    const toks = splitTopLevel(part, " ");
    let property: string | undefined;
    let durationMs: number | undefined;
    let delayMs: number | undefined;
    let easing: ParsedEasing | undefined;
    let unresolved = false;
    for (const tok of toks) {
      if (/^var\(/i.test(tok)) { unresolved = true; continue; }
      if (/^allow-discrete$|^normal$/i.test(tok)) continue;
      const time = /\d(ms|s)$/i.test(tok) ? parseDurationMs(tok) : undefined;
      if (time !== undefined) { if (durationMs === undefined) durationMs = time; else if (delayMs === undefined) delayMs = time; continue; }
      const e = easing ? undefined : parseEasing(tok);
      if (e) { easing = e; continue; }
      if (!property && /^-?[a-z][a-z0-9-]*$/i.test(tok)) property = tok.toLowerCase();
    }
    if (property === "none" && durationMs === undefined) continue;
    out.push({ property: property ?? "all", durationMs: Math.max(0, durationMs ?? 0), delayMs: delayMs ?? 0, ...(easing ? { easing } : {}), ...(unresolved ? { unresolved: true as const } : {}) });
  }
  return out;
}
