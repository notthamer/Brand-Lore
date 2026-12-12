/**
 * The verify gate (pre-registered 2026-11-04): every candidate from a search pass is checked in code before it can
 * become an event. Its URL must have appeared in that pass; we fetch the page ourselves; its folded quote must be on
 * the page; its date is read from the quote or the page, else it stays the model's and caps the event at C.
 */
import { decodeEntities } from "../util/entities.js";
import type { CandidateT, RejectedT, SourceT } from "./schema.js";
import { DESIGN_PRESS, ESTABLISHED_PRESS, FILINGS } from "./passes.js";

export const MIN_QUOTE_WORDS = 6;
/** Page dates within this many days after the stated event date confirm it (announcements trail events a little). */
export const PAGE_DATE_DAYS = 31;

/** Fold for comparison: NFKC, entities, typographic quotes and dashes, whitespace, case. */
export function fold(s: string): string {
  return decodeEntities(s).normalize("NFKC").replace(/[‘’‚‛′]/g, "'").replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-").replace(/ /g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

/** The readable text of an HTML page: scripts, styles and tags out, entities decoded. */
export function textOf(html: string): string {
  return decodeEntities(html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " "));
}

export const words = (s: string) => fold(s).split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

export function confirmQuote(quote: string, pageText: string): boolean {
  const q = fold(quote).replace(/^["']|["']$/g, "").trim();
  return q.length > 0 && fold(pageText).includes(q);
}

/** URL identity for "seen in this pass": scheme, www, trailing slash, hash and tracking parameters ignored. */
export function urlKey(u: string): string {
  try {
    const x = new URL(u.trim());
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|ref$|fbclid$|gclid$)/i.test(k)) x.searchParams.delete(k);
    const q = x.searchParams.toString();
    return `${x.hostname.toLowerCase().replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}${q ? `?${q}` : ""}`;
  } catch { return u.trim().toLowerCase(); }
}

const iso = (y: number, m = 1, d = 1) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const validYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** The page's own publication date, in the pre-registered order: article:published_time, JSON-LD datePublished, <time datetime>, a dated URL path. */
export function pageDate(html: string, url: string): { date: string; source: "page" | "url" } | null {
  const meta = html.match(/<meta[^>]+(?:property|name|itemprop)=["']article:published_time["'][^>]*>/i)?.[0];
  const mc = meta?.match(/content=["']([^"']+)["']/i)?.[1];
  if (mc && validYmd(mc.slice(0, 10))) return { date: mc.slice(0, 10), source: "page" };
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const hit = m[1].match(/"datePublished"\s*:\s*"([^"]+)"/);
    if (hit && validYmd(hit[1].slice(0, 10))) return { date: hit[1].slice(0, 10), source: "page" };
  }
  const t = html.match(/<time[^>]+datetime=["']([^"']+)["']/i)?.[1];
  if (t && validYmd(t.slice(0, 10))) return { date: t.slice(0, 10), source: "page" };
  try {
    const p = new URL(url).pathname;
    const d = p.match(/\/((?:19|20)\d{2})[/-](0[1-9]|1[0-2])(?:[/-](0[1-9]|[12]\d|3[01]))?(?:\/|$|-)/);
    if (d) return { date: iso(+d[1], +d[2], d[3] ? +d[3] : 1), source: "url" };
  } catch { /* not a URL */ }
  return null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The candidate's stated date as a span: a year is the whole year, a month the whole month. */
export function spanOf(date: string, precision: "day" | "month" | "year"): { from: string; to: string } | null {
  const m = date.match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/); if (!m) return null;
  const y = +m[1], mo = m[2] ? +m[2] : 0, d = m[3] ? +m[3] : 0;
  if (precision === "year" || !mo) return { from: iso(y), to: iso(y, 12, 31) };
  if (mo < 1 || mo > 12) return null;
  if (precision === "month" || !d) { const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return { from: iso(y, mo), to: iso(y, mo, last) }; }
  const s = iso(y, mo, d); return validYmd(s) ? { from: s, to: s } : null;
}

