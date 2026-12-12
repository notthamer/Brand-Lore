/**
 * The blind human spot-check of adjudicated motion and icon cells (eval/adjudication/rubric.md, "Human
 * spot-check"). The labeller answers each sampled cell from the same evidence the judges had: the saved page
 * (scripts removed, network blocked, the month's own stylesheets), its source, the stylesheets as text and the two
 * screenshots. No provider claim, provider name, judge answer or cell reason is ever sent to the browser; the
 * server reads the verdict file only to record whether the answer agrees, and shows nothing of it.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { claimsAgree, snapshotHash, type AdjudicationFile, type CellField, type Claim, type QueuedCell } from "../extract/compare-motion.js";
import { defaultTreeAdapter, serialize } from "parse5";
import { attr, elements, HTML_NS, idIndex, parseDocument, sourceOf, SVG_NS, type DomDocument, type DomElement } from "../extract/dom.js";
import { parseEasing } from "../extract/motionparse.js";
import { isArchiveStylesheet } from "../extract/pagecss.js";
import { EASING_FAMILIES } from "../extract/signatures.js";
import { assetKey } from "../providers/brandlore/bundle.js";
import { firstPathKey, svgGeometryHash } from "../util/svghash.js";
import { log } from "../util/log.js";
import { atomicWrite, escHtml, jsonForScript, safeLabeller } from "./store.js";

export const SPOTCHECK_METHOD = "spotcheck-v1";
export const SPOTCHECK_STYLES = ["outline", "filled", "duotone", "multicolour", "mixed", "illustrative"] as const;
export const SPOTCHECK_FORMATS = ["svg", "icon-font", "raster"] as const;
const UNDECIDABLE = "undecidable";
export type HumanAnswer = Claim | typeof UNDECIDABLE;

/** The sampled cells, in queue order (host, month, cell): what the labeller answers. */
export function spotcheckCells(queue: { cells: QueuedCell[] }): QueuedCell[] {
  return queue.cells.filter((c) => c.humanSample);
}

export const cellKey = (c: Pick<QueuedCell, "host" | "month" | "id">) => `${c.host} ${c.month} ${c.id}`;

// ---------------------------------------------------------------- answers

const num = (raw: unknown, min: number, max: number, integer = false): number => {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").trim());
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw new Error(`answer must be ${integer ? "a whole number" : "a number"} from ${min} to ${max}`);
  return n;
};
const oneOf = <T extends string>(raw: unknown, options: readonly T[]): T => {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!(options as readonly string[]).includes(s)) throw new Error(`answer must be one of ${options.join(", ")}`);
  return s as T;
};

/**
 * What the labeller typed, as the rubric's answer type for the field: present/absent; ms; easing family; curve
 * "x1,y1,x2,y2" (a CSS keyword or cubic-bezier() is read with the shared parser); icon style; px; formats sorted and
 * comma-joined, or "none"; a family count. "undecidable" is always allowed. Throws on anything else.
 */
export function parseHumanAnswer(field: CellField, raw: unknown): HumanAnswer {
  if (String(raw ?? "").trim().toLowerCase() === UNDECIDABLE) return UNDECIDABLE;
  switch (field) {
    case "pattern":
    case "keyframe": return oneOf(raw, ["present", "absent"] as const);
    case "duration": return num(raw, 0, 60_000);
    case "easing-family": return oneOf(raw, EASING_FAMILIES);
    case "easing-curve": {
      const s = String(raw ?? "").trim();
      const parts = s.split(",").map((x) => x.trim());
      if (parts.length === 4 && parts.every((x) => x !== "" && Number.isFinite(Number(x)))) return parts.map((x) => String(Number(x))).join(",");
      const e = parseEasing(s);
      if (e?.bezier) return e.bezier.join(",");
      throw new Error("answer must be four numbers x1,y1,x2,y2, a cubic-bezier() or a CSS keyword with a curve");
    }
    case "icon-style": return oneOf(raw, SPOTCHECK_STYLES);
    case "icon-size": return num(raw, 1, 512);
    case "icon-format": {
      const list = Array.isArray(raw) ? raw.map(String) : String(raw ?? "").split(",");
      const picked = [...new Set(list.map((x) => x.trim().toLowerCase()).filter(Boolean))];
      if (!picked.length || (picked.length === 1 && picked[0] === "none")) return "none";
      for (const p of picked) if (!(SPOTCHECK_FORMATS as readonly string[]).includes(p)) throw new Error(`formats must be among ${SPOTCHECK_FORMATS.join(", ")}, or none`);
      return picked.sort().join(",");
    }
    case "icon-family-count": return num(raw, 0, 500, true);
  }
}

