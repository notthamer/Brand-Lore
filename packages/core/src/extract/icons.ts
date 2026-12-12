/**
 * The icon signature of one month: which icon families the page draws, in what format and style, at what sizes.
 * Recorded and shown, never scored, and never written into style.textures. Pure: page.html, the stored CSS and
 * the render probe in, a signature out.
 *
 * Candidates are inline SVGs and sprite uses at no more than ICON_MAX_PX (rendered size when probed, else the
 * declared size, else the viewBox), icon-font glyphs actually drawn in the DOM (an element's private-use text or a
 * ::before/::after `content`), and small rasters and video posters. The logo, avatars, illustrations over the icon
 * box and the archive's own furniture are left out and counted. Paint comes from the probe's computed fill and
 * stroke when the svg joins to it, else from a small cascade over presentation attributes, inline style, the page's
 * CSS rules (simple selectors only) and inheritance; repeated glyphs are deduped by geometry (count vs distinct).
 */
import { createHash } from "node:crypto";
import { formatHex, parse as parseColour } from "culori";
import { assetKey } from "../providers/brandlore/bundle.js";
import { normaliseLogoSource } from "../providers/brandlore/dembrandt.js";
import { firstPathData, firstPathKey, svgGeometryHash } from "../util/svghash.js";
import { attr, childElements, elements, hrefOf, idIndex, isElement, parentElement, parseDocument, parseSnippet, sourceOf, SVG_NS, type DomElement, type DomParent } from "./dom.js";
import {
  ICON_SIGNATURE_VERSION, MAX_ICON_HASHES,
  type CssSource, type IconColourMode, type IconFamily, type IconFormat, type IconGlyph, type IconInputs, type IconProbe, type IconProbeImage, type IconProbeSvg, type IconSignature, type IconStyle,
} from "./signatures.js";

/** The icon box: a candidate drawn larger than this (on its longer side) is an illustration. */
export const ICON_MAX_PX = 48;
/** A raster or poster drawn smaller than this is a spacer or tracking pixel, not an icon. */
export const ICON_MIN_PX = 8;
/** A glyph with at least this many colours and this many painted shapes is an illustration, not an icon. */
export const ILLUSTRATIVE_MIN_COLOURS = 3;
export const ILLUSTRATIVE_MIN_SHAPES = 8;
/** A family takes one style when this share of its distinct glyphs has it; otherwise outline + filled is mixed. */
export const FAMILY_STYLE_MAJORITY = 0.75;
/** The capture's viewport (ingest/render.ts VIEWPORT), against which @media conditions are read. */
const CAPTURE_VIEWPORT = { width: 1440, height: 900 };
const ROOT_FONT_PX = 16;

const sha16 = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);
const lower = (s: string) => s.toLowerCase();

// =====================================================================================================
// CSS: a brace-aware scan, the declarations the icon cascade reads, and simple selectors
// =====================================================================================================

/** Declarations the cascade reads; every other property is dropped at parse time. */
const PROPS = new Set(["fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "opacity", "color", "width", "height", "font-family", "font-size", "font", "content", "display", "visibility", "border-radius", "stop-color"]);
const INHERITED = ["fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "color", "font-family", "font-size", "visibility"] as const;
/** SVG presentation attributes that map to the properties above. */
const PRESENTATION = ["fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "opacity", "color", "display", "visibility", "font-family", "font-size", "stop-color"];
/** Elements whose width/height attributes size their box. */
const SIZED_BY_ATTRIBUTE = new Set(["svg", "img", "video", "canvas", "iframe", "embed", "object", "image"]);

interface Decl { prop: string; value: string; important: boolean }

function skipString(s: string, i: number): number {
  const q = s[i];
  for (i++; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === q || s[i] === "\n") return i + 1;
  }
  return s.length;
}

function stripComments(css: string): string {
  if (!css.includes("/*")) return css;
  let out = "";
  let i = 0;
  let from = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '"' || c === "'") { i = skipString(css, i); continue; }
    if (c === "/" && css[i + 1] === "*") {
      out += css.slice(from, i);
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 2;
      from = i;
      continue;
    }
    i++;
  }
  return out + css.slice(from);
}

function matchingBrace(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { i = skipString(s, i) - 1; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return s.length;
}

/** Each `prelude { body }` at the top level of `css` (statements such as @import are skipped). */
function forEachBlock(css: string, visit: (prelude: string, body: string) => void): void {
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") { i = skipString(css, i) - 1; continue; }
    if (c === ";" || c === "}") { start = i + 1; continue; }
    if (c === "{") {
      const end = matchingBrace(css, i);
      visit(css.slice(start, i).trim(), css.slice(i + 1, end));
      i = end;
      start = end + 1;
    }
  }
}

/** Split at top-level occurrences of `sep`, outside strings, brackets and parentheses. */
function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { i = skipString(s, i) - 1; continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === sep && depth === 0) { out.push(s.slice(from, i)); from = i + 1; }
  }
  out.push(s.slice(from));
  return out;
}

function parseDecls(body: string, keep: (prop: string) => boolean = (p) => PROPS.has(p)): Decl[] {
  const out: Decl[] = [];
  for (const part of splitTop(body, ";")) {
    const colon = part.indexOf(":");
    if (colon < 0 || part.includes("{")) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    if (!keep(prop)) continue;
    let value = part.slice(colon + 1).trim();
    const imp = /!\s*important\s*$/i.exec(value);
    if (imp) value = value.slice(0, imp.index).trim();
    if (value) out.push({ prop, value, important: !!imp });
  }
  return out;
}

/** Whether an @media prelude holds for the capture: screen, the capture viewport, light scheme, reduced motion. */
export function mediaApplies(prelude: string): boolean {
  const q = prelude.replace(/^@media\s*/i, "").trim();
  if (!q) return true;
  return splitTop(q, ",").some((one) => {
    let s = one.trim().toLowerCase();
    const negate = s.startsWith("not ");
    if (negate) s = s.slice(4);
    s = s.replace(/^only\s+/, "");
    let ok = true;
    const type = /^([a-z-]+)(?=\s|$)/.exec(s);
    if (type && type[1] !== "and") ok = type[1] === "screen" || type[1] === "all";
    for (const f of s.matchAll(/\(([^()]*)\)/g)) if (!featureApplies(f[1].trim())) ok = false;
    return negate ? !ok : ok;
  });
}

const lengthPx = (v: string): number | null => {
  const m = /^(-?\d*\.?\d+)(px|em|rem)?$/.exec(v.trim());
  if (!m) return null;
  return parseFloat(m[1]) * (m[2] === "em" || m[2] === "rem" ? ROOT_FONT_PX : 1);
};

function featureApplies(f: string): boolean {
  const range = /^(width|height)\s*(<=|>=|<|>)\s*([\d.]+[a-z]*)$/.exec(f) ?? /^([\d.]+[a-z]*)\s*(<=|>=|<|>)\s*(width|height)$/.exec(f);
  if (range) {
    const flipped = /^[\d.]/.test(range[1]);
    const dim = flipped ? range[3] : range[1];
    const px = lengthPx(flipped ? range[1] : range[3]);
    if (px === null) return true;
    const v = dim === "width" ? CAPTURE_VIEWPORT.width : CAPTURE_VIEWPORT.height;
    const op = flipped ? ({ "<": ">", ">": "<", "<=": ">=", ">=": "<=" } as const)[range[2] as "<"] : range[2];
    return op === "<" ? v < px : op === ">" ? v > px : op === "<=" ? v <= px : v >= px;
  }
  const colon = f.indexOf(":");
  if (colon < 0) return !/^(?:prefers-reduced-transparency|inverted-colors)$/.test(f);
  const name = f.slice(0, colon).trim();
  const value = f.slice(colon + 1).trim();
  const px = lengthPx(value);
  switch (name) {
    case "min-width": return px === null || CAPTURE_VIEWPORT.width >= px;
    case "max-width": return px === null || CAPTURE_VIEWPORT.width <= px;
    case "min-height": return px === null || CAPTURE_VIEWPORT.height >= px;
    case "max-height": return px === null || CAPTURE_VIEWPORT.height <= px;
    case "prefers-color-scheme": return value === "light";
    case "prefers-reduced-motion": return value === "reduce";
    case "orientation": return value === "landscape";
    case "hover": return value === "hover";
    case "-webkit-min-device-pixel-ratio": case "min--moz-device-pixel-ratio": return parseFloat(value) <= 1;
    case "min-resolution": { // the capture renders at one device pixel per CSS pixel
      const r = /^(\d*\.?\d+)(dppx|x|dpi|dpcm)$/.exec(value);
      return !r || parseFloat(r[1]) <= (r[2] === "dpi" ? 96 : r[2] === "dpcm" ? 37.8 : 1);
    }
    case "pointer": case "any-pointer": return value === "fine";
    default: return true;
  }
}

