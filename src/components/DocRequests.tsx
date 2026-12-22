import Link from "next/link";
import { db } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { makeI18n, type I18n } from "@/lib/i18n";
import { DOC_KINDS, DOC_STATES, WANTS, afterAction, docState, docTargets, noLongerFits, wantsOf, type DocLine, type DocTarget } from "@/lib/doc-request";
import { canAskDocs, docInclude, factsOf, linesOf, takenUnits, type DocRow } from "@/lib/doc-requests";
import { addInvoice, answerQuestion, cancelRequest, requestDocs } from "@/app/(app)/administracion/documentos/actions";

// "Solicitar documentos a contabilidad": the delivery note and the invoice that travel with the goods. The same block
// on the Need (execution and dispatch) and on one dispatch; what accounting does is on Administración → Documentos.

/** What happened with the last step, in words. Codes that start with "e-" are problems. */
export function DocFlash({ code, i }: { code?: string; i: I18n }) {
  const { t } = i;
  if (!code) return null;
  const msg: Record<string, string> = {
    pedida: t("Solicitud enviada. Contabilidad ya la ve en su lista y en su campana de Alertas.", "Request sent. Accounting already sees it in its list and in its Alerts bell."),
    "factura-pedida": t("Factura pedida en la misma solicitud. Contabilidad ya lo ve.", "Invoice requested on the same request. Accounting already sees it."),
    respondida: t("Respuesta enviada a contabilidad.", "Answer sent to accounting."), cancelada: t("Solicitud cancelada. Queda en el historial.", "Request cancelled. It stays in the history."),
    tomada: t("Esta solicitud queda a tu cargo.", "This request is now yours."), guardada: t("Guardado. Quien la pidió todavía no recibe aviso: falta marcar «Documentos listos».", "Saved. The person who asked gets no notice yet: «Documents ready» is still to be pressed."),
    listos: t("Documentos listos. Quien los pidió ya recibió el aviso.", "Documents ready. The person who asked has been notified."), pdf: t("SOLU creó la factura en PDF con el número que apartó. Ábrela y revísala antes de marcar los documentos como listos.", "SOLU created the invoice PDF with the number it set aside. Open it and check it before marking the documents as ready."),
    devuelta: t("Pregunta enviada. La solicitud espera la respuesta.", "Question sent. The request waits for the answer."), "archivo-quitado": t("Archivo quitado.", "File removed."),
    "e-permiso": t("No tienes permiso para este paso. Los documentos los elaboran Finanzas, Administración o Gerencia; los pide quien lleva la Necesidad u Operaciones.", "You don't have permission for this step. Finance, Administration or Management prepare the documents; the Need owner or Operations ask for them."),
    "e-accion": t("Ese paso ya no aplica: la solicitud cambió mientras la tenías abierta. Aquí está como quedó.", "That step no longer applies: the request changed while you had it open. This is how it stands."),
    "e-tomada": t("Otra persona de contabilidad la tomó antes.", "Someone else in accounting took it first."), "e-no-existe": t("Esa solicitud ya no existe.", "That request no longer exists."),
    "e-que": t("Elige qué necesitas: remisión, factura o las dos.", "Choose what you need: delivery note, invoice or both."), "e-nada": t("Escribe cuántas unidades van en estos documentos.", "Write how many units go in these documents."),
    "e-exceso": t("Son más unidades de las que faltan por entregar.", "Those are more units than are left to deliver."), "e-ya-pedida": t("Esos documentos ya estaban pedidos.", "Those documents were already requested."),
    "e-sin-oc": t("Primero acepta la OC del cliente: sin compromiso aceptado no hay entrega que documentar.", "Accept the customer's PO first: with no accepted commitment there is no delivery to document."),
    "e-respuesta": t("Escribe la respuesta para contabilidad.", "Write the answer for accounting."), "e-pregunta": t("Escribe qué necesitas saber para seguir.", "Write what you need to know to go on."), "e-motivo": t("Escribe por qué se cancela.", "Write why it is cancelled."),
    "e-faltan": t("Guardado, pero todavía falta lo que está marcado con «!».", "Saved, but what is marked with “!” is still missing."), "e-archivo": t("Un archivo no se guardó: debe ser PDF o foto, de hasta 5 MB. Lo demás sí quedó guardado.", "One file was not saved: it must be a PDF or a photo, up to 5 MB. The rest was saved."),
    "e-repetida": t("Ese número de factura ya está en SOLU. Revísalo: lo demás quedó guardado.", "That invoice number is already in SOLU. Check it: the rest was saved."), "e-total": t("SOLU no pudo leer el total de la factura. Escríbelo con números, por ejemplo 3.450.000. Lo demás quedó guardado.", "SOLU could not read the invoice total. Write it in numbers, for example 3,450,000. The rest was saved."), "e-fecha": t("La fecha de la factura no puede ser futura.", "The invoice date can't be in the future."),
    "e-sin-po": t("Falta el número de la OC del cliente en la Necesidad: la factura lo lleva impreso.", "The customer's PO number is missing on the Need: the invoice prints it."), "e-sin-precio": t("Falta el precio de un producto en la Necesidad: la factura saldría en 0. Corrígelo, o adjunta el PDF a mano.", "A product has no price on the Need: the invoice would come out at 0. Fix it, or attach the PDF by hand."),
  };
  return msg[code] ? <div className={`note ${code.startsWith("e-") ? "risk" : "okn"}`}>{msg[code]}</div> : null;
}

