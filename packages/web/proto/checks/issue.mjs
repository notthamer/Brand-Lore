import { chromium } from "playwright";
import { tmpdir } from "node:os";
import { HOSTS } from "./hosts.mjs";
const OUT = process.env.PROTO_SHOTS || tmpdir();
const b = await chromium.launch();
for (const [w, h, tag] of [[1440, 900, "d"], [390, 844, "m"]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" })); // classic.html's web fonts: answered locally so a slow network cannot time the check out
  const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  for (const host of HOSTS) {
    await p.goto(`http://127.0.0.1:4173/classic.html#brand/${host}`); await p.waitForTimeout(900);
    for (let y = 0; y < 6000; y += 500) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(80); } await p.waitForTimeout(600); await p.evaluate(() => scrollTo(0, 0));
    const info = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, arts: document.querySelectorAll(".cs-art").length, lines: document.querySelectorAll("#cs-lines li").length, ins: document.querySelectorAll(".cs-ins").length }));
    console.log(tag, host, JSON.stringify(info));
    if (tag === "d" && ["stripe.com", "airbnb.com"].includes(host)) await p.screenshot({ path: `${OUT}/cs-${host}.png`, fullPage: true });
    if (tag === "m" && host === "stripe.com") await p.screenshot({ path: `${OUT}/cs-m.png`, fullPage: true });
  }
  console.log(tag, "errors", errs); if (errs.length) process.exitCode = 1;
}
await b.close();
