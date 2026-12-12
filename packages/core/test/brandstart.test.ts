/**
 * Brand-start comparison: synthetic, brand-neutral tests. Each pins one pre-registered rule and fails when it is reverted.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Capture } from "../src/ingest/types.js";
import { parseArchiveUrl } from "../src/ingest/checks.js";
import { dayNumber, findGaps, scanGaps, splitSegments, STAT_PARAMS } from "../src/brandstart/stats.js";
import { jaccard, pageFeatures, sequenceRatio, similarity, vocabulary } from "../src/brandstart/content.js";
import { contentSearch, decodeContent, firstMatch, PageReader, RAW_ENCODING_HEADER, type HybridJudge, type PageRead, type Reader, type Verdict } from "../src/brandstart/search.js";
import { loadRdap, parseRdap, RDAP_HEADERS, registrationNote } from "../src/brandstart/rdap.js";
import { cachedParse, gatePick, makeHybridJudge, type ParseClient } from "../src/brandstart/judge.js";
import { formatTable, recommend, scoreDomain, settledView, startError, summarise, type LabelEntry, type MethodSummary } from "../src/brandstart/bench.js";
import { statLayer, type BrandStartResult } from "../src/brandstart/methods.js";
import { loadAllCaptures, yearRanges } from "../src/brandstart/captures.js";
import { z } from "zod";
import { gzipSync } from "node:zlib";

const DAY = 86_400_000;
const tsOfDay = (d: number) => new Date(d * DAY).toISOString().slice(0, 10).replace(/-/g, "") + "120000";
const every = (from: number, count: number, step: number) => Array.from({ length: count }, (_, i) => from + i * step);
const caps = (days: number[], status = 200, original = "http://acme.test/"): Capture[] => days.map((d) => ({ timestamp: tsOfDay(d), original, digest: String(d), status }));

describe("gaps: local Poisson rate", () => {
  it("a 100-day hole in a site captured every 25 days is not flagged (p ≈ 0.018 > α)", () => {
    const days = [...every(10_000, 80, 25), ...every(10_000 + 79 * 25 + 100, 80, 25)];
    const gaps = scanGaps(days);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].days).toBe(100);
    expect(gaps[0].p).toBeCloseTo(Math.exp(-4), 6);
    expect(gaps[0].flagged).toBe(false);
  });
  it("the same 100-day hole in a daily site is improbable and flagged by p", () => {
    const days = [...every(10_000, 200, 1), ...every(10_000 + 199 + 100, 200, 1)];
    const [g] = findGaps(days);
    expect(g.days).toBe(100);
    expect(g.p).toBeLessThan(STAT_PARAMS.alpha);
    expect(g.byHardLimit).toBe(false);
  });
  it("a sparse site's 800-day silence is flagged by the hard limit alone; a 700-day one is not", () => {
    const sparse = (silence: number) => [...every(5_000, 12, 300), ...every(5_000 + 11 * 300 + silence, 12, 300)];
    // The 300-day spacings are gaps too (above the 90-day minimum) and none is flagged.
    const all = scanGaps(sparse(800));
    expect(all.filter((g) => g.days === 300).every((g) => !g.flagged)).toBe(true);
    const long = all.find((g) => g.days === 800)!;
    expect(long.p).toBeGreaterThan(STAT_PARAMS.alpha);
    expect(long.flagged).toBe(true);
    expect(long.byHardLimit).toBe(true);
    expect(findGaps(sparse(800))).toHaveLength(1);
    const shorter = scanGaps(sparse(700)).find((g) => g.days === 700)!;
    expect(shorter.flagged).toBe(false);
  });
  it("gaps under the minimum are not considered at all", () => {
    expect(scanGaps([...every(1, 50, 1), ...every(50 + 89, 50, 1)])).toEqual([]);
  });
  it("uses the lower of the two side rates (k before including i, k + 1 after)", () => {
    // Before: an early capture, then ten daily ones; the window is the last k = 10, so 9/9 = 1 per day.
    // After: ten every 50 days and an eleventh 100 days on; the window is k + 1 = 11 captures, 10/550 per day.
    const s0 = 20_000;
    const before = [s0 - 30, ...every(s0, 10, 1)];
    const a0 = s0 + 9 + 200;
    const after = [...every(a0, 10, 50), a0 + 9 * 50 + 100];
    const burst = every(a0 + 9 * 50 + 101, 30, 1);
    const g = scanGaps([...before, ...after, ...burst]).find((x) => x.days === 200)!;
    expect(g.rateBefore).toBeCloseTo(1, 9);
    expect(g.rateAfter).toBeCloseTo(10 / 550, 9);
    expect(g.lambda).toBeCloseTo(10 / 550, 9);
    expect(g.expected).toBeCloseTo(200 * 10 / 550, 9);
    expect(g.flagged).toBe(false);
  });
  it("falls back to the global rate when neither side rate is defined", () => {
    const [g] = scanGaps([100, 500]);
    expect(g.rateBefore).toBeNull();
    expect(g.rateAfter).toBeNull();
    expect(g.lambda).toBeCloseTo(1 / 400, 12);
  });
});

describe("segments", () => {
  it("cut at each flagged gap's end capture", () => {
    expect(splitSegments(["a", "b", "c", "d", "e"], [{ i: 1 }, { i: 3 }])).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  });
  it("on a capture series with two long silences: three segments, each starting at the capture after a silence", () => {
    const days = [...every(1_000, 20, 7), ...every(1_000 + 19 * 7 + 900, 20, 7), ...every(1_000 + 38 * 7 + 1_800, 20, 7)];
    const layer = statLayer(caps(days));
    expect(layer.segments.map((s) => s.length)).toEqual([20, 20, 20]);
    expect(dayNumber(layer.segments[1][0].timestamp)).toBe(days[20]);
    expect(dayNumber(layer.segments[2][0].timestamp)).toBe(days[40]);
  });
});

const page = (title: string, words: string[], extra = "") => `<html><head><title>${title}</title><script>var ignored = "zzzscript";</script><style>.qqqstyle{}</style></head><body><p>${words.join(" ")}</p>${extra}</body></html>`;
const manyWords = (n: number, prefix = "word") => Array.from({ length: n }, (_, i) => `${prefix}${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + (Math.floor(i / 26) % 26))}${String.fromCharCode(97 + (Math.floor(i / 676) % 26))}`);

describe("page features", () => {
  it("parked needs a marker and fewer than 400 words", () => {
    expect(pageFeatures(page("example.test", ["this", "domain", "may", "be", "for", "sale"])).parked).toBe(true);
    const long = pageFeatures(page("example.test", [...manyWords(450), "domain", "for", "sale"]));
    expect(long.vocab.length).toBeGreaterThanOrEqual(400);
    expect(long.marker).toBe("domain for sale");
    expect(long.parked).toBe(false);
    expect(pageFeatures(page("example.test", ["welcome", "home"])).parked).toBe(false);
  });
  it("title decoded, collapsed and lower-cased; scripts and styles left out of the vocabulary; stopwords dropped", () => {
    const f = pageFeatures(page("  Acme &amp; Co\n  Widgets ", ["The", "widgets", "are", "with", "Acme"]));
    expect(f.title).toBe("acme & co widgets");
    expect(f.vocab).toContain("widgets");
    expect(f.vocab).not.toContain("the");
    expect(f.vocab).not.toContain("zzzscript");
    expect(f.vocab).not.toContain("qqqstyle");
  });
  it("tokens are Unicode letter runs: a non-Latin page has a vocabulary", () => {
    const f = pageFeatures(page("Магазин игрушек", ["Добро", "пожаловать", "в", "наш", "магазин"]));
    expect(f.vocab).toEqual(expect.arrayContaining(["добро", "пожаловать", "магазин", "игрушек"]));
    expect(f.vocab).not.toContain("в");
    expect(vocabulary("ελληνικά κείμενα")).toEqual(["ελληνικά", "κείμενα"]);
  });
  it("title ratio is Ratcliff/Obershelp (difflib's ratio) and similarity takes the larger of title and vocabulary", () => {
    expect(sequenceRatio("abcd", "bcde")).toBeCloseTo(0.75, 9);
    expect(sequenceRatio("acme widgets", "acme widgets")).toBe(1);
    expect(sequenceRatio("", "")).toBe(0);
    expect(jaccard(["a1", "b1", "c1"], ["b1", "c1", "d1"])).toBeCloseTo(0.5, 9);
    const s = similarity({ title: "zzzz", vocab: ["alpha", "beta"] }, { title: "yyyy", vocab: ["alpha", "beta", "gamma", "delta"] });
    expect(s).toEqual({ score: 0.5, title: 0, vocab: 0.5 });
  });
});

const BRAND = page("Acme Widgets | Build better widgets", [...manyWords(60, "brand"), "widgets", "build"], `<script src="/app.js"></script>${" ".repeat(2100)}`);
const OLD_OWNER = page("Riverside Fishing Supplies", manyWords(80, "fish"), " ".repeat(2100));
const PARKED = page("acme.test is for sale", ["this", "domain", "is", "for", "sale", "buy", "now"]);
const OLD_NAME = page("Sleepover Rooms Online", manyWords(70, "bed"), " ".repeat(2100));

/** A fake archive: maps a row timestamp to HTML, or to a redirect Location; counts every request. */
function fakeArchive(serve: (ts: string, original: string) => { html: string } | { location: string } | { status: number }) {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    const a = parseArchiveUrl(url);
    if (!a) return new Response("", { status: 404 });
    const r = serve(a.timestamp, a.original);
    if ("location" in r) return new Response(null, { status: 302, headers: { location: r.location } });
    if ("status" in r) return new Response("", { status: r.status });
    return new Response(r.html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  };
  return { fetcher, calls };
}

