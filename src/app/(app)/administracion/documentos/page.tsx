import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { db } from "@/lib/db";
import { addDays, daysBetween, today } from "@/lib/domain";
import { canPrepareDocs } from "@/lib/permissions";
import { DOC_STATES, docState, wantsOf } from "@/lib/doc-request";
import { docInclude, linesOf, type DocRow } from "@/lib/doc-requests";
import { DocFiles, DocFlash, unitsText } from "@/components/DocRequests";
import { takeRequest } from "./actions";

// Administración → Documentos: everything accounting was asked to prepare, the oldest first.

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ docs?: string }> }) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const sp = await searchParams;
  const T = today();
  const [open, done] = await Promise.all([
    db.docRequest.findMany({ where: { state: { in: ["REQUESTED", "IN_PROGRESS", "RETURNED"] } }, orderBy: { requestedAt: "asc" }, include: docInclude }),
    db.docRequest.findMany({ where: { state: { in: ["READY", "CANCELLED"] }, requestedAt: { gte: addDays(T, -60) } }, orderBy: { requestedAt: "desc" }, take: 60, include: docInclude }),
  ]);
  const prep = canPrepareDocs(user);
  const count = (s: string) => open.filter((r) => r.state === s).length;

  const Table = ({ rows, files }: { rows: DocRow[]; files?: boolean }) => (
    <div className="tscroll"><table>
      <thead><tr><th>{t("Solicitud", "Request")}</th><th>{t("Cliente y Necesidad", "Customer and Need")}</th><th>{t("Qué piden", "What is asked")}</th><th>{t("Productos", "Products")}</th><th>{files ? t("Documentos", "Documents") : t("Promesa al cliente", "Customer promise")}</th><th>{t("Estado", "Status")}</th></tr></thead>
      <tbody>{rows.map((r) => {
        const S = DOC_STATES[docState(r.state)], w = wantsOf(r), age = Math.max(0, daysBetween(r.requestedAt, T));
        return (
          <tr key={r.id}>
            <td><Link href={`/administracion/documentos/${r.id}`}><b className="mono">{r.code}</b></Link><span className="src block">{r.requestedBy.name} · {files ? i.day(r.requestedAt) : age === 0 ? t("hoy", "today") : t(`hace ${age} ${age === 1 ? "día" : "días"}`, `${age} ${age === 1 ? "day" : "days"} ago`)}</span></td>
            <td className="small">{r.deal.account.name}<span className="src block"><Link href={`/deals/${r.deal.id}`}>{r.deal.code ?? r.deal.title}</Link>{r.dispatchOrder ? <> · <Link href={`/operaciones/despachos/${r.dispatchOrder.id}`}>{r.dispatchOrder.code}</Link></> : null}</span></td>
            <td className="small">{t(w.es, w.en)}{r.note && <span className="src block">{r.note}</span>}</td>
            <td className="small">{unitsText(linesOf(r)).slice(0, 110) || t("La entrega completa", "The whole delivery")}</td>
            <td className="small">{files ? <DocFiles r={r} i={i} /> : r.delivery ? <span>{t("Ya entregado", "Already delivered")}<span className="src block">{r.delivery.code}</span></span> : r.deal.promisedDate ? <span className={`mono${r.deal.promisedDate < T ? " risk-t" : ""}`}>{i.day(r.deal.promisedDate)}</span> : "—"}</td>
            <td className="small"><span className={`sig ${S.tone}`}>{t(S.es, S.en)}</span>{r.takenBy && <span className="src block">{r.takenBy.name}</span>}
              {prep && r.state === "REQUESTED" && !r.takenById && <form action={takeRequest.bind(null, r.id, `/administracion/documentos/${r.id}`)} style={{ marginTop: 4 }}><button type="submit" className="sm">{t("Tomar esta solicitud", "Take this request")}</button></form>}
            </td>
          </tr>
        );
      })}</tbody>
    </table></div>
  );

  return (
    <>
      <div className="ph"><div>
        <h1>{t("Documentos por elaborar", "Documents to prepare")}</h1>
        <p>{t("Las remisiones y facturas que los negociadores piden para una entrega. La más antigua va primero. Quien toma una solicitud queda a cargo.", "The delivery notes and invoices the negotiators request for a delivery. The oldest goes first. Whoever takes a request is in charge of it.")}</p>
      </div></div>
      <DocFlash code={sp.docs} i={i} />
      <section className="sum">
        {(["REQUESTED", "IN_PROGRESS", "RETURNED"] as const).map((s) => <div key={s}><span className="k">{s === "REQUESTED" ? t("Por tomar", "To take") : s === "IN_PROGRESS" ? t("En proceso", "In progress") : t("Esperan respuesta", "Waiting for an answer")}</span><span className="v">{count(s)}</span></div>)}
      </section>
      <div className="card flush">{open.length ? <Table rows={open} /> : <p className="empty" style={{ padding: 16 }}><b>{t("No hay documentos por elaborar", "No documents to prepare")}</b><br /><span className="small muted">{t("Se piden desde la Necesidad o desde la entrega, con «Solicitar documentos a contabilidad».", "They are requested from the Need or from the delivery, with «Request documents from accounting».")}</span></p>}</div>
      {done.length > 0 && <details className="card" style={{ marginTop: 12 }}><summary><b>{t(`Listas y canceladas, últimos 60 días (${done.length})`, `Ready and cancelled, last 60 days (${done.length})`)}</b></summary><Table rows={done} files /></details>}
    </>
  );
}
