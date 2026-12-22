import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { db } from "@/lib/db";
import { cleanClientDoc, cleanResult, clientDocLeak, mayChangeMeeting } from "@/lib/meeting-rules";
import { supplierNames } from "@/lib/meetings";
import { resetClientDoc, saveClientDoc } from "../../actions";

// The document for the customer, field by field, so the person corrects what the assistant heard wrong before it
// goes anywhere. Saving marks it as reviewed. Empty rows simply do not appear in the document.

export default async function ClientDocPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const user = await requireUser();
  const { t } = makeI18n(user.lang);
  const { id } = await params;
  const sp = await searchParams;
  const m = await db.meeting.findUnique({ where: { id }, select: { id: true, ownerId: true, title: true, topic: true, status: true, result: true, clientDoc: true, account: { select: { name: true } } } });
  if (!m || !mayChangeMeeting(user, m) || m.status !== "DONE") notFound();
  const saved = cleanClientDoc(m.clientDoc);
  const d = saved ?? cleanResult(m.result).cliente ?? { antetitulo: "", titulo: m.topic || m.title, cliente: m.account?.name ?? "", entendimos: { titulo: "", puntos: [] }, retos: [], apoyo: [], ganan: [], plan: [], notas: [], cierre: "" };
  const leak = clientDocLeak(d, await supplierNames());
  const pad = <T,>(rows: T[], n: number, empty: T) => Array.from({ length: n }, (_, k) => rows[k] ?? empty);
  const two = (name: string, rows: { titulo: string; texto: string }[], n: number, a: string, b: string, la = 90, lb = 320) => pad(rows, n, { titulo: "", texto: "" }).map((r, k) => (
    <div className="mt-pair" key={`${name}-${k}`}><span className="mt-k">{k + 1}</span>
      <label>{a}<input name={`${name}.${k}.titulo`} defaultValue={r.titulo} maxLength={la} /></label>
      <label>{b}<textarea name={`${name}.${k}.texto`} defaultValue={r.texto} maxLength={lb} rows={2} /></label>
    </div>
  ));

  return (
    <>
      <div className="ph"><div>
        <p className="src"><Link href={`/mi-dia/reuniones/${m.id}#cliente`}>← {m.topic || m.title}</Link></p>
        <h1>{t("Documento para el cliente", "Document for the customer")}</h1>
        <p>{t("Lee cada casilla: el asistente escribe a partir de lo que oyó. Corrige lo que no sea exacto, borra lo que no quieras decir y guarda. Lo que dejes vacío no aparece. Sin precios, sin fechas que no hayamos prometido, sin nombres de proveedores.", "Read every box: the assistant writes from what it heard. Correct what is not exact, delete what you do not want to say and save. Whatever you leave empty does not appear. No prices, no dates we have not promised, no supplier names.")}</p>
      </div></div>
      {sp.ok === "original" && <div className="note okn">{t("Volviste a lo que escribió el asistente. Aún no está revisado.", "You are back to what the assistant wrote. It is not reviewed yet.")}</div>}
      {sp.err === "titulo" && <div className="note risk">{t("Falta el título del documento. No se guardó.", "The document's title is missing. It was not saved.")}</div>}
      {leak && <div className="note risk"><span>{t(`El documento contiene «${leak}», que es interno o es el nombre de un proveedor nuestro. Quítalo: mientras esté, el documento no se abre.`, `The document contains “${leak}”, which is internal or the name of one of our suppliers. Remove it: while it is there, the document does not open.`)}</span></div>}

      <form action={saveClientDoc.bind(null, m.id)} className="stack mt-form">
        <section className="card">
          <h2>{t("1 · Portada", "1 · Cover")}</h2>
          <label>{t("Título", "Title")}<input name="titulo" required defaultValue={d.titulo} maxLength={110} /></label>
          <div className="mt-row">
            <label>{t("Línea pequeña sobre el título", "Small line above the title")}<input name="antetitulo" defaultValue={d.antetitulo} maxLength={80} placeholder={t("Lo que conversamos y cómo podemos apoyarlos", "What we discussed and how we can support you")} /></label>
            <label>{t("Nombre del cliente", "Customer's name")}<input name="cliente" defaultValue={d.cliente} maxLength={90} /></label>
          </div>
        </section>

        <section className="card">
          <h2>{t("2 · Lo que entendimos", "2 · What we understood")}</h2>
          <p className="src">{t("Hasta cuatro tarjetas con datos que el cliente dijo de su propia operación. La cifra es opcional.", "Up to four cards with facts the customer gave about their own operation. The figure is optional.")}</p>
          <label>{t("Título de la página", "Page title")}<input name="entendimos.titulo" defaultValue={d.entendimos.titulo} maxLength={110} placeholder={t("Así vemos hoy su operación", "How we see your operation today")} /></label>
          {pad(d.entendimos.puntos, 4, { etiqueta: "", valor: "", texto: "" }).map((p, k) => (
            <div className="mt-pair three" key={k}><span className="mt-k">{k + 1}</span>
              <label>{t("Etiqueta", "Label")}<input name={`puntos.${k}.etiqueta`} defaultValue={p.etiqueta} maxLength={60} /></label>
              <label>{t("Cifra", "Figure")}<input name={`puntos.${k}.valor`} defaultValue={p.valor} maxLength={24} /></label>
              <label>{t("Texto", "Text")}<textarea name={`puntos.${k}.texto`} defaultValue={p.texto} maxLength={180} rows={2} /></label>
            </div>
          ))}
        </section>

        <section className="card">
          <h2>{t("3 · Lo que hoy les cuesta", "3 · What it costs them today")}</h2>
          <p className="src">{t("En palabras del cliente. Nada que no hayan dicho.", "In the customer's words. Nothing they did not say.")}</p>
          {two("retos", d.retos, 4, t("Título", "Title"), t("Texto", "Text"))}
        </section>

        <section className="card">
          <h2>{t("4 · Cómo podemos ayudar", "4 · How we can help")}</h2>
          <p className="src">{t("Solo lo que hacemos: localizar, comprar y coordinar el envío. Sin promesas nuevas.", "Only what we do: locate, buy and coordinate shipping. No new promises.")}</p>
          {two("apoyo", d.apoyo, 4, t("Título", "Title"), t("Texto", "Text"))}
          <h3 className="mt-h">{t("Con esto, el cliente gana (panel oscuro, hasta tres)", "With this, the customer gains (dark panel, up to three)")}</h3>
          {two("ganan", d.ganan, 3, t("Título", "Title"), t("Texto", "Text"), 70, 200)}
        </section>

        <section className="card">
          <h2>{t("5 · Próximos pasos", "5 · Next steps")}</h2>
          <p className="src">{t("Solo lo que se acordó en la reunión. Si no hay fecha acordada, deja «Cuándo» vacío.", "Only what was agreed in the meeting. If no date was agreed, leave “When” empty.")}</p>
          {pad(d.plan, 6, { paso: "", texto: "", quien: "NOSOTROS" as const, cuando: "" }).map((p, k) => (
            <div className="mt-pair four" key={k}><span className="mt-k">{k + 1}</span>
              <label>{t("Paso", "Step")}<input name={`plan.${k}.paso`} defaultValue={p.paso} maxLength={70} /></label>
              <label>{t("Quién", "Who")}<select name={`plan.${k}.quien`} defaultValue={p.quien}><option value="NOSOTROS">{t("Nosotros", "Us")}</option><option value="USTEDES">{t("El cliente", "The customer")}</option><option value="JUNTOS">{t("Juntos", "Together")}</option></select></label>
              <label>{t("Cuándo", "When")}<input name={`plan.${k}.cuando`} defaultValue={p.cuando} maxLength={40} /></label>
              <label>{t("Detalle", "Detail")}<textarea name={`plan.${k}.texto`} defaultValue={p.texto} maxLength={200} rows={2} /></label>
            </div>
          ))}
        </section>

        <section className="card">
          <h2>{t("6 · Cierre", "6 · Closing")}</h2>
          <label>{t("Frase de cierre", "Closing sentence")}<input name="cierre" defaultValue={d.cierre} maxLength={260} placeholder={t("¿Les parece que sigamos por aquí?", "Shall we go on from here?")} /></label>
          <p className="src">{t("Notas al pie (opcional, hasta cinco)", "Footnotes (optional, up to five)")}</p>
          {pad(d.notas, 5, "").map((n, k) => <label key={k}><input name={`notas.${k}`} defaultValue={n} maxLength={220} aria-label={t(`Nota ${k + 1}`, `Note ${k + 1}`)} /></label>)}
        </section>

        <div className="row"><button type="submit">{t("Guardar como revisado", "Save as reviewed")}</button><Link className="btn secondary" href={`/mi-dia/reuniones/${m.id}#cliente`}>{t("Volver sin guardar", "Back without saving")}</Link></div>
      </form>
      {saved && <form action={resetClientDoc.bind(null, m.id)} data-confirm={t("¿Volver a lo que escribió el asistente? Se pierden tus correcciones.", "Go back to what the assistant wrote? Your corrections are lost.")} style={{ marginTop: 12 }}><button type="submit" className="secondary sm">{t("Volver a lo que escribió el asistente", "Back to what the assistant wrote")}</button></form>}
    </>
  );
}
