// MI DÍA → Reuniones (owner, 2026-12-21). Pure rules, no database: what counts as a Teams invitation, how a
// meeting's state reads, who may open what, and how everything the assistant sends back is cleaned before it is
// stored or shown. The assistant is a program outside SOLU; nothing it sends is trusted as it arrives.

import { cleanScore, type MeetingScore } from "./meeting-score";

export const MEETING_STATUS = {
  WAITING: { es: "Agendada", en: "Scheduled", tone: "wait" },
  CLAIMED: { es: "El asistente la tiene", en: "The assistant has it", tone: "wait" },
  LOBBY: { es: "En la sala de espera", en: "In the waiting room", tone: "attn" },
  WRITING: { es: "Tomando notas", en: "Taking notes", tone: "ok" },
  WRITING_UP: { es: "Escribiendo el informe", en: "Writing the report", tone: "wait" },
  DONE: { es: "Lista", en: "Ready", tone: "ok" },
  PROBLEM: { es: "No se pudo", en: "It could not be done", tone: "risk" },
  CANCELLED: { es: "Cancelada", en: "Cancelled", tone: "wait" },
  MISSED: { es: "No se tomó", en: "Not taken", tone: "risk" },
} as const;
export type MeetingStatus = keyof typeof MEETING_STATUS;
export const isMeetingStatus = (s: string): s is MeetingStatus => s in MEETING_STATUS;

/** States the assistant may report, and from which state. A finished or cancelled meeting never moves again. */
export const AGENT_MAY_SET: Record<string, MeetingStatus[]> = {
  WAITING: ["CLAIMED", "LOBBY", "WRITING", "PROBLEM"],
  CLAIMED: ["LOBBY", "WRITING", "PROBLEM", "WRITING_UP"],
  LOBBY: ["WRITING", "PROBLEM", "WRITING_UP"],
  WRITING: ["WRITING_UP", "PROBLEM", "LOBBY"],
  WRITING_UP: ["PROBLEM"],
};

/** The assistant is taken as connected when it asked for work this recently (it asks every minute or so). */
export const AGENT_FRESH_MS = 12 * 60_000;
/** A meeting nobody picked up this long after its start is shown as not taken. */
export const MISSED_AFTER_MS = 2 * 60 * 60_000;
/** The assistant is handed meetings that start within this window. */
export const HANDOVER_AHEAD_MS = 24 * 60 * 60_000;

const TEAMS_HOSTS = /^(teams\.microsoft\.com|teams\.live\.com|teams\.cloud\.microsoft)$/i;

/** Finds the Teams link inside whatever the person pasted (the link alone, or the whole invitation).
 *  Returns the link and a short form that is safe to show: the link itself carries the meeting's passcode. */
export function readInvitation(text: string): { link: string; hint: string } | null {
  const found = String(text ?? "").match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  for (let raw of found) {
    raw = raw.replace(/[.,;]+$/, "");
    let u: URL;
    try { u = new URL(raw); } catch { continue; }
    // Outlook wraps links: take the real one out.
    if (/\.safelinks\.protection\.outlook\.com$/i.test(u.hostname) && u.searchParams.get("url")) { try { u = new URL(u.searchParams.get("url")!); } catch { continue; } }
    if (u.protocol !== "https:" || !TEAMS_HOSTS.test(u.hostname)) continue;
    if (!/\/(meet|l\/meetup-join|meetup-join)\b/i.test(u.pathname)) continue;
    const id = (u.pathname.match(/\/meet\/(\d{6,})/)?.[1] ?? "").slice(-4);
    return { link: u.href.slice(0, 1200), hint: `${u.hostname}${id ? ` · …${id}` : ""}` };
  }
  return null;
}