// ---- selectors ----

interface AttrTest { name: string; op: string; value: string; ci: boolean }
interface Compound { tag: string | null; id: string | null; classes: string[]; attrs: AttrTest[]; nots: Compound[]; root: boolean; link: boolean }
type Pseudo = "before" | "after";
interface Selector { parts: Compound[]; combs: (" " | ">")[]; pseudo: Pseudo | null; spec: number; key: string }

const identChar = (c: string) => /[-\w -￿]/.test(c);

function readIdent(s: string, i: number): [string, number] {
  let out = "";
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") {
      const hex = /^[0-9a-fA-F]{1,6}\s?/.exec(s.slice(i + 1, i + 8));
      if (hex) { out += String.fromCodePoint(parseInt(hex[0], 16) || 0xfffd); i += 1 + hex[0].length; }
      else { out += s[i + 1] ?? ""; i += 2; }
      continue;
    }
    if (!identChar(c)) break;
    out += c;
    i++;
  }
  return [out, i];
}

const emptyCompound = (): Compound => ({ tag: null, id: null, classes: [], attrs: [], nots: [], root: false, link: false });

/** Compile one selector of a list; null for anything outside the supported subset (sibling combinators, stateful or structural pseudo-classes). */
export function compileSelector(text: string): Selector | null {
  const s = text.trim();
  const parts: Compound[] = [];
  const combs: (" " | ">")[] = [];
  let cur = emptyCompound();
  let pseudo: Pseudo | null = null;
  let a = 0, b = 0, c = 0;
  let has = false;
  let pending: " " | ">" | null = null;
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { while (i < s.length && /\s/.test(s[i])) i++; if (has && !pending) pending = " "; continue; }
    if (ch === ">") { if (!has) return null; pending = ">"; i++; continue; }
    if (ch === "+" || ch === "~" || ch === "|" || ch === ",") return null;
    if (pseudo) return null;
    if (pending) { parts.push(cur); combs.push(pending); cur = emptyCompound(); pending = null; has = false; }
    if (ch === "*") { i++; has = true; continue; }
    if (ch === "#" || ch === ".") {
      const [name, j] = readIdent(s, i + 1);
      if (!name) return null;
      if (ch === "#") { cur.id = name; a++; } else { cur.classes.push(name); b++; }
      i = j;
    } else if (ch === "[") {
      let j = i + 1;
      while (j < s.length && s[j] !== "]") { if (s[j] === '"' || s[j] === "'") j = skipString(s, j); else j++; }
      const m = /^\s*([-\w:]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))\s*([iIsS])?)?\s*$/.exec(s.slice(i + 1, j));
      if (!m) return null;
      cur.attrs.push({ name: m[1].toLowerCase().replace(/^[\w-]*\|/, ""), op: m[2] ?? "", value: m[3] ?? m[4] ?? m[5] ?? "", ci: !!m[6] && m[6].toLowerCase() === "i" });
      b++;
      i = j + 1;
    } else if (ch === ":") {
      const double = s[i + 1] === ":";
      const [name0, j] = readIdent(s, i + (double ? 2 : 1));
      const name = name0.toLowerCase();
      i = j;
      if (name === "before" || name === "after") { pseudo = name; c++; has = true; continue; }
      if (double) return null;
      if (name === "root") { cur.root = true; b++; }
      else if (name === "link" || name === "any-link") { cur.link = true; b++; }
      else if (name === "not" && s[i] === "(") {
        let depth = 0;
        let k = i;
        for (; k < s.length; k++) { if (s[k] === "(") depth++; else if (s[k] === ")" && --depth === 0) break; }
        let best = 0;
        for (const arg of splitTop(s.slice(i + 1, k), ",")) {
          const sel = compileSelector(arg);
          if (!sel || sel.parts.length !== 1 || sel.pseudo) return null;
          cur.nots.push(sel.parts[0]);
          best = Math.max(best, sel.spec);
        }
        a += Math.floor(best / 10000); b += Math.floor(best / 100) % 100; c += best % 100;
        i = k + 1;
      } else return null; // stateful (:hover, :focus …) or structural (:nth-child …): not the resting look, or not matchable here
    } else if (identChar(ch) || ch === "\\") {
      const [name, j] = readIdent(s, i);
      cur.tag = name.toLowerCase();
      c++;
      i = j;
    } else return null;
    has = true;
  }
  if (!has || pending) return null;
  parts.push(cur);
  const last = parts[parts.length - 1];
  const key = last.id ? `#${last.id}` : last.classes.length ? `.${last.classes[0]}` : last.tag ? last.tag : "*";
  return { parts, combs, pseudo, spec: a * 10000 + b * 100 + c, key };
}

const classSets = new WeakMap<DomElement, Set<string>>();
function classSet(el: DomElement): Set<string> {
  let s = classSets.get(el);
  if (!s) { s = new Set((attr(el, "class") ?? "").split(/\s+/).filter(Boolean)); classSets.set(el, s); }
  return s;
}

function attrCI(el: DomElement, name: string): string | undefined {
  for (const x of el.attrs) if ((x.prefix ? `${x.prefix}:${x.name}` : x.name).toLowerCase() === name) return x.value;
  return undefined;
}

function attrMatches(el: DomElement, t: AttrTest): boolean {
  const v = attrCI(el, t.name);
  if (v === undefined) return false;
  if (!t.op) return true;
  const have = t.ci ? v.toLowerCase() : v;
  const want = t.ci ? t.value.toLowerCase() : t.value;
  switch (t.op) {
    case "=": return have === want;
    case "~=": return have.split(/\s+/).includes(want);
    case "|=": return have === want || have.startsWith(`${want}-`);
    case "^=": return !!want && have.startsWith(want);
    case "$=": return !!want && have.endsWith(want);
    case "*=": return !!want && have.includes(want);
    default: return false;
  }
}

function matchCompound(el: DomElement, k: Compound): boolean {
  if (k.tag && lower(el.tagName) !== k.tag) return false;
  if (k.id && attr(el, "id") !== k.id) return false;
  if (k.classes.length) { const cs = classSet(el); for (const x of k.classes) if (!cs.has(x)) return false; }
  for (const t of k.attrs) if (!attrMatches(el, t)) return false;
  if (k.root && (el.tagName !== "html" || isElement(el.parentNode))) return false;
  if (k.link && !((el.tagName === "a" || el.tagName === "area") && attr(el, "href") !== undefined)) return false;
  for (const n of k.nots) if (matchCompound(el, n)) return false;
  return true;
}

function matchFrom(el: DomElement, sel: Selector, k: number): boolean {
  if (k === 0) return true;
  const target = sel.parts[k - 1];
  if (sel.combs[k - 1] === ">") {
    const p = parentElement(el);
    return !!p && matchCompound(p, target) && matchFrom(p, sel, k - 1);
  }
  for (let p = parentElement(el); p; p = parentElement(p)) if (matchCompound(p, target) && matchFrom(p, sel, k - 1)) return true;
  return false;
}

const matches = (el: DomElement, sel: Selector) => matchCompound(el, sel.parts[sel.parts.length - 1]) && matchFrom(el, sel, sel.parts.length - 1);

// ---- the stylesheet ----

interface Rule { sel: Selector; decls: Decl[]; order: number }
interface FontFace { family: string; src: string }

/** Rules indexed by the key of their rightmost compound (#id, .class, tag or *), split by pseudo-element. */
export class StyleSheetIndex {
  readonly byKey = new Map<string, Rule[]>();
  readonly pseudoByKey = new Map<string, Rule[]>();
  readonly fontFaces: FontFace[] = [];
  /** Font families set together with private-use `content` in one ::before/::after rule. */
  readonly puaFamilies = new Set<string>();
  rules = 0;
  private order = 0;

  add(css: string): void {
    this.scan(stripComments(css));
  }

