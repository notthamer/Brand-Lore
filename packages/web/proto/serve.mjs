#!/usr/bin/env node
// The prototype's local server: the static site, as `python3 -m http.server` served it, plus a runner that binds a new brand from
// the browser (owner, 2026-12-06: "actually run it, set the time, see how much it will cost"). Local only: it listens on 127.0.0.1,
// takes a site through the page's own host rule, starts the CLI as a child process with an argument list (no shell), and accepts a
// run only from this page (JSON with a same-origin Origin). The deployed site is static and never carries this (docs/deploy.md).
//
//   GET  /api/quote?host=apple.com        the plan (brandlore plan --json), the archive's capture months, what is already read and
//                                          extracted, and the rates this machine's past runs give (runner/quote.mjs prices it)
//   POST /api/run {host, step, from, to, timeline}   starts the stages in order (runner/stages.mjs); one run at a time
//   GET  /api/run/<host>/events            Server-Sent Events: the run's state on every change
//   POST /api/run/<host>/stop              SIGINT to the run's process group; the same run again carries on where it stopped
//   POST /api/delete {host}                takes a book off this shelf; what was read goes to the Trash (runner/remove.mjs)
//   GET  /api/publish?host=[&check=1]     the book's link when it is online, how a publish is going; check=1 also asks whether Vercel is signed in
//   POST /api/publish {host}               puts one book online on the person's own Vercel account (runner/publish.mjs)
//   GET  /api/shot/<host>/<YYYY-MM>        a month's archived homepage, the moment it is read
//   GET  /api/status                       the run going now, if any (the page's background pill)
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import { dirname, join, resolve, sep, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseLine, lineSplitter } from "./runner/parse.mjs";
import { ratesFrom, quote } from "./runner/quote.mjs";
import { sitePages, stagesFor, stops, exitReason, parseKey, normHost, isHost } from "./runner/stages.mjs";
import { trouble, worst, troubleOf } from "./runner/trouble.mjs";
import { removeBook } from "./runner/remove.mjs";
import { publishBook, published, vercelState } from "./runner/publish.mjs";
import { seedPresets } from "./runner/presets.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../../.."), DATA = resolve(process.env.BL_DATA || join(ROOT, "data"));
// 4173 unless PORT says otherwise; with no PORT given and 4173 taken, the next free one (listen, at the end of this file)
const ASKED = process.env.PORT, BIND = "127.0.0.1"; let PORT = +(ASKED || 4173);
// BL_CLI and BL_BUILD point the runner at stand-ins (checks/fake-cli.mjs) so the checks bind a book quickly and for free
const CLI = process.env.BL_CLI ? resolve(process.env.BL_CLI) : join(ROOT, "packages/core/bin/brandlore.js");
const BUILD = process.env.BL_BUILD ? resolve(process.env.BL_BUILD) : join(HERE, "build/build.sh");
const STATS = join(DATA, ".web-runner.json");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8", ".ico": "image/x-icon", ".md": "text/plain; charset=utf-8" };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const readJson = async (f) => { try { return JSON.parse(await fsp.readFile(f, "utf8")); } catch { return null; } };
const send = (res, code, body, type = "application/json; charset=utf-8") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// ---------- the static site ----------
async function serveStatic(req, res, url) {
  let p; try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, "bad path", "text/plain"); }
  let f = resolve(HERE, "." + p);
  if (f !== HERE && !f.startsWith(HERE + sep)) return send(res, 403, "forbidden", "text/plain");
  let st = await fsp.stat(f).catch(() => null);
  if (st && st.isDirectory()) { if (!p.endsWith("/")) { res.writeHead(301, { location: p + "/" + url.search }); return res.end(); } f = join(f, "index.html"); st = await fsp.stat(f).catch(() => null); }
  if (!st || !st.isFile()) return send(res, 404, "not found", "text/plain");
  res.writeHead(200, { "content-type": MIME[extname(f).toLowerCase()] || "application/octet-stream", "content-length": st.size, "last-modified": st.mtime.toUTCString(), "cache-control": "no-cache" });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(f).pipe(res);
}

// ---------- what this machine knows: capture months, months read and extracted, rates from past runs ----------
async function brandFacts(host) {
  const dir = join(DATA, host), hist = await readJson(join(dir, "history.json"));
  const captureMonths = [...new Set((hist && hist.captures || []).filter((c) => !c.status || c.status === 200 || (c.status >= 300 && c.status < 400)).map((c) => `${c.timestamp.slice(0, 4)}-${c.timestamp.slice(4, 6)}`))].sort();
  const snaps = await fsp.readdir(join(dir, "snapshots")).catch(() => []), read = [];
  for (const m of snaps.filter((x) => MONTH.test(x))) { const meta = await readJson(join(dir, "snapshots", m, "meta.json")); if (meta && meta.status === "ok") read.push(m); }
  const looked = (await fsp.readdir(join(dir, "extract", "brandlore")).catch(() => [])).filter((x) => /^\d{4}-\d{2}\.json$/.test(x)).map((x) => x.slice(0, 7));
  const er = await readJson(join(dir, "eras.json"));
  return { captureMonths, read: read.sort(), looked: looked.sort(), eras: er && Array.isArray(er.eras) ? er.eras.length : null };
}
let RATES = null, RATES_AT = 0;
async function rates() {
  if (RATES && Date.now() - RATES_AT < 5 * 60_000) return RATES;
  const hosts = (await fsp.readdir(DATA).catch(() => [])).filter((h) => isHost(h)), ingests = [], ledgers = [], eras = [];
  for (const h of hosts) {
    const ing = await readJson(join(DATA, h, "ingest.json")); if (ing && ing.durationMs && ing.ok) ingests.push(ing);
    const led = await readJson(join(DATA, h, "ledger.json")); if (led && led.providers && led.providers.brandlore) ledgers.push(led.providers.brandlore);
    const er = await readJson(join(DATA, h, "eras.json")); if (er && Array.isArray(er.eras) && ing && ing.ok) eras.push({ eras: er.eras.length, read: ing.ok });
  }
  const stats = await readJson(STATS);
  RATES = ratesFrom({ ingests, ledgers, eras, buildSec: stats && stats.buildSec }); RATES_AT = Date.now(); return RATES;
}

