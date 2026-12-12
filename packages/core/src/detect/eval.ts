import type { Era } from "./eras.js";

export interface Labels {
  host: string;
  /** The months the labeller actually looked at; boundaries outside it are neither caught nor false. */
  coverage?: { from?: string; to?: string };
  rebrands: { month: string; confidence?: string; note?: string }[];
  notRebrands: { month?: string; months?: string; note?: string }[];
}

export interface BrandScore {
  host: string;
  provider: string;
  labelled: number;
  caught: number;
  missed: string[];
  false: string[];
  recall: number;
  falsePerBrand: number;
  targets: { recall: boolean; falseAlarms: boolean };
}

const monthIndex = (m: string) => { const [y, mo] = m.split("-").map(Number); return y * 12 + (mo - 1); };

/** A boundary matches a label when within one snapshot step, or when the label falls inside the boundary's gap range. */
export function matches(era: Era, label: string, stepMonths: number): boolean {
  if (era.between) return monthIndex(label) >= monthIndex(era.between[0]) - stepMonths && monthIndex(label) <= monthIndex(era.between[1]) + stepMonths;
  return Math.abs(monthIndex(era.start) - monthIndex(label)) <= stepMonths;
}

export function scoreBrand(host: string, provider: string, eras: Era[], labels: Labels, stepMonths: number): BrandScore {
  const cov = labels.coverage ?? {};
  const covered = (e: Era) => (!cov.from || (e.between ? e.between[1] : e.start) >= cov.from) && (!cov.to || e.start <= cov.to);
  const boundaries = eras.slice(1).filter(covered); // the first era has no opening boundary; unlabelled months do not count either way
  const firstMonth = eras[0]?.start;
  // A rebrand at or before the first snapshot has no "before" to compare against and is not counted.
  const inRange = labels.rebrands.filter((r) => !firstMonth || monthIndex(r.month) > monthIndex(firstMonth));
  const caught: string[] = [];
  const missed: string[] = [];
  for (const r of inRange) (boundaries.some((e) => matches(e, r.month, stepMonths)) ? caught : missed).push(r.month);
  const negatives = labels.notRebrands.map((n) => n.month).filter((m): m is string => Boolean(m));
  const unexplained = boundaries.filter((e) => !inRange.some((r) => matches(e, r.month, stepMonths)));
  const falseMonths = unexplained.map((e) => (e.between ? `${e.between[0]}..${e.between[1]}` : e.start));
  // A labelled negative that became a boundary is a false alarm even if that boundary also sits near a real
  // rebrand; but one boundary is one false alarm, however many labels it touches.
  const explained = (e: Era) => inRange.some((r) => matches(e, r.month, stepMonths));
  const negativeBoundaries = boundaries.filter((e) => !explained(e) && negatives.some((m) => matches(e, m, stepMonths)));
  const falseBoundaries = [...new Set([...unexplained, ...negativeBoundaries])];
  const falseList = falseBoundaries.map((e) => (e.between ? `${e.between[0]}..${e.between[1]}` : e.start));
  const labelled = inRange.length;
  const recall = labelled ? +(caught.length / labelled).toFixed(3) : 1;
  const falseCount = falseBoundaries.length;
  void falseMonths;
  return { host, provider, labelled, caught: caught.length, missed, false: falseList, recall, falsePerBrand: falseCount, targets: { recall: recall >= 0.8, falseAlarms: falseCount < 1 } };
}

export function formatScoreboard(rows: BrandScore[]): string[] {
  const lines = ["brand         provider  labelled caught false  recall  targets"];
  for (const r of rows) lines.push(`${r.host.padEnd(13)} ${r.provider.padEnd(9)} ${String(r.labelled).padStart(8)} ${String(r.caught).padStart(6)} ${String(r.falsePerBrand).padStart(5)}  ${r.recall.toFixed(2).padStart(6)}  ${r.targets.recall && r.targets.falseAlarms ? "✓" : "✗"}${r.missed.length ? `  missed ${r.missed.join(" ")}` : ""}${r.false.length ? `  false ${r.false.join(" ")}` : ""}`);
  const labelled = rows.reduce((a, r) => a + r.labelled, 0);
  const caught = rows.reduce((a, r) => a + r.caught, 0);
  const falseTotal = rows.reduce((a, r) => a + r.falsePerBrand, 0);
  lines.push(`overall: caught ${caught}/${labelled} (${labelled ? Math.round((caught / labelled) * 100) : 100}%, target ≥ 80%), false ${falseTotal} over ${rows.length} brands (${rows.length ? (falseTotal / rows.length).toFixed(2) : "0"}/brand, target < 1)`);
  return lines;
}

