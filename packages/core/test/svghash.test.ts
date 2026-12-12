import { describe, expect, it } from "vitest";
import { firstPathData, firstPathKey, svgGeometryBody, svgGeometryHash } from "../src/util/svghash.js";
import { logoHash } from "../src/detect/run.js";

/**
 * Synthetic fixtures. The expected hashes were computed by logoHash's SVG branch as it stood in detect/run.ts before
 * the move (the HEAD algorithm), so a stored logo hash, and the logo chips built on it, cannot change.
 */
const F = {
  pathFilled: '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#111111" d="M4 4h16v16H4z"/></svg>',
  shapes: '<svg viewBox="0 0 16 16"><rect x="1" y="2" width="12.3456" height="4" rx="2"/><circle cx="8" cy="8" r="3.14159"/><line x1="0" y1="0" x2="16" y2="16" stroke="currentColor"/></svg>',
  polygon: '<svg viewBox="0 0 10 10"><polygon points="0,0 10,0 5,8.6602"/></svg>',
  useOnly: '<svg class="icon" width="20" height="20" aria-hidden="true"><use href="#glyph-arrow"></use></svg>',
  multiPath: '<svg viewBox="0 0 24 24"><path d="M12 2 L22 22 H2 Z" fill="none" stroke="#000"/><path d="M11 9h2v6h-2z"/><path d="M11 17h2v2h-2z"/></svg>',
};
const GOLDEN: Record<keyof typeof F, string> = {
  pathFilled: "d754c9868fa9a53d",
  shapes: "91c95ad965a63607",
  polygon: "5e63b9173ee5b864",
  useOnly: "89d702be275ad81c",
  multiPath: "c0a142b58a368f78",
};

describe("svgGeometryHash is the logo hash, moved byte for byte", () => {
  for (const [name, svg] of Object.entries(F) as [keyof typeof F, string][]) {
    it(`${name}: the pre-move hash, from both entry points`, () => {
      expect(svgGeometryHash(svg)).toBe(GOLDEN[name]);
      expect(logoHash(Buffer.from(svg), "svg")).toBe(GOLDEN[name]);
    });
  }
  it("a raster still hashes its bytes", () => {
    expect(logoHash(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), "png")).toBe("f3b6b5a1ec556a22");
  });
  it("ignores build churn: fills, classes, ids, sizes, viewBox and attribute order", () => {
    const a = '<svg viewBox="0 0 24 24" class="a"><path id="p1" fill="#000" d="M4 4h16v16H4z"/></svg>';
    const b = '<svg viewBox="0 0 48 48" width="48" class="b"><path d="M4  4h16v16H4z" fill="red" data-x="1"/></svg>';
    expect(svgGeometryHash(a)).toBe(svgGeometryHash(b));
    expect(svgGeometryHash(a)).not.toBe(svgGeometryHash('<svg><path d="M4 4h16v15H4z"/></svg>'));
  });
  it("rounds numbers to two decimals, so float noise between builds is the same glyph", () => {
    expect(svgGeometryHash('<svg><path d="M1.2345 2.0001L3 4"/></svg>')).toBe(svgGeometryHash('<svg><path d="M1.23 2L3 4"/></svg>'));
    expect(svgGeometryBody('<svg><circle cx="8" cy="8" r="3.14159"/></svg>')).toBe("circle[cx=8,cy=8,r=3.14]");
  });
  it("hashes the stripped markup when there is no geometry", () => {
    expect(svgGeometryBody(F.useOnly)).toBe("<svg><use></use></svg>");
  });
});

describe("firstPathKey: the first path alone, the fallback join", () => {
  it("keys the first path, whatever follows it", () => {
    const more = F.multiPath.replace("</svg>", '<circle cx="1" cy="1" r="1"/></svg>');
    expect(svgGeometryHash(more)).not.toBe(svgGeometryHash(F.multiPath));
    expect(firstPathKey(more)).toBe(firstPathKey(F.multiPath));
    expect(firstPathKey(F.multiPath)).not.toBe(firstPathKey('<svg><path d="M11 9h2v6h-2z"/></svg>'));
  });
  it("normalises like the full hash: whitespace, rounding and quote style", () => {
    expect(firstPathKey("<svg><path fill='none' d='M1.234  2 L3 4'/></svg>")).toBe(firstPathKey('<svg><path d="M1.23 2 L3 4"/></svg>'));
  });
  it("falls back to polygon points, and is undefined with no geometry", () => {
    expect(firstPathKey(F.polygon)).toMatch(/^[0-9a-f]{16}$/);
    expect(firstPathKey(F.useOnly)).toBeUndefined();
  });
  it("firstPathData is the raw first d, whitespace collapsed, for the render probe's 64-character check", () => {
    expect(firstPathData('<svg><path class="x" d="M12  2\n L22 22"/><path d="M0 0"/></svg>')).toBe("M12 2 L22 22");
    expect(firstPathData(F.shapes)).toBeUndefined();
  });
});
