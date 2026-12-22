import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { db } from "@/lib/db";
import { MEETING_STATUS, assistantName, bogotaInputs, isOpenStatus, minutesLabel, seesAllMeetings, shownStatus, whenLabel } from "@/lib/meeting-rules";
import { agentState } from "@/lib/meetings";
import { cleanScore, scoreTrend } from "@/lib/meeting-score";
import { ScoreChip, TrendCard } from "./Score";
import { appUrl } from "@/lib/panorama";
import { headers } from "next/headers";
import { addMeeting } from "./actions";
import { MeetingKeyButton } from "./MeetingKeyButton";
import { Live } from "./Live";

// MI DÍA → Reuniones: paste a Teams invitation and the note-taking assistant joins that meeting. Afterwards the
// meeting's page holds what it wrote for the team member (summary, report with the customer's pains, personal
// feedback, transcript) and the document for the customer. The assistant is a program on a company computer:
// it joins only while that computer is on, and this page says whether it is.

const LIST = { id: true, title: true, startsAt: true, status: true, statusNote: true, linkHint: true, lang: true, ownerId: true, joinedAt: true, endedAt: true, score: true, agentRef: true, owner: { select: { name: true } }, account: { select: { id: true, name: true } } } as const;

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; id?: string; de?: string }> }) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const sp = await searchParams;
  const now = new Date();
  const mayAll = seesAllMeetings(user);
  const everyone = mayAll && sp.de === "todos";
  const where = everyone ? {} : { ownerId: user.id };
  const [rows, agent, accounts, deals, scored] = await Promise.all([
    db.meeting.findMany({ where, orderBy: { startsAt: "desc" }, take: 80, select: LIST }),
    agentState(now),
    db.account.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true }, take: 800 }),
    db.deal.findMany({ where: { ownerId: user.id, closedAt: null, internal: false }, orderBy: { updatedAt: "desc" }, take: 40, select: { id: true, code: true, title: true, account: { select: { name: true } } } }),
    // Only the person's own meetings: how the team's people compare is not shown anywhere.
    db.meeting.findMany({ where: { ownerId: user.id, status: "DONE", score: { not: null } }, orderBy: { startsAt: "desc" }, take: 10, select: { startsAt: true, joinedAt: true, result: true } }),
  ]);
  const trend = scoreTrend(scored.map((m) => ({ at: m.joinedAt ?? m.startsAt, score: cleanScore((m.result as { calificacion?: unknown } | null)?.calificacion) })));
  const withState = rows.map((m) => ({ ...m, shown: shownStatus(m, now) }));
  const open = withState.filter((m) => isOpenStatus(m.shown)).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const past = withState.filter((m) => !isOpenStatus(m.shown));
  const sig = (s: keyof typeof MEETING_STATUS) => <span className={`sig ${MEETING_STATUS[s].tone}`}>{t(MEETING_STATUS[s].es, MEETING_STATUS[s].en)}</span>;
  const ago = (d: Date) => { const m = Math.max(0, Math.round((now.getTime() - d.getTime()) / 60_000)); return m < 2 ? t("hace un momento", "a moment ago") : m < 90 ? t(`hace ${m} min`, `${m} min ago`) : whenLabel(d, i.es); };
  const today = bogotaInputs(now).day;
  // The address the assistant's computer must be given: the one this page is being read from.
  const hd = user.role === "GERENCIA" ? await headers() : null;
  const origin = appUrl() ?? (hd?.get("host") ? `${hd.get("x-forwarded-proto") ?? "https"}://${hd.get("host")}` : "");
  const okMsg: Record<string, string> = {
    agendada: agent.connected
      ? t("Listo. El asistente entrará a la reunión a la hora. Al empezar, avisa que los acompaña un asistente que toma notas.", "Done. The assistant will join the meeting on time. When it starts, tell people a note-taking assistant is with you.")
      : t("Quedó guardada, pero el asistente está apagado: no entrará hasta que su computador esté encendido (mira el aviso de abajo).", "It is saved, but the assistant is off: it will not join until its computer is on (see the notice below)."),
  };
  const errMsg: Record<string, string> = {
    enlace: t("No encontré un enlace de Teams en lo que pegaste. Copia la invitación completa o el enlace «Unirse a la reunión» y pégalo de nuevo. No se guardó nada.", "I found no Teams link in what you pasted. Copy the whole invitation or the “Join the meeting” link and paste it again. Nothing was saved."),
    aviso: t("Falta marcar la casilla: el asistente solo entra si vas a avisar a las personas de la reunión. No se guardó nada.", "The box is not ticked: the assistant only joins if you will tell the people in the meeting. Nothing was saved."),
    fecha: t("El día o la hora no son válidos. Escribe la hora así: 14:30. No se guardó nada.", "The day or the time is not valid. Type the time like this: 14:30. Nothing was saved."),
    pasada: t("Esa hora ya pasó hace más de hora y media. Si la reunión sigue en curso, deja la hora vacía. No se guardó nada.", "That time passed more than an hour and a half ago. If the meeting is still going on, leave the time empty. Nothing was saved."),
    datos: t("El cliente o la Necesidad elegida ya no existe. No se guardó nada.", "The chosen customer or Need no longer exists. Nothing was saved."),
    repetida: t("Otra persona ya pidió al asistente para esa misma reunión. Con un asistente basta: pídele a esa persona que comparta el resultado.", "Somebody else already asked the assistant for that same meeting. One assistant is enough: ask that person to share the result."),
    permiso: t("No tienes permiso para eso.", "You do not have permission for that."),
  };

  return (
    <>
      {open.length > 0 && <Live />}
      <div className="ph"><div>
        <h1>{t("Reuniones", "Meetings")}</h1>
        <p>{t("Pega aquí la invitación de una reunión de Teams y el asistente de notas entra por ti: escribe quién dijo qué y, al terminar, te deja el resumen, los dolores del cliente, tus compromisos, una revisión de cómo conversaste y un documento para el cliente. No envía nada: tú lo revisas y tú lo compartes.", "Paste a Teams meeting invitation here and the note-taking assistant joins for you: it writes who said what and, when it ends, leaves you the summary, the customer's pains, your commitments, a review of how you talked and a document for the customer. It sends nothing: you review it and you share it.")}</p>
        <p className="src">{t("Cada reunión sale con una calificación según Sandler, Carnegie y su eficiencia, y con recomendaciones. Las reuniones a las que el asistente entra desde el calendario de su computador también llegan aquí, a nombre de la persona de ese calendario, cuando había alguien de fuera de la empresa.", "Each meeting comes with a score based on Sandler, Carnegie and its efficiency, and with recommendations. Meetings the assistant joins from its computer's calendar also arrive here, under the name of that calendar's person, when somebody from outside the company was there.")}</p>
      </div></div>
      {sp.ok && okMsg[sp.ok] && <div className={`note ${agent.connected ? "okn" : "attn"}`}>{okMsg[sp.ok]} {sp.id && <Link href={`/mi-dia/reuniones/${sp.id}`}>{t("Abrir la reunión", "Open the meeting")} →</Link>}</div>}
      {sp.err && errMsg[sp.err] && <div className="note risk">{errMsg[sp.err]}</div>}

      <div className={`note ${agent.connected ? "okn" : "risk"}`} id="asistente">
        {agent.connected
          ? <span><b>{t("El asistente está encendido.", "The assistant is on.")}</b> {t(`Último aviso: ${ago(agent.seenAt!)}${agent.computer ? ` · equipo ${agent.computer}` : ""}. Entra solo a las reuniones que se agendan aquí.`, `Last heard from: ${ago(agent.seenAt!)}${agent.computer ? ` · computer ${agent.computer}` : ""}. It only joins the meetings scheduled here.`)}</span>
          : agent.hasKey
            ? <span><b>{t("El asistente está apagado.", "The assistant is off.")}</b> {agent.seenAt ? t(`Último aviso: ${ago(agent.seenAt)}. `, `Last heard from: ${ago(agent.seenAt)}. `) : t("Todavía no se ha conectado. ", "It has not connected yet. ")}{t("No entrará a ninguna reunión hasta que su computador esté encendido y con sesión abierta. Puedes agendar igual: entra en cuanto vuelva, si la reunión sigue en curso.", "It will not join any meeting until its computer is on and signed in. You can still schedule: it joins as soon as it is back, if the meeting is still going on.")}</span>
            : <span><b>{t("El asistente aún no está conectado a SOLU.", "The assistant is not connected to SOLU yet.")}</b> {t("Gerencia lo conecta una sola vez (pasos al final de esta página). Mientras tanto no entrará a ninguna reunión.", "Management connects it once (steps at the end of this page). Until then it will not join any meeting.")}</span>}
      </div>

      <section className="card" id="nueva">
        <h2>{t("Pedir al asistente que entre a una reunión", "Ask the assistant to join a meeting")}</h2>
        <form action={addMeeting} className="stack mt-form">
          <label>{t("Invitación o enlace de Teams", "Teams invitation or link")}
            <textarea name="invitation" required rows={3} maxLength={6000} placeholder={t("Pega aquí la invitación completa o el enlace «Unirse a la reunión»", "Paste the whole invitation or the “Join the meeting” link here")} />
            <span className="src">{t("El enlace trae la clave de la reunión: SOLU lo guarda solo hasta que la reunión termina, no lo muestra y después lo borra.", "The link carries the meeting's passcode: SOLU keeps it only until the meeting ends, never shows it and then erases it.")}</span>
          </label>
          <div className="mt-row">
            <label>{t("Día", "Day")}<input type="date" name="day" defaultValue={today} min={today} /></label>
            <label>{t("Hora (de Colombia)", "Time (Colombia)")}<input type="time" name="time" />
              <span className="src">{t("Déjala vacía si ya empezó o está por empezar.", "Leave it empty if it has started or is about to.")}</span></label>
            <label>{t("Idioma en que se hablará", "Language that will be spoken")}<select name="lang" defaultValue="es"><option value="es">{t("Español", "Spanish")}</option><option value="en">{t("Inglés", "English")}</option></select></label>
          </div>
          <div className="mt-row">
            <label>{t("Cliente (opcional)", "Customer (optional)")}<select name="accountId" defaultValue=""><option value="">{t("Sin cliente / interna", "No customer / internal")}</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label>{t("Necesidad (opcional)", "Need (optional)")}<select name="dealId" defaultValue=""><option value="">{t("Ninguna", "None")}</option>{deals.map((d) => <option key={d.id} value={d.id}>{[d.code, d.account.name, d.title].filter(Boolean).join(" · ").slice(0, 90)}</option>)}</select>
              <span className="src">{t("Si eliges una, el cliente y la empresa se toman de ella.", "If you choose one, the customer and the company come from it.")}</span></label>
            <label>{t("Empresa que atiende", "Company in charge")}<select name="sellerKey" defaultValue="USA"><option value="USA">IndSolUSA</option><option value="CO">ImportSoluciones</option></select></label>
          </div>
          <label>{t("Nombre de la reunión (opcional)", "Meeting name (optional)")}<input name="title" maxLength={140} placeholder={t("Ej.: Presentación con Planta Demo", "E.g.: Introduction with Demo Plant")} /></label>
          <label>{t("¿Para qué es la reunión? (opcional)", "What is the meeting for? (optional)")}<input name="purpose" maxLength={500} placeholder={t("Ej.: entender cómo compran hoy sus repuestos y qué les cuesta", "E.g.: understand how they buy spare parts today and what it costs them")} />
            <span className="src">{t("Le ayuda al asistente a fijarse en lo que te importa.", "It helps the assistant focus on what matters to you.")}</span></label>
          <label>{t("Quiénes vienen (opcional)", "Who is coming (optional)")}<textarea name="guests" rows={2} maxLength={1500} placeholder={t("Un nombre y su correo por línea: Ana Pérez, ana@planta.com", "One name and email per line: Ana Pérez, ana@plant.com")} />
            <span className="src">{t("El borrador del correo de seguimiento solo usa los correos que escribas aquí.", "The follow-up email draft only uses the addresses you type here.")}</span></label>
          <label className="mt-chk"><input type="checkbox" name="screens" value="1" defaultChecked /> <span>{t("Guardar también lo que se comparta en pantalla (nunca las cámaras de las personas)", "Also keep what is shared on screen (never people's cameras)")}</span></label>
          <label className="mt-chk mt-consent"><input type="checkbox" name="consent" value="1" required /> <span><b>{t("Voy a avisar a las personas al empezar.", "I will tell people when it starts.")}</b> {t(`El asistente entra con el nombre «${assistantName(user.name, "es")}», a la vista de todos. Di algo así: «Los acompaña un asistente que toma notas de la reunión y guarda lo que se comparte en pantalla. ¿Están de acuerdo?». Si alguien no está de acuerdo, cancélalo desde esta página y el asistente sale.`, `The assistant joins under the name “${assistantName(user.name, "en")}”, visible to everyone. Say something like: “A note-taking assistant is with us; it takes notes and keeps what is shared on screen. Is that all right?”. If somebody disagrees, cancel it from this page and the assistant leaves.`)}</span></label>
          <div><button type="submit">{t("Pedir al asistente", "Ask the assistant")}</button></div>
        </form>
      </section>

      <section className="card" id="proximas">
        <div className="mt-head"><b>{t("PRÓXIMAS Y EN CURSO", "UPCOMING AND IN PROGRESS")}</b><span className="grow" />
          {mayAll && (everyone ? <Link className="btn secondary sm" href="/mi-dia/reuniones#proximas">{t("Ver solo las mías", "Show only mine")}</Link> : <Link className="btn secondary sm" href="/mi-dia/reuniones?de=todos#proximas">{t("Ver las de todo el equipo", "Show the whole team's")}</Link>)}
        </div>
        {open.length === 0 ? <p className="small muted">{t("No hay reuniones agendadas para el asistente. Usa el formulario de arriba.", "No meetings are scheduled for the assistant. Use the form above.")}</p> : (
          <div className="tscroll"><table>
            <thead><tr><th>{t("Reunión", "Meeting")}</th><th>{t("Cuándo", "When")}</th><th>{t("En qué va", "Where it stands")}</th><th /></tr></thead>
            <tbody>{open.map((m) => (
              <tr key={m.id}>
                <td><b>{m.title}</b><span className="src block">{[m.account?.name, everyone ? m.owner.name : null, m.linkHint].filter(Boolean).join(" · ")}</span></td>
                <td>{whenLabel(m.startsAt, i.es)}</td>
                <td>{sig(m.shown)}{m.statusNote && <span className="src block">{m.statusNote}</span>}</td>
                <td><Link className="btn secondary sm" href={`/mi-dia/reuniones/${m.id}`}>{t("Abrir", "Open")} →</Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      {!everyone && <TrendCard tr={trend} t={t} es={i.es} mine />}

      <section className="card" id="anteriores">
        <h2>{everyone ? t("Reuniones anteriores del equipo", "The team's earlier meetings") : t("Mis reuniones anteriores", "My earlier meetings")}</h2>
        {past.length === 0 ? <p className="small muted">{t("Aquí quedará cada reunión con lo que el asistente escribió.", "Each meeting will stay here with what the assistant wrote.")}</p> : (
          <div className="tscroll"><table>
            <thead><tr><th>{t("Reunión", "Meeting")}</th><th>{t("Cuándo", "When")}</th><th>{t("Duró", "Lasted")}</th><th>{t("Resultado", "Result")}</th><th>{t("Calificación", "Score")}</th><th /></tr></thead>
            <tbody>{past.map((m) => (
              <tr key={m.id}>
                <td><b>{m.title}</b><span className="src block">{[m.account?.name, everyone ? m.owner.name : null].filter(Boolean).join(" · ")}</span></td>
                <td>{whenLabel(m.joinedAt ?? m.startsAt, i.es)}</td>
                <td>{minutesLabel(m.joinedAt, m.endedAt, i.es) || "—"}</td>
                <td>{sig(m.shown)}{m.shown !== "DONE" && m.statusNote && <span className="src block">{m.statusNote}</span>}{m.agentRef && <span className="src block">{t("Del calendario", "From the calendar")}</span>}</td>
                <td>{m.shown === "DONE" && m.score !== null ? <ScoreChip score={m.score} es={i.es} /> : "—"}</td>
                <td><Link className="btn secondary sm" href={`/mi-dia/reuniones/${m.id}`}>{m.shown === "DONE" ? t("Ver lo que escribió", "See what it wrote") : t("Abrir", "Open")} →</Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      {user.role === "GERENCIA" && (
        <section className="card" id="conexion">
          <h2>{t("Conexión del asistente (solo Gerencia)", "Assistant connection (Management only)")}</h2>
          <p className="small">{t("El asistente es un programa que vive en un computador de la empresa. Para que SOLU le entregue las reuniones necesita una clave. Se hace una sola vez.", "The assistant is a program that lives on a company computer. SOLU needs a key to hand it the meetings. This is done once.")}</p>
          <p className="src">{agent.hasKey ? t(`Hay una clave creada (termina en …${agent.keyHint}${agent.keyBy ? `, por ${agent.keyBy}` : ""}).`, `A key exists (ends in …${agent.keyHint}${agent.keyBy ? `, by ${agent.keyBy}` : ""}).`) : t("Todavía no hay clave.", "There is no key yet.")}</p>
          <MeetingKeyButton es={i.es} has={agent.hasKey} />
          <ol className="mt-steps">
            <li>{t("En el computador del asistente abre la carpeta «agente-reuniones», luego «herramientas», y haz doble clic en «Conectar con SOLU».", "On the assistant's computer open the folder “agente-reuniones”, then “herramientas”, and double-click “Conectar con SOLU”.")}</li>
            <li>{t("Aquí, pulsa «Crear la clave del asistente» y luego «Copiar».", "Here, press “Create the assistant's key” and then “Copy”.")}</li>
            <li>{t("En la ventana que se abrió en ese computador, cuando pida la dirección de SOLU pega esta:", "In the window that opened on that computer, when it asks for SOLU's address paste this one:")} <code className="mono">{origin}</code>{t(". Luego pega la clave y presiona Enter.", ". Then paste the key and press Enter.")}</li>
            <li>{t("En un par de minutos esta página dirá «El asistente está encendido».", "Within a couple of minutes this page will say “The assistant is on”.")}</li>
          </ol>
        </section>
      )}
    </>
  );
}
