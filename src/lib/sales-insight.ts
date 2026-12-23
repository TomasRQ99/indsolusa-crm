import { db } from "./db";
import { AiError, aiConfigured, aiJson } from "./ai";
import { MAX_PRIORITIES, RADAR_TXT, achievement, aiPriorities, bogotaDay, usdMoney, nextWorkingDay, rulePriorities, sum, type InsightHit, type Priority } from "./sales-budget-rules";
import { trackYear } from "./sales-budget-track";

// Presupuesto comercial · the day's priorities (spec §8, phase 5, AT-15). The evening email that carries them is
// the day's closing email: day-mail.ts and day-mail-rules.ts.
// Everything a person reads here is a figure SOLU calculated from its own records, with the link to open it. The AI,
// when the company's key is connected, only chooses which detections go first and words the advice: it receives the
// detections already calculated and can add no fact (an answer that names no existing detection is dropped).
// Without the key, or if the AI fails, the priorities are the radar's own first detections.

type Txt = { es: string; en: string };
export type InsightPayload = {
  year: number; started: boolean;
  /** Real and expected-by-today, in dollars; null before the year starts. */
  oc: { real: number; exp: number; pct: number | null } | null;
  fact: { real: number; exp: number; pct: number | null } | null;
  budgets: number;
  priorities: Priority[];
  /** Companies with a detection of falling requests or orders below pace (names and the evidence). */
  falling: { accountId: string; company: string; evidence: Txt }[];
  /** Companies with quotes presented and not decided yet: where an order can still come from. */
  open: { accountId: string; company: string; quotes: number; usd: number }[];
  /** The person's open to-dos due by the next working day. */
  tasks: { id: string; title: string; due: string | null; accountId: string | null }[];
  hits: number; aiNote: "AI" | "RULES" | "AI_FAILED";
};

const millions = (es: boolean) => (v: number) => usdMoney(v, es);
export const localDay = (now: Date) => bogotaDay(now).toISOString().slice(0, 10);

const SYSTEM = `Eres el analista comercial de una empresa que vende repuestos industriales. Recibes una lista de detecciones que el sistema ya calculó con sus cifras. Tu trabajo: elegir como máximo tres para atender primero y decir, para cada una, por qué va primero, qué hacer (una acción concreta de acercamiento al cliente: entender su situación, confirmar la causa con la persona correcta, proponer el siguiente paso) y qué no se sabe todavía.
Reglas que no se rompen:
- Usa solo las detecciones de la lista y cítalas por su "id". No inventes empresas, cifras, fechas ni causas.
- No afirmes por qué pasó algo: el sistema ve el hecho, no la causa. Dilo en "uncertainty".
- No repitas una detección. Si la lista está vacía, devuelve una lista vacía.
- Escribe en el idioma que se te indica, en frases cortas y sin adornos.`;
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["priorities"],
  properties: { priorities: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "why", "action", "uncertainty"], properties: { id: { type: "string" }, why: { type: "string" }, action: { type: "string" }, uncertainty: { type: "string" } } } } },
};

