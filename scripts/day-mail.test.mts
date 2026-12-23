// Correo de la tarde: the rules without database (src/lib/day-mail-rules.ts). Run: npm run test:daymail
import assert from "node:assert/strict";
import { tallyDay, type MoveIn } from "../src/lib/close-rules";
import {
  DAY_MAIL_PATH, DAY_MAIL_ROWS, closeMinutes, dayMail, dayMailDue, dayMailEmpty, leadSentence, looseTasks, nextWorkDay, readDayMailSettings,
  type DayMailInput, type MailBudget, type MailClose,
} from "../src/lib/day-mail-rules";
import type { Priority } from "../src/lib/sales-budget-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
/** A moment given in Bogotá time (UTC-5). */
const bogota = (y: number, m: number, d: number, h: number, min = 0) => new Date(Date.UTC(y, m - 1, d, h + 5, min));
const block = (id: string, done: boolean, o: { result?: string | null; unplanned?: boolean; minutes?: number } = {}) => ({ id, done, result: o.result ?? (done ? "DONE" : null), unplanned: o.unplanned ?? false, minutes: o.minutes ?? 60 });
const move = (key: string, kind: MoveIn["kind"], title: string, o: Partial<MoveIn> & { taskId?: string } = {}): MoveIn & { taskId?: string } => ({ key, kind, title, detail: "", family: "CONVERTIR", tone: "info", in: 1, start: null, href: null, ...o });

const close = (o: Partial<MailClose> = {}): MailClose => ({
  date: "2026-12-23", working: true, closed: null,
  tally: tallyDay([block("a", true), block("b", true), block("c", true), block("d", true), block("e", false), block("f", false)], 1, 320),
  areas: [
    { key: "FUTURO", blocks: 1, minutes: 60, facts: [{ text: "1 Necesidad nueva: J-2612-0021 · Phoenix Packaging", href: "/deals/d1" }, { text: "3 contactos útiles registrados" }] },
    { key: "CONVERTIR", blocks: 2, minutes: 150, facts: [{ text: "1 propuesta enviada: Alpina" }, { text: "1 negocio ganado: Bavaria · venta $18,400 · Eságara $4,140" }] },
    { key: "CUMPLIR", blocks: 1, minutes: 70, facts: [] },
    { key: "CAJA", blocks: 0, minutes: 0, facts: [] },
  ],
  other: { blocks: 0, minutes: 40 },
  pending: [
    { id: "e", title: "Llamar a Compras de Alpina por la propuesta", start: 15 * 60, minutes: 30, family: "CONVERTIR", href: "/deals/d2", code: "J-2612-0018" },
    { id: "f", title: "Confirmar despacho con el proveedor", start: null, minutes: 45, family: "CUMPLIR", href: null, code: null },
  ],
  risks: [{ key: "r1", title: "Bavaria · la cotización vence mañana", detail: "Presentada hace 12 días, sin decisión.", href: "/cotizaciones/q1" }],
  tomorrow: { date: "2026-12-24", moves: [
    move("sug:q9", "sug", "Phoenix Packaging · pedir la decisión", { tone: "risk", detail: "La cotización vence en 1 día.", href: "/cotizaciones/q9" }),
    move("block:t1", "block", "Preparar la visita a Colanta", { family: "FUTURO", start: 8 * 60 + 30, taskId: "t1" }),
    move("sug:c4", "sug", "Nutresa · 52 días sin contacto", { family: "FUTURO", tone: "attn", in: null, detail: "Último contacto: 1 nov." }),
  ] },
  weekEnds: false,
  ...o,
});
const prio = (o: Partial<Priority> = {}): Priority => ({ hitId: "d1", kind: "PACE", accountId: "acc1", company: "Bavaria", evidence: { es: "OC reales $42,000 de $70,000 esperados a hoy (60 %).", en: "Real POs $42,000 of $70,000 expected by today (60 %)." }, why: null, action: "Revisar las oportunidades avanzadas de esa empresa y sus fechas de decisión.", uncertainty: "SOLU ve el hecho y sus cifras, no la causa.", byAi: false, ...o });
const budget = (o: Partial<MailBudget> = {}): MailBudget => ({
  year: 2027, started: true, budgets: 4,
  oc: { real: 149852, exp: 187000, pct: 80 }, fact: { real: 120300, exp: 118000, pct: 102 },
  priorities: [prio()],
  falling: [{ accountId: "acc2", company: "Alpina", evidence: { es: "9 solicitudes en los últimos 3 meses, 16 en los 3 anteriores.", en: "9 requests in the last 3 months, 16 in the 3 before." } }],
  open: [{ accountId: "acc3", company: "Colanta", quotes: 2, usd: 31250 }],
  tasks: [{ id: "t1", title: "Preparar la visita a Colanta", due: "2026-12-24", accountId: null }, { id: "t7", title: "Enviar el certificado de origen", due: "2026-12-24", accountId: null }],
  aiNote: "RULES", ...o,
});
const input = (o: Partial<DayMailInput> = {}): DayMailInput => ({ day: "2026-12-23", close: close(), budget: budget(), ...o });
const ana = { name: "Ana Ruiz", lang: "ES" };
const URL = "https://solu.example";
const order = (s: string, ...parts: string[]) => { let at = -1; for (const p of parts) { const k = s.indexOf(p, at + 1); assert.ok(k > at, `«${p}» is missing or out of order`); at = k; } };

