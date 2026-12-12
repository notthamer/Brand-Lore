// Type specimens for every era: the heading typeface the era's plate homepage loaded, fetched from that month's archived copy and set
// in a specimen card (Aa, the alphabet, the era's own headline, its weights), saved as an image under work/atlas/specimens/<host>/.
// The font bytes are only held in memory to draw the card; no font file is ever written or published (README). Eras that already
// have a specimen keep it. Run: node packages/web/proto/build/specimens.mjs [host ...]   (then npm run proto:build)
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
setDefaultAutoSelectFamilyAttemptTimeout(2000); // the archive's IPv4 connect is slower than Node's 250 ms default (DECISIONS 2026-12-10)

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url)), DATA = process.env.BL_DATA || join(ROOT, "data");
const WORK = process.env.BL_WORK || join(ROOT, "packages/web/proto/work"), SPEC = join(WORK, "atlas", "specimens"), MANIFEST = join(SPEC, "manifest.json");
const { chromium } = createRequire(join(ROOT, "package.json"))("playwright");
const json = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAGIC = (b) => { const s = b.subarray(0, 4).toString("latin1"); return s === "wOF2" || s === "wOFF" || s === "OTTO" || s === "true" || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0); };
const FORMAT = (b) => ({ wOF2: "woff2", wOFF: "woff", OTTO: "opentype" }[b.subarray(0, 4).toString("latin1")] || "truetype");
const nice = (f) => { let x = String(f || "").split(",")[0].replace(/["']/g, "").replace(/^_+/, "").replace(/[-_ ][0-9a-f]{5,}$/i, "").replace(/[-_ ](var|variable|vf)$/i, "").replace(/ ?(SSm A|SSm|ScreenSmart)$/, "").replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim(); if (x && x === x.toLowerCase()) x = x.replace(/\b\w/g, (c) => c.toUpperCase()); return x.charAt(0).toUpperCase() + x.slice(1); };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function fetchFont(url, ts) {
  const live = url.replace(/^https?:\/\/web\.archive\.org\/web\/\d+[a-z_]*\//, "");
  if (!/^https?:\/\//.test(live)) return { why: "no absolute font URL" };
  const archived = `https://web.archive.org/web/${ts}id_/${live}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60_000);
      const res = await fetch(archived, { signal: ctl.signal }).finally(() => clearTimeout(timer));
      if (res.status === 429) { await sleep(30_000); continue; }
      if (!res.ok) return { why: `archive ${res.status}` };
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!MAGIC(bytes)) return { why: "the archive returned something that is not a font" };
      return { bytes, live };
    } catch (e) { if (attempt) return { why: `fetch failed: ${String(e.message || e).slice(0, 80)}` }; await sleep(2000); }
  }
  return { why: "archive refused" };
}

function card({ host, start, plate, fam, face, headline, bytes }) {
  const w = (face.weights && face.weights.length ? face.weights : [400]).slice(0, 8), fmt = FORMAT(bytes), range = face.variable && w.length > 1 ? `${Math.min(...w)} ${Math.max(...w)}` : "100 900";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: "Specimen"; src: url(data:font/${fmt};base64,${bytes.toString("base64")}) format("${fmt}"); font-weight: ${range}; }
body { margin: 0; background: #fff; } .card { width: 860px; padding: 34px 40px 36px; box-sizing: border-box; background: #fff; color: #111; font-family: "Specimen", sans-serif; }
.meta { font: 13px ui-monospace, Menlo, monospace; color: #8a8a8a; } .aa { font-size: 150px; line-height: 1; margin: 18px 0 6px; font-weight: ${face.headWeight || 600}; }
.name { font-size: 28px; font-weight: 600; } .sub { font: 12px ui-monospace, Menlo, monospace; color: #8a8a8a; margin: 6px 0 26px; }
.abc { font-size: 30px; line-height: 1.3; } .hl { font-size: 38px; line-height: 1.15; font-weight: ${face.headWeight || 600}; margin: 26px 0 4px; } .hlc { font: 11px ui-monospace, Menlo, monospace; color: #9a9a9a; }
.w { display: flex; align-items: baseline; gap: 22px; margin-top: 28px; font-size: 26px; } .w small { font: 11px ui-monospace, Menlo, monospace; color: #9a9a9a; letter-spacing: .1em; }
</style></head><body><div class="card" id="card">
<div class="meta">${esc(host)} · era from ${esc(start)} (plate ${esc(plate)}) · heading</div>
<div class="aa">Aa</div><div class="name">${esc(fam)}</div>
<div class="sub">${esc([face.classification && face.classification.replace(/-/g, " "), face.foundry && face.foundry !== "unknown" ? `by ${face.foundry}` : null, face.variable ? "variable" : null].filter(Boolean).join(" · "))}</div>
<div class="abc">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz 0123456789</div>
${headline ? `<div class="hl">${esc(headline)}</div><div class="hlc">the homepage headline, ${esc(plate)}</div>` : ""}
<div class="w"><small>WEIGHT</small>${w.map((x) => `<span style="font-weight:${x}">${x}</span>`).join("")}</div>
</div></body></html>`;
}

const manifest = json(MANIFEST) || {}, only = process.argv.slice(2);
const hosts = readdirSync(DATA).filter((h) => existsSync(join(DATA, h, "brand-history.json")) && (!only.length || only.includes(h)));
const browser = await chromium.launch(); let made = 0, kept = 0, missed = 0;
for (const host of hosts) {
  const h = json(join(DATA, host, "brand-history.json")), copy = json(join(DATA, host, "brand-history", "copy.json")) || { months: [] }; manifest[host] ||= {};
  for (const e of h.eras || []) {
    if ((manifest[host][e.start] || []).some((f) => f.status === "ok" && f.image && existsSync(join(WORK, "atlas", f.image)))) { kept++; continue; }
    const plate = e.plateMonth || e.start, ex = json(join(DATA, host, "extract", "brandlore", `${plate}.json`)), meta = json(join(DATA, host, "snapshots", plate, "meta.json"));
    const faces = (ex && ex.brand && ex.brand.type && ex.brand.type.typography && ex.brand.type.typography.faces) || [];
    const face = faces.find((f) => (f.roles || []).includes("heading") && f.classification !== "mono" && f.foundry !== "system") || faces.find((f) => f.classification !== "mono" && f.foundry !== "system");
    const rec = (status, extra) => { manifest[host][e.start] = [{ role: "heading", family: face ? face.family : null, key: face ? face.key : null, foundry: face ? face.foundry : null, classification: face ? face.classification : null, status, ...extra }]; };
    if (!face || !face.file) { rec("not_stored", { reason: face ? "the face has no font file on record (system or blocked)" : "no heading face measured", image: null }); missed++; continue; }
    const ts = meta && meta.picked && meta.picked.timestamp; if (!ts) { rec("not_stored", { reason: "no capture timestamp", image: null }); missed++; continue; }
    const got = await fetchFont(face.file, ts); await sleep(1000); // one archive request a second (docs/archive-pacing.md)
    if (!got.bytes) { rec("fetch_failed", { reason: got.why, image: null, fontUrl: face.file }); missed++; console.log(`  ${host} ${e.start} ${nice(face.family)}: ${got.why}`); continue; }
    const fam = nice(face.family), headline = (copy.months.find((m) => m.month === plate) || {}).headline || (e.titleDraft && e.titleDraft.text) || "";
    const headWeight = ex.brand.type.heading && +ex.brand.type.heading.weight || 600;
    const page = await browser.newPage({ deviceScaleFactor: 2 }); await page.setContent(card({ host, start: e.start, plate, fam, face: { ...face, headWeight }, headline: headline.replace(/[​-‍﻿]/g, "").replace(/\s+/g, " ").trim().slice(0, 60), bytes: got.bytes }));
    await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150);
    const file = `specimens/${host}/${e.start}-${(face.key || fam).toLowerCase().replace(/[^a-z0-9]+/g, "")}.png`; mkdirSync(join(WORK, "atlas", "specimens", host), { recursive: true });
    await page.locator("#card").screenshot({ path: join(WORK, "atlas", file) }); await page.close();
    rec("ok", { image: file, source: "archive", fontUrl: got.live, weight: headWeight }); made++; console.log(`  ${host} ${e.start} ${fam}: ok`);
  }
}
await browser.close(); mkdirSync(SPEC, { recursive: true }); writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
console.log(`specimens: ${made} made, ${kept} kept, ${missed} without a font file`);
