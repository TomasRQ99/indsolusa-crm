import type { Lang, Role } from "@prisma/client";
import { db } from "./db";
import { addDays, daysBetween, today } from "./domain";
import { absentOn } from "./admin-rules";
import { canProspect } from "./permissions";
import { dayOfInstant, type Week } from "./week";
import { hiddenByMark, iso, weekStartOf, type Mark, type Suggestion, type SuggestTone } from "./week-rules";
import { weeksBack } from "./close-rules";
import { period } from "./my-close";
import {
  answeredAt, blockUntouched, bogotaDay, canCarry, carryWeek, commitState, frozenProgress, goalProgress, GOAL_OF_LIST, isResult, lastWorkDay, proposeResult, weekEnding, INVITE_KEY, LIST, LISTS, MONDAY, removedThisWeek, replyHref, SERIES_KIND, sessionDay, sessionHeld,
  sessionState, suggestGoals, supplierQuiet, wasQuiet, weekTime, type CommitRow, type GoalFacts, type GoalResult, type ListKey, type Progress, type RefKind, type SessionState, type Suggested,
} from "./monday-rules";

// LUNES DE PROSPECCIÓN (owner, 2026-12-22): what the session reads. Nothing here is a second agenda or a second list
// of to-dos: the commitment is a repeating block of Mi semana, the session is that week's block, the lines are
// suggestions with the same exits Mi semana has, and only the objectives of the week are new.
// Everything is the person's own: every read is narrowed to the person asking.

const DAY = 864e5;
type Who = { id: string; role: Role; lang: Lang };
const CONTACT = ["CALL", "MEETING", "EMAIL"] as const;

export type SessionLine = Suggestion & { list: ListKey; refKind: RefKind; refId: string; refLabel: string; /** an objective of this week already speaks of it */ goal?: boolean };
export type KeptLine = { key: string; title: string; /** ATTENDED: a reply the person says they answered outside SOLU */ state: "SNOOZED" | "DISMISSED" | "DELEGATED" | "ATTENDED"; until: string | null };
export type GoalRow = { id: string; kind: string; text: string; target: number; /** what the person marked by hand on the objective itself */ manual: number; refKind: string | null; refId: string | null; refLabel: string | null; sourceKey: string | null; carried: boolean; /** the week of the objective it continues */ from: string | null; /** how the person confirmed it ended */ result: GoalResult | null; progress: Progress };
export type MondayView = {
  week: string; isCurrent: boolean; isPast: boolean;
  commit: { state: "on" | "paused" | "none"; minutes: number; startMin: number; /** paused: the day it was paused */ pausedOn: string | null };
  session: {
    state: SessionState; /** the day the session falls on this week */ day: string | null; /** why it is not on Monday */ moved: "holiday" | "absence" | null;
    block: { id: string; day: string; start: number | null; minutes: number; done: boolean; result: string | null; real: number; timerAt: string | null } | null;
    held: boolean; /** minutes committed for this week */ minutes: number | null;
  };
  /** `total`: how many the rule finds, also the ones already scheduled, postponed or marked (and, for customers, the ones past the handful Mi semana offers) */
  lists: Record<ListKey, { lines: SessionLine[]; total: number; /** the list is not for this person's role */ closed?: boolean }>;
  kept: KeptLine[]; goals: GoalRow[]; suggested: Suggested[];
  /** people a prospect can be handed to */ people: { id: string; name: string }[];
};

// ---------- The commitment and the session's block ----------

export async function commitRows(userId: string): Promise<CommitRow[]> {
  return db.workSeries.findMany({ where: { userId, kind: SERIES_KIND }, select: { id: true, startMin: true, minutes: true, startsOn: true, pausedAt: true, endedAt: true, createdAt: true, skipped: true }, orderBy: { createdAt: "asc" } });
}

