/**
 * Seeded statistics for the benchmarks: a reproducible PRNG, the Wilson score interval for a rate, the exact
 * McNemar test for paired right/wrong cells, and a bootstrap that resamples whole groups (months) so cells of one
 * month are never treated as independent. Pure: the same seed gives the same numbers on every machine.
 */

/** A 32-bit seed from a number or a string (FNV-1a over the UTF-16 code units). */
export function seedFrom(seed: number | string): number {
  if (typeof seed === "number") return seed >>> 0;
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32: a small, fast, seeded generator of floats in [0, 1). Not for cryptography. */
export function seededRandom(seed: number | string): () => number {
  let a = seedFrom(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An integer in [0, n) from a generator. */
export function randomInt(rand: () => number, n: number): number {
  return Math.min(n - 1, Math.floor(rand() * n));
}

/** A seeded sample of k items without replacement, in the items' original order (partial Fisher-Yates over indices). */
export function seededSample<T>(items: readonly T[], k: number, seed: number | string): T[] {
  const n = items.length;
  const take = Math.max(0, Math.min(n, Math.floor(k)));
  const rand = seededRandom(seed);
  const idx = items.map((_, i) => i);
  for (let i = 0; i < take; i++) {
    const j = i + randomInt(rand, n - i);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, take).sort((a, b) => a - b).map((i) => items[i]);
}

/** z for a two-sided 95% interval. */
export const Z95 = 1.959963984540054;

export interface RateInterval { successes: number; n: number; rate: number; low: number; high: number }

/**
 * Wilson score interval for successes out of n (two-sided, default 95%). Undefined when n is 0: no cells, no
 * rate. Unlike the normal approximation it stays inside 0..1 and is sensible at 0 or n successes.
 */
export function wilson(successes: number, n: number, z = Z95): RateInterval | undefined {
  if (!(n > 0) || successes < 0 || successes > n) return undefined;
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { successes, n, rate: p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

export interface McNemarResult {
  /** Cells only the first system got right, and only the second. */
  b: number;
  c: number;
  /** Discordant pairs, b + c. */
  n: number;
  /** Exact two-sided p: twice the binomial(n, 1/2) tail at min(b, c), capped at 1; 1 when there are no discordant pairs. */
  pValue: number;
}

/** Exact McNemar test on the discordant counts of paired right/wrong cells. Computed in log space so large n does not underflow. */
export function mcnemarExact(b: number, c: number): McNemarResult {
  const n = b + c;
  if (n === 0) return { b, c, n, pValue: 1 };
  const k = Math.min(b, c);
  let logP = n * Math.log(0.5);
  let tail = Math.exp(logP);
  for (let i = 0; i < k; i++) {
    logP += Math.log((n - i) / (i + 1));
    tail += Math.exp(logP);
  }
  return { b, c, n, pValue: Math.min(1, 2 * tail) };
}

/** Linear-interpolated quantile (type 7) of an ascending array. */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface BootstrapResult {
  /** The statistic on the data as it is. */
  estimate: number;
  /** Percentile interval over the resamples. */
  low: number;
  high: number;
  iterations: number;
  /** Groups resampled per iteration (distinct keys). */
  groups: number;
  /** Resamples whose statistic was undefined or not finite (left out of the interval, counted here). */
  undefinedResamples: number;
  seed: number | string;
}

/**
 * Percentile bootstrap over a grouping key: each iteration draws as many groups as there are, with replacement,
 * and pools their items, so cells of one month move together. The statistic returns undefined when a resample has
 * nothing to measure; such resamples are counted, not used. Undefined when the data itself has no estimate.
 */
export function bootstrapByGroup<T>(
  items: readonly T[],
  key: (item: T) => string,
  statistic: (items: readonly T[]) => number | undefined,
  opts: { iterations?: number; seed: number | string; alpha?: number },
): BootstrapResult | undefined {
  const estimate = statistic(items);
  if (estimate === undefined || !Number.isFinite(estimate)) return undefined;
  const byGroup = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const list = byGroup.get(k);
    if (list) list.push(it); else byGroup.set(k, [it]);
  }
  const groups = [...byGroup.keys()].sort();
  const iterations = opts.iterations ?? 2000;
  const alpha = opts.alpha ?? 0.05;
  const rand = seededRandom(opts.seed);
  const stats: number[] = [];
  let undefinedResamples = 0;
  for (let i = 0; i < iterations; i++) {
    const sample: T[] = [];
    for (let g = 0; g < groups.length; g++) sample.push(...byGroup.get(groups[randomInt(rand, groups.length)])!);
    const s = statistic(sample);
    if (s === undefined || !Number.isFinite(s)) undefinedResamples++;
    else stats.push(s);
  }
  stats.sort((a, b) => a - b);
  return {
    estimate,
    low: stats.length ? quantile(stats, alpha / 2) : Number.NaN,
    high: stats.length ? quantile(stats, 1 - alpha / 2) : Number.NaN,
    iterations, groups: groups.length, undefinedResamples, seed: opts.seed,
  };
}
