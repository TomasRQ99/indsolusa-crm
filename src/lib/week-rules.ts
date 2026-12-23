// MI SEMANA (owner's document «Mi Día & Mi Semana», 2026-12-21). "La finalidad NO es controlar minuto a minuto a
// la persona. La finalidad es ayudar a usar mejor el tiempo para construir futuro, concretar negocios, cumplir
// soluciones y convertirlas en caja." The unit is the WORK BLOCK: time given to something, in one of five families.
//
// Pure rules, no database: the families and their activities, how a week's capacity is counted, where a block
// fits, how blocks that share an hour sit side by side, which days a weekly series falls on and what a suggestion
// of SOLU is called. Nothing here judges a person: an overloaded week is told as a figure and a set of exits.
import { isHoliday } from "./holidays";

type Txt = { es: string; en: string };

// ---------- The five families (document §7) ----------

export const FAMILIES = ["FUTURO", "CONVERTIR", "CUMPLIR", "CAJA", "RECURSOS"] as const;
export type Family = (typeof FAMILIES)[number];
export const isFamily = (v: unknown): v is Family => typeof v === "string" && (FAMILIES as readonly string[]).includes(v);

/** `ask` is the question of the week each family answers (document §5). */
export const FAMILY: Record<Family, { name: Txt; short: Txt; ask: Txt }> = {
  FUTURO: { name: { es: "Construir futuro", en: "Build the future" }, short: { es: "Futuro", en: "Future" }, ask: { es: "¿Qué futuro necesito construir esta semana?", en: "What future do I need to build this week?" } },
  CONVERTIR: { name: { es: "Convertir futuro", en: "Convert the future" }, short: { es: "Convertir", en: "Convert" }, ask: { es: "¿Qué negocios importantes necesito mover?", en: "Which important deals do I need to move?" } },
  CUMPLIR: { name: { es: "Cumplir", en: "Deliver" }, short: { es: "Cumplir", en: "Deliver" }, ask: { es: "¿Qué compromisos debo cumplir?", en: "Which commitments must I keep?" } },
  CAJA: { name: { es: "Convertir en caja", en: "Turn into cash" }, short: { es: "Caja", en: "Cash" }, ask: { es: "¿Qué dinero necesito convertir en caja?", en: "What money do I need to turn into cash?" } },
  RECURSOS: { name: { es: "Recursos y administración", en: "Resources and administration" }, short: { es: "Recursos", en: "Resources" }, ask: { es: "¿Qué necesito mejorar o aprender?", en: "What do I need to improve or learn?" } },
};

