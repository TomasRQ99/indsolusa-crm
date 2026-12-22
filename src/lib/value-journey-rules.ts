// MI DÍA & MI SEMANA, Part 6 (owner's document §32 «Embudo / Journey»): "No presentar un funnel de ventas tradicional
// como única vista. Diseñar: VALUE CREATION JOURNEY":
//   CREAR FUTURO: Explorar → Contactar → Need
//   CONVERTIR: Localizar → Liquidar → Cotizar → Presentar → Decidir
//   CUMPLIR: OC → Comprar → Transportar → Despachar → Entregar
//   CONVERTIR EN CAJA: MIGO → Facturar → Confirmar
// Pure rules, no database: the four stages and sixteen steps, the step where each open Need stands (from facts SOLU
// already keeps, the same facts its own path on the Need page reads), what each step adds up to, and the few notes
// worth a look, each a fact followed by a question (coach tone, §27). Nothing here judges a person.
import { FAMILY, hm, type Family } from "./week-rules";

type Txt = { es: string; en: string };

export type JStage = Exclude<Family, "RECURSOS">;
/** The four stages, in the owner's words. Their keys are the families of Mi semana: the same four kinds of work. */
export const JSTAGES: { key: JStage; name: Txt }[] = [
  { key: "FUTURO", name: { es: "Crear futuro", en: "Create the future" } },
  { key: "CONVERTIR", name: { es: "Convertir", en: "Convert" } },
  { key: "CUMPLIR", name: { es: "Cumplir", en: "Deliver" } },
  { key: "CAJA", name: { es: "Convertir en caja", en: "Turn into cash" } },
];

export const STEP_KEYS = [
  "explorar", "contactar", "necesidad",
  "localizar", "liquidar", "cotizar", "presentar", "decidir",
  "oc", "comprar", "transportar", "despachar", "entregar",
  "migo", "facturar", "confirmar",
] as const;
export type StepKey = (typeof STEP_KEYS)[number];
/** The steps a Need can stand at (Explorar and Contactar come before there is a Need). */
export const NEED_STEPS = STEP_KEYS.slice(2) as Exclude<StepKey, "explorar" | "contactar">[];
export type NeedStep = (typeof NEED_STEPS)[number];
export const isStep = (v: unknown): v is NeedStep => typeof v === "string" && (NEED_STEPS as readonly string[]).includes(v);

/** `what` = what a Need standing here still needs (said on the screen and in the guide); `ask` = the question of the
 *  step; `tab` = where on the Need that work is done. */
