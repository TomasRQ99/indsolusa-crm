"use server";

import { fullAddress, shipPlace } from "@/lib/customer-fields";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { withTestData } from "@/lib/test-mode";
import { requireUser } from "@/lib/auth";
import { assertCanEdit } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { nextDocNumber, today } from "@/lib/domain";
import { buildQuote, costOf, quoteInclude, quoteNo, saleOf, validUntil } from "@/lib/quote";
import { quoteFloor } from "@/lib/esagara-gate";
import { scopeState } from "@/lib/scope";
import { costDrops } from "@/lib/esagara-rules";
import { makeI18n } from "@/lib/i18n";
import { money2, mulMoney, sumMoney } from "@/lib/money";
import { allCosted, otherTotal, priceForEsagara, pricesKept, productRows, productsCost, repriceByCost, typedPrice, typedPriceMoves } from "@/lib/cost-lines";
import { syncItemPrices } from "@/lib/item-prices";
import { clearQuoteAdjust } from "@/lib/quote-reminder";
import { COST_STATUS } from "@/lib/proposal-rules";
import { sellerMissing, sellerOf } from "@/lib/sellers";
import { RATE_MAX, RATE_MIN, docBlockers, effectiveIvaPct, type SellerSnap } from "@/lib/quote-doc";
import { TRM_SOURCE, trmFor } from "@/lib/fx";
import { BASE_CURRENCY, cleanCurrency } from "@/lib/currencies";
import { marketRate, rateSourceText } from "@/lib/fx-market";

const dayOf = (s: FormDataEntryValue | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? new Date(`${String(s)}T00:00:00Z`) : null);
const txt = (fd: FormData, k: string, max = 2000) => {
  const v = String(fd.get(k) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
  return v || null;
};
const num = (fd: FormData, k: string) => {
  const raw = String(fd.get(k) ?? "").trim().replace(",", ".");
  if (!raw) return null;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 && v < 1e12 ? v : null;
};
const int = (fd: FormData, k: string) => {
  const v = num(fd, k);
  return v == null ? null : Math.round(v);
};

const back = (id: string, qs: string): never => {
  refreshApp();
  redirect(`/cotizaciones/${id}?${qs}`);
};

async function editableQuote(id: string) {
  const user = await requireUser();
  const q = await db.quote.findUniqueOrThrow({ where: { id }, include: { deal: { select: { id: true, ownerId: true, accountId: true } } } });
  assertCanEdit(user, q.deal.ownerId);
  return { user, q };
}

async function draftOnly(id: string) {
  const r = await editableQuote(id);
  if (r.q.status !== "DRAFT") back(id, "err=presentada");
  return r;
}

/** New quote for a Journey: starts from what the Journey already knows (products, costs, terms). */
export async function createQuote(dealId: string) {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, include: { items: true, account: true } });
  assertCanEdit(user, deal.ownerId);
  const open = await db.quote.findFirst({ where: { dealId, status: "DRAFT" } });
  if (open) back(open.id, "ok=abierta");
  const q = await db.$transaction(async (tx) => {
    const number = await nextDocNumber(tx);
    return tx.quote.create({
      data: {
        dealId,
        number,
        lang: deal.account.docLang,
        createdById: user.id,
        // A supplier price typed on the Need in the supplier's currency arrives as it was typed, with its rate.
        ...(deal.costCurrency !== BASE_CURRENCY && deal.supplierCostNative != null && deal.costFxRate != null
          ? { supplierCost: deal.supplierCostNative, costCurrency: deal.costCurrency, fxRate: deal.costFxRate, fxSource: deal.costFxSource }
          : { supplierCost: deal.supplierCost }),
        freightCost: deal.freightCost,
        otherCosts: deal.otherCosts,
        taxCost: deal.taxCost, customsCost: deal.customsCost, packingCost: deal.packingCost, wireCost: deal.wireCost,
        creditAmount: deal.creditAmount, creditSrc: deal.creditSrc, transitDays: deal.transitDays,
        incoterm: deal.incoterm,
        paymentTerms: deal.paymentTerms ?? `Net ${deal.account.paymentTermsDays}`,
        billTo: [deal.account.name, fullAddress(deal.account, deal.account.docLang !== "EN")].filter(Boolean).join("\n"),
        shipTo: [deal.account.name, fullAddress(shipPlace(deal.account), deal.account.docLang !== "EN")].filter(Boolean).join("\n"),
        promiseText: deal.promiseText,
        lines: { create: deal.items.map((it, n) => ({ position: n, qty: it.qty, code: it.code, description: it.description, unitPrice: it.unitPrice, unitCost: it.unitCost })) },
      },
    });
  });
  back(q.id, "ok=creada");
}

