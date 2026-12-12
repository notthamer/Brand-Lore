import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chroma, contrastRatio, deltaE, isNeutral, lightness, normaliseHex, radiusBucket, shadowDepth, type BrandSystem, type PaletteEntry } from "../../extract/schema.js";
import { pickCta, type CtaCandidate } from "../../extract/cta.js";
import { pacedFetch } from "../../util/pace.js";

export const DEMBRANDT_TIMEOUT_MS = 180_000;

/** Tiny static server for the bundle directory, bound to localhost. */
export async function startStaticServer(root: string): Promise<{ port: number; url: string; close: () => Promise<void> }> {
  const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".js": "text/javascript" };
  const server: Server = createServer(async (req, res) => {
    try {
      const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^(\.\.[/\\])+/, "");
      const file = join(root, path);
      if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
      await stat(file);
      res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
      res.end(await readFile(file));
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { port, url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(() => r())) };
}

/** Dembrandt's documented exit code for a failed cloud sync (`--key` or DEMBRANDT_KEY): the extraction itself is fine and the JSON is whole. */
export const DEMBRANDT_SYNC_FAILED_EXIT = 3;

/**
 * Dembrandt's stdout and exit code as a result, or the reason it is not one (#4). With `--json-only` a failed
 * extraction or a timeout prints `{url, error:{code, message}}` and exits non-zero (2, 4, 67), which used to be
 * accepted and normalised into black-and-white tokens. Rejected: any non-zero exit except 3, an `error` field on
 * output that is not a whole result (a future result that carries its own `error` beside meta.schemaVersion,
 * colors and typography is kept), no JSON, and JSON without colors or typography.
 */
export function parseDembrandtOutput(code: number | null, stdout: string, stderr: string): DembrandtResult {
  const tail = stderr.split("\n").filter(Boolean).slice(-3).join(" | ").slice(0, 300);
  const start = stdout.indexOf("{");
  let parsed: unknown;
  if (start >= 0) { try { parsed = JSON.parse(stdout.slice(start)); } catch { parsed = undefined; } }
  const obj = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown> & DembrandtResult) : undefined;
  const whole = Boolean(obj?.meta?.schemaVersion && obj.colors && obj.typography);
  if (obj?.error && !whole) {
    const e = obj.error as { code?: string; message?: string } | string;
    const what = typeof e === "object" ? `${e.code ?? "error"}: ${(e.message ?? "").split("\n")[0]}` : String(e);
    throw new Error(`dembrandt ${what.slice(0, 300)} (exit ${code})`);
  }
  if (code !== 0 && code !== DEMBRANDT_SYNC_FAILED_EXIT) throw new Error(`dembrandt exited ${code}${tail ? `: ${tail}` : ""}`);
  if (!obj) throw new Error(`dembrandt returned no JSON (exit ${code})${tail ? `; stderr: ${tail}` : ""}`);
  if (!obj.colors || !obj.typography) throw new Error(`dembrandt output has no ${obj.colors ? "typography" : "colors"} (exit ${code}; keys ${Object.keys(obj).slice(0, 8).join(", ")})`);
  return obj;
}

/** Run the pinned dembrandt CLI against a URL and return its raw JSON; rejects when Dembrandt did not extract (#4). */
export async function runDembrandt(url: string, opts: { cwd: string; timeoutMs?: number } ): Promise<DembrandtResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("npx", ["dembrandt", url, "--json-only", "--no-headed-fallback"], { cwd: opts.cwd, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`dembrandt timed out after ${(opts.timeoutMs ?? DEMBRANDT_TIMEOUT_MS) / 1000}s`)); }, opts.timeoutMs ?? DEMBRANDT_TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try { resolve(parseDembrandtOutput(code, out, err)); } catch (e) { reject(e); }
    });
  });
}

// ---- Dembrandt JSON (only what we read; schemaVersion 1.19.0, dembrandt 0.39.2) ----

