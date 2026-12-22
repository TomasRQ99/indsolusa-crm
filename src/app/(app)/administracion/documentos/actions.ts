"use server";

import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canPrepareDocs } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { addDays, nextDocNumber, today } from "@/lib/domain";
import { fDay, fText } from "@/lib/fd";
import { readNumber } from "@/lib/sales-history-rules";
import { sellerOf } from "@/lib/sellers";
import { DOC_KINDS, DOC_MAX_BYTES, DOC_MAX_OTHER, DOC_MIMES, WANTS, afterAction, docTargets, missingDocs, type DocAction, type DocKind, type DocLine, type DocState } from "@/lib/doc-request";
import { canAskDocs, docInclude, factsOf, linesOf, nextRequestCode, type DocRow } from "@/lib/doc-requests";
import { soluInvoicePdf } from "@/lib/invoice-prepare";

// Documents for a delivery. The negotiator asks (and answers or cancels); accounting takes the request, attaches the
// files and marks them ready, or sends it back with a question. Every step stays on the Need's timeline.
// `back` is the page the person was on: the same block is shown on the Need, on the dispatch and in Administración.

const BACK = /^\/(deals|operaciones\/despachos|administracion\/documentos)(\/[\w-]+)*(\?tab=execute)?$/;
const go = (back: string, code: string): never => {
  const to = BACK.test(back) ? back : "/administracion/documentos";
  refreshApp();
  // err= is what tells the page a form was rejected, so what the person typed comes back (FormKeeper).
  redirect(`${to}${to.includes("?") ? "&" : "?"}docs=${code}${code.startsWith("e-") ? "&err=docs" : ""}#documentos`);
};

async function load(id: string, back: string, who: "ask" | "prepare", action: DocAction) {
  const user = await requireUser();
  const r = await db.docRequest.findUnique({ where: { id }, include: docInclude });
  if (!r) go(back, "e-no-existe");
  if (who === "prepare" ? !canPrepareDocs(user) : !canAskDocs(user, r!)) go(back, "e-permiso");
  const next = afterAction(factsOf(r!), action);
  if (!next) go(back, "e-accion");
  return { user, r: r!, next: next as DocState };
}
const fact = (tx: Prisma.TransactionClient, userId: string, r: { dealId: string; deal: { accountId: string } }, subject: string, body: string | null = null) =>
  tx.activity.create({ data: { type: "NOTE", subject: subject.slice(0, 200), body, userId, accountId: r.deal.accountId, dealId: r.dealId, phase: "execute", source: "Contabilidad" } });
/** Only the first of two people who press at the same time gets it: the state must still be the one they saw. */
async function step(tx: Prisma.TransactionClient, r: DocRow, data: Prisma.DocRequestUncheckedUpdateManyInput) {
  const n = await tx.docRequest.updateMany({ where: { id: r.id, state: r.state }, data });
  return n.count > 0;
}
/** The company that invoices with SOLU (United States) uses SOLU's own numbering: the number is set aside here. */
async function soluNumber(tx: Prisma.TransactionClient, r: DocRow) {
  if (!r.wantsInvoice || r.invoiceNumber) return null;
  return (await sellerOf(r.deal.sellerKey)).invoiceMode === "SOLU" ? nextDocNumber(tx) : null;
}

// ---------- The negotiator ----------