/** Solution · promise. */
export async function saveSolution(id: string, fd: FormData) {
  await draftOnly(id);
  await db.quote.update({
    where: { id },
    data: {
      solution: txt(fd, "solution", 400),
      supplyPrimary: txt(fd, "supplyPrimary", 300),
      supplyAlt: txt(fd, "supplyAlt", 300),
      promiseText: txt(fd, "promiseText", 300),
      promiseCondition: txt(fd, "promiseCondition", 300),
    },
  });
  back(id, "ok=solucion");
}

/** "Completa para presentar": the one form at the top of a draft with only what is still missing. Empty fields change nothing. */
export async function completeQuote(id: string, fd: FormData) {
  const { q } = await draftOnly(id);
  const data: Record<string, string | number> = {};
  for (const [k, max] of [["solution", 400], ["promiseText", 300], ["promiseCondition", 300], ["supplierSrc", 200]] as const) {
    const v = txt(fd, k, max);
    if (v) data[k] = v;
  }
  let lo = int(fd, "leadMinDays"), hi = int(fd, "leadMaxDays");
  if (lo != null && hi != null && hi < lo) [lo, hi] = [hi, lo];
  if (lo != null) data.leadMinDays = lo;
  if (hi != null) data.leadMaxDays = hi;
  // The cost is only typed here when the quote has none yet (a first value is never a silent drop) and it is in dollars.
  const cost = num(fd, "supplierCost");
  if (cost && cost > 0 && !(Number(q.supplierCost) > 0) && q.costCurrency === BASE_CURRENCY) data.supplierCost = money2(cost);
  if (Object.keys(data).length) await db.quote.update({ where: { id }, data });
  const lines = await db.quoteLine.findMany({ where: { quoteId: id }, select: { id: true, qty: true, unitPrice: true, unitCost: true } });
  // The cost typed here is the cost of the quote's only product: it stays on that product too (when it divides to the cent).
  if (data.supplierCost != null && lines.length === 1 && lines[0].unitCost == null && lines[0].qty > 0) {
    const unit = money2((Number(data.supplierCost) / lines[0].qty).toFixed(6));
    if (money2((unit * lines[0].qty).toFixed(6)) === money2(data.supplierCost)) await db.quoteLine.update({ where: { id: lines[0].id }, data: { unitCost: unit } });
  }
  for (const l of lines) {
    const p = num(fd, `price_${l.id}`);
    if (p && p > 0 && !(Number(l.unitPrice) > 0)) await db.quoteLine.update({ where: { id: l.id }, data: { unitPrice: money2(p) } });
  }
  const result = txt(fd, "desiredResult", 300);
  if (result) await db.deal.updateMany({ where: { id: q.deal.id, desiredResult: null }, data: { desiredResult: result } });
  back(id, "ok=completa");
}

/** Landed cost: each component keeps its source; a change records why. */
const costStatus = (fd: FormData, k: string) => { const v = String(fd.get(k) ?? ""); return COST_STATUS[v] ? v : null; };

/** Market rate of a supplier currency against the dollar, for the cost form (shown before saving). */
export async function previewMarketRate(currency: string): Promise<{ ok: true; usdPerUnit: number; unitsPerUsd: number; sourceText: string; stale: boolean } | { ok: false }> {
  await requireUser();
  const r = await marketRate(cleanCurrency(currency));
  return r ? { ok: true, usdPerUnit: r.usdPerUnit, unitsPerUsd: r.unitsPerUsd, sourceText: rateSourceText(r), stale: r.stale } : { ok: false };
}

