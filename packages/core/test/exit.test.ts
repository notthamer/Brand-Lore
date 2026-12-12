import { describe, expect, it } from "vitest";
import { detectExitCode, EXIT, extractExitCode, formatFailure, ingestExitCode, StageError, withContext } from "../src/ingest/exit.js";

describe("exit codes (#11)", () => {
  const ingest = (o: Partial<Parameters<typeof ingestExitCode>[0]> = {}) => ingestExitCode({ archived: true, months: 40, ok: 38, retryable: [], ...o });
  it("ingest: 0 done, 3 with retryable months left, 1 with nothing usable, 2 not archived", () => {
    expect(ingest()).toBe(EXIT.ok);
    // A rerun where the fresh months all hit archive trouble is partial, though cached months are ok.
    expect(ingest({ retryable: ["2026-07", "2026-10"] })).toBe(EXIT.partial);
    expect(ingest({ ok: 0 })).toBe(EXIT.failed);
    expect(ingest({ archived: false, months: 0, ok: 0 })).toBe(EXIT.notArchived);
    expect(EXIT).toEqual({ ok: 0, failed: 1, notArchived: 2, partial: 3 });
  });
  it("extract: 3 with any failed or degraded month, 1 when every month it ran failed", () => {
    expect(extractExitCode({ ran: 40, failed: 0 })).toBe(EXIT.ok);
    expect(extractExitCode({ ran: 1, failed: 39 })).toBe(EXIT.partial);
    expect(extractExitCode({ ran: 0, failed: 3 })).toBe(EXIT.failed);
    expect(extractExitCode({ ran: 40, failed: 0, degraded: 40 })).toBe(EXIT.partial);
    expect(extractExitCode({ ran: 40, failed: 0, degraded: ["2019-04"] })).toBe(EXIT.partial);
    expect(extractExitCode({ ran: 40, failed: 0, degraded: 0 })).toBe(EXIT.ok);
    expect(extractExitCode({ ran: 0, failed: 0 })).toBe(EXIT.ok); // all cached or a dry run
  });
  it("detect: 3 for a partial file or failed confirmations, else 0", () => {
    expect(detectExitCode({ confirmation: { failed: 0 } })).toBe(EXIT.ok);
    expect(detectExitCode({ partial: true, confirmation: { failed: 0 } })).toBe(EXIT.partial);
    expect(detectExitCode({ confirmation: { failed: 2 } })).toBe(EXIT.partial);
  });
});

describe("error context (#11)", () => {
  it("names the stage, the brand and the month", () => {
    const err = new StageError("ingest", "https://www.stripe.com/", withContext("2019-04", new Error("archive unreachable: 5 failures in a row")));
    expect(formatFailure(err)).toBe("brandlore ingest stripe.com: 2019-04: archive unreachable: 5 failures in a row");
    expect(formatFailure(new StageError("eval", undefined, new Error("no labels")))).toBe("brandlore eval: no labels");
    expect(formatFailure(new Error("plain"))).toBe("plain");
  });
  it("prints every stack in the cause chain under BRANDLORE_DEBUG", () => {
    const root = new Error("ENOSPC: no space left on device");
    const out = formatFailure(new StageError("ingest", "stripe.com", withContext("2019-04", root)), true);
    expect(out.split("\n")[0]).toBe("brandlore ingest stripe.com: 2019-04: ENOSPC: no space left on device");
    expect(out).toContain("Error: 2019-04: ENOSPC");
    expect(out).toContain("Error: ENOSPC: no space left on device\n    at ");
  });
});
