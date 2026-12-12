/**
 * `brandlore lore`: the brand's story, written from what Brand Lore already knows (owner, 2026-12-10: "keep the user engaged ...
 * the people, who is CEO ... the details about changes can go to the end"). One structured call per brand writes an overview, and
 * for each era a title, a one-line hook and a short story told around people and moments; for each change, why it happened, only
 * when a dated, sourced event supports it. Every sentence cites the facts it rests on (lore/facts.ts); lore/validate.ts checks
 * every name, date, number and quote against them. A draft with problems is sent back once with the problems listed; whatever
 * still fails is dropped, and the book keeps its template text where nothing is left. Cached in <out>/<host>/lore.json by its
 * inputs and model; the spend goes in the ledger as "lore".
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { MODEL_PRICES } from "../providers/brandlore/style.js";
import { emptyLedger, mergeLedger, recordSpend } from "../extract/ledger.js";
import { normaliseTarget } from "../util/slug.js";
import { loadEnv } from "../util/env.js";
import { log } from "../util/log.js";
import { buildFacts, type CopyInput, type Fact, type FactPack, type HistoryInput, type KitInput } from "./facts.js";
import { checkSentence, type Sentence } from "./validate.js";

export const LORE_MODEL = "claude-sonnet-5-5";
export const LORE_VERSION = 2;

const Sent = z.object({ text: z.string(), cites: z.array(z.string()) });
export const LoreDraft = z.object({
  logline: Sent.describe("a hook, not a summary, of 24 words or fewer: a tension or transformation that makes someone open the book"),
  overview: z.array(Sent).describe("the book's opening: 4 to 6 sentences, about 120 words"),
  eras: z.array(z.object({
    n: z.number().int(),
    title: z.string().describe("6 words or fewer; the era's name in this book"),
    hook: Sent.describe("one line that opens on a concrete, surprising detail and makes a reader turn to this chapter"),
    story: z.array(Sent).describe("4 to 8 sentences, 80 to 140 words: people, launches, moments, what the look meant"),
    steal: Sent.describe("what to steal: one transferable design lesson in the imperative, resting on this era's measured kit or change"),
    credit: Sent.nullable().describe("who made it: the design lead, studio, agency or foundry behind this era's look, only from a design-credit fact; else null"),
  })),
  boundaries: z.array(z.object({ n: z.number().int().describe("the era this change opens"), why: Sent.nullable().describe("null unless a dated, sourced event within about a year explains it") })),
});
export type LoreDraftT = z.infer<typeof LoreDraft>;

export interface LoreEra { n: number; title: string | null; hook: Sentence | null; story: Sentence[]; steal: Sentence | null; credit: Sentence | null }
export interface Lore {
  version: number; host: string; brand: string; model: string; at: string; inputsHash: string; usd: number; calls: number;
  logline: Sentence | null; overview: Sentence[]; eras: LoreEra[]; boundaries: { n: number; why: Sentence | null }[];
  dropped: { where: string; text: string; problems: string[] }[];
  facts: Fact[];
}

const SYSTEM = `You write the lore of a brand for Brand Lore, a library of books about how companies' homepages and identities
changed over the years. The readers are designers and design-curious people. Each book should be a pleasure to read and worth
keeping: a story they want to finish and a field guide they come back to.

Voice: a storyteller with a designer's eye. Open every era on a concrete, surprising detail (a number, a swap, a line of copy),
then tell it through people and moments: founders, the CEO, design leads, studios and foundries, product launches, a new
audience. Say what a look meant for the company before what it was, and name the type, colours and sizes when they carry the
story; designers want the specifics. Never judge whether a design is good or bad: show what changed and what it did. Funding,
valuations and hires only when they connect to a design moment. Plain, vivid sentences; no hype, no marketing voice, no lists,
never "This is the story of", never the domain's earlier owners, never how Brand Lore or Claude measured anything.

The logline is a hook, not a summary: a tension or a transformation in one line that makes someone open the book (e.g. "How a
three-word promise to developers grew into financial infrastructure for the internet, one typeface at a time.").
In a story, weave in at most two measured specifics (a size, a hex, a typeface); the era's kit page lists the rest, so the story
can stay a story.

What to steal: one transferable lesson per era, in the imperative, that a working designer could apply tomorrow, resting on that
era's measured kit or change (e.g. "Keep the colour, change everything else: equity lives in the hue." only if the facts show it).
Who made it: the person, studio, agency or foundry behind the era's look when it launched (dated no later than six months after
the era began), only from a fact marked [design credit]; otherwise null. Someone who arrived later did not make that look.`;
const SYSTEM_RULES = `

The facts are the only truth you have. Every sentence carries the ids of the facts it rests on (cites), and every name, date,
number, colour and quoted phrase in it must appear in those cited facts, exactly. Never invent a person, a date, a reason or a
quote. The pages come from an archive: what is absent from the facts, or an image that is missing on one page and there on the
next, is a gap in the record and never something the brand did, so do not write about it. A type size is the page's largest
heading, which may sit far below the first screen: never call it the headline's size. A deal that was agreed or announced is not
a deal done: say what the fact says. Say that something stayed the same or never changed only when the facts of every era it
covers show it. Never say a page had no headline, no buttons or no call to action, even when a voice line does: it was not read.
Never say words were added to or cut from a headline: a shorter reading may be part of the same line. "Why" is the hardest claim: give a boundary's why only when it cites a dated, sourced company event that can change a
look (a new design lead, a rename, an acquisition, design press about the identity, a new CEO or founder) from within the year
before the change to three months after. A funding round or a finance hire is never a why. Say "around the time" rather than
"because" unless a fact says because. Otherwise why is null.

Return: a logline (20 words or fewer); an overview (4-6 sentences, about 120 words) that makes someone want to read the book;
for every era listed, a title of six words or fewer, a hook, a story of 4-8 sentences (80-140 words), what to steal and who
made it (or null); for every change listed, its why or null.`;

interface Usage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }
type ParseRes = { usage: Usage; stop_reason?: string | null; parsed_output?: unknown };
export interface LoreClient { messages: { parse(body: unknown): Promise<unknown> } }

function promptOf(pack: FactPack): string {
  return [
    `Brand: ${pack.brand} (${pack.host})`,
    `Eras to write: ${pack.eras.map((e) => `${e.n} (${e.start} to ${e.end ?? "now"})`).join("; ")}`,
    `Changes to explain or leave null: ${pack.boundaries.map((b) => `opens era ${b.n} in ${b.month}`).join("; ") || "none"}`,
    "", "Facts:", ...pack.facts.map((f) => `[${f.id}]${f.credit ? " [design credit]" : ""} ${f.text}`),
  ].join("\n");
}

/** Company events that can explain a change of look: a design lead, a rename, an acquisition, design press, a new CEO or founder.
 * A funding round or a finance hire is context for the story, never the why (Stripe's first draft tied its 2020 redesign to a CFO). */