/** The name the assistant wears in the meeting: it always says that it takes notes, and for whom. */
export const ASSISTANT_NAME_MAX = 50; // the note taker refuses a longer name
export const assistantName = (ownerName: string, lang: string) => {
  const lead = lang === "en" ? "Notetaker for " : "Asistente de notas de ";
  const words = ownerName.replace(/[^\p{L}\p{M} .'-]/gu, "").replace(/\s+/g, " ").trim().split(" ");
  // Whole words only: a long name loses its last words, never half of one.
  let who = "";
  for (const w of words) { if ((lead + who + (who ? " " : "") + w).length > ASSISTANT_NAME_MAX) break; who += (who ? " " : "") + w; }
  // …and never ends on a loose "de los".
  who = who.replace(/( (de|del|la|las|los|y|da|do|dos|van|von))+$/i, "");
  return (lead + (who || words[0] || "").slice(0, ASSISTANT_NAME_MAX - lead.length)).trim();
};

export type Viewer = { id: string; role: string };
/** Direction sees every meeting; everybody else, their own. */
export const seesAllMeetings = (u: Viewer) => u.role === "GERENCIA" || u.role === "DIRECTOR_COMERCIAL";
export const mayOpenMeeting = (u: Viewer, m: { ownerId: string }) => m.ownerId === u.id || seesAllMeetings(u);
/** The feedback on how a person talks is personal: only that person reads it. */
export const mayReadFeedback = (u: Viewer, m: { ownerId: string }) => m.ownerId === u.id;
export const mayChangeMeeting = (u: Viewer, m: { ownerId: string }) => m.ownerId === u.id || u.role === "GERENCIA";

/** What the list shows: a meeting still waiting long after its start was never taken. */
export function shownStatus(m: { status: string; startsAt: Date }, now: Date): MeetingStatus {
  if ((m.status === "WAITING" || m.status === "CLAIMED") && now.getTime() - m.startsAt.getTime() > MISSED_AFTER_MS) return "MISSED";
  return isMeetingStatus(m.status) ? m.status : "PROBLEM";
}
export const isOpenStatus = (s: string) => s === "WAITING" || s === "CLAIMED" || s === "LOBBY" || s === "WRITING" || s === "WRITING_UP";

// ---------- cleaning what the assistant sends ----------

const TAGS = new Set(["h1", "h2", "h3", "p", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "strong", "b", "em", "i", "br", "div", "span"]);
const CLASSES = new Set(["meta", "box", "warn", "num"]);
const escText = (s: string) => s.replace(/&(?!(?:[a-z]+|#\d+|#x[0-9a-f]+);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Keeps only plain structure: a short list of tags, the four house classes, no attributes, no links, no pictures,
 *  no scripts. Whatever is not on the list is shown as text or dropped. */
export function cleanHtml(html: unknown, max = 300_000): string {
  const src = String(html ?? "").slice(0, max).replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|iframe|object|embed|svg|math|template)\b[\s\S]*?<\/\1\s*>/gi, "");
  let out = "";
  let last = 0;
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^<>]*)>/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    out += escText(src.slice(last, m.index));
    last = m.index + m[0].length;
    const tag = m[1].toLowerCase();
    if (!TAGS.has(tag)) continue;
    if (m[0][1] === "/") { if (tag !== "br") out += `</${tag}>`; continue; }
    const cls = (m[2].match(/\bclass\s*=\s*"([^"]*)"/i)?.[1] ?? m[2].match(/\bclass\s*=\s*'([^']*)'/i)?.[1] ?? "").split(/\s+/).filter((c) => CLASSES.has(c));
    out += tag === "br" ? "<br>" : `<${tag}${cls.length ? ` class="${cls.join(" ")}"` : ""}>`;
  }
  return out + escText(src.slice(last));
}

const str = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\s+\n/g, "\n").trim().slice(0, max);
const list = <T>(v: unknown, max: number, each: (x: Record<string, unknown>) => T | null): T[] =>
  (Array.isArray(v) ? v : []).slice(0, max).map((x) => (x && typeof x === "object" ? each(x as Record<string, unknown>) : null)).filter((x): x is T => x !== null);
