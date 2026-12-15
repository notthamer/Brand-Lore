// Each book's own share page in dist/: books/<host>/index.html carries that book's title, logline and card (card.png: the book
// standing over its woven wall, the first frame of its film, drawn by film.js), then sends a person on to the book with its arrival.
// Chats and feeds read the tags; people never see this page. Run by build/dist.sh after the copy, on dist/ served locally.
// SITE_URL makes the card and page addresses absolute, which X, LinkedIn, Slack and iMessage need.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, copyFileSync } from "node:fs";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = process.env.DIST || join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const SITE = (process.env.SITE_URL || "").replace(/\/$/, "");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
// FILM=<an MP4> with ONLY=<host>: that one book's film (build/film.mjs) goes beside its card as film.mp4 and its page names it as
// og:video, which iMessage downloads and plays in the chat. The address must be whole, so it is named only when SITE_URL is known.
const FILM = process.env.ONLY && process.env.FILM && existsSync(process.env.FILM) ? process.env.FILM : "";
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// a small static server on dist/, so the cards are drawn by exactly what deploys
const srv = createServer((q, r) => { let p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
  const f = join(DIST, p); if (!f.startsWith(DIST) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); r.end(readFileSync(f)); });
await new Promise((res) => srv.listen(0, "127.0.0.1", res));
const base = `http://127.0.0.1:${srv.address().port}/`;

const shelf = JSON.parse(readFileSync(join(DIST, "shelf.json"), "utf8")).filter((r) => !r.example && !r.binding);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
await p.goto(base + "?share-build#home"); await p.waitForFunction(() => window.__share && window.__share.ready(), null, { timeout: 30000 });
let made = 0;
for (const r of shelf) {
  const out = await p.evaluate(async (h) => { const s = window.__share, bk = await s.book(h); if (!bk) return null; const R = await s.reel();
    const blob = await (s.card ? s.card(bk) : R.card(bk)), buf = new Uint8Array(await blob.arrayBuffer()); let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { png: btoa(bin), brand: bk.brand, logline: bk.logline, n: bk.eras.length, from: bk.eras[0].when.slice(-4) }; }, r.host);
  if (!out) { console.log("skip", r.host); continue; }
  const dir = join(DIST, "books", r.host); mkdirSync(dir, { recursive: true });
  const png = Buffer.from(out.png, "base64"); writeFileSync(join(dir, "card.png"), png);
  // the card's address changes when its drawing does: a chat keeps a card it has seen under its old address
  const page = SITE ? `${SITE}/books/${r.host}/` : "", img = `${SITE ? `${SITE}/books/${r.host}/` : ""}card.png?v=${createHash("sha1").update(png).digest("hex").slice(0, 8)}`;
  let video = ""; if (FILM && r.host === process.env.ONLY) { copyFileSync(FILM, join(dir, "film.mp4")); const v = SITE ? `${SITE}/books/${r.host}/film.mp4?v=${Math.round(statSync(FILM).mtimeMs / 1000)}` : "";
    if (v) video = `\n<meta property="og:video" content="${esc(v)}"><meta property="og:video:secure_url" content="${esc(v)}"><meta property="og:video:type" content="video/mp4"><meta property="og:video:width" content="1200"><meta property="og:video:height" content="630">`; }
  const title = `${out.brand}: ${out.n} era${out.n === 1 ? "" : "s"} of its homepage, ${out.from} to now`, desc = out.logline || `Every homepage ${out.brand} ever had, bound into a book.`;
  // a one-book site: its bare address is the book's link too (it is what the address bar shows once the book is open), so its first
  // page carries the book's own title, card and film, not Brand Lore's general ones
  if (process.env.ONLY === r.host) { const f = join(DIST, "index.html"); let h = readFileSync(f, "utf8"); const rootImg = SITE ? img : `books/${r.host}/${img}`;
    const set = (re, to) => { if (!re.test(h)) throw new Error(`cards: the first page has no ${re}`); h = h.replace(re, () => to); };
    set(/<title>[^<]*<\/title>/, `<title>${esc(out.brand)} · Brand Lore</title>`); set(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`);
    set(/<meta property="og:type" content="[^"]*">/, `<meta property="og:type" content="book">`); set(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`);
    set(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`); set(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(rootImg)}">`);
    set(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${esc(rootImg)}"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">${video}`);
    writeFileSync(f, h); }
  writeFileSync(join(dir, "index.html"), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(out.brand)} · Brand Lore</title><meta name="description" content="${esc(desc)}"><meta name="theme-color" content="#000000">
<meta property="og:type" content="book"><meta property="og:site_name" content="Brand Lore"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
${page ? `<meta property="og:url" content="${esc(page)}"><link rel="canonical" href="${esc(page)}">` : ""}<meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(out.brand)}'s homepage eras woven on a wall">${video}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(img)}">
<link rel="icon" href="../../assets/favicon-32.png" type="image/png" sizes="32x32"><link rel="apple-touch-icon" href="../../assets/apple-touch-icon.png">
<style>html,body{margin:0;height:100%;background:#000;color:#EFEDE8;font:15px system-ui,sans-serif}a{color:inherit}main{display:grid;place-items:center;height:100%}</style>
<script>location.replace("../../?arrive=${encodeURIComponent(r.host)}#vol/${encodeURIComponent(r.host)}")</script>
</head><body><main><a href="../../#vol/${esc(r.host)}">Open ${esc(out.brand)} on Brand Lore</a></main></body></html>
`);
  made++;
}
await b.close(); srv.close();
if (errs.length) { console.log("page errors while drawing cards:\n" + errs.slice(0, 5).join("\n")); process.exit(1); }
console.log(`share pages: ${made} books${SITE ? ` at ${SITE}/books/` : " (relative addresses: set SITE_URL before publishing)"}`);
