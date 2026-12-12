import { describe, expect, it } from "vitest";
import { candidatesInWindow, chipRestated, rankCandidates, type MonthFacts } from "../src/events/candidates.js";
import { pageFacts, stackLanes, type MonthPage } from "../src/events/facts.js";
import type { CandidateT, PageLinkT, StackItemT, WindowExtrasT } from "../src/events/schema.js";
import { DAY_MS, EDGE_DAYS, readableIn, SEARCH_PAD_DAYS, tsMs, windowExtras, windowFor, type WindowMonth } from "../src/events/window.js";

const link = (key: string, claim: string, o: Partial<PageLinkT> = {}): PageLinkT => ({
  url: `https://${key}`, key, host: key.split("/")[0], self: key.split("/")[0].endsWith("example.test"), claim, textKey: claim.toLowerCase(),
  textSource: "visible", flags: [], visibility: "visible", zone: "main", lang: "en", tag: "a", count: 1, ...o,
});
const item = (kind: StackItemT["kind"], id: string): StackItemT => ({ key: `${kind}:${id}`, kind, id, claim: id, target: null, self: kind === "host" ? false : kind === "face" ? true : null, source: { type: kind, file: "p" } });
const ts = (month: string, day = 15) => `${month.replace("-", "")}${String(day).padStart(2, "0")}120000`;
const page = (month: string, o: Partial<MonthPage> = {}): MonthPage => ({
  month, ts: ts(month), suspect: false, cssFlagged: false, archiveUrl: `https://web.archive.org/web/${ts(month)}if_/https://example.test/`,
  file: `snapshots/${month}/page.html`, links: [], headline: null, stack: [], ...o,
});
const NAV = [link("example.test/pricing", "Pricing"), link("example.test/docs", "Docs")];
const hl = (claim: string, key: string, lang: string | null = "en") => ({ claim, key, lang });
const extras = (o: Partial<WindowExtrasT["faces"]> = {}, headlinesAvailable = true): WindowExtrasT => ({
  faces: { start: { month: "2021-01", heading: "alphagrotesk", body: "alphagrotesk" }, end: { month: "2021-04", heading: "betaserif", body: "alphagrotesk" }, ...o }, headlinesAvailable,
});
const historyMonths = (months: string[], o: Record<string, Partial<WindowMonth>> = {}): WindowMonth[] => months.map((m) => ({ month: m, capture: "ok", ts: ts(m), ...o[m] }));
const run = (pages: MonthPage[], w: NonNullable<ReturnType<typeof windowFor>>, x = extras()) => {
  const f = pageFacts(pages), s = stackLanes(pages);
  const mf: MonthFacts = { facts: [...f.facts, ...s.facts], returns: f.returns, warmup: f.warmup, warmupRuns: s.warmupRuns };
  return { ...candidatesInWindow(w, mf, s.lanes, x), facts: mf.facts, lanes: s.lanes, returns: f.returns };
};
const QUARTERS = ["2020-01", "2020-04", "2020-10", "2021-01", "2021-04", "2021-07", "2021-10"];
const W = windowFor("2021-01", "2021-04", historyMonths(QUARTERS))!;