const A = (key: string, es: string, en: string) => ({ key, es, en });
/** The activities of each family, as the document lists them. The key is what a block keeps. */
export const ACTIVITIES: Record<Family, { key: string; es: string; en: string }[]> = {
  FUTURO: [
    A("prospeccion", "Prospección", "Prospecting"), A("activacion", "Activación de clientes", "Customer activation"), A("reactivacion", "Reactivación de clientes", "Customer reactivation"),
    A("contactos-valor", "Contactos de valor", "Value contacts"), A("llamadas", "Llamadas", "Calls"), A("correos", "Correos", "Emails"), A("linkedin", "LinkedIn", "LinkedIn"), A("whatsapp", "WhatsApp", "WhatsApp"),
    A("reuniones-virtuales", "Reuniones virtuales", "Virtual meetings"), A("visitas", "Visitas", "Visits"), A("preparar-visitas", "Preparación de visitas", "Visit preparation"),
    A("exploracion", "Exploración de cuentas", "Account exploration"), A("proyectos-futuros", "Proyectos futuros", "Future projects"), A("capex", "CAPEX", "CAPEX"), A("paradas", "Paradas de planta", "Plant shutdowns"),
    A("relaciones", "Desarrollo de relaciones", "Relationship building"), A("nuevos-contactos", "Nuevos contactos", "New contacts"),
  ],
  CONVERTIR: [
    A("revision-necesidades", "Revisión de Necesidades", "Need review"), A("localizacion", "Localización", "Locating"), A("estudio-producto", "Estudio de producto", "Product study"),
    A("mercado-compra", "Estudio de mercado de compra", "Purchase market study"), A("mercado-venta", "Estudio de mercado de venta", "Sales market study"), A("validacion-tecnica", "Validación técnica", "Technical validation"),
    A("alternativas", "Alternativas", "Alternatives"), A("liquidacion", "Liquidación", "Cost settlement"), A("propuesta", "Construcción de propuesta", "Building the proposal"), A("esagara", "Revisión de Eságara", "Eságara review"),
    A("envio-propuesta", "Envío de propuesta", "Sending the proposal"), A("presentacion", "Presentación de propuesta", "Presenting the proposal"), A("seguimiento", "Seguimiento", "Follow-up"), A("negociacion", "Negociación", "Negotiation"),
    A("concrecion", "Concreción", "Closing the agreement"), A("cierre", "Cierre", "Close"), A("decision", "Decisión", "Decision"), A("revision-oc", "Revisión de orden de compra", "Purchase order review"),
  ],
  CUMPLIR: [
    A("pedido-proveedor", "Pedido al proveedor", "Order to the supplier"), A("confirmacion-proveedor", "Confirmación del proveedor", "Supplier confirmation"), A("seguimiento-proveedor", "Seguimiento al proveedor", "Supplier follow-up"),
    A("coordinacion-compra", "Coordinación de compra", "Purchase coordination"), A("importacion", "Importación", "Import"), A("logistica", "Logística", "Logistics"), A("transportadora", "Transportadora", "Carrier"),
    A("tcc", "TCC", "TCC"), A("dhl", "DHL", "DHL"), A("despacho", "Despacho", "Dispatch"), A("remision", "Remisión", "Delivery note"), A("factura-entrega", "Factura asociada a la entrega", "Invoice tied to the delivery"),
    A("entrega", "Entrega", "Delivery"), A("migo", "MIGO", "MIGO"), A("numero-entrada", "Número de entrada", "Entry number"), A("remisiones-pendientes", "Remisiones pendientes", "Pending delivery notes"),
    A("garantias", "Garantías", "Warranties"), A("reclamos", "Reclamos", "Claims"), A("devoluciones", "Devoluciones", "Returns"), A("excepciones", "Excepciones", "Exceptions"),
  ],
  CAJA: [
    A("facturacion", "Facturación", "Invoicing"), A("radicacion", "Radicación", "Invoice filing"), A("confirmacion-factura", "Confirmación de factura", "Invoice confirmation"), A("cobro", "Cobro de cartera", "Collection"),
    A("promesa-pago", "Promesa de pago", "Payment promise"), A("seguimiento-pago", "Seguimiento de pago", "Payment follow-up"), A("cupo", "Cupo de crédito", "Credit limit"), A("recaudo", "Recaudo", "Receipts"),
    A("notas-credito", "Notas crédito", "Credit notes"), A("conciliaciones", "Conciliaciones con el cliente", "Customer reconciliations"),
  ],
  RECURSOS: [
    A("anticipos", "Anticipos a proveedores", "Supplier advances"), A("saldos", "Saldos a proveedores", "Supplier balances"), A("diferencias", "Diferencias", "Differences"), A("responder-proveedor", "Responder al proveedor", "Answering the supplier"),
    A("documentacion", "Documentación", "Documentation"), A("autorizaciones", "Autorizaciones", "Authorisations"), A("revision-administrativa", "Revisión administrativa", "Administrative review"),
    A("planeacion", "Planeación", "Planning"), A("cierre-diario", "Cierre diario", "Daily closing"), A("uno-a-uno", "Reunión 1:1", "1:1 meeting"), A("formacion", "Formación y desarrollo", "Training and development"),
  ],
};
const ACT = new Map(FAMILIES.flatMap((f) => ACTIVITIES[f].map((a) => [a.key, { ...a, family: f }] as const)));
export const activityOf = (key: string | null | undefined) => (key ? ACT.get(key) ?? null : null);
export const activityLabel = (key: string | null | undefined, es: boolean) => { const a = activityOf(key); return a ? (es ? a.es : a.en) : ""; };

/** The family of a block. What the person chose wins; otherwise SOLU reads it from what the block is tied to, and
 *  says nothing when it cannot tell (the block then shows «Sin familia» and one click sets it). */
export function familyOf(b: { family?: string | null; activity?: string | null; deal?: { stage?: string | null; poAcceptedAt?: Date | null } | null; hasProject?: boolean; hasExploration?: boolean; hasAccount?: boolean }): Family | null {
  if (isFamily(b.family)) return b.family;
  const act = activityOf(b.activity);
  if (act) return act.family;
  if (b.deal) return b.deal.poAcceptedAt || b.deal.stage === "WON" ? "CUMPLIR" : "CONVERTIR";
  if (b.hasProject) return "RECURSOS";
  if (b.hasExploration || b.hasAccount) return "FUTURO";
  return null;
}