export const JSTEPS: Record<StepKey, { stage: JStage; name: Txt; what: Txt; ask: Txt; tab: string | null }> = {
  explorar: { stage: "FUTURO", name: { es: "Explorar", en: "Explore" }, tab: null,
    what: { es: "Exploraciones y proyectos futuros que estamos conociendo.", en: "Explorations and future projects we are getting to know." },
    ask: { es: "¿Qué cuenta o planta merece conocerse mejor esta semana?", en: "Which account or plant deserves a closer look this week?" } },
  contactar: { stage: "FUTURO", name: { es: "Contactar", en: "Contact" }, tab: null,
    what: { es: "Clientes con un contacto útil en los últimos 30 días que todavía no tienen una Necesidad abierta.", en: "Customers with a useful contact in the last 30 days who have no open Need yet." },
    ask: { es: "¿Qué podrían necesitar?", en: "What might they need?" } },
  necesidad: { stage: "FUTURO", name: { es: "Necesidad", en: "Need" }, tab: "need",
    what: { es: "Falta escribir el resultado que busca el cliente.", en: "The result the customer wants is not written yet." },
    ask: { es: "¿Qué resultado busca el cliente?", en: "What result is the customer after?" } },
  localizar: { stage: "CONVERTIR", name: { es: "Localizar", en: "Locate" }, tab: "locate",
    what: { es: "Falta identificar la pieza exacta y dónde buscarla.", en: "The exact piece and where to look for it are not identified yet." },
    ask: { es: "¿Qué dato falta para identificar la pieza exacta?", en: "Which detail is missing to identify the exact piece?" } },
  liquidar: { stage: "CONVERTIR", name: { es: "Liquidar", en: "Settle costs" }, tab: "source",
    what: { es: "Falta el costo del proveedor en la liquidación de costos.", en: "The supplier cost is missing from the cost settlement." },
    ask: { es: "¿Qué costo falta confirmar?", en: "Which cost still needs confirming?" } },
  cotizar: { stage: "CONVERTIR", name: { es: "Cotizar", en: "Quote" }, tab: "quote",
    what: { es: "Falta poner el precio en la cotización.", en: "The quote has no price yet." },
    ask: { es: "¿Qué falta para tener el precio listo?", en: "What is missing to have the price ready?" } },
  presentar: { stage: "CONVERTIR", name: { es: "Presentar", en: "Present" }, tab: "quote",
    what: { es: "La cotización tiene precio y falta presentarla al cliente.", en: "The quote is priced and still has to be presented to the customer." },
    ask: { es: "¿Cuándo podemos presentarla al cliente?", en: "When can we present it to the customer?" } },
  decidir: { stage: "CONVERTIR", name: { es: "Decidir", en: "Decide" }, tab: "quote",
    what: { es: "Presentada: el cliente decide.", en: "Presented: the customer is deciding." },
    ask: { es: "¿Qué necesita el cliente para decidir?", en: "What does the customer need to decide?" } },
  oc: { stage: "CUMPLIR", name: { es: "OC", en: "PO" }, tab: "quote",
    what: { es: "Falta recibir o aceptar la orden de compra del cliente.", en: "The customer's purchase order is not received or accepted yet." },
    ask: { es: "¿Qué falta revisar en la orden del cliente?", en: "What is left to review on the customer's order?" } },
  comprar: { stage: "CUMPLIR", name: { es: "Comprar", en: "Buy" }, tab: "execute",
    what: { es: "Falta emitir la compra al proveedor o que el proveedor la confirme.", en: "The purchase is not issued to the supplier or not confirmed by them yet." },
    ask: { es: "¿Qué falta para que el proveedor confirme?", en: "What is missing for the supplier to confirm?" } },
  transportar: { stage: "CUMPLIR", name: { es: "Transportar", en: "Transport" }, tab: "execute",
    what: { es: "Comprada: la mercancía viene en camino a nuestra bodega.", en: "Bought: the goods are on their way to our warehouse." },
    ask: { es: "¿Dónde está la mercancía y cuándo llega?", en: "Where are the goods and when do they arrive?" } },
  despachar: { stage: "CUMPLIR", name: { es: "Despachar", en: "Dispatch" }, tab: "execute",
    what: { es: "En bodega: falta despacharla al cliente.", en: "In the warehouse: it still has to be dispatched to the customer." },
    ask: { es: "¿Qué falta para despachar?", en: "What is missing to dispatch?" } },
  entregar: { stage: "CUMPLIR", name: { es: "Entregar", en: "Deliver" }, tab: "execute",
    what: { es: "Despachada: falta que el cliente la reciba completa.", en: "Dispatched: the customer has not received all of it yet." },
    ask: { es: "¿Cuándo la recibe el cliente?", en: "When does the customer receive it?" } },
  migo: { stage: "CAJA", name: { es: "MIGO", en: "MIGO" }, tab: "finance",
    what: { es: "Entregada: falta el número de entrada del cliente (MIGO o el que use).", en: "Delivered: the customer's goods-receipt number (MIGO or theirs) is missing." },
    ask: { es: "¿Quién en el cliente puede darnos el número de entrada?", en: "Who at the customer can give us the goods-receipt number?" } },
  facturar: { stage: "CAJA", name: { es: "Facturar", en: "Invoice" }, tab: "finance",
    what: { es: "Falta facturar lo entregado.", en: "What was delivered is not invoiced yet." },
    ask: { es: "¿Qué falta para facturar lo entregado?", en: "What is missing to invoice what was delivered?" } },
  confirmar: { stage: "CAJA", name: { es: "Confirmar", en: "Confirm" }, tab: "finance",
    what: { es: "Facturada: falta que el cliente confirme que recibió y aceptó la factura.", en: "Invoiced: the customer has not confirmed receiving and accepting the invoice yet." },
    ask: { es: "¿El cliente ya recibió y aceptó la factura?", en: "Has the customer received and accepted the invoice?" } },
};

