// "Estudio de mercado de compra" (owner, 2026-12-07): "Al comprar un repuesto, máquina o equipo y al estar haciendo
// una localización, que nos haga un estudio de mercado del precio de compra de nosotros (venta del proveedor) y
// disponibilidad, o un comparativo, para poder tomar la mejor decisión como negociador".
//
// SOLU invents nothing here: it lays side by side every price and availability it ALREADY holds for each piece of
// the Need (what suppliers quoted us, what we paid before, what sellers publish on the internet), turns them into
// dollars so they can be compared, and says how firm each one is. No score of its own: the lowest price, the
// fastest delivery and the warnings are marked, and the negotiator decides and writes down why.
import { db } from "./db";
import { marketRates } from "./fx-market";
import { IN_STOCK, NO_STOCK, knownSuppliers, scoreLeads } from "./lead-score";
import { ratingSummaries } from "./supplier-rating";
import { reputations } from "./supplier-reputation";
import { lastReviews, reviewStatus, type ReviewState } from "./sagrilaft";
import type { HuntAnswers } from "./web-hunt";

type Txt = { es: string; en: string };
export type StudyOrigin = "OFFER" | "BOUGHT" | "INTERNET";
export type StudyRow = {
  key: string; origin: StudyOrigin; seller: string; supplierId: string | null; country: string | null;
  /** price of one unit as the source gives it, and in dollars at today's market rate (null: no price, or no rate) */
  unit: number | null; currency: string | null; usd: number | null;
  /** IN: says it has it · OUT: says it does not, or only on order · ASK: not known */
  stock: "IN" | "OUT" | "ASK"; availability: string | null; leadDays: number | null;
  condition: string | null;
  /** internet only: SOLU's confidence that the piece is there, and its score out of 100 */
  confidence: string | null; score: number | null;
  /** internal reputation 0-100 of a supplier we already bought from */
  rep: number | null; sagrilaft: ReviewState | null;
  at: string; href: string; flags: Txt[]; lowest: boolean; fastest: boolean;
};
export type StudyPiece = {
  n: number; code: string | null; description: string; qty: number;
  rows: StudyRow[]; priced: number; /** the price marked «precio más bajo»: what the others are compared with */ refUsd: number | null; minUsd: number | null; medianUsd: number | null; maxUsd: number | null; spreadPct: number | null;
};
export type Study = { madeAt: string; pieces: StudyPiece[]; rates: { currency: string; usdPerUnit: number }[]; noRate: string[]; gaps: (Txt & { href: string | null })[]; total: number; priced: number };

/** A price this far under the middle of the others is too good: it gets a warning, not a medal. */
export const TOO_LOW = 0.6;
/** A quote or a purchase older than this is shown as old. */
export const OLD_DAYS = 180;

