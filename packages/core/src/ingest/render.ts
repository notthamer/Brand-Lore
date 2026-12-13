import type { Browser, Frame, Page } from "playwright";
import { PNG } from "pngjs";
import { ICON_PROBE_VERSION, MOTION_PROBE_VERSION } from "./types.js";
import type { CtaCandidate, IconProbe, IconProbeFontGlyph, IconProbeImage, IconProbeSvg, MotionProbe, MotionProbeHeader, MotionProbeScrollSample, MotionProbeTimeSample, MotionProbeTrack, MotionProbeVideo, RenderFacts } from "./types.js";
import { RetryableError, sleep } from "../util/backoff.js";
import { isArchiveStylesheet } from "../extract/pagecss.js";
import { type BoxColour, CLOSE_TEXT_RE, countPlaceholderBoxes, FRAMEWORK_ERROR_SELECTORS, isTransientArchiveStatus, parseArchiveUrl, type Rgb, SCRIPT_WEIGHTS, THRESHOLDS } from "./checks.js";
import { decodeBody } from "../util/decode.js";
import { frameChange, sampleLuma, STABLE_SHARE } from "./settle.js";
import { pacedFetch } from "../util/pace.js";

export const VIEWPORT = { width: 1440, height: 900 };
const MAX_FULL_HEIGHT = 12000;
const NAV_TIMEOUT_MS = 45_000;
const IDLE_TIMEOUT_MS = 15_000;
/** Extra wait for a page the archive is serving slowly: every asset of an archived page comes through the archive, and on a slow
 * day a Webflow homepage's ~190 requests took 85 s to reach DOMContentLoaded (2026-12-10), past NAV_TIMEOUT_MS. */
const SLOW_ARCHIVE_EXTRA_MS = 75_000;
/** Visible characters that make a page that never finished loading still worth rendering: its HTML is parsed and painting. */
const SLOW_PAGE_MIN_TEXT = 80;
/** How long the first screen's images, videos and fonts get to arrive (the archive serves them slowly on a bad day). */
const SETTLE_MEDIA_MS = 30_000;
/** Then how long the screen gets to stop changing (an intro animation, a preloader, a fade-in), sampled every SETTLE_STEP_MS. */
const SETTLE_STABLE_MS = 8_000;
const SETTLE_STEP_MS = 600;
/** More main-frame navigations than this during one load is a page reloading itself forever. */
const MAX_NAVIGATIONS = 3;
/** The waits one page may spend on an archive that refuses its stylesheets, before the page goes back to the run's own backoff. */
export const CSS_WAITS_MS = [5_000, 15_000, 30_000];
/** If the archive's front door takes longer than this, a page timeout was the archive, not the page. */
const PROBE_TIMEOUT_MS = 8_000;
const FULL_JPEG_QUALITY = 80;
/** Button-like viewport elements handed to the extract package, unscored. */
export const MAX_CTA_CANDIDATES = 8;
/** Text-free viewport boxes sampled for the skeleton test; bounds the payload on card-heavy pages. */
const MAX_BOX_SAMPLES = 400;
const ALLOWED_HOSTS = new Set(["web.archive.org", "web-static.archive.org"]);
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export interface CssAsset { url: string; status: number; body: string }
interface RawCss { url: string; status: number; bytes: Buffer; contentType: string }

export interface RenderResult {
  facts: RenderFacts;
  /** `full` is a JPEG; `hero` stays PNG because the blank check samples its pixels. */
  artifacts?: { html: string; css: CssAsset[]; hero: Buffer; full: Buffer };
}

export const archiveUrl = (timestamp: string, original: string) => `https://web.archive.org/web/${timestamp}if_/${original}`;

const isCssUrl = (url: string) => /\/web\/\d+cs_\//.test(url) || /\.css(\?|$)/i.test(url);

export const isTimeoutError = (msg: string) => /Timeout \d+ms exceeded/i.test(msg);

/**
 * Fraction of sampled pixels that share the dominant (coarsely quantised) colour, and that colour: the
 * most frequent exact colour among the pixels of the winning 4-bit bucket. The dominant colour is the
 * reference for placeholder boxes, so it must be the page's own colour. The bucket centre was not (pure
 * white read as #f8f8f8, pure black as #080808, so a black page's own boxes counted as placeholders), and
 * the bucket mean is not either when light skeleton boxes (#f0f0f0..#f5f5f5) share white's bucket and
 * drag the mean towards themselves.
 */
