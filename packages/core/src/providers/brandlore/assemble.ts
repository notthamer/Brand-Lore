/**
 * The one build order for our brand record (#3). A fresh extract and `extract --renormalise` both call
 * assembleBrand, so a new brand runs the code path the development brands were tuned and scored on:
 * normalise the page's reading, attach the logo and favicon, enrich (typography, features, accent by area, the
 * style class, with the model's textures when the style pass ran), then apply the style pass. Applying the style
 * before a second enrich (the old fresh order) let the role swaps move the accent and features, and a record
 * then disagreed with its own rebuild on 91 of 128 months.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrandSystem, Degradation } from "../../extract/schema.js";
import { ICON_PROBE_VERSION, MOTION_PROBE_VERSION, type IconProbe, type MotionProbe, type RenderFacts } from "../../ingest/types.js";
import { log } from "../../util/log.js";
import type { StyleIndexEntry } from "./bundle.js";
import { logoMeta, normaliseReading, themeColorFromHtml, type BrandRecord, type PageReading, type FaviconRecord, type LogoRecord, type NormaliseHints } from "./reading.js";
import { enrich } from "./enrich.js";
import { applyStyle, type StyleResult } from "./style.js";

/** What the brandlore provider caches per run month in raw/brandlore/<month>.json. */
export interface BrandLoreRaw {
  reading?: PageReading;
  /** The same, under the name it had before December 2026. */
  dembrandt?: PageReading;
  /** The style pass answer, or why there is none (the month is then degraded, #8). */
  style?: StyleResult | { error: string };
  bundle?: { inlined: number; dropped: number; cssBytes: number };
}

/** The cached reading of the page, whichever reader took it. */
export const cachedReading = (raw: BrandLoreRaw | null | undefined): PageReading | undefined => raw?.reading ?? raw?.dembrandt;

/** The cached style answer when it is one. */
export function cachedStyle(raw: BrandLoreRaw | undefined): StyleResult | undefined {
  return raw?.style && !("error" in raw.style) ? raw.style : undefined;
}

/** meta.json as the build reads it: every field optional, since old metas lack some and a hand-written one may lack more. */
export interface CaptureMeta { viewport?: { width?: number; height?: number }; picked?: { timestamp?: string }; attempts?: CaptureAttempt[] }
export interface CaptureAttempt { timestamp?: string; result?: string; facts?: Partial<RenderFacts> }

/**
 * The render that passed: two candidates can resolve to the same capture (#14), and a broken render of it carries
 * its own facts. Without a picked timestamp (old metas) the last ok attempt, else the last one. Shared by every
 * reader of attempt facts, so the hints and the probes always come from the same render.
 */
export function pickedAttempt(meta: CaptureMeta): CaptureAttempt | undefined {
  const attempts = Array.isArray(meta.attempts) ? meta.attempts : [];
  const ts = meta.picked?.timestamp;
  let lastOk: CaptureAttempt | undefined;
  for (const a of attempts) if (a.result === "ok") lastOk = a;
  return ts ? attempts.find((a) => a.result === "ok" && a.timestamp === ts) : lastOk ?? attempts.at(-1);
}

async function readCaptureMeta(snapshotDir: string): Promise<CaptureMeta | undefined> {
  try { return JSON.parse(await readFile(join(snapshotDir, "meta.json"), "utf8")) as CaptureMeta; } catch { return undefined; }
}

function hintsFromMeta(meta: CaptureMeta | undefined): NormaliseHints {
  if (!meta) return {};
  const picked = pickedAttempt(meta);
  return { cta: picked?.facts?.ctaProbe, ctaCandidates: picked?.facts?.ctaCandidates, buttonRadii: picked?.facts?.buttonRadii, viewportHeight: meta.viewport?.height };
}

/** The renderer probes of the picked attempt. Absent on months rendered before them, and on a probe of a shape version this build does not know (read as not measured). */
export interface CaptureProbes { motion?: MotionProbe; icons?: IconProbe }

function probesFromMeta(meta: CaptureMeta | undefined): CaptureProbes {
  const facts = meta ? pickedAttempt(meta)?.facts : undefined;
  const motion = facts?.motionProbe?.version === MOTION_PROBE_VERSION ? facts.motionProbe : undefined;
  const icons = facts?.iconProbe?.version === ICON_PROBE_VERSION ? facts.iconProbe : undefined;
  return { ...(motion ? { motion } : {}), ...(icons ? { icons } : {}) };
}

/**
 * What Stage 1 measured for this month, from the picked attempt: the CTA candidates (`facts.ctaCandidates`, newer
 * captures), the old single probe (`facts.ctaProbe`, used when candidates are absent), the button radius
 * distribution and the viewport height. The theme-color comes from the page HTML and is added by assembleBrand.
 */
