/**
 * Every link on a cached homepage, read from the parse5 tree: the URL key novelty is decided on, the verbatim claim
 * text and its folded key, why a link is hidden (kept, never dropped), and its zone (descriptive only). Anchors,
 * `<area>` and SVG `<a>` count. Pure: html or a parsed document in, links out.
 */
import { ancestors, attr, classList, closest, elements, hrefOf, HTML_NS, isElement, parentElement, parseDocument, SVG_NS, type DomDocument, type DomElement, type DomParent } from "../extract/dom.js";
import { LANGUAGE_CODES, LOCALE_CODES } from "../detect/insights.js";
import { SR_ONLY_CLASSES } from "../detect/voice.js";
import { registrableDomain } from "../util/slug.js";
import type { PageLinkT, TextSourceT, VisibilityT, ZoneT } from "./schema.js";

/** Hrefs that go nowhere on the web: in-page anchors, mail, phone and script links. */
export const DROPPED_HREF = /^(?:#|mailto:|tel:|javascript:)/i;
/** Query parameters that only track a visit. */
export const DROPPED_QUERY = /^(?:utm_.*|gclid|fbclid)$/i;
/** The Wayback prefix in both forms: absolute (also protocol-relative) and root-relative. */
const ARCHIVE_PREFIX = /^(?:(?:https?:)?\/\/(?:web\.)?archive\.org)?\/web\/\d{1,17}[a-z_]*\//i;
const ARCHIVE_DOMAIN = "archive.org";

export interface Resolved {
  url: URL;
  /** The URL pointed at the archive's own host (a playback asset, or a link the archive left relative). */
  archiveHost: boolean;
}

/**
 * The original URL behind an archived href: the archive prefix stripped (repeatedly, for nested rewrites), the result
 * read against the page's original URL. A link the archive left relative was serialised against the archive's host
 * (https://web.archive.org/pricing); its path is read against the page's own URL instead. Null for dropped hrefs.
 */
export function resolveHref(raw: string, base: string): Resolved | null {
  let s = raw.trim();
  if (DROPPED_HREF.test(s)) return null;
  let stripped = false;
  for (let i = 0; i < 3; i++) {
    const m = ARCHIVE_PREFIX.exec(s);
    if (!m) break;
    s = s.slice(m[0].length);
    stripped = true;
  }
  if (stripped) {
    s = s.replace(/^(https?:)\/(?!\/)/i, "$1//");
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && !s.startsWith("/") && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$)/i.test(s)) s = `http://${s}`;
    if (DROPPED_HREF.test(s)) return null;
  }
  let url: URL;
  try { url = new URL(s, base); } catch { return null; }
  const web = url.protocol === "http:" || url.protocol === "https:";
  if (web && registrableDomain(url.hostname) === ARCHIVE_DOMAIN) {
    try { return { url: new URL(url.pathname + url.search + url.hash, base), archiveHost: true }; } catch { return null; }
  }
  return { url, archiveHost: false };
}

/**
 * Locale subtags after a two-letter code, repeatable: a two-letter region, a three-digit region or a script subtag
 * (en-gb, es-419, zh-hans, pt-br-us, zh-hans-cn-us). Nothing else: /ai-sdk and /no-code are not locales.
 */
const SUBTAGS = "(?:[-_](?:[a-z]{2}|\\d{3}|hans|hant|latn|cyrl))*";
/** A path's first segment read as a locale: a two-letter code (group 1) and its subtags, then the segment ends. */
export const LOCALE_SEGMENT = new RegExp(`^\\/([a-z]{2})${SUBTAGS}(?=\\/|$)`);
/** A host's first label read as a locale. */
const LOCALE_LABEL = new RegExp(`^([a-z]{2})${SUBTAGS}$`);

/**
 * Host for the key: lowercased, without `www.` and without a leading language label on a subdomain (fr.example.com
 * and pt-br.example.com are example.com). The label must lead with an ISO 639-1 language code: a country-only label
 * such as tv. names a site of its own.
 */
export function keyHost(hostname: string): string {
  let h = hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const labels = h.split(".");
  const m = LOCALE_LABEL.exec(labels[0]);
  if (m && LANGUAGE_CODES.has(m[1]) && labels.length > 1 && registrableDomain(h) !== h) h = labels.slice(1).join(".");
  return h;
}

/**
 * The path without its locale prefix, on the brand's own links only (another site's paths follow its own scheme). A
 * language-led prefix is dropped whether or not more path follows (/de, /en-gb/pricing, /pt-br-us); a country-led one
 * only when another segment follows (/us/pricing is /pricing, while /us, /ai and /tv stay pages of their own).
 */
export function stripLocale(path: string): string {
  const m = LOCALE_SEGMENT.exec(path);
  if (!m) return path;
  const rest = path.slice(m[0].length);
  if (LANGUAGE_CODES.has(m[1])) return rest;
  return LOCALE_CODES.has(m[1]) && /^\/[^/]/.test(rest) ? rest : path;
}

const decodeName = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };

export interface UrlKey { key: string; url: string; host: string; self: boolean }

