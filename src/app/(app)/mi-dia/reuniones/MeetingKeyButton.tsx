"use client";

import { useActionState, useState } from "react";
import { createAgentKey } from "./actions";

/** Shows the assistant's new key once, with a copy button. Afterwards only its last 4 characters are shown. */
export function MeetingKeyButton({ es, has }: { es: boolean; has: boolean }) {
  const t = (a: string, b: string) => (es ? a : b);
  const [state, action, pending] = useActionState(createAgentKey, null);
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack" style={{ gap: 8 }}>
      {!state && (
        <form action={action} data-confirm={has ? t("La clave actual dejará de funcionar: el asistente no entrará a ninguna reunión hasta que pegues la nueva en su computador. ¿Crear una nueva?", "The current key stops working: the assistant will not join any meeting until you paste the new one on its computer. Create a new one?") : undefined}>
          <button type="submit" disabled={pending}>{pending ? t("Creando…", "Creating…") : has ? t("Crear una clave nueva", "Create a new key") : t("Crear la clave del asistente", "Create the assistant's key")}</button>
        </form>
      )}
      {state && (
        <div className="card" style={{ margin: 0, borderColor: "var(--attn)" }}>
          <b className="small">{t("Copia esta clave ahora: no se volverá a mostrar.", "Copy this key now: it won't be shown again.")}</b>
          <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: "wrap" }}>
            <code className="mono" style={{ wordBreak: "break-all", flex: 1, minWidth: 0 }}>{state.key}</code>
            <button type="button" className="secondary sm" onClick={() => { navigator.clipboard?.writeText(state.key).then(() => setCopied(true)).catch(() => null); }}>{copied ? t("Copiada", "Copied") : t("Copiar", "Copy")}</button>
          </div>
          <span className="src">{t("Pégala en la ventana «Conectar con SOLU» del computador del asistente (pasos abajo). No la pegues en chats ni correos.", "Paste it in the “Conectar con SOLU” window on the assistant's computer (steps below). Don't paste it in chats or emails.")}</span>
        </div>
      )}
    </div>
  );
}
