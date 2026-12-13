import { describe, expect, it } from "vitest";
import {
  byLinks, candidatesFromArchive, candidatesFromLinks, homeDigests, isHomeCopy, labelFromPath, leftOut, nameFromText, pageKey, pageKind, pagePath, rankPages,
  linkBand, sampleCaptures, seenFromHistory, spread, type LinkSeen, type SitePage,
} from "../src/site/discover.js";
import { buildHostPagesUrl } from "../src/ingest/cdx.js";
import { keepsEarlier, SITE_PAGES_VERSION } from "../src/site/run.js";
import type { Capture } from "../src/ingest/types.js";

const HOST = "example.com";
const link = (month: string, url: string, text = "", extra: Partial<LinkSeen> = {}): LinkSeen => ({ month, url, host: new URL(url).hostname, self: true, text, visible: Boolean(text), ...extra });
// rows of a month-by-month history: "YYYYMM" a page, "YYYYMM>" a redirect, "YYYYMM=x" a page with digest x
const rows = (path: string, ...ms: string[]): Capture[] => ms.map((m) => {
  const [stamp, digest] = m.replace(">", "").split("=");
  return { timestamp: `${stamp}15120000`, original: `https://${HOST}${path}`, digest: digest ?? `d${path}${stamp}`, status: m.endsWith(">") ? 301 : 200 };
});

describe("a page's name", () => {
  it("drops the locale prefix, an index file, the trailing slash, the query and the case", () => {
    for (const p of ["/pricing", "/Pricing/", "/en/pricing", "/en-gb/pricing/", "/pricing/index.html", "/pricing?ref=nav", "/pricing#plans", "//pricing"]) expect(pagePath(p)).toBe("/pricing");
  });
  it("reads every form of the homepage as the homepage", () => {
    for (const p of ["/", "", "/index.html", "/de", "/en-us/", "/default.aspx"]) expect(pagePath(p)).toBe("");
  });
  it("keeps a country-only segment that is a page of its own", () => {
    expect(pagePath("/us")).toBe("/us");
    expect(pagePath("/us/pricing")).toBe("/pricing");
  });
});

describe("a page's folder key", () => {
  it("is readable for ordinary paths", () => {
    expect(pageKey("/pricing")).toBe("pricing");
    expect(pageKey("/about-us")).toBe("about-us");
    expect(pageKey("/products/cards")).toBe("products--cards");
  });
  it("never gives two paths the same key", () => {
    const paths = ["/a/b", "/a-b", "/a--b", "/a/-b", "/a-/b", "/a_b", "/a.b", "/a b", "/a%20b", "/a/b/c", "/a-b/c", "/a/b-c", "/v1.2", "/v1/2", "/été", "/ete", "/価格"];
    const keys = paths.map(pageKey);
    expect(new Set(keys).size).toBe(new Set(paths.map((p) => { try { return decodeURIComponent(p); } catch { return p; } })).size);
  });
  it("uses only folder-safe characters and stays short", () => {
    for (const p of ["/価格/プラン", "/a b/c&d", "/x".repeat(200), `/${"long-".repeat(60)}`]) {
      const k = pageKey(p);
      expect(k).toMatch(/^[a-z0-9_-]+$/);
      expect(k.length).toBeLessThanOrEqual(96);
    }
  });
  it("keeps long paths apart by a hash of the whole", () => {
    const base = `/${"segment-".repeat(30)}`;
    expect(pageKey(`${base}one`)).not.toBe(pageKey(`${base}two`));
  });
});

describe("what is left out", () => {
  it("leaves out sign-in, legal and non-page addresses, by the path alone", () => {
    for (const p of ["/login", "/sign-up", "/account", "/dashboard", "/users/sign_in".replace("_", "-"), "/cart"]) expect(leftOut(p)).toBe("sign_in");
    for (const p of ["/privacy", "/legal/terms", "/policies/privacy-policy", "/terms.html", "/impressum"]) expect(leftOut(p)).toBe("legal");
    for (const p of ["/feed", "/sitemap.xml", "/press-kit.zip", "/logo.svg", "/wp-content/uploads/x", "/cdn-cgi/l/email-protection"]) expect(leftOut(p)).toBe("not_a_page");
  });
  it("keeps ordinary pages, whatever their words", () => {
    for (const p of ["/pricing", "/about", "/projects/one", "/blog/a-post.html", "/app", "/security", "/product/search-engine", "/価格", "/tarifs"]) expect(leftOut(p)).toBeNull();
  });
});

