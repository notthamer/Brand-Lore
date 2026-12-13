import { describe, expect, it } from "vitest";
import { audience, audienceFromVoice, contrast, frameworkNames, htmlLang, jpegHeight, layoutFromHero, linkRoute, matchingClose, motion, navEntries, navLinks, socialProof, sprawl, techStack, velocity } from "../src/detect/insights.js";
import { PNG } from "pngjs";
import { CHROME_CLASS, countWords, fuzzyEqual, heroCopy, VOICE_SYSTEM, VoiceSchema } from "../src/detect/voice.js";

const html = `<html><head><script>var x=1</script></head><body>
<header><nav><a href="/">Home</a><a href="/products">Products</a><a href="/pricing">Pricing</a><a href="/docs">Docs</a><a href="/enterprise">Enterprise</a><a href="/contact">Contact sales</a></nav></header>
<main><h1>Financial infrastructure to grow your revenue</h1><p>Join the millions of companies that use Stripe.</p><a class="btn-primary" href="/start">Start now</a>
<section class="customer-logos"><img alt="Amazon logo"><img alt="OpenAI"><img alt="Shopify"><img alt="Stripe logo"></section>
<div id="__next"></div><script src="/_next/static/chunks/main.js"></script></main></body></html>`;

describe("insights", () => {
  it("counts nav links and flags pricing, docs, enterprise and sales", () => {
    expect(navLinks(html)).toHaveLength(6);
    const s = sprawl(html);
    expect(s).toMatchObject({ navLinks: 6, hasPricing: true, hasDocs: true, hasEnterprise: true, hasContactSales: true });
  });
  it("needs two signals for a framework", () => {
    expect(techStack(html).frameworks).toEqual(["Next.js"]);
    expect(techStack('<div id="__next"></div>').frameworks).toEqual([]);
  });
  it("reads customer logos but drops the brand's own and UI link labels", () => {
    expect(socialProof(html, "Stripe")).toEqual(["Amazon", "OpenAI", "Shopify"]);
    // #16/#106: the wall needs three names; link labels and multi-word UI strings are dropped structurally, not by an English word list.
    const wall = '<section class="logos"><img alt="Hertz"><a aria-label="Read Hertz\'s story"></a><img alt="Copy as SVG to Clipboard"><img alt="Lovable"><img alt="Ramp"></section>';
    expect(socialProof(wall)).toEqual(["Hertz", "Lovable", "Ramp"]);
  });
  it("reads framework names from strings or objects", () => {
    expect(frameworkNames(["Next.js", { name: "React", confidence: "high" }, { framework: "Tailwind" }])).toEqual(["Next.js", "React", "Tailwind"]);
  });
  it("labels the audience from the words used", () => {
    expect(["enterprise", "mixed"]).toContain(audience(navLinks(html), html).label);
  });
  it("velocity from distinct digests in a month", () => {
    const caps = ["20240601", "20240602", "20240603"].map((t, i) => ({ timestamp: `${t}000000`, original: "", digest: i < 2 ? "a" : "b" }));
    expect(velocity(caps, "2024-06")).toEqual({ distinctVersionsPerMonth: 2, capturesPerMonth: 3, ratio: 0.67 });
  });
  it("extracts hero copy", () => {
    expect(heroCopy(html)).toEqual({ headline: "Financial infrastructure to grow your revenue", subhead: "Join the millions of companies that use Stripe.", ctas: ["Start now"] });
  });
});

