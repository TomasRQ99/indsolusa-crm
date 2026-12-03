import Link from "next/link";
import { db } from "@/lib/db";
import { makeI18n } from "@/lib/i18n";
import { GOOD_FROM, RATING_POINTS, WEAK_UNDER, rowAverage, scoreText } from "@/lib/supplier-rating";
import { rateSupplier } from "@/app/(app)/compras/rating-actions";

// "Calificar al proveedor" (owner, 2026-12-03): once the products of a purchase arrive, whoever handled it rates the
// supplier from 1 to 5 on five points. Optional, one per purchase, and it can be changed later.

export async function SpoRating({ spoId, lang, editable }: { spoId: string; lang: "ES" | "EN"; editable: boolean }) {
  const i = makeI18n(lang);
  const { t } = i;
  const spo = await db.supplierPO.findUnique({ where: { id: spoId }, select: { receivedAt: true, supplier: { select: { id: true, name: true } }, rating: true, _count: { select: { receipts: true } } } });
  if (!spo || (!spo.receivedAt && !spo._count.receipts)) return null;
  const r = spo.rating;
  const avg = r ? rowAverage(r) : null;
  const words = [t("muy mal", "very poor"), t("mal", "poor"), t("regular", "fair"), t("bien", "good"), t("excelente", "excellent")];

  return (
    <section className="jblock" id="calificar">
      <div className="jbh"><b>{t("CALIFICAR AL PROVEEDOR", "RATE THE SUPPLIER")}</b><span className="grow" />{r && avg != null ? <span className={`sig ${avg >= GOOD_FROM ? "ok" : avg < WEAK_UNDER ? "risk" : "attn"}`}>{t(`Calificado: ${scoreText(avg, true)} de 5`, `Rated: ${scoreText(avg, false)} of 5`)}</span> : <span className="sig wait">{t("Sin calificar", "Not rated")}</span>}</div>
      <p className="src">{t(`Ya llegaron productos de esta compra. Califica a ${spo.supplier.name} de 1 (muy mal) a 5 (excelente). Deja en «No sé» lo que no puedas juzgar. La calificación se ve al elegir proveedor en Localizar repuestos y en su página.`, `Products of this purchase have arrived. Rate ${spo.supplier.name} from 1 (very poor) to 5 (excellent). Leave “Don't know” on what you cannot judge. The rating shows when choosing a supplier in Find parts and on its page.`)} <Link href={`/suppliers/${spo.supplier.id}#calificacion`}>{t("Ver sus calificaciones", "See its ratings")}</Link></p>
      {editable ? (
        <form action={rateSupplier.bind(null, spoId)} className="rate-form">
          {RATING_POINTS.map((p) => (
            <fieldset key={p.key} className="rate-row">
              <legend><b>{t(p.es, p.en)}</b><span className="src">{t(p.hintEs, p.hintEn)}</span></legend>
              <div className="rate-opts">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n} title={words[n - 1]}><input type="radio" name={p.key} value={n} defaultChecked={r?.[p.key] === n} /><span>{n}</span></label>
                ))}
                <label className="rate-na"><input type="radio" name={p.key} value="" defaultChecked={!r || r[p.key] == null} /><span>{t("No sé", "Don't know")}</span></label>
              </div>
            </fieldset>
          ))}
          <label>{t("Comentario (opcional): qué hizo bien o mal", "Comment (optional): what they did well or badly")}
            <textarea name="note" rows={2} maxLength={600} defaultValue={r?.note ?? ""} />
          </label>
          <div className="row"><button type="submit">{r ? t("Guardar cambios de la calificación", "Save rating changes") : t("Guardar calificación", "Save rating")}</button>{r && <span className="src">{t(`Calificó ${r.ratedByName} el ${i.day(r.updatedAt)}.`, `Rated by ${r.ratedByName} on ${i.day(r.updatedAt)}.`)}</span>}</div>
        </form>
      ) : r ? (
        <dl className="rate-read">
          {RATING_POINTS.map((p) => <div key={p.key}><dt>{t(p.es, p.en)}</dt><dd>{r[p.key] ?? "—"}</dd></div>)}
          {r.note && <div><dt>{t("Comentario", "Comment")}</dt><dd>{r.note}</dd></div>}
        </dl>
      ) : <p className="src">{t("La califica quien maneja la compra, el responsable de la Necesidad o Dirección.", "It is rated by whoever handles the purchase, the owner of the Need, or management.")}</p>}
    </section>
  );
}