describe("windows", () => {
  it("C is (tsPrev, tsFirst] and S is C ± 91 days, from the picked timestamps", () => {
    expect(SEARCH_PAD_DAYS).toBe(91);
    expect(W.core).toEqual({ from: tsMs(ts("2021-01")), to: tsMs(ts("2021-04")) });
    expect(W.search).toEqual({ from: tsMs(ts("2021-01")) - 91 * DAY_MS, to: tsMs(ts("2021-04")) + 91 * DAY_MS });
  });
  it("is null without both timestamps or out of order", () => {
    expect(windowFor("2021-01", "2021-04", historyMonths(QUARTERS, { "2021-01": { ts: undefined } }))).toBeNull();
    expect(windowFor("2021-04", "2021-01", historyMonths(QUARTERS))).toBeNull();
    expect(windowFor("2021-01", "2021-02", historyMonths(QUARTERS))).toBeNull();
  });
  it("counts readable k of n by brand-history's definition: suspect is unreadable, a gap month counts when its whole month is inside", () => {
    const months = historyMonths(["2020-10", "2021-01", "2021-02", "2021-03", "2021-04"], { "2021-02": { capture: "suspect" }, "2021-03": { capture: "gap", ts: undefined } });
    const w = windowFor("2021-01", "2021-04", months)!;
    expect(readableIn(w.core, months)).toEqual({ k: 1, n: 3 });
    // 2020-10-15 lies one day before S opens.
    expect(readableIn(w.search, months)).toEqual({ k: 2, n: 4 });
    expect(readableIn(w.core, [...months, { month: "2021-01", capture: "gap" }])).toEqual({ k: 1, n: 3 });
    expect(readableIn(w.core, [...months, { month: "2021-02", capture: "unsampled" }])).toEqual({ k: 1, n: 3 });
    // S opens on 2020-10-16: a gap in 2020-10 is only partly inside, one in 2020-11 wholly.
    expect(readableIn(w.search, [{ month: "2020-10", capture: "gap" }])).toEqual({ k: 0, n: 0 });
    expect(readableIn(w.search, [{ month: "2020-11", capture: "gap" }])).toEqual({ k: 0, n: 1 });
  });
  it("windowExtras and candidatesInWindow are identical for an era window and the same synthetic window", () => {
    const months = historyMonths(QUARTERS);
    const boundary = { prevMonth: "2021-01", firstMonth: "2021-04", tsPrev: ts("2021-01"), tsFirst: ts("2021-04") };
    const era = windowFor(boundary.prevMonth, boundary.firstMonth, months)!;
    const synthetic = windowFor("2021-01", "2021-04", months.map((m) => ({ ...m })))!;
    expect(era).toEqual(synthetic);
    expect(era.tsPrev).toBe(boundary.tsPrev);
    const history = { months, quality: { headlines: { status: "ok" } } };
    expect(windowExtras(history, era)).toEqual(windowExtras(history, synthetic));
    const pages = QUARTERS.map((m) => page(m, { links: m >= "2021-04" ? [...NAV, link("example.test/new", "New")] : NAV }));
    expect(run(pages, era)).toEqual(run(pages, synthetic));
  });
});