describe("binary search", () => {
  it("finds the single switch within ceil(log2 n) probes", async () => {
    const n = 1000, sw = 637;
    let probes = 0;
    const r = await firstMatch({ hi: n - 1, probe: async (i) => { probes++; return i >= sw; } });
    expect(r.index).toBe(sw);
    expect(r.before).toBe(sw - 1);
    expect(probes).toBe(r.probes);
    expect(probes).toBeLessThanOrEqual(Math.ceil(Math.log2(n)));
  });
  it("steps around an unreadable probe instead of guessing", async () => {
    const r = await firstMatch({ hi: 99, probe: async (i) => (i === 49 ? null : i >= 30) });
    expect(r.index).toBe(30);
    expect(r.steps.some((s) => s.index === 49 && s.decision === null)).toBe(true);
  });
  it("on a synthetic archive: the switch capture, with the fetches counted, and none on a rerun from the cache", async () => {
    const days = every(14_000, 512, 1);
    const series = caps(days);
    const switchTs = series[300].timestamp;
    const archive = fakeArchive((ts) => ({ html: ts >= switchTs ? BRAND : OLD_OWNER }));
    const dir = await mkdtemp(join(tmpdir(), "bs-search-"));
    const reader = new PageReader({ host: "acme.test", cachePath: join(dir, "pages.json"), fetcher: archive.fetcher });
    const layer = statLayer(series);
    expect(layer.segments).toHaveLength(1);
    const out = await contentSearch({ host: "acme.test", captures: series, segments: layer.segments, reader });
    expect(out.start?.timestamp).toBe(switchTs);
    expect(out.previousOwner).toBe(true);
    expect(out.servesItself?.timestamp).toBe(switchTs);
    // One reference read plus at most ceil(log2 512) = 9 bisection reads.
    expect(archive.calls.length).toBeLessThanOrEqual(1 + 9);
    const again = new PageReader({ host: "acme.test", cachePath: join(dir, "pages.json"), fetcher: archive.fetcher });
    const before = archive.calls.length;
    const out2 = await contentSearch({ host: "acme.test", captures: series, segments: layer.segments, reader: again });
    expect(out2.start?.timestamp).toBe(switchTs);
    expect(archive.calls.length).toBe(before);
    await rm(dir, { recursive: true, force: true });
  });
});

