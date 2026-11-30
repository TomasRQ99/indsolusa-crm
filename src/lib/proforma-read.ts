// "Llenar con IA" on the cost sheet (owner, 2026-11-30: "how can AI help me to fill out the info in the cotización
// section" → "yes, start with the proforma reader"). The person attaches the supplier's proforma or quote (PDF or
// photo), a carrier's quote screenshot, or pastes the supplier's email; the AI reads it and SOLU proposes what to
// put in the sheet: the pieces with their supplier price, the currency, where the cost comes from, shipping and
// transit days, and (to copy elsewhere on the quote) validity, lead time and payment terms.
//
// Two readers, like the other AI features. The AI copies what the document says. SOLU then checks, by rule, what it
// can: that each part number and price really appears in the document's text (PDFs with text and pasted text), and
// that quantity × unit price adds up to the line total and to the document's subtotal. Nothing is written on the
// sheet until the person presses "Usar".
import { aiJson } from "./ai";
import { cleanCurrency } from "./currencies";
import { readSupplierDoc } from "./supplier-doc";

export const PROFORMA_FEATURE = "PROFORMA_READ";
export const PROFORMA_MAX_BYTES = 10 * 1024 * 1024;
export const PROFORMA_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export type ProformaMime = (typeof PROFORMA_MIMES)[number];
const MAX_TEXT = 20000, MAX_PIECES = 40;

type AiPiece = { partNumber: string; description: string; qty: number; unitPrice: number; lineTotal: number };
type AiRead = {
  kind: string; supplier: string; docNumber: string; docDate: string; currency: string;
  pieces: AiPiece[]; subtotal: number; total: number;
  freightAmount: number; freightCurrency: string; freightCarrier: string; freightService: string; transitDays: number;
  validUntil: string; leadMinDays: number; leadMaxDays: number; leadText: string; paymentTerms: string; incoterm: string;
  notes: string[];
};

