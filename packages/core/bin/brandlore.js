#!/usr/bin/env node
// Thin launcher so `npx brandlore` works without a build step.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { ensureBrowser } from "./browser.js";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "..", "src", "cli.ts");
const tsx = require.resolve("tsx/cli");
// Archive playback can send response headers over Node's 16 KB default (an archived page's long security-policy
// headers, repeated as x-archive-orig-*): fetch then fails the same way on every attempt. tsx starts its own child
// process, so the limit goes through NODE_OPTIONS, which reaches it.
const headerFlag = "--max-http-header-size=65536";
const nodeOptions = process.env.NODE_OPTIONS ?? "";
const env = { ...process.env, NODE_OPTIONS: nodeOptions.includes("--max-http-header-size") ? nodeOptions : `${nodeOptions} ${headerFlag}`.trim() };
// the commands that open pages in a browser fetch it the first time
const args = process.argv.slice(2);
const opensPages = ["ingest", "extract"].includes(args[0]) || (args[0] === "pages" && args.some((a) => a === "--read" || a.startsWith("--read=")));
if (opensPages && !args.some((a) => ["--help", "-h", "--dry-run"].includes(a))) await ensureBrowser();
const child = spawn(process.execPath, [tsx, cli, ...args], { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 1));
