# Archive pacing

What we measured about the Wayback Machine while rendering four brands (about 300 page loads, October 2026), and what the CLI does about it. There is no published rate limit; this is observed behaviour.

## Observations

| What | Measured |
| --- | --- |
| Page load through playback, one at a time | 15 to 25 s median; a 40-render quarterly run takes about 15 min |
| Bursts | about fifteen loads in quick succession and connections start being refused (`ECONNREFUSED`, `ECONNRESET`, occasional 429/503) |
| Steady one request per second to `web.archive.org` (CDX, raw HTML) | never refused |
| Two renders in flight | sometimes fine, sometimes a stall of minutes; one in flight with a 2 s gap is the reliable setting |
| IPv6 | fails outright from several networks; IPv4 works |
| Sleeping Mac | the run stalls until the lid opens, then the archive refuses the backlog |
| CDX for a whole decade in one call | fine; it is the page loads that cost |

## What the CLI does

- `util/pace.ts` keeps one token bucket per host: `web.archive.org` at most one request per second, renders at most one in flight with 2 s between page loads. The availability call to `archive.org` is a single request and is not paced.
- `setDefaultResultOrder("ipv4first")` at startup so DNS prefers IPv4.
- Retries: connection refused, reset, timeout, 429 and 503 retry with jittered backoff of 2, 4, 8, 16 s, in one place (`ingest/cdx.ts` for fetches, `ingest/render.ts` for page loads).
- Circuit breaker per run: five consecutive archive failures pause the run for 60 s; after three pauses it stops with a message. Every month is cached as it finishes, so the same command resumes where it stopped.
- One run per data directory: `data/.lock` holds the pid; a second `ingest` or `extract` refuses to start and prints the other run's pid, so two runs never share the throttle budget.
- Keep-awake: on macOS the CLI spawns `caffeinate -i -w <pid>` for the life of the run; no flag needed.

## Rules of thumb for users

- Default concurrency is 1. Raising it does not make the archive faster; the throttle is per IP.
- Quarterly first, then refine. Fifteen years quarterly is sixty renders, about 20 min. Monthly for the same window is 180 renders.
- If the run stops with "archive unreachable", wait ten minutes and rerun the same command.
