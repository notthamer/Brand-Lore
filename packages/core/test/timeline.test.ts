import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import * as TIERS from "../src/timeline/verify.js";
import { confirmQuote, fold, pageDate, quoteStatesDate, seenUrls, spanOf, urlKey, verifyCandidate, type FetchedPage, type PageFetcher, type Verified } from "../src/timeline/verify.js";
import { mergeVerified, sameSubject, subjectOf } from "../src/timeline/merge.js";
import { PASSES, searchShare, userPrompt } from "../src/timeline/passes.js";
import { queriesOf, runPass } from "../src/timeline/search.js";
import { writeTimeline } from "../src/timeline/run.js";
import type { CandidateT } from "../src/timeline/schema.js";

const cand = (o: Partial<CandidateT> = {}): CandidateT => ({
  class: "funding", claim: "Acme raised a Series B.", date: "2015-03", datePrecision: "month", url: "https://news.example.org/acme-series-b", publisher: "Example News",
  quote: "Acme said on Tuesday it had raised $40 million in a Series B round", subject: { amount: "$40 million", round: "Series B", role: null, person: null, org: null }, ...o,
});
const page = (body: string, head = ""): FetchedPage => ({ html: `<html><head>${head}</head><body>${body}</body></html>`, status: 200, via: "live", file: "x.html" });
const fetcherOf = (pages: Record<string, FetchedPage | null>): PageFetcher => async (url) => (url in pages ? pages[url] : null);

describe("folding and quotes", () => {
  it("matches across entities, curly quotes, dashes, whitespace and case", () => {
    expect(fold("It’s  “New” — OK&amp;done")).toBe(`it's "new" - ok&done`);
    expect(confirmQuote("Acme’s new  logo — drawn in-house", "<p>ACME's new logo - drawn in-house, it said</p>".replace(/<[^>]+>/g, " "))).toBe(true);
    expect(confirmQuote("a sentence the page never says", "a different sentence")).toBe(false);
  });
  it("treats URLs as the same across scheme, www, trailing slash and tracking parameters", () => {
    expect(urlKey("https://www.news.example.org/a/?utm_source=x")).toBe(urlKey("http://news.example.org/a"));
    expect(urlKey("https://news.example.org/a?id=2")).not.toBe(urlKey("https://news.example.org/a?id=3"));
  });
});

describe("page dates in the pre-registered order", () => {
  it("prefers article:published_time, then JSON-LD, then <time>, then the URL path", () => {
    const meta = '<meta property="article:published_time" content="2015-03-10T08:00:00Z">', ld = '<script type="application/ld+json">{"datePublished":"2015-04-01"}</script>', time = '<time datetime="2015-05-02">';
    expect(pageDate(`${ld}${meta}${time}`, "https://x.example/2016/01/a")).toEqual({ date: "2015-03-10", source: "page" });
    expect(pageDate(`${ld}${time}`, "https://x.example/2016/01/a")).toEqual({ date: "2015-04-01", source: "page" });
    expect(pageDate(time, "https://x.example/2016/01/a")).toEqual({ date: "2015-05-02", source: "page" });
    expect(pageDate("", "https://x.example/2016/01/a")).toEqual({ date: "2016-01-01", source: "url" });
    expect(pageDate("", "https://x.example/about")).toBeNull();
  });
  it("reads a stated date as a span and finds it in a quote", () => {
    expect(spanOf("2015", "year")).toEqual({ from: "2015-01-01", to: "2015-12-31" });
    expect(spanOf("2016-02", "month")).toEqual({ from: "2016-02-01", to: "2016-02-29" });
    expect(spanOf("2015-13", "month")).toBeNull();
    expect(quoteStatesDate("In March 2015 the company raised", "2015-03", "month")).toBe(true);
    expect(quoteStatesDate("The company raised money in 2015", "2015-03", "month")).toBe(false);
    expect(quoteStatesDate("The company raised money in 2015", "2015-03", "year")).toBe(true);
  });
});

