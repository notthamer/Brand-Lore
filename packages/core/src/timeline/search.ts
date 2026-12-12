/**
 * One search pass: a conversation with claude-sonnet-5-5 (the owner's choice after the first run on Opus cost twice its cap) using the web search and web fetch server tools, a
 * structured answer of candidates, the queries recorded verbatim, the URLs it saw collected for the verify gate,
 * cached by its input under timeline/search/. A paused server turn is resumed by re-sending the conversation.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { usdOf, type ClientFactory } from "../brandstart/judge.js";
import { PassAnswer, type PassAnswerT } from "./schema.js";
import { PROMPT_VERSION, SYSTEM, userPrompt, type Pass } from "./passes.js";
import { seenUrls } from "./verify.js";

export const SEARCH_MODEL = "claude-sonnet-5-5";
export const SEARCH_USD = 0.01; // $10 per 1,000 searches
export const FETCH_MAX_USES = 3;
export const FETCH_MAX_TOKENS = 3500;
export const MAX_TOKENS = 16_000;
export const MAX_CONTINUATIONS = 4;

export interface PassRun { answer: PassAnswerT; queries: string[]; seen: string[]; searches: number; fetches: number; usd: number; inputTokens: number; outputTokens: number; ms: number; cached: boolean; file: string; model: string }

interface Usage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null; server_tool_use?: { web_search_requests?: number; web_fetch_requests?: number } | null }

export const passKey = (p: Pass, input: string, model: string, searches: number) =>
  createHash("sha1").update(JSON.stringify({ v: PROMPT_VERSION, pass: p.id, classes: p.classes, model, tools: toolsFor(p, searches), system: SYSTEM, input })).digest("hex");

/** The basic tool versions: the dynamic-filtering ones (_20260209) ran 10 to 18 code executions per pass against a 2-search cap and re-read the conversation each time (2026-11-04). */
export function toolsFor(p: Pass, searches: number): Record<string, unknown>[] {
  return [
    { type: "web_search_20250305", name: "web_search", max_uses: searches, ...(p.allowedDomains ? { allowed_domains: p.allowedDomains } : {}) },
    { type: "web_fetch_20250910", name: "web_fetch", max_uses: FETCH_MAX_USES, max_content_tokens: FETCH_MAX_TOKENS, ...(p.allowedDomains ? { allowed_domains: p.allowedDomains } : {}) },
  ];
}

/** The queries a response shows: every web_search call's query, wherever it was made from. */
export function queriesOf(blocks: unknown[]): string[] {
  const out: string[] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    if (o.type === "server_tool_use" && o.name === "web_search" && o.input && typeof (o.input as { query?: unknown }).query === "string") out.push((o.input as { query: string }).query);
    for (const v of Object.values(o)) if (v && typeof v === "object") walk(v);
  };
  walk(blocks);
  return [...new Set(out)];
}

export async function runPass(opts: { pass: Pass; ctx: Parameters<typeof userPrompt>[1]; searches: number; dir: string; client: ClientFactory; model?: string }): Promise<PassRun> {
  const model = opts.model ?? SEARCH_MODEL, input = userPrompt(opts.pass, opts.ctx), key = passKey(opts.pass, input, model, opts.searches);
  const file = join(opts.dir, `${opts.pass.id}-${key.slice(0, 16)}.json`);
  try { const hit = JSON.parse(await readFile(file, "utf8")) as PassRun & { key: string }; if (hit.key === key) return { ...hit, answer: PassAnswer.parse(hit.answer), cached: true, file }; } catch { /* not cached */ }
  const client = opts.client(), t0 = Date.now();
  const messages: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: input }];
  const blocks: unknown[] = []; let usd = 0, searches = 0, fetches = 0, inTok = 0, outTok = 0, answer: PassAnswerT | null = null, stop = "";
  for (let turn = 0; turn <= MAX_CONTINUATIONS; turn++) {
    const res = await client.messages.parse({ model, max_tokens: MAX_TOKENS, thinking: { type: "adaptive" }, system: SYSTEM, messages, tools: toolsFor(opts.pass, opts.searches), output_config: { format: zodOutputFormat(PassAnswer) } }) as unknown as { content: unknown[]; usage: Usage; stop_reason?: string | null; parsed_output?: unknown };
    const u = res.usage; const s = u.server_tool_use?.web_search_requests ?? 0;
    searches += s; fetches += u.server_tool_use?.web_fetch_requests ?? 0; inTok += u.input_tokens; outTok += u.output_tokens;
    usd += usdOf(model, u) + s * SEARCH_USD; blocks.push(...(res.content ?? [])); stop = res.stop_reason ?? "";
    if (stop === "pause_turn") { messages.push({ role: "assistant", content: res.content }); continue; }
    if (res.parsed_output) answer = PassAnswer.parse(res.parsed_output);
    break;
  }
  if (!answer) throw new Error(`pass ${opts.pass.id}: no structured answer (stop: ${stop || "unknown"})`);
  const run: PassRun = { answer, queries: queriesOf(blocks), seen: [...seenUrls(blocks)], searches, fetches, usd: +usd.toFixed(6), inputTokens: inTok, outputTokens: outTok, ms: Date.now() - t0, cached: false, file, model };
  await mkdir(opts.dir, { recursive: true });
  await writeFile(file, JSON.stringify({ key, pass: opts.pass.id, input, at: new Date().toISOString(), ...run, blocks }, null, 2));
  return run;
}