/**
 * Whether the labeller agrees with the decided answer, within the field's tolerance. An "undecidable" answer on a
 * decided cell does not confirm it, so it counts as not agreeing (this can only suppress a field, never lift it).
 * A cell the judges left undecidable has nothing to agree with: null, kept out of the agreement rate.
 */
export function humanAgrees(field: CellField, answer: HumanAnswer, verdict: { status: string; answer?: Claim } | undefined): boolean | null {
  if (!verdict || verdict.status !== "decided" || verdict.answer === undefined || verdict.answer === null) return null;
  if (answer === UNDECIDABLE) return false;
  return claimsAgree(field, answer, verdict.answer) === true;
}

// ---------------------------------------------------------------- the saved page, offline

export interface SavedSheet { file: string; url?: string }

/** The page's own stylesheets in stored order, archive furniture dropped (as pagecss.ts reads them). */
export function pageSheets(index: readonly SavedSheet[]): string[] {
  return index.filter((s) => /^\d+\.css$/.test(s.file) && !isArchiveStylesheet(s.url)).map((s) => s.file);
}

const sha16 = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

/** The outermost <svg> elements and small images or posters in `doc` whose glyph hash (as icons.ts computes it) is `glyph`. */
function glyphElements(doc: DomDocument, html: string, glyph: { hash: string; firstPath?: string }): DomElement[] {
  const ids = idIndex(doc);
  const found: DomElement[] = [];
  for (const el of elements(doc)) {
    const tag = el.tagName.toLowerCase();
    if (tag === "svg" && el.namespaceURI === SVG_NS) {
      // Only an outermost <svg>: a nested one is part of its parent's glyph.
      let p = el.parentNode as DomElement | null, nested = false;
      while (p && "tagName" in p) { if (p.tagName?.toLowerCase() === "svg") { nested = true; break; } p = p.parentNode as DomElement | null; }
      if (nested) continue;
      const source = sourceOf(el, html) ?? "";
      const use = [...elements(el)].find((e) => e.tagName.toLowerCase() === "use");
      const ref = use ? (attr(use, "href") ?? attr(use, "xlink:href")) : undefined;
      const target = ref?.startsWith("#") ? ids.get(ref.slice(1)) : undefined;
      const glyphSource = target ? sourceOf(target, html) ?? source : source;
      // Inline, resolved sprite and external sprite readings (icons.ts picks one by the shapes; any one locates it).
      const hashes = [svgGeometryHash(source), svgGeometryHash(glyphSource)];
      if (ref && !ref.startsWith("#")) hashes.push(sha16(`sprite:${assetKey(ref.split("#")[0])}#${ref.split("#")[1] ?? ""}`));
      if (hashes.includes(glyph.hash) || (glyph.firstPath && [firstPathKey(source), firstPathKey(glyphSource)].includes(glyph.firstPath))) found.push(el);
    } else if ((tag === "img" || tag === "video") && el.namespaceURI === HTML_NS) {
      const urls = tag === "img"
        ? [attr(el, "src"), attr(el, "data-src"), ...(attr(el, "srcset") ?? "").split(",").map((s) => s.trim().split(/\s+/)[0])].filter((u): u is string => !!u)
        : [attr(el, "poster")].filter((u): u is string => !!u);
      const format = tag === "img" ? "raster" : "video-poster";
      if (urls.some((u) => sha16(`${format}:${assetKey(u)}`) === glyph.hash)) found.push(el);
    }
  }
  return found;
}

/** The elements in page.html that draw the glyph. */
export function locateGlyph(html: string, glyph: { hash: string; firstPath?: string }): DomElement[] {
  return glyphElements(parseDocument(html), html, glyph);
}

export const GLYPH_ANCHOR = "brandlore-spotcheck-glyph";

