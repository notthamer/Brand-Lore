import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";

// Extract must list its months from disk (#6): the plan, which needs the archive, the live site, Claude and the
// clock, throws here, and so does any network call.
vi.mock("../src/ingest/plan.js", async (orig) => ({ ...(await orig<typeof import("../src/ingest/plan.js")>()), buildPlan: vi.fn(async () => { throw new Error("buildPlan called: extract must not need the archive"); }) }));
vi.mock("../src/util/env.js", async (orig) => ({ ...(await orig<typeof import("../src/util/env.js")>()), loadEnv: vi.fn(() => ({})) }));
const { extractBrand, renormalise, selectMonths } = await import("../src/extract/run.js");
const { BrandLoreProvider } = await import("../src/providers/brandlore/index.js");
const { parseDembrandtOutput, runDembrandt } = await import("../src/providers/brandlore/dembrandt.js");
const { classifyApiError } = await import("../src/detect/confirm.js");
const { STYLE_MAX_TRIES } = await import("../src/providers/brandlore/stylegate.js");
type DembrandtResult = import("../src/providers/brandlore/dembrandt.js").DembrandtResult;

const DEM: DembrandtResult = {
  meta: { dembrandtVersion: "0.39.2", schemaVersion: "1.19.0" },
  colors: {
    semantic: { background: "#FFFFFF", text: "#0A2540" },
    palette: [{ normalized: "#ffffff", count: 50 }, { normalized: "#0a2540", count: 30 }, { normalized: "#635bff", count: 10 }, { normalized: "#00d4ff", count: 5 }, { normalized: "#ff8000", count: 5 }],
  },
  typography: { styles: [{ context: "heading-1", family: "Inter", size: "48px", weight: 600, count: 3 }, { context: "body", family: "Inter", size: "16px", weight: 400, count: 20 }] },
  logo: { markup: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>', inline: true },
  favicons: [{ url: "https://example.com/favicon.png", dataUri: "data:image/png;base64,iVBORw0KGgo=" }],
};
const ERROR_JSON = JSON.stringify({ url: "http://127.0.0.1:9/2020-01.bundle.html", error: { code: "NAVIGATION_TIMEOUT", message: "page.goto: Timeout 30000ms exceeded." } }, null, 2);

/** A hero with a blurple band (25%) and a cyan band (15%) on white: cyan is the accent by area. */
const HERO = (() => {
  const w = 200, h = 120, img = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (w * y + x) << 2;
    const c = x < 50 ? [99, 91, 255] : x < 80 ? [0, 212, 255] : [255, 255, 255];
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
  }
  return PNG.sync.write(img);
})();

/** The model swaps the primary to the cyan that is also the accent by area: the case where the old fresh order (applyStyle, then enrich again) moved the accent. */
const ANSWER = {
  primary_style: "Flat Design", confidence: "medium", keywords: ["clean", "bright", "flat"], textures: ["photo"],
  role_check: { primary_ok: false, accent_ok: true, surface_ok: true, text_ok: true, suggested: { primary: "#00D4FF", accent: null, surface: null, text: null }, note: "the hero is cyan-led" },
};
const NO_KEY = "Could not resolve authentication method. Expected one of apiKey, authToken, credentials, config, or profile to be set.";

function fakeClient(answer: (n: number) => unknown): { calls: { n: number }; client: Anthropic } {
  const calls = { n: 0 };
  const client = { messages: { parse: async () => {
    calls.n++;
    const a = answer(calls.n);
    if (a instanceof Error) throw a;
    return { parsed_output: structuredClone(a), stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 100 } };
  } } } as unknown as Anthropic;
  return { calls, client };
}

const tmp: string[] = [];
afterEach(async () => { vi.unstubAllGlobals(); for (const d of tmp.splice(0)) await rm(d, { recursive: true, force: true }); });

