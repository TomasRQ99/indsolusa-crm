import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { aiConfigured } from "@/lib/ai";
import { parseBox, readMany, type Box, type BoxKey, type Folder } from "@/lib/mailbox";
import { mailboxProblem } from "./problems";

// Correos del buzón: tick one or more of YOUR mailboxes and see their emails together, newest first, each labelled with
// its mailbox (cierre de órdenes, part 5). From an email: build a Need with AI, or answer a received one from the
// mailbox that received it. A mailbox that fails shows a notice; the others still show. Who opens what: mailbox.ts.

type SP = { b?: string | string[]; box?: string; f?: string; ok?: string; de?: string };

export default async function MailboxPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const i = makeI18n(user.lang);
  const { t } = i;
  // ?b=mio&b=t:… (several); ?box=… is the older single choice and still works.
  const asked = [...(Array.isArray(sp.b) ? sp.b : sp.b ? [sp.b] : []), ...(sp.box ? [sp.box] : [])].map(parseBox).filter((k): k is BoxKey => !!k).slice(0, 12);
  const keys: BoxKey[] = asked.length ? asked : ["mio"];
  const folder: Folder = sp.f === "in" ? "in" : "out";
  const { boxes, chosen, rows, failed } = await readMany(keys, folder, user);
  const aiOn = aiConfigured();
  const sel = new Set<string>(keys);
  const byKey = new Map(boxes.map((b) => [b.key, b] as const));
  const name = (b: Box | null | undefined) => (b ? (i.es ? b.es : b.en) : t("Otro buzón", "Another mailbox"));
  const readable = chosen.length - failed.filter((f) => f.box).length;
  const selQ = chosen.map((b) => b.key).join(",");
  const when = (d: Date) => `${i.dateShort(d)} ${new Intl.DateTimeFormat(i.es ? "es-CO" : "en-US", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" }).format(d)}`;
  const okBox = sp.de ? byKey.get(parseBox(sp.de) ?? "mio") : undefined;

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/comunicacion">{t("Mi día · Comunicación", "My day · Communication")}</Link></div>
          <h1>{t("Correos del buzón", "Mailbox emails")}</h1>
          <p>{t("Marca uno o varios de tus buzones y mira sus correos juntos, del más nuevo al más antiguo. Con un correo puedes armar la Necesidad con IA o, si lo recibiste, responderlo desde el mismo buzón. Aquí no se mueve, no se marca ni se borra ningún correo.", "Tick one or more of your mailboxes and see their emails together, newest first. From an email you can build the Need with AI or, if you received it, reply from the same mailbox. No email is moved, marked or deleted here.")}</p>
        </div>
      </div>
      {sp.ok === "respondido" && <p className="note okn" role="status" id="ok">{t(`Respuesta enviada desde ${okBox ? `${name(okBox)} (${okBox.address})` : "el buzón que recibió el correo"}. La copia queda en los Enviados de ese buzón.`, `Reply sent from ${okBox ? `${name(okBox)} (${okBox.address})` : "the mailbox that received the email"}. The copy stays in that mailbox's Sent folder.`)}</p>}
      {sp.ok === "incierto" && <p className="note attn" role="status" id="ok">{t(`No sabemos si la respuesta salió: la conexión se cortó mientras salía. Revisa los Enviados de ${okBox?.address ?? "ese buzón"} antes de responder otra vez.`, `We don't know whether the reply went out: the connection was cut while it was going. Check the Sent folder of ${okBox?.address ?? "that mailbox"} before replying again.`)}</p>}
      <section className="jblock loc-sec">
        <div className="jbh"><b>{t("1 · QUÉ BUZONES", "1 · WHICH MAILBOXES")}</b><span className="grow" /><span className="src">{t(`${chosen.length} de ${boxes.length} marcados`, `${chosen.length} of ${boxes.length} ticked`)}</span></div>
        <form method="get" action="/comunicacion/buzon" className="mb-pick">
          {boxes.map((b) => (
            <label key={b.key} className="chip mb-box" title={b.address}>
              <input type="checkbox" name="b" value={b.key} defaultChecked={sel.has(b.key)} /> {name(b)}
            </label>
          ))}
          <span className="mb-sep" />
          <label className="chip"><input type="radio" name="f" value="out" defaultChecked={folder === "out"} /> {t("Enviados", "Sent")}</label>
          <label className="chip"><input type="radio" name="f" value="in" defaultChecked={folder === "in"} /> {t("Recibidos", "Received")}</label>
          <button className="btn mb-show">{t("Ver correos", "Show emails")}</button>
        </form>
        <span className="src">{t("«Mi buzón» es el correo con el que entras a SOLU. Nadie puede abrir aquí el buzón de otra persona: un buzón compartido (como ventas@) lo abre solo quien Gerencia nombra, y un buzón conectado en Render solo lo abre su dueño.", "“My mailbox” is the email you log in to SOLU with. Nobody can open another person's mailbox here: a shared mailbox (like sales@) opens only for the people Management names, and a mailbox connected in Render opens only for its owner.")}</span>
      </section>
      {failed.map((f) => (
        <p key={f.key} className="note risk mb-fail" role="alert"><span><b>{name(f.box)}</b>{f.box ? ` (${f.box.address})` : ""} · {mailboxProblem(f, t)}{readable > 0 ? t(" Los demás buzones sí se muestran abajo.", " The other mailboxes still show below.") : ""}</span></p>
      ))}
      {!aiOn && <p className="note attn">{t("La IA no está conectada: puedes ver y responder los correos, pero no armar la Necesidad desde aquí.", "AI is not connected: you can see and answer the emails, but not build the Need from here.")}</p>}
      {readable > 0 && (
        <section className="jblock loc-sec">
          <div className="jbh"><b>{t("2 · ELIGE EL CORREO", "2 · PICK THE EMAIL")}</b><span className="grow" /><span className="src">{readable > 1 ? t(`los ${rows.length} más recientes de ${readable} buzones`, `the ${rows.length} most recent from ${readable} mailboxes`) : t(`los ${rows.length} más recientes`, `the ${rows.length} most recent`)}</span></div>
          {rows.length === 0 ? <p className="quiet-p">{t("No hay correos en esta carpeta.", "There are no emails in this folder.")}</p> : (
            <ul className="rp-list mb-list">{rows.map((m) => {
              const b = byKey.get(m.box);
              return (
                <li key={`${m.box}·${m.id}`}>
                  <span><span className="mb-tag" title={b?.address}>{name(b)}</span> <b>{m.subject}</b><span className="src block">{folder === "out" ? t("Para", "To") : t("De", "From")} {(folder === "out" ? m.to : m.from) || "—"} · {when(m.at)}</span>{m.preview ? <span className="src block">{m.preview}</span> : null}</span>
                  <span className="mb-acts">
                    {folder === "in" && <Link className="btn secondary mb-reply" href={`/comunicacion/buzon/responder?${new URLSearchParams({ b: m.box, id: m.id, sel: selQ })}`}>{t("Responder", "Reply")}</Link>}
                    {aiOn && <Link className="btn secondary ai-need-btn mb-go" href={`/deals?${new URLSearchParams({ mail: m.id, box: m.box, f: folder })}`}><span aria-hidden>✦</span> {t("Crear Necesidad con IA", "Create Need with AI")}</Link>}
                  </span>
                </li>
              );
            })}</ul>
          )}
        </section>
      )}
    </>
  );
}
