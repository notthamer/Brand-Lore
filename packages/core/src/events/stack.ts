/**
 * The stack lane: what a cached homepage is built with, per month, and the runs each item forms across the series.
 * Items: frameworks by the two-signal fingerprints (techStack, never Dembrandt's name list); asset hosts by registrable
 * domain; GTM ids (a partial lane: page.html keeps no script src, so they are never citable and an absence ends
 * nothing); font faces from the page's own stylesheets and inline style blocks. `self` is a property of a domain:
 * own-domain assets are excluded, other hosts are false, and items with no domain (frameworks, data: URI faces) are
 * null. Pure.
 */
import { attr, elements, HTML_NS, parseDocument, textContent, type DomDocument } from "../extract/dom.js";
import { techStack } from "../detect/insights.js";
import { inlineStyleBlocks, isArchiveStylesheet } from "../extract/pagecss.js";
import { parseFontFaces } from "../extract/typography.js";
import { fileChainKey } from "../history/months.js";
import { decodeEntities } from "../util/entities.js";
import { getDomain } from "tldts";
import { registrableDomain } from "../util/slug.js";
import { resolveHref } from "./links.js";
import type { LaneRunT, StackItemT, StackKindT } from "./schema.js";

/** Elements whose src or srcset names an asset host. */
export const ASSET_TAGS = new Set(["img", "iframe", "source", "video", "audio"]);
/** `<link rel>` tokens whose href names an asset host. */
export const ASSET_RELS = new Set(["stylesheet", "preload", "modulepreload", "preconnect", "dns-prefetch", "icon"]);
const GTM_ID = /\bGTM-[A-Z0-9]{4,}\b/g;
const BARE_HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
/** An `@font-face` rule, as parseFontFaces reads it. */
const FONT_FACE_RULE = /@font-face\s*{([^}]*)}/gi;
/** Google Fonts file names are content hashes under /s/<family>/<version>/: they never name the face. */
const GOOGLE_FONTS_HOST = /(?:^|\.)fonts\.(?:gstatic|googleapis)\.com$/i;

/** A build hash: 16 or more base64url characters mixing upper and lower case, with a digit. */
const isHashToken = (t: string) => t.length >= 16 && /^[A-Za-z0-9]+$/.test(t) && /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d/.test(t);

/**
 * The part of a font file's name a face is keyed by, before fileChainKey reads it: the base name cut at its first
 * dot, so build hashes after the name go (`Name.<hash>.woff2`, `Name.p.<hash>.woff2`). Empty when the name carries no
 * family: a Google Fonts file, or a name with a hash token (split on - and _). Takes a URL, a path or brand-history's
 * extension-less file stem, so stack faces and the chip's faces are keyed the same way.
 */
export function faceFileForKey(file: string | null | undefined): string {
  if (!file) return "";
  try { if (GOOGLE_FONTS_HOST.test(new URL(file).hostname)) return ""; } catch { /* a path or a bare stem */ }
  const stem = (file.split("?")[0].split("#")[0].split("/").pop() ?? "").split(".")[0];
  return stem.split(/[-_]/).some(isHashToken) ? "" : stem;
}

export interface StackSheet {
  /** Path from the brand folder, for the fact's source. */
  file: string;
  /** The archived URL the sheet was fetched from (absent for inline blocks). */
  url?: string;
  text: string;
}

export interface StackInput {
  html: string;
  doc?: DomDocument;
  /** The month's stored stylesheets (archive sheets are dropped here). */
  sheets: readonly StackSheet[];
  /** The brand's registrable domain. */
  brand: string;
  /** The page's original URL. */
  base: string;
  /** Path of page.html from the brand folder. */
  pageFile: string;
}

const srcsetUrls = (v: string) => v.split(/,\s*/).map((c) => c.trim().split(/\s+/)[0]).filter(Boolean);

