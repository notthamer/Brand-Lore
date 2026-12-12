import { describe, expect, it } from "vitest";
import { judgeRawHtml, PRECHECK_MIN_BYTES, precheckCapture, rawTextOf, REDIRECT_MAX_DRIFT_DAYS, resolveRedirectCapture, type Fetcher } from "../src/ingest/precheck.js";
import { THRESHOLDS } from "../src/ingest/checks.js";
import type { Capture } from "../src/ingest/types.js";

const page = (title: string, body = "") => `<!doctype html><html><head><title>${title}</title></head><body>${body}${"<p>lorem ipsum</p>".repeat(200)}</body></html>`;
/** A vendor challenge page: a line or two of text, padded past the byte floor with markup that carries none. */
const wall = (title: string, body: string) => `<!doctype html><html><head><title>${title}</title><style>${".c{color:#333}".repeat(200)}</style></head><body>${body}</body></html>`;

describe("judgeRawHtml", () => {
  it("accepts a normal page", () => {
    expect(judgeRawHtml(200, page("Stripe | Financial Infrastructure"))).toMatchObject({ ok: true });
  });
  it("rejects non-200 and tiny bodies that are not app shells or framesets", () => {
    expect(judgeRawHtml(404, page("x")).ok).toBe(false);
    expect(judgeRawHtml(200, "<html><head><title>t</title></head><body>hi</body></html>")).toMatchObject({ ok: false, reason: expect.stringContaining("bytes") });
  });
  it("accepts a tiny SPA shell with a script src and a tiny frameset page", () => {
    expect(judgeRawHtml(200, '<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script src="/static/js/main.3f2a.js"></script></body></html>')).toMatchObject({ ok: true });
    expect(judgeRawHtml(200, '<html><head><title>Example Corp</title></head><frameset cols="200,*"><frame src="menu.html"><frame src="main.html"></frameset></html>')).toMatchObject({ ok: true });
    expect(judgeRawHtml(200, '<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script>location.reload()</script></body></html>').ok).toBe(false);
  });
  it("accepts og:title or an h1 in place of a <title>", () => {
    expect(judgeRawHtml(200, `<html><head><meta property="og:title" content="Пример"></head><body>${"x".repeat(PRECHECK_MIN_BYTES)}</body></html>`)).toMatchObject({ ok: true });
    expect(judgeRawHtml(200, `<html><body><h1>مثال</h1>${"x".repeat(PRECHECK_MIN_BYTES)}</body></html>`)).toMatchObject({ ok: true });
    expect(judgeRawHtml(200, `<html><body>${"x".repeat(PRECHECK_MIN_BYTES)}</body></html>`)).toMatchObject({ ok: false, reason: "no title" });
  });
  it("leaves a transient archive status or the outage page to the render instead of skipping the capture (#5)", () => {
    for (const status of [408, 429, 500, 502, 503, 504]) expect(judgeRawHtml(status, page("x"))).toMatchObject({ ok: true, archiveTrouble: `archive status ${status}` });
    // The outage page is short and would otherwise fail on its byte count.
    expect(judgeRawHtml(200, "<html><head><title>Wayback Machine</title></head><body>The Wayback Machine is having trouble.</body></html>")).toMatchObject({ ok: true, archiveTrouble: "archive outage page" });
    expect(judgeRawHtml(410, page("x")).ok).toBe(false);
  });
  it("rejects error boundaries and the archive's own error pages", () => {
    expect(judgeRawHtml(200, page("Unexpected error")).ok).toBe(false);
    expect(judgeRawHtml(200, page("Wayback Machine", "Hrm. The Wayback Machine has not archived that URL.")).ok).toBe(false);
  });
  it("names bot walls as bot_wall from vendor signatures in the raw HTML", () => {
    expect(judgeRawHtml(200, page("Just a moment..."))).toMatchObject({ ok: false, gapReason: "bot_wall" });
    expect(judgeRawHtml(200, page("Pardon Our Interruption"))).toMatchObject({ ok: false, gapReason: "bot_wall" });
    expect(judgeRawHtml(200, wall("Site", "<p>Request unsuccessful. Incapsula incident ID: 449000190067349834-71817440283</p>"))).toMatchObject({ ok: false, gapReason: "bot_wall" });
    expect(judgeRawHtml(200, wall("Site", '<div id="px-captcha">Press &amp; Hold to confirm you are a human</div>'))).toMatchObject({ ok: false, gapReason: "bot_wall" });
    expect(judgeRawHtml(200, wall("Access Denied", "Reference #18.2d1e4a5c.1699999999.1a2b3c4d"))).toMatchObject({ ok: false, gapReason: "bot_wall" });
    expect(judgeRawHtml(200, wall("Site", '<iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=abc"></iframe><p>Please enable JS and disable any ad blocker</p>'))).toMatchObject({ ok: false, gapReason: "bot_wall" });
    // The DataDome tag itself runs on every protected page; only the challenge frame is a wall.
    expect(judgeRawHtml(200, wall("Site", '<script src="https://js.datadome.co/tags.js"></script><p>Welcome to Site</p>'))).toMatchObject({ ok: true });
  });
  it("recognises an Akamai wall by its Reference # alone, under a neutral title", () => {
    const akamai = wall("Example", "<p>You don't have permission to access this server.</p><p>Reference #18.2d1e4a5c.1699999999.1a2b3c4d</p>");
    expect(judgeRawHtml(200, akamai)).toMatchObject({ ok: false, gapReason: "bot_wall" });
    expect(judgeRawHtml(200, wall("Example", "<p>Reference #18 in the catalogue</p>"))).toMatchObject({ ok: true });
  });
  it("does not call a long real page a bot wall for a challenge phrase in its head", () => {
    // 9 KB of real text; the meta description sells a passkey product.
    const head = '<title>Acme Auth</title><meta name="description" content="Verify you are human with one tap. Press and hold to sign in.">';
    const long = `<!doctype html><html><head>${head}</head><body>${"<p>Passkeys for every app, every team, every device.</p>".repeat(160)}</body></html>`;
    expect(rawTextOf(long).length).toBeGreaterThan(THRESHOLDS.botWallMaxVisibleText);
    expect(judgeRawHtml(200, long)).toMatchObject({ ok: true });
    // The same head on a page with almost no text is a wall.
    const short = `<!doctype html><html><head>${head}<style>${".c{color:#333}".repeat(200)}</style></head><body><p>One moment.</p></body></html>`;
    expect(judgeRawHtml(200, short)).toMatchObject({ ok: false, gapReason: "bot_wall" });
  });
  it("treats location.reload as a stub only when the page has almost no text", () => {
    expect(judgeRawHtml(200, `<html><head><title>Site</title></head><body><script>setCookie('x','y');location.reload(true);</script>${"<!-- padding -->".repeat(200)}</body></html>`).ok).toBe(false);
    expect(judgeRawHtml(200, page("Site", `<script>if (stale) location.reload();</script>`))).toMatchObject({ ok: true });
  });
  it("reports the script-stripped raw text length", () => {
    const js = `var copy = "${"not page text ".repeat(400)}";`; // 5.6 KB of inline script
    const r = judgeRawHtml(200, page("Site", `<script>${js}</script><style>${".a{color:red}".repeat(100)}</style><p>Hello</p>`));
    expect(r.ok && r.rawTextLength).toBe(`Site Hello ${Array(200).fill("lorem ipsum").join(" ")}`.length);
  });
  it("rawTextOf drops script, style, noscript and template bodies and comments, keeping only the page's words", () => {
    const js = `window.__DATA__ = ${JSON.stringify({ items: Array(300).fill("not page text") })};`;
    const html = `<html><head><style>${"body{margin:0}".repeat(300)}</style><script type="module">${js}</script></head><body><!-- ${"comment ".repeat(50)} --><noscript><p>Enable JavaScript</p></noscript><template><p>Row</p></template><p>Hello&nbsp;world</p><script>${js}</script></body></html>`;
    expect(rawTextOf(html)).toBe("Hello world");
  });
});