describe("whole-history captures", () => {
  it("one query pair when the archive answers; year by year, with every request counted, when it cuts the whole range off", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bs-caps-"));
    const row = (ts: string, status: number): Capture => ({ timestamp: ts, original: "http://acme.test/", digest: ts, status });
    let wholeFails = true;
    const asked: string[] = [];
    const fetchRows = async (url: string) => {
      asked.push(url);
      const from = new URL(url).searchParams.get("from")!;
      if (from === "199601" && wholeFails && new URL(url).searchParams.get("to") === "200306") throw new Error("terminated");
      const redirect = url.includes("%5E30");
      if (from.startsWith("2002")) return [redirect ? row("20020302000000", 301) : row("20020301000000", 200)];
      return [];
    };
    const now = new Date(Date.UTC(2003, 5, 1));
    const set = await loadAllCaptures({ host: "acme.test", dir, fetchRows, now });
    expect(set.byYear).toBe(true);
    expect(set.requests).toBe(1 + 8 * 2);
    expect(asked.length).toBe(set.requests);
    expect(set.captures.map((c) => [c.timestamp, c.status])).toEqual([["20020301000000", 200], ["20020302000000", 301]]);
    wholeFails = false;
    const again = await loadAllCaptures({ host: "acme.test", dir, fetchRows, now, refresh: true });
    expect(again.byYear).toBeUndefined();
    expect(again.requests).toBe(2);
    expect(yearRanges("1996-01", "1997-05")).toEqual([["1996-01", "1996-12"], ["1997-01", "1997-05"]]);
    await rm(dir, { recursive: true, force: true });
  });
});

describe("page reader", () => {
  it("a body that stalls after the headers is archive trouble within its deadline, not a hung read, and is not cached", async () => {
    let calls = 0;
    const fetcher = async () => { calls++; return new Response(new ReadableStream({ start() { /* never sends a byte */ } }), { status: 200, headers: { "content-type": "text/html" } }); };
    const reader = new PageReader({ host: "acme.test", fetcher, bodyTimeoutMs: 50, backoff: { attempts: 1, baseMs: 1, maxMs: 1 } });
    const c = caps([18_000])[0];
    const t0 = Date.now();
    const r = await reader.read(c);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(r.ok).toBe(false);
    expect(r.transient).toBe(true);
    expect(r.reason).toMatch(/body not received/);
    await reader.read(c);
    expect(calls).toBe(2);
  });
});

describe("redirects", () => {
  const old = caps(every(15_000, 40, 1));
  const redirect = caps(every(15_040, 40, 1), 302);
  const serving = caps(every(15_080, 40, 1));
  const series = [...old, ...redirect, ...serving];
  const redirectTs = new Set(redirect.map((c) => c.timestamp));
  const archive = () => fakeArchive((ts, original) => {
    if (original.includes("acme-old.test")) return { html: BRAND };
    if (redirectTs.has(ts)) return { location: `https://web.archive.org/web/${ts}id_/https://www.acme-old.test/` };
    return { html: ts >= serving[0].timestamp ? BRAND : OLD_OWNER };
  });
  it("a redirect row is followed across sites to its landing page", async () => {
    const a = archive();
    const r = await new PageReader({ host: "acme.test", fetcher: a.fetcher }).read(redirect[3]);
    expect(r.ok).toBe(true);
    expect(r.crossSite).toBe(true);
    expect(r.landed?.host).toBe("www.acme-old.test");
    expect(r.features?.title).toBe("acme widgets | build better widgets");
    expect(r.requests).toBe(2);
  });
  it("a redirect to the brand's own site counts as showing the brand; serving itself comes later", async () => {
    const a = archive();
    const out = await contentSearch({ host: "acme.test", captures: series, segments: statLayer(series).segments, reader: new PageReader({ host: "acme.test", fetcher: a.fetcher }) });
    expect(out.start?.timestamp).toBe(redirect[0].timestamp);
    expect(out.servesItself?.timestamp).toBe(serving[0].timestamp);
  });
  it("a landing more than 45 days from the row is not read", async () => {
    const a = fakeArchive((ts, original) => (original.includes("far.test") ? { html: BRAND } : { location: `https://web.archive.org/web/${tsOfDay(dayNumber(ts) + 60)}id_/https://far.test/` }));
    const r = await new PageReader({ host: "acme.test", fetcher: a.fetcher }).read(redirect[0]);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/45 days/);
  });
});

/** A reader over fixed features per row, for walk-back tests. */
function fixedReader(byTs: Map<string, string>): Reader & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    async read(c: Capture): Promise<PageRead> {
      reads.push(c.timestamp);
      const html = byTs.get(c.timestamp) ?? OLD_OWNER;
      return { ts: c.timestamp, original: c.original, status: 200, ok: true, hops: 0, requests: 1, ms: 1, features: pageFeatures(html), realPage: true, rawTitle: "", landed: { timestamp: c.timestamp, original: c.original, host: "acme.test" }, crossSite: false };
    },
  };
}

