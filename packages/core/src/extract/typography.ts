/**
 * Typography analysis: every face a page uses, what kind of face it is, where it comes from, how it is
 * scaled and set. Pure: the page reading's type styles in, stored CSS in, a Typography record out. Type is the
 * strongest rebrand signal we have, so it gets its own module instead of two FontSpecs.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fontKey } from "./schema.js";

export type FaceClass = "sans-grotesk" | "sans-geometric" | "sans-humanist" | "serif" | "slab" | "mono" | "display" | "handwritten" | "system" | "icon" | "unknown";
export type FaceSource = "self-hosted" | "google" | "adobe" | "system" | "unknown";
export type FaceRole = "heading" | "body" | "label" | "mono";

/** `heuristic` marks a row that is a generic keyword (script, pixel, slab) rather than a named face: it classifies but is not knowledge. */
export interface FontTableRow { match: string; classification: FaceClass; foundry?: string; heuristic?: boolean }

export interface Face {
  family: string;
  key: string;
  classification: FaceClass;
  source: FaceSource;
  foundry?: string;
  roles: FaceRole[];
  /** Set when the reader found the headline: the face it is set in leads "heading", the one most body text is set in leads "body". */
  leads?: ("heading" | "body")[];
  weights: number[];
  /** Short hash of the first font file's path (archive prefix and query stripped): exact identity across renames. */
  fileHash?: string;
  file?: string;
  variable?: boolean;
  /** Share of all measured text styles that use this face, 0..1. */
  share: number;
}

export interface Typography {
  faces: Face[];
  /** heroPx: the headline's size when `headline` is set, else the largest heading anywhere on the page. */
  scale: { heroPx: number; headline?: true; bodyPx: number; ratio: number; distinctSizes: number; modularRatio?: number };
  rhythm: { bodyLineHeight?: number; headingTracking: "tight" | "normal" | "wide" | "unknown"; headingTrackingEm?: number; uppercaseLabels: number; weightContrast: number };
  tags: string[];
  /** Families the table did not know, so the table can grow. */
  unknown: string[];
}

/** Copy set larger than this is a lead paragraph, not the body, while the page also has real copy below it. */
export const LEAD_PX = 24;
/** The style that sets most of the words; by elements for readings that did not count words. */
export function mostRead<T extends { count?: number; chars?: number; size?: string }>(styles: T[]): T | undefined {
  const n = (s: T) => s.chars ?? s.count ?? 0, ranked = [...styles].sort((a, b) => n(b) - n(a)), first = ranked[0];
  if (first?.chars === undefined || (parseFloat(first.size ?? "") || 0) <= LEAD_PX) return first;
  return ranked.find((s) => (parseFloat(s.size ?? "") || 0) <= LEAD_PX && n(s) >= 0.1 * n(first)) ?? first;
}

export interface TypeStyle {
  context?: string;
  count?: number;
  /** Characters set in this style, when the reader counted them. */
  chars?: number;
  /** The main headline of the first screen is set in this style, when the reader found it. */
  headline?: boolean;
  family?: string;
  fallbacks?: string;
  weight?: number | string;
  size?: string;
  lineHeight?: string | null;
  spacing?: string | null;
  transform?: string | null;
}

export interface FontFace { family: string; key: string; src: string[]; weights: string; format?: string }

const HEADING = new Set(["display", "heading-1", "heading-2", "heading-3", "heading"]);
const BODY = new Set(["body", "text", "paragraph"]);
const LABEL = new Set(["label", "button", "nav", "caption", "link", "small", "eyebrow", "badge"]);
const ARCHIVE_PREFIX = /^(?:(?:https?:)?\/\/web\.archive\.org)?\/web\/\d{1,14}[a-z_]*\//i;

let defaultTable: FontTableRow[] | undefined;
/** The curated table in packages/core/data/fonts.json. */
export function loadFontTable(): FontTableRow[] {
  if (!defaultTable) {
    const file = new URL("../../data/fonts.json", import.meta.url);
    defaultTable = (JSON.parse(readFileSync(file, "utf8")) as { faces: FontTableRow[] }).faces;
  }
  return defaultTable;
}