// ---------- the quote: brandlore plan --json, cached ten minutes a host ----------
const PLANS = new Map();
// Two answers, so the page never waits on Claude to show the archive (owner, 2026-12-08: "the wait adds too much friction"): the quick
// one is the archive's month index alone (no identity, no daily capture lookup; about ten seconds for a new site), the second adds
// Claude's reading of where the brand begins (half a minute more the first time, then cached in identity.json).
const QUICK = ["--no-identity", "--no-captures"], WITH_IDENTITY = ["--no-captures"];
// the two readings a quote starts (where the brand begins, when it was founded), by host, so "Stop the search" can end them
const LOOKUPS = new Map(); const lookup = (host, child) => { const set = LOOKUPS.get(host) || new Set(); set.add(child); LOOKUPS.set(host, set); child.on("close", () => { set.delete(child); if (!set.size) LOOKUPS.delete(host); }); };
function runPlan(host, extra = QUICK) {
  const key = `${host} ${extra.join(" ")}`, hit = PLANS.get(key); if (hit && Date.now() - hit.at < 10 * 60_000) return hit.p;
  const p = new Promise((ok) => {
    const child = spawn(process.execPath, [CLI, "plan", `https://${host}`, "--json", ...extra], { cwd: ROOT, env: { ...process.env, FORCE_COLOR: "0" } });
    if (extra === WITH_IDENTITY) lookup(host, child);
    let out = "", err = ""; child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
    const t = setTimeout(() => child.kill("SIGTERM"), 180_000);
    child.on("close", (code) => { clearTimeout(t); let plan = null; try { plan = JSON.parse(out); } catch {}
      const lines = err.trim().split("\n").filter(Boolean).map((l) => l.replace(/^\[\s*[\d.]+s\]\s?/, "").replace(/^[!x] /, "")), last = lines.at(-1) || "";
      ok({ code, plan, error: plan ? null : last || `plan exited ${code}`, trouble: plan ? null : worst(lines.slice(-12)) || trouble(last), notes: planNotes(lines) }); });
  });
  PLANS.set(key, { at: Date.now(), p }); p.then((r) => { if (!r.plan) PLANS.delete(key); }); return p;
}

// what the plan said it could not do, as notes on the quote
function planNotes(lines) {
  const out = [];
  for (const l of lines) {
    let m = /^identity step skipped: (.*)$/.exec(l);
    if (m) { const t = trouble(`identity ${m[1]}`) || { kind: "claude_other", who: "claude", stop: false, title: "Claude could not read where the brand begins", detail: m[1] };
      out.push({ ...t, stop: false, note: "Claude could not read where the brand begins, so the window starts at the archive's first capture." }); continue; }
    m = /^archive history unavailable \((.*)\)/.exec(l);
    if (m) out.push({ ...(trouble(`archive ${m[1]}`) || KIND_ARCHIVE), stop: false, note: "The archive's full history did not load, so where the brand begins was not checked." });
  }
  return out;
}
const KIND_ARCHIVE = troubleOf("archive_slow");

