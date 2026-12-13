// The stages of a run from the browser, in the documented order (the brandlore-cli skill): read the archive, extract each
// look, find the eras, write the lore and the events, optionally the company's story (then the lore again), then bind the book (the full
// build: a one-host build rewrites the shelf with that host alone). Each stage is a command; exit codes follow the CLI (0 done, 1 failed,
// 2 not archived, 3 partial and retryable). A partial stage carries on: the next stages work with what was read.

export function stagesFor({ host, step = "quarterly", from, to, timeline = false, pages = [], every = "era" }) {
  const url = `https://${host}`, range = [...(step ? ["--step", step] : []), ...(from ? ["--from", from] : []), ...(to ? ["--to", to] : [])];
  return [
    // --retry-gaps: carrying on after a slow archive day tries the months that would not load again (a fresh run has none)
    { key: "ingest", label: "Reading the archive", cli: ["ingest", url, ...range, "--retry-gaps"] },
    // the same window and step as ingest: without them extract read quarterly and skipped most of a monthly run's homepages
    // (2026-12-10: 5 read, 2 extracted)
    { key: "extract", label: "Extracting each look", cli: ["extract", url, ...range] },
    { key: "detect", label: "Finding the eras", cli: ["detect", url] },
    // opt-in: more of the site. The picked pages are read once per era, so this comes after the eras are known. Soft: whatever
    // happens here, the book is still bound (with fewer extra pages, or none); extract and detect never see these readings
    ...(pages.length ? [{ key: "site", label: "Reading more of the site", soft: true, cli: ["pages", url, "--read", pages.join(","), ...(every === "step" ? ["--every", "step"] : []), "--retry-gaps"] }] : []),
    { key: "history", label: "Gathering the facts", cli: ["history", url] },
    { key: "events", label: "Reading the company's pages", cli: ["events", url] },
    ...(timeline ? [{ key: "timeline", label: "The company's story", cli: ["timeline", url] }, { key: "history2", label: "Gathering the facts again", cli: ["history", url] }] : []),
    // the story is written last, from every fact gathered (the company's story included when it ran)
    { key: "lore", label: "Writing the lore", cli: ["lore", url] },
    { key: "build", label: "Binding the book", build: true },
  ];
}

/** Whether a stage's exit stops the run. 3 (partial) carries on; the build must succeed. */
export function stops(stage, code) { if (code === 0 || stage.soft) return false; if (stage.build) return true; return code !== 3; }

/** The pages a run may be asked to read: keys or paths, no commas or spaces (they go to the command line as one list), six at most. */
export const MAX_SITE_PAGES = 6;
export function sitePages(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) { const v = String(x || "").trim(); if (v.length <= 200 && /^(?:[a-z0-9_][a-z0-9_-]*|\/[^\s,]*)$/.test(v) && !out.includes(v)) out.push(v); }
  return out.slice(0, MAX_SITE_PAGES);
}

/** Plain words for a stopping exit, for the run screen. */
export function exitReason(stage, code, last, read) {
  if (code === 2) return "The Wayback Machine has no captures of this site.";
  if (code === 130 || code === null) return "Stopped. Run it again to carry on where it left off.";
  if (stage.build) return "The book could not be bound (the build failed).";
  if (stage.key === "ingest" && read === 0) return "None of the homepages the archive holds would load: the Wayback Machine is too slow right now. Carry on in a while to try them again.";
  if (last && /^brandlore \w+ /.test(last)) last = ""; // the command's own echo says nothing about why
  return `${stage.label} failed${last ? `: ${last}` : "."}`;
}

/** The parse key for a stage's lines (history2 reads like history). */
export const parseKey = (stage) => stage.key.replace(/\d+$/, "");

/** The bare host from whatever was typed, the page's own rule (index.html normHost), and whether it looks like a site. */
export function normHost(t) {
  return String(t || "").trim().toLowerCase().replace(/\s+/g, "").replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^\/\//, "")
    .split(/[/?#]/)[0].replace(/^[^@]*@/, "").replace(/:\d+$/, "").replace(/\.+$/, "").replace(/^(www\d*|m)\.(?=[^.]+\.)/, "");
}
export const isHost = (h) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) && h.length <= 253;
