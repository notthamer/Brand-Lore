/**
 * The small-model judge for the brand-start comparison: claude-haiku-5-5 with structured output, an injectable
 * client, every answer cached by a hash of its input under <brandstart>/judge/, and its cost recorded so a cached
 * answer still reports what it cost when it was asked. Used by stat-llm (which segment the brand starts in) and by
 * the hybrid (is this page the current brand). Prompts carry no brand or host.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { MODEL_PRICES } from "../providers/brandlore/style.js";
import { OWNER_CHANGE_EVIDENCE } from "../ingest/identity.js";
import { loadEnv } from "../util/env.js";
import { VERDICTS, type HybridJudge, type PageRead, type Verdict } from "./search.js";

export const JUDGE_MODEL = "claude-haiku-5-5";
/** Bumped when a prompt or schema changes, so old cached answers are not reused for a different question. */
export const JUDGE_VERSION = 1;
/** Room for adaptive thinking plus the short structured answer; billing follows the tokens used, not the cap. */
export const JUDGE_MAX_TOKENS = 16_000;

interface Usage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }
/** The one SDK call the judge makes; a test passes a fake. */
export interface ParseClient {
  messages: { parse(args: Record<string, unknown>): Promise<{ parsed_output?: unknown; usage: Usage; stop_reason?: string | null }> };
}
export type ClientFactory = () => ParseClient;

export const defaultClient: ClientFactory = () => { loadEnv(); return new Anthropic() as unknown as ParseClient; };

export function usdOf(model: string, u: Usage): number {
  const price = MODEL_PRICES[model] ?? MODEL_PRICES[JUDGE_MODEL];
  return (u.input_tokens * price.input + (u.cache_creation_input_tokens ?? 0) * price.input * 1.25 + (u.cache_read_input_tokens ?? 0) * price.input * 0.1 + u.output_tokens * price.output) / 1_000_000;
}

export interface JudgeCall<T> { output: T; usd: number; cached: boolean; key: string; ms: number; model: string }

interface CachedAnswer<T> { key: string; kind: string; model: string; version: number; input: unknown; output: T; usage: Usage; usd: number; ms: number; at: string }

export const judgeKey = (kind: string, model: string, system: string, input: unknown) =>
  createHash("sha1").update(JSON.stringify({ kind, model, version: JUDGE_VERSION, system, input })).digest("hex");

/** One structured call, cached by its input. The second identical call reads the file and makes no request. */
export async function cachedParse<T>(opts: { dir: string; kind: string; system: string; input: unknown; schema: z.ZodType<T>; client: ClientFactory; model?: string; maxTokens?: number }): Promise<JudgeCall<T>> {
  const model = opts.model ?? JUDGE_MODEL;
  const key = judgeKey(opts.kind, model, opts.system, opts.input);
  const path = join(opts.dir, `${opts.kind}-${key.slice(0, 16)}.json`);
  try {
    const hit = JSON.parse(await readFile(path, "utf8")) as CachedAnswer<T>;
    if (hit.key === key) return { output: hit.output, usd: hit.usd, cached: true, key, ms: hit.ms, model };
  } catch { /* not cached */ }
  const client = opts.client();
  const t0 = Date.now();
  const ask = () => client.messages.parse({
    // Haiku 5.5 thinks by default and its thinking counts against max_tokens: a low cap cuts the JSON answer off.
    model, max_tokens: opts.maxTokens ?? JUDGE_MAX_TOKENS, system: opts.system,
    messages: [{ role: "user", content: `Evidence:\n${JSON.stringify(opts.input, null, 1)}` }],
    output_config: { format: zodOutputFormat(opts.schema) },
  });
  let res = await ask().catch(() => null);
  let usage: Usage = res?.usage ?? { input_tokens: 0, output_tokens: 0 };
  if (!res?.parsed_output) { res = await ask(); usage = { input_tokens: usage.input_tokens + res.usage.input_tokens, output_tokens: usage.output_tokens + res.usage.output_tokens }; }
  if (!res.parsed_output) throw new Error(`judge: no structured answer (${res.stop_reason})`);
  const output = opts.schema.parse(res.parsed_output);
  const usd = +usdOf(model, usage).toFixed(6);
  const ms = Date.now() - t0;
  await mkdir(opts.dir, { recursive: true });
  await writeFile(path, JSON.stringify({ key, kind: opts.kind, model, version: JUDGE_VERSION, input: opts.input, output, usage, usd, ms, at: new Date().toISOString() } satisfies CachedAnswer<T>, null, 2));
  return { output, usd, cached: false, key, ms, model };
}

/** What the model sees of one archived page. */
export function pageDigest(r: PageRead): Record<string, unknown> {
  const at = r.landed?.timestamp ?? r.ts;
  return {
    captured: `${at.slice(0, 4)}-${at.slice(4, 6)}-${at.slice(6, 8)}`,
    ...(r.status !== 200 ? { redirectRow: r.status } : {}),
    ...(r.crossSite ? { landedOn: r.landed?.host } : {}),
    title: r.rawTitle ?? r.features?.title ?? "",
    description: r.description ?? "",
    text: (r.textSample ?? "").slice(0, 400),
    words: r.features?.vocab.length ?? 0,
    ...(r.features?.marker ? { parkingMarker: r.features.marker } : {}),
    ...(r.junk ? { notTheSite: r.junk } : {}),
  };
}