// Nothing nullable: an empty string or a 0 means "the document does not say".
const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["kind", "supplier", "docNumber", "docDate", "currency", "pieces", "subtotal", "total", "freightAmount", "freightCurrency", "freightCarrier", "freightService", "transitDays", "validUntil", "leadMinDays", "leadMaxDays", "leadText", "paymentTerms", "incoterm", "notes"],
  properties: {
    kind: { type: "string", enum: ["SUPPLIER_QUOTE", "FREIGHT_QUOTE", "OTHER"] },
    supplier: { type: "string" }, docNumber: { type: "string" }, docDate: { type: "string" }, currency: { type: "string" },
    pieces: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["partNumber", "description", "qty", "unitPrice", "lineTotal"],
        properties: { partNumber: { type: "string" }, description: { type: "string" }, qty: { type: "number" }, unitPrice: { type: "number" }, lineTotal: { type: "number" } },
      },
    },
    subtotal: { type: "number" }, total: { type: "number" },
    freightAmount: { type: "number" }, freightCurrency: { type: "string" }, freightCarrier: { type: "string" }, freightService: { type: "string" }, transitDays: { type: "number" },
    validUntil: { type: "string" }, leadMinDays: { type: "number" }, leadMaxDays: { type: "number" }, leadText: { type: "string" },
    paymentTerms: { type: "string" }, incoterm: { type: "string" },
    notes: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You read one document for Industry Solutions, a trading company that buys industrial spare parts from suppliers and resells them. A person on the team is filling a cost sheet and gives you what they received: a supplier's quotation or proforma invoice (a PDF, a photo of it, or the text of the supplier's email), or a freight quote from a carrier such as DHL, FedEx or UPS (often a screenshot of the carrier's website). Your job is to copy what the document says into fields, so they do not have to retype it.

You are a careful copyist, not an estimator. Their system writes your numbers into a customer's price, so a number you guessed is worse than a number you left out:
- Copy part numbers character by character, exactly as printed, including dashes, dots and suffixes. If a digit is not legible, leave the part number empty and say so in "notes".
- Copy prices exactly as printed. Mind the number format: "1.450,00" in a European document is one thousand four hundred fifty; "1,450.00" in an American one is the same. Report plain numbers (1450).
- Never calculate a value the document does not print, with one exception: unitPrice when the line shows only quantity and line total (then divide, and say so in "notes").
- A field the document does not state is an empty string or 0. Never fill a field from general knowledge.

Fields:
- kind: SUPPLIER_QUOTE for a supplier's quotation, offer, proforma or price email; FREIGHT_QUOTE for a carrier's or forwarder's shipping quote; OTHER when it is neither (then leave everything else empty and explain in "notes").
- supplier: the company that issued the document. docNumber: its quotation or proforma number. docDate: its date as YYYY-MM-DD.
- currency: the three-letter code of the prices (USD, EUR, CNY…). Only when the document shows it (a code, a symbol whose country is clear from the document, or the words). Empty when you cannot tell: do not assume dollars.
- pieces: one entry per product line, in the document's order. partNumber: the manufacturer's or supplier's article number for the line. description: the product description as printed, in the document's language, one line, without the part number. qty: the quantity. unitPrice: price for one unit, before taxes, after any line discount the document applies. lineTotal: the line's total as printed, 0 if not printed. Do not include lines that are freight, packing, bank charges, taxes or discounts: those are not pieces.
- subtotal: the total of the goods before freight and taxes, as printed, else 0. total: the document's grand total as printed, else 0.
- freightAmount: the shipping charge, when the document prints one (a freight line on a supplier's quote, or the price of the chosen or cheapest clearly-shown service on a carrier's quote). freightCurrency: its currency code. freightCarrier and freightService: the carrier and the service name as printed. transitDays: the transit time in days when the document states it (a delivery date alone is not a number of days: put it in "notes").
- validUntil: the date the offer is valid until, as YYYY-MM-DD, when the document gives a date or a number of days from its date (then add them). Empty otherwise.
- leadMinDays and leadMaxDays: the supplier's delivery or dispatch time in calendar days after the order ("4-6 weeks" is 28 and 42; "ex stock" or "in stock" is 0 and 0 only if it says so). leadText: the phrase as printed. 0 and an empty string when not stated.
- paymentTerms and incoterm: as printed (for example "100% advance by wire transfer", "EXW Hamburg").
- notes: up to five short remarks the person must know: a digit you could not read, a line you left out and why, a minimum order value, a price marked as "indicative" or "subject to confirmation", an expiry already passed. Nothing that merely repeats the fields.`;

// ---------- cleaning and checking ----------
const s = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const num = (v: unknown, max = 1e9) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? Math.round(v * 10000) / 10000 : 0);
const day = (v: unknown) => { const t = s(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(new Date(`${t}T00:00:00Z`).getTime()) ? t : ""; };
const cur = (v: unknown) => { const t = s(v, 3).toUpperCase(); return /^[A-Z]{3}$/.test(t) ? cleanCurrency(t) : ""; };
const flat = (t: string) => t.toLowerCase().replace(/[\s\-._/]+/g, "");
const cents = (v: number) => Math.round(v * 100) / 100;

/** Every way a supplier may have printed this amount: 1450 · 1450.00 · 1,450.00 · 1.450,00 · 1 450,00 · 1450,00. */
function amountForms(v: number): string[] {
  const fixed = v.toFixed(2), [int, dec] = fixed.split(".");
  const grouped = (sep: string) => int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const forms = [`${int}.${dec}`, `${int},${dec}`, `${grouped(",")}.${dec}`, `${grouped(".")},${dec}`, `${grouped(" ")},${dec}`, `${grouped("'")}.${dec}`];
  if (dec === "00") forms.push(int, grouped(","), grouped("."));
  else if (dec.endsWith("0")) forms.push(`${int}.${dec[0]}`, `${int},${dec[0]}`);
  return [...new Set(forms)];
}
/** True when the amount is printed in the text as a whole number (not as the tail of a longer one). */
function amountInText(text: string, v: number): boolean {
  return amountForms(v).some((f) => new RegExp(`(^|[^\\d.,])${f.replace(/[.$^*+?()[\]{}|\\]/g, "\\$&")}(?![\\d])`).test(text));
}

export type PieceCheck = "SEEN" | "NOT_SEEN" | "UNCHECKED";
export type ProformaPiece = { code: string; description: string; qty: number; unitPrice: number; lineTotal: number; /** was the part number found in the document's text? */ codeCheck: PieceCheck; /** was the unit price found there? */ priceCheck: PieceCheck; /** qty × unit price is not the line total printed */ sumOff: boolean };
export type ProformaRead = {
  kind: "SUPPLIER_QUOTE" | "FREIGHT_QUOTE" | "OTHER";
  /** PDF_TEXT / PASTED: SOLU could look for each value in the text. IMAGE: a photo or a scanned PDF, nothing to check against. */
  basis: "PDF_TEXT" | "PASTED" | "IMAGE";
  supplier: string; docNumber: string; docDate: string; currency: string;
  pieces: ProformaPiece[]; subtotal: number; total: number; piecesSum: number; /** the pieces do not add up to the subtotal printed */ subtotalOff: boolean;
  freight: { amount: number; currency: string; carrier: string; service: string; days: number; check: PieceCheck } | null;
  validUntil: string; leadMinDays: number | null; leadMaxDays: number | null; leadText: string; paymentTerms: string; incoterm: string;
  notes: string[];
  /** what to write under "¿De dónde sale?" */
  sourceText: string;
};

/** What the AI read, cleaned, with SOLU's own checks against the document's text (when there is text). */
export function cleanRead(r: AiRead, text: string | null, basis: ProformaRead["basis"], lang: "ES" | "EN"): ProformaRead {
  const hay = text ?? "", hayFlat = flat(hay);
  const can = basis !== "IMAGE" && hay.length > 20;
  const kind = r?.kind === "SUPPLIER_QUOTE" || r?.kind === "FREIGHT_QUOTE" ? r.kind : "OTHER";
  const pieces: ProformaPiece[] = (Array.isArray(r?.pieces) ? r.pieces : []).slice(0, MAX_PIECES).flatMap((p) => {
    const code = s(p?.partNumber, 60), description = s(p?.description, 300), unitPrice = cents(num(p?.unitPrice)), lineTotal = cents(num(p?.lineTotal));
    if (!code && !description) return [];
    const q = Math.round(num(p?.qty, 1e6));
    const qty = q >= 1 ? q : 1;
    return [{
      code, description: description || code, qty, unitPrice, lineTotal,
      codeCheck: !code || !can ? "UNCHECKED" as const : flat(code).length >= 3 && hayFlat.includes(flat(code)) ? "SEEN" as const : "NOT_SEEN" as const,
      priceCheck: !(unitPrice > 0) || !can ? "UNCHECKED" as const : amountInText(hay, unitPrice) ? "SEEN" as const : "NOT_SEEN" as const,
      sumOff: lineTotal > 0 && unitPrice > 0 && Math.abs(cents(qty * unitPrice) - lineTotal) > Math.max(0.02, lineTotal * 0.001),
    }];
  });
  const piecesSum = cents(pieces.reduce((a, p) => a + p.qty * p.unitPrice, 0));
  const subtotal = cents(num(r?.subtotal)), total = cents(num(r?.total));
  const fa = cents(num(r?.freightAmount));
  const lmin = Math.round(num(r?.leadMinDays, 730)), lmax = Math.round(num(r?.leadMaxDays, 730));
  const leadText = s(r?.leadText, 120);
  const supplier = s(r?.supplier, 120), docNumber = s(r?.docNumber, 60), docDate = day(r?.docDate);
  const es = lang === "ES";
  const what = kind === "FREIGHT_QUOTE" ? (es ? "Cotización de transporte" : "Freight quote") : (es ? "Proforma" : "Proforma");
  return {
    kind, basis, supplier, docNumber, docDate, currency: cur(r?.currency),
    pieces: kind === "FREIGHT_QUOTE" ? [] : pieces, subtotal, total, piecesSum,
    subtotalOff: kind !== "FREIGHT_QUOTE" && subtotal > 0 && pieces.length > 0 && Math.abs(piecesSum - subtotal) > Math.max(0.05, subtotal * 0.001),
    freight: fa > 0 ? { amount: fa, currency: cur(r?.freightCurrency) || cur(r?.currency), carrier: s(r?.freightCarrier, 60), service: s(r?.freightService, 80), days: Math.round(num(r?.transitDays, 365)), check: can ? (amountInText(hay, fa) ? "SEEN" : "NOT_SEEN") : "UNCHECKED" } : null,
    validUntil: day(r?.validUntil),
    // "0 and 0" is only a lead time when the document says it is in stock.
    leadMinDays: lmin > 0 || lmax > 0 || leadText ? lmin : null, leadMaxDays: lmin > 0 || lmax > 0 || leadText ? Math.max(lmin, lmax) : null, leadText,
    paymentTerms: s(r?.paymentTerms, 200), incoterm: s(r?.incoterm, 60),
    notes: (Array.isArray(r?.notes) ? r.notes : []).map((n) => s(n, 300)).filter(Boolean).slice(0, 5),
    sourceText: [`${what}${docNumber ? ` ${docNumber}` : ""}`, supplier ? (es ? `de ${supplier}` : `from ${supplier}`) : "", docDate, es ? "leída con IA" : "read with AI"].filter(Boolean).join(" · ").slice(0, 200),
  };
}

/** Reads one document (a file) or a pasted text. Throws AiError like the other AI calls. */
export async function readProforma(opts: { file?: { bytes: Buffer; mime: ProformaMime } | null; text?: string | null; lang: "ES" | "EN"; userName?: string }): Promise<ProformaRead> {
  const pasted = (opts.text ?? "").trim().slice(0, MAX_TEXT);
  let pdfText: string | null = null;
  if (opts.file?.mime === "application/pdf") {
    // The same text reader the supplier-offer screen uses: when the PDF has text, SOLU can check values against it.
    pdfText = await readSupplierDoc(new Uint8Array(opts.file.bytes)).then((d) => (d.readable ? d.text : null), () => null);
  }
  const content: Parameters<typeof aiJson>[0]["content"] = [];
  if (opts.file) {
    content.push(opts.file.mime === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: opts.file.bytes.toString("base64") } }
      : { type: "image", source: { type: "base64", media_type: opts.file.mime, data: opts.file.bytes.toString("base64") } });
  }
  content.push({ type: "text", text: [
    pasted ? `Text pasted by the person (for example the supplier's email):\n"""\n${pasted}\n"""` : null,
    `Today is ${new Date().toISOString().slice(0, 10)}. Read the document and fill the fields. Write "notes" in ${opts.lang === "EN" ? "English" : "Spanish"}; copy everything else as printed.`,
  ].filter(Boolean).join("\n\n") });
  const out = await aiJson<AiRead>({ feature: PROFORMA_FEATURE, userName: opts.userName, system: SYSTEM, content, schema: SCHEMA, maxTokens: 6000 });
  // A photo (or a scanned PDF) has no text to check against, even when something was pasted beside it.
  const basis: ProformaRead["basis"] = pdfText ? "PDF_TEXT" : !opts.file && pasted ? "PASTED" : "IMAGE";
  const text = basis === "PDF_TEXT" ? [pdfText, pasted].filter(Boolean).join("\n") : basis === "PASTED" ? pasted : null;
  return cleanRead(out, text, basis, opts.lang);
}
