import { NextResponse } from "next/server";
import { agentRegister, bearer, checkAgentKey, type AgentRegister } from "@/lib/meetings";

// The assistant took a meeting from its own calendar (nobody asked for it in SOLU) and tells SOLU, so the notes land
// here too. Only meetings with somebody from outside the company; the person is found by their email in SOLU.
// Answers the meeting's id; then the assistant hands in pictures and result as for any other meeting.
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await checkAgentKey(bearer(req)))) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  let b: AgentRegister;
  try {
    const raw = await req.text();
    if (raw.length > 20_000) return NextResponse.json({ ok: false, error: "too_large" }, { status: 413 });
    b = JSON.parse(raw) as AgentRegister;
  } catch { return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 }); }
  if (!b || typeof b !== "object") return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 });
  try {
    const r = await agentRegister(b);
    return NextResponse.json(r, { status: r.ok ? 200 : r.error === "bad_request" ? 400 : 422 });
  } catch (e) {
    console.error("meeting register failed", e);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: false, error: "use POST" }, { status: 405 });
}
