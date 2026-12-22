import { Fragment } from "react";
import Link from "next/link";
import type { SessionUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { dayInput, today } from "@/lib/domain";
import { canCloseOrder, canEditMoney, canEditOps } from "@/lib/permissions";
import { ACKS, ACK_LABEL } from "@/lib/cash-rules";
import { RESOURCES } from "@/lib/dispatch-rules";
import { DISPATCH_GROUPS, type Acks, type Gap, type Row } from "@/lib/order-closing";
import { loadClosing } from "@/lib/order-closings";
import { GuideWhy } from "@/components/GuideWhy";
import { closeOrder, fillGap, reopenOrder } from "@/app/(app)/deals/[id]/resultado/cierre-actions";

// «Cierre de la orden» on the Result tab (owner, 2026-12-17). One card per delivery; every value is read from its
// record and links to it. What is missing is named right under the delivery it belongs to, with the place to fill it.
// Closing the order is not closing the Need: that one waits for the customer's result, further down the page.

export async function OrderClosing({ dealId, user, flash }: { dealId: string; user: SessionUser; flash?: string }) {
  const i = makeI18n(user.lang);
  const { t } = i;
  const c = await loadClosing(dealId);
  if (!c) return null;
  const { deal, view, current, past } = c;
  const self = `/deals/${deal.id}`;
  const mayClose = canCloseOrder(user, deal.ownerId), mayOps = canEditOps(user, deal.ownerId), mayMoney = canEditMoney(user, deal.ownerId);
  const T = today();
  const n = (k: number, one: [string, string], many: [string, string]) => `${k} ${k === 1 ? t(...one) : t(...many)}`;
  const date = (d: Date | null | undefined) => (d ? <span className="mono">{i.day(d)}</span> : <span className="muted">—</span>);
  const na = (es: string, en: string) => <span className="muted">{t("No aplica", "Not applicable")}: {t(es, en)}</span>;
  const lacks = (g: Gap | undefined) => (g ? <a className="attn-t" href={`#falta-${g.key}`}>{t("Falta", "Missing")}</a> : null);

  const msg: Record<string, string> = {
    cerrada: t("Orden cerrada. Quedó guardado quién la cerró y cuándo.", "Order closed. Who closed it and when is on record."),
    "ya-cerrada": t("Esta orden ya estaba cerrada.", "This order was already closed."),
    reabierta: t("Orden reabierta. El cierre anterior queda en el historial, con el motivo.", "Order reopened. The earlier closing stays in the history, with the reason."),
    dato: t("Guardado en su registro. El resumen ya lo muestra.", "Saved in its record. The summary already shows it."),
    acuse: t("Acuse registrado en la factura.", "Confirmation recorded on the invoice."),
    "e-permiso": t("No tienes permiso para este paso. La orden la cierra quien lleva la Necesidad, Operaciones o Dirección; los acuses de la factura los registran también Finanzas y Administración.", "You don't have permission for this step. The order is closed by the Need owner, Operations or Management; Finance and Administration can also record the invoice's confirmations."),
    "e-falta": t("Aún no se puede cerrar: revisa lo que está marcado con «!» en rojo.", "It can't be closed yet: check what is marked with a red “!”."),
    "e-motivo": t("Faltan datos. Para cerrar así, escribe por qué.", "Some details are missing. To close like this, write why."),
    "e-motivo-reabrir": t("Escribe por qué se reabre la orden.", "Write why the order is reopened."),
    "e-no-cerrada": t("Esta orden no está cerrada.", "This order is not closed."),
    "e-ya": t("Ese dato ya estaba completo: alguien lo llenó antes. Así quedó.", "That detail was already complete: someone filled it in first. This is how it stands."),
    "e-vacio": t("Escribe el dato antes de guardar.", "Write the detail before saving."),
    "e-fecha": t("La fecha del acuse no puede ser anterior a la factura ni futura.", "The confirmation date can't be before the invoice or in the future."),
  };

  // ---- one missing item: what it is, what to do, and where ----
  const Fill = ({ g, label, placeholder, kind = "text" }: { g: Gap; label: string; placeholder?: string; kind?: "text" | "date" }) => (
    <form action={fillGap.bind(null, deal.id)} className="oc-fill">
      <input type="hidden" name="gap" value={g.key} />
      <label className="req-miss">{label}{kind === "date" ? <input name="at" type="date" defaultValue={dayInput(T)} max={dayInput(T)} required /> : <input name="value" required maxLength={120} placeholder={placeholder} />}</label>
      <button type="submit" className="secondary sm">{kind === "date" ? t("Registrar", "Record") : t("Guardar", "Save")}</button>
    </form>
  );
  const where = (g: Gap) => g.target?.kind === "DISPATCH" ? t(`Se guarda en el despacho ${g.target.code}.`, `Saved on dispatch order ${g.target.code}.`) : g.target?.kind === "SHIPMENT" ? t(`Se guarda en el envío ${g.target.code}.`, `Saved on shipment ${g.target.code}.`) : g.target ? t(`Se guarda en la orden de compra ${g.target.code}.`, `Saved on supplier order ${g.target.code}.`) : "";
  const GapLine = ({ g }: { g: Gap }) => {
    let body: React.ReactNode = null;
    switch (g.kind) {
      case "NO_DELIVERY":
        body = <><b>{t("Aún no hay ninguna entrega registrada.", "No delivery has been recorded yet.")}</b><span className="src block">{t("La orden se cierra cuando todo está entregado y facturado.", "The order closes once everything is delivered and invoiced.")} <Link href={`${self}/despacho#operaciones`}>{t("Abrir el despacho de esta Necesidad", "Open this Need's dispatch")}</Link></span></>;
        break;
      case "UNITS":
        body = <><b>{t("Falta entregar", "Still to deliver")}: {(g.pending ?? []).map((p) => `${p.qty} × ${p.label}`).join(" · ")}</b>
          <span className="src block">{g.orders?.length
            ? g.orders.map((o) => <span key={o.id} className="block"><Link href={`/operaciones/despachos/${o.id}#pasos`}>{o.code}</Link>: {o.dispatched ? t("ya salió; falta registrar que el cliente lo recibió.", "it already left; recording that the customer received it is pending.") : t("está creado; falta que salga y se entregue.", "it is created; it still has to leave and be delivered.")}</span>)
            : <>{t("No hay un despacho creado para estas unidades.", "No dispatch order exists for these units.")} <Link href={`${self}/despacho#operaciones`}>{t("Crear el despacho de lo que falta", "Create the dispatch for what is left")}</Link></>}</span></>;
        break;
      case "INVOICE":
        body = <><b>{t(`Falta registrar la factura de la entrega ${g.ref}.`, `The invoice of delivery ${g.ref} is not recorded yet.`)}</b>
          <span className="src block">{g.note ? t(`Contabilidad ya elaboró la ${g.note}: al registrarla, el número y la fecha salen llenos.`, `Accounting already prepared ${g.note}: when you record it, the number and the date come filled in.`) : ""} <Link href={`${self}/facturacion`}>{t("Abrir Facturación", "Open Billing")}</Link></span></>;
        break;
      case "REJECTED":
        body = <><b>{t(`El cliente rechazó la factura ${g.ref}${g.note ? `: ${g.note}` : ""}.`, `The customer rejected invoice ${g.ref}${g.note ? `: ${g.note}` : ""}.`)}</b>
          <span className="src block">{t("Corrígela y vuelve a radicarla; después se registran de nuevo sus acuses.", "Fix it and submit it again; its confirmations are then recorded again.")} <Link href={`/comercial/dinero#collect:${g.invoiceId}`}>{t("Abrir en Por entregar, facturar y cobrar", "Open in To deliver, invoice and collect")}</Link></span></>;
        break;
      case "RECEIVER":
        body = <><b>{t(`Falta quién recibió la entrega ${g.ref}.`, `Who received delivery ${g.ref} is missing.`)}</b>
          {mayOps ? <Fill g={g} label={t("Quién recibió", "Received by")} placeholder={t("Nombre de quien recibió", "Name of the person who received it")} /> : <span className="src block">{t("Lo escribe quien lleva la Necesidad u Operaciones.", "The Need owner or Operations writes it.")}</span>}</>;
        break;
      case "OUT_TRACKING":
        body = <><b>{t(`Falta la guía de salida de la entrega ${g.ref}${g.note ? ` (${g.note})` : ""}.`, `The outbound tracking number of delivery ${g.ref}${g.note ? ` (${g.note})` : ""} is missing.`)}</b>
          {mayOps ? <><Fill g={g} label={t("Guía de salida", "Outbound tracking number")} /><span className="src block">{where(g)}</span></> : <span className="src block">{t("La escribe quien lleva la Necesidad u Operaciones.", "The Need owner or Operations writes it.")}</span>}</>;
        break;
      case "IN_TRACKING":
        body = <><b>{t(`Falta la guía de entrada de la compra ${g.ref}${g.note ? ` (${g.note})` : ""}.`, `The inbound tracking number of purchase ${g.ref}${g.note ? ` (${g.note})` : ""} is missing.`)}</b>
          {mayOps ? <><Fill g={g} label={t("Guía de entrada", "Inbound tracking number")} /><span className="src block">{where(g)}</span></> : <span className="src block">{t("La escribe quien lleva la Necesidad u Operaciones.", "The Need owner or Operations writes it.")}</span>}</>;
        break;
      case "ACK":
        body = <><b>{t(`Falta el acuse «${ACK_LABEL[g.ack!][0]}» de la factura ${g.ref}.`, `The “${ACK_LABEL[g.ack!][1]}” confirmation of invoice ${g.ref} is missing.`)}</b>
          {mayMoney ? <Fill g={g} kind="date" label={t("Fecha en que el cliente lo dio", "Date the customer gave it")} /> : <span className="src block">{t("Lo registra quien lleva la Necesidad, Finanzas o Administración.", "The Need owner, Finance or Administration records it.")}</span>}</>;
        break;
    }
    return <li id={`falta-${g.key}`} className={g.hard ? "no hard" : "no"}><span className="ic" aria-hidden>!</span><span>{body}{!g.hard && <span className="src block">{t("La orden se puede cerrar sin este dato, escribiendo por qué.", "The order can be closed without this detail, by writing why.")}</span>}</span></li>;
  };
  const Gaps = ({ gaps }: { gaps: Gap[] }) => (gaps.length ? <ul className="qv-checks oc-gaps">{gaps.map((g) => <GapLine key={g.key} g={g} />)}</ul> : null);
  const AckList = ({ acks, gaps }: { acks: Acks; gaps: Gap[] }) => acks.rejected
    ? <span className="risk-t">{t("Rechazada por el cliente", "Rejected by the customer")} · {i.day(acks.rejected.at)}</span>
    : <span className="oc-acks">{ACKS.map((k) => { const at = acks.dates[k]; const g = gaps.find((x) => x.kind === "ACK" && x.ack === k); return <span key={k}>{at ? <><span className="ok-t" aria-hidden>✓</span> {t(...ACK_LABEL[k])} · <span className="mono">{i.day(at)}</span></> : <>{t(...ACK_LABEL[k])}: {lacks(g) ?? t("falta", "missing")}</>}</span>; })}</span>;

  const Card = ({ r }: { r: Row }) => {
    const d = r.delivery;
    const find = (kind: Gap["kind"]) => r.gaps.find((g) => g.kind === kind);
    const res = d.dispatch ? RESOURCES[d.dispatch.resourceKind] : null;
    return (
      <div className="po oc-del" id={`entrega-${d.id}`}>
        <div className="po-h"><Link href={`/operaciones/remisiones/${d.id}`} className="val">{d.code}</Link><span>{n(d.units, ["unidad", "unit"], ["unidades", "units"])}</span><span className="grow" /><span className={`sig ${r.gaps.some((g) => g.hard) ? "risk" : r.gaps.length ? "attn" : "ok"}`}>{r.gaps.length ? t(`Faltan ${r.gaps.length}`, `${r.gaps.length} missing`) : t("Completa", "Complete")}</span></div>
        <dl className="qv-dl">
          <dt>{t("Factura", "Invoice")}</dt>
          <dd>{d.invoice ? <><Link href={`${self}/facturacion#inv-${d.invoice.id}`}><b className="mono">{d.invoice.number}</b></Link> · {date(d.invoice.issuedAt)}</> : <>{lacks(find("INVOICE"))}{d.prepared && <span className="muted small"> · {t(`contabilidad elaboró la ${d.prepared.number}`, `accounting prepared ${d.prepared.number}`)}</span>}</>}</dd>
          {r.acks && <><dt>{t("Acuses DIAN", "DIAN confirmations")}</dt><dd><AckList acks={r.acks} gaps={r.gaps} /></dd></>}
          <dt>{t("Tipo de despacho", "Type of dispatch")}</dt>
          <dd><b>{t(DISPATCH_GROUPS[r.group].es, DISPATCH_GROUPS[r.group].en)}</b>{res && r.group !== "PICKUP" && r.group !== "DIRECT" ? <span className="muted"> · {t(res.es, res.en)}</span> : null}{r.carrier ? ` · ${r.carrier}` : ""}
            {d.dispatch ? <> · <Link href={`/operaciones/despachos/${d.dispatch.id}`}>{d.dispatch.code}</Link></> : d.direct ? <> · <Link href={`/logistica/${d.direct.id}`}>{d.direct.code}</Link></> : null}</dd>
          <dt>{t("Instrucción de despacho", "Dispatch instruction")}</dt><dd>{d.instructionAt ? <>{date(d.instructionAt)} · <Link href={`${self}/despacho`}>{t("ver", "see")}</Link></> : <span className="muted">{t("Sin instrucción registrada", "No instruction on record")}</span>}</dd>
          <dt>{t("Fecha de despacho", "Dispatch date")}</dt><dd>{r.dispatchedAt ? date(r.dispatchedAt) : <span className="muted">{t("Sin fecha de salida registrada", "No departure date on record")}</span>}</dd>
          <dt>{t("Fecha de entrega", "Delivery date")}</dt><dd>{date(d.deliveredAt)}</dd>
          <dt>{t("Recibió", "Received by")}</dt><dd>{d.receivedBy?.trim() || lacks(find("RECEIVER"))}</dd>
          <dt>{t("Guía de entrada", "Inbound tracking")}</dt>
          <dd>{r.inbound.state === "DIRECT" ? na("fue directo del proveedor al cliente", "it went straight from the supplier to the customer")
            : r.inbound.state === "NONE" ? na("no hay compra a un proveedor en esta Necesidad", "there is no supplier purchase on this Need")
            : r.inbound.purchases.map((p) => (
              <span key={p.id} className="block"><Link href={`/compras/${p.id}`}>{p.code}</Link> · {p.supplier}: {p.tracks.length ? p.tracks.map((k) => { const v = <b className="mono">{k.carrier ? `${k.carrier} ` : ""}{k.number}</b>; return <Fragment key={k.number}>{k.href ? <Link href={k.href}>{v}</Link> : v} </Fragment>; }) : p.local ? na("compra local", "local purchase") : lacks(view.gaps.find((g) => g.key === `in:${p.id}`))}</span>
            ))}</dd>
          <dt>{t("Guía de salida", "Outbound tracking")}</dt>
          <dd>{r.outbound.number ? <b className="mono">{r.carrier ? `${r.carrier} ` : ""}{r.outbound.number}</b>
            : r.group === "OWN" ? na("la lleva nuestra logística", "our own logistics carries it")
            : r.group === "PICKUP" ? na("el cliente recoge", "the customer picks it up")
            : r.group === "NONE" ? na("la entrega se registró sin orden de despacho", "the delivery was recorded without a dispatch order")
            : lacks(find("OUT_TRACKING"))}</dd>
        </dl>
        <Gaps gaps={r.gaps} />
      </div>
    );
  };

  const top = view.gaps.filter((g) => g.kind === "NO_DELIVERY" || g.kind === "UNITS");
  const chip = current ? { cls: "ok", text: t(`Cerrada · ${i.day(current.closingDate)}`, `Closed · ${i.day(current.closingDate)}`) }
    : !view.canClose ? { cls: "attn", text: t(`Faltan ${view.hard.length} para cerrar`, `${view.hard.length} missing to close`) }
    : view.soft.length ? { cls: "attn", text: t(`Se puede cerrar · ${n(view.soft.length, ["dato pendiente", "detail pending"], ["datos pendientes", "details pending"])}`, `Can be closed · ${n(view.soft.length, ["dato pendiente", "detail pending"], ["datos pendientes", "details pending"])}`) }
    : { cls: "ok", text: t("Lista para cerrar", "Ready to close") };

  return (
    <section className="jblock oc" id="cierre-orden" data-guide-block>
      <div className="jbh"><b>{t("CIERRE DE LA ORDEN", "ORDER CLOSING")}</b><span className="grow" /><span className={`sig ${chip.cls}`}>{chip.text}</span></div>
      {flash && msg[flash] && <div className={`note ${flash.startsWith("e-") ? "risk" : "okn"}`}>{msg[flash]}</div>}
      {current && (
        <div className="note okn oc-closed">
          <b>{t(`Orden cerrada. Fecha de cierre: ${i.day(current.closingDate)}`, `Order closed. Closing date: ${i.day(current.closingDate)}`)}</b> <span className="src">{t("(la de la última entrega)", "(the day of the last delivery)")}</span>
          <span className="block small">{t(`La cerró ${current.closedByName} el ${i.day(current.closedAt)}.`, `Closed by ${current.closedByName} on ${i.day(current.closedAt)}.`)}{current.missingReason ? ` ${t("Se cerró con datos pendientes", "It was closed with details pending")}: «${current.missingReason}»` : ""}</span>
        </div>
      )}
      <p className="src">{t("Todo sale de los registros: nada se escribe dos veces. Si un dato está mal, se corrige en su registro, con el enlace que tiene al lado. Cerrar la orden no cierra la Necesidad: esa espera el resultado del cliente.", "Everything comes from the records: nothing is typed twice. If a detail is wrong, it is fixed in its own record, through the link beside it. Closing the order does not close the Need: that one waits for the customer's result.")}</p>
      <Gaps gaps={top} />
      <div className="oc-dels">{view.rows.map((r) => <Card key={r.delivery.id} r={r} />)}</div>
      {view.others.length > 0 && (
        <div className="po oc-del">
          <div className="po-h"><b>{t("Facturas que no son de una entrega", "Invoices that belong to no delivery")}</b></div>
          <dl className="qv-dl">{view.others.map((o) => <Fragment key={o.invoice.id}><dt><Link href={`${self}/facturacion#inv-${o.invoice.id}`}><b className="mono">{o.invoice.number}</b></Link></dt><dd>{date(o.invoice.issuedAt)}{o.acks ? <> · <AckList acks={o.acks} gaps={o.gaps} /></> : null}</dd></Fragment>)}</dl>
          <Gaps gaps={view.others.flatMap((o) => o.gaps)} />
        </div>
      )}

      {!current && (
        <div className="oc-close">
          {view.closingDate && <p className="small"><b>{t("Fecha de cierre", "Closing date")}:</b> <span className="mono">{i.day(view.closingDate)}</span> <span className="src">{t("· la de la última entrega", "· the day of the last delivery")}</span></p>}
          {!view.canClose ? (
            <>
              <p className="small muted">{t("«Guardar y cerrar» aparece aquí cuando no quede nada marcado con «!» en rojo.", "“Save and close” shows here once nothing is marked with a red “!”.")}</p>
              <GuideWhy button="Guardar y cerrar">{t(`«Guardar y cerrar» aparece al final del bloque CIERRE DE LA ORDEN cuando todo está entregado y cada entrega tiene su factura. Ahora faltan ${view.hard.length}: cada punto en rojo dice qué hacer y tiene su enlace.`, `“Save and close” shows at the end of the ORDER CLOSING block once everything is delivered and each delivery has its invoice. ${view.hard.length} are missing now: each red item says what to do and has its link.`)}</GuideWhy>
            </>
          ) : mayClose ? (
            <form action={closeOrder.bind(null, deal.id)} className="stack jform">
              {view.soft.length > 0 && <label className="req-miss">{t(`${n(view.soft.length, ["dato sigue", "detail is"], ["datos siguen", "details are"])} sin llenar. Para cerrar así, escribe por qué`, `${n(view.soft.length, ["dato sigue", "detail is"], ["datos siguen", "details are"])} still missing. To close like this, write why`)}<input name="reason" required maxLength={500} placeholder={t("Ej.: venta de contado, el cliente no da acuses", "E.g.: cash sale, the customer gives no confirmations")} /></label>}
              <div><button type="submit">{t("Guardar y cerrar", "Save and close")}</button></div>
            </form>
          ) : <p className="small muted">{t("La cierra quien lleva la Necesidad, Operaciones o Dirección.", "The Need owner, Operations or Management closes it.")}</p>}
        </div>
      )}
      {current && mayClose && (
        <details className="qa" style={{ marginTop: 10 }}><summary className="qa-btn">{t("Reabrir la orden", "Reopen the order")}</summary>
          <form action={reopenOrder.bind(null, deal.id)} className="qa-form" style={{ marginTop: 8, maxWidth: 560 }}>
            <label>{t("Por qué se reabre", "Why it is reopened")}<input name="reason" required maxLength={500} /></label>
            <button type="submit" className="secondary">{t("Reabrir", "Reopen")}</button>
          </form>
        </details>
      )}
      {past.length > 0 && (
        <details style={{ marginTop: 10 }}><summary className="small">{t(`Cierres anteriores (${past.length})`, `Earlier closings (${past.length})`)}</summary>
          <ul className="plain small">{past.map((p) => <li key={p.id}>{t(`Cerrada el ${i.day(p.closedAt)} por ${p.closedByName}`, `Closed on ${i.day(p.closedAt)} by ${p.closedByName}`)}{p.missingReason ? ` («${p.missingReason}»)` : ""} · {t(`reabierta el ${i.day(p.reopenedAt)} por ${p.reopenedByName}`, `reopened on ${i.day(p.reopenedAt)} by ${p.reopenedByName}`)}: {p.reopenReason}</li>)}</ul>
        </details>
      )}
    </section>
  );
}