const lines = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v : []).slice(0, max).map((x) => str(x, len)).filter(Boolean);
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(String(v) as T) ? (String(v) as T) : fallback);

export const PAIN_STRENGTH = { FUERTE: { es: "Fuerte", en: "Strong", tone: "risk" }, MEDIO: { es: "Medio", en: "Medium", tone: "attn" }, POR_CONFIRMAR: { es: "Por confirmar", en: "To confirm", tone: "wait" } } as const;
export const SIDE = { NOSOTROS: { es: "Nosotros", en: "Us" }, USTEDES: { es: "El cliente", en: "The customer" }, JUNTOS: { es: "Juntos", en: "Together" } } as const;

export type Pain = { nombre: string; fuerza: keyof typeof PAIN_STRENGTH; cita: string; quien: string; minuto: string; costo: string; pregunta: string };
export type Commitment = { accion: string; responsable: string; lado: keyof typeof SIDE; fecha: string };
export type ScreenNote = { n: number; hora: string; quien: string; titulo: string; descripcion: string };
export type FollowUp = { asunto: string; antes: string; despues: string; para: string[]; cc: string[] };
/** The document for the customer: a short deck. Every text in it can be read by the customer. */
export type ClientDoc = {
  antetitulo: string;
  titulo: string;
  cliente: string;
  entendimos: { titulo: string; puntos: { etiqueta: string; valor: string; texto: string }[] };
  retos: { titulo: string; texto: string }[];
  apoyo: { titulo: string; texto: string }[];
  ganan: { titulo: string; texto: string }[];
  plan: { paso: string; texto: string; quien: keyof typeof SIDE; cuando: string }[];
  notas: string[];
  cierre: string;
};
export type MeetingResult = { verificar: string[]; correo: FollowUp | null; dolores: Pain[]; compromisos: Commitment[]; pantallas: ScreenNote[]; cliente: ClientDoc | null; calificacion: MeetingScore | null };

const pair = (max: number, a = 90, b = 320) => (v: unknown) => list(v, max, (x) => { const titulo = str(x.titulo, a), texto = str(x.texto, b); return titulo || texto ? { titulo, texto } : null; });

export function cleanClientDoc(v: unknown): ClientDoc | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  const e = (d.entendimos && typeof d.entendimos === "object" ? d.entendimos : {}) as Record<string, unknown>;
  const doc: ClientDoc = {
    antetitulo: str(d.antetitulo, 80),
    titulo: str(d.titulo, 110),
    cliente: str(d.cliente, 90),
    entendimos: { titulo: str(e.titulo, 110), puntos: list(e.puntos, 4, (x) => { const etiqueta = str(x.etiqueta, 60), valor = str(x.valor, 24), texto = str(x.texto, 180); return etiqueta || texto ? { etiqueta, valor, texto } : null; }) },
    retos: pair(4)(d.retos),
    apoyo: pair(4)(d.apoyo),
    ganan: pair(3, 70, 200)(d.ganan),
    plan: list(d.plan, 6, (x) => { const paso = str(x.paso, 70); return paso ? { paso, texto: str(x.texto, 200), quien: pick(x.quien, ["NOSOTROS", "USTEDES", "JUNTOS"] as const, "NOSOTROS"), cuando: str(x.cuando, 40) } : null; }),
    notas: lines(d.notas, 5, 220),
    cierre: str(d.cierre, 260),
  };
  return doc.titulo ? doc : null;
}

const mail = (v: unknown) => lines(v, 12, 160).filter((a) => /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(a));

