"use client";

import { useEffect, useRef, useState } from "react";
import { RESULT, RESULTS, type Result } from "@/lib/day-rules";
import { ACTIVITIES, FAMILIES, FAMILY, hm, isFamily, type Family } from "@/lib/week-rules";
import { confirmVoice, readVoice, type Done, type VoiceAnswer } from "./actions";

// MI DÍA, Part 3 «Voz» (owner's document §18-C, §19, §20): «🎙 Registrar por voz». The person says what happened;
// SOLU proposes the time, what changed, what is still missing and the next move; the person corrects what is wrong and
// confirms. Writing stays possible, as the second way. The browser turns the voice into text (Chrome, Edge, Safari):
// SOLU never receives or keeps the audio, only the text the person confirms.

type Rec = { lang: string; continuous: boolean; interimResults: boolean; onresult: (e: { resultIndex: number; results: { isFinal: boolean; 0: { transcript: string } }[] & { length: number } }) => void; onend: () => void; onerror: (e: { error: string }) => void; start: () => void; stop: () => void };
type RecCtor = new () => Rec;
const recCtor = (): RecCtor | null => { if (typeof window === "undefined") return null; const W = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor }; return W.SpeechRecognition ?? W.webkitSpeechRecognition ?? null; };

/** Browser dictation. `onText` receives each finished phrase; `onEnd` runs when the person stops (or the browser does). */
export function useDictation(es: boolean, onText: (text: string) => void, onEnd?: () => void) {
  const t = (a: string, b: string) => (es ? a : b);
  const rec = useRef<Rec | null>(null);
  const cb = useRef({ onText, onEnd });
  cb.current = { onText, onEnd };
  const [on, setOn] = useState(false);
  const [interim, setInterim] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [can, setCan] = useState<boolean | null>(null);
  useEffect(() => { setCan(!!recCtor()); return () => { const r = rec.current; rec.current = null; r?.stop(); }; }, []);
  const toggle = () => {
    if (on) { rec.current?.stop(); return; }
    const Ctor = recCtor();
    if (!Ctor) { setErr(t("Este navegador no permite dictar. Escríbelo aquí, o usa el micrófono del teclado de tu celular.", "This browser cannot dictate. Write it here, or use your phone keyboard's microphone.")); return; }
    const r = new Ctor();
    r.lang = es ? "es-CO" : "en-US"; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      let fin = "", mid = "";
      for (let k = e.resultIndex; k < e.results.length; k++) { const x = e.results[k]; if (x.isFinal) fin += x[0].transcript; else mid += x[0].transcript; }
      if (fin.trim()) cb.current.onText(fin.trim());
      setInterim(mid.trim());
    };
    r.onend = () => { if (rec.current !== r) return; rec.current = null; setOn(false); setInterim(""); cb.current.onEnd?.(); };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setErr(t("El navegador no tiene permiso para usar el micrófono. Actívalo en el candado de la barra de direcciones.", "The browser is not allowed to use the microphone. Allow it from the padlock in the address bar."));
      else if (e.error === "no-speech") setErr(t("No te escuché. Toca «Hablar» y vuelve a intentarlo.", "I did not hear you. Tap \"Speak\" and try again."));
      else if (e.error !== "aborted") setErr(t("El dictado se detuvo. Puedes volver a tocar «Hablar» o escribirlo.", "Dictation stopped. You can tap \"Speak\" again or write it."));
    };
    rec.current = r; setErr(null); setOn(true);
    try { r.start(); } catch { rec.current = null; setOn(false); }
  };
  return { on, interim, err, can, toggle };
}

/** A small microphone next to a text box: what is dictated is added to the box. Nothing shows where the browser
 *  cannot dictate. */
