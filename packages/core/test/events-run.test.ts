import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assembleHistory } from "../src/history/assemble.js";
import { BrandHistoryV0, HISTORY_VERSION, type BrandHistory } from "../src/history/schema.js";
import { eventsExitCode } from "../src/ingest/exit.js";
import { eventsInputsHash, monthSet, writeEvents } from "../src/events/run.js";
import { CandidatesFile, EVENTS_VERSION, FactsFile, LanesFile, PageFile, type CandidatesFileT } from "../src/events/schema.js";
import { GAP_MONTH, okMeta, syntheticInputs, ts, type SyntheticOptions } from "./helpers/history-synthetic.js";

const roots: string[] = [];
afterEach(async () => { while (roots.length) await rm(roots.pop()!, { recursive: true, force: true }); });

const archived = (m: string, url: string) => `https://web.archive.org/web/${ts(m)}/${url}`;

/** A brand-neutral homepage for a month of the synthetic history: a nav, a link that returns, and from 2021-04 a new link, new wording and Next.js markers. */
function pageHtml(m: string): string {
  const late = m >= "2021-04";
  return `<!doctype html><html lang="en"><head>
<link rel="stylesheet" href="https://web-static.archive.org/_static/css/iconochive.css?v=1">
${late ? `<link rel="stylesheet" href="https://web.archive.org/web/${ts(m)}cs_/https://example.test/_next/static/css/app.css">` : ""}
</head><body>
<noscript><iframe src="https://web.archive.org/web/${ts(m)}if_/https://www.googletagmanager.com/ns.html?id=GTM-TEST01"></iframe></noscript>
<div${late ? ' id="__next"' : ""}>
<nav><a href="/web/${ts(m)}/https://example.test/pricing">Pricing</a><a href="/web/${ts(m)}/https://example.test/docs">${late ? "Read the docs" : "Docs"}</a></nav>
${late ? `<main><a href="${archived(m, "https://example.test/launch")}">Launch week</a></main>` : ""}
${m === "2020-01" || late ? `<footer><a href="/web/${ts(m)}/https://example.test/old">Old page</a></footer>` : ""}
${m === GAP_MONTH ? `<a href="/web/${ts(m)}/https://example.test/gap-only">Gap only</a>` : ""}
</div></body></html>`;
}

const siteCss = (m: string) => (m >= "2021-04"
  ? `@font-face{font-family:"Beta Serif";src:url(https://static.cdnhost.test/fonts/Beta-Serif.woff2)}\n@font-face{font-family:"Gamma Grotesk";src:url(../fonts/Gamma-Grotesk.woff2)}`
  : `@font-face{font-family:"Alpha Grotesk";src:url(https://static.cdnhost.test/fonts/Alpha-Grotesk.woff2)}`);

async function syntheticStore(over: SyntheticOptions = {}, edit: (h: BrandHistory) => void = () => {}): Promise<{ out: string; root: string; history: BrandHistory }> {
  const out = await mkdtemp(join(tmpdir(), "brandlore-events-"));
  roots.push(out);
  const root = join(out, "example.test");
  const inputs = syntheticInputs(over);
  const { history, copy } = assembleHistory(inputs);
  edit(history);
  await mkdir(join(root, "brand-history"), { recursive: true });
  await writeFile(join(root, "brand-history.json"), JSON.stringify(history));
  await writeFile(join(root, "brand-history", "copy.json"), JSON.stringify({ schemaVersion: HISTORY_VERSION, months: copy }));
  await writeFile(join(root, "eras.json"), JSON.stringify({ host: "example.test", detectedAt: history.detectedAt, eras: [] }));
  for (const mi of inputs.months) {
    const d = join(root, "snapshots", mi.month);
    await mkdir(join(d, "styles"), { recursive: true });
    await writeFile(join(d, "meta.json"), JSON.stringify(mi.meta));
    await writeFile(join(d, "page.html"), pageHtml(mi.month));
    await writeFile(join(d, "styles", "index.json"), JSON.stringify([
      { file: "0.css", url: "https://web-static.archive.org/_static/css/iconochive.css?v=1", status: 200 },
      { file: "1.css", url: `https://web.archive.org/web/${ts(mi.month)}cs_/https://static.cdnhost.test/css/site.css`, status: 200 },
      { file: "2.css", url: `https://web.archive.org/web/${ts(mi.month)}cs_/https://static.cdnhost.test/css/missing.css`, status: 404 },
    ]));
    await writeFile(join(d, "styles", "0.css"), "@font-face{font-family:'Iconochive-Regular';src:url('../fonts/iconochive.woff')}");
    await writeFile(join(d, "styles", "1.css"), siteCss(mi.month));
    await writeFile(join(d, "styles", "2.css"), "@font-face{font-family:'Error Page Face';src:url(/e.woff2)}");
  }
  // Dembrandt's framework names sit in the raw cache; the events never read them.
  await mkdir(join(root, "raw", "brandlore"), { recursive: true });
  await writeFile(join(root, "raw", "brandlore", "2021-07.json"), JSON.stringify({ frameworks: [{ name: "Svelte" }, "Ember"] }));
  return { out, root, history };
}

const readJson = async (p: string) => JSON.parse(await readFile(p, "utf8"));

describe("brandlore events on a synthetic store", () => {
  it("writes pages, facts, lanes and candidates for the boundary, and skips an unchanged rerun", async () => {
    const { out, root, history } = await syntheticStore();
    const r = await writeEvents({ url: "https://example.test", out, now: new Date("2026-01-05T00:00:00Z") });
    expect(r).toMatchObject({ status: "written", exitCode: 0 });
    const cand = CandidatesFile.parse(await readJson(join(root, "events", "candidates.json")));
    const facts = FactsFile.parse(await readJson(join(root, "events", "facts.json")));
    const lanes = LanesFile.parse(await readJson(join(root, "events", "lanes.json")));
    PageFile.parse(await readJson(join(root, "events", "pages", "2021-04.json")));
    expect(cand.monthSet).toMatchObject({ months: 11, first: "2020-01", last: "2022-10", skippedNoTs: [] });
    expect(cand.boundaries).toHaveLength(history.boundaries.length);
    const b = cand.boundaries[0];
    expect(b).toMatchObject({ id: "b:2021-04", status: "ok", boundaryRef: { prevMonth: "2021-01", firstMonth: "2021-04", tsPrev: ts("2021-01"), tsFirst: ts("2021-04"), detectedAt: history.detectedAt } });
    expect(b.readable).toEqual({ core: { k: 1, n: 1 }, search: { k: 3, n: 3 } });
    const res = b.result!;
    // All inside C at the same capture: own-domain facts first, then external (the face file sits on another host),
    // then facts with no domain (a framework), then by id.
    expect(res.candidates.map((c) => [c.kind, c.stackKind ?? "", c.key, c.self])).toEqual([
      ["homepage_link", "", "example.test/launch", true],
      ["homepage_link_text", "", "example.test/docs", true],
      ["stack", "face", "face:gammagrotesk", false],
      ["stack", "framework", "framework:Next.js", null],
    ]);
    expect(res.candidates.find((c) => c.key === "face:gammagrotesk")!.target).toBe("https://static.cdnhost.test/fonts/Gamma-Grotesk.woff2");
    expect(res.rejected.map((x) => [x.rule, x.claim])).toEqual([["chip_restated", "Beta Serif"]]);
    expect(res.rejectedCounts.seen_before).toMatchObject({ homepage_link: 1, homepage_link_text: 1 });
    // The gap month's page is on disk and never read; Dembrandt names never enter; GTM stays in the lanes.
    expect(facts.facts.some((f) => /gap-only/.test(f.key))).toBe(false);
    expect(existsSync(join(root, "events", "pages", `${GAP_MONTH}.json`))).toBe(false);
    expect(lanes.lanes.map((l) => l.key)).not.toContain("framework:Svelte");
    expect(lanes.lanes.find((l) => l.key === "gtm:GTM-TEST01")).toMatchObject({ citable: false, partial: true });
    expect(facts.facts.some((f) => /GTM/.test(f.key))).toBe(false);
    // Archive and failed stylesheets give no face.
    expect(lanes.lanes.some((l) => /iconochive|errorpage/.test(l.key))).toBe(false);
    expect(cand.identityRename).toBeNull();

    const again = await writeEvents({ url: "https://example.test", out });
    expect(again).toMatchObject({ status: "unchanged", exitCode: 0 });
    const forced = await writeEvents({ url: "https://example.test", out, force: true });
    expect(forced).toMatchObject({ status: "written", exitCode: 0 });
    await writeFile(join(root, "snapshots", "2022-10", "page.html"), pageHtml("2022-10").replace("Pricing", "Plans"));
    expect((await writeEvents({ url: "https://example.test", out })).status).toBe("written");
    await writeFile(join(root, "snapshots", "2022-10", "styles", "1.css"), "/* changed */");
    expect((await writeEvents({ url: "https://example.test", out })).status).toBe("written");
  });

  it("a headline fact carries the page's <html lang>", async () => {
    const { out, root } = await syntheticStore();
    const copyPath = join(root, "brand-history", "copy.json");
    const copy = await readJson(copyPath);
    for (const c of copy.months) if (c.month >= "2021-04") { c.headline = "A new line"; c.headlineKey = "a new line"; }
    await writeFile(copyPath, JSON.stringify(copy));
    await writeFile(join(root, "snapshots", "2021-04", "page.html"), pageHtml("2021-04").replace('<html lang="en">', '<html lang="fr-CA">'));
    await writeEvents({ url: "https://example.test", out });
    const facts = FactsFile.parse(await readJson(join(root, "events", "facts.json")));
    expect(facts.facts.filter((f) => f.kind === "homepage_headline").map((f) => [f.month, f.claim, f.lang, f.self])).toEqual([["2021-04", "A new line", "fr-CA", true]]);
  });

  it("drift and damage each flag a month's CSS, and a face missing from a flagged month does not end its run", async () => {
    const flagged = ["2022-01", "2022-04"];
    const { out, root } = await syntheticStore({}, (h) => {
      const a = h.months.find((m) => m.month === flagged[0])!, b = h.months.find((m) => m.month === flagged[1])!;
      a.coherence = { maxStylesheetDriftDays: 200, stylesheets: 1, incoherent: true };
      a.damage = { links: 2, failed: 0, damaged: false };
      b.coherence = { maxStylesheetDriftDays: 0, stylesheets: 1, incoherent: false };
      b.damage = { links: 2, failed: 2, damaged: true };
    });
    const before = await syntheticStore();
    await writeEvents({ url: "https://example.test", out: before.out });
    for (const m of flagged) await writeFile(join(root, "snapshots", m, "styles", "1.css"), "/* lost */");
    await writeEvents({ url: "https://example.test", out });
    const lanes = LanesFile.parse(await readJson(join(root, "events", "lanes.json")));
    expect(lanes.months.filter((m) => m.cssFlagged).map((m) => m.month)).toEqual(flagged);
    expect(lanes.lanes.find((l) => l.key === "face:betaserif")!.runs.map((r) => [r.first, r.last, r.returned])).toEqual([["2021-04", "2022-10", false]]);
    const cand = CandidatesFile.parse(await readJson(join(root, "events", "candidates.json")));
    const base = CandidatesFile.parse(await readJson(join(before.root, "events", "candidates.json")));
    // The same candidates (their sighting counts drop by the two months whose stylesheet was lost).
    const shape = (c: CandidatesFileT) => c.boundaries[0].result!.candidates.map((x) => [x.factId, x.key, x.relation, x.gapDays]);
    expect(shape(cand)).toEqual(shape(base));
    expect(cand.boundaries[0].result!.candidates.find((x) => x.key === "face:gammagrotesk")!.sightings).toBe(base.boundaries[0].result!.candidates.find((x) => x.key === "face:gammagrotesk")!.sightings - 2);
  });

  it("a readable month whose page.html or meta.json is missing stops the run with exit 1 and writes nothing", async () => {
    for (const file of ["page.html", "meta.json"]) {
      const { out, root } = await syntheticStore();
      await rm(join(root, "snapshots", "2021-07", file));
      const r = await writeEvents({ url: "https://example.test", out });
      expect(r).toMatchObject({ status: "stale", exitCode: 1 });
      expect(r.reason).toContain(`snapshots/2021-07/${file}`);
      expect(existsSync(join(root, "events", "candidates.json"))).toBe(false);
    }
  });

  it("an unchanged inputs hash still writes again when an output is missing or broken", async () => {
    const { out, root } = await syntheticStore();
    const url = "https://example.test";
    await writeEvents({ url, out });
    await rm(join(root, "events", "pages", "2021-07.json"));
    expect((await writeEvents({ url, out })).status).toBe("written");
    expect(existsSync(join(root, "events", "pages", "2021-07.json"))).toBe(true);
    await writeFile(join(root, "events", "facts.json"), "{}");
    expect((await writeEvents({ url, out })).status).toBe("written");
    FactsFile.parse(await readJson(join(root, "events", "facts.json")));
    await writeFile(join(root, "events", "lanes.json"), "{}");
    expect((await writeEvents({ url, out })).status).toBe("written");
    expect((await writeEvents({ url, out })).status).toBe("unchanged");
  });

  it("the inputs hash is the Reader's digest with EVENTS_VERSION in front", () => {
    expect(EVENTS_VERSION).toBe("events-v0");
    expect(eventsInputsHash("abc")).toBe(createHash("sha1").update("events-v0\nabc").digest("hex"));
    expect(eventsInputsHash("abc", "events-v1")).not.toBe(eventsInputsHash("abc"));
  });

  it("skips and counts a readable month without a timestamp; a boundary without one has no window", async () => {
    const { out } = await syntheticStore({}, (h) => {
      delete h.months.find((m) => m.month === "2022-04")!.ts;
      h.boundaries[0].tsPrev = null;
    });
    const r = await writeEvents({ url: "https://example.test", out });
    expect(r.status).toBe("written");
    expect(r.candidates!.monthSet.skippedNoTs).toEqual(["2022-04"]);
    expect(r.candidates!.monthSet.months).toBe(10);
    expect(r.candidates!.boundaries[0]).toMatchObject({ status: "no_window", window: null, result: null });
  });

  it("removes the page file of a month that left the set", async () => {
    const { out, root } = await syntheticStore();
    await writeEvents({ url: "https://example.test", out });
    expect(existsSync(join(root, "events", "pages", "2022-04.json"))).toBe(true);
    const h = await readJson(join(root, "brand-history.json"));
    delete h.months.find((m: { month: string }) => m.month === "2022-04").ts;
    await writeFile(join(root, "brand-history.json"), JSON.stringify(h));
    expect((await writeEvents({ url: "https://example.test", out })).status).toBe("written");
    expect(existsSync(join(root, "events", "pages", "2022-04.json"))).toBe(false);
  });

  it("lists identity_rename once per brand, undated, with the reading's model", async () => {
    const { out } = await syntheticStore({ identity: { previousDomain: "old-example.test" } });
    const r = await writeEvents({ url: "https://example.test", out });
    expect(r.candidates!.identityRename).toEqual({ kind: "identity_rename", host: "old-example.test", handoffTs: null, undated: true, model: "claude-identity-model", decidedAt: "2026-01-01T00:00:00.000Z" });
  });

  it("exits 1 when brand-history is missing, not v0 or failing its schema, copy.json is missing, or brand-history is stale", async () => {
    const { out, root } = await syntheticStore();
    const url = "https://example.test";
    const hist = await readFile(join(root, "brand-history.json"), "utf8");
    await writeFile(join(root, "eras.json"), JSON.stringify({ detectedAt: "2027-01-01T00:00:00.000Z" }));
    expect(await writeEvents({ url, out })).toMatchObject({ status: "stale", exitCode: 1 });
    await rm(join(root, "eras.json"));
    expect(await writeEvents({ url, out })).toMatchObject({ status: "missing", exitCode: 1 });
    await writeFile(join(root, "eras.json"), JSON.stringify({ detectedAt: JSON.parse(hist).detectedAt }));
    await rm(join(root, "brand-history", "copy.json"));
    expect(await writeEvents({ url, out })).toMatchObject({ status: "missing", exitCode: 1 });
    await writeFile(join(root, "brand-history", "copy.json"), JSON.stringify({ schemaVersion: HISTORY_VERSION, months: [{ month: "2020-01" }] }));
    expect(await writeEvents({ url, out })).toMatchObject({ status: "invalid", exitCode: 1 });
    await writeFile(join(root, "brand-history", "copy.json"), JSON.stringify({ schemaVersion: HISTORY_VERSION, months: [] }));
    await writeFile(join(root, "brand-history.json"), JSON.stringify({ ...JSON.parse(hist), schemaVersion: "brand-history-v1" }));
    expect(await writeEvents({ url, out })).toMatchObject({ status: "invalid", exitCode: 1 });
    const broken = JSON.parse(hist); delete broken.months;
    await writeFile(join(root, "brand-history.json"), JSON.stringify(broken));
    expect(await writeEvents({ url, out })).toMatchObject({ status: "invalid", exitCode: 1 });
    await rm(join(root, "brand-history.json"));
    expect(await writeEvents({ url, out })).toMatchObject({ status: "missing", exitCode: 1 });
    await writeFile(join(root, "brand-history.json"), hist);
    expect(await writeEvents({ url, out })).toMatchObject({ status: "written", exitCode: 0 });
  });

  it("eventsExitCode is 0 for written and unchanged, 1 otherwise", () => {
    expect(eventsExitCode({ status: "written" })).toBe(0);
    expect(eventsExitCode({ status: "unchanged" })).toBe(0);
    for (const status of ["missing", "invalid", "stale"] as const) expect(eventsExitCode({ status })).toBe(1);
  });

  it("the month set is brand-history's ok and suspect months with a timestamp, never the snapshot folders", () => {
    const { history } = assembleHistory(syntheticInputs());
    BrandHistoryV0.parse(history);
    const set = monthSet({ months: [...history.months, { ...history.months[0], month: "2019-01", capture: "outside" }, { ...history.months[1], month: "2023-01", capture: "suspect", ts: ts("2023-01") }] });
    expect(set.months.map((m) => m.month)).not.toContain(GAP_MONTH);
    expect(set.months.map((m) => m.month)).not.toContain("2019-01");
    expect(set.months.map((m) => m.month)).toContain("2023-01");
    expect(okMeta("2020-01").picked!.timestamp).toBe(ts("2020-01"));
  });
});