/** Attributes that would fetch, emptied on frames, objects and embeds so they keep their box and load nothing. */
const FETCHING: Readonly<Record<string, readonly string[]>> = { iframe: ["src", "srcdoc"], frame: ["src"], object: ["data"], embed: ["src"] };

/** What a served offline page must never contain; checked on the serialised output, not trusted from the edit. */
function unsafeElements(doc: DomDocument): DomElement[] {
  return [...elements(doc)].filter((el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === "script") return true;
    if (el.namespaceURI !== HTML_NS) return false;
    if (tag === "base") return true;
    if (tag === "meta") return (attr(el, "http-equiv") ?? "").toLowerCase() === "refresh";
    if (tag === "link") return !/^styles\/\d+\.css$/.test(attr(el, "href") ?? "");
    return (FETCHING[tag] ?? []).some((a) => attr(el, a) !== undefined);
  });
}

/**
 * page.html as an offline page, edited as a parsed tree and serialised (never spliced as text, which a stray "<"
 * could turn into a new tag): scripts (HTML and SVG), <base> and refresh removed; each stylesheet <link> rewritten in
 * place to the stored file it loaded, keeping its rel, media, disabled and title, so the cascade order is the page's;
 * any other <link> removed; stored sheets the page never linked (imports, injected sheets) linked first in <head>;
 * frames and objects emptied. For an icon cell every element drawing the glyph is outlined, and the first carries the
 * fragment target (its own id, or one added when it has none), so no element is inserted around it. The output is
 * re-parsed and refused if anything unsafe survived. It is served under OFFLINE_CSP, which also sandboxes it.
 */
export function offlinePage(html: string, index: readonly SavedSheet[], glyph?: { hash: string; firstPath?: string }): { html: string; glyphMatches: number; anchor: string | null; unlinked: string[] } {
  const doc = parseDocument(html);
  const matches = glyph ? glyphElements(doc, html, glyph) : [];
  const stored = pageSheets(index);
  const byKey = new Map(index.filter((s) => s.url && stored.includes(s.file)).map((s) => [assetKey(s.url!), s.file]));
  const linked = new Set<string>();
  const remove: DomElement[] = [];
  let head: DomElement | undefined;
  for (const el of elements(doc)) {
    const tag = el.tagName.toLowerCase();
    if (tag === "script") { remove.push(el); continue; }
    if (el.namespaceURI !== HTML_NS) continue;
    if (tag === "head" && !head) head = el;
    if (tag === "base" || (tag === "meta" && (attr(el, "http-equiv") ?? "").toLowerCase() === "refresh")) { remove.push(el); continue; }
    if (tag === "link") {
      const rel = (attr(el, "rel") ?? "").toLowerCase();
      const file = rel.split(/\s+/).includes("stylesheet") ? byKey.get(assetKey(attr(el, "href") ?? "")) : undefined;
      if (!file) { remove.push(el); continue; }
      linked.add(file);
      el.attrs = [{ name: "rel", value: rel }, { name: "href", value: `styles/${file}` }, ...el.attrs.filter((a) => ["media", "disabled", "title"].includes(a.name))];
      continue;
    }
    const fetching = FETCHING[tag];
    if (fetching) el.attrs = el.attrs.filter((a) => !fetching.includes(a.name.toLowerCase()));
  }
  for (const el of remove) defaultTreeAdapter.detachNode(el);
  let anchor: string | null = null;
  matches.forEach((el, i) => {
    el.attrs.push({ name: "data-brandlore-glyph", value: String(i + 1) });
    if (i > 0) return;
    const own = attr(el, "id");
    if (own) anchor = own;
    else { el.attrs.push({ name: "id", value: GLYPH_ANCHOR }); anchor = GLYPH_ANCHOR; }
  });
  const unlinked = stored.filter((f) => !linked.has(f));
  if (head) {
    const first = head.childNodes[0];
    for (const f of unlinked) {
      const link = defaultTreeAdapter.createElement("link", HTML_NS as never, [{ name: "rel", value: "stylesheet" }, { name: "href", value: `styles/${f}` }]);
      if (first) defaultTreeAdapter.insertBefore(head, link, first); else defaultTreeAdapter.appendChild(head, link);
    }
    const mark = defaultTreeAdapter.createElement("style", HTML_NS as never, []);
    defaultTreeAdapter.insertText(mark, "[data-brandlore-glyph]{outline:3px solid #ff00d4!important;outline-offset:0!important;background:rgba(255,0,212,.18)!important}");
    defaultTreeAdapter.appendChild(head, mark);
  }
  const out = serialize(doc);
  const left = unsafeElements(parseDocument(out));
  if (left.length) throw new Error(`offline page still holds ${left.map((e) => e.tagName).join(", ")} after stripping`);
  return { html: out, glyphMatches: matches.length, anchor, unlinked };
}