// ---------- can Claude be called? one token from the identity model, about $0.00001, remembered five minutes (a refusal, thirty seconds) ----------
let CLAUDE_OK = null;
async function apiKey() {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY.trim();
  // the CLI's own rule (packages/core/src/util/env.ts parseEnv): KEY=value, trimmed, one pair of quotes dropped
  const env = await fsp.readFile(join(ROOT, ".env"), "utf8").catch(() => "");
  for (const raw of env.split(/\r?\n/)) { const l = raw.trim(), i = l.indexOf("="); if (l.startsWith("#") || i < 1 || l.slice(0, i).trim() !== "ANTHROPIC_API_KEY") continue;
    let v = l.slice(i + 1).trim(); if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1); return v; }
  return "";
}
async function claudeCheck() {
  if (process.env.BL_FAKE_CLAUDE) return troubleOf(process.env.BL_FAKE_CLAUDE); // the checks: claude_credit, claude_busy, ...
  if (process.env.BL_CLI) return null; // the stand-in CLI calls no model
  const key = await apiKey(); let t = null; // a key just added or changed in .env is asked about at once
  if (CLAUDE_OK && CLAUDE_OK.key === key && Date.now() - CLAUDE_OK.at < (CLAUDE_OK.t ? 30_000 : 300_000)) return CLAUDE_OK.t;
  if (!key) t = trouble("could not resolve authentication method");
  else {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal: AbortSignal.timeout(20_000),
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 1, messages: [{ role: "user", content: "ok" }] }) }).catch((e) => ({ status: 0, text: async () => String(e && (e.cause && e.cause.code || e.message) || e) }));
    if (r.status !== 200) { const body = await r.text().catch(() => ""); t = trouble(`claude ${r.status} ${body}`) || (r.status === 0 ? trouble(`claude fetch failed ${body}`) : null) || { kind: "claude_other", who: "claude", stop: false, title: "Claude answered with an error", detail: `${r.status}: ${body.slice(0, 160)}` }; }
  }
  // a key problem names the one file this copy reads: someone with two copies of Brand Lore fixed the other copy's .env and saw no change (owner, 2026-12-14)
  if (t && /^claude_key/.test(t.kind) && !process.env.ANTHROPIC_API_KEY) t = { ...t, detail: `${t.detail} This copy of Brand Lore reads ${join(ROOT, ".env").replace(os.homedir(), "~")}.` };
  CLAUDE_OK = { at: Date.now(), t, key }; return t;
}

// ---------- when the brand began: a quick web search (brandlore founded, about 8 s and 1-2 cents, cached in founded.json) ----------
const FOUND = new Map();
function runFounded(host, first) {
  const hit = FOUND.get(host); if (hit && Date.now() - hit.at < 10 * 60_000) return hit.p;
  const p = new Promise((ok) => {
    const child = spawn(process.execPath, [CLI, "founded", `https://${host}`, "--json", ...(first ? ["--first", first] : [])], { cwd: ROOT, env: { ...process.env, FORCE_COLOR: "0" } });
    lookup(host, child);
    let out = "", err = ""; child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
    const t = setTimeout(() => child.kill("SIGTERM"), 90_000);
    child.on("close", (code) => { clearTimeout(t); let f = null; try { f = JSON.parse(out); } catch {}
      const lines = err.trim().split("\n").filter(Boolean).map((l) => l.replace(/^\[\s*[\d.]+s\]\s?/, "").replace(/^[!x] /, "")), last = lines.at(-1) || "";
      ok({ code, founded: f, error: f ? null : last || `founded exited ${code}`, trouble: f ? null : worst(lines.map((l) => `claude ${l}`)) }); });
  });
  FOUND.set(host, { at: Date.now(), p }); p.then((r) => { if (!r.founded) FOUND.delete(host); }); return p;
}

// More of the site (opt-in): the pages worth reading beside the homepage. Free: the archive's index only. Asked for only
// when the person ticks the option; kept ten minutes (the command keeps its own answer for a day).
const PAGES = new Map();
function runPages(host) {
  const hit = PAGES.get(host); if (hit && Date.now() - hit.at < 10 * 60_000) return hit.p;
  const p = new Promise((ok) => {
    const child = spawn(process.execPath, [CLI, "pages", `https://${host}`, "--json"], { cwd: ROOT, env: { ...process.env, FORCE_COLOR: "0" } });
    let out = "", err = ""; child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
    const t = setTimeout(() => child.kill("SIGTERM"), 150_000);
    child.on("close", (code) => { clearTimeout(t); let f = null; try { f = JSON.parse(out); } catch {}
      const last = err.trim().split("\n").filter(Boolean).map((l) => l.replace(/^\[\s*[\d.]+s\]\s?/, "").replace(/^[!x] /, "")).at(-1) || "";
      ok({ code, pages: f, error: f ? null : last || `pages exited ${code}` }); });
  });
  PAGES.set(host, { at: Date.now(), p }); p.then((r) => { if (!r.pages || r.pages.partial) PAGES.delete(host); }); return p;
}

// ---------- the run ----------
let PUB = null; // the publish going now, or the last one
let JOB = null, STARTING = false; const LAST = new Map(), SUBS = new Map(); // host -> last job state; host -> Set of SSE responses
const lockHolder = async () => { const l = await readJson(join(DATA, ".lock")); return l && l.pid && alive(l.pid) ? l : null; };
function view(j) { // what the page sees
  return { host: j.host, step: j.step, from: j.from, to: j.to, timeline: j.timeline, pages: j.pages || [], every: j.every || "era", state: j.state, reason: j.reason, startedAt: j.startedAt, endedAt: j.endedAt, now: Date.now(),
    trouble: j.trouble || null, notice: j.notice && Date.now() - j.notice.at < 90_000 ? j.notice : null,
    at: j.at, stages: j.stages.map((s) => ({ key: s.key, label: s.label, state: s.state, n: s.n, total: s.total, startedAt: s.startedAt, endedAt: s.endedAt })),
    months: j.months, looks: j.looks, eras: j.eras, spent: j.spent, log: j.log.slice(-6), quote: j.quote && { homepages: j.quote.homepages, sec: j.quote.sec, usd: j.quote.usd, parts: (j.quote.parts || []).map((q) => ({ key: q.key, sec: Math.round((q.sec.low + q.sec.high) / 2) })) }, eta: eta(j) }; }
