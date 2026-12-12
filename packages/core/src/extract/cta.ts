/**
 * One scorer for call-to-action candidates, shared by the normaliser (the page reading's buttons) and the buttons Stage 1
 * measured at capture (`facts.ctaCandidates`). Words are one signal among several and are read in the top web
 * languages; the language-independent signals (href, submit, framework classes, hero position) carry a label the
 * word lists do not know. `\b` is ASCII-only, so spaced scripts match with `(?<!\p{L})…(?!\p{L})` and CJK by substring.
 */
import { chroma, deltaE, isNeutral, normaliseHex } from "./schema.js";

export interface CtaCandidate {
  text: string;
  href?: string;
  className?: string;
  type?: string;
  /** Rendered area in px², when measured. */
  area?: number;
  /** Distance from the viewport top in px, when measured. */
  top?: number;
  height?: number;
  /** Background colour as any CSS literal; normalised here. */
  bg: string;
  /** ΔE_OK between the background and the page surface, when the caller already has it. */
  contrastToSurface?: number;
  fontWeight?: number | string;
  /** The page reading only: how often the button repeats and how sure its detector was. */
  count?: number;
  confidence?: string;
}

export interface CtaScore { score: number; signals: string[] }

/** A button whose background sits closer than this (ΔE_OK) to the surface is a ghost or a card, not the CTA. */
export const CTA_MIN_SURFACE_DELTA = 0.1;
/** The hero is the first 70% of the viewport; a button there is a step more likely to be the main call. */
export const HERO_SHARE = 0.7;
const DEFAULT_VIEWPORT_HEIGHT = 900;

// ---- words ----