/** This week's block of the session, wherever the person moved it: it is kept under the week's Monday. */
export async function sessionTask(userId: string, weekStart: Date) {
  const k = await db.task.findFirst({
    where: { assigneeId: userId, seriesDay: weekStart, series: { is: { userId, kind: SERIES_KIND } } },
    select: { id: true, status: true, result: true, plannedFor: true, scheduledAt: true, estimateMinutes: true, timerAt: true, outlookEventId: true, seriesId: true },
  });
  if (!k) return null;
  const real = (await db.workEntry.aggregate({ where: { taskId: k.id, kind: "TIME" }, _sum: { minutes: true } }))._sum.minutes ?? 0;
  return toBlock(k, real, weekStart);
}
/** A session's block as the rules read it: its day, its minutes, whether it is done and its real time. */
export function toBlock<K extends { id: string; status: string; result: string | null; plannedFor: Date | null; scheduledAt: Date | null; estimateMinutes: number | null; timerAt: Date | null }>(k: K, real: number, weekStart: Date) {
  const day = k.scheduledAt ? dayOfInstant(k.scheduledAt) : k.plannedFor ?? weekStart;
  const start = k.scheduledAt ? Math.round((k.scheduledAt.getTime() - (day.getTime() + 5 * 3600000)) / 60000) : null;
  return { ...k, day, start, minutes: k.estimateMinutes ?? MONDAY.suggestMinutes, done: k.status === "DONE", real, running: !!k.timerAt };
}

async function awayRows(userId: string, weekStart: Date) {
  return db.absenceRecord.findMany({ where: { userId, status: "APPROVED", startsOn: { lte: addDays(weekStart, 6) }, endsOn: { gte: weekStart } }, select: { status: true, startsOn: true, endsOn: true } });
}

/** Where the person's session of a week stands. Light: Hoy asks this on every visit. */
export async function sessionOf(userId: string, weekStart: Date, now: Date = today()) {
  const [rows, block, away] = await Promise.all([commitRows(userId), sessionTask(userId, weekStart), awayRows(userId, weekStart)]);
  const c = commitState(rows, weekStart);
  const day = sessionDay(weekStart, (d) => absentOn(away, d));
  const moved: "holiday" | "absence" | null = !day || day.getTime() === weekStart.getTime() ? null : absentOn(away, weekStart) ? "absence" : "holiday";
  const state = sessionState({ hasCommit: c.state === "on", block, day, removed: c.state === "on" && removedThisWeek(c.row, weekStart), today: now, weekStart });
  return { rows, commit: c, block, day, moved, state, away };
}

// ---------- The lines ----------

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const ago = (n: number, es: boolean) => (n <= 0 ? (es ? "hoy" : "today") : n === 1 ? (es ? "hace 1 día" : "1 day ago") : es ? `hace ${n} días` : `${n} days ago`);

async function prospectLines(user: Who, es: boolean): Promise<SessionLine[]> {
  const rows = await db.prospect.findMany({ where: { status: "NEW", OR: [{ ownerId: user.id }, { ownerId: null, revealedById: user.id }] }, orderBy: { revealedAt: "asc" }, take: 200 });
  const now = new Date();
  // The ones that can be written to first (verified email), then the ones that have waited longest.
  return rows.sort((a, b) => Number(b.emailStatus === "verified") - Number(a.emailStatus === "verified") || a.revealedAt.getTime() - b.revealedAt.getTime()).map((p) => {
    const name = `${p.firstName} ${p.lastName}`.trim();
    const what = [p.title, p.orgName].filter(Boolean).join(es ? " en " : " at ");
    const days = Math.max(0, daysBetween(p.revealedAt, now));
    return {
      key: `prospect:${p.id}`, list: "prospects" as const, family: "FUTURO" as const, tone: "info" as const, title: es ? `Explorar · ${name}` : `Explore · ${name}`,
      detail: [what ? `${what}.` : "", es ? `Revelado ${ago(days, true)}, aún sin explorar.` : `Revealed ${ago(days, false)}, not explored yet.`, p.emailStatus === "verified" ? (es ? "Tiene correo verificado." : "Has a verified email.") : "", p.ownerId && p.ownerId === user.id && p.revealedById !== user.id ? (es ? `Te lo pasó ${p.revealedByName}.` : `${p.revealedByName} handed it to you.`) : ""].filter(Boolean).join(" "),
      who: p.orgName ?? name, code: "", href: `/mercado/prospectos#p-${p.id}`, in: null, minutes: 30, activity: "prospeccion", refKind: "PROSPECT" as const, refId: p.id, refLabel: p.orgName ? `${name} (${p.orgName})` : name,
    };
  });
}

/** Suppliers bought from on the person's own Needs, with no purchase from anyone in 90 days. The same supplier can be
 *  offered to two people: each one bought from it for their own business. */