/** One click on a draft: replace the quote's rate with the market's, with its source and time. */
export async function applyMarketRate(id: string) {
  const { q } = await draftOnly(id);
  if (q.costCurrency === BASE_CURRENCY) back(id, "err=estado");
  const r = await marketRate(q.costCurrency);
  if (!r) back(id, "err=tasa-mercado");
  await db.quote.update({ where: { id }, data: { fxRate: r!.usdPerUnit, fxSource: rateSourceText(r!) } });
  back(id, "ok=tasa-mercado");
}

export async function saveCosts(id: string, fd: FormData) {
  const { q } = await draftOnly(id);
  const cur = cleanCurrency(fd.get("costCurrency"));
  // Supplier paid in its own currency: the cost needs a rate to become dollars. None typed = the market's rate now.
  let fxRate: number | null = null, fxSource: string | null = null;
  if (cur !== BASE_CURRENCY) {
    const typed = num(fd, "fxRate");
    if (typed && typed > 0) {
      fxRate = typed;
      fxSource = txt(fd, "fxSource", 200);
    } else {
      const r = await marketRate(cur);
      if (!r) back(id, "err=tasa-mercado");
      fxRate = r!.usdPerUnit;
      fxSource = rateSourceText(r!);
    }
  }
  // Eságara Gate §49: a known cost can't go down silently to lift the Eságara — it needs a reason (and stays audited).
  // The supplier's cost is compared in dollars (its amount × its rate), so changing currency is neither a false
  // drop nor a hidden one. Same amount, same currency and a rate that follows the market is the market moving, not a person.
  // One row per product (owner, 2026-11-27): the supplier's total is the sum of the rows, never the box on screen.
  const rows = productRows(fd);
  const newSupplier = rows ? productsCost(rows) : num(fd, "supplierCost") ?? 0;
  const usdBefore = q.fxRate ? mulMoney(q.supplierCost, q.fxRate) : money2(q.supplierCost);
  let usdAfter = fxRate ? mulMoney(newSupplier, fxRate) : money2(newSupplier);
  if (fxRate && cur === q.costCurrency && money2(newSupplier) === money2(q.supplierCost) && usdAfter < usdBefore) {
    const m = await marketRate(cur, { wait: false });
    if (m && Math.abs(fxRate - m.usdPerUnit) / m.usdPerUnit < 0.005) usdAfter = usdBefore;
  }
  // Cost settlement: the other costs are typed one by one and stored with their total (otherCosts).
  const parts = {
    tax: num(fd, "taxCost") ?? 0, customs: num(fd, "customsCost") ?? 0, packing: num(fd, "packingCost") ?? 0,
    wire: num(fd, "wireCost") ?? 0, misc: num(fd, "miscCost") ?? 0, credit: num(fd, "creditAmount") ?? 0,
  };
  const creditSrc = txt(fd, "creditSrc", 200);
  // A credit in our favor lowers the cost: it must say where it comes from (credit note, balance with the carrier…).
  if (parts.credit > 0 && !creditSrc) back(id, "err=credito-fuente");
  const otherCosts = otherTotal(parts);
  // The drop rule looks at the costs before the credit: the credit is explained by its own source.
  const drops = costDrops(
    { supplierCost: usdBefore, freightCost: Number(q.freightCost), otherCosts: sumMoney([q.otherCosts, q.creditAmount]) },
    { supplierCost: usdAfter, freightCost: num(fd, "freightCost") ?? 0, otherCosts: sumMoney([otherCosts, parts.credit]) },
  );
  if (drops.length && !txt(fd, "changeNote", 300)) back(id, "err=motivo-costo");
  // The Eságara the person typed decides the price (owner, 2026-11-19): price = total cost ÷ (1 − Eságara %).
  // The box comes filled with the Eságara the prices already leave, so a sheet saved without touching it and
  // without changing a cost changes no price; a cost that moves keeps the Eságara and moves the price.
  // The quote's products follow the rows of the sheet: each keeps its cost, new rows are new products (their price
  // comes from the Eságara below), and a product whose row was removed leaves the document.
  if (rows) {
    const had = await db.quoteLine.findMany({ where: { quoteId: id }, select: { id: true } });
    const known = new Set(had.map((l) => l.id));
    const kept = new Set(rows.map((r) => r.id).filter((x): x is string => !!x && known.has(x)));
    await db.$transaction([
      db.quoteLine.deleteMany({ where: { quoteId: id, id: { notIn: [...kept] } } }),
      ...rows.map((r, n) => (r.id && known.has(r.id)
        ? db.quoteLine.update({ where: { id: r.id, quoteId: id }, data: { position: n, qty: r.qty, code: r.code, description: r.description, unitCost: r.unitCost } })
        : db.quoteLine.create({ data: { quoteId: id, position: n, qty: r.qty, code: r.code, description: r.description, unitCost: r.unitCost, unitPrice: 0 } }))),
    ]);
  }
  const lines = await db.quoteLine.findMany({ where: { quoteId: id }, orderBy: { position: "asc" }, select: { id: true, qty: true, unitPrice: true, unitCost: true } });
  const newCost = sumMoney([fxRate ? mulMoney(newSupplier, fxRate) : money2(newSupplier), num(fd, "freightCost") ?? 0, otherCosts]);
  const wantPct = num(fd, "esagaraPct");
  // A price typed in «Precio de venta» is taken as typed (owner, 2026-12-11); otherwise the Eságara gives it.
  const typed = typedPrice(fd.get("priceBy"), fd.get("salePrice"));
  const target = typed ?? priceForEsagara(newCost, wantPct);
  // The price also moves when a product has no price yet (a product just added) and every product has its cost.
  const waiting = allCosted(lines) && lines.some((l) => !(Number(l.unitPrice) > 0));
  const reprice = target != null && lines.length > 0 && (typed != null ? typedPriceMoves(saleOf(lines), typed, waiting) : !pricesKept(saleOf(lines), newCost, wantPct!, waiting));
  const prices = reprice ? repriceByCost(lines, target!) : [];
  await db.$transaction(lines.flatMap((l, n) => (reprice && prices[n] !== Number(l.unitPrice) ? [db.quoteLine.update({ where: { id: l.id }, data: { unitPrice: prices[n] } })] : [])));
  await db.quote.update({
    where: { id },
    data: {
      costCurrency: cur,
      fxRate,
      fxSource,
      supplierCost: newSupplier,
      supplierSrc: txt(fd, "supplierSrc", 200),
      freightCost: num(fd, "freightCost") ?? 0,
      freightSrc: txt(fd, "freightSrc", 200),
      otherCosts,
      otherSrc: txt(fd, "otherSrc", 200),
      taxCost: parts.tax,
      customsCost: parts.customs,
      packingCost: parts.packing,
      wireCost: parts.wire,
      creditAmount: parts.credit,
      creditSrc: parts.credit > 0 ? creditSrc : null,
      transitDays: int(fd, "transitDays"),
      // C5 §15: how firm each cost is. The form no longer asks: SOLU derives it from amount, source and supplier confirmation.
      supplierStatus: costStatus(fd, "supplierStatus"),
      freightStatus: costStatus(fd, "freightStatus"),
      otherStatus: costStatus(fd, "otherStatus"),
      changeNote: txt(fd, "changeNote", 300),
    },
  });
  // The reminder "adjust this quote: the Need changed" is answered by saving this sheet.
  await clearQuoteAdjust(q.deal.id);
  back(id, reprice ? (typed != null ? "ok=costos-precio-escrito" : "ok=costos-precio") : "ok=costos");
}

