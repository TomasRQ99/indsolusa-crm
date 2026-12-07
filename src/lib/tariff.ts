// "Posición arancelaria y restricciones" (owner, 2026-12-07): "Revisar la posición arancelaria del producto al país
// de destino (restricciones de transporte, de importación y otros)". Pure part: shapes, labels and the rules SOLU
// applies to what the AI hands back. No database, no AI here, so the browser can use it too.
import type { DutyConfidence } from "./duty";

type T = (es: string, en: string) => string;

export type TariffPiece = { n: number; code: string | null; description: string; qty: number };
export type TariffInput = { from: string; madeIn: string; to: string; pieces: TariffPiece[] };

export const TARIFF_AREAS = [
  { k: "TRANSPORT", es: "Transporte", en: "Transport", hintEs: "mercancía peligrosa, baterías, imanes, presión, tamaño, lo que el courier no lleva", hintEn: "dangerous goods, batteries, magnets, pressure, size, what the courier will not carry" },
  { k: "IMPORT", es: "Entrada al país de destino", en: "Entry into the destination country", hintEs: "prohibiciones, licencia o registro previo, vistos buenos, reglamentos técnicos", hintEn: "prohibitions, prior licence or registration, agency approvals, technical regulations" },
  { k: "EXPORT", es: "Salida del país de origen", en: "Leaving the country of origin", hintEs: "control de exportaciones, doble uso, licencias, sanciones", hintEn: "export controls, dual use, licences, sanctions" },
  { k: "OTHER", es: "Otros", en: "Other", hintEs: "antidumping, etiquetado, certificado de origen, usado o remanufacturado", hintEn: "anti-dumping, labelling, certificate of origin, used or remanufactured" },
] as const;
export type TariffArea = (typeof TARIFF_AREAS)[number]["k"];
export const TARIFF_AREA_KEYS = TARIFF_AREAS.map((a) => a.k) as readonly TariffArea[];

/** NONE: looked at, nothing found · CHECK: depends on something to confirm · RESTRICTED: needs a permit or a
 *  special way of shipping · PROHIBITED: cannot be done. */
export const TARIFF_LEVELS = ["NONE", "CHECK", "RESTRICTED", "PROHIBITED"] as const;
export type TariffLevel = (typeof TARIFF_LEVELS)[number];
const RANK: Record<TariffLevel, number> = { NONE: 0, CHECK: 1, RESTRICTED: 2, PROHIBITED: 3 };

export type TariffSource = { url: string; seen: boolean; official: boolean };
export type TariffFinding = { area: TariffArea; level: TariffLevel; title: string; detail: string; action: string | null; piece: number; sources: TariffSource[]; confidence: DutyConfidence };
export type TariffPieceResult = { n: number; hsCode: string | null; nationalCode: string | null; heading: string | null; hsNote: string | null; madeIn: string | null; madeInBasis: "STATED" | "ASSUMED" | "UNKNOWN" };
export type TariffResult = { pieces: TariffPieceResult[]; findings: TariffFinding[]; summary: string | null; warnings: string[]; questions: string[] };

export const levelLabel = (l: TariffLevel, t: T) => (l === "NONE" ? t("Sin restricción encontrada", "No restriction found") : l === "CHECK" ? t("Por confirmar", "To confirm") : l === "RESTRICTED" ? t("Requiere permiso o trámite", "Needs a permit or procedure") : t("Prohibido", "Prohibited"));
export const levelTone = (l: TariffLevel) => (l === "NONE" ? "ok" : l === "CHECK" ? "attn" : "risk");
export const areaLabel = (a: string, t: T) => { const x = TARIFF_AREAS.find((y) => y.k === a); return x ? t(x.es, x.en) : a; };

/** The strongest level among the findings: what the block's heading shows. */
export const worstLevel = (f: { level: TariffLevel }[]): TariffLevel => f.reduce<TariffLevel>((w, x) => (RANK[x.level] > RANK[w] ? x.level : w), "NONE");
/** Findings in the order a person should read them: by area, the strongest first inside each. */
export const byArea = (f: TariffFinding[]) => TARIFF_AREAS.map((a) => ({ area: a, items: f.filter((x) => x.area === a.k).sort((x, y) => RANK[y.level] - RANK[x.level]) }));

export const tariffFailText = (code: string | null, t: T) => ({
  OFF: t("La inteligencia artificial todavía no está conectada: pídele a Gerencia que la active en ADMINISTRACIÓN → Inteligencia artificial.", "The AI is not connected yet: ask Management to turn it on under ADMINISTRATION → Artificial intelligence."),
  CAP: t("Se llegó al tope mensual de la inteligencia artificial. Gerencia puede subirlo en ADMINISTRACIÓN → Inteligencia artificial.", "The monthly AI limit was reached. Management can raise it under ADMINISTRATION → Artificial intelligence."),
  PIECES: t("Falta: el producto o repuesto de esta Necesidad (bloque «1 · LA PIEZA»).", "Missing: this Need's product or spare part (block “1 · THE PIECE”)."),
  FROM: t("Falta: el país de destino.", "Missing: the destination country."),
  STALE: t("La revisión se interrumpió antes de terminar.", "The check was cut off before it finished."),
  NONE: t("La IA no pudo clasificar las piezas con lo que hay.", "The AI could not classify the pieces with what there is."),
  REFUSED: t("La IA no pudo responder esta consulta.", "The AI could not answer this request."),
  RATE: t("La IA está ocupada en este momento.", "The AI is busy right now."),
} as Record<string, string>)[code ?? ""] ?? t("La revisión no se pudo completar.", "The check could not be completed.");
