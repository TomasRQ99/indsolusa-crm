// «Investigar el precio de mercado»: what the block on the cost sheet and the server share (types, words, rules).
// Owner, 2026-12-29: "a new tool in the cotizador where we can research the price of this item across the internet
// and therefore offer a more on par price to maximize profit. Maybe the tool gives you a recommendation of price you
// should aim for and offers to adjust the Eságara so the unit price matches it."
//
// Pure: safe on the server and in the browser.

type T = (es: string, en: string) => string;

export const PRICE_KINDS = ["SAME_ITEM", "ORIGINAL_BRAND", "EQUIVALENT", "LOW_COST", "IMPORT_RECORD", "OTHER"] as const;
export type PriceKind = (typeof PRICE_KINDS)[number];
/** The kinds a price is compared with: the same thing, the brand the customer likely uses, a real equivalent. */
export const COMPARABLE: readonly PriceKind[] = ["SAME_ITEM", "ORIGINAL_BRAND", "EQUIVALENT"];

/** What was asked. `n` is the row of the piece on the sheet (from 1) and `pieceId` the saved piece, so the sheet
 *  finds its row again. Never the customer's name nor our cost. */
export type PriceInput = { n: number; pieceId: string; code: string | null; description: string; qty: number; unit: string; brand: string; country: string; details: string };
export type PricePiece = { n: number; id: string; code: string | null; description: string; qty: number };

export type PriceSource = {
  name: string; kind: PriceKind; product: string | null;
  /** The price as the page shows it, with its own currency and unit. */
  priceText: string | null;
  /** The same price for OUR unit, in USD. Null when it could not be converted honestly. */
  unitUsd: number | null;
  basis: string | null; year: number | null; url: string | null;
  /** The link (or at least its site) was among what the search really returned: not a made-up link. */
  seen: boolean;
  note: string | null;
};
export type PriceConfidence = "HIGH" | "MEDIUM" | "LOW";
export type PriceResult = {
  understood: string | null; unit: string | null; sources: PriceSource[];
  /** Where comparable offers sit, per unit in USD. */
  marketLow: number | null; marketHigh: number | null;
  /** The range to aim for, per unit in USD, before freight and duties. */
  low: number | null; high: number | null; why: string | null;
  confidence: PriceConfidence; watch: string[]; questions: string[];
};
export type PriceView = {
  id: string; status: "RUNNING" | "DONE" | "FAILED"; failCode: string | null; failNote: string | null;
  input: PriceInput; result: PriceResult | null; startedAt: string; userName: string;
};

/** How much the recommendation can be trusted, by rule (not the AI's opinion): how many comparable prices came
 *  with a link the search really returned. */
export function priceConfidence(sources: PriceSource[]): PriceConfidence {
  const solid = sources.filter((s) => COMPARABLE.includes(s.kind) && s.unitUsd != null && s.seen).length;
  return solid >= 2 ? "HIGH" : solid === 1 ? "MEDIUM" : "LOW";
}

export const priceKindLabel = (k: PriceKind, t: T) => ({
  SAME_ITEM: t("La misma pieza", "The same piece"),
  ORIGINAL_BRAND: t("Marca original", "Original brand"),
  EQUIVALENT: t("Equivalente", "Equivalent"),
  LOW_COST: t("Bajo costo", "Low cost"),
  IMPORT_RECORD: t("Registro de importación", "Import record"),
  OTHER: t("Otra referencia", "Other reference"),
}[k]);

export const priceConfidenceLabel = (c: PriceConfidence, t: T) => (c === "HIGH" ? t("Base sólida", "Solid basis") : c === "MEDIUM" ? t("Base media", "Medium basis") : t("Poca base", "Thin basis"));
export const priceConfidenceWhy = (c: PriceConfidence, t: T) => (c === "HIGH"
  ? t("Dos o más precios comparables con una página que la búsqueda sí encontró.", "Two or more comparable prices with a page the search really found.")
  : c === "MEDIUM"
    ? t("Un solo precio comparable con una página que la búsqueda sí encontró: confírmalo antes de decidir.", "Only one comparable price with a page the search really found: confirm it before deciding.")
    : t("Ningún precio comparable quedó con una página comprobada: tómalo como una pista, no como un dato.", "No comparable price came with a verified page: take it as a lead, not as a fact."));

export const priceFailText = (code: string | null, t: T) => ({
  OFF: t("La inteligencia artificial no está conectada.", "The AI is not connected."),
  AUTH: t("El servicio de IA rechazó la llave.", "The AI service rejected the key."),
  RATE: t("El servicio de IA está ocupado en este momento.", "The AI service is busy right now."),
  REFUSED: t("La IA no quiso hacer esta consulta.", "The AI declined this research."),
  BAD_OUTPUT: t("La IA buscó pero no entregó un resultado que se pueda leer.", "The AI searched but did not hand back a readable result."),
  STALE: t("La investigación se interrumpió antes de terminar.", "The research was cut off before finishing."),
  NONE: t("La IA no encontró ningún precio de esta pieza que pueda sostener.", "The AI found no price for this piece that it could back."),
  PIECES: t("La hoja no tiene piezas guardadas: agrega la pieza, guarda la hoja y vuelve a investigar.", "The sheet has no saved pieces: add the piece, save the sheet and research again."),
}[code ?? ""] ?? t("La investigación no se pudo completar.", "The research could not be completed."));
