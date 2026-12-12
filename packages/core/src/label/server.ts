/**
 * A tiny local server for blind labelling one brand: the contact sheet at /sheet, the swatch picker at /swatches,
 * the shown heroes, and two POST endpoints that write through store.ts. It binds to 127.0.0.1 only, answers only
 * to its own Host and Origin, and serves nothing from the brand folder but the heroes on its pages, so no
 * detector or provider output can be opened from the browser.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { basename, join, relative } from "node:path";
import { z } from "zod";
import { BrandStore } from "../ingest/store.js";
import { normaliseTarget } from "../util/slug.js";
import { log } from "../util/log.js";
import { buildLabelFile, heroSrc, listOkMonths, renderContactSheet, SHEET_METHOD, type SheetInput } from "./contactsheet.js";
import { buildMonthSet, buildRolesFile, loadBrands, pickSwatchMonths, renderSwatches, ROLES, SWATCH_METHOD, toPublic, type MonthSet, type Pick, type RawPick } from "./swatches.js";
import { chooseOutputPath, escHtml, fileDigest, imageSetHash, jsonHash, safeLabeller, saveLabelJson, today } from "./store.js";

export interface LabelServerOptions {
  /** A URL or host; normalised like every other command. */
  host: string;
  out?: string;
  labelsDir?: string;
  rolesDir?: string;
  /** 0 or absent: any free port. */
  port?: number;
  labeller?: string;
  /** The page the returned URL opens. */
  page?: "sheet" | "swatches";
  /** Seeded months on the swatch page (default 3). */
  swatchMonths?: number;
  /** Aborting closes the server. */
  signal?: AbortSignal;
}

const MONTH = /^\d{4}-\d{2}$/;
const yesNo = z.enum(["yes", "no", "unsure"]);
const confidence = z.enum(["sure", "likely", "unsure"]);
const SheetInputZ = z.object({
  marks: z.array(z.object({
    month: z.string().regex(MONTH),
    previous: z.string().regex(MONTH).optional(),
    confidence: confidence.optional(),
    questions: z.object({ logo: yesNo.optional(), colour: yesNo.optional(), typeface: yesNo.optional(), layout: z.enum(["layout", "photo", "unsure"]).optional() }),
    note: z.string().max(2000).optional(),
  })).max(2000),
  campaigns: z.array(z.object({ month: z.string().regex(MONTH), note: z.string().max(2000).optional() })).max(2000),
  broken: z.array(z.string().regex(MONTH)).max(2000),
});
const SwatchInputZ = z.object({
  picks: z.array(z.object({
    month: z.string().regex(MONTH),
    role: z.enum(ROLES.map((r) => r.role) as [string, ...string[]]),
    kind: z.enum(["candidate", "palette", "custom", "none", "absent"]),
    id: z.string().max(40).optional(),
    value: z.string().max(80).optional(),
    confidence: confidence.optional(),
  })).max(500),
});

/** The month of a hero the pages show, or null: anything else under the brand folder is not served. */
export function resolveAsset(urlPath: string, allowed: ReadonlySet<string>): string | null {
  const m = /^\/snapshots\/(\d{4}-\d{2})\/hero\.png$/.exec(urlPath);
  return m && allowed.has(m[1]) ? m[1] : null;
}

/** A pick from a roles file back into what the page posts, so a session resumes. */
const toRaw = (p: Pick): RawPick => ({ month: p.month, role: p.role, kind: p.kind, ...(p.id ? { id: p.id } : {}), ...(p.kind === "custom" ? { value: p.hex ?? p.family } : {}), confidence: p.confidence });

async function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  let body = "";
  for await (const chunk of req) { body += chunk; if (body.length > limit) throw Object.assign(new Error("body too large"), { status: 413 }); }
  return body;
}

/** A path as the labeller reads it: relative to the working directory when inside it. */
const shownPath = (p: string) => { const r = relative(process.cwd(), p); return r.startsWith("..") ? p : r; };

