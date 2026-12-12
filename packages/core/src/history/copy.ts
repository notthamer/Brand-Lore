/**
 * The monthly copy series: headline, subhead and title for every rendered month, entities decoded, with a headline
 * key that ignores case, width, spacing and trailing punctuation, collapses a doubled heading and folds a headline
 * that only grew a suffix into the earlier one (pre-registered: the fold needs at least 3 shared words).
 */
import { decodeEntities } from "../util/entities.js";
import { countWords, fuzzyEqual } from "../detect/voice.js";
import type { CopyRowT } from "./schema.js";

/** Shared words a prefix needs before a longer headline folds into it. */
export const FOLD_MIN_WORDS = 3;

const TRAILING = /[\s.,!?;:…。！？、·•|–—-]+$/u;
const clean = (s: string) => decodeEntities(s ?? "").replace(/\s+/g, " ").trim();

/** A heading whose text is two copies of itself ("X X", or "XX" when two nodes were concatenated) reads as one copy. */
export function collapseDoubled(text: string): string {
  const t = text.trim();
  const words = t.split(/\s+/);
  const bare = (w: string[]) => w.join(" ").replace(TRAILING, "");
  if (words.length >= 2 && words.length % 2 === 0) {
    const half = words.length / 2;
    if (bare(words.slice(0, half)) === bare(words.slice(half))) return words.slice(half).join(" ");
  }
  if (t.length >= 2 && t.length % 2 === 0 && t.slice(0, t.length / 2) === t.slice(t.length / 2)) return t.slice(0, t.length / 2);
  return t;
}

/**
 * NFKC, lowercase, whitespace collapsed, trailing punctuation stripped, and a doubled heading ("X X", or "XX" when
 * two copies of one node were concatenated) collapsed to "X".
 */
export function headlineKey(text: string): string {
  const k = clean(text).normalize("NFKC").toLowerCase().replace(/\s+/g, " ").replace(TRAILING, "").trim();
  return collapseDoubled(k).replace(TRAILING, "").trim();
}

/** Clause punctuation, or a run of sentence punctuation followed by a space or the end ("…revenue. Accept…"); CJK sentence ends need no space. */
const WORD_BOUNDARY = /^(?:[\s,:;–—-]|[.!?…]+(?:\s|$)|[。！？])/u;

/** True when the shorter key is a word-boundary prefix of the longer one and has at least FOLD_MIN_WORDS words. A sentence end is a word boundary. */
export function foldsInto(later: string, earlier: string): boolean {
  if (!later || !earlier || later === earlier) return later === earlier && Boolean(later);
  const [short, long] = later.length < earlier.length ? [later, earlier] : [earlier, later];
  if (!long.startsWith(short)) return false;
  const rest = long.slice(short.length);
  if (rest && !WORD_BOUNDARY.test(rest)) return false;
  return countWords(short) >= FOLD_MIN_WORDS;
}

/**
 * Fold a month-ordered list of keys: a key folds into the previous non-empty month's key (or the key that one folded
 * into) when they share a prefix of at least FOLD_MIN_WORDS words. Returns the folded key per input, same order.
 */
export function foldSeries(keys: string[]): string[] {
  const out: string[] = [];
  let prevRaw = "", prevCanon = "";
  for (const k of keys) {
    if (!k) { out.push(""); continue; }
    const canon = prevRaw && (foldsInto(k, prevRaw) || foldsInto(k, prevCanon)) ? prevCanon : k;
    out.push(canon);
    prevRaw = k; prevCanon = canon;
  }
  return out;
}

const TITLE_SEPARATORS = /\s+[|–—:·-]\s+|\s*[|–—·]\s*|:\s+/u;

/** The title without the segments that only name the brand or the host ("Product | Acme" → "product"). */
export function titleKey(title: string, refs: { brand?: string | null; host?: string }): string {
  const parts = clean(title).split(TITLE_SEPARATORS).map((p) => p.trim()).filter(Boolean);
  const named = [refs.brand, refs.host].filter((r): r is string => Boolean(r && r.trim()));
  const kept = parts.filter((p) => !named.some((r) => fuzzyEqual(p, r)));
  return headlineKey(kept.join(" "));
}

export interface RawCopy { month: string; headline: string; subhead: string; title: string }

/** Rows for copy.json, month order, entities decoded and keys folded. */
export function copySeries(raw: RawCopy[], refs: { brand?: string | null; host?: string }): CopyRowT[] {
  const sorted = [...raw].sort((a, b) => a.month.localeCompare(b.month));
  const folded = foldSeries(sorted.map((r) => headlineKey(r.headline)));
  return sorted.map((r, i) => ({
    month: r.month,
    headline: clean(r.headline),
    subhead: clean(r.subhead),
    title: clean(r.title),
    titleKey: titleKey(r.title, refs),
    headlineKey: folded[i],
    copyProvenance: "rendered_unchecked" as const,
  }));
}