async function supplierLines(user: Who, es: boolean): Promise<SessionLine[]> {
  const mine = await db.supplierPO.findMany({ where: { cancelledAt: null, deal: { ownerId: user.id } }, select: { supplierId: true } });
  if (!mine.length) return [];
  const count = new Map<string, number>();
  for (const p of mine) count.set(p.supplierId, (count.get(p.supplierId) ?? 0) + 1);
  const last = await db.supplierPO.groupBy({ by: ["supplierId"], where: { supplierId: { in: [...count.keys()] }, cancelledAt: null }, _max: { createdAt: true } });
  const now = new Date();
  const quiet = last.filter((l) => supplierQuiet(l._max.createdAt, now));
  if (!quiet.length) return [];
  const sups = await db.supplier.findMany({ where: { id: { in: quiet.map((q) => q.supplierId) } }, select: { id: true, name: true } });
  const lastBy = new Map(quiet.map((q) => [q.supplierId, q._max.createdAt!]));
  const ds = (d: Date) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Bogota" }).format(d);
  // The ones the person has bought from most first; among equals, the longest without a purchase.
  return sups.sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0) || lastBy.get(a.id)!.getTime() - lastBy.get(b.id)!.getTime() || a.name.localeCompare(b.name)).map((s) => {
    const at = lastBy.get(s.id)!, n = count.get(s.id) ?? 0, days = daysBetween(at, now);
    return {
      key: `supplier:${s.id}`, list: "suppliers" as const, family: "FUTURO" as const, tone: "info" as const, title: es ? `Retomar · ${s.name}` : `Pick up again · ${s.name}`,
      detail: es ? `Última compra ${ago(days, true)} (${ds(at)}). ${n === 1 ? "1 orden" : `${n} órdenes`} en tus Necesidades.` : `Last purchase ${ago(days, false)} (${ds(at)}). ${n === 1 ? "1 order" : `${n} orders`} on your Needs.`,
      who: s.name, code: "", href: `/suppliers/${s.id}`, in: null, minutes: 30, activity: "relaciones", refKind: "SUPPLIER" as const, refId: s.id, refLabel: s.name,
    };
  });
}

/** Replies to emails sent from SOLU that belong to the person: the email was about one of their Needs or, with no
 *  Need, about one of their customers. `from`: replies received since then. */
async function myReplies(userId: string, from: Date) {
  const replied = await db.outboundMail.findMany({
    where: { status: "SENT", repliedAt: { gte: from }, bouncedAt: null }, orderBy: { repliedAt: "asc" }, take: 400,
    include: { supplier: { select: { name: true } }, account: { select: { name: true, ownerId: true } } },
  });
  if (!replied.length) return [];
  const dealIds = [...new Set(replied.map((m) => m.dealId).filter((x): x is string => !!x))];
  const deals = dealIds.length ? await db.deal.findMany({ where: { id: { in: dealIds } }, select: { id: true, ownerId: true } }) : [];
  const owner = new Map(deals.map((d) => [d.id, d.ownerId]));
  return replied.filter((m) => (m.dealId ? owner.get(m.dealId) === userId : m.account?.ownerId === userId));
}
/** Every email that went out of SOLU since `from`: the ones SOLU sends and the answers written in «Correos del buzón». */
async function sentSince(from: Date) {
  const [out, box] = await Promise.all([
    db.outboundMail.findMany({ where: { sentAt: { gte: from }, status: "SENT" }, select: { toAddr: true, refKind: true, refId: true, sentAt: true } }),
    db.mailboxReply.findMany({ where: { createdAt: { gte: from }, status: "SENT" }, select: { toAddr: true, createdAt: true } }),
  ]);
  return [...out.map((o) => ({ toAddr: o.toAddr, refKind: o.refKind, refId: o.refId, at: o.sentAt })), ...box.map((b) => ({ toAddr: b.toAddr, at: b.createdAt }))];
}

