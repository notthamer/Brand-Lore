import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { judgeRawHtml, rawUrl } from "./precheck.js";
import { timestampToMonth } from "./months.js";
import type { Capture, GapEvidence, Identity, OwnerChangeEvidence } from "./types.js";
import { decodeBody } from "../util/decode.js";
import { loadEnv } from "../util/env.js";
import { log } from "../util/log.js";
import { pacedFetch } from "../util/pace.js";
import { isErrorTitle, nameFromHost, realBrandName } from "../history/name.js";

export const IDENTITY_MODEL = "claude-haiku-5-5";
export { STALE_MONTHS };
/** A hole in the capture history at least this long is a sign the site went dark or changed hands. */
export const MIN_GAP_MONTHS = 12;
const MAX_GAPS = 3;
const PROBE_TIMEOUT_MS = 3000;
/** Title samples across the history, for an owner change that left no gap. */
const TIMELINE_SAMPLES = 8;
const STALE_MONTHS = 18;

const monthIndex = (m: string) => { const [y, mo] = m.split("-").map(Number); return y * 12 + (mo - 1); };

/** Runs of at least `minMonths` consecutive months with no capture, between two captured months. */
export function findGaps(captures: Capture[], minMonths = MIN_GAP_MONTHS): { before: Capture; after: Capture; months: number }[] {
  const byMonth = new Map<string, Capture>();
  for (const c of captures) { const m = timestampToMonth(c.timestamp); if (!byMonth.has(m)) byMonth.set(m, c); }
  const months = [...byMonth.keys()].sort();
  const gaps: { before: Capture; after: Capture; months: number }[] = [];
  for (let i = 1; i < months.length; i++) {
    const hole = monthIndex(months[i]) - monthIndex(months[i - 1]) - 1;
    if (hole >= minMonths) gaps.push({ before: byMonth.get(months[i - 1])!, after: byMonth.get(months[i])!, months: hole });
  }
  return gaps;
}

/** The model may only propose a captured month, or the month right after a gap; anything else falls back. */
export function validateStart(proposed: string, captures: Capture[]): { startMonth: string; valid: boolean } {
  const months = new Set(captures.map((c) => timestampToMonth(c.timestamp)));
  if (months.has(proposed)) return { startMonth: proposed, valid: true };
  const sorted = [...months].sort();
  const next = sorted.find((m) => m >= proposed);
  if (next && monthIndex(next) - monthIndex(proposed) <= 3) return { startMonth: next, valid: true };
  return { startMonth: sorted[0] ?? proposed, valid: false };
}

/** Title and description of one raw capture, decoded by its own charset so a 2005 Shift_JIS or Windows-1251 title reads as text, not mojibake. */
export function describeHtml(status: number, body: string, bytes: number): Omit<GapEvidence["before"], "month"> {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(body)?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  const description = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(body)?.[1]?.trim()
    ?? /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(body)?.[1]?.trim() ?? "";
  const verdict = judgeRawHtml(status, body, bytes);
  // The archive throttling or down says nothing about the page: no title, no evidence. Its own "429 Too Many Requests" page was once
  // read as every capture of a brand, and the model named the brand "Unidentified" (paper.design, 2026-12-11).
  if (verdict.ok && verdict.archiveTrouble) return { title: "", description: "", bytes, junk: true, trouble: true };
  // An error or challenge page the site itself served is junk too, and its title is never evidence of a name.
  const errorPage = isErrorTitle(title);
  return { title: errorPage ? "" : title.slice(0, 120), description: errorPage ? "" : description.slice(0, 200), bytes, junk: errorPage || !verdict.ok };
}

/** Waits between tries when the archive is in trouble (ms); a test may shorten them. */
export const DESCRIBE_WAITS = [4_000, 12_000];

async function describe(c: Capture): Promise<GapEvidence["before"]> {
  const month = timestampToMonth(c.timestamp);
  // archive trouble is tried again, twice, with a growing wait; what is still in trouble then is no evidence at all
  for (let attempt = 0; ; attempt++) {
    let d: Omit<GapEvidence["before"], "month">;
    try {
      const res = await pacedFetch(rawUrl(c), { redirect: "follow", timeoutMs: 15_000 });
      const buf = new Uint8Array(await res.arrayBuffer());
      const { text } = decodeBody(buf, res.headers.get("content-type"), "html");
      d = describeHtml(res.status, text, buf.byteLength);
    } catch {
      d = { title: "", description: "", bytes: 0, junk: true, trouble: true };
    }
    if (!d.trouble || attempt >= DESCRIBE_WAITS.length) return { month, ...d };
    await new Promise((r) => setTimeout(r, DESCRIBE_WAITS[attempt]));
  }
}

