import { realBrandName } from "../history/name.js";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BrandStore } from "../ingest/store.js";
import type { Capture, Step } from "../ingest/types.js";
import type { BrandSystem, MonthExtraction, ProviderName } from "../extract/schema.js";
import { normaliseTarget } from "../util/slug.js";
import { log } from "../util/log.js";
import { createHash } from "node:crypto";
import { svgGeometryHash } from "../util/svghash.js";
import { cadence, classifyChange, detectEras, normaliseLogoSource, THRESHOLDS, type Era, type ErasResult, type LogoTier, type MonthBrand } from "./eras.js";
import { pairScore, WEIGHTS, type Chip } from "./score.js";
import { audienceFromVoice, buildInsights, type Insights } from "./insights.js";
import { heroCopy, readVoice, VOICE_ESCAPES, VOICE_MODEL, VOICE_SYSTEM, type Voice } from "./voice.js";
import { loadSeries, monthAdmits } from "./series.js";
import { brokenSide, classifyApiError, confirmBoundary, type Verdict } from "./confirm.js";
import { formatScoreboard, formatStyleBoard, scoreBrand, scoreStyleEra, type BrandScore, type Labels, type StyleEraRow, type StyleLabelEra } from "./eval.js";
import type { DembrandtResult } from "../providers/brandlore/dembrandt.js";
import { attachSignatureChanges, signatureFieldLabel, type EraSignatures } from "./signatures.js";

export { normaliseLogoSource } from "./eras.js";

/** The screenshot pair a vision verdict compared, and whether each side was a readable capture. */
export interface PairSeen { then: string; now: string; thenReadable: boolean; nowReadable: boolean }

/** Per boundary: did the vision check happen (#104)? Never inferred from cost.calls. */
export interface BoundaryConfirmation { status: "ok" | "skipped" | "failed"; reason?: string; source?: "call" | "cache" }

/**
 * A month a broken_capture verdict named (#12, #21): `boundary` is the era start whose verdict said so, `side`
 * which screenshot of that pair was broken. Still a suspect capture to re-render.
 */
export interface BrokenMonth { month: string; side: "before" | "after"; boundary: string; note: string; suspectCapture: true }

export interface ErasFile extends ErasResult {
  host: string;
  provider: ProviderName;
  detectedAt: string;
  step: Step;
  weights: typeof WEIGHTS;
  eras: (Era & {
    insights?: Insights;
    voice?: Voice;
    /** What the voice read saw: the headline too, or only subhead and buttons because the series' h1 is not a headline (#106). */
    voiceBasis?: "headline" | "subhead_ctas";
    verdict?: Verdict;
    ownerChange?: boolean;
    /** A different_site verdict that did not persist into the next snapshot, or sits on the last month: re-capture before believing it (#104). */
    suspectCapture?: true;
    confidence?: "high" | "medium" | "low";
    confirmation?: BoundaryConfirmation;
    voiceDrift?: { toneOverlap: number; audienceChanged: boolean; categoryChanged: boolean; personChanged: boolean };
    /** The model that wrote the voice read, as recorded when it was read. */
    voiceModel?: string;
    /** The screenshot pair the vision verdict compared, and whether each side was a readable capture. */
    pairSeen?: PairSeen;
    /** The model that wrote the vision verdict, as recorded in its cache file. */
    verdictModel?: string;
  } & Partial<EraSignatures>)[];
  cadence: ReturnType<typeof cadence>;
  /**
   * Boundaries the vision check did not support, kept as minor markers and merged out of the eras. A broken_capture
   * marker that was not taken out of the series (re-run limit) carries the broken month in `month`, suspectCapture
   * and the era start whose verdict named it in `boundary`.
   */
  minor: { month: string; score: number; changes: Era["changes"]; note: string; openedBy?: Era["openedBy"]; suspectCapture?: true; boundary?: string }[];
  /** Months taken out of the series because a broken_capture verdict named them, before detection ran again (#21). Re-capture them. */
  brokenMonths: BrokenMonth[];
  /** Months the vision check judged the same as the month before: kept in the series, never the base. */
  noBase?: string[];
  /** Extracted months kept out of the series because the snapshot stage rejected them (series.ts). */
  excludedMonths?: { month: string; reason: string }[];
  /** How many boundaries asked for a verdict, how many have one (call or cache), how many calls failed. */
  confirmation: { requested: number; judged: number; failed: number };
  /** Set when confirmation stopped early on an auth or quota error: later boundaries are unconfirmed. */
  partial?: true;
  cost: { usd: number; calls: number };
}