const res = (status: number, body: string | null, headers: Record<string, string> = {}) => new Response(body, { status, headers });
const hop = (location: string) => res(302, null, { location });
const html = (title: string) => res(200, page(title), { "content-type": "text/html; charset=utf-8" });
const fetcherFrom = (table: Record<string, Response | (() => Response)>): Fetcher => async (url) => {
  const hit = table[url];
  if (!hit) throw new Error(`unexpected fetch ${url}`);
  return typeof hit === "function" ? hit() : hit;
};
const redirectCapture: Capture = { timestamp: "20240115000000", original: "https://example.jp/", digest: "R", status: 302 };

describe("resolveRedirectCapture", () => {
  it("walks the archive's rewritten Location hops to a same-domain 200 within the drift window", async () => {
    const f = fetcherFrom({
      "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20240114235300id_/http://www.example.jp/"),
      "https://web.archive.org/web/20240114235300id_/http://www.example.jp/": hop("/web/20240114235300id_/https://www.example.jp/ja-jp/"),
      "https://web.archive.org/web/20240114235300id_/https://www.example.jp/ja-jp/": html("例 - ホーム"),
    });
    const r = await resolveRedirectCapture(redirectCapture, f);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.resolved).toMatchObject({ timestamp: "20240114235300", original: "https://www.example.jp/ja-jp/", status: 200, via: "20240115000000" });
      // The row's digest hashes its 3xx body; the target's is unknown, so the resolved capture carries none.
      expect(r.resolved.digest).toBe("");
      expect(r.body).toContain("例 - ホーム");
    }
  });
  it("rejects a target on another registrable domain as redirect_offsite", async () => {
    const f = fetcherFrom({
      "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20240115000100id_/https://example-group.com/"),
    });
    expect(await resolveRedirectCapture(redirectCapture, f)).toMatchObject({ ok: false, gapReason: "redirect_offsite" });
  });
  it("rejects a target whose nearest capture is more than 45 days away as redirect_drift", async () => {
    const f = fetcherFrom({
      "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20231020000000id_/https://www.example.jp/"),
      "https://web.archive.org/web/20231020000000id_/https://www.example.jp/": html("例"),
    });
    expect(REDIRECT_MAX_DRIFT_DAYS).toBe(45);
    expect(await resolveRedirectCapture(redirectCapture, f)).toMatchObject({ ok: false, gapReason: "redirect_drift" });
  });
  it("rejects a target the archive never captured as redirect_unarchived", async () => {
    const f = fetcherFrom({
      "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20240115000000id_/https://www.example.jp/new/"),
      "https://web.archive.org/web/20240115000000id_/https://www.example.jp/new/": res(404, "Hrm. The Wayback Machine has not archived that URL."),
    });
    expect(await resolveRedirectCapture(redirectCapture, f)).toMatchObject({ ok: false, gapReason: "redirect_unarchived" });
    const loop = fetcherFrom({ "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20240115000000id_/https://example.jp/") });
    expect(await resolveRedirectCapture(redirectCapture, loop)).toMatchObject({ ok: false, gapReason: "redirect_unarchived" });
    const live = fetcherFrom({ "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://www.example.jp/") });
    expect(await resolveRedirectCapture(redirectCapture, live)).toMatchObject({ ok: false, gapReason: "redirect_unarchived" });
  });
});

