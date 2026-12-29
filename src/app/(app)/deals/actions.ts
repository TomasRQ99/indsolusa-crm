"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEdit } from "@/lib/permissions";
import { optionalDate, optionalId, optionalText, parseForm, requiredText } from "@/lib/forms";
import { refreshApp } from "@/lib/revalidate";
import { nextCode, today } from "@/lib/domain";
import { CAUSE_KEYS } from "@/lib/causes";
import { allCosted, otherTotal, passAtCost, pricesForEsagara, pricesKept, productRows, productsCost, repriceByCost, saleForEsagara, typedPrice, typedPriceMoves } from "@/lib/cost-lines";
import { linesTotal, sumMoney, subMoney, money2, mulMoney } from "@/lib/money";
import { BASE_CURRENCY, cleanCurrency } from "@/lib/currencies";
import { marketRate, rateSourceText } from "@/lib/fx-market";
import { remindQuoteAdjust } from "@/lib/quote-reminder";
import { partKey } from "@/lib/parts";
import { addWorkingDays } from "@/lib/holidays";
import { AI_MODEL } from "@/lib/ai";
import { cleanCountryOrAdded } from "@/lib/customer-fields";
import { canEdit } from "@/lib/permissions";

const stage = z.enum(["LEAD", "QUALIFIED", "PROPOSAL", "NEGOTIATION", "WON", "LOST"]);
const money = z.coerce.number().min(0).max(1e12);

const dealSchema = z.object({
  title: requiredText,
  amount: money,
  stage: stage.default("LEAD"),
  closeDate: optionalDate,
  accountId: z.string().min(1, "Pick an account"),
  contactId: optionalId,
  desiredResult: optionalText,
});

async function editableDeal(id: string) {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id }, select: { ownerId: true, code: true, poAcceptedAt: true } });
  assertCanEdit(user, deal.ownerId);
  return { user, deal };
}

export async function createDeal(formData: FormData) {
  const user = await requireUser();
  const data = parseForm(dealSchema, formData);
  const created = await db.$transaction(async (tx) => {
    const code = await nextCode("J", "deal", tx);
    return tx.deal.create({ data: { ...data, code, ownerId: user.id } });
  });
  refreshApp();
  if (formData.get("open") === "1") redirect(`/deals/${created.id}`);
}

export async function moveDealStage(id: string, formData: FormData) {
  const { deal } = await editableDeal(id);
  const { stage: next } = parseForm(z.object({ stage }), formData);
  await db.deal.update({
    where: { id },
    data: { stage: next, ...(next === "WON" && !deal.poAcceptedAt ? { poAcceptedAt: today() } : {}) },
  });
  refreshApp();
}

export async function deleteDeal(id: string) {
  await editableDeal(id);
  await db.deal.delete({ where: { id } });
  refreshApp();
  redirect("/deals");
}

const journeySchema = z.object({
  title: requiredText,
  amount: money,
  desiredResult: optionalText,
  promisedDate: optionalDate,
  promiseText: optionalText,
  supplierCost: money,
  freightCost: money,
  otherCosts: money,
  closeDate: optionalDate,
  offerValidUntil: optionalDate,
});

export async function updateJourney(id: string, formData: FormData) {
  await editableDeal(id);
  const data = parseForm(journeySchema, formData);
  await db.deal.update({ where: { id }, data });
  refreshApp();
}

export async function acceptCustomerPo(id: string, formData: FormData) {
  const { deal } = await editableDeal(id);
  const { customerPo, poAcceptedAt } = parseForm(
    z.object({ customerPo: requiredText, poAcceptedAt: optionalDate }),
    formData,
  );
  await db.$transaction(async (tx) => {
    const code = deal.code ?? (await nextCode("J", "deal", tx));
    await tx.deal.update({
      where: { id },
      data: { customerPo, poAcceptedAt: poAcceptedAt ?? today(), stage: "WON", code },
    });
  });
  refreshApp();
}

export async function setNextMove(id: string, formData: FormData) {
  await editableDeal(id);
  const data = parseForm(z.object({ nextMove: optionalText, nextMoveDate: optionalDate }), formData);
  await db.deal.update({ where: { id }, data: { ...data, waitingFor: null, waitingUntil: null } });
  if (formData.has("tab")) jback(id, formData, "siguiente");
  refreshApp();
}