/** Terms printed on the document and the customer's decision path. */
export async function saveTerms(id: string, fd: FormData) {
  const { q } = await editableQuote(id);
  const lang = fd.get("lang") === "ES" ? "ES" : "EN";
  const decision = {
    decisionAt: dayOf(fd.get("decisionAt")),
    decisionLabel: txt(fd, "decisionLabel", 80),
    decisionPath: txt(fd, "decisionPath", 400),
    decisionEvidence: txt(fd, "decisionEvidence", 300),
    promiseDecideBy: dayOf(fd.get("promiseDecideBy")),
    supplierValidUntil: dayOf(fd.get("supplierValidUntil")),
    supplyConfirmed: fd.get("supplyConfirmed") === "1",
  };
  // After presenting, the document is immutable: only the decision future can still be updated.
  const docFields =
    q.status === "DRAFT"
      ? {
          lang: lang as "ES" | "EN",
          billTo: txt(fd, "billTo", 400),
          shipTo: txt(fd, "shipTo", 400),
          leadMinDays: int(fd, "leadMinDays"),
          leadMaxDays: int(fd, "leadMaxDays"),
          incoterm: txt(fd, "incoterm", 80),
          paymentTerms: txt(fd, "paymentTerms", 120),
          validityDays: int(fd, "validityDays") ?? 30,
          condition: txt(fd, "condition", 80) ?? "New & original",
        }
      : {};
  await db.quote.update({ where: { id }, data: { ...docFields, ...decision } });
  back(id, "ok=condiciones");
}