/** Spaced scripts: whole-word match. Lowercase, NFKC. */
const STRONG_WORDS: string[] = [
  // en
  "start", "get started", "get", "try", "sign up", "signup", "register", "create", "contact", "book", "buy", "join", "download", "request", "talk", "demo", "subscribe", "apply", "deploy", "order", "donate", "reserve", "shop now", "add to cart", "add to bag", "checkout", "free trial", "open an account", "schedule", "launch", "build",
  // search-led homepages (travel, retail, directories): the search button is the main call
  "search", "find", "suchen", "finden", "rechercher", "chercher", "buscar", "pesquisar", "cerca", "zoeken", "искать", "найти", "поиск", "ara", "bul", "بحث", "ابحث",
  // de
  "starten", "loslegen", "kostenlos", "testen", "registrieren", "kaufen", "bestellen", "buchen", "kontakt", "herunterladen", "anfragen", "abonnieren", "bewerben", "spenden", "in den warenkorb", "termin",
  // fr
  "commencer", "démarrer", "essayer", "essai gratuit", "gratuit", "s'inscrire", "inscrivez-vous", "inscription", "créer", "contactez", "réserver", "acheter", "commander", "rejoindre", "télécharger", "demander", "démo", "s'abonner", "postuler", "faire un don", "ajouter au panier",
  // es
  "empezar", "comenzar", "comienza", "empieza", "prueba", "probar", "gratis", "regístrate", "registrarse", "registro", "crear", "contacto", "contáctanos", "reservar", "comprar", "pedir", "únete", "unirse", "descargar", "solicitar", "suscribirse", "suscríbete", "donar", "añadir al carrito", "agregar al carrito",
  // pt
  "começar", "comece", "experimentar", "experimente", "grátis", "cadastre-se", "cadastrar", "inscreva-se", "criar", "contato", "contacto", "junte-se", "baixar", "demonstração", "assinar", "candidatar", "doar", "adicionar ao carrinho",
  // it
  "inizia", "iniziare", "prova", "provalo", "registrati", "iscriviti", "crea", "contatti", "contattaci", "prenota", "acquista", "compra", "ordina", "unisciti", "scarica", "richiedi", "abbonati", "candidati", "dona", "aggiungi al carrello",
  // nl
  "beginnen", "begin", "probeer", "aanmelden", "registreren", "inschrijven", "maak", "boek", "koop", "bestel", "word lid", "downloaden", "aanvragen", "abonneer", "solliciteer", "doneer", "in winkelwagen",
  // ru
  "начать", "начните", "попробовать", "попробуйте", "бесплатно", "зарегистрироваться", "регистрация", "создать", "связаться", "контакты", "заказать", "купить", "забронировать", "присоединиться", "скачать", "запросить", "демо", "подписаться", "подать заявку", "пожертвовать", "в корзину",
  // tr
  "başla", "başlayın", "dene", "deneyin", "ücretsiz", "kaydol", "kayıt ol", "üye ol", "oluştur", "iletişim", "bize ulaşın", "rezervasyon", "satın al", "sipariş ver", "katıl", "indir", "talep et", "abone ol", "başvur", "bağış yap", "sepete ekle",
  // ar
  "ابدأ", "ابدء", "جرب", "جرّب", "مجانا", "مجاناً", "سجل", "سجّل", "التسجيل", "إنشاء حساب", "أنشئ", "اتصل بنا", "تواصل معنا", "احجز", "اشتر", "اشتري", "اطلب", "انضم", "تحميل", "حمّل", "عرض توضيحي", "اشترك", "قدّم", "تبرع", "أضف إلى السلة",
];
const SOFT_WORDS: string[] = [
  "learn more", "learn", "explore", "discover", "see how", "view", "watch", "read more", "find out",
  "mehr erfahren", "entdecken", "en savoir plus", "découvrir", "más información", "descubre", "saiba mais", "descubra", "scopri", "per saperne di più", "meer informatie", "ontdek",
  "подробнее", "узнать больше", "daha fazla", "keşfet", "اعرف المزيد", "اكتشف", "المزيد",
];
/** Navigation and chrome, never the main call: counted only when no strong word is present. */
const NEGATIVE_WORDS: string[] = [
  "skip", "close", "dismiss", "cancel", "accept", "reject", "cookie", "cookies", "consent", "menu", "toggle", "previous", "next", "play", "pause", "mute", "unmute", "sign in", "log in", "login", "log on",
  "schließen", "fermer", "cerrar", "fechar", "chiudi", "sluiten", "закрыть", "kapat", "إغلاق", "connexion", "iniciar sesión", "entrar", "accedi", "inloggen", "войти", "giriş", "تسجيل الدخول", "einloggen",
];
/** CJK: substring match, since particles and verb endings attach to the stem. */
const CJK_STRONG: string[] = [
  "始める", "はじめる", "無料", "試す", "お試し", "登録", "作成", "お問い合わせ", "問い合わせ", "予約", "購入", "注文", "参加", "ダウンロード", "資料請求", "デモ", "申し込む", "申込", "お申し込み", "応募", "寄付", "カートに入れる", "カートに追加", "検索", "探す",
  "开始", "開始", "立即", "免费", "免費", "试用", "試用", "注册", "註冊", "创建", "建立", "联系", "聯繫", "聯絡", "预约", "預約", "购买", "購買", "订购", "訂購", "加入", "下载", "下載", "申请", "申請", "演示", "订阅", "訂閱", "捐赠", "捐贈", "购物车", "購物車", "搜索", "搜尋",
  "시작", "무료", "체험", "가입", "등록", "만들기", "생성", "문의", "상담", "예약", "구매", "주문", "참여", "다운로드", "신청", "데모", "구독", "지원하기", "기부", "장바구니", "검색",
];
const CJK_SOFT: string[] = ["詳しく", "詳細", "もっと見る", "了解更多", "瞭解更多", "探索", "자세히", "더 알아보기"];
const CJK_NEGATIVE: string[] = ["閉じる", "关闭", "關閉", "닫기", "ログイン", "登录", "登入", "로그인", "メニュー", "菜单", "메뉴"];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (words: string[]) => new RegExp(`(?<!\\p{L})(?:${words.map(esc).join("|")})(?!\\p{L})`, "iu");
const substringRe = (words: string[]) => new RegExp(words.map(esc).join("|"), "u");
const STRONG_RE = wordRe(STRONG_WORDS);
const SOFT_RE = wordRe(SOFT_WORDS);
const NEGATIVE_RE = wordRe(NEGATIVE_WORDS);
const CJK_STRONG_RE = substringRe(CJK_STRONG);
const CJK_SOFT_RE = substringRe(CJK_SOFT);
const CJK_NEGATIVE_RE = substringRe(CJK_NEGATIVE);

/** NFKC, lowercase, single spaces; Turkish İ lowercases to i + combining dot, folded back to i. */
export function foldLabel(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/i̇/g, "i").replace(/\s+/g, " ").trim();
}

/** "strong" for a call-to-action verb, "soft" for a learn-more, undefined otherwise, in any of the top web languages. */
export function ctaWords(text: string): "strong" | "soft" | undefined {
  const t = foldLabel(text);
  if (!t) return undefined;
  if (STRONG_RE.test(t) || CJK_STRONG_RE.test(t)) return "strong";
  if (SOFT_RE.test(t) || CJK_SOFT_RE.test(t)) return "soft";
  return undefined;
}

/** Chrome and navigation labels: skip links, cookie buttons, sign-in, close. */
export function negativeWords(text: string): boolean {
  const t = foldLabel(text);
  return NEGATIVE_RE.test(t) || CJK_NEGATIVE_RE.test(t);
}

// ---- language-independent signals ----