export async function setWaiting(id: string, formData: FormData) {
  await editableDeal(id);
  const data = parseForm(z.object({ waitingFor: requiredText, waitingUntil: optionalDate }), formData);
  await db.deal.update({ where: { id }, data: { ...data, nextMove: null, nextMoveDate: null } });
  if (formData.has("tab")) jback(id, formData, "espera");
  refreshApp();
}

export async function completeNextMove(id: string, formData?: FormData) {
  await editableDeal(id);
  const deal = await db.deal.findUniqueOrThrow({ where: { id }, select: { nextMove: true, accountId: true } });
  const user = await requireUser();
  if (deal.nextMove) {
    await db.activity.create({
      data: { type: "NOTE", subject: deal.nextMove, body: "✓", userId: user.id, accountId: deal.accountId, dealId: id },
    });
  }
  await db.deal.update({ where: { id }, data: { nextMove: null, nextMoveDate: null } });
  if (formData?.has("tab")) jback(id, formData, "hecho");
  refreshApp();
}

export async function markResultAchieved(id: string) {
  await editableDeal(id);
  await db.deal.update({ where: { id }, data: { resultAchievedAt: new Date() } });
  refreshApp();
}

export async function addItem(dealId: string, formData: FormData) {
  await editableDeal(dealId);
  const data = parseForm(
    z.object({
      qty: z.coerce.number().int().min(1).max(1e6),
      code: optionalText,
      description: requiredText,
      unitPrice: money,
    }),
    formData,
  );
  await db.dealItem.create({ data: { ...data, dealId } });
  refreshApp();
}

export async function removeItem(dealId: string, itemId: string) {
  await editableDeal(dealId);
  await db.dealItem.delete({ where: { id: itemId, dealId } });
  refreshApp();
}

// ---------- Journey Workspace: feed information into each phase ----------

const TABS = ["resumen", "need", "locate", "source", "quote", "execute", "finance", "file", "result"] as const;
const PHASES = ["need", "source", "quote", "execute", "finance", "file", "result", "promise"] as const;
const fmtDay = (d: Date | null | undefined) => (d ? new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(d) : "—");
const dayOf = (s: FormDataEntryValue | null) => (s && String(s) ? new Date(`${String(s)}T00:00:00Z`) : null);
const txt = (fd: FormData, k: string, max = 2000) => {
  const v = String(fd.get(k) ?? "").trim().slice(0, max);
  return v || null;
};
const num = (fd: FormData, k: string) => {
  const raw = String(fd.get(k) ?? "").trim();
  if (!raw) return undefined;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 ? v : undefined;
};

/** Back to the same tab of the Journey with a short confirmation code. */
function jback(id: string, fd: FormData, ok: string): never {
  const tab = String(fd.get("tab") ?? "");
  const t = (TABS as readonly string[]).includes(tab) && tab !== "resumen" ? `tab=${tab}&` : "";
  refreshApp();
  redirect(`/deals/${id}?${t}ok=${ok}`);
}

async function logFact(userId: string, dealId: string, accountId: string, phase: string, subject: string, source: string | null) {
  await db.activity.create({ data: { type: "NOTE", subject: subject.slice(0, 200), userId, accountId, dealId, phase, source } });
}

/** Localizar: the exact piece is identified. It needs a product, and its part number or a photo; the note says which
 *  piece it is, and the supplier (one the company already worked with) where it will be looked for is optional. */
export async function markLocated(id: string, fd: FormData) {
  const { user } = await editableDeal(id);
  const d = await db.deal.findUniqueOrThrow({ where: { id }, select: { accountId: true, items: { select: { code: true } }, _count: { select: { files: true } } } });
  if (d.items.length === 0 || !(d.items.some((x) => !!x.code?.trim()) || d._count.files > 0)) { refreshApp(); redirect(`/deals/${id}?tab=locate&ok=sin-pieza#pieza`); }
  const supplierId = txt(fd, "supplierId", 40);
  const supplier = supplierId ? await db.supplier.findUnique({ where: { id: supplierId }, select: { id: true, name: true } }) : null;
  const note = txt(fd, "locatedNote", 500);
  await db.deal.update({ where: { id }, data: { locatedAt: new Date(), locatedByName: user.name, locatedNote: note, locatedSupplierId: supplier?.id ?? null } });
  await logFact(user.id, id, d.accountId, "source", `Pieza localizada${note ? `: ${note}` : ""}${supplier ? ` · se buscará con ${supplier.name}` : ""}`, "Localizar");
  refreshApp();
  redirect(`/deals/${id}?tab=locate&ok=localizada#localizada`);
}