export async function saveLine(id: string, lineId: string | null, fd: FormData) {
  await draftOnly(id);
  const data = {
    qty: Math.max(1, int(fd, "qty") ?? 1),
    code: txt(fd, "code", 60),
    description: txt(fd, "description", 300) ?? "—",
    unitPrice: num(fd, "unitPrice") ?? 0,
  };
  if (lineId) await db.quoteLine.update({ where: { id: lineId, quoteId: id }, data });
  else await db.quoteLine.create({ data: { ...data, quoteId: id, position: await db.quoteLine.count({ where: { quoteId: id } }) } });
  back(id, "ok=linea");
}

export async function removeLine(id: string, lineId: string) {
  await draftOnly(id);
  await db.quoteLine.delete({ where: { id: lineId, quoteId: id } });
  back(id, "ok=linea");
}

export async function saveScenario(id: string, scenarioId: string | null, fd: FormData) {
  await draftOnly(id);
  const data = {
    label: txt(fd, "label", 60) ?? "—",
    price: num(fd, "price") ?? 0,
    cost: num(fd, "cost") ?? 0,
    leadMinDays: int(fd, "leadMinDays") ?? 0,
    leadMaxDays: int(fd, "leadMaxDays") ?? 0,
    risk: txt(fd, "risk", 200) ?? "—",
    promise: txt(fd, "promise", 200) ?? "—",
    why: txt(fd, "why", 300),
  };
  if (scenarioId) await db.quoteScenario.update({ where: { id: scenarioId, quoteId: id }, data });
  else await db.quoteScenario.create({ data: { ...data, quoteId: id, position: await db.quoteScenario.count({ where: { quoteId: id } }) } });
  back(id, "ok=escenario");
}

/** The recommended scenario becomes the quote: price and lead time follow it. */
export async function recommendScenario(id: string, scenarioId: string) {
  await draftOnly(id);
  await db.$transaction([
    db.quoteScenario.updateMany({ where: { quoteId: id }, data: { recommended: false } }),
    db.quoteScenario.update({ where: { id: scenarioId, quoteId: id }, data: { recommended: true } }),
  ]);
  const s = await db.quoteScenario.findUniqueOrThrow({ where: { id: scenarioId } });
  await db.quote.update({ where: { id }, data: { leadMinDays: s.leadMinDays, leadMaxDays: s.leadMaxDays } });
  back(id, "ok=recomendado");
}

export async function removeScenario(id: string, scenarioId: string) {
  await draftOnly(id);
  await db.quoteScenario.delete({ where: { id: scenarioId, quoteId: id } });
  back(id, "ok=escenario");
}

