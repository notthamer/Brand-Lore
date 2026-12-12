import { getDomain } from "tldts";

/** Normalise a user-supplied URL into the host we ask the archive for, and a folder-safe slug. */

/**
 * The registrable domain under the public suffix list (nintendo.co.jp, example.gob.mx, someone.github.io),
 * or the host itself when it has none (localhost, an IP). Private suffixes count so a site on a shared
 * host is its own apex. Replaces a hand-kept two-level TLD list that read ne.jp or gob.mx apexes as subdomains.
 */
export function registrableDomain(host: string): string {
  const h = host.trim().toLowerCase().replace(/\.$/, "");
  return getDomain(h, { allowPrivateDomains: true }) ?? h;
}

/** True for docs.example.com or app.example.co.uk; false for example.com, www.example.com, example.co.uk. */
export function isSubdomain(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return registrableDomain(h) !== h;
}

export function normaliseTarget(input: string): { url: string; host: string; slug: string } {
  const withScheme = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  const u = new URL(withScheme);
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const slug = host.replace(/[^a-z0-9.-]/g, "-");
  // Archive queries work best on the bare host with a trailing slash.
  return { url: `https://${host}/`, host, slug };
}

/**
 * True when both hosts share a registrable domain: www and locale or shop subdomains are the same brand,
 * another apex is not. A redirect from microsoft.com to www.microsoft.com/en-us/ is the site, stripe.dev is not.
 */
export function sameSite(targetHost: string, candidate: string): boolean {
  return registrableDomain(targetHost) === registrableDomain(candidate);
}