export async function captureHints(snapshotDir: string): Promise<NormaliseHints> {
  return hintsFromMeta(await readCaptureMeta(snapshotDir));
}

/** facts.motionProbe and facts.iconProbe of the picked attempt (pickedAttempt), from the month's meta.json. */
export async function captureProbes(snapshotDir: string): Promise<CaptureProbes> {
  return probesFromMeta(await readCaptureMeta(snapshotDir));
}

/** The stored Stage 1 snapshot as the build reads it: page.html, the stylesheets in index order, hero.png and the capture hints. */
export interface SnapshotInputs {
  html: string;
  index: StyleIndexEntry[];
  /** Stylesheet text by file name; a file the index names but the disk lacks reads as "". */
  cssByFile: Map<string, string>;
  /** The stylesheets in index order. */
  css: string[];
  heroPng?: Buffer;
  hints: NormaliseHints;
  /** The renderer probes of the picked attempt; empty on months rendered before them. */
  probes: CaptureProbes;
}

export async function readSnapshotInputs(dir: string, month: string): Promise<SnapshotInputs> {
  const html = await readFile(join(dir, "page.html"), "utf8").catch(() => "");
  let index: StyleIndexEntry[] = [];
  try { index = JSON.parse(await readFile(join(dir, "styles", "index.json"), "utf8")) as StyleIndexEntry[]; } catch { /* no styles */ }
  const cssByFile = new Map<string, string>();
  for (const e of index) {
    if (cssByFile.has(e.file)) continue;
    try { cssByFile.set(e.file, await readFile(join(dir, "styles", e.file), "utf8")); } catch (err) { log.warn(`${month} missing stored stylesheet ${e.file}: ${(err as Error).message}`); cssByFile.set(e.file, ""); }
  }
  const heroPng = await readFile(join(dir, "hero.png")).catch(() => undefined);
  const meta = await readCaptureMeta(dir);
  return { html, index, cssByFile, css: index.map((e) => cssByFile.get(e.file) ?? ""), heroPng, hints: hintsFromMeta(meta), probes: probesFromMeta(meta) };
}

export interface BrandInputs {
  reading: PageReading;
  /** index and probes are optional so a hand-built snapshot (tests) still assembles; readSnapshotInputs always sets them. */
  snapshot: Pick<SnapshotInputs, "html" | "css" | "heroPng" | "hints"> & Partial<Pick<SnapshotInputs, "index" | "probes">>;
  logo?: LogoRecord;
  favicon?: FaviconRecord;
}

/**
 * The brand record from the page's reading and the snapshot, in the one order (#3). Without a style answer it is
 * the brand the style pass is shown; with one, the final record. Pure.
 */
export function assembleBrand(input: BrandInputs, style?: StyleResult): BrandRecord {
  const s = input.snapshot;
  const normalised: BrandRecord = {
    ...normaliseReading(input.reading, { ...s.hints, themeColor: themeColorFromHtml(s.html) }),
    ...(input.logo ? { logo: input.logo } : {}),
    ...(input.favicon ? { favicon: input.favicon } : {}),
  };
  const enriched = enrich(normalised, input.reading, { css: s.css, index: s.index, html: s.html, heroPng: s.heroPng, probes: s.probes, modelTextures: style?.textures }).brand;
  return style ? applyStyle(enriched, style) : enriched;
}

/**
 * The logo and favicon a rebuild from the cache keeps: the files stay as written; the logo gains the tier and
 * source from the cached output, and a file that was really a favicon (the reading has no logo that month)
 * moves from brand.logo to brand.favicon.
 */
export function cachedLogoRecords(previous: BrandSystem | undefined, reading: PageReading): { logo?: LogoRecord; favicon?: FaviconRecord } {
  const old = previous as BrandRecord | undefined;
  const meta = logoMeta(reading);
  const logo = old?.logo && meta ? { ...old.logo, tier: meta.tier, ...(meta.source ? { source: meta.source } : {}) } : undefined;
  const favicon = old?.favicon ?? (old?.logo && !meta ? { file: old.logo.file, format: old.logo.format } : undefined);
  return { ...(logo ? { logo } : {}), ...(favicon ? { favicon } : {}) };
}

/** The style Degradation a cached raw implies when the record carries none (records written before #8). */
export function degradationFromRaw(raw: BrandLoreRaw): Degradation | undefined {
  if (cachedStyle(raw)) return undefined;
  if (raw.style && "error" in raw.style) return { step: "style", reason: raw.style.error, tries: 0 };
  return { step: "style", reason: "no style pass in the cached output", tries: 0 };
}
