// «Cancelar orden» (owner's brief, 2026-12-17, part 4). A supplier order that was already released can be cancelled,
// with a reason. It is never deleted: it stays in the list as «Cancelada», with its history. What it already had
// (payments, a shipment, goods received) is shown before confirming, and what has to be settled (a refund or a credit,
// the shipment, the stock) stays on the order until a person records how it was settled. SOLU moves no money and no
// stock by itself. Pure rules, no database: the loader is order-cancels.ts, the screen is /compras/[id].

import type { PaymentState } from "./domain";

type Txt = { es: string; en: string };

export const CANCEL_REASONS = ["MISTAKE", "NO_STOCK", "CUSTOMER_WITHDREW", "CUSTOMER_RETURNED", "OTHER"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
export const CANCEL_REASON: Record<CancelReason, Txt> = {
  MISTAKE: { es: "Se creó por error", en: "Created by mistake" },
  NO_STOCK: { es: "El proveedor no tiene existencias", en: "The supplier has no stock" },
  CUSTOMER_WITHDREW: { es: "El cliente desistió de la compra", en: "The customer withdrew" },
  CUSTOMER_RETURNED: { es: "El cliente devolvió el producto", en: "The customer returned the product" },
  OTHER: { es: "Otro motivo", en: "Other reason" },
};
export const isCancelReason = (v: unknown): v is CancelReason => CANCEL_REASONS.includes(v as CancelReason);

// ---------- What the order already has ----------

export type PayIn = { id: string; label: string; amount: number; state: PaymentState };
export type CancelIn = {
  /** Every payment request of the order, with its state (only DONE counts as paid: confirmed by the bank). */
  payments: PayIn[];
  /** The supplier's shipments; `open` = not yet confirmed as received; `delivered` = the carrier already handed it over. */
  shipments: { id: string; code: string; open: boolean; delivered?: boolean; toCustomer?: boolean }[];
  /** Units that arrived at our warehouse for this order. */
  unitsReceived: number;
};

/** How a person settled something the cancelled order left behind. Kept on the order, keyed by the item's key. */
export type Resolution = { how: string; note: string | null; at: string; byName: string; amount?: number; units?: number };
export type Resolved = Record<string, Resolution>;

/**
 * PAID: money the bank confirmed → a refund or a credit with the supplier.
 * BANK: a transfer sent and not confirmed → Treasury records the bank's answer (on the payment, not here).
 * STOPPED: requests not sent yet → they are no longer approved or sent. Shown, nothing to settle.
 * SHIPMENT: a shipment on its way → returned, or received when it arrives.
 * GOODS: units in our warehouse → back to the supplier, or kept in stock.
 */
export type ItemKind = "PAID" | "BANK" | "STOPPED" | "SHIPMENT" | "GOODS";
export type Item = {
  key: string;
  kind: ItemKind;
  amount?: number;
  units?: number;
  ref?: { id: string; code: string };
  /** SHIPMENT only: the carrier already delivered it, or it goes straight to the customer. */
  delivered?: boolean;
  toCustomer?: boolean;
  pays?: PayIn[];
  /** A person records how it was settled, on the order. */
  settle: boolean;
  resolution: Resolution | null;
  /** Still to be done. STOPPED never is; BANK is until Treasury records the bank's answer. */
  open: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function cancelItems(x: CancelIn, resolved: Resolved = {}): Item[] {
  const out: Item[] = [];
  const paid = r2(x.payments.filter((p) => p.state === "DONE").reduce((a, p) => a + p.amount, 0));
  if (paid > 0) {
    // A resolution covers the amount it was given for: if more is confirmed later, the rest opens again.
    const res = resolved.PAID && (resolved.PAID.amount ?? 0) >= paid ? resolved.PAID : null;
    out.push({ key: "PAID", kind: "PAID", amount: paid, settle: true, resolution: res, open: !res });
  }
  const bank = x.payments.filter((p) => p.state === "SENT" || p.state === "UNCERTAIN");
  if (bank.length) out.push({ key: "BANK", kind: "BANK", amount: r2(bank.reduce((a, p) => a + p.amount, 0)), pays: bank, ref: { id: bank[0].id, code: bank[0].label }, settle: false, resolution: null, open: true });
  const stopped = x.payments.filter((p) => p.state === "VERIFY" || p.state === "APPROVE" || p.state === "EXECUTE");
  if (stopped.length) out.push({ key: "STOPPED", kind: "STOPPED", amount: r2(stopped.reduce((a, p) => a + p.amount, 0)), pays: stopped, settle: false, resolution: null, open: false });
  for (const s of x.shipments.filter((s) => s.open)) {
    const key = `SHIP:${s.id}`;
    const res = resolved[key] ?? null;
    out.push({ key, kind: "SHIPMENT", ref: { id: s.id, code: s.code }, delivered: !!s.delivered, toCustomer: !!s.toCustomer, settle: true, resolution: res, open: !res });
  }
  if (x.unitsReceived > 0) {
    const res = resolved.GOODS && (resolved.GOODS.units ?? 0) >= x.unitsReceived ? resolved.GOODS : null;
    out.push({ key: "GOODS", kind: "GOODS", units: x.unitsReceived, settle: true, resolution: res, open: !res });
  }
  return out;
}

export const openItems = (items: Item[]) => items.filter((i) => i.open);

/** The first thing still to settle, in the order it matters: the bank's answer, the money, the shipment, the stock. */
export function firstOpen(items: Item[]): Item | null {
  const rank: ItemKind[] = ["BANK", "PAID", "SHIPMENT", "GOODS"];
  return openItems(items).sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind))[0] ?? null;
}