// quote.parts (in the status above): each stage's expected seconds, so the run screen can draw the stages in proportion
function eta(j) { // seconds left: the stage under way at its measured pace, then the quote's middle for the stages to come
  if (j.state !== "running") return 0; const mid = (r) => (r.low + r.high) / 2, part = (k) => (j.quote && j.quote.parts.find((p) => p.key === parseKey({ key: k }))) || null;
  let left = 0;
  j.stages.forEach((s, i) => { if (i < j.at) return; const q = part(s.key);
    if (i > j.at) { left += q ? mid(q.sec) : 20; return; }
    const spent = (Date.now() - s.startedAt) / 1000;
    if (s.total && s.n >= 2) left += Math.max(0, ((s.total - s.n) * spent) / s.n);
    else left += Math.max(q ? mid(q.sec) - spent : 10, 5); });
  return Math.round(left); }
let pushT = null;
function push(j, now = false) {
  LAST.set(j.host, j);
  const go = () => { pushT = null; const v = JSON.stringify(view(j)); for (const r of SUBS.get(j.host) || []) r.write(`data: ${v}\n\n`); persist(j); };
  if (now) { clearTimeout(pushT); go(); } else if (!pushT) pushT = setTimeout(go, 200); }
let persistT = 0;
function persist(j) { if (Date.now() - persistT < 1000 && j.state === "running") return; persistT = Date.now(); fsp.mkdir(join(DATA, j.host), { recursive: true }).then(() => fsp.writeFile(join(DATA, j.host, "web-run.json"), JSON.stringify(view(j)))).catch(() => {}); }

async function startJob({ host, step, from, to, timeline, resume, pages = [], every = "era" }) {
  const facts = await brandFacts(host), r = await rates();
  const stages = stagesFor({ host, step, from, to, timeline, pages, every }).map((s) => ({ ...s, state: "wait", n: 0, total: 0 }));
  // carrying on resumes where the last run of the same window stopped: its finished stages stay done and are not run again
  // (owner, 2026-12-10: a failed bind made the whole run start over, archive included)
  const prev = resume ? await readJson(join(DATA, host, "web-run.json")) : null, same = prev && prev.step === step && prev.from === from && prev.to === to && prev.state !== "running";
  // the same window with other pages picked keeps what was read; only the pages are read again (finished readings are reused)
  const samePages = same && JSON.stringify(prev.pages || []) === JSON.stringify(pages) && (prev.every || "era") === every;
  if (same) for (const s of stages) { const p = (prev.stages || []).find((x) => x.key === s.key); if (p && (p.state === "done" || p.state === "partial") && (samePages || !["site", "build"].includes(s.key))) Object.assign(s, { state: p.state, n: p.n || 0, total: p.total || 0 }); }
  const j = { host, step, from, to, timeline: !!timeline, pages, every, state: "running", reason: null, startedAt: Date.now(), endedAt: null, at: 0, stages, months: [], looks: {}, eras: null,
    spent: { extract: 0, detect: 0, timeline: 0, lore: 0 }, log: [], quote: quote({ ...facts, from, to, step, timeline, pages: pages.length, every, rates: r }), child: null, stopping: false };
  if (same) { Object.assign(j, { months: prev.months || [], looks: prev.looks || {}, eras: prev.eras || null }); Object.assign(j.spent, prev.spent || {});
    const at = stages.findIndex((s) => s.state !== "done" && s.state !== "partial"); if (at > 0) j.log.push(`carrying on from ${stages[at].label.toLowerCase()}: ${at} finished stage(s) kept`); }
  runPlan(host, WITH_IDENTITY).catch(() => {});
  JOB = j; push(j, true); runStages(j).catch((e) => finish(j, "failed", String(e && e.message || e))); return j; }
function finish(j, state, reason) { j.state = state; j.reason = reason || null; j.endedAt = Date.now(); j.child = null; if (JOB === j) JOB = null; push(j, true); }