export async function requestDocs(dealId: string, back: string, fd: FormData) {
  const user = await requireUser();
  const wants = WANTS[String(fd.get("wants") ?? "") as keyof typeof WANTS];
  if (!wants) go(back, "e-que");
  const [kind, targetId] = String(fd.get("target") ?? "").split(":");
  const res = await db.$transaction(async (tx) => {
    // One request at a time per Need, so a double click never makes two.
    await tx.$queryRaw`SELECT id FROM "Deal" WHERE id = ${dealId} FOR UPDATE`;
    const d = await tx.deal.findUnique({ where: { id: dealId }, select: { id: true, ownerId: true, accountId: true, poAcceptedAt: true, items: { orderBy: { id: "asc" }, select: { id: true, code: true, description: true, qty: true } }, dispatchOrders: { select: { id: true, code: true, cancelledAt: true, deliveredAt: true, lines: true } }, deliveries: { select: { id: true, code: true, invoice: { select: { id: true } }, lines: { select: { dealItemId: true, qty: true } } } }, docRequests: { select: { state: true, dispatchOrderId: true, deliveryId: true, lines: true } } } });
    if (!d) return "e-no-existe";
    if (!canAskDocs(user, { deal: d })) return "e-permiso";
    if (!d.poAcceptedAt && !d.dispatchOrders.length && !d.deliveries.length) return "e-sin-oc";
    const target = docTargets({
      items: d.items, orders: d.dispatchOrders.map((o) => ({ id: o.id, code: o.code, cancelled: !!o.cancelledAt, delivered: !!o.deliveredAt, lines: linesOf(o) })),
      deliveries: d.deliveries.map((x) => ({ id: x.id, code: x.code, invoiced: !!x.invoice, lines: x.lines })), requests: d.docRequests.map((r) => ({ ...r, lines: linesOf(r) })),
    }).find((x) => x.kind === kind && (x.id ?? "") === (targetId ?? ""));
    if (!target) return "e-ya-pedida";
    let lines: DocLine[] = target.lines;
    if (target.kind === "OPEN" && target.lines.length) {
      const asked = target.lines.map((l) => ({ ...l, qty: Math.max(0, Math.round(Number(fd.get(`q_${l.dealItemId}`) ?? 0) || 0)) }));
      if (asked.some((l) => l.qty > (target.lines.find((x) => x.dealItemId === l.dealItemId)?.qty ?? 0))) return "e-exceso";
      lines = asked.filter((l) => l.qty > 0);
      if (!lines.length) return "e-nada";
    }
    const r = await tx.docRequest.create({ data: {
      code: await nextRequestCode(tx), dealId, lines: lines as unknown as Prisma.InputJsonValue, wantsRemision: wants.remision, wantsInvoice: wants.invoice, note: fText(fd, "note", 500), requestedById: user.id,
      dispatchOrderId: target.kind === "ORDER" ? target.id : null, deliveryId: target.kind === "DELIVERY" ? target.id : null,
    } });
    await fact(tx, user.id, { dealId, deal: d }, `Documentos pedidos a contabilidad (${r.code}): ${wants.es.toLowerCase()}${target.code ? ` · ${target.code}` : ""}`, r.note);
    return "pedida";
  });
  go(back, res);
}

/** Only the delivery note was asked first: the invoice is added to the same request, also after the delivery. */
export async function addInvoice(id: string, back: string) {
  const { user, r, next } = await load(id, back, "ask", "ADD_INVOICE");
  const ok = await db.$transaction(async (tx) => {
    if (!(await step(tx, r, { wantsInvoice: true, state: next, readyAt: null, readyByName: null }))) return false;
    await fact(tx, user.id, r, `Factura pedida a contabilidad en la misma solicitud (${r.code})`);
    return true;
  });
  go(back, ok ? "factura-pedida" : "e-accion");
}

export async function answerQuestion(id: string, back: string, fd: FormData) {
  const { user, r, next } = await load(id, back, "ask", "ANSWER");
  const answer = fText(fd, "answer", 500);
  if (!answer) go(back, "e-respuesta");
  const ok = await db.$transaction(async (tx) => {
    if (!(await step(tx, r, { state: next, answer, answeredByName: user.name, answeredAt: new Date() }))) return false;
    await fact(tx, user.id, r, `Respuesta a contabilidad (${r.code}): ${answer}`, answer);
    return true;
  });
  go(back, ok ? "respondida" : "e-accion");
}

export async function cancelRequest(id: string, back: string, fd: FormData) {
  const { user, r, next } = await load(id, back, "ask", "CANCEL");
  const reason = fText(fd, "reason", 300);
  if (!reason) go(back, "e-motivo");
  const ok = await db.$transaction(async (tx) => {
    if (!(await step(tx, r, { state: next, cancelledAt: new Date(), cancelledByName: user.name, cancelReason: reason }))) return false;
    await fact(tx, user.id, r, `Solicitud de documentos ${r.code} cancelada: ${reason}`);
    return true;
  });
  go(back, ok ? "cancelada" : "e-accion");
}

// ---------- Accounting ----------