describe("facts", () => {
  it("the series' first month is warm-up and gives nothing", () => {
    const f = pageFacts([page("2020-01", { links: NAV, headline: hl("Hello", "hello") }), page("2020-04", { links: NAV, headline: hl("Hello", "hello") })]);
    expect(f.facts).toEqual([]);
    expect(f.warmup).toMatchObject({ month: "2020-01", counts: { homepage_link: 2, homepage_headline: 1 } });
  });
  it("a key seen in any earlier month is never new: a return is counted, never a fact", () => {
    const back = link("example.test/old", "Old");
    const pages = [page("2020-01", { links: [...NAV, back] }), page("2020-04", { links: NAV }), page("2020-10", { links: NAV }), page("2021-01", { links: NAV }), page("2021-04", { links: [...NAV, back] })];
    const r = run(pages, W);
    expect(r.facts.filter((f) => f.key === "example.test/old")).toEqual([]);
    expect(r.candidates).toEqual([]);
    expect(r.rejectedCounts.seen_before).toMatchObject({ homepage_link: 1, homepage_link_text: 1 });
  });
  it("the same URL with new text gives homepage_link_text only; a new URL with two texts gives homepage_link only", () => {
    const pages = [page("2020-01", { links: NAV }), page("2021-04", { links: [link("example.test/pricing", "Plans"), NAV[1], link("example.test/fresh", "Fresh"), link("example.test/fresh", "Fresh again")] })];
    const f = pageFacts(pages).facts;
    expect(f.map((x) => [x.kind, x.key, x.claim])).toEqual([["homepage_link", "example.test/fresh", "Fresh"], ["homepage_link_text", "example.test/pricing", "Plans"]]);
  });
  it("a fact first seen in a suspect month is flagged and carries the first non-suspect sighting; after skips suspect months", () => {
    const x = link("example.test/x", "X");
    const pages = [page("2020-01", { links: NAV }), page("2020-04", { links: NAV, suspect: true }), page("2020-10", { links: [...NAV, x], suspect: true }), page("2021-01", { links: [...NAV, x] })];
    const fact = pageFacts(pages).facts.find((f) => f.key === "example.test/x")!;
    expect(fact).toMatchObject({ month: "2020-10", flags: ["suspect"], firstNonSuspect: { month: "2021-01", ts: ts("2021-01") }, after: ts("2020-01"), sightings: 2, lastMonth: "2021-01" });
    const clean = pageFacts([page("2020-01"), page("2020-04", { links: [x] })]).facts[0];
    expect(clean.flags).toEqual([]);
    expect(clean.firstNonSuspect).toBeUndefined();
  });
  it("ids are f:<month>:<kind>:<hash8>, with no host in them", () => {
    const f = pageFacts([page("2020-01"), page("2020-04", { links: [link("example.test/x", "X")] })]).facts[0];
    expect(f.id).toMatch(/^f:2020-04:homepage_link:[0-9a-f]{8}$/);
    expect(f.id).not.toContain("example");
  });
  it("a no_text link is flagged, not rejected", () => {
    const pages = [page("2021-01", { links: NAV }), page("2021-04", { links: [...NAV, link("example.test/card", "/card", { textKey: "", textSource: "none", flags: ["no_text"] })] })];
    const r = run(pages, W);
    expect(r.candidates.map((c) => [c.key, c.flags])).toEqual([["example.test/card", ["no_text"]]]);
  });
});

