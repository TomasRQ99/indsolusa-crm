import type { ReactNode } from "react";
import { closedText, confidenceLabel, kindLabel, reasonText } from "@/lib/web-hunt";
import { scoreTone, type LeadScore } from "@/lib/lead-score";
import { GOOD_FROM, WEAK_UNDER, scoreText } from "@/lib/supplier-rating";
import { findLeadContact, setLeadContact } from "@/app/(app)/localizar/internet/actions";

export type WebLeadView = {
  id: string; seller: string; sellerKind: string; country: string | null; url: string; host: string; title: string | null;
  confidence: string; reasons: string[]; evidence: string | null; mpnSeen: string | null;
  price: unknown; currency: string | null; availability: string | null; condition: string | null;
  email: string | null; phone: string | null; contactUrl: string | null; contactFrom: string | null; note: string | null;
  checked: string | null; checkedWhy: string | null;
};

type T = (es: string, en: string) => string;
const TONE: Record<string, string> = { HIGH: "ok", MEDIUM: "attn", LOW: "wait" };

/** One seller found on the internet: who it is, how sure SOLU is and why, the direct link, and how to reach them. */
export function WebLeadCard({ l, t, n2, mailedAt, day, from = "hunt", openContact, score, children }: { l: WebLeadView; t: T; n2: (v: number) => string; mailedAt?: Date | null; day?: (d: Date) => string; from?: string; openContact?: boolean; score?: LeadScore; children?: ReactNode }) {
  const cond = l.condition === "REFURBISHED" ? t("reacondicionada", "refurbished") : l.condition === "USED" ? t("usada", "used") : l.condition === "NEW" ? t("nueva", "new") : null;
  return (
    <article className={`wl wl-${l.confidence.toLowerCase()}`} id={`l-${l.id}`}>
      <div className="wl-top">
        <b className="wl-seller">{l.seller}</b>
        <span className="loc-chip">{kindLabel(l.sellerKind, t)}</span>
        {l.country && <span className="src">{l.country}</span>}
        <span className="grow" />
        {score && <span className={`sig ${scoreTone(score.total)} wl-score`}>{t(`Puntaje ${score.total} de 100`, `Score ${score.total} of 100`)}</span>}
        <span className={`sig ${TONE[l.confidence] ?? "wait"}`}>{confidenceLabel(l.confidence, t)}</span>
      </div>
      {score && (
        <details className="wl-why">
          <summary className="link small">{t("Por qué este puntaje", "Why this score")}</summary>
          <table className="wl-score-t">
            <tbody>
              {score.parts.map((p) => (
                <tr key={p.key}>
                  <th scope="row">{t(p.es, p.en)}</th>
                  <td className="n mono">{p.key === "history" ? `${p.points > 0 ? "+" : ""}${p.points}` : `${p.points} ${t("de", "of")} ${p.max}`}</td>
                  <td>{t(p.whyEs, p.whyEn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <span className="src">{t("El puntaje lo calcula SOLU con reglas fijas a partir de lo que se vio en internet; no es una opinión de la IA. Lo que no se sabe no suma: al confirmarlo con el vendedor, la opción puede ser mejor de lo que dice el número.", "SOLU works out the score with fixed rules from what was seen on the internet; it is not the AI's opinion. What is not known adds nothing: once confirmed with the seller, the option may be better than the number says.")}</span>
        </details>
      )}
      {score?.known && <p className="wl-known"><a href={`/suppliers/${score.known.id}#calificacion`}>{t(`Ya es proveedor nuestro: ${score.known.name}`, `Already a supplier of ours: ${score.known.name}`)}</a>{score.known.avg != null ? <span className={`sig ${score.known.avg >= GOOD_FROM ? "ok" : score.known.avg < WEAK_UNDER ? "risk" : "attn"}`}>{t(`calificación del equipo ${scoreText(score.known.avg, true)} de 5`, `team rating ${scoreText(score.known.avg, false)} of 5`)}</span> : <span className="src">{t("el equipo aún no lo ha calificado", "the team has not rated it yet")}</span>}{score.known.reportsEs && <span className={`sig ${score.known.serious ? "risk" : "attn"}`}>{t(score.known.reportsEs, score.known.reportsEn ?? "")}</span>}</p>}
      {l.title && <div className="wl-title">{l.title}</div>}
      <ul className="loc-why">
        {l.reasons.map((r) => <li key={r}>{reasonText(r, t)}</li>)}
        {l.checked === "CLOSED" && <li>{t(`SOLU no pudo abrir la página por su cuenta (${closedText(l.checkedWhy, t)}).`, `SOLU could not open the page on its own (${closedText(l.checkedWhy, t)}).`)}</li>}
      </ul>
      {l.evidence && <p className="wl-ev"><span className="src">{t("Lo que leyó la IA", "What the AI read")}:</span> {l.evidence}</p>}
      <dl className="qv-dl wl-dl">
        <dt>{t("Enlace directo", "Direct link")}</dt>
        <dd><a href={l.url} target="_blank" rel="noopener noreferrer nofollow">{t("Ver la pieza en el sitio del vendedor", "See the piece on the seller's site")} ↗</a> <span className="src">{l.host}</span></dd>
        {l.mpnSeen && <><dt>{t("Número en la página", "Number on the page")}</dt><dd className="mono">{l.mpnSeen}</dd></>}
        {(l.price != null || l.availability || cond) && (
          <><dt>{t("Visto en la página", "Seen on the page")}</dt>
            <dd>{[l.price != null ? `${l.currency ?? ""} ${n2(Number(l.price))}`.trim() : null, l.availability, cond].filter(Boolean).join(" · ")} <span className="src">{t("referencia, no es una oferta: confírmalo con el vendedor", "a reference, not an offer: confirm it with the seller")}</span></dd></>
        )}
        <dt>{t("Contacto", "Contact")}</dt>
        <dd>
          {l.email && <a href={`mailto:${l.email}`}>{l.email}</a>}
          {l.email && l.phone && " · "}
          {l.phone && <a href={`tel:${l.phone.replace(/[^+\d]/g, "")}`}>{l.phone}</a>}
          {(l.email || l.phone) && l.contactUrl && " · "}
          {l.contactUrl && <a href={l.contactUrl} target="_blank" rel="noopener noreferrer nofollow">{t("Formulario de contacto", "Contact form")} ↗</a>}
          {!l.email && !l.phone && !l.contactUrl && <span className="muted">{t("No se vio correo, teléfono ni formulario: búscalo en el enlace directo.", "No email, phone or form was seen: look for it on the direct link.")}</span>}
          {l.contactFrom === "PAGE" && <span className="src"> {t("leído por SOLU en el sitio del vendedor", "read by SOLU on the seller's site")}</span>}
          {l.contactFrom === "MANUAL" && <span className="src"> {t("escrito por el equipo", "typed by the team")}</span>}
          {(!l.email || !l.phone) && (
            <details className="wl-contact" open={openContact}>
              <summary className="link small">{l.email || l.phone ? t("Completar el contacto", "Complete the contact") : t("Buscar o escribir el contacto", "Find or type the contact")}</summary>
              <form action={setLeadContact.bind(null, l.id)} className="wl-contact-f">
                <input type="hidden" name="from" value={from} />
                <label>{t("Correo del vendedor", "Seller's email")}<input name="email" type="text" inputMode="email" maxLength={120} defaultValue={l.email ?? ""} autoComplete="off" /></label>
                <label>{t("Teléfono", "Phone")}<input name="phone" type="text" inputMode="tel" maxLength={40} defaultValue={l.phone ?? ""} autoComplete="off" /></label>
                <button type="submit" className="secondary sm">{t("Guardar contacto", "Save contact")}</button>
                <button type="submit" className="secondary sm" formAction={findLeadContact.bind(null, l.id)} formNoValidate>{t("Buscar en el sitio del vendedor", "Search the seller's site")}</button>
              </form>
              <span className="src">{t("«Buscar en el sitio del vendedor» abre su página de contacto y su página principal y toma el correo y el teléfono que estén escritos ahí. No usa IA ni cuesta. Si el sitio no deja leer, abre el enlace directo y escribe aquí lo que veas.", "“Search the seller's site” opens their contact page and home page and takes the email and phone written there. It uses no AI and costs nothing. If the site does not allow reading, open the direct link and type here what you see.")}</span>
            </details>
          )}
        </dd>
        {l.note && <><dt>{t("Nota", "Note")}</dt><dd>{l.note}</dd></>}
      </dl>
      {mailedAt && <p className="wl-mail"><span className="sig ok">{t(`Correo con la solicitud enviado${day ? ` el ${day(mailedAt)}` : ""}`, `Request email sent${day ? ` on ${day(mailedAt)}` : ""}`)}</span></p>}
      {children}
    </article>
  );
}

export const MAIL_LABEL = { es: "Enviar un correo con la solicitud", en: "Send an email with the request" };
export const mailHint = (hasEmail: boolean, t: T) => hasEmail
  ? t("«Enviar un correo con la solicitud» abre el correo ya escrito con la plantilla de la empresa: lo revisas, lo cambias si quieres (también con IA) y lo envías.", "“Send an email with the request” opens the email already written with the company template: you review it, change it if you like (also with AI) and send it.")
  : t("«Enviar un correo con la solicitud» abre el correo ya escrito con la plantilla de la empresa. No se vio el correo de este vendedor: lo escribes en «Para», o copias el texto en su formulario de contacto.", "“Send an email with the request” opens the email already written with the company template. This seller's email was not seen: type it under “To”, or copy the text into their contact form.");

/** The same option where there is no form to press it in (the seller is already saved, or it is shown on the Need). */
export function LeadMailLink({ id, t, again }: { id: string; t: T; again?: boolean }) {
  return <a className="btn secondary" href={`/correo/nuevo?tpl=SELLER&id=${id}`}>{again ? t("Enviar otro correo con la solicitud", "Send another email with the request") : t(MAIL_LABEL.es, MAIL_LABEL.en)}</a>;
}
