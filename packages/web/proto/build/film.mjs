// One book's film: the short silent loop a chat plays when the book's link is sent (iMessage plays a page's og:video by itself).
// The cover stands, opens, turns through its eras and shuts. film.js draws it one frame at a time from the real WebGL book, in a
// browser on these files served locally; ffmpeg writes the frames as an MP4 any phone plays (H.264, yuv420p, no sound, fast start).
//   node build/film.mjs <folder to serve> <host> <out.mp4>
// Exit 0 made, 3 no ffmpeg on this computer (the book is then shared with its still card), 1 failed.
// BL_FFMPEG names another ffmpeg ("missing" stands in for a computer without one); BL_FILM_FPS draws fewer frames (the checks).
import { chromium } from "playwright";
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, resolve, sep } from "node:path";

const [dir, host, out] = process.argv.slice(2), ROOT = resolve(dir || "."), W = 1200, H = 630, FPS = Math.max(1, Math.min(30, +process.env.BL_FILM_FPS || 30)), t0 = Date.now();
if (!host || !out) { console.error("usage: node build/film.mjs <folder to serve> <host> <out.mp4>"); process.exit(1); }
const FF = process.env.BL_FFMPEG === "missing" ? "no-such-ffmpeg" : process.env.BL_FFMPEG || "ffmpeg";
if (spawnSync(FF, ["-version"], { stdio: "ignore" }).status !== 0) { console.error("no ffmpeg on this computer: the film is skipped"); process.exit(3); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const srv = createServer((q, r) => { let p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
  const f = resolve(join(ROOT, p)); if (!(f + sep).startsWith(ROOT + sep) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); r.end(readFileSync(f)); });
await new Promise((res) => srv.listen(0, "127.0.0.1", res));
let b, ff, code = 1;
try {
  // the page as the sample that made the first film had it: bookPx() reads the page's layout, and nothing may move by itself
  b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" }), errs = []; p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?share-build#home`); await p.waitForFunction(() => window.__share && window.__share.ready(), null, { timeout: 60000 }); await p.waitForTimeout(2000);
  const dur = await p.evaluate(async (o) => (window.__f = await window.__share.film(o)).dur, { kind: "book", host, W, H }), n = Math.max(2, Math.round(dur * FPS));
  ff = spawn(FF, ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "-", "-an", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", "23",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", "-f", "mp4", out], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((res) => { ff.on("close", res); ff.on("error", () => res(-1)); }); ff.stdin.on("error", () => {});
  for (let i = 0; i < n; i++) { const u = await p.evaluate((t) => window.__f.draw(t).toDataURL("image/jpeg", 0.96), (i / n) * dur);
    if (!ff.stdin.write(Buffer.from(u.slice(u.indexOf(",") + 1), "base64"))) await new Promise((res) => ff.stdin.once("drain", res)); }
  ff.stdin.end(); const ended = await done; if (errs.length) throw new Error(`page errors while drawing: ${errs.slice(0, 3).join(" | ")}`);
  if (ended !== 0 || !existsSync(out) || statSync(out).size < 2000) throw new Error("ffmpeg did not write the film");
  console.log(JSON.stringify({ host, seconds: +dur.toFixed(2), frames: n, fps: FPS, bytes: statSync(out).size, took: Math.round((Date.now() - t0) / 1000) })); code = 0;
} catch (e) { console.error(`film ${host}: ${e.message}`); if (ff && ff.exitCode === null) ff.kill("SIGKILL"); }
finally { if (b) await b.close().catch(() => {}); srv.close(); }
process.exit(code);
