import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log.js";

/**
 * Per-host pacing. The Wayback Machine publishes no rate limit; measured on 2026-10-29/30: bursts of about
 * fifteen page loads get connections refused, a steady request per second does not, IPv6 fails outright.
 */
export const PACE_MS: Record<string, number> = {
  "web.archive.org": 1000,
  render: 2000,
  /** The RDAP bootstrap, which redirects to the registry's own service. */
  "rdap.org": 1000,
};

const sent = new Map<string, number>();
/** Requests pacedFetch has sent to a host in this process; the brand-start bench reads differences for its cost columns. */
export function requestCount(host: string): number {
  return sent.get(host) ?? 0;
}

const last = new Map<string, number>();
const queues = new Map<string, Promise<void>>();

/** Wait until the host's minimum interval since its previous request has passed. Serialised per host. */
export function pace(key: string, intervalMs?: number): Promise<void> {
  const interval = intervalMs ?? PACE_MS[key] ?? 0;
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(async () => {
    const wait = (last.get(key) ?? 0) + interval - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last.set(key, Date.now());
  });
  queues.set(key, next.catch(() => {}));
  return next;
}

/** Wait for the URL's host's turn and count the request: for clients other than fetch. */
export async function paceRequest(url: string): Promise<void> {
  const host = new URL(url).hostname;
  await pace(host);
  sent.set(host, (sent.get(host) ?? 0) + 1);
}

/** fetch with per-host pacing and a timeout. */
export async function pacedFetch(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  await paceRequest(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), init.timeoutMs ?? 30_000);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Circuit breaker for a run: after `trip` consecutive archive failures pause, after `maxPauses` pauses stop.
 * Everything is cached per month, so a stopped run resumes with the same command.
 */
export class Breaker {
  private consecutive = 0;
  private pauses = 0;
  constructor(private readonly opts = { trip: 5, pauseMs: 60_000, maxPauses: 3 }) {}
  ok(): void { this.consecutive = 0; }
  async fail(what: string): Promise<void> {
    this.consecutive++;
    if (this.consecutive < this.opts.trip) return;
    this.pauses++;
    this.consecutive = 0;
    if (this.pauses > this.opts.maxPauses) {
      throw new Error(`archive unreachable: ${this.opts.trip} failures in a row, ${this.opts.maxPauses} pauses taken (last: ${what}). Everything done so far is cached; rerun the same command later.`);
    }
    log.warn(`archive refusing requests (${what}); pausing ${this.opts.pauseMs / 1000}s (pause ${this.pauses}/${this.opts.maxPauses})`);
    await new Promise((r) => setTimeout(r, this.opts.pauseMs));
  }
}

/** One heavy run per data directory: two ingests would share the archive's throttle budget. */
export function acquireLock(dataDir: string, what: string): () => void {
  mkdirSync(dataDir, { recursive: true });
  const path = join(dataDir, ".lock");
  try {
    const { pid, what: other, at } = JSON.parse(readFileSync(path, "utf8")) as { pid: number; what: string; at: string };
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch { alive = false; }
    if (alive && pid !== process.pid) throw new Error(`another brandlore run (${other}, pid ${pid}, started ${at}) holds ${path}. Wait for it or stop it; two runs would share the archive's rate limit.`);
  } catch (err) {
    if ((err as Error).message.startsWith("another brandlore run")) throw err;
    /* no lock or unreadable: take it */
  }
  writeFileSync(path, JSON.stringify({ pid: process.pid, what, at: new Date().toISOString() }));
  const release = () => { try { const cur = JSON.parse(readFileSync(path, "utf8")) as { pid: number }; if (cur.pid === process.pid) unlinkSync(path); } catch { /* gone */ } };
  process.once("exit", release);
  process.once("SIGINT", () => { release(); process.exit(130); });
  return release;
}

/** On macOS keep the machine awake for the life of this process; a sleeping laptop stalled an overnight run. */
export function keepAwake(): void {
  if (process.platform !== "darwin") return;
  try {
    const child = spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore", detached: true });
    child.unref();
  } catch { /* caffeinate missing */ }
}
