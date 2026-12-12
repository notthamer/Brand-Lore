import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { BrandSystem, Cost } from "../../extract/schema.js";
import { RULES_SURE } from "../../extract/styleclass.js";
export { RULES_SURE };

export const DEFAULT_STYLE_MODEL = "claude-opus-5-5";

/** USD per million tokens, input / output. From the Claude API skill table (2026-10). */
export const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

/** The closed vocabulary Taste uses for style_classification.primary_style, so the two are comparable. */
export const STYLE_VOCAB = [
  "Flat Design", "Material Design", "Glassmorphism", "Neumorphism", "Skeuomorphism", "Brutalism", "Neo-Brutalism",
  "Minimalism", "Swiss / International", "Bauhaus", "Corporate", "Editorial", "Retro / Vintage", "Memphis",
  "Dark Mode Tech", "Gradient / Aurora", "Illustrative", "Y2K", "Organic", "Luxury", "Playful",
] as const;

const StyleSchema = z.object({
  primary_style: z.enum(STYLE_VOCAB),
  /** How sure the model is of primary_style from the screenshot. Only a "high" disagreement with the rule-based class is flagged. */
  confidence: z.enum(["low", "medium", "high"]),
  keywords: z.array(z.string()).min(3).max(8),
  textures: z.array(z.enum(["gradient", "grain", "dither", "glass", "glow", "shadow_soft", "shadow_hard", "pattern", "photo", "illustration", "3d", "flat"])).max(5),
  role_check: z.object({
    primary_ok: z.boolean(),
    accent_ok: z.boolean(),
    surface_ok: z.boolean(),
    text_ok: z.boolean(),
    /** When a role looks wrong on the screenshot, the better hex, chosen only from the provided palette. */
    suggested: z.object({ primary: z.string().nullable(), accent: z.string().nullable(), surface: z.string().nullable(), text: z.string().nullable() }),
    note: z.string(),
  }),
});
/** The roles the model was shown, stored with its answer so a cached role check is never applied to a different colour. */
export type JudgedRoles = { primary: string; accent: string; surface: string; text: string };
export type StyleResult = z.infer<typeof StyleSchema> & { judged?: JudgedRoles };

const SYSTEM = `You are an art director classifying a website's visual style from a screenshot of its homepage and the design tokens measured from its CSS.
Rules:
- primary_style is one value from the fixed list; pick the closest, never invent one. You are also given a rule-based class computed from measured features with its drivers: agree with it unless the screenshot clearly contradicts it, and set confidence to "high" only when you are sure from what you see.
- keywords are 3 to 8 short lowercase adjectives a designer would use (e.g. "systematic", "gradient-rich", "editorial").
- textures describe surface treatment visible in the screenshot.
- role_check: judge whether the measured primary, accent, surface and text colours match what the screenshot shows. If a role is wrong, suggest a replacement ONLY from the palette hexes you were given; otherwise null. Never output a hex that is not in the palette.
Be terse. No prose outside the JSON.`;

export interface StylePassInput {
  heroPng: Buffer;
  brand: BrandSystem;
  model?: string;
  client?: Anthropic;
}

export async function stylePass(input: StylePassInput): Promise<{ style: StyleResult; cost: Cost; model: string }> {
  const model = input.model ?? DEFAULT_STYLE_MODEL;
  const client = input.client ?? new Anthropic();
  const b = input.brand;
  const tokens = {
    roles: b.colors, heading: b.type.heading, body: b.type.body, radius: b.shape, elevation: b.elevation,
    palette: b.colors.palette.slice(0, 16),
    faces: b.type.typography?.faces.map((f) => ({ family: f.family, classification: f.classification, roles: f.roles })),
    ruleBasedStyle: b.style.scores ? { primary: b.style.primary, abstained: b.style.primary === null, top: Object.entries(b.style.scores).sort((x, y) => y[1] - x[1])[0]?.[0], drivers: b.style.drivers, runnerUp: Object.entries(b.style.scores).sort((x, y) => y[1] - x[1])[1]?.[0], tags: b.style.tags } : undefined,
  };
  const response = await client.messages.parse({
    model,
    max_tokens: 2000,
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/png", data: input.heroPng.toString("base64") } },
        { type: "text", text: `Measured tokens (JSON):\n${JSON.stringify(tokens)}` },
      ],
    }],
    output_config: { format: zodOutputFormat(StyleSchema) },
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`style pass returned no result (${response.stop_reason})`);
  }
  const price = MODEL_PRICES[model] ?? MODEL_PRICES[DEFAULT_STYLE_MODEL];
  const inputTokens = response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
  const outputTokens = response.usage.output_tokens;
  const usd = (response.usage.input_tokens * price.input + (response.usage.cache_creation_input_tokens ?? 0) * price.input * 1.25
    + (response.usage.cache_read_input_tokens ?? 0) * price.input * 0.1 + outputTokens * price.output) / 1_000_000;
  const judged: JudgedRoles = { primary: b.colors.primary, accent: b.colors.accent, surface: b.colors.surface, text: b.colors.text };
  return { style: { ...response.parsed_output, judged }, cost: { usd: +usd.toFixed(4), inputTokens, outputTokens }, model };
}

