import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";

// renormalise loads .env; here it must not read the real one, and the test checks that it is asked to.
vi.mock("../src/util/env.js", async (orig) => ({ ...(await orig<typeof import("../src/util/env.js")>()), loadEnv: vi.fn(() => ({})) }));
const { loadEnv } = await import("../src/util/env.js");
const { renormalise, restyleStopReason } = await import("../src/extract/run.js");
const { captureHints } = await import("../src/providers/brandlore/index.js");
import { dembrandtLogoBytes, normaliseDembrandt } from "../src/providers/brandlore/dembrandt.js";

const dembrandt = JSON.parse(readFileSync(new URL("./fixtures/dembrandt-stripe-2024-06.json", import.meta.url), "utf8"));

describe("normaliseDembrandt on the real Stripe 2024-06 local run", () => {
  const b = normaliseDembrandt(dembrandt);
  it("reads the brand colour, text and surface, and derives cta", () => {
    expect(b.colors).toMatchObject({ primary: "#635BFF", surface: "#F6F9FC", text: "#425466" });
    expect(b.colors.cta).toBe("#0A2540");
    expect(b.colors.palette[0].share).toBeGreaterThan(0);
  });
  it("reads type from heading and body contexts, radius from the CTA button, shadows and evidence", () => {
    expect(b.type.heading.family).toBe("sohne-var");
    expect(b.type.body.family).toBe("sohne-var");
    expect(["small", "medium", "large", "full"]).toContain(b.shape.radius);
    expect(b.evidence?.radius_source).toMatch(/CTA button/);
    expect(b.elevation.shadowDepth).toBe(3);
    expect(b.evidence?.primary).toMatch(/cta/i);
  });
  it("extracts the inline svg logo", () => {
    const logo = dembrandtLogoBytes(dembrandt);
    expect(logo?.format).toBe("svg");
    expect(logo?.bytes.toString("utf8").startsWith("<svg")).toBe(true);
  });
});

describe("captureHints reads the render that passed (#14)", () => {
  it("takes the ok attempt with the picked timestamp, not a broken render of the same capture", async () => {
    const dir = await mkdtemp(join(tmpdir(), "brandlore-hints-"));
    try {
      const cta = (text: string) => [{ text, href: "", className: "", type: "", area: 9000, top: 300, height: 40, backgroundColor: "rgb(99, 91, 255)", color: "#fff", borderRadius: "4px", boxShadow: "none", fontWeight: "600" }];
      await writeFile(join(dir, "meta.json"), JSON.stringify({
        month: "2020-01", status: "ok", picked: { timestamp: "20200115000000", digest: "d", archiveUrl: "u" }, viewport: { width: 1440, height: 900 },
        attempts: [
          { timestamp: "20200115000000", result: "broken", reason: "blank_page", facts: { ctaCandidates: cta("from the broken render"), buttonRadii: { none: 1 } } },
          { timestamp: "20200115000000", result: "ok", facts: { ctaCandidates: cta("from the ok render"), buttonRadii: { small: 1 } } },
        ],
      }));
      const h = await captureHints(dir);
      expect(h.ctaCandidates?.[0].text).toBe("from the ok render");
      expect(h.buttonRadii).toEqual({ small: 1 });
      expect(h.viewportHeight).toBe(900);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("renormalise --restyle (auth, quota and the missing .env)", () => {
  const hero = (() => { const img = new PNG({ width: 64, height: 40 }); img.data.fill(255); return PNG.sync.write(img); })();
  async function fixture(): Promise<string> {
    const out = await mkdtemp(join(tmpdir(), "brandlore-restyle-"));
    const root = join(out, "example.com");
    for (const month of ["2020-01", "2020-04"]) {
      const dir = join(root, "snapshots", month);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "hero.png"), hero);
      await writeFile(join(dir, "page.html"), "<html><body><h1>Example</h1></body></html>");
      await mkdir(join(root, "extract", "brandlore"), { recursive: true });
      await mkdir(join(root, "raw", "brandlore"), { recursive: true });
      await writeFile(join(root, "raw", "brandlore", `${month}.json`), JSON.stringify({ dembrandt }));
      await writeFile(join(root, "extract", "brandlore", `${month}.json`), JSON.stringify({ month, provider: "brandlore", status: "ok", source: { kind: "run", url: "https://web.archive.org/web/20200115000000if_/https://example.com/", startedAt: "", ms: 0, cost: {} }, fingerprint: { tokenHash: "t", heroHash: "h" }, brand: normaliseDembrandt(dembrandt) }));
    }
    return out;
  }
  const failingClient = (err: unknown) => { const calls = { n: 0 }; return { calls, client: { messages: { parse: async () => { calls.n++; throw err; } } } as unknown as Anthropic }; };

  it("classifies the errors every later month would hit too", () => {
    expect(restyleStopReason(Object.assign(new Error("invalid x-api-key"), { status: 401 }))?.kind).toBe("auth");
    expect(restyleStopReason(Object.assign(new Error("permission denied"), { status: 403 }))?.kind).toBe("auth");
    expect(restyleStopReason(Object.assign(new Error("Your credit balance is too low to access the Anthropic API."), { status: 400 }))?.kind).toBe("quota");
    // The SDK throws this without a status when no key reached it: the bug from the last data run.
    expect(restyleStopReason(new Error('Could not resolve authentication method. Expected one of apiKey, authToken, credentials, config, or profile to be set.'))?.kind).toBe("auth");
    expect(restyleStopReason(Object.assign(new Error("Overloaded"), { status: 529 }))).toBeUndefined();
    expect(restyleStopReason(new Error("style pass returned no result (refusal)"))).toBeUndefined();
  });

  it("loads .env, stops at the first auth error, still rebuilds every month, and fails with one message", async () => {
    const out = await fixture();
    try {
      vi.mocked(loadEnv).mockClear();
      const { calls, client } = failingClient(new Error("Could not resolve authentication method. Expected one of apiKey, authToken, credentials, config, or profile to be set."));
      await expect(renormalise({ url: "https://example.com", out, provider: "brandlore", restyle: true, client })).rejects.toThrow(/restyle stopped at 2020-01 \(auth\).*ANTHROPIC_API_KEY/);
      expect(loadEnv).toHaveBeenCalled();
      expect(calls.n).toBe(1);
      const rec = JSON.parse(await readFile(join(out, "example.com", "extract", "brandlore", "2020-04.json"), "utf8"));
      expect(rec.status).toBe("ok");
      expect(rec.brand.style.features).toBeDefined(); // enrich ran on the rebuild
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("keeps calling after an error that is about one month only", async () => {
    const out = await fixture();
    try {
      const { calls, client } = failingClient(new Error("style pass returned no result (refusal)"));
      await expect(renormalise({ url: "https://example.com", out, provider: "brandlore", restyle: true, client })).resolves.toMatchObject({ rebuilt: 2 });
      expect(calls.n).toBe(2);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
