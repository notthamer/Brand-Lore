import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { BrandStore } from "../ingest/store.js";
import { normaliseTarget } from "../util/slug.js";
import { log } from "../util/log.js";
import type { ErasFile } from "./run.js";
import type { Labels } from "./eval.js";
import { signatureFieldLabel } from "./signatures.js";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/**
 * The card's muted motion and icon line, never scored: the fields that moved across the boundary, then both months'
 * labels ("?" marks a pattern the month did not measure). An era without signatures says "not built".
 */
export function signatureLine(era: ErasFile["eras"][number], before: string): string {
  const head = "motion / icons (not scored)";
  if (!era.signatureLabels) return `<p class="sig">${head}: not built</p>`;
  const moved = era.signatureChanges?.length ? era.signatureChanges.map((c) => `${esc(signatureFieldLabel(c.field))} ${esc(c.before)} → ${esc(c.after)}`).join(" · ") : "no change";
  const side = (month: string, l: { motion: string; icons: string }) => `${month}: motion ${esc(l.motion)}; icons ${esc(l.icons)}`;
  return `<p class="sig">${head}: ${moved}<br>${side(before, era.signatureLabels.before)}<br>${side(era.start, era.signatureLabels.after)}</p>`;
}

/** One static page: a card per boundary with before/after heroes, score bars, the verdict and label buttons. */
export function renderReview(file: ErasFile, heroPath: (month: string) => string, serve: boolean): string {
  const cards = file.eras.slice(1).map((era, i) => {
    const prev = file.eras[i];
    const bars = Object.entries(file.series.find((s) => s.month === era.start)?.components ?? {}).map(([k, v]) => `<div class="bar"><span>${k}</span><i style="width:${Math.round(v * 100)}%"></i><b>${v.toFixed(2)}</b></div>`).join("");
    const chips = era.changes.map((c) => `<code>${esc(c.component)}: ${esc(c.before)} → ${esc(c.after)}</code>`).join(" ");
    const v = era.verdict;
    return `<section class="card" data-month="${era.start}">
  <header><h2>${prev.end} → ${era.start}${era.between ? ` <small>(between ${era.between[0]} and ${era.between[1]})</small>` : ""}</h2>
    <span class="type ${era.changeType}">${era.changeType ?? ""}</span> <span class="score">score ${era.openingScore.toFixed(2)}${era.openedBy ? ` by ${esc(era.openedBy)}${era.margin !== undefined ? ` (+${era.margin.toFixed(2)})` : ""}` : ""}</span> ${era.confidence ? `<span class="conf ${era.confidence}">${era.confidence}</span>` : ""}${era.confirmation && era.confirmation.status !== "ok" ? ` <span class="conf low">unconfirmed: ${esc(era.confirmation.reason ?? era.confirmation.status)}</span>` : ""}${era.suspectCapture ? ` <span class="conf low">suspect capture: re-capture before believing the owner change</span>` : ""}</header>
  <div class="pair"><figure><img src="${heroPath(prev.end)}" alt="before"><figcaption>${prev.end}</figcaption></figure><figure><img src="${heroPath(era.start)}" alt="after"><figcaption>${era.start}</figcaption></figure></div>
  <div class="chips">${chips}</div>
  <div class="bars">${bars}</div>
  ${signatureLine(era, prev.end)}
  ${v ? `<p class="verdict"><b>vision: ${esc(v.verdict)}</b> (${esc(v.confidence)}) ${esc(v.note)}<br>${v.changes.map(esc).join(" · ")}</p>` : ""}
  ${era.voice ? `<p class="voice"><b>voice:</b> ${esc(era.voice.tone.join(", "))} · ${esc(era.voice.person)} · ${esc(era.voice.category_phrase)} · ${esc(era.voice.one_line)}</p>` : ""}
  ${era.insights ? `<p class="insights">nav ${era.insights.sprawl.navLinks} links${era.insights.sprawl.hasPricing ? " · pricing" : ""}${era.insights.sprawl.hasEnterprise ? " · enterprise" : ""}${era.insights.sprawl.hasDocs ? " · docs" : ""} · ${esc(era.insights.tech.frameworks.join(", ") || "stack unknown")} · audience ${esc(era.insights.audience.label)}${era.insights.layout ? ` · hero ${era.insights.layout.composition}, ink ${Math.round(era.insights.layout.inkCoverage * 100)}%` : ""}${era.insights.contrast ? ` · text contrast ${era.insights.contrast.text}${era.insights.contrast.textAA ? "" : " (fails AA)"}` : ""}${era.insights.typeScale ? ` · ${era.insights.typeScale.maxHeadingPx}px heading, ${era.insights.typeScale.families ?? "?"} faces` : ""}${era.insights.pageHeightPx ? ` · page ${era.insights.pageHeightPx}px` : ""}${era.insights.socialProof.length ? ` · logos: ${esc(era.insights.socialProof.slice(0, 6).join(", "))}` : ""}</p>` : ""}
  ${era.voiceDrift ? `<p class="insights">voice drift: tone overlap ${era.voiceDrift.toneOverlap}${era.voiceDrift.audienceChanged ? " · audience changed" : ""}${era.voiceDrift.categoryChanged ? " · category changed" : ""}${era.voiceDrift.personChanged ? " · person changed" : ""}</p>` : ""}
  <div class="actions"><button data-kind="rebrands">confirm rebrand</button><button data-kind="notRebrands">reject</button><input placeholder="note"></div>
</section>`;
  }).join("\n");
  const transients = file.transients.map((t) => `<li>${t.month} score ${t.score.toFixed(2)}: ${t.changes.map((c) => `${esc(c.component)} ${esc(c.before)}→${esc(c.after)}`).join(", ")} <small>${esc(t.reason)}</small></li>`).join("");
  const js = serve
    ? `document.querySelectorAll('.card').forEach(card=>{card.querySelectorAll('button').forEach(btn=>btn.onclick=async()=>{const note=card.querySelector('input').value;const r=await fetch('/label',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:btn.dataset.kind,month:card.dataset.month,note})});card.classList.add(r.ok?'saved':'error');});});`
    : `document.querySelectorAll('.card').forEach(card=>{card.querySelectorAll('button').forEach(btn=>btn.onclick=()=>{const note=card.querySelector('input').value;navigator.clipboard.writeText(JSON.stringify({kind:btn.dataset.kind,month:card.dataset.month,note,source:'review'}));card.classList.add('saved');});});`;
  return `<!doctype html><meta charset="utf-8"><title>${esc(file.host)} eras review</title>
<style>body{font:14px/1.4 -apple-system,system-ui,sans-serif;margin:24px;background:#0b0b0c;color:#e8e8ea}h1{font-weight:600}.card{border:1px solid #222;border-radius:12px;padding:16px;margin:16px 0;background:#121214}.card.saved{border-color:#3ecf8e}.card.error{border-color:#e5484d}header{display:flex;gap:12px;align-items:baseline}h2{margin:0;font-size:16px}.type{padding:2px 8px;border-radius:999px;background:#222;font-size:12px}.type.rebrand{background:#635bff}.type.redesign{background:#0070f3}.type.refresh{background:#444}.type.ownership_change{background:#e5484d}.score,.conf{font-size:12px;color:#9a9aa0}.conf.high{color:#3ecf8e}.conf.low{color:#e5484d}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}figure{margin:0}img{width:100%;border-radius:8px;border:1px solid #222}figcaption{font-size:12px;color:#9a9aa0;margin-top:4px}.chips code{background:#1b1b1f;padding:2px 6px;border-radius:6px;margin-right:6px;font-size:12px}.bars{display:grid;grid-template-columns:repeat(4,1fr);gap:6px 16px;margin:12px 0}.bar{display:grid;grid-template-columns:56px 1fr 36px;align-items:center;gap:6px;font-size:12px}.bar i{display:block;height:6px;background:#635bff;border-radius:3px}.bar b{text-align:right;font-weight:400;color:#9a9aa0}.verdict,.voice,.insights{color:#c8c8cc;font-size:13px}.sig{color:#7a7a80;font-size:12px}.actions{display:flex;gap:8px;margin-top:8px}button{background:#1b1b1f;color:#e8e8ea;border:1px solid #333;border-radius:8px;padding:6px 10px;cursor:pointer}input{flex:1;background:#0b0b0c;color:#e8e8ea;border:1px solid #333;border-radius:8px;padding:6px 10px}ul{color:#9a9aa0}</style>
<h1>${esc(file.host)} · ${file.eras.length} eras · ${file.transients.length} transient · DNA ${file.dna.colors.map(esc).join(" ")} ${file.dna.fonts.map(esc).join(" ")}</h1>
${file.confirmation ? `<p class="insights">vision check: ${file.confirmation.judged}/${file.confirmation.requested} boundaries judged${file.confirmation.failed ? `, ${file.confirmation.failed} failed` : ""}${file.partial ? " · <b>partial file: confirmation stopped early</b>" : ""}${file.headlines?.status === "unavailable" ? ` · headlines unavailable (${esc(file.headlines.reason ?? "")})` : ""}</p>` : ""}
<p>${file.eras.map((e) => `<span class="type ${e.changeType ?? ""}">${e.start} → ${e.end}</span>`).join(" ")}</p>
${cards}
<h2>Repositioning (copy moved, visuals did not)</h2><ul>${file.repositionings.map((r) => `<li>${r.month}: “${esc(r.before.slice(0, 80))}” → “${esc(r.after.slice(0, 80))}”</li>`).join("") || "<li>none</li>"}</ul>
<h2>Minor (not supported by the vision check)</h2><ul>${(file.minor ?? []).map((m) => `<li>${m.month} score ${m.score.toFixed(2)}${m.openedBy ? ` by ${esc(m.openedBy)}` : ""}${m.suspectCapture ? " · suspect capture" : ""}: ${m.changes.map((c) => `${esc(c.component)} ${esc(c.before)}→${esc(c.after)}`).join(", ")} <small>${esc(m.note)}</small></li>`).join("") || "<li>none</li>"}</ul>
<h2>Transients (not eras)</h2><ul>${transients || "<li>none</li>"}</ul>
<p>cadence: ${file.cadence.eras} eras, mean ${file.cadence.meanEraMonths} months each${file.cadence.lastBoundary ? `, last rebrand ${file.cadence.lastBoundary} (${file.cadence.monthsSinceLastBoundary} months ago)` : ""}</p>
<script>${js}</script>`;
}

