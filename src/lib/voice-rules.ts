// MI DÍA, Part 3 «Voz» (owner's document «Mi Día & Mi Semana», sections 18-C, 19 and 20). The person says what
// happened ("Trabajé una hora y media con la propuesta de Colanta. Encontré fabricante directo. Falta freight. Mañana
// debo confirmar con proveedor.") and SOLU proposes the record: time, what changed, what is still missing and the next
// move. The person confirms. Pure rules, no database: they read what was said when the AI is off, paused or fails,
// and they clean whatever the AI proposes before it reaches the screen. Nothing is saved without the person's OK.
import { isResult, RESULT, WORKED_MAX_MIN, type Result } from "./day-rules";
import { ACTIVITIES, isFamily, type Family } from "./week-rules";

/** What SOLU proposes from what was said. `taskId` null = work that was not planned (a new block for today). */
export type Said = {
  taskId: string | null;
  /** for work that was not planned: what to call it, its family, its activity and what it is tied to */
  title: string; family: Family | null; activity: string | null; link: string;
  minutes: number | null;
  result: Result | null;
  /** what was achieved, and what is still missing */
  outcome: string; pending: string;
  next: string; nextOn: string | null;
  /** «Reprogramado»: the day (and hour) the block moves to */
  moveTo: string | null; moveTime: string | null;
};
export type SaidBlock = { id: string; title: string; account?: string | null; code?: string | null };

export const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const cap1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,;:.\-–—]+|[\s,;:.!?\-–—]+$/g, "").trim();

// ---------- Time said in a sentence (document §18-C): "estuve una hora y veinte en esta cotización" ----------

const WORDS: [string, number][] = [
  ["cuarenta y cinco", 45], ["forty five", 45], ["forty-five", 45], ["veinticinco", 25], ["twenty five", 25], ["twenty-five", 25],
  ["cincuenta", 50], ["cuarenta", 40], ["treinta", 30], ["veinte", 20], ["quince", 15], ["doce", 12], ["once", 11], ["diez", 10],
  ["nueve", 9], ["ocho", 8], ["siete", 7], ["seis", 6], ["cinco", 5], ["cuatro", 4], ["tres", 3], ["dos", 2], ["una", 1], ["uno", 1], ["un", 1],
  ["fifty", 50], ["forty", 40], ["thirty", 30], ["twenty", 20], ["fifteen", 15], ["twelve", 12], ["eleven", 11], ["ten", 10],
  ["nine", 9], ["eight", 8], ["seven", 7], ["six", 6], ["five", 5], ["four", 4], ["three", 3], ["two", 2], ["one", 1], ["an", 1], ["a", 1],
];
const N = `(\\d+(?:[.,]\\d+)?|${WORDS.map(([w]) => w.replace(/ /g, "\\s+")).join("|")})`;
const numOf = (x: string | undefined) => {
  if (!x) return NaN;
  const w = WORDS.find(([k]) => k === x.replace(/\s+/g, " "));
  return w ? w[1] : Number(x.replace(",", "."));
};
const H = "(?:h|hr|hrs|horas?|hours?)";
const M = "(?:m|min|mins|minutos?|minutes?)";
type Hit = { at: number; len: number; minutes: number };
const PATTERNS: { re: RegExp; read: (m: RegExpExecArray) => number }[] = [
  // "una hora y media", "hora y veinte", "dos horas y cuarto", "1 hora con 15 minutos"
  { re: new RegExp(`(?:\\b${N}\\s+)?\\bhoras?\\s+(?:y|con)\\s+(media|cuarto|${N})(?:\\s+${M})?\\b`, "g"), read: (m) => (m[1] ? numOf(m[1]) : 1) * 60 + (m[2] === "media" ? 30 : m[2] === "cuarto" ? 15 : numOf(m[3])) },
  // "an hour and a half", "two hours and 20 minutes", "one and a half hours"
  { re: new RegExp(`\\b${N}\\s+hours?\\s+and\\s+(a\\s+half|${N})(?:\\s+${M})?\\b`, "g"), read: (m) => numOf(m[1]) * 60 + (/half/.test(m[2]) ? 30 : numOf(m[3])) },
  { re: new RegExp(`\\b${N}\\s+and\\s+a\\s+half\\s+hours?\\b`, "g"), read: (m) => numOf(m[1]) * 60 + 30 },
  // "1 h 15", "1h15", "2 horas 10 minutos"
  { re: new RegExp(`\\b(\\d{1,2})\\s*${H}\\s*(\\d{1,2})(?:\\s*${M})?\\b`, "g"), read: (m) => (Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : NaN) },
  // "tres cuartos de hora", "un cuarto de hora", "a quarter of an hour", "media hora", "half an hour"
  { re: /\btres\s+cuartos\s+de\s+hora\b|\bthree\s+quarters\s+of\s+an\s+hour\b/g, read: () => 45 },
  { re: /\b(?:un\s+)?cuarto\s+de\s+hora\b|\ba\s+quarter\s+of\s+an\s+hour\b/g, read: () => 15 },
  { re: /\bmedia\s+hora\b|\bhalf\s+an\s+hour\b|\bhalf\s+hour\b/g, read: () => 30 },
  // "2 horas", "1,5 h", "una hora", "an hour"
  { re: new RegExp(`\\b${N}\\s*${H}\\b`, "g"), read: (m) => numOf(m[1]) * 60 },
  // "40 minutos", "veinte minutos"
  { re: new RegExp(`\\b${N}\\s*${M}\\b`, "g"), read: (m) => numOf(m[1]) },
];

