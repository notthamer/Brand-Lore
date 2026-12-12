/**
 * Survival spans (pre-registered, DECISIONS 2026-10-31): what each era kept, chained era to era.
 * - A shade is a cluster of one pool's role colours within the representative cluster radius; it counts for an era
 *   when present in at least a third of that era's ok token months.
 * - Shades of consecutive eras link within ΔE_OK 0.08. Hue guard: a link is refused when the candidate's hue is more
 *   than 15° from the chain's first shade and both have chroma 0.04 or more (provisional: motivated by one
 *   development brand); a track the guard changed is marked provisional.
 * - Pools: primary, cta and accent chain together as the brand pool; surface and text are tracked apart and carry
 *   the neutral flag. Heading faces chain on the font file's family when the file names one (not only weight or
 *   style words, not an icon or emoji font), else the family key; hashed build names never chain.
 * - An heirloom reaches the last era and spans at least two eras (kept across a change). The headline is the longest
 *   chromatic heirloom; a neutral headlines only when no chromatic chain exists at all. Logo spans are not in v0.
 */
import { converter, parse } from "culori";
import { chroma, deltaE, isNeutral, type BrandSystem } from "../extract/schema.js";
import { CLUSTER_DELTA_E } from "../detect/eras.js";
import { faceChainKey, faceRecord } from "./months.js";
import type { SurvivalTrackT } from "./schema.js";

export const SURVIVAL = {
  /** ΔE_OK between shades of consecutive eras that still continues a chain. */
  linkDeltaE: 0.08,
  /** Share of an era's ok token months a shade must be present in to count for the era. */
  presenceShare: 1 / 3,
  /** Largest hue distance from the chain's first shade, degrees, when both sides are chromatic. */
  hueGuardDeg: 15,
  /** Chroma at or above which a colour has a hue worth guarding (the neutral line). */
  hueGuardChroma: 0.04,
} as const;

export const POOLS = { brand: ["primary", "cta", "accent"], surface: ["surface"], text: ["text"] } as const;
type Pool = keyof typeof POOLS;

export interface SurvivalEra { start: string; months: string[] }

interface Shade { hex: string; from: string; to: string; roles: Map<string, number>; era: number }

const toOklch = converter("oklch");
const hueOf = (hex: string) => { const c = parse(hex); const h = c ? toOklch(c)?.h : undefined; return typeof h === "number" && Number.isFinite(h) ? h : null; };
export function hueDistance(a: string, b: string): number | null {
  const ha = hueOf(a), hb = hueOf(b);
  if (ha === null || hb === null) return null;
  const d = Math.abs(ha - hb) % 360;
  return d > 180 ? 360 - d : d;
}

/** Does the hue guard refuse linking `candidate` to a chain that began at `first`? */
export function hueGuardRefuses(first: string, candidate: string): boolean {
  if (chroma(first) < SURVIVAL.hueGuardChroma || chroma(candidate) < SURVIVAL.hueGuardChroma) return false;
  const d = hueDistance(first, candidate);
  return d !== null && d > SURVIVAL.hueGuardDeg;
}

