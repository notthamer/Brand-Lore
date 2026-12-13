// The local runner's pure parts (runner/*.mjs): CLI lines read as run events, the quote's months match the CLI's own month
// expansion, the quote's maths on fixed inputs, rates from past runs, the stage order, and the host rule. No browser, no network.
import assert from "node:assert/strict";
import { parseLine, lineSplitter } from "../runner/parse.mjs";
import { expandRange, quote, ratesFrom, fmtMinutes, fmtUsd, DEFAULT_RATES } from "../runner/quote.mjs";
import { stagesFor, stops, exitReason, normHost, isHost, parseKey, sitePages } from "../runner/stages.mjs";
import { trouble, worst, troubleOf, troubleKinds } from "../runner/trouble.mjs";
import { arrange, parseOrder } from "../build/public-shelf.mjs";
let n = 0; const ok = (name, fn) => { fn(); n++; };

// ---------- parse: the lines ingest, extract and detect print (util/log.ts stamps every line) ----------
ok("the public shelf follows the owner's list, hides a minus line, and puts the rest after in their order", () => {
  const o = parseOrder("# order\nB.com\n\na.com  # first made\n-x.com\n"); assert.deepEqual(o, { order: ["b.com", "a.com"], hidden: ["x.com"] });
  assert.deepEqual(arrange(["new.com", "a.com", "x.com", "old.com", "b.com"].map((host) => ({ host })), o).map((r) => r.host), ["b.com", "a.com", "new.com", "old.com"]); });
ok("ingest month ok", () => assert.deepEqual(parseLine("ingest", "[  123.4s]  12/60 2019-04 ok  "), { kind: "month", n: 12, total: 60, m: "2019-04", ok: true, reason: null, cached: false }));
ok("ingest month gap", () => assert.deepEqual(parseLine("ingest", "[  130.0s]  13/60 2019-07 gap blank_page"), { kind: "month", n: 13, total: 60, m: "2019-07", ok: false, reason: "blank_page", cached: false }));
ok("ingest cached", () => { const e = parseLine("ingest", "[    1.0s]   1/60 2014-01 ok   (cached)"); assert.equal(e.cached, true); assert.equal(e.ok, true); });
ok("ingest cached gap", () => { const e = parseLine("ingest", "[    1.0s]   2/60 2014-04 gap no_capture (cached)"); assert.equal(e.cached, true); assert.equal(e.reason, "no_capture"); });
ok("ingest plan total", () => assert.deepEqual(parseLine("ingest", "[    3.2s] 4 cached, 38 to render"), { kind: "total", cached: 4, toRender: 38 }));
ok("ingest done", () => assert.deepEqual(parseLine("ingest", "[  639.1s] done: 11 ok, 49 gaps, 0 cached, 639s"), { kind: "done", ok: 11, gaps: 49, cached: 0 }));
ok("extract total", () => assert.deepEqual(parseLine("extract", "[    0.4s] apple.com: 42 rendered months on disk in data (3 gaps)"), { kind: "total", total: 42 }));
ok("extract look", () => {
  const e = parseLine("extract", "[   31.0s] 2019-04 brandlore ok 24s  primary #0071E3 accent #0071E3 surface #FFFFFF text #1D1D1F  SF Pro Display / SF Pro Text  radius 8 depth 1  minimal  $0.0143");
  assert.deepEqual(e, { kind: "look", m: "2019-04", sec: 24, primary: "#0071E3", heading: "SF Pro Display", body: "SF Pro Text", usd: 0.0143 }); });
ok("extract look without a cost", () => { const e = parseLine("extract", "[   31.0s] 2019-07 brandlore ok 9s  primary #111111 accent #222222 surface #FFFFFF text #000000  Inter / Inter  radius 0 depth 0"); assert.equal(e.usd, 0); assert.equal(e.heading, "Inter"); });
ok("extract done", () => assert.deepEqual(parseLine("extract", "[  400.0s] done: 30 ran, 8 reused, 4 cached, 0 failed, 400s"), { kind: "done", ran: 30, reused: 8, cached: 4, failed: 0 }));
ok("detect eras", () => assert.deepEqual(parseLine("detect", "[   60.0s] wrote eras.json: 6 eras, 2 transients, confirmation 5/5 judged, $0.131 in 11 calls"), { kind: "eras", eras: 6, usd: 0.131, calls: 11 }));
ok("warning", () => assert.equal(parseLine("ingest", "[    5.0s]  ! archive slow, pausing 60s").kind, "warn"));
ok("other lines are logs", () => assert.deepEqual(parseLine("history", "[    0.2s] wrote brand-history.json"), { kind: "log", text: "wrote brand-history.json" }));
ok("blank lines are nothing", () => assert.equal(parseLine("ingest", "[    0.2s]    "), null));
ok("line splitter", () => { const s = lineSplitter(); assert.deepEqual(s.push("a\nb"), ["a"]); assert.deepEqual(s.push("c\nd\n"), ["bc", "d"]); assert.deepEqual(s.flush(), []); s.push("tail"); assert.deepEqual(s.flush(), ["tail"]); });