// stages whose spend is read from the brand's ledger before and after (their CLI prints no per-item dollars)
const LEDGER_METERED = ["timeline", "lore"];
async function runStages(j) {
  for (j.at = Math.max(0, j.stages.findIndex((s) => s.state !== "done" && s.state !== "partial")); j.at >= 0 && j.at < j.stages.length; j.at++) {
    if (j.stages.every((s) => s.state === "done" || s.state === "partial")) break;
    const s = j.stages[j.at]; s.state = "run"; s.startedAt = Date.now(); push(j, true);
    const metered = LEDGER_METERED.includes(s.key), before = metered ? await readJson(join(DATA, j.host, "ledger.json")) : null;
    const code = await runStage(j, s); s.endedAt = Date.now();
    if (j.halt) { s.state = "failed"; j.trouble = j.halt; return finish(j, "failed", `${j.halt.title}. ${j.halt.detail}`); }
    if (j.stopping) { s.state = "stopped"; return finish(j, "stopped", "Stopped. Press go again to carry on where it left off."); }
    if (stops(s, code)) { s.state = "failed"; const t = code === 2 ? null : worst(j.log.slice(-15).map((l) => (s.key === "ingest" ? `archive ${l}` : l)));
      if (t) j.trouble = t; return finish(j, "failed", t ? `${t.title}. ${t.detail}` : exitReason(s, code, j.log.at(-1), s.key === "ingest" ? j.months.filter((m) => m.ok).length : undefined)); }
    if (s.key === "ingest") { const run = j.months.filter((x) => !x.reason || x.reason !== "no_capture");
      if (run.length && !run.some((x) => x.ok)) { s.state = "failed"; j.trouble = troubleOf("archive_empty");
        return finish(j, "failed", `${j.trouble.title}. ${j.trouble.detail}`); }
      // one readable homepage is not a book: the next stages would spend a little and then fail on "need at least two" (owner's run, 2026-12-14)
      if (j.months.filter((x) => x.ok).length === 1) { s.state = "partial"; j.trouble = troubleOf("archive_one");
        return finish(j, "failed", `${j.trouble.title}. ${j.trouble.detail}`); } }
    s.state = code === 0 ? "done" : "partial"; // a soft stage (more of the site) that failed outright is partial too: the book is bound without it
    if (s.soft && code !== 0 && code !== 3) j.log.push("More of the site could not be read this time; the book is bound without it.");
    if (s.key === "detect") j.eras = await readEras(j.host);
    if (metered) { const after = await readJson(join(DATA, j.host, "ledger.json")), u = (l) => (l && l.providers && l.providers[s.key] && l.providers[s.key].usd) || 0; j.spent[s.key] = Math.max(0, u(after) - u(before)); }
    if (s.build) { const st = (await readJson(STATS)) || {}; st.buildSec = Math.round((s.endedAt - s.startedAt) / 1000); await fsp.writeFile(STATS, JSON.stringify(st)).catch(() => {}); RATES = null; }
    push(j, true);
  }
  finish(j, "done");
}
function runStage(j, s) {
  return new Promise((done) => {
    const child = s.build ? spawn("sh", [BUILD], { cwd: ROOT, detached: true, env: { ...process.env, FORCE_COLOR: "0" } })
      : spawn(process.execPath, [CLI, ...s.cli], { cwd: ROOT, detached: true, env: { ...process.env, FORCE_COLOR: "0" } });
    j.child = child; const key = parseKey(s);
    const take = (line) => { const e = parseLine(key, line); if (!e) return; watch(j, s, e); onEvent(j, s, e); };
    for (const stream of [child.stdout, child.stderr]) { const sp = lineSplitter(); stream.setEncoding("utf8"); stream.on("data", (d) => sp.push(d).forEach(take)); stream.on("end", () => sp.flush().forEach(take)); }
    child.on("error", (e) => { j.log.push(String(e.message)); done(1); });
    child.on("close", (code, signal) => done(code ?? (signal ? 130 : 1)));
  });
}
function watch(j, s, e) {
  let t = null;
  if (e.kind === "month") { if (!e.ok && /archive_error|wayback_error_page/.test(e.reason || "")) { j.archiveHiccups = (j.archiveHiccups || []).concat(Date.now()).filter((x) => Date.now() - x < 120_000); if (j.archiveHiccups.length >= 3) t = trouble("archive unavailable"); } }
  else if (e.kind === "log" || e.kind === "warn") t = trouble(s.key === "ingest" && !/identity|anthropic|claude/i.test(e.text) ? `archive ${e.text}` : e.text);
  if (!t) return;
  if (s.soft) { if (!t.stop) j.notice = { ...t, at: Date.now() }; return; } // nothing in an optional stage halts the run
  if (t.stop && !j.halt && !j.stopping) { j.halt = t; const c = j.child; if (c) { try { process.kill(-c.pid, "SIGINT"); } catch { try { c.kill("SIGINT"); } catch {} } } }
  else if (!t.stop) j.notice = { ...t, at: Date.now() };
}
function onEvent(j, s, e) {
  if (e.kind === "month") { s.n = e.n; s.total = e.total; if (!e.reason || e.reason !== "no_capture") j.months.push({ m: e.m, ok: e.ok, cached: e.cached, reason: e.reason }); }
  else if (e.kind === "total") { if (e.total) s.total = e.total; }
  else if (e.kind === "reading") { s.n = e.n; s.total = e.total; }
  else if (e.kind === "look") { s.n += 1; j.looks[e.m] = { primary: e.primary, heading: e.heading, usd: e.usd }; j.spent.extract += e.usd || 0; }
  else if (e.kind === "eras") j.spent.detect = e.usd;
  if (e.kind === "log" || e.kind === "warn") { j.log.push(e.text); if (j.log.length > 40) j.log.splice(0, 20); }
  push(j);
}
async function readEras(host) {
  const e = await readJson(join(DATA, host, "eras.json")); if (!e || !Array.isArray(e.eras)) return null;
  return { n: e.eras.length, spans: e.eras.map((x) => ({ start: x.start, end: x.end, colour: (x.representative && x.representative.colors && (x.representative.colors.primary || x.representative.colors.accent)) || null, type: x.changeType || null,
    change: (x.changes || []).slice(0, 1).map((c) => ({ component: c.component, before: c.before, after: c.after }))[0] || null })) };
}
function stopJob(j) {
  if (!j || j.state !== "running") return false; j.stopping = true; const c = j.child; if (!c) return true;
  const sig = (s) => { try { process.kill(-c.pid, s); } catch { try { c.kill(s); } catch {} } };
  sig("SIGINT"); setTimeout(() => j.child === c && sig("SIGTERM"), 8000); setTimeout(() => j.child === c && sig("SIGKILL"), 15000); return true;
}