describe("candidates in a window", () => {
  const at = (month: string, day: number, extra: PageLinkT[] = []) => page(month, { ts: ts(month, day), links: [...NAV, ...extra] });
  it("links first appear anywhere in S: at tsPrev a link leads C by 0 days, at tsFirst it is inside", () => {
    const pages = [page("2020-10", { links: NAV }), page("2021-01", { links: [...NAV, link("example.test/at-prev", "P")] }), page("2021-04", { links: [...NAV, link("example.test/at-first", "F")] })];
    const r = run(pages, W);
    expect(r.candidates.map((c) => [c.key, c.relation, c.gapDays])).toEqual([["example.test/at-first", "inside", 0], ["example.test/at-prev", "lead", 0]]);
    expect(r.rejected).toEqual([]);
  });
  it("headlines and links may first appear anywhere in S (lead or lag); a stack run must start inside C", () => {
    const fw = [item("framework", "Next.js")];
    const pages = [
      page("2020-10", { links: NAV, headline: hl("Old", "old") }),
      page("2021-01", { links: NAV, headline: hl("Lead", "lead"), stack: fw }),
      page("2021-04", { links: NAV, headline: hl("Lead", "lead"), stack: fw }),
      page("2021-07", { links: [...NAV, link("example.test/late", "Late")], headline: hl("Lag", "lag") }),
    ];
    const r = run(pages, W);
    // Lead before lag; the headline and the link are both own-domain, same gap and month, so the fact id decides.
    expect(r.candidates.map((c) => [c.claim, c.relation, c.gapDays])).toEqual([["Lead", "lead", 0], ["Lag", "lag", 91], ["Late", "lag", 91]]);
    expect(r.rejected).toMatchObject([{ claim: "Next.js", rule: "outside_window", edgeDays: 0, nearEdge: true }]);
  });
  it("S is exactly 91 days on each side: a headline one second inside counts, at the open edge it does not", () => {
    const lead = tsMs(ts("2021-01")) - 91 * DAY_MS;
    const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:T]/g, "").slice(0, 14);
    const mk = (ms: number) => [page("2020-01", { links: NAV }), page("2020-10", { ts: stamp(ms), links: NAV, headline: hl("Edge", "edge") })];
    expect(run(mk(lead + 1000), W).candidates.map((c) => c.claim)).toEqual(["Edge"]);
    const out = run(mk(lead), W);
    expect(out.candidates).toEqual([]);
    expect(out.rejected).toMatchObject([{ claim: "Edge", rule: "outside_window", edgeDays: 0, nearEdge: true }]);
  });
  it("edgeDays is recorded on candidates; nearEdge below 3 days; outside_window rejections record it within 3 days only", () => {
    expect(EDGE_DAYS).toBe(3);
    // S opens 2020-10-16 12:00. A link two days later is a lead near S's edge; three days later, not near.
    const two = run([page("2020-01", { links: NAV }), at("2020-10", 18, [link("example.test/two-days", "Two")]), page("2021-04", { links: NAV })], W);
    expect(two.candidates).toMatchObject([{ claim: "Two", relation: "lead", edgeDays: 2, nearEdge: true }]);
    const three = run([page("2020-01", { links: NAV }), at("2020-10", 19, [link("example.test/three", "Three")]), page("2021-04", { links: NAV })], W);
    expect(three.candidates).toMatchObject([{ claim: "Three", edgeDays: 3, nearEdge: false }]);
    // S closes 2021-07-15 12:00: a link three days after it is rejected and records its distance.
    const after3 = run([page("2020-01", { links: NAV }), page("2021-04", { links: NAV }), at("2021-07", 18, [link("example.test/a3", "A3")])], W);
    expect(after3.rejected).toMatchObject([{ claim: "A3", rule: "outside_window", edgeDays: 3, nearEdge: false }]);
    // A stack run's window is C (from tsPrev, 2021-01-15 12:00): two days after it is inside and near the edge.
    const fw = [item("framework", "Next.js")];
    const inside = run([page("2020-10", { links: NAV }), page("2021-01", { ts: ts("2021-01", 17), links: NAV, stack: fw }), page("2021-04", { links: NAV, stack: fw })], W);
    expect(inside.candidates).toMatchObject([{ claim: "Next.js", relation: "inside", edgeDays: 2, nearEdge: true }]);
    // Three days and one hour before tsPrev: looked at (inside S), rejected, no edgeDays.
    const before4 = run([page("2020-10", { links: NAV }), page("2021-01", { ts: "20210112110000", links: NAV, stack: fw }), page("2021-04", { links: NAV, stack: fw })], W);
    expect(before4.rejected).toHaveLength(1);
    expect(before4.rejected[0]).toMatchObject({ claim: "Next.js", rule: "outside_window" });
    expect(before4.rejected[0].edgeDays).toBeUndefined();
    expect(before4.rejected[0].nearEdge).toBeUndefined();
  });
  it("headlines are suppressed when the brand's headlines are not usable", () => {
    const pages = [page("2021-01", { links: NAV, headline: hl("A", "a") }), page("2021-04", { links: NAV, headline: hl("B", "b") })];
    expect(run(pages, W).candidates.map((c) => c.claim)).toEqual(["B"]);
    const off = run(pages, W, extras({}, false));
    expect(off.candidates).toEqual([]);
    expect(off.rejected).toMatchObject([{ claim: "B", rule: "headline_unavailable" }]);
    expect(off.sources.find((s) => s.name === "homepage_headline")).toEqual({ name: "homepage_headline", silent: true, available: false });
  });
  it("splits counts by kind and visibility; collapsed links are candidates too", () => {
    const pages = [page("2021-01", { links: NAV }), page("2021-04", { links: [...NAV, link("example.test/a", "A"), link("example.test/b", "B", { visibility: "hidden_attr" }), link("example.test/docs", "Read the docs", { visibility: "aria_hidden" })] })];
    const r = run(pages, W);
    expect(r.counts.byKind).toEqual({ homepage_headline: 0, homepage_link: 2, homepage_link_text: 1, stack: 0 });
    expect(r.counts.byVisibility.homepage_link).toMatchObject({ visible: 1, hidden_attr: 1 });
    expect(r.counts.byVisibility.homepage_link_text).toMatchObject({ aria_hidden: 1, visible: 0 });
  });
});

