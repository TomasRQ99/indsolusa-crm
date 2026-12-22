import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { AGENT_FRESH_MS, AGENT_MAY_SET, HANDOVER_AHEAD_MS, MISSED_AFTER_MS, SCREEN_MAX_BYTES, SCREEN_MAX_COUNT, TRANSCRIPT_MAX, activityNotes, assistantName, cleanHtml, cleanResult, companyDomain, isJpeg, isMeetingStatus, outsideMails, siteDomain, type MeetingResult } from "./meeting-rules";
import { scoreOf } from "./meeting-score";

// MI DÍA → Reuniones: what touches the database. The note-taking assistant is a program on a company computer; it
// talks to SOLU only through /api/reuniones/agente with its own key (kept here as a hash, like the worker key).

const sha = (s: string) => createHash("sha256").update(s).digest();
const KEY = "meetingAgentKey";

/** Creates a new key for the assistant. The old one stops working. Shown once, never stored in clear. */
export async function newAgentKey(byName: string) {
  const key = `solu_mt_${randomBytes(24).toString("base64url")}`;
  const last = await db.marketSetting.findFirst({ where: { key: KEY }, orderBy: { version: "desc" }, select: { version: true } });
  await db.marketSetting.create({ data: { key: KEY, version: (last?.version ?? 0) + 1, value: { hash: sha(key).toString("hex"), hint: key.slice(-4) }, updatedByName: byName } });
  return key;
}

export async function checkAgentKey(given: string | null) {
  if (!given || given.length < 20 || given.length > 200) return false;
  const s = await db.marketSetting.findFirst({ where: { key: KEY }, orderBy: { version: "desc" } });
  const hex = (s?.value as { hash?: string } | undefined)?.hash;
  if (!hex || hex.length !== 64) return false;
  return timingSafeEqual(sha(given), Buffer.from(hex, "hex"));
}

export const bearer = (req: Request) => { const a = req.headers.get("authorization") ?? ""; return a.startsWith("Bearer ") ? a.slice(7).trim() : null; };

/** Is there a key, and when did the assistant last ask for work. */
export async function agentState(now = new Date()) {
  const [k, s] = await Promise.all([
    db.marketSetting.findFirst({ where: { key: KEY }, orderBy: { version: "desc" } }),
    db.meetingAgent.findUnique({ where: { id: "main" } }),
  ]);
  const seenAt = s?.seenAt ?? null;
  return {
    hasKey: !!k, keyHint: String((k?.value as { hint?: string } | undefined)?.hint ?? ""), keyBy: k?.updatedByName ?? null, keyAt: k?.createdAt ?? null,
    seenAt, computer: s?.computer ?? "",
    connected: !!seenAt && now.getTime() - seenAt.getTime() < AGENT_FRESH_MS,
  };
}

// Twice a minute, so it has its own small table: the settings table is audited change by change.
async function markSeen(pc: string, now: Date) {
  const computer = pc.replace(/[^\w .-]/g, "").slice(0, 40);
  await db.meetingAgent.upsert({ where: { id: "main" }, update: { seenAt: now, computer }, create: { id: "main", seenAt: now, computer } });
}

/** The assistant asks for work: its call is noted, and it gets the meetings that start soon or have just started.
 *  Only here does the whole link leave SOLU. */
export async function forAgent(pc: string, now = new Date()) {
  await markSeen(pc, now);
  const rows = await db.meeting.findMany({
    where: { status: { in: ["WAITING", "CLAIMED"] }, link: { not: null }, startsAt: { gte: new Date(now.getTime() - MISSED_AFTER_MS), lte: new Date(now.getTime() + HANDOVER_AHEAD_MS) } },
    orderBy: { startsAt: "asc" }, take: 30,
    select: { id: true, title: true, link: true, startsAt: true, lang: true, screens: true, status: true, guests: true, purpose: true, sellerKey: true, owner: { select: { name: true, email: true } }, account: { select: { name: true } } },
  });
  // Cancelled ones are told too, so an assistant already inside can leave.
  const cancelled = await db.meeting.findMany({ where: { status: "CANCELLED", statusAt: { gte: new Date(now.getTime() - 6 * 60 * 60_000) } }, select: { id: true }, take: 50 });
  return {
    ahora: now.toISOString(),
    reuniones: rows.map((m) => ({ id: m.id, titulo: m.title, enlace: m.link, empieza: m.startsAt.toISOString(), idioma: m.lang, pantallas: m.screens, estado: m.status, nombre: assistantName(m.owner.name, m.lang), persona: m.owner.name, correoPersona: m.owner.email, cliente: m.account?.name ?? "", invitados: m.guests ?? "", proposito: m.purpose ?? "", empresa: m.sellerKey })),
    canceladas: cancelled.map((m) => m.id),
  };
}