export function heroStats(png: Buffer): { uniformFraction: number; dominant: Rgb } {
  const img = PNG.sync.read(png);
  const counts = new Map<number, number>();
  let total = 0;
  const step = 4; // every 4th pixel, plenty for a blank test
  for (let y = 0; y < img.height; y += step) {
    for (let x = 0; x < img.width; x += step) {
      const i = (img.width * y + x) << 2;
      const key = ((img.data[i] >> 4) << 8) | ((img.data[i + 1] >> 4) << 4) | (img.data[i + 2] >> 4);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      total++;
    }
  }
  let max = 0;
  let maxKey = -1;
  for (const [key, n] of counts) if (n > max) { max = n; maxKey = key; }
  if (maxKey < 0) return { uniformFraction: 1, dominant: { r: 255, g: 255, b: 255 } };
  // Second pass over the same samples: the commonest exact colour inside the winning bucket.
  const exact = new Map<number, number>();
  for (let y = 0; y < img.height; y += step) {
    for (let x = 0; x < img.width; x += step) {
      const i = (img.width * y + x) << 2;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      if ((((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)) !== maxKey) continue;
      const rgb = (r << 16) | (g << 8) | b;
      exact.set(rgb, (exact.get(rgb) ?? 0) + 1);
    }
  }
  let best = 0;
  let bestRgb = 0;
  for (const [rgb, n] of exact) if (n > best) { best = n; bestRgb = rgb; }
  const dominant = { r: (bestRgb >> 16) & 255, g: (bestRgb >> 8) & 255, b: bestRgb & 255 };
  return { uniformFraction: total ? max / total : 1, dominant };
}

/** Fraction of sampled pixels that share the dominant colour. */
export function uniformFraction(png: Buffer): number {
  return heroStats(png).uniformFraction;
}

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
const toHex = (c: Rgb) => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;

/**
 * Let the first screen finish arriving before it is shot, as a visitor would have seen it (ingest/settle.ts says why). First its
 * media: every image in the first screen complete (one that failed is asked for again, at once and then after two pauses,
 * since archive assets fail transiently), every video filling a fifth of it or more at a frame, the web fonts loaded. Then the screen itself: small frames
 * every SETTLE_STEP_MS until two in a row barely differ, with videos and canvases masked (a looping hero never holds still), which
 * lets an intro animation or a preloader play out. Nothing is started or reloaded; the page's own scripts decide what plays.
 */
async function settleFirstScreen(page: Page): Promise<NonNullable<RenderFacts["settle"]>> {
  const t0 = Date.now();
  const media = await page.evaluate(async (ms: number) => {
    const sleep = (t: number) => new Promise((r) => setTimeout(r, t)), until = Date.now() + ms;
    const inView = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
    const imgs = [...document.images].filter((im) => inView(im) && !!im.currentSrc);
    const failed = () => imgs.filter((im) => im.complete && im.naturalWidth === 0);
    const askAgain = () => { for (const im of failed()) { const s = im.src; im.src = ""; im.src = s; } };
    askAgain();
    const vids = [...document.querySelectorAll("video")].filter((v) => {
      const r = v.getBoundingClientRect();
      return inView(v) && r.width * r.height >= innerWidth * innerHeight * 0.2 && !!(v.currentSrc || v.querySelector("source"));
    });
    const pending = () => imgs.some((im) => !im.complete) || vids.some((v) => v.readyState < 2 && !v.error);
    while (Date.now() < until && pending()) await sleep(250);
    // a picture the archive refused is asked for again after a pause, twice at most: its refusals pass in seconds, and asking at
    // once (above) meets the same refusal (owner's run of 2026-12-14: the page arrived, its pictures did not)
    for (const wait of [2500, 6000]) {
      if (!failed().length || Date.now() + wait >= until) break;
      await sleep(wait); askAgain();
      while (Date.now() < until && pending()) await sleep(250);
    }
    await Promise.race([document.fonts.ready, sleep(Math.max(0, until - Date.now()))]);
    return { imagesBroken: imgs.filter((im) => !im.complete || im.naturalWidth === 0).length, videosReady: vids.every((v) => v.readyState >= 2) };
  }, SETTLE_MEDIA_MS).catch(() => ({ imagesBroken: 0, videosReady: true }));
  const mask = [page.locator("video"), page.locator("canvas")];
  const frame = async () => sampleLuma(await page.screenshot({ type: "png", mask, maskColor: "#808080" }).catch(() => Buffer.alloc(0)));
  let stable = false, prev = await frame();
  for (const until = Date.now() + SETTLE_STABLE_MS; prev && Date.now() < until; ) {
    await page.waitForTimeout(SETTLE_STEP_MS);
    const next = await frame(); if (!next) break;
    if (frameChange(prev, next) < STABLE_SHARE) { stable = true; break; }
    prev = next;
  }
  return { ms: Date.now() - t0, ...media, stable };
}

/**
 * Stylesheets the browser could not get from a slow archive, fetched again here (paced, 45 s, one retry) and added to the page,
 * so a readable capture is not judged unstyled for one sheet the archive was slow to send (2026-08 failed twice on
 * one stylesheet, 2026-12-10). Only archive URLs; the archive rewrites a sheet's own url() references to absolute archive paths,
 * so the added sheet's fonts and images still resolve. A sheet recovered this way counts as loaded.
 * A throttled archive (429, 5xx) is waited out: two tries a second apart both met the same refusal and lost three sheets of four
 * on ten months of one brand (2026-12-10). The waits are shared by the page's sheets, so a bad day costs a page 50 s, not 50 s a sheet.
 */
export async function recoverStylesheets(
  page: Pick<Page, "addStyleTag">, failedCss: Map<string, number | string>, rawCss: RawCss[],
  io: { fetch: (url: string) => Promise<Response>; sleep: (ms: number) => Promise<unknown> } = { fetch: (u) => pacedFetch(u, { timeoutMs: 45_000 }), sleep },
): Promise<void> {
  const waits = [...CSS_WAITS_MS];
  for (const url of [...failedCss.keys()].slice(0, 6)) {
    if (!/^https:\/\/web\.archive\.org\/web\//.test(url)) continue;
    for (let attempt = 0; attempt < 2 + CSS_WAITS_MS.length; attempt++) {
      try {
        const res = await io.fetch(url);
        const type = res.headers.get("content-type") ?? "";
        if (!res.ok) {
          failedCss.set(url, res.status);
          if (isTransientArchiveStatus(res.status)) { const ms = waits.shift(); if (ms === undefined) break; await io.sleep(ms); continue; }
          if (attempt >= 1) break;
          continue;
        }
        if (!(type.includes("text/css") || isCssUrl(url))) break;
        const bytes = Buffer.from(await res.arrayBuffer()), text = bytes.toString("utf8");
        if (/^\s*</.test(text)) { if (attempt >= 1) break; continue; } // an HTML error page, not a sheet
        await page.addStyleTag({ content: text });
        rawCss.push({ url, status: res.status, bytes, contentType: type || "text/css" });
        failedCss.delete(url);
        break;
      } catch { if (attempt >= 1) break; /* slow or refused: once more, then leave it failed */ }
    }
  }
}

/** Can the archive answer at all right now? Decides whether a page timeout is ours to retry. */
async function archiveResponsive(): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch("https://web.archive.org/", { method: "HEAD", signal: ctl.signal });
    return res.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Fixed layers covering at least this share of the viewport are overlays, never entrance animations to finish. */
const OVERLAY_VIEWPORT_SHARE = 0.5;
/** An inline transform offset beyond this is layout (a carousel slide parked a viewport away), not an entrance. */
const ENTRANCE_MAX_SHIFT_PX = 80;

/**
 * Dismiss modals that cover the page (welcome dialogs, cookie walls, launch splashes): a dialog or a fixed layer
 * with an explicit close control, plus its dimmed backdrop. Run twice, because engagement overlays appear on a
 * timer or on scroll, after the first pass. The page underneath is the capture. A layer that contains the page's
 * first h1 is the hero, however it is positioned, and is never hidden. Only layers the visitor can see count:
 * a closed modal kept at visibility:hidden or opacity 0, or a drawer parked off-screen, is left alone and does
 * not unlock the backdrop rule.
 */
export async function hideModals(page: Page): Promise<number> {
  // No helper functions inside the evaluate (tsx wraps them in __name, which does not exist in the page).
  return page.evaluate((args: { viewportHeight: number; closeText: string }) => {
    const vw = window.innerWidth;
    const vh = args.viewportHeight;
    const closeRe = new RegExp(args.closeText, "iu");
    const firstH1 = document.querySelector("h1");
    let n = 0;
    for (const el of Array.from(document.body.querySelectorAll('[role="dialog"],[aria-modal="true"],dialog[open]'))) {
      if (firstH1 && el.contains(firstH1)) continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height < vw * vh * 0.2) continue;
      if (!(r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw)) continue;
      let seen = getComputedStyle(el).visibility !== "hidden";
      for (let a: Element | null = el; seen && a && a !== document.documentElement; a = a.parentElement) {
        if (parseFloat(getComputedStyle(a).opacity) < 0.05) seen = false;
      }
      if (!seen) continue;
      (el as HTMLElement).style.setProperty("display", "none", "important");
      n++;
    }
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("div,section,aside"))) {
      if (el.style.display === "none") continue;
      if (firstH1 && el.contains(firstH1)) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" || cs.display === "none") continue;
      if (cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      const share = (r.width * r.height) / (vw * vh);
      const z = parseInt(cs.zIndex, 10) || 0;
      // An explicit close affordance: labelled or classed close/dismiss, or a control whose whole text is × or Close.
      // A bare <button> is not one; heroes have buttons too.
      let hasClose = Boolean(el.querySelector('[aria-label*="close" i],[aria-label*="dismiss" i],[class*="close" i],[class*="dismiss" i]'));
      if (!hasClose) {
        for (const b of Array.from(el.querySelectorAll('button,[role="button"],a'))) {
          const t = (b.textContent ?? "").replace(/\s+/g, " ").trim();
          const label = (b.getAttribute("aria-label") ?? "").trim();
          if ((t.length > 0 && t.length <= 12 && closeRe.test(t)) || (label.length > 0 && closeRe.test(label))) { hasClose = true; break; }
        }
      }
      const named = /overlay|modal|lightbox|dialog|popup|interstitial|takeover|splash/i.test(`${el.id} ${el.className}`);
      // Translucent in any colour syntax Chromium serialises: rgba(r, g, b, a) or a trailing "/ a" (oklch, oklab, color()).
      const am = /\/\s*([\d.]+)(%?)\s*\)\s*$/.exec(cs.backgroundColor) ?? /^rgba\([^)]*,\s*([\d.]+)(%?)\s*\)$/.exec(cs.backgroundColor);
      const alpha = am ? parseFloat(am[1]) / (am[2] ? 100 : 1) : 1;
      const backdrop = (alpha > 0 && alpha < 1) || cs.backdropFilter !== "none";
      const fullScreen = r.width >= vw * 0.9 && r.height >= vh * 0.9;
      let hideIt = false;
      // A named overlay panel can be narrower than the viewport (a welcome card can sit in a page container).
      if (named && hasClose && z >= 1000 && share >= 0.3) hideIt = true;
      else if (fullScreen && n > 0 && backdrop) hideIt = true;
      else if (fullScreen && ((named && hasClose) || (z >= 100 && hasClose) || (named && z >= 100))) hideIt = true;
      if (hideIt) { el.style.setProperty("display", "none", "important"); n++; }
    }
    return n;
  }, { viewportHeight: VIEWPORT.height, closeText: CLOSE_TEXT_RE.source }).catch(() => 0);
}

/**
 * Trigger lazy loading, then return to the top for the hero shot. Every scroll is instant and the page's own
 * scroll-behavior is overridden: with html{scroll-behavior:smooth} (Tailwind scroll-smooth) the steps never got
 * far down and the DOM was measured mid-way back up, with the hero CTA above the viewport.
 * `onStep` runs at each step after the scroll has settled (the motion probe's step), before the next scroll.
 */
export async function scrollForLazyLoad(page: Page, opts: { onStep?: () => Promise<void> } = {}): Promise<void> {
  const height = await page.evaluate(() => {
    document.documentElement.style.setProperty("scroll-behavior", "auto", "important");
    if (document.body) document.body.style.setProperty("scroll-behavior", "auto", "important");
    // the archive draws its own bar on a page it redirected (the if_ address is lost on the way): never part of the brand's page
    for (const id of ["wm-ipp-base", "wm-ipp", "wm-ipp-print", "donato"]) document.getElementById(id)?.style.setProperty("display", "none", "important");
    return document.documentElement.scrollHeight;
  }).catch(() => 0);
  for (let y = 0; y < Math.min(height, MAX_FULL_HEIGHT); y += 700) {
    await page.evaluate((top: number) => { window.scrollTo({ top, left: 0, behavior: "instant" }); }, y).catch(() => {});
    await page.waitForTimeout(120);
    if (opts.onStep) await opts.onStep();
  }
  await page.evaluate(() => { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); }).catch(() => {});
}

/**
 * Finish entrance animations that never ran. Animation libraries hide elements with inline styles (opacity 0,
 * blur, translate) and reveal them from JavaScript; when that script was never archived the words stay invisible
 * forever (linear.app 2026). Inline styles only: UI meant to be hidden by stylesheet rules is left alone. Overlays
 * faded out by script the same way (a GSAP autoAlpha preloader, menu or modal) are left hidden too: anything at
 * z-index 1000 or more, and fixed layers covering most of the viewport. A transform is cleared only when it is a
 * small offset or a scale, so a carousel's inline translate keeps its slides where they were.
 */