/** Present: creates the immutable version and protects its economics. Only when nothing blocks. */
export async function presentQuote(id: string, fd: FormData) {
  const { user } = await draftOnly(id);
  const q = await db.quote.findUniqueOrThrow({ where: { id }, include: quoteInclude });
  const policy = await quoteFloor(id);
  // Same scope rules as the screen (C1): an unclear functional scope blocks presenting on the server too.
  const scope = await scopeState(q.dealId, q.lines.map((l) => ({ code: l.code, description: l.description })), q);
  const b = buildQuote(q, makeI18n(user.lang), policy, scope);
  if (b.blocking.length > 0) back(id, "err=bloqueada");
  // Seller, currency and IVA must be settled before the customer sees the document; they are frozen with it.
  const seller = await sellerOf(q.deal.sellerKey);
  const docIssues = docBlockers(q, { active: seller.active, allowsCop: seller.allowsCop, missing: sellerMissing(seller) });
  if (docIssues.length) back(id, `err=doc-${docIssues[0].toLowerCase().replace(/_/g, "-")}`);
  const sellerSnap: SellerSnap = { key: seller.key, legalName: seller.legalName, taxIdLabel: seller.taxIdLabel, taxId: seller.taxId, addressLines: seller.addressLines, phone: seller.phone };
  const on = dayOf(fd.get("presentedOn")) ?? today();
  const sale = saleOf(q.lines);
  const cost = costOf(q);
  const how = txt(fd, "how", 200) ?? "Correo al cliente";
  // No promise written: it is the lead time, in the document's language.
  const autoPromise = !q.promiseText && q.leadMinDays != null && q.leadMaxDays != null
    ? (q.lang === "ES" ? `Entrega en ${q.leadMinDays} a ${q.leadMaxDays} días después de recibir la orden de compra` : `Delivery ${q.leadMinDays} to ${q.leadMaxDays} days after receipt of the purchase order`)
    : null;
  await db.$transaction(async (tx) => {
    await tx.quote.update({
      where: { id },
      data: { ...(autoPromise ? { promiseText: autoPromise } : {}), status: "PRESENTED", issuedAt: on, presentedAt: on, protSale: sale, protCost: cost, protEsagra: sale - cost, protPolicy: policy.version, sellerSnap, ivaPct: effectiveIvaPct(seller.ivaPct, q.ivaExempt) },
    });
    await tx.quote.updateMany({ where: { number: q.number, id: { not: id }, status: "PRESENTED" }, data: { status: "SUPERSEDED" } });
    await syncItemPrices(tx, q.dealId, q.lines, "fill");
    const offerUntil = validUntil({ issuedAt: on, presentedAt: on, validityDays: q.validityDays });
    await tx.deal.update({
      where: { id: q.dealId },
      data: {
        amount: sale,
        supplierCost: q.fxRate ? mulMoney(q.supplierCost, q.fxRate) : money2(q.supplierCost),
        freightCost: q.freightCost,
        otherCosts: q.otherCosts,
        taxCost: q.taxCost, customsCost: q.customsCost, packingCost: q.packingCost, wireCost: q.wireCost,
        creditAmount: q.creditAmount, creditSrc: q.creditSrc, transitDays: q.transitDays,
        incoterm: q.incoterm,
        paymentTerms: q.paymentTerms,
        promiseText: q.promiseText ?? autoPromise ?? q.deal.promiseText,
        quoteSentAt: on,
        offerValidUntil: offerUntil,
        ...(q.decisionAt ? { closeDate: q.decisionAt } : {}),
        ...(q.deal.stage === "LEAD" || q.deal.stage === "QUALIFIED" ? { stage: "PROPOSAL" as const } : {}),
      },
    });
    await tx.activity.create({
      data: { type: "NOTE", subject: `Cotización ${quoteNo(q)} presentada · USD ${sale.toFixed(2)}`, userId: user.id, accountId: q.deal.accountId, dealId: q.dealId, phase: "quote", source: how, occurredAt: on },
    });
  });
  await clearQuoteAdjust(q.dealId);
  back(id, "ok=presentada");
}

/** A change after presenting creates "Rev. N" with the same number; the presented one stays as it was. */
export async function createRevision(id: string) {
  const { user, q } = await editableQuote(id);
  if (q.status === "DRAFT") back(id, "ok=abierta");
  const existing = await db.quote.findFirst({ where: { number: q.number, status: "DRAFT" } });
  if (existing) back(existing.id, "ok=abierta");
  const src = await db.quote.findUniqueOrThrow({ where: { id }, include: { lines: true, scenarios: true } });
  // The next revision number counts every revision, also the ones a person hid with Modo prueba.
  const top = await withTestData(() => db.quote.aggregate({ where: { number: q.number }, _max: { rev: true } }));
  const { id: _i, createdAt: _c, issuedAt: _is, presentedAt: _p, decidedAt: _d, protSale: _ps, protCost: _pc, protEsagra: _pe, protPolicy: _pp, status: _s, rev: _r, createdById: _cb, changeNote: _cn, sellerSnap: _ss, ivaPct: _ip, lines, scenarios, ...rest } = src;
  const nq = await db.quote.create({
    data: {
      ...rest,
      rev: (top._max.rev ?? 0) + 1,
      createdById: user.id,
      lines: { create: lines.map(({ id: _x, quoteId: _y, ...l }) => l) },
      scenarios: { create: scenarios.map(({ id: _x, quoteId: _y, ...s }) => s) },
    },
  });
  back(nq.id, "ok=revision");
}

