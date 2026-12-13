/**
 * Our own page reader: opens the saved page in the browser Stage 1 already uses and writes down what the browser
 * computed for it (colours and where they are used, type styles, corners, borders, shadows, motion, buttons, the
 * logo). It only measures; which colour is the brand's is decided by the rules in reading.ts and enrich.ts.
 *
 * The page is served from memory with scripts forbidden and every request refused, so a measurement needs no
 * network, never reaches the archive or the live site, and is the same on every run.
 */
import { chromium, type Browser } from "playwright";
import { contrastRatio, deltaE, isNeutral, normaliseHex } from "../../extract/schema.js";
import { paletteAreas } from "../../extract/hero.js";
import { NOWHERE, type PageReading } from "./reading.js";

export const MEASURE_VERSION = 2;
/** The width the sizes are read at: a desktop screen. */
/** The screenshots' own size, so a size that follows the window is the one the picture shows. */
export const MEASURE_VIEWPORT = { width: 1440, height: 900 };
const MEASURE_TIMEOUT_MS = 60_000;
/** Two colours this close are one colour on the page. */
export const SAME_COLOUR_DELTA = 0.02;

type Counted = Record<string, number>;
/** What the page hands back: plain counts, read once, shaped in Node where it can be tested. */
export interface PageFacts {
  siteName?: string;
  /** Painted area in px² by the colour the eye sees there, sampled over the page; and the same for the first screen alone. */
  seen: Counted; firstSeen: Counted;
  /** Colours in use on the first screen, by the number of elements that use them there. */
  first: Counted;
  canvas: string;
  fills: Counted; inks: Counted; lines: Counted;
  /** How much of each text colour is on the page: characters, a larger size counting for more. */
  chars: Counted;
  /** The same for each fill the words sit on; coloured links and buttons left out. */
  charsOn: Record<string, Counted>;
  /** The stops of a button's gradient: a gradient button has no plain fill to count. */
  marks: Counted;
  tokens: Record<string, string>;
  styles: { context: string; family: string; fallbacks: string; size: number; weight: number; lineHeight: string | null; spacing: string | null; transform: string | null; count: number; chars: number; /** The style the main headline of the first screen is set in. */ headline?: true }[];
  radii: { value: string; px: number; count: number; elements: string[] }[];
  borders: { width: string; style: string; color: string; count: number }[];
  shadows: Counted; gradients: Counted; gaps: Counted;
  durations: { value: string; ms: number; count: number }[];
  easings: Counted;
  animations: { name: string; duration: string; easing: string; count: number }[];
  contexts: Record<string, { count: number; durations: Counted; easings: Counted; props: Counted }>;
  buttons: { text: string; backgroundColor: string; color: string; borderRadius: string; boxShadow: string; count: number }[];
  breakpoints: number[];
  logo?: { inline: boolean; markup?: string; url?: string; source: string; colours?: string[] };
  favicons: { url: string }[];
}