export async function finishAnimations(page: Page): Promise<number> {
  return page.evaluate((args: { overlayShare: number; maxShift: number }) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let n = 0;
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("[style]"))) {
      const s = el.style;
      const hiddenByOpacity = s.opacity !== "" && parseFloat(s.opacity) < 0.1;
      const hiddenByVisibility = s.visibility === "hidden";
      if (!hiddenByOpacity && !hiddenByVisibility) continue;
      const cs = getComputedStyle(el);
      if ((parseInt(cs.zIndex, 10) || 0) >= 1000) continue;
      if (cs.position === "fixed") {
        const r = el.getBoundingClientRect();
        const w = Math.min(r.right, vw) - Math.max(r.left, 0);
        const h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
        if (w > 0 && h > 0 && w * h >= vw * vh * args.overlayShare) continue;
      }
      // Computed transform is a matrix whatever the inline syntax (translate, %, scale): offsets in px at
      // e,f (2d) or m41,m42 (3d); anything off the diagonal is a rotation or skew and is left alone.
      const t = cs.transform;
      let clearTransform = false;
      if (s.transform !== "" && t && t !== "none") {
        const nums = t.slice(t.indexOf("(") + 1, t.lastIndexOf(")")).split(",");
        const is3d = t.indexOf("matrix3d") === 0;
        const tx = parseFloat(nums[is3d ? 12 : 4]) || 0;
        const ty = parseFloat(nums[is3d ? 13 : 5]) || 0;
        let offDiagonal = 0;
        for (const k of is3d ? [1, 2, 4, 6, 8, 9] : [1, 2]) offDiagonal += Math.abs(parseFloat(nums[k]) || 0);
        clearTransform = Math.abs(tx) < args.maxShift && Math.abs(ty) < args.maxShift && offDiagonal < 1e-6;
      }
      s.opacity = ""; s.visibility = ""; s.filter = ""; s.clipPath = "";
      if (clearTransform) s.transform = "";
      n++;
    }
    return n;
  }, { overlayShare: OVERLAY_VIEWPORT_SHARE, maxShift: ENTRANCE_MAX_SHIFT_PX }).catch(() => 0);
}

/**
 * Everything measured in the live DOM after the scroll, the animation reset and the first modal pass.
 * No inner functions of any kind inside page.evaluate callbacks: tsx/esbuild wraps them in a __name() helper
 * that does not exist in the page and throws "ReferenceError: __name is not defined".
 */
export async function measureDom(page: Page) {
  return page.evaluate((args: { vh: number; han: string; hanWeight: number; kana: string; kanaWeight: number; errorSelectors: string; maxCta: number; maxBoxes: number }) => {
    const vh = args.vh;
    // Every viewport test is two-dimensional: inactive carousel slides at x >= 1440 (or negative in RTL
    // sliders) and left:-9999px skip links are not in the first viewport.
    const vw = window.innerWidth;
    const HAN = new RegExp(args.han, "u");
    const KANA = new RegExp(args.kana, "u");
    const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE"]);
    let visible = 0;
    let hero = 0;
    let visibleChars = 0;
    let heroChars = 0;
    for (const el of document.body.querySelectorAll("*")) {
      if (SKIP.has(el.tagName)) continue;
      let own = "";
      for (const node of el.childNodes) if (node.nodeType === Node.TEXT_NODE) own += node.textContent ?? "";
      own = own.replace(/\s+/g, " ").trim();
      if (!own) continue;
      // Really visible: the element and every ancestor displayed, not hidden, above 5% opacity, with a box.
      let shown = true;
      for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) { shown = false; break; }
      }
      if (!shown) continue;
      const r = el.getBoundingClientRect();
      // Wider and taller than 1px: sr-only text is clipped to a 1px box and is not visible copy.
      if (!(r.width > 1 && r.height > 1)) continue;
      // Script weight per text node: Han 3, Kana and Hangul 2.5, else 1. A 60-character Japanese hero is a full headline.
      let w = 0;
      for (const ch of own) w += HAN.test(ch) ? args.hanWeight : KANA.test(ch) ? args.kanaWeight : 1;
      visible += w;
      visibleChars += own.length;
      if (r.top < vh && r.bottom > 0 && r.right > 0 && r.left < vw) { hero += w; heroChars += own.length; }
    }
    // Loading skeletons: text-free, same-sized boxes in the viewport. Their colours are reported raw and
    // judged in Node against the hero's dominant colour, so dark skeletons count as well as light ones.
    // Chromium serialises CSS Color 4 values in their own space (Tailwind v4 grays are oklch()), so each
    // colour is painted on a 1x1 canvas and read back as sRGB; its alpha is read from the string, where it is exact.
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const paint = canvas.getContext("2d", { willReadFrequently: true });
    const boxes: { key: string; r: number; g: number; b: number; a: number }[] = [];
    for (const el of document.body.querySelectorAll("div,span,a,li,article,section")) {
      if (!paint) break;
      if ((el.textContent ?? "").trim()) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 60 || r.top > vh || r.bottom < 0 || !(r.right > 0 && r.left < vw)) continue;
      const cs = getComputedStyle(el);
      // The background colour, or when that is transparent the first colour of a gradient (a shimmer).
      let colour = cs.backgroundColor;
      let px: Uint8ClampedArray | null = null;
      for (let pass = 0; pass < 2; pass++) {
        paint.clearRect(0, 0, 1, 1);
        paint.fillStyle = "rgba(0, 0, 0, 0)";
        paint.fillStyle = colour;
        paint.fillRect(0, 0, 1, 1);
        const d = paint.getImageData(0, 0, 1, 1).data;
        if (d[3] > 0) { px = d; break; }
        const gm = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/.exec(pass === 0 ? cs.backgroundImage : "");
        if (!gm) break;
        colour = gm[0];
      }
      if (!px) continue;
      const am = /\/\s*([\d.]+)(%?)\s*\)\s*$/.exec(colour) ?? /^rgba\([^)]*,\s*([\d.]+)(%?)\s*\)$/.exec(colour);
      const alpha = am ? parseFloat(am[1]) / (am[2] ? 100 : 1) : px[3] / 255;
      boxes.push({ key: `${Math.round(r.width / 10)}x${Math.round(r.height / 10)}`, r: px[0], g: px[1], b: px[2], a: alpha });
      if (boxes.length >= args.maxBoxes) break;
    }
    // Skeleton components mark themselves: aria-busy="true" wrappers (shimmer cards) or progress bars.
    let busyBoxes = 0;
    for (const el of document.body.querySelectorAll('[aria-busy="true"],[role="progressbar"]')) {
      const r = el.getBoundingClientRect();
      if (r.width >= 40 && r.height >= 10 && r.top < vh && r.bottom > 0 && r.right > 0 && r.left < vw) busyBoxes++;
    }
    // The most prominent call-to-action in the viewport, measured here because token extractors see styled
    // links as links (pill CTAs are often anchors): colour, corners and shadow of the brand's main button.
    let ctaProbe: { text: string; backgroundColor: string; color: string; borderRadius: string; boxShadow: string; fontWeight: string; height: number } | undefined;
    let ctaBest = -1;
    // Up to maxCta opaque button-like elements, in document order, one per text and colour, unscored: the
    // extract package ranks them with its own language-independent scorer.
    const ctaCandidates: { text: string; href: string; className: string; type: string; area: number; top: number; height: number; backgroundColor: string; color: string; borderRadius: string; boxShadow: string; fontWeight: string }[] = [];
    const seenCta = new Set<string>();
    // Radius distribution of real buttons in the viewport, area-weighted, pill judged by proportion.
    const buttonRadii: Record<string, number> = {};
    for (const el of Array.from(document.body.querySelectorAll("a,button"))) {
      const label = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!label || label.length > 40) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 60 || r.height < 28 || r.width > 480 || r.top > vh || r.bottom < 0 || !(r.right > 0 && r.left < vw)) continue;
      const cs = getComputedStyle(el);
      const bg = cs.backgroundColor;
      if (!bg || bg === "transparent") continue;
      // Alpha from rgba(r, g, b, a) or a trailing "/ a" (oklch, oklab, color()): a Tailwind v4 bg-white/10 is a ghost.
      const am = /\/\s*([\d.]+)(%?)\s*\)\s*$/.exec(bg) ?? /^rgba\([^)]*,\s*([\d.]+)(%?)\s*\)$/.exec(bg);
      const alpha = am ? parseFloat(am[1]) / (am[2] ? 100 : 1) : 1;
      if (alpha < 0.5) continue; // transparent, ghost buttons and badges
      const rpx = parseFloat(cs.borderRadius) || 0;
      const bucket = rpx >= r.height / 2 - 1 || rpx >= 999 ? "full" : rpx <= 0 ? "none" : rpx <= 4 ? "small" : rpx <= 12 ? "medium" : "large";
      buttonRadii[bucket] = (buttonRadii[bucket] ?? 0) + Math.round(r.width * r.height);
      if (ctaCandidates.length < args.maxCta && !seenCta.has(`${label}|${bg}`)) {
        seenCta.add(`${label}|${bg}`);
        const href = (el.getAttribute("href") ?? "").replace(/^(?:https?:\/\/web\.archive\.org)?\/web\/\d{1,14}[a-z_]*\//, "");
        ctaCandidates.push({
          text: label.slice(0, 40), href: href.slice(0, 200), className: (el.getAttribute("class") ?? "").slice(0, 200), type: el.getAttribute("type") ?? "",
          area: Math.round(r.width * r.height), top: Math.round(r.top), height: Math.round(r.height),
          backgroundColor: bg, color: cs.color, borderRadius: cs.borderRadius, boxShadow: cs.boxShadow, fontWeight: cs.fontWeight,
        });
      }
      const ctaWord = /\b(start|sign ?up|get started|get|try|create|contact|book|buy|join|download|request|talk|demo|subscribe|apply|deploy|search|explore|shop|learn)\b/i.test(label);
      const score = (ctaWord ? 10 : 0) + Math.min(6, (r.width * r.height) / 4000) + (r.top < vh * 0.7 ? 3 : 0) + (parseInt(cs.fontWeight, 10) >= 500 ? 1 : 0);
      if (score > ctaBest) {
        ctaBest = score;
        ctaProbe = { text: label.slice(0, 40), backgroundColor: bg, color: cs.color, borderRadius: cs.borderRadius, boxShadow: cs.boxShadow, fontWeight: cs.fontWeight, height: Math.round(r.height) };
      }
    }
    // Loaded imagery in the viewport: a listing grid that has not loaded shows placeholders and no images.
    let viewportImages = 0;
    for (const img of document.body.querySelectorAll("img")) {
      const r = img.getBoundingClientRect();
      if (img.naturalWidth >= 100 && r.width >= 100 && r.height >= 100 && r.top < vh && r.bottom > 0 && r.right > 0 && r.left < vw) viewportImages++;
    }
    let linkCount = 0;
    let defaultLinkCount = 0;
    let viewportLinks = 0;
    for (const a of document.body.querySelectorAll("a")) {
      if (!(a.textContent ?? "").trim()) continue;
      linkCount++;
      const color = getComputedStyle(a).color;
      if (color === "rgb(0, 0, 238)" || color === "rgb(0, 0, 255)") defaultLinkCount++;
      const r = a.getBoundingClientRect();
      if (r.width > 1 && r.height > 1 && r.top < vh && r.bottom > 0 && r.right > 0 && r.left < vw) viewportLinks++;
    }
    // Framework error screens by structure, not by the language of the apology.
    let frameworkError = "";
    for (const sel of args.errorSelectors.split(",")) {
      if (document.querySelector(sel)) { frameworkError = sel; break; }
    }
    // Styling the page asked for: rules in every readable sheet, and pre-CSS markup (<font>, bgcolor).
    let styleRuleCount = 0;
    for (const sheet of Array.from(document.styleSheets)) {
      const owner = sheet.ownerNode as Element | null;
      if (owner && owner.tagName === "LINK" && (owner as HTMLLinkElement).href.includes("/_static/")) continue;
      try { styleRuleCount += sheet.cssRules.length; } catch { /* unreadable sheet */ }
    }
    const legacyStyling = Boolean(document.querySelector("font,[bgcolor]"));
    let stylesheetLinks = 0;
    for (const l of document.querySelectorAll('link[rel~="stylesheet"]')) {
      if (!(l as HTMLLinkElement).href.includes("/_static/")) stylesheetLinks++;
    }
    const text = (document.body?.innerText ?? "").replace(/\s+/g, " ").trim();
    return {
      title: document.title ?? "",
      bodyTextSample: text.slice(0, 2000),
      innerTextLength: text.length,
      visibleTextLength: visible,
      visibleTextChars: visibleChars,
      heroVisibleTextLength: hero,
      heroVisibleTextChars: heroChars,
      linkCount,
      defaultLinkCount,
      viewportLinks,
      frameworkError,
      boxes,
      busyBoxes,
      viewportImages,
      ctaProbe,
      ctaCandidates,
      buttonRadii,
      styleRuleCount,
      legacyStyling,
      stylesheetLinks,
      bodyFontFamily: document.body ? getComputedStyle(document.body).fontFamily : "",
      characterSet: document.characterSet,
      scrollHeight: document.documentElement.scrollHeight,
    };
  }, {
    vh: VIEWPORT.height,
    han: SCRIPT_WEIGHTS.han.pattern, hanWeight: SCRIPT_WEIGHTS.han.weight,
    kana: SCRIPT_WEIGHTS.kana.pattern, kanaWeight: SCRIPT_WEIGHTS.kana.weight,
    errorSelectors: FRAMEWORK_ERROR_SELECTORS, maxCta: MAX_CTA_CANDIDATES, maxBoxes: MAX_BOX_SAMPLES,
  });
}

