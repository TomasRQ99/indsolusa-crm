// Reading a photo of a piece from the browser, shared by «Buscar por foto» (PhotoSearch) and «Llenar desde una foto»
// (HuntPhotoFill). With the AI on, the photo goes to /localizar/foto and Claude reads it. With the AI off or
// without a valid key, the browser reads the printed text itself with Tesseract (open source, no
// cost, the photo never leaves the computer; decision 2026-11-10). The photo is not stored anywhere.
import { queryFromText, readingFromText } from "@/lib/nameplate-text";
import type { PhotoReading } from "@/lib/part-vision";

const MAX_SIDE = 1568; // larger images cost more and don't read better
const OCR_SRC = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
type Tess = { recognize: (img: Blob, lang: string, opts?: { logger?: (m: { status: string; progress: number }) => void }) => Promise<{ data: { text: string } }> };
let tessLoad: Promise<Tess> | null = null;
function loadTesseract(): Promise<Tess> {
  const w = window as unknown as { Tesseract?: Tess };
  if (w.Tesseract) return Promise.resolve(w.Tesseract);
  tessLoad ??= new Promise<Tess>((res, rej) => {
    const s = document.createElement("script");
    s.src = OCR_SRC;
    s.async = true;
    s.onload = () => (w.Tesseract ? res(w.Tesseract) : rej(new Error("no Tesseract")));
    s.onerror = () => { tessLoad = null; rej(new Error("load")); };
    document.head.appendChild(s);
  });
  return tessLoad;
}

/** Shrinks the photo in the browser (faster upload, lower AI cost) and returns a JPEG. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? file), "image/jpeg", 0.88));
}

export type PhotoResult = { reading: PhotoReading & { via: "AI" | "OCR" }; query: string } | { error: string };

/** Free reading in the browser: only printed text. `onProgress` gets 0–100 while it reads. */
export async function readPhotoFree(blob: Blob, onProgress?: (pct: number) => void): Promise<PhotoResult> {
  let tess: Tess;
  try { tess = await loadTesseract(); } catch { return { error: "OCR_LOAD" }; }
  try {
    const out = await tess.recognize(blob, "eng", { logger: (m) => { if (m.status === "recognizing text") onProgress?.(Math.round(m.progress * 100)); } });
    const reading = readingFromText(out.data.text ?? "");
    return { reading, query: queryFromText(reading) };
  } catch { return { error: "OCR" }; }
}

/** Reads a (shrunk) photo: with the AI unless `free`; falls back to the free reader when the AI is off. */
export async function readPhoto(blob: Blob, free: boolean, onProgress?: (pct: number) => void): Promise<PhotoResult> {
  if (free) return readPhotoFree(blob, onProgress);
  try {
    const fd = new FormData();
    fd.append("file", blob, "foto.jpg");
    const r = await fetch("/localizar/foto", { method: "POST", body: fd });
    const j = await r.json().catch(() => ({ error: "API" }));
    // The AI lost its key mid-month: fall back to the free reader instead of failing.
    if (j.error === "OFF" || j.error === "AUTH") return readPhotoFree(blob, onProgress);
    if (!r.ok || j.error) return { error: j.error ?? "API" };
    return { reading: { ...j.reading, via: "AI" }, query: j.query ?? "" };
  } catch { return { error: "API" }; }
}

type T = (es: string, en: string) => string;
export const photoErrorText = (code: string, t: T) =>
  ({
    TOO_BIG: t("La foto es demasiado grande.", "The photo is too large."),
    TYPE: t("Usa una foto JPG, PNG o WEBP.", "Use a JPG, PNG or WEBP photo."),
    REFUSED: t("La IA no quiso analizar esta imagen. Prueba con otra foto.", "The AI declined to analyze this image. Try another photo."),
    BAD_OUTPUT: t("No pude leer la respuesta de la IA. Intenta otra vez.", "I couldn't read the AI's answer. Try again."),
    RATE: t("La IA está ocupada. Intenta en un minuto.", "The AI is busy. Try again in a minute."),
    AUTH: t("La clave de IA no es válida. Avísale al administrador.", "The AI key isn't valid. Tell the admin."),
    OCR_LOAD: t("No se pudo cargar el lector de texto. Revisa tu conexión a internet e intenta otra vez.", "Couldn't load the text reader. Check your internet connection and try again."),
    OCR: t("No se pudo leer el texto de la foto. Intenta otra vez.", "Couldn't read the text in the photo. Try again."),
  })[code] ?? t("No se pudo analizar la foto. Intenta otra vez.", "Couldn't analyze the photo. Try again.");