describe("walk back", () => {
  // Four segments separated by long silences: brand, other owner, brand, brand (latest).
  const segDays = [every(1_000, 10, 5), every(4_000, 10, 5), every(7_000, 10, 5), every(10_000, 10, 5)];
  const series = caps(segDays.flat());
  const html = new Map<string, string>();
  segDays.forEach((ds, s) => ds.forEach((d) => html.set(tsOfDay(d), s === 1 ? OLD_OWNER : BRAND)));
  it("stops at the first segment that does not show the brand, and never reads past it", async () => {
    const layer = statLayer(series);
    expect(layer.segments).toHaveLength(4);
    const reader = fixedReader(html);
    const out = await contentSearch({ host: "acme.test", captures: series, segments: layer.segments, reader });
    expect(out.earliestSegment).toBe(2);
    expect(out.segments[1].matched).toBe(false);
    expect(out.segments[0].rep).toBeUndefined();
    expect(reader.reads.some((ts) => ts < series[10].timestamp)).toBe(false);
    expect(out.start?.timestamp).toBe(tsOfDay(7_000));
  });
  it("a parked segment stops the walk even when its title is close to today's", async () => {
    const parkedHtml = new Map(html);
    segDays[2].forEach((d) => parkedHtml.set(tsOfDay(d), page("acme widgets | build better widgets", ["domain", "for", "sale"])));
    const out = await contentSearch({ host: "acme.test", captures: series, segments: statLayer(series).segments, reader: fixedReader(parkedHtml) });
    expect(out.segments[2].parked).toBe(true);
    expect(out.earliestSegment).toBe(3);
  });
});

describe("hybrid", () => {
  const days = every(16_000, 200, 1);
  const series = caps(days);
  const html = new Map<string, string>();
  days.forEach((d, i) => html.set(tsOfDay(d), i >= 120 ? BRAND : OLD_NAME));
  const judge = (answer: Verdict["verdict"]) => {
    const calls: string[] = [];
    const j: HybridJudge = {
      segment: async () => { calls.push("segment"); return { verdict: answer, reason: "test" }; },
      pair: async () => { calls.push("pair"); return { verdict: answer, reason: "test" }; },
    };
    return { j, calls };
  };
  it("content alone starts at the switch to today's name", async () => {
    const out = await contentSearch({ host: "acme.test", captures: series, segments: statLayer(series).segments, reader: fixedReader(html) });
    expect(out.start?.timestamp).toBe(tsOfDay(days[120]));
  });
  it("a judged switch pair moves the start to the judged capture only: pages the judge never saw are not accepted on their likeness to it", async () => {
    // Every old-name page is like the judged one, none is like today's. Each "same" verdict moves the start back one
    // row (the content rule finds the new switch right below it) until the budget is spent.
    const { j, calls } = judge("same_company_old_name");
    const out = await contentSearch({ host: "acme.test", captures: series, segments: statLayer(series).segments, reader: fixedReader(html), judge: j, maxJudgeCalls: 3 });
    expect(calls).toEqual(["pair", "pair", "pair"]);
    expect(out.start?.timestamp).toBe(tsOfDay(days[117]));
    expect(out.before).toBe(tsOfDay(days[116]));
    expect(out.previousOwner).toBe(true);
    const one = await contentSearch({ host: "acme.test", captures: series, segments: statLayer(series).segments, reader: fixedReader(html), judge: judge("same_brand").j, maxJudgeCalls: 1 });
    expect(one.start?.timestamp).toBe(tsOfDay(days[119]));
  });
  it("a previous-owner verdict keeps the switch, and the budget caps the calls", async () => {
    const { j, calls } = judge("previous_owner");
    const out = await contentSearch({ host: "acme.test", captures: series, segments: statLayer(series).segments, reader: fixedReader(html), judge: j, maxJudgeCalls: 3 });
    expect(out.start?.timestamp).toBe(tsOfDay(days[120]));
    expect(calls.length).toBeLessThanOrEqual(3);
  });
});

describe("hybrid: pages the judge rejected", () => {
  // Two segments. The older one and the first stretch of the newer one are a registrar placeholder whose title is
  // close enough to today's to pass the content rule (0.44); then the brand.
  const PLACEHOLDER = page("acme.test - widgets", manyWords(40, "reg"), " ".repeat(2100));
  const old = every(17_000, 20, 5);
  const recent = every(17_000 + 19 * 5 + 1_000, 200, 1);
  const series = caps([...old, ...recent]);
  const html = new Map<string, string>();
  old.forEach((d) => html.set(tsOfDay(d), PLACEHOLDER));
  recent.forEach((d, i) => html.set(tsOfDay(d), i < 60 ? PLACEHOLDER : BRAND));
  it("once the judge called a page a previous owner, pages closer to it than to today's do not show the brand", async () => {
    const layer = statLayer(series);
    expect(layer.segments).toHaveLength(2);
    const content = await contentSearch({ host: "acme.test", captures: series, segments: layer.segments, reader: fixedReader(html) });
    expect(content.start?.timestamp).toBe(series[0].timestamp);
    const calls: string[] = [];
    const j: HybridJudge = {
      segment: async () => { calls.push("segment"); return { verdict: "previous_owner", reason: "registrar page" }; },
      pair: async () => { calls.push("pair"); return { verdict: "previous_owner", reason: "registrar page" }; },
    };
    const out = await contentSearch({ host: "acme.test", captures: series, segments: layer.segments, reader: fixedReader(html), judge: j, maxJudgeCalls: 3 });
    expect(calls).toEqual(["segment", "pair"]);
    expect(out.start?.timestamp).toBe(tsOfDay(recent[60]));
    expect(out.previousOwner).toBe(true);
  });
});

