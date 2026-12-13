/**
 * What the first screen says, read where a visitor reads it: the saved page is opened the way measure.ts opens it, and
 * the words come from what the browser draws, not from the order of the HTML. A heading that is hidden, rolled away or
 * further down the page is not the headline, however it is tagged.
 */
import { chromium, type Browser } from "playwright";
import { MEASURE_VIEWPORT } from "./measure.js";
import { NOWHERE } from "./reading.js";

export const WORDS_VERSION = 2;
/** One line of the first screen that could be its headline, and the line a visitor reads under it. */
export interface SeenLine { text: string; under: string; size: number; tag: string }
/** The first screen's lines, the likeliest headline first. */
export interface SeenWords { v: number; lines: SeenLine[] }

const TIMEOUT_MS = 30_000;

/* Runs inside the page. */
function readWords(): SeenLine[] {
  const H = innerHeight, W = innerWidth;
  const SKIP = 'nav, footer, pre, code, kbd, samp, button, [role="button"], [role="navigation"], [role="menu"], select, textarea, dialog, [role="dialog"], [role="alertdialog"], noscript, script, style, #wm-ipp-base, #wm-ipp, #donato';
  interface Bit { node: Text; el: Element; size: number; left: number; right: number; top: number; bottom: number }
  const styles = new Map<Element, { cs: CSSStyleDeclaration; opacity: number; box: [number, number, number, number] }>();
  // an element's own style, how see-through it is with everything around it, and the part of the page it may draw in
  const of = (el: Element): { cs: CSSStyleDeclaration; opacity: number; box: [number, number, number, number] } => {
    const have = styles.get(el); if (have) return have;
    const cs = getComputedStyle(el), up = el.parentElement ? of(el.parentElement) : { opacity: 1, box: [0, 0, W, 1e6] as [number, number, number, number] };
    let box = up.box;
    if (el !== document.body && el !== document.documentElement && (cs.overflowX !== "visible" || cs.overflowY !== "visible")) { const r = el.getBoundingClientRect(); box = [Math.max(box[0], r.left), Math.max(box[1], r.top), Math.min(box[2], r.right), Math.min(box[3], r.bottom)]; }
    const it = { cs, opacity: up.opacity * parseFloat(cs.opacity), box }; styles.set(el, it); return it;
  };
  const bits: Bit[] = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const el = n.parentElement; if (!el || !(n.data.trim())) continue;
    // the main heading counts before it has faded or rolled in, and when its words are moved away to show a picture of them
    const main = el.closest("h1"), s = of(el); if (s.cs.visibility !== "visible" || s.cs.display === "none" || (s.opacity < 0.3 && !main)) continue;
    const range = document.createRange(); range.selectNodeContents(n); let r = range.getBoundingClientRect();
    if (main && (parseFloat(s.cs.textIndent) <= -500 || of(main).cs.overflowY !== "visible")) {
      const m = main.getBoundingClientRect(); if (m.height < parseFloat(s.cs.fontSize) * 0.8 || m.width < 40) continue;
      if (parseFloat(s.cs.textIndent) <= -500) r = m; else if (Math.min(r.bottom, m.bottom) - Math.max(r.top, m.top) < r.height * 0.5) r = new DOMRect(r.left, m.top, r.width, Math.min(r.height, m.height));
    }
    if (r.width < 2 || r.height < 2) continue;
    // at least half of it is drawn: inside the window's width and every box that cuts off what leaves it
    const x = Math.min(r.right, s.box[2]) - Math.max(r.left, s.box[0]), y = Math.min(r.bottom, s.box[3]) - Math.max(r.top, s.box[1]);
    if (x < r.width * 0.5 || y < r.height * 0.5) continue;
    bits.push({ node: n, el, size: parseFloat(s.cs.fontSize), left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  }
  // words as drawn: a space where the source has one, where a line breaks, or where a gap shows
  const join = (list: Bit[]): string => {
    let out = "", last: Bit | undefined;
    for (const b of list) {
      const t = b.node.data.replace(/\s+/g, " ");
      // letters drawn one by one stand further apart than letters set together
      const loose = last && last.node.data.trim().length === 1 && b.node.data.trim().length === 1 ? 0.4 : 0.12;
      const apart = last && (b.top > last.bottom - last.size * 0.3 || b.bottom < last.top + last.size * 0.3 || b.left - last.right > b.size * loose! || last.right - b.left > b.size);
      out += (apart ? " " : "") + t; last = b;
    }
    return out.replace(/\s+/g, " ").replace(/ +([.,!?])(?=\s|$)/g, "$1").trim();
  };
  const letters = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, "").length;
  const inside = (e: Element) => bits.filter((b) => e.contains(b.node));
  const seen = new Set<Element>(), found: { own: Bit[]; size: number; main: boolean; tag: string; top: number; bottom: number; left: number; right: number }[] = [];
  const big = bits.filter((b) => b.size >= 16 && b.top < H && !b.el.closest(SKIP)).sort((a, b) => b.size - a.size).slice(0, 60);
  for (const b of big) {
    // the whole heading, or the widest block around these words that holds nothing much smaller
    let e: Element = b.el.closest("h1, h2, h3") ?? b.el;
    for (let p = e.parentElement; p && p !== document.body && !/^H[1-3]$/.test(e.tagName); p = p.parentElement) {
      const own = inside(p); if (own.some((x) => x.size < b.size * 0.85 || x.size > b.size * 1.18 || x.el.closest(SKIP)) || join(own).length > 200) break;
      e = p;
    }
    if (seen.has(e)) continue; seen.add(e);
    const own = inside(e).filter((x) => x.size >= b.size * 0.6); if (!own.length) continue;
    const top = Math.min(...own.map((x) => x.top)), bottom = Math.max(...own.map((x) => x.bottom)), left = Math.min(...own.map((x) => x.left)), right = Math.max(...own.map((x) => x.right));
    if (top + b.size > H || bottom < 0) continue;
    found.push({ own, size: b.size, main: e.tagName === "H1" || Boolean(e.closest("h1")) || Boolean(e.querySelector("h1")), tag: e.tagName.toLowerCase(), top, bottom, left, right });
  }
  // a headline built from one block per line, or per word, is one headline
  for (let i = 0; i < found.length; i++) for (let j = 0; j < found.length; j++) {
    const a = found[i]!, b = found[j]!; if (i === j || Math.abs(a.size - b.size) > a.size * 0.1 || a.size < 28) continue;
    const under = b.top >= a.top + a.size * 0.5 && b.top - a.bottom < a.size * 0.45 && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.2 * Math.min(a.right - a.left, b.right - b.left);
    const beside = Math.abs(a.top - b.top) < a.size * 0.3 && b.left >= a.right - 4 && b.left - a.right < a.size * 0.6;
    if (!under && !beside) continue;
    const text = join([...a.own, ...b.own]); if (text.length > 200 || join(a.own) === join(b.own)) continue;
    Object.assign(a, { own: [...a.own, ...b.own], main: a.main || b.main, top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) });
    found.splice(j, 1); i = -1; break;
  }
  const lines: (SeenLine & { rank: number })[] = [];
  for (const { own, size, main, tag, bottom, left, right } of found) {
    const text = join(own); if (letters(text) < 4 || text.length > 300) continue;
    // the next line down, over the same part of the page and in smaller type
    const below = bits.filter((x) => x.top >= bottom - 4 && x.top < bottom + Math.max(160, size * 3) && x.size < size && x.right > left - 40 && x.left < right + 40 && !x.el.closest(SKIP)).sort((x, y) => x.top - y.top || x.left - y.left)[0];
    let under = "";
    if (below) { let p = below.el; while (p.parentElement && /^(inline|contents)/.test(getComputedStyle(p).display)) p = p.parentElement; under = join(inside(p)).slice(0, 300); }
    lines.push({ text: text.slice(0, 200), under, size, tag: main ? "h1" : tag, rank: size * (main ? 1.5 : 1) });
  }
  // a main heading kept for screen readers, whose words are drawn beside it in pieces: the pieces are one headline
  const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  for (const h of document.querySelectorAll("h1")) {
    const b = h.getBoundingClientRect(), said = (h.textContent ?? "").replace(/\s+/g, " ").trim(), all = plain(said); if (b.width > 4 || b.height > 4 || all.length < 8 || !said.includes(" ")) continue;
    const parts = lines.filter((l) => l.size >= 28 && all.includes(plain(l.text)) && plain(l.text).length < all.length);
    if (new Set(parts.map((l) => plain(l.text))).size > 1 && [...new Set(parts.map((l) => plain(l.text)))].join("").length >= all.length * 0.9) lines.push({ text: said.slice(0, 200), under: "", size: parts[0]!.size, tag: "h1", rank: 1e6 });
  }
  return lines.sort((a, b) => b.rank - a.rank).slice(0, 6).map(({ rank: _, ...l }) => l);
}