export function MicButton({ es, onText }: { es: boolean; onText: (text: string) => void }) {
  const d = useDictation(es, onText);
  if (!d.can) return null;
  return (
    <button type="button" className={`sm secondary dy-mic${d.on ? " on" : ""}`} onClick={d.toggle} aria-pressed={d.on} title={d.err ?? undefined}
      aria-label={d.on ? (es ? "Parar el dictado" : "Stop dictating") : es ? "Dictar" : "Dictate"}>{d.on ? "●" : "🎙"}</button>
  );
}

const add = (cur: string, more: string) => (cur.trim() ? `${cur.trim()} ${more.trim()}` : more.trim()).slice(0, 2000);
const todayIso = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const nextWeekday = (day: string) => { const d = new Date(`${day}T00:00:00Z`); do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6); return d.toISOString().slice(0, 10); };

/** `block`: the block whose window is open (its own voice); none: «Tu día», where SOLU finds which block it was. */
export function VoicePanel({ es, block, pending, run, onCancel }: { es: boolean; block?: { id: string; title: string } | null; pending: boolean; run: (fn: () => Promise<Done>) => void; onCancel: () => void }) {
  const t = (a: string, b: string) => (es ? a : b);
  const [text, setText] = useState("");
  const [spoken, setSpoken] = useState(false);
  const [phase, setPhase] = useState<"say" | "reading" | "check">("say");
  const [err, setErr] = useState<string | null>(null);
  const [ans, setAns] = useState<Extract<VoiceAnswer, { ok: true }> | null>(null);
  // The proposal, as the person corrects it.
  const [taskId, setTaskId] = useState<string>(block?.id ?? "");
  const [title, setTitle] = useState("");
  const [family, setFamily] = useState<Family | "">("");
  const [activity, setActivity] = useState("");
  const [link, setLink] = useState("");
  const [worked, setWorked] = useState("");
  const [result, setResult] = useState<Result | "">("");
  const [outcome, setOutcome] = useState("");
  const [pend, setPend] = useState("");
  const [next, setNext] = useState("");
  const [nextOn, setNextOn] = useState("");
  const [moveTo, setMoveTo] = useState("");
  const [moveTime, setMoveTime] = useState("");
  const textRef = useRef(text);
  textRef.current = text;

  const propose = async (said = textRef.current) => {
    if (said.trim().length < 3) return;
    setPhase("reading"); setErr(null);
    try {
      const r = await readVoice({ text: said, taskId: block?.id ?? null });
      if (!r.ok) { setErr(r.msg); setPhase("say"); return; }
      const s = r.read.said;
      setAns(r);
      setTaskId(block?.id ?? s.taskId ?? "");
      setTitle(s.title); setFamily(s.family ?? ""); setActivity(s.activity ?? ""); setLink(s.link);
      setWorked(s.minutes ? hm(s.minutes) : ""); setResult(s.result ?? ""); setOutcome(s.outcome); setPend(s.pending);
      setNext(s.next); setNextOn(s.nextOn ?? nextWeekday(todayIso())); setMoveTo(s.moveTo ?? nextWeekday(todayIso())); setMoveTime(s.moveTime ?? "");
      setPhase("check");
    } catch {
      setErr(t("No se pudo leer ahora. Revisa tu conexión e inténtalo de nuevo.", "It could not be read now. Check your connection and try again.")); setPhase("say");
    }
  };
  const dict = useDictation(es, (said) => { setText((cur) => add(cur, said)); setSpoken(true); }, () => { if (textRef.current.trim().length >= 3) void propose(); });

  const R = result ? RESULT[result] : null;
  const unplanned = !block && !taskId;
  const acts = isFamily(family) ? ACTIVITIES[family] : [];
  const save = (close: boolean) => run(() => confirmVoice({ taskId: taskId || null, title, family, activity, link, worked, result: close ? result : "", outcome, pending: pend, next: close && R?.closes ? next : "", nextOn, moveTo, moveTime, close, spoken }));

  if (phase === "say" || phase === "reading") {
    return (
      <div className="dy-panel dy-voice" aria-busy={phase === "reading" || undefined}>
        <p className="src">{t("Di cuánto trabajaste, qué cambió y qué sigue. Por ejemplo: «Trabajé una hora y media con la propuesta de Colanta. Encontré fabricante directo. Falta el freight. Mañana debo confirmar con el proveedor.»", "Say how long you worked, what changed and what comes next. For example: \"I worked an hour and a half on the Colanta proposal. I found a direct manufacturer. Freight is missing. Tomorrow I must confirm with the supplier.\"")}</p>
        {dict.can !== false && (
          <button type="button" className={`dy-talk${dict.on ? " on" : ""}`} onClick={dict.toggle} aria-pressed={dict.on} disabled={phase === "reading"}>
            {dict.on ? <><span className="dy-run-dot" aria-hidden /> {t("Escuchando… toca para terminar", "Listening… tap to finish")}</> : <>🎙 {t("Hablar", "Speak")}</>}
          </button>
        )}
        {dict.interim && <p className="dy-interim" aria-live="polite">{dict.interim}</p>}
        <label>{dict.can === false ? t("Escribe lo que pasó", "Write what happened") : t("Lo que dijiste (puedes corregirlo o escribirlo)", "What you said (you can correct it or write it)")}
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} />
        </label>
        {(dict.err || err) && <p className="note attn" role="status">{err ?? dict.err}</p>}
        {phase === "reading"
          ? <p className="dy-ai-note" role="status">{t("SOLU está leyendo lo que dijiste…", "SOLU is reading what you said…")}</p>
          : <div className="wk-dlg-a"><button type="button" disabled={pending || dict.on || text.trim().length < 3} onClick={() => void propose()}>{t("Ver lo que SOLU propone", "See what SOLU proposes")}</button><button type="button" className="secondary" onClick={onCancel}>{t("Cancelar", "Cancel")}</button></div>}
        <p className="src">{t("El dictado lo hace tu navegador: SOLU no recibe ni guarda el audio, solo el texto que confirmes.", "Your browser does the dictation: SOLU never receives or keeps the audio, only the text you confirm.")}</p>
      </div>
    );
  }

  const why = ans?.read.via === "RULES" ? ans.read.why : null;
  return (
    <form className="dy-panel dy-voice" onSubmit={(e) => { e.preventDefault(); save(!!R); }}>
      <p className={why ? "note attn" : "dy-ai-note"}>
        {why === "OFF" ? t("La IA está apagada: SOLU tomó el tiempo, el día y lo que pudo leer. Revísalo antes de confirmar.", "The AI is off: SOLU took the time, the day and what it could read. Check it before confirming.")
          : why === "CAP" ? t("La IA está en pausa por el límite del mes: SOLU tomó el tiempo, el día y lo que pudo leer. Revísalo antes de confirmar.", "The AI is paused for this month's limit: SOLU took the time, the day and what it could read. Check it before confirming.")
          : why === "ERROR" ? t("La IA no respondió: SOLU tomó el tiempo, el día y lo que pudo leer. Revísalo antes de confirmar.", "The AI did not answer: SOLU took the time, the day and what it could read. Check it before confirming.")
          : t("SOLU propone esto. Corrige lo que no sea y confirma.", "SOLU proposes this. Correct what is wrong and confirm.")}
      </p>
      <blockquote className="dy-said">«{text.trim()}»</blockquote>

      {!block && (
        <label>{t("Bloque", "Block")}
          <select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
            {(ans?.blocks ?? []).map((b) => <option key={b.id} value={b.id}>{b.start ? `${b.start} · ` : ""}{b.title}</option>)}
            <option value="">{t("Trabajo no planeado (queda en tu día)", "Work not planned (goes into today)")}</option>
          </select>
        </label>
      )}
      {unplanned && (
        <>
          <label>{t("¿Qué hiciste?", "What did you do?")}<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required /></label>
          <div className="wk-row">
            <label>{t("Familia", "Family")}<select value={family} onChange={(e) => { setFamily(e.target.value as Family | ""); setActivity(""); }}><option value="">{t("Sin familia", "No family")}</option>{FAMILIES.map((f) => <option key={f} value={f}>{es ? FAMILY[f].name.es : FAMILY[f].name.en}</option>)}</select></label>
            {acts.length > 0 && <label>{t("Actividad (opcional)", "Activity (optional)")}<select value={activity} onChange={(e) => setActivity(e.target.value)}><option value="">{t("Sin precisar", "Not specified")}</option>{acts.map((a) => <option key={a.key} value={a.key}>{es ? a.es : a.en}</option>)}</select></label>}
          </div>
          <label>{t("Relacionado con (opcional)", "Related to (optional)")}<input value={link} onChange={(e) => setLink(e.target.value)} list="dy-voice-links" maxLength={160} placeholder={t("Una Necesidad, un cliente o un texto corto", "A Need, a customer or a short text")} /><datalist id="dy-voice-links">{(ans?.links ?? []).map((l) => <option key={l} value={l} />)}</datalist></label>
        </>
      )}

      <div className="wk-row">
        <label>{t("Tiempo real", "Real time")}<input value={worked} onChange={(e) => setWorked(e.target.value)} maxLength={40} placeholder={t("Ej.: 1 h 15, 45 min o 1:15", "E.g. 1 h 15, 45 min or 1:15")} /></label>
        <label>{t("Lo que se logró", "What was achieved")}<input value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={300} /></label>
      </div>
      <label>{t("Pendiente (opcional)", "Still missing (optional)")}<input value={pend} onChange={(e) => setPend(e.target.value)} maxLength={200} /></label>

      <fieldset className="dy-res">
        <legend>{t("¿Qué cambió?", "What changed?")}</legend>
        {RESULTS.map((r) => (
          <label key={r} className="dy-chip" data-on={result === r || undefined}>
            <input type="radio" name="vresult" value={r} checked={result === r} onChange={() => setResult(r)} onClick={() => { if (result === r) setResult(""); }} />
            {es ? RESULT[r].name.es : RESULT[r].name.en}
          </label>
        ))}
      </fieldset>
      {!R && <p className="src">{t("Sin elegir qué cambió, se guarda como avance y el bloque sigue abierto.", "Without choosing what changed, it is saved as progress and the block stays open.")}</p>}
      {R && R.closes && (
        <div className="wk-row dy-next">
          <label>{es ? R.ask.es : R.ask.en}<input value={next} onChange={(e) => setNext(e.target.value)} maxLength={200} /></label>
          <label>{result === "WAITING" ? t("Hasta el", "Until") : t("Para el", "On")}<input type="date" value={nextOn} onChange={(e) => setNextOn(e.target.value)} /></label>
        </div>
      )}
      {R && !R.closes && (
        <div className="wk-row">
          <label>{t("Pasa al día", "Moves to")}<input type="date" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} required /></label>
          <label>{t("Hora (opcional)", "Hour (optional)")}<input type="time" step={900} value={moveTime} onChange={(e) => setMoveTime(e.target.value)} /></label>
        </div>
      )}

      <div className="wk-dlg-a">
        {R
          ? <><button type="submit" disabled={pending || (unplanned && !title.trim())}>{R.closes ? t("Confirmar y cerrar el bloque", "Confirm and close the block") : t("Confirmar y reprogramar", "Confirm and reschedule")}</button>
              <button type="button" className="secondary" disabled={pending || (unplanned && !title.trim())} onClick={() => save(false)}>{t("Guardar solo el avance", "Save the progress only")}</button></>
          : <button type="submit" disabled={pending || (unplanned && !title.trim())}>{t("Guardar el avance", "Save the progress")}</button>}
        <button type="button" className="link small" onClick={() => setPhase("say")}>{t("Volver a dictar", "Dictate again")}</button>
        <button type="button" className="secondary" onClick={onCancel}>{t("Cancelar", "Cancel")}</button>
      </div>
    </form>
  );
}
