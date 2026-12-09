"use client";

import { useEffect, useRef, useState } from "react";
import { photoErrorText, readPhoto, shrinkPhoto } from "@/lib/photo-read-client";
import type { PhotoReading } from "@/lib/part-vision";

// «Llenar desde una foto» (owner, 2026-12-09: "look for a piece using an image, mostly so the info in the image is
// taken as parameters for the search"). Inside the internet-search form: the person gives a photo of the piece or
// its nameplate, SOLU reads it and writes what it read in the form's own fields (piece, brand, details). Nothing is
// searched yet: the person compares with the photo, corrects, and then clicks «Buscar en internet».
// The photo is not stored.

type Read = PhotoReading & { via: "AI" | "OCR" };
const SRC_ES: Record<PhotoReading["source"], string> = { NAMEPLATE: "leído de la placa", MARKINGS: "leído de las marcas de la pieza", APPEARANCE: "reconocida solo por su forma: no había texto legible", UNCLEAR: "la foto no se pudo leer bien" };
const SRC_EN: Record<PhotoReading["source"], string> = { NAMEPLATE: "read from the nameplate", MARKINGS: "read from the markings on the piece", APPEARANCE: "recognized by its shape only: there was no legible text", UNCLEAR: "the photo could not be read well" };

export function HuntPhotoFill({ lang }: { lang: "ES" | "EN" }) {
  const es = lang !== "EN";
  const t = (a: string, b: string) => (es ? a : b);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [read, setRead] = useState<{ r: Read; filled: string[] } | null>(null);

  /** Writes the reading in the fields of the form this button lives in. Returns the names of what it filled. */
  function fill(r: Read): string[] {
    const form = box.current?.closest("form");
    if (!form) return [];
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
    const filled: string[] = [];
    const typeName = r.partType && r.partType !== "no identificado" ? (es ? r.partType : r.partTypeEn || r.partType) : "";
    // The piece: the most specific number read; without a number, what it is (brand + model + kind).
    const q = field("q");
    const piece = r.partNumbers[0] ?? [r.brand, r.model, typeName].filter(Boolean).join(" ").trim();
    if (q && q.type !== "hidden" && piece.length >= 3) { q.value = piece.slice(0, 200); filled.push(t("Pieza que buscas", "Piece you are looking for")); }
    const brand = field("brand");
    if (brand && r.brand) { brand.value = r.brand.slice(0, 80); filled.push(t("Marca", "Brand")); }
    // Details: what it is, the model, the ratings on the plate, and the other numbers read. Added to what was there.
    const details = field("details");
    // Other numbers on the plate, without the ones that are only a rating or the model read again.
    const known = [r.model ?? "", ...r.specs].join(" ").toLowerCase();
    const others = r.partNumbers.slice(1, 4).filter((x) => !known.includes(x.toLowerCase()));
    const extra = [r.partNumbers.length ? typeName : "", r.partNumbers.length ? r.model : "", ...r.specs, others.length ? t(`otros números en la placa: ${others.join(", ")}`, `other numbers on the plate: ${others.join(", ")}`) : ""].filter(Boolean) as string[];
    if (details && extra.length) {
      const had = details.value.trim();
      const add = extra.filter((x) => !had.toLowerCase().includes(x.toLowerCase())).join(", ");
      if (add) { details.value = (had ? `${had}, ${add}` : add).slice(0, 600); filled.push(t("Datos que ayuden", "Details that help")); }
    }
    return filled;
  }

  async function run(file: File) {
    if (busy) return;
    if (!file.type.startsWith("image/")) { setMsg(photoErrorText("TYPE", t)); return; }
    setBusy(true); setProgress(null); setMsg(null); setRead(null);
    try {
      const blob = await shrinkPhoto(file);
      setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
      const out = await readPhoto(blob, false, setProgress);
      if ("error" in out) { setMsg(photoErrorText(out.error, t)); return; }
      setRead({ r: out.reading, filled: fill(out.reading) });
    } catch { setMsg(photoErrorText("API", t)); } finally { setBusy(false); }
  }

  // Paste a screenshot (for example from WhatsApp Web) while the cursor is in this form.
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form) return;
    const onPaste = (e: Event) => {
      const f = [...((e as ClipboardEvent).clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); run(f); }
    };
    form.addEventListener("paste", onPaste);
    return () => form.removeEventListener("paste", onPaste);
  });

  const r = read?.r;
  return (
    <div ref={box} className="wide hunt-photo" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) run(f); }}>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) run(f); e.target.value = ""; }} />
      <div className="hunt-photo-row">
        <button type="button" className="secondary" onClick={() => input.current?.click()} disabled={busy} aria-busy={busy}>
          {busy ? (progress == null ? t("Leyendo la foto…", "Reading the photo…") : t(`Leyendo el texto de la placa… ${progress}%`, `Reading the nameplate text… ${progress}%`)) : read ? t("Leer otra foto", "Read another photo") : t("Llenar desde una foto", "Fill in from a photo")}
        </button>
        <span className="src">{t("¿Tienes una foto de la pieza o de su placa? SOLU lee el número de parte, la marca y los datos, y los escribe aquí abajo para que los revises antes de buscar. También puedes arrastrarla aquí o pegarla (Ctrl+V).", "Do you have a photo of the piece or its nameplate? SOLU reads the part number, the brand and the ratings, and writes them below for you to review before searching. You can also drag it here or paste it (Ctrl+V).")}</span>
      </div>
      {msg && <p className="note attn" role="alert">{msg}</p>}
      {r && (
        <div className="hunt-photo-read" role="status">
          {preview && <img src={preview} alt={t("La foto que se leyó", "The photo that was read")} />}
          <div>
            <b>{t("Lo que SOLU leyó en la foto", "What SOLU read in the photo")}</b>
            <dl>
              <dt>{t("Número(s)", "Number(s)")}</dt><dd className="mono">{r.partNumbers.length ? r.partNumbers.join(" · ") : <span className="src">{t("ninguno legible", "none legible")}</span>}</dd>
              <dt>{t("Marca", "Brand")}</dt><dd>{r.brand ?? "—"}{r.model ? ` · ${r.model}` : ""}</dd>
              {(r.partType || r.partTypeEn) && <><dt>{t("Qué es", "What it is")}</dt><dd>{es ? r.partType : r.partTypeEn || r.partType}</dd></>}
              {r.specs.length > 0 && <><dt>{t("Datos", "Ratings")}</dt><dd>{r.specs.join(" · ")}</dd></>}
            </dl>
            <p className="src">{(es ? SRC_ES : SRC_EN)[r.source]}{r.note && (r.via !== "OCR" || r.source === "UNCLEAR") ? ` · ${r.note}` : ""}</p>
            {read!.filled.length > 0
              ? <p className="hunt-photo-ok">{t(`SOLU llenó: ${read!.filled.map((x) => `«${x}»`).join(", ")}. Todavía no se ha buscado nada.`, `SOLU filled in: ${read!.filled.map((x) => `“${x}”`).join(", ")}. Nothing has been searched yet.`)}</p>
              : <p className="note attn">{t("No se leyó nada que sirva para buscar. Prueba con una foto de la placa, de frente y con buena luz, o escribe la pieza a mano.", "Nothing useful for a search could be read. Try a photo of the nameplate, straight on and well lit, or type the piece by hand.")}</p>}
            <p className="src">{r.via === "OCR"
              ? t("Leído gratis en tu navegador, sin IA: solo lee texto impreso. Compara cada dígito con la foto antes de buscar (0/O, 1/I, 8/B se confunden) y corrige lo que haga falta.", "Read for free in your browser, without AI: it only reads printed text. Compare every digit with the photo before searching (0/O, 1/I, 8/B get confused) and correct what is needed.")
              : t("Compara cada dígito con la foto antes de buscar: la IA puede confundirlos. Corrige lo que haga falta y luego haz clic en «Buscar en internet». La foto no se guarda.", "Compare every digit with the photo before searching: the AI can misread them. Correct what is needed and then click “Search the internet”. The photo is not stored.")}</p>
          </div>
        </div>
      )}
    </div>
  );
}
