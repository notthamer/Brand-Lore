import { converter } from "culori";
import type { CheckResult, RenderFacts } from "./types.js";
import { timestampToDate } from "./months.js";
import { sameSite } from "../util/slug.js";

/** Tunable after real runs. Keep every magic number here. */
export const THRESHOLDS = {
  /** Fewer visible (script-weighted) characters than this and the page is considered blank. */
  minVisibleText: 40,
  /**
   * Hero pixels sharing one colour. Above `blankUniformFraction` the page is blank on its own
   * (Stripe's error page 0.994, Linear's unrendered page 0.992). Between `sparseUniformFraction`
   * and that, it is blank only when the hero also has too little visible text (Linear's dark hero:
   * 0.88 and about 60 chars). A minimal white page with a headline (airbnb.com 2017: 0.98 and 150)
   * and an image-led hero with little text (airbnb.com 2018: 0.25 and 93) are both fine.
   */
  blankUniformFraction: 0.99,
  sparseUniformFraction: 0.85,
  /** If more than this fraction of stylesheets failed to load, the render is poisoned. */
  maxCssFailFraction: 0.5,
  /** Really visible (script-weighted) characters in the first viewport below which a near-uniform hero counts as blank. */
  minHeroVisibleText: 80,
  /** This many same-sized text-free placeholder boxes in the viewport with little text is a client-side loading skeleton. */
  skeletonBoxes: 6,
  skeletonMaxHeroText: 200,
  /** With this many placeholders and no loaded image in the viewport, the page is a skeleton whatever the nav says. */
  skeletonBoxesNoImages: 20,
  /** An application error rendered client-side: short page whose text is an apology. */
  errorPageMaxHeroText: 600,
  /** A framework error boundary or a status-code title counts only when the viewport holds fewer links than this. */
  errorPageMaxViewportLinks: 3,
  /** With at least this many links, a majority in browser-default blue plus a failed stylesheet means the CSS never applied. */
  minLinksForUnstyled: 5,
  maxDefaultLinkFraction: 0.5,
  /** Bot-wall signatures in the body count only on a short page; a long real page may mention a captcha. */
  botWallMaxVisibleText: 1500,
  /** Playback that lands more than this many days from the requested capture is another month's page. */
  maxDriftDays: 45,
  /** A placeholder box sits this far from the page's dominant colour in OKLCH lightness, either way. */
  placeholderMinLightnessStep: 0.03,
  placeholderMaxLightnessStep: 0.15,
  /** And carries no more chroma than the page does, within this. */
  placeholderMaxChromaStep: 0.05,
};

/**
 * The archive's own outage page. It says nothing about the capture, so it is retryable archive trouble
 * (archive_error), never a content gap.
 */
export const WAYBACK_OUTAGE_PATTERNS = [/the wayback machine is having trouble/i];

/** The archive's error pages: the content ones (never archived, excluded, crawl-time error) and the outage page. */
export const WAYBACK_ERROR_PATTERNS = [
  /hrm\.\s*the wayback machine/i,
  /this snapshot cannot be displayed/i,
  /wayback machine has not archived that url/i,
  ...WAYBACK_OUTAGE_PATTERNS,
  /got an http \d{3} response at crawl time/i,
  /page cannot be crawled or displayed due to robots\.txt/i,
];

/**
 * Archive answers that mean "try again later", not "this capture is bad": 408, 429 and every 5xx. Rows are
 * asked for as 200 or 3xx, so a 5xx on playback is the archive's, not the site's. One set for the
 * pre-check, the render, classify and the CDX client.
 */
export function isTransientArchiveStatus(status: number | undefined): boolean {
  return status === 408 || status === 429 || (status !== undefined && status >= 500 && status <= 599);
}

/**
 * A capture that lost more of its own stylesheets than the missing_css check allows. Records made before 2026-12-12 counted the
 * archive's toolbar sheets in cssOk (cssArchive is absent on them), so classify passed pages that had lost three sheets of four:
 * for those, `storedArchiveSheets` (how many the month's styles/index.json holds) is taken off. Never judged on the links alone:
 * a page that loads its sheets by script has one link, and one failure there says nothing (OpenAI 2017-2019, Stripe 2019).
 */
export function lostItsStyles(facts: { stylesheetLinks?: number; cssOk?: number; cssFailed?: number; cssArchive?: number } | undefined, storedArchiveSheets = 0): boolean {
  const failed = facts?.cssFailed ?? 0;
  if (!facts || !failed || !facts.stylesheetLinks) return false;
  const own = facts.cssArchive !== undefined ? facts.cssOk ?? 0 : Math.max(0, (facts.cssOk ?? 0) - storedArchiveSheets);
  return failed / (failed + own) > THRESHOLDS.maxCssFailFraction;
}