/* The function below runs inside the page. */
function readPage(own: string): PageFacts {
  const W = innerWidth;
  const add = (o: Counted, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };
  const alpha = (c: string) => { const m = /^rgba?\(([^)]+)\)$/.exec(c); if (!m) { const a = /\/\s*([\d.]+)(%?)\s*\)$/.exec(c); return a ? +a[1]! / (a[2] ? 100 : 1) : c === "transparent" ? 0 : 1; } const p = m[1]!.split(/[,/]/); return p.length > 3 ? parseFloat(p[3]!) : 1; };
  const solid = (c: string) => alpha(c) >= 0.5;
  const facts: PageFacts = { seen: {}, firstSeen: {}, first: {}, canvas: "rgb(255, 255, 255)", fills: {}, inks: {}, lines: {}, chars: {}, charsOn: {}, marks: {}, tokens: {}, styles: [], radii: [], borders: [], shadows: {}, gradients: {}, gaps: {}, durations: [], easings: {}, animations: [], contexts: {}, buttons: [], breakpoints: [], favicons: [] };
  const root = document.documentElement, body = document.body;
  if (!body) return facts;
  for (const el of [root, body]) { const c = getComputedStyle(el).backgroundColor; if (solid(c)) facts.canvas = c; }
  const docH = Math.max(root.scrollHeight, body.scrollHeight, innerHeight);

  // The archive's own toolbar is not the brand.
  const isArchive = (el: Element) => Boolean(el.closest("#wm-ipp-base, #wm-ipp, #donato, #wm-ipp-print, .wb-autocomplete-suggestions"));

  // What is drawn: every element with a box on the page, its computed style read once.
  interface Item { el: Element; tag: string; cs: CSSStyleDeclaration; r: DOMRect; bg?: string }
  const items: Item[] = []; const byEl = new Map<Element, Item>();
  for (const el of body.querySelectorAll("*")) {
    const tag = el.tagName.toLowerCase();
    if (/^(script|style|link|meta|noscript|template|head|title|br|wbr|source|track|param)$/.test(tag)) continue;
    if (el.namespaceURI === "http://www.w3.org/2000/svg" && tag !== "svg") continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.left >= W || r.bottom <= 0 || isArchive(el)) continue;
    const clipped = r.width <= 2 && r.height <= 2; // screen-reader text
    if (clipped) continue;
    const it: Item = { el, tag, cs, r }; items.push(it); byEl.set(el, it);
  }

  // The fill behind an element: its own, or the nearest one up the tree that has one; a picture or gradient hides it.
  const behind = (el: Element | null): string | undefined => {
    const path: Item[] = []; let out: string | undefined;
    for (let e = el; e; e = e.parentElement) {
      const it = byEl.get(e); if (!it) continue;
      if (it.bg !== undefined) { out = it.bg; break; }
      path.push(it);
      if (solid(it.cs.backgroundColor)) { out = it.cs.backgroundColor; break; }
      if (it.cs.backgroundImage !== "none" && it.r.width > 40 && it.r.height > 20) { out = ""; break; }
    }
    out ??= facts.canvas;
    for (const p of path) p.bg = out;
    return out || undefined;
  };

  // Area by colour: a page-wide grid, each cell painted by the last element in paint order that fills it.
  const clip = (it: Item) => {
    let x0 = it.r.left, y0 = it.r.top, x1 = it.r.right, y1 = it.r.bottom;
    for (let e = it.el.parentElement; e && e !== body; e = e.parentElement) { const p = byEl.get(e); if (!p || p.cs.overflowX === "visible") continue; x0 = Math.max(x0, p.r.left); y0 = Math.max(y0, p.r.top); x1 = Math.min(x1, p.r.right); y1 = Math.min(y1, p.r.bottom); }
    return { left: x0, top: y0, right: x1, bottom: y1 };
  };
  const cell = 24, cols = Math.ceil(W / cell), rows = Math.min(Math.ceil(docH / cell), 900);
  const grid = new Int32Array(cols * rows).fill(-1); // the item that painted the cell last; -1 the canvas
  const pictures = new Set<number>();
  const paint = (r: { left: number; right: number; top: number; bottom: number }, c: number) => {
    const x0 = Math.max(0, Math.round(r.left / cell)), x1 = Math.min(cols, Math.round(r.right / cell)), y0 = Math.max(0, Math.round(r.top / cell)), y1 = Math.min(rows, Math.round(r.bottom / cell));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) grid[y * cols + x] = c;
  };
  items.forEach((it, i) => {
    for (let e: Element | null = it.el; e; e = e.parentElement) { const p = byEl.get(e); if (p && parseFloat(p.cs.opacity) < 0.5) return; }
    const picture = /^(img|video|canvas|picture|iframe)$/.test(it.tag) || (it.cs.backgroundImage !== "none" && (it.r.width > 200 || !solid(it.cs.backgroundColor)));
    if (picture) pictures.add(i); else if (!solid(it.cs.backgroundColor)) return;
    paint(clip(it), i);
  });
  const shown = new Set<number>(grid);
  grid.forEach((i, at) => { if (pictures.has(i)) return; const c = i < 0 ? facts.canvas : items[i]!.cs.backgroundColor; add(facts.seen, c, cell * cell); if (at < cols * Math.ceil(innerHeight / cell)) add(facts.firstSeen, c, cell * cell); });

  const ownText = (el: Element) => { let n = 0; for (const c of el.childNodes) if (c.nodeType === 3) n += (c.textContent ?? "").replace(/\s+/g, " ").trim().length; return n; };
  const BUTTONISH = 'button, [role="button"], input[type="submit"], input[type="button"], a';
  const styles = new Map<string, PageFacts["styles"][number]>(), radii = new Map<string, { px: number; count: number; elements: Set<string> }>();
  const borders = new Map<string, PageFacts["borders"][number]>(), durations = new Map<string, { value: string; ms: number; count: number }>();
  const anims = new Map<string, PageFacts["animations"][number]>(), buttons = new Map<string, PageFacts["buttons"][number]>(), frames = new Map<string, PageFacts["buttons"][number]>();
  const split = (s: string) => s.split(/,(?![^(]*\))/).map((x) => x.trim());
  const ms = (s: string) => Math.round(parseFloat(s) * (/ms$/.test(s) ? 1 : 1000)) || 0;

  // Colours inside a code sample or an editor are the syntax theme's, not the brand's.
  const CODE = 'pre, code, kbd, samp, [class*="syntax" i], [class*="codeblock" i], [class*="code-block" i], [class*="highlight" i] span, [class*="prism" i], [class*="hljs" i], [class*="editor" i], [class*="terminal" i]';
  const behindPicture = (it: Item, text: string) => !text && it.r.width >= 2 * cell && Boolean(it.el.querySelector("img, video, picture, canvas")); // the colour shown while a picture loads
  const hidden = (i: number, it: Item) => it.r.width >= 2 * cell && it.r.height >= 2 * cell && !shown.has(i); // a fill wholly covered by what sits on it
  const styleOf = new Map<Element, string>();
  for (const [i, it] of items.entries()) {
    const { el, tag, cs, r } = it;
    const inCode = Boolean(el.closest(CODE));
    const bg = cs.backgroundColor, filled = solid(bg), text = ownText(el);
    const control = el.matches('button, [role="button"], input, select, textarea, label');
    const link = el.closest("a");

    const early = r.top < innerHeight;
    if (filled && !inCode && !hidden(i, it) && !behindPicture(it, (el.textContent ?? "").trim())) { add(facts.fills, bg); if (early) add(facts.first, bg); }
    const stops = /gradient\(/.test(cs.backgroundImage) ? (cs.backgroundImage.match(/(?:rgba?|oklch|oklab|color)\([^)]*\)/g) ?? []).filter(solid) : [];
    if (stops.length && r.height >= 16 && r.height <= 100 && r.width <= 520) for (const c of new Set(stops)) { add(facts.marks, c); if (early) add(facts.first, c); }
    if (text) {
      const ink = Math.round(text * Math.max(1, parseFloat(cs.fontSize) / 16) ** 2); // a headline puts more of its colour on the page than a caption
      const rgb = (cs.color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number), coloured = Math.max(...rgb) - Math.min(...rgb) > 40;
      if (!inCode) { add(facts.inks, cs.color); if (early) add(facts.first, cs.color); add(facts.chars, cs.color, ink); }
      if (!inCode && !(link && coloured) && !el.closest('button, [role="button"]')) { const on = behind(el); if (on) add((facts.charsOn[on] ??= {}), cs.color, ink); }
      const size = Math.round(parseFloat(cs.fontSize) * 100) / 100, lh = parseFloat(cs.lineHeight);
      const h = el.closest("h1, h2, h3, h4, h5, h6"), code = el.closest("code, pre, kbd, samp");
      const context = h ? `heading-${h.tagName[1]}` : code ? "mono" : size >= 48 ? "display" : control || el.closest('button, [role="button"], select') ? "ui" : link ? "link" : size <= 12 ? "caption" : tag === "p" || tag === "li" || tag === "dd" || tag === "blockquote" || el.closest("p, li") ? "body" : "text";
      const fams = cs.fontFamily.split(",").map((f) => f.trim().replace(/^["']|["']$/g, ""));
      const s = { context, family: fams[0] ?? "", fallbacks: fams.slice(1).join(", "), size, weight: parseInt(cs.fontWeight, 10) || 400, lineHeight: Number.isFinite(lh) && size ? (lh / size).toFixed(2) : null, spacing: cs.letterSpacing === "normal" || parseFloat(cs.letterSpacing) === 0 ? null : cs.letterSpacing, transform: cs.textTransform === "none" ? null : cs.textTransform };
      const k = JSON.stringify(s), have = styles.get(k);
      if (have) { have.count++; have.chars += text; } else styles.set(k, { ...s, count: 1, chars: text });
      if (!styleOf.has(el)) styleOf.set(el, k);
    }

    const widths = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth], kinds = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle], lines = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
    const side = widths.findIndex((w, i) => parseFloat(w) > 0 && kinds[i] !== "none" && alpha(lines[i]!) > 0.05);
    const bordered = side >= 0;
    if (bordered) {
      const all = widths.every((w) => w === widths[0]) && kinds.every((x) => x === kinds[0]);
      const b = { width: all ? widths[0]! : widths.join(" "), style: all ? kinds[0]! : kinds.join(" "), color: lines[side]! };
      const k = JSON.stringify(b), have = borders.get(k);
      if (have) have.count++; else borders.set(k, { ...b, count: 1 });
      if (solid(b.color) && !inCode) add(facts.lines, b.color);
    }
    if (cs.boxShadow !== "none") add(facts.shadows, cs.boxShadow);
    if (/gradient\(/.test(cs.backgroundImage)) for (const g of split(cs.backgroundImage)) if (/gradient\(/.test(g)) add(facts.gradients, g);
    if ((filled || bordered || cs.boxShadow !== "none" || tag === "img" || tag === "video") && r.width >= 8 && r.height >= 8) {
      const v = cs.borderTopLeftRadius, px = /%/.test(v) ? (parseFloat(v) / 100) * Math.min(r.width, r.height) : parseFloat(v);
      if (px > 0) { const have = radii.get(v) ?? { px: /%/.test(v) && parseFloat(v) >= 50 ? 9999 : px, count: 0, elements: new Set<string>() }; have.count++; have.elements.add(tag); radii.set(v, have); }
    }
    for (const v of [cs.paddingTop, cs.paddingLeft, cs.marginTop, cs.marginBottom, cs.rowGap]) { const n = parseFloat(v); if (n > 0 && n <= 200 && Number.isInteger(n)) add(facts.gaps, String(n)); }

    // Motion: the transitions an element would run, one count per distinct duration it declares.
    const td = split(cs.transitionDuration), tf = split(cs.transitionTimingFunction), tp = split(cs.transitionProperty);
    if (td.some((d) => ms(d) > 0) && tp.some((p) => p !== "none")) {
      for (const d of new Set(td)) if (ms(d) > 0) { const have = durations.get(d); if (have) have.count++; else durations.set(d, { value: d, ms: ms(d), count: 1 }); }
      for (const f of new Set(tf)) add(facts.easings, f);
      const where = el.closest('dialog, [role="dialog"], [aria-modal="true"]') ? "modal" : el.matches('button, [role="button"]') ? "button" : el.matches("input, select, textarea") ? "input" : el.matches("a") ? "link" : el.closest("nav, header") ? "nav" : /^(img|video|picture)$/.test(tag) ? "media" : /\bcard\b|card/i.test(String(el.getAttribute("class") ?? "")) ? "card" : "other";
      if (where !== "other") { const c = (facts.contexts[where] ??= { count: 0, durations: {}, easings: {}, props: {} }); c.count++; for (const d of new Set(td)) if (ms(d) > 0) add(c.durations, d); for (const f of new Set(tf)) add(c.easings, f); for (const p of new Set(tp)) add(c.props, p); }
    }
    if (cs.animationName !== "none") {
      const n = split(cs.animationName), d = split(cs.animationDuration), f = split(cs.animationTimingFunction);
      n.forEach((name, i) => { if (name === "none") return; const have = anims.get(name); if (have) have.count++; else anims.set(name, { name, duration: d[i % d.length]!, easing: f[i % f.length]!, count: 1 }); });
    }

    // Buttons: something to press, with a fill and the proportions of a button. The fill may sit on a layer inside the
    // link, when that layer holds all of its words. On a page with no such button, a box around a link that says nothing
    // else is one (a page builder's frame, or a plain link laid over a drawn button).
    const press = el.matches(BUTTONISH) ? el : filled ? el.closest(BUTTONISH) : null, words = (e: Element) => (e.textContent ?? "").replace(/\s+/g, " ").trim();
    const layer = press && press !== el && words(el) === words(press) && !(byEl.get(press) && solid(byEl.get(press)!.cs.backgroundColor));
    const within = filled && !press && r.width <= 520 && r.height <= 100 ? el.querySelector(BUTTONISH) : null;
    const frame = within && words(within) && !words(el).split(words(within)).join("").trim() && !(byEl.get(within) && solid(byEl.get(within)!.cs.backgroundColor));
    if ((filled || stops.length) && (press === el || layer || frame) && r.width >= 40 && r.width <= 520 && r.height >= 20 && r.height <= 100) {
      const label = frame ? words(within!) : (tag === "input" ? (el as HTMLInputElement).value : (el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim();
      // half of a split button is square where the halves meet: its roundest corner is the button's
      const corner = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomLeftRadius].sort((a, b) => parseFloat(b) - parseFloat(a))[0]!;
      if (label && label.length <= 40) {
        const b = { text: label, backgroundColor: filled ? bg : stops[0]!, color: cs.color, borderRadius: corner, boxShadow: cs.boxShadow };
        const k = JSON.stringify(b), into = frame ? frames : buttons, have = into.get(k);
        if (have) have.count++; else into.set(k, { ...b, count: 1 });
      }
    }
  }
  // The headline: the largest words of the first screen that are not navigation, a control or code; a main heading
  // counts for half as much again, so a product picture's own titles do not beat it.
  let lead: { el: Element; size: number } | undefined;
  for (const { el, r } of items) {
    const heading = /^H[1-3]$/.test(el.tagName); if (!heading && (!ownText(el) || el.closest("h1, h2, h3"))) continue;
    if (r.top + parseFloat(getComputedStyle(el).fontSize) > innerHeight || r.bottom <= 0 || el.closest(`nav, footer, ${CODE}, button, [role="button"], select, textarea, dialog, [role="dialog"]`)) continue;
    const said = (el.textContent ?? "").replace(/\s+/g, " ").trim(); if (said.replace(/[^\p{L}\p{N}]/gu, "").length < 6) continue;
    const leaf = [el, ...el.querySelectorAll("*")].filter((e) => styleOf.has(e)).sort((a, b) => ownText(b) - ownText(a))[0]; if (!leaf) continue;
    const size = parseFloat(getComputedStyle(leaf).fontSize) * (el.tagName === "H1" ? 1.5 : 1);
    if (size >= 16 && (!lead || size > lead.size + 0.5)) lead = { el: leaf, size };
  }
  if (lead) styles.get(styleOf.get(lead.el)!)!.headline = true;
  facts.styles = [...styles.values()].sort((a, b) => b.size - a.size || b.count - a.count);
  facts.radii = [...radii].map(([value, v]) => ({ value, px: v.px, count: v.count, elements: [...v.elements] })).sort((a, b) => b.count - a.count);
  facts.borders = [...borders.values()].sort((a, b) => b.count - a.count);
  facts.durations = [...durations.values()].sort((a, b) => b.count - a.count);
  facts.animations = [...anims.values()].sort((a, b) => b.count - a.count);
  facts.buttons = [...(buttons.size ? buttons : frames).values()];

  // The page's own named colours, as the browser resolves them, and its breakpoints.
  const probe = document.createElement("span"); probe.style.display = "none"; body.appendChild(probe);
  const wrappers: Element[] = [root, body]; // and the app's own wrapper, where frameworks set them
  for (let e: Element = body, d = 0; d < 6; d++) { const next = [...e.children].find((c) => { const it = byEl.get(c); return it && it.r.width >= 0.9 * W && it.r.height >= 0.8 * body.getBoundingClientRect().height; }); if (!next) break; wrappers.push(next); e = next; }
  for (const el of wrappers) {
    const map = (el as Element & { computedStyleMap?: () => Iterable<[string, unknown[]]> }).computedStyleMap?.(); if (!map) continue;
    for (const [name, value] of map) {
      if (!name.startsWith("--") || facts.tokens[name]) continue;
      const v = String((value as unknown as unknown[])[0] ?? "").trim(); if (!v || v.length > 80) continue;
      const literal = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|oklch|oklab|lch|lab|color)\(.+\))$/i.test(v) ? v : /^\d[\d.]*%?[\s,]+[\d.]+%?[\s,]+[\d.]+%?$/.test(v) ? (/%/.test(v) ? `hsl(${v})` : `rgb(${v})`) : "";
      if (!literal) continue;
      probe.style.color = ""; probe.style.color = literal; if (!probe.style.color) continue;
      const c = getComputedStyle(probe).color; if (solid(c)) facts.tokens[name] = c;
    }
  }
  probe.remove();
  const points = new Set<number>();
  const media = (rules: CSSRuleList, depth: number) => { for (const r of rules) { if (r instanceof CSSMediaRule) for (const m of r.conditionText.matchAll(/(?:min|max)-width:\s*([\d.]+)(px|em|rem)/g)) points.add(Math.round(+m[1]! * (m[2] === "px" ? 1 : 16))); const inner = (r as CSSGroupingRule).cssRules; if (inner && depth < 4) media(inner, depth + 1); } };
  for (const s of document.styleSheets) { try { media(s.cssRules, 0); } catch { /* unreadable */ } }
  facts.breakpoints = [...points].sort((a, b) => a - b);

  // The logo: the mark near the top left, most often inside the link home, most often called a logo.
  facts.siteName = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content")?.trim() || undefined;
  const livePath = (href: string) => href.replace(/^(?:https?:)?\/\/web\.archive\.org/, "").replace(/^\/web\/\d+[a-z_]*\//, "");
  const home = (a: Element | null) => { if (!a) return false; const h = livePath(a.getAttribute("href") ?? ""); return /^(\/?|https?:\/\/[^/?#]+\/?|\/?(index\.html?|home|[a-z]{2}(-[a-z]{2})?)\/?)([?#].*)?$/i.test(h) && h !== ""; };
  let best: { it: Item; score: number; url?: string } | undefined;
  // An image that did not load has no size of its own: its link's box says where it sits.
  const unsized: Item[] = [...document.querySelectorAll("header img, nav img, a img")].filter((el) => !byEl.has(el) && getComputedStyle(el).display !== "none").flatMap((el) => { const r = (el.closest("a") ?? el.parentElement)?.getBoundingClientRect(); return r && r.width > 0 && r.bottom > 0 ? [{ el, tag: "img", cs: getComputedStyle(el), r: new DOMRect(r.left, r.top, Math.max(24, Math.min(r.width, 200)), Math.max(16, Math.min(r.height, 60))) }] : []; });
  const firstLink = [...document.querySelectorAll("header a, nav a, [role=banner] a")].find((a) => { const r = a.getBoundingClientRect(); return r.width > 10 && r.height > 8 && r.top >= 0 && r.top < 160 && a.querySelector("svg, img"); });
  for (const it of [...items, ...unsized]) {
    const { el, tag, cs, r } = it;
    const bgUrl = /url\("?([^")]+)"?\)/.exec(cs.backgroundImage)?.[1];
    if (!(tag === "svg" || tag === "img" || bgUrl) || r.top > 260 || r.width < 12 || r.height < 8 || r.width > 420 || r.height > 200) continue;
    if (el.parentElement?.closest("svg")) continue;
    const a = el.closest("a"), near = [el, el.parentElement, el.parentElement?.parentElement, a].filter(Boolean) as Element[];
    const words = near.map((e) => `${e.getAttribute("class") ?? ""} ${e.id} ${e.getAttribute("aria-label") ?? ""} ${e.getAttribute("alt") ?? ""} ${e.getAttribute("title") ?? ""} ${e === el ? (el.getAttribute("src") ?? "").slice(0, 300) : ""}`).join(" ").toLowerCase();
    let score = 0;
    if (/logo|brand|wordmark/.test(words)) score += 4;
    if (home(a)) score += 4;
    else if (a && a === firstLink) score += 3; // the first picture link of the header, wherever it points
    if ((facts.siteName && words.includes(facts.siteName.toLowerCase())) || (own.length > 2 && words.includes(own))) score += 2;
    if (el.closest("header, nav, [role=banner], [class*=header i], [class*=nav i], [id*=header i], [id*=nav i]")) score += 2;
    if (r.top < 120) score += 1;
    if (r.left < W / 2) score += 1;
    if (/app-?store|google-?play|customer|partner/.test(words) || (!/logo|wordmark/.test(words) && /search|menu|hamburger|close|arrow|chevron|caret|flag|avatar|cart|badge|\bicon-/.test(words))) score -= 5;
    if (/facebook|twitter|linkedin|instagram|youtube|github|tiktok|google|slide|hero|banner-|icon-?home|homeicon/.test(own.length > 2 ? words.split(own).join(" ") : words)) score -= 5; // another company's mark, unless it is this one's
    // a picture over or beside its own written label (Home, Pricing) is that link's icon; the brand's name beside the mark is not a label
    const label = a ? [a, ...a.querySelectorAll("*")].filter((e) => byEl.has(e) && ownText(e) && !e.closest("svg")).map((e) => [...e.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(" ")).join(" ").replace(/\s+/g, " ").trim().toLowerCase() : "";
    const named = label.replace(/[^\p{L}\p{N}]/gu, ""), site = (facts.siteName ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const drawn = tag === "svg" ? [...el.querySelectorAll("use, title")].map((e) => `${e.getAttribute("href") ?? e.getAttribute("xlink:href") ?? ""} ${e.textContent ?? ""}`).join(" ").toLowerCase() : ""; // a drawing that says whose mark it is
    if (named.length > 1 && !/logo|wordmark/.test(words + drawn) && !(own.length > 2 && drawn.includes(own)) && !(own.length > 2 && named.includes(own)) && !(site && (named.includes(site) || site.includes(named)))) score -= 5;
    if (r.width < 16 || (r.width <= 24 && !/logo|brand|wordmark/.test(words))) score -= 2;
    if (score >= 6 && (!best || score > best.score)) best = { it, score, ...(bgUrl && tag !== "img" && tag !== "svg" ? { url: bgUrl } : {}) };
  }
  if (best) {
    const { el, tag, cs } = best.it;
    // an <svg> that only frames a picture file is that file
    const framed = tag === "svg" && !el.querySelector("path, text, use, rect, circle, polygon") ? el.querySelector("image") : null, file = framed?.getAttribute("href") ?? framed?.getAttribute("xlink:href");
    if (file) facts.logo = { inline: false, url: new URL(file, document.baseURI).href, source: "img" };
    else if (tag === "svg") {
      const copy = el.cloneNode(true) as SVGElement; copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      // Colours that come from the page's CSS are written into the file, which is read on its own.
      const colours = new Set<string>();
      const from = [el, ...el.querySelectorAll("*")], to = [copy, ...copy.querySelectorAll("*")];
      from.forEach((f, i) => { const c = getComputedStyle(f), t = to[i] as SVGElement; if (/^(path|rect|circle|ellipse|polygon|use|text)$/i.test(f.tagName) && c.display !== "none" && !f.closest("defs, clipPath, mask")) for (const x of [c.fill, c.stroke]) if (/^(rgb|color|okl|lab|lch)/.test(x) && solid(x)) colours.add(x); if (!/^(svg|g|path|rect|circle|ellipse|polygon|polyline|line|use|text)$/i.test(f.tagName)) return; if (c.fill && f.tagName !== "svg" && !/^url/.test(c.fill)) t.setAttribute("fill", c.fill); if (c.stroke && c.stroke !== "none" && f.tagName !== "svg" && !/^url/.test(c.stroke)) t.setAttribute("stroke", c.stroke); if (c.display === "none") t.setAttribute("display", "none"); });
      if (!copy.getAttribute("width")) copy.setAttribute("width", String(Math.round(best.it.r.width)));
      if (!copy.getAttribute("height")) copy.setAttribute("height", String(Math.round(best.it.r.height)));
      copy.setAttribute("color", cs.color);
      facts.logo = { inline: true, markup: new XMLSerializer().serializeToString(copy), source: "svg", colours: [...colours].slice(0, 12) };
    } else if (tag === "img") { const i = el as HTMLImageElement; const u = i.getAttribute("src") || i.getAttribute("data-src") || ""; if (u) facts.logo = { inline: false, url: new URL(u, document.baseURI).href, source: "img" }; }
    else if (best.url) facts.logo = { inline: false, url: new URL(best.url, document.baseURI).href, source: "css-background" };
  }
  for (const l of document.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i]')) { const h = l.getAttribute("href"); if (h) try { facts.favicons.push({ url: new URL(h, document.baseURI).href }); } catch { /* not an address */ } }
  return facts;
}

const confidence = (n: number) => (n > 10 ? "high" : n > 3 ? "medium" : "low");
const top = (o: Counted) => Object.entries(o).sort((a, b) => b[1] - a[1]);

/** Colours folded into the ones the page uses most: a shade nobody could tell apart is the same colour. */
export function foldColours(counts: Counted): { hex: string; count: number }[] {
  const exact = new Map<string, number>();
  for (const [c, n] of Object.entries(counts)) { const hex = normaliseHex(c); if (hex) exact.set(hex, (exact.get(hex) ?? 0) + n); }
  const out: { hex: string; count: number }[] = [];
  for (const [hex, count] of [...exact].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const near = out.find((o) => deltaE(o.hex, hex) <= SAME_COLOUR_DELTA);
    if (near) near.count += count; else out.push({ hex, count });
  }
  return out;
}

/** A chromatic colour absent from the first screen must be used this often to be kept. */
export const LATE_MIN_SHARE = 0.05;
/** A fill must cover this much of the screenshot to be the surface; under it the screen is all pictures and the page's own background stands. */
export const SURFACE_MIN_AREA = 0.04;
/** A chromatic colour covering this much of the screenshot is on the first screen: about 250 of 1440 × 900 pixels. */
export const ON_SCREEN_MIN_AREA = 0.0002;
/**
 * The surface: of the fills the page declares, the one that covers most of the first screen. The screenshot decides,
 * because a fill can sit under a picture that had not loaded or inside a panel nobody sees; with no screenshot, the
 * painted area measured from the boxes.
 */
export function surfaceColour(f: Pick<PageFacts, "seen" | "firstSeen" | "canvas">, areaOf?: (hexes: string[]) => Record<string, number>): string {
  const canvas = normaliseHex(f.canvas) ?? "#FFFFFF";
  if (!areaOf) return foldColours(f.firstSeen)[0]?.hex ?? foldColours(f.seen)[0]?.hex ?? canvas;
  const fills = [...new Set([canvas, ...foldColours(f.firstSeen).slice(0, 12).map((c) => c.hex), ...foldColours(f.seen).slice(0, 12).map((c) => c.hex)])];
  const areas = areaOf(fills);
  const best = [...fills].sort((a, b) => (areas[b] ?? 0) - (areas[a] ?? 0))[0]!;
  // a dark photograph is full of near-black: another fill must clearly beat the page's own background
  return (areas[best] ?? 0) >= SURFACE_MIN_AREA && (areas[best] ?? 0) > 1.5 * (areas[canvas] ?? 0) ? best : canvas;
}

/** A colour must set this share of the words to be the ink. */
export const INK_MIN_SHARE = 0.08;
/** The words that sit on the surface; every word when none was found there (a page whose copy all sits on cards or pictures). */
function charsOver(f: Pick<PageFacts, "chars" | "charsOn">, surface: string): Counted {
  const out: Counted = {};
  for (const [bg, inks] of Object.entries(f.charsOn)) { const hex = normaliseHex(bg); if (hex && deltaE(hex, surface) <= SAME_COLOUR_DELTA) for (const [c, n] of Object.entries(inks)) out[c] = (out[c] ?? 0) + n; }
  return Object.keys(out).some((c) => contrastRatio(normaliseHex(c) ?? "#000000", surface) >= 3) ? out : Object.fromEntries(Object.entries(f.chars).filter(([c]) => contrastRatio(normaliseHex(c) ?? "#000000", surface) >= 3));
}
/** The ink: of the colours that set a real share of the words, the one that stands out most from the page; a paler shade used for long secondary copy is not the ink. */
export function inkColour(chars: Counted, surface: string): string | undefined {
  const inks = foldColours(chars), total = inks.reduce((a, c) => a + c.count, 0) || 1;
  const readable = inks.filter((c) => contrastRatio(c.hex, surface) >= 3);
  return readable.filter((c) => c.count / total >= INK_MIN_SHARE).sort((a, b) => contrastRatio(b.hex, surface) - contrastRatio(a.hex, surface))[0]?.hex ?? readable[0]?.hex ?? inks[0]?.hex;
}

/** The buttons a visitor meets first: those whose colour is on the screenshot, or all of them when none is. */
function onScreenButtons(buttons: PageFacts["buttons"], areaOf?: (hexes: string[]) => Record<string, number>): PageFacts["buttons"] {
  if (!areaOf || !buttons.length) return buttons;
  const hex = (b: PageFacts["buttons"][number]) => normaliseHex(b.backgroundColor) ?? "", areas = areaOf([...new Set(buttons.map(hex))]);
  const met = buttons.filter((b) => (areas[hex(b)] ?? 0) >= ON_SCREEN_MIN_AREA);
  return met.length ? met : buttons;
}

/** The page's facts in the shape the rules read. Pure. */
export function shapeFacts(f: PageFacts, heroPng?: Buffer): PageReading {
  const uses: Counted = {};
  for (const part of [f.fills, f.inks, f.lines, f.marks]) for (const [c, n] of Object.entries(part)) uses[c] = (uses[c] ?? 0) + n;
  const all = foldColours(uses), total = all.reduce((a, c) => a + c.count, 0) || 1;
  const tokens = Object.entries(f.tokens).map(([name, c]) => ({ name, hex: normaliseHex(c) })).filter((t): t is { name: string; hex: string } => Boolean(t.hex));
  const areaOf = heroPng ? (hexes: string[]) => paletteAreas(heroPng, hexes) : undefined;
  const surface = surfaceColour(f, areaOf);
  const text = inkColour(charsOver(f, surface), surface);
  // Kept: the roles, and every colour used often enough to be a choice.
  const drawn = areaOf?.(all.slice(0, 60).map((c) => c.hex)) ?? {};
  const palette = all.filter((c, i) => (i < 24 && c.count / total >= 0.004) || c.hex === surface || c.hex === text || (!isNeutral(c.hex) && (drawn[c.hex] ?? 0) >= ON_SCREEN_MIN_AREA));
  if (!palette.some((c) => c.hex === surface)) palette.push({ hex: surface, count: 1 });
  // A logo drawn in one strong colour names the brand colour; it is kept however seldom the rest of the page uses it.
  const mark = foldColours(Object.fromEntries((f.logo?.colours ?? []).map((c) => [c, 1]))).filter((c) => !isNeutral(c.hex));
  if (mark.length === 1 && !palette.some((c) => deltaE(c.hex, mark[0]!.hex) <= SAME_COLOUR_DELTA)) palette.push({ hex: mark[0]!.hex, count: 1 });
  const logoColour = mark.length === 1 ? palette.find((c) => deltaE(c.hex, mark[0]!.hex) <= SAME_COLOUR_DELTA)?.hex : undefined;
  // A chromatic colour nobody meets on the first screen is not the brand's unless the page names it so or uses it
  // often: one diagram, a customer's card or a closed panel lower down. It stays in the palette, marked.
  const early = foldColours(f.first), areas = areaOf?.(palette.map((c) => c.hex));
  const elsewhere = (hex: string) => !isNeutral(hex) && !(areas ? (areas[hex] ?? 0) >= ON_SCREEN_MIN_AREA : early.some((e) => deltaE(e.hex, hex) <= SAME_COLOUR_DELTA));
  const gaps = top(f.gaps), on = (base: number) => gaps.reduce((a, [v, n]) => a + (+v % base === 0 ? n : 0), 0) / (gaps.reduce((a, [, n]) => a + n, 0) || 1);
  return {
    meta: { schemaVersion: `brandlore-measure/${MEASURE_VERSION}` },
    siteName: f.siteName,
    ...(f.logo ? { logo: { inline: f.logo.inline, source: f.logo.source, ...(f.logo.markup ? { markup: f.logo.markup } : {}), ...(f.logo.url ? { url: f.logo.url } : {}), ...(logoColour ? { colour: logoColour } : {}) } } : {}),
    favicons: f.favicons.map((x) => (x.url.startsWith("data:") ? { url: x.url, dataUri: x.url } : { url: x.url })),
    colors: {
      semantic: { background: surface, ...(text ? { text } : {}) },
      palette: palette.map((c) => ({ color: c.hex, normalized: c.hex, count: c.count, confidence: confidence(c.count), ...(elsewhere(c.hex) && c.count / total < LATE_MIN_SHARE ? { elsewhere: true } : {}), tokens: tokens.filter((t) => t.hex === c.hex || deltaE(t.hex, c.hex) <= SAME_COLOUR_DELTA).map((t) => t.name) })),
    },
    typography: { styles: f.styles.map((s) => ({ ...s, size: `${s.size}px` })) },
    spacing: { scaleType: on(8) >= 0.6 ? "8px" : on(4) >= 0.6 ? "4px" : "custom", commonValues: gaps.slice(0, 20).map(([v, n]) => ({ numericValue: +v, count: n })) },
    borders: { combinations: f.borders.map((b) => ({ ...b, confidence: confidence(b.count) })) },
    borderRadius: { values: f.radii.map((r) => ({ value: r.value, count: r.count, confidence: confidence(r.count), numericValue: r.px, elements: r.elements })) },
    shadows: top(f.shadows).map(([shadow, count]) => ({ shadow, count })),
    gradients: top(f.gradients).map(([gradient, count]) => ({ gradient, count })),
    motion: {
      durations: f.durations,
      easings: top(f.easings).map(([value, count]) => ({ value, count })),
      animations: f.animations,
      contexts: Object.fromEntries(Object.entries(f.contexts).map(([k, c]) => [k, { count: c.count, durations: top(c.durations).map((x) => x[0]), easing: top(c.easings)[0]?.[0], props: top(c.props).map((x) => x[0]).slice(0, 6) }])),
    },
    components: { buttons: onScreenButtons(f.buttons, areaOf).map((b) => ({ text: b.text, count: b.count, confidence: "high", states: { default: { backgroundColor: b.backgroundColor, color: b.color, borderRadius: b.borderRadius, boxShadow: b.boxShadow } } })) },
    breakpoints: f.breakpoints.map((px) => ({ px: `${px}px` })),
  } as PageReading;
}

/** One browser for a run; a page that breaks it gets a fresh one. */
export class PageReader {
  private browser?: Browser;
  async read(html: string, heroPng?: Buffer, own = ""): Promise<PageReading> {
    for (let attempt = 0; ; attempt++) {
      try { return shapeFacts(await this.facts(html, own), heroPng); }
      catch (e) { await this.close(); if (attempt) throw new Error(`the saved page could not be measured: ${(e as Error).message.split("\n")[0]}`); }
    }
  }
  async facts(html: string, own = ""): Promise<PageFacts> {
    this.browser ??= await chromium.launch();
    const context = await this.browser.newContext({ viewport: MEASURE_VIEWPORT, deviceScaleFactor: 1, reducedMotion: "no-preference", colorScheme: "light", serviceWorkers: "block" });
    let timer: NodeJS.Timeout | undefined;
    try {
      const page = await context.newPage();
      // tsx names the functions it compiles with a helper the page does not have
      await page.addInitScript({ content: "globalThis.__name = (f) => f" });
      const at = NOWHERE;
      await page.route("**/*", (r) => (r.request().url() === at && r.request().isNavigationRequest() && r.request().frame() === page.mainFrame()
        ? r.fulfill({ contentType: "text/html; charset=utf-8", headers: { "content-security-policy": "script-src 'none'" }, body: html }) : r.abort()));
      const work = (async () => { await page.goto(at, { waitUntil: "domcontentloaded", timeout: MEASURE_TIMEOUT_MS }); return page.evaluate(readPage, own.toLowerCase()); })();
      const limit = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`took longer than ${MEASURE_TIMEOUT_MS / 1000}s`)), MEASURE_TIMEOUT_MS); });
      return await Promise.race([work, limit]);
    } finally { clearTimeout(timer); await context.close().catch(() => {}); }
  }
  async close(): Promise<void> { const b = this.browser; this.browser = undefined; await b?.close().catch(() => {}); }
}
