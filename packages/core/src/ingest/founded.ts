/**
 * When the brand began, from a quick web search (owner, 2026-12-08: "it should be a fast web search to know when a company was ...
 * give a confidence to the user"). The identity step reads up to fifteen archived homepages before it can answer (30 s to
 * 2.5 min); one or two searches answer in seconds with sources a person can check. Its answer opens the quote's window; the
 * identity step still runs for the pipeline (previous owners, the CLI's own default window).
 *
 * One call: the web search server tool plus a structured answer, cached in <out>/<host>/founded.json, its spend in the ledger.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { MODEL_PRICES } from "../providers/brandlore/style.js";
import { emptyLedger, mergeLedger, recordSpend } from "../extract/ledger.js";
import { BrandStore } from "./store.js";
import { normaliseTarget } from "../util/slug.js";
import { loadEnv } from "../util/env.js";

export const FOUNDED_MODEL = "claude-haiku-5-5";
export const FOUNDED_SEARCHES = 2;
const SEARCH_USD = 0.01; // $10 per 1,000 searches
const MAX_CONTINUATIONS = 2;

const YearOrMonth = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/).nullable();
export const FoundedAnswer = z.object({
  brand_name: z.string(),
  company_founded: YearOrMonth.describe("YYYY or YYYY-MM the company was founded, or null"),
  brand_start: YearOrMonth.describe("YYYY or YYYY-MM this brand first appeared publicly at this domain (launch, or the move to this domain), or null"),
  parent_company: z.string().nullable().describe("the larger company this brand is a product, imprint or division of (its founding is company_founded), or null when the brand is the company itself"),
  earlier_homes: z.array(z.object({ host: z.string().describe("a bare host, e.g. press.example.com"), until: YearOrMonth.describe("YYYY or YYYY-MM it moved away, or null") })).max(3)
    .describe("addresses this brand's own website lived at before this domain (an older domain, a subdomain of its parent, the domain before a rename); empty when none"),
  confidence: z.enum(["high", "medium", "low"]),
  reason: z.string().describe("under 30 words: what the date rests on, and any earlier use of the domain by someone else"),
  earlier_owner: z.boolean().describe("the domain was used by another business, or parked, before this brand"),
  sources: z.array(z.object({ title: z.string(), url: z.string() })).max(3),
});
export type FoundedAnswerT = z.infer<typeof FoundedAnswer>;

export interface Founded {
  host: string; brandName: string; companyFounded: string | null; brandStart: string | null;
  /** The larger company behind the brand when it is a product, imprint or division of one (Stripe Press of Stripe), else null. */
  parentCompany?: string | null;
  /** Addresses the brand's site lived at before this domain, as the search found them (unverified: ingest/homes.ts checks them). */
  earlierHomes?: { host: string; until: string | null }[];
  /** The month the quote's window should open: companyFounded, else brandStart (brandStart first when there is a parent); YYYY reads as January. */
  startMonth: string | null;
  confidence: "high" | "medium" | "low"; reason: string; earlierOwner: boolean; sources: { title: string; url: string }[];
  searches: number; usd: number; ms: number; model: string; at: string;
}

const SYSTEM = `You date brands for a time machine that replays a brand's homepage from the web archive. Given a domain, search the web
(one or two searches) and answer: the brand at that domain today; when the company was founded; and when this brand first appeared
publicly at this domain (its launch, or its move to this domain from another one). If the domain was parked, for sale, or used by a
different business before, set earlier_owner and say so in the reason. If the brand is a product, imprint or division of a larger company
(a publishing imprint of a payments company, an app of a big tech company), name that company in parent_company: company_founded is then the
parent's founding, and brand_start this brand's own launch. If this brand's website lived at another address before this domain (an
older domain, a subdomain of its parent, the domain before a rename), list it in earlier_homes with when it moved, if a source says. Confidence: high when an official page or two independent
reliable sources agree; medium when one reliable source states it; low when you are inferring. Use null for a date you could not find.
Never guess a month: give YYYY unless a source names the month. Cite up to three sources you actually used.`;