/** A brand directory with Stage 1 snapshots: ok months get page.html, one stylesheet, hero.png and meta.json. */
async function brandDir(months: Record<string, "ok" | "gap">): Promise<{ out: string; root: string }> {
  const out = await mkdtemp(join(tmpdir(), "brandlore-run-"));
  tmp.push(out);
  const root = join(out, "example.com");
  for (const [month, status] of Object.entries(months)) {
    const dir = join(root, "snapshots", month);
    await mkdir(join(dir, "styles"), { recursive: true });
    const ts = `${month.replace("-", "")}15000000`;
    const cssUrl = `https://web.archive.org/web/${ts}cs_/https://example.com/site.css`;
    if (status === "ok") {
      await writeFile(join(dir, "page.html"), `<html><head><link rel="stylesheet" href="${cssUrl}"></head><body><h1>Example</h1></body></html>`);
      await writeFile(join(dir, "styles", "index.json"), JSON.stringify([{ file: "0.css", url: cssUrl, status: 200, bytes: 10 }]));
      await writeFile(join(dir, "styles", "0.css"), "body{color:#0A2540;background:#FFFFFF;font-family:Inter} a{color:#635BFF} .x{color:#00D4FF} .y{color:#FF8000}");
      await writeFile(join(dir, "hero.png"), HERO);
    }
    await writeFile(join(dir, "meta.json"), JSON.stringify(status === "ok"
      ? { month, status: "ok", picked: { timestamp: ts, digest: "d", archiveUrl: `https://web.archive.org/web/${ts}if_/https://example.com/` }, attempts: [], viewport: { width: 1440, height: 900 }, renderedAt: "" }
      : { month, status: "gap", reason: "no_capture", attempts: [], renderedAt: "" }));
  }
  return { out, root };
}

/** Our provider with Dembrandt and Claude stood in for; the runner checks the bundle is on disk while Dembrandt reads it. */
function provider(root: string, client: Anthropic, run: (url: string) => DembrandtResult = () => structuredClone(DEM)) {
  const bundleDir = join(root, "extract", "bundles");
  const seen: { url: string; bundleOnDisk: boolean }[] = [];
  const impl = new BrandLoreProvider({
    bundleDir, cwd: root, client,
    dembrandt: async (url) => { seen.push({ url, bundleOnDisk: existsSync(join(bundleDir, url.split("/").pop()!)) }); return run(url); },
  });
  return { impl, seen, bundleDir };
}

const readRec = async (root: string, month: string) => JSON.parse(await readFile(join(root, "extract", "brandlore", `${month}.json`), "utf8"));

