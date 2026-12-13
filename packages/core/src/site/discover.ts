/**
 * More of the site, step 1: which pages beyond the homepage are worth reading. Pure: homepage links and archive rows in,
 * ranked suggestions out. A candidate is a page on the brand's own host that its homepage linked to; the archive says
 * whether it kept the page and for how long. Nothing here decides an era: these pages are read and shown, never scored.
 *
 * A page is named by its path with the locale prefix, an index file and the trailing slash dropped, and with no query
 * (/en/pricing/, /pricing/index.html and /pricing?ref=nav are one page). Sign-in, legal and non-page addresses are
 * counted and left out. Kinds are labels for the person choosing, read from the path and then from the link's words.
 */
import { createHash } from "node:crypto";
import type { Capture } from "../ingest/types.js";
import { keyHost, stripLocale } from "../events/links.js";

export type PageKind = "pricing" | "product" | "about" | "work" | "customers" | "blog" | "docs" | "careers" | "contact" | "other";
export type LeftReason = "sign_in" | "legal" | "not_a_page";

/** The order kinds break a tie in, most telling first. */
export const KIND_ORDER: readonly PageKind[] = ["pricing", "product", "about", "work", "customers", "blog", "docs", "careers", "contact", "other"];

const INDEX_FILE = /\/(?:index|default)\.(?:html?|php|aspx?|jsp|cfm)$/;
/** Extensions a page can have; any other extension on the last segment is a file. */
const PAGE_EXT = /\.(?:html?|php|aspx?|jsp|cfm)$/;
const HAS_EXT = /\.[a-z0-9]{1,5}$/;