describe("registration record", () => {
  const rdap = { ldhName: "ACME.TEST", events: [{ eventAction: "registration", eventDate: "2004-06-01T00:00:00Z" }, { eventAction: "expiration", eventDate: "2030-06-01T00:00:00Z" }, { eventAction: "last changed", eventDate: "2026-01-02T00:00:00Z" }] };
  it("reads the registration event", () => {
    expect(parseRdap(rdap)).toEqual({ registration: "2004-06-01T00:00:00Z", expiration: "2030-06-01T00:00:00Z", lastChanged: "2026-01-02T00:00:00Z" });
    expect(parseRdap({})).toEqual({});
  });
  it("asks the bootstrap with a named user agent, and does not keep a failed lookup", async () => {
    expect(RDAP_HEADERS["user-agent"]).toMatch(/\S/);
    const dir = await mkdtemp(join(tmpdir(), "bs-rdap-"));
    let status = 403;
    const fetcher = async () => new Response(JSON.stringify(rdap), { status });
    expect((await loadRdap({ host: "www.acme.test", dir, fetcher })).error).toBe("RDAP 403");
    status = 200;
    const ok = await loadRdap({ host: "www.acme.test", dir, fetcher });
    expect(ok).toMatchObject({ domain: "acme.test", registration: "2004-06-01T00:00:00Z", requests: 1 });
    await rm(dir, { recursive: true, force: true });
  });
  it("a registration after the first capture means dropped and re-registered", () => {
    expect(registrationNote({ registration: "2004-06-01T00:00:00Z" }, "19990301000000")).toMatch(/dropped and re-registered/);
    expect(registrationNote({ registration: "2004-06-01T00:00:00Z" }, "20050301000000")).toMatch(/before the first capture/);
  });
});

describe("judge", () => {
  const dirs: string[] = [];
  afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });
  const fakeClient = (output: unknown) => {
    let calls = 0;
    const client: ParseClient = { messages: { parse: async () => { calls++; return { parsed_output: output, usage: { input_tokens: 1_000_000, output_tokens: 100_000 }, stop_reason: "end_turn" }; } } };
    return { factory: () => client, calls: () => calls };
  };
  it("caches by input: the second identical call makes no request and reports the recorded cost", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bs-judge-")); dirs.push(dir);
    const fake = fakeClient({ verdict: "same_brand", reason: "same name" });
    const schema = z.object({ verdict: z.string(), reason: z.string() });
    const first = await cachedParse({ dir, kind: "pair", system: "s", input: { a: 1 }, schema, client: fake.factory });
    expect(first.cached).toBe(false);
    expect(first.usd).toBeCloseTo(0.1 + 0.05, 6);
    const second = await cachedParse({ dir, kind: "pair", system: "s", input: { a: 1 }, schema, client: fake.factory });
    expect(fake.calls()).toBe(1);
    expect(second.cached).toBe(true);
    expect(second.usd).toBe(first.usd);
    await cachedParse({ dir, kind: "pair", system: "s", input: { a: 2 }, schema, client: fake.factory });
    expect(fake.calls()).toBe(2);
  });
  it("the hybrid judge goes through the cache too", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bs-judge-")); dirs.push(dir);
    const fake = fakeClient({ verdict: "parked", reason: "for sale page" });
    const j = makeHybridJudge({ host: "acme.test", dir, client: fake.factory });
    const r = fixedReader(new Map());
    const a = await r.read(caps([1])[0]), b = await r.read(caps([2])[0]);
    expect((await j.pair(a, b, b)).verdict).toBe("parked");
    expect((await j.pair(a, b, b)).verdict).toBe("parked");
    expect(fake.calls()).toBe(1);
    expect(j.asked).toBe(1);
    expect(j.cached).toBe(1);
  });
  it("stat-llm's gate: a later segment needs named owner-change evidence", () => {
    expect(gatePick({ start_segment: 2, previous_owner: true, owner_change_evidence: "none" }, 3)).toMatchObject({ segment: 0, previousOwner: false, gated: true });
    expect(gatePick({ start_segment: 2, previous_owner: true, owner_change_evidence: "parked_or_junk" }, 3)).toMatchObject({ segment: 2, previousOwner: true });
    expect(gatePick({ start_segment: 7, previous_owner: true, owner_change_evidence: "parked_or_junk" }, 3)).toMatchObject({ segment: 0, valid: false });
  });
});