// ---- Style classification eval ----

export interface StyleLabelEra { start: string; end: string; style?: string; styleAlt?: string }

export interface StyleEraRow {
  host: string;
  era: string;
  label: string;
  alt?: string;
  predicted: string;
  runnerUp?: string;
  model?: string;
  months: number;
  top1: boolean;
  top2: boolean;
  acceptable: boolean;
  drivers: string[];
  /** Every month in the era abstained (rule scores too close or too low); counted apart from misses. */
  abstained?: boolean;
}

/** Majority class over an era's months, the runner-up by mean rule score, and the model's majority answer. */
export function scoreStyleEra(host: string, era: StyleLabelEra, months: { month: string; style: { primary: string | null; scores?: Record<string, number>; drivers?: string[]; model?: { primary: string } } }[]): StyleEraRow | undefined {
  if (!era.style) return undefined;
  const span = months.filter((m) => m.month >= era.start && m.month <= era.end);
  const inside = span.filter((m) => m.style.primary);
  if (!span.length) return undefined;
  if (!inside.length) {
    return { host, era: `${era.start}..${era.end}`, label: era.style, alt: era.styleAlt, predicted: "abstained", runnerUp: undefined, model: undefined, months: span.length, top1: false, top2: false, acceptable: false, drivers: [], abstained: true };
  }
  const votes = new Map<string, number>();
  for (const m of inside) votes.set(m.style.primary!, (votes.get(m.style.primary!) ?? 0) + 1);
  const predicted = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const sums = new Map<string, number>();
  for (const m of inside) for (const [k, v] of Object.entries(m.style.scores ?? {})) sums.set(k, (sums.get(k) ?? 0) + v);
  const ranked = [...sums.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).filter((k) => k !== predicted);
  const runnerUp = ranked[0];
  const modelVotes = new Map<string, number>();
  for (const m of inside) if (m.style.model?.primary) modelVotes.set(m.style.model.primary, (modelVotes.get(m.style.model.primary) ?? 0) + 1);
  const model = [...modelVotes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const drivers = inside.find((m) => m.style.primary === predicted)?.style.drivers ?? [];
  return {
    host, era: `${era.start}..${era.end}`, label: era.style, alt: era.styleAlt, predicted, runnerUp, model, months: inside.length,
    top1: predicted === era.style, top2: predicted === era.style || runnerUp === era.style,
    acceptable: predicted === era.style || predicted === era.styleAlt, drivers,
  };
}

export function formatStyleBoard(rows: StyleEraRow[]): string[] {
  const lines = ["brand        era               label                   predicted (runner-up)                     model             n  top1 top2 ok"];
  for (const r of rows) lines.push(`${r.host.padEnd(12)} ${r.era.padEnd(17)} ${r.label.padEnd(23)} ${`${r.predicted} (${r.runnerUp ?? "–"})`.padEnd(41)} ${(r.model ?? "–").padEnd(17)} ${String(r.months).padStart(2)}  ${r.top1 ? "✓" : "✗"}    ${r.top2 ? "✓" : "✗"}    ${r.acceptable ? "✓" : "✗"}${r.top1 ? "" : `  ← ${r.drivers.join(", ")}`}`);
  const n = rows.length || 1;
  const t1 = rows.filter((r) => r.top1).length, t2 = rows.filter((r) => r.top2).length, ok = rows.filter((r) => r.acceptable).length;
  const abst = rows.filter((r) => r.abstained).length;
  lines.push(`overall: top-1 ${t1}/${rows.length} (${Math.round((t1 / n) * 100)}%, target ≥ 70%), top-2 ${t2}/${rows.length} (${Math.round((t2 / n) * 100)}%, target ≥ 90%), label-or-alt ${ok}/${rows.length}${abst ? `, abstained ${abst}` : ""}`);
  const confusion = new Map<string, number>();
  for (const r of rows) if (!r.top1) confusion.set(`${r.label} → ${r.predicted}`, (confusion.get(`${r.label} → ${r.predicted}`) ?? 0) + 1);
  if (confusion.size) lines.push(`confusions: ${[...confusion.entries()].map(([k, v]) => `${k} ×${v}`).join("; ")}`);
  return lines;
}