export { logoHash, readLogoMeta } from "./logo.js";

/** Logo chips show the source's basename, not the cache file name (#107). */
export function relabelLogoChips(chips: Chip[], sources: Map<string, string>): Chip[] {
  const name = (file: string) => { const src = sources.get(file); return src ? src.split("?")[0].split("/").filter(Boolean).pop() ?? file : file; };
  return chips.map((c) => (c.component === "logo" ? { ...c, before: name(c.before), after: name(c.after) } : c));
}

export interface DetectOptions { url: string; out?: string; provider?: ProviderName; model?: string; confirm?: boolean; voice?: boolean; insights?: boolean }

async function readJson<T>(path: string): Promise<T | null> { try { return JSON.parse(await readFile(path, "utf8")) as T; } catch { return null; } }

function inferStep(months: string[]): Step {
  if (months.length < 2) return "quarterly";
  const idx = (m: string) => { const [y, mo] = m.split("-").map(Number); return y * 12 + mo; };
  // Median gap, not minimum: one extra month extracted for a comparison must not turn a quarterly series into "monthly".
  const gaps = months.slice(1).map((m, i) => idx(m) - idx(months[i])).sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return median >= 12 ? "yearly" : median >= 3 ? "quarterly" : "monthly";
}
export const STEP_MONTHS: Record<Step, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/**
 * Apply the vision verdicts to the detected boundaries, failing closed (#7, #104, #107).
 * - broken_capture: no era change; the month the verdict names (broken_side: before is the previous era's last
 *   month, after or missing is the era's first) is returned in `broken` and becomes a suspect minor marker (#12).
 *   detectWithoutBroken takes those months out of the series and detects again (#21).
 * - A boundary the hero rule opened stands on "rebranded" or "different_site", whatever its score, or on a
 *   "redesigned" layout judged with medium or high confidence; otherwise it is minor (without a verdict the note
 *   is "unconfirmed: hero moved, tokens quiet").
 * - "same" under VISION_SAME_DEMOTE_MAX demotes; other unconfirmed boundaries keep their token changeType at low confidence.
 * - A "rebrand" whose identity rests on the logo alone is relabelled redesign/refresh unless vision says rebranded.
 * - ownership_change needs a non-provisional era whose next snapshot (in the era or after it) also scores far from
 *   the month before (token only); otherwise the verdict stays but suspectCapture is set and the token changeType kept. identity.previousOwner
 *   raises the confidence to medium when it agrees: no end, an end before the change, or a later end with no other
 *   detected change in between.
 */
