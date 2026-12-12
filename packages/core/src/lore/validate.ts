/**
 * The lore's fact check. Every sentence the writer returns cites fact ids from the pack (lore/facts.ts); every checkable claim in
 * the sentence must appear in the text of the facts it cites. A claim is: a year, a month and year, any other number, a quoted
 * phrase, a hex colour, and a name (a capitalised word that does not open the sentence). Prose around them is free: that is where
 * the story lives. Anything else is an invented fact, and the sentence fails.
 */
import type { Fact } from "./facts.js";

export interface Sentence { text: string; cites: string[] }

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
/** Capitalised words that are grammar or the book's own vocabulary, not names. */
const COMMON = new Set(("I A An The This That These Those Its It It's In On At By For From To With And But Or As Of Into After Before When While Then " +
  "Era Eras Brand Lore Claude Its Their They There Here Now Today Over Under Between Across Through During Since Until Each Every " +
  "First Second Third Fourth Fifth Sixth One Two Three Four Five Six Seven Eight Nine Ten " + MONTHS.replace(/\|/g, " ")).split(" "));

const norm = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ");

/** The claims in one sentence that must be found in its cited facts. */
export function claimsOf(text: string): { kind: "year" | "month" | "number" | "quote" | "hex" | "name"; value: string }[] {
  const out: { kind: "year" | "month" | "number" | "quote" | "hex" | "name"; value: string }[] = [];
  const t = text.replace(/[“”]/g, '"');
  for (const m of t.matchAll(new RegExp(`\\b(${MONTHS}) (\\d{4})\\b`, "g"))) out.push({ kind: "month", value: `${m[1]} ${m[2]}` });
  for (const m of t.matchAll(/"([^"]{2,})"/g)) out.push({ kind: "quote", value: m[1].trim() });
  for (const m of t.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)) out.push({ kind: "hex", value: m[0] });
  const noQuotes = t.replace(/"[^"]*"/g, " ");
  for (const m of noQuotes.matchAll(/\b(1[89]\d{2}|20\d{2})\b/g)) out.push({ kind: "year", value: m[1] });
  for (const m of noQuotes.replace(/#[0-9a-fA-F]{3,6}\b/g, " ").matchAll(/(?<![\w.])\$?\d[\d,.]*(?:\s?(?:%|billion|million|thousand))?/g)) {
    const v = m[0].replace(/[.,]$/, ""); if (/^(1[89]\d{2}|20\d{2})$/.test(v)) continue; out.push({ kind: "number", value: v });
  }
  // names: a capitalised word anywhere but the start of a sentence or clause, outside quotes
  const words = noQuotes.split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/^[^\w$#]+|[^\w]+$/g, "").replace(/['’]s$/, ""), prev = i ? words[i - 1] : "";
    if (!w || !/^[A-Z]/.test(w) || COMMON.has(w) || i === 0 || /[.!?:;—]$/.test(prev)) continue;
    out.push({ kind: "name", value: w });
  }
  return out;
}

/** Problems with one sentence, empty when it holds: no citation, an unknown fact id, or a claim not in the facts it cites. */
export function checkSentence(s: Sentence, facts: Map<string, Fact>, brand: string): string[] {
  if (!s.text.trim()) return [];
  if (!s.cites.length) return [`"${s.text.slice(0, 60)}…" cites no fact`];
  const bad = s.cites.filter((id) => !facts.has(id));
  if (bad.length) return [`cites unknown fact${bad.length > 1 ? "s" : ""} ${bad.join(", ")}`];
  const src = norm(`${brand} ${s.cites.map((id) => facts.get(id)!.text).join(" ")}`);
  const problems: string[] = [];
  for (const c of claimsOf(s.text)) {
    const v = norm(c.value), num = c.kind === "number" ? v.replace(/[$,]/g, "") : v;
    const found = c.kind === "number" ? src.replace(/[$,]/g, "").includes(num) : src.includes(v);
    if (!found) problems.push(`${c.kind} "${c.value}" is not in ${s.cites.join(", ")}`);
  }
  return problems;
}