/** Paths and schemes a main call-to-action links to, whatever the label says. */
export const CTA_HREF_RE = /(^|\/)(sign-?up|register|registration|join|contact(-us|-sales)?|demo|request-demo|book-demo|get-a-demo|pricing|plans|cart|checkout|download|get-?started|start|try|trial|free-trial|buy|order|subscribe|apply|donate|reserve|booking|quote)(\/|$|[?#.-])|^(mailto|tel|sms):|wa\.me\/|api\.whatsapp\.com|apps\.apple\.com|itunes\.apple\.com|play\.google\.com/i;
/** Primary-button classes of the big stacks: Bootstrap, BEM, MUI, Squarespace, WordPress, Elementor, Webflow, Tailwind, HubSpot. */
export const CTA_CLASS_RE = /(^|\s)(btn-primary|btn--primary|button--primary|button-primary|btn_primary|button_primary|MuiButton-containedPrimary|sqs-button-element--primary|wp-block-button__link|elementor-button|w-button|bg-primary(-\d+)?|hs-button|primary-button|button--cta|btn-cta|cta-button|hero-cta)(\s|$)|(^|[\s_-])cta([\s_-]|$)/i;

const opaque = (css: string) => { const m = /rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(css); return !m || parseFloat(m[1]) >= 0.5; };

export interface CtaContext { surface?: string; viewportHeight?: number }

/** The score of one candidate and the signals that made it. Higher is more likely the main call-to-action. */
export function scoreCta(c: CtaCandidate, ctx: CtaContext = {}): CtaScore {
  const signals: string[] = [];
  let score = 0;
  const words = ctaWords(c.text);
  if (words === "strong") { score += 10; signals.push("word"); }
  else if (words === "soft") { score += 4; signals.push("soft-word"); }
  else if (negativeWords(c.text)) { score -= 8; signals.push("navigation-word"); }
  if (c.href && CTA_HREF_RE.test(c.href.trim())) { score += 8; signals.push("href"); }
  if (c.type && c.type.toLowerCase() === "submit") { score += 6; signals.push("submit"); }
  if (c.className && CTA_CLASS_RE.test(c.className)) { score += 8; signals.push("class"); }
  if (c.top !== undefined && c.top >= 0 && c.top < (ctx.viewportHeight ?? DEFAULT_VIEWPORT_HEIGHT) * HERO_SHARE) { score += 3; signals.push("hero"); }
  if (c.area !== undefined && c.area > 0) { score += Math.min(6, c.area / 4000); signals.push("area"); }
  const weight = c.fontWeight !== undefined ? parseInt(String(c.fontWeight), 10) : NaN;
  if (weight >= 500) { score += 1; signals.push("weight"); }
  const hex = normaliseHex(c.bg);
  if (hex && !isNeutral(hex)) { score += 3; signals.push("chromatic"); }
  if (c.confidence === "high") { score += 4; signals.push("confidence"); }
  else if (c.confidence === "medium") { score += 2; signals.push("confidence"); }
  if (c.count !== undefined && c.count > 0) { score += Math.min(c.count, 5); signals.push("count"); }
  return { score: +score.toFixed(2), signals };
}

/**
 * The best call-to-action among candidates: opaque, labelled, clearly apart from the surface, with the top score.
 * A white button on a black page and a black button in the ink colour both stay in; only a near-surface one is out.
 * Equal scores go to the button that stands out most from the surface (a light button on a dark page beats the
 * dark-grey secondary beside it), then to the more saturated one.
 */
export function pickCta<T extends CtaCandidate>(candidates: T[], ctx: CtaContext = {}): (T & { bg: string; score: number; signals: string[] }) | undefined {
  let best: (T & { bg: string; score: number; signals: string[]; prominence: number }) | undefined;
  for (const c of candidates) {
    if (!/\S/.test(c.text) || c.text.length > 80) continue;
    if (!opaque(c.bg)) continue;
    const hex = normaliseHex(c.bg);
    if (!hex) continue;
    const delta = c.contrastToSurface ?? (ctx.surface ? deltaE(hex, ctx.surface) : Number.NaN);
    if (Number.isFinite(delta) && delta < CTA_MIN_SURFACE_DELTA) continue;
    const { score, signals } = scoreCta({ ...c, bg: hex }, ctx);
    if (score <= 0) continue;
    const prominence = Number.isFinite(delta) ? delta : 0;
    const better = !best || score > best.score || (score === best.score && (prominence > best.prominence + 0.02 || (Math.abs(prominence - best.prominence) <= 0.02 && chroma(hex) > chroma(best.bg))));
    if (better) best = { ...c, bg: hex, score, signals, prominence };
  }
  if (!best) return undefined;
  const { prominence: _p, ...rest } = best;
  void _p;
  return rest as T & { bg: string; score: number; signals: string[] };
}
