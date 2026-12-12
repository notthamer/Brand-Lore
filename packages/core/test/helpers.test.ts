import { describe, expect, it } from "vitest";
import { stripScripts } from "../src/ingest/store.js";
import { isTimeoutError } from "../src/ingest/render.js";

describe("stripScripts", () => {
  it("removes script elements but keeps JSON and JSON-LD data blocks", () => {
    const html = `<html><head><script src="a.js"></script><script type="application/ld+json">{"@type":"Org"}</script></head><body><p>hi</p><script>window.x = 1;</script><script type="application/json" id="data">{"a":1}</script></body></html>`;
    const out = stripScripts(html);
    expect(out).not.toContain("a.js");
    expect(out).not.toContain("window.x");
    expect(out).toContain('{"@type":"Org"}');
    expect(out).toContain('{"a":1}');
    expect(out).toContain("<p>hi</p>");
  });
});

describe("isTimeoutError", () => {
  it("matches Playwright navigation timeouts only", () => {
    expect(isTimeoutError("page.goto: Timeout 45000ms exceeded.")).toBe(true);
    expect(isTimeoutError("net::ERR_CONNECTION_REFUSED")).toBe(false);
  });
});
