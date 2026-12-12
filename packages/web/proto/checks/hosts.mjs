// The brands every check walks: whatever the last build wrote (data.json), then the three example brands (fixtures.json).
// A brand you run and build is checked on the next run with no edit here.
import { readFileSync } from "node:fs";
const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url)));
export const REAL = Object.keys(read("data.json"));
export const EXAMPLES = Object.keys(read("fixtures.json"));
export const HOSTS = [...REAL, ...EXAMPLES];
