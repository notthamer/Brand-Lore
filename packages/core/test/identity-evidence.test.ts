import { describe, expect, it } from "vitest";
import { describeHtml, readableEvidence } from "../src/ingest/identity.js";

const page = (title: string, body = "<p>" + "Real words about a real product. ".repeat(80) + "</p>") => `<html><head><title>${title}</title><meta name="description" content="What it does"></head><body>${body}</body></html>`;

describe("the evidence the identity step shows the model", () => {
  it("a real homepage gives its title and description", () => {
    const html = page("Paper – design, share, ship"), d = describeHtml(200, html, html.length);
    expect(d.title).toBe("Paper – design, share, ship"); expect(d.junk).toBe(false); expect(d.trouble).toBeUndefined();
  });
  it("the archive throttling or down is no evidence: no title, marked as trouble", () => {
    for (const status of [429, 503]) { const html = "<html><head><title>429 Too Many Requests</title></head><body><h1>429 Too Many Requests</h1></body></html>", d = describeHtml(status, html, html.length);
      expect(d.title).toBe(""); expect(d.description).toBe(""); expect(d.junk).toBe(true); expect(d.trouble).toBe(true); }
  });
  it("an error page the site itself served is junk and gives no title", () => {
    for (const t of ["429 Too Many Requests", "403 Forbidden", "Just a moment...", "Access Denied"]) { const html = page(t), d = describeHtml(200, html, html.length); expect(d.title).toBe(""); expect(d.junk).toBe(true); }
  });
  it("nothing readable is counted as nothing, so the model is never asked to name a brand from it", () => {
    const none = { month: "2026-01", title: "", description: "", bytes: 0, junk: true, trouble: true };
    expect(readableEvidence(none, [{ months: 20, before: none, after: none }], [])).toBe(0);
    const real = { month: "2026-01", title: "Paper", description: "", bytes: 9000, junk: false };
    expect(readableEvidence(none, [], [{ title: "Paper" }])).toBe(1);
    expect(readableEvidence(real, [{ months: 20, before: none, after: real }], [])).toBe(2);
  });
});