describe("the kind of page", () => {
  it("is read from the first path segment", () => {
    expect(pageKind("/pricing")).toBe("pricing");
    expect(pageKind("/plans/teams")).toBe("pricing");
    expect(pageKind("/products/cards")).toBe("product");
    expect(pageKind("/about-us")).toBe("about");
    expect(pageKind("/projects/one")).toBe("work");
    expect(pageKind("/customers")).toBe("customers");
    expect(pageKind("/blog/a-post")).toBe("blog");
    expect(pageKind("/docs/start")).toBe("docs");
    expect(pageKind("/careers")).toBe("careers");
    expect(pageKind("/contact.html")).toBe("contact");
  });
  it("falls back to the link's words when the path says nothing, then to other", () => {
    expect(pageKind("/tarifs", ["Pricing"])).toBe("pricing");
    expect(pageKind("/p/123", ["About us"])).toBe("about");
    expect(pageKind("/tarifs", ["Tarifs"])).toBe("other");
    expect(pageKind("/x")).toBe("other");
  });
  it("does not let a word inside a longer segment decide", () => {
    expect(pageKind("/pricing-experiments-we-ran")).toBe("other");
    expect(pageKind("/aboutface")).toBe("other");
  });
});

describe("candidates from the homepage's links", () => {
  const months = ["2020-01", "2021-01", "2022-01", "2023-01"];
  const links: LinkSeen[] = [
    ...months.map((m) => link(m, `https://${HOST}/pricing`, "Pricing")),
    ...months.map((m) => link(m, `https://www.${HOST}/`, "Home")),
    ...months.slice(2).map((m) => link(m, `https://${HOST}/en/pricing/`, "Pricing")),
    ...months.slice(1).map((m) => link(m, `https://${HOST}/about`, "About")),
    link("2023-01", `https://${HOST}/blog/a-new-post`, "Read the announcement of our new thing in full"),
    ...months.map((m) => link(m, `https://${HOST}/login`, "Log in")),
    ...months.map((m) => link(m, `https://${HOST}/privacy`, "Privacy")),
    link("2023-01", `https://${HOST}/logo.svg`, "Logo"),
    ...months.slice(0, 3).map((m) => link(m, `https://docs.${HOST}/start`, "Docs")),
    link("2023-01", "https://another.example.org/pricing", "Elsewhere", { self: false }),
  ];
  const r = candidatesFromLinks(links, HOST, months.length);

  it("makes one candidate per page, the homepage and other sites never among them", () => {
    expect(r.candidates.map((c) => c.path)).toEqual(["/pricing", "/about", "/blog/a-new-post"]);
  });
  it("counts the homepages that linked to it, across its address forms", () => {
    const pricing = r.candidates[0];
    expect(pricing).toMatchObject({ key: "pricing", kind: "pricing", label: "Pricing", linkedMonths: 4, firstLinked: "2020-01", lastLinked: "2023-01", readPath: "/pricing" });
    expect(pricing.variants).toEqual([{ path: "/pricing", months: 4 }, { path: "/en/pricing/", months: 2 }]);
  });
  it("labels from the path when the link's words are too long to be a name", () => {
    expect(r.candidates[2].label).toBe("A new post");
  });
  it("names a page by what a link calls it, never by what a link asks for", () => {
    expect(nameFromText("pricing")).toBe("Pricing");
    expect(nameFromText("Pricing →")).toBe("Pricing");
    expect(nameFromText("  › Customer stories ↗ ")).toBe("Customer stories");
    expect(nameFromText("read the announcement →")).toBeNull();
    expect(nameFromText("Try Pro")).toBeNull();
    expect(nameFromText("Learn more")).toBeNull();
    expect(nameFromText("Discover")).toBe("Discover"); // one word is a name, even when it is also a verb
    expect(nameFromText("→")).toBeNull();
    expect(nameFromText("2024")).toBeNull();
    expect(nameFromText("Über uns")).toBe("Über uns");
  });
  it("a call to action leaves the name to the path", () => {
    const one = candidatesFromLinks([
      { url: `https://${HOST}/blog/seed`, host: HOST, self: true, visible: true, text: "read the announcement →", month: "2020-01" },
      { url: `https://${HOST}/changelog`, host: HOST, self: true, visible: true, text: "changelog", month: "2020-01" },
    ] as never, HOST, 1);
    expect(Object.fromEntries(one.candidates.map((c) => [c.path, c.label]))).toEqual({ "/blog/seed": "Seed", "/changelog": "Changelog" });
  });
  it("counts what it left out, once per page", () => {
    expect(r.left).toEqual({ sign_in: 1, legal: 1, not_a_page: 1 });
  });
  it("lists the brand's other hosts apart", () => {
    expect(r.elsewhere).toEqual([{ host: `docs.${HOST}`, label: "Docs", months: 3 }]);
  });
  it("orders by how steadily the homepage linked, then kind, then the count, then the shorter path", () => {
    const c = (path: string, linkedMonths: number) => ({ ...r.candidates[0], path, key: pageKey(path), kind: pageKind(path), linkedMonths });
    // of 12 homepages: 12 and 9 are the steady band, 5 the middle, 2 the rare
    const got = [c("/x", 2), c("/careers", 12), c("/pricing", 9), c("/about/team", 9), c("/about", 9), c("/products", 5), c("/notes", 2)].sort(byLinks(12)).map((x) => x.path);
    expect(got).toEqual(["/pricing", "/about", "/about/team", "/careers", "/products", "/notes", "/x"]);
  });
  it("bands the share of homepages at two thirds and one third", () => {
    expect([linkBand(8, 12), linkBand(7, 12), linkBand(4, 12), linkBand(3, 12), linkBand(0, 12), linkBand(3, 0)]).toEqual([0, 1, 1, 2, 2, 2]);
    expect([linkBand(3, 3), linkBand(2, 3), linkBand(1, 3)]).toEqual([0, 0, 1]);
  });
  it("is the same whatever order the links arrive in", () => {
    expect(candidatesFromLinks([...links].reverse(), HOST, months.length)).toEqual(r);
  });
});

