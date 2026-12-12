import { describe, expect, it } from "vitest";
import { findGaps, validateStart } from "../src/ingest/identity.js";
import type { Capture } from "../src/ingest/types.js";

const cap = (month: string): Capture => ({ timestamp: `${month.replace("-", "")}15000000`, original: "https://x.com/", digest: month });
const run = (from: string, to: string): Capture[] => {
  const out: Capture[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y * 12 + m <= ty * 12 + tm) { out.push(cap(`${y}-${String(m).padStart(2, "0")}`)); m++; if (m > 12) { m = 1; y++; } }
  return out;
};

describe("findGaps", () => {
  it("finds no gap in a continuous history", () => {
    expect(findGaps(run("2019-04", "2021-04"))).toEqual([]);
  });
  it("finds the Stripe-shaped hole and reports its length", () => {
    const caps = [...run("1996-12", "2008-01"), ...run("2011-10", "2026-10")];
    const gaps = findGaps(caps);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].months).toBe(44);
    expect(gaps[0].before.timestamp.startsWith("200801")).toBe(true);
    expect(gaps[0].after.timestamp.startsWith("201110")).toBe(true);
  });
  it("ignores short holes and finds two long ones", () => {
    const caps = [...run("2001-04", "2002-01"), ...run("2004-06", "2005-01"), ...run("2005-04", "2006-01"), ...run("2020-04", "2026-10")];
    expect(findGaps(caps).map((g) => g.months)).toEqual([28, 170]);
  });
});

describe("validateStart", () => {
  const caps = [...run("1996-12", "2008-01"), ...run("2011-10", "2026-10")];
  it("accepts a captured month", () => expect(validateStart("2011-10", caps)).toEqual({ startMonth: "2011-10", valid: true }));
  it("snaps a month just before a capture to that capture", () => expect(validateStart("2011-08", caps)).toEqual({ startMonth: "2011-10", valid: true }));
  it("falls back to the first capture when the proposal is nowhere near a capture", () => {
    expect(validateStart("2009-06", caps)).toEqual({ startMonth: "1996-12", valid: false });
  });
});

describe("identity edge cases in the plan", async () => {
  const { formatPlan } = await import("../src/ingest/plan.js");
  const { monthsAgo } = await import("../src/ingest/identity.js");
  const base = {
    url: "https://acme.com/", host: "acme.com", archived: true as const, live: "live" as const, captureMonths: 40,
    from: "2016-11", to: "2026-10", step: "quarterly" as const, defaulted: { from: true, to: true },
    firstCapture: { timestamp: "20090201000000", month: "2009-02" }, monthPlans: [], months: 40, withCapture: 40, noCapture: [],
    alreadyDone: 0, toRender: 40, estimateMs: 800_000, concurrency: 1, perRenderMs: 20_000, estimateSource: "measured" as const,
  };
  const identity = {
    brandName: "Acme", foundedYear: 2015, foundedSource: "unverified_model" as const, startMonth: "2011-10", startReason: "Gap of 44 months then a new title.",
    confidence: "high" as const, previousOwner: true, previousOwnerUntil: "2008-01", previousDomain: null, lastSeen: "2026-10", sparse: false, foundedConflict: true,
    model: "m", decidedAt: "", evidence: { latest: { month: "2026-10", title: "", description: "" }, gaps: [], timeline: [], captureMonths: 40 },
  };
  it("shows the founding conflict, the previous owner and the brand start", () => {
    const lines = formatPlan({ ...base, identity, from: "2011-10" }).join("\n");
    expect(lines).toContain("founded 2015, unverified, conflicts with the start");
    expect(lines).toContain("brand starts 2011-10 (high)");
    expect(lines).toContain("previous owner until 2008-01");
    expect(lines).toContain("(from brand start)");
  });
  it("names a previous domain, a stale last capture, a redirect and a subdomain", () => {
    const lines = formatPlan({ ...base, host: "docs.acme.com", identity: { ...identity, previousDomain: "oldbrand.example", lastSeen: "2022-01" }, redirectsTo: "acme.io", subdomain: true }).join("\n");
    expect(lines).toContain("earlier history may live at oldbrand.example");
    expect(lines).toContain("last captured 2022-01: the site may be dead or moved");
    expect(lines).toContain("now redirects to acme.io");
    expect(lines).toContain("docs.acme.com is a subdomain");
  });
  it("warns on a sparse archive and points at the full history when the window truncates it", () => {
    const lines = formatPlan({ ...base, captureMonths: 2, truncatedFrom: "2009-02" }).join("\n");
    expect(lines).toContain("sparse archive: only 2 captured months");
    expect(lines).toContain("history goes back to 2009-02; add --from 2009-02");
    expect(lines).toContain("(capped at ten years)");
  });
  it("explains a site that is online but never archived, with its redirect", () => {
    const lines = formatPlan({ ...base, archived: false, redirectsTo: "acme.io" }).join("\n");
    expect(lines).toContain("not in the Wayback Machine");
    expect(lines).toContain("redirects to acme.io");
    expect(lines).toContain("--save-now");
  });
  it("counts months since a capture", () => {
    expect(monthsAgo("2026-07", new Date(Date.UTC(2026, 9, 30)))).toBe(3);
    expect(monthsAgo("2024-10", new Date(Date.UTC(2026, 9, 30)))).toBe(24);
  });
});