/** Opens saved pages, one at a time, in one browser. */
export class WordReader {
  private browser?: Browser;
  async read(html: string): Promise<SeenWords> {
    this.browser ??= await chromium.launch();
    const context = await this.browser.newContext({ viewport: MEASURE_VIEWPORT, deviceScaleFactor: 1, reducedMotion: "no-preference", colorScheme: "light", serviceWorkers: "block" });
    let timer: NodeJS.Timeout | undefined;
    try {
      const page = await context.newPage();
      await page.addInitScript({ content: "globalThis.__name = (f) => f" });
      await page.route("**/*", (r) => (r.request().url() === NOWHERE && r.request().isNavigationRequest() && r.request().frame() === page.mainFrame()
        ? r.fulfill({ contentType: "text/html; charset=utf-8", headers: { "content-security-policy": "script-src 'none'" }, body: html }) : r.abort()));
      const work = (async () => { await page.goto(NOWHERE, { waitUntil: "domcontentloaded", timeout: TIMEOUT_MS }); return page.evaluate(readWords); })();
      const limit = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("the page took too long to open")), TIMEOUT_MS); });
      return { v: WORDS_VERSION, lines: await Promise.race([work, limit]) };
    } finally { clearTimeout(timer); await context.close().catch(() => {}); }
  }
  async close(): Promise<void> { const b = this.browser; this.browser = undefined; await b?.close().catch(() => {}); }
}