export function settleBoundaries(input: ErasFile["eras"], ctx: { series: Pick<MonthBrand, "month" | "brand">[]; identity?: { previousOwner?: boolean; previousOwnerUntil?: string | null } | null; thresholds?: typeof THRESHOLDS }): { eras: ErasFile["eras"]; minor: ErasFile["minor"]; broken: BrokenMonth[]; sameAsBefore: string[] } {
  const T = ctx.thresholds ?? THRESHOLDS;
  const sameAsBefore: string[] = [];
  const eras = input.map((e) => ({ ...e, months: [...e.months] }));
  const months = [...ctx.series].sort((a, b) => a.month.localeCompare(b.month));
  const minor: ErasFile["minor"] = [];
  const broken: BrokenMonth[] = [];
  for (let i = eras.length - 1; i >= 1; i--) {
    const e = eras[i];
    const v = e.verdict?.verdict;
    /** Merge the era into its predecessor; `suspect` names the month to flag for a re-capture. */
    const demote = (note: string, suspect?: string) => {
      minor.push({ month: suspect ?? e.start, score: e.openingScore, changes: e.changes, note, openedBy: e.openedBy, ...(suspect ? { suspectCapture: true as const, boundary: e.start } : {}) });
      const prev = eras[i - 1];
      prev.end = e.end; prev.months = [...prev.months, ...e.months];
      eras.splice(i, 1);
    };
    if (v === "broken_capture") {
      // Demotions run from the last era back, so eras[i - 1].end is still the month just before this boundary.
      const side = brokenSide(e.verdict!);
      const month = side === "before" ? eras[i - 1].end : e.start;
      broken.push({ month, side, boundary: e.start, note: e.verdict!.note, suspectCapture: true });
      demote(`broken_capture, ${side} ${month}: ${e.verdict!.note}`, month);
      continue;
    }
    // A hero-opened boundary stands on an identity verdict, or on a redesigned layout: a new photo in the same
    // layout is a swap, a new page design behind unchanged tokens is a redesign era. The layout field is a model
    // judgement with imagery ignored and unmeasured on its own; it needs held-out verification (docs/overfit-audit.md,
    // protocol), so a low-confidence verdict cannot carry the boundary on it (#20).
    const layoutRedesigned = e.verdict?.layout === "redesigned" && e.verdict.confidence !== "low";
    if (e.openedBy === "hero" && v !== "rebranded" && v !== "different_site" && !layoutRedesigned) { demote(e.verdict ? `${v}, layout ${e.verdict.layout ?? "unknown"}, ${e.verdict.confidence} confidence: ${e.verdict.note}` : "unconfirmed: hero moved, tokens quiet"); continue; }
    if (v === "same" && e.openingScore < T.VISION_SAME_DEMOTE_MAX) { sameAsBefore.push(e.start); demote(`${v}: ${e.verdict!.note}`); continue; }
    const agree = v === "rebranded" || (v === "refreshed" && e.openingScore >= T.VISION_AGREE_MIN);
    e.confidence = !e.verdict ? "low" : agree && e.verdict.confidence === "high" ? "high" : agree ? "medium" : "low";
    const c = e.openingComponents;
    if (e.changeType === "rebrand" && c && c.logo >= 1 && c.type < 0.6 && c.primary < 0.5 && v !== "rebranded") e.changeType = classifyChange({ total: e.openingScore, components: { ...c, logo: 0 } });
    if (v === "different_site") {
      const idx = months.findIndex((s) => s.month === e.start);
      const before = idx > 0 ? months[idx - 1].brand : undefined;
      // the next snapshot after the change, in this era or the next: a new owner who rebrands within a quarter still
      // never returns to the old site, so a one-month era is judged against what follows it, not left unjudged
      const next = idx >= 0 ? months[idx + 1]?.brand : undefined;
      const persists = Boolean(!e.provisional && before && next && pairScore(before, next).total >= T.boundary * T.sustain);
      if (persists) {
        e.ownerChange = true; e.changeType = "ownership_change"; e.confidence = "low"; // raised below when identity agrees
      } else {
        e.suspectCapture = true;
      }
    }
  }
  // identity agrees with a detected owner change when it names a previous owner and either gives no end, ends before the
  // change, or ends after it with no later detected change in between: its handover month comes from sparse title
  // samples, so a change it dates late (Cursor: detected 2024-07, identity 2026-07) is still the one it saw.
  const id = ctx.identity, owners = eras.filter((e) => e.ownerChange);
  if (id?.previousOwner) for (const e of owners) {
    const until = id.previousOwnerUntil;
    const agree = !until || until < e.start || !owners.some((f) => f.start > e.start && f.start <= until);
    if (agree) e.confidence = "medium";
  }
  eras.forEach((e, i) => { e.id = i + 1; });
  return { eras, minor: minor.reverse(), broken: broken.reverse(), sameAsBefore };
}

/**
 * Who held the domain before, for settleBoundaries: the identity step's reading, or the web search's when there is none (a
 * throttled archive leaves no identity.json). The search knows only that there was an earlier owner, not until when.
 */
export function ownerEvidence<T extends { previousOwner?: boolean }>(identity: T | null | undefined, founded: { earlierOwner?: boolean } | null | undefined): T | { previousOwner: true } | null {
  return identity ?? (founded?.earlierOwner ? { previousOwner: true } : null);
}

