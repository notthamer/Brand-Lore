import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { frameChange, sampleLuma, STABLE_SHARE, unsettledReason } from "../src/ingest/settle.js";

/** A w x h PNG filled by fill(x, y) -> grey level 0..255. */
function png(w: number, h: number, fill: (x: number, y: number) => number): Buffer {
  const p = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, v = fill(x, y); p.data[i] = p.data[i + 1] = p.data[i + 2] = v; p.data[i + 3] = 255; }
  return PNG.sync.write(p);
}

describe("sampleLuma and frameChange", () => {
  it("the same frame has not changed", () => {
    const a = sampleLuma(png(144, 90, (x) => (x < 72 ? 0 : 255)))!;
    expect(frameChange(a, a)).toBe(0);
  });
  it("a hero that arrives is a change", () => {
    const black = sampleLuma(png(144, 90, () => 20))!, arrived = sampleLuma(png(144, 90, (x, y) => (y > 20 && y < 70 ? 230 : 20)))!;
    expect(frameChange(black, arrived)).toBeGreaterThan(0.4);
  });
  it("a small moving element (a caret, a ticker digit) is still a settled screen", () => {
    const a = sampleLuma(png(144, 90, () => 255))!, b = sampleLuma(png(144, 90, (x, y) => (x < 3 && y < 3 ? 0 : 255)))!;
    expect(frameChange(a, b)).toBeLessThan(STABLE_SHARE);
  });
  it("a faint shimmer below the cell delta is not a change", () => {
    const a = sampleLuma(png(144, 90, () => 120))!, b = sampleLuma(png(144, 90, () => 132))!;
    expect(frameChange(a, b)).toBe(0);
  });
  it("bytes that are not a PNG sample to nothing", () => {
    expect(sampleLuma(Buffer.from("not a png"))).toBeUndefined();
  });
  it("frames of different sizes never count as stable", () => {
    expect(frameChange(new Float32Array(4), new Float32Array(6))).toBe(1);
  });
});

describe("unsettledReason", () => {
  const video = (viewportShare: number, playing: boolean) => ({ autoplay: false, muted: true, loop: true, top: 0, width: 1440, height: 900, viewportShare, hasPoster: false, playing });
  const mp = (videos: ReturnType<typeof video>[]) => ({ motionProbe: { videos } }) as unknown as Parameters<typeof unsettledReason>[0] & object;
  it("an older render with a big hero video not playing is suspect", () => {
    expect(unsettledReason(mp([video(1, false)]))).toBe("video_not_playing");
  });
  it("a big video that played, or only small videos, is fine", () => {
    expect(unsettledReason(mp([video(1, true), video(1, false)]))).toBeUndefined();
    expect(unsettledReason(mp([video(0.05, false)]))).toBeUndefined();
    expect(unsettledReason(mp([]))).toBeUndefined();
  });
  it("a settled render speaks for itself, whatever its videos were doing", () => {
    expect(unsettledReason({ settle: { ms: 900, imagesBroken: 0, videosReady: true, stable: true }, ...mp([video(1, false)]) } as never)).toBeUndefined();
    expect(unsettledReason({ settle: { ms: 30000, imagesBroken: 0, videosReady: false, stable: false } } as never)).toBe("video_not_ready");
    expect(unsettledReason({ settle: { ms: 30000, imagesBroken: 2, videosReady: true, stable: true } } as never)).toBe("images_broken");
  });
  it("no facts, no verdict", () => { expect(unsettledReason(undefined)).toBeUndefined(); });
});

import { dembrandtLogoBytesOrFetch } from "../src/providers/brandlore/dembrandt.js";

describe("dembrandtLogoBytesOrFetch", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
  const url = "https://web.archive.org/web/20260722202307im_/https://cdn.example.com/taste_Logo.svg";
  const res = (body: string, type: string, status = 200) => new Response(body, { status, headers: { "content-type": type } });
  it("fetches a logo Dembrandt found but could not read", async () => {
    const got = await dembrandtLogoBytesOrFetch({ logo: { url } } as never, "", async () => res(svg, "image/svg+xml"));
    expect(got?.format).toBe("svg"); expect(got?.tier).toBe("bytes"); expect(got?.bytes.toString()).toContain("<svg");
  });
  it("retries once, then goes without", async () => {
    let n = 0;
    expect(await dembrandtLogoBytesOrFetch({ logo: { url } } as never, "", async () => { n++; throw new Error("timeout"); })).toBeUndefined();
    expect(n).toBe(2);
  });
  it("never fetches a live-site URL, and refuses an HTML error page dressed as the logo", async () => {
    let n = 0; const f = async () => { n++; return res("<html>error</html>", "text/html"); };
    expect(await dembrandtLogoBytesOrFetch({ logo: { url: "https://cdn.example.com/logo.svg" } } as never, "", f)).toBeUndefined();
    expect(n).toBe(0);
    expect(await dembrandtLogoBytesOrFetch({ logo: { url } } as never, "", f)).toBeUndefined();
    expect(await dembrandtLogoBytesOrFetch({ logo: { url } } as never, "", async () => res("not svg", "image/svg+xml"))).toBeUndefined();
  });
});
