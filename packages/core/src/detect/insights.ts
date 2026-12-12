import { PNG } from "pngjs";
import { contrastRatio, lightness, normaliseHex, type BrandSystem } from "../extract/schema.js";
import type { Capture } from "../ingest/types.js";
import type { DembrandtResult } from "../providers/brandlore/dembrandt.js";
import { durationStats } from "../extract/motion.js";

export interface Insights {
  sprawl: { navLinks: number; navDepth: number; hasPricing: boolean; hasEnterprise: boolean; hasDocs: boolean; hasContactSales: boolean; navWords: string[] };
  tech: { frameworks: string[]; signals: Record<string, number> };
  velocity?: { distinctVersionsPerMonth: number; capturesPerMonth: number; ratio: number };
  socialProof: string[];
  /** source "voice" when the nav/body regex said unknown and the model-read voice supplied the label (#16). */
  audience: { label: "developers" | "enterprise" | "smb" | "consumers" | "mixed" | "unknown"; evidence: string[]; source?: "voice" };
  /** The <html lang> attribute, when declared. */
  lang?: string;
  typeScale?: { maxHeadingPx: number; headingWeight?: string; families?: number };
  darkMode: boolean;
  systemisation?: { colors: number; radii: number; shadows: number; breakpoints?: number };
  /** WCAG contrast of body text and of the CTA against the surface; AA is 4.5 for text, 3 for large UI. */
  contrast?: { text: number; textAA: boolean; cta?: number; ctaAA?: boolean };
  /** Hero composition from the screenshot: where the non-background pixels sit, and how much of the viewport they cover. */
  layout?: { composition: "left" | "centred" | "right" | "split" | "full-bleed"; leftShare: number; rightShare: number; inkCoverage: number };
  pageWeight?: { stylesheets: number; cssBytes: number };
  /** Full-page screenshot height in px: how long the homepage is. */
  pageHeightPx?: number;
  motion?: { transitions: number; medianMs: number | null };
  logo?: string;
}

/** Height of a baseline or progressive JPEG from its SOF marker, no decoder needed. */
export function jpegHeight(buf: Buffer): number | undefined {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return buf.readUInt16BE(i + 5);
    const len = buf.readUInt16BE(i + 2);
    i += 2 + len;
  }
  return undefined;
}

/**
 * Transitions on the page and their median, through the one motion definition (extract/motion.ts durationStats):
 * count-weighted with no per-entry cap, a duration read from `ms` or else from its CSS value ("0.08s" is 80 ms),
 * non-positive entries dropped. Undefined when Dembrandt listed no durations.
 */
export function motion(raw?: DembrandtResult): Insights["motion"] | undefined {
  const d = raw?.motion?.durations;
  if (!Array.isArray(d) || !d.length) return undefined;
  const s = durationStats(d);
  return { transitions: s.total, medianMs: s.medianMs };
}

