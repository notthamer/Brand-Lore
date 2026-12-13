import { designFromFile, sameTypeFace, type Face } from "../extract/typography.js";
import { nameFromHost, realBrandName } from "../history/name.js";
/**
 * The fact pack the lore is written from: everything Brand Lore already knows about a brand, as numbered plain sentences. The
 * writer may say only what these say, and cites them sentence by sentence (lore/validate.ts checks it). Pure: built from
 * brand-history.json and brand-history/copy.json, no network, no model.
 *
 *   B   the brand: its name and where its homepage story begins (never the domain's earlier owners: owner, 2026-12-10)
 *   E<n> an era: its dates and length, its headline, how it spoke (the per-era voice read)
 *   K<n> an era's design kit, measured on its plate homepage: typefaces with foundry and weights, headline size and tracking,
 *        colours and their contrast, the palette, corners and depth, motion, icons, style
 *   C<n> the change that opened era n: Claude's verdict (what changed, its note), the measured swaps
 *   H<k> a headline run: the words on the homepage and when they stood there
 *   V<k> a company event (funding, leadership, a design lead, an acquisition, a rename), with its source
 */
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2016-10" -> "October 2016"; a bare year stays a year. */
export const monthWords = (m: string | null | undefined): string => {
  if (!m) return "";
  const x = /^(\d{4})-(\d{2})/.exec(m);
  return x ? `${MONTHS[+x[2] - 1]} ${x[1]}` : m.slice(0, 4);
};
const monthsBetween = (a: string, b: string) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + +b.slice(5, 7) - +a.slice(5, 7);

export interface Fact { id: string; kind: "brand" | "era" | "kit" | "change" | "headline" | "event"; text: string; era?: number; month?: string; cls?: string; credit?: boolean }

/** The parts of one extracted month (extract/brandlore/<m>.json brand) a kit fact reads. */
export interface KitInput {
  month: string;
  colors?: { primary?: string; cta?: string; accent?: string; surface?: string; text?: string; palette?: { hex: string; share: number }[] };
  type?: { heading?: { family?: string; weight?: string }; body?: { family?: string; weight?: string };
    typography?: { faces?: { family: string; key?: string; source?: string; classification?: string; foundry?: string; roles?: string[]; weights?: number[]; variable?: boolean; share?: number; file?: string }[];
      scale?: { heroPx?: number; headline?: boolean; bodyPx?: number } | null; rhythm?: { bodyLineHeight?: number; headingTracking?: string; headingTrackingEm?: number } | null } | null };
  shape?: { radius?: string; radiusPx?: number }; elevation?: { shadowDepth?: number };
  motion?: { durations?: { medianMs?: number; tempo?: string }; easing?: { family?: string }; hover?: { dominant?: string } } | null;
  icons?: { families?: { format?: string; style?: string; strokeWidth?: number; count?: number }[] } | null;
  style?: { primary?: string; keywords?: string[]; textures?: string[] } | null;
}

/** A typeface as a reader names it: "sohne-var" -> "Sohne", "WhitneySSm A" -> "Whitney" (the site's face(), index.html). */
export function faceName(t: string | undefined): string {
  let x = String(t || "").split(" (")[0].replace(/^_+/, "").replace(/_[0-9a-f]{5,}$/i, "").replace(/Font$/, "").replace(/[-_ ](var|variable|vf)$/i, "")
    .replace(/ ?(SSm A|SSm|ScreenSmart)$/, "").replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  if (x && x === x.toLowerCase()) x = x.replace(/\b\w/g, (c) => c.toUpperCase());
  return x.charAt(0).toUpperCase() + x.slice(1);
}

