/**
 * A synthetic, brand-neutral cache for the history assembler (host example.test): two eras, one boundary, one gap
 * month inside the first era's span, quarterly sampling. Shared by test/history.test.ts and the committed fixture.
 */
import { cadence, detectEras, type MonthBrand } from "../../src/detect/eras.js";
import { WEIGHTS } from "../../src/detect/score.js";
import type { ErasFile } from "../../src/detect/run.js";
import type { BrandSystem } from "../../src/extract/schema.js";
import type { Identity, SnapshotMeta } from "../../src/ingest/types.js";
import type { HistoryInputs } from "../../src/history/assemble.js";
import type { MonthInput } from "../../src/history/months.js";

export const MODEL = "claude-test-model";

export const brand = (o: Partial<{ primary: string; accent: string; cta: string; surface: string; text: string; heading: string; evidence: Record<string, string> }> = {}): BrandSystem => ({
  colors: { primary: o.primary ?? "#C2410C", cta: o.cta ?? o.primary ?? "#C2410C", accent: o.accent ?? o.primary ?? "#C2410C", surface: o.surface ?? "#FFFFFF", text: o.text ?? "#1F2937", palette: [{ hex: o.primary ?? "#C2410C", share: 0.4 }, { hex: o.surface ?? "#FFFFFF", share: 0.5 }, { hex: o.text ?? "#1F2937", share: 0.1 }] },
  type: { heading: { family: o.heading ?? "Alpha Grotesk" }, body: { family: o.heading ?? "Alpha Grotesk" } },
  shape: { radius: "small", radiusPx: 4 }, elevation: { shadowDepth: 2, shadowLevels: 3 },
  style: { primary: "Minimalism", keywords: ["calm"], textures: ["flat"] },
  evidence: o.evidence ?? { primary: "chromatic: most used chromatic palette colour", text: "chromatic: x", text_llm: "swapped #000000 -> #1F2937: the body text is a dark slate" },
});

export const ts = (month: string) => `${month.replace("-", "")}15120000`;
export const okMeta = (month: string): SnapshotMeta => ({
  month, status: "ok", picked: { timestamp: ts(month), digest: `D${month}`, archiveUrl: `https://web.archive.org/web/${ts(month)}if_/https://example.test/` },
  attempts: [{ timestamp: ts(month), digest: `D${month}`, archiveUrl: "", result: "ok", ms: 1, facts: { finalUrl: "", title: "", bodyTextSample: "", visibleTextLength: 400, stylesheetLinks: 2, cssOk: 2, cssFailed: 0, bodyFontFamily: "x", uniformFraction: 0.2 } }],
  viewport: { width: 1440, height: 900 }, renderedAt: "2026-01-02T00:00:00.000Z",
});
const gapMeta = (month: string, reason: SnapshotMeta["reason"]): SnapshotMeta => ({
  month, status: "gap", reason, attempts: [{ timestamp: ts(month), digest: `D${month}`, archiveUrl: "", result: "broken", reason, ms: 1 }],
  viewport: { width: 1440, height: 900 }, renderedAt: "2026-01-02T00:00:00.000Z",
});

const headlineOf = (m: string) => (m < "2021-04" ? "Make small things well" : "Make small things well for everyone");

export const OLD = brand();
export const NEW = brand({ primary: "#1D4ED8", heading: "Beta Serif" });
export const GAP_MONTH = "2020-07";

export interface SyntheticOptions {
  identity?: Partial<Identity>;
  /** The tokens of each month (default OLD before 2021-04, NEW from it). */
  brandOf?: (month: string) => BrandSystem;
  /** Months detection may not use as the base (eras.json noBase). */
  noBase?: string[];
  /** Edit detection's eras after the synthetic verdicts are set (a suspect start, a different verdict). */
  eras?: (eras: ErasFile["eras"]) => ErasFile["eras"];
}

const heroOf = (m: string) => (m < "2021-04" ? "0000000000000000" : "ffffffffffffffff");