/** How many times detection runs again after broken months were taken out (#21); the last run is final whatever its verdicts say. */
export const BROKEN_RERUNS = 2;

/**
 * Detect, judge and settle, with broken captures taken out of the series (#21). A broken month left in place is
 * the base the next months are scored against, so the change that persists after it never gets a boundary of its
 * own; taking it out compares the next good month with the last good base, and the gap shows up in `between`.
 * `judge` sets verdict and confirmation on eras[1..] in place; it runs again each round, so it should reuse what it
 * already decided for an unchanged pair. At most `maxReruns` re-runs; a month is never removed when fewer than two would remain.
 */
export async function detectWithoutBroken(
  series: MonthBrand[],
  judge: (eras: ErasFile["eras"], round: number) => Promise<void>,
  ctx: { identity?: { previousOwner?: boolean; previousOwnerUntil?: string | null } | null; maxReruns?: number; detect?: (s: MonthBrand[], noBase: ReadonlySet<string>) => ErasResult; thresholds?: typeof THRESHOLDS } = {},
): Promise<{ result: ErasResult; settled: ReturnType<typeof settleBoundaries>; series: MonthBrand[]; brokenMonths: BrokenMonth[]; noBase: string[]; rounds: number }> {
  const detect = ctx.detect ?? ((s: MonthBrand[], noBase: ReadonlySet<string>) => detectEras(s, undefined, undefined, { noBase }));
  const removed: BrokenMonth[] = [];
  // Months whose boundary the vision check judged "same": kept in the series but never the base on the next run.
  const noBase = new Set<string>();
  for (let round = 0; ; round++) {
    const gone = new Set(removed.map((b) => b.month));
    const kept = series.filter((m) => !gone.has(m.month));
    const result = detect(kept, noBase);
    const eras: ErasFile["eras"] = result.eras.map((e) => ({ ...e }));
    await judge(eras, round);
    const settled = settleBoundaries(eras, { series: kept, identity: ctx.identity, thresholds: ctx.thresholds });
    const fresh = settled.broken.filter((b, k, all) => all.findIndex((x) => x.month === b.month) === k);
    const freshSame = settled.sameAsBefore.filter((m) => !noBase.has(m));
    if ((!fresh.length && !freshSame.length) || round >= (ctx.maxReruns ?? BROKEN_RERUNS) || kept.length - fresh.length < 2) {
      return { result, settled, series: kept, brokenMonths: removed, noBase: [...noBase].sort(), rounds: round + 1 };
    }
    removed.push(...fresh);
    for (const m of freshSame) noBase.add(m);
  }
}

/**
 * The voice read, cached by its exact input (model, system prompt and copy), so a detect re-run reads the same voice
 * at no cost instead of asking again and getting a slightly different answer. `read` is injectable for tests.
 */
export async function readVoiceCached(dir: string, copy: ReturnType<typeof heroCopy>, read: typeof readVoice = readVoice, model = VOICE_MODEL): Promise<{ voice: Voice; usd: number; model: string; cached: boolean }> {
  const key = createHash("sha1").update(JSON.stringify([model, VOICE_SYSTEM, copy.headline, copy.subhead, copy.ctas])).digest("hex").slice(0, 20);
  const path = join(dir, `${key}.json`);
  const hit = await readJson<{ voice: Voice; model: string }>(path);
  if (hit?.voice) return { voice: hit.voice, usd: 0, model: hit.model, cached: true };
  const v = await read(copy, { model });
  await mkdir(dir, { recursive: true });
  await writeFile(path, JSON.stringify({ voice: v.voice, model, usd: v.usd, readAt: new Date().toISOString() }, null, 2));
  return { voice: v.voice, usd: v.usd, model, cached: false };
}

/** Identity of one screenshot, so a cached verdict is reused only for the pair it judged. */
const shotHash = (png: Buffer) => createHash("sha1").update(png).digest("hex").slice(0, 16);