/** Does the quote itself state the candidate's date (the year, and the month name for month or day precision)? */
export function quoteStatesDate(quote: string, date: string, precision: "day" | "month" | "year"): boolean {
  const q = fold(quote), y = date.slice(0, 4); if (!new RegExp(`\\b${y}\\b`).test(q)) return false;
  if (precision === "year") return true;
  const mo = +date.slice(5, 7); const name = MONTHS[mo - 1]; return !!name && (q.includes(name) || q.includes(name.slice(0, 3) + " ") || q.includes(name.slice(0, 3) + "."));
}

const onList = (host: string, list: readonly string[]) => list.some((d) => host === d || host.endsWith(`.${d}`));
/** primary: the brand's own registrable domain or a public filing; press: the established and design press lists; else secondary. */
export function tierOf(url: string, brandHost: string): SourceT["tier"] {
  let host = ""; try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return "secondary"; }
  const brand = brandHost.toLowerCase().replace(/^www\./, "");
  if (host === brand || host.endsWith(`.${brand}`) || onList(host, FILINGS)) return "primary";
  return onList(host, ESTABLISHED_PRESS) || onList(host, DESIGN_PRESS) ? "press" : "secondary";
}

export interface FetchedPage { html: string; status: number; via: "live" | "archive"; file: string }
export type PageFetcher = (url: string) => Promise<FetchedPage | null>;

export interface Verified { candidate: CandidateT; source: SourceT; date: { from: string; to: string; precision: "day" | "month" | "year"; source: "quote" | "page" | "url" | "model" }; gradeCap: "B" | "C" }

/** Run one candidate through the gate. Returns the verified source and date, or the rule it broke. */
export async function verifyCandidate(c: CandidateT, ctx: { pass: string; seen: Set<string>; fetch: PageFetcher; brandHost?: string }): Promise<Verified | RejectedT> {
  const reject = (rule: RejectedT["rule"], detail: string): RejectedT => ({ pass: ctx.pass, rule, detail, candidate: c });
  if (!ctx.seen.has(urlKey(c.url))) return reject("url_not_seen", "the URL did not appear in this pass's search results or fetched pages");
  if (words(c.quote) < MIN_QUOTE_WORDS) return reject("quote_too_short", `${words(c.quote)} words; at least ${MIN_QUOTE_WORDS} needed`);
  const stated = spanOf(c.date, c.datePrecision); if (!stated) return reject("bad_date", `"${c.date}" is not YYYY, YYYY-MM or YYYY-MM-DD`);
  const page = await ctx.fetch(c.url);
  if (!page || page.status >= 400 || !page.html) return reject("fetch_failed", page ? `HTTP ${page.status}` : "no page from the site or the archive");
  if (!confirmQuote(c.quote, textOf(page.html))) return reject("quote_absent", "the quote is not on the fetched page");
  const pd = pageDate(page.html, c.url);
  let date: Verified["date"];
  if (quoteStatesDate(c.quote, c.date, c.datePrecision)) date = { ...stated, precision: c.datePrecision, source: "quote" };
  else if (pd && Date.parse(pd.date) >= Date.parse(stated.from) && Date.parse(pd.date) <= Date.parse(stated.to) + PAGE_DATE_DAYS * 86_400_000) date = { from: pd.date, to: pd.date, precision: "day", source: pd.source };
  else date = { ...stated, precision: c.datePrecision, source: "model" };
  const source: SourceT = { name: "search", pass: ctx.pass, url: c.url, publisher: c.publisher, publishedAt: pd?.date ?? null, quote: c.quote, check: "raw_confirmed", via: page.via, page: page.file, tier: tierOf(c.url, ctx.brandHost ?? "") };
  return { candidate: c, source, date, gradeCap: date.source === "model" ? "C" : "B" };
}

/** Collect every URL a pass's responses show: search results, fetched pages, and URLs inside tool output. */
export function seenUrls(blocks: unknown[]): Set<string> {
  const out = new Set<string>();
  const walk = (x: unknown, key = "") => {
    if (typeof x === "string") { if (key === "url") out.add(urlKey(x)); else if (key !== "encrypted_content") for (const m of x.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)) out.add(urlKey(m[0].replace(/[.,;]+$/, ""))); return; }
    if (Array.isArray(x)) { for (const v of x) walk(v, key); return; }
    if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) walk(v, k);
  };
  for (const b of blocks) { const t = (b as { type?: string }).type; if (t === "text" || t === "thinking" || t === "redacted_thinking") continue; walk(b); }
  return out;
}
