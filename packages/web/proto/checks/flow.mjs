import { chromium } from "playwright";
import { tmpdir } from "node:os";
const OUT = process.env.PROTO_SHOTS || tmpdir();
const b = await chromium.launch();
for (const [w, h, tag] of [[1440, 900, "d"], [390, 844, "m"]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  await p.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" })); // classic.html's web fonts: answered locally so a slow network cannot time the check out
  const errs = []; p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); }); p.on("pageerror", (e) => errs.push("pageerror " + e.message));
  const sw = () => p.evaluate(() => document.documentElement.scrollWidth);
  await p.goto("http://127.0.0.1:4173/classic.html#home"); await p.waitForTimeout(800); await p.evaluate(() => scrollTo(0, 99999)); await p.waitForTimeout(1800); await p.evaluate(() => scrollTo(0, 0));
  console.log(tag, "home cards", await p.locator(".arm").count(), "sw", await sw());
  await p.screenshot({ path: `${OUT}/home-${tag}.png`, fullPage: true });
  await p.goto("http://127.0.0.1:4173/classic.html#find/stripe.com"); await p.waitForTimeout(4500);
  console.log(tag, "find", await p.locator("#find-title").textContent(), "freq", await p.locator(".freq button").allTextContents(), "sw", await sw());
  await p.screenshot({ path: `${OUT}/find-${tag}.png`, fullPage: true });
  await p.click("#start-btn"); await p.waitForTimeout(500);
  await p.locator('.speed button[data-speed="300"]').click(); await p.waitForTimeout(6000);
  console.log(tag, "draw rail", (await p.locator("#rail").innerText()).replace(/\n/g, " | "), "timer", await p.locator("#timer").textContent(), "sw", await sw());
  await p.screenshot({ path: `${OUT}/draw-${tag}.png`, fullPage: true });
  await p.waitForURL(/#reveal/, { timeout: 90000 }).catch(() => console.log("no reveal yet"));
  await p.waitForTimeout(500);
  console.log(tag, "reveal", await p.locator("#rv-sum").textContent());
  await p.screenshot({ path: `${OUT}/reveal-${tag}.png` });
  await p.goto("http://127.0.0.1:4173/classic.html#find/nike.com"); await p.waitForTimeout(500);
  console.log(tag, "unknown", await p.locator("#find-title").textContent());
  console.log(tag, "errors", errs.slice(0, 8)); if (errs.length) process.exitCode = 1;
}
await b.close();