/** Back to "not located yet" (the piece turned out to be another one). */
export async function unmarkLocated(id: string) {
  await editableDeal(id);
  await db.deal.update({ where: { id }, data: { locatedAt: null, locatedByName: null } });
  refreshApp();
  redirect(`/deals/${id}?tab=locate&ok=sin-localizar#localizada`);
}

/** A product added from the Localizar tab: what the customer asks for, with no price yet (the quote sets it). */
export async function addLocateItem(id: string, fd: FormData) {
  await editableDeal(id);
  const description = txt(fd, "description", 300), code = txt(fd, "code", 60);
  const qty = Math.max(1, Math.round(Number(fd.get("qty") ?? 1)) || 1);
  if (description || code) await db.dealItem.create({ data: { dealId: id, qty, code, description: description ?? code!, unitPrice: 0 } });
  refreshApp();
  redirect(`/deals/${id}?tab=locate&ok=${description || code ? "pieza" : "sin-pieza"}#pieza`);
}

/** The part number of a product, typed once it is known. */
export async function setItemCode(id: string, itemId: string, fd: FormData) {
  await editableDeal(id);
  await db.dealItem.updateMany({ where: { id: itemId, dealId: id }, data: { code: txt(fd, "code", 60) } });
  refreshApp();
  redirect(`/deals/${id}?tab=locate&ok=pieza#pieza`);
}

/** Need: what the customer wants to achieve, specs, by when, how it will be measured, cost of not solving it. */
export async function saveNeed(id: string, fd: FormData) {
  await editableDeal(id);
  await db.deal.update({
    where: { id },
    data: {
      desiredResult: txt(fd, "desiredResult"),
      needSpecs: txt(fd, "needSpecs"),
      neededBy: dayOf(fd.get("neededBy")),
      successMeasure: txt(fd, "successMeasure", 500),
      impactIfNot: txt(fd, "impactIfNot", 500),
      ...(fd.has("machine") ? { machine: txt(fd, "machine", 200) } : {}),
      ...(fd.has("internalNotes") ? { internalNotes: txt(fd, "internalNotes") } : {}),
    },
  });
  jback(id, fd, "need");
}

/** Customer promise. A change is kept as a fact so "What changed?" shows it. */
export async function savePromise(id: string, fd: FormData) {
  const { user } = await editableDeal(id);
  const before = await db.deal.findUniqueOrThrow({ where: { id }, select: { promiseText: true, promisedDate: true, originalPromisedDate: true, accountId: true } });
  const promiseText = txt(fd, "promiseText", 300);
  const promisedDate = dayOf(fd.get("promisedDate"));
  const was = fmtDay(before.promisedDate);
  const now = fmtDay(promisedDate);
  // The first promise stays as the original; every later date change is a revision with its cause.
  const revised = !!before.promisedDate && !!promisedDate && was !== now;
  const cause = String(fd.get("changeCause") ?? "");
  await db.deal.update({
    where: { id },
    data: {
      promiseText, promisedDate,
      ...(!before.originalPromisedDate && (before.promisedDate || promisedDate) ? { originalPromisedDate: before.promisedDate ?? promisedDate } : {}),
      ...(revised ? { promiseRevisions: { increment: 1 }, promiseRevisedAt: today(), promiseChangeCause: CAUSE_KEYS.includes(cause) ? cause : null } : {}),
    },
  });
  if (was !== now || (before.promiseText ?? "") !== (promiseText ?? "")) {
    await logFact(user.id, id, before.accountId, "promise", `Promesa al cliente: ${was} → ${now}${promiseText ? ` · ${promiseText}` : ""}`, txt(fd, "source", 200) ?? "Cambio registrado en la Necesidad");
  }
  jback(id, fd, "promise");
}