test("due: working days from the company's closing hour, company time; once per local day", () => {
  assert.equal(dayMailDue(bogota(2026, 12, 23, 16, 59)), null);
  assert.equal(dayMailDue(bogota(2026, 12, 23, 17, 0)), "2026-12-23");
  assert.equal(dayMailDue(bogota(2026, 12, 23, 23, 50)), "2026-12-23");
  assert.equal(dayMailDue(bogota(2026, 12, 26, 18, 0)), null); // Saturday
  assert.equal(dayMailDue(bogota(2026, 12, 25, 18, 0)), null); // Christmas, a Friday
  // The hour Gerencia set in «Hora del cierre diario de gestión».
  assert.equal(dayMailDue(bogota(2026, 12, 23, 16, 29), "16:30"), null);
  assert.equal(dayMailDue(bogota(2026, 12, 23, 16, 30), "16:30"), "2026-12-23");
  assert.equal(dayMailDue(bogota(2026, 12, 23, 17, 30), "18:00"), null);
  // Something that is not an hour reads as 17:00.
  assert.equal(closeMinutes("25:00"), 17 * 60);
  assert.equal(closeMinutes(""), 17 * 60);
  assert.equal(closeMinutes(null), 17 * 60);
  assert.equal(closeMinutes("7:05"), 7 * 60 + 5);
  assert.equal(dayMailDue(bogota(2026, 12, 23, 17, 0), "tarde"), "2026-12-23");
});

test("the next working day skips weekends and Colombian holidays", () => {
  assert.equal(nextWorkDay("2026-12-22"), "2026-12-23");
  assert.equal(nextWorkDay("2026-12-18"), "2026-12-21"); // Friday → Monday
  assert.equal(nextWorkDay("2026-12-24"), "2026-12-28"); // Thursday → Christmas and the weekend → Monday
});

test("who stopped their own email: a clean list, whatever was stored", () => {
  assert.deepEqual(readDayMailSettings(null), { off: [] });
  assert.deepEqual(readDayMailSettings({ off: ["u1", "u1", "", 3, "u2"] }), { off: ["u1", "u2"] });
  assert.deepEqual(readDayMailSettings({ off: "u1" }), { off: [] });
});

test("nothing to tell: no email that day", () => {
  const blank = close({ tally: tallyDay([], 0, 0), areas: close().areas.map((a) => ({ ...a, blocks: 0, minutes: 0, facts: [] })), other: { blocks: 0, minutes: 0 }, pending: [], risks: [], tomorrow: { date: "2026-12-24", moves: [] } });
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: null, budget: null }), true);
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: blank, budget: null }), true);
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: blank, budget: budget({ budgets: 0, tasks: [] }) }), true);
  // Any one of these is something to tell.
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: blank, budget: budget({ tasks: [] }) }), false); // a budget
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: blank, budget: budget({ budgets: 0 }) }), false); // to-dos due
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: { ...blank, tally: tallyDay([block("a", false)], 0, 0) }, budget: null }), false);
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: { ...blank, tally: tallyDay([], 0, 45) }, budget: null }), false);
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: { ...blank, tomorrow: { date: "2026-12-24", moves: [move("sug:x", "sug", "Algo")] } }, budget: null }), false);
  assert.equal(dayMailEmpty({ day: "2026-12-23", close: { ...blank, areas: blank.areas.map((a, k) => (k ? a : { ...a, facts: [{ text: "1 Necesidad nueva" }] })) }, budget: null }), false);
});

