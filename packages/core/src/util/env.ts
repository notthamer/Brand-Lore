import { readFileSync } from "node:fs";
import { join } from "node:path";

/** KEY=value lines, # comments, optional single or double quotes. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    let value = line.slice(i + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

/** Load `.env` from cwd into process.env without overriding values that are already set. */
export function loadEnv(cwd: string = process.cwd()): Record<string, string> {
  let parsed: Record<string, string> = {};
  try {
    parsed = parseEnv(readFileSync(join(cwd, ".env"), "utf8"));
  } catch {
    return {};
  }
  for (const [k, v] of Object.entries(parsed)) if (process.env[k] === undefined || process.env[k] === "") process.env[k] = v;
  return parsed;
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set. Add it to .env at the project root (see CLAUDE.md).`);
  return v;
}
