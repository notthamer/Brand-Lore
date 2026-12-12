/**
 * The page's CSS as the motion signature reads it (package A): the stored stylesheets plus the page's inline
 * <style> blocks, archive furniture dropped by URL, identical sheets read once, split into rules by a brace-aware
 * scanner (comments, strings, escapes, nested @media/@supports/@layer/@container and CSS nesting), with
 * @keyframes kept apart, a custom-property map and var() resolution. Also the bridge to the HTML: which class
 * names, ids, tags and attributes the saved DOM holds, so a rule counts only when its selector can match the page.
 * Pure: no I/O.
 */
import type { CssSource } from "./signatures.js";

export interface CssDecl { property: string; value: string; important: boolean }

export interface CssRule {
  selector: string;
  decls: CssDecl[];
  /** Preludes of the enclosing at-rules, outermost first ("media (max-width: 600px)", "supports (display: grid)"). */
  at: string[];
  /** Position over the whole page's CSS, in source order. */
  order: number;
}

export interface CssKeyframeFrame { keys: string[]; decls: CssDecl[] }
export interface CssKeyframes { name: string; frames: CssKeyframeFrame[]; at: string[]; order: number }

export interface CustomPropertyDef { value: string; selector: string; specificity: number; order: number }

export interface PageCss {
  rules: CssRule[];
  keyframes: CssKeyframes[];
  /** Custom properties by name (case kept, as CSS does), every definition outside reduced-motion and print blocks. */
  custom: Map<string, CustomPropertyDef[]>;
  /** The sheets read, in order: stored stylesheets first, then inline blocks. */
  sheets: { origin: "sheet" | "inline"; url?: string; file?: string; bytes: number }[];
  dropped: { archive: number; duplicate: number };
  /** Every sheet's text joined, for whole-CSS lookups (the truncated-easing completion). */
  text: string;
}

/** Stylesheets the Wayback Machine injects into every page (toolbar, icon font): never the site's own. */
export function isArchiveStylesheet(url: string | undefined): boolean {
  return typeof url === "string" && /(?:^|\/\/)(?:web-static\.archive\.org|web\.archive\.org)\/_static\//i.test(url);
}

/** The text of every inline <style> block, in document order. */
export function inlineStyleBlocks(html: string): string[] {
  return [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1]);
}

/** Skip a comment or a string starting at i; returns the index after it, or i when there is neither. */
function skipOpaque(s: string, i: number): number {
  const ch = s[i];
  if (ch === "/" && s[i + 1] === "*") {
    const end = s.indexOf("*/", i + 2);
    return end < 0 ? s.length : end + 2;
  }
  if (ch === '"' || ch === "'") {
    let j = i + 1;
    while (j < s.length && s[j] !== ch) { if (s[j] === "\\") j++; else if (s[j] === "\n") break; j++; }
    return Math.min(s.length, j + 1);
  }
  return i;
}

/** Index of the "}" closing the block whose "{" is at open, comments, strings and escapes skipped; s.length when unclosed. */
function blockEnd(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const j = skipOpaque(s, i);
    if (j !== i) { i = j - 1; continue; }
    const ch = s[i];
    if (ch === "\\") { i++; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return i; }
  }
  return s.length;
}

type Item = { kind: "decl"; text: string } | { kind: "block"; prelude: string; body: string };

/**
 * The items of a block body (or of a whole sheet): declarations ending at ";" and blocks "prelude { body }", with
 * comments dropped and ";" or "{" inside parentheses or strings ignored (url(data:…;base64,…)).
 */
function items(s: string): Item[] {
  const out: Item[] = [];
  let cur = "";
  let paren = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "/" && s[i + 1] === "*") { i = skipOpaque(s, i) - 1; continue; }
    const j = skipOpaque(s, i);
    if (j !== i) { cur += s.slice(i, j); i = j - 1; continue; }
    const ch = s[i];
    if (ch === "\\") { cur += s.slice(i, i + 2); i++; continue; }
    if (ch === "(") paren++;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    if (paren === 0 && ch === ";") { if (cur.trim()) out.push({ kind: "decl", text: cur.trim() }); cur = ""; continue; }
    if (paren === 0 && ch === "{") {
      const end = blockEnd(s, i);
      out.push({ kind: "block", prelude: cur.trim(), body: s.slice(i + 1, end) });
      cur = "";
      i = end;
      continue;
    }
    if (paren === 0 && ch === "}") { cur = ""; continue; } // a stray close: drop what preceded it
    cur += ch;
  }
  if (cur.trim()) out.push({ kind: "decl", text: cur.trim() });
  return out;
}