describe("counts per window", () => {
  const zeros = { homepage_headline: 0, homepage_link: 0, homepage_link_text: 0, stack: 0 };
  it("seen_before counts only the returns inside the kind's window", () => {
    const back = link("example.test/old", "Old");
    // The link returns twice: 2020-10-15 lies a day before S opens, 2021-04 inside C.
    const pages = [page("2020-01", { links: [...NAV, back] }), page("2020-04", { links: NAV }), page("2020-10", { links: [...NAV, back] }), page("2021-01", { links: NAV }), page("2021-04", { links: [...NAV, back] })];
    const r = run(pages, W);
    expect(r.returns.filter((x) => x.kind === "homepage_link")).toHaveLength(2);
    expect(r.rejectedCounts.seen_before).toEqual({ ...zeros, homepage_link: 1, homepage_link_text: 1 });
  });
  it("a headline or a link that returns inside S but outside C is counted (tsPrev is in S, not in C)", () => {
    const back = link("example.test/old", "Old");
    const pages = [page("2020-01", { links: [...NAV, back], headline: hl("A", "a") }), page("2020-04", { links: NAV, headline: hl("B", "b") }), page("2021-01", { links: [...NAV, back], headline: hl("A", "a") })];
    const r = run(pages, W);
    expect(r.rejectedCounts.seen_before).toEqual({ homepage_headline: 1, homepage_link: 1, homepage_link_text: 1, stack: 0 });
  });
  it("warm-up keys are counted only when the warm-up month lies inside the kind's window", () => {
    const fw = [item("framework", "Next.js")];
    // Warm-up 2020-01-15 lies outside W's S (it opens 2020-10-16).
    const before = run([page("2020-01", { links: NAV, headline: hl("A", "a"), stack: fw }), page("2020-04", { links: NAV, headline: hl("A", "a"), stack: fw })], W);
    expect(before.rejectedCounts.warmup).toEqual(zeros);
    const early = windowFor("2020-01", "2020-04", historyMonths(QUARTERS))!;
    // Warm-up at tsFirst (2020-04): inside C, so every kind counts.
    const inC = run([page("2020-04", { links: NAV, headline: hl("A", "a"), stack: fw }), page("2020-10", { links: NAV, headline: hl("A", "a"), stack: fw })], early);
    expect(inC.rejectedCounts.warmup).toEqual({ homepage_headline: 1, homepage_link: 2, homepage_link_text: 0, stack: 1 });
    // Warm-up at tsPrev (2020-01): inside S but not C, so headlines and links count and the stack run does not.
    const atPrev = run([page("2020-01", { links: NAV, headline: hl("A", "a"), stack: fw }), page("2020-04", { links: NAV, headline: hl("A", "a"), stack: fw })], early);
    expect(atPrev.rejectedCounts.warmup).toEqual({ homepage_headline: 1, homepage_link: 2, homepage_link_text: 0, stack: 0 });
  });
});

