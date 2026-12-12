import { chromium } from "playwright";
import { tmpdir } from "node:os";
const OUT = process.env.PROTO_SHOTS || tmpdir();
import { HOSTS } from "./hosts.mjs";
const b = await chromium.launch();
for (const [w, h, tag] of [[1440, 900, "d"], [390, 844, "m"]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, permissions: ["clipboard-read", "clipboard-write"] }); const p = await ctx.newPage();
  await p.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" })); // classic.html's web fonts: answered locally so a slow network cannot time the check out
  const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  for (const host of HOSTS) {
    await p.goto(`http://127.0.0.1:4173/classic.html#brand/${host}`); await p.waitForTimeout(900);
    const info = await p.evaluate(() => ({ breaks: TMDBG().breaks, majors: TMDBG().majors, clusters: document.querySelectorAll(".notch.cluster").length, sw: document.documentElement.scrollWidth }));
    let line = `${tag} ${host} breaks ${info.breaks} majors ${info.majors} clusters ${info.clusters} sw ${info.sw}`;
    if (info.majors) {
      // keyboard jump to the first major break from the start
      await p.locator("#tm-spine").focus(); await p.keyboard.press("Home"); await p.keyboard.press("]"); await p.waitForTimeout(500);
      const s1 = await p.evaluate(() => ({ hash: location.hash, split: !document.getElementById("tm-div").hidden, chips: document.querySelectorAll("#tm-row-in .tm-chip").length, say: document.querySelector(".tm-say q")?.textContent, tag: document.querySelector(".tm-tags .solid")?.textContent, cap: document.getElementById("tm-cap").textContent }));
      line += ` | ] → ${s1.hash.split("/").pop()} split ${s1.split} chips ${s1.chips} “${s1.say}” [${s1.tag}] ${s1.cap}`;
      // drag near the break: land within 1 month away should snap onto it
      const sp = p.locator("#tm-spine"); const box = await sp.boundingBox(); const target = await p.evaluate(() => { const t = TMDBG(); return { i: t.first, n: t.n }; });
      const x = box.x + ((target.i + 1.5) / target.n) * box.width; await p.mouse.move(x, box.y + 20); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(300);
      const snapped = await p.evaluate(() => TMDBG().i); line += ` | snap ${snapped === target.i ? "ok" : "MISS " + snapped + "≠" + target.i}`;
      // divider drag
      const vb = await p.locator("#tm-view").boundingBox(); await p.mouse.move(vb.x + vb.width * 0.5, vb.y + vb.height / 2); await p.mouse.down(); await p.mouse.move(vb.x + vb.width * 0.25, vb.y + vb.height / 2, { steps: 5 }); await p.mouse.up();
      line += ` | divider ${Math.round(await p.evaluate(() => TMDBG().split))}%`;
      if (tag === "d") await p.locator("#s-brand").screenshot({ path: `${OUT}/tm2-${tag}-${host}.png` });
      // copy a colour chip if present
      const hx = await p.locator(".tm-chip[data-hex]").first(); if (await hx.count()) { await hx.click(); const clip = await p.evaluate(() => navigator.clipboard.readText()); line += ` | copied ${clip}`; }
    } else { line += ` | row: ${await p.locator("#tm-row-in").innerText()}`.replace(/\n/g, " "); if (tag === "d") await p.locator("#s-brand").screenshot({ path: `${OUT}/tm2-${tag}-${host}.png` }); }
    if (tag === "m" && host === "stripe.com") await p.locator("#s-brand").screenshot({ path: `${OUT}/tm2-m-stripe.png` });
    console.log(line);
  }
  console.log(tag, "errors", errs); if (errs.length) process.exitCode = 1;
}
await b.close();