/** "color: red !important" to a declaration; undefined when there is no property. Custom property names keep their case. */
export function parseDecl(text: string): CssDecl | undefined {
  const colon = text.indexOf(":");
  if (colon <= 0) return undefined;
  const rawProp = text.slice(0, colon).trim();
  if (!/^-?-?[a-zA-Z_][\w-]*$/.test(rawProp) && !/^--[\w-]+$/.test(rawProp)) return undefined;
  const property = rawProp.startsWith("--") ? rawProp : rawProp.toLowerCase();
  let value = text.slice(colon + 1).trim();
  let important = false;
  const imp = /\s*!\s*important\s*$/i.exec(value);
  if (imp) { important = true; value = value.slice(0, imp.index).trim(); }
  return { property, value, important };
}

/** Vendor prefix off a property name: -webkit-transform is transform. */
export const unprefixed = (property: string) => property.replace(/^-(?:webkit|moz|ms|o)-/, "");

const GROUPING_AT = /^@(?:media|supports|layer|container|document|-moz-document|scope|starting-style)\b/i;
const KEYFRAMES_AT = /^@(?:-(?:webkit|moz|o|ms)-)?keyframes\s+/i;

/** Nested selector against its parent: "&:hover" in ".a" is ".a:hover"; a nested selector with no "&" is a descendant. */
function nestSelector(parent: string, child: string): string {
  const p = /,/.test(parent) ? `:is(${parent})` : parent;
  return splitSelectorList(child).map((c) => (c.includes("&") ? c.replace(/&/g, p) : `${p} ${c}`)).join(", ");
}

