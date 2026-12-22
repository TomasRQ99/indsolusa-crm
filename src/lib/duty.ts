// "Calcular con IA" beside Impuestos on the cost sheet (owner, 2026-11-30): the AI looks up the duties and taxes of
// bringing the pieces from one country into another and hands back options; the person picks one and its amount
// goes into "Impuestos". Pure: safe on the server and in the browser. Everything here is USD.
//
// The AI reports RATES and what each one is charged on. The MONEY is worked out here, by rule, from the values of
// the sheet, so an amount on screen can always be re-done by hand: value × rate.

/** What a check can take into account. The person ticks them ("more applications to consider, such as IVA").
 *  The duty itself is always in. */
export const DUTY_APPS = [
  { k: "DUTY", es: "Arancel (derecho de aduana)", en: "Customs duty", hintEs: "siempre se calcula", hintEn: "always calculated", fixed: true, on: true },
  { k: "EXTRA", es: "Aranceles adicionales", en: "Additional tariffs", hintEs: "por país de fabricación, antidumping, salvaguardias", hintEn: "by country of manufacture, anti-dumping, safeguards", fixed: false, on: true },
  { k: "VAT", es: "IVA o impuesto a las ventas", en: "VAT or sales tax", hintEs: "el que se paga al importar", hintEn: "the one paid on import", fixed: false, on: false },
  { k: "FEES", es: "Tasas de aduana", en: "Customs fees", hintEs: "procesamiento de la entrada, puerto", hintEn: "entry processing, harbor", fixed: false, on: false },
  { k: "EXCISE", es: "Impuestos al consumo o selectivos", en: "Excise or selective taxes", hintEs: "solo ciertos productos", hintEn: "certain products only", fixed: false, on: false },
  { k: "EXPORT", es: "Impuestos o permisos de exportación", en: "Export taxes or permits", hintEs: "los del país de donde sale", hintEn: "those of the country it leaves from", fixed: false, on: false },
] as const;
export type DutyApp = (typeof DUTY_APPS)[number]["k"];
export const DUTY_APP_KEYS = DUTY_APPS.map((a) => a.k) as readonly DutyApp[];
export const cleanApps = (v: unknown): DutyApp[] => {
  const got = new Set((Array.isArray(v) ? v : []).map((x) => String(x)));
  return DUTY_APP_KEYS.filter((k) => k === "DUTY" || got.has(k));
};

/** Where the products are delivered when nothing else is known (owner, 2026-11-30: "Miami USA is where the products
 *  will be delivered to"). */
export const DUTY_DEFAULT_TO = { country: "US", place: "Miami, FL" };

export type DutyPiece = { n: number; code: string | null; description: string; qty: number; usd: number };
export type DutyInput = { from: string; madeIn: string; to: string; toPlace: string; apps: DutyApp[]; pieces: DutyPiece[]; productUsd: number; freightUsd: number };

/** What a rate is charged on. CUSTOMS_VALUE: the value customs takes (see `valuation`). VALUE_PLUS_DUTIES: that
 *  value plus the duties of the same option (how most countries charge VAT). FIXED: a flat amount. */
export type ChargeBase = "CUSTOMS_VALUE" | "VALUE_PLUS_DUTIES" | "FIXED";
export type DutyCharge = { app: DutyApp; name: string; piece: number; ratePct: number; fixedUsd: number; minUsd: number; maxUsd: number; base: ChargeBase; note: string | null };
export type DutyConfidence = "HIGH" | "MEDIUM" | "LOW";
export type DutyOption = {
  title: string; kind: "GENERAL" | "PREFERENTIAL" | "ADDITIONAL" | "EXEMPT" | "OTHER";
  basedOn: string; conditions: string | null; exceptions: string | null;
  sources: { url: string; seen: boolean; official: boolean }[];
  charges: DutyCharge[]; confidence: DutyConfidence;
};
/** How the destination country values the goods. FOB: the price of the goods, without the international freight
 *  (United States). CIF: goods + freight + insurance (Colombia, the European Union). */
export type Valuation = "FOB" | "CIF";
export type DutyResult = {
  valuation: Valuation; valuationNote: string | null;
  pieces: { n: number; hsCode: string | null; hsNote: string | null; madeIn: string | null; madeInBasis: "STATED" | "ASSUMED" | "UNKNOWN" }[];
  options: DutyOption[]; summary: string | null; warnings: string[]; questions: string[];
};

const cents = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** The value customs takes for each piece (n → USD) and for all of them. With CIF the freight is spread over the
 *  pieces by their value (insurance is not typed apart on the sheet, so it is not in). */
export function customsValues(valuation: Valuation, v: { pieces: { n: number; usd: number }[]; productUsd: number; freightUsd: number }) {
  const goods = v.pieces.reduce((a, p) => a + Math.max(0, p.usd), 0) || Math.max(0, v.productUsd);
  const freight = valuation === "CIF" ? Math.max(0, v.freightUsd) : 0;
  const by = new Map<number, number>();
  for (const p of v.pieces) by.set(p.n, Math.max(0, p.usd) + (goods > 0 ? (freight * Math.max(0, p.usd)) / goods : 0));
  return { by, all: goods + freight, goods, freight };
}

export type ChargeAmount = { charge: DutyCharge; base: number; amount: number; capped: "MIN" | "MAX" | null };
/** The money of one option: each charge on its base, with its floor and ceiling, to the cent. Duties first, because
 *  a tax "on value plus duties" needs them. */
