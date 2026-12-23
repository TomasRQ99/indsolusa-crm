// MI PANORAMA · the database side. One person's outlook over seven areas (requests, quotes, purchase orders,
// receivables, credit limits, tasks and projects), built from what SOLU already has on record. The rules, the
// colours and the emails are in panorama-rules.ts.
//
// Every line looks ahead: a date that is coming, or something to take care of with the next thing to do. A date that
// already passed is told as what to agree now, never as a fault.
//
// Test information follows the PERSON the panorama is about (their «Modo prueba» in Mi perfil), not whoever reads
// it, so the screen, the daily email and the leader's weekly email always say the same.
import type { Lang, Prisma, Role } from "@prisma/client";
import { db } from "./db";
import { makeI18n } from "./i18n";
import { daysBetween, today } from "./domain";
import { loadCredit, loadReceivables } from "./queries";
import { notTest, withTestData } from "./test-mode";
import { leaderIdsOf, relationTo } from "./team-store";
import { canManageAll, WORK_ROLES } from "./permissions";
import { liveOptions, needQuote } from "./quote-options";
import { optionSelect } from "./quote-options-db";
import { quoteNo, validUntil } from "./quote";
import { DATE_KINDS, QUIET_DAYS, STAGES, projectHealth, stageIndex } from "./projects";
import { sendMail } from "./mail";
import {
  PAN_CREDIT_PCT, PAN_HORIZON, PAN_KEY, PAN_QUIET_DAYS, PAN_WAIT_DAYS, byCare, byDate, byNeed, firstSteps, lightOf, panoramaDue, panoramaMail, readPanSettings, teamMail, verdictOf,
  type PanArea, type PanAreaKey, type PanItem, type PanSettings, type PanTone, type Panorama,
} from "./panorama-rules";

const SAMPLE = "@ejemplo.solu";
export const isSamplePerson = (email: string) => email.toLowerCase().endsWith(SAMPLE);
const REAL = { active: true, NOT: { email: { endsWith: SAMPLE } } } satisfies Prisma.UserWhereInput;

/** The Bogotá calendar day of a moment, as UTC midnight (the way "day" dates are stored). Days stay as they are. */
const asDay = (d: Date) => {
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) return d;
  const b = new Date(d.getTime() - 5 * 3600e3);
  return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()));
};
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);
/** "Net 30" → 30; no number → 30 (the same reading SOLU uses when an order is accepted). 0 = paid in advance. */
const termDays = (s: string | null | undefined) => { const m = /(\d{1,3})/.exec(s ?? ""); return m ? Number(m[1]) : 30; };

type Draft = { have: string[]; coming: PanItem[]; care: PanItem[] };

export async function buildPanorama(personId: string, lang: Lang, now: Date = today()): Promise<Panorama | null> {
  const person = await db.user.findUnique({ where: { id: personId }, select: { id: true, name: true, testMode: true } });
  if (!person) return null;
  return withTestData(() => build(person, lang, now));
}

