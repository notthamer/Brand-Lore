/**
 * More of the site, step 3: what the readings say, by rule (no model). For each reading: the page's title, the line
 * it leads with and the prices written on it. For each page: when the archive first and last kept it. And the pages
 * that first appeared, by month. Written to <out>/<host>/site/facts.json, the one file the book's build reads.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Capture, SnapshotMeta } from "../ingest/types.js";
import { rawTextOf, titleOf } from "../ingest/precheck.js";
import { heroCopy } from "../detect/voice.js";
import { seenFromHistory, type PageKind } from "./discover.js";
import type { PagesFile } from "./run.js";
import type { Reading, ReadingsFile } from "./read.js";

export const SITE_FACTS_VERSION = "site-facts.v0";
/** Prices kept per reading at most, in the order written. */
export const MAX_PRICES = 8;

const SYMBOL = "(?:US\\$|A\\$|C\\$|[$€£¥₹₩])";
const CODE = "(?:USD|EUR|GBP|JPY|CAD|AUD|INR)";
const AMOUNT = "(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)";
const UNIT = "(?:user|seat|member|editor|person|month|mo|year|yr|week|day|hour|request|token|gb)s?\\b";
const PERIOD = `(?:\\s*(?:\\/|per\\b|a\\b|each\\b)\\s*${UNIT}(?:\\s*(?:\\/|per\\b|a\\b)\\s*${UNIT})?)`;
const PRICE = new RegExp(`(?:${SYMBOL}\\s?${AMOUNT}(?:[kKmM]\\b)?|(?<![\\d.,])${AMOUNT}\\s?${CODE}\\b|\\b${CODE}\\s?${AMOUNT})${PERIOD}?`, "gi");

/**
 * The prices written on a page, as written, each once, in order: a currency sign or code with an amount, and the
 * period right after it when there is one ("$16 per user/month"). A bare number is never a price; neither is a year.
 */
export function pricesIn(text: string, max = MAX_PRICES): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const m of text.matchAll(PRICE)) {
    const s = m[0].replace(/\s+/g, " ").trim();
    const k = s.toLowerCase().replace(/\s/g, "");
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export interface ReadingFacts extends Reading { archiveUrl?: string; title?: string; headline?: string; prices?: string[] }
export interface PageFacts {
  key: string; path: string; label: string; kind: PageKind;
  /** When the archive first and last kept the page itself, across all time; null when it never did. */
  firstSeen: string | null; lastSeen: string | null; months: number;
  readings: ReadingFacts[];
}
export interface Appeared { path: string; label: string; kind: PageKind; month: string }
export interface FactsFile {
  schemaVersion: typeof SITE_FACTS_VERSION;
  host: string; at: string; every: ReadingsFile["every"];
  eras: ReadingsFile["eras"];
  pages: PageFacts[];
  /** Every suggested page by the month the archive first kept it: the site's pages in the order they arrived. */
  appeared: Appeared[];
}

/** What one stored page says: its title, its lead line and its prices. Pure. */
export function pageSays(html: string, host: string): { title?: string; headline?: string; prices?: string[] } {
  const title = titleOf(html), headline = heroCopy(html, { host }).headline.replace(/\s+/g, " ").trim(), prices = pricesIn(rawTextOf(html));
  return { ...(title ? { title: title.slice(0, 160) } : {}), ...(headline ? { headline: headline.slice(0, 200) } : {}), ...(prices.length ? { prices } : {}) };
}

/** The pages in the order the archive first kept them, each once. */
export function appearedFrom(pages: readonly { path: string; label: string; kind: PageKind; firstSeen: string | null }[]): Appeared[] {
  const seen = new Set<string>(), out: Appeared[] = [];
  for (const p of pages) {
    if (!p.firstSeen || seen.has(p.path)) continue;
    seen.add(p.path);
    out.push({ path: p.path, label: p.label, kind: p.kind, month: p.firstSeen });
  }
  return out.sort((a, b) => a.month.localeCompare(b.month) || a.path.localeCompare(b.path));
}

const readJson = async <T>(path: string): Promise<T | null> => { try { return JSON.parse(await readFile(path, "utf8")) as T; } catch { return null; } };

/** Build site/facts.json from site/readings.json, site/pages.json and the stored pages. Null when nothing was read yet. */
export async function writeFacts(siteDir: string, host: string, now: Date = new Date()): Promise<FactsFile | null> {
  const readings = await readJson<ReadingsFile>(join(siteDir, "readings.json"));
  if (!readings) return null;
  const offer = await readJson<PagesFile>(join(siteDir, "pages.json"));
  const pages: PageFacts[] = [];
  for (const p of readings.pages) {
    const suggested = offer?.suggested.find((s) => s.key === p.key);
    let seen = suggested ? { firstSeen: suggested.firstSeen as string | null, lastSeen: suggested.lastSeen as string | null, months: suggested.months } : null;
    if (!seen) {
      // a page the person typed: its month index when the suggest step fetched one, else the window's own captures
      const rows = (await readJson<{ captures: Capture[] }>(join(siteDir, p.key, "history.json")))?.captures ?? (await readJson<{ captures: Capture[] }>(join(siteDir, p.key, "cdx.json")))?.captures ?? [];
      const s = seenFromHistory(rows);
      seen = { firstSeen: s.firstSeen, lastSeen: s.lastSeen, months: s.months };
    }
    const rs: ReadingFacts[] = [];
    for (const r of readings.readings.filter((x) => x.key === p.key)) {
      if (r.status !== "ok" || !r.month) { rs.push(r); continue; }
      const dir = join(siteDir, p.key, "snapshots", r.month);
      const html = await readFile(join(dir, "page.html"), "utf8").catch(() => "");
      const meta = await readJson<SnapshotMeta>(join(dir, "meta.json"));
      rs.push({ ...r, ...(meta?.picked?.archiveUrl ? { archiveUrl: meta.picked.archiveUrl.replace(/(\/web\/\d+)if_\//, "$1/") } : {}), ...(html ? pageSays(html, host) : {}) });
    }
    pages.push({ key: p.key, path: p.path, label: p.label, kind: p.kind, ...seen, readings: rs });
  }
  const file: FactsFile = {
    schemaVersion: SITE_FACTS_VERSION, host, at: now.toISOString(), every: readings.every, eras: readings.eras, pages,
    appeared: appearedFrom([...(offer?.suggested ?? []), ...pages]),
  };
  await writeFile(join(siteDir, "facts.json"), JSON.stringify(file, null, 2));
  return file;
}
