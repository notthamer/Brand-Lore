import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browsers, ensureBrowser } from "../bin/browser.js";

let dir: string; const was = process.env.PLAYWRIGHT_BROWSERS_PATH;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "bl-browser-")); process.env.PLAYWRIGHT_BROWSERS_PATH = dir; });
afterEach(() => { if (was === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH; else process.env.PLAYWRIGHT_BROWSERS_PATH = was; rmSync(dir, { recursive: true, force: true }); });
const add = (build: string) => { mkdirSync(join(dir, `chromium_headless_shell-${build}`)); writeFileSync(join(dir, `chromium_headless_shell-${build}`, "INSTALLATION_COMPLETE"), ""); };

describe("the browser that opens old pages", () => {
  it("looks for the one each tool drives, and finds none on a new computer", () => {
    const b = browsers(); expect(b.length).toBeGreaterThan(0); expect(b.every((x) => !x.ready && /^\d+$/.test(x.build))).toBe(true);
  });
  it("having one tool's browser is not enough when the other wants another", () => {
    const b = browsers(); add(b[0]!.build); expect(browsers().map((x) => x.ready)).toEqual(b.map((x) => x.build === b[0]!.build));
  });
  it("downloads nothing and says nothing when they are all there", async () => {
    for (const build of new Set(browsers().map((x) => x.build))) add(build);
    const said: string[] = []; expect(await ensureBrowser((t: string) => said.push(t))).toBe(true); expect(said).toEqual([]);
  });
});