describe("the verify gate", () => {
  const url = cand().url, seen = new Set([urlKey(url)]);
  const good = page("<p>Acme said on Tuesday it had raised $40 million in a Series B round led by a fund.</p>", '<meta property="article:published_time" content="2015-03-17T00:00:00Z">');
  it("accepts a quote on a page we fetched, dated by the page", async () => {
    const v = await verifyCandidate(cand(), { pass: "A", seen, fetch: fetcherOf({ [url]: good }) }) as Verified;
    expect("rule" in v).toBe(false);
    expect(v.date).toEqual({ from: "2015-03-17", to: "2015-03-17", precision: "day", source: "page" });
    expect(v.gradeCap).toBe("B"); expect(v.source.check).toBe("raw_confirmed");
  });
  it("rejects a URL the pass never saw", async () => {
    expect(await verifyCandidate(cand(), { pass: "A", seen: new Set(), fetch: fetcherOf({ [url]: good }) })).toMatchObject({ rule: "url_not_seen" });
  });
  it("rejects a quote that is not on the page (an injected or paraphrased result)", async () => {
    expect(await verifyCandidate(cand({ quote: "Acme raised forty million dollars from investors this week" }), { pass: "A", seen, fetch: fetcherOf({ [url]: good }) })).toMatchObject({ rule: "quote_absent" });
  });
  it("rejects a page that could not be fetched, and a quote too short to mean anything", async () => {
    expect(await verifyCandidate(cand(), { pass: "A", seen, fetch: fetcherOf({ [url]: null }) })).toMatchObject({ rule: "fetch_failed" });
    expect(await verifyCandidate(cand({ quote: "raised $40 million" }), { pass: "A", seen, fetch: fetcherOf({ [url]: good }) })).toMatchObject({ rule: "quote_too_short" });
  });
  it("keeps the model's date only as unconfirmed (grade C) when neither quote nor page dates it", async () => {
    const late = page("<p>Acme said on Tuesday it had raised $40 million in a Series B round.</p>", '<meta property="article:published_time" content="2019-01-01T00:00:00Z">');
    const v = await verifyCandidate(cand(), { pass: "A", seen, fetch: fetcherOf({ [url]: late }) }) as Verified;
    expect(v.date.source).toBe("model"); expect(v.gradeCap).toBe("C");
  });
  it("collects seen URLs from tool results but not from the model's own text", () => {
    const s = seenUrls([{ type: "text", text: "see https://made.example/up" }, { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://news.example.org/a", encrypted_content: "https://hidden.example/" }] }, { type: "code_execution_tool_result", content: { stdout: "found https://other.example/b." } }]);
    expect(s.has(urlKey("https://news.example.org/a"))).toBe(true); expect(s.has(urlKey("https://other.example/b"))).toBe(true);
    expect(s.has(urlKey("https://made.example/up"))).toBe(false); expect(s.has(urlKey("https://hidden.example/"))).toBe(false);
  });
});

describe("source tiers", () => {
  it("ranks the brand's own site and filings first, then the fixed press lists, then anything else", () => {
    const { tierOf } = TIERS;
    expect(tierOf("https://acme.example/newsroom/a", "acme.example")).toBe("primary");
    expect(tierOf("https://investors.acme.example/a", "acme.example")).toBe("primary");
    expect(tierOf("https://www.sec.gov/Archives/a", "acme.example")).toBe("primary");
    expect(tierOf("https://techcrunch.com/2015/03/a", "acme.example")).toBe("press");
    expect(tierOf("https://www.dezeen.com/a", "acme.example")).toBe("press");
    expect(tierOf("https://dossier.example.net/acme", "acme.example")).toBe("secondary");
    expect(tierOf("https://notacme.example/a", "acme.example")).toBe("secondary");
  });
});

describe("people and merging", () => {
  const v = (o: Partial<CandidateT>, date: Verified["date"], publisher = "Example News", quote?: string): Verified => {
    const c = cand(o); return { candidate: c, source: { name: "search", pass: "A", url: `${c.url}#${publisher}`, publisher, publishedAt: null, quote: quote ?? c.quote, check: "raw_confirmed", via: "live", page: "x", tier: publisher === "Other Wire" ? "press" : "secondary" }, date, gradeCap: date.source === "model" ? "C" : "B" };
  };
  const d = (from: string, source: Verified["date"]["source"] = "page"): Verified["date"] => ({ from, to: from, precision: "day", source });
  it("names a person only in a stated company role, in a people class, when the quote names them", () => {
    const lead = { class: "leadership" as const, subject: { amount: null, round: null, role: "chief executive officer", person: "Pat Example", org: null } };
    expect(subjectOf(v(lead, d("2018-01-01"), "N", "Pat Example was named chief executive officer of the company today")).person).toBe("Pat Example");
    expect(subjectOf(v(lead, d("2018-01-01"), "N", "The company named a new chief executive officer today")).person).toBeUndefined();
    expect(subjectOf(v({ ...lead, subject: { ...lead.subject, role: "investor" } }, d("2018-01-01"), "N", "Pat Example was named investor of the company today")).person).toBeUndefined();
    expect(subjectOf(v({ ...lead, class: "funding" }, d("2018-01-01"), "N", "Pat Example was named chief executive officer of the company today")).person).toBeUndefined();
  });
  it("merges one round reported by two publishers within 31 days, and keeps different rounds apart", () => {
    const evs = mergeVerified([v({}, d("2015-03-17")), v({}, d("2015-03-20"), "Other Wire"), v({ subject: { amount: "$110 million", round: "Series C", role: null, person: null, org: null } }, d("2015-03-25"))]);
    expect(evs).toHaveLength(2);
    expect(evs[0]).toMatchObject({ class: "funding", corroboration: 2, gradeCap: "B", review: [], tier: "press", weak: false });
    expect(evs[1]).toMatchObject({ tier: "secondary", weak: true });
    expect(evs[0].sources).toHaveLength(2);
    expect(sameSubject({ round: "Series B" }, { round: "series b" })).toBe(true);
    expect(sameSubject({ amount: "$40 million" }, { amount: "$110 million" })).toBe(false);
  });
  it("flags dates more than 7 days apart inside one event, prefers the best-dated source, and drops suppressed ids", () => {
    const evs = mergeVerified([v({}, d("2015-03-02", "model")), v({}, d("2015-03-20"), "Other Wire")]);
    expect(evs).toHaveLength(1); expect(evs[0].review).toEqual(["date_conflict"]); expect(evs[0].date.from).toBe("2015-03-20");
    expect(mergeVerified([v({}, d("2015-03-20"))], new Set([evs[0].id]))).toHaveLength(0);
  });
});

describe("the passes", () => {
  it("carries no brand and splits the searches", () => {
    expect(PASSES.map((p) => p.id)).toEqual(["A", "B", "C", "D", "E"]); // E: who made the look (2026-12-10)
    expect(PASSES.find((p) => p.id === "D")!.allowedDomains!.length).toBeGreaterThan(3);
    expect(searchShare(10)).toBe(2); expect(searchShare(8)).toBe(1); expect(searchShare(3)).toBe(1);
    expect(userPrompt(PASSES[0], { brand: "Acme", host: "acme.example", sinceYear: 2012, today: "2026-11" })).toMatch(/Company: Acme[\s\S]*funding:/);
  });
});

describe("a search pass with a fake client", () => {
  let root: string;
  afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); });
  const answer = { candidates: [cand()] };
  const fake = (calls: unknown[]) => () => ({ messages: { parse: async (args: Record<string, unknown>) => {
    calls.push(args);
    if (calls.length === 1) return { content: [{ type: "server_tool_use", name: "web_search", input: { query: "acme series b" } }, { type: "web_search_tool_result", content: [{ type: "web_search_result", url: cand().url, title: "t", encrypted_content: "", page_age: null }] }], usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 1 } }, stop_reason: "pause_turn" };
    return { content: [{ type: "text", text: JSON.stringify(answer) }], usage: { input_tokens: 2000, output_tokens: 200, server_tool_use: { web_search_requests: 1 } }, stop_reason: "end_turn", parsed_output: answer };
  } } });
  it("resumes a paused turn, records queries, seen URLs and cost, and reads the cache the second time", async () => {
    root = await mkdtemp(join(tmpdir(), "bl-tl-")); const calls: unknown[] = [];
    const ctx = { brand: "Acme", host: "acme.example", today: "2026-11" };
    const r = await runPass({ pass: PASSES[0], ctx, searches: 2, dir: root, client: fake(calls) as never });
    expect(calls).toHaveLength(2);
    expect((calls[1] as { messages: unknown[] }).messages).toHaveLength(2);
    expect(r.queries).toEqual(["acme series b"]); expect(r.seen).toContain(urlKey(cand().url)); expect(r.searches).toBe(2);
    expect(r.usd).toBeCloseTo((3000 * 2 + 300 * 10) / 1e6 + 0.02, 6);
    const again = await runPass({ pass: PASSES[0], ctx, searches: 2, dir: root, client: fake(calls) as never });
    expect(calls).toHaveLength(2); expect(again.cached).toBe(true); expect(again.answer).toEqual(r.answer);
    expect(queriesOf([{ type: "server_tool_use", name: "web_fetch", input: { url: "x" } }])).toEqual([]);
  });
});