describe("bench scoring", () => {
  it("range labels: 0 inside, else months to the nearest end", () => {
    const one = { from: "2016-02", to: "2016-02" };
    expect(startError("2016-02", one)).toBe(0);
    expect(startError("2016-08", one)).toBe(6);
    expect(startError("2015-11", one)).toBe(3);
    const range = { from: "2014-03", to: "2014-09" };
    expect(startError("2014-06", range)).toBe(0);
    expect(startError("2014-12", range)).toBe(3);
    expect(startError("2013-12", range)).toBe(3);
  });
  it("year labels score 0 anywhere inside the year", () => {
    const year = { from: "2019-01", to: "2019-12" };
    expect(startError("2019-01", year)).toBe(0);
    expect(startError("2019-12", year)).toBe(0);
    expect(startError("2020-02", year)).toBe(2);
    expect(startError("2018-10", year)).toBe(3);
  });
  it("first_capture labels score against the domain's first capture month, a hit within one month", () => {
    const entry: LabelEntry = { host: "acme.test", type: "continuous", label: { kind: "first_capture" }, previousOwner: false };
    const res = (month: string, previousOwner: boolean): BrandStartResult => ({ method: "stat", host: "acme.test", version: 1, decidedAt: "", startTs: `${month.replace("-", "")}01000000`, startMonth: month, previousOwner, evidence: {}, archiveRequests: 2, rdapRequests: 0, usd: 0, ms: 1000 });
    const near = scoreDomain(entry, "stat", res("2008-05", false), "2008-04");
    expect(near).toMatchObject({ error: 1, hit1: true, hit3: true, previousOwnerCorrect: true });
    expect(scoreDomain(entry, "stat", res("2008-06", false), "2008-04")).toMatchObject({ error: 2, hit1: false, hit3: true });
    const far = scoreDomain(entry, "stat", res("2010-04", true), "2008-04");
    expect(far).toMatchObject({ error: 24, hit1: false, hit3: false, previousOwnerCorrect: false });
    expect(startError("2008-04", { kind: "first_capture" })).toBeNull();
  });
  it("serves-itself is a second score; a null previous-owner label is not scored; a failure counts as a miss", () => {
    const entry: LabelEntry = { host: "acme.test", type: "bought", label: { from: "2016-02", to: "2016-02" }, servesItself: "2016-07", previousOwner: null };
    const r: BrandStartResult = { method: "content", host: "acme.test", version: 1, decidedAt: "", startTs: "20160301000000", startMonth: "2016-03", previousOwner: true, servesItselfTs: "20160801000000", evidence: {}, archiveRequests: 20, rdapRequests: 1, usd: 0, ms: 20_000 };
    const s = scoreDomain(entry, "content", r, "2001-01");
    expect(s).toMatchObject({ error: 1, hit1: true, previousOwnerCorrect: null, serves: { month: "2016-08", error: 1, hit1: true } });
    const failed = scoreDomain({ ...entry, previousOwner: true }, "content", undefined, "2001-01", "archive unreachable");
    expect(failed).toMatchObject({ answered: false, hit3: false, previousOwnerCorrect: false, failure: "archive unreachable" });
  });
  it("recommends the cheapest method within one domain of the best with no more owner errors", () => {
    const mk = (method: MethodSummary["method"], hits3: number, ownerErrors: number, requests: number, usd: number): MethodSummary => summariseStub(method, hits3, ownerErrors, requests, usd);
    const rec = recommend([mk("identity", 12, 3, 10, 0.002), mk("stat", 9, 6, 2, 0), mk("content", 13, 2, 20, 0), mk("hybrid", 14, 2, 20, 0.003)]);
    expect(rec.best.methods).toEqual(["hybrid"]);
    expect(rec.eligible).toEqual(["content", "hybrid"]);
    expect(rec.method).toBe("content");
    const pairs = summarise("stat", [scoreDomain({ host: "a.test", type: "x", label: { from: "2010-01", to: "2010-01" }, previousOwner: true }, "stat", undefined, undefined, "x")], [scoreDomain({ host: "a.test", type: "x", label: { from: "2010-01", to: "2010-01" }, previousOwner: true }, "identity", { method: "identity", host: "a.test", version: 1, decidedAt: "", startTs: "20100101000000", startMonth: "2010-01", previousOwner: true, evidence: {}, archiveRequests: 10, rdapRequests: 0, usd: 0.002, ms: 1 }, undefined)]);
    expect(pairs.vsIdentity).toMatchObject({ better: 0, worse: 1, onlyIdentity: 1, onlyThis: 0 });
  });
});

/** A reader whose rows answer as scripted: a page (html), or a failed read (permanent unless transient is set). */
function scriptedReader(serve: (c: Capture) => { html: string } | { reason: string; transient?: true }): Reader & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    async read(c: Capture): Promise<PageRead> {
      reads.push(c.timestamp);
      const base = { ts: c.timestamp, original: c.original, status: c.status ?? 200, hops: 0, requests: 1, ms: 1 };
      const r = serve(c);
      if ("reason" in r) return { ...base, ok: false, reason: r.reason, ...(r.transient ? { transient: true } : {}) };
      const features = pageFeatures(r.html);
      return { ...base, ok: true, features, realPage: features.title !== "", rawTitle: features.title, landed: { timestamp: c.timestamp, original: c.original, host: "acme.test" }, crossSite: false };
    },
  };
}
const row = (ts: string, status = 200): Capture => ({ timestamp: ts, original: "http://acme.test/", digest: ts, status });

