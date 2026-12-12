/**
 * Decode a fetched body the way a browser would, without trusting any one source. Archived pages from
 * before ~2013 are often Shift_JIS, EUC-KR, GBK, Big5 or Windows-125x with the charset only in a <meta>
 * tag (nintendo.co.jp 2009), while plenty of UTF-8 pages still sit behind a stale "charset=ISO-8859-1"
 * header. So: BOM, then strict UTF-8, then the in-body declaration, then the header, then a caller
 * fallback (document.characterSet for CSS), else windows-1252. A declaration of utf-8 on bytes that are
 * not quite UTF-8 decodes as UTF-8 with replacement characters, as Chromium does.
 */
export type DecodeSource = "bom" | "utf-8" | "meta" | "header" | "fallback" | "default";

export interface Decoded {
  text: string;
  /** The WHATWG encoding name TextDecoder settled on. */
  encoding: string;
  source: DecodeSource;
}

/** Labels seen in the wild that TextDecoder rejects, mapped to the WHATWG label it accepts. */
export const CHARSET_ALIASES: Record<string, string> = {
  cp932: "shift_jis",
  ms932: "shift_jis",
  windows31j: "shift_jis",
  "windows-31j": "shift_jis",
  cp949: "euc-kr",
  ms949: "euc-kr",
  uhc: "euc-kr",
  cp936: "gbk",
  ms936: "gbk",
  cp950: "big5",
  ms950: "big5",
  cp1251: "windows-1251",
  cp1252: "windows-1252",
  cp1254: "windows-1254",
  cp1256: "windows-1256",
  "x-euc-jp": "euc-jp",
  "utf8": "utf-8",
};

const SNIFF_BYTES = 2048;

/** A charset label normalised: lower case, trimmed, quotes gone, alias applied. */
export function normaliseLabel(label: string | null | undefined): string | null {
  if (!label) return null;
  const l = label.trim().replace(/^["']|["']$/g, "").trim().toLowerCase();
  if (!l) return null;
  return CHARSET_ALIASES[l] ?? l;
}

/** charset parameter of a Content-Type header, or null. */
export function charsetFromContentType(contentType: string | null | undefined): string | null {
  if (!contentType) return null;
  const m = /charset\s*=\s*("?)([^;"'\s]+)\1/i.exec(contentType);
  return m ? normaliseLabel(m[2]) : null;
}

const META_CHARSET = /<meta[^>]+charset\s*=\s*["']?\s*([a-z0-9._:-]+)/i;
const CSS_CHARSET = /^﻿?\s*@charset\s+["']([a-z0-9._:-]+)["']\s*;/i;

/** The encoding the first 2 KB declare: <meta charset>, <meta http-equiv content="...charset=">, or @charset for CSS. */
export function sniffCharset(bytes: Uint8Array, kind: "html" | "css"): string | null {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, SNIFF_BYTES));
  const m = kind === "css" ? CSS_CHARSET.exec(head) : META_CHARSET.exec(head);
  return m ? normaliseLabel(m[1]) : null;
}

function tryDecoder(label: string | null): TextDecoder | null {
  if (!label) return null;
  try {
    return new TextDecoder(label);
  } catch {
    return null;
  }
}

function toBytes(input: Uint8Array | ArrayBuffer): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

export function decodeBody(input: Uint8Array | ArrayBuffer, contentType?: string | null, kind: "html" | "css" = "html", fallbackLabel?: string | null): Decoded {
  let bytes = toBytes(input);
  // A byte-order mark names the encoding outright and must not survive into the text.
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "utf-8", source: "bom" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "utf-16le", source: "bom" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), encoding: "utf-16be", source: "bom" };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8", source: "utf-8" };
  } catch {
    /* not valid UTF-8: consult the declarations */
  }
  const attempts: [DecodeSource, string | null][] = [
    ["meta", sniffCharset(bytes, kind)],
    ["header", charsetFromContentType(contentType)],
    ["fallback", normaliseLabel(fallbackLabel)],
  ];
  for (const [source, label] of attempts) {
    const dec = tryDecoder(label);
    if (!dec) continue;
    // A utf-8 declaration on bytes that failed strict UTF-8 is still what the browser decodes with: one stray
    // byte (a Latin-1 © in a CSS comment, a truncated capture) becomes one U+FFFD, not a windows-1252 page.
    return { text: dec.decode(bytes), encoding: dec.encoding, source };
  }
  return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252", source: "default" };
}