const strip = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "");
const text = (fragment: string) => fragment.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** Links inside <nav> and <header> with their hrefs, hidden panels included (the DOM is post-render, menus and all). */
export function navEntries(html: string): { text: string; href: string }[] {
  const h = strip(html);
  const blocks = [...h.matchAll(/<(nav|header)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  const source = blocks.length ? blocks.join("\n") : h.slice(0, 60_000);
  const out: { text: string; href: string }[] = [];
  const seen = new Set<string>();
  for (const a of source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const t = text(a[2]);
    if (!t || t.length > 40) continue;
    const href = /\bhref=["']([^"']*)["']/i.exec(a[1])?.[1] ?? "";
    const key = `${t}\u0000${href}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ text: t, href });
  }
  return out;
}

export function navLinks(html: string): string[] {
  return [...new Set(navEntries(html).map((e) => e.text))];
}

/** The ISO 639-1 language codes of LOCALE_CODES (the events stage tells a language prefix from a country one). */
export const LANGUAGE_CODES = new Set((
  "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu " +
  "fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko " +
  "kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi " +
  "pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk " +
  "ur uz ve vi vo wa wo xh yi yo za zh zu"
).split(" "));
/**
 * Two-letter codes read as a locale prefix: ISO 639-1 languages (/de/, /ja/) and ISO 3166-1 countries (/us/, /jp/,
 * /gb/), each optionally with a region (/en-us/, /pt_BR/, /zh-hans/). Three-letter segments are never a prefix, so
 * /api, /api-docs and /dev keep their slug.
 */
export const LOCALE_CODES = new Set([...LANGUAGE_CODES, ...(
  "ad ag ai al ao aq at au aw ax bb bd bf bj bl bq bv bw by bz cc cd cf cg ci ck cl cm cn cw cx cz dj dk dm do ec eg eh er fk fm gb " +
  "ge gf gg gh gi gm gp gq gr gs gt gw gy hk hm hn il im in iq ir je jm jo jp ke kh kp kw kz lc lk lr ls ly ma mc md me mf mm mo mp " +
  "mq mu mv mw mx mz nc nf ni np nu nz pe pf pg ph pk pm pn pr pw py qa re rs sb sh sj sx sy sz tc td tf tj tm tv tz ua um us uy " +
  "va vc vg vn vu wf ws ye yt zm zw"
).split(" ")]);
const LOCALE_PREFIX = /^\/([a-z]{2})(?:[-_][a-z0-9]{2,4})?(?=\/|$)/;

/** Host and first two path segments of a link, with the Wayback prefix and a known locale prefix (/de/, /ja-JP/, /zh_CN/, /us/) removed. */
export function linkRoute(href: string): { host: string; slug: string } {
  let u = href.trim().replace(/^(?:https?:\/\/web\.archive\.org)?\/web\/\d{4,17}[a-z_]*\//i, "");
  let host = "";
  if (/^https?:\/\//i.test(u)) {
    try { const url = new URL(u); host = url.hostname.toLowerCase(); u = url.pathname; } catch { return { host: "", slug: "" }; }
  } else if (u.startsWith("//")) {
    try { const url = new URL(`https:${u}`); host = url.hostname.toLowerCase(); u = url.pathname; } catch { return { host: "", slug: "" }; }
  }
  const raw = u.split(/[?#]/)[0].toLowerCase();
  const loc = LOCALE_PREFIX.exec(raw);
  const path = loc && LOCALE_CODES.has(loc[1]) ? raw.slice(loc[0].length) : raw;
  const segs = path.split("/").filter(Boolean).slice(0, 2);
  return { host, slug: segs.join("/") };
}

/**
 * Sprawl flags from where the links go, not what they say (#16): URL slugs stay English on most localised sites.
 * The link text is kept as a secondary signal for sites that route everything through one path.
 */
const SLUGS = {
  pricing: /^(pricing|plans)(\/|$)/,
  enterprise: /^enterprise(\/|$)/,
  docs: /^(docs|documentation|developers?|api|api-reference|api-docs)(\/|$)/,
  sales: /^(contact-sales|contact\/sales|sales|demo|request-demo|request-a-demo|book-a-demo|book-demo|get-a-demo|talk-to-sales|schedule-demo)(\/|$)/,
};
const DOCS_HOST = /^(docs|developers?|api|dev)\./;

export function sprawl(html: string): Insights["sprawl"] {
  const entries = navEntries(html);
  const words = [...new Set(entries.map((e) => e.text))];
  const joined = words.join(" | ").toLowerCase();
  const routes = entries.map((e) => linkRoute(e.href));
  const slug = (re: RegExp) => routes.some((r) => re.test(r.slug));
  const depth = (html.match(/<ul\b[^>]*>[\s\S]*?<ul\b/gi) ?? []).length > 0 ? 2 : 1;
  return {
    navLinks: words.length, navDepth: depth,
    hasPricing: slug(SLUGS.pricing) || /\bpricing\b/.test(joined),
    hasEnterprise: slug(SLUGS.enterprise) || /\benterprise\b/.test(joined),
    hasDocs: slug(SLUGS.docs) || routes.some((r) => DOCS_HOST.test(r.host)) || /\b(docs|documentation|developers?|api)\b/.test(joined),
    hasContactSales: slug(SLUGS.sales) || /contact sales|talk to sales|book a demo|request (a )?demo/.test(joined),
    navWords: words.slice(0, 40),
  };
}

/** The <html lang> attribute, as written. */
export function htmlLang(html: string): string | undefined {
  const tag = /<html\b[^>]*>/i.exec(html)?.[0];
  const m = tag ? /\blang=["']?([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)/.exec(tag) : null;
  return m?.[1];
}

/** Two signals per framework: a markup marker and an asset path. Both must hit, or it is a guess. */
const FINGERPRINTS: { name: string; markup: RegExp; asset: RegExp }[] = [
  { name: "Next.js", markup: /id="__next"|__NEXT_DATA__|__next_f/i, asset: /\/_next\//i },
  { name: "Gatsby", markup: /id="___gatsby"|gatsby-/i, asset: /\/page-data\/|gatsby/i },
  { name: "Nuxt", markup: /id="__nuxt"|__NUXT__/i, asset: /\/_nuxt\//i },
  { name: "Remix", markup: /__remixContext/i, asset: /\/build\/.*\.js|remix/i },
  { name: "Astro", markup: /<astro-island|astro-/i, asset: /\/_astro\//i },
  { name: "SvelteKit", markup: /svelte-|__sveltekit/i, asset: /\/_app\/immutable\//i },
  { name: "Angular", markup: /ng-version=|_nghost|_ngcontent/i, asset: /main\.[0-9a-f]+\.js|polyfills/i },
  { name: "Webflow", markup: /data-wf-page|w-nav|webflow/i, asset: /website-files\.com|webflow\.com/i },
  { name: "WordPress", markup: /wp-block|wp-content|wordpress/i, asset: /wp-content\/|wp-includes\//i },
  { name: "Squarespace", markup: /squarespace|sqs-/i, asset: /squarespace\.com|sqsp/i },
  { name: "Framer", markup: /framer-|data-framer/i, asset: /framerusercontent\.com|framer\.com/i },
  { name: "React", markup: /data-reactroot|data-reactid|__reactContainer|react-dom/i, asset: /react[.-]|\/static\/js\//i },
  { name: "Vue", markup: /data-v-[0-9a-f]{6,}|__vue__/i, asset: /vue[.-]|\/_nuxt\//i },
];

/** Dembrandt reports frameworks as strings or objects ({ name, confidence, … }); keep the names. */
export function frameworkNames(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.map((f) => (typeof f === "string" ? f : (f as { name?: string; framework?: string })?.name ?? (f as { framework?: string })?.framework ?? "")).filter(Boolean);
}

export function techStack(html: string, dembrandtFrameworks: unknown = []): Insights["tech"] {
  const signals: Record<string, number> = {};
  const frameworks: string[] = [];
  for (const fp of FINGERPRINTS) {
    const n = Number(fp.markup.test(html)) + Number(fp.asset.test(html));
    if (n) signals[fp.name] = n;
    if (n === 2) frameworks.push(fp.name);
  }
  for (const f of frameworkNames(dembrandtFrameworks)) if (!frameworks.some((x) => x.toLowerCase() === f.toLowerCase())) frameworks.push(f);
  return { frameworks, signals };
}

/**
 * How often the homepage changed that month: distinct archived versions over captures. Only page rows count (status
 * 200, or absent in caches written before statuses were kept); a redirect row is the archive recording a hop, not a version.
 */
export function velocity(captures: Capture[], month: string): Insights["velocity"] | undefined {
  const prefix = month.replace("-", "");
  const inMonth = captures.filter((c) => (c.status === undefined || c.status === 200) && c.timestamp.startsWith(prefix));
  if (!inMonth.length) return undefined;
  const distinct = new Set(inMonth.map((c) => c.digest)).size;
  return { distinctVersionsPerMonth: distinct, capturesPerMonth: inMonth.length, ratio: +(distinct / inMonth.length).toFixed(2) };
}

/** A class or id that says "logo wall" on its own. */
const WALL_CLASS = /\blogo[-_ ]?(s|wall|cloud|grid|row|strip|marquee|list)\b|\bcustomers?\b|\bclients?\b/i;
/** Words a trust caption uses just before a wall of logos. Only needed when the class does not say so itself. */
const TRUST_CAPTION = /trusted|customers|clients|used by|loved by|powering|teams|join|as seen in/i;
/** A shop-by-brand grid, a product row or anything priced is not social proof. */
const COMMERCE_CLASS = /\bbrands?[-_ ]?(grid|list|menu|filter|nav|carousel)\b|\b(shop|products?|cart|price|pricing|collection|checkout|basket)\b/i;
const COMMERCE_TEXT = /[$€£¥₹₩￥]\s?\d|\d\s?(usd|eur|gbp|jpy|cad|aud)\b|add to (cart|bag|basket)|buy now|in den warenkorb|ajouter au panier|カートに|장바구니/i;
const SENTENCE = /[.!?](\s|$)|[;:]/;
/** Longest stretch read after a container's opening tag when looking for its close. */
const CONTAINER_SPAN = 20_000;

/**
 * Offset from `from` of the close tag that ends the `tag` element opened just before `from`: nested elements of the
 * same name are counted, so a wall whose logos sit in their own divs is read whole (#6). -1 when it is not within `limit`.
 */
export function matchingClose(h: string, from: number, tag: string, limit = CONTAINER_SPAN): number {
  const re = new RegExp(`<(/?)${tag}(?![\\w-])[^>]*>`, "gi");
  re.lastIndex = from;
  let depth = 0;
  for (let m = re.exec(h); m && m.index < from + limit; m = re.exec(h)) {
    if (m[1]) { if (depth === 0) return m.index - from; depth--; }
    else if (!m[0].endsWith("/>")) depth++;
  }
  return -1;
}

/**
 * Customer logo rows (#16, #106), by structure rather than an English word list: a container needs a logo-wall class
 * or a trust caption within 500 characters before it, must not look like commerce, and must yield at least three
 * names. Names come only from alt, aria-label or title on <img>/<svg> (and an SVG <title>), at most 30 characters and
 * four words, with no sentence punctuation; link labels are never read.
 */
export function socialProof(html: string, ownBrand?: string): string[] {
  const h = strip(html);
  const names = new Set<string>();
  const own = ownBrand?.toLowerCase();
  for (const open of h.matchAll(/<(section|div|ul)\b([^>]*)>/gi)) {
    const attrs = open[2];
    const cls = [...attrs.matchAll(/\b(?:class|id)="([^"]*)"/gi)].map((m) => m[1]).join(" ");
    if (COMMERCE_CLASS.test(cls)) continue;
    const captioned = TRUST_CAPTION.test(text(h.slice(Math.max(0, open.index! - 500), open.index!)));
    if (!WALL_CLASS.test(cls) && !captioned) continue;
    const start = open.index! + open[0].length;
    const rel = matchingClose(h, start, open[1]);
    const inner = h.slice(start, start + (rel >= 0 ? rel : CONTAINER_SPAN));
    if (COMMERCE_TEXT.test(text(inner))) continue;
    const found: string[] = [];
    const consider = (raw: string | undefined) => {
      if (!raw) return;
      const v = raw.replace(/\b(logo|logotype|icon|wordmark)\b/gi, "").replace(/\s+/g, " ").trim();
      if (!v || v.length > 30 || v.split(" ").length > 4 || SENTENCE.test(v)) return;
      if (/^(image|img|photo|graphic|illustration|\d+)$/i.test(v)) return;
      if (own && v.toLowerCase().includes(own)) return;
      if (!found.includes(v)) found.push(v);
    };
    for (const tag of inner.matchAll(/<(img|svg)\b([^>]*)>/gi)) {
      const a = tag[2];
      consider(/\balt="([^"]*)"/i.exec(a)?.[1]);
      consider(/\baria-label="([^"]*)"/i.exec(a)?.[1]);
      consider(/\btitle="([^"]*)"/i.exec(a)?.[1]);
      if (tag[1].toLowerCase() === "svg") {
        const rest = inner.slice(tag.index! + tag[0].length, tag.index! + tag[0].length + 2000);
        const t = /^\s*(?:<[^>]+>\s*)*?<title\b[^>]*>([^<]{1,40})<\/title>/i.exec(rest) ?? /<title\b[^>]*>([^<]{1,40})<\/title>/i.exec(rest.split(/<\/svg>/i)[0]);
        consider(t?.[1]);
      }
    }
    if (found.length >= 3) for (const v of found) names.add(v);
  }
  return [...names].slice(0, 16);
}

const VOICE_AUDIENCES = new Set(["developers", "enterprise", "smb", "consumers", "mixed"]);
/** When the regex could not read the audience, the model-read voice (any language) supplies it; escape values do not (#16). */
export function audienceFromVoice(a: Insights["audience"], voice?: { audience?: string }): Insights["audience"] {
  if (a.label !== "unknown" || !voice?.audience || !VOICE_AUDIENCES.has(voice.audience)) return a;
  return { ...a, label: voice.audience as Insights["audience"]["label"], source: "voice" };
}

export function audience(navWords: string[], html: string): Insights["audience"] {
  const corpus = `${navWords.join(" ")} ${text(strip(html).slice(0, 80_000)).slice(0, 4000)}`.toLowerCase();
  const hits = (re: RegExp) => [...new Set((corpus.match(re) ?? []).map((w) => w.toLowerCase()))];
  const dev = hits(/\b(developers?|docs|documentation|api|sdk|github|cli|open source)\b/g);
  const ent = hits(/\b(enterprise|contact sales|talk to sales|solutions|compliance|soc ?2|security|customers)\b/g);
  const con = hits(/\b(download|app store|google play|shop|cart|book now|sign up free|free trial)\b/g);
  const scores = { developers: dev.length, enterprise: ent.length, consumers: con.length };
  const top = (Object.entries(scores) as [keyof typeof scores, number][]).sort((a, b) => b[1] - a[1]);
  if (!top[0][1]) return { label: "unknown", evidence: [] };
  const label = top[0][1] >= top[1][1] * 1.5 ? top[0][0] : "mixed";
  return { label, evidence: [...dev.slice(0, 4), ...ent.slice(0, 4), ...con.slice(0, 4)] };
}

export function typeScale(raw?: DembrandtResult): Insights["typeScale"] | undefined {
  const styles = raw?.typography?.styles ?? [];
  let max = 0; let weight: string | undefined;
  const families = new Set<string>();
  for (const s of styles) {
    if (s.family) families.add(s.family.toLowerCase().replace(/[^a-z0-9]/g, ""));
    if (!/display|heading/.test(s.context ?? "")) continue;
    const px = parseFloat(String((s as { size?: string }).size ?? "0"));
    if (px > max) { max = px; weight = s.weight !== undefined ? String(s.weight) : undefined; }
  }
  return max ? { maxHeadingPx: Math.round(max), headingWeight: weight, families: families.size } : undefined;
}

export function systemisation(raw?: DembrandtResult): Insights["systemisation"] | undefined {
  if (!raw) return undefined;
  const bps = (raw as { breakpoints?: unknown[] }).breakpoints;
  return { colors: raw.colors?.palette?.length ?? 0, radii: raw.borderRadius?.values?.length ?? 0, shadows: raw.shadows?.length ?? 0, breakpoints: Array.isArray(bps) ? bps.length : undefined };
}

export function contrast(brand: BrandSystem): Insights["contrast"] {
  const text = contrastRatio(brand.colors.text, brand.colors.surface);
  const cta = brand.colors.cta ? contrastRatio(brand.colors.cta, brand.colors.surface) : undefined;
  return { text, textAA: text >= 4.5, cta, ctaAA: cta === undefined ? undefined : cta >= 3 };
}

/**
 * Where the hero's content sits. Pixels that differ from the surface colour are "ink"; their share in the
 * left and right thirds says left-aligned, centred or split, and the total says how dense the viewport is.
 */
export function layoutFromHero(png: Buffer, surfaceHex: string): Insights["layout"] | undefined {
  let img: PNG;
  try { img = PNG.sync.read(png); } catch { return undefined; }
  const s = normaliseHex(surfaceHex) ?? "#FFFFFF";
  const sr = parseInt(s.slice(1, 3), 16), sg = parseInt(s.slice(3, 5), 16), sb = parseInt(s.slice(5, 7), 16);
  const step = 4;
  let total = 0, ink = 0, left = 0, right = 0;
  const third = img.width / 3;
  for (let y = Math.floor(img.height * 0.08); y < img.height; y += step) { // skip the nav band
    for (let x = 0; x < img.width; x += step) {
      const i = (img.width * y + x) << 2;
      total++;
      const d = Math.abs(img.data[i] - sr) + Math.abs(img.data[i + 1] - sg) + Math.abs(img.data[i + 2] - sb);
      if (d > 60) { ink++; if (x < third) left++; else if (x >= 2 * third) right++; }
    }
  }
  if (!total || !ink) return { composition: "centred", leftShare: 0, rightShare: 0, inkCoverage: 0 };
  const leftShare = +(left / ink).toFixed(2), rightShare = +(right / ink).toFixed(2), inkCoverage = +(ink / total).toFixed(2);
  const composition = inkCoverage > 0.8 ? "full-bleed" : leftShare > 0.5 ? "left" : rightShare > 0.5 ? "right" : leftShare > 0.3 && rightShare > 0.3 ? "split" : "centred";
  return { composition, leftShare, rightShare, inkCoverage };
}

export function buildInsights(input: { html: string; brand: BrandSystem; raw?: DembrandtResult; captures?: Capture[]; month: string; styleIndex?: { bytes?: number }[]; ownBrand?: string; fullJpeg?: Buffer; heroPng?: Buffer }): Insights {
  const sp = sprawl(input.html);
  return {
    sprawl: sp,
    tech: techStack(input.html, (input.raw as { frameworks?: unknown } | undefined)?.frameworks ?? []),
    velocity: input.captures ? velocity(input.captures, input.month) : undefined,
    socialProof: socialProof(input.html, input.ownBrand),
    audience: audience(sp.navWords, input.html),
    typeScale: typeScale(input.raw),
    darkMode: lightness(input.brand.colors.surface) < 0.35,
    systemisation: systemisation(input.raw),
    pageWeight: input.styleIndex ? { stylesheets: input.styleIndex.length, cssBytes: input.styleIndex.reduce((a, e) => a + (e.bytes ?? 0), 0) } : undefined,
    pageHeightPx: input.fullJpeg ? jpegHeight(input.fullJpeg) : undefined,
    motion: motion(input.raw),
    contrast: contrast(input.brand),
    layout: input.heroPng ? layoutFromHero(input.heroPng, input.brand.colors.surface) : undefined,
    logo: input.brand.logo?.file,
    lang: htmlLang(input.html),
  };
}