export function whyEvent(f: { kind: string; cls?: string; text: string }): boolean {
  if (f.kind !== "event") return false;
  if (["design_lead", "rename", "acquisition_of", "other"].includes(f.cls ?? "")) return true;
  return f.cls === "leadership" && /\b(CEO|chief executive|founder|co-founder|chief design|chief marketing|CMO|creative director)\b/i.test(f.text);
}
const monthIndex = (m: string) => +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1;

/** A why must cite a whyEvent dated from twelve months before the change to three months after it. */
export function whyProblem(why: Sentence, changeMonth: string, facts: Map<string, Fact>): string | null {
  const ev = why.cites.map((id) => facts.get(id)).filter((f): f is Fact => !!f && f.kind === "event");
  if (!ev.length) return "a why must cite a company event";
  const ok = ev.some((f) => whyEvent(f) && f.month && monthIndex(f.month) - monthIndex(changeMonth) >= -12 && monthIndex(f.month) - monthIndex(changeMonth) <= 3);
  return ok ? null : "no cited event is a design, naming, ownership or CEO change within a year before the change";
}

/** Every problem in a draft, by where it is. */
export function draftProblems(d: LoreDraftT, pack: FactPack): { where: string; text: string; problems: string[] }[] {
  const facts = new Map(pack.facts.map((f) => [f.id, f])), out: { where: string; text: string; problems: string[] }[] = [];
  const check = (where: string, s: Sentence | null | undefined) => { if (!s) return; const p = checkSentence(s, facts, pack.brand); if (p.length) out.push({ where, text: s.text, problems: p }); };
  check("logline", d.logline);
  d.overview.forEach((s, i) => check(`overview ${i + 1}`, s));
  for (const e of d.eras) {
    const own = pack.facts.filter((f) => f.era === e.n).map((f) => f.id);
    // titles are title case: a capitalised word there is a name only when the facts use it as one (Figma's "White", "Buttons", "Made"
    // were dropped as unknown names, 2026-12-10); dates, numbers, quotes and colours are checked as anywhere else
    { const t = { text: e.title, cites: own.length ? own : ["B"] }, named = (w: string) => pack.facts.some((f) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(f.text));
      const p = checkSentence(t, facts, pack.brand).filter((x) => { const m = /^name "([^"]+)"/.exec(x); return !m || named(m[1]); });
      if (p.length) out.push({ where: `era ${e.n} title`, text: e.title, problems: p }); }
    check(`era ${e.n} hook`, e.hook); e.story.forEach((s, i) => check(`era ${e.n} story ${i + 1}`, s));
    check(`era ${e.n} steal`, e.steal); check(`era ${e.n} credit`, e.credit);
    const extra = (where: string, s: Sentence | null, problem: string | null) => { if (!s || !problem) return; const at = out.find((x) => x.where === where); if (at) at.problems.push(problem); else out.push({ where, text: s.text, problems: [problem] }); };
    extra(`era ${e.n} steal`, e.steal, e.steal && !e.steal.cites.some((id) => [`K${e.n}`, `C${e.n}`, `E${e.n}`].includes(id)) ? `a lesson must rest on era ${e.n}'s own kit, change or era facts (K${e.n}, C${e.n}, E${e.n})` : null);
    // who made the look was there when it was made: a credit dated after the era's first six months is someone who came later
    const start = pack.eras.find((x) => x.n === e.n)?.start;
    const madeIt = (id: string) => { const f = facts.get(id); return !!f?.credit && (!f.month || !start || monthIndex(f.month) <= monthIndex(start) + 6); };
    extra(`era ${e.n} credit`, e.credit, e.credit && !e.credit.cites.some((id) => facts.get(id)?.credit) ? "a credit must cite a [design credit] fact"
      : e.credit && !e.credit.cites.some(madeIt) ? `the credited person or studio is dated after era ${e.n} began; credit who made the look when it launched` : null);
  }
  for (const b of d.boundaries) {
    check(`why ${b.n}`, b.why);
    const month = pack.boundaries.find((x) => x.n === b.n)?.month, p = b.why && month ? whyProblem(b.why, month, facts) : null;
    if (p && b.why) { const at = out.find((x) => x.where === `why ${b.n}`); if (at) at.problems.push(p); else out.push({ where: `why ${b.n}`, text: b.why.text, problems: [p] }); }
  }
  return out;
}