/** The shades of one pool that count for one era. */
export function eraShades(months: string[], series: ReadonlyMap<string, BrandSystem>, roles: readonly string[], era: number): Shade[] {
  const clusters: { hex: string; months: string[]; roles: Map<string, number> }[] = [];
  let n = 0;
  for (const m of [...months].sort()) {
    const b = series.get(m);
    if (!b) continue;
    n++;
    const seen = new Set<object>();
    for (const role of roles) {
      const v = (b.colors as unknown as Record<string, string | undefined>)[role];
      if (!v || !/^#[0-9A-Fa-f]{6}$/.test(v)) continue;
      let c = clusters.find((x) => deltaE(x.hex, v) <= CLUSTER_DELTA_E);
      if (!c) { c = { hex: v.toUpperCase(), months: [], roles: new Map() }; clusters.push(c); }
      c.roles.set(role, (c.roles.get(role) ?? 0) + 1);
      if (!seen.has(c)) { seen.add(c); c.months.push(m); }
    }
  }
  return clusters.filter((c) => n > 0 && c.months.length >= n * SURVIVAL.presenceShare)
    .map((c) => ({ hex: c.hex, from: c.months[0], to: c.months[c.months.length - 1], roles: c.roles, era }));
}

interface Chain { pool: Pool; shades: Shade[]; eras: number[]; provisional: boolean }

/** Link the per-era shades into chains, era by era; each shade continues at most one chain. */
export function chainShades(perEra: Shade[][], pool: Pool): Chain[] {
  const chains: Chain[] = [];
  for (let i = 0; i < perEra.length; i++) {
    const used = new Set<Shade>();
    const alive = chains.filter((c) => c.eras[c.eras.length - 1] === i - 1);
    const blocked = new Set<Shade>();
    for (const chain of alive) {
      const last = chain.shades[chain.shades.length - 1];
      const first = chain.shades[0];
      const near = perEra[i].filter((s) => !used.has(s) && deltaE(last.hex, s.hex) <= SURVIVAL.linkDeltaE);
      const allowed = near.filter((s) => !hueGuardRefuses(first.hex, s.hex));
      if (allowed.length < near.length) { chain.provisional = true; for (const s of near) if (!allowed.includes(s)) blocked.add(s); }
      const pick = allowed.sort((a, b) => deltaE(last.hex, a.hex) - deltaE(last.hex, b.hex))[0];
      if (pick) { chain.shades.push(pick); chain.eras.push(i); used.add(pick); blocked.delete(pick); }
    }
    for (const s of perEra[i]) if (!used.has(s)) chains.push({ pool, shades: [s], eras: [i], provisional: blocked.has(s) });
  }
  return chains;
}

const hexSlug = (hex: string) => hex.replace("#", "").toLowerCase();

/** Kept across a change and still here: the chain reaches the last era and spans at least two eras. A colour first seen in the last era is new, not an heirloom. */
export const isHeirloom = (chainEras: readonly number[], lastEra: number) => chainEras.length >= 2 && chainEras[chainEras.length - 1] === lastEra;

/** Consecutive eras holding the same shade read as one run; a different hex, however close, stays its own shade. */
function mergeShades(shades: Shade[]): SurvivalTrackT["shades"] {
  const out: SurvivalTrackT["shades"] = [];
  for (const s of shades) {
    const last = out[out.length - 1];
    if (last && last.hex === s.hex) last.to = s.to;
    else out.push({ hex: s.hex, from: s.from, to: s.to });
  }
  return out;
}

/** Colour and face tracks across the eras, with the heirloom and headline flags set. */
export function survivalTracks(eras: SurvivalEra[], series: ReadonlyMap<string, BrandSystem>): SurvivalTrackT[] {
  const of = eras.length;
  const lastEra = of - 1;
  const tracks: SurvivalTrackT[] = [];
  const ids = new Set<string>();
  const uniqueId = (base: string, since: string) => { let id = base; if (ids.has(id)) id = `${base}-${since}`; ids.add(id); return id; };
  for (const pool of Object.keys(POOLS) as Pool[]) {
    const perEra = eras.map((e, i) => eraShades(e.months, series, POOLS[pool], i));
    for (const chain of chainShades(perEra, pool)) {
      const roleCounts = new Map<string, number>();
      for (const s of chain.shades) for (const [r, n] of s.roles) roleCounts.set(r, (roleCounts.get(r) ?? 0) + n);
      const roles = [...roleCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([r]) => r);
      const since = chain.shades[0].from;
      tracks.push({
        trackId: uniqueId(`t:colour:${pool}-${hexSlug(chain.shades[0].hex)}`, since),
        kind: "colour",
        role: roles[0] ?? POOLS[pool][0],
        roles,
        pool,
        shades: mergeShades(chain.shades),
        since,
        until: chain.shades[chain.shades.length - 1].to,
        eras: { n: chain.eras.length, of },
        eraStarts: chain.eras.map((i) => eras[i].start),
        neutral: pool !== "brand" || chain.shades.every((s) => isNeutral(s.hex)),
        alias: null,
        heirloom: isHeirloom(chain.eras, lastEra),
        headline: false,
        provisional: chain.provisional,
      });
    }
  }
  // Heading faces: a key counts for an era when it holds a third of the era's months; hashed names never chain.
  const faceChains: { key: string; display: string; basis: "file" | "name"; eras: number[]; from: string; to: string }[] = [];
  eras.forEach((e, i) => {
    const counts = new Map<string, { n: number; basis: "file" | "name"; display: string; from: string; to: string }>();
    let n = 0;
    for (const m of [...e.months].sort()) {
      const b = series.get(m);
      if (!b) continue;
      n++;
      const k = faceChainKey(b, "heading");
      if (!k.resolved) continue;
      const c = counts.get(k.key);
      if (c) { c.n++; c.to = m; } else counts.set(k.key, { n: 1, basis: k.basis, display: faceRecord(b, "heading").displayName, from: m, to: m });
    }
    for (const [key, c] of counts) {
      if (c.n < n * SURVIVAL.presenceShare) continue;
      const chain = faceChains.find((f) => f.key === key && f.eras[f.eras.length - 1] === i - 1);
      if (chain) { chain.eras.push(i); chain.to = c.to; } else faceChains.push({ key, display: c.display, basis: c.basis, eras: [i], from: c.from, to: c.to });
    }
  });
  for (const f of faceChains) {
    tracks.push({
      trackId: uniqueId(`t:face:heading-${f.key.replace(/[^a-z0-9]+/g, "-")}`, f.from),
      kind: "face", role: "heading", roles: ["heading"], pool: "heading", shades: [],
      face: { key: f.key, displayName: f.display, basis: f.basis },
      since: f.from, until: f.to, eras: { n: f.eras.length, of }, eraStarts: f.eras.map((i) => eras[i].start),
      neutral: false, alias: null, heirloom: isHeirloom(f.eras, lastEra), headline: false, provisional: false,
    });
  }
  // Alias: a later colour track holding the same colour as an earlier one in a shared era (navy text and navy accent).
  const colour = tracks.filter((t) => t.kind === "colour");
  colour.forEach((t, i) => {
    const other = colour.slice(0, i).find((u) => u.eraStarts.some((s) => t.eraStarts.includes(s)) && deltaE(u.shades[0].hex, t.shades[0].hex) <= CLUSTER_DELTA_E);
    if (other) t.alias = other.trackId;
  });
  const rank = (a: SurvivalTrackT, b: SurvivalTrackT) => b.eras.n - a.eras.n || a.since.localeCompare(b.since) || a.trackId.localeCompare(b.trackId);
  const chromatic = colour.filter((t) => !t.neutral && !t.alias);
  const pick = chromatic.length ? chromatic.filter((t) => t.heirloom).sort(rank)[0] : colour.filter((t) => t.heirloom && !t.alias).sort(rank)[0];
  if (pick) pick.headline = true;
  return tracks;
}
