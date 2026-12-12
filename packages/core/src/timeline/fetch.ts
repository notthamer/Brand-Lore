/**
 * Fetching a source page for the verify gate: our own request to the site (one per second per host), and when the
 * site refuses or fails, the Internet Archive's copy of the same URL (paced like every archive request). Every page
 * is cached forever under timeline/pages/, so a rerun fetches nothing it already has.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decodeBody } from "../util/decode.js";
import { pace, pacedFetch } from "../util/pace.js";
import type { FetchedPage, PageFetcher } from "./verify.js";

export const SOURCE_PACE_MS = 1000;
export const USER_AGENT = "BrandLore/0.1 (open-source brand history research; https://github.com/notthamer/Brand-Lore)";

interface PageMeta { url: string; status: number; via: "live" | "archive"; contentType: string | null; fetchedAt: string }

async function get(url: string, viaArchive: boolean): Promise<{ status: number; html: string; contentType: string | null } | null> {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30_000);
  try {
    let res: Response;
    if (viaArchive) res = await pacedFetch(`https://web.archive.org/web/2id_/${url}`, { headers: { "user-agent": USER_AGENT }, redirect: "follow", timeoutMs: 45_000 });
    else { await pace(`page:${new URL(url).hostname}`, SOURCE_PACE_MS); res = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" }, redirect: "follow", signal: ctl.signal }); }
    const ct = res.headers.get("content-type");
    if (!/html|xml|text\/plain/i.test(ct ?? "text/html")) return { status: 415, html: "", contentType: ct };
    const buf = new Uint8Array(await res.arrayBuffer());
    return { status: res.status, html: decodeBody(buf, ct).text, contentType: ct };
  } catch { return null; } finally { clearTimeout(timer); }
}

export function pageFetcher(dir: string): PageFetcher & { fetched: number; cached: number; archive: number } {
  const state = { fetched: 0, cached: 0, archive: 0 };
  const inflight = new Map<string, Promise<FetchedPage | null>>();
  const one = async (url: string): Promise<FetchedPage | null> => {
    const sha = createHash("sha1").update(url).digest("hex").slice(0, 20), file = `${sha}.html`;
    try {
      const meta = JSON.parse(await readFile(join(dir, `${sha}.json`), "utf8")) as PageMeta;
      state.cached++; return { html: meta.status < 400 ? await readFile(join(dir, file), "utf8") : "", status: meta.status, via: meta.via, file };
    } catch { /* not cached */ }
    let r = await get(url, false), via: "live" | "archive" = "live";
    if (!r || r.status >= 400 || r.html.length < 500) { const a = await get(url, true); if (a && a.status < 400 && a.html.length >= 500) { r = a; via = "archive"; state.archive++; } }
    state.fetched++;
    await mkdir(dir, { recursive: true });
    const status = r ? r.status : 599;
    if (r && r.status < 400) await writeFile(join(dir, file), r.html);
    await writeFile(join(dir, `${sha}.json`), JSON.stringify({ url, status, via, contentType: r?.contentType ?? null, fetchedAt: new Date().toISOString() } satisfies PageMeta, null, 2));
    return r ? { html: r.status < 400 ? r.html : "", status, via, file } : null;
  };
  const f = ((url: string) => { let p = inflight.get(url); if (!p) { p = one(url); inflight.set(url, p); } return p; }) as PageFetcher & typeof state;
  Object.defineProperties(f, { fetched: { get: () => state.fetched }, cached: { get: () => state.cached }, archive: { get: () => state.archive } });
  return f;
}
