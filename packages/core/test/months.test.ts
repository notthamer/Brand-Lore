import { describe, expect, it } from "vitest";
import { currentMonth, expandRange, groupByMonth, MAX_CANDIDATES, parseMonthList, pickForMonth, planMonths, planMonthsAcross, resolveRange, shiftMonths } from "../src/ingest/months.js";
import type { Capture } from "../src/ingest/types.js";

const cap = (timestamp: string, digest = timestamp): Capture => ({ timestamp, digest, original: "https://x.com/" });

describe("expandRange", () => {
  it("is inclusive and pads months", () => {
    expect(expandRange("2019-11", "2020-02")).toEqual(["2019-11", "2019-12", "2020-01", "2020-02"]);
  });
  it("treats bare years as whole years", () => {
    const months = expandRange("2019", "2019");
    expect(months[0]).toBe("2019-01");
    expect(months.at(-1)).toBe("2019-12");
    expect(months).toHaveLength(12);
  });
  it("quarterly keeps Jan Apr Jul Oct", () => {
    expect(expandRange("2019", "2019", "quarterly")).toEqual(["2019-01", "2019-04", "2019-07", "2019-10"]);
  });
  it("rejects a reversed range and bad input", () => {
    expect(() => expandRange("2020", "2019")).toThrow();
    expect(() => expandRange("19", "2020")).toThrow();
  });
});

describe("pickForMonth", () => {
  it("returns nothing for an empty month", () => {
    expect(pickForMonth([], "2019-06")).toEqual({ candidates: [] });
  });
  it("picks the capture closest to the 15th and a retry with a different digest", () => {
    const caps = [cap("20190601000000", "a"), cap("20190614000000", "b"), cap("20190616000000", "b"), cap("20190630000000", "c")];
    const { primary, retry } = pickForMonth(caps, "2019-06");
    expect(primary?.timestamp).toBe("20190616000000");
    expect(retry?.digest).toBe("a");
  });
  it("has no retry when every capture is identical", () => {
    const { primary, retry } = pickForMonth([cap("20190601000000", "same"), cap("20190620000000", "same")], "2019-06");
    expect(primary).toBeDefined();
    expect(retry).toBeUndefined();
  });
});

describe("groupByMonth and planMonths", () => {
  it("buckets by YYYY-MM and leaves empty months without a primary", () => {
    const caps = [cap("20190105120000"), cap("20190120120000"), cap("20190305120000")];
    expect([...groupByMonth(caps).keys()]).toEqual(["2019-01", "2019-03"]);
    const plan = planMonths(["2019-01", "2019-02", "2019-03"], caps);
    expect(plan.map((p) => p.primary?.timestamp)).toEqual(["20190120120000", undefined, "20190305120000"]);
  });
});

describe("yearly step and range defaults", () => {
  it("yearly keeps January only, calendar-aligned like quarterly", () => {
    expect(expandRange("2019-04", "2022-10", "yearly")).toEqual(["2020-01", "2021-01", "2022-01"]);
    expect(expandRange("2019", "2021", "yearly")).toEqual(["2019-01", "2020-01", "2021-01"]);
  });
  it("shiftMonths crosses year boundaries both ways", () => {
    expect(shiftMonths("2026-10", -119)).toBe("2016-11");
    expect(shiftMonths("2019-12", 1)).toBe("2020-01");
    expect(shiftMonths("2020-01", -1)).toBe("2019-12");
  });
  it("currentMonth is UTC YYYY-MM", () => {
    expect(currentMonth(new Date(Date.UTC(2026, 9, 29)))).toBe("2026-10");
  });
  const now = new Date(Date.UTC(2026, 9, 29));
  it("defaults to the last ten years ending this month", () => {
    expect(resolveRange({ now, firstCaptureMonth: "1996-12" })).toMatchObject({ from: "2016-11", to: "2026-10", defaulted: { from: true, to: true }, truncatedFrom: "1996-12" });
    expect(expandRange("2016-11", "2026-10")).toHaveLength(120);
  });
  it("runs fifteen years from a known brand start and notes when history goes further back", () => {
    expect(resolveRange({ now, firstCaptureMonth: "2011-10", windowMonths: 180 })).toMatchObject({ from: "2011-10" });
    expect(resolveRange({ now, firstCaptureMonth: "2011-10", windowMonths: 180 }).truncatedFrom).toBeUndefined();
    expect(resolveRange({ now, firstCaptureMonth: "2009-02", windowMonths: 180 })).toMatchObject({ from: "2011-11", truncatedFrom: "2009-02" });
    expect(resolveRange({ now, firstCaptureMonth: "2019-04", windowMonths: 180 })).toMatchObject({ from: "2019-04" });
    expect(resolveRange({ now, firstCaptureMonth: "2019-04", windowMonths: 180 }).truncatedFrom).toBeUndefined();
  });
  it("starts at the first capture when the site is younger than ten years", () => {
    expect(resolveRange({ now, firstCaptureMonth: "2019-04" }).from).toBe("2019-04");
  });
  it("falls back to the ten-year window when the archive has nothing", () => {
    expect(resolveRange({ now }).from).toBe("2016-11");
  });
  it("keeps explicit bounds and normalises bare years", () => {
    expect(resolveRange({ now, from: "2019", to: "2019", firstCaptureMonth: "2025-01" })).toEqual({ from: "2019-01", to: "2019-12", defaulted: { from: false, to: false } });
    expect(resolveRange({ now, to: "2020-06", firstCaptureMonth: "1996-12" }).from).toBe("2010-07");
  });
  it("rejects a first capture after the end of the range", () => {
    expect(() => resolveRange({ now, to: "2018-01", firstCaptureMonth: "2019-04" })).toThrow(/first capture/);
  });
});

