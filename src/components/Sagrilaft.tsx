import Link from "next/link";
import { db } from "@/lib/db";
import { dayInput } from "@/lib/domain";
import { LIST_LINKS, REVIEW_CHECKS, REVIEW_RESULTS, mapsSearchUrl, needsReview, resultLabel, reviewStatus, stateAdvice, stateLabel, stateTone, supplierReviewStatus } from "@/lib/sagrilaft";
import { addReviewFiles, recordReview, removeReview } from "@/app/(app)/suppliers/review-actions";

type T = (es: string, en: string) => string;

/** One line wherever a supplier is about to be used (the Need, the purchase order): shown only when its SAGRILAFT
 *  study is missing, out of date, about to run out or negative. It warns; it does not stop the work. */
export async function SagrilaftNote({ supplierId, t }: { supplierId: string; t: T }) {
  const [s, st] = await Promise.all([db.supplier.findUnique({ where: { id: supplierId }, select: { name: true } }), supplierReviewStatus(supplierId)]);
  if (!s || st.state === "OK") return null;
  return (
    <p className={`note ${st.state === "SOON" ? "attn" : "risk"}`} role="status" id="sagrilaft-aviso">
      <b>SAGRILAFT.</b> {stateAdvice(st, s.name, t)}{" "}
      <Link href={`/suppliers/${supplierId}#sagrilaft`}>{t("Registrar el estudio", "Record the study")} →</Link>
    </p>
  );
}

