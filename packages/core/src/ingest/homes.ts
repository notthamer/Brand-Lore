/**
 * Earlier homes: the addresses a brand's website lived at before its domain (owner, 2026-12-10: stripe.press was first kept in 2023,
 * but Stripe Press launched in 2018 at press.stripe.com; "do this at scale"). The founded search names candidates; this step checks
 * each against the archive and the live web, with no model call, and keeps only the ones that are clearly the same site moved:
 *
 *   kept before the move   the archive holds pages (status 200) at the candidate before the brand's own first month at its domain
 *                          (its first page there, or its start after an earlier owner, from the identity step or the search);
 *   the same brand         the candidate redirects to the brand's domain today, or the archive's rows there turn into redirects within
 *                          a year of the brand's first capture (the move as the archive saw it).
 *
 * The move month is the earliest of: the brand's first page capture, the candidate's first all-redirect month, the search's "until".
 * A home serves the months before its move and never after. Rejected candidates are kept with the reason, never read.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Capture } from "./types.js";
import { loadFirstCapture, loadHistory } from "./cdx.js";
import { probeLive } from "./identity.js";
import { BrandStore } from "./store.js";
import { normaliseTarget } from "../util/slug.js";

export interface Home { host: string; from: string; until: string; months: number; redirectsHere: boolean; evidence: string }
export interface Rejected { host: string; reason: string }
export interface Homes { host: string; homes: Home[]; rejected: Rejected[]; at: string }

const mi = (m: string) => { const [y, mo] = m.split("-").map(Number); return y * 12 + (mo - 1); };
const month = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}`;
const asMonth = (d: string | null | undefined) => (!d ? null : d.length === 4 ? `${d}-01` : d);
const isPage = (c: Capture) => c.status === undefined || c.status === 200;

/** Normalise a candidate the search gave ("https://press.stripe.com/", "www.x.com") to a bare host, or null. */
export function homeHost(raw: string): string | null {
  try { const h = normaliseTarget(String(raw).trim()).host; return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) ? h : null; } catch { return null; }
}

/**
 * The verdict for one candidate, pure: its archive history, whether it redirects to the brand today, the brand's first page month and
 * the search's "until". Returns a home to read, or the reason it is not one.
 */
export function judgeHome(o: { host: string; target: string; history: Capture[]; redirectsHere: boolean; targetFirst: string | null; until: string | null }): Home | Rejected {
  if (o.host === o.target) return { host: o.host, reason: "it is the brand's own domain" };
  const byMonth = new Map<string, Capture[]>(); for (const c of o.history) { const m = month(c.timestamp); byMonth.set(m, [...(byMonth.get(m) ?? []), c]); }
  const pageMonths = [...byMonth].filter(([, cs]) => cs.some(isPage)).map(([m]) => m).sort();
  if (!pageMonths.length) return { host: o.host, reason: "the archive holds no pages there" };
  // the first redirect month after its last page: the move as the archive saw it (a month is one row, so a stray redirect between
  // pages is not a move: notion.so showed one in 2022-10 and kept serving pages until 2024-12)
  const last = pageMonths[pageMonths.length - 1];
  const turned = [...byMonth].filter(([m, cs]) => m > last && cs.every((c) => !isPage(c))).map(([m]) => m).sort()[0] ?? null;
  const ends = [o.targetFirst, turned, asMonth(o.until)].filter((m): m is string => !!m).sort();
  const until = ends[0] ?? null;
  const before = pageMonths.filter((m) => !until || m < until);
  if (!before.length) return { host: o.host, reason: `the archive kept it only from ${pageMonths[0]}, after the move` };
  const nearMove = !!(turned && o.targetFirst && Math.abs(mi(turned) - mi(o.targetFirst)) <= 12);
  if (!o.redirectsHere && !nearMove) return { host: o.host, reason: "nothing shows it is the same site: it does not redirect here and did not turn into redirects when the brand's domain began" };
  return { host: o.host, from: before[0], until: until ?? "9999-12", months: before.length, redirectsHere: o.redirectsHere,
    evidence: o.redirectsHere ? `redirects to ${o.target} today` : `its archive turns into redirects in ${turned}, as ${o.target} begins` };
}

/** Check the candidates for a brand and write <out>/<slug>/homes.json. Archive and probe calls only; histories are cached per home. */
export async function findHomes(opts: { url: string; candidates: string[]; out?: string }): Promise<Homes> {
  const target = normaliseTarget(opts.url), store = new BrandStore(join(opts.out ?? "data", target.slug));
  const first = await loadFirstCapture({ host: target.host, cachePath: store.firstPath }).catch(() => null);
  let targetFirst = first ? month(first.timestamp) : null;
  // the brand's first page month at its domain, not its first row (a domain that only redirected, to an earlier home, has not begun);
  // a domain someone else owned first counts from the brand's own start there (the identity step, or the search): notion.com was
  // another business's, redirected to notion.so from 2022, and served Notion's own pages from 2024-10
  const json = async (f: string) => { try { return JSON.parse(await readFile(join(store.root, f), "utf8")); } catch { return null; } };
  const id = await json("identity.json"), fd = await json("founded.json");
  const own = id?.previousOwner || fd?.earlierOwner ? ((id?.previousOwner && id.startMonth) || asMonth(fd?.brandStart)) : null;
  try { const h = await loadHistory({ host: target.host, cachePath: store.historyPath }); const pages = h.filter(isPage).map((c) => month(c.timestamp)).sort();
    const p = own ? pages.find((m) => m >= own) ?? own : pages[0]; if (p) targetFirst = p; } catch { if (own && (!targetFirst || own > targetFirst)) targetFirst = own; }
  const seen = new Set<string>(), homes: Home[] = [], rejected: Rejected[] = [];
  for (const raw of opts.candidates) {
    const host = homeHost(raw.split("|")[0]); const until = raw.split("|")[1] || null;
    if (!host) { rejected.push({ host: String(raw), reason: "not a website address" }); continue; }
    if (seen.has(host)) continue; seen.add(host);
    const dir = join(store.root, "homes", host.replace(/[^a-z0-9.-]/g, "-")); await mkdir(dir, { recursive: true });
    let history: Capture[] = [];
    try { history = await loadHistory({ host, cachePath: join(dir, "history.json") }); } catch (e) { rejected.push({ host, reason: `the archive did not answer (${(e as Error).message.split("\n")[0]})` }); continue; }
    const live = await probeLive(`https://${host}/`);
    const v = judgeHome({ host, target: target.host, history, redirectsHere: live.finalHost === target.host, targetFirst, until });
    if ("reason" in v) rejected.push(v); else homes.push(v);
  }
  homes.sort((a, b) => a.from.localeCompare(b.from));
  const out: Homes = { host: target.host, homes, rejected, at: new Date().toISOString() };
  await mkdir(store.root, { recursive: true }); await writeFile(join(store.root, "homes.json"), JSON.stringify(out, null, 2));
  return out;
}

/** The verified homes on file for a brand, or none. */
export async function readHomes(root: string): Promise<Home[]> {
  try { return (JSON.parse(await readFile(join(root, "homes.json"), "utf8")) as Homes).homes ?? []; } catch { return []; }
}
