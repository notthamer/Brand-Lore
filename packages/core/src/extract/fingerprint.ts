import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PNG } from "pngjs";
import { deltaE, fontKey, normaliseHex, type BrandSystem } from "./schema.js";

export interface Fingerprint {
  tokenHash: string;
  heroHash: string;
  tokens: string[];
  cssBytes: number;
}

export const FINGERPRINT_THRESHOLDS = {
  /** Jaccard similarity of the colour + font token sets at or above which the CSS is "the same design". */
  minTokenSimilarity: 0.85,
  /** Hamming distance of the hero dHash at or below which the hero "looks the same" (64 bits). */
  maxHeroHamming: 10,
};

const COLOR_RE = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(?:rgba?|hsla?|oklch|oklab)\([^)]*\)/gi;
const FONT_RE = /font-family\s*:\s*([^;}!]+)/gi;
/**
 * Raw colour triplets in custom properties, used as `rgb(var(--x))` or `hsl(var(--x))`: Shopify Dawn
 * `--color-base-text: 18, 18, 18`, Geist `--ds-gray-1000-value:0,0%,9%`, shadcn `--primary: 222.2 47.4% 11.2%`.
 * Without these a theme whose colours are all triplets yields a constant token set and every month reuses.
 */
const TRIPLET_RE = /--[\w-]+\s*:\s*(\d{1,3}(?:\.\d+)?)\s*(%?)\s*[, ]\s*(\d{1,3}(?:\.\d+)?)\s*(%?)\s*[, ]\s*(\d{1,3}(?:\.\d+)?)\s*(%?)\s*(?=[;}!])/g;

const GENERIC_FAMILY_RE = /^(inherit|initial|unset|var\(|serif|sans-serif|monospace|system-ui)/;
const STYLE_BLOCK_RE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;

/**
 * Bump when cssTokens, tripletHex, normaliseHex's output or heroHash change in a way the rule sources below do
 * not show; edits to the regexes themselves change the version on their own.
 */
const FINGERPRINT_REVISION = 2;

/** A short hash of the tokeniser's rules: a cached fingerprint made under other rules is recomputed (#5, #11). */
export function fingerprintVersion(rules: (RegExp | string | number)[]): string {
  return createHash("sha1").update(rules.map(String).join("\n")).digest("hex").slice(0, 12);
}

export const FINGERPRINT_VERSION = fingerprintVersion([FINGERPRINT_REVISION, COLOR_RE, TRIPLET_RE, FONT_RE, GENERIC_FAMILY_RE, STYLE_BLOCK_RE]);

/** One month in fingerprints.json: the fingerprint, the capture it was made from, and the rules it was made under. */
export type CachedFingerprint = Fingerprint & { timestamp: string; version?: string };

/** A cached fingerprint still holds when it was made from this capture under the current tokeniser rules. */
export function cachedFingerprintFresh(hit: CachedFingerprint | undefined, timestamp: string, version: string = FINGERPRINT_VERSION): hit is CachedFingerprint {
  return Boolean(hit) && hit!.timestamp === timestamp && hit!.version === version;
}

function tripletHex(m: RegExpMatchArray): string | null {
  const [, a, ap, b, bp, c, cp] = m;
  if (!ap && !bp && !cp) return Number(a) <= 255 && Number(b) <= 255 && Number(c) <= 255 ? normaliseHex(`rgb(${a}, ${b}, ${c})`) : null;
  if (!ap && bp && cp) return normaliseHex(`hsl(${a}, ${b}%, ${c}%)`);
  return null;
}

/**
 * The design tokens a stylesheet set actually uses: colours (normalised to hex) and font families.
 * Bundle file names and hashes change on every deploy; this set only changes when the design does.
 */
export function cssTokens(cssTexts: string[]): Set<string> {
  const out = new Set<string>();
  for (const css of cssTexts) {
    for (const m of css.matchAll(COLOR_RE)) {
      const hex = normaliseHex(m[0]);
      out.add(hex ? `c:${hex}` : `c:${m[0].toLowerCase()}`);
    }
    for (const m of css.matchAll(TRIPLET_RE)) {
      const hex = tripletHex(m);
      if (hex) out.add(`c:${hex}`);
    }
    for (const m of css.matchAll(FONT_RE)) {
      for (const fam of m[1].split(",")) {
        const name = fam.replace(/["']/g, "").trim().toLowerCase();
        if (name && !GENERIC_FAMILY_RE.test(name)) out.add(`f:${name}`);
      }
    }
  }
  return out;
}

export function tokenHash(tokens: Set<string> | string[]): string {
  return createHash("sha1").update([...tokens].sort().join("\n")).digest("hex");
}

export function tokenSimilarity(a: Set<string> | string[], b: Set<string> | string[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size === 0 && sb.size === 0) return 1;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter++;
  return inter / (sa.size + sb.size - inter);
}

/** 64-bit difference hash of a PNG: grayscale, box-sampled to 9x8, each bit = left pixel brighter than right. */
export function heroHash(png: Buffer): string {
  const img = PNG.sync.read(png);
  const cols = 9;
  const rows = 8;
  const gray: number[] = [];
  const cellW = img.width / cols;
  const cellH = img.height / rows;
  const step = Math.max(1, Math.floor(Math.min(cellW, cellH) / 8));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      let n = 0;
      const x0 = Math.floor(c * cellW), x1 = Math.floor((c + 1) * cellW);
      const y0 = Math.floor(r * cellH), y1 = Math.floor((r + 1) * cellH);
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const i = (img.width * y + x) << 2;
          sum += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
          n++;
        }
      }
      gray.push(n ? sum / n : 0);
    }
  }
  let bits = 0n;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols - 1; c++) {
      bits = (bits << 1n) | (gray[r * cols + c] > gray[r * cols + c + 1] ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, "0");
}