/** The assistant reports where a meeting stands. Refused when the meeting is closed or the step makes no sense. */
export async function agentStatus(id: string, status: string, note: string | null, now = new Date()): Promise<"ok" | "not_found" | "closed" | "bad_status"> {
  if (!isMeetingStatus(status)) return "bad_status";
  const m = await db.meeting.findUnique({ where: { id }, select: { status: true, joinedAt: true } });
  if (!m) return "not_found";
  if (m.status === status) { await db.meeting.update({ where: { id }, data: { statusNote: note, statusAt: now } }); return "ok"; }
  if (!(AGENT_MAY_SET[m.status] ?? []).includes(status)) return m.status in AGENT_MAY_SET ? "bad_status" : "closed";
  await db.meeting.update({ where: { id }, data: {
    status, statusNote: note, statusAt: now,
    ...(status === "WRITING" && !m.joinedAt ? { joinedAt: now } : {}),
    ...(status === "WRITING_UP" ? { endedAt: now } : {}),
    // Once the assistant can no longer use it, the link (it carries the passcode) is erased.
    ...(status === "PROBLEM" || status === "WRITING_UP" ? { link: null } : {}),
  } });
  return "ok";
}

export type AgentResult = { tema?: unknown; inicio?: unknown; fin?: unknown; palabras?: unknown; resumen_html?: unknown; informe_html?: unknown; feedback_html?: unknown; transcripcion?: unknown; datos?: unknown };

/** The assistant hands in what it wrote. Everything is cleaned here; the meeting becomes "Lista" and, when it has
 *  a customer, the contact is recorded in that customer's history. Nothing is emailed. */
