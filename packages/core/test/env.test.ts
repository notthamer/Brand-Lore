import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/util/env.js";

describe("parseEnv", () => {
  it("reads KEY=value, ignores comments and blanks, strips quotes", () => {
    expect(parseEnv('# c\nA=1\n\nB="two words"\nC=\'x\'\nBAD\n=nokey\n')).toEqual({ A: "1", B: "two words", C: "x" });
  });
});