async function build(person: { id: string; name: string; testMode: boolean }, lang: Lang, now: Date): Promise<Panorama> {
  const i = makeI18n(lang);
  const { t } = i;
  const H = PAN_HORIZON;
  const hide = !person.testMode;
  /** The filter of a list, without test information when this person works with Modo prueba off. */
  const real = <T extends object>(model: string, where: T): T => { const f = hide ? notTest(model) : null; return (f ? { AND: [where, f] } : where) as T; };
  const to = (d: Date) => daysBetween(now, asDay(d));
  const ds = (d: Date) => i.dateShort(asDay(d));
  const usd = (v: number) => i.money(v);
  const item = (key: string, tone: PanTone, n: number | null, who: string, code: string, text: string, href: string): PanItem => ({ key, tone, in: n, who, code, text, href });
  const it = item;
  const mk = (): Draft => ({ have: [], coming: [], care: [] });
  const N = mk(), Q = mk(), O = mk(), C = mk(), K = mk(), T = mk(), P = mk();

  const [deals, receivables, deliveries, tasks, seats] = await Promise.all([
    db.deal.findMany({
      where: real("Deal", { ownerId: person.id, internal: false, stage: { not: "LOST" }, closedAt: null, resultAchievedAt: null } as Prisma.DealWhereInput),
      orderBy: { createdAt: "asc" },
      select: {
        id: true, code: true, title: true, stage: true, amount: true, neededBy: true, nextMove: true, nextMoveDate: true, waitingFor: true, waitingUntil: true,
        promisedDate: true, poAcceptedAt: true, updatedAt: true, paymentTerms: true, creditExceptionAt: true,
        account: { select: { id: true, name: true } },
        activities: { orderBy: { occurredAt: "desc" }, take: 1, select: { occurredAt: true } },
        quotes: { select: { ...optionSelect, issuedAt: true, validityDays: true, decisionAt: true, decisionLabel: true, promiseDecideBy: true, supplierValidUntil: true, paymentTerms: true } },
        customerPos: { where: { rejectedAt: null }, orderBy: { receivedAt: "asc" }, select: { id: true, number: true, receivedAt: true, requiredBy: true, acceptance: { select: { id: true } } } },
        supplierPos: { where: { cancelledAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, code: true, confirmedAt: true, ackAt: true, sentAt: true, releasedAt: true, eta: true, carrierEta: true, receivedAt: true } },
        _count: { select: { deliveries: true, purchaseRequirements: true } },
      },
    }),
    loadReceivables(real("Invoice", { deal: { ownerId: person.id } } as Prisma.InvoiceWhereInput)),
    db.delivery.findMany({
      where: real("Delivery", { invoice: null, deal: { ownerId: person.id, internal: false } } as Prisma.DeliveryWhereInput),
      orderBy: { deliveredAt: "asc" }, take: 60,
      select: { id: true, code: true, deliveredAt: true, deal: { select: { code: true, account: { select: { name: true } } } } },
    }),
    db.task.findMany({
      where: real("Task", { assigneeId: person.id, status: "OPEN" } as Prisma.TaskWhereInput),
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], take: 200,
      select: { id: true, title: true, dueDate: true, dealId: true, projectId: true, deal: { select: { code: true, account: { select: { name: true } } } }, account: { select: { name: true } }, project: { select: { title: true } } },
    }),
    db.projectMember.findMany({ where: { userId: person.id, how: { not: "INVITED" }, project: { kind: "PROJECT", closedAt: null } }, select: { projectId: true } }),
  ]);

  // ---------- Solicitudes, cotizaciones y órdenes de compra: each open Need belongs to exactly one of the three ----------
  type D = (typeof deals)[number];
  /** What a customer could come to owe if this goes ahead on credit: quotes presented, or an order waiting to be accepted. */
  const exposure = new Map<string, { name: string; po: number; poCodes: string[]; quoted: number; quoteCodes: string[] }>();
  const expose = (d: D, code: string, po: boolean) => {
    const e = exposure.get(d.account.id) ?? { name: d.account.name, po: 0, poCodes: [], quoted: 0, quoteCodes: [] };
    if (po) { e.po += Number(d.amount); e.poCodes.push(code); } else { e.quoted += Number(d.amount); e.quoteCodes.push(code); }
    exposure.set(d.account.id, e);
  };
  /** The next step of a Need: a wait or a movement with its date, or none at all. */
  const nextStep = (a: Draft, d: D, quote: { no: string; id: string; shownAt: Date | null; decides: boolean } | null) => {
    const who = d.account.name, code = quote?.no ?? d.code ?? "", href = quote ? `/cotizaciones/${quote.id}` : `/deals/${d.id}`;
    /** A request is named by what it is; a quote already carries its number. */
    const it = (key: string, tone: PanTone, n: number | null, w: string, c: string, text: string, h: string) => item(key, tone, n, w, c, quote ? text : `«${cut(d.title, 70)}»: ${text.charAt(0).toLowerCase()}${text.slice(1)}`, h);
    if (d.waitingFor) {
      const w = cut(d.waitingFor, 80);
      if (!d.waitingUntil) a.care.push(it(`${d.id}:wait`, "info", null, who, code, t(`Está en espera de «${w}», sin fecha. Con una fecha, SOLU la trae de vuelta ese día.`, `It is waiting for "${w}", with no date. With a date, SOLU brings it back that day.`), href));
      else if (to(d.waitingUntil) < 0) a.care.push(it(`${d.id}:wait`, "attn", to(d.waitingUntil), who, code, t(`La espera de «${w}» iba hasta el ${ds(d.waitingUntil)}. Retómala hoy o ponle una fecha nueva.`, `The wait for "${w}" ran until ${ds(d.waitingUntil)}. Pick it up today or give it a new date.`), href));
      else if (to(d.waitingUntil) <= H) a.coming.push(it(`${d.id}:wait`, "info", to(d.waitingUntil), who, code, t(`El ${ds(d.waitingUntil)} termina la espera de «${w}»: ese día toca retomarla.`, `On ${ds(d.waitingUntil)} the wait for "${w}" ends: that day it is picked up again.`), href));
      return;
    }
    if (d.nextMove) {
      const m = cut(d.nextMove, 90);
      if (!d.nextMoveDate) a.care.push(it(`${d.id}:move`, "info", null, who, code, t(`El próximo movimiento «${m}» no tiene fecha. Con una fecha, SOLU lo recuerda ese día.`, `The next move "${m}" has no date. With a date, SOLU reminds you that day.`), href));
      else if (to(d.nextMoveDate) < 0) a.care.push(it(`${d.id}:move`, "attn", to(d.nextMoveDate), who, code, t(`El movimiento «${m}» quedó para el ${ds(d.nextMoveDate)}. Hazlo hoy o cámbiale la fecha.`, `The move "${m}" was set for ${ds(d.nextMoveDate)}. Do it today or change its date.`), href));
      else if (to(d.nextMoveDate) <= H) a.coming.push(it(`${d.id}:move`, "info", to(d.nextMoveDate), who, code, t(`Próximo movimiento el ${ds(d.nextMoveDate)}: «${m}».`, `Next move on ${ds(d.nextMoveDate)}: "${m}".`), href));
      return;
    }
    if (quote?.decides) return; // the customer's decision date ahead is the next step
    const act = d.activities[0]?.occurredAt ?? null;
    const base = quote ? quote.shownAt ?? d.updatedAt : d.updatedAt;
    const last = act && act > base ? act : base;
    const quiet = daysBetween(asDay(last), now);
    const tone: PanTone = quiet >= PAN_QUIET_DAYS ? "attn" : "info";
    a.care.push(it(`${d.id}:next`, tone, null, who, code, quote
      ? t(`${quiet >= PAN_QUIET_DAYS ? `Lleva ${quiet} días sin seguimiento y no` : "No"} tiene próximo paso con fecha. Agenda cuándo vuelves a hablar con el cliente.`, `${quiet >= PAN_QUIET_DAYS ? `It has gone ${quiet} days without follow-up and has` : "It has"} no next step with a date. Schedule when you talk to the customer again.`)
      : t(`${quiet >= PAN_QUIET_DAYS ? `Lleva ${quiet} días sin movimiento y no` : "No"} tiene próximo paso con fecha. Define qué sigue y cuándo.`, `${quiet >= PAN_QUIET_DAYS ? `It has gone ${quiet} days without movement and has` : "It has"} no next step with a date. Set what comes next and when.`), href));
  };

  let nNeeds = 0, nDrafts = 0, nQuoted = 0, nQuotes = 0, quoteUsd = 0, nPoOpen = 0, nOrders = 0, orderUsd = 0;
  for (const d of deals) {
    const who = d.account.name, code = d.code ?? "";

    // --- An accepted order on its way to the customer ---
    if (d.stage === "WON") {
      if (d._count.deliveries > 0) continue; // delivered: what follows is invoicing and collecting (Cartera)
      nOrders++; orderUsd += Number(d.amount);
      const sp = d.supplierPos;
      const arrived = sp.length > 0 && sp.every((x) => x.receivedAt);
      if (d.promisedDate) {
        const n = to(d.promisedDate);
        if (n < 0) O.care.push(it(`${d.id}:prom`, "risk", n, who, code, t(`Se prometió al cliente para el ${ds(d.promisedDate)} y no hay entrega registrada. Acuerda con el cliente una fecha nueva y avísale: es mejor que se entere por ti.`, `It was promised to the customer for ${ds(d.promisedDate)} and no delivery is recorded. Agree a new date with the customer and tell them: better they hear it from you.`), `/deals/${d.id}/retraso`));
        else if (n <= H) O.coming.push(it(`${d.id}:prom`, arrived ? "info" : "attn", n, who, code, arrived
          ? t(`Se entrega al cliente el ${ds(d.promisedDate)} y la mercancía ya llegó. Coordina el despacho.`, `It is due to the customer on ${ds(d.promisedDate)} and the goods have arrived. Arrange the dispatch.`)
          : t(`Se prometió al cliente para el ${ds(d.promisedDate)} y la mercancía aún no está recibida. Confirma hoy si se cumple; si no, avisa al cliente antes de esa fecha.`, `It was promised to the customer for ${ds(d.promisedDate)} and the goods are not received yet. Confirm today whether it holds; if not, tell the customer before that date.`), `/deals/${d.id}`));
      } else O.care.push(it(`${d.id}:prom`, "info", null, who, code, t("El pedido no tiene fecha prometida al cliente. Con la fecha registrada, SOLU la vigila.", "The order has no date promised to the customer. With the date on record, SOLU watches it."), `/deals/${d.id}`));
      for (const x of sp) {
        if (x.receivedAt) continue;
        const eta = x.carrierEta ?? x.eta, href = `/deals/${d.id}/abastecimiento`;
        if (eta) {
          const n = to(eta);
          if (n < 0) O.care.push(it(`${x.id}:eta`, "attn", n, who, [code, x.code].filter(Boolean).join(" · "), t(`La llegada del proveedor estaba para el ${ds(eta)} y no está recibida. Pide la fecha real al proveedor o al transportador.`, `The supplier arrival was due on ${ds(eta)} and it is not received. Ask the supplier or the carrier for the real date.`), href));
          else if (d.promisedDate && asDay(eta) > d.promisedDate) O.care.push(it(`${x.id}:eta`, "risk", n, who, [code, x.code].filter(Boolean).join(" · "), t(`Llega del proveedor el ${ds(eta)}, después de la fecha prometida al cliente (${ds(d.promisedDate)}). Avisa al cliente con tiempo y acuerda la fecha nueva.`, `It arrives from the supplier on ${ds(eta)}, after the date promised to the customer (${ds(d.promisedDate)}). Tell the customer in good time and agree the new date.`), `/deals/${d.id}/retraso`));
          else if (n <= H) O.coming.push(it(`${x.id}:eta`, "info", n, who, [code, x.code].filter(Boolean).join(" · "), t(`Llega del proveedor el ${ds(eta)}. Ten listo el despacho al cliente.`, `It arrives from the supplier on ${ds(eta)}. Have the dispatch to the customer ready.`), href));
        } else {
          const sent = x.sentAt ?? x.releasedAt;
          const since = sent ? daysBetween(asDay(sent), now) : 0;
          if (sent && !x.confirmedAt && !x.ackAt && since >= PAN_WAIT_DAYS) O.care.push(it(`${x.id}:conf`, "attn", -since, who, [code, x.code].filter(Boolean).join(" · "), t(`Se envió al proveedor el ${ds(sent)} y no hay confirmación registrada. Pide la confirmación con fecha de despacho.`, `It was sent to the supplier on ${ds(sent)} and no confirmation is recorded. Ask for the confirmation with a shipping date.`), href));
        }
      }
      if (!sp.length && d._count.purchaseRequirements === 0) {
        const since = d.poAcceptedAt ? daysBetween(asDay(d.poAcceptedAt), now) : null;
        if (since == null || since >= PAN_WAIT_DAYS) O.care.push(it(`${d.id}:buy`, "attn", since == null ? null : -since, who, code, t(`${d.poAcceptedAt ? `El pedido se aceptó el ${ds(d.poAcceptedAt)} y` : "El pedido"} no tiene compra ni orden al proveedor registrada. Si sale de inventario, sigue con el despacho; si no, pide la compra para cumplir la fecha.`, `${d.poAcceptedAt ? `The order was accepted on ${ds(d.poAcceptedAt)} and` : "The order"} has no purchase or supplier order on record. If it comes from stock, go on with the dispatch; if not, request the purchase to meet the date.`), `/deals/${d.id}/abastecimiento`));
      }
      continue;
    }

    const main = needQuote(d.quotes);
    const prepaid = termDays(main?.paymentTerms ?? d.paymentTerms) === 0;
    const onCredit = !prepaid && !d.creditExceptionAt;

    // --- The customer's order arrived and is waiting to be accepted ---
    const openPo = d.customerPos.filter((p) => !p.acceptance);
    if (openPo.length) {
      for (const p of openPo) {
        nPoOpen++;
        const late = p.requiredBy != null && to(p.requiredBy) < 0;
        O.care.push(it(`${p.id}:po`, late ? "risk" : "attn", to(p.receivedAt), who, `OC ${p.number}`, t(`Llegó el ${ds(p.receivedAt)} y falta aceptarla${p.requiredBy ? `; el cliente la pide para el ${ds(p.requiredBy)}` : ""}. Al aceptarla queda la fecha prometida y arranca la compra.`, `It arrived on ${ds(p.receivedAt)} and is waiting to be accepted${p.requiredBy ? `; the customer wants it by ${ds(p.requiredBy)}` : ""}. Accepting it sets the promised date and starts the purchase.`), `/po/${p.id}`));
      }
      if (onCredit) expose(d, `OC ${openPo[0].number}`, true);
      continue;
    }
    const accepted = d.quotes.find((q) => q.status === "ACCEPTED");
    if (accepted) {
      O.care.push(it(`${d.id}:nopo`, "attn", null, who, quoteNo(accepted), t("El cliente aceptó la cotización y no hay orden de compra registrada. Pídela o regístrala para que el pedido arranque.", "The customer accepted the quote and no purchase order is recorded. Ask for it or record it so the order starts."), `/cotizaciones/${accepted.id}`));
      continue;
    }

    // --- Quotes the customer is deciding on ---
    const options = liveOptions(d.quotes);
    const shown = options.filter((o) => o.q.status === "PRESENTED").map((o) => o.q);
    if (shown.length) {
      nQuoted++; nQuotes += shown.length; quoteUsd += Number(d.amount);
      let decides = false;
      for (const q of shown) {
        const no = quoteNo(q), href = `/cotizaciones/${q.id}`;
        const until = validUntil(q), v = to(until);
        // Two or more dates of the same quote already passed: one line that names them, not four.
        const gone = [
          q.decisionAt && to(q.decisionAt) < 0 ? { at: q.decisionAt, what: t("la decisión del cliente", "the customer's decision") } : null,
          q.promiseDecideBy && to(q.promiseDecideBy) < 0 ? { at: q.promiseDecideBy, what: t("la fecha para sostener la entrega ofrecida", "the date to hold the delivery offered") } : null,
          v < 0 ? { at: until, what: t("la vigencia de la oferta", "the offer's validity") } : null,
          q.supplierValidUntil && to(q.supplierValidUntil) < 0 ? { at: q.supplierValidUntil, what: t("el precio de la fuente", "the source's price") } : null,
        ].filter((x): x is { at: Date; what: string } => !!x).sort((a, b) => a.at.getTime() - b.at.getTime());
        const several = gone.length >= 2;
        if (several) {
          const names = gone.map((g) => `${g.what} (${ds(g.at)})`);
          const listed = `${names.slice(0, -1).join(", ")} ${t("y", "and")} ${names[names.length - 1]}`;
          Q.care.push(it(`${q.id}:gone`, "attn", to(gone[0].at), who, no, t(`Ya pasaron ${listed}. Habla con el cliente; si sigue interesado, reconfirma precio y fecha y presenta una revisión con vigencia nueva.`, `These already passed: ${listed}. Talk to the customer; if they are still interested, re-confirm price and date and present a revision with a new validity.`), href));
        }
        if (v < 0 && several) { /* said above */ }
        else if (v < 0) Q.care.push(it(`${q.id}:valid`, "attn", v, who, no, t(`La vigencia de la oferta iba hasta el ${ds(until)}. Si el cliente sigue interesado, reconfirma el precio y presenta una revisión con vigencia nueva.`, `The offer was valid until ${ds(until)}. If the customer is still interested, re-confirm the price and present a revision with a new validity.`), href));
        else if (v <= H) Q.coming.push(it(`${q.id}:valid`, "attn", v, who, no, t(`La oferta vence el ${ds(until)}. Pregunta al cliente si decide antes; si necesita más tiempo, prepara la revisión.`, `The offer expires on ${ds(until)}. Ask the customer whether they decide before; if they need more time, prepare the revision.`), href));
        if (q.decisionAt) {
          const n = to(q.decisionAt), by = q.decisionLabel ? ` (${cut(q.decisionLabel, 60)})` : "";
          if (n >= 0) decides = true;
          if (n < 0 && several) { /* said above */ }
          else if (n < 0) Q.care.push(it(`${q.id}:decide`, "attn", n, who, no, t(`El cliente iba a decidir el ${ds(q.decisionAt)}${by} y no hay respuesta registrada. Pregunta en qué va y registra la fecha nueva.`, `The customer was going to decide on ${ds(q.decisionAt)}${by} and no answer is recorded. Ask where it stands and record the new date.`), href));
          else if (n <= H) Q.coming.push(it(`${q.id}:decide`, "info", n, who, no, t(`El cliente decide el ${ds(q.decisionAt)}${by}. Habla con él ese día y registra la respuesta.`, `The customer decides on ${ds(q.decisionAt)}${by}. Talk to them that day and record the answer.`), href));
        }
        if (q.promiseDecideBy) {
          const n = to(q.promiseDecideBy);
          if (n < 0 && several) { /* said above */ }
          else if (n < 0) Q.care.push(it(`${q.id}:hold`, "attn", n, who, no, t(`La fecha de entrega ofrecida se sostenía si el cliente decidía antes del ${ds(q.promiseDecideBy)}. Si aprueba ahora, confirma la fecha antes de prometerla.`, `The delivery date offered held if the customer decided by ${ds(q.promiseDecideBy)}. If they approve now, confirm the date before promising it.`), href));
          else if (n <= H) Q.coming.push(it(`${q.id}:hold`, "attn", n, who, no, t(`La fecha de entrega ofrecida se sostiene si el cliente decide antes del ${ds(q.promiseDecideBy)}. Recuérdaselo con tiempo.`, `The delivery date offered holds if the customer decides by ${ds(q.promiseDecideBy)}. Remind them in good time.`), href));
        }
        if (q.supplierValidUntil) {
          const n = to(q.supplierValidUntil);
          if (n < 0 && several) { /* said above */ }
          else if (n < 0) Q.care.push(it(`${q.id}:source`, "attn", n, who, no, t(`El precio de la fuente valía hasta el ${ds(q.supplierValidUntil)}. Reconfírmalo antes de que llegue la orden del cliente.`, `The source's price was valid until ${ds(q.supplierValidUntil)}. Re-confirm it before the customer's order arrives.`), href));
          else if (n <= H) Q.coming.push(it(`${q.id}:source`, "attn", n, who, no, t(`El precio de la fuente vale hasta el ${ds(q.supplierValidUntil)}. Si el cliente decide después, habrá que reconfirmarlo.`, `The source's price is valid until ${ds(q.supplierValidUntil)}. If the customer decides later, it will have to be re-confirmed.`), href));
        }
      }
      const lead = shown.find((q) => q.id === main?.id) ?? shown[0];
      const shownAt = shown.map((q) => q.presentedAt).filter((x): x is Date => !!x).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
      nextStep(Q, d, { no: quoteNo(lead), id: lead.id, shownAt, decides });
      if (onCredit) expose(d, shown.map(quoteNo).join(", "), false);
      continue;
    }

    // --- A request that has no quote presented yet ---
    nNeeds++;
    const draft = options.find((o) => o.q.status === "DRAFT")?.q ?? null;
    if (draft) nDrafts++;
    const what = cut(d.title, 70);
    if (d.neededBy) {
      const n = to(d.neededBy), href = draft ? `/cotizaciones/${draft.id}` : `/deals/${d.id}`;
      const step = draft ? t(`termina y presenta la cotización ${quoteNo(draft)}`, `finish and present quote ${quoteNo(draft)}`) : t("define la fuente y arma la cotización", "set the source and build the quote");
      if (n < 0) N.care.push(it(`${d.id}:need`, "risk", n, who, code, t(`«${what}»: el cliente la necesitaba para el ${ds(d.neededBy)} y no tiene cotización presentada. Acuerda con el cliente una fecha nueva y ${step}.`, `"${what}": the customer needed it by ${ds(d.neededBy)} and no quote has been presented. Agree a new date with the customer and ${step}.`), href));
      else if (n <= H) N.coming.push(it(`${d.id}:need`, "attn", n, who, code, t(`«${what}»: el cliente la necesita para el ${ds(d.neededBy)} y no tiene cotización presentada. Para llegar a tiempo, ${step}.`, `"${what}": the customer needs it by ${ds(d.neededBy)} and no quote has been presented. To be on time, ${step}.`), href));
    }
    nextStep(N, d, null);
  }
  const plural = (n: number, es1: string, esN: string, en1: string, enN: string) => (n === 1 ? t(`1 ${es1}`, `1 ${en1}`) : t(`${n} ${esN}`, `${n} ${enN}`));
  if (nNeeds) N.have.push(plural(nNeeds, "solicitud abierta sin cotización presentada", "solicitudes abiertas sin cotización presentada", "open request with no quote presented", "open requests with no quote presented"));
  if (nDrafts) N.have.push(plural(nDrafts, "con cotización en borrador", "con cotización en borrador", "with a draft quote", "with a draft quote"));
  if (nQuotes) Q.have.push(`${plural(nQuotes, "cotización presentada", "cotizaciones presentadas", "quote presented", "quotes presented")} ${t(`en ${nQuoted === 1 ? "1 Necesidad" : `${nQuoted} Necesidades`}`, `on ${nQuoted === 1 ? "1 Need" : `${nQuoted} Needs`}`)}`, t(`${usd(quoteUsd)} esperando decisión`, `${usd(quoteUsd)} awaiting a decision`));
  if (nPoOpen) O.have.push(plural(nPoOpen, "orden del cliente por aceptar", "órdenes del cliente por aceptar", "customer order to accept", "customer orders to accept"));
  if (nOrders) O.have.push(`${plural(nOrders, "pedido por entregar", "pedidos por entregar", "order to deliver", "orders to deliver")} (${usd(orderUsd)})`);

  // ---------- Cartera ----------
  let owed = 0, dueSoon = 0, overdueUsd = 0, nInv = 0;
  for (const r of receivables) {
    const bal = r.cash.balance, who = r.account.name, href = `/administracion/cobrar?f=${r.id}`;
    owed += bal; nInv++;
    if (r.state === "BROKEN" && r.promise) {
      overdueUsd += bal;
      C.care.push(it(r.id, "risk", to(r.promise.promisedFor), who, r.number, t(`${r.promise.promisedBy} dio como fecha de pago el ${ds(r.promise.promisedFor)} y no hay pago registrado. Saldo: ${usd(bal)}. Acuerda una fecha nueva con una persona responsable y regístrala.`, `${r.promise.promisedBy} gave ${ds(r.promise.promisedFor)} as the payment date and no payment is recorded. Balance: ${usd(bal)}. Agree a new date with a person in charge and record it.`), href));
    } else if (r.state === "NEEDS_ACTION") {
      overdueUsd += bal;
      C.care.push(it(r.id, "attn", to(r.dueAt), who, r.number, t(`Venció el ${ds(r.dueAt)} y no hay fecha de pago acordada. Saldo: ${usd(bal)}. Pregunta al cliente cuándo paga y registra la fecha: SOLU la vigila.`, `It was due on ${ds(r.dueAt)} and no payment date is agreed. Balance: ${usd(bal)}. Ask the customer when they will pay and record the date: SOLU watches it.`), href));
    } else if (r.state === "WAITING" && r.promise) {
      const n = to(r.promise.promisedFor);
      if (r.dueAt < now) overdueUsd += bal;
      if (n <= H) { dueSoon += bal; C.coming.push(it(r.id, "info", n, who, r.number, t(`${r.promise.promisedBy} dio como fecha de pago el ${ds(r.promise.promisedFor)}. Saldo: ${usd(bal)}. Confirma ese día que el pago salió.`, `${r.promise.promisedBy} gave ${ds(r.promise.promisedFor)} as the payment date. Balance: ${usd(bal)}. Confirm that day that the payment went out.`), href)); }
    } else if (r.state === "UPCOMING") {
      const n = to(r.dueAt);
      if (n <= H) { dueSoon += bal; C.coming.push(it(r.id, "info", n, who, r.number, t(`Vence el ${ds(r.dueAt)}. Saldo: ${usd(bal)}. Un recordatorio amable antes de la fecha ayuda a que llegue a tiempo.`, `It is due on ${ds(r.dueAt)}. Balance: ${usd(bal)}. A kind reminder before the date helps it arrive on time.`), href)); }
    }
  }
  for (const dl of deliveries) {
    C.care.push(it(`${dl.id}:inv`, "attn", to(dl.deliveredAt), dl.deal.account.name, [dl.deal.code, dl.code].filter(Boolean).join(" · "), t(`Se entregó el ${ds(dl.deliveredAt)} y no tiene factura registrada. Mientras no se facture, no empieza a correr el plazo de cobro.`, `It was delivered on ${ds(dl.deliveredAt)} and no invoice is recorded. Until it is invoiced, the collection term does not start.`), "/operaciones/por-facturar"));
  }
  if (nInv) C.have.push(t(`Por cobrar: ${usd(owed)} en ${nInv === 1 ? "1 factura" : `${nInv} facturas`}`, `To collect: ${usd(owed)} on ${nInv === 1 ? "1 invoice" : `${nInv} invoices`}`));
  if (dueSoon > 0.005) C.have.push(t(`Esperado en los próximos ${H} días: ${usd(dueSoon)}`, `Expected in the next ${H} days: ${usd(dueSoon)}`));
  if (overdueUsd > 0.005) C.have.push(t(`Vencido: ${usd(overdueUsd)}`, `Overdue: ${usd(overdueUsd)}`));
  if (deliveries.length) C.have.push(plural(deliveries.length, "entrega sin facturar", "entregas sin facturar", "delivery not invoiced", "deliveries not invoiced"));

  // ---------- Cupos: the customers this person looks after, and the ones they have open business with ----------
  const acctIds = [...new Set(deals.map((d) => d.account.id))];
  const acctFilter = hide ? notTest("Account") : null;
  const [credit, reviews] = await Promise.all([
    loadCredit({ AND: [{ OR: [{ ownerId: person.id }, { id: { in: acctIds } }] }, ...(acctFilter ? [acctFilter] : [])] } as Prisma.AccountWhereInput),
    db.creditReviewRequest.findMany({
      where: real("CreditReviewRequest", { status: "OPEN", OR: [{ requestedById: person.id }, { accountId: { in: acctIds } }] } as Prisma.CreditReviewRequestWhereInput),
      orderBy: { createdAt: "asc" }, select: { id: true, accountId: true, createdAt: true, account: { select: { name: true } } },
    }),
  ]);
  const inReview = new Set(reviews.map((r) => r.accountId));
  const ASK = "/comercial/dinero#credito";
  for (const r of reviews) {
    const since = daysBetween(asDay(r.createdAt), now);
    K.care.push(it(`${r.id}:review`, since >= PAN_WAIT_DAYS ? "attn" : "info", -since, r.account.name, "", since >= PAN_WAIT_DAYS
      ? t(`La revisión del cupo se pidió el ${ds(r.createdAt)} y espera decisión de Finanzas o Gerencia. Pregunta en qué va, para que la orden no se detenga.`, `The credit review was requested on ${ds(r.createdAt)} and awaits Finance or Management. Ask where it stands, so the order is not held.`)
      : t(`La revisión del cupo se pidió el ${ds(r.createdAt)} y espera decisión de Finanzas o Gerencia.`, `The credit review was requested on ${ds(r.createdAt)} and awaits Finance or Management.`), `/administracion/cupos#${r.accountId}`));
  }
  let nLimit = 0, nTight = 0;
  for (const a of credit) {
    if (a.limit == null) continue;
    nLimit++;
    const href = `/administracion/cupos#${a.id}`;
    const pct = a.limit > 0 ? Math.round((a.used / a.limit) * 100) : a.used > 0.005 ? 999 : 0;
    if (a.blocking.length) {
      nTight++;
      K.care.push(it(`${a.id}:block`, "risk", null, a.name, a.blocking.map((d) => d.code).filter(Boolean).join(", "), t(`Con este pedido el cliente usa ${usd(a.used)} de un cupo de ${usd(a.limit)} y no hay excepción aprobada. Pide la revisión del cupo o una excepción: la deciden Finanzas o Gerencia.`, `With this order the customer uses ${usd(a.used)} of a ${usd(a.limit)} limit and no exception is approved. Request a limit review or an exception: Finance or Management decide.`), inReview.has(a.id) ? href : ASK));
    } else if (a.used > a.limit + 0.005) {
      nTight++;
      if (!inReview.has(a.id)) K.care.push(it(`${a.id}:over`, "attn", null, a.name, "", t(`Usa ${usd(a.used)} de un cupo de ${usd(a.limit)}. El próximo pedido va a necesitar revisión del cupo o una excepción: pídela con tiempo o acuerda un pago antes.`, `It uses ${usd(a.used)} of a ${usd(a.limit)} limit. The next order will need a limit review or an exception: request it in good time or agree a payment first.`), ASK));
    } else if (pct >= PAN_CREDIT_PCT) {
      nTight++;
      if (!inReview.has(a.id)) K.care.push(it(`${a.id}:near`, "attn", null, a.name, "", t(`Usa el ${pct} % de su cupo: quedan ${usd(a.available ?? 0)}. Antes de un pedido grande conviene pedir la revisión del cupo.`, `It uses ${pct} % of its limit: ${usd(a.available ?? 0)} left. Before a large order it is worth requesting a limit review.`), ASK));
    }
  }
  let nNoLimit = 0;
  for (const [id, e] of exposure) {
    const a = credit.find((c) => c.id === id);
    const hasPo = e.poCodes.length > 0, also = e.quoted > 0.005;
    if (!a || a.limit == null) {
      nNoLimit++;
      if (inReview.has(id)) continue;
      K.care.push(it(`${id}:nolimit`, hasPo ? "risk" : "attn", null, e.name, (hasPo ? e.poCodes : e.quoteCodes).join(", "), hasPo
        ? t(`El cliente no tiene cupo de crédito aprobado y la orden (${usd(e.po)}) no se puede aceptar a crédito${also ? `; además tiene ${usd(e.quoted)} cotizados` : ""}. Pide hoy la revisión del cupo: la deciden Finanzas o Gerencia.`, `The customer has no approved credit limit and the order (${usd(e.po)}) cannot be accepted on credit${also ? `; it also has ${usd(e.quoted)} quoted` : ""}. Request the limit review today: Finance or Management decide.`)
        : t(`El cliente no tiene cupo de crédito aprobado y tiene ${usd(e.quoted)} cotizados. Pide la revisión del cupo desde ahora, para que la orden no se detenga cuando llegue.`, `The customer has no approved credit limit and has ${usd(e.quoted)} quoted. Request the limit review now, so the order is not held when it arrives.`), ASK));
      continue;
    }
    if (inReview.has(id) || a.blocking.length || a.used > a.limit + 0.005) continue; // already said above
    if (hasPo && a.used + e.po > a.limit + 0.005) {
      K.care.push(it(`${id}:forecast`, "risk", null, e.name, e.poCodes.join(", "), t(`Con esta orden (${usd(e.po)}) el cliente supera su cupo por ${usd(a.used + e.po - a.limit)}. Pide la revisión del cupo o una excepción para poder aceptarla.`, `With this order (${usd(e.po)}) the customer goes over its limit by ${usd(a.used + e.po - a.limit)}. Request a limit review or an exception to be able to accept it.`), ASK));
    } else if (also && a.used + e.po + e.quoted > a.limit + 0.005) {
      K.care.push(it(`${id}:forecast`, "attn", null, e.name, e.quoteCodes.join(", "), t(`Si aprueba lo cotizado (${usd(e.quoted)}), supera su cupo por ${usd(a.used + e.po + e.quoted - a.limit)}. Pide la revisión del cupo desde ahora, para que la orden no se detenga.`, `If they approve what is quoted (${usd(e.quoted)}), they go over their limit by ${usd(a.used + e.po + e.quoted - a.limit)}. Request the limit review now, so the order is not held.`), ASK));
    }
  }
  if (nLimit) K.have.push(`${plural(nLimit, "cliente con cupo definido", "clientes con cupo definido", "customer with a limit set", "customers with a limit set")}${nTight ? t(`, ${nTight} cerca o por encima`, `, ${nTight} near or over it`) : ""}`);
  if (nNoLimit) K.have.push(plural(nNoLimit, "cliente con negocio abierto y sin cupo", "clientes con negocio abierto y sin cupo", "customer with open business and no limit", "customers with open business and no limit"));
  if (reviews.length) K.have.push(plural(reviews.length, "revisión de cupo en estudio", "revisiones de cupo en estudio", "credit review under study", "credit reviews under study"));

  // ---------- Tareas ----------
  let week = 0;
  for (const k of tasks) {
    const about = k.deal ? `${k.deal.code ? `${k.deal.code} · ` : ""}${k.deal.account.name}` : k.project ? k.project.title : k.account ? k.account.name : "";
    const href = k.dealId ? `/deals/${k.dealId}` : k.projectId ? `/proyectos/${k.projectId}` : "/tasks";
    const who = cut(k.title, 100);
    if (!k.dueDate) { T.care.push(it(k.id, "info", null, who, about, t("No tiene fecha. Con una fecha, SOLU la recuerda ese día.", "It has no date. With a date, SOLU reminds you that day."), href)); continue; }
    const n = to(k.dueDate);
    if (n < 0) T.care.push(it(k.id, "attn", n, who, about, t(`Tenía fecha del ${ds(k.dueDate)}. Hazla hoy o ponle una fecha nueva.`, `It was due on ${ds(k.dueDate)}. Do it today or give it a new date.`), href));
    else if (n <= H) { week++; T.coming.push(it(k.id, "info", n, who, about, t(`Tiene fecha del ${ds(k.dueDate)}.`, `It is due on ${ds(k.dueDate)}.`), href)); }
  }
  if (tasks.length) T.have.push(plural(tasks.length, "pendiente abierto", "pendientes abiertos", "open to-do", "open to-dos"));
  if (week) T.have.push(t(`${week} con fecha en los próximos ${H} días`, `${week} due in the next ${H} days`));

  // ---------- Proyectos ----------
  const end = new Date(now.getTime() + H * 864e5);
  const projects = await db.project.findMany({
    where: real("Project", { kind: "PROJECT", closedAt: null, OR: [{ leadId: person.id }, { id: { in: seats.map((s) => s.projectId) } }] } as Prisma.ProjectWhereInput),
    orderBy: { updatedAt: "asc" }, take: 80,
    select: {
      id: true, code: true, title: true, stage: true, leadId: true, updatedAt: true, quietUntil: true, closedAt: true, objectivesBy: true, planBy: true, executionBy: true, resultsBy: true,
      dates: { where: { doneAt: null, day: { lte: end } }, orderBy: [{ day: "asc" }, { time: "asc" }], take: 20, select: { id: true, title: true, kind: true, day: true, time: true, createdById: true } },
      items: { where: { ownerId: person.id, doneAt: null, dueOn: { not: null, lte: end } }, orderBy: { dueOn: "asc" }, take: 20, select: { id: true, title: true, dueOn: true } },
    },
  });
  let led = 0;
  for (const p of projects) {
    const lead = p.leadId === person.id, href = `/proyectos/${p.id}`, who = cut(p.title, 80);
    if (lead) led++;
    const h = projectHealth(p, now);
    if (h.key === "quiet") P.care.push(it(`${p.id}:quiet`, lead ? "risk" : "attn", null, who, p.code, t(`Lleva más de ${QUIET_DAYS} días sin movimiento. Cuenta en el foro en qué va, o pide una extensión a Gerencia.`, `It has gone over ${QUIET_DAYS} days without movement. Tell the forum where it stands, or ask Management for an extension.`), href));
    else if (h.daysLeft <= Math.min(H, 3)) P.coming.push(it(`${p.id}:quiet`, "attn", h.daysLeft, who, p.code, t(`El ${ds(h.limit)} cumple ${QUIET_DAYS} días sin movimiento. Un avance en el foro lo mantiene al día.`, `On ${ds(h.limit)} it reaches ${QUIET_DAYS} days without movement. An update in the forum keeps it on track.`), href));
    const st = STAGES[stageIndex(p.stage)], by = p[st.field], stage = t(st.es, st.en);
    if (by) {
      const n = to(by);
      if (n < 0) P.care.push(it(`${p.id}:stage`, "attn", n, who, p.code, t(`La etapa «${stage}» tenía fecha del ${ds(by)}. Ciérrala o cámbiale la fecha.`, `The "${stage}" stage was due on ${ds(by)}. Close it or change its date.`), href));
      else if (n <= H) P.coming.push(it(`${p.id}:stage`, "info", n, who, p.code, t(`La etapa «${stage}» cierra el ${ds(by)}.`, `The "${stage}" stage closes on ${ds(by)}.`), href));
    }
    for (const dt of p.dates) {
      const n = to(dt.day), kind = DATE_KINDS[dt.kind] ? t(DATE_KINDS[dt.kind].es, DATE_KINDS[dt.kind].en) : t("Fecha", "Date"), title = cut(dt.title, 80);
      if (n >= 0) P.coming.push(it(dt.id, "info", n, who, p.code, t(`${kind} el ${ds(dt.day)}${dt.time ? ` a las ${dt.time}` : ""}: «${title}».`, `${kind} on ${ds(dt.day)}${dt.time ? ` at ${dt.time}` : ""}: "${title}".`), href));
      else if (dt.createdById === person.id) P.care.push(it(dt.id, "attn", n, who, p.code, t(`«${title}» era el ${ds(dt.day)} y sigue sin marcar. Márcala como hecha o cámbiale la fecha.`, `"${title}" was on ${ds(dt.day)} and is still unmarked. Mark it done or change its date.`), href));
    }
    for (const x of p.items) {
      if (!x.dueOn) continue;
      const n = to(x.dueOn), title = cut(x.title, 80);
      if (n < 0) P.care.push(it(x.id, "attn", n, who, p.code, t(`La tarea «${title}» tenía fecha del ${ds(x.dueOn)}. Hazla o ponle una fecha nueva.`, `The task "${title}" was due on ${ds(x.dueOn)}. Do it or give it a new date.`), href));
      else P.coming.push(it(x.id, "info", n, who, p.code, t(`La tarea «${title}» tiene fecha del ${ds(x.dueOn)}.`, `The task "${title}" is due on ${ds(x.dueOn)}.`), href));
    }
  }
  if (projects.length) P.have.push(`${plural(projects.length, "proyecto abierto", "proyectos abiertos", "open project", "open projects")}${led ? t(`, ${led === projects.length ? "todos" : led} a su cargo`, `, ${led === projects.length ? "all" : led} led by them`) : ""}`);

  // ---------- The seven areas, in the owner's order ----------
  const area = (key: PanAreaKey, title: string, d: Draft, all: { label: string; href: string }): PanArea => {
    d.coming.sort(byDate); d.care.sort(byCare);
    return { key, title, light: lightOf([...d.care, ...d.coming]), verdict: verdictOf(d.care, d.coming, d.have.length > 0, i.es), have: d.have, coming: d.coming, care: d.care, all };
  };
  const areas = [
    area("needs", t("Solicitudes", "Requests"), N, { label: t("Ver las Necesidades", "See Needs"), href: "/deals" }),
    area("quotes", t("Cotizaciones", "Quotes"), Q, { label: t("Ver las cotizaciones presentadas", "See quotes presented"), href: "/cotizaciones" }),
    area("orders", t("Órdenes de compra", "Purchase orders"), O, { label: t("Ver por entregar, facturar y cobrar", "See to deliver, invoice and collect"), href: "/comercial/dinero" }),
    area("cash", t("Cartera", "Receivables"), C, { label: t("Ver las cuentas por cobrar", "See receivables"), href: "/administracion/cobrar" }),
    area("credit", t("Cupos", "Credit limits"), K, { label: t("Ver los cupos de crédito", "See credit limits"), href: "/administracion/cupos" }),
    area("tasks", t("Tareas", "Tasks"), T, { label: t("Ver los pendientes", "See to-dos"), href: "/tasks" }),
    area("projects", t("Proyectos", "Projects"), P, { label: t("Ver los proyectos", "See projects"), href: "/proyectos" }),
  ];
  const counts = { ok: 0, attn: 0, risk: 0 };
  for (const a of areas) counts[a.light]++;
  return {
    personId: person.id, person: person.name, day: now.toISOString().slice(0, 10), dayText: i.date(now), areas, first: firstSteps(areas), counts,
    empty: areas.every((a) => !a.have.length && !a.coming.length && !a.care.length), testData: person.testMode,
  };
}