/** Where a length of time is said in a sentence and how long it is: the first one said wins, and at the same place
 *  the longest reading («una hora y media» over «una hora»). Null when no time was said. */
export function findWorkedAt(text: string): Hit | null {
  const s = plain(text);
  const hits: Hit[] = [];
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    for (let m = p.re.exec(s); m; m = p.re.exec(s)) {
      const v = p.read(m);
      if (Number.isFinite(v) && v >= 1 && v <= WORKED_MAX_MIN) hits.push({ at: m.index, len: m[0].length, minutes: Math.round(v) });
    }
  }
  hits.sort((a, b) => a.at - b.at || b.len - a.len);
  return hits[0] ?? null;
}
export const findWorked = (text: string) => findWorkedAt(text)?.minutes ?? null;

// ---------- Dates said in words: "mañana", "el jueves", "la próxima semana" ----------

const DAYS_ES = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const DAYS_EN = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const addDaysIso = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** The day a phrase names, counted from `today` ("2026-12-21"): mañana, pasado mañana, hoy, el lunes…, la próxima
 *  semana (its Monday), en 3 días; and the same in English. «Esta mañana» and «en la mañana» are a time of day, not
 *  tomorrow. Null when no day is named. */
export function dateWord(text: string, today: string): string | null {
  const s = plain(text).replace(/\b(esta|en la|por la|de la|a la|cada)\s+manana\b/g, " ");
  const found: { at: number; day: string }[] = [];
  const at = (re: RegExp, f: (m: RegExpExecArray) => string | null) => { const m = re.exec(s); if (m) { const d = f(m); if (d) found.push({ at: m.index, day: d }); } };
  at(/\bpasado\s+manana\b|\bday\s+after\s+tomorrow\b/, () => addDaysIso(today, 2));
  at(/(?<!pasado\s)\bmanana\b|\btomorrow\b/, () => addDaysIso(today, 1));
  at(/\bhoy\b|\btoday\b|\bthis\s+afternoon\b|\besta\s+tarde\b/, () => today);
  at(/\b(?:la\s+)?(?:proxima\s+semana|semana\s+que\s+viene|semana\s+entrante)\b|\bnext\s+week\b/, () => { const w = weekdayOf(today); return addDaysIso(today, ((8 - w) % 7) || 7); });
  at(/\ben\s+(\d{1,2})\s+dias?\b|\bin\s+(\d{1,2})\s+days?\b/, (m) => addDaysIso(today, Number(m[1] ?? m[2])));
  for (const names of [DAYS_ES, DAYS_EN]) names.forEach((n, k) => at(new RegExp(`\\b(?:el\\s+|on\\s+|next\\s+|este\\s+|proximo\\s+)?${n}\\b`), () => { const w = weekdayOf(today); return addDaysIso(today, ((k - w + 7) % 7) || 7); }));
  found.sort((a, b) => a.at - b.at);
  return found[0]?.day ?? null;
}

