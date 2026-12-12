import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import type { BrandProvider, ExtractInput, ExtractOutput, RestyleInput } from "../types.js";
import { bundleSnapshot } from "./bundle.js";
import { dembrandtFaviconBytes, dembrandtLogoBytesOrFetch, runDembrandt, startStaticServer, type DembrandtResult, type FaviconRecord, type LogoRecord } from "./dembrandt.js";
import { assembleBrand, cachedLogoRecords, readSnapshotInputs, type BrandInputs, type BrandLoreRaw, type SnapshotInputs } from "./assemble.js";
import { StyleGate } from "./stylegate.js";
import type { Cost, Degradation } from "../../extract/schema.js";
import { log } from "../../util/log.js";

export { captureHints } from "./assemble.js";

export interface BrandLoreOptions {
  /** Directory the local server serves bundles from (data/<slug>/extract/bundles). */
  bundleDir: string;
  /** Where `npx dembrandt` resolves (the core package directory). */
  cwd: string;
  /** "local" serves our verified snapshot (default); "archive" points Dembrandt at the archive URL, for checks. */
  source?: "local" | "archive";
  /** Run the Claude style pass. Default true. */
  llm?: boolean;
  model?: string;
  /** Tests: the Anthropic client for the style pass. */
  client?: Anthropic;
  /** Tests: stands in for the Dembrandt CLI. */
  dembrandt?: (url: string, opts: { cwd: string }) => Promise<DembrandtResult>;
}

/**
 * Our provider: our verified snapshot, bundled and served on localhost, read by Dembrandt for tokens and
 * roles, then one Claude call for the style layer. Zero archive traffic, zero credits. A Dembrandt failure
 * fails the month (it retries on the next run); a missing style answer leaves the month ok but degraded (#8).
 */
export class BrandLoreProvider implements BrandProvider {
  readonly name = "brandlore" as const;
  private server?: Awaited<ReturnType<typeof startStaticServer>>;
  private readonly gate: StyleGate;

  constructor(private readonly opts: BrandLoreOptions) {
    this.gate = new StyleGate({ model: opts.model, client: opts.client });
  }

  private async serverUrl(): Promise<string> {
    if (!this.server) {
      await mkdir(this.opts.bundleDir, { recursive: true });
      this.server = await startStaticServer(this.opts.bundleDir);
    }
    return this.server.url;
  }

  styleStop() { return this.gate.stop; }

  /** Dembrandt on the month: the snapshot bundled and served locally, or the archive URL. The bundle is removed once Dembrandt returns (#9). */
  private async dembrandt(input: ExtractInput, snap: SnapshotInputs, raw: BrandLoreRaw): Promise<DembrandtResult> {
    const run = this.opts.dembrandt ?? runDembrandt;
    if ((this.opts.source ?? "local") !== "local") return run(input.archiveUrl, { cwd: this.opts.cwd });
    let cssBytes = 0;
    const read = new Set<string>();
    const bundled = bundleSnapshot(snap.html, snap.index, (file) => {
      const css = snap.cssByFile.get(file) ?? "";
      if (!read.has(file)) { read.add(file); cssBytes += Buffer.byteLength(css); }
      return css;
    });
    raw.bundle = { inlined: bundled.inlined, dropped: bundled.dropped, cssBytes };
    if (bundled.inlined > 0 && cssBytes === 0) throw new Error(`${input.month}: ${bundled.inlined} stylesheets matched but no CSS bytes were read`);
    await mkdir(this.opts.bundleDir, { recursive: true });
    const name = `${input.month}.bundle.html`;
    const path = join(this.opts.bundleDir, name);
    await writeFile(path, bundled.html);
    // Nothing reads the bundle after Dembrandt (renormalise, detect and recheck read page.html and styles/), and
    // bundleSnapshot rebuilds it from them on demand; kept, the bundles were 113 of 754 MB on four brands.
    try {
      return await run(`${await this.serverUrl()}/${name}`, { cwd: this.opts.cwd });
    } finally {
      await unlink(path).catch(() => {});
    }
  }