/** Split a selector list on top-level commas (not inside :is(), :not() or attribute values). */
export function splitSelectorList(selector: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = "", quote = "";
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) { cur += ch; if (ch === "\\") { cur += selector[i + 1] ?? ""; i++; } else if (ch === quote) quote = ""; continue; }
    if (ch === "\\") { cur += ch + (selector[i + 1] ?? ""); i++; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

interface SheetParse { rules: CssRule[]; keyframes: CssKeyframes[] }

function walk(body: string, at: string[], parent: string | undefined, out: SheetParse, counter: { n: number }): void {
  const all = items(body);
  // The rule's own declarations take their place before any rule nested in it, as the cascade reads them.
  if (parent !== undefined) {
    const decls = all.flatMap((it) => (it.kind === "decl" ? [parseDecl(it.text)].filter((d): d is CssDecl => !!d) : []));
    if (decls.length) out.rules.push({ selector: parent, decls, at, order: counter.n++ });
  }
  for (const it of all) {
    if (it.kind === "decl") continue; // declarations above; at the top level, @import, @charset or junk
    const prelude = it.prelude;
    if (prelude.startsWith("@")) {
      if (GROUPING_AT.test(prelude)) { walk(it.body, [...at, prelude.slice(1).trim()], parent, out, counter); continue; }
      if (KEYFRAMES_AT.test(prelude)) {
        const name = prelude.replace(KEYFRAMES_AT, "").trim().replace(/^(["'])(.*)\1$/, "$2");
        const frames: CssKeyframeFrame[] = [];
        for (const f of items(it.body)) {
          if (f.kind !== "block") continue;
          frames.push({ keys: f.prelude.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean), decls: items(f.body).flatMap((d) => (d.kind === "decl" ? [parseDecl(d.text)].filter((x): x is CssDecl => !!x) : [])) });
        }
        if (name) out.keyframes.push({ name, frames, at, order: counter.n++ });
        continue;
      }
      continue; // @font-face, @page, @property, @counter-style …: no motion in them
    }
    walk(it.body, at, parent === undefined ? prelude : nestSelector(parent, prelude), out, counter);
  }
}

/** One sheet split into style rules and keyframes. A rule with nested rules yields its own declarations and each nested rule, selectors resolved. */
export function parseStylesheet(text: string, counter = { n: 0 }): SheetParse {
  const out: SheetParse = { rules: [], keyframes: [] };
  walk(text, [], undefined, out, counter);
  return out;
}

/** The rule sits in a block that only applies to reduced motion or to print: it describes a variant, never the brand's motion. */
export function inVariantBlock(at: readonly string[]): boolean {
  return at.some((a) => /prefers-reduced-motion\s*:\s*reduce/i.test(a) || /^media\s+(?:only\s+)?print\b/i.test(a));
}

/**
 * Specificity as one number (ids 100, classes, attributes and pseudo-classes 10, types and pseudo-elements 1),
 * the lowest of a selector list. Arguments of :not(), :is(), :has() count as one class (an approximation).
 */
export function selectorSpecificity(selector: string): number {
  let min = Infinity;
  for (const sel of splitSelectorList(selector)) {
    const s = sel.replace(/\\./g, "x").replace(/\[[^\]]*\]/g, ".a").replace(/::?[a-zA-Z-]+\((?:[^()]|\([^()]*\))*\)/g, ".a").replace(/:where\(\)/g, "");
    const ids = (s.match(/#[\w-]+/g) ?? []).length;
    const classes = (s.match(/\.[\w-]+/g) ?? []).length + (s.match(/(?<!:):[\w-]+/g) ?? []).length;
    const types = (s.replace(/[.#:][\w-]+/g, " ").match(/(?:^|[\s>+~(])[a-zA-Z][\w-]*/g) ?? []).length + (s.match(/::[\w-]+/g) ?? []).length;
    min = Math.min(min, ids * 100 + classes * 10 + types);
  }
  return Number.isFinite(min) ? min : 0;
}

export interface CssInputSheet { origin: "sheet" | "inline"; url?: string; file?: string; text: string }

/**
 * The page's sheets in order: stored stylesheets (archive furniture dropped by URL), then the inline <style>
 * blocks of the HTML; a sheet whose text equals one already read is dropped as a duplicate (the archive stores one
 * file under a cs_ URL and a plain one, and inline blocks repeat per component).
 */
export function pageStylesheets(css: readonly CssSource[], html: string): { sheets: CssInputSheet[]; dropped: { archive: number; duplicate: number } } {
  const seen = new Set<string>();
  const sheets: CssInputSheet[] = [];
  let archive = 0, duplicate = 0;
  const add = (s: CssInputSheet) => {
    const key = s.text.trim();
    if (!key) return;
    if (seen.has(key)) { duplicate++; return; }
    seen.add(key);
    sheets.push(s);
  };
  for (const c of css) {
    if (isArchiveStylesheet(c.url)) { archive++; continue; }
    add({ origin: "sheet", ...(c.url ? { url: c.url } : {}), ...(c.file ? { file: c.file } : {}), text: c.text });
  }
  for (const text of inlineStyleBlocks(html)) add({ origin: "inline", text });
  return { sheets, dropped: { archive, duplicate } };
}

const STATE_PSEUDO = /:(?:hover|focus|focus-visible|focus-within|active|checked|target|visited)\b/i;

/** Parse the whole page's CSS: rules and keyframes in source order across sheets, and the custom-property map. */
export function parsePageCss(css: readonly CssSource[], html: string): PageCss {
  const { sheets, dropped } = pageStylesheets(css, html);
  const counter = { n: 0 };
  const rules: CssRule[] = [];
  const keyframes: CssKeyframes[] = [];
  for (const s of sheets) {
    const p = parseStylesheet(s.text, counter);
    rules.push(...p.rules);
    keyframes.push(...p.keyframes);
  }
  rules.sort((a, b) => a.order - b.order);
  const custom = new Map<string, CustomPropertyDef[]>();
  for (const r of rules) {
    // A value set only on hover, focus or another user state is that state's, never the base a var() resolves to.
    if (inVariantBlock(r.at) || splitSelectorList(r.selector).every((s) => STATE_PSEUDO.test(s))) continue;
    for (const d of r.decls) {
      if (!d.property.startsWith("--")) continue;
      const list = custom.get(d.property) ?? [];
      list.push({ value: d.value, selector: r.selector, specificity: selectorSpecificity(r.selector), order: r.order });
      custom.set(d.property, list);
    }
  }
  return { rules, keyframes, custom, sheets: sheets.map((s) => ({ origin: s.origin, ...(s.url ? { url: s.url } : {}), ...(s.file ? { file: s.file } : {}), bytes: s.text.length })), dropped, text: sheets.map((s) => s.text).join("\n") };
}

/**
 * The value a custom property takes for var() resolution: its base definition, the one on the least specific
 * selector (a modifier class or state overrides it with a more specific one), the last of those in source order
 * as the cascade would have it. Definitions in reduced-motion and print blocks never count (parsePageCss).
 */
export function customValue(custom: PageCss["custom"], name: string): string | undefined {
  const defs = custom.get(name);
  if (!defs?.length) return undefined;
  let best = defs[0];
  for (const d of defs) if (d.specificity < best.specificity || (d.specificity === best.specificity && d.order > best.order)) best = d;
  return best.value;
}

const MAX_VAR_DEPTH = 8;

/**
 * Replace every var(--x, fallback) with the property's value (customValue), else the fallback, recursively up to
 * eight levels with cycles cut. `overrides` win over the page's definitions (a :hover rule that sets --x). Matches
 * var( only as a function, not inside a longer name. `unresolved` is true when some var() had neither.
 */
export function resolveVars(value: string, custom: PageCss["custom"], overrides?: ReadonlyMap<string, string>): { value: string; unresolved: boolean } {
  let unresolved = false;
  const run = (v: string, depth: number, stack: string[]): string => {
    if (!/var\(/i.test(v)) return v;
    let out = "";
    let i = 0;
    while (i < v.length) {
      const at = v.slice(i).search(/(?<![\w-])var\(/i);
      if (at < 0) { out += v.slice(i); break; }
      out += v.slice(i, i + at);
      const open = i + at + 3;
      let depthP = 0, j = open;
      for (; j < v.length; j++) { if (v[j] === "(") depthP++; else if (v[j] === ")") { depthP--; if (depthP === 0) break; } }
      const inner = v.slice(open + 1, j);
      const comma = (() => { let d = 0; for (let k = 0; k < inner.length; k++) { if (inner[k] === "(") d++; else if (inner[k] === ")") d--; else if (inner[k] === "," && d === 0) return k; } return -1; })();
      const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
      const fallback = comma < 0 ? undefined : inner.slice(comma + 1).trim();
      const own = depth < MAX_VAR_DEPTH && !stack.includes(name) ? overrides?.get(name) ?? customValue(custom, name) : undefined;
      if (own !== undefined) out += run(own, depth + 1, [...stack, name]);
      else if (fallback !== undefined) out += run(fallback, depth + 1, stack);
      else { unresolved = true; out += v.slice(i + at, j + 1); }
      i = j + 1;
    }
    return out;
  };
  return { value: run(value, 0, []), unresolved };
}

// ---- the HTML side ----

export interface HtmlTag {
  name: string;
  /** The raw attribute text of the start tag. */
  attrs: string;
  start: number;
  end: number;
  close: boolean;
  selfClosing: boolean;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

/** Every start and end tag of the HTML in order, comments and the raw text of <style> and <script> skipped. */
export function scanTags(html: string): HtmlTag[] {
  const out: HtmlTag[] = [];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (!m[2]) continue;
    const name = m[2].toLowerCase();
    const close = m[1] === "/";
    const attrs = m[3] ?? "";
    out.push({ name, attrs, start: m.index, end: m.index + m[0].length, close, selfClosing: !close && (VOID.has(name) || /\/\s*$/.test(attrs)) });
    if (!close && (name === "style" || name === "script")) {
      const endTag = new RegExp(`</${name}\\s*>`, "ig");
      endTag.lastIndex = re.lastIndex;
      const e = endTag.exec(html);
      if (e) re.lastIndex = e.index;
    }
  }
  return out;
}

/** A start tag's attributes in order, names lowercased, values as written ("" for a bare attribute). */
export function parseAttrs(attrs: string): [string, string][] {
  const out: [string, string][] = [];
  const s = attrs;
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /[\s/]/.test(s[i])) i++;
    let name = "";
    while (i < s.length && !/[\s/=>]/.test(s[i])) name += s[i++];
    while (i < s.length && /\s/.test(s[i])) i++;
    let value = "";
    if (s[i] === "=") {
      i++;
      while (i < s.length && /\s/.test(s[i])) i++;
      const q = s[i];
      if (q === '"' || q === "'") { const end = s.indexOf(q, i + 1); value = s.slice(i + 1, end < 0 ? s.length : end); i = end < 0 ? s.length : end + 1; }
      else { while (i < s.length && !/[\s>]/.test(s[i])) value += s[i++]; }
    }
    if (name) out.push([name.toLowerCase(), value]);
    else i++;
  }
  return out;
}

/** One attribute's value from a start tag's attribute text ("" for a bare attribute); undefined when absent. */
export function attr(attrs: string, name: string): string | undefined {
  const n = name.toLowerCase();
  for (const [k, v] of parseAttrs(attrs)) if (k === n) return v;
  return undefined;
}

export interface HtmlVocabulary { tags: Set<string>; classes: Set<string>; ids: Set<string>; attributes: Set<string> }

/** What a selector can match in the saved DOM: tag names, class tokens, ids and attribute names. */
export function htmlVocabulary(html: string, tags: HtmlTag[] = scanTags(html)): HtmlVocabulary {
  const v: HtmlVocabulary = { tags: new Set(), classes: new Set(), ids: new Set(), attributes: new Set() };
  for (const t of tags) {
    if (t.close) continue;
    v.tags.add(t.name);
    if (!t.attrs.trim()) continue;
    for (const [k, val] of parseAttrs(t.attrs)) {
      v.attributes.add(k);
      if (k === "class") { for (const c of val.split(/\s+/)) if (c) v.classes.add(c.replace(/&amp;/g, "&")); }
      else if (k === "id" && val) v.ids.add(val);
    }
  }
  return v;
}

function unescapeIdent(s: string): string {
  return s.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g, (_, hex: string | undefined, ch: string | undefined) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch ?? ""));
}

/** What one complex selector needs of the DOM: every class, id, type and attribute name it names outside functional pseudo-classes. */
export function selectorNeeds(selector: string): { classes: string[]; ids: string[]; tags: string[]; attributes: string[] } {
  const need = { classes: [] as string[], ids: [] as string[], tags: [] as string[], attributes: [] as string[] };
  const s = selector;
  let i = 0;
  let compoundStart = true;
  const ident = (from: number): [string, number] => {
    let j = from, out = "";
    while (j < s.length) {
      const ch = s[j];
      if (ch === "\\") { out += s.slice(j, j + 2); j += 2; continue; }
      if (/[\w-]/.test(ch) || ch.charCodeAt(0) > 127) { out += ch; j++; continue; }
      break;
    }
    return [unescapeIdent(out), j];
  };
  while (i < s.length) {
    const ch = s[i];
    if (/[\s>+~]/.test(ch)) { compoundStart = true; i++; continue; }
    if (ch === ".") { const [n, j] = ident(i + 1); if (n) need.classes.push(n); i = j; compoundStart = false; continue; }
    if (ch === "#") { const [n, j] = ident(i + 1); if (n) need.ids.push(n); i = j; compoundStart = false; continue; }
    if (ch === "[") {
      let j = i + 1, quote = "";
      for (; j < s.length; j++) { const c = s[j]; if (quote) { if (c === quote) quote = ""; continue; } if (c === '"' || c === "'") quote = c; else if (c === "]") break; }
      const name = /^\s*([^\s~|^$*=\]]+)/.exec(s.slice(i + 1, j))?.[1];
      if (name) need.attributes.push(name.toLowerCase().replace(/^[^|]*\|/, ""));
      i = j + 1; compoundStart = false; continue;
    }
    if (ch === ":") {
      let j = i + 1;
      if (s[j] === ":") j++;
      const [, k] = ident(j);
      j = k;
      if (s[j] === "(") { let d = 0; for (; j < s.length; j++) { if (s[j] === "(") d++; else if (s[j] === ")") { d--; if (d === 0) { j++; break; } } } }
      i = j; compoundStart = false; continue;
    }
    if (ch === "*" || ch === "&" || ch === "|") { i++; compoundStart = false; continue; }
    if (compoundStart && /[a-zA-Z]/.test(ch)) { const [n, j] = ident(i); need.tags.push(n.toLowerCase()); i = j; compoundStart = false; continue; }
    i++;
  }
  return need;
}

/** Some selector of the list can match the saved DOM by its names (structure is not checked). */
export function selectorPresent(selector: string, vocab: HtmlVocabulary): boolean {
  return splitSelectorList(selector).some((sel) => {
    const n = selectorNeeds(sel);
    return n.classes.every((c) => vocab.classes.has(c)) && n.ids.every((x) => vocab.ids.has(x)) && n.tags.every((t) => vocab.tags.has(t)) && n.attributes.every((a) => vocab.attributes.has(a));
  });
}