describe("binary search: unreadable rows (post-hoc fix)", () => {
  it("steps past a run of more never-readable rows than the per-step limit instead of answering hi", async () => {
    const r = await firstMatch({ hi: 78, probe: async (i) => (i >= 10 && i <= 40 ? null : true) });
    expect(r).toMatchObject({ index: 0, before: -1, stoppedByFailures: false });
    const gap = await firstMatch({ hi: 99, probe: async (i) => (i < 50 ? false : i < 60 ? null : true) });
    expect(gap).toMatchObject({ index: 60, before: 49, stoppedByFailures: false });
  });
  it("rows that failed with archive trouble leave the search unsettled, never a silent upper bound", async () => {
    const many = await firstMatch({ hi: 1671, probe: async (i) => (i >= 400 && i <= 420 ? "transient" : i >= 100) });
    expect(many.stoppedByFailures).toBe(true);
    expect(many.steps.filter((s) => s.transient)).toHaveLength(4);
    const few = await firstMatch({ hi: 1671, probe: async (i) => (i >= 416 && i <= 418 ? "transient" : i >= 100) });
    expect(few).toMatchObject({ index: 100, stoppedByFailures: false });
    const last = await firstMatch({ hi: 99, probe: async (i) => (i === 30 ? "transient" : i > 30) });
    expect(last).toMatchObject({ index: 31, before: 29, stoppedByFailures: true });
  });
  it("content: a search stopped by transient failures gives no start, only an upper bound", async () => {
    const series = caps(every(16_000, 200, 1));
    const reader = scriptedReader((c) => {
      const i = series.findIndex((x) => x.timestamp === c.timestamp);
      return i >= 95 && i <= 105 ? { reason: "network: fetch failed", transient: true } : { html: i >= 120 ? BRAND : OLD_OWNER };
    });
    const out = await contentSearch({ host: "acme.test", captures: series, segments: [series], reader });
    expect(out.start).toBeUndefined();
    expect(out.incomplete).toMatch(/archive trouble/);
    expect(out.upperBound).toBe(series[199].timestamp);
  });
  it("previous owner is true only when an earlier capture was decided not to show the brand", async () => {
    const series = caps(every(16_000, 100, 1));
    const reader = scriptedReader((c) => (series.findIndex((x) => x.timestamp === c.timestamp) < 30 ? { reason: "status 403" } : { html: BRAND }));
    const out = await contentSearch({ host: "acme.test", captures: series, segments: [series], reader });
    expect(out.start?.timestamp).toBe(series[30].timestamp);
    expect(out.before).toBeUndefined();
    expect(out.previousOwner).toBeUndefined();
    const first = await contentSearch({ host: "acme.test", captures: series, segments: [series], reader: scriptedReader(() => ({ html: BRAND })) });
    expect(first.start?.timestamp).toBe(series[0].timestamp);
    expect(first.previousOwner).toBe(false);
  });
});

describe("reference: today's page (post-hoc fix)", () => {
  // Monthly pages 2000-2010, then only a yearly redirect until one page row in 2026-06.
  const old: Capture[] = [];
  for (let y = 2000; y <= 2010; y++) for (let m = 1; m <= 12; m++) old.push(row(`${y}${String(m).padStart(2, "0")}15000000`));
  const redirects = Array.from({ length: 16 }, (_, k) => row(`${2011 + k}0301000000`, 301));
  const newest = row("20260612000000");
  const series = [...old, ...redirects, newest];
  it("a transient read of the newest page stops the method instead of taking a page years older", async () => {
    const reader = scriptedReader((c) => (c.timestamp === newest.timestamp ? { reason: "body not received within 30s", transient: true } : { html: BRAND }));
    const out = await contentSearch({ host: "acme.test", captures: series, segments: [series], reader });
    expect(out.reference).toBeUndefined();
    expect(out.incomplete).toMatch(/today's page/);
    expect(reader.reads).toEqual([newest.timestamp]);
  });
  it("only page rows within 36 calendar months of the newest are tried", async () => {
    const reader = scriptedReader((c) => (c.timestamp === newest.timestamp ? { reason: "status 403" } : { html: BRAND }));
    const out = await contentSearch({ host: "acme.test", captures: series, segments: [series], reader });
    expect(out.failure).toMatch(/no readable page capture for the reference within 36 months/);
    expect(reader.reads).toEqual([newest.timestamp]);
    // A dense site still falls back past an unusable newest page to the month before.
    const dense = Array.from({ length: 30 }, (_, k) => row(`${2024 + Math.floor(k / 12)}${String((k % 12) + 1).padStart(2, "0")}10000000`));
    const r2 = scriptedReader((c) => (c.timestamp === dense[29].timestamp ? { html: page("", ["loading"]) } : { html: BRAND }));
    const out2 = await contentSearch({ host: "acme.test", captures: dense, segments: [dense], reader: r2 });
    expect(out2.reference?.ts).toBe(dense[28].timestamp);
  });
});

describe("serves itself over page rows (post-hoc fix)", () => {
  it("is the first page row after the start that shows the brand from the domain, even when redirect rows interleave", async () => {
    const old = caps(every(15_000, 40, 1));
    const redirect = caps(every(15_040, 40, 1), 302);
    const alternating = every(15_080, 20, 1).map((d, k) => caps([d], k % 2 ? 302 : 200)[0]);
    const serving = caps(every(15_100, 60, 1));
    const series = [...old, ...redirect, ...alternating, ...serving];
    const away = new Set([...redirect, ...alternating].filter((c) => c.status === 302).map((c) => c.timestamp));
    const archive = fakeArchive((ts, original) => {
      if (original.includes("acme-old.test")) return { html: BRAND };
      if (away.has(ts)) return { location: `https://web.archive.org/web/${ts}id_/https://www.acme-old.test/` };
      return { html: ts >= alternating[0].timestamp ? BRAND : OLD_OWNER };
    });
    const out = await contentSearch({ host: "acme.test", captures: series, segments: statLayer(series).segments, reader: new PageReader({ host: "acme.test", fetcher: archive.fetcher }) });
    expect(out.start?.timestamp).toBe(redirect[0].timestamp);
    expect(out.servesItself?.timestamp).toBe(alternating[0].timestamp);
    expect(out.probes.filter((p) => p.phase === "serves").map((p) => p.status)).toEqual([200]);
  });
});

describe("page reader: failures that repeat (post-hoc fix)", () => {
  it("headers over the client's limit and a corrupt gzip body are unreadable rows, cached, not retried as archive trouble", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bs-perm-"));
    let calls = 0;
    const overflow = async () => { calls++; throw new TypeError("fetch failed", { cause: Object.assign(new Error("Headers Overflow Error"), { code: "UND_ERR_HEADERS_OVERFLOW" }) }); };
    const backoff = { attempts: 3, baseMs: 1, maxMs: 1 };
    const reader = new PageReader({ host: "acme.test", cachePath: join(dir, "pages.json"), fetcher: overflow, backoff });
    const c = caps([18_000])[0];
    const r = await reader.read(c);
    expect(r).toMatchObject({ ok: false, reason: "unreadable: UND_ERR_HEADERS_OVERFLOW" });
    expect(r.transient).toBeUndefined();
    expect(calls).toBe(1);
    await reader.read(c);
    expect(calls).toBe(1);
    const gzip = async () => new Response(new ReadableStream({ pull(ctl) { ctl.error(Object.assign(new Error("incorrect header check"), { code: "Z_DATA_ERROR" })); } }), { status: 200, headers: { "content-type": "text/html" } });
    const g = await new PageReader({ host: "acme.test", fetcher: gzip, backoff }).read(c);
    expect(g).toMatchObject({ ok: false, reason: "unreadable body: Z_DATA_ERROR" });
    expect(g.transient).toBeUndefined();
    let resets = 0;
    const reset = async () => { resets++; throw new TypeError("fetch failed", { cause: Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }) }); };
    const t = await new PageReader({ host: "acme.test", fetcher: reset, backoff }).read(c);
    expect(t.transient).toBe(true);
    expect(resets).toBe(3);
    await rm(dir, { recursive: true, force: true });
  });
});