  /** The style pass on the brand it judges, through the run's gate; on no answer the month's Degradation and the raw's error. */
  private async styleStep(month: string, inputs: BrandInputs, tries: number): Promise<{ cost: Cost; model?: string; degraded?: Degradation[]; style?: BrandLoreRaw["style"] }> {
    if (!(this.opts.llm ?? true)) {
      const reason = "style pass off (--no-llm)";
      return { cost: { usd: 0 }, degraded: [{ step: "style", reason, tries }], style: { error: reason } };
    }
    const out = await this.gate.run(month, inputs.snapshot.heroPng, assembleBrand(inputs), tries);
    if (out.style) return { cost: out.cost, model: out.model, style: out.style };
    log.warn(`${month} style pass ${out.called ? "failed" : "skipped"}: ${out.degraded!.reason}; cached as degraded, the next extract restyles it`);
    return { cost: out.cost, degraded: [out.degraded!], style: { error: out.degraded!.reason } };
  }

  async extract(input: ExtractInput): Promise<ExtractOutput> {
    const t0 = Date.now();
    const raw: BrandLoreRaw = {};
    const snap = await readSnapshotInputs(input.snapshotDir, input.month);
    const dembrandt = await this.dembrandt(input, snap, raw);
    raw.dembrandt = dembrandt;

    // The logo carries its tier (markup | bytes) and normalised source for the detector; a favicon is never the
    // logo and goes in its own field. Both are still written as files beside the extraction.
    let logo: LogoRecord | undefined;
    let favicon: FaviconRecord | undefined;
    const logoBytes = await dembrandtLogoBytesOrFetch(dembrandt, snap.html);
    if (logoBytes) {
      await mkdir(input.assetDir, { recursive: true });
      const file = `${input.month}.logo.${logoBytes.format}`;
      await writeFile(join(input.assetDir, file), logoBytes.bytes);
      logo = { file, format: logoBytes.format, tier: logoBytes.tier, ...(logoBytes.source ? { source: logoBytes.source } : {}) };
    }
    const faviconBytes = dembrandtFaviconBytes(dembrandt);
    if (faviconBytes) {
      await mkdir(input.assetDir, { recursive: true });
      const file = `${input.month}.favicon.${faviconBytes.format}`;
      await writeFile(join(input.assetDir, file), faviconBytes.bytes);
      favicon = { file, format: faviconBytes.format };
    }

    const inputs: BrandInputs = { dembrandt, snapshot: snap, logo, favicon };
    const s = await this.styleStep(input.month, inputs, 0);
    raw.style = s.style;
    const style = s.style && !("error" in s.style) ? s.style : undefined;
    return { brand: assembleBrand(inputs, style), raw, cost: s.cost, ms: Date.now() - t0, model: s.model, ...(s.degraded ? { degraded: s.degraded } : {}) };
  }

  /** A degraded month again, from the cached Dembrandt output and the stored snapshot: no Dembrandt run, one style call (#8). */
  async restyle(input: RestyleInput): Promise<ExtractOutput> {
    const t0 = Date.now();
    const cached = (input.raw ?? {}) as BrandLoreRaw;
    if (!cached.dembrandt) throw new Error(`${input.month}: no cached Dembrandt output to restyle`);
    const snap = await readSnapshotInputs(input.snapshotDir, input.month);
    const inputs: BrandInputs = { dembrandt: cached.dembrandt, snapshot: snap, ...cachedLogoRecords(input.previous, cached.dembrandt) };
    const raw: BrandLoreRaw = { ...cached };
    const s = await this.styleStep(input.month, inputs, input.tries);
    raw.style = s.style;
    const style = s.style && !("error" in s.style) ? s.style : undefined;
    return { brand: assembleBrand(inputs, style), raw, cost: s.cost, ms: Date.now() - t0, model: s.model, ...(s.degraded ? { degraded: s.degraded } : {}) };
  }

  async close(): Promise<void> {
    await this.server?.close();
    this.server = undefined;
  }
}
