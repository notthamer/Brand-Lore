import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrandProvider, ExtractInput, ExtractOutput } from "./types.js";
import { chroma, contrastRatio, isNeutral, lightness, normaliseHex, radiusBucket, shadowDepth, type BrandSystem, type PaletteEntry } from "../extract/schema.js";
import { RetryableError, withBackoff } from "../util/backoff.js";
import { log } from "../util/log.js";
import { durationStats, tempoOf } from "../extract/motion.js";
import { keyframeKey, parseDurationMs, parseEasing, parseTransition, splitTopLevel, type ParsedEasing } from "../extract/motionparse.js";
import {
  EASING_FAMILIES, HOVER_STYLES, ICON_SIGNATURE_VERSION, MAX_ICON_HASHES, MAX_KEYFRAME_NAMES, MOTION_PATTERNS, MOTION_SIGNATURE_VERSION,
  type Bezier, type EasingFamily, type HoverStyle, type IconColourMode, type IconFamily, type IconFormat, type IconGlyph, type IconSignature,
  type IconStyle, type MotionKeyframe, type MotionPattern, type MotionSignature, type PatternVerdict,
} from "../extract/signatures.js";
import { firstPathKey, svgGeometryHash } from "../util/svghash.js";

export const TASTE_BASE = "https://api.tastelabs.com";
/** Published: an extraction costs 2 credits whatever sections are requested. */
export const TASTE_CREDITS_PER_EXTRACTION = 2;
/** $99 for 600 credits. Override with TASTE_CREDIT_USD in .env ($19/100 = 0.19, $749/6000 = 0.125). */
export const DEFAULT_CREDIT_USD = 0.165;

export interface TasteOptions {
  apiKey: string;
  creditUsd?: number;
  /** null = full extraction (every section). A list reduces time, not credits. */
  sections?: string[] | null;
  pollMs?: number;
  maxMs?: number;
}

export class TasteProvider implements BrandProvider {
  readonly name = "taste" as const;
  constructor(private readonly opts: TasteOptions) {}

  private headers() {
    return { "X-API-Key": this.opts.apiKey, "Content-Type": "application/json" };
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    return withBackoff(
      async () => {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 20_000);
        try {
          const res = await fetch(`${TASTE_BASE}${path}`, { ...init, headers: { ...this.headers(), ...(init.headers ?? {}) }, signal: ctl.signal });
          if (res.status === 429 || res.status >= 500) throw new RetryableError(`Taste ${res.status}`, res.status);
          return res;
        } catch (err) {
          if (err instanceof RetryableError) throw err;
          throw new RetryableError(`Taste network: ${(err as Error).message}`);
        } finally {
          clearTimeout(timer);
        }
      },
      { attempts: 5, baseMs: 3000, onRetry: (err, delay, n) => log.warn(`${err.message}, retry ${n} in ${(delay / 1000).toFixed(0)}s`) },
    );
  }

  async submit(url: string): Promise<string> {
    const body: Record<string, unknown> = { url };
    if (this.opts.sections && this.opts.sections.length) body.sections = this.opts.sections;
    const res = await this.request("/design/submissions", { method: "POST", body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { submission_id?: string; detail?: unknown };
    if (!res.ok || !json.submission_id) throw new Error(`Taste submit failed (${res.status}): ${JSON.stringify(json.detail ?? json).slice(0, 300)}`);
    return json.submission_id;
  }

  async pollResult(id: string): Promise<TasteResult> {
    const pollMs = this.opts.pollMs ?? 10_000;
    const deadline = Date.now() + (this.opts.maxMs ?? 15 * 60_000);
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, pollMs));
      let res: Response;
      try {
        res = await this.request(`/design/submissions/${id}/result`);
      } catch (err) {
        log.warn(`Taste poll ${id}: ${(err as Error).message}`);
        continue;
      }
      if (res.status === 409) continue; // not ready
      const body = (await res.json().catch(() => ({}))) as TasteResult;
      if (body.status === "completed" || body.status === "failed") return body;
    }
    throw new Error(`Taste submission ${id} did not finish within ${(this.opts.maxMs ?? 900_000) / 60_000} min`);
  }

  async extract(input: ExtractInput): Promise<ExtractOutput> {
    const t0 = Date.now();
    const submissionId = await this.submit(input.archiveUrl);
    log.info(`${input.month} taste submitted ${submissionId}`);
    const result = await this.pollResult(submissionId);
    if (result.status !== "completed" || !result.result?.design_system) {
      throw new Error(`Taste extraction failed: ${JSON.stringify(result.error ?? result.status).slice(0, 300)}`);
    }
    const brand = normaliseTaste(result.result.design_system);
    const logo = await downloadTasteLogo(result.result.design_system, input.assetDir, input.month);
    if (logo) brand.logo = logo;
    const credits = TASTE_CREDITS_PER_EXTRACTION;
    return {
      brand, raw: result, submissionId, ms: Date.now() - t0,
      cost: { credits, usd: +(credits * (this.opts.creditUsd ?? DEFAULT_CREDIT_USD)).toFixed(3) },
    };
  }
}

