import Link from "next/link";
import { db } from "@/lib/db";
import { makeI18n } from "@/lib/i18n";
import { today } from "@/lib/domain";
import { arrivalKind, arrivalTitle, basisText, earlyArrivalsOpen } from "@/lib/early-arrival";
import { ackEarlyArrival } from "@/app/(app)/compras/rating-actions";

// Aviso de llegada (owner, 2026-12-03): the visible notice, on the purchase order and on the Need, when a purchase is
// received in full: earlier than expected, right on time, or late. Each one with the one thing to do about it.

const ICON = { EARLY: "★", ON_TIME: "✓", LATE: "!" } as const;

export async function EarlyArrivalNote({ spoId, dealId, lang, editable }: { spoId?: string; dealId?: string; lang: "ES" | "EN"; editable: boolean }) {
  const i = makeI18n(lang);
  const { t } = i;
  const all = await earlyArrivalsOpen(dealId ? { dealId } : {});
  const open = spoId ? all.filter((r) => r.id === spoId) : all;
  // On the purchase order, once it is handled, one quiet line keeps the fact.
  const closed = spoId && !open.length ? await db.supplierPO.findUnique({ where: { id: spoId }, select: { earlyDays: true, earlyAckAt: true, earlyAckByName: true, earlyAckHow: true } }) : null;
  const mailed = spoId && !open.length && closed?.earlyDays != null && !closed.earlyAckAt ? await db.outboundMail.findFirst({ where: { template: "EARLY", refKind: "SPO", refId: spoId, status: { in: ["SENT", "UNCERTAIN"] } }, orderBy: { sentAt: "desc" }, select: { sentAt: true, toAddr: true } }) : null;
  if (!open.length) {
    if (closed?.earlyDays == null) return null;
    const k = arrivalKind(closed.earlyDays);
    return (
      <p className="early-done" id="anticipada">
        <span className={`sig ${k === "LATE" ? "risk" : "ok"}`}>{arrivalTitle(closed.earlyDays, t, false)}</span>{" "}
        <span className="src">{mailed ? t(`Se le escribió al cliente el ${i.day(mailed.sentAt)} (${mailed.toAddr}).`, `The customer was written to on ${i.day(mailed.sentAt)} (${mailed.toAddr}).`) : closed.earlyAckHow === "SKIP" ? t(`${closed.earlyAckByName} marcó que no hacía falta avisar al cliente.`, `${closed.earlyAckByName} marked that the customer did not need to be told.`) : t(`${closed.earlyAckByName} le avisó al cliente el ${closed.earlyAckAt ? i.day(closed.earlyAckAt) : ""}.`, `${closed.earlyAckByName} told the customer on ${closed.earlyAckAt ? i.day(closed.earlyAckAt) : ""}.`)}</span>
      </p>
    );
  }
  return (
    <>
      {open.map((r) => {
        const k = arrivalKind(r.earlyDays);
        const customer = r.deal.account.name;
        const promisePast = !!r.deal.promisedDate && r.deal.promisedDate < today();
        const from = spoId ? "spo" : "deal";
        return (
          <section key={r.id} className={`early-note early-${k.toLowerCase().replace("_", "")}`} id={spoId ? "anticipada" : `anticipada-${r.id}`} role="status">
            <div className="early-h"><span className="early-ico" aria-hidden>{ICON[k]}</span><b>{arrivalTitle(r.earlyDays, t)}</b></div>
            <p>
              {t(`La compra `, `Purchase `)}{spoId ? <b className="mono">{r.code}</b> : <Link href={`/compras/${r.id}#anticipada`}><b className="mono">{r.code}</b></Link>}{t(` de ${r.supplier.name} se recibió completa el ${r.receivedAt ? i.day(r.receivedAt) : ""}; se esperaba el ${r.earlyExpected ? i.day(r.earlyExpected) : ""} (${basisText(r.earlyBasis, t)}).`, ` from ${r.supplier.name} was received in full on ${r.receivedAt ? i.day(r.receivedAt) : ""}; it was expected on ${r.earlyExpected ? i.day(r.earlyExpected) : ""} (${basisText(r.earlyBasis, t)}).`)}
              {r.deal.promisedDate ? (k === "LATE"
                ? (promisePast ? t(` La promesa a ${customer} era el ${i.day(r.deal.promisedDate)} y ya pasó.`, ` The promise to ${customer} was ${i.day(r.deal.promisedDate)} and has passed.`) : t(` La promesa a ${customer} es el ${i.day(r.deal.promisedDate)}: revisa si todavía se cumple.`, ` The promise to ${customer} is ${i.day(r.deal.promisedDate)}: check whether it still holds.`))
                : t(` La promesa a ${customer} es el ${i.day(r.deal.promisedDate)}.`, ` The promise to ${customer} is ${i.day(r.deal.promisedDate)}.`)) : ""}
            </p>
            {k === "EARLY" && <p><b>{t(`Es una buena noticia para ${customer}: cuéntasela.`, `This is good news for ${customer}: tell them.`)}</b> <span className="src">{t("El correo ya viene escrito; lo revisas y lo envías. No promete una fecha nueva de entrega: esa la confirmas tú.", "The email comes already written; you review it and send it. It does not promise a new delivery date: you confirm that yourself.")}</span></p>}
            {k === "ON_TIME" && <p><b>{t(`El proveedor cumplió. Puedes contarle a ${customer} que su pedido ya está con nosotros.`, `The supplier delivered as promised. You can tell ${customer} their order is already with us.`)}</b> <span className="src">{t("El correo ya viene escrito; lo revisas y lo envías.", "The email comes already written; you review it and send it.")}</span></p>}
            {k === "LATE" && <p><b>{t(`Si el atraso mueve la entrega a ${customer}, avísale antes de que pregunte.`, `If the delay moves the delivery to ${customer}, tell them before they ask.`)}</b> <span className="src">{t("«Avisar al cliente del retraso» abre el aviso de retraso de la Necesidad: la causa, la fecha nueva y el correo.", "“Tell the customer about the delay” opens the Need's delay notice: the cause, the new date and the email.")}</span></p>}
            <p className="src">{t(`SOLU ya lo anotó en la reputación de ${r.supplier.name}: `, `SOLU has already noted it in ${r.supplier.name}'s reputation: `)}<Link href={`/suppliers/${r.supplierId}#reputacion`}>{t("ver su reputación", "see its reputation")}</Link>{k === "LATE" && <> · <Link href={`/compras/${r.id}#reportar`}>{t("reportar algo más de este proveedor", "report something else about this supplier")}</Link></>}</p>
            {editable ? (
              <div className="early-acts">
                {k === "LATE"
                  ? <Link className="btn" href={`/deals/${r.deal.id}/retraso`}>{t("Avisar al cliente del retraso", "Tell the customer about the delay")}</Link>
                  : <Link className="btn" href={`/correo/nuevo?tpl=EARLY&id=${r.id}`}>{t("Avisar al cliente por correo", "Tell the customer by email")}</Link>}
                <form action={ackEarlyArrival.bind(null, r.id)}><input type="hidden" name="from" value={from} /><input type="hidden" name="how" value="TOLD" /><button type="submit" className="secondary">{t("Ya le avisé", "I already told them")}</button></form>
                <form action={ackEarlyArrival.bind(null, r.id)}><input type="hidden" name="from" value={from} /><input type="hidden" name="how" value="SKIP" /><button type="submit" className="secondary">{t("No hace falta avisar", "No need to tell them")}</button></form>
              </div>
            ) : <p className="src">{t("Le avisa quien maneja la compra, el responsable de la Necesidad o Dirección.", "Whoever handles the purchase, the owner of the Need, or management tells them.")}</p>}
          </section>
        );
      })}
    </>
  );
}