test("a to-do already named as a block is not listed twice", () => {
  assert.deepEqual(looseTasks(input()).map((t) => t.id), ["t7"]); // t1 is tomorrow's block
  assert.deepEqual(looseTasks(input({ budget: budget({ tasks: [{ id: "e", title: "x", due: null, accountId: null }] }) })).map((t) => t.id), []); // e is still open today
  assert.deepEqual(looseTasks(input({ close: null })).map((t) => t.id), ["t1", "t7"]);
});

test("the day in one sentence, built from the tally only", () => {
  assert.equal(leadSentence(close(), true), "Cerraste 4 de los 7 bloques que planeaste para hoy y registraste 5 h 20 de trabajo.");
  assert.equal(leadSentence(close({ tally: tallyDay([block("a", true), block("b", true)], 0, 0) }), true), "Cerraste los 2 bloques que planeaste para hoy.");
  assert.equal(leadSentence(close({ tally: tallyDay([block("a", true)], 0, 30) }), true), "Cerraste el bloque que planeaste para hoy y registraste 30 min de trabajo.");
  assert.equal(leadSentence(close({ tally: tallyDay([block("u", true, { unplanned: true })], 0, 50) }), true), "Hoy registraste 50 min de trabajo, sin bloques planeados.");
  assert.match(leadSentence(close({ tally: tallyDay([], 0, 0) }), true), /^Hoy no tenías bloques planeados\./);
  assert.match(leadSentence(null, true), /al cierre de hoy/);
  assert.equal(leadSentence(close(), false), "You closed 4 of the 7 blocks you planned for today and told 5 h 20 of work.");
});

test("the email: subject, the sections in their order, the button and the foot", () => {
  const m = dayMail(input(), ana, { url: URL, from: "sales@indsolusa.com" });
  assert.equal(m.subject, "SOLU: tu cierre de hoy · 4 de 7 bloques · 4 pasos para mañana");
  assert.equal(m.preheader, "Cerraste 4 de los 7 bloques que planeaste para hoy y registraste 5 h 20 de trabajo.");
  order(m.html, "Tu cierre de hoy", "miércoles, 23 de diciembre", "Hola, Ana Ruiz.", "Planeado", "Ejecutado", "Reprogramado", "Tiempo utilizado", "Abrir «Mi cierre de hoy»",
    "Lo que movió tu día", "Futuro construido", "Negocios movidos", "Quedó abierto de hoy", "Llamar a Compras de Alpina", "Mañana · jueves, 24 de dic", "Phoenix Packaging · pedir la decisión", "Preparar la visita a Colanta",
    "Pendientes con fecha hasta mañana", "Enviar el certificado de origen", "Tu presupuesto 2027", "Órdenes de compra", "Facturación", "Prioridades para mañana", "Bavaria", "Clientes que caen", "Alpina", "Empresas con oportunidad", "Colanta",
    "Todo sale de lo registrado en SOLU", "sale desde sales@indsolusa.com", "Correo de la tarde");
  order(m.text, "Tu cierre de hoy · miércoles, 23 de diciembre", "Hola, Ana Ruiz.", "LO QUE MOVIÓ TU DÍA", "QUEDÓ ABIERTO DE HOY", "MAÑANA · JUEVES, 24 DE DIC", "TU PRESUPUESTO 2027", "PRIORIDADES PARA MAÑANA", "CLIENTES QUE CAEN", "EMPRESAS CON OPORTUNIDAD", "Todo sale de lo registrado en SOLU");
  assert.ok(m.html.includes(`href="${URL}/mi-dia#cierre"`));
  assert.ok(m.html.includes(`href="${URL}${DAY_MAIL_PATH}"`));
  assert.ok(m.html.includes(`href="${URL}/comercial/presupuesto/acc1?y=2027"`));
  assert.ok(m.text.includes(`${URL}/mi-dia#cierre`));
  // An area with nothing on record stays out; «Recursos y otros» shows when it has time.
  assert.ok(!m.html.includes("Dinero movido"));
  assert.ok(m.html.includes("Compromisos cumplidos"));
  assert.ok(m.html.includes("Recursos y otros: 40 min.")); // only the part there is something of
  assert.ok(m.html.includes("Futuro construido</b> <span style=\"font-size:12px;color:#55606e\">· 1 bloque cerrado · 1 h</span>"));
  assert.ok(m.html.includes(`href="${URL}/comercial/presupuesto/cumplimiento?y=2027#prioridades"`));
});

