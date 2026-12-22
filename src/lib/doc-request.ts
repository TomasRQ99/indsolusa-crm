// Documents asked of accounting for one delivery (owner, 2026-12-17): the delivery note (remisión), the invoice or
// both. The negotiator asks, accounting attaches them, and they travel with the goods. Pure rules: no database.
// Not BillingRequest, which asks the CUSTOMER for evidence.

type Txt = { es: string; en: string };
export type DocState = "REQUESTED" | "IN_PROGRESS" | "READY" | "RETURNED" | "CANCELLED";
export const DOC_STATES: Record<DocState, Txt & { tone: string }> = {
  REQUESTED: { es: "Pedido a contabilidad", en: "Requested from accounting", tone: "attn" },
  IN_PROGRESS: { es: "Contabilidad lo está elaborando", en: "Accounting is preparing it", tone: "info" },
  READY: { es: "Documentos listos", en: "Documents ready", tone: "ok" },
  RETURNED: { es: "Contabilidad tiene una pregunta", en: "Accounting has a question", tone: "attn" },
  CANCELLED: { es: "Solicitud cancelada", en: "Request cancelled", tone: "dash" },
};
export const docState = (s: string): DocState => (s in DOC_STATES ? (s as DocState) : "REQUESTED");

export type DocKind = "REMISION" | "INVOICE" | "OTHER";
export const DOC_KINDS: Record<DocKind, Txt> = {
  REMISION: { es: "Remisión", en: "Delivery note" },
  INVOICE: { es: "Factura", en: "Invoice" },
  OTHER: { es: "Otro archivo", en: "Other file" },
};
export const DOC_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const DOC_MAX_BYTES = 5 * 1024 * 1024;
export const DOC_MAX_OTHER = 5;

/** What the negotiator can ask for. */
export const WANTS = {
  BOTH: { es: "Remisión y factura", en: "Delivery note and invoice", remision: true, invoice: true },
  INVOICE: { es: "Solo factura", en: "Invoice only", remision: false, invoice: true },
  REMISION: { es: "Solo remisión", en: "Delivery note only", remision: true, invoice: false },
} as const;
export const wantsOf = (r: { wantsRemision: boolean; wantsInvoice: boolean }) => (r.wantsRemision && r.wantsInvoice ? WANTS.BOTH : r.wantsInvoice ? WANTS.INVOICE : WANTS.REMISION);

export type DocLine = { dealItemId: string; code: string | null; description: string; qty: number };

// ---------- What is still missing before accounting can mark it ready ----------

export type MissingKey = "remision-number" | "remision-file" | "invoice-number" | "invoice-file";
export const MISSING: Record<MissingKey, Txt> = {
  "remision-number": { es: "Número de la remisión", en: "Delivery note number" },
  "remision-file": { es: "Archivo de la remisión", en: "Delivery note file" },
  "invoice-number": { es: "Número de la factura", en: "Invoice number" },
  "invoice-file": { es: "Archivo de la factura", en: "Invoice file" },
};
type Docs = { wantsRemision: boolean; wantsInvoice: boolean; remisionNumber: string | null; invoiceNumber: string | null; files: { kind: string }[] };
export function missingDocs(r: Docs): MissingKey[] {
  const has = (k: DocKind) => r.files.some((f) => f.kind === k);
  const out: MissingKey[] = [];
  if (r.wantsRemision) { if (!r.remisionNumber?.trim()) out.push("remision-number"); if (!has("REMISION")) out.push("remision-file"); }
  if (r.wantsInvoice) { if (!r.invoiceNumber?.trim()) out.push("invoice-number"); if (!has("INVOICE")) out.push("invoice-file"); }
  return out;
}

// ---------- Steps ----------

export type DocAction = "TAKE" | "SAVE" | "READY" | "RETURN" | "ANSWER" | "ADD_INVOICE" | "CANCEL";
/** `closed`: the goods were delivered and that delivery already has its invoice in SOLU, or the goods already left. */
type Facts = { state: string; takenById: string | null; wantsInvoice: boolean; left: boolean; invoiced: boolean };
/** The state after an action, or null when the action does not apply now. */
export function afterAction(r: Facts, a: DocAction): DocState | null {
  const s = docState(r.state);
  if (s === "CANCELLED") return null;
  const open = s === "REQUESTED" || s === "IN_PROGRESS";
  switch (a) {
    case "TAKE": return open ? "IN_PROGRESS" : null;
    // A number or a file can be corrected after it was marked ready, until the invoice is recorded.
    case "SAVE": return open ? "IN_PROGRESS" : s === "READY" && !r.invoiced ? "READY" : null;
    case "READY": return open ? "READY" : null;
    case "RETURN": return open ? "RETURNED" : null;
    case "ANSWER": return s === "RETURNED" ? (r.takenById ? "IN_PROGRESS" : "REQUESTED") : null;
    // Only the delivery note was asked first: the invoice is added to the same request later, also after the delivery.
    case "ADD_INVOICE": return !r.wantsInvoice && !r.invoiced ? (s === "READY" ? (r.takenById ? "IN_PROGRESS" : "REQUESTED") : s) : null;
    case "CANCEL": return !r.left && !r.invoiced ? "CANCELLED" : null;
  }
}

