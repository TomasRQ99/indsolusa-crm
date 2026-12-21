import { NextResponse } from "next/server";
import { agentStatus, bearer, checkAgentKey } from "@/lib/meetings";

// The assistant says where a meeting stands: it has it, it waits in the lobby, it is taking notes, it is writing
// the report, or it could not. { estado, nota }.
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await checkAgentKey(bearer(req)))) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  let b: { estado?: unknown; nota?: unknown };
  try { b = (await req.json()) as typeof b; } catch { return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 }); }
  const note = String(b?.nota ?? "").replace(/https?:\/\/\S+/gi, "[enlace]").replace(/\s+/g, " ").trim().slice(0, 300) || null;
  const r = await agentStatus(id, String(b?.estado ?? ""), note);
  // "cancelada: true" tells an assistant that is inside to leave.
  if (r === "closed") return NextResponse.json({ ok: false, error: "closed", cancelada: true }, { status: 409 });
  if (r !== "ok") return NextResponse.json({ ok: false, error: r }, { status: r === "not_found" ? 404 : 422 });
  return NextResponse.json({ ok: true });
}