describe("page bodies decoded from their bytes (post-hoc fix)", () => {
  it("plain markup declared gzip is read as it is; real and truncated gzip inflate; gzip bytes that will not inflate are unreadable", async () => {
    const html = new TextEncoder().encode(BRAND);
    expect(decodeContent(html, "gzip")).toBe(html);
    const gz = gzipSync(html);
    expect(new TextDecoder().decode(decodeContent(gz, null))).toBe(BRAND);
    const cut = new TextDecoder().decode(decodeContent(gz.subarray(0, Math.floor(gz.length * 0.6)), "gzip"));
    expect(cut.length).toBeGreaterThan(0);
    expect(BRAND.startsWith(cut)).toBe(true);
    expect(() => decodeContent(new Uint8Array([0x1f, 0x8b, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), "gzip")).toThrow(/unreadable body/);
    const fetcher = async () => new Response(gz, { status: 200, headers: { "content-type": "text/html; charset=utf-8", [RAW_ENCODING_HEADER]: "gzip" } });
    const r = await new PageReader({ host: "acme.test", fetcher }).read(caps([18_000])[0]);
    expect(r.features?.title).toBe("acme widgets | build better widgets");
  });
});

describe("bench: partial and incomplete results (post-hoc fix)", () => {
  const entry = (host: string): LabelEntry => ({ host, type: "x", label: { from: "2010-01", to: "2010-01" }, previousOwner: true });
  const res = (host: string, over: Partial<BrandStartResult> = {}): BrandStartResult => ({ method: "content", host, version: 2, decidedAt: "", startTs: "20100101000000", startMonth: "2010-01", previousOwner: true, evidence: {}, archiveRequests: 1, rdapRequests: 0, usd: 0, ms: 1, ...over });
  it("an incomplete result is a failure, a partial answer is scored and marked, and the settled view leaves both out", () => {
    const incomplete = scoreDomain(entry("a.test"), "content", res("a.test", { startTs: null, startMonth: null, previousOwner: null, partial: true, incomplete: "binary search stopped" }), undefined);
    expect(incomplete).toMatchObject({ answered: false, hit3: false, previousOwnerCorrect: false, failure: "incomplete: binary search stopped" });
    const partial = scoreDomain(entry("b.test"), "content", res("b.test", { partial: true }), undefined);
    expect(partial).toMatchObject({ hit3: true, partial: true });
    const clean = scoreDomain(entry("c.test"), "content", res("c.test"), undefined);
    const scores = [incomplete, partial, clean];
    const sum = summarise("content", scores);
    expect(sum.failures.map((f) => f.host)).toEqual(["a.test"]);
    expect(sum.partial).toEqual(["b.test"]);
    expect(sum.hits3.k).toBe(2);
    const view = settledView(scores, ["content"]);
    expect(view.leftOut).toEqual(["a.test", "b.test"]);
    expect(view.summaries[0].hits3).toMatchObject({ k: 1, n: 1 });
    const table = formatTable([sum], scores, recommend([sum]), ["content"], view).join("\n");
    expect(table).toMatch(/b\.test\s+2010-01\s+2010-01 0~/);
    expect(table).toMatch(/a\.test\s+2010-01\s+incomplete/);
  });
});

function summariseStub(method: MethodSummary["method"], hits3: number, ownerErrors: number, requests: number, usd: number): MethodSummary {
  const r = { k: hits3, n: 19, rate: hits3 / 19, low: 0, high: 1 };
  return {
    method, n: 19, answered: 19, failures: [], partial: [], hits1: r, hits3: r, meanError: 1, medianError: 0,
    previousOwner: { scored: 18, correct: 18 - ownerErrors, errors: ownerErrors, rate: r },
    servesItself: { n: 3, hits1: 1, hits3: 1, meanError: 2 },
    cost: { archiveRequestsPerDomain: requests, rdapRequestsPerDomain: 0, usdPerDomain: usd, usdTotal: usd * 19, secondsPerDomain: requests, secondsTotal: requests * 19, usesModel: usd > 0 },
    dev: { n: 4, hits3: 2 }, heldOut: { n: 15, hits3: hits3 - 2 },
  };
}
