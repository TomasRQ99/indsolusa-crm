// A seller found on the internet, as a supplier on file. Used when it becomes a Need's source (Localizar) and when a
// quote is made from it (owner, 2026-12-17: one quote per source).
import { db } from "./db";

export type LeadSeller = { seller: string; country: string | null; url: string; host: string; email: string | null; phone: string | null; currency: string | null; supplierId: string | null };

/** The supplier already on file for this seller (by its own record, its website or its name), or a new one.
 *  A supplier already on file keeps its data; only what was empty is filled. */
export async function supplierOfLead(l: LeadSeller) {
  const origin = (() => { try { return new URL(l.url).origin; } catch { return null; } })();
  const found = l.supplierId ? await db.supplier.findUnique({ where: { id: l.supplierId } }) : null;
  const existing = found
    ?? (await db.supplier.findFirst({ where: { website: { contains: l.host, mode: "insensitive" } } }))
    ?? (await db.supplier.findFirst({ where: { name: { equals: l.seller, mode: "insensitive" } } }));
  const supplier = existing
    ? await db.supplier.update({ where: { id: existing.id }, data: { email: existing.email ?? l.email, phone: existing.phone ?? l.phone, website: existing.website ?? origin, country: existing.country ?? l.country } })
    : await db.supplier.create({ data: { name: l.seller, country: l.country, email: l.email, phone: l.phone, website: origin, currency: l.currency ?? "USD" } });
  return { supplier, isNew: !existing };
}