describe("stack candidates", () => {
  const months = ["2020-01", "2020-04", "2020-10", "2021-01", "2021-04", "2021-07", "2021-10"];
  const lane = (present: (m: string) => boolean, kind: StackItemT["kind"] = "framework", id = "Next.js", o: (m: string) => Partial<MonthPage> = () => ({})) =>
    months.map((m) => page(m, { links: NAV, stack: present(m) ? [item(kind, id)] : [], ...o(m) }));
  it("a held first run starting inside C is a candidate", () => {
    const r = run(lane((m) => m >= "2021-04"), W);
    expect(r.candidates).toMatchObject([{ kind: "stack", stackKind: "framework", claim: "Next.js", relation: "inside" }]);
  });
  it("A, absent, A, A: when the first run is not held, the first held run starting inside C is the candidate", () => {
    const r = run(lane((m) => m === "2020-10" || m >= "2021-04"), W);
    expect(r.candidates).toMatchObject([{ kind: "stack", stackKind: "framework", month: "2021-04", relation: "inside" }]);
    expect(r.rejected.map((x) => [x.rule, x.month])).toEqual([["outside_window", "2020-10"]]);
  });
  it("a held run after an earlier held run is returned, never a candidate", () => {
    const r = run(lane((m) => m === "2020-04" || m === "2020-10" || m >= "2021-04"), W);
    expect(r.candidates).toEqual([]);
    expect(r.lanes[0].runs.map((x) => [x.first, x.held, x.returned])).toEqual([["2020-04", true, false], ["2021-04", true, true]]);
    expect(r.rejected.map((x) => [x.rule, x.month])).toEqual([["returned", "2021-04"]]);
  });
  it("an unheld start is run_not_held; a single sighting at the series end is run_censored", () => {
    expect(run(lane((m) => m === "2021-04"), W).rejected).toMatchObject([{ rule: "run_not_held" }]);
    const end = windowFor("2021-07", "2021-10", historyMonths(months))!;
    expect(run(lane((m) => m === "2021-10"), end).rejected).toMatchObject([{ rule: "run_censored" }]);
  });
  it("a suspect month inside the run bridges; a suspect first sighting is not a sighting", () => {
    const r = run(lane((m) => m >= "2021-04", "framework", "Next.js", (m) => ({ suspect: m === "2021-07" })), W);
    expect(r.candidates).toHaveLength(1);
    const late = run(lane((m) => m === "2021-04" || m === "2021-07", "framework", "Next.js", (m) => ({ suspect: m === "2021-04" })), W);
    expect(late.candidates).toEqual([]);
    expect(late.lanes[0].runs).toMatchObject([{ first: "2021-07", sightings: 1, censored: false }]);
  });
  it("GTM ids live only in the lanes: no fact, no candidate, no rejection", () => {
    const r = run(lane((m) => m >= "2021-04", "gtm", "GTM-ABCD12"), W);
    expect(r.lanes).toMatchObject([{ kind: "gtm", citable: false, partial: true, runs: [{ factId: null, held: true }] }]);
    expect(r.facts).toEqual([]);
    expect(r.candidates).toEqual([]);
    expect(r.rejected).toEqual([]);
  });
  it("a face that restates the boundary's type chip is chip_restated; another face is a candidate", () => {
    const pages = months.map((m) => page(m, { links: NAV, stack: m >= "2021-04" ? [item("face", "betaserif"), item("face", "gammagrotesk")] : [] }));
    const r = run(pages, W);
    expect(r.candidates.map((c) => c.key)).toEqual(["face:gammagrotesk"]);
    expect(r.rejected).toMatchObject([{ rule: "chip_restated", claim: "betaserif" }]);
  });
});

describe("chip restatement", () => {
  it("fires only when the face equals the end key and the start key differs", () => {
    const x = extras();
    expect(chipRestated("betaserif", x)).toBe(true);
    expect(chipRestated("alphagrotesk", x)).toBe(false); // body: end equals start
    expect(chipRestated("gammagrotesk", x)).toBe(false); // not the end key
    expect(chipRestated("betaserif", extras({ start: { month: "2021-01", heading: "betaserif", body: "alphagrotesk" } }))).toBe(false);
    expect(chipRestated("betaserif", extras({ start: { month: "2021-01", heading: null, body: null } }))).toBe(false);
    expect(chipRestated("alphagrotesk", extras({ start: { month: "2021-01", heading: "x", body: "deltaserif" } }))).toBe(true);
  });
  it("reads the start and end faces by the face chain key", () => {
    const months: WindowMonth[] = [
      { month: "2021-01", capture: "ok", ts: ts("2021-01"), faces: { heading: { key: "alpha", fileStem: "Alpha-Grotesk.ab12cd34", classification: "sans-grotesk" }, body: { key: "alpha", fileStem: null } } },
      { month: "2021-04", capture: "ok", ts: ts("2021-04"), faces: { heading: { key: "beta", fileStem: "0a1b2c3d", classification: "serif" }, body: { key: "alpha", fileStem: null } } },
    ];
    const w = windowFor("2021-01", "2021-04", months)!;
    expect(windowExtras({ months, quality: { headlines: { status: "weak" } } }, w)).toEqual({
      faces: { start: { month: "2021-01", heading: "alphagrotesk", body: "alpha" }, end: { month: "2021-04", heading: "beta", body: "alpha" } }, headlinesAvailable: false,
    });
  });
});

