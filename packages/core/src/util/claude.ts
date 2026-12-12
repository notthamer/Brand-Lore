/** The Claude client a paid step calls (tests pass their own), and what a call cost. */
import Anthropic from "@anthropic-ai/sdk";
import { MODEL_PRICES } from "../providers/brandlore/style.js";
import { loadEnv } from "./env.js";

interface Usage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }
/** The one SDK call a step makes; a test passes a fake. */
export interface ParseClient {
  messages: { parse(args: Record<string, unknown>): Promise<{ parsed_output?: unknown; usage: Usage; stop_reason?: string | null }> };
}
export type ClientFactory = () => ParseClient;

export const defaultClient: ClientFactory = () => { loadEnv(); return new Anthropic() as unknown as ParseClient; };

/** Dollars for one call; a model with no listed price is counted as Haiku. */
export function usdOf(model: string, u: Usage): number {
  const price = MODEL_PRICES[model] ?? MODEL_PRICES["claude-haiku-5-5"];
  return (u.input_tokens * price.input + (u.cache_creation_input_tokens ?? 0) * price.input * 1.25 + (u.cache_read_input_tokens ?? 0) * price.input * 0.1 + u.output_tokens * price.output) / 1_000_000;
}
