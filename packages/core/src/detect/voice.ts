import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { SeenLine } from "../providers/brandlore/words.js";
import { loadEnv } from "../util/env.js";

export const VOICE_MODEL = "claude-haiku-5-5";

const strip = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/gi, "");
const text = (f: string) => f.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").replace(/ +([.,])(?=\s|$)/g, "$1").trim();

const INLINE_TAG = /<\/?(?:span|b|i|em|strong|font|mark)\b[^>]*>/gi;
/**
 * A headline's words. Tags normally part words; a headline with single letters in tags of their own (a letter in another
 * face, letters animated one by one) is one run of text, and its inline tags part nothing.
 */
const lineText = (f: string) => text((f.match(/<(span|b|i|em|strong|font|mark)\b[^>]*>\p{L}<\/\1>/giu) ?? []).length >= 2 ? f.replace(INLINE_TAG, "") : f);

/** Words no finished line ends on: what followed them (a rotating word, a row of logos) was not read. */
const CUT_OFF = /\b(?:a|an|the|for|at|by|to|of|with|and|or|in|on|from|how|your|our)$/i;
/** A page's note to visitors without scripts. Nobody else sees it, nor what it says next. */
const SCRIPT_NOTE = /\b(?:turn|switch|enable|requires?)\b.{0,20}\bjavascript\b|\bjavascript\b.{0,20}\b(?:on|enabled|disabled|required)\b/i;
/** A line for screen readers or a widget's own label: a calendar's keys, a carousel's counter, a date. */
const NOT_A_LINE = /^(?:slide \d+ (?:of|\/) \d+|press the .* key\b.*|[a-z]+ \d{1,2}, \d{4}|\d{1,2} [a-z]+ \d{4})$/i;
/** A headline written twice in one heading (one copy per screen size, or one for screen readers) is said once. */
const once = (t: string) => { const half = (t.length - 1) / 2; return half >= 8 && t[half] === " " && t.slice(0, half) === t.slice(half + 1) ? t.slice(0, half) : t; };

const WORDS = new Intl.Segmenter(undefined, { granularity: "word" });
/** Word count in any script: ICU segments unspaced scripts, so a Japanese headline counts its words too (#106). */
export function countWords(t: string): number {
  let n = 0;
  for (const s of WORDS.segment(t)) if (s.isWordLike) n++;
  return n;
}

const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const HOST_LIKE = /^[\w.-]+\.[a-z]{2,}$/i;
/** A host folds to its first label: www.acme-shop.co.uk → acmeshop. */
const hostCore = (h: string) => h.toLowerCase().replace(/^(www|m|en|www\d)\./, "").split(".")[0];

/**
 * Is this heading really just the brand or the host (#106)? Case, width and punctuation fold; a short suffix such as
 * "Inc." or "®" is allowed either way, and a heading of up to three words that starts with the brand ("Acme homepage",
 * "Acme logo") is the brand's name, not a headline. A tagline is neither.
 */
export function fuzzyEqual(textA: string, ref: string): boolean {
  const a = fold(textA);
  const b = fold(HOST_LIKE.test(ref.trim()) ? hostCore(ref.trim()) : ref);
  if (!a || !b) return false;
  if (a === b || (a.startsWith(b) && a.length <= b.length + 4) || (b.startsWith(a) && b.length <= a.length + 4)) return true;
  return a.startsWith(b) && countWords(textA) <= 3;
}

/** Class names that hide an element visually while screen readers still read it. */
export const SR_ONLY_CLASSES = ["sr-only", "visually-hidden", "visuallyhidden", "screen-reader-text", "screen-reader-only", "a11y-hidden"] as const;
const HIDDEN_CLASS = new RegExp(`class="[^"]*\\b(${SR_ONLY_CLASSES.join("|")})\\b[^"]*"`, "i");
/**
 * A heading that is part of the site's menus or logo, by its own class: SiteNavList__title, mobile-menu-header,
 * SiteHeader__logo, and a class value that starts with the word (logo, menu-title, nav__heading, Logo_root). Kebab,
 * snake, camel and Pascal case; "navy" and "canvas" are not the word.
 */