/**
 * Vendor challenge pages, matched on signatures rather than on English apologies: Imperva/Incapsula,
 * Akamai (Reference #), PerimeterX (Press & Hold, px-captcha), DataDome (captcha-delivery), Cloudflare
 * (Just a moment, Attention Required, checking your browser), Distil (Pardon Our Interruption).
 */
export const BOT_WALL_PATTERNS: RegExp[] = [
  /pardon our interruption/i,
  /incapsula incident id/i,
  /request unsuccessful\.?\s*incapsula/i,
  /reference\s*#\s*\d+\.[0-9a-f]+\.\d+/i,
  /press\s*(?:&|&amp;|and)\s*hold/i,
  /px-captcha/i,
  /captcha-delivery\.com/i,
  /enable js and disable any ad blocker/i,
  /verify (?:that )?you are (?:a )?human/i,
  /(?:verifying|checking) your browser/i,
  /^just a moment/im,
  /attention required!/i,
  /^access denied/im,
  /enable javascript and cookies to continue/i,
  /are you a (?:robot|human)\?/i,
  /ddos protection by/i,
  /one more step.{0,60}security check/is,
];

/** Framework error screens, found by structure rather than by the words of the apology. */
export const FRAMEWORK_ERROR_SELECTORS = '.next-error-h1,#__next-error,.__nuxt-error-page,.nuxt-error,[class*="error-boundary" i]';

/** The same markers as FRAMEWORK_ERROR_SELECTORS, one per selector, for saved HTML where there is no DOM to query. */
export const FRAMEWORK_ERROR_MARKUP: RegExp[] = [
  /\bclass\s*=\s*["'](?:[^"']*\s)?next-error-h1(?=[\s"'])/i,
  /\bid\s*=\s*["']?__next-error(?=[\s"'>])/i,
  /\bclass\s*=\s*["'](?:[^"']*\s)?__nuxt-error-page(?=[\s"'])/i,
  /\bclass\s*=\s*["'](?:[^"']*\s)?nuxt-error(?=[\s"'])/i,
  /\bclass\s*=\s*["'][^"']*error-boundary/i,
];

/** A title that begins with an HTTP error status: "404 Not Found", "500 Internal Server Error"; not "500px". */
export const STATUS_TITLE = /^\s*[45]\d\d\b/;

/**
 * Script weights for visible-text measures. Dense scripts say more per character: a 60-character Japanese
 * hero is a full headline. Han is matched by script (so CJK punctuation stays at 1), Kana and Hangul by
 * script extension (so the prolonged sound mark ー counts with the Kana around it).
 */
export const SCRIPT_WEIGHTS = {
  han: { pattern: "\\p{Script=Han}", weight: 3 },
  kana: { pattern: "[\\p{scx=Hiragana}\\p{scx=Katakana}\\p{scx=Hangul}]", weight: 2.5 },
};
const HAN_RE = new RegExp(SCRIPT_WEIGHTS.han.pattern, "u");
const KANA_RE = new RegExp(SCRIPT_WEIGHTS.kana.pattern, "u");

/** Length of a string with Han at 3, Kana and Hangul at 2.5, everything else at 1. Mirrors the in-page measure. */
export function scriptWeightedLength(text: string): number {
  let n = 0;
  for (const ch of text) n += HAN_RE.test(ch) ? SCRIPT_WEIGHTS.han.weight : KANA_RE.test(ch) ? SCRIPT_WEIGHTS.kana.weight : 1;
  return n;
}

/** Explicit close affordance text, short and in the common web languages; "Close your account" is not one. */
export const CLOSE_TEXT_RE = /^(?:[×✕✖⨯xX]|close|dismiss|閉じる|关闭|關閉|닫기|إغلاق|закрыть|schließen|fermer|cerrar|chiudi|fechar|sluiten|kapat|zamknij|stäng|luk)$/iu;

const ARCHIVE_URL = /^(?:https?:\/\/web\.archive\.org)?\/web\/(\d{1,14})[a-z_]*\/(.+)$/i;

/** Timestamp and original URL of an archive playback URL (absolute or path-only, any modifier), or null. */
export function parseArchiveUrl(url: string): { timestamp: string; original: string } | null {
  const m = ARCHIVE_URL.exec(url);
  return m ? { timestamp: m[1], original: m[2] } : null;
}

/** Strip https://web.archive.org/web/<ts>if_/ and return the original URL, or null if not an archive URL. */
export function originalFromArchiveUrl(url: string): string | null {
  return parseArchiveUrl(url)?.original ?? null;
}