/** Source: how we will get it (candidates, brand, origin) and the cost structure. */
export async function saveSourcing(id: string, fd: FormData) {
  const { user } = await editableDeal(id);
  // Cost settlement sheet (same lines as the quote): the other costs are typed one by one; otherCosts is their total.
  const parts = { tax: num(fd, "taxCost") ?? 0, customs: num(fd, "customsCost") ?? 0, packing: num(fd, "packingCost") ?? 0, wire: num(fd, "wireCost") ?? 0, misc: num(fd, "miscCost") ?? 0, credit: num(fd, "creditAmount") ?? 0 };
  const creditSrc = txt(fd, "creditSrc", 200);
  const sheet = fd.has("taxCost");
  // A credit in our favor lowers the cost: it must say where it comes from.
  if (sheet && parts.credit > 0 && !creditSrc) {
    refreshApp();
    redirect(`/deals/${id}?tab=source&err=credito-fuente`);
  }
  const days = num(fd, "transitDays");
  // The Eságara the person typed decides the price (owner, 2026-11-19) and is earned on the product only (owner,
  // 2026-12-29): each product = its unit cost ÷ (1 − Eságara %); every other cost passes at cost.
  // Same rule as the quote's sheet (cotizaciones/actions.ts saveCosts). Never once the price is with the customer.
  // The supplier's price may be typed in the supplier's currency (owner, 2026-11-25): it is kept as typed, with the
  // rate used, and its USD value goes where the rest of SOLU reads the cost. A rate left empty takes the market's.
  // One row per product (owner, 2026-11-27): the supplier's total is the sum of the rows, never the box on screen.
  const rows = productRows(fd);
  let supplierUsd = rows ? productsCost(rows) : num(fd, "supplierCost");
  let fx: { costCurrency: string; supplierCostNative: number | null; costFxRate: number | null; costFxSource: string | null } | null = null;
  if (fd.has("costCurrency") && supplierUsd !== undefined) {
    const code = cleanCurrency(fd.get("costCurrency"));
    if (code === BASE_CURRENCY) fx = { costCurrency: BASE_CURRENCY, supplierCostNative: null, costFxRate: null, costFxSource: null };
    else {
      let rate = num(fd, "fxRate"); let src = txt(fd, "fxSource", 200);
      if (!(rate && rate > 0)) { const m = await marketRate(code); if (!m) { refreshApp(); redirect(`/deals/${id}?tab=source&err=tasa`); } rate = m!.usdPerUnit; src = rateSourceText(m!); }
      fx = { costCurrency: code, supplierCostNative: money2(supplierUsd), costFxRate: rate!, costFxSource: src ?? null };
      supplierUsd = mulMoney(supplierUsd, rate!);
    }
  }
  const itemSel = { orderBy: { id: "asc" }, select: { id: true, qty: true, code: true, description: true, unitPrice: true, unitCost: true, _count: { select: { deliveryLines: true } } } } as const;
  let cur = await db.deal.findUniqueOrThrow({ where: { id }, select: { amount: true, supplierCost: true, freightCost: true, otherCosts: true, costFxRate: true, quoteSentAt: true, stage: true, items: itemSel } });
  const committed = !!cur.quoteSentAt || cur.stage === "WON" || cur.stage === "LOST";
  let productsChanged = false;
  if (rows) {
    // The Need's products follow the rows: each keeps its cost; new rows are new products; a product whose row was
    // removed goes away. Once the price is with the customer only the costs change here (products change by a
    // revision of the quote), and a product with deliveries keeps its quantity and is never removed.
    const byId = new Map(cur.items.map((it) => [it.id, it]));
    const kept = new Set<string>();
    const firstAlone = cur.items.length === 0 && rows.length === 1 && Number(cur.amount) > 0;
    await db.$transaction(async (tx) => {
      for (const r of rows) {
        const it = r.id ? byId.get(r.id) : undefined;
        if (it) {
          kept.add(it.id);
          const locked = committed || it._count.deliveryLines > 0;
          const data = { unitCost: r.unitCost, ...(locked ? {} : { qty: r.qty }), ...(committed ? {} : { code: r.code, description: r.description }) };
          if ((data.qty ?? it.qty) !== it.qty || (!committed && (r.code !== it.code || r.description !== it.description))) productsChanged = true;
          await tx.dealItem.update({ where: { id: it.id }, data });
        } else if (!committed) {
          productsChanged = true;
          // The only product of a Need that already had a sale value takes that value as its price.
          await tx.dealItem.create({ data: { dealId: id, qty: r.qty, code: r.code, description: r.description, unitCost: r.unitCost, unitPrice: firstAlone ? money2((Number(cur.amount) / r.qty).toFixed(6)) : 0 } });
        }
      }
      if (!committed) {
        const gone = cur.items.filter((it) => !kept.has(it.id) && it._count.deliveryLines === 0).map((it) => it.id);
        if (gone.length) { productsChanged = true; await tx.dealItem.deleteMany({ where: { id: { in: gone }, dealId: id } }); }
      }
    });
    cur = { ...cur, items: await db.dealItem.findMany({ where: { dealId: id }, ...itemSel }) };
    // What is saved is what the products add up to (a locked quantity may differ from the one on screen).
    const native = productsCost(cur.items);
    supplierUsd = fx && fx.costFxRate ? mulMoney(native, fx.costFxRate) : native;
    if (fx && fx.costFxRate) fx.supplierCostNative = native;
  }
  // The Eságara is earned on the product only (owner, 2026-12-29): the product in USD, and what passes to the
  // customer at cost (shipping, taxes, customs, packing, wire, other, less the credit).
  const productUsd = money2(supplierUsd ?? cur.supplierCost);
  const pass = passAtCost(num(fd, "freightCost") ?? cur.freightCost, sheet ? otherTotal(parts) : num(fd, "otherCosts") ?? cur.otherCosts);
  const newCost = sumMoney([productUsd, pass]);
  // USD per unit of the currency the products' costs are typed in (null = dollars).
  const usdPerUnit = fx ? fx.costFxRate : cur.costFxRate ? Number(cur.costFxRate) : null;
  const rawPct = String(fd.get("esagaraPct") ?? "").trim().replace(",", ".");
  const wantPct = rawPct === "" ? null : Number(rawPct);
  // A price typed in «Precio de venta» is taken as typed (owner, 2026-12-11); otherwise the Eságara gives it.
  const typed = committed ? null : typedPrice(fd.get("priceBy"), fd.get("salePrice"));
  const target = committed ? null : typed ?? saleForEsagara(productUsd, pass, wantPct);
  // The price also moves when a product has no price yet (a product just added) and every product has its cost.
  const itemsSale = linesTotal(cur.items, (l) => l.qty, (l) => l.unitPrice);
  const saleNow = itemsSale > 0 ? itemsSale : Number(cur.amount);
  const waiting = allCosted(cur.items) && cur.items.some((it) => !(Number(it.unitPrice) > 0));
  const reprice = target != null && (typed != null ? typedPriceMoves(saleNow, typed, waiting) : !pricesKept(subMoney(saleNow, pass), productUsd, wantPct!, waiting));
  // From the Eságara: each product alone plus its part of what passes at cost. From a typed total (or when a
  // product has no cost of its own): the total spread over the products.
  const prices = reprice ? (typed == null ? pricesForEsagara(cur.items, usdPerUnit, pass, wantPct) : null) ?? repriceByCost(cur.items, target!) : [];
  const newAmount = reprice ? (cur.items.length ? linesTotal(cur.items.map((it, n) => ({ qty: it.qty, p: prices[n] })), (l) => l.qty, (l) => l.p) : target!) : null;
  if (reprice) await db.$transaction(cur.items.flatMap((it, n) => (prices[n] !== Number(it.unitPrice) ? [db.dealItem.update({ where: { id: it.id }, data: { unitPrice: prices[n] } })] : [])));
  await db.deal.update({
    where: { id },
    data: {
      ...(newAmount != null ? { amount: newAmount } : {}),
      sourcingNote: txt(fd, "sourcingNote"),
      ...(supplierUsd !== undefined ? { supplierCost: supplierUsd } : {}),
      ...(fx ?? {}),
      ...(num(fd, "freightCost") !== undefined ? { freightCost: num(fd, "freightCost") } : {}),
      ...(sheet
        ? { otherCosts: otherTotal(parts), taxCost: parts.tax, customsCost: parts.customs, packingCost: parts.packing, wireCost: parts.wire, creditAmount: parts.credit, creditSrc: parts.credit > 0 ? creditSrc : null, transitDays: days === undefined ? null : Math.min(365, Math.round(days)) }
        : num(fd, "otherCosts") !== undefined ? { otherCosts: num(fd, "otherCosts") } : {}),
    },
  });
  // A quote already open as a draft does not follow the Need: leave the person a reminder to adjust it there.
  if (reprice || productsChanged || newCost !== sumMoney([cur.supplierCost, cur.freightCost, cur.otherCosts])) await remindQuoteAdjust(id, user.lang === "EN" ? "EN" : "ES");
  jback(id, fd, "source");
}

