// The browser that opens archived pages, fetched by itself the first time it is needed, so nobody has to install it by hand. Two tools
// here each drive their own version of it: Playwright (ingest, the share cards) and the one inside Dembrandt (measuring a look). A
// version that is not on the computer fails with "Executable doesn't exist", so both are looked for and whichever is missing is
// fetched, without the window (the headless build alone), with that tool's own installer.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, platform } from "node:os";
import { dirname, join } from "node:path";

const here = createRequire(import.meta.url);
const shelf = () => process.env.PLAYWRIGHT_BROWSERS_PATH || (platform() === "darwin" ? join(homedir(), "Library/Caches/ms-playwright") : platform() === "win32" ? join(process.env.LOCALAPPDATA || homedir(), "ms-playwright") : join(homedir(), ".cache/ms-playwright"));

/** Each copy of playwright-core in use, with the browser build it wants and whether that is on this computer. */
export function browsers() {
  const cores = new Map();
  for (const name of ["playwright", "dembrandt"]) { try {
    let d = dirname(here.resolve(name)); while (!existsSync(join(d, "package.json")) || JSON.parse(readFileSync(join(d, "package.json"), "utf8")).name !== name) { if (d === dirname(d)) throw new Error(name); d = dirname(d); }
    const core = dirname(createRequire(join(d, "package.json")).resolve("playwright-core/package.json")), b = JSON.parse(readFileSync(join(core, "browsers.json"), "utf8")).browsers.find((x) => x.name === "chromium-headless-shell");
    cores.set(core, { core, build: b.revision, ready: existsSync(join(shelf(), `chromium_headless_shell-${b.revision}`, "INSTALLATION_COMPLETE")) });
  } catch { /* not installed: npm install says so itself */ } }
  return [...cores.values()];
}

/** Fetch what is missing. Resolves to true when every browser is here; never throws, so a shelf still opens with no connection. */
export async function ensureBrowser(say = (t) => console.error(t)) {
  const missing = browsers().filter((b) => !b.ready); if (!missing.length) return true;
  say(`Getting the browser that opens old pages. This happens once and takes about a minute (${missing.length * 95} MB).`);
  for (const b of missing) { const code = await new Promise((ok) => { const p = spawn(process.execPath, [join(b.core, "cli.js"), "install", "--only-shell", "chromium"], { stdio: ["ignore", "ignore", "pipe"] }); let err = ""; p.stderr.on("data", (d) => (err += d)); p.on("error", () => ok(1)); p.on("close", (c) => { if (c && process.env.BRANDLORE_DEBUG) say(err); ok(c); }); });
    if (code) { say("The browser could not be downloaded. Check the connection; Brand Lore tries again the next time it starts."); return false; } }
  say("The browser is ready."); return true;
}