// ---------- Documents and the dispatch ----------

/** NONE = nothing was asked; WAITING = asked and not ready; READY = they can travel with the goods. */
export type DocsState = "NONE" | "WAITING" | "READY";
export function docsStateOf(requests: { state: string }[]): DocsState {
  const live = requests.filter((r) => r.state !== "CANCELLED");
  if (!live.length) return "NONE";
  return live.every((r) => r.state === "READY") ? "READY" : "WAITING";
}

/** The same products and units, in any order. A document made for other units does not belong to this delivery. */
export function sameLines(a: { dealItemId: string; qty: number }[], b: { dealItemId: string; qty: number }[]) {
  const sum = (xs: { dealItemId: string; qty: number }[]) => { const m = new Map<string, number>(); for (const x of xs) if (x.qty > 0) m.set(x.dealItemId, (m.get(x.dealItemId) ?? 0) + x.qty); return m; };
  const A = sum(a), B = sum(b);
  return A.size === B.size && [...A].every(([k, q]) => B.get(k) === q);
}
/** The request that belongs to a new dispatch or delivery: the oldest open one, still free, for the same units. */
export function pickRequest<T extends { state: string; dispatchOrderId: string | null; deliveryId: string | null; requestedAt: Date; lines: unknown }>(requests: T[], lines: { dealItemId: string; qty: number }[]): T | null {
  return [...requests].sort((x, y) => +x.requestedAt - +y.requestedAt).find((r) => r.state !== "CANCELLED" && !r.dispatchOrderId && !r.deliveryId && sameLines(r.lines as DocLine[], lines)) ?? null;
}

/** What documents can be asked for now: each dispatch or delivery that has no request yet, and the units that are
 *  still in none of them (already filled in, the person can lower them). */
export type DocTarget = { kind: "ORDER" | "DELIVERY" | "OPEN"; id: string | null; code: string | null; lines: DocLine[] };
/** A request with no dispatch and no delivery asks for more units than are still free: the goods went (or are going) in
 *  other quantities, so its papers match nothing. `taken` = units delivered plus units in open dispatches. */
export function noLongerFits(r: { state: string; dispatchOrderId: string | null; deliveryId: string | null; lines: { dealItemId: string; qty: number }[] }, items: { id: string; qty: number }[], taken: { dealItemId: string; qty: number }[]) {
  if (r.state === "CANCELLED" || r.dispatchOrderId || r.deliveryId) return false;
  return r.lines.some((l) => l.qty > (items.find((x) => x.id === l.dealItemId)?.qty ?? 0) - taken.filter((x) => x.dealItemId === l.dealItemId).reduce((s, x) => s + x.qty, 0));
}
export function docTargets(d: {
  items: { id: string; code: string | null; description: string; qty: number }[];
  orders: { id: string; code: string; cancelled: boolean; delivered: boolean; lines: DocLine[] }[];
  deliveries: { id: string; code: string; invoiced: boolean; lines: { dealItemId: string; qty: number }[] }[];
  requests: { state: string; dispatchOrderId: string | null; deliveryId: string | null; lines: DocLine[] }[];
}): DocTarget[] {
  const live = d.requests.filter((r) => r.state !== "CANCELLED");
  const name = (id: string) => d.items.find((x) => x.id === id);
  const out: DocTarget[] = [];
  const openOrders = d.orders.filter((o) => !o.cancelled && !o.delivered);
  for (const o of openOrders) if (!live.some((r) => r.dispatchOrderId === o.id)) out.push({ kind: "ORDER", id: o.id, code: o.code, lines: o.lines });
  for (const x of d.deliveries) if (!x.invoiced && !live.some((r) => r.deliveryId === x.id)) out.push({ kind: "DELIVERY", id: x.id, code: x.code, lines: x.lines.map((l) => ({ dealItemId: l.dealItemId, code: name(l.dealItemId)?.code ?? null, description: name(l.dealItemId)?.description ?? "", qty: l.qty })) });
  const free = live.filter((r) => !r.dispatchOrderId && !r.deliveryId);
  const used = [...openOrders.flatMap((o) => o.lines), ...d.deliveries.flatMap((x) => x.lines), ...free.flatMap((r) => r.lines)];
  const left = d.items.map((it) => ({ dealItemId: it.id, code: it.code, description: it.description, qty: Math.max(0, it.qty - used.filter((u) => u.dealItemId === it.id).reduce((a, u) => a + u.qty, 0)) })).filter((l) => l.qty > 0);
  // A Need with no product lines: one request for the whole delivery.
  if (left.length || (!d.items.length && !openOrders.length && !d.deliveries.length && !free.length)) out.push({ kind: "OPEN", id: null, code: null, lines: left });
  return out;
}
