import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { cssTokens, hamming, heroHash, isUnchanged, tokenHash, tokenSimilarity } from "../src/extract/fingerprint.js";

const png = (w: number, h: number, fill: (x: number, y: number) => number): Buffer => {
  const img = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (w * y + x) << 2; const v = fill(x, y); img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  return PNG.sync.write(img);
};

describe("cssTokens", () => {
  it("normalises colours and collects font families, ignoring generic families", () => {
    const t = cssTokens(['a{color:#FFF;background:rgb(10, 37, 64)} p{font-family:"Söhne", Helvetica Neue, sans-serif}']);
    expect(t).toContain("c:#FFFFFF");
    expect(t).toContain("c:#0A2540");
    expect(t).toContain("f:söhne");
    expect(t).toContain("f:helvetica neue");
    expect(t).not.toContain("f:sans-serif");
  });
  it("is stable across bundle churn", () => {
    const a = cssTokens(["/* build 1 */ .x-a1b2{color:#0a2540}"]);
    const b = cssTokens(["/* build 2 */ .x-z9y8{color:#0A2540}"]);
    expect(tokenHash(a)).toBe(tokenHash(b));
    expect(tokenSimilarity(a, b)).toBe(1);
  });
});

describe("heroHash", () => {
  it("is identical for identical images and far for inverted ones", () => {
    const grad = png(90, 80, (x) => Math.round((x / 89) * 255));
    const same = png(90, 80, (x) => Math.round((x / 89) * 255));
    const inverted = png(90, 80, (x) => 255 - Math.round((x / 89) * 255));
    expect(hamming(heroHash(grad), heroHash(same))).toBe(0);
    expect(hamming(heroHash(grad), heroHash(inverted))).toBeGreaterThan(40);
  });
  it("isUnchanged needs both the tokens and the hero to agree", () => {
    const base = { tokenHash: "", heroHash: heroHash(png(90, 80, (x) => x * 2)), tokens: ["c:#000000", "c:#FFFFFF", "f:inter"], cssBytes: 0 };
    expect(isUnchanged(base, { ...base })).toBe(true);
    expect(isUnchanged(base, { ...base, tokens: ["c:#FF0000", "c:#00FF00", "f:serif"] })).toBe(false);
    expect(isUnchanged(base, { ...base, heroHash: heroHash(png(90, 80, (x) => 255 - x * 2)) })).toBe(false);
  });
});

describe("cssTokens reads raw colour triplets in custom properties (#19)", () => {
  it("turns RGB and HSL triplets into hex tokens", () => {
    const t = cssTokens([":root{--color-base-text: 18, 18, 18; --geist-background-rgb:255,255,255; --ds-gray-1000-value:0,0%,9%; --primary: 222.2 47.4% 11.2%; --grid: 12;}"]);
    expect(t).toContain("c:#121212");
    expect(t).toContain("c:#FFFFFF");
    expect(t).toContain("c:#171717");
    expect(t).toContain("c:#0F172A");
    expect([...t].filter((x) => x.startsWith("c:")).length).toBe(4);
  });
});