// ---------- quote: the months follow ingest/months.ts expandRange (calendar-aligned) ----------
ok("quarterly keeps Jan Apr Jul Oct", () => assert.deepEqual(expandRange("2019-02", "2019-12", "quarterly"), ["2019-04", "2019-07", "2019-10"]));
ok("yearly keeps Jan", () => assert.deepEqual(expandRange("2018-01", "2020-06", "yearly"), ["2018-01", "2019-01", "2020-01"]));
ok("monthly keeps all", () => assert.equal(expandRange("2019-11", "2020-02", "monthly").length, 4));
const caps = ["2018-01", "2018-04", "2018-07", "2019-01", "2019-04", "2019-05", "2020-01"];
ok("only months with a capture are read", () => assert.deepEqual(quote({ captureMonths: caps, from: "2018-01", to: "2020-12", step: "quarterly" }).picked, ["2018-01", "2018-04", "2018-07", "2019-01", "2019-04", "2020-01"]));
ok("months already read are free", () => { const q = quote({ captureMonths: caps, read: ["2018-01", "2018-04"], from: "2018-01", to: "2020-12", step: "quarterly" }); assert.equal(q.homepages, 6); assert.equal(q.toRead, 4); assert.equal(q.parts[0].note, "2 already read"); });
ok("the quote's totals are the parts' sums", () => {
  const q = quote({ captureMonths: caps, from: "2018-01", to: "2020-12", step: "quarterly", rates: DEFAULT_RATES });
  const s = (k, f) => q.parts.reduce((a, p) => a + p[k][f], 0);
  assert.ok(Math.abs(q.sec.low - s("sec", "low")) < 1e-9 && Math.abs(q.usd.high - s("usd", "high")) < 1e-9); assert.ok(q.usd.low <= q.usd.high && q.sec.low <= q.sec.high);
  assert.ok(q.usd.high < 0.5, "six homepages cost well under 50 cents"); });
ok("the timeline is optional and capped", () => { const a = quote({ captureMonths: caps, from: "2018-01", to: "2020-12" }), b = quote({ captureMonths: caps, from: "2018-01", to: "2020-12", timeline: true });
  assert.equal(b.parts.length, a.parts.length + 1); assert.ok(Math.abs(b.usd.high - a.usd.high - 1.0) < 1e-9); });
ok("an empty window quotes nothing", () => { const q = quote({ captureMonths: caps, from: "2021-01", to: "2021-12" }); assert.equal(q.homepages, 0); assert.equal(q.changes, 0); });
ok("rates from past runs", () => {
  const r = ratesFrom({ ingests: [{ durationMs: 400000, ok: 10 }, { durationMs: 500000, ok: 10 }, { durationMs: 0, ok: 0 }], ledgers: [{ runs: 20, usd: 0.3, msSamples: [20000, 30000] }], eras: [{ eras: 5, read: 40 }, { eras: 3, read: 20 }, { eras: 9, read: 60 }] });
  assert.equal(r.ingestSec, 45); assert.equal(r.lookUsd, 0.015); assert.equal(r.extractSec, 25); assert.ok(Math.abs(r.changesPerMonth - 0.1) < 1e-9); });
ok("rates keep defaults without evidence", () => assert.deepEqual(ratesFrom({}), DEFAULT_RATES));
ok("formats", () => { assert.equal(fmtMinutes({ low: 2100, high: 2700 }), "about 35–45 min"); assert.equal(fmtUsd({ low: 0.55, high: 0.751 }), "about $0.55–0.75"); assert.equal(fmtUsd({ low: 0, high: 0 }), "free"); assert.equal(fmtMinutes({ low: 10, high: 50 }), "about a minute"); });