  private scan(css: string): void {
    forEachBlock(css, (prelude, body) => {
      if (prelude.startsWith("@")) {
        const at = /^@([-\w]+)/.exec(prelude)?.[1]?.toLowerCase() ?? "";
        if (at === "media") { if (mediaApplies(prelude)) this.scan(body); }
        else if (at === "supports" || at === "layer" || at === "container" || at === "document" || at === "-moz-document" || at === "scope") this.scan(body);
        else if (at === "font-face") {
          const d = parseDecls(body, (p) => p === "font-family" || p === "src");
          const family = d.find((x) => x.prop === "font-family")?.value;
          if (family) this.fontFaces.push({ family: unquoteFamily(family), src: d.find((x) => x.prop === "src")?.value ?? "" });
        }
        return;
      }
      const decls = parseDecls(body);
      if (!decls.length) return;
      for (const text of splitTop(prelude, ",")) {
        const sel = compileSelector(text);
        if (!sel) continue;
        const rule: Rule = { sel, decls, order: this.order++ };
        const map = sel.pseudo ? this.pseudoByKey : this.byKey;
        const list = map.get(sel.key);
        if (list) list.push(rule); else map.set(sel.key, [rule]);
        this.rules++;
        if (sel.pseudo) {
          const content = decls.find((d) => d.prop === "content");
          const family = decls.find((d) => d.prop === "font-family" || d.prop === "font");
          const text = content ? cssContentText(content.value) : null;
          if (text && isAllPua(text) && family) { const f = familyOf(family.prop === "font" ? fontShorthandFamily(family.value) ?? "" : family.value); if (f) this.puaFamilies.add(lower(f)); }
        }
      }
    });
  }

  /** Rules (of the plain or the pseudo-element map) whose selector matches `el`, in cascade order of appearance. */
  matching(el: DomElement, pseudo: Pseudo | null): Rule[] {
    const map = pseudo ? this.pseudoByKey : this.byKey;
    if (!map.size) return [];
    const keys = ["*", lower(el.tagName)];
    const id = attr(el, "id");
    if (id) keys.push(`#${id}`);
    for (const c of classSet(el)) keys.push(`.${c}`);
    const out: Rule[] = [];
    for (const k of keys) for (const r of map.get(k) ?? []) if ((!pseudo || r.sel.pseudo === pseudo) && matches(el, r.sel)) out.push(r);
    return out;
  }

  /** Whether any pseudo-element rule could apply to `el` at all (cheap pre-check by key). */
  mayHavePseudo(el: DomElement): boolean {
    if (!this.pseudoByKey.size) return false;
    if (this.pseudoByKey.has("*") || this.pseudoByKey.has(lower(el.tagName))) return true;
    const id = attr(el, "id");
    if (id && this.pseudoByKey.has(`#${id}`)) return true;
    for (const c of classSet(el)) if (this.pseudoByKey.has(`.${c}`)) return true;
    return false;
  }
}