export async function agentResult(id: string, r: AgentResult, now = new Date()): Promise<"ok" | "not_found" | "closed" | "empty"> {
  const m = await db.meeting.findUnique({ where: { id }, select: { status: true, ownerId: true, accountId: true, dealId: true, title: true, joinedAt: true, endedAt: true, activityId: true } });
  if (!m) return "not_found";
  if (m.status === "CANCELLED") return "closed";
  const summaryHtml = cleanHtml(r.resumen_html), reportHtml = cleanHtml(r.informe_html), feedbackHtml = cleanHtml(r.feedback_html);
  const transcript = String(r.transcripcion ?? "").slice(0, TRANSCRIPT_MAX);
  if (!summaryHtml.trim() && !reportHtml.trim() && !transcript.trim()) return "empty";
  const result: MeetingResult = cleanResult(r.datos);
  const topic = String(r.tema ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || m.title;
  const at = (v: unknown) => { const d = new Date(String(v ?? "")); return Number.isNaN(d.getTime()) || d.getTime() > now.getTime() + 60_000 ? null : d; };
  const joinedAt = at(r.inicio) ?? m.joinedAt ?? null, endedAt = at(r.fin) ?? m.endedAt ?? now;
  const words = Math.max(0, Math.min(500_000, Math.round(Number(r.palabras) || 0)));
  const score = scoreOf(result.calificacion).total;
  await db.$transaction(async (tx) => {
    let activityId = m.activityId;
    if (m.accountId && !activityId) {
      const a = await tx.activity.create({ data: { type: "MEETING", subject: `Reunión por Teams: ${topic}`.slice(0, 200), body: activityNotes(summaryHtml, result) || null, occurredAt: joinedAt ?? endedAt, userId: m.ownerId, accountId: m.accountId, dealId: m.dealId, source: "ASISTENTE", outcome: "DONE", valueKind: result.dolores.length ? "NEED" : "INFO" } });
      activityId = a.id;
    }
    await tx.meeting.update({ where: { id }, data: { status: "DONE", statusNote: null, statusAt: now, link: null, topic, summaryHtml, reportHtml, feedbackHtml, transcript, result: result as unknown as Prisma.InputJsonValue, score, words, joinedAt, endedAt, activityId } });
  });
  return "ok";
}

/** One picture of what was shared on screen. Only JPEG, only a few, only while the meeting is being written up. */
export async function agentScreen(id: string, n: number, data: Uint8Array, meta: { hora?: unknown; quien?: unknown }): Promise<"ok" | "not_found" | "refused"> {
  const m = await db.meeting.findUnique({ where: { id }, select: { status: true, screens: true } });
  if (!m) return "not_found";
  if (!m.screens || !["WRITING", "WRITING_UP", "DONE"].includes(m.status)) return "refused";
  if (!Number.isInteger(n) || n < 1 || n > 999 || data.length > SCREEN_MAX_BYTES || !isJpeg(data)) return "refused";
  const have = await db.meetingFile.count({ where: { meetingId: id, kind: "SCREEN" } });
  const exists = await db.meetingFile.findUnique({ where: { meetingId_kind_n: { meetingId: id, kind: "SCREEN", n } }, select: { id: true } });
  if (!exists && have >= SCREEN_MAX_COUNT) return "refused";
  const row = { name: `pantalla-${String(n).padStart(3, "0")}.jpg`, mime: "image/jpeg", size: data.length, data: new Uint8Array(data), meta: { hora: String(meta.hora ?? "").slice(0, 10), quien: String(meta.quien ?? "").slice(0, 90) } };
  await db.meetingFile.upsert({ where: { meetingId_kind_n: { meetingId: id, kind: "SCREEN", n } }, update: row, create: { meetingId: id, kind: "SCREEN", n, ...row } });
  return "ok";
}

/** Names of our suppliers: they never appear in a document for a customer. */
export async function supplierNames() {
  return (await db.supplier.findMany({ select: { name: true }, take: 2000 })).map((s) => s.name);
}

export type AgentRegister = { ref?: unknown; correos?: unknown; titulo?: unknown; empieza?: unknown; invitados?: unknown; idioma?: unknown; empresa?: unknown };

/** The customer of a meeting, from the guests' addresses: first a contact with that very address, then a contact or
 *  a website with the same company domain. Only when exactly one customer comes out; otherwise none. */
export async function accountForMails(mails: string[]): Promise<{ id: string; name: string } | null> {
  const outside = outsideMails(mails);
  if (!outside.length) return null;
  const real = { internal: false, isDemo: false };
  const exact = await db.contact.findMany({ where: { email: { in: outside, mode: "insensitive" }, account: real }, select: { account: { select: { id: true, name: true } } }, take: 50 });
  const one = (list: ({ id: string; name: string } | null | undefined)[]) => { const ids = new Map(list.filter(Boolean).map((a) => [a!.id, a!])); return ids.size === 1 ? [...ids.values()][0] : null; };
  if (exact.length) return one(exact.map((c) => c.account));
  const domains = [...new Set(outside.map(companyDomain).filter(Boolean))];
  if (!domains.length) return null;
  const [byContact, bySite] = await Promise.all([
    db.contact.findMany({ where: { OR: domains.map((d) => ({ email: { endsWith: "@" + d, mode: "insensitive" as const } })), account: real }, select: { account: { select: { id: true, name: true } } }, take: 200 }),
    db.account.findMany({ where: { ...real, OR: domains.map((d) => ({ website: { contains: d, mode: "insensitive" as const } })) }, select: { id: true, name: true, website: true }, take: 50 }),
  ]);
  return one([...byContact.map((c) => c.account), ...bySite.filter((a) => domains.includes(siteDomain(a.website))).map((a) => ({ id: a.id, name: a.name }))]);
}

/** A meeting the assistant took from its own calendar (nobody asked for it in SOLU) is registered here, so its notes
 *  land in SOLU too. Only meetings with somebody from outside the company: internal ones stay on that computer.
 *  The same meeting twice gives the same record. */
export async function agentRegister(b: AgentRegister, now = new Date()): Promise<{ ok: true; id: string; cliente: string | null } | { ok: false; error: "bad_request" | "person" | "internal" }> {
  const ref = String(b.ref ?? "");
  if (!/^[\w.-]{6,100}$/.test(ref)) return { ok: false, error: "bad_request" };
  const mails = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => String(x ?? "").trim().toLowerCase()).filter((x) => x.length <= 160).slice(0, 80);
  const mine = mails(b.correos);
  const before = await db.meeting.findUnique({ where: { agentRef: ref }, select: { id: true, account: { select: { name: true } } } });
  if (before) return { ok: true, id: before.id, cliente: before.account?.name ?? null };
  // The computer sends its addresses in order of preference (the person's own first, a shared mailbox last): the
  // first one that is a person in SOLU gets the meeting.
  const users = mine.length ? await db.user.findMany({ where: { email: { in: mine, mode: "insensitive" }, active: true }, select: { id: true, email: true } }) : [];
  const owner = users.sort((a, b) => mine.indexOf(a.email.toLowerCase()) - mine.indexOf(b.email.toLowerCase()))[0] ?? null;
  if (!owner) return { ok: false, error: "person" };
  const guests = outsideMails(mails(b.invitados).filter((a) => !mine.includes(a)));
  if (!guests.length) return { ok: false, error: "internal" };
  const account = await accountForMails(guests);
  const d = new Date(String(b.empieza ?? ""));
  const startsAt = Number.isNaN(d.getTime()) || d.getTime() > now.getTime() + 60 * 60_000 || d.getTime() < now.getTime() - 7 * 86_400_000 ? now : d;
  const m = await db.meeting.create({ data: {
    ownerId: owner.id, title: String(b.titulo ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || "Reunión de Teams", startsAt, joinedAt: startsAt,
    lang: b.idioma === "en" ? "en" : "es", screens: true, sellerKey: b.empresa === "importsoluciones" ? "CO" : "USA",
    accountId: account?.id ?? null, guests: guests.join("\n"), status: "WRITING_UP", statusNote: "Reunión del calendario. El asistente escribe el informe.", statusAt: now, agentRef: ref,
  }, select: { id: true } });
  return { ok: true, id: m.id, cliente: account?.name ?? null };
}

/** After the meeting, the person says which customer it was with: it is recorded once in that customer's history. */
export async function linkMeetingAccount(id: string, accountId: string): Promise<"ok" | "not_found" | "closed"> {
  const m = await db.meeting.findUnique({ where: { id }, select: { status: true, ownerId: true, dealId: true, topic: true, title: true, summaryHtml: true, result: true, joinedAt: true, endedAt: true, startsAt: true, activityId: true } });
  if (!m) return "not_found";
  const a = await db.account.findFirst({ where: { id: accountId, internal: false }, select: { id: true } });
  if (!a) return "not_found";
  if (m.status !== "DONE") return "closed";
  await db.$transaction(async (tx) => {
    let activityId = m.activityId;
    if (!activityId) {
      const r = cleanResult(m.result);
      const act = await tx.activity.create({ data: { type: "MEETING", subject: `Reunión por Teams: ${m.topic || m.title}`.slice(0, 200), body: activityNotes(cleanHtml(m.summaryHtml), r) || null, occurredAt: m.joinedAt ?? m.endedAt ?? m.startsAt, userId: m.ownerId, accountId: a.id, source: "ASISTENTE", outcome: "DONE", valueKind: r.dolores.length ? "NEED" : "INFO" } });
      activityId = act.id;
    } else await tx.activity.update({ where: { id: activityId }, data: { accountId: a.id } });
    await tx.meeting.update({ where: { id }, data: { accountId: a.id, activityId } });
  });
  return "ok";
}
