"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { photoErrorText, readPhoto, shrinkPhoto } from "@/lib/photo-read-client";

type State = "ON" | "OFF";
// The reading itself (AI, or the free in-browser text reader when the AI is off) lives in photo-read-client.ts.

export function PhotoSearch({ lang, state }: { lang: "ES" | "EN"; state: State }) {
  const t = (es: string, en: string) => (lang === "EN" ? en : es);
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const free = state !== "ON";

  const errText = (code: string) => photoErrorText(code, t);

  function show(reading: unknown, query: string) {
    const r = encodeURIComponent(JSON.stringify(reading));
    router.push(`/localizar?${query ? `q=${encodeURIComponent(query)}&` : ""}foto=${r}`);
  }

  async function run(file: File) {
    if (busy) return;
    setBusy(true);
    setProgress(null);
    setMsg(null);
    try {
      const blob = await shrinkPhoto(file);
      setPreview(URL.createObjectURL(blob));
      const out = await readPhoto(blob, free, setProgress);
      if ("error" in out) { setMsg(errText(out.error)); return; }
      show(out.reading, out.query);
    } catch {
      setMsg(errText("API"));
    } finally {
      setBusy(false);
    }
  }

  // Paste a screenshot (e.g. from WhatsApp Web) anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); run(f); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const busyText = free
    ? progress == null ? t("Preparando el lector de texto…", "Preparing the text reader…") : t(`Leyendo el texto de la placa… ${progress}%`, `Reading the nameplate text… ${progress}%`)
    : t("Analizando la foto…", "Analyzing the photo…");
  const hint = free
    ? t("Foto de la placa, de frente y con buena luz. Se lee gratis en tu navegador (la foto no sale de tu equipo): lee números, marca y datos impresos; no reconoce la pieza por su forma. También puedes arrastrarla o pegarla (Ctrl+V).", "Photo of the nameplate, straight on and well lit. It's read for free in your browser (the photo stays on your device): it reads printed numbers, brand and ratings; it can't recognize a part by its shape. You can also drag it here or paste it (Ctrl+V).")
    : t("Foto de la placa o de la pieza. También puedes arrastrarla o pegarla (Ctrl+V).", "Photo of the nameplate or the part. You can also drag it here or paste it (Ctrl+V).");

  return (
    <div className="loc-photo" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) run(f); }}>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) run(f); e.target.value = ""; }} />
      <button type="button" className="secondary" onClick={() => input.current?.click()} disabled={busy} aria-busy={busy}>
        {busy ? busyText : free ? t("Leer placa desde foto", "Read nameplate from photo") : t("Buscar por foto", "Search by photo")}
      </button>
      <span className="src">{hint}</span>
      {preview && busy && <img src={preview} alt="" className="loc-photo-prev" />}
      {msg && <p className="note attn" role="alert">{msg}</p>}
    </div>
  );
}
