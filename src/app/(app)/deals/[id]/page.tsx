import { MarkNeed } from "@/components/WorkingNeed";
import Link from "next/link";
import { CANCEL_REASON, isCancelReason } from "@/lib/order-cancel";
import { DocRequests } from "@/components/DocRequests";
import { GuideWhy } from "@/components/GuideWhy";
import { SellerLine } from "@/components/SellerLine";
import { ValueKindSelect } from "@/components/ValueKindSelect";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canEdit, canEditOps, canFinance, canManageAll } from "@/lib/permissions";
import { EarlyArrivalNote } from "@/components/EarlyArrivalNote";
import { CAUSE_KEYS, causeLabel } from "@/lib/causes";
import { makeI18n } from "@/lib/i18n";
import { bankDiscrepancies, dayInput, paymentState } from "@/lib/domain";
import { paymentStateLabel } from "@/lib/labels";
import { stageLabel } from "@/lib/labels";
import { buildJourney, journeyInclude, typeLabel, type TabKey, type Tone } from "@/lib/journey";
import { OutlookNote } from "@/components/OutlookNote";
import { JourneyPath } from "@/components/JourneyPath";
import { Popovers } from "@/components/Popovers";
import { locateOptions } from "@/lib/locate";
import { NeedWebLeads } from "@/components/NeedWebLeads";
import { addLocateItem, markLocated, setItemCode, unmarkLocated } from "../actions";
import { addNeedFiles, removeNeedFile,
  acceptCustomerPo,
  addItem,
  confirmFact,
  deleteDeal,
  markJourneySeen,
  markQuoteSent,
  removeItem,
  saveFile,
  saveNeed,
  savePromise,
  saveQuote,
  saveSourcing,
  setCarrierEta,
  setNextMove,
  setWaiting,
} from "../actions";
import { defineNext, doneAndNext, logHappened, newPromise, postpone, scheduleMove, scheduleMoveAt } from "../../mi-dia/actions";
import { createSupplierPo, markSupplierPo } from "../../operaciones/actions";
import { createQuote } from "../../cotizaciones/actions";
import { prepareSpo } from "../../compras/actions";
import { matchSupplier } from "@/lib/purchasing";
import { recordShipment } from "../../logistica/actions";
import { forwardOf, fwdLabel } from "@/lib/logistics";
import { lineAmount, subMoney, sumMoney } from "@/lib/money";
import { CostTotal } from "@/components/CostTotal";
import { CostFxFields } from "@/components/CostFxFields";
import { stepNeeds } from "@/lib/step-needs";
import { COST_LINES, costDetail, productEsagaraPct, productsCost, seedUnitCosts } from "@/lib/cost-lines";
import { ProductRows } from "@/components/ProductRows";
import { SheetTools } from "@/components/SheetTools";
import { SheetAiFill } from "@/components/SheetAiFill";
import { dutyBlock } from "@/lib/duty-check";
import { priceBlock } from "@/lib/price-study";
import { TariffCheck } from "@/components/TariffCheck";
import { tariffBlock } from "@/lib/tariff-check";
import { studyGlance } from "@/lib/purchase-study";
import { SagrilaftNote } from "@/components/Sagrilaft";
import { dhlBlock } from "@/lib/dhl-store";
import { quoteAdjustPending } from "@/lib/quote-reminder";
import { NeedQuotes } from "@/components/NeedQuotes";
import { needQuote } from "@/lib/quote-options";
import { optionSelect } from "@/lib/quote-options-db";
import type { NeedContext } from "@/lib/need-handoff";
import MarketContext from "@/components/MarketContext";
import UrgencyPick from "../../cotizaciones/seguimientos/UrgencyPick";

const TAB_ORDER: TabKey[] = ["resumen", "need", "locate", "source", "quote", "execute", "finance", "file", "result"];