describe("reuse anchors on the root's own roles (#19)", async () => {
  const { brandAnchors, missingAnchors, ANCHOR_DELTA_E } = await import("../src/extract/fingerprint.js");
  const brand = {
    colors: { primary: "#635BFF", cta: "#0A2540", accent: "#00D4FF", surface: "#FFFFFF", text: "#425466", palette: [] },
    type: { heading: { family: "sohne-var" }, body: { family: "Noto Sans JP" } },
    shape: { radius: "small" as const }, elevation: { shadowDepth: 0 as const, shadowLevels: 0 }, style: { primary: null, keywords: [], textures: [] },
  };
  const root = ["c:#635BFF", "c:#0A2540", "c:#FFFFFF", "c:#425466", "f:sohne-var", "f:noto sans jp", "f:helvetica neue"];
  it("anchors only on roles the root's own stylesheet declares, matching colours within a small ΔE and fonts by key", () => {
    const a = brandAnchors(brand, root);
    expect(a.colours).toEqual(["#635BFF", "#0A2540", "#FFFFFF", "#425466"]); // the accent came from the screenshot, not the CSS
    expect(a.fonts).toEqual(["sohne-var", "Noto Sans JP"]);
    expect(missingAnchors(a, ["c:#645CFF", "c:#0A2541", "c:#FFFFFF", "c:#425466", "f:\"sohne-var\"", "f:noto sans jp"])).toEqual([]);
    expect(missingAnchors(a, ["c:#E11D48", "c:#0A2540", "c:#FFFFFF", "c:#425466", "f:sohne-var", "f:noto sans jp"])).toEqual(["#635BFF"]);
    expect(missingAnchors(a, ["c:#635BFF", "c:#0A2540", "c:#FFFFFF", "c:#425466", "f:inter", "f:noto sans jp"])).toEqual(["sohne-var"]);
    expect(ANCHOR_DELTA_E).toBeLessThanOrEqual(0.03);
  });
  it("isUnchanged refuses reuse when an anchor vanished even though the token set and hero still look the same", () => {
    const hero = heroHash(png(90, 80, (x) => x * 2));
    const many = Array.from({ length: 40 }, (_, i) => `c:#${(i * 65793).toString(16).padStart(6, "0").toUpperCase()}`);
    const prev = { tokenHash: "", heroHash: hero, tokens: [...many, "c:#635BFF", "f:sohne-var"], cssBytes: 0 };
    const next = { ...prev, tokens: [...many, "c:#E11D48", "f:sohne-var"] };
    expect(isUnchanged(prev, next)).toBe(true);
    expect(isUnchanged(prev, next, undefined, { colours: ["#635BFF"], fonts: ["sohne-var"] })).toBe(false);
    expect(isUnchanged(prev, next, undefined, { colours: [], fonts: ["sohne-var"] })).toBe(true);
  });
});

