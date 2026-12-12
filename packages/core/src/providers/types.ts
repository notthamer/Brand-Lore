import type { StyleResult } from "./brandlore/style.js";
import type { BrandSystem, Cost, Degradation, ProviderName } from "../extract/schema.js";

export interface ExtractInput {
  month: string;
  /** Stage 1 snapshot directory (page.html, styles/, hero.png, meta.json). */
  snapshotDir: string;
  /** Wayback `if_` playback URL of the picked capture. */
  archiveUrl: string;
  /** Where the provider may save files such as the logo. */
  assetDir: string;
  /** The style answer to keep: a month measured again for no reason of its own pays for no second style call. */
  style?: StyleResult;
}

export interface ExtractOutput {
  brand: BrandSystem;
  /** The provider's untouched output, cached beside the normalised result. */
  raw: unknown;
  cost: Cost;
  ms: number;
  model?: string;
  /** Steps that did not run or failed (#8); the month is still ok, and extract retries them later. */
  degraded?: Degradation[];
}

/** A cached ok month to rebuild with the style pass again, from the provider's cached raw output (#8). */
export interface RestyleInput extends ExtractInput {
  raw: unknown;
  /** The cached brand, for the logo and favicon files it already points at. */
  previous?: BrandSystem;
  /** Failed calls so far for this month's own reasons. */
  tries: number;
}

/** Every brand call goes through this. A timeline always uses one provider end to end. */
export interface BrandProvider {
  name: ProviderName;
  extract(input: ExtractInput): Promise<ExtractOutput>;
  /** Re-run only the style pass on a degraded month from the cached raw output, nothing measured again (#8). */
  restyle?(input: RestyleInput): Promise<ExtractOutput>;
  /** Set once an auth or quota error stopped the style calls for the rest of the run (#8). */
  styleStop?(): { month: string; kind: "auth" | "quota"; message: string } | undefined;
  /** Called once when a run ends, for providers that hold a server or browser open. */
  close?(): Promise<void>;
}
