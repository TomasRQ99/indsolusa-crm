import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isJpeg, mayOpenMeeting } from "@/lib/meeting-rules";

// One picture of what was shared on screen in a meeting. Only for whoever may open the meeting.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
  const user = await requireUser();
  const { id, n } = await params;
  const num = /^\d{1,3}$/.test(n) ? Number(n) : 0;
  const m = num ? await db.meeting.findUnique({ where: { id }, select: { ownerId: true } }) : null;
  if (!m || !mayOpenMeeting(user, m)) return new Response("Not found", { status: 404 });
  const f = await db.meetingFile.findUnique({ where: { meetingId_kind_n: { meetingId: id, kind: "SCREEN", n: num } }, select: { data: true } });
  if (!f || !isJpeg(f.data)) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Disposition": `inline; filename="pantalla-${String(num).padStart(3, "0")}.jpg"` } });
}
