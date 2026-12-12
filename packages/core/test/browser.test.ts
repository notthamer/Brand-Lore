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
  it("knows the one build it needs, and finds none on a new computer", () => {
    const b = browsers(); expect(b.length).toBe(1); expect(b[0]!.ready).toBe(false); expect(b[0]!.build).toMatch(/^\d+$/);
  });
  it("another build on the computer is not enough", () => { add("1"); expect(browsers()[0]!.ready).toBe(false); });
  it("downloads nothing and says nothing when they are all there", async () => {
    for (const build of new Set(browsers().map((x) => x.build))) add(build);
    const said: string[] = []; expect(await ensureBrowser((t: string) => said.push(t))).toBe(true); expect(said).toEqual([]);
  });
});