/** What the person saw before confirming. If it changed meanwhile (a payment was confirmed, goods arrived), the
 *  cancellation is not saved and the page shows it again. */
export const impactSig = (items: Item[]) =>
  items.map((i) => `${i.key}:${i.amount ?? i.units ?? ""}:${(i.pays ?? []).map((p) => `${p.id}.${p.state}`).join(",")}`).join("|");

// ---------- How each thing is settled ----------

export const HOW: Record<"PAID" | "SHIPMENT" | "GOODS", ({ key: string } & Txt)[]> = {
  PAID: [
    { key: "REFUND", es: "El proveedor devolvió el dinero", en: "The supplier refunded the money" },
    { key: "CREDIT", es: "Queda como crédito a favor con el proveedor", en: "It stays as a credit with the supplier" },
    { key: "OTHER", es: "Otra solución", en: "Another solution" },
  ],
  SHIPMENT: [
    { key: "RETURNED", es: "No se despachó o vuelve al proveedor", en: "Not dispatched, or going back to the supplier" },
    { key: "RECEIVE", es: "Llega y se recibe en bodega", en: "It arrives and is received in the warehouse" },
    { key: "OTHER", es: "Otra solución", en: "Another solution" },
  ],
  GOODS: [
    { key: "RETURN", es: "Vuelve al proveedor", en: "Goes back to the supplier" },
    { key: "STOCK", es: "Queda en el inventario", en: "Stays in stock" },
    { key: "OTHER", es: "Otra solución", en: "Another solution" },
  ],
};
/**
 * What a decision about the goods does to this order's units in the warehouse (units already delivered never change).
 * «Queda en el inventario»: the units kept for the Need become available. «Vuelve al proveedor»: they wait to go back.
 * «Otra solución» moves nothing. Nothing moves until a person records the decision.
 */
export function goodsMove(how: string): { from: ("COMMITTED" | "AVAILABLE")[]; to: "AVAILABLE" | "RETURN_PENDING" } | null {
  if (how === "STOCK") return { from: ["COMMITTED"], to: "AVAILABLE" };
  if (how === "RETURN") return { from: ["COMMITTED", "AVAILABLE"], to: "RETURN_PENDING" };
  return null;
}

export const howText = (kind: ItemKind, how: string, es: boolean) => {
  const h = (HOW as Record<string, ({ key: string } & Txt)[]>)[kind]?.find((x) => x.key === how);
  return h ? (es ? h.es : h.en) : how;
};

// ---------- Checks (the server repeats them) ----------

export type CancelErr = "cancelar-ya" | "cancelar-borrador" | "cancelar-cerrada" | "cancelar-motivo" | "cancelar-nota";
export function checkCancel(x: { released: boolean; cancelled: boolean; closed: boolean; reason: string | null; note: string | null }): CancelErr | null {
  if (x.cancelled) return "cancelar-ya";
  if (!x.released) return "cancelar-borrador";
  if (x.closed) return "cancelar-cerrada";
  if (!isCancelReason(x.reason)) return "cancelar-motivo";
  if (x.reason === "OTHER" && !x.note) return "cancelar-nota";
  return null;
}

export type SettleErr = "resolver-cual" | "resolver-como" | "resolver-nota" | "resolver-hecho";
export function checkSettle(item: Item | undefined, how: string | null, note: string | null): SettleErr | null {
  if (!item || !item.settle) return "resolver-cual";
  if (item.resolution) return "resolver-hecho";
  const kinds = HOW[item.kind as keyof typeof HOW];
  if (!how || !kinds?.some((h) => h.key === how)) return "resolver-como";
  if (how === "OTHER" && !note) return "resolver-nota";
  return null;
}