/** Days between two 14-digit archive timestamps. */
export function timestampDriftDays(a: string, b: string): number {
  return Math.abs(timestampToDate(a).getTime() - timestampToDate(b).getTime()) / 86_400_000;
}

export interface Rgb { r: number; g: number; b: number }
/** A text-free box from the viewport: its size bucket and its background, with alpha when translucent. */
export interface BoxColour extends Rgb { key: string; a?: number }

const toOklch = converter("oklch");
const oklch = (c: Rgb) => {
  const o = toOklch({ mode: "rgb", r: c.r / 255, g: c.g / 255, b: c.b / 255 });
  return { l: o.l ?? 0, c: o.c ?? 0 };
};

/**
 * Is this box the colour of a loading placeholder on this page? Judged against the dominant viewport
 * colour: a small lightness step away, in either direction, with no more chroma than the page. That
 * is light grey on white and slightly lighter grey on near-black alike; the old absolute 200..245 band
 * only knew the first.
 */
export function isPlaceholderBox(box: Rgb & { a?: number }, dominant: Rgb): boolean {
  const a = box.a ?? 1;
  const composited: Rgb = a >= 1 ? box : {
    r: a * box.r + (1 - a) * dominant.r,
    g: a * box.g + (1 - a) * dominant.g,
    b: a * box.b + (1 - a) * dominant.b,
  };
  const x = oklch(composited);
  const d = oklch(dominant);
  const dl = Math.abs(x.l - d.l);
  return dl >= THRESHOLDS.placeholderMinLightnessStep && dl <= THRESHOLDS.placeholderMaxLightnessStep && x.c - d.c <= THRESHOLDS.placeholderMaxChromaStep;
}

/** The largest group of same-sized placeholder-coloured boxes. */
export function countPlaceholderBoxes(boxes: BoxColour[], dominant: Rgb): number {
  const sizes = new Map<string, number>();
  for (const b of boxes) {
    if (!isPlaceholderBox(b, dominant)) continue;
    sizes.set(b.key, (sizes.get(b.key) ?? 0) + 1);
  }
  return Math.max(0, ...sizes.values());
}

/** The site's own error screen, rendered client-side so the HTTP status and raw HTML looked fine. */
export const APP_ERROR_PATTERNS = [/something went wrong/i, /a server error prevented/i, /an unexpected error (has )?occurred/i, /application error/i, /this page isn.t working/i, /please refresh the page/i];

