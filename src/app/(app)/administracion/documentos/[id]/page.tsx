import { MarkNeed } from "@/components/WorkingNeed";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { db } from "@/lib/db";
import { dayInput, today } from "@/lib/domain";
import { canPrepareDocs } from "@/lib/permissions";
import { sellerOf } from "@/lib/sellers";
import { fullAddress, shipPlace } from "@/lib/customer-fields";
import { linesTotal } from "@/lib/money";
import { ShrinkFileInput } from "@/components/ShrinkFileInput";
import { DocFiles, DocFlash } from "@/components/DocRequests";
import { DOC_KINDS, DOC_MAX_OTHER, DOC_STATES, MISSING, afterAction, docState, missingDocs, wantsOf, type DocKind } from "@/lib/doc-request";
import { canAskDocs, docInclude, factsOf, linesOf } from "@/lib/doc-requests";
import { addInvoice, answerQuestion, cancelRequest, createSoluInvoice, removeFile, returnRequest, saveDocs, takeRequest } from "../actions";

// One request: what was asked, the customer's details the document needs, and the place for the numbers and files.

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";

export default async function DocumentRequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ docs?: string }> }) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const lang = i.es ? "ES" : "EN";
  const { id } = await params;
  const sp = await searchParams;
  const r = await db.docRequest.findUnique({ where: { id }, include: docInclude });
  if (!r) notFound();
  const [d, seller] = await Promise.all([
    db.deal.findUniqueOrThrow({ where: { id: r.dealId }, select: { customerPo: true, items: { select: { id: true, unitPrice: true } }, account: true, contact: { select: { firstName: true, lastName: true, phone: true } }, dispatches: { where: { supersededAt: null }, orderBy: { version: "desc" }, take: 1, select: { destination: true, contactName: true, contactPhone: true, documents: true } } } }),
    sellerOf(r.deal.sellerKey),
  ]);
  const here = `/administracion/documentos/${r.id}`;
  const a = d.account, ins = d.dispatches[0] ?? null, f = factsOf(r);
  const S = DOC_STATES[docState(r.state)], w = wantsOf(r), lines = linesOf(r);
  const prep = canPrepareDocs(user), ask = canAskDocs(user, r);
  const solu = seller.invoiceMode === "SOLU";
  const missing = missingDocs(r);
  const price = (itemId: string) => Number(d.items.find((x) => x.id === itemId)?.unitPrice ?? 0);
  const total = linesTotal(lines, (l) => l.qty, (l) => price(l.dealItemId));
  const editing = prep && !!afterAction(f, "SAVE");
  const mine = r.takenById === user.id;
  const others = r.files.filter((x) => x.kind === "OTHER");
  const Miss = ({ href, text }: { href: string; text: string }) => <span className="risk-t">{t("Falta", "Missing")} · <Link href={href}>{text}</Link></span>;

  const FileBox = ({ kind, required }: { kind: DocKind; required?: boolean }) => {
    const now = r.files.filter((x) => x.kind === kind);
    return (
      <div style={{ flex: "1 1 260px" }}>
        {now.map((x) => <p key={x.id} className="small" style={{ margin: "0 0 4px" }}>✓ <a href={`/administracion/documentos/archivo/${x.id}`} target="_blank" rel="noopener">{x.name}</a><span className="muted"> · {x.uploadedByName} · {i.day(x.createdAt)}</span>{(r.state !== "READY" || kind === "OTHER") && <> <button type="submit" formAction={removeFile.bind(null, x.id, here)} formNoValidate className="linkb">{t("quitar", "remove")}</button></>}</p>)}
        {(kind !== "OTHER" || others.length < DOC_MAX_OTHER) && <label>{now.length && kind !== "OTHER" ? t("Reemplazar el archivo", "Replace the file") : required ? t("Archivo (PDF o foto)", "File (PDF or photo)") : t("Otro archivo (opcional)", "Other file (optional)")}<ShrinkFileInput name={`file_${kind}`} accept={ACCEPT} lang={lang} /></label>}
      </div>
    );
  };

  return (
    <div className="jw scp">
      <header className="jh">
        <div className="jh-top">
          <p className="crumb k"><Link href="/administracion/documentos">{t("Documentos por elaborar", "Documents to prepare")}</Link> · <MarkNeed id={r.deal.id} label={r.deal.code ?? ""} /><Link href={`/deals/${r.deal.id}?tab=execute`}>{r.deal.code ?? r.deal.title}</Link> · <Link href={`/accounts/${a.id}`}>{a.name}</Link></p>
          <span className="jid">{r.code}</span><span className="grow" />
          {r.dispatchOrder && <Link className="qa-btn" href={`/operaciones/despachos/${r.dispatchOrder.id}`}>{t("Entrega", "Delivery")} {r.dispatchOrder.code}</Link>}
          {r.delivery && <Link className="qa-btn" href={`/operaciones/remisiones/${r.delivery.id}`}>{r.delivery.code}</Link>}
        </div>
        <div className="jh-title"><h1>{t(w.es, w.en)}</h1><span className={`sig ${S.tone}`}>{t(S.es, S.en)}</span></div>
        <p className="jh-sub">{t(`Pidió ${r.requestedBy.name} el ${i.day(r.requestedAt)}`, `Requested by ${r.requestedBy.name} on ${i.day(r.requestedAt)}`)}{r.takenBy ? t(` · a cargo de ${r.takenBy.name}`, ` · handled by ${r.takenBy.name}`) : ""}{r.readyAt ? t(` · listos el ${i.day(r.readyAt)} (${r.readyByName})`, ` · ready on ${i.day(r.readyAt)} (${r.readyByName})`) : ""}</p>
      </header>

      {r.state === "CANCELLED" && <p className="note">{t(`Cancelada por ${r.cancelledByName}: ${r.cancelReason}`, `Cancelled by ${r.cancelledByName}: ${r.cancelReason}`)}</p>}
      {prep && !mine && afterAction(f, "TAKE") && (
        <form action={takeRequest.bind(null, r.id, here)} className="row" style={{ gap: 10 }}><button type="submit">{r.takenById ? t("Pasármela a mí", "Hand it to me") : t("Tomar esta solicitud", "Take this request")}</button><span className="small muted">{r.takenById ? t(`Ahora está a cargo de ${r.takenBy!.name}.`, `${r.takenBy!.name} is in charge of it now.`) : t("Quien la toma queda a cargo.", "Whoever takes it is in charge of it.")}</span></form>
      )}

      {(r.question || afterAction(f, "RETURN")) && (
        <section className="jblock" id="pregunta">
          <div className="jbh"><b>{t("PREGUNTAS", "QUESTIONS")}</b></div>
          {r.question && <p className="small"><b>{r.questionByName}</b>{r.questionAt && <span className="muted"> · {i.day(r.questionAt)}</span>}: {r.question}</p>}
          {r.answer && <p className="small"><b>{r.answeredByName}</b>{r.answeredAt && <span className="muted"> · {i.day(r.answeredAt)}</span>}: {r.answer}</p>}
          {r.state === "RETURNED" && (ask ? (
            <form action={answerQuestion.bind(null, r.id, here)} className="qa-row" style={{ alignItems: "flex-end" }}><label style={{ flex: "1 1 320px" }}>{t("Tu respuesta", "Your answer")}<input name="answer" required maxLength={500} /></label><button type="submit" style={{ flex: "0 0 auto" }}>{t("Responder a contabilidad", "Answer accounting")}</button></form>
          ) : <p className="small muted">{t(`Espera la respuesta de ${r.requestedBy.name}.`, `Waiting for ${r.requestedBy.name}'s answer.`)}</p>)}
          {prep && afterAction(f, "RETURN") && (
            <details className="qa"><summary className="qa-btn">{t("Devolver con una pregunta", "Return with a question")}</summary>
              <form action={returnRequest.bind(null, r.id, here)} className="qa-form" style={{ marginTop: 8, maxWidth: 560 }}><label>{t("Qué necesitas saber", "What you need to know")}<textarea name="question" rows={2} required maxLength={500} /></label><button type="submit" className="secondary">{t("Enviar la pregunta", "Send the question")}</button></form>
            </details>
          )}
        </section>
      )}

      <section className="jblock">
        <div className="jbh"><b>{t("QUÉ SE ENTREGA", "WHAT IS DELIVERED")}</b><span className="grow" /><span className="src">{t("Precios antes de IVA, en USD", "Prices before IVA, in USD")}</span></div>
        {r.note && <p className="note">{t("Nota de quien pide", "Note from the person asking")}: {r.note}</p>}
        {lines.length === 0 ? <p className="small muted">{t("Esta Necesidad no tiene productos detallados: los documentos cubren la entrega completa.", "This Need has no product lines: the documents cover the whole delivery.")}</p> : (
          <div className="tscroll"><table>
            <thead><tr><th className="n">{t("Cant.", "Qty")}</th><th>{t("Código", "Code")}</th><th>{t("Descripción", "Description")}</th><th className="n">{t("Precio unitario", "Unit price")}</th><th className="n">{t("Total", "Total")}</th></tr></thead>
            <tbody>{lines.map((l) => { const p = price(l.dealItemId); return <tr key={l.dealItemId}><td className="n mono">{l.qty}</td><td className="mono small">{l.code ?? "—"}</td><td>{l.description}</td><td className="n mono">{p > 0 ? i.n2(p) : "—"}</td><td className="n mono">{p > 0 ? i.n2(p * l.qty) : "—"}</td></tr>; })}
              {total > 0 && <tr><td colSpan={4} className="n"><b>{t("Total antes de IVA", "Total before IVA")}</b></td><td className="n mono"><b>{i.n2(total)}</b></td></tr>}</tbody>
          </table></div>
        )}
      </section>

      <section className="jblock">
        <div className="jbh"><b>{t("DATOS PARA LOS DOCUMENTOS", "DETAILS FOR THE DOCUMENTS")}</b></div>
        <dl className="qv-dl">
          <dt>{t("Empresa que vende", "Selling company")}</dt><dd>{seller.legalName || "—"}{seller.taxId ? ` · ${seller.taxIdLabel ?? "ID"} ${seller.taxId}` : ""}</dd>
          <dt>{t("Cliente", "Customer")}</dt><dd>{a.name}</dd>
          <dt>{t("NIT / Tax ID", "Tax ID")}</dt><dd>{a.taxId ?? <Miss href={`/accounts/${a.id}`} text={t("escribirlo en la ficha del cliente", "write it on the customer's page")} />}</dd>
          <dt>{t("Facturar a", "Bill to")}</dt><dd>{fullAddress(a, i.es, ", ") || <Miss href={`/accounts/${a.id}`} text={t("escribir la dirección en la ficha del cliente", "write the address on the customer's page")} />}</dd>
          <dt>{t("Enviar a", "Ship to")}</dt><dd className="pre">{ins?.destination ?? fullAddress(shipPlace(a), i.es, ", ") ?? "—"}{ins?.contactName ? `\n${ins.contactName}${ins.contactPhone ? ` · ${ins.contactPhone}` : ""}` : ""}</dd>
          <dt>{t("OC del cliente", "Customer PO")}</dt><dd>{d.customerPo ?? <Miss href={`/deals/${r.deal.id}`} text={t("registrarla en la Necesidad", "record it on the Need")} />}</dd>
          <dt>{t("Plazo de pago", "Payment terms")}</dt><dd>{t(`${a.paymentTermsDays} días`, `${a.paymentTermsDays} days`)}</dd>
          {ins?.documents && <><dt>{t("Lo que exige el cliente", "What the customer requires")}</dt><dd className="small">{ins.documents}</dd></>}
        </dl>
      </section>

      <section className="jblock" id="documentos">
        <div className="jbh"><b>{t("DOCUMENTOS", "DOCUMENTS")}</b><span className="grow" />{r.state !== "CANCELLED" && <span className={`sig ${missing.length ? "attn" : "ok"}`}>{missing.length ? t(`Faltan ${missing.length}`, `${missing.length} missing`) : t("Completos", "Complete")}</span>}</div>
        <DocFlash code={sp.docs} i={i} />
        {!editing && <><DocFiles r={r} i={i} />{!r.files.length && !r.remisionNumber && !r.invoiceNumber && <p className="small muted">{t("Contabilidad todavía no ha adjuntado nada.", "Accounting hasn't attached anything yet.")}</p>}</>}
        {editing && (
          <>
            {missing.length > 0 && <ul className="qv-checks" style={{ marginTop: 10 }}>{missing.map((m) => <li key={m} className="no"><span className="ic" aria-hidden>!</span><a href={`#c-${m}`}>{t("Falta", "Missing")}: {t(MISSING[m].es, MISSING[m].en)}</a></li>)}</ul>}
            <form action={saveDocs.bind(null, r.id, here)} className="qa-form">
              {/* Enter in a box presses the form's first button: it must be "save", never "remove a file". */}
              <button type="submit" name="do" value="save" style={{ display: "none" }} tabIndex={-1} aria-hidden />
              {r.wantsRemision && (
                <fieldset style={{ border: 0, padding: 0, margin: "8px 0 0" }}>
                  <b>{t(DOC_KINDS.REMISION.es, DOC_KINDS.REMISION.en)}</b>
                  <div className="qa-row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
                    <label id="c-remision-number" style={{ flex: "0 0 200px" }}>{t("Número de la remisión", "Delivery note number")}<input name="remisionNumber" maxLength={40} defaultValue={r.remisionNumber ?? ""} /></label>
                    <span id="c-remision-file" style={{ display: "contents" }}><FileBox kind="REMISION" required /></span>
                  </div>
                </fieldset>
              )}
              {r.wantsInvoice && (
                <fieldset style={{ border: 0, padding: 0, margin: "8px 0 0" }}>
                  <b>{t(DOC_KINDS.INVOICE.es, DOC_KINDS.INVOICE.en)}</b>
                  {solu ? (
                    <p className="small">{r.invoiceNumber ? t(`SOLU apartó el número ${r.invoiceNumber} para esta factura.`, `SOLU set number ${r.invoiceNumber} aside for this invoice.`) : t("SOLU aparta el número cuando tomas la solicitud.", "SOLU sets the number aside when you take the request.")} <button type="submit" formAction={createSoluInvoice.bind(null, r.id, here)} formNoValidate className="secondary sm">{t("Crear la factura en PDF con SOLU", "Create the invoice PDF with SOLU")}</button></p>
                  ) : null}
                  <div className="qa-row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
                    {!solu && <label id="c-invoice-number" style={{ flex: "0 0 200px" }}>{t("Número de la factura electrónica", "Electronic invoice number")}<input name="invoiceNumber" maxLength={40} placeholder="FE-1234" defaultValue={r.invoiceNumber ?? ""} /></label>}
                    {!solu && <label style={{ flex: "0 0 160px" }}>{t("Fecha de la factura", "Invoice date")}<input name="invoiceDate" type="date" defaultValue={dayInput(r.invoiceDate ?? today())} /></label>}
                    <span id="c-invoice-file" style={{ display: "contents" }}><FileBox kind="INVOICE" required /></span>
                  </div>
                  {!solu && (
                    <div className="qa-row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
                      <label style={{ flex: "0 0 110px" }}>{t("Moneda", "Currency")}<select name="invoiceCurrency" defaultValue={r.invoiceCurrency ?? "COP"}><option value="COP">COP</option><option value="USD">USD</option></select></label>
                      <label style={{ flex: "0 0 240px" }}>{t("Total con IVA (opcional)", "Total with IVA (optional)")}<input name="invoiceTotal" inputMode="decimal" defaultValue={r.invoiceTotal == null ? "" : String(r.invoiceTotal)} /></label>
                      <span className="src" style={{ flex: "1 1 240px" }}>{t("Si lo escribes aquí, al registrar la factura después de la entrega no hay que volver a escribir nada.", "If you write it here, nothing has to be typed again when the invoice is recorded after the delivery.")}</span>
                    </div>
                  )}
                </fieldset>
              )}
              <div className="qa-row" style={{ marginTop: 8 }}><FileBox kind="OTHER" /></div>
              {r.state === "READY" ? (
                <div className="qa-row" style={{ marginTop: 8 }}><button type="submit" name="do" value="save" className="secondary">{t("Guardar la corrección", "Save the correction")}</button><span className="src">{t("Ya están listos. Se pueden corregir hasta que la factura quede registrada.", "They are ready. They can be corrected until the invoice is recorded.")}</span></div>
              ) : (
                <div className="qa-row" style={{ marginTop: 8 }}><button type="submit" name="do" value="ready">{t("Documentos listos", "Documents ready")}</button><button type="submit" name="do" value="save" className="secondary">{t("Guardar sin avisar", "Save without notifying")}</button><span className="src">{t("«Documentos listos» le avisa a quien los pidió.", "«Documents ready» notifies the person who asked.")}</span></div>
              )}
            </form>
          </>
        )}
      </section>

      {ask && r.state !== "CANCELLED" && (afterAction(f, "ADD_INVOICE") || afterAction(f, "CANCEL")) && (
        <section className="jblock">
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {afterAction(f, "ADD_INVOICE") && <form action={addInvoice.bind(null, r.id, here)}><button type="submit" className="secondary">{t("Pedir también la factura", "Request the invoice too")}</button></form>}
            {afterAction(f, "CANCEL") && <details className="qa"><summary className="qa-btn">{t("Cancelar solicitud", "Cancel request")}</summary><form action={cancelRequest.bind(null, r.id, here)} className="qa-form" style={{ marginTop: 8, maxWidth: 480 }}><label>{t("Por qué se cancela", "Why it is cancelled")}<input name="reason" required maxLength={300} /></label><button type="submit" className="secondary">{t("Cancelar la solicitud", "Cancel the request")}</button></form></details>}
          </div>
        </section>
      )}
    </div>
  );
}