describe("contrast, layout, jpeg", () => {
  it("rates text and cta contrast against the surface", () => {
    const c = contrast({ colors: { primary: "#635BFF", cta: "#0A2540", accent: "#635BFF", surface: "#FFFFFF", text: "#425466", palette: [] } } as never);
    expect(c!.textAA).toBe(true);
    expect(c!.ctaAA).toBe(true);
    expect(contrast({ colors: { primary: "#000", accent: "#000", surface: "#FFFFFF", text: "#CCCCCC", palette: [] } } as never)!.textAA).toBe(false);
  });
  it("reads hero composition from where the ink is", () => {
    const mk = (fill: (x: number, y: number) => boolean) => { const img = new PNG({ width: 90, height: 90 }); for (let y = 0; y < 90; y++) for (let x = 0; x < 90; x++) { const i = (90 * y + x) << 2; const on = fill(x, y); img.data[i] = img.data[i + 1] = img.data[i + 2] = on ? 0 : 255; img.data[i + 3] = 255; } return PNG.sync.write(img); };
    expect(layoutFromHero(mk((x) => x < 30), "#FFFFFF")!.composition).toBe("left");
    expect(layoutFromHero(mk((x) => x >= 30 && x < 60), "#FFFFFF")!.composition).toBe("centred");
    expect(layoutFromHero(mk(() => true), "#FFFFFF")!.composition).toBe("full-bleed");
  });
  it("reads a JPEG height from its SOF marker", () => {
    const sof = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x0b, 0xb8, 0x05, 0xa0, 0x03]);
    expect(jpegHeight(sof)).toBe(3000);
  });
});

// ---- Audit fixes: #16 #105 #106 ----

describe("#16 sprawl flags come from href slugs and hosts, in any language", () => {
  const wb = (path: string) => `https://web.archive.org/web/20240615000314/https://acme.example${path}`;
  it("flags a German nav through its English slugs, under a locale prefix and a Wayback prefix", () => {
    const de = `<nav><a href="/de/">Start</a><a href="${wb("/de/pricing")}">Preise</a><a href="/de/enterprise">Unternehmen</a><a href="https://docs.acme.example/de">Dokumentation</a><a href="/web/20240615000314/https://acme.example/de/contact-sales">Vertrieb kontaktieren</a></nav>`;
    expect(sprawl(de)).toMatchObject({ hasPricing: true, hasEnterprise: true, hasDocs: true, hasContactSales: true });
    expect(navEntries(de).map((e) => e.href)).toContain("/de/enterprise");
  });
  it("flags a Japanese nav the same way and stays off for a retail nav", () => {
    const ja = `<nav><a href="/ja/pricing">料金</a><a href="/ja/developers">開発者向け</a><a href="/ja/demo">デモを予約</a></nav>`;
    expect(sprawl(ja)).toMatchObject({ hasPricing: true, hasDocs: true, hasContactSales: true, hasEnterprise: false });
    const shop = `<nav><a href="/collections/all">Shop</a><a href="/pages/about">About</a><a href="/cart">Cart</a></nav>`;
    expect(sprawl(shop)).toMatchObject({ hasPricing: false, hasEnterprise: false, hasDocs: false, hasContactSales: false });
  });
  it("keeps the link text as a secondary signal", () => {
    expect(sprawl('<nav><a href="/p/1">Pricing</a><a href="/c">Contact sales</a></nav>')).toMatchObject({ hasPricing: true, hasContactSales: true });
  });
  it("records the page language", () => {
    expect(htmlLang('<html lang="ja"><body></body></html>')).toBe("ja");
    expect(htmlLang("<html class='x' lang=\"en-US\">")).toBe("en-US");
    expect(htmlLang("<html>")).toBeUndefined();
  });
});

describe("#16 audience falls back to the model-read voice when the regex says unknown", () => {
  it("fills unknown from voice.audience, keeps a regex label, and ignores the escape values", () => {
    expect(audienceFromVoice({ label: "unknown", evidence: [] }, { audience: "developers" })).toEqual({ label: "developers", evidence: [], source: "voice" });
    expect(audienceFromVoice({ label: "unknown", evidence: [] }, { audience: "smb" })).toEqual({ label: "smb", evidence: [], source: "voice" });
    expect(audienceFromVoice({ label: "enterprise", evidence: ["enterprise"] }, { audience: "developers" })).toEqual({ label: "enterprise", evidence: ["enterprise"] });
    expect(audienceFromVoice({ label: "unknown", evidence: [] }, { audience: "other" })).toEqual({ label: "unknown", evidence: [] });
    expect(audienceFromVoice({ label: "unknown", evidence: [] }, undefined)).toEqual({ label: "unknown", evidence: [] });
    expect(audience([], "<html lang=\"ja\"><body><p>オンライン決済を簡単に</p></body></html>").label).toBe("unknown");
  });
});

