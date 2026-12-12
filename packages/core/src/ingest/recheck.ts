import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { APP_ERROR_PATTERNS, BOT_WALL_PATTERNS, FRAMEWORK_ERROR_MARKUP, STATUS_TITLE, THRESHOLDS, WAYBACK_ERROR_PATTERNS } from "./checks.js";
import type { RecheckFailure } from "./candidates.js";
import { rawTextOf, titleOf } from "./precheck.js";
import { BrandStore } from "./store.js";
import type { BrokenReason } from "./types.js";
import { normaliseTarget } from "../util/slug.js";

export type RecheckVerdict =
  | { ok: true; rawTextLength: number }
  | { ok: false; reason: BrokenReason; detail: string; rawTextLength: number };

/** Characters of page text the body patterns are matched against, like the render's bodyTextSample. */
const SAMPLE_CHARS = 2000;

/** Anchors with text in saved HTML, counted up to `cap`. */
function textLinks(html: string, cap: number): number {
  let n = 0;
  for (const m of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    if (m[1].replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim()) n++;
    if (n >= cap) break;
  }
  return n;
}

/**
 * Today's text checks on a saved page.html, for months rendered before the checks existed: the archive's
 * error pages, vendor bot-wall signatures, framework error markers and status-code titles, and the
 * site's own apology. The text is page.html with scripts, styles, comments and tags stripped (rawTextOf),
 * and every body match is gated on its length as precheck gates it, so a long real page that mentions a
 * captcha or "something went wrong" in a footer passes. Saved HTML has no viewport, so the gates use the
 * whole page (its text, its links), which only ever makes them stricter than the render-time ones.
 */
export function recheckPage(html: string): RecheckVerdict {
  const title = titleOf(html);
  const text = rawTextOf(html);
  const rawTextLength = text.length;
  const sample = text.slice(0, SAMPLE_CHARS);
  const fail = (reason: BrokenReason, detail: string): RecheckVerdict => ({ ok: false, reason, detail, rawTextLength });

  const archive = WAYBACK_ERROR_PATTERNS.find((re) => re.test(`${title}\n${sample}`));
  if (archive) return fail("wayback_error_page", `matches ${archive.source.slice(0, 40)}`);

  const wall = BOT_WALL_PATTERNS.find((re) => re.test(title))
    ?? (rawTextLength < THRESHOLDS.botWallMaxVisibleText ? BOT_WALL_PATTERNS.find((re) => re.test(sample)) : undefined);
  if (wall) return fail("bot_wall", `matches ${wall.source.slice(0, 40)} (${rawTextLength} chars of text)`);

  const links = textLinks(html, THRESHOLDS.errorPageMaxViewportLinks);
  if (links < THRESHOLDS.errorPageMaxViewportLinks) {
    const marker = FRAMEWORK_ERROR_MARKUP.find((re) => re.test(html));
    if (marker) return fail("error_page", `framework error marker ${marker.source.slice(0, 40)} with ${links} links`);
    if (STATUS_TITLE.test(title)) return fail("error_page", `title "${title.slice(0, 60)}" with ${links} links`);
  }

  if (rawTextLength < THRESHOLDS.errorPageMaxHeroText) {
    const apology = APP_ERROR_PATTERNS.find((re) => re.test(sample));
    if (apology) return fail("error_page", `application error (${rawTextLength} chars of text): ${sample.slice(0, 80)}`);
  }
  return { ok: true, rawTextLength };
}

/** Every cached ok month of a brand whose saved page.html fails recheckPage, oldest first. */
export async function recheckBrand(opts: { url: string; out: string }): Promise<RecheckFailure[]> {
  const store = new BrandStore(join(opts.out, normaliseTarget(opts.url).slug));
  let months: string[] = [];
  try {
    months = (await readdir(join(store.root, "snapshots"))).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  } catch {
    return [];
  }
  const out: RecheckFailure[] = [];
  for (const month of months) {
    const meta = await store.readMeta(month);
    if (meta?.status !== "ok") continue;
    let html: string;
    try {
      html = await readFile(join(store.monthDir(month), "page.html"), "utf8");
    } catch {
      continue;
    }
    const v = recheckPage(html);
    if (!v.ok) out.push({ month, timestamp: meta.picked?.timestamp, reason: v.reason, detail: v.detail });
  }
  return out;
}
