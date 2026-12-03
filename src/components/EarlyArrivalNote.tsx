import Link from "next/link";
import { db } from "@/lib/db";
import { makeI18n } from "@/lib/i18n";
import { basisText, earlyArrivalsOpen } from "@/lib/early-arrival";
import { ackEarlyArrival } from "@/app/(app)/compras/rating-actions";

// "Llegó antes de lo esperado" (owner, 2026-12-03): the visible notice, on the purchase order and on the Need, with
// the one thing to do about it: tell the customer.

export async function EarlyArrivalNote({ spoId, dealId, lang, editable }: { spoId?: string; dealId?: string; lang: "ES" | "EN"; editable: boolean }) {
  const i = makeI18n(lang);
  const { t } = i;
  const all = await earlyArrivalsOpen(dealId ? { dealId } : {});
  const open = spoId ? all.filter((r) => r.id === spoId) : all;
  // On the purchase order, once it is handled, one quiet line keeps the fact.
  const closed = spoId && !open.length ? await db.supplierPO.findUnique({ where: { id: spoId }, select: { earlyDays: true, earlyAckAt: true, earlyAckByName: true, earlyAckHow: true } }) : null;
  const mailed = spoId && !open.length && closed?.earlyDays && !closed.earlyAckAt ? await db.outboundMail.findFirst({ where: { template: "EARLY", refKind: "SPO", refId: spoId, status: { in: ["SENT", "UNCERTAIN"] } }, orderBy: { sentAt: "desc" }, select: { sentAt: true, toAddr: true } }) : null;
  if (!open.length) {
    if (!closed?.earlyDays) return null;
    return (
      <p className="early-done" id="anticipada">
        <span className="sig ok">{t(`Llegó ${closed.earlyDays} día(s) antes de lo esperado`, `Arrived ${closed.earlyDays} day(s) earlier than expected`)}</span>{" "}
        <span className="src">{mailed ? t(`Se le escribió al cliente el ${i.day(mailed.sentAt)} (${mailed.toAddr}).`, `The customer was written to on ${i.day(mailed.sentAt)} (${mailed.toAddr}).`) : closed.earlyAckHow === "SKIP" ? t(`${closed.earlyAckByName} marcó que no hacía falta avisar al cliente.`, `${closed.earlyAckByName} marked that the customer did not need to be told.`) : t(`${closed.earlyAckByName} le avisó al cliente el ${closed.earlyAckAt ? i.day(closed.earlyAckAt) : ""}.`, `${closed.earlyAckByName} told the customer on ${closed.earlyAckAt ? i.day(closed.earlyAckAt) : ""}.`)}</span>
      </p>
    );
  }
  return (
    <>
      {open.map((r) => (
        <section key={r.id} className="early-note" id={spoId ? "anticipada" : `anticipada-${r.id}`} role="status">
          <div className="early-h"><span className="early-ico" aria-hidden>★</span><b>{t(`LLEGÓ ${r.earlyDays} DÍA${r.earlyDays === 1 ? "" : "S"} ANTES DE LO ESPERADO`, `ARRIVED ${r.earlyDays} DAY${r.earlyDays === 1 ? "" : "S"} EARLIER THAN EXPECTED`)}</b></div>
          <p>
            {t(`La compra `, `Purchase `)}{spoId ? <b className="mono">{r.code}</b> : <Link href={`/compras/${r.id}#anticipada`}><b className="mono">{r.code}</b></Link>}{t(` de ${r.supplier.name} se recibió completa el ${r.receivedAt ? i.day(r.receivedAt) : ""}; se esperaba el ${r.earlyExpected ? i.day(r.earlyExpected) : ""} (${basisText(r.earlyBasis, t)}).`, ` from ${r.supplier.name} was received in full on ${r.receivedAt ? i.day(r.receivedAt) : ""}; it was expected on ${r.earlyExpected ? i.day(r.earlyExpected) : ""} (${basisText(r.earlyBasis, t)}).`)}
            {r.deal.promisedDate ? t(` La promesa a ${r.deal.account.name} es el ${i.day(r.deal.promisedDate)}.`, ` The promise to ${r.deal.account.name} is ${i.day(r.deal.promisedDate)}.`) : ""}
          </p>
          <p><b>{t(`Es una buena noticia para ${r.deal.account.name}: cuéntasela.`, `This is good news for ${r.deal.account.name}: tell them.`)}</b> <span className="src">{t("El correo ya viene escrito; lo revisas y lo envías. No promete una fecha nueva de entrega: esa la confirmas tú.", "The email comes already written; you review it and send it. It does not promise a new delivery date: you confirm that yourself.")}</span></p>
          {editable ? (
            <div className="early-acts">
              <Link className="btn" href={`/correo/nuevo?tpl=EARLY&id=${r.id}`}>{t("Avisar al cliente por correo", "Tell the customer by email")}</Link>
              <form action={ackEarlyArrival.bind(null, r.id)}><input type="hidden" name="from" value={spoId ? "spo" : "deal"} /><input type="hidden" name="how" value="TOLD" /><button type="submit" className="secondary">{t("Ya le avisé", "I already told them")}</button></form>
              <form action={ackEarlyArrival.bind(null, r.id)}><input type="hidden" name="from" value={spoId ? "spo" : "deal"} /><input type="hidden" name="how" value="SKIP" /><button type="submit" className="secondary">{t("No hace falta avisar", "No need to tell them")}</button></form>
            </div>
          ) : <p className="src">{t("Le avisa quien maneja la compra, el responsable de la Necesidad o Dirección.", "Whoever handles the purchase, the owner of the Need, or management tells them.")}</p>}
        </section>
      ))}
    </>
  );
}
