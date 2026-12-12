/**
 * The extracted series detection runs on, shared by detect and the history file. A month whose snapshot the ingest
 * stage rejected (meta.json status other than ok: an error page, a blank page, a bot wall) is kept out even when an
 * older extraction of it exists, so tokens read from an error page never shape an era. A month with no meta.json
 * (older caches) is kept: there is nothing to say it was rejected.
 */
import { isArchiveStylesheet } from "../extract/pagecss.js";
import { lostItsStyles } from "../ingest/checks.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrandStore } from "../ingest/store.js";
import type { MonthExtraction } from "../extract/schema.js";
import { readLogoMeta, logoHash } from "./logo.js";
import { heroCopy } from "./voice.js";
import type { MonthBrand } from "./eras.js";

export interface ExcludedMonth { month: string; reason: string }

export interface LoadedSeries {
  series: MonthBrand[];
  /** Logo file → its normalised source, for relabelling logo chips. */
  logoSources: Map<string, string>;
  /** Extracted months kept out of the series, with the snapshot's own status reason. */
  excluded: ExcludedMonth[];
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path, "utf8")) as T; } catch { return undefined; }
}

/**
 * Whether a snapshot admits its month to the series: ok, or no status recorded, and not a page that lost most of its
 * stylesheets. An unstyled page reads as another site: it opened false eras and a false change of owner, which cut the
 * brand's real history (2026-12-12). Pure, for tests.
 */
export function snapshotAdmits(meta: { status?: string; reason?: string; attempts?: { result: string; facts?: Parameters<typeof lostItsStyles>[0] }[] } | null | undefined, storedArchiveSheets = 0): { ok: boolean; reason?: string } {
  if (!meta || !meta.status) return { ok: true };
  if (meta.status === "ok") {
    const facts = [...(meta.attempts ?? [])].reverse().find((a) => a.result === "ok")?.facts;
    return lostItsStyles(facts, storedArchiveSheets) ? { ok: false, reason: `damaged: ${facts!.cssFailed} of its stylesheets failed` } : { ok: true };
  }
  return { ok: false, reason: meta.reason ? `${meta.status}: ${meta.reason}` : meta.status };
}

/** How many of the archive's own sheets a month stored, for records that counted them as the page's. */
export async function storedArchiveSheets(monthDir: string): Promise<number> {
  return ((await readJson<{ url?: string }[]>(join(monthDir, "styles", "index.json"))) ?? []).filter((s) => isArchiveStylesheet(s.url)).length;
}

/** snapshotAdmits for a month on disk. */
export async function monthAdmits(store: BrandStore, month: string): Promise<{ ok: boolean; reason?: string }> {
  return snapshotAdmits(await store.readMeta(month), await storedArchiveSheets(store.monthDir(month)));
}

export async function loadSeries(store: BrandStore, provider: string, opts: { brand?: string; host: string; months?: readonly string[] }): Promise<LoadedSeries> {
  const { readdir } = await import("node:fs/promises");
  const files = opts.months
    ? opts.months.map((m) => `${m}.json`)
    : (await readdir(store.extractDir(provider)).catch(() => [] as string[])).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort();
  const fps = (await readJson<Record<string, { heroHash: string }>>(store.fingerprintsPath)) ?? {};
  const copyOpts = { brand: opts.brand, host: opts.host };
  const series: MonthBrand[] = [];
  const excluded: ExcludedMonth[] = [];
  const logoHashes = new Map<string, string>();
  const logoSources = new Map<string, string>();
  for (const f of files) {
    const rec = await readJson<MonthExtraction>(join(store.extractDir(provider), f));
    if (rec?.status !== "ok" || !rec.brand) continue;
    const admits = await monthAdmits(store, rec.month);
    if (!admits.ok) { excluded.push({ month: rec.month, reason: admits.reason ?? "rejected" }); continue; }
    let logo: MonthBrand["logo"];
    const meta = readLogoMeta(rec.brand.logo);
    if (meta && rec.brand.logo) {
      const file = rec.brand.logo.file;
      let lh = logoHashes.get(file);
      if (!lh) { try { lh = logoHash(await readFile(join(store.extractDir(provider), file)), rec.brand.logo.format); logoHashes.set(file, lh); } catch { /* missing file: identity unknown this month */ } }
      if (lh) logo = { tier: meta.tier, hash: lh, source: meta.source };
      if (meta.source) logoSources.set(file, meta.source);
    }
    const html = await readFile(join(store.monthDir(rec.month), "page.html"), "utf8").catch(() => "");
    series.push({ month: rec.month, brand: rec.brand, heroHash: rec.fingerprint?.heroHash ?? fps[rec.month]?.heroHash, logo, headline: html ? heroCopy(html, copyOpts).headline : undefined, reusedFrom: rec.source.kind === "reused" ? rec.source.from : undefined });
  }
  return { series, logoSources, excluded };
}