// ---- Render probes: what moved while the page was scrolled, and how its icons are drawn. ----
// Read-only: no DOM writes (the scroll-behaviour override above is the scroll's, with or without the probe), so
// page.content() is the same with and without them. State between the motion passes lives in one window property
// holding element references, deleted by the last pass. The probes record; every threshold that turns a
// measurement into a pattern lives in extract/motion.ts and extract/icons.ts.

/** Elements scanned per probe pass, the first in document order. */
const PROBE_SCAN_MAX = 8000;
/** Gap between the two transform samples taken before the scroll: what moves in it moves on time, not scroll. */
export const PROBE_TIME_GAP_MS = 250;
/**
 * The probe's icon box, px: an <img> or <video> drawn no larger than this on both sides is recorded as an icon
 * candidate, and such a video is not a video. Twice the 48 px icon box of the plan, so extract/icons.ts keeps its
 * own threshold with headroom: a 3D icon video is drawn in a 72 px box with the glyph about 48 px inside it.
 */
export const ICON_PROBE_BOX_PX = 96;
/** List caps: raw lists from the page are bounded by `raw`, sorted in Node, then cut to their own cap. */
const PROBE_CAPS = { raw: 500, timeDriven: 24, scrollTranslates: 24, videos: 12, tracks: 12, svgs: 600, shapes: 64, images: 60, posters: 24, glyphFamilies: 8, glyphSizes: 16 };
const PROBE_STASH_KEY = "__brandloreMotionProbe";

type HeaderStep = MotionProbeHeader["steps"][number];
interface TimeBase { tx: number; ty: number; a: number; b: number; c: number; d: number; rs: string }
/** The motion probe's state between passes. Element references only; nothing is written to the DOM. */
interface ProbeStash {
  /** Header candidates in preference order (bar-shaped header or banner, wide fixed or sticky bars near the top, the first top bar), each measured at every step. */
  heads: { el: Element; label: string; position: string; steps: HeaderStep[] }[];
  steps: number[];
  /** Transform at the first time sample, for every element that had one. */
  t0: Map<Element, TimeBase>;
  /** Elements that moved between the two time samples. */
  timeMoved: Set<Element>;
  /** Translate at each scroll step, from the first step an element's translate was not zero. */
  tr: Map<Element, { tag: string; xs: number[]; ys: number[] }>;
  /** Every element the previous pass scanned: one first tracked now sat at translate 0 then. */
  prev: Set<Element>;
  /** Elements seen hidden with a box, on screen sideways, and those of them later seen visible near the viewport. */
  hidden: Set<Element>;
  revealed: Set<Element>;
}
type SamplePhase = "start" | "time" | "step";
interface SampleResult { ok: boolean; reducedMotion?: boolean; viewport?: { width: number; height: number }; scrollHeight?: number; timeDriven?: MotionProbeTimeSample[] }

/**
 * One motion pass over the live DOM. "start" (before the scroll, page at the top) picks the header candidates,
 * stashes every element's transform and the hidden ones; "time" (PROBE_TIME_GAP_MS later) reports what moved on time alone;
 * "step" (inside the scroll loop) records the header box, translates and hidden-to-visible changes.
 * Visibility inherits, so a hidden element's descendants are not counted again; a hidden layer stacked under a
 * visible sibling with the same box is a fading slide, not an element waiting to be revealed.
 */
