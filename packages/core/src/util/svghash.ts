/**
 * SVG identity by geometry (#107), shared by the logo hash (detect/run.ts), our icon families and the Taste
 * normaliser. Only the geometry counts: path data, polygon points and the rect/circle/ellipse/line attributes,
 * numbers rounded to two decimals; viewBox, ids, hrefs, fills, classes and data-* are build churn and are ignored.
 * An SVG with no geometry (an <image> or <use>) hashes its stripped markup. Moved verbatim from logoHash, so a
 * stored logo hash and its chips are unchanged.
 */
import { createHash } from "node:crypto";

const num = (s: string) => s.replace(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi, (n) => String(Math.round(parseFloat(n) * 100) / 100));
const sha16 = (body: string) => createHash("sha1").update(body).digest("hex").slice(0, 16);

/** The string svgGeometryHash hashes: the sorted geometry, or the stripped markup when there is none. */
export function svgGeometryBody(svg: string): string {
  const geo: string[] = [];
  for (const m of svg.matchAll(/\s(?:d|points)="([^"]+)"/g)) geo.push(num(m[1].replace(/\s+/g, " ").trim()));
  for (const m of svg.matchAll(/<(rect|circle|ellipse|line)\b([^>]*)>/gi)) {
    const attrs = [...m[2].matchAll(/\s(x|y|width|height|r|rx|ry|cx|cy|x1|y1|x2|y2)="([^"]+)"/g)].map((a) => `${a[1]}=${num(a[2])}`).sort();
    geo.push(`${m[1].toLowerCase()}[${attrs.join(",")}]`);
  }
  return geo.length ? geo.sort().join("|") : svg.replace(/\s(?:style|class|id|href|xlink:href|fill|stroke|viewBox|width|height|aria-[a-z]+|data-[\w-]+)="[^"]*"/gi, "").replace(/\s+/g, "");
}

/** 16 hex characters of sha1 over svgGeometryBody: the same glyph re-emitted with other fills, sizes or ids hashes the same. */
export function svgGeometryHash(svgSource: string): string {
  return sha16(svgGeometryBody(svgSource));
}

/** The first <path>'s d in source order (double or single quotes), whitespace collapsed; undefined when there is none. */
export function firstPathData(svgSource: string): string | undefined {
  const m = /<path\b[^>]*?\sd\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(svgSource);
  const d = m ? (m[1] ?? m[2]).replace(/\s+/g, " ").trim() : "";
  return d || undefined;
}

/**
 * The geometry key of the first path alone (the first polygon or polyline's points when there is no path),
 * normalised like svgGeometryHash: the fallback join for two builds of one glyph that differ in a secondary shape.
 */
export function firstPathKey(svgSource: string): string | undefined {
  let geo = firstPathData(svgSource);
  if (!geo) {
    const p = /<(?:polygon|polyline)\b[^>]*?\spoints\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(svgSource);
    geo = p ? (p[1] ?? p[2]).replace(/\s+/g, " ").trim() || undefined : undefined;
  }
  return geo ? sha16(num(geo)) : undefined;
}
