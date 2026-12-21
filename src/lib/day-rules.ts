// MI DÍA (owner's document «Mi Día & Mi Semana», 2026-12-21, sections 15–22). "Debe ser extremadamente sencilla."
// Pure rules, no database: what changed when a block is closed (§21), the three ways to tell real time (§18, voice
// arrives with Part 3), how the 5–7 matters of the day are chosen (§15) and how planned and real time are told (§22).
// Real time is the person's own record to plan better. Nothing here turns it into a mark: "El objetivo es aprender."
import { hm, type Family } from "./week-rules";

type Txt = { es: string; en: string };

// ---------- What changed (document §21): a result in one click, never a required comment ----------

export const RESULTS = ["DONE", "ADVANCED", "WAITING", "DECISION", "BLOCKED", "MOVED", "UNNEEDED"] as const;
export type Result = (typeof RESULTS)[number];
export const isResult = (v: unknown): v is Result => typeof v === "string" && (RESULTS as readonly string[]).includes(v);

/** `closes`: the block is finished with it («Reprogramado» moves it and leaves it open) · `next`: SOLU asks for the
 *  next move and offers one already written, so nobody has to type · `ask`: how that question reads · `lead`: the
 *  words the offered next move starts with. */
export const RESULT: Record<Result, { name: Txt; closes: boolean; next: boolean; ask: Txt; lead: Txt }> = {
  DONE: { name: { es: "Terminado", en: "Finished" }, closes: true, next: false, ask: { es: "Siguiente movimiento (opcional)", en: "Next move (optional)" }, lead: { es: "", en: "" } },
  ADVANCED: { name: { es: "Avanzó", en: "Moved forward" }, closes: true, next: true, ask: { es: "Siguiente movimiento", en: "Next move" }, lead: { es: "Continuar", en: "Continue" } },
  WAITING: { name: { es: "Esperando tercero", en: "Waiting on someone" }, closes: true, next: true, ask: { es: "¿Qué esperas, y de quién?", en: "What are you waiting for, and from whom?" }, lead: { es: "Respuesta sobre", en: "An answer on" } },
  DECISION: { name: { es: "Necesita decisión", en: "Needs a decision" }, closes: true, next: true, ask: { es: "¿Qué hay que decidir, y quién decide?", en: "What must be decided, and who decides?" }, lead: { es: "Decidir", en: "Decide" } },
  BLOCKED: { name: { es: "Bloqueado", en: "Blocked" }, closes: true, next: true, ask: { es: "¿Qué lo destraba?", en: "What unblocks it?" }, lead: { es: "Destrabar", en: "Unblock" } },
  MOVED: { name: { es: "Reprogramado", en: "Rescheduled" }, closes: false, next: false, ask: { es: "", en: "" }, lead: { es: "", en: "" } },
  UNNEEDED: { name: { es: "No fue necesario", en: "Not needed" }, closes: true, next: false, ask: { es: "Siguiente movimiento (opcional)", en: "Next move (optional)" }, lead: { es: "", en: "" } },
};
export const resultName = (r: string | null | undefined, es: boolean) => (isResult(r) ? (es ? RESULT[r].name.es : RESULT[r].name.en) : "");
/** The next move SOLU offers already written for a result: «Continuar: Propuesta Bimbo». Empty when none is asked. */
export function offeredNext(r: Result, title: string, es: boolean) {
  const lead = es ? RESULT[r].lead.es : RESULT[r].lead.en;
  return RESULT[r].next && lead ? `${lead}: ${title}`.slice(0, 200) : "";
}

// ---------- Real time (document §18) ----------

/** A timer is trusted while it runs this long at most; beyond it, it was left open and nobody worked that long. */
export const TIMER_MAX_MIN = 8 * 60;
/** The most real time one entry takes. */
export const WORKED_MAX_MIN = 16 * 60;

/** "Trabajé 1 h 15 min", written the way people write it: `75`, `75 min`, `1:15`, `1h15`, `1 h 15 min`, `1,5 h`,
 *  `1.5h`, `2 horas`, `hora y media`. A bare number is minutes. Null = it is not a length of time. */
export function parseWorked(input: string | null | undefined): number | null {
  const s = String(input ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!s) return null;
  const ok = (m: number) => (Number.isFinite(m) && m >= 1 && m <= WORKED_MAX_MIN ? Math.round(m) : null);
  const num = (x: string) => Number(x.replace(",", "."));
  let m = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  if (m) return ok(Number(m[1]) * 60 + Number(m[2]));
  if (/^(una )?hora y media$/.test(s)) return 90;
  if (/^media hora$/.test(s)) return 30;
  if (/^(una|1) hora$/.test(s)) return 60;
  m = /^(\d+(?:[.,]\d+)?) ?(?:h|hr|hrs|hora|horas|hour|hours)$/.exec(s);
  if (m) return ok(num(m[1]) * 60);
  m = /^(\d{1,2}) ?(?:h|hr|hrs|hora|horas|hour|hours)(?: y| and)? ?(\d{1,2})(?: ?(?:m|min|mins|minuto|minutos|minute|minutes))?$/.exec(s);
  if (m) return Number(m[2]) < 60 ? ok(Number(m[1]) * 60 + Number(m[2])) : null;
  m = /^(\d{1,2}) ?(?:h|hr|hrs|hora|horas|hour|hours) y media$/.exec(s);
  if (m) return ok(Number(m[1]) * 60 + 30);
  m = /^(\d+(?:[.,]\d+)?) ?(?:m|min|mins|minuto|minutos|minute|minutes)?$/.exec(s);
  if (m) return ok(num(m[1]));
  return null;
}

