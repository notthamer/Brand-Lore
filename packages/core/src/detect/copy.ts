/**
 * The lead copy of every month: what the first screen draws (providers/brandlore/words.ts), read once and kept in
 * extract/words.json by the saved page's own fingerprint. A page that cannot be opened falls back to its HTML.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { BrandStore } from "../ingest/store.js";
import { readSnapshotInputs } from "../providers/brandlore/assemble.js";
import { bundleSnapshot } from "../providers/brandlore/bundle.js";
import { WORDS_VERSION, WordReader, type SeenLine } from "../providers/brandlore/words.js";
import { log } from "../util/log.js";
import { heroCopy, seenCopy } from "./voice.js";

type Kept = Record<string, { page: string; v: number; lines: SeenLine[] }>;
export type Copy = ReturnType<typeof heroCopy>;
export const wordsPath = (store: BrandStore) => join(store.root, "extract", "words.json");
const mark = (html: string) => createHash("sha1").update(html).digest("hex").slice(0, 16);

/** What the page leads with: the words drawn on its first screen when they were read, else the HTML's own order. */
export function leadCopy(html: string, lines: SeenLine[] | undefined, opts: { brand?: string; host?: string }): Copy {
  const copy = heroCopy(html, opts);
  return lines ? { ...copy, ...seenCopy(lines, opts) } : copy;
}

/** The copy of each month asked for that has a saved page. `reader` is injectable for tests. */
export async function readCopies(store: BrandStore, months: readonly string[], opts: { brand?: string; host?: string }, reader: Pick<WordReader, "read" | "close"> = new WordReader()): Promise<Map<string, Copy>> {
  const path = wordsPath(store), kept: Kept = await readFile(path, "utf8").then((t) => JSON.parse(t) as Kept, () => ({}));
  const out = new Map<string, Copy>(); let added = 0, failed = 0;
  try {
    for (const month of [...new Set(months)].sort()) {
      const dir = store.monthDir(month), html = await readFile(join(dir, "page.html"), "utf8").catch(() => ""); if (!html) continue;
      const page = mark(html); let have: Kept[string] | undefined = kept[month];
      if (have?.page !== page || have.v !== WORDS_VERSION) {
        have = undefined;
        // three pages in a row that do not open is a browser that does not start: the rest are read from the HTML
        if (failed < 3) try {
          const snap = await readSnapshotInputs(dir, month);
          const bundled = bundleSnapshot(snap.html, snap.index, (f) => snap.cssByFile.get(f) ?? "").html;
          have = kept[month] = { page, ...(await reader.read(bundled)) }; added++; failed = 0;
        } catch (e) { failed++; log.warn(`${month}: the first screen's words could not be read (${(e as Error).message.split("\n")[0]}); using the page's HTML`); }
      }
      out.set(month, leadCopy(html, have?.lines, opts));
    }
  } finally { await reader.close(); }
  if (added) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, JSON.stringify(Object.fromEntries(Object.entries(kept).sort()), null, 1)); }
  return out;
}