// Accepting a customer's PO is not done here: it is the "Accept PO" command (po/actions.ts),
// which first compares the PO with this quote.

export async function markDeclined(id: string, fd: FormData) {
  const { user, q } = await editableQuote(id);
  if (q.status !== "PRESENTED") back(id, "err=estado");
  const why = txt(fd, "why", 300) ?? "Sin motivo registrado";
  await db.$transaction(async (tx) => {
    await tx.quote.update({ where: { id }, data: { status: "DECLINED", decidedAt: today() } });
    await tx.activity.create({ data: { type: "NOTE", subject: `Cotización ${quoteNo(q)} no aceptada: ${why}`.slice(0, 200), userId: user.id, accountId: q.deal.accountId, dealId: q.dealId, phase: "quote", source: txt(fd, "source", 200) } });
  });
  back(id, "ok=rechazada");
}

/** Waiting with Control from the quote: what SOLU watches and when it brings it back. */
export async function waitWithControl(id: string, fd: FormData) {
  const { q } = await editableQuote(id);
  const what = txt(fd, "waitingFor", 200);
  const until = dayOf(fd.get("waitingUntil"));
  if (!what || !until) back(id, "err=espera");
  await db.deal.update({ where: { id: q.dealId }, data: { waitingFor: what, waitingUntil: until, nextMove: null, nextMoveDate: null } });
  back(id, "ok=espera");
}

/** Currency, exchange rate and IVA of the document (C-20, C-21). Draft only: presenting freezes them. */
export async function saveDocMoney(id: string, fd: FormData) {
  const { user, q } = await draftOnly(id);
  const deal = await db.deal.findUniqueOrThrow({ where: { id: q.deal.id }, select: { sellerKey: true } });
  const seller = await sellerOf(deal.sellerKey);
  const currency = fd.get("currency") === "COP" && seller.allowsCop ? "COP" : "USD";
  let rate: { docFxRate: number | null; docFxSource: string | null } = { docFxRate: null, docFxSource: null };
  if (currency === "COP") {
    if (fd.get("rateMode") === "MANUAL") {
      const r = num(fd, "manualRate");
      const why = txt(fd, "rateReason", 200);
      if (r == null || r < RATE_MIN || r > RATE_MAX) back(id, "err=tasa-rango#moneda");
      const typed = Math.round(r! * 100) / 100;
      // Same typed rate as already saved: its reason stands; a new or changed rate needs one.
      const kept = !why && q.docFxSource && !q.docFxSource.startsWith("TRM") && Number(q.docFxRate ?? 0) === typed ? q.docFxSource : null;
      if (!why && !kept) back(id, "err=tasa-motivo#moneda");
      rate = { docFxRate: typed, docFxSource: kept ?? `Tasa escrita por ${user.name}: ${why}` };
    } else {
      const trm = await trmFor(today().toISOString().slice(0, 10));
      if (!trm) back(id, "err=tasa#moneda");
      rate = { docFxRate: trm!.rate, docFxSource: `${TRM_SOURCE} · vigente ${trm!.validFrom}` };
    }
  }
  const ivaExempt = Number(seller.ivaPct) > 0 && fd.get("ivaExempt") === "1";
  const ivaExemptReason = ivaExempt ? txt(fd, "ivaExemptReason", 200) : null;
  if (ivaExempt && !ivaExemptReason) back(id, "err=exento#moneda");
  await db.quote.update({ where: { id }, data: { currency, ...rate, ivaExempt, ivaExemptReason } });
  back(id, "ok=moneda#moneda");
}
