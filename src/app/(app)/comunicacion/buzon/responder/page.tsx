import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { failure, parseBox, readOne, replySubject, type BoxFailure, type BoxKey, type MailboxCode } from "@/lib/mailbox";
import { mailboxProblem } from "../problems";
import { replyMail } from "../actions";

// Responder un correo del buzón (cierre de órdenes, part 5): the answer goes out from the mailbox that RECEIVED the
// email, and the screen says which one before sending. Only received emails; only mailboxes this person may open.

type SP = { b?: string; id?: string; sel?: string; err?: string; msg?: string };
const CODES: MailboxCode[] = ["NOT_CONFIGURED", "DENIED", "NO_MAILBOX", "OTHER", "X_SETUP", "X_AUTH", "X_FOLDER", "X_OWNER", "NO_ACCESS", "UNCERTAIN"];

export default async function ReplyPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const i = makeI18n(user.lang);
  const { t } = i;
  const key = parseBox(sp.b);
  const id = (sp.id ?? "").slice(0, 400);
  const sel = (sp.sel ?? "").slice(0, 600);
  const listKeys = sel.split(",").map(parseBox).filter((k): k is BoxKey => !!k);
  const back = `/comunicacion/buzon?${new URLSearchParams([...(listKeys.length ? listKeys : [key ?? "mio"]).map((k) => ["b", k] as [string, string]), ["f", "in"]])}`;
  let m: Awaited<ReturnType<typeof readOne>> | null = null;
  let problem: BoxFailure | null = null;
  if (!key || !id) problem = { key: "mio", box: null, code: "OTHER", detail: t("falta el correo", "the email is missing") };
  else try { m = await readOne(key, "in", id, user); } catch (e) { problem = failure(key, null, e); }
  const when = (d: Date) => `${i.dateShort(d)} ${new Intl.DateTimeFormat(i.es ? "es-CO" : "en-US", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" }).format(d)}`;
  const errCode = CODES.includes(sp.err as MailboxCode) ? (sp.err as MailboxCode) : null;
  const boxName = m ? (i.es ? m.box.es : m.box.en) : "";

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/comunicacion">{t("Mi día · Comunicación", "My day · Communication")}</Link> › <Link href={back}>{t("Correos del buzón", "Mailbox emails")}</Link></div>
          <h1>{t("Responder un correo", "Reply to an email")}</h1>
          <p>{t("La respuesta sale desde el mismo buzón que recibió el correo, en la misma conversación, con el correo original citado debajo. La copia queda en los Enviados de ese buzón.", "The reply goes out from the same mailbox that received the email, in the same conversation, with the original quoted below. The copy stays in that mailbox's Sent folder.")}</p>
        </div>
      </div>
      {problem || !m ? (
        <>
          <p className="note risk" role="alert"><span>{problem ? mailboxProblem(problem, t) : ""}</span></p>
          <p><Link className="btn secondary" href={back}>{t("Volver a los correos", "Back to the emails")}</Link></p>
        </>
      ) : (
        <>
          <section className="jblock loc-sec">
            <div className="jbh"><b>{t("1 · EL CORREO QUE RECIBISTE", "1 · THE EMAIL YOU RECEIVED")}</b><span className="grow" /><span className="src"><span className="mb-tag" title={m.box.address}>{boxName}</span></span></div>
            <dl className="mb-meta">
              <dt>{t("De", "From")}</dt><dd>{m.from || "—"}</dd>
              <dt>{t("Para", "To")}</dt><dd>{m.to || "—"}</dd>
              <dt>{t("Fecha", "Date")}</dt><dd>{when(m.at)}</dd>
              <dt>{t("Asunto", "Subject")}</dt><dd><b>{m.subject}</b></dd>
            </dl>
            <div className="mb-orig">{m.body || t("(sin texto)", "(no text)")}</div>
          </section>
          <section className="jblock loc-sec" id="respuesta">
            <div className="jbh"><b>{t("2 · TU RESPUESTA", "2 · YOUR REPLY")}</b></div>
            {sp.err === "vacio" && <p className="note risk" role="alert"><span>{t("Escribe la respuesta antes de enviarla.", "Write the reply before sending it.")}</span></p>}
            {errCode && <p className="note risk" role="alert"><span>{t("La respuesta no salió. ", "The reply did not go out. ")}{mailboxProblem({ code: errCode, box: m.box, detail: sp.msg ?? "" }, t)}</span></p>}
            <form action={replyMail} className="mb-reply-form">
              <input type="hidden" name="b" value={m.box.key} />
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="sel" value={sel} />
              <input type="hidden" name="idem" value={randomUUID()} />
              <div className="mb-from" data-testid="mb-from">
                <span>{t("Sale desde", "Sent from")}</span> <b>{m.box.address}</b> <span className="src">· {boxName}</span>
              </div>
              <dl className="mb-meta">
                <dt>{t("Para", "To")}</dt><dd>{m.replyAddr}</dd>
                <dt>{t("Asunto", "Subject")}</dt><dd>{replySubject(m.subject)}</dd>
              </dl>
              <label className="mb-text">{t("Respuesta", "Reply")}
                <textarea name="text" rows={8} required maxLength={20000} placeholder={t("Escribe aquí tu respuesta…", "Write your reply here…")} />
              </label>
              <div className="mb-send">
                <button className="btn">{t(`Enviar respuesta desde ${m.box.address}`, `Send reply from ${m.box.address}`)}</button>
                <Link className="btn secondary" href={back}>{t("Cancelar", "Cancel")}</Link>
              </div>
            </form>
          </section>
        </>
      )}
    </>
  );
}
