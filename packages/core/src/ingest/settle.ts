// Has the first screen finished arriving? An archived page's assets all come through the Wayback Machine, which on a slow day
// serves a hero video, a logo or a web font long after the HTML. A screenshot taken before they arrive compares blank heroes and
// finds "nothing changed" (2026-12-10: 2 of 5 months shot black before the hero video played; 16 of 28 hero-video
// months across 14 brands). The renderer waits for the first screen's media, then until two frames in a row barely differ.
import { PNG } from "pngjs";
import type { RenderFacts } from "./types.js";

/** The grid a frame is reduced to before two frames are compared: coarse enough to ignore anti-aliasing and a blinking caret. */
export const SETTLE_GRID = { cols: 48, rows: 30 };
/** A cell counts as changed when its mean brightness moves by more than this (0..1). */
export const CELL_DELTA = 0.08;
/** Two frames are the same screen when fewer than this share of cells changed. */
export const STABLE_SHARE = 0.02;

/** Mean brightness (0..1) of each cell of a PNG laid over SETTLE_GRID. Undefined when the bytes are not a PNG. */
export function sampleLuma(png: Buffer, cols = SETTLE_GRID.cols, rows = SETTLE_GRID.rows): Float32Array | undefined {
  let img: PNG;
  try { img = PNG.sync.read(png); } catch { return undefined; }
  const out = new Float32Array(cols * rows), n = new Uint32Array(cols * rows), { width, height, data } = img;
  // every second pixel each way is plenty for a mean over a 30 x 30 px cell
  for (let y = 0; y < height; y += 2) {
    const cy = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4, c = cy * cols + Math.min(cols - 1, Math.floor((x * cols) / width));
      out[c] += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255; n[c]++;
    }
  }
  for (let c = 0; c < out.length; c++) out[c] = n[c] ? out[c] / n[c] : 0;
  return out;
}

/** The share (0..1) of cells whose brightness moved by more than CELL_DELTA between two sampled frames. */
export function frameChange(a: Float32Array, b: Float32Array, delta = CELL_DELTA): number {
  if (a.length !== b.length || !a.length) return 1;
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > delta) changed++;
  return changed / a.length;
}

/** How many first-screen pictures had not arrived when the page was shot; 0 for a render without the settle step. */
export const picturesMissing = (facts: Pick<RenderFacts, "settle"> | undefined): number => facts?.settle?.imagesBroken ?? 0;

/**
 * Why a captured month's first screen may not be what a visitor saw, or undefined. A render with the settle step says so itself
 * (a hero video that never reached a frame, first-screen images that never loaded); an older render is suspect when a video
 * filling a fifth of the first screen or more was not playing when it was shot (it may have shown nothing yet).
 */
export function unsettledReason(facts: Pick<RenderFacts, "settle" | "motionProbe"> | undefined): "video_not_ready" | "images_broken" | "video_not_playing" | undefined {
  if (!facts) return undefined;
  if (facts.settle) {
    if (!facts.settle.videosReady) return "video_not_ready";
    if (facts.settle.imagesBroken > 0) return "images_broken";
    return undefined;
  }
  const big = (facts.motionProbe?.videos ?? []).filter((v) => (v.viewportShare ?? 0) >= 0.2);
  return big.length && !big.some((v) => v.playing) ? "video_not_playing" : undefined;
}
