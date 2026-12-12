/**
 * The blind swatch picker: for a few seeded months per brand, the hero screenshot and, per role, a shuffled set of
 * candidate colours (or heading faces) pooled from every extraction we hold plus the top palette colours. The page
 * never learns which provider proposed what: provenance stays on the server and goes only into the roles file, so
 * scoring can attribute each human pick later. A labeller can reject all candidates and pick from the full palette.
 */
import { readFile } from "node:fs/promises";
import { deltaE, fontKey, normaliseHex, type BrandSystem, type MonthExtraction, type PaletteEntry } from "../extract/schema.js";
import { seededRandom, seededSample } from "../util/stats.js";
import { escHtml, jsonForScript } from "./store.js";
import type { Confidence } from "./contactsheet.js";

export const SWATCH_METHOD = "blind swatch picker";
/** Candidates closer than this (ΔE_OK) are one swatch: about the just-noticeable difference. */
export const DEDUPE_DELTA_E = 0.02;
/** Palette colours each provider adds to every colour role's candidates. */
export const TOP_PALETTE = 3;
/** Providers whose extractions are pooled, in the order duplicates keep their first spelling. */
export const SWATCH_PROVIDERS = ["brandlore", "dembrandt", "taste"] as const;

export type ColourRole = "primary" | "cta" | "text" | "surface";
export type Role = ColourRole | "heading";
export interface RoleSpec { role: Role; kind: "colour" | "family"; label: string; hint: string; absent?: string }
export const ROLES: RoleSpec[] = [
  { role: "primary", kind: "colour", label: "Brand colour", hint: "The colour that marks this brand (logo, links, highlights). Not the button unless they are the same.", absent: "no distinct brand colour" },
  { role: "cta", kind: "colour", label: "Main button colour", hint: "The fill of the main call-to-action button in the first screen.", absent: "no button" },
  { role: "text", kind: "colour", label: "Text colour", hint: "Body text, not headings or links." },
  { role: "surface", kind: "colour", label: "Page background", hint: "The page behind the content, not a hero photo." },
  { role: "heading", kind: "family", label: "Heading typeface", hint: "Names are set in a neutral font, not in the face itself: compare with the largest headline in the screenshot (click it for full size)." },
];

export interface ProviderBrand { provider: string; brand: BrandSystem }
/** One candidate as the server holds it. sources is the hidden provenance, e.g. "brandlore:primary" or "taste:palette#2". */
export interface Candidate { id: string; hex?: string; family?: string; sources: string[] }
export interface MonthSet { month: string; src: string; roles: Record<Role, Candidate[]>; palette: Candidate[] }
/** What the browser gets: ids and values, nothing else. */
export interface PublicCandidate { id: string; hex?: string; family?: string }
export interface PublicMonth { month: string; src: string; roles: Record<Role, PublicCandidate[]>; palette: PublicCandidate[] }

/** Fisher-Yates driven by a seeded generator: the same seed gives the same order on every machine. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  const rand = seededRandom(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const swatchSeed = (host: string) => `swatches:${host}`;

/** n months from the pool, seeded by host, in month order. */
export function pickSwatchMonths(pool: string[], n: number, host: string): string[] {
  return seededSample([...new Set(pool)].sort(), n, swatchSeed(host));
}

/** A palette's top n by flat hero area, then usage share, then the provider's own order. */
export function topPalette(palette: PaletteEntry[], n: number): PaletteEntry[] {
  return palette.map((p, i) => ({ p, i })).sort((a, b) => (b.p.area ?? -1) - (a.p.area ?? -1) || (b.p.share ?? -1) - (a.p.share ?? -1) || a.i - b.i).slice(0, n).map((x) => x.p);
}

/**
 * Merge colours closer than tol (ΔE_OK) into the first one seen, keeping every source. Input order decides the
 * spelling shown, so it must not depend on anything the page could read provenance from beyond that.
 */
export function dedupeColours(raw: { hex: string; source: string }[], tol = DEDUPE_DELTA_E): { hex: string; sources: string[] }[] {
  const out: { hex: string; sources: string[] }[] = [];
  for (const r of raw) {
    const hex = normaliseHex(r.hex);
    if (!hex) continue;
    const near = out.find((o) => deltaE(o.hex, hex) <= tol);
    if (near) { if (!near.sources.includes(r.source)) near.sources.push(r.source); }
    else out.push({ hex, sources: [r.source] });
  }
  return out;
}