describe("Dembrandt's error output fails the month (#4)", () => {
  it("rejects error JSON, non-zero exits and output without tokens; keeps exit 3 (sync failed) with a whole result", () => {
    expect(() => parseDembrandtOutput(67, ERROR_JSON, "✖ Failed")).toThrow(/NAVIGATION_TIMEOUT: page\.goto: Timeout 30000ms exceeded\. \(exit 67\)/);
    expect(() => parseDembrandtOutput(0, ERROR_JSON, "")).toThrow(/NAVIGATION_TIMEOUT/);
    expect(() => parseDembrandtOutput(2, "", "line one\nError: browser crashed\n")).toThrow(/exited 2: line one \| Error: browser crashed/);
    expect(() => parseDembrandtOutput(2, JSON.stringify(DEM), "")).toThrow(/exited 2/);
    expect(() => parseDembrandtOutput(0, JSON.stringify({ url: "x", colors: {} }), "")).toThrow(/no typography/);
    expect(() => parseDembrandtOutput(0, "not json", "")).toThrow(/no JSON/);
    expect(parseDembrandtOutput(3, JSON.stringify(DEM), "✖ Cloud sync failed").colors?.semantic?.text).toBe("#0A2540");
    expect(parseDembrandtOutput(0, `npx notice\n${JSON.stringify(DEM)}`, "").typography?.styles?.length).toBe(2);
  });

  it("runDembrandt rejects when the CLI prints the error JSON and exits 67", async () => {
    const bin = await mkdtemp(join(tmpdir(), "brandlore-fake-npx-"));
    tmp.push(bin);
    await writeFile(join(bin, "error.json"), ERROR_JSON);
    await writeFile(join(bin, "npx"), `#!/bin/sh\ncat "${join(bin, "error.json")}"\necho "✖ Failed" >&2\nexit 67\n`);
    await chmod(join(bin, "npx"), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
      await expect(runDembrandt("http://127.0.0.1:9/x.bundle.html", { cwd: bin, timeoutMs: 10_000 })).rejects.toThrow(/NAVIGATION_TIMEOUT.*exit 67/);
    } finally {
      process.env.PATH = path;
    }
  });

  it("a Dembrandt failure is a failed month with no fallback brand, retried on the next run; the bundle is gone either way (#10, #9)", async () => {
    const { out, root } = await brandDir({ "2020-01": "ok" });
    const { client } = fakeClient(() => ANSWER);
    const p = provider(root, client, () => parseDembrandtOutput(67, ERROR_JSON, ""));
    const opts = { url: "https://example.com", provider: "brandlore" as const, out, months: ["2020-01"], providerImpl: p.impl };
    expect(await extractBrand(opts)).toMatchObject({ ran: 0, failed: 1 });
    const rec = await readRec(root, "2020-01");
    expect(rec.status).toBe("failed");
    expect(rec.error).toMatch(/NAVIGATION_TIMEOUT/);
    expect(rec.brand).toBeUndefined();
    expect(existsSync(join(root, "raw", "brandlore", "2020-01.json"))).toBe(false);
    expect(p.seen[0].bundleOnDisk).toBe(true);
    expect(await readdir(p.bundleDir)).toEqual([]);
    expect(await extractBrand(opts)).toMatchObject({ failed: 1, cached: 0 });
    expect(p.seen.length).toBe(2);
  });
});

describe("one build order: a fresh extract and --renormalise write the same record (#3)", () => {
  it("runs one month through extract and then renormalise, and the record is unchanged", async () => {
    const { out, root } = await brandDir({ "2020-01": "ok" });
    const { calls, client } = fakeClient(() => ANSWER);
    const p = provider(root, client);
    const summary = await extractBrand({ url: "https://example.com", provider: "brandlore", out, months: ["2020-01"], providerImpl: p.impl });
    expect(summary).toMatchObject({ ran: 1, degraded: 0 });
    expect(calls.n).toBe(1);
    const fresh = await readRec(root, "2020-01");
    // The model's swap lands and the accent by area stays the colour the model judged: nothing was re-derived after the swap.
    expect(fresh.brand.colors).toMatchObject({ primary: "#00D4FF", accent: "#00D4FF" });
    expect(fresh.brand.evidence.accent_llm_stale).toBeUndefined();
    expect(fresh.brand.logo).toMatchObject({ file: "2020-01.logo.svg", tier: "markup" });
    expect(fresh.brand.favicon).toMatchObject({ file: "2020-01.favicon.png" });
    expect(fresh.degraded).toBeUndefined();
    // The bundle was served while Dembrandt read it and removed once it returned (#9).
    expect(p.seen[0].bundleOnDisk).toBe(true);
    expect(await readdir(p.bundleDir)).toEqual([]);

    await expect(renormalise({ url: "https://example.com", out, provider: "brandlore" })).resolves.toMatchObject({ rebuilt: 1, degraded: [] });
    expect(await readRec(root, "2020-01")).toEqual(fresh);
  });
});

