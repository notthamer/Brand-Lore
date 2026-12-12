/**
 * The blind contact sheet: every ok month's hero screenshot in month order, and nothing else. No detector output
 * reaches the page (no boundaries, components, verdicts or chips), so labels made here can score the detector on
 * brands it was never tuned on. The labeller marks where the design changed and answers four factual questions;
 * the label (rebrand, redesign, no era) is derived from the answers, never picked.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { SnapshotMeta } from "../ingest/types.js";
import { escHtml, jsonForScript } from "./store.js";

export const SHEET_METHOD = "blind contact sheet";
export type YesNo = "yes" | "no" | "unsure";
export type LayoutAnswer = "layout" | "photo" | "unsure";
export type Confidence = "sure" | "likely" | "unsure";
export interface Questions { logo: YesNo; colour: YesNo; typeface: YesNo; layout: LayoutAnswer }
export type Derived = "rebrand" | "redesign" | "no era" | "unclear";

/**
 * The label from the answers. Logo or main colour changed: rebrand. Same identity with a new layout or typeface:
 * redesign (typeface is not in the rebrand rule, so a face change alone reads as a redesign). Only the photo: no
 * era. Anything less certain stays unclear and is not scored.
 */
export function deriveLabel(q: Partial<Questions>): Derived {
  if (q.logo === "yes" || q.colour === "yes") return "rebrand";
  if (q.layout === "layout" || q.typeface === "yes") return "redesign";
  if (q.layout === "photo") return "no era";
  return "unclear";
}

/** The same rule for the page, so the labeller sees the label while answering. A test keeps the two in step. */
export const DERIVE_LABEL_JS = `function deriveLabel(q){if(q.logo==="yes"||q.colour==="yes")return"rebrand";if(q.layout==="layout"||q.typeface==="yes")return"redesign";if(q.layout==="photo")return"no era";return"unclear";}`;

/** A month on the sheet: its label and the hero's path relative to the page. */
export interface SheetMonth { month: string; src: string }
export interface SheetMark { month: string; previous?: string; confidence?: Confidence; questions: Partial<Questions>; note?: string }
/** What the page posts: the labeller's raw answers. */
export interface SheetInput { marks: SheetMark[]; campaigns: { month: string; note?: string }[]; broken: string[] }

export interface LabelFile {
  host: string;
  labelledAt: string;
  method: string;
  labeller: string;
  imageSet: { hash: string; count: number };
  coverage: { from: string; to: string; step: string };
  eras: { start: string; end: string; opening?: "rebrand" | "redesign" }[];
  rebrands: { month: string; previous: string; confidence: Confidence; note: string; questions: Partial<Questions>; derived: "rebrand" | "redesign" }[];
  notRebrands: { month: string; note: string; kind: "photo" | "campaign"; previous?: string; confidence?: Confidence; questions?: Partial<Questions> }[];
  /** Marked changes whose answers derive no label; kept for the labeller, not scored. */
  unresolved: { month: string; previous: string; confidence: Confidence; note?: string; questions: Partial<Questions> }[];
  brokenMonths: string[];
  /** The raw answers, so a later session by the same labeller on the same images resumes them. */
  input: SheetInput;
}

const monthIndex = (m: string) => { const [y, mo] = m.split("-").map(Number); return y * 12 + (mo - 1); };

/** monthly, quarterly, yearly or "every N months", from the most common gap between shown months. */
export function inferStep(months: string[]): string {
  const gaps = new Map<number, number>();
  for (let i = 1; i < months.length; i++) { const g = monthIndex(months[i]) - monthIndex(months[i - 1]); gaps.set(g, (gaps.get(g) ?? 0) + 1); }
  let best = 1, n = -1;
  for (const [g, c] of gaps) if (c > n || (c === n && g < best)) { best = g; n = c; }
  return ({ 1: "monthly", 3: "quarterly", 6: "half-yearly", 12: "yearly" } as Record<number, string>)[best] ?? `every ${best} months`;
}

/**
 * Turn the page's answers into a label file the eval reads. Months not on the sheet are dropped; a mark's
 * previous month is the shown month before it, whatever the page said. Rebrand and redesign marks are era
 * boundaries (rebrands[], as the existing files count them); photo-only marks and campaigns are explicit negatives.
 */
