#!/usr/bin/env node
// A stand-in for `brandlore` so the runner's checks bind a book in seconds, for free and offline: it prints the CLI's own line
// formats (util/log.ts, ingest/run.ts, extract/run.ts, detect/run.ts) and writes the files the runner reads, copying them from a
// brand already on disk (BL_FAKE_SRC, a data/<host> folder) into BL_DATA/<host>. BL_FAKE_MS paces the lines; BL_FAKE_FAIL=<stage>
// makes that stage exit 1. The troubles the page must name (checks/run-trouble.mjs): BL_FAKE_ARCHIVED=0 (plan: not archived),
// BL_FAKE_PLAN_FAIL=<text> (plan fails with that line), BL_FAKE_IDENTITY_SKIP=<text> (plan warns the identity step was skipped),
// BL_FAKE_CREDIT=1 (extract runs out of Claude credit after two looks), BL_FAKE_GAPS=1 (ingest reads nothing). Never used for a real run.
import fs from "node:fs";
import { join } from "node:path";
const [cmd, url, ...rest] = process.argv.slice(2);
const host = new URL(url).host, DATA = process.env.BL_DATA, SRC = process.env.BL_FAKE_SRC, MS = +(process.env.BL_FAKE_MS || 40);
const OUT = join(DATA, host), t0 = Date.now(), flag = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
const log = (s) => process.stdout.write(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${s}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
process.on("SIGINT", () => process.exit(130));
if (process.env.BL_FAKE_FAIL === cmd) { log(` x ${cmd} failed on purpose`); process.exit(1); }
const months = fs.readdirSync(join(SRC, "snapshots")).filter((m) => /^\d{4}-\d{2}$/.test(m) && fs.existsSync(join(SRC, "snapshots", m, "hero.png"))).sort();
fs.mkdirSync(OUT, { recursive: true });

const warn = (s) => process.stderr.write(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ! ${s}\n`);
if (cmd === "plan" && process.env.BL_FAKE_ARCHIVED === "0") { process.stdout.write(JSON.stringify({ url, host, archived: false, live: "unreachable", captureMonths: 0 }) + "\n"); process.exit(2); }
if (cmd === "plan" && process.env.BL_FAKE_PLAN_FAIL) { process.stderr.write(`[   1.0s] x ${process.env.BL_FAKE_PLAN_FAIL}\n`); process.exit(1); }
const noIdentity = rest.includes("--no-identity");
if (cmd === "plan" && process.env.BL_FAKE_IDENTITY_SKIP && !noIdentity) warn(`identity step skipped: ${process.env.BL_FAKE_IDENTITY_SKIP}`);
if (cmd === "founded") {
  if (process.env.BL_FAKE_IDENTITY_SKIP) { process.stderr.write(`[   1.0s] x founded failed: ${process.env.BL_FAKE_IDENTITY_SKIP}\n`); process.exit(1); }
  await sleep(MS * 4);
  process.stdout.write(JSON.stringify({ host, brandName: "Fake Brand", companyFounded: months[2].slice(0, 4), brandStart: months[3], startMonth: `${months[2].slice(0, 4)}-01`, confidence: "high", reason: "a stand-in answer", earlierOwner: false,
    sources: [{ title: "Stand-in", url: "https://example.com/about" }], searches: 1, usd: 0.012, ms: 900, model: "fake", at: new Date().toISOString(), cached: false }) + "\n");
  process.exit(0);
}
if (cmd === "plan") {
  fs.copyFileSync(join(SRC, "history.json"), join(OUT, "history.json"));
  const step = flag("--step") || "quarterly";
  process.stdout.write(JSON.stringify({ url, host, archived: true, live: "live", captureMonths: months.length, from: flag("--from") || months[0], to: flag("--to") || months.at(-1), step, defaulted: { from: true, to: true },
    firstCapture: { timestamp: "20001101040715", month: "2000-11" }, months: months.length, withCapture: months.length, noCapture: [], alreadyDone: 0, toRender: months.length, perRenderMs: 26000, estimateSource: "measured", concurrency: 1, estimateMs: months.length * 26000,
    identity: process.env.BL_FAKE_IDENTITY_SKIP || noIdentity ? undefined : { brandName: "Fake Brand", startMonth: months[0], startReason: "the first page that reads as the brand (a stand-in)", confidence: "high", previousOwner: false, model: "fake" }, picked: months.map((m) => ({ month: m })) }) + "\n");
  process.exit(0);
}
if (cmd === "ingest") {
  log(`${months.length} snapshots in range, 0 cached, ${months.length} to render`); log(`0 cached, ${months.length} to render`);
  for (const [i, m] of months.entries()) {
    if (process.env.BL_FAKE_GAPS) { await sleep(MS); log(`${String(i + 1).padStart(3)}/${months.length} ${m} gap blank_page`); continue; }
    await sleep(MS); fs.mkdirSync(join(OUT, "snapshots", m), { recursive: true }); fs.copyFileSync(join(SRC, "snapshots", m, "hero.png"), join(OUT, "snapshots", m, "hero.png"));
    fs.writeFileSync(join(OUT, "snapshots", m, "meta.json"), JSON.stringify({ month: m, status: "ok" })); log(`${String(i + 1).padStart(3)}/${months.length} ${m} ok  `);
  }
  log(`done: ${months.length} ok, 0 gaps, 0 cached, ${Math.round((Date.now() - t0) / 1000)}s`); process.exit(0);
}
if (cmd === "extract") {
  log(`${host}: ${months.length} rendered months on disk in data (0 gaps)`); fs.mkdirSync(join(OUT, "extract", "brandlore"), { recursive: true });
  for (const [k, m] of months.entries()) {
    if (process.env.BL_FAKE_CREDIT && k === 2) warn(`${m} brandlore failed: style pass stopped at ${m} (quota): 400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}`);
    await sleep(MS); const f = join(SRC, "extract", "brandlore", `${m}.json`); if (!fs.existsSync(f)) continue; const b = json(f).brand || {}; fs.copyFileSync(f, join(OUT, "extract", "brandlore", `${m}.json`));
    const c = b.colors || {}, ty = b.type || {};
    log(`${m} brandlore ok 2s  primary ${c.primary} accent ${c.accent} surface ${c.surface} text ${c.text}  ${(ty.heading || {}).family || "Unknown"} / ${(ty.body || {}).family || "Unknown"}  radius 8 depth 1  $0.0143`);
  }
  log(`done: ${months.length} ran, 0 reused, 0 cached, 0 failed, 2s`); process.exit(0);
}
// more of the site: `pages --json` offers three stand-in pages; `pages --read a,b` "reads" each once per era
if (cmd === "pages") {
  const offer = [["pricing", "/pricing", "Pricing", "pricing"], ["about", "/about", "About", "about"], ["blog", "/blog", "Blog", "blog"]];
  const read = flag("--read");
  if (!read) { await sleep(MS * 2); process.stdout.write(JSON.stringify({ schemaVersion: "site-pages.v0", host, at: new Date().toISOString(), archived: true, basis: "sampled", homepages: 3, snapshots: 0, partial: false, notes: [],
    suggested: offer.map(([key, path, label, kind], i) => ({ key, path, readPath: path, label, kind, linkedMonths: 3 - i, months: 40 - i * 9, firstSeen: `${2015 + i * 2}-03`, lastSeen: months.at(-1), redirectsAfter: 0, variants: [] })),
    unarchived: [], notAsked: 0, left: { sign_in: 1, legal: 2, not_a_page: 0, same_as_home: 0 }, elsewhere: [] }) + "\n"); process.exit(0); }
  const keys = read.split(","), n = fs.existsSync(join(OUT, "eras.json")) ? json(join(OUT, "eras.json")).eras.length : 1, total = keys.length * n; let k = 0;
  log(`brandlore pages ${url}/: ${keys.length} page(s) × ${n} era(s) = ${total} reading(s) at most -> ${join(OUT, "site")}`);
  for (const key of keys) for (let e = 0; e < n; e++) { await sleep(MS); k++; log(`${String(k).padStart(3)}/${total} ${key} ${e === 0 && key !== keys[0] ? "era 1 none" : `${months[Math.min(months.length - 1, e)]} ok  `}`); }
  fs.mkdirSync(join(OUT, "site"), { recursive: true }); fs.writeFileSync(join(OUT, "site", "readings.json"), JSON.stringify({ host, pages: keys, ok: total })); log(`done: ${total} read, 0 gap(s), 0 with no copy in the archive, 1s`); process.exit(0);
}
if (cmd === "detect") { await sleep(MS * 3); fs.copyFileSync(join(SRC, "eras.json"), join(OUT, "eras.json")); const n = json(join(OUT, "eras.json")).eras.length; log(`wrote eras.json: ${n} eras, 0 transients, confirmation ${n - 1}/${n - 1} judged, $0.075 in ${n + 1} calls`); process.exit(0); }
await sleep(MS * 2); log(`${cmd} ${host}: done (stand-in)`); process.exit(0);
