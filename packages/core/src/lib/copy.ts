/**
 * User-facing copy shared by the core and the web: one plain line per gap reason and the date formats. Every gap
 * line names who failed, the archive or the site, so a missing month never reads as the brand's own doing.
 */
import type { BrokenReason } from "../ingest/types.js";

export const GAP_LINES: Record<BrokenReason, string> = {
  no_capture: "The archive holds no capture of the site this month.",
  archive_error: "The archive did not answer when this month was fetched; a rerun tries again.",
  precheck: "The archive's copy of the page failed a basic check: an error or challenge page, or an almost empty body.",
  nav_error: "The archive's copy of the page would not load in a browser.",
  redirect_loop: "The archive's copy of the site redirects in a loop.",
  redirect_offsite: "The site redirected the archive to another domain this month.",
  redirect_unarchived: "The site redirected to a page the archive never captured.",
  redirect_drift: "The archive played back a capture from a different month.",
  bot_wall: "The site showed the archive's crawler a bot check instead of the page.",
  http_error: "The site answered the archive's crawler with an error.",
  wayback_error_page: "The archive showed its own error page instead of the site.",
  blank_page: "The archive's copy of the page rendered blank.",
  error_page: "The site showed an error page when the archive captured it.",
  missing_css: "The archive lost the site's stylesheets for this capture.",
  unstyled: "The archive's copy of the page rendered without its styling.",
};

/** The plain line for a gap reason; an unknown reason (a newer cache) gets a neutral line rather than nothing. */
export function gapLine(reason: string | undefined): string {
  return reason && reason in GAP_LINES ? GAP_LINES[reason as BrokenReason] : "The archive holds no readable copy of the site this month.";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "16 Jul 2014" from a 14-digit archive timestamp (UTC), a YYYY-MM-DD date or a Date. */
export function formatDay(when: string | Date): string {
  const d = typeof when === "string" ? parseDay(when) : when;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "Jul 2014" from YYYY-MM. */
export function formatMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

function parseDay(s: string): Date {
  if (/^\d{8,14}$/.test(s)) return new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8))));
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  throw new Error(`not a date: ${s}`);
}