export const stepName = (k: StepKey, es: boolean) => (es ? JSTEPS[k].name.es : JSTEPS[k].name.en);
export const stageName = (k: JStage, es: boolean) => { const s = JSTAGES.find((x) => x.key === k)!; return es ? s.name.es : s.name.en; };
export const stepsOf = (k: JStage) => STEP_KEYS.filter((s) => JSTEPS[s].stage === k);

/** What SOLU knows about one open Need, read the same way its own path on the Need page reads it. */
export type NeedFacts = {
  /** the result the customer wants is written */
  result: boolean;
  /** the exact piece is located (or its source is already written) */
  located: boolean;
  /** a supplier cost is on the Need or on one of its quotes */
  costed: boolean;
  /** one of its quotes has a price */
  priced: boolean;
  /** a quote was presented to the customer */
  presented: boolean;
  /** the customer decided: a quote accepted or a purchase order of theirs on record */
  decided: boolean;
  /** we accepted the customer's purchase order */
  poAccepted: boolean;
  /** every purchase to a supplier is confirmed, or the goods come from our stock */
  bought: boolean;
  /** everything bought arrived at our warehouse (or it comes from stock) */
  arrived: boolean;
  /** something was dispatched to the customer or delivered */
  dispatched: boolean;
  /** the customer has all of it */
  delivered: boolean;
  /** every delivery has the customer's goods-receipt number, or this customer does not ask for one */
  receipt: boolean;
  /** everything is invoiced */
  invoiced: boolean;
  /** every invoice is confirmed by the customer (accepted, approved for payment or already paid) */
  confirmed: boolean;
  /** nothing is left to collect */
  collected: boolean;
};

const DONE: Record<NeedStep, keyof NeedFacts> = {
  necesidad: "result", localizar: "located", liquidar: "costed", cotizar: "priced", presentar: "presented", decidir: "decided",
  oc: "poAccepted", comprar: "bought", transportar: "arrived", despachar: "dispatched", entregar: "delivered",
  migo: "receipt", facturar: "invoiced", confirmar: "confirmed",
};

/** Where an open Need stands: the first step not done, skipping a step that a later fact proves happened (the Need
 *  page shows those as «Sin registrar»). Past Confirmar it is waiting for the payment («caja»), and once nothing is
 *  left to collect it has finished the journey («cobrada»). */
export function needStep(f: NeedFacts): NeedStep | "caja" | "cobrada" {
  const done = NEED_STEPS.map((s) => f[DONE[s]]);
  for (let n = 0; n < NEED_STEPS.length; n++) {
    if (done[n]) continue;
    if (done.slice(n + 1).some(Boolean)) continue;
    return NEED_STEPS[n];
  }
  return f.collected ? "cobrada" : "caja";
}

/** The question a Need asks of the list (cardAsk on the Needs board): now · late · wait · risk · later · done. */
export type Ask = "now" | "late" | "wait" | "risk" | "later" | "done" | null;
export const oursNow = (a: Ask) => a === "now" || a === "late" || a === "risk";

/** Whose move a step is when nobody wrote one down: ours, or someone else's (the customer, the supplier, the carrier). */
export const STEP_SIDE: Record<NeedStep, "us" | "them"> = {
  necesidad: "us", localizar: "us", liquidar: "us", cotizar: "us", presentar: "us", decidir: "them",
  oc: "us", comprar: "us", transportar: "them", despachar: "us", entregar: "them",
  migo: "them", facturar: "us", confirmar: "them",
};
/** The Needs board leaves a Need with an accepted PO and no next movement without a colour; on the journey it takes
 *  the colour of whose step it is (blue: ours now · grey: waiting with someone else). Anything noted on the Need wins. */