async function mailLines(user: Who, es: boolean): Promise<SessionLine[]> {
  const mine = await myReplies(user.id, new Date(Date.now() - MONDAY.mailWindowDays * DAY));
  if (!mine.length) return [];
  const later = await sentSince(mine[0].repliedAt!);
  const now = new Date();
  const ds = (d: Date) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Bogota" }).format(d);
  return mine.filter((m) => !answeredAt({ id: m.id, toAddr: m.toAddr, refKind: m.refKind, refId: m.refId, repliedAt: m.repliedAt!, replyFrom: m.replyFrom }, later)).map((m) => {
    const who = m.supplier?.name ?? m.account?.name ?? m.replyFrom ?? m.toAddr;
    const days = Math.max(0, daysBetween(m.repliedAt!, now));
    const sup = m.partyKind === "SUPPLIER";
    return {
      key: `mail:${m.id}`, list: "mail" as const, family: sup && m.refKind === "SPO" ? ("CUMPLIR" as const) : ("CONVERTIR" as const), tone: (days >= 3 ? "attn" : "info") as SuggestTone,
      title: es ? `Responder · ${who}` : `Answer · ${who}`,
      detail: es ? `Respondió el ${ds(m.repliedAt!)} (${ago(days, true)}) a «${cut(m.subject, 70)}»${m.replyPreview ? `: “${cut(m.replyPreview, 110)}”` : "."}` : `Replied on ${ds(m.repliedAt!)} (${ago(days, false)}) to "${cut(m.subject, 70)}"${m.replyPreview ? `: “${cut(m.replyPreview, 110)}”` : "."}`,
      who, code: m.refCode ?? "", href: replyHref(m), in: null, minutes: 30, activity: sup ? (m.refKind === "SPO" ? "seguimiento-proveedor" : "localizacion") : "seguimiento",
      dealId: m.dealId, accountId: m.accountId, refKind: "MAIL" as const, refId: m.id, refLabel: who,
    };
  });
}

/** The three lists Mi semana does not have, each line with its fact. The fourth (customers with no contact) is Mi
 *  semana's own suggestion, so both screens always agree. */
async function ownLines(user: Who): Promise<{ lines: SessionLine[]; closed: boolean }> {
  const es = user.lang === "ES";
  const open = canProspect(user);
  const [p, s, m] = await Promise.all([open ? prospectLines(user, es) : Promise.resolve([]), supplierLines(user, es), mailLines(user, es)]);
  return { lines: [...p, ...s, ...m], closed: !open };
}

/** One line of the session by its key, for a button that acts on it. Null = it is no longer the person's, or gone. */
export async function sessionLine(user: Who, key: string): Promise<SessionLine | null> {
  if (!/^(prospect|supplier|mail):/.test(key)) return null;
  // Already in the person's week as an open block: it is not scheduled twice.
  if (await db.task.count({ where: { assigneeId: user.id, status: "OPEN", sourceKey: key } })) return null;
  return (await ownLines(user)).lines.find((l) => l.key === key) ?? null;
}

// ---------- The facts of a week ----------

/** What SOLU has on record for the person in a week: the only source of an objective's progress. `happened`: the
 *  week's results when the closing already read them, so both screens show the same Needs and proposals. */