export async function detectBrand(opts: DetectOptions): Promise<ErasFile> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const provider = opts.provider ?? "brandlore";
  const identity = await readJson<{ brandName: string; previousOwner?: boolean; previousOwnerUntil?: string | null }>(store.identityPath);
  const founded = await readJson<{ brandName?: string; earlierOwner?: boolean }>(join(store.root, "founded.json"));
  const copyOpts = { brand: realBrandName(identity?.brandName) ?? realBrandName(founded?.brandName) ?? undefined, host: target.host };
  // Months the snapshot stage rejected stay out of the series even when an older extraction of them exists (series.ts).
  const { series, logoSources, excluded } = await loadSeries(store, provider, copyOpts);
  if (excluded.length) log.info(`  kept out of the series, rejected by the snapshot stage: ${excluded.map((e) => `${e.month} (${e.reason})`).join(", ")}`);
  if (series.length < 2) throw new Error(`${target.host}: need at least two extracted months for provider ${provider}; run brandlore extract first`);
  const step = inferStep(series.map((s) => s.month));
  const cdx = await readJson<{ captures: Capture[] }>(store.cdxPath);
  let usd = 0; let calls = 0;
  /** Set on the first auth or quota error: no further model call is attempted this run (#104). */
  let apiStop: string | undefined;
  let confirmation: ErasFile["confirmation"] = { requested: 0, judged: 0, failed: 0 };
  let partial: true | undefined;
  /** Verdicts decided earlier in this run, by month pair, so a re-run after a broken month only asks about new pairs (#21). */
  const decided = new Map<string, Verdict>();
  const verdictModels = new Map<string, string>();
  const heroPath = (month: string) => join(store.monthDir(month), "hero.png");

  const judge = async (eras: ErasFile["eras"], round: number) => {
    confirmation = { requested: 0, judged: 0, failed: 0 };
    for (let i = 1; i < eras.length; i++) {
      const era = eras[i];
      const prev = eras[i - 1];
      confirmation.requested++;
      const pair = `${prev.end}>${era.start}`;
      // One cache file per screenshot pair, so the pair a re-run compares does not overwrite the first run's verdict
      // and both are reused next time; confirm/<start>.json is the older one-per-boundary file, read as a fallback.
      const cachePath = join(store.root, "confirm", `${era.start}.from-${prev.end}.json`);
      const known = decided.get(pair);
      type Cached = { verdict: Verdict; model: string; beforeMonth?: string; heroes?: string[] };
      const cached = known ? null : (await readJson<Cached>(cachePath)) ?? (await readJson<Cached>(join(store.root, "confirm", `${era.start}.json`)));
      const beforePng = known ? undefined : await readFile(heroPath(prev.end)).catch(() => undefined);
      const afterPng = known ? undefined : await readFile(heroPath(era.start)).catch(() => undefined);
      const heroes = beforePng && afterPng ? [shotHash(beforePng), shotHash(afterPng)] : undefined;
      // A cached verdict judged one pair of screenshots: once a removed broken month or a re-capture changed either
      // side it is asked again (#21). Caches written before the pair was recorded are trusted in the first round only.
      const samePair = cached?.heroes && heroes ? cached.heroes.join() === heroes.join() : cached?.beforeMonth ? cached.beforeMonth === prev.end : round === 0;
      if (known) {
        era.verdict = known; era.confirmation = { status: "ok", source: "cache" }; confirmation.judged++;
      } else if (cached?.verdict?.verdict && cached.verdict.layout && samePair) {
        // Verdicts cached before the layout field existed are asked again: the hero rule depends on it.
        era.verdict = cached.verdict; era.confirmation = { status: "ok", source: "cache" }; confirmation.judged++;
      } else if (!(opts.confirm ?? true)) {
        era.confirmation = { status: "skipped", reason: "--no-confirm" };
      } else if (apiStop) {
        era.confirmation = { status: "failed", reason: apiStop }; confirmation.failed++;
      } else {
        try {
          const before = beforePng ?? await readFile(heroPath(prev.end));
          const after = afterPng ?? await readFile(heroPath(era.start));
          const r = await confirmBoundary({ beforePng: before, afterPng: after, chips: era.changes, beforeMonth: prev.end, afterMonth: era.start, model: opts.model });
          usd += r.usd; calls++;
          era.verdict = r.verdict; era.confirmation = { status: "ok", source: "call" }; confirmation.judged++;
          verdictModels.set(pair, r.model);
          await mkdir(join(store.root, "confirm"), { recursive: true });
          await writeFile(cachePath, JSON.stringify({ verdict: r.verdict, model: r.model, beforeMonth: prev.end, heroes: [shotHash(before), shotHash(after)], chips: era.changes, score: era.openingScore, openedBy: era.openedBy, decidedAt: new Date().toISOString() }, null, 2));
        } catch (err) {
          const k = classifyApiError(err);
          era.confirmation = { status: "failed", reason: `${k.kind}: ${k.message}` }; confirmation.failed++;
          if (k.kind === "auth" || k.kind === "quota") { apiStop = `${k.kind}: ${k.message}`; partial = true; log.warn(`confirmation stopped at ${era.start} (${k.kind}): ${k.message}; the eras file is partial`); }
          else log.warn(`${era.start} confirm failed (${k.kind}): ${k.message}`);
        }
      }
      if (era.verdict) {
        decided.set(pair, era.verdict);
        era.pairSeen = { then: prev.end, now: era.start, thenReadable: (await monthAdmits(store, prev.end)).ok, nowReadable: (await monthAdmits(store, era.start)).ok };
        const model = verdictModels.get(pair) ?? cached?.model;
        if (model) { era.verdictModel = model; verdictModels.set(pair, model); }
      }
      log.info(`  ${prev.end} → ${era.start}  score ${era.openingScore.toFixed(2)} by ${era.openedBy ?? "?"}  ${era.changeType}${era.between ? ` (between ${era.between[0]} and ${era.between[1]})` : ""}  vision: ${era.verdict ? era.verdict.verdict : era.confirmation?.status ?? "none"}  ${era.changes.map((c) => `${c.component} ${c.before}→${c.after}`).join(", ")}`);
    }
  };

  const detect = (s: MonthBrand[], noBase: ReadonlySet<string>) => {
    const r = detectEras(s, undefined, undefined, { noBase });
    for (const e of r.eras) e.changes = relabelLogoChips(e.changes, logoSources);
    for (const t of r.transients) t.changes = relabelLogoChips(t.changes, logoSources);
    return r;
  };
  const run = await detectWithoutBroken(series, judge, { identity: ownerEvidence(identity, founded), detect });
  const { result, settled } = run;
  if (apiStop && confirmation.failed) partial = true;
  log.info(`${target.host}: ${run.series.length} months, ${result.eras.length} eras, ${result.transients.length} transient, ${result.repositionings.length} repositioning, dna ${result.dna.colors.length} colours ${result.dna.fonts.length} fonts`);
  if (run.noBase.length) log.info(`  months the vision check judged the same as the month before, kept off the base and detected again: ${run.noBase.join(", ")}`);
  if (run.brokenMonths.length) log.warn(`  broken captures taken out of the series and detected again (${run.rounds} runs): ${run.brokenMonths.map((b) => `${b.month} (${b.side} side of ${b.boundary})`).join(", ")}; re-capture them`);
  if (result.headlines.status === "unavailable") log.info(`  headlines unavailable (${result.headlines.reason}): no repositioning or campaign markers; voice reads subhead and buttons only`);
  for (const r of result.repositionings) log.info(`  repositioning ${r.month}: "${r.before.slice(0, 60)}" → "${r.after.slice(0, 60)}"`);

  // Insights and voice describe the eras that survived settling; a demoted era's read would be merged away.
  // Motion and icons are shown, never scored: attached after settling from the boundary pair each card shows (detect/signatures.ts).
  const eras = attachSignatureChanges(settled.eras, run.series);
  for (const e of eras) if (e.signatureChanges?.length) log.info(`  ${e.start} motion / icons (not scored): ${e.signatureChanges.map((c) => `${signatureFieldLabel(c.field)} ${c.before}→${c.after}`).join(", ")}`);
  const voiceBasis: ErasFile["eras"][number]["voiceBasis"] = result.headlines.status === "unavailable" ? "subhead_ctas" : "headline";
  for (const era of eras) {
    const month = era.start;
    const html = await readFile(join(store.monthDir(month), "page.html"), "utf8").catch(() => "");
    const raw = (await readJson<{ dembrandt?: DembrandtResult }>(store.rawPath("brandlore", month)))?.dembrandt
      ?? (await readJson<{ dembrandt?: DembrandtResult }>(store.rawPath("brandlore", series.find((s) => s.month === month)?.reusedFrom ?? "")))?.dembrandt;
    const styleIndex = await readJson<{ bytes?: number }[]>(join(store.monthDir(month), "styles", "index.json"));
    const fullJpeg = await readFile(join(store.monthDir(month), "full.jpg")).catch(() => undefined);
    const heroPng = await readFile(heroPath(month)).catch(() => undefined);
    if ((opts.insights ?? true) && html) era.insights = buildInsights({ html, brand: era.representative, raw, captures: cdx?.captures, month, styleIndex: styleIndex ?? undefined, ownBrand: identity?.brandName, fullJpeg, heroPng });
    if ((opts.voice ?? true) && html && !apiStop) {
      const copy = heroCopy(html, copyOpts);
      try {
        const v = await readVoiceCached(join(store.root, "voice"), voiceBasis === "headline" ? copy : { ...copy, headline: "" });
        era.voice = v.voice; era.voiceBasis = voiceBasis; era.voiceModel = v.model;
        if (!v.cached) { usd += v.usd; calls++; }
      } catch (err) {
        const k = classifyApiError(err);
        log.warn(`${month} voice skipped (${k.kind}): ${k.message}`);
        if (k.kind === "auth" || k.kind === "quota") apiStop = `${k.kind}: ${k.message}`;
      }
    }
    if (era.insights && era.voice) era.insights.audience = audienceFromVoice(era.insights.audience, era.voice);
  }

  for (let i = 1; i < eras.length; i++) {
    const a = eras[i - 1].voice, b = eras[i].voice;
    if (a && b) {
      const sa = new Set(a.tone.map((t) => t.toLowerCase())), sb = new Set(b.tone.map((t) => t.toLowerCase()));
      let inter = 0; for (const t of sa) if (sb.has(t)) inter++;
      // An escape value on either side is no evidence of a change (#105).
      const known = (x: string, y: string) => !VOICE_ESCAPES.has(x) && !VOICE_ESCAPES.has(y);
      eras[i].voiceDrift = { toneOverlap: +(inter / (sa.size + sb.size - inter || 1)).toFixed(2), audienceChanged: known(a.audience, b.audience) && a.audience !== b.audience, categoryChanged: a.category_phrase.toLowerCase() !== b.category_phrase.toLowerCase(), personChanged: known(a.person, b.person) && a.person !== b.person };
    }
  }

  if (settled.minor.length) log.info(`  demoted ${settled.minor.length} boundar${settled.minor.length === 1 ? "y" : "ies"} without vision support: ${settled.minor.map((m) => `${m.month} (${m.note.split(":")[0]})`).join(", ")}`);
  for (const e of eras) if (e.suspectCapture) log.warn(`  ${e.start}: vision said different_site but the change does not persist; flagged suspectCapture, re-capture before believing it`);
  const lastMonth = run.series[run.series.length - 1].month;
  const file: ErasFile = { host: target.host, provider, detectedAt: new Date().toISOString(), step, weights: WEIGHTS, ...result, eras, cadence: cadence(eras, lastMonth), minor: settled.minor, brokenMonths: run.brokenMonths, noBase: run.noBase, excludedMonths: excluded, confirmation, ...(partial ? { partial: true as const } : {}), cost: { usd: +usd.toFixed(4), calls } };
  await writeFile(join(store.root, provider === "brandlore" ? "eras.json" : `eras.${provider}.json`), JSON.stringify(file, null, 2));
  log.info(`wrote ${provider === "brandlore" ? "eras.json" : `eras.${provider}.json`}: ${eras.length} eras, ${result.transients.length} transients, confirmation ${confirmation.judged}/${confirmation.requested} judged${confirmation.failed ? `, ${confirmation.failed} failed` : ""}${partial ? " (partial)" : ""}, $${usd.toFixed(3)} in ${calls} calls`);
  return file;
}