// ---------- Sentences: what was achieved, what is missing, what follows ----------

const sentences = (text: string) => text.normalize("NFC").replace(/\r/g, "").split(/(?<=[.;!?])\s+|\n+|\s+(?:y\s+luego|y\s+despues|y\s+después|and\s+then)\s+/i).map(tidy).filter(Boolean);
const NEXT = /\b(?:debo|debemos|tengo\s+que|tenemos\s+que|hay\s+que|voy\s+a|vamos\s+a|quede\s+(?:en|de)|quedamos\s+en|me\s+toca|siguiente\s+paso(?:\s+es)?|lo\s+siguiente\s+es|i\s+need\s+to|i\s+have\s+to|we\s+need\s+to|i\s+will|i'll|we'll|next\s+step\s+is|next\s+i)\b:?\s*/i;
const PENDING = /\b(?:falta(?:n)?|queda(?:n)?\s+pendiente(?:s)?|pendiente|nos\s+falta|me\s+falta|still\s+missing|still\s+need|missing|pending)\b:?\s*/i;
/** Day words as they are said, with or without accents: they go in `nextOn`, not in the text of the next move. */
const DATE_SAID = /(?:^|\s)(?:pasado\s+ma[nñ]ana|ma[nñ]ana|hoy|(?:el\s+)?(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)|la\s+pr[oó]xima\s+semana|tomorrow|today|next\s+week|on\s+(?:monday|tuesday|wednesday|thursday|friday))(?=[\s.,;:!?]|$)/gi;

/** The next move said ("Mañana debo confirmar con el proveedor" → «Confirmar con el proveedor», tomorrow). */
export function findNext(text: string, today: string): { next: string; nextOn: string | null } {
  for (const s of sentences(text)) {
    const m = NEXT.exec(plain(s));
    if (!m) continue;
    // The words after the marker, taken from the sentence as it was said (accents kept), without the day words.
    const rest = tidy(s.slice(m.index + m[0].length));
    const next = cap1(tidy(rest.replace(DATE_SAID, " "))).slice(0, 200);
    if (next.length >= 3) return { next, nextOn: dateWord(s, today) };
  }
  return { next: "", nextOn: null };
}

/** A sentence without the length of time said in it ("Trabajé una hora y media con la propuesta" → "Trabajé con la
 *  propuesta"). */
function withoutTime(s: string) {
  const hit = findWorkedAt(s);
  return hit ? tidy(`${s.slice(0, hit.at)} ${s.slice(hit.at + hit.len)}`) : s;
}

/** What is still missing ("Falta el freight" → «El freight»). */
export function findPending(text: string): string {
  for (const s of sentences(text)) {
    const m = PENDING.exec(plain(s));
    if (!m) continue;
    const rest = cap1(tidy(s.slice(m.index + m[0].length))).slice(0, 200);
    if (rest.length >= 2) return rest;
  }
  return "";
}