describe("owner-change evidence gate", async () => {
  const { gateStart, SYSTEM } = await import("../src/ingest/identity.js");
  const caps = [...run("1996-12", "2008-01"), ...run("2011-10", "2026-10")];
  const proposal = { start_month: "2011-10", confidence: "high" as const, previous_owner: true, previous_owner_until: "2008-01" as string | null };
  it("accepts a post-gap start when the model names evidence", () => {
    expect(gateStart({ ...proposal, owner_change_evidence: "different_brand_name" }, caps)).toMatchObject({ startMonth: "2011-10", confidence: "high", previousOwner: true, previousOwnerUntil: "2008-01", gated: false });
    expect(gateStart({ ...proposal, owner_change_evidence: "parked_or_junk" }, caps)).toMatchObject({ startMonth: "2011-10", previousOwner: true, gated: false });
  });
  it("falls back to the first capture with low confidence when a later start has no evidence", () => {
    expect(gateStart({ ...proposal, owner_change_evidence: "none" }, caps)).toMatchObject({ startMonth: "1996-12", confidence: "low", previousOwner: false, previousOwnerUntil: null, gated: true });
  });
  it("leaves a first-capture start alone whatever the evidence says", () => {
    expect(gateStart({ ...proposal, start_month: "1996-12", previous_owner: false, previous_owner_until: null, owner_change_evidence: "none" }, caps)).toMatchObject({ startMonth: "1996-12", confidence: "high", gated: false });
  });
  it("still snaps a proposal near a capture and falls back on one nowhere near", () => {
    expect(gateStart({ ...proposal, start_month: "2011-08", owner_change_evidence: "different_brand_name" }, caps)).toMatchObject({ startMonth: "2011-10", gated: false });
    expect(gateStart({ ...proposal, start_month: "2009-06", owner_change_evidence: "different_brand_name" }, caps)).toMatchObject({ startMonth: "1996-12", confidence: "low" });
  });
  it("carries no example from the development brands in the prompt and describes previous_domain generically", () => {
    expect(SYSTEM).not.toMatch(/zeit\.co|vercel|stripe|linear\.app|airbnb/i);
    expect(SYSTEM).toContain("previous_domain");
    expect(SYSTEM).toContain("owner_change_evidence");
  });
});

describe("plan start month follows identity only at high confidence", async () => {
  const { chooseStartMonth, formatPlan } = await import("../src/ingest/plan.js");
  const base = {
    url: "https://acme.com/", host: "acme.com", archived: true as const, live: "live" as const, captureMonths: 40,
    from: "2016-11", to: "2026-10", step: "quarterly" as const, defaulted: { from: true, to: true },
    firstCapture: { timestamp: "20090201000000", month: "2009-02" }, monthPlans: [], months: 40, withCapture: 40, noCapture: [],
    alreadyDone: 0, toRender: 40, estimateMs: 800_000, concurrency: 1, perRenderMs: 20_000, estimateSource: "measured" as const,
  };
  const identity = {
    brandName: "Acme", foundedYear: null, foundedSource: "unknown" as const, startMonth: "2011-10", startReason: "Gap then a new title.",
    confidence: "high" as const, previousOwner: true, previousOwnerUntil: "2008-01", previousDomain: null, lastSeen: "2026-10", sparse: false, foundedConflict: false,
    ownerChangeEvidence: "different_brand_name" as const, model: "m", decidedAt: "", evidence: { latest: { month: "2026-10", title: "", description: "" }, gaps: [], timeline: [], captureMonths: 40 },
  };
  it("shrinks the window to the identity start only at high confidence", () => {
    expect(chooseStartMonth(identity, "2009-02")).toEqual({ startMonth: "2011-10", skipped: { from: "2009-02", to: "2011-09" } });
    expect(chooseStartMonth({ ...identity, confidence: "medium" }, "2009-02")).toEqual({ startMonth: "2009-02", proposed: "2011-10" });
    expect(chooseStartMonth({ ...identity, confidence: "low" }, "2009-02")).toEqual({ startMonth: "2009-02", proposed: "2011-10" });
    expect(chooseStartMonth(undefined, "2009-02")).toEqual({ startMonth: "2009-02" });
    expect(chooseStartMonth({ ...identity, startMonth: "2009-02" }, "2009-02")).toEqual({ startMonth: "2009-02" });
    expect(chooseStartMonth(identity, undefined)).toEqual({ startMonth: "2011-10" });
  });
  it("prints which months were skipped as a previous owner, and how to include them", () => {
    const lines = formatPlan({ ...base, identity, from: "2011-10" }).join("\n");
    expect(lines).toContain("skipping 2009-02..2011-09 as a previous owner (high); add --start first to include them");
  });
  it("says when a lower-confidence identity start was not applied", () => {
    const lines = formatPlan({ ...base, identity: { ...identity, confidence: "medium" }, from: "2009-02" }).join("\n");
    expect(lines).toContain("identity proposes 2011-10 (medium); not applied");
    expect(lines).not.toContain("skipping");
  });
});