/** The first one to take it becomes responsible. Someone else in accounting can take it over (an absence, for example). */
export async function takeRequest(id: string, back: string) {
  const { user, r, next } = await load(id, back, "prepare", "TAKE");
  if (r.takenById === user.id && r.state === next) go(back, "tomada");
  const ok = await db.$transaction(async (tx) => {
    // Two people at once: only the one who still sees it as it was takes it.
    const n = await tx.docRequest.updateMany({ where: { id, state: r.state, takenById: r.takenById }, data: { state: next, takenById: user.id, takenAt: new Date() } });
    if (!n.count) return false;
    const number = await soluNumber(tx, r);
    if (number) await tx.docRequest.update({ where: { id }, data: { invoiceNumber: number } });
    await fact(tx, user.id, r, `${user.name} elabora los documentos (${r.code})${number ? ` · factura ${number} apartada` : ""}`);
    return true;
  });
  go(back, ok ? "tomada" : "e-tomada");
}

type Upload = { kind: DocKind; file: File };
function uploads(fd: FormData, otherRoom: number): { ok: Upload[]; bad: boolean } {
  const all: Upload[] = (Object.keys(DOC_KINDS) as DocKind[]).flatMap((kind) => fd.getAll(`file_${kind}`).filter((f): f is File => f instanceof File && f.size > 0).slice(0, kind === "OTHER" ? Math.max(0, otherRoom) : 1).map((file) => ({ kind, file })));
  const ok = all.filter((u) => u.file.size <= DOC_MAX_BYTES && DOC_MIMES.includes(u.file.type));
  return { ok, bad: ok.length < all.length };
}
async function store(tx: Prisma.TransactionClient, requestId: string, by: string, kind: DocKind, f: { name: string; mime: string; data: Uint8Array<ArrayBuffer> }) {
  // A new delivery note or invoice replaces the one before; the old file is kept, not shown.
  if (kind !== "OTHER") await tx.docRequestFile.updateMany({ where: { requestId, kind, supersededAt: null }, data: { supersededAt: new Date() } });
  await tx.docRequestFile.create({ data: { requestId, kind, name: f.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120) || "documento", mime: f.mime, size: f.data.length, data: f.data, uploadedByName: by } });
}

/** Numbers and files. "Guardar" keeps what there is; "Documentos listos" also tells the negotiator. */
export async function saveDocs(id: string, back: string, fd: FormData) {
  const wantsReady = fd.get("do") === "ready";
  const { user, r, next } = await load(id, back, "prepare", wantsReady ? "READY" : "SAVE");
  const seller = await sellerOf(r.deal.sellerKey);
  const up = uploads(fd, DOC_MAX_OTHER - r.files.filter((f) => f.kind === "OTHER").length);
  const files = await Promise.all(up.ok.map(async (u) => ({ kind: u.kind, name: u.file.name, mime: u.file.type, data: new Uint8Array(await u.file.arrayBuffer()) })));
  const typed = seller.invoiceMode === "EXTERNAL" ? fText(fd, "invoiceNumber", 40) : null;
  const date = fDay(fd, "invoiceDate");
  if (r.wantsInvoice && date && date > addDays(today(), 1)) go(back, "e-fecha");
  // The same invoice number twice would collide when the invoice is recorded after the delivery.
  const repeated = typed && typed !== r.invoiceNumber
    ? !!(await db.invoice.findUnique({ where: { number: typed }, select: { id: true } })) || !!(await db.docRequest.findFirst({ where: { invoiceNumber: typed, id: { not: id }, state: { not: "CANCELLED" } }, select: { id: true } }))
    : false;
  // Read as people write it ("3.450.000", "3,450,000.50"): null = left empty, NaN = not an amount.
  const typedTotal = seller.invoiceMode === "EXTERNAL" && fd.has("invoiceTotal") ? readNumber(fd.get("invoiceTotal")) : undefined;
  const badTotal = typedTotal != null && !(typedTotal > 0 && typedTotal < 1e13);
  const res = await db.$transaction(async (tx) => {
    const number = (repeated ? null : typed) ?? r.invoiceNumber ?? (await soluNumber(tx, r));
    const remisionNumber = fText(fd, "remisionNumber", 40) ?? r.remisionNumber;
    const kinds = [...r.files, ...files].map((f) => ({ kind: f.kind as string }));
    const missing = missingDocs({ wantsRemision: r.wantsRemision, wantsInvoice: r.wantsInvoice, remisionNumber, invoiceNumber: number, files: kinds });
    const ready = wantsReady && !missing.length && !repeated && !up.bad && !badTotal;
    const state: DocState = wantsReady ? (ready ? "READY" : "IN_PROGRESS") : next;
    const done = await step(tx, r, {
      state, remisionNumber: r.wantsRemision ? remisionNumber : r.remisionNumber, ...(r.takenById ? {} : { takenById: user.id, takenAt: new Date() }),
      ...(r.wantsInvoice ? { invoiceNumber: number, ...(date ? { invoiceDate: date } : {}), ...(typedTotal === undefined || badTotal ? {} : { invoiceTotal: typedTotal, invoiceCurrency: typedTotal == null ? null : fd.get("invoiceCurrency") === "USD" ? "USD" : "COP" }) } : {}),
      ...(ready ? { readyAt: new Date(), readyByName: user.name } : {}),
    });
    if (!done) return "e-accion";
    for (const f of files) await store(tx, id, user.name, f.kind, f);
    if (ready) {
      const what = [r.wantsRemision && `remisión ${remisionNumber}`, r.wantsInvoice && `factura ${number}`].filter(Boolean).join(" · ");
      await fact(tx, user.id, r, `Contabilidad entregó los documentos (${r.code}): ${what}`);
    } else if (r.state === "READY" && (files.length || (number && number !== r.invoiceNumber) || remisionNumber !== r.remisionNumber)) await fact(tx, user.id, r, `Contabilidad corrigió los documentos (${r.code})`);
    return up.bad ? "e-archivo" : repeated ? "e-repetida" : badTotal ? "e-total" : ready ? "listos" : wantsReady ? "e-faltan" : "guardada";
  });
  go(back, res);
}