// ---------- Days and hours ----------

const DAY = 864e5;
/** The working day starts at 08:00, company time: the same hour Outlook's free gaps use. */
export const DAY_START_MIN = 8 * 60;
export const SNAP = 15;
export const BLOCK_MIN = 15;
export const BLOCK_MAX = 480;
export const DEFAULT_MINUTES = 30;
/** Owner, 2026-12-21: 20 % of the available time stays free for urgencies unless the person changes it in Mi perfil. */
export const BUFFER_DEFAULT = 20;
export const BUFFER_MAX = 50;
/** A customer with no contact on record for this many days is offered as future to build (document §13). */
export const QUIET_CUSTOMER_DAYS = 45;
/** …and at most this many are offered at a time: a handful, not the whole book. */
export const QUIET_SHOWN = 6;
/** Lines of each question shown before «Ver más». */
export const SUGGEST_FIRST = 3;

export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const dayOf = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** Monday of the week a day belongs to. */
export const weekStartOf = (d: Date) => new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
/** The week a link asks for (`?w=2026-12-21`, any day of it), or this week. */
export function parseWeek(s: string | undefined | null, today: Date) {
  const d = s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? dayOf(s) : null;
  return weekStartOf(d && !Number.isNaN(d.getTime()) ? d : today);
}
/** 1 = Monday … 7 = Sunday. */
export const weekdayOf = (d: Date) => ((d.getUTCDay() + 6) % 7) + 1;
export const snap = (min: number) => Math.round(min / SNAP) * SNAP;
export const clampMinutes = (m: number) => Math.max(BLOCK_MIN, Math.min(BLOCK_MAX, snap(Number.isFinite(m) ? m : DEFAULT_MINUTES) || BLOCK_MIN));
export const clampBuffer = (n: number) => Math.max(0, Math.min(BUFFER_MAX, Math.round(Number.isFinite(n) ? n : BUFFER_DEFAULT)));

/** "32 h", "1 h 30", "45 min". */
export function hm(minutes: number) {
  const v = Math.max(0, Math.round(minutes));
  const h = Math.floor(v / 60), m = v % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}` : `${m} min`;
}
/** 870 → "14:30". */
export const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(Math.round(min) % 60).padStart(2, "0")}`;
/** "14:30" → 870; null when it is not an hour. */
export function minutesOf(s: string | null | undefined) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[1]) < 24 && Number(m[2]) < 60 ? v : null;
}

// ---------- Capacity (document §10–§12) ----------

/** Something with a place in the day: `start` in minutes from midnight, company time. */
export type Busy = { start: number; minutes: number };

/** Minutes of the working window [from, to) taken by these commitments. Two meetings at the same hour count once. */
export function busyInside(list: Busy[], from: number, to: number) {
  const cut = list.map((b) => [Math.max(from, b.start), Math.min(to, b.start + b.minutes)] as const).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0, end = -1;
  for (const [a, b] of cut) {
    if (a >= end) total += b - a;
    else if (b > end) total += b - end;
    end = Math.max(end, b);
  }
  return total;
}

/** What a day has to give: the working day minus the meetings and fixed commitments inside it. */
export function dayCapacity(workday: number, fixed: Busy[]) {
  const taken = workday > 0 ? busyInside(fixed, DAY_START_MIN, DAY_START_MIN + workday) : 0;
  return { fixed: taken, available: Math.max(0, workday - taken) };
}

export type WeekLoad = {
  /** working time of the week, before meetings */ workday: number;
  /** meetings and fixed commitments taken out */ fixed: number;
  available: number; scheduled: number;
  /** the share kept for urgencies, in minutes */ reserve: number;
  /** what is left after the blocks and the reserve */ free: number;
  /** minutes of the reserve the blocks already use */ reserveUsed: number;
  /** minutes scheduled beyond the available time: the week is over its capacity */ over: number;
};
/** «Capacidad disponible · Programado · Reserva · Libre». The reserve is never filled by SOLU. */
export function weekLoad(days: { workday: number; fixed: number; available: number; scheduled: number }[], bufferPct: number): WeekLoad {
  const sum = (k: "workday" | "fixed" | "available" | "scheduled") => days.reduce((s, d) => s + d[k], 0);
  const available = sum("available"), scheduled = sum("scheduled");
  const reserve = Math.round((available * clampBuffer(bufferPct)) / 100);
  return {
    workday: sum("workday"), fixed: sum("fixed"), available, scheduled, reserve,
    free: Math.max(0, available - reserve - scheduled),
    reserveUsed: Math.max(0, Math.min(reserve, scheduled - (available - reserve))),
    over: Math.max(0, scheduled - available),
  };
}

