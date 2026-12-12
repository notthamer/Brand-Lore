/**
 * The domain's registration record from RDAP, through the rdap.org bootstrap (it redirects to the registry's own
 * service). A registration later than the archive's first capture means the domain was dropped and registered
 * again. Recorded as a note beside the content methods' answer, never used to move it. Cached, paced.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pacedFetch } from "../util/pace.js";
import { registrableDomain } from "../util/slug.js";

export interface RdapRecord {
  domain: string;
  /** ISO dates of the record's events, when present. */
  registration?: string;
  expiration?: string;
  lastChanged?: string;
  /** The service that answered (after the bootstrap's redirect). */
  source?: string;
  fetchedAt: string;
  /** Lookups this cost (one) and their wall time. */
  requests: number;
  ms: number;
  error?: string;
}

interface RdapEvent { eventAction?: string; eventDate?: string }

/** Registration, expiration and last-changed dates from an RDAP domain object. */
export function parseRdap(json: unknown): Pick<RdapRecord, "registration" | "expiration" | "lastChanged"> {
  const events = (json as { events?: RdapEvent[] } | null)?.events;
  if (!Array.isArray(events)) return {};
  const at = (action: string) => events.find((e) => e.eventAction?.toLowerCase() === action && typeof e.eventDate === "string")?.eventDate;
  const out: Pick<RdapRecord, "registration" | "expiration" | "lastChanged"> = {};
  const registration = at("registration"), expiration = at("expiration"), lastChanged = at("last changed");
  if (registration) out.registration = registration;
  if (expiration) out.expiration = expiration;
  if (lastChanged) out.lastChanged = lastChanged;
  return out;
}

/** The note the content methods carry: registered after the first capture means dropped and re-registered. */
export function registrationNote(rec: Pick<RdapRecord, "registration"> | null, firstCaptureTs: string | undefined): string | undefined {
  if (!rec?.registration || !firstCaptureTs) return undefined;
  const reg = rec.registration.slice(0, 10).replace(/-/g, "");
  if (reg.length !== 8) return undefined;
  return reg > firstCaptureTs.slice(0, 8)
    ? `registered ${rec.registration.slice(0, 10)}, after the first capture (${firstCaptureTs.slice(0, 8)}): dropped and re-registered`
    : `registered ${rec.registration.slice(0, 10)}, before the first capture`;
}

export type RdapFetcher = (url: string) => Promise<Response>;

/** rdap.org answers 403 to a request without a named user agent (Node's default); measured 2026-11-01. */
export const RDAP_HEADERS = { accept: "application/rdap+json, application/json", "user-agent": "brandlore/0.1 (brand-start comparison)" } as const;

export async function loadRdap(opts: { host: string; dir: string; refresh?: boolean; fetcher?: RdapFetcher }): Promise<RdapRecord> {
  const path = join(opts.dir, "rdap.json");
  if (!opts.refresh) {
    try {
      const cached = JSON.parse(await readFile(path, "utf8")) as RdapRecord;
      if (!cached.error) return cached;
    } catch { /* not cached */ }
  }
  const domain = registrableDomain(opts.host);
  const fetcher = opts.fetcher ?? ((url: string) => pacedFetch(url, { redirect: "follow", timeoutMs: 20_000, headers: { ...RDAP_HEADERS } }));
  const t0 = Date.now();
  let rec: RdapRecord;
  try {
    const res = await fetcher(`https://rdap.org/domain/${domain}`);
    if (!res.ok) throw new Error(`RDAP ${res.status}`);
    rec = { domain, ...parseRdap(await res.json()), source: res.url || undefined, fetchedAt: new Date().toISOString(), requests: 1, ms: Date.now() - t0 };
  } catch (err) {
    rec = { domain, fetchedAt: new Date().toISOString(), requests: 1, ms: Date.now() - t0, error: (err as Error).message.split("\n")[0] };
  }
  await mkdir(opts.dir, { recursive: true });
  await writeFile(path, JSON.stringify(rec, null, 2));
  return rec;
}