/** How many of the gathered pages can be read as evidence of who the brand is. */
export function readableEvidence(latest: GapEvidence["before"], gaps: GapEvidence[], timeline: { title: string }[]): number {
  return [latest, ...gaps.flatMap((g) => [g.before, g.after])].filter((d) => d.title && !d.junk).length + timeline.filter((t) => t.title).length;
}

/** Does the live site answer, and where does it end up? Separates a typo from a real site, and a moved brand from a dead one. */
export async function probeLive(url: string): Promise<{ status: "live" | "unreachable"; finalHost?: string }> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), PROBE_TIMEOUT_MS);
    const res = await fetch(url, { method: "HEAD", redirect: "follow", signal: ctl.signal }).finally(() => clearTimeout(timer));
    const finalHost = new URL(res.url || url).hostname.replace(/^www\./, "");
    return { status: res.status < 500 ? "live" : "unreachable", finalHost };
  } catch {
    return { status: "unreachable" };
  }
}

/** Months since a YYYY-MM, against now. */
export const monthsAgo = (month: string, now = new Date()) => (now.getUTCFullYear() * 12 + now.getUTCMonth()) - monthIndex(month);

/** Ask the archive to capture the page today, so a timeline can start next month. Unauthenticated Save Page Now. */
export async function saveNow(url: string): Promise<{ ok: boolean; status: number; location?: string }> {
  const res = await fetch(`https://web.archive.org/save/${url}`, { method: "GET", redirect: "manual" });
  return { ok: res.status < 400, status: res.status, location: res.headers.get("location") ?? res.headers.get("content-location") ?? undefined };
}

export const OWNER_CHANGE_EVIDENCE = ["different_brand_name", "parked_or_junk", "none"] as const;

const IdentitySchema = z.object({
  brand_name: z.string(),
  founded_year: z.number().int().nullable(),
  founded_source: z.enum(["unverified_model", "unknown"]),
  start_month: z.string().regex(/^\d{4}-\d{2}$/),
  start_reason: z.string(),
  confidence: z.enum(["high", "medium", "low"]),
  previous_owner: z.boolean(),
  previous_owner_until: z.string().regex(/^\d{4}-\d{2}$/).nullable(),
  owner_change_evidence: z.enum(OWNER_CHANGE_EVIDENCE),
  previous_domain: z.string().nullable(),
});

export const SYSTEM = `You identify the company behind a web domain from Wayback Machine evidence and say when the current brand's history on that domain begins.
Evidence beats memory: the capture history, gaps, and the page titles on each side of a gap are facts; your memory of a company's founding year is not, so mark founded_source "unverified_model" or "unknown".
A gap of a year or more is only an owner change when the pages on each side say so: owner_change_evidence is "different_brand_name" when the titles or descriptions before the gap name a different brand or business, "parked_or_junk" when the earlier pages are parking, placeholder or challenge pages, and "none" otherwise. A gap alone, a redesign, a new tagline, a translated or garbled title, or a site that simply went dark is "none", and then the brand starts at the first capture.
Junk pages (challenge pages, parking stubs) do not count as the brand. A title timeline is given, sampled across the history: a lasting change of brand name in the titles with no gap also marks an owner change.
previous_domain: a different domain this same brand published its site on before moving to this one (a rename, a country move, a shorter name), only if the pages or your knowledge name it; else null.
start_month must be one of the captured months or the first captured month after a gap. If the evidence is thin, choose the first capture and say confidence "low".
Be terse: start_reason is one sentence under 25 words.`;

/**
 * The identity cut is a code gate, not prompt wording: a start later than the first capture is accepted
 * only with named evidence of an owner change. Without it the brand starts at the first capture, there
 * is no previous owner, and confidence is low, so a long-tail site with a hole and a retitled page is
 * never silently cut short.
 */
