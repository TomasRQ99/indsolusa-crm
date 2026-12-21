"use server";

import bcrypt from "bcryptjs";
import { z } from "zod";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { rememberLang } from "@/lib/lang-cookie";
import { refreshApp } from "@/lib/revalidate";
import { canManageAll } from "@/lib/permissions";
import { forgetTestMode, withTestData } from "@/lib/test-mode";
import { addDays, today } from "@/lib/domain";
import { bogotaTime, listEvents } from "@/lib/outlook";
import { outlookErrorCode } from "@/lib/outlook-sync";
import { clampBuffer } from "@/lib/week-rules";

export type PasswordState = { ok?: string; error?: string };

export async function changePassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const user = await requireUser();
  const { t } = makeI18n(user.lang);
  const schema = z
    .object({
      current: z.string().min(1, t("Escribe tu contraseña actual.", "Enter your current password.")),
      next: z.string().min(10, t("La nueva contraseña debe tener al menos 10 caracteres.", "New password must be at least 10 characters.")),
      confirm: z.string(),
    })
    .refine((v) => v.next === v.confirm, { message: t("Las contraseñas nuevas no coinciden.", "New passwords do not match.") });
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const record = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  if (!(await bcrypt.compare(parsed.data.current, record.passwordHash))) {
    return { error: t("La contraseña actual no es correcta.", "Current password is incorrect.") };
  }
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(parsed.data.next, 12) },
  });
  return { ok: t("Contraseña actualizada.", "Password updated.") };
}

export async function setLanguage(formData: FormData) {
  const user = await requireUser();
  const lang = formData.get("lang") === "EN" ? "EN" : "ES";
  await db.user.update({ where: { id: user.id }, data: { lang } });
  await rememberLang(lang);
  refreshApp();
}

/** The person changes their own name (owner, 2026-11-26). It is the name colleagues see and the one that signs
 *  what goes out from now on; records that already kept a copy of the name keep the earlier one. */
export async function setName(formData: FormData) {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 80) redirect("/profile?err=nombre#nombre");
  if (name !== user.name) await db.user.update({ where: { id: user.id }, data: { name } });
  refreshApp();
  redirect("/profile?ok=nombre#nombre");
}

/** The phone under the person's name in the emails they send from SOLU. Empty = the company's phone. */
export async function setSignaturePhone(formData: FormData) {
  const user = await requireUser();
  const phone = String(formData.get("phone") ?? "").replace(/\s+/g, " ").trim();
  const digits = phone.replace(/\D/g, "");
  if (phone && (!/^[+\d(][\d\s().\-/x]{5,38}$/i.test(phone) || digits.length < 7 || digits.length > 16)) redirect("/profile?err=telefono#telefono");
  await db.user.update({ where: { id: user.id }, data: { signaturePhone: phone || null } });
  refreshApp();
  redirect("/profile?ok=telefono#telefono");
}

/** On-screen guide (training) on or off, for this person only. */
export async function setGuide(formData: FormData) {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { guideOn: formData.get("on") === "1" } });
  refreshApp();
}

/** Modo prueba on or off, for this person only. Nothing is deleted: off only leaves test information out of what
 *  this person sees (lib/test-mode.ts). */
export async function setTestMode(formData: FormData) {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { testMode: formData.get("on") === "1" } });
  forgetTestMode(user.id);
  refreshApp();
  redirect("/profile?ok=modo-prueba#modo-prueba");
}

/** Which customers and suppliers are test information. Gerencia and Dirección Comercial decide it for everyone. */
export async function saveTestMarks(formData: FormData) {
  const user = await requireUser();
  if (!canManageAll(user)) redirect("/profile");
  const picked = (name: string) => new Set(formData.getAll(name).map(String));
  const shown = (name: string) => formData.getAll(name).map(String).slice(0, 5000);
  const [accOn, supOn] = [picked("account"), picked("supplier")];
  // Only what was on the screen changes: a customer registered meanwhile keeps its mark.
  const [accAll, supAll] = [shown("accountShown"), shown("supplierShown")];
  await withTestData(async () => {
    const [accs, sups] = await Promise.all([
      db.account.findMany({ where: { id: { in: accAll }, isDemo: false }, select: { id: true, isTest: true } }),
      db.supplier.findMany({ where: { id: { in: supAll }, isDemo: false }, select: { id: true, isTest: true } }),
    ]);
    const split = (rows: { id: string; isTest: boolean }[], on: Set<string>) => ({ mark: rows.filter((r) => !r.isTest && on.has(r.id)).map((r) => r.id), clear: rows.filter((r) => r.isTest && !on.has(r.id)).map((r) => r.id) });
    const a = split(accs, accOn), s = split(sups, supOn);
    await db.$transaction([
      db.account.updateMany({ where: { id: { in: a.mark } }, data: { isTest: true } }),
      db.account.updateMany({ where: { id: { in: a.clear } }, data: { isTest: false } }),
      db.supplier.updateMany({ where: { id: { in: s.mark } }, data: { isTest: true } }),
      db.supplier.updateMany({ where: { id: { in: s.clear } }, data: { isTest: false } }),
    ]);
  });
  refreshApp();
  redirect("/profile/modo-prueba?ok=1");
}

export async function setWorkday(formData: FormData) {
  const user = await requireUser();
  const hours = z.coerce.number().min(1).max(14).parse(formData.get("hours"));
  // Mi semana: the share of the available time kept free for urgencies (owner, 2026-12-21: 20 % unless the person changes it).
  const raw = formData.get("buffer");
  const buffer = raw == null || String(raw).trim() === "" ? undefined : clampBuffer(Number(raw));
  await db.user.update({ where: { id: user.id }, data: { workdayMinutes: Math.round(hours * 60), ...(buffer == null ? {} : { bufferPct: buffer }) } });
  refreshApp();
}

/**
 * Connect the person's OWN Outlook calendar (the mailbox of the email they sign in with).
 * We read today's calendar once to prove access before saving the connection.
 */
export async function connectOutlook() {
  const user = await requireUser();
  let result = "ok";
  try {
    await listEvents(user.email, bogotaTime(today(), 0), bogotaTime(addDays(today(), 1), 0));
    await db.user.update({ where: { id: user.id }, data: { outlookConnectedAt: new Date() } });
  } catch (e) {
    result = outlookErrorCode(e);
  }
  refreshApp();
  redirect(`/profile?cal=${result}`);
}

export async function disconnectOutlook() {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { outlookConnectedAt: null } });
  refreshApp();
}