export const unitsText = (lines: DocLine[]) => lines.map((l) => `${l.qty} × ${l.code ?? l.description}`).join(" · ");

/** The documents that are there, each one opens in another tab. */
export function DocFiles({ r, i }: { r: DocRow; i: I18n }) {
  const { t } = i;
  const one = (kind: "REMISION" | "INVOICE", number: string | null) => {
    const f = r.files.filter((x) => x.kind === kind).at(-1);
    if (!f && !number) return null;
    const label = `${t(DOC_KINDS[kind].es, DOC_KINDS[kind].en)} ${number ?? ""}`.trim();
    return f ? <a key={kind} href={`/administracion/documentos/archivo/${f.id}`} target="_blank" rel="noopener"><b>{label}</b></a> : <span key={kind}>{label} <span className="muted">({t("sin archivo", "no file")})</span></span>;
  };
  const all = [one("REMISION", r.remisionNumber), one("INVOICE", r.invoiceNumber), ...r.files.filter((f) => f.kind === "OTHER").map((f) => <a key={f.id} href={`/administracion/documentos/archivo/${f.id}`} target="_blank" rel="noopener">{f.name}</a>)].filter(Boolean);
  return all.length ? <span className="row" style={{ gap: 10, flexWrap: "wrap" }}>{all}</span> : null;
}