// ---------- stages ----------
ok("the documented order", () => assert.deepEqual(stagesFor({ host: "apple.com" }).map((s) => s.key), ["ingest", "extract", "detect", "history", "events", "lore", "build"]));
ok("the company's story, the facts again, then the lore from all of it", () => assert.deepEqual(stagesFor({ host: "apple.com", timeline: true }).map((s) => s.key), ["ingest", "extract", "detect", "history", "events", "timeline", "history2", "lore", "build"]));
ok("the quote prices the lore", () => { const q = quote({ captureMonths: caps, from: "2018-01", to: "2020-12", step: "quarterly" }), l = q.parts.find((p) => p.key === "lore"); assert.ok(l && l.usd.high > 0 && l.usd.high <= 0.1); });
ok("ingest gets the window", () => assert.deepEqual(stagesFor({ host: "apple.com", step: "yearly", from: "2012-01", to: "2026-12" })[0].cli, ["ingest", "https://apple.com", "--step", "yearly", "--from", "2012-01", "--to", "2026-12", "--retry-gaps"]));
ok("extract reads the same window and step as ingest", () => assert.deepEqual(stagesFor({ host: "apple.com", step: "monthly", from: "2025-10", to: "2026-12" })[1].cli, ["extract", "https://apple.com", "--step", "monthly", "--from", "2025-10", "--to", "2026-12"]));
ok("an archive that loaded nothing says so", () => { const [ing] = stagesFor({ host: "a.com" }); assert.match(exitReason(ing, 1, "brandlore ingest https://a.com/ -> data/a.com", 0), /too slow/); assert.equal(exitReason(ing, 1, "brandlore ingest https://a.com/ -> data/a.com", 2), "Reading the archive failed."); });
ok("partial carries on, failure stops", () => { const [ing] = stagesFor({ host: "a.com" }), build = stagesFor({ host: "a.com" }).at(-1); assert.equal(stops(ing, 0), false); assert.equal(stops(ing, 3), false); assert.equal(stops(ing, 1), true); assert.equal(stops(ing, 2), true); assert.equal(stops(build, 3), true); });
ok("exit reasons", () => { const [ing] = stagesFor({ host: "a.com" }); assert.match(exitReason(ing, 2), /no captures/); assert.match(exitReason(ing, 130), /carry on/); });
ok("history2 parses as history", () => assert.equal(parseKey({ key: "history2" }), "history"));
ok("hosts as typed", () => { for (const t of ["www.apple.com", "HTTPS://WWW.APPLE.COM/iphone", "apple.com:443?x", " apple.com. "]) assert.equal(normHost(t), "apple.com"); assert.equal(normHost("m.com"), "m.com"); });
ok("only sites pass", () => { assert.ok(isHost("apple.com")); for (const t of ["apple", "../etc/passwd", "a.com/x", "a.com;rm", ""]) assert.ok(!isHost(t), t); });
// ---------- trouble: who is at fault and what to do, from the lines the CLI and the APIs actually print ----------
const kind = (t) => (trouble(t) || {}).kind || null;
ok("Claude out of credit (extract's stop line)", () => assert.equal(kind('x extract failed: style pass stopped at 2019-04 (quota): 400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}. No later month was called'), "claude_credit"));
ok("Claude spending limit", () => assert.equal(kind("identity 400 You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC."), "claude_limit"));
ok("Claude limit from the CLI's own kind", () => assert.equal(kind("2019-04 confirm failed (quota): spend cap"), "claude_limit"));
ok("no key", () => assert.equal(kind('identity step skipped: Could not resolve authentication method. Expected either apiKey or authToken to be set.'), "claude_key"));
ok("a refused key", () => { assert.equal(kind('claude 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'), "claude_key_bad"); assert.equal(kind("style pass stopped at 2020-01 (auth): 401"), "claude_key_bad"); });
ok("Claude busy passes", () => { const t = trouble('claude 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'); assert.equal(t.kind, "claude_busy"); assert.equal(t.stop, false); assert.equal(kind("2016-01 voice skipped (transient): 429 rate_limit_error"), "claude_busy"); });
ok("the archive busy or down", () => { assert.equal(kind("archive CDX 503"), "archive_slow"); assert.equal(kind("archive history unavailable (CDX network: fetch failed)"), "archive_slow"); assert.equal(kind("CDX 429"), "archive_limited"); });
ok("this Mac", () => { assert.equal(kind("CDX network: getaddrinfo ENOTFOUND web.archive.org"), "offline"); assert.equal(kind("browserType.launch: Executable doesn't exist at /x/chrome"), "browser"); assert.equal(kind("ENOSPC: no space left on device"), "disk"); });
ok("stopping kinds", () => { for (const k of ["claude_key", "claude_key_bad", "claude_credit", "claude_limit", "browser", "disk", "archive_empty"]) assert.equal(troubleOf(k).stop, true, k); for (const k of ["claude_busy", "archive_slow", "archive_limited", "offline"]) assert.equal(troubleOf(k).stop, false, k); });
ok("ordinary lines are no trouble", () => { for (const t of ["2019-04 brandlore ok 21s  primary #0071e3", "wrote eras.json: 5 eras", "identity: model proposed 2003-02, not a captured month; using first capture 1996-10", "4 cached, 38 to render", "12/60 2019-04 gap blank_page"]) assert.equal(trouble(t), null, t); });
ok("the worst of a run's last lines", () => { assert.equal(worst(["Claude 529 overloaded", "credit balance is too low", "ok"]).kind, "claude_credit"); assert.equal(worst(["ok", "CDX 503 archive"]).kind, "archive_slow"); assert.equal(worst(["ok"]), null); });
ok("every kind has words", () => { for (const k of troubleKinds) { const t = troubleOf(k); assert.ok(t.title && t.detail && t.who, k); } });
// ---------- more of the site (opt-in): the stage, its lines, its price ----------
ok("more of the site is off unless pages are picked", () => assert.equal(stagesFor({ host: "a.com" }).some((s) => s.key === "site"), false));
ok("picked pages are read once the eras are found, before the facts", () => { const st = stagesFor({ host: "a.com", pages: ["pricing", "/about"] });
  assert.deepEqual(st.map((s) => s.key), ["ingest", "extract", "detect", "site", "history", "events", "lore", "build"]); assert.deepEqual(st[3].cli, ["pages", "https://a.com", "--read", "pricing,/about", "--retry-gaps"]);
  assert.deepEqual(stagesFor({ host: "a.com", pages: ["pricing"], every: "step" })[3].cli, ["pages", "https://a.com", "--read", "pricing", "--every", "step", "--retry-gaps"]); });