describe("#106/#16 socialProof is structural: three names, a trust caption or a logo-wall class, no commerce", () => {
  it("reads a Japanese logo wall under a logo-wall class", () => {
    const wall = '<section class="logo-wall"><img alt="株式会社メルカリ"><img alt="楽天"><svg aria-label="サイバーエージェント"></svg></section>';
    expect(socialProof(wall)).toEqual(["株式会社メルカリ", "楽天", "サイバーエージェント"]);
  });
  it("accepts a plain container when a trust caption precedes it, and rejects it without one", () => {
    const row = '<div class="row"><img alt="Hertz"><img alt="Lovable"><img alt="Ramp"></div>';
    expect(socialProof(`<p>Trusted by teams at</p>${row}`)).toEqual(["Hertz", "Lovable", "Ramp"]);
    expect(socialProof(`<p>Our latest features</p>${row}`)).toEqual([]);
    expect(socialProof(`<section class="partners">${row}</section>`)).toEqual([]);
  });
  it("needs three names and ignores link labels, sentences and long UI strings", () => {
    expect(socialProof('<section class="logos"><img alt="Hertz"><img alt="Lovable"></section>')).toEqual([]);
    const noisy = '<section class="logos"><img alt="Hertz"><img alt="Read the Hertz story."><a aria-label="Open the Lovable case study"></a><img alt="Lovable"><img alt="Ramp"><img alt="Copy as SVG to Clipboard"><img alt="1"><svg><title>Notion</title></svg></section>';
    expect(socialProof(noisy)).toEqual(["Hertz", "Lovable", "Ramp", "Notion"]);
  });
  it("excludes shop-by-brand grids and anything with prices or a cart", () => {
    expect(socialProof('<div class="brands-grid"><img alt="Nike"><img alt="Adidas"><img alt="Puma"></div>')).toEqual([]);
    expect(socialProof('<section class="logos"><img alt="Nike"><img alt="Adidas"><img alt="Puma"><span>$49.00</span><button>Add to cart</button></section>')).toEqual([]);
    expect(socialProof('<section class="logos"><img alt="Nike"><img alt="Adidas"><img alt="Puma"><span>￥4,900</span></section>')).toEqual([]);
  });
});

