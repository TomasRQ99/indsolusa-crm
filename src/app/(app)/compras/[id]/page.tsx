import { MarkNeed } from "@/components/WorkingNeed";
import Link from "next/link";
import { GuideWhy } from "@/components/GuideWhy";
import { OpenOnLand } from "@/components/OpenOnLand";
import { readinessForSpo } from "@/lib/pr";
import { SpoBuying } from "@/components/SpoBuying";
import { SpoCommitments } from "@/components/SpoCommitments";
import { SpoFreight } from "@/components/SpoFreight";
import { SpoReceipt } from "@/components/SpoReceipt";
import { SpoRating } from "@/components/SpoRating";
import { EarlyArrivalNote } from "@/components/EarlyArrivalNote";
import { SagrilaftNote } from "@/components/Sagrilaft";
import { fullReadiness } from "@/lib/pr-auth";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canEditOps } from "@/lib/permissions";
import { makeI18n } from "@/lib/i18n";
import { dayInput } from "@/lib/domain";
import { paymentStateLabel } from "@/lib/labels";
import { buildSpo, spoInclude } from "@/lib/purchasing";
import { Popovers } from "@/components/Popovers";
import { newVersion, releaseSpo, requestPayment, saveDraft, discardDraftSpo } from "../actions";
import { lineAmount } from "@/lib/money";

