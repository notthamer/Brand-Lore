/**
 * More of the site: the I/O around discover.ts. `suggestPages` reads the links of the homepages already on disk (or,
 * before a first run, of three archived homepages fetched raw), asks the archive how long it kept each linked page,
 * and writes <out>/<host>/site/pages.json. Archive index and raw page requests only: no browser, no model, no lock.
 * Opt-in: nothing calls this unless the person asked for more of the site.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Capture, SnapshotMeta } from "../ingest/types.js";
import { buildHostPagesUrl, fetchCdx, HOST_PAGES_LIMIT, loadHistory } from "../ingest/cdx.js";
import { rawUrl } from "../ingest/precheck.js";
import { BrandStore } from "../ingest/store.js";
import { mergeLinks, pageLinks, resolveHref } from "../events/links.js";
import { isTransientArchiveStatus } from "../ingest/checks.js";
import { RetryableError, withBackoff } from "../util/backoff.js";
import { decodeBody } from "../util/decode.js";
import { pacedFetch } from "../util/pace.js";
import { normaliseTarget, registrableDomain } from "../util/slug.js";
import { log } from "../util/log.js";
import {
  candidatesFromArchive, candidatesFromLinks, homeDigests, isHomeCopy, rankPages, sampleCaptures, seenFromHistory, spread,
  type Candidate, type Elsewhere, type LeftReason, type LinkSeen, type SitePage,
} from "./discover.js";

export const SITE_PAGES_VERSION = "site-pages.v0";
/** Pages whose archive history is asked for: each is one paced request, so the offer is ready in well under a minute. */
export const MAX_ASKED = 12;
/** Cached homepages parsed for links at most; evenly spread, so a long run costs seconds, not a minute. */
export const MAX_HOMEPAGES = 36;
/** Fewer link candidates than this and the archive's own page list is asked as well. */
const FEW_CANDIDATES = 3;
const DAY_MS = 86_400_000;

export interface PagesFile {
  schemaVersion: typeof SITE_PAGES_VERSION;
  host: string;
  at: string;
  /** False when the archive holds nothing for the host. */
  archived: boolean;
  /** Where the candidates came from: the homepages on disk, three sampled archived homepages, or the archive's page list. */
  basis: "homepages" | "sampled" | "archive_list";
  /** Homepages whose links were read, and how many were on disk at the time (the cache is redone when that changes). */
  homepages: number;
  snapshots: number;
  /** True when something could not be asked or was cut off; `notes` says what. */
  partial: boolean;
  notes: string[];
  /** Pages the archive kept, best first. */
  suggested: SitePage[];
  /** Linked from the homepage, never kept by the archive as a page. */
  unarchived: { path: string; label: string }[];
  /** Candidates beyond MAX_ASKED, not asked about. */
  notAsked: number;
  left: Record<LeftReason | "same_as_home", number>;
  elsewhere: Elsewhere[];
}

const readJson = async <T>(path: string): Promise<T | null> => { try { return JSON.parse(await readFile(path, "utf8")) as T; } catch { return null; } };

/** The links of the cached homepages: every ok month with a page.html, at most MAX_HOMEPAGES of them. */
async function cachedHomepageLinks(store: BrandStore, target: { url: string; host: string }): Promise<{ links: LinkSeen[]; read: number; onDisk: number }> {
  const dir = join(store.root, "snapshots");
  const months: string[] = [];
  for (const m of (await readdir(dir).catch(() => [] as string[])).filter((x) => /^\d{4}-\d{2}$/.test(x)).sort()) {
    if ((await readJson<SnapshotMeta>(store.metaPath(m)))?.status === "ok") months.push(m);
  }
  const brand = registrableDomain(target.host);
  const links: LinkSeen[] = [];
  let read = 0;
  for (const m of spread(months, MAX_HOMEPAGES)) {
    const html = await readFile(join(store.monthDir(m), "page.html"), "utf8").catch(() => null);
    if (html === null) continue;
    const meta = await readJson<SnapshotMeta>(store.metaPath(m));
    const archiveUrl = meta?.picked?.archiveUrl ?? null;
    const base = (archiveUrl && resolveHref(archiveUrl, target.url)?.url.href) || target.url;
    read++;
    for (const l of mergeLinks(pageLinks(html, brand, base))) links.push({ month: m, url: l.url, host: l.host, self: l.self, text: l.claim, visible: l.visibility === "visible" && l.textSource === "visible" });
  }
  return { links, read, onDisk: months.length };
}