async function motionSample(page: Page, phase: SamplePhase): Promise<SampleResult> {
  return page.evaluate((args: { key: string; phase: SamplePhase; maxScan: number; maxRaw: number }) => {
    const store = window as unknown as Record<string, ProbeStash | undefined>;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const sy = window.scrollY;
    const all = document.querySelectorAll("body *");
    if (args.phase === "start") {
      // Header candidates, all on screen sideways (a drawer parked at left:-2000px is not the header): the first
      // header or banner starting in the first viewport, preferring a bar-shaped one to a hero wrapped in <header>;
      // wide bar-shaped fixed or sticky elements starting in the top half of the viewport (a nav pinned outside any
      // <header>); else the first wide bar at the very top of the document. The last pass reports the one that
      // stayed on screen at the most steps, the first candidate when none did better.
      const picks: Element[] = [];
      let tallHeader: Element | null = null;
      for (const el of Array.from(document.querySelectorAll('body header,body [role="banner"]'))) {
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw && r.top + sy < vh)) continue;
        if (r.height <= vh / 2) { picks.push(el); break; }
        if (!tallHeader) tallHeader = el;
      }
      if (!picks.length && tallHeader) picks.push(tallHeader);
      let topBar: Element | null = null;
      for (let i = 0; i < all.length && i < args.maxScan && picks.length < 6; i++) {
        const el = all[i];
        const r = el.getBoundingClientRect();
        if (!(r.width >= vw / 2 && r.height >= 24 && r.height <= vh / 3 && r.right > 0 && r.left < vw)) continue;
        const pos = getComputedStyle(el).position;
        if ((pos === "fixed" || pos === "sticky") && r.top + sy < vh / 2 && picks.indexOf(el) < 0) picks.push(el);
        else if (!topBar && r.top + sy >= -1 && r.top + sy <= 8) topBar = el;
      }
      if (!picks.length && topBar) picks.push(topBar);
      const heads: ProbeStash["heads"] = [];
      for (const el of picks) {
        let label = el.tagName.toLowerCase();
        if (el.id) label += `#${el.id}`;
        const role = el.getAttribute("role");
        if (role) label += `[role=${role}]`;
        heads.push({ el, label: label.slice(0, 60), position: "", steps: [] });
      }
      store[args.key] = {
        heads, steps: [],
        t0: new Map(), timeMoved: new Set(), tr: new Map(), prev: new Set(), hidden: new Set(), revealed: new Set(),
      };
    }
    const st = store[args.key];
    if (!st) return { ok: false };
    if (args.phase === "step") {
      st.steps.push(Math.round(sy));
      for (const h of st.heads) {
        const hcs = getComputedStyle(h.el);
        if (!h.position) h.position = hcs.position;
        const r = h.el.getBoundingClientRect();
        let visible = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw && hcs.visibility !== "hidden";
        for (let a: Element | null = h.el; visible && a && a !== document.documentElement; a = a.parentElement) {
          if (parseFloat(getComputedStyle(a).opacity) < 0.1) visible = false;
        }
        h.steps.push({ scrollY: Math.round(sy), top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), visible });
      }
    }
    const seen = new Set<Element>();
    const moved: { tag: string; dx: number; dy: number; width: number; height: number; rotatesOrScales: boolean }[] = [];
    let lastHidden: Element | null = null;
    for (let i = 0; i < all.length && i < args.maxScan; i++) {
      const el = all[i];
      seen.add(el);
      const cs = getComputedStyle(el);
      // Hidden or revealed: own opacity under 0.1 or visibility hidden, with a box, on screen sideways.
      if (parseFloat(cs.opacity) < 0.1 || cs.visibility === "hidden") {
        if (!(lastHidden && lastHidden.contains(el))) {
          lastHidden = el;
          const r = el.getBoundingClientRect();
          if (st.hidden.size < args.maxScan && r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw && !/^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(el.tagName)) {
            let twin = false;
            const sibs = el.parentElement ? el.parentElement.children : null;
            for (let k = 0; sibs && !twin && k < sibs.length && k < 24; k++) {
              if (sibs[k] === el) continue;
              const scs = getComputedStyle(sibs[k]);
              if (parseFloat(scs.opacity) < 0.1 || scs.visibility === "hidden") continue;
              const q = sibs[k].getBoundingClientRect();
              twin = Math.abs(q.left - r.left) <= 2 && Math.abs(q.top - r.top) <= 2 && Math.abs(q.width - r.width) <= 2 && Math.abs(q.height - r.height) <= 2;
            }
            if (!twin) st.hidden.add(el);
          }
        }
      } else if (args.phase === "step" && st.hidden.has(el) && !st.revealed.has(el)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw && r.bottom > -vh && r.top < 2 * vh) st.revealed.add(el);
      }
      // Transform: translate from the matrix (e,f or m41,m42) plus the translate property; the linear part and
      // the rotate and scale properties tell a spin or pulse from a slide.
      const t = cs.transform;
      const tl = cs.getPropertyValue("translate");
      const rs = `${cs.getPropertyValue("rotate")}|${cs.getPropertyValue("scale")}`;
      const hasT = Boolean(t) && t !== "none";
      const hasTl = Boolean(tl) && tl !== "none";
      const hasRs = rs !== "none|none" && rs !== "|";
      const base = args.phase === "time" ? st.t0.get(el) : undefined;
      const rec = args.phase === "step" ? st.tr.get(el) : undefined;
      if (!hasT && !hasTl && !hasRs && !base && !rec) continue;
      let tx = 0, ty = 0, a = 1, b = 0, c = 0, d = 1;
      if (hasT) {
        const nums = t.slice(t.indexOf("(") + 1, t.lastIndexOf(")")).split(",");
        const is3d = t.indexOf("matrix3d") === 0;
        tx = parseFloat(nums[is3d ? 12 : 4]) || 0;
        ty = parseFloat(nums[is3d ? 13 : 5]) || 0;
        a = parseFloat(nums[0]) || 0;
        b = parseFloat(nums[1]) || 0;
        c = parseFloat(nums[is3d ? 4 : 2]) || 0;
        d = parseFloat(nums[is3d ? 5 : 3]) || 0;
      }
      if (hasTl) {
        const parts = tl.trim().split(/\s+/);
        const he = el as HTMLElement;
        for (let k = 0; k < parts.length && k < 2; k++) {
          const v = parseFloat(parts[k]) || 0;
          const px = parts[k].endsWith("%") ? (v * (k === 0 ? he.offsetWidth || 0 : he.offsetHeight || 0)) / 100 : v;
          if (k === 0) tx += px;
          else ty += px;
        }
      }
      if (args.phase === "start") {
        st.t0.set(el, { tx, ty, a, b, c, d, rs });
      } else if (args.phase === "time") {
        // No first sample and not scanned then: mounted in between, nothing to compare.
        const from = base ?? (st.prev.has(el) ? { tx: 0, ty: 0, a: 1, b: 0, c: 0, d: 1, rs: "none|none" } : null);
        if (!from) continue;
        const dx = tx - from.tx;
        const dy = ty - from.ty;
        const rotatesOrScales = Math.abs(a - from.a) + Math.abs(b - from.b) + Math.abs(c - from.c) + Math.abs(d - from.d) > 1e-3 || (rs !== from.rs && (hasRs || from.rs !== "none|none"));
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && !rotatesOrScales) continue;
        st.timeMoved.add(el);
        if (moved.length < args.maxRaw) {
          const r = el.getBoundingClientRect();
          moved.push({ tag: el.tagName.toLowerCase(), dx: Math.round(dx * 10) / 10, dy: Math.round(dy * 10) / 10, width: Math.round(r.width), height: Math.round(r.height), rotatesOrScales });
        }
      } else {
        let track = rec;
        if (!track) {
          if (Math.abs(tx) < 0.01 && Math.abs(ty) < 0.01) continue;
          if (st.tr.size >= args.maxScan) continue;
          track = { tag: el.tagName.toLowerCase(), xs: [], ys: [] };
          // Scanned at the previous step with no translate: it sat at 0 then. Not on the first step, whose
          // previous pass is the time sample (a translate that never changes is layout, not motion).
          if (st.steps.length > 1 && st.prev.has(el)) { track.xs.push(0); track.ys.push(0); }
          st.tr.set(el, track);
        }
        track.xs.push(tx);
        track.ys.push(ty);
      }
    }
    st.prev = seen;
    if (args.phase === "start") {
      return {
        ok: true,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        viewport: { width: vw, height: vh },
        scrollHeight: document.documentElement.scrollHeight,
      };
    }
    return { ok: true, timeDriven: args.phase === "time" ? moved : undefined };
  }, { key: PROBE_STASH_KEY, phase, maxScan: PROBE_SCAN_MAX, maxRaw: PROBE_CAPS.raw });
}

interface FinishResult {
  ok: boolean;
  hiddenBelowFold: number;
  revealedOnScroll?: number;
  steps?: number[];
  header?: MotionProbeHeader | null;
  scrollTranslates?: MotionProbeScrollSample[];
}

/**
 * The last motion pass, after the scroll and before finishAnimations un-hides anything: elements still hidden
 * below the first viewport, and the stash read out and deleted. A translate is listed when it took three or more
 * distinct values across the steps (two is a toggle: a header hiding, a button sliding in), the element was never
 * hidden (a fade-and-slide entrance is a reveal) and it did not settle at zero with a shrinking offset (an entrance
 * easing into place).
 */
async function motionFinish(page: Page): Promise<FinishResult> {
  return page.evaluate((args: { key: string; maxScan: number; maxRaw: number }) => {
    const store = window as unknown as Record<string, ProbeStash | undefined>;
    const st = store[args.key];
    try {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const sy = window.scrollY;
      const all = document.querySelectorAll("body *");
      let hiddenBelowFold = 0;
      let lastHidden: Element | null = null;
      for (let i = 0; i < all.length && i < args.maxScan; i++) {
        const el = all[i];
        const cs = getComputedStyle(el);
        if (!(parseFloat(cs.opacity) < 0.1 || cs.visibility === "hidden")) continue;
        if (lastHidden && lastHidden.contains(el)) continue;
        lastHidden = el;
        if (/^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(el.tagName)) continue;
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw && r.top + sy >= vh)) continue;
        let twin = false;
        const sibs = el.parentElement ? el.parentElement.children : null;
        for (let k = 0; sibs && !twin && k < sibs.length && k < 24; k++) {
          if (sibs[k] === el) continue;
          const scs = getComputedStyle(sibs[k]);
          if (parseFloat(scs.opacity) < 0.1 || scs.visibility === "hidden") continue;
          const q = sibs[k].getBoundingClientRect();
          twin = Math.abs(q.left - r.left) <= 2 && Math.abs(q.top - r.top) <= 2 && Math.abs(q.width - r.width) <= 2 && Math.abs(q.height - r.height) <= 2;
        }
        if (!twin) hiddenBelowFold++;
      }
      if (!st) return { ok: false, hiddenBelowFold };
      const scrollTranslates: { tag: string; deltaPx: number; timeDriven: boolean }[] = [];
      for (const [el, track] of st.tr) {
        if (scrollTranslates.length >= args.maxRaw) break;
        if (st.hidden.has(el)) continue;
        const values = new Set<string>();
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        let shrinking = true;
        for (let k = 0; k < track.xs.length; k++) {
          const x = track.xs[k];
          const y = track.ys[k];
          values.add(`${Math.round(x * 2)},${Math.round(y * 2)}`);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (k > 0 && Math.abs(x) + Math.abs(y) > Math.abs(track.xs[k - 1]) + Math.abs(track.ys[k - 1]) + 0.5) shrinking = false;
        }
        if (values.size < 3) continue;
        const last = track.xs.length - 1;
        if (shrinking && Math.abs(track.xs[last]) < 0.5 && Math.abs(track.ys[last]) < 0.5) continue;
        scrollTranslates.push({ tag: track.tag, deltaPx: Math.round(Math.max(maxX - minX, maxY - minY) * 10) / 10, timeDriven: st.timeMoved.has(el) });
      }
      // The header candidate on screen at the most steps; the first (the preferred kind) on a tie.
      let best: ProbeStash["heads"][number] | null = null;
      let bestSeen = -1;
      for (const h of st.heads) {
        let seenSteps = 0;
        for (const x of h.steps) if (x.visible) seenSteps++;
        if (seenSteps > bestSeen) { best = h; bestSeen = seenSteps; }
      }
      return {
        ok: true,
        hiddenBelowFold,
        revealedOnScroll: st.revealed.size,
        steps: st.steps,
        header: best ? { label: best.label, position: best.position, steps: best.steps } : null,
        scrollTranslates,
      };
    } finally {
      delete store[args.key];
    }
  }, { key: PROBE_STASH_KEY, maxScan: PROBE_SCAN_MAX, maxRaw: PROBE_CAPS.raw });
}