/** Quarterly months 2020-01..2022-10, the first era up to 2021-01, a blank-page gap at 2020-07. */
export function syntheticInputs(over: SyntheticOptions = {}): HistoryInputs {
  const all = ["2020-01", "2020-04", "2020-07", "2020-10", "2021-01", "2021-04", "2021-07", "2021-10", "2022-01", "2022-04", "2022-07", "2022-10"];
  const brandOf = over.brandOf ?? ((m: string) => (m < "2021-04" ? OLD : NEW));
  const series: MonthBrand[] = all.filter((m) => m !== GAP_MONTH).map((m) => ({ month: m, brand: brandOf(m), heroHash: heroOf(m), headline: headlineOf(m) }));
  const r = detectEras(series, undefined, undefined, { noBase: new Set(over.noBase ?? []) });
  const eras = r.eras.map((e, i) => (i === 0 ? { ...e } : {
    ...e, confidence: "high" as const,
    verdict: { verdict: "rebranded" as const, layout: "redesigned" as const, changes: ["new face and colour"], confidence: "high" as const, imagery: "typographic" as const, note: "A new face and a blue primary." },
    verdictModel: MODEL, confirmation: { status: "ok" as const, source: "cache" as const },
    pairSeen: { then: e.prevMonth!, now: e.start, thenReadable: true, nowReadable: true },
  })).map((e) => ({ ...e, voice: { tone: ["plain", "calm"], person: "you" as const, sentence_length: "short" as const, jargon: "low" as const, cta_verb: "start", category_phrase: "small tools", audience: "smb" as const, one_line: "Short and plain." }, voiceBasis: "headline" as const, voiceModel: MODEL }));
  const settled = over.eras ? over.eras(eras) : eras;
  const file: ErasFile = {
    host: "example.test", provider: "brandlore", detectedAt: "2026-01-03T00:00:00.000Z", step: "quarterly", weights: WEIGHTS,
    ...r, eras: settled, cadence: cadence(settled, "2022-10"), minor: [], brokenMonths: [], noBase: [...(over.noBase ?? [])], excludedMonths: [{ month: GAP_MONTH, reason: "gap: blank_page" }],
    confirmation: { requested: 1, judged: 1, failed: 0 }, cost: { usd: 0, calls: 0 },
  };
  const months: MonthInput[] = all.map((m) => ({
    month: m,
    meta: m === GAP_MONTH ? gapMeta(m, "blank_page") : okMeta(m),
    styleIndex: [{ url: `https://web.archive.org/web/${ts(m)}cs_/https://example.test/a.css`, status: 200 }],
    extraction: m === GAP_MONTH ? null : { kind: m === "2020-04" ? "reused" : "run", ...(m === "2020-04" ? { from: "2020-01" } : {}), model: MODEL, brand: brandOf(m) },
    logo: null,
    heroHash: heroOf(m),
    hasReference: false,
    files: { hero: m !== GAP_MONTH, full: m !== GAP_MONTH },
    ...(m !== GAP_MONTH ? { fullHeight: 3200 } : {}),
  }));
  const identity: Identity = {
    brandName: "Example", foundedYear: 2015, foundedSource: "unverified_model", startMonth: "2019-10", startReason: "The current site first appears in 2019-10 &amp; stays.",
    confidence: "medium", previousOwner: true, previousOwnerUntil: "2018-06", ownerChangeEvidence: "different_brand_name", previousDomain: null, lastSeen: "2022-10",
    sparse: false, foundedConflict: false, model: "claude-identity-model", decidedAt: "2026-01-01T00:00:00.000Z",
    evidence: { latest: { month: "2022-10", title: "Example", description: "" }, gaps: [], timeline: [{ month: "2017-03", title: "Old Parts &amp; Spares" }, { month: "2022-10", title: "Example" }], captureMonths: 20 },
    ...over.identity,
  };
  return {
    host: "example.test", url: "https://example.test/", provider: "brandlore",
    generatedAt: "2026-01-04T00:00:00.000Z", coreVersion: "0.0.0-test", inputsHash: "synthetic",
    eras: file, identity,
    ingest: { from: "2020-01", to: "2022-10", step: "quarterly" },
    cdx: { fetchedAt: "2026-01-01T00:00:00.000Z", captures: all.map((m) => ({ timestamp: ts(m), original: "https://example.test/", digest: `D${m}`, status: 200 })) },
    history: { fetchedAt: "2026-01-01T00:00:00.000Z", captures: [{ timestamp: "20170310000000", original: "http://example.test/", digest: "OLD" }, ...all.map((m) => ({ timestamp: ts(m), original: "https://example.test/", digest: `D${m}` }))] },
    first: { capture: { timestamp: "20170310000000", original: "http://example.test/", digest: "OLD" } },
    months, series, logoSources: new Map(),
    copy: all.filter((m) => m !== GAP_MONTH).map((m) => ({ month: m, headline: headlineOf(m), subhead: "One line under it", title: "Make small things | Example" })),
    confirm: [], referenceAgreement: null,
  };
}
