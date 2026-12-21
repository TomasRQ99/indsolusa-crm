import { NextResponse } from "next/server";
import { bearer, checkAgentKey, forAgent } from "@/lib/meetings";

// MI DÍA → Reuniones. The note-taking assistant (a program on a company computer) asks here, about once a minute,
// which Teams meetings it must join. Only with its key: "Authorization: Bearer <key>". No login.
// This is the only place where a meeting's whole link leaves SOLU.
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await checkAgentKey(bearer(req)))) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  let pc = "";
  try { pc = String(((await req.json()) as { pc?: unknown })?.pc ?? ""); } catch { /* no body: fine */ }
  try {
    return NextResponse.json({ ok: true, ...(await forAgent(pc)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("meeting agent list failed", e);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: false, error: "use POST" }, { status: 405 });
}