/** The motion probe's scroll half; videos, tabs and tracks are measured just before page.content() by probeBeforeContent. */
export type MotionScrollProbe = Omit<MotionProbe, "videos" | "tabs" | "tracks">;

const probeError = (what: string, err: unknown) => `${what}: ${(err instanceof Error ? err.message : String(err)).split("\n")[0].slice(0, 200)}`;

/**
 * The lazy-load scroll with the motion probe around it: the stash and the first transform sample, a second one
 * PROBE_TIME_GAP_MS later, a step at every scroll position, and the last pass (hidden below the fold, stash
 * read out and deleted). Run it where scrollForLazyLoad ran, before finishAnimations. Never throws: a failed
 * pass sets `error` and the probe is then not to be trusted.
 */
export async function scrollWithProbe(page: Page): Promise<MotionScrollProbe> {
  const errors: string[] = [];
  const start = await motionSample(page, "start").catch((err: unknown) => { errors.push(probeError("start", err)); return undefined; });
  await page.waitForTimeout(PROBE_TIME_GAP_MS);
  const time = await motionSample(page, "time").catch((err: unknown) => { errors.push(probeError("time", err)); return undefined; });
  await scrollForLazyLoad(page, {
    onStep: async () => { await motionSample(page, "step").catch((err: unknown) => { if (errors.length < 4) errors.push(probeError("step", err)); }); },
  });
  const finish = await motionFinish(page).catch((err: unknown) => { errors.push(probeError("finish", err)); return undefined; });
  if (finish && !finish.ok) errors.push("stash missing at the last pass (the page navigated during the scroll)");
  return buildMotionScrollProbe(start, time, finish, errors);
}

/** Pure: the scroll half of the probe from its passes, lists sorted and capped. */
function buildMotionScrollProbe(start: SampleResult | undefined, time: SampleResult | undefined, finish: FinishResult | undefined, errors: string[]): MotionScrollProbe {
  const timeDriven = [...(time?.timeDriven ?? [])]
    .sort((p, q) => Math.abs(q.dx) + Math.abs(q.dy) - (Math.abs(p.dx) + Math.abs(p.dy)) || Number(p.rotatesOrScales) - Number(q.rotatesOrScales))
    .slice(0, PROBE_CAPS.timeDriven);
  const scrollTranslates = [...(finish?.scrollTranslates ?? [])].sort((p, q) => q.deltaPx - p.deltaPx).slice(0, PROBE_CAPS.scrollTranslates);
  return {
    version: MOTION_PROBE_VERSION,
    reducedMotion: start?.reducedMotion ?? true,
    viewport: start?.viewport ?? { ...VIEWPORT },
    scrollHeight: start?.scrollHeight ?? 0,
    steps: finish?.steps ?? [],
    timeDriven,
    header: finish?.header ?? null,
    scrollTranslates,
    hiddenBelowFold: finish?.hiddenBelowFold ?? 0,
    revealedOnScroll: finish?.revealedOnScroll ?? 0,
    ...(errors.length ? { error: errors.join("; ") } : {}),
  };
}

interface LateRaw {
  videos: MotionProbeVideo[];
  tabs: MotionProbe["tabs"];
  tracks: MotionProbeTrack[];
  svgTotal: number;
  svgs: IconProbeSvg[];
  images: IconProbeImage[];
  posters: IconProbeImage[];
  glyphs: { family: string; count: number; sizes: number[]; pseudo: number }[];
}

/**
 * Videos, tabs, horizontal tracks and icon candidates, measured in one read-only pass just before page.content()
 * so svg indexes match the saved page's document order. Boxes off screen sideways (a slide parked at x >= 1440)
 * are not visible tabs, tracks, images or posters; a video drawn within the icon box is an icon poster, not a video.
 * Font glyphs are single private-use code points in an element's own text or ::before/::after content, plus a
 * single letter or digit in pseudo content drawn in a family other than the body's (letter-mapped icon fonts).
 */