const RESULT_WORDS: [Result, RegExp][] = [
  ["MOVED", /\breprogram|\blo\s+(?:paso|movi|muevo|dejo)\s+para\b|\bpasarlo\s+para\b|\breschedul|\bmove(?:d)?\s+it\s+to\b/],
  ["UNNEEDED", /\bno\s+(?:fue|era)\s+necesari|\bno\s+hizo\s+falta|\bya\s+no\s+hace\s+falta|\bnot\s+needed\b|\bwasn'?t\s+needed\b/],
  ["BLOCKED", /\bbloquead|\bno\s+pude\s+avanzar|\bestoy\s+trabad|\bestamos\s+trabad|\bstuck\b|\bblocked\b/],
  ["DECISION", /\bnecesita\s+(?:una\s+)?decision|\bhay\s+que\s+decidir|\btiene\s+que\s+decidir|\bdebe\s+decidir|\bneeds?\s+a\s+decision\b/],
  ["WAITING", /\besperando\b|\bespero\s+(?:la\s+|su\s+|el\s+)?respuesta|\bquedo\s+(?:a\s+la\s+)?espera|\ba\s+la\s+espera\b|\bwaiting\b/],
  ["DONE", /\btermine\b|\bterminado\b|\bterminamos\b|\bquedo\s+(?:hecho|listo)\b|\bya\s+quedo\b|\bya\s+esta\s+listo\b|\bfinished\b|\bit'?s\s+done\b|\bcompleted\b/],
  ["ADVANCED", /\bavance\b|\bavanzamos\b|\bavanzo\b|\bencontre\b|\bencontramos\b|\blogre\b|\blogramos\b|\bconsegui\b|\bconseguimos\b|\benvie\b|\benviamos\b|\bfound\b|\bmoved\s+forward\b|\bmade\s+progress\b|\bsent\b/],
];
/** What changed, read from the words said; with no clear word but a next move said, «Avanzó». */
export function findResult(text: string, hasNext: boolean): Result | null {
  const s = plain(text);
  for (const [r, re] of RESULT_WORDS) if (re.test(s)) return r;
  return hasNext ? "ADVANCED" : null;
}

/** The block the person most likely spoke about: a Need code said (J-2612-0008) wins; otherwise the block whose
 *  title, customer or code shares the most long words with what was said. A tie, or nothing shared, is null. */
export function matchBlock(text: string, blocks: SaidBlock[]): string | null {
  const s = ` ${plain(text).replace(/[^a-z0-9ñ-]+/g, " ")} `;
  const STOP = new Set(["para", "with", "from", "sobre", "este", "esta", "estos", "como", "cliente", "clientes", "bloque", "trabajo", "hacer", "that", "this", "the", "and", "con", "por", "del", "las", "los", "una", "uno", "que",
    // Words that tell the time or the day never decide the block ("una hora y media" is not «Llamada sin hora»).
    "hora", "horas", "minuto", "minutos", "media", "cuarto", "manana", "tarde", "semana", "dias", "lunes", "martes", "miercoles", "jueves", "viernes",
    "hour", "hours", "minute", "minutes", "half", "quarter", "today", "tomorrow", "week", "days", "monday", "tuesday", "wednesday", "thursday", "friday"]);
  let best: { id: string; score: number } | null = null, tie = false;
  for (const b of blocks) {
    let score = b.code && s.includes(` ${plain(b.code)} `) ? 10 : 0;
    const words = new Set(plain(`${b.title} ${b.account ?? ""}`).replace(/[^a-z0-9ñ]+/g, " ").split(" ").filter((w) => w.length >= 4 && !STOP.has(w)));
    for (const w of words) if (s.includes(` ${w} `)) score++;
    if (!score) continue;
    if (!best || score > best.score) { best = { id: b.id, score }; tie = false; }
    else if (score === best.score) tie = true;
  }
  return best && !tie ? best.id : null;
}

/** SOLU's own reading when the AI is off, paused or failed: the time, the next move and its day, what is missing,
 *  what changed by its words, and the rest of what was said as what was achieved. The person checks it all. */
export function readLocally(text: string, today: string, blocks: SaidBlock[] = [], fixed?: string | null): Said {
  const said = text.replace(/\s+/g, " ").trim().slice(0, 2000);
  const time = findWorkedAt(said);
  const { next, nextOn } = findNext(said, today);
  const pending = findPending(said);
  const taskId = fixed ?? matchBlock(said, blocks);
  const result = findResult(said, !!next) ?? (taskId ? null : "DONE");
  // What was achieved: the sentences that are not the next move or what is missing; the one that only tells the time
  // is left out when there are others.
  const rest = sentences(said).filter((s) => !NEXT.test(plain(s)) && !PENDING.test(plain(s)));
  const told = rest.filter((s) => !findWorkedAt(s));
  const outcome = (told.length ? told : []).join(" ").slice(0, 300);
  // A name for work that was not planned: the first thing said, without the time and the verb that carried it.
  const first = withoutTime(rest[0] ?? sentences(said)[0] ?? said)
    .replace(/^(?:estuve|estuvimos|trabaj[eé]|trabajamos|dediqu[eé]|hice|i\s+worked|i\s+spent|we\s+spent|spent)(?=\s|$)\s*/i, "") // not \b: «é» is not a word letter for \b
    .replace(/^(?:trabajando|haciendo|working)\b\s*/i, "")
    .replace(/^(?:con|en|sobre|on|with)\b\s*/i, "");
  const title = cap1(tidy(first.replace(/[.;!?]+$/, ""))).slice(0, 80);
  return {
    taskId, title: taskId ? "" : title || said.slice(0, 80), family: null, activity: null, link: "",
    minutes: time?.minutes ?? null, result, outcome, pending, next, nextOn,
    moveTo: result === "MOVED" ? dateWord(said, today) : null, moveTime: null,
  };
}

// ---------- What the AI proposes, made safe for the screen ----------

const isDayStr = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
const cut = (v: unknown, n: number) => tidy(String(v ?? "")).slice(0, n);

/** Clamps the AI's proposal to what the screen and the database accept: a block that is not among those offered is
 *  dropped, a family or activity outside the lists is dropped, time outside 1 min–16 h is dropped, a day that is
 *  not a real date is dropped, and a next move is kept only for a result that closes the block. */
export function cleanSaid(raw: Record<string, unknown>, o: { blocks: string[]; fixed?: string | null }): Said {
  const result = isResult(raw.result) ? raw.result : null;
  const family = isFamily(raw.family) ? raw.family : null;
  const act = String(raw.activity ?? "");
  const activity = family && ACTIVITIES[family].some((a) => a.key === act) ? act : null;
  const minutes = Number(raw.minutes);
  const taskId = o.fixed ?? (typeof raw.blockId === "string" && o.blocks.includes(raw.blockId) ? raw.blockId : null);
  const time = typeof raw.moveTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.moveTime) ? raw.moveTime : null;
  return {
    taskId, title: taskId ? "" : cut(raw.title, 80), family: taskId ? null : family, activity: taskId ? null : activity, link: taskId ? "" : cut(raw.link, 160),
    minutes: Number.isFinite(minutes) && minutes >= 1 && minutes <= WORKED_MAX_MIN ? Math.round(minutes) : null,
    result, outcome: cut(raw.outcome, 300), pending: cut(raw.pending, 200),
    next: result && !RESULT[result].closes ? "" : cut(raw.next, 200), nextOn: isDayStr(raw.nextOn) ? raw.nextOn : null,
    moveTo: result === "MOVED" && isDayStr(raw.moveTo) ? raw.moveTo : null, moveTime: result === "MOVED" ? time : null,
  };
}

/** The note a confirmed reading leaves on the block (and on the Need): what was achieved and what is missing. */
export function saidNote(outcome: string, pending: string, es: boolean) {
  return [tidy(outcome), pending.trim() ? `${es ? "Pendiente" : "Missing"}: ${tidy(pending)}` : ""].filter(Boolean).join(" · ").slice(0, 1000);
}