const Spark = ({ s = 12 }: { s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden><path fill="currentColor" d="M12 2.5c.6 4.6 2.9 6.9 7.5 7.5-4.6.6-6.9 2.9-7.5 7.5-.6-4.6-2.9-6.9-7.5-7.5 4.6-.6 6.9-2.9 7.5-7.5z" /></svg>
);

export default async function JourneyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; ok?: string; err?: string; cal?: string; t?: string; d?: string; prov?: string; n?: string; docs?: string }>;
}) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const { id } = await params;
  const sp = await searchParams;
  const tab: TabKey = (TAB_ORDER as string[]).includes(sp.tab ?? "") ? (sp.tab as TabKey) : "resumen";

  // One parallel batch: the Journey, the last visit and what the open tab needs.
  const [deal, view, suppliers, contacts] = await Promise.all([
    db.deal.findUnique({ where: { id }, include: journeyInclude }),
    db.journeyView.findUnique({ where: { userId_dealId: { userId: user.id, dealId: id } } }),
    tab === "execute" ? db.supplier.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    tab === "file" ? db.contact.findMany({ where: { account: { deals: { some: { id } } } }, orderBy: { firstName: "asc" }, select: { id: true, firstName: true, lastName: true } }) : Promise.resolve([]),
  ]);
  if (!deal) notFound();
  // Localizar: the suppliers the company already worked with, ordered for THIS piece (only when that tab is open).
  const loc = tab === "locate" ? await locateOptions(id) : null;
  // Fuente: the reminder that a draft quote still has to follow what changed here.
  const adjustQuote = tab === "source" ? await quoteAdjustPending(id) : null;
  // What the current step still needs (the list under the path): quotes, customer POs and deliveries of this Need.
  const [stepQuotes, stepPos, stepDispatch, stepInstruction] = await Promise.all([
    db.quote.findMany({ where: { dealId: id }, orderBy: { createdAt: "desc" }, select: { ...optionSelect, solution: true, supplierCost: true, supplierSrc: true, leadMinDays: true, leadMaxDays: true, promiseText: true, lines: { select: { unitPrice: true } } } }),
    db.customerPO.findMany({ where: { dealId: id }, orderBy: { createdAt: "desc" }, select: { id: true, rejectedAt: true, acceptance: { select: { id: true } } } }),
    db.dispatchOrder.findMany({ where: { dealId: id }, select: { id: true, deliveredAt: true, cancelledAt: true } }),
    db.dispatchInstruction.findFirst({ where: { dealId: id, supersededAt: null }, select: { id: true } }),
  ]);
  // «Cancelar orden»: cancelled orders are not purchases in progress (journeyInclude leaves them out), but the Need
  // still shows them, each with its link, so their history and what they left to settle are one click away.
  const cancelledPos = tab === "execute" ? await db.supplierPO.findMany({ where: { dealId: id, cancelledAt: { not: null } }, orderBy: { cancelledAt: "asc" }, select: { id: true, code: true, cancelledAt: true, cancelReason: true, supplier: { select: { name: true } } } }) : [];
  const stepOpenConfs = (await db.supplierConfirmation.findMany({ where: { resolvedAt: null, supplierPo: { dealId: id, cancelledAt: null } }, select: { supplierPoId: true } })).map((c) => c.supplierPoId);
  // What the quote says about where to buy: SOLU only suggests a supplier from it; the person chooses. With several
  // options in front of the customer, the one they accepted.
  const spoBasis = tab === "execute" ? needQuote(stepQuotes.filter((x) => x.status === "ACCEPTED" || x.status === "PRESENTED"))?.supplyPrimary ?? null : null;

  // "What changed since my last visit": a new visit starts after 2 hours away.
  // The visit is recorded without making the page wait for the write.
  const nowTs = new Date();
  let since: Date | null = view?.prevSeenAt ?? null;
  const key = { userId_dealId: { userId: user.id, dealId: id } };
  const record = !view
    ? db.journeyView.create({ data: { userId: user.id, dealId: id, seenAt: nowTs } })
    : nowTs.getTime() - view.seenAt.getTime() > 2 * 3600e3
      ? ((since = view.seenAt), db.journeyView.update({ where: key, data: { prevSeenAt: view.seenAt, seenAt: nowTs } }))
      : db.journeyView.update({ where: key, data: { seenAt: nowTs } });
  record.catch(() => {});

  const J = buildJourney(deal, i, user.id, since);
  const editable = canEdit(user, deal.ownerId);
  // "Calcular impuestos con IA" on the cost sheet: today's saved values and the last check of this Need.
  const duty = tab === "source" && editable ? await dutyBlock(deal.id) : null;
  const dhl = tab === "source" && editable ? await dhlBlock(deal.id) : null;
  // «Investigar el precio de mercado»: the saved pieces and the last research of this Need.
  const price = tab === "source" && editable ? await priceBlock(deal.id) : null;
  // Localizar (owner, 2026-12-07): the purchase market study in one line, and the tariff heading and restrictions check.
  const [study, tariff] = tab === "locate" ? await Promise.all([studyGlance(deal.id), tariffBlock(deal.id)]) : [null, null];
  const self = `/deals/${deal.id}`;
  const backUrl = tab === "resumen" ? self : `${self}?tab=${tab}`;

  const nowB = new Date(Date.now() - 5 * 3600e3);
  const todayStr = nowB.toISOString().slice(0, 10);
  const tomorrowStr = new Date(nowB.getTime() + 864e5).toISOString().slice(0, 10);

  const tabLabel: Record<TabKey, string> = {
    resumen: t("Resumen", "Summary"),
    need: t("Necesidad", "Need"),
    locate: t("Localizar", "Locate"),
    source: t("Fuente", "Source"),
    quote: t("Cotización", "Quote"),
    execute: t("Ejecución", "Execute"),
    finance: t("Finanzas", "Finance"),
    file: t("Expediente", "Business File"),
    result: t("Resultado", "Result"),
  };
  const shown = TAB_ORDER.filter((k) => k === "resumen" || J.has[k as Exclude<TabKey, "resumen">] || k === tab);
  const later = TAB_ORDER.filter((k) => !shown.includes(k));

  const sellerErr: Record<string, string> = {
    "vendedor-inactivo": t("Esa empresa aún no está activa: Gerencia debe completar sus datos en Comercial → Configuración → Empresas que venden.", "That company isn't active yet: Management must complete its details in Commercial → Setup → Selling companies."),
    "vendedor-fijo": t("El cliente ya vio una cotización de esta empresa (o hay factura): la empresa que vende ya no cambia en esta Necesidad.", "The customer already saw a quote from this company (or there's an invoice): the seller no longer changes on this Need."),
    vendedor: t("Empresa no válida.", "Invalid company."),
    permiso: t("No tienes permiso para cambiar esta Necesidad.", "You don't have permission to change this Need."),
  };
  const okMsg: Record<string, string> = {
    anticipada: t("Listo: el aviso de llegada quedó cerrado y anotado en esta Necesidad.", "Done: the arrival notice is closed and noted on this Need."),
    localizada: t("Pieza localizada. Lo que sigue es la Fuente: de dónde sale y cuánto cuesta.", "Piece located. Next is the Source: where it comes from and what it costs."),
    pieza: t("Guardado.", "Saved."),
    "sin-pieza": t("Para marcarla localizada hace falta el producto, y su número de parte o una foto.", "To mark it located it needs the product, and its part number or a photo."),
    "sin-localizar": t("La pieza volvió a quedar sin localizar.", "The piece is back to not located."),
    "borrador-descartado": t("Borrador de cotización descartado. Quedó en «Versiones anteriores y opciones cerradas» y anotado en esta Necesidad.", "Draft quote discarded. It is under “Previous versions and closed options” and noted on this Need."),
    "orden-descartada": t("Borrador de orden al proveedor descartado. Quedó anotado en esta Necesidad.", "Draft supplier order discarded. It was noted on this Need."),
    creada: t("Necesidad creada. Completa el resultado deseado y, cuando sepas de dónde conseguirlo, sigue con la pestaña Fuente.", "Need created. Complete the desired result and, once you know where to get it, continue with the Source tab."),
    correo: t("Correo enviado al cliente desde la cuenta de la empresa. Quedó registrado en la Necesidad.", "Email sent to the customer from the company account. It's logged on the Need."),
    "correo-interno": t("Guardado solo para uso interno: quedó como nota en la historia de la Necesidad. Al cliente no se le envió nada.", "Kept for internal use only: it is a note in the Need's history. Nothing was sent to the customer."),
    archivos: t("Archivos guardados en la Necesidad.", "Files saved on the Need."),
    "archivos-parte": t("Se guardaron algunos archivos. Los demás no: solo fotos o PDF de hasta 5 MB.", "Some files were saved. The rest weren't: only photos or PDFs up to 5 MB."),
    "archivos-nada": t("No se guardó ningún archivo: solo fotos o PDF de hasta 5 MB, máximo 20 por Necesidad.", "No file was saved: only photos or PDFs up to 5 MB, 20 per Need at most."),
    "archivo-quitado": t("Archivo quitado.", "File removed."),
    vendedor: t("Empresa que vende actualizada.", "Selling company updated."),
    mercado: t("Necesidad creada. Ya trae lo que Mercado sabía: no hace falta volver a escribirlo.", "Need created. It already carries what Mercado knew: no need to retype it."),
    need: t("Necesidad guardada.", "Need saved."),
    promise: t("Promesa al cliente guardada. Queda en «Qué cambió».", "Customer promise saved. It shows in “What changed”."),
    source: t("Fuente y costos guardados.", "Source and costs saved."),
    quote: t("Cotización guardada.", "Quote saved."),
    "quote-sent": t("Cotización marcada como enviada.", "Quote marked as sent."),
    eta: t("ETA del transportista registrada. SOLU recalculó su fecha esperada.", "Carrier ETA recorded. SOLU recalculated its expected date."),
    confirmed: t("Hecho confirmado.", "Fact confirmed."),
    result: t("Resultado guardado.", "Result saved."),
    file: t("Expediente guardado.", "Business file saved."),
    seen: t("Listo: los cambios quedan marcados como vistos.", "Done: changes marked as seen."),
    siguiente: t("Siguiente movimiento guardado.", "Next movement saved."),
    espera: t("Espera con control guardada.", "Controlled wait saved."),
    hecho: t("Movimiento hecho y registrado.", "Movement done and logged."),
    pospuesto: t(`Pospuesto al ${sp.d ?? ""}.`, `Postponed to ${sp.d ?? ""}.`),
    registrado: t("Registrado en la Necesidad.", "Logged on the Need."),
    promesa: t("Promesa de pago registrada.", "Payment promise recorded."),
    reservado: t(`Tiempo reservado a las ${sp.t ?? ""}.`, `Time reserved at ${sp.t ?? ""}.`),
    agendado: t(`Agendado a las ${sp.t ?? ""}.`, `Scheduled at ${sp.t ?? ""}.`),
    "sin-dato": t("Escribe un movimiento o lo que esperas.", "Write a movement or what you're waiting for."),
    "sin-fecha": t("Elige una fecha.", "Pick a date."),
    "envio-sin-dato": t("Escribe el transportista del envío.", "Write the shipment's carrier."),
  };

  const H = ({ tb = tab }: { tb?: TabKey }) => (
    <>
      <input type="hidden" name="tab" value={tb} />
      <input type="hidden" name="back" value={tb === "resumen" ? self : `${self}?tab=${tb}`} />
    </>
  );
  const QA = ({ label, children, wide, right, cls = "" }: { label: React.ReactNode; children: React.ReactNode; wide?: boolean; right?: boolean; cls?: string }) => (
    <details className={`qa ${cls}`}>
      <summary className="qa-btn">{label}</summary>
      <div className={`qa-pop${wide ? " wide" : ""}${right ? " right" : ""}`}>{children}</div>
    </details>
  );
  const toneCls = (tn: Tone) => (tn === "risk" ? "risk" : tn === "move" ? "attn" : tn === "clarity" ? "info" : tn === "ok" ? "ok" : "wait");
  const dateMono = (d: Date | null | undefined) => (d ? i.dateShort(d) : "—");

  // ---------- Reusable pieces ----------
  const FactForm = ({ phase, tb = tab, label = t("+ Agregar un hecho", "+ Add a fact") }: { phase: string; tb?: TabKey; label?: string }) =>
    !editable ? null : (
      <QA label={label} wide>
        <form action={logHappened.bind(null, deal.id)} className="qa-form">
          <H tb={tb} />
          <input type="hidden" name="phase" value={phase} />
          <b>{t("¿Qué sabemos?", "What do we know?")}</b>
          <input name="subject" required maxLength={200} placeholder={t("Ej.: el cliente necesita 2 bombas de respaldo", "E.g.: customer needs 2 backup pumps")} />
          <div className="qa-row">
            <select name="type" defaultValue="NOTE" aria-label={t("Tipo", "Type")}>
              <option value="NOTE">{t("Nota", "Note")}</option>
              <option value="CALL">{t("Llamada", "Call")}</option>
              <option value="EMAIL">{t("Correo", "Email")}</option>
              <option value="MEETING">{t("Reunión", "Meeting")}</option>
            </select>
            <input name="occurredAt" type="date" defaultValue={todayStr} aria-label={t("Fecha", "Date")} />
          </div>
          <ValueKindSelect es={i.es} />
          <label>{t("Fuente (quién o qué lo dice)", "Source (who or what says so)")}<input name="source" maxLength={200} placeholder={t("Ej.: correo de Carlos Duarte", "E.g.: email from Carlos Duarte")} /></label>
          <label className="chk"><input type="checkbox" name="uncertain" value="1" /> {t("Aún no está confirmado", "Not confirmed yet")}</label>
          <button type="submit">{t("Guardar en la Necesidad", "Save to the Need")}</button>
        </form>
      </QA>
    );

  const PhaseLog = ({ phase, title, empty }: { phase: string; title: string; empty: string }) => {
    const rows = deal.activities.filter((a) => a.phase === phase);
    return (
      <section className="jblock">
        <div className="jbh"><b>{title}</b><span className="grow" /><FactForm phase={phase} /></div>
        {rows.length === 0 ? <p className="quiet-p">{empty}</p> : (
          <div className="facts">
            {rows.map((a) => (
              <div key={a.id} className={`fact${a.uncertain ? " uncertain" : ""}`}>
                <div>{a.subject}{a.body && <span className="muted"> — {a.body}</span>}</div>
                <span className="when">{i.day(a.occurredAt)} · {a.source ?? `${typeLabel(i, a.type)} · ${a.user.name}`}</span>
                {a.uncertain && editable && (
                  <div className="frow">
                    <span className="sig dash">{t("Sin confirmar", "Unconfirmed")}</span>
                    <QA label={t("Confirmar manualmente", "Confirm manually")}>
                      <form action={confirmFact.bind(null, a.id)} className="qa-form">
                        <H />
                        <label>{t("¿Quién lo confirmó?", "Who confirmed it?")}<input name="source" defaultValue={a.source ?? ""} placeholder={t("Ej.: llamada con el cliente", "E.g.: call with the customer")} /></label>
                        <button type="submit">{t("Confirmar", "Confirm")}</button>
                      </form>
                    </QA>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    );
  };

  const CarrierForm = ({ po, label }: { po: (typeof deal.supplierPos)[number]; label: string }) =>
    !editable ? null : (
      <QA label={label} wide>
        <form action={setCarrierEta.bind(null, po.id)} className="qa-form">
          <H />
          <b>{t(`ETA del transportista · ${po.code}`, `Carrier ETA · ${po.code}`)}</b>
          <div className="qa-row">
            <input name="carrierName" defaultValue={po.carrierName ?? ""} placeholder={t("Transportista", "Carrier")} aria-label={t("Transportista", "Carrier")} />
            <input name="tracking" defaultValue={po.tracking ?? ""} placeholder={t("Guía", "Tracking")} aria-label={t("Guía", "Tracking")} />
          </div>
          <label>{t("Fecha que da el transportista", "Date the carrier gives")}<input name="carrierEta" type="date" defaultValue={dayInput(po.carrierEta)} required /></label>
          <label>{t("Fuente", "Source")}<input name="carrierEtaSource" placeholder={t("Ej.: tracking web, correo del agente", "E.g.: tracking site, agent email")} /></label>
          <span className="src">{t("Es la verdad del transportista. SOLU calcula aparte cuándo lo tiene el cliente.", "This is the carrier's truth. SOLU separately calculates when the customer has it.")}</span>
          <button type="submit">{t("Guardar ETA", "Save ETA")}</button>
        </form>
      </QA>
    );

  const PromiseForm = ({ label = t("Cambiar promesa", "Change promise") }: { label?: string }) =>
    !editable ? null : (
      <QA label={label} wide right>
        <form action={savePromise.bind(null, deal.id)} className="qa-form">
          <H />
          <label>{t("Qué le prometimos", "What we promised")}<input name="promiseText" maxLength={300} defaultValue={deal.promiseText ?? ""} placeholder={t("Ej.: 2 bombas instaladas en planta", "E.g.: 2 pumps installed on site")} /></label>
          <label>{t("Para cuándo", "By when")}<input name="promisedDate" type="date" defaultValue={dayInput(deal.promisedDate)} /></label>
          <label>{t("Fuente del cambio", "Source of the change")}<input name="source" placeholder={t("Ej.: acordado en llamada con Carlos", "E.g.: agreed on a call with Carlos")} /></label>
          {deal.promisedDate && <label>{t("Si cambia la fecha: por qué", "If the date changes: why")}<select name="changeCause" defaultValue=""><option value="">{t("— elige la causa —", "— choose the cause —")}</option>{CAUSE_KEYS.map((c) => <option key={c} value={c}>{causeLabel(t, c)}</option>)}</select></label>}
          <span className="src">{t("La promesa es lo que dijimos al cliente. No cambia sola cuando cambia la ETA.", "The promise is what we told the customer. It doesn't change by itself when the ETA does.")}</span>
          <button type="submit">{t("Guardar promesa", "Save promise")}</button>
        </form>
      </QA>
    );

  const NeedForm = ({ inline }: { inline?: boolean }) => {
    const form = (
      <form action={saveNeed.bind(null, deal.id)} className={inline ? "stack jform" : "qa-form"}>
        <H />
        <label id={inline ? "resultado-deseado" : undefined} className={!deal.desiredResult ? "req-miss" : undefined}>{t("Resultado deseado: qué quiere lograr el cliente", "Desired result: what the customer wants to achieve")}{!deal.desiredResult && <span className="req-tag">{t("Obligatorio para pasar al siguiente paso", "Required to move to the next step")}</span>}<textarea name="desiredResult" defaultValue={deal.desiredResult ?? ""} rows={2} placeholder={t("Ej.: que la línea 2 no pare más de 4 horas por falla de bomba", "E.g.: line 2 never stops more than 4 hours for a pump failure")} /></label>
        <label>{t("Qué se necesita (especificaciones)", "What is needed (specifications)")}<textarea name="needSpecs" defaultValue={deal.needSpecs ?? ""} rows={3} placeholder={t("Ej.: 2 bombas dosificadoras 50 L/h, 10 bar, acero 316", "E.g.: 2 dosing pumps 50 L/h, 10 bar, 316 steel")} /></label>
        <div className="qa-row">
          <label style={{ flex: "1 1 140px" }}>{t("Lo necesita para", "Needed by")}<input name="neededBy" type="date" defaultValue={dayInput(deal.neededBy)} /></label>
          <label style={{ flex: "2 1 200px" }}>{t("Cómo se mide el éxito", "How success is measured")}<input name="successMeasure" defaultValue={deal.successMeasure ?? ""} placeholder={t("Ej.: 0 paradas en 90 días", "E.g.: 0 stops in 90 days")} /></label>
        </div>
        <label>{t("Qué le cuesta no resolverlo", "What it costs not to solve it")}<input name="impactIfNot" defaultValue={deal.impactIfNot ?? ""} placeholder={t("Ej.: USD 8.000 por día de línea parada", "E.g.: USD 8,000 per day of downtime")} /></label>
        {inline && <label>{t("Máquina o equipo del cliente", "Customer's machine or equipment")}<input name="machine" maxLength={200} defaultValue={deal.machine ?? ""} placeholder={t("Ej.: envasadora Krones línea 3", "E.g.: Krones filler, line 3")} /></label>}
        {inline && <label>{t("Observaciones (uso interno)", "Notes (internal use)")}<textarea name="internalNotes" rows={3} maxLength={2000} defaultValue={deal.internalNotes ?? ""} placeholder={t("Solo para el equipo: nunca se imprime ni se envía al cliente", "For the team only: never printed or sent to the customer")} /></label>}
        <button type="submit">{t("Guardar necesidad", "Save need")}</button>
      </form>
    );
    if (inline) return (
      <>
        {form}
        <div id="archivos" style={{ marginTop: 16, scrollMarginTop: 90 }}>
          <div className="jbh"><b>{t("FOTOS Y ARCHIVOS", "PHOTOS AND FILES")}</b><span className="grow" /><span className="src">{t("placa, plano, la solicitud del cliente", "nameplate, drawing, the customer's request")}</span></div>
          {deal.files.length === 0 ? <p className="quiet-p">{t("Sin archivos todavía.", "No files yet.")}</p> : (
            <ul className="plain small">
              {deal.files.map((f) => (
                <li key={f.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <a href={`/deals/${deal.id}/archivo/${f.id}`} target="_blank" rel="noopener">{f.name}</a>
                  <span className="src">{f.size >= 1048576 ? `${(f.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`} · {f.uploadedByName ?? "—"} · {i.day(f.createdAt)}</span>
                  {editable && <form action={removeNeedFile.bind(null, deal.id, f.id)} style={{ display: "inline" }}><button type="submit" className="link small" data-confirm={t("¿Quitar este archivo?", "Remove this file?")}>{t("Quitar", "Remove")}</button></form>}
                </li>
              ))}
            </ul>
          )}
          {editable && (
            <form action={addNeedFiles.bind(null, deal.id)} className="inline" style={{ marginTop: 8, alignItems: "flex-end" }}>
              <label>{t("Agregar fotos o PDF (hasta 5 MB cada uno)", "Add photos or PDFs (up to 5 MB each)")}<input name="files" type="file" multiple required accept="image/*,application/pdf" /></label>
              <button type="submit" className="secondary">{t("Subir archivos", "Upload files")}</button>
            </form>
          )}
          {editable && <p style={{ marginTop: 10 }}><Link className="qa-btn" href={`/correo/nuevo?tpl=ACK&id=${deal.id}`}>{t("Enviar al cliente «Recibimos su solicitud»", "Send the customer “We received your request”")}</Link> <span className="src">{t("correo ya escrito, con el número de la Necesidad; ahí marcas qué archivos van adjuntos", "email already written, with the Need's number; there you tick which files go attached")}</span></p>}
        </div>
      </>
    );
    return !editable ? null : <QA label={deal.desiredResult ? t("Editar", "Edit") : t("Escribir resultado deseado", "Write desired result")} wide>{form}</QA>;
  };

  const ForwardActions = () => {
    if (!editable || J.lost) return null;
    const title = deal.nextMove ?? deal.waitingFor ?? "";
    return (
      <div className="qa-bar">
        {J.forward.mode !== "none" && (
          <QA label={J.forward.mode === "wait" ? t("✓ Ya llegó", "✓ It arrived") : t("✓ Hecho", "✓ Done")} wide>
            <form action={doneAndNext.bind(null, deal.id)} className="qa-form">
              <H />
              <b>{J.forward.mode === "wait" ? t("Llegó lo que esperabas. ¿Qué sigue?", "What you waited for arrived. What's next?") : t("Hecho. ¿Qué sigue?", "Done. What's next?")}</b>
              <label>{t("Qué pasó (opcional)", "What happened (optional)")}<input name="note" /></label>
              <label>{t("Siguiente movimiento", "Next move")}<input name="nextMove" defaultValue={J.suggestion?.what ?? ""} /></label>
              <label>{t("o quedo esperando a…", "or I'm now waiting for…")}<input name="waitingFor" /></label>
              <label>{t("Para el / hasta el", "On / until")}<input name="nextDate" type="date" defaultValue={tomorrowStr} /></label>
              <button type="submit">{t("Guardar", "Save")}</button>
            </form>
          </QA>
        )}
        <QA label={J.forward.mode === "none" ? t("Definir qué sigue", "Set what's next") : t("Cambiar", "Change")} wide>
          <form action={defineNext.bind(null, deal.id)} className="qa-form">
            <H />
            <label>{t("Siguiente movimiento", "Next move")}<input name="nextMove" defaultValue={deal.nextMove ?? (J.forward.mode === "none" ? J.suggestion?.what ?? "" : "")} /></label>
            <label>{t("o quedo esperando a…", "or I'm waiting for…")}<input name="waitingFor" defaultValue={deal.waitingFor ?? ""} /></label>
            <label>{t("Para el / hasta el", "On / until")}<input name="nextDate" type="date" defaultValue={dayInput(deal.nextMoveDate ?? deal.waitingUntil) || todayStr} /></label>
            <button type="submit">{t("Guardar", "Save")}</button>
          </form>
        </QA>
        {J.forward.mode !== "none" && (
          <QA label={J.forward.mode === "wait" ? t("Extender espera", "Extend wait") : t("Posponer", "Postpone")}>
            <form action={postpone.bind(null, deal.id)} className="qa-form">
              <H />
              <div className="qa-row">
                <button type="submit" name="days" value="1" className="secondary">{t("Mañana", "Tomorrow")}</button>
                <button type="submit" name="days" value="3" className="secondary">{t("3 días", "3 days")}</button>
                <button type="submit" name="days" value="7" className="secondary">{t("1 semana", "1 week")}</button>
              </div>
              <div className="qa-row"><input name="date" type="date" defaultValue={tomorrowStr} /><button type="submit">{t("A esa fecha", "To that date")}</button></div>
            </form>
          </QA>
        )}
        {J.forward.mode === "move" && (
          <QA label={t("Agendar", "Schedule")}>
            <div className="qa-form">
              {user.outlookConnectedAt && (
                <form action={scheduleMove.bind(null, deal.id, title)}>
                  <input type="hidden" name="back" value={backUrl} />
                  <button type="submit" className="wide">{t("Primer espacio libre", "First free slot")}</button>
                </form>
              )}
              <form action={scheduleMoveAt.bind(null, deal.id, title)} className="qa-form">
                <input type="hidden" name="back" value={backUrl} />
                <b>{t("o a esta hora", "or at this time")}</b>
                <div className="qa-row">
                  <input name="date" type="date" defaultValue={dayInput(deal.nextMoveDate) || todayStr} required />
                  <input name="time" type="time" defaultValue="09:00" step={900} required />
                  <select name="minutes" defaultValue="30" aria-label={t("Duración", "Duration")}>{[15, 30, 45, 60, 90].map((x) => <option key={x} value={x}>{x} min</option>)}</select>
                </div>
                <button type="submit" className="secondary">{t("Agendar", "Schedule")}</button>
              </form>
            </div>
          </QA>
        )}
        <QA label={t("Registrar lo que pasó", "Log what happened")}>
          <form action={logHappened.bind(null, deal.id)} className="qa-form">
            <H />
            <select name="type" defaultValue="CALL" aria-label={t("Tipo", "Type")}>
              <option value="CALL">{t("Llamada", "Call")}</option>
              <option value="EMAIL">{t("Correo", "Email")}</option>
              <option value="MEETING">{t("Reunión", "Meeting")}</option>
              <option value="NOTE">{t("Nota", "Note")}</option>
            </select>
            <input name="subject" required placeholder={t("Qué pasó, en una línea", "What happened, in one line")} />
            <ValueKindSelect es={i.es} />
            <button type="submit">{t("Registrar", "Log")}</button>
          </form>
        </QA>
      </div>
    );
  };

  // ---------- Blocks ----------
  const ThreeTruths = () => (
    <section className="truths" aria-label={t("Tres verdades", "Three truths")}>
      <div className="truth">
        <span className="k">{t("ETA del transportista", "Carrier ETA")}</span>
        {J.carrier ? (
          <>
            <b className="tv">{dateMono(J.carrier.date)}</b>
            <span className="tsub">{J.carrier.fallback ? t("Aún no hay ETA del transportista; esta es la del proveedor", "No carrier ETA yet; this is the supplier's") : J.carrier.who}</span>
            <span className="src">{J.carrier.src}{J.carrier.reportedAt ? ` · ${t("reportada", "reported")} ${i.day(J.carrier.reportedAt)}` : ""}</span>
            {(J.carrier.stale || J.carrier.late) && <span className="sig dash">{J.carrier.late ? t("Fecha pasada sin llegada", "Date passed, not arrived") : t("Desactualizada", "Out of date")}</span>}
            {J.carrier.ship ? <Link className="qa-btn" href={`/logistica/${J.carrier.ship.id}`}>{t(`Ver envío ${J.carrier.ship.code}`, `See shipment ${J.carrier.ship.code}`)}</Link>
              : J.carrier.po && <CarrierForm po={J.carrier.po} label={J.carrier.fallback ? t("Registrar ETA del transportista", "Record carrier ETA") : t("Actualizar ETA", "Update ETA")} />}
          </>
        ) : (
          <>
            <b className="tv muted">—</b>
            <span className="tsub">{deal.supplierPos.length ? (deal.supplierPos.every((p) => p.receivedAt) ? t("Todo llegó a bodega", "Everything arrived") : t("Sin ETA todavía", "No ETA yet")) : t("Sin compra todavía", "No purchase yet")}</span>
            {deal.shipments.length > 0 ? <Link className="qa-btn" href={`/logistica/${deal.shipments[deal.shipments.length - 1].id}`}>{t("Ver envío", "See shipment")}</Link>
              : J.won && <Link className="qa-btn" href={`${self}?tab=execute#envios`}>{t("Registrar envío", "Record shipment")}</Link>}
          </>
        )}
      </div>
      <div className="truth solu">
        <span className="k"><Spark s={11} /> {t("SOLU espera", "SOLU expected")}</span>
        <b className="tv">{J.expected.date ? `${J.expected.done ? "" : "≈ "}${dateMono(J.expected.date)}` : "—"}</b>
        <span className="tsub">{J.expected.done ? t("Entregado", "Delivered") : t("Cuándo lo tiene el cliente", "When the customer has it")}</span>
        <span className="src">{J.expected.calc}</span>
      </div>
      <div className={`truth promise ${J.promiseState.tone}`}>
        <span className="k">{t("Promesa al cliente", "Customer promise")}</span>
        <b className="tv">{dateMono(J.promise.date)}</b>
        <span className="tsub">{J.promise.text ?? t("Sin texto de promesa", "No promise text")}</span>
        <span className={`sig ${toneCls(J.promiseState.tone)}`}>{J.promiseState.text}</span>
        <PromiseForm label={J.promise.date ? t("Cambiar promesa", "Change promise") : t("Registrar promesa", "Record promise")} />
      </div>
    </section>
  );

  const NowFacts = () => (
    <section className="jblock">
      <div className="jbh"><b>{t("AHORA", "NOW")}</b><span>{t("hechos con fecha y fuente", "facts with date and source")}</span><span className="grow" /><FactForm phase="now" /></div>
      {J.nowFacts.length === 0 ? <p className="quiet-p">{t("Aún no hay hechos registrados. Agrega lo primero que sepas del cliente.", "No facts recorded yet. Add the first thing you know about the customer.")}</p> : (
        <div className="facts">
          {J.nowFacts.map((f) => (
            <div key={f.key} className={`fact${f.uncertain ? " uncertain" : ""}`}>
              <div>{f.text}</div>
              <span className="when">{f.when ? i.day(f.when) : "—"} · {f.src}</span>
              {f.uncertain && editable && (
                <div className="frow">
                  <span className="sig dash">{t("Por confirmar", "To confirm")}</span>
                  {f.poId && <CarrierForm po={deal.supplierPos.find((p) => p.id === f.poId)!} label={t("Confirmar manualmente", "Confirm manually")} />}
                  {f.activityId && (
                    <QA label={t("Confirmar manualmente", "Confirm manually")}>
                      <form action={confirmFact.bind(null, f.activityId)} className="qa-form">
                        <H />
                        <label>{t("¿Quién lo confirmó?", "Who confirmed it?")}<input name="source" /></label>
                        <button type="submit">{t("Confirmar", "Confirm")}</button>
                      </form>
                    </QA>
                  )}
                  {f.poId && (
                    <form action={setNextMove.bind(null, deal.id)}>
                      <H />
                      <input type="hidden" name="nextMove" value={t("Pedir ETA actualizada al transportista", "Ask the carrier for an updated ETA")} />
                      <input type="hidden" name="nextMoveDate" value={todayStr} />
                      <button type="submit" className="qa-btn">{t("Pedir actualización", "Ask for an update")}</button>
                    </form>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const Forward = () => (
    <section className="jblock">
      <div className="jbh"><b>{t("ADELANTE", "FORWARD")}</b><span>{t("siguiente movimiento útil", "next useful movement")}</span></div>
      <div className="nm">
        {J.forward.mode === "wait" ? (
          <>
            <span className="k">{t("Esperando con control", "Waiting with control")}</span>
            <p className="what">{J.forward.what}</p>
            <div className="wwc">
              <span>{t("Revisar el", "Check on")}</span><span className={`until${J.forward.late ? " risk-t" : ""}`}>{dateMono(J.forward.date)}</span>
              <span className="trig">{J.forward.late ? t("La espera venció: aparece en Mi Día hasta que la resuelvas.", "The wait expired: it shows in Mi Día until you resolve it.") : t("Si no llega para esa fecha, aparece en Mi Día.", "If it hasn't arrived by then, it shows in Mi Día.")}</span>
            </div>
          </>
        ) : J.forward.mode === "move" ? (
          <>
            <span className="k">{t("Siguiente movimiento", "Next movement")} · {deal.owner.name}</span>
            <p className="what">{J.forward.what}</p>
            <p className={`why${J.forward.late ? " risk-t" : ""}`}>{J.forward.date ? i.date(J.forward.date) : t("sin fecha", "no date")}{J.forward.late ? t(" · se pasó la fecha", " · date has passed") : ""}</p>
          </>
        ) : J.suggestion ? (
          <>
            <span className="ai-note"><Spark /> {t("Nadie definió qué sigue · SOLU sugiere", "Nobody defined what's next · SOLU suggests")}</span>
            <p className="what">{J.suggestion.what}</p>
            <p className="why">{J.suggestion.why}</p>
            {editable && (
              <form action={setNextMove.bind(null, deal.id)} className="actions">
                <H />
                <input type="hidden" name="nextMove" value={J.suggestion.what} />
                <input type="hidden" name="nextMoveDate" value={todayStr} />
                <button type="submit" className="sm">{t("Usar como siguiente movimiento", "Use as next movement")}</button>
                {J.suggestion.tab !== tab && <Link className="btn secondary sm" href={`${self}?tab=${J.suggestion.tab}`}>{t(`Ir a ${tabLabel[J.suggestion.tab]}`, `Go to ${tabLabel[J.suggestion.tab]}`)}</Link>}
              </form>
            )}
          </>
        ) : (
          <p className="why">{J.lost ? t("Necesidad cerrada.", "Need closed.") : t("Resultado logrado. No hace falta un movimiento.", "Result achieved. No movement needed.")}</p>
        )}
        {J.forward.mode !== "none" && J.suggestion && J.suggestion.what !== J.forward.what && (
          <span className="src"><Spark s={10} /> {t("SOLU también ve:", "SOLU also sees:")} {J.suggestion.what}</span>
        )}
        <ForwardActions />
      </div>
    </section>
  );

  const Timeline = () => {
    const T = J.timeline;
    const spaced = <X extends { left: number }>(arr: X[]) => {
      let last = -100;
      return [...arr].sort((a, b) => a.left - b.left).map((m) => { const show = m.left - last >= 10; if (show) last = m.left; return { ...m, show }; });
    };
    const side = (l: number) => (l > 88 ? " r" : l < 10 ? " l" : "");
    return (
      <section className="jblock">
        <div className="jbh"><b>{t("LÍNEA DE TIEMPO", "TIMELINE")}</b><span>{t("lo real, lo esperado y lo prometido, por separado", "real, expected and promised, kept apart")}</span></div>
        <div className="tl-wrap">
          <div className="tl">
            <span />
            <div className="lane days">
              {T.ticks.map((k) => <span key={k.left} className="day" style={{ left: `${k.left}%` }}>{k.label}</span>)}
              <span className="now-k" style={{ left: `${T.nowLeft}%` }}>{t("HOY", "TODAY")}</span>
            </div>
            <span className="lane-k">{t("Real", "Real")}</span>
            <div className="lane">
              {T.ticks.map((k) => <span key={k.left} className="grid-line" style={{ left: `${k.left}%` }} />)}
              <span className="now-line" style={{ left: `${T.nowLeft}%` }} />
              {spaced(T.real).map((m, k) => (
                <span key={k}>
                  <span className="mk actual" style={{ left: `${m.left}%` }} title={`${m.label} · ${i.day(m.date)}`} />
                  {m.show && <span className={`lbl${side(m.left)}`} style={{ left: `${m.left}%` }}><b>{m.label}</b>{i.day(m.date)}</span>}
                </span>
              ))}
              {T.real.length === 0 && <span className="lane-empty">{t("Aún sin hitos reales", "No real milestones yet")}</span>}
            </div>
            <span className="lane-k">{t("Esperado", "Expected")}</span>
            <div className="lane">
              {T.ticks.map((k) => <span key={k.left} className="grid-line" style={{ left: `${k.left}%` }} />)}
              <span className="now-line" style={{ left: `${T.nowLeft}%` }} />
              {spaced(T.expected).map((m, k) => (
                <span key={k}>
                  <span className={`mk ${m.late ? "late" : "expected"}${m.kind === "solu" ? " solu" : ""}`} style={{ left: `${m.left}%` }} title={`${m.label} · ${i.day(m.date)}`} />
                  {m.show && <span className={`lbl${side(m.left)}`} style={{ left: `${m.left}%` }}><b>{m.label}</b>{i.day(m.date)}</span>}
                </span>
              ))}
              {T.expected.length === 0 && <span className="lane-empty">{t("Sin fecha esperada todavía", "No expected date yet")}</span>}
            </div>
            <span className="lane-k">{t("Promesa", "Promise")}</span>
            <div className="lane">
              {T.ticks.map((k) => <span key={k.left} className="grid-line" style={{ left: `${k.left}%` }} />)}
              <span className="now-line" style={{ left: `${T.nowLeft}%` }} />
              {T.promise ? (
                <>
                  <span className="goal" style={{ left: `${T.promise.left}%` }} title={i.day(T.promise.date)} />
                  <span className={`lbl${side(T.promise.left)}`} style={{ left: `${T.promise.left}%` }}><b>{t("Prometido", "Promised")}</b>{i.day(T.promise.date)}</span>
                </>
              ) : <span className="lane-empty">{t("Sin fecha prometida", "No promised date")}</span>}
            </div>
          </div>
        </div>
        <div className="legend">
          <span><i className="lg actual" />{t("Pasó", "Happened")}</span>
          <span><i className="lg expected" />{t("Esperado", "Expected")}</span>
          <span><i className="lg late" />{t("Después de la promesa", "After the promise")}</span>
          <span><i className="lg lg-goal" />{t("Promesa", "Promise")}</span>
        </div>
      </section>
    );
  };

  const Risk = () =>
    !J.risk ? null : (
      <section className="jrisk" role="alert">
        <h3>{J.risk.title}</h3>
        <dl>
          <dt>{t("Por qué", "Why")}</dt><dd>{J.risk.why}</dd>
          <dt>{t("Impacto", "Impact")}</dt><dd>{J.risk.impact}</dd>
          <dt>{t("Qué falta", "Missing")}</dt><dd>{J.risk.missing}</dd>
          <dt>{t("Quién", "Who")}</dt><dd>{J.risk.who}</dd>
          <dt>{t("Opciones", "Options")}</dt><dd><ol>{J.risk.options.map((o) => <li key={o}>{o}</li>)}</ol></dd>
        </dl>
      </section>
    );

  const DesiredResult = () => (
    <section className="result">
      <div>
        <span className="k">{t("Resultado deseado", "Desired result")}</span>
        <h2>{deal.desiredResult ?? <span className="muted">{t("Aún sin definir", "Not defined yet")}</span>}</h2>
        <ul>
          {deal.needSpecs && <li>{deal.needSpecs}</li>}
          {deal.successMeasure && <li>{t("Éxito =", "Success =")} {deal.successMeasure}</li>}
          {deal.neededBy && <li>{t("Lo necesita para el", "Needed by")} {i.day(deal.neededBy)}</li>}
          {deal.impactIfNot && <li>{t("No resolverlo cuesta:", "Not solving it costs:")} {deal.impactIfNot}</li>}
        </ul>
        <div style={{ marginTop: 8 }}><NeedForm /></div>
      </div>
      <div className="eva">
        <span>{t("Esperado", "Expected")}</span><span className="v">{deal.neededBy ? i.day(deal.neededBy) : deal.promisedDate ? i.day(deal.promisedDate) : "—"}</span>
        <span>{t("Real", "Actual")}</span>
        <span className="v">{deal.resultAchievedAt ? t(`Logrado ${i.day(deal.resultAchievedAt)}`, `Achieved ${i.day(deal.resultAchievedAt)}`) : J.fullyDelivered ? t("Entregado, sin confirmar resultado", "Delivered, result not confirmed") : t("En camino", "In progress")}</span>
        {deal.resultNote && <span className="full">«{deal.resultNote}»</span>}
        {J.risk && <span className="gap">{J.risk.why}</span>}
      </div>
    </section>
  );

  // ---------- Tab bodies ----------
  const Summary = () => (
    <>
      <DesiredResult />
      <ThreeTruths />
      <div className="jtwo">
        <NowFacts />
        <Forward />
      </div>
      <Timeline />
      <Risk />
    </>
  );

  const Need = () => (
    <>
      <section className="jblock">
        <div className="jbh"><b>{t("QUÉ NECESITA, CÓMO Y CUÁNDO", "WHAT IS NEEDED, HOW AND WHEN")}</b></div>
        {editable ? <NeedForm inline /> : <DesiredResult />}
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("TÉCNICO Y ALCANCE", "TECHNICAL & SCOPE")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/alcance`}>{t("Abrir", "Open")}</Link></div>
        <p className="quiet-p">{t("Qué pidió el cliente, qué necesita para que funcione y qué cotizamos. Si hay un «completo», un «kit» o un motor que quizás lleva reductor, aquí se aclara antes de presentar.", "What the customer asked, what it needs to work and what we quote. If there's a “complete”, a “kit” or a motor that may need a gearbox, it's clarified here before presenting.")}</p>
      </section>
      <MarketContext ctx={deal.needContext as NeedContext | null} t={t} day={i.day} />
      <PhaseLog phase="need" title={t("REGISTRO DE LA NECESIDAD", "NEED RECORD")} empty={t("Agrega lo que el cliente te cuenta: problema, contexto, quién decide, restricciones.", "Add what the customer tells you: problem, context, who decides, constraints.")} />
    </>
  );

  // What an internet search for this Need starts from: the part number if there is one, else the product's name.
  const webSearchFor = (deal.items.find((x) => x.code?.trim())?.code ?? deal.items[0]?.description ?? deal.title).trim().slice(0, 200);

  // ---------- Localizar: which exact piece it is, its photos, and where to look for it ----------
  const Locate = () => {
    const hasCode = deal.items.some((x) => !!x.code?.trim()), hasPhoto = deal.files.length > 0;
    const picked = loc?.options.find((o) => o.supplierId === deal.locatedSupplierId) ?? null;
    return (
      <>
        <section className="jblock" id="pieza">
          <div className="jbh"><b>{t("1 · LA PIEZA", "1 · THE PIECE")}</b><span className="grow" /><span className="src">{t("qué pide el cliente, con su número de parte", "what the customer asks for, with its part number")}</span></div>
          {deal.items.length === 0 ? <p className="small"><b className="risk-t">{t("Falta: el producto o repuesto que pide el cliente.", "Missing: the product or spare part the customer asks for.")}</b></p> : (
            <div className="tscroll"><table>
              <thead><tr><th>{t("Cant.", "Qty")}</th><th>{t("Descripción", "Description")}</th><th>{t("Número de parte", "Part number")}</th><th /></tr></thead>
              <tbody>{deal.items.map((it) => (
                <tr key={it.id}>
                  <td className="val">{it.qty}</td><td>{it.description}</td>
                  <td>{editable ? (
                    <form action={setItemCode.bind(null, deal.id, it.id)} className="qa-row" style={{ alignItems: "center" }}>
                      <input name="code" defaultValue={it.code ?? ""} maxLength={60} placeholder={t("Aún no se sabe", "Not known yet")} aria-label={t("Número de parte", "Part number")} className={it.code ? undefined : "need-in"} style={{ maxWidth: 200 }} />
                      <button type="submit" className="secondary sm" style={{ flex: "0 0 auto" }}>{t("Guardar", "Save")}</button>
                    </form>
                  ) : <span className="mono">{it.code ?? "—"}</span>}</td>
                  <td>{it.code && <Link className="link small" href={`/localizar?q=${encodeURIComponent(it.code)}&deal=${deal.id}`}>{t("Ver en el catálogo", "See in the catalogue")}</Link>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {deal.machine && <p className="small">{t("Máquina o equipo del cliente", "Customer's machine or equipment")}: <b>{deal.machine}</b></p>}
          {editable && (
            <details style={{ marginTop: 8 }} open={deal.items.length === 0}>
              <summary>{t("Agregar producto", "Add product")}</summary>
              <form action={addLocateItem.bind(null, deal.id)} className="inline">
                <label>{t("Cant.", "Qty")}<input name="qty" type="number" min="1" defaultValue="1" style={{ width: 70 }} /></label>
                <label>{t("Número de parte (si se sabe)", "Part number (if known)")}<input name="code" maxLength={60} style={{ width: 170 }} /></label>
                <label style={{ flex: 1 }}>{t("Descripción", "Description")}<input name="description" required maxLength={300} placeholder={t("Ej.: bomba dosificadora 50 L/h", "E.g.: dosing pump 50 L/h")} /></label>
                <button type="submit">{t("Agregar", "Add")}</button>
              </form>
            </details>
          )}
          <p className="src" style={{ marginTop: 8 }}>{t("¿No sabes el número de parte? Tómale una foto a la placa: en Localizar repuestos, «Leer placa desde foto» lee los números impresos.", "Don't know the part number? Take a photo of the nameplate: in Find parts, “Read nameplate from photo” reads the printed numbers.")} <Link href={`/localizar?deal=${deal.id}`}>{t("Abrir Localizar repuestos", "Open Find parts")} →</Link></p>
        </section>

        <NeedWebLeads dealId={deal.id} t={t} n2={i.n2} day={i.day} editable={editable} tab="locate" searchFor={webSearchFor} qty={deal.items.find((x) => x.code?.trim())?.qty ?? deal.items[0]?.qty ?? null} ok={sp.ok} err={sp.err} n={sp.n} />

        <section className="jblock" id="fotos">
          <div className="jbh"><b>{t("2 · FOTOS", "2 · PHOTOS")}</b><span className="grow" />{hasPhoto ? <span className="sig ok">{deal.files.length}</span> : <span className={`sig ${hasCode ? "wait" : "risk"}`}>{hasCode ? t("Recomendado", "Recommended") : t("Falta: foto o número de parte", "Missing: photo or part number")}</span>}</div>
          <p className="small muted">{t("La placa del equipo, la pieza por varios lados, el plano o el manual. Sirven para confirmar con el proveedor que es exactamente la misma, y se pueden adjuntar al correo del cliente.", "The equipment's nameplate, the piece from several sides, the drawing or the manual. They confirm with the supplier that it is exactly the same one, and can be attached to the customer's email.")}</p>
          {deal.files.length > 0 && (
            <ul className="loc-photos">
              {deal.files.map((f) => (
                <li key={f.id}>
                  <a href={`/deals/${deal.id}/archivo/${f.id}`} target="_blank" rel="noopener">
                    {f.mime.startsWith("image/") ? <img src={`/deals/${deal.id}/archivo/${f.id}`} alt={f.name} loading="lazy" /> : <span className="loc-pdf">PDF</span>}
                    <span>{f.name}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {editable && (
            <form action={addNeedFiles.bind(null, deal.id)} className="inline" style={{ marginTop: 8, alignItems: "flex-end" }}>
              <input type="hidden" name="back" value="locate" />
              <label>{t("Subir fotos o PDF (hasta 5 MB cada uno)", "Upload photos or PDFs (up to 5 MB each)")}<input name="files" type="file" multiple required accept="image/*,application/pdf" /></label>
              <button type="submit" className="secondary">{t("Subir fotos", "Upload photos")}</button>
            </form>
          )}
        </section>

        <section className="jblock" id="donde">
          <div className="jbh"><b>{t("3 · DÓNDE BUSCARLA", "3 · WHERE TO LOOK")}</b><span className="grow" /><span className="src">{t("proveedores con los que ya trabajamos, ordenados para esta pieza", "suppliers we already work with, ordered for this piece")}</span></div>
          {!loc || loc.options.length === 0 ? (
            <p className="small muted">{t(`Todavía no hay historia con ningún proveedor para ordenar (${loc?.totalSuppliers ?? 0} proveedores registrados). Cuando haya compras recibidas u ofertas guardadas, SOLU los ordena aquí.`, `There is no history with any supplier to order yet (${loc?.totalSuppliers ?? 0} suppliers on file). Once there are received purchases or saved offers, SOLU orders them here.`)}</p>
          ) : (
            <>
              {loc.codes.length === 0 && <p className="note attn">{t("Sin número de parte, SOLU solo puede ordenar por la historia general de cada proveedor. Escríbelo arriba y la lista se afina con quién ya vendió o cotizó esa referencia.", "With no part number, SOLU can only order by each supplier's general history. Type it above and the list narrows to who already sold or quoted that part.")}</p>}
              <ol className="loc-opts">
                {loc.options.slice(0, 8).map((o, n) => (
                  <li key={o.supplierId} className={o.supplierId === deal.locatedSupplierId ? "on" : undefined}>
                    <span className="pd-n" aria-hidden>{n + 1}</span>
                    <span className="pd-t">
                      <b><Link href={`/suppliers/${o.supplierId}`}>{o.name}</Link>{o.country ? <span className="src"> · {o.country}</span> : null}{n === 0 && <span className="sig ok" style={{ marginLeft: 8 }}>{t("Mejor opción con lo que sabemos", "Best option from what we know")}</span>}</b>
                      {o.reasons.map((r, k) => <span key={k} className="pd-d">{t(r.es, r.en)}</span>)}
                    </span>
                  </li>
                ))}
              </ol>
              {loc.options.length > 8 && <p className="src">{t(`y ${loc.options.length - 8} proveedor(es) más con historia`, `and ${loc.options.length - 8} more supplier(s) with history`)} · <Link href="/suppliers">{t("ver todos", "see all")}</Link></p>}
            </>
          )}
          <p className="small" style={{ marginTop: 8 }}>
            <Link className="qa-btn" href={`/localizar/rfq/nueva?deal=${deal.id}`}>{t("Pedir cotización a varios proveedores", "Request a quote from several suppliers")}</Link>{" "}
            <span className="src">{t("un correo por proveedor, ya escrito con las piezas de esta Necesidad", "one email per supplier, already written with this Need's pieces")}</span>
          </p>
        </section>

        {study && (
          <section className="jblock" id="estudio">
            <div className="jbh"><b>{t("ESTUDIO DE MERCADO DE COMPRA", "PURCHASE MARKET STUDY")}</b><span className="grow" />{study.last ? <span className="sig ok">{t(`Decisión guardada · ${i.date(study.last.createdAt)}`, `Decision saved · ${i.date(study.last.createdAt)}`)}</span> : study.priced >= 2 ? <span className="sig info">{t(`${study.priced} precios para comparar`, `${study.priced} prices to compare`)}</span> : <span className="sig wait">{t("Faltan precios para comparar", "Prices to compare are missing")}</span>}</div>
            <p className="small muted">{t("Todos los precios y la disponibilidad que SOLU ya tiene de esta pieza, lado a lado y en dólares: lo que nos cotizaron los proveedores, lo que pagamos antes y lo que publican los vendedores en internet. Sirve para decidir a quién comprarle y dejar escrito por qué.", "Every price and availability SOLU already holds for this piece, side by side and in dollars: what suppliers quoted us, what we paid before and what sellers publish on the internet. It helps decide who to buy from and leave written why.")}</p>
            <p className="small">
              {study.total === 0
                ? t("Todavía no hay opciones: busca la pieza en internet (arriba) o pide cotización a varios proveedores (bloque 3) y aparecerán aquí.", "There are no options yet: search the internet for the piece (above) or ask several suppliers for a quote (block 3) and they will appear here.")
                : <>{t(`Hoy hay ${study.total} opción(es), ${study.priced} con precio`, `Today there are ${study.total} option(s), ${study.priced} with a price`)}{study.minUsd != null && study.maxUsd != null && study.priced >= 2 ? t(`: de USD ${i.n2(study.minUsd)} a USD ${i.n2(study.maxUsd)} por unidad.`, `: from USD ${i.n2(study.minUsd)} to USD ${i.n2(study.maxUsd)} per unit.`) : "."}</>}
              {study.last?.chosenLabel ? <> {t("Se eligió", "Chosen")}: <b>{study.last.chosenLabel}</b> ({study.last.decidedByName}).</> : null}
            </p>
            <p className="small" style={{ marginTop: 8 }}><Link className="btn" href={`${self}/estudio`}>{t("Abrir el estudio de mercado", "Open the market study")}</Link></p>
          </section>
        )}

        {tariff && <TariffCheck lang={user.lang === "EN" ? "EN" : "ES"} dealId={deal.id} pieces={tariff.pieces} last={tariff.last} defaults={tariff.defaults} editable={canEditOps(user, deal.ownerId)} />}

        {deal.locatedSupplierId && <SagrilaftNote supplierId={deal.locatedSupplierId} t={t} />}

        <section className={`jblock${deal.locatedAt ? "" : " loc-pending"}`} id="localizada">
          <div className="jbh"><b>{t("4 · ¿YA ESTÁ LOCALIZADA?", "4 · IS IT LOCATED?")}</b><span className="grow" />{deal.locatedAt ? <span className="sig ok">{t(`Localizada · ${i.day(deal.locatedAt)}`, `Located · ${i.day(deal.locatedAt)}`)}</span> : <span className="sig attn">{t("Sin localizar", "Not located")}</span>}</div>
          {deal.locatedAt ? (
            <>
              <dl className="qv-dl">
                <dt>{t("La pieza exacta", "The exact piece")}</dt><dd>{deal.locatedNote ?? <span className="muted">{t("sin nota", "no note")}</span>}</dd>
                <dt>{t("Se buscará con", "It will be looked for with")}</dt><dd>{picked ? <Link href={`/suppliers/${picked.supplierId}`}>{picked.name}</Link> : deal.locatedSupplierId ? <Link href={`/suppliers/${deal.locatedSupplierId}`}>{t("el proveedor elegido", "the chosen supplier")}</Link> : <span className="muted">{t("por definir en Fuente", "to be defined under Source")}</span>}</dd>
                <dt>{t("Quién", "Who")}</dt><dd>{deal.locatedByName}</dd>
              </dl>
              <p className="small" style={{ marginTop: 8 }}>
                <a className="btn" href={`${self}?tab=source#fuente`}>{t("Seguir con la Fuente", "Continue with the Source")} →</a>{" "}
                <Link className="btn secondary" href={`/correo/nuevo?tpl=PROGRESS&id=${deal.id}`}>{t("Escribir al cliente: avance de su solicitud", "Write to the customer: progress on your request")}</Link>
              </p>
              {editable && <form action={unmarkLocated.bind(null, deal.id)} style={{ marginTop: 8 }}><button type="submit" className="link small">{t("No era esa pieza: volver a «sin localizar»", "It was not that piece: back to “not located”")}</button></form>}
            </>
          ) : editable ? (
            <form action={markLocated.bind(null, deal.id)} className="stack jform" style={{ maxWidth: 680 }}>
              <label>{t("¿Cuál es exactamente la pieza? (marca, modelo, número de parte confirmado)", "Which exact piece is it? (brand, model, confirmed part number)")}<input name="locatedNote" maxLength={500} defaultValue={deal.locatedNote ?? ""} placeholder={t("Ej.: Grundfos DDA 7.5-16, ref. 97722156, la misma de la placa", "E.g.: Grundfos DDA 7.5-16, ref. 97722156, same as the nameplate")} /></label>
              <label>{t("¿Con qué proveedor la vamos a buscar? (opcional)", "Which supplier will we look for it with? (optional)")}
                <select name="supplierId" defaultValue={deal.locatedSupplierId ?? loc?.options[0]?.supplierId ?? ""}>
                  <option value="">{t("Todavía no sé", "I don't know yet")}</option>
                  {(loc?.options ?? []).map((o) => <option key={o.supplierId} value={o.supplierId}>{o.name}</option>)}
                </select>
              </label>
              {!(deal.items.length > 0 && (hasCode || hasPhoto)) && <p className="note attn" style={{ margin: 0 }}>{t("Antes de marcarla: falta el producto, y su número de parte o una foto (bloques 1 y 2).", "Before marking it: the product is missing, and its part number or a photo (blocks 1 and 2).")}</p>}
              <div><button type="submit" disabled={!(deal.items.length > 0 && (hasCode || hasPhoto))}>{t("La pieza está localizada", "The piece is located")}</button></div>
              <span className="src">{t("Con esto el paso «Localizar» queda hecho y sigue «Fuente»: de dónde sale y cuánto cuesta.", "With this the “Locate” step is done and “Source” comes next: where it comes from and what it costs.")}</span>
            </form>
          ) : null}
        </section>
      </>
    );
  };

  const Source = () => (
    <>
      <section className="jblock">
        <div className="jbh"><b>{t("ABASTECIMIENTO", "SOURCING & SUPPLY")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/abastecimiento`}>{t("Abrir", "Open")}</Link></div>
        <p className="quiet-p">{t("Opciones de cada proveedor con la fuente de cada dato, comparación por alcance (no solo precio), formas de pago, logística e importación, y la base de suministro elegida.", "Each supplier's options with the source of every value, comparison by scope (not just price), payment methods, logistics and import, and the chosen supply basis.")}</p>
      </section>
      <NeedWebLeads dealId={deal.id} t={t} n2={i.n2} day={i.day} editable={editable} tab="source" searchFor={webSearchFor} qty={deal.items.find((x) => x.code?.trim())?.qty ?? deal.items[0]?.qty ?? null} ok={sp.ok} err={sp.err} n={sp.n} />
      <section className="jblock">
        <div className="jbh"><b>{t("CÓMO LO VAMOS A CONSEGUIR", "HOW WE WILL SOURCE IT")}</b></div>
        {editable ? (
          <form action={saveSourcing.bind(null, deal.id)} className="stack jform">
            <H />
            <label id="fuente" className={!deal.sourcingNote && !(Number(deal.supplierCost) > 0) && deal.supplierPos.length === 0 ? "req-miss" : undefined}>{t("Fuente: marca, proveedor candidato, origen, alternativas", "Source: brand, candidate supplier, origin, alternatives")}{!deal.sourcingNote && !(Number(deal.supplierCost) > 0) && deal.supplierPos.length === 0 && <span className="req-tag">{t("Obligatorio para pasar al siguiente paso: escribe la fuente aquí, o el costo del producto abajo", "Required to move to the next step: type the source here, or the product's cost below")}</span>}<textarea name="sourcingNote" rows={3} defaultValue={deal.sourcingNote ?? ""} placeholder={t("Ej.: Grundfos vía distribuidor en Miami; alternativa ProMinent desde Alemania", "E.g.: Grundfos via Miami distributor; alternative ProMinent from Germany")} /></label>
            {sp.err === "tasa" && <p className="note risk">{t("No se pudo consultar la tasa de esa moneda y no escribiste una. Escribe la tasa del banco y guarda otra vez. No se guardó nada todavía.", "The rate for that currency could not be read and you did not type one. Type the bank's rate and save again. Nothing was saved yet.")}</p>}
            {sp.err === "credito-fuente" && <p className="note risk">{t("Escribiste un crédito a favor: di de dónde sale (nota crédito, saldo con el transportador). No se guardó nada todavía.", "You typed a credit in our favor: say where it comes from (credit note, balance with the carrier). Nothing was saved yet.")}</p>}
            {adjustQuote && (
              <p className="note attn" role="status" id="ajustar-cotizacion" style={{ margin: 0 }}>
                <b>{t(`Recuerda ajustar la cotización ${adjustQuote.number}.`, `Remember to adjust quote ${adjustQuote.number}.`)}</b>{" "}
                {t("La Eságara o los costos cambiaron aquí, en la Necesidad, y esa cotización ya estaba abierta en borrador: no cambia sola. Ábrela, escribe allá la Eságara y los costos, y guarda.", "The Eságara or the costs changed here, on the Need, and that quote was already open as a draft: it does not change by itself. Open it, type the Eságara and the costs there, and save.")}{" "}
                <Link className="btn sm" href={`/cotizaciones/${adjustQuote.id}#costos`}>{t("Abrir la cotización", "Open the quote")} →</Link>
              </p>
            )}
            <div className="liq-sheet in-form" id="costos">
              <div className="liq-head">
                <b>{t("Liquidación de costos", "Cost settlement")}</b>
                <span className="src">{t("La primera cuenta de lo que cuesta traerlo, en USD. Primero los productos, uno por fila, con lo que cobra el proveedor por cada uno; después los costos de traerlos. Lo que no sepas todavía se deja en 0. Abajo escribes la Eságara que quieres ganar y SOLU calcula el precio de venta; si ya sabes el precio, lo escribes en «Precio de venta» y SOLU calcula la Eságara. Al preparar la cotización, esta hoja pasa completa y allá se afina (moneda del proveedor, de dónde sale cada valor).", "The first estimate of what it costs to bring it, in USD. First the products, one per row, with what the supplier charges for each; then the costs of bringing them. Leave at 0 what you don't know yet. Below you type the Eságara you want to earn and SOLU calculates the sale price; if you already know the price, you type it under “Sale price” and SOLU calculates the Eságara. When the quote is prepared, this sheet carries over and is refined there (supplier currency, where each amount comes from).")}</span>
              </div>
              {/* The DHL calculator, the duties check and the market-price research: one panel at the right of the window. */}
              <SheetTools lang={user.lang} dealId={deal.id} saveLabel={t("Guardar fuente", "Save source")} canSettings={canFinance(user)} dhl={dhl} duty={duty} price={price} />
              {(() => {
                // One row per product: what the supplier charges for each. Products saved with only a total get it spread.
                const seed = seedUnitCosts(deal.items, deal.costCurrency !== "USD" && deal.supplierCostNative != null ? deal.supplierCostNative : deal.supplierCost);
                const rows = deal.items.map((it, n) => ({ id: it.id, qty: it.qty, code: it.code, description: it.description, unitCost: seed.costs[n], unitPrice: Number(it.unitPrice), locked: it.deliveryLines.length > 0 }));
                const legacy = deal.items.length === 0 ? (deal.costCurrency !== "USD" && deal.supplierCostNative != null ? Number(deal.supplierCostNative) : Number(deal.supplierCost)) : 0;
                return (
                  <>
                    {!(deal.quoteSentAt || deal.stage === "WON" || deal.stage === "LOST") && <div className="liq-wide"><SheetAiFill lang={user.lang} dealId={deal.id} saveLabel={t("Guardar fuente", "Save source")} /></div>}
                    <ProductRows lang={user.lang} what="need" items={legacy > 0 ? [{ id: "", qty: 1, code: null, description: deal.title, unitCost: legacy, unitPrice: Number(deal.amount) }] : rows} seeded={seed.seeded} fixed={!!deal.quoteSentAt || deal.stage === "WON" || deal.stage === "LOST"} />
                    <div className="liq-grid two">
                      <span className="liq-th">{t("Concepto", "Item")}</span><span className="liq-th r">{t("Valor USD", "Amount USD")}</span>
                      <label htmlFor="dl-supplierCost" className="liq-name">{t("Productos", "Products")}<small>{t("lo que cobra el proveedor por todos: la suma de las filas de arriba", "what the supplier charges for all of them: the sum of the rows above")}</small></label>
                      <input id="dl-supplierCost" className="liq-val" name="supplierCost" type="number" readOnly tabIndex={-1} defaultValue={legacy > 0 ? legacy : productsCost(rows)} />
                    </div>
                  </>
                );
              })()}
              <div className="liq-grid two">
                <div className="liq-wide"><CostFxFields lang={user.lang} currency={deal.costCurrency} rate={deal.costFxRate ? Number(deal.costFxRate) : null} source={deal.costFxSource} /></div>
              </div>
              <div className="liq-grid two">
                <label htmlFor="dl-freightCost" className="liq-name">{t("Envío", "Shipping")}<small>{t("transporte hasta el cliente", "transport to the customer")}{dhl && <> · <button type="button" className="linkish" data-sheet-tool="dhl">{t("Calculadora DHL", "DHL calculator")}</button></>}</small></label>
                <input id="dl-freightCost" className="liq-val" name="freightCost" type="number" min="0" step="0.01" defaultValue={Number(deal.freightCost)} />
                <label htmlFor="dl-transitDays" className="liq-name">{t("Días de transporte", "Transit days")}<small>{t("cuántos días viaja la mercancía; no es un costo", "how many days the goods travel; not a cost")}</small></label>
                <input id="dl-transitDays" className="liq-val" name="transitDays" type="number" min="0" max="365" step="1" defaultValue={deal.transitDays ?? ""} />
                {COST_LINES.flatMap((c) => [
                  <label key={`${c.k}-l`} htmlFor={`dl-${c.name}`} className="liq-name">{t(c.es, c.en)}<small>{t(c.hintEs, c.hintEn)}{c.k === "tax" && duty && <> · <button type="button" className="linkish" data-sheet-tool="duty">{t("Calcular impuestos con IA", "Calculate taxes with AI")}</button></>}</small></label>,
                  <input key={`${c.k}-v`} id={`dl-${c.name}`} className="liq-val" name={c.name} type="number" min="0" step="0.01" defaultValue={Math.max(0, costDetail(deal)[c.k])} />,
                ])}
                <label htmlFor="dl-creditAmount" className="liq-name minus">{t("Crédito a favor", "Credit in our favor")}<small>{t("saldo a favor con el proveedor o el transportador: se resta", "balance in our favor with the supplier or the carrier: subtracted")}</small></label>
                <input id="dl-creditAmount" className="liq-val" name="creditAmount" type="number" min="0" step="0.01" defaultValue={Number(deal.creditAmount)} />
                <label className="liq-wide plain">{t("¿De dónde sale el crédito a favor? (solo si escribiste uno)", "Where does the credit come from? (only if you typed one)")}<input name="creditSrc" maxLength={200} defaultValue={deal.creditSrc ?? ""} placeholder={t("Nota crédito, saldo con el transportador…", "Credit note, balance with the carrier…")} /></label>
              </div>
              <CostTotal lang={user.lang} sale={Number(deal.amount)} pct={Number(deal.amount) > 0 ? productEsagaraPct(deal.amount, deal.supplierCost, sumMoney([deal.freightCost, deal.otherCosts])) : null} lines={deal.items.length || 1} fixed={!!deal.quoteSentAt || deal.stage === "WON" || deal.stage === "LOST"} saved={{ supplier: 0, freight: 0, other: 0 }} note={null} askAlways={false} noPriceOk savedNoPrice={subMoney(deal.amount, J.eg.value) > 0 && !(Number(deal.amount) > 0)} priceTool={!!price} />
            </div>
            <button type="submit">{t("Guardar fuente", "Save source")}</button>
          </form>
        ) : <p>{deal.sourcingNote ?? "—"}</p>}
        {editable && deal.stage !== "WON" && deal.stage !== "LOST" && <p className="small" id="otra-fuente" style={{ marginTop: 8 }}>{t("¿Encontraste más de una empresa que lo vende? Cada una puede tener su propia cotización, con su costo, su precio y su plazo, y el cliente escoge.", "Found more than one company that sells it? Each one can have its own quote, with its cost, its price and its lead time, and the customer chooses.")} <Link href={`${self}?tab=quote#cotizaciones`}>{t("Ir a COTIZACIONES", "Go to QUOTES")} →</Link></p>}
        <p className="src" style={{ marginTop: 8 }}>{t("Eságara calculada", "Calculated eságara")}: USD {i.n(J.eg.value)} · {i.pct(J.eg.pct)} {t("del total de la venta", "of the whole sale")}</p>
      </section>
      {deal.supplierPos.length > 0 && (
        <section className="jblock">
          <div className="jbh"><b>{t("PROVEEDORES EN ESTA NECESIDAD", "SUPPLIERS ON THIS NEED")}</b></div>
          <ul className="plain">{deal.supplierPos.map((p) => <li key={p.id}><b>{p.supplier.name}</b> · {p.code} · {p.currency} {i.n2(p.amount)}</li>)}</ul>
        </section>
      )}
      <section className="jblock">
        <div className="jbh"><b>{t("BUSCAR FUENTE", "FIND A SOURCE")}</b><span className="grow" /><span className="src">{t("qué compramos antes, a quién y a qué costo", "what we bought before, from whom and at what cost")}</span></div>
        {deal.items.some((it) => it.code) && (
          <ul className="plain">
            {deal.items.filter((it) => it.code).map((it) => (
              <li key={it.id}><Link className="val mono" href={`/localizar?q=${encodeURIComponent(it.code!)}&deal=${deal.id}`}>{it.code}</Link> · {it.description} <Link className="link small" href={`/localizar?q=${encodeURIComponent(it.code!)}&deal=${deal.id}`}>{t("Buscar fuente", "Find source")}</Link></li>
            ))}
          </ul>
        )}
        <form action="/localizar" className="inline" style={{ marginTop: 8 }}>
          <input type="hidden" name="deal" value={deal.id} />
          <input name="q" required placeholder={t("Número de parte, nombre o marca", "Part number, name or brand")} />
          <button className="secondary" type="submit">{t("Buscar en Localizar repuestos", "Search in Find parts")}</button>
        </form>
      </section>
      {editable && (
        <section className="jblock" id="avance-cliente">
          <div className="jbh"><b>{t("AVISAR AL CLIENTE CÓMO VA", "TELL THE CUSTOMER HOW IT IS GOING")}</b></div>
          <p className="small muted">{t("Un correo ya escrito con lo que SOLU sabe de esta Necesidad: qué pidió, qué busca lograr, la pieza localizada, en qué vamos y cuándo le volvemos a escribir. Lo revisas antes de enviar; si la IA está conectada, puede redactarlo por ti.", "An email already written from what SOLU knows about this Need: what was asked, what they want to achieve, the located piece, where we are and when we write again. You review it before sending; if AI is connected, it can draft it for you.")}</p>
          <Link className="btn secondary" href={`/correo/nuevo?tpl=PROGRESS&id=${deal.id}`}>{t("Escribir al cliente: avance de su solicitud", "Write to the customer: progress on your request")}</Link>
        </section>
      )}
      <PhaseLog phase="source" title={t("REGISTRO DE BÚSQUEDA", "SOURCING RECORD")} empty={t("Registra cotizaciones de proveedores, plazos que te dieron y por qué eliges uno.", "Record supplier quotes, lead times they gave, and why you choose one.")} />
    </>
  );

  const Quote = () => (
    <>
      <NeedQuotes dealId={deal.id} lang={user.lang} editable={editable} err={sp.err} />
      <section className="jblock">
        <div className="jbh"><b>{t("EMPRESA QUE VENDE", "SELLING COMPANY")}</b></div>
        <SellerLine dealId={deal.id} sellerKey={deal.sellerKey} es={i.es} editable={editable} back={`${self}?tab=quote`} />
        {sp.err && sellerErr[sp.err] && <p className="note risk">{sellerErr[sp.err]}</p>}
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("CASO DE SOLUCIÓN", "SOLUTION CASE")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/solucion`}>{t("Abrir", "Open")}</Link></div>
        <p className="quiet-p">{t("Por qué esta solución, rutas posibles, valor para el cliente con evidencia, si conviene presentarla y la propuesta para su comité (sin costos internos).", "Why this solution, possible routes, customer value with evidence, whether to present it, and the proposal for their committee (no internal costs).")}</p>
      </section>
      <section className="jblock" id="productos">
        <div className="jbh"><b>{t("PRODUCTOS", "PRODUCTS")} · {deal.items.length}</b><span className="grow" /><span className="src">{t("Entregado", "Delivered")} {J.delivered} / {J.ordered}</span></div>
        {deal.items.length === 0 ? <p className="quiet-p">{t("Sin productos todavía.", "No products yet.")}</p> : (
          <div className="tscroll">
            <table>
              <thead><tr><th>{t("Cant.", "Qty")}</th><th>{t("Código", "Code")}</th><th>{t("Descripción", "Description")}</th><th className="n">{t("Costo unit.", "Unit cost")}{deal.costCurrency !== "USD" ? ` ${deal.costCurrency}` : ""}</th><th className="n">{t("Precio unit.", "Unit price")}</th><th className="n">Total</th><th /></tr></thead>
              <tbody>
                {deal.items.map((it) => {
                  const d = it.deliveryLines.reduce((s, l) => s + l.qty, 0);
                  return (
                    <tr key={it.id}>
                      <td className="val">{it.qty}</td><td className="mono small">{it.code ?? "—"}</td><td>{it.description}</td>
                      <td className="n val">{it.unitCost != null ? i.n2(it.unitCost) : <Link className="attn-t small" href={`${self}?tab=source#productos-costo`}>{t("sin costo", "no cost")}</Link>}</td><td className="n val">{i.n2(it.unitPrice)}</td><td className="n val">{i.n2(lineAmount(it.qty, it.unitPrice))}</td>
                      <td>{editable && d === 0 && <form action={removeItem.bind(null, deal.id, it.id)}><button className="link small" type="submit">{t("Quitar", "Remove")}</button></form>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {editable && (
          <details style={{ marginTop: 10 }}>
            <summary>{t("Agregar producto", "Add product")}</summary>
            <form action={addItem.bind(null, deal.id)} className="inline">
              <label>{t("Cant.", "Qty")}<input name="qty" type="number" min="1" defaultValue="1" required style={{ width: 70 }} /></label>
              <label>{t("Código", "Code")}<input name="code" style={{ width: 120 }} /></label>
              <label style={{ flex: 1 }}>{t("Descripción", "Description")}<input name="description" required /></label>
              <label>{t("Precio unit. USD", "Unit price USD")}<input name="unitPrice" type="number" min="0" step="0.01" required style={{ width: 120 }} /></label>
              <button type="submit">{t("Agregar", "Add")}</button>
            </form>
          </details>
        )}
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("CONDICIONES", "TERMS")}</b><span className="grow" />{deal.quoteSentAt ? <span className="sig ok">{t(`Enviada ${i.day(deal.quoteSentAt)}`, `Sent ${i.day(deal.quoteSentAt)}`)}</span> : <span className="sig wait">{t("No enviada", "Not sent")}</span>}</div>
        {editable ? (
          <form action={saveQuote.bind(null, deal.id)} className="stack jform">
            <H />
            <div className="qa-row">
              <label>{t("Venta USD", "Sale USD")}<input name="amount" type="number" min="0" step="0.01" defaultValue={Number(deal.amount)} /></label>
              <label>Incoterm<input name="incoterm" defaultValue={deal.incoterm ?? ""} placeholder="DAP, FCA, EXW…" /></label>
              <label>{t("Forma de pago", "Payment terms")}<input name="paymentTerms" defaultValue={deal.paymentTerms ?? ""} placeholder={t("Ej.: 30 días fecha factura", "E.g.: net 30")} /></label>
            </div>
            <div className="qa-row">
              <label>{t("Oferta vigente hasta", "Offer valid until")}<input name="offerValidUntil" type="date" defaultValue={dayInput(deal.offerValidUntil)} /></label>
              <label>{t("Cierre esperado", "Expected close")}<input name="closeDate" type="date" defaultValue={dayInput(deal.closeDate)} /></label>
            </div>
            <button type="submit">{t("Guardar condiciones", "Save terms")}</button>
          </form>
        ) : <p>{deal.incoterm ?? "—"} · {deal.paymentTerms ?? "—"}</p>}
        <p className="src" style={{ marginTop: 8 }}>{t("Eságara calculada", "Calculated eságara")}: USD {i.n(J.eg.value)} · {i.pct(J.eg.pct)} · {t("venta − proveedor − fletes − otros", "sale − supplier − freight − other")}</p>
        {editable && !deal.quoteSentAt && (
          <form action={markQuoteSent.bind(null, deal.id)} className="qa-row" style={{ marginTop: 10 }}>
            <H />
            <input name="sentOn" type="date" defaultValue={todayStr} aria-label={t("Fecha de envío", "Sent on")} />
            <input name="source" placeholder={t("Cómo se envió (opcional)", "How it was sent (optional)")} />
            <button type="submit" className="secondary">{t("Marcar como enviada", "Mark as sent")}</button>
            <span className="src" style={{ flexBasis: "100%" }}>{t("Esto solo anota la fecha de envío. Para registrar después la OC del cliente, la cotización tiene que estar presentada en SOLU: arriba, en COTIZACIONES, «Preparar cotización» y en ella «Presentar al cliente».", "This only notes the date it was sent. To record the customer's PO later, the quote must be presented in SOLU: above, under QUOTES, “Prepare quote” and on it “Present to customer”.")}</span>
          </form>
        )}
      </section>
      <PhaseLog phase="quote" title={t("REGISTRO DE LA COTIZACIÓN", "QUOTE RECORD")} empty={t("Registra objeciones, descuentos pedidos y versiones enviadas.", "Record objections, discounts asked for, and versions sent.")} />
    </>
  );

  const Execute = () => (
    <>
      <section className="jblock">
        <div className="jbh"><b>{t("ENTREGA A OPERACIONES", "HANDOFF TO OPERATIONS")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/handoff`}>{t("Abrir", "Open")}</Link></div>
        <p className="quiet-p">{t("Todo lo que Comercial ya resolvió, reunido para quien cumple: promesa, alcance, fuente, economía protegida, crédito y riesgos.", "Everything Commercial already settled, gathered for whoever fulfils it: promise, scope, source, protected economics, credit and risks.")}</p>
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("AUTORIZACIÓN POR NIVEL", "AUTHORISATION BY LEVEL")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/autorizacion`}>{t("Abrir", "Open")}</Link></div>
        <p className="quiet-p">{t("Según el valor del negocio y el nivel de quien lo lleva: quién debe autorizarlo y quién lo autorizó.", "By the value of the business and the level of its owner: who must authorise it and who did.")}</p>
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("ESÁGARA REAL", "REAL ESÁGARA")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/economia`}>{t("Abrir", "Open")}</Link></div>
        <p className="quiet-p">{t("Costos reales de la Necesidad, la Eságara protegida frente a la esperada hoy, y por qué cambió.", "The Need's real costs, protected Eságara against expected today, and why it changed.")}</p>
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("GARANTÍA Y RECLAMOS", "WARRANTY AND CLAIMS")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/garantia`}>{t("Abrir", "Open")}</Link></div>
        <p className="quiet-p">{t("Qué quedó cubierto, por cuánto tiempo, y los casos que abra el cliente después de la entrega.", "What is covered, for how long, and the cases the customer opens after delivery.")}</p>
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("INSTRUCCIÓN DE DESPACHO", "DISPATCH INSTRUCTION")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/despacho`}>{t("Abrir", "Open")}</Link></div>
        <p className="quiet-p">{t("Lo que prometimos al cliente sobre la entrega (qué, dónde, cuándo, documentos y recepción). Comercial la emite al aceptar la PO; Operaciones la ejecuta.", "What we promised the customer about delivery (what, where, when, documents and reception). Commercial issues it after accepting the PO; Operations executes it.")}</p>
      </section>
      <DocRequests dealId={deal.id} user={user} back={`${self}?tab=execute`} flash={sp.docs} />
      <ThreeTruths />
      {editable && !deal.customerPo && !J.lost && (
        <section className="jblock">
          <div className="jbh"><b>{t("OC DEL CLIENTE", "CUSTOMER PO")}</b></div>
          <form action={acceptCustomerPo.bind(null, deal.id)} className="qa-row">
            <label>{t("Número de OC", "PO number")}<input name="customerPo" required /></label>
            <label>{t("Aceptada el", "Accepted on")}<input name="poAcceptedAt" type="date" defaultValue={todayStr} /></label>
            <button type="submit">{t("Registrar OC", "Record PO")}</button>
          </form>
        </section>
      )}
      <section className="jblock">
        <div className="jbh"><b>{t("COMPRA Y ENVÍO", "PURCHASE AND SHIPPING")}</b></div>
        {deal.supplierPos.length === 0 ? <p className="quiet-p">{t("Aún no hay Supplier PO.", "No supplier PO yet.")}</p> : (
          <div className="pos">
            {deal.supplierPos.map((p) => {
              const st = p.receivedAt ? { c: "ok", x: t(`En bodega desde ${i.day(p.receivedAt)}`, `In warehouse since ${i.day(p.receivedAt)}`) }
                : p.shippedAt ? { c: "wait", x: t(`En tránsito desde ${i.day(p.shippedAt)}`, `In transit since ${i.day(p.shippedAt)}`) }
                : p.confirmedAt ? { c: "info", x: t("Confirmada por el proveedor", "Confirmed by supplier") }
                : { c: "attn", x: t("Sin confirmar", "Not confirmed") };
              return (
                <div key={p.id} className="po">
                  <div className="po-h"><Link href={`/compras/${p.id}`} className="val">{p.code}</Link><span>{p.supplier.name} · {p.currency} {i.n2(p.amount)}</span><span className="grow" />{p.releasedAt ? <span className={`sig ${st.c}`}>{st.x}</span> : <span className="sig dash">{t("Borrador · sin liberar", "Draft · not released")}</span>}</div>
                  <dl className="po-d">
                    <dt>{t("ETA proveedor", "Supplier ETA")}</dt><dd>{dateMono(p.eta)}</dd>
                    {!deal.shipments.some((s) => s.supplierPoId === p.id) && <><dt>{t("ETA transportista", "Carrier ETA")}</dt><dd>{dateMono(p.carrierEta)}{p.carrierName ? ` · ${p.carrierName}` : ""}{p.tracking ? ` · ${p.tracking}` : ""}</dd></>}
                  </dl>
                  {editable && !p.receivedAt && (
                    <div className="qa-bar">
                      <form action={markSupplierPo.bind(null, p.id, !p.confirmedAt ? "confirmedAt" : !p.shippedAt ? "shippedAt" : "receivedAt")} className="qa-row">
                        {p.confirmedAt && !p.shippedAt && <input name="eta" type="date" aria-label="ETA" title="ETA" />}
                        <button className="qa-btn" type="submit">{!p.confirmedAt ? t("✓ El proveedor confirmó", "✓ Supplier confirmed") : !p.shippedAt ? t("✓ Despachó", "✓ Shipped") : t("✓ Llegó a bodega", "✓ Arrived")}</button>
                      </form>
                      {!deal.shipments.some((s) => s.supplierPoId === p.id) && p.shippedAt && <Link className="qa-btn" href="#envios">{t("Registrar envío", "Record shipment")}</Link>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {cancelledPos.length > 0 && (
          <p className="small" id="canceladas" style={{ marginTop: 8 }}>
            <b>{t("Órdenes canceladas", "Cancelled orders")}:</b>{" "}
            {cancelledPos.map((c, k) => <span key={c.id}>{k > 0 && " · "}<Link href={`/compras/${c.id}#cancelada`}>{c.code}</Link> {c.supplier.name}, {i.day(c.cancelledAt)}{isCancelReason(c.cancelReason) ? ` (${t(CANCEL_REASON[c.cancelReason].es, CANCEL_REASON[c.cancelReason].en).toLowerCase()})` : ""}</span>)}
          </p>
        )}
        {editable && (
          <div className="qa-bar land" id="comprar" style={{ marginTop: 10 }}>
            {sp.ok === "proveedor" && <span className="ok-t small" role="status" style={{ flexBasis: "100%" }}>{t("Proveedor creado. Ya está elegido en la lista: revisa y prepara la orden.", "Supplier created. It is already picked in the list: check and prepare the order.")}</span>}
            {suppliers.length === 0 ? <p className="small">{t("Todavía no hay proveedores. ", "There are no suppliers yet. ")}<Link className="qa-btn" href={`/suppliers?nuevo=1&volver=${encodeURIComponent(`/deals/${deal.id}`)}#nuevo-proveedor`}>{t("+ Crear proveedor nuevo", "+ Create a new supplier")}</Link></p> : (() => {
              const basis = spoBasis;
              const justMade = sp.prov ? suppliers.find((s) => s.id === sp.prov) : undefined;
              const suggested = justMade ?? matchSupplier(basis, suppliers);
              return (
                <form action={prepareSpo.bind(null, deal.id)} className="inline" style={{ alignItems: "flex-end" }}>
                  <label>{t("¿A qué proveedor se le compra?", "Which supplier do we buy from?")}
                    <select name="supplierId" required defaultValue={suggested?.id ?? ""} key={suggested?.id ?? "none"}><option value="" disabled>{t("Elegir…", "Choose…")}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                  </label>
                  <button type="submit" className="btn sm">{t("Preparar Supplier PO desde la cotización", "Prepare Supplier PO from the quote")}</button>
                  <span className="src" style={{ flexBasis: "100%" }}>{basis ? t(`La cotización dice: «${basis}».`, `The quote says: “${basis}”.`) : ""} {justMade ? "" : suggested ? t(`SOLU sugiere ${suggested.name} por el nombre: confírmalo o elige otro.`, `SOLU suggests ${suggested.name} by name: confirm it or pick another.`) : t("Elige el proveedor de la lista.", "Pick the supplier from the list.")} {t("¿No está en la lista?", "Not in the list?")} <Link href={`/suppliers?nuevo=1&volver=${encodeURIComponent(`/deals/${deal.id}`)}#nuevo-proveedor`}>{t("+ Crear proveedor nuevo", "+ Create a new supplier")}</Link> {t("(al guardarlo vuelves aquí).", "(saving it brings you back here).")}</span>
                </form>
              );
            })()}
            {sp.ok === "sin-proveedor" && <span className="attn-t small">{t("Elige el proveedor de la lista antes de preparar la orden.", "Pick the supplier from the list before preparing the order.")}</span>}
          </div>
        )}
        {editable && (
          <details style={{ marginTop: 10 }}>
            <summary className="small">{t("Crear manualmente (sin cotización)", "Create manually (no quote)")}</summary>
            {suppliers.length === 0 ? <p className="small">{t("Primero crea el proveedor con el botón de arriba.", "First create the supplier with the button above.")}</p> : (
              <form action={createSupplierPo.bind(null, deal.id)} className="inline">
                <label>{t("Proveedor", "Supplier")}<select name="supplierId" required defaultValue=""><option value="" disabled>{t("Elegir…", "Choose…")}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                <label>{t("Valor", "Amount")}<input name="amount" type="number" min="0" step="0.01" required style={{ width: 120 }} /></label>
                <label>{t("Moneda", "Currency")}<input name="currency" defaultValue="USD" style={{ width: 70 }} /></label>
                <label>{t("ETA proveedor", "Supplier ETA")}<input name="eta" type="date" /></label>
                <button type="submit">{t("Crear", "Create")}</button>
              </form>
            )}
          </details>
        )}
      </section>
      <section className="jblock" id="envios">
        <div className="jbh"><b>{t("ENVÍOS", "SHIPMENTS")}</b><span className="grow" /><span className="src">{t("cada envío es su propio objeto; las lecturas normales no generan acciones", "each shipment is its own object; normal scans create no actions")}</span></div>
        {deal.shipments.length === 0 ? <p className="quiet-p">{t("Aún no hay envíos registrados.", "No shipments recorded yet.")}</p> : (
          <ul className="plain">
            {deal.shipments.map((s) => {
              const L = fwdLabel(i, forwardOf({ ...s, promisedDate: deal.promisedDate }, i));
              return <li key={s.id}><Link href={`/logistica/${s.id}`}><b>{s.code}</b></Link> · {s.carrierName}{s.tracking ? ` · ${s.tracking}` : ""} · <span className={`sig ${L.cls}`}>{L.text}</span></li>;
            })}
          </ul>
        )}
        {editable && J.won && (
          <details style={{ marginTop: 10 }} open={deal.shipments.length === 0 && deal.supplierPos.some((p) => p.releasedAt && !p.receivedAt)}>
            <summary className="small">{t("Registrar envío externo", "Record external shipment")}</summary>
            <form action={recordShipment.bind(null, deal.id)} className="inline">
              <label>{t("Transportista", "Carrier")}<input name="carrierName" required placeholder="DHL, FedEx…" style={{ width: 140 }} /></label>
              <label>{t("Guía", "Tracking")}<input name="tracking" style={{ width: 140 }} /></label>
              <label>{t("Modo", "Mode")}<select name="mode" defaultValue="AIR"><option value="AIR">{t("Aéreo", "Air")}</option><option value="COURIER">Courier</option><option value="OCEAN">{t("Marítimo", "Ocean")}</option><option value="GROUND">{t("Terrestre", "Ground")}</option></select></label>
              <label>{t("ETA del transportista", "Carrier ETA")}<input name="carrierEta" type="date" /></label>
              {deal.supplierPos.length > 1 && <label>Supplier PO<select name="supplierPoId">{deal.supplierPos.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select></label>}
              <label className="chk"><input type="checkbox" name="toCustomer" value="1" /> {t("Entrega directa al cliente", "Delivers straight to customer")}</label>
              <button type="submit">{t("Registrar", "Record")}</button>
            </form>
            <span className="src">{t("El contenido se toma de lo que falta por entregar; aduana y documentos según el origen del proveedor.", "Contents come from what's still undelivered; customs and documents follow the supplier's origin.")}</span>
          </details>
        )}
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("ENTREGAS AL CLIENTE", "DELIVERIES TO THE CUSTOMER")}</b><span className="grow" />
          {editable && J.won && !J.fullyDelivered && <Link className="btn secondary sm" href={`/operaciones/remisiones/nueva?deal=${deal.id}`}>{t("Nueva remisión", "New delivery note")}</Link>}
        </div>
        {deal.deliveries.length === 0 ? <p className="quiet-p">{J.won ? t("Aún no hay entregas.", "No deliveries yet.") : t("Las entregas se registran cuando la OC del cliente está aceptada.", "Deliveries are recorded once the customer PO is accepted.")}</p> : (
          <ul className="plain">
            {deal.deliveries.map((d) => (
              <li key={d.id}><Link href={`/operaciones/remisiones/${d.id}`} className="val">{d.code}</Link> · {i.day(d.deliveredAt)} · {d.lines.reduce((s, l) => s + l.qty, 0)} {t("unid.", "units")} · {d.podReceived ? t("con prueba de entrega", "with proof of delivery") : <span className="attn-t">{t("sin prueba de entrega", "no proof of delivery")}</span>}</li>
            ))}
          </ul>
        )}
      </section>
      <PhaseLog phase="execute" title={t("REGISTRO DE EJECUCIÓN", "EXECUTION RECORD")} empty={t("Registra novedades de despacho, aduana, transporte e instalación.", "Record shipping, customs, transport and installation updates.")} />
    </>
  );

  const Finance = () => (
    <>
      <section className="jblock bil-entry">
        <div className="jbh"><b>{t("¿LISTO PARA FACTURAR?", "READY TO BILL?")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/facturacion`}>{t("Abrir facturación y cobro", "Open billing & cash")}</Link></div>
        <p className="small">{J.uninvoicedDeliveries.length
          ? t(`${J.uninvoicedDeliveries.length} ${J.uninvoicedDeliveries.length === 1 ? "entrega sin facturar" : "entregas sin facturar"}: revisa qué requisitos del cliente están cumplidos y cuáles faltan.`, `${J.uninvoicedDeliveries.length} uninvoiced ${J.uninvoicedDeliveries.length === 1 ? "delivery" : "deliveries"}: check which customer requirements are met and which are missing.`)
          : t("Requisitos del cliente, facturas con sus cuatro fechas (vencimiento, esperado, prometido, cobrado) y dinero por asignar.", "Customer requirements, invoices with their four dates (due, expected, promised, collected) and cash to allocate.")}</p>
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("COBRO AL CLIENTE", "CUSTOMER COLLECTION")}</b><span className="grow" /><span className="src">{t("Facturado", "Invoiced")} USD {i.n(J.invoiced)} / {i.n(deal.amount)} · {t("conciliado", "reconciled")} {i.n(J.reconciled)}</span></div>
        {J.cash.length === 0 ? <p className="quiet-p">{J.uninvoicedDeliveries.length ? t("Hay entregas sin facturar: ", "There are uninvoiced deliveries: ") : t("Aún no hay facturas.", "No invoices yet.")}{J.uninvoicedDeliveries.length > 0 && <Link href={`${self}/facturacion`}>{t("¿listo para facturar?", "ready to bill?")}</Link>}</p> : (
          <div className="pos">
            {J.cash.map((c) => {
              const prom = c.inv.promises[0];
              const late = c.balance > 0.005 && c.inv.dueAt < J.now;
              return (
                <div key={c.inv.id} className="po">
                  <div className="po-h"><b>{c.inv.number}</b><span>USD {i.n2(c.amount)} · {t("vence", "due")} {i.day(c.inv.dueAt)}</span>{deal.customerPo && <a className="small" href={`/documentos/factura/${c.inv.id}`} target="_blank" rel="noopener">PDF</a>}<span className="grow" /><span className={`sig ${c.balance <= 0.005 ? "ok" : late ? "risk" : "wait"}`}>{c.balance <= 0.005 ? t("Cobrada", "Collected") : t(`Saldo USD ${i.n(c.balance)}`, `Balance USD ${i.n(c.balance)}`)}</span></div>
                  {prom && <p className="src">{t(`${prom.promisedBy} prometió pagar el ${i.day(prom.promisedFor)} · ${prom.source}`, `${prom.promisedBy} promised to pay on ${i.day(prom.promisedFor)} · ${prom.source}`)}</p>}
                  {c.pendingReconcile > 0 && <p className="src">{t(`USD ${i.n(c.pendingReconcile)} recibidos sin conciliar`, `USD ${i.n(c.pendingReconcile)} received, not reconciled`)}</p>}
                  {editable && c.balance > 0.005 && (
                    <div className="qa-bar">
                      <QA label={t("Registrar promesa de pago", "Record payment promise")} wide>
                        <form action={newPromise.bind(null, c.inv.id)} className="qa-form">
                          <H />
                          <label>{t("Fecha de pago prometida", "Promised payment date")}<input name="promisedFor" type="date" defaultValue={tomorrowStr} required /></label>
                          <label>{t("Quién lo promete", "Who promises")}<input name="promisedBy" defaultValue={prom?.promisedBy ?? (deal.contact ? `${deal.contact.firstName} ${deal.contact.lastName}` : "")} required /></label>
                          <label>{t("Fuente", "Source")}<input name="source" required placeholder={t("Ej.: llamada de hoy", "E.g.: today's call")} /></label>
                          <button type="submit">{t("Guardar promesa", "Save promise")}</button>
                        </form>
                      </QA>
                      <Link className="qa-btn" href="/administracion/cobrar">{t("Ver en cuentas por cobrar", "See in receivables")}</Link>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("PAGOS A PROVEEDORES", "SUPPLIER PAYMENTS")}</b></div>
        {deal.supplierPos.length === 0 ? <p className="quiet-p">{t("Sin Supplier PO todavía.", "No supplier PO yet.")}</p> : (
          <div className="pos">
            {deal.supplierPos.map((p) => (
              <div key={p.id} className="po">
                <div className="po-h"><Link href={`/compras/${p.id}`} className="val">{p.code}</Link><span>{p.supplier.name} · {p.currency} {i.n2(p.amount)}</span><span className="grow" /><Link className="qa-btn" href={`/compras/${p.id}`}>{t("Plan de pago", "Payment plan")}</Link></div>
                {p.payments.length === 0 ? <p className="src">{t("Sin solicitudes de pago. Se piden por hito desde la Supplier PO.", "No payment requests. They're requested per milestone from the Supplier PO.")}</p> : (
                  <ul className="plain">
                    {p.payments.map((pay) => {
                      const L = paymentStateLabel(i, paymentState({ ...pay, discrepancies: bankDiscrepancies(p.supplier, pay).length, executions: pay.executions }));
                      return <li key={pay.id}><span className="mono">{pay.currency} {i.n2(pay.amount)}</span> · <Link href={`/administracion/pagos-proveedores/${pay.id}`} className={`sig ${L.cls}`}>{L.text}</Link></li>;
                    })}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="src" style={{ marginTop: 8 }}>{t("Eságara calculada", "Calculated eságara")}: USD {i.n(J.eg.value)} · {i.pct(J.eg.pct)}</p>
      </section>
      <PhaseLog phase="finance" title={t("REGISTRO FINANCIERO", "FINANCE RECORD")} empty={t("Registra acuerdos de pago, retenciones y novedades de cobro.", "Record payment agreements, withholdings and collection updates.")} />
    </>
  );

  const BizFile = () => (
    <>
      <section className="jblock">
        <div className="jbh"><b>{t("EXPEDIENTE", "BUSINESS FILE")}</b></div>
        <dl className="filedl">
          <dt>{t("Necesidad", "Need")}</dt><dd className="mono">{deal.code ?? "—"}</dd>
          <dt>{t("Cliente", "Customer")}</dt><dd><Link href={`/accounts/${deal.account.id}`}>{deal.account.name}</Link></dd>
          <dt>{t("Contacto", "Contact")}</dt><dd>{deal.contact ? `${deal.contact.firstName} ${deal.contact.lastName}` : "—"}</dd>
          <dt>{t("Responsable", "Owner")}</dt><dd>{deal.owner.name}</dd>
          <dt>{t("Etapa", "Stage")}</dt><dd>{stageLabel(i, deal.stage)}</dd>
          <dt>{t("OC del cliente", "Customer PO")}</dt><dd className="mono">{deal.customerPo ?? "—"} {deal.poAcceptedAt && `· ${i.day(deal.poAcceptedAt)}`}</dd>
          <dt>{t("Venta", "Sale")}</dt><dd className="mono">USD {i.n2(deal.amount)}</dd>
          <dt>Incoterm · {t("pago", "terms")}</dt><dd>{deal.incoterm ?? "—"} · {deal.paymentTerms ?? "—"}</dd>
          <dt>{t("Creado", "Created")}</dt><dd>{i.date(deal.createdAt)}</dd>
        </dl>
        {editable && (
          <details style={{ marginTop: 10 }}>
            <summary>{t("Editar datos administrativos", "Edit administrative data")}</summary>
            <form action={saveFile.bind(null, deal.id)} className="stack jform">
              <H />
              <label>{t("Título interno", "Internal title")}<input name="title" defaultValue={deal.title} required /></label>
              <label>{t("Contacto", "Contact")}<select name="contactId" defaultValue={deal.contactId ?? ""}><option value="">—</option>{contacts.map((c) => <option key={c.id} value={c.id}>{c.firstName} {c.lastName}</option>)}</select></label>
              <div className="qa-row">
                <label>{t("OC del cliente", "Customer PO")}<input name="customerPo" defaultValue={deal.customerPo ?? ""} /></label>
                <label>{t("Aceptada el", "Accepted on")}<input name="poAcceptedAt" type="date" defaultValue={dayInput(deal.poAcceptedAt)} /></label>
              </div>
              <button type="submit">{t("Guardar", "Save")}</button>
            </form>
          </details>
        )}
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("DOCUMENTOS", "DOCUMENTS")}</b></div>
        <Docs all />
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("PENDIENTES", "TO-DOS")}</b></div>
        {deal.tasks.length === 0 ? <p className="quiet-p">{t("Nada pendiente.", "Nothing pending.")}</p> : <ul className="plain">{deal.tasks.map((tk) => <li key={tk.id}>{tk.title} <span className="src">{tk.assignee.name} · {i.dateShort(tk.dueDate)}</span></li>)}</ul>}
      </section>
      <section className="jblock">
        <div className="jbh"><b>{t("HISTORIA COMPLETA", "FULL HISTORY")}</b><span>{deal.activities.length}</span></div>
        <ul className="timeline">
          {deal.activities.map((a) => <li key={a.id}><b>{a.subject}</b> {a.body && <span className="small">{a.body}</span>}<div className="src">{a.user.name} · {i.date(a.occurredAt)}{a.source ? ` · ${a.source}` : ""}</div></li>)}
          {deal.activities.length === 0 && <li className="small muted">{t("Sin actividad todavía.", "No activity yet.")}</li>}
        </ul>
      </section>
      {editable && deal.invoices.length === 0 && (
        <details>
          <summary className="small">{t("Eliminar esta Necesidad", "Delete this Need")}</summary>
          <form action={deleteDeal.bind(null, deal.id)}><button className="danger sm" type="submit">{t("Eliminar definitivamente", "Delete permanently")}</button></form>
        </details>
      )}
    </>
  );

  const Result = () => (
    <>
      <DesiredResult />
      <section className="jblock">
        <div className="jbh"><b>{t("¿EL CLIENTE LOGRÓ SU RESULTADO?", "DID THE CUSTOMER ACHIEVE THE RESULT?")}</b><span className="grow" /><Link className="btn secondary sm" href={`${self}/resultado`}>{t("Abrir resultado y cierre", "Open result & closure")}</Link></div>
        <p className="small"><span className={`sig ${({ PENDING: "wait", PARTIAL: "attn", ACHIEVED: "ok", NOT_ACHIEVED: "risk", NO_LONGER_RELEVANT: "dash" })[deal.resultState]}`}>{({ PENDING: t("Pendiente", "Pending"), PARTIAL: t("Parcial", "Partial"), ACHIEVED: t("Logrado", "Achieved"), NOT_ACHIEVED: t("No logrado", "Not achieved"), NO_LONGER_RELEVANT: t("Ya no aplica", "No longer relevant") })[deal.resultState]}</span> {deal.actualResult ?? t("Resultado deseado contra resultado real, con evidencia del cliente, Recovery si no se logró, y cierre.", "Desired vs actual result, with customer evidence, Recovery if not achieved, and closure.")}</p>
        {deal.recoveries.length > 0 && <p className="small risk-t">{t("Recovery abierta", "Recovery open")}: {deal.recoveries[0].whatChanged}</p>}
      </section>
      <PhaseLog phase="result" title={t("REGISTRO DEL RESULTADO", "RESULT RECORD")} empty={t("Registra lo que el cliente dice después de la entrega.", "Record what the customer says after delivery.")} />
    </>
  );

  // ---------- Rail ----------
  const Docs = ({ all }: { all?: boolean }) => {
    const list = all ? J.docs : J.docs.slice(-5);
    return list.length === 0 ? <p className="quiet-p">{t("Aún no hay documentos.", "No documents yet.")}</p> : (
      <div className="ev">
        {list.map((d, k) => {
          const inner = (<><span className="ic">{d.kind}</span><span><b>{d.title}</b><span className="src">{d.sub}</span></span></>);
          return d.href ? <Link key={k} href={d.href} className="doc">{inner}</Link> : <div key={k} className="doc">{inner}</div>;
        })}
      </div>
    );
  };

  const ChangesList = ({ max = 6 }: { max?: number }) =>
    J.changes.length === 0 ? <p className="quiet-p">{t("Nada cambió desde tu última visita.", "Nothing changed since your last visit.")}</p> : (
      <div className="chg">
        {J.changes.slice(0, max).map((c, k) => (
          <div key={k} className="chg-i"><span className="t">{i.day(c.at)}</span><span><b>{c.what}</b>{c.cons && <span className="cons">{c.cons}</span>}</span></div>
        ))}
        {J.changes.length > max && <p className="src">{t(`y ${J.changes.length - max} más`, `and ${J.changes.length - max} more`)}</p>}
      </div>
    );

  const Body = { resumen: Summary, need: Need, locate: Locate, source: Source, quote: Quote, execute: Execute, finance: Finance, file: BizFile, result: Result }[tab];

  return (
    <div className="jw need">
      <Popovers />
      <OutlookNote code={sp.cal} t={t} />
      {sp.ok && okMsg[sp.ok] && <div className={`note${sp.ok.startsWith("sin-") ? " attn" : " okn"}`} role="status">{okMsg[sp.ok]}</div>}
      <EarlyArrivalNote dealId={deal.id} lang={user.lang === "EN" ? "EN" : "ES"} editable={canEditOps(user, deal.ownerId)} />

      <header className="jh">
        <div className="jh-top">
          <span className="crumb"><Link href="/deals">{t("COMERCIAL · NECESIDADES", "COMMERCIAL · NEEDS")}</Link></span>
          {deal.code && <span className="jid">{deal.code}</span>}
          <span className="grow" />
          <div className="jh-act">
            <QA label={<>{t("¿Qué cambió?", "What changed?")}{J.changes.length > 0 && <span className="badge">{J.changes.length}</span>}</>} wide right>
              <b className="pop-t">{t("Desde tu última visita", "Since your last visit")} · {i.day(J.since)}</b>
              <ChangesList max={8} />
              {J.changes.length > 0 && (
                <form action={markJourneySeen.bind(null, deal.id)} style={{ marginTop: 8 }}>
                  <button type="submit" className="secondary sm">{t("Marcar como visto", "Mark as seen")}</button>
                </form>
              )}
            </QA>
            <QA label={t("Ponerme al día", "Catch me up")} wide right>
              <b className="pop-t">{t("En 20 segundos", "In 20 seconds")}</b>
              <div className="story">{J.story.map((s, k) => <p key={k}>{s}</p>)}</div>
              <span className="src">{t("Armado con los datos de esta Necesidad.", "Built from this Need's data.")}</span>
            </QA>
            <QA label={t("Pedir a Gerencia", "Ask Management")} wide right>
              <b className="pop-t">{t("Cuando esto supera lo que puedes resolver", "When this is beyond what you can resolve")}</b>
              <ul className="plain small">
                <li><Link href={`/gerencia/decisiones?${new URLSearchParams({ href: self, label: `${deal.code ?? ""} · ${deal.title}`.trim(), area: "COMERCIAL" })}#pedir`}>{t("Pedir una decisión sobre esta Necesidad", "Ask for a decision about this Need")}</Link></li>
                {canManageAll(user) && <li><Link href={`/gerencia/escenarios?${new URLSearchParams({ href: self, label: `${deal.code ?? ""} · ${deal.title}`.trim() })}#nuevo`}>{t("Comparar opciones en un escenario", "Compare options in a scenario")}</Link></li>}
              </ul>
              <span className="src">{t("La solicitud lleva el enlace a esta Necesidad. Escribe los hechos y las opciones: Gerencia decide con eso.", "The request carries the link to this Need. Write the facts and the options: Management decides with that.")}</span>
            </QA>
            <QA label={<><Spark /> {t("Pregúntale a SOLU", "Ask SOLU")}</>} wide right cls="ask">
              <b className="pop-t"><Spark /> {t("Sobre esta Necesidad", "About this Need")}</b>
              <div className="answers">
                {J.answers.map((a) => (
                  <details key={a.q} className="ans">
                    <summary>{a.q}</summary>
                    <p>{a.a}</p>
                  </details>
                ))}
              </div>
              <span className="src">{t("Respuestas calculadas con los datos de esta Necesidad. Las preguntas libres llegarán cuando conectemos la IA.", "Answers calculated from this Need's data. Free-form questions will come when AI is connected.")}</span>
            </QA>
          </div>
        </div>
        <div className="jh-title">
          <h1>{deal.account.name}</h1>
          <span className={`sig ${toneCls(J.signal.tone)}`}>{J.signal.label}</span>
          <span className="sig-why">{J.signal.why}</span>
          {canEdit(user, deal.ownerId)
            ? <UrgencyPick dealId={deal.id} value={deal.urgency} es={i.es} about={deal.code ?? deal.title} />
            : deal.urgency && <span className="sig wait">{t(`Urgencia ${({ ALTA: "alta", MEDIA: "media", BAJA: "baja" } as Record<string, string>)[deal.urgency] ?? ""}`, `${({ ALTA: "High", MEDIA: "Medium", BAJA: "Low" } as Record<string, string>)[deal.urgency] ?? ""} urgency`)}</span>}
        </div>
        <p className="jh-sub">{deal.title}{deal.contact && <> · {deal.contact.firstName} {deal.contact.lastName}</>} · {deal.owner.name}</p>
        <div className="dr">
          <span className="k">{t("Resultado deseado", "Desired result")}</span>
          {deal.desiredResult ? <span>{deal.desiredResult}</span> : <span className="muted">{t("Aún sin definir", "Not defined yet")} <NeedForm /></span>}
        </div>
        <MarkNeed id={deal.id} label={[deal.code, deal.title].filter(Boolean).join(" · ")} />
        <JourneyPath path={J.path} self={self} es={i.es} />
        {J.path.current && (() => {
          const isDone = (k: string) => J.path.steps.find((s) => s.key === k)?.state === "done";
          const needs = stepNeeds({ self, step: J.path.current.key, deal, quotes: stepQuotes, customerPos: stepPos.map((x) => ({ id: x.id, rejectedAt: x.rejectedAt, accepted: !!x.acceptance })), dispatchOrders: stepDispatch, dispatchIssued: !!stepInstruction, openConfirmations: stepOpenConfs, done: { ship: isDone("ship"), deliver: isDone("deliver"), invoice: isDone("invoice"), cash: isDone("cash"), result: isDone("result") } }, t);
          const missing = needs.filter((n) => !n.ok);
          if (!needs.length) return null;
          return (
            <section className={`sn${missing.length ? " miss" : ""}`} aria-label={t("Qué falta para pasar al siguiente paso", "What is missing to move to the next step")}>
              <div className="sn-head">
                <b>{t(`PARA TERMINAR EL PASO «${J.path.current.label.toUpperCase()}»`, `TO FINISH THE “${J.path.current.label.toUpperCase()}” STEP`)}</b>
                <span className={`sig ${missing.length ? "risk" : "ok"}`}>{missing.length ? t(missing.length === 1 ? "Falta 1 cosa" : `Faltan ${missing.length} cosas`, missing.length === 1 ? "1 thing missing" : `${missing.length} things missing`) : t("Nada falta", "Nothing missing")}</span>
              </div>
              <ul className="sn-list">
                {needs.map((n, k) => (
                  <li key={k} className={n.ok ? "ok" : "no"}>
                    <span className="ic" aria-hidden>{n.ok ? "✓" : "!"}</span>
                    <span className="sn-t"><b>{n.ok ? n.text : t(`Falta: ${n.text}`, `Missing: ${n.text}`)}</b>{n.how && <span className="sn-how">{n.how}</span>}</span>
                    {n.act === "createQuote" && editable
                      ? <form action={createQuote.bind(null, deal.id)}><button type="submit" className="btn sm">{n.go} →</button></form>
                      : n.href && <a className="btn sm" href={n.href}>{n.go ?? t("Ir a llenarlo", "Go fill it in")} →</a>}
                  </li>
                ))}
              </ul>
              <span className="src">{t("Cuando no falte nada, el paso se pone verde solo y SOLU muestra el siguiente. Lo que está en rojo es lo único obligatorio; lo demás se puede completar después.", "Once nothing is missing, the step turns green by itself and SOLU shows the next one. What is in red is the only mandatory part; the rest can be completed later.")}</span>
            </section>
          );
        })()}
        <div className="strip">
          <div>
            <span className="k">{t("Ahora", "Now")}</span>
            {J.nowFacts.slice(0, 2).map((f) => <p key={f.key} className={f.uncertain ? "unc" : ""}>{f.text}<span className="src"> · {f.when ? i.day(f.when) : "—"} · {f.src}</span></p>)}
            {J.nowFacts.length === 0 && <p className="muted">{t("Sin hechos todavía", "No facts yet")}</p>}
          </div>
          <div>
            <span className="k">{t("Adelante · siguiente movimiento útil", "Forward · next useful movement")}</span>
            {J.forward.mode === "wait" ? (
              <p><b>{t("Esperando:", "Waiting:")} {J.forward.what}</b><span className={`src${J.forward.late ? " risk-t" : ""}`}> · {t("revisar", "check")} {i.day(J.forward.date)}</span></p>
            ) : J.forward.mode === "move" ? (
              <p><b>{J.forward.what}</b><span className={`src${J.forward.late ? " risk-t" : ""}`}> · {J.forward.date ? i.day(J.forward.date) : t("sin fecha", "no date")}</span></p>
            ) : J.suggestion ? (
              <p><span className="infer"><Spark s={11} /></span> <b>{J.suggestion.what}</b><span className="src"> · {t("sugerido por SOLU", "suggested by SOLU")}</span></p>
            ) : <p className="muted">—</p>}
          </div>
          <div className="promise">
            <span className="k">{t("Promesa al cliente", "Customer promise")}</span>
            <p><b>{dateMono(J.promise.date)}</b> {J.promise.text && <span>{J.promise.text}</span>}</p>
            <span className={`sig ${toneCls(J.promiseState.tone)}`}>{J.promiseState.text}</span>
          </div>
        </div>
        <nav className="jtabs" id="fases" aria-label={t("Fases de la Necesidad", "Need phases")}>
          {shown.map((k) => <Link key={k} href={k === "resumen" ? self : `${self}?tab=${k}`} className={`jtab${k === tab ? " on" : ""}`} aria-current={k === tab ? "page" : undefined}>{tabLabel[k]}</Link>)}
          {later.length > 0 && (
            <span className="later">{t("Más adelante:", "Later:")} {later.map((k, n) => <span key={k}>{n > 0 && " · "}<Link href={`${self}?tab=${k}`}>{tabLabel[k]}</Link></span>)}</span>
          )}
        </nav>
      </header>

      <div className="jbody">
        <main className="jmain"><Body /></main>
        <aside className="jrail">
          <section id="changed">
            <div className="jbh"><b>{t("QUÉ CAMBIÓ", "WHAT CHANGED")}</b><span>{t("desde", "since")} {i.day(J.since)}</span></div>
            <ChangesList />
          </section>
          <section>
            <div className="jbh"><b>{t("EVIDENCIA", "EVIDENCE")}</b><span className="grow" />{J.docs.length > 5 && <Link href={`${self}?tab=file`} className="small">{t("Ver todo", "See all")}</Link>}</div>
            <Docs />
          </section>
          <section>
            <div className="jbh"><b>{t("CONVERSACIÓN", "CONVERSATION")}</b></div>
            {J.conversation.length === 0 ? <p className="quiet-p">{t("Sin llamadas, reuniones ni correos registrados.", "No calls, meetings or emails recorded.")}</p> : J.conversation.map((a) => (
              <div key={a.id} className="msg">
                <div className="meta">{typeLabel(i, a.type)} · {a.user.name} · {i.day(a.occurredAt)}</div>
                {a.subject}{a.body && a.body !== "✓" && <span className="muted"> — {a.body}</span>}
              </div>
            ))}
            {editable && (
              <div style={{ marginTop: 8 }}>
                <QA label={t("+ Registrar conversación", "+ Log conversation")} right>
                  <form action={logHappened.bind(null, deal.id)} className="qa-form">
                    <H />
                    <select name="type" defaultValue="CALL" aria-label={t("Tipo", "Type")}>
                      <option value="CALL">{t("Llamada", "Call")}</option>
                      <option value="EMAIL">{t("Correo", "Email")}</option>
                      <option value="MEETING">{t("Reunión", "Meeting")}</option>
                    </select>
                    <input name="subject" required placeholder={t("Qué se dijo, en una línea", "What was said, in one line")} />
                    <ValueKindSelect es={i.es} />
                    <button type="submit">{t("Registrar", "Log")}</button>
                  </form>
                </QA>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