/** The structured part of the assistant's answer, cut down to the known shape and sizes. */
export function cleanResult(v: unknown): MeetingResult {
  const d = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const c = (d.correo && typeof d.correo === "object" ? d.correo : null) as Record<string, unknown> | null;
  return {
    verificar: lines(d.verificar, 30, 500),
    correo: c && (str(c.asunto, 200) || str(c.antes, 1500)) ? { asunto: str(c.asunto, 200), antes: str(c.antes, 1500), despues: str(c.despues, 1500), para: mail(c.para), cc: mail(c.cc) } : null,
    dolores: list(d.dolores, 12, (x) => { const nombre = str(x.nombre, 140); return nombre ? { nombre, fuerza: pick(x.fuerza, ["FUERTE", "MEDIO", "POR_CONFIRMAR"] as const, "POR_CONFIRMAR"), cita: str(x.cita, 400), quien: str(x.quien, 90), minuto: str(x.minuto, 12), costo: str(x.costo, 260), pregunta: str(x.pregunta, 260) } : null; }),
    compromisos: list(d.compromisos, 20, (x) => { const accion = str(x.accion, 260); return accion ? { accion, responsable: str(x.responsable, 120), lado: pick(x.lado, ["NOSOTROS", "USTEDES", "JUNTOS"] as const, "NOSOTROS"), fecha: str(x.fecha, 60) } : null; }),
    pantallas: list(d.pantallas, 60, (x) => { const n = Math.round(Number(x.n)); return Number.isFinite(n) && n > 0 && n < 1000 ? { n, hora: str(x.hora, 10), quien: str(x.quien, 90), titulo: str(x.titulo, 140), descripcion: str(x.descripcion, 600) } : null; }),
    cliente: cleanClientDoc(d.cliente),
    calificacion: cleanScore(d.calificacion),
  };
}

/** Words that must never reach a customer document: our margin, our costs, our scoring. */
export const CLIENT_DOC_MARKERS = /eságara|esagara|margen|margin|markup|costo del proveedor|supplier cost|nuestro costo|our cost|scoring|documento interno|internal document/i;

/** Every text of the customer document in one string, to look for what must not be there. */
export function clientDocText(d: ClientDoc): string {
  return [d.antetitulo, d.titulo, d.cliente, d.entendimos.titulo, ...d.entendimos.puntos.flatMap((p) => [p.etiqueta, p.valor, p.texto]), ...[...d.retos, ...d.apoyo, ...d.ganan].flatMap((p) => [p.titulo, p.texto]), ...d.plan.flatMap((p) => [p.paso, p.texto, p.cuando]), ...d.notas, d.cierre].join("\n");
}
/** Returns the word that stops the document, or null when it can go out. */
export function clientDocLeak(d: ClientDoc, privateNames: string[] = []): string | null {
  const text = clientDocText(d);
  const m = text.match(CLIENT_DOC_MARKERS);
  if (m) return m[0];
  const low = text.toLowerCase();
  return privateNames.filter((n) => n.trim().length >= 5).find((n) => low.includes(n.trim().toLowerCase())) ?? null;
}

/** A JPEG, by its first bytes: the only kind of picture the assistant may send. */
export const isJpeg = (b: Uint8Array) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const SCREEN_MAX_BYTES = 600_000;
export const SCREEN_MAX_COUNT = 40;
export const TRANSCRIPT_MAX = 600_000;

// ---------- time: the team works on Colombia time (UTC−5, no summer time) ----------

const BOGOTA_OFFSET_H = 5;
/** "2026-12-22" + "14:30" typed as Colombia time → the instant. Null when it is not a real day and time. */
export function bogotaToUtc(day: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim()), h = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!d || !h || +h[1] > 23 || +h[2] > 59) return null;
  const at = new Date(Date.UTC(+d[1], +d[2] - 1, +d[3], +h[1] + BOGOTA_OFFSET_H, +h[2]));
  const back = new Date(at.getTime() - BOGOTA_OFFSET_H * 3_600_000);
  return back.getUTCFullYear() === +d[1] && back.getUTCMonth() === +d[2] - 1 && back.getUTCDate() === +d[3] ? at : null;
}
/** The day and the hour of an instant, as Colombia reads them, for date and time boxes. */
export function bogotaInputs(at: Date) {
  const iso = new Date(at.getTime() - BOGOTA_OFFSET_H * 3_600_000).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}
