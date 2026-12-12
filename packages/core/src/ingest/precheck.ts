import type { BrokenReason, Capture } from "./types.js";
import { BOT_WALL_PATTERNS, isTransientArchiveStatus, parseArchiveUrl, THRESHOLDS, timestampDriftDays, WAYBACK_ERROR_PATTERNS, WAYBACK_OUTAGE_PATTERNS } from "./checks.js";
import { decodeBody } from "../util/decode.js";
import { pacedFetch } from "../util/pace.js";
import { sameSite } from "../util/slug.js";

export type PrecheckResult =
  | {
    ok: true; title?: string; bytes?: number; /** Script- and tag-stripped text length of the raw HTML. */ rawTextLength?: number; /** For a redirect row: the same-site 200 capture the archive resolves it to, with an empty digest (the target's is unknown). */ resolved?: Capture;
    /**
     * Set when the pre-check could not judge the capture because the archive was in trouble (a 408, 429 or 5xx,
     * its outage page, a network failure): the render decides, behind its backoff and the run's breaker.
     */
    archiveTrouble?: string;
  }
  | { ok: false; reason: string; /** A specific gap reason when the pre-check knows one; otherwise the run records `precheck`. */ gapReason?: BrokenReason };

/** Smaller than this and the "page" is a challenge, parking or redirect stub, not a homepage, unless it is an app shell or a frameset. */
export const PRECHECK_MIN_BYTES = 2048;
/** A location.reload( in the HTML is a self-reloading stub only when the page has almost no text of its own. */
export const RELOAD_STUB_MAX_TEXT = 300;
/** A redirect row whose target capture is further than this from the row is another month's page. */
export const REDIRECT_MAX_DRIFT_DAYS = THRESHOLDS.maxDriftDays;
const MAX_REDIRECT_HOPS = 5;
const PRECHECK_TIMEOUT_MS = 20_000;
const HEAD_BYTES = 4096;

/** Signs the crawler captured something other than the site: error boundaries and the archive's own error pages. */
const BAD_PATTERNS: RegExp[] = [/unexpected error/i, ...WAYBACK_ERROR_PATTERNS];

export type Fetcher = (url: string, init: { redirect: "manual" | "follow"; timeoutMs: number }) => Promise<Response>;
const defaultFetcher: Fetcher = (url, init) => pacedFetch(url, init);

const stripTags = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** The page's own text: no scripts, styles, comments or tags. */
export function rawTextOf(html: string): string {
  return stripTags(html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " "));
}

/** <title>, else og:title, else the first h1: pre-HTML5 and SPA pages often carry only one of the three. */
export function titleOf(html: string): string {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1];
  const og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i.exec(html)?.[1]
    ?? /<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:title["']/i.exec(html)?.[1];
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  return (title?.trim() || og?.trim() || (h1 ? stripTags(h1) : "")).replace(/\s+/g, " ").trim();
}

/** Cheap verdict on raw archived HTML (the `id_` playback), before spending a 20 s render on it. */
export function judgeRawHtml(status: number, body: string, bytes: number = Buffer.byteLength(body)): PrecheckResult {
  // Throttling or an outage says nothing about the capture: not a skipped capture, the render decides.
  if (isTransientArchiveStatus(status)) return { ok: true, archiveTrouble: `archive status ${status}` };
  if (status !== 200) return { ok: false, reason: `status ${status}` };
  const outage = WAYBACK_OUTAGE_PATTERNS.find((re) => re.test(`${titleOf(body)}\n${body.slice(0, HEAD_BYTES)}`));
  if (outage) return { ok: true, archiveTrouble: "archive outage page" };
  const appShell = /<script\b[^>]*\ssrc\s*=/i.test(body);
  const frameset = /<frameset[\s>]/i.test(body);
  if (bytes < PRECHECK_MIN_BYTES && !appShell && !frameset) return { ok: false, reason: `${bytes} bytes` };
  const title = titleOf(body);
  if (!title) return { ok: false, reason: "no title" };
  const head = `${title}\n${body.slice(0, HEAD_BYTES)}`;
  const rawTextLength = rawTextOf(body).length;
  // As in classify: a signature in the title always counts, one in the body only on a short page. A real
  // homepage may say "verify you are human" in its meta description or signup copy.
  const wall = BOT_WALL_PATTERNS.find((re) => re.test(title))
    ?? (rawTextLength < THRESHOLDS.botWallMaxVisibleText ? BOT_WALL_PATTERNS.find((re) => re.test(head)) : undefined);
  if (wall) return { ok: false, reason: `bot wall: ${wall.source.slice(0, 30)}`, gapReason: "bot_wall" };
  const hit = BAD_PATTERNS.find((re) => re.test(head));
  if (hit) return { ok: false, reason: `matches ${hit.source.slice(0, 30)}` };
  if (/location\.reload\(/i.test(body) && rawTextLength < RELOAD_STUB_MAX_TEXT) return { ok: false, reason: `reload stub (${rawTextLength} chars of text)` };
  return { ok: true, title, bytes, rawTextLength };
}

export const rawUrl = (c: Capture) => `https://web.archive.org/web/${c.timestamp}id_/${c.original}`;

const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return null; } };

export type ResolvedRedirect =
  | { ok: true; resolved: Capture; body: string; bytes: number }
  | { ok: false; reason: string; gapReason: BrokenReason };

