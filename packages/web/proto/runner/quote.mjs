// The quote before a run: which homepages a window and a step read, how long it takes and what it costs, as a low–high range.
// Pure: the server (serve.mjs) gathers the rates from this machine's own past runs, the page recounts as the window moves.
// The months follow the CLI exactly (packages/core/src/ingest/months.ts expandRange): calendar-aligned steps, and only
// months the archive holds a capture for are read.

export const STEP_MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };

/** Every month from..to (YYYY-MM), calendar-aligned to the step: quarterly keeps Jan, Apr, Jul, Oct; yearly keeps Jan. */
export function expandRange(from, to, step = "monthly") {
  const [fy, fm] = from.split("-").map(Number), [ty, tm] = to.split("-").map(Number), every = STEP_MONTHS[step] || 1, out = [];
  for (let i = fy * 12 + fm - 1; i <= ty * 12 + tm - 1; i++) { const y = Math.floor(i / 12), m = (i % 12) + 1; if ((m - 1) % every === 0) out.push(`${y}-${String(m).padStart(2, "0")}`); }
  return out;
}

const median = (xs) => { const s = xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b); if (!s.length) return null; const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };

/** What this machine's past runs say a month costs. Defaults are the 13 brands of 2026-12. */
export const DEFAULT_RATES = { ingestSec: 45, extractSec: 25, lookUsd: 0.0143, changesPerMonth: 0.12, changeUsd: 0.025, eraUsd: 0.0003, detectSecPerChange: 5, buildSec: 150, timelineUsd: [0.33, 1.0], timelineSec: 90, loreUsd: [0.01, 0.05], loreSec: 20 };

/**
 * Rates from past runs: ingest wall time per homepage read (ingest.json durationMs / ok), extract seconds and dollars per
 * look (ledger.json brandlore), and era changes per homepage (eras.json). Missing evidence keeps the default.
 */
export function ratesFrom({ ingests = [], ledgers = [], eras = [], buildSec } = {}) {
  const r = { ...DEFAULT_RATES };
  const ing = median(ingests.map((x) => (x.ok ? x.durationMs / 1000 / x.ok : NaN))); if (ing) r.ingestSec = ing;
  const runs = ledgers.reduce((a, l) => a + (l.runs || 0), 0), usd = ledgers.reduce((a, l) => a + (l.usd || 0), 0);
  if (runs >= 10 && usd > 0) r.lookUsd = usd / runs;
  const ex = median(ledgers.flatMap((l) => l.msSamples || []).map((ms) => ms / 1000)); if (ex) r.extractSec = ex;
  const ch = eras.filter((e) => e.read > 0).map((e) => Math.max(0, e.eras - 1) / e.read); if (ch.length >= 3) r.changesPerMonth = median(ch.map((x) => x || 1e-9)) || r.changesPerMonth;
  if (Number.isFinite(buildSec) && buildSec > 0) r.buildSec = buildSec;
  return r;
}

const span = (lo, hi) => ({ low: lo, high: hi });
const add = (...xs) => xs.reduce((a, x) => ({ low: a.low + x.low, high: a.high + x.high }), { low: 0, high: 0 });

/**
 * The quote for one window. captureMonths: months the archive holds a capture for; read: months already read (free);
 * looked: months already extracted. Returns the homepages, the parts (each with seconds and dollars as a range) and the totals.
 */
export function quote({ captureMonths = [], read = [], looked = [], from, to, step = "quarterly", timeline = false, pages = 0, every = "era", eras = null, rates = DEFAULT_RATES }) {
  const caps = new Set(captureMonths), done = new Set(read), seen = new Set(looked);
  const picked = from && to && from <= to ? expandRange(from, to, step).filter((m) => caps.has(m)) : [];
  const toRead = picked.filter((m) => !done.has(m)), toLook = picked.filter((m) => !seen.has(m));
  const n = picked.length, changes = n > 1 ? Math.min(n - 1, Math.max(1, Math.round(n * rates.changesPerMonth))) : 0;
  const parts = [
    { key: "ingest", label: "Reading the archive", note: toRead.length < n ? `${n - toRead.length} already read` : "", sec: span(toRead.length * rates.ingestSec * 0.8, toRead.length * rates.ingestSec * 1.3), usd: span(0, 0) },
    // reuse skips a month whose page did not change, so the low end assumes a third of the looks are reused
    { key: "extract", label: "Each look extracted", note: "", sec: span(toLook.length * rates.extractSec * 0.6, toLook.length * rates.extractSec * 1.2), usd: span(toLook.length * rates.lookUsd * 0.67, toLook.length * rates.lookUsd) },
    { key: "detect", label: "Finding the eras", note: "", sec: span(changes * rates.detectSecPerChange * 0.5 + 5, changes * rates.detectSecPerChange * 1.5 + 15), usd: span(Math.max(0, changes - 1) * rates.changeUsd * 0.7 + (changes + 1) * rates.eraUsd, (changes + 2) * rates.changeUsd * 1.3 + (changes + 1) * rates.eraUsd) },
    { key: "lore", label: "Writing the lore", note: "every sentence checked", sec: span(rates.loreSec * 0.5, rates.loreSec * 2), usd: span(rates.loreUsd[0], rates.loreUsd[1]) },
    { key: "build", label: "Binding the book", note: "", sec: span(rates.buildSec * 0.6, rates.buildSec * 1.5), usd: span(0, 0) },
  ];
  if (timeline) parts.splice(3, 0, { key: "timeline", label: "The company's story", note: "web search, capped", sec: span(rates.timelineSec * 0.6, rates.timelineSec * 1.6), usd: span(rates.timelineUsd[0], rates.timelineUsd[1]) });
  // more of the site (opt-in): each picked page is read once per era (or per homepage), at the homepage's own pace and a little
  // slower (measured 2026-12-14: 34 and 58 s a reading on two books). Free. The eras are a guess until they are found.
  if (pages > 0 && n) { const slots = every === "step" ? n : eras && eras > 0 ? eras : changes + 1, readings = pages * slots;
    parts.splice(3, 0, { key: "site", label: "More of the site", note: `${pages} page${pages === 1 ? "" : "s"}, ${every === "step" ? "each homepage" : "once per era"}`, sec: span(readings * rates.ingestSec * 0.7, readings * rates.ingestSec * 1.6), usd: span(0, 0) }); }
  const sec = add(...parts.map((p) => p.sec)), usd = add(...parts.map((p) => p.usd));
  return { homepages: n, toRead: toRead.length, toLook: toLook.length, changes, picked, parts, sec, usd };
}

/** "about 35–45 min", "about $0.55–0.75": rounded so a range never reads as false precision. */
export function fmtMinutes({ low, high }) { const a = Math.max(1, Math.round(low / 60)), b = Math.max(a, Math.round(high / 60)); if (b < 2) return "about a minute"; if (b >= 120) return `about ${(low / 3600).toFixed(1)}–${(high / 3600).toFixed(1)} h`; return a === b ? `about ${a} min` : `about ${a}–${b} min`; }
export function fmtUsd({ low, high }) { if (high < 0.005) return "free"; const f = (x) => (x < 0.1 ? x.toFixed(3) : x.toFixed(2)); return f(low) === f(high) ? `about $${f(high)}` : `about $${f(low)}–${f(high)}`; }
