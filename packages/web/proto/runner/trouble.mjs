// What went wrong, in plain words, from the CLI's own lines. The CLI already sorts a model error into auth, quota and transient
// (packages/core/src/detect/confirm.ts classifyApiError) and prints it; this reads those lines, and the archive's and this machine's, so
// the quote and the live run can say who is at fault (Claude's account, the Wayback Machine, this Mac) and what to do.
//
// stop: the run cannot go on until someone acts (a key, credit, a limit, a browser, disk); press go again after. Otherwise the problem
// passes on its own (busy, slow) and the run waits or the quote still works.

const CLAUDE = /anthropic|claude|identity|style pass|restyle|\bstyle\b|confirm|voice|vision|timeline|rate_limit_error|overloaded/i;
const ARCHIVE = /\bCDX\b|archive|wayback|web\.archive\.org|availability|snapshot|capture/i;

const KINDS = {
  claude_key: { who: "claude", stop: true, title: "Claude needs an API key",
    detail: "No working ANTHROPIC_API_KEY was found. Put one in .env at the project root and save it, then press Check again." },
  claude_key_bad: { who: "claude", stop: true, title: "Claude did not accept the API key",
    detail: "The ANTHROPIC_API_KEY in .env was refused. Check it at console.anthropic.com, correct .env and save it, then press Check again." },
  claude_credit: { who: "claude", stop: true, title: "Claude is out of credit",
    detail: "The Anthropic account has no credit left, so Claude cannot read this brand's design. Add credit at console.anthropic.com (Billing), then press go: nothing read so far is lost." },
  claude_limit: { who: "claude", stop: true, title: "Claude has hit its spending limit",
    detail: "The Anthropic account reached its usage limit. Raise it at console.anthropic.com (Limits) or wait for it to reset, then press go: nothing read so far is lost." },
  claude_busy: { who: "claude", stop: false, title: "Claude is busy",
    detail: "Too many requests or an overloaded model right now. It usually passes in a minute; press go to carry on." },
  archive_slow: { who: "archive", stop: false, title: "The Wayback Machine is not answering",
    detail: "The archive is often slow or down for a while. Try again in a few minutes, or try another brand." },
  archive_limited: { who: "archive", stop: false, title: "The Wayback Machine asked us to slow down",
    detail: "The archive is refusing requests for a moment. Wait a few minutes and press go; the run carries on from what was read." },
  archive_empty: { who: "archive", stop: true, title: "No homepage could be read",
    detail: "The archive lists captures in this window but gave none back as a readable page. Try a wider window, another step, or another brand." },
  archive_one: { who: "archive", stop: false, title: "Only one homepage could be read",
    detail: "A book compares at least two looks. Go back to the quote and read every month, or, if the archive was refusing requests, wait a few minutes and carry on." },
  offline: { who: "mac", stop: false, title: "This Mac looks offline",
    detail: "Neither the archive nor Claude could be reached. Check the connection, then press go." },
  browser: { who: "mac", stop: true, title: "The browser that opens old pages is missing",
    detail: "Stop Brand Lore with Control-C and start it again with npm run brandlore: it downloads the browser by itself. Then press go." },
  disk: { who: "mac", stop: true, title: "The disk is full",
    detail: "There is no room to save the homepages. Free some space, then press go." },
};

/** One line (or several joined) to a trouble, or null when the text names no known problem. */
export function trouble(text) {
  const t = String(text || ""); if (!t.trim()) return null;
  const k = kindOf(t); return k ? { kind: k, ...KINDS[k] } : null;
}

function kindOf(t) {
  if (/ENOSPC|no space left/i.test(t)) return "disk";
  if (/install-browser|Executable doesn't exist|browserType\.launch|Failed to launch the browser|chrom(e|ium)[^\n]*not (found|installed)/i.test(t)) return "browser";
  if (/could not resolve authentication method|ANTHROPIC_API_KEY[^\n]*(missing|not set|unset|empty)|apiKey or authToken/i.test(t)) return "claude_key";
  const claude = CLAUDE.test(t) || /\((auth|quota|transient)\)/.test(t);
  if (claude && (/\(auth\)|authentication_error|invalid x-api-key|\b401\b|permission_error|\b403\b/i.test(t))) return "claude_key_bad";
  if (/credit balance|insufficient (funds|credit)|purchase credits|\b402\b|billing/i.test(t)) return "claude_credit";
  if (/usage limit|spend(ing)? limit|regain access/i.test(t) || (claude && /\(quota\)|quota/i.test(t))) return "claude_limit";
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|ENETUNREACH|ENETDOWN|network is unreachable/i.test(t)) return "offline";
  if (/rate_limit_error|overloaded/i.test(t) || (claude && !ARCHIVE.test(t) && (/\(transient\)|\b(429|529|5\d\d)\b|timed? ?out|ECONNRESET|socket hang up|fetch failed/i.test(t)))) return "claude_busy";
  if (ARCHIVE.test(t) && /\b429\b|too many requests|rate.?limit/i.test(t)) return "archive_limited";
  if (ARCHIVE.test(t) && /\b5\d\d\b|network|timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|socket hang up|fetch failed|unavailable|aborted/i.test(t)) return "archive_slow";
  return null;
}

/** The most telling trouble in a run of lines: a stopping one first, else the last one found. */
export function worst(lines) {
  let last = null;
  for (const l of lines || []) { const x = trouble(l); if (!x) continue; if (x.stop) return x; last = x; }
  return last;
}

export const troubleKinds = Object.keys(KINDS);

/** A trouble by its kind (the runner's own findings, such as an ingest that read nothing). */
export const troubleOf = (kind) => (KINDS[kind] ? { kind, ...KINDS[kind] } : null);