// a run the server was holding when it stopped cannot be picked up again: it shows as stopped, and go carries on from the cache
async function restore() {
  for (const h of (await fsp.readdir(DATA).catch(() => [])).filter(isHost)) {
    const v = await readJson(join(DATA, h, "web-run.json")); if (!v) continue;
    if (v.state === "running") { v.state = "stopped"; v.reason = "The local server stopped mid-run. Press go again to carry on where it left off."; v.endedAt = Date.now(); await fsp.writeFile(join(DATA, h, "web-run.json"), JSON.stringify(v)).catch(() => {}); }
    LAST.set(h, { ...v, _view: true });
  }
}
const stateOf = (host) => { const j = (JOB && JOB.host === host && JOB) || LAST.get(host); return j ? (j._view ? j : view(j)) : null; };

// ---------- the API ----------
function sameOrigin(req) {
  const o = req.headers.origin; if (!o) return true; // curl and the checks; browsers always send Origin on a POST
  return o === `http://${BIND}:${PORT}` || o === `http://localhost:${PORT}`;
}
// Reading /api/ can cost money too (quote, identity and founded ask Claude), so another website must not reach it: a browser says where
// a request comes from (Sec-Fetch-Site), and a foreign name pointed at this machine shows in Host. curl and the checks send no Sec-Fetch-Site.
function fromThisPage(req) {
  const site = req.headers["sec-fetch-site"];
  return [`${BIND}:${PORT}`, `localhost:${PORT}`].includes(req.headers.host) && (!site || site === "same-origin" || site === "none") && sameOrigin(req);
}
function body(req) { return new Promise((ok) => { let b = ""; req.on("data", (d) => { b += d; if (b.length > 1e5) req.destroy(); }); req.on("end", () => { try { ok(JSON.parse(b || "{}")); } catch { ok(null); } }); }); }
async function api(req, res, url) {
  const parts = url.pathname.split("/").filter(Boolean); // api, ...
  if (req.method === "GET" && parts[1] === "status") return send(res, 200, { job: JOB ? view(JOB) : null, lock: await lockHolder() });
  if (req.method === "GET" && parts[1] === "pages") {
    const host = normHost(url.searchParams.get("host")); if (!isHost(host)) return send(res, 400, { error: "That does not look like a website." });
    const r = await runPages(host);
    if (!r.pages) return send(res, 502, { host, error: r.error });
    const f = r.pages;
    return send(res, 200, { host, archived: f.archived, partial: !!f.partial, basis: f.basis, homepages: f.homepages, elsewhere: (f.elsewhere || []).map((e) => e.host),
      pages: (f.suggested || []).map((x) => ({ key: x.key, path: x.path, label: x.label, kind: x.kind, months: x.months, firstSeen: x.firstSeen, lastSeen: x.lastSeen })) });
  }
  if (req.method === "GET" && parts[1] === "founded") {
    const host = normHost(url.searchParams.get("host")), first = url.searchParams.get("first"); if (!isHost(host)) return send(res, 400, { error: "That does not look like a website." });
    const r = await runFounded(host, MONTH.test(first || "") ? first : undefined);
    if (!r.founded) return send(res, 502, { host, error: r.error, trouble: r.trouble ? { ...r.trouble, stop: false } : null });
    return send(res, 200, { host, founded: r.founded });
  }
  if (req.method === "GET" && parts[1] === "identity") {
    const host = normHost(url.searchParams.get("host")); if (!isHost(host)) return send(res, 400, { error: "That does not look like a website." });
    const pl = await runPlan(host, WITH_IDENTITY);
    if (!pl.plan) return send(res, 502, { host, error: pl.error, trouble: pl.trouble || null });
    return send(res, 200, { host, identity: pl.plan.identity || null, from: pl.plan.from, troubles: pl.notes });
  }
  // "Stop the search" on the quote: ends the web search and Claude's reading for this site, if they are still going. Never while the
  // site is being bound: a run starts the same reading for itself.
  if (req.method === "POST" && parts[1] === "quote" && parts[2] === "stop") {
    if (!sameOrigin(req) || !/^application\/json/.test(req.headers["content-type"] || "")) return send(res, 403, { error: "forbidden" });
    const b = await body(req), host = normHost(b && b.host); if (!isHost(host)) return send(res, 400, { error: "That does not look like a website." });
    const kids = JOB && JOB.host === host ? [] : [...(LOOKUPS.get(host) || [])]; for (const c of kids) c.kill("SIGTERM");
    return send(res, 200, { host, stopped: kids.length });
  }
  if (req.method === "GET" && parts[1] === "quote") {
    const host = normHost(url.searchParams.get("host")); if (!isHost(host)) return send(res, 400, { error: "That does not look like a website." });
    const [pl, facts, r, cl] = await Promise.all([runPlan(host), brandFacts(host), rates(), claudeCheck()]);
    if (pl.code === 2 || (pl.plan && pl.plan.archived === false)) return send(res, 200, { host, archived: false, plan: pl.plan, live: pl.plan && pl.plan.live, job: stateOf(host) });
    if (!pl.plan) return send(res, 502, { host, error: pl.error, trouble: pl.trouble || null });
    const troubles = [...(cl ? [cl] : []), ...pl.notes.filter((n) => !cl || n.kind !== cl.kind)];
    const again = await brandFacts(host); // plan has just written history.json for a first look
    // Claude's reading when it is already on disk (the identity schema plan itself accepts); otherwise the page asks /api/identity
    const known = await readJson(join(DATA, host, "identity.json")), identity = known && known.lastSeen && known.ownerChangeEvidence ? known : null;
    const fj = await readJson(join(DATA, host, "founded.json")), founded = fj && fj.at ? fj : null; // the web's answer, when already searched
    return send(res, 200, { host, archived: true, plan: pl.plan, identity, identityPending: !identity, founded, ...(again.captureMonths.length ? again : facts), rates: r, job: stateOf(host), busy: JOB && JOB.host !== host ? JOB.host : null, troubles });
  }
  if (parts[1] === "run" && parts[2]) {
    const host = normHost(parts[2]); if (!isHost(host)) return send(res, 400, { error: "bad host" });
    if (req.method === "GET" && parts[3] === "events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      const s = stateOf(host); res.write(`data: ${JSON.stringify(s || { host, state: "none" })}\n\n`);
      if (!SUBS.has(host)) SUBS.set(host, new Set()); SUBS.get(host).add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
      req.on("close", () => { clearInterval(ping); SUBS.get(host).delete(res); }); return;
    }
    if (req.method === "POST" && parts[3] === "stop") { if (!sameOrigin(req)) return send(res, 403, { error: "forbidden" }); return send(res, 200, { stopped: stopJob(JOB && JOB.host === host ? JOB : null) }); }
  }
  if (req.method === "POST" && parts[1] === "run" && !parts[2]) {
    if (!sameOrigin(req) || !/^application\/json/.test(req.headers["content-type"] || "")) return send(res, 403, { error: "forbidden" });
    const b = await body(req); if (!b) return send(res, 400, { error: "bad request" });
    const host = normHost(b.host), step = ["yearly", "quarterly", "monthly"].includes(b.step) ? b.step : "quarterly";
    const from = MONTH.test(b.from || "") ? b.from : undefined, to = MONTH.test(b.to || "") ? b.to : undefined;
    if (!isHost(host)) return send(res, 400, { error: "That does not look like a website." });
    // STARTING closes the gap while the checks below await: two presses a second apart both passed `if (JOB)` and started two runs
    if (JOB || STARTING) return send(res, 409, { error: `A run is going: ${JOB ? JOB.host : host}. One at a time.`, busy: JOB ? JOB.host : host });
    STARTING = true;
    try {
      const lock = await lockHolder(); if (lock) { const lh = normHost(String(lock.what || "").split(" ").pop()); return send(res, 409, { error: `Another run holds the archive: ${lock.what || "a brandlore command"}. One at a time.`, ...(isHost(lh) ? { busy: lh } : {}) }); }
      CLAUDE_OK = null; const cl = await claudeCheck(); if (cl && cl.stop) return send(res, 409, { error: `${cl.title}. ${cl.detail}`, trouble: cl });
      const j = await startJob({ host, step, from, to, timeline: !!b.timeline, resume: !!b.resume, pages: sitePages(b.pages), every: b.every === "step" ? "step" : "era" }); return send(res, 202, view(j));
    } finally { STARTING = false; }
  }
  if (parts[1] === "publish" && !parts[2]) {
    const post = req.method === "POST"; if (post && (!sameOrigin(req) || !/^application\/json/.test(req.headers["content-type"] || ""))) return send(res, 403, { error: "forbidden" });
    const b = post ? await body(req) : null, host = normHost(post ? b && b.host : url.searchParams.get("host")); if (!isHost(host)) return send(res, 400, { error: "That does not look like a website." });
    const rec = await published(DATA, host), going = PUB && PUB.host === host ? { state: PUB.state, step: PUB.step, error: PUB.error } : null;
    if (!post) return send(res, 200, { host, url: (rec && rec.url) || null, film: (rec && rec.film) || false, going, ...(url.searchParams.get("check") ? { vercel: await vercelState() } : {}) });
    if (PUB && PUB.state === "going") return send(res, 409, { error: `${PUB.host} is being published. One at a time.` });
    if (JOB || STARTING) return send(res, 409, { error: "A run is going. Publish when it has finished." }); // its build writes the files a publish packs
    if (!fs.existsSync(join(HERE, "b", `${host}.json`))) return send(res, 404, { error: `There is no book for ${host} here.` }); // a preset book has no data folder and publishes all the same
    const job = (PUB = { host, state: "going", step: "pack", error: null }), v = await vercelState(); if (v.state !== "ready") { PUB = null; return send(res, 409, { error: "Vercel is not signed in.", vercel: v }); }
    publishBook({ host, web: HERE, data: DATA, user: v.user, onStep: (s) => { job.step = s; } }).then(() => { job.state = "done"; }, (e) => { job.state = "failed"; job.error = e.plain ? e.message : "The book could not be published."; console.error(`publish ${host}: ${e.message}`); });
    return send(res, 202, { host, going: { state: job.state, step: job.step } });
  }
  if (req.method === "POST" && parts[1] === "delete" && !parts[2]) {
    if (!sameOrigin(req) || !/^application\/json/.test(req.headers["content-type"] || "")) return send(res, 403, { error: "forbidden" });
    const b = await body(req), host = normHost(b && b.host); if (!isHost(host)) return send(res, 400, { error: "That does not look like a website." });
    // not while anything runs: a run writes into these folders, and its build writes the whole shelf again
    if (PUB && PUB.state === "going") return send(res, 409, { error: `${PUB.host} is being published. Wait for it to finish, then delete.` });
    const lock = await lockHolder(); if (JOB || STARTING || lock) return send(res, 409, { error: `${JOB ? `${JOB.host} is being read` : "A run is going"}. Stop it or let it finish, then delete.` });
    STARTING = true; // and nothing starts while this goes
    try {
      const r = await removeBook({ host, data: DATA, web: HERE, work: resolve(process.env.BL_WORK || join(HERE, "work")) }).catch((e) => ({ error: e }));
      if (r && r.error) return send(res, 500, { error: `It could not be moved to the Trash, so nothing was deleted (${r.error.code || r.error.message}).` });
      if (!r) return send(res, 404, { error: `There is no book for ${host} here.` });
      LAST.delete(host); FOUND.delete(host); RATES = null; for (const k of [...PLANS.keys()]) if (k.startsWith(`${host} `)) PLANS.delete(k);
      return send(res, 200, r);
    } finally { STARTING = false; }
  }
  if (req.method === "GET" && parts[1] === "shot" && parts[2] && parts[3]) {
    const host = normHost(parts[2]), m = parts[3].replace(/\.png$/, ""); if (!isHost(host) || !MONTH.test(m)) return send(res, 400, { error: "bad shot" });
    const f = join(DATA, host, "snapshots", m, "hero.png"), st = await fsp.stat(f).catch(() => null); if (!st) return send(res, 404, { error: "not read yet" });
    res.writeHead(200, { "content-type": "image/png", "content-length": st.size, "cache-control": "max-age=3600" }); return fs.createReadStream(f).pipe(res);
  }
  return send(res, 404, { error: "no such endpoint" });
}