/** The links of up to three archived homepages, fetched as raw HTML: enough to know the site's main pages before a first run. */
async function sampledHomepageLinks(history: Capture[], target: { host: string }): Promise<{ links: LinkSeen[]; read: number; failed: number }> {
  const brand = registrableDomain(target.host);
  const links: LinkSeen[] = [];
  let read = 0, failed = 0;
  for (const c of sampleCaptures(history)) {
    const month = `${c.timestamp.slice(0, 4)}-${c.timestamp.slice(4, 6)}`;
    try {
      // A throttled or failing archive (408, 429, 5xx) is waited out a little: these three pages are the whole basis of the offer.
      const text = await withBackoff(async () => {
        let res: Response;
        try { res = await pacedFetch(rawUrl(c), { redirect: "follow", timeoutMs: 20_000, headers: { "user-agent": "brandlore/0.1 (+https://github.com/notthamer)" } }); }
        catch (err) { throw new RetryableError(`archive network: ${(err as Error).message}`); }
        if (isTransientArchiveStatus(res.status)) throw new RetryableError(`archive ${res.status}`, res.status);
        if (res.status !== 200) return null;
        return decodeBody(new Uint8Array(await res.arrayBuffer()), res.headers.get("content-type"), "html").text;
      }, { attempts: 3, baseMs: 3000, maxMs: 12_000, onRetry: (err, delay, attempt) => log.warn(`homepage ${month}: ${err.message}, retry ${attempt} in ${(delay / 1000).toFixed(0)}s`) });
      if (text === null) { failed++; continue; }
      read++;
      for (const l of mergeLinks(pageLinks(text, brand, c.original))) links.push({ month, url: l.url, host: l.host, self: l.self, text: l.claim, visible: l.visibility === "visible" && l.textSource === "visible" });
    } catch { failed++; }
  }
  return { links, read, failed };
}

/**
 * Suggest the pages worth reading beside the homepage and write site/pages.json. Cached for a day; redone sooner when
 * the number of homepages on disk has changed (a run has read more) or with `force`.
 */
export async function suggestPages(opts: { url: string; out?: string; force?: boolean; max?: number; now?: Date }): Promise<PagesFile> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const siteDir = join(store.root, "site");
  const path = join(siteDir, "pages.json");
  const now = opts.now ?? new Date();
  const max = Math.max(1, opts.max ?? MAX_ASKED);

  const cached = await cachedHomepageLinks(store, target);
  const old = await readJson<PagesFile>(path);
  if (!opts.force && old && old.schemaVersion === SITE_PAGES_VERSION && old.host === target.host && old.snapshots === cached.onDisk && !old.partial && now.getTime() - new Date(old.at).getTime() < DAY_MS) {
    log.info(`${target.host}: page suggestions from ${old.at} (cached)`);
    return old;
  }

  const notes: string[] = [];
  const history = await loadHistory({ host: target.host, cachePath: store.historyPath });
  const empty = (archived: boolean): PagesFile => ({
    schemaVersion: SITE_PAGES_VERSION, host: target.host, at: now.toISOString(), archived, basis: "homepages", homepages: 0, snapshots: cached.onDisk, partial: false, notes,
    suggested: [], unarchived: [], notAsked: 0, left: { sign_in: 0, legal: 0, not_a_page: 0, same_as_home: 0 }, elsewhere: [],
  });
  if (!history.length) {
    const file = empty(false);
    await mkdir(siteDir, { recursive: true });
    await writeFile(path, JSON.stringify(file, null, 2));
    return file;
  }

  let basis: PagesFile["basis"] = "homepages";
  let partial = false;
  let links = cached.links, homepages = cached.read;
  if (!cached.read) {
    basis = "sampled";
    const s = await sampledHomepageLinks(history, target);
    links = s.links; homepages = s.read;
    // A homepage that could not be fetched is a thinner offer, not a final one: marked partial so the next ask tries again.
    if (s.failed) { partial = true; notes.push(`${s.failed} archived homepage(s) could not be fetched for their links`); }
    log.info(`${target.host}: no homepages on disk yet; read the links of ${s.read} archived homepage(s)`);
  } else {
    log.info(`${target.host}: read the links of ${cached.read} homepage(s) on disk`);
  }

  const fromLinks = candidatesFromLinks(links, target.host, homepages);
  let candidates: Candidate[] = fromLinks.candidates;
  const left: PagesFile["left"] = { ...fromLinks.left, same_as_home: 0 };
  if (candidates.length < FEW_CANDIDATES) {
    // A homepage drawn by scripts has no links in its raw HTML: ask the archive which addresses it kept on the host.
    try {
      const rows = await fetchCdx(buildHostPagesUrl(target.host), { timeoutMs: 45_000, attempts: 1 });
      const fromArchive = candidatesFromArchive(rows, target.host);
      const known = new Set(candidates.map((c) => c.path));
      candidates = [...candidates, ...fromArchive.candidates.filter((c) => !known.has(c.path))];
      for (const k of ["sign_in", "legal", "not_a_page"] as const) left[k] += fromArchive.left[k];
      if (fromArchive.candidates.length) basis = fromLinks.candidates.length ? basis : "archive_list";
      if (rows.length >= HOST_PAGES_LIMIT) { partial = true; notes.push(`the archive's page list was cut off at ${HOST_PAGES_LIMIT} addresses`); }
      log.info(`${target.host}: ${fromLinks.candidates.length} linked page(s); the archive lists ${fromArchive.candidates.length} more address(es)`);
    } catch (e) {
      partial = true;
      notes.push(`the archive's page list did not answer (${(e as Error).message.split("\n")[0]})`);
    }
  }

  const home = homeDigests(history);
  const asked = candidates.slice(0, max);
  const pages: SitePage[] = [];
  const unarchived: PagesFile["unarchived"] = [];
  let i = 0;
  for (const c of asked) {
    i++;
    let rows: Capture[];
    try {
      rows = await loadHistory({ host: `${target.host}${c.readPath}`, cachePath: join(siteDir, c.key, "history.json") });
    } catch (e) {
      partial = true;
      notes.push(`${c.path}: the archive did not answer (${(e as Error).message.split("\n")[0]})`);
      log.warn(`${i}/${asked.length} ${c.path}: the archive did not answer`);
      continue;
    }
    const seen = seenFromHistory(rows, home);
    if (!seen.months || !seen.firstSeen || !seen.lastSeen) { unarchived.push({ path: c.path, label: c.label }); log.info(`${i}/${asked.length} ${c.path}: not kept by the archive`); continue; }
    if (isHomeCopy(seen)) { left.same_as_home++; log.info(`${i}/${asked.length} ${c.path}: the homepage under another address`); continue; }
    pages.push({ ...c, months: seen.months, firstSeen: seen.firstSeen, lastSeen: seen.lastSeen, redirectsAfter: seen.redirectsAfter });
    log.info(`${i}/${asked.length} ${c.path}: ${seen.months} month(s), ${seen.firstSeen} to ${seen.lastSeen}`);
  }

  const file: PagesFile = {
    schemaVersion: SITE_PAGES_VERSION, host: target.host, at: now.toISOString(), archived: true, basis, homepages, snapshots: cached.onDisk, partial, notes,
    suggested: rankPages(pages, homepages), unarchived, notAsked: Math.max(0, candidates.length - asked.length), left, elsewhere: fromLinks.elsewhere.slice(0, 8),
  };
  // A busy archive must not replace a fuller earlier offer with a thinner one: the earlier file stays until a better answer comes.
  if (keepsEarlier(old, file)) {
    log.warn(`${target.host}: the archive could not be asked for everything; keeping the fuller suggestions from ${old!.at}`);
    return old!;
  }
  await mkdir(siteDir, { recursive: true });
  await writeFile(path, JSON.stringify(file, null, 2));
  return file;
}