export async function evalBrands(opts: { urls: string[]; out?: string; provider?: ProviderName; labelsDir?: string }): Promise<BrandScore[]> {
  const rows: BrandScore[] = [];
  for (const url of opts.urls) {
    const target = normaliseTarget(url);
    const store = new BrandStore(join(opts.out ?? "data", target.slug));
    const provider = opts.provider ?? "brandlore";
    const file = await readJson<ErasFile>(join(store.root, provider === "brandlore" ? "eras.json" : `eras.${provider}.json`));
    const labels = await readJson<Labels>(join(opts.labelsDir ?? "eval/labels", `${target.host}.json`));
    if (!file) { log.warn(`${target.host}: no eras file for ${provider}; run brandlore detect`); continue; }
    if (!labels) { log.warn(`${target.host}: no labels at eval/labels/${target.host}.json`); continue; }
    if (file.partial) log.warn(`${target.host}: eras file is partial (confirmation stopped early); scores reflect unconfirmed boundaries`);
    rows.push(scoreBrand(target.host, provider, file.eras, labels, STEP_MONTHS[file.step]));
  }
  for (const line of formatScoreboard(rows)) log.info(line);
  await mkdir(join(opts.out ?? "data", "eval"), { recursive: true });
  await writeFile(join(opts.out ?? "data", "eval", `scoreboard.${opts.provider ?? "brandlore"}.json`), JSON.stringify({ scoredAt: new Date().toISOString(), rows }, null, 2));
  return rows;
}

