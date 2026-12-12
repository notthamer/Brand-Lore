import { describe, expect, it } from "vitest";
import { charsetFromContentType, decodeBody, sniffCharset } from "../src/util/decode.js";

// 任天堂ホームページ in Shift_JIS (verified by round-tripping through TextDecoder("shift_jis")).
const SJIS_TITLE = Uint8Array.from([0x94, 0x43, 0x93, 0x56, 0x93, 0xb0, 0x83, 0x7a, 0x81, 0x5b, 0x83, 0x80, 0x83, 0x79, 0x81, 0x5b, 0x83, 0x57]);
const ascii = (s: string) => Uint8Array.from(Buffer.from(s, "latin1"));
const concat = (...parts: Uint8Array[]) => Uint8Array.from(Buffer.concat(parts.map((p) => Buffer.from(p))));

describe("decodeBody", () => {
  it("decodes a Shift_JIS page by its meta charset when there is no header charset (nintendo.co.jp 2009)", () => {
    const html = concat(ascii('<html><head><meta http-equiv="Content-Type" content="text/html; charset=Shift_JIS"><title>'), SJIS_TITLE, ascii("</title></head><body></body></html>"));
    const out = decodeBody(html, "text/html");
    expect(out.text).toContain("<title>任天堂ホームページ</title>");
    expect(out.encoding).toBe("shift_jis");
    expect(out.source).toBe("meta");
  });
  it("prefers valid UTF-8 over a stale header charset", () => {
    const html = Buffer.from("<html><head><title>Čeština a ümlaut</title></head></html>", "utf8");
    const out = decodeBody(html, "text/html; charset=ISO-8859-1");
    expect(out.text).toContain("Čeština a ümlaut");
    expect(out.source).toBe("utf-8");
  });
  it("falls back to the Content-Type charset when the body has no declaration", () => {
    const body = Uint8Array.from(Buffer.from("<title>caf\xe9 fran\xe7ais</title>", "latin1"));
    const out = decodeBody(body, "text/html; charset=windows-1252");
    expect(out.text).toBe("<title>café français</title>");
    expect(out.source).toBe("header");
  });
  it("maps vendor aliases TextDecoder rejects (cp932, cp949) to their WHATWG labels", () => {
    const html = concat(ascii('<meta charset="cp932"><title>'), SJIS_TITLE, ascii("</title>"));
    expect(decodeBody(html, null).text).toContain("任天堂ホームページ");
    const kr = decodeBody(concat(ascii("<meta charset=cp949><title>"), Uint8Array.from([0xb0, 0xa1, 0xb3, 0xaa]), ascii("</title>")), null);
    expect(kr.encoding).toBe("euc-kr");
    expect(kr.text).toContain("<title>가나</title>");
  });
  it("strips a UTF-8 BOM and reports it", () => {
    const out = decodeBody(concat(Uint8Array.from([0xef, 0xbb, 0xbf]), Buffer.from("<title>ok</title>", "utf8")), null);
    expect(out.text).toBe("<title>ok</title>");
    expect(out.source).toBe("bom");
  });
  it("reads @charset for CSS, then the given fallback, then windows-1252", () => {
    const css = ascii('@charset "windows-1251"; .a::before { content: "\xcf\xf0\xe8\xe2\xe5\xf2" }');
    expect(decodeBody(css, "text/css", "css").text).toContain("Привет");
    const noDecl = ascii('.a::before { content: "\xcf\xf0\xe8\xe2\xe5\xf2" }');
    expect(decodeBody(noDecl, "text/css", "css", "windows-1251").text).toContain("Привет");
    expect(decodeBody(noDecl, "text/css", "css", "windows-1251").source).toBe("fallback");
    expect(decodeBody(ascii("a { color: red } \xe9"), "text/css", "css").text).toBe("a { color: red } é");
  });
  it("decodes a declared-UTF-8 page with one invalid byte as UTF-8, not windows-1252", () => {
    const html = concat(ascii('<html><head><meta charset="utf-8"><title>'), Buffer.from("任天堂ホームページ", "utf8"), ascii("</title></head><body>"), Uint8Array.from([0x81]), ascii("</body></html>"));
    const out = decodeBody(html, "text/html");
    expect(out.text).toContain("<title>任天堂ホームページ</title>");
    expect(out.text.match(/\uFFFD/g)).toHaveLength(1);
    expect(out).toMatchObject({ encoding: "utf-8", source: "meta" });
    // A stale Latin-1 header does not outrank the page's own declaration.
    expect(decodeBody(html, "text/html; charset=ISO-8859-1").text).toContain("任天堂ホームページ");
  });
  it("decodes a UTF-8 stylesheet with one Latin-1 byte in a comment by the document's UTF-8 fallback", () => {
    const css = concat(ascii("/* (c) 2015 Caf"), Uint8Array.from([0xe9]), ascii(" */ body { font-family: \""), Buffer.from("游ゴシック", "utf8"), ascii('", sans-serif }'));
    const out = decodeBody(css, "text/css", "css", "UTF-8");
    expect(out.text).toContain('font-family: "游ゴシック"');
    expect(out).toMatchObject({ encoding: "utf-8", source: "fallback" });
  });
  it("ignores a declaration beyond the first 2 KB and an unknown label", () => {
    const far = concat(ascii(`<html>${"<!-- pad -->".repeat(200)}<meta charset="shift_jis"><title>`), SJIS_TITLE, ascii("</title>"));
    expect(sniffCharset(far, "html")).toBeNull();
    expect(decodeBody(ascii('<meta charset="klingon">\xe9'), null).source).toBe("default");
  });
  it("sniffs both meta forms and the header, case-insensitively", () => {
    expect(sniffCharset(ascii("<META CHARSET='EUC-KR'>"), "html")).toBe("euc-kr");
    expect(sniffCharset(ascii('<meta http-equiv="content-type" content="text/html;charset=gb2312">'), "html")).toBe("gb2312");
    expect(charsetFromContentType("text/html; Charset=\"Big5\"")).toBe("big5");
    expect(charsetFromContentType("text/html")).toBeNull();
  });
});