// ---- Taste result shape (only what we read) ----

export interface TasteResult {
  submission_id?: string;
  status?: string;
  error?: unknown;
  cache_hit?: boolean;
  accepted_at?: string;
  completed_at?: string;
  result?: { design_system?: TasteDesignSystem; artifacts?: unknown };
}

interface TasteColor { name?: string; hex?: string; type?: string; shades?: unknown[]; rules?: { description?: string; when_to_use?: string[] } }
interface TasteFontVariant { name?: string; role?: string; specs?: { font_weight?: string }; technical?: { font_family_css?: string } }
export interface TasteDesignSystem {
  profile?: { style_classification?: { primary_style?: string }; visual_language?: { keywords?: string[] } };
  colors?: { baseline?: TasteColor[]; secondary?: TasteColor[] };
  typography?: Record<string, { variants?: TasteFontVariant[] } | unknown>;
  surfaces?: { solid_colors?: { name?: string; hex?: string }[]; texture_classification?: string[] };
  elevation?: { shadows?: { levels?: { css_value?: string }[] } };
  actions?: { button_list?: { name?: string; usage?: string; specs?: { radius?: string }; visuals?: { default?: { background?: string } } }[] };
  assets?: { logos?: { role?: string; format?: string; url?: string }[] };
  interactions?: TasteInteractions;
  icons?: TasteIconFamily[];
}

/** design_system.interactions: named behaviours, plus transition and keyframe CSS entries Taste wrote down. */
export interface TasteInteractions { global_patterns?: unknown[]; animations?: TasteAnimation[]; insights?: string[] }
export interface TasteAnimation { name?: string; css?: string; description?: string }
/** One design_system.icons entry: a family with a style label, a format, named sizes and SVG examples. */
export interface TasteIconFamily { name?: string; description?: string; when_to_use?: string[]; format?: string; style?: string; sizes?: Record<string, unknown>; examples?: { name?: string; svg_code?: string }[] }

const byLightness = (a: string, b: string) => lightness(a) - lightness(b);

/**
 * Entries that describe the Wayback Machine's own page furniture (banner, capture notices, inside panels), which Taste
 * lists from the archived stylesheet text. They are not the brand's colours.
 */
export const ARCHIVE_FURNITURE = /wayback|capture notice|archive(d)? (banner|toolbar|notice)|\bnotice background\b|inside panel/i;

/**
 * Taste names a colour's job in prose. The text colour is the one whose name or job says body, paragraph or primary
 * text, or a text colour outright; a brand colour described as used "for text links" is not the text colour.
 */
export function isTextColour(name: string, desc: string): boolean {
  const s = `${name} ${desc}`.toLowerCase();
  if (/\btext links?\b|\blink text\b|links? and/.test(s) && !/\b(body|paragraph|primary) text\b/.test(s)) return false;
  return /\b(body|paragraph|primary|main|default) (text|copy)\b|\btext colou?r\b|\bbody copy\b|^\s*text\b/.test(s);
}

