import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { canManageMailboxes, ROLE_LABEL } from "@/lib/permissions";
import { mailConfig } from "@/lib/mail";
import { loginOwners, probeAddress, type MailboxCode } from "@/lib/mailbox";
import { imapBoxes } from "@/lib/mailbox-imap";
import { addTeamMailbox, probeOutside, removeTeamMailbox, saveTeamAccess } from "./actions";

// EQUIPO → Buzones compartidos (cierre de órdenes, part 5; owner 2026-12-22):
//  · team mailboxes of the company's Microsoft 365 (e.g. ventas@): Gerencia adds the address — never a password — and
//    names who opens it. Each one is checked with Microsoft when this page opens.
//  · mailboxes outside Microsoft 365 stay in Render → Environment (MAILBOX2_ … MAILBOX9_): here they are only shown,
//    with what is missing, and can be tested. There is no password box in SOLU.

type SP = { ok?: string; err?: string; who?: string; probe?: string; r?: string };

export default async function SharedMailboxesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  if (!canManageMailboxes(user)) redirect("/mi-dia");
  const i = makeI18n(user.lang);
  const { t } = i;
  const [team, people] = await Promise.all([
    db.teamMailbox.findMany({ where: { removedAt: null }, orderBy: { label: "asc" }, select: { id: true, address: true, label: true, addedByName: true, createdAt: true, access: { select: { userId: true } } } }),
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, role: true } }),
  ]);
  const outside = imapBoxes();
  const [owners, checks] = await Promise.all([loginOwners(team.map((b) => b.address)), Promise.all(team.map((b) => probeAddress(b.address)))]);
  const byEmail = new Map(people.map((p) => [p.email.trim().toLowerCase(), p.name]));
  const graphOn = mailConfig().provider === "graph";
  const role = (r: keyof typeof ROLE_LABEL) => (i.es ? ROLE_LABEL[r].es : ROLE_LABEL[r].en);

  const state = (c: "ok" | MailboxCode): { cls: string; text: string } => {
    switch (c) {
      case "ok": return { cls: "okn", text: t("SOLU lo lee: funciona.", "SOLU reads it: it works.") };
      case "DENIED": return { cls: "risk", text: t("Microsoft no deja que SOLU lo lea. Si la empresa limitó qué buzones lee SOLU, agrega este buzón al grupo permitido (tarda hasta 2 horas); si no, revisa el permiso Mail.Read de la app de SOLU en Microsoft Entra.", "Microsoft does not let SOLU read it. If the company limited which mailboxes SOLU reads, add this mailbox to the allowed group (takes up to 2 hours); otherwise check the SOLU app's Mail.Read permission in Microsoft Entra.") };
      case "NO_MAILBOX": return { cls: "risk", text: t("Microsoft no encuentra este buzón en la cuenta de Microsoft 365 de la empresa. Revisa la dirección.", "Microsoft does not find this mailbox in the company's Microsoft 365 account. Check the address.") };
      case "NOT_CONFIGURED": return { cls: "attn", text: t("El correo de la empresa (Microsoft) no está configurado en este servidor: no se puede probar.", "Company email (Microsoft) isn't configured on this server: it can't be tested.") };
      default: return { cls: "attn", text: t("No se pudo probar ahora con Microsoft. Vuelve a abrir esta página en un momento.", "Couldn't test it with Microsoft right now. Open this page again in a moment.") };
    }
  };
  const errs: Record<string, string> = {
    direccion: t("Escribe una dirección de correo completa, como ventas@empresa.com.", "Type a full email address, like sales@company.com."),
    propio: t(`Esa es la dirección con la que ${sp.who ?? "una persona"} entra a SOLU: es su buzón propio y solo esa persona lo abre, en «Mi buzón».`, `That is the address ${sp.who ?? "a person"} logs in to SOLU with: it is their own mailbox and only they open it, in “My mailbox”.`),
    empresa: t("Ese es el buzón de la empresa: ya aparece para todos como «Buzón de la empresa».", "That is the company mailbox: it already shows for everyone as “Company mailbox”."),
    render: t("Ese buzón está conectado en Render (fuera de Microsoft 365) y solo lo abre su dueño.", "That mailbox is connected in Render (outside Microsoft 365) and only its owner opens it."),
    repetido: t("Ese buzón ya está en la lista: cambia quién lo abre en su tarjeta.", "That mailbox is already on the list: change who opens it on its card."),
  };
  const oks: Record<string, string> = {
    agregado: t("Buzón agregado. Las personas marcadas ya lo ven en MI DÍA → Comunicación → Correos del buzón.", "Mailbox added. The people ticked already see it in MY DAY → Communication → Mailbox emails."),
    personas: t("Guardado: quién abre este buzón.", "Saved: who opens this mailbox."),
    quitado: t("Buzón quitado de SOLU: ya nadie lo abre desde aquí. En Microsoft 365 no cambió nada.", "Mailbox taken out of SOLU: nobody opens it from here any more. Nothing changed in Microsoft 365."),
  };
  const probeText: Record<string, string> = {
    ok: t("Conecta: SOLU entró al buzón y lo leyó.", "It connects: SOLU logged in to the mailbox and read it."),
    NOT_CONFIGURED: t("Faltan datos en Render (ver abajo).", "Data is missing in Render (see below)."),
    AUTH: t("El servidor del correo no aceptó el usuario o la contraseña de Render.", "The mail server did not accept the user or password in Render."),
    NO_FOLDER: t("No se encontró la carpeta de enviados.", "The sent folder was not found."),
    OTHER: t("No se pudo conectar con el servidor del correo: revisa el servidor (IMAP_HOST) y el puerto.", "Couldn't connect to the mail server: check the server (IMAP_HOST) and the port."),
  };
  const PeoplePicks = ({ have }: { have: Set<string> }) => (
    <fieldset className="tb-people">
      <legend>{t("Quién lo abre (y puede responder desde él)", "Who opens it (and can reply from it)")}</legend>
      {people.map((p) => (
        <label key={p.id} className="check"><input type="checkbox" name="people" value={p.id} defaultChecked={have.has(p.id)} /> <span>{p.name} <span className="src">· {role(p.role)}</span></span></label>
      ))}
    </fieldset>
  );

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb">{t("Equipo", "Team")}</div>
          <h1>{t("Buzones compartidos", "Shared mailboxes")}</h1>
          <p>{t("Aquí Gerencia agrega los buzones de equipo de Microsoft 365 de la empresa (como ventas@) y decide quién abre cada uno en MI DÍA → Comunicación → Correos del buzón. Solo se escribe la dirección: SOLU nunca pide ni guarda una contraseña. El buzón propio de cada persona (el correo con el que entra) no se agrega aquí: solo lo abre esa persona.", "Here Management adds the company's Microsoft 365 team mailboxes (like sales@) and decides who opens each one in MY DAY → Communication → Mailbox emails. Only the address is typed: SOLU never asks for or keeps a password. Each person's own mailbox (the email they log in with) is not added here: only that person opens it.")}</p>
        </div>
      </div>
      {sp.ok && oks[sp.ok] && <p className="note okn" role="status">{oks[sp.ok]}</p>}

      <section className="jblock loc-sec">
        <div className="jbh"><b>{t("1 · BUZONES DE EQUIPO DE MICROSOFT 365", "1 · MICROSOFT 365 TEAM MAILBOXES")}</b><span className="grow" /><span className="src">{team.length}</span></div>
        {team.length === 0 && <p className="quiet-p">{t("Aún no hay buzones compartidos.", "There are no shared mailboxes yet.")}</p>}
        <div className="tb-list">
          {team.map((b, k) => {
            const own = owners.get(b.address.toLowerCase());
            const s = state(checks[k]);
            return (
              <article key={b.id} id={`tb-${b.id}`} className="tb-card">
                <div className="tb-head"><b>{b.label}</b> <span className="src">{b.address}</span><span className="grow" /><span className="src">{t(`Agregó ${b.addedByName}`, `Added by ${b.addedByName}`)} · {i.dateShort(b.createdAt)}</span></div>
                {own
                  ? <p className="note risk"><span>{t(`Ahora es la dirección con la que ${own.name} entra a SOLU: es su buzón propio, así que aquí ya no se abre para nadie más. Quítalo de esta lista.`, `It is now the address ${own.name} logs in to SOLU with: it is their own mailbox, so it no longer opens for anyone else here. Take it off this list.`)}</span></p>
                  : <p className={`note ${s.cls}`} data-testid="tb-state"><span>{s.text}</span></p>}
                {/* Two forms whose buttons sit side by side: «Guardar» belongs to the first through form=… */}
                <form action={saveTeamAccess} id={`tbf-${b.id}`} className="tb-form">
                  <input type="hidden" name="id" value={b.id} />
                  <PeoplePicks have={new Set(b.access.map((a) => a.userId))} />
                </form>
                <div className="tb-acts">
                  <button className="btn secondary" form={`tbf-${b.id}`}>{t("Guardar quién lo abre", "Save who opens it")}</button>
                  <form action={removeTeamMailbox} data-confirm={t(`¿Quitar ${b.address} de SOLU? Nadie lo abrirá desde aquí; en Microsoft 365 no cambia nada.`, `Take ${b.address} out of SOLU? Nobody will open it from here; nothing changes in Microsoft 365.`)} className="tb-remove">
                    <input type="hidden" name="id" value={b.id} />
                    <button className="btn secondary">{t("Quitar de SOLU", "Take out of SOLU")}</button>
                  </form>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="jblock loc-sec" id="agregar">
        <div className="jbh"><b>{t("2 · AGREGAR UN BUZÓN DE EQUIPO", "2 · ADD A TEAM MAILBOX")}</b></div>
        {sp.err && errs[sp.err] && <p className="note risk" role="alert"><span>{errs[sp.err]}</span></p>}
        {!graphOn && <p className="note attn"><span>{t("El correo de la empresa (Microsoft) no está configurado en este servidor: puedes agregar el buzón, pero nadie podrá leerlo hasta que lo esté.", "Company email (Microsoft) isn't configured on this server: you can add the mailbox, but nobody can read it until it is.")}</span></p>}
        <form action={addTeamMailbox} className="tb-form">
          <div className="tb-row">
            <label>{t("Dirección del buzón", "Mailbox address")}
              <input name="address" type="email" required maxLength={200} placeholder="ventas@indsolusa.com" autoComplete="off" />
            </label>
            <label>{t("Nombre que verá el equipo (opcional)", "Name the team will see (optional)")}
              <input name="label" maxLength={60} placeholder={t("Ventas", "Sales")} />
            </label>
          </div>
          <PeoplePicks have={new Set()} />
          <p className="src">{t("Debe ser un buzón de la cuenta de Microsoft 365 de la empresa. Si la empresa limitó qué buzones lee SOLU, primero agrégalo al grupo permitido en Microsoft 365. Al abrir esta página, SOLU prueba cada buzón con Microsoft y dice si funciona.", "It must be a mailbox of the company's Microsoft 365 account. If the company limited which mailboxes SOLU reads, first add it to the allowed group in Microsoft 365. When this page opens, SOLU tests each mailbox with Microsoft and says whether it works.")}</p>
          <div className="tb-acts"><button className="btn">{t("Agregar buzón", "Add mailbox")}</button></div>
        </form>
      </section>

      <section className="jblock loc-sec" id="render">
        <div className="jbh"><b>{t("3 · BUZONES FUERA DE MICROSOFT 365 (EN RENDER)", "3 · MAILBOXES OUTSIDE MICROSOFT 365 (IN RENDER)")}</b><span className="grow" /><span className="src">{outside.length}</span></div>
        <p className="src">{t("Un buzón de otro proveedor (por ejemplo, el del sitio web) se conecta en Render, con su contraseña, porque SOLU no tiene casilla para contraseñas. Cada uno lo abre solo su dueño.", "A mailbox from another provider (for example, the website's) is connected in Render, with its password, because SOLU has no password box. Each one opens only for its owner.")}</p>
        {outside.length === 0 ? <p className="quiet-p">{t("No hay buzones conectados en Render.", "There are no mailboxes connected in Render.")}</p> : (
          <ul className="rp-list tb-out">{outside.map((b) => {
            const ownerName = byEmail.get(b.owner.trim().toLowerCase());
            return (
              <li key={b.n} id={`rb-${b.n}`}>
                <span>
                  <b>{b.address || `MAILBOX${b.n}`}</b> <span className="src">· MAILBOX{b.n}_</span>
                  <span className="src block">{t("Dueño", "Owner")}: {ownerName ? `${ownerName} (${b.owner})` : t(`${b.owner || "—"} — no es el correo de nadie en SOLU: nadie lo abre. Revisa MAILBOX${b.n}_OWNER.`, `${b.owner || "—"} — not anyone's SOLU email: nobody opens it. Check MAILBOX${b.n}_OWNER.`)}</span>
                  <span className="src block">{b.ready ? t("Datos completos en Render.", "Data complete in Render.") : t(`Faltan en Render: ${b.missing.join(", ")}`, `Missing in Render: ${b.missing.join(", ")}`)}</span>
                  {sp.probe === String(b.n) && sp.r && <span className={`note ${sp.r === "ok" ? "okn" : "risk"} block`} role="status">{probeText[sp.r] ?? probeText.OTHER}</span>}
                </span>
                <form action={probeOutside}><input type="hidden" name="n" value={b.n} /><button className="btn secondary">{t("Probar conexión", "Test connection")}</button></form>
              </li>
            );
          })}</ul>
        )}
        <details className="tb-how">
          <summary>{t("Cómo conectar otro buzón en Render", "How to connect another mailbox in Render")}</summary>
          <ol>
            <li>{t("Busca el primer número libre del 2 al 9 (los de la lista ya están en uso). En estos pasos usamos el 3.", "Find the first free number from 2 to 9 (the ones on the list are in use). These steps use 3.")}</li>
            <li>{t("Si el proveedor del correo ofrece «contraseña de aplicación», crea una para SOLU y usa esa en lugar de la contraseña normal.", "If the mail provider offers an “app password”, create one for SOLU and use it instead of the normal password.")}</li>
            <li>{t("En Render abre el servicio de SOLU → Environment → Add Environment Variable, y agrega: MAILBOX3_ADDRESS (el correo), MAILBOX3_IMAP_HOST (el servidor de entrada, por ejemplo mail.empresa.com), MAILBOX3_PASSWORD (la contraseña) y MAILBOX3_OWNER (el correo con el que el dueño entra a SOLU).", "In Render open the SOLU service → Environment → Add Environment Variable, and add: MAILBOX3_ADDRESS (the email), MAILBOX3_IMAP_HOST (the incoming server, e.g. mail.company.com), MAILBOX3_PASSWORD (the password) and MAILBOX3_OWNER (the email the owner logs in to SOLU with).")}</li>
            <li>{t("Guarda con «Save, rebuild, and deploy». Cuando termine, vuelve aquí y pulsa «Probar conexión».", "Save with “Save, rebuild, and deploy”. When it finishes, come back here and press “Test connection”.")}</li>
          </ol>
          <p className="src">{t("La contraseña nunca se escribe en SOLU ni en un chat: solo en Render.", "The password is never typed into SOLU or into a chat: only in Render.")}</p>
        </details>
      </section>
      <p className="src"><Link href="/comunicacion/buzon">{t("Ir a Correos del buzón", "Go to Mailbox emails")}</Link></p>
    </>
  );
}