/** Every stack item on one page, one per key (the first occurrence names it). */
export function stackItems(input: StackInput): StackItemT[] {
  const doc = input.doc ?? parseDocument(input.html, { locations: false });
  const out = new Map<string, StackItemT>();
  const add = (item: Omit<StackItemT, "key">) => { const key = `${item.kind}:${item.id}`; if (!out.has(key)) out.set(key, { key, ...item }); };
  const page = { type: "", file: input.pageFile };

  for (const name of techStack(input.html).frameworks) add({ kind: "framework", id: name, claim: name, target: null, self: null, source: { ...page, type: "framework_markers" } });

  const host = (raw: string, bareHostOk: boolean) => {
    const v = raw.trim();
    if (!v || /^data:/i.test(v)) return;
    const r = resolveHref(bareHostOk && BARE_HOST.test(v) ? `//${v}` : v, input.base);
    if (!r || r.archiveHost || (r.url.protocol !== "http:" && r.url.protocol !== "https:")) return;
    // The brand's own domain keeps private suffixes (a brand on a shared host still drops its own assets); a host item
    // is keyed by its ICANN domain, so one provider's subdomains under a private suffix are one item.
    const own = registrableDomain(r.url.hostname);
    if (!own || own === input.brand) return;
    const reg = getDomain(r.url.hostname) ?? own;
    add({ kind: "host", id: reg, claim: reg, target: r.url.href, self: false, source: { ...page, type: "asset" } });
  };
  for (const el of elements(doc)) {
    if (el.namespaceURI !== HTML_NS) continue;
    if (ASSET_TAGS.has(el.tagName)) {
      const src = attr(el, "src");
      if (src) host(src, false);
      const srcset = attr(el, "srcset");
      if (srcset) for (const u of srcsetUrls(srcset)) host(u, false);
    } else if (el.tagName === "link") {
      const rels = (attr(el, "rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      if (!rels.some((r) => ASSET_RELS.has(r))) continue;
      const href = attr(el, "href");
      if (href) host(href, rels.includes("preconnect") || rels.includes("dns-prefetch"));
    } else if (el.tagName === "script" && /json/i.test(attr(el, "type") ?? "")) {
      for (const id of textContent(el).match(GTM_ID) ?? []) add({ kind: "gtm", id, claim: id, target: null, self: false, source: { ...page, type: "gtm_json" } });
    } else if (el.tagName === "noscript") {
      // Under parse5's default (scripting on) a noscript body is one raw text node: its iframes are read from that text.
      for (const m of textContent(el).matchAll(/<iframe\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) {
        const src = decodeEntities(m[1]);
        const id = /googletagmanager\.com\/ns\.html\?(?:[^#]*&)?id=(GTM-[A-Z0-9]{4,})/i.exec(src)?.[1];
        if (id) add({ kind: "gtm", id: id.toUpperCase(), claim: id.toUpperCase(), target: resolveHref(src, input.base)?.url.href ?? null, self: false, source: { ...page, type: "gtm_noscript" } });
      }
    }
  }

  const sheets: { file: string; base: string; text: string }[] = [];
  for (const s of input.sheets) {
    if (isArchiveStylesheet(s.url)) continue;
    const base = s.url ? resolveHref(s.url, input.base)?.url.href ?? input.base : input.base;
    sheets.push({ file: s.file, base, text: s.text });
  }
  for (const text of inlineStyleBlocks(input.html)) sheets.push({ file: input.pageFile, base: input.base, text });
  for (const s of sheets) {
    for (const rule of s.text.matchAll(FONT_FACE_RULE)) {
      // A rule that loads no file (src: local() only: a metric-adjusted fallback or a system alias) is no stack asset.
      // data: URIs are url() and stay.
      if (!/url\(/i.test(rule[1])) continue;
      for (const face of parseFontFaces([`@font-face{${rule[1]}}`])) {
        const src = face.src[0];
        let target: string | null = null, self: boolean | null = null;
        if (src) {
          const r = resolveHref(src, s.base);
          if (r?.archiveHost) continue;
          if (r) { target = r.url.href; self = registrableDomain(r.url.hostname) === input.brand; }
        }
        const key = fileChainKey({ file: faceFileForKey(target ?? src) }) || face.key;
        if (!key) continue;
        add({ kind: "face", id: key, claim: face.family, target, self, source: { type: "font_face", file: s.file } });
      }
    }
  }
  return [...out.values()];
}

/** A run is held at this many sightings. */
export const HELD_AT = 2;

export interface LaneMonth {
  month: string;
  ts: string;
  /** A suspect capture: neither a sighting nor an absence (it bridges). */
  suspect: boolean;
  /** The month's CSS is flagged drift or damaged: a missing face or host bridges instead of ending the run. */
  cssFlagged: boolean;
  present: boolean;
}

/**
 * Runs of consecutive sightings over the readable months, in order. Months outside the list (gaps, unsampled) and
 * suspect months bridge; in CSS-flagged months a missing face or host bridges; a GTM id's absence never ends its run.
 * Held at HELD_AT sightings; a run with fewer that is still open at the series end is censored. Runs after the item's
 * first held run are `returned` (pre-registered: the first held run can be a candidate, later held runs are returned);
 * unheld runs before it are not, so an item first seen once or twice in passing still has its first held run.
 */
export function laneRuns(kind: StackKindT, months: readonly LaneMonth[]): Omit<LaneRunT, "factId">[] {
  const runs: { first: string; firstTs: string; last: string; lastTs: string; sightings: number; ended: boolean }[] = [];
  let cur: (typeof runs)[number] | null = null;
  for (const m of months) {
    if (m.suspect) continue;
    if (m.present) {
      if (cur) { cur.sightings++; cur.last = m.month; cur.lastTs = m.ts; }
      else { cur = { first: m.month, firstTs: m.ts, last: m.month, lastTs: m.ts, sightings: 1, ended: false }; runs.push(cur); }
      continue;
    }
    if (!cur || kind === "gtm") continue;
    if ((kind === "face" || kind === "host") && m.cssFlagged) continue;
    cur.ended = true;
    cur = null;
  }
  const firstHeld = runs.findIndex((r) => r.sightings >= HELD_AT);
  return runs.map((r, index) => ({
    first: r.first, firstTs: r.firstTs, last: r.last, lastTs: r.lastTs, sightings: r.sightings,
    held: r.sightings >= HELD_AT,
    censored: r.sightings < HELD_AT && !r.ended,
    returned: firstHeld !== -1 && index > firstHeld,
    index,
  }));
}
