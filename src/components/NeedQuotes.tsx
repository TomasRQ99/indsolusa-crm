import Link from "next/link";
import { db } from "@/lib/db";
import { makeI18n } from "@/lib/i18n";
import { costOf, quoteNo, saleOf, validUntil } from "@/lib/quote";
import { subMoney } from "@/lib/money";
import { closedAs, followsNeed, liveOptions, needNumber, sourceShort } from "@/lib/quote-options";
import { locatedSources, optionSelect } from "@/lib/quote-options-db";
import { createOption, createQuote } from "@/app/(app)/cotizaciones/actions";
import { GuideWhy } from "@/components/GuideWhy";

/** COTIZACIONES of a Need. One Need can carry several quotes at once, each from its own source (owner, 2026-12-17:
 *  "offer more than one quote just to give the customer options"): they are shown side by side with what the person
 *  needs to compare them, and the customer can receive them all in one email. */
export async function NeedQuotes({ dealId, lang, editable, err }: { dealId: string; lang: "ES" | "EN"; editable: boolean; err?: string }) {
  const i = makeI18n(lang);
  const { t } = i;
  const quotes = await db.quote.findMany({
    where: { dealId }, orderBy: [{ createdAt: "asc" }],
    select: { ...optionSelect, issuedAt: true, validityDays: true, leadMinDays: true, leadMaxDays: true, condition: true, protSale: true, protCost: true, supplierCost: true, freightCost: true, otherCosts: true, fxRate: true, lines: { select: { qty: true, unitPrice: true } } },
  });
  const live = liveOptions(quotes);
  const liveIds = new Set(live.flatMap((o) => [o.q.id, ...(o.draft ? [o.draft.id] : [])]));
  const closed = quotes.filter((q) => !liveIds.has(q.id)).reverse();
  const shown = live.filter((o) => o.q.status === "PRESENTED");
  const main = needNumber(quotes);
  const won = live.some((o) => o.q.status === "ACCEPTED");
  const sameOpen = quotes.some((q) => q.status === "DRAFT" && followsNeed(q, quotes));
  const [sources, suppliers] = editable && quotes.length > 0 ? await Promise.all([locatedSources(dealId), db.supplier.findMany({ orderBy: { name: "asc" }, select: { name: true }, take: 800 })]) : [[], []];

  const fig = (q: (typeof quotes)[number]) => {
    const sale = q.protSale != null ? Number(q.protSale) : saleOf(q.lines), cost = q.protCost != null ? Number(q.protCost) : costOf(q);
    const es = sale > 0 && cost > 0 ? subMoney(sale, cost) : null;
    return { sale, cost, es, pct: es == null ? null : (es / sale) * 100 };
  };
  const status = (q: (typeof quotes)[number]): [string, string] => {
    if (q.status === "SUPERSEDED") return ["wait", { REPLACED: t("Reemplazada", "Replaced"), NOT_CHOSEN: t("No elegida", "Not chosen"), DISCARDED: t("Descartada", "Discarded") }[closedAs(q, quotes) ?? "REPLACED"]];
    return ({ DRAFT: ["dash", t("Borrador", "Draft")], PRESENTED: ["info", t("Presentada", "Presented")], ACCEPTED: ["ok", t("Aceptada", "Accepted")], DECLINED: ["wait", t("No aceptada", "Declined")] } as Record<string, [string, string]>)[q.status];
  };
  const Source = ({ q }: { q: (typeof quotes)[number] }) => (q.supplyPrimary ? <span title={q.supplyPrimary}>{sourceShort(q.supplyPrimary, 70)}</span> : <span className="muted">{t("sin escribir", "not written")}</span>);
  const days = (q: (typeof quotes)[number]) => (q.leadMinDays == null || q.leadMaxDays == null ? "—" : q.leadMinDays === q.leadMaxDays ? t(`${q.leadMaxDays} días`, `${q.leadMaxDays} days`) : t(`${q.leadMinDays} a ${q.leadMaxDays} días`, `${q.leadMinDays} to ${q.leadMaxDays} days`));
  const Pdf = ({ id }: { id: string }) => <a className="small" href={`/documentos/cotizacion/${id}`} target="_blank" rel="noopener">PDF</a>;

  return (
    <section className="jblock" id="cotizaciones">
      <div className="jbh"><b>{t("COTIZACIONES", "QUOTES")}</b><span className="grow" />
        {editable && quotes.length === 0 && (
          <form action={createQuote.bind(null, dealId)}><button type="submit" className="btn sm">{t("Preparar cotización", "Prepare quote")}</button></form>
        )}
        {editable && quotes.length > 0 && (
          <details className="qa nq-add" open={err === "otra-fuente" || undefined}>
            <summary className="qa-btn">+ {t("Otra cotización con otra fuente", "Another quote from another source")}</summary>
            <div className="qa-pop right nq-pop">
              <b>{t("¿De qué empresa sale la otra cotización?", "Which company is the other quote from?")}</b>
              <p className="src">{t("Para cuando otra empresa vende lo mismo a otro precio o en otras condiciones: el cliente puede recibir las dos y escoger. Se copian los productos y lo acordado con el cliente; el costo, el precio y el tiempo de entrega empiezan en blanco, porque son de la otra fuente. El cliente nunca ve el nombre de la fuente.", "For when another company sells the same thing at another price or under other conditions: the customer can receive both and choose. The products and what was agreed with the customer are copied; the cost, the price and the lead time start empty, because they belong to the other source. The customer never sees the source's name.")}</p>
              {err === "otra-fuente" && <p className="note risk" role="alert">{t("Falta la fuente: escribe el nombre de la empresa, o escoge una de la lista.", "The source is missing: type the company's name, or pick one from the list.")}</p>}
              {sources.length > 0 && (
                <>
                  <span className="k">{t("Fuentes ya localizadas en esta Necesidad", "Sources already located for this Need")}</span>
                  <ul className="nq-src">
                    {sources.map((s) => (
                      <li key={s.pick}>
                        <span className="nq-n"><b>{s.name}</b><small>{[s.detail, s.price ? `${s.price.currency} ${i.n2(s.price.value)}${s.price.firm ? "" : ` ${t("(visto en internet)", "(seen online)")}`}` : null].filter(Boolean).join(" · ")}</small></span>
                        {s.used
                          ? <Link className="small" href={`/cotizaciones/${s.used.id}`}>{t(`ya está en la Nº ${s.used.number}`, `already on No. ${s.used.number}`)}</Link>
                          : <form action={createOption.bind(null, dealId, s.pick)}><button type="submit" className="btn sm" aria-label={t(`Cotizar con ${s.name}`, `Quote with ${s.name}`)}>{t("Cotizar con esta", "Quote with this one")}</button></form>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <form action={createOption.bind(null, dealId, null)} className="qa-form">
                <label>{sources.length ? t("Otra fuente: escribe el nombre de la empresa", "Another source: type the company's name") : t("Escribe el nombre de la empresa que lo vende", "Type the name of the company that sells it")}
                  <input name="source" required maxLength={200} list="nq-sup" autoComplete="off" placeholder={t("Ej.: ProMinent, distribuidor en Miami", "E.g.: ProMinent, distributor in Miami")} />
                </label>
                <datalist id="nq-sup">{suppliers.map((s) => <option key={s.name} value={s.name} />)}</datalist>
                <button type="submit">{t("Crear la cotización", "Create the quote")}</button>
              </form>
              {!sameOpen && (
                <form action={createQuote.bind(null, dealId)} className="nq-same">
                  <span className="src">{t("¿Es la misma fuente de antes?", "Is it the same source as before?")}</span>
                  <button type="submit" className="link small">{t("Nueva cotización con la misma fuente", "New quote from the same source")}</button>
                </form>
              )}
            </div>
          </details>
        )}
        {quotes.length > 0
          ? <GuideWhy button="Preparar cotización">{t("«Preparar cotización» no aparece porque esta Necesidad ya tiene cotización: ábrela en la lista COTIZACIONES (haz clic en su número). Para ofrecerle al cliente otra fuente, usa «+ Otra cotización con otra fuente».", "“Prepare quote” isn't shown because this Need already has a quote: open it in the QUOTES list (click its number). To offer the customer another source, use “+ Another quote from another source”.")}</GuideWhy>
          : <GuideWhy button="+ Otra cotización con otra fuente">{t("Este botón aparece cuando la Necesidad ya tiene su primera cotización: primero haz clic en «Preparar cotización».", "This button appears once the Need has its first quote: click “Prepare quote” first.")}</GuideWhy>}
        {shown.length < 2 && <GuideWhy button="Enviar las opciones en un solo correo">{t("Este botón aparece cuando hay dos o más cotizaciones presentadas. Abre cada una y, cuando no le falte nada, haz clic en «Presentar al cliente».", "This button appears once two or more quotes are presented. Open each one and, once nothing is missing, click “Present to customer”.")}</GuideWhy>}
      </div>

      {quotes.length === 0 && <p className="quiet-p">{t("Aún no hay cotización. Se prepara con solución, economía y promesa; los productos y costos de la Necesidad se copian.", "No quote yet. It's prepared with solution, economics and promise; the Need's products and costs are copied.")}</p>}

      {live.length === 1 && (
        <ul className="plain">
          {live.flatMap((o) => [o.q, ...(o.draft ? [o.draft] : [])]).map((q) => { const st = status(q); return (
            <li key={q.id} className="qa-row">
              <Link href={`/cotizaciones/${q.id}`} className="val">Nº {quoteNo(q)}</Link>
              <span className={`sig ${st[0]}`}>{st[1]}</span>
              <span className="mono small">USD {i.n2(saleOf(q.lines))}</span>
              {q.supplyPrimary && <span className="src">{t("Fuente", "Source")}: {sourceShort(q.supplyPrimary, 60)}</span>}
              <span className="grow" />
              <Pdf id={q.id} />
            </li>
          ); })}
        </ul>
      )}

      {live.length > 1 && (
        <>
          <div className="tscroll">
            <table className="nq-t">
              <thead><tr><th>{t("Cotización", "Quote")}</th><th>{t("Fuente", "Source")}</th><th>{t("Estado", "Status")}</th><th className="n">{t("Nuestro costo", "Our cost")}</th><th className="n">{t("Precio de venta", "Sale price")}</th><th className="n">Eságara</th><th>{t("Entrega", "Delivery")}</th><th>{t("Vence", "Expires")}</th><th /></tr></thead>
              <tbody>
                {live.map((o) => { const st = status(o.q), f = fig(o.q); return (
                  <tr key={o.number}>
                    <td><Link href={`/cotizaciones/${o.q.id}`} className="val">Nº {quoteNo(o.q)}</Link>{o.draft && <Link className="src block" href={`/cotizaciones/${o.draft.id}`}>{t(`Rev. ${o.draft.rev} en borrador`, `Rev. ${o.draft.rev} as a draft`)}</Link>}</td>
                    <td><Source q={o.q} />{o.q.condition && !/^new/i.test(o.q.condition) && <span className="src block">{o.q.condition}</span>}</td>
                    <td><span className={`sig ${st[0]}`}>{st[1]}</span></td>
                    <td className="n val">{f.cost > 0 ? i.n2(f.cost) : <span className="attn-t small">{t("falta", "missing")}</span>}</td>
                    <td className="n val">{f.sale > 0 ? i.n2(f.sale) : <span className="attn-t small">{t("falta", "missing")}</span>}</td>
                    <td className="n val">{f.es == null ? "—" : <>{i.n2(f.es)}<span className="src block">{i.pct(f.pct)}</span></>}</td>
                    <td>{days(o.q)}</td>
                    <td className="small">{o.q.presentedAt ? i.day(validUntil(o.q)) : "—"}</td>
                    <td><Pdf id={o.q.id} /></td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
          <p className="src" style={{ marginTop: 6 }}>{t("Valores en USD.", "Amounts in USD.")} {won
            ? t(`El cliente aceptó la Nº ${main}: la Necesidad lleva su valor, sus costos y su fuente.`, `The customer accepted No. ${main}: the Need carries its value, its costs and its source.`)
            : shown.length > 0
              ? t(`La Necesidad lleva el valor y los costos de la Nº ${main}, la primera que se presentó. Cuando llegue la OC, regístrala en la cotización que el cliente escogió: la Necesidad pasa a esa y las demás se cierran como «No elegida».`, `The Need carries the value and costs of No. ${main}, the first one presented. When the PO arrives, record it on the quote the customer chose: the Need moves to that one and the others are closed as “Not chosen”.`)
              : t("Ninguna se ha presentado al cliente todavía: abre cada una y completa lo que le falte.", "None has been presented to the customer yet: open each one and complete what is missing.")}</p>
          {editable && shown.length > 1 && (
            <p style={{ marginTop: 8 }}><Link className="btn sm" href={`/correo/nuevo?tpl=OFFER&id=${shown[0].q.id}&con=${shown.slice(1).map((o) => o.q.id).join(",")}`}>{t("Enviar las opciones en un solo correo", "Send the options in one email")}</Link></p>
          )}
        </>
      )}

      {closed.length > 0 && (
        <details className="nq-old" open={live.length === 0 || undefined}>
          <summary className="small">{t(`Versiones anteriores y opciones cerradas (${closed.length})`, `Previous versions and closed options (${closed.length})`)}</summary>
          <ul className="plain">
            {closed.map((q) => { const st = status(q); return (
              <li key={q.id} className="qa-row">
                <Link href={`/cotizaciones/${q.id}`} className="val">Nº {quoteNo(q)}</Link>
                <span className={`sig ${st[0]}`}>{st[1]}</span>
                <span className="mono small">USD {i.n2(saleOf(q.lines))}</span>
                {q.supplyPrimary && <span className="src">{sourceShort(q.supplyPrimary, 60)}</span>}
                <span className="grow" />
                <Pdf id={q.id} />
              </li>
            ); })}
          </ul>
        </details>
      )}
    </section>
  );
}