describe("candidates and month lists", () => {
  it("keeps up to three distinct digests, closest to the 15th first", () => {
    const caps = [cap("20190601000000", "a"), cap("20190610000000", "b"), cap("20190614000000", "c"), cap("20190616000000", "c"), cap("20190620000000", "d"), cap("20190630000000", "e")];
    const { candidates, primary, retry } = pickForMonth(caps, "2019-06");
    expect(candidates.map((c) => c.digest)).toEqual(["c", "d", "b"]);
    expect(candidates).toHaveLength(MAX_CANDIDATES);
    expect(primary?.digest).toBe("c");
    expect(retry?.digest).toBe("d");
  });
  it("parses lists and ranges, deduplicated and sorted", () => {
    expect(parseMonthList("2024-07..2024-09,2021-07,2024-08")).toEqual(["2021-07", "2024-07", "2024-08", "2024-09"]);
    expect(() => parseMonthList("2024-13")).toThrow();
  });
});

describe("pickForMonth with redirect rows", () => {
  const row = (timestamp: string, digest: string, status?: number): Capture => ({ timestamp, digest, original: "https://x.com/", status });
  it("prefers 200 rows and ignores redirects when the month has a real page", () => {
    const caps = [row("20240115000000", "r1", 301), row("20240116000000", "r2", 302), row("20240120000000", "ok", 200)];
    const { candidates, primary } = pickForMonth(caps, "2024-01");
    expect(primary?.digest).toBe("ok");
    expect(candidates.map((c) => c.digest)).toEqual(["ok"]);
  });
  it("falls back to redirect rows, closest to the 15th first, only when a month has no 200 row", () => {
    const caps = [row("20240101000000", "r1", 301), row("20240114000000", "r2", 302), row("20240130000000", "r3", 307)];
    const { candidates, primary } = pickForMonth(caps, "2024-01");
    expect(primary?.digest).toBe("r2");
    expect(candidates.map((c) => c.digest)).toEqual(["r2", "r1", "r3"]);
  });
  it("tells redirect rows apart by day, not by their shared 3xx digest (microsoft.com 2020-01)", () => {
    const caps = ["20200102", "20200109", "20200114", "20200116", "20200125"].map((d) => row(`${d}000000`, "SAME301", 301));
    const { candidates } = pickForMonth(caps, "2020-01");
    expect(candidates.map((c) => c.timestamp)).toEqual(["20200116000000", "20200114000000", "20200109000000"]);
    expect(candidates).toHaveLength(MAX_CANDIDATES);
  });
  it("still keeps one candidate per digest among page rows", () => {
    const caps = [row("20200114000000", "SAME", 200), row("20200116000000", "SAME", 200)];
    expect(pickForMonth(caps, "2020-01").candidates).toHaveLength(1);
  });
  it("treats rows without a status (older caches) as 200", () => {
    const caps = [row("20240115000000", "r1", 301), row("20240120000000", "old")];
    expect(pickForMonth(caps, "2024-01").primary?.digest).toBe("old");
  });
});

describe("months across earlier homes", () => {
  const cap = (host: string, ts: string, status = 200): Capture => ({ timestamp: `${ts}15120000`, original: `https://${host}/`, digest: status === 200 ? `${host}${ts}` : "", status });
  const home = (host: string, from: string, until: string, ...ts: string[]) => ({ host, from, until, captures: ts.map((t) => cap(host, t)) });
  it("reads the domain when it holds a page, the home that covers the month otherwise, and never a home after its move", () => {
    const own = [cap("new.example", "202301", 301), cap("new.example", "202302"), cap("new.example", "202305")];
    const plans = planMonthsAcross(["2022-12", "2023-01", "2023-02", "2023-03", "2023-05"], own, [home("old.example", "2018-07", "2023-03", "202212", "202301", "202302", "202303")]);
    expect(plans.map((p) => [p.month, p.host ?? "new.example", p.primary?.original])).toEqual([
      ["2022-12", "old.example", "https://old.example/"],
      ["2023-01", "old.example", "https://old.example/"], // the domain only redirected that month
      ["2023-02", "new.example", "https://new.example/"], // the domain's own page wins
      ["2023-03", "new.example", undefined], // at the move: the home is not read, the domain has nothing
      ["2023-05", "new.example", "https://new.example/"],
    ]);
  });
  it("takes the first home that covers a month and holds a page then", () => {
    const plans = planMonthsAcross(["2015-06", "2019-06"], [], [home("a.example", "2014-01", "2018-01", "201506"), home("b.example", "2018-01", "2023-01", "201906")]);
    expect(plans.map((p) => p.host)).toEqual(["a.example", "b.example"]);
  });
  it("never picks a home at or after its move, nor a redirect row as a home's page (property)", () => {
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 200; k++) {
      const months = expandRange("2015-01", "2024-12").filter(() => rnd() < 0.3);
      const until = `20${18 + Math.floor(rnd() * 6)}-0${1 + Math.floor(rnd() * 9)}`;
      const caps = months.map((m) => cap("old.example", m.replace("-", ""), rnd() < 0.3 ? 301 : 200));
      const plans = planMonthsAcross(months, [], [{ host: "old.example", from: "2015-01", until, captures: caps }]);
      for (const p of plans) if (p.host) { expect(p.month < until).toBe(true); expect(p.primary?.status ?? 200).toBe(200); }
    }
  });
});