/** The company calendar day (Bogotá, UTC−5) an instant falls on, as a day number: two instants of the same day give
 *  the same number. */
export const companyDayOf = (ms: number) => Math.floor((ms - 5 * 3600000) / 864e5);

/** Whole minutes between two instants, never negative. */
export const elapsedMinutes = (since: Date, now: Date) => Math.max(0, Math.round((now.getTime() - since.getTime()) / 60000));

/** What a running timer is worth when it stops. A timer left open for more than eight hours, or since another
 *  company day, is not counted: SOLU says so and the person tells the time by hand. */
export function timerReading(since: Date, now: Date, sameDay: boolean): { minutes: number; trusted: boolean } {
  const minutes = elapsedMinutes(since, now);
  return { minutes, trusted: sameDay && minutes <= TIMER_MAX_MIN };
}

/** The running clock on the screen: 754 s → "12:34", 3 754 s → "1:02:34". */
export function timerText(seconds: number) {
  const v = Math.max(0, Math.floor(seconds));
  const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), s = v % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/** «Planeado: 60 min · Real: 85 min» (document §22). With no real time on record it says so; it never guesses.
 *  `planned` null: the work was not planned (told afterwards), so there is nothing planned to compare with. */
export function plannedVsReal(planned: number | null, real: number, es: boolean) {
  const r = real > 0 ? hm(real) : es ? "sin registrar" : "not recorded";
  if (planned == null) return es ? `No planeado · Real: ${r}` : `Not planned · Actual: ${r}`;
  return es ? `Planeado: ${hm(planned)} · Real: ${r}` : `Planned: ${hm(planned)} · Actual: ${r}`;
}

// ---------- The matters of the day (document §15): 5 to 7, by family, never 40 ----------

export const MATTERS_MAX = 7;
/** How many of the first places each family gets: «Crear futuro (2 asuntos) · Negocios importantes · Cumplir · Caja».
 *  What is left of the seven goes to the most serious of the rest, whatever its family. */
export const MATTER_QUOTA: Record<Family, number> = { FUTURO: 2, CONVERTIR: 2, CUMPLIR: 1, CAJA: 1, RECURSOS: 0 };
const FAMILY_ORDER: Family[] = ["FUTURO", "CONVERTIR", "CUMPLIR", "CAJA", "RECURSOS"];

export type MatterLevel = 0 | 1 | 2; // 0 = a result at risk · 1 = needs a move · 2 = the rest
export type MatterPick = {
  key: string; family: Family; level: MatterLevel;
  /** days from today to its date; negative = it has waited; null = no date */ in: number | null;
  /** the Need it speaks of */ dealId?: string | null;
  /** between two equally serious matters, the lower goes first */ tie?: number;
};

const byMatter = (a: MatterPick, b: MatterPick) => a.level - b.level || (a.in ?? 1e9) - (b.in ?? 1e9) || (a.tie ?? 0) - (b.tie ?? 0) || a.key.localeCompare(b.key);

/** One line per Need: when two suggestions speak of the same Need, the more serious one stays. */
export function oneperDeal<T extends MatterPick>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of [...items].sort(byMatter)) {
    if (it.dealId) { if (seen.has(it.dealId)) continue; seen.add(it.dealId); }
    out.push(it);
  }
  return out;
}

/** The matters of today: each family first takes its places with its most serious matters, the places left go to the
 *  most serious of everything else, and the result is told family by family, future first. `rest` is what waits
 *  behind «Ver más», in order of seriousness. */
export function pickMatters<T extends MatterPick>(items: T[], max = MATTERS_MAX): { top: T[]; rest: T[] } {
  const pool = [...items].sort(byMatter);
  const chosen = new Set<string>();
  const top: T[] = [];
  for (const f of FAMILY_ORDER) {
    for (const it of pool.filter((x) => x.family === f).slice(0, MATTER_QUOTA[f])) {
      if (top.length >= max) break;
      top.push(it); chosen.add(it.key);
    }
  }
  for (const it of pool) {
    if (top.length >= max) break;
    if (!chosen.has(it.key)) { top.push(it); chosen.add(it.key); }
  }
  top.sort((a, b) => FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family) || byMatter(a, b));
  return { top, rest: pool.filter((x) => !chosen.has(x.key)) };
}

/** Whether something SOLU suggests for the week is a matter for today: what puts a result at risk or needs care,
 *  what has today's date or an earlier one, and future to build (which never has a deadline of its own). */
export function forToday(s: { family: Family; tone: "risk" | "attn" | "info"; in: number | null }) {
  return s.tone !== "info" || (s.in != null && s.in <= 0) || s.family === "FUTURO";
}
