/**
 * Logo identity and the logo fields of an extraction record, shared by detection and the series loader.
 */
import { createHash } from "node:crypto";
import type { BrandSystem } from "../extract/schema.js";
import { svgGeometryHash } from "../util/svghash.js";
import { normaliseLogoSource, type LogoTier } from "./eras.js";

/**
 * Logo identity (#107). For SVG only the geometry counts (util/svghash.ts, shared with the icon families): path data,
 * polygon points and the rect/circle/ellipse/line attributes, numbers rounded to two decimals; viewBox, ids, hrefs,
 * fills, classes and data-* are build churn and are ignored. An SVG with no geometry (an <image> or <use>) hashes its
 * stripped markup; a raster hashes its bytes.
 */
export function logoHash(bytes: Buffer, format: string): string {
  if (format === "svg") return svgGeometryHash(bytes.toString("utf8"));
  return createHash("sha1").update(bytes.toString("base64")).digest("hex").slice(0, 16);
}

/**
 * Tier and normalised source of the extract record's logo, read defensively: the extract package may write
 * brand.logo.tier and brand.logo.source; older records carry only file and format. A favicon tier is kept as such
 * and never compared as a logo.
 */
export function readLogoMeta(logo: BrandSystem["logo"] | undefined): { tier: LogoTier; source?: string } | undefined {
  if (!logo?.file) return undefined;
  const x = logo as { format?: string; tier?: unknown; source?: unknown };
  const tier: LogoTier = x.tier === "markup" || x.tier === "bytes" || x.tier === "favicon" ? x.tier : x.format === "svg" ? "markup" : "bytes";
  const source = typeof x.source === "string" && x.source ? normaliseLogoSource(x.source) : undefined;
  return { tier, source };
}