export async function DocRequests({ dealId, user, back, orderId, flash }: { dealId: string; user: SessionUser; back: string; orderId?: string; flash?: string }) {
  const i = makeI18n(user.lang);
  const { t } = i;
  const d = await db.deal.findUnique({
    where: { id: dealId },
    select: {
      ownerId: true, poAcceptedAt: true, items: { orderBy: { id: "asc" }, select: { id: true, code: true, description: true, qty: true } },
      dispatchOrders: { orderBy: { createdAt: "asc" }, select: { id: true, code: true, cancelledAt: true, deliveredAt: true, lines: true } },
      deliveries: { orderBy: { deliveredAt: "asc" }, select: { id: true, code: true, invoice: { select: { id: true } }, lines: { select: { dealItemId: true, qty: true } } } },
      docRequests: { orderBy: { requestedAt: "asc" }, include: docInclude },
    },
  });
  if (!d) return null;
  const started = !!d.poAcceptedAt || d.dispatchOrders.length > 0 || d.deliveries.length > 0;
  if (!started) return null;
  const rows = d.docRequests.filter((r) => !orderId || r.dispatchOrderId === orderId);
  const live = rows.filter((r) => r.state !== "CANCELLED"), gone = rows.filter((r) => r.state === "CANCELLED");
  const can = canAskDocs(user, { deal: d });
  const taken = takenUnits(d);
  const targets = !can ? [] : docTargets({
    items: d.items, orders: d.dispatchOrders.map((o) => ({ id: o.id, code: o.code, cancelled: !!o.cancelledAt, delivered: !!o.deliveredAt, lines: linesOf(o) })),
    deliveries: d.deliveries.map((x) => ({ id: x.id, code: x.code, invoiced: !!x.invoice, lines: x.lines })), requests: d.docRequests.map((r) => ({ ...r, lines: linesOf(r) })),
  }).filter((x) => !orderId || x.id === orderId);

  const Ask = ({ x }: { x: DocTarget }) => (
    <details className="qa" style={{ marginTop: 8 }}>
      <summary className="qa-btn">{t("Solicitar documentos a contabilidad", "Request documents from accounting")}{x.code && !orderId ? ` · ${x.code}` : ""}</summary>
      <form action={requestDocs.bind(null, dealId, back)} className="qa-form" style={{ marginTop: 8, maxWidth: 680 }}>
        <input type="hidden" name="target" value={`${x.kind}:${x.id ?? ""}`} />
        <label style={{ maxWidth: 260 }}>{t("Qué necesitas", "What you need")}<select name="wants" defaultValue={x.kind === "DELIVERY" ? "INVOICE" : "BOTH"}>{Object.entries(WANTS).map(([k, v]) => <option key={k} value={k}>{t(v.es, v.en)}</option>)}</select></label>
        {x.kind === "OPEN" ? x.lines.map((l) => (
          <div className="qa-row" key={l.dealItemId}><label style={{ flex: "0 0 110px" }}>{t("Unidades", "Units")}<input name={`q_${l.dealItemId}`} type="number" min={0} max={l.qty} defaultValue={l.qty} /></label><span className="small" style={{ alignSelf: "flex-end", paddingBottom: 8 }}>{l.code ? <b className="mono">{l.code}</b> : null} {l.description} <span className="muted">· {t(`faltan ${l.qty} por entregar`, `${l.qty} left to deliver`)}</span></span></div>
        )) : <p className="small">{unitsText(x.lines) || t("La entrega completa", "The whole delivery")}<span className="muted"> · {t("las unidades de", "the units of")} {x.code}</span></p>}
        <label>{t("Nota para contabilidad (opcional)", "Note for accounting (optional)")}<input name="note" maxLength={500} placeholder={t("Ej.: la factura debe llevar el número de la OC en las observaciones", "E.g.: the invoice must carry the PO number in the remarks")} /></label>
        <button type="submit">{t("Enviar a contabilidad", "Send to accounting")}</button>
      </form>
    </details>
  );

  const Row = ({ r }: { r: DocRow }) => {
    const S = DOC_STATES[docState(r.state)], w = wantsOf(r), f = factsOf(r), at = r.dispatchOrder ?? r.delivery;
    return (
      <li style={{ marginBottom: 10 }}>
        <Link href={`/administracion/documentos/${r.id}`}><b className="mono">{r.code}</b></Link> <span className={`sig ${S.tone}`}>{t(S.es, S.en)}</span> {t(w.es, w.en)}
        <span className="src block">{unitsText(linesOf(r)) || t("La entrega completa", "The whole delivery")}{at && !orderId ? ` · ${at.code}` : ""} · {t("pidió", "requested by")} {r.requestedBy.name} · {i.day(r.requestedAt)}{r.takenBy && r.state !== "CANCELLED" ? ` · ${t("a cargo de", "handled by")} ${r.takenBy.name}` : ""}</span>
        <DocFiles r={r} i={i} />
        {noLongerFits({ ...r, lines: linesOf(r) }, d.items, taken) && <p className="note attn" style={{ margin: "6px 0 0" }}>{t("Estos documentos no coinciden con las unidades que salieron. Cancela la solicitud y pide documentos nuevos para la entrega.", "These documents don't match the units that went out. Cancel the request and ask for new documents for the delivery.")}</p>}
        {r.state === "CANCELLED" && <span className="small muted">{t("Cancelada", "Cancelled")}: {r.cancelReason}</span>}
        {r.state === "RETURNED" && (
          <div style={{ marginTop: 6 }}>
            <p className="note attn">{r.questionByName}: {r.question}</p>
            {can && <form action={answerQuestion.bind(null, r.id, back)} className="qa-row" style={{ alignItems: "flex-end", marginTop: 6 }}><label style={{ flex: "1 1 320px" }}>{t("Tu respuesta", "Your answer")}<input name="answer" required maxLength={500} /></label><button type="submit" style={{ flex: "0 0 auto" }}>{t("Responder a contabilidad", "Answer accounting")}</button></form>}
          </div>
        )}
        {can && r.state !== "CANCELLED" && (
          <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: "wrap" }}>
            {afterAction(f, "ADD_INVOICE") && <form action={addInvoice.bind(null, r.id, back)}><button type="submit" className="secondary sm">{t("Pedir también la factura", "Request the invoice too")}</button></form>}
            {afterAction(f, "CANCEL") && (
              <details className="qa"><summary className="qa-btn">{t("Cancelar solicitud", "Cancel request")}</summary>
                <form action={cancelRequest.bind(null, r.id, back)} className="qa-form" style={{ marginTop: 8, maxWidth: 480 }}><label>{t("Por qué se cancela", "Why it is cancelled")}<input name="reason" required maxLength={300} /></label><button type="submit" className="secondary">{t("Cancelar la solicitud", "Cancel the request")}</button></form>
              </details>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="jblock" id="documentos">
      <div className="jbh"><b>{t("DOCUMENTOS DE CONTABILIDAD", "DOCUMENTS FROM ACCOUNTING")}</b><span className="grow" /><span className="src">{t("La remisión y la factura que viajan con la mercancía", "The delivery note and the invoice that travel with the goods")}</span></div>
      <DocFlash code={flash} i={i} />
      {live.length === 0 && <p className="small muted">{t("Todavía no se han pedido documentos a contabilidad.", "No documents have been requested from accounting yet.")}</p>}
      {live.length > 0 && <ul className="plain small">{live.map((r) => <Row key={r.id} r={r} />)}</ul>}
      {targets.map((x) => <Ask key={`${x.kind}${x.id ?? ""}`} x={x} />)}
      {gone.length > 0 && <details style={{ marginTop: 8 }}><summary className="small muted">{t(`Solicitudes canceladas (${gone.length})`, `Cancelled requests (${gone.length})`)}</summary><ul className="plain small">{gone.map((r) => <Row key={r.id} r={r} />)}</ul></details>}
    </section>
  );
}