describe("a missing style pass is a degraded month, restyled later (#8)", () => {
  it("classifies the SDK's no-key error as auth", () => {
    expect(classifyApiError(new Error(NO_KEY)).kind).toBe("auth");
    expect(classifyApiError(new Error("style pass returned no result (refusal)")).kind).toBe("other");
  });

  it("without a key: one call, every month cached degraded, the run fails with one message; with a key the next extract restyles from the cache", async () => {
    const { out, root } = await brandDir({ "2020-01": "ok", "2020-04": "ok" });
    const noKey = fakeClient(() => new Error(NO_KEY));
    const p1 = provider(root, noKey.client);
    const opts = { url: "https://example.com", provider: "brandlore" as const, out, reuse: false, concurrency: 1 };
    await expect(extractBrand({ ...opts, providerImpl: p1.impl })).rejects.toThrow(/style pass stopped at 2020-01 \(auth\).*2 month\(s\) were cached without the style pass.*ANTHROPIC_API_KEY/);
    expect(noKey.calls.n).toBe(1); // the second month was not called
    const [a, b] = [await readRec(root, "2020-01"), await readRec(root, "2020-04")];
    expect(a.status).toBe("ok");
    expect(a.degraded).toEqual([{ step: "style", reason: expect.stringMatching(/Could not resolve authentication method/), tries: 0 }]);
    expect(b.degraded).toEqual([{ step: "style", reason: "not called: auth error at 2020-01", tries: 0 }]);
    expect(JSON.parse(await readFile(join(root, "raw", "brandlore", "2020-01.json"), "utf8")).style.error).toMatch(/authentication/);

    // Dry run says what would happen.
    expect(await extractBrand({ ...opts, dryRun: true })).toMatchObject({ restyled: 2, cached: 0 });

    const withKey = fakeClient(() => ANSWER);
    const p2 = provider(root, withKey.client);
    expect(await extractBrand({ ...opts, providerImpl: p2.impl })).toMatchObject({ restyled: 2, ran: 0, degraded: 0 });
    expect(p2.seen.length).toBe(0); // no Dembrandt run: the cached output was restyled
    expect(withKey.calls.n).toBe(2);
    const restyled = await readRec(root, "2020-01");
    expect(restyled.degraded).toBeUndefined();
    expect(restyled.brand.colors).toMatchObject({ primary: "#00D4FF", accent: "#00D4FF" });
    expect(restyled.brand.logo).toMatchObject({ file: "2020-01.logo.svg" });
    expect(restyled.source.model).toBeDefined();
    // The restyled record is the one a rebuild makes (#3).
    await renormalise({ url: "https://example.com", out, provider: "brandlore" });
    expect(await readRec(root, "2020-01")).toEqual(restyled);
    // Whole again: the next run calls nothing.
    expect(await extractBrand({ ...opts, providerImpl: provider(root, withKey.client).impl })).toMatchObject({ cached: 2, restyled: 0 });
    expect(withKey.calls.n).toBe(2);
  });

  it("a reused month carries its root's degradation and is re-decided when the root is restyled", async () => {
    const { out, root } = await brandDir({ "2020-01": "ok", "2020-04": "ok" });
    const refusing = fakeClient(() => new Error("style pass returned no result (refusal)"));
    const opts = { url: "https://example.com", provider: "brandlore" as const, out };
    expect(await extractBrand({ ...opts, providerImpl: provider(root, refusing.client).impl })).toMatchObject({ ran: 1, reused: 1, degraded: 1 });
    expect((await readRec(root, "2020-04")).degraded).toEqual([{ step: "style", reason: "style pass returned no result (refusal)", tries: 1 }]);
    const ok = fakeClient(() => ANSWER);
    expect(await extractBrand({ ...opts, providerImpl: provider(root, ok.client).impl })).toMatchObject({ restyled: 1, reused: 1 });
    const follower = await readRec(root, "2020-04");
    expect(follower.source).toEqual({ kind: "reused", from: "2020-01" });
    expect(follower.degraded).toBeUndefined();
    expect(follower.brand).toEqual((await readRec(root, "2020-01")).brand);
  });

  it(`stops retrying a month's own failure after ${STYLE_MAX_TRIES} calls`, async () => {
    const { out, root } = await brandDir({ "2020-01": "ok" });
    const refusing = fakeClient(() => new Error("style pass returned no result (refusal)"));
    const opts = { url: "https://example.com", provider: "brandlore" as const, out, months: ["2020-01"] };
    for (let i = 0; i < STYLE_MAX_TRIES + 1; i++) await extractBrand({ ...opts, providerImpl: provider(root, refusing.client).impl });
    expect(refusing.calls.n).toBe(STYLE_MAX_TRIES);
    expect((await readRec(root, "2020-01")).degraded[0].tries).toBe(STYLE_MAX_TRIES);
  });

  it("a month without hero.png is degraded without a call and uses a try, so the retries end", async () => {
    const { StyleGate } = await import("../src/providers/brandlore/stylegate.js");
    const ok = fakeClient(() => ANSWER);
    expect(await new StyleGate({ client: ok.client }).run("2020-01", undefined, {} as never, 1)).toMatchObject({ called: false, degraded: { reason: "no hero.png", tries: 2 } });
    expect(ok.calls.n).toBe(0);
  });

  it("--no-llm months are degraded, and renormalise reports degraded months", async () => {
    const { out, root } = await brandDir({ "2020-01": "ok" });
    const p = new BrandLoreProvider({ bundleDir: join(root, "extract", "bundles"), cwd: root, llm: false, dembrandt: async () => structuredClone(DEM) });
    await extractBrand({ url: "https://example.com", provider: "brandlore", out, months: ["2020-01"], providerImpl: p, llm: false });
    expect((await readRec(root, "2020-01")).degraded).toEqual([{ step: "style", reason: "style pass off (--no-llm)", tries: 0 }]);
    // A record written before #8 carries no flag: the raw's missing style answer is enough.
    const rec = await readRec(root, "2020-01");
    delete rec.degraded;
    await writeFile(join(root, "extract", "brandlore", "2020-01.json"), JSON.stringify(rec));
    await expect(renormalise({ url: "https://example.com", out, provider: "brandlore" })).resolves.toMatchObject({ rebuilt: 1, degraded: ["2020-01"] });
    expect((await readRec(root, "2020-01")).degraded).toEqual([{ step: "style", reason: "style pass off (--no-llm)", tries: 0 }]);
  });
});