export default async function SupplierPoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const { id } = await params;
  const sp = await searchParams;
  const spo = await db.supplierPO.findUnique({ where: { id }, include: spoInclude });
  if (!spo) notFound();
  const B = buildSpo(spo, i);
  const prBase = await readinessForSpo(spo.id);
  const prFull = prBase ? await fullReadiness(prBase.pr) : null;
  const prRead = prBase && prFull ? { pr: prBase.pr, readiness: prFull.readiness } : null;
  // An authorization that is waiting: who asked, and the people in SOLU who can decide it (never the one who asked).
  const prWait = prFull?.last?.status === "REQUESTED" ? prFull.last : null;
  const prDeciders = prWait ? await db.user.findMany({ where: { active: true, OR: [{ id: { not: prWait.requestedById }, role: { in: [...new Set([...prFull!.policy.value.level2Roles, ...(prWait.level === 1 ? prFull!.policy.value.level1Roles : [])])] as never } }, { id: prWait.requestedById, role: "GERENCIA" }] }, orderBy: { name: "asc" }, select: { name: true } }) : [];
  const prMine = !!prWait && prWait.requestedById === user.id && user.role === "GERENCIA";
  const prNeedsAsk = !!prFull && prFull.auth.reasons.length > 0 && !prFull.covered && !prWait;
  // Same rule as the release command: an open point on the requirement stops the release, so the list must show it.
  const prOpen = !spo.releasedAt && prRead?.readiness.result === "NEEDS_RESOLUTION";
  const d = spo.deal;
  const s = spo.supplier;
  const editable = canEditOps(user, d.ownerId);
  const cur = spo.currency;
  const m = (v: number | string | { toString(): string }) => `${cur} ${i.n2(v)}`;
  const acct = d.account.name.replace(/ \(ejemplo\)$/, "");
  const history = (spo.history as { version: number; amount: number; reason: string; releasedAt: string }[] | null) ?? [];

  const okMsg: Record<string, string> = {
    "ya-existe": t("Esta Necesidad ya tenía esta orden al proveedor: SOLU la abrió en lugar de crear otra.", "This Need already had this supplier order: SOLU opened it instead of creating another one."),
    correo: t("Correo enviado al proveedor desde la cuenta de la empresa.", "Email sent to the supplier from the company account."),
    preparada: t("Supplier PO preparada desde la cotización y el requerimiento de compra. Revisa y libera.", "Supplier PO prepared from the quote and the purchase requirement. Review and release."),
    guardada: t("Borrador actualizado.", "Draft updated."),
    liberada: t("Supplier PO liberada. Sus términos ya no se editan; los pagos siguen sus hitos.", "Supplier PO released. Its terms are no longer edited; payments follow its milestones."),
    "ya-liberada": t("Ya estaba liberada; no se repitió.", "It was already released; nothing repeated."),
    version: t("Nueva versión en preparación. La anterior queda en el historial.", "New version in preparation. The previous one stays in the history."),
    // Every action on this page answers: without it the person cannot tell whether it was saved (trial of 2026-11-18).
    calificado: t("Calificación del proveedor guardada. Se ve al elegir proveedor en Localizar repuestos y en su página.", "Supplier rating saved. It shows when choosing a supplier in Find parts and on its page."),
    hecho: t("Registrado en los hechos de la orden.", "Recorded in the order's facts."),
    guardado: t("Guardado.", "Saved."),
    "conf-coincide": t("Confirmación registrada: coincide con la orden.", "Confirmation recorded: it matches the order."),
    "conf-diferencias": t("Confirmación registrada. Hay diferencias con la orden: revísalas en «CONFIRMACIÓN DEL PROVEEDOR» y escribe cómo se resuelven.", "Confirmation recorded. There are differences with the order: review them under “SUPPLIER CONFIRMATION” and write how they are resolved."),
    "conf-resuelta": t("Diferencias resueltas y anotadas.", "Differences resolved and noted."),
    ahorro: t("Ahorro registrado con su evidencia.", "Saving recorded with its evidence."),
    tipo: t("Hitos creados para este tipo de pedido. Escribe en cada uno la fecha que dio el proveedor.", "Milestones created for this kind of order. Type on each one the date the supplier gave."),
    compromiso: t("Fecha del hito guardada.", "Milestone date saved."),
    ocurrio: t("Hito marcado como ocurrido, con su evidencia.", "Milestone marked as done, with its evidence."),
    flete: t("Datos del flete guardados. La etiqueta del bloque FLETE dice qué falta.", "Freight data saved. The FREIGHT block's label says what is missing."),
    "flete-opcion": t("Opción de transporte agregada.", "Transport option added."),
    "flete-elegida": t("Opción de transporte elegida.", "Transport option chosen."),
    recibido: t("Recepción registrada. Las unidades ya están en el inventario de esa bodega.", "Receipt recorded. The units are now in that warehouse's stock."),
    lote: t("Lote guardado.", "Lot saved."),
    anticipada: t("Listo: el aviso de llegada quedó cerrado y anotado en la Necesidad.", "Done: the arrival notice is closed and noted on the Need."),
  };
  const errMsg: Record<string, string> = {
    precondicion: t("No se liberó: hay condiciones sin cumplir.", "Not released: conditions are not met."),
    borrador: t("Primero libera la orden.", "Release the order first."), como: t("Escribe cómo se envió.", "Write how it was sent."), "sin-enviar": t("Primero marca la orden como enviada.", "Mark the order as sent first."),
    fuente: t("Escribe de dónde sale la confirmación.", "Write where the confirmation comes from."), resolucion: t("Escribe cómo se resuelven las diferencias.", "Write how the differences are resolved."),
    cotizacion: t("Indica el valor de la primera cotización.", "Give the first quote amount."),
    tipo: t("Elige el tipo de pedido.", "Choose the kind of order."),
    "rec-borrador": t("Primero libera la orden.", "Release the order first."), "rec-lugar": t("Elige dónde se recibe.", "Choose where it is received."), "rec-nada": t("Indica cuántas unidades llegaron.", "Give how many units arrived."),
    "cal-vacia": t("Para guardar la calificación marca al menos un punto del 1 al 5.", "To save the rating, mark at least one point from 1 to 5."),
    "cal-sin-recibir": t("El proveedor se califica cuando llegan los productos: registra primero la recepción.", "The supplier is rated once the products arrive: record the receipt first."),
    "rec-nota": t("Algo no está bien en una línea: escribe qué se vio.", "Something is off on a line: write what was seen."),
    "flete-primero": t("Primero guarda los datos del flete.", "Save the freight data first."), "flete-desglose": t("Revisa el desglose: hace falta la tarifa, los valores no pueden ser negativos y el descuento va de 0 a 100 %.", "Check the breakdown: the tariff is needed, values can't be negative and the discount is 0 to 100 %."), "flete-total": t("El total escrito no coincide con la suma del desglose. Deja el total vacío o corrige las partes.", "The total typed doesn't match the sum of the breakdown. Leave the total empty or fix the parts."), "flete-opcion": t("Una opción necesita transportador, costo y de dónde sale la tarifa.", "An option needs a carrier, a cost and where the rate comes from."),
    "flete-motivo": t("Esa opción no es la más barata o no protege la promesa: escribe por qué se elige.", "That option isn't the cheapest or doesn't protect the promise: write why it is chosen."), compromiso: t("Un compromiso necesita su fecha y de dónde sale.", "A commitment needs its date and where it comes from."),
    evidencia: t("Escribe la evidencia de que ocurrió.", "Write the evidence that it happened."), ocurrido: t("Ese hito ya ocurrió.", "That milestone already happened."),
    ahorro: t("Un ahorro necesita tipo, valor final, base y evidencia.", "A saving needs a kind, final amount, baseline and evidence."),
    "ahorro-monto": t("No hay ahorro: el valor final no es menor que la base, o lo que pasó al cliente supera el ahorro.", "There is no saving: the final amount isn't below the baseline, or what was passed to the customer exceeds the saving."),
    requerimiento: t("No se liberó: el requerimiento de compra tiene algo por resolver (por ejemplo, la autorización de una compra a un proveedor nuevo). Ábrelo desde la lista LISTA PARA LIBERAR: ahí dice qué falta.", "Not released: the purchase requirement has open points (for example, a pending authorization)."),
    liberada: t("Está liberada: para cambiarla crea una nueva versión.", "It's released: to change it create a new version."),
    "descartar-liberada": t("Una orden liberada no se descarta: para cambiarla crea una nueva versión.", "A released order is not discarded: to change it create a new version."),
    "descartar-motivo": t("Para descartar el borrador, escribe por qué.", "To discard the draft, write why."),
    "descartar-usada": t("No se puede descartar: esta orden ya tiene un pago, un envío o una recepción.", "It cannot be discarded: this order already has a payment, a shipment or a receipt."),
    "no-liberada": t("Primero se libera la Supplier PO; después se pide el pago.", "Release the supplier PO first; then request payment."),
    motivo: t("Escribe por qué cambia.", "Write why it changes."),
  };

  const QA = ({ label, children, wide, right }: { label: React.ReactNode; children: React.ReactNode; wide?: boolean; right?: boolean }) => (
    <details className="qa"><summary className="qa-btn">{label}</summary><div className={`qa-pop${wide ? " wide" : ""}${right ? " right" : ""}`}>{children}</div></details>
  );
  const stage = (st: string) => {
    const order = ["REQUIRED", "VERIFY", "APPROVE", "EXECUTE", "SENT", "UNCERTAIN", "DONE"];
    const n = order.indexOf(st);
    const steps = [
      { k: t("Requerido", "Required"), done: true },
      { k: t("Solicitado", "Requested"), done: n >= 1 },
      { k: t("Aprobado", "Approved"), done: n >= 3 },
      { k: t("Enviado al banco", "Sent to bank"), done: n >= 4, warn: st === "UNCERTAIN" },
      { k: t("Pagado (confirmado)", "Paid (confirmed)"), done: n === 6 },
    ];
    return <ol className="pay-steps">{steps.map((x, k) => <li key={k} className={`${x.done ? "done" : ""}${x.warn ? " warn" : ""}`}>{x.k}</li>)}</ol>;
  };

  return (
    <div className="jw qv spo">
      <OpenOnLand />
      {sp.ok && okMsg[sp.ok] && <div className="note okn">{okMsg[sp.ok]}</div>}
      <EarlyArrivalNote spoId={spo.id} lang={i.es ? "ES" : "EN"} editable={editable} />
      <SagrilaftNote supplierId={spo.supplierId} t={t} />
      {sp.err && errMsg[sp.err] && <div className="note risk">{errMsg[sp.err]}</div>}

      <header className="jh">
        <div className="jh-top">
          <p className="crumb k"><MarkNeed id={d.id} label={d.code ?? ""} /><Link href={`/deals/${d.id}?tab=execute`}>{d.code ?? t("Necesidad", "Need")}</Link> · <Link href={`/accounts/${d.account.id}`}>{d.account.name}</Link></p>
          <span className="jid">{spo.code} · v{spo.version}</span>
          <span className="grow" />
          {B.released && !spo.shippedAt && <Link className="btn secondary" href={`/correo/nuevo?tpl=DELIVERY&id=${spo.id}`}>{t("Pedir fecha de despacho", "Ask for ship date")}</Link>}
        </div>
        <div className="jh-title">
          <h1>Supplier PO · {s.name}</h1>
          {B.released ? <span className="sig ok">{t(`Liberada v${spo.version} · ${i.day(spo.releasedAt)}`, `Released v${spo.version} · ${i.day(spo.releasedAt)}`)}</span> : <span className="sig dash">{t(`Borrador v${spo.version}`, `Draft v${spo.version}`)}</span>}
        </div>
        <p className="jh-sub">{m(B.total)} · {spo.terms ?? s.paymentTerms ?? "—"}{spo.proformaRef ? ` · ${spo.proformaRef}` : ""}</p>
        {prRead && <p className="small">{t("Requerimiento", "Requirement")} <Link href={`/compras/requerimientos/${prRead.pr.id}`}>{prRead.pr.code}</Link> · <span className={`sig ${prRead.readiness.result === "NEEDS_RESOLUTION" ? "attn" : "ok"}`}>{prRead.readiness.result === "NEEDS_RESOLUTION" ? t("Falta resolver", "Needs resolution") : prRead.readiness.result === "READY_WITH_APPROVED_EXCEPTION" ? t("Listo, con autorización", "Ready, with authorization") : t("Listo para comprar", "Ready to purchase")}</span>{prRead.readiness.blockers[0] && <span className="muted"> · {t(prRead.readiness.blockers[0].blocker.es, prRead.readiness.blockers[0].blocker.en)}</span>}</p>}
      </header>

      {/* Why this money must move */}
      <section className="spo-why">
        <div><span className="k">{t("Necesidad", "Need")}</span><b><Link href={`/deals/${d.id}`}>{d.code}</Link> · {d.title}</b><span className="src">{acct}{d.customerPo ? ` · OC ${d.customerPo}` : ""}</span></div>
        <div><span className="k">{t("Se compra", "Buying")}</span><b>{spo.lines.map((l) => `${l.qty} × ${l.code ?? l.description}`).join(" · ")}</b><span className="src">{t("a", "from")} {s.name}</span></div>
        <div className="prom"><span className="k">{t("Promesa que protege", "Promise it protects")}</span><b>{d.promiseText ?? "—"}</b><span className="mono">{i.dateShort(d.promisedDate)}</span>{B.pr.atDestinationBy && <span className="src">{B.pr.clearance ? t(`Debe estar en destino el ${i.day(B.pr.atDestinationBy)} (+${B.pr.clearance} aduana +1 entrega)`, `Must be at destination by ${i.day(B.pr.atDestinationBy)} (+${B.pr.clearance} customs +1 delivery)`) : t(`Debe estar en destino el ${i.day(B.pr.atDestinationBy)} (proveedor nacional: +1 entrega)`, `Must be at destination by ${i.day(B.pr.atDestinationBy)} (domestic supplier: +1 delivery)`)}</span>}</div>
      </section>

      <div className="jbody">
        <div className="jmain">
          {/* Purchase Requirement */}
          <section className="jblock" id="requerimiento">
            <div className="jbh"><b>{t("REQUERIMIENTO DE COMPRA", "PURCHASE REQUIREMENT")}</b><span className="grow" /><span className="src">{t("Derivado de la Necesidad; nadie lo digita", "Derived from the Need; nobody types it")}</span></div>
            <dl className="qv-dl">
              <dt>{t("Qué", "What")}</dt><dd>{B.pr.lines.map((l, k) => <span key={k} className="block">{l.qty} × <span className="mono">{l.code ?? ""}</span> {l.description}</span>)}</dd>
              <dt>{t("Base de suministro", "Supply basis")}</dt><dd>{B.pr.supply ?? "—"}{B.pr.supplyAlt && <span className="src block">{t("Alternativa", "Alternative")}: {B.pr.supplyAlt}</span>}</dd>
              <dt>{t("Costo cotizado", "Quoted cost")}</dt><dd className="mono">{B.pr.targetCost != null ? `${B.pr.currency} ${i.n2(B.pr.targetCost)}` : "—"}{B.pr.costSource && <span className="src block">{B.pr.costSource}{B.pr.quote ? ` · Quote ${B.pr.quote.number}${B.pr.quote.rev ? ` Rev. ${B.pr.quote.rev}` : ""}` : ""}</span>}</dd>
              <dt>{t("En destino a más tardar", "At destination by")}</dt><dd>{i.date(B.pr.atDestinationBy)}</dd>
            </dl>
          </section>

          {/* Supplier PO document */}
          <section className="jblock" id="orden">
            <div className="jbh"><b>SUPPLIER PO</b><span>v{spo.version}</span><span className="grow" />
              {editable && B.released && (
                <QA label={t("Crear nueva versión", "Create new version")} wide right>
                  <form action={newVersion.bind(null, spo.id)} className="qa-form">
                    <p className="src">{t("Los términos liberados no se editan. La versión actual queda en el historial y la nueva debe liberarse otra vez.", "Released terms are not edited. The current version stays in the history and the new one must be released again.")}</p>
                    <label>{t("¿Por qué cambia?", "Why does it change?")}<input name="reason" required maxLength={300} /></label>
                    <button type="submit" className="secondary">{t("Crear versión", "Create version")} {spo.version + 1}</button>
                  </form>
                </QA>
              )}
            </div>
            <form action={saveDraft.bind(null, spo.id)} id="spo-draft">
              <div className="tscroll">
                <table>
                  <thead><tr><th>{t("Cant.", "Qty")}</th><th>{t("Código", "Code")}</th><th>{t("Descripción", "Description")}</th><th className="n">{t("Costo unit.", "Unit cost")}</th><th className="n">Total</th></tr></thead>
                  <tbody>
                    {spo.lines.map((l, n) => (
                      <tr key={l.id}>
                        <td className="val">{l.qty}</td><td className="mono small">{l.code ?? "—"}</td><td>{l.description}</td>
                        <td className="n val">{!B.released && editable ? <input name={`cost_${n}`} type="number" step="0.01" min="0" defaultValue={Number(l.unitCost)} style={{ width: 110, textAlign: "right" }} aria-label={t("Costo unitario", "Unit cost")} /> : i.n2(l.unitCost)}</td>
                        <td className="n val">{i.n2(lineAmount(l.qty, l.unitCost))}</td>
                      </tr>
                    ))}
                    <tr className="tot"><td colSpan={4}><b>Total</b></td><td className="n val"><b>{m(B.total)}</b></td></tr>
                  </tbody>
                </table>
              </div>
              <dl className="qv-dl" style={{ marginTop: 12 }}>
                <dt>{t("Despacho pedido", "Requested dispatch")}</dt>
                <dd>{!B.released && editable ? <input name="shipBy" type="date" defaultValue={dayInput(spo.shipBy)} /> : i.date(spo.shipBy)}{s.transitDays != null && <span className="src block">{t(`Tránsito ${s.transitDays} días → llega ${i.day(B.arrival)}`, `Transit ${s.transitDays} days → arrives ${i.day(B.arrival)}`)}</span>}</dd>
                <dt>{t("Términos", "Terms")}</dt><dd>{spo.terms ?? s.paymentTerms ?? "—"}</dd>
                <dt>{t("Documento del proveedor", "Supplier document")}</dt><dd>{!B.released && editable ? <input name="proformaRef" defaultValue={spo.proformaRef ?? ""} maxLength={120} /> : spo.proformaRef ?? "—"}</dd>
                {(!B.released || spo.costNote) && <><dt>{t("Nota de costo", "Cost note")}</dt><dd>{!B.released && editable ? <input name="costNote" defaultValue={spo.costNote ?? ""} maxLength={300} placeholder={t("Solo si el costo difiere de la cotización", "Only if cost differs from the quote")} /> : spo.costNote}</dd></>}
              </dl>
              {!B.released && editable && <button type="submit" className="secondary" style={{ marginTop: 10 }}>{t("Guardar borrador", "Save draft")}</button>}
            </form>
            {history.length > 0 && (
              <details style={{ marginTop: 10 }}>
                <summary className="small">{t("Versiones anteriores", "Previous versions")} ({history.length})</summary>
                <ul className="plain">{history.map((h) => <li key={h.version}>v{h.version} · {m(h.amount)} · {h.reason}</li>)}</ul>
              </details>
            )}
          </section>

          {/* Payment plan */}
          <section className="jblock" id="plan-pago">
            <div className="jbh"><b>{t("PLAN DE PAGO", "PAYMENT PLAN")}</b><span className="grow" /><span className="src">{t("Pagado (confirmado)", "Paid (confirmed)")} {m(B.paidTotal)} / {m(B.total)}</span></div>
            <div className="pay-plan">
              {B.plan.map(({ r, live, st, late }) => {
                const lab = st === "REQUIRED" ? null : paymentStateLabel(i, st);
                return (
                  <div key={r.id} className={`pay-ms${st === "DONE" ? " paid" : ""}${st === "VERIFY" || st === "UNCERTAIN" ? " stop" : ""}`}>
                    <div className="h">
                      <b>{r.label}</b><span className="mono">{m(r.amount)}</span><span className="src">{r.percent} %</span><span className="grow" />
                      {lab ? <span className={`sig ${lab.cls}`}>{lab.text}</span> : <span className="sig wait">{t("Requerido · sin solicitud", "Required · no request")}</span>}
                    </div>
                    <p className="src">{r.trigger}{r.dueBy ? ` · ${t("pagar a más tardar", "pay by")} ${i.dateShort(r.dueBy)}` : ""}{late && <span className="risk-t"> · {t("vencido", "overdue")}</span>}</p>
                    {stage(st)}
                    <div className="qa-bar">
                      {live ? <Link className="qa-btn" href={`/administracion/pagos-proveedores/${live.id}`}>{t("Abrir en Tesorería", "Open in Treasury")}</Link>
                        : editable && B.released ? (
                          <form action={requestPayment.bind(null, r.id)} className="qa-row">
                            {cur !== "USD" && <input name="amountUsd" type="number" step="0.01" min="0" placeholder="≈ USD" aria-label="≈ USD" style={{ width: 110 }} />}
                            <button type="submit" className="qa-btn">{t("Solicitar este pago", "Request this payment")}</button>
                            <details className="qa">
                              <summary className="qa-btn">{t("¿La instrucción trae otro banco?", "Instruction shows another bank?")}</summary>
                              <div className="qa-pop wide">
                                <p className="src">{t("Cópialo tal como viene. SOLU lo comparará con el perfil verificado y detendrá el pago si difiere.", "Copy it exactly as written. SOLU will compare it with the verified profile and stop the payment if it differs.")}</p>
                                <label>{t("Beneficiario", "Beneficiary")}<input name="docBeneficiary" /></label>
                                <label>{t("Banco", "Bank")}<input name="docBankName" /></label>
                                <label>{t("Cuenta / IBAN", "Account / IBAN")}<input name="docAccount" /></label>
                                <label>SWIFT<input name="docSwift" /></label>
                                <label>{t("Documento de origen", "Source document")}<input name="docSource" placeholder={spo.proformaRef ?? ""} /></label>
                                <button type="submit" name="otherBank" value="1">{t("Solicitar con estos datos", "Request with this data")}</button>
                              </div>
                            </details>
                          </form>
                        ) : <span className="src">{B.released ? "" : t("Se solicita después de liberar", "Requested after release")}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="src" style={{ marginTop: 8 }}>{t("Aprobado no es pagado y enviado al banco tampoco: solo cuenta como pagado cuando el banco o el proveedor lo confirma.", "Approved isn't paid, and neither is sent to the bank: it only counts as paid once the bank or supplier confirms it.")}</p>
          </section>
          <SpoBuying spoId={spo.id} lang={i.es ? "ES" : "EN"} editable={editable} />
          <SpoCommitments spoId={spo.id} lang={i.es ? "ES" : "EN"} editable={editable} />
          <SpoFreight spoId={spo.id} lang={i.es ? "ES" : "EN"} editable={editable} />
          <SpoReceipt spoId={spo.id} lang={i.es ? "ES" : "EN"} editable={editable} />
          <SpoRating spoId={spo.id} lang={i.es ? "ES" : "EN"} editable={editable} />
        </div>

        <aside className="jrail">
          <div>
            <div className="jbh"><b>{t("LISTA PARA LIBERAR", "RELEASE READINESS")}</b><span className="grow" />{B.released ? <span className="sig ok">{t("Liberada", "Released")}</span> : B.blocking.length + (prOpen ? 1 : 0) ? <span className="sig attn">{t(`${B.blocking.length + (prOpen ? 1 : 0)} pendiente(s)`, `${B.blocking.length + (prOpen ? 1 : 0)} open`)}</span> : <span className="sig ok">{t("Lista", "Ready")}</span>}</div>
            <ul className="qv-checks">
              {B.ready.map((c, k) => (
                <li key={k} className={c.ok ? "ok" : c.info ? "no info" : "no"}><span className="ic" aria-hidden>{c.ok ? "✓" : c.info ? "i" : "!"}</span><span>{c.href ? <a className="chk-a" href={c.href} title={t("Ir a donde se resuelve", "Go to where it is resolved")}>{c.text} <span aria-hidden>→</span></a> : c.text}{!c.ok && c.fix && <span className="src block">{c.fix}</span>}</span></li>
              ))}
              {prOpen && prRead && (() => {
                const prHref = `/compras/requerimientos/${prRead.pr.id}`;
                const authAt = prWait || prNeedsAsk ? "#autorizacion" : "#lectura";
                return (
                  <>
                    {prWait && (
                      <li className="no"><span className="ic" aria-hidden>!</span><span><a className="chk-a" href={`${prHref}#autorizacion`}>{prMine ? t("Falta: autorizar esta compra", "Missing: authorize this purchase") : t("Falta: que se autorice esta compra", "Missing: this purchase must be authorized")} <span aria-hidden>→</span></a>
                        <span className="src block">{prMine ? t("La pediste tú y, como Gerencia, la puedes autorizar: haz clic en esta línea y, en el bloque AUTORIZACIÓN DE LA COMPRA, en «Autorizar». Después vuelve aquí a liberar la orden.", "You requested it and, as Management, you can authorize it: click this line and, in the PURCHASE AUTHORIZATION block, click “Approve”. Then come back here to release the order.") : t(`La pidió ${prWait.requestedByName} el ${i.day(prWait.requestedAt)}. Quien la pide no puede autorizarla, salvo Gerencia.`, `Requested by ${prWait.requestedByName} on ${i.day(prWait.requestedAt)}. Whoever requests it cannot authorize it, except Management.`)}</span>
                        <span className="src block">{prMine ? null : prDeciders.length > 0
                          ? t(`La puede autorizar: ${prDeciders.map((u) => u.name).join(", ")}. Esa persona entra a SOLU con su usuario, abre este enlace y hace clic en «Autorizar».`, `It can be authorized by: ${prDeciders.map((u) => u.name).join(", ")}. That person signs in to SOLU, opens this link and clicks “Approve”.`)
                          : <b className="risk-t">{t(`Hoy no hay en SOLU otra persona que pueda autorizarla. Hace falta un segundo usuario de ${prWait.level === 2 ? "Gerencia" : "Finanzas, Administración o Gerencia"} (se crea en EQUIPO).`, `Today there is nobody else in SOLU who can authorize it. A second user is needed: ${prWait.level === 2 ? "Management" : "Finance, Administration or Management"} (created under TEAM).`)}</b>}</span>
                      </span></li>
                    )}
                    {prNeedsAsk && (
                      <li className="no"><span className="ic" aria-hidden>!</span><span><a className="chk-a" href={`${prHref}#autorizacion`}>{t("Falta: pedir la autorización de esta compra", "Missing: request the authorization of this purchase")} <span aria-hidden>→</span></a>
                        <span className="src block">{t("No es una compra de rutina (por ejemplo, primera compra a un proveedor nuevo). En el requerimiento, bloque AUTORIZACIÓN DE LA COMPRA → «Pedir autorización».", "It is not a routine purchase (for example, a first purchase from a new supplier). On the requirement, block PURCHASE AUTHORIZATION → “Request authorization”.")} {user.role === "GERENCIA" ? t("Como Gerencia, después de pedirla la puedes autorizar tú en ese mismo bloque («Autorizar») y volver aquí a liberar la orden.", "As Management, after requesting it you can authorize it yourself in that same block (“Approve”) and come back here to release the order.") : t("La decide otra persona.", "Someone else decides it.")}</span>
                      </span></li>
                    )}
                    {!prWait && !prNeedsAsk && prRead.readiness.blockers.map((bl) => (
                      <li key={bl.key} className="no"><span className="ic" aria-hidden>!</span><span><a className="chk-a" href={`${prHref}${authAt}`}>{t(`Falta: ${bl.blocker.es}`, `Missing: ${bl.blocker.en}`)} <span aria-hidden>→</span></a>
                        <span className="src block">{t(bl.path.es, bl.path.en)} · {t(bl.owner.es, bl.owner.en)}</span>
                      </span></li>
                    ))}
                  </>
                );
              })()}
            </ul>
            {!B.released && editable && (
              <form action={releaseSpo.bind(null, spo.id)} style={{ marginTop: 12 }}>
                <button type="submit" className="wide" disabled={B.blocking.length > 0 || prOpen}>{t("Liberar Supplier PO", "Release Supplier PO")} v{spo.version}</button>
                <span className="src block" style={{ marginTop: 6 }}>{t("Al liberarla, sus términos quedan fijos y los hitos de pago se pueden solicitar.", "Once released, its terms are fixed and payment milestones can be requested.")}</span>
              </form>
            )}
            {!B.released && editable && (
              <details className="scp-add" style={{ marginTop: 10 }} id="descartar"><summary className="link small">{t("¿Es un duplicado o no se va a usar? Descartar este borrador", "A duplicate, or not going to be used? Discard this draft")}</summary>
                <form action={discardDraftSpo.bind(null, spo.id)} className="qa-form" style={{ marginTop: 6 }}>
                  <label>{t("Por qué se descarta", "Why it is discarded")}<input name="reason" required maxLength={300} placeholder={t("Ej.: se creó dos veces por error", "E.g.: it was created twice by mistake")} /></label>
                  <button type="submit" className="secondary">{t("Descartar este borrador", "Discard this draft")}</button>
                  <span className="src block">{t("Se borra solo este borrador (nunca una orden liberada) y queda anotado en la Necesidad. Mientras exista, la Necesidad espera que también se libere y se confirme.", "Only this draft is deleted (never a released order) and it is noted on the Need. While it exists, the Need waits for it to be released and confirmed too.")}</span>
                </form>
              </details>
            )}
            {!B.released && ["Solicitar este pago", "Crear versión"].map((b) => <GuideWhy key={b} button={b}>{t(`«${b}» aparece después de liberar la orden. Primero deja la lista LISTA PARA LIBERAR sin pendientes y haz clic en «Liberar Supplier PO».`, `“${b}” shows after the order is released. First leave the RELEASE READINESS list with nothing open and click “Release Supplier PO”.`)}</GuideWhy>)}
            {B.released && ["Guardar borrador", "Liberar Supplier PO"].map((b) => <GuideWhy key={b} button={b}>{t(`«${b}» ya no aparece: esta orden ya está liberada. Los cambios se hacen con «Crear nueva versión», y los pagos se piden en PLAN DE PAGO.`, `“${b}” is no longer shown: this order is already released. Changes are made with “Create new version”, and payments are requested under PAYMENT PLAN.`)}</GuideWhy>)}
            {B.released && <p className="small" style={{ marginTop: 10 }}>{t("Liberada por", "Released by")} <b>{spo.releasedByName ?? "—"}</b> · {i.date(spo.releasedAt)}</p>}
          </div>
          <div>
            <div className="jbh"><b>{t("PROVEEDOR", "SUPPLIER")}</b></div>
            <dl className="qv-dl tight">
              <dt>{t("Banco", "Bank")}</dt><dd>{s.bankVerifiedAt ? <span className="ok-t">✓ {t("Perfil verificado", "Verified profile")} · {i.day(s.bankVerifiedAt)}</span> : <span className="attn-t">{t("Sin verificar", "Not verified")}</span>}</dd>
              <dt>{t("Teléfono", "Phone")}</dt><dd className="mono">{s.phone ?? "—"}</dd>
              <dt>{t("Términos", "Terms")}</dt><dd>{s.paymentTerms ?? "—"}</dd>
            </dl>
          </div>
        </aside>
      </div>
      <Popovers />
    </div>
  );
}