/** The month a quote opens on: the company's founding (a homepage usually comes before the public launch: Figma's 2013–15
 * pre-launch site is part of its story), else the brand's start at the domain; YYYY reads as YYYY-01. A brand that belongs to a larger
 * company opens on its own launch: the parent's founding says nothing about it (Stripe Press, 2018, is not 2010's Stripe; owner, 2026-12-10). */
export function startMonthOf(a: Pick<FoundedAnswerT, "brand_start" | "company_founded"> & { parent_company?: string | null }): string | null {
  const d = a.parent_company ? a.brand_start ?? a.company_founded : a.company_founded ?? a.brand_start; if (!d) return null;
  return d.length === 4 ? `${d}-01` : d;
}

interface Usage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null; server_tool_use?: { web_search_requests?: number } | null }
type ParseRes = { content: unknown[]; usage: Usage; stop_reason?: string | null; parsed_output?: unknown };
export interface FoundedClient { messages: { parse(body: unknown): Promise<unknown> } }

export async function findFounded(opts: { url: string; out?: string; force?: boolean; model?: string; client?: FoundedClient; firstCapture?: string }): Promise<Founded & { cached: boolean }> {
  const target = normaliseTarget(opts.url), store = new BrandStore(join(opts.out ?? "data", target.slug)), file = join(store.root, "founded.json");
  const model = opts.model ?? FOUNDED_MODEL;
  if (!opts.force) { try { const hit = JSON.parse(await readFile(file, "utf8")) as Founded; if (hit.model === model && hit.at) return { ...hit, cached: true }; } catch { /* not cached */ } }
  loadEnv();
  const client = opts.client ?? (new Anthropic() as unknown as FoundedClient), t0 = Date.now();
  const messages: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: `Domain: ${target.host}${opts.firstCapture ? `\nThe web archive first captured it in ${opts.firstCapture}.` : ""}` }];
  let usd = 0, searches = 0, answer: FoundedAnswerT | null = null, stop = "";
  for (let turn = 0; turn <= MAX_CONTINUATIONS; turn++) {
    const res = await client.messages.parse({ model, max_tokens: 4000, system: SYSTEM, messages, output_config: { effort: "low", format: zodOutputFormat(FoundedAnswer) },
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: FOUNDED_SEARCHES }] }) as ParseRes;
    const u = res.usage, s = u.server_tool_use?.web_search_requests ?? 0, price = MODEL_PRICES[model] ?? MODEL_PRICES[FOUNDED_MODEL];
    searches += s; usd += (u.input_tokens * price.input + (u.cache_creation_input_tokens ?? 0) * price.input * 1.25 + (u.cache_read_input_tokens ?? 0) * price.input * 0.1 + u.output_tokens * price.output) / 1_000_000 + s * SEARCH_USD;
    stop = res.stop_reason ?? "";
    if (stop === "pause_turn") { messages.push({ role: "assistant", content: res.content }); continue; }
    if (res.parsed_output) answer = FoundedAnswer.parse(res.parsed_output);
    break;
  }
  if (usd > 0) { const l = emptyLedger(); recordSpend(l, "founded", { usd: +usd.toFixed(4) }); await mkdir(store.root, { recursive: true }); await mergeLedger(store.ledgerPath, l); }
  if (!answer) throw new Error(`founded: no structured answer (${stop || "unknown"})`);
  const out: Founded = { host: target.host, brandName: answer.brand_name, companyFounded: answer.company_founded, brandStart: answer.brand_start, parentCompany: answer.parent_company ?? null, earlierHomes: answer.earlier_homes ?? [], startMonth: startMonthOf(answer),
    confidence: answer.confidence, reason: answer.reason, earlierOwner: answer.earlier_owner, sources: answer.sources, searches, usd: +usd.toFixed(5), ms: Date.now() - t0, model, at: new Date().toISOString() };
  await mkdir(store.root, { recursive: true }); await writeFile(file, JSON.stringify(out, null, 2));
  return { ...out, cached: false };
}