test("no meaning by colour alone: every mark has its word", () => {
  const m = dayMail(input(), ana, { url: URL });
  for (const word of ["Riesgo", "Atención", "15:00", "sin hora", "08:30", "Convertir · J-2612-0018 · 30 min", "ya está en tu agenda"]) assert.ok(m.html.includes(word), word);
  assert.ok(m.text.includes("[Riesgo] Bavaria · la cotización vence mañana"));
  assert.ok(m.text.includes("[15:00] Llamar a Compras de Alpina por la propuesta"));
});

test("money is written whole, with its sign, never abbreviated", () => {
  const m = dayMail(input(), ana, { url: URL });
  assert.ok(m.html.includes("$149,852 de $187,000 esperados a hoy (80 %)"));
  assert.ok(m.html.includes("2 cotizaciones por $31,250"));
  assert.ok(!/\$\s?\d+(\.\d+)?\s?[kKM]\b/.test(m.text));
});

test("a section with nothing on record is left out", () => {
  const blank = close({ tally: tallyDay([block("a", true)], 0, 60), areas: close().areas.map((a) => ({ ...a, blocks: 0, minutes: 0, facts: [] })), other: { blocks: 0, minutes: 0 }, pending: [], risks: [], tomorrow: { date: "2026-12-24", moves: [] } });
  const m = dayMail({ day: "2026-12-23", close: blank, budget: budget({ budgets: 0, tasks: [] }) }, ana, { url: URL });
  for (const gone of ["Lo que movió tu día", "Quedó abierto de hoy", "Mañana ·", "Tu presupuesto", "Prioridades para", "Clientes que caen", "Empresas con oportunidad"]) assert.ok(!m.html.includes(gone), gone);
  assert.equal(m.subject, "SOLU: tu cierre de hoy · 1 de 1 bloque");
  // A budget with nothing detected says so, in one line.
  const b = dayMail({ day: "2026-12-23", close: blank, budget: budget({ priorities: [], falling: [], open: [], tasks: [] }) }, ana, { url: URL });
  assert.ok(b.html.includes("SOLU no detecta nada que atender con sus reglas."));
  assert.ok(!b.html.includes("Clientes que caen"));
  // A quote with no value on record is counted, and never shown as "$0".
  const noValue = dayMail({ day: "2026-12-23", close: blank, budget: budget({ open: [{ accountId: "acc3", company: "Colanta", quotes: 1, usd: 0 }, { accountId: "acc4", company: "Alquería", quotes: 2, usd: 31250 }] }) }, ana, { url: URL });
  assert.ok(noValue.text.includes("- Colanta: 1 cotización\n") && noValue.text.includes("- Alquería: 2 cotizaciones por $31,250"));
  assert.ok(!/por \$0\b/.test(noValue.text) && !/por \$0\b/.test(noValue.html));
  // Before the budget's year starts there is no achievement to show.
  const early = dayMail({ day: "2026-12-23", close: blank, budget: budget({ started: false, oc: null, fact: null }) }, ana, { url: URL });
  assert.ok(early.html.includes("El año 2027 todavía no empieza"));
});

test("the day already closed: the hour it was closed at, and no button asking to close it", () => {
  const m = dayMail(input({ close: close({ closed: { at: "2026-12-23T22:12:00.000Z" } }) }), ana, { url: URL });
  assert.ok(m.html.includes("Ya cerraste tu día a las 17:12."));
  assert.ok(!m.html.includes("background:#1463d6;border-radius:6px")); // the main button
  const off = dayMail(input({ close: close({ working: false }) }), ana, { url: URL });
  assert.ok(!off.html.includes("background:#1463d6;border-radius:6px"));
});

test("the last working day of the week offers the closing of the week, and tomorrow is named as it is", () => {
  const fri = dayMail({ day: "2026-12-18", close: close({ date: "2026-12-18", weekEnds: true, tomorrow: { date: "2026-12-21", moves: close().tomorrow.moves } }), budget: budget() }, ana, { url: URL });
  assert.ok(fri.html.includes(`href="${URL}/mi-plan/cierre?w=2026-12-18"`));
  assert.ok(fri.html.includes("Tu próximo día hábil · lunes, 21 de dic"));
  assert.ok(fri.html.includes("Prioridades para tu próximo día hábil"));
  assert.ok(fri.subject.endsWith("4 pasos para tu próximo día hábil"));
  assert.ok(!dayMail(input(), ana, { url: URL }).html.includes("/mi-plan/cierre"));
});

