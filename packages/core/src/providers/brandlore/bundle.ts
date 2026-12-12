/**
 * Make a Stage 1 snapshot self-contained: inline the stored stylesheets so a local browser renders
 * it with zero archive traffic. Dembrandt is URL-in only, so this file is what we serve to it.
 */
export interface StyleIndexEntry { file: string; url: string }

const LINK_RE = /<link\b[^>]*rel=["'][^"']*stylesheet[^"']*["'][^>]*>/gi;
const HREF_RE = /href=["']([^"']+)["']/i;
/** Absolute, protocol-relative or root-relative archive prefix: pages link `https://web.archive.org/web/<ts>cs_/…`, `//web.archive.org/web/…` or `/web/<ts>cs_/…`. */
const ARCHIVE_PREFIX = /^(?:(?:https?:)?\/\/web\.archive\.org)?\/web\/\d{1,14}[a-z_]*\//i;

/** The asset's own URL without the archive's timestamp prefix or query string, so two captures of one file match. */
export function assetKey(url: string): string {
  return url.replace(ARCHIVE_PREFIX, "").split("?")[0].split("#")[0];
}

export function bundleSnapshot(html: string, index: StyleIndexEntry[], readCss: (file: string) => string): { html: string; inlined: number; dropped: number } {
  const byKey = new Map(index.map((e) => [assetKey(e.url), e.file]));
  let inlined = 0;
  let dropped = 0;
  const out = html.replace(LINK_RE, (tag) => {
    const href = HREF_RE.exec(tag)?.[1] ?? "";
    const file = byKey.get(assetKey(href));
    if (!file) { dropped++; return ""; }
    inlined++;
    return `<style data-brandlore-inlined="${file}">${readCss(file).replace(/<\/style/gi, "<\\/style")}</style>`;
  });
  return { html: out, inlined, dropped };
}
