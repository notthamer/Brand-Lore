import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acquireLock, Breaker, pace, PACE_MS } from "../src/util/pace.js";

describe("pace", () => {
  it("keeps at least the host interval between consecutive requests and serialises them", async () => {
    PACE_MS["test.host"] = 40;
    const t0 = Date.now();
    const stamps: number[] = [];
    await Promise.all([1, 2, 3].map(() => pace("test.host").then(() => stamps.push(Date.now() - t0))));
    stamps.sort((a, b) => a - b);
    expect(stamps[1] - stamps[0]).toBeGreaterThanOrEqual(35);
    expect(stamps[2] - stamps[1]).toBeGreaterThanOrEqual(35);
  });
  it("does not wait for unknown hosts", async () => {
    const t0 = Date.now();
    await pace("nobody.example");
    await pace("nobody.example");
    expect(Date.now() - t0).toBeLessThan(30);
  });
});

describe("Breaker", () => {
  it("pauses after a run of failures, resets on success, and stops after too many pauses", async () => {
    const b = new Breaker({ trip: 3, pauseMs: 1, maxPauses: 2 });
    await b.fail("a"); await b.fail("b"); b.ok();
    await b.fail("c"); await b.fail("d");
    await b.fail("e"); // pause 1
    await b.fail("f"); await b.fail("g"); await b.fail("h"); // pause 2
    await b.fail("i"); await b.fail("j");
    await expect(b.fail("k")).rejects.toThrow(/archive unreachable/);
  });
});

describe("acquireLock", () => {
  const dir = mkdtempSync(join(tmpdir(), "brandlore-lock-"));
  afterEach(() => { try { rmSync(join(dir, ".lock")); } catch { /* none */ } });
  it("writes a lock with this pid and releases it", () => {
    const release = acquireLock(dir, "test");
    expect(JSON.parse(readFileSync(join(dir, ".lock"), "utf8")).pid).toBe(process.pid);
    release();
    expect(() => readFileSync(join(dir, ".lock"))).toThrow();
  });
  it("refuses while another live process holds it, and takes over a dead one", () => {
    writeFileSync(join(dir, ".lock"), JSON.stringify({ pid: process.ppid, what: "ingest", at: "now" }));
    expect(() => acquireLock(dir, "test")).toThrow(/another brandlore run/);
    writeFileSync(join(dir, ".lock"), JSON.stringify({ pid: 999999, what: "ingest", at: "then" }));
    const release = acquireLock(dir, "test");
    expect(JSON.parse(readFileSync(join(dir, ".lock"), "utf8")).pid).toBe(process.pid);
    release();
  });
});