export function buildLabelFile(input: SheetInput, ctx: { host: string; months: string[]; labeller: string; imageSet: { hash: string; count: number }; labelledAt: string }): LabelFile {
  const months = [...new Set(ctx.months)].sort();
  const at = new Map(months.map((m, i) => [m, i]));
  const byMonth = new Map<string, SheetMark>();
  for (const k of input.marks) if ((at.get(k.month) ?? 0) > 0) byMonth.set(k.month, k);
  const marks = [...byMonth.values()].sort((a, b) => (a.month < b.month ? -1 : 1)).map((k) => ({ ...k, previous: months[at.get(k.month)! - 1], confidence: k.confidence ?? ("unsure" as const), questions: { ...k.questions } }));
  const campaigns = [...new Map(input.campaigns.filter((c) => at.has(c.month)).map((c) => [c.month, c])).values()].sort((a, b) => (a.month < b.month ? -1 : 1));
  const broken = [...new Set(input.broken.filter((m) => at.has(m)))].sort();

  const rebrands: LabelFile["rebrands"] = [];
  const notRebrands: LabelFile["notRebrands"] = [];
  const unresolved: LabelFile["unresolved"] = [];
  for (const k of marks) {
    const derived = deriveLabel(k.questions);
    const note = k.note?.trim();
    if (derived === "rebrand" || derived === "redesign") rebrands.push({ month: k.month, previous: k.previous, confidence: k.confidence, note: note || `${derived}, marked between ${k.previous} and ${k.month}`, questions: k.questions, derived });
    else if (derived === "no era") notRebrands.push({ month: k.month, note: note || "only the photo changed", kind: "photo", previous: k.previous, confidence: k.confidence, questions: k.questions });
    else unresolved.push({ month: k.month, previous: k.previous, confidence: k.confidence, ...(note ? { note } : {}), questions: k.questions });
  }
  for (const c of campaigns) notRebrands.push({ month: c.month, note: c.note?.trim() || "campaign or takeover, not a new era", kind: "campaign" });
  notRebrands.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));

  const eras: LabelFile["eras"] = [];
  if (months.length) {
    let start = months[0];
    let opening: "rebrand" | "redesign" | undefined;
    for (const r of rebrands) { eras.push({ start, end: r.previous, ...(opening ? { opening } : {}) }); start = r.month; opening = r.derived; }
    eras.push({ start, end: months[months.length - 1], ...(opening ? { opening } : {}) });
  }
  return {
    host: ctx.host,
    labelledAt: ctx.labelledAt,
    method: SHEET_METHOD,
    labeller: ctx.labeller,
    imageSet: ctx.imageSet,
    coverage: { from: months[0] ?? "", to: months[months.length - 1] ?? "", step: inferStep(months) },
    eras,
    rebrands,
    notRebrands,
    unresolved,
    brokenMonths: broken,
    input: { marks: marks.map(({ month, previous, confidence, questions, note }) => ({ month, previous, confidence, questions, ...(note ? { note } : {}) })), campaigns, broken },
  };
}

/** Ok months with a hero.png under <root>/snapshots, in month order. Gaps and months without a hero are not shown. */
export async function listOkMonths(root: string): Promise<{ month: string; heroPath: string }[]> {
  const dir = join(root, "snapshots");
  let names: string[];
  try { names = await readdir(dir); } catch { return []; }
  const out: { month: string; heroPath: string }[] = [];
  for (const month of names.filter((n) => /^\d{4}-\d{2}$/.test(n)).sort()) {
    try {
      const meta = JSON.parse(await readFile(join(dir, month, "meta.json"), "utf8")) as SnapshotMeta;
      const heroPath = join(dir, month, "hero.png");
      if (meta.status === "ok" && (await stat(heroPath)).isFile()) out.push({ month, heroPath });
    } catch { /* no meta or no hero: not shown */ }
  }
  return out;
}

/** The hero's path relative to a page served from the brand folder's root. */
export const heroSrc = (month: string) => `snapshots/${month}/hero.png`;

/**
 * The sheet page. Only each month's label and image path go in: the projection below drops anything else a
 * caller's objects carry, so no detector field can reach the page by accident. savePath is the POST endpoint
 * (absent: Save downloads the raw answers); savesTo names the file the server will write.
 */
