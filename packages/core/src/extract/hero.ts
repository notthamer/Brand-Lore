/**
 * What the hero screenshot says about surface treatment, measured on a pixel grid: how much of the viewport
 * is ink, how much is a smooth colour ramp (gradient), how much is busy (photo), how dark it is. Stylesheets
 * list what a design system can do; the screenshot shows what this page did.
 */
import { PNG } from "pngjs";
import { normaliseHex } from "./schema.js";

export interface HeroStats {
  inkCoverage: number;
  /** Share of sampled pixels inside a linear colour ramp: the step to the next sample repeats (second difference ~0). Photos fail this, CSS gradients pass. */
  gradientArea: number;
  /** Share of sampled pixels on hard edges; photography and dense UI score high, flat colour low. */
  edgeShare: number;
  darkShare: number;
  /** Distinct 30° hue buckets holding ≥ 2% of sampled pixels at real saturation: what the viewport's colour count is, images included. */
  hueCount: number;
  /** Mean HSV saturation of the sampled pixels, 0..1. */
  colourfulness: number;
  composition: "left" | "centred" | "right" | "split" | "full-bleed";
}

export function heroStats(png: Buffer, surfaceHex: string): HeroStats | undefined {
  let img: PNG;
  try { img = PNG.sync.read(png); } catch { return undefined; }
  const s = normaliseHex(surfaceHex) ?? "#FFFFFF";
  const sr = parseInt(s.slice(1, 3), 16), sg = parseInt(s.slice(3, 5), 16), sb = parseInt(s.slice(5, 7), 16);
  const step = 4;
  const w = img.width, h = img.height, d = img.data;
  const px = (x: number, y: number) => { const i = (w * y + x) << 2; return [d[i], d[i + 1], d[i + 2]] as const; };
  const dist = (a: readonly [number, number, number], b: readonly [number, number, number]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  let total = 0, ink = 0, left = 0, right = 0, smooth = 0, edge = 0, dark = 0, satSum = 0;
  const hueBuckets = new Array<number>(12).fill(0);
  const hsv = (p: readonly [number, number, number]) => {
    const r = p[0] / 255, g = p[1] / 255, b = p[2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const sat = max === 0 ? 0 : d / max;
    let hue = 0;
    if (d > 0) {
      if (max === r) hue = ((g - b) / d) % 6; else if (max === g) hue = (b - r) / d + 2; else hue = (r - g) / d + 4;
      hue = (hue * 60 + 360) % 360;
    }
    return { hue, sat, val: max };
  };
  const third = w / 3;
  const stride = 10;
  // A ramp: the per-channel step from p0→p1 repeats from p1→p2 (within tolerance) and is small but not zero.
  const ramp = (p0: readonly [number, number, number], p1: readonly [number, number, number], p2: readonly [number, number, number]) => {
    let d1 = 0, curvature = 0;
    for (let c = 0; c < 3; c++) { const a = p1[c] - p0[c], b = p2[c] - p1[c]; d1 += Math.abs(a); curvature += Math.abs(a - b); }
    return d1 >= 2 && d1 <= 60 && curvature <= 3;
  };
  for (let y = Math.floor(h * 0.08); y < h - 2 * stride; y += step) {
    for (let x = 0; x < w - 2 * stride; x += step) {
      const p = px(x, y);
      total++;
      if (dist(p, [sr, sg, sb]) > 60) { ink++; if (x < third) left++; else if (x >= 2 * third) right++; }
      if (p[0] + p[1] + p[2] < 180) dark++;
      const c = hsv(p);
      satSum += c.sat;
      if (c.sat >= 0.3 && c.val >= 0.2) hueBuckets[Math.floor(c.hue / 30) % 12]++;
      if (ramp(p, px(x + stride, y), px(x + 2 * stride, y)) || ramp(p, px(x, y + stride), px(x, y + 2 * stride))) smooth++;
      else if (dist(p, px(x + step, y)) > 90 || dist(p, px(x, y + step)) > 90) edge++;
    }
  }
  if (!total) return undefined;
  const inkCoverage = +(ink / total).toFixed(3);
  const leftShare = ink ? left / ink : 0, rightShare = ink ? right / ink : 0;
  const composition = inkCoverage > 0.8 ? "full-bleed" : leftShare > 0.5 ? "left" : rightShare > 0.5 ? "right" : leftShare > 0.3 && rightShare > 0.3 ? "split" : "centred";
  const hueCount = hueBuckets.filter((n) => n / total >= 0.02).length;
  return { inkCoverage, gradientArea: +(smooth / total).toFixed(3), edgeShare: +(edge / total).toFixed(3), darkShare: +(dark / total).toFixed(3), hueCount, colourfulness: +(satSum / total).toFixed(3), composition };
}

/**
 * How much of the hero each palette colour covers, as a share of sampled pixels. Each sample goes to the
 * nearest palette colour within a small RGB distance; pixels inside photos and gradients mostly match nothing
 * and are left out, which is the point: a colour's area is where it is used flat.
 */
export function paletteAreas(png: Buffer, hexes: string[], maxDistance = 24): Record<string, number> {
  let img: PNG;
  try { img = PNG.sync.read(png); } catch { return {}; }
  const targets = hexes.map((h) => normaliseHex(h) ?? "#000000").map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)] as const);
  const counts = new Array<number>(hexes.length).fill(0);
  const step = 3;
  let total = 0;
  for (let y = 0; y < img.height; y += step) {
    for (let x = 0; x < img.width; x += step) {
      const i = (img.width * y + x) << 2;
      total++;
      let best = -1, bestD = maxDistance + 1;
      for (let k = 0; k < targets.length; k++) {
        const t = targets[k];
        const d = Math.abs(img.data[i] - t[0]) + Math.abs(img.data[i + 1] - t[1]) + Math.abs(img.data[i + 2] - t[2]);
        if (d < bestD) { bestD = d; best = k; }
      }
      if (best >= 0) counts[best]++;
    }
  }
  const out: Record<string, number> = {};
  if (!total) return out;
  hexes.forEach((h, k) => { out[h] = +(counts[k] / total).toFixed(4); });
  return out;
}
