import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Chip } from "./score.js";
import { MODEL_PRICES } from "../providers/brandlore/style.js";
import { loadEnv } from "../util/env.js";

export const CONFIRM_MODEL = "claude-opus-5-5";

export const VerdictSchema = z.object({
  /** broken_capture (#104): one screenshot is not a rendered homepage; the month is taken out of the series and flagged suspect. */
  verdict: z.enum(["same", "refreshed", "rebranded", "different_site", "broken_capture"]),
  /** With broken_capture: which screenshot is not a rendered homepage. Optional, so verdicts cached before it existed still parse; read through brokenSide. */
  broken_side: z.enum(["before", "after"]).optional(),
  /** Page structure, ignoring imagery: same layout, the same blocks reflowed, or a different page design. */
  layout: z.enum(["same", "reflowed", "redesigned"]),
  changes: z.array(z.string()).min(1).max(3),
  confidence: z.enum(["high", "medium", "low"]),
  /** What the hero leans on after the change. */
  imagery: z.enum(["product_ui", "photography", "illustration", "3d", "abstract", "typographic", "none"]),
  note: z.string(),
});
/** Cached verdicts written before the layout field existed lack it; readers treat a missing layout as unknown. */
export type Verdict = Omit<z.infer<typeof VerdictSchema>, "layout"> & { layout?: z.infer<typeof VerdictSchema>["layout"] };

/** Which month a broken_capture verdict names (#12). A verdict without broken_side (cached before the field existed) means the after month. */
export function brokenSide(v: Pick<Verdict, "broken_side">): "before" | "after" {
  return v.broken_side === "before" ? "before" : "after";
}

const SYSTEM = `You are an art director comparing two archived homepage screenshots of the same web address, before and after a measured change.
Answer with one verdict: same (nothing a brand team would call a change), refreshed (same identity, polished or re-laid-out), rebranded (identity moved: logo, primary colour, typeface or overall look), different_site (this is not the same company or product at all), broken_capture (one screenshot is not a rendered homepage: blank or near-blank, an error or bot-check page, unstyled text, a loading skeleton, a parked domain).
layout: judge the page structure with the imagery ignored: same (the same blocks in the same places, even if every photo changed), reflowed (the same blocks moved or resized), redesigned (a different page design: new sections, new navigation shape, new hero composition). A new photo in the same hero is layout same.
changes: up to three concrete visual changes in plain words, each under 12 words. imagery: what the AFTER hero leans on (product_ui, photography, illustration, 3d, abstract, typographic, none). broken_side: only with broken_capture, which screenshot is broken: before or after. note: one sentence; for broken_capture say how it is broken. The measured token changes are given to you as facts; explain them, do not contradict them without saying why. Answer in English whatever language the pages are in. Be terse.`;

export type ApiErrorKind = "auth" | "quota" | "transient" | "other";

/**
 * What an Anthropic SDK (or fs) error means for the run (#104): auth and quota errors will fail every later call too,
 * so the run stops calling and marks the file partial; transient errors are retried; anything else fails one boundary.
 * With no key at all the SDK throws "Could not resolve authentication method" before any request, so without a
 * status: that is auth too, or a run without a key would call (and fail) once per boundary or month.
 */
export function classifyApiError(err: unknown): { kind: ApiErrorKind; status?: number; message: string } {
  const e = err as { status?: number; message?: string } | undefined;
  const status = typeof e?.status === "number" ? e.status : undefined;
  const message = (e?.message ?? String(err)).split("\n")[0];
  if (status === 401 || status === 403 || /could not resolve authentication method/i.test(message)) return { kind: "auth", status, message };
  if (status === 402 || /credit balance|billing|quota|insufficient (funds|credit)|usage limit|spend limit/i.test(message)) return { kind: "quota", status, message };
  if (status === 408 || status === 409 || status === 429 || status === 529 || (status !== undefined && status >= 500) || /overloaded|timed? ?out|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up|fetch failed/i.test(message)) return { kind: "transient", status, message };
  return { kind: "other", status, message };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function confirmBoundary(input: { beforePng: Buffer; afterPng: Buffer; chips: Chip[]; beforeMonth: string; afterMonth: string; model?: string; client?: Anthropic; retries?: number; retryDelayMs?: number }): Promise<{ verdict: Verdict; usd: number; model: string }> {
  loadEnv();
  const model = input.model ?? CONFIRM_MODEL;
  const client = input.client ?? new Anthropic();
  const retries = input.retries ?? 2;
  const delay = input.retryDelayMs ?? 2000;
  const facts = input.chips.map((c) => `${c.component}: ${c.before} → ${c.after}`).join("; ") || "no token moved";
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await client.messages.parse({
        model, max_tokens: 800,
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: [
          { type: "text", text: `Before (${input.beforeMonth}):` },
          { type: "image", source: { type: "base64", media_type: "image/png", data: input.beforePng.toString("base64") } },
          { type: "text", text: `After (${input.afterMonth}):` },
          { type: "image", source: { type: "base64", media_type: "image/png", data: input.afterPng.toString("base64") } },
          { type: "text", text: `Measured changes: ${facts}` },
        ] }],
        output_config: { format: zodOutputFormat(VerdictSchema) },
      });
      if (!res.parsed_output) throw new Error(`confirm: no structured answer (${res.stop_reason})`);
      const price = MODEL_PRICES[model] ?? MODEL_PRICES[CONFIRM_MODEL];
      const usd = (res.usage.input_tokens * price.input + (res.usage.cache_creation_input_tokens ?? 0) * price.input * 1.25 + (res.usage.cache_read_input_tokens ?? 0) * price.input * 0.1 + res.usage.output_tokens * price.output) / 1_000_000;
      return { verdict: res.parsed_output, usd: +usd.toFixed(4), model };
    } catch (err) {
      if (classifyApiError(err).kind !== "transient" || attempt >= retries) throw err;
      await sleep(delay * 2 ** attempt);
    }
  }
}