export interface DembrandtResult {
  meta?: { dembrandtVersion?: string; schemaVersion?: string };
  siteName?: string;
  logo?: { source?: string; inline?: boolean; markup?: string; dataUri?: string; url?: string; type?: string };
  favicons?: { url?: string; dataUri?: string }[];
  colors?: {
    semantic?: { background?: string; text?: string; primary?: string; accent?: string };
    semanticEvidence?: Record<string, { decision?: string; rule?: string; reason?: string }>;
    palette?: { color?: string; normalized?: string; count?: number; confidence?: string; role?: string; tokens?: string[] }[];
  };
  typography?: { styles?: { context?: string; count?: number; family?: string; fallbacks?: string; weight?: number | string; size?: string; lineHeight?: string | null; spacing?: string | null; transform?: string | null }[] };
  spacing?: { scaleType?: string; commonValues?: { numericValue?: number; count?: number }[] };
  borders?: { combinations?: { width?: string; style?: string; color?: string; count?: number; confidence?: string }[] };
  motion?: DembrandtMotion;
  borderRadius?: { values?: { value?: string; count?: number; confidence?: string; numericValue?: number; elements?: string[] }[] };
  shadows?: { shadow?: string; count?: number }[];
  gradients?: unknown[];
  components?: { buttons?: { text?: string; confidence?: string; count?: number; states?: { default?: { backgroundColor?: string; color?: string; borderRadius?: string; boxShadow?: string } } }[] };
  /** Icon libraries Dembrandt recognised: `{name: "SVG Icons", type: "svg"}`, `{name: "Font Awesome", type: "icon-font", version: "3"}`. */
  iconSystem?: DembrandtIconSystem[];
}

/**
 * Dembrandt's motion block as cached (dembrandt 0.39.2). Every field is optional and read defensively: durations
 * carry `value` ("0.16s") and `ms` (160) per distinct value; animation easings can be cut at their first comma
 * (`cubic-bezier(0.33`); `animations` is capped and lists build-hashed names; contexts are keyed by where the
 * transitions sit (button, link, nav, hero, card, media, input, overlay, modal).
 */
export interface DembrandtMotion {
  durations?: { value?: string; ms?: number; count?: number }[];
  /** type is Dembrandt's own family: ease, linear, ease-in, ease-out, ease-in-out, spring, custom. */
  easings?: { value?: string; type?: string; count?: number }[];
  animations?: { name?: string; duration?: string; easing?: string; count?: number; contexts?: string[] }[];
  contexts?: Record<string, { count?: number; durations?: string[]; easing?: string; easingType?: string; props?: string[] }>;
  /** Hover state minus rest state of sampled interactive elements; pattern is color-shift, fade-in, fade-out or transform. */
  interactiveDeltas?: { tag?: string; text?: string; pattern?: string; delta?: Record<string, { from?: string; to?: string }> }[];
}

export interface DembrandtIconSystem { name?: string; type?: string; version?: string }

const HEADING_CONTEXTS = new Set(["display", "heading-1", "heading-2", "heading-3"]);
const BODY_CONTEXTS = new Set(["body", "text", "paragraph"]);

/**
 * What a CSS custom property's name says its colour is for. The site's own vocabulary beats usage counting:
 * `--accentColor`, `--color-brand-bg` and `--palette-text-brand` name the brand colour; `--geist-background`
 * and `--color-bg-primary` name the surface; `--textColor` and `--geist-foreground` name the ink. Inside a
 * bg or text token, "primary" means the main one of that category, not the brand; a bare `--primary`,
 * `--color-primary`, `--bs-primary` or `--mdc-theme-primary` is the primary colour itself (strength 1 below).
 */
