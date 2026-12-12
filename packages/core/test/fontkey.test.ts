import { describe, expect, it } from "vitest";
import { fontKey } from "../src/extract/schema.js";

describe("fontKey", () => {
  it("collapses Next.js font-loader names and vendor variants to one face", () => {
    const geist = ["__geistSansFont_a1b2c3", "geistSansFont", "GeistSans", "Geist", "Geist Sans"].map(fontKey);
    expect(new Set(geist).size).toBe(1);
    const inter = ["__Inter_e7970e", "Inter", "Inter UI", "Inter Variable", "InterDisplay"].map(fontKey);
    expect(new Set(inter).size).toBe(1);
    expect(fontKey("Söhne Variable")).toBe(fontKey('sohne-var, "Helvetica Neue", Arial'));
  });
  it("keeps mono faces distinct and different faces apart", () => {
    expect(fontKey("Geist Mono")).not.toBe(fontKey("Geist"));
    expect(fontKey("Source Code Pro")).not.toBe(fontKey("Söhne"));
    expect(fontKey("Camphor")).not.toBe(fontKey("Inter"));
  });
});

// #101: non-ASCII families used to collapse to "" (every CJK face was "the same face").
describe("fontKey on native-script families", () => {
  it("gives two different CJK or Korean families different, non-empty keys", () => {
    const keys = ["游ゴシック", "游明朝", "メイリオ", "ヒラギノ角ゴ ProN", "微软雅黑", "宋体", "黑体", "맑은 고딕", "나눔명조", "Apple SD 산돌고딕 Neo"].map(fontKey);
    for (const k of keys) expect(k.length).toBeGreaterThan(0);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("keys a native name and its Latin alias together", () => {
    expect(fontKey("游ゴシック")).toBe(fontKey("Yu Gothic"));
    expect(fontKey("游ゴシック体")).toBe(fontKey("YuGothic"));
    expect(fontKey("游明朝")).toBe(fontKey("Yu Mincho"));
    expect(fontKey("メイリオ")).toBe(fontKey("Meiryo"));
    expect(fontKey("ヒラギノ角ゴ ProN")).toBe(fontKey("Hiragino Sans"));
    expect(fontKey("ヒラギノ角ゴ Pro W3")).toBe(fontKey("Hiragino Kaku Gothic ProN"));
    expect(fontKey("ヒラギノ明朝 ProN")).toBe(fontKey("Hiragino Mincho ProN"));
    expect(fontKey("ＭＳ Ｐゴシック")).toBe(fontKey("MS PGothic"));
    expect(fontKey("微软雅黑")).toBe(fontKey("Microsoft YaHei"));
    expect(fontKey("宋体")).toBe(fontKey("SimSun"));
    expect(fontKey("黑体")).toBe(fontKey("SimHei"));
    expect(fontKey("苹方-简")).toBe(fontKey("PingFang SC"));
    expect(fontKey("思源黑体")).toBe(fontKey("Source Han Sans"));
    expect(fontKey("思源黑体")).toBe(fontKey("Noto Sans CJK JP"));
    expect(fontKey("思源宋体")).toBe(fontKey("Source Han Serif"));
    expect(fontKey("맑은 고딕")).toBe(fontKey("Malgun Gothic"));
    expect(fontKey("나눔고딕")).toBe(fontKey("Nanum Gothic"));
    expect(fontKey("나눔명조")).toBe(fontKey("Nanum Myeongjo"));
    expect(fontKey("Apple SD 산돌고딕 Neo")).toBe(fontKey("Apple SD Gothic Neo"));
  });
  it("keeps a sans and its serif or Mincho sibling apart", () => {
    expect(fontKey("游ゴシック")).not.toBe(fontKey("游明朝"));
    expect(fontKey("ヒラギノ角ゴ ProN")).not.toBe(fontKey("ヒラギノ明朝 ProN"));
    expect(fontKey("思源黑体")).not.toBe(fontKey("思源宋体"));
    expect(fontKey("MS PGothic")).not.toBe(fontKey("MS Gothic"));
  });
  it("keeps letters NFKD does not decompose and never returns an empty key", () => {
    expect(fontKey("Søhne")).not.toBe("");
    expect(fontKey("Ærø")).not.toBe("");
    expect(fontKey("Łódź Grotesk")).toBe(fontKey("łódź grotesk"));
    expect(fontKey("Sans")).not.toBe("");
    expect(fontKey("serif")).not.toBe("");
    expect(fontKey("   ")).not.toBe("");
  });
});

// #4: "sans" and "serif" were both stripped, so a superfamily's sans and serif were one face.
describe("fontKey keeps serif and slab siblings apart", () => {
  it("separates the serif member of a superfamily from its sans", () => {
    expect(fontKey("Source Sans Pro")).not.toBe(fontKey("Source Serif Pro"));
    expect(fontKey("IBM Plex Sans")).not.toBe(fontKey("IBM Plex Serif"));
    expect(fontKey("DM Sans")).not.toBe(fontKey("DM Serif Display"));
    expect(fontKey("Instrument Sans")).not.toBe(fontKey("Instrument Serif"));
    expect(fontKey("PT Sans")).not.toBe(fontKey("PT Serif"));
    expect(fontKey("Roboto")).not.toBe(fontKey("Roboto Slab"));
    expect(fontKey("Noto Sans JP")).not.toBe(fontKey("Noto Serif JP"));
  });
  it("still collapses weight, width and loader variants of one face", () => {
    expect(fontKey("Source Serif Pro")).toBe(fontKey("Source Serif Variable"));
    expect(fontKey("Source Sans Pro")).toBe(fontKey("Source Sans 3"));
    expect(fontKey("IBM Plex Serif Text")).toBe(fontKey("IBM Plex Serif"));
    expect(fontKey("Geist")).toBe(fontKey("GeistSans"));
    expect(fontKey("Inter")).toBe(fontKey("Inter Variable"));
  });
  it("treats the generic sans-serif as one unit and not as serif", () => {
    expect(fontKey("sans-serif")).not.toBe(fontKey("serif"));
    expect(fontKey("ui-sans-serif")).not.toBe(fontKey("ui-serif"));
  });
});