export async function writeReview(opts: { url: string; out?: string; serve?: boolean; labelsDir?: string }): Promise<string> {
  const target = normaliseTarget(opts.url);
  const store = new BrandStore(join(opts.out ?? "data", target.slug));
  const file = JSON.parse(await readFile(join(store.root, "eras.json"), "utf8")) as ErasFile;
  const html = renderReview(file, (m) => relative(store.root, join(store.monthDir(m), "hero.png")), Boolean(opts.serve));
  const path = join(store.root, "review.html");
  await writeFile(path, html);
  log.info(`wrote ${path}`);
  if (!opts.serve) return path;

  const labelsPath = join(opts.labelsDir ?? "eval/labels", `${target.host}.json`);
  const server = createServer(async (req, res) => {
    try {
      const url = req.url ?? "/";
      if (req.method === "POST" && url === "/label") {
        let body = ""; for await (const chunk of req) body += chunk;
        const { kind, month, note } = JSON.parse(body) as { kind: "rebrands" | "notRebrands"; month: string; note?: string };
        let labels: Labels;
        try { labels = JSON.parse(await readFile(labelsPath, "utf8")) as Labels; } catch { labels = { host: target.host, rebrands: [], notRebrands: [] }; }
        const list = labels[kind] as { month: string; note?: string; source?: string; confidence?: string }[];
        if (!list.some((x) => x.month === month)) list.push(kind === "rebrands" ? { month, confidence: "review", note: note || "confirmed in review", source: "review" } : { month, note: note || "rejected in review", source: "review" });
        await writeFile(labelsPath, JSON.stringify(labels, null, 2) + "\n");
        log.info(`label: ${kind} ${month}${note ? ` (${note})` : ""} → ${labelsPath}`);
        res.writeHead(204); res.end(); return;
      }
      const filePath = url === "/" ? path : join(store.root, decodeURIComponent(url.split("?")[0]));
      if (!filePath.startsWith(store.root)) { res.writeHead(403); res.end(); return; }
      const data = await readFile(filePath);
      res.writeHead(200, { "content-type": filePath.endsWith(".html") ? "text/html; charset=utf-8" : filePath.endsWith(".png") ? "image/png" : "application/octet-stream" });
      res.end(data);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  log.info(`review at http://127.0.0.1:${port}/  (confirm/reject writes ${labelsPath}; Ctrl-C to stop)`);
  await new Promise(() => {});
  return path;
}