export const askOf = (board: Ask, step: NeedStep | "caja" | "cobrada"): Ask =>
  board ?? (step === "caja" || step === "cobrada" ? null : STEP_SIDE[step] === "us" ? "now" : "wait");

export type JNeed = { id: string; step: NeedStep | "caja" | "cobrada"; amount: number; esagara: number | null; ask: Ask; days: number | null };
export type StepSum = { n: number; usd: number; esagara: number; withCost: number; ours: number; oldest: number | null };
const emptySum = (): StepSum => ({ n: 0, usd: 0, esagara: 0, withCost: 0, ours: 0, oldest: null });
const r2 = (v: number) => Math.round(v * 100) / 100;

/** What each step and each stage add up to. Never one total of the whole journey: an exploration, a quote and an
 *  invoice are different certainties (same rule as «Lo que viene» in Gerencia). */
export function journeySums(needs: JNeed[]) {
  const steps = Object.fromEntries(NEED_STEPS.map((s) => [s, emptySum()])) as Record<NeedStep, StepSum>;
  const stages = Object.fromEntries(JSTAGES.map((s) => [s.key, emptySum()])) as Record<JStage, StepSum>;
  for (const d of needs) {
    if (d.step === "caja" || d.step === "cobrada") continue;
    for (const sum of [steps[d.step], stages[JSTEPS[d.step].stage]]) {
      sum.n++;
      sum.usd = r2(sum.usd + d.amount);
      if (d.esagara != null) { sum.esagara = r2(sum.esagara + d.esagara); sum.withCost++; }
      if (oursNow(d.ask)) sum.ours++;
      if (d.days != null) sum.oldest = Math.max(sum.oldest ?? 0, d.days);
    }
  }
  const maxUsd = Math.max(0, ...NEED_STEPS.map((s) => steps[s].usd));
  return { steps, stages, maxUsd };
}

/** `step`: the note opens the Needs at that step; `href`: another screen. */
export type JNote = { key: string; fact: string; ask: string; step?: NeedStep; href?: string; link?: string };
export type JContext = {
  es: boolean;
  /** the list shows only the viewer's own Needs */
  mine: boolean;
  explorations: number; futures: number;
  /** customers with a useful contact in 30 days and no open Need; useful contacts in 30 days */
  contactedNoNeed: number; usefulContacts: number;
  /** the viewer's planned minutes this week, by family (null when the week is not read) */
  week: Record<JStage, number> | null; weekTotal: number;
};

const usd = (v: number, es: boolean) => `USD ${Math.round(v).toLocaleString(es ? "es-CO" : "en-US")}`;
const pl = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** At most three notes worth a look, each a fact and a question. Order: where most value waits for a step of ours;
 *  a stage with work of ours and no time in the viewer's week; contacts that are not a Need yet; no future in sight. */