describe("heroCopy on a page with no heading tag", () => {
  const p = (px: number, t: string) => `<p style="--builder-font-size:${px}px;text-align:center">${t}</p>`;
  it("reads the largest declared paragraph, and the line under it", () => {
    expect(heroCopy(`<nav>${p(90, "Menu of many things")}</nav>${p(16, "A small line first")}${p(79, "The simple way to bake")}${p(20, "Bread for everyone.")}${p(79, "The simple way to fry")}`, { brand: "Acme" }))
      .toMatchObject({ headline: "The simple way to bake", subhead: "Bread for everyone." });
  });
  it("reads a plain block holding only words", () => {
    expect(heroCopy(`<div><div style="font-size: 74px; font-weight: 700;">All-in-one bakery</div></div>${p(20, "Bake, plan and sell.")}`).headline).toBe("All-in-one bakery");
  });
  it("reads a large paragraph above the h2s, and leaves one below them alone", () => {
    expect(heroCopy(`${p(60, "The simple way to bake")}<h2>How the oven really works</h2>`).headline).toBe("The simple way to bake");
    expect(heroCopy(`<h2>How the oven really works</h2>${p(60, "The simple way to bake")}`).headline).toBe("How the oven really works");
  });
  it("leaves out a name tag moved over the words, and keeps words caught mid-animation", () => {
    const tag = (t: string, x: number) => `<div style="transform: translate3d(${x}px, -30px, 0px);"><svg></svg><div class="t">${t}</div></div>`;
    expect(heroCopy(`<h1><span>Where${tag("Ana", -129)}</span> <span>bakers${tag("Bo", 267)}</span> work together</h1>`).headline).toBe("Where bakers work together");
    expect(heroCopy(`<h1><div style="transform: translate(0px, 12px)">Where</div> <div style="transform: translate(0px, 12px)">bakers</div></h1>`).headline).toBe("Where bakers");
  });
  it("skips a title in a screen-reader block, unless its words are drawn right after it", () => {
    expect(heroCopy(`<div class="sr-only"><h1>Acme makes bread for all</h1></div><h2>Ovens on your desktop</h2>`).headline).toBe("Ovens on your desktop");
    expect(heroCopy(`<h1 class="sr-only">Learns how you bake, then bakes.</h1><div aria-hidden="true"><p>Learns how</p><p>you <img> bake,</p><a>Meet us</a><p>then bakes.</p></div><h2>Every town gets a baker</h2>`).headline).toBe("Learns how you bake, then bakes.");
  });
  it("does not take a section title further down for the headline, and joins a full stop to its word", () => {
    expect(heroCopy(`<h2>Latest news</h2><h2>Stories</h2><h2>Get started with the oven</h2>`).headline).toBe("");
    expect(heroCopy(`<h1>Every town gets a <span>Baker</span> <span>.</span></h1>`).headline).toBe("Every town gets a Baker.");
  });
  it("stays empty when a heading exists or no paragraph is that large", () => {
    expect(heroCopy(`<h1>Acme</h1>${p(79, "The simple way to bake")}`, { brand: "Acme" }).headline).toBe("");
    expect(heroCopy(p(18, "The simple way to bake")).headline).toBe("");
  });
});

describe("heroCopy reads what a visitor reads", () => {
  it("joins a headline whose single letters wear tags of their own, and still parts words in tags", () => {
    expect(heroCopy('<h1><span id="x">B<span class="p">a</span>ke your brea<b>d</b> tod<span class="p">a</span>y</span></h1>').headline).toBe("Bake your bread today");
    expect(heroCopy("<h1><span>Bread</span><span>for everyone</span></h1>").headline).toBe("Bread for everyone");
    expect(heroCopy("<h1><span>Fresh bread daily</span><span>Fresh bread daily</span></h1>").headline).toBe("Fresh bread daily");
  });
  it("takes no label, date, script notice, cut-off line or repeat of the headline for the line under it", () => {
    const under = (x: string) => heroCopy(`<h1>The simple way to bake</h1>${x}`).subhead, real = "<p>Fresh bread at your door every day.</p>";
    for (const skip of ["<noscript><p>Please turn JavaScript on to see bread.</p></noscript>", "<p>Slide 1 of 8</p>", "<p>August 24, 2022</p>",
      "<p>The simple way to bake</p>", '<p class="sr-only">Opens the bread menu for you</p>', "<p>Press the down arrow key to pick a day.</p>"]) expect(under(skip + real)).toBe("Fresh bread at your door every day.");
    for (const none of ["<p>Turn Javascript on so bread can work.</p>", "<p>Trusted by bakers at</p>", "<p>Quicklinks</p>", "<p>Introducing bread</p>"]) expect(under(none + real)).toBe("");
  });
});