describe("ranking", () => {
  const c = (o: Partial<CandidateT>): CandidateT => ({ factId: "f:2021-04:homepage_link:00000000", kind: "homepage_link", claim: "x", key: "k", month: "2021-04", ts: ts("2021-04"), target: null, relation: "inside", gapDays: 0, edgeDays: 0, nearEdge: true, visibility: "visible", zone: "main", self: true, sightings: 1, flags: [], provenance: "rendered_unchecked", ...o });
  it("orders by relation, then own domain before external, smaller gap, earlier first seen, id", () => {
    const list = [
      c({ factId: "f:6", relation: "lag", gapDays: 1 }),
      c({ factId: "f:5", relation: "lead", gapDays: 1 }),
      c({ factId: "f:4", self: false }),
      c({ factId: "f:3", ts: ts("2021-04", 20) }),
      c({ factId: "f:2" }),
      c({ factId: "f:1" }),
      c({ factId: "f:7", relation: "lead", gapDays: 0.5, self: false }),
    ];
    expect([...list].sort(rankCandidates).map((x) => x.factId)).toEqual(["f:1", "f:2", "f:3", "f:4", "f:5", "f:7", "f:6"]);
  });
  it("a smaller gap wins over a later id, and an earlier first sighting wins over a smaller id", () => {
    const gap = [c({ factId: "f:a", relation: "lead", gapDays: 2 }), c({ factId: "f:b", relation: "lead", gapDays: 1 })];
    expect([...gap].sort(rankCandidates).map((x) => x.factId)).toEqual(["f:b", "f:a"]);
    const seen = [c({ factId: "f:a", ts: ts("2021-04", 20) }), c({ factId: "f:b", ts: ts("2021-04", 10) })];
    expect([...seen].sort(rankCandidates).map((x) => x.factId)).toEqual(["f:b", "f:a"]);
  });
  it("a fact with no domain (self null) ranks after own-domain and external facts at equal relation", () => {
    const list = [c({ factId: "f:1", self: null }), c({ factId: "f:2", self: false }), c({ factId: "f:3", self: true })];
    expect([...list].sort(rankCandidates).map((x) => x.factId)).toEqual(["f:3", "f:2", "f:1"]);
  });
  it("headline facts are own-domain (homepage copy); framework facts carry self null", () => {
    const fw = [item("framework", "Next.js")];
    const pages = [page("2021-01", { links: NAV }), page("2021-04", { links: NAV, headline: hl("New", "new"), stack: fw }), page("2021-07", { links: NAV, headline: hl("New", "new"), stack: fw })];
    const r = run(pages, W);
    expect(r.facts.map((f) => [f.kind, f.self])).toEqual([["homepage_headline", true], ["stack", null]]);
  });
  it("puts an own-domain link before an external one at equal relation in a real window", () => {
    const pages = [page("2021-01", { links: NAV }), page("2021-04", { links: [...NAV, link("partner.test/a", "Partner"), link("example.test/z", "Own")] })];
    expect(run(pages, W).candidates.map((x) => x.claim)).toEqual(["Own", "Partner"]);
  });
});