/** Today's priorities of one person, worked out and not kept. `useAi` false = rules only. */
export async function computeInsight(person: { id: string; name: string; lang: string }, now = new Date(), useAi = true): Promise<InsightPayload> {
  const es = person.lang !== "EN";
  const year = bogotaDay(now).getUTCFullYear();
  const day = localDay(now);
  const tr = await trackYear(year, now, { all: false, ids: new Set([person.id]), only: person.id, viewerId: person.id }, millions(es));
  const mine = tr.hits.filter((h) => h.ownerId === person.id);
  const hits: InsightHit[] = mine.slice(0, 12).map((h, k) => ({ id: `d${k + 1}`, kind: h.kind, accountId: h.accountId, company: tr.accounts.get(h.accountId)?.name ?? "—", evidence: h.evidence }));
  const T = { ocReal: sum(tr.lines.map((l) => l.oc.real)), ocExp: sum(tr.lines.map((l) => l.oc.exp)), faReal: sum(tr.lines.map((l) => l.fa.real)), faExp: sum(tr.lines.map((l) => l.fa.exp)) };

  let priorities = rulePriorities(hits, es);
  let aiNote: InsightPayload["aiNote"] = "RULES";
  if (useAi && hits.length && aiConfigured()) {
    try {
      const raw = await aiJson<unknown>({
        feature: "BUDGET_INSIGHT", userName: person.name, system: SYSTEM, schema: SCHEMA, maxTokens: 2000,
        content: [{ type: "text", text: JSON.stringify({ idioma: es ? "español" : "English", maximo: MAX_PRIORITIES, detecciones: hits.map((h) => ({ id: h.id, tipo: es ? RADAR_TXT[h.kind].title.es : RADAR_TXT[h.kind].title.en, empresa: h.company, cifras: es ? h.evidence.es : h.evidence.en, accion_base: es ? RADAR_TXT[h.kind].action.es : RADAR_TXT[h.kind].action.en })) }) }],
      });
      const picked = aiPriorities(raw, hits, es);
      if (picked.length) { priorities = picked; aiNote = "AI"; } else aiNote = "AI_FAILED";
    } catch (e) {
      if (!(e instanceof AiError)) throw e;
      aiNote = "AI_FAILED";
    }
  }

  const openBy = new Map<string, { quotes: number; usd: number }>();
  for (const c of tr.set.cohorts) if (c.ownerId === person.id && c.quotedAt && !c.decided) { const o = openBy.get(c.accountId) ?? { quotes: 0, usd: 0 }; o.quotes++; o.usd += c.cotUsd ?? 0; openBy.set(c.accountId, o); }
  const next = nextWorkingDay(day);
  const tasks = await db.task.findMany({ where: { assigneeId: person.id, status: "OPEN", dueDate: { lt: new Date(`${next}T23:59:59Z`) } }, orderBy: { dueDate: "asc" }, take: 8, select: { id: true, title: true, dueDate: true, accountId: true } });

  const payload: InsightPayload = {
    year, started: tr.started, budgets: tr.lines.length,
    oc: tr.started ? { real: T.ocReal, exp: T.ocExp, pct: achievement(T.ocReal, T.ocExp) } : null,
    fact: tr.started ? { real: T.faReal, exp: T.faExp, pct: achievement(T.faReal, T.faExp) } : null,
    priorities,
    falling: hits.filter((h) => h.kind === "REQUESTS" || h.kind === "PACE").slice(0, 6).map((h) => ({ accountId: h.accountId, company: h.company, evidence: h.evidence })),
    open: [...openBy.entries()].map(([accountId, o]) => ({ accountId, company: tr.accounts.get(accountId)?.name ?? "—", ...o })).sort((a, b) => b.usd - a.usd).slice(0, 5),
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, due: t.dueDate ? t.dueDate.toISOString().slice(0, 10) : null, accountId: t.accountId })),
    hits: mine.length, aiNote,
  };
  return payload;
}

/** Builds (or rebuilds) today's priorities of one person and keeps them. `useAi` false = rules only. */
export async function buildInsight(person: { id: string; name: string; lang: string }, now = new Date(), useAi = true) {
  const payload = await computeInsight(person, now, useAi);
  const year = payload.year, day = localDay(now), aiNote = payload.aiNote;
  const row = await db.salesInsight.upsert({ where: { userId_day: { userId: person.id, day } }, create: { userId: person.id, day, year, payload, byAi: aiNote === "AI" }, update: { year, payload, byAi: aiNote === "AI", createdAt: new Date() } });
  return { row, payload };
}

/** Today's stored priorities of a person, if they were prepared. */
export async function insightOfToday(userId: string, now = new Date()) {
  const row = await db.salesInsight.findUnique({ where: { userId_day: { userId, day: localDay(now) } } });
  return row ? { row, payload: row.payload as unknown as InsightPayload } : null;
}

export const eveningMailOn = async () => (await db.salesBudgetSetting.findUnique({ where: { id: "main" } }))?.eveningMail ?? false;