export async function goalFacts(userId: string, weekStart: Date, happened?: { needs: number; proposals: number; proposalDeals: string[] }): Promise<GoalFacts> {
  const end = addDays(weekStart, 7);
  const { query: r, has } = period(weekStart, end);
  const [acts, prospects, pos, supMails, replies, marks, needs, quotes] = await Promise.all([
    db.activity.findMany({ where: { occurredAt: r, type: { in: [...CONTACT] }, account: { is: { ownerId: userId, internal: false } } }, select: { accountId: true, userId: true, occurredAt: true, account: { select: { createdAt: true } } }, orderBy: { occurredAt: "asc" } }),
    db.prospect.findMany({ where: { decidedById: userId, decidedAt: r, status: { in: ["ADDED", "DISMISSED"] } }, select: { id: true, decidedAt: true } }),
    db.supplierPO.findMany({ where: { createdAt: r, cancelledAt: null, deal: { ownerId: userId } }, select: { supplierId: true, createdAt: true } }),
    db.outboundMail.findMany({ where: { sentAt: r, status: "SENT", partyKind: "SUPPLIER", supplierId: { not: null }, dealId: { not: null } }, select: { supplierId: true, sentAt: true, dealId: true } }),
    myReplies(userId, addDays(weekStart, -MONDAY.mailWindowDays)),
    db.workSuggestionMark.findMany({ where: { userId, state: "ATTENDED", key: { startsWith: LIST.mail.prefix }, createdAt: r }, select: { key: true, createdAt: true } }),
    db.deal.findMany({ where: { createdAt: r, ownerId: userId, desiredResult: { not: null } }, select: { createdAt: true, accountId: true } }),
    db.quote.findMany({ where: { presentedAt: r, status: { not: "DRAFT" }, deal: { ownerId: userId } }, select: { presentedAt: true, dealId: true, deal: { select: { accountId: true } } } }),
  ]);

  // Customers: the first contact of the week on each of my customers. It counts for me when I made it, and as an
  // inactive customer when 45 days or more had passed since the contact before.
  const first = new Map<string, (typeof acts)[number]>();
  for (const a of acts) if (a.accountId && has(a.occurredAt) && !first.has(a.accountId)) first.set(a.accountId, a);
  const contacted = [...new Set(acts.filter((a) => a.accountId && a.userId === userId && has(a.occurredAt)).map((a) => a.accountId!))];
  const firstMine = [...first.values()].filter((a) => a.userId === userId);
  const before = firstMine.length ? await db.activity.groupBy({ by: ["accountId"], where: { accountId: { in: firstMine.map((a) => a.accountId!) }, type: { in: [...CONTACT] }, occurredAt: { lt: r.gte } }, _max: { occurredAt: true } }) : [];
  const prev = new Map(before.map((b) => [b.accountId!, b._max.occurredAt]));
  const quietContacted = firstMine.filter((a) => wasQuiet(a.occurredAt, prev.get(a.accountId!) ?? null, a.account!.createdAt)).map((a) => a.accountId!);

  // Suppliers: an order or an email from SOLU this week on my Needs. It counts as a supplier picked up again when it
  // had been bought from before and not in the 90 days before that.
  const mailDeals = [...new Set(supMails.map((m) => m.dealId!))];
  const myDeals = new Set(mailDeals.length ? (await db.deal.findMany({ where: { id: { in: mailDeals }, ownerId: userId }, select: { id: true } })).map((d) => d.id) : []);
  const touch = new Map<string, Date>();
  for (const e of [...pos.filter((p) => has(p.createdAt)).map((p) => ({ id: p.supplierId, at: p.createdAt })), ...supMails.filter((m) => has(m.sentAt) && myDeals.has(m.dealId!)).map((m) => ({ id: m.supplierId!, at: m.sentAt }))]) {
    const t = touch.get(e.id);
    if (!t || e.at < t) touch.set(e.id, e.at);
  }
  const suppliersResumed: string[] = [];
  for (const [id, at] of touch) {
    const last = await db.supplierPO.findFirst({ where: { supplierId: id, cancelledAt: null, createdAt: { lt: at } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (last && supplierQuiet(last.createdAt, at)) suppliersResumed.push(id);
  }

  // Replies: answered when an email went out of SOLU after them, this week. «Ya la atendí» is the person's word.
  const later = replies.length ? await sentSince(replies[0].repliedAt!) : [];
  const repliesAnswered = replies.filter((m) => { const at = answeredAt({ id: m.id, toAddr: m.toAddr, refKind: m.refKind, refId: m.refId, repliedAt: m.repliedAt!, replyFrom: m.replyFrom }, later); return !!at && has(at); }).map((m) => m.id);
  const repliesMarked = marks.filter((k) => has(k.createdAt)).map((k) => k.key.slice(LIST.mail.prefix.length));

  const presented = quotes.filter((q) => has(q.presentedAt)), made = needs.filter((d) => has(d.createdAt));
  return {
    contacted, quietContacted, prospectsDecided: prospects.filter((p) => has(p.decidedAt)).map((p) => p.id), suppliersTouched: [...touch.keys()], suppliersResumed, repliesAnswered, repliesMarked,
    needs: happened ? happened.needs : made.length,
    proposals: happened ? happened.proposals : presented.length,
    proposalDeals: happened ? happened.proposalDeals : [...new Set(presented.map((q) => q.dealId))],
    needAccounts: made.map((d) => d.accountId), proposalAccounts: presented.map((q) => q.deal.accountId),
  };
}

/** The person's own weekly average of Needs and proposals in the weeks before (at most 8, never more than their weeks
 *  in SOLU). Null = no earlier week, so nothing is suggested from it. */
async function ownPace(userId: string, weekStart: Date) {
  const me = await db.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
  const back = weeksBack(weekStart, me?.createdAt ?? weekStart);
  if (!back) return { avgNeeds: null, avgProposals: null };
  const { query: r, has } = period(addDays(weekStart, -7 * back), weekStart);
  const [needs, quotes] = await Promise.all([
    db.deal.findMany({ where: { createdAt: r, ownerId: userId, desiredResult: { not: null } }, select: { createdAt: true } }),
    db.quote.findMany({ where: { presentedAt: r, status: { not: "DRAFT" }, deal: { ownerId: userId } }, select: { presentedAt: true } }),
  ]);
  return { avgNeeds: needs.filter((d) => has(d.createdAt)).length / back, avgProposals: quotes.filter((q) => has(q.presentedAt)).length / back };
}

// ---------- The whole session ----------

/** `week`: the person's week as Mi semana reads it (the block, and the customers with no contact).
 *  `known`: the facts of that week when the page already asked for them (it also draws the person's own row). */
export async function mondayView(user: Who, week: Week, now: Date = today(), known?: Promise<GoalFacts>): Promise<MondayView> {
  const weekStart = new Date(`${week.start}T00:00:00.000Z`);
  const isPast = addDays(weekStart, 7) <= now;
  const [s, own, marks, goals, facts, people] = await Promise.all([
    sessionOf(user.id, weekStart, now),
    isPast ? Promise.resolve({ lines: [] as SessionLine[], closed: !canProspect(user) }) : ownLines(user),
    db.workSuggestionMark.findMany({ where: { userId: user.id, OR: LISTS.filter((l) => l !== "quiet").map((l) => ({ key: { startsWith: LIST[l].prefix } })) } }),
    db.workGoal.findMany({ where: { userId: user.id, week: weekStart }, orderBy: { createdAt: "asc" } }),
    known ?? goalFacts(user.id, weekStart),
    db.user.findMany({ where: { active: true, id: { not: user.id }, role: { in: ["GERENCIA", "DIRECTOR_COMERCIAL", "NEGOCIADOR_COMERCIAL", "MARKETING"] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  // Lines the person already answered: scheduled (an open block of theirs), postponed or dismissed.
  const open = own.lines.length ? new Set((await db.task.findMany({ where: { assigneeId: user.id, status: "OPEN", sourceKey: { in: own.lines.map((l) => l.key) } }, select: { sourceKey: true } })).map((k) => k.sourceKey!)) : new Set<string>();
  const markBy = new Map(marks.map((m) => [m.key, m]));
  const kept: KeptLine[] = week.kept.filter((k) => k.key.startsWith(LIST.quiet.prefix)).map((k) => ({ key: k.key, title: k.title, state: k.state, until: k.until }));
  const shown: SessionLine[] = [];
  for (const l of own.lines) {
    if (open.has(l.key)) continue;
    const m = markBy.get(l.key) as Mark | undefined;
    if (m?.state === "ATTENDED" || hiddenByMark(m, l.tone, now, false)) { kept.push({ key: l.key, title: l.title, state: m!.state as KeptLine["state"], until: m!.until ? iso(m!.until) : null }); continue; }
    shown.push(l);
  }
  const quiet: SessionLine[] = isPast ? [] : week.suggestions.filter((x) => x.key.startsWith(LIST.quiet.prefix) && x.accountId).map((x) => ({ ...x, list: "quiet" as const, refKind: "ACCOUNT" as const, refId: x.accountId!, refLabel: x.who }));
  const asGoal = new Set(goals.map((g) => g.sourceKey).filter(Boolean));
  const of = (list: ListKey) => [...shown, ...quiet].filter((l) => l.list === list).map((l) => ({ ...l, goal: asGoal.has(l.key) }));
  const found = (list: ListKey) => (list === "quiet" ? (isPast ? 0 : week.quietTotal) : own.lines.filter((l) => l.list === list).length);
  const lists = { prospects: { lines: of("prospects"), total: found("prospects"), closed: own.closed }, quiet: { lines: of("quiet"), total: found("quiet") }, suppliers: { lines: of("suppliers"), total: found("suppliers") }, mail: { lines: of("mail"), total: found("mail") } } as MondayView["lists"];

  const pace = isPast ? { avgNeeds: null, avgProposals: null } : await ownPace(user.id, weekStart);
  const suggested = isPast ? [] : suggestGoals({
    replies: lists.mail.lines.length, quiet: lists.quiet.lines.length, prospects: lists.prospects.lines.length, suppliers: lists.suppliers.lines.length, ...pace,
    have: goals.filter((g) => !g.refId).map((g) => g.kind),
  });

  const fromIds = goals.map((g) => g.fromGoalId).filter((x): x is string => !!x);
  const cameFrom = new Map((fromIds.length ? await db.workGoal.findMany({ where: { userId: user.id, id: { in: fromIds } }, select: { id: true, week: true } }) : []).map((g) => [g.id, iso(g.week)]));
  const c = s.commit, b = s.block;
  return {
    week: week.start, isCurrent: week.isCurrent, isPast,
    commit: { state: c.state, minutes: c.row?.minutes ?? MONDAY.suggestMinutes, startMin: c.row?.startMin ?? MONDAY.suggestStart, pausedOn: c.state === "paused" && c.row.pausedAt ? iso(bogotaDay(c.row.pausedAt)) : null },
    session: {
      state: s.state, day: b ? iso(b.day) : s.day ? iso(s.day) : null, moved: !b || (s.day && b.day.getTime() === s.day.getTime()) ? s.moved : null,
      block: b ? { id: b.id, day: iso(b.day), start: b.start, minutes: b.minutes, done: b.done, result: b.result, real: b.real, timerAt: b.timerAt ? b.timerAt.toISOString() : null } : null,
      held: sessionHeld(b), minutes: b ? b.minutes : c.state === "on" ? c.row.minutes : null,
    },
    lists, kept,
    goals: goals.map((g) => ({ id: g.id, kind: g.kind, text: g.text, target: g.target, manual: g.manual, refKind: g.refKind, refId: g.refId, refLabel: g.refLabel, sourceKey: g.sourceKey, carried: !!g.fromGoalId, from: g.fromGoalId ? cameFrom.get(g.fromGoalId) ?? null : null, result: isResult(g.result) ? g.result : null,
      // a week gone and closed shows the figures kept at its closing
      progress: (isPast ? frozenProgress(g) : null) ?? goalProgress(g, facts),
    })),
    suggested, people,
  };
}

// ---------- The review of the week (delivery 2: inside «Cierre de la semana») ----------

export type ReviewGoal = {
  id: string; kind: string; text: string; target: number; refLabel: string | null;
  /** it continues an objective of a week before · that week (null when that objective is gone) */ carried: boolean; from: string | null;
  /** the figures shown: the ones kept when the week was closed, else what is on record now */ progress: Progress; frozen: boolean;
  /** what SOLU proposes · what the person confirmed · their own words about it */ proposed: GoalResult | null; result: GoalResult | null; note: string | null;
  /** it already goes on to that week */ carriedTo: string | null; canCarry: boolean;
};
export type MondayReview = {
  week: string; isCurrent: boolean; /** the week is ending or over: SOLU proposes how each objective ended */ ending: boolean; /** the person's last working day of that week */ lastDay: string | null;
  time: { committed: number | null; real: number; held: boolean; state: SessionState; paused: boolean };
  goals: ReviewGoal[];
  /** the week was closed: the figures are the ones of that moment */ frozenAt: string | null; /** …and what is on record moved since */ changed: boolean;
  /** the week what was left goes on to */ carryTo: string;
};
/** What a closing keeps about the session (WorkClose.figures.monday). */
export type MondayKept = { v: 1; committed: number | null; real: number; held: boolean; state: SessionState; paused: boolean; goals: number };
export const keptOf = (figures: unknown): MondayKept | null => {
  const m = figures && typeof figures === "object" ? (figures as { monday?: unknown }).monday : null;
  if (!m || typeof m !== "object") return null;
  const k = m as Partial<MondayKept>;
  return typeof k.real === "number" && typeof k.held === "boolean" && typeof k.state === "string" ? { v: 1, committed: typeof k.committed === "number" ? k.committed : null, real: k.real, held: k.held, state: k.state as SessionState, paused: !!k.paused, goals: typeof k.goals === "number" ? k.goals : 0 } : null;
};

/** The session's time and the objectives of one week as they are on record at this moment. */
async function reviewNow(userId: string, weekStart: Date, now: Date) {
  const [s, goals, facts] = await Promise.all([
    sessionOf(userId, weekStart, now),
    db.workGoal.findMany({ where: { userId, week: weekStart }, orderBy: { createdAt: "asc" } }),
    goalFacts(userId, weekStart),
  ]);
  // the same reading the leader's view makes of this week (monday-team.ts)
  const time = weekTime(s.commit, s.block, s.state);
  return { s, time, goals: goals.map((g) => ({ g, live: goalProgress(g, facts) })) };
}

/** The weekly review of «Lunes de prospección»: committed against real time, each objective with its target and
 *  progress, what SOLU proposes and what the person confirmed. Once the week is closed the figures are the ones kept
 *  then. Only ever the person's own. */
export async function mondayReview(userId: string, weekStart: Date, now: Date = today()): Promise<MondayReview> {
  const thisWeek = weekStartOf(now);
  const [r, closed] = await Promise.all([
    reviewNow(userId, weekStart, now),
    db.workClose.findUnique({ where: { userId_kind_day: { userId, kind: "WEEK", day: weekStart } }, select: { closedAt: true, figures: true } }),
  ]);
  const ids = r.goals.map((x) => x.g.id), fromIds = r.goals.map((x) => x.g.fromGoalId).filter((x): x is string => !!x);
  const [next, before] = await Promise.all([
    ids.length ? db.workGoal.findMany({ where: { userId, fromGoalId: { in: ids } }, select: { fromGoalId: true, week: true } }) : Promise.resolve([]),
    fromIds.length ? db.workGoal.findMany({ where: { userId, id: { in: fromIds } }, select: { id: true, week: true } }) : Promise.resolve([]),
  ]);
  const goesTo = new Map(next.map((n) => [n.fromGoalId!, iso(n.week)])), cameFrom = new Map(before.map((n) => [n.id, iso(n.week)]));
  const away = (d: Date) => absentOn(r.s.away, d);
  const ending = weekEnding(weekStart, now, away), last = lastWorkDay(weekStart, away);
  const kept = closed ? keptOf(closed.figures) : null;
  let changed = !!kept && (kept.real !== r.time.real || kept.committed !== r.time.committed);
  const goals: ReviewGoal[] = r.goals.map(({ g, live }) => {
    const fz = closed ? frozenProgress(g) : null;
    if (closed && (!fz || fz.total !== live.total)) changed = true;
    const progress = fz ?? live, proposed = proposeResult(progress, ending), result = isResult(g.result) ? g.result : null, to = goesTo.get(g.id) ?? null;
    return {
      id: g.id, kind: g.kind, text: g.text, target: g.target, refLabel: g.refLabel, carried: !!g.fromGoalId, from: g.fromGoalId ? cameFrom.get(g.fromGoalId) ?? null : null,
      progress, frozen: !!fz, proposed, result, note: g.resultNote, carriedTo: to, canCarry: !to && canCarry(result ?? proposed),
    };
  });
  const frozen = !!closed && (!!kept || goals.some((g) => g.frozen));
  return {
    week: iso(weekStart), isCurrent: weekStart.getTime() === thisWeek.getTime(), ending, lastDay: last ? iso(last) : null,
    time: kept ? { committed: kept.committed, real: kept.real, held: kept.held, state: kept.state, paused: kept.paused } : r.time,
    // a week closed before these figures were kept reads what is on record now, and says nothing about a closing
    goals, frozenAt: frozen ? closed!.closedAt.toISOString() : null, changed: frozen && changed,
    carryTo: iso(carryWeek(weekStart, thisWeek)),
  };
}

/** «Cerrar la semana» keeps the figures of that moment: on each objective what was counted and what was marked by
 *  hand, and on the closing the committed and real time of the session. Closing again keeps the new moment. */
export async function freezeMonday(userId: string, weekStart: Date, now: Date, at: Date): Promise<MondayKept> {
  const r = await reviewNow(userId, weekStart, now);
  await Promise.all(r.goals.map(({ g, live }) => db.workGoal.update({ where: { id: g.id }, data: { closedRecorded: live.recorded, closedManual: live.manual, closedCounted: live.counted, closedAt: at } })));
  return { v: 1, ...r.time, goals: r.goals.length };
}

/** The type of objective a line becomes, and what it is about. */
export const goalOfLine = (l: SessionLine) => ({ kind: GOAL_OF_LIST[l.list], refKind: l.refKind, refId: l.refId, refLabel: l.refLabel });

// ---------- Hoy ----------

export type MondayCard =
  | { kind: "invite" }
  | { kind: "session"; state: "today" | "late" | "upcoming"; day: string | null; minutes: number; startMin: number | null; hasBlock: boolean; running: boolean }
  | null;

/** What Hoy says about the session: on its day, and afterwards while the week is still going and it has not been
 *  held. Whoever has no commitment sees one quiet invitation on the first working day of the week, and «Ahora no»
 *  keeps it out for four weeks. Nothing is shown to someone whose session is done. */
export async function mondayCard(userId: string, now: Date = today()): Promise<MondayCard> {
  const weekStart = new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * DAY);
  const s = await sessionOf(userId, weekStart, now);
  if (s.commit.state === "none") {
    if (!s.day || s.day.getTime() !== now.getTime()) return null;
    const mark = await db.workSuggestionMark.findUnique({ where: { userId_key: { userId, key: INVITE_KEY } }, select: { until: true } });
    return mark?.until && mark.until > now ? null : { kind: "invite" };
  }
  if (s.state !== "today" && s.state !== "late") return null;
  const row = s.commit.row!;
  return { kind: "session", state: s.state, day: s.block ? iso(s.block.day) : s.day ? iso(s.day) : null, minutes: s.block?.minutes ?? row.minutes, startMin: s.block ? s.block.start : row.startMin, hasBlock: !!s.block, running: !!s.block?.running };
}

export { blockUntouched };
