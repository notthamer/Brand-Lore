import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "tldts";
import type Anthropic from "@anthropic-ai/sdk";
import type { BrandProvider, ExtractInput, ExtractOutput, RestyleInput } from "../types.js";
import { bundleSnapshot } from "./bundle.js";
import { archivedAsset, faviconBytes, logoBytes, logoBytesOrFetch, normaliseLogoSource, type PageReading, type FaviconRecord, type LogoRecord } from "./reading.js";
import { PageReader } from "./measure.js";
import { assembleBrand, cachedLogoRecords, cachedReading, readSnapshotInputs, type BrandInputs, type BrandLoreRaw, type SnapshotInputs } from "./assemble.js";
import { StyleGate } from "./stylegate.js";
import type { Cost, Degradation } from "../../extract/schema.js";
import { log } from "../../util/log.js";

export { captureHints } from "./assemble.js";

export interface BrandLoreOptions {
  /** Run the Claude style pass. Default true. */
  llm?: boolean;
  model?: string;
  /** Tests: the Anthropic client for the style pass. */
  client?: Anthropic;
  /** Tests: stands in for the browser that measures the page. */
  read?: (html: string, heroPng?: Buffer) => Promise<PageReading>;
}

/**
 * Our provider: the verified snapshot with its stylesheets inlined, measured by our own reader (measure.ts), then one
 * Claude call for the style layer. Nothing is fetched but a logo that is an image file. A page that cannot be
 * measured fails the month (it retries on the next run); a missing style answer leaves the month ok but degraded (#8).
 */
/** The site's own name, from its address: github for https://web.archive.org/web/2021/https://github.com/. */
export const ownName = (archiveUrl: string): string => parse(/\/web\/\d+[a-z_]*\/(.+)$/.exec(archiveUrl)?.[1] ?? archiveUrl).domainWithoutSuffix ?? "";

/** The logo this month already has on disk, when it came from the same address: measuring a month again downloads nothing twice. */
export async function savedLogo(assetDir: string, month: string, url: string | undefined): Promise<{ bytes: Buffer; format: string; tier: "bytes"; source?: string } | undefined> {
  const source = url && !url.startsWith("data:") ? normaliseLogoSource(url) : undefined;
  if (!source) return undefined;
  try {
    const old = (JSON.parse(await readFile(join(assetDir, `${month}.json`), "utf8")) as { brand?: { logo?: LogoRecord } }).brand?.logo;
    return old?.source === source && old.tier === "bytes" ? { bytes: await readFile(join(assetDir, old.file)), format: old.format, tier: "bytes", source } : undefined;
  } catch { return undefined; }
}

export class BrandLoreProvider implements BrandProvider {
  readonly name = "brandlore" as const;
  private readonly reader = new PageReader();
  private readonly gate: StyleGate;

  constructor(private readonly opts: BrandLoreOptions) {
    this.gate = new StyleGate({ model: opts.model, client: opts.client });
  }

  styleStop() { return this.gate.stop; }

  /** The month's page, measured: the stylesheets inlined, the page opened from memory. */
  private async readMonth(input: ExtractInput, snap: SnapshotInputs, raw: BrandLoreRaw): Promise<PageReading> {
    let cssBytes = 0;
    const read = new Set<string>();
    const bundled = bundleSnapshot(snap.html, snap.index, (file) => {
      const css = snap.cssByFile.get(file) ?? "";
      if (!read.has(file)) { read.add(file); cssBytes += Buffer.byteLength(css); }
      return css;
    });
    raw.bundle = { inlined: bundled.inlined, dropped: bundled.dropped, cssBytes };
    if (bundled.inlined > 0 && cssBytes === 0) throw new Error(`${input.month}: ${bundled.inlined} stylesheets matched but no CSS bytes were read`);
    const reading = this.opts.read ? await this.opts.read(bundled.html, snap.heroPng) : await this.reader.read(bundled.html, snap.heroPng, ownName(input.archiveUrl));
    if (reading.logo?.url) reading.logo.url = archivedAsset(reading.logo.url, input.archiveUrl);
    return reading;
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
    const reading = await this.readMonth(input, snap, raw);
    raw.reading = reading;

    // The logo carries its tier (markup | bytes) and normalised source for the detector; a favicon is never the
    // logo and goes in its own field. Both are still written as files beside the extraction.
    let logo: LogoRecord | undefined;
    let favicon: FaviconRecord | undefined;
    const mark = logoBytes(reading, snap.html) ?? await savedLogo(input.assetDir, input.month, reading.logo?.url) ?? await logoBytesOrFetch(reading, snap.html);
    if (mark) {
      await mkdir(input.assetDir, { recursive: true });
      const file = `${input.month}.logo.${mark.format}`;
      await writeFile(join(input.assetDir, file), mark.bytes);
      logo = { file, format: mark.format, tier: mark.tier, ...(mark.source ? { source: mark.source } : {}) };
    }
    const icon = faviconBytes(reading);
    if (icon) {
      await mkdir(input.assetDir, { recursive: true });
      const file = `${input.month}.favicon.${icon.format}`;
      await writeFile(join(input.assetDir, file), icon.bytes);
      favicon = { file, format: icon.format };
    }

    const inputs: BrandInputs = { reading, snapshot: snap, logo, favicon };
    const s = input.style ? { cost: { usd: 0 }, style: input.style, model: undefined, degraded: undefined } : await this.styleStep(input.month, inputs, 0);
    raw.style = s.style;
    const style = s.style && !("error" in s.style) ? s.style : undefined;
    return { brand: assembleBrand(inputs, style), raw, cost: s.cost, ms: Date.now() - t0, model: s.model, ...(s.degraded ? { degraded: s.degraded } : {}) };
  }

  /** A degraded month again, from the cached reading and the stored snapshot: one style call, nothing measured (#8). */
  async restyle(input: RestyleInput): Promise<ExtractOutput> {
    const t0 = Date.now();
    const cached = (input.raw ?? {}) as BrandLoreRaw;
    const reading = cachedReading(cached);
    if (!reading) throw new Error(`${input.month}: no cached reading to restyle`);
    const snap = await readSnapshotInputs(input.snapshotDir, input.month);
    const inputs: BrandInputs = { reading, snapshot: snap, ...cachedLogoRecords(input.previous, reading) };
    const raw: BrandLoreRaw = { ...cached };
    const s = await this.styleStep(input.month, inputs, input.tries);
    raw.style = s.style;
    const style = s.style && !("error" in s.style) ? s.style : undefined;
    return { brand: assembleBrand(inputs, style), raw, cost: s.cost, ms: Date.now() - t0, model: s.model, ...(s.degraded ? { degraded: s.degraded } : {}) };
  }

  async close(): Promise<void> {
    await this.reader.close();
  }
}