const norm = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const DAY = 86_400_000;
const round2 = (v: number) => Math.round(v * 100) / 100;
const median = (v: number[]) => { const a = [...v].sort((x, y) => x - y); const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

export async function buildStudy(dealId: string, now = new Date()): Promise<Study> {
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { id: true, items: { orderBy: { id: "asc" }, select: { qty: true, code: true, description: true } } } });
  const items = deal.items.map((it, k) => ({ n: k + 1, code: it.code?.trim() || null, description: it.description, qty: it.qty, key: norm(it.code) }));
  const codes = [...new Set(items.map((x) => x.code).filter((c): c is string => !!c))];
  const keys = [...new Set(items.map((x) => x.key).filter(Boolean))];
  const parts = keys.length ? await db.part.findMany({ where: { mpnKey: { in: keys } }, select: { id: true, mpnKey: true } }) : [];
  const partIds = parts.map((p) => p.id);

  const [offers, bought, hunts, fx] = await Promise.all([
    partIds.length || codes.length ? db.supplierOffer.findMany({
      where: { OR: [...(partIds.length ? [{ partId: { in: partIds } }] : []), ...codes.map((c) => ({ codeAsQuoted: { equals: c, mode: "insensitive" as const } }))] },
      orderBy: { createdAt: "desc" }, take: 300,
      select: { id: true, partId: true, codeAsQuoted: true, supplierId: true, unitPrice: true, currency: true, leadDaysMin: true, leadDaysMax: true, leadText: true, validUntil: true, condition: true, createdAt: true, docId: true, supplier: { select: { name: true, country: true } } },
    }) : [],
    codes.length ? db.supplierPOLine.findMany({
      where: { OR: codes.map((c) => ({ code: { equals: c, mode: "insensitive" as const } })), supplierPo: { releasedAt: { not: null } } },
      orderBy: { supplierPo: { releasedAt: "desc" } }, take: 300,
      select: { id: true, code: true, unitCost: true, supplierPo: { select: { id: true, supplierId: true, currency: true, releasedAt: true, supplier: { select: { name: true, country: true } } } } },
    }) : [],
    db.webHunt.findMany({ where: { dealId, status: { in: ["DONE", "RUNNING"] } }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, query: true, answers: true, understood: true, createdAt: true, leads: true } }),
    marketRates({ wait: false }),
  ]);

  const leads = hunts.flatMap((h) => h.leads);
  const known = await knownSuppliers(leads);
  const destOf = (huntId: string) => (hunts.find((h) => h.id === huntId)?.answers as HuntAnswers | null)?.country || "Colombia";
  const scores = scoreLeads(leads, destOf, known);
  const supplierIds = [...new Set([...offers.map((o) => o.supplierId), ...bought.map((b) => b.supplierPo.supplierId), ...[...known.values()].map((k) => k.id)])];
  const [reps, ratings, reviews] = supplierIds.length ? await Promise.all([reputations(supplierIds), ratingSummaries(supplierIds), lastReviews(supplierIds)]) : [new Map(), new Map(), new Map()] as const;

  const noRate = new Set<string>();
  const usdOf = (amount: number | null, currency: string | null) => {
    if (amount == null) return null;
    const c = (currency ?? "USD").toUpperCase();
    if (c === "USD") return round2(amount);
    const r = fx.get(c);
    if (!r) { noRate.add(c); return null; }
    return round2(amount * r.usdPerUnit);
  };
  const supplierFacts = (id: string | null) => {
    if (!id) return { rep: null, sagrilaft: null, flags: [] as Txt[] };
    const flags: Txt[] = [];
    const r = ratings.get(id);
    if (r?.serious) flags.push({ es: "El equipo reportó que este proveedor mintió o dejó de responder", en: "The team reported this supplier lied or stopped answering" });
    const st = reviewStatus(reviews.get(id), now).state;
    if (st === "REJECTED") flags.push({ es: "SAGRILAFT: el último estudio dice que no pasa", en: "SAGRILAFT: the last study says it does not pass" });
    else if (st === "NONE") flags.push({ es: "Sin estudio SAGRILAFT: hay que hacerlo antes de comprarle", en: "No SAGRILAFT study: it must be made before buying from it" });
    else if (st === "EXPIRED") flags.push({ es: "SAGRILAFT vencido: hay que repetirlo antes de comprarle", en: "SAGRILAFT expired: it must be repeated before buying from it" });
    return { rep: reps.get(id)?.score ?? null, sagrilaft: st, flags };
  };
  const age = (d: Date) => Math.floor((now.getTime() - d.getTime()) / DAY);

  const pieces: StudyPiece[] = items.map((it) => {
    const rows: StudyRow[] = [];
    const myParts = new Set(parts.filter((p) => p.mpnKey === it.key).map((p) => p.id));

    // What suppliers quoted us for this reference: the latest of each supplier.
    const seenOffer = new Set<string>();
    for (const o of offers) {
      if (!it.key || !(myParts.has(o.partId) || norm(o.codeAsQuoted) === it.key) || seenOffer.has(o.supplierId)) continue;
      seenOffer.add(o.supplierId);
      const f = supplierFacts(o.supplierId);
      const expired = !!o.validUntil && o.validUntil.getTime() < now.getTime();
      if (expired) f.flags.unshift({ es: "La cotización ya venció: pide que la confirmen", en: "The quote has expired: ask them to confirm it" });
      else if (age(o.createdAt) > OLD_DAYS) f.flags.unshift({ es: `Cotización de hace ${age(o.createdAt)} días: pide una nueva`, en: `Quote from ${age(o.createdAt)} days ago: ask for a new one` });
      if (o.condition && o.condition !== "NEW") f.flags.push({ es: o.condition === "USED" ? "Es usada" : "Es reacondicionada", en: o.condition === "USED" ? "It is used" : "It is refurbished" });
      const unit = Number(o.unitPrice);
      const lead = o.leadDaysMax ?? o.leadDaysMin;
      rows.push({
        key: `O:${o.id}`, origin: "OFFER", seller: o.supplier.name, supplierId: o.supplierId, country: o.supplier.country, unit, currency: o.currency, usd: usdOf(unit, o.currency),
        stock: lead != null && lead <= 2 ? "IN" : lead != null ? "OUT" : o.leadText && IN_STOCK.test(o.leadText) ? "IN" : "ASK",
        availability: o.leadText ?? (o.leadDaysMin != null && o.leadDaysMax != null && o.leadDaysMin !== o.leadDaysMax ? `${o.leadDaysMin}–${o.leadDaysMax} d` : lead != null ? `${lead} d` : null), leadDays: lead ?? null,
        condition: o.condition, confidence: null, score: null, rep: f.rep, sagrilaft: f.sagrilaft, at: o.createdAt.toISOString(),
        href: o.docId ? `/localizar/ofertas/${o.docId}` : `/suppliers/${o.supplierId}`, flags: f.flags, lowest: false, fastest: false,
      });
    }

    // What we paid for this same reference: the last purchase from each supplier.
    const seenBought = new Set<string>();
    for (const b of bought) {
      const po = b.supplierPo;
      if (!it.key || norm(b.code) !== it.key || seenBought.has(po.supplierId)) continue;
      seenBought.add(po.supplierId);
      const f = supplierFacts(po.supplierId);
      const d = age(po.releasedAt!);
      f.flags.unshift({ es: d > OLD_DAYS ? `Compra de hace ${d} días: el precio pudo cambiar` : "Es lo que pagamos, no una oferta vigente: confírmalo", en: d > OLD_DAYS ? `Purchase from ${d} days ago: the price may have changed` : "It is what we paid, not a standing offer: confirm it" });
      const unit = Number(b.unitCost);
      rows.push({
        key: `B:${b.id}`, origin: "BOUGHT", seller: po.supplier.name, supplierId: po.supplierId, country: po.supplier.country, unit, currency: po.currency, usd: usdOf(unit, po.currency),
        stock: "ASK", availability: null, leadDays: null, condition: null, confidence: null, score: null, rep: f.rep, sagrilaft: f.sagrilaft, at: po.releasedAt!.toISOString(),
        href: `/compras/${po.id}`, flags: f.flags, lowest: false, fastest: false,
      });
    }

    // What sellers publish on the internet, from the searches made for this Need.
    for (const h of hunts) {
      const u = h.understood as { partNumber?: string | null } | null;
      const mine = (!!it.key && (norm(h.query).includes(it.key) || norm(u?.partNumber) === it.key)) || (items.length === 1) || (!items.some((x) => !!x.key && (norm(h.query).includes(x.key) || norm(u?.partNumber) === x.key)) && it.n === 1);
      if (!mine) continue;
      for (const l of h.leads) {
        const k = known.get(l.id) ?? null;
        const f = supplierFacts(k?.id ?? null);
        // A seller that is not a supplier of ours yet has no SAGRILAFT study by definition: that is said once, below the table.
        if (!k) f.sagrilaft = null;
        const unit = l.price == null ? null : Number(l.price);
        const av = l.availability ?? "";
        if (l.condition && l.condition !== "NEW") f.flags.push({ es: l.condition === "USED" ? "Es usada" : "Es reacondicionada", en: l.condition === "USED" ? "It is used" : "It is refurbished" });
        if (l.confidence === "LOW") f.flags.push({ es: "La pieza no se vio publicada en su página: hay que preguntarle", en: "The piece was not seen listed on their page: they have to be asked" });
        rows.push({
          key: `I:${l.id}`, origin: "INTERNET", seller: l.seller, supplierId: k?.id ?? null, country: l.country, unit: unit != null && unit > 0 ? unit : null, currency: l.currency, usd: unit != null && unit > 0 ? usdOf(unit, l.currency) : null,
          stock: !av ? "ASK" : NO_STOCK.test(av) ? "OUT" : IN_STOCK.test(av) ? "IN" : "ASK", availability: l.availability, leadDays: null,
          condition: l.condition, confidence: l.confidence, score: scores.get(l.id)?.total ?? null, rep: f.rep, sagrilaft: f.sagrilaft, at: l.createdAt.toISOString(),
          href: `/localizar/internet/${h.id}#l-${l.id}`, flags: f.flags, lowest: false, fastest: false,
        });
      }
    }

    const pricedRows = rows.filter((r) => r.usd != null);
    const usd = pricedRows.map((r) => r.usd!);
    const minUsd = usd.length ? Math.min(...usd) : null, maxUsd = usd.length ? Math.max(...usd) : null, med = usd.length ? round2(median(usd)) : null;
    // Far below the others: more likely a different piece, a used one or a fake than a bargain. It gets the warning,
    // and the «precio más bajo» mark goes to the lowest of the rest.
    const tooLow = new Set<string>();
    for (const r of pricedRows) {
      if (usd.length >= 3 && med != null && r.usd! < med * TOO_LOW) {
        tooLow.add(r.key);
        r.flags.unshift({ es: `Precio muy por debajo de los demás (${Math.round((1 - r.usd! / med) * 100)} % bajo la mediana): confirma que es original, nueva y la misma referencia`, en: `Price far below the others (${Math.round((1 - r.usd! / med) * 100)} % under the median): confirm it is genuine, new and the same part` });
      }
    }
    const sound = pricedRows.filter((r) => !tooLow.has(r.key));
    const soundMin = sound.length ? Math.min(...sound.map((r) => r.usd!)) : null;
    for (const r of sound) r.lowest = usd.length >= 2 && r.usd === soundMin;
    // Fastest: whoever says it has it; failing that, the shortest lead time on a quote.
    const inStock = rows.filter((r) => r.stock === "IN");
    const withLead = rows.filter((r) => r.leadDays != null);
    if (inStock.length && inStock.length < rows.length) for (const r of inStock) r.fastest = true;
    else if (!inStock.length && withLead.length >= 2) { const best = Math.min(...withLead.map((r) => r.leadDays!)); for (const r of withLead) r.fastest = r.leadDays === best; }
    // Cheapest first; the ones without a price last, the firmest source first among them.
    const rank: Record<StudyOrigin, number> = { OFFER: 0, BOUGHT: 1, INTERNET: 2 };
    rows.sort((a, b) => (a.usd ?? Infinity) - (b.usd ?? Infinity) || rank[a.origin] - rank[b.origin] || (b.score ?? 0) - (a.score ?? 0));
    return { n: it.n, code: it.code, description: it.description, qty: it.qty, rows, priced: usd.length, refUsd: usd.length >= 2 ? soundMin : null, minUsd, medianUsd: med, maxUsd, spreadPct: minUsd && maxUsd && minUsd > 0 && usd.length >= 2 ? Math.round((maxUsd / minUsd - 1) * 100) : null };
  });

  // What is missing to decide better, each with where to go and do it.
  const gaps: Study["gaps"] = [];
  const all = pieces.flatMap((p) => p.rows);
  if (!items.length) gaps.push({ es: "Falta: el producto o repuesto de esta Necesidad.", en: "Missing: this Need's product or spare part.", href: `/deals/${dealId}?tab=locate#pieza` });
  if (items.some((x) => !x.code)) gaps.push({ es: "Hay piezas sin número de parte: sin él SOLU no puede traer cotizaciones ni compras anteriores de esa referencia.", en: "Some pieces have no part number: without it SOLU cannot bring earlier quotes or purchases of that part.", href: `/deals/${dealId}?tab=locate#pieza` });
  if (items.length && !hunts.length) gaps.push({ es: "Todavía no se ha buscado esta pieza en internet: la búsqueda trae vendedores con precio y disponibilidad publicados.", en: "This piece has not been searched on the internet yet: the search brings sellers with published price and availability.", href: `/deals/${dealId}?tab=locate#internet` });
  if (items.length && !all.some((r) => r.origin === "OFFER")) gaps.push({ es: "Ningún proveedor nos ha cotizado esta referencia: pide cotización a varios a la vez.", en: "No supplier has quoted us this part: ask several for a quote at once.", href: `/localizar/rfq/nueva?deal=${dealId}` });
  const unpriced = all.filter((r) => r.usd == null && r.unit == null).length;
  if (unpriced) gaps.push({ es: `${unpriced} vendedor(es) no publican el precio: escríbeles desde la búsqueda («Enviar un correo con la solicitud»).`, en: `${unpriced} seller(s) do not publish the price: write to them from the search (“Send an email with the request”).`, href: hunts[0] ? `/localizar/internet/${hunts[0].id}` : null });
  const priced = all.filter((r) => r.usd != null).length;
  if (items.length && priced === 1) gaps.push({ es: "Solo hay un precio: con uno solo no hay con qué comparar.", en: "There is only one price: with a single one there is nothing to compare with.", href: null });

  return {
    madeAt: now.toISOString(), pieces, total: all.length, priced, gaps, noRate: [...noRate],
    rates: [...new Set(all.map((r) => (r.currency ?? "USD").toUpperCase()).filter((c) => c !== "USD" && fx.has(c)))].map((c) => ({ currency: c, usdPerUnit: fx.get(c)!.usdPerUnit })),
  };
}