export function optionAmounts(o: { charges: DutyCharge[] }, valuation: Valuation, v: { pieces: { n: number; usd: number }[]; productUsd: number; freightUsd: number }): { lines: ChargeAmount[]; total: number; customsValue: number } {
  const cv = customsValues(valuation, v);
  const valueOf = (piece: number) => (piece > 0 && cv.by.has(piece) ? cv.by.get(piece)! : cv.all);
  const one = (c: DutyCharge, base: number): ChargeAmount => {
    let amount = c.base === "FIXED" ? 0 : (base * Math.max(0, c.ratePct)) / 100;
    let capped: ChargeAmount["capped"] = null;
    if (c.base !== "FIXED" && c.minUsd > 0 && amount < c.minUsd) { amount = c.minUsd; capped = "MIN"; }
    if (c.base !== "FIXED" && c.maxUsd > 0 && amount > c.maxUsd) { amount = c.maxUsd; capped = "MAX"; }
    return { charge: c, base: cents(base), amount: cents(amount + Math.max(0, c.fixedUsd)), capped };
  };
  const isDuty = (c: DutyCharge) => c.app === "DUTY" || c.app === "EXTRA";
  const first = o.charges.filter((c) => c.base !== "VALUE_PLUS_DUTIES").map((c) => one(c, c.base === "FIXED" ? 0 : valueOf(c.piece)));
  // Duties that fall on a piece (or on all of them): what a later tax adds to its base.
  const dutiesOn = (piece: number) => first.filter((l) => isDuty(l.charge) && (piece <= 0 || l.charge.piece <= 0 || l.charge.piece === piece)).reduce((a, l) => {
    // A duty charged on everything, seen from one piece: that piece's share of it.
    const share = piece > 0 && l.charge.piece <= 0 && cv.all > 0 ? valueOf(piece) / cv.all : 1;
    return a + l.amount * share;
  }, 0);
  const second = o.charges.filter((c) => c.base === "VALUE_PLUS_DUTIES").map((c) => one(c, valueOf(c.piece) + dutiesOn(c.piece)));
  // Shown in the order the AI gave them.
  const lines = o.charges.map((c) => [...first, ...second].find((l) => l.charge === c)!);
  return { lines, total: cents(lines.reduce((a, l) => a + l.amount, 0)), customsValue: cents(cv.all) };
}

/** Official customs and government sites: a rate read there weighs more than one read on a blog. */
const OFFICIAL = /(^|\.)gov(\.[a-z]{2})?$|(^|\.)(gob|gouv|go|govt|gc)\.[a-z]{2}$|(^|\.)(europa\.eu|wto\.org|wcoomd\.org|canada\.ca|admin\.ch|bund\.de)$/i;
export const officialHost = (host: string) => OFFICIAL.test(host.replace(/^www\./, ""));

/** The confidence of one option, by rule, never the AI's opinion of itself. HIGH: a government or customs page
 *  that the search really returned or the AI opened. MEDIUM: a real page, not an official one. LOW: no source that
 *  SOLU can tie to the search. */
export function gradeOption(sources: { seen: boolean; official: boolean }[]): DutyConfidence {
  if (sources.some((s) => s.seen && s.official)) return "HIGH";
  if (sources.some((s) => s.seen)) return "MEDIUM";
  return "LOW";
}

type T = (es: string, en: string) => string;
export const appLabel = (k: string, t: T) => { const a = DUTY_APPS.find((x) => x.k === k); return a ? t(a.es, a.en) : k; };
export const dutyConfidenceLabel = (c: DutyConfidence, t: T) => (c === "HIGH" ? t("Confianza alta", "High confidence") : c === "MEDIUM" ? t("Confianza media", "Medium confidence") : t("Confianza baja", "Low confidence"));
export const dutyConfidenceWhy = (c: DutyConfidence, t: T) => (c === "HIGH"
  ? t("La tasa sale de una página oficial de aduanas o del gobierno que la búsqueda sí encontró.", "The rate comes from an official customs or government page that the search really found.")
  : c === "MEDIUM"
    ? t("La tasa sale de una página que la búsqueda sí encontró, pero no es una página oficial: compruébala.", "The rate comes from a page the search really found, but not an official one: check it.")
    : t("SOLU no pudo comprobar de qué página salió esta tasa: no la uses sin confirmarla.", "SOLU could not verify which page this rate came from: do not use it without confirming it."));
export const valuationText = (v: Valuation, t: T) => (v === "CIF"
  ? t("valor de los productos + el envío (CIF)", "value of the products + shipping (CIF)")
  : t("valor de los productos, sin el envío (FOB)", "value of the products, without shipping (FOB)"));
export const dutyFailText = (code: string | null, t: T) => ({
  OFF: t("La inteligencia artificial no está conectada.", "The AI is not connected."),
  // Only on checks made before 2026-12-21, when SOLU still paused AI at a monthly cap: kept for those old records.
  CAP: t("Se alcanzó el tope mensual de la inteligencia artificial.", "The AI's monthly cap was reached."),
  AUTH: t("El servicio de IA rechazó la llave.", "The AI service rejected the key."),
  RATE: t("El servicio de IA está ocupado en este momento.", "The AI service is busy right now."),
  REFUSED: t("La IA no quiso hacer esta consulta.", "The AI declined this check."),
  BAD_OUTPUT: t("La IA buscó pero no entregó un resultado que se pueda leer.", "The AI searched but did not hand back a readable result."),
  STALE: t("La consulta se interrumpió antes de terminar.", "The check was cut off before finishing."),
  NONE: t("La IA no encontró una tasa que pueda sostener con una fuente.", "The AI found no rate it could back with a source."),
  PIECES: t("La Necesidad no tiene piezas guardadas: agrega la pieza, guarda la hoja y vuelve a calcular.", "The Need has no saved pieces: add the piece, save the sheet and calculate again."),
  FROM: t("Falta decir de qué país sale la mercancía.", "The country the goods leave from is missing."),
}[code ?? ""] ?? t("La consulta no se pudo completar.", "The check could not be completed."));
