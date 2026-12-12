/**
 * Held-out guard: no host, brand name or label string from eval/labels/ may appear in the Stage 4 code, the schema
 * or the Stage 4 fixtures (and the company timeline's code, fixtures and tests), so nothing in them can be tuned to the development brands by name.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

export interface DenyList { hosts: string[]; words: string[]; spans: string[] }

const QUOTED = /(?:^|[^\p{L}\p{N}])['"“‘]([^'"“”‘’\n]{3,}?)['"”’](?![\p{L}\p{N}])/gu;

/** Hosts (any case), capitalised host cores as whole words (case-sensitive), and quoted spans of 2+ words in label and note text. */
export function buildDenyList(labels: unknown[]): DenyList {
  const hosts = new Set<string>(), words = new Set<string>(), spans = new Set<string>();
  const texts: string[] = [];
  const walk = (x: unknown, key = "") => {
    if (typeof x === "string") { if (/^(label|note|domainNote|dataNote|method|styleMethod)$/.test(key)) texts.push(x); return; }
    if (Array.isArray(x)) { for (const v of x) walk(v, key); return; }
    if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) walk(v, k);
  };
  for (const l of labels) {
    const host = (l as { host?: string }).host;
    if (host) {
      hosts.add(host.toLowerCase());
      const core = host.toLowerCase().replace(/^www\./, "").split(".")[0];
      words.add(core.charAt(0).toUpperCase() + core.slice(1));
    }
    walk(l);
  }
  for (const t of texts) for (const m of t.matchAll(QUOTED)) { const s = m[1].trim(); if (s.split(/\s+/).length >= 2) spans.add(s); }
  return { hosts: [...hosts], words: [...words], spans: [...spans] };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every hit in a text, by 1-based line. */
export function scanText(text: string, deny: DenyList): { line: number; term: string }[] {
  const out: { line: number; term: string }[] = [];
  text.split("\n").forEach((line, i) => {
    const lower = line.toLowerCase();
    for (const h of deny.hosts) if (lower.includes(h)) out.push({ line: i + 1, term: h });
    for (const w of deny.words) if (new RegExp(`(?<![\\p{L}\\p{N}])${escape(w)}(?![\\p{L}\\p{N}])`, "u").test(line)) out.push({ line: i + 1, term: w });
    for (const s of deny.spans) if (lower.includes(s.toLowerCase())) out.push({ line: i + 1, term: s });
  });
  return out;
}

const core = fileURLToPath(new URL("..", import.meta.url));
const repo = join(core, "..", "..");
const files = (dir: string, ext: RegExp): string[] => {
  let out: string[] = [];
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out = out.concat(files(p, ext)); else if (ext.test(n)) out.push(p);
  }
  return out;
};

describe("held-out guard scanner", () => {
  const deny = buildDenyList([{ host: "acme.test", eras: [{ label: "Blue hero, 'Build better things', big type" }], rebrands: [{ note: "Acme's new look" }] }]);
  it("builds hosts, capitalised cores and quoted spans", () => {
    expect(deny).toEqual({ hosts: ["acme.test"], words: ["Acme"], spans: ["Build better things"] });
  });
  it("reports file lines, matching cores as whole words and case-sensitively", () => {
    const text = "const a = 1;\n// see acme.test\nconst Acme = 2;\nacmeish and acme stay\nwe 'build better things' here";
    expect(scanText(text, deny)).toEqual([{ line: 2, term: "acme.test" }, { line: 3, term: "Acme" }, { line: 5, term: "Build better things" }]);
  });
});

describe("held-out guard", () => {
  it("finds no development brand in Stage 4 code, the schema or the Stage 4 fixtures", () => {
    const labelDir = join(repo, "eval", "labels");
    const labels = files(labelDir, /\.json$/).map((f) => JSON.parse(readFileSync(f, "utf8")) as unknown);
    expect(labels.length).toBeGreaterThan(0);
    const deny = buildDenyList(labels);
    const scanned = [
      ...files(join(core, "src", "history"), /\.ts$/),
      ...files(join(core, "src", "lib"), /\.ts$/),
      ...files(join(core, "src", "events"), /\.ts$/),
      ...files(join(core, "src", "explain"), /\.ts$/),
      ...files(join(core, "schema"), /\.json$/),
      ...files(join(core, "test", "fixtures"), /^brand-history.*\.json$/),
      join(core, "test", "helpers", "history-synthetic.ts"),
      // Stage 4 B1: the events fixtures (every file) and the events tests.
      ...files(join(core, "test", "fixtures", "events"), /./),
      ...files(join(core, "test"), /^events.*\.test\.ts$/).filter((f) => !relative(join(core, "test"), f).includes("/")),
      // Company timeline: the code, its fixtures and its tests (empty until task 2 lands).
      ...files(join(core, "src", "timeline"), /\.ts$/),
      ...files(join(core, "test", "fixtures", "timeline"), /./),
      ...files(join(core, "test"), /^timeline.*\.test\.ts$/).filter((f) => !relative(join(core, "test"), f).includes("/")),
    ];
    expect(scanned.length).toBeGreaterThan(5);
    expect(scanned.filter((f) => /[\\/]test[\\/]events[^\\/]*\.test\.ts$/.test(f)).length).toBeGreaterThanOrEqual(4);
    expect(scanned.filter((f) => /[\\/]fixtures[\\/]events[\\/]/.test(f)).length).toBeGreaterThanOrEqual(4);
    const hits: string[] = [];
    for (const f of scanned) for (const h of scanText(readFileSync(f, "utf8"), deny)) hits.push(`${relative(core, f)}:${h.line} ${h.term}`);
    expect(hits).toEqual([]);
  });

  it("finds no labelled host or brand name in the brand-start code", () => {
    // Both label sets: the brand-start domains and the era labels. Host cores under three letters are skipped (they match ordinary words).
    const brandStart = JSON.parse(readFileSync(join(repo, "eval", "brand-start", "labels.json"), "utf8")) as { domains: unknown[] };
    const eraLabels = files(join(repo, "eval", "labels"), /\.json$/).map((f) => JSON.parse(readFileSync(f, "utf8")) as unknown);
    expect(brandStart.domains.length).toBeGreaterThan(10);
    const full = buildDenyList([...brandStart.domains, ...eraLabels]);
    const longCore = (h: string) => h.replace(/^www\./, "").split(".")[0].length >= 3;
    const deny: DenyList = { hosts: full.hosts.filter(longCore), words: full.words.filter((w) => w.length >= 3), spans: full.spans };
    expect(deny.hosts.length).toBeGreaterThan(10);
    const scanned = files(join(core, "src", "brandstart"), /\.ts$/);
    expect(scanned.length).toBeGreaterThanOrEqual(8);
    const hits: string[] = [];
    for (const f of scanned) for (const h of scanText(readFileSync(f, "utf8"), deny)) hits.push(`${relative(core, f)}:${h.line} ${h.term}`);
    expect(hits).toEqual([]);
  });
});
