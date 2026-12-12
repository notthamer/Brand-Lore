/**
 * Paths and archive links the history file does not store: they are derived from the host, the capture timestamp and
 * the month, so the core and the web derive them the same way. Asset paths are relative to brand-history.json.
 */

export type AssetKind = "hero" | "full" | "page";

const ASSET_FILES: Record<AssetKind, string> = { hero: "hero.png", full: "full.jpg", page: "page.html" };

/** Templates written into the file so a reader without this library can still build the paths. */
export const PATH_TEMPLATES = {
  hero: "snapshots/{month}/hero.png",
  full: "snapshots/{month}/full.jpg",
  page: "snapshots/{month}/page.html",
  captures: "brand-history/captures/{month}.json",
  copy: "brand-history/copy.json",
  archive: "https://web.archive.org/web/{ts}/{url}",
  archivePlayback: "https://web.archive.org/web/{ts}if_/{url}",
} as const;

export function assetPath(month: string, kind: AssetKind): string {
  return `snapshots/${month}/${ASSET_FILES[kind]}`;
}

/** The archive's page for one capture; `playback` gives the frameless if_ view the renderer loads. */
export function archiveUrl(ts: string, url: string, playback = false): string {
  return `https://web.archive.org/web/${ts}${playback ? "if_" : ""}/${url}`;
}
