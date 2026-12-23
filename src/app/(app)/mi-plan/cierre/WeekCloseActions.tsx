"use client";

import { useEffect, useState, useTransition } from "react";
import { closeWeek, protectBlocks, type Done } from "../actions";
import { CloseAsk, type AskSave } from "../../mi-dia/CloseAsk";
import type { Family } from "@/lib/week-rules";

// The two buttons of «Cierre de la semana»: «Proteger 2 bloques» on an opportunity, and the closing question.

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(null), 9000); return () => clearTimeout(id); }, [msg]);
  const node = <div className="wk-toast" role="status" aria-live="polite" data-ok={msg ? (msg.ok ? "1" : "0") : undefined}>{msg?.text}</div>;
  return { setMsg, node };
}
export const failed = (es: boolean) => ({ text: es ? "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo." : "It could not be saved. Check your connection and try again.", ok: false });

export function ProtectButton({ es, family, activity, w, already }: { es: boolean; family: Family; activity: string | null; w: string; already: boolean }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(already);
  const toast = useToast();
  const go = () => start(async () => {
    try {
      const r: Done = await protectBlocks(family, activity, w);
      toast.setMsg({ text: r.msg + (r.cal ? (es ? " Tu Outlook no se pudo actualizar; quedó guardado en SOLU." : " Your Outlook could not be updated; it is saved in SOLU.") : ""), ok: r.ok });
      if (r.ok) setDone(true);
    } catch { toast.setMsg(failed(es)); }
  });
  return (
    <>
      {done
        ? <>{already && <span className="src">{es ? "Ya protegido para la próxima semana." : "Already protected for next week."}</span>}<a className="btn sm secondary" href={`/mi-plan?w=${w}`}>{es ? "Ver en Mi semana" : "See in My week"}</a></>
        : <button type="button" className="sm" disabled={pending} onClick={go}>{es ? "Proteger 2 bloques de 1 hora" : "Protect 2 one-hour blocks"}</button>}
      {toast.node}
    </>
  );
}

export function WeekAsk({ es, w, closed, figures }: { es: boolean; w: string; closed: { at: string; note: string | null; via: string | null } | null; figures: Record<string, number> }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const save = (v: AskSave) => new Promise<boolean>((resolve) => {
    start(async () => {
      try {
        const r = await closeWeek(w, { ...v, figures });
        toast.setMsg({ text: r.msg, ok: r.ok });
        resolve(r.ok);
      } catch { toast.setMsg(failed(es)); resolve(false); }
    });
  });
  return (
    <>
      <CloseAsk es={es} kind="week" closed={closed} pending={pending} save={save} />
      {toast.node}
    </>
  );
}
