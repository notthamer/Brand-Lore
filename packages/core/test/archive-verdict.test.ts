import { describe, expect, it } from "vitest";
import { archiveVerdict } from "../src/ingest/plan.js";

// The Availability API's "never captured" needs the capture index to agree before a run stops.
describe("archiveVerdict", () => {
  it("goes by the capture index when it lists months the availability check denied", () => {
    expect(archiveVerdict({ available: false }, [{}, {}])).toBe("conflict");
  });
  it("stops when the index is empty, whatever availability said, or when availability says no and the index did not answer", () => {
    expect(archiveVerdict({ available: true }, [])).toBe("not_archived");
    expect(archiveVerdict(null, [])).toBe("not_archived");
    expect(archiveVerdict({ available: false }, null)).toBe("not_archived");
  });
  it("runs when either source has the host and nothing says no", () => {
    expect(archiveVerdict({ available: true }, [{}])).toBe("archived");
    expect(archiveVerdict(null, null)).toBe("archived");
    expect(archiveVerdict({ available: true }, null)).toBe("archived");
  });
});