/** True when a new, partial answer offers fewer pages than the file already on disk for the same host. */
export function keepsEarlier(old: Pick<PagesFile, "schemaVersion" | "host" | "suggested"> | null, next: Pick<PagesFile, "host" | "partial" | "suggested">): boolean {
  return Boolean(old && old.schemaVersion === SITE_PAGES_VERSION && old.host === next.host && next.partial && old.suggested.length > next.suggested.length);
}

/** The suggestions as lines a person reads in the terminal. */
export function formatPages(f: PagesFile): string[] {
  if (!f.archived) return [`${f.host}: the archive holds nothing for this site`];
  const from = f.basis === "homepages" ? `${f.homepages} homepage(s) on disk` : f.basis === "sampled" ? `${f.homepages} archived homepage(s)` : "the archive's page list";
  const lines = [`${f.host}: ${f.suggested.length} page(s) to choose from, found through ${from}`];
  for (const p of f.suggested) {
    const linked = f.homepages && p.linkedMonths ? `linked on ${p.linkedMonths} of ${f.homepages}` : "not linked";
    lines.push(`  ${p.key.padEnd(24)} ${p.path.padEnd(28)} ${p.kind.padEnd(9)} ${String(p.months).padStart(3)} months, ${p.firstSeen} to ${p.lastSeen} · ${linked} · ${p.label}`);
  }
  if (f.unarchived.length) lines.push(`  not kept by the archive: ${f.unarchived.map((u) => u.path).join(" ")}`);
  const leftBits = [[f.left.sign_in, "sign-in"], [f.left.legal, "legal"], [f.left.not_a_page, "not pages"], [f.left.same_as_home, "the homepage again"]].filter(([n]) => n).map(([n, w]) => `${n} ${w}`);
  if (leftBits.length) lines.push(`  left out: ${leftBits.join(", ")}`);
  if (f.notAsked) lines.push(`  ${f.notAsked} more page(s) not asked about (raise --max)`);
  if (f.elsewhere.length) lines.push(`  on another address, not read in this version: ${f.elsewhere.map((e) => e.host).join(" ")}`);
  for (const n of f.notes) lines.push(`  ! ${n}`);
  return lines;
}