/** Taste's rich design_system -> our schema. Rules documented in DECISIONS (Stage 2). */
export function normaliseTaste(ds: TasteDesignSystem): BrandSystem {
  const named: { name: string; hex: string; desc: string; group: "baseline" | "secondary" | "surface"; shades: number }[] = [];
  const furniture = (c: { name?: string; rules?: { description?: string; when_to_use?: string[] } }) => ARCHIVE_FURNITURE.test(`${c.name ?? ""} ${c.rules?.description ?? ""} ${(c.rules?.when_to_use ?? []).join(" ")}`);
  for (const c of ds.colors?.baseline ?? []) { const hex = normaliseHex(c.hex); if (hex && !furniture(c)) named.push({ name: c.name ?? "", hex, desc: `${c.type ?? ""} ${c.rules?.description ?? ""}`, group: "baseline", shades: c.shades?.length ?? 0 }); }
  for (const c of ds.colors?.secondary ?? []) { const hex = normaliseHex(c.hex); if (hex && !furniture(c)) named.push({ name: c.name ?? "", hex, desc: `${c.type ?? ""} ${c.rules?.description ?? ""}`, group: "secondary", shades: c.shades?.length ?? 0 }); }
  const surfaces = (ds.surfaces?.solid_colors ?? [])
    .filter((s) => !ARCHIVE_FURNITURE.test(`${s.name ?? ""} ${(s as { description?: string }).description ?? ""} ${((s as { when_to_use?: string[] }).when_to_use ?? []).join(" ")}`))
    .map((s) => ({ name: s.name ?? "", hex: normaliseHex(s.hex) })).filter((s): s is { name: string; hex: string } => Boolean(s.hex));
  const all = [...named.map((n) => n.hex), ...surfaces.map((s) => s.hex)];

  const buttons = ds.actions?.button_list ?? [];
  const primaryBtn = buttons.find((b) => /primary/i.test(`${b.name ?? ""} ${b.usage ?? ""}`)) ?? buttons[0];
  const cta = normaliseHex(primaryBtn?.visuals?.default?.background) ?? undefined;

  const surface = surfaces.find((s) => /page|background/i.test(s.name))?.hex ?? [...all].sort(byLightness).at(-1) ?? "#FFFFFF";
  // No named text colour: the colour with the most contrast against the page, which on a dark page is the light one.
  const text = named.find((n) => isTextColour(n.name, n.desc))?.hex ?? [...all].filter((h) => h !== surface).sort((a, b) => contrastRatio(b, surface) - contrastRatio(a, surface))[0] ?? "#000000";
  // primary = the brand colour: the most saturated named colour that is not the text or surface colour.
  const chromatic = named.filter((n) => !isNeutral(n.hex) && n.hex !== text && n.hex !== surface && lightness(n.hex) < 0.92 && lightness(n.hex) > 0.08)
    .sort((a, b) => chroma(b.hex) - chroma(a.hex));
  // Same definition as our normaliser: no chromatic brand colour means a monochrome brand, and the primary is the ink.
  const ctaChromatic = cta && !isNeutral(cta) && cta !== surface ? cta : undefined;
  const primary = chromatic[0]?.hex ?? ctaChromatic ?? text;
  // Accent: the next chromatic named colour; surfaces are backgrounds, never the accent.
  const accent = chromatic.filter((n) => n.hex !== primary).sort((a, b) => chroma(b.hex) - chroma(a.hex))[0]?.hex ?? primary;

  const palette: PaletteEntry[] = [];
  const seen = new Set<string>();
  for (const n of [...named, ...surfaces.map((s) => ({ ...s, desc: "", group: "surface" as const }))]) {
    if (seen.has(n.hex)) continue;
    seen.add(n.hex);
    palette.push({ hex: n.hex, name: n.name || undefined });
  }

  const typ = ds.typography ?? {};
  const variants = (k: string): TasteFontVariant[] => ((typ[k] as { variants?: TasteFontVariant[] } | undefined)?.variants ?? []);
  const heading = variants("titles")[0] ?? variants("labels")[0] ?? variants("paragraphs")[0];
  const body = variants("paragraphs")[0] ?? variants("labels")[0] ?? heading;
  const font = (v?: TasteFontVariant) => ({ family: v?.name ?? v?.technical?.font_family_css?.split(",")[0]?.replace(/["']/g, "").trim() ?? "unknown", cssFamily: v?.technical?.font_family_css, weight: v?.specs?.font_weight });

  const radius = radiusBucket(primaryBtn?.specs?.radius);
  const levels = ds.elevation?.shadows?.levels ?? [];

  const logo = (ds.assets?.logos ?? []).filter((l) => /primary/i.test(l.role ?? "")).sort((a, b) => Number(/svg/i.test(b.format ?? "")) - Number(/svg/i.test(a.format ?? "")))[0];
  const motion = tasteMotion(ds.interactions);
  const icons = tasteIcons(ds.icons);

  return {
    colors: { primary, cta, accent, surface, text, palette },
    type: { heading: font(heading), body: font(body) },
    shape: { radius: radius.bucket, radiusPx: radius.px },
    elevation: { shadowDepth: shadowDepth(levels.map((l) => l.css_value ?? "")), shadowLevels: levels.length },
    logo: logo?.url ? { file: logo.url, format: (logo.format ?? "").toLowerCase() } : undefined,
    style: {
      primary: ds.profile?.style_classification?.primary_style ?? null,
      keywords: ds.profile?.visual_language?.keywords ?? [],
      textures: ds.surfaces?.texture_classification ?? [],
    },
    evidence: { primary: chromatic[0] ? "most saturated named colour that is not text or surface" : ctaChromatic ? "chromatic CTA background (no chromatic named colour)" : "monochrome: no chromatic named colour or CTA; primary is the text colour", ...(primaryBtn ? { cta: `primary CTA "${primaryBtn.name ?? ""}" background` } : {}) },
    // Recorded, never scored; built only when Taste returned the section, after every other key.
    ...(motion ? { motion } : {}),
    ...(icons ? { icons } : {}),
  };
}

/** Taste's asset URLs are signed and expire, so the primary logo is downloaded next to the extraction. */
async function downloadTasteLogo(ds: TasteDesignSystem, assetDir: string, month: string): Promise<{ file: string; format: string } | undefined> {
  const logos = (ds.assets?.logos ?? []).filter((l) => /primary/i.test(l.role ?? "") && l.url);
  const pick = logos.find((l) => /svg/i.test(l.format ?? "")) ?? logos[0];
  if (!pick?.url) return undefined;
  try {
    const res = await fetch(pick.url);
    if (!res.ok) return undefined;
    const ext = (pick.format ?? "bin").toLowerCase().replace(/^image\//, "");
    const file = `${month}.logo.${ext}`;
    await mkdir(assetDir, { recursive: true });
    await writeFile(join(assetDir, file), Buffer.from(await res.arrayBuffer()));
    return { file, format: ext };
  } catch {
    return undefined;
  }
}

// ---- Taste interactions and icons -> MotionSignature and IconSignature (benchmark reference, never scored) ----

/** Prefix of the caveat lines that carry a Taste string the mapping has no word for (compare-motion counts them). */
export const TASTE_UNMAPPED = "taste unmapped";

/**
 * Taste's icon style labels by class, frozen before any of our icon output existed (plan, "Taste mapping"). Copied
 * verbatim: a bracketed class is a second reading that also counts as agreement. raster3d has no Taste value, since
 * Taste always reports SVG. A label not listed is unmapped; it is never guessed from its words.
 */
export const TASTE_ICON_STYLE_TABLE = {
  outline: ["Line Art / Monoline", "Monoline / Line Art", "Line Art", "Stroke-based lines / Curves"],
  filled: ["Filled", "Filled Monochrome", "Filled / Silhouette", "Filled / Multi-path", "Filled / Flat"],
  mixed: ["Solid / Monoline", "Solid / Line Art", "Monoline and Filled", "Monoline / Solid", "Monoline / Filled", "Filled and Monoline", "Line Art / Solid Accent [outline]"],
  illustrative: ["Illustrative", "Illustrative / Filled [filled]", "Filled Illustration [filled]", "Filled Illustrative with Strokes [mixed]", "Mixed / Illustrative [mixed]", "Illustrative / Full Color [duotone]", "Filled / Illustrative / Duotone [duotone]"],
  duotone: ["Filled Duo-tone [filled]", "Gradient Filled / Multitone", "Filled / Colorful [filled]", "Geometric / Colored [filled]", "Solid Shapes / Colored Strokes [mixed]"],
  raster3d: [],
} as const satisfies Record<string, readonly string[]>;

/** How one Taste style label reads in our vocabulary: its class, and the bracketed second reading when the table gives one. */
export interface TasteStyleReading { style: IconStyle; second?: IconStyle }

/** Case and spacing are not part of a label: "line art/monoline" is "Line Art / Monoline". */
const styleKey = (label: string) => label.toLowerCase().replace(/\s*\/\s*/g, " / ").replace(/\s+/g, " ").trim();

const STYLE_READINGS: ReadonlyMap<string, TasteStyleReading> = (() => {
  const out = new Map<string, TasteStyleReading>();
  for (const [cls, labels] of Object.entries(TASTE_ICON_STYLE_TABLE) as [keyof typeof TASTE_ICON_STYLE_TABLE, readonly string[]][]) {
    for (const entry of labels) {
      const m = /^(.*?)\s*(?:\[([a-z0-9]+)\])?$/.exec(entry)!;
      out.set(styleKey(m[1]), { style: cls as IconStyle, ...(m[2] ? { second: m[2] as IconStyle } : {}) });
    }
  }
  return out;
})();

/** One Taste icon style label through the frozen table; "unmapped" for any label the table does not list. */
export function tasteIconStyle(label: string | undefined): TasteStyleReading | "unmapped" {
  if (typeof label !== "string" || !label.trim()) return "unmapped";
  return STYLE_READINGS.get(styleKey(label)) ?? "unmapped";
}

/** One transition as an entry's CSS declares it, after the cascade combines its shorthand and longhands. */
export interface TasteTransition { property: string; durationMs: number; easing?: ParsedEasing }

/** Declarations split on ";" outside parentheses and quotes. */
function splitDeclarations(block: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", cur = "";
  for (const ch of block) {
    if (quote) { cur += ch; if (ch === quote) quote = ""; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === ";" && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * The transitions one Taste CSS entry declares. Each rule block is its own cascade: a `transition` shorthand sets
 * every list, a later longhand (`transition-property`, `-duration`, `-timing-function`) replaces its own, and the
 * property list decides how many transitions there are, the other lists repeating as CSS repeats them. An entry
 * that is a @keyframes rule declares none. An unwritten timing function stays undefined (not the CSS default).
 */
export function tasteTransitions(css: string | undefined): TasteTransition[] {
  if (typeof css !== "string" || /^\s*@(?:-webkit-)?keyframes\b/i.test(css)) return [];
  const out: TasteTransition[] = [];
  for (const chunk of css.split("}")) {
    const block = chunk.slice(chunk.lastIndexOf("{") + 1);
    let props: string[] | undefined, durs: number[] | undefined, eases: (ParsedEasing | undefined)[] | undefined;
    let seen = false;
    for (const decl of splitDeclarations(block)) {
      const colon = decl.indexOf(":");
      if (colon < 0) continue;
      const prop = decl.slice(0, colon).trim().toLowerCase().replace(/^-(?:webkit|moz|ms|o)-/, "");
      const value = decl.slice(colon + 1).replace(/\s*!important\s*$/i, "").trim();
      if (prop === "transition") {
        const parts = parseTransition(value);
        props = parts.map((p) => p.property); durs = parts.map((p) => p.durationMs); eases = parts.map((p) => p.easing);
        seen = true;
      } else if (prop === "transition-property") {
        props = splitTopLevel(value).map((v) => v.toLowerCase()); seen = true;
      } else if (prop === "transition-duration") {
        durs = splitTopLevel(value).map((v) => Math.max(0, parseDurationMs(v) ?? 0)); seen = true;
      } else if (prop === "transition-timing-function") {
        eases = splitTopLevel(value).map((v) => parseEasing(v)); seen = true;
      }
    }
    if (!seen) continue;
    const p = props ?? ["all"], d = durs?.length ? durs : [0], e = eases?.length ? eases : [undefined];
    for (let i = 0; i < p.length; i++) {
      if (p[i] === "none") continue;
      const easing = e[i % e.length];
      out.push({ property: p[i], durationMs: d[i % d.length], ...(easing ? { easing } : {}) });
    }
  }
  return out;
}

/** Properties a hover state changes; the typical duration is the median over transitions of these ("all" included). */
const HOVER_AFFECTED = /^(?:all|colou?r|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left))?(?:-color)?|outline(?:-color)?|opacity|transform|translate|scale|rotate|box-shadow|text-shadow|fill|stroke|filter|text-decoration(?:-color|-line|-thickness)?|text-underline-offset)$/;

/** The hover style one transitioned property shows. */
function propertyHover(property: string): HoverStyle | undefined {
  if (/^(?:colou?r|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left))?(?:-color)?|outline(?:-color)?|fill|stroke)$/.test(property)) return "colour";
  if (property === "opacity") return "fade";
  if (property === "box-shadow") return "shadow";
  if (property === "scale") return "scale";
  if (/^(?:transform|translate|rotate)$/.test(property)) return "transform";
  if (/^text-decoration|^text-underline/.test(property)) return "underline";
  return undefined;
}

/** The hover styles one hover entry names: from its transitioned properties and its own words. Lift and scale are kinds of transform and replace it. */
function entryHoverStyles(a: TasteAnimation, transitions: TasteTransition[]): Set<HoverStyle> {
  const styles = new Set<HoverStyle>();
  for (const t of transitions) { const h = propertyHover(t.property); if (h) styles.add(h); }
  const text = `${a.name ?? ""} ${a.description ?? ""} ${a.css ?? ""}`.toLowerCase();
  if (/\blift(?:s|ed|ing)?\b|translatey\(\s*-|translate3d\([^,]*,\s*-/.test(text)) styles.add("lift");
  if (/\bscal(?:e|es|ed|ing)\b/.test(text)) styles.add("scale");
  if (/underline/.test(text)) styles.add("underline");
  if (/\bcolou?rs?\b/.test(text)) styles.add("colour");
  if (/\bfade(?:s|d)?\b|\bopacity\b/.test(text)) styles.add("fade");
  if (/\bshadows?\b/.test(text)) styles.add("shadow");
  if (/\btranslat|\brotat|\bslides?\b|\btransform/.test(text)) styles.add("transform");
  if (styles.has("lift") || styles.has("scale")) styles.delete("transform");
  return styles;
}

/** An entry speaks for hover when it declares a transition (Taste's interactions are hover and state changes) or names hover outright. */
const isHoverEntry = (a: TasteAnimation, transitions: TasteTransition[]) => transitions.length > 0 || /hover/i.test(`${a.name ?? ""} ${a.description ?? ""}`) || /:hover\b/i.test(a.css ?? "");

/** A pattern string as Taste wrote it, in our spelling: "Sticky Header" and "sticky-header" are sticky_header. */
const patternKey = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, "_");

const KEYFRAMES_RE = /@(?:-webkit-)?keyframes\s+("[^"]+"|'[^']+'|[^\s{]+)/gi;

/**
 * Taste's interactions as a MotionSignature, from what Taste wrote down and nothing else (no page evidence, so
 * Taste's mistakes stay Taste's: a sticky_header it lists is present even if the header is not sticky).
 * Patterns: listed in global_patterns is present, a vocabulary pattern not listed is absent, any other string is
 * unmapped (a caveat). Durations from transition entries only: the scale and p90 over every transition, the
 * typical (medianMs) over the hover-affected ones. Easing by mode over the transitions with a written timing
 * function. Hover styles from transition entries and entries that name hover. Keyframes from @keyframes entries or
 * "hash (label)" names; an entry with no CSS and no such name is a JS animation. Taste gives no confidence, so
 * verdicts carry null.
 */
export function tasteMotion(ix: TasteInteractions | undefined): MotionSignature | undefined {
  if (!ix || typeof ix !== "object") return undefined;
  const caveats: string[] = [];
  const entries = Array.isArray(ix.animations) ? ix.animations.filter((a): a is TasteAnimation => Boolean(a) && typeof a === "object") : [];

  const all: { ms: number; count: number }[] = [];
  const hover: { ms: number; count: number }[] = [];
  const familyCount = new Map<EasingFamily, number>();
  const curvesByFamily = new Map<EasingFamily, Map<string, { curve: Bezier; n: number }>>();
  let eased = 0, truncated = 0, jsAnimations = 0, scrollDriven = 0;
  const hoverCounts = Object.fromEntries(HOVER_STYLES.map((h) => [h, 0])) as Record<HoverStyle, number>;
  const keyframes = new Map<string, MotionKeyframe>();

  for (const a of entries) {
    const css = typeof a.css === "string" ? a.css.trim() : "";
    const transitions = tasteTransitions(css);
    for (const t of transitions) {
      if (t.durationMs > 0) {
        all.push({ ms: t.durationMs, count: 1 });
        if (HOVER_AFFECTED.test(t.property)) hover.push({ ms: t.durationMs, count: 1 });
      }
      if (t.easing) {
        if (t.easing.truncated) { truncated++; continue; }
        eased++;
        familyCount.set(t.easing.family, (familyCount.get(t.easing.family) ?? 0) + 1);
        if (t.easing.bezier) {
          const byCurve = curvesByFamily.get(t.easing.family) ?? new Map();
          const k = t.easing.bezier.join(",");
          byCurve.set(k, { curve: t.easing.bezier, n: (byCurve.get(k)?.n ?? 0) + 1 });
          curvesByFamily.set(t.easing.family, byCurve);
        }
      }
    }
    if (isHoverEntry(a, transitions)) for (const h of entryHoverStyles(a, transitions)) hoverCounts[h]++;
    if (/animation-timeline\s*:\s*(?:scroll|view)\(|scroll-timeline|view-timeline/i.test(css)) scrollDriven++;
    const declared = [...css.matchAll(KEYFRAMES_RE)].map((m) => m[1].replace(/^(["'])(.*)\1$/, "$2"));
    const named = keyframeKey(a.name ?? "");
    if (declared.length) {
      for (const name of declared) if (!keyframes.has(name)) keyframes.set(name, { name, ...(named.label ? { label: named.label } : {}), kind: "other", used: true });
    } else if (!css) {
      if (named.label && named.css) { if (!keyframes.has(named.css)) keyframes.set(named.css, { name: named.css, label: named.label, kind: "other", used: true }); }
      else jsAnimations++;
    }
  }

  const stats = durationStats(all);
  const typical = durationStats(hover);
  let family: EasingFamily | null = null;
  for (const f of EASING_FAMILIES) if ((familyCount.get(f) ?? 0) > (family ? familyCount.get(family)! : 0)) family = f;
  let curve: Bezier | null = null, best = 0;
  for (const c of family ? curvesByFamily.get(family)?.values() ?? [] : []) if (c.n > best) { best = c.n; curve = [...c.curve] as Bezier; }
  const shares: Partial<Record<EasingFamily, number>> = {};
  for (const f of EASING_FAMILIES) if (familyCount.get(f)) shares[f] = +(familyCount.get(f)! / eased).toFixed(3);
  let dominant: HoverStyle | null = null;
  for (const h of HOVER_STYLES) if (hoverCounts[h] > (dominant ? hoverCounts[dominant] : 0)) dominant = h;

  const listed = new Set<MotionPattern>();
  const vocabulary = new Set<string>(MOTION_PATTERNS);
  const patternList = Array.isArray(ix.global_patterns) ? ix.global_patterns : undefined;
  for (const p of patternList ?? []) {
    if (typeof p !== "string") continue;
    const k = patternKey(p);
    if (vocabulary.has(k)) listed.add(k as MotionPattern);
    else caveats.push(`${TASTE_UNMAPPED} pattern: ${p}`);
  }
  const patterns = {} as Record<MotionPattern, PatternVerdict>;
  for (const p of MOTION_PATTERNS) {
    patterns[p] = !patternList
      ? { state: "not_measured", confidence: null, evidence: [] }
      : listed.has(p)
        ? { state: "present", confidence: null, evidence: [{ source: "render", detail: `taste interactions.global_patterns lists ${p}` }] }
        : { state: "absent", confidence: null, evidence: [{ source: "render", detail: `taste interactions.global_patterns does not list ${p}` }] };
  }
  if (!patternList) caveats.push("taste returned no global_patterns; every pattern is not measured");
  if (jsAnimations) caveats.push(`taste lists ${jsAnimations} animation(s) with no CSS (JS-driven); not keyframes`);
  caveats.push("taste does not say which keyframes run; every listed keyframe is marked used");
  const names = [...keyframes.values()];
  return {
    version: MOTION_SIGNATURE_VERSION,
    durations: { source: stats.total ? "css" : "none", scale: stats.scale, medianMs: typical.medianMs, p90Ms: stats.p90Ms, tempo: tempoOf(typical.medianMs), distinct: stats.distinct, total: stats.total },
    easing: { family, curve, shares, truncated },
    hover: { dominant, counts: hoverCounts },
    keyframes: { declared: names.length, used: names.length, names: names.slice(0, MAX_KEYFRAME_NAMES) },
    scrollDriven,
    contexts: {},
    patterns,
    render: "measured",
    caveats,
  };
}

/** One Taste icon family with what the comparison needs beside the normalised family: the raw label, its reading and the SVG examples. */
export interface TasteIconFamilyDetail { name: string; label: string; reading: TasteStyleReading | "unmapped"; svgs: string[]; family: IconFamily }

const attrValues = (svg: string, name: string): string[] => {
  const out: string[] = [];
  const attr = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "gi");
  for (const m of svg.matchAll(attr)) out.push((m[1] ?? m[2]).trim());
  const style = new RegExp(`(?:^|[;"'\\s])${name}\\s*:\\s*([^;"']+)`, "gi");
  for (const m of svg.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) for (const s of (m[1] ?? m[2]).matchAll(style)) out.push(s[1].trim());
  return out;
};

/** The commonest value, ties to the smaller. */
function commonest(values: number[]): number | null {
  const n = new Map<number, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  let best: number | null = null;
  for (const [v, c] of n) if (best === null || c > n.get(best)! || (c === n.get(best)! && v < best)) best = v;
  return best;
}

function tasteFormat(format: string | undefined, svgs: string[]): IconFormat | undefined {
  const f = (format ?? "").toLowerCase();
  if (/svg/.test(f)) return svgs.length && svgs.every((s) => /<use\b/i.test(s) && !/<(?:path|rect|circle|ellipse|line|polygon|polyline)\b/i.test(s)) ? "svg-sprite" : "svg-inline";
  if (/font/.test(f)) return "icon-font";
  if (/video/.test(f)) return "video-poster";
  if (/png|jpe?g|webp|gif|avif|raster|bitmap|image/.test(f)) return "raster";
  return undefined;
}

function colourMode(svgs: string[]): IconColourMode {
  let current = false;
  const fixed = new Set<string>();
  for (const svg of svgs) for (const v of [...attrValues(svg, "fill"), ...attrValues(svg, "stroke")]) {
    const s = v.toLowerCase();
    if (s === "none" || s === "transparent" || s.startsWith("url(") || s === "inherit") continue;
    if (s === "currentcolor") { current = true; continue; }
    const hex = normaliseHex(v);
    if (hex) fixed.add(hex);
  }
  if (fixed.size > 1 || (fixed.size === 1 && current)) return "multi";
  if (fixed.size === 1) return "single";
  return current ? "currentColor" : "unknown";
}

/**
 * Taste's icon entries, one family each, in Taste's order: format from its format string, style through the frozen
 * table (unmapped is "unknown"), sizes parsed from its named sizes (Taste measured them in a browser), grid and
 * stroke width from the examples' svg_code, glyphs hashed by geometry as our icons are.
 */
export function tasteIconDetail(icons: TasteIconFamily[] | undefined): TasteIconFamilyDetail[] {
  const out: TasteIconFamilyDetail[] = [];
  for (const entry of Array.isArray(icons) ? icons : []) {
    if (!entry || typeof entry !== "object") continue;
    const svgs = (entry.examples ?? []).map((e) => (typeof e?.svg_code === "string" ? e.svg_code.trim() : "")).filter(Boolean);
    const reading = tasteIconStyle(entry.style);
    const glyphs: IconGlyph[] = [];
    const hashes = new Set<string>();
    for (const svg of svgs) {
      const hash = svgGeometryHash(svg);
      if (hashes.has(hash)) continue;
      hashes.add(hash);
      const fp = firstPathKey(svg);
      if (glyphs.length < MAX_ICON_HASHES) glyphs.push({ hash, ...(fp ? { firstPath: fp } : {}) });
    }
    const sides: number[] = [];
    for (const svg of svgs) {
      const vb = attrValues(svg.slice(0, svg.indexOf(">") + 1), "viewBox")[0]?.split(/[\s,]+/).map(Number);
      if (vb && vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) sides.push(Math.max(vb[2], vb[3]));
    }
    const strokeWidths = svgs.flatMap((s) => attrValues(s, "stroke-width").map((v) => Number.parseFloat(v)).filter((n) => Number.isFinite(n) && n > 0));
    const sizes = [...new Set(Object.values(entry.sizes ?? {}).map((v) => (typeof v === "number" ? v : typeof v === "string" && /^\s*\d*\.?\d+\s*(?:px)?\s*$/i.test(v) ? Number.parseFloat(v) : Number.NaN)).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
    const format = tasteFormat(entry.format, svgs) ?? (svgs.length ? "svg-inline" : undefined);
    if (!format) continue;
    out.push({
      name: entry.name ?? "",
      label: entry.style ?? "",
      reading,
      svgs,
      family: {
        format,
        style: reading === "unmapped" ? "unknown" : reading.style,
        grid: commonest(sides),
        strokeWidth: commonest(strokeWidths),
        sizes,
        sizeSource: sizes.length ? "render" : "none",
        colourMode: colourMode(svgs),
        count: svgs.length,
        distinct: hashes.size,
        glyphs,
        ...(entry.name ? { name: entry.name } : {}),
      },
    });
  }
  return out;
}

/** Taste's icons as an IconSignature (see tasteIconDetail). Undefined when Taste returned no icons section. */
export function tasteIcons(icons: TasteIconFamily[] | undefined): IconSignature | undefined {
  if (!Array.isArray(icons)) return undefined;
  const detail = tasteIconDetail(icons);
  const families = detail.map((d) => d.family);
  const caveats: string[] = [];
  for (const d of detail) if (d.reading === "unmapped") caveats.push(`${TASTE_UNMAPPED} icon style: ${d.label || "(none)"}`);
  const skipped = icons.length - detail.length;
  if (skipped) caveats.push(`taste icon entries with no known format and no svg_code: ${skipped}`);
  let dominant: number | null = null;
  families.forEach((f, i) => { if (f.count > 0 && (dominant === null || f.count > families[dominant].count)) dominant = i; });
  const distinct = new Set(families.flatMap((f) => f.glyphs.map((g) => g.hash))).size;
  return {
    version: ICON_SIGNATURE_VERSION,
    families,
    dominant,
    totals: { count: families.reduce((a, f) => a + f.count, 0), distinct, families: families.length },
    declaredUnused: [],
    excluded: { illustrations: 0, logos: 0, avatars: 0, archive: 0 },
    render: "measured",
    caveats,
  };
}