describe("candidates from the archive's page list", () => {
  it("keeps the host's own pages, one per page, without queries, files or sign-in", () => {
    const list: Capture[] = [
      ...rows("/", "202001"), ...rows("/work", "202101"), ...rows("/Work/", "202201"), ...rows("/work?x=1", "202301"), ...rows("/login", "202101"), ...rows("/a.pdf", "202101"), ...rows("/notes", "201901"),
      { timestamp: "20210115120000", original: "https://other.example.org/work", digest: "z", status: 200 },
    ];
    const r = candidatesFromArchive(list, HOST);
    expect(r.candidates.map((c) => c.path).sort()).toEqual(["/notes", "/work"]);
    expect(r.left).toEqual({ sign_in: 1, legal: 0, not_a_page: 1 });
    expect(r.candidates.every((c) => c.linkedMonths === 0)).toBe(true);
  });
  it("asks the archive for a whole host, one row an address, pages only", () => {
    const u = new URL(buildHostPagesUrl(HOST, 50));
    expect(u.searchParams.get("url")).toBe(HOST);
    expect(u.searchParams.get("matchType")).toBe("host");
    expect(u.searchParams.get("collapse")).toBe("urlkey");
    expect(u.searchParams.get("limit")).toBe("50");
    expect(u.searchParams.getAll("filter")).toEqual(["statuscode:200", "mimetype:text/html"]);
  });
});

describe("what the archive kept of a page", () => {
  it("counts page months and reads the first and last", () => {
    expect(seenFromHistory(rows("/pricing", "202103", "202106", "202301"))).toEqual({ months: 3, firstSeen: "2021-03", lastSeen: "2023-01", redirectsAfter: 0, sameAsHome: 0 });
  });
  it("does not count redirects as the page, and reports the ones after its last month", () => {
    expect(seenFromHistory(rows("/pricing", "202001>", "202103", "202106", "202301>", "202306>"))).toMatchObject({ months: 2, firstSeen: "2021-03", lastSeen: "2021-06", redirectsAfter: 2 });
  });
  it("is empty for an address that only ever redirected", () => {
    expect(seenFromHistory(rows("/old", "202001>", "202101>"))).toMatchObject({ months: 0, firstSeen: null, lastSeen: null });
  });
  it("spots the homepage under another address by its content, month for month", () => {
    const home = homeDigests(rows("/", "202101=h1", "202201=h2", "202301=h3"));
    const copy = seenFromHistory(rows("/home", "202101=h1", "202201=h2", "202301=own"), home);
    expect(copy.sameAsHome).toBe(2);
    expect(isHomeCopy(copy)).toBe(true);
    const real = seenFromHistory(rows("/pricing", "202101=p1", "202201=p2", "202301=h3"), home);
    expect(isHomeCopy(real)).toBe(false);
    expect(isHomeCopy(seenFromHistory([], home))).toBe(false);
  });
});

