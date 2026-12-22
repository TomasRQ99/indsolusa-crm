"use client";

import { useState } from "react";
import { useDictation } from "../mi-plan/VoicePanel";

// The last question of a closing (owner's document §24): «¿Hay algo importante que SOLU todavía no sepa?» with
// 🎙 Hablar · Escribir · No, cerrar. It is optional: closing without a word is a complete answer.

export type AskSave = { note?: string; via?: "VOICE" | "TEXT"; todo?: boolean };

export function CloseAsk({ es, kind, closed, pending, save, reopen }: {
  es: boolean; kind: "day" | "week"; closed: { at: string; note: string | null; via: string | null } | null; pending: boolean;
  /** resolves true when it was saved */ save: (v: AskSave) => Promise<boolean>; reopen?: () => void;
}) {
  const t = (a: string, b: string) => (es ? a : b);
  const hourOf = (iso: string) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: kind === "week" ? "long" : undefined, hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(new Date(iso));
  const [ask, setAsk] = useState<null | "talk" | "write">(null);
  const [note, setNote] = useState(closed?.note ?? "");
  const [spoken, setSpoken] = useState(closed?.via === "VOICE");
  const [todo, setTodo] = useState(false);
  const dict = useDictation(es, (text) => { setNote((n) => (n ? `${n} ${text}` : text)); setSpoken(true); });
  const stop = () => { if (dict.on) dict.toggle(); };
  const finish = async (withNote: boolean) => {
    stop();
    const ok = await save(withNote ? { note, via: spoken ? "VOICE" : "TEXT", todo } : {});
    if (ok) setAsk(null);
  };
  const L = kind === "day"
    ? { closedAt: t("Día cerrado", "Day closed"), plain: t("No, cerrar día", "No, close the day"), saveClose: t("Guardar y cerrar el día", "Save and close the day"), reopen: t("Reabrir el día", "Reopen the day") }
    : { closedAt: t("Semana cerrada", "Week closed"), plain: t("No, cerrar semana", "No, close the week"), saveClose: t("Guardar y cerrar la semana", "Save and close the week"), reopen: "" };

  if (closed && ask == null) {
    return (
      <div className="cz-ask cz-closed">
        <b>{kind === "day" ? t(`${L.closedAt} a las ${hourOf(closed.at)}.`, `${L.closedAt} at ${hourOf(closed.at)}.`) : t(`${L.closedAt} el ${hourOf(closed.at)}.`, `${L.closedAt} on ${hourOf(closed.at)}.`)}</b>
        {closed.note ? <p className="dy-said">{closed.note}</p> : <span className="src">{t("Sin nada más que anotar.", "Nothing more to note.")}</span>}
        <div className="dy-acts">
          <button type="button" className="sm secondary" onClick={() => { setNote(closed.note ?? ""); setAsk("write"); }}>{closed.note ? t("Cambiar lo que anotaste", "Change your note") : t("Anotar algo", "Add a note")}</button>
          {reopen && <button type="button" className="sm secondary" disabled={pending} onClick={reopen}>{L.reopen}</button>}
        </div>
      </div>
    );
  }
  return (
    <div className="cz-ask">
      <b>{t("¿Hay algo importante que SOLU todavía no sepa?", "Is there anything important SOLU does not know yet?")}</b>
      {ask == null ? (
        <div className="dy-acts">
          {dict.can !== false && <button type="button" className="sm" onClick={() => { setAsk("talk"); if (!dict.on) dict.toggle(); }}>🎙 {t("Hablar", "Speak")}</button>}
          <button type="button" className="sm secondary" onClick={() => setAsk("write")}>{t("Escribir", "Write")}</button>
          <button type="button" className="sm secondary" disabled={pending} onClick={() => finish(false)}>{L.plain}</button>
        </div>
      ) : (
        <div className="dy-panel cz-note">
          {ask === "talk" && <button type="button" className={`dy-talk${dict.on ? " on" : ""}`} onClick={dict.toggle} aria-pressed={dict.on}>🎙 {dict.on ? t("Escuchando… toca para terminar", "Listening… tap to finish") : t("Hablar", "Speak")}</button>}
          {dict.interim && <p className="dy-interim">{dict.interim}</p>}
          {dict.err && <p className="src" role="alert">{dict.err}</p>}
          <label className="cz-lbl">
            <span>{ask === "talk" ? t("Lo que dijiste (puedes corregirlo)", "What you said (you can correct it)") : t("Escríbelo en tus palabras", "Write it in your words")}</span>
            <textarea rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder={t("Ej.: El cliente de Bimbo pidió la propuesta para el jueves; Marta sale de vacaciones el lunes.", "E.g.: The Bimbo customer asked for the proposal by Thursday; Marta is on holiday from Monday.")} />
          </label>
          <label className="cz-chk"><input type="checkbox" checked={todo} onChange={(e) => setTodo(e.target.checked)} /> {t("Dejarlo también como pendiente para el próximo día hábil", "Also keep it as a to-do for the next working day")}</label>
          <div className="dy-acts">
            <button type="button" className="sm" disabled={pending || !note.trim()} onClick={() => finish(true)}>{L.saveClose}</button>
            <button type="button" className="sm secondary" onClick={() => { stop(); setAsk(null); setNote(closed?.note ?? ""); }}>{t("Cancelar", "Cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