describe("the timeline end to end", () => {
  let root: string;
  afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); });
  it("runs the passes, rejects what fails the gate, keeps a failed pass as partial, writes receipts and the ledger", async () => {
    root = await mkdtemp(join(tmpdir(), "bl-tl-"));
    await mkdir(join(root, "acme.example"), { recursive: true });
    await writeFile(join(root, "acme.example", "identity.json"), JSON.stringify({ brandName: "Acme", startMonth: "2012-04" }));
    const good = cand(), fake = cand({ url: "https://news.example.org/fake", quote: "Acme was bought by a giant for a billion dollars last night" , class: "acquired_by" });
    const client = () => ({ messages: { parse: async (args: { messages: { content: string }[] }) => {
      const text = args.messages[0].content;
      if (/Classes for this pass:\n- leadership/.test(text)) throw new Error("overloaded");
      const isA = /- funding:/.test(text), cands = isA ? [good, good] : /- acquisition_of/.test(text) ? [fake] : [];
      return { content: [{ type: "web_search_tool_result", content: [{ type: "web_search_result", url: good.url }, { type: "web_search_result", url: fake.url }] }], usage: { input_tokens: 100, output_tokens: 10, server_tool_use: { web_search_requests: 1 } }, stop_reason: "end_turn", parsed_output: { candidates: cands } };
    } } });
    const fetcher = fetcherOf({ [good.url]: page(`<p>${good.quote}.</p>`, '<meta property="article:published_time" content="2015-03-17T00:00:00Z">'), [fake.url]: page("<p>Nothing like that happened.</p>") });
    const r = await writeTimeline({ url: "https://acme.example", out: root, client: client as never, fetcher, now: new Date("2026-11-04T00:00:00Z") });
    expect(r.exitCode).toBe(3);
    const t = r.timeline;
    expect(t.events).toHaveLength(1); expect(t.events[0]).toMatchObject({ class: "funding", date: { from: "2015-03-17", source: "page" } });
    expect(t.rejected.map((x) => x.rule).sort()).toEqual(["duplicate", "quote_absent"]);
    expect(t.passes.find((p) => p.pass === "B")!.status).toBe("failed");
    expect(t.budget.searches).toBe(4); expect(t.budget.spentUsd).toBeGreaterThan(0);
    expect(t.sources.find((s) => s.name === "wikidata")!.status).toBe("not_run");
    const onDisk = JSON.parse(await readFile(join(root, "acme.example", "timeline", "timeline.json"), "utf8"));
    expect(onDisk.events[0].sources[0].quote).toBe(good.quote);
    const ledger = JSON.parse(await readFile(join(root, "acme.example", "ledger.json"), "utf8"));
    expect(ledger.providers.timeline.usd).toBeGreaterThan(0);
  });
  it("with no model answer at all it fails and says so, and an empty answer is a complete, silent record", async () => {
    root = await mkdtemp(join(tmpdir(), "bl-tl-"));
    const none = () => ({ messages: { parse: async () => ({ content: [], usage: { input_tokens: 10, output_tokens: 1 }, stop_reason: "end_turn", parsed_output: { candidates: [] } }) } });
    const r = await writeTimeline({ url: "tiny.example", out: root, client: none as never, fetcher: fetcherOf({}) });
    expect(r.exitCode).toBe(0); expect(r.timeline.events).toEqual([]);
    expect(r.timeline.sources[0]).toMatchObject({ name: "search", status: "silent", reason: "no candidate passed the verify gate" });
    expect(r.timeline.passes.every((p) => p.status === "done")).toBe(true);
  });
});