async function lateSample(page: Page): Promise<LateRaw> {
  return page.evaluate((args: { iconBox: number; maxScan: number; maxRaw: number; maxSvgs: number; maxShapes: number; maxImages: number; maxPosters: number; maxSizes: number }) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const sy = window.scrollY;
    const archive = /^(?:https?:\/\/web\.archive\.org)?\/web\/\d{1,14}[a-z_]*\//;
    const videos: MotionProbeVideo[] = [];
    const posters: IconProbeImage[] = [];
    const vids = document.querySelectorAll("video");
    for (let i = 0; i < vids.length; i++) {
      const v = vids[i];
      const r = v.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      // Size is the layout box (offsetWidth/Height), not the transformed on-screen box: a 36 px icon drawn at scale(2)
      // for an effect is still a 36 px icon.
      const lw = v.offsetWidth || r.width, lh = v.offsetHeight || r.height;
      if (lw <= args.iconBox && lh <= args.iconBox) {
        if (posters.length < args.maxPosters && r.right > 0 && r.left < vw) {
          posters.push({
            index: i, src: (v.getAttribute("poster") || v.currentSrc || v.getAttribute("src") || "").replace(archive, "").slice(0, 200),
            width: Math.round(lw * 10) / 10, height: Math.round(lh * 10) / 10, naturalWidth: v.videoWidth, naturalHeight: v.videoHeight,
            alt: (v.getAttribute("aria-label") || v.getAttribute("title") || "").slice(0, 80),
            inHeader: Boolean(v.closest('header,[role="banner"]')), inLink: Boolean(v.closest("a,button")),
          });
        }
        continue;
      }
      if (videos.length >= args.maxRaw) continue;
      const top = r.top + sy;
      const w = Math.min(r.right, vw) - Math.max(r.left, 0);
      const h = Math.min(top + r.height, vh) - Math.max(top, 0);
      videos.push({
        autoplay: v.autoplay, muted: v.muted || v.defaultMuted, loop: v.loop, top: Math.round(top), width: Math.round(r.width), height: Math.round(r.height),
        viewportShare: w > 0 && h > 0 ? Math.round(((w * h) / (vw * vh)) * 1000) / 1000 : 0,
        hasPoster: (v.getAttribute("poster") || "") !== "", playing: !v.paused && !v.ended && v.readyState >= 2,
      });
    }
    let tablists = 0;
    let visibleTabs = 0;
    let selected = 0;
    for (const el of Array.from(document.querySelectorAll('[role="tablist"]'))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw) tablists++;
    }
    for (const el of Array.from(document.querySelectorAll('[role="tab"]'))) {
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw) || getComputedStyle(el).visibility === "hidden") continue;
      visibleTabs++;
      if (el.getAttribute("aria-selected") === "true") selected++;
    }
    // Tracks and font glyphs in one pass over the elements.
    const tracks: MotionProbeTrack[] = [];
    const bodyFamily = document.body ? getComputedStyle(document.body).fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "").toLowerCase() : "";
    const glyphs = new Map<string, { count: number; sizes: number[]; pseudo: number }>();
    const all = document.querySelectorAll("body *");
    for (let i = 0; i < all.length && i < args.maxScan; i++) {
      const el = all[i];
      if (el.children.length >= 2 && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && tracks.length < args.maxRaw) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw) {
          let kids = 0;
          let out = 0;
          for (const kid of Array.from(el.children)) {
            const q = kid.getBoundingClientRect();
            if (!(q.width > 0 && q.height > 0)) continue;
            kids++;
            if (q.right > r.right + 1 || q.left < r.left - 1) out++;
          }
          if (kids >= 2 && out >= 1) tracks.push({ tag: el.tagName.toLowerCase(), children: kids, overflowing: out, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, top: Math.round(r.top + sy) });
        }
      }
      if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
      let own = "";
      for (const node of Array.from(el.childNodes)) if (node.nodeType === 3) own += node.textContent ?? "";
      own = own.trim();
      for (let src = 0; src < 3; src++) {
        let text = own;
        let fcs: CSSStyleDeclaration | null = null;
        if (src === 0) {
          if (!text || text.length > 2) continue;
          fcs = getComputedStyle(el);
        } else {
          fcs = getComputedStyle(el, src === 1 ? "::before" : "::after");
          const content = fcs.content;
          if (!content || content === "none" || content === "normal") continue;
          if (content.length >= 2 && content[0] === '"' && content[content.length - 1] === '"') text = content.slice(1, -1).replace(/\\(.)/g, "$1");
          else {
            const am = /^attr\(\s*([\w-]+)\s*\)$/.exec(content);
            text = am ? el.getAttribute(am[1]) ?? "" : "";
          }
        }
        const cp = text.codePointAt(0);
        if (cp === undefined || text.length !== (cp > 0xffff ? 2 : 1)) continue;
        const family = fcs.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
        const pua = (cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000;
        if (!pua && (src === 0 || !/^[A-Za-z0-9]$/.test(text) || family.toLowerCase() === bodyFamily)) continue;
        if (el.getClientRects().length === 0) break;
        const size = Math.round((parseFloat(fcs.fontSize) || 0) * 10) / 10;
        let g = glyphs.get(family);
        if (!g) { g = { count: 0, sizes: [], pseudo: 0 }; glyphs.set(family, g); }
        g.count++;
        if (src > 0) g.pseudo++;
        if (g.sizes.indexOf(size) < 0 && g.sizes.length < args.maxSizes) g.sizes.push(size);
      }
    }
    // Every <svg> in document order (the order a parser meets them in page.html), sized and painted as drawn.
    const svgEls = document.querySelectorAll("svg");
    const svgs: IconProbeSvg[] = [];
    for (let i = 0; i < svgEls.length && svgs.length < args.maxSvgs; i++) {
      const s = svgEls[i];
      const r = s.getBoundingClientRect();
      const cs = getComputedStyle(s);
      let visible = r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw && cs.visibility !== "hidden";
      for (let a: Element | null = s; visible && a && a !== document.documentElement; a = a.parentElement) {
        if (parseFloat(getComputedStyle(a).opacity) < 0.05) visible = false;
      }
      const p = s.querySelector("path[d]");
      const firstPath = p ? (p.getAttribute("d") ?? "").replace(/\s+/g, " ").trim().slice(0, 64) : "";
      const fills: string[] = [];
      const strokes: string[] = [];
      let strokeWidth: number | null = null;
      const shapes = s.querySelectorAll("path,circle,rect,ellipse,line,polyline,polygon,use,text");
      let n = 0;
      for (let k = 0; k < shapes.length && n < args.maxShapes; k++) {
        const sh = shapes[k];
        if (sh.closest("defs,clipPath,mask,symbol,pattern,marker")) continue;
        n++;
        const scs = getComputedStyle(sh);
        // A <line> has no interior: its computed fill (black by default) is never painted, so it reads as none.
        const fill = sh.localName === "line" ? "none" : scs.fill;
        if (fills.length < 4 && fills.indexOf(fill) < 0) fills.push(fill);
        if (strokes.length < 4 && strokes.indexOf(scs.stroke) < 0) strokes.push(scs.stroke);
        const w = parseFloat(scs.strokeWidth) || 0;
        if (strokeWidth === null && scs.stroke !== "none" && w > 0) strokeWidth = Math.round(w * 100) / 100;
      }
      // Layout size from the used CSS width and height, which ignore transforms; the transformed box is the fallback.
      const sw = parseFloat(cs.width) || r.width, shh = parseFloat(cs.height) || r.height;
      svgs.push({
        index: i, width: Math.round(sw * 10) / 10, height: Math.round(shh * 10) / 10, visible, firstPath, fills, strokes, strokeWidth,
        color: cs.color, inHeader: Boolean(s.closest('header,[role="banner"]')), inLink: Boolean(s.closest("a,button")),
      });
    }
    const images: IconProbeImage[] = [];
    const imgEls = document.querySelectorAll("img");
    for (let i = 0; i < imgEls.length && images.length < args.maxImages; i++) {
      const im = imgEls[i];
      const r = im.getBoundingClientRect();
      const lw = im.offsetWidth || r.width, lh = im.offsetHeight || r.height;
      if (!(lw >= 4 && lh >= 4 && lw <= args.iconBox && lh <= args.iconBox && r.right > 0 && r.left < vw)) continue;
      images.push({
        index: i, src: (im.currentSrc || im.getAttribute("src") || "").replace(archive, "").slice(0, 200),
        width: Math.round(lw * 10) / 10, height: Math.round(lh * 10) / 10, naturalWidth: im.naturalWidth, naturalHeight: im.naturalHeight,
        alt: (im.getAttribute("alt") ?? "").slice(0, 80), inHeader: Boolean(im.closest('header,[role="banner"]')), inLink: Boolean(im.closest("a,button")),
      });
    }
    const glyphList: { family: string; count: number; sizes: number[]; pseudo: number }[] = [];
    for (const [family, g] of glyphs) glyphList.push({ family, count: g.count, sizes: g.sizes, pseudo: g.pseudo });
    return { videos, tabs: { tablists, visibleTabs, selected }, tracks, svgTotal: svgEls.length, svgs, images, posters, glyphs: glyphList };
  }, {
    iconBox: ICON_PROBE_BOX_PX, maxScan: PROBE_SCAN_MAX, maxRaw: PROBE_CAPS.raw, maxSvgs: PROBE_CAPS.svgs, maxShapes: PROBE_CAPS.shapes,
    maxImages: PROBE_CAPS.images, maxPosters: PROBE_CAPS.posters, maxSizes: PROBE_CAPS.glyphSizes,
  });
}

export interface LateProbe {
  motion: Pick<MotionProbe, "videos" | "tabs" | "tracks">;
  icons: IconProbe;
  error?: string;
}

/** Videos, tabs, tracks and the icon probe, read-only, to run immediately before page.content(). Never throws. */
export async function probeBeforeContent(page: Page): Promise<LateProbe> {
  try {
    return buildLateProbe(await lateSample(page));
  } catch (err) {
    const error = probeError("late", err);
    return {
      motion: { videos: [], tabs: { tablists: 0, visibleTabs: 0, selected: 0 }, tracks: [] },
      icons: { version: ICON_PROBE_VERSION, svgTotal: 0, svgs: [], images: [], posters: [], fontGlyphs: [], error },
      error,
    };
  }
}

/** Pure: sort and cap the late pass's lists (tracks by overflowing children, glyph families by count, sizes ascending). */
function buildLateProbe(raw: LateRaw): LateProbe {
  const tracks = [...raw.tracks].sort((p, q) => q.overflowing - p.overflowing || p.top - q.top).slice(0, PROBE_CAPS.tracks);
  const fontGlyphs: IconProbeFontGlyph[] = [...raw.glyphs]
    .sort((p, q) => q.count - p.count || (p.family < q.family ? -1 : p.family > q.family ? 1 : 0))
    .slice(0, PROBE_CAPS.glyphFamilies)
    .map((g) => ({ family: g.family, count: g.count, sizes: [...g.sizes].sort((p, q) => p - q), pseudo: g.pseudo }));
  return {
    motion: { videos: raw.videos.slice(0, PROBE_CAPS.videos), tabs: raw.tabs, tracks },
    icons: { version: ICON_PROBE_VERSION, svgTotal: raw.svgTotal, svgs: raw.svgs, images: raw.images, posters: raw.posters, fontGlyphs },
  };
}

/** The stored motion probe: the scroll half plus the late half, errors from both joined. */
export function joinMotionProbe(scroll: MotionScrollProbe, late: LateProbe): MotionProbe {
  const { error: scrollError, ...rest } = scroll;
  const error = [scrollError, late.error].filter(Boolean).join("; ");
  return { ...rest, ...late.motion, ...(error ? { error } : {}) };
}

/**
 * Render one archived capture. Never throws for a bad page: that becomes `facts.navError` or a
 * failing check downstream. Throws RetryableError only for archive-side throttling or outages.
 */
