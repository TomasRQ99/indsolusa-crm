import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { canManageAll, isGerencia, ROLE_LABEL } from "@/lib/permissions";
import { db } from "@/lib/db";
import { viewablePeople, workPeople } from "@/lib/team-store";
import { buildPanorama, canSeePanorama, getPanSettings, isSamplePerson, lastPanoramaRound, leadersOf } from "@/lib/panorama";
import { PAN_HORIZON, PAN_HOUR, byNeed, evaluation, shortVerdict, whenText, type PanItem, type Panorama } from "@/lib/panorama-rules";
import { getWeekMailSettings } from "@/lib/week-mail";
import { recipientsOf } from "@/lib/week-report";
import { WEEK_REPORT_NAME, WEEK_REPORT_PATH } from "@/lib/week-report-rules";
import { sendMine, setMyMail, setRound, shareWithLeader } from "./actions";

// MI PANORAMA (owner, 2026-12-18): what each person has, what is coming and what to take care of in requests,
// quotes, purchase orders, receivables, credit limits, tasks and projects. It always looks ahead. SOLU sends it to
// the person every working day and to whoever leads them once a week; here it is on screen at any moment.

const ROWS = 6;

export default async function PanoramaPage({ searchParams }: { searchParams: Promise<{ de?: string; equipo?: string; ok?: string; err?: string; n?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const i = makeI18n(user.lang);
  const { t, es } = i;
  const people = (canManageAll(user) ? await workPeople() : await viewablePeople(user)).filter((p) => p.id !== user.id);
  const personId = sp.de && sp.de !== user.id ? sp.de : user.id;
  const mine = personId === user.id;
  if (!mine && !(await canSeePanorama(user, personId))) redirect("/mi-dia/panorama?err=permiso");
  const team = sp.equipo === "1" && people.length > 0;

  const tabs = people.length > 0 && (
    <nav className="seg" aria-label={t("Vista", "View")}>
      <Link href="/mi-dia/panorama" className={!team && mine ? "on" : undefined} aria-current={!team && mine ? "true" : undefined}>{t("Mi panorama", "My outlook")}</Link>
      <Link href="/mi-dia/panorama?equipo=1" className={team ? "on" : undefined} aria-current={team ? "true" : undefined}>{t("Las personas que acompaño", "The people I accompany")}</Link>
    </nav>
  );
  const whenSig = (x: PanItem) => (x.in == null ? null : <span className={`sig ${x.in < 0 ? "attn" : x.in <= 1 ? "info" : "wait"}`}>{whenText(x.in, es)}</span>);
  const row = (x: PanItem, area?: string) => (
    <li key={`${area ?? ""}${x.key}`} className={x.tone}>
      {area && <span className="pan-area">{area}</span>}
      <Link href={x.href}><b>{[x.who, x.code].filter(Boolean).join(" · ")}</b></Link>
      <span className="pan-tx">{x.text}</span>
      {whenSig(x)}
    </li>
  );
  const rows = (list: PanItem[]) => (
    <>
      <ul className="pan-l">{list.slice(0, ROWS).map((x) => row(x))}</ul>
      {list.length > ROWS && (
        <details className="pan-more">
          <summary>{t(`Ver ${list.length - ROWS} más`, `See ${list.length - ROWS} more`)}</summary>
          <ul className="pan-l">{list.slice(ROWS).map((x) => row(x))}</ul>
        </details>
      )}
    </>
  );
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- The people I accompany, side by side ----------
  if (team) {
    const list = (await Promise.all(people.map((p) => buildPanorama(p.id, user.lang)))).filter((p): p is Panorama => !!p).sort(byNeed);
    return (
      <div className="pan">
        <div className="ph">
          <div>
            <h1>{t("Mi panorama", "My outlook")}</h1>
            <p>{t(`Cómo está cada persona que acompañas para lo que viene en los próximos ${PAN_HORIZON} días. Sirve para la conversación de la semana, no para revisar lo que ya pasó.`, `How each person you accompany stands for what is coming in the next ${PAN_HORIZON} days. It is for this week's conversation, not for going over what already happened.`)}</p>
          </div>
          <span className="grow" />
          {tabs}
        </div>
        <section className="card">
          <div className="tscroll">
            <table className="pan-team">
              <thead>
                <tr>
                  <th scope="col">{t("Persona", "Person")}</th>
                  {list[0]?.areas.map((a) => <th key={a.key} scope="col">{a.title}</th>)}
                  <th scope="col">{t("Por dónde empezar", "Where to start")}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.personId}>
                    <th scope="row"><Link href={`/mi-dia/panorama?de=${p.personId}`}>{p.person}</Link><span className="src">{p.empty ? t("Nada registrado todavía", "Nothing on record yet") : evaluation(p.counts, es)}</span></th>
                    {p.areas.map((a) => <td key={a.key}>{a.have.length + a.care.length + a.coming.length > 0 ? <span className={`sig ${a.light}`} title={`${a.title}: ${a.verdict}`}>{shortVerdict(a, es)}</span> : <span className="src">{shortVerdict(a, es)}</span>}</td>)}
                    <td className="pan-teamfirst">{p.first[0] ? <><span className="pan-area">{p.first[0].area}</span> <Link href={p.first[0].href}><b>{[p.first[0].who, p.first[0].code].filter(Boolean).join(" · ")}</b></Link> <span className="pan-tx">{p.first[0].text}</span></> : <span className="src">{t("Nada por ahora", "Nothing for now")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="src pan-foot">{t("Primero aparece quien tiene algo en riesgo, luego quien tiene más por cuidar. Haz clic en el nombre para abrir el panorama completo de esa persona. Todo sale de lo registrado en SOLU.", "Whoever has something at risk comes first, then whoever has more to take care of. Click a name to open that person's full outlook. Everything comes from what is recorded in SOLU.")}</p>
        </section>
      </div>
    );
  }

  // ---------- One person's panorama ----------
  const [pan, settings, leaders, last, target] = await Promise.all([
    buildPanorama(personId, user.lang), getPanSettings(), leadersOf(personId), lastPanoramaRound(),
    mine ? Promise.resolve({ name: user.name, email: user.email }) : db.user.findUnique({ where: { id: personId }, select: { name: true, email: true } }),
  ]);
  if (!pan || !target) redirect("/mi-dia/panorama?err=permiso");
  const s = settings.value;
  const sample = isSamplePerson(target.email);
  const off = s.off.includes(personId);
  const byRole = leaders.length > 0 && leaders.every((l) => l.how === "role");
  const HOW = { leader: t("líder", "leader"), mentor: t("mentor", "mentor"), role: "" };
  const leaderNames = leaders.map((l) => `${l.name}${HOW[l.how] ? ` (${HOW[l.how]})` : ""}`).join(", ");
  const hour = `${PAN_HOUR}:00 a. m.`;
  // While «Informe semanal de mi equipo» is on, the weekly email does not repeat this person to whoever already gets
  // them in that report (one email about each person that morning).
  const inReport = s.weekly && leaders.length > 0 && (await getWeekMailSettings()).value.team
    ? await recipientsOf(personId).then((rs) => { const ids = new Set(rs.filter((r) => r.email).map((r) => r.id)); return leaders.filter((l) => ids.has(l.id)); }).catch(() => [])
    : [];
  const inReportNames = new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format(inReport.map((l) => l.name));

  const OK: Record<string, string> = {
    mio: t(`Listo: SOLU te envió tu panorama de hoy a ${user.email}.`, `Done: SOLU sent today's outlook to ${user.email}.`),
    lider: t(`Listo: SOLU compartió tu panorama de hoy con ${leaderNames || "tu líder"}.`, `Done: SOLU shared today's outlook with ${leaderNames || "your leader"}.`),
    recibir: t("Listo: vuelves a recibir tu panorama por correo cada día hábil.", "Done: you receive your outlook by email again every working day."),
    "no-recibir": s.weekly ? t("Listo: ya no recibes tu panorama por correo. Aquí sigue disponible, y tu líder lo sigue recibiendo cada semana.", "Done: you no longer receive your outlook by email. It stays available here, and your leader still gets it every week.") : t("Listo: ya no recibes tu panorama por correo. Aquí sigue disponible.", "Done: you no longer receive your outlook by email. It stays available here."),
    envios: t("Listo: los envíos automáticos quedaron como los marcaste.", "Done: the automatic emails are set as you marked them."),
  };
  const ERR: Record<string, string> = {
    permiso: t("Ese panorama lo ven la propia persona, quien la lidera o la acompaña como mentor, Gerencia y Dirección Comercial. Este es el tuyo.", "That outlook is seen by the person, whoever leads or mentors them, Management and the Commercial Director. This one is yours."),
    ejemplo: t("Las personas de ejemplo no reciben correos. No se envió nada.", "Sample people do not receive emails. Nothing was sent."),
    vacio: t("Todavía no hay nada registrado en ningún frente, así que no se envió ningún correo.", "Nothing is on record in any area yet, so no email was sent."),
    lider: t("Falta: tu líder. SOLU no tiene a quién enviárselo. Gerencia lo registra en EQUIPO → Claridad de roles.", "Missing: your leader. SOLU has nobody to send it to. Management records it in TEAM → Role clarity."),
    correo: t("El correo no salió. No se envió nada; avisa a Gerencia para que revise el correo de SOLU.", "The email did not go out. Nothing was sent; tell Management so they check SOLU's email."),
  };

  return (
    <div className="pan">
      <div className="ph">
        <div>
          <h1>{mine ? t("Mi panorama", "My outlook") : t(`Panorama de ${pan.person}`, `${pan.person}'s outlook`)}</h1>
          <p>{t(`Lo que viene en los próximos ${PAN_HORIZON} días y lo que conviene cuidar, con lo que SOLU tiene registrado hoy, ${pan.dayText}. Lo que pasó, pasó: aquí se mira hacia adelante.`, `What is coming in the next ${PAN_HORIZON} days and what is worth taking care of, from what SOLU has on record today, ${pan.dayText}. What happened, happened: this looks ahead.`)}</p>
        </div>
        <span className="grow" />
        {tabs}
      </div>
      {sp.ok && OK[sp.ok] && <p className="note okn" role="status">{OK[sp.ok]}</p>}
      {sp.err && ERR[sp.err] && <p className="note attn" role="alert">{ERR[sp.err]}{sp.err === "lider" && <> <Link href="/equipo/claridad">{t("Abrir Claridad de roles", "Open Role clarity")}</Link></>}</p>}
      {!mine && <p className="note">{t(`Estás viendo el panorama de ${pan.person}. Las frases están escritas para esa persona.`, `You are looking at ${pan.person}'s outlook. The sentences are written for that person.`)} <Link href="/mi-dia/panorama">{t("Volver al mío", "Back to mine")}</Link></p>}

      {pan.empty ? (
        <section className="card">
          <h2>{t("Todavía no hay nada registrado", "Nothing is on record yet")}</h2>
          <p>{t("Cuando haya una Necesidad, una cotización, una orden, una factura, un pendiente o un proyecto a tu nombre, aquí aparece lo que viene y lo que conviene cuidar.", "When there is a Need, a quote, an order, an invoice, a to-do or a project in your name, what is coming and what to take care of shows here.")}</p>
          <p><Link className="btn" href="/deals">{t("Ir a Necesidades", "Go to Needs")}</Link></p>
        </section>
      ) : (
        <>
          <section className="card pan-eval">
            <div className="bhead"><h2>{t("Evaluación", "Evaluation")}</h2><span className="src">{evaluation(pan.counts, es)}</span></div>
            <ul className="pan-lights">
              {pan.areas.map((a) => (
                <li key={a.key}><a href={`#${a.key}`}><span className={`pan-dot ${a.light}`} aria-hidden="true" /><b>{a.title}</b><span className="pan-v">{cap(a.verdict)}</span></a></li>
              ))}
            </ul>
          </section>

          {pan.first.length > 0 && (
            <section className="card pan-first">
              <div className="bhead"><h2>{t("Por dónde empezar", "Where to start")}</h2><span className="src">{t("lo que está en riesgo, luego lo que hay que cuidar, luego lo que viene más pronto", "what is at risk, then what needs care, then what comes soonest")}</span></div>
              <ol className="pan-l">{pan.first.map((x) => row(x, x.area))}</ol>
            </section>
          )}

          <div className="pan-grid">
            {pan.areas.map((a) => (
              <section key={a.key} id={a.key} className={`card pan-a ${a.light}`}>
                <div className="bhead">
                  <h2>{a.title}</h2>
                  <span className={`sig ${a.light}`}>{a.verdict}</span>
                  <span className="grow" />
                  <Link className="small" href={a.all.href}>{a.all.label}</Link>
                </div>
                {a.have.length > 0 && <p className="pan-have">{a.have.join(" · ")}</p>}
                {a.coming.length > 0 && <><h3>{t(`Lo que viene (próximos ${PAN_HORIZON} días)`, `What is coming (next ${PAN_HORIZON} days)`)}</h3>{rows(a.coming)}</>}
                {a.care.length > 0 && <><h3>{t("Qué cuidar", "What to take care of")}</h3>{rows(a.care)}</>}
                {!a.have.length && !a.coming.length && !a.care.length && <p className="src">{t("Nada registrado en este frente.", "Nothing on record in this area.")}</p>}
                {a.have.length > 0 && !a.coming.length && !a.care.length && <p className="src">{t(`Sin fechas en los próximos ${PAN_HORIZON} días y nada por cuidar.`, `No dates in the next ${PAN_HORIZON} days and nothing to take care of.`)}</p>}
              </section>
            ))}
          </div>
        </>
      )}

      <section className="card pan-mail" id="correo">
        <div className="bhead"><h2>{t("Quién lo recibe", "Who receives it")}</h2></div>
        <dl className="pan-dl">
          <dt>{t("Cada día hábil", "Every working day")}</dt>
          <dd>
            {sample ? t("Las personas de ejemplo no reciben correos.", "Sample people do not receive emails.")
              : !s.daily ? t("El envío diario está apagado para todos. Gerencia lo enciende en esta misma pantalla.", "The daily email is turned off for everyone. Management turns it on on this same screen.")
              : off ? (mine ? t("Lo tienes apagado: no te llega por correo.", "You turned it off: it does not reach you by email.") : t(`${pan.person} lo tiene apagado: no le llega por correo.`, `${pan.person} turned it off: it does not reach them by email.`))
              : mine ? t(`SOLU te lo envía a ${target.email} desde las ${hour} (hora de Colombia), si hay algo registrado.`, `SOLU sends it to ${target.email} from ${hour} (Colombia time), when something is on record.`)
              : t(`SOLU se lo envía a ${pan.person} desde las ${hour} (hora de Colombia), si hay algo registrado.`, `SOLU sends it to ${pan.person} from ${hour} (Colombia time), when something is on record.`)}
            {mine && !sample && s.daily && (
              <form action={setMyMail.bind(null, off)} className="pan-f">
                <button type="submit" className="secondary sm">{off ? t("Volver a recibirlo por correo", "Receive it by email again") : t("Dejar de recibirlo por correo", "Stop receiving it by email")}</button>
              </form>
            )}
          </dd>
          <dt>{t("Una vez por semana", "Once a week")}</dt>
          <dd>
            {!s.weekly ? t("El envío semanal al líder está apagado para todos. Gerencia lo enciende en esta misma pantalla.", "The weekly email to the leader is turned off for everyone. Management turns it on on this same screen.")
              : leaders.length === 0 ? <><b className="pan-miss">{mine ? t("Falta: tu líder.", "Missing: your leader.") : t("Falta: su líder.", "Missing: their leader.")}</b> {t("Nadie lo recibe cada semana. Gerencia lo registra en", "Nobody receives it every week. Management records it in")} <Link href="/equipo/claridad">{t("EQUIPO → Claridad de roles", "TEAM → Role clarity")}</Link>.</>
              : byRole ? <>{t(`El primer día hábil de la semana lo recibe ${leaderNames}, por su cargo (${es ? ROLE_LABEL[leaders[0].role].es : ROLE_LABEL[leaders[0].role].en}), porque no hay un líder registrado.`, `On the first working day of the week it goes to ${leaderNames}, by role (${ROLE_LABEL[leaders[0].role].en}), because no leader is on record.`)} {t("Para que le llegue a otra persona, Gerencia registra el líder en", "For it to reach someone else, Management records the leader in")} <Link href="/equipo/claridad">{t("EQUIPO → Claridad de roles", "TEAM → Role clarity")}</Link>.</>
              : t(`El primer día hábil de la semana lo recibe ${leaderNames}, junto con el de las demás personas que acompaña.`, `On the first working day of the week it goes to ${leaderNames}, together with the other people they accompany.`)}
            {inReport.length > 0 && (
              <span className="src pan-foot" data-in-report>
                {t(`«${WEEK_REPORT_NAME.es}» está encendido: ${inReportNames} ya ${inReport.length === 1 ? "recibe" : "reciben"} ${mine ? "tu" : "su"} semana en ese informe, que enlaza este panorama, así que este correo semanal no se la repite.`, `“${WEEK_REPORT_NAME.en}” is on: ${inReportNames} already ${inReport.length === 1 ? "receives" : "receive"} ${mine ? "your" : "their"} week in that report, which links this outlook, so this weekly email does not repeat it.`)}{" "}
                <Link href={WEEK_REPORT_PATH}>{t(`Abrir ${WEEK_REPORT_NAME.es}`, `Open ${WEEK_REPORT_NAME.en}`)}</Link>
              </span>
            )}
          </dd>
          {last?.doneAt && <><dt>{t("Último envío automático", "Last automatic email")}</dt><dd>{i.date(last.doneAt)}</dd></>}
        </dl>
        {mine && (
          <div className="pan-btns">
            <form action={sendMine}><button type="submit" className="secondary">{t("Enviármelo ahora", "Send it to me now")}</button></form>
            <form action={shareWithLeader}><button type="submit" className="secondary" disabled={leaders.length === 0 || pan.empty} title={leaders.length === 0 ? t("Falta tu líder en EQUIPO → Claridad de roles", "Your leader is missing in TEAM → Role clarity") : undefined}>{t("Compartir con mi líder ahora", "Share with my leader now")}</button></form>
          </div>
        )}
        {pan.testData && <p className="src pan-foot">{mine ? t("Incluye información de prueba porque tienes el Modo prueba encendido.", "It includes test information because your Test mode is on.") : t(`Incluye información de prueba porque ${pan.person} tiene el Modo prueba encendido.`, `It includes test information because ${pan.person} has Test mode on.`)}{mine && <> <Link href="/profile">{t("Cambiarlo en Mi perfil", "Change it in My profile")}</Link></>}</p>}
        <p className="src pan-foot">{t("Todo sale de lo registrado en SOLU; lo que no está registrado no aparece. Estos correos son internos: ningún cliente los recibe.", "Everything comes from what is recorded in SOLU; what is not recorded does not show. These emails are internal: no customer receives them.")}</p>
        {isGerencia(user) && mine && (
          <form action={setRound} className="pan-round">
            <h3>{t("Envíos automáticos para todo el equipo", "Automatic emails for the whole team")}</h3>
            <label className="pan-chk"><input type="checkbox" name="daily" defaultChecked={s.daily} /> {t("Enviar a cada persona su panorama cada día hábil", "Send each person their outlook every working day")}</label>
            <label className="pan-chk"><input type="checkbox" name="weekly" defaultChecked={s.weekly} /> {t("Enviar al líder el panorama de su equipo una vez por semana", "Send the leader their team's outlook once a week")}</label>
            <button type="submit" className="sm">{t("Guardar envíos", "Save emails")}</button>
            {s.roundBy && s.roundAt && <span className="src">{t(`Último cambio: ${s.roundBy}, ${i.date(new Date(s.roundAt))}`, `Last change: ${s.roundBy}, ${i.date(new Date(s.roundAt))}`)}</span>}
          </form>
        )}
      </section>
    </div>
  );
}
