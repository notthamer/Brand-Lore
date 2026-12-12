/**
 * The brand's name, or null. The identity step's model can answer a placeholder when the pages carry no clear name ("unknown",
 * town.com 2026-12-10; "Unidentified", paper.design 2026-12-11, when the archive was throttling and every title it saw read
 * "429 Too Many Requests"), and a book must never be called that. A placeholder or an error page's title counts as no name;
 * the web search's name (founded.json) stands in for it, and after that the domain's own word.
 */
const PLACEHOLDER = /^(un(?:known|identified|named|titled|specified|determined|available|clear)|anonymous|n\/?a|none|null|undefined|not (?:found|available|known|identified|specified|applicable|sure)|no (?:name|brand|title|data|info(?:rmation)?)|(?:the )?(?:brand|company|website|web ?site|home ?page|home|index|domain|placeholder|example|test|untitled)|tbd|tba|-+|\?+|\.+)$/i;
/** The title of an error, throttle or challenge page, with or without its status code: never a brand. */
const ERROR_TITLE = /^(?:(?:error|http)\s*)?(?:[1-5]\d{2}\s*[-:.–]?\s*)?(?:too many requests|access denied|forbidden|(?:page |file )?not found|service (?:temporarily )?unavailable|bad gateway|gateway time-?out|internal server error|(?:an )?error(?: occurred)?|just a moment\.*|attention required!?(?:\s*\|.*)?|rate limit(?:ed| exceeded)?|request blocked|unauthori[sz]ed|site (?:not found|can.?t be reached)|coming soon|under construction|domain (?:is )?for sale|parked(?: domain)?)\.?$/i;

export const isErrorTitle = (title: string | null | undefined): boolean => ERROR_TITLE.test((title ?? "").replace(/\s+/g, " ").trim());

export function realBrandName(name: string | null | undefined): string | null {
  const n = (name ?? "").replace(/\s+/g, " ").trim();
  return n && !PLACEHOLDER.test(n) && !ERROR_TITLE.test(n) ? n : null;
}

/** The domain's own word as a name of last resort: "paper.design" -> "Paper", "my-shop.co.uk" -> "My Shop". Never empty. */
export function nameFromHost(host: string): string {
  const word = host.toLowerCase().replace(/^www\./, "").split(".")[0].replace(/[-_]+/g, " ").trim() || host;
  return word.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** The identity's name when it is a real one, else the founded search's, else (given a host) the domain's own word, else null. */
export function brandNameOf(identityName: string | null | undefined, foundedName: string | null | undefined): string | null;
export function brandNameOf(identityName: string | null | undefined, foundedName: string | null | undefined, host: string): string;
export function brandNameOf(identityName: string | null | undefined, foundedName: string | null | undefined, host?: string): string | null {
  return realBrandName(identityName) ?? realBrandName(foundedName) ?? (host ? nameFromHost(host) : null);
}