export async function renderSnapshot(browser: Browser, url: string): Promise<RenderResult> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    userAgent: USER_AGENT,
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
  });
  const rawCss: RawCss[] = [];
  /** The page's own stylesheets that did not load, with the reason. */
  const failedCss = new Map<string, number | string>();
  const blocked = new Set<string>();
  const requestedTimestamp = parseArchiveUrl(url)?.timestamp;

  try {
    const page = await context.newPage();
    page.setDefaultTimeout(NAV_TIMEOUT_MS);

    // Block every host except the archive so an archived page can never fetch live assets. The
    // archive's own /_static/ scripts must stay allowed: wombat.js fakes window.location for
    // archived JavaScript, and without it client-side routers see the archive URL, match no route
    // and show the site's error boundary (stripe.com 2026-02..06 rendered as "Unexpected error").
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (!ALLOWED_HOSTS.has(u.hostname)) {
        blocked.add(route.request().url());
        return route.abort();
      }
      return route.continue();
    });

    // Stylesheet bodies are kept as bytes and decoded once the document's own charset is known:
    // a 2005 Shift_JIS or Windows-1251 sheet decoded as UTF-8 loses its font names.
    page.on("response", async (res) => {
      const rurl = res.url();
      const type = res.headers()["content-type"] ?? "";
      if (!type.includes("text/css") && !isCssUrl(rurl)) return;
      if (res.status() >= 400) { if (!isArchiveStylesheet(rurl)) failedCss.set(rurl, res.status()); return; }
      if (res.status() >= 300) return; // redirect hop, the final one will arrive too
      try {
        rawCss.push({ url: rurl, status: res.status(), bytes: await res.body(), contentType: type });
      } catch {
        if (!isArchiveStylesheet(rurl)) failedCss.set(rurl, "body not received");
      }
    });
    page.on("requestfailed", (req) => {
      const rurl = req.url();
      if (blocked.has(rurl) || !isCssUrl(rurl)) return;
      if (req.failure()?.errorText.includes("ERR_ABORTED")) return; // navigation moved on, not a real failure
      if (!isArchiveStylesheet(rurl)) failedCss.set(rurl, req.failure()?.errorText ?? "request failed");
    });

    // A firewall challenge or parking stub that calls location.reload() never reaches "loaded".
    // Count main-frame navigations and give up early instead of waiting out the whole timeout.
    let navigations = 0;
    let onLoop!: () => void;
    const loop = new Promise<"loop">((resolve) => { onLoop = () => resolve("loop"); });
    page.on("framenavigated", (frame: Frame) => {
      if (frame !== page.mainFrame()) return;
      navigations++;
      if (navigations > MAX_NAVIGATIONS) onLoop();
    });

    let httpStatus: number | undefined;
    try {
      const nav = page.goto(url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
      nav.catch(() => {}); // settled below or abandoned on a loop; never an unhandled rejection
      const outcome = await Promise.race([nav, loop]);
      if (outcome === "loop") {
        return { facts: emptyFacts({ navError: `reload loop: ${navigations} navigations`, finalUrl: page.url(), requestedTimestamp }) };
      }
      httpStatus = outcome?.status();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/ERR_CONNECTION|ERR_NETWORK|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(msg)) throw new RetryableError(msg);
      // A timeout while the archive itself is slow is the archive's fault: retry it later, not never.
      if (isTimeoutError(msg) && !(await archiveResponsive())) throw new RetryableError(`archive slow: ${msg.split("\n")[0]}`);
      // The archive answers but serves this page's assets slowly: give it longer, then keep the page if it has drawn its text
      // (its blocking scripts sit at the end of the body), rather than calling a readable homepage broken.
      const slowOk = isTimeoutError(msg) && (await page.waitForLoadState("domcontentloaded", { timeout: SLOW_ARCHIVE_EXTRA_MS }).then(() => true, async () =>
        ((await page.evaluate(() => (document.body?.innerText ?? "").trim().length).catch(() => 0)) >= SLOW_PAGE_MIN_TEXT)));
      if (!slowOk) return { facts: emptyFacts({ navError: msg.split("\n")[0], finalUrl: page.url(), requestedTimestamp }) };
    }
    if (isTransientArchiveStatus(httpStatus)) throw new RetryableError(`archive ${httpStatus}`, httpStatus);

    await page.waitForLoadState("networkidle", { timeout: IDLE_TIMEOUT_MS }).catch(() => {});
    await recoverStylesheets(page, failedCss, rawCss);
    // Most of the page's styling is missing and the archive was refusing: that is the archive's bad moment, not this capture's fault.
    // The run's backoff waits and renders once more (a page load is itself forty requests, so six renders kept the refusal alive: nine
    // minutes on one month, 2026-12-12), and a month it outlasts is an archive_error a later run retries.
    const ownCss = rawCss.filter((c) => !isArchiveStylesheet(c.url)).length;
    const refused = [...failedCss.values()].filter((w) => typeof w === "number" && isTransientArchiveStatus(w));
    if (refused.length && failedCss.size / (failedCss.size + ownCss) > THRESHOLDS.maxCssFailFraction) {
      throw new RetryableError(`archive ${refused[0]} on ${failedCss.size} of ${failedCss.size + ownCss} stylesheets`, refused[0] as number, 2);
    }
    const settle = await settleFirstScreen(page);

    // The scroll with the motion probe around it; its last pass counts hidden elements before finishAnimations un-hides them.
    const motionScroll = await scrollWithProbe(page);
    const animationsFinished = await finishAnimations(page);
    await page.waitForTimeout(animationsFinished ? 300 : 500);

    let modalsHidden = await hideModals(page);
    if (modalsHidden) await page.waitForTimeout(200);

    const dom = await measureDom(page);

    // Second pass: overlays that arrived on a timer or after the scroll (a 2016 welcome card).
    await page.waitForTimeout(800);
    const lateModals = await hideModals(page);
    if (lateModals) { modalsHidden += lateModals; await page.waitForTimeout(200); }
    const hero = await page.screenshot({ type: "png" });
    const fullHeight = Math.max(VIEWPORT.height, Math.min(dom.scrollHeight, MAX_FULL_HEIGHT));
    const full = await page.screenshot({
      type: "jpeg", quality: FULL_JPEG_QUALITY, fullPage: true,
      clip: { x: 0, y: 0, width: VIEWPORT.width, height: fullHeight },
    });
    // CSS-in-JS libraries insert rules through the CSSOM (insertRule), so their <style> tags serialise
    // empty and a saved page renders unstyled. Write each sheet's live rules back into its tag first.
    const cssomSerialised = await page.evaluate(() => {
      let n = 0;
      for (const sheet of Array.from(document.styleSheets)) {
        const owner = sheet.ownerNode as HTMLStyleElement | null;
        if (!owner || owner.tagName !== "STYLE") continue;
        const rules: string[] = [];
        try { for (const r of Array.from(sheet.cssRules)) rules.push(r.cssText); } catch { continue; }
        const text = rules.join("\n");
        if (text.length > owner.textContent!.length) { owner.textContent = text; n++; }
      }
      return n;
    }).catch(() => 0);
    // Read-only, immediately before page.content(), so svg indexes are the saved page's document order.
    const late = await probeBeforeContent(page);
    const html = await page.content();

    // Decode stylesheets with the document's charset as the fallback, since that is what Chromium applied to them.
    const css: CssAsset[] = [];
    for (const c of rawCss) css.push({ url: c.url, status: c.status, body: decodeBody(c.bytes, c.contentType, "css", dom.characterSet).text });

    const stats = heroStats(hero);
    const placeholderBoxes = Math.max(0, dom.busyBoxes, countPlaceholderBoxes(dom.boxes as BoxColour[], stats.dominant));
    const plainStyling = dom.stylesheetLinks === 0 && dom.styleRuleCount === 0 && !dom.legacyStyling && ownCss === 0 && failedCss.size === 0;

    const facts: RenderFacts = {
      settle,
      httpStatus,
      finalUrl: page.url(),
      requestedTimestamp,
      title: dom.title,
      bodyTextSample: dom.bodyTextSample,
      visibleTextLength: dom.visibleTextLength,
      visibleTextChars: dom.visibleTextChars,
      heroVisibleTextLength: dom.heroVisibleTextLength,
      heroVisibleTextChars: dom.heroVisibleTextChars,
      hiddenTextLength: Math.max(0, dom.innerTextLength - dom.visibleTextChars),
      linkCount: dom.linkCount,
      defaultLinkCount: dom.defaultLinkCount,
      viewportLinks: dom.viewportLinks,
      frameworkError: dom.frameworkError || undefined,
      placeholderBoxes,
      viewportImages: dom.viewportImages,
      ctaProbe: dom.ctaProbe,
      ctaCandidates: dom.ctaCandidates.length ? (dom.ctaCandidates as CtaCandidate[]) : undefined,
      buttonRadii: Object.keys(dom.buttonRadii).length ? dom.buttonRadii : undefined,
      modalsHidden,
      animationsFinished,
      cssomSerialised,
      stylesheetLinks: dom.stylesheetLinks,
      styleRuleCount: dom.styleRuleCount,
      legacyStyling: dom.legacyStyling,
      plainStyling: plainStyling || undefined,
      cssOk: ownCss,
      cssArchive: rawCss.length - ownCss,
      cssFailed: failedCss.size,
      cssFailedUrls: [...failedCss.keys()].slice(0, 10),
      cssFailedWhy: failedCss.size ? [...failedCss.values()].slice(0, 10) : undefined,
      bodyFontFamily: dom.bodyFontFamily,
      uniformFraction: stats.uniformFraction,
      dominantColour: toHex(stats.dominant),
      motionProbe: joinMotionProbe(motionScroll, late),
      iconProbe: late.icons,
    };
    return { facts, artifacts: { html, css, hero, full } };
  } finally {
    await context.close().catch(() => {});
  }
}

function emptyFacts(partial: Partial<RenderFacts>): RenderFacts {
  return {
    finalUrl: "",
    title: "",
    bodyTextSample: "",
    visibleTextLength: 0,
    stylesheetLinks: 0,
    cssOk: 0,
    cssFailed: 0,
    bodyFontFamily: "",
    uniformFraction: 1,
    ...partial,
  };
}
