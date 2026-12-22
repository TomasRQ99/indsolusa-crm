import type { SessionUser } from "./auth";
import type { I18n } from "./i18n";
import type { ModuleKey } from "./nav";
import { db } from "./db";
import { canDecideCredit, canManageAll, isGerencia } from "./permissions";
import { decisionStage } from "./gerencia-rules";
import { invoiceBlockers, invoiceCash, today } from "./domain";
import { confirmationOf } from "./cash-rules";
import { loadCredit, loadPaymentWork, loadReceivables } from "./queries";
import { buildMiDia } from "./midia";
import { forwardOf } from "./logistics";
import { APPROVER_ROLES } from "./esagara-gate";
import { adminAttention } from "./admin-attention";
import { teamAttention } from "./team-attention";
import { projectAttention } from "./projects";
import { arrivalTitle, earlyArrivalsOpen } from "./early-arrival";
import { closeReadyFor } from "./my-close";
import { pendingReviews } from "./sagrilaft";
import { docAttention } from "./doc-requests";

// Attention for the shell: a module shows a counter only when it holds objects that
// need THIS person (amber = needs movement or clarity, red = result at risk).
// The bell counts only events that need human judgment.

export type Counter = { n: number; tone: "attn" | "risk" };
export type Alert = { key: string; text: string; href: string; tone: "attn" | "risk" | "ok" };