describe("cached fingerprints carry the tokeniser version (#5, #11)", async () => {
  const { cachedFingerprintFresh, fingerprintVersion, FINGERPRINT_VERSION } = await import("../src/extract/fingerprint.js");
  const fp = { tokenHash: "h", heroHash: "0000000000000000", tokens: ["c:#000000"], cssBytes: 0 };
  it("recomputes an entry made under other rules, or none, even for the same capture", () => {
    expect(cachedFingerprintFresh({ ...fp, timestamp: "20240115000000", version: FINGERPRINT_VERSION }, "20240115000000")).toBe(true);
    expect(cachedFingerprintFresh({ ...fp, timestamp: "20240115000000" }, "20240115000000")).toBe(false); // written before the version existed
    expect(cachedFingerprintFresh({ ...fp, timestamp: "20240115000000", version: "000000000000" }, "20240115000000")).toBe(false);
    expect(cachedFingerprintFresh({ ...fp, timestamp: "20240101000000", version: FINGERPRINT_VERSION }, "20240115000000")).toBe(false);
    expect(cachedFingerprintFresh(undefined, "20240115000000")).toBe(false);
  });
  it("changes the version when a tokeniser rule changes", () => {
    expect(fingerprintVersion([2, /#[0-9a-f]{6}/gi])).not.toBe(fingerprintVersion([2, /#[0-9a-f]{3,6}/gi]));
    expect(fingerprintVersion([2, /a/g])).not.toBe(fingerprintVersion([3, /a/g]));
    expect(fingerprintVersion([2, /a/g])).toBe(fingerprintVersion([2, /a/g]));
  });
});

describe("a cached extraction from another capture is stale (#4)", async () => {
  const { staleExtraction } = await import("../src/extract/stale.js");
  const url = (ts: string) => `https://web.archive.org/web/${ts}if_/https://example.com/`;
  const picked = { timestamp: "20200420000000", archiveUrl: url("20200420000000") };
  const fingerprint = { tokenHash: "t", heroHash: "h" };
  const run = (extra: Record<string, unknown>) => ({ month: "2020-04", provider: "brandlore" as const, status: "ok" as const, source: { kind: "run" as const, url: url("20200415000000"), startedAt: "", ms: 0, cost: {}, ...extra }, fingerprint });
  const reused = (from: string, fp = fingerprint) => ({ month: "2020-07", provider: "brandlore" as const, status: "ok" as const, source: { kind: "reused" as const, from }, fingerprint: fp });
  it("compares the run's own timestamp with the picked capture", () => {
    expect(staleExtraction(run({ timestamp: "20200415000000" }), picked)).toMatch(/20200415000000.*20200420000000/);
    expect(staleExtraction(run({ timestamp: "20200420000000", url: url("20200420000000") }), picked)).toBeUndefined();
    // The timestamp wins over the URL when both are there.
    expect(staleExtraction(run({ timestamp: "20200420000000" }), picked)).toBeUndefined();
  });
  it("falls back to the archive URL for records written before the timestamp, and keeps a record with neither", () => {
    expect(staleExtraction(run({}), picked)).toBeDefined();
    expect(staleExtraction(run({ url: url("20200420000000") }), picked)).toBeUndefined();
    expect(staleExtraction(run({ url: "" }), picked)).toBeUndefined();
    expect(staleExtraction(run({ timestamp: "20200415000000" }), undefined)).toBeUndefined();
  });
  it("lets a reused month follow its root, and re-decides it when its own fingerprint moved", () => {
    expect(staleExtraction(reused("2020-04"), picked, { fingerprint, staleRoots: new Set(["2020-04"]) })).toMatch(/root 2020-04/);
    expect(staleExtraction(reused("2020-01"), picked, { fingerprint, staleRoots: new Set(["2020-04"]) })).toBeUndefined();
    expect(staleExtraction(reused("2020-01", { tokenHash: "old", heroHash: "h" }), picked, { fingerprint, staleRoots: new Set() })).toMatch(/fingerprint/);
  });
});

describe("extract wires the version and the staleness into its cache (#4, #5)", async () => {
  const { mkdtemp, mkdir, readFile, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { extractBrand } = await import("../src/extract/run.js");
  const { fingerprintSnapshot, FINGERPRINT_VERSION } = await import("../src/extract/fingerprint.js");
  const url = (ts: string) => `https://web.archive.org/web/${ts}if_/https://example.com/`;
  const brand = { colors: { primary: "#635BFF", accent: "#00D4FF", surface: "#FFFFFF", text: "#0A2540", palette: [] }, type: { heading: { family: "Inter" }, body: { family: "Inter" } }, shape: { radius: "small" }, elevation: { shadowDepth: 0, shadowLevels: 0 }, style: { primary: null, keywords: [], textures: [] } };
  it("recomputes an unversioned fingerprint and re-decides a re-captured month and the months that reused it", async () => {
    const out = await mkdtemp(join(tmpdir(), "brandlore-extract-"));
    try {
      const root = join(out, "example.com");
      const picks: Record<string, string> = { "2020-01": "20200115000000", "2020-04": "20200420000000", "2020-07": "20200715000000", "2020-10": "20201015000000" };
      for (const [month, ts] of Object.entries(picks)) {
        const dir = join(root, "snapshots", month);
        await mkdir(join(dir, "styles"), { recursive: true });
        await writeFile(join(dir, "hero.png"), png(90, 80, (x) => x * 2));
        await writeFile(join(dir, "page.html"), "<html><style>body{color:#0A2540;background:#FFFFFF;font-family:Inter} a{color:#635BFF}</style></html>");
        await writeFile(join(dir, "meta.json"), JSON.stringify({ month, status: "ok", picked: { timestamp: ts, digest: "d", archiveUrl: url(ts) }, attempts: [], viewport: { width: 1440, height: 900 }, renderedAt: "" }));
      }
      const fp = await fingerprintSnapshot(join(root, "snapshots", "2020-01"));
      const fingerprint = { tokenHash: fp.tokenHash, heroHash: fp.heroHash };
      const rec = (month: string, source: Record<string, unknown>) => ({ month, provider: "brandlore", status: "ok", source, fingerprint, brand });
      const run = (ts: string, withTs: boolean) => ({ kind: "run", url: url(ts), ...(withTs ? { timestamp: ts } : {}), startedAt: "", ms: 0, cost: {} });
      await mkdir(join(root, "extract", "brandlore"), { recursive: true });
      const write = (month: string, r: unknown) => writeFile(join(root, "extract", "brandlore", `${month}.json`), JSON.stringify(r));
      await write("2020-01", rec("2020-01", run("20200115000000", true)));          // same capture: cached
      await write("2020-04", rec("2020-04", run("20200401000000", false)));         // old record, URL of another capture: stale
      await write("2020-07", rec("2020-07", { kind: "reused", from: "2020-04" }));  // follows its stale root
      await write("2020-10", rec("2020-10", { kind: "reused", from: "2020-01" }));  // root fine, fingerprint unchanged: cached
      // A fingerprint cached for the right capture but before the version existed, with a token set the rules would not make.
      await writeFile(join(root, "extract", "fingerprints.json"), JSON.stringify({ "2020-01": { tokenHash: "old", heroHash: fp.heroHash, tokens: ["c:#123456"], cssBytes: 0, timestamp: "20200115000000" } }));

      const summary = await extractBrand({ url: "https://example.com", provider: "brandlore", out, months: Object.keys(picks), dryRun: true });
      expect(summary.cached).toBe(2);
      expect(summary.reused).toBe(2); // 2020-04 and 2020-07 re-decided: the CSS and hero are unchanged, so both reuse 2020-01
      const cache = JSON.parse(await readFile(join(root, "extract", "fingerprints.json"), "utf8"));
      expect(cache["2020-01"].version).toBe(FINGERPRINT_VERSION);
      expect(cache["2020-01"].tokenHash).toBe(fp.tokenHash);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});

describe("a run writes the picked timestamp, and a re-captured month runs again (#4)", async () => {
  const { mkdtemp, mkdir, readFile, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { extractBrand } = await import("../src/extract/run.js");
  const brand = { colors: { primary: "#635BFF", accent: "#00D4FF", surface: "#FFFFFF", text: "#0A2540", palette: [] }, type: { heading: { family: "Inter" }, body: { family: "Inter" } }, shape: { radius: "small" as const }, elevation: { shadowDepth: 0 as const, shadowLevels: 0 }, style: { primary: null, keywords: [], textures: [] } };
  it("records the timestamp on the run and compares on it next time", async () => {
    const out = await mkdtemp(join(tmpdir(), "brandlore-extract-"));
    try {
      const dir = join(out, "example.com", "snapshots", "2021-01");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "hero.png"), png(90, 80, (x) => x * 2));
      await writeFile(join(dir, "page.html"), "<html></html>");
      const pick = (ts: string) => writeFile(join(dir, "meta.json"), JSON.stringify({ month: "2021-01", status: "ok", picked: { timestamp: ts, digest: "d", archiveUrl: `https://web.archive.org/web/${ts}if_/https://example.com/` }, attempts: [], viewport: { width: 1440, height: 900 }, renderedAt: "" }));
      const seen: string[] = [];
      const providerImpl = { name: "brandlore" as const, extract: async (i: { archiveUrl: string }) => { seen.push(i.archiveUrl); return { brand, raw: {}, cost: { usd: 0 }, ms: 1 }; } };
      const opts = { url: "https://example.com", provider: "brandlore" as const, out, months: ["2021-01"], providerImpl };
      await pick("20210115000000");
      await extractBrand(opts);
      const rec = JSON.parse(await readFile(join(out, "example.com", "extract", "brandlore", "2021-01.json"), "utf8"));
      expect(rec.source.timestamp).toBe("20210115000000");
      expect((await extractBrand(opts)).cached).toBe(1);
      expect(seen.length).toBe(1);
      await pick("20210120000000"); // --recapture-suspect landed on another capture
      const again = await extractBrand(opts);
      expect(again).toMatchObject({ cached: 0, ran: 1 });
      expect(seen).toEqual([expect.stringContaining("20210115000000"), expect.stringContaining("20210120000000")]);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