/**
 * The URL key: archive prefix stripped; host per keyHost; full path lowercased, a locale prefix dropped on the brand's
 * own links (stripLocale), trailing slashes trimmed; query kept except utm_*, gclid and fbclid; fragment dropped.
 * `self` when the host's registrable domain is the brand's. Null for `#`, mailto:, tel: and javascript: hrefs.
 */
export function urlKey(raw: string, base: string, brand: string): UrlKey | null {
  const r = resolveHref(raw, base);
  if (!r) return null;
  const u = r.url;
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    const bare = u.href.replace(/#.*$/, "");
    return { key: bare, url: u.href, host: "", self: false };
  }
  const hostname = u.hostname.toLowerCase().replace(/\.$/, "");
  const self = registrableDomain(hostname) === brand;
  let path = u.pathname.toLowerCase();
  if (self) path = stripLocale(path);
  path = path.replace(/\/+$/, "");
  const query = u.search.slice(1).split("&").filter((p) => p && !DROPPED_QUERY.test(decodeName(p.split("=")[0])));
  return { key: `${keyHost(hostname)}${path}${query.length ? `?${query.join("&")}` : ""}`, url: u.href, host: hostname, self };
}

/** The text walker never reads these. */
const SKIP_TEXT = new Set(["script", "style", "noscript", "template"]);
/** HTML elements whose boundaries separate words; inline text runs together, as written. */
const BLOCK = new Set([
  "address", "article", "aside", "blockquote", "caption", "dd", "details", "dialog", "div", "dl", "dt", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "legend", "li", "main", "menu", "nav", "ol", "option", "p",
  "pre", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
]);
const SR_ONLY = new Set<string>(SR_ONLY_CLASSES);
const isSrOnly = (el: DomElement) => classList(el).some((c) => SR_ONLY.has(c));

/** Whitespace collapsed to single spaces and trimmed; format characters such as U+FEFF are not whitespace and stay (String.trim would drop them). */
export const collapse = (s: string) => s.replace(/\p{White_Space}+/gu, " ").replace(/^ | $/g, "");

/** The folded text key: NFKC, format characters removed, lowercased, whitespace collapsed; digits kept. */
export function textKey(claim: string): string {
  return collapse(claim.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase());
}

function gather(node: DomParent, out: string[], want: "visible" | "sr", inSr: boolean): void {
  for (const c of node.childNodes) {
    if (c.nodeName === "#text") {
      if ((want === "visible") !== inSr) out.push((c as unknown as { value: string }).value);
      continue;
    }
    if (!isElement(c)) continue;
    const tag = c.tagName.toLowerCase();
    if (SKIP_TEXT.has(tag)) continue;
    if (tag === "br") { out.push(" "); continue; }
    const block = c.namespaceURI === HTML_NS && BLOCK.has(tag);
    if (block) out.push(" ");
    gather(c, out, want, inSr || isSrOnly(c));
    if (block) out.push(" ");
  }
}

const textOf = (el: DomElement, want: "visible" | "sr") => { const out: string[] = []; gather(el, out, want, isSrOnly(el)); return collapse(out.join("")); };

const ariaHidden = (e: DomElement) => (attr(e, "aria-hidden") ?? "").trim().toLowerCase() === "true";
/** `d` sits in an aria-hidden subtree below `root` (the link's own visibility is recorded apart and never silences it). */
function hiddenBelow(d: DomElement, root: DomElement): boolean {
  for (let e: DomElement | null = d; e && e !== root; e = parentElement(e)) if (ariaHidden(e)) return true;
  return false;
}
const isImgRole = (e: DomElement) => (attr(e, "role") ?? "").trim().toLowerCase().split(/\s+/).includes("img");

/**
 * The name of an image inside the link (an area's own alt), in document order: an HTML img's alt, or the aria-label
 * of an svg or a role="img" element (an svg logo's alt). Descendants inside an aria-hidden subtree are skipped.
 */
function imageNameOf(el: DomElement): string {
  if (el.tagName === "area") return collapse(attr(el, "alt") ?? "");
  for (const d of elements(el)) {
    if (hiddenBelow(d, el)) continue;
    const name = d.tagName === "img" && d.namespaceURI === HTML_NS ? attr(d, "alt")
      : d.tagName === "svg" || isImgRole(d) ? attr(d, "aria-label") : undefined;
    const v = collapse(name ?? "");
    if (v) return v;
  }
  return "";
}

/** The target's path (and query) for a link with no text at all. */
function pathClaim(url: string): string {
  try { const u = new URL(url); return u.protocol === "http:" || u.protocol === "https:" ? `${u.pathname}${u.search}` : url; } catch { return url; }
}

export interface LinkText { claim: string; textKey: string; textSource: TextSourceT; flags: string[] }

/**
 * The link's claim, verbatim: decoded text with whitespace collapsed, spaces only at block boundaries and `<br>`,
 * script, style, noscript and template never read. Empty visible text falls back to screen-reader text, then an
 * image's name (imageNameOf: an img alt, or an svg or role="img" aria-label; recorded as `alt`), then the link's own
 * aria-label, then title; with none, the target path is the claim and the link is flagged `no_text` (flagged, never
 * dropped).
 */