/** Quote: sale value and commercial terms. */
export async function saveQuote(id: string, fd: FormData) {
  await editableDeal(id);
  await db.deal.update({
    where: { id },
    data: {
      ...(num(fd, "amount") !== undefined ? { amount: num(fd, "amount") } : {}),
      incoterm: txt(fd, "incoterm", 60),
      paymentTerms: txt(fd, "paymentTerms", 200),
      offerValidUntil: dayOf(fd.get("offerValidUntil")),
      closeDate: dayOf(fd.get("closeDate")),
    },
  });
  jback(id, fd, "quote");
}

export async function markQuoteSent(id: string, fd: FormData) {
  const { user } = await editableDeal(id);
  const deal = await db.deal.findUniqueOrThrow({ where: { id }, select: { accountId: true, stage: true } });
  const sentOn = dayOf(fd.get("sentOn")) ?? today();
  await db.deal.update({
    where: { id },
    data: { quoteSentAt: sentOn, ...(deal.stage === "LEAD" || deal.stage === "QUALIFIED" ? { stage: "PROPOSAL" as const } : {}) },
  });
  await logFact(user.id, id, deal.accountId, "quote", "Cotización enviada al cliente", txt(fd, "source", 200) ?? "Correo al cliente");
  jback(id, fd, "quote-sent");
}