function unquoteFamily(v: string): string {
  return v.trim().replace(/^["']|["']$/g, "").trim();
}

/** The first family of a font-family list, unquoted. */
function familyOf(list: string): string | null {
  const first = splitTop(list, ",")[0]?.trim();
  return first ? unquoteFamily(first) || null : null;
}

/** The family list of a `font` shorthand (everything after the size and optional line height). */
function fontShorthandFamily(v: string): string | null {
  const m = /(?:^|\s)(?:\d*\.?\d+(?:px|em|rem|%|pt|vw|vh)|xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger)(?:\s*\/\s*\S+)?\s+(.+)$/i.exec(v.trim());
  return m ? m[1] : null;
}

/** The text of a CSS `content` value made only of strings (escapes decoded); null for none, normal, counters or attr(). */
export function cssContentText(value: string): string | null {
  const v = value.split(/\s\/\s/)[0].trim();
  if (!/^["']/.test(v)) return null;
  let out = "";
  let i = 0;
  while (i < v.length) {
    while (i < v.length && /\s/.test(v[i])) i++;
    const q = v[i];
    if (q !== '"' && q !== "'") return out ? out : null;
    i++;
    while (i < v.length && v[i] !== q) {
      if (v[i] === "\\") {
        const hex = /^[0-9a-fA-F]{1,6}\s?/.exec(v.slice(i + 1, i + 8));
        if (hex) { out += String.fromCodePoint(parseInt(hex[0], 16) || 0xfffd); i += 1 + hex[0].length; }
        else if (v[i + 1] === "\n") i += 2;
        else { out += v[i + 1] ?? ""; i += 2; }
        continue;
      }
      out += v[i++];
    }
    i++;
  }
  return out;
}

const isPuaCode = (cp: number) => (cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000;
function isAllPua(text: string): boolean {
  const cps = [...text.trim()].map((ch) => ch.codePointAt(0) ?? 0);
  return cps.length > 0 && cps.every(isPuaCode);
}
/** A font named as an icon font (Font Awesome, Material Icons, "…glyphs", "…icons"). */
const ICON_FONT_NAME = /icon|glyph|awesome/i;

// =====================================================================================================
// The cascade
// =====================================================================================================

interface Computed {
  fill: string; stroke: string; "stroke-width": string; "fill-opacity": string; "stroke-opacity": string; color: string;
  "font-family": string; "font-size": number; visibility: string;
  display: string; opacity: number; width: string | null; height: string | null; "border-radius": string | null; "stop-color": string | null;
  content: string | null;
  /** fill or stroke was declared (attribute, inline style or rule) on this element or an ancestor. */
  paintDeclared: boolean;
}

const INITIAL: Computed = {
  fill: "black", stroke: "none", "stroke-width": "1", "fill-opacity": "1", "stroke-opacity": "1", color: "black", "font-family": "", "font-size": ROOT_FONT_PX, visibility: "visible",
  display: "inline", opacity: 1, width: null, height: null, "border-radius": null, "stop-color": null, content: null, paintDeclared: false,
};

const FONT_KEYWORDS: Record<string, number> = { "xx-small": 9, "x-small": 10, small: 13, medium: 16, large: 18, "x-large": 24, "xx-large": 32 };

function fontSizePx(value: string, parentPx: number): number | null {
  const v = value.trim().toLowerCase();
  if (v in FONT_KEYWORDS) return FONT_KEYWORDS[v];
  if (v === "smaller") return parentPx / 1.2;
  if (v === "larger") return parentPx * 1.2;
  const m = /^(\d*\.?\d+)(px|em|rem|%|pt)?$/.exec(v);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return m[2] === "em" ? n * parentPx : m[2] === "rem" ? n * ROOT_FONT_PX : m[2] === "%" ? (n / 100) * parentPx : m[2] === "pt" ? (n * 4) / 3 : m[2] ? n : null;
}

interface Winner { value: string; rank: number }
/** Rank: !important first, then origin (inline over rules over presentation attributes), then specificity, then order. */
const rankOf = (important: boolean, origin: 0 | 1 | 2, spec: number, order: number) => (important ? 4e15 : 0) + (important ? (origin === 2 ? 2e15 : 0) : origin * 1e15) + spec * 1e7 + order;

class Cascade {
  private memo = new Map<DomElement, Computed>();
  constructor(readonly sheet: StyleSheetIndex) {}

  /** The computed style of an element in its own tree. */
  style(el: DomElement): Computed {
    const hit = this.memo.get(el);
    if (hit) return hit;
    const parent = parentElement(el);
    const out = this.compute(el, parent ? this.style(parent) : null, null);
    this.memo.set(el, out);
    return out;
  }

  /** The computed style of `el` as a child of `parent` (a `<use>` clone inherits from the use element). */
  styleUnder(el: DomElement, parent: Computed): Computed {
    return this.compute(el, parent, null);
  }

  /** The ::before or ::after box of `el`, or null when no rule gives it a `content`. */
  pseudo(el: DomElement, which: Pseudo): Computed | null {
    if (!this.sheet.mayHavePseudo(el)) return null;
    const rules = this.sheet.matching(el, which);
    if (!rules.length) return null;
    const out = this.compute(el, this.style(el), which, rules);
    return out.content ? out : null;
  }

  private compute(el: DomElement, parent: Computed | null, pseudo: Pseudo | null, preMatched?: Rule[]): Computed {
    const base = parent ?? INITIAL;
    const won = new Map<string, Winner>();
    const offer = (prop: string, value: string, rank: number) => {
      if (prop === "font") {
        const fam = fontShorthandFamily(value);
        if (fam) offer("font-family", fam, rank);
        const size = /(?:^|\s)(\d*\.?\d+(?:px|em|rem|%|pt))(?:\s*\/\s*\S+)?\s+\S/.exec(value)?.[1];
        if (size) offer("font-size", size, rank);
        return;
      }
      const cur = won.get(prop);
      if (!cur || rank >= cur.rank) won.set(prop, { value, rank });
    };
    if (!pseudo) {
      const svgish = el.namespaceURI === SVG_NS;
      if (svgish) for (const p of PRESENTATION) { const v = attr(el, p); if (v !== undefined && v.trim()) offer(p, v.trim(), rankOf(false, 0, 0, 0)); }
      if (SIZED_BY_ATTRIBUTE.has(lower(el.tagName))) for (const p of ["width", "height"]) { const v = attr(el, p); if (v !== undefined && v.trim()) offer(p, v.trim(), rankOf(false, 0, 0, 0)); }
    }
    for (const r of preMatched ?? this.sheet.matching(el, pseudo)) for (const d of r.decls) offer(d.prop, d.value, rankOf(d.important, 1, r.sel.spec, r.order));
    if (!pseudo) { const inline = attr(el, "style"); if (inline) for (const d of parseDecls(inline)) offer(d.prop, d.value, rankOf(d.important, 2, 0, 0)); }

    const out: Computed = { ...INITIAL, paintDeclared: base.paintDeclared };
    for (const p of INHERITED) (out as unknown as Record<string, unknown>)[p] = base[p];
    let ownPaint = false;
    for (const [prop, w] of won) {
      const v = w.value.trim();
      const lv = v.toLowerCase();
      const inheritedProp = (INHERITED as readonly string[]).includes(prop);
      if (lv === "inherit" || (lv === "unset" && inheritedProp)) { (out as unknown as Record<string, unknown>)[prop] = (base as unknown as Record<string, unknown>)[prop]; continue; }
      if (lv === "initial" || lv === "unset" || lv === "revert" || lv === "revert-layer") { (out as unknown as Record<string, unknown>)[prop] = (INITIAL as unknown as Record<string, unknown>)[prop]; continue; }
      switch (prop) {
        case "font-size": { const px = fontSizePx(v, base["font-size"]); if (px !== null) out["font-size"] = px; break; }
        case "opacity": { const n = parseAlpha(v); if (n !== null) out.opacity = n; break; }
        case "fill": case "stroke": out[prop] = v; ownPaint = true; break;
        case "stroke-width": case "fill-opacity": case "stroke-opacity": case "color": case "font-family": case "visibility": case "display": out[prop] = v; break;
        case "width": case "height": case "border-radius": case "stop-color": case "content": out[prop] = v; break;
      }
    }
    if (ownPaint) out.paintDeclared = true;
    return out;
  }
}

function parseAlpha(v: string): number | null {
  const m = /^(-?\d*\.?\d+)(%)?$/.exec(v.trim());
  if (!m) return null;
  const n = parseFloat(m[1]) / (m[2] ? 100 : 1);
  return Math.min(1, Math.max(0, n));
}

// =====================================================================================================
// Paint and style of one glyph
// =====================================================================================================

/** One paint as the classifier counts it: a colour token (hex with any alpha, currentColor, a var() name) or a gradient's stops. */
interface Paint { tokens: string[]; bases: string[]; gradient: boolean }

interface ShapePaint { fill: Paint | null; stroke: Paint | null; strokeWidth: number | null; declared: boolean }

interface GlyphAnalysis {
  style: IconStyle;
  colourMode: IconColourMode;
  /** The single colour when colourMode is "single". */
  colour?: string;
  strokeWidth: number | null;
  painted: number;
  /** Shape arrangement, for the probe's tie-break. */
  kinds: { fillOnly: number; strokeOnly: number; both: number };
}

const NON_RENDERED = new Set(["defs", "clippath", "mask", "pattern", "marker", "symbol", "lineargradient", "radialgradient", "filter", "title", "desc", "metadata", "style", "script", "foreignobject"]);
const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text"]);

const alphaToken = (base: string, alpha: number) => (alpha >= 0.995 ? base : `${base}@${alpha.toFixed(2)}`);

class PaintResolver {
  constructor(private readonly ids: Map<string, DomElement>, private readonly cascade: Cascade) {}

  /** A fill or stroke value as painted; null when it paints nothing. */
  resolve(value: string, alpha: number, depth = 0): Paint | null {
    const v = value.trim();
    const lv = v.toLowerCase();
    if (!v || lv === "none" || lv === "transparent") return null;
    if (alpha <= 0.005) return null;
    if (lv === "currentcolor" || lv === "context-fill" || lv === "context-stroke") return { tokens: [alphaToken("currentColor", alpha)], bases: ["currentColor"], gradient: false };
    if (lv.startsWith("url(")) {
      const id = /^url\(\s*["']?[^"')#]*#([^"')]+)["']?\s*\)\s*(.*)$/i.exec(v);
      const server = id ? this.ids.get(id[1]) : undefined;
      if (server) {
        const stops = this.stops(server, 0);
        if (stops.length >= 2) return { tokens: stops.map((s) => alphaToken(s, alpha)), bases: stops, gradient: true };
        if (stops.length === 1) return { tokens: [alphaToken(stops[0], alpha)], bases: stops, gradient: false };
      }
      if (id && id[2] && depth < 2) return this.resolve(id[2], alpha, depth + 1);
      const token = id ? `url(#${id[1]})` : lv;
      return { tokens: [alphaToken(token, alpha)], bases: [token], gradient: false };
    }
    if (lv.startsWith("var(")) {
      const name = /^var\(\s*(--[-\w]+)/.exec(v)?.[1] ?? lv;
      return { tokens: [alphaToken(`var(${name})`, alpha)], bases: [`var(${name})`], gradient: false };
    }
    const c = parseColour(v);
    if (!c) return { tokens: [alphaToken(lv, alpha)], bases: [lv], gradient: false };
    const a = (c.alpha ?? 1) * alpha;
    if (a <= 0.005) return null;
    const hex = colourHex(v);
    return hex ? { tokens: [alphaToken(hex, a)], bases: [hex], gradient: false } : { tokens: [alphaToken(lv, a)], bases: [lv], gradient: false };
  }

  /** Distinct stop colours of a gradient (following href to a template gradient), opacity ignored so a fade is one colour. */
  private stops(el: DomElement, hops: number): string[] {
    const tag = lower(el.tagName);
    if (tag !== "lineargradient" && tag !== "radialgradient") return [];
    const out: string[] = [];
    for (const s of childElements(el)) {
      if (lower(s.tagName) !== "stop") continue;
      const cs = this.cascade.style(s);
      const raw = cs["stop-color"] ?? "black";
      const hex = raw.toLowerCase() === "currentcolor" ? "currentColor" : colourHex(raw) ?? raw.toLowerCase();
      if (!out.includes(hex)) out.push(hex);
    }
    if (!out.length && hops < 3) {
      const ref = hrefOf(el);
      const next = ref?.startsWith("#") ? this.ids.get(ref.slice(1)) : undefined;
      if (next && next !== el) return this.stops(next, hops + 1);
    }
    return out;
  }
}

function colourHex(v: string): string | null {
  const c = parseColour(v.trim());
  const hex = c ? formatHex(c) : undefined;
  return hex ? hex.toUpperCase() : null;
}

/** Every painted shape under `root` (an <svg>, <symbol> or <g>), with `<use>` resolved to what it references. */
function collectShapes(root: DomElement, rootStyle: Computed, cascade: Cascade, paints: PaintResolver, ids: Map<string, DomElement>, natural: boolean): { shapes: ShapePaint[]; uses: string[]; classed: boolean } {
  const shapes: ShapePaint[] = [];
  const uses: string[] = [];
  let classed = attr(root, "class") !== undefined;
  // An icon hidden from outside (a closed menu, a header shown on scroll) is still the page's icon: visibility
  // inherited into the glyph is ignored; a shape hidden inside the glyph is not drawn.
  const outerHidden = lower(rootStyle.visibility) !== "visible";
  const walk = (children: DomElement[], style: Computed, alpha: number, inNatural: boolean, seen: Set<DomElement>) => {
    for (const child of children) {
      const tag = lower(child.tagName);
      if (NON_RENDERED.has(tag)) continue;
      if (attr(child, "class") !== undefined) classed = true;
      const cs = inNatural ? cascade.style(child) : cascade.styleUnder(child, style);
      if (lower(cs.display) === "none") continue;
      const a = alpha * cs.opacity;
      if (SHAPES.has(tag)) {
        if (!outerHidden && (lower(cs.visibility) === "hidden" || lower(cs.visibility) === "collapse")) continue;
        const sw = lengthNumber(cs["stroke-width"]);
        const fill = tag === "line" ? null : paints.resolve(cs.fill, a * (parseAlpha(cs["fill-opacity"]) ?? 1));
        const stroke = sw === 0 ? null : paints.resolve(cs.stroke, a * (parseAlpha(cs["stroke-opacity"]) ?? 1));
        shapes.push({ fill, stroke, strokeWidth: stroke ? sw ?? 1 : null, declared: cs.paintDeclared });
      } else if (tag === "use") {
        const ref = hrefOf(child) ?? "";
        uses.push(ref);
        const target = ref.startsWith("#") ? ids.get(ref.slice(1)) : undefined;
        if (target && !seen.has(target)) {
          const next = new Set(seen).add(target);
          const tt = lower(target.tagName);
          if (tt === "symbol" || tt === "svg") walk(childElements(target), cascade.styleUnder(target, cs), a, false, next);
          else walk([target], cs, a, false, next);
        }
      } else if (tag !== "image") walk(childElements(child), cs, a, inNatural, seen);
    }
  };
  walk(childElements(root), rootStyle, 1, natural, new Set([root]));
  return { shapes, uses, classed };
}

function lengthNumber(v: string): number | null {
  const m = /^(-?\d*\.?\d+)(px)?$/.exec(v.trim());
  return m ? parseFloat(m[1]) : null;
}

const commonest = <T>(xs: T[]): T | null => {
  const counts = new Map<T, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  let best: T | null = null;
  let n = 0;
  for (const [x, c] of counts) if (c > n) { best = x; n = c; }
  return best;
};

/** Style of one glyph from its painted shapes (see the decision table in the module comment of classifySvgStyle). */
function analyseShapes(shapes: ShapePaint[]): GlyphAnalysis {
  const painted = shapes.filter((s) => s.fill || s.stroke);
  const kinds = { fillOnly: 0, strokeOnly: 0, both: 0 };
  const tokens = new Set<string>();
  const bases = new Set<string>();
  let gradient = false;
  for (const s of painted) {
    for (const p of [s.fill, s.stroke]) if (p) { p.tokens.forEach((t) => tokens.add(t)); p.bases.forEach((b) => bases.add(b)); gradient ||= p.gradient; }
    if (s.fill && s.stroke) {
      // A stroke in the fill's own colour only thickens the shape: it is filled.
      if (s.fill.tokens.join() === s.stroke.tokens.join()) kinds.fillOnly++; else kinds.both++;
    } else if (s.fill) kinds.fillOnly++;
    else kinds.strokeOnly++;
  }
  const strokeWidth = commonest(painted.filter((s) => s.stroke && s.strokeWidth !== null).map((s) => Math.round((s.strokeWidth ?? 0) * 100) / 100));
  const colourMode: IconColourMode = !bases.size ? "unknown" : gradient || bases.size > 1 ? "multi" : bases.has("currentColor") ? "currentColor" : "single";
  const colour = colourMode === "single" ? [...bases][0] : undefined;
  return { style: styleFrom(tokens.size, gradient, painted.length, kinds), colourMode, ...(colour ? { colour } : {}), strokeWidth, painted: painted.length, kinds };
}

function styleFrom(colours: number, gradient: boolean, painted: number, kinds: GlyphAnalysis["kinds"]): IconStyle {
  if (!painted || !colours) return "unknown";
  if ((colours >= ILLUSTRATIVE_MIN_COLOURS || gradient) && painted >= ILLUSTRATIVE_MIN_SHAPES) return "illustrative";
  if (colours >= ILLUSTRATIVE_MIN_COLOURS || gradient) return "multicolour";
  if (colours === 2) return "duotone";
  if (kinds.both || (kinds.fillOnly && kinds.strokeOnly)) return "mixed";
  return kinds.strokeOnly ? "outline" : "filled";
}

/**
 * The style from the probe's computed paint: the colours it saw decide the count; when both fill and stroke paint,
 * the source's shape arrangement says whether that is mixed or strokes laid on filled shapes.
 */
function analyseProbe(p: IconProbeSvg, source: GlyphAnalysis | null, paints: PaintResolver): GlyphAnalysis | null {
  const current = colourHex(p.color);
  const read = (values: string[]) => {
    const out: Paint[] = [];
    for (const v of values) {
      const paint = paints.resolve(v, 1);
      if (!paint) continue;
      out.push(current ? { ...paint, tokens: paint.tokens.map((t) => (t.split("@")[0] === current ? t.replace(current, "currentColor") : t)), bases: paint.bases.map((b) => (b === current ? "currentColor" : b)) } : paint);
    }
    return out;
  };
  const fills = read(p.fills);
  const strokes = p.strokeWidth === 0 || p.strokeWidth === null ? [] : read(p.strokes);
  if (!fills.length && !strokes.length) return null;
  const tokens = new Set<string>();
  const bases = new Set<string>();
  let gradient = false;
  for (const x of [...fills, ...strokes]) { x.tokens.forEach((t) => tokens.add(t)); x.bases.forEach((b) => bases.add(b)); gradient ||= x.gradient; }
  const painted = Math.max(source?.painted ?? 0, fills.length + strokes.length);
  const kinds = !strokes.length ? { fillOnly: 1, strokeOnly: 0, both: 0 }
    : !fills.length ? { fillOnly: 0, strokeOnly: 1, both: 0 }
    : source && source.kinds.strokeOnly === 0 && source.kinds.fillOnly > 0 ? { fillOnly: 1, strokeOnly: 0, both: 0 }
    : { fillOnly: 1, strokeOnly: 1, both: 0 };
  const colourMode: IconColourMode = gradient || bases.size > 1 ? "multi" : bases.has("currentColor") ? "currentColor" : "single";
  return {
    style: styleFrom(tokens.size, gradient, painted, kinds), colourMode, ...(colourMode === "single" ? { colour: [...bases][0] } : {}),
    strokeWidth: strokes.length && p.strokeWidth !== null ? Math.round(p.strokeWidth * 100) / 100 : null, painted, kinds,
  };
}

/** Optional context for classifySvgStyle: stylesheets the glyph sits under, and the paint it inherits. */
export interface SvgStyleContext {
  css?: string[];
  /** Inherited paint from outside the snippet (fill, stroke, color as CSS values). */
  inherited?: { fill?: string; stroke?: string; color?: string; strokeWidth?: string };
}

/**
 * The style of one SVG glyph from its own paint: attributes, inline style and inheritance (and `context.css` when
 * given). Decision: no painted shape → unknown; ≥3 colours or a gradient → multicolour, or illustrative with ≥8
 * painted shapes; 2 colours (a colour at two opacities counts twice) → duotone; one colour → outline when every
 * painted shape is stroke-only, filled when every one is filled (a same-colour stroke on a fill is filled), else
 * mixed. With no stylesheet, a glyph that declares no fill or stroke anywhere and carries a class is unknown:
 * its paint lives in CSS the snippet does not include, so the spec default (black fill) would be a guess.
 */
export function classifySvgStyle(svgSource: string, context: SvgStyleContext = {}): IconStyle {
  const frag = parseSnippet(svgSource);
  let root: DomElement | null = null;
  for (const el of elements(frag)) if (lower(el.tagName) === "svg" || lower(el.tagName) === "symbol") { root = el; break; }
  if (!root) return "unknown";
  const sheet = new StyleSheetIndex();
  for (const css of context.css ?? []) sheet.add(css);
  const cascade = new Cascade(sheet);
  const ids = idIndex(frag);
  const paints = new PaintResolver(ids, cascade);
  const inh = context.inherited ?? {};
  const outer: Computed = { ...INITIAL, ...(inh.fill ? { fill: inh.fill } : {}), ...(inh.stroke ? { stroke: inh.stroke } : {}), ...(inh.color ? { color: inh.color } : {}), ...(inh.strokeWidth ? { "stroke-width": inh.strokeWidth } : {}), paintDeclared: !!(inh.fill || inh.stroke) };
  const rootStyle = cascade.styleUnder(root, outer);
  const got = collectShapes(root, rootStyle, cascade, paints, ids, false);
  const style = analyseShapes(got.shapes).style;
  const declared = got.shapes.some((s) => s.declared) || rootStyle.paintDeclared;
  if (!context.css?.length && !declared && got.classed) return "unknown";
  return style;
}

/**
 * One style for a family from its distinct glyphs' styles: the style of at least FAMILY_STYLE_MAJORITY of the
 * classified glyphs; else mixed when outline and filled glyphs (or mixed ones) meet; else the commonest. Unknown
 * glyphs do not vote; a family of only unknown glyphs is unknown.
 */
export function familyStyle(styles: IconStyle[]): IconStyle {
  const known = styles.filter((s) => s !== "unknown");
  if (!known.length) return "unknown";
  const counts = new Map<IconStyle, number>();
  for (const s of known) counts.set(s, (counts.get(s) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top[1] / known.length >= FAMILY_STYLE_MAJORITY) return top[0];
  if (counts.has("mixed") || (counts.has("outline") && counts.has("filled"))) return "mixed";
  return top[0];
}

// =====================================================================================================
// Candidates
// =====================================================================================================

type SizeSource = IconFamily["sizeSource"];
interface Box { w: number | null; h: number | null; source: SizeSource }

/** The Wayback toolbar and its wrappers: never part of the page's design. */
const ARCHIVE_ID = /^(?:wm-|wb-|donato)/i;
const ARCHIVE_URL = /\/_static\/|^(?:https?:)?\/\/web-static\.archive\.org\//i;
const ARCHIVE_PREFIX = /^(?:(?:https?:)?\/\/web\.archive\.org)?\/web\/\d{1,14}[a-z_]*\//i;
const LOGO_WORD = /logo|wordmark|brandmark/i;
const AVATAR_WORD = /avatar|headshot|portrait|profile[-_ ]?(?:pic|photo|image|img)|user[-_ ]?(?:pic|photo|image|img)/i;

const isArchiveFurniture = (el: DomElement) => {
  for (let e: DomElement | null = el; e; e = parentElement(e)) if (ARCHIVE_ID.test(attr(e, "id") ?? "")) return true;
  return false;
};

/** A link to a site's root ("/", "/index.html", "https://host/"): the classic logo link. */
export function isRootHref(href: string | undefined): boolean {
  if (!href) return false;
  let h = href.trim();
  for (let i = 0; i < 3 && ARCHIVE_PREFIX.test(h); i++) h = h.replace(ARCHIVE_PREFIX, "");
  if (!h || h.startsWith("#") || /^(?:javascript|mailto|tel):/i.test(h)) return false;
  try {
    const u = new URL(h, "https://root.invalid/");
    return /^\/(?:index\.(?:html?|php|aspx?))?$/i.test(u.pathname) && !u.search;
  } catch { return false; }
}

const labelOf = (el: DomElement) => [attr(el, "class"), attr(el, "id"), attr(el, "aria-label"), attr(el, "alt"), attr(el, "title")].filter(Boolean).join(" ");

/** Visible text inside `container` before `target` in document order ("Sign in →" puts its arrow after text; a logo link starts with the logo). */
function textBefore(container: DomElement, target: DomElement): boolean {
  const walk = (el: DomElement): boolean | null => {
    for (const n of el.childNodes) {
      if (n === target) return false;
      if (n.nodeName === "#text") { if ((n as { value: string }).value.trim()) return true; continue; }
      if (!isElement(n) || n.namespaceURI === SVG_NS || n.tagName === "script" || n.tagName === "style") continue;
      const r = walk(n);
      if (r !== null) return r;
    }
    return null;
  };
  return walk(container) === true;
}

/** In a link to the site root that starts with it, or labelled as a logo on itself, its <title>, or its near ancestors. */
function isLogoish(el: DomElement): boolean {
  if (LOGO_WORD.test(labelOf(el))) return true;
  for (const t of childElements(el)) if (lower(t.tagName) === "title" && LOGO_WORD.test(t.childNodes.map((n) => (n as { value?: string }).value ?? "").join(""))) return true;
  let depth = 0;
  for (let p = parentElement(el); p && depth < 6; p = parentElement(p), depth++) {
    const tag = lower(p.tagName);
    if (tag === "a") return (isRootHref(attr(p, "href")) && !textBefore(p, el)) || LOGO_WORD.test(labelOf(p));
    if (tag === "button" || tag === "body" || tag === "nav") return false;
    if (depth < 2 && LOGO_WORD.test(labelOf(p))) return true;
  }
  return false;
}

function cssLength(v: string | null, fontPx: number, parentPx: () => number | null): number | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  const m = /^(-?\d*\.?\d+)(px|em|rem|%|pt)?$/.exec(s);
  if (!m) return null;
  const n = parseFloat(m[1]);
  switch (m[2]) {
    case undefined: case "px": return n;
    case "em": return n * fontPx;
    case "rem": return n * ROOT_FONT_PX;
    case "pt": return (n * 4) / 3;
    case "%": { const p = parentPx(); return p === null ? null : (n / 100) * p; }
    default: return null;
  }
}

function viewBoxOf(el: DomElement): [number, number] | null {
  const vb = attr(el, "viewBox");
  if (!vb) return null;
  const n = vb.trim().split(/[\s,]+/).map(Number);
  return n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0 ? [n[2], n[3]] : null;
}

class Sizer {
  private memo = new Map<DomElement, Box>();
  constructor(private readonly cascade: Cascade) {}

  /** The declared box of an element: inline style over CSS rules over width/height attributes, % against the parent. */
  box(el: DomElement, depth = 0): Box {
    const hit = this.memo.get(el);
    if (hit) return hit;
    const cs = this.cascade.style(el);
    const parent = parentElement(el);
    const parentBox = () => (parent && depth < 6 ? this.box(parent, depth + 1) : null);
    // A CSS value that cannot be resolved here (auto, calc(), % of an unsized parent) falls back to the attribute.
    const byAttr = SIZED_BY_ATTRIBUTE.has(lower(el.tagName));
    let w = cssLength(cs.width, cs["font-size"], () => parentBox()?.w ?? null) ?? (byAttr ? cssLength(attr(el, "width") ?? null, cs["font-size"], () => null) : null);
    let h = cssLength(cs.height, cs["font-size"], () => parentBox()?.h ?? null) ?? (byAttr ? cssLength(attr(el, "height") ?? null, cs["font-size"], () => null) : null);
    let source: SizeSource = w !== null || h !== null ? "attributes" : "none";
    if (lower(el.tagName) === "svg") {
      const vb = viewBoxOf(el);
      if (vb && w !== null && h === null) h = (w * vb[1]) / vb[0];
      else if (vb && h !== null && w === null) w = (h * vb[0]) / vb[1];
      else if (vb && w === null && h === null) { w = vb[0]; h = vb[1]; source = "viewBox"; }
    }
    const out = { w, h, source };
    this.memo.set(el, out);
    return out;
  }
}

const longSide = (b: { w: number | null; h: number | null }) => (b.w === null && b.h === null ? null : Math.max(b.w ?? 0, b.h ?? 0));
const shortSide = (b: { w: number | null; h: number | null }) => (b.w === null ? b.h : b.h === null ? b.w : Math.min(b.w, b.h));

interface Candidate {
  format: IconFormat;
  key: string;
  grid: number | null;
  name?: string;
  glyph: IconGlyph;
  size: number | null;
  sizeSource: SizeSource;
  analysis: GlyphAnalysis | null;
}

const norm64 = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 64);

/** Every URL an <img> may draw (src, srcset candidates, lazy data-src), the one it names first leading. */
const imageUrls = (el: DomElement): string[] => {
  const src = attr(el, "src");
  const set = [attr(el, "srcset"), attr(el, "data-srcset")].flatMap((v) => (v ? splitTop(v, ",").map((c) => c.trim().split(/\s+/)[0]).filter(Boolean) : []));
  const out = [...(src && !/^data:/i.test(src) ? [src] : []), ...set, ...(attr(el, "data-src") ? [attr(el, "data-src") as string] : [])];
  return out.length ? out : src ? [src] : [];
};

/** An asset URL with the archive prefix, protocol, host and query off. */
const bareAsset = (url: string) => assetKey(url).replace(/^(?:https?:)?\/\/[^/]+/i, "");

/** Directory of an asset URL with the archive prefix, host and query off: the family name of a raster set. */
const assetDir = (url: string) => {
  const key = bareAsset(url);
  const i = key.lastIndexOf("/");
  return i > 0 ? key.slice(0, i) : key || undefined;
};

// =====================================================================================================
// The signature
// =====================================================================================================

/** Stylesheets in the page's own order: <link> and <style> elements as they appear, unmatched stored sheets after. Archive sheets and exact duplicates dropped. */
function pageSheets(doc: DomParent, css: CssSource[]): string[] {
  const keep = css.filter((s) => !(s.url && ARCHIVE_URL.test(s.url)));
  const byKey = new Map<string, CssSource>();
  for (const s of keep) if (s.url) byKey.set(assetKey(s.url), s);
  const out: string[] = [];
  const used = new Set<CssSource>();
  for (const el of elements(doc)) {
    const media = attr(el, "media");
    if (el.tagName === "style") {
      if (!media || mediaApplies(media)) out.push(el.childNodes.map((n) => (n as { value?: string }).value ?? "").join(""));
    } else if (el.tagName === "link" && /\bstylesheet\b/i.test(attr(el, "rel") ?? "")) {
      const href = attr(el, "href");
      if (!href || ARCHIVE_URL.test(href)) continue;
      const s = byKey.get(assetKey(href));
      if (!s || used.has(s)) continue;
      used.add(s);
      if ((!media || mediaApplies(media)) && attr(el, "disabled") === undefined) out.push(s.text);
    }
  }
  for (const s of keep) if (!used.has(s)) out.push(s.text);
  const seen = new Set<string>();
  return out.filter((t) => (t && !seen.has(t) ? (seen.add(t), true) : false));
}

export function iconSignature(inputs: IconInputs): IconSignature | undefined {
  if (!inputs.html) return undefined;
  const html = inputs.html;
  const doc = parseDocument(html);
  const sheet = new StyleSheetIndex();
  for (const text of pageSheets(doc, inputs.css)) sheet.add(text);
  const cascade = new Cascade(sheet);
  const sizer = new Sizer(cascade);
  const ids = idIndex(doc);
  const paints = new PaintResolver(ids, cascade);
  const probe: IconProbe | undefined = inputs.probe && !inputs.probe.error ? inputs.probe : undefined;
  const caveats: string[] = [];
  if (inputs.probe?.error) caveats.push(`icon probe failed (${inputs.probe.error}); sizes and paint from the cache`);
  if (!probe) caveats.push("rendered before the icon probe: sizes from attributes, CSS and the viewBox, paint from attributes, inline style and matched CSS rules");

  const logoHash = inputs.logo?.markup ? svgGeometryHash(inputs.logo.markup) : undefined;
  const logoSource = inputs.logo?.source;
  const excluded = { illustrations: 0, logos: 0, avatars: 0, archive: 0 };
  const candidates: Candidate[] = [];

  const all = [...elements(doc)];
  // ---- SVG ----
  const svgs = all.filter((e) => e.namespaceURI === SVG_NS && e.tagName === "svg");
  const probeByIndex = new Map((probe?.svgs ?? []).map((s) => [s.index, s]));
  const countsAgree = !!probe && probe.svgTotal === svgs.length;
  let joined = 0;
  let symbolsDeclared = 0;
  const symbolsUsed = new Set<string>();
  svgs.forEach((svg, index) => {
    if (hasSvgAncestor(svg)) return;
    const source = sourceOf(svg, html) ?? "";
    const symbols = [...elements(svg)].filter((e) => lower(e.tagName) === "symbol").length;
    symbolsDeclared += symbols;
    const rootStyle = cascade.style(svg);
    const got = collectShapes(svg, rootStyle, cascade, paints, ids, true);
    if (!got.shapes.length && !got.uses.length) return; // sprite sheet, gradient holder or empty
    if (isArchiveFurniture(svg)) { excluded.archive++; return; }
    let p: IconProbeSvg | undefined = probeByIndex.get(index);
    if (p) {
      const fp = norm64(firstPathData(source) ?? "");
      if (norm64(p.firstPath) !== fp || (!fp && !countsAgree)) p = undefined;
    }
    if (p) joined++;
    const declared = sizer.box(svg);
    const rendered = p && p.visible && p.width > 0 && p.height > 0 ? { w: p.width, h: p.height } : null;
    const size = rendered ? longSide(rendered) : longSide(declared);
    const sizeSource: SizeSource = rendered ? "render" : size === null ? "none" : declared.source;
    const spriteOnly = !got.shapes.length || (got.uses.length > 0 && !hasOwnShapes(svg));
    const useTarget = spriteOnly && got.uses[0]?.startsWith("#") ? ids.get(got.uses[0].slice(1)) : undefined;
    const glyphSource = useTarget ? sourceOf(useTarget, html) ?? source : source;
    const isLogo = (logoHash && svgGeometryHash(glyphSource) === logoHash) || isLogoish(svg);
    if (isLogo) { excluded.logos++; return; }
    if (size === null || size > ICON_MAX_PX) { excluded.illustrations++; return; }
    const sourceAnalysis = got.shapes.length ? analyseShapes(got.shapes) : null;
    // The probe sees a sprite use's own <use> paint, not the symbol's shapes: a resolved sprite keeps the source reading.
    const analysis = spriteOnly && useTarget ? sourceAnalysis ?? (p ? analyseProbe(p, null, paints) : null) : (p ? analyseProbe(p, sourceAnalysis, paints) : null) ?? sourceAnalysis;
    const vb = (useTarget ? viewBoxOf(useTarget) : null) ?? viewBoxOf(svg);
    const grid = vb ? Math.round(Math.max(vb[0], vb[1])) : null;
    if (spriteOnly) {
      const ref = got.uses[0] ?? "";
      const external = !ref.startsWith("#");
      const file = external ? assetKey(ref.split("#")[0]) : undefined;
      if (!external) symbolsUsed.add(ref);
      const hash = useTarget ? svgGeometryHash(glyphSource) : sha16(`sprite:${file ?? ""}#${ref.split("#")[1] ?? ""}`);
      const firstPath = useTarget ? firstPathKey(glyphSource) : undefined;
      candidates.push({ format: "svg-sprite", key: `svg-sprite|${file ?? ""}|${grid ?? ""}`, grid, ...(file ? { name: file } : {}), glyph: { hash, ...(firstPath ? { firstPath } : {}) }, size: size === null ? null : Math.round(size), sizeSource, analysis });
    } else {
      const firstPath = firstPathKey(source);
      candidates.push({ format: "svg-inline", key: `svg-inline|${grid ?? ""}`, grid, glyph: { hash: svgGeometryHash(source), ...(firstPath ? { firstPath } : {}) }, size: Math.round(size), sizeSource, analysis });
    }
  });
  if (probe) caveats.push(`probe joined ${joined} of ${svgs.length} svgs${probe.svgTotal !== svgs.length ? ` (the render counted ${probe.svgTotal})` : ""}`);
  if (symbolsDeclared) caveats.push(`sprite symbols: ${symbolsDeclared} declared, ${symbolsUsed.size} used`);

  // ---- rasters and posters ----
  const imgs = all.filter((e) => e.tagName === "img" && e.namespaceURI !== SVG_NS);
  const videos = all.filter((e) => e.tagName === "video");
  const rasterize = (els: DomElement[], probed: IconProbeImage[] | undefined, format: "raster" | "video-poster") => {
    const byIndex = new Map((probed ?? []).map((x) => [x.index, x]));
    els.forEach((el, index) => {
      const urls = format === "raster" ? imageUrls(el) : [attr(el, "poster") ?? ""].filter(Boolean);
      const url = urls[0];
      if (!url) return;
      if (ARCHIVE_URL.test(url) || isArchiveFurniture(el)) { excluded.archive++; return; }
      const pr = byIndex.get(index);
      const pj = pr && urls.some((u) => bareAsset(u) === bareAsset(pr.src)) ? pr : undefined;
      if (probe && !pj && !byIndex.has(index)) return; // measured: drawn larger than the icon box, or not drawn
      const declared = sizer.box(el);
      const box = pj ? { w: pj.width, h: pj.height } : declared;
      const size = longSide(box);
      const small = shortSide(box);
      if (size === null || size > ICON_MAX_PX || small === null || small < ICON_MIN_PX) return;
      const logo = (logoSource && normaliseLogoSource(url) === logoSource) || isLogoish(el);
      if (logo) { excluded.logos++; return; }
      const radius = cascade.style(el)["border-radius"];
      const round = !!radius && (/^(?:50|100)%$/.test(radius.trim()) || (cssLength(radius.split(/\s+/)[0], 16, () => null) ?? 0) * 2 >= (small ?? Infinity));
      if (AVATAR_WORD.test(`${labelOf(el)} ${assetKey(url)}`) || (format === "raster" && round)) { excluded.avatars++; return; }
      candidates.push({ format, key: format, grid: null, ...(assetDir(url) ? { name: assetDir(url) } : {}), glyph: { hash: sha16(`${format}:${assetKey(url)}`) }, size: Math.round(size), sizeSource: pj ? "render" : declared.source, analysis: null });
    });
  };
  rasterize(imgs, probe?.images, "raster");
  rasterize(videos, probe?.posters, "video-poster");

  // ---- icon fonts ----
  const declaredFonts = new Map<string, string>();
  for (const f of sheet.fontFaces) if (!declaredFonts.has(lower(f.family))) declaredFonts.set(lower(f.family), f.family);
  const iconFonts = new Set<string>([...sheet.puaFamilies]);
  for (const [k] of declaredFonts) if (ICON_FONT_NAME.test(k)) iconFonts.add(k);
  const fontGlyphs: { family: string; code: string; size: number; el: DomElement }[] = [];
  const SKIP_TEXT = new Set(["script", "style", "noscript", "template", "textarea", "title"]);
  for (const el of all) {
    if (el.namespaceURI === SVG_NS || SKIP_TEXT.has(el.tagName)) continue;
    if (isArchiveFurniture(el)) continue;
    for (const which of ["before", "after"] as const) {
      const ps = cascade.pseudo(el, which);
      if (!ps?.content || lower(ps.display) === "none") continue;
      const text = cssContentText(ps.content);
      if (!text) continue;
      const fam = familyOf(ps["font-family"]);
      const key = fam ? lower(fam) : "";
      const glyphs = [...text];
      if (isAllPua(text) || (key && iconFonts.has(key) && glyphs.length <= 2)) {
        if (key) iconFonts.add(key);
        fontGlyphs.push({ family: fam ?? "", code: text, size: ps["font-size"], el });
      }
    }
    const own = el.childNodes.filter((n) => n.nodeName === "#text").map((n) => (n as { value: string }).value).join("").trim();
    if (!own || own.length > 40) continue;
    if (isAllPua(own)) {
      const cs = cascade.style(el);
      const fam = familyOf(cs["font-family"]) ?? "";
      if (fam) iconFonts.add(lower(fam));
      fontGlyphs.push({ family: fam, code: own, size: cs["font-size"], el });
    } else if (/^[a-z][a-z0-9_]{1,39}$/.test(own) && iconFonts.size) {
      const cs = cascade.style(el);
      const fam = familyOf(cs["font-family"]);
      if (fam && iconFonts.has(lower(fam)) && ICON_FONT_NAME.test(fam)) fontGlyphs.push({ family: fam, code: own, size: cs["font-size"], el });
    }
  }
  const usedFonts = new Set<string>();
  for (const g of fontGlyphs) {
    const fam = g.family || "unknown";
    usedFonts.add(lower(fam));
    if (isLogoish(g.el)) { excluded.logos++; continue; }
    candidates.push({ format: "icon-font", key: `icon-font|${lower(fam)}`, grid: null, name: declaredFonts.get(lower(fam)) ?? fam, glyph: { hash: sha16(`font:${lower(fam)}:${g.code}`) }, size: Math.round(g.size), sizeSource: "attributes", analysis: null });
  }
  const probeOnly: IconProbe["fontGlyphs"] = [];
  if (probe) {
    for (const f of probe.fontGlyphs) {
      const k = lower(f.family);
      if (f.count <= 0 || !(iconFonts.has(k) || ICON_FONT_NAME.test(k))) continue;
      if (!usedFonts.has(k)) probeOnly.push(f);
      usedFonts.add(k);
    }
  }
  const declaredUnused = [...declaredFonts.entries()].filter(([k]) => iconFonts.has(k) && !usedFonts.has(k)).map(([, name]) => name).sort();
  if (fontGlyphs.length) caveats.push("icon-font glyph shapes live in the font file: their style is not read");

  const families = buildFamilies(candidates, probe);
  // An icon font the render drew but the cascade here could not place: its count and sizes are the render's, its glyphs unread.
  for (const f of probeOnly) {
    families.push({ format: "icon-font", style: "unknown", grid: null, strokeWidth: null, sizes: [...new Set(f.sizes.map(Math.round))].sort((a, b) => a - b), sizeSource: "render", colourMode: "currentColor", count: f.count, distinct: 0, glyphs: [], name: declaredFonts.get(lower(f.family)) ?? f.family });
    caveats.push(`icon font ${f.family}: drawn in the render, distinct glyphs not read`);
  }
  sortFamilies(families);
  if (families.some((f) => f.format === "raster" || f.format === "video-poster")) caveats.push("raster and poster icons: style is not read from pixels");
  const totals = { count: families.reduce((s, f) => s + f.count, 0), distinct: families.reduce((s, f) => s + f.distinct, 0), families: families.length };
  return { version: ICON_SIGNATURE_VERSION, families, dominant: families.length ? 0 : null, totals, declaredUnused, excluded, render: probe ? "measured" : "not_measured", caveats };
}

function hasSvgAncestor(el: DomElement): boolean {
  for (let p = parentElement(el); p; p = parentElement(p)) if (p.namespaceURI === SVG_NS && p.tagName === "svg") return true;
  return false;
}

/** Rendered shapes of the svg itself, outside <use>, defs and symbols. */
function hasOwnShapes(svg: DomElement): boolean {
  const walk = (el: DomElement): boolean => {
    for (const c of childElements(el)) {
      const t = lower(c.tagName);
      if (NON_RENDERED.has(t) || t === "use") continue;
      if (SHAPES.has(t) || walk(c)) return true;
    }
    return false;
  };
  return walk(svg);
}

const SOURCE_RANK: Record<SizeSource, number> = { render: 3, attributes: 2, viewBox: 1, none: 0 };
const FORMAT_ORDER: IconFormat[] = ["svg-inline", "svg-sprite", "icon-font", "raster", "video-poster"];

function buildFamilies(candidates: Candidate[], probe: IconProbe | undefined): IconFamily[] {
  const groups = new Map<string, Candidate[]>();
  for (const c of candidates) { const g = groups.get(c.key); if (g) g.push(c); else groups.set(c.key, [c]); }
  const out: IconFamily[] = [];
  for (const group of groups.values()) {
    const first = group[0];
    const byHash = new Map<string, Candidate>();
    for (const c of group) if (!byHash.has(c.glyph.hash)) byHash.set(c.glyph.hash, c);
    const distinct = [...byHash.values()];
    const analysed = distinct.map((c) => c.analysis).filter((a): a is GlyphAnalysis => !!a);
    const style = first.format === "svg-inline" || first.format === "svg-sprite" ? familyStyle(analysed.map((a) => a.style)) : "unknown";
    // Style is a property of the glyph set (distinct glyphs vote); colour mode and stroke width are as drawn (every instance votes).
    const drawn = group.map((c) => c.analysis).filter((a): a is GlyphAnalysis => !!a);
    const modes = drawn.map((a) => a.colourMode).filter((m) => m !== "unknown");
    let colourMode: IconColourMode = first.format === "icon-font" ? "currentColor" : (commonest(modes) ?? "unknown");
    if (colourMode === "single" && new Set(drawn.filter((a) => a.colourMode === "single").map((a) => a.colour)).size > 1) colourMode = "multi";
    const strokeWidth = commonest(drawn.filter((a) => a.strokeWidth !== null && a.kinds.strokeOnly > 0).map((a) => a.strokeWidth as number));
    const sizes = [...new Set(group.map((c) => c.size).filter((s): s is number => s !== null))].sort((a, b) => a - b);
    const sources = group.map((c) => c.sizeSource);
    const sizeSource = [...new Set(sources)].sort((a, b) => sources.filter((s) => s === b).length - sources.filter((s) => s === a).length || SOURCE_RANK[b] - SOURCE_RANK[a])[0] ?? "none";
    let count = group.length;
    let sizesOut = sizes;
    let src: SizeSource = sizeSource;
    if (first.format === "icon-font" && probe) {
      const pf = probe.fontGlyphs.find((f) => lower(f.family) === (first.name ? lower(first.name) : ""));
      if (pf && pf.count > 0) { count = pf.count; sizesOut = [...new Set(pf.sizes.map(Math.round))].sort((a, b) => a - b); src = "render"; }
    }
    out.push({
      format: first.format, style, grid: first.grid, strokeWidth: strokeWidth ?? null, sizes: sizesOut, sizeSource: src, colourMode,
      count, distinct: Math.min(distinct.length, count), glyphs: distinct.slice(0, MAX_ICON_HASHES).map((c) => c.glyph),
      ...(first.name ? { name: first.name } : {}),
    });
  }
  return out;
}

/** Most glyphs first (the dominant family is index 0); ties by distinct glyphs, format, grid and name, so the order is stable. */
function sortFamilies(families: IconFamily[]): void {
  families.sort((a, b) => b.count - a.count || b.distinct - a.distinct || FORMAT_ORDER.indexOf(a.format) - FORMAT_ORDER.indexOf(b.format) || (a.grid ?? 0) - (b.grid ?? 0) || (a.name ?? "").localeCompare(b.name ?? ""));
}
