/**
 * The content layer of the brand-start comparison (pre-registered, DECISIONS 2026-11-01): page features (title,
 * vocabulary, parked markers) and the similarity of a page to today's site. Pure.
 *
 * Similarity is max(title ratio, vocabulary Jaccard). The title ratio is Ratcliff/Obershelp as Python's
 * difflib.SequenceMatcher computes it (longest matching block, recursively either side, ratio = 2M / T) over code
 * points, without the junk heuristics (difflib's autojunk only acts on sequences of 200 or more, which titles rarely
 * reach). One deliberate difference: two empty titles score 0, not difflib's 1.0, so two pages without a title are not
 * called the same brand by their titles.
 */
import { rawTextOf } from "../ingest/precheck.js";
import { decodeEntities } from "../util/entities.js";

/** The user's stopword list (only the words of three letters or more can ever be tokens). */
export const STOPWORDS = new Set(
  "a an and are as at be by for from has have in is it its of on or that the this to was were will with you your we our us not but can all more".split(" "),
);

/** The user's parked-page markers, matched as substrings of the lower-cased text or title. */
export const PARKED_MARKERS = [
  "domain is for sale", "this domain may be for sale", "buy this domain", "domain for sale", "sedo", "godaddy", "dan.com",
  "hugedomains", "parked free", "parkingcrew", "bodis", "afternic", "domain parking", "this domain has expired",
  "under construction", "coming soon",
] as const;

/** A page with a marker is parked only when its vocabulary is smaller than this. */
export const PARKED_MAX_VOCAB = 400;
/** A page shows the current brand at this similarity or above (and not parked). */
export const MATCH_THRESHOLD = 0.35;
/** The hybrid asks the model about a segment whose similarity falls in [low, high), or that looks parked. */
export const AMBIGUOUS_BAND = { low: 0.15, high: 0.5 } as const;

/** Adaptation (pre-registered): Unicode letter runs of three or more, not [a-z]{3,}, so non-Latin pages have words. */
const TOKEN = /\p{L}{3,}/gu;
const TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i;

export interface PageFeatures {
  /** From <title>: entities decoded, whitespace collapsed, lower-cased. */
  title: string;
  /** Distinct tokens minus stopwords, sorted. */
  vocab: string[];
  parked: boolean;
  /** The first parked marker found, when any (recorded even when the page is too long to count as parked). */
  marker?: string;
}

export function pageTitle(html: string): string {
  const m = TITLE.exec(html);
  return m ? decodeEntities(m[1]).replace(/\s+/g, " ").trim().toLowerCase() : "";
}

/** The page's own text (no scripts, styles, comments or tags), entities decoded, lower-cased. */
export function pageText(html: string): string {
  return decodeEntities(rawTextOf(html)).toLowerCase();
}

export function vocabulary(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(TOKEN)) if (!STOPWORDS.has(m[0])) out.add(m[0]);
  return [...out].sort();
}

export function parkedMarker(text: string, title: string): string | undefined {
  return PARKED_MARKERS.find((m) => text.includes(m) || title.includes(m));
}

export function pageFeatures(html: string): PageFeatures {
  const title = pageTitle(html);
  const text = pageText(html);
  const vocab = vocabulary(text);
  const marker = parkedMarker(text, title);
  return { title, vocab, parked: marker !== undefined && vocab.length < PARKED_MAX_VOCAB, ...(marker ? { marker } : {}) };
}

/** Longest common block of a[alo:ahi] and b[blo:bhi]; ties go to the earliest in a, then in b (difflib's order). */
function longestMatch(a: string[], alo: number, ahi: number, blo: number, bhi: number, b2j: Map<string, number[]>): [number, number, number] {
  let besti = alo, bestj = blo, bestsize = 0;
  let j2len = new Map<number, number>();
  for (let i = alo; i < ahi; i++) {
    const next = new Map<number, number>();
    for (const j of b2j.get(a[i]) ?? []) {
      if (j < blo) continue;
      if (j >= bhi) break;
      const k = (j2len.get(j - 1) ?? 0) + 1;
      next.set(j, k);
      if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
    }
    j2len = next;
  }
  return [besti, bestj, bestsize];
}

/** Characters in matching blocks (Ratcliff/Obershelp). */
export function matchingCharacters(x: string, y: string): number {
  const a = Array.from(x), b = Array.from(y);
  const b2j = new Map<string, number[]>();
  b.forEach((ch, j) => { const l = b2j.get(ch); if (l) l.push(j); else b2j.set(ch, [j]); });
  let total = 0;
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop()!;
    const [i, j, k] = longestMatch(a, alo, ahi, blo, bhi, b2j);
    if (k === 0) continue;
    total += k;
    if (alo < i && blo < j) queue.push([alo, i, blo, j]);
    if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
  }
  return total;
}

/** difflib.SequenceMatcher(None, a, b).ratio(), except that two empty strings score 0. */
export function sequenceRatio(a: string, b: string): number {
  const t = Array.from(a).length + Array.from(b).length;
  if (t === 0) return 0;
  return (2 * matchingCharacters(a, b)) / t;
}

export function jaccard(a: readonly string[], b: readonly string[]): number {
  const A = new Set(a), B = new Set(b);
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  const union = A.size + B.size - inter;
  return union === 0 ? 0 : inter / union;
}

export interface Similarity { score: number; title: number; vocab: number }

export function similarity(a: Pick<PageFeatures, "title" | "vocab">, b: Pick<PageFeatures, "title" | "vocab">): Similarity {
  const title = sequenceRatio(a.title, b.title);
  const vocab = jaccard(a.vocab, b.vocab);
  return { score: Math.max(title, vocab), title, vocab };
}

/** The content method's rule: similar enough to today's site and not parked. */
export function showsBrand(page: PageFeatures, reference: PageFeatures): boolean {
  return !page.parked && similarity(page, reference).score >= MATCH_THRESHOLD;
}

/** The hybrid's trigger for a model call on a segment. */
export function isAmbiguous(page: PageFeatures, score: number): boolean {
  return page.parked || (score >= AMBIGUOUS_BAND.low && score < AMBIGUOUS_BAND.high);
}