export const originLabel = (o: StudyOrigin, t: (es: string, en: string) => string) => (o === "OFFER" ? t("Cotización del proveedor a nosotros", "Supplier's quote to us") : o === "BOUGHT" ? t("Lo que pagamos la última vez", "What we paid last time") : t("Precio publicado en internet", "Price published on the internet"));
export const originFirm = (o: StudyOrigin, t: (es: string, en: string) => string) => (o === "OFFER" ? t("dato firme mientras esté vigente", "firm while it is still valid") : o === "BOUGHT" ? t("referencia real, no una oferta", "a real reference, not an offer") : t("referencia: falta confirmarlo con el vendedor", "a reference: still to be confirmed with the seller"));
/** How a chosen row reads in the saved decision. */
export const rowLabel = (r: StudyRow) => `${r.seller}${r.unit != null ? ` · ${r.currency ?? "USD"} ${r.unit.toFixed(2)}` : ""}`;

/** One line for the Need's Localizar tab. */
export async function studyGlance(dealId: string): Promise<{ total: number; priced: number; minUsd: number | null; maxUsd: number | null; last: { decidedByName: string; createdAt: Date; chosenLabel: string | null } | null }> {
  const [s, last] = await Promise.all([buildStudy(dealId), db.purchaseStudy.findFirst({ where: { dealId }, orderBy: { createdAt: "desc" }, select: { decidedByName: true, createdAt: true, chosenLabel: true } })]);
  const mins = s.pieces.map((p) => p.minUsd).filter((v): v is number => v != null), maxs = s.pieces.map((p) => p.maxUsd).filter((v): v is number => v != null);
  return { total: s.total, priced: s.priced, minUsd: s.pieces.length === 1 && mins.length ? mins[0] : null, maxUsd: s.pieces.length === 1 && maxs.length ? maxs[0] : null, last };
}