export const CHROME_CLASS = /class="(?:[^"]*[^a-z"])?(?:nav|menu|logo)(?![a-z])[^"]*"|class="(?:[^"]*[^A-Za-z"])?(?:Nav|Menu|Logo)(?![a-z])[^"]*"|class="[^"]*[a-z](?:Nav|Menu|Logo)(?=[A-Z_\-\s"])[^"]*"/;
/** Are the title's words all there, in order, among the first words of what follows (other small text may sit between them)? */
function drawnIn(title: string, after: string): boolean {
  const words = (s: string) => s.split(/\s+/).map(fold).filter(Boolean), want = words(title); let i = 0;
  for (const w of words(after).slice(0, want.length * 3 + 10)) if (w === want[i]) i++;
  return i === want.length;
}
/** Menus and footers never hold the hero headline. Headers do (many heroes are a <header>), so they stay. */
const CHROME = /<nav\b[\s\S]*?<\/nav>|<footer\b[\s\S]*?<\/footer>/gi;

/** A block inside the headline that its own style moves off the line (a cursor's name tag, a sticker) is an ornament over the words. */
const ORNAMENT = /<div\b[^>]*style="[^"]*translate(?:3d|X|Y)?\((?![^)]*\bcalc)(?=[^)]*[1-9])[^"]*"[^>]*>[^<]*(?:<div\b[^>]*>[^<]*<\/div>[^<]*)*<\/div>/gi;
/** A heading's words without its ornaments; all of them when fewer than three would be left (a title caught mid-animation). */
const headingText = (inner: string): string => { const bare = lineText(inner.replace(ORNAMENT, " ")); return once(countWords(bare) >= 3 ? bare : lineText(inner)); };

interface Heading { attrs: string; text: string; start: number; end: number }
const headings = (src: string, tags: string): Heading[] =>
  [...src.matchAll(new RegExp(`<(${tags})\\b([^>]*)>([\\s\\S]*?)<\\/\\1>`, "gi"))].map((m) => ({ attrs: m[2], text: headingText(m[3]).slice(0, 200), start: m.index!, end: m.index! + m[0].length }));

/** Text set at least this large inline can be the headline of a page that has no heading tag. */
export const DECLARED_HEADLINE_MIN_PX = 32;
/** Some page builders write the headline as a plain paragraph with its size inline: the first of the largest such texts. */
function declaredHeadline(src: string, usable: (c: Heading) => boolean): Heading | undefined {
  const px = (c: Heading) => Number(/font-size:\s*(\d+(?:\.\d+)?)px/i.exec(c.attrs)?.[1] ?? 0);
  // a paragraph, or a plain block holding nothing but words
  const blocks = [...src.matchAll(/<div\b([^>]*font-size:[^>]*)>([^<]{3,200})<\/div>/gi)].map((m) => ({ attrs: m[1], text: text(m[2]), start: m.index!, end: m.index! + m[0].length }));
  return [...headings(src, "p"), ...blocks].sort((a, b) => a.start - b.start).filter((c) => px(c) >= DECLARED_HEADLINE_MIN_PX && countWords(c.text) >= 3 && usable(c))
    .reduce<Heading | undefined>((best, c) => (!best || px(c) > px(best) ? c : best), undefined);
}

/**
 * The copy a brand leads with: headline, the line under it, and what the buttons say.
 * The headline is the first h1 outside <nav>/<footer> that is visible, non-empty, not a menu or logo heading by its
 * class, and not the brand or host itself (site logos and menu titles are h1s on many pages); failing that, the first
 * h1 or h2 with three or more words; with no h1, a large paragraph above every heading comes first (declaredHeadline). Empty otherwise, which the series-level headline check reads (#106).
 */
export function heroCopy(html: string, opts: { brand?: string; host?: string } = {}): { headline: string; subhead: string; ctas: string[] } {
  const h = strip(html);
  const refs = [opts.brand, opts.host].filter((r): r is string => Boolean(r && r.trim()));
  // hidden by its own class or by the block it opens. A hidden headline whose words are drawn right beside it (split into styled
  // pieces, with the plain copy kept for screen readers) is still the one a visitor reads.
  const hidden = (c: Heading) => (HIDDEN_CLASS.test(c.attrs) || HIDDEN_CLASS.test(/<[a-z][^>]*>\s*$/i.exec(h.slice(Math.max(0, c.start - 600), c.start))?.[0] ?? ""))
    && !(countWords(c.text) >= 3 && drawnIn(c.text, text(h.slice(c.end, c.end + 20_000))));
  const usable = (c: Heading) => Boolean(c.text) && !hidden(c) && !CHROME_CLASS.test(c.attrs) && !refs.some((r) => fuzzyEqual(c.text, r));
  // Chrome blocks are blanked to spaces of the same length so the match positions still index into `h`.
  const body = h.replace(CHROME, (m) => " ".repeat(m.length));
  // failing an h1, the first heading of three words, with at most one short label above it; further down it is a section title too
  const firstTitle = headings(body, "h1|h2").filter(usable).slice(0, 2).find((c) => countWords(c.text) >= 3);
  // with no h1, a large paragraph above every heading is the headline, and the h2s below it are section titles
  const declared = /<h1\b/i.test(body) ? undefined : declaredHeadline(body, usable), firstHeading = body.search(/<h[1-6]\b/i);
  const pick = headings(body, "h1").find(usable) ?? (declared && (firstHeading < 0 || declared.start < firstHeading) ? declared : undefined)
    ?? firstTitle;
  const headline = pick?.text ?? "";
  let subhead = "";
  if (pick) {
    const after = h.slice(pick.end, pick.end + 6000);
    // the first line a visitor reads there; when it is a label or cut off, there is none, and a paragraph further down does not stand in
    for (const p of after.replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ").matchAll(/<(p|h2)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
      const t = once(lineText(p[3])).slice(0, 300);
      if (SCRIPT_NOTE.test(t)) break;
      if (!t || HIDDEN_CLASS.test(p[2]) || NOT_A_LINE.test(t) || fuzzyEqual(t, pick.text)) continue;
      if (countWords(t) >= (/[.!?]$/.test(t) ? 3 : 4) && !CUT_OFF.test(t)) subhead = t;
      break;
    }
  }
  const ctas: string[] = [];
  for (const m of h.matchAll(/<(a|button)\b[^>]*(?:class="[^"]*(?:btn|button|cta)[^"]*"|type="submit")[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const t = once(lineText(m[2])); if (t && t.length <= 40 && !ctas.includes(t)) ctas.push(t);
    if (ctas.length >= 6) break;
  }
  return { headline, subhead, ctas };
}

/** Smallest type that can be a headline when it is not the page's main heading: a section title, and plain text. */
const HEADING_MIN_PX = 24, PLAIN_MIN_PX = 28, SHORT_MIN_PX = 40;
/**
 * The headline and the line under it from what the first screen draws (providers/brandlore/words.ts), likeliest first.
 * The brand's own name or address is not a headline; a main heading may be short, another line needs three words, or
 * two in display type. Nothing that qualifies means the page shows no headline in text: empty, never a guess.
 */
export function seenCopy(lines: SeenLine[], opts: { brand?: string; host?: string } = {}): { headline: string; subhead: string } {
  const refs = [opts.brand, opts.host].filter((r): r is string => Boolean(r && r.trim()));
  const usable = lines.filter((l) => {
    const n = countWords(l.text);
    if (HOST_LIKE.test(l.text) || SCRIPT_NOTE.test(l.text) || NOT_A_LINE.test(l.text) || refs.some((r) => fuzzyEqual(l.text, r))) return false;
    return l.tag === "h1" || (l.size >= (/^h\d$/.test(l.tag) ? HEADING_MIN_PX : PLAIN_MIN_PX) && (n >= 3 || (n >= 2 && l.size >= SHORT_MIN_PX)));
  });
  let pick = usable[0]; if (!pick) return { headline: "", subhead: "" };
  // the same heading caught whole further down the list: its first line alone is only part of it
  pick = usable.find((l) => l !== pick && l.text.startsWith(pick!.text) && l.text.length > pick!.text.length && Math.abs(l.size - pick!.size) <= pick!.size * 0.1) ?? pick;
  const under = once(pick.under), headline = once(pick.text);
  const ok = countWords(under) >= (/[.!?]$/.test(under) ? 3 : 4) && !CUT_OFF.test(under) && !NOT_A_LINE.test(under) && !SCRIPT_NOTE.test(under) && !fuzzyEqual(under, headline);
  return { headline, subhead: ok ? under : "" };
}

/** Escape values (#105): the model may say it cannot tell rather than force a SaaS label onto a school or a newspaper. */
export const VoiceSchema = z.object({
  tone: z.array(z.string()).min(2).max(5),
  person: z.enum(["we", "you", "neutral", "mixed", "unknown"]),
  sentence_length: z.enum(["short", "medium", "long", "unknown"]),
  jargon: z.enum(["low", "medium", "high", "unknown"]),
  cta_verb: z.string(),
  category_phrase: z.string(),
  audience: z.enum(["developers", "enterprise", "smb", "consumers", "mixed", "other"]),
  one_line: z.string(),
});
export type Voice = z.infer<typeof VoiceSchema>;
export const VOICE_ESCAPES = new Set(["other", "unknown"]);

export const VOICE_SYSTEM = `You read a homepage's lead copy, in any language, and describe the brand voice and positioning in a fixed form. Answer in English whatever language the copy is in.
tone: 2 to 5 lowercase adjectives a brand strategist would use. category_phrase: the words the brand uses to say what it is (quoted from the copy where possible, translated to English). cta_verb: the main button's verb in English. audience: who the copy addresses; "mixed" when two fit, "other" only when none of developers, enterprise, smb, consumers or mixed fits (a public body, a school, a charity, a newspaper). person: "unknown" when the copy is too short to tell. one_line: how this brand talks, in one sentence under 20 words. Be terse; no prose outside the JSON.`;

export async function readVoice(copy: ReturnType<typeof heroCopy>, opts: { model?: string; client?: Anthropic } = {}): Promise<{ voice: Voice; usd: number }> {
  loadEnv();
  const client = opts.client ?? new Anthropic();
  const model = opts.model ?? VOICE_MODEL;
  const res = await client.messages.parse({
    model, max_tokens: 800, system: VOICE_SYSTEM,
    messages: [{ role: "user", content: `Headline: ${copy.headline || "(none)"}\nSubhead: ${copy.subhead || "(none)"}\nButtons: ${copy.ctas.join(" | ") || "(none)"}` }],
    output_config: { format: zodOutputFormat(VoiceSchema) },
  });
  if (!res.parsed_output) throw new Error(`voice: no structured answer (${res.stop_reason})`);
  const usd = (res.usage.input_tokens * 0.1 + res.usage.output_tokens * 0.5) / 1_000_000;
  return { voice: res.parsed_output, usd: +usd.toFixed(5) };
}
