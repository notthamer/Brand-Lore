import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Cost } from "./schema.js";

export interface LedgerRow {
  runs: number;
  reused: number;
  failed: number;
  credits: number;
  usd: number;
  inputTokens: number;
  outputTokens: number;
  msSamples: number[];
}
export interface Ledger { providers: Record<string, LedgerRow>; updatedAt: string }

const empty = (): LedgerRow => ({ runs: 0, reused: 0, failed: 0, credits: 0, usd: 0, inputTokens: 0, outputTokens: 0, msSamples: [] });

export async function readLedger(path: string): Promise<Ledger> {
  try { return JSON.parse(await readFile(path, "utf8")) as Ledger; } catch { return { providers: {}, updatedAt: new Date().toISOString() }; }
}

export function recordRun(ledger: Ledger, provider: string, cost: Cost, ms: number): void {
  const row = (ledger.providers[provider] ??= empty());
  row.runs++;
  row.credits += cost.credits ?? 0;
  row.usd = +(row.usd + (cost.usd ?? 0)).toFixed(4);
  row.inputTokens += cost.inputTokens ?? 0;
  row.outputTokens += cost.outputTokens ?? 0;
  row.msSamples.push(ms);
  if (row.msSamples.length > 500) row.msSamples.splice(0, row.msSamples.length - 500);
}
/** Spend that is not a provider run, such as a restyle of a cached month (#8): dollars and tokens, no run counted. */
export function recordSpend(ledger: Ledger, provider: string, cost: Cost): void {
  const row = (ledger.providers[provider] ??= empty());
  row.credits += cost.credits ?? 0;
  row.usd = +(row.usd + (cost.usd ?? 0)).toFixed(4);
  row.inputTokens += cost.inputTokens ?? 0;
  row.outputTokens += cost.outputTokens ?? 0;
}
export function recordReused(ledger: Ledger, provider: string): void { (ledger.providers[provider] ??= empty()).reused++; }
export function recordFailed(ledger: Ledger, provider: string, ms: number): void { const r = (ledger.providers[provider] ??= empty()); r.failed++; r.msSamples.push(ms); }

export async function writeLedger(path: string, ledger: Ledger): Promise<void> {
  ledger.updatedAt = new Date().toISOString();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(ledger, null, 2));
}

export const emptyLedger = (): Ledger => ({ providers: {}, updatedAt: new Date().toISOString() });

/**
 * Add one run's rows onto the ledger as it is on disk right now. Runs record into a private delta
 * ledger and merge at the end, so two overlapping runs (ours and Taste's) never clobber each other.
 */
export async function mergeLedger(path: string, delta: Ledger): Promise<Ledger> {
  const fresh = await readLedger(path);
  for (const [name, d] of Object.entries(delta.providers)) {
    const row = (fresh.providers[name] ??= empty());
    row.runs += d.runs; row.reused += d.reused; row.failed += d.failed;
    row.credits += d.credits; row.usd = +(row.usd + d.usd).toFixed(4);
    row.inputTokens += d.inputTokens; row.outputTokens += d.outputTokens;
    row.msSamples.push(...d.msSamples);
    if (row.msSamples.length > 500) row.msSamples.splice(0, row.msSamples.length - 500);
  }
  await writeLedger(path, fresh);
  return fresh;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function formatLedger(ledger: Ledger): string[] {
  const lines = ["provider   runs reused failed  credits      usd   median/run   total"];
  for (const [name, r] of Object.entries(ledger.providers)) {
    const med = median(r.msSamples);
    const total = r.msSamples.reduce((a, b) => a + b, 0);
    lines.push(`${name.padEnd(10)} ${String(r.runs).padStart(4)} ${String(r.reused).padStart(6)} ${String(r.failed).padStart(6)}  ${String(r.credits).padStart(7)}  ${("$" + r.usd.toFixed(2)).padStart(7)}   ${(med === null ? "-" : `${(med / 1000).toFixed(0)}s`).padStart(10)}   ${(total / 60000).toFixed(1)} min`);
  }
  return lines;
}