const send = (res: ServerResponse, status: number, body: string | Buffer, type = "application/json") => { res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" }); res.end(body); };

/**
 * Start the server and return the URL of the requested page. Saves go to <labelsDir>/<host>.json when absent,
 * else <host>.<labeller>.json (then .2, .3 …); a file is updated only when it is this labeller's own for the
 * same images (and, for swatches, the same candidate sets), which the page then resumes from.
 */
export async function startLabelServer(opts: LabelServerOptions): Promise<string> {
  const target = normaliseTarget(opts.host);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const labelsDir = opts.labelsDir ?? join("eval", "labels");
  const rolesDir = opts.rolesDir ?? join("eval", "roles");
  const labeller = safeLabeller(opts.labeller ?? userInfo().username);

  const ok = await listOkMonths(store.root);
  if (!ok.length) throw new Error(`no ok months with a hero.png under ${join(store.root, "snapshots")}; run brandlore ingest ${target.host} first`);
  const digests = new Map(await Promise.all(ok.map(async (m) => [m.month, await fileDigest(m.heroPath)] as const)));
  const months = ok.map((m) => m.month);

  // Contact sheet: every ok month.
  const sheetImages = { hash: imageSetHash(months.map((month) => ({ month, digest: digests.get(month)! }))), count: months.length };
  const sheetOwned = (f: Record<string, unknown>) => f.labeller === labeller && f.method === SHEET_METHOD && (f.imageSet as { hash?: string } | undefined)?.hash === sheetImages.hash;
  const sheetStart = await chooseOutputPath(labelsDir, target.host, labeller, sheetOwned);
  // Rendered per request from the own file as it is now, so a reload after a save shows the saved answers and the
  // next save cannot replace them with an empty page.
  const sheetHtml = async () => {
    const at = await chooseOutputPath(labelsDir, target.host, labeller, sheetOwned);
    return renderContactSheet({ host: target.host, months: months.map((month) => ({ month, src: heroSrc(month) })), prefill: (at.existing?.input as SheetInput | undefined) ?? null, savePath: "/sheet", savesTo: shownPath(at.path) });
  };

  // Swatches: seeded months among those our extractor read, so the pick never depends on which paid runs exist.
  const brandsByMonth = new Map(await Promise.all(months.map(async (m) => [m, await loadBrands((p, mo) => store.extractPath(p, mo), m)] as const)));
  const pool = months.filter((m) => brandsByMonth.get(m)!.some((b) => b.provider === "brandlore"));
  const swatchMonths = pickSwatchMonths(pool, opts.swatchMonths ?? 3, target.host);
  const sets: MonthSet[] = swatchMonths.map((m) => buildMonthSet(target.host, m, heroSrc(m), brandsByMonth.get(m)!));
  const swatchImages = { hash: imageSetHash(swatchMonths.map((month) => ({ month, digest: digests.get(month)! }))), count: swatchMonths.length };
  const shownHash = jsonHash(toPublic(sets));
  const rolesOwned = (f: Record<string, unknown>) => f.labeller === labeller && f.method === SWATCH_METHOD && (f.imageSet as { hash?: string } | undefined)?.hash === swatchImages.hash && f.shownHash === shownHash;
  const rolesStart = sets.length ? await chooseOutputPath(rolesDir, target.host, labeller, rolesOwned) : null;
  const swatchHtml = async () => {
    if (!sets.length) return noSwatches;
    const at = await chooseOutputPath(rolesDir, target.host, labeller, rolesOwned);
    return renderSwatches({ host: target.host, sets, prefill: ((at.existing?.picks as Pick[] | undefined) ?? []).map(toRaw), savePath: "/swatches", savesTo: shownPath(at.path) });
  };
  const noSwatches = `<!doctype html><meta charset="utf-8"><title>${escHtml(target.host)} · swatches</title><p>No month of ${escHtml(target.host)} has an ok extraction yet; run brandlore extract first.</p>`;

  const allowed = new Set(months);
  const index = `<!doctype html><meta charset="utf-8"><title>${escHtml(target.host)} · labelling</title><style>body{font:15px/1.5 system-ui,sans-serif;margin:40px;background:#0b0b0c;color:#e8e8ea}a{color:#9ab4ff}</style><h1>${escHtml(target.host)}</h1><p>Labeller: ${escHtml(labeller)}</p><ul><li><a href="/sheet">Contact sheet</a> (${months.length} months)</li><li><a href="/swatches">Swatches</a> (${sets.length} months)</li></ul>`;

  // One write at a time, so two quick saves cannot race for a file name.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };

  let port = 0;
  const own = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const server = createServer(async (req, res) => {
    try {
      // DNS rebinding and cross-site posts: only this server's own host and origin are answered.
      if (!own().has(req.headers.host ?? "")) return send(res, 421, JSON.stringify({ error: "wrong host" }));
      const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
      if (req.method === "POST") {
        const origin = req.headers.origin;
        if (origin && !own().has(origin.replace(/^http:\/\//, ""))) return send(res, 403, JSON.stringify({ error: "cross-origin" }));
        if (!/^application\/json\b/.test(req.headers["content-type"] ?? "")) return send(res, 415, JSON.stringify({ error: "send application/json" }));
        const body = JSON.parse(await readBody(req)) as unknown;
        if (path === "/sheet") {
          const input = SheetInputZ.parse(body) as SheetInput;
          const file = buildLabelFile(input, { host: target.host, months, labeller, imageSet: sheetImages, labelledAt: today() });
          const saved = await serial(() => saveLabelJson(labelsDir, target.host, labeller, sheetOwned, file));
          log.info(`labels: ${file.rebrands.length} boundaries, ${file.notRebrands.length} negatives, ${file.unresolved.length} unresolved → ${saved}`);
          return send(res, 200, JSON.stringify({ path: shownPath(saved), derived: Object.fromEntries(file.rebrands.map((r) => [r.month, r.derived])) }));
        }
        if (path === "/swatches" && sets.length) {
          const { picks } = SwatchInputZ.parse(body) as { picks: RawPick[] };
          const file = buildRolesFile(picks, { host: target.host, labeller, sets, imageSet: swatchImages, shownHash, labelledAt: today() });
          const saved = await serial(() => saveLabelJson(rolesDir, target.host, labeller, rolesOwned, file));
          log.info(`roles: ${file.picks.length} picks → ${saved}`);
          return send(res, 200, JSON.stringify({ path: shownPath(saved) }));
        }
        return send(res, 404, JSON.stringify({ error: "not found" }));
      }
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, JSON.stringify({ error: "method" }));
      if (path === "/") return send(res, 200, index, "text/html; charset=utf-8");
      if (path === "/sheet") return send(res, 200, await serial(sheetHtml), "text/html; charset=utf-8");
      if (path === "/swatches") return send(res, 200, await serial(swatchHtml), "text/html; charset=utf-8");
      const month = resolveAsset(path, allowed);
      if (month) return send(res, 200, await readFile(join(store.monthDir(month), "hero.png")), "image/png");
      return send(res, 404, JSON.stringify({ error: "not found" }));
    } catch (e) {
      const status = (e as { status?: number }).status ?? (e instanceof SyntaxError || e instanceof URIError || e instanceof z.ZodError || (e instanceof Error && /not on this page|was not shown|does not parse|is empty|cannot be marked|has no palette/.test(e.message)) ? 400 : 500);
      if (status === 500) log.warn(`label server: ${(e as Error).message}`);
      if (!res.headersSent) send(res, status, JSON.stringify({ error: e instanceof z.ZodError ? "invalid labels" : (e as Error).message }));
    }
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(opts.port ?? 0, "127.0.0.1", () => resolve()); });
  const addr = server.address();
  port = typeof addr === "object" && addr ? addr.port : 0;
  opts.signal?.addEventListener("abort", () => server.close(), { once: true });
  log.info(`labelling ${target.host} as ${labeller}: ${months.length} months on the sheet → ${basename(sheetStart.path)}${sheetStart.existing ? " (resuming)" : ""}; ${sets.length} swatch months → ${rolesStart ? basename(rolesStart.path) : "none"}${rolesStart?.existing ? " (resuming)" : ""}`);
  return `http://127.0.0.1:${port}/${opts.page ?? "sheet"}`;
}