describe("placing events on the history", async () => {
  const { placeOf, pointOf, alsoFor, windowOf, attachTimeline } = await import("../src/timeline/attach.js");
  const ev = (id: string, from: string, to: string, precision: "day" | "month" | "year", o: Partial<{ tier: "primary" | "press" | "secondary"; weak: boolean; corroboration: number }> = {}) =>
    ({ id, class: "funding", claim: "", date: { from, to, precision, source: "page" }, subject: {}, sources: [], corroboration: o.corroboration ?? 1, gradeCap: "B", tier: o.tier ?? "press", weak: o.weak ?? false, review: [] }) as never;
  const starts = ["2012-04", "2016-10", "2020-07"];
  it("puts an event in the era its date falls in, before the first era in the prologue, and a year spanning two eras nowhere", () => {
    expect(placeOf(ev("a", "2015-03-17", "2015-03-17", "day"), starts)).toBe(0);
    expect(placeOf(ev("b", "2016-10-01", "2016-10-31", "month"), starts)).toBe(1);
    expect(placeOf(ev("c", "2010-01-01", "2010-12-31", "year"), starts)).toBe("prologue");
    expect(placeOf(ev("d", "2016-01-01", "2016-12-31", "year"), starts)).toBeNull();
    expect(placeOf(ev("e", "2014-01-01", "2014-12-31", "year"), starts)).toBe(0);
    expect(pointOf(ev("f", "2014-01-01", "2014-12-31", "year"))).toBeNull();
  });
  it("attaches at most two events from the search window, inside before lead, never after the change", () => {
    const w = windowOf({ prevMonth: "2016-07", firstMonth: "2016-10", tsPrev: "20160715000000", tsFirst: "20161015000000" })!;
    const events = [ev("lead", "2016-06-01", "2016-06-01", "day"), ev("in2", "2016-09-01", "2016-09-01", "day", { tier: "secondary", weak: true }), ev("in1", "2016-08-01", "2016-08-01", "day", { tier: "primary" }), ev("lag", "2016-11-01", "2016-11-01", "day"), ev("far", "2015-01-01", "2015-01-01", "day")];
    expect(alsoFor(w, events).map((a) => a.eventId)).toEqual(["in1", "in2"]);
    expect(alsoFor(w, [events[0], events[3]])).toEqual([{ eventId: "lead", relation: "lead", gapDays: expect.any(Number) }]);
    expect(windowOf({ prevMonth: "2016-07", firstMonth: "2016-10", tsPrev: null, tsFirst: "20161015000000" })).toBeNull();
    const all = attachTimeline(events, starts, [{ prevMonth: "2016-07", firstMonth: "2016-10", tsPrev: "20160715000000", tsFirst: "20161015000000" }]);
    expect(all.during[0]).toEqual(["lead", "in2", "in1", "far"]); expect(all.during[1]).toEqual(["lag"]);
  });
});