/** The draft with every failing sentence removed; a title that fails becomes null (the book keeps its own name for the era). */
export function keepChecked(d: LoreDraftT, pack: FactPack): Pick<Lore, "logline" | "overview" | "eras" | "boundaries" | "dropped"> {
  const problems = draftProblems(d, pack), bad = new Map(problems.map((p) => [p.where, p]));
  const keep = (where: string, s: Sentence | null) => (s && !bad.has(where) ? { text: s.text.trim(), cites: s.cites } : null);
  const eras = pack.eras.map(({ n }) => {
    const e = d.eras.find((x) => x.n === n);
    if (!e) return { n, title: null, hook: null, story: [], steal: null, credit: null };
    return { n, title: bad.has(`era ${n} title`) ? null : e.title.trim(), hook: keep(`era ${n} hook`, e.hook), story: e.story.map((s, i) => keep(`era ${n} story ${i + 1}`, s)).filter((s): s is Sentence => !!s),
      steal: keep(`era ${n} steal`, e.steal), credit: keep(`era ${n} credit`, e.credit) };
  });
  return {
    logline: keep("logline", d.logline),
    overview: d.overview.map((s, i) => keep(`overview ${i + 1}`, s)).filter((s): s is Sentence => !!s),
    eras,
    boundaries: pack.boundaries.map(({ n }) => ({ n, why: keep(`why ${n}`, d.boundaries.find((b) => b.n === n)?.why ?? null) })),
    dropped: problems,
  };
}