/** Carrier ETA: the carrier's own date, kept apart from SOLU's estimate and the customer promise. */
export async function setCarrierEta(poId: string, fd: FormData) {
  const user = await requireUser();
  const po = await db.supplierPO.findUniqueOrThrow({ where: { id: poId }, include: { deal: { select: { id: true, ownerId: true, accountId: true } } } });
  assertCanEdit(user, po.deal.ownerId);
  const carrierEta = dayOf(fd.get("carrierEta"));
  const source = txt(fd, "carrierEtaSource", 200);
  await db.supplierPO.update({
    where: { id: poId },
    data: {
      carrierName: txt(fd, "carrierName", 120) ?? po.carrierName,
      tracking: txt(fd, "tracking", 120) ?? po.tracking,
      carrierEta,
      carrierEtaAt: new Date(),
      carrierEtaSource: source,
      ...(po.shippedAt || !carrierEta ? {} : { shippedAt: today() }),
    },
  });
  await logFact(user.id, po.deal.id, po.deal.accountId, "execute", `ETA del transportista para ${po.code}: ${carrierEta ? fmtDay(carrierEta) : "sin fecha"}`, source ?? txt(fd, "carrierName", 120));
  jback(po.deal.id, fd, "eta");
}

/** Confirm a fact that was registered as uncertain. */
export async function confirmFact(activityId: string, fd: FormData) {
  const user = await requireUser();
  const a = await db.activity.findUniqueOrThrow({ where: { id: activityId }, include: { deal: { select: { id: true, ownerId: true } } } });
  if (!a.deal) throw new Error("Not a Need fact");
  assertCanEdit(user, a.deal.ownerId);
  await db.activity.update({ where: { id: activityId }, data: { uncertain: false, source: txt(fd, "source", 200) ?? a.source } });
  jback(a.deal.id, fd, "confirmed");
}

/** Result: what the customer actually achieved, in their words. */
export async function saveResult(id: string, fd: FormData) {
  const { user } = await editableDeal(id);
  const deal = await db.deal.findUniqueOrThrow({ where: { id }, select: { accountId: true, resultAchievedAt: true } });
  const achieved = fd.get("achieved") === "1";
  const resultNote = txt(fd, "resultNote");
  await db.deal.update({
    where: { id },
    data: { resultNote, resultAchievedAt: achieved ? deal.resultAchievedAt ?? new Date() : null },
  });
  if (achieved && !deal.resultAchievedAt) await logFact(user.id, id, deal.accountId, "result", "El cliente confirmó que logró su resultado", txt(fd, "source", 200));
  jback(id, fd, "result");
}

/** Business File: administrative data that should not be protagonist elsewhere. */
export async function saveFile(id: string, fd: FormData) {
  await editableDeal(id);
  const title = txt(fd, "title", 200);
  const contactId = String(fd.get("contactId") ?? "");
  await db.deal.update({
    where: { id },
    data: { ...(title ? { title } : {}), contactId: contactId || null, customerPo: txt(fd, "customerPo", 80), poAcceptedAt: dayOf(fd.get("poAcceptedAt")) },
  });
  jback(id, fd, "file");
}

/** Record seen time for "what changed since my last visit". A new visit starts after 2 hours away. */
export async function markJourneySeen(id: string) {
  const user = await requireUser();
  const now = new Date();
  await db.journeyView.upsert({
    where: { userId_dealId: { userId: user.id, dealId: id } },
    create: { userId: user.id, dealId: id, seenAt: now, prevSeenAt: now },
    update: { prevSeenAt: now, seenAt: now },
  });
  refreshApp();
  redirect(`/deals/${id}?ok=seen`);
}