export function tokenRole(name: string): "brand" | "cta" | "surface" | "text" | "link" | undefined {
  const n = name.replace(/^-+/, "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
  if (/hover|active|pressed|focus|disabled|placeholder|inverse|invert|overlay|tooltip|scrollbar|handle|slider|\d{3}\b/.test(n)) return undefined;
  if (/(^|[-_])(button|btn|cta|action)([-_]|$)/.test(n) && /(bg|background|solid|fill)/.test(n)) return "cta";
  if (/brand|(^|[-_])accent(color)?([-_]|$)/.test(n) && !/accents?[-_]?\d/.test(n)) return "brand";
  if (/(^|[-_])(bg|background|surface|canvas)([-_]|$)|backgroundcolor|background$/.test(n) && !/(button|btn|cta|secondary|tertiary|selected|level-?[1-9]|panel|card|subcard|input|chip|badge)/.test(n)) return "surface";
  if (/(^|[-_])(text|fg|foreground|ink)([-_]|$)|textcolor|foreground$/.test(n) && !/(secondary|tertiary|quaternary|selected|link|button|on[-_]|media|muted|subtle|error|success|warning)|(primary|accent|brand|destructive|card|popover)[-_]foreground/.test(n)) return "text";
  if (/(^|[-_])link([-_]|$)|linkcolor/.test(n)) return "link";
  if (BARE_PRIMARY.test(n)) return "brand";
  return undefined;
}

/** `--primary`, `--color-primary`, `--primary-color`, `--bs-primary`, `--mdc-theme-primary`, `--ion-color-primary`: the primary colour itself, with an optional one-word prefix. */
const BARE_PRIMARY = /^(?:[a-z0-9]+-)?(?:colou?r-|theme-)?primary(?:-colou?r)?$/;

/** A token that names the brand colour itself (`--accentColor`, `--color-brand-bg`) outranks one that names a use of it (`--palette-border-brand`, `--stripeAccentDark`) or a bare primary. */
const CORE_BRAND_NAME = /(brand|accent)(-?(color|colour|primary|bg|base|default))?$/;
const BRAND_USE = /border|text|icon|status|stroke|outline|fill|dark|light|white|black|on-|hover|selected|secondary|tertiary|subdued|quiet|translucent|surface|mode/;
const isCoreBrand = (t: string) => CORE_BRAND_NAME.test(t) && !BRAND_USE.test(t);

/**
 * Roles the page's own tokens declare. Only the brand and CTA colours are taken from tokens: they are chromatic
 * and distinctive, so the nearest-bucket attribution Dembrandt uses is safe. Surface and text are not: Dembrandt
 * attributes `--geist-background` (#fff) to the #ebebeb bucket too, and a shade off is a false surface change.
 * Neutral and barely used colours never qualify, so shadcn's navy `--primary` cannot become the brand.
 */
export function rolesFromTokens(palette: { hex: string; share: number; tokens: string[] }[]): Partial<Record<"brand" | "cta", { hex: string; token: string }>> {
  const best: Partial<Record<"brand" | "cta", { hex: string; token: string; strength: number; chroma: number; n: number }>> = {};
  for (const p of palette) {
    if (isNeutral(p.hex) || p.share < TOKEN_MIN_SHARE) continue;
    const byRole = new Map<"brand" | "cta", string[]>();
    for (const t of p.tokens) { const r = tokenRole(t); if (r === "brand" || r === "cta") byRole.set(r, [...(byRole.get(r) ?? []), t]); }
    for (const [r, toks] of byRole) {
      const normalised = toks.map((t) => t.replace(/^-+/, "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase());
      const strength = r === "brand" && normalised.some(isCoreBrand) ? 2 : 1;
      const c = chroma(p.hex);
      const cur = best[r];
      // Among brand tokens: a core name first, then the most saturated colour (Stripe's navy "accentDark" loses to blurple).
      const better = !cur || strength > cur.strength || (strength === cur.strength && (c > cur.chroma + 0.02 || (Math.abs(c - cur.chroma) <= 0.02 && toks.length > cur.n)));
      if (better) best[r] = { hex: p.hex, token: normalised.some(isCoreBrand) ? toks[normalised.findIndex(isCoreBrand)] : toks[0], strength, chroma: c, n: toks.length };
    }
  }
  const out: Partial<Record<"brand" | "cta", { hex: string; token: string }>> = {};
  for (const [k, v] of Object.entries(best)) if (v) out[k as "brand"] = { hex: v.hex, token: v.token };
  return out;
}
/** A token-elected brand or CTA colour must be in real use; a hover shade declared once is not the brand. */
export const TOKEN_MIN_SHARE = 0.005;
/** The weak primary tier needs a clearly chromatic colour; a tinted grey at 0.5% is not a brand. */
export const WEAK_MIN_CHROMA = 0.08;
/** A declared theme-color counts when a palette colour in use sits this close to it. */
export const THEME_MATCH_DELTA = 0.05;
/** The primary candidate band: not near-black, not near-white, unless the colour is saturated enough to read as a brand at any lightness (Snapchat yellow). */
export const BAND_WAIVER_CHROMA = 0.12;

export type PrimaryConfidence = "token" | "share" | "cta" | "weak" | "monochrome";

/** What Stage 1 measured about the main button (the old single probe), used when no candidate list was recorded. */
export interface CtaHint { text: string; backgroundColor: string; borderRadius?: string; boxShadow?: string; height?: number }
/** One of the buttons Stage 1 measured at capture (`facts.ctaCandidates`), scored here with the shared scorer. */
export interface CtaCaptureCandidate { text: string; href?: string; className?: string; type?: string; area?: number; top?: number; height?: number; backgroundColor: string; color?: string; borderRadius?: string; boxShadow?: string; fontWeight?: string }
export interface NormaliseHints {
  cta?: CtaHint;
  ctaCandidates?: CtaCaptureCandidate[];
  buttonRadii?: Record<string, number>;
  /** `<meta name="theme-color">` of the page, normalised; a declared signal ahead of the ink fallback. */
  themeColor?: string;
  viewportHeight?: number;
}

/** A button whose corner radius is at least half its height is a pill, whether the CSS says 16.5px or 9999px. */
export function pillByProportion(radiusCss: string | undefined, height: number | undefined): boolean {
  if (!radiusCss || !height) return false;
  const px = parseFloat(radiusCss);
  return Number.isFinite(px) && px >= height / 2 - 1;
}

/** `<meta name="theme-color" content="…">`: the variant without a media query first, else the first one. */
export function themeColorFromHtml(html: string): string | undefined {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /\bname\s*=\s*["']?theme-color\b/i.test(t));
  const pick = metas.find((t) => !/\bmedia\s*=/i.test(t)) ?? metas[0];
  const content = pick ? /\bcontent\s*=\s*["']([^"']+)["']/i.exec(pick)?.[1] : undefined;
  return normaliseHex(content) ?? undefined;
}

type PoolEntry = CtaCandidate & { radius?: string; shadow?: string; origin: "dembrandt" | "capture" };

function dembrandtCandidates(raw: DembrandtResult): PoolEntry[] {
  return (raw.components?.buttons ?? []).map((b) => ({
    text: b.text ?? "", bg: b.states?.default?.backgroundColor ?? "", radius: b.states?.default?.borderRadius, shadow: b.states?.default?.boxShadow,
    count: b.count ?? 1, confidence: b.confidence, origin: "dembrandt" as const,
  }));
}

function captureCandidates(hints: NormaliseHints): PoolEntry[] {
  const list = hints.ctaCandidates?.length ? hints.ctaCandidates : hints.cta ? [{ text: hints.cta.text, backgroundColor: hints.cta.backgroundColor, borderRadius: hints.cta.borderRadius, boxShadow: hints.cta.boxShadow, height: hints.cta.height }] : [];
  return list.map((c) => ({ text: c.text, href: c.href, className: c.className, type: c.type, area: c.area, top: c.top, height: c.height, bg: c.backgroundColor, fontWeight: c.fontWeight, radius: c.borderRadius, shadow: c.boxShadow, origin: "capture" as const }));
}

/** The most used palette colour that reads against the surface: the ink when Dembrandt names none. */
function readableInk(palette: PaletteEntry[], surface: string): string | undefined {
  const others = palette.filter((p) => p.hex !== surface).sort((a, b) => (b.share ?? 0) - (a.share ?? 0));
  return others.find((p) => contrastRatio(p.hex, surface) >= 4.5)?.hex ?? [...others].sort((a, b) => contrastRatio(b.hex, surface) - contrastRatio(a.hex, surface))[0]?.hex;
}

export function normaliseDembrandt(raw: DembrandtResult, hints: NormaliseHints = {}): BrandSystem {
  const sem = raw.colors?.semantic ?? {};
  const palette: PaletteEntry[] = [];
  const tokensByHex = new Map<string, string[]>();
  const total = (raw.colors?.palette ?? []).reduce((s, p) => s + (p.count ?? 0), 0) || 1;
  for (const p of raw.colors?.palette ?? []) {
    const hex = normaliseHex(p.normalized ?? p.color);
    if (!hex) continue;
    if (!palette.some((q) => q.hex === hex)) palette.push({ hex, name: p.role || undefined, share: +((p.count ?? 0) / total).toFixed(4) });
    if (p.tokens?.length) tokensByHex.set(hex, [...(tokensByHex.get(hex) ?? []), ...p.tokens]);
  }
  const declared = rolesFromTokens(palette.map((p) => ({ hex: p.hex, share: p.share ?? 0, tokens: tokensByHex.get(p.hex) ?? [] })));
  // Surface and ink when Dembrandt names none: the most used colour is the surface on a light page and a dark one
  // alike (the lightest colour is the button on a dark page); the ink is the most used colour that reads on it.
  const byShare = [...palette].sort((a, b) => (b.share ?? 0) - (a.share ?? 0));
  const surface = normaliseHex(sem.background) ?? byShare[0]?.hex ?? "#FFFFFF";
  const text = normaliseHex(sem.text) ?? readableInk(palette, surface) ?? "#000000";
  // primary candidates: chromatic, not a role, inside the lightness band unless saturated enough to be read at
  // any lightness (chroma ≥ 0.12: #FFFC00 in, a yellow-100 tint out).
  const inBand = (hex: string) => (lightness(hex) < 0.92 && lightness(hex) > 0.08) || chroma(hex) >= BAND_WAIVER_CHROMA;
  const chromatic = palette.filter((p) => !isNeutral(p.hex) && p.hex !== surface && p.hex !== text && p.hex !== "#0000EE" && inBand(p.hex));
  // CTA: Dembrandt's buttons and the buttons measured at capture, one scorer, one pool; only a background that
  // is the surface is out, so a white button on a dark page and a button in the ink colour both qualify.
  const ctaBtn = pickCta([...dembrandtCandidates(raw), ...captureCandidates(hints)], { surface, viewportHeight: hints.viewportHeight });
  const cta = declared.cta?.hex ?? ctaBtn?.bg ?? (raw.colors?.semanticEvidence?.primary?.rule === "cta" ? normaliseHex(sem.primary) ?? undefined : undefined);
  const wellUsed = chromatic.filter((p) => (p.share ?? 0) >= 0.03);
  // Brand colour, in order: the site's own brand token; the most saturated colour with ≥ 3% usage; a chromatic
  // CTA (Airbnb's Rausch sits on buttons at 1–3% of elements but is unmistakably the brand); a declared
  // theme-color that is in use; the most saturated chromatic colour above the token floor (weak); else the
  // brand is monochrome and the primary is the ink colour. The confidence is written for the detector.
  const ctaChromatic = cta && !isNeutral(cta) && cta !== surface ? cta : undefined;
  const weakPool = chromatic.filter((p) => (p.share ?? 0) >= TOKEN_MIN_SHARE && chroma(p.hex) >= WEAK_MIN_CHROMA).sort((a, b) => chroma(b.hex) - chroma(a.hex));
  const theme = hints.themeColor ? normaliseHex(hints.themeColor) : null;
  const themePick = theme && !isNeutral(theme) ? weakPool.find((p) => deltaE(p.hex, theme) <= THEME_MATCH_DELTA) : undefined;
  let primary: string;
  let confidence: PrimaryConfidence;
  let definition: string;
  if (declared.brand) { primary = declared.brand.hex; confidence = "token"; definition = `brand token ${declared.brand.token}`; }
  else if (wellUsed.length) { primary = [...wellUsed].sort((a, b) => chroma(b.hex) - chroma(a.hex))[0].hex; confidence = "share"; definition = "most saturated colour with ≥3% usage; cta kept separately"; }
  else if (ctaChromatic) { primary = ctaChromatic; confidence = "cta"; definition = "chromatic CTA colour (no colour above 3% usage)"; }
  else if (themePick) { primary = themePick.hex; confidence = "weak"; definition = `declared theme-color ${theme} in use at ${((themePick.share ?? 0) * 100).toFixed(1)}%`; }
  else if (weakPool.length) { primary = weakPool[0].hex; confidence = "weak"; definition = `most saturated chromatic colour above the ${TOKEN_MIN_SHARE * 100}% floor (${((weakPool[0].share ?? 0) * 100).toFixed(1)}%)`; }
  else { primary = text; confidence = "monochrome"; definition = "monochrome brand: primary is the ink (text) colour"; }
  // accent = the most saturated chromatic colour that is actually used (≥ 2% share), never a stray like default link blue.
  const used = chromatic.filter((p) => p.hex !== primary && (p.share ?? 0) >= 0.02);
  const accent = used.sort((a, b) => chroma(b.hex) - chroma(a.hex))[0]?.hex ?? normaliseHex(sem.accent) ?? primary;

  const styles = raw.typography?.styles ?? [];
  const px = (s: { size?: string }) => parseFloat(String(s.size ?? "0")) || 0;
  const isMono = (s: { family?: string; fallbacks?: string }) => /mono|code|courier|menlo|consolas/i.test(`${s.family ?? ""} ${s.fallbacks ?? ""}`);
  // Heading = the largest display/heading style (count favours repeated small labels); body = the most
  // used body style that is not a code font, since code samples are not the brand's body face.
  const headings = styles.filter((s) => HEADING_CONTEXTS.has(s.context ?? ""));
  const h = [...headings].sort((a, c) => px(c) - px(a) || (c.count ?? 0) - (a.count ?? 0))[0] ?? styles[0];
  const bodies = styles.filter((s) => BODY_CONTEXTS.has(s.context ?? ""));
  const b = [...bodies].filter((s) => !isMono(s)).sort((a, c) => (c.count ?? 0) - (a.count ?? 0))[0] ?? bodies[0] ?? h;
  const font = (s?: { family?: string; fallbacks?: string; weight?: number | string }) => ({
    family: s?.family ?? "unknown",
    cssFamily: s ? [s.family, s.fallbacks].filter(Boolean).join(", ") : undefined,
    weight: s?.weight !== undefined ? String(s.weight) : undefined,
  });

  // Radius: the main call-to-action's corners when a CTA button was found (what a designer reads as the brand's
  // shape, and what Taste reports), else the most common confident radius on the page.
  const common = [...(raw.borderRadius?.values ?? [])].filter((v) => v.confidence !== "low").sort((a, c) => (c.count ?? 0) - (a.count ?? 0))[0];
  const measured = ctaBtn?.origin === "capture";
  const ctaRadius = ctaBtn?.radius ? (measured && pillByProportion(ctaBtn.radius, ctaBtn.height) ? { bucket: "full" as const, px: parseFloat(ctaBtn.radius) } : radiusBucket(ctaBtn.radius)) : undefined;
  // Fallbacks in order: the measured buttons' area-weighted radius mode, then the page's most common radius.
  const buttonMode = hints.buttonRadii ? (Object.entries(hints.buttonRadii).sort((a, b) => b[1] - a[1])[0]?.[0] as BrandSystem["shape"]["radius"] | undefined) : undefined;
  const radius = ctaRadius && ctaRadius.bucket !== "unknown" ? ctaRadius : buttonMode ? { bucket: buttonMode, px: undefined } : radiusBucket(common?.numericValue ?? common?.value ?? null);

  const shadows = (raw.shadows ?? []).map((s) => s.shadow ?? "").filter(Boolean);
  const ev = raw.colors?.semanticEvidence ?? {};
  const evidence: Record<string, string> = {};
  for (const [role, e] of Object.entries(ev)) if (e?.rule || e?.reason) evidence[role] = `${e.rule ?? ""}: ${e.reason ?? ""}`.trim();

  return {
    colors: { primary, cta, accent, surface, text, palette },
    type: { heading: font(h), body: font(b) },
    shape: { radius: radius.bucket, radiusPx: radius.px },
    elevation: { shadowDepth: shadowDepth(shadows), shadowLevels: shadows.length },
    style: { primary: null, keywords: [], textures: (raw.gradients?.length ?? 0) > 0 ? ["gradient"] : [] },
    evidence: {
      ...evidence,
      primary_definition: definition,
      primary_confidence: confidence,
      ...(declared.cta ? { cta_token: declared.cta.token } : {}),
      ...(ctaBtn ? { cta_source: `${measured ? "measured at capture" : "dembrandt button"} "${ctaBtn.text.slice(0, 30)}": ${ctaBtn.signals.join(",")}` } : {}),
      ...(ctaRadius && ctaRadius.bucket !== "unknown" ? { radius_source: `CTA button "${ctaBtn?.text.slice(0, 30)}"${measured ? " (measured at capture)" : ""}` } : buttonMode ? { radius_source: "area-weighted mode of the viewport's buttons (measured at capture)" } : {}),
    },
  };
}

/** The main call-to-action among Dembrandt's buttons, scored with the shared scorer: text, colour, corners, shadow. */
export function ctaButton(raw: DembrandtResult, exclude: { surface: string; text: string }): { text: string; bg: string; radius?: string; shadow?: string } | undefined {
  const top = pickCta(dembrandtCandidates(raw), { surface: exclude.surface });
  return top ? { text: top.text, bg: top.bg, radius: top.radius, shadow: top.shadow } : undefined;
}

// ---- logo and favicon ----

/** How the logo was obtained: inline SVG markup, fetched image bytes, or (never under brand.logo) a favicon. */
export type LogoTier = "markup" | "bytes" | "favicon";
export interface LogoRecord { file: string; format: string; tier?: LogoTier; source?: string }
export interface FaviconRecord { file: string; format: string }
/** BrandSystem with the optional logo tier and source and the separate favicon (contract for the detector). */
export type BrandRecord = BrandSystem & { logo?: LogoRecord; favicon?: FaviconRecord };

const STRIP_PARAMS = ["w", "q", "dpl", "dpr", "s", "v", "format", "fm", "h", "auto", "fit", "ixlib", "width", "height", "quality", "ver", "cb", "t", "_"];

/**
 * The logo's source URL as an identity: archive and local-server prefixes off, optimiser wrappers unwrapped
 * (`/_next/image?url=`), size/quality/version params dropped, content hashes and Cloudinary versions removed,
 * host lowercased. Same URL with new bytes is a re-encode, not a new logo.
 */
export function normaliseLogoSource(url: string | undefined, depth = 0): string | undefined {
  if (!url || depth > 3 || /^data:/i.test(url)) return undefined;
  let u = url.trim();
  for (let i = 0; i < 3; i++) {
    const m = /^(?:https?:\/\/[^/]+)?\/web\/\d{4,14}[a-z_]*\/(.+)$/i.exec(u);
    if (!m) break;
    u = m[1];
  }
  if (/^\/\//.test(u)) u = `https:${u}`;
  if (!/^https?:\/\//i.test(u)) return undefined;
  let parsed: URL;
  try { parsed = new URL(u); } catch { return undefined; }
  const inner = parsed.searchParams.get("url") ?? parsed.searchParams.get("src");
  if (inner && /^(https?:\/\/|\/\/|\/)/i.test(inner)) return normaliseLogoSource(inner.startsWith("/") && !inner.startsWith("//") ? `${parsed.origin}${inner}` : inner, depth + 1);
  for (const k of STRIP_PARAMS) parsed.searchParams.delete(k);
  const path = parsed.pathname
    .replace(/\/v\d{6,}\//g, "/")
    .replace(/[._-][0-9a-f]{8,}(?=\.[a-z0-9]+$)/i, "")
    .replace(/[._-][0-9a-f]{8,}(?=[._-])/gi, "");
  const query = parsed.searchParams.toString();
  return `${parsed.hostname.toLowerCase()}${path}${query ? `?${query}` : ""}`;
}

const dataUriBytes = (dataUri: string | undefined): { bytes: Buffer; format: string } | undefined => {
  if (!dataUri) return undefined;
  const b64 = /^data:image\/([a-z+.-]+);base64,(.+)$/i.exec(dataUri);
  if (b64) return { bytes: Buffer.from(b64[2], "base64"), format: b64[1].toLowerCase().replace("x-icon", "ico").replace("vnd.microsoft.icon", "ico").replace("svg+xml", "svg") };
  const utf8 = /^data:image\/svg\+xml;utf8,(.+)$/i.exec(dataUri);
  if (utf8) { try { return { bytes: Buffer.from(decodeURIComponent(utf8[1]), "utf8"), format: "svg" }; } catch { return undefined; } }
  return undefined;
};

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * An inline SVG logo that only points into a sprite (<use href="#mark">) draws nothing once saved on its own; the
 * referenced <symbol> (or element) is copied from the page into a <defs> of the saved file, so the file stands alone.
 * A reference the page does not define is left as it is.
 */
export function resolveSvgUse(markup: string, html: string): string {
  if (!html || !/<use\b/i.test(markup)) return markup;
  const ids = [...new Set([...markup.matchAll(/<use\b[^>]*?(?:xlink:)?href=["']#([^"']+)["']/gi)].map((m) => m[1]))];
  const defs: string[] = [];
  for (const id of ids) {
    if (new RegExp(`\\bid=["']${escRe(id)}["']`).test(markup)) continue; // already in the file
    const open = new RegExp(`<(symbol|g|path|svg)\\b[^>]*\\bid=["']${escRe(id)}["'][^>]*?(/?)>`, "i").exec(html);
    if (!open) continue;
    if (open[2] === "/") { defs.push(open[0]); continue; }
    const tag = open[1].toLowerCase(), start = open.index; let depth = 0, end = -1;
    const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, "gi"); re.lastIndex = start;
    for (let m = re.exec(html); m; m = re.exec(html)) { if (m[2] === "/") continue; depth += m[1] ? -1 : 1; if (depth === 0) { end = m.index + m[0].length; break; } }
    if (end > start) defs.push(html.slice(start, end));
  }
  if (!defs.length) return markup;
  return markup.replace(/(<svg\b[^>]*>)/i, `$1<defs>${defs.join("")}</defs>`);
}

/** The logo Dembrandt found, as bytes to save, with its tier and normalised source. Never a favicon. */
export function dembrandtLogoBytes(raw: DembrandtResult, html = ""): { bytes: Buffer; format: string; tier: "markup" | "bytes"; source?: string } | undefined {
  // an <img> whose src is itself a data: URI carries its bytes in the URL: that is the file, not a source to identify by
  const inlineSrc = raw.logo?.url?.startsWith("data:") ? raw.logo.url : undefined;
  const source = normaliseLogoSource(raw.logo?.url && !raw.logo.inline && !inlineSrc ? raw.logo.url : undefined);
  if (raw.logo?.markup && raw.logo.markup.trim().startsWith("<svg")) return { bytes: Buffer.from(resolveSvgUse(raw.logo.markup, html), "utf8"), format: "svg", tier: "markup", source };
  const fetched = dataUriBytes(raw.logo?.dataUri ?? inlineSrc);
  return fetched ? { ...fetched, tier: "bytes", source } : undefined;
}

/** Image formats a logo fetched from the archive may come back as, by content type. */
const LOGO_TYPES: Record<string, string> = { "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

/**
 * dembrandtLogoBytes, and when Dembrandt found the logo's URL but could not read its bytes (the archive served it too slowly:
 * tastelabs.com 2026-07, an <img> of an SVG), the logo fetched from the archive itself: paced, 60 s, one retry. Only an archive
 * URL is fetched, so a capture never reaches the live site.
 */
export async function dembrandtLogoBytesOrFetch(raw: DembrandtResult, html = "", fetchImpl: (url: string) => Promise<Response> = (u) => pacedFetch(u, { timeoutMs: 60_000 })): Promise<ReturnType<typeof dembrandtLogoBytes>> {
  const have = dembrandtLogoBytes(raw, html);
  const url = raw.logo?.url;
  if (have || !url || raw.logo?.inline || !/^https:\/\/web\.archive\.org\/web\/\d+/.test(url)) return have;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchImpl(url);
      const format = LOGO_TYPES[(res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()];
      if (!res.ok || !format) continue;
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!bytes.length || (format === "svg" && !/<svg\b/i.test(bytes.toString("utf8")))) continue;
      return { bytes, format, tier: "bytes", source: normaliseLogoSource(url) };
    } catch { /* timed out or refused: once more, then go without */ }
  }
  return undefined;
}

/** The tier and source the logo would get, without the bytes: lets a renormalise tag old records. */
export function logoMeta(raw: DembrandtResult): { tier: "markup" | "bytes"; source?: string } | undefined {
  const l = dembrandtLogoBytes(raw);
  return l ? { tier: l.tier, source: l.source } : undefined;
}

/** The first favicon Dembrandt fetched, kept apart from the logo so it never stands in for the mark. */
export function dembrandtFaviconBytes(raw: DembrandtResult): { bytes: Buffer; format: string; source?: string } | undefined {
  const f = raw.favicons?.find((x) => x.dataUri);
  const bytes = dataUriBytes(f?.dataUri);
  return bytes ? { ...bytes, source: normaliseLogoSource(f?.url) } : undefined;
}
