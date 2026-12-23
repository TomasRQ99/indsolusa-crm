"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { MondayCard } from "@/lib/monday";
import { clock, hm } from "@/lib/week-rules";
import { MONDAY, SESSION_TITLE } from "@/lib/monday-rules";
import { snoozeInvite } from "../mi-plan/actions";

// HOY · «Lunes de prospección»: on the day of the session (and afterwards, while the week is still going and it has
// not been held) one line that opens it. Whoever has no commitment reads one quiet invitation on the first working
// day of the week; «Ahora no» keeps it out for four weeks. It never turns anything on by itself.
export function MondayHoy({ card, lang }: { card: NonNullable<MondayCard>; lang: "ES" | "EN" }) {
  const es = lang === "ES";
  const t = (a: string, b: string) => (es ? a : b);
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<string | null>(null);
  const name = es ? SESSION_TITLE.es : SESSION_TITLE.en;

  if (card.kind === "invite") {
    if (said != null) return said ? <p className="note" role="status">{said}</p> : null;
    return (
      <section className="lp-hoy" data-fam="FUTURO" aria-label={name}>
        <span>
          <b>{name}</b>
          {t(`¿Quieres reservar un rato cada lunes para prospectar y planear tu semana? Tú decides cuánto: SOLU sugiere ${hm(MONDAY.suggestMinutes)} desde las ${clock(MONDAY.suggestStart)}, y nada queda activo hasta que tú lo guardes.`, `Would you like to keep some time every Monday to prospect and plan your week? You decide how much: SOLU suggests ${hm(MONDAY.suggestMinutes)} from ${clock(MONDAY.suggestStart)}, and nothing is active until you save it.`)}
        </span>
        <span className="lp-hoy-a">
          <Link className="btn sm" href="/mi-plan/prospeccion#compromiso">{t("Definir mi compromiso", "Set my commitment")}</Link>
          <button type="button" className="link small" disabled={pending} onClick={() => start(async () => { try { const r = await snoozeInvite(); setSaid(r.msg); } catch { setSaid(""); } })}>{t("Ahora no", "Not now")}</button>
        </span>
      </section>
    );
  }

  const dayFmt = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const d = card.day ? new Date(`${card.day}T00:00:00Z`) : null;
  const isMonday = d?.getUTCDay() === 1;
  const at = card.startMin == null ? "" : t(` desde las ${clock(card.startMin)}`, ` from ${clock(card.startMin)}`);
  const text = card.running ? t("Tu sesión está en marcha. Puedes volver a ella cuando quieras.", "Your session is running. You can go back to it whenever you want.")
    : card.state === "late" ? t(`Tu sesión de esta semana era el ${d ? dayFmt.format(d) : ""}. La semana sigue: puedes hacerla cuando quieras.`, `This week's session was on ${d ? dayFmt.format(d) : ""}. The week is still going: you can hold it whenever you want.`)
    : isMonday ? t(`Hoy es tu sesión: ${hm(card.minutes)}${at}.`, `Your session is today: ${hm(card.minutes)}${at}.`)
    : t(`Hoy es tu sesión de esta semana (el lunes no fue día hábil para ti): ${hm(card.minutes)}${at}.`, `Today is this week's session (Monday was not a working day for you): ${hm(card.minutes)}${at}.`);
  return (
    <section className="lp-hoy" data-fam="FUTURO" aria-label={name}>
      <span><b>{name}</b>{text}</span>
      <span className="lp-hoy-a"><Link className="btn sm" href="/mi-plan/prospeccion">{t("Abrir la sesión", "Open the session")}</Link></span>
    </section>
  );
}