export function gateStart(
  out: { start_month: string; confidence: "high" | "medium" | "low"; previous_owner: boolean; previous_owner_until: string | null; owner_change_evidence: OwnerChangeEvidence },
  captures: Capture[],
): { startMonth: string; confidence: "high" | "medium" | "low"; previousOwner: boolean; previousOwnerUntil: string | null; valid: boolean; gated: boolean } {
  const start = validateStart(out.start_month, captures);
  const first = [...captures.map((c) => timestampToMonth(c.timestamp))].sort()[0] ?? start.startMonth;
  if (!start.valid) return { startMonth: start.startMonth, confidence: "low", previousOwner: false, previousOwnerUntil: null, valid: false, gated: false };
  if (start.startMonth > first && out.owner_change_evidence === "none") {
    return { startMonth: first, confidence: "low", previousOwner: false, previousOwnerUntil: null, valid: true, gated: true };
  }
  return { startMonth: start.startMonth, confidence: out.confidence, previousOwner: out.previous_owner, previousOwnerUntil: out.previous_owner_until, valid: true, gated: false };
}

export async function identifyBrand(opts: { host: string; url: string; captures: Capture[]; model?: string; client?: Anthropic }): Promise<Identity> {
  loadEnv();
  const model = opts.model ?? IDENTITY_MODEL;
  const client = opts.client ?? new Anthropic();
  const sorted = [...opts.captures].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const gaps = findGaps(sorted).slice(-MAX_GAPS);
  const latest = await describe(sorted[sorted.length - 1]);
  const gapEvidence: GapEvidence[] = [];
  for (const g of gaps) gapEvidence.push({ months: g.months, before: await describe(g.before), after: await describe(g.after) });
  const captureMonths = new Set(sorted.map((c) => timestampToMonth(c.timestamp))).size;
  // Title timeline: one sample every ~N months so an owner change without a gap still shows up.
  const timeline: { month: string; title: string }[] = [];
  if (sorted.length > 2) {
    const stride = Math.max(1, Math.floor(sorted.length / TIMELINE_SAMPLES));
    for (let i = 0; i < sorted.length; i += stride) {
      const d = await describe(sorted[i]);
      if (d.title) timeline.push({ month: d.month, title: d.title });
    }
  }
  const lastSeen = timestampToMonth(sorted[sorted.length - 1].timestamp);
  // Nothing readable: the model is not asked to name a brand from no evidence. The step fails, is not cached, and is tried again next run.
  if (!readableEvidence(latest, gapEvidence, timeline)) throw new Error("identity: the archive gave no readable homepage (throttled or down); it will be tried again on the next run");
  const evidence = { host: opts.host, firstCapture: timestampToMonth(sorted[0].timestamp), latest, gaps: gapEvidence, timeline, captureMonths, latestCapture: lastSeen };

  const ask = () => client.messages.parse({
    model,
    max_tokens: 2000,
    system: SYSTEM,
    messages: [{ role: "user", content: `Evidence:\n${JSON.stringify(evidence, null, 1)}\nKeep start_reason under 25 words.` }],
    output_config: { format: zodOutputFormat(IdentitySchema) },
  });
  let response = await ask().catch(() => null);
  if (!response?.parsed_output) response = await ask(); // one retry on a malformed answer
  const out = response.parsed_output;
  if (!out) throw new Error(`identity: no structured answer (${response.stop_reason})`);
  const start = gateStart(out, sorted);
  if (!start.valid) log.warn(`identity: model proposed ${out.start_month}, not a captured month; using first capture ${start.startMonth}`);
  if (start.gated) log.warn(`identity: model proposed ${out.start_month} with no owner-change evidence; using first capture ${start.startMonth} at low confidence`);
  const sparse = captureMonths < 4;
  // A placeholder or an error page's title is never a brand's name: the domain's own word stands in, at low confidence.
  const named = realBrandName(out.brand_name);
  if (!named) log.warn(`identity: the model gave no usable name ("${out.brand_name}"); using the domain's own word, ${nameFromHost(opts.host)}`);
  const foundedConflict = out.founded_year !== null && out.founded_year > Number(start.startMonth.slice(0, 4)) + 1;
  return {
    brandName: named ?? nameFromHost(opts.host),
    nameSource: named ? "model" : "host",
    foundedYear: out.founded_year,
    foundedSource: out.founded_source,
    startMonth: start.startMonth,
    startReason: out.start_reason,
    confidence: !sparse && named ? start.confidence : "low",
    previousOwner: start.previousOwner,
    previousOwnerUntil: start.previousOwnerUntil,
    ownerChangeEvidence: out.owner_change_evidence,
    previousDomain: out.previous_domain && out.previous_domain.toLowerCase() !== opts.host ? out.previous_domain.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") : null,
    lastSeen,
    sparse,
    foundedConflict,
    model,
    decidedAt: new Date().toISOString(),
    evidence: { latest: { month: latest.month, title: latest.title, description: latest.description }, gaps: gapEvidence, timeline, captureMonths },
  };
}