describe("#106 heroCopy picks a headline, not the logo, a menu header or a hidden h1", () => {
  it("skips sr-only, empty, brand-equal, nav-classed and in-nav h1s, and never a footer heading", () => {
    const page = `<header><h1 class="SiteHeader__logo"><svg><title>Acme</title></svg></h1><nav><h1>Global Payments</h1></nav><h1 class="SiteNavList__title">Products</h1><h1 class="SiteMobileProductsNavGroup__title">Money Management</h1>
<h1 class="sr-only">Acme homepage</h1><h1>Acme</h1><h1 class="hero">Payments infrastructure for the internet</h1><p>Millions of companies use Acme.</p></header><footer><h1 class="title">Ready to get started? Get in touch.</h1></footer>`;
    const c = heroCopy(page, { brand: "Acme", host: "acme.com" });
    expect(c.headline).toBe("Payments infrastructure for the internet");
    expect(c.subhead).toBe("Millions of companies use Acme.");
    expect(heroCopy('<main><h1 class="x">Acme homepage</h1><h2>Inspiration for future getaways</h2></main><footer><h2 class="h5">Join Us On</h2><h1>Ready to get started? Get in touch.</h1></footer>', { brand: "Acme" }).headline).toBe("Inspiration for future getaways");
    expect(heroCopy('<footer><h1>Ready to get started? Get in touch.</h1></footer>').headline).toBe("");
    expect(heroCopy('<h1 class="canvas-title navy">Everything for your garden</h1>').headline).toBe("Everything for your garden");
  });
  it("falls back to the first h1 or h2 with three or more words, counting words in any script", () => {
    expect(heroCopy('<h1>Acme Shop</h1><h2>Shop</h2><h2>Everything for your garden</h2>', { host: "acme-shop.com" }).headline).toBe("Everything for your garden");
    expect(heroCopy('<h1>アクメ</h1><h2>オンライン決済を簡単に</h2>', { brand: "アクメ" }).headline).toBe("オンライン決済を簡単に");
    expect(heroCopy('<h1>Acme</h1><h2>Shop</h2>', { brand: "Acme" }).headline).toBe("");
    expect(heroCopy('<header><h1 class="uppercase">Welcome home</h1></header>').headline).toBe("Welcome home");
  });
  it("fuzzy-equal folds case, width, punctuation and the host's TLD", () => {
    expect(fuzzyEqual("Acme®", "acme")).toBe(true);
    expect(fuzzyEqual("Acme Inc.", "acme")).toBe(true);
    expect(fuzzyEqual("Acme Shop", "acme-shop.com")).toBe(true);
    expect(fuzzyEqual("Acme Shop", "www.acme-shop.co.uk")).toBe(true);
    expect(fuzzyEqual("Everything for your garden", "acme")).toBe(false);
    expect(fuzzyEqual("Acme homepage", "Acme")).toBe(true);
    expect(fuzzyEqual("Acme powers the open internet", "Acme")).toBe(false);
    expect(countWords("オンライン決済を簡単に")).toBeGreaterThanOrEqual(3);
    expect(countWords("Welcome home")).toBe(2);
  });
});

describe("#105 voice enums carry an escape value and the prompt asks for English", () => {
  it("parses other and unknown, and still parses the old values", () => {
    const base = { tone: ["warm", "direct"], sentence_length: "short", jargon: "low", cta_verb: "start", category_phrase: "x", one_line: "y" };
    expect(VoiceSchema.safeParse({ ...base, person: "unknown", audience: "other" }).success).toBe(true);
    expect(VoiceSchema.safeParse({ ...base, person: "we", audience: "developers" }).success).toBe(true);
    expect(VoiceSchema.safeParse({ ...base, person: "they", audience: "developers" }).success).toBe(false);
    expect(VOICE_SYSTEM).toMatch(/answer in English/i);
  });
});

// ---- Review fixes: #6 #7 #8 #9/#13 ----

describe("#6 socialProof reads a wall to its own close tag, nesting included", () => {
  it("reads logos that sit in their own nested divs and stops before the next sibling", () => {
    const items = ["Acme", "Globex", "Initech", "Umbrella"].map((n) => `<div class="item"><div class="frame"><img alt="${n}"></div></div>`).join("");
    // Hooli sits in the next sibling: it is read only if the wall runs past its own </div>.
    expect(socialProof(`<p>Trusted by</p><div class="customer-logos">${items}</div><div class="x"><img alt="Hooli"></div>`)).toEqual(["Acme", "Globex", "Initech", "Umbrella"]);
  });
  it("counts only tags of the same name, skips look-alike names and self-closing tags", () => {
    const h = '<div a><div></div><divider></divider><div/><DIV>x</DIV></div>tail';
    const from = '<div a>'.length;
    expect(matchingClose(h, from, "div")).toBe(h.indexOf("</div>tail") - from);
    expect(matchingClose("<div><div>", 5, "div")).toBe(-1);
    expect(matchingClose(`<div>${"x".repeat(50)}</div>`, 5, "div", 20)).toBe(-1);
  });
});

