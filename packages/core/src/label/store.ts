/**
 * Where blind labels land and how they are written. Two rules: a write is atomic (temporary file, then rename),
 * and an existing label file is never replaced unless it is this labeller's own file for the same image set.
 * Anything else (a hand-made file, another labeller's, an older image set, a file that does not parse) is left
 * alone and the labels go to the next free name, so two labellers can be compared side by side.
 */
import { createHash, randomBytes } from "node:crypto";
import { link, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export interface WriteIo { writeFile: typeof writeFile; rename: typeof rename; link: typeof link; unlink: typeof unlink; mkdir: typeof mkdir }
const defaultIo: WriteIo = { writeFile, rename, link, unlink, mkdir };

/**
 * Write a file so no reader ever sees half of it: the bytes go to a temporary file next to the target, which is
 * then renamed over it in one step. exclusive: hard-link the temporary file instead, which fails with EEXIST when
 * the target exists, so a create never replaces a file another writer made in the meantime. io is for tests.
 */
export async function atomicWrite(path: string, data: string, opts: { exclusive?: boolean; io?: Partial<WriteIo> } = {}): Promise<void> {
  const io: WriteIo = { ...defaultIo, ...opts.io };
  await io.mkdir(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    await io.writeFile(tmp, data);
    if (opts.exclusive) await io.link(tmp, path);
    else await io.rename(tmp, path);
  } catch (e) {
    await io.unlink(tmp).catch(() => {});
    throw e;
  }
  if (opts.exclusive) await io.unlink(tmp).catch(() => {});
}

/** A labeller name safe inside a file name: lowercase letters, digits, dash and underscore. */
export function safeLabeller(name: string): string {
  const s = name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  if (!s) throw new Error(`labeller name "${name}" has no usable characters; pass --labeller <name>`);
  return s;
}

/** What a probe found at a path: absent, a parsed JSON object, or something that exists but is not one. */
export type Existing = { state: "absent" } | { state: "json"; value: Record<string, unknown> } | { state: "unreadable" };
export type Probe = (path: string) => Promise<Existing>;

export const probeFile: Probe = async (path) => {
  let text: string;
  try { text = await readFile(path, "utf8"); } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? { state: "absent" } : { state: "unreadable" }; }
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? { state: "json", value: value as Record<string, unknown> } : { state: "unreadable" };
  } catch { return { state: "unreadable" }; }
};

/** The names tried, in order: <host>.json, <host>.<labeller>.json, then <host>.<labeller>.2.json and up. */
export function candidatePaths(dir: string, host: string, labeller: string, max = 99): string[] {
  const out = [join(dir, `${host}.json`), join(dir, `${host}.${labeller}.json`)];
  for (let n = 2; n <= max; n++) out.push(join(dir, `${host}.${labeller}.${n}.json`));
  return out;
}

/**
 * The first candidate that is absent or already this labeller's own file (owned decides, from the parsed file).
 * existing is the own file's contents when it is one, so the page can resume where the labeller stopped.
 */
export async function chooseOutputPath(dir: string, host: string, labeller: string, owned: (file: Record<string, unknown>) => boolean, probe: Probe = probeFile): Promise<{ path: string; existing: Record<string, unknown> | null }> {
  for (const path of candidatePaths(dir, host, labeller)) {
    const found = await probe(path);
    if (found.state === "absent") return { path, existing: null };
    if (found.state === "json" && owned(found.value)) return { path, existing: found.value };
  }
  throw new Error(`no free label file name for ${host} and ${labeller} under ${dir}`);
}

/**
 * Save a label file under the first free or own name. A new name is created exclusively; if another writer took
 * it between the probe and the write, the next name is tried.
 */
export async function saveLabelJson(dir: string, host: string, labeller: string, owned: (file: Record<string, unknown>) => boolean, data: unknown, probe: Probe = probeFile): Promise<string> {
  const text = JSON.stringify(data, null, 2) + "\n";
  for (let attempt = 0; attempt < 5; attempt++) {
    const { path, existing } = await chooseOutputPath(dir, host, labeller, owned, probe);
    try {
      await atomicWrite(path, text, { exclusive: !existing });
      return path;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  throw new Error(`could not claim a label file name for ${host} under ${dir}`);
}

/** sha256 of a file's bytes, hex. */
export async function fileDigest(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

/**
 * One hash for the screenshots a labeller saw: month and image digest per line, sorted by month. A label file
 * carries it, so labels are tied to the exact images and a re-capture is a different image set.
 */
export function imageSetHash(images: { month: string; digest: string }[]): string {
  const lines = [...images].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0)).map((i) => `${i.month}:${i.digest}`);
  return `sha256:${createHash("sha256").update(lines.join("\n")).digest("hex")}`;
}

/** sha256 of any JSON value, for the candidate sets a swatch page showed. */
export function jsonHash(value: unknown): string {
  return `sha256:${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
}

/** Today as YYYY-MM-DD, the labelledAt the existing label files use. */
export const today = () => new Date().toISOString().slice(0, 10);

/** JSON safe inside a <script type="application/json">: no "<", no line or paragraph separators. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
