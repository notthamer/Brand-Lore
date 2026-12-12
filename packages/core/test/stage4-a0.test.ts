import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectEras, type MonthBrand } from "../src/detect/eras.js";
import { readVoiceCached } from "../src/detect/run.js";
import { loadSeries, snapshotAdmits } from "../src/detect/series.js";
import type { Voice } from "../src/detect/voice.js";
import type { BrandSystem } from "../src/extract/schema.js";
import { BrandStore } from "../src/ingest/store.js";

const brand = (o: Partial<{ primary: string; accent: string; surface: string; text: string; heading: string }> = {}): BrandSystem => ({
  colors: { primary: o.primary ?? "#6772E5", cta: "#3ECF8E", accent: o.accent ?? "#24B47E", surface: o.surface ?? "#FFFFFF", text: o.text ?? "#425466", palette: [{ hex: o.primary ?? "#6772E5" }, { hex: o.surface ?? "#FFFFFF" }] },
  type: { heading: { family: o.heading ?? "Camphor" }, body: { family: o.heading ?? "Camphor" } },
  shape: { radius: "small", radiusPx: 4 }, elevation: { shadowDepth: 2, shadowLevels: 3 }, style: { primary: null, keywords: [], textures: [] },
});

describe("chips are measured on the pair the score used", () => {
  it("uses the base month, not a blip just before the boundary", () => {
    // m3 differs from m2 only in primary and is kept off the base (as after a vision "same" verdict); m4 is a new design.
    const series: MonthBrand[] = [
      { month: "2020-01", brand: brand() },
      { month: "2020-04", brand: brand() },
      { month: "2020-07", brand: brand({ primary: "#1A7F37" }) },
      { month: "2020-10", brand: brand({ primary: "#1A7F37", heading: "Söhne", surface: "#0A0A0A", text: "#F5F5F5" }) },
      { month: "2021-01", brand: brand({ primary: "#1A7F37", heading: "Söhne", surface: "#0A0A0A", text: "#F5F5F5" }) },
    ];
    const r = detectEras(series, undefined, undefined, { noBase: new Set(["2020-07"]) });
    const era = r.eras.find((e) => e.start === "2020-10");
    expect(era).toBeDefined();
    expect(era!.baseMonth).toBe("2020-04");
    expect(era!.prevMonth).toBe("2020-07");
    // The primary moved base → first (#6772E5 → #1A7F37); measured from the blip it would read #1A7F37 → #1A7F37.
    const primary = era!.changes.find((c) => c.component === "primary");
    if (primary) expect(primary.before).not.toBe(primary.after);
    for (const c of era!.changes) expect(c.before).not.toBe(c.after);
  });
  it("records base and previous months as equal when nothing blipped", () => {
    const series: MonthBrand[] = [
      { month: "2020-01", brand: brand() },
      { month: "2020-04", brand: brand({ heading: "Söhne", surface: "#0A0A0A", text: "#F5F5F5" }) },
      { month: "2020-07", brand: brand({ heading: "Söhne", surface: "#0A0A0A", text: "#F5F5F5" }) },
    ];
    const era = detectEras(series).eras[1];
    expect(era.baseMonth).toBe("2020-01");
    expect(era.prevMonth).toBe("2020-01");
  });
});

describe("months the snapshot stage rejected stay out of the series", () => {
  let root: string;
  afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); });
  it("admits ok and missing statuses only", () => {
    expect(snapshotAdmits({ status: "ok" }).ok).toBe(true);
    expect(snapshotAdmits(null).ok).toBe(true);
    expect(snapshotAdmits({ status: "gap", reason: "error_page" })).toEqual({ ok: false, reason: "gap: error_page" });
  });
  it("skips an extracted month whose snapshot is a gap, and reports it", async () => {
    root = await mkdtemp(join(tmpdir(), "brandlore-series-"));
    const store = new BrandStore(join(root, "example.test"));
    for (const [month, status] of [["2020-01", "ok"], ["2020-04", "gap"], ["2020-07", "ok"]] as const) {
      await mkdir(store.monthDir(month), { recursive: true });
      await writeFile(store.metaPath(month), JSON.stringify({ month, status, ...(status === "gap" ? { reason: "error_page" } : {}) }));
      await mkdir(store.extractDir("brandlore"), { recursive: true });
      await writeFile(store.extractPath("brandlore", month), JSON.stringify({ month, provider: "brandlore", status: "ok", source: { kind: "run" }, brand: brand() }));
    }
    const r = await loadSeries(store, "brandlore", { host: "example.test" });
    expect(r.series.map((m) => m.month)).toEqual(["2020-01", "2020-07"]);
    expect(r.excluded).toEqual([{ month: "2020-04", reason: "gap: error_page" }]);
  });
});

describe("voice reads are cached by their input", () => {
  let root: string;
  afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); });
  it("asks once, then reads the cache at no cost, and asks again when the copy changes", async () => {
    root = await mkdtemp(join(tmpdir(), "brandlore-voice-"));
    const voice = { tone: ["calm"], person: "we", sentence_length: "short", jargon: "low", cta_verb: "start", category_phrase: "x", audience: "developers", one_line: "y" } as unknown as Voice;
    let calls = 0;
    const read = (async () => { calls++; return { voice, usd: 0.001 }; }) as never;
    const copy = { headline: "Build faster", subhead: "One sentence", ctas: ["Start"] };
    const a = await readVoiceCached(root, copy, read);
    const b = await readVoiceCached(root, copy, read);
    expect(calls).toBe(1);
    expect(a.cached).toBe(false);
    expect(b).toMatchObject({ cached: true, usd: 0, voice });
    expect(b.model).toBe(a.model);
    await readVoiceCached(root, { ...copy, headline: "Build slower" }, read);
    expect(calls).toBe(2);
    expect((await readdir(root)).length).toBe(2);
  });
});