/** "lun, 22 dic, 2:30 p. m." in Colombia time. */
export function whenLabel(at: Date, es: boolean) {
  return new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" }).format(at);
}
export function minutesLabel(from: Date | null, to: Date | null, es: boolean) {
  if (!from || !to || to.getTime() <= from.getTime()) return "";
  const m = Math.round((to.getTime() - from.getTime()) / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} ${es ? "min" : "min"}`;
}
/** The customer document's fields as a form sends them (retos.0.titulo …) → the document. */
export function clientDocFromForm(get: (k: string) => string): ClientDoc | null {
  const rows = (name: string, n: number, keys: string[]) => Array.from({ length: n }, (_, i) => Object.fromEntries(keys.map((k) => [k, get(`${name}.${i}.${k}`)])));
  return cleanClientDoc({
    antetitulo: get("antetitulo"), titulo: get("titulo"), cliente: get("cliente"), cierre: get("cierre"),
    entendimos: { titulo: get("entendimos.titulo"), puntos: rows("puntos", 4, ["etiqueta", "valor", "texto"]) },
    retos: rows("retos", 4, ["titulo", "texto"]), apoyo: rows("apoyo", 4, ["titulo", "texto"]), ganan: rows("ganan", 3, ["titulo", "texto"]),
    plan: rows("plan", 6, ["paso", "texto", "quien", "cuando"]),
    notas: Array.from({ length: 5 }, (_, i) => get(`notas.${i}`)),
  });
}

/** What goes into the customer's history after a meeting: the summary, the pains and the commitments, in plain
 *  text. Never the score, the feedback or the transcript: the history is read by more people than the meeting. */
export function activityNotes(summaryHtml: string, r: Pick<MeetingResult, "dolores" | "compromisos">, max = 4000): string {
  const plain = summaryHtml.replace(/<\/(p|li|h1|h2|h3|tr|div)>/g, "\n").replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();
  const parts = [plain];
  if (r.dolores.length) parts.push("Dolores del cliente:\n" + r.dolores.map((p) => "- " + p.nombre + (p.costo && !/^no se pregunt/i.test(p.costo) ? " (" + p.costo + ")" : "")).join("\n"));
  if (r.compromisos.length) parts.push("Compromisos:\n" + r.compromisos.map((c) => "- " + c.accion + (c.responsable ? " · " + c.responsable : "") + (c.fecha ? " · " + c.fecha : "")).join("\n"));
  const all = parts.filter(Boolean).join("\n\n");
  return all.length > max ? all.slice(0, max - 1) + "…" : all;
}

/** Free mailboxes: nobody's company can be told from them. */
export const GENERIC_MAIL = /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|gmx|zoho|mail)\./i;
/** Our own companies' addresses: never a customer. */
export const OUR_MAIL = /(^|\.)(indsolusa\.com|industrysolutionsusa\.com|importsoluciones\.com)$/i;
export const mailDomain = (a: string) => (/@([a-z0-9.-]+\.[a-z]{2,})$/i.exec(a.trim())?.[1] ?? "").toLowerCase();
const isMail = (a: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(a);
/** The addresses of a meeting that are not ours. */
export function outsideMails(list: string[]): string[] {
  return [...new Set(list.map((a) => a.trim().toLowerCase()).filter(isMail))].filter((a) => !OUR_MAIL.test(mailDomain(a)));
}
/** The company part of an address, or "" for ours and for free mailboxes. */
export const companyDomain = (a: string) => { const d = mailDomain(a); return d && !GENERIC_MAIL.test(d) && !OUR_MAIL.test(d) ? d : ""; };
/** The bare domain of a website: "https://www.planta.com/es" → "planta.com". */
export const siteDomain = (w: string | null | undefined) => String(w ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[\/?#:]/)[0];