export function journeyNotes(sums: ReturnType<typeof journeySums>, c: JContext): JNote[] {
  const { es } = c;
  const t = (a: string, b: string) => (es ? a : b);
  const out: JNote[] = [];
  const waiting = NEED_STEPS.filter((s) => sums.steps[s].ours > 0).sort((a, b) => sums.steps[b].usd - sums.steps[a].usd || sums.steps[b].n - sums.steps[a].n);
  if (waiting.length) {
    const k = waiting[0], s = sums.steps[k], name = stepName(k, es);
    out.push({
      key: "value", step: k, link: t(`Ver las de «${name}»`, `See those at «${name}»`),
      fact: s.usd > 0
        ? t(`En «${name}» hay ${usd(s.usd, es)} en ${s.n} ${pl(s.n, "Necesidad", "Necesidades")}; ${s.ours} ${pl(s.ours, "espera", "esperan")} un paso nuestro.`,
          `«${name}» holds ${usd(s.usd, es)} in ${s.n} ${pl(s.n, "Need", "Needs")}; ${s.ours} ${pl(s.ours, "waits", "wait")} for a step of ours.`)
        : t(`En «${name}» ${pl(s.ours, "hay 1 Necesidad que espera", `hay ${s.ours} Necesidades que esperan`)} un paso nuestro.`,
          `At «${name}» ${pl(s.ours, "1 Need waits", `${s.ours} Needs wait`)} for a step of ours.`),
      ask: es ? JSTEPS[k].ask.es : JSTEPS[k].ask.en,
    });
  }
  if (c.week) {
    if (c.weekTotal === 0) {
      const ours = JSTAGES.reduce((x, s) => x + sums.stages[s.key].ours, 0);
      if (ours > 0) out.push({
        key: "week-empty", href: "/mi-plan", link: t("Ir a Mi semana", "Go to My week"),
        fact: t(`Tu semana todavía no tiene bloques, y ${ours} ${pl(ours, "Necesidad espera", "Necesidades esperan")} un paso nuestro.`, `Your week has no blocks yet, and ${ours} ${pl(ours, "Need waits", "Needs wait")} for a step of ours.`),
        ask: t("¿Qué bloques te ayudarían a moverlas?", "Which blocks would help you move them?"),
      });
    } else {
      const gap = JSTAGES.find((s) => s.key !== "FUTURO" && sums.stages[s.key].ours > 0 && c.week![s.key] === 0);
      if (gap) {
        const n = sums.stages[gap.key].ours, fam = es ? FAMILY[gap.key].name.es : FAMILY[gap.key].name.en;
        out.push({
          key: "week-gap", href: "/mi-plan", link: t("Ir a Mi semana", "Go to My week"),
          fact: t(`En «${stageName(gap.key, es)}» ${pl(n, "1 Necesidad espera", `${n} Necesidades esperan`)} un paso nuestro, y tu semana no tiene horas de «${fam}».`,
            `At «${stageName(gap.key, es)}» ${pl(n, "1 Need waits", `${n} Needs wait`)} for a step of ours, and your week has no hours of «${fam}».`),
          ask: t("¿Cuándo podrías reservarle un bloque?", "When could you set a block aside for it?"),
        });
      }
    }
  }
  if (c.contactedNoNeed > 0) out.push({
    key: "contacts", href: "/comercial/comunicaciones", link: t("Ver el último contacto por cliente", "See the last contact per customer"),
    fact: t(`${c.contactedNoNeed} ${pl(c.contactedNoNeed, "cliente tuvo", "clientes tuvieron")} un contacto útil en los últimos 30 días y todavía no ${pl(c.contactedNoNeed, "tiene", "tienen")} una Necesidad abierta.`,
      `${c.contactedNoNeed} ${pl(c.contactedNoNeed, "customer", "customers")} had a useful contact in the last 30 days and ${pl(c.contactedNoNeed, "has", "have")} no open Need yet.`),
    ask: es ? JSTEPS.contactar.ask.es : JSTEPS.contactar.ask.en,
  });
  if (c.explorations + c.futures === 0 && c.usefulContacts === 0) out.push({
    key: "future", href: "/mercado", link: t("Ir a Mercados y empresas", "Go to Markets and companies"),
    fact: c.mine
      ? t("No tienes exploraciones abiertas, proyectos futuros ni contactos útiles en los últimos 30 días.", "You have no open explorations, future projects or useful contacts in the last 30 days.")
      : t("No hay exploraciones abiertas, proyectos futuros ni contactos útiles en los últimos 30 días.", "There are no open explorations, future projects or useful contacts in the last 30 days."),
    ask: es ? FAMILY.FUTURO.ask.es : FAMILY.FUTURO.ask.en,
  });
  return out.slice(0, 3);
}

/** «Tu semana: 6 h 30» for a stage card; nothing to say when the week is not read. */
export const weekText = (minutes: number, es: boolean) => (es ? `Tu semana: ${minutes ? hm(minutes) : "0 h"}` : `Your week: ${minutes ? hm(minutes) : "0 h"}`);

/** Whole days between the last recorded step and this moment (null when nothing is dated): 24 hours make a day. */
export const daysSince = (last: Date | null, now: Date) => (last ? Math.max(0, Math.floor((now.getTime() - last.getTime()) / 864e5)) : null);
