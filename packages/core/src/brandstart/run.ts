/**
 * Run brand-start methods for one domain. Outputs go only under <out>/<host>/brandstart/: captures.json,
 * pages.json (raw reads by row), rdap.json, history.json (identity's own index query), judge/, and one
 * <method>.json per method. A finished result is reused; a partial one (transient archive trouble) is run again.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import type { Fetcher } from "../ingest/precheck.js";
import { log } from "../util/log.js";
import { Breaker } from "../util/pace.js";
import { normaliseTarget } from "../util/slug.js";
import { loadAllCaptures, type CaptureSet } from "./captures.js";
import { defaultClient, type ClientFactory } from "./judge.js";
import { METHODS, RESULT_VERSIONS, runMethod, type BrandStartResult, type MethodId } from "./methods.js";
import { loadRdap, type RdapRecord } from "./rdap.js";
import { PageReader, type Reader } from "./search.js";

export const brandStartDir = (out: string, host: string) => join(out, host, "brandstart");
export const resultPath = (dir: string, method: MethodId) => join(dir, `${method}.json`);

export function parseMethods(value: string | undefined): MethodId[] {
  if (!value || value === "all") return [...METHODS];
  const list = value.split(",").map((s) => s.trim()).filter(Boolean);
  for (const m of list) if (!(METHODS as readonly string[]).includes(m)) throw new Error(`unknown method ${m}; one of ${METHODS.join(", ")} or all`);
  return list as MethodId[];
}

export async function readResult(dir: string, method: MethodId): Promise<BrandStartResult | null> {
  try {
    const r = JSON.parse(await readFile(resultPath(dir, method), "utf8")) as BrandStartResult;
    return r.method === method && r.version === RESULT_VERSIONS[method] ? r : null;
  } catch {
    return null;
  }
}

export interface DomainRun { host: string; dir: string; results: BrandStartResult[]; failures: { method: MethodId; error: string }[] }

export async function runBrandStart(opts: {
  url: string; methods: MethodId[]; out: string; refresh?: boolean;
  client?: ClientFactory; identityClient?: Anthropic; fetcher?: Fetcher;
}): Promise<DomainRun> {
  const { host, url } = normaliseTarget(opts.url);
  const dir = brandStartDir(opts.out, host);
  await mkdir(dir, { recursive: true });
  let captures: Promise<CaptureSet> | undefined;
  let reader: Reader | undefined;
  let rdap: Promise<RdapRecord> | undefined;
  const breaker = new Breaker();
  const ctx = {
    host, url, dir, client: opts.client ?? defaultClient, identityClient: opts.identityClient,
    captures: () => (captures ??= loadAllCaptures({ host, dir, refresh: opts.refresh })),
    reader: async () => (reader ??= new PageReader({ host, cachePath: join(dir, "pages.json"), fetcher: opts.fetcher, breaker })),
    rdap: () => (rdap ??= loadRdap({ host, dir, refresh: opts.refresh })),
  };
  const out: DomainRun = { host, dir, results: [], failures: [] };
  for (const method of opts.methods) {
    const cached = opts.refresh ? null : await readResult(dir, method);
    if (cached && !cached.partial) { out.results.push(cached); continue; }
    try {
      log.info(`${host}: ${method}`);
      const r = await runMethod(method, ctx);
      await writeFile(resultPath(dir, method), JSON.stringify(r, null, 2));
      out.results.push(r);
      log.info(`${host}: ${method} → ${r.incomplete ? `incomplete (${r.incomplete})` : r.startMonth ?? "none"}${r.previousOwner ? " (previous owner)" : ""}${r.servesItselfTs ? `, serves itself ${r.servesItselfTs.slice(0, 6)}` : ""}; ${r.archiveRequests} archive requests, $${r.usd.toFixed(4)}${r.partial ? ", partial" : ""}`);
    } catch (err) {
      const error = (err as Error).message.split("\n")[0];
      log.warn(`${host}: ${method} failed: ${error}`);
      out.failures.push({ method, error });
      // An archive that stopped answering fails the domain's remaining methods quickly instead of pausing for each.
      if (/archive unreachable/.test(error)) {
        for (const m of opts.methods.slice(opts.methods.indexOf(method) + 1)) out.failures.push({ method: m, error });
        break;
      }
    }
  }
  return out;
}

export function formatResults(run: DomainRun): string[] {
  const lines = [`${run.host}`];
  for (const r of run.results) {
    if (r.incomplete) { lines.push(`  ${r.method.padEnd(9)} incomplete: ${r.incomplete} (run again later)`); continue; }
    lines.push(`  ${r.method.padEnd(9)} start ${r.startMonth ?? "none"}  previous owner ${r.previousOwner ?? "?"}${r.servesItselfTs ? `  serves itself ${r.servesItselfTs.slice(0, 4)}-${r.servesItselfTs.slice(4, 6)}` : ""}  ${r.archiveRequests} archive + ${r.rdapRequests} rdap requests, $${r.usd.toFixed(4)}, ${(r.ms / 1000).toFixed(0)} s${r.partial ? "  (partial)" : ""}`);
  }
  for (const f of run.failures) lines.push(`  ${f.method.padEnd(9)} failed: ${f.error}`);
  return lines;
}