/** United States company: SOLU prints the invoice with the number it set aside, for the units asked. */
export async function createSoluInvoice(id: string, back: string) {
  const { user, r, next } = await load(id, back, "prepare", "SAVE");
  if (!r.wantsInvoice || (await sellerOf(r.deal.sellerKey)).invoiceMode !== "SOLU") go(back, "e-accion");
  const number = r.invoiceNumber ?? (await nextDocNumber());
  const date = today();
  const out = await soluInvoicePdf(r.dealId, linesOf(r), number, date);
  if ("error" in out) { go(back, `e-${out.error}`); return; }
  const ok = await db.$transaction(async (tx) => {
    if (!(await step(tx, r, { state: next, invoiceNumber: number, invoiceDate: date, invoiceTotal: out.total, invoiceCurrency: "USD", ...(r.takenById ? {} : { takenById: user.id, takenAt: new Date() }) }))) return false;
    await store(tx, id, user.name, "INVOICE", { name: `Invoice-${number}.pdf`, mime: "application/pdf", data: new Uint8Array(out.pdf) });
    return true;
  });
  go(back, ok ? "pdf" : "e-accion");
}

export async function returnRequest(id: string, back: string, fd: FormData) {
  const { user, r, next } = await load(id, back, "prepare", "RETURN");
  const question = fText(fd, "question", 500);
  if (!question) go(back, "e-pregunta");
  const ok = await db.$transaction(async (tx) => {
    if (!(await step(tx, r, { state: next, question, questionByName: user.name, questionAt: new Date(), answer: null, answeredByName: null, answeredAt: null, ...(r.takenById ? {} : { takenById: user.id, takenAt: new Date() }) }))) return false;
    await fact(tx, user.id, r, `Contabilidad pregunta (${r.code}): ${question}`, question);
    return true;
  });
  go(back, ok ? "devuelta" : "e-accion");
}

/** Takes away a file uploaded by mistake. Once the documents are ready, a delivery note or an invoice is only replaced. */
export async function removeFile(fileId: string, back: string) {
  const f = await db.docRequestFile.findUnique({ where: { id: fileId }, select: { requestId: true, kind: true } });
  if (!f) go(back, "e-no-existe");
  const { r, next } = await load(f!.requestId, back, "prepare", "SAVE");
  if (next === "READY" && f!.kind !== "OTHER") go(back, "e-accion");
  await db.docRequestFile.updateMany({ where: { id: fileId, requestId: r.id, supersededAt: null }, data: { supersededAt: new Date() } });
  go(back, "archivo-quitado");
}