// ---------- Who reads it ----------

const NEGOTIATORS: Role[] = ["NEGOCIADOR_COMERCIAL", "NEGOCIADOR_OPERATIVO", "MARKETING"];
export type PanLeader = { id: string; name: string; email: string; lang: Lang; role: Role; how: "leader" | "mentor" | "role" };

/** Who gets a person's panorama every week: the leader on record in Equipo (formal leader, team leader, the leader
 *  of the development cycle in course) and the mentor of that cycle. With nobody on record it goes by role, so it
 *  never stays unread: a negotiator's goes to Dirección Comercial, otherwise to Gerencia; Gerencia's goes to nobody.
 *  Sample people never receive anything. */
export async function leadersOf(personId: string): Promise<PanLeader[]> {
  const [formal, plan, person] = await Promise.all([
    leaderIdsOf(personId),
    db.developmentPlan.findFirst({ where: { userId: personId, status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { leaderId: true, mentorId: true } }),
    db.user.findUnique({ where: { id: personId }, select: { role: true } }),
  ]);
  const how = new Map<string, "leader" | "mentor">();
  for (const id of [...formal, plan?.leaderId]) if (id && id !== personId) how.set(id, "leader");
  if (plan?.mentorId && plan.mentorId !== personId && !how.has(plan.mentorId)) how.set(plan.mentorId, "mentor");
  const pick = { id: true, name: true, email: true, lang: true, role: true } as const;
  if (how.size) {
    const rows = await db.user.findMany({ where: { id: { in: [...how.keys()] }, ...REAL }, select: pick, orderBy: { name: "asc" } });
    if (rows.length) return rows.map((r) => ({ ...r, how: how.get(r.id)! }));
  }
  if (!person || person.role === "GERENCIA") return [];
  for (const role of NEGOTIATORS.includes(person.role) ? (["DIRECTOR_COMERCIAL", "GERENCIA"] as Role[]) : (["GERENCIA"] as Role[])) {
    const rows = await db.user.findMany({ where: { role, id: { not: personId }, ...REAL }, select: pick, orderBy: { name: "asc" } });
    if (rows.length) return rows.map((r) => ({ ...r, how: "role" as const }));
  }
  return [];
}

/** A person's panorama is read by the person, by whoever leads or mentors them, and by Gerencia and Dirección Comercial. */
export async function canSeePanorama(viewer: { id: string; role: Role }, personId: string) {
  if (viewer.id === personId || canManageAll(viewer)) return true;
  const r = await relationTo(viewer, personId);
  return r.leader || r.mentor;
}

// ---------- The switches ----------

export async function getPanSettings(): Promise<{ value: PanSettings; version: number }> {
  const s = await db.marketSetting.findFirst({ where: { key: PAN_KEY }, orderBy: { version: "desc" } });
  return { value: readPanSettings(s?.value), version: s?.version ?? 0 };
}
/** Each change is a new version with who made it; `change` reads the latest value, so two people never undo each other. */
export async function changePanSettings(change: (s: PanSettings) => PanSettings, byName: string, reason: string) {
  for (let attempt = 0; ; attempt++) {
    const cur = await getPanSettings();
    try {
      await db.marketSetting.create({ data: { key: PAN_KEY, version: cur.version + 1, value: change(cur.value), updatedByName: byName, reason } });
      return;
    } catch (e) { if (attempt >= 2) throw e; }
  }
}

// ---------- The emails ----------

export const appUrl = () => (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "") || null;

/** The worker's morning round. Every working day: each person with something on record gets their own. On the first
 *  working day of the week: each leader gets one email with the people they accompany. One person failing never
 *  stops the rest. */
export async function panoramaRound(now = new Date()): Promise<string> {
  const due = panoramaDue(now);
  if (!due) return "nothing due now";
  const s = (await getPanSettings()).value;
  const weekly = s.weekly && due.weekly;
  if (!s.daily && !weekly) return `${due.day}: off`;
  const day = new Date(`${due.day}T00:00:00.000Z`);
  const people = await db.user.findMany({ where: { role: { in: WORK_ROLES }, ...REAL }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, lang: true } });
  const url = appUrl();
  const built = new Map<string, Panorama | null>();
  const get = async (id: string, lang: Lang) => { const k = `${id}:${lang}`; if (!built.has(k)) built.set(k, await buildPanorama(id, lang, day)); return built.get(k) ?? null; };
  let daily = 0, quiet = 0, failed = 0, sentWeekly = 0;
  // Whoever receives the team's weekly report about a person does not get that person again in this weekly email:
  // the report links each person's panorama (one email about a person, not two; owner's OK 2026-12-23).
  const inReport = weekly ? await import("./week-report").then((m) => m.teamReportPairs()).catch(() => new Set<string>()) : new Set<string>();
  const teams = new Map<string, { leader: PanLeader; ids: string[] }>();
  for (const p of people) {
    try {
      const pan = await get(p.id, p.lang);
      if (!pan || pan.empty) { quiet++; continue; }
      const leaders = await leadersOf(p.id);
      if (weekly) for (const l of leaders) { if (inReport.has(`${l.id}|${p.id}`)) continue; const tm = teams.get(l.id) ?? { leader: l, ids: [] }; tm.ids.push(p.id); teams.set(l.id, tm); }
      if (!s.daily || s.off.includes(p.id) || !p.email) continue;
      const m = panoramaMail(pan, { toName: p.name, lang: p.lang, url, leaders: s.weekly ? leaders.map((l) => l.name) : null });
      await sendMail({ to: { address: p.email, name: p.name }, subject: m.subject, text: m.text, html: m.html, senderName: "SOLU" });
      daily++;
    } catch { failed++; }
  }
  for (const tm of teams.values()) {
    try {
      const list: Panorama[] = [];
      for (const id of tm.ids) { const pan = await get(id, tm.leader.lang); if (pan && !pan.empty) list.push(pan); }
      if (!list.length) continue;
      const m = teamMail(list.sort(byNeed), { toName: tm.leader.name, lang: tm.leader.lang, url });
      await sendMail({ to: { address: tm.leader.email, name: tm.leader.name }, subject: m.subject, text: m.text, html: m.html, senderName: "SOLU" });
      sentWeekly++;
    } catch { failed++; }
  }
  return `${due.day}: daily ${daily}${weekly ? `, weekly ${sentWeekly}` : ""}${quiet ? `, nothing on record ${quiet}` : ""}${failed ? `, failed ${failed}` : ""}`;
}

/** The last time the worker sent the round, for the screen. */
export async function lastPanoramaRound() {
  return db.job.findFirst({ where: { kind: "PANORAMA", status: "DONE", result: { contains: "daily" } }, orderBy: { doneAt: "desc" }, select: { doneAt: true, result: true } });
}