export function renderContactSheet(opts: { host: string; months: SheetMonth[]; prefill?: SheetInput | null; savePath?: string; savesTo?: string }): string {
  const shown = opts.months.map((m) => ({ month: m.month, src: m.src }));
  const data = { host: opts.host, months: shown, prefill: opts.prefill ?? null, save: opts.savePath ?? null, savesTo: opts.savesTo ?? null };
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(opts.host)} · contact sheet</title>
<style>${SHEET_CSS}</style>
<main><h1>${escHtml(opts.host)} <small>${shown.length} screenshots</small></h1><div id="sheet" class="sheet"></div></main>
<aside id="panel"></aside>
<div id="zoom" class="zoom" hidden><b></b><img alt=""></div>
<script id="data" type="application/json">${jsonForScript(data)}</script>
<script>${DERIVE_LABEL_JS}
${SHEET_JS}</script></html>`;
}

const SHEET_CSS = `body{font:14px/1.4 -apple-system,system-ui,sans-serif;margin:0;background:#0b0b0c;color:#e8e8ea;display:grid;grid-template-columns:1fr 400px}
main{padding:16px 20px}h1{font-weight:600;font-size:18px}h1 small{color:#9a9aa0;font-weight:400}
aside{position:sticky;top:0;height:100vh;overflow:auto;border-left:1px solid #222;padding:16px;background:#101012;box-sizing:border-box}
.sheet{display:flex;flex-wrap:wrap;row-gap:16px}
figure{margin:0}.tile{width:230px}.tile img,.pair img{width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top;border-radius:6px;border:1px solid #222;background:#151517;cursor:zoom-in;display:block}
.tile figcaption{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#9a9aa0;margin-top:4px}
.tile.campaign img{outline:2px dashed #f5a623;outline-offset:2px}.tile.broken img{opacity:.3}
.seam{width:22px;margin:0 3px;border:0;border-radius:6px;background:transparent;color:#444;cursor:pointer;font-size:14px}
.seam:hover{background:#1c1c22;color:#aaa}.seam.on{background:#635bff;color:#fff}.seam.sel{box-shadow:0 0 0 2px #fff inset}
button{font:inherit;background:#1b1b1f;color:#e8e8ea;border:1px solid #333;border-radius:7px;padding:4px 9px;cursor:pointer}
.tog{font-size:11px;padding:1px 6px;margin-left:4px;color:#9a9aa0}.tog.on{background:#f5a623;color:#000;border-color:#f5a623}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pair figcaption{font-size:12px;color:#9a9aa0}
fieldset{border:0;padding:0;margin:12px 0 0}legend{padding:0;margin-bottom:4px;color:#c8c8cc}.opt{margin:0 4px 4px 0}.opt.on{background:#e8e8ea;color:#000}
.derived{margin:14px 0 8px;padding:8px;border-radius:8px;background:#1b1b1f}.d-rebrand{background:#3b2f8f}.d-redesign{background:#123a6b}.d-no-era{background:#333}
input{font:inherit;width:100%;box-sizing:border-box;background:#0b0b0c;color:#e8e8ea;border:1px solid #333;border-radius:7px;padding:6px 9px;margin:6px 0}
.list button{margin:0 4px 4px 0;font-size:12px}.chip.sel{box-shadow:0 0 0 2px #fff inset}.row{display:grid;grid-template-columns:70px 1fr;align-items:center;gap:6px}
.save{margin-top:14px;background:#3ecf8e;color:#000;border-color:#3ecf8e}.status{color:#9a9aa0;font-size:12px}.status.err{color:#e5484d}.hint{color:#9a9aa0}
.zoom{position:fixed;inset:0;background:rgba(0,0,0,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;cursor:zoom-out}.zoom[hidden]{display:none}.zoom img{max-width:96vw;max-height:90vh}`;

/** Plain ES5 for the page; no template strings so it can live in this file's template literal. */
const SHEET_JS = String.raw`(function(){
var D=JSON.parse(document.getElementById('data').textContent),M=D.months,at={};M.forEach(function(m,i){at[m.month]=i;});
var S={marks:{},campaigns:{},broken:{}},sel=null,dirty=false,zi=-1;
var YN=[['yes','yes'],['no','no'],['unsure',"can't tell"]];
var Q=[['logo','Did the logo change?',YN],['colour','Did the main colour change?',YN],['typeface','Did the typeface change?',YN],['layout','Did the layout change, or only the photo?',[['layout','layout changed'],['photo','only the photo'],['unsure',"can't tell"]]]];
var CONF=[['sure','sure'],['likely','likely'],['unsure','unsure']];
var MEANING={'rebrand':'rebrand: new logo or main colour','redesign':'redesign: same identity, new layout or typeface','no era':'no era: only the photo changed','unclear':'unclear: answer the questions above'};
if(D.prefill){(D.prefill.marks||[]).forEach(function(k){if(at[k.month]>0)S.marks[k.month]={confidence:k.confidence||null,questions:Object.assign({},k.questions),note:k.note||''};});
(D.prefill.campaigns||[]).forEach(function(c){if(c.month in at)S.campaigns[c.month]={note:c.note||''};});
(D.prefill.broken||[]).forEach(function(b){if(b in at)S.broken[b]=true;});}
function el(tag,attrs,kids){var e=document.createElement(tag);for(var k in attrs||{}){var v=attrs[k];if(k==='text')e.textContent=v;else if(k.slice(0,2)==='on')e[k]=v;else if(v!==undefined&&v!==null)e.setAttribute(k,v);}(kids||[]).forEach(function(c){if(c)e.appendChild(c);});return e;}
var sheet=document.getElementById('sheet'),panel=document.getElementById('panel'),ov=document.getElementById('zoom'),seams={},tiles={},togC={},togB={};
var statusEl=el('p',{'class':'status'});
M.forEach(function(m,i){
if(i>0){var why='design changed between '+M[i-1].month+' and '+m.month;seams[m.month]=el('button',{'class':'seam',title:why,'aria-label':why,onclick:function(){sel=m.month;if(!S.marks[m.month])S.marks[m.month]={confidence:null,questions:{},note:''};touch();}},[el('span',{text:'+'})]);sheet.appendChild(seams[m.month]);}
togC[m.month]=el('button',{'class':'tog',text:'campaign',title:'campaign or takeover, not a new era',onclick:function(){if(S.campaigns[m.month])delete S.campaigns[m.month];else S.campaigns[m.month]={note:''};touch();}});
togB[m.month]=el('button',{'class':'tog',text:'broken',title:'broken capture',onclick:function(){if(S.broken[m.month])delete S.broken[m.month];else S.broken[m.month]=true;touch();}});
tiles[m.month]=el('figure',{'class':'tile'},[el('img',{src:m.src,loading:'lazy',alt:m.month,onclick:function(){zoom(i);}}),el('figcaption',{},[el('b',{text:m.month}),el('span',{},[togC[m.month],togB[m.month]])])]);
sheet.appendChild(tiles[m.month]);});
function fig(month){var i=at[month];return el('figure',{},[el('img',{src:M[i].src,alt:month,onclick:function(){zoom(i);}}),el('figcaption',{text:month})]);}
function choice(label,opts,cur,on){return el('fieldset',{},[el('legend',{text:label})].concat(opts.map(function(o){return el('button',{'class':'opt'+(cur===o[0]?' on':''),text:o[1],onclick:function(){on(o[0]);}});})));}
function status(msg,err){statusEl.className='status'+(err?' err':'');statusEl.textContent=msg||(dirty?'unsaved':(D.savesTo?'saves to '+D.savesTo:''));}
function touch(){dirty=true;refresh();status();}
function refresh(){M.forEach(function(m,i){if(i>0){var s=seams[m.month];s.className='seam'+(S.marks[m.month]?' on':'')+(sel===m.month?' sel':'');s.firstChild.textContent=S.marks[m.month]?'|':'+';}
tiles[m.month].className='tile'+(S.campaigns[m.month]?' campaign':'')+(S.broken[m.month]?' broken':'');togC[m.month].className='tog'+(S.campaigns[m.month]?' on':'');togB[m.month].className='tog'+(S.broken[m.month]?' on':'');});drawPanel();}
function drawPanel(){panel.textContent='';
if(sel&&S.marks[sel]){var k=S.marks[sel],prev=M[at[sel]-1].month,d=deriveLabel(k.questions);
panel.appendChild(el('h2',{text:prev+' → '+sel}));panel.appendChild(el('div',{'class':'pair'},[fig(prev),fig(sel)]));
panel.appendChild(choice('How sure are you the design changed here?',CONF,k.confidence,function(v){k.confidence=v;touch();}));
Q.forEach(function(q){panel.appendChild(choice(q[1],q[2],k.questions[q[0]],function(v){k.questions[q[0]]=v;touch();}));});
panel.appendChild(el('p',{'class':'derived d-'+d.replace(' ','-'),text:'label: '+MEANING[d]}));
var note=el('input',{placeholder:'note (optional)',value:k.note||''});note.oninput=function(){k.note=note.value;dirty=true;status();};panel.appendChild(note);
panel.appendChild(el('button',{text:'remove this mark',onclick:function(){delete S.marks[sel];sel=null;touch();}}));}
else panel.appendChild(el('p',{'class':'hint',text:'Click the gap between two screenshots where the design changed, then answer the questions. Click a screenshot to enlarge it; arrow keys step through months. Mark a month campaign when a takeover or seasonal hero sits inside one design, broken when the capture failed.'}));
var ks=Object.keys(S.marks).sort();panel.appendChild(el('h3',{text:'Marked ('+ks.length+')'}));
panel.appendChild(el('div',{'class':'list'},ks.map(function(m){var d=deriveLabel(S.marks[m].questions);return el('button',{'class':'chip d-'+d.replace(' ','-')+(m===sel?' sel':''),text:m+' '+d+(S.marks[m].confidence?'':' (how sure?)'),onclick:function(){sel=m;refresh();}});})));
var cs=Object.keys(S.campaigns).sort();if(cs.length){panel.appendChild(el('h3',{text:'Campaign or takeover'}));cs.forEach(function(m){var c=S.campaigns[m],inp=el('input',{placeholder:'note (optional)',value:c.note||''});inp.oninput=function(){c.note=inp.value;dirty=true;status();};panel.appendChild(el('label',{'class':'row'},[el('span',{text:m}),inp]));});}
var bs=Object.keys(S.broken).sort();if(bs.length)panel.appendChild(el('p',{text:'Broken capture: '+bs.join(', ')}));
panel.appendChild(el('button',{'class':'save',text:'Save',onclick:save}));panel.appendChild(statusEl);status();}
function payload(){return{marks:Object.keys(S.marks).sort().map(function(m){var k=S.marks[m];return{month:m,previous:M[at[m]-1].month,confidence:k.confidence||undefined,questions:k.questions,note:k.note||undefined};}),
campaigns:Object.keys(S.campaigns).sort().map(function(m){return{month:m,note:S.campaigns[m].note||undefined};}),broken:Object.keys(S.broken).sort()};}
function save(){var body=JSON.stringify(payload());
if(!D.save){var a=el('a',{href:URL.createObjectURL(new Blob([body],{type:'application/json'})),download:D.host+'.sheet-input.json'});a.click();dirty=false;status('downloaded the answers');return;}
fetch(D.save,{method:'POST',headers:{'content-type':'application/json'},body:body}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||String(r.status));dirty=false;status('saved to '+j.path);});}).catch(function(e){status('save failed: '+e.message,true);});}
function zoom(i){zi=i;ov.hidden=false;ov.querySelector('img').src=M[i].src;ov.querySelector('b').textContent=M[i].month+'  ('+(i+1)+' of '+M.length+')';}
ov.onclick=function(){ov.hidden=true;zi=-1;};
document.addEventListener('keydown',function(e){if((e.metaKey||e.ctrlKey)&&e.key==='s'){e.preventDefault();save();return;}if(zi<0)return;
if(e.key==='Escape'){ov.hidden=true;zi=-1;}else if(e.key==='ArrowRight'&&zi<M.length-1)zoom(zi+1);else if(e.key==='ArrowLeft'&&zi>0)zoom(zi-1);});
window.addEventListener('beforeunload',function(e){if(dirty){e.preventDefault();e.returnValue='';}});
refresh();dirty=false;status();})();`;