/** The face's first name, unquoted: "\"Inter Variable\", sans-serif" shows as Inter Variable. */
const displayFamily = (family: string) => family.split(",")[0].replace(/["']/g, "").trim();

/** Merge families that key to one face (fontKey), keeping every source; unknown or empty names are dropped. */
export function dedupeFamilies(raw: { family: string; source: string }[]): { family: string; sources: string[] }[] {
  const out: { family: string; key: string; sources: string[] }[] = [];
  for (const r of raw) {
    const family = displayFamily(r.family ?? "");
    if (!family || /^unknown$/i.test(family)) continue;
    const key = fontKey(family);
    const same = out.find((o) => o.key === key);
    if (same) { if (!same.sources.includes(r.source)) same.sources.push(r.source); }
    else out.push({ family, key, sources: [r.source] });
  }
  return out.map(({ family, sources }) => ({ family, sources }));
}

const roleValue = (b: BrandSystem, role: ColourRole) => (role === "cta" ? b.colors.cta : b.colors[role]);

/**
 * The candidate sets for one month: per colour role, every provider's value for that role plus each provider's
 * top palette colours; the full palette of everything; heading and body faces for the typeface. Each set is
 * de-duplicated, shuffled with a seed of host, month and role, and given opaque ids in shuffled order.
 */
export function buildMonthSet(host: string, month: string, src: string, brands: ProviderBrand[]): MonthSet {
  const ided = <T extends object>(items: T[], prefix: string, seed: string) => seededShuffle(items, seed).map((c, i) => ({ id: `${prefix}.${i}`, ...c }));
  const palettes = brands.flatMap((b) => (b.brand.colors.palette ?? []).map((p, i) => ({ hex: p.hex, source: `${b.provider}:palette#${i + 1}` })));
  const roles = {} as Record<Role, Candidate[]>;
  for (const spec of ROLES) {
    const seed = `${host}:${month}:${spec.role}`;
    if (spec.kind === "family") {
      const faces = brands.flatMap((b) => [{ family: b.brand.type?.heading?.family ?? "", source: `${b.provider}:heading` }, { family: b.brand.type?.body?.family ?? "", source: `${b.provider}:body` }]);
      roles[spec.role] = ided(dedupeFamilies(faces), spec.role, seed);
      continue;
    }
    const role = spec.role as ColourRole;
    const own = brands.flatMap((b) => { const v = roleValue(b.brand, role); return v ? [{ hex: v, source: `${b.provider}:${role}` }] : []; });
    const top = brands.flatMap((b) => topPalette(b.brand.colors.palette ?? [], TOP_PALETTE).map((p) => ({ hex: p.hex, source: `${b.provider}:palette#${(b.brand.colors.palette ?? []).indexOf(p) + 1}` })));
    roles[role] = ided(dedupeColours([...own, ...top]), role, seed);
  }
  const allRoles = brands.flatMap((b) => (["primary", "cta", "accent", "text", "surface"] as const).flatMap((r) => { const v = r === "cta" ? b.brand.colors.cta : b.brand.colors[r]; return v ? [{ hex: v, source: `${b.provider}:${r}` }] : []; }));
  const palette = ided(dedupeColours([...palettes, ...allRoles]), "palette", `${host}:${month}:palette`);
  return { month, src, roles, palette };
}

/** The browser's view of the sets: ids and values only. Provenance never leaves the server. */
export function toPublic(sets: MonthSet[]): PublicMonth[] {
  const strip = (c: Candidate): PublicCandidate => (c.family !== undefined ? { id: c.id, family: c.family } : { id: c.id, hex: c.hex });
  return sets.map((s) => ({ month: s.month, src: s.src, roles: Object.fromEntries(ROLES.map((r) => [r.role, (s.roles[r.role] ?? []).map(strip)])) as Record<Role, PublicCandidate[]>, palette: s.palette.map(strip) }));
}

/** Provenance per month and candidate id, for the roles file only. */
export function provenance(sets: MonthSet[]): Record<string, Record<string, string[]>> {
  return Object.fromEntries(sets.map((s) => [s.month, Object.fromEntries([...ROLES.flatMap((r) => s.roles[r.role] ?? []), ...s.palette].map((c) => [c.id, c.sources]))]));
}

/** Every pooled provider's ok extraction for a month, read from <root>/extract/<provider>/<month>.json. */
export async function loadBrands(extractPath: (provider: string, month: string) => string, month: string): Promise<ProviderBrand[]> {
  const out: ProviderBrand[] = [];
  for (const provider of SWATCH_PROVIDERS) {
    try {
      const rec = JSON.parse(await readFile(extractPath(provider, month), "utf8")) as MonthExtraction;
      if (rec.status === "ok" && rec.brand?.colors) out.push({ provider, brand: rec.brand });
    } catch { /* not extracted by this provider */ }
  }
  return out;
}

export type PickKind = "candidate" | "palette" | "custom" | "none" | "absent";
/** What the page posts per month and role. value is a custom hex or family name. */
export interface RawPick { month: string; role: Role; kind: PickKind; id?: string; value?: string; confidence?: Confidence }
export interface Pick { month: string; role: Role; kind: PickKind; id?: string; hex?: string; family?: string; confidence: Confidence; labeller: string }

export interface RolesFile {
  host: string;
  labelledAt: string;
  method: string;
  labeller: string;
  seed: string;
  months: string[];
  imageSet: { hash: string; count: number };
  shownHash: string;
  /** The candidate sets exactly as the page showed them. */
  shown: PublicMonth[];
  picks: Pick[];
  /** Which provider proposed each candidate id. Never sent to the page. */
  provenance: Record<string, Record<string, string[]>>;
}

/**
 * Check the page's picks against the sets it was shown and resolve ids to values on the server's side, so a
 * tampered or stale page cannot write a colour it never offered. One pick per month and role; the last wins.
 */
export function buildRolesFile(picks: RawPick[], ctx: { host: string; labeller: string; sets: MonthSet[]; imageSet: { hash: string; count: number }; shownHash: string; labelledAt: string }): RolesFile {
  const sets = new Map(ctx.sets.map((s) => [s.month, s]));
  const specs = new Map(ROLES.map((r) => [r.role, r]));
  const out = new Map<string, Pick>();
  for (const p of picks) {
    const set = sets.get(p.month);
    const spec = specs.get(p.role);
    if (!set || !spec) throw new Error(`pick for ${p.month} ${p.role} is not on this page`);
    const base = { month: p.month, role: p.role, kind: p.kind, confidence: p.confidence ?? ("unsure" as const), labeller: ctx.labeller };
    let pick: Pick;
    if (p.kind === "candidate" || p.kind === "palette") {
      if (p.kind === "palette" && spec.kind !== "colour") throw new Error(`${p.role} has no palette`);
      const c = (p.kind === "candidate" ? set.roles[p.role] : set.palette).find((x) => x.id === p.id);
      if (!c) throw new Error(`candidate ${p.id} was not shown for ${p.month} ${p.role}`);
      pick = { ...base, id: c.id, ...(c.hex ? { hex: c.hex } : {}), ...(c.family !== undefined ? { family: c.family } : {}) };
    } else if (p.kind === "custom") {
      if (spec.kind === "colour") {
        const hex = normaliseHex(p.value);
        if (!hex) throw new Error(`custom colour ${p.value} for ${p.month} ${p.role} does not parse`);
        pick = { ...base, hex };
      } else {
        const family = (p.value ?? "").trim().slice(0, 80);
        if (!family) throw new Error(`custom typeface for ${p.month} is empty`);
        pick = { ...base, family };
      }
    } else if (p.kind === "absent") {
      if (!spec.absent) throw new Error(`${p.role} cannot be marked absent`);
      pick = base;
    } else pick = base;
    out.set(`${p.month}|${p.role}`, pick);
  }
  const order = (p: Pick) => `${p.month}|${ROLES.findIndex((r) => r.role === p.role)}`;
  return {
    host: ctx.host,
    labelledAt: ctx.labelledAt,
    method: SWATCH_METHOD,
    labeller: ctx.labeller,
    seed: swatchSeed(ctx.host),
    months: ctx.sets.map((s) => s.month),
    imageSet: ctx.imageSet,
    shownHash: ctx.shownHash,
    shown: toPublic(ctx.sets),
    picks: [...out.values()].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)),
    provenance: provenance(ctx.sets),
  };
}