/**
 * The policy for the offline page: no script and no network, only this server's stylesheets and inline styles. The
 * sandbox (without allow-scripts) also blocks what CSP cannot, such as a meta refresh; allow-same-origin keeps the
 * stylesheets loading.
 */
export const OFFLINE_CSP = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-same-origin";

// ---------------------------------------------------------------- the store

export interface SpotcheckAnswer { answer: HumanAnswer; note?: string; answeredAt: string }
export interface SpotcheckFile { method: string; labeller: string; queueSeed: string | number; rubricVersion: number; answers: Record<string, SpotcheckAnswer> }

async function readJson<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { return undefined; }
}

// ---------------------------------------------------------------- the page

const FIELD_HELP: Partial<Record<CellField, string>> = {
  "easing-curve": "Four numbers x1,y1,x2,y2, or a keyword: ease is 0.25,0.1,0.25,1; ease-in 0.42,0,1,1; ease-out 0,0,0.58,1; ease-in-out 0.42,0,0.58,1; linear 0,0,1,1.",
  "icon-style": "Outline: stroked, no fill. Filled: one colour. Duotone: two colours, or one at two opacities. Multicolour: three or more, or a gradient. Mixed: outline and filled glyphs in one family. Illustrative: multicolour with eight or more shapes, drawn as a picture.",
  "icon-format": "Icon-sized (48 px or less) elements only. Logos, avatars, illustrations and archive furniture are not icons. A font only declared by @font-face does not count.",
  "icon-size": "The rendered box of the glyph's element, as the browser's inspector shows it.",
  duration: "From the transition on the rules matching the header links and the main button.",
};

function answerInput(field: CellField, prior: HumanAnswer | undefined): string {
  const radio = (value: string, label = value) => `<label><input type="radio" name="answer" value="${escHtml(value)}"${String(prior) === value ? " checked" : ""}> ${escHtml(label)}</label>`;
  const cant = radio(UNDECIDABLE, "can't tell");
  const text = (type: string, extra = "") => `<input name="answer" type="${type}" ${extra} value="${prior !== undefined && prior !== UNDECIDABLE ? escHtml(String(prior)) : ""}"> <label><input type="checkbox" name="cant"${prior === UNDECIDABLE ? " checked" : ""}> can't tell</label>`;
  switch (field) {
    case "pattern":
    case "keyframe": return [radio("present"), radio("absent"), cant].join(" ");
    case "easing-family": return [...EASING_FAMILIES.map((f) => radio(f)), cant].join(" ");
    case "icon-style": return [...SPOTCHECK_STYLES.map((s) => radio(s)), cant].join(" ");
    case "icon-format": {
      const had = new Set(String(prior ?? "").split(","));
      return [...SPOTCHECK_FORMATS.map((f) => `<label><input type="checkbox" name="format" value="${f}"${had.has(f) ? " checked" : ""}> ${f}</label>`), `<label><input type="checkbox" name="format" value="none"${prior === "none" ? " checked" : ""}> none</label>`, `<label><input type="checkbox" name="cant"${prior === UNDECIDABLE ? " checked" : ""}> can't tell</label>`].join(" ");
    }
    case "duration": return text("number", 'min="0" step="any" placeholder="ms"');
    case "icon-size": return text("number", 'min="1" step="any" placeholder="px"');
    case "icon-family-count": return text("number", 'min="0" step="1"');
    case "easing-curve": return text("text", 'placeholder="x1,y1,x2,y2"');
  }
}