/** First hour of the working window where `minutes` fit without touching anything already there. Null = no room. */
export function firstGap(busy: Busy[], from: number, to: number, minutes: number, notBefore = from): number | null {
  let cursor = Math.ceil(Math.max(from, notBefore) / SNAP) * SNAP;
  const taken = busy.filter((b) => b.start + b.minutes > cursor && b.start < to).sort((a, b) => a.start - b.start);
  for (const b of taken) {
    if (b.start - cursor >= minutes) break;
    if (b.start + b.minutes > cursor) cursor = Math.ceil((b.start + b.minutes) / SNAP) * SNAP;
  }
  return cursor + minutes <= to ? cursor : null;
}

/** Blocks that share an hour sit side by side: each gets its column and how many columns its group has. */
export function layoutDay<T extends Busy>(items: T[]): (T & { col: number; cols: number })[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.minutes - a.minutes);
  const out: (T & { col: number; cols: number })[] = [];
  let group: (T & { col: number; cols: number })[] = [], groupEnd = -1, ends: number[] = [];
  const close = () => { for (const g of group) g.cols = ends.length; group = []; ends = []; };
  for (const it of sorted) {
    if (group.length && it.start >= groupEnd) close();
    let col = ends.findIndex((e) => e <= it.start);
    if (col < 0) { col = ends.length; ends.push(0); }
    ends[col] = it.start + Math.max(it.minutes, SNAP);
    groupEnd = Math.max(groupEnd, ends[col]);
    const placed = { ...it, col, cols: 1 };
    group.push(placed); out.push(placed);
  }
  close();
  return out;
}

// ---------- Blocks that repeat every week (document §8) ----------

export type SeriesRule = { weekdays: number[]; startsOn: Date; pausedAt: Date | null; endedAt: Date | null; skipped: Date[] };
/** The days of one week a series falls on. Never in the past, never on a holiday, never while paused or ended, and
 *  never on a day the person took out by hand. Saturday and Sunday count only when the person chose them. */