/**
 * The swatch page. It embeds the public view only (toPublic): no provider names, palette names or provenance.
 * prefill is this labeller's earlier picks, as RawPick, so a session resumes.
 */
export function renderSwatches(opts: { host: string; sets: MonthSet[]; prefill?: RawPick[] | null; savePath?: string; savesTo?: string }): string {
  const view = toPublic(opts.sets);
  const roles = ROLES.map(({ role, kind, label, hint, absent }) => ({ role, kind, label, hint, ...(absent ? { absent } : {}) }));
  const data = { host: opts.host, months: view, roles, prefill: opts.prefill ?? null, save: opts.savePath ?? null, savesTo: opts.savesTo ?? null };
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(opts.host)} · swatches</title>
<style>${SWATCH_CSS}</style>
<header><h1>${escHtml(opts.host)} <small>${view.length} months · pick one per role, or none of these</small></h1><button id="save" class="save">Save</button><span id="status" class="status"></span></header>
<main id="months"></main>
<script id="data" type="application/json">${jsonForScript(data)}</script>
<script>${SWATCH_JS}</script></html>`;
}

const SWATCH_CSS = `body{font:14px/1.4 -apple-system,system-ui,sans-serif;margin:0;background:#0b0b0c;color:#e8e8ea}
header{position:sticky;top:0;z-index:2;display:flex;gap:12px;align-items:center;padding:10px 20px;background:#101012;border-bottom:1px solid #222}h1{font-size:16px;font-weight:600;margin:0;flex:1}h1 small{color:#9a9aa0;font-weight:400}
main{padding:0 20px 40px;max-width:1100px}.month{border-bottom:1px solid #222;padding:20px 0}.month h2{font-size:16px}
.hero{width:100%;border:1px solid #222;border-radius:8px;display:block}
.role{margin:18px 0;padding:12px;border:1px solid #222;border-radius:10px;background:#121214}.role.done{border-color:#3ecf8e55}.role h3{margin:0 0 4px;font-size:14px}.hint{color:#9a9aa0;margin:0 0 8px;font-size:12px}
.cands{display:flex;flex-wrap:wrap;gap:8px}button{font:inherit;background:#1b1b1f;color:#e8e8ea;border:1px solid #333;border-radius:8px;padding:5px 10px;cursor:pointer}
.sw{display:flex;flex-direction:column;align-items:center;gap:4px;padding:5px;font:11px ui-monospace,Menlo,monospace}.sw i{display:block;width:56px;height:40px;border-radius:6px;border:1px solid #444}
.sw.on,.fam.on,.opt.on{box-shadow:0 0 0 2px #3ecf8e;border-color:#3ecf8e}.fam{font:15px -apple-system,system-ui,sans-serif}
.opts{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}.more{margin-top:10px;padding-top:10px;border-top:1px dashed #333}
input{font:inherit;background:#0b0b0c;color:#e8e8ea;border:1px solid #333;border-radius:7px;padding:5px 9px}
.save{background:#3ecf8e;color:#000;border-color:#3ecf8e}.status{color:#9a9aa0;font-size:12px}.status.err{color:#e5484d}`;

/** Plain ES5 for the page; no template strings so it can live in this file's template literal. */
const SWATCH_JS = String.raw`(function(){
var D=JSON.parse(document.getElementById('data').textContent),P={},dirty=false,total=D.months.length*D.roles.length;
(D.prefill||[]).forEach(function(p){P[p.month+'|'+p.role]=p;});
var CONF=[['sure','sure'],['likely','likely'],['unsure','unsure']],statusEl=document.getElementById('status'),root=document.getElementById('months');
function el(tag,attrs,kids){var e=document.createElement(tag);for(var k in attrs||{}){var v=attrs[k];if(k==='text')e.textContent=v;else if(k.slice(0,2)==='on')e[k]=v;else if(v!==undefined&&v!==null)e.setAttribute(k,v);}(kids||[]).forEach(function(c){if(c)e.appendChild(c);});return e;}
function status(msg,err){var n=Object.keys(P).length;statusEl.className='status'+(err?' err':'');statusEl.textContent=msg||(n+' of '+total+' answered'+(dirty?', unsaved':'')+(D.savesTo?' · saves to '+D.savesTo:''));}
function setPick(mo,r,sel){var key=mo.month+'|'+r.role,old=P[key]||{};P[key]={month:mo.month,role:r.role,kind:sel.kind,id:sel.id,value:sel.value,confidence:old.confidence};dirty=true;draw();}
function swatch(x,on,fn){return el('button',{'class':'sw'+(on?' on':''),title:x.hex,onclick:fn},[el('i',{style:'background:'+x.hex}),el('span',{text:x.hex})]);}
function choice(label,cur,on){return el('div',{'class':'opts'},[el('span',{'class':'hint',text:label})].concat(CONF.map(function(o){return el('button',{'class':'opt'+(cur===o[0]?' on':''),text:o[1],onclick:function(){on(o[0]);}});})));}
function more(mo,r,p){
if(r.kind==='family'){var inp=el('input',{placeholder:'type the face if you recognise it',value:p.kind==='custom'?p.value:'',size:36});inp.onchange=function(){var v=inp.value.trim();setPick(mo,r,v?{kind:'custom',value:v}:{kind:'none'});};return el('div',{'class':'more'},[inp]);}
var row=el('div',{'class':'cands'});mo.palette.forEach(function(x){row.appendChild(swatch(x,p.kind==='palette'&&p.id===x.id,function(){setPick(mo,r,{kind:'palette',id:x.id});}));});
var hex=el('input',{placeholder:'#RRGGBB',value:p.kind==='custom'?p.value:'',size:10});hex.onchange=function(){var v=hex.value.trim();if(/^#?[0-9a-fA-F]{6}$/.test(v))setPick(mo,r,{kind:'custom',value:(v.charAt(0)==='#'?v:'#'+v).toUpperCase()});else status('enter a colour as #RRGGBB',true);};
var tools=el('div',{'class':'opts'},[el('span',{'class':'hint',text:'or enter it'}),hex]);
if(window.EyeDropper)tools.appendChild(el('button',{text:'pick from screen',onclick:function(){new window.EyeDropper().open().then(function(res){setPick(mo,r,{kind:'custom',value:String(res.sRGBHex).toUpperCase()});}).catch(function(){});}}));
return el('div',{'class':'more'},[el('p',{'class':'hint',text:'Full palette:'}),row,tools]);}
function block(mo,r){var p=P[mo.month+'|'+r.role]||null,c=mo.roles[r.role]||[],other=p&&(p.kind==='none'||p.kind==='palette'||p.kind==='custom');
var box=el('div',{'class':'role'+(p&&p.confidence?' done':'')},[el('h3',{text:r.label}),el('p',{'class':'hint',text:r.hint})]);
var row=el('div',{'class':'cands'});
c.forEach(function(x){var on=!!p&&p.kind==='candidate'&&p.id===x.id,fn=function(){setPick(mo,r,{kind:'candidate',id:x.id});};row.appendChild(r.kind==='family'?el('button',{'class':'fam'+(on?' on':''),text:x.family,onclick:fn}):swatch(x,on,fn));});
if(!c.length)row.appendChild(el('span',{'class':'hint',text:'no candidates'}));box.appendChild(row);
var opts=el('div',{'class':'opts'},[el('button',{'class':'opt'+(other?' on':''),text:r.kind==='family'?"none of these / can't tell":'none of these',onclick:function(){setPick(mo,r,{kind:'none'});}})]);
if(r.absent)opts.appendChild(el('button',{'class':'opt'+(p&&p.kind==='absent'?' on':''),text:r.absent,onclick:function(){setPick(mo,r,{kind:'absent'});}}));
box.appendChild(opts);if(other)box.appendChild(more(mo,r,p));
if(p)box.appendChild(choice('How sure?',p.confidence,function(v){p.confidence=v;dirty=true;draw();}));
return box;}
function draw(){var y=window.scrollY;root.textContent='';D.months.forEach(function(mo,i){var sec=el('section',{'class':'month'},[el('h2',{text:'Month '+(i+1)+' of '+D.months.length+' · '+mo.month}),el('a',{href:mo.src,target:'_blank'},[el('img',{'class':'hero',src:mo.src,alt:mo.month})])]);
D.roles.forEach(function(r){sec.appendChild(block(mo,r));});root.appendChild(sec);});window.scrollTo(0,y);status();}
function save(){var body=JSON.stringify({picks:Object.keys(P).map(function(k){return P[k];})});
if(!D.save){var a=el('a',{href:URL.createObjectURL(new Blob([body],{type:'application/json'})),download:D.host+'.swatch-input.json'});a.click();dirty=false;status('downloaded the answers');return;}
fetch(D.save,{method:'POST',headers:{'content-type':'application/json'},body:body}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||String(r.status));dirty=false;status('saved to '+j.path);});}).catch(function(e){status('save failed: '+e.message,true);});}
document.getElementById('save').onclick=save;
document.addEventListener('keydown',function(e){if((e.metaKey||e.ctrlKey)&&e.key==='s'){e.preventDefault();save();}});
window.addEventListener('beforeunload',function(e){if(dirty){e.preventDefault();e.returnValue='';}});
draw();})();`;