/** How far below the rule-based top score the model's class may sit and still be chosen. */
export const TIE_BREAK_MARGIN = 0.15;
/** And the model's class must itself score at least this much; a weak rule top does not hand the call to the model. */
export const TIE_BREAK_FLOOR = 0.5;

/**
 * Apply the style pass to a brand: keywords and textures always; the primary class only when no rule-based class
 * exists (the model is a confirmation, not the source); role swaps only when the suggestion is in the palette.
 * When the rules abstained (primary null with scores present), a high-confidence model class wins whatever it
 * is, a tie-break within the margin wins, and otherwise the abstention stands.
 */
export function applyStyle(brand: BrandSystem, s: StyleResult): BrandSystem {
  const palette = new Set(brand.colors.palette.map((p) => p.hex.toUpperCase()));
  const colors = { ...brand.colors };
  const evidence = { ...(brand.evidence ?? {}) };
  for (const role of ["primary", "accent", "surface", "text"] as const) {
    // A check made against another value (the normaliser changed since the call) says nothing about this one.
    const judged = s.judged?.[role]?.toUpperCase();
    if (judged && judged !== colors[role].toUpperCase()) {
      if (s.role_check.suggested[role]?.toUpperCase() !== colors[role].toUpperCase()) evidence[`${role}_llm_stale`] = `role check judged ${judged}, not ${colors[role]}; rerun with --restyle`;
      continue;
    }
    const ok = s.role_check[`${role}_ok`];
    const suggested = s.role_check.suggested[role]?.toUpperCase() ?? null;
    if (!ok && suggested && palette.has(suggested) && suggested !== colors[role]) {
      evidence[`${role}_llm`] = `swapped ${colors[role]} -> ${suggested}: ${s.role_check.note}`;
      colors[role] = suggested;
      // The tier the normaliser wrote no longer describes this colour: the model chose it from the screenshot.
      if (role === "primary") evidence.primary_confidence = "model";
    }
  }
  const confidence = s.confidence ?? "medium";
  const hasRules = Boolean(brand.style.scores);
  const ruleBased = hasRules ? brand.style.primary : null; // null when the rules abstained
  // The model breaks ties: when its class is within reach of the rule-based top score it wins, because it saw
  // the page and the rules saw tokens. A confident answer far from sure rules is kept as a flagged disagreement.
  const scores = brand.style.scores ?? {};
  const ruleTop = Object.entries(scores).sort((x, y) => y[1] - x[1])[0];
  const top = ruleTop?.[1] ?? 0;
  const modelScore = scores[s.primary_style];
  // When the rules are unsure (top under RULES_SURE) a high-confidence model class wins, inside or outside the rule
  // set; classes the rules do not model (Skeuomorphism, Illustrative, Memphis …) also come in at lower confidence then.
  const unsure = hasRules && top < RULES_SURE;
  const outsideRules = unsure && modelScore === undefined && confidence !== "low";
  const modelWins = unsure && confidence === "high";
  const tieBreak = hasRules && s.primary_style !== ruleBased && (modelWins || outsideRules || (modelScore !== undefined && modelScore >= top - TIE_BREAK_MARGIN && modelScore >= TIE_BREAK_FLOOR));
  const style = {
    ...brand.style,
    primary: tieBreak ? s.primary_style : hasRules ? ruleBased : s.primary_style,
    keywords: s.keywords,
    textures: s.textures,
    model: { primary: s.primary_style, confidence },
    disagreement: ruleBased !== null && !tieBreak && ruleBased !== s.primary_style && confidence === "high" ? true : undefined,
  };
  const said = ruleBased ?? `abstained, top ${ruleTop?.[0] ?? "none"}`;
  if (tieBreak) evidence.style_tiebreak = modelWins ? `rules unsure (${said} ${top}); model's ${s.primary_style} at high confidence` : outsideRules ? `rules unsure (${said} ${top}); model's ${s.primary_style} is outside the rule set` : `rules said ${said} (${top}); model's ${s.primary_style} (${modelScore}) within ${TIE_BREAK_MARGIN}`;
  return { ...brand, colors, style, evidence: Object.keys(evidence).length ? evidence : undefined };
}
