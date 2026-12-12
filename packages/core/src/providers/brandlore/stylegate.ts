/**
 * The style pass for one run (#8): every caller (a fresh extract, a restyle of a degraded month, renormalise
 * --restyle) goes through one gate, so the first authentication or quota error stops the calls for the rest of
 * the run, and a month that gets no style answer comes back as a Degradation with the reason instead of
 * passing as a full extraction.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { BrandSystem, Cost, Degradation } from "../../extract/schema.js";
import { classifyApiError } from "../../detect/confirm.js";
import { stylePass, type StyleResult } from "./style.js";

/** Calls that failed for a month's own reason (a refusal, no structured answer) before extract stops retrying it. */
export const STYLE_MAX_TRIES = 3;

/**
 * A style-pass error every later month would hit too: authentication or permission (401/403, or the SDK finding
 * no key at all, which classifyApiError reads as auth) and quota or billing.
 */
export function restyleStopReason(err: unknown): { kind: "auth" | "quota"; message: string } | undefined {
  const k = classifyApiError(err);
  return k.kind === "auth" || k.kind === "quota" ? { kind: k.kind, message: k.message } : undefined;
}

export interface StyleOutcome {
  style?: StyleResult;
  cost: Cost;
  model?: string;
  degraded?: Degradation;
  /** True when the call was made (and failed or succeeded); false when the gate did not call. */
  called: boolean;
}

export class StyleGate {
  private stopped?: { month: string; kind: "auth" | "quota"; message: string };

  constructor(private readonly opts: { model?: string; client?: Anthropic } = {}) {}

  get stop(): { month: string; kind: "auth" | "quota"; message: string } | undefined { return this.stopped; }

  /** One style call for a month, given the brand it judges; tries is the month's count of earlier own-reason failures. */
  async run(month: string, heroPng: Buffer | undefined, pre: BrandSystem, tries = 0): Promise<StyleOutcome> {
    const none: Cost = { usd: 0 };
    if (this.stopped) return { cost: none, called: false, degraded: { step: "style", reason: `not called: ${this.stopped.kind} error at ${this.stopped.month}`, tries } };
    // A snapshot without its hero is the month's own problem, so it uses a try: the retries end instead of looping.
    if (!heroPng) return { cost: none, called: false, degraded: { step: "style", reason: "no hero.png", tries: tries + 1 } };
    try {
      const s = await stylePass({ heroPng, brand: pre, model: this.opts.model, client: this.opts.client });
      return { style: s.style, cost: s.cost, model: s.model, called: true };
    } catch (err) {
      const k = classifyApiError(err);
      const stop = restyleStopReason(err);
      if (stop && !this.stopped) this.stopped = { month, ...stop };
      // Only a reason of this month's own counts towards the cap: a missing key, an empty balance or an outage
      // says nothing about the month, and must not use up its retries before the key is fixed.
      const own = k.kind === "other";
      return { cost: none, called: true, degraded: { step: "style", reason: k.message.slice(0, 300), tries: own ? tries + 1 : tries } };
    }
  }
}
