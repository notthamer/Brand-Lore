// A stand-in for Vercel's command, for checks/publish.mjs: offline and free. BL_FAKE_VERCEL is its folder: signed-in (whoami works while
// the file is there), projects/<name>/ (what was sent), log (each command). BL_FAKE_VERCEL_FAIL makes a deploy fail with that text.
import fs from "node:fs";
import { basename, join } from "node:path";
const D = process.env.BL_FAKE_VERCEL, a = process.argv.slice(2), die = (t) => { process.stderr.write(`Vercel CLI 0.0.0\nError: ${t}\n`); process.exit(1); }, P = (n) => join(D, "projects", n);
fs.appendFileSync(join(D, "log"), `${a.filter((x) => !x.includes("/")).join(" ")}${process.env.ANTHROPIC_API_KEY ? " KEY-LEAKED" : ""}\n`);
if (!fs.existsSync(join(D, "signed-in"))) die('No existing credentials found. Please run `vercel login` or pass "--token"');
if (a[0] === "whoami") console.log("made-up-user");
else if (a[0] === "project") { if (!fs.existsSync(P(a[2]))) die("The provided argument is not a valid project name"); }
else if (a[0] === "deploy") { if (process.env.BL_FAKE_VERCEL_FAIL) die(process.env.BL_FAKE_VERCEL_FAIL); const dir = a[a.indexOf("--cwd") + 1], l = join(dir, ".vercel/project.json"), name = fs.existsSync(l) ? JSON.parse(fs.readFileSync(l, "utf8")).projectId.slice(4) : basename(dir);
  if (fs.existsSync(l) && !fs.existsSync(P(name))) die("Your Project was either deleted, transferred to a new Team, or you don't have access to it anymore.");
  fs.rmSync(P(name), { recursive: true, force: true }); fs.cpSync(dir, P(name), { recursive: true }); fs.mkdirSync(join(dir, ".vercel"), { recursive: true }); fs.writeFileSync(l, JSON.stringify({ projectId: `prj_${name}`, orgId: "team_x" })); process.stdout.write(`https://${name}-abc123-made-up-user.vercel.app`); }
else if (a[0] === "inspect") { const n = new URL(a[1]).hostname.replace("-abc123-made-up-user.vercel.app", ""); console.log(JSON.stringify({ url: a[1], aliases: [`${n}-made-up-user.vercel.app`, `${n}.vercel.app`] })); }