const cleanFamily = (f: string) => f.split(",")[0].replace(/["']/g, "").trim();
// NFKD folds width (ＭＳ → MS) and separates Latin diacritics for stripping; NFC recomposes kana voicing marks and Hangul so the table's native-script rows match.
const norm = (f: string) => cleanFamily(f).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replace(/^_+/, "").replace(/_[0-9a-fA-F]{4,}$/, "").replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/\s+/g, " ").trim();

/** What kind of face a family is: the table first, then the name, then the fallback stack behind it. */
export function classifyFace(family: string, fallbacks = "", table: FontTableRow[] = loadFontTable()): { classification: FaceClass; foundry?: string; known: boolean } {
  const n = norm(family);
  for (const row of table) if (new RegExp(row.match, "i").test(n)) return { classification: row.classification, foundry: row.foundry, known: !row.heuristic };
  const byName = nameHeuristic(n);
  if (byName) return { classification: byName, known: false };
  // A custom face falling back to a system sans stack is almost always a sans itself (Linear's "Linear" is Inter).
  for (const fb of fallbacks.split(",").map((x) => norm(x)).filter(Boolean)) {
    const row = table.find((r) => new RegExp(r.match, "i").test(fb));
    if (row && row.classification !== "icon") return { classification: row.classification === "system" ? "sans-grotesk" : row.classification, known: false };
    const h = nameHeuristic(fb);
    if (h) return { classification: h === "system" ? "sans-grotesk" : h, known: false };
  }
  return { classification: "unknown", known: false };
}

function nameHeuristic(n: string): FaceClass | undefined {
  if (/\b(mono|code)\b|monospace/.test(n)) return "mono";
  if (/\bslab\b/.test(n)) return "slab";
  if (/\bserif\b/.test(n) && !/sans/.test(n)) return "serif";
  if (/grotesk|grotesque|\bgrot\b/.test(n)) return "sans-grotesk";
  if (/geometric|rounded|round\b/.test(n)) return "sans-geometric";
  if (/script|hand|brush|cursive/.test(n)) return "handwritten";
  if (/display|headline|poster|condensed|compressed|wide|extended/.test(n)) return "display";
  if (/^sans-serif$|system/.test(n)) return "system";
  if (/\bsans\b/.test(n)) return "sans-grotesk";
  return undefined;
}

/** `@font-face` rules in stored CSS or inline styles: family, src URLs (archive prefix stripped), weight range. */
export function parseFontFaces(cssTexts: string[]): FontFace[] {
  const out: FontFace[] = [];
  const re = /@font-face\s*{([^}]*)}/gi;
  for (const css of cssTexts) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(css))) {
      const body = m[1];
      const fam = /font-family\s*:\s*([^;]+)/i.exec(body)?.[1];
      if (!fam) continue;
      const family = cleanFamily(fam);
      const src = [...body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((u) => u[1].replace(ARCHIVE_PREFIX, "").split("?")[0].split("#")[0]).filter((u) => !u.startsWith("data:"));
      const weights = /font-weight\s*:\s*([^;]+)/i.exec(body)?.[1]?.trim() ?? "normal";
      const format = /format\(\s*["']?([a-z0-9 -]+)["']?\s*\)/i.exec(body)?.[1];
      out.push({ family, key: fontKey(family), src, weights, format });
    }
  }
  return out;
}

export function faceSource(faces: FontFace[], classification: FaceClass): FaceSource {
  if (classification === "system") return "system";
  if (!faces.length) return classification === "unknown" ? "unknown" : "system";
  const hosts = faces.flatMap((f) => f.src).map((u) => /^(?:https?:)?\/\/([^/]+)/i.exec(u)?.[1]?.toLowerCase() ?? "");
  if (hosts.some((h) => /gstatic|googleapis/.test(h))) return "google";
  if (hosts.some((h) => /typekit|adobe/.test(h))) return "adobe";
  return "self-hosted";
}

const px = (s?: string | null) => { const n = parseFloat(String(s ?? "")); return Number.isFinite(n) ? n : 0; };
const weightNum = (w?: number | string) => { if (typeof w === "number") return w; const s = String(w ?? "").toLowerCase(); if (s === "bold") return 700; if (s === "normal") return 400; const n = parseInt(s, 10); return Number.isFinite(n) ? n : 400; };

export function analyseTypography(styles: TypeStyle[], cssTexts: string[] = [], table: FontTableRow[] = loadFontTable()): Typography {
  const fontFaces = parseFontFaces(cssTexts);
  const total = styles.reduce((a, s) => a + (s.count ?? 1), 0) || 1;
  // Bucket by key plus a serif/slab marker, so one superfamily's sans and serif (Museo / Museo Sans) are two faces (#4).
  const byKey = new Map<string, { key: string; family: string; fallbacks: string; c: ReturnType<typeof classifyFace>; roles: Set<FaceRole>; weights: Set<number>; count: number }>();
  for (const s of styles) {
    if (!s.family) continue;
    const key = fontKey(s.family);
    const c = classifyFace(s.family, s.fallbacks ?? "", table);
    const bucket = SERIF_LIKE.has(c.classification) ? `${key}|serif` : key;
    const e = byKey.get(bucket) ?? { key, family: cleanFamily(s.family), fallbacks: s.fallbacks ?? "", c, roles: new Set<FaceRole>(), weights: new Set<number>(), count: 0 };
    const ctx = s.context ?? "";
    if (HEADING.has(ctx)) e.roles.add("heading"); else if (BODY.has(ctx)) e.roles.add("body"); else if (LABEL.has(ctx)) e.roles.add("label");
    e.weights.add(weightNum(s.weight));
    e.count += s.count ?? 1;
    byKey.set(bucket, e);
  }
  const unknown: string[] = [];
  const faces: Face[] = [];
  for (const e of byKey.values()) {
    const { key, c } = e;
    if (!c.known && c.classification !== "system") unknown.push(e.family);
    // The @font-face rules for this face: an exact family match first, the key only when no rule names it.
    const exact = fontFaces.filter((f) => norm(f.family) === norm(e.family));
    const own = exact.length ? exact : fontFaces.filter((f) => f.key === key);
    const roles = [...e.roles];
    if (c.classification === "mono") roles.push("mono");
    const file = own.flatMap((f) => f.src)[0];
    faces.push({
      family: e.family, key, classification: c.classification, foundry: c.foundry, source: faceSource(own, c.classification),
      roles, weights: [...e.weights].sort((a, b) => a - b),
      file, fileHash: file ? createHash("sha1").update(file.replace(/\.[a-f0-9]{6,}\./i, ".")).digest("hex").slice(0, 10) : undefined,
      variable: own.some((f) => /\s/.test(f.weights.trim()) || /variations|variable/i.test(f.format ?? "")) || /variable|\bvf\b|-var\b/i.test(e.family) || undefined,
      share: +(e.count / total).toFixed(3),
    });
  }
  faces.sort((a, b) => b.share - a.share);

  const headings = styles.filter((s) => HEADING.has(s.context ?? ""));
  const bodies = styles.filter((s) => BODY.has(s.context ?? ""));
  const told = styles.find((s) => s.headline);
  const hero = told ?? [...headings].sort((a, b) => px(b.size) - px(a.size))[0] ?? [...styles].sort((a, b) => px(b.size) - px(a.size))[0];
  const body = mostRead(bodies) ?? styles.find((s) => px(s.size) >= 14 && px(s.size) <= 20);
  // The face the headline is set in, and the one most body text is set in, are the faces two months are compared by.
  if (told) for (const [role, s] of [["heading", told], ["body", body]] as const) {
    const f = s?.family ? faces.find((x) => norm(x.family) === norm(s.family!)) ?? faces.find((x) => x.key === fontKey(s.family!)) : undefined;
    if (f && f.classification !== "icon") (f.leads ??= []).push(role);
  }
  const heroPx = px(hero?.size);
  const bodyPx = px(body?.size) || 16;
  const sizes = [...new Set(styles.map((s) => px(s.size)).filter((n) => n > 0))].sort((a, b) => a - b);
  const ratios = sizes.slice(1).map((s, i) => s / sizes[i]).filter((r) => r > 1.01 && r < 2.5);
  const modularRatio = ratios.length >= 3 ? +[...ratios].sort((a, b) => a - b)[Math.floor(ratios.length / 2)].toFixed(2) : undefined;

  const lh = body?.lineHeight ? parseFloat(body.lineHeight) : undefined;
  const bodyLineHeight = lh === undefined || !Number.isFinite(lh) ? undefined : +(String(body?.lineHeight).includes("px") ? lh / bodyPx : lh).toFixed(2);
  const trackingEm = hero && hero.spacing && heroPx ? px(hero.spacing) / heroPx : undefined;
  const headingTracking = trackingEm === undefined ? "unknown" : trackingEm <= -0.02 ? "tight" : trackingEm >= 0.04 ? "wide" : "normal";
  const uppercaseLabels = styles.filter((s) => /upper/i.test(s.transform ?? "")).reduce((a, s) => a + (s.count ?? 1), 0);
  const weightContrast = weightNum(hero?.weight) - weightNum(body?.weight);

  const textFaces = faces.filter((f) => f.classification !== "icon");
  const heading = textFaces.find((f) => f.roles.includes("heading")) ?? textFaces[0];
  const tags: string[] = [];
  if (heading?.classification === "sans-grotesk") tags.push("grotesk");
  if (heading?.classification === "serif" || heading?.classification === "slab") tags.push("serif-headings");
  if (textFaces.some((f) => f.classification === "mono" && (f.roles.includes("label") || f.share >= 0.08))) tags.push("mono-labels");
  if (heroPx >= 72) tags.push("big-type-hero");
  if (headingTracking === "tight") tags.push("tight-tracking");
  if (textFaces.some((f) => f.variable)) tags.push("variable-font");
  if (textFaces.length && textFaces.every((f) => f.source === "system")) tags.push("system-stack-only");
  if (uppercaseLabels >= 3) tags.push("uppercase-labels");
  if (weightContrast >= 300) tags.push("high-weight-contrast");
  if (textFaces.length >= 3) tags.push("multi-face");

  return {
    faces,
    scale: { heroPx, ...(told ? { headline: true as const } : {}), bodyPx, ratio: bodyPx ? +(heroPx / bodyPx).toFixed(2) : 0, distinctSizes: sizes.length, modularRatio },
    rhythm: { bodyLineHeight, headingTracking, headingTrackingEm: trackingEm === undefined ? undefined : +trackingEm.toFixed(3), uppercaseLabels, weightContrast },
    tags,
    unknown: [...new Set(unknown)],
  };
}

/** The face that plays a role, text faces only (icon fonts never count). */
export function faceFor(t: Typography | undefined, role: FaceRole): Face | undefined {
  if (!t) return undefined;
  const text = t.faces.filter((f) => f.classification !== "icon");
  return text.find((f) => f.leads?.some((r) => r === role)) ?? text.find((f) => f.roles.includes(role)) ?? (role === "heading" || role === "body" ? text[0] : undefined);
}

const SERIF_LIKE: ReadonlySet<FaceClass> = new Set<FaceClass>(["serif", "slab"]);
const classKnown = (c: FaceClass) => c !== "unknown" && c !== "system";
/** True when both classes are known and exactly one is a serif or slab: a key-equal pair that is really two faces (#4). */
export const serifSplit = (a: FaceClass, b: FaceClass) => classKnown(a) && classKnown(b) && SERIF_LIKE.has(a) !== SERIF_LIKE.has(b);

/**
 * Foundry abbreviations that type foundries put in front of every family they sell (TWK Lausanne, ABC Diatype, PP Mori,
 * GT America, NB International, FK Grotesk, TT Commons): the family is the word after them.
 */
const FOUNDRY_PREFIX = new Set(["twk", "abc", "pp", "gt", "nb", "fk", "tt"]);
/** Words that make a family another face when they follow it: a mono, serif or slab cut is a different face. */
const OTHER_CUT = new Set(["mono", "serif", "slab"]);
/** Words in a family name that say nothing about the design: weights, widths of a build, formats, Dinamo's "Plus" (more languages, same design). */
const WORD_NOISE = /^(variable|var|vf|display|text|sans|regular|normal|book|medium|bold|light|std|pro|font|fonts|ui|plus|fallback|w\d+|\d+)$/;
/** Style words that many unrelated families share (Haas Grotesk, FK Grotesk): alone they name no one design. */
const GENERIC_NAME = new Set(["grotesk", "grotesque", "gothic", "antiqua", "neue", "sans", "serif", "mono", "script", "condensed"]);
/** A family name as its design words: camel case split, hashes, noise and a leading foundry abbreviation gone. */
export function familyWords(name: string): string[] {
  const w = name.split(",")[0].replace(/["']/g, "").replace(/\.[a-z0-9]+$/i, "").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
    .split(/[^a-z0-9]+/).filter((x) => x && !WORD_NOISE.test(x) && !/\d/.test(x) && !(x.length >= 6 && /^[a-f]+$/.test(x)));
  if (w.length > 1 && FOUNDRY_PREFIX.has(w[0])) w.shift();
  return w;
}
/**
 * The same family when the words match, or one adds a single word of its own before or after the other's (a brand's own
 * cut: LausanneRAMP, Replit Diatype), never a mono, serif or slab cut, and only when the shared name has five letters or more.
 */
export function sameFamilyWords(x: string[], y: string[]): boolean {
  if (!x.length || !y.length) return false;
  if (x.join(" ") === y.join(" ")) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (l.length !== s.length + 1 || s.join("").length < 5 || (s.length === 1 && GENERIC_NAME.has(s[0]))) return false;
  const k = s.join(" ");
  if (l.slice(1).join(" ") === k) return !OTHER_CUT.has(l[0]);
  if (l.slice(0, -1).join(" ") === k) return !OTHER_CUT.has(l[l.length - 1]);
  return false;
}
/**
 * The name to call a face by when its CSS name says only the foundry ("TWK 400"): the design named in its font file
 * ("TWKLausanne-400.ttf" is Lausanne). Undefined when the CSS name already names a design, or the file says nothing.
 */
export function designFromFile(family: string, file: string | undefined): string | undefined {
  const w = familyWords(family);
  if (w.length !== 1 || !FOUNDRY_PREFIX.has(w[0])) return undefined;
  const f = fileWords(file).filter((x) => x !== w[0]);
  return f.length ? f.map((x) => x[0].toUpperCase() + x.slice(1)).join(" ") : undefined;
}
/** The words a font file name carries for its family; empty for a hashed file. */
function fileWords(file: string | undefined): string[] {
  if (!file) return [];
  const base = file.split("?")[0].split("#")[0].split("/").pop() ?? "";
  return fileFamilyKey(file) ? familyWords(decodeURIComponentSafe(base)) : [];
}
const decodeURIComponentSafe = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/**
 * Two faces are the same when the font file matches; when both files name a family, those decide; otherwise the
 * family read from one side's file or name matches the other's. Same family allows a brand's own extension of the name
 * (sameFamilyWords), and never puts one face on each side of the serif line.
 */
export function sameTypeFace(a: Face | undefined, b: Face | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.fileHash && b.fileHash && a.fileHash === b.fileHash) return true;
  if (serifSplit(a.classification, b.classification)) return false;
  const fa = fileWords(a.file), fb = fileWords(b.file);
  if (fa.length && fb.length) return fileFamilyKey(a.file) === fileFamilyKey(b.file) || sameFamilyWords(fa, fb);
  if (a.key === b.key) return true;
  const ra = [fa, familyWords(a.family)].filter((w) => w.length), rb = [fb, familyWords(b.family)].filter((w) => w.length);
  return ra.some((x) => rb.some((y) => sameFamilyWords(x, y)));
}

/** Words a font file name carries that say nothing about the face: subsets, axes, weights, formats, build tags. */
const FILE_NOISE = /\b(latin|latin-?ext|cyrillic|greek|vietnamese|subset|opsz|wght|wdth|ital|italic|roman|upright|regular|normal|webfont|woff2?|ttf|otf|eot|min|var|variable|vf|display|text|v\d+|w\d+|\d+)\b/g;

/**
 * The family a font file name says it holds, with subsets, axes and build tags removed: inter-var-subset-latin
 * and inter-var-latin-opsz-sep27 are both "inter". Empty when the name is a content hash, so no decision is made.
 */
export function fileFamilyKey(file: string | undefined): string {
  if (!file) return "";
  const base = file.split("?")[0].split("#")[0].split("/").pop() ?? "";
  const stem = base.replace(/\.[a-z0-9]+$/i, "").replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2").replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
  const words = stem.replace(/[^a-z0-9]+/g, " ").replace(FILE_NOISE, " ").trim().split(/\s+/).filter(Boolean);
  // Letters-only words that are not hex runs; a stem made of hashes (Next.js media) carries no family. A leading
  // foundry abbreviation (TWKLausanne) is not the family.
  const alpha = words.filter((w) => /^[a-z]{2,}$/.test(w) && !/^[a-f]{3,}$/.test(w) && (w.length >= 3 || FOUNDRY_PREFIX.has(w)));
  if (alpha.length > 1 && FOUNDRY_PREFIX.has(alpha[0])) alpha.shift();
  if (!alpha.length) return "";
  const key = fontKey(alpha.join(" "));
  return /^[a-z0-9]+$/.test(key) && key !== "unnamed" ? key : "";
}

/** Short human label: "Söhne (grotesk, self-hosted)". */
export function faceLabel(f: Face | undefined): string {
  if (!f) return "–";
  const cls = f.classification.replace("sans-", "");
  return `${f.family} (${cls}${f.source !== "unknown" ? `, ${f.source}` : ""})`;
}