export function linkText(el: DomElement, url: string): LinkText {
  const make = (claim: string, textSource: TextSourceT): LinkText => ({ claim, textKey: textKey(claim), textSource, flags: [] });
  const visible = textOf(el, "visible");
  if (visible) return make(visible, "visible");
  const sr = textOf(el, "sr");
  if (sr) return make(sr, "sr_only");
  const alt = imageNameOf(el);
  if (alt) return make(alt, "alt");
  const aria = collapse(attr(el, "aria-label") ?? "");
  if (aria) return make(aria, "aria_label");
  const title = collapse(attr(el, "title") ?? "");
  if (title) return make(title, "title");
  return { claim: pathClaim(url), textKey: "", textSource: "none", flags: ["no_text"] };
}

const STYLE_HIDDEN = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!\s*important\s*)?(?=;|$)/i;

/** Why a link is collapsed, from the nearest element (itself or an ancestor) that hides it; `visible` when none does. */
export function visibilityOf(el: DomElement): VisibilityT {
  for (let e: DomElement | null = el; e; e = isElement(e.parentNode) ? e.parentNode : null) {
    if (attr(e, "hidden") !== undefined) return "hidden_attr";
    if ((attr(e, "aria-hidden") ?? "").trim().toLowerCase() === "true") return "aria_hidden";
    if (attr(e, "inert") !== undefined) return "inert";
    const style = attr(e, "style");
    if (style && STYLE_HIDDEN.test(style.trim())) return "style_hidden";
  }
  return "visible";
}

const ZONE_TAG: Record<string, ZoneT> = { nav: "nav", header: "header", footer: "footer", main: "main", aside: "aside" };
const ZONE_ROLE: Record<string, ZoneT> = { navigation: "nav", banner: "header", contentinfo: "footer", main: "main", complementary: "aside" };

/** The nearest nav, header, footer, main or aside around the link, by tag or ARIA role; else body. Descriptive only. */
export function zoneOf(el: DomElement): ZoneT {
  for (const a of ancestors(el)) {
    if (a.namespaceURI !== HTML_NS) continue;
    const byTag = ZONE_TAG[a.tagName];
    if (byTag) return byTag;
    const byRole = ZONE_ROLE[(attr(a, "role") ?? "").trim().toLowerCase().split(/\s+/)[0]];
    if (byRole) return byRole;
  }
  return "body";
}

/** The nearest declared language (the `<html lang>` when nothing closer declares one). */
export function langOf(el: DomElement): string | null {
  const e = closest(el, (x) => Boolean((attr(x, "lang") ?? "").trim()));
  return e ? attr(e, "lang")!.trim() : null;
}

/** Every link occurrence in document order, nothing merged. `base` is the page's original URL. */
export function pageLinks(input: string | DomDocument, brand: string, base = `https://${brand}/`): PageLinkT[] {
  const doc = typeof input === "string" ? parseDocument(input, { locations: false }) : input;
  const out: PageLinkT[] = [];
  for (const el of elements(doc)) {
    const svg = el.namespaceURI === SVG_NS;
    const isA = el.tagName === "a" && (svg || el.namespaceURI === HTML_NS);
    const isArea = el.tagName === "area" && el.namespaceURI === HTML_NS;
    if (!isA && !isArea) continue;
    const href = svg ? hrefOf(el) : attr(el, "href");
    if (href === undefined) continue;
    const k = urlKey(href, base, brand);
    if (!k) continue;
    out.push({ url: k.url, key: k.key, host: k.host, self: k.self, ...linkText(el, k.url), visibility: visibilityOf(el), zone: zoneOf(el), lang: langOf(el), tag: isArea ? "area" : svg ? "svg:a" : "a", count: 1 });
  }
  return out;
}

export const pairKey = (key: string, text: string) => `${key}\u0000${text}`;

/**
 * One entry per (URL key, text key) pair: the first occurrence stands, except that a visible copy replaces a
 * collapsed one (a desktop menu and its hidden mobile twin are one visible link).
 */
export function mergeLinks(links: readonly PageLinkT[]): PageLinkT[] {
  const by = new Map<string, PageLinkT>();
  for (const l of links) {
    const k = pairKey(l.key, l.textKey);
    const had = by.get(k);
    if (!had) { by.set(k, { ...l }); continue; }
    const count = had.count + l.count;
    if (had.visibility !== "visible" && l.visibility === "visible") by.set(k, { ...l, count });
    else had.count = count;
  }
  return [...by.values()];
}

/** Per URL key: the representative pair (first visible, else first) and the key's visibility in the month (visible wins). */
export function byUrl(links: readonly PageLinkT[]): Map<string, PageLinkT> {
  const out = new Map<string, PageLinkT>();
  for (const l of links) {
    const had = out.get(l.key);
    if (!had || (had.visibility !== "visible" && l.visibility === "visible")) out.set(l.key, l);
  }
  return out;
}
