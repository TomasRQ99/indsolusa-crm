import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { cleanClientDoc, cleanResult, clientDocLeak, mayOpenMeeting } from "@/lib/meeting-rules";
import { supplierNames } from "@/lib/meetings";
import { renderDeck } from "@/lib/meeting-deck";

// MI DÍA → Reuniones · the document for the customer of one meeting (pages to print or save as PDF).
// ?lang=EN|ES overrides the meeting's language. It is shown to a person of ours, who decides whether it goes out:
// SOLU never sends it. A document with an internal word or a supplier's name is refused.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const m = await db.meeting.findUnique({ where: { id }, select: { ownerId: true, status: true, lang: true, sellerKey: true, result: true, clientDoc: true, joinedAt: true, startsAt: true, owner: { select: { name: true, email: true } } } });
  if (!m || !mayOpenMeeting(user, m) || m.status !== "DONE") return new Response("Not found", { status: 404 });
  const saved = cleanClientDoc(m.clientDoc);
  const doc = saved ?? cleanResult(m.result).cliente;
  if (!doc) return new Response("Not found", { status: 404 });
  const l = new URL(req.url).searchParams.get("lang");
  const lang = l === "EN" ? "en" : l === "ES" ? "es" : m.lang === "en" ? "en" : "es";
  const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const leak = clientDocLeak(doc, await supplierNames());
  if (leak) {
    const msg = lang === "en"
      ? `This document contains internal wording or the name of one of our suppliers ("${leak}"). Correct it in MY DAY → Meetings and open it again. Internal costs, margins and our suppliers never go to the customer.`
      : `El documento contiene una palabra interna o el nombre de un proveedor nuestro («${leak}»). Corrígelo en MI DÍA → Reuniones y vuelve a abrirlo. Costos, márgenes y nuestros proveedores nunca van al cliente.`;
    return new Response(`<!doctype html><meta charset="utf-8"><body style="font:15px system-ui;max-width:640px;margin:40px auto;padding:0 16px"><p>${msg.replace(/</g, "&lt;")}</p></body>`, { status: 422, headers });
  }
  return new Response(renderDeck(doc, { lang, seller: m.sellerKey, date: m.joinedAt ?? m.startsAt, ownerName: m.owner.name, ownerEmail: m.owner.email, draft: !saved, logo: "/brand/industry-solutions.png" }), { headers });
}