test("long lists stop at five lines and say how many more there are", () => {
  const many = Array.from({ length: 8 }, (_, k) => ({ id: `p${k}`, title: `Bloque ${k + 1}`, start: 9 * 60 + k * 30, minutes: 30, family: "CUMPLIR" as const, href: null, code: null }));
  const m = dayMail(input({ close: close({ pending: many }) }), ana, { url: URL });
  assert.ok(m.html.includes(`Bloque ${DAY_MAIL_ROWS}`));
  assert.ok(!m.html.includes(`Bloque ${DAY_MAIL_ROWS + 1}`));
  assert.ok(m.html.includes("y 3 más"));
  assert.ok(m.text.includes("y 3 más"));
});

test("AI wording is labelled; rules are said to be rules", () => {
  const rules = dayMail(input(), ana, { url: URL });
  assert.ok(!rules.html.includes("Sugerencia de IA"));
  assert.ok(rules.html.includes("Las prioridades salen de reglas fijas, sin IA."));
  const ai = dayMail(input({ budget: budget({ aiNote: "AI", priorities: [prio({ byAi: true, why: "Es la empresa con más presupuesto pendiente." })] }) }), ana, { url: URL });
  assert.ok(ai.html.includes("Sugerencia de IA"));
  assert.ok(ai.html.includes("Es la empresa con más presupuesto pendiente."));
  assert.ok(ai.html.includes("los propuso la IA a partir de las cifras de SOLU; no agrega datos."));
  assert.ok(ai.text.includes("(Sugerencia de IA)"));
});

test("what people typed is shown as text, never as HTML", () => {
  const evil = close({ pending: [{ id: "x", title: `<script>alert("x")</script> & más`, start: null, minutes: 30, family: null, href: null, code: null }] });
  const m = dayMail(input({ close: evil }), { name: "Ana <b>Ruiz</b>", lang: "ES" }, { url: URL });
  assert.ok(!m.html.includes("<script>"));
  assert.ok(m.html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; más"));
  assert.ok(m.html.includes("Ana &lt;b&gt;Ruiz&lt;/b&gt;"));
  assert.ok(m.html.includes("Sin familia"));
});

test("without SOLU's address there are no links and no button, and the words still read", () => {
  const m = dayMail(input(), ana, { url: null });
  assert.ok(!m.html.includes("<a "));
  assert.ok(!m.text.includes("http"));
  assert.ok(m.html.includes("Phoenix Packaging · pedir la decisión"));
  assert.ok(!m.html.includes("sale desde")); // no mailbox given, none claimed
});

test("in English for whoever works in English", () => {
  const m = dayMail(input(), { name: "Ana Ruiz", lang: "EN" }, { url: URL, from: "sales@indsolusa.com" });
  assert.equal(m.subject, "SOLU: your closing today · 4 of 7 blocks · 4 steps for tomorrow");
  order(m.html, "Your closing today", "Wednesday, December 23", "Hello, Ana Ruiz.", "Planned", "Done", "Rescheduled", "Time used", "Open “My closing today”", "What your day moved", "Still open from today", "Tomorrow · Thursday, Dec 24", "Your 2027 budget", "Priorities for tomorrow", "Customers falling", "Companies with an opportunity", "it goes out from sales@indsolusa.com");
  assert.ok(m.html.includes('<html lang="en">'));
  assert.ok(m.html.includes("Purchase orders below the expected pace"));
});

test("the letter is one HTML document that a mail program can show", () => {
  const m = dayMail(input(), ana, { url: URL });
  assert.ok(m.html.startsWith("<!doctype html>"));
  assert.ok(m.html.endsWith("</body></html>"));
  assert.ok(!/<(script|style|link|img|iframe)\b/i.test(m.html)); // nothing a mail program blocks, nothing fetched from outside
  assert.ok(!/class=/.test(m.html)); // every style is written on its own element
  assert.equal((m.html.match(/<table/g) ?? []).length, (m.html.match(/<\/table>/g) ?? []).length);
  assert.equal((m.html.match(/<tr/g) ?? []).length, (m.html.match(/<\/tr>/g) ?? []).length);
  assert.equal((m.html.match(/<td/g) ?? []).length, (m.html.match(/<\/td>/g) ?? []).length);
  assert.ok(m.html.includes("max-width:640px"));
});

console.log(`${passed} passed`);
