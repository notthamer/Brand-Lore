import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FRAMEWORK_ERROR_MARKUP, FRAMEWORK_ERROR_SELECTORS, THRESHOLDS } from "../src/ingest/checks.js";
import { recheckBrand, recheckPage } from "../src/ingest/recheck.js";

const nav = (n: number) => `<nav>${Array.from({ length: n }, (_, i) => `<a href="/p${i}">Section ${i}</a>`).join("")}</nav>`;
const saved = (title: string, body: string) => `<!DOCTYPE html><html><head><title>${title}</title><style>${".c{color:#333}".repeat(100)}</style></head><body>${body}</body></html>`;
const filler = (chars: number) => `<p>${"Stays and experiences around the world. ".repeat(Math.ceil(chars / 40)).slice(0, chars)}</p>`;
const reasonOf = (html: string) => { const v = recheckPage(html); return v.ok ? "ok" : v.reason; };

describe("recheckPage: today's text checks on a saved page.html", () => {
  it("flags the site's own error screen on a short page (airbnb.com 2023-01)", () => {
    const html = saved("Vacation Homes & Condo Rentals - Airbnb", `<a href="#main">Skip to content</a><h1>Something went wrong</h1><p>Unfortunately, a server error prevented your request from being completed. Please refresh the page or try again.</p>`);
    expect(reasonOf(html)).toBe("error_page");
  });
  it("gates the apology on the page's text length, so a long page with a footer apology passes", () => {
    const apology = "<footer>If something went wrong, contact support.</footer>";
    expect(reasonOf(saved("Airbnb", `${nav(30)}${filler(THRESHOLDS.errorPageMaxHeroText + 50)}${apology}`))).toBe("ok");
    expect(reasonOf(saved("Airbnb", `${nav(30)}${filler(200)}${apology}`))).toBe("error_page");
  });
  it("matches stripped text only: an error string inside a kept JSON script or a style is not page text", () => {
    const html = saved("Airbnb", `<script type="application/json">{"messages":{"error":"Something went wrong","wall":"Checking your browser"}}</script><style>.x::after{content:"Something went wrong"}</style>${nav(2)}<p>Book unique places to stay.</p>`);
    expect(reasonOf(html)).toBe("ok");
  });
  it("flags bot walls by title always and by body only on a short page", () => {
    expect(reasonOf(saved("Just a moment...", filler(3000)))).toBe("bot_wall");
    expect(reasonOf(saved("Example", "<p>Checking your browser before accessing example.ru.</p><p>DDoS protection by Cloudflare</p>"))).toBe("bot_wall");
    expect(reasonOf(saved("Example", "<p>Access blocked.</p><p>Reference #18.2d1e4a5c.1699999999.1a2b3c4d</p>"))).toBe("bot_wall");
    expect(reasonOf(saved("Acme Auth", `${nav(12)}${filler(THRESHOLDS.botWallMaxVisibleText + 100)}<p>Verify you are human with one tap.</p>`))).toBe("ok");
  });
  it("flags framework error markers and status titles only on a page with almost no links", () => {
    expect(reasonOf(saved("Example", '<div id="__next"><h1 class="next-error-h1" style="display:inline-block">404</h1><h2>This page could not be found.</h2></div>'))).toBe("error_page");
    expect(reasonOf(saved("Example", `<div class="app __nuxt-error-page"><p>An error occurred</p></div>`))).toBe("error_page");
    expect(reasonOf(saved("Example", `${nav(10)}<div class="__nuxt-error-page">Error</div>`))).toBe("ok");
    expect(reasonOf(saved("404 Not Found", "<center><h1>404 Not Found</h1></center><hr><center>nginx</center>"))).toBe("error_page");
    expect(reasonOf(saved("500px: Discover photography", "<p>Discover photography</p>"))).toBe("ok");
  });
  it("flags the archive's own error page", () => {
    expect(reasonOf(saved("Wayback Machine", `${nav(20)}<p>Hrm. The Wayback Machine has not archived that URL.</p>`))).toBe("wayback_error_page");
  });
  it("passes a normal homepage", () => {
    expect(recheckPage(saved("Stripe | Payment Processing Platform", `${nav(25)}<h1>Financial infrastructure for the internet</h1>${filler(2500)}`))).toMatchObject({ ok: true });
  });
  it("keeps one markup pattern per framework error selector, matching class tokens the way the selectors do", () => {
    expect(FRAMEWORK_ERROR_MARKUP).toHaveLength(FRAMEWORK_ERROR_SELECTORS.split(",").length);
    const hit = (html: string) => FRAMEWORK_ERROR_MARKUP.some((re) => re.test(html));
    expect(hit('<h1 class="x next-error-h1">')).toBe(true);
    expect(hit('<div id="__next-error">')).toBe(true);
    expect(hit('<div class="nuxt-error">')).toBe(true);
    expect(hit('<div class="App-Error-Boundary">')).toBe(true);
    expect(hit('<div class="nuxt-error-page next-error-h10">')).toBe(false);
    expect(hit('<div id="__next-error-overlay-root">')).toBe(false);
  });
});

describe("recheckBrand", () => {
  it("returns the cached ok months whose page.html fails, with the picked timestamp", async () => {
    const out = await mkdtemp(join(tmpdir(), "brandlore-recheck-"));
    try {
      const month = async (m: string, status: "ok" | "gap", html?: string) => {
        const dir = join(out, "example.jp", "snapshots", m);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, "meta.json"), JSON.stringify({ month: m, status, picked: status === "ok" ? { timestamp: `${m.replace("-", "")}15000000`, digest: "", archiveUrl: "" } : undefined, attempts: [] }));
        if (html) await writeFile(join(dir, "page.html"), html);
      };
      const broken = saved("Example", "<h1>Something went wrong</h1>");
      await month("2020-01", "ok", broken);
      await month("2020-04", "ok", saved("Example", `${nav(20)}${filler(2000)}`));
      await month("2020-07", "gap", broken);
      await month("2020-10", "ok"); // no page.html: nothing to judge
      const fails = await recheckBrand({ url: "https://example.jp", out });
      expect(fails).toEqual([{ month: "2020-01", timestamp: "20200115000000", reason: "error_page", detail: expect.stringContaining("application error") }]);
      expect(await recheckBrand({ url: "https://never-ingested.example", out })).toEqual([]);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