const PAGE_STYLE = "body{font:15px/1.55 system-ui,sans-serif;margin:0;background:#0b0b0c;color:#e8e8ea}main{max-width:820px;margin:0 auto;padding:32px 16px}a{color:#9ab4ff}h1{font-size:15px;font-weight:500;color:#a0a0a8;margin:0 0 12px}.q{font-size:21px;line-height:1.4;margin:0 0 20px}.help{color:#a0a0a8;font-size:14px}.ev a{margin-right:14px;display:inline-block}form{margin-top:22px;padding:16px;border:1px solid #2a2a30;border-radius:10px}label{margin-right:14px;display:inline-block;padding:4px 0}textarea{width:100%;min-height:60px;background:#151518;color:inherit;border:1px solid #2a2a30;border-radius:6px}input[type=number],input[type=text]{background:#151518;color:inherit;border:1px solid #2a2a30;border-radius:6px;padding:6px}button{margin-top:12px;padding:8px 16px;border-radius:8px;border:0;background:#e8e8ea;color:#0b0b0c;font-weight:600}.nav{display:flex;justify-content:space-between;margin-top:18px}.msg{min-height:1.5em;color:#ffb38a}ol li{margin:4px 0}.done{color:#7fd29a}";

function cellPage(opts: { index: number; total: number; cell: QueuedCell; prior?: SpotcheckAnswer; glyphMatches: number | null; anchor: string | null; sheets: string[]; savesTo: string; nonce: string }): string {
  const { index: i, total, cell, prior, glyphMatches, sheets } = opts;
  const base = `/s/${encodeURIComponent(cell.host)}/${cell.month}`;
  const glyphNote = glyphMatches === null ? "" : glyphMatches > 0
    ? `<p>The glyph is outlined in pink on the saved page (${glyphMatches} element${glyphMatches === 1 ? "" : "s"}). <a href="/c/${i}/page${opts.anchor ? `#${encodeURIComponent(opts.anchor)}` : ""}" target="_blank" rel="noopener">Open the saved page at the glyph</a>.</p>`
    : `<p class="help">This glyph could not be outlined (an icon font, or a sprite outside the page). Find the family yourself, or answer "can't tell".</p>`;
  const help = FIELD_HELP[cell.field] ? `<p class="help">${escHtml(FIELD_HELP[cell.field]!)}</p>` : "";
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spot-check ${i + 1} of ${total}</title><style>${PAGE_STYLE}</style>
<main>
<h1>Cell ${i + 1} of ${total} · ${escHtml(cell.host)}, ${escHtml(cell.month)}</h1>
<p class="q">${escHtml(cell.question)}</p>
${help}
${glyphNote}
<p class="ev">Evidence:
<a href="/c/${i}/page" target="_blank" rel="noopener">saved page</a>
<a href="${base}/source" target="_blank" rel="noopener">page source</a>
<a href="${base}/hero.png" target="_blank" rel="noopener">hero screenshot</a>
<a href="${base}/full.jpg" target="_blank" rel="noopener">full-page screenshot</a>
${sheets.map((f) => `<a href="${base}/styles/${escHtml(f)}" target="_blank" rel="noopener">${escHtml(f)}</a>`).join("\n")}
</p>
<p class="help">The saved page runs with scripts and network off, so script-driven motion does not play; read its markup and computed styles in the inspector. Links in it lead out of the evidence; do not follow them.</p>
<form id="f">
<div>${answerInput(cell.field, prior?.answer)}</div>
<p><textarea name="note" placeholder="Note (optional): what decided it">${escHtml(prior?.note ?? "")}</textarea></p>
<button type="submit">Save and next</button> <span class="msg" id="msg"></span>
<p class="help">Saves to ${escHtml(opts.savesTo)}. Nothing about other answers is shown here.</p>
</form>
<div class="nav"><a href="${i > 0 ? `/c/${i - 1}` : "/"}">← previous</a><a href="/">all cells</a><a href="${i + 1 < total ? `/c/${i + 1}` : "/"}">next →</a></div>
</main>
<script nonce="${opts.nonce}">
const field = ${jsonForScript(cell.field)}, index = ${i}, total = ${total};
document.getElementById("f").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target);
  let answer;
  if (fd.get("cant")) answer = "undecidable";
  else if (field === "icon-format") answer = fd.getAll("format");
  else answer = fd.get("answer");
  const msg = document.getElementById("msg");
  if (answer === null || answer === "" || (Array.isArray(answer) && !answer.length)) { msg.textContent = "Pick or type an answer, or tick can't tell."; return; }
  const res = await fetch("/answer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ index, answer, note: fd.get("note") || undefined }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { msg.textContent = body.error || "Not saved."; return; }
  location.href = index + 1 < total ? "/c/" + (index + 1) : "/";
});
</script>`;
}

function indexPage(cells: QueuedCell[], answered: ReadonlySet<string>, labeller: string, savesTo: string, waiting = 0): string {
  const done = cells.filter((c) => answered.has(cellKey(c))).length;
  const items = cells.map((c, i) => `<li>${answered.has(cellKey(c)) ? '<span class="done">✓</span> ' : ""}<a href="/c/${i}">${escHtml(c.host)} ${escHtml(c.month)}</a>: ${escHtml(c.question)}</li>`).join("");
  const next = cells.findIndex((c) => !answered.has(cellKey(c)));
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Blind spot-check</title><style>${PAGE_STYLE}</style>
<main><h1>Blind spot-check · ${escHtml(labeller)}</h1>
<p class="q">${done} of ${cells.length} cells answered.${next >= 0 ? ` <a href="/c/${next}">Continue</a>` : " All done: run <code>npx brandlore bench motion-icons</code> for human agreement."}</p>
${waiting ? `<p class="help">${waiting} saved answer${waiting === 1 ? " is" : "s are"} not yet on a verdict file (missing, stale or another labeller's); they are applied when the verdict is current.</p>` : ""}
<p class="help">Answer each question from the evidence alone. No tool's answer and no judge's answer is shown. Answers save to ${escHtml(savesTo)} and to the cell's verdict file.</p>
<ol start="1">${items}</ol></main>`;
}

// ---------------------------------------------------------------- the server

export interface SpotcheckServerOptions {
  /** data/ (snapshots and the queue under eval/). */
  out?: string;
  adjudicationDir?: string;
  queueFile?: string;
  labeller?: string;
  port?: number;
  signal?: AbortSignal;
  now?: () => Date;
}

const AnswerZ = z.object({ index: z.number().int().min(0), answer: z.union([z.string().max(200), z.number(), z.array(z.string().max(40)).max(8)]), note: z.string().max(2000).optional() });

const send = (res: ServerResponse, status: number, body: string | Buffer, type = "application/json", extra: Record<string, string> = {}) => {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...extra });
  res.end(body);
};

async function readBody(req: IncomingMessage, limit = 100_000): Promise<string> {
  let body = "";
  for await (const chunk of req) { body += chunk; if (body.length > limit) throw Object.assign(new Error("body too large"), { status: 413 }); }
  return body;
}

/**
 * Serve the spot-check on 127.0.0.1 and return its URL. Answers go to <adjudicationDir>/spotcheck/<labeller>.json
 * (resumed on restart) and, as `human: {answer, agree, labeller, answeredAt}`, onto the cell in its verdict file
 * when that file is current for the snapshot on disk and its human field is empty or this labeller's.
 */
export async function startSpotcheckServer(opts: SpotcheckServerOptions = {}): Promise<string> {
  const out = opts.out ?? "data";
  const adjDir = opts.adjudicationDir ?? join("eval", "adjudication");
  const queueFile = opts.queueFile ?? join(out, "eval", "adjudication-queue.motion-icons.json");
  const labeller = safeLabeller(opts.labeller ?? userInfo().username);
  const now = opts.now ?? (() => new Date());
  const queue = await readJson<{ seed: string | number; rubricVersion: number; cells: QueuedCell[] }>(queueFile);
  if (!queue) throw new Error(`no adjudication queue at ${queueFile}; run brandlore bench motion-icons first`);
  const cells = spotcheckCells(queue);
  if (!cells.length) throw new Error(`the queue at ${queueFile} has no cells in the human sample`);
  const savePath = join(adjDir, "spotcheck", `${labeller}.json`);
  const store: SpotcheckFile = (await readJson<SpotcheckFile>(savePath)) ?? { method: SPOTCHECK_METHOD, labeller, queueSeed: queue.seed, rubricVersion: queue.rubricVersion, answers: {} };
  if (store.labeller !== labeller || store.queueSeed !== queue.seed) throw new Error(`${savePath} belongs to another labeller or queue; pass another --labeller`);

  const months = new Map<string, { dir: string; index: SavedSheet[]; sheets: string[] }>();
  for (const c of cells) {
    const k = `${c.host} ${c.month}`;
    if (months.has(k)) continue;
    const dir = join(out, c.host, "snapshots", c.month);
    const index = (await readJson<SavedSheet[]>(join(dir, "styles", "index.json"))) ?? [];
    months.set(k, { dir, index, sheets: pageSheets(index) });
  }
  const pages = new Map<number, { html: string; glyphMatches: number | null; anchor: string | null }>();
  const offline = async (i: number) => {
    const hit = pages.get(i);
    if (hit) return hit;
    const c = cells[i];
    const m = months.get(`${c.host} ${c.month}`)!;
    const html = await readFile(join(m.dir, "page.html"), "utf8");
    const page = offlinePage(html, m.index, c.glyph);
    const v = { html: page.html, glyphMatches: c.glyph ? page.glyphMatches : null, anchor: page.anchor };
    pages.set(i, v);
    return v;
  };

  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };

  /**
   * Put one stored answer onto its verdict cell: only when the verdict exists and is current for the snapshot on disk,
   * and the cell's human field is empty or this labeller's. Agreement is recomputed against the cell as it is now,
   * so a verdict decided after the answer gets its agreement. Returns why it was not applied, or null.
   */
  const sync = async (c: QueuedCell, a: SpotcheckAnswer): Promise<string | null> => {
    const verdictPath = join(adjDir, `${c.host}-${c.month}.json`);
    const verdicts = await readJson<AdjudicationFile>(verdictPath);
    const cell = verdicts?.cells[c.id];
    if (!verdicts || !cell) return "no verdict for this cell yet; kept in the spot-check file and applied when it exists";
    const hash = await snapshotHash(months.get(`${c.host} ${c.month}`)!.dir);
    if (verdicts.snapshotHash !== hash) return "the verdict file is stale for this snapshot; kept in the spot-check file";
    const prior = cell.human as { labeller?: string } | undefined;
    if (prior && prior.labeller && prior.labeller !== labeller) return "another labeller's answer is on this cell; kept in the spot-check file";
    const human = { answer: a.answer, agree: humanAgrees(c.field, a.answer, cell), labeller, answeredAt: a.answeredAt };
    if (JSON.stringify(cell.human) === JSON.stringify(human)) return null;
    cell.human = human;
    await atomicWrite(verdictPath, JSON.stringify(verdicts, null, 2) + "\n");
    return null;
  };
  /** Every stored answer onto its verdict; the count still waiting (verdict missing, stale or another labeller's). */
  const syncAll = async (): Promise<number> => {
    let waiting = 0;
    for (const c of cells) { const a = store.answers[cellKey(c)]; if (a && (await sync(c, a))) waiting++; }
    return waiting;
  };
  const save = async (i: number, answer: HumanAnswer, note: string | undefined) => {
    const c = cells[i];
    const a: SpotcheckAnswer = { answer, ...(note ? { note } : {}), answeredAt: now().toISOString() };
    store.answers[cellKey(c)] = a;
    await atomicWrite(savePath, JSON.stringify(store, null, 2) + "\n");
    return sync(c, a);
  };
  const waitingAtStart = await serial(syncAll);

  let port = 0;
  const own = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const server = createServer(async (req, res) => {
    try {
      if (!own().has(req.headers.host ?? "")) return send(res, 421, JSON.stringify({ error: "wrong host" }));
      const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
      if (req.method === "POST") {
        const origin = req.headers.origin;
        if (origin && !own().has(origin.replace(/^http:\/\//, ""))) return send(res, 403, JSON.stringify({ error: "cross-origin" }));
        if (!/^application\/json\b/.test(req.headers["content-type"] ?? "")) return send(res, 415, JSON.stringify({ error: "send application/json" }));
        if (path !== "/answer") return send(res, 404, JSON.stringify({ error: "not found" }));
        const body = AnswerZ.parse(JSON.parse(await readBody(req)));
        if (body.index >= cells.length) return send(res, 400, JSON.stringify({ error: "no such cell" }));
        const answer = parseHumanAnswer(cells[body.index].field, body.answer);
        const kept = await serial(() => save(body.index, answer, body.note?.trim() || undefined));
        if (kept) log.warn(`spotcheck: ${cellKey(cells[body.index])}: ${kept}`);
        // The reply says only that it saved: never the decided answer or whether it agreed.
        return send(res, 200, JSON.stringify({ saved: true, answered: Object.keys(store.answers).length, total: cells.length }));
      }
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, JSON.stringify({ error: "method" }));
      const answered = new Set(Object.keys(store.answers));
      if (path === "/") { const waiting = await serial(syncAll); return send(res, 200, indexPage(cells, answered, labeller, savePath, waiting), "text/html; charset=utf-8"); }
      const cellMatch = /^\/c\/(\d+)(\/page|\/styles\/(\d+\.css))?$/.exec(path);
      if (cellMatch) {
        const i = Number(cellMatch[1]);
        if (i >= cells.length) return send(res, 404, JSON.stringify({ error: "not found" }));
        const c = cells[i];
        const m = months.get(`${c.host} ${c.month}`)!;
        if (cellMatch[2] === "/page") return send(res, 200, (await offline(i)).html, "text/html; charset=utf-8", { "content-security-policy": OFFLINE_CSP });
        if (cellMatch[3]) {
          if (!m.sheets.includes(cellMatch[3])) return send(res, 404, JSON.stringify({ error: "not found" }));
          return send(res, 200, await readFile(join(m.dir, "styles", cellMatch[3])), "text/css; charset=utf-8");
        }
        const nonce = randomBytes(12).toString("base64");
        const page = await offline(i);
        const html = cellPage({ index: i, total: cells.length, cell: c, prior: store.answers[cellKey(c)], glyphMatches: page.glyphMatches, anchor: page.anchor, sheets: m.sheets, savesTo: savePath, nonce });
        return send(res, 200, html, "text/html; charset=utf-8", { "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'` });
      }
      const monthMatch = /^\/s\/([^/]+)\/(\d{4}-\d{2})\/(source|hero\.png|full\.jpg|styles\/(\d+\.css))$/.exec(path);
      if (monthMatch) {
        const m = months.get(`${monthMatch[1]} ${monthMatch[2]}`);
        if (!m) return send(res, 404, JSON.stringify({ error: "not found" }));
        const what = monthMatch[3];
        if (what === "source") return send(res, 200, await readFile(join(m.dir, "page.html")), "text/plain; charset=utf-8");
        if (what === "hero.png") return send(res, 200, await readFile(join(m.dir, "hero.png")), "image/png");
        if (what === "full.jpg") return send(res, 200, await readFile(join(m.dir, "full.jpg")), "image/jpeg");
        const f = monthMatch[4]!;
        if (!m.sheets.includes(f)) return send(res, 404, JSON.stringify({ error: "not found" }));
        return send(res, 200, await readFile(join(m.dir, "styles", f)), "text/plain; charset=utf-8");
      }
      return send(res, 404, JSON.stringify({ error: "not found" }));
    } catch (e) {
      const status = (e as { status?: number }).status ?? (e instanceof SyntaxError || e instanceof URIError || e instanceof z.ZodError || (e instanceof Error && /^answer must|^formats must/.test(e.message)) ? 400 : (e as NodeJS.ErrnoException).code === "ENOENT" ? 404 : 500);
      if (status === 500) log.warn(`spotcheck server: ${(e as Error).message}`);
      if (!res.headersSent) send(res, status, JSON.stringify({ error: e instanceof z.ZodError ? "invalid answer" : status === 404 ? "not found" : (e as Error).message }));
    }
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(opts.port ?? 0, "127.0.0.1", () => resolve()); });
  const addr = server.address();
  port = typeof addr === "object" && addr ? addr.port : 0;
  opts.signal?.addEventListener("abort", () => server.close(), { once: true });
  log.info(`spot-check as ${labeller}: ${cells.length} cells, ${Object.keys(store.answers).length} answered${waitingAtStart ? `, ${waitingAtStart} not yet on a verdict` : ""} → ${savePath}`);
  return `http://127.0.0.1:${port}/`;
}