describe("#7 heroCopy skips a heading whose class value starts with nav, menu or logo", () => {
  it("matches the word at the start of the value, after a separator and in camel or Pascal case", () => {
    for (const cls of ["logo", "menu-title", "nav__heading", "nav", "Logo_root__x1", "NavBar", "site-logo", "SiteNavList__title", "x menu"]) expect(CHROME_CLASS.test(` class="${cls}"`), cls).toBe(true);
    for (const cls of ["navy", "canvas-title navy", "menus", "Navigation", "hero", "logotype-hero"]) expect(CHROME_CLASS.test(` class="${cls}"`), cls).toBe(false);
  });
  it("returns the hero h1, not the logo h1 that leads the page", () => {
    expect(heroCopy('<h1 class="logo">Acme Widgets International</h1><h1>Build faster with us</h1>', { brand: "Zeta" }).headline).toBe("Build faster with us");
    expect(heroCopy('<h1 class="menu-title">Products and pricing plans</h1><h1>Build faster with us</h1>').headline).toBe("Build faster with us");
  });
});

describe("#8 linkRoute strips a first segment only when it is a language or country code", () => {
  it("keeps /api, /api-docs, /dev and /app, strips /en-us, /ja, /pt_BR, /zh-hans and Stripe's /us", () => {
    expect(linkRoute("/api").slug).toBe("api");
    expect(linkRoute("/api-docs").slug).toBe("api-docs");
    expect(linkRoute("/dev/").slug).toBe("dev");
    expect(linkRoute("/app/settings").slug).toBe("app/settings");
    expect(linkRoute("/en-us/pricing").slug).toBe("pricing");
    expect(linkRoute("/ja/docs").slug).toBe("docs");
    expect(linkRoute("/pt_BR/pricing").slug).toBe("pricing");
    expect(linkRoute("/zh-hans/docs/api").slug).toBe("docs/api");
    expect(linkRoute("https://web.archive.org/web/20190101000000/https://stripe.com/us/pricing")).toEqual({ host: "stripe.com", slug: "pricing" });
  });
  it("flags docs from /api links whose text is localised", () => {
    expect(sprawl('<nav><a href="/api">Referenz</a><a href="/api-docs">Entwickler-Doku</a></nav>').hasDocs).toBe(true);
  });
});

describe("#9/#13 velocity counts page rows only", () => {
  const row = (day: number, digest: string, status?: number) => ({ timestamp: `202305${String(day).padStart(2, "0")}000000`, original: "", digest, ...(status !== undefined ? { status } : {}) });
  it("ignores redirect rows: two pages and 29 redirects with one digest are two versions in two captures", () => {
    const caps = [row(1, "a", 200), row(20, "b"), ...Array.from({ length: 29 }, (_, i) => row(i + 1, "r", i % 2 ? 301 : 302))];
    expect(velocity(caps, "2023-05")).toEqual({ distinctVersionsPerMonth: 2, capturesPerMonth: 2, ratio: 1 });
    expect(velocity([row(3, "r", 301)], "2023-05")).toBeUndefined();
  });
});

describe("insights motion uses the one motion definition (durationStats)", () => {
  it("reads a duration from its CSS value when Dembrandt gives no ms, and weights by count with no cap", () => {
    expect(motion({ motion: { durations: [{ value: "0.08s", count: 3 }, { value: "0.3s", count: 1 }] } })).toEqual({ transitions: 4, medianMs: 80 });
    expect(motion({ motion: { durations: [{ ms: 100, count: 500 }, { ms: 300, count: 300 }] } })).toEqual({ transitions: 800, medianMs: 100 });
    expect(motion({ motion: { durations: [] } })).toBeUndefined();
  });
});