/** Agreement of the stored style class with the hand labels per era, and with Taste's class where a reference month exists. */
export async function evalStyle(opts: { urls: string[]; out?: string; labelsDir?: string }): Promise<StyleEraRow[]> {
  const rows: StyleEraRow[] = [];
  const taste: string[] = [];
  for (const url of opts.urls) {
    const target = normaliseTarget(url);
    const store = new BrandStore(join(opts.out ?? "data", target.slug));
    const labels = await readJson<{ eras?: StyleLabelEra[] }>(join(opts.labelsDir ?? "eval/labels", `${target.host}.json`));
    if (!labels?.eras?.some((e) => e.style)) { log.warn(`${target.host}: no style labels (eras[].style) in eval/labels/${target.host}.json`); continue; }
    const files = (await readdir(store.extractDir("brandlore")).catch(() => [] as string[])).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort();
    const months: { month: string; style: BrandSystem["style"] }[] = [];
    for (const f of files) {
      const rec = await readJson<MonthExtraction>(join(store.extractDir("brandlore"), f));
      if (rec?.status === "ok" && rec.brand) months.push({ month: rec.month, style: rec.brand.style });
    }
    for (const era of labels.eras) { const row = scoreStyleEra(target.host, era, months); if (row) rows.push(row); }
    const tasteFiles = (await readdir(store.extractDir("taste")).catch(() => [] as string[])).filter((f) => /^\d{4}-\d{2}\.json$/.test(f));
    for (const f of tasteFiles) {
      const t = await readJson<MonthExtraction>(join(store.extractDir("taste"), f));
      const ours = months.find((m) => m.month === t?.month);
      if (t?.brand?.style.primary && ours) taste.push(`${target.host} ${t.month}: ours ${ours.style.primary}, taste ${t.brand.style.primary}${ours.style.primary === t.brand.style.primary ? " ✓" : ""}`);
    }
  }
  for (const line of formatStyleBoard(rows)) log.info(line);
  for (const line of taste) log.info(line);
  await mkdir(join(opts.out ?? "data", "eval"), { recursive: true });
  await writeFile(join(opts.out ?? "data", "eval", "style.json"), JSON.stringify({ scoredAt: new Date().toISOString(), rows, taste }, null, 2));
  return rows;
}

export async function listBrandUrls(out = "data"): Promise<string[]> {
  const dirs = await readdir(out).catch(() => [] as string[]);
  const urls: string[] = [];
  for (const d of dirs) if (await readJson(join(out, d, "eras.json"))) urls.push(`https://${d}`);
  return urls;
}