const VerdictSchema = z.object({ verdict: z.enum(VERDICTS), reason: z.string() });

export const PAGE_SYSTEM = `You compare archived homepages of one web domain and say whether a page shows the brand that holds the domain today (the reference page).
Evidence beats memory: titles, descriptions and page text are facts; what you remember about companies is a weak hint at most.
Verdicts for the page asked about:
- same_brand: the current brand. A redesign, a new tagline, a shorter, longer or translated title, a sign-in or product page of the same brand all count.
- same_company_old_name: the same company under an earlier name; the pages show a rename (for example the old name and the new one sharing the business, or the page naming its successor).
- previous_owner: a different business, person or brand held the domain. This needs a different brand name or business on the page.
- parked: a parking, for-sale, placeholder, under-construction, expired or empty page.
- unclear: the evidence does not say.
A redirect row is judged by the page it landed on (landedOn names another domain). A domain that redirects to the current brand's own site shows that brand.
Be terse: reason under 20 words.`;

/** The hybrid's judge: one call per ambiguous segment or switch pair; the caller enforces the budget. */
export function makeHybridJudge(opts: { host: string; dir: string; client: ClientFactory; model?: string }): HybridJudge & { usd: number; ms: number; asked: number; cached: number } {
  const state = { usd: 0, ms: 0, asked: 0, cached: 0 };
  const call = async (kind: string, input: unknown): Promise<Verdict> => {
    const r = await cachedParse({ dir: opts.dir, kind, system: PAGE_SYSTEM, input, schema: VerdictSchema, client: opts.client, model: opts.model });
    state.usd += r.usd; state.ms += r.ms;
    if (r.cached) state.cached++; else state.asked++;
    return r.output;
  };
  return {
    get usd() { return state.usd; }, get ms() { return state.ms; }, get asked() { return state.asked; }, get cached() { return state.cached; },
    segment: (rep, reference, score) => call("segment", { question: "Is the page the current brand?", domain: opts.host, reference: pageDigest(reference), page: pageDigest(rep), similarity: +score.toFixed(2) }),
    pair: (before, after, reference) => call("pair", {
      question: "The page before is the last capture that did not look like today's site; the page after is the first that did. Is the page before the current brand?",
      domain: opts.host, reference: pageDigest(reference), before: pageDigest(before), after: pageDigest(after),
    }),
  };
}

export const SegmentPickSchema = z.object({
  brand_name: z.string(),
  start_segment: z.number().int(),
  previous_owner: z.boolean(),
  owner_change_evidence: z.enum(OWNER_CHANGE_EVIDENCE),
  confidence: z.enum(["high", "medium", "low"]),
  reason: z.string(),
});
export type SegmentPick = z.infer<typeof SegmentPickSchema>;

/** The identity prompt's reasoning rules, over Poisson segments instead of 12-month gaps. */
export const SEGMENT_SYSTEM = `You identify the company behind a web domain from Wayback Machine evidence and say in which segment of its capture history the current brand begins.
The history is split into numbered segments (0 is the oldest) at silences too long for the domain's own capture rate. For each cut you get the page just before it and just after it, and you get the latest page (the current brand).
Evidence beats memory: the capture history, the cuts and the pages on each side of a cut are facts; your memory of a company is not.
A cut is only an owner change when the pages on each side say so: owner_change_evidence is "different_brand_name" when the pages before the cut name a different brand or business than the current one, "parked_or_junk" when the earlier pages are parking, for-sale, placeholder or challenge pages, and "none" otherwise. A silence alone, a redesign, a new tagline, a translated or garbled title, or a site that simply went dark is "none", and then the brand starts in segment 0.
The same company under an earlier name counts as the current brand: its pages are not a previous owner. Junk pages (challenge pages, parking stubs) do not count as the brand.
start_segment is the segment whose pages first show the current brand (or its earlier name). previous_owner is true when another owner or a parked page held the domain before it. If the evidence is thin, choose segment 0 and confidence "low".
Be terse: reason is one sentence under 25 words.`;

export async function pickSegment(opts: { host: string; dir: string; client: ClientFactory; evidence: unknown; model?: string }): Promise<JudgeCall<SegmentPick>> {
  return cachedParse({ dir: opts.dir, kind: "segments", system: SEGMENT_SYSTEM, input: { domain: opts.host, ...(opts.evidence as object) }, schema: SegmentPickSchema, client: opts.client, model: opts.model });
}

/**
 * The identity step's code gate, on segments: a start later than segment 0 needs named evidence of an owner change;
 * an index outside the segments falls back to 0.
 */
export function gatePick(pick: Pick<SegmentPick, "start_segment" | "previous_owner" | "owner_change_evidence">, segments: number): { segment: number; previousOwner: boolean; gated: boolean; valid: boolean } {
  if (!Number.isInteger(pick.start_segment) || pick.start_segment < 0 || pick.start_segment >= segments) return { segment: 0, previousOwner: false, gated: false, valid: false };
  if (pick.start_segment > 0 && pick.owner_change_evidence === "none") return { segment: 0, previousOwner: false, gated: true, valid: true };
  return { segment: pick.start_segment, previousOwner: pick.start_segment > 0 ? true : pick.previous_owner, gated: false, valid: true };
}