/** The supplier's SAGRILAFT file: where it stands today, every study made, and the form for a new one. */
export async function SagrilaftBlock({ supplier, t, day, ok, err, gerencia }: {
  supplier: { id: string; name: string; country: string | null; createdAt: Date }; t: T; day: (d: Date) => string; ok?: string; err?: string; gerencia: boolean;
}) {
  const now = new Date();
  const rows = await db.supplierReview.findMany({
    where: { supplierId: supplier.id }, orderBy: [{ reviewedAt: "desc" }, { createdAt: "desc" }],
    include: { files: { select: { id: true, kind: true, fileName: true, size: true }, orderBy: { createdAt: "asc" } } },
  });
  const st = reviewStatus(rows[0], now);
  const OK: Record<string, string> = {
    sag: t("Estudio guardado, con su PDF, en el archivo de este proveedor.", "Study saved, with its PDF, in this supplier's file."),
    "sag-sin-pdf": t("Estudio guardado. Falta el PDF: súbelo abajo, en «Agregar el PDF», cuando lo tengas.", "Study saved. The PDF is missing: upload it below, under “Add the PDF”, when you have it."),
    "sag-parte": t("Estudio guardado, pero algún archivo no se pudo subir: solo PDF o imagen, de hasta 10 MB.", "Study saved, but a file could not be uploaded: only PDF or image, up to 10 MB."),
    "sag-archivo": t("Archivo agregado al estudio.", "File added to the study."),
    "sag-nada": t("No se subió ningún archivo: solo PDF o imagen, de hasta 10 MB.", "No file was uploaded: only PDF or image, up to 10 MB."),
    "sag-quitado": t("Registro quitado.", "Record removed."),
  };
  const ERR: Record<string, string> = {
    "sag-fecha": t("Falta la fecha en que se hizo el estudio (no puede ser una fecha futura).", "The date the study was made is missing (it cannot be in the future)."),
    "sag-resultado": t("Falta el resultado del estudio.", "The result of the study is missing."),
    "sag-permiso": t("Solo Gerencia puede quitar un estudio.", "Only Management can remove a study."),
  };
  const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <section className="jblock" id="sagrilaft">
      <div className="jbh"><b>{t("SAGRILAFT · ESTUDIO DEL PROVEEDOR", "SAGRILAFT · SUPPLIER STUDY")}</b><span className="grow" /><span className={`sig ${stateTone(st.state)}`}>{stateLabel(st, t, day)}</span></div>
      {ok && OK[ok] && <p className={`note ${ok === "sag-parte" || ok === "sag-nada" || ok === "sag-sin-pdf" ? "attn" : "okn"}`} role="status">{OK[ok]}</p>}
      {err && ERR[err] && <p className="note risk" role="alert">{ERR[err]}</p>}
      <p className="src">{t("Con cada proveedor nuevo, y después una vez al año: se revisa que la empresa y sus socios no aparezcan en listas de lavado de activos, financiación del terrorismo o armas, y se confirma en Google Maps que la empresa existe. SOLU guarda aquí el registro y su PDF, y cuenta el año.", "With every new supplier, and then once a year: the company and its partners are checked against money-laundering, terrorism-financing and weapons lists, and Google Maps confirms the company exists. SOLU keeps the record and its PDF here, and counts the year.")}</p>
      {needsReview(st.state) && <p className="note risk" style={{ marginTop: 8 }}>{stateAdvice(st, supplier.name, t)}</p>}
      {st.state === "SOON" && <p className="note attn" style={{ marginTop: 8 }}>{stateAdvice(st, supplier.name, t)}</p>}

      {rows.length > 0 && (
        <ul className="plain sag-list">
          {rows.map((r, n) => {
            const study = r.files.filter((f) => f.kind === "STUDY");
            return (
              <li key={r.id} className={n === 0 ? "on" : undefined}>
                <div className="sag-h">
                  <b>{day(r.reviewedAt)}</b>
                  <span className={`sig ${r.result === "CLEAR" ? "ok" : r.result === "REJECTED" ? "risk" : "attn"}`}>{resultLabel(r.result, t)}</span>
                  <span className="src">{r.kind === "FIRST" ? t("primer estudio", "first study") : t("revisión anual", "yearly review")} · {t(`vale hasta ${day(r.validUntil)}`, `good until ${day(r.validUntil)}`)}</span>
                </div>
                <ul className="plain sag-checks">
                  {REVIEW_CHECKS.map((c) => <li key={c.k} className={r.checks.includes(c.k) ? "yes" : "no"}>{r.checks.includes(c.k) ? "✓" : "—"} {t(c.es, c.en)}</li>)}
                </ul>
                <dl className="filedl">
                  {r.partners && <><dt>{t("Socios y representante consultados", "Partners and representative looked up")}</dt><dd>{r.partners}</dd></>}
                  {r.provider && <><dt>{t("Quién hizo el estudio", "Who made the study")}</dt><dd>{r.provider}</dd></>}
                  {(r.mapsAddress || r.mapsUrl) && <><dt>Google Maps</dt><dd>{r.mapsAddress}{r.mapsAddress && r.mapsUrl ? " · " : ""}{r.mapsUrl && <a href={r.mapsUrl} target="_blank" rel="noopener noreferrer">{t("abrir el lugar", "open the place")}</a>}</dd></>}
                  {r.note && <><dt>{t("Nota", "Note")}</dt><dd>{r.note}</dd></>}
                  <dt>{t("Archivos", "Files")}</dt>
                  <dd>
                    {r.files.map((f) => <span key={f.id} className="sag-file"><a href={`/suppliers/revision/${f.id}`} target="_blank" rel="noopener">{f.kind === "MAPS" ? "Google Maps: " : ""}{f.fileName}</a> <span className="src">{kb(f.size)}</span></span>)}
                    {study.length === 0 && <b className="risk-t">{t("Falta: el PDF del estudio.", "Missing: the study's PDF.")} </b>}
                    <details className="sag-add">
                      <summary className="link small">{study.length === 0 ? t("Agregar el PDF", "Add the PDF") : t("Agregar otro archivo", "Add another file")}</summary>
                      <form action={addReviewFiles.bind(null, r.id)} className="inline" style={{ alignItems: "flex-end" }}>
                        <label>{t("Qué es", "What it is")}<select name="kind" defaultValue="STUDY"><option value="STUDY">{t("El estudio (PDF)", "The study (PDF)")}</option><option value="MAPS">{t("Captura de Google Maps", "Google Maps capture")}</option></select></label>
                        <label>{t("Archivo (PDF o imagen, hasta 10 MB)", "File (PDF or image, up to 10 MB)")}<input name="files" type="file" multiple required accept="application/pdf,image/*" /></label>
                        <button type="submit" className="secondary">{t("Subir archivo", "Upload file")}</button>
                      </form>
                    </details>
                  </dd>
                </dl>
                <span className="src">{t(`Registrado por ${r.recordedByName} el ${day(r.createdAt)}`, `Recorded by ${r.recordedByName} on ${day(r.createdAt)}`)}</span>
                {gerencia && <form action={removeReview.bind(null, r.id)} data-confirm={t("¿Quitar este estudio y sus archivos? No se puede deshacer.", "Remove this study and its files? It cannot be undone.")} style={{ display: "inline", marginLeft: 10 }}><button type="submit" className="link small">{t("Quitar (se registró por error)", "Remove (recorded by mistake)")}</button></form>}
              </li>
            );
          })}
        </ul>
      )}

      <details className="sag-new" open={rows.length === 0 || !!err}>
        <summary className="qa-btn">{rows.length === 0 ? t("Registrar el estudio SAGRILAFT", "Record the SAGRILAFT study") : t("Registrar la revisión de este año", "Record this year's review")}</summary>
        <p className="small" style={{ margin: "10px 0 6px" }}>
          <b>{t("Antes de llenar:", "Before filling in:")}</b>{" "}
          <a className="btn secondary sm" href={mapsSearchUrl(supplier.name, supplier.country)} target="_blank" rel="noopener noreferrer">{t("Buscar la empresa en Google Maps", "Look the company up on Google Maps")}</a>{" "}
          <span className="src">{t("Listas para consultar a mano:", "Lists to look up by hand:")} {LIST_LINKS.map((l, k) => <span key={l.href}>{k ? " · " : ""}<a href={l.href} target="_blank" rel="noopener noreferrer">{t(l.es, l.en)}</a></span>)}</span>
        </p>
        <form action={recordReview.bind(null, supplier.id)} className="stack jform" style={{ maxWidth: 720 }}>
          <div className="row">
            <label>{t("Fecha del estudio", "Date of the study")}<input name="reviewedAt" type="date" required defaultValue={dayInput(now)} max={dayInput(now)} /></label>
            <label style={{ flex: 1 }}>{t("Quién hizo el estudio (firma, herramienta o persona)", "Who made the study (firm, tool or person)")}<input name="provider" maxLength={160} /></label>
          </div>
          <fieldset className="sag-set">
            <legend>{t("Resultado", "Result")} *</legend>
            {REVIEW_RESULTS.map((r) => <label key={r.k} className="sag-opt check"><input type="radio" name="result" value={r.k} required /> {t(r.es, r.en)}</label>)}
          </fieldset>
          <fieldset className="sag-set">
            <legend>{t("Qué se revisó (marca lo que se hizo)", "What was checked (tick what was done)")}</legend>
            {REVIEW_CHECKS.map((c) => <label key={c.k} className="sag-opt check"><input type="checkbox" name="checks" value={c.k} /> {t(c.es, c.en)}</label>)}
          </fieldset>
          <label>{t("Socios y representante legal que se consultaron", "Partners and legal representative looked up")}<input name="partners" maxLength={600} placeholder={t("Nombres, separados por coma", "Names, separated by commas")} /></label>
          <div className="row">
            <label style={{ flex: 1 }}>{t("Dirección que muestra Google Maps", "Address shown by Google Maps")}<input name="mapsAddress" maxLength={300} /></label>
            <label style={{ flex: 1 }}>{t("Enlace del lugar en Google Maps", "Link to the place on Google Maps")}<input name="mapsUrl" maxLength={600} placeholder="https://maps.app.goo.gl/…" /></label>
          </div>
          <div className="row">
            <label style={{ flex: 1 }}>{t("PDF del estudio (hasta 10 MB)", "PDF of the study (up to 10 MB)")}<input name="study" type="file" multiple accept="application/pdf,image/*" /></label>
            <label style={{ flex: 1 }}>{t("Captura de Google Maps (opcional)", "Google Maps capture (optional)")}<input name="mapsFile" type="file" accept="application/pdf,image/*" /></label>
          </div>
          <label>{t("Nota", "Note")}<textarea name="note" rows={2} maxLength={1000} /></label>
          <div><button type="submit">{t("Guardar estudio", "Save study")}</button></div>
          <span className="src">{t("Solo la fecha y el resultado son obligatorios. El PDF se puede subir después, pero el registro queda marcado «Falta: el PDF del estudio» hasta que esté. El estudio vale un año desde su fecha.", "Only the date and the result are required. The PDF can be uploaded later, but the record stays marked “Missing: the study's PDF” until it is there. The study is good for one year from its date.")}</span>
        </form>
      </details>
    </section>
  );
}
