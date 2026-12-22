import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canEditOps } from "@/lib/permissions";
import { makeI18n } from "@/lib/i18n";
import { db } from "@/lib/db";
import { PrintButton } from "@/components/PrintButton";
import { buildStudy, originFirm, originLabel, type Study, type StudyRow } from "@/lib/purchase-study";
import { repLevel } from "@/lib/supplier-reputation";
import { scoreTone } from "@/lib/lead-score";
import { tariffSummary } from "@/lib/tariff-check";
import { levelLabel, levelTone } from "@/lib/tariff";
import { saveStudy } from "./actions";

// Estudio de mercado de compra (owner, 2026-12-07): every price and availability SOLU already holds for the pieces
// of this Need, side by side, so the negotiator can decide and leave the decision written.
export default async function StudyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string; v?: string }> }) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const { id } = await params;
  const sp = await searchParams;
  const deal = await db.deal.findUnique({ where: { id }, select: { id: true, code: true, title: true, ownerId: true, locatedSupplierId: true, account: { select: { name: true } } } });
  if (!deal) notFound();
  const editable = canEditOps(user, deal.ownerId);
  const [live, saved, tariff] = await Promise.all([
    buildStudy(id),
    db.purchaseStudy.findMany({ where: { dealId: id }, orderBy: { createdAt: "desc" }, take: 10 }),
    tariffSummary(id),
  ]);
  // ?v=<id>: a saved study is shown exactly as it was the day it was saved.
  const old = sp.v ? saved.find((x) => x.id === sp.v) ?? null : null;
  const S = (old ? (old.snapshot as unknown as Study) : live);
  const last = saved[0] ?? null;
  const chosenKey = old ? old.chosenKey : last?.chosenKey ?? null;
  const usd = (v: number | null) => (v == null ? "—" : `USD ${i.n2(v)}`);
  const when = (iso: string) => i.date(new Date(iso));
  const all = S.pieces.flatMap((p) => p.rows);
  const stockText = (r: StudyRow) => (r.stock === "IN" ? t("Dice que la tiene", "Says it has it") : r.stock === "OUT" ? t("No inmediata", "Not immediate") : t("Sin dato: preguntar", "Not known: ask"));

  return (
    <div className="jw ms">
      <header className="jh">
        <div className="jh-top">
          <p className="crumb k"><Link href={`/deals/${id}?tab=locate#estudio`}>{deal.code ?? t("Necesidad", "Need")}</Link> · {deal.account.name}</p>
          <span className="jid">{t("Estudio de mercado de compra", "Purchase market study")}</span>
          <span className="grow" />
          <PrintButton label={t("Imprimir / guardar PDF", "Print / save PDF")} />
        </div>
        <div className="jh-title"><h1>{t("Estudio de mercado de compra", "Purchase market study")}</h1></div>
        <p className="jh-sub">{deal.title} · {old ? t(`como se guardó el ${i.date(old.createdAt)} por ${old.decidedByName}`, `as saved on ${i.date(old.createdAt)} by ${old.decidedByName}`) : t(`con lo que SOLU sabe hoy, ${when(S.madeAt)}`, `with what SOLU knows today, ${when(S.madeAt)}`)}</p>
      </header>

      {old && <p className="note attn no-print">{t("Estás viendo un estudio guardado: no cambia aunque después lleguen precios nuevos.", "You are looking at a saved study: it does not change even if new prices arrive later.")} <Link href={`/deals/${id}/estudio`}>{t("Ver el estudio de hoy", "See today's study")} →</Link></p>}
      {sp.ok === "guardado" && <p className="note okn" role="status">{t("Decisión guardada con el estudio tal como está hoy. Queda en la historia de abajo.", "Decision saved with the study as it stands today. It stays in the history below.")}</p>}
      {sp.err === "decision" && <p className="note risk" role="alert">{t("Falta: elegir una opción de la tabla, o escribir por qué todavía no se decide.", "Missing: pick an option from the table, or write why it is not decided yet.")}</p>}

      <section className="jblock">
        <p className="src" style={{ margin: 0 }}>{t("SOLU pone aquí, lado a lado, todos los precios y la disponibilidad que ya tiene de cada pieza: lo que nos cotizaron los proveedores, lo que pagamos antes y lo que publican los vendedores en internet. Todo se pasa a dólares con la tasa de mercado de hoy para poder comparar. SOLU no elige: marca el precio más bajo, la entrega más rápida y las alertas; la decisión es del negociador.", "SOLU lays here, side by side, every price and availability it already holds for each piece: what suppliers quoted us, what we paid before and what sellers publish on the internet. Everything is turned into dollars at today's market rate so it can be compared. SOLU does not choose: it marks the lowest price, the fastest delivery and the warnings; the decision is the negotiator's.")}</p>
        <div className="ms-top">
          <div><span className="k">{t("OPCIONES", "OPTIONS")}</span><b>{S.total}</b><span className="src">{t(`${S.priced} con precio`, `${S.priced} with a price`)}</span></div>
          {S.pieces.length === 1 && S.pieces[0].minUsd != null && <>
            <div><span className="k">{t("PRECIO MÁS BAJO", "LOWEST PRICE")}</span><b>{usd(S.pieces[0].minUsd)}</b><span className="src">{t("por unidad", "per unit")}</span></div>
            <div><span className="k">{t("MEDIANA", "MEDIAN")}</span><b>{usd(S.pieces[0].medianUsd)}</b><span className="src">{t("el precio del medio", "the middle price")}</span></div>
            <div><span className="k">{t("PRECIO MÁS ALTO", "HIGHEST PRICE")}</span><b>{usd(S.pieces[0].maxUsd)}</b><span className="src">{S.pieces[0].spreadPct != null ? t(`${S.pieces[0].spreadPct} % sobre el más bajo`, `${S.pieces[0].spreadPct} % above the lowest`) : ""}</span></div>
          </>}
          {tariff && <div><span className="k">{t("POSICIÓN ARANCELARIA", "TARIFF HEADING")}</span><b className="mono">{tariff.codes[0] ?? "—"}</b><span className={`sig ${levelTone(tariff.worst)}`}>{tariff.worst === "NONE" ? t("Sin restricciones encontradas", "No restrictions found") : levelLabel(tariff.worst, t)}</span></div>}
        </div>
        {!tariff && <p className="src no-print" style={{ marginTop: 8 }}>{t("Todavía no se ha revisado la posición arancelaria ni las restricciones de estas piezas.", "The tariff heading and the restrictions of these pieces have not been checked yet.")} <Link href={`/deals/${id}?tab=locate#arancel`}>{t("Revisarlas", "Check them")} →</Link></p>}
      </section>

      {S.pieces.length === 0 && <p className="note risk">{t("Falta: el producto o repuesto de esta Necesidad.", "Missing: this Need's product or spare part.")} <Link href={`/deals/${id}?tab=locate#pieza`}>{t("Agregarlo", "Add it")} →</Link></p>}

      {S.pieces.map((p) => (
        <section className="jblock" key={p.n} id={`pieza-${p.n}`}>
          <div className="jbh"><b>{p.n}. {p.code ?? t("SIN NÚMERO DE PARTE", "NO PART NUMBER")}</b><span className="src">{p.description.slice(0, 120)} · {t("cant.", "qty")} {p.qty}</span><span className="grow" />{p.priced >= 2 && <span className="sig info">{t(`de ${usd(p.minUsd)} a ${usd(p.maxUsd)}`, `from ${usd(p.minUsd)} to ${usd(p.maxUsd)}`)}</span>}</div>
          {p.rows.length === 0 ? (
            <p className="small muted">{t("SOLU todavía no tiene ningún precio ni vendedor para esta pieza. Mira abajo «Lo que falta para decidir mejor».", "SOLU has no price or seller for this piece yet. See “What is missing to decide better” below.")}</p>
          ) : (
            <div className="tscroll"><table className="ms-table">
              <thead><tr>
                {editable && !old && <th className="no-print" />}
                <th>{t("Vendedor", "Seller")}</th><th>{t("De dónde sale el dato", "Where the fact comes from")}</th><th className="n">{t("Precio por unidad", "Price per unit")}</th><th className="n">≈ USD</th><th className="n">{t("Total", "Total")} ×{p.qty}</th><th>{t("Disponibilidad", "Availability")}</th><th>{t("Qué sabemos del vendedor", "What we know of the seller")}</th>
              </tr></thead>
              <tbody>
                {p.rows.map((r) => (
                  <tr key={r.key} className={r.key === chosenKey ? "on" : undefined}>
                    {editable && !old && <td className="no-print"><input type="radio" name="chosen" value={r.key} form="ms-decision" defaultChecked={r.key === chosenKey} aria-label={t(`Elegir ${r.seller}`, `Choose ${r.seller}`)} /></td>}
                    <td>
                      <b>{r.supplierId ? <Link href={`/suppliers/${r.supplierId}`}>{r.seller}</Link> : r.seller}</b>{r.key === chosenKey && <span className="sig ok" style={{ marginLeft: 6 }}>{t("Elegida", "Chosen")}</span>}
                      <span className="src block">{r.country ?? t("país sin dato", "country not known")}</span>
                    </td>
                    <td><Link href={r.href}>{originLabel(r.origin, t)}</Link><span className="src block">{when(r.at)} · {originFirm(r.origin, t)}</span></td>
                    <td className="n">{r.unit == null ? <span className="muted">{t("no lo publica", "not shown")}</span> : <span className="mono">{r.currency ?? "USD"} {i.n2(r.unit)}</span>}</td>
                    <td className="n"><span className="mono val">{r.usd == null ? "—" : i.n2(r.usd)}</span>{r.lowest && <span className="sig ok block-chip">{t("Precio más bajo", "Lowest price")}</span>}{r.usd != null && p.refUsd != null && !r.lowest && r.usd !== p.refUsd && <span className="src block">{r.usd > p.refUsd ? "+" : "−"}{Math.abs(Math.round((r.usd / p.refUsd - 1) * 100))} % {t("frente al más bajo", "vs the lowest")}</span>}</td>
                    <td className="n mono">{r.usd == null ? "—" : i.n2(r.usd * p.qty)}</td>
                    <td><span className={`sig ${r.stock === "IN" ? "ok" : r.stock === "OUT" ? "attn" : "wait"}`}>{stockText(r)}</span>{r.availability && <span className="src block">«{r.availability}»</span>}{r.fastest && <span className="sig ok block-chip">{t("Entrega más rápida", "Fastest delivery")}</span>}</td>
                    <td className="small">
                      {r.score != null && <span className={`sig ${scoreTone(r.score)}`}>{t(`Puntaje ${r.score} de 100`, `Score ${r.score} of 100`)}</span>}{" "}
                      {r.rep != null && <span className={`sig ${repLevel(r.rep).tone}`}>{t(`Reputación ${r.rep}`, `Reputation ${r.rep}`)}</span>}{" "}
                      {r.sagrilaft === "OK" || r.sagrilaft === "SOON" ? <span className="sig ok">{t("SAGRILAFT vigente", "SAGRILAFT valid")}</span> : null}
                      {r.score == null && r.rep == null && !r.supplierId && <span className="src">{t("vendedor nuevo para nosotros", "a seller new to us")}</span>}
                      {r.flags.length > 0 && <ul className="plain ms-flags">{r.flags.map((f, k) => <li key={k}>{t(f.es, f.en)}</li>)}</ul>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
      ))}

      {(S.rates.length > 0 || S.noRate.length > 0 || all.some((r) => r.origin === "INTERNET" && !r.supplierId)) && (
        <p className="src">
          {S.rates.length > 0 && <>{t("Tasas de mercado usadas", "Market rates used")}: {S.rates.map((r) => `1 ${r.currency} = USD ${r.usdPerUnit.toFixed(4)}`).join(" · ")}. </>}
          {S.noRate.length > 0 && <>{t(`Sin tasa para ${S.noRate.join(", ")}: esos precios no entran en la comparación en dólares.`, `No rate for ${S.noRate.join(", ")}: those prices are left out of the dollar comparison.`)} </>}
          {all.some((r) => r.origin === "INTERNET" && !r.supplierId) && t("A un vendedor nuevo hay que hacerle el estudio SAGRILAFT antes de comprarle.", "A new seller needs the SAGRILAFT study before buying from it.")}
        </p>
      )}

      {!old && S.gaps.length > 0 && (
        <section className="jblock no-print" id="falta">
          <div className="jbh"><b>{t("LO QUE FALTA PARA DECIDIR MEJOR", "WHAT IS MISSING TO DECIDE BETTER")}</b></div>
          <ul className="ms-gaps">{S.gaps.map((g, k) => <li key={k}>{t(g.es, g.en)}{g.href && <> <Link href={g.href}>{t("Ir", "Go")} →</Link></>}</li>)}</ul>
        </section>
      )}

      <section className="jblock" id="decision">
        <div className="jbh"><b>{t("DECISIÓN DEL NEGOCIADOR", "THE NEGOTIATOR'S DECISION")}</b><span className="grow" />{last ? <span className="sig ok">{t(`Guardada · ${i.date(last.createdAt)}`, `Saved · ${i.date(last.createdAt)}`)}</span> : <span className="sig wait">{t("Sin decidir", "Not decided")}</span>}</div>
        {(old ?? last) && (
          <dl className="qv-dl">
            <dt>{t("Se eligió", "Chosen")}</dt><dd>{(old ?? last)!.chosenLabel ?? <span className="muted">{t("todavía ninguna", "none yet")}</span>}</dd>
            <dt>{t("Por qué", "Why")}</dt><dd>{(old ?? last)!.reason ?? <span className="muted">{t("sin nota", "no note")}</span>}</dd>
            <dt>{t("Quién", "Who")}</dt><dd>{(old ?? last)!.decidedByName} · {i.date((old ?? last)!.createdAt)}</dd>
          </dl>
        )}
        {editable && !old && (
          <form id="ms-decision" action={saveStudy.bind(null, id)} className="stack jform no-print" style={{ maxWidth: 720, marginTop: 10 }}>
            <span className="src">{all.length ? t("Marca en la tabla de arriba la opción con la que vas a seguir y escribe por qué. Si no es la más barata, di qué pesó más (entrega, confianza, historia con el proveedor).", "Tick in the table above the option you will go on with and write why. If it is not the cheapest, say what weighed more (delivery, confidence, history with the supplier).") : t("Todavía no hay opciones para elegir. Puedes dejar escrito por qué no se decide aún.", "There are no options to choose yet. You can leave written why it is not decided yet.")}</span>
            <label>{t("Por qué esta opción", "Why this option")}<textarea name="reason" rows={2} maxLength={800} defaultValue={last?.reason ?? ""} /></label>
            <div><button type="submit">{t("Guardar estudio y decisión", "Save study and decision")}</button></div>
            <span className="src">{t("Se guarda la tabla tal como está hoy, con tu nombre y la fecha. Elegir aquí no cambia la fuente de la Necesidad: eso se hace en Localizar o en Fuente.", "The table is saved as it stands today, with your name and the date. Choosing here does not change the Need's source: that is done under Locate or Source.")}</span>
          </form>
        )}
      </section>

      {saved.length > 0 && (
        <section className="jblock no-print" id="historia">
          <div className="jbh"><b>{t("ESTUDIOS GUARDADOS", "SAVED STUDIES")}</b><span className="grow" /><span className="sig info">{saved.length}</span></div>
          <ul className="plain">
            {saved.map((x) => <li key={x.id}><Link href={`/deals/${id}/estudio?v=${x.id}`}>{i.date(x.createdAt)}</Link> · {x.decidedByName} · {x.chosenLabel ?? t("sin elegir", "nothing chosen")}{x.reason ? <span className="src"> · {x.reason.slice(0, 140)}</span> : null}</li>)}
          </ul>
        </section>
      )}

      <p className="small no-print"><Link className="btn secondary" href={`/deals/${id}?tab=locate#estudio`}>← {t("Volver a la Necesidad", "Back to the Need")}</Link> <Link className="btn secondary" href={`/deals/${id}/abastecimiento`}>{t("Abrir Abastecimiento", "Open Sourcing & Supply")}</Link></p>
    </div>
  );
}
