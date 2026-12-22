import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";

// Serves a file of a supplier's SAGRILAFT study (the PDF, or the Google Maps capture) to the team.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const f = await db.supplierReviewFile.findUnique({ where: { id }, select: { data: true, mime: true, fileName: true } });
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `inline; filename="${f.fileName.replace(/[^\w.\- ]/g, "_")}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
