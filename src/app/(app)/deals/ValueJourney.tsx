// «Camino de valor» on «Necesidades» (owner's document §32): the four stages and sixteen steps of the Value Creation
// Journey, beside the sales-stage board ("no presentar un funnel de ventas tradicional como única vista").
// Each stage sums on its own: there is never one total of the whole journey.
import Link from "next/link";
import type { makeI18n } from "@/lib/i18n";
import type { ValueJourney, JourneyCard } from "@/lib/value-journey";
import { CONTACT_DAYS, COLLECTED_DAYS } from "@/lib/value-journey";
import { JSTAGES, JSTEPS, NEED_STEPS, journeyNotes, oursNow, stageName, stepName, stepsOf, weekText, type NeedStep, type StepKey } from "@/lib/value-journey-rules";
import { PathLegend, pathWords } from "@/components/JourneyPath";
import { FamIcon } from "../mi-plan/BlockDialog";
import { today } from "@/lib/domain";

type I = ReturnType<typeof makeI18n>;

const CAP = 8;
const order = (s: NeedStep) => NEED_STEPS.indexOf(s);

export function ValueJourneyView({ vj, i, mine, paso }: { vj: ValueJourney; i: I; mine: boolean; paso: NeedStep | null }) {
  const { t, es } = i;
  const W = pathWords(es);
  const now = today();
  const q = (x: { paso?: string }) => {
    const p = new URLSearchParams();
    if (mine) p.set("mine", "1");
    if (x.paso) p.set("paso", x.paso);
    const s = p.toString();
    return `/deals${s ? `?${s}` : ""}`;
  };
  const { steps, stages, maxUsd } = vj.sums;
  const notes = journeyNotes(vj.sums, {
    es, mine, explorations: vj.explorations, futures: vj.futures, contactedNoNeed: vj.contacted.length, usefulContacts: vj.usefulContacts,
    week: vj.week, weekTotal: vj.weekTotal,
  });
  const width = (v: number) => (maxUsd > 0 && v > 0 ? `${Math.max(3, Math.round((v / maxUsd) * 100))}%` : "0");
  const pl = (n: number, a: string, b: string) => (n === 1 ? a : b);

  const sorted = [...vj.cards].sort((a, b) => order(a.step as NeedStep) - order(b.step as NeedStep) || Number(oursNow(b.ask)) - Number(oursNow(a.ask)) || b.amount - a.amount);
  const card = (d: JourneyCard) => {
    const s = d.step as NeedStep;
    const late = d.nextMoveDate && d.nextMoveDate < now;
    return (
      <article className="deal" key={d.id} data-ask={d.ask ?? undefined} data-step={s} title={d.ask ? W[d.ask] : undefined}>
        <span className="vj-chip" data-fam={JSTEPS[s].stage}>{stepName(s, es)}</span>
        <Link href={`/deals/${d.id}${JSTEPS[s].tab ? `?tab=${JSTEPS[s].tab}` : ""}`}><b>{d.title}</b></Link>
        <span className="src">{d.code ?? ""} · {d.account.name}</span>
        <span className="row" style={{ justifyContent: "space-between" }}>
          <span className="val">{i.money(d.amount)}</span>
          {d.esPct != null && <span className="src" title={t("Eságara", "Eságara")}>{i.pct(d.esPct)}</span>}
        </span>
        {d.waitingFor ? (
          <span className="src">⏸ {d.waitingFor}</span>
        ) : d.nextMove ? (
          <span className={`src ${late ? "attn-t" : ""}`}>→ {d.nextMove}{d.nextMoveDate ? ` · ${i.day(d.nextMoveDate)}` : ""}</span>
        ) : !d.won ? (
          <span className="src attn-t">{t("Sin siguiente movimiento", "No next movement")}</span>
        ) : null}
        {d.days != null && <span className="src vj-days">{d.days === 0 ? t("Último paso registrado: hoy", "Last step on record: today") : t(`Último paso registrado hace ${d.days} ${pl(d.days, "día", "días")}`, `Last step on record ${d.days} ${pl(d.days, "day", "days")} ago`)}</span>}
        <span className="src">{d.owner}</span>
      </article>
    );
  };

  const stepRow = (s: StepKey) => {
    if (s === "explorar") {
      const n = vj.explorations + vj.futures;
      return (
        <tr key={s} data-step={s} title={`${stepName(s, es)}: ${es ? JSTEPS[s].what.es : JSTEPS[s].what.en}`}>
          <th scope="row"><Link href="/mercado">{stepName(s, es)}</Link>
            <span className="src block">{t(`${vj.explorations} ${pl(vj.explorations, "exploración", "exploraciones")} · ${vj.futures} ${pl(vj.futures, "proyecto futuro", "proyectos futuros")}`, `${vj.explorations} ${pl(vj.explorations, "exploration", "explorations")} · ${vj.futures} ${pl(vj.futures, "future project", "future projects")}`)}</span></th>
          <td className="n">{n}</td><td className="n muted">—</td>
        </tr>
      );
    }
    if (s === "contactar") {
      return (
        <tr key={s} data-step={s} title={`${stepName(s, es)}: ${es ? JSTEPS[s].what.es : JSTEPS[s].what.en}`}>
          <th scope="row"><Link href="/comercial/comunicaciones">{stepName(s, es)}</Link>
            <span className="src block">{t(`${pl(vj.contacted.length, "cliente", "clientes")} sin Necesidad · ${vj.usefulContacts} ${pl(vj.usefulContacts, "contacto útil", "contactos útiles")} en ${CONTACT_DAYS} días`, `${pl(vj.contacted.length, "customer", "customers")} with no Need · ${vj.usefulContacts} useful ${pl(vj.usefulContacts, "contact", "contacts")} in ${CONTACT_DAYS} days`)}</span></th>
          <td className="n">{vj.contacted.length}</td><td className="n muted">—</td>
        </tr>
      );
    }
    const x = steps[s];
    const name = stepName(s, es);
    return (
      <tr key={s} data-step={s} aria-current={paso === s ? "true" : undefined}
        title={`${name}: ${es ? JSTEPS[s].what.es : JSTEPS[s].what.en} · ${x.n} · ${i.money(x.usd)}${x.ours ? ` · ${t(`${x.ours} con un paso nuestro`, `${x.ours} with a step of ours`)}` : ""}`}>
        <th scope="row"><Link href={q({ paso: s })}>{name}</Link>
          {x.ours > 0 && <span className="src block">{t(`${x.ours} ${pl(x.ours, "espera", "esperan")} un paso nuestro`, `${x.ours} ${pl(x.ours, "waits", "wait")} for a step of ours`)}</span>}</th>
        <td className="n">{x.n}</td>
        <td className="n">{x.usd > 0 ? i.money(x.usd) : <span className="muted">—</span>}<span className="vj-bar" aria-hidden="true">{x.usd > 0 && <i style={{ width: width(x.usd) }} />}</span></td>
      </tr>
    );
  };

  return (
    <>
      <section className="mblock vj" aria-labelledby="h-camino">
        <div className="bhead">
          <b id="h-camino">{t("CAMINO DE CREACIÓN DE VALOR", "VALUE CREATION JOURNEY")}</b>
          <span>{t("de explorar a cobrar: en qué paso está cada Necesidad abierta. Cada etapa suma por separado.", "from exploring to collecting: the step each open Need is at. Each stage adds up on its own.")}</span>
        </div>
        <div className="vj-stages">
          {JSTAGES.map((st, k) => {
            const sum = stages[st.key];
            return (
              <section className="vj-stage" key={st.key} data-fam={st.key} aria-labelledby={`vj-${st.key}`}>
                <h3 id={`vj-${st.key}`}><FamIcon f={st.key} /> <span className="vj-k">{k + 1}</span> {stageName(st.key, es)}</h3>
                <table className="vj-steps">
                  <thead><tr><th scope="col">{t("Paso", "Step")}</th><th scope="col" className="n">{t("Cuántas", "How many")}</th><th scope="col" className="n">{t("Valor", "Value")}</th></tr></thead>
                  <tbody>{stepsOf(st.key).map(stepRow)}</tbody>
                  <tfoot>
                    <tr><th scope="row">{t("Necesidades en esta etapa", "Needs at this stage")}</th><td className="n">{sum.n}</td><td className="n">{sum.usd > 0 ? i.money(sum.usd) : "—"}</td></tr>
                    {sum.withCost > 0 && <tr className="vj-esa"><th scope="row">{sum.withCost === 1 ? t("Eságara de la Necesidad con costo", "Eságara of the Need with a cost") : t(`Eságara de las ${sum.withCost} con costo`, `Eságara of the ${sum.withCost} with a cost`)}</th><td /><td className="n">{i.money(sum.esagara)}</td></tr>}
                  </tfoot>
                </table>
                <p className="vj-week"><Link href="/mi-plan" title={t(`Horas planeadas esta semana en «${es ? JSTAGES[k].name.es : JSTAGES[k].name.en}»`, `Hours planned this week at «${JSTAGES[k].name.en}»`)}>{weekText(vj.week[st.key], es)}</Link></p>
              </section>
            );
          })}
        </div>
        <div className="vj-cash" data-fam="CAJA">
          <b>{t("Caja: el resultado del camino", "Cash: where the journey ends")}</b>
          <span>{t("Confirmadas, esperando el pago:", "Confirmed, waiting for payment:")} <b className="mono">{i.money(vj.cash.balance)}</b> {t(`en ${vj.cash.n} ${pl(vj.cash.n, "Necesidad", "Necesidades")}`, `in ${vj.cash.n} ${pl(vj.cash.n, "Need", "Needs")}`)}{vj.cash.overdue > 0 ? <span className="attn-t"> · {t(`${vj.cash.overdue} ${pl(vj.cash.overdue, "factura vencida", "facturas vencidas")}`, `${vj.cash.overdue} overdue ${pl(vj.cash.overdue, "invoice", "invoices")}`)}</span> : null}</span>
          <span>{t(`Cobrado en los últimos ${COLLECTED_DAYS} días:`, `Collected in the last ${COLLECTED_DAYS} days:`)} <b className="mono">{i.money(vj.cash.collected)}</b></span>
          <Link href="/comercial/dinero">{t("Ver por entregar, facturar y cobrar", "See to deliver, invoice and collect")} →</Link>
        </div>
      </section>

      <section className="mblock vj-notes" aria-labelledby="h-vj-mirar">
        <div className="bhead">
          <b id="h-vj-mirar">{t("LO QUE CONVIENE MIRAR", "WHAT IS WORTH A LOOK")}</b>
          <span>{t("un hecho y una pregunta", "a fact and a question")}</span>
        </div>
        {notes.length === 0 ? (
          <p className="quiet-p">{t("Nada que mirar: ninguna Necesidad espera un paso nuestro y hay futuro en camino.", "Nothing to look at: no Need waits for a step of ours and there is future on its way.")}</p>
        ) : (
          <ul className="cw-ins">
            {notes.map((n) => (
              <li key={n.key} data-flag={n.key}>
                <p>{n.fact}</p>
                <p className="q">{n.ask}</p>
                {(n.step || n.href) && <p><Link href={n.step ? q({ paso: n.step }) : n.href!}>{n.link} →</Link></p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="vj-board-h">
        <h2 id="h-vj-board">{paso ? t(`Necesidades en «${stepName(paso, es)}»`, `Needs at «${stepName(paso, es)}»`) : t("Necesidades por etapa del camino", "Needs by stage of the journey")}</h2>
        {paso && <Link href={q({})}>{t("Ver todo el camino", "See the whole journey")}</Link>}
      </div>
      {paso && <p className="src">{es ? JSTEPS[paso].what.es : JSTEPS[paso].what.en} <b>{es ? JSTEPS[paso].ask.es : JSTEPS[paso].ask.en}</b></p>}
      <PathLegend es={es} />
      {paso ? (
        (() => {
          const list = sorted.filter((d) => d.step === paso);
          return list.length === 0
            ? <p className="quiet-p">{t("Ninguna Necesidad abierta está en este paso.", "No open Need is at this step.")}</p>
            : <div className="vj-one" aria-labelledby="h-vj-board">{list.map(card)}</div>;
        })()
      ) : (
        <div className="kanban vj-board" aria-labelledby="h-vj-board">
          {JSTAGES.map((st) => {
            const column = sorted.filter((d) => JSTEPS[d.step as NeedStep].stage === st.key);
            const total = column.reduce((s, d) => s + d.amount, 0);
            return (
              <section className="column" key={st.key} data-fam={st.key}>
                <h2><span>{stageName(st.key, es)} ({column.length})</span><span className="muted">{i.n(total)}</span></h2>
                {st.key === "FUTURO" && vj.contacted.length > 0 && (
                  <div className="vj-contacts">
                    <b>{t("Contactados, todavía sin Necesidad", "Contacted, no Need yet")}</b>
                    <ul>{vj.contacted.slice(0, 5).map((a) => <li key={a.id}><Link href={`/accounts/${a.id}`}>{a.name}</Link> <span className="src">{i.day(a.at)}</span></li>)}</ul>
                    {vj.contacted.length > 5 && <Link className="small" href="/comercial/comunicaciones">{t(`y ${vj.contacted.length - 5} más`, `and ${vj.contacted.length - 5} more`)}</Link>}
                  </div>
                )}
                {column.slice(0, CAP).map(card)}
                {column.length > CAP && (
                  <details className="kb-more">
                    <summary>{t(`Ver ${column.length - CAP} más`, `Show ${column.length - CAP} more`)}</summary>
                    {column.slice(CAP).map(card)}
                  </details>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