describe("extract lists its months from disk (#6)", () => {
  it("selects the step's grid between --from and --to from the months on disk, and names the ones not ingested", () => {
    const disk = ["2020-01", "2020-02", "2020-04", "2020-10"];
    expect(selectMonths(disk, { step: "quarterly" })).toEqual({ months: ["2020-01", "2020-04", "2020-10"], notIngested: ["2020-07"], range: { from: "2020-01", to: "2020-10" } });
    expect(selectMonths(disk, { step: "monthly", to: "2020-04" }).months).toEqual(["2020-01", "2020-02", "2020-04"]);
    expect(selectMonths(disk, { step: "quarterly", from: "2020-04", to: "2021" })).toMatchObject({ months: ["2020-04", "2020-10"], notIngested: ["2020-07", "2021-01", "2021-04", "2021-07", "2021-10"] });
    expect(selectMonths(disk, { step: "quarterly", from: "2021-01" })).toEqual({ months: [], notIngested: [] });
    expect(selectMonths(disk, { months: ["2020-02", "2019-01"] })).toEqual({ months: ["2019-01", "2020-02"], notIngested: ["2019-01"] });
    expect(selectMonths([], {})).toEqual({ months: [], notIngested: [] });
  });

  it("a dry run needs no plan and no network: rendered months only, gaps and off-step months left out", async () => {
    const fetch = vi.fn(async () => { throw new Error("offline"); });
    vi.stubGlobal("fetch", fetch);
    const { out } = await brandDir({ "2020-01": "ok", "2020-02": "ok", "2020-04": "gap", "2020-07": "ok" });
    const base = { url: "https://example.com", provider: "brandlore" as const, out, dryRun: true };
    expect(await extractBrand(base)).toMatchObject({ months: 2 });
    expect(await extractBrand({ ...base, step: "monthly" })).toMatchObject({ months: 3 });
    expect(await extractBrand({ ...base, from: "2020-04" })).toMatchObject({ months: 1 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
