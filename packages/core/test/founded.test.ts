import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findFounded, startMonthOf, type FoundedAnswerT, type FoundedClient } from "../src/ingest/founded.js";

const answer = (o: Partial<FoundedAnswerT> = {}): FoundedAnswerT => ({ brand_name: "Canva", company_founded: "2012", brand_start: "2013-08", parent_company: null, earlier_homes: [], confidence: "high", reason: "press page", earlier_owner: false, sources: [{ title: "Press", url: "https://example.com" }], ...o });
const usage = (searches: number) => ({ input_tokens: 10_000, output_tokens: 500, server_tool_use: { web_search_requests: searches } });
function client(replies: unknown[]): FoundedClient & { calls: unknown[] } {
  const calls: unknown[] = [];
  return { calls, messages: { parse: async (body: unknown) => { calls.push(body); return replies.shift(); } } };
}

let dir = "";
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); dir = ""; });

describe("founded: when the brand began", () => {
  it("opens the window at the founding, a bare year as its January; the launch when the founding is unknown", () => {
    expect(startMonthOf({ company_founded: "2012", brand_start: "2013-08" })).toBe("2012-01");
    expect(startMonthOf({ company_founded: "2025-10", brand_start: "2026-06" })).toBe("2025-10");
    expect(startMonthOf({ company_founded: null, brand_start: "2016" })).toBe("2016-01");
    expect(startMonthOf({ company_founded: null, brand_start: null })).toBeNull();
    // a brand of a larger company opens on its own launch, not the parent's founding
    expect(startMonthOf({ company_founded: "2010", brand_start: "2018-07", parent_company: "Stripe" })).toBe("2018-07");
    expect(startMonthOf({ company_founded: "2010", brand_start: null, parent_company: "Stripe" })).toBe("2010-01");
    expect(startMonthOf({ company_founded: "2012", brand_start: "2015", parent_company: null })).toBe("2012-01");
  });

  it("answers from one call, costs the tokens plus a cent a search, caches, and records the spend in the ledger", async () => {
    dir = await mkdtemp(join(tmpdir(), "bl-founded-"));
    const c = client([{ content: [], usage: usage(2), stop_reason: "end_turn", parsed_output: answer() }]);
    const f = await findFounded({ url: "https://canva.com", out: dir, client: c, model: "claude-haiku-5-5" });
    expect(f).toMatchObject({ brandName: "Canva", companyFounded: "2012", brandStart: "2013-08", startMonth: "2012-01", confidence: "high", searches: 2, cached: false });
    expect(f.usd).toBeCloseTo((10_000 * 0.1 + 500 * 0.5) / 1e6 + 0.02, 5);
    const ledger = JSON.parse(await readFile(join(dir, "canva.com", "ledger.json"), "utf8"));
    expect(ledger.providers.founded.usd).toBeCloseTo(f.usd, 3);
    const again = await findFounded({ url: "https://canva.com", out: dir, client: client([]), model: "claude-haiku-5-5" });
    expect(again.cached).toBe(true); expect(again.startMonth).toBe("2012-01");
  });

  it("carries on a paused server turn, and fails plainly with no structured answer", async () => {
    dir = await mkdtemp(join(tmpdir(), "bl-founded-"));
    const c = client([{ content: [{ type: "text", text: "searching" }], usage: usage(1), stop_reason: "pause_turn" }, { content: [], usage: usage(1), stop_reason: "end_turn", parsed_output: answer({ brand_name: "Figma" }) }]);
    const f = await findFounded({ url: "https://figma.com", out: dir, client: c });
    expect(f.brandName).toBe("Figma"); expect(f.searches).toBe(2); expect(c.calls.length).toBe(2);
    await expect(findFounded({ url: "https://none.example", out: dir, client: client([{ content: [], usage: usage(0), stop_reason: "max_tokens" }]) })).rejects.toThrow(/no structured answer \(max_tokens\)/);
  });
});
