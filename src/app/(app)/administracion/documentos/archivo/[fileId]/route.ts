import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";

// Serves one document accounting attached for a delivery. Internal: only with a SOLU session.
export async function GET(_req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  await requireUser();
  const { fileId } = await params;
  const f = await db.docRequestFile.findUnique({ where: { id: fileId }, select: { name: true, mime: true, data: true } });
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `inline; filename="${f.name.replace(/[^\w.\- ]/g, "_")}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      ...(f.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}