/** WCAG contrast of two hex colours (1..21). */
export function contrast(a: string, b: string): number {
  const lumOf = (h: string) => { const v = h.replace("#", ""), c = [0, 2, 4].map((i) => parseInt(v.length === 3 ? v[i / 2] + v[i / 2] : v.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const [x, y] = [lumOf(a), lumOf(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05);
}
const HEX = /^#[0-9a-f]{6}$/i;

/**
 * A largest heading the story may name. Outside this range it is hardly ever what a visitor saw first: a giant word in the footer
 * or a size only wider screens use above it, a page whose headline was not measured below it (or level with its body text).
 */
const toldSize = (px: number) => px >= 24 && px <= 128;

/** A radius this large is code for "fully round" (9999px), not a size anyone sees. */
const PILL_PX = 100;

/** The design-kit sentence for one era, from its plate month's extraction. */
export function kitText(n: number, k: KitInput): string {
  const parts: string[] = [], t = k.type?.typography, all = (t?.faces ?? []).filter((f) => f.classification !== "mono" && f.foundry !== "system");
  // beside faces the site loads, a system face is what the browser falls back to, not a choice
  const loaded = all.filter((f) => f.source && f.source !== "system" && f.source !== "unknown"), faces = loaded.length ? loaded : all;
  const named = k.type?.heading?.family?.toLowerCase();
  // the face the headline itself is set in, when the site loads it (a system face there is a browser default or a fallback); "heading" is also a role of faces that only set smaller titles
  const head = faces.find((f) => named && f.family.toLowerCase() === named && f.source !== "system" && f.source !== "unknown") ?? faces.find((f) => f.roles?.includes("heading")) ?? faces[0], body = faces.find((f) => f !== head && f.roles?.includes("body") && !(head?.file && f.file && sameTypeFace(head as Face, f as Face)));
  const faceLine = (f: NonNullable<typeof head>) => `${designFromFile(f.family, f.file) ?? faceName(f.family)}${f.foundry && f.foundry !== "unknown" ? ` by ${f.foundry}` : ""}${f.classification ? ` (${f.classification.replace(/-/g, " ")}` : " ("}${f.weights?.length ? `${f.classification ? ", " : ""}weights ${Math.min(...f.weights)} to ${Math.max(...f.weights)}` : ""}${f.variable ? ", variable" : ""})`.replace(" ()", "");
  if (head) parts.push(`display type ${faceLine(head)}`); else if (k.type?.heading?.family && k.type.heading.family !== "unknown") parts.push(`display type ${faceName(k.type.heading.family)}`);
  if (body) parts.push(`body type ${faceLine(body)}`);
  if (t?.scale?.heroPx && toldSize(t.scale.heroPx) && t.scale.heroPx > 1.2 * (t.scale.bodyPx ?? 0)) parts.push(`${t.scale.headline ? "the headline" : "the page's largest heading"} ${Math.round(t.scale.heroPx)} px${t.rhythm?.headingTrackingEm !== undefined ? ` with ${t.rhythm.headingTrackingEm} em tracking` : ""}${t.scale.bodyPx ? `, body ${Math.round(t.scale.bodyPx)} px` : ""}${t.rhythm?.bodyLineHeight ? ` at ${t.rhythm.bodyLineHeight} line height` : ""}`);
  // with no palette nothing was measured: the colours then are the extractor's defaults (black on white), not the page's
  const c = (k.colors?.palette ?? []).length ? k.colors! : {};
  if (c.primary) parts.push(`primary colour ${c.primary}${c.cta && c.cta !== c.primary ? `, button ${c.cta}` : ""}${c.text ? `, text ${c.text}` : ""}${c.surface ? ` on ${c.surface}` : ""}`);
  if (c.text && c.surface && HEX.test(c.text) && HEX.test(c.surface)) parts.push(`text contrast ${contrast(c.text, c.surface).toFixed(1)}:1`);
  const pal = (c.palette ?? []).slice(0, 5).filter((x) => HEX.test(x.hex));
  // no shares: photos and pictures are not counted, so a share of the palette is never a share of the page a reader sees
  if (pal.length) parts.push(`flat colours besides any photo or picture: ${pal.map((x) => x.hex).join(", ")}`);
  if (k.shape?.radius) parts.push(`corners ${k.shape.radius}${k.shape.radiusPx !== undefined && k.shape.radiusPx < PILL_PX ? ` (${Math.round(k.shape.radiusPx)} px)` : ""}`);
  if (k.elevation?.shadowDepth !== undefined) parts.push(`shadow depth ${k.elevation.shadowDepth} of 4`);
  const m = k.motion; if (m?.durations?.medianMs) parts.push(`motion ${m.durations.tempo ?? ""} ${m.durations.medianMs} ms${m.easing?.family ? ` ${m.easing.family}` : ""}${m.hover?.dominant ? `, hover ${m.hover.dominant}` : ""}`.replace("  ", " "));
  const ic = (k.icons?.families ?? [])[0]; if (ic?.style) parts.push(`icons ${ic.style}${ic.strokeWidth ? ` ${ic.strokeWidth} px stroke` : ""}${ic.format ? ` (${ic.format})` : ""}`);
  if (k.style?.primary) parts.push(`style ${k.style.primary}${k.style.keywords?.length ? ` (${k.style.keywords.slice(0, 4).join(", ")})` : ""}${k.style.textures?.length ? `, textures ${k.style.textures.join(", ")}` : ""}`);
  return sentence(`Era ${n}'s kit, measured on its ${monthWords(k.month)} homepage: ${parts.join("; ")}`);
}

/** A company event that credits the design: a design lead, an agency or studio, a type foundry, design press on the identity. */
export function isDesignCredit(e: { class: string; claim: string }): boolean {
  if (e.class === "design_lead" || e.class === "agency") return true;
  return /\b(agency|studio|designed by|design(ed)? (?:in-house|team)|foundry|typeface|type designer|identity|rebrand(?:ed|ing)?|brand new|it's nice that|creative director|head of design|chief design officer|design lead)\b/i.test(e.claim);
}
export interface FactPack { brand: string; host: string; facts: Fact[]; eras: { n: number; start: string; end: string | null }[]; boundaries: { n: number; month: string }[] }

// the parts of brand-history.json read here (history/schema.ts has the whole shape)
interface Voice { tone?: string[]; audience?: string; category_phrase?: string; one_line?: string }
interface HistoryEra { number: number; start: string; end: string | null; months?: number; plateMonth?: string; changeType?: string; titleDraft?: { text: string; month: string; rule?: string } | null; reading?: { abstained?: boolean; voice?: Voice | null; voiceDrift?: { audienceChanged?: boolean; categoryChanged?: boolean } | null } | null; during?: string[] }
interface Chip { component: string; before: string; after: string }
interface HistoryBoundary { number: number; firstMonth: string; eraStart?: string; changeType?: string; chips?: Chip[]; confidence?: string; reading?: { verdict?: { verdict?: string; changes?: string[]; note?: string; confidence?: string } | null } | null; alsoAtTheTime?: string[] }
interface HistoryEvent { id: string; class: string; claim: string; date: { from: string; precision: string }; subject?: { name?: string; role?: string } | null; sources?: { publisher?: string; url?: string; quote?: string }[]; weak?: boolean }
export interface HistoryInput {
  host: string;
  brand: { brandName?: string; reading?: { startMonth?: string; startReason?: string; previousOwner?: { until: string } | null } | null };
  eras: HistoryEra[]; boundaries: HistoryBoundary[]; events?: HistoryEvent[];
}
export interface CopyInput { months: { month: string; headline?: string | null; subhead?: string | null }[] }

/** Consecutive months with the same headline, as runs (the brand's own words, and how long they stood). The line under it is the first month's: a later month's would be quoted at the wrong date. */
export function headlineRuns(copy: CopyInput | null): { text: string; from: string; to: string; subhead?: string }[] {
  const runs: { text: string; from: string; to: string; key: string; subhead?: string }[] = [];
  for (const m of copy?.months ?? []) {
    const t = visible(m.headline ?? ""); if (!t) continue;
    const key = t.toLowerCase(), last = runs[runs.length - 1];
    const sub = visible(m.subhead ?? "");
    // a headline caught while its first word was being typed ("W teams design together") is the one beside it, not a new one
    const [w, ...rest] = key.split(" "), [lw, ...lrest] = (last?.key ?? "").split(" ");
    if (last && rest.length >= 2 && rest.join(" ") === lrest.join(" ") && w !== lw && (lw.startsWith(w) || w.startsWith(lw))) { last.to = m.month; if (w.length > lw.length) { last.text = t; last.key = key; } continue; }
    // a line that goes on from the one before ("Time is money." then "Time is money. Save both.") was read in part before
    if (last && last.key.length >= 8 && key.startsWith(`${last.key} `)) { last.to = m.month; last.text = t; last.key = key; continue; }
    if (last && last.key === key) { last.to = m.month; } else runs.push({ text: t, from: m.month, to: m.month, key, ...(sub ? { subhead: sub } : {}) });
  }
  return runs.map(({ text, from, to, subhead }) => ({ text, from, to, ...(subhead ? { subhead } : {}) }));
}

/** A homepage's words as a reader sees them: no zero-width spacers or joiners, one space between words. */
export const visible = (s: string) => s.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "").replace(/\s+/g, " ").trim();
const sentence = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t && !/[.!?]$/.test(t) ? `${t}.` : t; };

export function buildFacts(h: HistoryInput, copy: CopyInput | null, lastMonth?: string, kits: Map<number, KitInput> = new Map()): FactPack {
  const brand = realBrandName(h.brand.brandName) ?? nameFromHost(h.host), facts: Fact[] = [];
  facts.push({ id: "B", kind: "brand", text: sentence(`The brand is ${brand}, at ${h.host}`) });
  const eras = [...h.eras].sort((a, b) => a.number - b.number);
  for (const e of eras) {
    const end = e.end, len = end ? monthsBetween(e.start, end) + 1 : lastMonth ? monthsBetween(e.start, lastMonth) + 1 : null, v = e.reading?.abstained ? null : e.reading?.voice; // a voice nobody could read is a gap in the record, not a fact
    const parts = [`Era ${e.number} runs from ${monthWords(e.start)} to ${end ? monthWords(end) : "now"}${len ? ` (${len} month${len === 1 ? "" : "s"})` : ""}`];
    if (e.number === 1) parts.push("it is the first look in the archive");
    if (e.titleDraft?.text) parts.push(`its ${e.titleDraft.rule === "title_tag" ? "browser-tab title (not a headline on the page)" : "homepage headline"} was "${visible(e.titleDraft.text)}"`);
    if (v?.one_line) parts.push(`its voice: ${v.one_line.replace(/\.$/, "")}`);
    if (v?.audience) parts.push(`it spoke to ${v.audience}`);
    if (v?.category_phrase) parts.push(`its copy names what it offers as "${v.category_phrase}"`);
    if (e.reading?.voiceDrift?.audienceChanged) parts.push("its audience changed from the era before");
    if (e.reading?.voiceDrift?.categoryChanged) parts.push("how it named its category changed from the era before");
    facts.push({ id: `E${e.number}`, kind: "era", era: e.number, month: e.start, text: sentence(parts.join("; ")) });
    const kit = kits.get(e.number); if (kit) facts.push({ id: `K${e.number}`, kind: "kit", era: e.number, month: kit.month, text: kitText(e.number, kit) });
  }
  // boundary k opens era k + 1 (its eraStart is that era's start)
  const openedEra = (b: HistoryBoundary) => eras.find((e) => e.start === (b.eraStart ?? b.firstMonth))?.number ?? b.number + 1;
  for (const b of [...h.boundaries].sort((a, c) => a.number - c.number)) {
    const n = openedEra(b), v = b.reading?.verdict;
    const parts = [`In ${monthWords(b.firstMonth)} era ${n} begins with a ${(b.changeType ?? v?.verdict ?? "change").replace(/_/g, " ")}`];
    if (v?.changes?.length) parts.push(`what changed: ${v.changes.join("; ")}`);
    if (v?.note) parts.push(`seen in the pages: ${v.note.replace(/\.$/, "")}`);
    const size = (t: string) => t.replace(/ ?· (\d+(?:\.\d+)?) px/, ""); // the kits tell each era's size, when it holds
    const round = (t: string) => t.replace(/(\d+(?:\.\d+)?) px/, (all, n) => (+n < PILL_PX ? all : "fully round"));
    const swaps = (b.chips ?? []).slice(0, 4).map((c) => (c.component === "type" ? `type ${size(c.before)} → ${size(c.after)}` : c.component === "shape" ? `shape ${round(c.before)} → ${round(c.after)}` : `${c.component} ${c.before} → ${c.after}`));
    if (swaps.length) parts.push(`measured: ${swaps.join("; ")}`);
    facts.push({ id: `C${n}`, kind: "change", era: n, month: b.firstMonth, text: sentence(parts.join("; ")) });
  }
  // words from before the first era are an earlier owner's or a parked page's, never the brand's
  const first = eras[0]?.start ?? "", own = copy && { ...copy, months: copy.months.filter((m) => m.month >= first) };
  headlineRuns(own).forEach((x, k) => facts.push({ id: `H${k + 1}`, kind: "headline", month: x.from,
    text: sentence(`The homepage headline "${x.text}" stood from ${monthWords(x.from)}${x.to !== x.from ? ` to ${monthWords(x.to)}` : ""}${x.subhead ? `, under it "${x.subhead}"` : ""}`) }));
  [...(h.events ?? [])].sort((a, b) => a.date.from.localeCompare(b.date.from)).forEach((e, k) => {
    const when = e.date.precision === "year" ? e.date.from.slice(0, 4) : monthWords(e.date.from), src = (e.sources ?? []).find((s) => s.publisher)?.publisher;
    facts.push({ id: `V${k + 1}`, kind: "event", month: e.date.from.slice(0, 7), cls: e.class, ...(isDesignCredit(e) ? { credit: true } : {}),
      text: sentence(`${when}: ${e.claim.replace(/\.$/, "")}${e.subject?.name ? ` (${e.subject.name}${e.subject.role ? `, ${e.subject.role}` : ""})` : ""}${src ? ` [source: ${src}${e.weak ? ", secondary" : ""}]` : ""}`) });
  });
  return { brand, host: h.host, facts, eras: eras.map((e) => ({ n: e.number, start: e.start, end: e.end })), boundaries: h.boundaries.map((b) => ({ n: openedEra(b), month: b.firstMonth })) };
}
