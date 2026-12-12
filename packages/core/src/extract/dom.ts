/**
 * A thin wrapper over parse5 for the signature builders. parse5 is the HTML spec's own tree builder, so it handles
 * SVG foreign content the way a browser does (viewBox keeps its case, `xlink:href` keeps its prefix, `<svg/>`
 * self-closes, template content stays out of the tree) and, with source locations on, gives each element's exact
 * source text: `sourceOf(svg)` is the string svgGeometryHash reads. Document order here is the order of
 * document.querySelectorAll in the live DOM that page.html was serialised from.
 */
import { parse, parseFragment, type DefaultTreeAdapterTypes } from "parse5";

export type DomDocument = DefaultTreeAdapterTypes.Document;
export type DomFragment = DefaultTreeAdapterTypes.DocumentFragment;
export type DomElement = DefaultTreeAdapterTypes.Element;
export type DomNode = DefaultTreeAdapterTypes.Node;
export type DomParent = DefaultTreeAdapterTypes.ParentNode;

export const HTML_NS = "http://www.w3.org/1999/xhtml";
export const SVG_NS = "http://www.w3.org/2000/svg";

/** A whole page, with source locations unless `locations` is false (a large page parses faster without them). */
export function parseDocument(html: string, opts: { locations?: boolean } = {}): DomDocument {
  return parse(html, { sourceCodeLocationInfo: opts.locations ?? true });
}

/** A snippet (one SVG, a component's markup), parsed as body content, with source locations into `html`. */
export function parseSnippet(html: string): DomFragment {
  return parseFragment(html, { sourceCodeLocationInfo: true });
}

export function isElement(node: DomNode | null | undefined): node is DomElement {
  return !!node && typeof (node as DomElement).tagName === "string";
}

/** Every element under `root` in document order (pre-order). Template content is not part of the tree, as in a browser. */
export function* elements(root: DomParent): Generator<DomElement> {
  const stack: DomNode[] = [...root.childNodes].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    if (!isElement(node)) continue;
    yield node;
    for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
  }
}

/** The element children of `el`, in order. */
export function childElements(el: DomParent): DomElement[] {
  return el.childNodes.filter(isElement);
}

/** An attribute by its qualified name as written (`class`, `viewBox`, `xlink:href`); undefined when absent. */
export function attr(el: DomElement, name: string): string | undefined {
  for (const a of el.attrs) if ((a.prefix ? `${a.prefix}:${a.name}` : a.name) === name) return a.value;
  return undefined;
}

/** `href`, else `xlink:href` (SVG `<use>` and `<image>` take either). */
export function hrefOf(el: DomElement): string | undefined {
  return attr(el, "href") ?? attr(el, "xlink:href");
}

export function classList(el: DomElement): string[] {
  const c = attr(el, "class");
  return c ? c.split(/\s+/).filter(Boolean) : [];
}

export function parentElement(el: DomElement): DomElement | null {
  const p = el.parentNode;
  return isElement(p) ? p : null;
}

/** Ancestors from the parent upward. */
export function* ancestors(el: DomElement): Generator<DomElement> {
  for (let p = parentElement(el); p; p = parentElement(p)) yield p;
}

/** The element itself or its nearest ancestor that passes `test`. */
export function closest(el: DomElement, test: (e: DomElement) => boolean): DomElement | null {
  for (let e: DomElement | null = el; e; e = parentElement(e)) if (test(e)) return e;
  return null;
}

/** Concatenated text of the subtree (script and style text included, as textContent does). */
export function textContent(node: DomNode): string {
  if (node.nodeName === "#text") return (node as DefaultTreeAdapterTypes.TextNode).value;
  const kids = (node as DomParent).childNodes;
  if (!kids) return "";
  let out = "";
  for (const c of kids) out += textContent(c);
  return out;
}

/** The element's exact source text in `html` (start tag to end tag); undefined without locations. */
export function sourceOf(el: DomElement, html: string): string | undefined {
  const loc = el.sourceCodeLocation;
  return loc && loc.endOffset > loc.startOffset ? html.slice(loc.startOffset, loc.endOffset) : undefined;
}

/** Every element with an id, first one wins (as getElementById). */
export function idIndex(root: DomParent): Map<string, DomElement> {
  const out = new Map<string, DomElement>();
  for (const el of elements(root)) {
    const id = attr(el, "id");
    if (id && !out.has(id)) out.set(id, el);
  }
  return out;
}