export async function shellAttention(user: SessionUser, i: I18n) {
  const { t } = i;
  const manager = canManageAll(user);
  const mineDeal = manager ? {} : { ownerId: user.id };

  const approver = APPROVER_ROLES.includes(user.role);
  const excInclude = { quote: { select: { id: true, deal: { select: { account: { select: { name: true } } } } } } } as const;
  const decider = canDecideCredit(user);
  const [midia, receivables, payments, ready, credit, ships, excToDecide, excBack, reviews, rejectedRaw, lateBlockers] = await Promise.all([
    buildMiDia(user, i, { agenda: false }), // same number Mi Día shows in its heading
    loadReceivables({ deal: mineDeal }),
    loadPaymentWork({ executedAt: null }),
    db.delivery.findMany({ where: { invoice: null, deal: mineDeal }, include: { deal: { include: { account: true } } } }),
    decider ? loadCredit() : Promise.resolve([]),
    db.shipment.findMany({ where: { receipt: { not: "CONFIRMED" }, deal: mineDeal }, include: { deal: { select: { promisedDate: true, account: { select: { name: true } } } } } }),
    // Eságara exceptions: the approver sees what waits for them; the requester sees a question sent back.
    approver ? db.esagaraException.findMany({ where: { status: "REQUESTED", requestedById: { not: user.id } }, include: excInclude }) : Promise.resolve([]),
    db.esagaraException.findMany({ where: { status: "RETURNED", requestedById: user.id }, include: excInclude }),
    // C3: credit requests wait for Finance/Management (never the requester); rejected invoices and overdue blockers for their owner.
    decider ? db.creditReviewRequest.findMany({ where: { status: "OPEN", requestedById: { not: user.id } }, include: { account: { select: { name: true } } } }) : Promise.resolve([]),
    db.invoice.findMany({ where: { deal: mineDeal, steps: { some: { kind: "REJECTED" } } }, include: { steps: true, account: { select: { name: true } }, applications: { select: { amount: true, payment: { select: { reconciledAt: true } } } } } }),
    db.cashBlocker.findMany({ where: { responsibleId: user.id, resolvedAt: null, expectedResolution: { lt: today() } }, include: { deal: { select: { code: true, account: { select: { name: true } } } } } }),
  ]);
  const [adm, team, proj, docs] = await Promise.all([adminAttention(user, i), teamAttention(user, i), projectAttention(user, t), docAttention(user, i)]);
  // Módulo 15: decisions asked of Gerencia, and decided ones whose follow-up date arrived (for Gerencia or for
  // whoever was left in charge).
  const ger = isGerencia(user);
  const [mgmtAsked, mgmtDecided] = await Promise.all([
    ger ? db.managementDecision.findMany({ where: { status: "REQUESTED", supersededAt: null, requestedById: { not: user.id } }, orderBy: { requestedAt: "asc" }, take: 30, select: { id: true, code: true, question: true, deadline: true } }) : Promise.resolve([]),
    db.managementDecision.findMany({ where: { status: "DECIDED", supersededAt: null, followUpOn: { lte: today() }, ...(ger ? {} : { ownerAfterId: user.id }) }, take: 100, select: { id: true, code: true, question: true, status: true, supersededAt: true, deadline: true, followUpOn: true, reviews: { select: { verdict: true, nextFollowUpOn: true, createdAt: true } } } }),
  ]);
  const mgmtReview = mgmtDecided.filter((d) => decisionStage(d, today()).stage === "REVIEW_DUE");
  const rejected = rejectedRaw.filter((x) => confirmationOf(x.steps).stage === "REJECTED" && invoiceCash(x).balance > 0.005);
  // Shipments interrupt only when the result is at stake — never per carrier scan.
  const shipNeeds = ships
    .map((s) => ({ s, k: forwardOf({ ...s, promisedDate: s.deal.promisedDate }, i) }))
    .filter((x) => x.k === "RISK" || x.k === "DISPUTED" || x.k === "HOLD");

  const broken = receivables.filter((r) => r.state === "BROKEN");
  const toVerify = payments.filter((p) => p.state === "VERIFY" && p.requestedById !== user.id);
  const toReconcile = payments.filter((p) => p.state === "UNCERTAIN");
  const toApprove = manager ? payments.filter((p) => p.state === "APPROVE" && p.requestedById !== user.id && p.verifiedById !== user.id) : [];
  const readyToInvoice = ready.filter((d) => invoiceBlockers(d, d.deal, d.deal.account).length === 0).length;
  const creditDecisions = credit.flatMap((a) => a.blocking.map((d) => ({ a, d })));

  const counters: Partial<Record<ModuleKey, Counter>> = {};
  const set = (k: ModuleKey, n: number, tone: Counter["tone"]) => {
    if (n > 0) counters[k] = { n, tone };
  };
  set("midia", midia.needCount, midia.needs.some((n) => n.tone === "risk") ? "risk" : "attn");
  set("operaciones", readyToInvoice + shipNeeds.length + docs.asked.length, shipNeeds.some((x) => x.k !== "HOLD") ? "risk" : "attn");
  if (broken.length || toReconcile.length) set("administracion", broken.length + toVerify.length + toReconcile.length, "risk");
  else set("administracion", toVerify.length, "attn");
  set("gerencia", toApprove.length + (manager ? creditDecisions.length : 0) + mgmtAsked.length + mgmtReview.length, mgmtAsked.some((d) => d.deadline && d.deadline < today()) ? "risk" : "attn");
  if (decider && !counters.administracion) set("administracion", reviews.length + (manager ? 0 : creditDecisions.length), "attn");
  else if (decider && counters.administracion) counters.administracion.n += reviews.length + (manager ? 0 : creditDecisions.length);
  // Módulo 14: obligations to decide, internal purchases, absences and support owed by this person.
  if (adm.alerts.length) { if (counters.administracion) { counters.administracion.n += adm.alerts.length; if (adm.risk) counters.administracion.tone = "risk"; } else set("administracion", adm.alerts.length, adm.risk ? "risk" : "attn"); }
  // Documents a negotiator asked of accounting for a delivery.
  if (docs.accounting.length) { if (counters.administracion) counters.administracion.n += docs.accounting.length; else set("administracion", docs.accounting.length, "attn"); }
  // Módulo 16: feedback asked of this person, conversations to close, their own commitments and cycle, an unplanned absence nobody covers.
  set("equipo", team.alerts.length, team.risk ? "risk" : "attn");
  // Proyectos y notas: an invitation to answer, or a project Gerencia assigned that the person has not opened yet.
  set("proyectos", proj.length, "attn");
  set("comercial", excToDecide.length + excBack.length + rejected.length + lateBlockers.length, rejected.length ? "risk" : "attn");

  // Good news that asks for one action: a purchase arrived earlier than expected and the customer has not been told.
  const [early, closeReady] = await Promise.all([
    earlyArrivalsOpen({ ownerIds: manager || user.role === "NEGOCIADOR_OPERATIVO" ? null : [user.id] }),
    // Mi día · «Mi cierre de hoy» is ready and the day is not closed yet (document §23).
    closeReadyFor(user.id).catch(() => false),
  ]);
  // SAGRILAFT: one line for whoever buys or answers for the company, when a supplier we are buying from has no valid study.
  const sag = manager || user.role === "NEGOCIADOR_OPERATIVO" || user.role === "FINANZAS" ? await pendingReviews() : [];
  const alerts: Alert[] = [
    ...(sag.length ? [{ key: "sagrilaft", tone: (sag.some((x) => x.status.state === "REJECTED") ? "risk" : "attn") as "attn" | "risk", href: sag.length === 1 ? `/suppliers/${sag[0].id}#sagrilaft` : "/suppliers?f=sagrilaft#filtro-calificacion", text: sag.length === 1 ? t(`SAGRILAFT pendiente: ${sag[0].name} no tiene estudio vigente`, `SAGRILAFT pending: ${sag[0].name} has no valid study`) : t(`SAGRILAFT pendiente: ${sag.length} proveedores a los que les compramos no tienen estudio vigente`, `SAGRILAFT pending: ${sag.length} suppliers we buy from have no valid study`) }] : []),
    ...early.map((e) => ({ key: `ea${e.id}`, tone: e.earlyDays < 0 ? "attn" as const : "ok" as const, href: `/compras/${e.id}#anticipada`, text: `${arrivalTitle(e.earlyDays, t, false)}: ${e.code} · ${e.earlyDays < 0 ? t(`revisa si hay que avisarle a ${e.deal.account.name}`, `check whether ${e.deal.account.name} must be told`) : t(`avísale a ${e.deal.account.name}`, `tell ${e.deal.account.name}`)}` })),
    ...docs.accounting,
    ...docs.asked,
    ...broken.map((r) => ({ key: `b${r.id}`, tone: "risk" as const, href: `/administracion/cobrar?f=${r.id}`, text: t(`Compromiso incumplido: ${r.account.name} · ${i.money(r.cash.balance)}`, `Commitment missed: ${r.account.name} · ${i.money(r.cash.balance)}`) })),
    ...toVerify.map((p) => ({ key: `v${p.id}`, tone: "risk" as const, href: `/administracion/pagos-proveedores/${p.id}`, text: t(`Verificar datos bancarios de ${p.supplierPo.supplier.name}`, `Verify ${p.supplierPo.supplier.name}'s bank data`) })),
    ...shipNeeds.map(({ s, k }) => ({ key: `s${s.id}`, tone: (k === "HOLD" ? "attn" : "risk") as "attn" | "risk", href: `/logistica/${s.id}`, text: k === "RISK" ? t(`Resultado en riesgo: envío ${s.code} · ${s.deal.account.name}`, `Result at Risk: shipment ${s.code} · ${s.deal.account.name}`) : k === "DISPUTED" ? t(`Recibo en disputa: ${s.code} · ${s.deal.account.name}`, `Receipt disputed: ${s.code} · ${s.deal.account.name}`) : t(`Retenido en aduana: ${s.code} · ${s.deal.account.name}`, `Held at customs: ${s.code} · ${s.deal.account.name}`) })),
    ...toReconcile.map((p) => ({ key: `u${p.id}`, tone: "risk" as const, href: `/administracion/pagos-proveedores/${p.id}`, text: t(`Conciliar pago incierto a ${p.supplierPo.supplier.name} · ${p.currency} ${i.n(p.amount)}`, `Reconcile uncertain payment to ${p.supplierPo.supplier.name} · ${p.currency} ${i.n(p.amount)}`) })),
    ...toApprove.map((p) => ({ key: `a${p.id}`, tone: "attn" as const, href: `/administracion/pagos-proveedores/${p.id}`, text: t(`Aprobar pago a ${p.supplierPo.supplier.name} · ${p.currency} ${i.n(p.amount)}`, `Approve payment to ${p.supplierPo.supplier.name} · ${p.currency} ${i.n(p.amount)}`) })),
    ...excToDecide.map((e) => ({ key: `x${e.id}`, tone: "attn" as const, href: `/comercial/esagara#e-${e.id}`, text: t(`Decidir excepción de Eságara: ${e.quote.deal.account.name} · ${i.pct2(Number(e.esagaraPct))}`, `Decide Eságara exception: ${e.quote.deal.account.name} · ${i.pct2(Number(e.esagaraPct))}`) })),
    ...excBack.map((e) => ({ key: `y${e.id}`, tone: "attn" as const, href: `/cotizaciones/${e.quote.id}#esagara`, text: t(`Te devolvieron una pregunta sobre la excepción de ${e.quote.deal.account.name}`, `You got a question back on the ${e.quote.deal.account.name} exception`) })),
    ...rejected.map((x) => ({ key: `r${x.id}`, tone: "risk" as const, href: `/comercial/dinero#collect:${x.id}`, text: t(`Factura ${x.number} rechazada por ${x.account.name}: corregir y volver a radicar`, `Invoice ${x.number} rejected by ${x.account.name}: fix and resubmit`) })),
    ...lateBlockers.map((b) => ({ key: `k${b.id}`, tone: "attn" as const, href: `/comercial/dinero?scope=mine`, text: t(`Bloqueo vencido: ${b.deal.code} · ${b.deal.account.name} · ${b.nextMovement}`, `Blocker past its date: ${b.deal.code} · ${b.deal.account.name} · ${b.nextMovement}`) })),
    ...reviews.map((r) => ({ key: `q${r.id}`, tone: "attn" as const, href: `/administracion/cupos#solicitudes`, text: t(`Decidir solicitud de cupo: ${r.account.name}`, `Decide credit request: ${r.account.name}`) })),
    ...adm.alerts,
    ...team.alerts,
    ...proj,
    ...mgmtAsked.map((d) => ({ key: `md${d.id}`, tone: (d.deadline && d.deadline < today() ? "risk" : "attn") as "attn" | "risk", href: `/gerencia/decisiones/${d.id}`, text: t(`Te piden una decisión (${d.code}): ${d.question}`, `A decision is asked of you (${d.code}): ${d.question}`) })),
    ...mgmtReview.map((d) => ({ key: `mr${d.id}`, tone: "attn" as const, href: `/gerencia/decisiones/${d.id}#revision`, text: t(`Toca revisar qué pasó con la decisión ${d.code}: ${d.question}`, `Time to review what happened with decision ${d.code}: ${d.question}`) })),
    ...creditDecisions.map(({ a, d }) => ({ key: `c${d.id}`, tone: "attn" as const, href: `/administracion/cupos#${a.id}`, text: t(`Decidir el cupo de ${a.name}`, `Decide ${a.name}'s credit limit`) })),
    ...(closeReady ? [{ key: `cierre${today().toISOString().slice(0, 10)}`, tone: "ok" as const, href: "/mi-dia#cierre", text: t("Tu cierre de hoy está listo: míralo y cierra el día", "Your closing for today is ready: look at it and close the day") }] : []),
  ];

  return { counters, alerts };
}