const server = http.createServer((req, res) => {
  let url; try { url = new URL(`http://${BIND}:${PORT}${req.url}`); } catch { return send(res, 400, "bad address", "text/plain"); } // "//" once stopped the server
  if (url.pathname.startsWith("/api/") && !fromThisPage(req)) return send(res, 403, { error: "forbidden" });
  if (url.pathname.startsWith("/api/") && url.pathname !== "/api/status") { const t0 = Date.now(); res.on("finish", () => console.log(`${new Date().toTimeString().slice(0, 8)} ${req.method} ${url.pathname}${url.search} ${res.statusCode} ${Date.now() - t0}ms`)); }
  const go = url.pathname.startsWith("/api/") ? api(req, res, url) : req.method === "GET" || req.method === "HEAD" ? serveStatic(req, res, url) : Promise.resolve(send(res, 405, "method not allowed", "text/plain"));
  go.catch((e) => { if (!res.headersSent) send(res, 500, { error: String(e && e.message || e) }); else res.end(); });
});
await restore();
// the browser that opens old pages comes by itself on the first start; with no connection the shelf still opens (the checks' stand-in needs none)
if (!process.env.BL_CLI) await import(join(ROOT, "packages/core/bin/browser.js")).then((m) => m.ensureBrowser(console.log)).catch(() => {});
const FIRST = PORT, badPort = () => { console.error(`Port ${ASKED} cannot be used. Pick a number from 1024 to 65535: PORT=4200 npm run brandlore`); process.exit(1); };
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) badPort();
server.on("error", (e) => {
  if (e.code === "EADDRINUSE" && !ASKED && PORT < FIRST + 20) { PORT++; return server.listen(PORT, BIND); }
  if (e.code === "EACCES") badPort();
  console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is already in use by another program. Start Brand Lore on another one: PORT=${PORT + 1} npm run brandlore`
    : `Brand Lore could not start: ${e.message}`);
  process.exit(1);
});
server.on("listening", () => console.log(`${PORT !== FIRST ? `Port ${FIRST} is already in use, so Brand Lore moved to ${PORT}.\n` : ""}Brand Lore on http://${BIND}:${PORT}  (local runner on; data in ${DATA})`));
// the preset books go on the shelf before the page can ask for it (runner/presets.mjs); a problem there never stops the start
await seedPresets({ web: HERE, data: DATA }).catch((e) => console.error(`The preset books could not be put on the shelf: ${e.message}`));
server.listen(PORT, BIND);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { if (JOB) stopJob(JOB); setTimeout(() => process.exit(0), JOB ? 1500 : 0); });