/** Each era's design kit: its plate month's extraction, else the extracted month inside the era nearest its start. */
async function readKits(root: string, h: { eras: { number: number; start: string; end: string | null; plateMonth?: string }[] }): Promise<Map<number, KitInput>> {
  const { readdir } = await import("node:fs/promises"), dir = join(root, "extract", "brandlore"), out = new Map<number, KitInput>();
  const have = (await readdir(dir).catch(() => [] as string[])).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 7)).sort();
  for (const e of h.eras) {
    const inEra = have.filter((m) => m >= e.start && (!e.end || m <= e.end)), m = e.plateMonth && have.includes(e.plateMonth) ? e.plateMonth : inEra[0];
    if (!m) continue;
    try { const rec = JSON.parse(await readFile(join(dir, `${m}.json`), "utf8")) as { status?: string; brand?: Omit<KitInput, "month"> }; if (rec.brand) out.set(e.number, { month: m, ...rec.brand }); } catch { /* unreadable: no kit for this era */ }
  }
  return out;
}

export async function writeLore(opts: { url: string; out?: string; force?: boolean; model?: string; client?: LoreClient }): Promise<{ lore: Lore; cached: boolean; file: string }> {
  const target = normaliseTarget(opts.url), root = join(opts.out ?? "data", target.slug), file = join(root, "lore.json"), model = opts.model ?? LORE_MODEL;
  const h = JSON.parse(await readFile(join(root, "brand-history.json"), "utf8")) as HistoryInput & { months?: { month: string }[] };
  const copy = JSON.parse(await readFile(join(root, "brand-history", "copy.json"), "utf8").catch(() => "null")) as CopyInput | null;
  const pack = buildFacts(h, copy, h.months?.at(-1)?.month, await readKits(root, h as HistoryInput & { eras: { number: number; start: string; end: string | null; plateMonth?: string }[] }));
  const inputsHash = createHash("sha256").update(JSON.stringify({ v: LORE_VERSION, model, facts: pack.facts, eras: pack.eras, b: pack.boundaries })).digest("hex").slice(0, 16);
  if (!opts.force) { try { const hit = JSON.parse(await readFile(file, "utf8")) as Lore; if (hit.inputsHash === inputsHash) return { lore: hit, cached: true, file }; } catch { /* not cached */ } }
  loadEnv();
  const client = opts.client ?? (new Anthropic() as unknown as LoreClient), price = MODEL_PRICES[model] ?? MODEL_PRICES[LORE_MODEL];
  const messages: { role: "user" | "assistant"; content: string }[] = [{ role: "user", content: promptOf(pack) }];
  let usd = 0, calls = 0, draft: LoreDraftT | null = null;
  for (let pass = 0; pass < 2; pass++) {
    const res = await client.messages.parse({ model, max_tokens: 16000, system: `${SYSTEM}\n\n${SYSTEM_RULES}`, messages, output_config: { effort: "medium", format: zodOutputFormat(LoreDraft) } }) as ParseRes;
    calls++; const u = res.usage;
    usd += (u.input_tokens * price.input + (u.cache_creation_input_tokens ?? 0) * price.input * 1.25 + (u.cache_read_input_tokens ?? 0) * price.input * 0.1 + u.output_tokens * price.output) / 1_000_000;
    if (!res.parsed_output) { log.warn(`lore: no structured answer (${res.stop_reason ?? "unknown"})`); continue; }
    draft = LoreDraft.parse(res.parsed_output);
    const problems = draftProblems(draft, pack);
    if (!problems.length || pass === 1) break;
    log.info(`lore: ${problems.length} sentence(s) say something the facts do not; asking once more`);
    messages.push({ role: "assistant", content: JSON.stringify(draft) },
      { role: "user", content: `These sentences make claims that are not in the facts they cite. Rewrite the whole answer: cite the facts that hold each claim, or remove the claim. Keep every story at 80 to 140 words: replace a removed claim with something the facts do say, rather than shortening the story.\n${problems.map((p) => `- ${p.where}: "${p.text}" — ${p.problems.join("; ")}`).join("\n")}` });
  }
  if (usd > 0) { const l = emptyLedger(); recordSpend(l, "lore", { usd: +usd.toFixed(4) }); await mkdir(root, { recursive: true }); await mergeLedger(join(root, "ledger.json"), l); }
  if (!draft) throw new Error("lore: the model returned no usable answer");
  const lore: Lore = { version: LORE_VERSION, host: target.host, brand: pack.brand, model, at: new Date().toISOString(), inputsHash, usd: +usd.toFixed(4), calls, ...keepChecked(draft, pack), facts: pack.facts };
  await mkdir(root, { recursive: true }); await writeFile(file, JSON.stringify(lore, null, 2));
  return { lore, cached: false, file };
}
