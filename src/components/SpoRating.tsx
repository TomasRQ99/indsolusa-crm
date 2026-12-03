import Link from "next/link";
import { db } from "@/lib/db";
import { makeI18n } from "@/lib/i18n";
import { GOOD_FROM, PROBLEMS, RATING_POINTS, WEAK_UNDER, problemLabel, rowAverage, scoreText } from "@/lib/supplier-rating";
import { daysEarly } from "@/lib/early-arrival";
import { rateSupplier } from "@/app/(app)/compras/rating-actions";

// "Calificar al proveedor" (owner, 2026-12-03): once the products of a purchase arrive, whoever handled it rates the
// supplier from 1 to 5 on five points. Optional, one per purchase, and it can be changed later.

export async function SpoRating({ spoId, lang, editable }: { spoId: string; lang: "ES" | "EN"; editable: boolean }) {
  const i = makeI18n(lang);
  const { t } = i;
  const spo = await db.supplierPO.findUnique({ where: { id: spoId }, select: { receivedAt: true, eta: true, carrierEta: true, shipBy: true, shippedAt: true, earlyDays: true, supplier: { select: { id: true, name: true } }, rating: true, _count: { select: { receipts: true } } } });
  if (!spo || (!spo.receivedAt && !spo._count.receipts)) return null;
  const r = spo.rating;
  const avg = r ? rowAverage(r) : null;
  // What SOLU itself measured about the dates, shown next to «Entregó tarde» so the report rests on a fact.
  const expected = spo.eta ?? spo.carrierEta;
  const signed = spo.earlyDays;
  const lateDays = signed != null ? -signed : spo.receivedAt && expected ? -daysEarly(expected, spo.receivedAt) : null;
  const shipLate = spo.shipBy && spo.shippedAt ? -daysEarly(spo.shipBy, spo.shippedAt) : null;
  const measured = lateDays != null && lateDays > 0 ? t(`SOLU midió: llegó ${lateDays} día(s) después de la fecha esperada.`, `SOLU measured: it arrived ${lateDays} day(s) after the expected date.`)
    : shipLate != null && shipLate > 0 ? t(`SOLU midió: despachó ${shipLate} día(s) después de lo pedido (${i.day(spo.shipBy!)}).`, `SOLU measured: it shipped ${shipLate} day(s) after the date asked (${i.day(spo.shipBy!)}).`)
    : signed != null && signed > 0 ? t(`SOLU midió: llegó ${signed} día(s) antes de lo esperado.`, `SOLU measured: it arrived ${signed} day(s) earlier than expected.`) : signed === 0 ? t("SOLU midió: llegó justo a tiempo.", "SOLU measured: it arrived right on time.") : null;
  const had = r?.problems ?? [];
  const words = [t("muy mal", "very poor"), t("mal", "poor"), t("regular", "fair"), t("bien", "good"), t("excelente", "excellent")];

  return (
    <section className="jblock" id="calificar">
      <div className="jbh"><b>{t("CALIFICAR AL PROVEEDOR", "RATE THE SUPPLIER")}</b><span className="grow" />{had.length > 0 && <span className="sig risk">{t(`${had.length} reporte${had.length === 1 ? "" : "s"}`, `${had.length} report${had.length === 1 ? "" : "s"}`)}</span>}{r && avg != null ? <span className={`sig ${avg >= GOOD_FROM ? "ok" : avg < WEAK_UNDER ? "risk" : "attn"}`}>{t(`Calificado: ${scoreText(avg, true)} de 5`, `Rated: ${scoreText(avg, false)} of 5`)}</span> : had.length ? null : <span className="sig wait">{t("Sin calificar", "Not rated")}</span>}</div>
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
          <fieldset className="rate-row rate-problems" id="reportar">
            <legend><b>{t("¿Hubo algún problema? Repórtalo", "Was there a problem? Report it")}</b><span className="src">{t("Marca lo que pasó. Queda en la página del proveedor y lo ve quien vaya a comprarle. Si pasa después (por ejemplo, deja de responder), vuelve aquí y márcalo.", "Tick what happened. It stays on the supplier's page and whoever buys from them next sees it. If it happens later (for example, they stop answering), come back here and tick it.")}</span></legend>
            {measured && <span className="src">{measured}</span>}
            <div className="rate-checks">
              {PROBLEMS.map((p) => (
                <label key={p.key} className="loc-check rate-check"><input type="checkbox" name="problem" value={p.key} defaultChecked={had.includes(p.key) || (!r && p.key === "LATE" && lateDays != null && lateDays > 0)} /> <span><b>{t(p.es, p.en)}</b>{p.hintEs && <span className="src block">{t(p.hintEs, p.hintEn)}</span>}</span></label>
              ))}
            </div>
          </fieldset>
          <label>{t("Comentario (opcional): qué hizo bien o mal", "Comment (optional): what they did well or badly")}
            <textarea name="note" rows={2} maxLength={600} defaultValue={r?.note ?? ""} />
          </label>
          <div className="row"><button type="submit">{r ? t("Guardar cambios de la calificación", "Save rating changes") : t("Guardar calificación", "Save rating")}</button>{r && <span className="src">{t(`Calificó ${r.ratedByName} el ${i.day(r.updatedAt)}.`, `Rated by ${r.ratedByName} on ${i.day(r.updatedAt)}.`)}</span>}</div>
        </form>
      ) : r ? (
        <dl className="rate-read">
          {RATING_POINTS.map((p) => <div key={p.key}><dt>{t(p.es, p.en)}</dt><dd>{r[p.key] ?? "—"}</dd></div>)}
          {had.length > 0 && <div><dt>{t("Reportes", "Reports")}</dt><dd>{had.map((k) => problemLabel(k, i.es)).join(" · ")}</dd></div>}
          {r.note && <div><dt>{t("Comentario", "Comment")}</dt><dd>{r.note}</dd></div>}
        </dl>
      ) : <p className="src">{t("La califica quien maneja la compra, el responsable de la Necesidad o Dirección.", "It is rated by whoever handles the purchase, the owner of the Need, or management.")}</p>}
    </section>
  );
}