describe("precheckCapture", () => {
  it("decodes a Shift_JIS body before judging it and reports bytes from the buffer", async () => {
    const sjisTitle = Buffer.from([0x94, 0x43, 0x93, 0x56, 0x93, 0xb0, 0x83, 0x7a, 0x81, 0x5b, 0x83, 0x80, 0x83, 0x79, 0x81, 0x5b, 0x83, 0x57]);
    const body = Buffer.concat([Buffer.from('<html><head><meta http-equiv="Content-Type" content="text/html; charset=Shift_JIS"><title>', "latin1"), sjisTitle, Buffer.from(`</title></head><body>${"<p>lorem ipsum</p>".repeat(200)}</body></html>`, "latin1")]);
    const f: Fetcher = async () => new Response(body, { status: 200, headers: { "content-type": "text/html" } });
    const r = await precheckCapture({ timestamp: "20090115000000", original: "https://example.co.jp/", digest: "S" }, f);
    expect(r).toMatchObject({ ok: true, title: "任天堂ホームページ", bytes: body.length });
  });
  it("resolves a redirect capture through the archive and judges the target page", async () => {
    const f = fetcherFrom({
      "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20240114235300id_/https://www.example.jp/ja-jp/"),
      "https://web.archive.org/web/20240114235300id_/https://www.example.jp/ja-jp/": html("例 - ホーム"),
    });
    const r = await precheckCapture(redirectCapture, f);
    expect(r).toMatchObject({ ok: true, resolved: { timestamp: "20240114235300", original: "https://www.example.jp/ja-jp/" } });
  });
  it("passes a redirect capture's failure reason through with its gap reason", async () => {
    const f = fetcherFrom({
      "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20231020000000id_/https://www.example.jp/"),
      "https://web.archive.org/web/20231020000000id_/https://www.example.jp/": html("例"),
    });
    expect(await precheckCapture(redirectCapture, f)).toMatchObject({ ok: false, gapReason: "redirect_drift" });
  });
  it("holds a followed 200 row to the drift and same-site rules when playback lands elsewhere", async () => {
    const pageRow: Capture = { timestamp: "20240115000000", original: "https://example.jp/", digest: "P", status: 200 };
    const landing = (url: string): Fetcher => async () => {
      const r = html("例 - ホーム");
      Object.defineProperty(r, "url", { value: url });
      return r;
    };
    expect(await precheckCapture(pageRow, landing("https://web.archive.org/web/20231020000000id_/https://www.example.jp/"))).toMatchObject({ ok: false, gapReason: "redirect_drift" });
    expect(await precheckCapture(pageRow, landing("https://web.archive.org/web/20240115000000id_/https://example-group.com/"))).toMatchObject({ ok: false, gapReason: "redirect_offsite" });
    expect(await precheckCapture(pageRow, landing("https://web.archive.org/web/20240110000000id_/https://www.example.jp/"))).toMatchObject({ ok: true, title: "例 - ホーム" });
  });
  it("keeps a redirect candidate when the archive throttles a hop, instead of calling it unarchived", async () => {
    const throttled = fetcherFrom({
      "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20240114235300id_/https://www.example.jp/ja-jp/"),
      "https://web.archive.org/web/20240114235300id_/https://www.example.jp/ja-jp/": () => res(429, "Too Many Requests"),
    });
    await expect(resolveRedirectCapture(redirectCapture, throttled)).rejects.toThrow(/429/);
    const r = await precheckCapture(redirectCapture, throttled);
    expect(r.ok).toBe(true);
    expect(r.ok && r.resolved).toBeFalsy();
  });
  it("does not skip a 200 row the archive answers with a 503 or 504; the render decides (#5)", async () => {
    const pageRow: Capture = { timestamp: "20240115000000", original: "https://example.jp/", digest: "P", status: 200 };
    for (const status of [503, 504]) {
      const f: Fetcher = async () => res(status, "<html><body>Service Unavailable</body></html>");
      expect(await precheckCapture(pageRow, f)).toMatchObject({ ok: true, archiveTrouble: `archive status ${status}` });
    }
  });
  it("does not call a redirect row unarchived when a hop answers 408, 502 or 504 (#5)", async () => {
    for (const status of [408, 502, 504]) {
      const f = fetcherFrom({
        "https://web.archive.org/web/20240115000000id_/https://example.jp/": hop("https://web.archive.org/web/20240114235300id_/https://www.example.jp/ja-jp/"),
        "https://web.archive.org/web/20240114235300id_/https://www.example.jp/ja-jp/": () => res(status, "Gateway Timeout"),
      });
      const r = await precheckCapture(redirectCapture, f);
      expect(r).toMatchObject({ ok: true, archiveTrouble: `archive ${status}` });
      expect(r.ok && r.resolved).toBeFalsy();
    }
  });
  it("stays permissive when the network fails", async () => {
    const f: Fetcher = async () => { throw new Error("ECONNRESET"); };
    expect(await precheckCapture(redirectCapture, f)).toMatchObject({ ok: true });
  });
});
