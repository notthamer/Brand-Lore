import { describe, expect, it } from "vitest";
import { homeHost, judgeHome } from "../src/ingest/homes.js";
import type { Capture } from "../src/ingest/types.js";

// rows of a history: "YYYYMM" a page, "YYYYMM>" a redirect
const rows = (...ms: string[]): Capture[] => ms.map((m) => ({ timestamp: `${m.slice(0, 6)}15120000`, original: "https://old.example.org/", digest: m.endsWith(">") ? "" : `d${m}`, status: m.endsWith(">") ? 301 : 200 }));
const base = { host: "old.example.org", target: "example.com", redirectsHere: false, targetFirst: "2023-05", until: null };

describe("earlier homes", () => {
  it("reads a bare host from whatever the search wrote", () => {
    expect(homeHost("https://www.Press.Example.org/about")).toBe("press.example.org");
    expect(homeHost("not a site")).toBeNull();
  });
  it("keeps a home that redirects here today, serving the months before the brand's own first page", () => {
    const v = judgeHome({ ...base, redirectsHere: true, history: rows("201807", "201901", "202204", "202305", "202401") });
    expect(v).toMatchObject({ host: "old.example.org", from: "2018-07", until: "2023-05", months: 3, redirectsHere: true });
  });
  it("keeps a home whose archive turns into redirects as the brand's domain begins, and moves at the earlier of the two", () => {
    const v = judgeHome({ ...base, history: rows("201807", "202001", "202302>", "202306>") });
    expect(v).toMatchObject({ from: "2018-07", until: "2023-02", months: 2, redirectsHere: false });
  });
  it("reads the move after the last page, not at a stray redirect between pages", () => {
    const v = judgeHome({ ...base, targetFirst: "2024-10", history: rows("201604", "202210>", "202301", "202412", "202501>", "202502>") });
    expect(v).toMatchObject({ from: "2016-04", until: "2024-10", months: 2 });
  });
  it("takes the search's move date when it is the earliest", () => {
    const v = judgeHome({ ...base, redirectsHere: true, until: "2021", history: rows("201807", "202003", "202106", "202212") });
    expect(v).toMatchObject({ until: "2021-01", months: 2 });
  });
  it("rejects a home with no sign it is the same site", () => {
    const v = judgeHome({ ...base, history: rows("201807", "202001", "202401") });
    expect(v).toHaveProperty("reason");
  });
  it("rejects a home the archive kept only after the move, one with no pages, and the brand's own domain", () => {
    expect(judgeHome({ ...base, redirectsHere: true, history: rows("202306", "202401") })).toHaveProperty("reason");
    expect(judgeHome({ ...base, redirectsHere: true, history: rows("201807>", "201901>") })).toHaveProperty("reason");
    expect(judgeHome({ ...base, host: "example.com", redirectsHere: true, history: rows("201807") })).toHaveProperty("reason");
  });
  it("never serves a month at or after its move (property, random histories)", () => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 300; k++) {
      const ms = Array.from({ length: 2 + Math.floor(rnd() * 30) }, () => `${2010 + Math.floor(rnd() * 16)}${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}${rnd() < 0.25 ? ">" : ""}`);
      const targetFirst = `${2012 + Math.floor(rnd() * 13)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}`;
      const v = judgeHome({ ...base, targetFirst, redirectsHere: rnd() < 0.5, history: rows(...ms) });
      if ("reason" in v) continue;
      expect(v.from < v.until).toBe(true); expect(v.until <= targetFirst).toBe(true);
    }
  });
});