export function classify(facts: RenderFacts, targetHost: string): CheckResult {
  if (facts.navError) {
    if (/ERR_TOO_MANY_REDIRECTS|reload loop/i.test(facts.navError)) return { ok: false, reason: "redirect_loop", detail: facts.navError };
    return { ok: false, reason: "nav_error", detail: facts.navError };
  }

  // The archive throttling or down is retryable archive trouble; the run's backoff and breaker handle it.
  if (isTransientArchiveStatus(facts.httpStatus)) return { ok: false, reason: "archive_error", detail: `archive status ${facts.httpStatus}` };
  if (facts.httpStatus !== undefined && facts.httpStatus >= 400) {
    return { ok: false, reason: "http_error", detail: `status ${facts.httpStatus}` };
  }

  const text = `${facts.title}\n${facts.bodyTextSample}`;
  const outage = WAYBACK_OUTAGE_PATTERNS.find((re) => re.test(text));
  if (outage) return { ok: false, reason: "archive_error", detail: `archive outage page: ${facts.title.slice(0, 60)}` };
  if (WAYBACK_ERROR_PATTERNS.some((re) => re.test(text))) {
    return { ok: false, reason: "wayback_error_page", detail: facts.title };
  }

  const landed = parseArchiveUrl(facts.finalUrl);
  if (landed) {
    let host: string | null = null;
    try { host = new URL(landed.original).hostname; } catch { host = null; }
    if (host && !sameSite(targetHost, host)) {
      return { ok: false, reason: "redirect_offsite", detail: host };
    }
    // Playback may follow an archived redirect to the nearest capture of its target, which can be months away.
    if (facts.requestedTimestamp && facts.requestedTimestamp.length === 14 && landed.timestamp.length === 14) {
      const days = timestampDriftDays(facts.requestedTimestamp, landed.timestamp);
      if (days > THRESHOLDS.maxDriftDays) return { ok: false, reason: "redirect_drift", detail: `landed on ${landed.timestamp}, ${Math.round(days)} days from ${facts.requestedTimestamp}` };
    }
  }

  const wallInTitle = BOT_WALL_PATTERNS.find((re) => re.test(facts.title));
  const wallInBody = facts.visibleTextLength < THRESHOLDS.botWallMaxVisibleText ? BOT_WALL_PATTERNS.find((re) => re.test(facts.bodyTextSample)) : undefined;
  const wall = wallInTitle ?? wallInBody;
  if (wall) return { ok: false, reason: "bot_wall", detail: `matches ${wall.source.slice(0, 40)}` };

  // Structural error screens: a framework error boundary or a status-code title, on a page with almost no links.
  if (facts.viewportLinks !== undefined && facts.viewportLinks < THRESHOLDS.errorPageMaxViewportLinks) {
    if (facts.frameworkError) return { ok: false, reason: "error_page", detail: `${facts.frameworkError} with ${facts.viewportLinks} viewport links` };
    if (STATUS_TITLE.test(facts.title)) return { ok: false, reason: "error_page", detail: `title "${facts.title.slice(0, 60)}" with ${facts.viewportLinks} viewport links` };
  }

  if (facts.visibleTextLength < THRESHOLDS.minVisibleText) {
    return { ok: false, reason: "blank_page", detail: `visible text ${facts.visibleTextLength} chars` };
  }
  if (facts.uniformFraction > THRESHOLDS.blankUniformFraction) {
    return { ok: false, reason: "blank_page", detail: `${(facts.uniformFraction * 100).toFixed(1)}% one colour` };
  }
  if (facts.placeholderBoxes !== undefined && facts.heroVisibleTextLength !== undefined && facts.placeholderBoxes >= THRESHOLDS.skeletonBoxes) {
    const littleText = facts.heroVisibleTextLength < THRESHOLDS.skeletonMaxHeroText;
    const noImages = facts.viewportImages === 0 && facts.placeholderBoxes >= THRESHOLDS.skeletonBoxesNoImages;
    if (littleText || noImages) {
      return { ok: false, reason: "blank_page", detail: `loading skeleton: ${facts.placeholderBoxes} placeholder boxes, hero visible text ${facts.heroVisibleTextLength} chars, ${facts.viewportImages ?? "?"} images` };
    }
  }
  if (facts.heroVisibleTextLength !== undefined && facts.heroVisibleTextLength < THRESHOLDS.errorPageMaxHeroText && APP_ERROR_PATTERNS.some((re) => re.test(facts.bodyTextSample))) {
    return { ok: false, reason: "error_page", detail: `application error: ${facts.bodyTextSample.slice(0, 80)}` };
  }
  if (
    facts.heroVisibleTextLength !== undefined &&
    facts.uniformFraction > THRESHOLDS.sparseUniformFraction &&
    facts.heroVisibleTextLength < THRESHOLDS.minHeroVisibleText
  ) {
    return { ok: false, reason: "blank_page", detail: `${(facts.uniformFraction * 100).toFixed(1)}% one colour and hero visible text ${facts.heroVisibleTextLength} chars` };
  }

  const cssTotal = facts.cssOk + facts.cssFailed;
  if (facts.stylesheetLinks > 0) {
    if (facts.cssOk === 0) return { ok: false, reason: "missing_css", detail: `${facts.stylesheetLinks} stylesheet links, none loaded` };
    if (cssTotal > 0 && facts.cssFailed / cssTotal > THRESHOLDS.maxCssFailFraction) {
      return { ok: false, reason: "missing_css", detail: `${facts.cssFailed}/${cssTotal} stylesheets failed` };
    }
  }

  // Unstyled is a per-capture signal with four conditions: nothing loaded, UA font, no rules anywhere, no
  // <font>/bgcolor. A plain site by design fails it every month (facts.plainStyling says so); a broken
  // month fails it alone. Telling those apart is cross-month work for the run, not this function.
  const uaFont = /^"?times/i.test(facts.bodyFontFamily.trim());
  const noRules = facts.styleRuleCount === undefined || facts.styleRuleCount === 0;
  if (facts.cssOk === 0 && uaFont && noRules && !facts.legacyStyling) {
    return { ok: false, reason: "unstyled", detail: `no CSS, ${facts.styleRuleCount ?? "?"} rules, body font ${facts.bodyFontFamily}${facts.plainStyling ? " (plain by design?)" : ""}` };
  }
  // Default-blue links alone are a choice some plain sites make; with a failed stylesheet they are a symptom.
  if (
    facts.linkCount !== undefined && facts.defaultLinkCount !== undefined && facts.cssFailed > 0 &&
    facts.linkCount >= THRESHOLDS.minLinksForUnstyled &&
    facts.defaultLinkCount / facts.linkCount >= THRESHOLDS.maxDefaultLinkFraction
  ) {
    return { ok: false, reason: "unstyled", detail: `${facts.defaultLinkCount}/${facts.linkCount} links in default blue with ${facts.cssFailed} failed stylesheets` };
  }

  return { ok: true };
}