ok("more of the site never stops a run, whatever its exit", () => { const site = stagesFor({ host: "a.com", pages: ["pricing"] })[3]; for (const c of [0, 1, 2, 3]) assert.equal(stops(site, c), false, String(c)); });
ok("page picks are keys or paths, each once, six at most, never an option or a list", () => {
  assert.deepEqual(sitePages(["pricing", "/about", "a,b", "x y", "pricing", "--out", "-x", "/p/q", "products--cards", "", null, 5]), ["pricing", "/about", "/p/q", "products--cards", "5"]);
  assert.equal(sitePages(["a", "b", "c", "d", "e", "f", "g", "h"]).length, 6); assert.deepEqual(sitePages("pricing"), []); assert.deepEqual(sitePages(undefined), []); });
ok("a page reading", () => assert.deepEqual(parseLine("site", "[  35.2s]   1/6 pricing 2026-02 ok  "), { kind: "reading", n: 1, total: 6, page: "pricing", m: "2026-02", ok: true, none: false, reason: null, cached: false }));
ok("a page not there in an era", () => assert.deepEqual(parseLine("site", "[ 231.2s]   5/12 enterprise era 1 none"), { kind: "reading", n: 5, total: 12, page: "enterprise", m: null, ok: false, none: true, reason: null, cached: false }));
ok("a page reading refused, from the cache", () => { const e = parseLine("site", "[   0.3s]  12/12 about 2026-04 gap http_error (cached)"); assert.equal(e.reason, "http_error"); assert.equal(e.cached, true); assert.equal(e.ok, false); });
ok("the readings to come", () => assert.deepEqual(parseLine("site", "[   0.2s] brandlore pages https://a.com/: 3 page(s) × 4 era(s) = 12 reading(s) at most -> data/a.com/site"), { kind: "total", total: 12 }));
ok("more of the site adds time and not a cent", () => { const args = { captureMonths: expandRange("2020-01", "2022-12"), from: "2020-01", to: "2022-12", step: "quarterly" }, base = quote(args), q = quote({ ...args, pages: 3, eras: 4 });
  const part = q.parts.find((x) => x.key === "site"); assert.equal(base.parts.some((x) => x.key === "site"), false); assert.deepEqual(part.usd, { low: 0, high: 0 }); assert.equal(q.usd.high, base.usd.high);
  assert.equal(part.sec.low, 12 * DEFAULT_RATES.ingestSec * 0.7); assert.ok(q.sec.high > base.sec.high);
  assert.deepEqual(q.parts.map((x) => x.key), ["ingest", "extract", "detect", "site", "lore", "build"]); });
ok("before the eras are found the readings are guessed from how often a look changes; every homepage is the costly choice", () => { const args = { captureMonths: expandRange("2020-01", "2022-12"), from: "2020-01", to: "2022-12", step: "quarterly" };
  const guess = quote({ ...args, pages: 2 }), each = quote({ ...args, pages: 2, every: "step" }), sec = (q) => q.parts.find((x) => x.key === "site").sec.low;
  assert.equal(sec(guess), 2 * (guess.changes + 1) * DEFAULT_RATES.ingestSec * 0.7); assert.equal(sec(each), 2 * each.homepages * DEFAULT_RATES.ingestSec * 0.7); assert.ok(sec(each) > sec(guess)); });
ok("no homepages, no site readings", () => assert.equal(quote({ captureMonths: [], from: "2020-01", to: "2022-12", pages: 3 }).parts.some((x) => x.key === "site"), false));
console.log(`runner: ${n} cases ok`);