export function hamming(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

/** A root role colour still counts as present when a token sits within this ΔE_OK of it (rounding between rgb() and hex). */
export const ANCHOR_DELTA_E = 0.02;

/** What the chain root's own extraction says must still be on the page for a month to reuse it. */
export interface BrandAnchors { colours: string[]; fonts: string[] }

const tokenColour = (t: string) => (t.startsWith("c:#") ? t.slice(2) : undefined);
const tokenFont = (t: string) => (t.startsWith("f:") ? t.slice(2).replace(/["']/g, "").trim() : undefined);
const colourPresent = (hex: string, tokens: Iterable<string>) => { for (const t of tokens) { const c = tokenColour(t); if (c && deltaE(c, hex) <= ANCHOR_DELTA_E) return true; } return false; };
const fontPresent = (family: string, tokens: Iterable<string>) => { const key = fontKey(family); if (!key) return true; for (const t of tokens) { const f = tokenFont(t); if (f && fontKey(f) === key) return true; } return false; };

/**
 * Anchors from the root brand: its role colours and heading/body families, but only those the root's own token
 * set declares. A colour that came from the screenshot (an accent in a gradient) or an inline style cannot be
 * tracked through the CSS, so its absence next month says nothing; the fingerprint alone decides for it.
 */
export function brandAnchors(brand: BrandSystem, rootTokens: Iterable<string>): BrandAnchors {
  const toks = [...rootTokens];
  const colours: string[] = [];
  for (const hex of [brand.colors.primary, brand.colors.cta, brand.colors.accent, brand.colors.surface, brand.colors.text]) {
    if (hex && !colours.includes(hex) && colourPresent(hex, toks)) colours.push(hex);
  }
  const fonts: string[] = [];
  for (const fam of [brand.type.heading.family, brand.type.body.family]) {
    if (fam && fam !== "unknown" && fontKey(fam) && !fonts.some((f) => fontKey(f) === fontKey(fam)) && fontPresent(fam, toks)) fonts.push(fam);
  }
  return { colours, fonts };
}

/** The anchors a month's token set no longer carries: role colours (within ΔE) and families (by key) of the root. */
export function missingAnchors(anchors: BrandAnchors, tokens: Iterable<string>): string[] {
  const toks = [...tokens];
  return [...anchors.colours.filter((hex) => !colourPresent(hex, toks)), ...anchors.fonts.filter((fam) => !fontPresent(fam, toks))];
}

/** Same design as the root: similar token set, same-looking hero, and (when given) every root anchor still present. */
export function isUnchanged(prev: Fingerprint, next: Fingerprint, t = FINGERPRINT_THRESHOLDS, anchors?: BrandAnchors): boolean {
  if (tokenSimilarity(prev.tokens, next.tokens) < t.minTokenSimilarity || hamming(prev.heroHash, next.heroHash) > t.maxHeroHamming) return false;
  return !anchors || missingAnchors(anchors, next.tokens).length === 0;
}

/** Fingerprint one Stage 1 snapshot directory: every stored stylesheet, every inline <style>, and the hero. */
export async function fingerprintSnapshot(dir: string): Promise<Fingerprint> {
  const cssTexts: string[] = [];
  let cssBytes = 0;
  try {
    for (const f of await readdir(join(dir, "styles"))) {
      if (!f.endsWith(".css")) continue;
      const body = await readFile(join(dir, "styles", f), "utf8");
      cssBytes += Buffer.byteLength(body);
      cssTexts.push(body);
    }
  } catch {
    /* no styles dir */
  }
  try {
    const html = await readFile(join(dir, "page.html"), "utf8");
    for (const m of html.matchAll(STYLE_BLOCK_RE)) cssTexts.push(m[1]);
  } catch {
    /* no page */
  }
  const tokens = cssTokens(cssTexts);
  const hero = heroHash(await readFile(join(dir, "hero.png")));
  return { tokenHash: tokenHash(tokens), heroHash: hero, tokens: [...tokens].sort(), cssBytes };
}