export function seriesDays(s: SeriesRule, weekStart: Date, today: Date): Date[] {
  if (s.pausedAt || s.endedAt) return [];
  const skip = new Set(s.skipped.map(iso));
  const out: Date[] = [];
  for (let k = 0; k < 7; k++) {
    const d = new Date(weekStart.getTime() + k * DAY);
    if (!s.weekdays.includes(weekdayOf(d)) || d < s.startsOn || d < today || isHoliday(d) || skip.has(iso(d))) continue;
    out.push(d);
  }
  return out;
}
/** "lunes y jueves", "Tuesday and Thursday". */
export function weekdaysText(weekdays: number[], es: boolean) {
  const names = es ? ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const list = [...new Set(weekdays)].filter((w) => w >= 1 && w <= 7).sort((a, b) => a - b).map((w) => names[w - 1]);
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} ${es ? "y" : "and"} ${list[list.length - 1]}`;
}

// ---------- What SOLU suggests (document §13) ----------

export type SuggestTone = "risk" | "attn" | "info";
export type Suggestion = {
  key: string; family: Family; tone: SuggestTone;
  /** the name the block takes */ title: string;
  /** the fact on record, in one sentence */ detail: string;
  who: string; code: string;
  /** where it is solved («Resolver ahora») */ href: string;
  /** days from today to the date it names; negative = it has waited */ in: number | null;
  minutes: number; activity: string | null;
  taskId?: string; dealId?: string | null; accountId?: string | null;
  /** who handed it over */ from?: string | null;
};

const RANK: Record<SuggestTone, number> = { risk: 0, attn: 1, info: 2 };
/** What puts a result at risk first, then what needs care, then the rest; inside each, the nearest date. */
export const bySuggest = (a: Suggestion, b: Suggestion) => RANK[a.tone] - RANK[b.tone] || (a.in ?? 1e9) - (b.in ?? 1e9) || a.who.localeCompare(b.who) || a.key.localeCompare(b.key);

/** The family of a line of «Mi panorama»: an order of the customer still to accept is business to close, not yet
 *  something to deliver. */
export function familyOfPanorama(area: string, key: string): Family | null {
  if (area === "needs" || area === "quotes") return "CONVERTIR";
  if (area === "orders") return /:(po|nopo)$/.test(key) ? "CONVERTIR" : "CUMPLIR";
  if (area === "cash" || area === "credit") return "CAJA";
  if (area === "projects") return "RECURSOS";
  return null;
}

const N = (es: string, en: string, activity: string | null = null) => ({ es, en, activity });
const BY_KIND: Record<string, { es: string; en: string; activity: string | null }> = {
  wait: N("Retomar lo que estaba en espera", "Pick up what was waiting", "seguimiento"), move: N("Próximo movimiento", "Next move", "seguimiento"), next: N("Definir el próximo paso", "Define the next step", "revision-necesidades"),
  need: N("Avanzar la cotización", "Move the quote forward", "propuesta"), gone: N("Retomar la oferta", "Pick the offer up again", "seguimiento"), valid: N("Vigencia de la oferta", "Offer validity", "seguimiento"),
  decide: N("Decisión del cliente", "Customer's decision", "decision"), hold: N("Fecha de entrega ofrecida", "Delivery date offered", "seguimiento"), source: N("Reconfirmar el precio de la fuente", "Re-confirm the source's price", "liquidacion"),
  prom: N("Fecha prometida al cliente", "Date promised to the customer", "entrega"), eta: N("Llegada del proveedor", "Supplier arrival", "seguimiento-proveedor"), conf: N("Confirmación del proveedor", "Supplier confirmation", "confirmacion-proveedor"),
  buy: N("Compra del pedido", "Purchase for the order", "coordinacion-compra"), po: N("Revisar la orden de compra", "Review the purchase order", "revision-oc"), nopo: N("Pedir la orden de compra", "Ask for the purchase order", "concrecion"),
  inv: N("Facturar la entrega", "Invoice the delivery", "facturacion"), review: N("Revisión de cupo", "Credit review", "cupo"), block: N("Cupo de crédito", "Credit limit", "cupo"), over: N("Cupo de crédito", "Credit limit", "cupo"),
  near: N("Cupo de crédito", "Credit limit", "cupo"), nolimit: N("Cupo de crédito", "Credit limit", "cupo"), forecast: N("Cupo de crédito", "Credit limit", "cupo"),
  quiet: N("Mover el proyecto", "Move the project", "planeacion"), stage: N("Etapa del proyecto", "Project stage", "planeacion"),
};
const BY_AREA: Record<string, { es: string; en: string; activity: string | null }> = {
  needs: N("Mover la Necesidad", "Move the Need", "revision-necesidades"), quotes: N("Seguir la cotización", "Follow the quote", "seguimiento"), orders: N("Cumplir el pedido", "Deliver the order", "entrega"),
  cash: N("Cobro de la factura", "Invoice collection", "cobro"), credit: N("Cupo de crédito", "Credit limit", "cupo"), projects: N("Proyecto", "Project", "planeacion"),
};
/** The short name a block takes when it comes from a line of «Mi panorama», and its activity. */
export function nameOfPanorama(area: string, key: string, who: string, es: boolean) {
  const kind = /:([a-z]+)$/.exec(key)?.[1] ?? "";
  const n = BY_KIND[kind] ?? BY_AREA[area] ?? N("Pendiente", "To-do");
  const head = es ? n.es : n.en;
  return { title: who ? `${head} · ${who}` : head, activity: n.activity };
}

export type Mark = { state: string; until: Date | null; tone: string | null };
/** Whether what the person answered still keeps a suggestion out of sight: «Posponer» until its day; «No requiere
 *  acción» until the matter becomes more serious than it was that day; «Delegar» while the other person's block
 *  stays open. */
export function hiddenByMark(m: Mark | undefined, tone: SuggestTone, today: Date, delegatedOpen: boolean) {
  if (!m) return false;
  if (m.state === "SNOOZED") return !!m.until && m.until > today;
  if (m.state === "DISMISSED") return RANK[tone] >= (m.tone && m.tone in RANK ? RANK[m.tone as SuggestTone] : RANK.info);
  if (m.state === "DELEGATED") return delegatedOpen;
  return false;
}

/** The overload line, exactly as the document writes it. */
export function overloadText(l: WeekLoad, es: boolean) {
  return es ? `Has comprometido ${hm(l.scheduled)} sobre ${hm(l.available)} disponibles.` : `You have committed ${hm(l.scheduled)} against ${hm(l.available)} available.`;
}