/** The page's name: lowercased path, locale prefix, index file and trailing slashes dropped. "" is the homepage. */
export function pagePath(pathname: string): string {
  let p = (pathname.split(/[?#]/)[0] || "/").toLowerCase();
  if (!p.startsWith("/")) p = `/${p}`;
  p = stripLocale(p.replace(/\/{2,}/g, "/"));
  p = p.replace(INDEX_FILE, "").replace(/\/+$/, "");
  return p;
}

const safeSegment = (seg: string): string => {
  let s = seg;
  try { s = decodeURIComponent(seg); } catch { /* keep as written */ }
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const dash = ch === "-";
    const plain = /[a-z0-9]/.test(ch) || (dash && i > 0 && i < s.length - 1 && s[i - 1] !== "-");
    out += plain ? ch : [...Buffer.from(ch, "utf8")].map((b) => `_${b.toString(16).padStart(2, "0")}`).join("");
  }
  return out;
};

/**
 * A folder-safe key for a page path, one key per path: segments joined by a double dash, every character outside
 * a-z, 0-9 and a single inner dash written as its bytes in hex (/pricing is pricing, /products/cards is
 * products--cards, /v1.2 is v1_2e2). A very long path keeps its start and a hash of the whole.
 */
export function pageKey(path: string): string {
  const key = path.split("/").filter(Boolean).map(safeSegment).join("--");
  if (key.length <= 96) return key;
  return `${key.slice(0, 80)}_${createHash("sha1").update(path).digest("hex").slice(0, 10)}`;
}

const SIGN_IN = /^(?:log-?in|log-?out|sign-?in|sign-?up|sign-?out|register|registration|account|accounts|my-account|auth|oauth|sso|sessions?|dashboard|admin|wp-admin|wp-login\.php|cart|basket|checkout|password|forgot-password|reset-password|unsubscribe|search)$/;
const LEGAL = /^(?:legal|terms|terms-of-service|terms-of-use|terms-and-conditions|tos|privacy|privacy-policy|cookies|cookie-policy|cookie-settings|gdpr|ccpa|dpa|imprint|impressum|disclaimer|sitemap|licen[cs]es?|acceptable-use|eula)$/;
const PLUMBING = /^(?:feed|rss|atom|wp-json|wp-content|wp-includes|cdn-cgi|_next|_nuxt)$/;

/** Why a path is not offered, or null when it is a page a person could want. Read from the path alone. */
export function leftOut(path: string): LeftReason | null {
  const segs = path.split("/").filter(Boolean);
  if (!segs.length) return null;
  const last = segs[segs.length - 1];
  if (PLUMBING.test(segs[0]) || (HAS_EXT.test(last) && !PAGE_EXT.test(last))) return "not_a_page";
  if (SIGN_IN.test(segs[0]) || SIGN_IN.test(last)) return "sign_in";
  if (segs.some((s) => LEGAL.test(s.replace(PAGE_EXT, "")))) return "legal";
  return null;
}

const PATH_KIND: [PageKind, RegExp][] = [
  ["pricing", /^(?:pricing|plans|prices?|plans-and-pricing|pricing-plans)$/],
  ["product", /^(?:products?|features?|solutions?|platform|tour|how-it-works|integrations?|use-cases?|services?|shop|store|apps?|tools|downloads?|enterprise|templates|marketplace|collections?|catalog)$/],
  ["about", /^(?:about|about-us|about-me|company|team|our-team|our-story|story|mission|values|manifesto|who-we-are|bio|me|self|info|cv|resume|colophon)$/],
  ["work", /^(?:works?|projects?|portfolio|writings?|essays|notes|design|photos?|photography|talks|speaking|books|reading|now|uses|labs?|experiments|gallery|art|music|films?|videos?|archive|thoughts|research|publications|papers|case-study|selected-work|play|playground|illustrations?|drawings|sketches|code|open-source|side-projects|podcast|newsletter)$/],
  ["customers", /^(?:customers?|case-studies|success-stories|stories|showcase|testimonials|clients|reviews|wall-of-love)$/],
  ["blog", /^(?:blog|news|newsroom|press|journal|changelog|updates|articles|posts|magazine|whats-new|releases|release-notes)$/],
  ["docs", /^(?:docs|documentation|developers?|api|api-reference|help|help-center|support|guides?|learn|faqs?|resources|academy|tutorials|community|reference|handbook|kb|knowledge-base)$/],
  ["careers", /^(?:careers?|jobs|join|join-us|hiring|work-with-us|open-roles|positions)$/],
  ["contact", /^(?:contact|contact-us|get-in-touch|hello|hire-me|book|booking|demo|request-demo|request-a-demo|book-a-demo|contact-sales|talk-to-sales)$/],
];
const TEXT_KIND: [PageKind, RegExp][] = [
  ["pricing", /^(?:pricing|plans|prices|plans (?:and|&) pricing)$/],
  ["product", /^(?:products?|features|solutions|platform)$/],
  ["about", /^(?:about|about us|about me|company|team|our story)$/],
  ["work", /^(?:work|projects|portfolio|writing|essays|notes)$/],
  ["customers", /^(?:customers|case studies|showcase)$/],
  ["blog", /^(?:blog|news|press|journal|changelog)$/],
  ["docs", /^(?:docs|documentation|developers|help|support|faq)$/],
  ["careers", /^(?:careers|jobs|join us)$/],
  ["contact", /^(?:contact|contact us|get in touch)$/],
];

/** The kind of page: its first path segment decides, then the words of the links that led to it; else "other". */
export function pageKind(path: string, texts: readonly string[] = []): PageKind {
  const first = (path.split("/").filter(Boolean)[0] ?? "").replace(PAGE_EXT, "");
  for (const [kind, re] of PATH_KIND) if (re.test(first)) return kind;
  for (const t of texts) {
    const s = t.trim().toLowerCase();
    for (const [kind, re] of TEXT_KIND) if (re.test(s)) return kind;
  }
  return "other";
}

/** A link on one homepage: the page it was read from (by month) and where it goes. */
export interface LinkSeen { month: string; url: string; host: string; self: boolean; text: string; visible: boolean }

export interface Candidate {
  key: string;
  /** The page's name (pagePath). */
  path: string;
  /** The address to read: the form linked in the most homepages (a locale or index form may be the only one kept). */
  readPath: string;
  variants: { path: string; months: number }[];
  label: string;
  kind: PageKind;
  /** Homepages that linked to it, of `homepages` read. */
  linkedMonths: number;
  firstLinked: string;
  lastLinked: string;
}

export interface Elsewhere { host: string; label: string; months: number }

export interface FromLinks {
  homepages: number;
  candidates: Candidate[];
  left: Record<LeftReason, number>;
  /** The brand's own links to its other hosts (docs., blog.): listed, not read in this version. */
  elsewhere: Elsewhere[];
}

const LABEL_MAX = 40;

const mostCommon = (counts: Map<string, number>): string | null => {
  let best: string | null = null, n = 0;
  for (const [k, v] of counts) if (v > n || (v === n && best !== null && k.length < best.length)) { best = k; n = v; }
  return best;
};

/** Words that open a call to action ("Read the announcement", "Try Pro"): what a link asks for, not what the page is called. */
const ACTION = /^(read|learn|see|view|get|try|start|explore|discover|check|watch|join|go|visit|find|browse|meet|book|request|contact|talk|download|open|shop|buy)\b/i;
/** A page's name from a link's words, or null when the words are not a name: arrows and marks at either end are dropped,
 *  two or more words that open with an action are refused (the path names the page instead), the first letter is made capital. */
export function nameFromText(text: string): string | null {
  const s = text.replace(/^[\s\p{S}\p{Pd}>«»‹›]+|[\s\p{S}\p{Pd}>«»‹›]+$/gu, "").replace(/\s+/g, " ");
  if (!s || !/\p{L}/u.test(s)) return null;
  if (/\s/.test(s) && ACTION.test(s)) return null;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A label from the path when no link gave usable words: the last segment, dashes as spaces, first letter capital. */
export function labelFromPath(path: string): string {
  let last = path.split("/").filter(Boolean).pop() ?? "";
  try { last = decodeURIComponent(last); } catch { /* as written */ }
  const s = last.replace(PAGE_EXT, "").replace(/[-_]+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : path;
}

/** Candidates from the homepages' links: one per page path on the brand's own host, with how many homepages linked to it. */
export function candidatesFromLinks(links: readonly LinkSeen[], host: string, homepages: number): FromLinks {
  const own = keyHost(host);
  interface Acc { months: Set<string>; variants: Map<string, Set<string>>; texts: Map<string, number>; names: Map<string, number> }
  const by = new Map<string, Acc>();
  const leftSeen: Record<LeftReason, Set<string>> = { sign_in: new Set(), legal: new Set(), not_a_page: new Set() };
  const other = new Map<string, { months: Set<string>; texts: Map<string, number> }>();
  for (const l of links) {
    if (!l.self || !l.host) continue;
    let u: URL;
    try { u = new URL(l.url); } catch { continue; }
    const text = l.visible && l.text && l.text.length <= LABEL_MAX ? l.text : "";
    if (keyHost(l.host) !== own) {
      const h = keyHost(l.host);
      const o = other.get(h) ?? { months: new Set<string>(), texts: new Map<string, number>() };
      o.months.add(l.month);
      if (text) o.texts.set(text, (o.texts.get(text) ?? 0) + 1);
      other.set(h, o);
      continue;
    }
    const path = pagePath(u.pathname);
    if (!path) continue;
    const why = leftOut(path);
    if (why) { leftSeen[why].add(path); continue; }
    const a = by.get(path) ?? { months: new Set<string>(), variants: new Map<string, Set<string>>(), texts: new Map<string, number>(), names: new Map<string, number>() };
    a.months.add(l.month);
    const raw = u.pathname.replace(/\/{2,}/g, "/");
    a.variants.set(raw, (a.variants.get(raw) ?? new Set<string>()).add(l.month));
    if (text) a.texts.set(text, (a.texts.get(text) ?? 0) + 1);
    const name = text ? nameFromText(text) : null;
    if (name) a.names.set(name, (a.names.get(name) ?? 0) + 1);
    by.set(path, a);
  }
  const candidates: Candidate[] = [...by].map(([path, a]) => {
    const variants = [...a.variants].map(([p, ms]) => ({ path: p, months: ms.size })).sort((x, y) => y.months - x.months || x.path.length - y.path.length || x.path.localeCompare(y.path));
    const months = [...a.months].sort();
    const texts = [...a.texts.keys()];
    return {
      key: pageKey(path), path, readPath: variants[0].path, variants, label: mostCommon(a.names) ?? labelFromPath(path), kind: pageKind(path, texts),
      linkedMonths: months.length, firstLinked: months[0], lastLinked: months[months.length - 1],
    };
  });
  const elsewhere = [...other].map(([h, o]) => ({ host: h, label: mostCommon(o.texts) ?? h, months: o.months.size })).sort((a, b) => b.months - a.months || a.host.localeCompare(b.host));
  return { homepages, candidates: candidates.sort(byLinks(homepages)), left: { sign_in: leftSeen.sign_in.size, legal: leftSeen.legal.size, not_a_page: leftSeen.not_a_page.size }, elsewhere };
}

const depth = (path: string) => path.split("/").filter(Boolean).length;
const kindRank = (k: PageKind) => KIND_ORDER.indexOf(k);

/**
 * How steadily the homepage linked to a page, in three bands: on two thirds of the homepages read or more (0, a fixture
 * of the site), on a third or more (1), on fewer (2). Banded so that inside a band the kind of page decides: ordered by
 * the raw count alone, a careers or changelog link in every footer came before the pricing page (seen on two brands'
 * real output, 2026-12-14).
 */
export function linkBand(linkedMonths: number, homepages: number): 0 | 1 | 2 {
  if (homepages <= 0 || linkedMonths <= 0) return 2;
  const share = linkedMonths / homepages;
  return share >= 2 / 3 ? 0 : share >= 1 / 3 ? 1 : 2;
}

/** Before the archive is asked: the steadier band first, then the kind, then more homepages linking, then the shallower and shorter path. */
export const byLinks = (homepages: number) => (a: Candidate, b: Candidate): number =>
  linkBand(a.linkedMonths, homepages) - linkBand(b.linkedMonths, homepages) || kindRank(a.kind) - kindRank(b.kind) || b.linkedMonths - a.linkedMonths
  || depth(a.path) - depth(b.path) || a.path.length - b.path.length || a.path.localeCompare(b.path);

/** Candidates from the archive's own list of the host's addresses, for a homepage whose links could not be read. */
export function candidatesFromArchive(rows: readonly Capture[], host: string): { candidates: Candidate[]; left: Record<LeftReason, number> } {
  const own = keyHost(host);
  const by = new Map<string, { variants: Map<string, number>; first: string }>();
  const leftSeen: Record<LeftReason, Set<string>> = { sign_in: new Set(), legal: new Set(), not_a_page: new Set() };
  for (const r of rows) {
    let u: URL;
    try { u = new URL(r.original); } catch { continue; }
    if (keyHost(u.hostname) !== own || u.search) continue;
    const path = pagePath(u.pathname);
    if (!path) continue;
    const why = leftOut(path);
    if (why) { leftSeen[why].add(path); continue; }
    const a = by.get(path) ?? { variants: new Map<string, number>(), first: r.timestamp };
    const raw = u.pathname.replace(/\/{2,}/g, "/");
    a.variants.set(raw, (a.variants.get(raw) ?? 0) + 1);
    if (r.timestamp < a.first) a.first = r.timestamp;
    by.set(path, a);
  }
  const candidates: Candidate[] = [...by].map(([path, a]) => {
    const variants = [...a.variants].map(([p, n]) => ({ path: p, months: n })).sort((x, y) => y.months - x.months || x.path.length - y.path.length || x.path.localeCompare(y.path));
    return { key: pageKey(path), path, readPath: variants[0].path, variants, label: labelFromPath(path), kind: pageKind(path), linkedMonths: 0, firstLinked: "", lastLinked: "" };
  });
  return { candidates: candidates.sort(byLinks(0)), left: { sign_in: leftSeen.sign_in.size, legal: leftSeen.legal.size, not_a_page: leftSeen.not_a_page.size } };
}

const isPage = (c: Capture) => c.status === undefined || c.status === 200;
const monthOf = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}`;

export interface Seen {
  /** Months in which the archive kept the page itself (status 200). */
  months: number;
  firstSeen: string | null;
  lastSeen: string | null;
  /** Months after the last page in which the address only redirected: it moved or was taken down. */
  redirectsAfter: number;
  /** Page months whose content is the homepage's of the same month: a redirect home or a catch-all page. */
  sameAsHome: number;
}

/** What the archive holds for one address, from its month-by-month rows; `home` is the homepage's digest per month. */
export function seenFromHistory(rows: readonly Capture[], home: ReadonlyMap<string, string> = new Map()): Seen {
  const pages = rows.filter(isPage).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const months = new Set(pages.map((c) => monthOf(c.timestamp)));
  const last = pages.length ? pages[pages.length - 1].timestamp : "";
  const same = new Set(pages.filter((c) => c.digest && home.get(monthOf(c.timestamp)) === c.digest).map((c) => monthOf(c.timestamp)));
  return {
    months: months.size,
    firstSeen: pages.length ? monthOf(pages[0].timestamp) : null,
    lastSeen: pages.length ? monthOf(last) : null,
    redirectsAfter: new Set(rows.filter((c) => !isPage(c) && c.timestamp > last).map((c) => monthOf(c.timestamp))).size,
    sameAsHome: same.size,
  };
}

/** The homepage's digest per month, from its month-by-month rows. */
export function homeDigests(rows: readonly Capture[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of rows) if (isPage(c) && c.digest) out.set(monthOf(c.timestamp), c.digest);
  return out;
}

export interface SitePage extends Candidate { months: number; firstSeen: string; lastSeen: string; redirectsAfter: number }

/** A page whose kept months are mostly the homepage's own content is the homepage under another address. */
export const isHomeCopy = (s: Seen) => s.months > 0 && s.sameAsHome * 2 >= s.months;

/** The offer, best first: the steadier band (linkBand), then the kind, then more months kept, then more homepages linking, then the shorter path. */
export function rankPages(pages: readonly SitePage[], homepages: number): SitePage[] {
  return [...pages].sort((a, b) => linkBand(a.linkedMonths, homepages) - linkBand(b.linkedMonths, homepages) || kindRank(a.kind) - kindRank(b.kind) || b.months - a.months
    || b.linkedMonths - a.linkedMonths || depth(a.path) - depth(b.path) || a.path.localeCompare(b.path));
}

/**
 * Up to `n` homepages to sample for links when none is cached yet: the newest, the middle and the oldest page month
 * inside the last `windowMonths` of the archive's history (older rows are often an earlier owner).
 */
export function sampleCaptures(history: readonly Capture[], n = 3, windowMonths = 180): Capture[] {
  const pages = history.filter(isPage).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  if (!pages.length) return [];
  const idx = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  const newest = idx(monthOf(pages[pages.length - 1].timestamp));
  const inWindow = pages.filter((c) => newest - idx(monthOf(c.timestamp)) < windowMonths);
  const picks = new Set<number>();
  for (let i = 0; i < n; i++) picks.add(Math.round(((inWindow.length - 1) * (n - 1 - i)) / Math.max(1, n - 1)));
  return [...picks].sort((a, b) => b - a).map((i) => inWindow[i]);
}

/** At most `n` items, evenly spread, the first and last kept. */
export function spread<T>(items: readonly T[], n: number): T[] {
  if (items.length <= n) return [...items];
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(items[Math.round((i * (items.length - 1)) / (n - 1))]);
  return out;
}