/**
 * Follow a redirect row through the archive by hand. Wayback rewrites each Location to
 * /web/<ts>id_/<target> and then to the target's nearest capture, so a 301 at the root takes two or
 * three hops to land (microsoft.com/ → http://www.microsoft.com/ → https://www.microsoft.com/fi-fi/).
 * Accept only a same-site 200 within REDIRECT_MAX_DRIFT_DAYS of the row; everything else is a named gap.
 */
export async function resolveRedirectCapture(c: Capture, fetchImpl: Fetcher = defaultFetcher): Promise<ResolvedRedirect> {
  const targetHost = hostOf(c.original) ?? c.original;
  let url = rawUrl(c);
  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
    const res = await fetchImpl(url, { redirect: "manual", timeoutMs: PRECHECK_TIMEOUT_MS });
    if (isTransientArchiveStatus(res.status)) throw new Error(`archive ${res.status}`);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return { ok: false, reason: `redirect ${res.status} without a Location`, gapReason: "redirect_unarchived" };
      const next = new URL(loc, "https://web.archive.org/").href;
      const arch = next.startsWith("https://web.archive.org/") ? parseArchiveUrl(next) : null;
      if (!arch) return { ok: false, reason: `redirect leaves the archive: ${next.slice(0, 80)}`, gapReason: "redirect_unarchived" };
      const host = hostOf(arch.original);
      if (host && !sameSite(targetHost, host)) return { ok: false, reason: `redirects to ${host}`, gapReason: "redirect_offsite" };
      if (next === url) return { ok: false, reason: "redirect loops on itself", gapReason: "redirect_unarchived" };
      url = next;
      continue;
    }
    if (res.status === 200) {
      const arch = parseArchiveUrl(url);
      const timestamp = arch?.timestamp ?? c.timestamp;
      if (timestamp.length === 14) {
        const days = timestampDriftDays(c.timestamp, timestamp);
        if (days > REDIRECT_MAX_DRIFT_DAYS) return { ok: false, reason: `target captured ${timestamp}, ${Math.round(days)} days away`, gapReason: "redirect_drift" };
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      const { text } = decodeBody(buf, res.headers.get("content-type"), "html");
      // The row's digest hashes its 3xx body, not this page, so the resolved capture carries none: two
      // redirect rows with different digests can land on one target, and run.ts dedupes on timestamp instead.
      const resolved: Capture = hop === 0 ? { ...c, digest: "", status: 200 } : { timestamp, original: arch?.original ?? c.original, digest: "", status: 200, via: c.timestamp };
      return { ok: true, resolved, body: text, bytes: buf.byteLength };
    }
    if (res.status === 404) return { ok: false, reason: "redirect target never archived", gapReason: "redirect_unarchived" };
    return { ok: false, reason: `status ${res.status} on redirect target`, gapReason: "redirect_unarchived" };
  }
  return { ok: false, reason: `more than ${MAX_REDIRECT_HOPS} redirect hops`, gapReason: "redirect_unarchived" };
}

/**
 * Fetch the raw HTML and judge it. A redirect row is resolved through the archive first. A network
 * failure, a transient status or the archive's outage page returns ok with `archiveTrouble`: the render
 * will decide, and a throttled archive should not turn into a skipped capture.
 */
export async function precheckCapture(c: Capture, fetchImpl: Fetcher = defaultFetcher): Promise<PrecheckResult & { ms: number }> {
  const t0 = Date.now();
  try {
    if (c.status !== undefined && c.status >= 300 && c.status < 400) {
      const r = await resolveRedirectCapture(c, fetchImpl);
      if (!r.ok) return { ok: false, reason: r.reason, gapReason: r.gapReason, ms: Date.now() - t0 };
      const judged = judgeRawHtml(200, r.body, r.bytes);
      // An outage page at the end of the hops resolves nothing: the render follows the row itself.
      return judged.ok && !judged.archiveTrouble ? { ...judged, resolved: r.resolved, ms: Date.now() - t0 } : { ...judged, ms: Date.now() - t0 };
    }
    const res = await fetchImpl(rawUrl(c), { redirect: "follow", timeoutMs: PRECHECK_TIMEOUT_MS });
    // Even a 200 row can be played back from elsewhere when the archive canonicalises the URL; hold it to the same rules.
    const landed = res.url ? parseArchiveUrl(res.url) : null;
    if (landed) {
      const host = hostOf(landed.original);
      if (host && !sameSite(hostOf(c.original) ?? c.original, host)) return { ok: false, reason: `played back from ${host}`, gapReason: "redirect_offsite", ms: Date.now() - t0 };
      if (landed.timestamp.length === 14 && timestampDriftDays(c.timestamp, landed.timestamp) > REDIRECT_MAX_DRIFT_DAYS) {
        return { ok: false, reason: `played back from ${landed.timestamp}`, gapReason: "redirect_drift", ms: Date.now() - t0 };
      }
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    const { text } = decodeBody(buf, res.headers.get("content-type"), "html");
    return { ...judgeRawHtml(res.status, text, buf.byteLength), ms: Date.now() - t0 };
  } catch (err) {
    return { ok: true, archiveTrouble: (err instanceof Error ? err.message : String(err)).split("\n")[0], ms: Date.now() - t0 };
  }
}