// ---------- New request (the first step of an order) and the files of a Need ----------

const FILE_MIMES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 6;

async function storeFiles(dealId: string, fd: FormData, by: string, room = MAX_FILES) {
  const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, Math.max(0, room));
  let saved = 0, skipped = 0;
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES || !FILE_MIMES.includes(file.type)) { skipped++; continue; }
    await db.needFile.create({ data: { dealId, name: file.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120) || "archivo", mime: file.type, size: file.size, data: new Uint8Array(await file.arrayBuffer()), uploadedByName: by } });
    saved++;
  }
  return { saved, skipped };
}

/** A customer asks for something: the Need is created with who asks, what they need, the product or spare part
 *  (registered in the parts catalogue so it is not typed again), the customer's machine, notes for internal use,
 *  photos, and the date of the next contact. With "send the email" ticked, the person lands on the confirmation
 *  email already written, to review and send it. */
export async function createNeed(fd: FormData) {
  const user = await requireUser();
  let accountId = String(fd.get("accountId") ?? "");
  const title = txt(fd, "title", 150);
  if (!accountId || !title) redirect("/deals?err=nueva");
  // The customer's two addresses, typed or read by the AI from the email signature: billing (Account.address …) and
  // shipping (same as billing, or its own). They print on the quote and the invoice (BILL TO / SHIP TO).
  const placeOf = (p: string) => ({ address: txt(fd, `${p}Address`, 300), city: txt(fd, `${p}City`, 120), region: txt(fd, `${p}Region`, 120), postalCode: txt(fd, `${p}PostalCode`, 20), country: cleanCountryOrAdded(fd.get(`${p}Country`)) });
  const placeForm = fd.get("placeForm") === "1";
  const bill = placeOf("bill");
  const ship = placeOf("ship");
  const ownShip = fd.get("shipSame") !== "1" && !!(ship.address || ship.city);
  const shipData = ownShip ? { shipSame: false, shipAddress: ship.address, shipCity: ship.city, shipRegion: ship.region, shipPostalCode: ship.postalCode, shipCountry: ship.country } : { shipSame: true };
  // "+ Crear cliente nuevo": the customer is created here, with its name and, when known, its address (the rest is completed in Clientes).
  // A customer that already has that same name is used instead of making a second one.
  if (accountId === "__new") {
    const name = txt(fd, "newAccountName", 200);
    if (!name) redirect("/deals?err=cliente-nuevo");
    const same = await db.account.findFirst({ where: { internal: false, name: { equals: name!, mode: "insensitive" } }, select: { id: true } });
    accountId = same?.id ?? (await db.account.create({ data: { name: name!, website: txt(fd, "newAccountWebsite", 200), ownerId: user.id, ...(placeForm ? { ...bill, ...shipData } : {}) }, select: { id: true } })).id;
  }
  const account = await db.account.findFirst({ where: { id: accountId, internal: false }, select: { id: true, ownerId: true, address: true, city: true, region: true, postalCode: true, country: true, shipSame: true, shipAddress: true } });
  if (!account) redirect("/deals?err=nueva");
  if (placeForm) {
    // A registered customer: whoever may edit it saves what was typed; anyone else only fills what was empty.
    const may = canEdit(user, account.ownerId);
    const fill = Object.fromEntries((Object.entries(bill) as [keyof typeof bill, string | null][]).filter(([k, v]) => v && v !== account[k] && (may || !account[k]?.trim())));
    const shipFill = ownShip ? (may || (account.shipSame && !account.shipAddress?.trim()) ? shipData : {}) : may && !account.shipSame ? shipData : {};
    if (Object.keys(fill).length || Object.keys(shipFill).length) await db.account.update({ where: { id: account.id }, data: { ...fill, ...shipFill } });
  }
  const contactId = String(fd.get("contactId") ?? "");
  let contact: { id: string } | null = null;
  if (contactId === "__new") {
    const full = txt(fd, "newContactName", 160);
    const mail = (txt(fd, "newContactEmail", 200) ?? "").toLowerCase();
    const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) ? mail : null;
    if (full || email) {
      const [first, ...rest] = (full ?? email!.split("@")[0]).split(/\s+/);
      contact = (email ? await db.contact.findFirst({ where: { accountId, email: { equals: email, mode: "insensitive" } }, select: { id: true } }) : null)
        ?? await db.contact.create({ data: { firstName: first, lastName: rest.join(" "), email, phone: txt(fd, "newContactPhone", 40), title: txt(fd, "newContactTitle", 120), accountId }, select: { id: true } });
    }
  } else if (contactId) contact = await db.contact.findFirst({ where: { id: contactId, accountId }, select: { id: true } });
  const itemDescription = txt(fd, "itemDescription", 300);
  const itemCode = txt(fd, "itemCode", 60);
  const qty = Math.max(1, Math.min(100000, Math.round(num(fd, "itemQty") ?? 1)));
  // Next contact: the date the person chose; with none, two working days from today (what the email promises).
  const nextContact = dayOf(fd.get("nextContact")) ?? addWorkingDays(today(), 2);
  const created = await db.$transaction(async (tx) => {
    const code = await nextCode("J", "deal", tx);
    const deal = await tx.deal.create({
      data: {
        title: title!, amount: 0, stage: "LEAD", accountId, contactId: contact?.id ?? null, code, ownerId: user.id,
        needSpecs: txt(fd, "needSpecs"), desiredResult: txt(fd, "desiredResult", 300), internalNotes: txt(fd, "internalNotes"), machine: txt(fd, "machine", 200),
        nextMove: "Contactar al cliente: avance de su solicitud", nextMoveDate: nextContact,
      },
    });
    if (itemDescription || itemCode) {
      await tx.dealItem.create({ data: { dealId: deal.id, qty, code: itemCode, description: itemDescription ?? itemCode!, unitPrice: 0 } });
      // A new code is registered right away, so the next request picks it from the list.
      const key = itemCode ? partKey(itemCode) : "";
      if (key.length >= 3 && !(await tx.part.findUnique({ where: { mpnKey: key }, select: { id: true } }))) {
        await tx.part.create({ data: { mpn: itemCode!, mpnKey: key, name: itemDescription ?? itemCode!, createdByName: user.name } });
      }
    }
    await tx.activity.create({ data: { type: "NOTE", subject: `Solicitud recibida: ${title}`.slice(0, 200), userId: user.id, accountId, dealId: deal.id, phase: "need", source: "Nueva Necesidad" } });
    return deal;
  });
  await storeFiles(created.id, fd, user.name);
  // Built from a conversation in Comunicación: that conversation now belongs to this Need.
  const threadId = String(fd.get("threadId") ?? "").slice(0, 40);
  if (threadId) await db.commThread.updateMany({ where: { id: threadId, dealId: null, OR: [{ accountId }, { accountId: null }] }, data: { dealId: created.id, accountId } });
  refreshApp();
  if (fd.get("sendAck") !== "1") redirect(`/deals/${created.id}?tab=need&ok=creada`);
  // The reply "Crear Necesidad con IA" prepared travels with the form: it opens in the email as a draft to review.
  const aiBody = String(fd.get("aiBody") ?? "").trim().slice(0, 6000);
  const draft = aiBody ? await db.aiDraft.create({ data: { dealId: created.id, kind: "ACK", lang: user.lang === "EN" ? "EN" : "ES", subject: `${(txt(fd, "aiSubject", 220) ?? "Recibimos su solicitud").replace(/\s+/g, " ")} (${created.code})`, body: aiBody, model: AI_MODEL, createdById: user.id, createdByName: user.name }, select: { id: true } }) : null;
  redirect(`/correo/nuevo?tpl=ACK&id=${created.id}${draft ? `&lang=${user.lang === "EN" ? "EN" : "ES"}&borrador=${draft.id}` : ""}`);
}

export async function addNeedFiles(id: string, fd: FormData) {
  const { user } = await editableDeal(id);
  const have = await db.needFile.count({ where: { dealId: id } });
  const r = await storeFiles(id, fd, user.name, 20 - have);
  refreshApp();
  const where = fd.get("back") === "locate" ? "tab=locate" : "tab=need";
  redirect(`/deals/${id}?${where}&ok=${r.saved ? (r.skipped ? "archivos-parte" : "archivos") : "archivos-nada"}#${where === "tab=locate" ? "fotos" : "archivos"}`);
}

export async function removeNeedFile(id: string, fileId: string) {
  await editableDeal(id);
  await db.needFile.deleteMany({ where: { id: fileId, dealId: id } });
  refreshApp();
  redirect(`/deals/${id}?tab=need&ok=archivo-quitado#archivos`);
}