describe("the offer's order", () => {
  const page = (path: string, linkedMonths: number, months: number): SitePage => ({
    key: pageKey(path), path, readPath: path, variants: [{ path, months: linkedMonths }], label: labelFromPath(path), kind: pageKind(path), linkedMonths, firstLinked: "2020-01", lastLinked: "2023-01",
    months, firstSeen: "2020-01", lastSeen: "2023-01", redirectsAfter: 0,
  });
  it("puts the steadily linked first, then the kind, then more months kept", () => {
    // of 6 homepages: 6, 5 and 4 are the steady band, 2 the middle
    const got = rankPages([page("/careers", 6, 90), page("/pricing", 4, 30), page("/about", 5, 40), page("/team", 5, 60), page("/notes", 2, 90), page("/x", 6, 30)], 6).map((p) => p.path);
    expect(got).toEqual(["/pricing", "/team", "/about", "/careers", "/x", "/notes"]);
  });
  it("falls back to the kind and the months kept when no homepage was read", () => {
    expect(rankPages([page("/x", 0, 9), page("/work", 0, 2), page("/about", 0, 1), page("/writing", 0, 5)], 0).map((p) => p.path)).toEqual(["/about", "/writing", "/work", "/x"]);
  });
  it("does not depend on the order it was given", () => {
    const ps = [page("/a", 1, 1), page("/b", 1, 1), page("/pricing", 1, 1), page("/work", 3, 2)];
    expect(rankPages([...ps].reverse(), 3)).toEqual(rankPages(ps, 3));
  });
});

describe("sampling homepages before a first run", () => {
  it("takes the newest, the middle and the oldest page month, never a redirect", () => {
    const h = rows("/", "201801>", "201901", "202001", "202101", "202201", "202301", "202401>");
    expect(sampleCaptures(h).map((c) => c.timestamp.slice(0, 6))).toEqual(["202301", "202101", "201901"]);
  });
  it("stays inside the last fifteen years, where the brand is likelier to be itself", () => {
    const h = rows("/", "200001", "200101", "201501", "202001", "202501");
    expect(sampleCaptures(h).map((c) => c.timestamp.slice(0, 6))).toEqual(["202501", "202001", "201501"]);
  });
  it("gives what there is for a short history, and nothing for none", () => {
    expect(sampleCaptures(rows("/", "202301")).length).toBe(1);
    expect(sampleCaptures(rows("/", "202201", "202301")).length).toBe(2);
    expect(sampleCaptures(rows("/", "202301>"))).toEqual([]);
    expect(sampleCaptures([])).toEqual([]);
  });
});

describe("spreading over a long run", () => {
  it("keeps the first and last and never repeats", () => {
    const items = Array.from({ length: 100 }, (_, i) => i);
    const got = spread(items, 36);
    expect(got.length).toBe(36);
    expect(got[0]).toBe(0);
    expect(got[35]).toBe(99);
    expect(new Set(got).size).toBe(36);
    expect(spread([1, 2, 3], 36)).toEqual([1, 2, 3]);
  });
});

describe("a busy archive", () => {
  const offer = (n: number) => Array.from({ length: n }, () => ({}) as SitePage);
  const old = { schemaVersion: SITE_PAGES_VERSION, host: HOST, suggested: offer(5) } as const;
  it("does not replace a fuller offer with a thinner partial one", () => {
    expect(keepsEarlier(old, { host: HOST, partial: true, suggested: offer(0) })).toBe(true);
    expect(keepsEarlier(old, { host: HOST, partial: true, suggested: offer(4) })).toBe(true);
  });
  it("lets a complete answer, a fuller one or another site's through", () => {
    expect(keepsEarlier(old, { host: HOST, partial: false, suggested: offer(0) })).toBe(false);
    expect(keepsEarlier(old, { host: HOST, partial: true, suggested: offer(6) })).toBe(false);
    expect(keepsEarlier(old, { host: "other.example.org", partial: true, suggested: offer(0) })).toBe(false);
    expect(keepsEarlier(null, { host: HOST, partial: true, suggested: offer(0) })).toBe(false);
  });
});
